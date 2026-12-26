"""The replay must see the known faults of the pool and the TLS buffers.

tests/pages/ holds traces of 10 requests captured from unitd: "master" is
FreeUnit 65c54c87, "1233" is freeunit#1233 (30a0fc26), which keeps the block
of the request object.  Each file names its commit.
"""

import os

import pytest

from unit_model import pages

TRACES = os.path.join(os.path.dirname(__file__), "pages")

pytestmark = pytest.mark.skipif(not pages.have("musl-gcc", "gcc", "strace"),
                                reason="needs musl-gcc, gcc and strace")


@pytest.fixture(scope="module")
def unmaps(tmp_path_factory):
    tmp = str(tmp_path_factory.mktemp("pages"))
    replay = {cc: pages.build_replay(cc, tmp) for cc in ("musl-gcc", "gcc")}

    def run(trace, cc="musl-gcc"):
        return pages.measure(replay[cc], os.path.join(TRACES, trace + ".trace"))

    return run


def test_proxy_of_master_unmaps_and_1233_helps(unmaps):
    master = unmaps("master-proxy")["median"]
    assert master > 0.3
    # The peer pools still cycle: not fixed by #1233.
    assert 0.1 < unmaps("1233-proxy")["median"] < 0.7 * master


def test_return_of_1233_keeps_its_pages(unmaps):
    assert unmaps("master-return")["max"] > 0.1
    assert unmaps("1233-return")["median"] == 0


def test_tls_buffers_are_still_unmapped(unmaps):
    result = unmaps("1233-tls")
    assert result["median"] > 0.3
    assert any(size > 16384 for size in result["sizes"])


def test_glibc_keeps_them_all(unmaps):
    for name in ("master-proxy", "master-return", "master-tls"):
        assert unmaps(name, "gcc")["max"] == 0
