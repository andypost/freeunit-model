----------------------------- MODULE FreeUnitShm -----------------------------
\* The shared memory segments that one application process makes for the
\* router, at FreeUnit master 65c54c875: allocation and the OOSM wait in
\* nxt_unit_mmap_get() (src/nxt_unit.c), the hand-over with
\* NXT_PORT_MSG_MMAP, the release in nxt_port_mmap_buf_completion()
\* (src/nxt_port_memory.c), nxt_router_oosm_handler() (src/nxt_router.c)
\* and the death of the process.
\*
\* FreeUnitRoundTrip and FreeUnitPortMark have no segments.
\*
\* A segment has Chunks chunks and a flag hdr->oosm.  At the limit of
\* segments, the process sets the flag of each full segment, sends OOSM and
\* waits for SHM_ACK.  A release frees the chunk, then clears the flag with
\* a compare-and-set and sends SHM_ACK if it was set.  The router answers
\* OOSM with SHM_ACK if a segment has a free chunk already.
\*
\* Each switch is TRUE for master and FALSE for the system without one rule:
\*   Recheck    the OOSM handler looks for a free chunk
\*   FlagFirst  the flags are set before OOSM is sent
\*   LookupRef  a buffer in the router holds a reference of its segment
\*
\* Not in the model: the segments of the router (the other direction), a
\* second thread or context in the process, a buffer of more than one chunk,
\* the non-blocking probe, a failed memfd or mmap.  Port messages are not
\* lost.  The messages of the process arrive in the order of the sends.

EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS
    Segments,   \* the "shm" limit, in segments
    Chunks,     \* chunks of one segment
    Bufs,       \* most buffers that the process sends
    Die,        \* TRUE: the process can die
    Recheck, FlagFirst, LookupRef

Seg == 1..Segments
Chunk == Seg \X (1..Chunks)

VARIABLES
    made,      \* segments that the process made
    busy,      \* chunks with a cleared free bit
    flag,      \* segments with hdr->oosm set
    own,       \* chunks that the process fills
    q,         \* messages to the router
    acks,      \* SHM_ACK to the process (0 or 1 matters)
    known,     \* segments in process->incoming
    held,      \* chunks in router buffers
    mapped,    \* segments that the router has mapped
    state,     \* "run", "full", "flagged", "sent", "wait", "dead"
    left,      \* buffers that the process still sends
    removed,   \* the router handled REMOVE_PID
    stolen     \* a chunk was given out while the router held it

vars == <<made, busy, flag, own, q, acks, known, held, mapped, state, left,
          removed, stolen>>

Init ==
    /\ made = {} /\ busy = {} /\ flag = {} /\ own = {} /\ q = <<>>
    /\ acks = 0 /\ known = {} /\ held = {} /\ mapped = {}
    /\ state = "run" /\ left = Bufs /\ removed = FALSE /\ stolen = FALSE

Free == {c \in Chunk : c[1] \in made /\ c \notin busy}

\* A chunk of a segment that the process has.
Take ==
    /\ state = "run" /\ left > 0
    /\ \E c \in Free :
        /\ busy' = busy \cup {c} /\ own' = own \cup {c}
        /\ stolen' = (stolen \/ c \in held)
    /\ left' = left - 1
    /\ UNCHANGED <<made, flag, q, acks, known, held, mapped, state, removed>>

\* nxt_unit_new_mmap(): a new segment, its first chunk busy.
NewSegment ==
    /\ state = "run" /\ left > 0 /\ Free = {}
    /\ Cardinality(made) < Segments
    /\ \E s \in Seg \ made :
        /\ made' = made \cup {s} /\ busy' = busy \cup {<<s, 1>>}
        /\ own' = own \cup {<<s, 1>>}
        /\ q' = Append(q, <<"mmap", s>>)
    /\ left' = left - 1
    /\ UNCHANGED <<flag, acks, known, held, mapped, state, removed, stolen>>

SendBuf ==
    /\ state # "dead"
    /\ \E c \in own :
        /\ own' = own \ {c} /\ q' = Append(q, <<"data", c>>)
    /\ UNCHANGED <<made, busy, flag, acks, known, held, mapped, state, left,
                   removed, stolen>>

