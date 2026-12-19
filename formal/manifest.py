#!/usr/bin/env python3
"""Print the rows of formal/MANIFEST.md and check them against the C tree.

The script runs offline.  It reads the manifest, prints one line per row
(row id, model commit, C sha, C symbols, assumptions, mutant, status) and
checks:

  - the C sha in the manifest header is the pin in formal/README.md;
  - the C sha of each row is the pin or a sha that formal/README.md names;
  - each C symbol of a row is in src/ of the C tree at the sha of the row
    (git grep -w, a symbol name, never a line number);
  - each mutant configuration that a row names is a file in formal/tla;
  - a row with status "closed" names a mutant; no row says "verified";
  - formal/tla did not change since the model commit of the header.

Usage:
  formal/manifest.py --c-tree PATH [--manifest FILE] [--readme FILE]

PATH is a git clone of freeunitorg/freeunit that has the shas.  The
FREEUNIT_C_TREE environment variable can give it instead.

Exit status: 0 when every check passes, 1 on a drift (sha mismatch, a
missing symbol, a missing configuration, a bad status), 2 when a check
cannot run (no C tree, an unreadable file, a manifest with no rows).
"""

import argparse
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

COLUMNS = ["ID", "Env", "Property", "Invariant", "Config", "C sha",
           "C symbols", "Assumptions", "Mutant", "Status", "Doc"]
STATUSES = {"closed", "open", "unknown"}
NO_MUTANT = {"none", "unknown"}


def cells(line):
    return [c.strip() for c in line.strip().strip("|").split("|")]


def ticks(text):
    """The names in backticks of a cell, or the bare words if there are none."""
    names = re.findall(r"`([^`]+)`", text)
    return names if names else [w for w in re.split(r"[,\s]+", text) if w]


def header_value(text, key):
    m = re.search(r"^%s:\s*`?([0-9a-f]{7,40})`?" % re.escape(key), text, re.M)
    return m.group(1) if m else None


def readme_pin(text):
    m = re.search(r"^## C revision\s*$(.*?)^## ", text, re.M | re.S)
    if not m:
        return None
    m = re.search(r"`([0-9a-f]{7,40})`", m.group(1))
    return m.group(1) if m else None


def same_sha(a, b):
    n = min(len(a), len(b))
    return n >= 7 and a[:n] == b[:n]


def parse_rows(text):
    rows = []
    head = None
    for line in text.splitlines():
        if not line.startswith("|"):
            head = None if not line.strip() else head
            continue
        c = cells(line)
        if c == COLUMNS:
            head = c
            continue
        if head is None or set("".join(c)) <= set("-: "):
            continue
        if len(c) != len(COLUMNS):
            raise ValueError("row has %d cells, not %d: %s"
                             % (len(c), len(COLUMNS), line))
        rows.append(dict(zip(COLUMNS, c)))
    return rows


