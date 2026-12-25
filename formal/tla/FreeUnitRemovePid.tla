---------------------------- MODULE FreeUnitRemovePid ----------------------------
(***************************************************************************)
(* The removal of an application process that exits right after its last  *)
(* response, in the FreeUnit router.                                       *)
(*                                                                         *)
(* Pin: master f4c3d9de9.  Pull request:                                   *)
(*   https://github.com/freeunitorg/freeunit/pull/1051                     *)
(*   head ef98e37f931aa3cd196a6f0bd75fa66939ac3b3b.                        *)
(* A plain line number is a line of the pin.  "at ef98e37f9" marks a line  *)
(* of the pull request head.  The pull request is open.  Its head is now   *)
(* 35cec2c34, on a newer base.  It makes the same change, and it adds a    *)
(* check of the REMOVE_PID message (nxt_router_remove_pid_msg()).          *)
(*                                                                         *)
(* The problem.  A worker sends REQ_HEADERS_ACK and the response of a      *)
(* request to the port of the router worker engine that owns the request.  *)
(* Then it exits.  The main process sends REMOVE_PID to the port of the    *)
(* router main engine.  Nothing orders the two.  On master the main engine *)
(* removes the process at once (nxt_router_remove_pid_handler(),          *)
(* src/nxt_router.c:2592).  nxt_port_close() takes the port out of         *)
(* app->port_hash (src/nxt_port.c:158, nxt_router_app_port_close()).  A    *)
(* later ACK finds no port and gets 500                                    *)
(* (nxt_router_req_headers_ack_handler(), src/nxt_router.c:7250).  A later *)
(* response finds no process and so no shared memory                       *)
(* (nxt_port_get_port_incoming_mmap(), src/nxt_port_memory.c:651).  Then   *)
(* the main engine posts nxt_router_app_process_remove_pid() to each       *)
(* engine in nxt_router->engines.  It fails each request that already has  *)
(* its ACK with 503 (nxt_port_rpc_remove_peer(), src/nxt_port_rpc.c:495,   *)
(* nxt_router_response_error_handler(), src/nxt_router.c:7398).            *)
(*                                                                         *)
(* The pull request.  For a REMOVE_PID with no stream of an application    *)
(* process, the main engine posts nxt_router_remove_pid_read() to each     *)
(* engine in nxt_router->engines (src/nxt_router.c:2543 at ef98e37f9).     *)
(* A counter starts at 1 and counts the posts.  Each engine reads all that *)
(* its port holds (nxt_port_read_pending(), src/nxt_port_socket.c:1923 at  *)
(* ef98e37f9) and gives its count back                                     *)
(* (nxt_router_remove_pid_release(), src/nxt_router.c:2670 at ef98e37f9).  *)
(* The walk gives the initial 1 back at its end.  The last release runs    *)
(* the old removal on the main engine (nxt_router_remove_pid_finish(),     *)
(* src/nxt_router.c:2694 at ef98e37f9).                                    *)
(*                                                                         *)
(* An engine that drains.  A smaller "listen_threads" takes an engine out  *)
(* of nxt_router->engines at once, but its thread runs until its last      *)
(* request ends.  On master the removal posts                              *)
(* nxt_router_app_process_remove_pid() only to the engines in the list.    *)
(* When a worker dies with a request that has its ACK on an engine that    *)
(* drains, nothing fails that request.  With no "timeout" in the "limits"  *)
(* of the application the client waits for ever (NoStuckAcked).  Three     *)
(* switches, FALSE is master and the pull request:                         *)
(*   WorkerCrash     the worker can exit at any moment, with requests that *)
(*                   it did not finish.                                    *)
(*   PostToDraining  a candidate change, not on master: the router keeps   *)
(*                   an engine that drains in a list until its thread      *)
(*                   exits, and the removal posts to it too.               *)
(*   WalkDraining    the read walk of the pull request also goes to the    *)
(*                   engines that drain.  An idea, in no code.             *)
(*                                                                         *)
(* Facts from the C code that the model uses:                              *)
(*   - nxt_event_engine_post() appends to a locked FIFO                    *)
(*     (nxt_locked_work_queue_add(), src/nxt_work_queue.c:230), and the    *)
(*     engine moves it in order to its fast work queue.  So an engine runs *)
(*     the work that one thread posts in the order of the posts.           *)
(*   - A configuration is applied on the main engine, the same thread that *)
(*     handles REMOVE_PID (nxt_router_conf_apply(), called from            *)
(*     nxt_router_conf_data_handler() or queued on the same engine).       *)
(*     nxt_router_engines_post() takes an engine out of                    *)
(*     nxt_router->engines and posts its QUIT in one call                  *)
(*     (src/nxt_router.c:5773 at ef98e37f9).  So the list does not change  *)
(*     during the walk, and a QUIT comes after each read step that the     *)
(*     walk posted before.  The comment of the pull request says this, and *)
(*     the C code agrees.                                                  *)
(*   - After QUIT an engine keeps its thread while it has connections      *)
(*     (nxt_router_worker_thread_quit(), src/nxt_router.c:6149 at          *)
(*     ef98e37f9).  It still reads its port.                               *)
(*   - The main thread sets engine->port before the engine thread starts   *)
(*     (src/nxt_router.c:5663 at ef98e37f9).  If the thread fails          *)
(*     nxt_mp_create() it returns before it runs any work                  *)
(*     (nxt_router_thread_start(), src/nxt_router.c:5829 at ef98e37f9).    *)
(*     The engine stays in the list and gets the read step.                *)
(*                                                                         *)
(* Abstractions:                                                           *)
(*   - One worker.  Request r belongs to engine r.  A dead engine (its     *)
(*     thread failed at start) has no request.                             *)
(*   - The worker sends the ACK and the response of each request, then it  *)
(*     exits.  Only with WorkerCrash the model has a request that the      *)
(*     worker did not finish.                                              *)
(*   - An engine port is one FIFO of messages.  The ring, the socket and   *)
(*     the doorbell of the port are in FreeUnitRoundTrip.tla.  The model   *)
(*     takes it that nxt_port_read_pending() reads every message that is   *)
(*     in the port.                                                        *)
(*   - An engine runs its posted work and its port events in any order.   *)
(*     That is a superset of the real order.                               *)
(*   - nxt_router_pid_is(), nxt_zalloc() and nxt_port_post() succeed.  The *)
(*     failure paths keep the master order (the C comment says so).  The   *)
(*     REMOVE_PID with a stream is not in the model.                       *)
(*   - The main engine takes the port out of app->port_hash in one step.   *)
(*     The process can go away in a later step (ProcFree), because the     *)
(*     last reference can be dropped on any thread.                        *)
(*   - A configuration change takes one engine out of the list at most.    *)
(*     At least one engine stays (threads >= 1).  It adds no engine.       *)
(*   - A response that finds no shared memory is "lost".  The model does   *)
(*     not follow what the router answers then.                            *)
(***************************************************************************)
EXTENDS Integers, Sequences, FiniteSets, TLC

CONSTANTS
    NEngines,           \* router worker engines, 1..NEngines
    DeadEngines,        \* engines whose thread never runs posted work
    ConfRemoval,        \* when a new configuration can take an engine out
                        \*   of nxt_router->engines:
                        \*   "none":  never (a fixed engine list);
                        \*   "after": only after the main engine took the
                        \*            REMOVE_PID, so after the read posts;
                        \*   "any":   at any moment the main engine is idle
    \* The switch.  FALSE is master f4c3d9de9, TRUE is the pull request.
    ReadBeforeRemove,   \* each engine reads its port before the main
                        \*   engine removes the process
    \* Mutations, only to check that the properties can fail.
    PendingStart,       \* the first value of the counter.  1 in C
    QuitJumpsQueue,     \* TRUE: a QUIT goes to the head of the work queue,
                        \*   not to the tail.  FALSE in C
    \* An engine that drains, see the header.
    WorkerCrash,        \* the worker can exit with unfinished requests
    PostToDraining,     \* the removal also posts to the engines that drain
    WalkDraining        \* the read walk also goes to the engines that drain

Engines == 1..NEngines
Reqs    == Engines \ DeadEngines
Running == Engines \ DeadEngines

ASSUME
    /\ NEngines \in Nat \ {0}
    /\ DeadEngines \subseteq Engines
    /\ ConfRemoval \in {"none", "after", "any"}
    /\ {ReadBeforeRemove, QuitJumpsQueue} \subseteq BOOLEAN
    /\ {WorkerCrash, PostToDraining, WalkDraining} \subseteq BOOLEAN
    /\ PendingStart \in {0, 1}

VARIABLES
    \* The worker.
    wpc,        \* "run" or "exited"
    sent,       \* messages that the worker sent for each request: 0, 1, 2
    rpid,       \* the REMOVE_PID in the main port: "none", "queued", "taken"
    \* The router main engine.
    mpc,        \* "idle", "walk", "rmport", "rmpost"
    walkTodo,   \* engines that the walk did not post to yet
    rpTodo,     \* engines that the removal did not post to yet
    finQ,       \* nxt_router_remove_pid_finish() works posted to the main
                \*   engine and not run yet
    pending,    \* nxt_router_remove_pid_t.pending
    inList,     \* the engines in nxt_router->engines
    \* The router worker engines.
    wq,         \* posted work of each engine, oldest first
    port,       \* messages in the port of each engine, oldest first
    epc,        \* "idle", "drain" (in nxt_port_read_pending()), "exited"
    shut,       \* engine->shutdown, set by the QUIT
    \* What the router knows of the worker.
    portKnown,  \* the port is in app->port_hash
    procKnown,  \* the process is in the runtime, with its shared memory
    \* History, read only by the properties.
    removals,   \* how many times the removal ran
    res         \* the result of each request

vars == <<wpc, sent, rpid, mpc, walkTodo, rpTodo, finQ, pending, inList,
          wq, port, epc, shut, portKnown, procKnown, removals, res>>

Final == {"ok", "e500", "e503", "lost"}
Bad   == {"e500", "e503", "lost"}

Msg(k, r) == [k |-> k, r |-> r]

\* The engines that a configuration took out of nxt_router->engines and
\* whose thread did not exit.
Draining == {e \in Engines : e \notin inList /\ epc[e] # "exited"}

-----------------------------------------------------------------------------
TypeOK ==
    /\ wpc \in {"run", "exited"}
    /\ sent \in [Reqs -> 0..2]
    /\ rpid \in {"none", "queued", "taken"}
    /\ mpc \in {"idle", "walk", "rmport", "rmpost"}
    /\ walkTodo \subseteq Engines
    /\ rpTodo \subseteq Engines
    /\ finQ \in Nat
    /\ pending \in Int
    /\ inList \subseteq Engines
    /\ \A e \in Engines : \A i \in 1..Len(wq[e]) :
           wq[e][i] \in {"READ", "RP", "QUIT"}
    /\ \A e \in Engines : \A i \in 1..Len(port[e]) :
           port[e][i] \in [k : {"ACK", "RESP"}, r : Reqs]
    /\ epc \in [Engines -> {"idle", "drain", "exited"}]
    /\ shut \in [Engines -> BOOLEAN]
    /\ portKnown \in BOOLEAN
    /\ procKnown \in BOOLEAN
    /\ removals \in Nat
    /\ res \in [Reqs -> {"wait", "acked"} \cup Final]

Init ==
    /\ wpc = "run"
    /\ sent = [r \in Reqs |-> 0]
    /\ rpid = "none"
    /\ mpc = "idle"
    /\ walkTodo = {}
    /\ rpTodo = {}
    /\ finQ = 0
    /\ pending = 0
    /\ inList = Engines
    /\ wq = [e \in Engines |-> <<>>]
    /\ port = [e \in Engines |-> <<>>]
    /\ epc = [e \in Engines |-> "idle"]
    /\ shut = [e \in Engines |-> FALSE]
    /\ portKnown = TRUE
    /\ procKnown = TRUE
    /\ removals = 0
    /\ res = [r \in Reqs |-> "wait"]

-----------------------------------------------------------------------------
(***************************************************************************)
(* The worker: nxt_unit_req_send() and the exit of the process.            *)
(***************************************************************************)

\* The worker sends the ACK, and later the response, of request r to the
\* port of the engine that owns r.  The requests interleave freely.
W_Send(r) ==
    /\ wpc = "run"
    /\ sent[r] < 2
    /\ port' = [port EXCEPT ![r] =
                  Append(@, Msg(IF sent[r] = 0 THEN "ACK" ELSE "RESP", r))]
    /\ sent' = [sent EXCEPT ![r] = @ + 1]
    /\ UNCHANGED <<wpc, rpid, mpc, walkTodo, rpTodo, finQ, pending, inList,
                   wq, epc, shut, portKnown, procKnown, removals, res>>

\* The worker exits after its last response, or at any moment with
\* WorkerCrash.  The main process sees the
\* exit and sends REMOVE_PID to the router main port.  The router cannot
\* see the step between the two, so they are one step here.
W_Exit ==
    /\ wpc = "run"
    /\ WorkerCrash \/ \A r \in Reqs : sent[r] = 2
    /\ wpc' = "exited"
    /\ rpid' = "queued"
    /\ UNCHANGED <<sent, mpc, walkTodo, rpTodo, finQ, pending, inList,
                   wq, port, epc, shut, portKnown, procKnown, removals, res>>

-----------------------------------------------------------------------------
(***************************************************************************)
(* The router main engine.  One thread: it runs one step at a time.        *)
(***************************************************************************)

\* The main engine reads REMOVE_PID (nxt_router_remove_pid_handler()).
\* Master: src/nxt_router.c:2592, the removal starts at once.
\* Pull request: src/nxt_router.c:2543 at ef98e37f9, "rp->pending = 1",
\* then the walk over nxt_router->engines.  engine->port is never NULL here.
M_TakeRemovePid ==
    /\ mpc = "idle"
    /\ rpid = "queued"
    /\ rpid' = "taken"
    /\ IF ReadBeforeRemove
         THEN /\ mpc' = "walk"
              /\ walkTodo' = inList \cup (IF WalkDraining THEN Draining
                                                           ELSE {})
              /\ pending' = PendingStart
         ELSE /\ mpc' = "rmport"
              /\ UNCHANGED <<walkTodo, pending>>
    /\ UNCHANGED <<wpc, sent, rpTodo, finQ, inList, wq, port, epc, shut,
                   portKnown, procKnown, removals, res>>

