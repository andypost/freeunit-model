---------------------------- MODULE FreeUnitReqPool ----------------------------
(***************************************************************************)
(* The life of the memory of one router request, r->mem_pool, while the    *)
(* last process of its application dies and the router sweeps the requests *)
(* that wait for an acknowledgement (freeunit#895).                        *)
(*                                                                         *)
(* Pin: master 0ae73b76, src/nxt_router.c.  Fix: freeunit#1151, commit     *)
(* e7178763, "router: do not use a request after it was freed on a         *)
(* requeue".                                                               *)
(*                                                                         *)
(* The task that a posted work runs with is a part of the request:         *)
(* r->requeue_work.task = r->err_work.task.  So a handler must not touch   *)
(* its task after it gave its reference to the pool back.  On master       *)
(* nxt_router_app_requeue_handler() releases the pool, then reads          *)
(* task->thread->engine->shutdown and passes the task on.                  *)
(*                                                                         *)
(* References to the pool ("refs"), each with one owner:                   *)
(*   conn  the request itself; nxt_http_request_close_handler() drops it.  *)
(*   rpc   taken in nxt_router_process_http_request(); the unlink of the   *)
(*         rpc data starts a timer of 0 ms that drops it.                  *)
(*   link  the link in app->ack_waiting_req or app->requeue_req.           *)
(*   work  a posted requeue or resend handler.  The sweep and              *)
(*         nxt_router_app_resend_post() turn "link" into "work"; a handler *)
(*         that parks the request turns it back.                           *)
(* The pool is free when the set is empty.                                 *)
(*                                                                         *)
(* Switches (TRUE is the fix):                                             *)
(*   ReleaseLast  the requeue handler drops its reference as its last step.*)
(*   WorkOwnsRef  a posted handler owns a reference.  TRUE on master too;  *)
(*                FALSE is a mutant that shows what the reference is for.  *)
(*                                                                         *)
(* Abstractions:                                                           *)
(*   - Each request has an engine of its own.  An engine is one thread: no *)
(*     other step of the same request runs between the steps of a handler, *)
(*     but the main thread and the process can run.                        *)
(*   - One process at a time ("max": 1).  It dies at any moment, at most   *)
(*     MaxDeaths times.  A start always succeeds.                          *)
(*   - A claim and the acknowledgement are one step of the process.  The   *)
(*     main thread can see the death before an engine reads the            *)
(*     acknowledgement: nothing in master orders the two (freeunit#1051 is *)
(*     a fix for that; see FreeUnitRemovePid).                             *)
(*   - A client can close at any moment.  The router ends the request in   *)
(*     one step then.  ClientCloses turns that off.                        *)
(*   - The error 500 for an acknowledgement whose process has no port any  *)
(*     more is E_Ack and then E_Respond.                                   *)
(*   - The works of an engine run in any order.  In C a posted work runs   *)
(*     after the engine reads its signal, and a timer after a poll.        *)
(*   - A set of owners, not a count: a second release is not visible.      *)
(*   - No deadline, no shutdown of an engine, no configuration change.     *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS Reqs, MaxDeaths, ClientCloses, ReleaseLast, WorkOwnsRef

VARIABLES
    refs,       \* owners of a reference to the pool
    list,       \* "ack" (ack_waiting_req), "park" (requeue_req), "none"
    work,       \* the posted handler: "none", "requeue", "resend"
    pc,         \* the step of the requeue handler, "idle" when none runs
    parked,     \* the local variable of that handler
    rpc,        \* r->req_rpc_data is set
    msg,        \* "queued", "claimed", "retracted"
    ack,        \* an acknowledgement is on its way to the engine
    acked,      \* the engine has read it
    answered,   \* how many answers the client got
    gone,       \* the client closed
    proc,       \* "run", "dead" (the main thread does not know), "swept",
                \*   "starting"
    pending,    \* app->requeue_pending
    deaths, starts,
    uaf         \* a step touched a request with a free pool

vars == <<refs, list, work, pc, parked, rpc, msg, ack, acked, answered, gone,
          proc, pending, deaths, starts, uaf>>

Freed(r) == refs[r] = {}
Touch(r) == uaf' = (uaf \/ Freed(r))
WorkRef  == IF WorkOwnsRef THEN {"work"} ELSE {}

Init ==
    /\ refs = [r \in Reqs |-> {"conn", "rpc", "link"}]
    /\ list = [r \in Reqs |-> "ack"]
    /\ work = [r \in Reqs |-> "none"]
    /\ pc = [r \in Reqs |-> "idle"]
    /\ parked = [r \in Reqs |-> FALSE]
    /\ rpc = [r \in Reqs |-> TRUE]
    /\ msg = [r \in Reqs |-> "queued"]
    /\ ack = [r \in Reqs |-> FALSE]
    /\ acked = [r \in Reqs |-> FALSE]
    /\ answered = [r \in Reqs |-> 0]
    /\ gone = [r \in Reqs |-> FALSE]
    /\ proc = "run" /\ pending = 0 /\ deaths = 0 /\ starts = 0
    /\ uaf = FALSE

--------------------------------------------------------------------------------
\* The process.

W_Claim(r) ==
    /\ proc = "run" /\ msg[r] = "queued"
    /\ msg' = [msg EXCEPT ![r] = "claimed"]
    /\ ack' = [ack EXCEPT ![r] = TRUE]
    /\ UNCHANGED <<refs, list, work, pc, parked, rpc, acked, answered, gone,
                   proc, pending, deaths, starts, uaf>>

W_Die ==
    /\ proc = "run" /\ deaths < MaxDeaths
    /\ proc' = "dead" /\ deaths' = deaths + 1
    /\ UNCHANGED <<refs, list, work, pc, parked, rpc, msg, ack, acked,
                   answered, gone, pending, starts, uaf>>

--------------------------------------------------------------------------------
\* The main thread.

\* nxt_router_app_port_close(): the sweep.
M_Sweep ==
    /\ proc = "dead"
    /\ LET S == {r \in Reqs : list[r] = "ack"} IN
       /\ refs' = [r \in Reqs |-> IF r \in S
                                  THEN (refs[r] \ {"link"}) \cup WorkRef
                                  ELSE refs[r]]
       /\ list' = [r \in Reqs |-> IF r \in S THEN "none" ELSE list[r]]
       /\ work' = [r \in Reqs |-> IF r \in S THEN "requeue" ELSE work[r]]
       /\ uaf' = (uaf \/ \E r \in S : Freed(r))
       /\ pending' = pending + Cardinality(S)
       /\ IF S = {} THEN proc' = "starting" /\ starts' = starts + 1
                    ELSE proc' = "swept" /\ UNCHANGED starts
    /\ UNCHANGED <<pc, parked, rpc, msg, ack, acked, answered, gone, deaths>>

\* nxt_router_app_port_ready() and nxt_router_app_resend_post().
M_Ready ==
    /\ proc = "starting"
    /\ proc' = "run"
    /\ LET S == {r \in Reqs : list[r] = "park"} IN
       /\ refs' = [r \in Reqs |-> IF r \in S
                                  THEN (refs[r] \ {"link"}) \cup WorkRef
                                  ELSE refs[r]]
       /\ list' = [r \in Reqs |-> IF r \in S THEN "none" ELSE list[r]]
       /\ work' = [r \in Reqs |-> IF r \in S THEN "resend" ELSE work[r]]
       /\ uaf' = (uaf \/ \E r \in S : Freed(r))
    /\ UNCHANGED <<pc, parked, rpc, msg, ack, acked, answered, gone, pending,
                   deaths, starts>>

--------------------------------------------------------------------------------
\* The engine of the request.

\* nxt_request_rpc_data_unlink(): the link and its reference go; the "rpc"
\* reference goes later, in E_Timer.
Unlinked(r) == IF list[r] /= "none" THEN refs[r] \ {"link"} ELSE refs[r]

\* nxt_router_req_headers_ack_handler().
E_Ack(r) ==
    /\ pc[r] = "idle" /\ ack[r]
    /\ ack' = [ack EXCEPT ![r] = FALSE]
    /\ acked' = [acked EXCEPT ![r] = rpc[r]]
    /\ refs' = [refs EXCEPT ![r] = IF rpc[r] THEN Unlinked(r) ELSE @]
    /\ list' = [list EXCEPT ![r] = IF rpc[r] THEN "none" ELSE @]
    /\ UNCHANGED <<work, pc, parked, rpc, msg, answered, gone, proc, pending,
                   deaths, starts, uaf>>

\* The response, or an error after the acknowledgement.
E_Respond(r) ==
    /\ pc[r] = "idle" /\ rpc[r] /\ acked[r]
    /\ rpc' = [rpc EXCEPT ![r] = FALSE]
    /\ answered' = [answered EXCEPT ![r] = @ + 1]
    /\ Touch(r)
    /\ UNCHANGED <<refs, list, work, pc, parked, msg, ack, acked, gone, proc,
                   pending, deaths, starts>>

\* The client closes before the answer.
E_ClientClose(r) ==
    /\ ClientCloses
    /\ pc[r] = "idle" /\ rpc[r] /\ ~gone[r]
    /\ gone' = [gone EXCEPT ![r] = TRUE]
    /\ rpc' = [rpc EXCEPT ![r] = FALSE]
    /\ refs' = [refs EXCEPT ![r] = Unlinked(r) \ {"conn"}]
    /\ list' = [list EXCEPT ![r] = "none"]
    /\ msg' = [msg EXCEPT ![r] = IF @ = "queued" THEN "retracted" ELSE @]
    /\ Touch(r)
    /\ UNCHANGED <<work, pc, parked, ack, acked, answered, proc, pending,
                   deaths, starts>>

\* nxt_router_http_request_release(), the timer of 0 ms.
E_Timer(r) ==
    /\ pc[r] = "idle" /\ ~rpc[r] /\ "rpc" \in refs[r]
    /\ refs' = [refs EXCEPT ![r] = @ \ {"rpc"}]
    /\ UNCHANGED <<list, work, pc, parked, rpc, msg, ack, acked, answered,
                   gone, proc, pending, deaths, starts, uaf>>

\* nxt_http_request_close_handler() after the answer was sent.
E_ConnDone(r) ==
    /\ pc[r] = "idle" /\ answered[r] > 0 /\ "conn" \in refs[r]
    /\ refs' = [refs EXCEPT ![r] = @ \ {"conn"}]
    /\ UNCHANGED <<list, work, pc, parked, rpc, msg, ack, acked, answered,
                   gone, proc, pending, deaths, starts, uaf>>

\* nxt_router_app_requeue_handler().  Step 1: retract, or answer 503.
E_Requeue(r) ==
    /\ pc[r] = "idle" /\ work[r] = "requeue"
    /\ work' = [work EXCEPT ![r] = "none"]
    /\ Touch(r)
    /\ IF rpc[r] /\ msg[r] = "queued" THEN
           /\ msg' = [msg EXCEPT ![r] = "retracted"]
           /\ parked' = [parked EXCEPT ![r] = TRUE]
           /\ list' = [list EXCEPT ![r] = "park"]
           /\ refs' = [refs EXCEPT ![r] = (@ \ {"work"}) \cup {"link"}]
           /\ UNCHANGED <<rpc, answered>>
       ELSE
           /\ parked' = [parked EXCEPT ![r] = FALSE]
           /\ rpc' = [rpc EXCEPT ![r] = FALSE]
           /\ answered' = [answered EXCEPT ![r] = IF rpc[r] THEN @ + 1 ELSE @]
           /\ UNCHANGED <<msg, list, refs>>
    /\ pc' = [pc EXCEPT ![r] = IF ReleaseLast THEN "count" ELSE "early"]
    /\ UNCHANGED <<ack, acked, gone, proc, pending, deaths, starts>>

\* Master: the release comes before the last uses of the task.
E_ReleaseEarly(r) ==
    /\ pc[r] = "early"
    /\ refs' = [refs EXCEPT ![r] = IF parked[r] THEN @ ELSE @ \ {"work"}]
    /\ pc' = [pc EXCEPT ![r] = "count"]
    /\ UNCHANGED <<list, work, parked, rpc, msg, ack, acked, answered, gone,
                   proc, pending, deaths, starts, uaf>>

\* requeue_pending - 1.  The last handler reads task->thread->engine and
\* starts the process.  Only this handler reads the task.
E_Count(r) ==
    /\ pc[r] = "count"
    /\ pending' = pending - 1
    /\ IF pending = 1
       THEN proc' = "starting" /\ starts' = starts + 1 /\ Touch(r)
       ELSE UNCHANGED <<proc, starts, uaf>>
    /\ pc' = [pc EXCEPT ![r] = "use"]
    /\ UNCHANGED <<refs, list, work, parked, rpc, msg, ack, acked, answered,
                   gone, deaths>>

\* nxt_router_app_use(task, app, -1), and the release of the fix.  When the
\* request was parked, its reference belongs to the list, and the main thread
\* can have posted the resend already; that work runs on this engine, later.
\* nxt_router_app_use() reads the task only when it drops the last reference to
\* the application.  The configuration holds one here, so this is no use.
E_Use(r) ==
    /\ pc[r] = "use"
    /\ refs' = [refs EXCEPT ![r] = IF ReleaseLast /\ ~parked[r]
                                   THEN @ \ {"work"} ELSE @]
    /\ pc' = [pc EXCEPT ![r] = "idle"]
    /\ UNCHANGED <<list, work, parked, rpc, msg, ack, acked, answered, gone,
                   proc, pending, deaths, starts, uaf>>

\* nxt_router_app_resend().  A full queue tries again later: no state change.
E_Resend(r) ==
    /\ pc[r] = "idle" /\ work[r] = "resend"
    /\ work' = [work EXCEPT ![r] = "none"]
    /\ Touch(r)
    /\ IF rpc[r] THEN
           /\ list' = [list EXCEPT ![r] = "ack"]
           /\ msg' = [msg EXCEPT ![r] = "queued"]
           /\ refs' = [refs EXCEPT ![r] = (@ \ {"work"}) \cup {"link"}]
       ELSE
           /\ refs' = [refs EXCEPT ![r] = @ \ {"work"}]
           /\ UNCHANGED <<list, msg>>
    /\ UNCHANGED <<pc, parked, rpc, ack, acked, answered, gone, proc, pending,
                   deaths, starts>>

--------------------------------------------------------------------------------
Done == \A r \in Reqs : Freed(r) /\ work[r] = "none" /\ pc[r] = "idle"

Engine(r) ==
    \/ E_Ack(r) \/ E_Respond(r) \/ E_Timer(r) \/ E_ConnDone(r)
    \/ E_Requeue(r) \/ E_ReleaseEarly(r) \/ E_Count(r) \/ E_Use(r)
    \/ E_Resend(r)

Next ==
    \/ W_Die \/ M_Sweep \/ M_Ready
    \/ \E r \in Reqs : W_Claim(r) \/ E_ClientClose(r) \/ Engine(r)
    \/ Done /\ UNCHANGED vars

Spec == Init /\ [][Next]_vars

Fairness ==
    /\ WF_vars(M_Sweep) /\ WF_vars(M_Ready)
    /\ \A r \in Reqs : WF_vars(W_Claim(r)) /\ WF_vars(Engine(r))

LiveSpec == Spec /\ Fairness

--------------------------------------------------------------------------------
TypeOK ==
    /\ refs \in [Reqs -> SUBSET {"conn", "rpc", "link", "work"}]
    /\ list \in [Reqs -> {"none", "ack", "park"}]
    /\ work \in [Reqs -> {"none", "requeue", "resend"}]
    /\ pc \in [Reqs -> {"idle", "early", "count", "use"}]
    /\ msg \in [Reqs -> {"queued", "claimed", "retracted"}]
    /\ proc \in {"run", "dead", "swept", "starting"}
    /\ pending \in 0..Cardinality(Reqs)

NoUseAfterFree == ~uaf
\* A list never points at a request with no reference for the list.
LinkHeld == \A r \in Reqs : (list[r] /= "none") <=> ("link" \in refs[r])
\* No start while a handler still has to decide, and one start for a death.
OneStart == starts <= deaths
NoStartInSweep == proc \in {"starting", "run"} => pending = 0
AnsweredOnce == \A r \in Reqs : answered[r] <= 1

AllFreed == <>[](\A r \in Reqs : Freed(r))
================================================================================
