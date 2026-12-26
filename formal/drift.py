#!/usr/bin/env python3
"""List the rows of formal/MANIFEST.md whose C functions changed since their pin.

manifest.py checks that each symbol is in the C tree at the sha of its row.
It does not see that the code moved on.  This script compares, for each row,
the body of each function at the sha of the row with its body at REF.
Comments and white space do not count.

A row is "stale" when a body differs or the function is gone.  Stale means
"read the row again", not "the model is wrong".  A new caller or a change in
a function that the row does not name is not seen.  Names that are not
functions (types, macros) are not compared and are listed at the end.

Usage:
  formal/drift.py --c-tree PATH [--ref REF] [--manifest FILE]

PATH is a git clone of freeunitorg/freeunit that has the shas and REF
(default origin/master).  FREEUNIT_C_TREE can give it instead.

Exit status: 0 when the rows were compared, stale or not; 2 when they could
not be compared.
"""

import argparse
import functools
import os
import re
import sys

from manifest import HERE, git, parse_rows, ticks


def compare(tree, rows, ref):
    """Return ({row id: [changed functions]}, {names that were not compared}).

    Raise ValueError when REF or the sha of a row is not in the tree.
    """

    @functools.lru_cache(None)
    def body(rev, name):
        pattern = re.compile(r"^%s\([^;{]*\)[^;{]*\{.*?^\}" % re.escape(name),
                             re.M | re.S)
        found = git(tree, "grep", "-l", "-w", "-F", name, rev, "--", "src",
                    ":!src/test")
        for line in found.stdout.splitlines():
            path = line.split(":", 1)[1]
            m = pattern.search(git(tree, "show", "%s:%s" % (rev, path)).stdout)
            if m:
                return "".join(re.sub(r"/\*.*?\*/", "", m.group(0),
                                      flags=re.S).split())
        return None

    stale, skipped = {}, set()
    for r in rows:
        sha = ticks(r["C sha"])[0]
        for rev in (sha, ref):
            if git(tree, "cat-file", "-e", rev + "^{commit}").returncode:
                raise ValueError("%s is not in %s" % (rev, tree))
        for name in ticks(r["C symbols"]):
            if name == "none":
                continue
            old = body(sha, name)
            if old is None:
                skipped.add(name)
            elif old != body(ref, name):
                stale.setdefault(r["ID"], []).append(name)
    return stale, skipped


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--manifest", default=os.path.join(HERE, "MANIFEST.md"))
    ap.add_argument("--c-tree", default=os.environ.get("FREEUNIT_C_TREE"))
    ap.add_argument("--ref", default="origin/master")
    a = ap.parse_args()

    if not a.c_tree:
        print("error: no C tree: give --c-tree or FREEUNIT_C_TREE",
              file=sys.stderr)
        return 2
    try:
        with open(a.manifest, encoding="utf-8") as f:
            rows = parse_rows(f.read())
        if not rows:
            raise ValueError("no rows in %s" % a.manifest)
        stale, skipped = compare(a.c_tree, rows, a.ref)
    except (OSError, ValueError) as e:
        print("error: %s" % e, file=sys.stderr)
        return 2

    for rid, names in stale.items():
        print("%s | %s" % (rid, ", ".join(names)))
    print("rows: %d, stale at %s: %d" % (len(rows), a.ref, len(stale)))
    if skipped:
        print("not compared: %s" % ", ".join(sorted(skipped)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
