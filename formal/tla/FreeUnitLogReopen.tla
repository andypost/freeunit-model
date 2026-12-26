------------------------- MODULE FreeUnitLogReopen --------------------------
(***************************************************************************)
(* The reopen of the log files on SIGUSR1, at FreeUnit master 65c54c875:   *)
(* main, the prototype, application processes that start at that moment,   *)
(* and the access log of the router (commit 7f98d418).                     *)
(*                                                                         *)
(* A file is the number of reopens before it was opened; "cur" is the file *)
(* that the path names now.                                                *)
(*                                                                         *)
(* Steps and C functions:                                                  *)
(*   Signal      nxt_main_process_sigusr1_handler,                         *)
(*               nxt_port_change_log_file, nxt_port_send_log_file          *)
(*   Fork        the prototype forks; the child has its descriptors        *)
(*   Whoami      nxt_main_process_whoami_handler: main knows the process   *)
(*   NewPort     nxt_main_new_port_handler maps the port queue;            *)
(*               nxt_main_send_log_files                                   *)
(*   RouterData  the router sends a message with a descriptor (a shared    *)
(*               memory segment) to the ready process                      *)
(*   Read        nxt_unit_ctx_port_recv, nxt_port_change_log_file_handler  *)
(*   ProtoRead   the prototype handles CHANGE_FILE                         *)
(*   LogOpen     nxt_router_access_log_open                                *)
(*   MainOpen    nxt_main_port_access_log_handler                          *)
(*   RouterRead  nxt_router_access_log_ready,                              *)
(*               nxt_router_access_log_reopen_handler,                     *)
(*               nxt_router_access_log_reopen_ready                        *)
(*                                                                         *)
(* A message with a descriptor goes to the socket of the port, with a      *)
(* READ_SOCKET mark in the port queue when the sender has the queue.  The  *)
(* reader keeps a socket message with no mark until it reads a mark.       *)
(*                                                                         *)
(* Switches.  TRUE is master.  FALSE is the code before 7f98d418.          *)
(*   LeaveOut     a port with no queue gets no CHANGE_FILE                 *)
(*   SendAtReady  main sends the log files when it has mapped the queue,   *)
(*                after the first SIGUSR1                                  *)
(***************************************************************************)
EXTENDS Integers, Sequences

CONSTANTS
    Procs,          \* application processes
    MaxSig,         \* SIGUSR1 signals
    Logs,           \* BOOLEAN: the router has an access log
    LeaveOut, SendAtReady

VARIABLES
    cur,                \* number of SIGUSR1 handled
    st,                 \* "none", "forked", "known", "ready"
    fd,                 \* the file that the process writes to
    q, sock,            \* port queue marks (a count) and socket of a process
    marks, held,        \* reader: marks not used, and the message without one
    sent,               \* the router sent its message to the process
    pfd, psock,         \* prototype: its file and its socket
    logfd,              \* access log: -2 no log yet, -1 opening, else file
    toMain, toRouter    \* FIFO channels of the access log

vars == <<cur, st, fd, q, sock, marks, held, sent, pfd, psock, logfd, toMain,
          toRouter>>

None == [type |-> "none", file |-> 0]

Init ==
    /\ cur = 0
    /\ st = [p \in Procs |-> "none"]
    /\ fd = [p \in Procs |-> 0]
    /\ q = [p \in Procs |-> 0]
    /\ sock = [p \in Procs |-> <<>>]
    /\ marks = [p \in Procs |-> 0]
    /\ held = [p \in Procs |-> None]
    /\ sent = [p \in Procs |-> FALSE]
    /\ pfd = 0 /\ psock = <<>>
    /\ logfd = -2 /\ toMain = <<>> /\ toRouter = <<>>

Change(f) == [type |-> "change", file |-> f]

\* Main: one signal.  The message to the router goes first, then CHANGE_FILE
\* to every process that main knows.
Signal ==
    /\ cur < MaxSig
    /\ cur' = cur + 1
    /\ psock' = Append(psock, cur + 1)
    /\ toRouter' = IF Logs THEN Append(toRouter, [type |-> "reopen", file |-> 0])
                   ELSE toRouter
    /\ sock' = [p \in Procs |->
                  IF st[p] = "ready" \/ (st[p] = "known" /\ ~LeaveOut)
                  THEN Append(sock[p], Change(cur + 1))
                  ELSE sock[p]]
    /\ q' = [p \in Procs |-> IF st[p] = "ready" THEN q[p] + 1 ELSE q[p]]
    /\ UNCHANGED <<st, fd, marks, held, sent, pfd, logfd, toMain>>

Fork(p) ==
    /\ st[p] = "none"
    /\ st' = [st EXCEPT ![p] = "forked"]
    /\ fd' = [fd EXCEPT ![p] = pfd]
    /\ UNCHANGED <<cur, q, sock, marks, held, sent, pfd, psock, logfd, toMain,
                   toRouter>>

Whoami(p) ==
    /\ st[p] = "forked"
    /\ st' = [st EXCEPT ![p] = "known"]
    /\ UNCHANGED <<cur, fd, q, sock, marks, held, sent, pfd, psock, logfd,
                   toMain, toRouter>>

