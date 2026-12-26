# Model manifest

Model tree: `c2ddd0037a`
Model tree: `c2ddd0037a`
Model tree: `c2ddd0037a`
Model tree: `c2ddd0037a`
C sha: `f4c3d9de9`
Date: 2026-12-26

This table binds each TLA+ property in `formal/tla` to C symbols and lists
what the model assumes. It is an index. It does not close the gap between
the code and the models: trace validation (freeunit-exp#166) does that. It
does not replace the AEL trial (freeunit-exp#169).

## Rules

- A code anchor is a symbol name in `src/` of the C tree at the sha of the
  row. It is never a line number. The line numbers in the module comments
  are only notes.
- A row is `closed` only if a named mutant configuration in `formal/tla`
  makes TLC report a violation of the invariant of that row. A pass of the
  model alone closes no row.
- A row with no failing mutant is `open`. A row whose binding or result we
  could not establish is `unknown`. No row is verified.
- A mutant is a configuration that changes the system: it sets a switch to
  the old code or to the design text. A configuration that only widens the
  environment (a dead engine, a late expiry, a dead worker) and fails on the
  new code too is a known gap. A gap does not close a row.
- A property can hold in the model only under its assumptions. The
  Assumptions column lists the bounds, the atomic steps and the fairness of
  the configurations of the row. `formal/manifest.py` prints them.
- The Env column is for the envelope rows P1 to P5 of the KB page
  `strategy/formalization-path`. This draft did not have that page, so the
  column is `unknown` in every row.

## Check

```sh
python3 formal/manifest.py --c-tree /path/to/freeunit
```

See "Manifest" in [README.md](README.md#manifest).

## Rows

C symbols name the code at the C sha of the row. A symbol that the pull
request adds is not in the pinned tree, so it is not listed; the module
header names it.

| ID | Env | Property | Invariant | Config | C sha | C symbols | Assumptions | Mutant | Status | Doc |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| IPC-1 | unknown | Workers dequeue requests in FIFO order, the doorbell count stays bounded, and every enqueued request is taken | `FIFOPreserved`, `DoorbellBounded`, `Liveness` | `FreeUnitIPC.cfg` | `f4c3d9de9` | `nxt_app_queue_send_bound`, `nxt_app_queue_notify_decision`, `nxt_app_queue_notification_received` | 3 workers; 8 slots; 6 requests; no tracking word, so no claim and no cancel; enqueue and dequeue are single atomic steps; no counter wrap; weak fairness on Next | none | open | [README](README.md#application-queue) |
| NNCQ-1 | unknown | The cycle arithmetic of both NNCQ rings does not collide at the index wrap, and the queue makes progress | `NoCycleCollision`, `QueuedInCycle`, `Progress`, deadlock | `FreeUnitNNCQ.cfg`, `FreeUnitNNCQ_port.cfg` | `f4c3d9de9` | `nxt_app_nncq_enqueue_pos`, `nxt_app_nncq_cycle_t`, `NXT_APP_NNCQ_CYCLES`, `nxt_nncq_cycle_t` | 4 slots; index wraps at 16 or 32 (2^32 in C); cycle type of 8 or 4 values (2^16 in C); one producer and one consumer, each step atomic; the ASSUME states the two static-assert conditions; no fairness | none | open | [README](README.md#queue-counters) |
| RT-1 | unknown | A request runs at most once, a retracted request never runs, the router answers once, and a slot is in one place | `ExclusiveOwnership`, `RetractedNeverRun`, `AnsweredOnce`, `SlotsExclusive` | `FreeUnitRoundTrip.cfg`, `FreeUnitRoundTrip_cancel.cfg`, `FreeUnitRoundTrip_notimer.cfg` | `f4c3d9de9` | `nxt_app_queue_recv_claim`, `nxt_router_msg_retract`, `nxt_router_app_timeout`, `nxt_router_app_requeue_handler` | NNCQ rings are linearizable FIFOs with no counter wrap; one router engine port; requests interleave as if each had its own router thread; no shared memory segments, fragments, GET_PORT or start-up; no 1000 ms poll timeout; timers expire at any moment; no worker crash in any configuration (MaxCrashes 0); `nxt_app_queue_depth()` is one read | none committed; switch `ClaimBeforeFree` exists, no configuration sets it FALSE | open | [README](README.md#router-to-worker-and-back) |
| RT-2 | unknown | The router handles the messages of a request in send order, and holds at most one datagram with no marker | `OrderOK`, `OneSuspended` | `FreeUnitRoundTrip_order.cfg`, `FreeUnitRoundTrip.cfg` | `f4c3d9de9` | `nxt_unit_req_send`, `nxt_unit_req_queue_drain`, `nxt_port_queue_read_handler` | as RT-1; plan S,Q,S in the order configuration; 2 workers; 2 requests; 2 slots | none committed; switches `DrainBeforeSocket`, `MarkerFirst` exist, no configuration sets them FALSE | open | [README](README.md#router-to-worker-and-back) |
| RT-3 | unknown | No lost wake-up and no lost message: no request waits with every worker asleep, no port is stalled, markers and nitems balance | `NoAppStall`, `NoStrandedRequest`, `NoPortStall`, `MarkersBalanced`, `NitemsBalanced`, deadlock | `FreeUnitRoundTrip_notimer.cfg`, `FreeUnitRoundTrip_depth.cfg` | `f4c3d9de9` | `nxt_app_queue_send_bound`, `nxt_app_queue_notify_decision`, `nxt_port_queue_read_handler`, `nxt_router_app_port_close` | as RT-1; acknowledgement timers off in notimer and depth; depth: 1 worker, 3 requests, depth_bound 2 | none committed; switches `ReaderRecheck`, `RearmOnClose` exist, no configuration sets them FALSE | open | [README](README.md#router-to-worker-and-back) |
| RT-4 | unknown | Every request eventually gets its response | `AllDone` | `FreeUnitRoundTrip_live.cfg` | `f4c3d9de9` | `nxt_router_response_ready_handler`, `nxt_router_req_headers_ack_handler` | as RT-1; 1 worker; 2 requests; no acknowledgement timers; weak fairness per worker, per request, reader and recovery; no symmetry | none | open | [README](README.md#router-to-worker-and-back) |
| PM-1 | unknown | A READ_SOCKET mark in the ring always has its datagram | `StrictNoOrphanMark` | `FreeUnitPortMark_live.cfg` | `944a356d5` | `nxt_port_socket_send`, `nxt_port_msg_chk_insert`, `nxt_port_msg_insert_tail`, `nxt_port_queue_read_handler` | pull request freeunit#1042 at 1e4b7712b is the passing side; ring of 2; socket of 2; NXT_PORT_MAX_FD_MSGS scaled to 1; at most 1 allocation failure; no dead peer; callers do not retry; no READ_QUEUE wake-ups; one critical section per step; ReaderFix `"base"` and MaxSuspFail 0, so no datagram comes ahead of its mark | `FreeUnitPortMark_master.cfg` (PrepareFirst FALSE, master) fails `StrictNoOrphanMark` | closed | [FreeUnitPortMark.tla](tla/FreeUnitPortMark.tla) header |
| PM-2 | unknown | With a dead peer, a mark with no datagram is left only after a send failed outright and the error handler ran | `NoOrphanMark` | `FreeUnitPortMark.cfg` | `944a356d5` | `nxt_port_socket_send`, `nxt_port_error_handler` | as PM-1; the peer can die; a dead peer makes every later send fail and stops the reader | none; `FreeUnitPortMark_harderr.cfg` fails only the stronger `StrictNoOrphanMark` on the pull request (it shows why the weak form is needed) | open | [FreeUnitPortMark.tla](tla/FreeUnitPortMark.tla) header |
| PM-3 | unknown | The messages of one sender reach the reader in send order | `PerSenderOrder` | `FreeUnitPortMark_order.cfg` | `944a356d5` | `nxt_port_socket_send`, `nxt_unit_ctx_port_recv` | as PM-1; ring of 3; 2 sender threads | none; `FreeUnitPortMark_order.cfg` fails `PerSenderOrder` on master and on the pull request alike: a known gap, not a mutant | open | [FreeUnitPortMark.tla](tla/FreeUnitPortMark.tla) header |
| PM-4 | unknown | fd_messages counts the queued descriptor messages and stays under the bound; no reservation is left; no duplicate delivery; every accepted message is delivered | `FdCount`, `FdBound`, `NoReservationLeft`, `OneSuspended`, `NoDupDelivery`, `Delivery` | `FreeUnitPortMark.cfg`, `FreeUnitPortMark_live.cfg` | `944a356d5` | `nxt_port_socket_send`, `nxt_port_msg_chk_insert` | as PM-1; Delivery under weak fairness of every sender, the write handler, the poller, the error handler and the reader | none | open | [FreeUnitPortMark.tla](tla/FreeUnitPortMark.tla) header |
| PM-5 | unknown | A datagram that the reader holds back is delivered at the place of its mark, also when a peer sends datagrams ahead of their marks | `MarkOrder` | `FreeUnitPortMark_toomany_ordered.cfg`, `FreeUnitPortMark_suspfail_ordered.cfg` | `944a356d5` | `nxt_port_queue_read_handler`, `nxt_unit_ctx_port_recv` | pull request freeunit#1122 at cb64e8de is the passing side (ReaderFix `"ordered"`); ring of 3; socket of 2; NXT_PORT_MAX_FD_MSGS scaled to 1; no allocation failure on the sender; no dead peer; one datagram is sent ahead of its mark (plan kinds R and M); at most 1 failed suspend in suspfail; one critical section per step | `FreeUnitPortMark_toomany_neg.cfg` (ReaderFix `"neg"`, e878fdc9) fails `MarkOrder` | closed | [FreeUnitPortMark.tla](tla/FreeUnitPortMark.tla) header |
| PM-6 | unknown | The reader does not wait on the socket for ever after it dropped or could not suspend a datagram that came ahead of its mark | deadlock | `FreeUnitPortMark_toomany_ordered.cfg`, `FreeUnitPortMark_suspfail_ordered.cfg`, `FreeUnitPortMark_suspfail_neg.cfg` | `944a356d5` | `nxt_port_queue_read_handler`, `nxt_unit_ctx_port_recv` | as PM-5 | `FreeUnitPortMark_toomany_base.cfg` and `FreeUnitPortMark_suspfail_base.cfg` (ReaderFix `"base"`, ba6ded07) deadlock | closed | [FreeUnitPortMark.tla](tla/FreeUnitPortMark.tla) header |
| SS-1 | unknown | The router and a worker never both free one slot | `NoDoubleFree` | `FreeUnitSlotState.cfg` | `f4c3d9de9` | none | binds to the design text of freeunit#896 (docs/design/ipc-request-handoff.md at c8d6a3e63, 4.2 and 4.3), not to C: C has no slot states at the pin; 2 slots; 3 requests; 2 workers; the deadline can expire at any step; the scan of the queue is atomic and exact; rings are FIFOs with no wrap; the acknowledgement ends the request | `FreeUnitSlotState_design.cfg` and `FreeUnitSlotState_design_cancel.cfg` (RouterFreesUnfound TRUE, the design text) fail `NoDoubleFree` | closed | [README](README.md#request-slot-states-of-the-138-design) |
| SS-2 | unknown | No slot leaks out of free_items | `NoLeak` | `FreeUnitSlotState.cfg` | `f4c3d9de9` | none | as SS-1; no worker dies | none; `FreeUnitSlotState_fix_kill_leak.cfg` (Kill TRUE) fails `NoLeak` on the fix itself: the open question of the design, not a mutant | open | [README](README.md#request-slot-states-of-the-138-design) |
| SS-3 | unknown | A free slot holds no request, and a slot holds one request | `FreeIsFree`, `OneRequestPerSlot` | `FreeUnitSlotState.cfg`, `FreeUnitSlotState_fix_kill.cfg` | `f4c3d9de9` | none | as SS-1; fix_kill lets workers die and turns the deadlock check off | none committed; the comment of `FreeUnitSlotState_design.cfg` says `FreeIsFree` fails one step earlier, but no configuration checks it | open | [README](README.md#request-slot-states-of-the-138-design) |
| AR-1 | unknown | The application is freed once, and the posted free never finds app_joint->app NULL | `FreeOnce` | `FreeUnitAppRef.cfg` | `f4c3d9de9` | `nxt_router_app_use`, `nxt_router_app_port_close`, `nxt_router_app_port_ready`, `nxt_router_free_app`, `nxt_router_start_app_process`, `nxt_router_app_use_unless_zero`, `nxt_router_app_release_posted` | master is the passing side: freeunit#1052 is merged as 6b65e2158; the two handlers release with nxt_router_app_release_posted() (PostedRelease TRUE), and `FreeUnitAppRef_inline.cfg` (the free at once, as at head 2cd91dc79) passes too; one application, one request, one exiting worker; at most 2 starts; the main engine is one thread and its posted work is a FIFO; socket events come between posted works in any order; the start handler is two steps; the free is one step; the mutex of the application is not modeled | `FreeUnitAppRef_before.cfg` (the code before 6b65e2158), `FreeUnitAppRef_close_only.cfg`, `FreeUnitAppRef_ready_only.cfg` (CloseGate or ReadyGate FALSE) fail `FreeOnce` | closed | [FreeUnitAppRef.tla](tla/FreeUnitAppRef.tla) header |
| AR-2 | unknown | No step uses the application after its free | `NoUseAfterFree` | `FreeUnitAppRef.cfg` | `f4c3d9de9` | `nxt_router_app_port_release`, `nxt_router_adjust_idle_timer`, `nxt_router_free_app` | as AR-1; the idle post is a free choice; its +1 and its post are one step | `FreeUnitAppRef_before_uaf.cfg` (both gates FALSE, the code before 6b65e2158) fails `NoUseAfterFree` | closed | [FreeUnitAppRef.tla](tla/FreeUnitAppRef.tla) header |
| AR-3 | unknown | The count matches the held references, no start after the free, no increment from zero, and the application is eventually freed | `RefsMatch`, `NoLateStart`, `NoIncFromZero`, `EventuallyFreed` | `FreeUnitAppRef.cfg` | `f4c3d9de9` | `nxt_router_app_use`, `nxt_router_free_app` | as AR-1; EventuallyFreed under weak fairness of Next, no symmetry | none; the mutant configurations do not check these properties | open | [FreeUnitAppRef.tla](tla/FreeUnitAppRef.tla) header |
| CW-1 | unknown | The size_t write limit of one pass does not wrap | `NoWrap` | `FreeUnitConnWrite.cfg` | `f4c3d9de9` | `nxt_conn_io_write`, `nxt_conn_io_sendfile` | line numbers of e749e9bf, the commit of freeunit#1095 on master; the cited lines are the same at the pin; limit 4 modulo 16 (10 MiB modulo 2^64 in C); header of 1 byte; file part of 9 bytes; the socket takes 1 to the request per call; no TLS sendbuf, no errors, no write timeout | `FreeUnitConnWrite_master.cfg` (Bounded FALSE, before freeunit#1095) fails `NoWrap` | closed | [README](README.md#connection-write-limit) |
| CW-2 | unknown | A pass sends at most the limit, yields at the limit, and the write ends | `PassBound`, `YieldAtLimit`, `EventuallyDone` | `FreeUnitConnWrite.cfg` | `f4c3d9de9` | `nxt_conn_io_write`, `nxt_conn_io_sendfile` | as CW-1; EventuallyDone under weak fairness of Send and NextPass | none; `FreeUnitConnWrite_master.cfg` checks `PassBound` and `YieldAtLimit` but stops at `NoWrap` first | open | [README](README.md#connection-write-limit) |
| ID-1 | unknown | A port is out of the idle lists while its worker runs a request | `PortBusyWhileRunning` | `FreeUnitIdle.cfg` | `f4c3d9de9` | `nxt_router_app_port_busy`, `nxt_router_app_port_idle`, `nxt_router_app_abandon`, `nxt_router_http_request_done`, `nxt_router_response_ready_handler` | pull request freeunit#1013 at ffd9c3849 is the passing side (open; its head is now 8931da047, with master merged in); the idle stop is that of master (StopKeeps and IdleTestsQuit TRUE); 2 workers; 2 requests; 1 spare; 1 thread; ClaimedExpiry FALSE: the deadline does not expire twice between the claim and the ACK of a live worker; the client close needs a response message that the router sent (plain HTTP/1 on epoll; TLS and other engines not checked); one port per worker; no process start; requests interleave freely | `FreeUnitIdle_master.cfg` (every abandon switch FALSE) fails `PortBusyWhileRunning`; `FreeUnitIdle_gap.cfg` (ClaimedExpiry TRUE) fails it on the pull request too: a known gap | closed | [FreeUnitIdle.tla](tla/FreeUnitIdle.tla) header |
| ID-2 | unknown | The idle accounting stays consistent: no reap while running, idle count, one list, reaper assert, not detached when idle | `NoReapWhileRunning`, `IdleCount`, `AtMostOneList`, `ReaperAssert`, `NotDetachedWhenIdle` | `FreeUnitIdle.cfg` | `f4c3d9de9` | `nxt_router_adjust_idle_timer`, `nxt_router_app_port_idle`, `nxt_router_app_spare_rebalance` | as ID-1 | none; the mutant configurations fail `PortBusyWhileRunning` first | open | [FreeUnitIdle.tla](tla/FreeUnitIdle.tla) header |
| ID-3 | unknown | Every abandoned request settles, and no port stays detached for ever | `AbandonSettles`, `DetachedEnds` | `FreeUnitIdle_live.cfg` | `f4c3d9de9` | `nxt_router_app_abandon`, `nxt_router_app_abandoned_settle` | as ID-1, but 1 worker with 2 threads, no spare; weak fairness of the request, quit and close steps; no symmetry | none | open | [FreeUnitIdle.tla](tla/FreeUnitIdle.tla) header |
| RP-1 | unknown | A response or ACK that the worker sent before it exited is not lost to REMOVE_PID | `ResponseKept` | `FreeUnitRemovePid.cfg`, `FreeUnitRemovePid_quit.cfg` | `f4c3d9de9` | `nxt_router_remove_pid_handler`, `nxt_router_req_headers_ack_handler`, `nxt_port_close`, `nxt_router_app_process_remove_pid` | pull request freeunit#1051 at ef98e37f9 is the passing side (master 65c54c875 has 32cd7c7b with the same title; the model was not re-run against it); one worker; 2 engines, request r on engine r; an engine port is one FIFO; posted work of one thread runs in order; a configuration takes at most one engine out, after the read steps (ConfRemoval none or after); nxt_port_read_pending() reads every message in the port; allocation and post succeed | `FreeUnitRemovePid_master.cfg` (ReadBeforeRemove FALSE) fails `ResponseKept`; `FreeUnitRemovePid_gap_conf.cfg` (ConfRemoval any) fails it on the pull request too: a known gap | closed | [FreeUnitRemovePid.tla](tla/FreeUnitRemovePid.tla) header |
| RP-2 | unknown | The removal of the process runs in the end | `RemovalRuns` | `FreeUnitRemovePid.cfg`, `FreeUnitRemovePid_quit.cfg` | `f4c3d9de9` | `nxt_router_remove_pid_handler`, `nxt_port_rpc_remove_peer` | as RP-1; no dead engine (DeadEngines empty); weak fairness of the worker, the main engine and each engine | none; `FreeUnitRemovePid_gap_dead.cfg` (an engine that failed at start) fails `RemovalRuns` on the pull request: a known gap, not a mutant | open | [FreeUnitRemovePid.tla](tla/FreeUnitRemovePid.tla) header |
| RP-3 | unknown | The process is removed once, and every request is answered | `RemovedOnce`, `AllAnswered` | `FreeUnitRemovePid.cfg`, `FreeUnitRemovePid_quit.cfg` | `f4c3d9de9` | `nxt_router_remove_pid_handler`, `nxt_router_app_process_remove_pid` | as RP-2 | none | open | [FreeUnitRemovePid.tla](tla/FreeUnitRemovePid.tla) header |
| CF-1 | unknown | A 200 means that the configuration reached the disk | `Durable` | `FreeUnitConfig.cfg` | `e752b88a` | `nxt_controller_conf_handler`, `nxt_controller_conf_store`, `nxt_main_port_conf_store_handler` | 2 PUTs that each replace the whole configuration; a TCP address and a Unix socket; no router or main restart; no applications, certificates or engines; FIFO channels; no message loss; a bind fails only when another program holds the address; at most 1 controller death and 1 failed store | `FreeUnitConfig_early200.cfg` (AnswerAfterStore FALSE, before freeunit#698) fails `Durable` | closed | [README](README.md#configuration-change) |
| CF-2 | unknown | At rest the disk has what the router runs, unless a store failed | `QuietDisk` | `FreeUnitConfig.cfg`, `FreeUnitConfig_move.cfg` | `e752b88a` | `nxt_main_process_sigchld_handler`, `nxt_main_store_exited`, `nxt_controller_prefork` | 2 PUTs that each replace the whole configuration; a TCP address and a Unix socket; no router or main restart; no applications, certificates or engines; FIFO channels; no message loss; a bind fails only when another program holds the address; at most 1 controller death | `FreeUnitConfig_nostorewait.cfg` (StoreWait FALSE) fails `QuietDisk` | closed | [README](README.md#configuration-change) |
| CF-3 | unknown | At rest the controller shows what the router runs | `QuietAgree` | `FreeUnitConfig.cfg`, `FreeUnitConfig_move.cfg`, `FreeUnitConfig_bind.cfg` | `e752b88a` | `nxt_router_conf_data_handler`, `nxt_router_conf_deferred_handler`, `nxt_controller_send_current_conf`, `nxt_controller_conf_init_handler` | 2 PUTs that each replace the whole configuration; a TCP address and a Unix socket; no router or main restart; no applications, certificates or engines; FIFO channels; no message loss; a bind fails only when another program holds the address; master holds it with no other program on a freed address | `FreeUnitConfig_refuse.cfg` (DeferBusy FALSE) and `FreeUnitConfig_overtake.cfg` (DeferredFirst FALSE) fail `QuietAgree`; `FreeUnitConfig_gap_restart.cfg` fails it on master: a known gap | closed | [README](README.md#configuration-change) |
| CF-4 | unknown | A failed apply leaves no socket and no Unix socket file | `QuietSockets` | `FreeUnitConfig_bind.cfg` | `e752b88a` | `nxt_router_conf_error`, `nxt_router_listen_socket_unlink`, `nxt_main_port_socket_handler` | 2 PUTs that each replace the whole configuration; a TCP address and a Unix socket; no router or main restart; no applications, certificates or engines; FIFO channels; no message loss; a bind fails only when another program holds the address; no controller death | `FreeUnitConfig_nounlink.cfg` (UnlinkOnRollback FALSE, before bb2e3ac3) fails `QuietSockets` | closed | [README](README.md#configuration-change) |
| CF-5 | unknown | Every PUT is answered, or its connection is lost | `NoHang`, `EveryAnswer` | `FreeUnitConfig_live.cfg` | `e752b88a` | `nxt_controller_flush_requests`, `nxt_controller_check_postpone_request` | 2 PUTs that each replace the whole configuration; a TCP address and a Unix socket; no router or main restart; no applications, certificates or engines; FIFO channels; no message loss; a bind fails only when another program holds the address; weak fairness of the steps of the processes | none | open | [README](README.md#configuration-change) |
| IS-1 | unknown | A request that the application can finish gets no error because the idle timer stops its process (freeunit#1102) | `NoLostRequest` | `FreeUnitIdleStop_untimed.cfg`, `FreeUnitIdleStop_untimed_ws.cfg`, `FreeUnitIdleStop_threads.cfg` | `0ae73b76` | `nxt_router_adjust_idle_timer`, `nxt_router_req_headers_ack_handler`, `nxt_unit_quit` | branch fix/idle-timer-bounds at 00baee7c is the passing side; 2 or 3 requests; 1 or 2 contexts; max 1 or 2; process ids are used again; no clock: a wait of 2 s or 5 s ends only when the router and libunit are at rest (FastFirst); no crash, no failed start, no failed QUIT, no detached work of the application, no configuration change; in untimed the waits end at any moment, but the router handles an acknowledgement in less than 5 s, and the main context sends the QUIT on in the step that reads it | `FreeUnitIdleStop_1102.cfg` (KeepUntilExit FALSE, before freeunit#1111) and `FreeUnitIdleStop_untimed_unread.cfg` (ReadFirst FALSE) fail `NoLostRequest`; `FreeUnitIdleStop_gap_relay.cfg` (SplitRelay TRUE) fails it on the fix too: a known gap | closed | [README](README.md#idle-timer-process-start-and-the-processes-that-do-not-exit) |
| IS-2 | unknown | app->processes does not go below zero, and the counters match the processes and their contexts (freeunit#1103) | `NoWrap`, `CountsMatch`, `SlotBound` | `FreeUnitIdleStop_untimed.cfg`, `FreeUnitIdleStop_untimed_ws.cfg`, `FreeUnitIdleStop_threads.cfg` | `0ae73b76` | `nxt_router_app_port_close`, `nxt_router_app_quit_expire`, `nxt_router_app_port_idle`, `nxt_port_hash_count_pid` | as IS-1; the passing configurations check CountsMatch, which implies NoWrap; CountsMatch and SlotBound have no mutant | `FreeUnitIdleStop_1103.cfg` (KeepUntilExit FALSE) fails `NoWrap`; `FreeUnitIdleStop_1103_dead.cfg` fails the temporal property `NoDeadAfterWrap` | closed | [README](README.md#idle-timer-process-start-and-the-processes-that-do-not-exit) |
| IS-3 | unknown | A request that waits is answered, also when a stopped process does not exit | `Served` | `FreeUnitIdleStop_wait.cfg`, `FreeUnitIdleStop_busy.cfg`, `FreeUnitIdleStop_deadline.cfg`, `FreeUnitIdleStop_ws.cfg`, `FreeUnitIdleStop_ws_max1.cfg`, `FreeUnitIdleStop_mix.cfg`, `FreeUnitIdleStop_spare.cfg` | `0ae73b76` | `nxt_router_app_requests_wait`, `nxt_router_app_need_start`, `nxt_router_app_can_start`, `nxt_router_app_quit_expire` | branch fix/idle-timer-bounds at 00baee7c is the passing side; 2 or 3 requests; 1 or 2 contexts; max 1 or 2; process ids are used again; no clock: a wait of 2 s or 5 s ends only when the router and libunit are at rest (FastFirst); no crash, no failed start, no failed QUIT, no detached work of the application, no configuration change; spare 0 for a process that never ends its request; weak fairness of the router, libunit, the timers, a client that leaves and each request that can end | `FreeUnitIdleStop_wait_master.cfg`, `FreeUnitIdleStop_busy_master.cfg`, `FreeUnitIdleStop_ws_master.cfg` (master), `FreeUnitIdleStop_wait_nolimit.cfg` (LimitWait FALSE) and `FreeUnitIdleStop_busy_nofree.cfg` (FreeWhenWait FALSE) fail `Served`; `FreeUnitIdleStop_gap_spare.cfg` and `FreeUnitIdleStop_gap_1013.cfg` fail it on the fix too: known gaps | closed | [README](README.md#idle-timer-process-start-and-the-processes-that-do-not-exit) |
| IS-4 | unknown | For each slot at most two processes live that no client waits for | `LiveBound` | `FreeUnitIdleStop_stuck.cfg`, `FreeUnitIdleStop_stuck_ctx.cfg`, `FreeUnitIdleStop_deadline.cfg`, `FreeUnitIdleStop_mix.cfg`, `FreeUnitIdleStop_late.cfg` | `0ae73b76` | `nxt_router_app_quit_expire`, `nxt_unit_quit` | branch fix/idle-timer-bounds at 00baee7c is the passing side; 2 or 3 requests; 1 or 2 contexts; max 1 or 2; process ids are used again; no clock: a wait of 2 s or 5 s ends only when the router and libunit are at rest (FastFirst); no crash, no failed start, no failed QUIT, no detached work of the application, no configuration change; asynchronous application: a context reads its port while a request runs | `FreeUnitIdleStop_stuck_master.cfg` (master) and `FreeUnitIdleStop_stuck_nowait.cfg` (QuitWhileWait FALSE) fail `LiveBound` | closed | [README](README.md#idle-timer-process-start-and-the-processes-that-do-not-exit) |
| IS-5 | unknown | A process that lost its slot exits once no client waits for it | `SlotFreeExits` | `FreeUnitIdleStop_stuck_ctx.cfg`, `FreeUnitIdleStop_deadline.cfg`, `FreeUnitIdleStop_late.cfg`, `FreeUnitIdleStop_mix.cfg` | `0ae73b76` | `nxt_router_app_quit_expire`, `nxt_unit_quit`, `nxt_unit_run` | as IS-4; weak fairness as IS-3 | `FreeUnitIdleStop_stuck_nolast.cfg` (LastQuit FALSE), `FreeUnitIdleStop_stuck_ctx_mainport.cfg` (QuitAllPorts FALSE) and `FreeUnitIdleStop_deadline_held.cfg` (EndAbandoned FALSE) fail `SlotFreeExits`; `FreeUnitIdleStop_gap_blocking.cfg` and `FreeUnitIdleStop_gap_late.cfg` fail it on the fix too: known gaps | closed | [README](README.md#idle-timer-process-start-and-the-processes-that-do-not-exit) |
| IS-6 | unknown | With a blocking application a process starts only when a request waits | `StartForWait` | `FreeUnitIdleStop_threads.cfg` | `0ae73b76` | `nxt_router_app_need_start` | as IS-1; 2 contexts, max 1, spare 0 | `FreeUnitIdleStop_threads_nocount.cfg` (CountWork FALSE) fails `StartForWait` | closed | [README](README.md#idle-timer-process-start-and-the-processes-that-do-not-exit) |
| IS-7 | unknown | The router ends no open WebSocket | `WsKept` | `FreeUnitIdleStop_ws.cfg`, `FreeUnitIdleStop_ws_max1.cfg`, `FreeUnitIdleStop_late.cfg`, `FreeUnitIdleStop_untimed_ws.cfg` | `0ae73b76` | `nxt_router_app_quit_expire` | as IS-1 | none | open | [README](README.md#idle-timer-process-start-and-the-processes-that-do-not-exit) |
| RS-1 | unknown | The router does not use the queue of a closed shared port, and the references of each shared port match | `NoClosedQueue`, `RefsMatch` | `FreeUnitRestart.cfg`, `FreeUnitRestart_full.cfg`, `FreeUnitRestart_max2.cfg` | `0ae73b76` | `nxt_router_app_restart_handler`, `nxt_router_msg_retract`, `nxt_router_app_resend`, `nxt_router_app_queue_send`, `nxt_port_close` | pull request freeunit#1136 at 8c7efab5 is the passing side; 2 or 3 requests; 2 restarts; max 1 or 2; 1 context; each request has its own engine; the restart is one step; no process dies in a request; a start succeeds; the doorbells of the old socket are not modeled | `FreeUnitRestart_master.cfg` (master) and `FreeUnitRestart_unmap.cfg` (KeepOpen FALSE) fail `NoClosedQueue`; `RefsMatch` has no mutant | closed | [README](README.md#restart-of-an-application-with-waiting-requests) |
| RS-2 | unknown | Each request that waits at a restart is answered | `Served` | `FreeUnitRestart.cfg`, `FreeUnitRestart_full.cfg`, `FreeUnitRestart_max2.cfg` | `0ae73b76` | `nxt_router_app_resend`, `nxt_router_app_port_ready`, `nxt_router_app_port_close` | as RS-1; weak fairness of the engines, the main thread, the processes and each request that can end | `FreeUnitRestart_noresend.cfg` (ResendAll FALSE) fails `Served`; `FreeUnitRestart_gap_ctx.cfg` (2 contexts) fails it on the pull request too: a known gap | closed | [README](README.md#restart-of-an-application-with-waiting-requests) |
| RS-3 | unknown | app->resend_pending counts the requests on their way between the lists | `ResendCount` | `FreeUnitRestart.cfg`, `FreeUnitRestart_full.cfg`, `FreeUnitRestart_max2.cfg` | `0ae73b76` | `nxt_router_app_resend_post`, `nxt_router_app_resend_done` | as RS-1 | `FreeUnitRestart_mark.cfg` (MarkInWork FALSE) fails `ResendCount` | closed | [README](README.md#restart-of-an-application-with-waiting-requests) |
| RS-4 | unknown | A request runs at most once and gets no error, and a work item is not posted again before it runs | `RunsOnce`, `NoError`, `WorkOnce` | `FreeUnitRestart.cfg`, `FreeUnitRestart_full.cfg`, `FreeUnitRestart_max2.cfg` | `0ae73b76` | `nxt_app_queue_cancel`, `nxt_app_queue_recv_claim`, `nxt_router_app_requeue_handler` | as RS-1 | none | open | [README](README.md#restart-of-an-application-with-waiting-requests) |
| RQ-1 | unknown | No handler uses a request after its memory pool is free | `NoUseAfterFree` | `FreeUnitReqPool.cfg` | `0ae73b76` | `nxt_router_app_requeue_handler`, `nxt_router_app_port_close`, `nxt_router_app_resend`, `nxt_router_http_request_release`, `nxt_http_request_close_handler` | pull request freeunit#1151 at e7178763 is the passing side; 2 requests, each on its own engine; max 1; at most 2 deaths; a start succeeds; the works of an engine run in any order; no deadline, no engine shutdown, no full queue, no configuration change | `FreeUnitReqPool_master.cfg`, `FreeUnitReqPool_master_open.cfg` (ReleaseLast FALSE) and `FreeUnitReqPool_noref.cfg` (WorkOwnsRef FALSE) fail `NoUseAfterFree` | closed | [README](README.md#request-memory-when-the-last-process-dies) |
| RQ-2 | unknown | Each pool is freed in the end, a list holds a reference to each of its requests, and one death gives at most one start | `AllFreed`, `LinkHeld`, `OneStart`, `NoStartInSweep`, `AnsweredOnce` | `FreeUnitReqPool.cfg` | `0ae73b76` | `nxt_request_rpc_data_unlink`, `nxt_router_app_resend_post`, `nxt_router_app_port_ready` | as RQ-1; weak fairness of the main thread, the engines and the claim | none | open | [README](README.md#request-memory-when-the-last-process-dies) |
| RL-1 | unknown | No function of the router uses a request after its memory pool is free | `NoUseAfterFree` | `FreeUnitRequestLife.cfg`, `FreeUnitRequestLife_two.cfg`, `FreeUnitRequestLife_engines.cfg` | `0ae73b76` | `nxt_router_app_requeue_handler`, `nxt_router_app_port_close`, `nxt_router_app_resend`, `nxt_router_app_timeout`, `nxt_router_http_request_error`, `nxt_event_engine_start` | pull request freeunit#1151 at e7178763 is the passing side; 1 or 2 requests; 1 or 2 engines; max 1; at most 2 deaths, 1 failed start and 1 full queue in a resend; the works of one iteration run in any order; no deadline in engines; no fairness | `FreeUnitRequestLife_master.cfg` and `FreeUnitRequestLife_master_open.cfg` (ReleaseLast FALSE) and `FreeUnitRequestLife_resend.cfg` (ResendLast FALSE) fail `NoUseAfterFree` | closed | [README](README.md#life-of-a-request-in-the-router) |
| RL-2 | unknown | The retain count of the pool is the number of its holders; app->resend_pending counts the requests between the lists | `RefsMatch`, `ResendCount` | `FreeUnitRequestLife.cfg`, `FreeUnitRequestLife_two.cfg`, `FreeUnitRequestLife_engines.cfg` | `0ae73b76` | `nxt_request_rpc_data_unlink`, `nxt_router_http_request_release`, `nxt_http_request_close_handler` | as RL-1 | `FreeUnitRequestLife_leak.cfg` (UnlinkReleases FALSE) and `FreeUnitRequestLife_swept.cfg` (CheckUnlinked FALSE) fail `RefsMatch`; `ResendCount` has no mutant | closed | [README](README.md#life-of-a-request-in-the-router) |
| RL-3 | unknown | A process takes a request at most once | `RunAtMostOnce` | `FreeUnitRequestLife.cfg`, `FreeUnitRequestLife_two.cfg`, `FreeUnitRequestLife_engines.cfg` | `0ae73b76` | `nxt_router_msg_retract`, `nxt_app_queue_cancel` | as RL-1 | `FreeUnitRequestLife_noretract.cfg` (RetractFirst FALSE) fails `RunAtMostOnce` | closed | [README](README.md#life-of-a-request-in-the-router) |
| RL-4 | unknown | No process starts while an engine still decides about a swept request | `NoStartWhileRequeuing` | `FreeUnitRequestLife.cfg`, `FreeUnitRequestLife_two.cfg`, `FreeUnitRequestLife_engines.cfg` | `0ae73b76` | `nxt_router_app_can_start`, `nxt_router_app_port_close` | as RL-1 | `FreeUnitRequestLife_starts.cfg` (HoldStart FALSE) fails `NoStartWhileRequeuing` | closed | [README](README.md#life-of-a-request-in-the-router) |
| PM-7 | unknown | The reader drops no message of a sender that puts the mark first, also after datagrams that never get a mark | `NoHonestLoss` | `FreeUnitPortMark_unmarked_takeover.cfg` | `0ae73b76` | `nxt_port_queue_read_handler` | branch fix/port-read-ahead at 6df36de1 is the passing side; ring of 3; socket of 2; two datagrams with no mark (kind U), then 3 big messages of one correct sender; no deadlock check: the last datagram stays suspended until a later one comes; the libunit reader has no such change and is not in this row | `FreeUnitPortMark_unmarked_ordered.cfg` (ReaderFix `"ordered"`, master) fails `NoHonestLoss`; `FreeUnitPortMark_unmarked_order.cfg` fails `PerSenderOrder` on both: a known gap | closed | [FreeUnitPortMark.tla](tla/FreeUnitPortMark.tla) header |
| PM-8 | unknown | The change of PM-7 keeps the order of late marks, and the reader does not wait for ever | `MarkOrder`, deadlock | `FreeUnitPortMark_toomany_takeover.cfg`, `FreeUnitPortMark_suspfail_takeover.cfg` | `0ae73b76` | `nxt_port_queue_read_handler` | as PM-5, with ReaderFix `"takeover"` | `FreeUnitPortMark_toomany_neg.cfg` fails `MarkOrder`; `FreeUnitPortMark_toomany_base.cfg` and `FreeUnitPortMark_suspfail_base.cfg` deadlock | closed | [FreeUnitPortMark.tla](tla/FreeUnitPortMark.tla) header |
| ID-4 | unknown | The ACK of a request that a process took before it read the QUIT of the idle timer finds the port of the process | `AckFindsPort` | `FreeUnitIdle.cfg` | `f4c3d9de9` | `nxt_router_app_idle_quit`, `nxt_router_req_headers_ack_handler`, `nxt_router_adjust_idle_timer` | as ID-1; the QUIT of the idle timer is graceful and the port stays in app->port_hash until the process exits (6c4bd867, 91d50b8e); the QUIT with no parameter comes only to a port with no active request; a first QUIT that goes out with no parameter is not in the model | `FreeUnitIdle_stop_before.cfg` (StopKeeps FALSE, the stop before 6c4bd867) fails `AckFindsPort` | closed | [FreeUnitIdle.tla](tla/FreeUnitIdle.tla) header |
| ID-5 | unknown | A port that the idle timer stopped, or that left the application, is in no idle list again | `ReapedStaysOut` | `FreeUnitIdle.cfg` | `f4c3d9de9` | `nxt_router_app_port_idle`, `nxt_router_app_quit_expire`, `nxt_router_app_normal_quit` | as ID-4 | `FreeUnitIdle_noquittest.cfg` (IdleTestsQuit FALSE: no quit_sent test in nxt_router_app_port_idle()) fails `ReapedStaysOut` | closed | [FreeUnitIdle.tla](tla/FreeUnitIdle.tla) header |
| PL-1 | unknown | rt->ports has no entry of a freed port | `NoStaleEntry` | `FreeUnitPortLife.cfg` | `f4c3d9de9` | `nxt_router_free_app`, `nxt_runtime_port_remove`, `nxt_port_use` | one process with a main port and a context port; one holder of each port at most; one engine that writes; the exit handles the two ports in two steps, each other action is atomic; a drop on another thread releases at once; the lookup that reads a stale entry (a later process with the same pid) is not in the model | `FreeUnitPortLife_stale.cfg` (FreeRemoves FALSE, the code before 7115a2a6 of freeunit#1145) fails `NoStaleEntry` | closed | [FreeUnitPortLife.tla](tla/FreeUnitPortLife.tla) header |
| PL-2 | unknown | A port that has a holder is not freed | `HolderKeeps` | `FreeUnitPortLife.cfg` | `f4c3d9de9` | `nxt_router_free_app`, `nxt_runtime_port_remove`, `nxt_process_close_ports` | as PL-1; a holder at the free of the application is a message that waits for the socket | `FreeUnitPortLife_holder.cfg` (FreeRemoves FALSE) fails `HolderKeeps` | closed | [FreeUnitPortLife.tla](tla/FreeUnitPortLife.tla) header |
| PL-3 | unknown | An engine that holds a port writes to a mapped queue and an open descriptor | `WriteOnLive` | `FreeUnitPortLife.cfg` | `f4c3d9de9` | `nxt_port_close`, `nxt_port_use`, `nxt_port_socket_write2` | as PL-1; a write is two steps: the engine reads the queue address and the descriptor, then it uses them | `FreeUnitPortLife_unmapped.cfg` (CloseKeeps FALSE, the code before 4142fd5e of freeunit#1169) fails `WriteOnLive` | closed | [FreeUnitPortLife.tla](tla/FreeUnitPortLife.tla) header |
| PL-4 | unknown | The count of a port is the number of its references, a freed port is in no table, and the ports are freed at the end | `RefsMatch`, `FreedIsOut`, `NoLeak` | `FreeUnitPortLife.cfg` | `f4c3d9de9` | `nxt_port_use`, `nxt_runtime_port_add`, `nxt_router_app_port_close` | as PL-1 | none; the mutant configurations do not check these properties | open | [FreeUnitPortLife.tla](tla/FreeUnitPortLife.tla) header |
| UR-1 | unknown | At the end the libunit reader holds no datagram back and waits for none | `NoneHeld` | `FreeUnitUnitRecv.cfg` | `f4c3d9de9` | `nxt_unit_ctx_port_recv`, `nxt_unit_is_socket_quit`, `nxt_runtime_port_send_quit` | the candidate change (QuitFirst TRUE) is the passing side, and it is in no code; one router thread with 4 sends; 2 QUIT datagrams with no mark; a router never writes a QUIT to the socket of a port with a ring; no READ_QUEUE wake-ups; the reader goes on after a QUIT; no failure of the reader | `FreeUnitUnitRecv_master.cfg` (QuitFirst FALSE, master) fails `NoneHeld` | closed | [FreeUnitUnitRecv.tla](tla/FreeUnitUnitRecv.tla) header |
| UR-2 | unknown | The caller gets every message of the router, in the order of the sends, and the reader never holds two datagrams | `InOrder`, `NeverTooMany`, `AllGot` | `FreeUnitUnitRecv.cfg`, `FreeUnitUnitRecv_master_noquit.cfg` | `f4c3d9de9` | `nxt_unit_ctx_port_recv`, `nxt_unit_port_recv` | as UR-1; weak fairness of the senders and of the reader; `FreeUnitUnitRecv_master_noquit.cfg` is master with no QUIT in the socket | none | open | [FreeUnitUnitRecv.tla](tla/FreeUnitUnitRecv.tla) header |
| ST-1 | unknown | The main process does not exit before its children | `MainLast` | `FreeUnitStop_ignore.cfg` | `f4c3d9de9` | `nxt_main_process_sigterm_handler`, `nxt_main_process_sigquit_handler`, `nxt_runtime_quit`, `nxt_main_process_sigchld_handler` | pull request freeunit#1173 is the passing side (open); the main process, the router and one application process with one request; no prototype, no controller; a QUIT is not lost and a process reads its QUITs in order; no start of a process and no change of the configuration during the stop; weak fairness of each process and of the signals; two SIGQUIT | `FreeUnitStop_second.cfg` (IgnoreSecond FALSE, master) fails `MainLast` | closed | [FreeUnitStop.tla](tla/FreeUnitStop.tla) header |
| ST-2 | unknown | A request is lost only after a NORMAL QUIT or at the deadline of the router | `GracefulKeeps` | `FreeUnitStop_drain.cfg` | `f4c3d9de9` | `nxt_signal_quit_handler`, `nxt_runtime_stop_all_processes`, `nxt_unit_quit` | pull request freeunit#1172 is the passing side (open); as ST-1; SIGQUIT and then SIGTERM; Deadline FALSE | `FreeUnitStop_graceful.cfg` (Drain FALSE, master, one SIGQUIT) fails `GracefulKeeps` | closed | [FreeUnitStop.tla](tla/FreeUnitStop.tla) header |
| ST-3 | unknown | SIGTERM in a graceful stop ends the wait of the router before its deadline | `RouterStops` | `FreeUnitStop_drain.cfg`, `FreeUnitStop_drain_hung.cfg`, `FreeUnitStop_both_cutfirst.cfg` | `f4c3d9de9` | `nxt_main_process_sigterm_handler`, `nxt_runtime_stop_all_processes`, `nxt_signal_quit_handler` | pull request freeunit#1172 is the passing side (open), alone or with freeunit#1173 when the test of #1172 runs first (CutFirst TRUE); as ST-1; Deadline FALSE | `FreeUnitStop_both.cfg` (both pull requests, the test of #1173 first) fails `RouterStops` | closed | [FreeUnitStop.tla](tla/FreeUnitStop.tla) header |
| ST-4 | unknown | The signals stop the server: the main process exits | `Stops` | `FreeUnitStop.cfg`, `FreeUnitStop_ignore.cfg`, `FreeUnitStop_drain.cfg`, `FreeUnitStop_second_hung.cfg` | `f4c3d9de9` | `nxt_runtime_quit`, `nxt_main_process_sigchld_handler`, `nxt_unit_quit` | as ST-1; an application that returns, but in `FreeUnitStop_second_hung.cfg` (master, two SIGTERM), where the second signal stops the main process | none; with an application that hangs `FreeUnitStop_hung.cfg` (master, one signal), `FreeUnitStop_ignore_hung.cfg` (#1173) and `FreeUnitStop_both_hung.cfg` (both) fail `Stops`: known gaps, not mutants | open | [FreeUnitStop.tla](tla/FreeUnitStop.tla) header |
| RP-4 | unknown | At the end no request waits with its ACK for a worker that is gone | `NoStuckAcked` | `FreeUnitRemovePid_drain.cfg`, `FreeUnitRemovePid_drain_pr_post.cfg` | `f4c3d9de9` | `nxt_router_remove_pid_handler`, `nxt_router_app_process_remove_pid`, `nxt_router_engines_post` | a candidate change is the passing side (PostToDraining TRUE: the removal also posts to the engines that drain); it is not on master; alone or with freeunit#1051; one worker that can exit with unfinished requests (WorkerCrash); 2 engines, request r on engine r; a configuration takes at most one engine out, at any moment; no "timeout" limit of the application; allocation and post succeed | `FreeUnitRemovePid_drain_master.cfg` (PostToDraining FALSE, master) fails `NoStuckAcked`; `FreeUnitRemovePid_drain_pr.cfg` (freeunit#1051 alone) fails it too; `FreeUnitRemovePid_drain_fixed.cfg` (master, no engine taken out) passes | closed | [FreeUnitRemovePid.tla](tla/FreeUnitRemovePid.tla) header |
| SR-1 | unknown | An answered start leaves no live child that no request can reach, and "max": 1 holds over repeated starts | `NoUnreachableLiveProcess`, `ProcessBound` | `FreeUnitStartRefused.cfg` | `944a356d5` | `nxt_router_new_port_handler`, `nxt_port_process_ready_handler` | the passing side is freeunit#1232, merged as 3b2b536f; one starter; 2 starts one at a time; "max": 1; the refusal message is not lost; the kill works; isolated_pid > 0; credentials assumed, the sender gate is not modeled | `FreeUnitStartRefused_nokill.cfg` (RefuseKills FALSE) fails `NoUnreachableLiveProcess` | closed | [FreeUnitStartRefused.tla](tla/FreeUnitStartRefused.tla) header |
| SR-2 | unknown | Every start is answered once, and in the end | `AnsweredOnce`, `AllDone` | `FreeUnitStartRefused.cfg` | `944a356d5` | `nxt_router_new_port_handler`, `nxt_router_remove_pid_handler` | as SR-1; AllDone under weak fairness of Next | `FreeUnitStartRefused_nostream.cfg` (RestoreStream FALSE) fails `AllDone` | closed | [FreeUnitStartRefused.tla](tla/FreeUnitStartRefused.tla) header |
| SR-3 | unknown | A refusal that is not from the router, or a late refusal for a reused stream, kills no child | `NoForeignKill`, `NoStaleKill` | `FreeUnitStartRefused.cfg` | `944a356d5` | `nxt_router_new_port_handler` | as SR-1; one foreign and one stale refusal per start at most | `FreeUnitStartRefused_foreign.cfg` (ForeignRefusal TRUE) fails `NoForeignKill`; `FreeUnitStartRefused_stale.cfg` (StaleGate FALSE) fails `NoStaleKill` | closed | [FreeUnitStartRefused.tla](tla/FreeUnitStartRefused.tla) header |
| SR-4 | unknown | The start ends when there are no sender credentials | `AllDone` | `FreeUnitStartRefused_nocred.cfg` | `944a356d5` | `nxt_router_new_port_handler`, `nxt_port_process_ready_handler` | as SR-1, but Credentials FALSE (macOS) | none; the configuration fails `AllDone` on the pull request too: a known gap, not a mutant | open | [FreeUnitStartRefused.tla](tla/FreeUnitStartRefused.tla) header |
| SR-5 | unknown | The death of the starter answers its start with an error | `AllDone` | `FreeUnitStartRefused_peer.cfg` | `5e2df4d` | `nxt_port_rpc_remove_peer`, `nxt_port_rpc_ex_set_peer` | as SR-1, but StarterCanDie TRUE; ProcessBound is not checked, the unreachable child holds the bound until it exits; UnreachableDies assumes that child eventually exits on its own, no mechanism in C guarantees it | `FreeUnitStartRefused_starterdies.cfg` (PeerRule FALSE) fails `AllDone` | closed | [README](README.md#a-start-whose-port-the-router-cannot-take) |
| SR-6 | unknown | An undeliverable refusal is answered by the router and the child stays | `NoUnreachableLiveProcess` | `FreeUnitStartRefused_fallback.cfg` | `5e2df4d` | `nxt_router_new_port_handler` | as SR-1, but FallbackError TRUE (PR #1232 at c7f4de0f, merged as 3b2b536f) | none; the configuration fails `NoUnreachableLiveProcess` on the pull request too: known, not a mutant | open | [README](README.md#a-start-whose-port-the-router-cannot-take) |
| CT-1 | unknown | With no loss the controller sends the configuration once per router generation and the control API listens, in either arrival order and over a router restart | `ConfOncePerGen`, `NoConfWithoutBoth`, `AllDone` | `FreeUnitController.cfg` | `5e2df4d` | `nxt_controller_process_new_port_handler`, `nxt_controller_router_ready_handler`, `nxt_router_greet_controller` | cites master 5e2df4d, not the pin; 2 router generations; no loss; no duplicate; AllDone under weak fairness of Next | none | open | [README](README.md#the-controller-and-the-router-at-start) |
| CT-2 | unknown | A lost port announcement or a lost PROCESS_READY does not leave the controller waiting for ever | `NoStuckHalf`, `AllDone` | `FreeUnitController_watchdog.cfg` | `5e2df4d` | `nxt_controller_process_new_port_handler`, `nxt_controller_router_ready_handler`, `nxt_port_send_new_port` | as CT-1, but a half can be lost; the watchdog fix re-asks and a re-asked half is not lost again (bounded loss); NoStuckHalf is not checked in the watchdog configuration, AllDone carries the row | `FreeUnitController_loss.cfg` (Loss TRUE, Watchdog FALSE, the current code) fails `NoStuckHalf` | closed | [README](README.md#the-controller-and-the-router-at-start) |
| CT-3 | unknown | A duplicate half does not send the configuration twice | `ConfOncePerGen` | `FreeUnitController_dupguard.cfg` | `5e2df4d` | `nxt_controller_router_ready_handler`, `nxt_controller_send_current_conf` | as CT-1, but one duplicate half per generation; the guard fix drops the pending trigger | `FreeUnitController_duplicate.cfg` (Duplicate TRUE, DuplicateGuard FALSE; no current path produces a duplicate, this guards a future retransmit) fails `ConfOncePerGen` | closed | [README](README.md#the-controller-and-the-router-at-start) |
| HTTP-1 | unknown | No request starts on a draining listener | `NoStartAfterDrain`, `DrainTerminates` | `FreeUnitHTTP_fix.cfg` | `5e2df4d` | `nxt_h1p_keepalive`, `nxt_h1p_conn_request_init` | cites master 5e2df4d, not the pin; one connection; at most 3 requests; fairness excludes the client sending | `FreeUnitHTTP_baseline.cfg` and `FreeUnitHTTP_only_backpressure.cfg` (DrainGuard FALSE, the current code) fail `NoStartAfterDrain` | closed | [README](README.md#http-router-protocol) |
| HTTP-2 | unknown | The proxy write queue to a slow client stays bounded | `BoundedBuffer` | `FreeUnitHTTP_fix.cfg` | `5e2df4d` | `nxt_http_proxy_send_body` | as HTTP-1; at most 4 chunks; Bound 2 | `FreeUnitHTTP_baseline.cfg` and `FreeUnitHTTP_only_drainguard.cfg` (Backpressure FALSE, the code before cb6c04a9) fail `BoundedBuffer` | closed | [README](README.md#http-router-protocol) |
| HTTP-3 | unknown | Every request is answered once, keep-alive and the upgrade terminate HTTP cleanly | `AnsweredOnce`, `Progress` | `FreeUnitHTTP_fix.cfg` | `5e2df4d` | `nxt_h1p_keepalive` | as HTTP-1; one upgrade | none | open | [README](README.md#http-router-protocol) |
| LF-1 | unknown | A worker that asked the router for a port or a segment gets the answer or exits | `AnswerOrExit` | `FreeUnitPortLost.cfg` | `65c54c875` | `nxt_router_reply_later`, `nxt_router_reply_retry`, `nxt_unit_quit_lost_fd` | one application; "spare" 0; "max" 1; 3 requests; at most 2 lost descriptors and 1 full queue; a QUIT arrives in the step that sends it; no restart, shutdown or start timeout; weak fairness of the start, the take, the finish, the exit, the send and the read | `FreeUnitPortLost_noretry.cfg` (Retry FALSE, before 4c4dc980) and `FreeUnitPortLost_noquit.cfg` (WorkerQuits FALSE) fail `AnswerOrExit` | closed | [README](README.md#a-lost-descriptor-and-a-full-queue) |
| LF-2 | unknown | A new worker that main did not hear does not stay | `StartEnds` | `FreeUnitPortLost.cfg` | `65c54c875` | `nxt_process_whoami_timeout` | one application; "spare" 0; "max" 1; 3 requests; at most 2 lost descriptors and 1 full queue; a QUIT arrives in the step that sends it; no restart, shutdown or start timeout; weak fairness of the start, the take, the finish, the exit, the send and the read | `FreeUnitPortLost_nowhoami.cfg` (WhoamiExit FALSE) fails `StartEnds` | closed | [README](README.md#a-lost-descriptor-and-a-full-queue) |
| LF-3 | unknown | A worker whose descriptor the router lost leaves service | `BrokenLeaves` | `FreeUnitPortLost.cfg` | `65c54c875` | `nxt_port_replace_sender`, `nxt_router_app_port_replace` | one application; "spare" 0; "max" 1; 3 requests; at most 2 lost descriptors and 1 full queue; a QUIT arrives in the step that sends it; no restart, shutdown or start timeout; weak fairness of the start, the take, the finish, the exit, the send and the read; the QUIT to each thread is not modeled | `FreeUnitPortLost_noreplace.cfg` (Replace FALSE) fails `BrokenLeaves` | closed | [README](README.md#a-lost-descriptor-and-a-full-queue) |
| LF-4 | unknown | A waiting request is taken although a replaced worker still runs, and "processes" stays in "max" | `Served`, `SlotsBounded` | `FreeUnitPortLost.cfg`, `FreeUnitPortLost_long.cfg`, `FreeUnitPortLost_max2.cfg` | `65c54c875` | `nxt_router_app_port_replace`, `nxt_router_app_quit_slot_free`, `nxt_router_app_port_close` | one application; "spare" 0; "max" 1; 3 requests; at most 2 lost descriptors and 1 full queue; a QUIT arrives in the step that sends it; no restart, shutdown or start timeout; weak fairness of the start, the take, the finish, the exit, the send and the read; _long has 2 endless requests; _max2 has "max" 2, 2 requests and no full queue | `FreeUnitPortLost_keepslot.cfg` (SlotBack FALSE) and `FreeUnitPortLost_noforce.cfg` (ForceStart FALSE) fail `Served` | closed | [README](README.md#a-lost-descriptor-and-a-full-queue) |
| LF-5 | unknown | With "spare" 0, successors that no waiting request needs start at most one an interval | `NoStartRow` | `FreeUnitPortLost.cfg`, `FreeUnitPortLost_max2.cfg` | `65c54c875` | `nxt_router_app_port_replace`, `NXT_ROUTER_REPLACE_INTERVAL` | one application; "spare" 0; "max" 1; 3 requests; at most 2 lost descriptors and 1 full queue; a QUIT arrives in the step that sends it; no restart, shutdown or start timeout; the interval ends at any step; "spare" above 0 is not covered | `FreeUnitPortLost_nolimit.cfg` (Interval FALSE, "max" 2) fails `NoStartRow` | closed | [README](README.md#a-lost-descriptor-and-a-full-queue) |
| MR-1 | unknown | At a restart the new prototype can always mount | `MountSucceeds` | `FreeUnitMountRace.cfg` | `65c54c875` | `nxt_isolation_lock_rootfs`, `nxt_isolation_prepare_rootfs`, `nxt_isolation_unmount_all` | one old and one new prototype; 2 destinations, none nested; each open, mount and detach is one atomic step; umount2(MNT_DETACH) takes the mounts on top, by the account of d5ad358b, not tested; the lock is always had (no 50 ms timeout); no mount failure of another cause | `FreeUnitMountRace_enoent.cfg` (no lock, before d5ad358b) and `FreeUnitMountRace_exitonly.cfg` fail `MountSucceeds` | closed | [README](README.md#mount-and-unmount-in-one-rootfs) |
| MR-2 | unknown | After both, one mount stays on each destination | `OneStays` | `FreeUnitMountRace.cfg` | `65c54c875` | `nxt_isolation_lock_rootfs`, `nxt_isolation_prepare_rootfs`, `nxt_isolation_unmount_all` | one old and one new prototype; 2 destinations, none nested; each open, mount and detach is one atomic step; umount2(MNT_DETACH) takes the mounts on top, by the account of d5ad358b, not tested; the lock is always had (no 50 ms timeout); no mount failure of another cause | `FreeUnitMountRace_both.cfg` (no lock, before d5ad358b) and `FreeUnitMountRace_startonly.cfg` fail `OneStays` | closed | [README](README.md#mount-and-unmount-in-one-rootfs) |
| LS-1 | unknown | No listener and no connection is on a closed socket | `NoClosedInUse` | `FreeUnitListen.cfg`, `FreeUnitListen_keep.cfg` | `65c54c875` | `nxt_router_listen_socket_create`, `nxt_router_listen_socket_release_stale`, `nxt_router_listen_socket_release` | 2 engines; 2 addresses; 4 PUTs; 1 connection; at most 1 failed apply and 1 failed listen event; bind fails when the server holds the address; the router main thread's steps are atomic; no engine count change, no quit, no Unix socket files | `FreeUnitListen_drop.cfg` (HoldOnFail FALSE, before 1acaf803) fails `NoClosedInUse` | closed | [README](README.md#listen-sockets-across-a-configuration-change) |
| LS-2 | unknown | The router does not forget a socket that it holds open | `NoLostListener` | `FreeUnitListen.cfg`, `FreeUnitListen_keep.cfg` | `65c54c875` | `nxt_router_socket_confs_detach`, `nxt_router_conf_apply`, `nxt_router_conf_error`, `nxt_router_conf_release` | 2 engines; 2 addresses; 4 PUTs; 1 connection; at most 1 failed apply and 1 failed listen event; bind fails when the server holds the address; the router main thread's steps are atomic; no engine count change, no quit, no Unix socket files; in the mutant the release empties the whole static list | `FreeUnitListen_attached.cfg` (Detach FALSE, before 084e5891) fails `NoLostListener` | closed | [README](README.md#listen-sockets-across-a-configuration-change) |
| LS-3 | unknown | A success is not answered while a removed socket with nothing in flight is open | `PortFreeAfterReply` | `FreeUnitListen.cfg`, `FreeUnitListen_keep.cfg` | `65c54c875` | `nxt_router_listen_socket_close`, `nxt_router_listen_socket_close_finish`, `nxt_router_conf_ready` | 2 engines; 2 addresses; 4 PUTs; 1 connection; at most 1 failed apply and 1 failed listen event; bind fails when the server holds the address; the router main thread's steps are atomic; no engine count change, no quit, no Unix socket files | `FreeUnitListen_ackfirst.cfg` (AckLast FALSE, before 94553347) fails `PortFreeAfterReply` | closed | [README](README.md#listen-sockets-across-a-configuration-change) |
| LS-4 | unknown | A kept address is accepted on during the change, and the router does not fail to bind an address that it holds and does not drain | `KeptServed`, `NoSelfBind` | `FreeUnitListen.cfg`, `FreeUnitListen_keep.cfg` | `65c54c875` | `nxt_router_listen_socket_find`, `nxt_router_listen_socket_update`, `nxt_main_listening_socket` | 2 engines; 2 addresses; 4 PUTs; 1 connection; at most 1 failed apply and 1 failed listen event; bind fails when the server holds the address; the router main thread's steps are atomic; no engine count change, no quit, no Unix socket files | none committed | open | [README](README.md#listen-sockets-across-a-configuration-change) |
| LR-1 | unknown | A process that was starting at SIGUSR1 handles each later socket message | `QuietDelivered` | `FreeUnitLogReopen.cfg`, `FreeUnitLogReopen_access.cfg` | `65c54c875` | `nxt_port_change_log_file`, `nxt_unit_ctx_port_recv`, `nxt_main_new_port_handler` | 2 application processes, or 1 with an access log; 1 to 3 signals; one router message with a descriptor per process; rename and signal are one step; FIFO channels; no failed send; no process with its own stderr file; no router restart | `FreeUnitLogReopen_old.cfg` (LeaveOut and SendAtReady FALSE, before 7f98d418) fails `QuietDelivered` | closed | [README](README.md#log-reopen) |
| LR-2 | unknown | Every ready process writes to the current log file | `NewFile` | `FreeUnitLogReopen.cfg`, `FreeUnitLogReopen_access.cfg` | `65c54c875` | `nxt_main_send_log_files`, `nxt_port_send_log_file`, `nxt_port_change_log_file_handler` | 2 application processes, or 1 with an access log; 1 to 3 signals; one router message with a descriptor per process; rename and signal are one step; FIFO channels; no failed send; no process with its own stderr file; no router restart | `FreeUnitLogReopen_nolate.cfg` (SendAtReady FALSE, before 7f98d418) fails `NewFile` | closed | [README](README.md#log-reopen) |
| LR-3 | unknown | The router access log writes to the current file at rest | `AccessNew` | `FreeUnitLogReopen_access.cfg` | `65c54c875` | `nxt_router_access_log_reopen_handler`, `nxt_router_access_log_reopen_ready`, `nxt_router_access_log_open`, `nxt_main_port_access_log_handler` | 2 application processes, or 1 with an access log; 1 to 3 signals; one router message with a descriptor per process; rename and signal are one step; FIFO channels; no failed send; no process with its own stderr file; no router restart | none | open | [README](README.md#log-reopen) |
| BD-1 | unknown | The body is read before a new request, and in the end | `BodyBeforeNext`, `BodyRead` | `FreeUnitBody.cfg`, `FreeUnitBody_live.cfg` | `65c54c875` | `nxt_unit_read_buf`, `nxt_unit_port_socket_ready`, `nxt_unit_app_queue_recv` | one request; one body message on the socket of the context port; one turn of nxt_unit_read_buf is one step; no websocket, no request limit, no nxt_unit_process_port_msg loop; BodyRead under weak fairness of each step | `FreeUnitBody_nocheck.cfg` and `FreeUnitBody_nocheck_live.cfg` (CheckSocket FALSE, before 473d54c1) fail `BodyBeforeNext` and `BodyRead` | closed | [README](README.md#request-body-before-the-next-request) |
| BD-2 | unknown | A body that comes at once is not dropped | `BodyNotDropped` | `FreeUnitBody.cfg`, `FreeUnitBody_threads.cfg` | `65c54c875` | `nxt_unit_process_req_headers`, `nxt_unit_request_hash_add`, `nxt_unit_send_req_headers_ack`, `nxt_unit_process_req_body` | one request; one body message on the socket of the context port; one turn of nxt_unit_read_buf is one step; no websocket, no request limit, no nxt_unit_process_port_msg loop | `FreeUnitBody_ackfirst.cfg` (HashFirst FALSE, before 5ced41e7) fails `BodyNotDropped` | closed | [README](README.md#request-body-before-the-next-request) |
| BD-3 | unknown | A request is ended once, also when a body part cannot be allocated | `DoneOnce` | `FreeUnitBody.cfg`, `FreeUnitBody_datahandler.cfg` | `65c54c875` | `nxt_unit_process_req_body`, `nxt_unit_request_done`, `nxt_unit_mmap_buf_get` | one request; one body message on the socket of the context port; one turn of nxt_unit_read_buf is one step; no websocket, no request limit, no nxt_unit_process_port_msg loop; at most 1 failed allocation | `FreeUnitBody_twice.cfg` (SafeFail FALSE, before 5c354b01) fails `DoneOnce` | closed | [README](README.md#request-body-before-the-next-request) |
| WS-1 | unknown | No data frame of the application follows a CLOSE | `NoDataAfterClose` | `FreeUnitWsClose.cfg` | `65c54c875` | `nxt_router_response_ready_handler`, `nxt_http_websocket_app_frame` | cites master 65c54c875, not the pin; one connection; at most 3 application messages and 2 client frames; the port queue becomes full once; no frame reader checks, read timeout or keepalive PING; port messages are not lost; no fairness | `FreeUnitWsClose_nodrop.cfg` (DropAfterClose FALSE) fails `NoDataAfterClose` | closed | [README](README.md#websocket-close-and-refusal) |
| WS-2 | unknown | The router's 1011 CLOSE does not follow the application's CLOSE | `OneClose` | `FreeUnitWsClose.cfg` | `65c54c875` | `nxt_http_websocket_close`, `nxt_http_websocket_app_frame` | as WS-1 | `FreeUnitWsClose_untracked.cfg` (TrackAppClose FALSE) fails `OneClose` | closed | [README](README.md#websocket-close-and-refusal) |
| WS-3 | unknown | No CLOSE of code 1011 and no PONG goes inside a frame of the application | `NothingInsideFrame` | `FreeUnitWsClose.cfg` | `65c54c875` | `nxt_http_websocket_close`, `nxt_h1p_conn_ws_pong`, `nxt_h1p_websocket_pong_next` | as WS-1; a frame of the application has two messages at most | `FreeUnitWsClose_inframe.cfg` (GuardRest FALSE) fails `NothingInsideFrame` | closed | [README](README.md#websocket-close-and-refusal) |
| WS-4 | unknown | A frame that gets no shared memory is answered with a CLOSE, if no CLOSE or part of a frame went before | `ShmFailureAnswered` | `FreeUnitWsClose.cfg` | `65c54c875` | `nxt_http_websocket_client`, `nxt_http_websocket_close` | as WS-1 | `FreeUnitWsClose_noclose.cfg` (CloseOnNoShm FALSE) fails `ShmFailureAnswered` | closed | [README](README.md#websocket-close-and-refusal) |
| WS-5 | unknown | A connection whose request is closed reads nothing | `NoReadAfterClose` | `FreeUnitWsClose.cfg` | `65c54c875` | `nxt_h1p_shutdown`, `nxt_h1p_conn_ws_shutdown` | as WS-1 | `FreeUnitWsClose_lateread.cfg` (BlockRead FALSE) fails `NoReadAfterClose` | closed | [README](README.md#websocket-close-and-refusal) |
| WS-6 | unknown | The application is told of the end, or the router still tries | `AppTold` | `FreeUnitWsClose.cfg` | `65c54c875` | `nxt_http_websocket_last`, `nxt_http_websocket_last_retry` | as WS-1; the port of the application stays | `FreeUnitWsClose_nolast.cfg` (RetryLast FALSE) fails `AppTold` | closed | [README](README.md#websocket-close-and-refusal) |
| SM-1 | unknown | A process that waits for shared memory can still be woken | `NoLostWakeup` | `FreeUnitShm.cfg` | `65c54c875` | `nxt_unit_mmap_get`, `nxt_unit_wait_shm_ack`, `nxt_router_oosm_handler`, `nxt_port_mmap_buf_completion` | cites master 65c54c875, not the pin; 2 segments of 2 chunks; 5 buffers of one chunk; one thread; application to router only; port messages are not lost and those of the process arrive in order; the process can die; no fairness | `FreeUnitShm_norecheck.cfg` (Recheck FALSE) fails `NoLostWakeup`; `FreeUnitShm_lateflag.cfg` (FlagFirst FALSE) fails `NoLostWakeup` | closed | [README](README.md#shared-memory-segments) |
| SM-2 | unknown | The router uses no segment that it has unmapped, also after the process dies | `NoUseAfterUnmap` | `FreeUnitShm.cfg` | `65c54c875` | `nxt_port_get_port_incoming_mmap`, `nxt_port_mmap_handler_use`, `nxt_port_mmaps_destroy` | as SM-1 | `FreeUnitShm_noref.cfg` (LookupRef FALSE) fails `NoUseAfterUnmap` | closed | [README](README.md#shared-memory-segments) |
| SM-3 | unknown | A chunk has one owner, and the segments of a dead process are unmapped after the last buffer | `OneOwner`, `NoSegmentLeft` | `FreeUnitShm.cfg` | `65c54c875` | `nxt_unit_new_mmap`, `nxt_port_mmaps_destroy` | as SM-1 | none | open | [README](README.md#shared-memory-segments) |
| TC-1 | unknown | A reconfiguration finds each bundle that it names | `NoMissingFile` | `FreeUnitCert.cfg` | `65c54c875` | `nxt_controller_check_postpone_request`, `nxt_controller_process_cert`, `nxt_router_tls_rpc_handler` | cites master 65c54c875, not the pin; 2 bundles; 2 versions; 4 requests; 2 failed applies or conf.json stores; 1 connection; no restart of the controller or router; no failed bundle store; no fairness | `FreeUnitCert_nopostpone.cfg` (Postpone FALSE) fails `NoMissingFile` | closed | [README](README.md#tls-certificates-under-reconfiguration) |
| TC-2 | unknown | No delete removes a bundle that conf.json names | `StoredLoadable` | `FreeUnitCert.cfg` | `65c54c875` | `nxt_controller_cert_in_use`, `nxt_controller_conf_release` | as TC-1 | `FreeUnitCert_nostored.cfg` (StoredCheck FALSE) fails `StoredLoadable` | closed | [README](README.md#tls-certificates-under-reconfiguration) |
| TC-3 | unknown | After a 200 the configuration of the router has the uploaded bundle | `ServesAcked` | `FreeUnitCert.cfg` | `65c54c875` | `nxt_cert_info_equal`, `nxt_cert_info_applied`, `nxt_controller_cert_apply` | as TC-1 | `FreeUnitCert_unchanged.cfg` (Unapplied FALSE) fails `ServesAcked` | closed | [README](README.md#tls-certificates-under-reconfiguration) |
| TC-4 | unknown | A handshake uses no freed TLS context | `NoUseAfterFree` | `FreeUnitCert.cfg` | `65c54c875` | `nxt_router_conf_release`, `nxt_openssl_server_free`, `nxt_openssl_servername` | as TC-1 | `FreeUnitCert_noref.cfg` (ConnRef FALSE) fails `NoUseAfterFree` | closed | [README](README.md#tls-certificates-under-reconfiguration) |
| TC-5 | unknown | An old configuration lives only for its connections | `OldFreed` | `FreeUnitCert.cfg` | `65c54c875` | `nxt_router_conf_release` | as TC-1 | none | open | [README](README.md#tls-certificates-under-reconfiguration) |
| CK-1 | unknown | The idle timer stops no process before its timeout, also over a clock wrap | `NotEarly` | `FreeUnitIdleClock.cfg` | `65c54c875` | `nxt_router_adjust_idle_timer`, `nxt_msec_diff` | cites master 65c54c875, not the pin; clock modulo 16; timeout 5; timer at most 2 late; one process; no quit expiry, spare processes or waiting requests; 1 ms early is allowed for a start at time 0 | `FreeUnitIdleClock_unsigned.cfg` (SignedDiff FALSE) fails `NotEarly` | closed | [README](README.md#idle-timeout-and-the-clock-wrap) |
| CK-2 | unknown | The time 0 in idle_start marks a spare port only | `ZeroIsSpare` | `FreeUnitIdleClock.cfg` | `65c54c875` | `nxt_router_app_port_idle`, `nxt_router_app_spare_rebalance` | as CK-1 | `FreeUnitIdleClock_zero.cfg` (ZeroMoved FALSE) fails `ZeroIsSpare` | closed | [README](README.md#idle-timeout-and-the-clock-wrap) |
| CK-3 | unknown | An idle process has a timer that ends at its deadline | `ArmedRight` | `FreeUnitIdleClock.cfg` | `65c54c875` | `nxt_router_adjust_idle_timer` | as CK-1 | none | open | [README](README.md#idle-timeout-and-the-clock-wrap) |
| RR-1 | unknown | A static message is in use only for a queued answer | `SlotsBalance` | `FreeUnitRpcReserve.cfg` | `360a7580` | `nxt_port_release_send_msg`, `nxt_port_release_reserved_msgs` | freeunit#1240; a pool of 2 for 16; 2 ports, 3 answers; atomic steps; no work-queue handlers or fork | `FreeUnitRpcReserve_lost.cfg` (ReturnOnClose FALSE) fails `SlotsBalance` | closed | [README](README.md#rpc-reply-reserve) |
| RR-2 | unknown | A closed port keeps no static message | `NoStaticOnClosed` | `FreeUnitRpcReserve.cfg` | `360a7580` | `nxt_port_msg_chk_insert`, `nxt_port_close` | as RR-1; only the path through `nxt_port_msg_chk_insert` | `FreeUnitRpcReserve_closed.cfg` (RefuseClosed FALSE) fails `NoStaticOnClosed` | closed | [README](README.md#rpc-reply-reserve) |
| RR-3 | unknown | An RPC answer is lost only when all static messages are in use | `NoNeedlessLoss` | `FreeUnitRpcReserve.cfg` | `360a7580` | `nxt_port_msg_reserve`, `nxt_main_port_socket_handler` | as RR-1; the bare error stands for the answer it replaces | `FreeUnitRpcReserve_noreserve.cfg` (Reserve FALSE) and `FreeUnitRpcReserve_noerror.cfg` (ErrorInstead FALSE) fail `NoNeedlessLoss` | closed | [README](README.md#rpc-reply-reserve) |
| RR-4 | unknown | Every answer ends: sent, not needed or lost | `Settled` | `FreeUnitRpcReserve.cfg` | `360a7580` | `nxt_port_msg_alloc` | as RR-1 with weak fairness of Next; a loss counts as an end | none | open | [README](README.md#rpc-reply-reserve) |
| SL-1 | unknown | Every start ends, and a request that waits for it is answered, when a message of the start is lost | `StartEnds`, `RequestAnswered` | `FreeUnitStartLoss_pr1232.cfg` | `65c54c87` | `nxt_port_truncated_msg_error`, `nxt_port_process_ready_handler`, `nxt_port_refuse_new_port`, `nxt_port_new_port_refused_handler` | one start, one worker; the losses are those of the switches, read by hand from C; faults bounded; weak fairness per step; a worker that loads for ever is left out; START, WHOAMI and NEWPORT losses are configured | `FreeUnitStartLoss_before1232.cfg` (NEWPORT not in Handled) fails `StartEnds` | closed | [README](README.md#every-start-ends-whatever-is-lost) |
| SL-2 | unknown | A refused port leaves no worker that the router cannot reach | `NoUnreachableWorker` | `FreeUnitStartLoss_pr1232.cfg` | `65c54c87` | `nxt_port_truncated_msg_error`, `nxt_port_process_ready_handler`, `nxt_port_refuse_new_port`, `nxt_port_new_port_refused_handler` | as SL-1 | `FreeUnitStartLoss_nokill.cfg` (RefuseKills FALSE) fails `NoUnreachableWorker` | closed | [README](README.md#every-start-ends-whatever-is-lost) |
| QD-1 | unknown | "processes": {"max"} bounds the processes that live, also those that got a QUIT | `MaxBound` | `FreeUnitQuitDeadline.cfg`, `FreeUnitQuitDeadline_max2.cfg` | `ec9080a1` | `nxt_router_app_can_start`, `nxt_router_app_port_close` | freeunit#1255 at d2317e9b, a draft, is the passing side; 2 requests; max 1 or 2; at most 2 hangs, 1 restart and 1 replaced process; no clock; no request deadline | `FreeUnitQuitDeadline_softmax.cfg` (HardMax FALSE, as in 1.37.4) fails `MaxBound` | closed | [README](README.md#a-process-that-does-not-exit-after-a-quit) |
| QD-2 | unknown | A request that waits is taken, also when a process that got a QUIT hangs | `Served` | `FreeUnitQuitDeadline.cfg`, `FreeUnitQuitDeadline_max2.cfg` | `ec9080a1` | `nxt_proto_quit_children`, `nxt_router_adjust_idle_timer`, `nxt_router_app_restart_handler` | as QD-1; weak fairness of all steps but a new request, a hang, a restart and a replaced process; a process does not hang in a request before it got a QUIT (`FreeUnitQuitDeadline_gap_request.cfg` shows that gap) | `FreeUnitQuitDeadline_nokill.cfg` (Deadline FALSE), `FreeUnitQuitDeadline_notell.cfg` (TellProto FALSE) and `FreeUnitQuitDeadline_routertime.cfg` (ProtoTime FALSE) fail `Served` | closed | [README](README.md#a-process-that-does-not-exit-after-a-quit) |
| QD-3 | unknown | No request gets 503 because a process that got a QUIT holds the last slot | `NotRefused` | `FreeUnitQuitDeadline.cfg`, `FreeUnitQuitDeadline_max2.cfg` | `ec9080a1` | `nxt_router_app_start_reserve` | as QD-1 | `FreeUnitQuitDeadline_early503.cfg` (WaitForExit FALSE) fails `NotRefused` | closed | [README](README.md#a-process-that-does-not-exit-after-a-quit) |
| QD-4 | unknown | A deadline runs only for a process that got a QUIT, and such a process ends | `DueAfterQuit`, `Ends` | `FreeUnitQuitDeadline.cfg`, `FreeUnitQuitDeadline_max2.cfg` | `ec9080a1` | `nxt_proto_quit_children` | as QD-2 | none | open | [README](README.md#a-process-that-does-not-exit-after-a-quit) |

## TLC results of 2026-12-22

TLC 2026.12.16 (`tla2tools.jar` of release v1.8.0), `-workers 1`. The
results of the FreeUnitIdleStop configurations, with the state counts, are
in the table of the [README](README.md#idle-timer-process-start-and-the-processes-that-do-not-exit).

The results of the FreeUnitRestart configurations are in the table of the
[README](README.md#restart-of-an-application-with-waiting-requests).

The results of the FreeUnitReqPool configurations are in the table of the
[README](README.md#request-memory-when-the-last-process-dies).
Those of FreeUnitRequestLife are in
[its table](README.md#life-of-a-request-in-the-router).

The new FreeUnitPortMark configurations:

| Configuration | Result |
| --- | --- |
| `FreeUnitPortMark_unmarked_ordered.cfg` | violates `NoHonestLoss` (trace of 11 states) |
| `FreeUnitPortMark_unmarked_takeover.cfg` | no error (6,110 states) |
| `FreeUnitPortMark_unmarked_order.cfg` | violates `PerSenderOrder` (gap) |
| `FreeUnitPortMark_toomany_takeover.cfg` | no error (73 states) |
| `FreeUnitPortMark_suspfail_takeover.cfg` | no error (36 states) |

The PortMark configurations of 2026-12-20 ran again. They gave the same
results, and the same state counts where the table below gives one.

## TLC results of 2026-12-20

TLC 2026.12.16 (`tla2tools.jar` of release v1.8.0), `-workers 2`, the
PortMark configurations at model commit `c0965bbf9f` (freeunit#1122,
model PR 20). Every run completed with 0 states left, except the three
that stop at their first violation.

| Configuration | Result |
| --- | --- |
| `FreeUnitPortMark_suspfail_base.cfg` | deadlock (32 states) |
| `FreeUnitPortMark_toomany_base.cfg` | deadlock (74 states) |
| `FreeUnitPortMark_toomany_neg.cfg` | violates `MarkOrder` (72 states) |
| `FreeUnitPortMark_suspfail_neg.cfg` | no error (36 states) |
| `FreeUnitPortMark_suspfail_ordered.cfg` | no error (36 states) |
| `FreeUnitPortMark_toomany_ordered.cfg` | no error (75 states) |
| `FreeUnitPortMark.cfg` | no error (12,810 states) |
| `FreeUnitPortMark_live.cfg` | no error (4,350 states) |
| `FreeUnitPortMark_master.cfg` | violates `StrictNoOrphanMark` |
| `FreeUnitPortMark_harderr.cfg` | violates `StrictNoOrphanMark` (expected for a dead peer) |
| `FreeUnitPortMark_order.cfg` | violates `PerSenderOrder` (gap) |

The suspfail case does not tell `"neg"` from `"ordered"`; only the toomany
case does, so PM-5 closes on `FreeUnitPortMark_toomany_neg.cfg` alone.

## TLC results of 2026-12-19

TLC 2.19 (`5a47802`), `-workers 2`, the configurations of that time.
Each mutant and gap configuration ran, and each reported the violation in
the table. The baseline configurations of IPC, NNCQ, ConnWrite, SlotState,
RemovePid, AppRef, PortMark and Idle completed with no error.

| Configuration | Result |
| --- | --- |
| `FreeUnitAppRef_master.cfg` | violates `FreeOnce` |
| `FreeUnitAppRef_close_only.cfg` | violates `FreeOnce` |
| `FreeUnitAppRef_ready_only.cfg` | violates `FreeOnce` |
| `FreeUnitAppRef_master_uaf.cfg` | violates `NoUseAfterFree` |
| `FreeUnitConnWrite_master.cfg` | violates `NoWrap` |
| `FreeUnitIdle_master.cfg` | violates `PortBusyWhileRunning` |
| `FreeUnitIdle_gap.cfg` | violates `PortBusyWhileRunning` (gap) |
| `FreeUnitPortMark_master.cfg` | violates `StrictNoOrphanMark` |
| `FreeUnitPortMark_harderr.cfg` | violates `StrictNoOrphanMark` (expected for a dead peer) |
| `FreeUnitPortMark_order.cfg` | violates `PerSenderOrder` (gap) |
| `FreeUnitRemovePid_master.cfg` | violates `ResponseKept` |
| `FreeUnitRemovePid_gap_conf.cfg` | violates `ResponseKept` (gap) |
| `FreeUnitRemovePid_gap_dead.cfg` | violates the temporal property `RemovalRuns` (gap) |
| `FreeUnitSlotState_design.cfg` | violates `NoDoubleFree` |
| `FreeUnitSlotState_design_cancel.cfg` | violates `NoDoubleFree` |
| `FreeUnitSlotState_fix_kill_leak.cfg` | violates `NoLeak` (gap) |

The RoundTrip configurations (`_cancel`, `_order`, `_notimer`, `_depth`,
`_live`) are scenarios of master, not mutants: every switch is TRUE in
each of them. `_live`, `_depth`, `_order` and `_cancel` completed with no error in
this run; `FreeUnitRoundTrip.cfg` and `_notimer` were not run.

Candidate mutants, not committed. A local copy of
`FreeUnitRoundTrip_live.cfg` with one switch set to FALSE gave:

| Switch FALSE | Result in the scope of `_live` (1 worker, 2 requests) |
| --- | --- |
| `ReaderRecheck` | violates `NoPortStall` |
| `MarkerFirst` | violates `MarkersBalanced` |
| `ClaimBeforeFree` | no error: the scope cannot show it |
| `DrainBeforeSocket` | no error: the scope cannot show it |
| `RearmOnClose` | no error: the scope cannot show it |

These runs do not close RT-2 or RT-3. A row closes when a mutant
configuration is in `formal/tla` and fails there.

## TLC results of 2026-12-23

TLC 2026.12.16 (`tla2tools.jar` of release v1.8.0), `-workers 1`, the
configurations of IPC, NNCQ, ConnWrite, RemovePid, SlotState and RoundTrip
at model commit `c77eb4ad51`. That commit moves the pin of these modules to
FreeUnit `f4c3d9de9` and changes only comments. Each run gave the result
and the state count that it had before.

| Configuration | Result |
| --- | --- |
| `FreeUnitIPC.cfg` | no error (1,469 states) |
| `FreeUnitNNCQ.cfg` | no error (80 states) |
| `FreeUnitNNCQ_port.cfg` | no error (160 states) |
| `FreeUnitConnWrite.cfg` | no error (45 states) |
| `FreeUnitConnWrite_master.cfg` | violates `NoWrap` |
| `FreeUnitRemovePid.cfg` | no error (221 states) |
| `FreeUnitRemovePid_quit.cfg` | no error (421 states) |
| `FreeUnitRemovePid_master.cfg` | violates `ResponseKept` |
| `FreeUnitRemovePid_gap_conf.cfg` | violates `ResponseKept` (gap) |
| `FreeUnitRemovePid_gap_dead.cfg` | violates the temporal property `RemovalRuns` (gap) |
| `FreeUnitSlotState.cfg` | no error (2,042 states) |
| `FreeUnitSlotState_design.cfg` | violates `NoDoubleFree` |
| `FreeUnitSlotState_design_cancel.cfg` | violates `NoDoubleFree` |
| `FreeUnitSlotState_fix_kill.cfg` | no error (11,096 states) |
| `FreeUnitSlotState_fix_kill_leak.cfg` | violates `NoLeak` (gap) |
| `FreeUnitRoundTrip_live.cfg` | no error (115,550 states) |
| `FreeUnitRoundTrip_depth.cfg` | no error (1,049,968 states) |
| `FreeUnitRoundTrip_order.cfg` | no error (5,339,251 states) |
| `FreeUnitRoundTrip_cancel.cfg` | no error (4,830,146 states) |

`FreeUnitRoundTrip.cfg` and `FreeUnitRoundTrip_notimer.cfg` were not run.
The AppRef, PortMark and Idle modules still cite `944a356d5` at this commit,
and their configurations were not run again.

The AppRef, PortMark and Idle modules still cited `944a356d5` at that
commit, and their configurations were not run then.

## TLC results of 2026-12-23, AppRef

TLC 2026.12.16, `-workers 1`, the AppRef configurations at model commit
`05acae1684`. FreeUnitAppRef now describes master after freeunit#1052
(6b65e2158).

| Configuration | Result |
| --- | --- |
| `FreeUnitAppRef.cfg` | no error (21,781 states) |
| `FreeUnitAppRef_inline.cfg` | no error (21,781 states) |
| `FreeUnitAppRef_before.cfg` | violates `FreeOnce` |
| `FreeUnitAppRef_close_only.cfg` | violates `FreeOnce` |
| `FreeUnitAppRef_ready_only.cfg` | violates `FreeOnce` |
| `FreeUnitAppRef_before_uaf.cfg` | violates `NoUseAfterFree` |

`FreeUnitAppRef_before.cfg` and `FreeUnitAppRef_before_uaf.cfg` are the
`FreeUnitAppRef_master.cfg` and `FreeUnitAppRef_master_uaf.cfg` of the
results of 2026-12-19. They describe the code before 6b65e2158.

## TLC results of 2026-12-23, Idle

TLC 2026.12.16, `-workers 1`, the Idle configurations at model commit
`4157d90c4c`. FreeUnitIdle now has the graceful stop of an idle process
(6c4bd867, 91d50b8e): StopKeeps and IdleTestsQuit.

| Configuration | Result |
| --- | --- |
| `FreeUnitIdle.cfg` | no error (628,452 states) |
| `FreeUnitIdle_live.cfg` | no error (161,349 states) |
| `FreeUnitIdle_master.cfg` | violates `PortBusyWhileRunning` |
| `FreeUnitIdle_gap.cfg` | violates `PortBusyWhileRunning` (gap) |
| `FreeUnitIdle_stop_before.cfg` | violates `AckFindsPort` |
| `FreeUnitIdle_noquittest.cfg` | violates `ReapedStaysOut` |

`FreeUnitIdle_master.cfg` is still master: freeunit#1013 is open.

## TLC results of 2026-12-23, PortLife

TLC 2026.12.16, `-workers 1`, the PortLife configurations at model commit
`28ab684613`. FreeUnitPortLife is new. It has the port lifetime fixes of
freeunit#1145 (7115a2a6) and freeunit#1169 (4142fd5e).

| Configuration | Result |
| --- | --- |
| `FreeUnitPortLife.cfg` | no error (72 states) |
| `FreeUnitPortLife_stale.cfg` | violates `NoStaleEntry` |
| `FreeUnitPortLife_holder.cfg` | violates `HolderKeeps` |
| `FreeUnitPortLife_unmapped.cfg` | violates `WriteOnLive` |

## TLC results of 2026-12-23, UnitRecv

TLC 2026.12.16, `-workers 1`, the UnitRecv configurations at model commit
`1fe589a723`. FreeUnitUnitRecv is new. It has the reader of a libunit
context port and a QUIT that comes with no READ_SOCKET mark.

| Configuration | Result |
| --- | --- |
| `FreeUnitUnitRecv.cfg` | no error (990 states) |
| `FreeUnitUnitRecv_master_noquit.cfg` | no error (76 states) |
| `FreeUnitUnitRecv_master.cfg` | violates `NoneHeld` |

`FreeUnitUnitRecv.cfg` is a candidate change, not master and not a pull
request.

## TLC results of 2026-12-23, Stop

TLC 2026.12.16, `-workers 1`, the Stop configurations at model commit
`daf4df4bb2`. FreeUnitStop is new. It has the stop of the server by signals on
master, with freeunit#1172 and with freeunit#1173. Both are open.

| Configuration | Result |
| --- | --- |
| `FreeUnitStop.cfg` | no error (15 states) |
| `FreeUnitStop_graceful.cfg` | violates `GracefulKeeps` |
| `FreeUnitStop_second.cfg` | violates `MainLast` |
| `FreeUnitStop_hung.cfg` | violates `Stops` (gap) |
| `FreeUnitStop_second_hung.cfg` | no error (5 states) |
| `FreeUnitStop_ignore.cfg` | no error (32 states) |
| `FreeUnitStop_ignore_hung.cfg` | violates `Stops` (gap) |
| `FreeUnitStop_drain.cfg` | no error (54 states) |
| `FreeUnitStop_drain_hung.cfg` | no error (6 states) |
| `FreeUnitStop_both.cfg` | violates `RouterStops` |
| `FreeUnitStop_both_cutfirst.cfg` | no error (6 states) |
| `FreeUnitStop_both_hung.cfg` | violates `Stops` (gap) |

The model is small. It is a table of what each signal does, with a check.

## TLC results of 2026-12-23, RemovePid with an engine that drains

TLC 2026.12.16, `-workers 1`, the RemovePid configurations at model commit
`ffb4e5bc91`. FreeUnitRemovePid now has a worker that can exit with unfinished
requests, and the engines that a configuration took out of the list.

| Configuration | Result |
| --- | --- |
| `FreeUnitRemovePid_drain_master.cfg` | violates `NoStuckAcked` |
| `FreeUnitRemovePid_drain.cfg` | no error (15,751 states) |
| `FreeUnitRemovePid_drain_fixed.cfg` | no error (2,655 states) |
| `FreeUnitRemovePid_drain_pr.cfg` | violates `NoStuckAcked` |
| `FreeUnitRemovePid_drain_pr_post.cfg` | no error (6,147 states) |
| `FreeUnitRemovePid_drain_pr_walk.cfg` | no error (1,223 states) |

The five configurations that were there have the three new switches FALSE.
Their results and state counts are the same as before: 221 and 421 states
with no error, and the same three violations.

`FreeUnitRemovePid_drain_pr_walk.cfg` is `FreeUnitRemovePid_gap_conf.cfg`
with PostToDraining and WalkDraining TRUE. `ResponseKept` holds there, so
the two switches close that gap in the model. Both are candidates, in no
pull request.

## TLC results of 2026-12-25, PortLost and MountRace

TLC 2026.12.24 (`cc8aa01`), `-workers 1`. The results per configuration are
in `expected.txt`; the state counts are in [README.md](README.md). The C code
was read at `65c54c875`, not run.
