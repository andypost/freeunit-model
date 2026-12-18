"""Mirror test/test_discovery.py of FreeUnit PR 1039 on the parent model."""

import json

import pytest

from unit_model.engine.discovery import POLL_MS, RECORD_MAX, Child, discover


def record(version='90.2'):
    obj = {'type': 'python', 'name': 'python', 'version': version,
           'file': '/m/b.unit.so', 'mounts': []}
    return json.dumps([obj]).encode()


def test_module():
    r = discover(Child(writes=((1, record()),), exit_at=2))
    assert r.registered['version'] == '90.2' and r.alert is None


def test_no_module_symbol_is_silent():
    # The child logs the dlsym() error itself and sends [].
    r = discover(Child(writes=((1, b'[]'),), exit_at=2))
    assert r.registered is None and r.alert is None


def test_not_a_library_is_silent():
    # dlopen() fails in the child: the same empty array.
    r = discover(Child(writes=((1, b'[]'),), exit_at=1))
    assert r.registered is None and r.alert is None


@pytest.mark.parametrize('child, alert', [
    (Child(exit_at=1, code=None, signal=6), 'signal'),
    (Child(exit_at=1, code=0), 'not a module'),
    (Child(exit_at=1, code=2), 'code'),
    (Child(writes=((1, record()[:-5]),), exit_at=2), 'not a module'),
])
def test_skipped(child, alert):
    r = discover(child)
    assert r.registered is None and r.alert == alert


@pytest.mark.parametrize('held', [3_000, 60_000])
def test_forked_process_holds_the_pipe(held):
    r = discover(Child(writes=((1, record()),), exit_at=2, held_until=held))
    assert r.registered is not None and r.alert is None
    assert r.end_ms <= 2 + POLL_MS < held


def test_large_record_in_parts():
    text = record('90.' + '2' * (100 * 1024))
    parts = tuple((i, text[i * 16384:(i + 1) * 16384])
                  for i in range(len(text) // 16384 + 1))
    r = discover(Child(writes=parts, exit_at=len(parts) + 1))
    assert r.registered is not None and len(r.reads) > 1


def test_record_limit():
    filler = RECORD_MAX - len(record(''))
    at = record('9' * filler)
    over = record('9' * (filler + 1))
    assert len(at) == RECORD_MAX and len(over) == RECORD_MAX + 1
    assert discover(Child(writes=((1, at),), exit_at=2)).registered
    assert discover(Child(writes=((1, over),), exit_at=2)).alert == 'large'


def test_parent_never_waits_for_a_holder():
    # For any exit time and holder, the parent ends one poll after exit.
    for exit_at in (0, 1, 99, 100, 250):
        for held in (None, exit_at, exit_at + 1, 10_000):
            r = discover(Child(writes=((0, b'[]'),), exit_at=exit_at,
                               held_until=held))
            assert r.end_ms <= exit_at + POLL_MS
