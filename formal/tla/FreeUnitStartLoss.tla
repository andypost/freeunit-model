--------------------------- MODULE FreeUnitStartLoss ---------------------------
(***************************************************************************)
(* Does every start of an application process end, and is every request    *)
(* that waits for it answered, when any step of the start can fail?        *)
(*                                                                         *)
(* C revision: freeunit master 65c54c87.  The handlers were read from      *)
(* nxt_port_truncated_msg_error() (src/nxt_port_socket.c),                 *)
(* nxt_port_process_ready_handler(), nxt_port_refuse_new_port() and        *)
(* nxt_port_new_port_refused_handler() (src/nxt_port.c).                   *)
(*                                                                         *)
(* The rule of this model.  The environment does not know the code.  It    *)
(* can lose any message of the start: the receiver cannot take it (no free *)
(* descriptor, a failed mmap or allocation), or the sender cannot send it. *)
(* What the code then does is the only thing the configuration states:     *)
(* Handled and SendHandled name the losses that have a handler.  A new     *)
(* message of the start is lost silently until it is added to them, so a   *)
(* forgotten handler is a red run and not a path that nobody wrote.        *)
(* Faults are bounded (MaxFaults) and have no fairness; each step of the   *)
(* code has weak fairness.                                                 *)
(*                                                                         *)
(* Messages: START (router to main or a prototype), WHOAMI (worker to      *)
(* main, the reply is part of the same step), READY (PROCESS_READY),       *)
(* NEWPORT, REFUSE (NEW_PORT_REFUSED), REMOVE (REMOVE_PID, with or        *)
(* without the stream of the start), ERROR (RPC_ERROR).                   *)
(*                                                                         *)
(* Not modeled: a second start, the control API (it waits for the answer  *)
(* of the start), requests that a running worker already has, shared       *)
(* memory segments, the death of main, a prototype or the router, a       *)
(* worker whose code never finishes to load.                               *)
(***************************************************************************)
EXTENDS Integers, FiniteSets, TLC

CONSTANTS
    Losable,        \* message types that the receiver can fail to take
    Unsendable,     \* message types that the sender can fail to send
    Handled,        \* receive losses that the code handles
    SendHandled,    \* send failures that the code handles
    RefuseKills,    \* a refused port kills the worker; FALSE: error only
    WorkerCanDie,   \* the worker can die at any step (counts as a fault)
    StartTimeout,   \* "limits": {"start_timeout"} is set; default is not
    MaxFaults

VARIABLES
    start,          \* the router: "pending", "ok", "err"
    req,            \* a request that waits for the start
    msgs,           \* messages in flight
    worker,         \* "none", "born", "asked", "booted", "ready", "dead",
                    \*   "reaped"
    stream,         \* process->stream is set in the starter
    announced,      \* process->announced_stream is set
    known,          \* the router has the port and can reach the worker
    faults

vars == <<start, req, msgs, worker, stream, announced, known, faults>>

Alive == {"born", "asked", "booted", "ready"}

Init ==
    /\ start = "pending"
    /\ req = "waiting"
    /\ msgs = {"START"}
    /\ worker = "none"
    /\ stream = FALSE
    /\ announced = FALSE
    /\ known = FALSE
    /\ faults = 0

Fail(s) == IF s = "pending" THEN "err" ELSE s

-----------------------------------------------------------------------------
\* The steps of the code.

Fork ==
    /\ "START" \in msgs
    /\ msgs' = msgs \ {"START"}
    /\ worker' = "born"
    /\ stream' = TRUE
    /\ UNCHANGED <<start, req, announced, known, faults>>

Whoami ==
    /\ worker = "born"
    /\ worker' = "asked"
    /\ msgs' = msgs \cup {"WHOAMI"}
    /\ UNCHANGED <<start, req, stream, announced, known, faults>>

WhoamiReply ==
    /\ "WHOAMI" \in msgs
    /\ msgs' = msgs \ {"WHOAMI"}
    /\ worker' = IF worker = "asked" THEN "booted" ELSE worker
    /\ UNCHANGED <<start, req, stream, announced, known, faults>>

Ready ==
    /\ worker = "booted"
    /\ worker' = "ready"
    /\ msgs' = msgs \cup {"READY"}
    /\ UNCHANGED <<start, req, stream, announced, known, faults>>

\* nxt_port_process_ready_handler()
Announce ==
    /\ "READY" \in msgs
    /\ msgs' = (msgs \ {"READY"})
               \cup (IF worker = "ready" THEN {"NEWPORT"} ELSE {})
    /\ announced' = (announced \/ worker = "ready")
    /\ stream' = (IF worker = "ready" THEN FALSE ELSE stream)
    /\ UNCHANGED <<start, req, worker, known, faults>>

TakePort ==
    /\ "NEWPORT" \in msgs
    /\ msgs' = msgs \ {"NEWPORT"}
    /\ known' = (worker = "ready")
    /\ start' = IF start = "pending" THEN "ok" ELSE start
    /\ UNCHANGED <<req, worker, stream, announced, faults>>

\* nxt_port_new_port_refused_handler()
Refused ==
    /\ "REFUSE" \in msgs
    /\ IF announced /\ RefuseKills
         THEN /\ msgs' = msgs \ {"REFUSE"}
              /\ stream' = TRUE
              /\ worker' = IF worker \in Alive THEN "dead" ELSE worker
         ELSE /\ msgs' = (msgs \ {"REFUSE"}) \cup {"ERROR"}
              /\ UNCHANGED <<worker, stream>>
    /\ UNCHANGED <<start, req, announced, known, faults>>

