---------------------------- MODULE FreeUnitRestart ----------------------------
(***************************************************************************)
(* The restart of an application (GET /control/applications/<name>/restart)*)
(* while requests wait in its shared queue.                                *)
(*                                                                         *)
(* Pin: master 0ae73b76.  Line numbers without a file are of               *)
(* src/nxt_router.c at the pin.  Pull request:                             *)
(* https://github.com/freeunitorg/freeunit/pull/1136, head 8c7efab5        *)
(* ("at 8c7efab5").                                                        *)
(*                                                                         *)
(* nxt_router_app_restart_handler() (2286) gives the application a new     *)
(* shared port with a new queue ("generation"), and sends QUIT to the old  *)
(* prototype, which tells its processes.  An old process reads the old     *)
(* queue until it reads the QUIT, a new one reads the new queue.  A        *)
(* request that waits holds a reference to the shared port that was the    *)
(* current one when it came (9697), and the router uses the queue of that  *)
(* port for the first send (9942), for the retraction (1417: when the last *)
(* process exits, at a deadline, at a client close) and for the resend     *)
(* (9100).                                                                 *)
(*                                                                         *)
(* On master the handler closes the old port at once (2356), and           *)
(* nxt_port_close() (src/nxt_port.c:157) unmaps the queue and clears       *)
(* port->queue.  A later use is a NULL pointer: the router crashes.  The   *)
(* model sets bad.closed there.                                            *)
(*                                                                         *)
(* Switches (FALSE: pin, TRUE: pull request):                              *)
(*   KeepOpen    the old port stays open until its last reference goes     *)
(*               (at 8c7efab5 src/nxt_port.c:242).                         *)
(*   ResendAll   the restart posts every waiting request to                *)
(*               nxt_router_app_resend(), which retracts it from the old   *)
(*               queue and sends it to the new one (at 8c7efab5 2365, 9179,*)
(*               9216).                                                    *)
(*   MarkInWork  r->resend_app is set when the posted work runs, and not   *)
(*               at the post (at 8c7efab5 9116).                           *)
(*                                                                         *)
(* A request r (nxt_request_rpc_data_t and nxt_http_request_t):            *)
(*   s       "new", "wait" (not acknowledged), "acked", "done", "failed"   *)
(*           (503), "gone" (the client left or the deadline passed)        *)
(*   port    the generation of its shared port (->app_port), or None       *)
(*   list    "ack" (app->ack_waiting_req), "requeue" (app->requeue_req)    *)
(*   cancel  ->msg_info.cancel: "Q" queued, "R" retracted, "C" claimed     *)
(*   pc      a handler of the engine is between two steps: "first" before  *)
(*           the first send, "send" in nxt_router_app_resend() before its  *)
(*           send                                                          *)
(*   work    r->requeue_work is posted: "resend" or "requeue"              *)
(*   timer   r->requeue_timer is armed (the new queue was full)            *)
(*   mark    r->resend_app is set                                          *)
(*   runs    how many times a process took the request                     *)
(* que[g][r] is the tracking word of the item in the queue of generation   *)
(* g: "none", "queued", or "taken" after the CAS of a process.             *)
(*                                                                         *)
(* Abstractions:                                                           *)
(*   - Each request has its own engine, which is a superset.  The main     *)
(*     thread runs the restart, the start and the close of processes.      *)
(*     Work that is posted twice before it runs would break the work list: *)
(*     the model sets bad.work.                                            *)
(*   - The restart is one step.  In C the requests leave app->requeue_req  *)
(*     one by one, each under app->mutex.                                  *)
(*   - The queue is a set.  The new queue can be full once for each        *)
(*     request (AllowFull); the ten retries and the 503 after them are not *)
(*     modeled.                                                            *)
(*   - The claim of a process and its acknowledgement are one step.        *)
(*   - No process dies in a request.  So a claimed request is always       *)
(*     acknowledged, and the 503 of nxt_router_app_requeue_handler() for a *)
(*     request that a dead process took is not reachable.                  *)
(*   - A process with one context reads the QUIT when it runs no request.  *)
(*     One with more contexts can read it at any time; each context ends   *)
(*     its request before it stops.  That is a blocking application.  An   *)
(*     asynchronous one ends its requests with an error, because this QUIT *)
(*     has no parameter.                                                   *)
(*   - A process start always succeeds, "spare" is 0, the idle timer does  *)
(*     not run (see FreeUnitIdleStop), and the application is not removed. *)
(*   - The doorbells that wait for the old socket hold the port in C.  The *)
(*     pull request releases them when the last old process exits (at      *)
(*     8c7efab5 2380).  They are not modeled.                              *)
(***************************************************************************)
EXTENDS Integers, FiniteSets, TLC

CONSTANTS
    Procs,          \* process ids: 1..n, used again after the exit
    Reqs,           \* requests
    None,           \* "no port", "no process"
    Max,            \* "processes": {"max"}
    Ctx,            \* contexts of a process
    Restarts,       \* how many restarts can come
    Leavers,        \* requests that can end before the acknowledgement
    Stuck,          \* requests that the application never finishes
    AllowFull,      \* the new queue can be full
    KeepOpen, ResendAll, MarkInWork

VARIABLES
    cur,            \* app->generation, the current shared port
    port,           \* shared port of a generation: [refs, closed]
    que,            \* the tracking words
    ps,             \* processes
    rq,             \* requests
    cnt,            \* counters of the application
    bad             \* [closed, work, out]

vars == <<cur, port, que, ps, rq, cnt, bad>>

Gens == 0..Restarts

Running(p) == {r \in Reqs : rq[r].at = p /\ rq[r].app = "yes"}

Listed(q) == {r \in Reqs : q[r].list = "ack"}

(***************************************************************************)
(* The start of a process.                                                 *)
(***************************************************************************)

\* nxt_router_app_can_start() (src/nxt_router.h:335) and
\* nxt_router_app_need_start() (2720).  "hold" is the start that waits for
\* the requeue handlers; it is counted in pending_processes.
WantStart(n, q) ==
    /\ n.proc + n.pend < Max
    /\ n.pend = 0
    /\ n.reqp = 0
    /\ Cardinality({r \in Reqs : q[r].s \in {"wait", "acked"}})
          > Ctx * n.proc + n.pend

FreeIds(x) == {p \in Procs : x[p].st = "off"}

\* nxt_router_start_app_process() (1363): the process gets the shared port
\* of the generation "g".
Start(x, g) ==
    LET p == CHOOSE p \in FreeIds(x) : \A y \in FreeIds(x) : p <= y
    IN [x EXCEPT ![p] = [st |-> "starting", gen |-> g,
                         quit |-> FALSE, off |-> FALSE]]

\* Set ps', cnt' and bad'.
StartIf(want, x, n, b, g) ==
    IF want /\ FreeIds(x) # {}
    THEN ps' = Start(x, g) /\ cnt' = [n EXCEPT !.pend = @ + 1] /\ bad' = b
    ELSE ps' = x /\ cnt' = n /\ bad' = [b EXCEPT !.out = @ \/ want]

(***************************************************************************)
(* References and the queue.                                               *)
(***************************************************************************)

\* nxt_port_use(port, -1): the last one releases the port.  With KeepOpen
\* the release closes it.
Unref(x, g) ==
    [x EXCEPT ![g].refs = @ - 1, ![g].closed = @ \/ x[g].refs = 1]

\* A use of the queue of generation g.
Touch(b, g) == [b EXCEPT !.closed = @ \/ port[g].closed]

\* Post r->requeue_work for the requests of the set "rs".
Post(q, rs, kind) ==
    [r \in Reqs |-> IF r \in rs
                    THEN [q[r] EXCEPT !.list = "none", !.work = kind,
                             !.mark = @ \/ (kind = "resend" /\ ~MarkInWork)]
                    ELSE q[r]]

PostBad(b, q, rs) ==
    [b EXCEPT !.work = @ \/ \E r \in rs : q[r].work # "none"]

Init ==
    /\ cur = 0
    /\ port = [g \in Gens |-> [refs |-> IF g = 0 THEN 1 ELSE 0,
                               closed |-> FALSE]]
    /\ que = [g \in Gens |-> [r \in Reqs |-> "none"]]
    /\ ps = [p \in Procs |-> [st |-> "off", gen |-> 0, quit |-> FALSE,
                              off |-> FALSE]]
    /\ rq = [r \in Reqs |-> [s |-> "new", port |-> None, list |-> "none",
                             cancel |-> "Q", pc |-> "idle", work |-> "none",
                             timer |-> FALSE, tried |-> FALSE,
                             mark |-> FALSE, runs |-> 0, at |-> None,
                             app |-> "no", ackp |-> FALSE]]
    /\ cnt = [proc |-> 0, pend |-> 0, reqp |-> 0, resp |-> 0, hold |-> FALSE]
    /\ bad = [closed |-> FALSE, work |-> FALSE, out |-> FALSE]

(***************************************************************************)
(* The engine of a request.                                                *)
(***************************************************************************)

\* nxt_router_app_port_get() (9697).
Arrive(r) ==
    /\ rq[r].s = "new"
    /\ LET q == [rq EXCEPT ![r].s = "wait", ![r].port = cur,
                           ![r].list = "ack", ![r].pc = "first"]
       IN /\ rq' = q
          /\ StartIf(WantStart(cnt, q), ps, cnt, bad, cur)
    /\ port' = [port EXCEPT ![cur].refs = @ + 1]
    /\ UNCHANGED <<cur, que>>

\* nxt_router_app_prepare_request() (9881), in the same handler.
FirstSend(r) ==
    /\ rq[r].pc = "first"
    /\ que' = [que EXCEPT ![rq[r].port][r] = "queued"]
    /\ bad' = Touch(bad, rq[r].port)
    /\ rq' = [rq EXCEPT ![r].pc = "idle"]
    /\ UNCHANGED <<cur, port, ps, cnt>>

\* nxt_router_msg_retract() (1417): the CAS runs once for each send.
CanRetract(r) ==
    \/ rq[r].cancel = "R"
    \/ rq[r].cancel = "Q" /\ que[rq[r].port][r] = "queued"

RetractQue(r) ==
    IF rq[r].cancel = "Q" /\ que[rq[r].port][r] = "queued"
    THEN [que EXCEPT ![rq[r].port][r] = "none"] ELSE que

RetractBad(r) == IF rq[r].cancel = "Q" THEN Touch(bad, rq[r].port) ELSE bad

\* A client close or a deadline: nxt_request_rpc_data_unlink() (1544).
Leave(r) ==
    /\ r \in Leavers
    /\ rq[r].pc = "idle"
    /\ rq[r].s = "wait"
    /\ que' = RetractQue(r)
    /\ bad' = RetractBad(r)
    /\ port' = Unref(port, rq[r].port)
    /\ rq' = [rq EXCEPT ![r].s = "gone", ![r].port = None, ![r].list = "none"]
    /\ UNCHANGED <<cur, ps, cnt>>

\* nxt_router_req_headers_ack_handler() (7125).  When the process was idle,
\* nxt_router_app_port_busy() (8218) can start another one.
Ack(r) ==
    /\ rq[r].pc = "idle"
    /\ rq[r].ackp
    /\ LET q == [rq EXCEPT ![r].s = "acked", ![r].ackp = FALSE,
                            ![r].list = "none", ![r].port = None]
           idle == \A x \in Reqs : rq[x].at = rq[r].at => rq[x].s # "acked"
       IN IF rq[r].s = "wait"
          THEN /\ rq' = q
               /\ port' = Unref(port, rq[r].port)
               /\ StartIf(idle /\ WantStart(cnt, q), ps, cnt, bad, cur)
          ELSE /\ rq' = [rq EXCEPT ![r].ackp = FALSE]
               /\ UNCHANGED <<port, ps, cnt, bad>>
    /\ UNCHANGED <<cur, que>>

Answer(r) ==
    /\ rq[r].pc = "idle"
    /\ rq[r].s = "acked"
    /\ rq[r].app = "done"
    /\ rq' = [rq EXCEPT ![r].s = "done"]
    /\ UNCHANGED <<cur, port, que, ps, cnt, bad>>

\* nxt_router_app_requeue_handler() (8904), after the last process exited.
\* The last handler starts the process that nxt_router_app_port_close()
\* reserved.
Requeue(r) ==
    /\ rq[r].work = "requeue"
    /\ rq[r].pc = "idle"
    /\ LET ok == CanRetract(r)
           wait == rq[r].s = "wait"
           n == [cnt EXCEPT !.reqp = @ - 1]
           last == n.reqp = 0
           b == IF wait THEN RetractBad(r) ELSE bad
       IN /\ rq' = [rq EXCEPT ![r].work = "none",
                              ![r].s = IF wait /\ ~ok THEN "failed" ELSE @,
                              ![r].port = IF wait /\ ~ok THEN None ELSE @,
                              ![r].cancel = IF wait /\ ok THEN "R" ELSE @,
                              ![r].list = IF wait /\ ok THEN "requeue"
                                          ELSE "none"]
          /\ que' = IF wait THEN RetractQue(r) ELSE que
          /\ port' = IF wait /\ ~ok THEN Unref(port, rq[r].port) ELSE port
          /\ StartIf(last, ps, IF last THEN [n EXCEPT !.hold = FALSE,
                                                      !.pend = 0]
                               ELSE n, b, cur)
    /\ UNCHANGED cur

\* nxt_router_app_resend() (9100) up to the unlock of app->mutex.  It runs
\* from the posted work or from the retry timer.
ResendDone(q, n, r) ==
    /\ rq' = [q EXCEPT ![r].mark = FALSE]
    /\ cnt' = [n EXCEPT !.resp = IF q[r].mark THEN @ - 1 ELSE @]

Resend(r) ==
    /\ rq[r].pc = "idle"
    /\ rq[r].work = "resend" \/ rq[r].timer
    /\ LET posted == rq[r].work = "resend"
           q == [rq EXCEPT ![r].work = IF posted THEN "none" ELSE @,
                           ![r].timer = IF posted THEN @ ELSE FALSE,
                           ![r].mark = @ \/ (posted /\ MarkInWork)]
           ok == ~ResendAll \/ CanRetract(r)
           new == IF ResendAll THEN cur ELSE rq[r].port
           start == cnt.proc = 0 /\ cnt.pend = 0
       IN IF rq[r].s # "wait"
          THEN \* Answered, or acknowledged meanwhile.
               /\ ResendDone(q, cnt, r)
               /\ UNCHANGED <<port, que, ps, bad>>
          ELSE IF ~ok
          THEN \* An old process took it: wait for the acknowledgement.
               /\ ResendDone([q EXCEPT ![r].list = "ack",
                                       ![r].cancel = "C"], cnt, r)
               /\ bad' = RetractBad(r)
               /\ UNCHANGED <<port, que, ps>>
          ELSE LET q2 == [q EXCEPT ![r].cancel = "Q", ![r].list = "ack",
                                   ![r].port = new, ![r].pc = "send"]
               IN /\ rq' = q2
                  /\ que' = IF ResendAll THEN RetractQue(r) ELSE que
                  /\ port' = IF ResendAll
                             THEN Unref([port EXCEPT ![new].refs = @ + 1],
                                        rq[r].port)
                             ELSE port
                  /\ StartIf(start /\ WantStart(cnt, q2), ps, cnt,
                             IF ResendAll THEN RetractBad(r) ELSE bad, cur)
    /\ UNCHANGED cur

\* The send of nxt_router_app_resend() and what follows (9152-9212).
ResendSend(r) ==
    /\ rq[r].pc = "send"
    /\ bad' = Touch(bad, rq[r].port)
    /\ \/ /\ que' = [que EXCEPT ![rq[r].port][r] = "queued"]
          /\ ResendDone([rq EXCEPT ![r].pc = "idle"], cnt, r)
       \/ \* NXT_AGAIN: the queue is full.
          /\ AllowFull
          /\ ~rq[r].tried
          /\ UNCHANGED que
          /\ LET q == [rq EXCEPT ![r].pc = "idle", ![r].tried = TRUE,
                                 ![r].cancel = "R"]
             IN IF rq[r].list = "none"
                THEN \* The request is that handler's now (9180).
                     ResendDone(q, cnt, r)
                ELSE /\ rq' = [q EXCEPT ![r].list = "none", ![r].timer = TRUE]
                     /\ UNCHANGED cnt
    /\ UNCHANGED <<cur, port, ps>>

(***************************************************************************)
(* The processes.                                                          *)
(***************************************************************************)

\* The CAS in nxt_app_queue_recv_claim() (src/nxt_app_queue.h:210).  The
\* process has its own mapping of the queue.
Take(p, r) ==
    /\ ps[p].st = "run"
    /\ ~ps[p].off
    /\ Cardinality(Running(p)) < Ctx
    /\ que[ps[p].gen][r] = "queued"
    /\ que' = [que EXCEPT ![ps[p].gen][r] = "taken"]
    /\ rq' = [rq EXCEPT ![r].runs = @ + 1, ![r].at = p, ![r].app = "yes",
                        ![r].ackp = TRUE]
    /\ UNCHANGED <<cur, port, ps, cnt, bad>>

