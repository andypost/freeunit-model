#!/usr/bin/env python3
"""Turn a TLC error trace into a scenario of a scene layer.

usage: trace2scene.py TRACE.txt MAP.json LAYER.json

The trace is the text that TLC prints. MAP.json names the scenario and lists
rules. The first rule whose "action" is the TLA+ action of the step and whose
"before"/"after" regular expressions match the state text (whitespace removed)
gives the caption and the scene operations. A step with no rule is an error, so
the scene never skips a transition of the model.
"""
import json
import re
import sys


def states(text):
    out = []
    for part in re.split(r"^State \d+: ", text, flags=re.M)[1:]:
        head, _, body = part.partition("\n")
        body = body.split("\n\n")[0]
        name = re.match(r"<([\w ]+?)(?: line \d+.*)?>", head).group(1)
        out.append((name, re.sub(r"\s+", "", body)))
    return out


def main():
    trace, rules, scene = sys.argv[1:4]
    with open(rules, encoding="utf-8") as f:
        m = json.load(f)
    seq = states(open(trace, encoding="utf-8").read())
    if not seq:
        sys.exit("no states in " + trace)

    steps = [{"t": m.get("t", 4), "say": m["intro"], "do": m.get("setup", [])}]
    for i in range(1, len(seq)):
        name, after = seq[i]
        before = seq[i - 1][1]
        for r in m["rules"]:
            if (r["action"] == name
                    and re.search(r.get("before", ""), before)
                    and re.search(r.get("after", ""), after)):
                break
        else:
            sys.exit(f"no rule for step {i + 1}: {name}")
        steps.append({"t": r.get("t", m.get("t", 4)), "say": r["say"],
                      "do": r["do"], "model": name})

    with open(scene, encoding="utf-8") as f:
        data = json.load(f)
    item = {"name": m["name"], "source": m["source"], "steps": steps}
    data["scenarios"] = [s for s in data["scenarios"] if s["name"] != m["name"]]
    data["scenarios"].insert(m.get("at", len(data["scenarios"])), item)
    with open(scene, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    print(f"{m['name']}: {len(seq)} states, {len(steps)} steps")


if __name__ == "__main__":
    main()
