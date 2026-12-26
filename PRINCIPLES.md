# Principles of the FreeUnit model

What a model here is for and when we trust its result: TLA+ specifications,
Python models and the pages that show them. The server has its
[own principles](https://github.com/freeunitorg/freeunit-exp/blob/main/PRINCIPLES.md).
Detailed rules for TLA+ rows are in [formal/MANIFEST.md](formal/MANIFEST.md);
if it conflicts with this file, ask the maintainer and correct one of them.

## 1. One question, stated limits

Write the question first, for example "can a request be lost when the idle
timer stops its process?". Name the C function behind each step and the
commit; a line number is only a note. List the bounds, the atomic steps and
what is left out: the result holds only under these. If the fixed code still
fails in a wider environment, keep that configuration as a known gap; do not
narrow the model until it passes.

## 2. A check must fail on the broken version

A run with no error is not enough, because an invariant that is always true
also passes.

- TLA+: a manifest row is `closed` only with a mutant configuration that
  fails.
- Python simulation: a test breaks the model and expects the violation
  (Model B does not do this yet).
- Rules read from C (Model C): a test weakens a guard and expects a report.

## 3. A result names its code and gets old

Say what it describes: a commit on master or a release branch, an unmerged
pull request with its head, or a design with no code. A result for a pull
request says nothing about master. When a named function changes, or the
pull request merges in another form, the result is "recheck", not "closed".
`formal/manifest.py` does not track this yet.

## 4. Only Unit shows a bug

A violation is a question about the C code. Reproduce it on a running
`unitd` or in a C test; if the code cannot do it, fix the model and write
down why. Do not write "proved" or "verified": write what was checked and
under which bounds. Pictures (the 3D scene, the game, animations) are not
evidence; they say what is simplified, planned or invented.

## 5. Use the right tool, once

| Question | Tool |
| --- | --- |
| Order of events, lost wake-ups, deadlocks | TLA+ with TLC |
| Several actors over time | executable model |
| Who may send or do what, across branches | rules read from the C source |
| Pages given back to the kernel per request | heap trace of unitd replayed on the real allocator |
| Overflow, leaks, memory errors | tests and sanitizers, not a model |

Do not model one path twice unless each model adds something.

## 6. Take from the source what a tool can

Constants, structure layouts and names come from the C source of the chosen
branch. Mark behaviour written by hand, so a reader sees what can fall
behind.

## Changing this file

Keep it short. Add a principle when a question comes up more than once;
remove one that nobody follows.
