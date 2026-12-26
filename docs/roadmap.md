# Roadmap

This page lists plans only. What a model is for and when to trust it is in
[PRINCIPLES.md](https://github.com/andypost/freeunit-model/blob/main/PRINCIPLES.md).
What each TLA+ specification checks today is in the
[manifest](https://github.com/andypost/freeunit-model/blob/main/formal/MANIFEST.md).
The list of server subsystems with their models is in
[issue 4](https://github.com/andypost/freeunit-model/issues/4).

There are no dates here. The order inside a section is the order of work.
Last checked: 2026-12-25.

## Finish the open pull requests

1. The reader of the port queue after freeunit#1141 ([PR 34](https://github.com/andypost/freeunit-model/pull/34)). Its
   changes to `FreeUnitPortMark.tla` overlap newer ones on main.
2. Mutants for the round trip ([PR 42](https://github.com/andypost/freeunit-model/pull/42)).

## Make the existing results trustworthy

1. Check again the rows that describe a pull request which has merged since,
   for example [freeunit#1136](https://github.com/freeunitorg/freeunit/pull/1136)
   and [freeunit#1151](https://github.com/freeunitorg/freeunit/pull/1151).
2. Add tests in which the invariants of Model B fail on a broken model.
3. Bring the TLA+ rows to the FreeUnit commit of the Python models,
   `f4c3d9de`.
4. Find a mutant for the `open` rows of the manifest, or write down why a row
   cannot have one.
5. Teach `formal/manifest.py` to mark a row for a new check when a C function
   that it names has changed.

## Cover more of the server

- Request cancellation, before any C is written
  ([freeunit#995](https://github.com/freeunitorg/freeunit/issues/995),
  [freeunit#996](https://github.com/freeunitorg/freeunit/issues/996)).
- Shared memory allocation and the wait for free memory. The Python model has
  it, TLA+ does not.
- The router split into protocol modules
  ([freeunit#1200](https://github.com/freeunitorg/freeunit/pull/1200),
  a draft): move each row to the new files when code moves.

## Connect the models to the real server

- Trace validation: check that a trace of the C code is a behaviour of the
  round-trip specification
  ([freeunit-exp#166](https://github.com/freeunitorg/freeunit-exp/issues/166)).
- Run the [conformance tests](verification/conformance.md) against a live
  `unitd` regularly.
- Model C, rules read from the C source of a chosen branch
  ([PR 26](https://github.com/andypost/freeunit-model/pull/26)). It does not look for races.
- Give the model its first version, named after the FreeUnit release
  ([versions](versions.md)), after 1.37.4 is out and Model C has been tried.

## Proposals for the server

These are ideas. They are not in FreeUnit master.

- [K1 worker-side baton pass and K2 single-buffer response framing](benchmarks/optimizations.md).
- [Shared memory slabs per engine without a lock](benchmarks/lockfree-shm.md).
- HTTP/2, which is in open FreeUnit pull requests, and TLS 0-RTT early data.
  The Python models of both exist and are marked as proposals.
