"""The last process dies: requeue and the acknowledgement deadline.

FreeUnit master f4c3d9de9:
- d7b8e49, nxt_router_app_port_close() (src/nxt_router.c:8872-8930): when
  the last process dies the router reserves a replacement, retracts each
  request still waiting for an acknowledgement, parks the ones it won in
  app->requeue_req and sends them again once the replacement registers.
- cea341c, nxt_router_app_timeout() (src/nxt_router.c:10837-10985) with
  NXT_APP_ACK_TIMEOUT 5000 ms (src/nxt_router.h:160): a request still in
  the queue waits; one a worker took and did not acknowledge gets an alert
  at the first expiry and 503 at the second.
"""

from unit_model.analyzer import InvariantChecker
from unit_model.c_types import NXT_APP_ACK_TIMEOUT_MS, UnitRequest, UnitResponse
from unit_model.engine import (
    AppQueue,
    AppWorker,
    Listener,
    Router,
    SharedMemoryPool,
    SimEventLoop,
    UnixSocketPair,
)

MS = 1_000_000


def _setup():
    loop = SimEventLoop()
    shm = SharedMemoryPool(loop, max_segments=4)
    listener = Listener(loop, num_engines=1)
    router = Router(loop, listener, shm, num_engines=1)
    return loop, shm, listener, router


def _add_worker(loop, shm, router, wid):
    q = AppQueue(loop)
    sock = UnixSocketPair(loop, name=f"w{wid}")
    w = AppWorker(loop, worker_id=wid, app_id="app", app_queue=q,
                  socket_pair=sock, shm_pool=shm)
    w.handler = lambda req: UnitResponse(status=200, content=b"ok")
    w.on_send_response_to_router = router.on_worker_response_msg
    w.on_exit = router.on_worker_death
    router.register_worker("app", wid, q, sock)
    return w


def test_unclaimed_request_of_last_process_runs_on_replacement():
    loop, shm, listener, router = _setup()
    w1 = _add_worker(loop, shm, router, 1)
    started = []

    def start(app_id):
        started.append(app_id)
        loop.schedule(1000, "main", "start_process",
                      lambda: _add_worker(loop, shm, router, 2))

    router.on_start_process = start
    done = []
    listener.on_response_complete = lambda c, r: done.append(r.status)
    router.on_listener_request(0, listener.accept_client(),
                               UnitRequest(target="/", path="/"), app_id="app")
    allocations = shm.total_allocations

    w1.crash_sigkill()          # before it reads its queue
    loop.run_until_idle()

    assert started == ["app"]
    assert done == [200]
    actions = [r.action for r in loop.get_trace()]
    assert "requeued_after_last_death" in actions
    assert "requeued_request_sent" in actions
    assert "app_not_found_503" not in actions
    # Sent again from its own buffer: only the response chunk is new.
    assert shm.total_allocations - allocations <= 1
    checker = InvariantChecker(shm)
    assert checker.check_shm_leak(), checker.violations


def test_without_a_replacement_the_request_gets_503():
    loop, shm, listener, router = _setup()
    w1 = _add_worker(loop, shm, router, 1)
    done = []
    listener.on_response_complete = lambda c, r: done.append(r.status)
    router.on_listener_request(0, listener.accept_client(),
                               UnitRequest(target="/", path="/"), app_id="app")
    w1.crash_sigkill()
    loop.run_until_idle()
    assert done == [503]


def _bare_queue(loop, router):
    # A registered reader with no AppWorker behind it: nothing takes items
    # unless the test does.
    q = AppQueue(loop)
    router.register_worker("app", 7, q, UnixSocketPair(loop, name="bare"))
    return q


def test_claimed_unacknowledged_request_alert_then_503():
    loop, shm, listener, router = _setup()
    q = _bare_queue(loop, router)
    done = []
    listener.on_response_complete = lambda c, r: done.append(r.status)
    router.on_listener_request(0, listener.accept_client(),
                               UnitRequest(target="/", path="/"), app_id="app")
    assert q.recv() is not None     # a worker takes it and never acknowledges

    loop.run_until_time(NXT_APP_ACK_TIMEOUT_MS * MS + 1)
    actions = [r.action for r in loop.get_trace()]
    assert "app_ack_timeout_alert" in actions
    assert done == []

    loop.run_until_time(2 * NXT_APP_ACK_TIMEOUT_MS * MS + 1)
    actions = [r.action for r in loop.get_trace()]
    assert "app_ack_timeout_503" in actions
    assert router.engines[0].active_streams == {}
    loop.run_until_idle()           # the 503 reaches the client
    assert done == [503]


def test_queued_request_waits_past_the_deadline():
    loop, shm, listener, router = _setup()
    _bare_queue(loop, router)
    done = []
    listener.on_response_complete = lambda c, r: done.append(r.status)
    router.on_listener_request(0, listener.accept_client(),
                               UnitRequest(target="/", path="/"), app_id="app")

    loop.run_until_time(3 * NXT_APP_ACK_TIMEOUT_MS * MS + 1)
    actions = [r.action for r in loop.get_trace()]
    assert "app_ack_timeout_alert" not in actions
    assert done == []
    assert len(router.engines[0].active_streams) == 1


def test_acknowledgement_disarms_the_deadline():
    # nxt_router_req_headers_ack_handler() disables r->timer when "timeout"
    # is 0 (src/nxt_router.c:7362-7369): a served request leaves no timer,
    # so the clock does not run to the 5 s deadline.
    loop, shm, listener, router = _setup()
    _add_worker(loop, shm, router, 1)
    done = []
    listener.on_response_complete = lambda c, r: done.append(r.status)
    router.on_listener_request(0, listener.accept_client(),
                               UnitRequest(target="/", path="/"), app_id="app")
    loop.run_until_idle()
    assert done == [200]
    assert loop.now() < NXT_APP_ACK_TIMEOUT_MS * MS
    actions = [r.action for r in loop.get_trace()]
    assert "app_ack_timer" not in actions


def test_run_until_time_stops_at_bound_with_cancelled_timer():
    """A cancelled timer before the bound must not let a later event run."""
    from unit_model.engine.event_loop import SimEventLoop

    loop = SimEventLoop()
    ran = []
    timer = loop.schedule(5_000_000_000, "router", "ack_deadline", lambda: ran.append("timer"))
    loop.schedule(20_000_000_000, "worker", "late", lambda: ran.append("late"))
    timer.cancelled = True

    loop.run_until_time(6_000_000_000)

    assert ran == []
    assert loop.now() == 6_000_000_000
