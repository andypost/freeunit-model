---------------------------- MODULE FreeUnitPortMark ----------------------------
(***************************************************************************)
(* The READ_SOCKET mark of a port with a shared queue.  The sender side    *)
(* is nxt_port_socket_send() in src/nxt_port_socket.c.  The model compares *)
(* master f4c3d9de9 with pull request                                      *)
(* https://github.com/freeunitorg/freeunit/pull/1042, which is open.  A    *)
(* line number of master f4c3d9de9 is written plain.  A line number        *)
(* written "at 1e4b7712b" is of head                                       *)
(* 1e4b7712bdd4ec33996874ffd36000a527ad1beb of the pull request, on the    *)
(* earlier pin 944a356d5.  The head is now d4eec8af0, on a newer base.     *)
(* Its change of src/nxt_port_socket.c is the same but for a comment, and  *)
(* its line numbers are not these.                                         *)
(*                                                                         *)
(* A port with a shared queue has two channels to its reader.              *)
(*   - The ring (nxt_port_queue_t, src/nxt_port_queue.h).  A small message *)
(*     with no descriptor goes into the ring.                              *)
(*   - The socket (a datagram socket pair).  A message with a descriptor,  *)
(*     or one that does not fit the ring, goes to the socket.  A one-byte  *)
(*     READ_SOCKET mark in the ring keeps its place.                       *)
(* The reader is nxt_port_queue_read_handler() in the router (2100; 2258   *)
(* at 1e4b7712b) or nxt_unit_ctx_port_recv() in libunit                    *)
(* (src/nxt_unit.c:9372; 9206 at 1e4b7712b).  When it takes a mark it      *)
(* adds 1 to "from_socket".  While from_socket > 0 it takes nothing from   *)
(* the ring.  It reads one datagram for each mark.                         *)
(*                                                                         *)
(* A message for the socket is sent inline when the socket is writable     *)
(* and port->messages is empty (nxt_port_msg_chk_insert() answers          *)
(* NXT_DECLINED).  Otherwise it goes to the tail of port->messages, and    *)
(* the write handler of the port engine sends it later.  An inline send    *)
(* that meets EAGAIN puts the message at the tail of port->messages        *)
(* (nxt_port_msg_insert_tail()).  port->fd_messages counts the queued      *)
(* messages that hold a descriptor, and NXT_PORT_MAX_FD_MSGS bounds it.    *)
(*                                                                         *)
(* Master publishes the mark first.  After the mark the message can still  *)
(* be refused: at the bound, when the copy cannot be allocated or the      *)
(* descriptors cannot be duplicated, or for the same reasons after EAGAIN. *)
(* The mark then has no datagram, and the reader waits for ever.           *)
(*                                                                         *)
(* The pull request prepares the message first: nxt_port_msg_prepare()     *)
(* takes a place under the bound under write_mutex, then allocates the     *)
(* copy and duplicates the descriptors.  Then it publishes the mark.  The  *)
(* copy carries fd_reserved, so the insert does not test the bound again   *)
(* and does not count the message twice.  Switch PrepareFirst selects it.  *)
(*                                                                         *)
(* Each action is one step that another thread can interleave with: one   *)
(* critical section under write_mutex, one ring operation or one system    *)
(* call.  The comment of each action names the C code.                     *)
(*                                                                         *)
(* Abstractions:                                                           *)
(*   - Plan[t] is the sequence of sends of sender thread t.  "Q" is a      *)
(*     small message with no descriptor (the ring).  "S" is a message      *)
(*     with no descriptor that does not fit the ring.  "F" is a message    *)
(*     with a descriptor.  Callers do not retry a refused send.            *)
(*   - The ring is a linearizable FIFO queue with RingCap places.  The     *)
(*     NNCQ itself is in FreeUnitNNCQ.tla.  A broken queue (NXT_ERROR from *)
(*     nxt_port_queue_send()) is not in the model.                         *)
(*   - The socket is a FIFO of whole datagrams with SockCap places.  No    *)
(*     short write, no fragments, no mmap.                                 *)
(*   - READ_QUEUE wake-ups are not in the model.  The readers do not count *)
(*     them against a mark, and the model reader polls both channels.      *)
(*   - The write event, its re-arm and the paced retry are one Poller step *)
(*     that sets write_ready when the socket has room.  The write handler  *)
(*     runs whenever write_ready is set and port->messages is not empty.   *)
(*   - An allocation failure and a failed F_DUPFD_CLOEXEC are one outcome. *)
(*     The environment injects at most MaxAllocFail of them.               *)
(*   - A send that fails outright is a dead peer: PeerDies.  From then on  *)
(*     every send fails outright, and the reader takes no step.  EBADF and *)
(*     EMSGSIZE on a live peer are not in the model.                       *)
(*   - nxt_port_socket_cancel(), the announce counter, port reference      *)
(*     counts and the quit path are not in the model.                      *)
(*   - The error handler runs as one step under write_mutex.  It goes to   *)
(*     the work queue of the thread that raised it (1530; 1672 at          *)
(*     1e4b7712b).  One that the write handler raised runs on the port     *)
(*     engine before its next write pass (errEng).  One that an inline     *)
(*     sender raised runs on the engine of that sender, at any moment.     *)
(*     Two pending handlers are one step.                                  *)
(*   - A message is a name, not memory.  The model does not check how long *)
(*     the memory of a queued message lives.                               *)
(*                                                                         *)
(* Results (see the .cfg files):                                           *)
(*   - Master: a message refused at the bound after its mark leaves the    *)
(*     mark with no datagram, and the reader waits for ever.               *)
(*   - Pull request: a mark with no datagram is left only after a send     *)
(*     that failed outright, and the error handler has run.  The copy      *)
(*     queued after EAGAIN needs no second bound test: fd_messages stays   *)
(*     equal to the queued descriptor messages plus the reservations, and  *)
(*     stays under the bound.  A second bound test there would refuse the  *)
(*     copy when the count is at the bound, its own place included, and   *)
(*     leave its mark with no datagram.                                    *)
(*   - Known gap in master and in the pull request alike: the order of the *)
(*     messages of one sender (_order.cfg).                                *)
(*                                                                         *)
(* The reader and a datagram ahead of its mark.  A peer that sends         *)
(* datagrams ahead of their marks (kinds "R" and "M"), and a failed        *)
(* allocation of the suspended message (MaxSuspFail), give the reader a    *)
(* datagram whose mark comes later.  The reader holds one such datagram    *)
(* back (the suspended message).  Master changed what the router does      *)
(* with a second one, and with one that it cannot hold back, in            *)
(* freeunit#1122 and in freeunit#1141 (commit f759688f).  Switch ReaderFix *)
(* selects it:                                                             *)
(*   - "base" (ba6ded07, a state of the review of freeunit#1122): the      *)
(*     datagram is dropped, its mark still counts, and the reader waits    *)
(*     on the socket for ever (deadlock, _toomany_base and                 *)
(*     _suspfail_base).                                                    *)
(*   - "neg" (76ae5872): a drop takes 1 from from_socket.  No stall, but   *)
(*     a drop behind a suspended datagram swallows the mark of the         *)
(*     suspended one, and a later ring message overtakes it (MarkOrder,    *)
(*     _toomany_neg).                                                      *)
(*   - "ordered" (b9a6ea0c): a drop behind a suspended datagram counts on  *)
(*     it (dropped_after) and only once it is used.  The order holds, but  *)
(*     the second datagram is lost (NoneLost, _toomany_lost).              *)
(*   - "handle" (f759688f, master f4c3d9de9): the reader drops no second   *)
(*     datagram.  It handles the suspended one at once, as if its mark     *)
(*     came, and holds the new one back.  from_socket counts the older     *)
(*     one, so its late mark only brings the count back to 0.  The order   *)
(*     holds and nothing is lost (_toomany).  A datagram that cannot be    *)
(*     held back is still dropped, with 1 taken from from_socket           *)
(*     (nxt_port_drop_ahead() 2084; _suspfail).                            *)
(* The model has every datagram of kind "R" followed by its mark.  A       *)
(* datagram whose mark never comes is not in the model.  A datagram that   *)
(* the reader refuses for its control data is not in the model either.     *)
(* nxt_unit_ctx_port_recv() did not change: on a second datagram ahead of  *)
(* its mark it answers NXT_UNIT_ERROR (src/nxt_unit.c:9501-9504).          *)
(***************************************************************************)
EXTENDS Integers, Sequences, FiniteSets, TLC

CONSTANTS
    Plan,           \* Plan[t]: the kinds of the sends of thread t
    RingCap,        \* places in the ring
    SockCap,        \* datagrams the socket holds before EAGAIN
    MaxFd,          \* NXT_PORT_MAX_FD_MSGS (128 in src/nxt_port.h:397)
    MaxAllocFail,   \* allocation or dup failures the environment injects
    PeerCanDie,     \* TRUE: the peer can die, and sends then fail outright
    \* Switch.  FALSE is master f4c3d9de9; TRUE is the pull request head.
    PrepareFirst,   \* reserve, allocate and dup before the mark is published
    \* The reader's answer to a datagram that comes before its mark and
    \* that it cannot hold back: "base" drops it and keeps from_socket as it
    \* is (ba6ded07), "neg" takes 1 from it (76ae5872), "ordered" counts a
    \* drop behind a suspended datagram on that datagram (b9a6ea0c),
    \* "handle" handles the suspended datagram at once and holds the new
    \* one back (f759688f, master f4c3d9de9).
    ReaderFix,
    MaxSuspFail     \* failures to allocate the suspended message

ASSUME RingCap \in Nat \ {0} /\ SockCap \in Nat \ {0} /\ MaxFd \in Nat \ {0}
ASSUME MaxAllocFail \in Nat
ASSUME PeerCanDie \in BOOLEAN /\ PrepareFirst \in BOOLEAN
ASSUME ReaderFix \in {"base", "neg", "ordered", "handle"}
ASSUME MaxSuspFail \in Nat

Threads == 1..Len(Plan)
Ids == UNION {{<<t, i>> : i \in 1..Len(Plan[t])} : t \in Threads}
NoMsg == <<0, 0>>
Kind(m) == Plan[m[1]][m[2]]
HasFd(m) == Kind(m) = "F"

VARIABLES
    ring,        \* the shared ring: [k |-> "mark" or "data", id |-> m].
                 \*   The id of a mark is a ghost; the reader does not see it
    sock,        \* the datagrams in the socket, oldest first
    pmsgs,       \* port->messages: [id |-> m, fd |-> it still holds one]
    fdMsgs,      \* port->fd_messages
    resv,        \* prepared copies with fd_reserved = 1 (pull request)
    wready,      \* port->socket.write_ready
    sp,          \* sender t: [pc, i]; i is the index of its current send
    wh,          \* the write handler on the port engine: [pc, id]
    rd,          \* the reader: [pc, fs (from_socket), susp (suspended),
                 \*   da (dropped_after of the suspended one), sf (failed
                 \*   allocations of the suspended message)]
    errPending,  \* nxt_port_error_handler() is queued and has not run
    errEng,      \* one of them is queued on the port engine itself
    errRan,      \* nxt_port_error_handler() ran at least once
    dead,        \* the peer is gone
    allocFails,  \* allocation failures injected so far
    \* Ghosts.
    accepted,    \* sends that the port took (the caller got NXT_OK)
    refused,     \* sends that the caller got back (NXT_ERROR or NXT_AGAIN)
    delivered,   \* the messages the reader processed, in order
    dropped,     \* accepted messages that the error handler dropped
    lost,        \* datagrams the reader dropped
    tooMany      \* the reader met a second datagram with no mark

portV == <<pmsgs, fdMsgs, resv, wready>>
vars == <<ring, sock, pmsgs, fdMsgs, resv, wready, sp, wh, rd, errPending,
          errEng, errRan, dead, allocFails, accepted, refused, delivered, dropped,
          lost, tooMany>>

Cur(t) == <<t, sp[t].i>>
Range(s) == {s[k] : k \in DOMAIN s}
QIds == {pmsgs[k].id : k \in DOMAIN pmsgs}
FdQueued == Cardinality({k \in DOMAIN pmsgs : pmsgs[k].fd})
RemoveId(s, m) == SelectSeq(s, LAMBDA e : e.id # m)
Goto(t, pc) == sp' = [sp EXCEPT ![t].pc = pc]
Finish(t) == sp' = [sp EXCEPT ![t].pc = "next"]

Init ==
    /\ ring = <<>>
    /\ sock = <<>>
    /\ pmsgs = <<>>
    /\ fdMsgs = 0
    /\ resv = {}
    /\ wready = TRUE
    /\ sp = [t \in Threads |-> [pc |-> "next", i |-> 0]]
    /\ wh = [pc |-> "idle", id |-> NoMsg]
    /\ rd = [pc |-> "ring", fs |-> 0, susp |-> NoMsg, da |-> 0, sf |-> 0]
    /\ errPending = FALSE
    /\ errEng = FALSE
    /\ errRan = FALSE
    /\ dead = FALSE
    /\ allocFails = 0
    /\ accepted = {}
    /\ refused = {}
    /\ delivered = <<>>
    /\ dropped = {}
    /\ lost = {}
    /\ tooMany = FALSE

(***************************************************************************)
(* Sender threads.                                                         *)
(***************************************************************************)

\* A small message goes into the ring: nxt_port_queue_send() at 419 (409 at
\* 1e4b7712b).  A full ring answers NXT_AGAIN to the caller.
SendQ(t) ==
    /\ sp[t].pc = "next"
    /\ sp[t].i < Len(Plan[t])
    /\ LET m == <<t, sp[t].i + 1>> IN
       /\ Kind(m) = "Q"
       /\ IF Len(ring) < RingCap
            THEN /\ ring' = Append(ring, [k |-> "data", id |-> m])
                 /\ accepted' = accepted \cup {m}
                 /\ refused' = refused
            ELSE /\ ring' = ring
                 /\ accepted' = accepted
                 /\ refused' = refused \cup {m}
    /\ sp' = [sp EXCEPT ![t] = [pc |-> "next", i |-> sp[t].i + 1]]
    /\ UNCHANGED <<sock, portV, wh, rd, errPending, errEng, errRan, dead, allocFails,
                   delivered, dropped, lost, tooMany>>

\* A message for the socket starts.  Master goes to the mark at once (459).
\* The pull request calls nxt_port_msg_prepare() first (468 at 1e4b7712b).
\* For a message with a descriptor, that takes a place under the bound
\* under write_mutex (257-281 at 1e4b7712b), or refuses the message.
StartSock(t) ==
    /\ sp[t].pc = "next"
    /\ sp[t].i < Len(Plan[t])
    /\ LET m == <<t, sp[t].i + 1>> IN
       /\ Kind(m) \in {"S", "F"}
       /\ IF ~PrepareFirst
            THEN /\ sp' = [sp EXCEPT ![t] = [pc |-> "mark", i |-> sp[t].i + 1]]
                 /\ UNCHANGED <<fdMsgs, resv, refused>>
          ELSE IF ~HasFd(m)
            THEN /\ sp' = [sp EXCEPT ![t] = [pc |-> "prep", i |-> sp[t].i + 1]]
                 /\ UNCHANGED <<fdMsgs, resv, refused>>
          ELSE IF fdMsgs < MaxFd
            THEN /\ fdMsgs' = fdMsgs + 1
                 /\ resv' = resv \cup {m}
                 /\ sp' = [sp EXCEPT ![t] = [pc |-> "prep", i |-> sp[t].i + 1]]
                 /\ refused' = refused
            ELSE /\ refused' = refused \cup {m}
                 /\ sp' = [sp EXCEPT ![t] = [pc |-> "next", i |-> sp[t].i + 1]]
                 /\ UNCHANGED <<fdMsgs, resv>>
    /\ UNCHANGED <<ring, sock, pmsgs, wready, wh, rd, errPending, errEng, errRan, dead,
                   allocFails, accepted, delivered, dropped, lost, tooMany>>

\* Pull request: nxt_port_msg_alloc() and the dups, outside the lock
\* (283 at 1e4b7712b).  On failure the place is given back under
\* write_mutex (285-295 at 1e4b7712b) and the caller gets NXT_ERROR.
Prep(t) ==
    /\ sp[t].pc = "prep"
    /\ LET m == Cur(t) IN
       \/ /\ Goto(t, "mark")
          /\ UNCHANGED <<fdMsgs, resv, allocFails, refused>>
       \/ /\ allocFails < MaxAllocFail
          /\ allocFails' = allocFails + 1
          /\ fdMsgs' = IF m \in resv THEN fdMsgs - 1 ELSE fdMsgs
          /\ resv' = resv \ {m}
          /\ refused' = refused \cup {m}
          /\ Finish(t)
    /\ UNCHANGED <<ring, sock, pmsgs, wready, wh, rd, errPending, errEng, errRan, dead,
                   accepted, delivered, dropped, lost, tooMany>>

\* The READ_SOCKET mark: nxt_port_queue_send() at 461 (475 at 1e4b7712b).
\* A full ring answers NXT_AGAIN.  Master returns (471).  The pull request
\* releases the prepared copy and its place first (481-490 at 1e4b7712b).
Mark(t) ==
    /\ sp[t].pc = "mark"
    /\ LET m == Cur(t) IN
       IF Len(ring) < RingCap
         THEN /\ ring' = Append(ring, [k |-> "mark", id |-> m])
              /\ Goto(t, "chk")
              /\ UNCHANGED <<fdMsgs, resv, refused>>
         ELSE /\ fdMsgs' = IF m \in resv THEN fdMsgs - 1 ELSE fdMsgs
              /\ resv' = resv \ {m}
              /\ refused' = refused \cup {m}
              /\ Finish(t)
              /\ ring' = ring
    /\ UNCHANGED <<sock, pmsgs, wready, wh, rd, errPending, errEng, errRan, dead,
                   allocFails, accepted, delivered, dropped, lost, tooMany>>

\* nxt_port_msg_chk_insert(), one write_mutex section (601; 634 at
\* 1e4b7712b).  Inline when the socket is writable and port->messages is
\* empty.  Otherwise master tests the bound (622) and allocates (639), and
\* can refuse with its mark already in the ring.  The pull request queues
\* the prepared copy as it is: no bound test, no allocation, no second
\* count (654, 674, nxt_port_msg_fd_count_locked() 1891 at 1e4b7712b).
Chk(t) ==
    /\ sp[t].pc = "chk"
    /\ LET m == Cur(t)
           over == HasFd(m) /\ fdMsgs >= MaxFd
       IN
       IF wready /\ pmsgs = <<>>
         THEN /\ Goto(t, "inline")
              /\ UNCHANGED <<pmsgs, fdMsgs, resv, allocFails, accepted, refused>>
       ELSE IF PrepareFirst
         THEN /\ pmsgs' = Append(pmsgs, [id |-> m, fd |-> HasFd(m)])
              /\ resv' = resv \ {m}
              /\ accepted' = accepted \cup {m}
              /\ Finish(t)
              /\ UNCHANGED <<fdMsgs, allocFails, refused>>
       ELSE \/ /\ over
               /\ refused' = refused \cup {m}
               /\ Finish(t)
               /\ UNCHANGED <<pmsgs, fdMsgs, resv, allocFails, accepted>>
            \/ /\ ~over
               /\ allocFails < MaxAllocFail
               /\ allocFails' = allocFails + 1
               /\ refused' = refused \cup {m}
               /\ Finish(t)
               /\ UNCHANGED <<pmsgs, fdMsgs, resv, accepted>>
            \/ /\ ~over
               /\ pmsgs' = Append(pmsgs, [id |-> m, fd |-> HasFd(m)])
               /\ fdMsgs' = IF HasFd(m) THEN fdMsgs + 1 ELSE fdMsgs
               /\ accepted' = accepted \cup {m}
               /\ Finish(t)
               /\ UNCHANGED <<resv, allocFails, refused>>
    /\ UNCHANGED <<ring, sock, wready, wh, rd, errPending, errEng, errRan, dead,
                   delivered, dropped, lost, tooMany>>

\* The inline sendmsg(): nxt_port_write_msgs() with data != NULL, the call
\* at 486 (514 at 1e4b7712b), the send at 1267 (1396 at 1e4b7712b).
\*   - Fails outright (1407; 1549 at 1e4b7712b): the error handler is queued
\*     and the caller gets NXT_ERROR.  The pull request then releases the
\*     prepared copy (517 at 1e4b7712b): step ErrU.
\*   - Sent: master is done.  The pull request still holds the place of the
\*     copy until nxt_port_msg_fd_uncount() (1434 at 1e4b7712b): step SentU.
\*   - EAGAIN: nxt_socketpair_send() clears write_ready, then step Again.
Inline(t) ==
    /\ sp[t].pc = "inline"
    /\ LET m == Cur(t) IN
       IF dead
         THEN /\ errPending' = TRUE
              /\ IF PrepareFirst
                   THEN /\ Goto(t, "errU")
                        /\ refused' = refused
                   ELSE /\ Finish(t)
                        /\ refused' = refused \cup {m}
              /\ UNCHANGED <<sock, wready, accepted>>
       ELSE IF Len(sock) < SockCap
         THEN /\ sock' = Append(sock, m)
              /\ accepted' = accepted \cup {m}
              /\ IF PrepareFirst THEN Goto(t, "sentU") ELSE Finish(t)
              /\ UNCHANGED <<wready, errPending, refused>>
       ELSE /\ wready' = FALSE
            /\ Goto(t, "again")
            /\ UNCHANGED <<sock, errPending, accepted, refused>>
    /\ UNCHANGED <<errEng, ring, pmsgs, fdMsgs, resv, wh, rd, errRan, dead, allocFails,
                   delivered, dropped, lost, tooMany>>

\* After EAGAIN: nxt_port_msg_insert_tail() (call 1443, function 1856; 1585
\* and 2029 at 1e4b7712b), one write_mutex section.  Master tests the bound
\* again (1864) and allocates (1881), and a refusal returns NXT_ERROR with
\* the mark in the ring.  The pull request skips the bound test for a copy
\* with fd_reserved (2037 at 1e4b7712b) and does not allocate (2055).
Again(t) ==
    /\ sp[t].pc = "again"
    /\ LET m == Cur(t)
           over == HasFd(m) /\ fdMsgs >= MaxFd
       IN
       IF PrepareFirst
         THEN /\ pmsgs' = Append(pmsgs, [id |-> m, fd |-> HasFd(m)])
              /\ resv' = resv \ {m}
              /\ accepted' = accepted \cup {m}
              /\ Finish(t)
              /\ UNCHANGED <<fdMsgs, allocFails, refused>>
       ELSE \/ /\ over
               /\ refused' = refused \cup {m}
               /\ Finish(t)
               /\ UNCHANGED <<pmsgs, fdMsgs, resv, allocFails, accepted>>
            \/ /\ ~over
               /\ allocFails < MaxAllocFail
               /\ allocFails' = allocFails + 1
               /\ refused' = refused \cup {m}
               /\ Finish(t)
               /\ UNCHANGED <<pmsgs, fdMsgs, resv, accepted>>
            \/ /\ ~over
               /\ pmsgs' = Append(pmsgs, [id |-> m, fd |-> HasFd(m)])
               /\ fdMsgs' = IF HasFd(m) THEN fdMsgs + 1 ELSE fdMsgs
               /\ accepted' = accepted \cup {m}
               /\ Finish(t)
               /\ UNCHANGED <<resv, allocFails, refused>>
    /\ UNCHANGED <<ring, sock, wready, wh, rd, errPending, errEng, errRan, dead,
                   delivered, dropped, lost, tooMany>>

\* Pull request, after an inline send: nxt_port_msg_fd_uncount() gives the
\* place back under write_mutex (1434, 1910 at 1e4b7712b).
SentU(t) ==
    /\ sp[t].pc = "sentU"
    /\ LET m == Cur(t) IN
       /\ fdMsgs' = IF m \in resv THEN fdMsgs - 1 ELSE fdMsgs
       /\ resv' = resv \ {m}
    /\ Finish(t)
    /\ UNCHANGED <<ring, sock, pmsgs, wready, wh, rd, errPending, errEng, errRan, dead,
                   allocFails, accepted, refused, delivered, dropped, lost,
                   tooMany>>

\* Pull request, after an inline send that failed outright:
\* nxt_port_msg_unprepare() (517-518, 786 at 1e4b7712b).  The mark stays.
ErrU(t) ==
    /\ sp[t].pc = "errU"
    /\ LET m == Cur(t) IN
       /\ fdMsgs' = IF m \in resv THEN fdMsgs - 1 ELSE fdMsgs
       /\ resv' = resv \ {m}
       /\ refused' = refused \cup {m}
    /\ Finish(t)
    /\ UNCHANGED <<ring, sock, pmsgs, wready, wh, rd, errPending, errEng, errRan, dead,
                   allocFails, accepted, delivered, dropped, lost, tooMany>>

\* A peer that sends datagrams ahead of their marks, as the review of
\* freeunit#1122 allows for a bad peer.  Kind "R" sends a datagram with no
\* mark.  Kind "M" publishes the mark of the oldest "R" of the same plan
\* that has none yet.  The reader suspends or drops a datagram that comes
\* before its mark.
Rank(t, j, K) == Cardinality({x \in 1..j : Plan[t][x] = K})
MarkFor(t, j) ==
    <<t, CHOOSE x \in 1..Len(Plan[t]) :
             Plan[t][x] = "R" /\ Rank(t, x, "R") = Rank(t, j, "M")>>

SendR(t) ==
    /\ sp[t].pc = "next"
    /\ sp[t].i < Len(Plan[t])
    /\ LET m == <<t, sp[t].i + 1>> IN
       /\ Kind(m) = "R"
       /\ Len(sock) < SockCap
       /\ sock' = Append(sock, m)
       /\ accepted' = accepted \cup {m}
    /\ sp' = [sp EXCEPT ![t] = [pc |-> "next", i |-> sp[t].i + 1]]
    /\ UNCHANGED <<ring, portV, wh, rd, errPending, errEng, errRan, dead,
                   allocFails, refused, delivered, dropped, lost, tooMany>>

SendM(t) ==
    /\ sp[t].pc = "next"
    /\ sp[t].i < Len(Plan[t])
    /\ Kind(<<t, sp[t].i + 1>>) = "M"
    /\ Len(ring) < RingCap
    /\ ring' = Append(ring, [k |-> "mark", id |-> MarkFor(t, sp[t].i + 1)])
    /\ sp' = [sp EXCEPT ![t] = [pc |-> "next", i |-> sp[t].i + 1]]
    /\ UNCHANGED <<sock, portV, wh, rd, errPending, errEng, errRan, dead,
                   allocFails, accepted, refused, delivered, dropped, lost,
                   tooMany>>

(***************************************************************************)
(* The port engine: write handler, poller, error handler.                  *)
(***************************************************************************)

\* nxt_port_write_handler() -> nxt_port_write_msgs() with data == NULL:
\* nxt_port_msg_first() under write_mutex (1211; 1340 at 1e4b7712b).
WhPick ==
    /\ wh.pc = "idle"
    /\ wready
    /\ ~errEng
    /\ pmsgs # <<>>
    /\ wh' = [pc |-> "picked", id |-> Head(pmsgs).id]
    /\ UNCHANGED <<ring, sock, portV, sp, rd, errPending, errEng, errRan, dead,
                   allocFails, accepted, refused, delivered, dropped, lost,
                   tooMany>>

\* The sendmsg() of the write handler (1267; 1396 at 1e4b7712b).  A failed
\* send leaves the message in port->messages and queues the error handler
\* (1407-1419, "fail:" 1530; 1549-1561, 1672 at 1e4b7712b).
WhSend ==
    /\ wh.pc = "picked"
    /\ IF dead
         THEN /\ errPending' = TRUE
              /\ errEng' = TRUE
              /\ wh' = [pc |-> "idle", id |-> NoMsg]
              /\ UNCHANGED <<sock, wready>>
       ELSE IF Len(sock) < SockCap
         THEN /\ sock' = Append(sock, wh.id)
              /\ wh' = [wh EXCEPT !.pc = "sent"]
              /\ UNCHANGED <<wready, errPending, errEng>>
       ELSE /\ wready' = FALSE
            /\ wh' = [pc |-> "idle", id |-> NoMsg]
            /\ UNCHANGED <<sock, errPending, errEng>>
    /\ UNCHANGED <<ring, pmsgs, fdMsgs, resv, sp, rd, errRan, dead, allocFails,
                   accepted, refused, delivered, dropped, lost, tooMany>>

\* nxt_port_msg_fd_uncount() and nxt_port_msg_close_fd() after the send
\* (1292; 1434-1436 at 1e4b7712b).
WhUncount ==
    /\ wh.pc = "sent"
    /\ LET hit == {k \in DOMAIN pmsgs : pmsgs[k].id = wh.id /\ pmsgs[k].fd} IN
       /\ pmsgs' = [k \in DOMAIN pmsgs |->
                       IF k \in hit THEN [pmsgs[k] EXCEPT !.fd = FALSE]
                                    ELSE pmsgs[k]]
       /\ fdMsgs' = fdMsgs - Cardinality(hit)
    /\ wh' = [wh EXCEPT !.pc = "unc"]
    /\ UNCHANGED <<ring, sock, resv, wready, sp, rd, errPending, errEng, errRan, dead,
                   allocFails, accepted, refused, delivered, dropped, lost,
                   tooMany>>

\* nxt_queue_remove() under write_mutex (1375; 1517 at 1e4b7712b).
WhRemove ==
    /\ wh.pc = "unc"
    /\ pmsgs' = RemoveId(pmsgs, wh.id)
    /\ wh' = [pc |-> "idle", id |-> NoMsg]
    /\ UNCHANGED <<errEng, ring, sock, fdMsgs, resv, wready, sp, rd, errPending,
                   errRan, dead, allocFails, accepted, refused, delivered,
                   dropped, lost, tooMany>>

\* The write event sets write_ready when the socket has room again, or
\* reports the error of a dead peer.
Poller ==
    /\ ~wready
    /\ Len(sock) < SockCap \/ dead
    /\ wready' = TRUE
    /\ UNCHANGED <<errEng, ring, sock, pmsgs, fdMsgs, resv, sp, wh, rd, errPending,
                   errRan, dead, allocFails, accepted, refused, delivered,
                   dropped, lost, tooMany>>

\* nxt_port_error_handler() (3074; 3190 at 1e4b7712b): under write_mutex
\* it uncounts and drops every entry of port->messages.  It does not touch
\* the ring, the reservations of other threads or a message in flight.
ErrHandler ==
    /\ errPending
    /\ fdMsgs' = fdMsgs - FdQueued
    /\ dropped' = dropped \cup QIds
    /\ pmsgs' = <<>>
    /\ errPending' = FALSE
    /\ errEng' = FALSE
    /\ errRan' = TRUE
    /\ UNCHANGED <<ring, sock, resv, wready, sp, wh, rd, dead, allocFails,
                   accepted, refused, delivered, lost, tooMany>>

\* The peer dies.  Every later send fails outright.
PeerDies ==
    /\ PeerCanDie
    /\ ~dead
    /\ dead' = TRUE
    /\ UNCHANGED <<ring, sock, portV, sp, wh, rd, errPending, errEng, errRan,
                   allocFails, accepted, refused, delivered, dropped, lost,
                   tooMany>>

(***************************************************************************)
(* The reader: nxt_port_queue_read_handler() and nxt_unit_ctx_port_recv(). *)
(***************************************************************************)

rdOther == <<sp, wh, portV, errPending, errEng, errRan, dead, allocFails, accepted,
             refused, dropped>>

\* The line numbers of the reader are of master f4c3d9de9 only.
\* from_socket <= 0: read the ring (2138-2168, nxt_unit.c:9411).  A mark
\* adds 1 to from_socket (2159).  An empty ring sends the reader to the
\* socket; read_ready can be set even when the socket is empty.
\* No mark pending: from_socket is 0, or below 0 when the marks of
\* datagrams that were dropped or handled early are next (every ReaderFix
\* but "base").
NoMarkPending == IF ReaderFix = "base" THEN rd.fs = 0 ELSE rd.fs <= 0

RdRing ==
    /\ ~dead
    /\ rd.pc = "ring"
    /\ NoMarkPending
    /\ IF ring = <<>>
         THEN /\ rd' = [rd EXCEPT !.pc = "sock"]
              /\ UNCHANGED <<ring, delivered>>
         ELSE /\ ring' = Tail(ring)
              /\ IF Head(ring).k = "mark"
                   THEN /\ rd' = [rd EXCEPT !.fs = rd.fs + 1]
                        /\ delivered' = delivered
                   ELSE /\ delivered' = Append(delivered, Head(ring).id)
                        /\ rd' = rd
    /\ UNCHANGED <<sock, lost, tooMany, rdOther>>

\* from_socket > 0 and a suspended datagram: use it (2173-2197,
\* nxt_unit.c:9386-9408).
RdSusp ==
    /\ ~dead
    /\ rd.fs > 0
    /\ rd.susp # NoMsg
    /\ delivered' = Append(delivered, rd.susp)
    /\ rd' = [rd EXCEPT !.pc = "ring", !.fs = rd.fs - 1 - rd.da,
                         !.susp = NoMsg, !.da = 0]
    /\ UNCHANGED <<ring, sock, lost, tooMany, rdOther>>

\* recvmsg() on the socket (2248, nxt_unit.c:9443).
\*   - from_socket > 0: the datagram answers the oldest mark (2404).
\*   - from_socket <= 0: the datagram came before its mark.  It is
\*     suspended (2332-2401).  When one is suspended already, master
\*     handles that older one now and holds the new one back (2366-2399,
\*     "handle").  Before f759688f the router dropped the new one with the
\*     alert "too many suspend messages" ("base", "neg", "ordered").
\*     libunit answers NXT_UNIT_ERROR (nxt_unit.c:9501).
RdSock ==
    /\ ~dead
    /\ sock # <<>>
    /\ \/ /\ rd.fs > 0
          /\ rd.susp = NoMsg
          /\ delivered' = Append(delivered, Head(sock))
          /\ rd' = [rd EXCEPT !.fs = rd.fs - 1, !.pc = "ring"]
          /\ UNCHANGED <<lost, tooMany>>
       \/ /\ NoMarkPending
          /\ rd.pc = "sock"
          /\ IF rd.susp = NoMsg
               THEN \/ /\ rd' = [rd EXCEPT !.susp = Head(sock), !.pc = "ring"]
                       /\ UNCHANGED <<lost, tooMany, delivered>>
                    \* The suspended message cannot be allocated (2341-2361).
                    \/ /\ rd.sf < MaxSuspFail
                       /\ rd' = [rd EXCEPT !.pc = "ring", !.sf = rd.sf + 1,
                                            !.fs = IF ReaderFix = "base"
                                                   THEN rd.fs ELSE rd.fs - 1]
                       /\ lost' = lost \cup {Head(sock)}
                       /\ tooMany' = tooMany
                       /\ delivered' = delivered
               ELSE IF ReaderFix = "handle"
               THEN /\ delivered' = Append(delivered, rd.susp)
                    /\ rd' = [rd EXCEPT !.pc = "ring", !.susp = Head(sock),
                                         !.fs = rd.fs - 1 - rd.da, !.da = 0]
                    /\ lost' = lost
                    /\ tooMany' = TRUE
               ELSE /\ rd' = [rd EXCEPT !.pc = "ring",
                                !.fs = IF ReaderFix = "neg" THEN rd.fs - 1
                                       ELSE rd.fs,
                                !.da = IF ReaderFix = "ordered" THEN rd.da + 1
                                       ELSE rd.da]
                    /\ lost' = lost \cup {Head(sock)}
                    /\ tooMany' = TRUE
                    /\ delivered' = delivered
    /\ sock' = Tail(sock)
    /\ UNCHANGED <<ring, rdOther>>