\* One iteration of the walk: nxt_atomic_fetch_add(&rp->pending, 1), then
\* nxt_port_post() of nxt_router_remove_pid_read().  The add comes first,
\* and no other thread can see the work before the post, so the two are one
\* step here.
M_PostRead(e) ==
    /\ mpc = "walk"
    /\ e \in walkTodo
    /\ pending' = pending + 1
    /\ wq' = [wq EXCEPT ![e] = Append(@, "READ")]
    /\ walkTodo' = walkTodo \ {e}
    /\ UNCHANGED <<wpc, sent, rpid, mpc, rpTodo, finQ, inList, port, epc,
                   shut, portKnown, procKnown, removals, res>>

\* The end of the walk: nxt_router_remove_pid_release() of the initial 1.
\* If every engine has read its port already, the main engine runs
\* nxt_router_remove_pid_finish() at once ("task->thread->engine ==
\* rp->engine", src/nxt_router.c:2670 at ef98e37f9).
M_WalkRelease ==
    /\ mpc = "walk"
    /\ walkTodo = {}
    /\ pending' = pending - 1
    /\ mpc' = IF pending = 1 THEN "rmport" ELSE "idle"
    /\ UNCHANGED <<wpc, sent, rpid, walkTodo, rpTodo, finQ, inList, wq, port,
                   epc, shut, portKnown, procKnown, removals, res>>

\* The main engine runs a posted nxt_router_remove_pid_finish().
M_RunFinish ==
    /\ mpc = "idle"
    /\ finQ > 0
    /\ finQ' = finQ - 1
    /\ mpc' = "rmport"
    /\ UNCHANGED <<wpc, sent, rpid, walkTodo, rpTodo, pending, inList, wq,
                   port, epc, shut, portKnown, procKnown, removals, res>>

\* The removal: nxt_port_remove_pid() (src/nxt_port.c:1424; at ef98e37f9
\* src/nxt_port.c:1375).  nxt_process_close_ports() closes the port, and
\* nxt_router_app_port_close() takes it out of app->port_hash.
M_RemovePort ==
    /\ mpc = "rmport"
    /\ portKnown' = FALSE
    /\ removals' = removals + 1
    /\ rpTodo' = inList \cup (IF PostToDraining THEN Draining ELSE {})
    /\ mpc' = "rmpost"
    /\ UNCHANGED <<wpc, sent, rpid, walkTodo, finQ, pending, inList, wq, port,
                   epc, shut, procKnown, res>>

\* The rest of the removal posts nxt_router_app_process_remove_pid() to each
\* engine in nxt_router->engines, one post per step (src/nxt_router.c:2592;
\* nxt_router_remove_pid(), src/nxt_router.c:2629 at ef98e37f9).
M_PostRemovePeer(e) ==
    /\ mpc = "rmpost"
    /\ e \in rpTodo
    /\ wq' = [wq EXCEPT ![e] = Append(@, "RP")]
    /\ rpTodo' = rpTodo \ {e}
    /\ UNCHANGED <<wpc, sent, rpid, mpc, walkTodo, finQ, pending, inList,
                   port, epc, shut, portKnown, procKnown, removals, res>>

M_RemoveDone ==
    /\ mpc = "rmpost"
    /\ rpTodo = {}
    /\ mpc' = "idle"
    /\ UNCHANGED <<wpc, sent, rpid, walkTodo, rpTodo, finQ, pending, inList,
                   wq, port, epc, shut, portKnown, procKnown, removals, res>>

\* A new configuration with fewer threads, applied on the main engine:
\* nxt_router_engines_post() takes the engine out of nxt_router->engines
\* and posts its QUIT in the same call (src/nxt_router.c:5885; at ef98e37f9
\* src/nxt_router.c:5773).
ConfOK == CASE ConfRemoval = "none"  -> FALSE
          []   ConfRemoval = "after" -> rpid = "taken"
          []   ConfRemoval = "any"   -> TRUE

M_ConfRemove(e) ==
    /\ mpc = "idle"
    /\ ConfOK
    /\ e \in inList
    /\ Cardinality(inList) > 1
    /\ inList' = inList \ {e}
    /\ wq' = [wq EXCEPT ![e] = IF QuitJumpsQueue THEN <<"QUIT">> \o @
                                                 ELSE Append(@, "QUIT")]
    /\ UNCHANGED <<wpc, sent, rpid, mpc, walkTodo, rpTodo, finQ, pending,
                   port, epc, shut, portKnown, procKnown, removals, res>>

