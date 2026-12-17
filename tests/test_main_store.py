"""Mirror the FreeUnit main store C test and exercise both incoming fd slots."""

from struct import calcsize

import pytest

from unit_model.c_types import PortMsgType as Msg
from unit_model.engine.main_store import store_get, store_name

GET = (Msg.CERT_GET, Msg.SCRIPT_GET)
STORE = (Msg.CERT_STORE, Msg.SCRIPT_STORE)
DELETE = (Msg.CERT_DELETE, Msg.SCRIPT_DELETE)


def message(kind, name):
    """A well-framed message of this type: only the name can be wrong."""
    return (name + b"\0" + bytes(calcsize("N") if kind in STORE else 0),)


@pytest.mark.parametrize("kind", GET + STORE + DELETE)
@pytest.mark.parametrize("name", [
    b"", b".", b"..", b".hidden", b"../bundle", b"/bundle", b"sub/leaf",
    b"bundle/", b"a" * 256,
])
def test_every_message_type_refuses_a_bad_name(kind, name):
    assert store_name(kind, message(kind, name)) is None


@pytest.mark.parametrize("kind", GET + STORE + DELETE)
@pytest.mark.parametrize("name", [b"a", b"example.com", b"a..b", b"a" * 255])
def test_every_message_type_takes_a_good_name(kind, name):
    assert store_name(kind, message(kind, name)) == name


def test_other_message_types_are_refused():
    with pytest.raises(ValueError):
        store_name(Msg.MMAP, (b"valid\0",))
    for kind in STORE + DELETE:
        with pytest.raises(ValueError):
            store_get(kind, message(kind, b"valid"), (-1, -1),
                      close_fd=lambda _: None, open_file=lambda _: 3)


@pytest.mark.parametrize("kind", [Msg.CERT_GET, Msg.SCRIPT_GET])
@pytest.mark.parametrize("buffers", [
    (b"../bundle\0",), (b".hidden\0",), (b"sub/leaf\0",),
    (b"valid\0extra",), (b"valid",), (b"\0",), (b"",), (),
    (b"valid\0", b"extra"), (b"a" * 256 + b"\0",),
])
def test_invalid_get(kind, buffers):
    closed = []
    reply = store_get(kind, buffers, (3, 4), close_fd=closed.append,
                      open_file=lambda _: pytest.fail("opened an invalid name"))
    assert closed == [3, 4]
    assert reply == (Msg.RPC_ERROR, -1)


@pytest.mark.parametrize("kind", [Msg.CERT_GET, Msg.SCRIPT_GET])
@pytest.mark.parametrize("fds", [(-1, -1), (3, -1), (-1, 4), (3, 4), (0, -1)])
@pytest.mark.parametrize("result", [3, 0, -1])
def test_get_closes_before_open(kind, fds, result):
    events = []

    def open_file(name):
        events.append(("open", name))
        return result  # The OS can reuse the incoming fd number.

    reply = store_get(kind, (b"valid\0",), fds,
                      close_fd=lambda fd: events.append(("close", fd)),
                      open_file=open_file)
    assert events == [("close", fd) for fd in fds if fd != -1] + [("open", b"valid")]
    # Descriptor 0 is a valid one.  Only -1 means "no descriptor".
    assert reply == ((Msg.RPC_ERROR, -1) if result == -1 else (Msg.RPC_READY, result))


@pytest.mark.parametrize("kind", [Msg.CERT_STORE, Msg.SCRIPT_STORE,
                                  Msg.CERT_DELETE, Msg.SCRIPT_DELETE])
@pytest.mark.parametrize("width", [4, 8])
def test_store_and_delete_framing(kind, width):
    name = b"x" * 255
    tail = (1).to_bytes(width, "little") if kind in (Msg.CERT_STORE, Msg.SCRIPT_STORE) else b""
    data = name + b"\0" + tail
    assert store_name(kind, (data,), size_width=width) == name
    for buffers in [(data, b""), (data[:-1],), (data + b"x",), (b"x" + data,)]:
        assert store_name(kind, buffers, size_width=width) is None
