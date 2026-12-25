--------------------------- MODULE FreeUnitConfig ---------------------------
(***************************************************************************)
(* One configuration change through the control plane, at FreeUnit master  *)
(* e752b88a.  A PUT goes to the controller.  The controller sends the      *)
(* configuration to the router.  The router asks main for each new listen  *)
(* socket and answers.  Then the controller sends it to main to be stored, *)
(* and answers the client.  The controller can die at any step; main       *)
(* starts a new one.                                                       *)
(*                                                                         *)
(* Steps and C functions (function names, not lines):                      *)
(*   Send       nxt_controller_process_config, nxt_controller_conf_send    *)
(*   RtrRecv    nxt_router_conf_data_handler (one apply at a time; a       *)
(*              configuration that arrives meanwhile waits, newest only)   *)
(*   Deferred   nxt_router_conf_deferred_handler                           *)
(*   Listen     nxt_router_listen_socket_rpc_create,                       *)
(*              nxt_main_port_socket_handler, nxt_main_listening_socket    *)
(*   Commit     nxt_router_conf_apply, nxt_router_listen_socket_release    *)
(*   Rollback   nxt_router_conf_error                                      *)
(*   Applied    nxt_controller_conf_handler, nxt_controller_conf_store     *)
(*   Store      nxt_main_port_conf_store_handler, nxt_main_store_exited    *)
(*   Restart    nxt_controller_prefork, nxt_controller_send_current_conf,  *)
(*              nxt_main_process_sigchld_handler (waits for the store)     *)
(*   InitDone   nxt_controller_conf_init_handler                           *)
(*                                                                         *)
(* A configuration is the number of the client that sent it (0 is the      *)
(* default, empty one).  Its content is its set of listeners, Listeners.   *)
(*                                                                         *)
(* Not modeled: a router or main restart, partial updates (every PUT       *)
(* replaces the whole configuration), applications, certificates, njs      *)
(* modules, engines and draining listeners, the control connection         *)
(* itself, port message loss and allocation failures.  A bind fails only   *)
(* when another program holds the address.  The controller and the router  *)
(* channels are FIFOs.                                                     *)
(*                                                                         *)
(* Switches.  TRUE is master.                                              *)
(*   AnswerAfterStore  the 200 waits for the store (freeunit#698)          *)
(*   StoreWait         a new controller starts only when no store runs     *)
(*   DeferBusy         a configuration that arrives during an apply        *)
(*                     waits; FALSE answers it with an error               *)
(*   DeferredFirst     a new configuration does not overtake a waiting one *)
(*   UnlinkOnRollback  a failed apply removes the files of its new Unix    *)
(*                     sockets (bb2e3ac3)                                  *)
(***************************************************************************)
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS
    Clients,            \* 1..n, each sends one PUT
    Addr,               \* listen addresses
    Unix,               \* the addresses that are Unix sockets
    Listeners,          \* [0..n -> SUBSET Addr]
    MaxCrashes,         \* controller deaths
    MaxStoreFails,      \* failed stores
    Squat,              \* addresses that another program can take
    AnswerAfterStore, StoreWait, DeferBusy, DeferredFirst, UnlinkOnRollback

\* For the configuration files: 1 listens on the TCP address, 2 also on the Unix
\* socket.
ListenersMC == [c \in Clients \cup {0} |->
                  CASE c = 1 -> {"a"} [] c = 2 -> {"a", "u"} [] OTHER -> {}]

\* 2 does not listen on the TCP address, so another program can take it.
ListenersMove == [c \in Clients \cup {0} |->
                    CASE c = 1 -> {"a"} [] c = 2 -> {"u"} [] OTHER -> {}]

ASSUME /\ Listeners \in [Clients \cup {0} -> SUBSET Addr]
       /\ Unix \subseteq Addr /\ Squat \subseteq Addr \ Unix

VARIABLES
    disk,       \* configuration in conf.json
    ctl,        \* the controller: gen, up, phase, conf, req, pend
    waiting,    \* PUT requests that wait in the controller
    sent,       \* clients that have sent their PUT
    answer,     \* per client: "none", "200", "apply", "store", "lost"
    toRtr,      \* configurations on the way to the router
    toCtl,      \* router and store answers on the way to the controller
    run,        \* configuration that the router runs
    app,        \* the apply in progress
    def,        \* the configuration that waits in the router
    socks,      \* addresses that the router holds
    files,      \* Unix socket files
    taken,      \* addresses that another program holds
    job,        \* the store child of main
    crashes, fails,
    onDisk,     \* ghost: configurations that reached the disk
    split       \* ghost: an initial apply of a restarted controller failed

vars == <<disk, ctl, waiting, sent, answer, toRtr, toCtl, run, app, def,
          socks, files, taken, job, crashes, fails, onDisk, split>>

NoApp == [on |-> FALSE]
NoMsg == [conf |-> 0, gen |-> 0, on |-> FALSE]
NoJob == [on |-> FALSE]

Init ==
    /\ disk = 0
    /\ ctl = [gen |-> 1, up |-> TRUE, phase |-> "idle", conf |-> 0, req |-> 0]
    /\ waiting = <<>> /\ sent = {}
    /\ answer = [c \in Clients |-> "none"]
    /\ toRtr = <<>> /\ toCtl = <<>>
    /\ run = 0 /\ app = NoApp /\ def = NoMsg
    /\ socks = {} /\ files = {} /\ taken = {}
    /\ job = NoJob /\ crashes = 0 /\ fails = 0 /\ onDisk = {0} /\ split = FALSE

Reply(gen, kind) == [gen |-> gen, kind |-> kind]

(* The controller.  "req" is the client whose PUT it works on. *)

Put(c) ==
    /\ c \notin sent /\ ctl.up
    /\ sent' = sent \cup {c}
    /\ waiting' = Append(waiting, c)
    /\ UNCHANGED <<disk, ctl, answer, toRtr, toCtl, run, app, def, socks,
                   files, taken, job, crashes, fails, onDisk, split>>

Send ==
    /\ ctl.up /\ ctl.phase = "idle" /\ waiting # <<>>
    /\ LET c == Head(waiting) IN
       /\ ctl' = [ctl EXCEPT !.phase = "apply", !.req = c]
       /\ toRtr' = Append(toRtr, [conf |-> c, gen |-> ctl.gen, on |-> TRUE])
    /\ waiting' = Tail(waiting)
    /\ UNCHANGED <<disk, sent, answer, toCtl, run, app, def, socks, files,
                   taken, job, crashes, fails, onDisk, split>>

(* The router. *)

Start(m) == [on |-> TRUE, conf |-> m.conf, gen |-> m.gen,
             todo |-> Listeners[m.conf] \ socks, made |-> {}]

RtrRecv ==
    /\ toRtr # <<>>
    /\ toRtr' = Tail(toRtr)
    /\ LET m == Head(toRtr) IN
       IF app.on \/ (DeferredFirst /\ def.on)
       THEN IF DeferBusy
            THEN /\ def' = m
                 /\ toCtl' = IF def.on
                             THEN Append(toCtl, Reply(def.gen, "error"))
                             ELSE toCtl
                 /\ UNCHANGED app
            ELSE /\ toCtl' = Append(toCtl, Reply(m.gen, "error"))
                 /\ UNCHANGED <<app, def>>
       ELSE /\ app' = Start(m)
            /\ UNCHANGED <<def, toCtl>>
    /\ UNCHANGED <<disk, ctl, waiting, sent, answer, run, socks, files, taken,
                   job, crashes, fails, onDisk, split>>

Deferred ==
    /\ ~app.on /\ def.on
    /\ app' = Start(def) /\ def' = NoMsg
    /\ UNCHANGED <<disk, ctl, waiting, sent, answer, toRtr, toCtl, run, socks,
                   files, taken, job, crashes, fails, onDisk, split>>

Rollback ==
    /\ socks' = socks \ app.made
    /\ files' = IF UnlinkOnRollback THEN files \ app.made ELSE files
    /\ app' = NoApp
    /\ toCtl' = Append(toCtl, Reply(app.gen, "error"))
    /\ UNCHANGED run

Listen ==
    /\ app.on /\ app.todo # {}
    /\ \E a \in app.todo :
       IF a \in taken
       THEN Rollback
       ELSE /\ socks' = socks \cup {a}
            /\ files' = IF a \in Unix THEN files \cup {a} ELSE files
            /\ app' = [app EXCEPT !.todo = @ \ {a}, !.made = @ \cup {a}]
            /\ UNCHANGED <<run, toCtl>>
    /\ UNCHANGED <<disk, ctl, waiting, sent, answer, toRtr, def, taken, job,
                   crashes, fails, onDisk, split>>

Commit ==
    /\ app.on /\ app.todo = {}
    /\ run' = app.conf
    /\ socks' = socks \cap Listeners[app.conf]
    /\ files' = files \ (socks \ Listeners[app.conf])
    /\ app' = NoApp
    /\ toCtl' = Append(toCtl, Reply(app.gen, "ready"))
    /\ UNCHANGED <<disk, ctl, waiting, sent, answer, toRtr, def, taken, job,
                   crashes, fails, onDisk, split>>

(* The answers.  One to a controller that died is dropped. *)

Drop ==
    /\ toCtl # <<>> /\ Head(toCtl).gen # ctl.gen
    /\ toCtl' = Tail(toCtl)
    /\ UNCHANGED <<disk, ctl, waiting, sent, answer, toRtr, run, app, def,
                   socks, files, taken, job, crashes, fails, onDisk, split>>

Mine == toCtl # <<>> /\ Head(toCtl).gen = ctl.gen /\ ctl.up

Applied ==
    /\ Mine /\ ctl.phase = "apply"
    /\ toCtl' = Tail(toCtl)
    /\ IF Head(toCtl).kind = "ready"
       THEN /\ ctl' = [ctl EXCEPT !.phase = "store", !.conf = ctl.req]
            /\ job' = [on |-> TRUE, conf |-> ctl.req, gen |-> ctl.gen]
            /\ answer' = IF AnswerAfterStore THEN answer
                         ELSE [answer EXCEPT ![ctl.req] = "200"]
       ELSE /\ ctl' = [ctl EXCEPT !.phase = "idle", !.req = 0]
            /\ answer' = [answer EXCEPT ![ctl.req] = "apply"]
            /\ UNCHANGED job
    /\ UNCHANGED <<disk, waiting, sent, toRtr, run, app, def, socks, files,
                   taken, crashes, fails, onDisk, split>>

Store ==
    /\ job.on
    /\ \/ /\ disk' = job.conf /\ onDisk' = onDisk \cup {job.conf}
          /\ toCtl' = Append(toCtl, Reply(job.gen, "stored"))
          /\ UNCHANGED fails
       \/ /\ fails < MaxStoreFails /\ fails' = fails + 1
          /\ toCtl' = Append(toCtl, Reply(job.gen, "failed"))
          /\ UNCHANGED <<disk, onDisk>>
    /\ job' = NoJob
    /\ UNCHANGED <<ctl, waiting, sent, answer, toRtr, run, app, def, socks,
                   files, taken, crashes, split>>

Stored ==
    /\ Mine /\ ctl.phase = "store"
    /\ toCtl' = Tail(toCtl)
    /\ answer' = IF answer[ctl.req] # "none" THEN answer
                 ELSE [answer EXCEPT ![ctl.req] =
                          IF Head(toCtl).kind = "stored" THEN "200"
                          ELSE "store"]
    /\ ctl' = [ctl EXCEPT !.phase = "idle", !.req = 0]
    /\ UNCHANGED <<disk, waiting, sent, toRtr, run, app, def, socks, files,
                   taken, job, crashes, fails, onDisk, split>>

(* The controller dies.  Its clients lose their connections. *)

Crash ==
    /\ ctl.up /\ crashes < MaxCrashes
    /\ crashes' = crashes + 1
    /\ ctl' = [ctl EXCEPT !.up = FALSE, !.phase = "down", !.req = 0,
                          !.gen = @ + 1]
    /\ answer' = [c \in Clients |->
                    IF c \in sent /\ answer[c] = "none" THEN "lost"
                    ELSE answer[c]]
    /\ waiting' = <<>>
    /\ UNCHANGED <<disk, sent, toRtr, toCtl, run, app, def, socks, files,
                   taken, job, fails, onDisk, split>>

