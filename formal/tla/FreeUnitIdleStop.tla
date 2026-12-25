--------------------------- MODULE FreeUnitIdleStop ---------------------------
(***************************************************************************)
(* The stop of an idle application process by the router's idle timer, the *)
(* start of a process in its place, and the requests that wait meanwhile.  *)
(*                                                                         *)
(* FreeUnitIdle checks the idle lists for a fixed set of processes.  It    *)
(* says itself that it has no process start and no WebSocket, and its pin  *)
(* is older than freeunit#1111.  This module has them, and leaves the two  *)
(* idle lists out: "idle" is one set here.                                 *)
(*                                                                         *)
(* Pin: master 0ae73b76.  Line numbers without a file are of               *)
(* src/nxt_router.c at the pin.  The code before freeunit#1111 is          *)
(* fb6cb2fa, the parent of 6c4bd867 ("at fb6cb2fa").                       *)
(*                                                                         *)
(* The router (counters of nxt_app_t):                                     *)
(*   cnt.proc  app->processes: + 1 when a process registers (7495), - 1    *)
(*             when its main port closes (8684) or when the timer gives    *)
(*             the slot back (9313).                                       *)
(*   cnt.read  app->port_hash_count: the readers of the shared queue, one  *)
(*             for each context port (1782, 7497, 8659, 9314).             *)
(*   rt[p].quit  port->quit_sent of the main port: 0, 1 (the timer sent    *)
(*             QUIT), 2 (NXT_PORT_QUIT_SLOT_FREE, the slot was given back  *)
(*             while the process lives) or 3 (the fix: the last QUIT was   *)
(*             sent).                                                      *)
(* A process starts when nxt_router_app_can_start() (src/nxt_router.h:335) *)
(* and nxt_router_app_need_start() (2720) both hold.  The router tests     *)
(* them when a request comes (9697), at an acknowledgement (8218), when a  *)
(* process closes (8620) and when the timer gives a slot back (9267).      *)
(*                                                                         *)
(* The process (libunit, src/nxt_unit.c):                                  *)
(*   cx[p][c]  "ready": the context reads the shared queue.                *)
(*             "drain": a graceful QUIT cleared ->ready, and the context   *)
(*             waits for the end of its requests (8568).                   *)
(*             "off": ->online is 0.  Its run loop ended, so the context   *)
(*             reads no port any more (6767).                              *)
(*   Context 0 is the main context.  Only it gets the first QUIT of the    *)
(*   router.  It sends the QUIT on to the other contexts (8646-8663),      *)
(*   unless a graceful QUIT finds it not ready (skip_graceful_broadcast,   *)
(*   8588).                                                                *)
(*   The process exits when every context is off: the main thread joins    *)
(*   the others (src/python/nxt_python.c:544).                             *)
(*                                                                         *)
(* Switches.  KeepUntilExit FALSE is fb6cb2fa: the timer takes the port    *)
(* out of the application, gives the slot back at once and sends a QUIT    *)
(* with no parameter.  TRUE is master.  The next ones are FALSE on master  *)
(* and TRUE in the fix, branch fix/idle-timer-bounds at 00baee7c           *)
(* ("at 00baee7c"):                                                        *)
(*   LimitWait      the timer keeps an idle process for a waiting request  *)
(*                  only for 2 s.  Then it sends the QUIT and gives the    *)
(*                  slot back in the same step (at 00baee7c 9507, 9579).   *)
(*   FreeWhenWait   while requests wait, the slot of a stopped process is  *)
(*                  given back 2 s after the QUIT, also if the process     *)
(*                  still works (at 00baee7c 9408).                        *)
(*   CountWork      a process that lost its slot counts in port_hash_count *)
(*                  for the requests that it runs (at 00baee7c 7169, 8552, *)
(*                  9278).                                                 *)
(*   LastQuit       a process that lost its slot and has no client for 5 s *)
(*                  gets a QUIT with no parameter (at 00baee7c 9395).      *)
(* The next four say how that last QUIT is sent.  They have no effect when *)
(* LastQuit is FALSE.                                                      *)
(*   QuitAllPorts   it goes to each context port, and not only to the main *)
(*                  port (at 00baee7c 9329).                               *)
(*   ReadFirst      it waits until every context has read its messages     *)
(*                  (at 00baee7c 9392).                                    *)
(*   EndAbandoned   it does not wait for a request that the router gave up *)
(*                  on: 503 at the deadline (at 00baee7c 9387).            *)
(*   QuitWhileWait  it is sent also while a request waits.                 *)
(* EndAbandoned and QuitWhileWait were FALSE in the first version of the   *)
(* fix.                                                                    *)
(* AbandonOnLeave is freeunit#1013, which is open: a client that closes    *)
(* leaves its request abandoned, so the port is detached and not idle.     *)
(*                                                                         *)
(* Time.  There is no clock.  FastFirst TRUE says: a wait of seconds (5 s  *)
(* of NXT_ROUTER_IDLE_QUIT_WAIT, 2 s of NXT_ROUTER_IDLE_REQ_WAIT) ends     *)
(* only when no step of the router or of libunit is ready to run, and when *)
(* no last QUIT is due, because the timer looks for that one each second.  *)
(* FALSE lets such a wait end at any moment, which is a superset.  The     *)
(* idle timeout itself is not restricted: that is "idle_timeout": 0.  One  *)
(* thing stays with FALSE: the router handles an acknowledgement in less   *)
(* than 5 s.                                                               *)
(*                                                                         *)
(* The rule for live processes.  The router gives a slot back while the    *)
(* process lives, so "max" is not a bound on live processes, by design of  *)
(* freeunit#1111.  LiveBound says what is left of the bound: for each slot *)
(* at most two processes live that no client waits for, the one that holds *)
(* the slot and one that lost it and handles its last QUIT.  A process     *)
(* that lost its slot and still has a client (one that waits for an        *)
(* answer, or an open WebSocket) is not counted.                           *)
(*                                                                         *)
(* Abstractions:                                                           *)
(*   - One application.  Process ids are used again after the exit, so a   *)
(*     run has no bound on the number of starts.  PoolEnough says that no  *)
(*     start was refused because the ids ran out.                          *)
(*   - A start always succeeds.  All contexts register with the main port. *)
(*   - "queued" is app->ack_waiting_req with the message in the shared     *)
(*     queue.  "claimed" is the same list, the message taken, the          *)
(*     acknowledgement on its way.  The retraction and the resend after    *)
(*     the death of the last process (requeue_req, resend_pending) leave   *)
(*     the request "queued" here.                                          *)
(*   - A claim and its acknowledgement are one step of the process.        *)
(*   - A request that waits in the queue has no deadline.  So a dead       *)
(*     application shows as a request that waits for ever, and not as an   *)
(*     endless row of 503 answers.                                         *)
(*   - The exit of a process and nxt_router_app_port_close() are one step, *)
(*     after the router read every message of the process (freeunit#1051). *)
(*   - A process exits only because of a QUIT.  No crash, no               *)
(*     "limits": {"requests"}, no configuration change, no shutdown.       *)
(*   - Of the messages of a port queue only the QUITs are modeled, and with*)
(*     LateFrames a WebSocket frame that comes too late.                   *)
(*   - The QUIT can always be sent.  The branch that puts the port back    *)
(*     after a failed send (9471-9489) is not modeled.                     *)
(*   - Detached work of the application (PHP) is not modeled.  The router's*)
(*     own mark for a request that it gave up on is (rt[p].det).           *)
(***************************************************************************)
EXTENDS Integers, Sequences, FiniteSets, TLC

CONSTANTS
    Procs,          \* process ids: 1..n
    Ctxs,           \* contexts of a process: 0..n-1, 0 is the main one
    Reqs,           \* requests
    None,           \* "no process"
    Max,            \* "processes": {"max"}
    Spare,          \* "processes": {"spare"}
    Blocking,       \* TRUE: a context that runs a request reads nothing
                    \*   (WSGI, PHP).  FALSE: it reads on (ASGI, Node.js)
    Stuck,          \* requests that the application never finishes
    Leavers,        \* requests whose client can close before the answer
    WsReqs,         \* requests that become a WebSocket
    TimeoutSet,     \* "limits": {"timeout"} is not 0
    FastFirst,      \* see "Time" above
    \* Switches, see above.
    KeepUntilExit, LimitWait, FreeWhenWait, CountWork,
    LastQuit, QuitAllPorts, ReadFirst, EndAbandoned, QuitWhileWait,
    AbandonOnLeave,
    \* More of the environment.
    SplitRelay,     \* TRUE: the main context takes the graceful QUIT from its
                    \*   queue in one step and sends it on in the next one
    LateFrames      \* TRUE: the router can send a WebSocket frame to a
                    \*   context that has ended the WebSocket

VARIABLES
    st,             \* process: "off", "starting", "run"
    cx,             \* context: "ready", "drain", "off"
    inbox,          \* the queue of a context port: "G" the graceful QUIT, "N"
                    \*   the QUIT with no parameter, "M" a WebSocket frame.
                    \*   "F" is no message: the main context must send the
                    \*   graceful QUIT on (SplitRelay)
    rt,             \* the router view of the main port of a process
    cnt,            \* [proc, read, out]: the counters; out: ids ran out
    rq              \* the requests

vars == <<st, cx, inbox, rt, cnt, rq>>

NCtx == Cardinality(Ctxs)

Max2(a, b) == IF a > b THEN a ELSE b

\* The requests that the application still runs on a context, or a process.
RunsOn(p, c) == {r \in Reqs : rq[r].run = "yes" /\ rq[r].at = p
                              /\ rq[r].c = c}

\* A context whose thread is inside the application.
Blocked(p, c) == Blocking /\ RunsOn(p, c) # {}

FreshPort == [reg |-> FALSE, active |-> 0, ws |-> 0, det |-> 0,
              idle |-> FALSE, quit |-> 0]

(***************************************************************************)
(* The start of a process.                                                 *)
(***************************************************************************)

\* app->active_requests: linked requests that are not upgraded.
ActiveReqs(q) ==
    Cardinality({r \in Reqs : q[r].s \in {"queued", "claimed", "acked"}})

Pending(s) == Cardinality({p \in Procs : s[p] = "starting"})

IdleCount(t) == Cardinality({p \in Procs : t[p].idle})

\* nxt_router_app_can_start() (src/nxt_router.h:335).  The counter is
\* unsigned: below zero it is a very large number.
CanStart(n, s) ==
    /\ n.proc >= 0
    /\ n.proc + Pending(s) < Max
    /\ Pending(s) < Max2(Spare, 1)

\* nxt_router_app_need_start() (2720).
NeedStart(n, s, t, q) ==
    \/ ActiveReqs(q) > n.read + Pending(s)
    \/ Spare > IdleCount(t) + Pending(s)

WantStart(n, s, t, q) == CanStart(n, s) /\ NeedStart(n, s, t, q)

FreeIds(s) == {p \in Procs : s[p] = "off" /\ ~rt[p].idle}

\* Set st' and cnt' after a change: "s", "n", "t" and "q" are the values
\* after the change, "want" is the test of the caller.
StartIf(want, s, n) ==
    IF want /\ FreeIds(s) # {}
    THEN LET p == CHOOSE p \in FreeIds(s) : \A x \in FreeIds(s) : p <= x
         IN st' = [s EXCEPT ![p] = "starting"] /\ cnt' = n
    ELSE st' = s /\ cnt' = [n EXCEPT !.out = @ \/ want]

(***************************************************************************)
(* The port of a process in the router.                                    *)
(***************************************************************************)

\* nxt_router_app_port_idle() (8260).  Before #1111 there is no test of
\* quit_sent, and "quit" is never set.
ToIdle(x) == [x EXCEPT !.idle = @ \/ (/\ x.quit = 0 /\ x.active = 0
                                      /\ x.ws = 0 /\ x.det = 0)]

\* nxt_router_port_slot_free() (src/nxt_router.h:308).
SlotFree(x) == x.quit >= 2

\* CountWork: the reader count of a process that lost its slot follows its
\* active requests.  "d" is the change of active_requests.
WorkCount(x, d) ==
    IF CountWork /\ SlotFree(x) THEN [cnt EXCEPT !.read = @ + d] ELSE cnt

Init ==
    /\ st = [p \in Procs |-> "off"]
    /\ cx = [p \in Procs |-> [c \in Ctxs |-> "off"]]
    /\ inbox = [p \in Procs |-> [c \in Ctxs |-> <<>>]]
    /\ rt = [p \in Procs |-> FreshPort]
    /\ cnt = [proc |-> 0, read |-> 0, out |-> FALSE]
    /\ rq = [r \in Reqs |-> [s |-> "new", run |-> "no", at |-> None,
                             c |-> 0, ab |-> FALSE]]

\* nxt_router_app_port_ready() (7295) with NXT_APR_NEW_PORT.
StartDone(p) ==
    /\ st[p] = "starting"
    /\ st' = [st EXCEPT ![p] = "run"]
    /\ cx' = [cx EXCEPT ![p] = [c \in Ctxs |-> "ready"]]
    /\ rt' = [rt EXCEPT ![p] = [FreshPort EXCEPT !.reg = TRUE,
                                                 !.idle = TRUE]]
    /\ cnt' = [cnt EXCEPT !.proc = @ + 1, !.read = @ + NCtx]
    /\ inbox' = [inbox EXCEPT ![p] = [c \in Ctxs |-> <<>>]]
    /\ UNCHANGED rq

(***************************************************************************)
(* The requests.                                                           *)
(***************************************************************************)

\* nxt_router_app_port_get() (9697).  With no process and none pending the
\* request is answered 503 at once ("unanswerable", 9677).
Arrive(r) ==
    /\ rq[r].s = "new"
    /\ LET q == [rq EXCEPT ![r].s = "queued"]
           want == WantStart(cnt, st, rt, q)
       IN /\ StartIf(want, st, cnt)
          /\ rq' = IF ~want /\ cnt.proc = 0 /\ Pending(st) = 0
                   THEN [r2 \in Reqs |->
                           IF q[r2].s = "queued"
                           THEN [q[r2] EXCEPT !.s = "failed"] ELSE q[r2]]
                   ELSE q
    /\ UNCHANGED <<cx, inbox, rt>>

\* A context takes a request from the shared queue and sends
\* REQ_HEADERS_ACK (src/nxt_unit.c:6939, 2307).
Take(p, c, r) ==
    /\ st[p] = "run"
    /\ cx[p][c] = "ready"
    /\ ~Blocked(p, c)
    /\ rq[r].s = "queued"
    /\ rq' = [rq EXCEPT ![r].s = "claimed", ![r].run = "yes",
                        ![r].at = p, ![r].c = c]
    /\ UNCHANGED <<st, cx, inbox, rt, cnt>>

\* The application ends the request.  For a WebSocket: one side closes it.
\* A draining context then quits (src/nxt_unit.c:2689).
Finish(r) ==
    /\ rq[r].run = "yes"
    /\ r \notin Stuck
    /\ r \in WsReqs => rq[r].s = "ws"
    /\ LET p == rq[r].at
           c == rq[r].c
       IN cx' = IF cx[p][c] = "drain" /\ RunsOn(p, c) = {r}
                THEN [cx EXCEPT ![p][c] = "off"] ELSE cx
    /\ rq' = [rq EXCEPT ![r].run = "done"]
    /\ UNCHANGED <<st, inbox, rt, cnt>>

\* nxt_router_req_headers_ack_handler() (7125).  Before #1111 the main port
\* of a process that the timer took is not in app->port_hash any more, so
\* the router answers 500 (7154).  The port of another context is.
RouterAck(r) ==
    /\ rq[r].s = "claimed"
    /\ LET p == rq[r].at
           q == [rq EXCEPT ![r].s = "acked"]
           t == [rt EXCEPT ![p].active = @ + 1, ![p].idle = FALSE]
       IN IF rt[p].reg \/ rq[r].c # 0
          THEN /\ rq' = q
               /\ rt' = t
               \* nxt_router_app_port_busy() (8218)
               /\ StartIf(rt[p].idle /\ WantStart(cnt, st, t, q), st,
                          WorkCount(rt[p], 1))
          ELSE /\ rq' = [rq EXCEPT ![r].s = "failed"]
               /\ UNCHANGED <<rt, st, cnt>>
    /\ UNCHANGED <<cx, inbox>>

\* The 101 answer: NXT_APR_UPGRADE (7018).
Upgrade(r) ==
    /\ r \in WsReqs
    /\ rq[r].s = "acked"
    /\ rq[r].run = "yes"
    /\ rq' = [rq EXCEPT ![r].s = "ws"]
    /\ rt' = [rt EXCEPT ![rq[r].at].active = @ - 1,
                        ![rq[r].at].ws = @ + 1]
    /\ cnt' = WorkCount(rt[rq[r].at], -1)
    /\ UNCHANGED <<st, cx, inbox>>

\* The last message of the application, or an error message of a context
\* that quit with the request active: unlink (1544) and port release (8478),
\* or nxt_router_app_abandoned_settle() (8417).
RouterDone(r) ==
    /\ rq[r].run \in {"done", "error"}
    /\ rq[r].s \in {"acked", "ws"} \/ rq[r].ab
    /\ LET p == rq[r].at
           x == rt[p]
       IN rt' = [rt EXCEPT ![p] =
                    ToIdle(IF rq[r].ab THEN [x EXCEPT !.det = @ - 1]
                           ELSE IF rq[r].s = "ws" THEN [x EXCEPT !.ws = @ - 1]
                           ELSE [x EXCEPT !.active = @ - 1])]
    /\ rq' = [rq EXCEPT ![r].ab = FALSE,
                        ![r].s = IF rq[r].ab THEN @
                                 ELSE IF rq[r].run = "done" THEN "answered"
                                 ELSE "failed"]
    /\ cnt' = IF rq[r].s = "acked" THEN WorkCount(rt[rq[r].at], -1) ELSE cnt
    /\ UNCHANGED <<st, cx, inbox>>

\* The client closes: nxt_router_http_request_done() (9864) unlinks the
\* request.  The port is idle in the router and the application runs on.
ClientLeave(r) ==
    /\ r \in Leavers
    /\ rq[r].s = "acked"
    /\ rq[r].run = "yes"
    /\ rq' = [rq EXCEPT ![r].s = "gone", ![r].ab = AbandonOnLeave]
    /\ rt' = [rt EXCEPT ![rq[r].at] =
                 IF AbandonOnLeave
                 THEN [@ EXCEPT !.active = @ - 1, !.det = @ + 1]
                 ELSE ToIdle([@ EXCEPT !.active = @ - 1])]
    /\ cnt' = WorkCount(rt[rq[r].at], -1)
    /\ UNCHANGED <<st, cx, inbox>>

\* nxt_router_app_timeout() (10501) for an acknowledged request: 503 and
\* nxt_router_app_abandon() (8338).
Deadline(r) ==
    /\ TimeoutSet
    /\ r \in Stuck
    /\ rq[r].s = "acked"
    /\ rq[r].run = "yes"
    /\ rq' = [rq EXCEPT ![r].s = "failed", ![r].ab = TRUE]
    /\ rt' = [rt EXCEPT ![rq[r].at].active = @ - 1,
                        ![rq[r].at].det = @ + 1]
    /\ cnt' = WorkCount(rt[rq[r].at], -1)
    /\ UNCHANGED <<st, cx, inbox>>

