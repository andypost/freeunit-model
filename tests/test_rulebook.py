"""Each test weakens or breaks the C source in one way and Model C must report it.

RULEBOOK_SRC names a FreeUnit git clone that has PIN. CI always sets it. With
the variable set, a missing commit is an error and not a skip.
"""

import argparse
import os
import re
import subprocess

import pytest

from unit_model.cli import cmd_compare_refs
from unit_model.rulebook import Broken, Rulebook, compare, read_ref, verdict

PIN = "0ae73b761a21c3f2fb2d778ce8764e4cac8734ae"
SRC = os.environ.get("RULEBOOK_SRC")

pytestmark = pytest.mark.skipif(not SRC, reason="RULEBOOK_SRC is not set")

ROUTER = "src/nxt_router.c"
MAIN = "src/nxt_main_process.c"


@pytest.fixture(scope="module")
def files():
    return read_ref(SRC, PIN)[1]


@pytest.fixture(scope="module")
def good(files):
    return Rulebook.from_files(files)


def edit(files, path, old, new, count=1):
    assert old in files[path], f"the edit no longer applies: {old!r}"
    return {**files, path: files[path].replace(old, new, count)}


def kinds(old, new):
    return {(c.kind, c.text) for c in compare(old, new)}


def has(changes, kind, text):
    return any(k == kind and text in t for k, t in changes)


def test_the_pinned_source_is_read_without_problems(files, good):
    assert good.problems == []
    assert compare(good, Rulebook.from_files(dict(files))) == []
    assert verdict(good, "APP", "REMOVE_PID", "ROUTER")[0] == "DENY"
    assert verdict(good, "PROTOTYPE", "REMOVE_PID", "ROUTER")[0] == "ALLOW"
    assert verdict(good, "CONTROLLER", "STATUS", "ROUTER")[0] == "ALLOW"


def test_every_weakened_router_gate_is_reported(files, good):
    """Open each gate row to any sender, one at a time."""
    rows = {m: g for m, g in good.gates.items() if g["sender"] != "NXT_ROUTER_SENDER_ANY"}
    assert len(rows) >= 10
    for m, gate in rows.items():
        start = re.search(r"\[_?NXT_PORT_MSG_%s\] =" % m, files[ROUTER]).start()
        text = files[ROUTER]
        text = text[:start] + text[start:].replace(gate["sender"], "NXT_ROUTER_SENDER_ANY", 1)
        weak = Rulebook.from_files({**files, ROUTER: text})
        assert weak.gates[m]["sender"] == "NXT_ROUTER_SENDER_ANY"
        assert has(kinds(good, weak), "weaker", f" {m} ROUTER/main: DENY -> ALLOW"), m
        assert not any(k == "weaker" for k, _ in kinds(weak, good)), m


def test_a_gate_row_that_loses_its_second_check(files, good):
    weak = Rulebook.from_files(edit(files, ROUTER, "nxt_router_get_port_check,", "NULL,"))
    assert has(kinds(good, weak), "weaker", "gate row GET_PORT: check nxt_router_get_port_check -> NULL")


def test_a_slot_that_goes_around_the_gate(files, good):
    old = re.search(r"\.status\s+= nxt_router_gate_handler", files[ROUTER]).group()
    weak = Rulebook.from_files(edit(files, ROUTER, old, ".status = nxt_router_status_handler"))
    assert has(kinds(good, weak), "weaker", "APP STATUS ROUTER/main: DENY -> OPEN")


def test_an_edited_gate_function_is_not_trusted(files, good):
    weak = Rulebook.from_files(edit(files, MAIN, "nxt_process_type(pprocess) != NXT_PROCESS_PROTOTYPE", "0"))
    assert has(kinds(good, weak), "weaker", "nxt_main_gate_handler() changed")
    assert verdict(weak, "PROTOTYPE", "REMOVE_PID", "MAIN")[0] == "UNKNOWN"


def test_an_edited_test_inside_a_handler_is_to_be_read_again(files, good):
    text = files[MAIN]
    start = text.index("\nnxt_main_port_conf_store_handler(", text.index("nxt_main_process_port_handlers = {"))
    text = text[:start] + text[start:].replace("NXT_PROCESS_CONTROLLER", "NXT_PROCESS_APP", 1)
    new = Rulebook.from_files({**files, MAIN: text})
    assert has(kinds(good, new), "read again", "nxt_main_port_conf_store_handler() of CONF_STORE")


def test_a_gate_row_that_changes_its_handler(files, good):
    new = Rulebook.from_files(edit(files, ROUTER, good.gates["GET_PORT"]["fn"] + " }", "nxt_router_other_handler }"))
    assert has(kinds(good, new), "read again", "gate row GET_PORT: handler ")


