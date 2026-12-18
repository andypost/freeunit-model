"""The parent side of module discovery in FreeUnit PR 1039.

Discovery forks one child per module file (nxt_discovery_fork(),
src/nxt_application.c:618 at master fb6cb2fa).  The child loads the module,
writes a JSON array to a pipe and exits.  The parent reads while the child
writes, and stops at the end of file or when the child has exited and the
pipe is empty: a process that the module forked can hold the pipe open.

The model runs the read loop on a timeline of child events.  It does not
model the pipe capacity (the parent reads while the child writes), dlopen(),
or a failure of pipe(), fork() or waitpid().
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field

RECORD_MAX = 256 * 1024      # NXT_DISCOVERY_RECORD_MAX, :59
POLL_MS = 100                # poll(&pfd, 1, 100), :731


@dataclass(frozen=True)
class Child:
    """What one discovery child does, in ms from fork()."""

    writes: tuple[tuple[int, bytes], ...] = ()
    exit_at: int = 0
    code: int | None = 0         # exit code, or None when killed
    signal: int | None = None
    held_until: int | None = None  # a forked process keeps the pipe open


@dataclass
class Result:
    registered: dict | None
    alert: str | None
    end_ms: int
    reads: list[int] = field(default_factory=list)


def discover(child: Child, record_max: int = RECORD_MAX) -> Result:
    t = 0
    data = b''
    pending = sorted(child.writes)
    exited = False
    large = False

    def writer_open(now: int) -> bool:
        if now < child.exit_at:
            return True
        return child.held_until is not None and now < child.held_until

    reads = []

    while True:
        ready = b''.join(b for at, b in pending if at <= t)
        pending = [(at, b) for at, b in pending if at > t]

        if ready:                                   # read() > 0
            data += ready
            reads.append(t)
            if len(data) > record_max:
                large = True                        # kill(SIGKILL), :684
                break
            continue

        if not writer_open(t) and not pending:      # read() == 0
            break

        if exited:                                  # EAGAIN after waitpid
            break

        if t >= child.exit_at:                      # waitpid(WNOHANG), :712
            exited = True
            continue

        events = [at for at, _ in pending] + [child.exit_at, t + POLL_MS]
        t = min(e for e in events if e > t)         # poll(), :731

    if not exited and not large:                    # waitpid(0), :735
        t = max(t, child.exit_at)

    if large:
        return Result(None, 'large', t, reads)

    if child.signal is not None:
        return Result(None, 'signal', t, reads)

    if child.code != 0:
        return Result(None, 'code', t, reads)

    try:
        root = json.loads(data)
    except ValueError:
        root = None

    if isinstance(root, list) and len(root) == 0:   # case 0, :785
        return Result(None, None, t, reads)

    if isinstance(root, list) and len(root) == 1 and isinstance(root[0], dict):
        return Result(root[0], None, t, reads)

    return Result(None, 'not a module', t, reads)
