-------------------------- MODULE FreeUnitShmWait ---------------------------
(***************************************************************************)
(* Does every wait of libunit for shared memory end, also when a QUIT came *)
(* or the router is gone?                                                  *)
(*                                                                         *)
(* An application at its "shm" limit waits in nxt_unit_wait_shm_ack() for  *)
(* NXT_PORT_MSG_SHM_ACK.  The router sends it after it frees a chunk, and  *)
(* a router that is gone sends nothing.                                    *)
(*                                                                         *)
(* Pin: master 0480a1f9b, src/nxt_unit.c, src/nxt_port_memory.c.  The wait *)
(* that ends on the hang-up of the router port is freeunit#1294 at         *)
(* 32c0c59b, which is not merged.                                          *)
(*                                                                         *)
(* The QUIT of an application restart and the QUIT of a shutdown are the   *)
(* same message.  After a restart the router still frees chunks and the    *)
(* response must be sent in full.                                          *)
(*                                                                         *)
(* Switches:                                                               *)
(*   Wake   what ends a wait besides SHM_ACK: "none" (master), "quit" (a   *)
(*          QUIT, as freeunit#1294 at c78f6177 did), "hup" (the router is  *)
(*          gone, freeunit#1294 at 32c0c59b)                               *)
(*   Async  TRUE: the module does not block in this function and waits for  *)
(*          shm_ack_handler (Go, Python ASGI)                              *)
(*                                                                         *)
(* Atomic steps: the test for a free chunk, the flag and OOSM are one      *)
(* step (FreeUnitShm checks their order).  SHM_ACK goes to every thread.   *)
(* Left out: idle threads, parked buffers (freeunit issue 1263), lost port *)
(* messages, the exit of the process after its waits.                      *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS
    Threads,    \* threads of the application with a response to send
    Chunks,     \* free chunks at the "shm" limit
    Parts,      \* chunks of one response
    Wake, Async

ASSUME Wake \in {"none", "quit", "hup"}

VARIABLES
    st,         \* "run", "wait", "done", "failed"
    left,       \* chunks that the thread still has to send
    ack,        \* SHM_ACK on the port of the thread
    quit,       \* a QUIT on the port of the thread
    free,       \* free chunks
    flag,       \* hdr->oosm
    router      \* TRUE while the router is there

vars == <<st, left, ack, quit, free, flag, router>>

Init ==
    /\ st = [t \in Threads |-> "run"]
    /\ left = [t \in Threads |-> Parts]
    /\ ack = [t \in Threads |-> FALSE]
    /\ quit = [t \in Threads |-> FALSE]
    /\ free = Chunks
    /\ flag = FALSE
    /\ router = TRUE

Write(t) ==
    /\ st[t] = "run" /\ free > 0
    /\ free' = free - 1
    /\ left' = [left EXCEPT ![t] = @ - 1]
    /\ st' = [st EXCEPT ![t] = IF left[t] = 1 THEN "done" ELSE "run"]
    /\ UNCHANGED <<ack, quit, flag, router>>

Block(t) ==
    /\ st[t] = "run" /\ free = 0
    /\ st' = [st EXCEPT ![t] = "wait"]
    /\ flag' = TRUE
    /\ UNCHANGED <<left, ack, quit, free, router>>

\* The client read a chunk.
Release ==
    /\ router
    /\ free < Chunks
    /\ free' = free + 1
    /\ flag' = FALSE
    /\ ack' = IF flag THEN [t \in Threads |-> TRUE] ELSE ack
    /\ UNCHANGED <<st, left, quit, router>>

TakeAck(t) ==
    /\ st[t] = "wait" /\ ack[t]
    /\ st' = [st EXCEPT ![t] = "run"]
    /\ ack' = [ack EXCEPT ![t] = FALSE]
    /\ UNCHANGED <<left, quit, free, flag, router>>

\* A restart or a shutdown.
Quit ==
    /\ router
    /\ \A t \in Threads : ~quit[t]
    /\ quit' = [t \in Threads |-> TRUE]
    /\ UNCHANGED <<st, left, ack, free, flag, router>>

TakeQuit(t) ==
    /\ Wake = "quit" /\ ~Async
    /\ st[t] = "wait" /\ quit[t]
    /\ st' = [st EXCEPT ![t] = "failed"]
    /\ UNCHANGED <<left, ack, quit, free, flag, router>>

\* A shutdown or a death of the router.
RouterGone ==
    /\ router
    /\ router' = FALSE
    /\ UNCHANGED <<st, left, ack, quit, free, flag>>

\* The messages that the router sent before come first.
HangUp(t) ==
    /\ Wake = "hup" /\ ~Async
    /\ st[t] = "wait" /\ ~router /\ ~ack[t]
    /\ st' = [st EXCEPT ![t] = "failed"]
    /\ UNCHANGED <<left, ack, quit, free, flag, router>>

Next ==
    \/ \E t \in Threads :
           Write(t) \/ Block(t) \/ TakeAck(t) \/ TakeQuit(t) \/ HangUp(t)
    \/ Release \/ Quit \/ RouterGone

\* While the router is there, the client reads.  Nothing forces a QUIT or the
\* end of the router.
Spec ==
    /\ Init /\ [][Next]_vars
    /\ WF_vars(Release)
    /\ \A t \in Threads :
           WF_vars(Write(t)) /\ WF_vars(Block(t)) /\ WF_vars(TakeAck(t))
           /\ WF_vars(TakeQuit(t)) /\ WF_vars(HangUp(t))

WaitEnds == \A t \in Threads : (st[t] = "wait") ~> (st[t] # "wait")

\* No response is cut while the router can still take it.
NotCut == \A t \in Threads : st[t] = "failed" => ~router
=============================================================================