\* The last reference to the process goes, on any thread.  Its incoming
\* shared memory goes with it.
ProcFree ==
    /\ ~portKnown
    /\ procKnown
    /\ procKnown' = FALSE
    /\ UNCHANGED <<wpc, sent, rpid, mpc, walkTodo, rpTodo, finQ, pending,
                   inList, wq, port, epc, shut, portKnown, removals, res>>

-----------------------------------------------------------------------------
(***************************************************************************)
(* A router worker engine.  One thread for each engine.                    *)
(***************************************************************************)

\* The handling of one message from the port of the worker.
\* ACK: nxt_router_req_headers_ack_handler(), src/nxt_router.c:7250.  No
\*   port in app->port_hash gives 500.
\* Response: the buffer comes from the incoming shared memory of the
\*   process (nxt_port_get_port_incoming_mmap(),
\*   src/nxt_port_memory.c:651).  A request that has no RPC any more (500
\*   or 503) ignores it.
Handle(m) ==
    IF m.k = "ACK"
      THEN res' = [res EXCEPT ![m.r] =
                     IF @ = "wait" THEN (IF portKnown THEN "acked" ELSE "e500")
                                   ELSE @]
      ELSE res' = [res EXCEPT ![m.r] =
                     IF @ = "acked" THEN (IF procKnown THEN "ok" ELSE "lost")
                                    ELSE @]

