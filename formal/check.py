#!/usr/bin/env python3
"""Run TLC on each configuration in formal/tla and compare the results.

formal/expected.txt has one line per configuration: its name and the result
that it must give.  A result is "ok" (no error), "deadlock", "temporal"
(a temporal property is violated) or the name of the violated invariant.
A third word "slow" leaves the configuration out unless --all is given.

A mutant that stops failing is as much a failure as a model that starts to
fail.  A configuration with no line, or a line with no configuration, fails.

Usage:
  formal/check.py [--all] [--jobs N] [--jar PATH] [NAME...]

PATH is tla2tools.jar.  The TLA2TOOLS environment variable can give it
instead.

Exit status: 0 when every result is the expected one, 1 when one is not,
2 when a check cannot run.
"""

import argparse
import concurrent.futures
import glob
import os
import re
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))


def read_expected(path):
    expected = {}
    with open(path, encoding="utf-8") as f:
        for line in f:
            words = line.split("#")[0].split()
            if not words:
                continue
            if len(words) not in (2, 3) or words[2:] not in ([], ["slow"]):
                raise ValueError("bad line: %s" % line.rstrip())
            if words[0] in expected:
                raise ValueError("%s is listed twice" % words[0])
            expected[words[0]] = (words[1], len(words) == 3)
    return expected


def module_of(name):
    """FreeUnitIPC_x.cfg configures FreeUnitIPC.tla."""
    return name.split(".")[0].split("_")[0] + ".tla"


def result_of(output):
    m = re.search(r"Error: Invariant (\w+) is violated", output)
    if m:
        return m.group(1)
    m = re.search(r"Error: Action property (\w+) is violated", output)
    if m:
        return m.group(1)
    if "Error: Deadlock reached" in output:
        return "deadlock"
    if re.search(r"Error: Temporal propert(y|ies)[\w ,]* w(as|ere) violated", output):
        return "temporal"
    if "Model checking completed. No error has been found" in output:
        return "ok"
    return "error"


def run(name, jar, tla_dir):
    # A mutant can leave trace files behind, so TLC runs in a copy.  TLC
    # also writes its standard modules to java.io.tmpdir, so each run needs
    # its own, or a parallel run can read a module that is half written.
    with tempfile.TemporaryDirectory() as tmp:
        work = shutil.copytree(tla_dir, os.path.join(tmp, "tla"))
        p = subprocess.run(
            ["java", "-XX:+UseSerialGC", "-Djava.io.tmpdir=" + tmp,
             "-cp", jar, "tlc2.TLC",
             "-workers", "1", "-metadir", os.path.join(tmp, "meta"),
             "-config", name, module_of(name)],
            cwd=work, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            universal_newlines=True, errors="replace")
    return result_of(p.stdout), p.stdout


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--all", action="store_true", help="also the slow ones")
    ap.add_argument("--jobs", type=int, default=os.cpu_count() or 1)
    ap.add_argument("--jar", default=os.environ.get("TLA2TOOLS"))
    ap.add_argument("names", nargs="*", metavar="NAME")
    a = ap.parse_args()

    tla_dir = os.path.join(HERE, "tla")
    if not a.jar or not os.path.isfile(a.jar):
        print("CANNOT CHECK: give tla2tools.jar with --jar or TLA2TOOLS",
              file=sys.stderr)
        return 2
    try:
        expected = read_expected(os.path.join(HERE, "expected.txt"))
    except (OSError, ValueError) as e:
        print("CANNOT CHECK: %s" % e, file=sys.stderr)
        return 2

    found = {os.path.basename(p)
             for p in glob.glob(os.path.join(tla_dir, "*.cfg"))}
    bad = ["%s: no line in expected.txt" % n for n in sorted(found - set(expected))]
    bad += ["%s: not in formal/tla" % n for n in sorted(set(expected) - found)]

    names = a.names or sorted(
        n for n, (_, slow) in expected.items() if a.all or not slow)
    unknown = [n for n in names if n not in found or n not in expected]
    bad += ["%s: cannot run" % n for n in unknown if n in a.names]
    names = [n for n in names if n not in unknown]

    jar = os.path.abspath(a.jar)
    with concurrent.futures.ThreadPoolExecutor(max(1, a.jobs)) as pool:
        futures = {pool.submit(run, n, jar, tla_dir): n for n in names}
        for f in concurrent.futures.as_completed(futures):
            name = futures[f]
            got, output = f.result()
            want = expected[name][0]
            print("%-4s %s: %s" % ("ok" if got == want else "FAIL", name, got),
                  flush=True)
            if got != want:
                bad.append("%s: expected %s, got %s" % (name, want, got))
                print(output[-3000:], file=sys.stderr)

    for line in bad:
        print("FAIL: " + line, file=sys.stderr)
    print("%d configurations run, %d failures" % (len(names), len(bad)))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
