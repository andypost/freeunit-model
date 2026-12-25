---------------------------- MODULE FreeUnitHTTP ----------------------------
(***************************************************************************)
(* HTTP/1.1 on one accepted connection in the router: keep-alive,        *)
(* pipelining, a draining listener, proxying to a slow client, and      *)
(* upgrade to WebSocket.                                                   *)
(*                                                                         *)
(* C revision: freeunit master 5e2df4d0312a1388e632c452251705fa430f148e   *)
(* (2026-12-24).  Code was read, not run.                                  *)
(*                                                                         *)
(* Draining.  The two-phase listener close marks lev->draining = 1 and   *)
(* waits for lev->count == 1 (src/nxt_router.c:6646-6647, 6862).  An     *)
(* idle keep-alive connection notices: the idle read handlers return     *)
(* early when c->listen->draining (src/nxt_h1proto.c:296, 389, 477).     *)
(* But a pipelined request never passes an idle read: when the previous  *)
(* response ends, nxt_h1p_keepalive() sees c->read != NULL, logs         *)
(* "h1p pipelining" and calls nxt_h1p_conn_request_init() directly       *)
(* (src/nxt_h1proto.c:2862-2877), and that function has no draining      *)
(* check at all before joint->count++ (src/nxt_h1proto.c:609).  So a     *)
(* client that pipelines keeps starting new requests on a draining       *)
(* listener, each one re-taking the joint; the drain finishes only      *)
(* when the client stops pipelining or keep-alive ends.  With an         *)
(* unbounded pipeline the drain does not terminate.  DrainGuard is the   *)
(* fix variant: the same check in the pipelining branch (or in           *)
(* nxt_h1p_conn_request_init), closing instead of starting.              *)
(*                                                                         *)
(* Proxy backpressure.  nxt_http_proxy_send_body() queues the chunk to   *)
(* the client (src/nxt_http_proxy.c:342) and immediately re-arms the     *)
(* upstream read (src/nxt_http_proxy.c:351), without looking at the      *)
(* client write queue.  The buffer completion handler re-arms it again   *)
(* (src/nxt_http_proxy.c:425), but nothing waits for it.  Each chunk is  *)
(* proxy_buffer_size (src/nxt_h1proto.c:3670), so a fast upstream and a  *)
(* slow client grow c->write without bound: memory is the only limit.   *)
(* Backpressure is the fix variant: re-arm the upstream read only from   *)
(* the completion handler (delete the immediate re-arm), which bounds    *)
(* the queue by Bound chunks in flight.                                  *)
(*                                                                         *)
(* Keep-alive and upgrade.  Keep-alive is HTTP/1.1 by default            *)
(* (src/nxt_h1proto.c:694) and ends on error or inconsistency           *)
(* (src/nxt_h1proto.c:2699, 2705-2710).  A 101 sets h1p->websocket = 1   *)
(* and h1p->keepalive = 0 (src/nxt_h1proto.c:1921-1923): no next HTTP    *)
(* request ever starts on that connection, and bytes pipelined with     *)
(* the handshake are frames, not requests (src/nxt_h1proto.c:2073-2088). *)
(* The upgraded connection still holds its listener reference, so a     *)
(* drain waits for the WebSocket to close.                               *)
(*                                                                         *)
(* Abstractions: one connection, MaxReq requests the client may send     *)
(* (pipelined or not), MaxChunks proxy chunks of one response, one       *)
(* upgrade among the requests.  Header parsing, chunked framing, TLS,   *)
(* routing and the application are not modeled; a request is started,   *)
(* optionally proxied chunk by chunk, and answered exactly once.         *)
(* WebSocket frames after the 101 are not modeled, only that HTTP ends.  *)
(***************************************************************************)
EXTENDS Integers, TLC

CONSTANTS
    MaxReq,        \* requests the client sends on this connection
    MaxChunks,     \* proxy chunks in one response body
    Bound,         \* allowed queued chunks under the backpressure fix
    DrainGuard,    \* fix: pipelining branch checks draining
    Backpressure   \* fix: upstream read re-armed only on completion

