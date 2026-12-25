'use strict';
/* The shipyard as text, with 3D and without (yard/README.md). The page puts YardCard.css into one <style>. Text from GitHub goes in by textContent only. */
function YardCard({T, el, code}) {
  const STATES = {making: 'Being made', checking: 'Being checked', waiting: "Waits for the maintainer's decision", new: 'New, no details yet'};
  /* hammer, magnifier, bell, star */
  const SIGNS = {making: '<path d="M13 3l8 8-3 3-8-8zM12.5 9.5 3 19l2 2 9.5-9.5"/>', checking: '<circle cx="10" cy="10" r="6"/><path d="M14.5 14.5 21 21"/>', waiting: '<path d="M6 17v-6a6 6 0 0 1 12 0v6l2 1H4zM10 21h4M12 3v2"/>', new: '<path d="m12 3 2.7 5.8 6.3.8-4.6 4.3 1.2 6.2-5.6-3.1-5.6 3.1 1.2-6.2L3 9.6l6.3-.8z"/>'};
  const node = el('div', 'yard-card'), news_ = el('p', 'yard-news'), body = el('div'); news_.setAttribute('role', 'status'); node.append(news_, body);
  const when = s => { const d = new Date(s); return isNaN(d) ? '?' : new Intl.DateTimeFormat(code, {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'}).format(d); };
  function title(data, pr) {
    let href = null; try { href = Yard.link(data, pr); } catch (e) { console.warn(e); }   /* no address: the title stands without a link */
    const a = el(href ? 'a' : 'span', 'yard-link'), t = el('span', '', String(pr.title)); t.lang = 'en'; a.append(el('b', '', '#' + pr.n), t);
    if (href) { a.href = href; a.target = '_blank'; a.rel = 'noopener'; a.setAttribute('data-key', pr.repo + '#' + pr.n); }
    return a;
  }
  function item(data, pr) {
    const li = el('li', 'yard-pr'), state = Yard.state(pr), line = el('p', 'yard-state yard-' + state), sign = el('span', 'yard-sign');
    sign.setAttribute('aria-hidden', 'true'); sign.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false">' + SIGNS[state] + '</svg>';
    line.append(sign, el('span', '', T(STATES[state]))); li.append(title(data, pr), line);
    const who = list => [...new Set(list)].join(', '), made = who(pr.made || []), read = pr.read || [], now = read.filter(r => r.now).map(r => r.who), before = read.filter(r => !r.now && !now.includes(r.who)).map(r => r.who);
    if (made) li.append(el('p', 'small', T('Wrote: {names}', {names: made})));
    if (now.length) li.append(el('p', 'small', T('Read this version: {names}', {names: who(now)})));
    if (before.length) li.append(el('p', 'small', T('Read an earlier version: {names}', {names: who(before)})));
    li.append(el('p', 'small', T('Opened: {time}', {time: when(pr.opened)})));
    return li;
  }
  function show(data, {news = [], old = false, fault = false} = {}) {
    const fresh = news.map(p => '#' + p.n).join(', ');
    const said = !news.length ? '' : news.length === 1 ? T('New: {list}. The Postwoman has a letter about it.', {list: fresh}) : T('New: {list}. The Postwoman has a letter about them.', {list: fresh});
    if (news_.textContent !== said) news_.textContent = said;   /* the same news is not read out twice */
    const at = document.activeElement, key = at && body.contains(at) ? at.getAttribute('data-key') : null;
    const parts = [], repo = data.repos[0] || {}, time = when(data.as_of);
    if (data.prs.length) { const ul = el('ul', 'yard-list'); ul.append(...data.prs.map(p => item(data, p))); parts.push(ul); }
    else parts.push(el('p', 'yard-empty', T('No change lies here right now.')));
    if (repo.more > 0) parts.push(el('p', 'yard-more', T('And {n} more', {n: repo.more})));
    parts.push(el('p', 'small', T('Milestone {m}. As of {time}.', {m: repo.milestone, time})));
    if (old) parts.push(el('p', 'small yard-warn', T('These facts are older than three hours.')));
    if (fault) parts.push(el('p', 'small yard-warn', T('GitHub does not answer now. You see what was known at {time}.', {time})));
    parts.push(el('p', 'small', T('GitHub shows who wrote and who read, not who works at this moment.')));
    if (code !== 'en' && data.prs.length) parts.push(el('p', 'small', T('The titles are in English.')));
    body.replaceChildren(...parts);
    if (key) { const a = [...body.querySelectorAll('[data-key]')].find(a => a.getAttribute('data-key') === key); if (a) a.focus({preventScroll: true}); }
  }
  return {node, show};
}
YardCard.css = `
.yard-card{padding:12px 18px 16px;overflow-wrap:anywhere}
.yard-card p{margin:0}
.yard-news{color:var(--gold);font-weight:600}.yard-news:not(:empty){margin-bottom:10px!important;padding:10px 12px;border:2px solid var(--gold);border-radius:12px;background:var(--panel2)}
.yard-list{list-style:none;margin:0;padding:0;display:grid;gap:10px}
.yard-pr{border:2px solid var(--line);border-radius:12px;background:var(--panel2);padding:4px 12px 10px}
.yard-link{display:flex;align-items:center;gap:8px;min-height:44px;padding:4px 0;color:var(--ink);font-weight:600}
a.yard-link{text-decoration-color:var(--teal);text-underline-offset:3px}
.yard-link b{flex:none;color:var(--gold)}.yard-link span{min-width:0}
.yard-state{display:flex;align-items:flex-start;gap:8px;margin-bottom:4px!important}
.yard-sign{flex:none;display:flex}
.yard-making{color:var(--ember)}.yard-checking{color:var(--teal)}.yard-waiting{color:var(--gold)}.yard-new{color:var(--soft)}
.yard-more{margin-top:10px!important;font-weight:600}
.yard-card>div>.small{margin-top:8px}
.yard-empty{color:var(--soft)}
.yard-card .yard-warn{color:var(--ember)}
`;
if (typeof module !== 'undefined') module.exports = YardCard;
