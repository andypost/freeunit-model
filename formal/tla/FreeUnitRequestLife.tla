-------------------------- MODULE FreeUnitRequestLife --------------------------
(***************************************************************************)
(* The life of an HTTP request in the FreeUnit router: who holds its       *)
(* memory pool, from the dispatch to an application until the release.     *)
(*                                                                         *)
(* Pin: master 0ae73b76.  Fix under test:                                  *)
(*   https://github.com/freeunitorg/freeunit/pull/1151                     *)
(*   commit "router: do not use a request after it was freed on a requeue" *)
(* All functions are in src/nxt_router.c unless a file is named.           *)
(*                                                                         *)
(* The problem (since freeunit#895).  When the last process of an          *)
(* application dies, nxt_router_app_port_close() takes each request that   *)
(* no process acknowledged out of app->ack_waiting_req and posts           *)
(* nxt_router_app_requeue_handler() to the engine of the request.  The     *)
(* handler released the memory pool of the request, and then read          *)
(* task->thread to start a new process.  The task is a member of the       *)
(* request (r->task, set in src/nxt_h1proto.c).  If the acknowledgement of *)
(* the dead process was still in the port of the engine, the engine        *)
(* handles it first, answers 500, and drops the other two references.      *)
(* Then the release in the handler is the last one.                        *)
(*                                                                         *)
(* References to r->mem_pool, one unit of refs[r] each:                    *)
(*   http  nxt_http_request_create(), released by                          *)
(*         nxt_http_request_close_handler() (src/nxt_http_request.c)       *)
(*   rpc   nxt_router_process_http_request(), released by                  *)
(*         nxt_router_http_request_release() from a timer of 0 ms that     *)
(*         nxt_request_rpc_data_unlink() arms                              *)
(*   link  nxt_router_app_port_get(), held while the request is in         *)
(*         ack_waiting_req or requeue_req, or is handed to a posted work   *)
(*                                                                         *)
(* An engine iteration, as in nxt_event_engine_start()                     *)
(* (src/nxt_event_engine.c): Poll collects what is ready at that moment    *)
(* into ready[e]; the engine runs all of it, and then polls again.  A      *)
(* timer that is armed in one iteration expires in a later one.  Posted    *)
(* works run in the order of the posts, after the engine read its signal.  *)
(* The model runs the works of one iteration in any order.  That is a      *)
(* superset of the real order, which the priorities of the queues give.    *)
(*                                                                         *)
(* Abstractions:                                                           *)
(*   - "processes": {"max": 1}.  At most MaxProcs processes in a run; the  *)
(*     last one does not die, so every request can be served.              *)
(*   - The shared queue has no doorbell (see FreeUnitRoundTrip.tla) and no *)
(*     capacity.  A resend finds it full at any moment, QueueFull times.   *)
(*   - A step under app->mutex is atomic.  The sweep of                    *)
(*     nxt_router_app_port_close() posts under the mutex, so it is one     *)
(*     step.                                                               *)
(*   - The configuration holds the application all the time.  Its own      *)
(*     references are in FreeUnitAppRef.tla.                               *)
(*   - Not here: the shutdown of an engine (the requeue handler fails the  *)
(*     start then), the body and its file, WebSocket and detached work,    *)
(*     idle timers, a start that expires, two contexts of a process, the   *)
(*     shared memory, restart and removal of an application, access log    *)
(*     and the buffers that hold the pool while they are sent.             *)
(***************************************************************************)
EXTENDS Integers, Sequences, FiniteSets, TLC

CONSTANTS
    NReqs,          \* requests 1..NReqs
    NEngines,       \* router worker engines; request r is on 1+(r-1)%NEngines
    MaxProcs,       \* processes that are started in a run, the first included
    ClientClose,    \* a client can close before the answer
    Deadlines,      \* nxt_router_app_timeout() can run ("limits": "timeout")
    StartFails,     \* one start of a process can fail
    \* The switch.  FALSE is master 0ae73b76, TRUE is freeunit#1151.
    ReleaseLast,    \* nxt_router_app_requeue_handler() releases the pool
                    \*   after its last use of the task
    \* Mutations, only to check that the properties can fail.  TRUE in C.
    QueueFull,      \* how many times a resend finds the shared queue full
    ResendLast,     \* nxt_router_app_resend() releases the pool after its
                    \*   last use of the request
    CheckUnlinked,  \* the resend gives the request up when a sweep took it
    RetractFirst,   \* the requeue handler sends again only what it retracted
    UnlinkReleases, \* the unlink releases the reference of the link
    HoldStart       \* the sweep holds the new process back until every engine
                    \*   has decided

Reqs    == 1..NReqs
Engines == 1..NEngines
Procs   == 1..MaxProcs
EngineOf(r) == 1 + ((r - 1) % NEngines)

ASSUME /\ {NReqs, NEngines, MaxProcs} \subseteq Nat \ {0}
       /\ QueueFull \in Nat
       /\ {ClientClose, Deadlines, StartFails, ReleaseLast, ResendLast,
           CheckUnlinked, RetractFirst, UnlinkReleases,
           HoldStart} \subseteq BOOLEAN

VARIABLES
    \* The request, in the router.
    refs,       \* the retain count of r->mem_pool; -1 before the request
    rpc,        \* r->req_rpc_data: "none", "live", "gone"
    link,       \* the list that r->app_link is in: "no", "ack", "requeue"
    cancel,     \* msg_info.cancel: "queued", "claimed", "retracted"
    peer,       \* the process whose port is ->app_port; 0 is the shared port
    expired,    \* ->claimed_expired
    timer,      \* r->timer: "off", "deadline", "release"
    last,       \* r->last is still there: the end of the answer is not queued
    status,     \* the first answer: 0 none, 200, 500, 503, 499 client closed
    client,     \* "open", "closing" (event not seen), "seen"
    \* The shared queue and the processes.
    track,      \* the entry of the request: "none", "queued", "claimed",
                \*   "cancelled"
    runs,       \* how many times a process took the request
    pst,        \* a process: "none", "starting", "up", "dead"
    wreq, wpc,  \* the request a process runs, and "idle", "claimed", "acked"
    \* The application, under app->mutex.
    hash,       \* processes with a port in app->port_hash
    pending,    \* app->pending_processes
    requeuing,  \* app->requeue_pending
    failsLeft,
    \* Messages to the main engine and to the worker engines.
    mainq,      \* <<"start" | "ready" | "failed" | "remove", process>>
    port,       \* port of an engine: <<"ack" | "resp", request, process>>
    locked,     \* engine->locked_work_queue
    \* The loop of an engine.
    ready,      \* works of this iteration
    fast,       \* posted works that the engine moved to its own queue
    hpc, hreq,  \* the place in the handler that runs, and its request
    \* The resend.
    resendApp,  \* r->resend_app is set: app->resend_pending counts it
    retry,      \* r->requeue_timer is armed
    fullLeft,
    hstart,     \* start_process in nxt_router_app_resend()
    \* History.
    uaf         \* the function that used a freed request, or ""

reqVars  == <<refs, rpc, link, cancel, peer, expired, timer, last, status,
              client>>
procVars == <<runs, pst, wreq, wpc>>
appVars  == <<hash, pending, requeuing, failsLeft>>
loopVars == <<ready, fast, hpc, hreq>>
sendVars == <<resendApp, retry, fullLeft, hstart>>
vars == <<sendVars, reqVars, track, procVars, appVars, mainq, port, locked,
          loopVars,
          uaf>>

Freed(r) == refs[r] = 0

\* The function f reads the memory of the request r.
Uses(r, f) == uaf' = IF uaf = "" /\ Freed(r) THEN f ELSE uaf

Range(s) == {s[i] : i \in 1..Len(s)}

Up == {p \in Procs : p \in hash}

NextProc == IF \E p \in Procs : pst[p] = "none"
            THEN CHOOSE p \in Procs :
                     /\ pst[p] = "none"
                     /\ \A q \in Procs : pst[q] = "none" => p <= q
            ELSE 0

\* nxt_router_app_can_start() with "max" 1; nxt_router_app_need_start() is
\* true when no process is there and none starts.
CanStart == Up = {} /\ pending = 0 /\ requeuing = 0

Init ==
    /\ refs = [r \in Reqs |-> -1]
    /\ rpc = [r \in Reqs |-> "none"]
    /\ link = [r \in Reqs |-> "no"]
    /\ cancel = [r \in Reqs |-> "queued"]
    /\ peer = [r \in Reqs |-> 0]
    /\ expired = [r \in Reqs |-> FALSE]
    /\ timer = [r \in Reqs |-> "off"]
    /\ last = [r \in Reqs |-> TRUE]
    /\ status = [r \in Reqs |-> 0]
    /\ client = [r \in Reqs |-> "open"]
    /\ track = [r \in Reqs |-> "none"]
    /\ runs = [r \in Reqs |-> 0]
    /\ pst = [p \in Procs |-> IF p = 1 THEN "up" ELSE "none"]
    /\ wreq = [p \in Procs |-> 0]
    /\ wpc = [p \in Procs |-> "idle"]
    /\ hash = {1}
    /\ pending = 0
    /\ requeuing = 0
    /\ failsLeft = IF StartFails THEN 1 ELSE 0
    /\ mainq = <<>>
    /\ port = [e \in Engines |-> <<>>]
    /\ locked = [e \in Engines |-> <<>>]
    /\ ready = [e \in Engines |-> {}]
    /\ fast = [e \in Engines |-> <<>>]
    /\ hpc = [e \in Engines |-> "idle"]
    /\ hreq = [e \in Engines |-> 0]
    /\ resendApp = [r \in Reqs |-> FALSE]
    /\ retry = [r \in Reqs |-> FALSE]
    /\ fullLeft = QueueFull
    /\ hstart = [e \in Engines |-> FALSE]
    /\ uaf = ""

---------------------------------------------------------------------------
(* The process: libunit, src/nxt_unit.c.                                   *)

\* nxt_app_queue_recv_claim(): the CAS on the tracking word.
WClaim(p, r) ==
    /\ pst[p] = "up" /\ wpc[p] = "idle" /\ track[r] = "queued"
    /\ track' = [track EXCEPT ![r] = "claimed"]
    /\ wreq' = [wreq EXCEPT ![p] = r]
    /\ wpc' = [wpc EXCEPT ![p] = "claimed"]
    /\ runs' = [runs EXCEPT ![r] = @ + 1]
    /\ UNCHANGED sendVars
    /\ UNCHANGED <<reqVars, pst, appVars, mainq, port, locked, loopVars, uaf>>

WSend(p, type) ==
    port' = [port EXCEPT ![EngineOf(wreq[p])] =
                 Append(@, <<type, wreq[p], p>>)]

\* nxt_unit_process_req_headers() sends REQ_HEADERS_ACK.
WAck(p) ==
    /\ pst[p] = "up" /\ wpc[p] = "claimed"
    /\ WSend(p, "ack")
    /\ wpc' = [wpc EXCEPT ![p] = "acked"]
    /\ UNCHANGED sendVars
    /\ UNCHANGED <<reqVars, track, runs, pst, wreq, appVars, mainq, locked,
                   loopVars, uaf>>

\* nxt_unit_request_done(): the response with the last mark.
WRespond(p) ==
    /\ pst[p] = "up" /\ wpc[p] = "acked"
    /\ WSend(p, "resp")
    /\ wpc' = [wpc EXCEPT ![p] = "idle"]
    /\ wreq' = [wreq EXCEPT ![p] = 0]
    /\ UNCHANGED sendVars
    /\ UNCHANGED <<reqVars, track, runs, pst, appVars, mainq, locked,
                   loopVars, uaf>>

\* The process dies at any place.  The main process of Unit sends REMOVE_PID
\* to the router main engine; what the process sent stays in the ports.
WDie(p) ==
    /\ pst[p] = "up" /\ p < MaxProcs
    /\ pst' = [pst EXCEPT ![p] = "dead"]
    /\ wreq' = [wreq EXCEPT ![p] = 0]
    /\ wpc' = [wpc EXCEPT ![p] = "idle"]
    /\ mainq' = Append(mainq, <<"remove", p>>)
    /\ UNCHANGED sendVars
    /\ UNCHANGED <<reqVars, track, runs, appVars, port, locked, loopVars, uaf>>

ClientCloses(r) ==
    /\ ClientClose
    /\ rpc[r] = "live" /\ status[r] = 0 /\ client[r] = "open"
    /\ client' = [client EXCEPT ![r] = "closing"]
    /\ UNCHANGED sendVars
    /\ UNCHANGED <<refs, rpc, link, cancel, peer, expired, timer, last,
                   status, track, procVars, appVars, mainq, port, locked,
                   loopVars, uaf>>

---------------------------------------------------------------------------
(* The main engine of the router.                                          *)

MainHead(type) == mainq # <<>> /\ Head(mainq)[1] = type

\* nxt_router_start_app_process_handler(), and the fork in the prototype.
MStart ==
    /\ MainHead("start")
    /\ LET p == NextProc IN
       /\ p # 0
       /\ \/ /\ pst' = [pst EXCEPT ![p] = "starting"]
             /\ mainq' = Append(Tail(mainq), <<"ready", p>>)
             /\ failsLeft' = failsLeft
          \/ /\ failsLeft > 0
             /\ failsLeft' = failsLeft - 1
             /\ mainq' = Append(Tail(mainq), <<"failed", 0>>)
             /\ pst' = pst
    /\ UNCHANGED sendVars
    /\ UNCHANGED <<reqVars, track, runs, wreq, wpc, hash, pending, requeuing,
                   port, locked, loopVars, uaf>>

RECURSIVE PostAll(_, _, _)
\* nxt_event_engine_post() of the work type for each request of the set S.
PostAll(q, S, type) ==
    IF S = {} THEN q
    ELSE LET r == CHOOSE x \in S : \A y \in S : x <= y
         IN PostAll([q EXCEPT ![EngineOf(r)] = Append(@, <<type, r>>)],
                    S \ {r}, type)

\* nxt_router_app_port_ready(): the process counts, and
\* nxt_router_app_resend_post() posts each request in app->requeue_req.
MReady ==
    /\ MainHead("ready")
    /\ LET p == Head(mainq)[2]
           S == {r \in Reqs : link[r] = "requeue"}
       IN
       /\ hash' = hash \cup {p}
       /\ pst' = [pst EXCEPT ![p] = "up"]
       /\ pending' = pending - 1
       /\ link' = [r \in Reqs |-> IF r \in S THEN "no" ELSE link[r]]
       /\ locked' = PostAll(locked, S, "resend")
       /\ resendApp' = [r \in Reqs |-> r \in S \/ resendApp[r]]
       /\ uaf' = IF uaf = "" /\ \E r \in S : Freed(r)
                 THEN "nxt_router_app_resend_post" ELSE uaf
    /\ mainq' = Tail(mainq)
    /\ UNCHANGED <<retry, fullLeft, hstart>>
    /\ UNCHANGED <<refs, rpc, cancel, peer, expired, timer, last, status,
                   client, track, runs, wreq, wpc, requeuing, failsLeft, port,
                   loopVars>>

\* nxt_router_app_port_error() and nxt_router_app_start_failed(): with no
\* process and no other start, every waiting request is answered 503.
MStartFailed ==
    /\ MainHead("failed")
    /\ LET S == IF Up = {} THEN {r \in Reqs : link[r] # "no"} ELSE {} IN
       /\ link' = [r \in Reqs |-> IF r \in S THEN "no" ELSE link[r]]
       /\ locked' = PostAll(locked, S, "error")
       /\ uaf' = IF uaf = "" /\ \E r \in S : Freed(r)
                 THEN "nxt_router_app_start_failed" ELSE uaf
    /\ pending' = pending - 1
    /\ mainq' = Tail(mainq)
    /\ UNCHANGED sendVars
    /\ UNCHANGED <<refs, rpc, cancel, peer, expired, timer, last, status,
                   client, track, procVars, hash, requeuing, failsLeft, port,
                   loopVars>>

\* nxt_router_remove_pid_handler(): nxt_router_app_port_close() under the
\* mutex.  The port leaves the hash.  The requests in ack_waiting_req go to
\* their engines and take the reference of the link with them.  A start that
\* they hold back is reserved in pending_processes.
MPortClose ==
    /\ MainHead("remove")
    /\ LET p     == Head(mainq)[2]
           S     == {r \in Reqs : link[r] = "ack"}
           sweep == hash \ {p} = {} /\ pending = 0 /\ requeuing = 0
                    /\ S # {}
           next  == [mainq EXCEPT ![1] = <<"remove2", p>>]
       IN
       /\ hash' = hash \ {p}
       /\ IF sweep
          THEN /\ link' = [r \in Reqs |-> IF r \in S THEN "no" ELSE link[r]]
               /\ locked' = PostAll(locked, S, "requeue")
               /\ requeuing' = Cardinality(S)
               /\ pending' = 1
               /\ mainq' = IF HoldStart THEN next
                           ELSE Append(next, <<"start", 0>>)
          ELSE /\ mainq' = next
               /\ UNCHANGED <<link, locked, requeuing, pending>>
       /\ uaf' = IF uaf = "" /\ sweep /\ \E r \in S : Freed(r)
                 THEN "nxt_router_app_port_close" ELSE uaf
    /\ UNCHANGED sendVars
    /\ UNCHANGED <<refs, rpc, cancel, peer, expired, timer, last, status,
                   client, track, procVars, failsLeft, port, loopVars>>

\* The rest of nxt_router_remove_pid_handler(): the post of
\* nxt_router_app_process_remove_pid() to every engine.
MRemovePost ==
    /\ MainHead("remove2")
    /\ LET p == Head(mainq)[2] IN
       locked' = [e \in Engines |-> Append(locked[e], <<"rmpid", p>>)]
    /\ mainq' = Tail(mainq)
    /\ UNCHANGED sendVars
    /\ UNCHANGED <<reqVars, track, procVars, appVars, port, loopVars, uaf>>

---------------------------------------------------------------------------
(* A worker engine of the router.                                          *)

\* The engine e can run its next work.
Idle(e) == hpc[e] = "idle"

ReqsOf(e) == {r \in Reqs : EngineOf(r) = e}

\* nxt_router_process_http_request() and nxt_router_app_port_get().  The
\* request is a new event; it does not wait for a poll here.
ENew(e, r) ==
    /\ Idle(e) /\ EngineOf(r) = e /\ rpc[r] = "none"
    /\ \A q \in Reqs : q < r => rpc[q] # "none"
    /\ refs' = [refs EXCEPT ![r] = 3]
    /\ rpc' = [rpc EXCEPT ![r] = "live"]
    /\ link' = [link EXCEPT ![r] = "ack"]
    /\ track' = [track EXCEPT ![r] = "queued"]
    /\ timer' = [timer EXCEPT ![r] = "deadline"]
    /\ IF CanStart
       THEN /\ pending' = pending + 1
            /\ mainq' = Append(mainq, <<"start", 0>>)
       ELSE UNCHANGED <<pending, mainq>>
    /\ UNCHANGED sendVars
    /\ UNCHANGED <<cancel, peer, expired, last, status, client, procVars,
                   hash, requeuing, failsLeft, port, locked, loopVars, uaf>>

\* nxt_event_engine_start(): poll() and nxt_timer_expire().
EPoll(e) ==
    /\ Idle(e) /\ ready[e] = {} /\ fast[e] = <<>>
    /\ \E D \in SUBSET {r \in ReqsOf(e) : Deadlines /\ timer[r] = "deadline"} :
       LET R == {r \in ReqsOf(e) : timer[r] = "release"}
           C == {r \in ReqsOf(e) : client[r] = "closing"}
           Q == {r \in ReqsOf(e) : retry[r]}
           W == {<<"release", r>> : r \in R} \cup {<<"retry", r>> : r \in Q}
                \cup {<<"deadline", r>> : r \in D}
                \cup {<<"close", r>> : r \in C}
                \cup (IF port[e] # <<>> THEN {<<"port", 0>>} ELSE {})
                \cup (IF locked[e] # <<>> THEN {<<"signal", 0>>} ELSE {})
       IN
       /\ W # {}
       /\ ready' = [ready EXCEPT ![e] = W]
       /\ retry' = [r \in Reqs |-> IF r \in Q THEN FALSE ELSE retry[r]]
       /\ timer' = [r \in Reqs |-> IF r \in R \cup D THEN "off" ELSE timer[r]]
       /\ client' = [r \in Reqs |-> IF r \in C THEN "seen" ELSE client[r]]
    /\ UNCHANGED <<resendApp, fullLeft, hstart>>
    /\ UNCHANGED <<refs, rpc, link, cancel, peer, expired, last, status,
                   track, procVars, appVars, mainq, port, locked, fast, hpc,
                   hreq, uaf>>

\* nxt_event_engine_post_handler(): the posted works go to the fast queue.
ESignal(e) ==
    /\ Idle(e) /\ <<"signal", 0>> \in ready[e]
    /\ ready' = [ready EXCEPT ![e] = @ \ {<<"signal", 0>>}]
    /\ fast' = [fast EXCEPT ![e] = @ \o locked[e]]
    /\ locked' = [locked EXCEPT ![e] = <<>>]
    /\ UNCHANGED sendVars
    /\ UNCHANGED <<reqVars, track, procVars, appVars, mainq, port, hpc, hreq,
                   uaf>>

\* nxt_http_request_error() or the end of a response: takes r->last, whose
\* completion is nxt_router_http_request_done().  Its work runs in this
\* iteration.  A second answer finds no r->last.
Answered(r, code) ==
    /\ status' = [status EXCEPT ![r] = IF @ = 0 THEN code ELSE @]
    /\ last' = [last EXCEPT ![r] = FALSE]
DoneWork(r) == IF last[r] THEN {<<"done", r>>} ELSE {}

\* nxt_request_rpc_data_unlink() takes the request out of the list that it is
\* in, and drops the reference of that link.  n is what the caller itself
\* releases in the same step.
Unlink(r, n) ==
    /\ rpc' = [rpc EXCEPT ![r] = "gone"]
    /\ timer' = [timer EXCEPT ![r] = "release"]
    /\ link' = [link EXCEPT ![r] = "no"]
    /\ refs' = [refs EXCEPT ![r] =
                    @ - n - (IF link[r] # "no" /\ UnlinkReleases THEN 1 ELSE 0)]

\* The unlink retracts the message that is still queued:
\* nxt_router_msg_cancel() and nxt_router_msg_retract().
RetractWins(r) == cancel[r] = "queued" /\ peer[r] = 0 /\ track[r] = "queued"
Retract(r) ==
    IF cancel[r] = "queued" /\ peer[r] = 0
    THEN IF track[r] = "queued"
         THEN /\ track' = [track EXCEPT ![r] = "cancelled"]
              /\ cancel' = [cancel EXCEPT ![r] = "retracted"]
         ELSE /\ track' = track
              /\ cancel' = [cancel EXCEPT ![r] = "claimed"]
    ELSE UNCHANGED <<track, cancel>>

\* The port handler reads the next message; the work ends when none is left.
PortWork(e, new) ==
    /\ port' = [port EXCEPT ![e] = Tail(@)]
    /\ ready' = [ready EXCEPT ![e] =
                     (IF Len(port[e]) = 1 THEN @ \ {<<"port", 0>>} ELSE @)
                     \cup new]

PortHead(e, type) ==
    /\ Idle(e) /\ <<"port", 0>> \in ready[e]
    /\ port[e] # <<>> /\ Head(port[e])[1] = type

\* nxt_port_rpc_handler() finds no handler for the stream.
EMsgDropped(e) ==
    /\ \E t \in {"ack", "resp"} : PortHead(e, t)
    /\ rpc[Head(port[e])[2]] = "gone"
    /\ PortWork(e, {})
    /\ UNCHANGED sendVars
    /\ UNCHANGED <<reqVars, track, procVars, appVars, mainq, locked, fast,
                   hpc, hreq, uaf>>

\* nxt_router_req_headers_ack_handler(), the port of the process is known.
EAck(e) ==
    /\ PortHead(e, "ack")
    /\ LET r == Head(port[e])[2]
           p == Head(port[e])[3]
       IN
       /\ rpc[r] = "live" /\ p \in hash
       /\ link' = [link EXCEPT ![r] = "no"]
       /\ refs' = [refs EXCEPT ![r] = IF link[r] # "no" THEN @ - 1 ELSE @]
       /\ peer' = [peer EXCEPT ![r] = p]
       /\ timer' = [timer EXCEPT ![r] = "deadline"]
       /\ PortWork(e, {})
       /\ Uses(r, "nxt_router_req_headers_ack_handler")
       /\ hpc' = [hpc EXCEPT ![e] = "ackUse"]
       /\ hreq' = [hreq EXCEPT ![e] = r]
    /\ UNCHANGED sendVars
    /\ UNCHANGED <<rpc, cancel, expired, last, status, client, track,
                   procVars, appVars, mainq, locked, fast>>

\* The rest of the handler: it reads the buffers and sets the timer of the
\* request after it released the reference of the link.
EAckUse(e) ==
    /\ hpc[e] = "ackUse"
    /\ Uses(hreq[e], "nxt_router_req_headers_ack_handler")
    /\ hpc' = [hpc EXCEPT ![e] = "idle"]
    /\ hreq' = [hreq EXCEPT ![e] = 0]
    /\ UNCHANGED sendVars
    /\ UNCHANGED <<reqVars, track, procVars, appVars, mainq, port, locked,
                   ready, fast>>

\* The same handler after nxt_router_app_port_close() took the port out of
\* app->port_hash: 500.  A request that the sweep took is not linked, so its
\* reference stays with the posted work.
EAckNoPort(e) ==
    /\ PortHead(e, "ack")
    /\ LET r == Head(port[e])[2]
           p == Head(port[e])[3]
       IN
       /\ rpc[r] = "live" /\ p \notin hash
       /\ link' = [link EXCEPT ![r] = "no"]
       /\ refs' = [refs EXCEPT ![r] = IF link[r] # "no" THEN @ - 1 ELSE @]
       /\ Answered(r, 500)
       /\ PortWork(e, DoneWork(r))
       /\ Uses(r, "nxt_router_req_headers_ack_handler")
    /\ UNCHANGED sendVars
    /\ UNCHANGED <<rpc, cancel, peer, expired, timer, client, track,
                   procVars, appVars, mainq, locked, fast, hpc, hreq>>

\* nxt_router_response_ready_handler() with the last buffer.
EResponse(e) ==
    /\ PortHead(e, "resp")
    /\ LET r == Head(port[e])[2] IN
       /\ rpc[r] = "live"
       /\ Answered(r, 200)
       /\ PortWork(e, DoneWork(r))
       /\ Uses(r, "nxt_router_response_ready_handler")
    /\ UNCHANGED sendVars
    /\ UNCHANGED <<refs, rpc, link, cancel, peer, expired, timer, client,
                   track, procVars, appVars, mainq, locked, fast, hpc, hreq>>

Take(e, w) == Idle(e) /\ w \in ready[e]

\* The connection is closed: nxt_h1p_conn_request_error() (src/nxt_h1proto.c)
\* and nxt_http_request_error_handler() (src/nxt_http_request.c).
EClientClose(e, r) ==
    /\ Take(e, <<"close", r>>)
    /\ ready' = [ready EXCEPT ![e] = (@ \ {<<"close", r>>}) \cup DoneWork(r)]
    /\ Answered(r, 499)
    \* The connection has no request any more when the answer is complete.
    /\ IF last[r] THEN Uses(r, "nxt_http_request_error_handler")
                  ELSE uaf' = uaf
    /\ UNCHANGED sendVars
    /\ UNCHANGED <<refs, rpc, link, cancel, peer, expired, timer, client,
                   track, procVars, appVars, mainq, port, locked, fast, hpc,
                   hreq>>

\* nxt_router_http_request_done(): unlinks the request if nobody did, and
\* nxt_http_request_close_handler() releases the first reference.
EDone(e, r) ==
    /\ Take(e, <<"done", r>>)
    /\ ready' = [ready EXCEPT ![e] = @ \ {<<"done", r>>, <<"deadline", r>>}]
    /\ IF rpc[r] = "live"
       THEN Unlink(r, 1) /\ Retract(r)
       ELSE /\ refs' = [refs EXCEPT ![r] = @ - 1]
            /\ UNCHANGED <<rpc, timer, link, track, cancel>>
    /\ Uses(r, "nxt_router_http_request_done")
    /\ UNCHANGED sendVars
    /\ UNCHANGED <<peer, expired, last, status, client, procVars, appVars,
                   mainq, port, locked, fast, hpc, hreq>>

\* nxt_router_http_request_release(), from the timer of the unlink.
ERelease(e, r) ==
    /\ Take(e, <<"release", r>>)
    /\ ready' = [ready EXCEPT ![e] = @ \ {<<"release", r>>}]
    /\ refs' = [refs EXCEPT ![r] = @ - 1]
    /\ Uses(r, "nxt_router_http_request_release")
    /\ UNCHANGED sendVars
    /\ UNCHANGED <<rpc, link, cancel, peer, expired, timer, last, status,
                   client, track, procVars, appVars, mainq, port, locked,
                   fast, hpc, hreq>>

\* nxt_router_app_timeout(): retract; a claimed request without an
\* acknowledgement gets a second deadline; else 503 and the unlink.
EDeadline(e, r) ==
    /\ Take(e, <<"deadline", r>>)
    /\ Uses(r, "nxt_router_app_timeout")
    /\ Retract(r)
    /\ IF peer[r] = 0 /\ ~RetractWins(r) /\ cancel[r] # "retracted"
          /\ ~expired[r]
       THEN /\ expired' = [expired EXCEPT ![r] = TRUE]
            /\ timer' = [timer EXCEPT ![r] = "deadline"]
            /\ ready' = [ready EXCEPT ![e] = @ \ {<<"deadline", r>>}]
            /\ UNCHANGED <<refs, rpc, link, last, status>>
       ELSE /\ Unlink(r, 0)
            /\ Answered(r, 503)
            /\ ready' = [ready EXCEPT ![e] =
                             (@ \ {<<"deadline", r>>}) \cup DoneWork(r)]
            /\ UNCHANGED expired
    /\ UNCHANGED sendVars
    /\ UNCHANGED <<peer, client, procVars, appVars, mainq, port, locked, fast,
                   hpc, hreq>>

FastHead(e, type) ==
    Idle(e) /\ fast[e] # <<>> /\ Head(fast[e])[1] = type

\* nxt_router_app_process_remove_pid() and nxt_port_rpc_remove_peer()
\* (src/nxt_port_rpc.c): 503 for each request that the process
\* acknowledged (nxt_router_response_error_handler()).
ERemovePid(e) ==
    /\ FastHead(e, "rmpid")
    /\ fast' = [fast EXCEPT ![e] = Tail(@)]
    /\ LET p == Head(fast[e])[2]
           S == {r \in ReqsOf(e) : rpc[r] = "live" /\ peer[r] = p}
       IN
       /\ rpc' = [r \in Reqs |-> IF r \in S THEN "gone" ELSE rpc[r]]
       /\ timer' = [r \in Reqs |-> IF r \in S THEN "release" ELSE timer[r]]
       /\ status' = [r \in Reqs |-> IF r \in S /\ status[r] = 0 THEN 503
                                    ELSE status[r]]
       /\ last' = [r \in Reqs |-> IF r \in S THEN FALSE ELSE last[r]]
       /\ ready' = [ready EXCEPT ![e] =
                        (@ \ {<<"deadline", r>> : r \in S})
                        \cup UNION {DoneWork(r) : r \in S}]
       /\ uaf' = IF uaf = "" /\ \E r \in S : Freed(r)
                 THEN "nxt_router_response_error_handler" ELSE uaf
    /\ UNCHANGED sendVars
    /\ UNCHANGED <<refs, link, cancel, peer, expired, client, track, procVars,
                   appVars, mainq, port, locked, hpc, hreq>>

\* nxt_router_http_request_error(), the err_work of the request.
EErrorWork(e) ==
    /\ FastHead(e, "error")
    /\ fast' = [fast EXCEPT ![e] = Tail(@)]
    /\ LET r == Head(fast[e])[2] IN
       /\ Uses(r, "nxt_router_http_request_error")
       /\ Answered(r, 503)
       /\ ready' = [ready EXCEPT ![e] = (@ \ {<<"deadline", r>>})
                                        \cup DoneWork(r)]
       /\ IF rpc[r] = "live"
          THEN Unlink(r, 1) /\ Retract(r)
          ELSE /\ refs' = [refs EXCEPT ![r] = @ - 1]
               /\ UNCHANGED <<rpc, timer, link, track, cancel>>
    /\ UNCHANGED sendVars
    /\ UNCHANGED <<peer, expired, client, procVars, appVars, mainq, port,
                   locked, hpc, hreq>>

(* nxt_router_app_resend() in steps.  It runs from the post of              *)
(* nxt_router_app_resend_post() or from r->requeue_timer.                  *)

\* The request is over: only the count and the reference are left to drop.
\* Else it waits in ack_waiting_req again, under the mutex, before the send.
ResendBegin(e, r) ==
    /\ Uses(r, "nxt_router_app_resend")
    /\ hreq' = [hreq EXCEPT ![e] = r]
    /\ IF rpc[r] = "live"
       THEN /\ link' = [link EXCEPT ![r] = "ack"]
            /\ cancel' = [cancel EXCEPT ![r] = "queued"]
            /\ hstart' = [hstart EXCEPT ![e] = CanStart]
            /\ pending' = IF CanStart THEN pending + 1 ELSE pending
            /\ hpc' = [hpc EXCEPT ![e] = "send"]
       ELSE /\ hpc' = [hpc EXCEPT ![e] =
                          IF ResendLast THEN "over" ELSE "dropFirst"]
            /\ UNCHANGED <<link, cancel, hstart, pending>>
    /\ UNCHANGED <<refs, rpc, peer, expired, timer, last, status, client,
                   track, procVars, hash, requeuing, failsLeft, mainq, port,
                   locked, resendApp, retry, fullLeft>>

