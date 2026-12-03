"""Verification Test: Request Path Limits (FreeUnit issue 923, 1.37.2).

Two limits that FreeUnit master has, read at master f87172a9f:

- A header name is at most 255 bytes on both sides of the port boundary.
  nxt_unit_field_t.name_length is a uint8_t (src/nxt_unit_field.h:27).
  The HTTP parser refuses a longer request name
  (NXT_HTTP_MAX_FIELD_NAME, src/nxt_http_parse.c:28, 578-579, 598-599).
  Each language module refuses a longer response name, and the status
  depends on the module (see the table in
  docs/verification/request-path-limits.md).
- A pass to a target that the application does not have is declined, and
  the request gets 404 (nxt_router_application_init(),
  src/nxt_router.c:4508-4515; nxt_http_pass_query(),
  src/nxt_http_route.c:1488-1493).

Each test also checks with the invariant checker that the stream ends and
no shared memory chunk leaks (INV-3, INV-4).
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pytest
from unit_model.c_types import (
    NXT_UNIT_FIELD_NAME_MAX,
    FieldNameTooLong,
    HttpHeaderField,
    UnitRequest,
    UnitResponse,
)
from unit_model.engine import (
    AppQueue,
    AppWorker,
    Listener,
    Router,
    SharedMemoryPool,
    SimEventLoop,
    UnixSocketPair,
)
from unit_model.analyzer import InvariantChecker


def make_request(app_target=0, headers=None):
    return UnitRequest(
        method="GET", version="HTTP/1.1", remote="127.0.0.1",
        local_addr="127.0.0.1", local_port="8080", tls=False,
        websocket_handshake=False, app_target=app_target,
        server_name="test.local", target="/", path="/", query="",
        headers=headers or [HttpHeaderField(name="Host", value="test.local")],
    )


def make_system(**worker_kw):
    loop = SimEventLoop()
    shm = SharedMemoryPool(loop, max_segments=4)
    listener = Listener(loop, num_engines=1)
    router = Router(loop, listener, shm, num_engines=1)
    q = AppQueue(loop)
    sock = UnixSocketPair(loop, name="worker_sock")
    worker = AppWorker(loop, worker_id=1, app_id="app", app_queue=q,
                       socket_pair=sock, shm_pool=shm, **worker_kw)
    router.register_worker("app", 1, q, sock)
    worker.on_send_response_to_router = router.on_worker_response_msg
    worker.on_exit = router.on_worker_death

    # The field names of every header that goes to a client.  The
    # connection drops its copy once the body is written.
    listener.sent_names = []
    send_header = listener.send_http_header

    def capture(conn, resp, stream=0):
        listener.sent_names.append([h.name for h in resp.headers])
        send_header(conn, resp, stream=stream)

    listener.send_http_header = capture
    return loop, shm, listener, router, worker


def client_statuses(loop):
    """The status of every response header that went to a client."""
    return [r.details["status"] for r in loop.get_trace()
            if r.action == "response_header_sent"]


def actions(loop):
    return [r.action for r in loop.get_trace()]


def assert_clean(loop, shm, router):
    checker = InvariantChecker(shm)
    checker.verify_trace(loop.get_trace())
    assert checker.is_clean(), checker.violations
    assert checker.check_shm_leak()
    assert all(not e.active_streams for e in router.engines)


# ------------------------------------------------------------ serialization


@pytest.mark.parametrize("length,ok", [(255, True), (256, False), (300, False)])
def test_field_name_length_bound(length, ok):
    """serialize() refuses a name over 255 bytes on both sides, instead of
    letting ctypes wrap it to len % 256 (300 reads back as 44)."""
    assert NXT_UNIT_FIELD_NAME_MAX == 255
    name = "X" * length
    req = make_request(headers=[HttpHeaderField(name=name, value="v")])
    resp = UnitResponse(status=200, headers=[HttpHeaderField(name=name, value="v")])
    if ok:
        assert UnitRequest.deserialize(req.serialize()).headers[0].name == name
        assert UnitResponse.deserialize(resp.serialize()).headers[0].name == name
        return
    with pytest.raises(FieldNameTooLong):
        req.serialize()
    with pytest.raises(FieldNameTooLong):
        resp.serialize()


@pytest.mark.parametrize("length", [256, 300])
def test_request_header_name_over_255_is_a_guard(length):
    """Master answers 431 from the parser; the model has no parser, so a
    request name over 255 bytes stops the simulation before any chunk is
    taken."""
    loop, shm, listener, router, worker = make_system()
    conn = listener.accept_client()
    req = make_request(headers=[HttpHeaderField(name="X" * length, value="v")])
    with pytest.raises(FieldNameTooLong):
        router.on_listener_request(0, conn, req, app_id="app")
    assert InvariantChecker(shm).check_shm_leak()
    assert worker.requests_handled == 0


# ------------------------------------------------- response names, by module

# (module kind, status for a name over 255 bytes, how the status comes about)
MODULE_CASES = [
    ("php", 500, "module_response"),
    ("python_wsgi", 503, "rpc_error"),
    ("python_asgi", 503, "rpc_error"),
    ("perl", 503, "rpc_error"),
    ("ruby", 503, "rpc_error"),
    ("nodejs", 503, "process_exit"),
    ("go", 200, "field_dropped"),
    ("java", 200, "field_dropped"),
]


@pytest.mark.parametrize("length", [255, 256, 300])
@pytest.mark.parametrize("module,status,mechanism", MODULE_CASES)
def test_response_header_name_by_module(module, status, mechanism, length):
    loop, shm, listener, router, worker = make_system(module=module)
    long_name = "X" * length
    worker.handler = lambda _req: UnitResponse(
        status=200, content=b"body",
        headers=[HttpHeaderField(name="X-Short", value="1"),
                 HttpHeaderField(name=long_name, value="v")])

    conn = listener.accept_client()
    router.on_listener_request(0, conn, make_request(), app_id="app")
    loop.run_until_idle()

    acts = actions(loop)
    assert len(listener.sent_names) == 1
    sent_names = listener.sent_names[0]

    if length <= NXT_UNIT_FIELD_NAME_MAX:
        assert client_statuses(loop) == [200]
        assert long_name in sent_names
        assert "response_header_name_too_long" not in acts
        assert_clean(loop, shm, router)
        return

    assert client_statuses(loop) == [status]
    assert "response_header_name_too_long" in acts
    # The name never goes out, whole or cut to len % 256.
    assert long_name not in sent_names
    assert "X" * (length % 256) not in sent_names

    failed = [r.details["status"] for r in loop.get_trace() if r.action == "stream_failed"]
    worker_inits = [r.details["status"] for r in loop.get_trace() if r.action == "response_init"]
    if mechanism == "rpc_error":
        # The module ends the request with an error; the router answers 503
        # (nxt_router_response_error_handler, src/nxt_router.c:7085).
        assert failed == [503]
        assert worker_inits == []
        assert "rpc_error_sent" in acts
        assert worker.is_alive
    elif mechanism == "process_exit":
        # setHeader() throws, the uncaught error ends the process, and the
        # router fails the stream of the gone peer.
        assert failed == [503]
        assert "rpc_peer_removed" in acts
        assert not worker.is_alive
    elif mechanism == "module_response":
        # PHP sends its own 500 with no fields and no body.
        assert failed == []
        assert worker_inits == [500]
        assert sent_names == []
        assert "stream_completed" in acts
    else:
        # Go and Java leave the field out and answer as the app asked.
        assert failed == []
        assert worker_inits == [200]
        assert sent_names == ["X-Short"]
        assert conn.body_bytes_sent == len(b"body")

    assert_clean(loop, shm, router)


def test_default_module_is_php():
    """The framework profiles are all PHP, so the worker is PHP by default."""
    loop, shm, listener, router, worker = make_system()
    assert worker.module == "php"
    worker.handler = lambda _req: UnitResponse(
        status=200, headers=[HttpHeaderField(name="X" * 300, value="v")])
    conn = listener.accept_client()
    router.on_listener_request(0, conn, make_request(), app_id="app")
    loop.run_until_idle()
    assert client_statuses(loop) == [500]
    assert_clean(loop, shm, router)


def test_unknown_module_kind_is_refused():
    loop = SimEventLoop()
    shm = SharedMemoryPool(loop)
    with pytest.raises(ValueError):
        AppWorker(loop, 1, "app", AppQueue(loop), UnixSocketPair(loop), shm, module="cobol")


# ---------------------------------------------------------------- targets


def test_missing_target_gets_404_next_to_a_known_one():
    """A pass to a target the app does not have is declined with 404 and
    never reaches the worker; the known targets still run."""
    loop, shm, listener, router, worker = make_system()
    router.set_app_targets("app", 2)
    worker.handler = lambda _req: UnitResponse(status=200, content=b"ok")

    for tgt in (2, 1, 0):
        conn = listener.accept_client()
        router.on_listener_request(0, conn, make_request(app_target=tgt), app_id="app")
    loop.run_until_idle()

    assert sorted(client_statuses(loop)) == [200, 200, 404]
    assert "target_not_found_404" in actions(loop)
    failed = [r.details["status"] for r in loop.get_trace() if r.action == "stream_failed"]
    assert failed == [404]
    assert worker.requests_handled == 2
    assert_clean(loop, shm, router)


def test_default_single_target():
    """An app without "targets" has one target, index 0."""
    loop, shm, listener, router, worker = make_system()
    for tgt in (1, 0):
        conn = listener.accept_client()
        router.on_listener_request(0, conn, make_request(app_target=tgt), app_id="app")
    loop.run_until_idle()
    assert client_statuses(loop) == [404, 200]
    assert worker.requests_handled == 1
    assert_clean(loop, shm, router)


# ------------------------------------------- pipelined requests behind them

# On master an error answer that the router makes with the header unsent
# keeps the connection in keep-alive: nxt_http_request_error() does not
# clear h1p->keepalive and sets a Content-Length (src/nxt_http_error.c:36-76,
# src/nxt_http_request.c:919-938 at master f87172a9f).  The request then
# closes through nxt_h1p_request_close(), and nxt_h1p_keepalive() starts the
# pipelined request (src/nxt_h1proto.c:2657-2658, 2819-2829).  So the request
# behind a 404 or a 503 is served on the same connection.  The 500 of the PHP
# module and the 200 of Go are responses of the application.  They keep the
# connection as any response does.


def pipelined_request(path, app_target=0):
    req = make_request(app_target=app_target)
    req.target = req.path = path
    return req


def add_worker(loop, shm, router, wid, module):
    q = AppQueue(loop)
    w = AppWorker(loop, worker_id=wid, app_id="app", app_queue=q,
                  socket_pair=UnixSocketPair(loop, name=f"w{wid}"),
                  shm_pool=shm, module=module)
    router.register_worker("app", wid, q, w.socket_pair)
    w.on_send_response_to_router = router.on_worker_response_msg
    w.on_exit = router.on_worker_death
    return w


def answer_path(req):
    """200 with the path as the body; /bad also gets a 256-byte field name."""
    headers = [HttpHeaderField(name="X-Short", value="1")]
    if req.path == "/bad":
        headers.append(HttpHeaderField(name="X" * 256, value="v"))
    return UnitResponse(status=200, content=req.path.encode(), headers=headers)


def run_pipelined(loop, listener, router, reqs):
    """Send reqs back to back on one connection and run to the end."""
    done = []
    listener.on_response_complete = lambda c, r: done.append((r.status, bytes(r.content)))
    conn = listener.accept_client()
    for req in reqs:
        router.on_listener_request(0, conn, req, app_id="app")
    loop.run_until_idle()
    return conn, done


def first_index(loop, action, **details):
    for i, rec in enumerate(loop.get_trace()):
        if rec.action == action and all(rec.details.get(k) == v for k, v in details.items()):
            return i
    raise AssertionError(f"no {action} {details} in trace")


def assert_connection_idle(loop, shm, router, conn):
    """The requests behind the first one waited for it, and nothing is left."""
    assert "pipelined_request_waiting" in actions(loop)
    # The second request reaches the router only after the first answer is written.
    assert first_index(loop, "response_sent", conn_id=conn.conn_id) < \
        first_index(loop, "route_dispatch", path="/ok")
    assert not conn.closing
    assert conn.request_in_progress is False
    assert not conn.pipelined
    assert_clean(loop, shm, router)


def test_pipelined_requests_behind_a_missing_target():
    """The 404 for a missing target ends the request, and the two requests
    behind it are served in order on the same connection."""
    loop, shm, listener, router, worker = make_system()
    worker.handler = answer_path
    conn, done = run_pipelined(loop, listener, router, [
        pipelined_request("/missing", app_target=1),
        pipelined_request("/ok"),
        pipelined_request("/ok2"),
    ])

    assert done == [(404, b""), (200, b"/ok"), (200, b"/ok2")]
    assert worker.requests_handled == 2
    assert_connection_idle(loop, shm, router, conn)


# (module kind, what the client gets for /bad)
PIPELINED_MODULE_CASES = [
    ("php", (500, b"")),
    ("perl", (503, b"")),
    ("nodejs", (503, b"")),
    ("go", (200, b"/bad")),
]


@pytest.mark.parametrize("module,first", PIPELINED_MODULE_CASES)
def test_pipelined_request_behind_a_long_response_field_name(module, first):
    """The first response has a 256-byte field name.  Whatever the module
    does with it, the request behind it is served on the same connection."""
    loop, shm, listener, router, worker = make_system(module=module)
    worker.handler = answer_path
    if module == "nodejs":
        # The first process exits.  Master starts a new one; the model has
        # no restart, so a second process serves the next request.
        add_worker(loop, shm, router, 2, module).handler = answer_path
    conn, done = run_pipelined(loop, listener, router, [
        pipelined_request("/bad"),
        pipelined_request("/ok"),
    ])

    assert done == [first, (200, b"/ok")]
    assert "response_header_name_too_long" in actions(loop)
    assert worker.is_alive == (module != "nodejs")
    assert_connection_idle(loop, shm, router, conn)
