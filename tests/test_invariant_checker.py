"""Each invariant of the checker fails on a trace that breaks it.

An invariant that is never violated in a test can be vacuous.
"""

import pytest

from unit_model.analyzer import InvariantChecker
from unit_model.engine.event_loop import SimEventLoop
from unit_model.engine.shm_pool import SharedMemoryPool


def violated(events, leak=False):
    loop = SimEventLoop()
    shm = SharedMemoryPool(loop, max_segments=1)
    if leak:
        assert shm.allocate(100) is not None
    for action, details in events:
        loop.record_trace("test", action, **details)
    return [v.invariant_id for v in InvariantChecker(shm).verify_trace(loop.get_trace())]


HEADER = ("response_header_sent", {"stream": 1, "conn_id": 1})
BODY = ("response_body_part", {"stream": 1, "conn_id": 1})
DISPATCH = ("route_dispatch", {"stream": 1})
DONE = ("stream_completed", {"stream": 1})
FAILED = ("stream_failed", {"stream": 1})
SENT = ("response_sent", {"stream": 1, "conn_id": 1})


@pytest.mark.parametrize(
    "events, expected",
    [
        ([DISPATCH, HEADER, BODY, DONE], []),
        ([DISPATCH, HEADER, HEADER, DONE], ["INV-1-HEADER-ONCE"]),
        ([DISPATCH, BODY, HEADER, DONE], ["INV-1-HEADER-ONCE"]),
        ([DISPATCH, HEADER], ["INV-4-PROGRESS"]),
        ([DISPATCH, DONE], ["INV-1-HEADER-ONCE"]),
        ([DISPATCH, HEADER, SENT, SENT, DONE], ["INV-1-HEADER-ONCE"]),
        ([DISPATCH, HEADER, SENT, BODY, DONE], ["INV-1-HEADER-ONCE"]),
        ([DISPATCH, ("conn_closed", {"conn_id": 1}), BODY, DONE],
         ["INV-5-CONN-FSM", "INV-1-HEADER-ONCE"]),
        ([DISPATCH, SENT, FAILED], ["INV-1-HEADER-ONCE"]),
        ([DISPATCH, HEADER, ("response_body_part", {"stream": 1, "conn_id": 2}), DONE],
         ["INV-1-HEADER-ONCE"]),
        ([DISPATCH, HEADER, ("response_header_sent", {"stream": 2, "conn_id": 1}), DONE],
         ["INV-1-HEADER-ONCE"]),
        ([DISPATCH, HEADER, ("response_body_part", {"stream": 1, "conn_id": 1, "bytes": 5}),
          ("response_sent", {"stream": 1, "conn_id": 1, "body_bytes": 7}), DONE],
         ["INV-1-HEADER-ONCE"]),
        ([DISPATCH, HEADER, ("requeued_request_sent", {"stream": 1}), DONE], ["INV-4-PROGRESS"]),
        ([DISPATCH, HEADER, ("redispatch_after_worker_death", {"stream": 1}), DONE], ["INV-4-PROGRESS"]),
        ([DISPATCH, DISPATCH, HEADER, DONE], ["INV-4-PROGRESS"]),
        ([DISPATCH, HEADER, DONE, DISPATCH, DONE], ["INV-4-PROGRESS"] * 2),
        ([DISPATCH, HEADER, DONE, FAILED], ["INV-4-PROGRESS"]),
    ],
)
def test_checker_on_trace(events, expected):
    assert violated(events) == expected


def test_checker_reports_a_leaked_chunk():
    assert violated([], leak=True) == ["INV-3-NO-LEAK"]