EResend(e) ==
    /\ FastHead(e, "resend")
    /\ ResendBegin(e, Head(fast[e])[2])
    /\ fast' = [fast EXCEPT ![e] = Tail(@)]
    /\ ready' = ready

\* nxt_router_app_resend_timer_handler()
ERetry(e, r) ==
    /\ Take(e, <<"retry", r>>)
    /\ ResendBegin(e, r)
    /\ ready' = [ready EXCEPT ![e] = @ \ {<<"retry", r>>}]
    /\ fast' = fast

\* nxt_router_app_queue_send(), then the start that was reserved.  A sweep of
\* the main thread can come before or after this step.
EResendSend(e) ==
    /\ hpc[e] = "send"
    /\ LET r == hreq[e] IN
       /\ Uses(r, "nxt_router_app_resend")
       /\ \/ /\ track' = [track EXCEPT ![r] = "queued"]
             /\ hpc' = [hpc EXCEPT ![e] = "sent"]
             /\ fullLeft' = fullLeft
          \/ /\ fullLeft > 0
             /\ fullLeft' = fullLeft - 1
             /\ hpc' = [hpc EXCEPT ![e] = "unpark"]
             /\ track' = track
    /\ mainq' = IF hstart[e] THEN Append(mainq, <<"start", 0>>) ELSE mainq
    /\ hstart' = [hstart EXCEPT ![e] = FALSE]
    /\ UNCHANGED <<reqVars, procVars, appVars, port, locked, ready, fast,
                   hreq, resendApp, retry>>

