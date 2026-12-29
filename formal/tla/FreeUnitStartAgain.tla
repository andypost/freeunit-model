------------------------- MODULE FreeUnitStartAgain -------------------------
(***************************************************************************)
(* A restart of an application while a worker is still starting.  Do the   *)
(* processes come back to "spare" with no request?                         *)
(*                                                                         *)
(* Pin: master ee83fa9d, src/nxt_router.c: nxt_router_app_port_close(),    *)
(* nxt_router_app_port_ready(), nxt_router_app_port_error().  The fix is   *)
(* freeunit#1304 at e992f46f (nxt_router_app_start_again()), merged into  *)
(* master as 177c6a6d.                                                     *)
(*                                                                         *)
(* The restart gives the application a new generation and sends QUIT to    *)
(* the old workers, also to one that is starting.  A replacement starts if *)
(* "spare" is above idle + pending.                                        *)
(* A starting worker of the old generation still counts as pending when an *)
(* old worker exits.  It then ends in one of two ways: it registers        *)
(* (port_ready() quits it and starts a replacement), or it exits without   *)
(* registering (port_error(), which on master starts nothing).             *)
(*                                                                         *)
(* A start can also reach "start_timeout".  Its slot then stops counting   *)
(* as pending, and the router waits for the process: it registers and is   *)
(* quit and replaced, or it exits and port_error() only drops it, also     *)
(* with freeunit#1304.                                                     *)
(*                                                                         *)
(* Switches:                                                               *)
(*   Again  TRUE: port_error() starts a replacement for a start that a     *)
(*          restart ended (freeunit#1304)                                  *)
(*   Late   TRUE: a start of an older generation can reach                 *)
(*          "start_timeout"                                                *)
(*                                                                         *)
(* Left out: requests, other failed starts, the                            *)
(* prototype, max_pending_processes.  "max" too: with no request the       *)
(* processes and starts never exceed "spare", so it cannot bind.  The      *)
(* order of QUIT and the WHOAMI reply is the choice between LateReady and  *)
(* Fail.                                                                   *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS
    Spare, Restarts, Again, Late

ASSUME Again \in BOOLEAN /\ Late \in BOOLEAN

VARIABLES
    old, cur,           \* registered workers of an older and of this generation
    pendOld, pendCur,   \* starts of an older and of this generation
    stuck,              \* older starts past "start_timeout"
    restarts

vars == <<old, cur, pendOld, pendCur, stuck, restarts>>

\* Any state with "spare" processes, some of them still starting.
Init ==
    /\ cur \in 0..Spare /\ pendCur = Spare - cur
    /\ old = 0 /\ pendOld = 0 /\ stuck = 0 /\ restarts = 0

\* Would one more start be made with these counts?  All workers are idle.
Wanted(workers, pending) == Spare > workers + pending

Restart ==
    /\ restarts < Restarts
    /\ restarts' = restarts + 1
    /\ old' = old + cur /\ cur' = 0
    /\ pendOld' = pendOld + pendCur /\ pendCur' = 0
    /\ UNCHANGED stuck

\* nxt_router_app_port_close(): an old worker exits.
Exit ==
    /\ old > 0
    /\ old' = old - 1
    /\ pendCur' = IF Wanted(old - 1 + cur, pendOld + pendCur)
                  THEN pendCur + 1 ELSE pendCur
    /\ UNCHANGED <<cur, pendOld, stuck, restarts>>

\* nxt_router_app_port_ready() for a restarted application: the worker gets
\* QUIT and does not count.
LateReady ==
    /\ pendOld > 0
    /\ pendOld' = pendOld - 1
    /\ pendCur' = IF Wanted(old + cur, pendOld - 1 + pendCur)
                  THEN pendCur + 1 ELSE pendCur
    /\ UNCHANGED <<old, cur, stuck, restarts>>

\* nxt_router_app_port_error(): the worker exits without registering.
Fail ==
    /\ pendOld > 0
    /\ pendOld' = pendOld - 1
    /\ pendCur' = IF Again /\ Wanted(old + cur, pendOld - 1 + pendCur)
                  THEN pendCur + 1 ELSE pendCur
    /\ UNCHANGED <<old, cur, stuck, restarts>>

Ready ==
    /\ pendCur > 0
    /\ pendCur' = pendCur - 1
    /\ cur' = cur + 1
    /\ UNCHANGED <<old, pendOld, stuck, restarts>>

\* "start_timeout": the start no longer counts as pending.
Expire ==
    /\ Late /\ pendOld > 0
    /\ pendOld' = pendOld - 1
    /\ stuck' = stuck + 1
    /\ UNCHANGED <<old, cur, pendCur, restarts>>

\* The expired process registers after all, or it exits.
StuckReady ==
    /\ stuck > 0
    /\ stuck' = stuck - 1
    /\ pendCur' = IF Wanted(old + cur, pendOld + pendCur)
                  THEN pendCur + 1 ELSE pendCur
    /\ UNCHANGED <<old, cur, pendOld, restarts>>

StuckExit ==
    /\ stuck > 0
    /\ stuck' = stuck - 1
    /\ UNCHANGED <<old, cur, pendOld, pendCur, restarts>>

Next ==
    \/ Restart \/ Exit \/ LateReady \/ Fail \/ Ready
    \/ Expire \/ StuckReady \/ StuckExit

\* Each old worker exits, each start ends one way or another.
Spec ==
    /\ Init /\ [][Next]_vars
    /\ WF_vars(Exit) /\ WF_vars(LateReady \/ Fail) /\ WF_vars(Ready)
    /\ WF_vars(StuckReady \/ StuckExit)

\* With no request and no other failure, "spare" new workers come back.
SpareReturns ==
    <>[](cur >= Spare /\ old = 0 /\ pendOld = 0 /\ pendCur = 0 /\ stuck = 0)
=============================================================================
