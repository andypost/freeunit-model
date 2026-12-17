# Names in Store Requests to Main (FreeUnit PR 1072, 1100)

Main runs with privileges. It opens, writes and deletes files in the
certificate and script directories for other processes: the controller
stores and deletes, the router gets. Each request holds a name, and main
puts the name after the directory path. This page records the rule for
these names and where the model stands. The code is read at FreeUnit master
`ecb16cbf`: [1072](https://github.com/freeunitorg/freeunit/pull/1072)
(`fc081fb7`) and [1100](https://github.com/freeunitorg/freeunit/pull/1100)
(`21eff908`, `ecb16cbf`).

State on 2026-12-17: both are merged to master, with the milestone 1.37.4.
The `1.37` branch (`41e08c37`) does not have them yet.

---

## The rule

Main does not trust a name from another process. Before it builds a path,
the name must be:

- in one buffer (`b->next == NULL`);
- NUL-terminated inside that buffer, with exactly the expected bytes after
  the NUL (none for GET and DELETE, a `size_t` for STORE);
- not empty, and at most 255 bytes;
- without `/`, and not starting with `.`.

For a GET from an accepted router, invalid framing yields `RPC_ERROR`
without a reply descriptor.

| message | sender | check |
|---|---|---|
| `CERT_STORE` | controller | `nxt_cert_store_name()`, `src/nxt_cert.c:1698`, call at `:1783` |
| `CERT_DELETE` | controller | `nxt_cert_store_name()`, call at `src/nxt_cert.c:1930` |
| `CERT_GET` | router | `nxt_cert_store_name()`, call at `src/nxt_cert.c:1557` (1072) |
| `SCRIPT_STORE`, `SCRIPT_DELETE`, `SCRIPT_GET` | controller, router | `nxt_script_store_name()`, `src/nxt_script.c:548`, calls at `:640`, `:819`, `:971` |

Property: **main builds a path only from a name that passed this check.**
Before 1072, `CERT_GET` took the name with `nxt_strlen()` and did not check
it: a router process could get a descriptor for `../<file>`. Before 1100,
`nxt_script_store_name()` read only the first buffer, so bytes in a second
buffer passed the "no bytes after the NUL" rule. The handlers copy only the
name, so that gap was not a path traversal.

The size of the path uses `nxt_size_add()` in both get handlers
(`src/nxt_cert.c:1565`, `src/nxt_script.c:646`).

## Descriptor ownership on GET

Neither GET request needs a descriptor. Main closes both occupied request
slots after the sender check and before validating the name or opening the
file (`src/nxt_cert.c:1539`, `src/nxt_script.c:626`, since 1100). The STORE and
DELETE handlers close them at the end instead: STORE reads the content from
the first one. A successful open can reuse a closed descriptor number. Main replies with `RPC_READY` and
the newly opened file. A failed open yields `RPC_ERROR` and no file.

## What the model checks

`src/unit_model/engine/main_store.py` models the target behaviour after the
sender check. A tuple represents the buffer chain. An empty tuple means
a null buffer, while an empty second buffer still counts as a second
buffer. `store_name()` checks byte lengths for all six message types.
For STORE it checks the width of the size field only.

`store_get()` takes callbacks for closing and opening files. The tests
record their order so that closing a reused descriptor after opening the
reply file fails the test. Run `pytest -q tests/test_main_store.py` to check

- nine bad names and four good ones for each of the six message types,
- the ten invalid GET cases from the C suite for both stores,
- successful and failed opens with zero, one or two incoming descriptors,
  also when a descriptor is number 0,
- STORE and DELETE framing with 32-bit and 64-bit size fields for STORE.

The model stops before port handoff. It does not simulate credentials,
a missing certificate or script directory (main answers `RPC_ERROR` after
it closes the request descriptors), filesystem contents, the descriptor
that a STORE must bring, the limits on its size, or delivery of the reply.

## Comparison with FreeUnit

`nxt_main_store_test_get_invalid()` (`src/test/nxt_main_store_test.c:1506`)
takes the store and the handler. It runs the same ten invalid cases and one
valid case for CERT_GET with TLS and for SCRIPT_GET with njs, also without
TLS. Each request carries a descriptor (`dup(STDERR_FILENO)`), and after
the call `msg.fd[0]` must be -1. So a build with TLS and njs runs 22 cases,
a build with one of them runs eleven, and a build with neither runs none.

Checked at `ecb16cbf` with `build/tests`, exit 0 in all four builds: njs
without TLS (10 SCRIPT_GET refusals), njs and OpenSSL (10 and 10),
OpenSSL only (10 CERT_GET), and neither. In CI the SCRIPT_GET part runs
only in the job with njs.

A passing Python test alone does not establish that a given FreeUnit build
implements this contract.