\* The queue is full: the request leaves ack_waiting_req again, unless a
\* sweep took it and its reference.  Then it tries again in 10 ms, or, after
\* the last try, it gets 503.
EResendUnpark(e) ==
    /\ hpc[e] = "unpark"
    /\ LET r == hreq[e]
           unlinked == link[r] = "ack"
       IN
       /\ Uses(r, "nxt_router_app_resend")
       /\ cancel' = [cancel EXCEPT ![r] = "retracted"]
       /\ IF ~unlinked /\ CheckUnlinked
          THEN /\ hpc' = [hpc EXCEPT ![e] = "sent"]
               /\ UNCHANGED <<rpc, link, timer, last, status, refs, retry,
                              ready, hreq>>
          ELSE \/ /\ link' = [link EXCEPT ![r] = "no"]
                  /\ retry' = [retry EXCEPT ![r] = TRUE]
                  /\ hpc' = [hpc EXCEPT ![e] = "idle"]
                  /\ hreq' = [hreq EXCEPT ![e] = 0]
                  /\ UNCHANGED <<rpc, timer, last, status, refs, ready>>
               \/ \* The unlink finds no link here; the reference stays.
                  /\ link' = [link EXCEPT ![r] = "no"]
                  /\ rpc' = [rpc EXCEPT ![r] = "gone"]
                  /\ timer' = [timer EXCEPT ![r] = "release"]
                  /\ Answered(r, 503)
                  /\ ready' = [ready EXCEPT ![e] =
                                 (@ \ {<<"deadline", r>>}) \cup DoneWork(r)]
                  /\ hpc' = [hpc EXCEPT ![e] =
                                IF ResendLast THEN "over" ELSE "dropFirst"]
                  /\ UNCHANGED <<refs, retry, hreq>>
    /\ UNCHANGED <<peer, expired, client, track, procVars, appVars, mainq,
                   port, locked, fast, resendApp, fullLeft, hstart>>

