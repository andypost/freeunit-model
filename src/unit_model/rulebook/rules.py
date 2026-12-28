"""Read who may send which port message to whom from the C source of a git ref.

The verdict of a move "ACTOR MESSAGE TARGET/port":

- DENY: no link, no handler, or a gate refuses the sender;
- ALLOW: a gate admits the sender;
- UNKNOWN: the handler tests something itself, and that rule is not read;
- OPEN: there is a handler and no sender test was seen. This is not a proof
  that there is none.

The rules are static. There is no state, and nothing here was compared with a
running unitd.
"""

from __future__ import annotations

import hashlib
import json
import re
import subprocess
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from unit_model.rulebook.clex import functions, lex, pairs

HAND = json.loads((Path(__file__).parent / "hand.json").read_text())

MSG = re.compile(r"_?NXT_PORT_MSG_([A-Z_]+?)(?:_LAST)?$")
SEND = re.compile(r"(port_socket_write2?|unit_port_send|nxt_port_rpc_send)$")
# NXT_PORT_MSG_* names that are flags of a message, not messages.
FLAGS = {"LAST", "CLOSE_FD", "SYNC", "MASK", "MAX"}
SELF_READ = "nxt_unit_process_msg"

RANK = {"DENY": 0, "UNKNOWN": 1, "ALLOW": 1, "OPEN": 2}


class Broken(Exception):
    """The source no longer has a shape that the extraction depends on."""


def need(cond: Any, what: str) -> None:
    if not cond:
        raise Broken(what)


def read_ref(repo: str, ref: str) -> Tuple[str, Dict[str, str]]:
    """The commit of `ref` and its src/*.c and *.h files, without a checkout."""

    def git(*args: str, data: Optional[bytes] = None) -> bytes:
        run = subprocess.run(["git", "-C", repo, *args], input=data,
                             capture_output=True)
        need(run.returncode == 0,
             f"git {args[0]} failed in {repo}: {run.stderr.decode().strip()}")
        return run.stdout

    sha = git("rev-parse", "--verify", "--end-of-options",
              ref + "^{commit}").decode().strip()
    names = [n for n in git("ls-tree", "-r", "--name-only", sha, "src").decode().splitlines()
             if n.endswith((".c", ".h")) and not n.startswith("src/test/")]
    blob = git("cat-file", "--batch",
               data="".join(f"{sha}:{n}\n" for n in names).encode())
    files, at = {}, 0
    for name in names:
        nl = blob.index(b"\n", at)
        size = int(blob[at:nl].split()[2])
        files[name] = blob[nl + 1:nl + 1 + size].decode("latin-1")
        at = nl + size + 2
    return sha, files


class Source:
    def __init__(self, files: Dict[str, str]) -> None:
        self.toks, self.match, self.funcs = {}, {}, {}
        self.defs = defaultdict(list)
        for f, text in files.items():
            toks = self.toks[f] = lex(text)
            self.match[f], _ = pairs(toks)
            self.funcs[f] = functions(toks, self.match[f])
            for name, _, a, b in self.funcs[f]:
                self.defs[name].append((f, a, b))

    def definition(self, name: str, near: str) -> Optional[Tuple[str, int, int]]:
        """The definition of a function, the one in file `near` first."""
        return min(self.defs.get(name, []), key=lambda d: d[0] != near, default=None)

    def body_hash(self, name: str, near: str) -> Optional[str]:
        """A hash of the body without comments and layout.

        The #if conditions above a token are part of the body.
        """
        d = self.definition(name, near)
        if d is None:
            return None
        f, a, b = d
        text = " ".join(t.s if not t.guard else f"{t.s} [{' && '.join(t.guard)}]"
                        for t in self.toks[f][a:b + 1])
        return hashlib.sha256(text.encode()).hexdigest()[:12]

    def block(self, f: str, i: int) -> Tuple[int, int]:
        """The bounds of the first {...} at or after token i."""
        toks = self.toks[f]
        while i < len(toks) and toks[i].s != "{":
            i += 1
        need(i in self.match[f], f"{f}: unbalanced initializer")
        return i, self.match[f][i]

    def find(self, f: str, *seq: str) -> int:
        need(f in self.toks, f"no file {f}")
        toks = self.toks[f]
        for i in range(len(toks) - len(seq) + 1):
            if all(toks[i + j].s == s for j, s in enumerate(seq)):
                return i
        raise Broken(f"{f}: not found: {' '.join(seq)}")

    def at(self, f: str, i: int) -> str:
        return f"{f}:{self.toks[f][i].line}"


