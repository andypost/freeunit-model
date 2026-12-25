---------------------------- MODULE FreeUnitStop ----------------------------
(***************************************************************************)
(* The stop of the server by signals: what the main process, the router    *)
(* and an application process do with SIGQUIT (a graceful stop) and with   *)
(* SIGTERM or SIGINT (a normal stop), and with a second signal.  Line      *)
(* numbers are of FreeUnit master f4c3d9de9 (2026-12-23).                  *)
(*                                                                         *)
(* Master.  The first signal sets rt->quit_mode and starts the exit        *)
(* (nxt_main_process_sigterm_handler(), src/nxt_main_process.c:1765, and   *)
(* nxt_main_process_sigquit_handler(), 1788).  nxt_runtime_quit()          *)
(* (src/nxt_runtime.c:453) sends a QUIT with the mode to every process.    *)
(* The main process then waits: the SIGCHLD handler ends the exit when no  *)
(* child is left (src/nxt_main_process.c:2095).  A second signal calls     *)
(* nxt_runtime_quit() again.  That call ends the exit at once, and the     *)
(* main process leaves its children.                                       *)
(*   - The router exits at once on a QUIT of any mode                      *)
(*     (nxt_signal_quit_handler(), src/nxt_signal_handlers.c:60).  A       *)
(*     request that an application still has gets no response.             *)
(*   - An application process exits at once on a NORMAL QUIT.  On a        *)
(*     GRACEFUL one it takes no more requests, ends the requests that it   *)
(*     has, and exits (nxt_unit_quit(), src/nxt_unit.c:8665).              *)
(*                                                                         *)
(* Two pull requests change this.  Both are open.                          *)
(*   - https://github.com/freeunitorg/freeunit/pull/1172 (Drain,           *)
(*     TermCuts).  On a GRACEFUL QUIT the router stops to accept and       *)
(*     waits until no connection is busy, for 8 seconds at most            *)
(*     (nxt_router_quit_handler()).  A NORMAL QUIT ends the wait.  SIGTERM *)
(*     in a graceful exit sets the mode to NORMAL and sends the QUIT       *)
(*     again.                                                              *)
(*   - https://github.com/freeunitorg/freeunit/pull/1173 (IgnoreSecond).   *)
(*     A stop signal in an exit is ignored.                                *)
(* With both changes, the order of the two tests in the SIGTERM handler    *)
(* is not given by either pull request.  CutFirst TRUE runs the test of    *)
(* #1172 first.  CutFirst FALSE runs the test of #1173 first, and the      *)
(* test of #1172 is then never reached.                                    *)
(*                                                                         *)
(* Abstractions:                                                           *)
(*   - One application process with one request.  The prototype is not in  *)
(*     the model: it sends the QUIT on and waits for its process.          *)
(*   - AppHangs: the application code does not return.  The process does   *)
(*     not read its port and does not end its request.                     *)
(*   - The controller and the other children are not in the model.         *)
(*   - Signals is the sequence of signals.  Each comes at any moment.      *)
(*   - The service manager and its SIGKILL are not in the model.  A main   *)
(*     process that waits for ever is the result that the model reports.   *)
(*   - The 8 seconds are the step RouterDeadline.  Deadline FALSE takes    *)
(*     the step out, to ask what ends the wait before the deadline.        *)
(*   - A QUIT is not lost, and a process reads its QUITs in order.  A QUIT *)
(*     that comes during the start of a process is in                      *)
(*     FreeUnitUnitRecv.tla.                                               *)
(***************************************************************************)
EXTENDS Integers, Sequences

CONSTANTS
    Signals,        \* the stop signals, in order: "QUIT" or "TERM"
    Drain,          \* the router waits on a GRACEFUL QUIT (#1172)
    TermCuts,       \* SIGTERM in a graceful exit sends a NORMAL QUIT (#1172)
    IgnoreSecond,   \* a stop signal in an exit is ignored (#1173)
    CutFirst,       \* with both: the test of TermCuts runs first
    AppHangs,       \* the application code does not return
    Deadline        \* the 8 seconds of the router can pass

ASSUME /\ Signals \in Seq({"QUIT", "TERM"})
       /\ {Drain, TermCuts, IgnoreSecond, CutFirst} \subseteq BOOLEAN
       /\ {AppHangs, Deadline} \subseteq BOOLEAN

Children == {"router", "app"}

VARIABLES
    sent,       \* the signals that came
    mpc,        \* the main process: "run", "exit" (it waits), "gone"
    mode,       \* rt->quit_mode: "none", "graceful", "normal"
    hard,       \* the main process sent a NORMAL QUIT
    inbox,      \* inbox[p]: the QUIT modes that child p did not read yet
    rpc,        \* the router: "run", "drain", "gone"
    apc,        \* the application process: "run", "end", "gone"
    work,       \* the application still works on its request
    req,        \* the request: "app" (no response yet), "done", "lost"
    late        \* the 8 seconds passed with a busy connection

vars == <<sent, mpc, mode, hard, inbox, rpc, apc, work, req, late>>

Init ==
    /\ sent = 0
    /\ mpc = "run"
    /\ mode = "none"
    /\ hard = FALSE
    /\ inbox = [p \in Children |-> <<>>]
    /\ rpc = "run"
    /\ apc = "run"
    /\ work = TRUE
    /\ req = "app"
    /\ late = FALSE

Alive(p) == IF p = "router" THEN rpc # "gone" ELSE apc # "gone"

\* nxt_runtime_stop_all_processes(): a QUIT with mode m to every child.
SendQuit(m) ==
    inbox' = [p \in Children |->
                 IF Alive(p) THEN Append(inbox[p], m) ELSE inbox[p]]

ModeOf(s) == IF s = "QUIT" THEN "graceful" ELSE "normal"

----------------------------------------------------------------------------
\* The main process.

\* A stop signal.  The first one starts the exit.  A later one:
\*   - with TermCuts, SIGTERM in a graceful exit sets the mode to NORMAL
\*     and sends the QUIT again (#1172);
\*   - with IgnoreSecond it is ignored (#1173);
\*   - on master it ends the exit at once.
Signal ==
    /\ sent < Len(Signals)
    /\ mpc # "gone"
    /\ sent' = sent + 1
    /\ LET s   == Signals[sent + 1]
           cut == TermCuts /\ s = "TERM" /\ mode = "graceful"
       IN  IF mpc = "run"
              THEN /\ mode' = ModeOf(s)
                   /\ hard' = (s = "TERM")
                   /\ SendQuit(ModeOf(s))
                   /\ mpc' = "exit"
           ELSE IF cut /\ (CutFirst \/ ~IgnoreSecond)
              THEN /\ mode' = "normal"
                   /\ hard' = TRUE
                   /\ SendQuit("normal")
                   /\ UNCHANGED mpc
           ELSE IF IgnoreSecond
              THEN UNCHANGED <<mode, hard, inbox, mpc>>
           ELSE /\ mode' = ModeOf(s)
                /\ mpc' = "gone"
                /\ UNCHANGED <<hard, inbox>>
    /\ UNCHANGED <<rpc, apc, work, req, late>>

\* The SIGCHLD handler ends the exit when no child is left.
MainReap ==
    /\ mpc = "exit"
    /\ rpc = "gone" /\ apc = "gone"
    /\ mpc' = "gone"
    /\ UNCHANGED <<sent, mode, hard, inbox, rpc, apc, work, req, late>>

----------------------------------------------------------------------------
\* The router.

\* The router reads a QUIT.  With Drain a GRACEFUL one starts the wait.
\* Any other QUIT is the exit, and a request with no response is lost.
RouterQuit ==
    /\ rpc # "gone"
    /\ inbox["router"] # <<>>
    /\ inbox' = [inbox EXCEPT !["router"] = Tail(@)]
    /\ IF Head(inbox["router"]) = "graceful" /\ Drain
          THEN /\ rpc' = "drain"
               /\ UNCHANGED req
          ELSE /\ rpc' = "gone"
               /\ req' = IF req = "app" THEN "lost" ELSE req
    /\ UNCHANGED <<sent, mpc, mode, hard, apc, work, late>>

\* No connection is busy: the router exits.
RouterDrained ==
    /\ rpc = "drain"
    /\ req # "app"
    /\ rpc' = "gone"
    /\ UNCHANGED <<sent, mpc, mode, hard, inbox, apc, work, req, late>>

\* The 8 seconds passed: the router exits with a busy connection.
RouterDeadline ==
    /\ Deadline
    /\ rpc = "drain"
    /\ req = "app"
    /\ rpc' = "gone"
    /\ req' = "lost"
    /\ late' = TRUE
    /\ UNCHANGED <<sent, mpc, mode, hard, inbox, apc, work>>

----------------------------------------------------------------------------
\* The application process.

\* The process reads a QUIT.  NORMAL is the exit.  GRACEFUL lets it end
\* its request first.
AppQuit ==
    /\ ~AppHangs
    /\ apc # "gone"
    /\ inbox["app"] # <<>>
    /\ inbox' = [inbox EXCEPT !["app"] = Tail(@)]
    /\ IF Head(inbox["app"]) = "normal"
          THEN /\ apc' = "gone"
               /\ req' = IF req = "app" THEN "lost" ELSE req
          ELSE /\ apc' = "end"
               /\ UNCHANGED req
    /\ UNCHANGED <<sent, mpc, mode, hard, rpc, work, late>>

\* The application ends its request.  The response reaches the client
\* when the router did not exit before.
AppRespond ==
    /\ ~AppHangs
    /\ apc # "gone"
    /\ work
    /\ work' = FALSE
    /\ req' = IF req = "app" THEN "done" ELSE req
    /\ UNCHANGED <<sent, mpc, mode, hard, inbox, rpc, apc, late>>

\* After a GRACEFUL QUIT the process exits when it has no request.
AppExit ==
    /\ apc = "end"
    /\ ~work
    /\ apc' = "gone"
    /\ UNCHANGED <<sent, mpc, mode, hard, inbox, rpc, work, req, late>>

Next ==
    \/ Signal \/ MainReap
    \/ RouterQuit \/ RouterDrained \/ RouterDeadline
    \/ AppQuit \/ AppRespond \/ AppExit

Spec == Init /\ [][Next]_vars

FairSpec ==
    /\ Spec
    /\ WF_vars(Signal)
    /\ WF_vars(MainReap)
    /\ WF_vars(RouterQuit \/ RouterDrained \/ RouterDeadline)
    /\ WF_vars(AppQuit \/ AppRespond \/ AppExit)

----------------------------------------------------------------------------
TypeOK ==
    /\ sent \in 0..Len(Signals)
    /\ mpc \in {"run", "exit", "gone"}
    /\ mode \in {"none", "graceful", "normal"}
    /\ hard \in BOOLEAN
    /\ inbox \in [Children -> Seq({"graceful", "normal"})]
    /\ rpc \in {"run", "drain", "gone"}
    /\ apc \in {"run", "end", "gone"}
    /\ work \in BOOLEAN
    /\ req \in {"app", "done", "lost"}
    /\ late \in BOOLEAN

\* The main process does not exit before its children.
MainLast == mpc = "gone" => (rpc = "gone" /\ apc = "gone")

\* A request is lost only after a NORMAL QUIT, or when the 8 seconds
\* passed.
GracefulKeeps == req = "lost" => (hard \/ late)

\* The signals stop the server: the main process exits.
Stops == <>(mpc = "gone")

\* When all the signals came, the router exits.  With Deadline FALSE:
\* it does not wait for the deadline.
RouterStops == (sent = Len(Signals)) ~> (rpc = "gone")

\* The signals of the configurations.
SigQuit     == <<"QUIT">>
SigTerm     == <<"TERM">>
SigQuitQuit == <<"QUIT", "QUIT">>
SigQuitTerm == <<"QUIT", "TERM">>
SigTermTerm == <<"TERM", "TERM">>
Sig3        == <<"QUIT", "TERM", "TERM">>
============================================================================