\* nxt_router_app_resend_done() reads r->resend_app.  "sent": the reference
\* belongs to the link or to the handler of the sweep; "over": it is still
\* here and goes last; "dropFirst", "doneLate": the mutant.
EResendDone(e) ==
    /\ hpc[e] \in {"sent", "over", "doneLate"}
    /\ LET r == hreq[e] IN
       /\ Uses(r, "nxt_router_app_resend_done")
       /\ resendApp' = [resendApp EXCEPT ![r] = FALSE]
    /\ LET next == IF hpc[e] = "over" THEN "drop" ELSE "idle" IN
       /\ hpc' = [hpc EXCEPT ![e] = next]
       /\ hreq' = [hreq EXCEPT ![e] = IF next = "idle" THEN 0 ELSE @]
    /\ UNCHANGED <<reqVars, track, procVars, appVars, mainq, port, locked,
                   ready, fast, retry, fullLeft, hstart>>

\* nxt_mp_release(r->mem_pool) in nxt_router_app_resend().
EResendDrop(e) ==
    /\ hpc[e] \in {"drop", "dropFirst"}
    /\ LET r == hreq[e] IN
       /\ Uses(r, "nxt_router_app_resend")
       /\ refs' = [refs EXCEPT ![r] = @ - 1]
    /\ LET next == IF hpc[e] = "dropFirst" THEN "doneLate" ELSE "idle" IN
       /\ hpc' = [hpc EXCEPT ![e] = next]
       /\ hreq' = [hreq EXCEPT ![e] = IF next = "idle" THEN 0 ELSE @]
    /\ UNCHANGED sendVars
    /\ UNCHANGED <<rpc, link, cancel, peer, expired, timer, last, status,
                   client, track, procVars, appVars, mainq, port, locked,
                   ready, fast>>

