#!/usr/bin/env python3
"""Ask for a TLC run over HTTP; another machine takes the job and runs it.

The server is a WSGI application (the callable `application`).  It only keeps
a queue of names and results; it never runs TLC.  The worker asks the server
for work, so the machine that runs TLC needs no open port.

  POST /run      {"model": "...", "variant": "...", "ref": "...", "wait": 50,
                  "mem": 2048, "time": 600}
                 caller key; 202 and the job, or 200 when it is done in time
  GET  /run/ID   caller key; the job
  POST /take     worker key; the oldest queued job, or 204
  POST /done/ID  worker key; the result of the job

The key goes in "Authorization: Bearer KEY".  The server reads TLAHOOK_DIR:
the files call.sha256 and worker.sha256 hold the SHA-256 of the two keys, and
jobs/ holds the queue.  Only names travel; no model text or code is accepted.
A ref is a branch or a commit that is on a branch of origin, so a worker runs
only what the repository already has.

  tlahook.py key FILE               make a key in FILE, print only its hash
  tlahook.py work URL KEYFILE       the worker: take jobs, run tlarun.py
      --once        take at most one job

The same queue works on one machine without a server, in TLAHOOK_DIR
(default ~/.cache/tlahook).  Who adds a job needs no right to run it:

  tlahook.py add MODEL [VARIANT] [--ref REF]   queue one configuration
  tlahook.py add all --ref REF                 queue every configuration
  tlahook.py drain                             run the queued jobs, then stop
  tlahook.py show [ID]                         one job, or all, one line each
"""

import hashlib
import hmac
import json
import os
import re
import secrets
import subprocess
import sys
import time
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
MODEL = re.compile(r"[A-Za-z0-9]{1,64}")
VARIANT = re.compile(r"[A-Za-z0-9_]{0,64}")
REF = re.compile(r"[A-Za-z0-9][A-Za-z0-9_./-]{0,99}")
ID = re.compile(r"[0-9]{13}-[0-9a-f]{8}")
BODY = 4096
QUEUE = 100        # queued jobs at most
KEEP = 500         # job files at most
WAIT = 50          # seconds a POST /run may wait for the result
STALE = 3600       # a taken job without a result goes back to "lost"
RESULT_KEYS = ("result", "violated", "kind", "source", "states_generated",
               "states_distinct", "left_on_queue", "depth", "seconds",
               "peak_mb", "sandbox", "tlc", "error")
LIMITS = {"mem": (256, 3072, 2048), "time": (10, 900, 600)}


def root():
    return os.environ.get("TLAHOOK_DIR") or \
        os.path.join(os.path.expanduser("~"), ".cache", "tlahook")


def jobs_dir():
    d = os.path.join(root(), "jobs")
    os.makedirs(d, exist_ok=True)
    return d


def load(jid):
    try:
        with open(os.path.join(jobs_dir(), jid + ".json")) as f:
            job = json.load(f)
    except (OSError, ValueError):
        return None
    if job["state"] == "taken" and time.time() - job["taken"] > STALE:
        job["state"] = "lost"
    return job


def save(job):
    path = os.path.join(jobs_dir(), job["id"] + ".json")
    tmp = "%s.%s" % (path, secrets.token_hex(4))
    with open(tmp, "w") as f:
        json.dump(job, f)
    os.replace(tmp, path)


def ids():
    return sorted(n[:-5] for n in os.listdir(jobs_dir())
                  if n.endswith(".json"))


def has_key(environ, who):
    given = environ.get("HTTP_AUTHORIZATION", "")
    if not given.startswith("Bearer "):
        return False
    try:
        with open(os.path.join(root(), who + ".sha256")) as f:
            want = f.read().strip()
    except OSError:
        return False
    got = hashlib.sha256(given[7:].encode()).hexdigest()
    return hmac.compare_digest(got, want)


def reply(start_response, status, obj=None):
    body = b"" if obj is None else json.dumps(obj).encode() + b"\n"
    start_response(status, [("Content-Type", "application/json"),
                            ("Content-Length", str(len(body))),
                            ("Cache-Control", "no-store")])
    return [body]