(***************************************************************************)
(* The QUIT in the process: nxt_unit_quit() (src/nxt_unit.c:8568).         *)
(***************************************************************************)

\* A frame of the client that crosses the end of the WebSocket in the
\* application (src/nxt_http_websocket.c:162).
LateFrame(r) ==
    /\ LateFrames
    /\ rq[r].s = "ws"
    /\ rq[r].run = "done"
    /\ LET p == rq[r].at
           c == rq[r].c
       IN /\ "M" \notin {inbox[p][c][i] : i \in DOMAIN inbox[p][c]}
          /\ inbox' = [inbox EXCEPT ![p][c] = Append(@, "M")]
    /\ UNCHANGED <<st, cx, rt, cnt, rq>>

\* The main context sends a QUIT on (src/nxt_unit.c:8646-8663).
SendOn(box, p, m) ==
    [box EXCEPT ![p] = [d \in Ctxs |->
        IF d # 0 /\ cx[p][d] # "off"
           /\ m \notin {box[p][d][i] : i \in DOMAIN box[p][d]}
        THEN Append(box[p][d], m) ELSE box[p][d]]]

ReadQuit(p, c) ==
    /\ st[p] = "run"
    /\ cx[p][c] # "off"
    /\ inbox[p][c] # <<>>
    /\ Head(inbox[p][c]) # "F"
    /\ ~Blocked(p, c)
    /\ LET m == Head(inbox[p][c])
           rs == RunsOn(p, c)
           fwd == c = 0 /\ ~(m = "G" /\ cx[p][c] # "ready")
           box == [inbox EXCEPT ![p][c] = Tail(@)]
       IN IF m = "M"
          THEN inbox' = box /\ UNCHANGED <<cx, rq>>
          ELSE /\ cx' = [cx EXCEPT ![p][c] = IF m = "N" \/ rs = {} THEN "off"
                                             ELSE "drain"]
               /\ rq' = [r \in Reqs |-> IF m = "N" /\ r \in rs
                                        THEN [rq[r] EXCEPT !.run = "error"]
                                        ELSE rq[r]]
               /\ inbox' = IF ~fwd THEN box
                           ELSE IF m = "G" /\ SplitRelay
                           THEN [box EXCEPT ![p][c] = <<"F">> \o @]
                           ELSE SendOn(box, p, m)
    /\ UNCHANGED <<st, rt, cnt>>

