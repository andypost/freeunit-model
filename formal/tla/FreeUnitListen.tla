--------------------------- MODULE FreeUnitListen ---------------------------
(***************************************************************************)
(* The hand-over of the listen sockets when the router applies a new       *)
(* configuration, at FreeUnit master 65c54c875.  The router main thread    *)
(* sorts the listeners into keeping, updating, creating and deleting,      *)
(* posts one job per listener to each engine, and answers when every job   *)
(* is acknowledged.  FreeUnitConfig has the control plane above this; it   *)
(* has no engines and no draining listener.                                *)
(*                                                                         *)
(* Steps and C functions:                                                  *)
(*   Begin     nxt_router_listen_socket_find, nxt_router_listen_socket_   *)
(*             rpc_create, nxt_main_listening_socket (bind)                *)
(*   Commit    nxt_router_conf_apply, nxt_router_socket_confs_detach,      *)
(*             nxt_router_engines_post                                     *)
(*   Rollback  nxt_router_conf_error                                       *)
(*   Job       nxt_router_listen_socket_create, _update, _delete,          *)
(*             nxt_router_listen_socket_release_stale                      *)
(*   Close     nxt_router_listen_socket_close (phase 1 of the close)       *)
(*   Finish    nxt_router_listen_socket_close_finish,                      *)
(*             nxt_router_listen_socket_release                            *)
(*   Accept, ConnClose  a connection holds the socket configuration;       *)
(*             nxt_router_conf_release frees it                            *)
(*   Reply     nxt_router_conf_ready                                       *)
(*                                                                         *)
(* A socket configuration is <<apply number, address>>.  It lives while a  *)
(* listener, a stale joint or a connection holds it.                       *)
(*                                                                         *)
(* Switches.  TRUE is master.                                              *)
(*   Detach        084e5891: keeping and deleting confs are unlinked from  *)
(*                 the static lists.  FALSE: the release of a replaced     *)
(*                 conf during a later apply empties the list that it was  *)
(*                 linked to.                                              *)
(*   AckLast       94553347: a listener with no connection is              *)
(*                 acknowledged after its socket is closed.  FALSE: before.*)
(*   HoldOnFail    1acaf803: an engine that cannot allocate the listen     *)
(*                 event keeps its socket reference (a stale joint).       *)
(*                 FALSE: it drops a reference that it did not take, and   *)
(*                 does not acknowledge the job.                           *)
(***************************************************************************)
EXTENDS Integers, Sequences, FiniteSets

CONSTANTS
    Engines, Addr,
    Plan,               \* sequence of listener sets, one per PUT
    MaxConns,           \* connections accepted in the whole run
    MaxFail,            \* applies that fail after the bind (an application)
    MaxLevFail,         \* failed listen event allocations
    Detach, AckLast, HoldOnFail

PlanMC == <<{"a"}, {"a", "b"}, {}, {"a"}>>
PlanKeepMC == <<{"a"}, {"a"}, {"a", "b"}, {"a"}>>

MaxLs == Len(Plan) * Cardinality(Addr)
LS == 1..MaxLs
NoConf == <<0, "none">>

VARIABLES
    nls,        \* number of sockets made so far
    ls,         \* [LS -> [addr, open, count]]
    lev,        \* [Engines -> [LS -> [st, conf, ack]]]
    stale,      \* [Engines -> [LS -> conf or NoConf]]
    conns,      \* set of [id, e, s, conf]
    sockets,    \* router->sockets: set of <<conf, s>>
    keeping, updating, creating,
    linked,     \* replaced confs still linked to a static list (Detach FALSE)
    jobs,       \* [Engines -> Seq of [kind, s, conf]]
    waiting,    \* jobs not yet acknowledged
    k,          \* number of the next PUT
    phase,      \* "idle", "begun", "posted"
    running,    \* listeners of the last successful PUT
    nconn, nfail, nlevfail,
    early,      \* sockets that an engine acknowledged with a connection open
    selfInUse,  \* a bind failed on a socket the router holds and does not drain
    earlyReply  \* a success was answered while a removed socket was still open

vars == <<nls, ls, lev, stale, conns, sockets, keeping, updating, creating,
          linked, jobs, waiting, k, phase, running, nconn, nfail, nlevfail,
          selfInUse, earlyReply, early>>

NoLev == [st |-> "none", conf |-> NoConf, ack |-> FALSE]