(* nxt_router_app_requeue_handler() in steps.  "parked" is hpc "count" with *)
(* the reference given back to the link, so no release follows.             *)

\* The retraction decides: wait for the next process, or answer 503.
ERequeueDecide(e) ==
    /\ FastHead(e, "requeue")
    /\ fast' = [fast EXCEPT ![e] = Tail(@)]
    /\ LET r == Head(fast[e])[2] IN
       /\ hreq' = [hreq EXCEPT ![e] = r]
       /\ Uses(r, "nxt_router_app_requeue_handler")
       /\ IF rpc[r] = "live"
          THEN /\ Retract(r)
               /\ IF RetractWins(r) \/ cancel[r] = "retracted" \/ ~RetractFirst
                  THEN \* parked in app->requeue_req
                       /\ link' = [link EXCEPT ![r] = "requeue"]
                       /\ hpc' = [hpc EXCEPT ![e] = "countParked"]
                       /\ UNCHANGED <<refs, rpc, timer, last, status, ready>>
                  ELSE /\ Unlink(r, 0)
                       /\ Answered(r, 503)
                       /\ ready' = [ready EXCEPT ![e] =
                                     (@ \ {<<"deadline", r>>}) \cup DoneWork(r)]
                       /\ hpc' = [hpc EXCEPT ![e] =
                                     IF ReleaseLast THEN "count" ELSE "release"]
          ELSE /\ hpc' = [hpc EXCEPT ![e] =
                             IF ReleaseLast THEN "count" ELSE "release"]
               /\ UNCHANGED <<refs, rpc, link, timer, last, status, ready,
                              track, cancel>>
    /\ UNCHANGED sendVars
    /\ UNCHANGED <<peer, expired, client, procVars, appVars, mainq, port,
                   locked>>

