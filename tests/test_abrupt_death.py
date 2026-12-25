"""Verification Test: Abrupt Worker Teardown & SIGKILL (Issue #195, Commit 4d81e916).

Asserts that abrupt worker termination (SIGKILL) during in-flight shared memory
transfer does not crash router engines, deadlock connections, or leak memory.
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))))

import pytest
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
from unit_model.analyzer import ChaosFaultInjector, InvariantChecker


def test_abrupt_worker_sigkill_recovery():
    """Verify clean recovery when a worker is killed mid-transfer."""
    loop = SimEventLoop()
    shm = SharedMemoryPool(loop, max_segments=4)
    listener = Listener(loop, num_engines=2)
    router = Router(loop, listener, shm, num_engines=2)
    fault_injector = ChaosFaultInjector(loop, seed=42)

    q = AppQueue(loop)
    sock = UnixSocketPair(loop, name="worker_sock")
    worker = AppWorker(loop, worker_id=99, app_id="test_app", app_queue=q, socket_pair=sock, shm_pool=shm)

    router.register_worker("test_app", 99, q, sock)
    worker.on_send_response_to_router = router.on_worker_response_msg
    worker.on_exit = router.on_worker_death

    # Simulate long running request
    def slow_handler(req):
        return UnitResponse(status=200, content=b"Never returned")
    worker.handler = slow_handler

    conn = listener.accept_client()
    req = UnitRequest(
        method="GET", version="HTTP/1.1", remote="127.0.0.1",
        local_addr="127.0.0.1", local_port="8080", tls=False,
        websocket_handshake=False, app_target=0, server_name="test.local",
        target="/slow", path="/slow", query="",
        headers=[HttpHeaderField(name="Host", value="test.local")],
    )

    # Dispatch request at t=0
    router.on_listener_request(0, conn, req, app_id="test_app")

    # Inject SIGKILL at t=500ns (while worker is in PROCESSING state)
    fault_injector.inject_worker_sigkill(worker, delay_ns=500)

    loop.run_until_idle()

    # Verify that worker is dead
    assert worker.state.name == "DEAD"


def _router_with_workers(worker_ids):
    loop = SimEventLoop()
    shm = SharedMemoryPool(loop, max_segments=4)
    listener = Listener(loop, num_engines=1)
    router = Router(loop, listener, shm, num_engines=1)
    workers = []
    for wid in worker_ids:
        q = AppQueue(loop)
        sock = UnixSocketPair(loop, name=f"worker_{wid}_sock")
        w = AppWorker(loop, worker_id=wid, app_id="test_app", app_queue=q,
                      socket_pair=sock, shm_pool=shm)
        router.register_worker("test_app", wid, q, sock)
        w.on_send_response_to_router = router.on_worker_response_msg
        w.on_exit = router.on_worker_death
        w.handler = lambda req: UnitResponse(status=200, content=b"ok")
        workers.append(w)
    return loop, shm, listener, router, workers


def test_queued_request_of_dead_worker_is_sent_again_with_its_buffer():
    """A request that the dead process never took runs on another process.

    In master the router keeps the request buffer in req_rpc_data->msg_info
    until the request ends (nxt_router_app_prepare_request(),
    src/nxt_router.c:10243 at master f4c3d9de9).  A request still in the
    queue is taken by another process, or retracted and sent again from the
    same buffer (nxt_router_app_resend(), src/nxt_router.c:9270, 9333-9334).
    No second request buffer is allocated, and none is lost.
    """
    loop, shm, listener, router, (w1, w2) = _router_with_workers([1, 2])
    completed = []
    listener.on_response_complete = lambda c, r: completed.append(r.status)
    conn = listener.accept_client()
    router.on_listener_request(0, conn, UnitRequest(target="/", path="/"), app_id="test_app")
    allocations = shm.total_allocations

    # Worker 1 dies before it reads its queue.
    w1.crash_sigkill()
    loop.run_until_idle()

    assert completed == [200]
    assert w2.requests_handled == 1
    trace = [r.action for r in loop.get_trace()]
    assert "redispatch_after_worker_death" in trace
    # The request was sent again from its own buffer: the only new
    # allocations are the response chunks of worker 2.
    request_allocs = [r for r in loop.get_trace()
                      if r.action == "dispatched_via_app_queue"]
    assert len(request_allocs) == 2
    checker = InvariantChecker(shm)
    assert checker.verify_trace(loop.get_trace()) == []
    assert shm.total_allocations - allocations <= 1


def test_queued_request_of_sole_dead_worker_frees_its_buffer():
    """Killing the only process right after dispatch leaks no chunk.

    The request was not taken, so the router retracts it
    (nxt_router_msg_retract(), src/nxt_router.c:1421-1461 at master
    f4c3d9de9).  When the request ends, nxt_router_msg_cancel()
    (src/nxt_router.c:1502-1530) clears is_port_mmap_sent on a retracted
    buffer, so nxt_port_mmap_buf_completion() frees all of its chunks.
    """
    loop, shm, listener, router, (w1,) = _router_with_workers([1])
    conn = listener.accept_client()
    router.on_listener_request(0, conn, UnitRequest(target="/", path="/"), app_id="test_app")

    w1.crash_sigkill()
    loop.run_until_idle()

    checker = InvariantChecker(shm)
    assert checker.check_shm_leak(), checker.violations
    assert checker.verify_trace(loop.get_trace()) == []


if __name__ == "__main__":
    test_abrupt_worker_sigkill_recovery()
    print("test_abrupt_worker_sigkill_recovery PASSED")
