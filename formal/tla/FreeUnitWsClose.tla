--------------------------- MODULE FreeUnitWsClose ---------------------------
\* The close and refusal paths of one upgraded WebSocket connection in the
\* router, at FreeUnit master 65c54c875: src/nxt_http_websocket.c,
\* src/nxt_h1proto_websocket.c and the WebSocket branch of
\* nxt_router_response_ready_handler().
\*
\* The wire is the sequence of frames that the router queued for the client,
\* in order.  "f1" and "f2" are the two shared memory messages of one long
\* frame of the application, "d" is a whole data frame, "ca" the CLOSE of
\* the application, "cr" the router's CLOSE with code 1011, "pong" a PONG.
\*
\* Each switch is TRUE for master and FALSE for the system without one rule:
\*   DropAfterClose   no frame of the application is forwarded after a CLOSE
\*   TrackAppClose    the router's CLOSE knows of the application's CLOSE
\*   GuardRest        no CLOSE and no PONG inside a frame of the application
\*   CloseOnNoShm     a frame that gets no shared memory is answered with a
\*                    CLOSE (commit 04cdb98, freeunit#658)
\*   BlockRead        a connection whose request is closed reads nothing
\*                    (commit f7465b9)
\*   RetryLast        WEBSOCKET_LAST is sent again after a full port queue
\*
\* Not in the model: the checks of the frame reader (header, length, UTF-8)
\* and the CLOSE that they send, the read timeout, the keepalive PING, the
\* client's CLOSE beyond the end of reading, several connections, a failed
\* allocation.  Port messages are not lost.

EXTENDS Naturals, Sequences

CONSTANTS
    AppSends,    \* most messages that the application sends
    ClientSends, \* most frames that the client sends
    Fulls,       \* most times that the application port queue becomes full
    DropAfterClose, TrackAppClose, GuardRest, CloseOnNoShm, BlockRead,
    RetryLast

VARIABLES
    wire, appRest, appClosed, routerClosed, appLeft, clientLeft, fulls, full,
    conn,      \* "open", "shut" (request closed, socket not yet), "closed"
    reading,   \* the frame reader is armed
    pending,   \* a data frame that waits for room in the port queue
    pongQ, pongNext,
    shmFail,   \* a CLOSE was due for a frame that got no shared memory
    lateRead,  \* a frame was read after the request closed
    told,      \* the application got WEBSOCKET_LAST
    retry      \* WEBSOCKET_LAST waits for the queue

vars == <<wire, appRest, appClosed, routerClosed, appLeft, clientLeft, fulls,
          full, conn, reading, pending, pongQ, pongNext, shmFail, lateRead,
          told, retry>>

Init ==
    /\ wire = <<>> /\ appRest = FALSE /\ appClosed = FALSE
    /\ routerClosed = FALSE /\ appLeft = AppSends /\ clientLeft = ClientSends
    /\ fulls = Fulls /\ full = FALSE /\ conn = "open" /\ reading = TRUE
    /\ pending = FALSE /\ pongQ = FALSE /\ pongNext = FALSE
    /\ shmFail = FALSE /\ lateRead = FALSE /\ told = FALSE /\ retry = FALSE

\* r->ws_closed
WsClosed == routerClosed \/ (TrackAppClose /\ appClosed)

\* nxt_http_websocket_last()
TellApp ==
    IF full
    THEN /\ retry' = RetryLast /\ told' = told
    ELSE /\ told' = TRUE /\ retry' = FALSE

\* The request closes, the socket closes later (the WebSocket timer of
\* nxt_h1p_shutdown()).
Fail ==
    /\ conn' = "shut"
    /\ reading' = IF BlockRead THEN FALSE ELSE reading
    /\ pending' = FALSE
    /\ TellApp

\* The router takes one message of the application.
ToWire(f) ==
    /\ conn = "open"
    /\ IF DropAfterClose /\ (appClosed \/ routerClosed)
       THEN wire' = wire
       ELSE wire' = Append(wire, f)

AppData ==
    /\ appLeft > 0 /\ ~appRest /\ appLeft' = appLeft - 1
    /\ ToWire("d")
    /\ UNCHANGED <<appRest, appClosed>>

AppFirst ==
    /\ appLeft > 1 /\ ~appRest /\ appLeft' = appLeft - 1
    /\ ToWire("f1")
    /\ appRest' = (Len(wire') > Len(wire))
    /\ UNCHANGED appClosed

AppRest ==
    /\ appRest /\ appLeft > 0 /\ appLeft' = appLeft - 1
    /\ conn = "open" /\ wire' = Append(wire, "f2")
    /\ appRest' = FALSE
    /\ UNCHANGED appClosed

AppClose ==
    /\ appLeft > 0 /\ ~appRest /\ ~appClosed /\ appLeft' = appLeft - 1
    /\ ToWire("ca")
    /\ appClosed' = TRUE
    /\ UNCHANGED appRest

AppSend ==
    /\ (AppData \/ AppFirst \/ AppRest \/ AppClose)
    /\ UNCHANGED <<routerClosed, clientLeft, fulls, full, conn, reading,
                   pending, pongQ, pongNext, shmFail, lateRead, told, retry>>

\* nxt_http_websocket_close(): the frame got no shared memory, or the port
\* refused it.
RouterClose ==
    IF WsClosed \/ (GuardRest /\ appRest)
    THEN /\ Fail /\ UNCHANGED <<wire, routerClosed>>
    ELSE IF CloseOnNoShm
    THEN /\ wire' = Append(wire, "cr") /\ routerClosed' = TRUE
         /\ reading' = FALSE /\ pending' = FALSE
         /\ UNCHANGED <<conn, told, retry>>
    ELSE /\ Fail /\ UNCHANGED <<wire, routerClosed>>

