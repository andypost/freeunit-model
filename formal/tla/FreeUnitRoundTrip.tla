---------------------------- MODULE FreeUnitRoundTrip ----------------------------
(***************************************************************************)
(* The message passing between the FreeUnit router and the processes of    *)
(* one application, as of master f4c3d9de9.  The line numbers are of that  *)
(* commit.                                                                 *)
(*                                                                         *)
(* A request makes one round trip through two channels.                    *)
(*                                                                         *)
(*   router -> application: the shared application queue                   *)
(*     (nxt_app_queue_t, src/nxt_app_queue.h).  Router threads put         *)
(*     request items into a ring in shared memory.  A READ_QUEUE datagram  *)
(*     on the socket of the shared port is the doorbell.  Each item has a  *)
(*     tracking word.  A worker claims an item with a compare-and-swap on  *)
(*     that word, and the router takes an item back with the same          *)
(*     compare-and-swap.                                                   *)
(*                                                                         *)
(*   application -> router: the port of a router engine                    *)
(*     (nxt_port_queue_t, src/nxt_port_queue.h, and a datagram socket).    *)
(*     Small messages go into a ring.  The counter "nitems" decides the    *)
(*     doorbell: only the sender that moves it from 0 to 1 sends a         *)
(*     READ_QUEUE datagram.  A message that does not fit goes to the       *)
(*     socket, and a READ_SOCKET marker in the ring keeps its place.       *)
(*                                                                         *)
(* Each action is one atomic operation on shared memory or one system      *)
(* call.  The comment of an action names the C code that it stands for.    *)
(*                                                                         *)
(* Abstractions:                                                           *)
(*   - The NNCQ rings are linearizable FIFO queues.  The 32-bit counters   *)
(*     do not wrap.                                                        *)
(*   - There is one router engine port.  The enqueue steps of different    *)
(*     requests interleave freely, as if each request ran on its own       *)
(*     router thread.  That is a superset of the real interleavings.       *)
(*   - Shared memory segments, the port of a worker (REQ_BODY, QUIT), the  *)
(*     GET_PORT round trip, process start-up and message fragments are     *)
(*     not in the model.                                                   *)
(*   - A worker waits on the shared port with poll(): a datagram that is   *)
(*     not read keeps every waiting worker runnable.                       *)
(*   - poll() in nxt_unit_read_buf() has a timeout of 1000 ms and then     *)
(*     reads the queue again.  The model has no such step.  So AppStall    *)
(*     is a delay of up to one second for a worker in nxt_unit_run(), and  *)
(*     a stall for a module with its own event loop (ASGI, Node.js).       *)
(*   - A timer can expire at any moment after it is armed.                 *)
(*   - The sweep after the last process died runs whenever no process is   *)
(*     left.  Master has more conditions (nxt_router.c:8909): a start is   *)
(*     reserved and no other start or sweep is pending.                    *)
(*   - nxt_app_queue_depth() is one read here.  In C it is two.            *)
(***************************************************************************)
EXTENDS Integers, Sequences, FiniteSets, TLC

CONSTANTS
    Workers,            \* application processes (one libunit context each)
    Reqs,               \* requests; a request is also its stream number
    NoWorker, NoReq,    \* "none" values
    NSlots,             \* items of the application queue (NXT_APP_QUEUE_SIZE)
    Bounds,             \* values of depth_bound a router thread may compute
    SockCap,            \* datagrams the shared port socket takes before it
                        \*   is "backlogged" (nxt_port_socket_doorbell())
    Plan,               \* the channel of each message of a request:
                        \*   "S" socket, "Q" ring.  Plan[1] is REQ_HEADERS_ACK
    MaxCrashes,         \* how many times a worker can be killed
    CrashAt,            \* the worker steps before which a kill can come
    LimitTimeout,       \* TRUE: "limits": {"timeout"} is set, so the router
                        \*   can take a waiting request back at any moment
    AckTimers,          \* TRUE: the timers of a request with no
                        \*   acknowledgement can expire, as in master.
                        \*   FALSE: they never do.  With no faults a request
                        \*   can then end only with its response, so the
                        \*   deadlock check and the liveness property are
                        \*   strict
    \* Switches.  TRUE is the behaviour of master; FALSE is a mutation.
    ClaimBeforeFree,    \* the worker claims an item before it frees its slot
    ReaderRecheck,      \* the router reads the ring again after it gives its
                        \*   nitems credit back
    DrainBeforeSocket,  \* a request with messages in the ring waits for the
                        \*   router to take them before it uses the socket
    MarkerFirst,        \* the READ_SOCKET marker goes into the ring before
                        \*   its datagram goes to the socket
    RearmOnClose        \* the router rings again when a worker port closes
                        \*   and the application queue is not empty

ASSUME
    /\ NSlots \in Nat \ {0}
    /\ Bounds # {} /\ Bounds \subseteq Nat \ {0}
    /\ SockCap \in Nat \ {0}
    /\ Len(Plan) >= 2 /\ Plan[1] = "S"
    /\ \A k \in DOMAIN Plan : Plan[k] \in {"S", "Q"}
    /\ MaxCrashes \in Nat
    /\ {LimitTimeout, AckTimers, ClaimBeforeFree, ReaderRecheck,
        DrainBeforeSocket, MarkerFirst, RearmOnClose} \subseteq BOOLEAN
    /\ LimitTimeout => AckTimers
    \* The model has no timeout for a request that waits to be sent again.
    /\ ~LimitTimeout \/ MaxCrashes = 0