Finish(r) ==
    /\ rq[r].app = "yes"
    /\ r \notin Stuck
    /\ rq' = [rq EXCEPT ![r].app = "done"]
    /\ UNCHANGED <<cur, port, que, ps, cnt, bad>>

ReadQuit(p) ==
    /\ ps[p].st = "run"
    /\ ps[p].quit
    /\ ~ps[p].off
    /\ Ctx > 1 \/ Running(p) = {}
    /\ ps' = [ps EXCEPT ![p].off = TRUE]
    /\ UNCHANGED <<cur, port, que, rq, cnt, bad>>

(***************************************************************************)
(* The main thread of the router.                                          *)
(***************************************************************************)

\* nxt_router_app_port_ready() (7295).  A process of an old generation is
\* told to quit (7470).
Ready(p) ==
    /\ ps[p].st = "starting"
    /\ LET n == [cnt EXCEPT !.pend = @ - 1]
           rs == {r \in Reqs : rq[r].list = "requeue"}
       IN IF ps[p].gen # cur
          THEN /\ StartIf(WantStart(n, rq), [ps EXCEPT ![p].st = "off"], n,
                          bad, cur)
               /\ UNCHANGED rq
          ELSE /\ ps' = [ps EXCEPT ![p].st = "run"]
               /\ rq' = Post(rq, rs, "resend")
               /\ cnt' = [n EXCEPT !.proc = @ + 1,
                                   !.resp = @ + Cardinality(rs)]
               /\ bad' = PostBad(bad, rq, rs)
    /\ UNCHANGED <<cur, port, que>>