\* The second step of the main context with SplitRelay.
Relay(p) ==
    /\ st[p] = "run"
    /\ inbox[p][0] # <<>>
    /\ Head(inbox[p][0]) = "F"
    /\ inbox' = SendOn([inbox EXCEPT ![p][0] = Tail(@)], p, "G")
    /\ UNCHANGED <<st, cx, rt, cnt, rq>>

\* The process exits, the main process sends REMOVE_PID, the router runs
\* nxt_router_app_port_close() (8620).  Every request that the application
\* did not finish has "error" already, and the router read all messages.
Close(p) ==
    /\ st[p] = "run"
    /\ \A c \in Ctxs : cx[p][c] = "off"
    /\ inbox[p][0] # <<>> => Head(inbox[p][0]) # "F"
    /\ \A r \in Reqs : rq[r].at = p =>
          rq[r].s \in {"answered", "failed", "gone"} /\ ~rq[r].ab
    /\ LET s == [st EXCEPT ![p] = "off"]
           \* Before #1111 the timer took the main port out (reg FALSE), and
           \* only the ports of the other contexts are left to count.
           n == IF rt[p].reg
                THEN IF SlotFree(rt[p]) THEN cnt
                     ELSE [cnt EXCEPT !.proc = @ - 1, !.read = @ - NCtx]
                ELSE [cnt EXCEPT !.read = @ - (NCtx - 1)]
           \* Before #1111 the main port closed first: the others count.
           seen == IF KeepUntilExit THEN n
                   ELSE [n EXCEPT !.read = @ + (NCtx - 1)]
           t == IF rt[p].reg THEN [rt EXCEPT ![p] = FreshPort] ELSE rt
       IN /\ rt' = t
          /\ StartIf(rt[p].reg /\ WantStart(seen, s, t, rq), s, n)
    /\ inbox' = [inbox EXCEPT ![p] = [c \in Ctxs |-> <<>>]]
    /\ rq' = [r \in Reqs |-> IF rq[r].at = p THEN [rq[r] EXCEPT !.at = None]
                             ELSE rq[r]]
    /\ UNCHANGED cx