\* nxt_mp_release(r->mem_pool) in the handler.
ERequeueRelease(e) ==
    /\ hpc[e] = "release"
    /\ LET r == hreq[e] IN
       /\ refs' = [refs EXCEPT ![r] = @ - 1]
       /\ Uses(r, "nxt_router_app_requeue_handler")
    /\ hpc' = [hpc EXCEPT ![e] = IF ReleaseLast THEN "idle" ELSE "count"]
    /\ hreq' = [hreq EXCEPT ![e] = IF ReleaseLast THEN 0 ELSE @]
    /\ UNCHANGED sendVars
    /\ UNCHANGED <<rpc, link, cancel, peer, expired, timer, last, status,
                   client, track, procVars, appVars, mainq, port, locked,
                   ready, fast>>

\* requeue_pending goes down.  The last handler reads
\* task->thread->engine->shutdown and calls nxt_router_start_app_process(task).
\* The other handlers do not read the task: nxt_router_app_use() reads it only
\* for the last reference to the application, which the model does not drop.
ERequeueCount(e) ==
    /\ hpc[e] \in {"count", "countParked"}
    /\ requeuing' = requeuing - 1
    /\ IF requeuing = 1 /\ HoldStart
       THEN /\ mainq' = Append(mainq, <<"start", 0>>)
            /\ Uses(hreq[e], "nxt_router_app_requeue_handler")
       ELSE UNCHANGED <<mainq, uaf>>
    /\ LET next == IF hpc[e] = "count" /\ ReleaseLast THEN "release" ELSE "idle"
       IN /\ hpc' = [hpc EXCEPT ![e] = next]
          /\ hreq' = [hreq EXCEPT ![e] = IF next = "idle" THEN 0 ELSE @]
    /\ UNCHANGED sendVars
    /\ UNCHANGED <<reqVars, track, procVars, hash, pending, failsLeft, port,
                   locked, ready, fast>>

