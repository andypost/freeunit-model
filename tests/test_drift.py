"""Tests for formal/drift.py: which rows of the manifest must be read again."""
import pathlib
import subprocess
import sys

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / 'formal'))
import drift  # noqa: E402

OLD = """static int
same(int a)
{
    return a;
}

void
edited(void)
{
    one();
}

void
removed(void)
{
}
"""

NEW = """static int
same(int a)
{
    /* A new comment. */
    return  a;
}

void
edited(void)
{
    two();
}
"""


def git(tree, *args):
    return subprocess.run(
        ['git', '-C', str(tree), '-c', 'user.name=t', '-c', 'user.email=t@invalid', *args],
        check=True, capture_output=True, text=True).stdout.strip()


@pytest.fixture
def tree(tmp_path):
    git(tmp_path, 'init', '-q')
    (tmp_path / 'src').mkdir()
    shas = []
    for text in (OLD, NEW):
        (tmp_path / 'src' / 'a.c').write_text(text)
        git(tmp_path, 'add', 'src')
        git(tmp_path, 'commit', '-qm', 'c')
        shas.append(git(tmp_path, 'rev-parse', 'HEAD'))
    return str(tmp_path), shas


def row(rid, sha, symbols):
    return {'ID': rid, 'C sha': f'`{sha}`', 'C symbols': symbols}


def test_changed_and_removed_functions_make_a_row_stale(tree):
    path, (old, new) = tree
    rows = [row('A-1', old, '`same`'), row('A-2', old, '`edited`, `removed`, `SOME_MACRO`')]
    assert drift.compare(path, rows, new) == ({'A-2': ['edited', 'removed']}, {'SOME_MACRO'})


def test_unknown_sha_is_an_error(tree):
    path, (old, new) = tree
    with pytest.raises(ValueError):
        drift.compare(path, [row('A-1', '0' * 40, '`same`')], new)