\* The socket event of the port: the engine reads one message.
E_Read(e) ==
    /\ epc[e] = "idle"
    /\ port[e] # <<>>
    /\ Handle(Head(port[e]))
    /\ port' = [port EXCEPT ![e] = Tail(@)]
    /\ UNCHANGED <<wpc, sent, rpid, mpc, walkTodo, rpTodo, finQ, pending,
                   inList, wq, epc, shut, portKnown, procKnown, removals>>

\* The engine runs the oldest posted work.
\*   READ: nxt_router_remove_pid_read(), src/nxt_router.c:2657 at ef98e37f9.
\*   RP:   nxt_router_app_process_remove_pid(), src/nxt_router.c:2577.  It
\*         fails the request that has its ACK with 503.
\*   QUIT: nxt_router_worker_thread_quit(), src/nxt_router.c:6149 at
\*         ef98e37f9.
E_Work(e) ==
    /\ epc[e] = "idle"
    /\ wq[e] # <<>>
    /\ wq' = [wq EXCEPT ![e] = Tail(@)]
    /\ CASE Head(wq[e]) = "READ" ->
              /\ epc' = [epc EXCEPT ![e] = "drain"]
              /\ UNCHANGED <<shut, res>>
       []   Head(wq[e]) = "RP" ->
              /\ res' = [r \in Reqs |->
                           IF r = e /\ res[r] = "acked" THEN "e503"
                                                         ELSE res[r]]
              /\ UNCHANGED <<epc, shut>>
       []   Head(wq[e]) = "QUIT" ->
              /\ shut' = [shut EXCEPT ![e] = TRUE]
              /\ UNCHANGED <<epc, res>>
    /\ UNCHANGED <<wpc, sent, rpid, mpc, walkTodo, rpTodo, finQ, pending,
                   inList, port, portKnown, procKnown, removals>>