Init ==
    /\ nls = 0
    /\ ls = [s \in LS |-> [addr |-> "none", open |-> FALSE, count |-> 0]]
    /\ lev = [e \in Engines |-> [s \in LS |-> NoLev]]
    /\ stale = [e \in Engines |-> [s \in LS |-> NoConf]]
    /\ conns = {} /\ sockets = {} /\ keeping = {} /\ updating = {}
    /\ creating = {} /\ linked = {}
    /\ jobs = [e \in Engines |-> <<>>]
    /\ waiting = 0 /\ k = 1 /\ phase = "idle" /\ running = {}
    /\ nconn = 0 /\ nfail = 0 /\ nlevfail = 0
    /\ selfInUse = FALSE /\ earlyReply = FALSE /\ early = {}

Draining(s) ==
    \E e \in Engines : lev[e][s].st \in {"closing", "draining"}

\* The confs that a listener, a stale joint or a connection holds, given the
\* new values of these.
Held(l, st, c) ==
    {l[e][s].conf : e \in Engines, s \in LS}
    \cup {st[e][s] : e \in Engines, s \in LS}
    \cup {x.conf : x \in c}

\* A conf that nothing holds any more is unlinked from the list that it is in.
\* A conf that is still linked to a static list, released while an apply uses
\* that list, takes the entries of the list with it.
Release(l, st, c) ==
    LET gone == (Held(lev, stale, conns) \ Held(l, st, c)) \ {NoConf}
        hit == {x \in linked : x.conf \in gone}
        lost(list) == phase = "begun" /\ \E x \in hit : x.list = list
    IN \* During an apply, "sockets" is the deleting list.
       /\ sockets' = IF lost("deleting") THEN {}
                     ELSE {x \in sockets : x.conf \notin gone}
       /\ keeping' = IF lost("keeping") THEN {} ELSE keeping
       /\ linked' = linked \ hit

CloseIfLast(t, s) ==
    [t EXCEPT ![s].count = @ - 1,
              ![s].open = IF t[s].count = 1 THEN FALSE ELSE @]

-----------------------------------------------------------------------------
(* The router main thread.                                                 *)

Old(a) == {x \in sockets : x.conf[2] = a}

Begin ==
    /\ phase = "idle" /\ k <= Len(Plan)
    /\ LET new == {a \in Plan[k] : Old(a) = {}}
           busy == {a \in new : \E s \in LS : ls[s].open /\ ls[s].addr = a}
       IN IF busy # {}
          THEN \* EADDRINUSE: the apply fails before it changes anything.
               /\ selfInUse' = (selfInUse \/
                     \E s \in LS : ls[s].open /\ ls[s].addr \in busy
                                   /\ ~Draining(s))
               /\ k' = k + 1
               /\ UNCHANGED <<nls, ls, sockets, keeping, updating, creating,
                              phase>>
          ELSE LET n == Cardinality(new)
                   f == CHOOSE f \in [new -> (nls+1)..(nls+n)] :
                           \A a, b \in new : f[a] = f[b] => a = b
               IN /\ nls' = nls + n
                  /\ ls' = [s \in LS |->
                        IF \E a \in new : f[a] = s
                        THEN [addr |-> CHOOSE a \in new : f[a] = s,
                              open |-> TRUE, count |-> 0]
                        ELSE ls[s]]
                  /\ keeping' = {x \in sockets : x.conf[2] \in Plan[k]}
                  /\ sockets' = {x \in sockets : x.conf[2] \notin Plan[k]}
                  /\ updating' = {[conf |-> <<k, x.conf[2]>>, s |-> x.s] :
                                    x \in keeping'}
                  /\ creating' = {[conf |-> <<k, a>>, s |-> f[a]] : a \in new}
                  /\ phase' = "begun"
                  /\ UNCHANGED <<k, selfInUse>>
    /\ UNCHANGED <<lev, stale, conns, linked, jobs, waiting, running, nconn,
                   nfail, nlevfail, earlyReply, early>>

Rollback ==
    /\ phase = "begun" /\ nfail < MaxFail
    /\ nfail' = nfail + 1
    /\ ls' = [s \in LS |->
                IF \E x \in creating : x.s = s
                THEN [ls[s] EXCEPT !.open = FALSE] ELSE ls[s]]
    /\ sockets' = sockets \cup keeping
    /\ keeping' = {} /\ updating' = {} /\ creating' = {}
    /\ phase' = "idle" /\ k' = k + 1
    /\ UNCHANGED <<nls, lev, stale, conns, linked, jobs, waiting, running,
                   nconn, nlevfail, selfInUse, earlyReply, early>>

RECURSIVE SeqOf(_)
SeqOf(S) ==
    IF S = {} THEN <<>>
    ELSE LET x == CHOOSE x \in S : TRUE IN <<x>> \o SeqOf(S \ {x})

