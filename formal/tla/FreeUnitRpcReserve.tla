------------------------ MODULE FreeUnitRpcReserve ------------------------
EXTENDS Naturals, FiniteSets

(* The static messages for an RPC answer that gets no memory, at FreeUnit
   master 360a7580 (freeunit#1240).

   nxt_port_msg_alloc() takes a message from the heap.  When that fails,
   nxt_port_msg_reserve() takes one of NXT_PORT_RESERVED_MSGS static
   messages.  One pool serves every port and thread of a process.  Only an
   RPC_READY or RPC_ERROR with no buffer and no descriptor fits.  Where an
   answer with one of them cannot be sent, the handler sends an RPC_ERROR
   without them (nxt_main_port_socket_handler(), nxt_cert_store_get_handler()
   and others).  nxt_port_msg_chk_insert() gives a static message back at
   once on a closed port, and nxt_port_release_reserved_msgs() gives back the
   queued ones when a port closes.

   Capacity = 2 stands for the 16 messages of the pool.  Two ports and three
   answers are enough to fill it.  Each operation is one atomic step: the
   model says nothing about the order of callbacks, the reference count of a
   port, the handlers already in a work queue (freeunit#1254) or a fork().

   The switches are TRUE for master.
   Reserve:       an answer may use a static message.
   ErrorInstead:  an answer with a buffer or a descriptor is replaced by a
                  bare error when it cannot be queued.
   RefuseClosed:  a closed port does not keep a static message.
   ReturnOnClose: closing a port gives its queued static messages back. *)

CONSTANTS Capacity, Reserve, ErrorInstead, RefuseClosed, ReturnOnClose

Ports == {1, 2}
Replies == 1..3
Owner(r) == IF r <= 2 THEN 1 ELSE 2

VARIABLES
    open,       \* ports that are not closed
    state,      \* "waiting", "queued", "sent", "moot" or "lost"
    bare,       \* the answer has no buffer and no descriptor
    static,     \* answers that hold a static message now
    taken,      \* static messages in use
    needless    \* history: an answer was lost and the pool had room

vars == <<open, state, bare, static, taken, needless>>

Init ==
    /\ open = Ports
    /\ state = [r \in Replies |-> "waiting"]
    /\ bare \in [Replies -> BOOLEAN]
    /\ static = {}
    /\ taken = 0
    /\ needless = FALSE

(* The socket takes the answer, or there is memory to queue it.  On a closed
   port nobody waits for it. *)
Heap(r) ==
    /\ state[r] = "waiting"
    /\ state' = [state EXCEPT ![r] =
                     IF Owner(r) \in open THEN "queued" ELSE "moot"]
    /\ UNCHANGED <<open, bare, static, taken, needless>>

(* No memory for the message. *)
NoMemory(r) ==
    /\ state[r] = "waiting"
    /\ IF bare[r] /\ Reserve /\ taken < Capacity
          THEN IF Owner(r) \notin open /\ RefuseClosed
                  THEN /\ state' = [state EXCEPT ![r] = "moot"]
                       /\ UNCHANGED <<bare, static, taken, needless>>
                  ELSE /\ state' = [state EXCEPT ![r] = "queued"]
                       /\ static' = static \cup {r}
                       /\ taken' = taken + 1
                       /\ UNCHANGED <<bare, needless>>
          ELSE IF ~bare[r] /\ ErrorInstead
                  THEN /\ bare' = [bare EXCEPT ![r] = TRUE]
                       /\ UNCHANGED <<state, static, taken, needless>>
                  ELSE /\ state' = [state EXCEPT ![r] = "lost"]
                       /\ needless' = (needless \/ (Owner(r) \in open
                                                   /\ taken < Capacity))
                       /\ UNCHANGED <<bare, static, taken>>
    /\ UNCHANGED open

(* The message leaves the queue: it is sent, or the send fails and
   nxt_port_error_handler() drops it.  nxt_port_release_send_msg() gives a
   static one back. *)
Leave(r, how) ==
    /\ state[r] = "queued"
    /\ Owner(r) \in open
    /\ state' = [state EXCEPT ![r] = how]
    /\ static' = static \ {r}
    /\ taken' = IF r \in static THEN taken - 1 ELSE taken
    /\ UNCHANGED <<open, bare, needless>>

Close(p) ==
    LET queued == {r \in Replies : Owner(r) = p /\ state[r] = "queued"}
        back   == IF ReturnOnClose THEN queued \cap static ELSE {}
    IN /\ p \in open
       /\ open' = open \ {p}
       /\ state' = [r \in Replies |-> IF r \in queued THEN "moot"
                                                      ELSE state[r]]
       /\ static' = static \ back
       /\ taken' = taken - Cardinality(back)
       /\ UNCHANGED <<bare, needless>>

Done == \A r \in Replies : state[r] \in {"sent", "moot", "lost"}

Next ==
    \/ \E r \in Replies : \/ Heap(r)
                          \/ NoMemory(r)
                          \/ Leave(r, "sent")
                          \/ Leave(r, "moot")
    \/ \E p \in Ports : Close(p)
    \/ Done /\ UNCHANGED vars

Spec == Init /\ [][Next]_vars /\ WF_vars(Next)

TypeOK ==
    /\ open \subseteq Ports
    /\ state \in [Replies -> {"waiting", "queued", "sent", "moot", "lost"}]
    /\ static \subseteq Replies
    /\ taken \in 0..Capacity

(* Every static message in use belongs to a queued answer. *)
SlotsBalance ==
    /\ taken = Cardinality(static)
    /\ \A r \in static : state[r] = "queued"

NoStaticOnClosed == \A r \in static : Owner(r) \in open

(* An answer is lost only when all static messages are in use. *)
NoNeedlessLoss == ~needless

Settled == <>Done
=============================================================================
