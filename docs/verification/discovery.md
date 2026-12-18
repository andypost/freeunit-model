# Module Discovery in Its Own Process (FreeUnit PR 1039)

Discovery loads each language module file (`*.unit.so`) to read its type and
version. Before PR 1039, one discovery process loaded all modules. A library
that stays loaded (musl never unloads one, glibc keeps one linked with
`-z nodelete`) then broke the next module that needs a library of the same
name: on Alpine Linux, a second PHP module.

With PR 1039, discovery forks one child per module file. The child loads the
module, writes a JSON array to a pipe and calls `_exit()`. The code is read
in `src/nxt_application.c` at FreeUnit master `fb6cb2fa` (PR 1039 merged as
`895b8689`).

---

## The rule for the parent

| child | parent | where |
|---|---|---|
| sends `[{module}]` and exits 0 | registers the module | `nxt_discovery_add()`, `:813` |
| sends `[]` and exits 0 (dlopen or dlsym failed, logged by the child) | skips it, no alert | `case 0`, `:785` |
| exits 0 and sends no module | alert "sent N bytes that are not a module" | `:795` |
| exits with code N > 0 | alert "exited with code N" | `:768` |
| is killed by a signal | alert "was killed by signal" | `:759` |
| sends more than 256 KiB | kills the child, alert "sent more than" | `:59`, `:677` |

Property: **the parent does not wait for the end of file.** A process that
the module forks can hold the pipe open. The parent reads while the child
runs. When the pipe is empty it calls `waitpid(WNOHANG)` (`:712`); after the
child has exited it reads once more and stops when the pipe is empty. So it
ends at most one `poll()` timeout (100 ms, `:731`) after the child exits.

## What the model checks

`src/unit_model/engine/discovery.py` runs the read loop of the parent on a
timeline of child events: the writes, the exit and the time until which a
forked process holds the pipe. `pytest -q tests/test_discovery.py` checks the
table above, the record limit at exactly 256 KiB and one byte more, a record
read in parts, and the property for holders of 3 s and 60 s and for any exit
time. Without the stop after `waitpid()`, three of the tests fail.

The model does not cover the pipe capacity, `dlopen()` itself, or a failure
of `pipe()`, `fork()` or `waitpid()`.

## Comparison with FreeUnit

`test/test_discovery.py` builds test modules at test time and starts its
own `unitd`. Twelve cases, among them a module whose constructor forks a
process that holds the pipe for 3 s (the router must start in less than
2 s) and a module without `nxt_app_module`.

## Cost

Time from the start of `unitd` to "router started", 15 runs, median, on a
2-CPU x86_64 VM (gcc 13, glibc). Test modules from `test/discovery_module.c`.
Measured on the PR head `299adea8`, before the merge. Not measured again on
master.

| modules | master `93165e37` | PR `299adea8` | difference |
|---|---|---|---|
| 1 test module | 2.7 ms | 2.6 ms | 0 |
| 10 test modules | 2.6 ms | 6.0 ms | +3.4 ms |
| 40 test modules | 3.9 ms | 15.2 ms | +11.3 ms |
| python3 | 3.8 ms | 3.9 ms | +0.1 ms |
| python3 and 10 test modules | 3.7 ms | 6.3 ms | +2.5 ms |

About 0.3 ms per module file, once at startup. A module that shares a large
library with a module loaded before it (two PHP modules and libxml2) now
loads that library again in its own child.
