"""Router Data Plane Subsystem (nxt_router.c, nxt_http_route.c, nxt_port_rpc.c).

Models:
- N router event engines with thread-isolated event dispatchers.
- Routing decision chains: 'pass' (to app), 'return' (immediate), 'share' (static).
- RPC lvlhsh stream registry: tracks active streams, reply ports, and in-flight responses.
- Dual-channel message dispatch: App Queue (<=31B) vs Socket fallback + Shared Memory chunks.
- Response handling as nxt_router_response_ready_handler does it
  (src/nxt_router.c:6568-6938 at FreeUnit master 944a356d5; 6437-6764 at 42251f7c):
  the first DATA message carries the header, which is parsed, then the
  compression decision is made (nxt_http_comp_check_acceptable,
  nxt_http_comp_apply_compression) and the header is sent to the client once;
  the piggyback content of that message and every later message are body
  parts; the message with the last flag appends the end-of-response buffer.
  Chunk release: a header chunk with no piggyback content is released right
  after the parse; a chunk that carries body is released when the client
  write completes (nxt_port_mmap_buf_completion).  Request chunks are released
  by the worker, not by the router.  The exception is a request that a dead
  worker never took: see on_worker_death().
"""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum, auto
from typing import Any, Callable, Dict, List, Optional, Tuple

from unit_model.c_types import (
    NXT_APP_ACK_TIMEOUT_MS,
    HttpHeaderField,
    MmapMsg,
    PORT_MMAP_CHUNK_SIZE,
    PortMsg,
    PortMsgFlag,
    PortMsgType,
    QueueItem,
    UnitRequest,
    UnitResponse,
)
from unit_model.engine.event_loop import ScheduledEvent, SimEventLoop
from unit_model.engine.ipc_queue import AppQueue
from unit_model.engine.ipc_socket import UnixSocketPair
from unit_model.engine.listener import Connection, Listener
from unit_model.engine.shm_pool import SharedMemoryPool


class RouteAction(Enum):
    PASS = auto()
    RETURN = auto()
    SHARE = auto()
    PROXY = auto()


@dataclass
class RpcStream:
    stream_id: int
    engine_id: int
    conn: Connection
    request: UnitRequest
    app_id: str
    target_worker_id: Optional[int] = None
    headers_acked: bool = False
    header_sent: bool = False
    status: int = 0
    coding: Optional[str] = None       # the compression decision, made once
    body_bytes: int = 0
    messages: int = 0
    # The application queue and slot of the request's item, for the
    # still-queued check of the acknowledgement timer.
    queue: Optional[AppQueue] = None
    cookie: int = -1
    ack_expiries: int = 0
    # The armed acknowledgement timer (r->timer), None when disarmed.
    ack_timer: Optional[ScheduledEvent] = None
    # The request buffer, kept to send the request again.
    mmsg: Optional[MmapMsg] = None


@dataclass
class RouterEngine:
    engine_id: int
    active_streams: Dict[int, RpcStream] = field(default_factory=dict)