(***************************************************************************)
(* The idle timer.                                                         *)
(***************************************************************************)

FastStep ==
    \/ \E r \in Reqs : RouterAck(r) \/ RouterDone(r) \/ Upgrade(r)
                       \/ \E p \in Procs, c \in Ctxs : Take(p, c, r)
    \/ \E p \in Procs : Close(p) \/ Relay(p) \/ \E c \in Ctxs : ReadQuit(p, c)

\* A wait of some seconds can end.
SecondsPass == FastFirst => ~ENABLED FastStep

\* nxt_router_app_requests_wait() (src/nxt_router.h:401).
RequestsWait == \E r \in Reqs : rq[r].s \in {"queued", "claimed"}

\* nxt_router_app_quit_slot_free() (at 00baee7c 9278), on master the same lines
\* of nxt_router_app_quit_expire() (9309-9315).
GiveBack(x) ==
    [cnt EXCEPT !.proc = @ - 1,
                !.read = @ - NCtx + (IF CountWork THEN x.active ELSE 0)]

NoWork(x) == x.active = 0 /\ x.ws = 0 /\ x.det = 0

NoClient(x) == x.active = 0 /\ x.ws = 0

\* nxt_router_app_normal_quit() (at 00baee7c 9322).
NormalQuit(p) ==
    /\ LastQuit
    /\ rt[p].quit = 2
    /\ SecondsPass
    /\ \A r \in Reqs : ~(rq[r].s = "claimed" /\ rq[r].at = p)
    /\ NoWork(rt[p]) \/ (EndAbandoned /\ NoClient(rt[p]))
    /\ RequestsWait => QuitWhileWait
    /\ ReadFirst => \A c \in Ctxs : inbox[p][c] \in {<<>>, <<"F">>}
    /\ rt' = [rt EXCEPT ![p].quit = 3]
    /\ inbox' = [inbox EXCEPT ![p] =
                    [c \in Ctxs |-> IF c = 0 \/ QuitAllPorts
                                    THEN Append(inbox[p][c], "N")
                                    ELSE inbox[p][c]]]
    /\ UNCHANGED <<st, cx, cnt, rq>>

