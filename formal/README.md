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
