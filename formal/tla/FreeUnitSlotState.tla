---------------------------- MODULE FreeUnitSlotState ----------------------------
(***************************************************************************)
(* The request slot states of the 1.38 handoff design, and who frees a    *)
(* slot.                                                                   *)
(*                                                                         *)
(* Design: freeunit#896, docs/design/ipc-request-handoff.md at FreeUnit    *)
(* commit c8d6a3e63 (sections 4.1 to 4.3).  The C code does not have these *)
(* states yet.  This module checks the design text, not C code.            *)
(*                                                                         *)
(* The design in short:                                                    *)
(*   - A slot is an index of the application queue and a 32-bit word.      *)
(*     The index is in free_items, in queue, or in no ring.                *)
(*   - FREE -> QUEUED (router): pop free_items, word := stream, push       *)
(*     queue.                                                              *)
(*   - QUEUED -> DEQUEUED (worker): pop queue.  The index is in no ring.   *)
(*   - DEQUEUED -> CLAIMED (worker): CAS word stream -> pid.               *)
(*   - A failed claim: the router retracted first (word 0).  The worker    *)
(*     frees the slot (4.2, row "QUEUED or DEQUEUED -> CANCELLED").        *)
(*   - 4.2, row "QUEUED or DEQUEUED -> CANCELLED" (router, at a cancel:    *)
(*     client close or request timeout): CAS stream -> 0.  If the index is *)
(*     in no ring, the router frees it.                                    *)
(*   - CLAIMED -> CANCELLED (worker, failed before the ack): RPC_ERROR,    *)
(*     word := 0, push free_items.                                         *)
(*   - CLAIMED -> ACKNOWLEDGED (worker): REQ_HEADERS_ACK, word := 0, push  *)
(*     free_items.                                                         *)
(*   - CLAIMED and the worker died (router, at REMOVE_PID): word = pid:    *)
(*     503, word := 0, push free_items.                                    *)
(*   - 4.3, row DEQUEUED (router, at the acknowledgement deadline): the    *)
(*     word is the stream.  The router scans queue for the index.  Not     *)
(*     there: it retracts (CAS stream -> 0), answers 503 and pushes the    *)
(*     index to free_items.                                                *)
(*                                                                         *)
(* The problem.  Row DEQUEUED says that the retract CAS "wins, nobody else *)
(* can".  That is true only when the worker that popped the index is dead. *)
(* A live worker can be between its dequeue and its claim when the         *)
(* deadline expires (a slow or stopped process; 5 s is the default         *)
(* deadline, NXT_APP_ACK_TIMEOUT).  The router cannot see the difference:  *)
(* in both cases the word is the stream and the index is in no ring.  The *)
(* router frees the slot.  Then the claim of the live worker fails and the *)
(* worker frees the slot too.  The index is twice in free_items, with no   *)
(* worker death.  Two later requests then get the same slot.               *)
(*                                                                         *)
(* The same happens without the deadline.  Row "QUEUED or DEQUEUED ->      *)
(* CANCELLED" in 4.2 also tells the router to free an index that is in no  *)
(* ring.  A client that closes its connection while a live worker is       *)
(* between its dequeue and its claim gives the same two frees.             *)
(*                                                                         *)
(* RouterFreesUnfound = TRUE is the design text, for the deadline and      *)
(* for a cancel.  RouterFreesUnfound = FALSE is the fix that this module   *)
(* checks: the router retracts and answers 503, but it does not free the   *)
(* slot.  The worker whose claim fails frees it, as for a retract of a     *)
(* queued item.  The open question of the fix: when the holder died,       *)
(* nobody frees the slot (a leak of one slot for each such death).         *)
(* NoLeak shows that case (FreeUnitSlotState_fix_kill_leak.cfg).           *)
(*                                                                         *)
(* Abstractions:                                                           *)
(*   - The timer is not modeled as time.  The deadline of a request can    *)
(*     expire at any step while the request waits for its acknowledgement. *)
(*     A worker can stay any number of steps between two of its steps.     *)
(*   - The scan of queue is atomic and exact.  The design allows a stale   *)
(*     snapshot; an exact scan gives the router more knowledge, so a       *)
(*     problem found here is also a problem with a stale scan.             *)
(*   - A deadline that finds the index in queue does nothing (the timer    *)
(*     re-arms).  The deadline of a CLAIMED request (alert, then 503 with  *)
(*     the elimination path of #890) is not modeled: it frees nothing.     *)
(*   - Each ring is a FIFO with no counter wrap (see FreeUnitNNCQ.tla).    *)
(*     free_items is a sequence, so a second push of one index shows as a  *)
(*     duplicate.                                                          *)
(*   - The acknowledgement ends the request.  The response is not in the   *)
(*     model.                                                              *)
(***************************************************************************)
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS
    Slots,               \* slot indices, e.g. {1, 2}
    Requests,            \* stream numbers, e.g. {1, 2, 3}
    Workers,             \* worker ids, e.g. {1, 2}
    PidBase,             \* pid of worker w is PidBase + w (not a stream)
    Kill,                \* TRUE: a worker can die
    Deadlines,           \* TRUE: the acknowledgement deadline can expire
    Cancels,             \* TRUE: a client close or timeout can cancel
    RouterFreesUnfound   \* TRUE: 4.2 and 4.3 free an unfound index

ASSUME /\ Slots # {} /\ Requests # {} /\ Workers # {}
       /\ Slots \subseteq Nat /\ Requests \subseteq Nat \ {0}
       /\ Workers \subseteq Nat
       /\ PidBase \in Nat
       /\ \A w \in Workers : PidBase + w \notin Requests \cup {0}
       /\ Kill \in BOOLEAN /\ RouterFreesUnfound \in BOOLEAN
       /\ Deadlines \in BOOLEAN /\ Cancels \in BOOLEAN

Pid(w) == PidBase + w
None == 0

VARIABLES
    word,       \* word[s]: 0, a stream, or a pid
    queue,      \* the request ring: a sequence of [slot, stream] items
    free,       \* free_items: a sequence of slot indices
    req,        \* req[r]: "new", "parked", "acked", "failed"
    slotOf,     \* slotOf[r]: the slot of request r, or 0
    wst,        \* wst[w]: "idle", "dequeued", "claimed", "dead"
    held        \* held[w]: the item that worker w popped, or NoItem

vars == <<word, queue, free, req, slotOf, wst, held>>

InSeq(x, s) == \E i \in 1..Len(s) : s[i] = x
Queued(x) == \E i \in 1..Len(queue) : queue[i].slot = x
Item == [slot : Slots, stream : Requests]
NoItem == [slot |-> 0, stream |-> 0]
Count(x, s) == Cardinality({i \in 1..Len(s) : s[i] = x})
Remove(s, x) == SelectSeq(s, LAMBDA y : y # x)

TypeOK ==
    /\ word \in [Slots -> {0} \cup Requests \cup {Pid(w) : w \in Workers}]
    /\ queue \in Seq(Item)
    /\ free \in Seq(Slots)
    /\ req \in [Requests -> {"new", "parked", "acked", "failed"}]
    /\ slotOf \in [Requests -> Slots \cup {0}]
    /\ wst \in [Workers -> {"idle", "dequeued", "claimed", "dead"}]
    /\ held \in [Workers -> Item \cup {NoItem}]

Init ==
    /\ word = [s \in Slots |-> 0]
    /\ queue = << >>
    /\ \E f \in [1..Cardinality(Slots) -> Slots] :
           /\ \A s \in Slots : \E i \in DOMAIN f : f[i] = s
           /\ free = f
    /\ req = [r \in Requests |-> "new"]
    /\ slotOf = [r \in Requests |-> 0]
    /\ wst = [w \in Workers |-> "idle"]
    /\ held = [w \in Workers |-> NoItem]

-----------------------------------------------------------------------------
(* Router *)

\* FREE -> QUEUED.
Dispatch(r) ==
    /\ req[r] = "new"
    /\ free # << >>
    /\ LET s == Head(free) IN
         /\ free' = Tail(free)
         /\ word' = [word EXCEPT ![s] = r]
         /\ queue' = Append(queue, [slot |-> s, stream |-> r])
         /\ slotOf' = [slotOf EXCEPT ![r] = s]
    /\ req' = [req EXCEPT ![r] = "parked"]
    /\ UNCHANGED <<wst, held>>

\* 4.3 row DEQUEUED: the acknowledgement deadline of a parked request whose
\* word is still its stream and whose index the scan does not find.
Deadline(r) ==
    /\ Deadlines
    /\ req[r] = "parked"
    /\ LET s == slotOf[r] IN
         /\ word[s] = r                 \* the retract CAS stream -> 0 wins
         /\ ~Queued(s)                  \* the scan does not find it
         /\ word' = [word EXCEPT ![s] = 0]
         /\ free' = IF RouterFreesUnfound THEN Append(free, s) ELSE free
    /\ req' = [req EXCEPT ![r] = "failed"]    \* 503
    /\ UNCHANGED <<queue, slotOf, wst, held>>

\* 4.2 row "QUEUED or DEQUEUED -> CANCELLED": a client close or a request
\* timeout of a parked request whose word is still its stream.  If the
\* index is in queue, a worker pops it later, its claim fails and it frees
\* the slot.  If the index is in no ring, the design frees it here.
Cancel(r) ==
    /\ Cancels
    /\ req[r] = "parked"
    /\ LET s == slotOf[r] IN
         /\ word[s] = r                 \* the retract CAS stream -> 0 wins
         /\ word' = [word EXCEPT ![s] = 0]
         /\ free' = IF RouterFreesUnfound /\ ~Queued(s)
                    THEN Append(free, s) ELSE free
    /\ req' = [req EXCEPT ![r] = "failed"]    \* 503 or nothing
    /\ UNCHANGED <<queue, slotOf, wst, held>>

\* REMOVE_PID: each parked request whose word is the pid of the dead
\* worker gets 503; the router frees the slot.
RemovePid(w) ==
    /\ wst[w] = "dead"
    /\ \E r \in Requests :
         /\ req[r] = "parked"
         /\ slotOf[r] # 0
         /\ word[slotOf[r]] = Pid(w)
         /\ word' = [word EXCEPT ![slotOf[r]] = 0]
         /\ free' = Append(free, slotOf[r])
         /\ req' = [req EXCEPT ![r] = "failed"]
    /\ UNCHANGED <<queue, slotOf, wst, held>>

-----------------------------------------------------------------------------
(* Worker *)

\* QUEUED -> DEQUEUED.
Dequeue(w) ==
    /\ wst[w] = "idle"
    /\ queue # << >>
    /\ held' = [held EXCEPT ![w] = Head(queue)]
    /\ queue' = Tail(queue)
    /\ wst' = [wst EXCEPT ![w] = "dequeued"]
    /\ UNCHANGED <<word, free, req, slotOf>>

\* DEQUEUED -> CLAIMED: CAS word stream -> pid, with the stream of the
\* popped item.
Claim(w) ==
    /\ wst[w] = "dequeued"
    /\ LET s == held[w].slot IN
         IF word[s] = held[w].stream
         THEN /\ word' = [word EXCEPT ![s] = Pid(w)]
              /\ wst' = [wst EXCEPT ![w] = "claimed"]
              /\ UNCHANGED <<free, held>>
         ELSE \* The claim fails: the worker frees the slot (4.2).
              /\ free' = Append(free, s)
              /\ wst' = [wst EXCEPT ![w] = "idle"]
              /\ held' = [held EXCEPT ![w] = NoItem]
              /\ UNCHANGED word
    /\ UNCHANGED <<queue, req, slotOf>>

\* CLAIMED -> ACKNOWLEDGED: REQ_HEADERS_ACK, then word := 0, push free_items.
Ack(w) ==
    /\ wst[w] = "claimed"
    /\ LET s == held[w].slot
           r == held[w].stream
       IN /\ req' = [req EXCEPT ![r] = "acked"]
          /\ word' = [word EXCEPT ![s] = 0]
          /\ free' = Append(free, s)
    /\ wst' = [wst EXCEPT ![w] = "idle"]
    /\ held' = [held EXCEPT ![w] = NoItem]
    /\ UNCHANGED <<queue, slotOf>>

\* CLAIMED -> CANCELLED, failed before the ack: RPC_ERROR, then word := 0,
\* push free_items.
FailBeforeAck(w) ==
    /\ wst[w] = "claimed"
    /\ LET s == held[w].slot
           r == held[w].stream
       IN /\ req' = [req EXCEPT ![r] = "failed"]
          /\ word' = [word EXCEPT ![s] = 0]
          /\ free' = Append(free, s)
    /\ wst' = [wst EXCEPT ![w] = "idle"]
    /\ held' = [held EXCEPT ![w] = NoItem]
    /\ UNCHANGED <<queue, slotOf>>

Die(w) ==
    /\ Kill
    /\ wst[w] # "dead"
    /\ wst' = [wst EXCEPT ![w] = "dead"]
    /\ UNCHANGED <<word, queue, free, req, slotOf, held>>

-----------------------------------------------------------------------------

\* All requests are answered, and no item waits in queue: a cancelled item
\* in queue still goes to a worker, whose failed claim frees its slot.
Finished ==
    /\ \A r \in Requests : req[r] \in {"acked", "failed"}
    /\ \A w \in Workers : wst[w] \in {"idle", "dead"}
    /\ \/ queue = << >>
       \/ \A w \in Workers : wst[w] = "dead"

\* All requests are answered: the run stops here.
Done == Finished /\ UNCHANGED vars

Next ==
    \/ \E r \in Requests : Dispatch(r) \/ Deadline(r) \/ Cancel(r)
    \/ \E w \in Workers :
         \/ Dequeue(w) \/ Claim(w) \/ Ack(w) \/ FailBeforeAck(w)
         \/ Die(w) \/ RemovePid(w)
    \/ Done

Spec == Init /\ [][Next]_vars

-----------------------------------------------------------------------------
(* Invariants *)

\* No index is twice in free_items.
NoDoubleFree == \A s \in Slots : Count(s, free) <= 1

\* A free index is in no other place: not in queue and not held by a live
\* worker that dequeued or claimed it.
FreeIsFree ==
    \A s \in Slots :
        InSeq(s, free) =>
            /\ ~Queued(s)
            /\ \A w \in Workers :
                 wst[w] \in {"dequeued", "claimed"} => held[w].slot # s

\* Two requests that wait for an acknowledgement never share a slot.
OneRequestPerSlot ==
    \A r1, r2 \in Requests :
        (r1 # r2 /\ req[r1] = "parked" /\ req[r2] = "parked")
            => slotOf[r1] # slotOf[r2]

\* At the end every slot is back in free_items.  The fix fails it when a
\* worker dies between its dequeue and its claim (the open question).
NoLeak ==
    Finished => \A s \in Slots : InSeq(s, free)

=============================================================================
