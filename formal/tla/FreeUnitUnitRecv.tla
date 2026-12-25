-------------------------- MODULE FreeUnitUnitRecv --------------------------
(***************************************************************************)
(* The reader of a libunit context port: nxt_unit_ctx_port_recv()          *)
(* (src/nxt_unit.c:9372).  Line numbers are of FreeUnit master f4c3d9de9   *)
(* (2026-12-23), file src/nxt_unit.c unless a file is named.               *)
(*                                                                         *)
(* The port has two channels.  The ring holds small messages and one-byte  *)
(* READ_SOCKET marks.  The socket holds datagrams.  A sender that has the  *)
(* ring mapped (the router) puts a mark in the ring and then writes the    *)
(* datagram (src/nxt_port_socket.c:459).  The reader adds 1 to from_socket *)
(* for a mark (9415) and then takes one datagram for it (9465).  While     *)
(* from_socket > 0 it does not read the ring.  A datagram that it reads    *)
(* with from_socket = 0 is ahead of its mark: the reader holds it back     *)
(* (port_impl->socket_rbuf, 9507) until the mark comes (9390).             *)
(*                                                                         *)
(* A QUIT with no mark.  The main process and the prototype write a QUIT   *)
(* straight to the socket of a process whose ring they did not map         *)
(* (nxt_runtime_port_send_quit()).  No mark comes for it.  The reader acts *)
(* on such a QUIT at once (9479), but only after the test of from_socket   *)
(* (9465).  So a QUIT that the reader takes while from_socket > 0 uses up  *)
(* the mark of another datagram.  That datagram then comes with            *)
(* from_socket = 0, is held back, and no mark comes for it.                *)
(*                                                                         *)
(* When does it matter.  The reply to GET_MMAP is a datagram with a mark.  *)
(* A process that waits for it cannot end its request.  On master the      *)
(* router exits at once after a stop signal.  With the drain of            *)
(* freeunit#1172, which is open, the router keeps running after SIGQUIT.   *)
(* A process that was starting when the signal came then has a QUIT from   *)
(* the prototype and from the main process in its socket, asks the router  *)
(* for memory, and can wait for the reply for ever.                        *)
(*                                                                         *)
(* Switch QuitFirst.  FALSE is master.  TRUE is a candidate change that is *)
(* in no code: the test at 9465 becomes "from_socket > 0 and the datagram  *)
(* is not a QUIT with no mark".  The model checks the candidate for every  *)
(* order of the steps of the senders and of the reader.                    *)
(*                                                                         *)
(* Each action is one ring operation, one system call or one return of     *)
(* nxt_unit_ctx_port_recv().                                               *)
(*                                                                         *)
(* Abstractions:                                                           *)
(*   - One router thread sends Plan to the port: "Q" is a message in the   *)
(*     ring, "S" is a mark and then a datagram.  Each send succeeds.  The  *)
(*     sender side with its failures is in FreeUnitPortMark.tla.           *)
(*   - BareQuits senders with no ring each write one QUIT to the socket,   *)
(*     at any moment.                                                      *)
(*   - A router never writes a QUIT to the socket of a port with a ring:   *)
(*     a QUIT has no descriptor and fits the ring                          *)
(*     (src/nxt_port_socket.c:410).  So every QUIT in the socket is one    *)
(*     with no mark.                                                       *)
(*   - READ_QUEUE wake-ups are not in the model.  The reader skips them    *)
(*     (9450), and the model reader polls both channels.                   *)
(*   - The reader goes on after a QUIT: a process that stops gracefully    *)
(*     still ends its requests.                                            *)
(*   - No failure of the reader: no failed read, no failed allocation of   *)
(*     the buffer that holds a datagram back.                              *)
(***************************************************************************)
EXTENDS Integers, Sequences, FiniteSets

CONSTANTS
    Plan,           \* the sends of the router thread, "Q" or "S"
    BareQuits,      \* QUIT datagrams from senders with no ring
    QuitFirst       \* FALSE: master.  TRUE: the candidate change

ASSUME /\ Plan \in Seq({"Q", "S"})
       /\ BareQuits \in Nat
       /\ QuitFirst \in BOOLEAN

N    == Len(Plan)
NONE == 0
QUIT == -1          \* the QUIT with no mark, in the socket and in "got"
MARK == -2          \* a READ_SOCKET mark in the ring

VARIABLES
    si,         \* the sends of Plan that are done
    half,       \* TRUE: the mark of send si + 1 is in the ring, its
                \*   datagram is not written yet
    bq,         \* QUIT datagrams that are not written yet
    ring,       \* the ring, oldest first: message numbers and MARK
    sock,       \* the socket, oldest first: message numbers and QUIT
    fs,         \* port_impl->from_socket
    susp,       \* the datagram in port_impl->socket_rbuf, or NONE
    rpc,        \* the reader: "top" (the label retry), "sock" (before
                \*   nxt_unit_port_recv())
    rd,         \* the local "read": this call read the socket
    got,        \* what the reader gave to its caller, oldest first
    tooMany     \* the reader met "too many port socket messages"

vars == <<si, half, bq, ring, sock, fs, susp, rpc, rd, got, tooMany>>

Init ==
    /\ si = 0
    /\ half = FALSE
    /\ bq = BareQuits
    /\ ring = <<>>
    /\ sock = <<>>
    /\ fs = 0
    /\ susp = NONE
    /\ rpc = "top"
    /\ rd = FALSE
    /\ got = <<>>
    /\ tooMany = FALSE

----------------------------------------------------------------------------
\* The router thread: nxt_port_socket_write2().

\* A message that fits the ring (src/nxt_port_socket.c:410).
SendRing ==
    /\ si < N /\ Plan[si + 1] = "Q"
    /\ ring' = Append(ring, si + 1)
    /\ si' = si + 1
    /\ UNCHANGED <<half, bq, sock, fs, susp, rpc, rd, got, tooMany>>

\* The mark of a message for the socket (src/nxt_port_socket.c:459).
SendMark ==
    /\ si < N /\ Plan[si + 1] = "S" /\ ~half
    /\ ring' = Append(ring, MARK)
    /\ half' = TRUE
    /\ UNCHANGED <<si, bq, sock, fs, susp, rpc, rd, got, tooMany>>

\* The datagram of that message.
SendDgram ==
    /\ half
    /\ sock' = Append(sock, si + 1)
    /\ half' = FALSE
    /\ si' = si + 1
    /\ UNCHANGED <<bq, ring, fs, susp, rpc, rd, got, tooMany>>

\* The main process or the prototype: a QUIT with no mark.
SendBareQuit ==
    /\ bq > 0
    /\ sock' = Append(sock, QUIT)
    /\ bq' = bq - 1
    /\ UNCHANGED <<si, half, ring, fs, susp, rpc, rd, got, tooMany>>

----------------------------------------------------------------------------
\* The reader: nxt_unit_ctx_port_recv().

\* The call returns m to its caller (NXT_UNIT_OK).  The next call starts
\* at the top with read = 0.
Return(m) ==
    /\ got' = Append(got, m)
    /\ rpc' = "top"
    /\ rd' = FALSE

\* The label retry (9384).  With from_socket > 0 the reader uses the
\* datagram that it held back, or goes to the socket.  With from_socket = 0
\* it reads the ring: a mark adds 1 and goes back to retry, a message goes
\* to the caller, an empty ring sends the reader to the socket.
ReadTop ==
    /\ rpc = "top"
    /\ ~tooMany
    /\ IF fs > 0
          THEN IF susp # NONE
                  THEN /\ fs' = fs - 1
                       /\ susp' = NONE
                       /\ Return(susp)
                       /\ UNCHANGED ring
                  ELSE /\ rpc' = "sock"
                       /\ UNCHANGED <<fs, susp, ring, rd, got>>
          ELSE IF ring # <<>>
                  THEN /\ ring' = Tail(ring)
                       /\ IF Head(ring) = MARK
                             THEN /\ fs' = fs + 1
                                  /\ UNCHANGED <<susp, rpc, rd, got>>
                             ELSE /\ Return(Head(ring))
                                  /\ UNCHANGED <<fs, susp>>
                  ELSE /\ rpc' = "sock"
                       /\ UNCHANGED <<fs, susp, ring, rd, got>>
    /\ UNCHANGED <<si, half, bq, sock, tooMany>>

\* A QUIT with no mark is not counted against a mark (the candidate).
Counts(m) == fs > 0 /\ (QuitFirst => m # QUIT)

\* After the ring (9432-9512).  A call that read the socket once returns
\* NXT_UNIT_AGAIN (9432).  Else it reads one datagram.  No datagram:
\* NXT_UNIT_AGAIN.  A datagram that counts against a mark goes to the
\* caller (9465).  A QUIT with no mark goes to the caller (9479).  Any other
\* datagram is ahead of its mark: the reader holds it back and goes to
\* retry, or meets "too many port socket messages" when it holds one
\* already (9502).
ReadSock ==
    /\ rpc = "sock"
    /\ IF rd \/ sock = <<>>
          THEN /\ rpc' = "top"
               /\ rd' = FALSE
               /\ UNCHANGED <<sock, fs, susp, got, tooMany>>
          ELSE LET m == Head(sock)
               IN  /\ sock' = Tail(sock)
                   /\ IF Counts(m)
                         THEN /\ fs' = fs - 1
                              /\ Return(m)
                              /\ UNCHANGED <<susp, tooMany>>
                      ELSE IF m = QUIT
                         THEN /\ Return(m)
                              /\ UNCHANGED <<fs, susp, tooMany>>
                      ELSE IF susp # NONE
                         THEN /\ tooMany' = TRUE
                              /\ UNCHANGED <<fs, susp, rpc, rd, got>>
                      ELSE /\ susp' = m
                           /\ rpc' = "top"
                           /\ rd' = TRUE
                           /\ UNCHANGED <<fs, got, tooMany>>
    /\ UNCHANGED <<si, half, bq, ring>>

Next ==
    \/ SendRing \/ SendMark \/ SendDgram \/ SendBareQuit
    \/ ReadTop \/ ReadSock

Spec == Init /\ [][Next]_vars

FairSpec ==
    /\ Spec
    /\ WF_vars(SendRing \/ SendMark \/ SendDgram \/ SendBareQuit)
    /\ WF_vars(ReadTop \/ ReadSock)

----------------------------------------------------------------------------
TypeOK ==
    /\ si \in 0..N
    /\ half \in BOOLEAN
    /\ bq \in 0..BareQuits
    /\ ring \in Seq(1..N \cup {MARK})
    /\ sock \in Seq(1..N \cup {QUIT})
    /\ fs \in 0..N
    /\ susp \in 0..N
    /\ rpc \in {"top", "sock"}
    /\ rd \in BOOLEAN
    /\ got \in Seq(1..N \cup {QUIT})
    /\ tooMany \in BOOLEAN

\* The messages of the router that the caller has, in the order it got
\* them.
RECURSIVE Msgs(_)
Msgs(s) == IF s = <<>> THEN <<>>
           ELSE IF Head(s) = QUIT THEN Msgs(Tail(s))
           ELSE <<Head(s)>> \o Msgs(Tail(s))

\* The caller gets the messages of the router in the order of the sends.
InOrder == \A i \in 1..Len(Msgs(got)) : Msgs(got)[i] = i

\* The senders are done, both channels are empty, and the reader is
\* between two calls.
Idle ==
    /\ si = N /\ ~half /\ bq = 0
    /\ ring = <<>> /\ sock = <<>>
    /\ rpc = "top" /\ ~rd

\* Then the caller has every message, the reader holds no datagram back
\* and waits for no datagram.
NoneHeld == Idle => (Len(Msgs(got)) = N /\ susp = NONE /\ fs = 0)

\* The reader never meets "too many port socket messages".
NeverTooMany == ~tooMany

\* Under fairness the caller gets every message and every QUIT.
AllGot == <>(Len(got) = N + BareQuits)

\* The sends of the configurations.
PlanOne == <<"S">>
PlanMix == <<"S", "Q", "S", "Q">>
============================================================================
