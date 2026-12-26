'use strict';
/* The page: examples.json gives the starting texts, engine.js the rules, this file the picture. */
{
const T = I18N.t, $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';'), code = s => `<code>${esc(s)}</code>`;
const {get, list, key} = Engine;
const FORM = {
  listener: '<circle cx="16" cy="16" r="15"/>', rule: '<path d="M16 2 31 29H1Z"/>', app: '<path d="M2 2h28v28H2z"/>',
  files: '<path d="M2 3h28v6H2zM2 13h28v6H2zM2 23h28v6H2z"/>', other: '<path fill-rule="evenodd" d="M16 1a15 15 0 1 1 0 30 15 15 0 0 1 0-30Zm0 8a7 7 0 1 0 0 14 7 7 0 0 0 0-14Z"/>',
  ready: '<path d="M1 23a15 15 0 0 1 30 0Z"/>', end: '<path d="M7 2 16 11 25 2l5 5-9 9 9 9-5 5-9-9-9 9-5-5 9-9-9-9Z"/>', yes: '<path d="m3 17 5-5 6 6L26 6l5 5-17 17Z"/>'
};
const form = k => `<svg viewBox="0 0 32 32" fill="currentColor" aria-hidden="true">${FORM[k]}</svg>`;
const tile = k => `<div class="tile k-${k}">${form(k)}</div>`;
let all = [], ex, root = null, good = null, wrong = null, back = [], probes = [], disk, ask, got = null, listener, converted = null, timers = [], own = '', C = null, versus = null;      /* versus: the nginx file and its answers */

const alphabet = () => [
  ['listener', T('Listener'), T('The door: the address where the server waits')],
  ['rule', T('Rule'), T('A fork: does the request fit?')],
  ['app', T('Application'), T('Your program makes the answer')],
  ['files', T('Files'), T('A folder on the disk')],
  ['other', T('Another server'), T('The request is passed on')],
  ['ready', T('Ready answer'), T('A code or a redirect, at once')]];
const LABEL = () => ({uri: T('path'), method: T('method'), host: T('host'), headers: T('header'), arguments: T('argument'), cookies: T('cookie'), query: T('query'), source: T('visitor’s address'), destination: T('server’s address'), scheme: T('scheme'), if: T('condition')});

/* ---- words for an answer ---- */
function say(e) {
  const w = {
    nomatch: T('No rule fits this request'), file: T('There is no such file, and nothing stands behind it'), pass: T('This road leads nowhere'), method: T('Files are given only for GET and HEAD'),
    path: T('The server cannot read this path'), types: T('This type of file is closed here'), return: T('A ready answer'), rewrite: T('The new path is not a path')
  };
  switch (e.kind) {
    case 'app': return ['app', T('The application “{a}” answers', {a: e.app}), e.target ? T('target “{x}”', {x: e.target}) : ''];
    case 'file': return ['files', T('200: the visitor gets a file'), e.file];
    case 'redirect': return ['ready', T('{s}: the visitor is sent to another address', {s: e.status}), e.to];
    case 'proxy': case 'upstream': return ['other', T('Another server answers'), e.to];
    case 'status': return [e.why === 'return' ? 'ready' : 'end', e.status + ': ' + w[e.why], e.to || ''];
    case 'loop': return ['end', T('500: the request goes round in a circle'), T('FreeUnit stops after 256 turns')];
    case 'ask': return ['files', T('Is there such a file on your server?'), e.file];
    case 'unknown': return ['end', T('The map cannot tell'), T('It does not know this part: {x}', {x: e.what})];
    default: return ['end', T('There is no listener: nobody waits for requests'), ''];
  }
}
/* the text of a stored answer, such as "app blog" */
function sayKey(k) {
  const [a, ...r] = k.split(' '), x = r.join(' ');
  if (a === 'app') return esc(T('application')) + ' ' + code(x);
  if (a === 'file') return esc(T('file')) + ' ' + code(x);
  if (a === 'php') return esc(T('program')) + ' ' + code(x);
  if (a === 'proxy' || a === 'upstream') return esc(T('server')) + ' ' + code(x);
  return code(k);
}
/* What a refusal means, in plain words */
function plain(d) {
  let m;
  if ((m = /invalid location "(.*)"\.$/.exec(d))) return T('This road leads nowhere: the configuration has no “{x}”.', {x: m[1]});
  if ((m = /^Unknown parameter "(.*)"\.$/.exec(d))) return T('FreeUnit does not know the word “{x}” in this place.', {x: m[1]});
  if (/^The "action" object/.test(d)) return T('A rule needs exactly one goal: pass, return, share or proxy.');
  if (/^Failed to apply/.test(d)) return T('This rule has no action. FreeUnit refuses it too, but does not name the reason.');
  if (/double/.test(d)) return T('One star is enough: it already stands for any text.');
  return '';
}

/* ---- state ---- */
const now = () => ({method: $('method').value, target: $('target').value.trim() || '/', host: $('host').value.trim() || 'localhost', source: $('source').value.trim() || '127.0.0.1', tls: $('tls').checked,
  headers: $('headers').value.split('\n').map(l => l.split(/:(.*)/s)).filter(p => p.length > 1).map(p => [p[0].trim(), p[1].trim()])});
