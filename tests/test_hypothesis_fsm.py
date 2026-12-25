"""Hypothesis Stateful Model-Based Testing for FreeUnit Model."""

import pytest
from unit_model.engine.router import Router
from unit_model.verify.state_machine import HAVE_HYPOTHESIS, FreeUnitStateMachine

if HAVE_HYPOTHESIS:
    from hypothesis import HealthCheck, settings

    TestFreeUnitStateMachine = FreeUnitStateMachine.TestCase
    TestFreeUnitStateMachine.settings = settings(
        max_examples=30,
        stateful_step_count=15,
        deadline=None,
        suppress_health_check=[HealthCheck.too_slow],
    )
else:

    @pytest.mark.skip(reason="hypothesis not installed")
    def test_hypothesis_skipped():
        pass


@pytest.mark.skipif(not HAVE_HYPOTHESIS, reason="hypothesis not installed")
def test_state_machine_reaches_a_crash_with_a_request_in_flight():
    """A rule acts on a request in flight: no invariant runs the loop to idle."""
    machine = FreeUnitStateMachine()
    conn = machine.accept_client("10.0.0.1")
    machine.send_request(conn, "/data")
    machine.assert_invariants()
    machine.step_event_loop(1)
    machine.assert_invariants()

    assert any(engine.active_streams for engine in machine.router.engines)
    machine.crash_worker_sigkill(101)
    machine.teardown()


def _crash_after(steps):
    """One request, then SIGKILL of its worker after that many events."""
    machine = FreeUnitStateMachine()
    machine.send_request(machine.accept_client("10.0.0.1"), "/data")
    machine.step_event_loop(steps)
    machine.crash_worker_sigkill(101)
    machine.teardown()


@pytest.mark.skipif(not HAVE_HYPOTHESIS, reason="hypothesis not installed")
def test_state_machine_fails_when_the_router_forgets_a_dead_worker(monkeypatch):
    """teardown() checks the invariants also after a worker died."""
    for steps in range(10):
        _crash_after(steps)

    # Broken router: a request that the dead worker took gets no answer.
    monkeypatch.setattr(Router, "_fail_stream", lambda self, rpc, status: None)

    with pytest.raises(AssertionError, match="INV-4-PROGRESS"):
        for steps in range(1, 10):
            _crash_after(steps)
