-------------------------- MODULE FreeUnitShmWait ---------------------------
(***************************************************************************)
(* Does every wait of libunit for shared memory end, also when a QUIT came *)
(* or the router is gone?                                                  *)
(*                                                                         *)
(* An application at its "shm" limit waits in nxt_unit_wait_shm_ack() for  *)
(* NXT_PORT_MSG_SHM_ACK.  The router sends it after it frees a chunk, and  *)
(* a router that is gone sends nothing.                                    *)
(*                                                                         *)
(* Pin: master ee83fa9d, src/nxt_unit.c, src/nxt_port_memory.c and        *)
(* src/wasm-wasi-component/src/lib.rs.  The wait ends on the hang-up of   *)
(* the router port since 8150c1fc (freeunit#1294).  Since ee83fa9d        *)
(* (freeunit#1297) wasm-wasi-component does not block in this function:   *)
(* its main thread reads the port and shm_ack_handler wakes the writers,  *)
(* which also try again after 100 ms (send_data() and send_response()).   *)
(*                                                                         *)
(* The QUIT of an application restart and the QUIT of a SIGTERM shutdown   *)
(* are the same message.  After a restart the router still frees chunks    *)
(* and the response must be sent in full.  The graceful QUIT of SIGQUIT is *)
(* not modeled.                                                            *)
(*                                                                         *)
(* Switches:                                                               *)
(*   Wake    what ends a wait besides SHM_ACK: "none" (before 8150c1fc),   *)
(*           "quit" (a QUIT, as freeunit#1294 at c78f6177 did), "hup"      *)
(*           (the router is gone, master)                                  *)
(*   Async   TRUE: the module does not block in this function and waits    *)
(*           for shm_ack_handler (Go, Python ASGI, wasm-wasi-component)    *)
(*   Retry   TRUE: the writer also tries again after a timer, and a try    *)
(*           that finds no room sends OOSM, which fails when the router is *)
(*           gone (wasm-wasi-component since ee83fa9d)                     *)
(*   Shared  TRUE: another thread reads the same port and can take the ack *)
(*           (wasm-wasi-component before ee83fa9d)                         *)
(*   Lossy   TRUE: an ack can fail to reach the writers                    *)
(*                                                                         *)
(* Atomic steps: the test for a free chunk, the flag and OOSM are one      *)
(* step (FreeUnitShm checks their order).  SHM_ACK goes to every thread.   *)
(* Left out: idle threads, parked buffers (freeunit issue 1263), other     *)
(* lost port messages, the run of chunks that large headers need, the exit *)
(* of the process after its waits, and a limit reached only by chunks that *)
(* the application holds and has not sent: nxt_unit_mmap_get() then sends  *)
(* no OOSM, so a try does not see that the router is gone.                 *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS
    Threads,    \* threads of the application with a response to send
    Chunks,     \* free chunks at the "shm" limit
    Parts,      \* chunks of one response
    Wake, Async, Retry, Shared, Lossy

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

\* No room: send OOSM and wait.  When the router is gone the send fails, and
\* the thread does not wait.
Block(t) ==
    /\ st[t] = "run" /\ free = 0
    /\ st' = [st EXCEPT ![t] = IF router THEN "wait" ELSE "failed"]
    /\ flag' = TRUE
    /\ UNCHANGED <<left, ack, quit, free, router>>

\* The client read a chunk.
Release ==
    /\ router
    /\ free < Chunks
    /\ free' = free + 1
    /\ flag' = FALSE
    /\ \/ ack' = IF flag THEN [t \in Threads |-> TRUE] ELSE ack
       \/ Lossy /\ UNCHANGED ack
    /\ UNCHANGED <<st, left, quit, router>>

TakeAck(t) ==
    /\ st[t] = "wait" /\ ack[t]
    /\ st' = [st EXCEPT ![t] = "run"]
    /\ ack' = [ack EXCEPT ![t] = FALSE]
    /\ UNCHANGED <<left, quit, free, flag, router>>

\* The other reader takes the ack and drops it: it has no handler for it.
Steal(t) ==
    /\ Shared /\ ack[t]
    /\ ack' = [ack EXCEPT ![t] = FALSE]
    /\ UNCHANGED <<st, left, quit, free, flag, router>>

\* The timer of a writer: write if there is room.  If not, set the flag and
\* send OOSM again.
Timer(t) ==
    /\ Retry /\ st[t] = "wait"
    /\ IF free > 0
       THEN /\ st' = [st EXCEPT ![t] = "run"] /\ UNCHANGED flag
       ELSE IF router
       THEN /\ flag' = TRUE /\ UNCHANGED st
       ELSE /\ st' = [st EXCEPT ![t] = "failed"] /\ UNCHANGED flag
    /\ UNCHANGED <<left, ack, quit, free, router>>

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
           \/ Write(t) \/ Block(t) \/ TakeAck(t) \/ TakeQuit(t) \/ HangUp(t)
           \/ Steal(t) \/ Timer(t)
    \/ Release \/ Quit \/ RouterGone

\* While the router is there, the client reads.  Nothing forces a QUIT or the
\* end of the router.
Spec ==
    /\ Init /\ [][Next]_vars
    /\ WF_vars(Release)
    /\ \A t \in Threads :
           WF_vars(Write(t)) /\ WF_vars(Block(t)) /\ WF_vars(TakeAck(t))
           /\ WF_vars(TakeQuit(t)) /\ WF_vars(HangUp(t))
           /\ WF_vars(Timer(t))

WaitEnds == \A t \in Threads : (st[t] = "wait") ~> (st[t] # "wait")

\* No response is cut while the router can still take it.
NotCut == \A t \in Threads : st[t] = "failed" => ~router
=============================================================================
