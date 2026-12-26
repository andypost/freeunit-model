---------------------------- MODULE FreeUnitBody ----------------------------
(***************************************************************************)
(* libunit reads the body of a request that the router sends after the     *)
(* acknowledgement, at FreeUnit master 65c54c875.  Three fixes:           *)
(* 473d54c1 (the body before the next request), 5ced41e7 (the request in  *)
(* the hash before the acknowledgement) and 5c354b01 (the failed          *)
(* allocation of a body part).                                             *)
(*                                                                         *)
(* One request with a big body.  Its headers are in the shared queue of    *)
(* the application.  The router sends the body after the acknowledgement:  *)
(* a READ_SOCKET mark in the queue of the context port, then the message   *)
(* on its socket.                                                          *)
(*                                                                         *)
(* One thread (Threads = 1) runs the loop of nxt_unit_run,                 *)
(* nxt_unit_read_buf; one step is one turn of it.  Two threads             *)
(* (Threads = 2) are a Go application: nxt_unit_run_shared reads the       *)
(* shared queue and nxt_unit_run_ctx reads the context port.               *)
(*                                                                         *)
(* Steps and C functions:                                                  *)
(*   Turn        nxt_unit_read_buf, nxt_unit_port_socket_ready,            *)
(*               nxt_unit_app_queue_recv, nxt_unit_process_req_headers     *)
(*   TakeHeaders, Hash, Ack   nxt_unit_process_req_headers,                *)
(*               nxt_unit_request_hash_add, nxt_unit_send_req_headers_ack  *)
(*   RouterMark, RouterData   nxt_router_req_headers_ack_handler,          *)
(*               nxt_port_socket_send                                      *)
(*   PortRead    nxt_unit_ctx_port_recv, nxt_unit_process_req_body         *)
(*   AppDone     the application ends the request that it holds            *)
(*                                                                         *)
(* Switches.  TRUE is master.                                              *)
(*   CheckSocket  473d54c1: after a mark, the socket is read first         *)
(*   HashFirst    5ced41e7                                                 *)
(*   SafeFail     5c354b01: the request is ended only if the application  *)
(*                does not have it                                         *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS
    Threads,        \* 1 or 2
    Load,           \* BOOLEAN: the shared queue always has another request
    DataHandler,    \* BOOLEAN: the application has a data handler
    MaxFail,        \* failed allocations of a body part
    CheckSocket, HashFirst, SafeFail

VARIABLES
    hdr,        \* "queued", "taken", "done" (acknowledged and hashed)
    hashed, acked,
    mark, fs,   \* mark in the queue, marks read and not used (from_socket)
    dg,         \* the body message is in the socket
    routed,     \* the router sent the mark
    body,       \* "none", "read", "failed", "dropped"
    ended,      \* number of nxt_unit_request_done calls
    appDone, nfail,
    passed      \* a new request was taken while the body waited in the socket

vars == <<hdr, hashed, acked, mark, fs, dg, routed, body, ended, appDone,
          nfail, passed>>

Init ==
    /\ hdr = "queued" /\ hashed = FALSE /\ acked = FALSE
    /\ mark = 0 /\ fs = 0 /\ dg = FALSE /\ routed = FALSE
    /\ body = "none" /\ ended = 0 /\ appDone = FALSE /\ nfail = 0
    /\ passed = FALSE

\* nxt_unit_process_req_body, for the message that was read.
Body ==
    \/ /\ ~hashed
       /\ body' = "dropped"
       /\ UNCHANGED <<ended, nfail>>
    \/ /\ hashed
       /\ body' = "read"
       /\ ended' = IF DataHandler THEN ended ELSE ended + 1
       /\ UNCHANGED nfail
    \/ /\ hashed /\ nfail < MaxFail
       /\ nfail' = nfail + 1
       /\ body' = "failed"
       /\ ended' = IF SafeFail /\ DataHandler THEN ended ELSE ended + 1

-----------------------------------------------------------------------------
(* One thread.                                                             *)

Turn ==
    /\ Threads = 1
    /\ LET takes == mark = 1 /\ fs = 0
           f == IF takes THEN 1 ELSE fs
           m == IF takes THEN 0 ELSE mark
       IN /\ mark' = m
          /\ IF CheckSocket /\ f = 1 /\ dg
             THEN /\ fs' = 0 /\ dg' = FALSE /\ Body
                  /\ UNCHANGED <<hdr, hashed, acked, passed>>
             ELSE \/ \* The next request of the shared queue: this one.
                     /\ hdr = "queued"
                     /\ hdr' = "done" /\ hashed' = TRUE /\ acked' = TRUE
                     /\ fs' = f
                     /\ UNCHANGED <<dg, body, ended, nfail, passed>>
                  \/ \* Another request.
                     /\ Load
                     /\ passed' = (passed \/ (f = 1 /\ dg))
                     /\ fs' = f
                     /\ UNCHANGED <<dg, hdr, hashed, acked, body, ended,
                                    nfail>>
                  \/ \* The shared queue is empty: poll().
                     /\ ~Load /\ hdr # "queued"
                     /\ IF dg
                        THEN fs' = 0 /\ dg' = FALSE /\ Body
                        ELSE fs' = f /\ UNCHANGED <<dg, body, ended, nfail>>
                     /\ UNCHANGED <<hdr, hashed, acked, passed>>
    /\ UNCHANGED <<routed, appDone>>

-----------------------------------------------------------------------------
(* Two threads.                                                            *)

TakeHeaders ==
    /\ Threads = 2 /\ hdr = "queued" /\ hdr' = "taken"
    /\ UNCHANGED <<hashed, acked, mark, fs, dg, routed, body, ended, appDone,
                   nfail, passed>>

Hash ==
    /\ Threads = 2 /\ hdr = "taken" /\ ~hashed
    /\ HashFirst \/ acked
    /\ hashed' = TRUE
    /\ hdr' = IF acked THEN "done" ELSE hdr
    /\ UNCHANGED <<acked, mark, fs, dg, routed, body, ended, appDone, nfail,
                   passed>>

Ack ==
    /\ Threads = 2 /\ hdr = "taken" /\ ~acked
    /\ HashFirst => hashed
    /\ acked' = TRUE
    /\ hdr' = IF hashed THEN "done" ELSE hdr
    /\ UNCHANGED <<hashed, mark, fs, dg, routed, body, ended, appDone, nfail,
                   passed>>

PortRead ==
    /\ Threads = 2
    /\ \/ /\ mark = 1 /\ fs = 0
          /\ mark' = 0 /\ fs' = 1
          /\ UNCHANGED <<dg, body, ended, nfail>>
       \/ /\ fs = 1 /\ dg
          /\ fs' = 0 /\ dg' = FALSE /\ Body
          /\ UNCHANGED mark
    /\ UNCHANGED <<hdr, hashed, acked, routed, appDone, passed>>

-----------------------------------------------------------------------------
RouterMark ==
    /\ acked /\ ~routed
    /\ routed' = TRUE /\ mark' = 1
    /\ UNCHANGED <<hdr, hashed, acked, fs, dg, body, ended, appDone, nfail,
                   passed>>

RouterData ==
    /\ routed /\ ~dg /\ body = "none"
    /\ dg' = TRUE
    /\ UNCHANGED <<hdr, hashed, acked, mark, fs, routed, body, ended, appDone,
                   nfail, passed>>

AppDone ==
    /\ DataHandler /\ ~appDone /\ body \in {"read", "failed"}
    /\ appDone' = TRUE /\ ended' = ended + 1
    /\ UNCHANGED <<hdr, hashed, acked, mark, fs, dg, routed, body, nfail,
                   passed>>

Next ==
    \/ Turn \/ TakeHeaders \/ Hash \/ Ack \/ PortRead
    \/ RouterMark \/ RouterData \/ AppDone
    \/ UNCHANGED vars       \* a finished run is not a deadlock

Spec == Init /\ [][Next]_vars

FairSpec ==
    Spec /\ WF_vars(Turn) /\ WF_vars(TakeHeaders) /\ WF_vars(Hash)
         /\ WF_vars(Ack) /\ WF_vars(PortRead) /\ WF_vars(RouterMark)
         /\ WF_vars(RouterData) /\ WF_vars(AppDone)

-----------------------------------------------------------------------------
BodyBeforeNext == ~passed
BodyNotDropped == body # "dropped"
DoneOnce == ended <= 1
BodyRead == <>(body # "none")
=============================================================================