\* SIGCHLD in the starter.
Reap ==
    /\ worker = "dead"
    /\ worker' = "reaped"
    /\ msgs' = msgs \cup {"REMOVE"}
    /\ announced' = FALSE
    /\ UNCHANGED <<start, req, stream, known, faults>>

\* The starter and the router are joined by one socket: NEWPORT, sent
\* before REMOVE_PID, is read first.
RemovePid ==
    /\ "REMOVE" \in msgs
    /\ "NEWPORT" \notin msgs
    /\ msgs' = msgs \ {"REMOVE"}
    /\ known' = FALSE
    /\ start' = IF stream THEN Fail(start) ELSE start
    /\ UNCHANGED <<req, worker, stream, announced, faults>>

RpcError ==
    /\ "ERROR" \in msgs
    /\ msgs' = msgs \ {"ERROR"}
    /\ start' = Fail(start)
    /\ UNCHANGED <<req, worker, stream, announced, known, faults>>

Deadline ==
    /\ StartTimeout
    /\ start = "pending"
    /\ start' = "err"
    /\ UNCHANGED <<req, msgs, worker, stream, announced, known, faults>>

AnswerRequest ==
    /\ req = "waiting"
    /\ start # "pending"
    /\ req' = IF known THEN "served" ELSE "503"
    /\ UNCHANGED <<start, msgs, worker, stream, announced, known, faults>>

-----------------------------------------------------------------------------
\* The environment.

\* The receiver cannot take the message.
Lose(m) ==
    /\ faults < MaxFaults
    /\ m \in msgs /\ m \in Losable
    /\ faults' = faults + 1
    /\ LET rest == msgs \ {m}
       IN  CASE m \notin Handled ->
                    msgs' = rest /\ UNCHANGED worker
             [] m \in Handled /\ m = "START" ->      \* RPC_ERROR reply
                    msgs' = rest \cup {"ERROR"} /\ UNCHANGED worker
             [] m \in Handled /\ m \in {"WHOAMI", "READY"} ->
                    \* the worker exits, or its starter kills it
                    msgs' = rest /\ worker' = "dead"
             [] m \in Handled /\ m = "NEWPORT" ->
                    msgs' = rest \cup {"REFUSE"} /\ UNCHANGED worker
    /\ UNCHANGED <<start, req, stream, announced, known>>

\* The sender cannot send it.
NotSent(m) ==
    /\ faults < MaxFaults
    /\ m \in msgs /\ m \in Unsendable
    /\ faults' = faults + 1
    /\ msgs' = msgs \ {m}
    /\ CASE m = "NEWPORT" /\ m \in SendHandled ->   \* kill the child
                worker' = "dead" /\ stream' = TRUE /\ UNCHANGED start
         [] m = "REFUSE" /\ m \in SendHandled ->    \* the router fails it
                start' = Fail(start) /\ UNCHANGED <<worker, stream>>
         [] OTHER -> UNCHANGED <<start, worker, stream>>
    /\ UNCHANGED <<req, announced, known>>

Die ==
    /\ WorkerCanDie
    /\ faults < MaxFaults
    /\ worker \in Alive
    /\ worker' = "dead"
    /\ faults' = faults + 1
    /\ UNCHANGED <<start, req, msgs, stream, announced, known>>

-----------------------------------------------------------------------------
Code ==
    \/ Fork \/ Whoami \/ WhoamiReply \/ Ready \/ Announce \/ TakePort
    \/ Refused \/ Reap \/ RemovePid \/ RpcError \/ Deadline \/ AnswerRequest

Faults ==
    \/ \E m \in Losable : Lose(m)
    \/ \E m \in Unsendable : NotSent(m)
    \/ Die

Next == Code \/ Faults

Spec ==
    /\ Init /\ [][Next]_vars
    /\ WF_vars(Fork) /\ WF_vars(Whoami) /\ WF_vars(WhoamiReply)
    /\ WF_vars(Ready) /\ WF_vars(Announce) /\ WF_vars(TakePort)
    /\ WF_vars(Refused) /\ WF_vars(Reap) /\ WF_vars(RemovePid)
    /\ WF_vars(RpcError) /\ WF_vars(Deadline) /\ WF_vars(AnswerRequest)

-----------------------------------------------------------------------------
TypeOK ==
    /\ start \in {"pending", "ok", "err"}
    /\ req \in {"waiting", "served", "503"}
    /\ msgs \subseteq
         {"START", "WHOAMI", "READY", "NEWPORT", "REFUSE", "REMOVE", "ERROR"}
    /\ worker \in Alive \cup {"none", "dead", "reaped"}
    /\ faults \in 0..MaxFaults

\* The two liveness properties.
StartEnds == (start = "pending") ~> (start # "pending")
RequestAnswered == (req = "waiting") ~> (req # "waiting")

\* No worker stays that the router cannot reach and that no message in
\* flight can end or announce.  An error alone is not enough: with "max": 1
\* each request would start one more.
NoUnreachableWorker ==
    ~(worker \in {"asked", "ready"} /\ msgs = {} /\ ~known /\ start # "pending")

=============================================================================
