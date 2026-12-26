# Request memory on musl (Alpine)

A measured fact about the real server, not a result of a model. No model here
covers the allocator, so no run of this repository can show or rule out this
cost. It is described for FreeUnit master around
[freeunit#1233](https://github.com/freeunitorg/freeunit/pull/1233) with musl
1.2.6 (`src/malloc/mallocng`). Measured 24 to 26 December 2026; numbers about
an allocator age fast, so check the versions before you reuse them. Draft
[freeunit-model#73](https://github.com/andypost/freeunit-model/pull/73) adds a
tool that counts such unmaps from a heap trace of `unitd`; its counts and this
page must not drift apart.

## What happens

- `nxt_http_request_create()` makes a memory pool for each request. Its
  struct and first data need one block of about 1.7 KB.
- musl serves that size from a 2032-byte slot. At low use a group of such
  slots is one 4 KB page with two slots.
- When `free()` empties the group, musl can return the page with `munmap()`.
  The next request maps it again and takes a page fault.
- musl has a guard against this, but it does not apply while the size class has
  another group with a free slot. So it shows with **several requests at
  once**; a single connection settles.
- The unmap was seen under `nxt_http_request_close_handler()` →
  `nxt_mp_destroy()`.

freeunit#1233 keeps freed pool blocks of 768 to 2048 bytes in a small cache of
each thread (`src/nxt_mp.c`), so these blocks no longer reach `free()` after
every request. The price is bounded, about 0.5 MB of router memory at most in
the runs made.

## What was measured

Router CPU time per request, `master` against the pull request.

| Case | Result |
| --- | --- |
| TLS keep-alive, 4 connections, Alpine on ARM and x86 | about 15 % less |
| TLS keep-alive, 64 and 256 connections | 1 to 6 % less |
| Proxy, 64 and 256 connections | no difference beyond about 1 % |
| glibc | no difference; no `mmap()` or `munmap()` in steady load either way |

## What it does not solve

Page faults and `mmap()` calls remain on musl after this change:

- With TLS, most remaining faults come from the 16 KB record buffers of
  OpenSSL, freed after each request (`SSL_MODE_RELEASE_BUFFERS`).
- With proxying at 64 connections, most remaining `mmap()` calls come from the
  64 KB response header buffers: an engine keeps at most 16 free ones
  (`nxt_event_engine_mem_free()`). Keeping more was tried for the call count
  only; its effect on CPU time is not measured.

## How to measure it

The state depends on the layout of the built binary and differs between starts
of the same binary. One build and one start measure that luck: compare several
builds with different static data sizes, each started several times. Measure
with several connections.