ASSUME
    /\ MaxReq \in Nat \ {0}
    /\ MaxChunks \in Nat
    /\ Bound \in Nat \ {0}
    /\ {DrainGuard, Backpressure} \subseteq BOOLEAN

VARIABLES
    phase,         \* "idle", "active", "upgraded", "closed"
    sent,          \* requests the client has sent (buffered or started)
    started,       \* requests the router has started
    answered,      \* requests answered (a 101 counts)
    afterDrain,    \* requests started while the listener was draining
    draining,      \* lev->draining
    drainDone,     \* phase 2 ran: lev->count reached 1, FD released
    readChunks,    \* proxy chunks read from the upstream, this response
    buf,           \* chunks queued to the client, not yet written
    upgradeNext    \* the active request is a WebSocket upgrade

vars == <<phase, sent, started, answered, afterDrain, draining,
          drainDone, readChunks, buf, upgradeNext>>

-----------------------------------------------------------------------------
TypeOK ==
    /\ phase \in {"idle", "active", "upgraded", "closed"}
    /\ sent \in 0..MaxReq
    /\ started \in 0..MaxReq
    /\ answered \in 0..MaxReq
    /\ afterDrain \in 0..MaxReq
    /\ draining \in BOOLEAN
    /\ drainDone \in BOOLEAN
    /\ readChunks \in 0..MaxChunks
    /\ buf \in 0..MaxChunks
    /\ upgradeNext \in BOOLEAN

Init ==
    /\ phase = "idle"
    /\ sent = 0
    /\ started = 0
    /\ answered = 0
    /\ afterDrain = 0
    /\ draining = FALSE
    /\ drainDone = FALSE
    /\ readChunks = 0
    /\ buf = 0
    /\ upgradeNext = FALSE

-----------------------------------------------------------------------------
\* The client sends a request.  While one is active this is pipelining:
\* the bytes sit in c->read.  After an upgrade, bytes are frames.
ClientSend ==
    /\ phase \in {"idle", "active"}
    /\ sent < MaxReq
    /\ sent' = sent + 1
    /\ UNCHANGED <<phase, started, answered, afterDrain, draining,
                   drainDone, readChunks, buf, upgradeNext>>

\* Start a request that arrived on an idle connection.  The idle read
\* handler checks draining first (src/nxt_h1proto.c:477): on a draining
\* listener the connection closes and the request is not started.
StartIdle ==
    /\ phase = "idle"
    /\ sent > started
    /\ IF draining
       THEN /\ phase' = "closed"
            /\ UNCHANGED <<started, afterDrain, readChunks, upgradeNext>>
       ELSE /\ phase' = "active"
            /\ started' = started + 1
            /\ readChunks' = 0
            /\ upgradeNext' \in BOOLEAN
            /\ UNCHANGED afterDrain
    /\ UNCHANGED <<sent, answered, draining, drainDone, buf>>

\* The active request is answered.  Keep-alive (src/nxt_h1proto.c:2705):
\* if a pipelined request is buffered, nxt_h1p_keepalive() starts it at
\* once (src/nxt_h1proto.c:2869-2877) -- in C without a draining check,
\* which is the afterDrain counter.  DrainGuard closes instead.
\* An upgrade answers 101, keepalive = 0, and HTTP ends on the conn.
FinishRequest ==
    /\ phase = "active"
    /\ buf = 0
    /\ (upgradeNext \/ readChunks = MaxChunks)
    /\ answered' = answered + 1
    /\ IF upgradeNext
       THEN /\ phase' = "upgraded"
            /\ UNCHANGED <<started, afterDrain, readChunks>>
       ELSE IF sent > started
       THEN IF draining /\ DrainGuard
            THEN /\ phase' = "closed"
                 /\ UNCHANGED <<started, afterDrain, readChunks>>
            ELSE /\ phase' = "active"
                 /\ started' = started + 1
                 /\ readChunks' = 0
                 /\ afterDrain' = afterDrain + (IF draining THEN 1 ELSE 0)
       ELSE /\ phase' = "idle"
            /\ UNCHANGED <<started, afterDrain, readChunks>>
    /\ IF phase' = "active" THEN upgradeNext' \in BOOLEAN
       ELSE upgradeNext' = FALSE
    /\ UNCHANGED <<sent, draining, drainDone, buf>>