@dataclass
class Rulebook:
    messages: Dict[str, int] = field(default_factory=dict)
    processes: List[str] = field(default_factory=list)
    matrix: Dict[str, List[List[int]]] = field(default_factory=dict)
    tables: Dict[str, Dict[str, Any]] = field(default_factory=dict)
    gates: Dict[str, Dict[str, Any]] = field(default_factory=dict)
    gate_state: Dict[str, str] = field(default_factory=dict)
    handler_state: Dict[str, str] = field(default_factory=dict)
    sends: Dict[str, List[str]] = field(default_factory=dict)
    unread: List[str] = field(default_factory=list)
    problems: List[str] = field(default_factory=list)

    @classmethod
    def from_files(cls, files: Dict[str, str]) -> "Rulebook":
        src = Source(files)
        w = cls()
        _messages(src, w)
        _links(src, w)
        _tables(src, w)
        _gates(src, w)
        _handler_rules(src, w)
        _sends(src, w)
        return w

    @classmethod
    def from_ref(cls, repo: str, ref: str) -> Tuple[str, "Rulebook"]:
        sha, files = read_ref(repo, ref)
        return sha, cls.from_files(files)

    def moves(self) -> Dict[str, Tuple[str, str]]:
        ports = sorted({(t["owner"], t["port"]) for t in self.tables.values() if t["owner"]})
        return {f"{a} {m} {t}/{p}": verdict(self, a, m, t, p)
                for a in self.processes for m in self.messages for t, p in ports}


def _message(slot: str) -> str:
    return "WEBSOCKET" if slot == "websocket_frame" else slot.upper()


def _messages(src: Source, w: Rulebook) -> None:
    """A message type is the index of its slot in nxt_port_handlers_s."""
    f = "src/nxt_port.h"
    a, b = src.block(f, src.find(f, "struct", "nxt_port_handlers_s", "{"))
    toks = src.toks[f]
    ends = [i for i in range(a, b) if toks[i].s == ";"]
    need(all(toks[i - 2].s == "nxt_port_handler_t" for i in ends),
         f"{f}: a slot of nxt_port_handlers_s is not a plain nxt_port_handler_t")
    w.messages = {_message(toks[i - 1].s): n for n, i in enumerate(ends)}

    i = src.find(f, "nxt_static_assert", "(")
    eq = next((k for k in range(i, min(i + 20, len(toks))) if toks[k].s == "=="), None)
    m = eq and MSG.match(toks[eq - 1].s)
    need(m and toks[eq + 1].s.isdigit(), f"{src.at(f, i)}: static assert not understood")
    need(w.messages.get(m.group(1)) == int(toks[eq + 1].s),
         f"{src.at(f, eq)}: static assert pins {m.group(1)}={toks[eq + 1].s}, "
         f"the slot order gives {w.messages.get(m.group(1))}")


def _links(src: Source, w: Rulebook) -> None:
    f = "src/nxt_process_type.h"
    a, b = src.block(f, src.find(f, "enum"))
    prefix = "NXT_PROCESS_"
    names = [t.s[len(prefix):] for t in src.toks[f][a:b] if t.s.startswith(prefix)]
    need(names and names[-1] == "MAX", f"{f}: the process enum does not end in MAX")
    w.processes = names[:-1]
    n = len(w.processes)
    for p in w.processes:
        if p != "MAIN" and p not in HAND["parent"]:
            w.problems.append(f"process {p} is new: hand.json does not name its parent")

    f = "src/nxt_process.c"
    for m in ("keep", "send"):
        k = src.find(f, f"nxt_proc_{m}_matrix")
        a, b = src.block(f, k)
        cells = [int(t.s) for t in src.toks[f][a:b] if t.s.isdigit()]
        need(len(cells) == n * n,
             f"{src.at(f, k)}: {m} matrix has {len(cells)} cells for {n} processes")
        w.matrix[m] = [cells[r:r + n] for r in range(0, n * n, n)]
    # A child also keeps the port of its parent, whatever the matrix says.
    src.find(f, "p", "->", "pid", "!=", "nxt_ppid")


