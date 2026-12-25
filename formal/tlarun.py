#!/usr/bin/env python3
"""Run one TLA+ model of this repository and print one line of JSON.

  tlarun.py list                          the models and their variants
  tlarun.py run FreeUnitIdle              formal/tla/FreeUnitIdle.cfg
  tlarun.py run FreeUnitIdle master       formal/tla/FreeUnitIdle_master.cfg
  tlarun.py all                           every configuration, one line each

The source is the working tree, or with --ref a commit of this clone: only the
.tla and .cfg files of formal/tla are taken from it.  A model or a variant is
accepted only by a name that is in that source.  --dir takes a local
directory instead, for a model that is not committed yet.

TLC comes from $TLA2TOOLS (the path of tla2tools.jar), Java from $TLARUN_JAVA
or the PATH.  A run has limits of memory (--mem, MB), time (--time, seconds)
and disk (--disk, MB), and only one run goes at a time: a second one waits.
With --container NAME (or $TLARUN_CONTAINER) Java runs in a docker container
that stays up between runs: docker exec, no Java on the host.  The container
is made on the first run from $TLARUN_IMAGE (default eclipse-temurin:21-jre),
with no network and no capabilities.  `docker rm -f NAME` removes it.

A run uses 4 processors at most (--cpus, or --workers): TLC workers, the Java
runtime and the container all get the same number.

The scratch files are under ~/.cache/tlarun, not in /tmp, which may be RAM.  bubblewrap, if installed, takes away the network
and the write access to everything but the scratch directory.

Exit status: 0 the model passed, 1 a property is violated, 2 no verdict
(limit, error, unknown name).
"""

import argparse
import fcntl
import json
import os
import pwd
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
NAME = re.compile(r"^[A-Za-z0-9]+$")
VARIANT = re.compile(r"^[A-Za-z0-9_]+$")
FILE = re.compile(r"^[A-Za-z0-9_]+\.(tla|cfg)$")


def fail(msg):
    print(json.dumps({"result": "error", "error": msg}))
    sys.exit(2)


def git(*args):
    p = subprocess.run(["git", "-C", ROOT] + list(args), capture_output=True)
    if p.returncode != 0:
        fail("git %s: %s" % (args[0], p.stderr.decode(errors="replace")[:200]))
    return p.stdout


def fetch_source(args, dst):
    """Copy the .tla and .cfg files into dst; return a label of the source."""
    if args.ref:
        sha = git("rev-parse", "--verify", "--end-of-options",
                  args.ref + "^{commit}").decode().strip()
        for line in git("ls-tree", sha, "formal/tla/").decode().splitlines():
            meta, path = line.split("\t", 1)
            mode, kind, blob = meta.split()
            name = os.path.basename(path)
            # Regular files only: no links, no Java overrides.
            if kind == "blob" and mode.startswith("100") and FILE.match(name):
                with open(os.path.join(dst, name), "wb") as f:
                    f.write(git("cat-file", "blob", blob))
        return sha[:12]

    src = args.dir or os.path.join(HERE, "tla")
    for name in os.listdir(src):
        path = os.path.join(src, name)
        if FILE.match(name) and os.path.isfile(path) \
                and not os.path.islink(path):
            shutil.copyfile(path, os.path.join(dst, name))
    if args.dir:
        return "dir"
    sha = git("rev-parse", "--short=12", "HEAD").decode().strip()
    dirty = git("status", "--porcelain", "--", "formal/tla").strip()
    return sha + ("+dirty" if dirty else "")


def models(src):
    """{module: {variant: cfg file}}; the variant of module.cfg is ''."""
    names = os.listdir(src)
    tla = sorted((n[:-4] for n in names if n.endswith(".tla")), key=len,
                 reverse=True)
    out = {}
    for cfg in sorted(n for n in names if n.endswith(".cfg")):
        for mod in tla:
            if cfg == mod + ".cfg" or cfg.startswith(mod + "_"):
                out.setdefault(mod, {})[cfg[len(mod) + 1:-4]] = cfg
                break
    return out


def group_rss(pgid):
    """Resident memory of a process group in MB, from /proc."""
    total = 0
    page = os.sysconf("SC_PAGE_SIZE")
    for pid in os.listdir("/proc"):
        if not pid.isdigit():
            continue
        try:
            with open("/proc/%s/stat" % pid) as f:
                st = f.read().rsplit(")", 1)[1].split()
            if int(st[2]) == pgid:
                total += int(st[21]) * page
        except (OSError, IndexError, ValueError):
            pass
    return total // (1 << 20)


def tree_size(path):
    """Size of the files under path, in MB."""
    total = 0
    for d, _, names in os.walk(path):
        for n in names:
            try:
                total += os.path.getsize(os.path.join(d, n))
            except OSError:
                pass
    return total // (1 << 20)


