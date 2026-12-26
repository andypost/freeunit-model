------------------------ MODULE FreeUnitQuitDeadline ------------------------
(***************************************************************************)
(* A process that does not exit after a QUIT: it counts against            *)
(* "processes": {"max"}, and its prototype kills it when                   *)
(* "limits": {"quit_timeout"} is over.  This is freeunit#1255, a draft for *)
(* 1.38, at d6f3cf2a (decision D-1.38-14 of freeunit#1197).                *)
(*                                                                         *)
(* FreeUnitIdleStop has the idle timer of 1.37.4 in detail, where a        *)
(* process that does not exit gives its slot back.  This module keeps only *)
(* what the new rule needs, and adds the prototype and a restart.          *)
(*                                                                         *)
(* A process p:                                                            *)
(*   "starting"  counted in app->pending_processes                         *)
(*   "run"       counted in app->processes                                 *)
(*   "quit"      as "run", and the idle timer stops it; see send            *)
(*   "linger"    it is stopped and out of app->processes; it counts in     *)
(*               app->lingering_processes until it exits                   *)
(*   "lost"      it got a QUIT and counts nowhere (CountLate FALSE)        *)
(* gen[p] is the prototype that forked it.  A restart starts a new         *)
(* generation: the old prototype gets a QUIT and tells its children, and   *)
(* the router has no prototype (up FALSE) until the next start.            *)
(* asked[p] says that the router sent p a QUIT or that the prototype tried *)
(* to: it sets the deadline also when the QUIT could not be sent.  At a    *)
(* restart the router moves the old processes to "linger" first, and the   *)
(* prototype sends the QUIT later, also to a child that has not announced  *)
(* itself.                                                                 *)
(* due[p] says that a deadline runs for p.  The router stops a process in  *)
(* two steps: it tells the prototype (child_quit), then it sends the QUIT. *)
(* Each can fail and be repeated later.  tell holds the processes that     *)
(* wait for the first step, send those that wait for the second.  The idle *)
(* timer takes a process out only if the first step succeeds, so only a    *)
(* replaced process is ever in tell.  A restart can come at any point.     *)
(*                                                                         *)
(* Switches, all TRUE in freeunit#1255:                                    *)
(*   HardMax      lingering processes count in nxt_router_app_can_start(). *)
(*                FALSE is 1.37.4.                                         *)
(*   Deadline     "quit_timeout" is not 0.                                 *)
(*   TellProto    the router sends child_quit before its own QUIT.         *)
(*   ProtoTime    the prototype that forked the process keeps the time.    *)
(*                FALSE: the router does, and asks the prototype it has    *)
(*                now to kill.  That one is not the parent of an older     *)
(*                process.                                                 *)
(*   WaitForExit  a request waits while a lingering process holds the last *)
(*                slot.  FALSE: it gets 503 at once.                       *)
(*   CountLate    a process that was still starting at a restart counts as *)
(*                lingering once it is ready.  FALSE: as in 1.37.4, it     *)
(*                gets a QUIT and counts nowhere.                          *)
(* HangInRequest is the environment: a process can also hang in a request  *)
(* while it has no QUIT.                                                   *)
(*                                                                         *)
(* Abstractions:                                                           *)
(*   - No clock.  A deadline can end at any moment after it starts, also   *)
(*     for a process that still works.                                     *)
(*   - One application, one context for each process, one request at a     *)
(*     time (WSGI, PHP).  The request deadline "limits": {"timeout"} is    *)
(*     left out, so a request can only wait.                               *)
(*   - A process that got a QUIT takes no more requests, and reads the     *)
(*     QUIT at once.  Port queues, acknowledgements and WebSockets are in  *)
(*     FreeUnitIdleStop.                                                   *)
(*   - The idle timer stops a process while a request waits only when the  *)
(*     process hangs and so does not take it.                              *)
(*   - A prototype does not die before its children.  If one does, nothing *)
(*     kills a child of it that hangs: main sends it only a QUIT, and the  *)
(*     next prototype is not its parent.                                   *)
(*   - A start succeeds unless the deadline ends the process first, and a  *)
(*     prototype forks the starts it has before it reads its QUIT.         *)
(*   - The number of hangs, restarts and replaced processes is bounded.    *)
(*   - SIGKILL ends a process.  A process that ends by itself (a crash,    *)
(*     "limits": {"requests"}) is not modeled: it gets no QUIT and has no  *)
(*     deadline if it hangs on its way out.                                *)
(***************************************************************************)
EXTENDS Integers, FiniteSets

CONSTANTS
    Procs, Reqs, Max,
    Hangs, Restarts, Replaces,      \* how often each can happen
    HangInRequest,
    HardMax, Deadline, TellProto, ProtoTime, WaitForExit,
    CountLate

VARIABLES
    st, gen, hung, due, tell, send, \* the processes
    asked,                          \*   and whether each one was told to
                                    \*   quit, or the prototype tried
    cur, up, told,                  \* the generation; a prototype is known;
                                    \*   prototypes that still have a QUIT to
                                    \*   read
    rq, at,                         \* requests, and the process of each
    left                            \* what the bounds leave

vars == <<st, gen, hung, due, tell, send, asked, cur, up, told, rq, at, left>>

Generations == 0..Restarts

Count(s, S) == Cardinality({p \in Procs : s[p] \in S})

Busy(p) == \E r \in Reqs : rq[r] = "running" /\ at[r] = p

RequestsWait == \E r \in Reqs : rq[r] = "waiting"

(***************************************************************************)
(* The start of a process.                                                 *)
(***************************************************************************)

\* nxt_router_app_can_start(), with "spare": 0.
CanStart(s) ==
    /\ Count(s, {"run", "quit", "starting"})
         + (IF HardMax THEN Count(s, {"linger"}) ELSE 0) < Max
    /\ Count(s, {"starting"}) = 0

\* nxt_router_app_need_start().  A lingering process counts as a reader only
\* for the request that it runs.
NeedStart(s, q, a) ==
    Cardinality({r \in Reqs : q[r] \in {"waiting", "running"}})
      > Count(s, {"run", "quit", "starting"})
        + Cardinality({r \in Reqs : q[r] = "running" /\ s[a[r]] = "linger"})

WantStart(s, q, a) == CanStart(s) /\ NeedStart(s, q, a)

\* Set st, gen and up after a change; "s", "q" and "a" are the values of st, rq
\* and at after it.
StartIfAt(s, q, a, g) ==
    IF WantStart(s, q, a) /\ Count(s, {"off"}) > 0
    THEN LET p == CHOOSE x \in Procs : s[x] = "off"
         IN /\ st' = [s EXCEPT ![p] = "starting"]
            /\ gen' = [gen EXCEPT ![p] = g]
            /\ up' = TRUE
    ELSE /\ st' = s
         /\ gen' = gen
         /\ up' = (up /\ g = cur)

StartIf(s, q, g) == StartIfAt(s, q, at, g)

Init ==
    /\ st = [p \in Procs |-> "off"]
    /\ gen = [p \in Procs |-> 0]
    /\ hung = [p \in Procs |-> FALSE]
    /\ due = [p \in Procs |-> FALSE]
    /\ tell = {}
    /\ send = {}
    /\ asked = [p \in Procs |-> FALSE]
    /\ cur = 0
    /\ up = FALSE
    /\ told = {}
    /\ rq = [r \in Reqs |-> "new"]
    /\ at = [r \in Reqs |-> CHOOSE p \in Procs : TRUE]
    /\ left = [hang |-> Hangs, replace |-> Replaces]

\* nxt_router_app_port_ready().  A process of an older generation gets a QUIT
\* and takes no request.  The start is made again when a request needs it and
\* "max" allows it.  For a process of this generation the demand is looked at
\* only when it takes a request (Take).
StartDone(p) ==
    /\ st[p] = "starting"
    /\ IF gen[p] = cur
       THEN /\ st' = [st EXCEPT ![p] = "run"]
            /\ UNCHANGED <<gen, up, asked>>
       ELSE /\ StartIf([st EXCEPT ![p] = IF CountLate THEN "linger"
                                         ELSE "lost"], rq, cur)
            /\ asked' = [asked EXCEPT ![p] = TRUE]
    /\ UNCHANGED <<hung, due, tell, send, cur, told, rq, at, left>>

(***************************************************************************)
(* The requests.                                                           *)
(***************************************************************************)

\* nxt_router_app_port_get() and nxt_router_app_start_reserve().
Arrive(r) ==
    /\ rq[r] = "new"
    /\ LET q == [rq EXCEPT ![r] = "waiting"]
           none == /\ ~WantStart(st, q, at)
                   /\ Count(st, {"run", "quit", "starting"}) = 0
                   /\ WaitForExit => Count(st, {"linger"}) = 0
       IN /\ rq' = IF none
                   THEN [x \in Reqs |-> IF q[x] = "waiting" THEN "refused"
                                        ELSE q[x]]
                   ELSE q
          /\ StartIf(st, q, cur)
    /\ UNCHANGED <<hung, due, tell, send, asked, cur, told, at, left>>

\* A process that the router stops reads the shared queue until it gets its
\* QUIT.
Take(p, r) ==
    /\ \/ st[p] = "run"
       \/ st[p] \in {"quit", "linger"} /\ ~asked[p] /\ p \in tell \cup send
    /\ gen[p] = cur
    /\ ~hung[p]
    /\ ~Busy(p)
    /\ rq[r] = "waiting"
    /\ rq' = [rq EXCEPT ![r] = "running"]
    /\ at' = [at EXCEPT ![r] = p]
    /\ StartIfAt(st, rq', at', cur)
    /\ UNCHANGED <<hung, due, tell, send, asked, cur, told, left>>

Answer(r) ==
    /\ rq[r] = "running"
    /\ ~hung[at[r]]
    /\ rq' = [rq EXCEPT ![r] = "answered"]
    /\ UNCHANGED <<st, gen, hung, due, tell, send, asked, cur, up, told, at,
                   left>>

(***************************************************************************)
(* The QUIT.                                                               *)
(***************************************************************************)

\* What nxt_router_app_child_quit() does at the prototype, see
\* nxt_proto_child_quit_handler().  A prototype that is not the parent does
\* not find the process: for one of an older prototype the router sends only
\* the QUIT, because that prototype got its own at the restart.  With
\* "quit_timeout": 0 nxt_proto_child_quit() sets no deadline.
Report(p) ==
    due' = [due EXCEPT ![p] = @ \/ (/\ Deadline /\ TellProto /\ ProtoTime
                                   /\ up /\ gen[p] = cur)]

\* nxt_router_adjust_idle_timer().  With a request waiting the process is
\* also taken out of app->processes, in the same step.  If the prototype
\* cannot be told, the process stays idle: then this step is not taken.
IdleQuit(p) ==
    /\ st[p] = "run"
    /\ ~Busy(p)
    /\ RequestsWait => hung[p]
    /\ StartIf([st EXCEPT ![p] = IF RequestsWait THEN "linger" ELSE "quit"],
               rq, cur)
    /\ Report(p)
    /\ send' = send \cup {p}
    /\ UNCHANGED <<hung, tell, asked, cur, told, rq, at, left>>

\* nxt_router_app_quit_expire(), nxt_router_app_quit_slot_free().
Expire(p) ==
    /\ st[p] = "quit"
    /\ ~Busy(p)
    /\ StartIf([st EXCEPT ![p] = "linger"], rq, cur)
    /\ UNCHANGED <<hung, due, tell, send, asked, cur, told, rq, at, left>>

\* nxt_router_app_port_replace(): the process can have a request.
Replace(p) ==
    /\ left.replace > 0
    /\ st[p] = "run"
    /\ StartIf([st EXCEPT ![p] = "linger"], rq, cur)
    /\ tell' = tell \cup {p}
    /\ left' = [left EXCEPT !.replace = @ - 1]
    /\ UNCHANGED <<hung, due, send, asked, cur, told, rq, at>>

\* nxt_router_app_replace_quit(), also from nxt_router_app_quit_again().
Tell(p) ==
    /\ p \in tell
    /\ tell' = tell \ {p}
    /\ send' = send \cup {p}
    /\ Report(p)
    /\ UNCHANGED <<st, gen, hung, asked, cur, up, told, rq, at, left>>

\* The QUIT reaches the process.  Its deadline can be over before that.
SendQuit(p) ==
    /\ p \in send
    /\ send' = send \ {p}
    /\ asked' = [asked EXCEPT ![p] = TRUE]
    /\ UNCHANGED <<st, gen, hung, due, tell, cur, up, told, rq, at, left>>

\* nxt_router_app_restart_handler(), nxt_router_app_restart_slots().  The
\* requests that wait go to the new queue.  No old process reads it, so none
\* of them counts as a reader from now on.
Restart ==
    /\ cur < Restarts
    /\ cur' = cur + 1
    /\ told' = told \cup {cur}
    /\ StartIf([p \in Procs |-> IF st[p] \in {"run", "quit"} THEN "linger"
                                ELSE st[p]], rq, cur + 1)
    /\ UNCHANGED <<hung, due, tell, send, asked, rq, at, left>>

\* nxt_proto_quit_handler(), nxt_proto_quit_children(): also for a child that
\* has not announced itself.  The router counts that one as "starting" until it
\* does.
ProtoQuit(g) ==
    /\ g \in told
    /\ told' = told \ {g}
    /\ LET mine == {p \in Procs : gen[p] = g /\ st[p] # "off"}
       IN /\ asked' = [p \in Procs |-> asked[p] \/ p \in mine]
          /\ due' = [p \in Procs |-> due[p]
                                    \/ (p \in mine /\ Deadline /\ ProtoTime)]
    /\ UNCHANGED <<st, gen, hung, tell, send, cur, up, rq, at, left>>

(***************************************************************************)
(* The end of a process.                                                   *)
(***************************************************************************)

\* nxt_router_app_port_close(), and nxt_router_app_start_again() for a process
\* that had not announced itself.  The engine of a request that is cut can
\* release it after the router has closed the port: then the request still
\* counts as demand, with no reader for it, and can start one more process.
Gone(p) ==
    /\ rq' = [r \in Reqs |-> IF rq[r] = "running" /\ at[r] = p THEN "cut"
                             ELSE rq[r]]
    /\ \E q \in {rq, rq'} : StartIf([st EXCEPT ![p] = "off"], q, cur)
    /\ hung' = [hung EXCEPT ![p] = FALSE]
    /\ due' = [due EXCEPT ![p] = FALSE]
    /\ asked' = [asked EXCEPT ![p] = FALSE]
    /\ tell' = tell \ {p}
    /\ send' = send \ {p}
    /\ UNCHANGED <<cur, told, at, left>>

\* A report that the prototype reads after the end of the process is not in
\* this model: it names a process that the prototype no longer has.
Exit(p) ==
    /\ st[p] \in {"quit", "linger", "lost"}
    /\ asked[p]
    /\ ~hung[p]
    /\ ~Busy(p)
    /\ Gone(p)

\* nxt_proto_quit_expire().
Kill(p) ==
    /\ Deadline
    /\ IF ProtoTime THEN due[p]
       ELSE st[p] \in {"quit", "linger", "lost"} /\ up /\ gen[p] = cur
    /\ Gone(p)

Hang(p) ==
    /\ left.hang > 0
    /\ st[p] # "off"
    /\ ~hung[p]
    /\ HangInRequest \/ ~Busy(p) \/ asked[p]
    /\ hung' = [hung EXCEPT ![p] = TRUE]
    /\ left' = [left EXCEPT !.hang = @ - 1]
    /\ UNCHANGED <<st, gen, due, tell, send, asked, cur, up, told, rq, at>>

(***************************************************************************)
(* The specification.                                                      *)
(***************************************************************************)

Next ==
    \/ \E p \in Procs : \/ StartDone(p) \/ IdleQuit(p) \/ Expire(p)
                        \/ Replace(p) \/ Tell(p) \/ SendQuit(p)
                        \/ Exit(p) \/ Kill(p) \/ Hang(p)
                        \/ \E r \in Reqs : Take(p, r)
    \/ \E r \in Reqs : Arrive(r) \/ Answer(r)
    \/ \E g \in Generations : ProtoQuit(g)
    \/ Restart

\* There is no fairness for a new request, a hang, a restart or a replaced
\* process.
Fairness ==
    /\ \A p \in Procs : /\ WF_vars(StartDone(p)) /\ WF_vars(Expire(p))
                        /\ WF_vars(Tell(p)) /\ WF_vars(SendQuit(p))
                        /\ WF_vars(Exit(p)) /\ WF_vars(Kill(p))
                        /\ WF_vars(RequestsWait /\ IdleQuit(p))
    /\ \A r \in Reqs : /\ WF_vars(Answer(r))
                       /\ WF_vars(\E p \in Procs : Take(p, r))
    /\ \A g \in Generations : WF_vars(ProtoQuit(g))

Spec == Init /\ [][Next]_vars /\ Fairness

(***************************************************************************)
(* Properties.                                                             *)
(***************************************************************************)

TypeOK ==
    /\ st \in [Procs -> {"off", "starting", "run", "quit", "linger", "lost"}]
    /\ gen \in [Procs -> Generations]
    /\ hung \in [Procs -> BOOLEAN]
    /\ due \in [Procs -> BOOLEAN]
    /\ tell \subseteq Procs
    /\ send \subseteq Procs
    /\ asked \in [Procs -> BOOLEAN]
    /\ cur \in Generations
    /\ up \in BOOLEAN
    /\ told \subseteq Generations
    /\ rq \in [Reqs -> {"new", "waiting", "running", "answered", "cut",
                        "refused"}]
    /\ at \in [Reqs -> Procs]
    /\ left \in [hang : 0..Hangs, replace : 0..Replaces]

\* "processes": {"max"} bounds the processes that live.
MaxBound == Count(st, {"starting", "run", "quit", "linger", "lost"})
                <= Max

\* No request gets 503 because a process that got a QUIT holds the slot.
NotRefused == \A r \in Reqs : rq[r] # "refused"

\* A deadline runs only for a process that got a QUIT, see asked, or that the
\* router is about to send one.
DueAfterQuit == \A p \in Procs : due[p] => (asked[p] \/ p \in send)

\* With a deadline configured, and as long as the prototype lives: for each
\* process that got a QUIT it runs, or its prototype still has to read its own
\* QUIT, which starts it.
QuitHasDeadline == \A p \in Procs : asked[p] => (due[p] \/ gen[p] \in told)

\* A process takes a request that waits, in the end.
Served == \A r \in Reqs : rq[r] = "waiting" ~> rq[r] = "running"

\* A process that the router or the prototype stops ends.
Ends ==
    \A p \in Procs :
        st[p] \in {"quit", "linger", "lost"}
            ~> st[p] \notin {"quit", "linger", "lost"}

\* The same while the router has a prototype.  After a restart that one is not
\* the parent of an old process.
EndsWithProto ==
    \A p \in Procs :
        (st[p] \in {"quit", "linger", "lost"} /\ up)
            ~> (st[p] \notin {"quit", "linger", "lost"} \/ ~up)
=============================================================================