def test_an_edit_of_the_preprocessor_alone_changes_a_body(files, good):
    text = files[MAIN]
    start = text.index("\nnxt_main_port_conf_store_handler(", text.index("nxt_main_process_port_handlers = {"))
    a = text.index("\n{", start) + 2
    b = text.index("\n}", a)
    new = Rulebook.from_files({**files, MAIN: text[:a] + "\n#if 0" + text[a:b] + "\n#endif" + text[b:]})
    assert has(kinds(good, new), "read again", "nxt_main_port_conf_store_handler() of CONF_STORE")


def test_an_edit_inside_the_libunit_switch_is_reported(files, good):
    text = files["src/nxt_unit.c"]
    a = text.index("case _NXT_PORT_MSG_QUIT:")
    new = Rulebook.from_files({**files, "src/nxt_unit.c": text[:a] + text[a:].replace("break;", "rc = 0; break;", 1)})
    assert has(kinds(good, new), "read again", "nxt_unit_process_msg() of ")


def test_a_new_link_between_processes(files, good):
    row = "{ 1, 0, 0, 1, 0, 0 },"
    weak = Rulebook.from_files(edit(files, "src/nxt_process.c", row, "{ 1, 0, 1, 1, 0, 0 },", count=99))
    assert has(kinds(good, weak), "weaker", "APP ")


def test_a_new_sender_class_is_not_guessed(files, good):
    weak = Rulebook.from_files(edit(files, ROUTER, "{ NXT_ROUTER_SENDER_CONTROLLER,", "{ NXT_ROUTER_SENDER_ADMIN,"))
    assert has(kinds(good, weak), "weaker", "NXT_ROUTER_SENDER_ADMIN is new")


def test_a_handler_table_that_was_not_read(files, good):
    weak = Rulebook.from_files(edit(files, MAIN, "port, &nxt_main_process_port_handlers)", "port, &nxt_other_table)"))
    assert has(kinds(good, weak), "weaker", "nxt_other_table, which was not read")


@pytest.mark.parametrize("path, old, new, message", [
    ("src/nxt_port.h", "    nxt_port_handler_t  quit;",
     "    nxt_port_handler_t  nap;\n    nxt_port_handler_t  quit;", "static assert"),
    ("src/nxt_process.c", "    { 1, 0, 1, 1, 1, 1 },\n", "", "matrix has"),
])
def test_a_source_that_cannot_be_read_stops(files, path, old, new, message):
    with pytest.raises(Broken, match=message):
        Rulebook.from_files(edit(files, path, old, new))


def test_the_command_fails_on_a_weakened_guard(files, tmp_path, capsys):
    """The whole command, on a repository with a good and a weakened commit."""

    def git(*args):
        subprocess.run(["git", "-C", str(tmp_path), "-c", "user.name=t", "-c", "user.email=t@localhost",
                        "-c", "commit.gpgsign=false", *args], check=True, capture_output=True)

    def commit(tree, tag):
        for name, text in tree.items():
            path = tmp_path / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(text.encode("latin-1"))
        git("add", "-A")
        git("commit", "-q", "-m", tag)
        git("tag", tag)

    git("init", "-q")
    commit(files, "good")
    commit(edit(files, ROUTER, "NXT_ROUTER_SENDER_MAIN_OR_PROTO, NULL,", "NXT_ROUTER_SENDER_ANY, NULL,"), "weak")

    def run(old, new):
        return cmd_compare_refs(argparse.Namespace(src=str(tmp_path), old=old, new=new, verbose=False))

    assert run("good", "good") == 0
    assert run("good", "weak") == 1
    assert "DENY -> ALLOW" in capsys.readouterr().out
    assert run("weak", "good") == 0
    assert run("good", "no-such-ref") == 2


NEW_PIN = "0480a1f9b34b0f27dd21420a1a5d3a5ef226380c"


def test_a_described_test_inside_a_handler_gives_a_verdict():
    files = read_ref(SRC, NEW_PIN)[1]
    good = Rulebook.from_files(files)
    assert good.problems == []
    assert verdict(good, "ROUTER", "NEW_PORT_REFUSED", "MAIN")[0] == "ALLOW"
    assert verdict(good, "APP", "NEW_PORT_REFUSED", "MAIN")[0] == "DENY"
    assert verdict(good, "APP", "NEW_PORT_REFUSED", "PROTOTYPE")[0] == "DENY"
    weak = Rulebook.from_files(edit(files, "src/nxt_port.c", "msg->port_msg.stream == 0\n                      || nxt_buf",
                                    "0\n                      || nxt_buf"))
    assert has(kinds(good, weak), "weaker", "nxt_port_new_port_refused_handler() changed")
    assert verdict(weak, "ROUTER", "NEW_PORT_REFUSED", "MAIN")[0] == "UNKNOWN"
