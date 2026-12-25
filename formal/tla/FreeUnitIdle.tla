----------------------------- MODULE FreeUnitIdle -----------------------------
(***************************************************************************)
(* The idle accounting of the worker processes of one application in the   *)
(* FreeUnit router, and the requests that a worker runs while the router   *)
(* stops waiting for them.                                                 *)
(*                                                                         *)
(* Pin: master f4c3d9de9.  Line numbers without "at" are of the pin.       *)
(* Pull request: https://github.com/freeunitorg/freeunit/pull/1013, which  *)
(* is open.  Line numbers "at ffd9c3849" are of its earlier head           *)
(* ffd9c3849db52cda22b9fbdc4b214c3fa6788d01, on base f96a6b315.  The head  *)
(* is now 8931da047.  It has master merged in, and it calls                *)
(* nxt_router_app_abandon_running() in the same four places.  It has one   *)
(* more commit, "router: stop a process whose abandoned request does not   *)
(* end".  That commit is not in the model.                                 *)
(*                                                                         *)
(* The accounting (src/nxt_router.h:176, src/nxt_port.h:416-497):          *)
(*   app->spare_ports, app->idle_ports  the idle lists, linked through     *)
(*                                      port->idle_link.  A port is in a   *)
(*                                      list when its process is idle.     *)
(*   app->idle_processes                the number of ports in the lists.  *)
(*   port->active_requests              requests that the router handed to *)
(*                                      the process (counted at the ACK).  *)
(*   port->detached, detached_router    the router gave up on a request    *)
(*                                      that the process still runs.       *)
(* nxt_router_app_port_busy() (8348) takes a port out of the lists.        *)
(* nxt_router_app_port_idle() (8390) puts it back when it has no active    *)
(* request, is not detached and is open.  The idle timer                   *)
(* (nxt_router_adjust_idle_timer(), 9627) takes ports from idle_ports      *)
(* while idle_processes > spare_processes.                                 *)
(*                                                                         *)
(* The stop of an idle process.  Master (commits 6c4bd867 and 91d50b8e)    *)
(* keeps the port of such a process registered: the port stays in          *)
(* app->port_hash until the process exits, and port->quit_sent is set      *)
(* (9738).  nxt_router_app_port_idle() does not put a port with quit_sent  *)
(* back in a list (8397).  The QUIT is graceful                            *)
(* (nxt_router_app_idle_quit(), 9410): the process takes no more           *)
(* requests, ends the requests that it has, and exits (nxt_unit_quit(),    *)
(* src/nxt_unit.c:8665).  So the ACK of a request that the process took    *)
(* before it read the QUIT still finds the port.  Later the router sends   *)
(* a QUIT with no parameter to a stopped process that has not exited and   *)
(* has no active request (nxt_router_app_quit_expire() 9551,               *)
(* nxt_router_app_normal_quit() 9490).  A QUIT with no parameter fails     *)
(* every active request of the process.                                    *)
(* Before 6c4bd867 the idle timer took the port out of app->port_hash and  *)
(* sent a QUIT with no parameter at once.  Two switches:                   *)
(*   StopKeeps      TRUE: master.  FALSE: the code before 6c4bd867.        *)
(*   IdleTestsQuit  the quit_sent test of nxt_router_app_port_idle().      *)
(*                  TRUE: master.                                          *)
(*                                                                         *)
(* A request (stream) in the router:                                       *)
(*   "queued"   linked, app_port is the shared port (NXT_SHARED_PORT_ID).  *)
(*              The headers are in the shared application queue, or a      *)
(*              worker claimed them.                                       *)
(*   "acked"    the router handled REQ_HEADERS_ACK                         *)
(*              (nxt_router_req_headers_ack_handler(), 7250): app_port is  *)
(*              the port of the worker, the port is busy, active + 1.      *)
(*   "answered" the ACK came, but the port of the worker is not in         *)
(*              app->port_hash any more (7274): 500, app_port stays the    *)
(*              shared port.  On master this needs a closed port.          *)
(*   "unlinked" nxt_request_rpc_data_unlink() (1549) ran: the request      *)
(*              released its port with its apr_action and the RPC          *)
(*              registration is gone, except for an abandoned request.     *)
(* "ab" is req_rpc_data->abandoned_port.  nxt_router_app_abandon() (8468)  *)
(* marks the port detached, keeps the RPC registration, and                *)
(* nxt_router_app_abandoned_settle() (8547) gives the port back at the     *)
(* last message of the worker or at its exit.                              *)
(*                                                                         *)
(* The pull request adds nxt_router_app_abandon_running() (at ffd9c3849    *)
(* 8129) and calls it before the unlink in four places.  Three of them are *)
(* new behaviour, one switch each (FALSE: pin, TRUE: pull request):        *)
(*   AbandonOnClientDone       nxt_router_http_request_done(), at          *)
(*                             ffd9c3849 9289: the client closed in the    *)
(*                             middle of the response.                     *)
(*   AbandonOnErrorMessage     the r->error branch of                      *)
(*                             nxt_router_response_ready_handler(), at     *)
(*                             ffd9c3849 6614: a message that is not the   *)
(*                             last one comes after the client error.      *)
(*   AbandonOnRefusedResponse  the "fail:" path of the same handler, at    *)
(*                             ffd9c3849 6935.                             *)
(* The fourth, nxt_router_app_timeout() at ffd9c3849 10035, replaces the   *)
(* test at 10971-10980 with the same helper.  For a request that is not a  *)
(* WebSocket the two tests are equal, so the deadline does the same in     *)
(* both versions here.                                                     *)
(*                                                                         *)
(* The window before the acknowledgement (constant ClaimedExpiry).  A      *)
(* worker claimed the request and the router did not handle the ACK yet.   *)
(* app_port is then the shared port, so nxt_router_app_abandon_running()   *)
(* does nothing.                                                           *)
(*   - Client close: a plain HTTP/1 connection on epoll does not have this *)
(*     window.  The router sees a client close only on a read or a send of *)
(*     the connection.  After the last read of the request,                *)
(*     nxt_conn_io_read() blocks the read event (src/nxt_conn_read.c:82),  *)
(*     and nxt_epoll_poll() drops an error when no event is active         *)
(*     (src/nxt_epoll_engine.c:1053).  The router sends nothing before it  *)
(*     handled a response message.  TLS connections and the other event    *)
(*     engines were not checked.  The ACK is the first message of the      *)
(*     request, and it goes to the socket.  A datagram is never read after *)
(*     a queue message that its sender sent later (src/nxt_unit.c:8910).   *)
(*     So r->error is never set before the router handled the ACK.  In the *)
(*     model, ClientClose needs a response message that the router sent.   *)
(*   - Deadline: this is real, and the pin says so (10881-10897).  At the  *)
(*     second expiry with no ACK the router answers 503 and unlinks, which *)
(*     cancels the RPC.  The late ACK finds no handler                     *)
(*     (src/nxt_port_rpc.c:452), so the port never leaves the idle list    *)
(*     while the worker runs the request.  FreeUnitIdle_gap.cfg shows it.  *)
(*                                                                         *)
(* Abstractions:                                                           *)
(*   - One application, one port per worker (the main port).  All          *)
(*     requests are in the shared queue at the start.  No process start:   *)
(*     a request that waits for a process with none left stays (see        *)
(*     Quiet).  start_process after a busy spare is not modelled.          *)
(*   - The steps of different requests interleave freely, as if each       *)
(*     request had its own router engine.  That is a superset.             *)
(*   - A worker sends REQ_HEADERS_ACK, at most two middle messages, and    *)
(*     the last message.  The router reads them in order.  RPC_ERROR is a  *)
(*     last message: nxt_router_response_error_handler() (7398) and the    *)
(*     last branch of nxt_router_response_ready_handler() (6938) do the    *)
(*     same to the accounting.                                             *)
(*   - apr_action is NXT_APR_REQUEST_FAILED until the last message, which  *)
(*     sets NXT_APR_GOT_RESPONSE and unlinks in the same handler.  Both    *)
(*     decrement active_requests.  So it is not a variable.  No WebSocket. *)
(*   - Middle messages after the 500 of an "answered" request are dropped. *)
(*   - detached_app (the START/FINISH edges of the application) is 0.      *)
(*   - Timers expire at any moment after they are armed.  The idle timer   *)
(*     can take any port of idle_ports, not only the first.                *)
(*   - nxt_port_close() (src/nxt_port.c:158) closes the port and runs      *)
(*     nxt_router_app_port_close() (8755) in one step.                     *)
(*   - nxt_router_app_spare_rebalance() moves "the last" port of           *)
(*     idle_ports.  The model takes the one port that is there; with two   *)
(*     workers and Spare = 1 there is at most one.                         *)
(*   - The slot of a stopped process (app->processes and                   *)
(*     nxt_router_app_quit_slot_free()), the waits                         *)
(*     NXT_ROUTER_IDLE_QUIT_WAIT and NXT_ROUTER_IDLE_REQ_WAIT, and a QUIT  *)
(*     that the port refuses are not in the model.  The QUIT with no       *)
(*     parameter can come at any moment after the graceful one, when the   *)
(*     port has no active request.                                         *)
(***************************************************************************)
EXTENDS Integers, Sequences, FiniteSets, TLC

CONSTANTS
    Workers,            \* application processes
    Reqs,               \* requests (streams)
    None,               \* "no worker"
    Threads,            \* requests that one worker runs at the same time
    Spare,              \* "processes": {"spare"}
    TimeoutSet,         \* "limits": {"timeout"} is not 0
    ClaimedExpiry,      \* TRUE: the deadline can expire twice between the
                        \*   claim and the ACK of a live worker.  FALSE: only
                        \*   when the worker exited before it sent the ACK
    AllowCrash,         \* a worker can exit at any moment
    AllowRefuse,        \* the router can refuse a response message
    \* Switches.  FALSE is master f4c3d9de9, TRUE is the pull request.
    AbandonOnClientDone,
    AbandonOnErrorMessage,
    AbandonOnRefusedResponse,
    \* Switches of the idle stop.  TRUE is master f4c3d9de9.
    StopKeeps,          \* the idle timer keeps the port registered and
                        \*   sends a graceful QUIT (6c4bd867)
    IdleTestsQuit       \* nxt_router_app_port_idle() does not put a port
                        \*   with quit_sent back in a list

ASSUME StopKeeps \in BOOLEAN /\ IdleTestsQuit \in BOOLEAN

VARIABLES
    wk,         \* process: [st: "run"/"stopping"/"exited", quit: the QUIT
                \*   that the router sent: "none"/"graceful"/"normal"].
                \*   "stopping": it read a graceful QUIT
    q,          \* the item of the request in the shared application queue
    owner,      \* the worker that claimed the request
    wsent,      \* the last message type that the worker sent for it
    chan,       \* messages of the request on their way to the router
    rq,         \* the router view of the request
    pt,         \* the router view of the port of a worker
    acc,        \* the idle lists and idle_processes
    hist,       \* what the router read: [ack, last]
    reapedBusy  \* the idle timer took a worker that runs an acknowledged
                \*   request

vars == <<wk, q, owner, wsent, chan, rq, pt, acc, hist, reapedBusy>>

Min(a, b) == IF a < b THEN a ELSE b

RECURSIVE SumOver(_, _)
SumOver(f, S) ==
    IF S = {} THEN 0
    ELSE LET x == CHOOSE x \in S : TRUE IN f[x] + SumOver(f, S \ {x})

Linked(r) == rq[r].phase # "unlinked"

\* The RPC registration of the stream (nxt_port_rpc_reg_t).
Registered(r) == Linked(r) \/ rq[r].ab # None

\* nxt_port_rpc_ex_set_peer() (7264) ran: the ACK was handled.
PeerSet(r) ==
    \/ Linked(r) /\ rq[r].phase \in {"acked", "answered"}
    \/ rq[r].ab # None

\* Requests the worker took and did not finish.
Runs(w) == {r \in Reqs : owner[r] = w /\ wsent[r] # "last"}

InList(a, w) == a.idle[w] + a.spare[w] > 0

\* The worker really runs a request whose ACK the router has read.
RunsAcked(w) ==
    /\ wk[w].st # "exited"
    /\ \E r \in Reqs : /\ owner[r] = w
                       /\ hist[r].ack
                       /\ wsent[r] \in {"ack", "mid1", "mid2"}

(***************************************************************************)
(* Operators on the idle lists.  "a" is acc, "p" is a port record.         *)
(***************************************************************************)

\* nxt_queue_chk_remove(&port->idle_link), the idle_processes decrement and
\* nxt_router_app_spare_rebalance() (8299).  Used by
\* nxt_router_app_port_busy() (8348) and nxt_router_app_port_close() (8808).
TakeOut(a, w) ==
    IF ~InList(a, w) THEN a
    ELSE LET wasSpare == a.spare[w] > 0
             b == IF wasSpare
                  THEN [a EXCEPT !.spare[w] = @ - 1, !.n = @ - 1]
                  ELSE [a EXCEPT !.idle[w] = @ - 1, !.n = @ - 1]
         IN IF wasSpare /\ b.n >= Spare
            THEN IF \E v \in Workers : b.idle[v] > 0
                 THEN LET v == CHOOSE v \in Workers : b.idle[v] > 0
                      IN [b EXCEPT !.idle[v] = @ - 1, !.spare[v] = @ + 1]
                 \* nxt_assert(!nxt_queue_is_empty(&app->idle_ports)) fails.
                 ELSE [b EXCEPT !.bad = TRUE]
            ELSE b

\* nxt_router_app_port_idle() (8390).  "p" is the port after the change.
\* Master does not take a port that the idle timer stopped (8397).
PutBack(a, w, p) ==
    IF /\ ~p.closed /\ p.active = 0 /\ ~p.detached /\ ~InList(a, w)
       /\ ~(IdleTestsQuit /\ p.quitSent)
    THEN IF a.n < Spare
         THEN [a EXCEPT !.spare[w] = @ + 1, !.n = @ + 1]
         ELSE [a EXCEPT !.idle[w] = @ + 1, !.n = @ + 1]
    ELSE a

(***************************************************************************)
(* Steps that several actions share.  Each sets pt', acc' and rq'.         *)
(***************************************************************************)

\* nxt_router_app_abandon() (8468) for the worker of request r.  "rec" is
\* the new router record of r, without the abandoned port.
AbandonTo(r, rec) ==
    LET w == owner[r] IN
    /\ pt' = [pt EXCEPT ![w].detached = TRUE, ![w].detRouter = @ + 1]
    /\ acc' = TakeOut(acc, w)
    /\ rq' = [rq EXCEPT ![r] = [rec EXCEPT !.ab = w]]

\* nxt_router_app_abandon_running() (at ffd9c3849 8129): the port is the
\* worker's (the ACK was handled), apr_action is NXT_APR_REQUEST_FAILED and
\* the request is not abandoned yet.
CanAbandon(r) == rq[r].phase = "acked" /\ rq[r].ab = None

\* Abandon if "on" and the helper accepts the request, then go to the unlink.
MaybeAbandon(r, on) ==
    IF on /\ CanAbandon(r)
    THEN AbandonTo(r, [rq[r] EXCEPT !.pc = "unlink"])
    ELSE /\ rq' = [rq EXCEPT ![r].pc = "unlink"]
         /\ UNCHANGED <<pt, acc>>

\* nxt_router_app_abandoned_settle() (8547).  "rec" is the new record of r.
SettleTo(r, rec) ==
    LET w == rq[r].ab
        p == pt[w]
        d == IF p.detRouter # 0 THEN p.detRouter - 1 ELSE 0
        free == p.detRouter # 0 /\ d = 0 /\ p.detached
        p2 == [p EXCEPT !.detRouter = d,
                        !.detached = IF free THEN FALSE ELSE @]
    IN /\ pt' = [pt EXCEPT ![w] = p2]
       /\ acc' = IF free THEN PutBack(acc, w, p2) ELSE acc
       /\ rq' = [rq EXCEPT ![r] = [rec EXCEPT !.ab = None]]

Init ==
    /\ wk = [w \in Workers |-> [st |-> "run", quit |-> "none"]]
    /\ q = [r \in Reqs |-> "inqueue"]
    /\ owner = [r \in Reqs |-> None]
    /\ wsent = [r \in Reqs |-> "none"]
    /\ chan = [r \in Reqs |-> <<>>]
    /\ rq = [r \in Reqs |-> [phase |-> "queued", ab |-> None,
                             rmPeer |-> FALSE, cexp |-> FALSE,
                             sending |-> FALSE, err |-> FALSE,
                             pc |-> "none"]]
    /\ pt = [w \in Workers |-> [active |-> 0, detached |-> FALSE,
                                detRouter |-> 0, closed |-> FALSE,
                                inApp |-> TRUE, quitSent |-> FALSE]]
    \* The ports came in through nxt_router_app_port_release(NXT_APR_NEW_PORT):
    \* the first "Spare" of them went to spare_ports.
    /\ \E sp \in SUBSET Workers :
          /\ Cardinality(sp) = Min(Spare, Cardinality(Workers))
          /\ acc = [idle |-> [w \in Workers |-> IF w \in sp THEN 0 ELSE 1],
                    spare |-> [w \in Workers |-> IF w \in sp THEN 1 ELSE 0],
                    n |-> Cardinality(Workers), bad |-> FALSE]
    /\ hist = [r \in Reqs |-> [ack |-> FALSE, last |-> FALSE]]
    /\ reapedBusy = FALSE

(***************************************************************************)
(* The worker processes (libunit).                                         *)
(***************************************************************************)

\* nxt_app_queue_recv_claim() (src/nxt_app_queue.h:210): the CAS on the
\* tracking word wins against nxt_router_msg_retract().
Claim(w, r) ==
    /\ wk[w].st = "run"
    /\ q[r] = "inqueue"
    /\ Cardinality(Runs(w)) < Threads
    /\ q' = [q EXCEPT ![r] = "claimed"]
    /\ owner' = [owner EXCEPT ![r] = w]
    /\ UNCHANGED <<wk, wsent, chan, rq, pt, acc, hist, reapedBusy>>

WorkerUp(r) == owner[r] # None /\ wk[owner[r]].st # "exited"

\* nxt_unit_send_req_headers_ack() (src/nxt_unit.c:2317), called from
\* nxt_unit_process_req_headers() (src/nxt_unit.c:2043).
SendAck(r) ==
    /\ WorkerUp(r)
    /\ wsent[r] = "none"
    /\ wsent' = [wsent EXCEPT ![r] = "ack"]
    /\ chan' = [chan EXCEPT ![r] = Append(@, "ack")]
    /\ UNCHANGED <<wk, q, owner, rq, pt, acc, hist, reapedBusy>>

\* A response message that is not the last one (headers or a body chunk).
\* At most two: the second one can come after a client error.
SendMid(r) ==
    /\ WorkerUp(r)
    /\ wsent[r] \in {"ack", "mid1"}
    /\ wsent' = [wsent EXCEPT ![r] = IF @ = "ack" THEN "mid1" ELSE "mid2"]
    /\ chan' = [chan EXCEPT ![r] = Append(@, "mid")]
    /\ UNCHANGED <<wk, q, owner, rq, pt, acc, hist, reapedBusy>>

\* The last message (port_msg.last = 1): the worker is done with r.
SendLast(r) ==
    /\ WorkerUp(r)
    /\ wsent[r] \in {"ack", "mid1", "mid2"}
    /\ wsent' = [wsent EXCEPT ![r] = "last"]
    /\ chan' = [chan EXCEPT ![r] = Append(@, "last")]
    /\ UNCHANGED <<wk, q, owner, rq, pt, acc, hist, reapedBusy>>

\* nxt_unit_quit() (src/nxt_unit.c:8665) with NXT_QUIT_GRACEFUL: the
\* process leaves the shared queue (8690-8696) and keeps its requests.
ReadGraceful(w) ==
    /\ wk[w].st = "run"
    /\ wk[w].quit = "graceful"
    /\ wk' = [wk EXCEPT ![w].st = "stopping"]
    /\ UNCHANGED <<q, owner, wsent, chan, rq, pt, acc, hist, reapedBusy>>

\* The process has no request left after a graceful QUIT: it exits.
GracefulExit(w) ==
    /\ wk[w].st = "stopping"
    /\ Runs(w) = {}
    /\ wk' = [wk EXCEPT ![w].st = "exited"]
    /\ UNCHANGED <<q, owner, wsent, chan, rq, pt, acc, hist, reapedBusy>>

\* nxt_unit_quit() (src/nxt_unit.c:8665) with no parameter: every active
\* request ends with RPC_ERROR (a last message), then the process exits.
HandleQuit(w) ==
    /\ wk[w].st # "exited"
    /\ wk[w].quit = "normal"
    /\ LET rs == Runs(w) IN
       /\ wsent' = [r \in Reqs |-> IF r \in rs THEN "last" ELSE wsent[r]]
       /\ chan' = [r \in Reqs |-> IF r \in rs THEN Append(chan[r], "last")
                                              ELSE chan[r]]
    /\ wk' = [wk EXCEPT ![w].st = "exited"]
    /\ UNCHANGED <<q, owner, rq, pt, acc, hist, reapedBusy>>

\* A crash or a kill.  Messages already sent stay in the router socket.
Crash(w) ==
    /\ AllowCrash
    /\ wk[w].st # "exited"
    /\ wk' = [wk EXCEPT ![w].st = "exited"]
    /\ UNCHANGED <<q, owner, wsent, chan, rq, pt, acc, hist, reapedBusy>>

(***************************************************************************)
(* The router engine of a request.                                         *)
(***************************************************************************)

\* nxt_port_rpc_handler() (src/nxt_port_rpc.c:426) and the handlers of the
\* request: nxt_router_response_ready_handler() (6878),
\* nxt_router_req_headers_ack_handler() (7250) and
\* nxt_router_response_error_handler() (7398).  The step reads one message.
\* An unlink that the handler ends with is the next step, Unlink(r).
Recv(r) ==
    /\ rq[r].pc = "none"
    /\ chan[r] # <<>>
    /\ LET m == Head(chan[r])
           x == rq[r]
           w == owner[r]
       IN
       /\ chan' = [chan EXCEPT ![r] = Tail(@)]
       /\ hist' = [hist EXCEPT ![r].ack = @ \/ m = "ack",
                               ![r].last = @ \/ m = "last"]
       /\ CASE ~Registered(r) ->
                 \* No handler found (src/nxt_port_rpc.c:452): dropped.
                 UNCHANGED <<rq, pt, acc>>
            [] ~Linked(r) ->
                 \* An abandoned request: req_rpc_data->request is NULL
                 \* (6904).  Only the last message settles (6912).
                 IF m = "last" THEN SettleTo(r, x)
                 ELSE UNCHANGED <<rq, pt, acc>>
            [] x.err ->
                 \* The client is gone (6919).  The pull request abandons
                 \* first if the message is not the last one (at ffd9c3849
                 \* 6612-6615).
                 MaybeAbandon(r, AbandonOnErrorMessage /\ m # "last")
            [] m = "ack" ->
                 \* nxt_port_hash_find() (7274): is the port still known?
                 IF pt[w].inApp
                 THEN /\ pt' = [pt EXCEPT ![w].active = @ + 1]
                      /\ acc' = TakeOut(acc, w)
                      /\ rq' = [rq EXCEPT ![r].phase = "acked"]
                 ELSE /\ rq' = [rq EXCEPT ![r].phase = "answered"]
                      /\ UNCHANGED <<pt, acc>>
            [] m = "mid" /\ x.phase = "acked" ->
                 \/ \* The router sends the response to the client.
                    /\ rq' = [rq EXCEPT ![r].sending = TRUE]
                    /\ UNCHANGED <<pt, acc>>
                 \/ \* "fail:" (7175): bad header, compression error, 406.
                    \* The pull request abandons first (at ffd9c3849
                    \* 6933-6936).
                    /\ AllowRefuse
                    /\ MaybeAbandon(r, AbandonOnRefusedResponse)
            [] m = "mid" ->
                 \* An "answered" request (abstraction: dropped).
                 UNCHANGED <<rq, pt, acc>>
            [] m = "last" ->
                 \* The last branch (6938) or RPC_ERROR (7398): unlink.
                 /\ rq' = [rq EXCEPT ![r].pc = "unlink"]
                 /\ UNCHANGED <<pt, acc>>
    /\ UNCHANGED <<wk, q, owner, wsent, reapedBusy>>

\* nxt_request_rpc_data_unlink() (1549): nxt_router_app_port_release()
\* (8608) with NXT_APR_REQUEST_FAILED or NXT_APR_GOT_RESPONSE, then the RPC
\* cancel unless nxt_router_app_abandon() cleared rpc_cancel.
Unlink(r) ==
    /\ rq[r].pc = "unlink"
    /\ IF rq[r].phase = "acked"
       THEN LET w == owner[r]
                p2 == [pt[w] EXCEPT !.active = @ - 1]
            IN /\ pt' = [pt EXCEPT ![w] = p2]
               /\ acc' = PutBack(acc, w, p2)
       ELSE \* The shared port: only app->active_requests changes.
            UNCHANGED <<pt, acc>>
    /\ rq' = [rq EXCEPT ![r].phase = "unlinked", ![r].pc = "none"]
    /\ UNCHANGED <<wk, q, owner, wsent, chan, hist, reapedBusy>>

\* A send to the client fails: nxt_h1p_request_send_state (src/nxt_h1proto.c
\* :2147) -> nxt_http_request_error_handler() (src/nxt_http_request.c:1244)
\* sets r->error and discards.  Only after a response message was sent.
ClientClose(r) ==
    /\ rq[r].pc = "none"
    /\ Linked(r)
    /\ rq[r].phase = "acked"
    /\ rq[r].sending
    /\ ~rq[r].err
    /\ rq' = [rq EXCEPT ![r].err = TRUE]
    /\ UNCHANGED <<wk, q, owner, wsent, chan, pt, acc, hist, reapedBusy>>

\* nxt_router_http_request_done() (10200): the completion of r->last after
\* the discard, or after the 500 of an "answered" request.  The pull request
\* abandons first (at ffd9c3849 9289).
RequestDone(r) ==
    /\ rq[r].pc = "none"
    /\ Linked(r)
    /\ rq[r].err \/ rq[r].phase = "answered"
    /\ MaybeAbandon(r, AbandonOnClientDone)
    /\ UNCHANGED <<wk, q, owner, wsent, chan, hist, reapedBusy>>

\* nxt_router_app_timeout() (10837).
Deadline(r) ==
    /\ rq[r].pc = "none"
    /\ Linked(r)
    /\ \/ \* Still in the queue: the retraction wins (10922), 503, unlink.
          \* With "timeout": 0 the timer only re-arms (10914).
          /\ rq[r].phase = "queued"
          /\ q[r] = "inqueue"
          /\ TimeoutSet
          /\ q' = [q EXCEPT ![r] = "retracted"]
          /\ rq' = [rq EXCEPT ![r].pc = "unlink"]
          /\ UNCHANGED <<pt, acc>>
       \/ \* Claimed, no ACK yet (10926): the first expiry re-arms, the
          \* second one answers 503 and unlinks.  No abandon: app_port is
          \* the shared port.
          /\ rq[r].phase = "queued"
          /\ q[r] = "claimed"
          /\ \/ ClaimedExpiry
             \/ wk[owner[r]].st = "exited" /\ wsent[r] = "none"
          /\ IF ~rq[r].cexp
             THEN rq' = [rq EXCEPT ![r].cexp = TRUE]
             ELSE rq' = [rq EXCEPT ![r].pc = "unlink"]
          /\ UNCHANGED <<pt, acc, q>>
       \/ \* Acknowledged: abandon (10971-10980, at ffd9c3849 10035), 503.
          /\ rq[r].phase = "acked"
          /\ TimeoutSet
          /\ MaybeAbandon(r, TRUE)
          /\ UNCHANGED q
    /\ UNCHANGED <<wk, owner, wsent, chan, hist, reapedBusy>>

(***************************************************************************)
(* The idle timer and the exit of a process.                               *)
(***************************************************************************)

\* nxt_router_adjust_idle_timer() (9627): one port out of idle_ports
\* (9719).  Master sets quit_sent (9738) and sends a graceful QUIT (9750);
\* the port stays in app->port_hash.  Before 6c4bd867 the port left
\* app->port_hash, and the QUIT had no parameter.
Reap(w) ==
    /\ acc.n > Spare
    /\ acc.idle[w] > 0
    /\ acc' = [acc EXCEPT !.idle[w] = @ - 1, !.n = @ - 1]
    /\ IF StopKeeps
       THEN /\ pt' = [pt EXCEPT ![w].quitSent = TRUE]
            /\ wk' = [wk EXCEPT ![w].quit = IF @ = "none" THEN "graceful"
                                                           ELSE @]
       ELSE /\ pt' = [pt EXCEPT ![w].inApp = FALSE]
            /\ wk' = [wk EXCEPT ![w].quit = "normal"]
    /\ reapedBusy' = (reapedBusy \/ RunsAcked(w))
    /\ UNCHANGED <<q, owner, wsent, chan, rq, hist>>

\* nxt_router_app_quit_expire() (9551) and nxt_router_app_normal_quit()
\* (9490): a stopped process that has not exited and has no active request
\* gets a QUIT with no parameter.  A request that the router gave up on
\* does not count (9575-9578): it may never end.
NormalQuit(w) ==
    /\ StopKeeps
    /\ pt[w].quitSent
    /\ ~pt[w].closed
    /\ pt[w].active = 0
    /\ wk[w].quit = "graceful"
    /\ wk' = [wk EXCEPT ![w].quit = "normal"]
    /\ UNCHANGED <<q, owner, wsent, chan, rq, pt, acc, hist, reapedBusy>>

\* nxt_port_close() (src/nxt_port.c:158) on the main thread: pair[1] = -1,
\* then nxt_router_app_port_close() (8755) if port->app is still set.  The
\* idle timer of master does not clear it; before 6c4bd867 it did.  The
\* close clears the detached state (8833-8838).
PortClose(w) ==
    /\ wk[w].st = "exited"
    /\ ~pt[w].closed
    /\ IF pt[w].inApp
       THEN /\ pt' = [pt EXCEPT ![w] = [@ EXCEPT !.closed = TRUE,
                                                 !.inApp = FALSE,
                                                 !.detached = FALSE,
                                                 !.detRouter = 0]]
            /\ acc' = TakeOut(acc, w)
       ELSE /\ pt' = [pt EXCEPT ![w].closed = TRUE]
            /\ UNCHANGED acc
    /\ UNCHANGED <<wk, q, owner, wsent, chan, rq, hist, reapedBusy>>

\* nxt_router_app_process_remove_pid() (2577), posted to the engine of the
\* request: nxt_port_rpc_remove_peer() calls the error handler of a stream
\* whose peer is the dead process (7398): settle, then 503 and unlink.
RemovePeer(r) ==
    /\ owner[r] # None
    /\ pt[owner[r]].closed
    /\ ~rq[r].rmPeer
    /\ rq[r].pc = "none"
    /\ IF PeerSet(r)
       THEN IF rq[r].ab # None
            THEN SettleTo(r, [rq[r] EXCEPT !.rmPeer = TRUE])
            ELSE /\ rq' = [rq EXCEPT ![r].rmPeer = TRUE, ![r].pc = "unlink"]
                 /\ UNCHANGED <<pt, acc>>
       ELSE /\ rq' = [rq EXCEPT ![r].rmPeer = TRUE]
            /\ UNCHANGED <<pt, acc>>
    /\ UNCHANGED <<wk, q, owner, wsent, chan, hist, reapedBusy>>

(***************************************************************************)
(* The specification.                                                      *)
(***************************************************************************)

ReqFinished(r) ==
    /\ rq[r].pc = "none"
    /\ chan[r] = <<>>
    /\ ~Registered(r)
    /\ \/ q[r] = "retracted"
       \/ owner[r] # None
          /\ (wsent[r] = "last" \/ wk[owner[r]].st = "exited")

\* With "timeout": 0 a request waits in the queue for a process.  The
\* process start is not in the model.
WaitsForStart(r) ==
    /\ Linked(r)
    /\ rq[r].pc = "none"
    /\ rq[r].phase = "queued"
    /\ q[r] = "inqueue"
    /\ ~TimeoutSet
    /\ \A w \in Workers : wk[w].st = "exited"

Quiet == \A r \in Reqs : ReqFinished(r) \/ WaitsForStart(r)

\* Every request is over.  This step keeps the deadlock check of TLC for the
\* states where a request waits for ever.
Terminated == Quiet /\ UNCHANGED vars

Next ==
    \/ \E w \in Workers, r \in Reqs : Claim(w, r)
    \/ \E r \in Reqs : SendAck(r) \/ SendMid(r) \/ SendLast(r)
    \/ \E w \in Workers : HandleQuit(w) \/ Crash(w) \/ Reap(w) \/ PortClose(w)
    \/ \E w \in Workers : ReadGraceful(w) \/ GracefulExit(w) \/ NormalQuit(w)
    \/ \E r \in Reqs : Recv(r) \/ Unlink(r) \/ ClientClose(r)
                       \/ RequestDone(r) \/ Deadline(r) \/ RemovePeer(r)
    \/ Terminated

Spec == Init /\ [][Next]_vars

\* The worker ends what it runs, and the router handles what comes in.  No
\* fairness for the client, the deadline, the idle timer and a crash.
Fairness ==
    /\ \A r \in Reqs : /\ WF_vars(SendAck(r)) /\ WF_vars(SendLast(r))
                       /\ WF_vars(Recv(r)) /\ WF_vars(Unlink(r))
                       /\ WF_vars(RequestDone(r)) /\ WF_vars(RemovePeer(r))
    /\ \A w \in Workers : /\ WF_vars(HandleQuit(w)) /\ WF_vars(PortClose(w))
                          /\ WF_vars(ReadGraceful(w))
                          /\ WF_vars(GracefulExit(w))

FairSpec == Spec /\ Fairness

Symmetry == Permutations(Workers) \cup Permutations(Reqs)

-----------------------------------------------------------------------------
(***************************************************************************)
(* Properties.                                                             *)
(***************************************************************************)

TypeOK ==
    /\ wk \in [Workers -> [st : {"run", "stopping", "exited"},
                           quit : {"none", "graceful", "normal"}]]
    /\ q \in [Reqs -> {"inqueue", "claimed", "retracted"}]
    /\ owner \in [Reqs -> Workers \cup {None}]
    /\ wsent \in [Reqs -> {"none", "ack", "mid1", "mid2", "last"}]
    /\ chan \in [Reqs -> Seq({"ack", "mid", "last"})]
    /\ rq \in [Reqs -> [phase : {"queued", "acked", "answered", "unlinked"},
                        ab : Workers \cup {None}, rmPeer : BOOLEAN,
                        cexp : BOOLEAN, sending : BOOLEAN, err : BOOLEAN,
                        pc : {"none", "unlink"}]]
    /\ pt \in [Workers -> [active : Nat, detached : BOOLEAN, detRouter : Nat,
                           closed : BOOLEAN, inApp : BOOLEAN,
                           quitSent : BOOLEAN]]
    /\ acc \in [idle : [Workers -> Nat], spare : [Workers -> Nat],
                n : Int, bad : BOOLEAN]
    /\ hist \in [Reqs -> [ack : BOOLEAN, last : BOOLEAN]]
    /\ reapedBusy \in BOOLEAN

\* After the router read the ACK of a request, and until it reads the last
\* message of the worker or closes the port of the worker, that port is not
\* in an idle list.
PortBusyWhileRunning ==
    \A r \in Reqs :
        (/\ owner[r] # None
         /\ hist[r].ack
         /\ ~hist[r].last
         /\ ~pt[owner[r]].closed)
        => ~InList(acc, owner[r])

\* The idle timer never sends QUIT to a process that runs a request whose
\* ACK the router has read.
NoReapWhileRunning == ~reapedBusy

\* idle_processes is the number of ports in the idle lists, and not negative.
IdleCount ==
    /\ acc.n = SumOver([w \in Workers |-> acc.idle[w] + acc.spare[w]],
                       Workers)
    /\ acc.n >= 0

\* A port is in at most one list, at most once (one port->idle_link).
AtMostOneList == \A w \in Workers : acc.idle[w] + acc.spare[w] <= 1

\* The assertions of the idle timer (9663) and of the rebalance (8313).
ReaperAssert ==
    /\ acc.n > Spare => \E w \in Workers : acc.idle[w] > 0
    /\ ~acc.bad

\* The idle timer asserts that a port in idle_ports is not detached (9675).
NotDetachedWhenIdle ==
    \A w \in Workers : InList(acc, w) => ~pt[w].detached

\* A port that the idle timer took, or that closed, never comes back.
ReapedStaysOut ==
    \A w \in Workers : (~pt[w].inApp \/ pt[w].quitSent) => ~InList(acc, w)
\* The ACK of a request finds the port of its worker, unless the port is
\* closed: the idle timer does not make the router answer 500.
AckFindsPort ==
    \A r \in Reqs : rq[r].phase = "answered" => pt[owner[r]].closed

\* Every abandoned request is settled at last.
AbandonSettles == \A r \in Reqs : rq[r].ab # None ~> rq[r].ab = None

\* A port does not stay detached for ever.
DetachedEnds == \A w \in Workers : pt[w].detached ~> ~pt[w].detached

=============================================================================
