--------------------------- MODULE FreeUnitConnWrite ---------------------------
\* One connection write in the router: the loop of nxt_conn_io_write() and
\* the plain sendbuf of a header and a file part, at FreeUnit master
\* e749e9bf (e749e9bfa02fe486ed329350de3a06114d72291a,
\* https://github.com/freeunitorg/freeunit/pull/1095).  Line numbers are in
\* src/nxt_conn_write.c at that commit unless a file is named.  The cited
\* lines are the same at master f4c3d9de9.
\*
\* The mechanism.  nxt_conn_io_write() (17) sets sb.limit to 10 MiB (61) and
\* calls c->io->sendbuf() in a loop.  It subtracts each result from the
\* size_t limit (77).  The loop ends when the chain is sent (82), when the
\* socket is not ready (88), or when the limit is 0 (93).  At 0 it arms the
\* write timer with 0 ms (105), so the event loop runs before the next pass.
\*
\* nxt_conn_io_sendbuf() (183) sends memory parts with writev() and file
\* parts with nxt_conn_io_sendfile() (210), one kind per call.  The memory
\* path stops at the rest of the limit (src/nxt_sendbuf.c:29, 44).  Before
\* the pull request the file path asked sendfile() for the whole rest of the
\* file part.  A result above the rest of the limit wrapped the size_t limit
\* to near SIZE_MAX, and the pass did not stop at 10 MiB.  The pull request
\* bounds the request by the limit (224).  sendfile() then returns at most
\* the rest of the limit; a short result clears sb->ready (235).
\*
\* Model.  Sizes are small: Limit stands for 10 MiB, and the limit is a
\* number modulo SizeMod, as a size_t is modulo 2^64.  The socket takes any
\* number of bytes from 1 to the request, at most MaxAccept per call; the
\* test peer reads all the data, so the socket is ready at the start of each
\* call.  A short writev() leaves the socket ready (nxt_conn_io_writev() at
\* 328 clears sb->ready only on EAGAIN); EAGAIN is the step SocketFull.
\* Bounded is TRUE for master and FALSE for the code before the pull request.
\*
\* Not in the model: the TLS sendbuf (it has no file path), the limit above
\* the nxt_off_t range (nxt_conn_io_write() never sets one; the pull request
\* compares unsigned for direct callers), errors and the write timeout.

EXTENDS Naturals

CONSTANTS
    Limit,      \* the write limit of one pass (10 MiB in C)
    Header,     \* bytes in the memory part
    File,       \* bytes in the file part
    MaxAccept,  \* most bytes the socket takes in one call
    SizeMod,    \* the modulus of the size_t limit
    Bounded     \* TRUE: nxt_conn_io_sendfile() asks for at most the limit

ASSUME
    /\ Limit \in 1..SizeMod - 1
    /\ Header \in Nat /\ File \in Nat /\ Header + File > 0
    /\ MaxAccept \in 1..SizeMod - 1
    /\ Bounded \in BOOLEAN

VARIABLES
    hdr,    \* bytes of the memory part not sent yet
    fil,    \* bytes of the file part not sent yet
    limit,  \* sb.limit, modulo SizeMod
    psent,  \* bytes sent in this pass (sb.sent)
    pass    \* "run", "again" (socket not ready), "yield" (write timer), "done"

vars == <<hdr, fil, limit, psent, pass>>

Min(a, b) == IF a < b THEN a ELSE b

\* The size that one sendbuf call asks for.
Request ==
    IF hdr > 0
    THEN Min(hdr, limit)                       \* src/nxt_sendbuf.c:44
    ELSE IF Bounded THEN Min(fil, limit)       \* 224 at e749e9bf
                    ELSE fil                   \* before the pull request

Init ==
    /\ hdr = Header
    /\ fil = File
    /\ limit = Limit
    /\ psent = 0
    /\ pass = "run"

\* One sendbuf call that sends n bytes, and the rest of one loop iteration.
Send(n) ==
    LET r      == Request
        isMem  == hdr > 0
        hdr2   == IF isMem THEN hdr - n ELSE hdr
        fil2   == IF isMem THEN fil ELSE fil - n
        limit2 == (limit + SizeMod - n) % SizeMod      \* 77, size_t wraps
    IN
    /\ pass = "run"
    /\ n \in 1..Min(r, MaxAccept)
    /\ hdr' = hdr2
    /\ fil' = fil2
    /\ limit' = limit2
    /\ psent' = psent + n
    /\ pass' = CASE hdr2 = 0 /\ fil2 = 0       -> "done"    \* 82
                 [] ~isMem /\ n < r            -> "again"   \* 235, 88
                 [] limit2 = 0                 -> "yield"   \* 93, 105
                 [] OTHER                      -> "run"

\* writev() or sendfile() returns EAGAIN: the pass ends, nothing is sent.
SocketFull ==
    /\ pass = "run"
    /\ psent > 0
    /\ pass' = "again"
    /\ UNCHANGED <<hdr, fil, limit, psent>>

\* The next pass: the write event or the write timer calls
\* nxt_conn_io_write() again with a new limit (61).
NextPass ==
    /\ pass \in {"again", "yield"}
    /\ limit' = Limit
    /\ psent' = 0
    /\ pass' = "run"
    /\ UNCHANGED <<hdr, fil>>

Done ==
    /\ pass = "done"
    /\ UNCHANGED vars

Next ==
    \/ \E n \in 1..MaxAccept : Send(n)
    \/ SocketFull
    \/ NextPass
    \/ Done

Spec == Init /\ [][Next]_vars

FairSpec == Spec /\ WF_vars(\E n \in 1..MaxAccept : Send(n)) /\ WF_vars(NextPass)

-----------------------------------------------------------------------------

TypeOK ==
    /\ hdr \in 0..Header
    /\ fil \in 0..File
    /\ limit \in 0..SizeMod - 1
    /\ psent \in Nat
    /\ pass \in {"run", "again", "yield", "done"}

\* The limit does not wrap: what is left plus what was sent is the limit.
NoWrap == limit + psent = Limit

\* One pass sends at most Limit bytes.
PassBound == psent <= Limit

\* A pass that sent the whole limit and has data left yields to the event
\* loop through the write timer.
YieldAtLimit == (pass = "run" /\ psent > 0) => psent < Limit

\* All data is sent in the end.
EventuallyDone == <>(pass = "done")

=============================================================================
