------------------------ MODULE FreeUnitQuitDeadline ------------------------
(***************************************************************************)
(* A process that does not exit after a QUIT: it counts against            *)
(* "processes": {"max"}, and its prototype kills it when                   *)
(* "limits": {"quit_timeout"} is over.  This is freeunit#1255, a draft for *)
(* 1.38, at 59d419ed (decision D-1.38-14 of freeunit#1197).                *)
(*                                                                         *)
(* FreeUnitIdleStop has the idle timer of 1.37.4 in detail, where a        *)
(* process that does not exit gives its slot back.  This module keeps only *)
(* what the new rule needs, and adds the prototype and a restart.          *)
(*                                                                         *)
(* A process p:                                                            *)
(*   "starting"  counted in app->pending_processes                         *)
(*   "run"       counted in app->processes                                 *)
(*   "quit"      as "run", and it got a QUIT                               *)
(*   "linger"    it got a QUIT and is out of app->processes; it counts in  *)
(*               app->lingering_processes until it exits                   *)
(*   "lost"      it got a QUIT and counts nowhere (CountLate FALSE)        *)
(* gen[p] is the prototype that forked it.  A restart starts a new         *)
(* generation: the old prototype gets a QUIT and tells its children, and   *)
(* the router has no prototype (up FALSE) until the next start.            *)
(* due[p] says that a deadline runs for p.  tell holds the processes whose *)
(* QUIT the router has sent and has not yet reported (child_quit): a       *)
(* restart can come between the two.                                       *)
(*                                                                         *)
(* Switches, all TRUE in freeunit#1255:                                    *)
(*   HardMax      lingering processes count in nxt_router_app_can_start(). *)
(*                FALSE is 1.37.4.                                         *)
(*   Deadline     "quit_timeout" is not 0.                                 *)
(*   TellProto    the router sends child_quit after its own QUIT.          *)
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
(*   - A start always succeeds, and a prototype forks the starts it has    *)
(*     before it reads its QUIT.                                           *)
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
    st, gen, hung, due, tell,       \* the processes
    cur, up, told,                  \* the generation; a prototype is known;
                                    \*   prototypes that still have a QUIT to
                                    \*   read
    rq, at,                         \* requests, and the process of each
    left                            \* what the bounds leave

vars == <<st, gen, hung, due, tell, cur, up, told, rq, at, left>>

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
NeedStart(s, q) ==
    Cardinality({r \in Reqs : q[r] \in {"waiting", "running"}})
      > Count(s, {"run", "quit", "starting"})
        + Cardinality({r \in Reqs : q[r] = "running" /\ s[at[r]] = "linger"})

WantStart(s, q) == CanStart(s) /\ NeedStart(s, q)

\* Set st, gen and up after a change; "s" and "q" are the values after it.
StartIf(s, q, g) ==
    IF WantStart(s, q) /\ Count(s, {"off"}) > 0
    THEN LET p == CHOOSE x \in Procs : s[x] = "off"
         IN /\ st' = [s EXCEPT ![p] = "starting"]
            /\ gen' = [gen EXCEPT ![p] = g]
            /\ up' = TRUE
    ELSE /\ st' = s
         /\ gen' = gen
         /\ up' = (up /\ g = cur)

Init ==
    /\ st = [p \in Procs |-> "off"]
    /\ gen = [p \in Procs |-> 0]
    /\ hung = [p \in Procs |-> FALSE]
    /\ due = [p \in Procs |-> FALSE]
    /\ tell = {}
    /\ cur = 0
    /\ up = FALSE
    /\ told = {}
    /\ rq = [r \in Reqs |-> "new"]
    /\ at = [r \in Reqs |-> CHOOSE p \in Procs : TRUE]
    /\ left = [hang |-> Hangs, replace |-> Replaces]

\* nxt_router_app_port_ready().  A process of an older generation gets a QUIT
\* and takes no request.  The start is made again when "max" allows it.
StartDone(p) ==
    /\ st[p] = "starting"
    /\ StartIf([st EXCEPT ![p] = IF gen[p] = cur THEN "run"
                                 ELSE IF CountLate THEN "linger"
                                 ELSE "lost"],
               rq, cur)
    /\ UNCHANGED <<hung, due, tell, cur, told, rq, at, left>>

(***************************************************************************)
(* The requests.                                                           *)
(***************************************************************************)

\* nxt_router_app_port_get() and nxt_router_app_start_reserve().
Arrive(r) ==
    /\ rq[r] = "new"
    /\ LET q == [rq EXCEPT ![r] = "waiting"]
           none == /\ ~WantStart(st, q)
                   /\ Count(st, {"run", "quit", "starting"}) = 0
                   /\ WaitForExit => Count(st, {"linger"}) = 0
       IN /\ rq' = IF none
                   THEN [x \in Reqs |-> IF q[x] = "waiting" THEN "refused"
                                        ELSE q[x]]
                   ELSE q
          /\ StartIf(st, q, cur)
    /\ UNCHANGED <<hung, due, tell, cur, told, at, left>>

Take(p, r) ==
    /\ st[p] = "run"
    /\ gen[p] = cur
    /\ ~hung[p]
    /\ ~Busy(p)
    /\ rq[r] = "waiting"
    /\ rq' = [rq EXCEPT ![r] = "running"]
    /\ at' = [at EXCEPT ![r] = p]
    /\ StartIf(st, rq', cur)
    /\ UNCHANGED <<hung, due, tell, cur, told, left>>

Answer(r) ==
    /\ rq[r] = "running"
    /\ ~hung[at[r]]
    /\ rq' = [rq EXCEPT ![r] = "answered"]
    /\ UNCHANGED <<st, gen, hung, due, tell, cur, up, told, at, left>>

(***************************************************************************)
(* The QUIT.                                                               *)
(***************************************************************************)

\* nxt_router_adjust_idle_timer().  With a request waiting the process is
\* also taken out of app->processes, in the same step.
IdleQuit(p) ==
    /\ st[p] = "run"
    /\ ~Busy(p)
    /\ RequestsWait => hung[p]
    /\ StartIf([st EXCEPT ![p] = IF RequestsWait THEN "linger" ELSE "quit"],
               rq, cur)
    /\ tell' = tell \cup {p}
    /\ UNCHANGED <<hung, due, cur, told, rq, at, left>>

\* nxt_router_app_quit_expire(), nxt_router_app_quit_slot_free().
Expire(p) ==
    /\ st[p] = "quit"
    /\ ~Busy(p)
    /\ StartIf([st EXCEPT ![p] = "linger"], rq, cur)
    /\ UNCHANGED <<hung, due, tell, cur, told, rq, at, left>>

\* nxt_router_app_port_replace(): the process can have a request.
Replace(p) ==
    /\ left.replace > 0
    /\ st[p] = "run"
    /\ StartIf([st EXCEPT ![p] = "linger"], rq, cur)
    /\ tell' = tell \cup {p}
    /\ left' = [left EXCEPT !.replace = @ - 1]
    /\ UNCHANGED <<hung, due, cur, told, rq, at>>

\* nxt_router_app_child_quit() and nxt_proto_child_quit_handler().  A
\* prototype that is not the parent does not find the process.
Tell(p) ==
    /\ p \in tell
    /\ tell' = tell \ {p}
    /\ due' = [due EXCEPT ![p] = @ \/ (/\ TellProto /\ ProtoTime
                                       /\ up /\ gen[p] = cur)]
    /\ UNCHANGED <<st, gen, hung, cur, up, told, rq, at, left>>

\* nxt_router_app_restart_handler().  The requests that wait go to the new
\* queue.
Restart ==
    /\ cur < Restarts
    /\ cur' = cur + 1
    /\ told' = told \cup {cur}
    /\ StartIf(st, rq, cur + 1)
    /\ UNCHANGED <<hung, due, tell, rq, at, left>>

\* nxt_proto_quit_handler(), nxt_proto_quit_children().
ProtoQuit(g) ==
    /\ g \in told
    /\ \A p \in Procs : ~(gen[p] = g /\ st[p] = "starting")
    /\ told' = told \ {g}
    /\ LET mine == {p \in Procs : gen[p] = g /\ st[p] # "off"}
       IN /\ st' = [p \in Procs |-> IF p \in mine /\ st[p] = "run"
                                    THEN "quit" ELSE st[p]]
          /\ due' = [p \in Procs |-> due[p] \/ (p \in mine /\ ProtoTime)]
    /\ UNCHANGED <<gen, hung, tell, cur, up, rq, at, left>>

(***************************************************************************)
(* The end of a process.                                                   *)
(***************************************************************************)

\* nxt_router_app_port_close().
Gone(p) ==
    /\ rq' = [r \in Reqs |-> IF rq[r] = "running" /\ at[r] = p THEN "cut"
                             ELSE rq[r]]
    /\ StartIf([st EXCEPT ![p] = "off"], rq', cur)
    /\ hung' = [hung EXCEPT ![p] = FALSE]
    /\ due' = [due EXCEPT ![p] = FALSE]
    /\ UNCHANGED <<tell, cur, told, at, left>>

\* The report of the router comes before REMOVE_PID in this model: a late
\* one names a process that the prototype no longer has.
Exit(p) ==
    /\ st[p] \in {"quit", "linger", "lost"}
    /\ p \notin tell
    /\ ~hung[p]
    /\ ~Busy(p)
    /\ Gone(p)

\* nxt_proto_quit_expire().
Kill(p) ==
    /\ Deadline
    /\ p \notin tell
    /\ IF ProtoTime THEN due[p]
       ELSE st[p] \in {"quit", "linger"} /\ up /\ gen[p] = cur
    /\ Gone(p)

Hang(p) ==
    /\ left.hang > 0
    /\ st[p] # "off"
    /\ ~hung[p]
    /\ HangInRequest \/ ~Busy(p) \/ st[p] # "run"
    /\ hung' = [hung EXCEPT ![p] = TRUE]
    /\ left' = [left EXCEPT !.hang = @ - 1]
    /\ UNCHANGED <<st, gen, due, tell, cur, up, told, rq, at>>

(***************************************************************************)
(* The specification.                                                      *)
(***************************************************************************)

Next ==
    \/ \E p \in Procs : \/ StartDone(p) \/ IdleQuit(p) \/ Expire(p)
                        \/ Replace(p) \/ Tell(p) \/ Exit(p) \/ Kill(p)
                        \/ Hang(p) \/ \E r \in Reqs : Take(p, r)
    \/ \E r \in Reqs : Arrive(r) \/ Answer(r)
    \/ \E g \in Generations : ProtoQuit(g)
    \/ Restart

\* There is no fairness for a new request, a hang, a restart or a replaced
\* process.
Fairness ==
    /\ \A p \in Procs : /\ WF_vars(StartDone(p)) /\ WF_vars(Expire(p))
                        /\ WF_vars(Tell(p)) /\ WF_vars(Exit(p))
                        /\ WF_vars(Kill(p))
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

\* A deadline runs only for a process that got a QUIT.
DueAfterQuit == \A p \in Procs : due[p] => st[p] \in {"quit", "linger", "lost"}

\* A process takes a request that waits, in the end.
Served == \A r \in Reqs : rq[r] = "waiting" ~> rq[r] # "waiting"

\* A process that got a QUIT ends.
Ends ==
    \A p \in Procs :
        st[p] \in {"quit", "linger"} ~> st[p] \notin {"quit", "linger"}
=============================================================================
