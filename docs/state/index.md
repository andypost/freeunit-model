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
This build has no state data. `tools/state_page.py` fills this part when the site is
published.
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