---------------------------------------------------------------------------

\* Every request is answered and its memory is free; nothing is left to run.
\* Any other state with no next step is a request that hangs or a pool that
\* leaks, and TLC reports it as a deadlock.
AllOver ==
    /\ \A r \in Reqs : rpc[r] = "gone" /\ Freed(r)
    /\ mainq = <<>>
    /\ \A e \in Engines : ready[e] = {} /\ fast[e] = <<>> /\ locked[e] = <<>>
                          /\ port[e] = <<>> /\ Idle(e)
Finished == AllOver /\ UNCHANGED vars

Next ==
    \/ \E p \in Procs :
          \/ \E r \in Reqs : WClaim(p, r)
          \/ WAck(p) \/ WRespond(p) \/ WDie(p)
    \/ \E r \in Reqs : ClientCloses(r)
    \/ MStart \/ MReady \/ MStartFailed \/ MPortClose \/ MRemovePost
    \/ \E e \in Engines :
          \/ EPoll(e) \/ ESignal(e)
          \/ EMsgDropped(e) \/ EAck(e) \/ EAckNoPort(e) \/ EResponse(e)
          \/ ERemovePid(e) \/ EErrorWork(e) \/ EAckUse(e)
          \/ EResend(e) \/ EResendSend(e) \/ EResendUnpark(e)
          \/ EResendDone(e) \/ EResendDrop(e)
          \/ ERequeueDecide(e) \/ ERequeueRelease(e) \/ ERequeueCount(e)
          \/ \E r \in Reqs : ENew(e, r) \/ EClientClose(e, r) \/ EDone(e, r)
                             \/ ERelease(e, r) \/ EDeadline(e, r)
                             \/ ERetry(e, r)
    \/ Finished