\* nxt_port_read_pending(), src/nxt_port_socket.c:1923 at ef98e37f9: one
\* message for each step, until the port is empty.
E_Drain(e) ==
    /\ epc[e] = "drain"
    /\ port[e] # <<>>
    /\ Handle(Head(port[e]))
    /\ port' = [port EXCEPT ![e] = Tail(@)]
    /\ UNCHANGED <<wpc, sent, rpid, mpc, walkTodo, rpTodo, finQ, pending,
                   inList, wq, epc, shut, portKnown, procKnown, removals>>

\* nxt_router_remove_pid_release() on the engine.  The last one posts
\* nxt_router_remove_pid_finish() to the main engine.  After the
\* fetch_add, no other thread reads rp, so the add and the post are one
\* step here.
E_Release(e) ==
    /\ epc[e] = "drain"
    /\ port[e] = <<>>
    /\ pending' = pending - 1
    /\ finQ' = IF pending = 1 THEN finQ + 1 ELSE finQ
    /\ epc' = [epc EXCEPT ![e] = "idle"]
    /\ UNCHANGED <<wpc, sent, rpid, mpc, walkTodo, rpTodo, inList, wq, port,
                   shut, portKnown, procKnown, removals, res>>

\* An engine after QUIT ends its thread when its connections are done
\* (nxt_router_worker_thread_exit()).  Work still in its queue never runs.
E_Exit(e) ==
    /\ shut[e]
    /\ epc[e] = "idle"
    /\ e \in Reqs => res[e] \in Final
    /\ epc' = [epc EXCEPT ![e] = "exited"]
    /\ UNCHANGED <<wpc, sent, rpid, mpc, walkTodo, rpTodo, finQ, pending,
                   inList, wq, port, shut, portKnown, procKnown, removals,
                   res>>