const probe = ([p, want, note]) => { const s = p.split(' '); return {method: s[1] ? s[0] : 'GET', target: s.at(-1), want, note}; };
function open(id, push = true) {
  if (ex?.id === 'own') own = $('json').value;
  ex = all.find(e => e.id === id) || all[0];
  disk = {files: [...ex.disk], none: [], open: ex.id === 'own'};
  probes = ex.probes.map(probe); back = []; converted = null; versus = null; listener = undefined; good = null;
  $('method').value = 'GET'; $('target').value = ex.ask; $('host').value = 'localhost'; $('headers').value = ''; $('source').value = '127.0.0.1'; $('tls').checked = false;
  $('json').value = ex.id === 'own' && own ? own : ex.text;
  if (push) history.replaceState(null, '', '#' + ex.id);
  read(); go(false);
}
function read() {
  $('json').style.background = '';                  /* the marked line belongs to the old text */
  wrong = null;
  try { root = Engine.parse($('json').value); const bad = Engine.check(root); if (bad.length) wrong = bad; else good = root; }
  catch (e) { if (!e.json) throw e; wrong = e; root = null; }
  if (root && !get(root, 'listeners')?.m?.has(listener)) listener = undefined;
  if (versus && root && !wrong) versus.base = C.judge(versus.plan, root, versus.known);
}
function write(text) { back.push({text: $('json').value, versus, converted}); $('json').value = text; read(); go(false); }
function go(walk) {
  timers.forEach(clearTimeout); timers = [];
  ask = now();
  got = root && !wrong ? Engine.send(root, ask, disk, listener) : null;
  draw();
  if (walk && got && !matchMedia('(prefers-reduced-motion:reduce)').matches) run();
}

