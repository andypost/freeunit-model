"""The router's doorbell bound and the worker's flag clear, as in master.

FreeUnit master f4c3d9de9:
- nxt_router_app_prepare_request() passes
  max(processes * threads, port_hash_count) to nxt_app_queue_send_bound()
  (src/nxt_router.c:10322-10351), not depth_bound 1.
- libunit clears "notified" when it reads a READ_QUEUE datagram and then
  reads the queue again (src/nxt_unit.c:9576-9582).  Draining the queue
  also clears it (src/nxt_app_queue.h:266-279).
"""

from unit_model.c_types import HttpHeaderField, UnitRequest, UnitResponse
from unit_model.engine import (
    AppQueue,
    AppWorker,
    Listener,
    Router,
    SharedMemoryPool,
    SimEventLoop,
    UnixSocketPair,
)


def _request(i: int) -> UnitRequest:
    return UnitRequest(
        method="GET", version="HTTP/1.1", remote="127.0.0.1",
        local_addr="127.0.0.1", local_port="8080", tls=False,
        websocket_handshake=False, app_target=0, server_name="t.local",
        target=f"/r/{i}", path=f"/r/{i}", query="",
        headers=[HttpHeaderField(name="Host", value="t.local")],
    )


def _setup(nworkers: int):
    loop = SimEventLoop()
    shm = SharedMemoryPool(loop, max_segments=4)
    listener = Listener(loop, num_engines=1)
    router = Router(loop, listener, shm, num_engines=1)
    workers = []
    for wid in range(1, nworkers + 1):
        q = AppQueue(loop)
        sock = UnixSocketPair(loop, name=f"w{wid}")
        w = AppWorker(loop, worker_id=wid, app_id="app", app_queue=q,
                      socket_pair=sock, shm_pool=shm)
        w.handler = lambda req: UnitResponse(status=200, content=b"OK")
        w.on_send_response_to_router = router.on_worker_response_msg
        router.register_worker("app", wid, q, sock)
        workers.append(w)
    return loop, listener, router, workers


def test_depth_bound_is_processes_times_threads():
    _, _, router, _ = _setup(3)
    assert router.depth_bound("app") == 3
    router.set_app_threads("app", 4)
    assert router.depth_bound("app") == 12
    assert router.depth_bound("unknown") == 1


def test_router_passes_bound_to_send_bound():
    loop, listener, router, _ = _setup(3)
    router.on_listener_request(0, listener.accept_client(), _request(0), app_id="app")
    enq = [e for e in loop.trace if e.action == "enqueued"]
    assert enq and enq[0].details["depth_bound"] == 3
    loop.run_until_idle()


def test_worker_clears_flag_on_read_queue_not_on_item():
    loop, listener, router, (worker,) = _setup(1)
    q = worker.app_queue
    for i in range(3):
        router.on_listener_request(0, listener.accept_client(), _request(i), app_id="app")
    # One reader: one doorbell, the other two coalesced on the flag.
    assert q.total_doorbells_sent == 1
    assert q.total_doorbells_suppressed == 2
    loop.run_until_idle()
    assert q.is_empty()
    assert q.notified == 0
    # The flag cleared by the READ_QUEUE, not once per item taken.
    clears = [e for e in loop.trace if e.action == "notification_cleared"]
    assert len(clears) == 1



def test_many_redundant_doorbells_do_not_recurse():
    """A worker drains a long run of READ_QUEUE datagrams in a loop.

    With a large bound the router can leave about 1,000 doorbells on one
    socket while the queue is already empty.  Each READ_QUEUE must not add
    a Python stack frame.
    """
    from unit_model.c_types import PortMsg, PortMsgType

    _, _, _, (worker,) = _setup(1)
    sock = worker.socket_pair
    for _ in range(3000):
        sock.send_a_to_b(PortMsg(stream=0, pid=0, reply_port=0,
                                 type=PortMsgType.READ_QUEUE, last=True))
    worker._check_next_work()
    assert sock.recv_at_b() is None