VARIABLES
    \* The shared application queue and the socket of the shared port.
    aqRing,     \* nxt_app_queue_t.queue: slots, oldest first
    aqFree,     \* nxt_app_queue_t.free_items: slots, oldest first
    aqData,     \* items[i].data: the stream of the request in slot i
    aqTrack,    \* items[i].tracking: the stream, or NoReq once it is
                \*   claimed or cancelled
    aqHead,     \* the number of items taken from the ring (its head)
    notified,   \* nxt_app_queue_t.notified
    ssock,      \* READ_QUEUE datagrams not yet read from the shared port
    \* The router: one record for each request.
    rq,
    \* The workers: one record for each process.
    wk,
    \* The port of the router engine.
    eq,         \* nxt_port_queue_t.queue: items, oldest first
    eqHead,     \* the number of items taken from the ring (its head)
    nitems,     \* nxt_port_queue_t.nitems
    es,         \* datagrams in the socket, oldest first
    rd,         \* the reader: nxt_port_queue_read_handler()
    \* Faults and recovery.
    dead,       \* workers that are killed
    closing,    \* killed workers whose port the router has not closed yet
    sweep,      \* requests posted to nxt_router_app_requeue_handler()
    crashes,    \* kills so far
    \* History, read only by the properties.
    hist, orderErr, tooMany

aqVars    == <<aqRing, aqFree, aqData, aqTrack, aqHead, notified, ssock>>
epVars    == <<eq, eqHead, nitems, es, rd>>
faultVars == <<dead, closing, sweep, crashes>>
histVars  == <<hist, orderErr, tooMany>>
vars      == <<aqVars, rq, wk, epVars, faultVars, histVars>>

Slots  == 1..NSlots
NMsg   == Len(Plan)
Final  == {"done", "failed", "timeout"}

WorkerPcs ==
    {"q1", "poll", "q2", "recv", "clr",         \* wait for a request
     "claim", "free", "depth", "unflag",        \* nxt_app_queue_recv_claim()
     "drain", "qe", "qi", "qn", "me", "mi", "md"}   \* nxt_unit_req_send()

Marker        == [k |-> "M",    r |-> NoReq, n |-> 0, w |-> NoWorker, g |-> 0]
Wake          == [k |-> "RQ",   r |-> NoReq, n |-> 0, w |-> NoWorker, g |-> 0]
NoMsg         == [k |-> "none", r |-> NoReq, n |-> 0, w |-> NoWorker, g |-> 0]
Data(r, n, w, g) == [k |-> "D", r |-> r, n |-> n, w |-> w, g |-> g]

Live(w)   == w \notin dead
SeqSet(s) == {s[k] : k \in 1..Len(s)}

-----------------------------------------------------------------------------
Init ==
    /\ aqRing = <<>>
    /\ aqFree = [i \in 1..NSlots |-> i]
    /\ aqData = [i \in Slots |-> NoReq]
    /\ aqTrack = [i \in Slots |-> NoReq]
    /\ aqHead = 0
    /\ notified = 0
    /\ ssock = 0
    /\ rq = [r \in Reqs |->
               [pc |-> "new", send |-> "idle", cookie |-> 0, tpos |-> 0,
                cancel |-> "QUEUED", peer |-> NoWorker, next |-> 1]]
    /\ wk = [w \in Workers |->
               [pc |-> "q1", slot |-> 0, req |-> NoReq, from |-> "q1",
                claimed |-> FALSE, msg |-> 0, qpos |-> 0, qd |-> FALSE,
                gen |-> 0]]
    /\ eq = <<>>
    /\ eqHead = 0
    /\ nitems = 0
    /\ es = <<>>
    /\ rd = [pc |-> "sleep", fromSock |-> 0, susp |-> NoMsg, ready |-> FALSE]
    /\ dead = {}
    /\ closing = {}
    /\ sweep = {}
    /\ crashes = 0
    /\ hist = [r \in Reqs |->
                 [sends |-> 0, claims |-> 0, drops |-> 0, retracts |-> 0,
                  answers |-> 0]]
    /\ orderErr = FALSE
    /\ tooMany = FALSE

-----------------------------------------------------------------------------
(***************************************************************************)
(* The router sends a request: nxt_router_app_queue_send() and             *)
(* nxt_app_queue_send_bound(), src/nxt_router.c:10348 and                  *)
(* src/nxt_app_queue.h:82.                                                 *)
(***************************************************************************)

\* Take a free slot, write the item and its tracking word.  A request that
\* the router took back when the last process died is sent again once a
\* process is there (nxt_router_app_resend()).
R_Alloc(r) ==
    /\ \/ rq[r].pc = "new" /\ rq[r].send = "idle"
       \/ rq[r].pc = "requeue" /\ rq[r].send = "sent"
                               /\ \E w \in Workers : Live(w)
    /\ aqFree # <<>>
    /\ LET i == Head(aqFree) IN
         /\ aqFree' = Tail(aqFree)
         /\ aqData' = [aqData EXCEPT ![i] = r]
         /\ aqTrack' = [aqTrack EXCEPT ![i] = r]
         /\ rq' = [rq EXCEPT ![r].send = "enq", ![r].cookie = i,
                             ![r].cancel = "QUEUED"]
    /\ UNCHANGED <<aqRing, aqHead, notified, ssock, wk, epVars, faultVars,
                   histVars>>

\* No free slot: nxt_app_queue_send_bound() answers NXT_AGAIN and the router
\* answers the request with an error (src/nxt_router.c:10256).  A request
\* that waits to be sent again gets 503 after NXT_ROUTER_RESEND_RETRIES.
R_Full(r) ==
    /\ \/ rq[r].pc = "new" /\ rq[r].send = "idle"
       \/ rq[r].pc = "requeue" /\ rq[r].send = "sent"
    /\ aqFree = <<>>
    /\ rq' = [rq EXCEPT ![r].pc = "failed"]
    /\ hist' = [hist EXCEPT ![r].answers = @ + 1]
    /\ UNCHANGED <<aqVars, wk, epVars, faultVars, orderErr, tooMany>>

