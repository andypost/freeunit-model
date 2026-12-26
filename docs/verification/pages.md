# Memory returned to the kernel per request

On musl (Alpine) `free()` of the last slot of a group gives the group back
with `munmap()`, and the next request maps it again. A test on glibc does
not show it: the code is the same, the allocator is not. This costs system
CPU ([freeunit#688](https://github.com/freeunitorg/freeunit/issues/688)).

The check has no model of the allocator. It takes the heap calls from a
running `unitd` and repeats them on the real allocator:

1. A shim (`LD_PRELOAD`) logs the heap calls of the router thread for some
   keep-alive requests: `return 200`, proxy, TLS.
2. `replay.c`, built with `musl-gcc` and with `gcc`, runs the trace for
   several connections in a random order. Each seed stands for one start.
3. `strace` counts `munmap` and `madvise` in the steady state.

```sh
# from a build (./configure --openssl && make), on a glibc system
python3 -m unit_model.cli pages --src ../freeunit --out /tmp
# a saved trace
python3 -m unit_model.cli pages /tmp/proxy.trace --conns 4
```

It needs `musl-gcc` (package `musl-tools`), `gcc`, `strace` and `openssl`.
The capture uses ports 18080 and 18081.

To compare a change, capture from both builds. A higher number, or a new
size in `sizes`, is the signal.

## Result, 4 connections

`munmap` per request, median of 9 starts, musl 1.2.4, x86-64, 2026-12-25.
glibc: 0 in all six.

This page owns these replay counts. The CPU time and memory measured on a
running server belong to "Request memory on musl"
([#78](https://github.com/andypost/freeunit-model/pull/78)).

| Case | master `65c54c87` | [#1233](https://github.com/freeunitorg/freeunit/pull/1233) `30a0fc26` | Main size |
| --- | --- | --- | --- |
| return 200 | 0.035 (worst start 0.29) | 0.000 | 4096 |
| proxy | 0.48 | 0.21 | 4096 |
| TLS, return 200 | 0.58 | 0.59 | 20480 (OpenSSL buffers of 16 KiB) |

**#1233 does not fix the TLS row** (0.58 before, 0.59 with it): it keeps the
blocks of the request pool, not the buffers of OpenSSL. In the proxy row it
removes only a part.

## Limits

- The numbers depend on the number of connections and on their order: with
  one or with 64 connections most of them are near zero. Read them as "can
  this happen", not as the rate of a server, and compare two builds with
  the same settings.
- One thread only, and no heap from before the capture.
- Ubuntu's musl 1.2.4, not the 1.2.6 of current Alpine.
- A count is not CPU time. Only a measurement on a running `unitd` gives the
  cost.
