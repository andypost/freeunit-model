"""WebSocket close and read paths of FreeUnit master 944a356d5.

- 0e9c026 / 04cdb98: CLOSE 1011 when the router cannot get memory for a
  frame or cannot hand it to the application.
- ceb838c: a partial frame header is kept across reads.
- f7465b9: a closing connection reads nothing.
"""

import struct

from unit_model.engine.protocols.websocket import (
    WS_REASON_NO_SHM,
    WS_REASON_OUT_OF_MEMORY,
    WebSocketCloseCode,
    WebSocketConnection,
    WebSocketFrame,
    WebSocketOpcode,
    WebSocketState,
)


def _client_frame(opcode, payload):
    return WebSocketFrame(opcode=opcode, payload=payload, fin=True,
                          masked=True, mask_key=b"\x01\x02\x03\x04").encode()


def _close_frames(conn):
    return [f for f in conn.outgoing_frames if f.opcode == WebSocketOpcode.CLOSE]


def test_partial_header_is_kept_across_reads():
    conn = WebSocketConnection()
    raw = _client_frame(WebSocketOpcode.TEXT, b"hello") + \
        _client_frame(WebSocketOpcode.BINARY, b"\x00\x01")
    # One byte at a time: every read but the last ends inside a frame.
    for i in range(len(raw)):
        assert conn.receive_bytes(raw[i:i + 1]) == 1
    assert conn.received_messages == [
        (WebSocketOpcode.TEXT, b"hello"),
        (WebSocketOpcode.BINARY, b"\x00\x01"),
    ]
    assert conn.read_buf == bytearray()


def test_out_of_memory_sends_close_1011():
    conn = WebSocketConnection()
    conn.fail_internal(WS_REASON_OUT_OF_MEMORY)
    (close,) = _close_frames(conn)
    assert struct.unpack("!H", close.payload[:2])[0] == WebSocketCloseCode.INTERNAL_SERVER_ERROR
    assert close.payload[2:] == b"Out of memory"
    assert conn.state == WebSocketState.CLOSED


def test_no_frame_after_close():
    conn = WebSocketConnection()
    conn.fail_internal(WS_REASON_NO_SHM)
    conn.fail_internal(WS_REASON_OUT_OF_MEMORY)
    assert len(_close_frames(conn)) == 1


def test_closing_connection_reads_nothing():
    conn = WebSocketConnection()
    conn.fail_internal()
    raw = _client_frame(WebSocketOpcode.TEXT, b"late")
    assert conn.receive_bytes(raw) == 0
    assert conn.received_messages == []
    assert conn.read_buf == bytearray()


def test_invalid_opcode_closes_once_and_later_reads_do_not_raise():
    conn = WebSocketConnection()
    # FIN + opcode 3 (reserved), masked, zero length.
    bad = bytes([0x83, 0x80]) + b"\x01\x02\x03\x04"
    assert conn.receive_bytes(bad) == len(bad)
    (close,) = _close_frames(conn)
    assert struct.unpack("!H", close.payload[:2])[0] == WebSocketCloseCode.PROTOCOL_ERROR
    assert close.payload[2:] == b"Unrecognized opcode 3"
    assert conn.state == WebSocketState.CLOSED
    assert conn.read_buf == bytearray()
    # Later reads take nothing and do not raise again.
    assert conn.receive_bytes(_client_frame(WebSocketOpcode.TEXT, b"x")) == 0
    assert conn.receive_bytes(bad) == 0
    assert len(_close_frames(conn)) == 1
