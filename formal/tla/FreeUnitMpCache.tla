--------------------------- MODULE FreeUnitMpCache ---------------------------
(***************************************************************************)
(* Who owns a block of pool memory in the per-thread cache of clusters and *)
(* large allocations (freeunit#693, freeunit#1233), and the drain of that  *)
(* cache at a thread exit and, with freeunit#1274, at the start of an      *)
(* application process.                                                    *)
(*                                                                         *)
(* Pin: master b78ddbe5, src/nxt_mp.c, src/nxt_thread.c,                   *)
(* src/nxt_application.c.  The cache is freeunit#1233 and the call in      *)
(* nxt_app_setup() is freeunit#1274, both merged.                          *)
(*                                                                         *)
(* A block is in the heap of a process.  A live pool holds it ("owned"),   *)
(* or the cache holds it, or both, which is the error.                     *)
(*                                                                         *)
(*   Get       nxt_mp_cluster_get(), else nxt_memalign()                   *)
(*   Put       nxt_mp_cluster_put()                                        *)
(*   PutTwice  two puts in a row, as nxt_mp_test_cluster_put_twice()       *)
(*   StalePut  a pool puts a block that it keeps using: the second free    *)
(*             after another pool took the block                           *)
(*   Take/Free one turn of the loop of nxt_mp_cluster_cache_drain()        *)
(*   Cancel    the thread is canceled in that loop, and                    *)
(*             nxt_thread_time_cleanup() drains again                      *)
(*   Exit      nxt_thread_exit()                                           *)
(*   Fork      the prototype forks an application process: a copy          *)
(*   Start     nxt_app_setup() calls the start of the module               *)
(*                                                                         *)
(* Switches (TRUE is the code with freeunit#1274):                         *)
(*   MatchAlign    get takes a block only of the asked size and alignment  *)
(*   TwiceCheck    put drops a block that is in the cache already          *)
(*   RemoveFirst   the drain removes an entry before it frees it           *)
(*   DrainAtExit   nxt_thread_exit() drains                                *)
(*   DrainAtSetup  nxt_app_setup() drains (freeunit#1274)                  *)
(*   AllowStale    a wider environment with StalePut: a known gap          *)
(*                                                                         *)
(* Left out:                                                               *)
(*   - The allocator.  The model says nothing about pages, mmap() or the   *)
(*     cost of a request, so it cannot show what freeunit#1274 gains.      *)
(*   - One thread for each process.  At a fork only the forking thread     *)
(*     goes on; what other threads of the parent cached stays in the heap  *)
(*     of the child and is not modeled.                                    *)
(*   - The bins and new limits of freeunit#1261 (merged after the pin).    *)
(*   - NXT_MP_CLUSTER_CACHE 0 (sanitizer and debug memory builds), which   *)
(*     has no cache.                                                       *)
(*   - The pool itself: its chunks, pages and reference count.             *)
(*                                                                         *)
(* A class is <<size, alignment>>.  The sizes and limits are scaled down.  *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets, TLC

CONSTANTS
    Blocks, SizeLimit, MaxCache, MaxSame,
    MatchAlign, TwiceCheck, RemoveFirst, DrainAtExit, DrainAtSetup,
    AllowStale

Procs == {"proto", "app"}

\* Two alignments of one cached size, one more cached size, one too large.
Classes == {<<1, 1>>, <<2, 1>>, <<2, 2>>, <<3, 1>>}
NoBlock == "none"

VARIABLES
    state,      \* "none", "setup", "run", "exiting", "exited"
    heap,       \* blocks that are allocated
    cls,        \* the class of each block
    owned,      \* blocks that live pools use
    cache,      \* copies of each block in the cache of the thread
    held,       \* the entry that the drain loop works on
    canceled,
    doubleFree, \* a block was freed that was not allocated
    badGet,     \* a get returned a block of another class
    dirtyStart  \* the application started with cached blocks

vars == <<state, heap, cls, owned, cache, held, canceled,
          doubleFree, badGet, dirtyStart>>

RECURSIVE Sum(_, _)
Sum(f, s) ==
    IF s = {} THEN 0
    ELSE LET b == CHOOSE x \in s : TRUE IN f[b] + Sum(f, s \ {b})

Count(p) == Sum(cache[p], Blocks)
Same(p, c) == Sum(cache[p], {b \in Blocks : cls[p][b] = c})

Cacheable(c) == c[1] <= SizeLimit
Matches(c, d) == c[1] = d[1] /\ (MatchAlign => c[2] = d[2])

Init ==
    /\ state = [p \in Procs |-> IF p = "proto" THEN "run" ELSE "none"]
    /\ heap = [p \in Procs |-> {}]
    /\ cls = [p \in Procs |-> [b \in Blocks |-> CHOOSE c \in Classes : TRUE]]
    /\ owned = [p \in Procs |-> {}]
    /\ cache = [p \in Procs |-> [b \in Blocks |-> 0]]
    /\ held = [p \in Procs |-> NoBlock]
    /\ canceled = [p \in Procs |-> FALSE]
    /\ doubleFree = FALSE
    /\ badGet = FALSE
    /\ dirtyStart = FALSE

(* ------------------------------ get and put ---------------------------- *)

Get(p, c) ==
    /\ state[p] = "run"
    /\ LET hit == {b \in Blocks : cache[p][b] > 0 /\ Matches(c, cls[p][b])}
       IN IF hit # {}
          THEN \E b \in hit :
                 /\ cache' = [cache EXCEPT ![p][b] = @ - 1]
                 /\ owned' = [owned EXCEPT ![p] = @ \cup {b}]
                 /\ badGet' = (badGet \/ cls[p][b] # c)
                 /\ UNCHANGED <<heap, cls>>
          ELSE \E b \in Blocks \ heap[p] :
                 /\ cache[p][b] = 0
                 /\ b \notin owned[p]
                 /\ heap' = [heap EXCEPT ![p] = @ \cup {b}]
                 /\ cls' = [cls EXCEPT ![p][b] = c]
                 /\ owned' = [owned EXCEPT ![p] = @ \cup {b}]
                 /\ UNCHANGED <<cache, badGet>>
    /\ UNCHANGED <<state, held, canceled, doubleFree, dirtyStart>>

\* n puts of one block in a row.  Gives the new cache, heap and error flag.
RECURSIVE Puts(_, _, _, _, _)
Puts(p, b, n, copies, live) ==
    IF n = 0 THEN <<copies, live, FALSE>>
    ELSE LET c == cls[p][b]
             total == Sum(copies, Blocks)
             same == Sum(copies, {x \in Blocks : cls[p][x] = c})
             keep == /\ Cacheable(c)
                     /\ same < MaxSame
                     /\ total < MaxCache
         IN IF Cacheable(c) /\ TwiceCheck /\ copies[b] > 0
            THEN Puts(p, b, n - 1, copies, live)
            ELSE IF keep
            THEN Puts(p, b, n - 1, [copies EXCEPT ![b] = @ + 1], live)
            ELSE LET r == Puts(p, b, n - 1, copies, live \ {b})
                 IN <<r[1], r[2], r[3] \/ b \notin live>>

DoPut(p, b, n, release) ==
    /\ state[p] = "run"
    /\ b \in owned[p]
    /\ LET r == Puts(p, b, n, cache[p], heap[p])
       IN /\ cache' = [cache EXCEPT ![p] = r[1]]
          /\ heap' = [heap EXCEPT ![p] = r[2]]
          /\ doubleFree' = (doubleFree \/ r[3])
    /\ owned' = [owned EXCEPT ![p] = IF release THEN @ \ {b} ELSE @]
    /\ UNCHANGED <<state, cls, held, canceled, badGet, dirtyStart>>

Put(p, b) == DoPut(p, b, 1, TRUE)

\* Only a cached size has the check; for another size free() gets it twice.
PutTwice(p, b) == Cacheable(cls[p][b]) /\ cache[p][b] = 0
                  /\ Count(p) < MaxCache /\ Same(p, cls[p][b]) < MaxSame
                  /\ DoPut(p, b, 2, TRUE)

StalePut(p, b) == AllowStale /\ DoPut(p, b, 1, FALSE)

(* -------------------------------- drain -------------------------------- *)

Draining(p) ==
    \/ state[p] = "exiting"
    \/ state[p] = "setup" /\ DrainAtSetup

\* free() of an entry: an entry that is not allocated is a double free.
FreeBlock(p, b) ==
    /\ heap' = [heap EXCEPT ![p] = @ \ {b}]
    /\ doubleFree' = (doubleFree \/ b \notin heap[p])

Take(p) ==
    /\ Draining(p)
    /\ held[p] = NoBlock
    /\ \E b \in Blocks :
         /\ cache[p][b] > 0
         /\ held' = [held EXCEPT ![p] = b]
         /\ IF RemoveFirst
            THEN /\ cache' = [cache EXCEPT ![p][b] = @ - 1]
                 /\ UNCHANGED <<heap, doubleFree>>
            ELSE /\ FreeBlock(p, b)
                 /\ UNCHANGED cache
    /\ UNCHANGED <<state, cls, owned, canceled, badGet, dirtyStart>>

Free(p) ==
    /\ Draining(p)
    /\ held[p] # NoBlock
    /\ IF RemoveFirst
       THEN /\ FreeBlock(p, held[p])
            /\ UNCHANGED cache
       ELSE /\ cache' = [cache EXCEPT ![p][held[p]] = @ - 1]
            /\ UNCHANGED <<heap, doubleFree>>
    /\ held' = [held EXCEPT ![p] = NoBlock]
    /\ UNCHANGED <<state, cls, owned, canceled, badGet, dirtyStart>>

\* The entry in work is lost; with RemoveFirst FALSE it is still cached.
Cancel(p) ==
    /\ state[p] = "exiting"
    /\ held[p] # NoBlock
    /\ ~canceled[p]
    /\ canceled' = [canceled EXCEPT ![p] = TRUE]
    /\ held' = [held EXCEPT ![p] = NoBlock]
    /\ UNCHANGED <<state, heap, cls, owned, cache, doubleFree, badGet,
                   dirtyStart>>

(* ------------------------------ the process ---------------------------- *)

Exit(p) ==
    /\ state[p] = "run"
    /\ state' = [state EXCEPT ![p] = IF DrainAtExit THEN "exiting"
                                     ELSE "exited"]
    /\ UNCHANGED <<heap, cls, owned, cache, held, canceled, doubleFree,
                   badGet, dirtyStart>>

Exited(p) ==
    /\ state[p] = "exiting"
    /\ held[p] = NoBlock
    /\ Count(p) = 0
    /\ state' = [state EXCEPT ![p] = "exited"]
    /\ UNCHANGED <<heap, cls, owned, cache, held, canceled, doubleFree,
                   badGet, dirtyStart>>

Fork ==
    /\ state["proto"] = "run"
    /\ state["app"] = "none"
    /\ state' = [state EXCEPT !["app"] = "setup"]
    /\ heap' = [heap EXCEPT !["app"] = heap["proto"]]
    /\ cls' = [cls EXCEPT !["app"] = cls["proto"]]
    /\ owned' = [owned EXCEPT !["app"] = owned["proto"]]
    /\ cache' = [cache EXCEPT !["app"] = cache["proto"]]
    /\ UNCHANGED <<held, canceled, doubleFree, badGet, dirtyStart>>

Start ==
    /\ state["app"] = "setup"
    /\ held["app"] = NoBlock
    /\ DrainAtSetup => Count("app") = 0
    /\ state' = [state EXCEPT !["app"] = "run"]
    /\ dirtyStart' = (Count("app") > 0)
    /\ UNCHANGED <<heap, cls, owned, cache, held, canceled, doubleFree,
                   badGet>>

Done ==
    /\ \A p \in Procs : state[p] \in {"none", "exited"}
    /\ state["proto"] = "exited"
    /\ UNCHANGED vars

Next ==
    \/ \E p \in Procs :
         \/ \E c \in Classes : Get(p, c)
         \/ \E b \in Blocks : Put(p, b) \/ PutTwice(p, b) \/ StalePut(p, b)
         \/ Take(p) \/ Free(p) \/ Cancel(p)
         \/ Exit(p) \/ Exited(p)
    \/ Fork
    \/ Start
    \/ Done

Spec == Init /\ [][Next]_vars

Symmetry == Permutations(Blocks)

\* The class of a block that nothing holds says nothing: the next get that
\* allocates it sets it again.
View ==
    <<state, heap, owned, cache, held, canceled, doubleFree, badGet,
      dirtyStart,
      [p \in Procs |-> [b \in Blocks |->
          IF b \in heap[p] \/ b \in owned[p] \/ cache[p][b] > 0
          THEN cls[p][b] ELSE <<0, 0>>]]>>

(* ------------------------------ properties ----------------------------- *)

TypeOK ==
    /\ state \in [Procs -> {"none", "setup", "run", "exiting", "exited"}]
    /\ \A p \in Procs : heap[p] \subseteq Blocks /\ owned[p] \subseteq Blocks
    /\ cache \in [Procs -> [Blocks -> 0..2]]

\* A block has one owner: one live pool, or one place in the cache.
OneOwner ==
    \A p \in Procs, b \in Blocks :
        /\ cache[p][b] <= 1
        /\ ~(cache[p][b] > 0 /\ b \in owned[p])

PoolMemoryLive == \A p \in Procs : owned[p] \subseteq heap[p]

NoDoubleFree == ~doubleFree

GetMatches == ~badGet

Bounds ==
    \A p \in Procs :
        /\ Count(p) <= MaxCache
        /\ \A c \in Classes : Same(p, c) <= MaxSame

NoLeakAtExit == \A p \in Procs : state[p] = "exited" => Count(p) = 0

AppStartsEmpty == ~dirtyStart

=============================================================================
