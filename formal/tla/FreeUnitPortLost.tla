--------------------------- MODULE FreeUnitPortLost ---------------------------
(***************************************************************************)
(* A process with no free descriptor drops a message that carries one, and *)
(* a full port queue drops an answer of the router.  This module checks    *)
(* that the application recovers.  C: FreeUnit master 65c54c875           *)
(* (freeunit#1241) and its parent 4c4dc980 (the answer retry).  The       *)
(* refusal of the port of a new process is in FreeUnitStartRefused.        *)
(*                                                                         *)
(* One application.  A worker is one process; each identity is used once.  *)
(*                                                                         *)
(* Actions and C functions:                                                *)
(*   Arrive       a request comes; nxt_router_app_can_start(),             *)
(*                nxt_router_app_need_start()                              *)
(*   Ready        nxt_router_app_port_ready()                              *)
(*   StartMute    main drops the WHOAMI port; MuteExit is                  *)
(*                nxt_process_whoami_timeout()                             *)
(*   RouterLoses  nxt_port_replace_sender(), nxt_router_app_port_replace() *)
(*                (a segment or a thread port of the worker is lost)       *)
(*   Ask          GET_PORT or GET_MMAP                                     *)
(*   AnswerFull   nxt_router_reply_send() returns NXT_AGAIN;               *)
(*                nxt_router_reply_later(), nxt_router_reply_retry()       *)
(*   WorkerLoses  nxt_unit_quit_lost_fd()                                  *)
(*   PortClose    nxt_router_app_port_close()                              *)
(*                                                                         *)
(* Switches, TRUE in the fix:                                              *)
(*   Retry        a dropped answer is sent again (4c4dc980)                *)
(*   WorkerQuits  a worker that lost a descriptor of the router exits      *)
(*   WhoamiExit   a new worker with no answer to WHOAMI exits              *)
(*   Replace      the router asks a worker whose descriptor it lost to     *)
(*                quit                                                     *)
(*   SlotBack     it gives the place in "processes" back at once           *)
(*   Interval     it starts the successor at once only once an interval    *)
(*   ForceStart   but always when requests wait and no other worker is     *)
(*                left                                                     *)
(*                                                                         *)
(* Assumptions.  "spare" is 0 and there is no start timeout, no restart,   *)
(* no shutdown.  A QUIT reaches the worker in the same step and is not     *)
(* lost.  A queue is full, and a descriptor is lost, a bounded number of   *)
(* times.  A failed start answers the waiting requests when no worker is   *)
(* left.  Not modeled: the QUIT to each thread of a worker, the QUIT that  *)
(* waits for a request handler in nxt_unit_wait_shm_ack(), the limit of    *)
(* 1024 waiting answers, the retry delays and the lookup of the ports.     *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
    Workers,    \* process identities
    Max,        \* "processes": "max"
    MaxReq,     \* requests that arrive
    MaxLong,    \* requests that never end
    MaxLoss,    \* descriptors lost
    MaxFull,    \* sends that find the queue full
    Retry, WorkerQuits, WhoamiExit, Replace, SlotBack, Interval, ForceStart

VARIABLES
    st,         \* "unused", "starting", "mute", "ready", "quit", "gone"
    slot,       \* counted in app->processes
    run,        \* the request of the worker: "none", "short", "long"
    ask,        \* "none", "asked", "held", "sent", "got", "dropped"
    broken,     \* the router lost a descriptor of this worker
    waiting,    \* requests in the shared queue
    arrived, longs, losses, fulls,
    recent,     \* a successor was started within the interval
    row,        \* history: a second start within the interval, not needed
    outOfIds    \* history: the model ran out of identities

vars == <<st, slot, run, ask, broken, waiting, arrived, longs, losses, fulls,
          recent, row, outOfIds>>

-----------------------------------------------------------------------------
Count(S) == Cardinality(S)
Processes(sl) == Count({w \in Workers : sl[w]})
Pending(s) == Count({w \in Workers : s[w] \in {"starting", "mute"}})
Active(r, q) == q + Count({w \in Workers : r[w] # "none"})

\* app->port_hash_count: one for a worker with a place, and the requests of
\* a worker that gave its place back.
Counted(s, sl, r) ==
    Count({w \in Workers : s[w] \in {"ready", "quit"} /\ sl[w]})
    + Count({w \in Workers : s[w] \in {"ready", "quit"} /\ ~sl[w]
                             /\ r[w] # "none"})

Starts(s, sl, r, q, due) ==
    /\ due
    /\ Processes(sl) + Pending(s) < Max
    /\ Active(r, q) > Counted(s, sl, r) + Pending(s)

Unused(s) == {w \in Workers : s[w] = "unused"}

\* The states after a start, if one is due.
Started(s, sl, r, q, due) ==
    IF Starts(s, sl, r, q, due) /\ Unused(s) # {}
      THEN [s EXCEPT ![CHOOSE w \in Unused(s) : TRUE] = "starting"]
      ELSE s

NoIds(s, sl, r, q, due) == Starts(s, sl, r, q, due) /\ Unused(s) = {}

TypeOK ==
    /\ st \in [Workers -> {"unused", "starting", "mute", "ready", "quit",
                           "gone"}]
    /\ slot \in [Workers -> BOOLEAN]
    /\ run \in [Workers -> {"none", "short", "long"}]
    /\ ask \in [Workers -> {"none", "asked", "held", "sent", "got", "dropped"}]
    /\ broken \in [Workers -> BOOLEAN]
    /\ waiting \in 0..MaxReq
    /\ arrived \in 0..MaxReq
    /\ longs \in 0..MaxLong
    /\ losses \in 0..MaxLoss
    /\ fulls \in 0..MaxFull
    /\ {recent, row, outOfIds} \subseteq BOOLEAN

Init ==
    /\ st = [w \in Workers |-> "unused"]
    /\ slot = [w \in Workers |-> FALSE]
    /\ run = [w \in Workers |-> "none"]
    /\ ask = [w \in Workers |-> "none"]
    /\ broken = [w \in Workers |-> FALSE]
    /\ waiting = 0 /\ arrived = 0 /\ longs = 0 /\ losses = 0 /\ fulls = 0
    /\ recent = FALSE /\ row = FALSE /\ outOfIds = FALSE

-----------------------------------------------------------------------------
Arrive ==
    /\ arrived < MaxReq
    /\ arrived' = arrived + 1
    /\ waiting' = waiting + 1
    /\ st' = Started(st, slot, run, waiting + 1, TRUE)
    /\ outOfIds' = (outOfIds \/ NoIds(st, slot, run, waiting + 1, TRUE))
    /\ UNCHANGED <<slot, run, ask, broken, longs, losses, fulls, recent, row>>

Ready(w) ==
    /\ st[w] = "starting"
    /\ st' = [st EXCEPT ![w] = "ready"]
    /\ slot' = [slot EXCEPT ![w] = TRUE]
    /\ UNCHANGED <<run, ask, broken, waiting, arrived, longs, losses, fulls,
                   recent, row, outOfIds>>

StartMute(w) ==
    /\ st[w] = "starting"
    /\ losses < MaxLoss
    /\ losses' = losses + 1
    /\ st' = [st EXCEPT ![w] = "mute"]
    /\ UNCHANGED <<slot, run, ask, broken, waiting, arrived, longs, fulls,
                   recent, row, outOfIds>>

\* The parent sees the exit and ends the start with an error.
MuteExit(w) ==
    /\ st[w] = "mute"
    /\ WhoamiExit
    /\ st' = [st EXCEPT ![w] = "gone"]
    /\ waiting' = IF Processes(slot) = 0 /\ Pending(st) = 1
                    THEN 0 ELSE waiting
    /\ UNCHANGED <<slot, run, ask, broken, arrived, longs, losses, fulls,
                   recent, row, outOfIds>>

Take(w, kind) ==
    /\ st[w] = "ready" /\ run[w] = "none" /\ waiting > 0
    /\ kind = "long" => longs < MaxLong
    /\ longs' = IF kind = "long" THEN longs + 1 ELSE longs
    /\ run' = [run EXCEPT ![w] = kind]
    /\ waiting' = waiting - 1
    /\ UNCHANGED <<st, slot, ask, broken, arrived, losses, fulls, recent,
                   row, outOfIds>>

\* A short request ends when it has the answer that it asked for.  An error
\* response counts too.
Finish(w) ==
    /\ st[w] \in {"ready", "quit"}
    /\ run[w] = "short"
    /\ ask[w] \in {"none", "got"}
    /\ run' = [run EXCEPT ![w] = "none"]
    /\ UNCHANGED <<st, slot, ask, broken, waiting, arrived, longs, losses,
                   fulls, recent, row, outOfIds>>

-----------------------------------------------------------------------------
(***************************************************************************)
(* The router loses a descriptor that the worker sends only once.          *)
(***************************************************************************)
RouterLoses(w) ==
    /\ st[w] = "ready" /\ ~broken[w]
    /\ losses < MaxLoss
    /\ losses' = losses + 1
    /\ broken' = [broken EXCEPT ![w] = TRUE]
    /\ IF Replace
         THEN LET s == [st EXCEPT ![w] = "quit"]
                  sl == IF SlotBack THEN [slot EXCEPT ![w] = FALSE] ELSE slot
                  alone == /\ Processes(sl) = 0
                           /\ Pending(s) = 0
                           /\ Active(run, waiting) > 0
                  due == ~Interval \/ ~recent \/ (ForceStart /\ alone)
                  go == Starts(s, sl, run, waiting, due)
              IN /\ st' = Started(s, sl, run, waiting, due)
                 /\ slot' = sl
                 /\ recent' = (recent \/ go)
                 /\ row' = (row \/ (go /\ recent
                                    /\ ~(Processes(sl) = 0 /\ waiting > 0)))
                 /\ outOfIds' =
                      (outOfIds \/ NoIds(s, sl, run, waiting, due))
         ELSE UNCHANGED <<st, slot, recent, row, outOfIds>>
    /\ UNCHANGED <<run, ask, waiting, arrived, longs, fulls>>

IntervalEnds ==
    /\ recent
    /\ recent' = FALSE
    /\ UNCHANGED <<st, slot, run, ask, broken, waiting, arrived, longs,
                   losses, fulls, row, outOfIds>>

\* The worker is gone; its request, if any, ends with an error.
PortClose(w) ==
    LET s == [st EXCEPT ![w] = "gone"]
        sl == [slot EXCEPT ![w] = FALSE]
        r == [run EXCEPT ![w] = "none"]
        due == \/ st[w] # "quit"
               \/ Active(r, waiting) > 0
               \/ ~Interval
               \/ ~recent
    IN /\ st' = Started(s, sl, r, waiting, due)
       /\ slot' = sl
       /\ run' = r
       /\ outOfIds' = (outOfIds \/ NoIds(s, sl, r, waiting, due))

\* A worker that was asked to quit exits after its requests.
QuitExit(w) ==
    /\ st[w] = "quit" /\ run[w] = "none"
    /\ PortClose(w)
    /\ UNCHANGED <<ask, broken, waiting, arrived, longs, losses, fulls,
                   recent, row>>

-----------------------------------------------------------------------------
(***************************************************************************)
(* The worker asks the router for a port or a segment, one time.           *)
(***************************************************************************)
Ask(w) ==
    /\ st[w] \in {"ready", "quit"} /\ run[w] # "none" /\ ask[w] = "none"
    /\ ask' = [ask EXCEPT ![w] = "asked"]
    /\ UNCHANGED <<st, slot, run, broken, waiting, arrived, longs, losses,
                   fulls, recent, row, outOfIds>>

AnswerSend(w) ==
    /\ st[w] \in {"ready", "quit"} /\ ask[w] \in {"asked", "held"}
    /\ ask' = [ask EXCEPT ![w] = "sent"]
    /\ UNCHANGED <<st, slot, run, broken, waiting, arrived, longs, losses,
                   fulls, recent, row, outOfIds>>

AnswerFull(w) ==
    /\ st[w] \in {"ready", "quit"} /\ ask[w] \in {"asked", "held"}
    /\ fulls < MaxFull
    /\ fulls' = fulls + 1
    /\ ask' = [ask EXCEPT ![w] = IF Retry THEN "held" ELSE "dropped"]
    /\ UNCHANGED <<st, slot, run, broken, waiting, arrived, longs, losses,
                   recent, row, outOfIds>>

WorkerReads(w) ==
    /\ st[w] \in {"ready", "quit"} /\ ask[w] = "sent"
    /\ ask' = [ask EXCEPT ![w] = "got"]
    /\ UNCHANGED <<st, slot, run, broken, waiting, arrived, longs, losses,
                   fulls, recent, row, outOfIds>>

WorkerLoses(w) ==
    /\ st[w] \in {"ready", "quit"} /\ ask[w] = "sent"
    /\ losses < MaxLoss
    /\ losses' = losses + 1
    /\ IF WorkerQuits
         THEN PortClose(w) /\ UNCHANGED ask
         ELSE /\ ask' = [ask EXCEPT ![w] = "dropped"]
              /\ UNCHANGED <<st, slot, run, outOfIds>>
    /\ UNCHANGED <<broken, waiting, arrived, longs, fulls, recent, row>>

-----------------------------------------------------------------------------
Next ==
    \/ Arrive \/ IntervalEnds
    \/ \E w \in Workers :
          \/ Ready(w) \/ StartMute(w) \/ MuteExit(w)
          \/ Take(w, "short") \/ Take(w, "long") \/ Finish(w)
          \/ RouterLoses(w) \/ QuitExit(w)
          \/ Ask(w) \/ AnswerSend(w) \/ AnswerFull(w)
          \/ WorkerReads(w) \/ WorkerLoses(w)
    \/ UNCHANGED vars

\* Nothing is fair for the environment: arrivals, losses, a full queue,
\* a long request, the ask and the end of the interval.
Fair ==
    \A w \in Workers :
        /\ WF_vars(Ready(w))
        /\ WF_vars(MuteExit(w))
        /\ WF_vars(Take(w, "short"))
        /\ WF_vars(Finish(w))
        /\ WF_vars(QuitExit(w))
        /\ WF_vars(AnswerSend(w))
        /\ WF_vars(WorkerReads(w))

Spec == Init /\ [][Next]_vars /\ Fair

-----------------------------------------------------------------------------
EnoughIds == ~outOfIds

SlotsBounded == Processes(slot) + Pending(st) <= Max

\* While requests do not need it, a shortage gives one start an interval.
NoStartRow == ~row

\* A new worker that main did not hear does not stay.
StartEnds ==
    \A w \in Workers : (st[w] = "mute") ~> (st[w] = "gone")

\* A worker whose descriptor the router lost leaves service.
BrokenLeaves ==
    \A w \in Workers : broken[w] ~> (st[w] \in {"quit", "gone"})

\* A worker that asked gets the answer, or exits.
AnswerOrExit ==
    \A w \in Workers :
        (ask[w] \in {"asked", "held", "sent", "dropped"})
          ~> (ask[w] = "got" \/ st[w] = "gone")

\* Waiting requests are taken, unless a sound worker with a place is busy
\* with a request that never ends.
Served ==
    (waiting > 0) ~>
        \/ waiting = 0
        \/ \E w \in Workers : st[w] = "ready" /\ slot[w] /\ run[w] = "long"

=============================================================================