\* The timer looks each second for a last QUIT that is due, so a wait of 2 s
\* or 5 s does not end before it.
NoLookDue == FastFirst => \A p \in Procs : ~ENABLED NormalQuit(p)

\* The loop of nxt_router_adjust_idle_timer() (9380) for one port.
Reap(p) ==
    /\ rt[p].idle
    /\ IdleCount(rt) > Spare
    /\ IF KeepUntilExit
       THEN /\ RequestsWait => LimitWait /\ SecondsPass /\ NoLookDue
            /\ LET t == [rt EXCEPT ![p].idle = FALSE,
                                   ![p].quit = IF RequestsWait THEN 2 ELSE 1]
                   n == IF RequestsWait THEN GiveBack(rt[p]) ELSE cnt
               IN /\ rt' = t
                  /\ StartIf(RequestsWait /\ WantStart(n, st, t, rq), st, n)
            /\ inbox' = [inbox EXCEPT ![p][0] = Append(@, "G")]
       ELSE \* at fb6cb2fa 9198-9221
            /\ rt' = [rt EXCEPT ![p].idle = FALSE, ![p].reg = FALSE]
            /\ inbox' = [inbox EXCEPT ![p][0] = Append(@, "N")]
            /\ cnt' = [cnt EXCEPT !.proc = @ - 1, !.read = @ - 1]
            /\ UNCHANGED st
    /\ UNCHANGED <<cx, rq>>

