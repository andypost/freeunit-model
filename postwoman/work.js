'use strict';
/* The Postwoman: which box a letter (an open pull request) belongs to. The box is counted from the changed files, not taken from the title. */
const SHELVES = ['core', 'languages', 'tools', 'tests', 'docs'];
const LANGUAGES = /^(src\/(python|php|perl|ruby|java|nodejs|go|wasm|wasm-wasi-component)\/|src\/(nxt_php|nxt_unit)|src\/perl|go\/|auto\/modules\/)/;
/* the first rule that fits decides */
const RULES = [['docs', /(^docs\/|\.(md|txt|rst)$|^CHANGES$|docs\/changes\.xml$)/], ['tests', /^(test|src\/test|fuzzing)\//], ['languages', LANGUAGES], ['tools', /^(\.github|pkg|tools|auto|\.ci|\.devcontainer)\/|^(configure|Makefile|version|\.[^/]+)$/], ['core', /./]];
const sectionOf = name => RULES.find(([, r]) => r.test(name))[0];
const linesOf = files => { const n = {core: 0, languages: 0, tools: 0, tests: 0, docs: 0}; for (const f of files) n[sectionOf(f.name)] += Math.max(1, f.lines); return n; };
/* tests and docs come along with almost every change, so they give the box only when there is nothing else */
const boxOf = lines => { const own = ['core', 'languages', 'tools'].filter(k => lines[k]), all = own.length ? own : SHELVES; return all.reduce((a, b) => lines[b] > lines[a] ? b : a); };
const TITLE = [['docs', /^(docs?|changes|readme)\b/i], ['tests', /^tests?\b/i], ['languages', /^(python|php|perl|ruby|java|node(\.?js)?|go|wasm[\w-]*|wasi[\w-]*|asgi|wsgi)\b/i], ['tools', /^(ci|pkg|packages?|docker|tools?|build|unitctl|github|configure|auto|release)\b/i]];
const saysOf = title => { const t = TITLE.find(([, r]) => r.test(title)); return t && t[0]; };
const WORK = {
  id: 'postwoman', moves: true, file: 'data/work.json', format: 'fu-post/1', record: 'fu-post-check/1',
  hint: 'Look at the files: do they fit the box?',
  names: {core: 'The server itself', languages: 'Languages', tools: 'Building and checking', tests: 'Tests', docs: 'Texts'},
  words: {ok: 'In the right box: {n}', wait: 'The title says something else: {n}', old: 'No box: {n}', fake: 'In a wrong box: {n}'},
  say: {before: 'The bag is full, nothing is sorted yet.', way: 'The Postwoman is on the way.', go: 'Sort the letters',
    when: 'The newest open changes as they were on {date}. They are a copy, GitHub is not asked.',
    fake: 'This letter lies in the wrong box: its files belong to “{box}”. The Changeling was here.', caught: 'The Postwoman has found letters in a wrong box: {n}.', fine: 'All letters are sorted. Take the box that you know something about and read one of them.'},
  shapes(shape, C) {
    const letter = (paper, seal, more) => shape(m => { m.box(.72, .5, .12, paper, 0, .3, 0, {b: .03}); m.box(.46, .05, .04, seal, -.13, .42, .08, {rz: -.55}); m.box(.46, .05, .04, seal, .13, .42, .08, {rz: .55}); m.ball(.08, seal, 0, .27, .09); if (more) more(m); });
    return {box: {none: letter(C.stone, C.stone2), ok: letter(C.cream, C.gold), wait: letter(0x9fd8e6, 0x24505c, m => { m.box(.08, .26, .05, 0x24505c, .25, .22, .09); }), old: letter(0x5b4636, C.red),
      fake: letter(C.cream, C.red, m => { m.box(.1, .6, .06, C.red, 0, .32, .14, {rz: .8}); m.box(.1, .6, .06, C.red, 0, .32, .14, {rz: -.8}); })}};
  },
  scene(m, C, w) {                                   /* a post box and a sledge with a sack */
    const x = -w + 1.1; m.box(.18, 1.1, .18, C.wood3, x, .55, 3.7); m.box(.9, .8, .6, C.red, x, 1.4, 3.7, {b: .1}); m.box(.6, .08, .1, C.dark, x, 1.5, 4.02); m.box(1, .14, .7, C.snow, x, 1.86, 3.7, {b: .05});
    const s = w - 1.8; for (const z of [4, 4.9]) m.box(2, .1, .1, C.wood3, s, .1, z); m.box(1.7, .14, 1.1, C.wood2, s, .34, 4.45); m.ball(.6, C.leather, s, .8, 4.45, {sy: .9}, 1); m.box(.4, .28, .06, C.white, s - .1, 1.4, 4.5, {rz: .3});
  }
};
function judge(data) {
  const room = Object.fromEntries(SHELVES.map(s => [s, []]));
  for (const l of data.letters) {
    const box = boxOf(l.lines), says = saysOf(l.title), odd = says && says !== box, own = ['core', 'languages', 'tools'].some(k => l.lines[k]) ? ['core', 'languages', 'tools'] : SHELVES, all = own.reduce((n, k) => n + l.lines[k], 0);
    room[l.box].push({id: '#' + l.n, name: '#' + l.n, href: 'https://github.com/freeunitorg/freeunit/pull/' + l.n, title: l.title, tone: odd ? 'wait' : 'ok', fake: l.box !== box, fakeV: {box},
      lines: [{t: own === SHELVES ? 'Files: {files}. Of the changed lines, {p}% are in “{box}”.' : 'Files: {files}. Of the changed lines, {p}% are in “{box}”, tests and texts not counted.', v: {files: l.files, p: Math.round(l.lines[box] / all * 100)}, tv: {box: WORK.names[box]}, verdict: true}, {code: l.sample.join('\n')},
        ...(odd ? [{t: 'The title points to “{says}”, the files to “{box}”. The files decide.', tv: {says: WORK.names[says], box: WORK.names[box]}, verdict: true}] : [])]});
    const i = room[l.box].at(-1); if (i.fake) i.fakeV = {box: WORK.names[box]};
  }
  return room;
}
/* The Changeling puts one letter about the server among the texts */
function prank(data) { const d = structuredClone(data), l = d.letters.find(l => l.box === 'core' && !saysOf(l.title)); if (l) l.box = 'docs'; return d; }
/* Letters of guests, let through by people on the server. It is text of strangers: it is only ever set as text, and nothing in it becomes a link.
   They are asked for when the player opens the section, so that a town without this service makes no request in vain. */
WORK.mail = (box, T, el, day) => {
  const text = (v, n) => String(v ?? '').slice(0, n), list = el('div');
  const open = new Set([...box.querySelectorAll('details[open]')].map(d => d.dataset.id));   /* another language: the same letters stay open, nothing is asked again */
  const draw = l => list.replaceChildren(...(l.length ? [el('p', 'small', T('Guests wrote these letters, some of the guests are bots. The words are theirs.')), ...l.map(x => {
    const d = el('details', 'item'); d.dataset.id = x.id; d.open = open.has(String(x.id)); const s = el('summary', '', text(x.title, 200)), at = new Date(x.at); d.append(s, el('p', 'small', text(x.name, 60) + (isNaN(at) ? '' : ', ' + day(at))), Object.assign(el('p', '', text(x.report, 8000)), {style: 'white-space:pre-wrap'})); return d;
  })] : [el('p', 'small', T('No letters yet.'))]));
  const load = async () => { let l = []; try { const r = await fetch('/control/bot/letters.json'), j = r.ok && await r.json(); if (j && j.format === 'fu-residents/1' && Array.isArray(j.letters)) l = j.letters.filter(x => x && x.title).slice(0, 50); } catch (e) { /* no such service here */ } draw(box.letters = l); };
  box.replaceChildren(el('summary', '', T('Letters from guests')), list); box.ontoggle = () => { if (box.open && !box.letters) load(); }; if (box.letters) draw(box.letters);
};
/* The tray: letters where the files and the words do not agree. The round runs on the server of the town once an hour and leaves
   /post/work.json there. The choice of the player stays in this browser. Titles are text of strangers, set as text only. */
WORK.tray = (box, T, el, day) => {
  const list = el('div'), KEY = 'fu-tray';
  const open = new Set([...box.querySelectorAll('details[open]')].map(d => d.dataset.id));
  const kept = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };
  const name = b => T(WORK.names[b]);
  function letter(l) {
    const d = el('details', 'item'); d.dataset.id = String(l.n); d.open = open.has(d.dataset.id);
    const a = el('a', '', '#' + l.n); a.href = 'https://github.com/freeunitorg/freeunit/pull/' + l.n; a.target = '_blank'; a.rel = 'noopener';
    const s = el('summary'), head = el('span', '', '#' + l.n + ' '); head.append(Object.assign(el('span', '', String(l.title).slice(0, 200)), {lang: 'en'})); s.append(head);
    const link = el('p', 'small'), mine = el('p', 'small'), say = () => { const c = kept()[l.n]; mine.textContent = SHELVES.includes(c) ? T('Your choice: {box}. It is kept only in this browser.', {box: name(c)}) : T('Which box would you take?'); };
    const row = el('p'); row.append(...SHELVES.map(b => { const k = el('button', 'btn', name(b)); k.type = 'button'; k.style.cssText = 'margin:0 6px 6px 0;width:auto;flex:none'; k.onclick = () => { try { localStorage.setItem(KEY, JSON.stringify({...kept(), [l.n]: b})); } catch (e) { mine.textContent = T('The browser did not allow it'); return; } say(); }; return k; }));
    d.append(s, el('p', 'small', T('By the files: {files}. By the words: {words}.', {files: name(l.box), words: name(l.words)}) + (l.words === l.box ? ' ' + T('The model is not sure.') : '')), link, mine, row);
    link.append(a); say(); return d;
  }
  function draw(j) {
    if (!j) return list.replaceChildren(el('p', 'small', T('The tray did not load.')));
    const all = j.letters.filter(l => l && Number.isInteger(l.n) && SHELVES.includes(l.box)), tray = all.filter(l => l.state === 'tray' && SHELVES.includes(l.words));
    list.replaceChildren(el('p', 'small', T('Last round: {date}.', {date: day(j.at)})),
      el('p', 'small', T('By the clock: {n} letters read and sorted by their files.', {n: all.length})),
      el('p', 'small', j.round.key.off ? T('With a key: the model was not asked this time.') : T('With a key: a model read the words, {n} letters are in doubt.', {n: tray.length})),
      el('p', 'small', T('By an agent: nothing yet.')),
      ...(tray.length ? tray.map(letter) : [el('p', 'small', T('The tray is empty.'))]));
  }
  const load = async () => { let j = null; try { const r = await fetch('/post/work.json'), got = r.ok && await r.json(); if (got && got.format === 'fu-post/1' && got.round && got.round.key && Array.isArray(got.letters)) j = got; } catch (e) { /* no round on this server */ } box.tray = j; draw(j); };
  box.replaceChildren(el('summary', '', T('The tray of doubtful letters')), list); box.ontoggle = () => { if (box.open && !box.tray) load(); }; if (box.tray) draw(box.tray); else if (box.open) load();
};
if (typeof module !== 'undefined') module.exports = {WORK, SHELVES, judge, prank, sectionOf, linesOf, boxOf, saysOf};