\* nxt_app_nncq_enqueue_pos(): a worker can take the item from now on.
R_Enqueue(r) ==
    /\ rq[r].send = "enq"
    /\ aqRing' = Append(aqRing, rq[r].cookie)
    /\ rq' = [rq EXCEPT ![r].send = "decide", ![r].pc = "wait",
                        ![r].tpos = aqHead + Len(aqRing), ![r].next = 1,
                        ![r].peer = NoWorker]
    /\ hist' = [hist EXCEPT ![r].sends = @ + 1]
    /\ UNCHANGED <<aqFree, aqData, aqTrack, aqHead, notified, ssock, wk,
                   epVars, faultVars, orderErr, tooMany>>

\* The doorbell decision.  With depth_bound 1 it is the 0 -> 1 step of the
\* "notified" flag.  With more readers it is the position of the item,
\* measured against a head that can have moved since the enqueue
\* (nxt_app_queue_notify_decision()).  The no-doorbell answer of the
\* position rule needs more requests in the ring than depth_bound; see
\* FreeUnitRoundTrip_depth.cfg.  The properties check that a request never waits
\* with every worker asleep.  They do not check how many workers wake.
R_Decide(r) ==
    /\ rq[r].send = "decide"
    /\ \E b \in Bounds :
         LET pos  == rq[r].tpos - aqHead
             ring == IF b = 1 THEN notified = 0 ELSE (pos < 0 \/ pos < b)
         IN /\ notified' = IF b = 1 THEN 1 ELSE notified
            /\ rq' = [rq EXCEPT ![r].send = IF ring THEN "ring" ELSE "sent"]
    /\ UNCHANGED <<aqRing, aqFree, aqData, aqTrack, aqHead, ssock, wk,
                   epVars, faultVars, histVars>>

\* nxt_port_socket_doorbell(): a READ_QUEUE datagram, not sent while the
\* shared port is backlogged.
R_Ring(r) ==
    /\ rq[r].send = "ring"
    /\ ssock' = IF ssock < SockCap THEN ssock + 1 ELSE ssock
    /\ rq' = [rq EXCEPT ![r].send = "sent"]
    /\ UNCHANGED <<aqRing, aqFree, aqData, aqTrack, aqHead, notified, wk,
                   epVars, faultVars, histVars>>

(***************************************************************************)
(* The timers of a request with no acknowledgement:                        *)
(* nxt_router_app_timeout() and nxt_router_msg_retract(),                  *)
(* src/nxt_router.c:10837 and :1422.                                       *)
(***************************************************************************)

\* The first expiry.  With "timeout": 0 the handler leaves a request alone
\* while its tracking word still holds its stream (nxt_router_msg_queued()).
\* The compare-and-swap decides whether the router or a worker has the
\* request.
R_Timeout(r) ==
    /\ AckTimers
    /\ rq[r].pc = "wait" /\ rq[r].send = "sent"
    /\ rq[r].cancel = "QUEUED"
    /\ LimitTimeout \/ aqTrack[rq[r].cookie] # r
    /\ IF aqTrack[rq[r].cookie] = r
         THEN /\ aqTrack' = [aqTrack EXCEPT ![rq[r].cookie] = NoReq]
              /\ rq' = [rq EXCEPT ![r].cancel = "RETRACTED",
                                  ![r].pc = "timeout"]
              /\ hist' = [hist EXCEPT ![r].retracts = @ + 1,
                                      ![r].answers = @ + 1]
         ELSE /\ rq' = [rq EXCEPT ![r].cancel = "CLAIMED"]
              /\ UNCHANGED <<aqTrack, hist>>
    /\ UNCHANGED <<aqRing, aqFree, aqData, aqHead, notified, ssock, wk,
                   epVars, faultVars, orderErr, tooMany>>

\* The second expiry: a worker claimed the request and did not acknowledge
\* it.  The router answers 503.  Later messages of the stream find no
\* handler.
R_AckExpire(r) ==
    /\ AckTimers
    /\ rq[r].pc = "wait" /\ rq[r].send = "sent"
    /\ rq[r].cancel = "CLAIMED"
    /\ rq' = [rq EXCEPT ![r].pc = "failed"]
    /\ hist' = [hist EXCEPT ![r].answers = @ + 1]
    /\ UNCHANGED <<aqVars, wk, epVars, faultVars, orderErr, tooMany>>

-----------------------------------------------------------------------------
(***************************************************************************)
(* A worker waits for a request: nxt_unit_read_buf(),                      *)
(* nxt_unit_shared_port_recv() and nxt_app_queue_recv_claim(),             *)
(* src/nxt_unit.c:6941 and :9529, src/nxt_app_queue.h:211.                 *)
(***************************************************************************)

\* The first step of a message that goes to the socket.
SockPc == IF MarkerFirst THEN "me" ELSE "md"

\* The next step of a request for message k.
SendPc(k, qd) ==
    IF Plan[k] = "Q" THEN "qe"
    ELSE IF qd /\ DrainBeforeSocket THEN "drain" ELSE SockPc

\* The worker after nxt_app_queue_recv_claim(): it starts the request, or it
\* drops a cancelled item and reads the ring again.
AfterRecv(rec) ==
    IF rec.claimed
      THEN [rec EXCEPT !.slot = 0, !.msg = 1, !.qd = FALSE,
                       !.pc = SendPc(1, FALSE)]
      ELSE [rec EXCEPT !.slot = 0, !.req = NoReq, !.pc = rec.from]

\* The worker after a message is sent: the next message, or the request is
\* done and the worker reads the ring before it sleeps.
AfterMsg(rec) ==
    IF rec.msg < NMsg
      THEN [rec EXCEPT !.msg = @ + 1, !.pc = SendPc(rec.msg + 1, rec.qd)]
      ELSE [rec EXCEPT !.msg = 0, !.req = NoReq, !.qd = FALSE, !.qpos = 0,
                       !.claimed = FALSE, !.pc = "q1"]

