-------------------------- MODULE FreeUnitPortLife --------------------------
(***************************************************************************)
(* A port of an application process in the router: who holds it, who       *)
(* closes it, and when its memory goes.  Line numbers are of FreeUnit      *)
(* master f4c3d9de9 (2026-12-23), file src/nxt_router.c unless a file is   *)
(* named.                                                                  *)
(*                                                                         *)
(* One process of one application.  It has two ports in the router:        *)
(*   "main"  the main port (id 0), from nxt_router_app_port_ready().       *)
(*   "ctx"   a context port (id not 0) of a second thread                  *)
(*           ("threads" > 1), from nxt_router_new_port_handler() (1781).   *)
(*                                                                         *)
(* The references (port->use_count, nxt_port_use(), src/nxt_port.c:1534):  *)
(*   - rt->ports, the hash of the runtime, holds one of each port          *)
(*     (nxt_runtime_port_add(), src/nxt_runtime.c:2144).                   *)
(*   - app->ports, the list of the application, holds one of the main      *)
(*     port.                                                               *)
(*   - A context port holds one of its main port (1784) until              *)
(*     nxt_port_release() (src/nxt_port.c:262).                            *)
(*   - A holder: a request that took the port at its ACK (7299), or a      *)
(*     message that waits for the socket of the port.                      *)
(* The last drop releases the port: nxt_port_release() takes it out of     *)
(* process->ports and frees its memory.                                    *)
(*                                                                         *)
(* Two fixes of master are in the model, each with a switch.               *)
(*                                                                         *)
(* FreeRemoves (commit 7115a2a6 of freeunit#1145).  nxt_router_free_app()  *)
(* (9880) closes each context port that is still in app->port_hash.        *)
(* Before the fix it then dropped one reference and left the port in       *)
(* rt->ports. That reference was the one of rt->ports, so the hash had an  *)
(* entry of a freed port, and nxt_runtime_port_find() of a later process   *)
(* with the same pid read it (NoStaleEntry).  If the port had a holder,    *)
(* the exit of the process found the port in process->ports, took the      *)
(* entry out and dropped a second reference: the one of the holder         *)
(* (HolderKeeps).  Master calls nxt_runtime_port_remove() (9922), which    *)
(* takes the entry out and drops the reference of the entry.               *)
(*                                                                         *)
(* CloseKeeps (commit 4142fd5e of freeunit#1169).  nxt_port_close()        *)
(* (src/nxt_port.c:158) of a port of an application process no more unmaps *)
(* the queue and no more closes the descriptor.  It sets pair[1] to -1,    *)
(* and nxt_port_release() does the rest at the last drop.  Before the fix  *)
(* a request on an engine thread could be in nxt_port_socket_write2() with *)
(* the queue address and the descriptor that it read before the main       *)
(* thread closed the port (WriteOnLive).                                   *)
(*                                                                         *)
(* The actions:                                                            *)
(*   Take      a holder takes a reference; the port is in app->port_hash.  *)
(*   EngLoad   an engine starts a write on a port that it holds and that   *)
(*             is not closed: it reads port->queue and port->pair[1].      *)
(*   EngWrite  the engine uses what it read.                               *)
(*   Drop      a holder gives its reference back.                          *)
(*   FreeMain  nxt_router_free_app(), first loop (9889): the main port     *)
(*             leaves app->ports and app->port_hash                        *)
(*             (nxt_router_app_get_port_for_quit(), 8159).                 *)
(*   FreeCtx   the second loop (9900): the context port, see FreeRemoves.  *)
(*   ExitCtx, ExitMain                                                     *)
(*             the exit of the process (nxt_process_close_ports(),         *)
(*             src/nxt_process.c:1708): each port that is in               *)
(*             process->ports is closed and nxt_runtime_port_remove() runs *)
(*             for it, the main port last.  The close of a port that the   *)
(*             application still has runs nxt_router_app_port_close()      *)
(*             (8755): the port leaves app->port_hash, and the main port   *)
(*             leaves app->ports (8806).                                   *)
(*                                                                         *)
(* Abstractions:                                                           *)
(*   - One process, one context port, one engine that writes.              *)
(*   - The exit handles the two ports in two steps.  Each other action is  *)
(*     one atomic step.  A drop on a thread that is not port->engine goes  *)
(*     to that engine as a work item (src/nxt_port.c:1518); the model      *)
(*     drops at once.                                                      *)
(*   - A request holds its application, so the application is not freed    *)
(*     while a request holds a port.  The model lets FreeMain run with any *)
(*     holder: the holder is then a message that waits for the socket.     *)
(*   - The QUIT that nxt_router_free_app() sends, the idle lists, the slot *)
(*     counts, rt->port_by_type and the shared port are not in the model.  *)
(*   - The model has no second process.  NoStaleEntry says that rt->ports  *)
(*     has no entry of a freed port; it does not model the lookup that     *)
(*     reads it.                                                           *)
(***************************************************************************)
EXTENDS Integers, FiniteSets

CONSTANTS
    FreeRemoves,    \* TRUE: master.  FALSE: the code before 7115a2a6
    CloseKeeps,     \* TRUE: master.  FALSE: the code before 4142fd5e
    MaxHold         \* holders of one port at a time

ASSUME /\ FreeRemoves \in BOOLEAN
       /\ CloseKeeps \in BOOLEAN
       /\ MaxHold \in Nat

Ports == {"main", "ctx"}

VARIABLES
    uc,         \* uc[p]: port->use_count
    inRt,       \* the ports that have an entry in rt->ports
    inProc,     \* the ports in process->ports
    inApp,      \* the ports in app->port_hash
    chained,    \* TRUE: the main port is in app->ports
    closed,     \* closed[p]: pair[1] is -1
    live,       \* live[p]: the queue is mapped and the descriptor is open
    freed,      \* freed[p]: nxt_port_release() ran
    holds,      \* holds[p]: references of holders
    eng,        \* "idle", or the port that the engine read for a write
    app,        \* "live", "main" (after the first loop), "freed"
    exit,       \* "no", "ctx" (the context port is done), "done"
    bad         \* what a write or a drop touched that was gone

vars == <<uc, inRt, inProc, inApp, chained, closed, live, freed, holds,
          eng, app, exit, bad>>

Init ==
    /\ uc = [p \in Ports |-> IF p = "main" THEN 3 ELSE 1]
    /\ inRt = Ports
    /\ inProc = Ports
    /\ inApp = Ports
    /\ chained = TRUE
    /\ closed = [p \in Ports |-> FALSE]
    /\ live = [p \in Ports |-> TRUE]
    /\ freed = [p \in Ports |-> FALSE]
    /\ holds = [p \in Ports |-> 0]
    /\ eng = "idle"
    /\ app = "live"
    /\ exit = "no"
    /\ bad = {}

\* nxt_port_use(task, port, -1) on the counts u.  The drop from 1 releases
\* the port, and the release of a context port drops its reference of the
\* main port (src/nxt_port.c:369).  A drop from 0 or less releases nothing.
Dec(u, p) ==
    LET u1 == [u EXCEPT ![p] = @ - 1]
    IN  IF p = "ctx" /\ u[p] = 1
           THEN [u1 EXCEPT !["main"] = @ - 1]
           ELSE u1

\* The ports that the new counts u release.
Gone(u) == {p \in Ports : uc[p] > 0 /\ u[p] <= 0}

\* The new counts u and the ports cl that this step closes.
\* nxt_port_release() unlinks the port from its process, unmaps the queue
\* and closes the descriptor.  Before 4142fd5e nxt_port_close() did the
\* last two.
Settle(u, cl) ==
    /\ uc' = u
    /\ freed' = [p \in Ports |-> freed[p] \/ p \in Gone(u)]
    /\ inProc' = inProc \ Gone(u)
    /\ closed' = [p \in Ports |-> closed[p] \/ p \in cl]
    /\ live' = [p \in Ports |->
                   /\ live[p]
                   /\ p \notin Gone(u)
                   /\ (CloseKeeps \/ p \notin cl)]

\* nxt_router_req_headers_ack_handler() finds the port in app->port_hash
\* and takes a reference (7274, 7299).  A message that waits for the socket
\* of the port holds one in the same way.
Take(p) ==
    /\ p \in inApp
    /\ ~freed[p]
    /\ holds[p] < MaxHold
    /\ holds' = [holds EXCEPT ![p] = @ + 1]
    /\ uc' = [uc EXCEPT ![p] = @ + 1]
    /\ UNCHANGED <<inRt, inProc, inApp, chained, closed, live, freed, eng,
                   app, exit, bad>>

\* An engine starts nxt_port_socket_write2() on a port that a request of it
\* holds.  A closed port fails the write at once.
EngLoad(p) ==
    /\ eng = "idle"
    /\ holds[p] > 0
    /\ ~closed[p]
    /\ eng' = p
    /\ UNCHANGED <<uc, inRt, inProc, inApp, chained, closed, live, freed,
                   holds, app, exit, bad>>

\* The engine writes to the queue and to the descriptor that it read.
EngWrite ==
    /\ eng # "idle"
    /\ bad' = bad \cup (IF freed[eng] THEN {"freed"} ELSE {})
                  \cup (IF ~live[eng] THEN {"unmapped"} ELSE {})
    /\ eng' = "idle"
    /\ UNCHANGED <<uc, inRt, inProc, inApp, chained, closed, live, freed,
                   holds, app, exit>>

\* A holder gives its reference back: the request ends, or the message
\* went out.
Drop(p) ==
    /\ holds[p] > 0
    /\ eng # p
    /\ holds' = [holds EXCEPT ![p] = @ - 1]
    /\ bad' = bad \cup (IF freed[p] THEN {"freed"} ELSE {})
    /\ Settle(Dec(uc, p), {})
    /\ UNCHANGED <<inRt, inApp, chained, eng, app, exit>>

\* nxt_router_free_app(), the first loop (9889-9896): a main port that is
\* in app->ports leaves it and app->port_hash, and the reference of
\* app->ports is dropped.
FreeMain ==
    /\ app = "live"
    /\ app' = "main"
    /\ IF chained
          THEN /\ chained' = FALSE
               /\ inApp' = inApp \ {"main"}
               /\ Settle(Dec(uc, "main"), {})
          ELSE /\ UNCHANGED <<chained, inApp>>
               /\ Settle(uc, {})
    /\ UNCHANGED <<inRt, holds, eng, exit, bad>>

\* nxt_router_free_app(), the second loop (9900-9923): each port that is
\* still in app->port_hash is closed.  Master then calls
\* nxt_runtime_port_remove() (9922).  Before 7115a2a6 the code dropped one
\* reference and left the entry in rt->ports.
FreeCtx ==
    /\ app = "main"
    /\ app' = "freed"
    /\ inApp' = {}
    /\ IF "ctx" \in inApp
          THEN IF FreeRemoves
                  THEN IF "ctx" \in inRt
                          THEN /\ inRt' = inRt \ {"ctx"}
                               /\ Settle(Dec(uc, "ctx"), {"ctx"})
                          ELSE /\ inRt' = inRt
                               /\ Settle(uc, {"ctx"})
                  ELSE /\ inRt' = inRt
                       /\ Settle(Dec(uc, "ctx"), {"ctx"})
          ELSE /\ inRt' = inRt
               /\ Settle(uc, {})
    /\ UNCHANGED <<chained, holds, eng, exit, bad>>

\* nxt_process_close_ports() for the context port, if it is still in
\* process->ports: nxt_port_close(), then nxt_runtime_port_remove(), which
\* drops a reference only if it finds the entry (src/nxt_runtime.c:2172).
ExitCtx ==
    /\ exit = "no"
    /\ exit' = "ctx"
    /\ IF "ctx" \in inProc
          THEN /\ inApp' = inApp \ {"ctx"}
               /\ inRt' = inRt \ {"ctx"}
               /\ Settle(IF "ctx" \in inRt THEN Dec(uc, "ctx") ELSE uc,
                         {"ctx"})
          ELSE /\ UNCHANGED <<inApp, inRt>>
               /\ Settle(uc, {})
    /\ UNCHANGED <<chained, holds, eng, app, bad>>

\* The same for the main port.  nxt_router_app_port_close() drops the
\* reference of app->ports if the port is still there (8806).
ExitMain ==
    /\ exit = "ctx"
    /\ exit' = "done"
    /\ IF "main" \in inProc
          THEN LET u1 == IF chained /\ ~closed["main"] /\ "main" \in inApp
                            THEN Dec(uc, "main")
                            ELSE uc
                   u2 == IF "main" \in inRt THEN Dec(u1, "main") ELSE u1
               IN  /\ chained' = (chained /\ (closed["main"]
                                              \/ "main" \notin inApp))
                   /\ inApp' = inApp \ {"main"}
                   /\ inRt' = inRt \ {"main"}
                   /\ Settle(u2, {"main"})
          ELSE /\ UNCHANGED <<chained, inApp, inRt>>
               /\ Settle(uc, {})
    /\ UNCHANGED <<holds, eng, app, bad>>

Next ==
    \/ \E p \in Ports : Take(p) \/ EngLoad(p) \/ Drop(p)
    \/ EngWrite
    \/ FreeMain
    \/ FreeCtx
    \/ ExitCtx
    \/ ExitMain

Spec == Init /\ [][Next]_vars

----------------------------------------------------------------------------
TypeOK ==
    /\ uc \in [Ports -> Int]
    /\ inRt \subseteq Ports
    /\ inProc \subseteq Ports
    /\ inApp \subseteq Ports
    /\ chained \in BOOLEAN
    /\ closed \in [Ports -> BOOLEAN]
    /\ live \in [Ports -> BOOLEAN]
    /\ freed \in [Ports -> BOOLEAN]
    /\ holds \in [Ports -> 0..MaxHold]
    /\ eng \in Ports \cup {"idle"}
    /\ app \in {"live", "main", "freed"}
    /\ exit \in {"no", "ctx", "done"}
    /\ bad \subseteq {"freed", "unmapped"}

\* rt->ports has no entry of a freed port.  nxt_runtime_port_find() of a
\* later process with the same pid reads the entries.
NoStaleEntry == \A p \in inRt : ~freed[p]

\* A port that has a holder is not freed.
HolderKeeps == \A p \in Ports : holds[p] > 0 => ~freed[p]

\* A write uses a mapped queue and an open descriptor, and no write and no
\* drop touches a freed port.
WriteOnLive == bad = {}

\* The count of a port is the number of its references.
Refs(p) ==
    (IF p \in inRt THEN 1 ELSE 0) + holds[p]
    + (IF p = "main" /\ chained THEN 1 ELSE 0)
    + (IF p = "main" /\ ~freed["ctx"] THEN 1 ELSE 0)

RefsMatch == \A p \in Ports : ~freed[p] => uc[p] = Refs(p)

\* A freed port is in no table.
FreedIsOut == \A p \in Ports : freed[p] => p \notin inProc \cup inApp

\* When the application is freed, the process exited and no holder is
\* left, the two ports are freed.
NoLeak ==
    (app = "freed" /\ exit = "done" /\ \A p \in Ports : holds[p] = 0)
        => \A p \in Ports : freed[p]
============================================================================