-----------------------------------------------------------------------------
\* A finished run: the worker is gone, the main engine and every running
\* engine have nothing left to do.  The work queue of a dead or an exited
\* engine does not count: no thread will run it.
Quiet ==
    /\ wpc = "exited"
    /\ rpid = "taken"
    /\ mpc = "idle"
    /\ finQ = 0
    /\ \A e \in Running :
           epc[e] # "exited" =>
               /\ epc[e] = "idle" /\ wq[e] = <<>> /\ port[e] = <<>>

Terminated == Quiet /\ UNCHANGED vars

WorkerNext == (\E r \in Reqs : W_Send(r)) \/ W_Exit

MainNext ==
    \/ M_TakeRemovePid
    \/ \E e \in Engines : M_PostRead(e)
    \/ M_WalkRelease
    \/ M_RunFinish
    \/ M_RemovePort
    \/ \E e \in Engines : M_PostRemovePeer(e)
    \/ M_RemoveDone
    \/ \E e \in Engines : M_ConfRemove(e)

\* A dead engine runs nothing.  An exited engine runs nothing more.
EngineNext(e) ==
    /\ e \in Running
    /\ epc[e] # "exited"
    /\ \/ E_Read(e) \/ E_Work(e) \/ E_Drain(e) \/ E_Release(e) \/ E_Exit(e)

Next ==
    \/ WorkerNext
    \/ MainNext
    \/ ProcFree
    \/ \E e \in Engines : EngineNext(e)
    \/ Terminated

Spec == Init /\ [][Next]_vars

FairSpec ==
    /\ Spec
    /\ WF_vars(WorkerNext)
    /\ WF_vars(MainNext)
    /\ \A e \in Engines : WF_vars(EngineNext(e))

-----------------------------------------------------------------------------
(***************************************************************************)
(* Properties.                                                             *)
(***************************************************************************)

\* The worker answered every request in full before it exited.  So every
\* request gets its response: never 500 (no port for the ACK), never 503
\* (the peer removed before the response), never a lost response (no
\* shared memory).
ResponseKept == \A r \in Reqs : res[r] \notin Bad

\* At the end of a run no request waits with its ACK for a worker that is
\* gone: the removal failed it (503), or it has its response.
NoStuckAcked == Quiet => \A r \in Reqs : res[r] # "acked"

\* The removal runs at most once.
RemovedOnce == removals <= 1

\* Under fairness the removal runs.  With RemovedOnce: exactly once.
RemovalRuns == <>(removals = 1)

\* Under fairness every request gets its response.
AllAnswered == <>(\A r \in Reqs : res[r] = "ok")

=============================================================================
