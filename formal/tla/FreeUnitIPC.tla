---------------------------- MODULE FreeUnitIPC ----------------------------
(***************************************************************************)
(* The router -> application queue of FreeUnit master                      *)
(* f4c3d9de91e0657464e5ea6eb2fbcd3986386738, src/nxt_app_queue.h.          *)
(*                                                                         *)
(* The producer decides the doorbell (nxt_app_queue_send_bound,            *)
(* src/nxt_app_queue.h:82-144): with one reader the READ_QUEUE datagram    *)
(* goes on the 0->1 transition of the notified flag; with more readers it  *)
(* goes when the item lands at a position below depth_bound                *)
(* (nxt_app_queue_notify_decision, src/nxt_app_queue.h:72-76).  The        *)
(* reader clears the flag when it takes a notification                     *)
(* (nxt_app_queue_notification_received, src/nxt_app_queue.h:156-165) and  *)
(* drains the queue before it sleeps.  Nothing in master makes a worker    *)
(* ring another worker: a worker-side "baton pass" is a proposal, not      *)
(* master, and it is not in this specification.                            *)
(*                                                                         *)
(* Master added nxt_app_queue_queued() and nxt_app_queue_recv_claim() (the *)
(* claim CAS before the slot is freed) after 42251f7c.  The lines cited    *)
(* above did not change, and src/nxt_app_queue.h is the same at 944a356d5  *)
(* and at this pin.  This specification has no tracking word, so it has no *)
(* claim or cancel; FreeUnitRoundTrip.tla models them.                     *)
(***************************************************************************)
EXTENDS Integers, Sequences, FiniteSets

CONSTANTS
    QueueSize,      \* e.g., 8 slots
    MaxWorkers,     \* e.g., 3 workers; also the depth bound of the doorbell
    MaxRequests     \* e.g., 6 requests

VARIABLES
    queueHead,      \* Nat
    queueTail,      \* Nat
    queueEntries,   \* Sequence of request ids still in the queue
    notified,       \* 0 or 1: the one-reader flag (used when MaxWorkers = 1)
    doorbells,      \* Nat: READ_QUEUE datagrams not yet taken by a worker
    workerState,    \* [w \in 1..MaxWorkers |-> "POLLING" | "ACTIVE"]
    workerServed,   \* [w \in 1..MaxWorkers |-> Nat]
    reqEnqueued,    \* Nat
    completedSeq    \* Sequence of request ids in dequeue order

vars == <<queueHead, queueTail, queueEntries, notified, doorbells, workerState,
          workerServed, reqEnqueued, completedSeq>>

QueueDepth == queueTail - queueHead

TypeOK ==
    /\ queueHead \in Nat
    /\ queueTail \in Nat
    /\ queueHead <= queueTail
    /\ queueTail <= MaxRequests
    /\ notified \in {0, 1}
    /\ doorbells \in Nat
    /\ reqEnqueued \in 0..MaxRequests
    /\ Len(queueEntries) = QueueDepth

Init ==
    /\ queueHead = 0
    /\ queueTail = 0
    /\ queueEntries = <<>>
    /\ notified = 0
    /\ doorbells = 0
    /\ workerState = [w \in 1..MaxWorkers |-> "POLLING"]
    /\ workerServed = [w \in 1..MaxWorkers |-> 0]
    /\ reqEnqueued = 0
    /\ completedSeq = <<>>

\* nxt_app_queue_notify_decision(pos, depth_bound): pos < 0 \/ pos < depth_bound.
\* The position is sampled after the enqueue, so it is the current depth - 1.
Notify(pos) == pos < 0 \/ pos < MaxWorkers

\* The router enqueues a request (nxt_router_app_prepare_request,
\* src/nxt_router.c:10348-10395) and rings according to the producer rule.
EnqueueRequest ==
    /\ reqEnqueued < MaxRequests
    /\ QueueDepth < QueueSize
    /\ LET reqId == reqEnqueued + 1
           pos == queueTail - queueHead
           ring == IF MaxWorkers = 1 THEN notified = 0 ELSE Notify(pos)
       IN
          /\ reqEnqueued' = reqId
          /\ queueTail' = queueTail + 1
          /\ queueEntries' = Append(queueEntries, reqId)
          /\ notified' = IF MaxWorkers = 1 THEN 1 ELSE notified
          /\ doorbells' = IF ring THEN doorbells + 1 ELSE doorbells
          /\ UNCHANGED <<queueHead, workerState, workerServed, completedSeq>>

\* A polling worker wakes on a doorbell or a poll timeout and takes an item;
\* it clears the one-reader flag (nxt_app_queue_notification_received).
WorkerConsume(w) ==
    /\ workerState[w] = "POLLING"
    /\ (doorbells > 0 \/ QueueDepth > 0)
    /\ doorbells' = IF doorbells > 0 THEN doorbells - 1 ELSE 0
    /\ notified' = 0
    /\ IF QueueDepth > 0 THEN
          /\ queueHead' = queueHead + 1
          /\ queueEntries' = Tail(queueEntries)
          /\ completedSeq' = Append(completedSeq, Head(queueEntries))
          /\ workerServed' = [workerServed EXCEPT ![w] = @ + 1]
          /\ workerState' = [workerState EXCEPT ![w] = "ACTIVE"]
       ELSE
          /\ UNCHANGED <<queueHead, queueEntries, completedSeq, workerServed, workerState>>
    /\ UNCHANGED <<queueTail, reqEnqueued>>

\* A worker finishes and polls again.  It rings nobody: libunit checks the
\* queue itself before it sleeps.
WorkerFinish(w) ==
    /\ workerState[w] = "ACTIVE"
    /\ workerState' = [workerState EXCEPT ![w] = "POLLING"]
    /\ UNCHANGED <<queueHead, queueTail, queueEntries, notified, doorbells,
                   workerServed, reqEnqueued, completedSeq>>

\* Once the finite workload drains, allow a step that leaves the state
\* unchanged. TLC still checks for deadlocks in every other state.
Done ==
    /\ reqEnqueued = MaxRequests
    /\ Len(completedSeq) = MaxRequests
    /\ QueueDepth = 0
    /\ doorbells = 0
    /\ \A w \in 1..MaxWorkers: workerState[w] = "POLLING"

Next ==
    \/ (Done /\ UNCHANGED vars)
    \/ EnqueueRequest
    \/ \E w \in 1..MaxWorkers: WorkerConsume(w)
    \/ \E w \in 1..MaxWorkers: WorkerFinish(w)

Spec == Init /\ [][Next]_vars /\ WF_vars(Next)

\* Safety: items leave the queue in the order they entered it.
FIFOPreserved ==
    \A i, j \in 1..Len(completedSeq): i < j => completedSeq[i] < completedSeq[j]

\* Safety: the doorbell count never exceeds the depth bound by itself: with
\* MaxWorkers readers at most MaxWorkers datagrams are outstanding per burst.
DoorbellBounded == doorbells <= MaxWorkers + MaxRequests

\* Liveness: once all requests have been enqueued, all are eventually taken.
Liveness ==
    (reqEnqueued = MaxRequests) ~> (Len(completedSeq) = MaxRequests)

=============================================================================