def read_body(environ):
    try:
        n = int(environ.get("CONTENT_LENGTH") or 0)
        if not 0 <= n <= BODY:
            return None
        obj = json.loads(environ["wsgi.input"].read(n) or b"{}")
    except (ValueError, RecursionError):
        return None
    return obj if isinstance(obj, dict) else None


def new_job(body):
    fields = {}
    for name, rx, default in (("model", MODEL, None), ("variant", VARIANT, ""),
                              ("ref", REF, "origin/main")):
        value = body.get(name, default)
        if not isinstance(value, str) or not rx.fullmatch(value):
            return None
        fields[name] = value
    for name, (low, high, default) in LIMITS.items():
        value = body.get(name, default)
        if type(value) is not int:
            return None
        fields[name] = min(max(value, low), high)
    now = time.time()
    fields.update(id="%013d-%s" % (now * 1000, secrets.token_hex(4)),
                  state="queued", created=int(now))
    return fields


def take():
    """Mark the oldest queued job as taken and return it, or None."""
    for i in ids():
        job = load(i)
        if job and job["state"] == "queued":
            # One winner: the marker can be created only once.
            mark = os.path.join(jobs_dir(), i + ".taken")
            try:
                os.close(os.open(mark, os.O_CREAT | os.O_EXCL))
            except FileExistsError:
                continue
            job.update(state="taken", taken=int(time.time()))
            save(job)
            os.unlink(mark)
            return job
    return None


def finish(job, answer):
    job.update(state="done", done=int(time.time()),
               answer={k: answer[k] for k in RESULT_KEYS if k in answer})
    save(job)


def application(environ, start_response):
    method = environ.get("REQUEST_METHOD")
    parts = environ.get("PATH_INFO", "").strip("/").split("/")
    worker = parts[0] in ("take", "done")
    if not has_key(environ, "worker" if worker else "call"):
        return reply(start_response, "401 Unauthorized", {"error": "key"})

    if method == "GET" and len(parts) == 2 and parts[0] == "run":
        job = load(parts[1]) if ID.fullmatch(parts[1]) else None
        if job is None:
            return reply(start_response, "404 Not Found", {"error": "no job"})
        return reply(start_response, "200 OK", job)

    if method != "POST":
        return reply(start_response, "405 Method Not Allowed",
                     {"error": "method"})

    if parts == ["run"]:
        body = read_body(environ)
        job = new_job(body) if body is not None else None
        if job is None:
            return reply(start_response, "400 Bad Request",
                         {"error": "model, variant, ref or limit"})
        old = ids()
        queued = sum(1 for i in old if (load(i) or {}).get("state") == "queued")
        if queued >= QUEUE:
            return reply(start_response, "429 Too Many Requests",
                         {"error": "queue is full"})
        for i in old[:max(len(old) - KEEP + 1, 0)]:
            os.unlink(os.path.join(jobs_dir(), i + ".json"))
        save(job)
        wait = body.get("wait", 0)
        end = time.time() + (min(wait, WAIT)
                             if isinstance(wait, (int, float)) else 0)
        while time.time() < end:
            now = load(job["id"])
            if now and now["state"] == "done":
                return reply(start_response, "200 OK", now)
            time.sleep(1)
        return reply(start_response, "202 Accepted", load(job["id"]) or job)

    if parts == ["take"]:
        job = take()
        if job:
            return reply(start_response, "200 OK", job)
        return reply(start_response, "204 No Content")

    if len(parts) == 2 and parts[0] == "done" and ID.fullmatch(parts[1]):
        job = load(parts[1])
        body = read_body(environ)
        if job is None or body is None or job["state"] != "taken":
            return reply(start_response, "409 Conflict", {"error": "job"})
        finish(job, body)
        return reply(start_response, "200 OK", job)

    return reply(start_response, "404 Not Found", {"error": "path"})


