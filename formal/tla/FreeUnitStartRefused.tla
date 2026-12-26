-------------------------- MODULE FreeUnitStartRefused --------------------------
(***************************************************************************)
(* The start of a process whose port the router cannot take.               *)
(*                                                                         *)
(* Pull request:                                                           *)
(*   https://github.com/freeunitorg/freeunit/pull/1232                     *)
(* The other specifications cite master 944a356d5; that tree has no        *)
(* NEW_PORT_REFUSED.  The symbols below that the pull request adds are     *)
(* named here and are not in formal/MANIFEST.md, as its rules require.     *)
(*                                                                         *)
(* The problem.  Main or a prototype starts a process and announces it to  *)
(* the router with NEW_PORT and the stream of the start                  *)
(* (nxt_port_process_ready_handler(), nxt_port_send_port()).  The router   *)
(* ends the start when it takes the port (nxt_router_new_port_handler()).  *)
(* If the router has no free descriptor for the port, or cannot map its    *)
(* queue, it drops the message.  The start never ends: a configuration     *)
(* that starts processes gets no answer, and each request can start one    *)
(* more process that no request can reach.                                 *)
(*                                                                         *)
(* The pull request.  The router refuses the port with NEW_PORT_REFUSED    *)
(* (nxt_port_refuse_new_port()).  The process that started the child, main  *)
(* or the prototype, takes the refusal only from the router: the           *)
(* credentials of the sender name the router (or 0 in a pid namespace),    *)
(* the stream is not 0 and the body is one pid                             *)
(* (nxt_port_new_port_refused_handler()).  It marks the start failed,      *)
(* puts the stream back on the process and kills the child                 *)
(* (nxt_port_kill_unstarted()).  The REMOVE_PID of the death carries the   *)
(* stream, and the router ends the start with an error.  If the child is   *)
(* already gone, the refusal handler sends the error at once.  An error    *)
(* alone, with no kill, is not enough: the child stays, and with "max": 1  *)
(* each request starts one more.                                           *)
(*                                                                         *)
(* At c7f4de0f the refusal that cannot be delivered is answered by the    *)
(* router itself with an error and the child stays alive: the            *)
(* FallbackError configuration.  The starter dying is answered by the    *)
(* peer rule, not a hang.                                                 *)
(*                                                                         *)
(* Without sender credentials (NXT_USE_CMSG_PID off, as on macOS) the      *)
(* refusal is not sent and a dropped port is still not answered.  That is  *)
(* the Credentials = FALSE configuration: the violation there is the       *)
(* known gap, not a mutant.                                                *)
(*                                                                         *)
(* Abstractions:                                                           *)
(*   - One starter (main or one prototype), at most MaxStarts starts, one  *)
(*     at a time, "max": 1.  A new start comes only after the answer of    *)
(*     the last one.  The children of earlier starts can still be alive.   *)
(*   - The child is announced at once when it starts.  The fork, the       *)
(*     readiness message and the queue of the port are not modeled;        *)
(*     FreeUnitRoundTrip.tla starts where this model ends, with a port     *)
(*     that the router took.                                               *)
(*   - The router takes the port, refuses it, or drops it.  A truncated    *)
(*     NEW_PORT is the drop.  The refusal message itself is not lost:      *)
(*     nxt_port_socket_write() of the refusal succeeds.                    *)
(*   - The kill works: the child dies.  isolated_pid > 0.  A child that    *)
(*     dies on its own is ChildDies, before or after the refusal.          *)
(*   - REMOVE_PID is one step.  It ends the start with an error only if    *)
(*     it carries the stream.                                              *)
(*   - UnreachableDies assumes an unreachable child of an answered start   *)
(*     eventually exits on its own.  No mechanism in C guarantees that:    *)
(*     Done and AllDone in the peer and fallback configurations rely on   *)
(*     it, and until the child exits it holds the "max" bound.            *)
(*   - Only the router refuses a port here.  A NEW_PORT to another        *)
(*     recipient (main, a prototype, the controller) that is lost with    *)
(*     no answer, and a truncated message of another type that carries a  *)
(*     descriptor (GET_PORT, PORT_ACK, REMOVE_PID, an RPC message), are   *)
(*     not in the model.  The checklist in formal/README.md lists them    *)
(*     as checks to do, not as defects found.                             *)
(*   - This is a model of the specification, not of the C code.  It        *)
(*     checks the order of the steps and the switches, not the sender      *)
(*     gate, the pid namespace or the descriptor accounting.               *)
(***************************************************************************)
EXTENDS Integers, TLC

CONSTANTS
    MaxStarts,      \* starts in the workload, one at a time
    \* The switches.  The pull request is RefuseKills, RestoreStream and
    \* Credentials TRUE and ForeignRefusal FALSE.
    RefuseKills,    \* the starter kills the child of a refused port.
                    \*   FALSE: it only answers the start with an error,
                    \*   and the child stays alive and unreachable
    RestoreStream,  \* the starter puts the stream back before the kill,
                    \*   so REMOVE_PID carries it.  FALSE: REMOVE_PID
                    \*   has no stream and the start is never answered
    Credentials,    \* sender credentials are available
                    \*   (NXT_USE_CMSG_PID).  FALSE is macOS: the
                    \*   refusal is not sent
    ForeignRefusal, \* TRUE: a refusal from a process that is not the
                    \*   router is taken as the router's.  FALSE in C:
                    \*   the credentials gate drops it
    StarterCanDie,  \* the starter dies while the refusal is in flight.
                    \*   With PeerRule the start is answered with an
                    \*   error; without it nobody answers, which is the
                    \*   mutant for the peer rule, not a gap
    PeerRule,       \* REMOVE_PID of the starter answers its start with
                    \*   an error: the router recorded the peer of
                    \*   START_PROCESS (nxt_port_rpc_ex_set_peer()) and
                    \*   nxt_port_rpc_remove_peer() fails the wait.
                    \*   FALSE is the mutant with the rule off
    FallbackError,  \* the refusal cannot be delivered and the router
                    \*   ends the start with an error itself (PR #1232
                    \*   at c7f4de0f); the child stays alive and
                    \*   unreachable, which is known
    StaleGate       \* a late refusal for a stream that a later start
                    \*   reuses is dropped: the pid in the body is not
                    \*   the child of the start in hand.  FALSE: the
                    \*   stale refusal kills the healthy child

ASSUME
    /\ MaxStarts \in Nat \ {0}
    /\ {RefuseKills, RestoreStream, Credentials, ForeignRefusal,
        StarterCanDie, PeerRule, FallbackError, StaleGate} \subseteq BOOLEAN

VARIABLES
    phase,      \* the start in hand: "idle" (no start), "announced"
                \*   (NEW_PORT sent), "refused" (refusal taken, child
                \*   alive), "dropped" (port dropped, no refusal),
                \*   "killed" (child dead, REMOVE_PID not sent),
                \*   "dead" (child died on its own, REMOVE_PID not
                \*   sent), "answered"
    starts,     \* starts begun
    answers,    \* answers given, success and error together
    thisAnswer, \* answers for the start in hand: 0 or 1
    live,       \* children alive, of this and of earlier starts
    unreach,    \* alive children whose port the router did not take
    stream,     \* REMOVE_PID of the child in hand carries the stream
    foreign,    \* a foreign refusal was already tried on this start
    byForeign,  \* the refusal in hand came from a foreign process
    foreignKill,\* history: a child was killed on a foreign refusal
    staleSeen,  \* a stale refusal was already tried on this start
    staleKill,  \* history: a child was killed on a stale refusal
    peerAnswered \* this start was answered by the peer rule

vars == <<phase, starts, answers, thisAnswer, live, unreach, stream,
          foreign, byForeign, foreignKill, staleSeen, staleKill, peerAnswered>>

-----------------------------------------------------------------------------
TypeOK ==
    /\ phase \in {"idle", "announced", "refused", "dropped", "killed",
                  "dead", "answered"}
    /\ starts \in 0..MaxStarts
    /\ answers \in 0..MaxStarts
    /\ thisAnswer \in 0..1
    /\ live \in 0..MaxStarts
    /\ unreach \in 0..MaxStarts
    /\ stream \in BOOLEAN
    /\ foreign \in BOOLEAN
    /\ byForeign \in BOOLEAN
    /\ foreignKill \in BOOLEAN
    /\ staleSeen \in BOOLEAN
    /\ staleKill \in BOOLEAN
    /\ peerAnswered \in BOOLEAN

Init ==
    /\ phase = "idle"
    /\ starts = 0
    /\ answers = 0
    /\ thisAnswer = 0
    /\ live = 0
    /\ unreach = 0
    /\ stream = FALSE
    /\ foreign = FALSE
    /\ byForeign = FALSE
    /\ foreignKill = FALSE
    /\ staleSeen = FALSE
    /\ staleKill = FALSE
    /\ peerAnswered = FALSE

-----------------------------------------------------------------------------
(***************************************************************************)
(* The starter forks a child and announces it: NEW_PORT with the stream    *)
(* of the start.  A new start comes only after the answer of the last      *)
(* one; a child of an earlier start can still be alive.                    *)
(***************************************************************************)
Start ==
    /\ phase \in {"idle", "answered"}
    /\ live = unreach
    /\ starts < MaxStarts
    /\ phase' = "announced"
    /\ starts' = starts + 1
    /\ thisAnswer' = 0
    /\ live' = live + 1
    /\ stream' = TRUE
    /\ foreign' = FALSE
    /\ byForeign' = FALSE
    /\ staleSeen' = FALSE
    /\ peerAnswered' = FALSE
    /\ UNCHANGED <<answers, unreach, foreignKill, staleKill>>

\* The router takes the port and ends the start with success.  The child
\* stays alive and reachable; Retire takes it away before the next start
\* would break "max": 1 in the passing configurations.
Accept ==
    /\ phase = "announced"
    /\ phase' = "answered"
    /\ answers' = answers + 1
    /\ thisAnswer' = 1
    /\ UNCHANGED <<starts, live, unreach, stream, foreign, byForeign, foreignKill, staleSeen, staleKill, peerAnswered>>

\* A reachable child of an answered start exits and is removed.  Only the
\* count matters here.
Retire ==
    /\ phase = "answered"
    /\ live > unreach
    /\ live' = live - 1
    /\ UNCHANGED <<phase, starts, answers, thisAnswer, unreach, stream,
                   foreign, byForeign, foreignKill, staleSeen, staleKill, peerAnswered>>

-----------------------------------------------------------------------------
(***************************************************************************)
(* The router cannot take the port.                                        *)
(***************************************************************************)

\* With credentials the router sends NEW_PORT_REFUSED and the starter
\* takes it.  The stream was cleared when the announcement went out; the
\* refusal carries it.  Without credentials nothing is sent: the port is
\* dropped and the child is unreachable from here on.
Refuse ==
    /\ phase = "announced"
    /\ IF Credentials
         THEN /\ phase' = "refused"
              /\ stream' = FALSE
              /\ UNCHANGED unreach
         ELSE /\ phase' = "dropped"
              /\ unreach' = unreach + 1
              /\ stream' = FALSE
    /\ UNCHANGED <<starts, answers, thisAnswer, live, foreign, byForeign,
                   foreignKill, staleSeen, staleKill, peerAnswered>>

\* A process that is not the router sends a refusal.  The credentials
\* gate drops it.  With ForeignRefusal the gate is broken and the starter
\* takes it as the router's, before the router has answered at all.
ForeignRefuse ==
    /\ phase = "announced"
    /\ ~foreign
    /\ foreign' = TRUE
    /\ IF ForeignRefusal
         THEN /\ phase' = "refused"
              /\ stream' = FALSE
              /\ byForeign' = TRUE
         ELSE UNCHANGED <<phase, stream, byForeign, peerAnswered>>
    /\ UNCHANGED <<starts, answers, thisAnswer, live, unreach, foreignKill,
                   staleSeen, staleKill, peerAnswered>>

-----------------------------------------------------------------------------
(***************************************************************************)
(* The starter ends the refused start.                                     *)
(***************************************************************************)

\* nxt_port_new_port_refused_handler(): mark the start failed, put the
\* stream back, kill the child.  The child is unreachable until it dies.
Kill ==
    /\ phase = "refused"
    /\ RefuseKills
    /\ phase' = "killed"
    /\ live' = live - 1
    /\ stream' = RestoreStream
    /\ foreignKill' = (foreignKill \/ byForeign)
    /\ UNCHANGED <<starts, answers, thisAnswer, unreach, foreign,
                   byForeign, staleSeen, staleKill, peerAnswered>>

\* The error alone, with no kill.  The start is answered and the child
\* stays alive and unreachable.  This is the mutant: the next start
\* breaks "max": 1.
ErrorOnly ==
    /\ phase = "refused"
    /\ ~RefuseKills
    /\ phase' = "answered"
    /\ answers' = answers + 1
    /\ thisAnswer' = 1
    /\ unreach' = unreach + 1
    /\ UNCHANGED <<starts, live, stream, foreign, byForeign, foreignKill, staleSeen, staleKill, peerAnswered>>

\* The child dies on its own: before the refusal, after it, or after a
\* drop.  In "announced" the stream is still on the process.  In
\* "refused" the refusal handler finds no process and sends the error at
\* once; that is RemovePid below with the stream restored by the handler.
ChildDies ==
    /\ phase \in {"announced", "refused", "dropped"}
    /\ phase' = "dead"
    /\ live' = live - 1
    /\ stream' = ((phase = "announced") \/ (phase = "refused"))
    /\ unreach' = IF phase = "dropped" THEN unreach - 1 ELSE unreach
    /\ UNCHANGED <<starts, answers, thisAnswer, foreign, byForeign,
                   foreignKill, staleSeen, staleKill, peerAnswered>>

\* REMOVE_PID reaches the router.  With the stream it ends the start with
\* an error.  Without it the start is never answered: the phase stays
\* "dead" or "killed" with nothing left to do, and AllDone fails.
RemovePid ==
    /\ phase \in {"killed", "dead"}
    /\ stream
    /\ phase' = "answered"
    /\ answers' = answers + 1
    /\ thisAnswer' = 1
    /\ UNCHANGED <<starts, live, unreach, stream, foreign, byForeign, foreignKill, staleSeen, staleKill, peerAnswered>>

-----------------------------------------------------------------------------
(***************************************************************************)
(* Two more surfaces.  StarterDies: the refusal is in flight and the      *)
(* only process that would kill the child is gone; the peer rule answers  *)
(* the start, and PeerRule FALSE is its mutant.  StaleRefuse is a         *)
(* refusal of an earlier start that arrives after its stream was reused;   *)
(* the pid in its body names the old child, not the child in hand.         *)
(***************************************************************************)
StarterDies ==
    /\ StarterCanDie
    /\ phase = "refused"
    /\ IF PeerRule
         THEN /\ phase' = "answered"
              /\ answers' = answers + 1
              /\ thisAnswer' = 1
              /\ peerAnswered' = TRUE
         ELSE /\ phase' = "dropped"
              /\ UNCHANGED <<answers, thisAnswer, peerAnswered>>
    /\ unreach' = unreach + 1
    /\ UNCHANGED <<starts, live, stream, foreign, byForeign, foreignKill,
                   staleSeen, staleKill>>

\* The refusal cannot be delivered: the router ends the start with an
\* error itself and the child stays.  NoUnreachableLiveProcess is
\* violated here and that is known, not a mutant.
RefuseUndelivered ==
    /\ FallbackError
    /\ phase = "announced"
    /\ phase' = "answered"
    /\ answers' = answers + 1
    /\ thisAnswer' = 1
    /\ unreach' = unreach + 1
    /\ UNCHANGED <<starts, live, stream, foreign, byForeign, foreignKill,
                   staleSeen, staleKill, peerAnswered>>

\* An unreachable child of an answered start eventually exits.  This is
\* an assumption, not a mechanism: see Abstractions in the header.
UnreachableDies ==
    /\ phase = "answered"
    /\ unreach > 0
    /\ live' = live - 1
    /\ unreach' = unreach - 1
    /\ UNCHANGED <<phase, starts, answers, thisAnswer, stream, foreign,
                   byForeign, foreignKill, staleSeen, staleKill,
                   peerAnswered>>

StaleRefuse ==
    /\ phase = "announced"
    /\ starts > 1
    /\ ~staleSeen
    /\ staleSeen' = TRUE
    /\ IF StaleGate
         THEN UNCHANGED <<phase, live, stream, staleKill, peerAnswered>>
         ELSE /\ phase' = "killed"
              /\ live' = live - 1
              /\ stream' = TRUE
              /\ staleKill' = TRUE
    /\ UNCHANGED <<starts, answers, thisAnswer, unreach, foreign,
                   byForeign, foreignKill, peerAnswered>>

-----------------------------------------------------------------------------
\* A finished run: every start answered, no child left alive.
Done ==
    /\ starts = MaxStarts
    /\ phase = "answered"
    /\ live = 0

Terminated == Done /\ UNCHANGED vars

Next ==
    \/ Start \/ Accept \/ Retire \/ Refuse \/ ForeignRefuse
    \/ Kill \/ ErrorOnly \/ ChildDies \/ RemovePid
    \/ StarterDies \/ RefuseUndelivered \/ UnreachableDies \/ StaleRefuse
    \/ Terminated

Spec == Init /\ [][Next]_vars

FairSpec == Spec /\ WF_vars(Next)

-----------------------------------------------------------------------------
(***************************************************************************)
(* Properties.                                                             *)
(***************************************************************************)

\* A start is answered at most once, and no answer comes without a start.
AnsweredOnce ==
    /\ thisAnswer <= 1
    /\ answers <= starts
    /\ phase = "answered" => thisAnswer = 1

\* No answered start leaves a live child that no request can reach.
NoUnreachableLiveProcess ==
    (phase = "answered" /\ ~peerAnswered) => unreach = 0

\* A refusal that is not from the router kills no child.
NoForeignKill == ~foreignKill

\* A stale refusal for a reused stream kills no healthy child.
NoStaleKill == ~staleKill

\* "max": 1.  At most one child is alive at a time, over repeated starts.
ProcessBound == live <= 1

\* Under fairness every start is answered and no child is left.  The
\* Credentials = FALSE and RestoreStream = FALSE configurations violate
\* this: the start hangs.
AllDone == <>Done

=============================================================================
