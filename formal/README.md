# Checking FreeUnit IPC with TLA+

The three specifications use finite workloads. TLC explores the states allowed
by the selected configuration. The results depend on the bounds, atomic steps
and fairness assumptions in that model.

## C revision

The specifications cite FreeUnit master
[`944a356d5`](https://github.com/freeunitorg/freeunit/tree/944a356d54cf30c0f7b2cb7eac9ef832b1e60e3a)
(2026-12-13). File and line references in the module comments are at that
commit.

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

## Application queue

[FreeUnitIPC](tla/FreeUnitIPC.tla) follows the application queue at
[FreeUnit 944a356d5](https://github.com/freeunitorg/freeunit/blob/944a356d54cf30c0f7b2cb7eac9ef832b1e60e3a/src/nxt_app_queue.h).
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
the NNCQ rings at FreeUnit 944a356d5, at a small scale. It uses four slots.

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
[FreeUnit 944a356d5](https://github.com/freeunitorg/freeunit/tree/944a356d54cf30c0f7b2cb7eac9ef832b1e60e3a).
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
header and a file part. Unlike the other specifications, it cites FreeUnit
master
[`e749e9bf`](https://github.com/freeunitorg/freeunit/tree/e749e9bfa02fe486ed329350de3a06114d72291a)
(2026-12-17), which has
[freeunit#1095](https://github.com/freeunitorg/freeunit/pull/1095).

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

## Manifest

[MANIFEST.md](MANIFEST.md) lists each property of the models, the C
symbols it binds to, the assumptions of its configurations and the mutant
configuration that must fail. A row is `closed` only when a named mutant
fails. A passing model closes no row.

`manifest.py` prints one line per row: the row id, the model commit, the C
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
