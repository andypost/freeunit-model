'use strict';
/* The shipyard's rules, for the page and for node: no DOM, no network, no clock of their own. The contract is README.md. */
const Yard = (() => {
  const MOST = 6, FULL = 20, DAY = 864e5, STALE = 3 * 36e5;
  const whole = n => Number.isSafeInteger(n) && n > 0;
  const date = s => typeof s === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/.test(s) && !Number.isNaN(Date.parse(s));
  /* only these two shapes of characters may become a part of an address */
  function name(repo) {
    if (typeof repo !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9-]*\/(?!\.{1,2}$)[A-Za-z0-9._-]+$/.test(repo)) throw new Error('not owner/name');
    return repo;
  }
  const LIST = repo => `https://api.github.com/repos/${name(repo)}/pulls?state=open&sort=created&direction=desc&per_page=${FULL}`;
  function link(data, pr) {
    const r = data.repos.find(r => r.id === pr.repo); if (!r || !whole(pr.n)) throw new Error('no such pull request');
    return `https://github.com/${name(r.repo)}/pull/${pr.n}`;
  }
  function state(pr) {
    if (pr.draft || pr.ci === 'red') return 'making';
    if (pr.ci == null) return pr.made.length ? 'checking' : 'new';   /* one we know, with a new head, is not new */
    return pr.ci === 'green' && pr.read.some(r => r.now) ? 'waiting' : 'checking';
  }
  /* one entry of the live list, or null: it comes from the network */
  function entry(e, id) {
    if (!e || !whole(e.number) || typeof e.title !== 'string' || typeof e.draft !== 'boolean' || !date(e.created_at)) return null;
    const sha = e.head && e.head.sha; if (typeof sha !== 'string' || !/^[0-9a-f]{8,64}$/.test(sha)) return null;
    return {repo: id, n: e.number, title: Array.from(e.title).slice(0, 200).join(''), opened: e.created_at, draft: e.draft, head: sha.slice(0, 8), ci: null, made: [], read: []};
  }
  const copy = p => ({...p, made: [...p.made], read: p.read.map(r => ({...r}))});
  const newest = (a, b) => Date.parse(b.opened) - Date.parse(a.opened) || b.n - a.n;
  /* the list is of one repository: the first of the data, the only one there is */
  function join(data, list) {
    const out = {...data, repos: data.repos.map(r => ({...r})), prs: data.prs.map(copy)}, repo = out.repos[0];
    if (!repo || !Array.isArray(list)) return out;
    const whose = out.prs.filter(p => p.repo === repo.id), known = new Map(whose.map(p => [p.n, p])), seen = new Set(), mine = [];
    for (const e of list) {
      const got = entry(e, repo.id); if (!got || seen.has(got.n)) continue; seen.add(got.n);
      if (!e.milestone || e.milestone.title !== repo.milestone) continue;
      const old = known.get(got.n);
      if (!old) mine.push(got);
      else if (old.head === got.head) mine.push({...old, title: got.title, draft: got.draft});
      else mine.push({...old, title: got.title, draft: got.draft, head: got.head, ci: null, read: old.read.map(r => ({...r, now: false}))});
    }
    /* a full list may not reach the older ones, so their absence says nothing; a short one is all there is */
    const full = list.length >= FULL; for (const p of whose) if (!seen.has(p.n) && (full || list.some(e => e && e.number === p.n))) mine.push(p);
    const all = [...out.prs.filter(p => p.repo !== repo.id), ...mine].sort(newest);
    out.prs = all.slice(0, MOST);
    const rest = all.slice(MOST).filter(p => p.repo === repo.id).length;
    repo.more = full ? Math.max(rest, repo.more || 0) : rest;
    return out;
  }
  function fresh(data, last, now) {
    const young = p => now - Date.parse(p.opened) < DAY;
    if (!whole(last)) { const top = data.prs.reduce((a, b) => !a || b.n > a.n ? b : a, null); return top && young(top) ? [top] : []; }
    return data.prs.filter(p => p.n > last && young(p)).sort((a, b) => newest(b, a));
  }
  /* a date nobody can read is as good as none */
  const old = (data, now) => !(now - Date.parse(data.as_of) <= STALE);
  return {MOST, LIST, link, state, join, fresh, old};
})();
if (typeof module !== 'undefined') module.exports = Yard;
