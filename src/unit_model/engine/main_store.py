"""Store message framing and GET descriptor ownership after sender validation.

C code at FreeUnit master ecb16cbf: nxt_cert_store_name()
(src/nxt_cert.c:1698), nxt_script_store_name() (src/nxt_script.c:548) and the
two GET handlers (src/nxt_cert.c:1539-1607, src/nxt_script.c:626-687).
"""

from collections.abc import Callable
from struct import calcsize

from unit_model.c_types import PortMsgType as Msg

_GET = (Msg.CERT_GET, Msg.SCRIPT_GET)
_STORE = (Msg.CERT_STORE, Msg.SCRIPT_STORE)
_DELETE = (Msg.CERT_DELETE, Msg.SCRIPT_DELETE)


def store_name(
    kind: Msg,
    buffers: tuple[bytes, ...],
    *,
    size_width: int = calcsize("N"),
) -> bytes | None:
    """Return the path component. STORE payload size policy belongs to the caller."""
    if kind not in _GET + _STORE + _DELETE:
        raise ValueError("expected a certificate or script store message")
    if len(buffers) != 1:
        return None
    name, nul, tail = buffers[0].partition(b"\0")
    if not nul or len(tail) != (size_width if kind in _STORE else 0):
        return None
    if not 1 <= len(name) <= 255 or name.startswith(b".") or b"/" in name:
        return None
    return name


def store_get(
    kind: Msg,
    buffers: tuple[bytes, ...],
    fds: tuple[int, int],
    *,
    close_fd: Callable[[int], None],
    open_file: Callable[[bytes], int],
) -> tuple[Msg, int]:
    """Model the reply before port handoff. The callbacks use -1 for no fd."""
    if kind not in _GET:
        raise ValueError("expected CERT_GET or SCRIPT_GET")
    for fd in fds:
        if fd != -1:
            close_fd(fd)
    name = store_name(kind, buffers)
    reply_fd = -1 if name is None else open_file(name)
    if reply_fd == -1:
        return Msg.RPC_ERROR, -1
    return Msg.RPC_READY, reply_fd