NewPort(p) ==
    /\ st[p] = "known"
    /\ st' = [st EXCEPT ![p] = "ready"]
    /\ IF SendAtReady /\ cur > 0
       THEN /\ sock' = [sock EXCEPT ![p] = Append(@, Change(cur))]
            /\ q' = [q EXCEPT ![p] = @ + 1]
       ELSE UNCHANGED <<sock, q>>
    /\ UNCHANGED <<cur, fd, marks, held, sent, pfd, psock, logfd, toMain,
                   toRouter>>

RouterData(p) ==
    /\ st[p] = "ready" /\ ~sent[p]
    /\ sent' = [sent EXCEPT ![p] = TRUE]
    /\ sock' = [sock EXCEPT ![p] = Append(@, [type |-> "data", file |-> 0])]
    /\ q' = [q EXCEPT ![p] = @ + 1]
    /\ UNCHANGED <<cur, st, fd, marks, held, pfd, psock, logfd, toMain,
                   toRouter>>

\* The effect of one message on process p.
Deliver(p, m) ==
    fd' = IF m.type = "change" THEN [fd EXCEPT ![p] = m.file] ELSE fd

Read(p) ==
    /\ st[p] = "ready"
    /\ \/ \* A mark is waiting and so is a message without one.
          /\ marks[p] > 0 /\ held[p] # None
          /\ marks' = [marks EXCEPT ![p] = @ - 1]
          /\ held' = [held EXCEPT ![p] = None]
          /\ Deliver(p, held[p])
          /\ UNCHANGED <<q, sock>>
       \/ /\ marks[p] = 0 /\ q[p] > 0
          /\ q' = [q EXCEPT ![p] = @ - 1]
          /\ marks' = [marks EXCEPT ![p] = @ + 1]
          /\ UNCHANGED <<sock, held, fd>>
       \/ /\ ~(marks[p] > 0 /\ held[p] # None)
          /\ ~(marks[p] = 0 /\ q[p] > 0)
          /\ sock[p] # <<>>
          /\ sock' = [sock EXCEPT ![p] = Tail(@)]
          /\ IF marks[p] > 0
             THEN /\ marks' = [marks EXCEPT ![p] = @ - 1]
                  /\ Deliver(p, Head(sock[p]))
                  /\ UNCHANGED held
             ELSE \* "too many port socket messages" drops the second one
                  /\ held' = [held EXCEPT ![p] =
                                IF @ = None THEN Head(sock[p]) ELSE @]
                  /\ UNCHANGED <<marks, fd>>
          /\ UNCHANGED q
    /\ UNCHANGED <<cur, st, sent, pfd, psock, logfd, toMain, toRouter>>

ProtoRead ==
    /\ psock # <<>>
    /\ pfd' = Head(psock) /\ psock' = Tail(psock)
    /\ UNCHANGED <<cur, st, fd, q, sock, marks, held, sent, logfd, toMain,
                   toRouter>>

LogOpen ==
    /\ Logs /\ logfd = -2
    /\ logfd' = -1
    /\ toMain' = Append(toMain, "open")
    /\ UNCHANGED <<cur, st, fd, q, sock, marks, held, sent, pfd, psock,
                   toRouter>>

\* Main opens the path: the file is the current one.
MainOpen ==
    /\ toMain # <<>>
    /\ toRouter' = Append(toRouter, [type |-> Head(toMain), file |-> cur])
    /\ toMain' = Tail(toMain)
    /\ UNCHANGED <<cur, st, fd, q, sock, marks, held, sent, pfd, psock, logfd>>

RouterRead ==
    /\ toRouter # <<>>
    /\ LET m == Head(toRouter)
       IN /\ toRouter' = Tail(toRouter)
          /\ CASE m.type = "open" ->
                    logfd' = m.file /\ UNCHANGED toMain
               [] m.type = "reopen" /\ logfd # -2 ->
                    toMain' = Append(toMain, "again") /\ UNCHANGED logfd
               [] m.type = "again" /\ logfd >= 0 ->
                    logfd' = m.file /\ UNCHANGED toMain
               [] OTHER ->  \* no log yet, or main has not opened it
                    UNCHANGED <<logfd, toMain>>
    /\ UNCHANGED <<cur, st, fd, q, sock, marks, held, sent, pfd, psock>>

Next ==
    \/ Signal \/ ProtoRead \/ LogOpen \/ MainOpen \/ RouterRead
    \/ \E p \in Procs :
          Fork(p) \/ Whoami(p) \/ NewPort(p) \/ RouterData(p) \/ Read(p)
    \/ UNCHANGED vars       \* a finished run is not a deadlock

Spec == Init /\ [][Next]_vars

-----------------------------------------------------------------------------
\* Nothing is left to do for a ready process that has had its router message,
\* and the prototype and the access log channels are empty.
Quiet(p) ==
    /\ st[p] = "ready" /\ sent[p]
    /\ q[p] = 0 /\ sock[p] = <<>>
    /\ ~(marks[p] > 0 /\ held[p] # None)

\* No message is left waiting for a mark: every message was handled.
QuietDelivered == \A p \in Procs : Quiet(p) => held[p] = None

\* A process writes to the current file in the end.
NewFile == \A p \in Procs : Quiet(p) => fd[p] = cur

AccessNew ==
    (toMain = <<>> /\ toRouter = <<>> /\ logfd >= 0) => logfd = cur
=============================================================================
