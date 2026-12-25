---------------------------- MODULE FreeUnitNNCQ ----------------------------
(***************************************************************************)
(* The index and cycle arithmetic of FreeUnit's NNCQ rings, at master      *)
(* f4c3d9de91e0657464e5ea6eb2fbcd3986386738:                               *)
(*                                                                         *)
(*   src/nxt_app_nncq.h  NXT_APP_NNCQ_SIZE 131072, 32-bit indices, so      *)
(*                       NXT_APP_NNCQ_CYCLES = 2^32 / 131072 = 32768       *)
(*                       cycles, counted explicitly; the largest cycle     *)
(*                       must fit uint16_t nxt_app_nncq_cycle_t            *)
(*                       (static asserts at :30-34).                       *)
(*   src/nxt_nncq.h      NXT_NNCQ_SIZE 16384, so 2^18 cycles.  A cycle is  *)
(*                       truncated to uint16_t nxt_nncq_cycle_t and wraps  *)
(*                       with that type; this is correct only because      *)
(*                       2^18 is a multiple of 2^16 (static asserts at     *)
(*                       :32-37).                                          *)
(*                                                                         *)
(* The constants scale these down.  IndexLimit is the range of the index   *)
(* (2^32), CycleRange the range of the cycle type (2^16), Cycles the value *)
(* the next-cycle step wraps at.  The ASSUME states the two C conditions.  *)
(*                                                                         *)
(* Enqueue and dequeue are single steps (no concurrent producers).  The    *)
(* enqueue takes the slot only when the slot's entry is one cycle behind   *)
(* the tail (nxt_app_nncq_enqueue_pos(), src/nxt_app_nncq.h:125-162), and  *)
(* the dequeue only when the entry is in the head's cycle.  If the cycle   *)
(* arithmetic broke at the wrap, one of the two would block and TLC would  *)
(* report a deadlock.                                                      *)
(***************************************************************************)
EXTENDS Integers

CONSTANTS
    IndexLimit,     \* range of the index type, scaled (2^32 in C)
    NNCQSize,       \* slot count
    CycleRange,     \* range of the cycle type, scaled (2^16 in C)
    Cycles          \* where NextCycle wraps: NXT_APP_NNCQ_CYCLES for the
                    \*   application queue, CycleRange for the port queue

NumCycles == IndexLimit \div NNCQSize

ASSUME
    /\ NNCQSize \in Nat \ {0}
    /\ IndexLimit % NNCQSize = 0            \* the size divides the range
    /\ NumCycles >= 2
    \* nxt_app_nncq.h: cycles counted explicitly, the largest one fits.
    \* nxt_nncq.h: cycles wrap with the type, so their number is a multiple.
    /\ \/ Cycles = NumCycles /\ NumCycles - 1 < CycleRange
       \/ Cycles = CycleRange /\ NumCycles % CycleRange = 0

VARIABLES
    head,
    tail,
    entryCycles     \* [slot \in 0..NNCQSize-1 |-> the cycle of its entry]

vars == <<head, tail, entryCycles>>

Index(i) == i % NNCQSize
\* i / SIZE, truncated to the cycle type.
Cycle(i) == (i \div NNCQSize) % CycleRange
NextCycle(c) == (c + 1) % Cycles
Depth == (tail - head + IndexLimit) % IndexLimit

\* nxt_app_nncq_init(): head = tail = SIZE, every entry zero (cycle 0).
Init ==
    /\ head = NNCQSize % IndexLimit
    /\ tail = NNCQSize % IndexLimit
    /\ entryCycles = [s \in 0..NNCQSize-1 |-> 0]

Enqueue ==
    /\ Depth < NNCQSize
    /\ LET s == Index(tail)
       IN
          /\ NextCycle(entryCycles[s]) = Cycle(tail)
          /\ entryCycles' = [entryCycles EXCEPT ![s] = Cycle(tail)]
          /\ tail' = (tail + 1) % IndexLimit
          /\ UNCHANGED <<head>>

Dequeue ==
    /\ head /= tail
    /\ entryCycles[Index(head)] = Cycle(head)
    /\ head' = (head + 1) % IndexLimit
    /\ UNCHANGED <<tail, entryCycles>>

Next == Enqueue \/ Dequeue

\* Every stored cycle is a value the next-cycle step can produce.
NoCycleCollision ==
    \A s \in 0..NNCQSize-1:
        entryCycles[s] < Cycles

\* The queued entries are exactly in the cycle of their position.
QueuedInCycle ==
    \A k \in 0..NNCQSize-1:
        k < Depth =>
            entryCycles[Index((head + k) % IndexLimit)]
                = Cycle((head + k) % IndexLimit)

\* The ring keeps going across the index wrap: enqueue or dequeue is
\* always possible (also checked as "no deadlock").
Progress == ENABLED Enqueue \/ ENABLED Dequeue

=============================================================================
