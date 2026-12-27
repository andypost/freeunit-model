"""Tests for Telemetry Ingestion, Deterministic Replay, and Root Cause Analysis."""

import json
import pytest

from unit_model.replay.analyzer import RootCauseAnalyzer
from unit_model.replay.ingest import TelemetryIngestor, TraceEvent
from unit_model.replay.replayer import DeterministicReplayer


def test_otlp_json_ingestion():
    ingestor = TelemetryIngestor()

    otlp_payload = {
        "resourceSpans": [
            {
                "scopeSpans": [
                    {
                        "spans": [
                            {
                                "name": "http_request",
                                "startTimeUnixNano": "1000000000",
                                "endTimeUnixNano": "1000500000",
                                "attributes": [
                                    {"key": "http.method", "value": {"stringValue": "GET"}},
                                    {"key": "http.route", "value": {"stringValue": "/api/v1"}},
                                    {"key": "unit.stream_id", "value": {"intValue": 42}},
                                    {"key": "unit.engine_id", "value": {"intValue": 0}},
                                ],
                            }
                        ]
                    }
                ]
            }
        ]
    }

    events = ingestor.ingest_otlp_json(otlp_payload)
    assert len(events) == 2  # start and end
    assert events[0].timestamp_ns == 0
    assert events[1].timestamp_ns == 500000
    assert events[0].stream_id == 42
    assert events[0].attributes["http.method"] == "GET"


def test_usdt_line_ingestion():
    ingestor = TelemetryIngestor()

    lines = [
        "# USDT trace dump",
        "[5000] freeunit:queue__enqueue stream=1 cookie=0 tracking=10 engine=0",
        "[6000] freeunit:worker_crash worker=100",
    ]

    events = ingestor.ingest_usdt_lines(lines)
    assert len(events) == 2
    assert events[0].event_name == "usdt_queue__enqueue"
    assert events[0].stream_id == 1
    assert events[0].subsystem == "app_queue"
    assert events[1].event_name == "usdt_worker_crash"
    assert events[1].worker_id == 100


def test_deterministic_replay_and_anomaly_detection():
    replayer = DeterministicReplayer(num_engines=2, num_workers=2)

    events = [
        TraceEvent(
            timestamp_ns=100,
            subsystem="router",
            event_name="otel_request_start",
            stream_id=1,
            attributes={"http.method": "GET", "http.route": "/"},
        ),
        TraceEvent(
            timestamp_ns=500,
            subsystem="worker",
            event_name="usdt_worker_crash",
            worker_id=100,
        ),
    ]

    replayer.load_events(events)
    summary = replayer.replay_all()

    assert summary.total_events == 2
    assert summary.replayed_events == 2
    assert summary.final_clock_ns > 0
    assert summary.worker_states[100] == "DEAD"


def test_root_cause_analyzer_and_litmus_generator():
    events = [
        TraceEvent(timestamp_ns=1000, subsystem="router", event_name="start", stream_id=1),
        TraceEvent(timestamp_ns=5000, subsystem="worker", event_name="crash", stream_id=1),
    ]
    replayer = DeterministicReplayer(num_engines=1, num_workers=1)
    replayer.load_events(events)
    summary = replayer.replay_all()

    analyzer = RootCauseAnalyzer(summary, events)
    c_code = analyzer.generate_c_litmus_test(
        test_name="nxt_shm_race_test", anomaly_type="sigkill_double_free"
    )

    assert "nxt_shm_race_test" in c_code
    assert "#include <nxt_app_queue.h>" in c_code
    assert "NXT_TEST_CHECK" in c_code
    assert "sigkill_double_free" in c_code


def _unitd_span(method, path, status):
    """A span as unitd sends it: only names from src/otel/src/lib.rs."""
    return {
        "name": "request",
        "startTimeUnixNano": "1000",
        "endTimeUnixNano": "101000",
        "attributes": [
            {"key": "http.request.method", "value": {"stringValue": method}},
            {"key": "url.path", "value": {"stringValue": path}},
            {"key": "url.scheme", "value": {"stringValue": "http"}},
            {"key": "network.protocol.version", "value": {"stringValue": "1.1"}},
            {"key": "http.response.status_code", "value": {"intValue": str(status)}},
        ],
    }


def test_replay_uses_the_attribute_names_of_unitd(monkeypatch):
    replayer = DeterministicReplayer()
    seen = []
    monkeypatch.setattr(
        replayer.router,
        "on_listener_request",
        lambda **kw: seen.append((kw["req"].method, kw["req"].path)),
    )
    replayer.load_events(
        TelemetryIngestor().ingest_otlp_json([_unitd_span("POST", "/pay", 200)])
    )
    assert replayer.replay_all().anomalies == []
    assert seen == [("POST", "/pay")]


@pytest.mark.parametrize("end_ns, at_ns", [(101000, 100000), (1000, 0)])
def test_replay_reports_an_error_status_of_unitd(end_ns, at_ns):
    span = _unitd_span("GET", "/px", 502)
    span["endTimeUnixNano"] = str(end_ns)
    events = TelemetryIngestor().ingest_otlp_json([span])
    replayer = DeterministicReplayer()
    replayer.load_events(events)
    summary = replayer.replay_all()
    assert [(a["type"], a["action"], a["time_ns"]) for a in summary.anomalies] == [
        ("observed_error", "observed_502", at_ns)
    ]
    window = RootCauseAnalyzer(summary, events).isolate_critical_race_window()
    assert window == [events[-1]]