\* recvmsg() answers EAGAIN: the reader goes back to the ring.
RdEmpty ==
    /\ ~dead
    /\ rd.pc = "sock"
    /\ NoMarkPending
    /\ sock = <<>>
    /\ rd' = [rd EXCEPT !.pc = "ring"]
    /\ UNCHANGED <<ring, sock, delivered, lost, tooMany, rdOther>>

(***************************************************************************)
(* The specification.                                                      *)
(***************************************************************************)

AllSent == \A t \in Threads : sp[t].pc = "next" /\ sp[t].i = Len(Plan[t])

\* A finished run.  A dead peer reads nothing more.
Terminated ==
    /\ AllSent
    /\ wh.pc = "idle"
    /\ ~errPending
    /\ pmsgs = <<>>
    /\ dead \/ (ring = <<>> /\ sock = <<>> /\ rd.fs = 0 /\ rd.susp = NoMsg
               /\ rd.da = 0)
    /\ UNCHANGED vars

Sender(t) ==
    SendQ(t) \/ StartSock(t) \/ Prep(t) \/ Mark(t) \/ Chk(t) \/ Inline(t)
    \/ Again(t) \/ SentU(t) \/ ErrU(t) \/ SendR(t) \/ SendM(t)

Engine == WhPick \/ WhSend \/ WhUncount \/ WhRemove \/ Poller \/ ErrHandler