class Router:
    """Simulated FreeUnit Router Data Plane."""

    def __init__(
        self,
        loop: SimEventLoop,
        listener: Listener,
        shm_pool: SharedMemoryPool,
        num_engines: int = 2,
    ):
        self.loop = loop
        self.listener = listener
        self.shm_pool = shm_pool
        self.num_engines = num_engines
        self.engines: List[RouterEngine] = [RouterEngine(engine_id=i) for i in range(num_engines)]
        self.next_stream_id: int = 1000

        # Hook listener to router dispatch
        self.listener.on_request_ready = self.on_listener_request

        # Worker registrations: app_id -> List[(worker_id, app_queue, socket_pair)]
        self.workers: Dict[str, List[Tuple[int, AppQueue, UnixSocketPair]]] = {}
        self.worker_rr_index: Dict[str, int] = {}
        # Requests retracted when the last process of an application died,
        # waiting for the replacement (app->requeue_req, src/nxt_router.c:
        # 8387-8445 and 8543-8600 at FreeUnit master 944a356d5).
        self.requeue_req: Dict[str, List[Tuple[RpcStream, MmapMsg]]] = {}
        # Starts a replacement process for an application.  None: the model
        # cannot start one, which master handles as a failed start (the
        # parked requests are answered 503).
        self.on_start_process: Optional[Callable[[str], None]] = None
        # app_id -> number of targets (app->targets_count, src/nxt_router.c:3635
        # at FreeUnit master f87172a9f).  An app without "targets" has one
        # target, index 0.  See on_listener_request().
        self.app_targets: Dict[str, int] = {}
        # app_id -> app->threads (src/nxt_router.c:3627, 9368 at master
        # 944a356d5).
        self.app_threads: Dict[str, int] = {}

    def set_app_threads(self, app_id: str, threads: int) -> None:
        """Set app->threads (default 1): the contexts in each process."""
        self.app_threads[app_id] = threads

    def depth_bound(self, app_id: str) -> int:
        """The doorbell bound that the router passes to send_bound().

        nxt_router_app_prepare_request() (src/nxt_router.c:9365-9389 at
        FreeUnit master 944a356d5) takes max(processes * threads,
        port_hash_count): each registered context reads the shared queue.
        port_hash_count counts the main port of each process and each
        context port that the router registered (comment at :9376-9386).
        In the model every worker is one process with app_threads contexts,
        one port for each context, so port_hash_count is workers * threads.

        The model gives each worker its own AppQueue, where master has one
        queue for the application behind its shared port
        (NXT_SHARED_PORT_ID).  The bound is computed as master does, so a
        queue here can get more doorbells than its single reader needs; an
        extra doorbell is harmless (src/nxt_app_queue.h:66-73).
        """
        workers = len(self.workers.get(app_id, ()))
        threads = max(1, self.app_threads.get(app_id, 1))
        port_hash_count = workers * threads
        return max(max(workers, 1) * threads, port_hash_count)

    def set_app_targets(self, app_id: str, count: int) -> None:
        """Set how many targets an application has (default 1)."""
        self.app_targets[app_id] = count

    def register_worker(
        self,
        app_id: str,
        worker_id: int,
        app_queue: AppQueue,
        socket_pair: UnixSocketPair,
    ) -> None:
        """Register an application worker process with the router."""
        if app_id not in self.workers:
            self.workers[app_id] = []
            self.worker_rr_index[app_id] = 0
        self.workers[app_id].append((worker_id, app_queue, socket_pair))
        self.loop.record_trace("router", "worker_registered", app_id=app_id, worker_id=worker_id)

        # nxt_router_app_port_ready() posts every parked request to its own
        # engine and sends it again from its own buffer (src/nxt_router.c:
        # 8615-8650 at master 944a356d5).
        for rpc, mmsg in self.requeue_req.pop(app_id, []):
            if rpc.stream_id not in self.engines[rpc.engine_id].active_streams:
                continue
            self.loop.record_trace(
                f"engine_{rpc.engine_id}", "requeued_request_sent", stream=rpc.stream_id
            )
            self._dispatch_to_app(rpc, mmsg=mmsg)

    def on_worker_death(self, worker_id: int) -> None:
        """A worker process is gone (SIGCHLD in main, REMOVE_PID to the router).

        nxt_port_rpc_remove_peer() fails every stream the dead process had
        taken: a 503 if the header is unsent, else the connection closes
        (nxt_http_request_error).  In master the request queue is shared by
        the processes of an application, so items the dead process had not
        taken are taken by the others; the model has one queue per worker
        and re-dispatches those items to the remaining workers.

        The router keeps the request buffer until the request ends
        (req_rpc_data->msg_info.buf, src/nxt_router.c:9286 at master
        f87172a9f).  An item that was not taken goes out again from that same
        buffer (nxt_router_app_resend(), src/nxt_router.c:8712, 8743-8744).
        When the last process dies, master (commit d7b8e49,
        nxt_router_app_port_close(), src/nxt_router.c:8387-8445 at master
        944a356d5) reserves one replacement process and retracts each
        request that waits for an acknowledgement.  A request whose retract
        wins (the dead process never claimed it) is parked in
        app->requeue_req and sent again when the replacement registers
        (register_worker()).  A request the dead process claimed is answered
        503 and not run again.  The model starts the replacement through
        on_start_process.  Without that hook no process can start, which
        master treats as a failed start: the parked requests are answered
        503, and nxt_router_msg_cancel() (src/nxt_router.c:1481-1509)
        frees the chunks of each retracted buffer.
        """
        for app_id, worker_list in self.workers.items():
            entry = next((w for w in worker_list if w[0] == worker_id), None)
            if entry is None:
                continue
            _, app_queue, _ = entry
            worker_list.remove(entry)
            if worker_list:
                self.worker_rr_index[app_id] %= len(worker_list)
            else:
                self.worker_rr_index[app_id] = 0
            self.loop.record_trace("router", "worker_removed", app_id=app_id, worker_id=worker_id)

            # The queued items keep their request buffers (msg_info.buf).
            pending_items: Dict[int, MmapMsg] = {}
            while not app_queue.is_empty():
                item = app_queue.recv()
                if item is not None and len(item.data) >= 16:
                    pending_items[item.tracking] = MmapMsg.from_bytes(item.data[4:16])

            last = not worker_list and self.on_start_process is not None
            parked = False
            for engine in self.engines:
                for rpc in list(engine.active_streams.values()):
                    if rpc.target_worker_id != worker_id:
                        continue
                    if last and rpc.stream_id in pending_items and not rpc.headers_acked:
                        # The retract wins: park the request for the
                        # replacement (nxt_router_app_requeue_handler()).
                        self.requeue_req.setdefault(app_id, []).append(
                            (rpc, pending_items[rpc.stream_id])
                        )
                        rpc.queue, rpc.cookie = None, -1
                        parked = True
                        self.loop.record_trace(
                            f"engine_{rpc.engine_id}", "requeued_after_last_death",
                            stream=rpc.stream_id,
                        )
                        continue
                    if rpc.stream_id in pending_items and not rpc.headers_acked:
                        # Not taken yet: re-dispatch (the shared queue in master).
                        self.loop.record_trace(
                            f"engine_{rpc.engine_id}", "redispatch_after_worker_death",
                            stream=rpc.stream_id,
                        )
                        self._dispatch_to_app(rpc, mmsg=pending_items[rpc.stream_id])
                        continue
                    self.loop.record_trace(
                        f"engine_{rpc.engine_id}", "rpc_peer_removed", stream=rpc.stream_id
                    )
                    self._fail_stream(rpc, 503)

            if parked:
                # The reserved slot is started once every engine has decided.
                self.loop.record_trace("router", "replacement_process_started", app_id=app_id)
                self.on_start_process(app_id)

    def on_listener_request(
        self,
        engine_id: int,
        conn: Connection,
        req: UnitRequest,
        action: RouteAction = RouteAction.PASS,
        app_id: str = "default_app",
    ) -> None:
        """Called when listener parses an HTTP request.

        A connection has one request at a time (h1p->request on master).  A
        request for a connection whose request is in progress waits; the
        listener starts it when that request ends (Listener.wait_for_turn).
        """
        if conn.request_in_progress:
            self.listener.wait_for_turn(
                conn, lambda: self.on_listener_request(engine_id, conn, req, action, app_id)
            )
            return
        conn.request_in_progress = True
        engine = self.engines[engine_id]
        stream_id = self.next_stream_id
        self.next_stream_id += 1

        rpc = RpcStream(
            stream_id=stream_id,
            engine_id=engine_id,
            conn=conn,
            request=req,
            app_id=app_id,
        )
        engine.active_streams[stream_id] = rpc

        self.loop.record_trace(
            f"engine_{engine_id}",
            "route_dispatch",
            stream=stream_id,
            route_action=action.name,
            path=req.path,
        )

        if action == RouteAction.RETURN:
            # Immediate synthetic response
            resp = UnitResponse(status=200, content=b"Direct Return")
            self.listener.send_http_response(conn, resp, stream=stream_id)
            del engine.active_streams[stream_id]
            return

        if action == RouteAction.PASS:
            if req.app_target >= self.app_targets.get(app_id, 1):
                # A target the application does not have.  Read at FreeUnit
                # master f87172a9f: nxt_router_application_init() returns
                # NXT_DECLINED when the name is not in app->targets
                # (src/nxt_router.c:4508-4515), and nxt_http_pass_query()
                # answers NXT_DECLINED with nxt_http_request_error(404)
                # (src/nxt_http_route.c:1488-1493).  No request goes to the
                # application.  Master looks the target up by name; the
                # model uses the index in req.app_target.
                self.loop.record_trace(
                    f"engine_{engine_id}",
                    "target_not_found_404",
                    stream=stream_id,
                    app_id=app_id,
                    app_target=req.app_target,
                )
                self._fail_stream(rpc, 404)
                return
            self._dispatch_to_app(rpc)

    def _dispatch_to_app(self, rpc: RpcStream, mmsg: Optional[MmapMsg] = None) -> None:
        """Dispatches request via dual-channel IPC to an available worker.

        mmsg is the request buffer of a request that is sent again; it is
        reused, not allocated again.
        """
        worker_list = self.workers.get(rpc.app_id)
        if not worker_list:
            if mmsg is not None:
                # The retracted buffer is freed when the request ends.
                nchunks = max(1, -(-mmsg.size // PORT_MMAP_CHUNK_SIZE))
                self.shm_pool.free(mmsg.mmap_id, mmsg.chunk_id, nchunks)
            self.loop.record_trace(
                f"engine_{rpc.engine_id}",
                "app_not_found_503",
                stream=rpc.stream_id,
                app_id=rpc.app_id,
            )
            resp = UnitResponse(status=503, content=b"No workers available")
            self.listener.send_http_response(rpc.conn, resp, stream=rpc.stream_id)
            del self.engines[rpc.engine_id].active_streams[rpc.stream_id]
            return

        # Pick worker round-robin
        rr_idx = self.worker_rr_index[rpc.app_id]
        worker_id, app_queue, socket_pair = worker_list[rr_idx]
        self.worker_rr_index[rpc.app_id] = (rr_idx + 1) % len(worker_list)
        rpc.target_worker_id = worker_id

        if mmsg is not None:
            alloc = None
        else:
            # Serialize request
            req_bytes = rpc.request.serialize()

            # Allocate shared memory chunk
            alloc = self.shm_pool.allocate(len(req_bytes), req_bytes)
        if mmsg is None and alloc is None:
            # OOSM backpressure: drop or return 503
            self.loop.record_trace(
                f"engine_{rpc.engine_id}",
                "dispatch_failed_oosm",
                stream=rpc.stream_id,
            )
            resp = UnitResponse(status=503, content=b"Out of shared memory")
            self.listener.send_http_response(rpc.conn, resp, stream=rpc.stream_id)
            del self.engines[rpc.engine_id].active_streams[rpc.stream_id]
            return

        # The worker releases these chunks when it releases the request
        # (src/nxt_unit.c:2621-2627); the router does not touch them again.

        # Build nxt_port_mmap_msg_t
        mmap_msg = mmsg if mmsg is not None else self.shm_pool.to_mmap_msg(alloc)
        mmap_bytes = mmap_msg.to_bytes()
        rpc.mmsg = mmap_msg
        rpc.queue, rpc.cookie = None, -1

        # Build nxt_port_msg_t
        pmsg = PortMsg(
            stream=rpc.stream_id,
            pid=0,
            reply_port=rpc.engine_id,
            type=PortMsgType.REQ_HEADERS,
            last=True,
            mmap=True,
        )

        # Pack reply_port (4 bytes) + mmap_bytes (12 bytes) into queue payload (16 bytes <= 31 bytes)
        queue_payload = rpc.engine_id.to_bytes(4, "little") + mmap_bytes
        queue_ok, need_notify, cookie = app_queue.send_bound(
            queue_payload, tracking=rpc.stream_id,
            depth_bound=self.depth_bound(rpc.app_id),
        )

        if queue_ok:
            self.loop.record_trace(
                f"engine_{rpc.engine_id}",
                "dispatched_via_app_queue",
                stream=rpc.stream_id,
                worker=worker_id,
                need_notify=need_notify,
            )
            rpc.queue, rpc.cookie = app_queue, cookie
            if need_notify:
                # Send READ_QUEUE doorbell over the worker's socket.  This is
                # master's branch for a port that is not the shared one
                # (src/nxt_router.c:9414-9419).  The shared port's doorbell,
                # skipped while its socket is backlogged
                # (nxt_port_socket_doorbell(), src/nxt_port_socket.c:307,
                # 598-601), is not modeled: the model has no shared port.
                doorbell_msg = PortMsg(
                    stream=0,
                    pid=0,
                    reply_port=rpc.engine_id,
                    type=PortMsgType.READ_QUEUE,
                    last=True,
                )
                socket_pair.send_a_to_b(doorbell_msg)
        else:
            # Fallback directly to socket datagram
            self.loop.record_trace(
                f"engine_{rpc.engine_id}",
                "dispatched_via_socket_fallback",
                stream=rpc.stream_id,
                worker=worker_id,
            )
            socket_pair.send_a_to_b(pmsg, payload=mmap_bytes)
        self._arm_ack_timer(rpc)

    def _arm_ack_timer(self, rpc: RpcStream) -> None:
        """Arm the deadline of a request with no acknowledgement yet.

        Master arms it for every parked request (commit cea341c,
        nxt_router_app_ack_deadline(), src/nxt_router.c:1443-1454 at master
        944a356d5).  The model has no "limits": {"timeout"}, so the
        deadline is NXT_APP_ACK_TIMEOUT.
        """
        rpc.ack_expiries = 0
        self._schedule_ack_timer(rpc)

    def _schedule_ack_timer(self, rpc: RpcStream) -> None:
        """nxt_timer_add(): (re)arm r->timer.  One timer per request: an
        earlier one is replaced."""
        self._disarm_ack_timer(rpc)
        rpc.ack_timer = self.loop.schedule(
            NXT_APP_ACK_TIMEOUT_MS * 1_000_000,
            f"engine_{rpc.engine_id}",
            "app_ack_timer",
            lambda: self._ack_timeout(rpc),
        )

    def _disarm_ack_timer(self, rpc: RpcStream) -> None:
        """nxt_timer_disable(): the timer does not fire.

        Master disables r->timer when the acknowledgement arrives and
        "limits": {"timeout"} is 0 (nxt_router_req_headers_ack_handler(),
        src/nxt_router.c:7049-7056 at master 944a356d5).  The request end
        removes it too.  The cancelled event leaves the loop, so a finished
        run does not advance the clock to the deadline.
        """
        if rpc.ack_timer is not None:
            rpc.ack_timer.cancelled = True
            rpc.ack_timer = None

    def _ack_timeout(self, rpc: RpcStream) -> None:
        """nxt_router_app_timeout() with "timeout": 0 (src/nxt_router.c:
        9880-9990 at master 944a356d5).

        The acknowledgement disarms the timer.  A request still in the queue
        waits for capacity: the timer is armed again.  A request that a
        worker took and did not acknowledge gets an alert at the first
        expiry and 503 at the second.
        """
        rpc.ack_timer = None
        engine = self.engines[rpc.engine_id]
        if engine.active_streams.get(rpc.stream_id) is not rpc or rpc.headers_acked:
            return
        queued = rpc.queue is not None and rpc.queue.queued(rpc.cookie, rpc.stream_id)
        parked = any(r is rpc for r, _ in self.requeue_req.get(rpc.app_id, []))
        if queued or parked:
            self._schedule_ack_timer(rpc)
            return
        rpc.ack_expiries += 1
        if rpc.ack_expiries == 1:
            self.loop.record_trace(
                f"engine_{rpc.engine_id}", "app_ack_timeout_alert", stream=rpc.stream_id
            )
            self._schedule_ack_timer(rpc)
            return
        self.loop.record_trace(
            f"engine_{rpc.engine_id}", "app_ack_timeout_503", stream=rpc.stream_id
        )
        self._fail_stream(rpc, 503)

    def on_worker_response_msg(
        self,
        engine_id: int,
        pmsg: PortMsg,
        payload: bytes,
        worker_id: int,
    ) -> None:
        """Handle one port message from an app worker."""
        engine = self.engines[engine_id]

        if pmsg.type == PortMsgType.OOSM:
            # nxt_router_oosm_handler: ack at once if a chunk is already free.
            self.loop.record_trace(f"engine_{engine_id}", "oosm_received", worker=worker_id)
            self.shm_pool.router_oosm_handler()
            return

        rpc = engine.active_streams.get(pmsg.stream)

        if pmsg.type == PortMsgType.REQ_HEADERS_ACK:
            if rpc is not None:
                rpc.headers_acked = True
                self._disarm_ack_timer(rpc)
                self.loop.record_trace(
                    f"engine_{engine_id}",
                    "headers_ack_received",
                    stream=pmsg.stream,
                )
            return

        if pmsg.type not in (PortMsgType.DATA, PortMsgType.RPC_ERROR, PortMsgType.DETACHED):
            return

        mmsg: Optional[MmapMsg] = None
        data = b""
        if pmsg.mmap and len(payload) >= 12:
            mmsg = MmapMsg.from_bytes(payload[:12])
            data = self.shm_pool.get_data(mmsg.mmap_id, mmsg.chunk_id, mmsg.size) or b""
        else:
            data = payload

        def release_chunks() -> None:
            # nxt_port_mmap_buf_completion: the chunks the message named.
            if mmsg is not None:
                n = (mmsg.size + 16383) // 16384
                self.shm_pool.free(mmsg.mmap_id, mmsg.chunk_id, n)

        if rpc is None:
            # A request the router gave up on (src/nxt_router.c:6463-6479):
            # the buffer is completed by the port and nothing is answered.
            self.loop.record_trace(
                f"engine_{engine_id}",
                "response_for_unknown_stream",
                stream=pmsg.stream,
                msg_type=pmsg.type,
                last=pmsg.last,
            )
            release_chunks()
            return

        if pmsg.type == PortMsgType.DETACHED:
            return

        rpc.messages += 1
        conn = rpc.conn
        if rpc.conn.closing:
            # r->error: nothing more goes to the client; the chunk is
            # released and the stream is unlinked (src/nxt_router.c:6481-6484).
            release_chunks()
            self._disarm_ack_timer(rpc)
            del engine.active_streams[pmsg.stream]
            self.loop.record_trace(f"engine_{engine_id}", "stream_dropped_conn_closed", stream=pmsg.stream)
            return

        if pmsg.type == PortMsgType.RPC_ERROR:
            # nxt_unit_request_done() with an error sends RPC_ERROR
            # (src/nxt_unit.c:5065-5066); nxt_router_response_error_handler()
            # answers 503 (src/nxt_router.c:7085-7107 at master f87172a9f).
            release_chunks()
            self._fail_stream(rpc, 503)
            return

        if not rpc.header_sent:
            # nxt_router_response_header_parse on the first message.
            try:
                parsed = UnitResponse.deserialize(data)
            except Exception:
                release_chunks()
                self._fail_stream(rpc, 503)
                return
            rpc.header_sent = True
            rpc.status = parsed.status

            # Compression is decided here, once, before the header goes out
            # (src/nxt_router.c:6569-6586).  The model has no compressor
            # configured, so the decision is always "identity".
            rpc.coding = "identity"
            self.loop.record_trace(
                f"engine_{engine_id}",
                "compression_negotiated",
                stream=pmsg.stream,
                coding=rpc.coding,
            )

            header = UnitResponse(status=parsed.status, headers=parsed.headers,
                                  content=b"", content_length=parsed.content_length)
            self.listener.send_http_header(conn, header, stream=pmsg.stream)
            body = parsed.content
            if not body:
                # The header buffer is empty after the parse: completed through
                # the fast work queue, before any body part (src/nxt_router.c:6543-6555).
                release_chunks()
                if pmsg.last:
                    # The last buffer was chained behind the header, so the
                    # client response ends here (src/nxt_router.c:6626-6636
                    # and 6820 at master f87172a9f).
                    self.listener.send_http_body(conn, b"", last=True, stream=pmsg.stream)
                    self._finish_stream(rpc)
                else:
                    self.loop.record_trace(f"engine_{engine_id}", "response_header_only_msg", stream=pmsg.stream)
                return
            # The piggyback part goes through the compressor like the parts
            # that follow it (src/nxt_router.c:6589-6610).
            rpc.body_bytes += len(body)
            self.listener.send_http_body(
                conn, body, last=pmsg.last, stream=pmsg.stream, on_done=release_chunks
            )
            if pmsg.last:
                self._finish_stream(rpc)
            return

        # Streaming: every later message is a body part (src/nxt_router.c:6512-6540).
        if data:
            rpc.body_bytes += len(data)
            self.listener.send_http_body(
                conn, data, last=pmsg.last, stream=pmsg.stream, on_done=release_chunks
            )
        elif pmsg.last:
            # The empty last message: nxt_http_buf_last(r) ends the body.
            self.listener.send_http_body(conn, b"", last=True, stream=pmsg.stream)
        if pmsg.last:
            self._finish_stream(rpc)

    def _finish_stream(self, rpc: RpcStream) -> None:
        """The last message unlinks the stream (nxt_request_rpc_data_unlink)."""
        engine = self.engines[rpc.engine_id]
        self._disarm_ack_timer(rpc)
        engine.active_streams.pop(rpc.stream_id, None)
        self.loop.record_trace(
            f"engine_{rpc.engine_id}",
            "stream_completed",
            stream=rpc.stream_id,
            messages=rpc.messages,
            body_bytes=rpc.body_bytes,
            coding=rpc.coding,
        )

    def _fail_stream(self, rpc: RpcStream, status: int) -> None:
        """nxt_http_request_error: a 503 if the header is unsent, else the
        connection closes with a truncated response (src/nxt_router.c:6676)."""
        engine = self.engines[rpc.engine_id]
        if not rpc.header_sent:
            resp = UnitResponse(status=status, content=b"")
            self.listener.send_http_response(rpc.conn, resp, stream=rpc.stream_id)
        else:
            self.listener.close_connection(rpc.conn)
        self._disarm_ack_timer(rpc)
        engine.active_streams.pop(rpc.stream_id, None)
        self.loop.record_trace(
            f"engine_{rpc.engine_id}", "stream_failed", stream=rpc.stream_id, status=status
        )
