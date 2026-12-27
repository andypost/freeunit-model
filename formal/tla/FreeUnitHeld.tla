---------------------------- MODULE FreeUnitHeld ----------------------------
\* One request with a body in a file, from the acknowledgement until its end,
\* when the process that took it dies (FreeUnit master 0480a1f9b, freeunit
\* d8afbdef).  libunit marks a request that it holds until the body comes
\* (nxt_unit_request_hold()) and clears the mark right before the request
\* handler (nxt_unit_request_unhold()).  On REMOVE_PID the router sends a
\* marked request to another process: nxt_router_app_redispatch().
\*
\* The router looks at the mark (nxt_router_request_held()), then asks whether
\* anybody can still act on the memory (nxt_port_mmap_holder_gone(): no
\* process with that pid and no lock on the segment), then looks at the mark
\* again.
\*
\* Each switch is TRUE for master and FALSE for the system without one rule:
\*   Redispatch   the router sends a held request again
\*   UnholdFirst  the mark is cleared before the request handler runs
\*   HolderCheck  the router asks whether the holder is gone
\*   SecondLook   the router reads the mark again after that
\*
\* Not in the model: a request without the mark (data handler, Python ASGI, a
\* body in memory), reuse of the released memory for another request, other
\* systems than Linux (every request stays), timers, a full shared queue, the
\* drain of the ports before REMOVE_PID (FreeUnitRemovePid).

EXTENDS Naturals

CONSTANTS
    Deaths,      \* most processes that die with the request
    Limit,       \* NXT_ROUTER_REDISPATCH_MAX
    Fork,        \* TRUE: a child of the process can go on after it
    ProtoDeath,  \* TRUE: REMOVE_PID can come for a live process
    Redispatch, UnholdFirst, HolderCheck, SecondLook

VARIABLES
    st,       \* "queued", "held" (acknowledged), "body" (about to call the
              \*   handler), "run" (the application saw it), "done", "failed"
    mark,     \* the HELD bit in shared memory
    pid,      \* a process with the pid of the holder exists
    actor,    \* somebody has the memory mapped and can go on: it, or a child
    removed,  \* REMOVE_PID is with the router
    look,     \* "none", "marked", "gone": the steps of the router
    tries,    \* redispatched
    died,     \* processes that died with the request
    seen,     \* application code saw the request
    proto,    \* a prototype death happened
    double,   \* the request was sent again although it ran or could run
    lost      \* a marked request got 503 under the limit

vars == <<st, mark, pid, actor, removed, look, tries, died, seen, proto,
          double, lost>>

Init ==
    /\ st = "queued" /\ mark = FALSE /\ pid = TRUE /\ actor = TRUE
    /\ removed = FALSE /\ look = "none" /\ tries = 0 /\ died = 0
    /\ seen = FALSE /\ proto = FALSE /\ double = FALSE /\ lost = FALSE

Open == st \notin {"done", "failed"}

\* The worker takes it from the shared queue.  The mark is set before the
\* acknowledgement is sent.
Take ==
    /\ st = "queued" /\ actor
    /\ st' = "held" /\ mark' = TRUE
    /\ UNCHANGED <<pid, actor, removed, look, tries, died, seen, proto,
                   double, lost>>

\* The body is complete.
Body ==
    /\ st = "held" /\ actor
    /\ st' = "body"
    /\ mark' = IF UnholdFirst THEN FALSE ELSE mark
    /\ UNCHANGED <<pid, actor, removed, look, tries, died, seen, proto,
                   double, lost>>

Handler ==
    /\ st = "body" /\ actor
    /\ st' = "run" /\ seen' = TRUE
    /\ UNCHANGED <<mark, pid, actor, removed, look, tries, died, proto,
                   double, lost>>

\* The late unhold of the mutant.
Unhold ==
    /\ st = "run" /\ actor /\ mark
    /\ mark' = FALSE
    /\ UNCHANGED <<st, pid, actor, removed, look, tries, died, seen, proto,
                   double, lost>>

Respond ==
    /\ st = "run" /\ actor
    /\ st' = "done" /\ mark' = FALSE
    /\ UNCHANGED <<pid, actor, removed, look, tries, died, seen, proto,
                   double, lost>>

\* The process dies.  With Fork a child can keep the memory and go on.
Die ==
    /\ st \in {"held", "body", "run"} /\ pid /\ died < Deaths
    /\ pid' = FALSE /\ died' = died + 1 /\ removed' = TRUE
    /\ actor' \in (IF Fork THEN BOOLEAN ELSE {FALSE})
    /\ UNCHANGED <<st, mark, look, tries, seen, proto, double, lost>>

ChildExit ==
    /\ ~pid /\ actor /\ actor' = FALSE
    /\ UNCHANGED <<st, mark, pid, removed, look, tries, died, seen, proto,
                   double, lost>>

\* The prototype dies: REMOVE_PID comes for a process that lives.
PrototypeDies ==
    /\ ProtoDeath /\ ~proto /\ pid /\ st \in {"held", "body", "run"}
    /\ proto' = TRUE /\ removed' = TRUE
    /\ UNCHANGED <<st, mark, pid, actor, look, tries, died, seen, double,
                   lost>>

\* The router answers 503 and forgets the request.
Fail ==
    /\ st' = "failed" /\ removed' = FALSE /\ look' = "none"
    /\ lost' = (lost \/ (mark /\ ~actor /\ tries < Limit))
    /\ UNCHANGED <<mark, pid, actor, tries, died, seen, proto, double>>

\* The request goes to the shared queue again, for a new process.
Again ==
    /\ st' = "queued" /\ removed' = FALSE /\ look' = "none"
    /\ tries' = tries + 1
    /\ double' = (double \/ seen \/ actor)
    /\ mark' = FALSE /\ pid' = TRUE /\ actor' = TRUE
    /\ UNCHANGED <<died, seen, proto, lost>>

Removed == removed /\ Open /\ st # "queued"

Look1 ==
    /\ Removed /\ look = "none"
    /\ IF Redispatch /\ tries < Limit /\ mark
          THEN /\ look' = "marked"
               /\ UNCHANGED <<st, mark, pid, actor, removed, tries, died,
                              seen, proto, double, lost>>
          ELSE Fail

Holder ==
    /\ Removed /\ look = "marked"
    /\ IF HolderCheck /\ (pid \/ actor)
          THEN Fail
          ELSE /\ look' = "gone"
               /\ UNCHANGED <<st, mark, pid, actor, removed, tries, died,
                              seen, proto, double, lost>>

Look2 ==
    /\ Removed /\ look = "gone"
    /\ IF SecondLook => mark THEN Again ELSE Fail

Router == Look1 \/ Holder \/ Look2

Next ==
    \/ Take \/ Body \/ Handler \/ (~UnholdFirst /\ Unhold) \/ Respond
    \/ Die \/ ChildExit \/ PrototypeDies \/ Router

Spec == Init /\ [][Next]_vars
FairSpec ==
    Spec /\ WF_vars(Take) /\ WF_vars(Body) /\ WF_vars(Handler)
         /\ WF_vars(Respond) /\ WF_vars(Router)

\* Application code runs a request at most once.
RunsOnce == ~double

\* A request that still has its mark, whose holder is gone, is not
\* answered with 503 while the limit allows another try.
HeldKept == ~lost

Bounded == tries <= Limit

\* The request gets an answer, unless a child of its holder keeps the memory
\* for ever.  A child that exits later gives no excuse.
Answered == <>(st \in {"done", "failed"}) \/ <>[](~pid /\ actor)
=============================================================================