Reader == RdRing \/ RdSusp \/ RdSock \/ RdEmpty

Next ==
    \/ \E t \in Threads : Sender(t)
    \/ Engine
    \/ Reader
    \/ PeerDies
    \/ Terminated

Spec == Init /\ [][Next]_vars

Fairness ==
    /\ \A t \in Threads : WF_vars(Sender(t))
    /\ WF_vars(WhPick) /\ WF_vars(WhSend) /\ WF_vars(WhUncount)
    /\ WF_vars(WhRemove) /\ WF_vars(Poller) /\ WF_vars(ErrHandler)
    /\ WF_vars(Reader)

FairSpec == Spec /\ Fairness

(***************************************************************************)
(* Plans.  A .cfg cannot hold a tuple.                                     *)
(***************************************************************************)

\* Thread 1: a descriptor, then a small message.  Thread 2: two descriptors.
PlanFFQ == << <<"F", "Q">>, <<"F", "F">> >>
\* Thread 1: one big message.  Thread 2: a small one, then a big one.
PlanOrder == << <<"S">>, <<"Q", "S">> >>
\* One peer sends two datagrams ahead of their marks, then the first
\* mark, a small message and the second mark.  The reader suspends the
\* first datagram.  On master it handles the first when the second comes.
\* Before f759688f it dropped the second ("too many suspend messages").
PlanTooMany == << <<"R", "R", "M", "Q", "M">> >>
\* One datagram ahead of its mark, then the mark and a small message.  The
\* reader can fail to allocate the suspended message and drop it.
PlanSuspFail == << <<"R", "M", "Q">> >>