def _sender_test(src: Source, fn: str, f: str, deep: bool = True) -> List[str]:
    """Functions in which the handler looks at the sender or a process type."""
    d = src.definition(fn, f)
    if d is None:
        return []
    f, a, b = d
    body = src.toks[f][a:b]
    found = []
    for i, t in enumerate(body):
        if t.s == "nxt_recv_msg_cmsg_pid" or (
                t.s.startswith("NXT_PROCESS_") and body[i - 1].s in ("==", "!=")):
            found.append(fn)
        elif deep and t.s.endswith("_sender_ok"):
            found.append(t.s)
    return sorted(set(found))


def _tables(src: Source, w: Rulebook) -> None:
    owner = {}
    for f, toks in src.toks.items():
        for i, t in enumerate(toks[:-2]):
            if t.s == "nxt_process_init_t" and toks[i + 2].s == "=":
                a, b = src.block(f, i)
                body = [x.s for x in toks[a:b]]
                if "port_handlers" in body:
                    owner[body[body.index("port_handlers") + 3]] = \
                        body[body.index("type") + 2][len("NXT_PROCESS_"):]
            if t.s != "nxt_port_handlers_t" or toks[i + 1].s == "*" or toks[i + 2].s != "=":
                continue
            name, slots = toks[i + 1].s, {}
            a, b = src.block(f, i)
            for k in range(a + 1, b):
                if toks[k].s != ".":
                    continue
                m = _message(toks[k + 1].s)
                need(toks[k + 2].s == "=" and m in w.messages and m not in slots,
                     f"{src.at(f, k)}: slot of {name} not understood")
                fn = toks[k + 3].s
                slots[m] = {"fn": fn, "at": src.at(f, k), "if": list(toks[k].guard),
                            "body": src.body_hash(fn, f),
                            "tests": {g: src.body_hash(g, f) for g in _sender_test(src, fn, f)}}
                if slots[m]["body"] is None:
                    w.problems.append(f"{src.at(f, k)}: no definition found for {fn}")
            w.tables[name] = {"at": src.at(f, i), "slots": slots}

    for name in owner:
        need(name in w.tables, f"a process uses the handler table {name}, which was not read")
    for name, table in w.tables.items():
        table["owner"], table["port"] = (owner[name], "main") if name in owner \
            else HAND["table_owner"].get(name, (None, "?"))
        if name not in owner and name not in HAND["table_owner"]:
            w.problems.append(f"{table['at']}: handler table {name} has no known owner")

    # The application side reads messages with a switch in libunit.
    f = "src/nxt_unit.c"
    d = src.definition(SELF_READ, f)
    need(d, f"{f}: {SELF_READ}() not found")
    _, a, b = d
    toks = src.toks[f]
    slots, switch = {}, src.body_hash(SELF_READ, f)
    for i in range(a, b):
        m = MSG.match(toks[i + 1].s) if toks[i].s == "case" else None
        if m:
            slots[m.group(1)] = {"fn": SELF_READ, "at": src.at(f, i), "if": list(toks[i].guard),
                                 "body": switch, "tests": {}}
    need(slots, f"{f}: no case labels in {SELF_READ}()")
    w.tables["libunit switch"] = {"at": src.at(f, a), "slots": slots, "owner": "APP", "port": "unit"}

    # Every table that is attached to a port must be one that was read.
    for f, toks in src.toks.items():
        for i, t in enumerate(toks[:-1]):
            if not f.endswith(".c") or t.s != "nxt_port_enable" or toks[i + 1].s != "(":
                continue
            end = src.match[f].get(i + 1)
            if end is None:
                w.problems.append(f"{src.at(f, i)}: nxt_port_enable() call not understood")
                continue
            if toks[end + 1].s == "{":
                continue
            arg = toks[end - 1].s
            if arg not in w.tables and arg != "port_handlers":
                w.problems.append(f"{src.at(f, i)}: a port gets the handler table {arg}, which was not read")