\* The exit of a process and nxt_router_app_port_close() (8620), after the
\* engines read its messages (freeunit#1051).  When it was the last one, the
\* requests of ack_waiting_req go through Requeue first (8772-8815).
Close(p) ==
    /\ ps[p].st = "run"
    /\ ps[p].off
    /\ Running(p) = {}
    /\ \A r \in Reqs : rq[r].at = p => ~rq[r].ackp /\ rq[r].s # "acked"
    /\ LET n == [cnt EXCEPT !.proc = @ - 1]
           q == [r \in Reqs |-> IF rq[r].at = p THEN [rq[r] EXCEPT !.at = None]
                                ELSE rq[r]]
           x == [ps EXCEPT ![p].st = "off", ![p].off = FALSE,
                           ![p].quit = FALSE]
           want == WantStart(n, q)
           rs == Listed(q)
       IN IF want /\ n.proc = 0 /\ rs # {}
          THEN /\ rq' = Post(q, rs, "requeue")
               /\ cnt' = [n EXCEPT !.reqp = Cardinality(rs), !.pend = 1,
                                   !.hold = TRUE]
               /\ bad' = PostBad(bad, q, rs)
               /\ ps' = x
          ELSE /\ rq' = q
               /\ StartIf(want, x, n, bad, cur)
    /\ UNCHANGED <<cur, port, que>>