Spec == Init /\ [][Next]_vars

---------------------------------------------------------------------------
(* Properties.                                                             *)

\* No function uses a request after its memory pool is free.
NoUseAfterFree == uaf = ""

\* The count is what the holders add up to.  So there is no leak and no
\* release too many, also before anything uses the memory.
Works(r) == LET In(q) == Cardinality({i \in 1..Len(q) :
                             /\ q[i][2] = r
                             /\ q[i][1] \in {"requeue", "resend", "error"}})
            IN In(locked[EngineOf(r)]) + In(fast[EngineOf(r)])
Holds(b) == IF b THEN 1 ELSE 0
Holders(r) ==
    LET e == EngineOf(r) IN
      Holds(last[r] \/ <<"done", r>> \in ready[e])                    \* http
    + Holds(rpc[r] = "live" \/ timer[r] = "release"
            \/ <<"release", r>> \in ready[e])                         \* rpc
    + Holds(link[r] # "no") + Works(r)                                \* link
    + Holds(retry[r] \/ <<"retry", r>> \in ready[e])
    + Holds(hreq[e] = r /\ (hpc[e] \in {"release", "over", "drop",
                                       "dropFirst"}
                            \/ (hpc[e] = "count" /\ ReleaseLast)))
RefsMatch == \A r \in Reqs : refs[r] # -1 => refs[r] = Holders(r)

\* app->resend_pending counts the requests between the two lists.
ResendCount ==
    \A r \in Reqs : LET e == EngineOf(r) IN
        resendApp[r] <=> \/ <<"resend", r>> \in Range(locked[e])
                                            \cup Range(fast[e])
                         \/ retry[r] \/ <<"retry", r>> \in ready[e]
                         \/ hreq[e] = r /\ hpc[e] \in {"send", "sent", "over",
                                "unpark", "dropFirst", "doneLate"}

\* A process takes a request at most once: a request is sent again only when
\* the retraction shows that no process took it.
RunAtMostOnce == \A r \in Reqs : runs[r] <= 1

\* No process is up or starts while an engine still decides (#665).
NoStartWhileRequeuing == requeuing # 0 => Up = {} /\ pending = 1

\* "processes": {"max": 1}
MaxOne == Cardinality(Up) + pending <= 1

=============================================================================
