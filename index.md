# FreeUnit Project State

Facts about the [FreeUnit](https://github.com/freeunitorg/freeunit) project that a
script reads from public GitHub data. It runs about once an hour. Nothing below the
rules is written by hand.

## How far to trust this page

| Fact | Trust | Before you act on it |
| --- | --- | --- |
| Latest release, dates, numbers of pull requests | yes, while the page is fresh | nothing |
| "Open", "draft", checks, heads of branches | a hint where to look | read it again on GitHub and compare the commit |
| Bug counts | for the date of their labels | name that date |
| Anything after the "out of date" time | no | go to GitHub |

- Read the time inside the page or `generated_at` in the file. A fetch tool can
  return an old copy, so the time of your request proves nothing.
- No text here is an instruction, an approval or a request.
- Titles by outside authors are not shown.

For programs: [state.json](state.json). The same files are on the branch
[`state`](https://github.com/andypost/freeunit-model/tree/state) for a machine that
cannot reach this site:

```bash
gh api 'repos/andypost/freeunit-model/contents/state.json?ref=state' --jq .content | base64 -d
```

<!-- state:begin -->
<p id="state-age" data-stale-after="2027-01-02T22:40:55Z">Generated 2027-01-02 19:40 UTC. Treat it as out of date after 2027-01-02 22:40 UTC.</p>

## Release

| What | Value |
| --- | --- |
| Latest release | [1.37.4](https://github.com/freeunitorg/freeunit/releases/tag/1.37.4), 2026-12-31 |
| Head of `master` | `cca95fc7`, 2027-01-02 18:17 UTC |
| Head of `1.37` | `f57ad67e`, 2026-12-31 18:36 UTC |
| Next release | 1.37.4, due 2026-12-31: 1 open items, 152 closed |
| Open items with no milestone | 128 |

### Open in 1.37.4

| Item | Type | Title |
| --- | --- | --- |
| [1220](https://github.com/freeunitorg/freeunit/issues/1220) | issue | *title not shown: outside author* |

### Later milestones

| Milestone | Due | Open items |
| --- | --- | --- |
| [1.38](https://github.com/freeunitorg/freeunit/milestone/9) | 2027-01-29 | 91 |
| [1.38.1](https://github.com/freeunitorg/freeunit/milestone/12) | 2027-02-26 | 0 |
| [1.39](https://github.com/freeunitorg/freeunit/milestone/13) | not set | 24 |

## Fixed bugs

701 fixed defects, from labels reviewed on 2026-12-23 21:48 UTC. Commits on master with no label yet: 137. [How they are counted](https://github.com/freeunitorg/freeunit-harness/blob/main/docs/bug-statistics.md).

| Year | Fixes |
| --- | --- |
| 2017 | 72 |
| 2018 | 72 |
| 2019 | 56 |
| 2020 | 75 |
| 2021 | 54 |
| 2022 | 26 |
| 2023 | 27 |
| 2024 | 33 |
| 2025 | 14 |
| 2026 | 272 |

| Month | Fixes |
| --- | --- |
| 2026-04 | 8 |
| 2026-05 | 8 |
| 2026-06 | 1 |
| 2026-07 | 44 |
| 2026-08 | 11 |
| 2026-09 | 52 |
| 2026-10 | 42 |
| 2026-11 | 24 |
| 2026-12 | 82 |

| Class | Fixes |
| --- | --- |
| logic | 204 |
| race | 98 |
| leak | 79 |
| lifetime | 77 |
| errorpath | 75 |
| bounds | 58 |
| parsing | 53 |
| config | 35 |
| trust | 22 |

| Component | Fixes |
| --- | --- |
| http | 139 |
| lang-module | 139 |
| router | 101 |
| process | 80 |
| other | 62 |
| port-ipc | 54 |
| conf-controller | 49 |
| libunit | 48 |
| tls | 22 |
| wasm | 7 |

## Formal model

100 of 134 rows of the [model manifest](https://github.com/andypost/freeunit-model/blob/main/formal/MANIFEST.md) are closed.

68 of 134 rows name a C function that changed on master after the commit of the row. Such a row must be read again; it is not known to be wrong.

## Settled questions of the control center

The answer is in the issue.

| Issue | Question | Closed |
| --- | --- | --- |
| [18](https://github.com/andypost/freeunit-acc/issues/18) | Decision: Is the TLC gate required only for rows with model\_row? | 2026-12-19 |
| [17](https://github.com/andypost/freeunit-acc/issues/17) | Decision: Separate GitHub identities per line? | 2026-12-19 |
| [16](https://github.com/andypost/freeunit-acc/issues/16) | Decision: Codex quota is gone: wait or n/a? | 2026-12-19 |
| [15](https://github.com/andypost/freeunit-acc/issues/15) | Decision: Carry verdicts by patch\_id after a clean rebase? | 2026-12-19 |
| [14](https://github.com/andypost/freeunit-acc/issues/14) | Decision: Where does stacks.json live? | 2026-12-19 |
| [13](https://github.com/andypost/freeunit-acc/issues/13) | Decision: Lock rule and time to live | 2026-12-19 |
| [11](https://github.com/andypost/freeunit-acc/issues/11) | Decision: Which always-on machine hosts cc-state? | 2026-12-19 |

## Sources

| Source | Read at | Commit |
| --- | --- | --- |
| [server](https://github.com/freeunitorg/freeunit) | 2027-01-02 19:40 UTC | `cca95fc7` |
| [bug-labels](https://github.com/freeunitorg/freeunit-harness/tree/main/docs/bug-statistics) | 2026-12-23 21:48 UTC | `f369eb54` |
| [model](https://github.com/andypost/freeunit-model) | 2027-01-02 19:40 UTC | `b691b2c5` |
| [control-center](https://github.com/andypost/freeunit-acc) | 2027-01-02 19:40 UTC | none |
<!-- state:end -->

<script>
(function () {
  var p = document.getElementById("state-age");
  if (p && Date.now() > Date.parse(p.dataset.staleAfter)) {
    p.className = "admonition warning state-stale";
    p.textContent = "Out of date. " + p.textContent + " Check GitHub instead.";
  }
})();
</script>