def _gates(src: Source, w: Rulebook) -> None:
    f = "src/nxt_router.c"
    toks = src.toks[f]
    try:
        a, b = src.block(f, src.find(f, "nxt_router_gates", "[", "NXT_PORT_MSG_MAX", "]", "="))
    except Broken as e:
        w.problems.append(f"no router gate table: {e}")
    else:
        i = a + 1
        while i < b:
            if toks[i].s == "[":
                m = MSG.match(toks[i + 1].s)
                x, y = src.block(f, i)
                row = [t.s for t in toks[x + 1:y] if t.s != ","]
                need(m and len(row) == 3, f"{src.at(f, i)}: gate row not understood")
                sender, check, fn = row
                w.gates[m.group(1)] = {"sender": sender, "check": check, "fn": fn, "at": src.at(f, i),
                                       "check_body": src.body_hash(check, f), "body": src.body_hash(fn, f)}
                if sender not in HAND["sender_class"]:
                    w.problems.append(f"{src.at(f, i)}: sender class {sender} is new: "
                                      "hand.json does not say whom it admits")
                i = y
            i += 1

    table = w.tables.get("nxt_router_process_port_handlers")
    need(table, "nxt_router_process_port_handlers was not read")
    gated = {m for m, s in table["slots"].items() if s["fn"] == "nxt_router_gate_handler"}
    for m in sorted(gated - set(w.gates)):
        w.problems.append(f"{m} goes to the router gate and has no row there")
    for m in sorted(set(w.gates) - gated):
        w.problems.append(f"the router gate row of {m} is not used by its slot")

    for name, rule in HAND["gate_functions"].items():
        body = src.body_hash(name, rule["file"])
        w.gate_state[name] = "absent" if body is None else \
            "read" if body == rule["body"] else "changed"
        if w.gate_state[name] == "changed":
            w.problems.append(f"{name}() changed after hand.json described it "
                              f"(body {body}): its verdicts are UNKNOWN")


def _handler_rules(src: Source, w: Rulebook) -> None:
    """Handlers whose own sender test is described in hand.json."""
    for name, rule in HAND["handler_tests"].items():
        body = src.body_hash(name, rule["file"])
        if body is None:
            continue            # the ref is older than the handler
        w.handler_state[name] = "read" if body == rule["body"] else "changed"
        if w.handler_state[name] == "changed":
            w.problems.append(f"{name}() changed after hand.json described it "
                              f"(body {body}): its verdicts are UNKNOWN")


def _sends(src: Source, w: Rulebook) -> None:
    """Calls that send a message, and the ones whose type is not a literal."""
    sends = defaultdict(list)
    for f, toks in src.toks.items():
        if not f.endswith(".c"):
            continue
        for fn, _, a, b in src.funcs[f]:
            for i in range(a, b):
                if not SEND.search(toks[i].s) or toks[i + 1].s != "(":
                    continue
                end = src.match[f].get(i + 1, i + 1)
                types = [m.group(1) for m in map(MSG.match, (t.s for t in toks[i + 1:end]))
                         if m and m.group(1) in w.messages]
                for m in types:
                    sends[f"{fn}() {m}"].append(src.at(f, i))
                if not types:
                    w.unread.append(f"{src.at(f, i)} in {fn}(): the message type is not a literal")
    w.sends = dict(sends)