Commit ==
    /\ phase = "begun"
    /\ LET deleting == sockets
           new == {[kind |-> "create", s |-> x.s, conf |-> x.conf] :
                     x \in creating}
           upd == {[kind |-> "update", s |-> x.s, conf |-> x.conf] :
                     x \in updating}
           del == {[kind |-> "delete", s |-> x.s, conf |-> x.conf] :
                     x \in deleting}
           all == SeqOf(new) \o SeqOf(upd) \o SeqOf(del)
       IN /\ jobs' = [e \in Engines |-> jobs[e] \o all]
          /\ waiting' = Cardinality(Engines) * Len(all)
          /\ linked' = IF Detach THEN linked
                       ELSE linked
                            \cup {[conf |-> x.conf, list |-> "keeping"] :
                                    x \in keeping}
                            \cup {[conf |-> x.conf, list |-> "deleting"] :
                                    x \in deleting}
    /\ sockets' = updating \cup creating
    /\ keeping' = {} /\ updating' = {} /\ creating' = {}
    /\ phase' = "posted"
    /\ UNCHANGED <<nls, ls, lev, stale, conns, k, running, nconn, nfail,
                   nlevfail, selfInUse, earlyReply, early>>

Reply ==
    /\ phase = "posted" /\ waiting = 0
    /\ earlyReply' = (earlyReply \/
          \E s \in LS :
             /\ ls[s].open /\ ls[s].addr \in running \ Plan[k]
             /\ s \notin early
             /\ ~\E x \in conns : x.s = s
             /\ \A e \in Engines : stale[e][s] = NoConf)
    /\ running' = Plan[k]
    /\ phase' = "idle" /\ k' = k + 1
    /\ UNCHANGED <<nls, ls, lev, stale, conns, sockets, keeping, updating,
                   creating, linked, jobs, waiting, nconn, nfail, nlevfail,
                   selfInUse, early>>

-----------------------------------------------------------------------------
(* The engines.                                                            *)

\* The create job of engine e.  It takes a reference, then allocates the
\* listen event.
CreateOn(e, j, l, st, t, fail) ==
    IF fail
    THEN IF HoldOnFail
         THEN /\ t' = [t EXCEPT ![j.s].count = @ + 1]
              /\ lev' = l
              /\ stale' = [st EXCEPT ![e][j.s] = j.conf]
         ELSE /\ t' = CloseIfLast(t, j.s)
              /\ lev' = l
              /\ stale' = st
    ELSE /\ t' = [t EXCEPT ![j.s].count = @ + 1]
         /\ lev' = [l EXCEPT ![e][j.s] =
                      [st |-> "active", conf |-> j.conf, ack |-> FALSE]]
         /\ stale' = st

Job(e) ==
    /\ jobs[e] # <<>>
    /\ LET j == Head(jobs[e])
           s == j.s
       IN
       /\ jobs' = [jobs EXCEPT ![e] = Tail(@)]
       /\ \/ /\ j.kind = "create"
             /\ \E fail \in BOOLEAN :
                  /\ fail => nlevfail < MaxLevFail
                  /\ nlevfail' = IF fail THEN nlevfail + 1 ELSE nlevfail
                  /\ CreateOn(e, j, lev, stale, ls, fail)
                  \* The code before 1acaf803 did not acknowledge either.
                  /\ waiting' = IF fail /\ ~HoldOnFail THEN waiting
                                ELSE waiting - 1
             /\ UNCHANGED <<sockets, keeping, linked>>
          \/ /\ j.kind = "update" /\ lev[e][s].st # "none"
             /\ lev' = [lev EXCEPT ![e][s].conf = j.conf]
             /\ Release(lev', stale, conns)
             /\ waiting' = waiting - 1
             /\ UNCHANGED <<ls, stale, nlevfail>>
          \/ \* The earlier create failed here: create now, drop the stale
             \* reference.
             /\ j.kind = "update" /\ lev[e][s].st = "none"
             /\ lev' = [lev EXCEPT ![e][s] =
                          [st |-> "active", conf |-> j.conf, ack |-> FALSE]]
             /\ stale' = [stale EXCEPT ![e][s] = NoConf]
             /\ ls' = IF stale[e][s] = NoConf
                      THEN [ls EXCEPT ![s].count = @ + 1] ELSE ls
             /\ Release(lev', stale', conns)
             /\ waiting' = waiting - 1
             /\ UNCHANGED nlevfail
          \/ /\ j.kind = "delete" /\ lev[e][s].st = "active"
             /\ lev' = [lev EXCEPT ![e][s].st = "closing",
                                   ![e][s].ack = TRUE]
             /\ UNCHANGED <<ls, stale, sockets, keeping, linked, waiting,
                            nlevfail>>
          \/ /\ j.kind = "delete" /\ lev[e][s].st = "none"
             /\ stale' = [stale EXCEPT ![e][s] = NoConf]
             /\ ls' = IF stale[e][s] = NoConf THEN ls
                      ELSE CloseIfLast(ls, s)
             /\ Release(lev, stale', conns)
             /\ waiting' = waiting - 1
             /\ UNCHANGED <<lev, nlevfail>>
    /\ UNCHANGED <<nls, conns, updating, creating, k, phase, running, nconn,
                   nfail, selfInUse, earlyReply, early>>

Used(e, s, c) == \E x \in c : x.e = e /\ x.s = s

\* Phase 1.  With a connection in flight, the engine acknowledges now.
Close(e, s) ==
    /\ lev[e][s].st = "closing"
    /\ lev' = [lev EXCEPT ![e][s].st = "draining",
                 ![e][s].ack = IF Used(e, s, conns) \/ ~AckLast
                               THEN FALSE ELSE @]
    /\ waiting' = IF lev[e][s].ack /\ (Used(e, s, conns) \/ ~AckLast)
                  THEN waiting - 1 ELSE waiting
    /\ early' = IF Used(e, s, conns) THEN early \cup {s} ELSE early
    /\ UNCHANGED <<nls, ls, stale, conns, sockets, keeping, updating,
                   creating, linked, jobs, k, phase, running, nconn, nfail,
                   nlevfail, selfInUse, earlyReply>>