def mem_available():
    with open("/proc/meminfo") as f:
        for line in f:
            if line.startswith("MemAvailable:"):
                return int(line.split()[1]) // 1024
    return 0


def cache_dir():
    # The home of the password file, not $HOME: a tool that sets HOME to its
    # work folder must still meet the same lock.
    for home in (pwd.getpwuid(os.getuid()).pw_dir, os.path.expanduser("~")):
        d = os.path.join(home, ".cache", "tlarun")
        try:
            os.makedirs(d, exist_ok=True)
        except OSError:
            continue
        if os.access(d, os.W_OK):
            return d
    fail("no writable ~/.cache/tlarun")


def sandbox(work):
    if not shutil.which("bwrap"):
        return []
    cmd = ["bwrap", "--unshare-all", "--die-with-parent",
           "--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc",
           "--tmpfs", "/tmp", "--bind", work, work, "--chdir", work]
    probe = subprocess.run(cmd + ["true"], capture_output=True)
    return cmd if probe.returncode == 0 else []


def docker(*args):
    return subprocess.run(["docker"] + list(args), capture_output=True,
                          text=True)


def warm(name, cpus):
    """Start the container, or make it on the first use; limit its CPUs."""
    p = docker("inspect", "-f", "{{.State.Running}}{{range .Mounts}}"
               " {{.Destination}}{{end}}", name)
    if p.returncode != 0:
        image = os.environ.get("TLARUN_IMAGE") or "eclipse-temurin:21-jre"
        p = docker("run", "-d", "--name", name, "--network", "none",
                   "--read-only", "--tmpfs", "/tmp", "--cap-drop", "ALL",
                   "--security-opt", "no-new-privileges", "--memory", "4g",
                   "--user", "%d:%d" % (os.getuid(), os.getgid()),
                   "-v", "%s:%s" % (cache_dir(), cache_dir()),
                   image, "sleep", "infinity")
    else:
        running, *mounts = p.stdout.split()
        if cache_dir() not in mounts:
            fail("container %s was not made by this script: docker rm -f %s"
                 % (name, name))
        if running != "true":
            p = docker("start", name)
    if p.returncode == 0:
        p = docker("update", "--cpus", str(cpus), name)
    if p.returncode != 0:
        fail("docker: " + p.stderr[:200])


def container_rss(name):
    """Resident memory of the processes of the container in MB."""
    p = docker("top", name, "-eo", "pid,rss")
    return sum(int(f[1]) for f in (x.split() for x in p.stdout.splitlines()[1:])
               if len(f) == 2) // 1024


def parse(out, rc):
    r = {"result": "error", "violated": None}
    m = re.findall(r"([\d,]+) states generated.*?([\d,]+) distinct states "
                   r"found.*?([\d,]+) states left", out)
    if m:
        r["states_generated"], r["states_distinct"], r["left_on_queue"] = \
            (int(x.replace(",", "")) for x in m[-1])
    m = re.search(r"depth of the complete state graph search is (\d+)", out)
    if m:
        r["depth"] = int(m.group(1))

    for pat, kind in ((r"Invariant (\S+) is violated", "invariant"),
                      (r"Temporal property (\S+) was violated", "temporal"),
                      (r"Action property (.+?) is violated", "action"),
                      (r"Assumption (.+?) is false", "assumption"),
                      (r"Deadlock reached()", "deadlock"),
                      (r"Temporal properties were violated()", "temporal")):
        m = re.search(pat, out)
        if m:
            r.update(result="fail", kind=kind, violated=m.group(1) or kind)
            break
    else:
        if rc == 0 and "No error has been found" in out:
            r["result"] = "pass"
        else:
            m = re.search(r"^(Error: .*(?:\n.+)?)", out, re.M)
            r["error"] = (m.group(1) if m else out[-300:])[:300]
    m = re.search(r"^TLC2 Version (.+?)(?: \(|$)", out, re.M)
    if m:
        r["tlc"] = m.group(1)
    return r