\* nxt_router_app_quit_expire() (9267): 5 s after the QUIT or after the last
\* work, the slot is given back.
Expire(p) ==
    /\ KeepUntilExit
    /\ rt[p].quit = 1
    /\ SecondsPass
    /\ NoLookDue
    /\ NoWork(rt[p]) \/ (FreeWhenWait /\ RequestsWait)
    /\ LET t == [rt EXCEPT ![p].quit = 2]
           n == GiveBack(rt[p])
       IN /\ rt' = t
          /\ StartIf(WantStart(n, st, t, rq), st, n)
    /\ UNCHANGED <<cx, inbox, rq>>

(***************************************************************************)
(* The specification.                                                      *)
(***************************************************************************)

Next ==
    \/ \E p \in Procs : \/ StartDone(p) \/ Close(p) \/ Reap(p) \/ Expire(p)
                        \/ NormalQuit(p) \/ Relay(p)
                        \/ \E c \in Ctxs : ReadQuit(p, c)
    \/ \E r \in Reqs : \/ Arrive(r) \/ Finish(r) \/ RouterAck(r) \/ Upgrade(r)
                       \/ RouterDone(r) \/ ClientLeave(r) \/ Deadline(r)
                       \/ LateFrame(r)
                       \/ \E p \in Procs, c \in Ctxs : Take(p, c, r)

