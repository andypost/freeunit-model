'use strict';
/* The shipyard as text, with 3D and without (yard/README.md). The page puts YardCard.css into one <style>. Text from GitHub goes in by textContent only. */
const STATES = {making: 'Being made', checking: 'Being checked', waiting: "Waits for the maintainer's decision", new: 'New, no details yet'};
/* hammer, magnifier, bell, star */
const SIGNS = {making: '<path d="M13 3l8 8-3 3-8-8zM12.5 9.5 3 19l2 2 9.5-9.5"/>', checking: '<circle cx="10" cy="10" r="6"/><path d="M14.5 14.5 21 21"/>', waiting: '<path d="M6 17v-6a6 6 0 0 1 12 0v6l2 1H4zM10 21h4M12 3v2"/>', new: '<path d="m12 3 2.7 5.8 6.3.8-4.6 4.3 1.2 6.2-5.6-3.1-5.6 3.1 1.2-6.2L3 9.6l6.3-.8z"/>'};
function yardSign(el, state) {
  const sign = el('span', 'yard-sign'); sign.setAttribute('aria-hidden', 'true'); sign.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false">' + SIGNS[state] + '</svg>'; return sign;
}
function YardCard({T, el, code}) {
  const node = el('div', 'yard-card'), news_ = el('p', 'yard-news'), body = el('div'); news_.setAttribute('role', 'status'); node.append(news_, body);
  const when = s => { const d = new Date(s); return isNaN(d) ? '?' : new Intl.DateTimeFormat(code, {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'}).format(d); };
  function title(data, pr) {
    let href = null; try { href = Yard.link(data, pr); } catch (e) { console.warn(e); }   /* no address: the title stands without a link */
    const a = el(href ? 'a' : 'span', 'yard-link'), t = el('span', '', String(pr.title)); t.lang = 'en'; a.append(el('b', '', '#' + pr.n), t);
    if (href) { a.href = href; a.target = '_blank'; a.rel = 'noopener'; a.setAttribute('data-key', pr.repo + '#' + pr.n); }
    return a;
  }
  function item(data, pr) {
    const li = el('li', 'yard-pr'), state = Yard.state(pr), line = el('p', 'yard-state yard-' + state);
    line.append(yardSign(el, state), el('span', '', T(STATES[state]))); li.append(title(data, pr), line);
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
/* The flying board over the map, on trial (?try=board): only numbers and states, the same facts as the card; a tap opens the card of the yard.
   On a narrow screen there is room for the counts alone. */
function YardBoard({T, el, code, open}) {
  const ORDER = ['waiting', 'checking', 'new', 'making'];
  const node = el('button'); node.type = 'button'; node.id = 'board'; node.hidden = true; node.addEventListener('click', open);
  function show(data, {old = false} = {}) {
    const prs = data.prs.map(p => ({n: p.n, state: Yard.state(p)})).sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || b.n - a.n);
    const d = new Date(data.as_of), time = isNaN(d) ? '?' : new Intl.DateTimeFormat(code(), {hour: '2-digit', minute: '2-digit'}).format(d);
    const n = prs.length + ((data.repos[0] || {}).more || 0), span = (c, ...kids) => { const s = el('span', c); s.append(...kids); return s; };
    const head = span('board-head', el('b', '', T('In work: {n}', {n})), el('span', old ? 'board-old' : '', old ? T('Old data') : T('As of {time}', {time})));
    const rows = span('board-rows', ...prs.map(p => span('board-row yard-' + p.state, el('b', '', '#' + p.n), yardSign(el, p.state), el('span', '', T(STATES[p.state])))));
    if (n > prs.length) rows.append(el('span', 'board-row', '+' + (n - prs.length)));
    const counts = span('board-counts', ...ORDER.flatMap(state => { const k = prs.filter(p => p.state === state).length; if (!k) return []; const s = span('yard-' + state, yardSign(el, state), el('b', '', String(k)), el('span', 'board-say', T(STATES[state]))); return [s]; }));
    node.replaceChildren(head, rows, counts); node.hidden = false;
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
#board{position:absolute;z-index:2;left:50%;top:10px;transform:translateX(-50%);max-width:min(300px,calc(100% - 24px));padding:8px 12px;border:3px solid #6b4a2b;border-radius:14px;border-top-color:#e8f0f2;background:#0b1c1e;box-shadow:0 6px 18px #0009;text-align:left;font-size:13px;line-height:1.3}
#board[hidden]{display:none}#board .yard-sign svg{width:16px;height:16px}
.board-head{display:flex;justify-content:space-between;gap:14px;margin-bottom:4px}.board-head b{color:var(--gold)}.board-head span{color:var(--soft)}.board-head .board-old{color:var(--ember)}
.board-rows{display:grid;gap:3px}.board-row{display:flex;align-items:center;gap:6px}.board-row b{font:600 13px/1.5 ui-monospace,Menlo,Consolas,monospace;color:var(--ink);background:#22373a;border-radius:4px;padding:0 5px}
.board-counts{display:none;justify-content:center;gap:16px}.board-counts>span{display:flex;align-items:center;gap:4px}.board-say{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
@media(max-width:760px),(max-height:520px){#board{top:8px;min-height:44px;left:12px;transform:none;padding:5px 10px}.board-rows,.board-head span{display:none}.board-head{margin:0;justify-content:center}.board-counts{display:flex}}
`;
if (typeof module !== 'undefined') module.exports = YardCard;
