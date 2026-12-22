"""The 3D scene in docs/scene agrees with its TLC trace and its translations."""

import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCENE = ROOT / "docs" / "scene"
FORMAL = ROOT / "formal" / "scene"


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def composed():
    """scene.json with every layer on, as the page puts it together."""
    data = load(SCENE / "scene.json")
    for name in load(SCENE / "layers" / "index.json"):
        layer = load(SCENE / "layers" / f"{name}.json")
        assert not set(layer.get("inside", {})) & set(data["inside"])
        data["inside"].update(layer.get("inside", {}))
        data["scenarios"] += layer.get("scenarios", [])
        for place, fields in layer.get("set", {}).items():
            inside, _, cloud = place.rpartition("/")
            nodes = data["inside"][inside]["nodes"] if inside else data["nodes"]
            nodes[cloud].update(fields)
    names = [s["name"] for s in data["scenarios"]]
    assert len(names) == len(set(names))
    return data


def spawned(steps):
    return [op[3] for s in steps for op in s["do"] if op[1] == "spawn"]


def texts(data):
    nodes = list(data["nodes"].values())
    steps = [s for c in data["scenarios"] for s in c["steps"]]
    for inside in data["inside"].values():
        nodes += inside["nodes"].values()
        steps += inside["steps"]
    nodes += spawned(steps)
    out = {n[k] for n in nodes for k in ("n", "d")}
    out |= {s["say"] for s in steps}
    return out | {c["name"] for c in data["scenarios"]}


def test_trace_gives_the_scenario(tmp_path):
    out = tmp_path / "tla.json"
    shutil.copy(SCENE / "layers" / "tla.json", out)
    subprocess.run(
        [sys.executable, FORMAL / "trace2scene.py",
         FORMAL / "FreeUnitIdle_reap.trace.txt",
         FORMAL / "FreeUnitIdle_reap.map.json", out], check=True)
    assert load(out) == load(SCENE / "layers" / "tla.json")


def test_checks_come_from_the_manifest(tmp_path):
    """After an edit of MANIFEST.md run formal/scene/manifest2scene.py."""
    out = tmp_path / "checks.json"
    subprocess.run([sys.executable, FORMAL / "manifest2scene.py", out],
                   check=True)
    assert load(out) == load(SCENE / "checks.json")
    data = load(SCENE / "scene.json")
    known = set(data["nodes"]) | set(data["links"])
    assert {r["at"] for r in load(out)["rows"]} <= known


def test_links_name_known_clouds():
    data = composed()

    def check(links, known):
        for link in links:
            assert set(link.split(">")) <= known, link

    check(data["links"], set(data["nodes"]))
    for inside in data["inside"].values():
        known = set(inside["nodes"])
        check(inside["links"], known)
        pulses = [op[2] for s in inside["steps"] for op in s["do"]
                  if op[1] == "pulse"]
        assert set(pulses) <= set(inside["links"])
    for scenario in data["scenarios"]:
        links = set(data["links"])
        for step in scenario["steps"]:
            links |= {op[2] for op in step["do"] if op[1] == "link"}
        pulses = {op[2] for s in scenario["steps"] for op in s["do"]
                  if op[1] in ("pulse", "carry", "wide")}
        assert pulses <= links, scenario["name"]


def test_the_core_stands_alone():
    """With every layer off, no cloud opens an inside that is missing."""
    data = load(SCENE / "scene.json")
    groups = [data["nodes"]] + [i["nodes"] for i in data["inside"].values()]
    opened = {n["in"] for g in groups for n in g.values() if "in" in n}
    assert opened == set(data["inside"])


def test_insides_exist_and_never_loop():
    """A cloud opens the inside that its "in" names, at any depth."""
    data = composed()
    insides = data["inside"]
    reached = set()

    def walk(nodes, above):
        for name, node in nodes.items():
            key = node.get("in")
            if key is None:
                continue
            assert key in insides, name
            assert key not in above, name
            reached.add(key)
            walk(insides[key]["nodes"], above | {key})

    walk(data["nodes"], set())
    assert reached == set(insides)


def test_examples_play_a_scenario_of_their_layer():
    for path in (SCENE / "layers").glob("*.json"):
        if path.name == "index.json":
            continue
        layer = load(path)
        names = {s["name"] for s in layer["scenarios"]}
        for case in layer.get("cases", []):
            assert case.get("st") in (None, "PR", "branch", "plan"), case["n"]
            assert case["u"].startswith("https://github.com/"), case["n"]
            assert case.get("play") in names | {None}, case["n"]


def test_every_text_is_translated():
    html = (SCENE / "index.html").read_text(encoding="utf-8")
    page = set(re.findall(r"data-t>([^<]+)<", html))
    page |= set(re.findall(r'data-a="([^"]+)"', html))
    layers = [load(p) for p in (SCENE / "layers").glob("*.json")
              if p.name != "index.json"]
    wanted = texts(load(SCENE / "scene.json")) | texts(composed()) | page
    wanted |= {layer["about"] for layer in layers}
    wanted |= {c[k] for layer in layers for c in layer.get("cases", [])
               for k in ("n", "d")}
    same = {"main", "router", "controller", "Control API", "libunit",
            "TLS", "regex", "epoll"}
    for code in load(SCENE / "lang" / "index.json"):
        if code == "en":
            continue
        have = set(load(SCENE / "lang" / f"{code}.json"))
        assert not wanted - have - same, code