def git(tree, *args):
    return subprocess.run(["git", "-C", tree] + list(args),
                          stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                          universal_newlines=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--manifest", default=os.path.join(HERE, "MANIFEST.md"))
    ap.add_argument("--readme", default=os.path.join(HERE, "README.md"))
    ap.add_argument("--c-tree", default=os.environ.get("FREEUNIT_C_TREE"))
    a = ap.parse_args()

    try:
        text = open(a.manifest, encoding="utf-8").read()
        readme = open(a.readme, encoding="utf-8").read()
        rows = parse_rows(text)
    except (OSError, ValueError) as e:
        print("error: %s" % e, file=sys.stderr)
        return 2

    model = header_value(text, "Model commit")
    csha = header_value(text, "C sha")
    pin = readme_pin(readme)
    drift = []
    cant = []

    if not rows:
        cant.append("no rows in %s" % a.manifest)
    if not model or not csha:
        cant.append("the header needs 'Model commit:' and 'C sha:'")
    if not pin:
        cant.append("no sha in the 'C revision' section of %s" % a.readme)
    if csha and pin and not same_sha(csha, pin):
        drift.append("C sha %s in the manifest is not the README pin %s"
                     % (csha, pin))

    readme_shas = set(re.findall(r"`([0-9a-f]{7,40})`", readme))
    if a.c_tree and not os.path.isdir(a.c_tree):
        cant.append("C tree %s is not a directory" % a.c_tree)
        a.c_tree = None
    if not a.c_tree:
        cant.append("no C tree: give --c-tree or FREEUNIT_C_TREE; "
                    "symbols not checked")

    if model and git(ROOT, "rev-parse", "--git-dir").returncode == 0:
        if git(ROOT, "cat-file", "-e", model + "^{commit}").returncode != 0:
            print("note: model commit %s is not in this clone; "
                  "formal/tla not compared" % model, file=sys.stderr)
        elif git(ROOT, "diff", "--quiet", model, "--",
                 "formal/tla").returncode != 0:
            drift.append("formal/tla changed since model commit %s" % model)

    seen = set()
    for r in rows:
        rid = r["ID"]
        if rid in seen:
            drift.append("%s: duplicate row id" % rid)
        seen.add(rid)

        sha = ticks(r["C sha"])[0] if r["C sha"] else ""
        if csha and not same_sha(sha, csha) and \
                not any(same_sha(sha, s) for s in readme_shas):
            drift.append("%s: C sha %s is not the pin and not in the README"
                         % (rid, sha))

        syms = [s for s in ticks(r["C symbols"]) if s != "none"]
        state = []
        if a.c_tree and syms:
            if git(a.c_tree, "cat-file", "-e",
                   sha + "^{commit}").returncode != 0:
                drift.append("%s: C sha %s is not in %s"
                             % (rid, sha, a.c_tree))
            else:
                for s in syms:
                    g = git(a.c_tree, "grep", "-q", "-w", "-F", s, sha,
                            "--", "src")
                    if g.returncode != 0:
                        drift.append("%s: symbol %s not found at %s"
                                     % (rid, s, sha))
                        state.append(s + "?")
                    else:
                        state.append(s)
        else:
            state = syms or ["none"]

        status = r["Status"].lower()
        mutant = r["Mutant"]
        mcfgs = re.findall(r"`([A-Za-z0-9_]+\.cfg)`", mutant)
        if status not in STATUSES:
            drift.append("%s: status %r is not one of %s"
                         % (rid, r["Status"], sorted(STATUSES)))
        if "verified" in (status + " " + mutant).lower():
            drift.append("%s: a row cannot say 'verified'" % rid)
        if status == "closed" and (not mcfgs or
                                   mutant.split()[0].lower() in NO_MUTANT):
            drift.append("%s: closed with no named mutant" % rid)
        for f in mcfgs + re.findall(r"`([A-Za-z0-9_]+\.cfg)`", r["Config"]):
            if not os.path.isfile(os.path.join(HERE, "tla", f)):
                drift.append("%s: configuration %s is not in formal/tla"
                             % (rid, f))

        assume = "; ".join(x.strip().replace("`", "")
                           for x in r["Assumptions"].split(";")
                           if x.strip())
        mut = re.sub(r"`", "", mutant)
        print("%s | model %s | C %s | %s | assumes: %s | mutant: %s | %s"
              % (rid, model, sha, ", ".join(state), assume, mut, status))

    counts = {s: sum(1 for r in rows if r["Status"].lower() == s)
              for s in sorted(STATUSES)}
    print("rows: %d (%s)" % (len(rows), ", ".join(
        "%s %d" % kv for kv in counts.items())))
    for d in drift:
        print("DRIFT: " + d, file=sys.stderr)
    for c in cant:
        print("CANNOT CHECK: " + c, file=sys.stderr)
    if drift:
        return 1
    if cant:
        return 2
    print("ok: C sha %s matches formal/README.md; every symbol found" % csha)
    return 0


if __name__ == "__main__":
    sys.exit(main())