def call(url, key, obj=None):
    req = urllib.request.Request(
        url, data=json.dumps(obj or {}).encode(), method="POST",
        headers={"Authorization": "Bearer " + key,
                 "Content-Type": "application/json",
                 "User-Agent": "tlahook"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r) if r.status != 204 else None


def git(*args):
    return subprocess.run(["git", "-C", HERE] + list(args),
                          capture_output=True, text=True, timeout=120)


def on_origin(ref):
    """The commit of ref if a branch of origin holds it, else None."""
    for name in ("origin/" + ref, ref):
        p = git("rev-parse", "--verify", "-q", "--end-of-options",
                name + "^{commit}")
        if p.returncode == 0:
            sha = p.stdout.strip()
            if git("for-each-ref", "--contains", sha,
                   "refs/remotes/origin").stdout.strip():
                return sha
    return None


def run_job(job):
    model, variant, ref = (str(job.get(k, ""))
                           for k in ("model", "variant", "ref"))
    if not (MODEL.fullmatch(model) and VARIANT.fullmatch(variant)
            and REF.fullmatch(ref)):
        return {"result": "error", "error": "bad name"}
    git("fetch", "-q", "--prune", "origin")
    sha = on_origin(ref)
    if not sha:
        return {"result": "error", "error": "ref is not on a branch of origin"}
    cmd = [sys.executable, os.path.join(HERE, "tlarun.py"), "run", model]
    cmd += ([variant] if variant else []) + ["--ref", sha]
    for name, (low, high, default) in LIMITS.items():
        value = job.get(name)
        if type(value) is not int:
            value = default
        cmd += ["--" + name, str(min(max(value, low), high))]
    p = subprocess.run(cmd, capture_output=True, text=True)
    try:
        return json.loads(p.stdout.splitlines()[-1])
    except (ValueError, IndexError):
        return {"result": "error", "error": "tlarun.py gave no result"}


def add(argv):
    ref = "origin/main"
    if "--ref" in argv[:-1]:
        i = argv.index("--ref")
        ref = argv[i + 1]
        argv = argv[:i] + argv[i + 2:]
    if argv == ["all"]:
        git("fetch", "-q", "--prune", "origin")
        sha = on_origin(ref)
        if not sha:
            print("ref is not on a branch of origin", file=sys.stderr)
            return 2
        p = subprocess.run([sys.executable, os.path.join(HERE, "tlarun.py"),
                            "list", "--ref", sha],
                           capture_output=True, text=True)
        todo = [(m, v) for m, vs in json.loads(p.stdout)["models"].items()
                for v in vs]
        ref = sha
    elif len(argv) in (1, 2):
        todo = [(argv[0], argv[1] if len(argv) == 2 else "")]
    else:
        print(__doc__, file=sys.stderr)
        return 2
    for model, variant in todo:
        job = new_job({"model": model, "variant": variant, "ref": ref})
        if job is None:
            print("bad name", file=sys.stderr)
            return 2
        save(job)
        print(job["id"], model, variant)
    return 0


def drain():
    while True:
        job = take()
        if not job:
            return 0
        answer = run_job(job)
        finish(job, answer)
        print(job["id"], job["model"], job["variant"], answer.get("result"),
              flush=True)


def show(argv):
    for i in argv or ids():
        job = load(i) if ID.fullmatch(i) else None
        if job:
            print(json.dumps(job))
    return 0


def work(url, keyfile, once):
    with open(keyfile) as f:
        key = f.read().strip()
    url = url.rstrip("/")
    while True:
        try:
            job = call(url + "/take", key)
            if job and ID.fullmatch(str(job.get("id", ""))):
                answer = run_job(job)
                call(url + "/done/" + job["id"], key, answer)
                print(job["id"], answer.get("result"), flush=True)
        except (OSError, ValueError, urllib.error.URLError,
                subprocess.TimeoutExpired) as e:
            job = None
            print("error: %s" % e, file=sys.stderr, flush=True)
        if once:
            return 0
        if not job:
            time.sleep(15)


def main(argv):
    if len(argv) == 2 and argv[0] == "key":
        key = secrets.token_urlsafe(32)
        with os.fdopen(os.open(argv[1], os.O_WRONLY | os.O_CREAT | os.O_EXCL,
                               0o600), "w") as f:
            f.write(key + "\n")
        print(hashlib.sha256(key.encode()).hexdigest())
        return 0
    if len(argv) >= 3 and argv[0] == "work":
        return work(argv[1], argv[2], "--once" in argv[3:])
    if argv and argv[0] == "add":
        return add(argv[1:])
    if argv == ["drain"]:
        return drain()
    if argv and argv[0] == "show":
        return show(argv[1:])
    print(__doc__, file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