def run_one(args, src, cfg, mod):
    if mem_available() < args.mem:
        return {"result": "error", "violated": None,
                "error": "less than --mem MB of memory is available"}
    work = tempfile.mkdtemp(prefix="run-", dir=cache_dir())
    try:
        for name in os.listdir(src):
            shutil.copy(os.path.join(src, name), work)
        log = os.path.join(work, "tlc.out")
        jar = os.environ.get("TLA2TOOLS", "")
        if not os.path.isfile(jar):
            fail("TLA2TOOLS is not the path of tla2tools.jar")
        jar = os.path.realpath(jar)
        # The jar may lie under /tmp, which the sandbox hides.
        shutil.copy(jar, os.path.join(work, "tla2tools.jar"))
        heap = max(args.mem - 256, 128) * 2 // 3
        box = args.container
        if box:
            warm(box, args.cpus)
            cmd = ["docker", "exec", "-w", work, box, "java"]
            boxed = True
        else:
            java = os.environ.get("TLARUN_JAVA") or shutil.which("java")
            if not java:
                fail("no java: set TLARUN_JAVA or use --container")
            cmd = sandbox(work)
            boxed = bool(cmd)
            cmd += [os.path.realpath(java)]
        cmd += ["-XX:+UseParallelGC", "-XX:ActiveProcessorCount=%d" % args.cpus,
                "-Xss8m", "-Xmx%dm" % heap,
                "-XX:MaxDirectMemorySize=%dm" % max(heap // 2, 64),
                "-Djava.io.tmpdir=" + work, "-cp", "tla2tools.jar", "tlc2.TLC",
                "-workers", str(args.cpus), "-metadir",
                os.path.join(work, "states"), "-noGenerateSpecTE",
                "-config", cfg, mod + ".tla"]
        start = time.monotonic()
        peak = 0
        limit = None
        checked = start
        with open(log, "wb") as out:
            p = subprocess.Popen(cmd, cwd=work, stdout=out,
                                 stderr=subprocess.STDOUT,
                                 stdin=subprocess.DEVNULL,
                                 start_new_session=True)
            try:
                while p.poll() is None:
                    rss = container_rss(box) if box else group_rss(p.pid)
                    peak = max(peak, rss)
                    if rss > args.mem:
                        limit = "memory"
                    elif time.monotonic() - start > args.time:
                        limit = "timeout"
                    elif time.monotonic() - checked > 2:
                        checked = time.monotonic()
                        if tree_size(work) > args.disk:
                            limit = "disk"
                    if limit:
                        break
                    time.sleep(0.1)
            finally:
                if p.poll() is None:
                    # Killing docker exec leaves Java running inside.
                    if box:
                        docker("kill", box)
                    os.killpg(p.pid, signal.SIGKILL)
                p.wait()
        seconds = round(time.monotonic() - start, 1)
        with open(log, errors="replace") as f:
            text = f.read()
        r = parse(text, p.returncode)
        if limit:
            r.update(result=limit, violated=None)
            r.pop("error", None)
            r.pop("kind", None)
        elif "java.lang.OutOfMemoryError" in text:
            r.update(result="memory")
        r.update(seconds=seconds, peak_mb=peak, sandbox=boxed)
        if args.log:
            shutil.copy(log, args.log)
        return r
    finally:
        shutil.rmtree(work, ignore_errors=True)


def lock():
    f = open(os.path.join(cache_dir(), "lock"), "w")
    fcntl.flock(f, fcntl.LOCK_EX)
    return f


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("cmd", choices=["list", "run", "all"])
    ap.add_argument("model", nargs="?")
    ap.add_argument("variant", nargs="?", default="")
    g = ap.add_mutually_exclusive_group()
    g.add_argument("--ref", help="a commit or branch of this clone")
    g.add_argument("--dir", help="a local directory with .tla and .cfg")
    ap.add_argument("--mem", type=int, default=2048, help="MB (default 2048)")
    ap.add_argument("--time", type=int, default=600, help="s (default 600)")
    ap.add_argument("--disk", type=int, default=4096, help="MB (default 4096)")
    ap.add_argument("--cpus", "--workers", type=int, dest="cpus",
                    default=int(os.environ.get("TLARUN_CPUS") or 4),
                    help="processors of a run (default 4)")
    ap.add_argument("--container", default=os.environ.get("TLARUN_CONTAINER"),
                    help="run Java in this docker container")
    ap.add_argument("--log", help="copy the TLC output to this file")
    args = ap.parse_args()
    args.cpus = min(max(args.cpus, 1), os.cpu_count() or 1)
    if args.container and not re.match(r"^[A-Za-z0-9][A-Za-z0-9_.-]*$",
                                       args.container):
        fail("bad container name")

    with tempfile.TemporaryDirectory(prefix="tlarun-src-") as src:
        label = fetch_source(args, src)
        known = models(src)
        if args.cmd == "list":
            print(json.dumps({"source": label, "models":
                              {m: sorted(v) for m, v in known.items()}}))
            return 0
        if args.cmd == "run":
            if not (args.model and NAME.match(args.model)
                    and args.model in known):
                fail("unknown model")
            if args.variant and not VARIANT.match(args.variant):
                fail("unknown variant")
            if args.variant not in known[args.model]:
                fail("unknown variant")
            todo = [(args.model, args.variant)]
        else:
            todo = [(m, v) for m in sorted(known) for v in sorted(known[m])]

        worst = 0
        held = lock()
        try:
            for mod, variant in todo:
                r = {"model": mod, "variant": variant, "source": label}
                r.update(run_one(args, src, known[mod][variant], mod))
                print(json.dumps(r), flush=True)
                worst = max(worst, {"pass": 0, "fail": 1}.get(r["result"], 2))
        finally:
            held.close()
        return worst


if __name__ == "__main__":
    sys.exit(main())
