"""Pipelined HTTP/1 requests on one connection.

On FreeUnit master f87172a9f a connection has one request at a time.  The
request ends when its last buffer is written: the completion handler
nxt_http_request_done() (src/nxt_http_request.c:1206-1214) calls
nxt_http_request_close_handler(), which calls the protocol close handler
nxt_h1p_request_close() (src/nxt_http_request.c:1289,
src/nxt_h1proto.c:2629).  With keep-alive it calls nxt_h1p_keepalive()
(src/nxt_h1proto.c:2658).  If the input buffer holds more bytes, that
function logs "h1p pipelining" and starts the next request with
nxt_h1p_conn_request_init() (src/nxt_h1proto.c:2814-2830).  Without
keep-alive the connection shuts down (src/nxt_h1proto.c:2660-2663), and the
bytes in the input buffer go with it.
"""

from unit_model.analyzer import InvariantChecker
from unit_model.c_types import UnitRequest, UnitResponse
from unit_model.engine import (
    AppQueue,
    AppWorker,
    Listener,
    Router,
    SharedMemoryPool,
    SimEventLoop,
    UnixSocketPair,
)


def _setup(statuses, num_engines=1):
    """One worker per status; each answers its status with the request target."""
    loop = SimEventLoop()
    shm = SharedMemoryPool(loop, max_segments=4)
    listener = Listener(loop, num_engines=num_engines)
    router = Router(loop, listener, shm, num_engines=num_engines)
    workers = []
    for wid, status in enumerate(statuses, start=1):
        q = AppQueue(loop)
        sock = UnixSocketPair(loop, name=f"w{wid}")
        w = AppWorker(loop, worker_id=wid, app_id="app", app_queue=q,
                      socket_pair=sock, shm_pool=shm)
        router.register_worker("app", wid, q, sock)
        w.on_send_response_to_router = router.on_worker_response_msg
        w.on_exit = router.on_worker_death
        w.handler = (lambda st: (lambda req: UnitResponse(
            status=st, content=req.target.encode())))(status)
        workers.append(w)
    done = []
    listener.on_response_complete = lambda c, r: done.append((r.status, bytes(r.content)))
    return loop, shm, listener, router, workers, done


def _req(path):
    return UnitRequest(target=path, path=path)


def _first_index(trace, action, **details):
    for i, rec in enumerate(trace):
        if rec.action == action and all(rec.details.get(k) == v for k, v in details.items()):
            return i
    raise AssertionError(f"no {action} {details} in trace")


def test_two_pipelined_requests_complete_in_order():
    """The reviewer's scenario: 201 /a and 202 /b on one connection."""
    loop, shm, listener, router, _, done = _setup([201, 202])
    conn = listener.accept_client()
    router.on_listener_request(conn.engine_id, conn, _req("/a"), app_id="app")
    router.on_listener_request(conn.engine_id, conn, _req("/b"), app_id="app")
    loop.run_until_idle()

    assert done == [(201, b"/a"), (202, b"/b")]
    trace = loop.get_trace()
    first_sent = _first_index(trace, "response_sent", conn_id=conn.conn_id, status=201)
    b_dispatch = _first_index(trace, "route_dispatch", path="/b")
    assert first_sent < b_dispatch
    assert _first_index(trace, "pipelined_request_waiting", conn_id=conn.conn_id) < first_sent
    assert first_sent < _first_index(trace, "pipelined_request_started", conn_id=conn.conn_id)
    assert InvariantChecker(shm).verify_trace(trace) == []


def test_three_pipelined_requests_keep_order_through_listener():
    """Three requests parsed by the listener on one connection."""
    loop, shm, listener, router, _, done = _setup([201, 202, 203])
    listener.on_request_ready = lambda e, c, r: router.on_listener_request(e, c, r, app_id="app")
    conn = listener.accept_client()
    for path in ("/1", "/2", "/3"):
        listener.submit_http_request(conn, _req(path))
    loop.run_until_idle()

    assert done == [(201, b"/1"), (202, b"/2"), (203, b"/3")]
    trace = loop.get_trace()
    # Each request is parsed only when the one before it has ended.
    parsed = [i for i, r in enumerate(trace) if r.action == "request_parsed"]
    sent = [i for i, r in enumerate(trace) if r.action == "response_sent"]
    assert len(parsed) == 3 and len(sent) == 3
    assert sent[0] < parsed[1] and sent[1] < parsed[2]
    assert [r.details["stream"] for r in trace if r.action == "request_parsed"] == [1, 2, 3]
    assert conn.requests_served == 3
    assert InvariantChecker(shm).verify_trace(trace) == []