def verdict(w: Rulebook, actor: str, msg: str, target: str, port: str = "main") -> Tuple[str, str]:
    need(actor in w.processes and target in w.processes and msg in w.messages,
         f"unknown process or message: {actor} {msg} {target}")
    i, j = w.processes.index(actor), w.processes.index(target)
    if not (w.matrix["keep"][i][j] or w.matrix["send"][i][j] or HAND["parent"].get(actor) == target):
        return "DENY", f"{actor} is never given a port of {target}"
    slot = next((t["slots"][msg] for t in w.tables.values()
                 if t["owner"] == target and t["port"] == port and msg in t["slots"]), None)
    if slot is None:
        return "DENY", f"no handler for {msg} on this port"
    fn, where = slot["fn"], slot["at"]
    if fn in w.gate_state:
        if w.gate_state[fn] != "read":
            return "UNKNOWN", f"{fn}() is {w.gate_state[fn]} ({where})"
        admits = HAND["gate_functions"][fn]["allow"]
        if fn == "nxt_router_gate_handler":
            gate = w.gates.get(msg)
            admits = gate and HAND["sender_class"].get(gate["sender"])
            if admits is None:
                return "UNKNOWN", f"gate row of {msg} not understood ({where})"
            where = gate["at"]
        return ("ALLOW" if actor in admits else "DENY"), f"gate admits {', '.join(admits) or 'nobody'} ({where})"
    if set(slot["tests"]) == {fn} and w.handler_state.get(fn) == "read":
        admits = HAND["handler_tests"][fn]["allow"].get(target)
        if admits is not None:
            return ("ALLOW" if actor in admits else "DENY"), \
                f"{fn}() admits {', '.join(admits)} ({where})"
    if slot["tests"]:
        return "UNKNOWN", f"{fn}() has a test of its own ({where})"
    return "OPEN", f"{fn}(), no sender test seen ({where})"


@dataclass(frozen=True)
class Change:
    kind: str       # "weaker", "read again" or "other"
    text: str


def compare(old: Rulebook, new: Rulebook) -> List[Change]:
    """What changed from `old` to `new`.

    "weaker": a sender may do more, a second check is gone, or the new source
    has something that cannot be judged. "read again": code of a handler or a
    check changed; the rule may be the same. "other": the rest.
    """
    out: List[Change] = []

    def each(x: Dict[str, Any], y: Dict[str, Any]):
        for k in sorted(set(x) | set(y)):
            if x.get(k) != y.get(k):
                yield k, x.get(k), y.get(k)

    for p in new.problems:
        if p not in old.problems:
            out.append(Change("weaker", f"cannot be judged: {p}"))

    # A move with a new process or message starts from "nobody could do it".
    before, after = old.moves(), new.moves()
    for move, x, y in each({k: v[0] for k, v in before.items()}, {k: v[0] for k, v in after.items()}):
        x, y = x or "DENY", y or "DENY"
        if x != y:
            why = after[move][1] if move in after else "no such move now"
            out.append(Change("weaker" if RANK[y] > RANK[x] else "other", f"{move}: {x} -> {y}: {why}"))

    for m, x, y in each(old.gates, new.gates):
        if not x or not y:
            continue            # the slot or the moves above tell it
        if x["check"] != y["check"]:
            out.append(Change("weaker" if y["check"] == "NULL" else "read again",
                              f"gate row {m}: check {x['check']} -> {y['check']} ({y['at']})"))
        elif x["check_body"] != y["check_body"]:
            out.append(Change("read again", f"gate row {m}: {y['check']}() changed ({y['at']})"))
        if x["fn"] != y["fn"]:
            out.append(Change("read again", f"gate row {m}: handler {x['fn']}() -> {y['fn']}() ({y['at']})"))
        elif x["body"] != y["body"]:
            out.append(Change("read again", f"handler {y['fn']}() of {m} changed"))

    seen = set()
    for name in sorted(set(old.tables) & set(new.tables)):
        for m, x, y in each(old.tables[name]["slots"], new.tables[name]["slots"]):
            if not x or not y or x["fn"] != y["fn"]:
                out.append(Change("other", f"{name}.{m}: {x and x['fn']} -> {y and y['fn']}"))
                continue
            changed = [y["fn"]] if x["body"] != y["body"] else []
            changed += [g for g, _, _ in each(x["tests"], y["tests"]) if g != y["fn"]]
            for fn in changed:
                if fn not in seen:
                    seen.add(fn)
                    out.append(Change("read again", f"handler {fn}() of {m} changed"
                                      if fn == y["fn"] else f"sender test {fn}() of {m} changed"))

    count = lambda w: Counter({k: len(v) for k, v in w.sends.items()})
    for k, x, y in each(count(old), count(new)):
        places = ", ".join(new.sends.get(k, []))
        out.append(Change("other", f"sent from {k}: {x or 0} -> {y or 0} places" + (f" ({places})" if places else "")))
    for m, x, y in each(old.messages, new.messages):
        out.append(Change("other", f"message {m}: number {x} -> {y}"))
    return out