Spec == Init /\ [][Next]_vars

\* The router, libunit and the timers go on.  The application ends each
\* request that is not in Stuck.  A client in Leavers leaves in the end.  There
\* is no fairness for a new request, a deadline or the end of a WebSocket.
Fairness ==
    /\ \A p \in Procs : /\ WF_vars(StartDone(p)) /\ WF_vars(Close(p))
                        /\ WF_vars(Reap(p)) /\ WF_vars(Expire(p))
                        /\ WF_vars(NormalQuit(p)) /\ WF_vars(Relay(p))
                        /\ \A c \in Ctxs : WF_vars(ReadQuit(p, c))
    /\ \A r \in Reqs : /\ WF_vars(RouterAck(r)) /\ WF_vars(RouterDone(r))
                       /\ WF_vars(Upgrade(r))
                       /\ WF_vars(\E p \in Procs, c \in Ctxs : Take(p, c, r))
                       /\ r \notin WsReqs => WF_vars(Finish(r))
                       /\ WF_vars(ClientLeave(r))

FairSpec == Spec /\ Fairness

(***************************************************************************)
(* Properties.                                                             *)
(***************************************************************************)

TypeOK ==
    /\ st \in [Procs -> {"off", "starting", "run"}]
    /\ cx \in [Procs -> [Ctxs -> {"ready", "drain", "off"}]]
    /\ \A p \in Procs, c \in Ctxs : \A i \in DOMAIN inbox[p][c] :
          inbox[p][c][i] \in {"G", "N", "M", "F"}
    /\ rt \in [Procs -> [reg : BOOLEAN, active : 0..Cardinality(Reqs),
                         ws : 0..Cardinality(Reqs), det : 0..Cardinality(Reqs),
                         idle : BOOLEAN, quit : 0..3]]
    /\ rq \in [Reqs -> [s : {"new", "queued", "claimed", "acked", "ws",
                             "gone", "answered", "failed"},
                        run : {"no", "yes", "done", "error"},
                        at : Procs \cup {None}, c : Ctxs, ab : BOOLEAN]]