Restart ==
    /\ ~ctl.up /\ (StoreWait => ~job.on)
    /\ ctl' = [ctl EXCEPT !.up = TRUE, !.phase = "init", !.conf = disk]
    /\ toRtr' = Append(toRtr, [conf |-> disk, gen |-> ctl.gen, on |-> TRUE])
    /\ UNCHANGED <<disk, waiting, sent, answer, toCtl, run, app, def, socks,
                   files, taken, job, crashes, fails, onDisk, split>>

InitDone ==
    /\ Mine /\ ctl.phase = "init"
    /\ toCtl' = Tail(toCtl)
    /\ IF Head(toCtl).kind = "ready"
       THEN /\ ctl' = [ctl EXCEPT !.phase = "idle"]
            /\ UNCHANGED split
       ELSE /\ ctl' = [ctl EXCEPT !.phase = "idle", !.conf = 0]
            /\ split' = TRUE
    /\ UNCHANGED <<disk, waiting, sent, answer, toRtr, run, app, def, socks,
                   files, taken, job, crashes, fails, onDisk>>

(* Another program takes an address that nothing holds. *)

Take(a) ==
    /\ a \in Squat \ (socks \cup taken)
    /\ taken' = taken \cup {a}
    /\ UNCHANGED <<disk, ctl, waiting, sent, answer, toRtr, toCtl, run, app,
                   def, socks, files, job, crashes, fails, onDisk, split>>

