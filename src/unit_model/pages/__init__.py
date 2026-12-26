"""Pages: does a request make the allocator give memory back to the kernel?

capture() runs a built unitd (on glibc) with a shim that logs its heap calls.
measure() replays such a trace on the real allocator of a libc (musl or
glibc) with several connections and counts munmap/madvise per request.

Not in a trace: other threads, what the process allocated before the
capture, the real order of concurrent requests.  A high number is a question
about the C code; only a running unitd answers it (PRINCIPLES.md 4).
"""

from __future__ import annotations

import collections
import http.client
import json
import os
import re
import shutil
import socket
import ssl
import statistics
import subprocess
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
MODES = ("return", "proxy", "tls")
PORT, BACK = 18080, 18081


def build_replay(cc: str, outdir: str) -> str:
    """Build replay.c with "musl-gcc" or "gcc"."""
    out = os.path.join(outdir, "replay-" + os.path.basename(cc))
    subprocess.run([cc, "-O2", "-static", os.path.join(HERE, "replay.c"),
                    "-o", out], check=True)
    return out


def header(trace: str) -> dict:
    with open(trace) as f:
        return dict(re.findall(r"(\w+)=(\S+)", f.readline()))


def measure(replay: str, trace: str, conns: int = 4, seeds: int = 9) -> dict:
    """Unmaps per request in steady state, one value per seed ("start")."""
    requests = int(header(trace)["requests"])
    passes = max(1, 1000 // requests)
    per_start, sizes = [], collections.Counter()

    for seed in range(seeds):
        with tempfile.NamedTemporaryFile("r") as log:
            subprocess.run(["strace", "-o", log.name,
                            "-e", "trace=munmap,madvise,write",
                            replay, trace, str(conns), str(passes), str(seed)],
                           check=True)
            count, marks = 0, 0
            for line in log:
                if '"MARK"' in line:
                    marks += 1
                elif marks == 1 and line.startswith(("munmap(", "madvise(")):
                    count += 1
                    sizes[int(line.split(",")[1].split(")")[0])] += 1

        if marks != 2:
            raise RuntimeError("replay did not finish: " + trace)

        per_start.append(count / (requests * passes * conns))

    return {"median": statistics.median(per_start), "max": max(per_start),
            "sizes": [size for size, _ in sizes.most_common(3)]}


def _events(lines):
    """Shim lines of the busiest thread (the router engine) as a trace."""
    calls = [line.split() for line in lines]
    threads = collections.Counter((c[0], c[1]) for c in calls)
    if not threads:
        raise RuntimeError("the shim logged nothing")
    busiest = threads.most_common(1)[0][0]
    live, out, next_id = {}, [], 0

    for pid, tid, op, size, align, ptr, old in calls:
        if (pid, tid) != busiest:
            continue

        freed = ptr if op == "f" else old if op == "r" else None
        if freed in live:
            out.append("f %d" % live.pop(freed))

        if op != "f":
            live[ptr] = next_id
            out.append("a %s %s %d" % (size, align, next_id) if op == "a"
                       else "m %s %d" % (size, next_id))
            next_id += 1

    return out


class _Control(http.client.HTTPConnection):
    def __init__(self, path):
        super().__init__("localhost")
        self.path = path

    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX)
        self.sock.connect(self.path)


def capture(src: str, mode: str, out: str, requests: int = 10) -> None:
    """Write the trace of "requests" keep-alive requests to "out".

    src is a FreeUnit tree with build/sbin/unitd (--openssl for "tls"),
    mode is one of MODES.  Uses ports 18080 and 18081.
    """
    assert mode in MODES

    with tempfile.TemporaryDirectory() as d:
        shim = d + "/shim.so"
        subprocess.run(["gcc", "-O2", "-shared", "-fPIC",
                        os.path.join(HERE, "shim.c"), "-o", shim], check=True)
        flag, log = d + "/flag", d + "/heap"
        with open(flag, "w") as f:
            f.write("0")
        os.mkdir(d + "/state")

        unitd = subprocess.Popen(
            [os.path.join(src, "build/sbin/unitd"), "--no-daemon",
             "--control", "unix:" + d + "/ctl", "--pid", d + "/pid",
             "--log", d + "/unit.log", "--statedir", d + "/state",
             "--tmpdir", d, "--modulesdir", d],
            env=dict(os.environ, LD_PRELOAD=shim, PAGES_FLAG=flag,
                     PAGES_LOG=log),
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            _drive(d, mode, flag, requests)
        finally:
            unitd.terminate()
            unitd.wait()

        with open(log) as f:
            events = _events(f)

    commit = subprocess.run(["git", "-C", src, "rev-parse", "--short=9",
                             "HEAD"], capture_output=True, text=True).stdout
    with open(out, "w") as f:
        f.write("# commit=%s mode=%s requests=%d\n"
                % (commit.strip() or "unknown", mode, requests))
        f.writelines(e + "\n" for e in events)


def _drive(d: str, mode: str, flag: str, requests: int) -> None:
    def put(path, body):
        control = _Control(d + "/ctl")
        control.request("PUT", path, body)
        response = control.getresponse()
        text = response.read()
        if response.status != 200:
            raise RuntimeError(text.decode())

    def mark(value):
        time.sleep(0.3)
        with open(flag, "r+") as f:
            f.write(value)

    for _ in range(100):
        if os.path.exists(d + "/ctl"):
            break
        time.sleep(0.05)

    listener = {"pass": "routes/front"}

    if mode == "tls":
        subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048",
                        "-nodes", "-days", "1", "-subj", "/CN=localhost",
                        "-keyout", d + "/key", "-out", d + "/cert"],
                       check=True, capture_output=True)
        with open(d + "/cert", "rb") as c, open(d + "/key", "rb") as k:
            put("/certificates/pages", c.read() + k.read())
        listener["tls"] = {"certificate": "pages"}

    ok = {"action": {"return": 200}}
    front = ({"action": {"proxy": "http://127.0.0.1:%d" % BACK}}
             if mode == "proxy" else ok)
    put("/config", json.dumps({
        "listeners": {"127.0.0.1:%d" % PORT: listener,
                      "127.0.0.1:%d" % BACK: {"pass": "routes/back"}},
        "routes": {"front": [front], "back": [ok]}}))

    client = (http.client.HTTPSConnection(
                  "127.0.0.1", PORT, context=ssl._create_unverified_context())
              if mode == "tls"
              else http.client.HTTPConnection("127.0.0.1", PORT))

    def get():
        client.request("GET", "/")
        response = client.getresponse()
        response.read()
        if response.status != 200:
            raise RuntimeError("status %d" % response.status)

    for _ in range(200):
        get()
    mark("1")
    for _ in range(requests):
        get()
    mark("0")
    client.close()


def have(*tools: str) -> bool:
    return all(shutil.which(t) for t in tools)
