-------------------------- MODULE FreeUnitController --------------------------
(***************************************************************************)
(* The controller and the router at start: the port announcement and     *)
(* PROCESS_READY.                                                          *)
(*                                                                         *)
(* C revision: freeunit master 5e2df4d0312a1388e632c452251705fa430f148e   *)
(* (2026-12-24).  Code was read, not run.                                  *)
(*                                                                         *)
(* The mechanism.  Main announces the router port to every peer in the    *)
(* send matrix, the controller among them (nxt_port_send_new_port(),      *)
(* src/nxt_port.c:525; a failed write to a peer that is not the router   *)
(* is only logged, src/nxt_port.c:558-562).  The router greets the       *)
(* controller with PROCESS_READY at its start if it knows the           *)
(* controller port, and again on every NEW_PORT of the controller       *)
(* (nxt_router_greet_controller(), src/nxt_router.c:785-789, called      *)
(* from src/nxt_router.c:1715-1717; the return value of the write is     *)
(* not checked).  The controller port reaching the router is therefore  *)
(* a third losable half: without it no greeting is ever sent.            *)
(*                                                                         *)
(* The controller sends the configuration when it has both halves, in    *)
(* either order: the NEW_PORT handler returns unless the port is the     *)
(* router and the ready flag is set                                       *)
(* (nxt_controller_process_new_port_handler(),                            *)
(* src/nxt_controller.c:710-717), and the PROCESS_READY handler sets     *)
(* the flag and sends only if the router port is already known           *)
(* (nxt_controller_router_ready_handler(), src/nxt_controller.c:803-809).*)
(* Sending the configuration is what opens the control API:              *)
(* nxt_controller_send_current_conf() ends in nxt_controller_listen()    *)
(* (src/nxt_controller.c:768), or the init reply does                     *)
(* (src/nxt_controller.c:954-956).                                        *)
(*                                                                         *)
(* The gap.  No half is re-sent on a timer and no timer watches the set. *)
(* The consequence depends on the generation: at the first start the     *)
(* control API never opens; after a router restart it is already open    *)
(* (nxt_controller_listening stays 1) but the new router has no          *)
(* configuration, so sites do not answer and changes wait.               *)
(* If the announcement is lost (a truncated NEW_PORT creates no port:   *)
(* nxt_port_new_port_handler() leaves msg->u.new_port NULL,               *)
(* src/nxt_port.c:666, and the controller handler returns at             *)
(* src/nxt_controller.c:710) or the greeting is lost, the other half     *)
(* arrives, its condition fails, and nothing ever retries: the router    *)
(* is alive, the controller waits for ever and the control API never     *)
(* listens.  Loss of either message is symmetric.  PR #1232 does not     *)
(* close this: the announcement to the controller has stream 0 and its   *)
(* recipient is not the router, so no refusal is sent.                    *)
(*                                                                         *)
(* A duplicate greeting is not guarded either, although no path in the   *)
(* current code produces one by itself: this is protection against a     *)
(* future retransmit, not a defect of the current code. the ready handler calls   *)
(* nxt_controller_send_current_conf() whenever the port is known, with   *)
(* no check of nxt_controller_waiting_init_conf or                        *)
(* nxt_controller_listening (src/nxt_controller.c:805-809).  No current  *)
(* path produces a duplicate greeting by itself, so a duplicate needs a  *)
(* retransmit or a forged message; the model keeps it as an environment  *)
(* switch, as protection against a future retransmit.                     *)
(*                                                                         *)
(* The fix variant is Watchdog: when exactly one half is present, a      *)
(* timer re-asks for the missing half (main re-announces the port, or    *)
(* the router re-greets).  DuplicateGuard is the one-line check that     *)
(* the configuration of this router generation was not sent yet.         *)
(*                                                                         *)
(* Abstractions: one controller, up to MaxRouters router generations.    *)
(* The controller can also learn the router port at fork(), with no      *)
(* message, if the router is already READY                               *)
(* (nxt_process_child_fixup(), src/nxt_process.c:421-427 removes the     *)
(* not-ready ones); the model starts before that and keeps the message   *)
(* path, which is the losable one.    *)
(* one configuration.  The content of the configuration, its apply and   *)
(* rollback, and the RPC reply are not modeled; SendConf is the moment   *)
(* the controller commits to sending, Listen follows it.  A router death *)
(* resets the ready flag (nxt_controller_remove_pid_handler(),           *)
(* src/nxt_controller.c:829-831) and, in the model, the known port.      *)
(***************************************************************************)
EXTENDS Integers, TLC

CONSTANTS
    MaxRouters,     \* router generations in the workload
    Loss,           \* a NEW_PORT or PROCESS_READY can be lost
    Watchdog,       \* fix: a timer re-asks for the missing half
    Duplicate,      \* the environment can deliver a half twice
    DuplicateGuard  \* fix: send the configuration once per generation

ASSUME
    /\ MaxRouters \in Nat \ {0}
    /\ {Loss, Watchdog, Duplicate, DuplicateGuard} \subseteq BOOLEAN

VARIABLES
    gen,        \* router generation, 1..MaxRouters
    alive,      \* the router of this generation is alive
    announce,   \* NEW_PORT to the controller: "none", "flight", "done",
                \*   "lost"
    greet,      \* PROCESS_READY to the controller, same values; sent
                \*   only once the router knows the controller port
    ctrl,       \* NEW_PORT of the controller to the router, same values
    portKnown,  \* controller: rt->port_by_type[NXT_PROCESS_ROUTER] set
    ready,      \* controller: nxt_controller_router_ready
    sent,       \* configurations sent for this generation
    sentTotal,  \* configurations sent over all generations
    listening,  \* controller: nxt_controller_listening
    pending,    \* a half just arrived and both are present: the handler
                \*   calls nxt_controller_send_current_conf()
    dupUsed,    \* the one duplicate of the workload was delivered
    reaskedA,   \* the announcement was re-asked by the watchdog; a
                \*   re-asked half is not lost again (bounded loss)
    reaskedG,   \* same for the greeting
    reaskedC    \* same for the controller port announcement

vars == <<gen, alive, announce, greet, ctrl, portKnown, ready, sent, sentTotal,
          listening, pending, dupUsed, reaskedA, reaskedG, reaskedC>>

-----------------------------------------------------------------------------
TypeOK ==
    /\ gen \in 1..MaxRouters
    /\ alive \in BOOLEAN
    /\ announce \in {"none", "flight", "done", "lost"}
    /\ greet \in {"none", "flight", "done", "lost"}
    /\ ctrl \in {"flight", "done", "lost"}
    /\ portKnown \in BOOLEAN
    /\ ready \in BOOLEAN
    /\ sent \in 0..3
    /\ sentTotal \in 0..(3 * MaxRouters)
    /\ listening \in BOOLEAN
    /\ pending \in BOOLEAN
    /\ dupUsed \in BOOLEAN
    /\ reaskedA \in BOOLEAN
    /\ reaskedG \in BOOLEAN
    /\ reaskedC \in BOOLEAN

Init ==
    /\ gen = 1
    /\ alive = TRUE
    /\ announce = "flight"
    /\ greet = "none"
    /\ ctrl = "flight"
    /\ portKnown = FALSE
    /\ ready = FALSE
    /\ sent = 0
    /\ sentTotal = 0
    /\ listening = FALSE
    /\ pending = FALSE
    /\ dupUsed = FALSE
    /\ reaskedA = FALSE
    /\ reaskedG = FALSE
    /\ reaskedC = FALSE

-----------------------------------------------------------------------------
\* The controller port reaches the router: the router greets at once
\* (src/nxt_router.c:1715-1717).  A restarted controller is announced
\* again, so this is also the exit from a lost greeting.
DeliverCtrl ==
    /\ alive
    /\ ctrl = "flight"
    /\ ctrl' = "done"
    /\ greet' = IF greet = "none" THEN "flight" ELSE greet
    /\ UNCHANGED <<gen, alive, announce, portKnown, ready, sent, sentTotal,
                   listening, pending, dupUsed, reaskedA, reaskedG, reaskedC>>

LoseCtrl ==
    /\ Loss
    /\ ~reaskedC
    /\ alive
    /\ ctrl = "flight"
    /\ ctrl' = "lost"
    /\ UNCHANGED <<gen, alive, announce, greet, portKnown, ready, sent,
                   sentTotal, listening, pending, dupUsed, reaskedA,
                   reaskedG, reaskedC>>

\* Delivery of the announcement: the controller learns the router port.
\* If the ready flag is already set, SendConf below becomes enabled, as
\* in nxt_controller_process_new_port_handler().
DeliverAnnounce ==
    /\ alive
    /\ announce = "flight"
    /\ announce' = "done"
    /\ portKnown' = TRUE
    /\ pending' = ready
    /\ UNCHANGED <<gen, alive, greet, ready, sent, sentTotal, listening,
                   dupUsed, reaskedA, reaskedG, ctrl, reaskedC>>

\* Delivery of the greeting: nxt_controller_router_ready_handler().
DeliverGreet ==
    /\ alive
    /\ greet = "flight"
    /\ greet' = "done"
    /\ ready' = TRUE
    /\ pending' = portKnown
    /\ UNCHANGED <<gen, alive, announce, portKnown, sent, sentTotal,
                   listening, dupUsed, reaskedA, reaskedG, ctrl, reaskedC>>

\* Loss: a truncated NEW_PORT creates no port, a failed greeting write is
\* not checked.  Nothing in C re-sends either message.
LoseAnnounce ==
    /\ Loss
    /\ ~reaskedA
    /\ alive
    /\ announce = "flight"
    /\ announce' = "lost"
    /\ UNCHANGED <<gen, alive, greet, portKnown, ready, sent, sentTotal,
                   listening, pending, dupUsed, reaskedA, reaskedG, ctrl, reaskedC>>

LoseGreet ==
    /\ Loss
    /\ ~reaskedG
    /\ alive
    /\ greet = "flight"
    /\ greet' = "lost"
    /\ UNCHANGED <<gen, alive, announce, portKnown, ready, sent,
                   sentTotal, listening, pending, dupUsed, reaskedA, reaskedG, ctrl, reaskedC>>

\* A duplicate half arrives again.  For the greeting this re-enters the
\* ready handler; for the announcement the port already exists and the
\* handler still runs its ready check.
DuplicateGreet ==
    /\ Duplicate
    /\ alive
    /\ greet = "done"
    /\ sent >= 1
    /\ ~dupUsed
    /\ dupUsed' = TRUE
    /\ greet' = "flight"
    /\ UNCHANGED <<gen, alive, announce, portKnown, ready, sent,
                   sentTotal, listening, pending, reaskedA, reaskedG, ctrl, reaskedC>>

DuplicateAnnounce ==
    /\ Duplicate
    /\ alive
    /\ announce = "done"
    /\ sent >= 1
    /\ ~dupUsed
    /\ dupUsed' = TRUE
    /\ announce' = "flight"
    /\ UNCHANGED <<gen, alive, greet, portKnown, ready, sent, sentTotal,
                   listening, pending, reaskedA, reaskedG, ctrl, reaskedC>>

-----------------------------------------------------------------------------
\* Both halves present: nxt_controller_send_current_conf().  Without
\* DuplicateGuard a duplicate half sends the configuration again.
SendConf ==
    /\ alive
    /\ portKnown
    /\ ready
    /\ pending
    /\ (DuplicateGuard => sent = 0)
    /\ sent < 3
    /\ sent' = sent + 1
    /\ sentTotal' = sentTotal + 1
    /\ listening' = TRUE
    /\ pending' = FALSE
    /\ UNCHANGED <<gen, alive, announce, greet, portKnown, ready, dupUsed, reaskedA, reaskedG, ctrl, reaskedC>>

\* The fix: a half is lost, a timer re-asks.  Both halves lost is the
\* same timer firing twice.
\* Main re-announces the port or the router re-greets; the missing half
\* is put back in flight.  The price is a timer in the controller and a
\* re-announce path that must name the current router generation.
WatchdogReask ==
    /\ Watchdog
    /\ alive
    /\ sent = 0
    /\ \/ /\ announce = "lost"
          /\ announce' = "flight" /\ reaskedA' = TRUE
          /\ UNCHANGED <<greet, reaskedG, ctrl, reaskedC>>
       \/ /\ greet = "lost"
          /\ greet' = "flight" /\ reaskedG' = TRUE
          /\ UNCHANGED <<announce, reaskedA, ctrl, reaskedC>>
       \/ /\ ctrl = "lost"
          /\ ctrl' = "flight" /\ reaskedC' = TRUE
          /\ UNCHANGED <<announce, greet, reaskedA, reaskedG>>
    /\ UNCHANGED <<gen, alive, portKnown, ready, sent, sentTotal,
                   listening, pending, dupUsed>>

\* With DuplicateGuard the handler of a duplicate half returns without
\* sending: the pending trigger is dropped, not left armed.
DropPending ==
    /\ DuplicateGuard
    /\ pending
    /\ sent >= 1
    /\ pending' = FALSE
    /\ UNCHANGED <<gen, alive, announce, greet, portKnown, ready, sent,
                   sentTotal, listening, dupUsed, reaskedA, reaskedG, ctrl, reaskedC>>

-----------------------------------------------------------------------------
\* The router dies.  REMOVE_PID clears the ready flag; main starts a new
\* router, which is announced and greets again.
RouterDies ==
    /\ alive
    /\ gen < MaxRouters
    /\ alive' = FALSE
    /\ ready' = FALSE
    /\ portKnown' = FALSE
    /\ pending' = FALSE /\ UNCHANGED <<gen, announce, greet, sent, sentTotal, listening, dupUsed, reaskedA, reaskedG, ctrl, reaskedC>>

RouterRestarts ==
    /\ ~alive
    /\ gen < MaxRouters
    /\ gen' = gen + 1
    /\ alive' = TRUE
    /\ announce' = "flight"
    /\ greet' = "none"
    /\ ctrl' = "flight"
    /\ portKnown' = FALSE
    /\ ready' = FALSE
    /\ sent' = 0
    /\ pending' = FALSE
    /\ dupUsed' = FALSE
    /\ reaskedA' = FALSE
    /\ reaskedG' = FALSE
    /\ reaskedC' = FALSE
    /\ UNCHANGED <<sentTotal, listening>>

-----------------------------------------------------------------------------
Done ==
    /\ alive
    /\ sent >= 1
    /\ listening
    /\ announce = "done"
    /\ greet = "done"
    /\ ctrl = "done"
    /\ ~pending
    /\ (~Duplicate \/ dupUsed)

Terminated == Done /\ UNCHANGED vars

Next ==
    \/ DeliverCtrl \/ LoseCtrl
    \/ DeliverAnnounce \/ DeliverGreet
    \/ LoseAnnounce \/ LoseGreet
    \/ DuplicateGreet \/ DuplicateAnnounce
    \/ SendConf \/ WatchdogReask \/ DropPending
    \/ RouterDies \/ RouterRestarts
    \/ Terminated

Spec == Init /\ [][Next]_vars

FairSpec == Spec /\ WF_vars(Next)

-----------------------------------------------------------------------------
(***************************************************************************)
(* Properties.                                                             *)
(***************************************************************************)

\* The configuration of one router generation is sent at most once.
ConfOncePerGen == sent <= 1

\* No configuration without both halves, and no listening before it.
NoConfWithoutBoth ==
    /\ (alive /\ sent >= 1) => (portKnown /\ ready)
    /\ listening => sentTotal >= 1

\* No state where the router is alive, one half is lost, the other is in,
\* and nothing can ever move: that is the hang, as a safety property.
\* The third disjunct is the third half: the controller port never
\* reached the router (ctrl = "lost"), so no greeting was ever sent
\* (greet = "none"), while the announcement is in.  AllDone alone saw
\* that state before; NoStuckHalf now names it too.
\* With Loss and no Watchdog the model reaches it; the watchdog removes
\* it because WatchdogReask is enabled there.
NoStuckHalf ==
    ~Watchdog =>
    ~(alive /\ sent = 0
      /\ ((announce = "lost" /\ greet = "done")
          \/ (greet = "lost" /\ announce = "done")
          \/ (ctrl = "lost" /\ announce = "done" /\ greet = "none")))

\* Under fairness the configuration is sent, the control API listens and
\* the last generation stays done.
\* Loss without Watchdog violates this: the controller waits for ever.
AllDone == <>[]Done

=============================================================================
