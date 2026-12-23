# Model manifest

Model commit: `c6fa7e46af`
C sha: `f4c3d9de9`
Date: 2026-12-23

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
| PM-1 | unknown | A READ_SOCKET mark in the ring always has its datagram | `StrictNoOrphanMark` | `FreeUnitPortMark_live.cfg` | `f4c3d9de9` | `nxt_port_socket_send`, `nxt_port_msg_chk_insert`, `nxt_port_msg_insert_tail`, `nxt_port_queue_read_handler` | pull request freeunit#1042 at 1e4b7712b is the passing side (open; its head is now d4eec8af0, with the same change of src/nxt_port_socket.c but for a comment); ring of 2; socket of 2; NXT_PORT_MAX_FD_MSGS scaled to 1; at most 1 allocation failure; no dead peer; callers do not retry; no READ_QUEUE wake-ups; one critical section per step; ReaderFix `"handle"` (master) and MaxSuspFail 0; no datagram comes ahead of its mark, so the reader fix does not matter here | `FreeUnitPortMark_master.cfg` (PrepareFirst FALSE, master) fails `StrictNoOrphanMark` | closed | [FreeUnitPortMark.tla](tla/FreeUnitPortMark.tla) header |
| PM-2 | unknown | With a dead peer, a mark with no datagram is left only after a send failed outright and the error handler ran | `NoOrphanMark` | `FreeUnitPortMark.cfg` | `f4c3d9de9` | `nxt_port_socket_send`, `nxt_port_error_handler` | as PM-1; the peer can die; a dead peer makes every later send fail and stops the reader | none; `FreeUnitPortMark_harderr.cfg` fails only the stronger `StrictNoOrphanMark` on the pull request (it shows why the weak form is needed) | open | [FreeUnitPortMark.tla](tla/FreeUnitPortMark.tla) header |
| PM-3 | unknown | The messages of one sender reach the reader in send order | `PerSenderOrder` | `FreeUnitPortMark_order.cfg` | `f4c3d9de9` | `nxt_port_socket_send`, `nxt_unit_ctx_port_recv` | as PM-1; ring of 3; 2 sender threads | none; `FreeUnitPortMark_order.cfg` fails `PerSenderOrder` on master and on the pull request alike: a known gap, not a mutant | open | [FreeUnitPortMark.tla](tla/FreeUnitPortMark.tla) header |
| PM-4 | unknown | fd_messages counts the queued descriptor messages and stays under the bound; no reservation is left; no duplicate delivery; every accepted message is delivered | `FdCount`, `FdBound`, `NoReservationLeft`, `OneSuspended`, `NoDupDelivery`, `Delivery` | `FreeUnitPortMark.cfg`, `FreeUnitPortMark_live.cfg` | `f4c3d9de9` | `nxt_port_socket_send`, `nxt_port_msg_chk_insert` | as PM-1; Delivery under weak fairness of every sender, the write handler, the poller, the error handler and the reader | none | open | [FreeUnitPortMark.tla](tla/FreeUnitPortMark.tla) header |
| PM-5 | unknown | A datagram that the reader holds back is delivered at the place of its mark, also when a peer sends datagrams ahead of their marks | `MarkOrder` | `FreeUnitPortMark_toomany.cfg`, `FreeUnitPortMark_suspfail.cfg`, `FreeUnitPortMark_toomany_ordered.cfg`, `FreeUnitPortMark_suspfail_ordered.cfg` | `f4c3d9de9` | `nxt_port_queue_read_handler`, `nxt_unit_ctx_port_recv` | master is the passing side (ReaderFix `"handle"`, commit f759688f of freeunit#1141); ReaderFix `"ordered"` (b9a6ea0c of freeunit#1122) passes too; every datagram that is sent ahead has its mark later; ring of 3; socket of 2; NXT_PORT_MAX_FD_MSGS scaled to 1; no allocation failure on the sender; no dead peer; one datagram is sent ahead of its mark (plan kinds R and M); at most 1 failed suspend in suspfail; one critical section per step | `FreeUnitPortMark_toomany_neg.cfg` (ReaderFix `"neg"`, 76ae5872) fails `MarkOrder` | closed | [FreeUnitPortMark.tla](tla/FreeUnitPortMark.tla) header |
| PM-6 | unknown | The reader does not wait on the socket for ever after it dropped or could not suspend a datagram that came ahead of its mark | deadlock | `FreeUnitPortMark_toomany.cfg`, `FreeUnitPortMark_suspfail.cfg`, `FreeUnitPortMark_toomany_ordered.cfg`, `FreeUnitPortMark_suspfail_ordered.cfg`, `FreeUnitPortMark_suspfail_neg.cfg` | `f4c3d9de9` | `nxt_port_queue_read_handler`, `nxt_unit_ctx_port_recv` | as PM-5 | `FreeUnitPortMark_toomany_base.cfg` and `FreeUnitPortMark_suspfail_base.cfg` (ReaderFix `"base"`, ba6ded07, a state of the review that is not on master) deadlock | closed | [FreeUnitPortMark.tla](tla/FreeUnitPortMark.tla) header |
| PM-7 | unknown | The reader drops no second datagram that comes ahead of its mark | `NoneLost` | `FreeUnitPortMark_toomany.cfg` | `f4c3d9de9` | `nxt_port_queue_read_handler`, `nxt_port_drop_ahead` | as PM-5, with no failed suspend; the router reader only: nxt_unit_ctx_port_recv() still answers NXT_UNIT_ERROR | `FreeUnitPortMark_toomany_lost.cfg` (ReaderFix `"ordered"`, the code before f759688f) fails `NoneLost` | closed | [FreeUnitPortMark.tla](tla/FreeUnitPortMark.tla) header |
| SS-1 | unknown | The router and a worker never both free one slot | `NoDoubleFree` | `FreeUnitSlotState.cfg` | `f4c3d9de9` | none | binds to the design text of freeunit#896 (docs/design/ipc-request-handoff.md at c8d6a3e63, 4.2 and 4.3), not to C: C has no slot states at the pin; 2 slots; 3 requests; 2 workers; the deadline can expire at any step; the scan of the queue is atomic and exact; rings are FIFOs with no wrap; the acknowledgement ends the request | `FreeUnitSlotState_design.cfg` and `FreeUnitSlotState_design_cancel.cfg` (RouterFreesUnfound TRUE, the design text) fail `NoDoubleFree` | closed | [README](README.md#request-slot-states-of-the-138-design) |
| SS-2 | unknown | No slot leaks out of free_items | `NoLeak` | `FreeUnitSlotState.cfg` | `f4c3d9de9` | none | as SS-1; no worker dies | none; `FreeUnitSlotState_fix_kill_leak.cfg` (Kill TRUE) fails `NoLeak` on the fix itself: the open question of the design, not a mutant | open | [README](README.md#request-slot-states-of-the-138-design) |
| SS-3 | unknown | A free slot holds no request, and a slot holds one request | `FreeIsFree`, `OneRequestPerSlot` | `FreeUnitSlotState.cfg`, `FreeUnitSlotState_fix_kill.cfg` | `f4c3d9de9` | none | as SS-1; fix_kill lets workers die and turns the deadlock check off | none committed; the comment of `FreeUnitSlotState_design.cfg` says `FreeIsFree` fails one step earlier, but no configuration checks it | open | [README](README.md#request-slot-states-of-the-138-design) |
| AR-1 | unknown | The application is freed once, and the posted free never finds app_joint->app NULL | `FreeOnce` | `FreeUnitAppRef.cfg` | `f4c3d9de9` | `nxt_router_app_use`, `nxt_router_app_port_close`, `nxt_router_app_port_ready`, `nxt_router_free_app`, `nxt_router_start_app_process`, `nxt_router_app_use_unless_zero`, `nxt_router_app_release_posted` | master is the passing side: freeunit#1052 is merged as 6b65e2158; the two handlers release with nxt_router_app_release_posted() (PostedRelease TRUE), and `FreeUnitAppRef_inline.cfg` (the free at once, as at head 2cd91dc79) passes too; one application, one request, one exiting worker; at most 2 starts; the main engine is one thread and its posted work is a FIFO; socket events come between posted works in any order; the start handler is two steps; the free is one step; the mutex of the application is not modeled | `FreeUnitAppRef_before.cfg` (the code before 6b65e2158), `FreeUnitAppRef_close_only.cfg`, `FreeUnitAppRef_ready_only.cfg` (CloseGate or ReadyGate FALSE) fail `FreeOnce` | closed | [FreeUnitAppRef.tla](tla/FreeUnitAppRef.tla) header |
| AR-2 | unknown | No step uses the application after its free | `NoUseAfterFree` | `FreeUnitAppRef.cfg` | `f4c3d9de9` | `nxt_router_app_port_release`, `nxt_router_adjust_idle_timer`, `nxt_router_free_app` | as AR-1; the idle post is a free choice; its +1 and its post are one step | `FreeUnitAppRef_before_uaf.cfg` (both gates FALSE, the code before 6b65e2158) fails `NoUseAfterFree` | closed | [FreeUnitAppRef.tla](tla/FreeUnitAppRef.tla) header |
| AR-3 | unknown | The count matches the held references, no start after the free, no increment from zero, and the application is eventually freed | `RefsMatch`, `NoLateStart`, `NoIncFromZero`, `EventuallyFreed` | `FreeUnitAppRef.cfg` | `f4c3d9de9` | `nxt_router_app_use`, `nxt_router_free_app` | as AR-1; EventuallyFreed under weak fairness of Next, no symmetry | none; the mutant configurations do not check these properties | open | [FreeUnitAppRef.tla](tla/FreeUnitAppRef.tla) header |
| CW-1 | unknown | The size_t write limit of one pass does not wrap | `NoWrap` | `FreeUnitConnWrite.cfg` | `f4c3d9de9` | `nxt_conn_io_write`, `nxt_conn_io_sendfile` | line numbers of e749e9bf, the commit of freeunit#1095 on master; the cited lines are the same at the pin; limit 4 modulo 16 (10 MiB modulo 2^64 in C); header of 1 byte; file part of 9 bytes; the socket takes 1 to the request per call; no TLS sendbuf, no errors, no write timeout | `FreeUnitConnWrite_master.cfg` (Bounded FALSE, before freeunit#1095) fails `NoWrap` | closed | [README](README.md#connection-write-limit) |
| CW-2 | unknown | A pass sends at most the limit, yields at the limit, and the write ends | `PassBound`, `YieldAtLimit`, `EventuallyDone` | `FreeUnitConnWrite.cfg` | `f4c3d9de9` | `nxt_conn_io_write`, `nxt_conn_io_sendfile` | as CW-1; EventuallyDone under weak fairness of Send and NextPass | none; `FreeUnitConnWrite_master.cfg` checks `PassBound` and `YieldAtLimit` but stops at `NoWrap` first | open | [README](README.md#connection-write-limit) |
| ID-1 | unknown | A port is out of the idle lists while its worker runs a request | `PortBusyWhileRunning` | `FreeUnitIdle.cfg` | `944a356d5` | `nxt_router_app_port_busy`, `nxt_router_app_port_idle`, `nxt_router_app_abandon`, `nxt_router_http_request_done`, `nxt_router_response_ready_handler` | pull request freeunit#1013 at ffd9c3849 is the passing side; 2 workers; 2 requests; 1 spare; 1 thread; ClaimedExpiry FALSE: the deadline does not expire twice between the claim and the ACK of a live worker; the client close needs a response message that the router sent (plain HTTP/1 on epoll; TLS and other engines not checked); one port per worker; no process start; requests interleave freely | `FreeUnitIdle_master.cfg` (every abandon switch FALSE) fails `PortBusyWhileRunning`; `FreeUnitIdle_gap.cfg` (ClaimedExpiry TRUE) fails it on the pull request too: a known gap | closed | [FreeUnitIdle.tla](tla/FreeUnitIdle.tla) header |
| ID-2 | unknown | The idle accounting stays consistent: no reap while running, idle count, one list, reaper assert, not detached when idle, reaped stays out | `NoReapWhileRunning`, `IdleCount`, `AtMostOneList`, `ReaperAssert`, `NotDetachedWhenIdle`, `ReapedStaysOut` | `FreeUnitIdle.cfg` | `944a356d5` | `nxt_router_adjust_idle_timer`, `nxt_router_app_port_idle`, `nxt_router_app_spare_rebalance` | as ID-1 | none; the mutant configurations fail `PortBusyWhileRunning` first | open | [FreeUnitIdle.tla](tla/FreeUnitIdle.tla) header |
| ID-3 | unknown | Every abandoned request settles, and no port stays detached for ever | `AbandonSettles`, `DetachedEnds` | `FreeUnitIdle_live.cfg` | `944a356d5` | `nxt_router_app_abandon`, `nxt_router_app_abandoned_settle` | as ID-1, but 1 worker with 2 threads, no spare; weak fairness of the request, quit and close steps; no symmetry | none | open | [FreeUnitIdle.tla](tla/FreeUnitIdle.tla) header |
| RP-1 | unknown | A response or ACK that the worker sent before it exited is not lost to REMOVE_PID | `ResponseKept` | `FreeUnitRemovePid.cfg`, `FreeUnitRemovePid_quit.cfg` | `f4c3d9de9` | `nxt_router_remove_pid_handler`, `nxt_router_req_headers_ack_handler`, `nxt_port_close`, `nxt_router_app_process_remove_pid` | pull request freeunit#1051 at ef98e37f9 is the passing side (open; its head is now 35cec2c34); one worker; 2 engines, request r on engine r; an engine port is one FIFO; posted work of one thread runs in order; a configuration takes at most one engine out, after the read steps (ConfRemoval none or after); nxt_port_read_pending() reads every message in the port; allocation and post succeed | `FreeUnitRemovePid_master.cfg` (ReadBeforeRemove FALSE) fails `ResponseKept`; `FreeUnitRemovePid_gap_conf.cfg` (ConfRemoval any) fails it on the pull request too: a known gap | closed | [FreeUnitRemovePid.tla](tla/FreeUnitRemovePid.tla) header |
| RP-2 | unknown | The removal of the process runs in the end | `RemovalRuns` | `FreeUnitRemovePid.cfg`, `FreeUnitRemovePid_quit.cfg` | `f4c3d9de9` | `nxt_router_remove_pid_handler`, `nxt_port_rpc_remove_peer` | as RP-1; no dead engine (DeadEngines empty); weak fairness of the worker, the main engine and each engine | none; `FreeUnitRemovePid_gap_dead.cfg` (an engine that failed at start) fails `RemovalRuns` on the pull request: a known gap, not a mutant | open | [FreeUnitRemovePid.tla](tla/FreeUnitRemovePid.tla) header |
| RP-3 | unknown | The process is removed once, and every request is answered | `RemovedOnce`, `AllAnswered` | `FreeUnitRemovePid.cfg`, `FreeUnitRemovePid_quit.cfg` | `f4c3d9de9` | `nxt_router_remove_pid_handler`, `nxt_router_app_process_remove_pid` | as RP-2 | none | open | [FreeUnitRemovePid.tla](tla/FreeUnitRemovePid.tla) header |

## TLC results of 2026-12-23, PortMark

TLC 2026.12.16, `-workers 1`, the PortMark configurations at model commit
`c6fa7e46af`. FreeUnitPortMark now has the reader of master after
freeunit#1141 (f759688f): ReaderFix `"handle"`.

| Configuration | Result |
| --- | --- |
| `FreeUnitPortMark_toomany.cfg` | no error (73 states) |
| `FreeUnitPortMark_suspfail.cfg` | no error (36 states) |
| `FreeUnitPortMark_toomany_lost.cfg` | violates `NoneLost` |
| `FreeUnitPortMark_toomany_base.cfg` | deadlock (74 states) |
| `FreeUnitPortMark_toomany_neg.cfg` | violates `MarkOrder` (72 states) |
| `FreeUnitPortMark_toomany_ordered.cfg` | no error (75 states) |
| `FreeUnitPortMark_suspfail_base.cfg` | deadlock (32 states) |
| `FreeUnitPortMark_suspfail_neg.cfg` | no error (36 states) |
| `FreeUnitPortMark_suspfail_ordered.cfg` | no error (36 states) |
| `FreeUnitPortMark.cfg` | no error (12,810 states) |
| `FreeUnitPortMark_live.cfg` | no error (4,350 states) |
| `FreeUnitPortMark_master.cfg` | violates `StrictNoOrphanMark` |
| `FreeUnitPortMark_harderr.cfg` | violates `StrictNoOrphanMark` (expected for a dead peer) |
| `FreeUnitPortMark_order.cfg` | violates `PerSenderOrder` (gap) |

The last five configurations have no datagram ahead of its mark. They now
use ReaderFix `"handle"`, and their results are the same as with `"base"`.
`FreeUnitPortMark_master.cfg` is still master: freeunit#1042 is open.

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
The AppRef, PortMark and Idle modules still cited `944a356d5` at that
commit, and their configurations were not run then.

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

TLC 2.19 (`5a47802`), `-workers 2`, the configurations at the model commit.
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