\* nxt_app_nncq_dequeue().  "q1" is the read before poll(), "q2" the read
\* after poll() returned.
W_Dequeue(w) ==
    /\ Live(w) /\ wk[w].pc \in {"q1", "q2"}
    /\ IF aqRing = <<>>
         THEN /\ wk' = [wk EXCEPT ![w].pc =
                           IF wk[w].pc = "q1" THEN "poll" ELSE "recv"]
              /\ UNCHANGED <<aqRing, aqHead>>
         ELSE /\ aqRing' = Tail(aqRing)
              /\ aqHead' = aqHead + 1
              /\ wk' = [wk EXCEPT
                          ![w].slot = Head(aqRing),
                          ![w].req = aqData[Head(aqRing)],
                          ![w].from = wk[w].pc,
                          ![w].pc = IF ClaimBeforeFree THEN "claim"
                                                       ELSE "free"]
    /\ UNCHANGED <<aqFree, aqData, aqTrack, notified, ssock, rq, epVars,
                   faultVars, histVars>>

\* poll() returns for the shared port.  The datagram stays in the socket.
W_Poll(w) ==
    /\ Live(w) /\ wk[w].pc = "poll"
    /\ ssock > 0
    /\ wk' = [wk EXCEPT ![w].pc = "q2"]
    /\ UNCHANGED <<aqVars, rq, epVars, faultVars, histVars>>

\* recvmsg() on the shared port: one worker gets the datagram, the others
\* get EAGAIN and go back to nxt_unit_read_buf().
W_Recv(w) ==
    /\ Live(w) /\ wk[w].pc = "recv"
    /\ IF ssock > 0
         THEN /\ ssock' = ssock - 1
              /\ wk' = [wk EXCEPT ![w].pc = "clr"]
         ELSE /\ wk' = [wk EXCEPT ![w].pc = "q1"]
              /\ UNCHANGED ssock
    /\ UNCHANGED <<aqRing, aqFree, aqData, aqTrack, aqHead, notified, rq,
                   epVars, faultVars, histVars>>

\* nxt_app_queue_notification_received(), then "goto retry".
W_Clr(w) ==
    /\ Live(w) /\ wk[w].pc = "clr"
    /\ notified' = 0
    /\ wk' = [wk EXCEPT ![w].pc = "q2"]
    /\ UNCHANGED <<aqRing, aqFree, aqData, aqTrack, aqHead, ssock, rq,
                   epVars, faultVars, histVars>>

\* The claim: nxt_atomic_cmp_set(&qi->tracking, tracking, 0).
W_Claim(w) ==
    /\ Live(w) /\ wk[w].pc = "claim"
    /\ LET i   == wk[w].slot
           r   == wk[w].req
           won == aqTrack[i] = r
       IN /\ aqTrack' = IF won THEN [aqTrack EXCEPT ![i] = NoReq]
                               ELSE aqTrack
          /\ hist' = IF won THEN [hist EXCEPT ![r].claims = @ + 1]
                            ELSE [hist EXCEPT ![r].drops = @ + 1]
          /\ wk' = [wk EXCEPT ![w].claimed = won,
                              ![w].pc = IF ClaimBeforeFree THEN "free"
                                                           ELSE "depth"]
    /\ UNCHANGED <<aqRing, aqFree, aqData, aqHead, notified, ssock, rq,
                   epVars, faultVars, orderErr, tooMany>>

\* The slot goes back to free_items.
W_Free(w) ==
    /\ Live(w) /\ wk[w].pc = "free"
    /\ aqFree' = Append(aqFree, wk[w].slot)
    /\ wk' = [wk EXCEPT ![w].pc = IF ClaimBeforeFree THEN "depth"
                                                     ELSE "claim"]
    /\ UNCHANGED <<aqRing, aqData, aqTrack, aqHead, notified, ssock, rq,
                   epVars, faultVars, histVars>>

\* nxt_app_queue_depth(q) == 0 ?
W_Depth(w) ==
    /\ Live(w) /\ wk[w].pc = "depth"
    /\ wk' = [wk EXCEPT ![w] = IF aqRing = <<>>
                                 THEN [@ EXCEPT !.pc = "unflag"]
                                 ELSE AfterRecv(@)]
    /\ UNCHANGED <<aqVars, rq, epVars, faultVars, histVars>>

\* Re-arm the one-reader doorbell: nxt_atomic_cmp_set(&q->notified, 1, 0).
W_Unflag(w) ==
    /\ Live(w) /\ wk[w].pc = "unflag"
    /\ notified' = 0
    /\ wk' = [wk EXCEPT ![w] = AfterRecv(@)]
    /\ UNCHANGED <<aqRing, aqFree, aqData, aqTrack, aqHead, ssock, rq,
                   epVars, faultVars, histVars>>

(***************************************************************************)
(* A worker sends the messages of a request to the router:                 *)
(* nxt_unit_req_send() and nxt_unit_port_send_impl(),                      *)
(* src/nxt_unit.c:8946 and :9148.                                          *)
(***************************************************************************)

\* nxt_port_queue_send_pos(): the message goes into the ring.
W_QEnq(w) ==
    /\ Live(w) /\ wk[w].pc = "qe"
    /\ eq' = Append(eq, Data(wk[w].req, wk[w].msg, w, wk[w].gen))
    /\ wk' = [wk EXCEPT ![w].pc = "qi", ![w].qd = TRUE,
                        ![w].qpos = eqHead + Len(eq)]
    /\ UNCHANGED <<aqVars, rq, eqHead, nitems, es, rd, faultVars, histVars>>