\* The client or an error ends the connection; keep-alive is off.
CloseConn ==
    /\ phase \in {"idle", "upgraded"}
    /\ phase' = "closed"
    /\ UNCHANGED <<sent, started, answered, afterDrain, draining,
                   drainDone, readChunks, buf, upgradeNext>>

-----------------------------------------------------------------------------
\* Proxy: read one chunk from the upstream and queue it to the client
\* (src/nxt_http_proxy.c:342, 351).  Without Backpressure the next read
\* is armed at once, however much is queued.  With it, the read waits
\* for completions, so at most Bound chunks are ever queued.
ProxyRead ==
    /\ phase = "active"
    /\ ~upgradeNext
    /\ readChunks < MaxChunks
    /\ (Backpressure => buf < Bound)
    /\ readChunks' = readChunks + 1
    /\ buf' = buf + 1
    /\ UNCHANGED <<phase, sent, started, answered, afterDrain, draining,
                   drainDone, upgradeNext>>

\* The client socket drains one queued chunk (its completion handler).
ClientWrite ==
    /\ buf > 0
    /\ buf' = buf - 1
    /\ UNCHANGED <<phase, sent, started, answered, afterDrain, draining,
                   drainDone, readChunks, upgradeNext>>

-----------------------------------------------------------------------------
\* Reconfiguration: phase 1 marks the listener draining
\* (src/nxt_router.c:6646-6647).  Phase 2 runs when the last accepted
\* connection releases its reference (src/nxt_router.c:6862).
StartDrain ==
    /\ ~draining
    /\ draining' = TRUE
    /\ UNCHANGED <<phase, sent, started, answered, afterDrain,
                   drainDone, readChunks, buf, upgradeNext>>

FinishDrain ==
    /\ draining
    /\ ~drainDone
    /\ phase = "closed"
    /\ drainDone' = TRUE
    /\ UNCHANGED <<phase, sent, started, answered, afterDrain, draining,
                   readChunks, buf, upgradeNext>>

-----------------------------------------------------------------------------
Done ==
    /\ phase = "closed"
    /\ (~draining \/ drainDone)
    /\ buf = 0

Terminated == Done /\ UNCHANGED vars

Next ==
    \/ ClientSend \/ StartIdle \/ FinishRequest \/ CloseConn
    \/ ProxyRead \/ ClientWrite
    \/ StartDrain \/ FinishDrain
    \/ Terminated

Spec == Init /\ [][Next]_vars

\* Fairness: the router and the client socket make progress, the drain
\* is eventually requested and finished.  ClientSend is not fair: the
\* client may stop, which is what lets a drain end in C today.
FairSpec == Spec
    /\ WF_vars(StartIdle \/ FinishRequest \/ ProxyRead \/ ClientWrite
               \/ CloseConn \/ StartDrain \/ FinishDrain)

-----------------------------------------------------------------------------
(***************************************************************************)
(* Properties.                                                             *)
(***************************************************************************)

\* Every started request is answered at most once, and at most one is
\* in flight: answered never passes started.
AnsweredOnce ==
    /\ answered <= started
    /\ started - answered <= 1

\* No request starts on a draining listener.  In C the idle path holds
\* this and the pipelining path does not, so the baseline violates it;
\* DrainGuard restores it.
NoStartAfterDrain == afterDrain = 0

\* The proxy queue to a slow client is bounded.  The baseline violates
\* it as soon as MaxChunks > Bound; Backpressure restores it.
BoundedBuffer == buf <= Bound

\* Under fairness the connection ends and a requested drain completes.
\* With DrainGuard this does not depend on the client stopping its
\* pipeline; without it, it does (ClientSend is not fair above).
Progress == <>Done
DrainTerminates == draining ~> drainDone

=============================================================================
