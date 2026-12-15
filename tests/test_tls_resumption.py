"""Tests for the TLS 1.3 handshake, resumption and shutdown model.

0-RTT early data is not in FreeUnit master; its test turns the experiment
on explicitly (enable_0rtt=True).
"""

import pytest
from unit_model.engine.protocols.tls import (
    TlsAntiReplayCache,
    TlsCipherSuite,
    TlsHandshakeEngine,
    TlsSessionTicket,
    tls_shutdown_action,
)


def test_tls_full_handshake():
    engine = TlsHandshakeEngine()
    current_time = 1_000_000_000  # 1 second in ns

    # No ticket provided -> Full 1.5 RTT Handshake
    mode, latency, early_accepted = engine.process_client_hello(current_time, ticket_id=None)
    assert mode == "FULL_HANDSHAKE"
    assert latency == 1500
    assert early_accepted is False


def test_tls_session_resumption_1rtt():
    engine = TlsHandshakeEngine()
    current_time = 1_000_000_000

    # Issue ticket for session
    ticket = engine.issue_session_ticket("session-xyz", current_time)

    # Client presents ticket without early data -> 1-RTT Resumption
    mode, latency, early_accepted = engine.process_client_hello(
        current_time + 10_000_000,
        ticket_id=ticket.ticket_id,
        has_early_data=False,
    )
    assert mode == "RESUMPTION"
    assert latency == 1000
    assert early_accepted is False


def test_tls_0rtt_early_data_acceptance_and_replay_rejection():
    """Experiment, not master: first 0-RTT use succeeds, a replay is rejected."""
    engine = TlsHandshakeEngine(enable_0rtt=True)
    current_time = 1_000_000_000

    ticket = engine.issue_session_ticket("session-abc", current_time)

    # First attempt: 0-RTT Early Data accepted
    mode1, latency1, accepted1 = engine.process_client_hello(
        current_time + 5_000_000,
        ticket_id=ticket.ticket_id,
        has_early_data=True,
    )
    assert mode1 == "0RTT_ACCEPTED"
    assert latency1 == 0
    assert accepted1 is True

    # Second attempt (replay attack with same ticket): Anti-replay cache rejects 0-RTT!
    mode2, latency2, accepted2 = engine.process_client_hello(
        current_time + 10_000_000,
        ticket_id=ticket.ticket_id,
        has_early_data=True,
    )
    assert mode2 == "0RTT_REJECTED"
    assert latency2 == 1000
    assert accepted2 is False


def test_tls_expired_ticket_fallback():
    engine = TlsHandshakeEngine()
    current_time = 1_000_000_000

    ticket = engine.issue_session_ticket("session-old", current_time)
    # Set expiration in past
    ticket.lifetime_ns = 500_000_000  # 0.5s

    # Present ticket 2 seconds later -> Expired -> Fallback to Full Handshake
    mode, latency, accepted = engine.process_client_hello(
        current_time + 2_000_000_000,
        ticket_id=ticket.ticket_id,
    )
    assert mode == "FULL_HANDSHAKE"
    assert latency == 1500
    assert accepted is False


def test_master_default_never_accepts_early_data():
    """Master has no early data support: the ClientHello resumes in 1 RTT."""
    engine = TlsHandshakeEngine()
    current_time = 1_000_000_000
    ticket = engine.issue_session_ticket("session-def", current_time)
    mode, latency, accepted = engine.process_client_hello(
        current_time + 5_000_000,
        ticket_id=ticket.ticket_id,
        has_early_data=True,
    )
    assert mode == "RESUMPTION"
    assert latency == 1000
    assert accepted is False


def test_shutdown_skipped_while_session_in_init():
    """src/nxt_openssl.c:1488-1503: no SSL_shutdown() while SSL_in_init()."""
    assert tls_shutdown_action(True, True, in_init=True) == "skip_in_init"
    # Even on a socket that is still healthy.
    assert tls_shutdown_action(True, True, in_init=True,
                               received_close_notify=True) == "skip_in_init"


def test_shutdown_paths():
    assert tls_shutdown_action(False, False, False) == "close"
    assert tls_shutdown_action(True, False, False) == "close"
    assert tls_shutdown_action(True, True, False) == "shutdown"
    assert tls_shutdown_action(True, True, False, timed_out=True) == "quiet_shutdown"
    assert tls_shutdown_action(True, True, False, socket_error=True) == "quiet_shutdown"
    assert tls_shutdown_action(True, True, False, peer_closed=True) == "quiet_shutdown"
    assert tls_shutdown_action(True, True, False, peer_closed=True,
                               received_close_notify=True) == "shutdown"