\* nxt_atomic_fetch_add(&q->nitems, 1); notify = (old == 0).
W_QInc(w) ==
    /\ Live(w) /\ wk[w].pc = "qi"
    /\ nitems' = nitems + 1
    /\ wk' = [wk EXCEPT ![w] = IF nitems = 0 THEN [@ EXCEPT !.pc = "qn"]
                                             ELSE AfterMsg(@)]
    /\ UNCHANGED <<aqVars, rq, eq, eqHead, es, rd, faultVars, histVars>>

\* sendmsg() of the READ_QUEUE datagram.
W_QNotify(w) ==
    /\ Live(w) /\ wk[w].pc = "qn"
    /\ es' = Append(es, Wake)
    /\ wk' = [wk EXCEPT ![w] = AfterMsg(@)]
    /\ UNCHANGED <<aqVars, rq, eq, eqHead, nitems, rd, faultVars, histVars>>

\* nxt_unit_req_queue_drain(): wait until the head of the ring has passed
\* the last ring message of the request (nxt_port_queue_taken()).
W_Drain(w) ==
    /\ Live(w) /\ wk[w].pc = "drain"
    /\ eqHead > wk[w].qpos
    /\ wk' = [wk EXCEPT ![w].pc = SockPc, ![w].qd = FALSE]
    /\ UNCHANGED <<aqVars, rq, epVars, faultVars, histVars>>

\* The READ_SOCKET marker goes into the ring.
W_MEnq(w) ==
    /\ Live(w) /\ wk[w].pc = "me"
    /\ eq' = Append(eq, Marker)
    /\ wk' = [wk EXCEPT ![w].pc = "mi"]
    /\ UNCHANGED <<aqVars, rq, eqHead, nitems, es, rd, faultVars, histVars>>

\* The fetch_add of the marker.  "notify" is not used: the datagram follows.
W_MInc(w) ==
    /\ Live(w) /\ wk[w].pc = "mi"
    /\ nitems' = nitems + 1
    /\ wk' = [wk EXCEPT ![w] = IF MarkerFirst THEN [@ EXCEPT !.pc = "md"]
                                           ELSE AfterMsg(@)]
    /\ UNCHANGED <<aqVars, rq, eq, eqHead, es, rd, faultVars, histVars>>

\* sendmsg() of the message itself.
W_MSend(w) ==
    /\ Live(w) /\ wk[w].pc = "md"
    /\ es' = Append(es, Data(wk[w].req, wk[w].msg, w, wk[w].gen))
    /\ wk' = [wk EXCEPT ![w] = IF MarkerFirst THEN AfterMsg(@)
                                           ELSE [@ EXCEPT !.pc = "me"]]
    /\ UNCHANGED <<aqVars, rq, eq, eqHead, nitems, rd, faultVars, histVars>>

-----------------------------------------------------------------------------
(***************************************************************************)
(* The router reads its engine port: nxt_port_queue_read_handler(),        *)
(* src/nxt_port_socket.c:2099, and the handlers of a request,              *)
(* nxt_router_response_ready_handler() and                                 *)
(* nxt_router_req_headers_ack_handler(), src/nxt_router.c:6878 and :7250.  *)
(***************************************************************************)

\* The router knows the port of worker w, generation g: the process is the
\* current one and its port is not closed yet.
PortKnown(w, g) == g = wk[w].gen /\ ~(w \in dead /\ w \notin closing)

\* The handler of a message of a request.
Deliver(m) ==
    LET r == m.r IN
    IF rq[r].pc \notin {"wait", "acked"}
      THEN \* No handler for the stream: the message is dropped.
           UNCHANGED <<rq, hist, orderErr>>
    ELSE IF m.n = 1
      THEN \* REQ_HEADERS_ACK.
           IF rq[r].pc # "wait"
             THEN /\ orderErr' = TRUE
                  /\ UNCHANGED <<rq, hist>>
           ELSE IF PortKnown(m.w, m.g)
             THEN /\ rq' = [rq EXCEPT ![r].pc = "acked", ![r].peer = m.w,
                                      ![r].next = 2]
                  /\ UNCHANGED <<hist, orderErr>>
             ELSE \* nxt_port_hash_find() fails: 500.
                  /\ rq' = [rq EXCEPT ![r].pc = "failed"]
                  /\ hist' = [hist EXCEPT ![r].answers = @ + 1]
                  /\ UNCHANGED orderErr
    ELSE IF rq[r].pc = "wait" \/ m.n # rq[r].next
      THEN \* A response message ahead of an earlier message of its request.
           /\ orderErr' = TRUE
           /\ UNCHANGED <<rq, hist>>
    ELSE IF m.n = NMsg
      THEN /\ rq' = [rq EXCEPT ![r].pc = "done"]
           /\ hist' = [hist EXCEPT ![r].answers = @ + 1]
           /\ UNCHANGED orderErr
      ELSE /\ rq' = [rq EXCEPT ![r].next = @ + 1]
           /\ UNCHANGED <<hist, orderErr>>

\* An item of the ring: a marker counts a datagram to read, a message goes
\* to its handler.
TakeItem(m) ==
    IF m.k = "M"
      THEN /\ rd' = [rd EXCEPT !.fromSock = @ + 1, !.pc = "loop"]
           /\ UNCHANGED <<rq, hist, orderErr>>
      ELSE /\ rd' = [rd EXCEPT !.pc = "loop"]
           /\ Deliver(m)

\* The read event.  The handler takes one nitems credit for the whole call,
\* so no sender rings while it runs.
D_Wake ==
    /\ rd.pc = "sleep"
    /\ es # <<>>
    /\ nitems' = nitems + 1
    /\ rd' = [rd EXCEPT !.pc = "loop", !.ready = TRUE]
    /\ UNCHANGED <<aqVars, rq, wk, eq, eqHead, es, faultVars, histVars>>