\* nxt_router_app_restart_handler() (2286).
Restart ==
    /\ cur < Restarts
    /\ cur' = cur + 1
    /\ LET rs == IF ResendAll
                 THEN {r \in Reqs : rq[r].list \in {"ack", "requeue"}} ELSE {}
           x == [port EXCEPT ![cur + 1].refs = 1]
       IN /\ rq' = Post(rq, rs, "resend")
          /\ cnt' = [cnt EXCEPT !.resp = @ + Cardinality(rs)]
          /\ bad' = PostBad(bad, rq, rs)
          /\ port' = IF KeepOpen THEN Unref(x, cur)
                     ELSE [x EXCEPT ![cur].refs = @ - 1,
                                    ![cur].closed = TRUE]
    /\ ps' = [p \in Procs |-> IF ps[p].st = "run"
                              THEN [ps[p] EXCEPT !.quit = TRUE] ELSE ps[p]]
    /\ UNCHANGED que

(***************************************************************************)
(* The specification.                                                      *)
(***************************************************************************)

Next ==
    \/ Restart
    \/ \E r \in Reqs : \/ Arrive(r) \/ FirstSend(r) \/ Leave(r) \/ Ack(r)
                       \/ Answer(r) \/ Requeue(r) \/ Resend(r)
                       \/ ResendSend(r) \/ Finish(r)
    \/ \E p \in Procs : \/ Ready(p) \/ ReadQuit(p) \/ Close(p)
                        \/ \E r \in Reqs : Take(p, r)