\* The scan found no free chunk and no room for a segment.
Full ==
    /\ state = "run" /\ left > 0 /\ Free = {}
    /\ Cardinality(made) = Segments
    \* libunit gives up if the process holds every chunk itself.
    /\ Cardinality(own) < Segments * Chunks
    /\ state' = "full"
    /\ UNCHANGED <<made, busy, flag, own, q, acks, known, held, mapped, left,
                   removed, stolen>>

SetFlags ==
    /\ state = IF FlagFirst THEN "full" ELSE "sent"
    /\ flag' = made
    /\ state' = IF FlagFirst THEN "flagged" ELSE "wait"
    /\ UNCHANGED <<made, busy, own, q, acks, known, held, mapped, left,
                   removed, stolen>>

SendOosm ==
    /\ state = IF FlagFirst THEN "flagged" ELSE "full"
    /\ q' = Append(q, <<"oosm", 0>>)
    /\ state' = IF FlagFirst THEN "wait" ELSE "sent"
    /\ UNCHANGED <<made, busy, flag, own, acks, known, held, mapped, left,
                   removed, stolen>>

GetAck ==
    /\ state # "dead" /\ acks > 0 /\ acks' = 0
    /\ state' = IF state = "wait" THEN "run" ELSE state
    /\ UNCHANGED <<made, busy, flag, own, q, known, held, mapped, left,
                   removed, stolen>>

\* The router reads the next message.  After REMOVE_PID the process is not
\* found and the message is dropped.
Recv ==
    /\ q # <<>> /\ q' = Tail(q)
    /\ LET kind == Head(q)[1]
           arg == Head(q)[2]
       IN IF removed
          THEN UNCHANGED <<known, held, mapped, acks>>
          ELSE CASE kind = "mmap" ->
                    /\ known' = known \cup {arg} /\ mapped' = mapped \cup {arg}
                    /\ UNCHANGED <<held, acks>>
               [] kind = "data" ->
                    /\ held' = IF arg[1] \in known
                               THEN held \cup {arg} ELSE held
                    /\ UNCHANGED <<known, mapped, acks>>
               [] kind = "oosm" ->
                    /\ acks' = IF /\ Recheck
                                  /\ \E c \in Chunk :
                                        c[1] \in known /\ c \notin busy
                               THEN 1 ELSE acks
                    /\ UNCHANGED <<known, held, mapped>>
    /\ UNCHANGED <<made, busy, flag, own, state, left, removed, stolen>>

\* A segment stays mapped while it has a reference: the one of the process
\* and one for each buffer.
Unmap(k, h) ==
    {s \in mapped : s \in k \/ (LookupRef /\ \E c \in h : c[1] = s)}

Release ==
    /\ \E c \in held :
        /\ held' = held \ {c}
        /\ busy' = busy \ {c}
        /\ IF c[1] \in flag
           THEN /\ flag' = flag \ {c[1]}
                /\ acks' = IF state = "dead" THEN acks ELSE 1
           ELSE UNCHANGED <<flag, acks>>
        /\ mapped' = Unmap(known, held')
    /\ UNCHANGED <<made, own, q, known, state, left, removed, stolen>>

Death ==
    /\ Die /\ state # "dead" /\ state' = "dead" /\ own' = {} /\ acks' = 0
    /\ UNCHANGED <<made, busy, flag, q, known, held, mapped, left, removed,
                   stolen>>

\* nxt_port_remove_pid(): process->incoming is destroyed.
RemovePid ==
    /\ state = "dead" /\ ~removed /\ removed' = TRUE
    /\ known' = {} /\ mapped' = Unmap({}, held)
    /\ UNCHANGED <<made, busy, flag, own, q, acks, held, state, left, stolen>>

Next ==
    \/ Take \/ NewSegment \/ SendBuf \/ Full \/ SetFlags \/ SendOosm
    \/ GetAck \/ Recv \/ Release \/ Death \/ RemovePid

Spec == Init /\ [][Next]_vars

\* A chunk has one owner.
OneOwner == ~stolen /\ own \cap held = {}

\* The router uses no segment that it has unmapped.
NoUseAfterUnmap == \A c \in held : c[1] \in mapped

\* A process that waits has something that can still wake it.
NoLostWakeup ==
    state = "wait" => \/ acks > 0 \/ q # <<>> \/ held # {}

\* The references of a dead process go away with its buffers.
NoSegmentLeft == (removed /\ held = {}) => mapped = {}

=============================================================================