def test_waiting_request_dropped_when_connection_closes():
    """The client goes away while the first request runs: the waiting one is dropped."""
    loop, shm, listener, router, workers, done = _setup([201, 202])
    conn = listener.accept_client()
    router.on_listener_request(conn.engine_id, conn, _req("/a"), app_id="app")
    router.on_listener_request(conn.engine_id, conn, _req("/b"), app_id="app")
    listener.close_connection(conn)
    loop.run_until_idle()

    assert done == []
    trace = loop.get_trace()
    actions = [r.action for r in trace]
    assert "pipelined_request_dropped" in actions
    assert _first_index(trace, "conn_closed", conn_id=conn.conn_id) <= \
        _first_index(trace, "pipelined_request_dropped", conn_id=conn.conn_id)
    # /b never reached the application.
    assert not any(r.action == "route_dispatch" and r.details.get("path") == "/b" for r in trace)
    assert sum(w.requests_handled for w in workers) == 1
    checker = InvariantChecker(shm)
    assert checker.verify_trace(trace) == []
    assert checker.check_shm_leak()


def test_waiting_request_dropped_when_response_fails_after_header():
    """nxt_http_request_error after the header closes the connection
    (keepalive = 0, src/nxt_h1proto.c:2622): the waiting request is dropped."""
    loop, shm, listener, router, workers, done = _setup([201, 202])
    conn = listener.accept_client()

    deliver = router.on_worker_response_msg
    failed = []

    def fail_after_header(engine_id, pmsg, payload, worker_id):
        deliver(engine_id, pmsg, payload, worker_id)
        rpc = router.engines[engine_id].active_streams.get(pmsg.stream)
        if rpc is not None and rpc.header_sent and not failed:
            failed.append(pmsg.stream)
            router._fail_stream(rpc, 502)

    for w in workers:
        w.on_send_response_to_router = fail_after_header

    big = lambda req: UnitResponse(status=201, content=b"x" * 40000)
    workers[0].handler = big
    workers[1].handler = big
    router.on_listener_request(conn.engine_id, conn, _req("/a"), app_id="app")
    router.on_listener_request(conn.engine_id, conn, _req("/b"), app_id="app")
    loop.run_until_idle()

    assert failed, "the response of /a was not failed after its header"
    assert done == []
    trace = loop.get_trace()
    assert _first_index(trace, "conn_closed", conn_id=conn.conn_id) <= \
        _first_index(trace, "pipelined_request_dropped", conn_id=conn.conn_id)
    assert not any(r.action == "route_dispatch" and r.details.get("path") == "/b" for r in trace)
    checker = InvariantChecker(shm)
    assert checker.verify_trace(trace) == []
    assert checker.check_shm_leak()


def test_requests_on_two_connections_still_overlap():
    """Serialization is per connection: two connections run at the same time."""
    loop, shm, listener, router, _, done = _setup([201, 202])
    c1 = listener.accept_client()
    c2 = listener.accept_client()
    router.on_listener_request(c1.engine_id, c1, _req("/a"), app_id="app")
    router.on_listener_request(c2.engine_id, c2, _req("/b"), app_id="app")
    loop.run_until_idle()

    assert sorted(done) == [(201, b"/a"), (202, b"/b")]
    trace = loop.get_trace()
    assert _first_index(trace, "route_dispatch", path="/b") < \
        _first_index(trace, "response_sent", conn_id=c1.conn_id)
    assert not any(r.action.startswith("pipelined_request") for r in trace)
    assert InvariantChecker(shm).verify_trace(trace) == []