\* One pass of the loop.  With from_socket 0 it takes an item of the ring.
\* With from_socket above 0 it does not read the ring: it uses the suspended
\* datagram or reads the socket.
D_Loop ==
    /\ rd.pc = "loop"
    /\ IF rd.fromSock = 0
         THEN IF eq # <<>>
                THEN /\ eq' = Tail(eq)
                     /\ eqHead' = eqHead + 1
                     /\ nitems' = nitems - 1
                     /\ TakeItem(Head(eq))
                ELSE /\ rd' = [rd EXCEPT !.pc = IF rd.ready THEN "rsock"
                                                            ELSE "release"]
                     /\ UNCHANGED <<eq, eqHead, nitems, rq, hist, orderErr>>
         ELSE IF rd.susp # NoMsg
                THEN /\ rd' = [rd EXCEPT !.fromSock = @ - 1, !.susp = NoMsg]
                     /\ Deliver(rd.susp)
                     /\ UNCHANGED <<eq, eqHead, nitems>>
                ELSE /\ rd' = [rd EXCEPT !.pc = IF rd.ready THEN "rsock"
                                                            ELSE "release"]
                     /\ UNCHANGED <<eq, eqHead, nitems, rq, hist, orderErr>>
    /\ UNCHANGED <<aqVars, wk, es, faultVars, tooMany>>

\* The handler gives its credit back: nxt_atomic_fetch_add(&q->nitems, -1).
\* A sender that put an item in before this step saw nitems above 0 and did
\* not ring, so with from_socket 0 the handler reads the ring once more.
D_Release ==
    /\ rd.pc = "release"
    /\ nitems' = nitems - 1
    /\ rd' = [rd EXCEPT !.pc = IF rd.fromSock = 0 /\ ReaderRecheck
                                 THEN "recheck" ELSE "sleep"]
    /\ UNCHANGED <<aqVars, rq, wk, eq, eqHead, es, faultVars, histVars>>

\* The second read of the ring.  An item puts the credit back (-1 for the
\* item, +1 for the credit) and the loop goes on.
D_Recheck ==
    /\ rd.pc = "recheck"
    /\ IF eq = <<>>
         THEN /\ rd' = [rd EXCEPT !.pc = "sleep"]
              /\ UNCHANGED <<eq, eqHead, rq, hist, orderErr>>
         ELSE /\ eq' = Tail(eq)
              /\ eqHead' = eqHead + 1
              /\ TakeItem(Head(eq))
    /\ UNCHANGED <<aqVars, wk, nitems, es, faultVars, tooMany>>

\* nxt_socketpair_recv().  A READ_QUEUE datagram is only a wake-up.  A
\* message with no marker counted for it is suspended; there is room for
\* one.
D_RSock ==
    /\ rd.pc = "rsock"
    /\ IF es = <<>>
         THEN /\ rd' = [rd EXCEPT !.pc = "loop", !.ready = FALSE]
              /\ UNCHANGED <<es, rq, hist, orderErr, tooMany>>
         ELSE /\ es' = Tail(es)
              /\ LET d == Head(es) IN
                   IF d.k = "RQ"
                     THEN /\ rd' = [rd EXCEPT !.pc = "loop"]
                          /\ UNCHANGED <<rq, hist, orderErr, tooMany>>
                   ELSE IF rd.fromSock > 0
                     THEN /\ rd' = [rd EXCEPT !.fromSock = @ - 1,
                                              !.pc = "loop"]
                          /\ Deliver(d)
                          /\ UNCHANGED tooMany
                   ELSE IF rd.susp = NoMsg
                     THEN /\ rd' = [rd EXCEPT !.susp = d, !.pc = "loop"]
                          /\ UNCHANGED <<rq, hist, orderErr, tooMany>>
                     ELSE \* "too many suspend messages": the handler
                          \* returns and keeps its credit.
                          /\ tooMany' = TRUE
                          /\ rd' = [rd EXCEPT !.pc = "sleep", !.ready = FALSE]
                          /\ UNCHANGED <<rq, hist, orderErr>>
    /\ UNCHANGED <<aqVars, wk, eq, eqHead, nitems, faultVars>>

-----------------------------------------------------------------------------
(***************************************************************************)
(* Faults and recovery.                                                    *)
(***************************************************************************)

\* SIGKILL.  The record of the worker stays as it was, so the properties
\* can see what it held.
W_Crash(w) ==
    /\ Live(w)
    /\ crashes < MaxCrashes
    /\ wk[w].pc \in CrashAt
    /\ dead' = dead \cup {w}
    /\ closing' = closing \cup {w}
    /\ crashes' = crashes + 1
    /\ UNCHANGED <<aqVars, rq, wk, epVars, sweep, histVars>>

\* nxt_router_app_port_close(), src/nxt_router.c:8755, and the close of the
\* RPC peer.  Requests that the worker acknowledged fail.  If the queue is
\* not empty the router rings again.  If this was the last process, each
\* request with no acknowledgement goes to the requeue handler.
R_PortClose(w) ==
    /\ w \in closing
    /\ closing' = closing \ {w}
    /\ LET victims == {r \in Reqs : rq[r].pc = "acked" /\ rq[r].peer = w}
           last    == dead = Workers /\ closing = {w}
       IN /\ rq' = [r \in Reqs |-> IF r \in victims
                                     THEN [rq[r] EXCEPT !.pc = "failed"]
                                     ELSE rq[r]]
          /\ hist' = [r \in Reqs |-> IF r \in victims
                                       THEN [hist[r] EXCEPT !.answers = @ + 1]
                                       ELSE hist[r]]
          /\ sweep' = IF last
                        THEN sweep \cup {r \in Reqs : rq[r].pc = "wait"}
                        ELSE sweep
    /\ ssock' = IF RearmOnClose /\ aqRing # <<>> /\ ssock < SockCap
                  THEN ssock + 1 ELSE ssock
    /\ UNCHANGED <<aqRing, aqFree, aqData, aqTrack, aqHead, notified, wk,
                   epVars, dead, crashes, orderErr, tooMany>>

