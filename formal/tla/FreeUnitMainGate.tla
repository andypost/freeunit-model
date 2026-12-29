------------------------- MODULE FreeUnitMainGate -------------------------
(* The main process hears of a prototype's exit (SIGCHLD) apart from the   *)
(* port messages, so it can reap the prototype P before it reads what P    *)
(* and its worker W sent.  A record keeps its ports while something holds  *)
(* a reference to one (nxt_port_release() unlinks it), and until then      *)
(* nxt_main_process_live() still finds it.                                 *)
(*                                                                         *)
(* Fix: "none"   master before freeunit#1305                               *)
(*      "broad"  every message of a reaped prototype is dropped            *)
(*      "narrow" freeunit#1305: only one that would be refused as "not a   *)
(*               child" is dropped                                         *)
(*                                                                         *)
(* Assumptions: P exits only after it reported that W is gone.  P's record *)
(* stays while a WHOAMI read late has put W under it.  This is a limit of  *)
(* the model: nxt_runtime_process_free() only unlinks the children.        *)
(* A WHOAMI read after P's record is gone changes nothing here; main logs  *)
(* "parent process not found" then, which NoFalseAlert does not cover.     *)
(*                                                                         *)
(* mw = "gone" means that main has started to remove W: it closes the      *)
(* ports.  The record goes with the last reference to a port, which the    *)
(* model leaves out and assumes to happen.                                 *)
EXTENDS Naturals, Sequences

CONSTANT Fix

ASSUME Fix \in {"none", "broad", "narrow"}

VARIABLES w,      \* the worker process: "new", "run", "dead"
          p,      \* the prototype process: "run", "dead"
          queue,  \* messages to main, in the order of the socket
          mp,     \* main's record of P: "live", "reaped", "gone"
          mw,     \* main's record of W: "none", "child", "orphan", "gone"
          alert   \* main refused a message of a correct prototype

vars == <<w, p, queue, mp, mw, alert>>

Sent(m) == queue' = Append(queue, m)

Init ==
    /\ w = "new" /\ p = "run" /\ queue = <<>>
    /\ mp = "live" /\ mw = "none" /\ alert = FALSE

WhoAmI ==
    /\ w = "new" /\ p = "run"
    /\ w' = "run" /\ Sent("whoami")
    /\ UNCHANGED <<p, mp, mw, alert>>

NewPort ==
    /\ w = "run" /\ p = "run"
    /\ mw = "child"    \* W waits for the WHOAMI reply before it reports ready
    /\ \A i \in 1..Len(queue) : queue[i] # "newport"
    /\ Sent("newport")
    /\ UNCHANGED <<w, p, mp, mw, alert>>

WorkerExit ==    \* P reaps W and reports it
    /\ w = "run" /\ p = "run"
    /\ w' = "dead" /\ Sent("removepid")
    /\ UNCHANGED <<p, mp, mw, alert>>

ProtoExit ==
    /\ p = "run" /\ w = "dead"
    /\ p' = "dead"
    /\ UNCHANGED <<w, queue, mp, mw, alert>>

Sigchld ==
    /\ p = "dead" /\ mp = "live"
    /\ mp' \in {"reaped", "gone"}
    /\ IF mw = "child" THEN mw' \in {"orphan", "gone"} ELSE UNCHANGED mw
    /\ UNCHANGED <<w, p, queue, alert>>

ReleaseProto ==
    /\ mp = "reaped" /\ mp' = "gone"
    /\ mw # "child"
    /\ UNCHANGED <<w, p, queue, mw, alert>>

ReleaseWorker ==
    /\ mw = "orphan" /\ mw' = "gone"
    /\ UNCHANGED <<w, p, queue, mp, alert>>

ReadWhoAmI ==    \* finds the parent's record, reaped or not
    /\ queue # <<>> /\ Head(queue) = "whoami"
    /\ queue' = Tail(queue)
    /\ mw' = IF mp = "gone" THEN mw ELSE "child"
    /\ UNCHANGED <<w, p, mp, alert>>

(* nxt_main_gate_handler(): NEW_PORT and REMOVE_PID of P about W. *)
ReadGate ==
    /\ queue # <<>> /\ Head(queue) \in {"newport", "removepid"}
    /\ queue' = Tail(queue)
    /\ CASE mp = "gone" \/ (Fix = "broad" /\ mp = "reaped") ->
                 UNCHANGED <<mw, alert>>
         [] mp # "gone" /\ ~(Fix = "broad" /\ mp = "reaped") /\ mw = "child" ->
                 /\ mw' = IF Head(queue) = "removepid" THEN "gone" ELSE mw
                 /\ UNCHANGED alert
         [] OTHER ->    \* W is not a child of P
                 /\ alert' = (alert \/ (mw = "orphan"
                                        /\ ~(Fix = "narrow" /\ mp = "reaped")))
                 /\ UNCHANGED mw
    /\ UNCHANGED <<w, p, mp>>

Next ==
    \/ WhoAmI \/ NewPort \/ WorkerExit \/ ProtoExit \/ Sigchld
    \/ ReleaseProto \/ ReleaseWorker \/ ReadWhoAmI \/ ReadGate

Spec == Init /\ [][Next]_vars

NoFalseAlert == ~alert

(* Once all is read, main has started to remove every such worker. *)
NoLeftover == (queue = <<>> /\ mp # "live") => mw # "child"

=============================================================================