Finish(e, s) ==
    /\ lev[e][s].st = "draining" /\ ~Used(e, s, conns)
    /\ lev' = [lev EXCEPT ![e][s] = NoLev]
    /\ ls' = CloseIfLast(ls, s)
    /\ waiting' = IF lev[e][s].ack THEN waiting - 1 ELSE waiting
    /\ Release(lev', stale, conns)
    /\ UNCHANGED <<nls, stale, conns, updating, creating, jobs, k, phase,
                   running, nconn, nfail, nlevfail, selfInUse, earlyReply, early>>

Accept(e, s) ==
    /\ lev[e][s].st = "active" /\ ls[s].open /\ nconn < MaxConns
    /\ nconn' = nconn + 1
    /\ conns' = conns \cup
         {[id |-> nconn, e |-> e, s |-> s, conf |-> lev[e][s].conf]}
    /\ UNCHANGED <<nls, ls, lev, stale, sockets, keeping, updating, creating,
                   linked, jobs, waiting, k, phase, running, nfail, nlevfail,
                   selfInUse, earlyReply, early>>

ConnClose(x) ==
    /\ x \in conns
    /\ conns' = conns \ {x}
    /\ Release(lev, stale, conns')
    /\ UNCHANGED <<nls, ls, lev, stale, updating, creating, jobs, waiting, k,
                   phase, running, nconn, nfail, nlevfail, selfInUse,
                   earlyReply, early>>

Done ==
    /\ k > Len(Plan) /\ phase = "idle" /\ conns = {}
    /\ UNCHANGED vars

Next ==
    \/ Begin \/ Commit \/ Rollback \/ Reply \/ Done
    \/ \E e \in Engines : Job(e)
    \/ \E e \in Engines, s \in LS : Close(e, s) \/ Finish(e, s) \/ Accept(e, s)
    \/ \E x \in conns : ConnClose(x)

Spec == Init /\ [][Next]_vars

-----------------------------------------------------------------------------
\* No listener and no connection is on a closed socket.
NoClosedInUse ==
    /\ \A e \in Engines, s \in LS : lev[e][s].st # "none" => ls[s].open
    /\ \A x \in conns : ls[x.s].open \/ lev[x.e][x.s].st = "none"

\* An address that the running and the next configuration both have is
\* accepted on by every engine at every moment (or that engine could not
\* allocate the listen event).
KeptServed ==
    phase # "idle" =>
      \A a \in running \cap Plan[k], e \in Engines :
        \E s \in LS : /\ ls[s].addr = a /\ ls[s].open
                      /\ \/ lev[e][s].st = "active"
                         \/ stale[e][s] # NoConf

\* Between two applies the router knows every open socket that it does not
\* drain.
NoLostListener ==
    phase = "idle" =>
      \A s \in LS : ls[s].open =>
        (\E x \in sockets : x.s = s) \/ Draining(s)

\* The router never fails to bind an address because it holds the address
\* itself and does not drain it.  A bind during a drain fails; the comment in
\* nxt_router_listen_socket_close() says so.
NoSelfBind == ~selfInUse

\* A success is not answered while a removed socket is still open, unless an
\* engine closed its listener while a connection was in flight.
PortFreeAfterReply == ~earlyReply

TypeOK ==
    /\ nls \in 0..MaxLs
    /\ \A s \in LS : ls[s].count \in 0..Cardinality(Engines)
    /\ waiting \in Nat
=============================================================================