Quiet ==
    /\ ctl.up /\ ctl.phase = "idle" /\ waiting = <<>>
    /\ toRtr = <<>> /\ toCtl = <<>> /\ ~app.on /\ ~def.on /\ ~job.on

Done == Quiet /\ sent = Clients /\ UNCHANGED vars

Progress ==
    \/ Send \/ RtrRecv \/ Deferred \/ Listen \/ Commit \/ Drop \/ Applied
    \/ Store \/ Stored \/ Restart \/ InitDone

Next ==
    \/ Progress \/ Crash \/ Done
    \/ \E c \in Clients : Put(c)
    \/ \E a \in Addr : Take(a)

Spec == Init /\ [][Next]_vars
FairSpec == Spec /\ WF_vars(Progress)

---------------------------------------------------------------------------

TypeOK ==
    /\ disk \in Clients \cup {0} /\ run \in Clients \cup {0}
    /\ socks \subseteq Addr /\ files \subseteq Unix

\* A 200 means that this configuration reached the disk.
Durable == \A c \in Clients : answer[c] = "200" => c \in onDisk

\* At rest, GET shows the configuration that the router runs.
QuietAgree == Quiet => ctl.conf = run

\* At rest, a restart of unitd loads what runs, unless a store failed
\* (the client got a 500, or lost its connection).
QuietDisk == (Quiet /\ fails = 0 /\ ~split) => disk = run

\* At rest, the router holds the listeners of its configuration, and a
\* Unix socket file is there only for a socket that is open.
QuietSockets == Quiet => /\ socks = Listeners[run]
                         /\ files = socks \cap Unix

\* The reply that the controller waits for is never lost.
NoHang == Quiet => \A c \in sent : answer[c] # "none"

EveryAnswer ==
    \A c \in Clients : (c \in sent) ~> (answer[c] # "none")

=============================================================================
