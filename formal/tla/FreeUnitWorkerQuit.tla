------------------------- MODULE FreeUnitWorkerQuit -------------------------
(* A graceful QUIT while another thread has a request.  The libunit context *)
(* is run by one thread, in nxt_unit_run(), and its requests are ended by   *)
(* others: the wasm-wasi-component module of FreeUnit da1c7ba7, where Tokio *)
(* threads end them (freeunit#1289).                                        *)
(*                                                                          *)
(* C symbols: nxt_unit_quit, nxt_unit_run, nxt_unit_request_done;           *)
(* quit_handler of src/wasm-wasi-component/src/lib.rs.                      *)
(*                                                                          *)
(* Atomic steps: one libunit call is one step.  Not in the model: a fast    *)
(* quit, the shared queue, more than one context, detached requests,        *)
(* WebSocket, the wait for shared memory.                                   *)
EXTENDS FiniteSets

CONSTANTS
    Requests,       \* requests that the context already has
    LaterQuit,      \* TRUE: the router sends a second QUIT (idle_timeout)
    QuitHandler     \* TRUE: the module ends the process in the quit callback

VARIABLES
    active,     \* requests that are not ended
    ready,      \* ctx_impl->ready
    online,     \* ctx_impl->online
    mail,       \* a QUIT waits on the context port
    sent,       \* a set of the QUIT messages sent, by number
    leaving,    \* the main thread is out of the nxt_unit_run() loop
    exited      \* the process has ended

vars == <<active, ready, online, mail, sent, leaving, exited>>

Init ==
    /\ active = Requests
    /\ ready = TRUE
    /\ online = TRUE
    /\ mail = FALSE
    /\ sent = {}
    /\ leaving = FALSE
    /\ exited = FALSE

Send ==
    /\ ~exited /\ ~mail
    /\ \/ sent = {} /\ sent' = {1}
       \/ LaterQuit /\ sent = {1} /\ active = {} /\ sent' = {1, 2}
    /\ mail' = TRUE
    /\ UNCHANGED <<active, ready, online, leaving, exited>>

(* nxt_unit_request_done() on a thread that is not in nxt_unit_run().  If   *)
(* the context is not ready and this was its last active request, the quit  *)
(* completes on this thread: the context goes offline and the quit callback *)
(* runs.  Nothing wakes the main thread.                                    *)
HandlerDone(r) ==
    /\ ~exited /\ r \in active
    /\ active' = active \ {r}
    /\ LET quits == ~ready /\ online /\ active' = {}
       IN /\ online' = (online /\ ~quits)
          /\ exited' = (quits /\ QuitHandler)
    /\ UNCHANGED <<ready, mail, sent, leaving>>

(* The main thread takes a QUIT.  nxt_unit_run() tests "online" only after  *)
(* a message, so this is also the only way out of its loop.                 *)
MainQuit ==
    /\ ~exited /\ ~leaving /\ mail
    /\ mail' = FALSE
    /\ ready' = FALSE
    /\ leaving' = (~online \/ active = {})
    /\ online' = (online /\ active # {})
    /\ UNCHANGED <<active, sent, exited>>

(* exit() after the loop. *)
MainExit ==
    /\ ~exited /\ leaving
    /\ exited' = TRUE
    /\ UNCHANGED <<active, ready, online, mail, sent, leaving>>

Next ==
    \/ Send
    \/ MainQuit
    \/ \E r \in Requests : HandlerDone(r)
    \/ MainExit

(* Every request is ended, every message is read, every QUIT is sent. *)
Spec ==
    /\ Init /\ [][Next]_vars
    /\ WF_vars(Send) /\ WF_vars(MainQuit) /\ WF_vars(MainExit)
    /\ \A r \in Requests : WF_vars(HandlerDone(r))

(* A context that was told to quit ends its process. *)
Quits == (sent # {}) ~> exited
=============================================================================
