#!/usr/bin/env python3
"""Check that formal/messages.txt has every port message of the C tree.

A new message in freeunit is a new thing that can be lost, late or sent
twice.  This script fails until the message has a line in messages.txt, so
that somebody says which module has it, or that no module does.

A line is the name of the message and then the modules that have it, or "-".
"Module" means formal/tla/FreeUnitModule.tla and it must contain the name of
the message (underscores may be left out).  "Module:WORD" means that the
module calls the message WORD.

The check is of names only.  It does not show that a module lets the
message be lost.

Usage:
  formal/messages.py --c-tree PATH [--ref REF]

PATH is a git clone of freeunitorg/freeunit.  REF is HEAD when it is not
given.  Exit status: 0 when the list is complete, 1 when it is not, 2 when
the check cannot run.
"""

import argparse
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))


def c_messages(tree, ref):
    text = subprocess.run(
        ["git", "-C", tree, "show", ref + ":src/nxt_port.h"],
        check=True, capture_output=True, text=True).stdout
    return re.findall(
        r"\b_NXT_PORT_MSG_(\w+)\s*=\s*nxt_port_handler_idx\b", text)


def listed():
    rows = {}
    with open(os.path.join(HERE, "messages.txt"), encoding="utf-8") as f:
        for line in f:
            words = line.split("#")[0].split()
            if not words:
                continue
            if len(words) < 2 or words[0] in rows:
                raise ValueError("bad line: %s" % line.rstrip())
            rows[words[0]] = words[1:]
    return rows


def names_it(entry, message):
    module, _, word = entry.partition(":")
    path = os.path.join(HERE, "tla", "FreeUnit%s.tla" % module)
    if not os.path.exists(path):
        return False
    words = [word] if word else [message, message.replace("_", "")]
    with open(path, encoding="utf-8") as f:
        text = f.read()
    return any(re.search(r"(\b|NXT_PORT_MSG_)%s\b" % w, text) for w in words)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--c-tree", required=True)
    parser.add_argument("--ref", default="HEAD")
    args = parser.parse_args()

    try:
        messages = c_messages(args.c_tree, args.ref)
        rows = listed()
    except (OSError, ValueError, subprocess.CalledProcessError) as e:
        print("cannot run: %s" % e, file=sys.stderr)
        return 2

    if not messages:
        print("cannot run: no message found in src/nxt_port.h",
              file=sys.stderr)
        return 2

    errors = ["%s: not in formal/messages.txt" % m
              for m in messages if m not in rows]
    errors += ["%s: not a message of the C tree" % m
               for m in rows if m not in messages]
    errors += ["%s: %s does not name it" % (m, e)
               for m, entries in rows.items() for e in entries
               if e != "-" and not names_it(e, m)]

    for error in errors:
        print(error)

    covered = sum(rows.get(m, ["-"]) != ["-"] for m in messages)
    print("%d messages, %d named by a module, %d errors"
          % (len(messages), covered, len(errors)))
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
