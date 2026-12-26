# FreeUnit Formal & Discrete-Event Behavioral Model

[![CI](https://github.com/andypost/freeunit-model/actions/workflows/ci.yml/badge.svg)](https://github.com/andypost/freeunit-model/actions/workflows/ci.yml)
[![Pages](https://github.com/andypost/freeunit-model/actions/workflows/pages.yml/badge.svg)](https://github.com/andypost/freeunit-model/actions/workflows/pages.yml)
[![Documentation](https://img.shields.io/badge/docs-GitHub_Pages-blue.svg)](https://andypost.github.io/freeunit-model/)
[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](https://opensource.org/licenses/Apache-2.0)
[![Python](https://img.shields.io/badge/python-3.10+-blue.svg)](https://www.python.org/)

A set of behaviour models (TLA+ specifications, a discrete-event simulation and randomized fault injection) for **[FreeUnit](https://github.com/freeunitorg/freeunit)** (the high-performance, multi-threaded C application server and community LTS fork of NGINX Unit).

📖 **Online Documentation**: [https://andypost.github.io/freeunit-model/](https://andypost.github.io/freeunit-model/)  
📰 **Announcement Article**: [Formal Model Announcement](https://andypost.github.io/freeunit-model/blog/announcing-freeunit-model/)  
🤖 **Machine/LLM Index**: [`llms.txt`](https://andypost.github.io/freeunit-model/llms.txt)  
📍 **Project State**: [releases, open pull requests, checks](https://andypost.github.io/freeunit-model/state/), updated by a script  
🗺️ **Strategic Roadmap**: [Strategic Roadmap Chapter](https://andypost.github.io/freeunit-model/roadmap/)

---

## Architecture Overview

FreeUnit processes HTTP traffic across decoupled process boundaries using a multi-threaded router and worker process pool communicating over a dual-channel IPC mechanism:

```mermaid
flowchart TD
    subgraph Clients["1. Inbound Client Traffic"]
        C1["Client 1 (HTTP/1.1)"]
        C2["Client 2 (HTTP/1.1 keep-alive)"]
        C3["Client K (WebSocket / TLS)"]
    end

    subgraph Kernel["2. Linux Kernel Network Stack"]
        Listener["Kernel Listener (*:8080)<br/>EPOLLEXCLUSIVE Accept Distribution"]
    end

    subgraph Router["3. Router Data Plane (Multi-Threaded)"]
        direction TB
        RE["Router Engines (0 .. N)<br/>nxt_event_engine_t Event Loop"]
    end

    subgraph IPC["4. Dual-Channel IPC Subsystem"]
        direction LR
        SHM[("Shared Memory Pool<br/>16 KiB Chunks / mmaps")]
        Queue["App Queue Ring Buffer<br/>Lockless nxt_app_queue_t (&le; 31B)"]
        Socket["Unix Datagram Sockets<br/>Doorbells &amp; Control Messages"]
    end

    subgraph Workers["5. Application Worker Pool (libunit)"]
        direction LR
        W1["Worker 1 (PHP)"]
        W2["Worker 2 (Python)"]
        WM["Worker M (Go / Wasm)"]
    end

    C1 & C2 & C3 -->|"(1) Connect"| Listener
    Listener -->|"(2) EPOLLEXCLUSIVE Wake"| RE
    RE -->|"(3a) Buffer Payload"| SHM
    RE -->|"(3b) Enqueue Req"| Queue
    RE -->|"(3c) Ring Doorbell"| Socket
    Socket -.->|"(4a) Wake Signal"| W1 & W2 & WM
    Queue -->|"(4b) FIFO Drain"| W1 & W2 & WM
    SHM <-->|"(4c) Read Req / Write Resp"| W1 & W2 & WM
    W1 & W2 & WM -->|"(5) Completion Signal"| Socket
    Socket -->|"(6) Response Ready"| RE
    RE -->|"(7) Stream to Client"| C1 & C2 & C3

    classDef blue fill:#172554,stroke:#3b82f6,stroke-width:2px,color:#bfdbfe;
    classDef yellow fill:#451a03,stroke:#f59e0b,stroke-width:2px,color:#fde68a;
    classDef green fill:#064e3b,stroke:#10b981,stroke-width:2px,color:#a7f3d0;
    class RE blue;
    class Queue,Socket,SHM yellow;
    class W1,W2,WM green;
```

### End-to-End Request Lifecycle & Event Ordering

```mermaid
sequenceDiagram
    autonumber
    actor Client as Inbound Client
    participant Listener as Kernel Listener (*:8080)
    participant Router as Router Engine (nxt_event_engine_t)
    participant SHM as Shared Memory Pool
    participant Queue as App Queue (Ring Buffer)
    participant Socket as Unix Datagram Socket
    participant Worker as Worker Process (libunit)

    Client->>Listener: 1. TCP Connection & TLS Handshake
    Listener->>Router: 2. EPOLLEXCLUSIVE Accept (single engine woken)
    Router->>SHM: 3a. Allocate Chunk & Store Request Body
    Router->>Queue: 3b. Enqueue Request Descriptor (<= 31B)
    Router->>Socket: 3c. Send READ_QUEUE Doorbell Datagram
    Socket-->>Worker: 4a. poll() wakes on Private Socket
    rect rgb(30, 41, 59)
        Note over Worker: Barrier: Drain Queue Before Socket Fallback
        Worker->>Queue: 4b. Dequeue Request Descriptor (FIFO order)
        Worker->>SHM: 4c. Read Request Payload
        Worker->>Worker: 4d. Execute Application SAPI Handler (PHP/Python/Go)
        Worker->>SHM: 4e. Write Response Body
    end
    Worker->>Socket: 5. DATA message per application write (header+piggyback first, empty last=1 at the end)
    Socket->>Router: 6. Response Ready Handler (header parsed once, compression decided)
    Router->>Client: 7a. Header once, then each body part
    Router->>SHM: 7b. Release chunk after the client write
```

---

## Components

### 1. AST Schema Extractor & C Types (`c_types.py`, `ast_extractor.py`)
- Extracts wire protocol constants, enums, structs, bitfields, and port message handlers directly from FreeUnit C source files using `tree-sitter-c`.
- Provides bit-level `ctypes.Structure` definitions matching the Linux x86_64 ABI bit-for-bit:
  - `nxt_port_msg_t` (16 bytes, align 4)
  - `nxt_port_mmap_msg_t` (12 bytes, align 4)
  - `nxt_app_queue_item_t` (36 bytes: 1B size + 31B data + 4B tracking)
  - `nxt_unit_request_t` (96 bytes, align 8)
  - `nxt_unit_response_t` (24 bytes, align 8)
  - `nxt_unit_field_t` (16 bytes, align 4 with bitfields)

### 2. Model A: Discrete-Event Behavioral Simulation (`unit_model.engine`)
- **Deterministic Virtual Clock**: `SimEventLoop` with nanosecond-resolution priority event scheduling.
- **Listener Subsystem**: Kernel accept distribution (`EPOLLEXCLUSIVE`), TLS handshakes, deferred connection release timers.
- **Router Engine**: Multi-engine thread affinity, RPC stream lifecycle, dual-channel dispatch (queue vs. socket fallback).
- **Dual-Channel IPC**:
  - `AppQueue`: Lockless circular ring buffer with atomic `notified` cmp-set flag.
  - `UnixSocketPair`: Bidirectional datagram sockets with `SCM_RIGHTS` fd passing semantics.
  - `SharedMemoryPool`: 16 KiB chunk allocator with `mmaps->mutex` synchronization and Out-Of-Shared-Memory (OOSM) backpressure.
- **Worker Runtime (`libunit`)**: Sequential event loop, queue drain barriers before socket polling, the response path message by message as `nxt_unit.c` sends it (header + piggyback, one message per write, empty last message; plain/shared memory choice; OOSM wait for `SHM_ACK` or plain fallback), and detached completion.
- **Framework Adapters**: State reset simulation for WordPress, Drupal, Symfony, Laravel Octane, and Yii3, with documented (assumed, not measured) response size and write-pattern profiles.
- **PR 452 Schedules**: Synthetic internal HTTP requests, capacity isolation, and timeout tracking.

### 3. Model B: Adversarial Invariant Verification (`unit_model.analyzer`)
- **Adversarial Timing Interleaver**: Jitters arrival order between Unix datagram sockets and shared-memory queue descriptors to expose race conditions (e.g. issues #573, #597).
- **Chaos Fault Injection**: Injects worker `SIGKILL` mid-transfer (issue #195), shared-memory exhaustion (OOSM), and connection resets.
- **Invariant Checker**: Checks 6 safety and liveness invariants:
  1. `INV-1-HEADER-ONCE`: The response header reaches the client once and before any body byte; body parts follow in message order.
  2. `INV-2-NO-UAF`: Worker process death never leaves dangling references or double-frees.
  3. `INV-3-NO-LEAK`: Every shared-memory chunk allocated is released back to the pool.
  4. `INV-4-PROGRESS`: Deadlock-free; every submitted request finishes or fails cleanly.
  5. `INV-5-FSM-SAFETY`: HTTP connection states transition strictly along valid lifecycle paths.
  6. `INV-6-ISOLATION`: Application worker state does not leak across consecutive requests.

---

## Principles

[PRINCIPLES.md](PRINCIPLES.md) says what a model is for and when to trust its
result.

## TLA+ models

The [formal verification guide](formal/README.md) shows how to run TLC on
the application queue, queue counters and the full router–worker round trip.

## Quickstart

### Installation

Requires Python 3.10+ and [`uv`](https://github.com/astral-sh/uv):

```bash
# Clone the repository
git clone https://github.com/andypost/freeunit-model.git
cd freeunit-model

# Install editable package with test and verification dependencies
uv pip install -e ".[test]"
```

Or run directly without installing using `uv run`:

```bash
uv run --with pytest pytest -v
```

### Running Tests

```bash
pytest -v
```

The regression suite verifies core invariants across dual-channel message inversion, response framing as `libunit` does it, worker crashes, OOSM recovery, framework state isolation, WebSocket framing, TLS session resumption and shutdown, epoll edge-triggered FSM, doorbell bounds, and scheduled synthetic runs. Modules that describe proposals rather than FreeUnit master (HTTP/2, which is in open FreeUnit pull requests; TLS 0-RTT early data; K1 baton pass; K2 framing; lock-free SHM slabs) are marked as such in the docs.

The model is checked against FreeUnit master `f4c3d9de91e0657464e5ea6eb2fbcd3986386738`; see `docs/models/` for the file:line references.

---

## CLI Usage

The package provides the `unit-model` CLI command (or `python3 -m unit_model.cli`):

### 1. Discrete-Event Simulation
Simulate $N$ requests processed across $M$ workers:

```bash
unit-model simulate --requests 50 --workers 4 --engines 2
```

### 2. Invariant Verification
Run the state-space explorer over randomized timing schedules:

```bash
# Standard invariant verification
unit-model verify --seed 42

# Adversarial chaos verification (with worker crashes & OOSM fault injection)
unit-model verify --chaos --seed 42
```

### 3. Doorbell Coalescing & Response Framing
Evaluate the producer-side doorbell coalescing that is in master and print how many port messages master's `libunit` sends per response (K2 single-buffer framing is a proposal, not master):

```bash
unit-model benchmark-optimizations
```

Output:
```text
======================================================================
FreeUnit Optimization & Robustness Evaluation
======================================================================
1. K1 Herd Elimination (1,000 enqueued items):
   - Baseline doorbells (wake-ups):  1000
   - Optimized K1 doorbells:          1
   => Wake-up reduction:              99.9% fewer IPC context switches!

2. Single-Worker Doorbell Coalescing (depth_bound=1, 10-item burst):
   ...

3. Response framing in FreeUnit master (one message per application write):
   - echo 'Hello' (fits the header buffer):   2 messages (header+piggyback, empty last)
   - 50 KiB page in 4 KiB flushes:           15 messages (header alone, 13 writes, empty last)
   - K2 single-buffer framing is a proposal; it is not in master.
======================================================================
```

### 4. K1 Doorbell Bound (proposal)
Compute the herd bound $\le \min(\text{burst}, W)$ and check it on a set of interleavings of the model:

```bash
python3 -m unit_model.cli prove-k1 --workers 4 --permutations 5
```

### 5. Lock-Free Per-Engine SHM Slabs Benchmark
Benchmark concurrent lock-free allocation/deallocation across router engines with 0 global mutex acquisitions:

```bash
python3 -m unit_model.cli lockfree-shm --engines 4 --threads 8 --ops 100
```

### 6. Telemetry Replay & C Litmus Test Generation
Replay production OpenTelemetry spans or USDT traces, detect anomalies, and synthesize standalone C reproduction tests:

```bash
python3 -m unit_model.cli replay --emit-litmus [--trace /path/to/trace.json]
```

### 7. Differential Conformance Runner
Run differential conformance assertions between Model A and live FreeUnit:

```bash
python3 -m unit_model.cli conformance [--url http://127.0.0.1:8080]
```

### 8. C AST Schema Extraction
Extract and validate struct layouts against the C compiler (requires `tree-sitter` and `tree-sitter-c`):

```bash
# Using uv for automatic tree-sitter environment
uv run --with tree-sitter --with tree-sitter-c python3 -m unit_model.cli schema [--src /path/to/unit]
```

### Compare the Message Rules of Two FreeUnit Refs

```bash
python3 -m unit_model.cli compare-refs 1.37.3 origin/master --src /path/to/freeunit
```

See [Model C](docs/models/model-c-rulebook.md).

---

## Python API Example

```python
from unit_model.engine import (
    SimEventLoop,
    SharedMemoryPool,
    Listener,
    Router,
    AppWorker,
    AppQueue,
    UnixSocketPair,
)
from unit_model.c_types import UnitRequest, UnitResponse

# 1. Initialize event loop and subsystems
loop = SimEventLoop()
shm = SharedMemoryPool(loop, max_segments=8)
listener = Listener(loop, num_engines=1)
router = Router(loop, listener, shm, num_engines=1)

# 2. Register worker
queue = AppQueue(loop)
sock = UnixSocketPair(loop, name="worker_100_sock")
worker = AppWorker(loop, worker_id=100, app_id="web", app_queue=queue, socket_pair=sock, shm_pool=shm)
router.register_worker("web", 100, queue, sock)
worker.on_send_response_to_router = router.on_worker_response_msg
worker.handler = lambda req: UnitResponse(status=200, content=b"Hello from Model!")  # 2 port messages: header+piggyback, empty last

# 3. Dispatch simulated request
conn = listener.accept_client("192.168.1.10")
req = UnitRequest(method="GET", version="HTTP/1.1", remote="192.168.1.10", path="/")
router.on_listener_request(0, conn, req, app_id="web")

# 4. Advance virtual time
steps = loop.run_until_idle()
print(f"Executed {steps} steps in {loop.now()} simulated nanoseconds.")
```

---

## License

Apache License 2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE) for details.