\* nxt_router_app_requeue_handler(), src/nxt_router.c:9039, on the engine
\* of the request.  A retraction that wins proves that no worker saw the
\* request, so it is sent again.  One that loses is answered 503.
R_SweepOne(r) ==
    /\ r \in sweep
    /\ rq[r].send \in {"idle", "sent"}
    /\ sweep' = sweep \ {r}
    /\ IF rq[r].pc # "wait"
         THEN UNCHANGED <<aqTrack, rq, hist>>
       ELSE IF rq[r].cancel = "QUEUED" /\ aqTrack[rq[r].cookie] = r
         THEN /\ aqTrack' = [aqTrack EXCEPT ![rq[r].cookie] = NoReq]
              /\ rq' = [rq EXCEPT ![r].cancel = "RETRACTED",
                                  ![r].pc = "requeue"]
              /\ hist' = [hist EXCEPT ![r].retracts = @ + 1]
         ELSE /\ rq' = [rq EXCEPT ![r].cancel = "CLAIMED",
                                  ![r].pc = "failed"]
              /\ hist' = [hist EXCEPT ![r].answers = @ + 1]
              /\ UNCHANGED aqTrack
    /\ UNCHANGED <<aqRing, aqFree, aqData, aqHead, notified, ssock, wk,
                   epVars, dead, closing, crashes, orderErr, tooMany>>

\* The router starts a new process in place of a dead one, after the
\* requeue handlers have run.  It maps the same queue and reads the same
\* socket.
W_Restart(w) ==
    /\ w \in dead /\ w \notin closing
    /\ sweep = {}
    /\ dead' = dead \ {w}
    /\ wk' = [wk EXCEPT ![w] =
                [pc |-> "q1", slot |-> 0, req |-> NoReq, from |-> "q1",
                 claimed |-> FALSE, msg |-> 0, qpos |-> 0, qd |-> FALSE,
                 gen |-> wk[w].gen + 1]]
    /\ UNCHANGED <<aqVars, rq, epVars, closing, sweep, crashes, histVars>>

-----------------------------------------------------------------------------
WorkerStep(w) ==
    \/ W_Dequeue(w) \/ W_Poll(w) \/ W_Recv(w) \/ W_Clr(w)
    \/ W_Claim(w) \/ W_Free(w) \/ W_Depth(w) \/ W_Unflag(w)
    \/ W_QEnq(w) \/ W_QInc(w) \/ W_QNotify(w)
    \/ W_Drain(w) \/ W_MEnq(w) \/ W_MInc(w) \/ W_MSend(w)

ReqStep(r) ==
    \/ R_Alloc(r) \/ R_Full(r) \/ R_Enqueue(r) \/ R_Decide(r) \/ R_Ring(r)
    \/ R_Timeout(r) \/ R_AckExpire(r) \/ R_SweepOne(r)

ReaderStep == D_Wake \/ D_Loop \/ D_Release \/ D_Recheck \/ D_RSock

Recovery == \E w \in Workers : R_PortClose(w) \/ W_Restart(w)

\* Every request has its answer.  This step keeps the deadlock check of TLC
\* for the states where a request waits for ever.
Terminated ==
    /\ \A r \in Reqs : rq[r].pc \in Final
    /\ UNCHANGED vars

Next ==
    \/ \E w \in Workers : WorkerStep(w) \/ W_Crash(w)
    \/ \E r \in Reqs : ReqStep(r)
    \/ ReaderStep
    \/ Recovery
    \/ Terminated

Spec == Init /\ [][Next]_vars

Fairness ==
    /\ \A w \in Workers : WF_vars(WorkerStep(w))
    /\ \A r \in Reqs : WF_vars(ReqStep(r))
    /\ WF_vars(ReaderStep)
    /\ WF_vars(Recovery)

FairSpec == Spec /\ Fairness

Symmetry == Permutations(Workers) \cup Permutations(Reqs)
RequestSymmetry == Permutations(Reqs)

\* Values for the constant Plan.  A .cfg file cannot hold a tuple, so a
\* configuration names one of these: "Plan <- PlanSQ".
PlanSQ   == <<"S", "Q">>            \* acknowledgement, response in the ring
PlanSQS  == <<"S", "Q", "S">>       \* ring, then back to the socket
PlanSQSQ == <<"S", "Q", "S", "Q">>  \* ring, socket, ring

-----------------------------------------------------------------------------
(***************************************************************************)
(* Properties.                                                             *)
(***************************************************************************)

MsgType ==
    [k : {"M", "RQ", "D", "none"}, r : Reqs \cup {NoReq}, n : 0..NMsg,
     w : Workers \cup {NoWorker}, g : 0..MaxCrashes]