(***************************************************************************)
(* Properties.                                                             *)
(***************************************************************************)

Pcs == {"next", "prep", "mark", "chk", "inline", "again", "sentU", "errU"}

TypeOK ==
    /\ ring \in Seq([k : {"mark", "data"}, id : Ids])
    /\ Len(ring) <= RingCap
    /\ sock \in Seq(Ids)
    /\ Len(sock) <= SockCap
    /\ pmsgs \in Seq([id : Ids, fd : BOOLEAN])
    /\ fdMsgs \in Nat
    /\ resv \subseteq Ids
    /\ wready \in BOOLEAN
    /\ \A t \in Threads : sp[t].pc \in Pcs /\ sp[t].i \in 0..Len(Plan[t])
    /\ wh.pc \in {"idle", "picked", "sent", "unc"}
    /\ rd.pc \in {"ring", "sock"} /\ rd.fs \in Int
    /\ rd.da \in Nat /\ rd.sf \in Nat
    /\ rd.susp \in Ids \cup {NoMsg}
    /\ accepted \cap refused = {}

\* port->fd_messages counts the entries of port->messages that hold a
\* descriptor, plus the live reservations.
FdCount == fdMsgs = FdQueued + Cardinality(resv)

\* The bound holds, also for a copy queued after EAGAIN.
FdBound == fdMsgs <= MaxFd