/* ---- the picture ---- */
/* a button that opens the values of these nodes for a change without the text */
const change = list => root && list.length ? `<button type="button" class="change" data-edit="${list.map(n => n.from).join(' ')}">${T('Change')}</button>` : '';
const words = n => !n ? [] : n.t === 'string' || n.t === 'number' ? [n] : n.t === 'array' ? n.a.flatMap(words) : n.m ? [...n.m.values()].flatMap(words) : [];
function legs(a, seen) {
  if (!a || a.t !== 'object') return `<div class="leg off">${tile('end')}<p>${T('No action')}</p></div>`;
  const id = a.from, st = seen.get(id), cls = st ? 'on' : 'idle', g = k => a.m.get(k), extra = [];
  if (g('rewrite')) extra.push(T('first the path becomes {x}', {x: g('rewrite').v}));
  if (g('response_headers')) extra.push(T('with extra headers'));
  for (const k of ['index', 'types', 'chroot']) if (g(k)) extra.push(k);
  const more = extra.length ? `<small>${esc(extra.join(', '))}</small>` : '';
  const own = ['pass', 'return', 'location', 'proxy', 'share'].flatMap(k => words(g(k)));
  const leg = (k, text) => `<div class="leg ${cls}" data-n="${id}">${tile(k)}<div><p>${text}</p>${more}${change(own)}</div></div>`;
  if (g('pass')) return pass(g('pass'), leg);
  if (g('return')) return leg('ready', code(g('return').v) + (g('location') ? ' → ' + code(g('location').v) : ''));
  if (g('proxy')) return leg('other', code(g('proxy').v));
  if (g('share')) {
    const f = g('fallback'), went = f && seen.has(f.from);
    return leg('files', list(g('share')).map(s => code(s.v)).join('<br>')) + (f ? `<div class="else ${went ? 'on' : ''}">${T('if there is no such file')}</div>` + legs(f, seen) : '');
  }
  return `<div class="leg off">${tile('end')}<p>${T('No action')}</p></div>`;
}
function pass(p, leg) {
  const s = (p.v || '').split('/').map(x => { try { return decodeURIComponent(x); } catch (e) { return x; } }), fixed = !/[$`]/.test(p.v);
  if (fixed && !Engine.leads(root, p.v)) return leg('end', `${T('Leads nowhere')}: ${code(p.v)}`);
  if (s[0] === 'applications') { const t = get(root, 'applications', s[1], 'type')?.v; return leg('app', `<b>${esc(s[1])}</b>${s[2] ? ', ' + T('target “{x}”', {x: esc(s[2])}) : ''}${t ? `<small>${esc(t)}</small>` : ''}`); }
  if (s[0] === 'upstreams') { const v = get(root, 'upstreams', s[1], 'servers'); return leg('other', `<b>${esc(s[1])}</b>${v?.m ? `<small>${esc([...v.m.keys()].join(', '))}</small>` : ''}`); }
  return leg('rule', T('road {x}', {x: code(p.v)}));
}
function condition(m, by) {
  if (!m?.m?.size) return `<b>${T('any request')}</b>`;
  const L = LABEL(), chip = n => `<code${by.has(n) ? ' class="by"' : ''}>${esc(n.v === '' ? '""' : n.v)}</code>`;
  const chips = v => list(v).map(n => n.t === 'object' ? [...n.m].map(([k, x]) => `${esc(k)}: ${list(x).map(chip).join('')}`).join(', ') : chip(n)).join(' ');
  return [...m.m].map(([k, v]) => `<b>${L[k] || esc(k)}</b> <span class="pats">${chips(v)}</span>`).join('<br>');
}
function draw() {
  $('own').hidden = ex.id !== 'own';
  $('picker').setAttribute('aria-label', T('Examples'));
  $('alphabet').innerHTML = alphabet().map(([k, a, b]) => `<li class="k-${k}">${form(k)}<div><b>${a}</b><span>${b}</span></div></li>`).join('');
  $('picker').innerHTML = all.map(e => `<button type="button" data-ex="${e.id}"${e === ex ? ' aria-current="page"' : ''}>${T(e.name)}</button>`).join('');
  $('task').innerHTML = `<h2>${T(ex.title)}</h2><p>${T(ex.task)}</p>${ex.id === 'own' ? '' : `<p>${T('Files on the disk')}: ${ex.disk.map(code).join(' ')}</p>`}`;
  answer(); if (root) map(); $('map').classList.toggle('stale', !root); if (!root && !good) $('map').innerHTML = '';
  checks(); advice(); state(); nginx();
  dispatchEvent(new CustomEvent('fu-map', {detail: {lesson: ex.id, text: $('json').value, method: ask.method, target: ask.target, result: got ? key(got.end) : 'invalid',
    more: ask.host !== 'localhost' || ask.source !== '127.0.0.1' || ask.tls || ask.headers.length > 0}}));           /* for ferryman.js */
}
function answer() {
  if (!got) { $('answer').innerHTML = tile('end') + `<p class="say">${T('FreeUnit does not take this configuration')}<small>${T('A running server keeps the last good one')}</small></p>`; return; }
  const [k, a, b] = say(got.end);
  $('answer').innerHTML = tile(k) + `<div><p class="say">${esc(a)}${b ? `<small>${code(b)}</small>` : ''}${versus ? beside() : ''}</p>${got.end.kind === 'ask' ? `<p class="row"><button data-file="yes" type="button">${T('Yes')}</button><button data-file="no" type="button">${T('No')}</button></p>` : ex.id === 'own' || !probes.some(p => p.method === ask.method && p.target === ask.target) ? keep() : ''}</div>`;
}
/* what nginx says to the same request */
function beside() {
  const n = C.ask(versus.plan, ask, disk), line = n.line ? ' · ' + T('line {l}', {l: n.line}) : '';
  if (n.key.ask) return '';
  return `<small>nginx: ${n.key === 'unknown' ? T('the page cannot tell') + ' ' + code(n.what) : sayKey(n.key)}${line}</small>`;
}
const keep = () => !versus && got && !['ask', 'unknown', 'none'].includes(got.end.kind) && !probes.some(p => p.method === ask.method && p.target === ask.target) ? `<p class="row"><button data-keep type="button">${T('Keep this answer as expected')}</button></p>` : '';
function map() {
  const seen = new Map(), by = new Set();
  for (const t of got?.trace || []) { if (t.node) seen.set(t.node.from, t); if (t.from?.from !== undefined) seen.set(t.from.from, t); for (const x of t.tests || []) if (x.by) by.add(x.by); }
  const L = get(root, 'listeners'), names = L?.m ? [...L.m.keys()] : [], cur = listener ?? names[0], door = L?.m?.get(cur);
  const dead = new Map(Engine.dead(root).map(d => [d.road.a[d.j], d]));
  const target = door?.m?.get('pass');
  const toRoad = target && /^routes(\/|$)/.test(target.v) && Engine.leads(root, target.v);
  const leg = (k, text) => `<div class="leg ${got ? 'on' : 'off'}">${tile(k)}<div><p>${text}</p>${target ? change([target]) : ''}</div></div>`;
  let h = `<div class="top ${got ? 'on' : 'off'}" data-n="door">${tile('listener')}<div class="names">${names.length > 1 ? names.map(n => `<button type="button" data-listener="${esc(n)}" aria-pressed="${n === cur}">${esc(n)}</button>`).join('') : code(cur || T('no listener'))}</div></div>`;
  if (door && !toRoad) h += `<div class="else ${got ? 'on' : ''}">&nbsp;</div>` + (target ? pass(target, leg) : leg('app', `<b>${esc(door.m?.get('application')?.v ?? '')}</b>`));
  /* roads in the order in which the request can come to them; the rest is not connected */
  const roads = Engine.roads(root), order = [], find = v => { const s = Engine.segments(v || '') || []; return s[0] === 'routes' ? s[1] || '' : null; };
  const visit = n => { if (n === null || order.includes(n)) return; const r = roads.find(x => x[0] === n); if (!r) return; order.push(n); r[1].a?.forEach(s => { for (let a = get(s, 'action'); a; a = get(a, 'fallback')) visit(find(get(a, 'pass')?.v)); }); };
  visit(find(target?.v));
  const cold = roads.filter(r => !order.includes(r[0]) && r[1].a);
  for (const [name, road] of [...order.map(n => roads.find(r => r[0] === n)), ...cold]) {
    if (!road.a) continue;
    const isCold = !order.includes(name), title = 'routes' + (name ? '/' + name : '');
    if (name === order[0]) h += `<div class="else ${got ? 'on' : ''}">${name ? code(title) : '&nbsp;'}</div><div class="road first"><ol>`;
    else h += `<div class="road ${isCold ? 'cold' : ''}"><h3>${esc(title)}${isCold ? ' · ' + T('no road leads here from this listener') : ''}</h3><ol>`;
    h += `<li class="new"><button type="button" class="change" data-new="${road.from}">${T('New rule on top')}</button></li>`;
    const n = road.a.length, open = !road.a.some(s => !get(s, 'match')?.m?.size);
    road.a.forEach((s, i) => {
      const t = seen.get(s.from), c = !t ? 'idle' : t.ok ? 'hit' : 'passed', no = t && !t.ok ? t.tests.at(-1) : null, d = dead.get(s);
      const verdict = !t ? '' : t.ok ? T('fits: the request turns here') : no.k === 'if' ? T('does not fit, on to the next rule') : no.by ? T('does not fit: closed by {x}', {x: `<code>${esc(no.by.v)}</code>`}) : T('does not fit, on to the next rule');
      h += `<li class="step ${c} ${i === n - 1 && !open ? 'last' : ''}" data-n="s${s.from}"><i class="v v1"></i><i class="v v2"></i>${tile('rule')}<div class="what"><p class="cond">${condition(get(s, 'match'), by)}</p>${verdict ? `<p class="verdict">${verdict}</p>` : ''}${d ? `<p class="dead">${T('No request gets here: rule {i} takes everything first', {i: d.i + 1})}</p>` : ''}<p class="tools">${n > 1 ? `<button type="button" data-move="${esc(name)}|${i}|${i - 1}" aria-label="${T('Move rule {i} up', {i: i + 1})}"${i ? '' : ' disabled'}>↑</button><button type="button" data-move="${esc(name)}|${i}|${i + 1}" aria-label="${T('Move rule {i} down', {i: i + 1})}"${i < n - 1 ? '' : ' disabled'}>↓</button>` : ''}<button type="button" data-show="${s.from}|${s.to}"${isCold ? ' data-cold' : ''}>${T('Find this rule in JSON')}</button>${change(words(get(s, 'match')))}</p></div><i class="h"></i><div class="legs">${legs(get(s, 'action'), seen)}</div></li>`;
    });
    if (open) { const e = got?.trace.some(t => t.at === 'end' && t.node === road); h += `<li class="step end ${e ? 'hit' : 'idle'}" data-n="e${road.from}"><i class="v v1"></i>${tile('end')}<div class="what"><p class="cond"><b>${T('no rule fits')}</b> ${code('404')}</p></div></li>`; }
    h += '</ol></div>';
  }
  $('map').innerHTML = h;
  /* on a phone the thick line ends where the branch leaves it */
  for (const s of $('map').querySelectorAll('.step')) { const b = s.querySelector('.h'); if (b) s.style.setProperty('--rest', Math.max(0, s.getBoundingClientRect().bottom - b.getBoundingClientRect().bottom) + 'px'); }
}
/* A point walks the way that is already drawn. */
function run() {
  const M = $('map'), box = M.getBoundingClientRect(), stops = [], at = s => M.querySelector(`[data-n="${s}"]>.tile`);
  for (const t of got.trace) {
    const e = t.at === 'listener' ? at('door') : t.at === 'step' ? at('s' + t.node.from) : t.at === 'end' ? at('e' + t.node.from) : ['share', 'return', 'proxy'].includes(t.at) ? at(t.node.from) : t.from ? at(t.from.from) : null;
    if (e && e !== stops.at(-1)) stops.push(e);
  }
  if (stops.length < 2) return;
  const dot = document.createElement('div'); dot.id = 'runner'; M.append(dot);
  const to = e => { const b = e.getBoundingClientRect(); dot.style.transform = `translate(${b.left - box.left + b.width / 2 - 13}px,${b.top - box.top + b.height / 2 - 13}px)`; };
  to(stops[0]);
  const pace = Math.min(320, 2400 / stops.length); dot.style.transitionDuration = pace * .8 + 'ms';
  stops.slice(1).forEach((e, i) => timers.push(setTimeout(() => to(e), pace * (i + .3))));
  timers.push(setTimeout(() => dot.remove(), pace * stops.length + 700));
}

/* ---- the right side ---- */
function checks() {
  const el = $('checks');
  if (versus) { el.innerHTML = differences(); return; }
  if (!probes.length) { el.innerHTML = ''; return; }
  const rows = probes.map(p => { const e = root && !wrong ? Engine.send(root, p, disk, listener).end : null; return {p, k: e && key(e)}; }), ok = rows.filter(r => r.k === r.p.want).length;
  el.innerHTML = `<h2>${T('Expected answers')}</h2><p class="big">${ok === rows.length ? T('Everything goes where it should: {n} of {n}', {n: ok}) : T('In place: {k} of {n}', {k: ok, n: rows.length})}</p><ol>` + rows.map(({p, k}, i) => `<li class="${k === p.want ? '' : 'no'}">${form(k === p.want ? 'yes' : 'end')}<div><button type="button" class="ask" data-probe="${i}">${code((p.method === 'GET' ? '' : p.method + ' ') + p.target)}</button><p>${sayKey(p.want)}${k === p.want ? '' : `<br>${T('now')}: ${k ? k === 'ask' ? T('the map must know if a file is there') : sayKey(k) : T('no answer')}`}</p>${p.note ? `<p>${T(p.note)}</p>` : ''}</div>${p.mine ? `<button type="button" class="drop" data-drop="${i}" aria-label="${T('Remove')}">×</button>` : ''}</li>`).join('') + '</ol>';
}
const WHY = () => ({
  folder: T('FreeUnit sends the visitor to the address of the folder with a slash. No order of rules changes that.'),
  slash: T('nginx adds the slash itself, FreeUnit does not. No order of rules changes that.'),
  method: T('For a method other than GET and HEAD, nginx refuses with 405, FreeUnit goes to the fallback. No order of rules changes that.'),
  error: T('nginx has its own error page here. FreeUnit has no such option.'),
  index: T('nginx tries its own list of index files. FreeUnit looks only for index.html in a folder.')
});
let whole = false;
function differences() {
  const b = versus.base, m = versus.plan.missing, groups = new Map();
  if (!b || wrong) return `<h2>${T('nginx and FreeUnit')}</h2><p>${T('The comparison waits for a configuration that FreeUnit takes.')}</p>`;
  b.list.forEach((p, i) => { if (p.got.key !== p.want) { const k = p.method + ' ' + p.target; if (!groups.has(k)) groups.set(k, []); groups.get(k).push([p, i]); } });
  const rows = [...groups.values()], few = whole ? rows : rows.slice(0, 5);
  const files = p => { const yes = p.disk.files.filter(f => !versus.known.includes(f)), no = p.disk.none.filter(f => !yes.some(y => y.startsWith(f + '/'))); return [yes.length ? T('if there is {f}', {f: yes.map(code).join(', ')}) : '', no.length ? T('if there is no {f}', {f: no.map(code).join(', ')}) : ''].filter(Boolean).join('; '); };
  const notes = [m.length ? T('The page does not see the files that yours includes: {f}. Paste their text in place of the lines, or the answers may be wrong.', {f: m.map(x => code(x.file)).join(', ')}) : '',
    versus.plan.servers.length > 1 ? T('The file has {n} servers. Only the first one is compared.', {n: versus.plan.servers.length}) : '',
    b.blind.length ? T('No test request was found for these locations: {f}. Send one by hand.', {f: b.blind.map(x => code(x.title)).join(' ')}) : '',
    b.unknown.length ? T('The page cannot tell what nginx answers because of {f}.', {f: [...new Set(b.unknown.map(x => x.what))].map(code).join(', ')}) : ''].filter(Boolean);
  return `<h2>${T('nginx and FreeUnit')}</h2><p class="big">${rows.length ? T('The same answer for {k} requests of {n}', {k: b.same, n: b.total}) : T('The same answer for all {n} requests', {n: b.total})}</p>${notes.map(n => `<p class="dead">${n}</p>`).join('')}<ol>`
    + few.map(g => `<li class="no">${form('end')}<div><button type="button" class="ask" data-versus="${g[0][1]}">${code((g[0][0].method === 'GET' ? '' : g[0][0].method + ' ') + g[0][0].target)}</button>${g.slice(0, 2).map(([p]) => { const w = C.why(p, p.got.key), f = files(p); return `<p>${f ? `<small>${f}:</small><br>` : ''}nginx: ${sayKey(p.want)}${p.line ? ' · ' + T('line {l}', {l: p.line}) : ''}<br>FreeUnit: ${p.got.key === 'ask' ? T('the map must know if a file is there') : sayKey(p.got.key)}</p>${w ? `<p><small>${WHY()[w]}</small></p>` : ''}`; }).join('')}</div></li>`).join('')
    + `</ol>${rows.length > few.length ? `<p><button type="button" data-whole>${T('Show all {n}', {n: rows.length})}</button></p>` : ''}`;
}
let tip = null;
function advice() {
  if (versus) {
    tip = root && !wrong && versus.base ? C.suggest($('json').value, root, versus.plan, versus.known, versus.base) : null;
    const what = tip && {add: T('Put a rule at place {p}, as in line {l} of the nginx file:', {p: tip.place, l: tip.line}), fallback: T('Add to rule {p} what happens when there is no such file, as in line {l} of the nginx file:', {p: tip.place, l: tip.line}), move: T('Move rule {a} to place {b}.', {a: tip.from, b: tip.to})}[tip.what];
    $('advice').innerHTML = tip ? `<div class="card"><p class="big">${what}</p>${tip.action ? `<pre>${esc((tip.uri ? tip.uri + '  →  ' : '') + JSON.stringify(tip.action))}</pre>` : ''}<p>${T('The same answers: {k} of {n} instead of {o}.', {k: tip.same, n: tip.total, o: tip.now})}</p><button type="button" data-tip>${T('Do it')}</button></div>`
      : versus.base && versus.base.same < versus.base.total && !wrong ? `<div class="card plain"><p>${T('No single change brings the answers closer. Look at the rest one by one: some differences stay for good.')}</p></div>` : '';
    return;
  }
  tip = root && !wrong && probes.length ? Engine.advise($('json').value, root, probes, disk) : null;
  const left = root && !wrong && probes.some(p => key(Engine.send(root, p, disk).end) !== p.want);
  $('advice').innerHTML = tip ? `<div class="card"><p class="big">${T('Move rule {a} to place {b}: {k} answers of {n} will be in place instead of {o}.', {a: tip.from + 1, b: tip.to + 1, k: tip.good, n: probes.length, o: tip.now})}</p><button type="button" data-tip>${T('Move it')}</button></div>`
    : left && Engine.roads(root).some(r => r[1].a?.length > 1) ? `<div class="card plain"><p>${T('Moving one rule does not help with the rest. The rules themselves have to change.')}</p></div>` : '';
}
function state() {
  const el = $('state');
  /* after a change by the player, say next to the text that the answers are right now */
  const right = !wrong && back.length && probes.length && probes.every(p => key(Engine.send(root, p, disk, listener).end) === p.want);
  el.className = wrong ? 'bad' : right ? 'ok' : '';
  if (right) el.textContent = T('Everything goes where it should: {n} of {n}', {n: probes.length});
  else if (!wrong) el.textContent = T('The configuration has the right form. Change it: the map follows.');
  else if (wrong.json) el.innerHTML = `${T('Line {l}, position {c}', {l: wrong.line, c: wrong.column})}: ${esc(T(wrong.say))}<br><button type="button" data-show="${wrong.at}|${wrong.at + 1}">${T('in the text')}</button>`;
  else { const w = wrong[0], p = plain(w.detail); el.innerHTML = `${p ? esc(p) + '<br>' : ''}${T('FreeUnit says')}: ${code(w.detail)}<br>${/invalid location/.test(w.detail) ? `<button type="button" data-edit="${w.node.from}">${T('Choose another road')}</button> ` : ''}<button type="button" data-show="${w.node.from}|${w.node.to}">${T('in the text')}</button>`; }
  $('undo').disabled = !back.length; $('fix').hidden = !ex.fix || !$('json').value.includes(ex.fix[0]) || ex.id === 'files-and-application' && $('json').value.includes('applications/api');
}
function nginx() {
  const c = converted;
  $('nginx').innerHTML = c ? `<h2>${T('From nginx')}</h2><p>${T('The text was turned into a FreeUnit configuration by the converter of the project. Read the lists before you use it.')}</p>${[[T('Not converted'), c.notConverted.map(x => [x, x.directive, x.reason])], [T('Notes'), c.notes.map(x => [x, '', x.text])]].map(([t, l], i) => l.length ? `<details${i ? '' : ' open'}><summary>${t}: ${l.length}</summary><ul lang="en">${l.map(([x, d, r]) => `<li>${x.line ? T('line {l}', {l: x.line}) + ': ' : ''}${d ? code(d) + '<br>' : ''}${esc(r)}</li>`).join('')}</ul></details>` : '').join('')}`
    : ex.nginx ? `<h2>nginx</h2><pre>${esc(ex.nginx)}</pre>` : '';
}

/* ---- a change without the text: made for a finger ---- */
/* every place that a road can lead to */
const goals = () => {
  const L = [], add = (k, v, t) => L.push({k, v, t: t || v}), names = (...p) => [...get(root, ...p)?.m?.keys() || []].map(n => [n, encodeURIComponent(n)]), rt = get(root, 'routes');
  if (rt?.t === 'array') add('rule', 'routes'); else for (const [, e] of names('routes')) add('rule', 'routes/' + e);
  for (const [n, e] of names('applications')) { const t = names('applications', n, 'targets'); if (t.length) for (const [, x] of t) add('app', `applications/${e}/${x}`); else add('app', 'applications/' + e); }
  for (const [, e] of names('upstreams')) add('other', 'upstreams/' + e);
  return L;
};
const pick = (list, now) => `<div class="goals">${list.map(g => `<button type="button" data-goal="${esc(g.v)}" aria-pressed="${g.v === now}">${tile(g.k)}<span>${esc(g.t)}</span></button>`).join('')}</div>`;
let sheet = null;                 /* what the open sheet will write: {nodes} or {road} */
function edit(froms) {
  const flat = n => !n ? [] : [n, ...(n.a || [...n.m?.values() || []]).flatMap(flat)], every = flat(root), found = froms.map(f => every.find(n => n.from === f && (n.t === 'string' || n.t === 'number'))).filter(Boolean);
  if (!found.length) return;
  const roads = new Set(every.filter(n => n.m?.get('pass')).map(n => n.m.get('pass'))), only = found.length === 1 && roads.has(found[0]), files = every.some(n => found.some(f => list(n.m?.get('share')).includes(f)));
  sheet = {nodes: found};
  ask4(only ? T('Where should the road lead?') : T('What should stand here?'), (only ? pick(goals(), found[0].v) : '')
    + found.map((n, i) => `<label>${only ? T('or write it yourself') : ''}<input name="v${i}" value="${esc(n.v)}" aria-label="${T('Value')}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"></label>`).join('')
    + (found.some(n => String(n.v).includes('$uri')) ? `<p>${T('Keep $uri: FreeUnit puts the path from the request in its place.')}</p>` : '')
    + (files && ex.disk.length ? `<p>${T('Files on the disk')}: ${ex.disk.map(code).join(' ')}</p>` : ''));
}
function addRule(from) {
  const road = Engine.roads(root).map(r => r[1]).find(n => n.from === from); if (!road) return;
  sheet = {road};
  ask4(T('New rule on top'), `<label>${T('If the path of the request fits this:')}<input name="v0" value="/" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"></label><p>${T('A star stands for any text: /shop/*')}</p><p><b>${T('Where should the road lead?')}</b></p>${pick(goals().filter(g => g.k !== 'rule'), '')}`);
}
function ask4(title, inside) {
  const d = $('sheet'); d.innerHTML = `<form method="dialog"><h2>${title}</h2>${inside}<p class="row"><button class="go" value="save"${sheet.road ? ' disabled' : ''}>${T('Save')}</button><button value="no" formnovalidate>${T('Cancel')}</button></p></form>`;
  d.returnValue = ''; d.showModal();
}
function save() {
  let text = $('json').value; const d = $('sheet'), v = i => d.querySelector(`[name=v${i}]`).value.trim();
  if (sheet.nodes) {
    const put = sheet.nodes.map((n, i) => [n, n.t === 'number' && /^\d+$/.test(v(i)) ? v(i) : JSON.stringify(v(i))]).sort((a, b) => b[0].from - a[0].from);
    for (const [n, s] of put) text = text.slice(0, n.from) + s + text.slice(n.to);
  } else {
    const r = sheet.road, first = r.a[0], line = first ? text.lastIndexOf('\n', first.from) : -1, pad = first ? text.slice(line + 1, first.from) : '', goal = d.querySelector('.goals [aria-pressed=true]').dataset.goal;
    const rule = JSON.stringify({match: {uri: v(0)}, action: {pass: goal}}, null, 4).replace(/\n/g, '\n' + (/^\s*$/.test(pad) ? pad : ''));
    text = first ? text.slice(0, first.from) + rule + ',' + (/^\s*$/.test(pad) ? '\n' + pad : ' ') + text.slice(first.from) : text.slice(0, r.from) + '[' + rule + ']' + text.slice(r.to);
  }
  if (text !== $('json').value) { write(text); scrollTo($('answer'), 'center'); }
}

/* ---- a text from outside ---- */
async function take(text) {
  back.push({text: $('json').value, versus, converted}); converted = versus = null; whole = false; let file = null;
  const nginxText = text;
  if (/(^|[\s;}])(server|http)\s*\{/.test(text) && !/^\s*[{[]/.test(text.replace(/^\s*(#|\/\/).*$/gm, ''))) {
    const m = await import('./migrate/index.js'), r = m.convert({nginx: text, fpm: '', options: {denyStatus: 403}});
    if (r.errors.length) { $('json').value = text; read(); draw(); $('state').className = 'bad'; $('state').textContent = r.errors.map(e => e.message).join(' '); return; }
    text = JSON.stringify(r.config, null, 4);
    converted = {notConverted: r.notConverted, notes: r.notes}; file = nginxText;
  } else {
    text = text.replace(/^(\s*)#/gm, '$1//');            /* our DDEV file has lines that start with # */
    try { const c = get(Engine.parse(text), 'config'); if (c?.m?.has('listeners')) text = text.slice(c.from, c.to); } catch (e) { if (!e.json) throw e; }
  }
  $('json').value = text; probes = []; disk = {files: [], none: [], open: true}; listener = undefined;
  if (file !== null) try {
    C = await import('./compare.js'); const known = C.fronts(Engine.parse(text)), plan = C.plan(file);
    if (plan.server) { versus = {plan, known}; disk.files = [...known]; }
  } catch (e) { console.warn(e); }          /* the converted configuration is still useful without the comparison */
  read(); go(false);
}
/* Puts the cursor there and marks the lines. Nothing is selected: the first letter typed must not replace a block. */
function show(a, b) {
  const t = $('json'), v = t.value, row = i => v.slice(0, i).split('\n').length, line = row(a), rows = row(b) - line + 1;
  const at = v[a] === '"' && v[b - 1] === '"' ? b - 1 : a;          /* in a name in quotes: at its end, ready to be corrected */
  t.focus({preventScroll: true}); t.setSelectionRange(at, at);
  t.style.background = `linear-gradient(var(--mark),var(--mark)) 0 ${12 + (line - 1) * 21}px/100% ${rows * 21}px no-repeat local var(--field)`;
  t.scrollTop = Math.max(0, (line - 4) * 21); /* sideways only if the cursor would be out of sight: a letter of this font is 8.4px wide */
  t.scrollLeft = Math.max(0, (at - v.lastIndexOf('\n', at - 1) + 3) * 8.4 + 12 - t.clientWidth);
  /* in one column the line about the text goes to the top, so that it and the cursor stay above the keyboard of a phone */
  if (matchMedia('(max-width: 1000px)').matches) scrollTo($('state')); else scrollTo(t, 'center');
}

const SAMPLE = `server {
    listen 80;
    root /var/www/site;
    index index.php;

    location / {
        try_files $uri $uri/ /index.php?$args;
    }

    location ~ \\.php$ {
        try_files $uri =404;
        fastcgi_pass unix:/run/php/php-fpm.sock;
    }

    location ~ /\\. {
        deny all;
    }

    location /shop/ {
        proxy_pass http://127.0.0.1:3000;
    }

    location = /blog {
        return 301 /news/;
    }

    location /private/ {
        return 403;
    }
}
`;
const scrollTo = (el, block = 'start') => el.scrollIntoView({block, behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth'});
/* after a request sent by the player: the answer and the chain of steps come into view */
function reveal() {
  if (matchMedia('(pointer: coarse)').matches) document.activeElement?.blur();      /* puts the keyboard away */
  scrollTo($('ask').querySelector('details').open ? $('answer') : $('ask'));
}
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const d = b.dataset;
  if (d.ex) { open(d.ex); $('picker').querySelector('[aria-current]').focus({preventScroll: true}); }
  else if (d.move) { const [n, f, t] = d.move.split('|'), r = Engine.roads(root).find(x => x[0] === n)[1]; write(Engine.move($('json').value, r, +f, +t)); }
  else if (d.show) {
    let [from, to] = d.show.split('|').map(Number);
    /* a road that nothing leads to, while a name in the text leads nowhere: go to that name */
    const lost = 'cold' in d && Array.isArray(wrong) && wrong.find(w => /invalid location/.test(w.detail));
    if (lost) ({from, to} = lost.node);
    show(from, to);
  }
  else if (d.edit) edit(d.edit.split(' ').map(Number));
  else if (d.new) addRule(+d.new);
  else if (d.goal) {
    for (const x of $('sheet').querySelectorAll('[data-goal]')) x.setAttribute('aria-pressed', x === b);
    if (sheet.nodes) $('sheet').querySelector('[name=v0]').value = d.goal; else $('sheet').querySelector('.go').disabled = false;
  }
  else if (d.probe) { const p = probes[d.probe]; $('method').value = p.method; $('target').value = p.target; $('host').value = p.host || 'localhost'; $('source').value = p.source || '127.0.0.1'; $('tls').checked = !!p.tls; $('headers').value = (p.headers || []).map(h => h.join(': ')).join('\n'); go(true); reveal(); }
  else if (d.versus) { const p = versus.base.list[d.versus]; $('method').value = p.method; $('target').value = p.target; disk = {...p.disk, files: [...p.disk.files], none: [...p.disk.none], open: true}; go(true); reveal(); }
  else if ('whole' in d) { whole = true; checks(); }
  else if (b.id === 'sample') take(SAMPLE);
  else if (d.drop) { probes.splice(d.drop, 1); draw(); }
  else if (d.listener) { listener = d.listener; go(false); }
  else if (d.file) { (d.file === 'yes' ? disk.files : disk.none).push(got.end.file); go(true); }
  else if ('keep' in d) { probes.push({...ask, want: key(got.end), mine: true}); draw(); }
  else if ('tip' in d && tip) write(tip.text);
  else if (b.id === 'undo' && back.length) { const b = back.pop(); if (typeof b === 'string') $('json').value = b; else { $('json').value = b.text; versus = b.versus; converted = b.converted; } read(); go(false); }
  else if (b.id === 'fix') write($('json').value.replace(ex.fix[0], () => ex.fix[1]));
});
$('sheet').addEventListener('close', () => { if ($('sheet').returnValue === 'save') save(); sheet = null; });
$('ask').addEventListener('submit', e => { e.preventDefault(); go(true); reveal(); });
let wait, before = null;
$('json').addEventListener('beforeinput', () => { before ??= $('json').value; });
$('json').addEventListener('input', () => { $('json').style.background = ''; clearTimeout(wait); wait = setTimeout(() => { if (before !== null) { back.push({text: before, versus, converted}); before = null; } read(); go(false); }, 300); });
$('json').addEventListener('paste', e => { const t = e.clipboardData?.getData('text/plain') || '', a = $('json'); if (ex.id === 'own' && (a.value.trim() === '' || a.selectionEnd - a.selectionStart >= a.value.trim().length || a.value === ex.text)) { e.preventDefault(); take(t); } });
$('file').addEventListener('change', async e => { const f = e.target.files[0]; if (f) await take(await f.text()); e.target.value = ''; });
addEventListener('dragover', e => { if (ex?.id === 'own') e.preventDefault(); });
addEventListener('drop', async e => { const f = e.dataTransfer?.files[0]; if (ex?.id === 'own' && f) { e.preventDefault(); await take(await f.text()); } });
addEventListener('hashchange', () => { if (location.hash.slice(1) !== ex.id) open(location.hash.slice(1), false); });
let width = innerWidth; addEventListener('resize', () => { if (innerWidth !== width) { width = innerWidth; if (root) map(); } });
I18N.on(() => { if (ex) draw(); });

(async () => {
  all = await (await fetch('examples.json')).json();
  all.push({id: 'own', kind: 'work', name: 'Open my own', title: 'Your own configuration', task: 'The map draws it and follows any request. When a request ends at a file, the map asks whether the file exists, because it cannot see your disk. Keep the answers that matter, change the rules, and see at once what moved.', disk: [], ask: '/', probes: [],
    text: '{\n    "listeners": {\n        "*:8080": {\n            "pass": "routes"\n        }\n    },\n\n    "routes": [\n        {\n            "action": {\n                "share": "/www$uri"\n            }\n        }\n    ]\n}'});
  await I18N.start('Configuration map');
  const kept = window.claude?.hot, start = d => { open(d?.ex || location.hash.slice(1) || 'one-page', false); if (d?.text) { $('json').value = d.text; $('target').value = d.target; read(); go(false); } };
  kept?.snapshot?.(() => ({ex: ex.id, text: $('json').value, target: $('target').value}));
  if (kept?.ready) kept.ready(start); else start(kept?.data);
})();
}