TypeOK ==
    /\ aqRing \in Seq(Slots)
    /\ aqFree \in Seq(Slots)
    /\ aqData \in [Slots -> Reqs \cup {NoReq}]
    /\ aqTrack \in [Slots -> Reqs \cup {NoReq}]
    /\ aqHead \in Nat
    /\ notified \in {0, 1}
    /\ ssock \in 0..SockCap
    /\ rq \in [Reqs ->
                 [pc : {"new", "wait", "acked", "requeue"} \cup Final,
                  send : {"idle", "enq", "decide", "ring", "sent"},
                  cookie : 0..NSlots, tpos : Nat,
                  cancel : {"QUEUED", "RETRACTED", "CLAIMED"},
                  peer : Workers \cup {NoWorker}, next : 1..NMsg]]
    /\ wk \in [Workers ->
                 [pc : WorkerPcs, slot : 0..NSlots, req : Reqs \cup {NoReq},
                  from : {"q1", "q2"}, claimed : BOOLEAN, msg : 0..NMsg,
                  qpos : Nat, qd : BOOLEAN, gen : 0..MaxCrashes]]
    /\ eq \in Seq(MsgType)
    /\ eqHead \in Nat
    /\ nitems \in Int
    /\ es \in Seq(MsgType)
    /\ rd \in [pc : {"sleep", "loop", "release", "recheck", "rsock"},
               fromSock : Nat, susp : MsgType, ready : BOOLEAN]
    /\ dead \subseteq Workers
    /\ closing \subseteq dead
    /\ sweep \subseteq Reqs
    /\ crashes \in 0..MaxCrashes
    /\ hist \in [Reqs -> [sends : Nat, claims : Nat, drops : Nat,
                          retracts : Nat, answers : Nat]]
    /\ orderErr \in BOOLEAN
    /\ tooMany \in BOOLEAN

(***************************************************************************)
(* Races.                                                                  *)
(***************************************************************************)

\* The compare-and-swap on the tracking word has one winner for each
\* enqueue.  The application runs a request at most once.  A worker drops an
\* item as cancelled only if the router took the request back.
ExclusiveOwnership ==
    \A r \in Reqs :
        /\ hist[r].claims <= 1
        /\ hist[r].claims + hist[r].retracts <= hist[r].sends
        /\ hist[r].drops <= hist[r].retracts

\* A request that the router took back was never seen by the application.
RetractedNeverRun ==
    \A r \in Reqs : rq[r].pc \in {"timeout", "requeue"} => hist[r].claims = 0

\* The router answers a request once.
AnsweredOnce ==
    \A r \in Reqs :
        /\ hist[r].answers <= 1
        /\ hist[r].answers = 1 <=> rq[r].pc \in Final

\* No slot of the application queue is in two places.
HoldPcs == IF ClaimBeforeFree THEN {"claim", "free"} ELSE {"free"}
Holders == {w \in Workers : wk[w].pc \in HoldPcs}
NoDup(s) == \A a, b \in 1..Len(s) : a # b => s[a] # s[b]

SlotsExclusive ==
    LET inRing  == SeqSet(aqRing)
        inFree  == SeqSet(aqFree)
        byWork  == {wk[w].slot : w \in Holders}
        byRoute == {rq[r].cookie : r \in {q \in Reqs : rq[q].send = "enq"}}
    IN /\ NoDup(aqRing) /\ NoDup(aqFree)
       /\ inRing \cap inFree = {}
       /\ (byWork \cup byRoute) \cap (inRing \cup inFree) = {}
       /\ byWork \cap byRoute = {}
       /\ \A v, w \in Holders : v # w => wk[v].slot # wk[w].slot

\* The router handles the messages of a request in the order they were sent.
OrderOK == ~orderErr

\* The router never holds two datagrams with no marker
\* ("too many suspend messages").
OneSuspended == ~tooMany

(***************************************************************************)
(* Lost wake-ups and lost messages.  Each property describes a state with  *)
(* nothing in flight, and says that nothing is left behind in it.          *)
(***************************************************************************)

\* The application queue.  A request waits in the ring, every live worker
\* sleeps in poll(), and no doorbell and no recovery is on its way.
AppStall ==
    /\ \E k \in 1..Len(aqRing) : aqTrack[aqRing[k]] # NoReq
    /\ ssock = 0
    /\ \A r \in Reqs : rq[r].send \notin {"decide", "ring"}
    /\ closing = {}
    /\ \E w \in Workers : Live(w)
    /\ \A w \in Workers : Live(w) => wk[w].pc = "poll"

NoAppStall == ~AppStall

\* The router believes that the request is still in the queue, but no
\* reader can find it there, no live worker is about to claim it, and
\* nothing is left that would take it back.
PreClaimPcs == IF ClaimBeforeFree THEN {"claim"} ELSE {"free", "claim"}

Stranded(r) ==
    /\ rq[r].pc = "wait"
    /\ aqTrack[rq[r].cookie] = r
    /\ rq[r].cookie \notin SeqSet(aqRing)
    /\ ~\E w \in Workers : /\ Live(w)
                           /\ wk[w].pc \in PreClaimPcs
                           /\ wk[w].slot = rq[r].cookie
    /\ closing = {}
    /\ r \notin sweep
    /\ ~LimitTimeout

NoStrandedRequest == \A r \in Reqs : ~Stranded(r)

\* The engine port.  The reader sleeps, the socket is empty and no live
\* worker is between a ring enqueue and the datagram that follows it.
SendWindow == {"qi", "qn", "mi", "md"}

PortQuiescent ==
    /\ rd.pc = "sleep"
    /\ es = <<>>
    /\ \A w \in Workers : Live(w) => wk[w].pc \notin SendWindow

\* Then the ring is empty: no message waits with nobody to announce it.
NoPortStall == PortQuiescent => eq = <<>>

\* Then every marker had its datagram: the reader is not one datagram behind.
MarkersBalanced == PortQuiescent => (rd.fromSock = 0 /\ rd.susp = NoMsg)

\* Then nitems is 0, so the next sender rings.
NitemsBalanced == PortQuiescent => nitems = 0

(***************************************************************************)
(* Progress, under FairSpec: every request gets its answer.                *)
(***************************************************************************)
Progress == <>(\A r \in Reqs : rq[r].pc \in Final)

\* With no faults and AckTimers FALSE: every request gets its response.
AllDone == <>(\A r \in Reqs : rq[r].pc = "done")

=============================================================================