\* Nothing in flight: every sender is between two sends, the write handler
\* is idle, and a raised error handler has run.
Quiescent ==
    /\ \A t \in Threads : sp[t].pc = "next"
    /\ wh.pc = "idle"
    /\ ~errPending

\* Marks the reader still has to match, and datagrams that will match them.
MarksOut == Cardinality({k \in DOMAIN ring : ring[k].k = "mark"}) + rd.fs
DgramsOut == Len(sock) + Len(pmsgs) + (IF rd.susp # NoMsg THEN 1 ELSE 0)

\* No mark without a datagram when nothing is in flight.
StrictNoOrphanMark == Quiescent => MarksOut = DgramsOut

\* The same, except after a send that failed outright and raised the
\* error handler, which has run.
NoOrphanMark ==
    Quiescent /\ MarksOut # DgramsOut => (dead /\ errRan /\ MarksOut > DgramsOut)

\* No reservation outlives its send.
NoReservationLeft == Quiescent => resv = {}

\* The reader never meets a second datagram with no mark.
OneSuspended == ~tooMany

\* The reader drops no datagram.
NoneLost == lost = {}

\* No message is processed twice.
NoDupDelivery ==
    \A a, b \in DOMAIN delivered : a # b => delivered[a] # delivered[b]

\* Each sender's messages reach the reader in the order it sent them.
PerSenderOrder ==
    \A a, b \in DOMAIN delivered :
        a < b /\ delivered[a][1] = delivered[b][1]
            => delivered[a][2] < delivered[b][2]

\* For a peer that sends ahead of its marks ("R" and "M"), the place of a
\* datagram is the place of its mark.  Each sender's messages reach the
\* reader in the order of those places.
MarkPos(m) ==
    IF Kind(m) = "R"
      THEN CHOOSE j \in 1..Len(Plan[m[1]]) :
               Plan[m[1]][j] = "M" /\ MarkFor(m[1], j) = m
      ELSE m[2]
MarkOrder ==
    \A a, b \in DOMAIN delivered :
        a < b /\ delivered[a][1] = delivered[b][1]
            => MarkPos(delivered[a]) < MarkPos(delivered[b])

\* Under fairness every accepted message is delivered (no dead peer).
Delivery == \A m \in Ids : [](m \in accepted => <>(m \in Range(delivered)))

=============================================================================
