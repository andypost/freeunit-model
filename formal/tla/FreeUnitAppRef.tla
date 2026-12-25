----------------------------- MODULE FreeUnitAppRef -----------------------------
(***************************************************************************)
(* The reference count of one application in the router, app->use_count,  *)
(* as of master f4c3d9de9.  The line numbers are of that commit, in        *)
(* src/nxt_router.c unless a file is named.                                *)
(*                                                                         *)
(* Master has the change of pull request                                   *)
(* https://github.com/freeunitorg/freeunit/pull/1052 since commit          *)
(* 6b65e2158 (2026-12-20).  The switches of the model select the code      *)
(* before that commit (the earlier pin 944a356d5) or master.               *)
(*                                                                         *)
(* The mechanism.  nxt_router_app_use() (8202) adds to the count.  The     *)
(* drop that reaches zero frees the application.  On the engine of the     *)
(* application (app->engine, the main engine of the router) the free runs  *)
(* at once.  On a worker engine nxt_router_free_app() is posted to the     *)
(* main engine as app->joint->free_app_work.  Until that work runs, the    *)
(* main engine can still find the application with a count of zero:       *)
(*   - through port->app, when the REMOVE_PID of an exited worker closes   *)
(*     its port (nxt_port.c:184, nxt_router_app_port_close() 8755);        *)
(*   - through app_joint->app, in the reply to a process start             *)
(*     (nxt_router_app_port_ready() 7425).  The start holds a reference to *)
(*     the joint, not to the application (867).                            *)
(* A worker process holds no reference to its application.  Only a        *)
(* detached worker does (the "detached" reference, dropped at 9005).       *)
(*                                                                         *)
(* Before 6b65e2158 both handlers took references with a plain increment.  *)
(* The replacement start in nxt_router_start_app_process() takes +1        *)
(* (1387).  nxt_port_post() to the router port runs the start handler at   *)
(* once on the main engine (nxt_port.c:1490), and the handler drops its    *)
(* reference (913).  From zero, that drop reached zero again and freed the *)
(* application there.  The posted free then ran with app_joint->app NULL   *)
(* (9888) and the router crashed.  The idle timer post in                  *)
(* nxt_router_app_port_release() (8692) took +1 from zero and queued       *)
(* adjust_idle_work behind the posted free: the posted free freed the      *)
(* application, and nxt_router_adjust_idle_timer() then used it.           *)
(*                                                                         *)
(* Master has nxt_router_app_use_unless_zero() (8265), a loop of a load    *)
(* and a compare-and-swap that fails at zero.                              *)
(* nxt_router_app_port_close() holds such a reference over the whole       *)
(* handler and starts nothing without it (8848, 9009).                     *)
(* nxt_router_app_port_ready() takes one after the app == NULL check and   *)
(* tells the new process to quit when it fails (7471, 7648).               *)
(* Two switches, one per handler:                                          *)
(*   CloseGate  the gate in nxt_router_app_port_close();                   *)
(*   ReadyGate  the gate in nxt_router_app_port_ready().                   *)
(* TRUE is master.  FALSE is the code before 6b65e2158.                    *)
(*                                                                         *)
(* The two handlers of master give their references back with              *)
(* nxt_router_app_release_posted() (8234).  A release that reaches zero    *)
(* there always posts the free to app->engine, also on that engine.  The   *)
(* C comment gives the reason: nxt_router_app_port_close() runs inside the *)
(* port loop of nxt_process_close_ports(), and a free inside the handler   *)
(* closes and releases ports that the loop can still visit.  Switch        *)
(* PostedRelease selects it.  FALSE is nxt_router_app_use(task, app, -1),  *)
(* which frees at once on the main engine: the code before 6b65e2158, and  *)
(* also head 2cd91dc79 of the pull request, which this model described     *)
(* before the merge.  The port loop is not in the model, so the model does *)
(* not show why the free must be posted.                                   *)
(*                                                                         *)
(* References in the model ("Held"):                                       *)
(*   cfgLink   the link in router->apps.  nxt_router_apps_sort() drops it  *)
(*             on the main engine (5875).                                  *)
(*   cfgHash   the apps_hash of the old router configuration.             *)
(*             nxt_router_conf_release() drops it on the engine that       *)
(*             releases the last socket joint (6665).  The model puts it   *)
(*             on a worker engine.                                         *)
(*   req       one request on a worker engine (10166, dropped at 1607).    *)
(*   det       the detached reference of the first worker, if it is        *)
(*             detached (dropped in nxt_router_app_port_close() 9005).     *)
(*   idleRefs  the reference of each adjust_idle_work post (8692, 8594),   *)
(*             dropped at the end of nxt_router_adjust_idle_timer() (9834).*)
(*   mStart    the reference of a start in progress on the main engine    *)
(*             (1387 or 7552, dropped at 913).                             *)
(*   mGate     the reference of nxt_router_app_use_unless_zero() in the    *)
(*             handler that runs on the main engine (a gate that is TRUE). *)
(*                                                                         *)
(* The main engine is one thread.  It runs one handler at a time, and the  *)
(* steps of a handler are the steps between which a worker engine can drop *)
(* a reference.  Each worker engine step is one atomic operation or one    *)
(* post.  The posted work of the main engine is a FIFO.  Events from       *)
(* sockets (REMOVE_PID, the reply to a start) can come between the posted  *)
(* works in any order.                                                     *)
(*                                                                         *)
(* Abstractions:                                                           *)
(*   - One application, one request, one exiting worker at the start      *)
(*     ("w0"), and at most one start in flight at the start, of one of     *)
(*     three kinds: a worker of an earlier generation ("old"), a worker of *)
(*     the current generation ("cur"), or a prototype ("proto") with one   *)
(*     start waiting for it.  Every start that the model makes is a worker *)
(*     start of the current generation.                                    *)
(*   - nxt_router_app_can_start() and nxt_router_app_need_start() are     *)
(*     "fewer than MaxStarts starts so far".  The replay of the waiting    *)
(*     start of a prototype is not limited, as in C (7551).                *)
(*   - The idle post in the reply of a current worker is a free choice     *)
(*     (nxt_router_app_port_idle() 8390 decides it in C).  Its +1 and its  *)
(*     post are one step: both run on one thread, and the reference is     *)
(*     taken before the work can be seen.  The same holds for the idle     *)
(*     post at the end of a request.                                       *)
(*   - The start handler (718) is two steps: +1 and the send are split,    *)
(*     and the send and the drop are split.  Its read of app->proto_port,  *)
(*     the RPC registration and the joint reference are one step with the  *)
(*     send.                                                               *)
(*   - nxt_router_free_app() is one step.  It clears port->app of every    *)
(*     worker port, so the REMOVE_PID of a worker after the free does not  *)
(*     reach nxt_router_app_port_close().  A free that finds              *)
(*     app_joint->app NULL is a crash.  A second post of free_app_work    *)
(*     while it is still queued corrupts the queue; it is a crash too.    *)
(*   - The joint count, the start timer, nxt_router_app_port_error(), the  *)
(*     requeue sweep in nxt_router_app_port_close() (8909), the idle       *)
(*     timer (9840) and the start that it makes with its own               *)
(*     nxt_router_app_use_unless_zero() reference (9805-9823),             *)
(*     nxt_router_detached_apply() and the prototype's own exit are not in *)
(*     the model.  The mutex of the application is not in the model: it    *)
(*     does not guard use_count.                                           *)
(*   - A use after free is a step that reads or writes the application     *)
(*     after the free ran.  The posted free with app_joint->app NULL is    *)
(*     not counted as a use after free: it is the crash.                   *)
(***************************************************************************)
EXTENDS Naturals, Sequences

CONSTANTS
    CloseGate,      \* nxt_router_app_port_close() takes its reference with
                    \*   nxt_router_app_use_unless_zero() and starts nothing
                    \*   without it
    ReadyGate,      \* nxt_router_app_port_ready() takes its reference with
                    \*   nxt_router_app_use_unless_zero() and tells the new
                    \*   process to quit without it
    PostedRelease,  \* the two handlers give their references back with
                    \*   nxt_router_app_release_posted(): the last release
                    \*   posts the free and does not run it
    MaxStarts       \* the bound of nxt_router_app_can_start()

ASSUME CloseGate \in BOOLEAN /\ ReadyGate \in BOOLEAN /\ MaxStarts \in Nat
ASSUME PostedRelease \in BOOLEAN

Kinds == {"old", "cur", "proto"}

VARIABLES
    uc,         \* app->use_count
    cfgLink,    \* the router->apps reference is held
    cfgHash,    \* "held", "post" (dropped to zero, the free is not posted
                \*   yet), "done"
    req,        \* "run", "end" (posted its idle work), "post", "done"
    det,        \* the detached reference of w0 is held
    w0,         \* the port of the first worker is in app->port_hash
                \*   (port->app is set)
    extra,      \* other worker ports in app->port_hash
    infl,       \* starts in flight, by kind (an RPC holds the joint)
    fifo,       \* the posted work of the main engine: "free", "idle"
    idleQueued, \* app->adjust_idle_work.data is set
    idleRefs,   \* references held by idle works
    freed,      \* nxt_router_free_app() has freed the application
    frees,      \* how many times nxt_router_free_app() ran
    jointApp,   \* app_joint->app is not NULL
    crash,      \* "none", "nullapp", "doublepost"
    uaf,        \* the application was used after the free
    zeroSeen,   \* the count has reached zero
    late,       \* a process was started or adopted after the count
                \*   reached zero
    starts,     \* START_PROCESS messages sent
    mpc,        \* the step of the handler on the main engine
    mW,         \* port_close: "w0" or "x" (another worker)
    mK,         \* port_ready: the kind of the start
    mc,         \* the value that nxt_router_app_use_unless_zero() loaded
    mGate,      \* the main engine holds the reference of the gate
    mStart,     \* the main engine holds the reference of a start
    mRet        \* the step after the start subroutine

vars == <<uc, cfgLink, cfgHash, req, det, w0, extra, infl, fifo, idleQueued,
          idleRefs, freed, frees, jointApp, crash, uaf, zeroSeen, late, starts,
          mpc, mW, mK, mc, mGate, mStart, mRet>>

B(x) == IF x THEN 1 ELSE 0

\* The references that the holders have.  It must equal uc.
Held == B(cfgLink) + B(cfgHash = "held") + B(req \in {"run", "end"}) + B(det)
        + idleRefs + B(mGate) + B(mStart)

InFifo(w) == \E i \in 1..Len(fifo) : fifo[i] = w

Live == crash = "none"

(***************************************************************************)
(* Helpers.                                                                *)
(***************************************************************************)

\* nxt_router_free_app() (9881).  It takes app = app_joint->app (9888).  NULL
\* is the crash that freeunit#1052 describes: pthread_mutex_lock(0) in
\* nxt_router_app_get_port_for_quit().  Otherwise it closes the worker ports
\* and clears port->app (9901-9923), and clears app_joint->app (9971).
FreeEff ==
    /\ frees' = frees + 1
    /\ IF jointApp
          THEN /\ freed' = TRUE
               /\ jointApp' = FALSE
               /\ w0' = FALSE
               /\ extra' = 0
               /\ crash' = crash
          ELSE /\ crash' = "nullapp"
               /\ UNCHANGED <<freed, jointApp, w0, extra>>

NoFree == UNCHANGED <<frees, freed, jointApp, w0, extra, crash>>

\* nxt_router_app_use(task, app, -1) on the main engine (8202).  The main
\* engine is app->engine, so a drop to zero frees at once (8214).
DropMain ==
    /\ uc' = uc - 1
    /\ uaf' = (uaf \/ freed)
    /\ zeroSeen' = (zeroSeen \/ uc = 1)
    /\ IF uc = 1 THEN FreeEff ELSE NoFree

\* nxt_event_engine_post(app->engine, &app->joint->free_app_work) (8211).
PostFree ==
    IF InFifo("free")
       THEN /\ crash' = "doublepost"
            /\ UNCHANGED fifo
       ELSE /\ fifo' = Append(fifo, "free")
            /\ UNCHANGED crash

\* The release of a reference in nxt_router_app_port_close() and
\* nxt_router_app_port_ready().  Master: nxt_router_app_release_posted()
\* (8234), the fetch-and-add and, at zero, the post of the free (8236-8238).
\* The free itself does not run here.  With PostedRelease FALSE it is
\* nxt_router_app_use(task, app, -1), as DropMain.
DropHandler ==
    IF PostedRelease
       THEN /\ uc' = uc - 1
            /\ uaf' = (uaf \/ freed)
            /\ zeroSeen' = (zeroSeen \/ uc = 1)
            /\ IF uc = 1 THEN PostFree ELSE UNCHANGED <<fifo, crash>>
            /\ UNCHANGED <<frees, freed, jointApp, w0, extra>>
       ELSE /\ DropMain
            /\ UNCHANGED fifo

ResetMain ==
    /\ mpc' = "idle"
    /\ mW' = "none"
    /\ mK' = "none"
    /\ mc' = 0
    /\ mRet' = "none"

(***************************************************************************)
(* Init.                                                                   *)
(***************************************************************************)

InflInit ==
    {[k \in Kinds |-> 0]}
    \cup {[k \in Kinds |-> IF k = j THEN 1 ELSE 0] : j \in Kinds}

Init ==
    /\ cfgLink = TRUE
    /\ cfgHash = "held"
    /\ req = "run"
    /\ det \in BOOLEAN
    /\ uc = 3 + B(det)
    /\ w0 = TRUE
    /\ extra = 0
    /\ infl \in InflInit
    /\ fifo = <<>>
    /\ idleQueued = FALSE
    /\ idleRefs = 0
    /\ freed = FALSE
    /\ frees = 0
    /\ jointApp = TRUE
    /\ crash = "none"
    /\ uaf = FALSE
    /\ zeroSeen = FALSE
    /\ late = FALSE
    /\ starts = 0
    /\ mpc = "idle"
    /\ mW = "none"
    /\ mK = "none"
    /\ mc = 0
    /\ mGate = FALSE
    /\ mStart = FALSE
    /\ mRet = "none"

(***************************************************************************)
(* Worker engines.                                                         *)
(***************************************************************************)

\* The request ends and its port goes idle: nxt_router_app_port_release()
\* takes +1 and posts adjust_idle_work (8692-8694).  The request still holds
\* its own reference.
ReqIdle ==
    /\ Live
    /\ req = "run"
    /\ ~idleQueued
    /\ req' = "end"
    /\ uc' = uc + 1
    /\ idleRefs' = idleRefs + 1
    /\ idleQueued' = TRUE
    /\ fifo' = Append(fifo, "idle")
    /\ uaf' = (uaf \/ freed)
    /\ UNCHANGED <<cfgLink, cfgHash, det, w0, extra, infl, freed, frees,
                   jointApp, crash, zeroSeen, late, starts, mpc, mW, mK, mc,
                   mGate, mStart, mRet>>

\* The request drops its reference (1607): the fetch-and-add of 8206.
ReqDrop ==
    /\ Live
    /\ req \in {"run", "end"}
    /\ uc' = uc - 1
    /\ zeroSeen' = (zeroSeen \/ uc = 1)
    /\ req' = IF uc = 1 THEN "post" ELSE "done"
    /\ uaf' = (uaf \/ freed)
    /\ UNCHANGED <<cfgLink, cfgHash, det, w0, extra, infl, fifo, idleQueued,
                   idleRefs, freed, frees, jointApp, crash, late, starts, mpc,
                   mW, mK, mc, mGate, mStart, mRet>>

\* The worker engine is not app->engine: the free is posted (8211).
ReqPost ==
    /\ Live
    /\ req = "post"
    /\ req' = "done"
    /\ PostFree
    /\ UNCHANGED <<uc, cfgLink, cfgHash, det, w0, extra, infl, idleQueued,
                   idleRefs, freed, frees, jointApp, uaf, zeroSeen, late,
                   starts, mpc, mW, mK, mc, mGate, mStart, mRet>>

\* The old configuration is released: nxt_router_apps_hash_use(-1) (6665).
CfgHashDrop ==
    /\ Live
    /\ cfgHash = "held"
    /\ uc' = uc - 1
    /\ zeroSeen' = (zeroSeen \/ uc = 1)
    /\ cfgHash' = IF uc = 1 THEN "post" ELSE "done"
    /\ uaf' = (uaf \/ freed)
    /\ UNCHANGED <<cfgLink, req, det, w0, extra, infl, fifo, idleQueued,
                   idleRefs, freed, frees, jointApp, crash, late, starts, mpc,
                   mW, mK, mc, mGate, mStart, mRet>>

CfgHashPost ==
    /\ Live
    /\ cfgHash = "post"
    /\ cfgHash' = "done"
    /\ PostFree
    /\ UNCHANGED <<uc, cfgLink, req, det, w0, extra, infl, idleQueued,
                   idleRefs, freed, frees, jointApp, uaf, zeroSeen, late,
                   starts, mpc, mW, mK, mc, mGate, mStart, mRet>>

(***************************************************************************)
(* Main engine: handlers that are one step.                                *)
(***************************************************************************)

\* A new configuration without the application: nxt_router_apps_sort()
\* unlinks it (5875, 8284).
CfgLinkDrop ==
    /\ Live
    /\ mpc = "idle"
    /\ cfgLink
    /\ cfgLink' = FALSE
    /\ DropMain
    /\ UNCHANGED <<cfgHash, req, det, infl, fifo, idleQueued, idleRefs, late,
                   starts, mpc, mW, mK, mc, mGate, mStart, mRet>>

\* The posted free runs (9881).
RunFree ==
    /\ Live
    /\ mpc = "idle"
    /\ fifo /= <<>>
    /\ Head(fifo) = "free"
    /\ fifo' = Tail(fifo)
    /\ FreeEff
    /\ UNCHANGED <<uc, cfgLink, cfgHash, req, det, infl, idleQueued, idleRefs,
                   uaf, zeroSeen, late, starts, mpc, mW, mK, mc, mGate,
                   mStart, mRet>>

(***************************************************************************)
(* Main engine: the posted adjust_idle_work, nxt_router_adjust_idle_timer() *)
(* (9627).                                                                 *)
(***************************************************************************)

\* It reads app->joint and locks app->mutex (9646-9651), and clears
\* adjust_idle_work.data (9654).
IdleRun ==
    /\ Live
    /\ mpc = "idle"
    /\ fifo /= <<>>
    /\ Head(fifo) = "idle"
    /\ fifo' = Tail(fifo)
    /\ idleQueued' = FALSE
    /\ uaf' = (uaf \/ freed)
    /\ mpc' = "i2"
    /\ UNCHANGED <<uc, cfgLink, cfgHash, req, det, w0, extra, infl, idleRefs,
                   freed, frees, jointApp, crash, zeroSeen, late, starts, mW,
                   mK, mc, mGate, mStart, mRet>>

\* The drop of the idle reference (9834).
IdleDrop ==
    /\ Live
    /\ mpc = "i2"
    /\ idleRefs' = idleRefs - 1
    /\ DropMain
    /\ ResetMain
    /\ UNCHANGED <<cfgLink, cfgHash, req, det, infl, fifo, idleQueued, late,
                   starts, mGate, mStart>>

(***************************************************************************)
(* Main engine: nxt_router_app_port_close() (8755), on the REMOVE_PID of an *)
(* exited worker (nxt_port.c:1424, 184).                                   *)
(***************************************************************************)

\* The port leaves app->port_hash (8791), processes goes down (8819).  With
\* CloseGate the gate comes next (8848), and then the start decision (8863).
\* Before 6b65e2158 the start decision followed at once.
CloseBegin(w) ==
    /\ Live
    /\ mpc = "idle"
    /\ \/ w = "w0" /\ w0
       \/ w = "x" /\ extra > 0
    /\ w0' = IF w = "w0" THEN FALSE ELSE w0
    /\ extra' = IF w = "x" THEN extra - 1 ELSE extra
    /\ uaf' = (uaf \/ freed)
    /\ mW' = w
    /\ mRet' = "c8"
    /\ mpc' = IF CloseGate THEN "c2"
              ELSE IF starts < MaxStarts THEN "s5" ELSE "c8"
    /\ UNCHANGED <<uc, cfgLink, cfgHash, req, det, infl, fifo, idleQueued,
                   idleRefs, freed, frees, jointApp, crash, zeroSeen, late,
                   starts, mK, mc, mGate, mStart>>

\* nxt_router_app_use_unless_zero(): the load (8270).
CloseLoad ==
    /\ Live
    /\ mpc = "c2"
    /\ mc' = uc
    /\ mpc' = "c3"
    /\ UNCHANGED <<uc, cfgLink, cfgHash, req, det, w0, extra, infl, fifo,
                   idleQueued, idleRefs, freed, frees, jointApp, crash, uaf,
                   zeroSeen, late, starts, mW, mK, mGate, mStart, mRet>>

\* The zero test and the compare-and-swap (8272-8278).  On success "alive"
\* is set and the start decision follows (8863).  At zero nothing starts.
CloseCas ==
    /\ Live
    /\ mpc = "c3"
    /\ IF mc = 0
          THEN /\ mpc' = "c8"
               /\ UNCHANGED <<uc, mGate>>
          ELSE IF uc = mc
                  THEN /\ uc' = uc + 1
                       /\ mGate' = TRUE
                       /\ mpc' = IF starts < MaxStarts THEN "s5" ELSE "c8"
                  ELSE /\ mpc' = "c2"
                       /\ UNCHANGED <<uc, mGate>>
    /\ UNCHANGED <<cfgLink, cfgHash, req, det, w0, extra, infl, fifo,
                   idleQueued, idleRefs, freed, frees, jointApp, crash, uaf,
                   zeroSeen, late, starts, mW, mK, mc, mStart, mRet>>

\* The detached reference of the exited worker (9005-9007).
CloseDet ==
    /\ Live
    /\ mpc = "c8"
    /\ mpc' = "c9"
    /\ IF mW = "w0" /\ det
          THEN /\ det' = FALSE
               /\ DropHandler
          ELSE UNCHANGED <<det, uc, uaf, zeroSeen, frees, freed, jointApp,
                           w0, extra, crash, fifo>>
    /\ UNCHANGED <<cfgLink, cfgHash, req, infl, idleQueued, idleRefs,
                   late, starts, mW, mK, mc, mGate, mStart, mRet>>

\* The release of "alive" (9009-9011).
CloseEnd ==
    /\ Live
    /\ mpc = "c9"
    /\ IF mGate
          THEN /\ mGate' = FALSE
               /\ DropHandler
          ELSE UNCHANGED <<mGate, uc, uaf, zeroSeen, frees, freed, jointApp,
                           w0, extra, crash, fifo>>
    /\ ResetMain
    /\ UNCHANGED <<cfgLink, cfgHash, req, det, infl, idleQueued,
                   idleRefs, late, starts, mStart>>

(***************************************************************************)
(* Main engine: a start.  nxt_router_start_app_process() (1368) takes +1   *)
(* (1387) and nxt_port_post() runs the start handler at once (nxt_port.c:  *)
(* 1490).  The prototype replay calls the handler after its own +1 (7552). *)
(* The handler sends START_PROCESS (803) and drops the reference at "skip" *)
(* (913).                                                                  *)
(***************************************************************************)

StartUse ==
    /\ Live
    /\ mpc = "s5"
    /\ uc' = uc + 1
    /\ mStart' = TRUE
    /\ mpc' = "s6"
    /\ uaf' = (uaf \/ freed)
    /\ UNCHANGED <<cfgLink, cfgHash, req, det, w0, extra, infl, fifo,
                   idleQueued, idleRefs, freed, frees, jointApp, crash,
                   zeroSeen, late, starts, mW, mK, mc, mGate, mRet>>

StartSend ==
    /\ Live
    /\ mpc = "s6"
    /\ starts' = starts + 1
    /\ infl' = [infl EXCEPT !["cur"] = @ + 1]
    /\ late' = (late \/ zeroSeen)
    /\ uaf' = (uaf \/ freed)
    /\ mpc' = "s7"
    /\ UNCHANGED <<uc, cfgLink, cfgHash, req, det, w0, extra, fifo,
                   idleQueued, idleRefs, freed, frees, jointApp, crash,
                   zeroSeen, mW, mK, mc, mGate, mStart, mRet>>

StartDrop ==
    /\ Live
    /\ mpc = "s7"
    /\ mStart' = FALSE
    /\ DropMain
    /\ mpc' = mRet
    /\ UNCHANGED <<cfgLink, cfgHash, req, det, infl, fifo, idleQueued,
                   idleRefs, late, starts, mW, mK, mc, mGate, mRet>>

(***************************************************************************)
(* Main engine: nxt_router_app_port_ready() (7425), the reply to a start.  *)
(***************************************************************************)

\* app = app_joint->app (7451).  NULL: QUIT (7455-7461).
ReadyBegin(k) ==
    /\ Live
    /\ mpc = "idle"
    /\ infl[k] > 0
    /\ infl' = [infl EXCEPT ![k] = @ - 1]
    /\ IF jointApp
          THEN /\ mK' = k
               /\ mpc' = IF ReadyGate THEN "r2" ELSE "r4"
          ELSE UNCHANGED <<mK, mpc>>
    /\ UNCHANGED <<uc, cfgLink, cfgHash, req, det, w0, extra, fifo,
                   idleQueued, idleRefs, freed, frees, jointApp, crash, uaf,
                   zeroSeen, late, starts, mW, mc, mGate, mStart, mRet>>

\* nxt_router_app_use_unless_zero() (7471): the load (8270).
ReadyLoad ==
    /\ Live
    /\ mpc = "r2"
    /\ mc' = uc
    /\ mpc' = "r3"
    /\ UNCHANGED <<uc, cfgLink, cfgHash, req, det, w0, extra, infl, fifo,
                   idleQueued, idleRefs, freed, frees, jointApp, crash, uaf,
                   zeroSeen, late, starts, mW, mK, mGate, mStart, mRet>>

\* The zero test and the compare-and-swap.  At zero the process is told to
\* quit (7475).
ReadyCas ==
    /\ Live
    /\ mpc = "r3"
    /\ IF mc = 0
          THEN /\ ResetMain
               /\ UNCHANGED <<uc, mGate>>
          ELSE IF uc = mc
                  THEN /\ uc' = uc + 1
                       /\ mGate' = TRUE
                       /\ mpc' = "r4"
                       /\ UNCHANGED <<mW, mK, mc, mRet>>
                  ELSE /\ mpc' = "r2"
                       /\ UNCHANGED <<uc, mGate, mW, mK, mc, mRet>>
    /\ UNCHANGED <<cfgLink, cfgHash, req, det, w0, extra, infl, fifo,
                   idleQueued, idleRefs, freed, frees, jointApp, crash, uaf,
                   zeroSeen, late, starts, mStart>>

\* The three branches, after app->mutex is taken (7486).
\*   "proto": the prototype is adopted (7541) and the waiting start is
\*            replayed (7551-7556).
\*   "old":   restarted (7600).  The process is told to quit, and a
\*            replacement starts if one is needed (7603-7616).
\*   "cur":   the worker is adopted (7622-7626); resend (7635).
ReadyBranch ==
    /\ Live
    /\ mpc = "r4"
    /\ uaf' = (uaf \/ freed)
    /\ mRet' = "rdone"
    /\ CASE mK = "proto" ->
               /\ late' = (late \/ zeroSeen)
               /\ mpc' = "s5"
               /\ UNCHANGED extra
         [] mK = "old" ->
               /\ mpc' = IF starts < MaxStarts THEN "s5" ELSE "rdone"
               /\ UNCHANGED <<late, extra>>
         [] mK = "cur" ->
               /\ late' = (late \/ zeroSeen)
               /\ extra' = extra + 1
               /\ mpc' = "r5"
    /\ UNCHANGED <<uc, cfgLink, cfgHash, req, det, w0, infl, fifo, idleQueued,
                   idleRefs, freed, frees, jointApp, crash, zeroSeen, starts,
                   mW, mK, mc, mGate, mStart>>

\* nxt_router_app_port_release(NXT_APR_NEW_PORT) (7644): the port goes
\* idle and, when nxt_router_app_port_idle() says so, +1 and the post of
\* adjust_idle_work (8692-8694).
ReadyIdlePost ==
    /\ Live
    /\ mpc = "r5"
    /\ ~idleQueued
    /\ uc' = uc + 1
    /\ idleRefs' = idleRefs + 1
    /\ idleQueued' = TRUE
    /\ fifo' = Append(fifo, "idle")
    /\ uaf' = (uaf \/ freed)
    /\ mpc' = "rdone"
    /\ UNCHANGED <<cfgLink, cfgHash, req, det, w0, extra, infl, freed, frees,
                   jointApp, crash, zeroSeen, late, starts, mW, mK, mc, mGate,
                   mStart, mRet>>

ReadyNoIdle ==
    /\ Live
    /\ mpc = "r5"
    /\ mpc' = "rdone"
    /\ UNCHANGED <<uc, cfgLink, cfgHash, req, det, w0, extra, infl, fifo,
                   idleQueued, idleRefs, freed, frees, jointApp, crash, uaf,
                   zeroSeen, late, starts, mW, mK, mc, mGate, mStart, mRet>>

\* The release of the gate reference at "done" (7646-7648).
ReadyEnd ==
    /\ Live
    /\ mpc = "rdone"
    /\ IF mGate
          THEN /\ mGate' = FALSE
               /\ DropHandler
          ELSE UNCHANGED <<mGate, uc, uaf, zeroSeen, frees, freed, jointApp,
                           w0, extra, crash, fifo>>
    /\ ResetMain
    /\ UNCHANGED <<cfgLink, cfgHash, req, det, infl, idleQueued,
                   idleRefs, late, starts, mStart>>

(***************************************************************************)
(* The end of a run: everything has happened, or the router crashed.       *)
(***************************************************************************)

Terminated ==
    \/ crash /= "none"
    \/ /\ mpc = "idle"
       /\ fifo = <<>>
       /\ ~cfgLink
       /\ cfgHash = "done"
       /\ req = "done"
       /\ \A k \in Kinds : infl[k] = 0
       /\ ~w0
       /\ extra = 0

Done == Terminated /\ UNCHANGED vars

Next ==
    \/ ReqIdle \/ ReqDrop \/ ReqPost \/ CfgHashDrop \/ CfgHashPost
    \/ CfgLinkDrop \/ RunFree \/ IdleRun \/ IdleDrop
    \/ \E w \in {"w0", "x"} : CloseBegin(w)
    \/ CloseLoad \/ CloseCas \/ CloseDet \/ CloseEnd
    \/ StartUse \/ StartSend \/ StartDrop
    \/ \E k \in Kinds : ReadyBegin(k)
    \/ ReadyLoad \/ ReadyCas \/ ReadyBranch \/ ReadyIdlePost \/ ReadyNoIdle
    \/ ReadyEnd
    \/ Done

Spec == Init /\ [][Next]_vars

FairSpec == Spec /\ WF_vars(Next)

(***************************************************************************)
(* Properties.                                                             *)
(***************************************************************************)

TypeOK ==
    /\ uc \in Nat
    /\ cfgLink \in BOOLEAN
    /\ cfgHash \in {"held", "post", "done"}
    /\ req \in {"run", "end", "post", "done"}
    /\ det \in BOOLEAN
    /\ w0 \in BOOLEAN
    /\ extra \in Nat
    /\ infl \in [Kinds -> Nat]
    /\ fifo \in Seq({"free", "idle"})
    /\ idleQueued \in BOOLEAN
    /\ idleRefs \in Nat
    /\ freed \in BOOLEAN
    /\ frees \in Nat
    /\ jointApp \in BOOLEAN
    /\ crash \in {"none", "nullapp", "doublepost"}
    /\ uaf \in BOOLEAN
    /\ zeroSeen \in BOOLEAN
    /\ late \in BOOLEAN
    /\ starts \in Nat
    /\ mpc \in {"idle", "c2", "c3", "c8", "c9", "s5", "s6", "s7",
                "r2", "r3", "r4", "r5", "rdone", "i2"}
    /\ mGate \in BOOLEAN
    /\ mStart \in BOOLEAN

\* Model sanity: the count is the sum of the references that are held.
RefsMatch == uc = Held

\* The application is freed at most once, and the posted free never finds
\* it gone (app_joint->app NULL) or queued twice.  "Exactly once" is
\* FreeOnce with EventuallyFreed.
FreeOnce == frees <= 1 /\ crash = "none"

\* Nothing reads or writes the application after the free.
NoUseAfterFree == ~uaf

\* No process is started or adopted once the count has reached zero.
NoLateStart == ~late

\* The count never goes up from zero.
NoIncFromZero == [][uc = 0 => uc' = 0]_vars

\* Under fairness, the application is freed once the configuration drops it
\* and the request ends.  Both happen in every fair behaviour of the model.
EventuallyFreed == <>freed

=============================================================================
