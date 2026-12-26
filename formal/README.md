# Checking FreeUnit IPC with TLA+

The specifications use finite workloads. TLC explores the states allowed
by the selected configuration. The results depend on the bounds, atomic steps
and fairness assumptions in that model.

## C revision

The specifications cite FreeUnit master [`f4c3d9de9`](https://github.com/freeunitorg/freeunit/tree/f4c3d9de9) (2026-12-23),
except these: FreeUnitPortMark cites [`944a356d5`](https://github.com/freeunitorg/freeunit/tree/944a356d5);
FreeUnitIdleStop, FreeUnitRestart, FreeUnitReqPool and FreeUnitRequestLife cite
`0ae73b76`; see their sections.

## Run the checks

Use a JDK and the [TLA+ tools](https://github.com/tlaplus/tlaplus/releases).
Set `TLA2TOOLS` to the absolute path of `tla2tools.jar`. From the repository
root, run these four small checks first.

```sh
cd formal/tla
java -cp "$TLA2TOOLS" tlc2.TLC -config FreeUnitIPC.cfg FreeUnitIPC.tla
java -cp "$TLA2TOOLS" tlc2.TLC -config FreeUnitNNCQ.cfg FreeUnitNNCQ.tla
java -cp "$TLA2TOOLS" tlc2.TLC -config FreeUnitNNCQ_port.cfg FreeUnitNNCQ.tla
java -cp "$TLA2TOOLS" tlc2.TLC -config FreeUnitRoundTrip_live.cfg FreeUnitRoundTrip.tla
```

Leave deadlock checking enabled. A complete run reports that model checking
completed with no error and zero states left on the queue. With TLC revision
`6926ea7` the IPC and live round-trip runs explored 1,469 and 115,550
distinct states. With TLC 2.19 (`5a47802`) the two NNCQ runs explored 80 and
160 distinct states. The other round-trip configurations can take much
longer.

To run all configurations and compare each result with
[expected.txt](expected.txt), the mutants that must fail too:

```sh
python3 formal/check.py --jar "$TLA2TOOLS"
```

A new configuration needs a line there. CI runs this check and
`manifest.py`. The configurations marked `slow` run only with `--all`.

## Application queue

[FreeUnitIPC](tla/FreeUnitIPC.tla) follows the application queue at
[FreeUnit f4c3d9de9](https://github.com/freeunitorg/freeunit/blob/f4c3d9de91e0657464e5ea6eb2fbcd3986386738/src/nxt_app_queue.h).
It has no tracking word, so the claim and cancel steps that master added in
`nxt_app_queue_recv_claim()` are left to FreeUnitRoundTrip.
A single reader gets a notification when the flag changes from zero to one.
With several readers, the producer uses the queue position and depth bound.

The default workload has three workers, eight slots and six requests.
`WorkerConsume` appends to `completedSeq` as it dequeues each request, so
`FIFOPreserved` checks dequeue order. Workers can finish in a different order.
After all requests have been consumed, all workers have returned to polling
and no notifications remain, `Done` permits a step that leaves the state
unchanged. This lets TLC distinguish a completed workload from an unexpected
deadlock.

## Queue counters

[FreeUnitNNCQ](tla/FreeUnitNNCQ.tla) models the index and cycle arithmetic of
the NNCQ rings at FreeUnit f4c3d9de9, at a small scale. It uses four slots.

- `src/nxt_app_nncq.h`: 32-bit indices and 131072 slots give 32768 cycles.
  The code counts them explicitly. The largest cycle must fit the `uint16_t`
  cycle type. [FreeUnitNNCQ.cfg](tla/FreeUnitNNCQ.cfg) wraps the index at 16
  and uses a cycle type with 8 values.
- `src/nxt_nncq.h`: 16384 slots give 2^18 cycles. The code truncates them to
  the `uint16_t` cycle type and they wrap with it. This is correct because
  2^18 is a multiple of 2^16. [FreeUnitNNCQ_port.cfg](tla/FreeUnitNNCQ_port.cfg)
  wraps the index at 32 and truncates 8 cycles to a type with 4 values.

The `ASSUME` states the two static-assert conditions. Enqueue takes a slot
only when its entry is one cycle behind the tail. Dequeue takes a slot only
when its entry is in the cycle of the head. Thus a broken wrap shows as a
deadlock or as a `Progress` violation. `NoCycleCollision` and `QueuedInCycle`
check the stored cycles.

## Router to worker and back

[FreeUnitRoundTrip](tla/FreeUnitRoundTrip.tla) follows a request through
[FreeUnit f4c3d9de9](https://github.com/freeunitorg/freeunit/tree/f4c3d9de91e0657464e5ea6eb2fbcd3986386738).
The router puts a request in the application queue. The worker claims it
and sends an acknowledgement and response to the router engine. The model
tracks which messages use the shared ring and which use the socket, including
the markers that preserve their order.

Choose a row below and substitute its filename for `FreeUnitRoundTrip_live.cfg`
in the third command. All six configurations use the same TLA+ module.

| Configuration | Workers | Requests | Slots | What changes |
| --- | ---: | ---: | ---: | --- |
| [live](tla/FreeUnitRoundTrip_live.cfg) | 1 | 2 | 2 | Checks that both requests eventually receive responses under weak fairness |
| [baseline](tla/FreeUnitRoundTrip.cfg) | 2 | 2 | 2 | Allows acknowledgement timers to expire |
| [notimer](tla/FreeUnitRoundTrip_notimer.cfg) | 2 | 2 | 2 | Disables acknowledgement timers |
| [depth](tla/FreeUnitRoundTrip_depth.cfg) | 1 | 3 | 3 | Fixes the notification depth bound at two |
| [order](tla/FreeUnitRoundTrip_order.cfg) | 2 | 2 | 2 | Sends a socket message, a ring message and another socket message |
| [cancel](tla/FreeUnitRoundTrip_cancel.cfg) | 2 | 2 | 1 | Allows request timeouts while reusing one slot |

The live configuration uses `FairSpec` and checks `AllDone` without symmetry
reduction. The others use `Spec` and check invariants and deadlocks. All
six disable worker crashes. The model uses one router engine port and FIFO
queues with no counter wrap. It omits shared memory segment allocation,
message fragmentation and the worker's periodic poll timeout. The module
header lists the remaining assumptions and links each channel to its C types.

## Connection write limit

[FreeUnitConnWrite](tla/FreeUnitConnWrite.tla) follows one connection write
in the router: the loop of `nxt_conn_io_write()` and the plain sendbuf of a
header and a file part. Its line numbers are of
[`e749e9bf`](https://github.com/freeunitorg/freeunit/tree/e749e9bfa02fe486ed329350de3a06114d72291a),
the commit of
[freeunit#1095](https://github.com/freeunitorg/freeunit/pull/1095) on
master. The cited lines are the same at the pin.

The loop subtracts each sendbuf result from a `size_t` limit of 10 MiB and
arms the write timer at 0, so the event loop runs before the next pass.
Before freeunit#1095 the file path asked `sendfile()` for the whole rest of
the file part. A result above the rest of the limit wrapped the limit, and
the pass did not stop at 10 MiB. The model uses a limit of 4 modulo 16, a
header of 1 byte and a file part of 9 bytes. The socket takes any number of
bytes from 1 to the request in one call.

| Configuration | `Bounded` | Result |
| --- | --- | --- |
| [master](tla/FreeUnitConnWrite.cfg) | TRUE | no error; `NoWrap`, `PassBound`, `YieldAtLimit` and `EventuallyDone` hold (45 distinct states) |
| [before #1095](tla/FreeUnitConnWrite_master.cfg) | FALSE | violates `NoWrap` in 3 states: after the header the limit is 3, `sendfile()` sends 4, and the limit becomes 15 |

TLC `2026.12.16` (`7c00e6c`), `-workers 1`. The model omits the TLS sendbuf,
which has no file path, a limit above the `nxt_off_t` range (only a direct
caller can pass one; freeunit#1095 compares unsigned for that case), errors
and the write timeout.

## Request slot states of the 1.38 design

[FreeUnitSlotState](tla/FreeUnitSlotState.tla) checks the slot state
machine of the design in
[freeunit#896](https://github.com/freeunitorg/freeunit/pull/896),
`docs/design/ipc-request-handoff.md` at commit `c8d6a3e63`, sections 4.1 to
4.3. It checks the design text. The C code does not have these states yet.

Two rows tell the router to free an index that is in no ring: 4.3, row
DEQUEUED, at the acknowledgement deadline, and 4.2, row "QUEUED or DEQUEUED
-> CANCELLED", at a client close or a request timeout. A live worker can
hold that index between its dequeue and its claim. Its claim then fails and
it frees the slot too. The same index goes into `free_items` two times, and
no worker dies. Two later requests then get the same slot.

Constants `Deadlines` and `Cancels` turn the two router paths on or off.
`RouterFreesUnfound` is TRUE for the design text and FALSE for the fix.

| Configuration | Router frees an unfound slot | Deadline | Cancel | Workers die | Result |
| --- | --- | --- | --- | --- | --- |
| [design](tla/FreeUnitSlotState_design.cfg) | yes (4.3 as written) | yes | no | no | `NoDoubleFree` violated in 5 states (49 distinct states) |
| [design_cancel](tla/FreeUnitSlotState_design_cancel.cfg) | yes (4.2 as written) | no | yes | no | `NoDoubleFree` violated in 5 states (75 distinct states) |
| [fix](tla/FreeUnitSlotState.cfg) | no | yes | yes | no | no error, `NoLeak` holds (2,042 distinct states) |
| [fix_kill](tla/FreeUnitSlotState_fix_kill.cfg) | no | yes | yes | yes | no error for the safety invariants (11,096 distinct states); deadlock check off |
| [fix_kill_leak](tla/FreeUnitSlotState_fix_kill_leak.cfg) | no | yes | no | yes | `NoLeak` violated in 9 states |

TLC `2026.12.16` (`7c00e6c`), `-workers 1`.

In the fix the router retracts and answers 503, but the worker whose claim
fails frees the slot. When that worker died between its dequeue and its
claim, nobody frees the slot: `fix_kill_leak` shows the trace. How to
recover that slot is an open question for the design.

## Configuration change

[FreeUnitConfig](tla/FreeUnitConfig.tla) follows a PUT through the control
plane at FreeUnit master
[`e752b88a`](https://github.com/freeunitorg/freeunit/tree/e752b88a)
(2026-12-23): the controller, the router, the listen sockets that main
creates, the store child of main and the restart of a dead controller. It
is the base for the work that separates the control API from the core. It
has two PUTs, a TCP address and a Unix socket. Its header lists what it
does not have: a router restart, partial updates, applications and
certificates.

| Configuration | What changes | Result |
| --- | --- | --- |
| [master](tla/FreeUnitConfig.cfg) | a controller death, a failed store | no error (655 distinct states) |
| [move](tla/FreeUnitConfig_move.cfg) | the second PUT drops a listener | no error (641 distinct states) |
| [bind](tla/FreeUnitConfig_bind.cfg) | another program takes the TCP address | no error (81 distinct states) |
| [live](tla/FreeUnitConfig_live.cfg) | fairness | every PUT is answered or its connection is lost (930 distinct states) |
| [early200](tla/FreeUnitConfig_early200.cfg) | the 200 before the store, as before freeunit#698 | violates `Durable` |
| [nostorewait](tla/FreeUnitConfig_nostorewait.cfg) | a new controller does not wait for the store child | violates `QuietDisk` |
| [refuse](tla/FreeUnitConfig_refuse.cfg) | the router refuses a configuration during an apply | violates `QuietAgree` |
| [overtake](tla/FreeUnitConfig_overtake.cfg) | a new configuration starts before the waiting one | violates `QuietAgree` |
| [nounlink](tla/FreeUnitConfig_nounlink.cfg) | a failed apply keeps its Unix socket files | violates `QuietSockets` |
| [gap_restart](tla/FreeUnitConfig_gap_restart.cfg) | master, another program takes a freed address | violates `QuietAgree`: a known gap |

TLC `2026.12.16`, `-workers 1`.

The gap: the router runs a configuration that is not stored, and the
controller dies. The new controller sends the stored configuration. When the
router cannot apply it, the controller takes the default, empty one, while
the router keeps the configuration that it runs. `GET /config` then shows no
listener, and the next partial PUT builds on the empty configuration and
closes the listeners that serve. A `unitd` built from `e752b88a` does this
with a failed store, a second program on the old address and `SIGKILL` of
the controller.

## Idle timer, process start and the processes that do not exit

[FreeUnitIdleStop](tla/FreeUnitIdleStop.tla) checks the stop of an idle
process by the router's idle timer, the start of a process in its place and
the requests that wait meanwhile. It extends what FreeUnitIdle leaves out:
the process start, the contexts of a process and WebSockets. It cites
FreeUnit master
[`0ae73b76`](https://github.com/freeunitorg/freeunit/tree/0ae73b76)
(2026-12-20), which has
[freeunit#1111](https://github.com/freeunitorg/freeunit/pull/1111). The code
before that pull request is `fb6cb2fa`. The fix is the branch `fix/idle-timer-bounds`
at `00baee7c`, which is not merged.

"Fix" in the table is the fix with every switch TRUE. A mutant sets one
switch to FALSE. The module header lists the switches.

| Configuration | Code | Question | Result |
| --- | --- | --- | --- |
| [1102](tla/FreeUnitIdleStop_1102.cfg) | before #1111 | freeunit#1102: is a request lost when the timer stops the process that just took it? | violates `NoLostRequest` (trace of 6 states) |
| [1103](tla/FreeUnitIdleStop_1103.cfg) | before #1111 | freeunit#1103: two contexts, does `app->processes` go below zero? | violates `NoWrap` (trace of 9 states) |
| [1103_dead](tla/FreeUnitIdleStop_1103_dead.cfg) | before #1111 | does the application start processes after that? | violates `NoDeadAfterWrap` (trace of 13 states) |
| [wait_master](tla/FreeUnitIdleStop_wait_master.cfg) | master | `"max": 1`, blocking application, the client of an endless request left: is the next request answered? | violates `Served` (trace of 7 states) |
| [wait](tla/FreeUnitIdleStop_wait.cfg) | fix | same | no error (60 distinct states) |
| [wait_nolimit](tla/FreeUnitIdleStop_wait_nolimit.cfg) | mutant `LimitWait` | the timer keeps the idle process for as long as a request waits | violates `Served` (trace of 7 states) |
| [stuck_master](tla/FreeUnitIdleStop_stuck_master.cfg) | master | asynchronous application, endless requests whose clients left: do live processes stay bounded? | violates `LiveBound` (trace of 18 states) |
| [stuck](tla/FreeUnitIdleStop_stuck.cfg) | fix | same, and does each process exit? | no error (1,406 distinct states) |
| [stuck_ctx](tla/FreeUnitIdleStop_stuck_ctx.cfg) | fix | same with two contexts | no error (11,305 distinct states) |
| [stuck_ctx_mainport](tla/FreeUnitIdleStop_stuck_ctx_mainport.cfg) | mutant `QuitAllPorts` | the last QUIT goes to the main port only | violates `SlotFreeExits` (trace of 20 states) |
| [stuck_nowait](tla/FreeUnitIdleStop_stuck_nowait.cfg) | mutant `QuitWhileWait` | the last QUIT is held back while a request waits | violates `LiveBound` (trace of 18 states) |
| [stuck_nolast](tla/FreeUnitIdleStop_stuck_nolast.cfg) | mutant `LastQuit` | there is no last QUIT | violates `SlotFreeExits` (trace of 9 states) |
| [ws_master](tla/FreeUnitIdleStop_ws_master.cfg) | master | two contexts, `"max": 2`, a stopping process took a WebSocket: are later requests answered? | violates `Served` (trace of 15 states) |
| [ws](tla/FreeUnitIdleStop_ws.cfg) | fix | same; the WebSocket stays open | no error (22,955 distinct states) |
| [ws_max1](tla/FreeUnitIdleStop_ws_max1.cfg) | fix | same with `"max": 1` | no error (7,245 distinct states) |
| [busy_master](tla/FreeUnitIdleStop_busy_master.cfg) | master | a stopping process took an endless request, the client stays: are later requests answered? | violates `Served` (trace of 13 states) |
| [busy](tla/FreeUnitIdleStop_busy.cfg) | fix | same | no error (434 distinct states) |
| [busy_nofree](tla/FreeUnitIdleStop_busy_nofree.cfg) | mutant `FreeWhenWait` | the slot of a stopped process that still works is not given back | violates `Served` (trace of 13 states) |
| [deadline](tla/FreeUnitIdleStop_deadline.cfg) | fix | as `busy`, and the endless request gets 503 at its deadline | no error (633 distinct states) |
| [deadline_held](tla/FreeUnitIdleStop_deadline_held.cfg) | mutant `EndAbandoned` | the last QUIT waits for that request | violates `SlotFreeExits` (trace of 23 states) |
| [threads](tla/FreeUnitIdleStop_threads.cfg) | fix | blocking application with two threads, the main one is busy for a time: is a request lost, and does a process start only when a request waits? | no error (18,013 distinct states) |
| [threads_nocount](tla/FreeUnitIdleStop_threads_nocount.cfg) | mutant `CountWork` | a process without a slot does not count its requests | violates `StartForWait` (trace of 16 states) |
| [mix](tla/FreeUnitIdleStop_mix.cfg) | fix | `"max": 2`, an endless request and a WebSocket together | no error (7,944 distinct states) |
| [spare](tla/FreeUnitIdleStop_spare.cfg) | fix | `"max": 2, "spare": 1`, requests that end | no error (4,120 distinct states) |
| [late](tla/FreeUnitIdleStop_late.cfg) | fix | two contexts, an endless request and a WebSocket | no error (8,803 distinct states) |
| [untimed](tla/FreeUnitIdleStop_untimed.cfg) | fix | waits end at any moment: accounting, and no lost request | no error (414,597 distinct states) |
| [untimed_ws](tla/FreeUnitIdleStop_untimed_ws.cfg) | fix | same with a WebSocket and `"max": 2` | no error (865,411 distinct states) |
| [untimed_unread](tla/FreeUnitIdleStop_untimed_unread.cfg) | mutant `ReadFirst` | the last QUIT does not wait until the contexts read the first one | violates `NoLostRequest` (trace of 9 states) |
| [gap_blocking](tla/FreeUnitIdleStop_gap_blocking.cfg) | fix, known gap | a blocking application that never returns: does the process exit? | violates `SlotFreeExits` (trace of 16 states) |
| [gap_spare](tla/FreeUnitIdleStop_gap_spare.cfg) | fix, known gap | as `wait`, with `"spare": 1`: the timer takes no spare process (also on master and before #1111) | violates `Served` (trace of 7 states) |
| [gap_1013](tla/FreeUnitIdleStop_gap_1013.cfg) | fix and freeunit#1013 | as `wait`: the process is detached and not idle | violates `Served` (trace of 7 states) |
| [gap_late](tla/FreeUnitIdleStop_gap_late.cfg) | fix, known gap | as `late`, and a WebSocket frame comes to a context that has stopped: its queue is never empty | violates `SlotFreeExits` (trace of 22 states) |
| [gap_relay](tla/FreeUnitIdleStop_gap_relay.cfg) | fix, known gap | as `untimed`, and the main context waits between the read of the QUIT and its broadcast | violates `NoLostRequest` (trace of 10 states) |

TLC `2026.12.16` (`7c00e6c`), `-workers 1`. A run that TLC stops at an
invariant shows a shortest trace. The trace of a temporal property is not
always the shortest one.

The timer gives the slot of a process back while the process lives, so
`"max"` does not bound live processes. `LiveBound` checks this rule: for each
slot at most two processes live that no client waits for, the one that holds
the slot and one that handles its last QUIT.

What the results do not say:

- There is no clock. Except in the `untimed` and `gap_relay` runs, a wait of
  2 s or 5 s ends only when the router and libunit have nothing to do. A
  router that is slow for seconds is not covered.
- The bounds are 2 or 3 requests, 1 or 2 contexts and at most 4 live
  processes. "Without a bound" for `stuck_master` is a conclusion from the
  code: each such request adds one process, and the model shows the first
  steps.
- No crash, no failed start, no QUIT that cannot be sent, no
  `"limits": {"requests"}`, no detached work of the application (PHP), no
  configuration change and no shutdown.
- A blocking application that never returns reads no QUIT. No version of the
  router code ends it: `gap_blocking`.

## Restart of an application with waiting requests

[FreeUnitRestart](tla/FreeUnitRestart.tla) checks the replacement of the
shared port when an application restarts while requests wait in its queue.
It cites master `0ae73b76`. The passing side is
[freeunit#1136](https://github.com/freeunitorg/freeunit/pull/1136) at
`8c7efab5`, which is open. Checked: the router does not use the queue of a
closed port (`NoClosedQueue`), a request runs at most once (`RunsOnce`),
gets no error (`NoError`) and is answered in the end (`Served`), the
references of each shared port match (`RefsMatch`), a work item is not
posted two times (`WorkOnce`), and `app->resend_pending` goes back to zero
(`ResendCount`).

| Configuration | Code | Question | Result |
| --- | --- | --- | --- |
| [master](tla/FreeUnitRestart_master.cfg) | master | restart with a waiting request: does the router use an unmapped queue? | violates `NoClosedQueue` (trace of 4 states) |
| [pull request](tla/FreeUnitRestart.cfg) | pull request | 3 requests, one can leave, 2 restarts | no error (145,775 distinct states) |
| [full](tla/FreeUnitRestart_full.cfg) | pull request | the new queue can be full | no error (17,981 distinct states) |
| [max2](tla/FreeUnitRestart_max2.cfg) | pull request | `"max": 2`, one endless request | no error (19,466 distinct states) |
| [unmap](tla/FreeUnitRestart_unmap.cfg) | mutant `KeepOpen` | the requests are sent again, the old queue is unmapped at once | violates `NoClosedQueue` (trace of 4 states) |
| [noresend](tla/FreeUnitRestart_noresend.cfg) | mutant `ResendAll` | the old queue stays, its requests are not sent again | violates `Served` (trace of 8 states) |
| [mark](tla/FreeUnitRestart_mark.cfg) | mutant `MarkInWork` | `r->resend_app` is set at the post | violates `ResendCount` (trace of 6 states) |
| [gap_ctx](tla/FreeUnitRestart_gap_ctx.cfg) | pull request, known gap | two contexts, `"max": 2`: the contexts of the old process count as readers of the new queue | violates `Served` (trace of 10 states) |

TLC `2026.12.16` (`7c00e6c`), `-workers 1`. The model has two restarts,
blocking processes with one or two contexts, and at most three requests. It
omits a process that dies in a request, a failed start, the ten resend
retries, the idle timer, the doorbells of the old socket and the removal of
the application.

## Request memory when the last process dies

[FreeUnitReqPool](tla/FreeUnitReqPool.tla) follows the references to the
memory pool of a request (`r->mem_pool`) while the last process of an
application dies and the router sweeps the requests that wait
(freeunit#895). It cites master `0ae73b76`. The passing side is commit
`e7178763` of
[freeunit#1151](https://github.com/freeunitorg/freeunit/pull/1151), which is
open.

The task of a posted handler is a part of the request. On master
`nxt_router_app_requeue_handler()` releases the pool and then reads the task
to start a new process. When the engine has already ended the request, that
release is the last one, and the read is a use after free.

| Configuration | Code | Question | Result |
| --- | --- | --- | --- |
| [master](tla/FreeUnitReqPool_master.cfg) | master | does a handler use a freed request? | violates `NoUseAfterFree` (trace of 9 states) |
| [master_open](tla/FreeUnitReqPool_master_open.cfg) | master | same, and no client closes | violates `NoUseAfterFree` (trace of 13 states) |
| [pull request](tla/FreeUnitReqPool.cfg) | pull request | same as master, and is each pool freed in the end? | no error (20,255 distinct states) |
| [noref](tla/FreeUnitReqPool_noref.cfg) | mutant `WorkOwnsRef` | a posted handler has no reference of its own | violates `NoUseAfterFree` (trace of 6 states) |

The steps and the C functions, all in `src/nxt_router.c` unless noted:

| Step | C code |
| --- | --- |
| `W_Claim` | `nxt_app_queue_recv_claim()` (`src/nxt_app_queue.h`) and the acknowledgement of the process |
| `W_Die` | the process exits; the router does not know it yet |
| `M_Sweep` | `nxt_router_app_port_close()` |
| `M_Ready` | `nxt_router_app_port_ready()`, `nxt_router_app_resend_post()` |
| `E_Ack` | `nxt_router_req_headers_ack_handler()` |
| `E_Respond` | `nxt_router_response_ready_handler()`, or the error 500 or 503 after the acknowledgement |
| `E_ClientClose` | `nxt_router_http_request_done()`, `nxt_request_rpc_data_unlink()` |
| `E_Timer` | `nxt_router_http_request_release()` |
| `E_ConnDone` | `nxt_http_request_close_handler()` (`src/nxt_http_request.c`) |
| `E_Requeue`, `E_ReleaseEarly`, `E_Count`, `E_Use` | `nxt_router_app_requeue_handler()` |
| `E_Resend` | `nxt_router_app_resend()` |

TLC `2026.12.16` (`7c00e6c`), `-workers 1`; each run takes some seconds. The
model has two requests on an engine each, `"max": 1` and at most two deaths.
It omits the acknowledgement deadline, the shutdown of an engine, a start
that fails, a full queue in the resend, a configuration change and the
references to the application. The works of an engine run in any order, which
is wider than the C code. The order of `master_open` is the one that a debug
build of master crashes in.

## Life of a request in the router

[FreeUnitRequestLife](tla/FreeUnitRequestLife.tla) follows a request from
the dispatch to an application until its memory pool is free. It is wider
than FreeUnitReqPool: it has the loop of an engine (poll, signal, timers and
posted works), the acknowledgement deadline, the steps of a resend, with a
queue that is full one time, a start that fails, a process
that dies after the acknowledgement (REMOVE_PID), and a count of references
in place of a set. It cites master `0ae73b76`; the passing side is
`e7178763` of freeunit#1151. The comment of each action names its C
function. When a step uses a freed request, `uaf` holds the name of that
function.

| Configuration | Code | Question | Result |
| --- | --- | --- | --- |
| [master](tla/FreeUnitRequestLife_master.cfg) | master | 1 request: does a function use a freed request? | violates `NoUseAfterFree` (trace of 13 states) |
| [master_open](tla/FreeUnitRequestLife_master_open.cfg) | master | same, no client closes, no deadline | violates `NoUseAfterFree` (trace of 15 states) |
| [pull request](tla/FreeUnitRequestLife.cfg) | pull request | 1 request, 2 deaths | no error (49,417 distinct states) |
| [two](tla/FreeUnitRequestLife_two.cfg) | pull request | 2 requests on one engine | no error (4,037,286 distinct states) |
| [engines](tla/FreeUnitRequestLife_engines.cfg) | pull request | 2 requests on 2 engines, no deadline | no error (2,030,947 distinct states) |
| [noretract](tla/FreeUnitRequestLife_noretract.cfg) | mutant `RetractFirst` | a request that a process took is sent again | violates `RunAtMostOnce` (trace of 18 states) |
| [leak](tla/FreeUnitRequestLife_leak.cfg) | mutant `UnlinkReleases` | the unlink keeps the reference of the link | violates `RefsMatch` (trace of 4 states) |
| [resend](tla/FreeUnitRequestLife_resend.cfg) | mutant `ResendLast` | the resend releases the pool before its last use | violates `NoUseAfterFree` (trace of 20 states) |
| [swept](tla/FreeUnitRequestLife_swept.cfg) | mutant `CheckUnlinked` | the resend ignores that a sweep took the request | violates `RefsMatch` (trace of 19 states) |
| [starts](tla/FreeUnitRequestLife_starts.cfg) | mutant `HoldStart` | the new process does not wait for the sweep | violates `NoStartWhileRequeuing` (trace of 7 states) |

A request that hangs and a pool that leaks show as a deadlock, so leave the
deadlock check on. The module header lists what is not in the model: the
body, WebSocket and detached work, idle timers, two contexts, shared memory,
restart and removal of an application, `max` above 1, the shutdown of an engine,
and the buffers that hold the pool while they are sent.

## Trace in the 3D scene

[scene/](scene/README.md) turns a TLC error trace into a scenario of the
[3D scene](https://andypost.github.io/freeunit-model/scene/). The first one is
an idle worker race of FreeUnitIdle.
## A start whose port the router cannot take

[FreeUnitStartRefused](tla/FreeUnitStartRefused.tla) follows the start of
one process in [freeunit#1232](https://github.com/freeunitorg/freeunit/pull/1232).
Main or a prototype announces the child to the router with NEW_PORT and the
stream of the start. If the router has no free descriptor for the port, or
cannot map its queue, it refuses the port. The starter marks the start
failed, puts the stream back and kills the child; the REMOVE_PID of the
death ends the start with an error. FreeUnitRoundTrip starts where this
model ends, with a port that the router took: the start itself was outside
its abstraction.

One starter, two starts one at a time, "max": 1. A new start comes only
after the answer of the last one; a child of an earlier start can still be
alive. The refusal message is not lost, the kill works and
`isolated_pid > 0`. Credentials are an assumption, not a mechanism: the
model does not check the sender gate, the pid namespace or the descriptor
accounting. It is a model of the specification, not of the C code.

| Configuration | What changes | Result |
| --- | --- | --- |
| [baseline](tla/FreeUnitStartRefused.cfg) | the pull request | no error; `AnsweredOnce`, `NoUnreachableLiveProcess`, `NoForeignKill`, `NoStaleKill`, `ProcessBound` and `AllDone` hold (37 distinct states) |
| [nokill](tla/FreeUnitStartRefused_nokill.cfg) | the error alone, the child stays | violates `NoUnreachableLiveProcess` |
| [nostream](tla/FreeUnitStartRefused_nostream.cfg) | the stream is not put back | violates `AllDone`: REMOVE_PID does not end the start |
| [foreign](tla/FreeUnitStartRefused_foreign.cfg) | a foreign refusal is taken as the router's | violates `NoForeignKill` |
| [stale](tla/FreeUnitStartRefused_stale.cfg) | a late refusal for a reused stream is taken for the child in hand | violates `NoStaleKill` |
| [nocred](tla/FreeUnitStartRefused_nocred.cfg) | no sender credentials, as on macOS | violates `AllDone`: a known gap, not a mutant |
| [starterdies](tla/FreeUnitStartRefused_starterdies.cfg) | the peer rule is off and the starter dies | violates `AllDone`: the mutant for the peer rule |
| [peer](tla/FreeUnitStartRefused_peer.cfg) | the starter dies, REMOVE_PID answers its start | no error for `AllDone` (77 distinct states); `ProcessBound` is the known price until the child exits |
| [fallback](tla/FreeUnitStartRefused_fallback.cfg) | the refusal cannot be delivered, the router answers | violates `NoUnreachableLiveProcess`: known at c7f4de0f |

TLC from `tla2tools.jar` of release v1.8.0, `-workers 1`, 2026-12-24.
Every run completed with 0 states left, except the invariant violations,
which stop at the first one.

Not in the model: a NEW_PORT to another recipient (main, a prototype, the
controller) that is lost with no answer, and a truncated message of
another type that carries a descriptor. The checklist below has them.

### Checklist: refusal surfaces to check next

These are hypotheses to check, in this order. None of them is a defect
found. The model and this checklist can also be used to analyse the same
surfaces in the town game.

1. Other recipients of a port. For each NEW_PORT that does not go to the
   router (main, a prototype, the controller): if the recipient cannot
   take the port, does the sender learn it, and does the start end?
2. Truncated messages of other types. For each message type that carries
   a descriptor (GET_PORT, PORT_ACK, REMOVE_PID, an RPC message): if the
   descriptor does not arrive, is there an answer, and does a waiter
   hang?
3. The starter dies while the refusal is in flight. The peer rule
   answers the start; who kills the child, and how long does it hold
   the "max" bound?
4. Stream reuse. A late refusal after the stream was reused must not
   kill the healthy child of the later start: the pid in the body, not
   the stream alone, has to name the child.
5. Pid namespace and credentials. The router pid as the starter sees it,
   the 0 of a pid namespace, and a sender with no credentials at all.
6. macOS. With no credentials the dropped port is still not answered:
   the `nocred` configuration. The changelog must not claim more than
   the code does there.
## The controller and the router at start

[FreeUnitController](tla/FreeUnitController.tla) follows the two halves
the controller needs before it sends the configuration: the NEW_PORT
announcement of the router port and the router's PROCESS_READY greeting.
It cites FreeUnit master `5e2df4d` (2026-12-24), not the pin. Either
order works. The router greets at its start if it knows the controller
port and on every NEW_PORT of the controller, so the controller port
reaching the router is a third losable half, and a restarted controller
is greeted again. No half is re-sent on a timer and no timer watches
the set, so a lost half leaves the router alive and the controller
waiting: at the first start the control API never opens, after a
router restart it is open but the new router has no configuration. A duplicate
greeting is not guarded and sends the configuration again. The fix
variant is a watchdog that re-asks for the missing half, plus a
once-per-generation guard. A re-asked half is not lost again in the
model: bounded loss is an assumption of the fix, not a mechanism.

| Configuration | What changes | Result |
| --- | --- | --- |
| [baseline](tla/FreeUnitController.cfg) | no loss, two router generations | no error; `ConfOncePerGen`, `NoConfWithoutBoth`, `NoStuckHalf` and `AllDone` (`<>[]Done`) hold (28 distinct states) |
| [loss](tla/FreeUnitController_loss.cfg) | a half can be lost, the current code | violates `NoStuckHalf`: one half lost, the other in, nothing moves |
| [watchdog](tla/FreeUnitController_watchdog.cfg) | loss plus the watchdog fix | no error (292 distinct states); `NoStuckHalf` is not checked here, it would be vacuous under Watchdog, `AllDone` carries the row |
| [duplicate](tla/FreeUnitController_duplicate.cfg) | a half arrives twice, no guard; no current path produces this, protection against a future retransmit | violates `ConfOncePerGen` |
| [dupguard](tla/FreeUnitController_dupguard.cfg) | duplicate plus the guard | no error (11 distinct states) |

TLC from `tla2tools.jar` of release v1.8.0, `-workers 1`, 2026-12-24.
Code was read at `5e2df4d`, not run.
## HTTP router protocol

[FreeUnitHTTP](tla/FreeUnitHTTP.tla) follows one HTTP/1.1 connection in
the router: keep-alive, pipelining, a draining listener, proxying to a
slow client and the WebSocket upgrade. It cites FreeUnit master
`5e2df4d` (2026-12-24), not the pin. Code was read, not run.

Two defects, each with a counterexample. A pipelined request bypasses
draining: the idle paths check `c->listen->draining`, the pipelining
branch of `nxt_h1p_keepalive()` calls `nxt_h1p_conn_request_init()`
directly and that function has no draining check, so a client that keeps
pipelining keeps starting requests on a draining listener and the drain
ends only when the client stops. The pipelining branch is inherited;
the idle checks are the fork's, so this is an incomplete fork fix. The
proxy has no backpressure: `nxt_http_proxy_send_body()` queues a chunk
to the client and re-arms the upstream read at once, so a fast upstream
and a slow client grow the write queue without bound. That pair of
re-arms is inherited. Keep-alive and the upgrade are clean: a 101
terminates HTTP on the connection and the drain waits for the WebSocket
to close.

| Configuration | What changes | Result |
| --- | --- | --- |
| [baseline](tla/FreeUnitHTTP_baseline.cfg) | the current code | violates `BoundedBuffer` (buf 3 over Bound 2); checked alone, violates `NoStartAfterDrain` |
| [only_drainguard](tla/FreeUnitHTTP_only_drainguard.cfg) | draining check in the pipelining branch | `NoStartAfterDrain` holds, `BoundedBuffer` still violated |
| [only_backpressure](tla/FreeUnitHTTP_only_backpressure.cfg) | upstream read re-armed from completion only | `BoundedBuffer` holds, `NoStartAfterDrain` still violated |
| [fix](tla/FreeUnitHTTP_fix.cfg) | both fixes | no error; `AnsweredOnce`, `Progress` and `DrainTerminates` hold (236 distinct states) |

TLC from `tla2tools.jar` of release v1.8.0, `-workers 1`, 2026-12-24.
Fairness excludes the client sending: the client stopping is what ends
a drain in C today. Not in the model: WebSocket frames after the 101,
chunked framing, several connections, upload backpressure, HTTP/2. The
workload bounds the pipeline, so "the drain never ends" is the
extrapolation of the counterexample, not a checked property.

## RPC reply reserve

[FreeUnitRpcReserve](tla/FreeUnitRpcReserve.tla) follows the static messages
of [freeunit#1240](https://github.com/freeunitorg/freeunit/pull/1240) at
`360a7580`, its merge commit. An RPC answer that gets no memory uses one of
them. One pool serves every port and thread of a process. The pool has 16
messages in C (`NXT_PORT_RESERVED_MSGS`); the model has 2, two ports and three
answers, which is enough to fill it.

The loss that stays is the one the pull request names: more answers than
static messages wait at once. The model treats each operation as one atomic
step and assumes weak fairness of the next step. It omits the order of
callbacks, the reference count of a port, the handlers already in a work queue
([freeunit#1254](https://github.com/freeunitorg/freeunit/pull/1254), a draft)
and the copy of the pool that a `fork()` makes.

| Action | File | C symbol |
| --- | --- | --- |
| `Heap`, `NoMemory` | `src/nxt_port_socket.c` | `nxt_port_msg_chk_insert`, `nxt_port_msg_alloc`, `nxt_port_msg_reserve` |
| `ErrorInstead` | `src/nxt_main_process.c`, `src/nxt_cert.c`, `src/nxt_script.c` | `nxt_main_port_socket_handler`, `nxt_cert_store_get_handler`, `nxt_script_store_get_handler` |
| `Leave` | `src/nxt_port_socket.c` | `nxt_port_release_send_msg`, `nxt_port_error_handler` |
| `Close` | `src/nxt_port.c`, `src/nxt_port_socket.c` | `nxt_port_close`, `nxt_port_release_reserved_msgs` |

| Configuration | What changes | Result |
| --- | --- | --- |
| [master](tla/FreeUnitRpcReserve.cfg) | nothing | no error; `SlotsBalance`, `NoStaticOnClosed`, `NoNeedlessLoss` and `Settled` hold (1,830 distinct states) |
| [lost](tla/FreeUnitRpcReserve_lost.cfg) | a close keeps its static messages | violates `SlotsBalance` |
| [closed](tla/FreeUnitRpcReserve_closed.cfg) | a closed port takes a static message | violates `NoStaticOnClosed` |
| [noreserve](tla/FreeUnitRpcReserve_noreserve.cfg) | no static messages, as before freeunit#1240 | violates `NoNeedlessLoss` |
| [noerror](tla/FreeUnitRpcReserve_noerror.cfg) | no bare error in place of an answer that cannot be sent | violates `NoNeedlessLoss` |

## Manifest

[MANIFEST.md](MANIFEST.md) lists each property of the models, the C
symbols it binds to, the assumptions of its configurations and the mutant
configuration that must fail. A row is `closed` only when a named mutant
fails. A passing model closes no row.

`manifest.py` prints one line per row: the row id, the model tree, the C
sha, the C symbols, the assumptions and the mutant. It runs offline and
needs Python 3 and git. Give it a clone of FreeUnit that has the shas:

```sh
python3 formal/manifest.py --c-tree /path/to/freeunit
```

It exits with 1 when the C sha of the manifest is not the pin in this file,
when a symbol is not in `src/` at the sha of its row, when a configuration
is missing, or when a row is `closed` with no mutant. It exits with 2 when
it cannot check, for example with no C tree. Update the manifest in the
same change that moves the pin.