\* app->processes does not go below zero (#1103).
NoWrap == cnt.proc >= 0

\* app->processes counts the processes that hold a slot.  app->port_hash_count
\* counts their contexts, and with CountWork the requests that the others run.
CountsMatch ==
    LET held == {p \in Procs : st[p] = "run" /\ ~SlotFree(rt[p])}
        work == {r \in Reqs : /\ rq[r].s = "acked"
                              /\ SlotFree(rt[rq[r].at])}
    IN /\ cnt.proc = Cardinality(held)
       /\ cnt.read = NCtx * Cardinality(held)
                     + (IF CountWork THEN Cardinality(work) ELSE 0)

\* Processes that hold a slot, and starts, stay within "max".
SlotBound == cnt.proc + Pending(st) <= Max

\* See "The rule for live processes" above.
LiveBound ==
    Cardinality({p \in Procs :
                    /\ st[p] # "off"
                    /\ ~(SlotFree(rt[p]) /\ ~NoClient(rt[p]))}) <= 2 * Max

PoolEnough == ~cnt.out

\* A request that the application can finish is not answered with an error
\* because the router stops a process (#1102).  See WsKept for a WebSocket.
NoLostRequest ==
    \A r \in Reqs \ (Stuck \cup WsReqs) : rq[r].s # "failed"

\* The router ends no open WebSocket.
WsKept == \A r \in WsReqs : rq[r].s # "failed"

\* Every request that the application can finish, and whose client waits, is
\* answered.  A WebSocket request is answered by its upgrade.
Served ==
    \A r \in Reqs \ (Stuck \cup Leavers) :
        rq[r].s = "queued" ~> rq[r].s \in {"answered", "ws"}

\* A request does not wait in the queue for ever.  An error answer is enough.
NoDeadApp == \A r \in Reqs : rq[r].s = "queued" ~> rq[r].s # "queued"

\* The same after app->processes went below zero: then CanStart is FALSE for
\* ever, so a request that no living process takes waits for ever (#1103).
NoDeadAfterWrap ==
    \A r \in Reqs : (rq[r].s = "queued" /\ cnt.proc < 0) ~> rq[r].s # "queued"

\* For a blocking application: a process starts only when a request waits.
StartForWait ==
    [][Pending(st') > Pending(st) => RequestsWait']_vars

\* A process that lost its slot exits, once no client waits for it.
SlotFreeExits ==
    \A p \in Procs : (st[p] = "run" /\ SlotFree(rt[p]) /\ NoClient(rt[p]))
                     ~> (st[p] # "run" \/ ~NoClient(rt[p]))

=============================================================================