Spec == Init /\ [][Next]_vars

\* No fairness for a new request, a client that leaves and a restart.
Fairness ==
    /\ \A r \in Reqs : /\ WF_vars(FirstSend(r)) /\ WF_vars(Ack(r))
                       /\ WF_vars(Answer(r)) /\ WF_vars(Requeue(r))
                       /\ WF_vars(Resend(r)) /\ WF_vars(ResendSend(r))
                       /\ WF_vars(Finish(r))
                       /\ WF_vars(\E p \in Procs : Take(p, r))
    /\ \A p \in Procs : WF_vars(Ready(p)) /\ WF_vars(ReadQuit(p))
                        /\ WF_vars(Close(p))

FairSpec == Spec /\ Fairness

(***************************************************************************)
(* Properties.                                                             *)
(***************************************************************************)

TypeOK ==
    /\ cur \in Gens
    /\ port \in [Gens -> [refs : 0..(Cardinality(Reqs) + 1), closed : BOOLEAN]]
    /\ que \in [Gens -> [Reqs -> {"none", "queued", "taken"}]]
    /\ ps \in [Procs -> [st : {"off", "starting", "run"}, gen : Gens,
                         quit : BOOLEAN, off : BOOLEAN]]
    /\ rq \in [Reqs -> [s : {"new", "wait", "acked", "done", "failed", "gone"},
                        port : Gens \cup {None},
                        list : {"none", "ack", "requeue"},
                        cancel : {"Q", "R", "C"},
                        pc : {"idle", "first", "send"},
                        work : {"none", "resend", "requeue"},
                        timer : BOOLEAN, tried : BOOLEAN, mark : BOOLEAN,
                        runs : 0..3, at : Procs \cup {None},
                        app : {"no", "yes", "done"}, ackp : BOOLEAN]]
    /\ cnt \in [proc : 0..Max, pend : 0..1, reqp : 0..Cardinality(Reqs),
                resp : 0..(2 * Cardinality(Reqs)), hold : BOOLEAN]

\* The router does not use the queue of a closed port.
NoClosedQueue == ~bad.closed

\* r->requeue_work is not posted again before it runs.
WorkOnce == ~bad.work

\* No request runs two times.
RunsOnce == \A r \in Reqs : rq[r].runs <= 1

\* A request that no client and no deadline ended gets no error.
NoError == \A r \in Reqs : rq[r].s # "failed"

\* The references of a shared port, and an old port is closed with the last.
RefsMatch ==
    \A g \in Gens :
        /\ port[g].refs = Cardinality({r \in Reqs : rq[r].port = g})
                          + (IF g = cur THEN 1 ELSE 0)
        /\ port[g].closed = (g < cur /\ port[g].refs = 0)

\* app->resend_pending counts the requests on their way between the lists.
\* A count that is left over stops the idle timer for ever.
ResendCount ==
    cnt.resp = Cardinality({r \in Reqs : rq[r].work = "resend"})
               + Cardinality({r \in Reqs : rq[r].mark /\
                                (MarkInWork \/ rq[r].work # "resend")})

PoolEnough == ~bad.out

\* Each request that waits is answered.
Served ==
    \A r \in Reqs \ (Leavers \cup Stuck) : rq[r].s = "wait" ~> rq[r].s = "done"

=============================================================================