\* nxt_http_websocket_client()
Forward(isClose) ==
    \/ /\ full /\ pending' = TRUE /\ reading' = FALSE
       /\ UNCHANGED <<wire, routerClosed, conn, told, retry, shmFail>>
    \/ /\ ~full /\ pending' = FALSE /\ reading' = ~isClose
       /\ UNCHANGED <<wire, routerClosed, conn, told, retry, shmFail>>
    \/ /\ shmFail' = (~WsClosed /\ ~appRest)
       /\ RouterClose

ReadData ==
    /\ reading /\ ~pending /\ conn # "closed" /\ clientLeft > 0
    /\ clientLeft' = clientLeft - 1
    /\ lateRead' = (lateRead \/ conn = "shut")
    /\ IF conn = "open"
       THEN \E c \in BOOLEAN : Forward(c)
       ELSE UNCHANGED <<wire, routerClosed, conn, told, retry, shmFail,
                        pending, reading>>
    /\ UNCHANGED <<appRest, appClosed, appLeft, fulls, full, pongQ, pongNext>>

\* nxt_h1p_conn_ws_pong()
ReadPing ==
    /\ reading /\ ~pending /\ conn = "open" /\ clientLeft > 0
    /\ clientLeft' = clientLeft - 1
    /\ IF pongQ \/ (GuardRest /\ appRest)
       THEN pongNext' = TRUE /\ UNCHANGED <<wire, pongQ>>
       ELSE pongQ' = TRUE /\ wire' = Append(wire, "pong")
            /\ UNCHANGED pongNext
    /\ UNCHANGED <<appRest, appClosed, routerClosed, appLeft, fulls, full,
                   conn, reading, pending, shmFail, lateRead, told, retry>>

PongSent ==
    /\ pongQ /\ pongQ' = FALSE
    /\ UNCHANGED <<wire, appRest, appClosed, routerClosed, appLeft,
                   clientLeft, fulls, full, conn, reading, pending, pongNext,
                   shmFail, lateRead, told, retry>>

\* nxt_h1p_websocket_pong_next()
PongNext ==
    /\ pongNext /\ ~pongQ /\ ~appRest /\ pongNext' = FALSE
    /\ IF WsClosed \/ conn # "open"
       THEN UNCHANGED <<wire, pongQ>>
       ELSE wire' = Append(wire, "pong") /\ pongQ' = TRUE
    /\ UNCHANGED <<appRest, appClosed, routerClosed, appLeft, clientLeft,
                   fulls, full, conn, reading, pending, shmFail, lateRead,
                   told, retry>>

Retry ==
    /\ pending /\ ~full /\ conn = "open"
    /\ pending' = FALSE /\ reading' = TRUE
    /\ UNCHANGED <<wire, appRest, appClosed, routerClosed, appLeft,
                   clientLeft, fulls, full, conn, pongQ, pongNext, shmFail,
                   lateRead, told, retry>>

\* The router's CLOSE is written: nxt_http_websocket_close_sent().
CloseSent ==
    /\ routerClosed /\ conn = "open" /\ Fail
    /\ UNCHANGED <<wire, appRest, appClosed, routerClosed, appLeft,
                   clientLeft, fulls, full, pongQ, pongNext, shmFail,
                   lateRead>>

SocketClosed ==
    /\ conn = "shut" /\ conn' = "closed"
    /\ UNCHANGED <<wire, appRest, appClosed, routerClosed, appLeft,
                   clientLeft, fulls, full, reading, pending, pongQ, pongNext,
                   shmFail, lateRead, told, retry>>

QueueFull ==
    /\ ~full /\ fulls > 0 /\ full' = TRUE /\ fulls' = fulls - 1
    /\ UNCHANGED <<wire, appRest, appClosed, routerClosed, appLeft,
                   clientLeft, conn, reading, pending, pongQ, pongNext,
                   shmFail, lateRead, told, retry>>

QueueRoom ==
    /\ full /\ full' = FALSE
    /\ UNCHANGED <<wire, appRest, appClosed, routerClosed, appLeft,
                   clientLeft, fulls, conn, reading, pending, pongQ, pongNext,
                   shmFail, lateRead, told, retry>>

LastRetry ==
    /\ retry /\ ~full /\ TellApp
    /\ UNCHANGED <<wire, appRest, appClosed, routerClosed, appLeft,
                   clientLeft, fulls, full, conn, reading, pending, pongQ,
                   pongNext, shmFail, lateRead>>

Next ==
    \/ AppSend \/ ReadData \/ ReadPing \/ PongSent \/ PongNext \/ Retry
    \/ CloseSent \/ SocketClosed \/ QueueFull \/ QueueRoom \/ LastRetry

Spec == Init /\ [][Next]_vars

Close(i) == wire[i] \in {"ca", "cr"}

NoDataAfterClose ==
    \A i, j \in 1..Len(wire) :
        (i < j /\ Close(i)) => wire[j] \notin {"d", "f1"}

OneClose == \A i, j \in 1..Len(wire) : (Close(i) /\ Close(j)) => i = j

NothingInsideFrame ==
    \A i \in 1..Len(wire) :
        (wire[i] = "f1" /\ i < Len(wire)) => wire[i + 1] = "f2"

ShmFailureAnswered ==
    shmFail => \E i \in 1..Len(wire) : Close(i)

NoReadAfterClose == ~lateRead

AppTold == (conn # "open") => (told \/ retry)

=============================================================================
