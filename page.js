'use strict';
(async function () {
  const $ = id => document.getElementById(id), T = I18N.t;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  await I18N.start();
  let city;
  try { const r = await fetch('data/city.json'); if (!r.ok) throw new Error(String(r.status)); city = await r.json(); if (city.format !== 'fu-city/1') throw new Error(city.format); }
  catch (e) { console.warn(e); $('error').textContent = T('The data did not load: {why}', {why: e.message}); return; }

  const still_ = await fetch('data/still.json').then(r => r.json()).catch(() => ({wide: {w: 1600, h: 1200, at: {}}, square: {w: 900, h: 900, at: {}}}));
  city = Houses.join(city, Flags.trying); Houses.stand(still_, city); if (Flags.trying('signs')) Signs.stand(still_, city, city.places, Houses.turn);   /* the houses of ../houses, with those on trial that this visitor asked for */
  const all = [...city.people, ...city.places], by = Object.fromEntries(all.map(p => [p.id, p]));
  const state = p => p.link || p.book || p.crew || p.bot || p.yard || p.pages.some(x => x.open) ? 'open' : p.pages.length ? 'shut' : 'none';
  const GROUPS = {open: 'Open to everyone', shut: 'Not open to visitors yet', none: 'No page yet'};
  const nameOf = p => typeof p.name === 'string' ? T(p.name) : p.name[I18N.code] || p.name.en;
  let chosen = null;

  /* ---- whom the visitor has seen: one record in the store of the game for each, made by the first click on "Open" ---- */
  const records = await Store.all().catch(() => []), mine = type => records.filter(r => r.by === 'city-map' && r.type === type);
  const seen = new Set(mine('visit').map(r => r.data.of)), visitable = all.filter(p => !p.fresh && (p.link || p.book || p.crew || p.bot || p.pages.some(x => x.url)));   /* a house on trial changes no count */
  /* houses entered by their own address, from a letter or a bookmark: written down by the house itself */
  let came = []; try { came = JSON.parse(localStorage.getItem('fu-came') || '[]'); } catch (e) { /* no storage */ }
  if (!Array.isArray(came)) came = [];
  for (const p of visitable) if (!seen.has(p.id) && p.pages.some(x => came.includes(String(x.url).split('/')[0]))) { seen.add(p.id); Store.add('visit', 'city-map', {of: p.id}).catch(x => console.warn(x)); }
  const tick = () => { const s = el('span', 'tick', '✓'); s.setAttribute('role', 'img'); s.setAttribute('aria-label', T('You have been here')); return s; };
  /* ---- the town answers: a lamp for every visit, a toy on the big tree for every find; nothing of it goes out again ---- */
  let toys = Play.finds(records), news = false, away = false;
  const lampsLit = () => visitable.filter(p => seen.has(p.id)).length;
  function lights() {
    const n = lampsLit(), all_ = n === visitable.length, box = $('lights'), was = $('toys');
    box.replaceChildren(...(news ? [el('p', 'up', away ? T('Welcome back! While you were away, something lit up:') : T('Something new has lit up:'))] : []), el('p', '', T('Lamps lit by your visits: {n} of {all}. Toys on the big tree for what you found: {toys}.', {n, all: visitable.length, toys: toys.size})), el('p', 'small', all_ ? T('All the lamps burn, and the star on the tower lights up the whole city. Thank you!') : T('When all the lamps burn, the star on the tower lights up the whole city.')), ...(toys.size ? [shelf(was && was.open)] : []));
    if (folk) { folk.light(seen, toys.size, all_); redraw(); }
    try { localStorage.setItem('fu-lights', JSON.stringify([n, toys.size, Date.now()])); } catch (e) { /* no storage */ }
  }
  /* what each toy was given for: in the list under the lamps and on a touch of the toy */
  const reason = key => { const [kind, of] = key.split(':'); return kind === 'riddle' ? T('For a riddle of the day') : kind === 'letter' ? T('For your first letter with a seal') : kind === 'prank' ? T('For the untruth found in the house: {name}', {name: by[of] ? nameOf(by[of]) : of}) : T('For the right answer about: {name}', {name: by[of] ? nameOf(by[of]) : of}); };
  const ball = k => { const i = el('i', 'ball'); i.style.background = '#' + Play.paint(k).toString(16).padStart(6, '0'); return i; };
  function shelf(open) {
    const d = el('details'), l = el('ul'); d.id = 'toys'; d.open = !!open; d.append(el('summary', '', T('Your toys on the big tree')), l);
    [...toys].forEach((key, k) => { const li = el('li'), b = el('button'); b.type = 'button'; b.append(ball(k), reason(key)); b.addEventListener('click', () => showToy(k)); li.append(b); l.append(li); }); return d;
  }
  function showToy(k) { lookAt('tree', 5000); const key = [...toys][k]; if (key) bubbleAt('toy:' + k, reason(key)); }
  /* a new find: the toy is hung up while the camera looks at the tree; the panel shows the same toy next to the answer */
  function found(key) { if (toys.has(key)) return; toys.add(key); lights(); post(); lookAt('tree'); }
  const prize = key => { const p = el('p', 'prize'); p.append(ball([...toys].indexOf(key)), T('A new toy hangs on the big tree. It stays there.')); return p; };
  /* a place without a house of its own says what lights its lamp */
  const lamp = (p, text) => seen.has(p.id) ? [] : [el('p', 'small lamp', text)];
  function mark(id) { seen.add(id); for (const l of document.querySelectorAll(`.who[data-id="${id}"] .lamp`)) l.remove(); const n = document.querySelector(`.who[data-id="${id}"] .name`); if (n) n.after(tick()); lights(); paint(); return Store.add('visit', 'city-map', {of: id}).catch(x => console.warn(x)); }
  function see(id, a, e) {
    if (seen.has(id)) return;
    const saved = mark(id);
    /* in the town built as one site the page opens in the same tab: it waits until the record is written */
    if (!a.target && !(e.ctrlKey || e.metaKey || e.shiftKey)) { e.preventDefault(); if (window.__city) __city.stop(); /* a slow picture must not hold the record up */ Promise.race([saved, new Promise(ok => setTimeout(ok, 2000))]).then(() => { location.href = a.href; }); }
  }
  const enter = (id, title, url, main) => { const a = el('a', 'btn' + (main ? ' main' : ''), T('Open: {page}', {page: T(title).replace(/^The /, '')})); a.href = url; a.target = '_blank'; a.rel = 'noopener'; a.addEventListener('click', e => see(id, a, e)); return a; };

  /* ---- the room of the router: a real configuration as its book, and letters the visitor sends through it ---- */
  const book = by.router && by.router.book; let post_ = null, sent = null;            /* post_: the letter in the room {rule, from: seconds of the clock or null, own}; sent: the visitor's last one */
  const code = r => JSON.stringify(r, null, 1).replace(/\n */g, ' ');
  function bookOf(p) {
    const box = el('div', 'book'), row = el('div', 'letters'), ol = el('ol'); box.append(el('p', 'ask', T('Send a letter and watch the book:')));
    for (const l of p.book.letters) { const b = el('button', 'btn'); b.type = 'button'; b.dataset.uri = l.uri; b.append(el('code', '', 'GET ' + l.uri)); b.addEventListener('click', () => send(l)); row.append(b); }
    p.book.rules.forEach((r, k) => { const li = el('li'); li.dataset.slot = r.slot; li.dataset.k = k; li.append(el('code', '', code(r.rule))); ol.append(li); });
    const out = el('p', 'said'); out.setAttribute('role', 'status'); box.append(...lamp(p, T('Send one letter, and the lamp of this place lights up.')), row, ol, out, el('p', 'small', T('$uri is the address of the letter: /logo.png becomes the file /www/logo.png.')), el('p', 'small', T('If no rule fitted, the router would answer 404, but here the last rule takes everything. Every thread of the router works with the same rules: that is why the two behind have the same book.')), el('p', 'small', T('The idea is John Searle’s thought experiment “The Chinese room”.')));
    return box;
  }
  function send(l) { sent = l; const own = world && !flat() && !still.matches; post_ = {rule: l.rule, from: own ? clock : null, own: true}; if (!seen.has('router')) mark('router'); reading(own ? null : {row: l.rule, found: true}); redraw(); const b = document.querySelector('.book .said'); if (b) b.scrollIntoView({block: 'nearest'}); }
  /* the same step in the panel as on the picture: the rule under the ruler, then the answer */
  function reading(at) {
    const box = document.querySelector('.book'); if (!box || !sent) return; const key = sent.uri + (at ? at.row + (at.found ? '!' : at.looks ? '?' : '') : ''); if (box.dataset.at === key) return; box.dataset.at = key;
    for (const b of box.querySelectorAll('.letters button')) b.setAttribute('aria-pressed', b.dataset.uri === sent.uri);
    for (const li of box.querySelectorAll('li')) { const k = +li.dataset.k; li.classList.toggle('no', !!at && !!(at.looks || at.found) && k < at.row); li.classList.toggle('now', !!at && !!at.looks && k === at.row); li.classList.toggle('yes', !!at && !!at.found && k === at.row); }
    box.querySelector('.said').textContent = at && at.found ? T(sent.said || book.rules[sent.rule].said) : '';
  }
  /* between the letters of the visitor others come by themselves */
  const OTHERS = [3, 2, 3, 1, 3, 0]; let next_ = 0, pause = 0;
  function room() {
    const r = world.kit.room; if (!r || !book) return;
    if (still.matches) { const k = sent ? sent.rule : 3; r.play(r.at(k) + (sent ? .85 : 0), k); return; }
    if (!post_ && clock > pause) post_ = {rule: OTHERS[next_++ % OTHERS.length], from: clock};
    if (!post_) return; const at = r.play(clock - post_.from, post_.rule);
    if (post_.own && at) reading(at); if (!at) { post_ = null; pause = clock + 2; }
  }

  /* ---- the board of the bots: the titles of their jobs, read from the desk while the card is open, at most once a minute ---- */
  const crew = by.bots ? by.bots.crew : [], jobs = {}; let askedAt = 0, bot = null;
  function boardOf(p, one) {
    const box = el('div', 'crew'); box.append(el('p', 'fault small'), ...lamp(p, one ? T('Open the table of this bot or answer its question, and the lamp of this place lights up.') : T('Open one of the bots, and the lamp of this place lights up.')));
    for (const c of p.crew) {
      const d = el('details'), s = el('summary'); d.dataset.bot = c.id; d.style.setProperty('--c', c.color); s.append(el('b', '', c.name), T(c.does), el('span', 'now')); d.append(s, el('div', 'work'));
      s.addEventListener('click', e => { e.preventDefault(); bot = bot === c.id ? null : c.id; if (!seen.has(p.id)) mark(p.id); board(); redraw(); }); box.append(d);
    }
    box.append(el('p', 'small', T('The board shows what lies on the table of each bot. Whether it works at this moment cannot be seen from here.')));
    if (I18N.code !== 'ru') box.append(el('p', 'small', T('The titles of the jobs are in Russian.')));
    box.append(el('p', 'small', T('The head of a figure is the model, its suit the program it works in, as the bot or its program tells it.')));
    box.append(el('p', 'small', T('The names of the bots belong to their owners, who have no tie to FreeUnit. The signs are our jokes on the names, not their logos.'))); return box;
  }
  /* an agent that lives in the town: who thinks for it, and its table, the same as on the board */
  function agentOf(p) { const c = crew.find(c => c.id === p.bot), row = el('p', 'model'), i = el('img'); i.src = 'data:image/svg+xml,' + encodeURIComponent(Models.sign(c.sign)); i.alt = ''; row.append(i, T('An agent: a real bot, not a character of the game. The model that thinks for it: {m}.', {m: c.sign.name})); return [taskOf(p), row, boardOf({id: p.id, crew: [c]}, true)]; }
  /* the one question of a house: three answers, the right one gets a stamp and says why */
  function taskOf({id, task}) {
    const f = el('fieldset', 'task'), said = el('p', 'said'); said.setAttribute('role', 'status'); f.append(el('legend', '', T(task.ask)));
    task.options.forEach((o, k) => { const b = btn(T(o), false, () => { const ok = k === task.right; b.classList.add(ok ? 'yes' : 'no'); if (ok) { f.classList.add('done'); if (!seen.has(id)) mark(id); } said.replaceChildren(...(ok ? [el('b', 'stamp', T('Checked')), ' ' + T(task.why)] : [T('Not this one. Read the question once more.')])); }); b.dataset.k = k; f.append(b); });
    f.append(said); return f;
  }
  /* titles come from outside the town: always as text, and marked as Russian for a reader aloud */
  const title = j => { const s = el('span', '', String(j.title)); s.lang = 'ru'; return s; };
  /* the marks over a bot, one for every job in hand and four at most; a cup for a bot with nothing to do, and an own mark where the desk is silent, also when older data is there */
  const MOST = 4, cells = id => { const w = word(id), l = w && w !== 'none' ? jobs[id].hand.slice(0, MOST).map(x => x.state) : []; return l.length || !w ? l : [w]; };
  for (const [k, [color, line]] of Object.entries(MARKS)) { const r = document.documentElement.style; r.setProperty('--' + k, color); r.setProperty(`--${k}-mark`, `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path d='${line}' fill='none' stroke='#000' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'/></svg>`)}")`); }
  /* what lies on the table of a bot, as a list: for its card and for the hint over the board */
  function table(c) {
    const w = word(c.id), hand = jobs[c.id] ? jobs[c.id].hand : [], ul = el('ul', 'hand'), row = (state, text, ...more) => { const li = el('li', state); li.append(el('b', '', text), ...more); ul.append(li); };
    if (w === 'free') row('free', T(WORDS.free)); for (const x of hand.slice(0, MOST)) row(x.state, called(x), title(x), ...(Date.parse(x.since) ? [el('small', '', new Date(x.since).toLocaleString(I18N.code, {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZoneName: 'short'}))] : []));
    if (hand.length > MOST) ul.append(el('li', 'small', T('And {n} more', {n: hand.length - MOST}))); return [...(w === 'none' ? [el('i', 'none', T(WORDS.none)), hand.length ? '. ' + T('Last seen:') : ''] : []), ...(ul.firstChild ? [ul] : [])];
  }
  const made = c => c.harness ? [el('p', 'small', T('Model: {m}. Harness: {h}.', {m: c.model, h: c.harness}))] : [];   /* who thinks and where: the head and the suit of the figure */
  function board() { for (const box of document.querySelectorAll('.crew')) tables(box, crew.filter(c => box.querySelector(`[data-bot="${c.id}"]`))); }
  function tables(box, crew) {
    const sum = box.querySelector('.sum') || box.insertBefore(el('p', 'sum'), box.firstChild), all_ = crew.flatMap(c => [...(jobs[c.id] ? jobs[c.id].hand.map(x => x.state) : []), ...(word(c.id) === 'free' ? ['free'] : [])]);
    sum.replaceChildren(...[...Object.keys(HAND), 'free'].filter(k => all_.includes(k)).map(k => { const s = el('span', k, T(HAND[k] || WORDS.free) + ' '); s.append(el('b', '', String(all_.filter(x => x === k).length))); return s; })); sum.hidden = !sum.firstChild || crew.length < 2;
    box.querySelector('.fault').textContent = askedAt && crew.some(c => word(c.id) === 'none') ? T('A part of the board cannot be read right now. It tries again in a minute.') : '';
    for (const c of crew) {
      const d = box.querySelector(`[data-bot="${c.id}"]`), j = jobs[c.id], work = d.querySelector('.work'), now = d.querySelector('.now'), part = (name, list) => list.length ? [el('b', '', name), list.reduce((ul, li) => (ul.append(li), ul), el('ul'))] : []; d.open = bot === c.id;
      now.replaceChildren(...table(c)); work.replaceChildren(...made(c));
      if (folk) folk.hand(c.id, cells(c.id));
      if (c.says) work.append(el('p', '', T('“{x}”', {x: T(c.says)})), ...(I18N.code === 'ru' ? [] : [el('p', 'small', T('Its own words, translated from Russian'))]));
      if (j) work.append(...part(T('Next'), j.next.map(x => { const li = el('li'); li.append(title(x)); return li; })), ...part(T('Done lately'), j.done.map(x => { const li = el('li', x.state === 'accepted' ? 'good' : 'again'); li.append(title(x), el('small', '', x.state === 'accepted' ? T('accepted') : T('sent back, the bot does it once more'))); return li; })));
    }
  }
  /* what lies on the table of a bot, in words. Whether it works at this moment nobody can see from here, and the board does not pretend to know. */
  const STAND = {taken: 'Busy', asked: 'Answer due', job: 'Has a job', sent: 'In review', free: 'Free', none: 'No data'};   /* on the board, in two words */
  const HAND = {asked: 'We wait for its answer', taken: 'Taken', job: 'Job', sent: 'Waits for our check'};
  const WORDS = {again: 'Once more', free: 'Free', none: 'No data'}, called = x => T(x.again ? WORDS.again : HAND[x.state]);
  const word = id => jobs[id] === undefined ? '' : !jobs[id] || jobs[id].old ? 'none' : Object.keys(STAND).find(k => jobs[id].hand.some(x => x.state === k)) || 'free';
  const atTable = () => chosen && (chosen === 'bots' || by[chosen].bot);
  async function ask() {
    board(); if (!atTable() || document.hidden || Date.now() - askedAt < 6e4) return; askedAt = Date.now();
    await Promise.all(crew.map(fetched)); board(); redraw();
  }
  async function fetched(c) { const list = x => Array.isArray(x) ? x.filter(j => j && j.title) : []; try { const r = await fetch(by.bots.jobs + c.id + '?format=json', {credentials: 'omit'}); if (!r.ok) throw new Error(c.id + ' ' + r.status); const j = await r.json(); if (j.name !== c.id) throw new Error(c.id + ': not its page'); const done = list(j.done).slice(0, 5), hand = list(j.hand).filter(x => HAND[x.state]), order = Object.keys(HAND);
      if (j.job && j.title && !hand.some(x => x.job === j.job)) hand.push({job: j.job, title: j.title, state: 'job', again: done.some(x => x.state !== 'accepted' && x.title === j.title)}); jobs[c.id] = {hand: hand.sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state)), next: list(j.next).slice(0, 3), done}; } catch (e) { console.warn(e); jobs[c.id] = jobs[c.id] ? {...jobs[c.id], old: true} : null; } }
  /* the lamps of the agents' houses: read once when the map opens, later with the board */
  Promise.all(crew.filter(c => all.some(p => p.bot === c.id)).map(fetched)).then(l => { if (l.length) { board(); redraw(); } });
  if (crew.length) { setInterval(ask, 61e3); document.addEventListener('visibilitychange', ask); }

  /* ---- the panel: everything the map shows, also as text ---- */
  function card(p) {
    const d = el('details', 'who ' + state(p)), s = el('summary'); d.dataset.id = p.id; d.open = p.id === chosen;
    s.append(el('span', 'mark'), el('span', 'name', nameOf(p)), ...(seen.has(p.id) ? [tick()] : []), el('small', '', T(p.home))); d.append(s);
    const box = el('div', 'more'); box.append(el('p', 'speech'), el('p', '', T(p.does)));
    for (const x of p.pages) {
      box.append(x.url ? enter(p.id, x.title, x.url, x.open) : el('p', 'btn off', T(x.title)));
      const said = [x.open ? '' : T('This page is still being made. The door opens by itself when it is ready, you need no key.'), x.langs.includes(I18N.code) ? '' : T('Languages: {list}', {list: x.langs.join(', ')})].filter(Boolean).join(' ');
      if (said) box.append(el('p', 'small', said));
    }
    if (p.link) {                                        /* a page on the web outside the town */
      const own = p.link.in || {}, langs = ['en', ...Object.keys(own)]; box.append(enter(p.id, p.link.title, own[I18N.code] || p.link.url, true));
      if (!langs.includes(I18N.code)) box.append(el('p', 'small', T('Languages: {list}', {list: langs.join(', ')})));
    } else if (p.crew) box.append(boardOf(p));
    else if (p.bot) box.append(...agentOf(p));
    else if (p.yard && yard) box.append(yard.card());
    else if (p.book) box.append(bookOf(p));
    else if (!p.pages.length) box.append(el('p', 'small', T('There is nowhere to go in yet.')));
    d.append(box);
    s.addEventListener('click', e => { e.preventDefault(); if (p.id === chosen) choose(null); else touch(p.id); });
    return d;
  }
  function list() {
    Houses.banner($('trial'), city.places, T, Flags);
    const near = document.activeElement && document.activeElement.closest('.who'), focus = near && near.dataset.id;
    $('list').replaceChildren(...Object.keys(GROUPS).flatMap(k => { const in_ = all.filter(p => state(p) === k); if (!in_.length) return []; const h = el('h2', k); h.append(el('span', 'mark'), T(GROUPS[k]), el('small', '', String(in_.length))); return [h, ...in_.map(card)]; }));
    lights(); if (focus) { const s = document.querySelector(`.who[data-id="${focus}"] summary`); if (s) s.focus({preventScroll: true}); }
  }
  /* ---- the first walk: one stop after another, each with one question; what is done lies in the store of the game ---- */
  const stops = city.walk.stops, done = new Map(); let at = -1, said = null;       /* at: -1 before the walk, stops.length after it */
  /* the walk can start anew: records from before that moment keep their toys, but do not count as done */
  let again = ''; try { again = localStorage.getItem('fu-again') || ''; } catch (e) { /* no storage */ }
  for (const r of mine('stop')) if (r.at > again && stops.some(s => s.of === r.data.stop)) done.set(r.data.stop, r.data.answered);
  const nextStop = from => { for (let i = 0; i < stops.length; i++) { const k = (from + i) % stops.length; if (!done.has(stops[k].of)) return k; } return stops.length; };
  if (done.size) at = nextStop(0);
  /* back from a page of the walk before the question is answered: the same stop, not the beginning */
  try { const k = stops.findIndex(s => s.of === localStorage.getItem('fu-walk')); if (k >= 0 && !done.has(stops[k].of)) at = k; } catch (e) { /* no storage: the walk starts anew */ }
  const btn = (text, main, go) => { const b = el('button', 'btn' + (main ? ' main' : ''), text); b.type = 'button'; b.addEventListener('click', go); return b; };
  function goTo(k, focus) { at = k; said = null; try { localStorage.setItem('fu-walk', stops[k] ? stops[k].of : ''); } catch (e) { /* no storage */ } choose(k >= 0 && k < stops.length ? stops[k].of : null); walk(); if (focus) { $('walk').querySelector('h2').focus({preventScroll: true}); document.querySelector('aside').scrollTo({top: 0, behavior: still.matches ? 'auto' : 'smooth'}); } }
  /* the welcome: the Courier meets a newcomer with one question; until it is answered, the riddle, the walk and the post keep quiet. The button "Guide" asks it again */
  let greet = at < 0 && !toys.size; try { greet = greet && !localStorage.getItem('fu-met'); } catch (e) { /* no storage */ }
  function answer(go) { greet = false; try { localStorage.setItem('fu-met', '1'); } catch (e) { /* no storage */ } hush(); welcome(); go(); }
  function welcome() {
    const box = $('welcome'), h = el('h2', '', T('Welcome!')); h.tabIndex = -1; box.hidden = !greet; $('app').classList.toggle('greet', greet); if (folk) folk.host(greet); if (!greet) return;
    const room = by['reading-room'].pages[0], help = enter('reading-room', room.title, room.url); help.textContent = T('I want to help the project'); help.addEventListener('click', () => answer(() => {}));
    box.replaceChildren(h, el('p', '', T('This is the city of FreeUnit, a program that answers requests to websites. Every resident does a part of this work, and you can visit each of them.')), el('p', 'ask', T('Where shall we begin?')),
      at < 0 ? btn(T('Show me the city'), true, () => answer(() => goTo(0, true))) : at < stops.length ? btn(T('Go on: stop {k} of {n}', {k: at + 1, n: stops.length}), true, () => answer(() => goTo(at, true))) : btn(T('Walk again'), true, () => answer(anew)),
      el('p', 'small', T('Stops: {n}. No programming. At the last one you make a seal of your own: it shows that a letter is really from you.', {n: stops.length})),
      help, el('p', 'small', T('The Reading room opens at once: new changes wait there for somebody who reads them. A browser is enough, and the walk can wait.')),
      btn(T('I will look around myself'), false, () => answer(() => { choose(null); document.querySelector('.box:not([hidden]) h2').focus(); })));
    bubbleAt('courier', T('Hello! I am the Courier. Shall I show you the city?')); clearTimeout(quiet); if (folk) folk.poke('courier');
  }
  $('guide').addEventListener('click', () => { greet = true; choose(null); welcome(); $('welcome').querySelector('h2').focus(); });
  function anew() { done.clear(); try { localStorage.setItem('fu-again', new Date().toISOString()); } catch (e) { /* no storage */ } goTo(0, true); }
  function pass(answered) { const s = stops[at]; if (!done.has(s.of)) { done.set(s.of, answered); Store.add('stop', 'city-map', {stop: s.of, answered}).catch(e => console.warn(e)); } if (answered) found('stop:' + s.of); }
  function walk() {
    /* on the way the task comes first, before and after the walk the riddle */
    if (at >= 0 && at < stops.length || solvedBefore) $('walk').after($('riddle')); else $('walk').before($('riddle'));
    $('app').classList.toggle('stop', at >= 0 && at < stops.length); const box = $('walk'), h = el('h2'); h.tabIndex = -1; if (folk) folk.path(stops.map(s => s.of), at);
    const dots = el('ol', 'dots'); stops.forEach((s, k) => { const li = el('li'), b = el('button', done.has(s.of) ? 'was' : '', done.has(s.of) ? '✓' : String(k + 1)); b.type = 'button'; b.setAttribute('aria-label', T('Stop {k} of {n}: {name}', {k: k + 1, n: stops.length, name: nameOf(by[s.of])})); if (k === at) b.setAttribute('aria-current', 'step'); b.addEventListener('click', () => goTo(k, true)); li.append(b); dots.append(li); });
    box.hidden = !stops.length;
    if (at < 0) { h.textContent = T('First walk'); box.replaceChildren(h, el('p', '', T('New in the city? Walk through it stop by stop: you will see how a server answers a request. You need no programming.')), dots, btn(T('Start the walk'), riddleDone, () => goTo(0, true))); return paint(); }
    if (at >= stops.length) {
      h.textContent = T('The walk is over');
      box.replaceChildren(h, dots, ...keepsake(), el('p', '', T('You have seen how a request travels and what breaks on its way. Now do the same with a server of your own: start it, give it your page, break the settings and repair them.')));
      const a = el('a', 'btn', T(city.walk.end.title)); a.href = (city.walk.end.in || {})[I18N.code] || city.walk.end.url; a.target = '_blank'; a.rel = 'noopener';
      box.append(a, el('p', 'small', T('For this you need Docker or an account on GitHub.')), el('p', 'small', T('Or stay in the city and visit:')));
      const row = el('div', 'row'); for (const id of city.walk.then) row.append(btn(nameOf(by[id]), false, () => choose(id, true))); if (city.walk.then.includes('reading-room')) box.append(el('p', '', T('Have you only a browser today? Then the Reading room is for you: changes to the server wait there for a person who reads them.'))); box.append(row, btn(T('Walk again'), false, anew));
      return paint();
    }
    const s = stops[at], x = by[s.of].pages[s.page], good = said === s.right; h.textContent = T('Stop {k} of {n}: {name}', {k: at + 1, n: stops.length, name: nameOf(by[s.of])});
    box.replaceChildren(h, dots, el('p', '', T(s.task)), enter(s.of, x.title, x.url, !good), el('p', 'small', seen.has(s.of) && !done.has(s.of) ? T('You have already been to this page. Answer the question, and the stop is done.') : T('When you have seen it, come back here by the link “Map of the city”.')));
    if (good) {
      const p = el('p', 'said'); p.append(el('b', '', T('Right.') + ' '), T(s.why)); const n = nextStop(at + 1); box.append(el('p', 'ask', T(s.ask)), p, ...(toys.has('stop:' + s.of) ? [prize('stop:' + s.of)] : []), btn(T(n < stops.length ? 'Next stop: {name}' : 'Finish the walk', {name: n < stops.length ? nameOf(by[stops[n].of]) : ''}), true, () => goTo(n, true)));
    } else {
      const f = el('fieldset'); f.append(el('legend', 'ask', T(s.ask)));
      /* the order of the answers differs from stop to stop, but is always the same for one stop */
      s.options.map((o, i) => [o, i]).sort((a, b) => (a[1] + at * 2 + 2) % 3 - (b[1] + at * 2 + 2) % 3).forEach(([o, i]) => { const b = btn(T(o), false, () => { said = i; if (i === s.right) pass(true); else if (++missed === 2) hint('stop'); walk(); const t = $('walk').querySelector(i === s.right ? '.btn.main' : `[data-o="${i}"]`); if (t) t.focus(); }); b.dataset.o = i; if (said === i) b.classList.add('no'); f.append(b); });
      box.append(f); if (said !== null) { const p = el('p', 'said', T('Not this one. Look at the page once more, or try another answer.')); p.setAttribute('role', 'status'); box.append(p); }
      box.append(btn(T('Go on without an answer'), false, () => { pass(false); goTo(nextStop(at + 1), true); })); box.lastChild.classList.add('plain');
    }
    paint();
  }

  /* the walk ends with what the player made: the letter with their own seal */
  function keepsake() {
    if (!toys.has('letter')) return []; const p = by.spell.pages[0]; if (!p.url) return [];
    return [el('p', '', T('Your letter with your own seal stays with you. You can open it and save it as a picture.')), link(T('Open my letter'), p.url + '#letter')];
  }
  const link = (text, url) => { const a = el('a', 'btn main', text); a.href = url; a.target = '_blank'; a.rel = 'noopener'; return a; };

  /* ---- the riddle of the day: three speak, one tells an untruth, the evidence is the same for everybody ---- */
  const today = Play.riddle(city.riddles, Play.dayOf()), cleared = new Set(), solvedBefore = toys.has('riddle:' + today.day); let riddleDone = toys.has('riddle:' + today.day), open = null, missed = 0;
  function riddle() {
    const box = $('riddle'), h = el('h2', '', T('The riddle of the day')); h.tabIndex = -1; box.hidden = false; box.classList.toggle('done', riddleDone);
    if (riddleDone) {
      const liar = today.three.find(r => r.of === today.liar), p = el('p', 'said'), next = [today.liar, 'doubter', ...city.hunt].find(id => city.hunt.includes(id) && !toys.has('prank:' + id) && by[id].pages[0].url);
      p.append(el('b', '', T('You found it! {name} told an untruth.', {name: nameOf(by[today.liar])}) + ' '), T(liar.why)); p.setAttribute('role', 'status');
      box.replaceChildren(h, p, ...(toys.has('riddle:' + today.day) ? [prize('riddle:' + today.day)] : []), ...(next ? [el('p', '', T('The Changeling has hidden one more untruth, a harder one:')), hunt(next)] : []), el('p', 'small', T("Today's riddle is solved. A new one comes tomorrow.")));
      return;
    }
    box.replaceChildren(h, el('p', '', T('One resident tells an untruth today. Find out who.')), ...today.three.map(r => {
      const d = el('details', 'says' + (cleared.has(r.of) ? ' was' : '')), s = el('summary'), more = el('div'); d.dataset.of = r.of; d.open = open === r.of;
      s.append(el('b', '', nameOf(by[r.of])), T(r.says), el('u', '', T('Show the evidence'))); more.append(el('pre', '', r.proof)); if (/HTTP\/1.1 \d/.test(r.proof)) more.append(el('p', 'small', T(city.legend)));
      if (cleared.has(r.of)) { const p = el('p', 'said'); p.setAttribute('role', 'status'); p.append(el('b', '', T('No, this is true.') + ' '), T(r.why)); more.append(p); }
      else more.append(btn(T('This is not true'), true, () => accuse(r.of)));
      s.addEventListener('click', e => { e.preventDefault(); open = open === r.of ? null : r.of; choose(open); if (open && folk) folk.poke(r.of); riddle(); const x = box.querySelector(`[data-of="${r.of}"]`); x.querySelector('summary').focus({preventScroll: true}); if (open) x.scrollIntoView({block: 'nearest', behavior: still.matches ? 'auto' : 'smooth'}); });
      d.append(s, more); return d;
    }));
  }
  const hunt = id => { const a = enter(id, by[id].pages[0].title, by[id].pages[0].url + '#hunt', true); a.textContent = T('Look for it in the house: {name}', {name: nameOf(by[id])}); return a; };
  function accuse(id) {
    if (id !== today.liar) { cleared.add(id); riddle(); const p = $('riddle').querySelector(`[data-of="${id}"] summary`); if (p) p.focus({preventScroll: true}); return hint('riddle'); }
    riddleDone = true; open = null; if (letter && letter.hint) letter = null; waiting.length = 0; post(); Store.add('riddle', 'city-map', {day: today.day, of: id, wrong: cleared.size}).catch(e => console.warn(e));
    choose(null); if (folk) folk.poke(id); found('riddle:' + today.day); riddle(); walk(); $('riddle').scrollIntoView({block: 'nearest', behavior: 'auto'}); $('riddle').querySelector('h2').focus({preventScroll: true});
  }

  /* ---- a touch: the resident jumps and says a sentence; three touches on one place, and the Postwoman writes ---- */
  const turn = {}, bubble = el('div', 'bubble'); let speaks = null, quiet = 0, knocks = [null, 0];
  function speak(id) {
    const l = city.phrases[id]; if (!l) return; const k = turn[id] = ((turn[id] ?? -1) + 1) % l.length, text = T(l[k]);
    for (const x of document.querySelectorAll('.speech')) x.textContent = ''; const s = document.querySelector(`.who[data-id="${id}"] .speech`); if (s) s.textContent = T('“{x}”', {x: text});
    bubbleAt(id, text); $('now').textContent = nameOf(by[id]) + ': ' + text; if (folk) folk.poke(id);
  }
  function bubbleAt(what, text) { speaks = what; bubble.textContent = text; $('labels').append(bubble); clearTimeout(quiet); quiet = setTimeout(hush, 5000); $('now').textContent = text; redraw(); }
  function hush() { speaks = null; bubble.remove(); redraw(); }
  function touch(id) {
    choose(id); speak(id); show(id); knocks = [id, knocks[0] === id ? knocks[1] + 1 : 1];
    if (state(by[id]) !== 'open') hint('shut'); else if (knocks[1] === 3) hint(id === 'changeling' ? 'changeling' : 'touch');
    if (id === 'postwoman' && mail_().length) read();
  }

  /* ---- the post: letters of the residents to this player, then public news, each with its source, and a letter to a player who is stuck; the steps of the player stay in this page ---- */
  const got = new Set(mine('read').map(r => r.data.letter)), hinted = new Set(), waiting = []; let letter = null;
  const own_ = () => Play.letters(toys, lampsLit()).map(k => ({id: 'own-' + k, ...city.letters.own[k]})).filter(l => !got.has(l.id)), mail_ = () => [...own_(), ...city.letters.news.filter(l => !got.has(l.id))];
  function hint(kind) { if (hinted.has(kind)) return; hinted.add(kind); waiting.push({hint: kind, text: city.letters.hints[kind]}); post(); }
  function post() {
    const n = mail_().length + waiting.length, b = $('post'), dear = waiting.length > 0 || own_().some(l => l.id !== 'own-welcome'); b.hidden = !!letter || !n; b.classList.toggle('new', dear); b.replaceChildren(el('i', 'sent'), dear ? T('The Postwoman has a letter for you') : T('Letters: {n}', {n})); if (waiting.length) $('now').textContent = T('The Postwoman has a letter for you');
    const box = $('letter'); box.hidden = !letter; if (!letter) return;
    const h = el('h2', '', letter.from ? T('Letter from: {name}', {name: nameOf(by[letter.from])}) : T('A letter to you')), row = el('div', 'row'); h.tabIndex = -1; box.replaceChildren(h, el('p', '', T(letter.text)));
    if (letter.url) { const a = el('a', '', T('Where this is written')); a.href = letter.url; a.target = '_blank'; a.rel = 'noopener'; box.append(el('p', 'small', T('As of {date}', {date: new Date(city.letters.at).toLocaleDateString(I18N.code, {dateStyle: 'long'})})), a); }
    if (letter.hint === 'changeling' && by.doubter.pages[0].url) box.append(hunt('doubter'));
    if (n) row.append(btn(T('Next letter'), false, read)); row.append(btn(T('Close'), false, () => { letter = null; post(); $('post').focus(); })); box.append(row);
  }
  function read() { letter = waiting.shift() || mail_()[0] || null; if (letter && letter.id) { got.add(letter.id); Store.add('read', 'city-map', {letter: letter.id}).catch(e => console.warn(e)); } post(); if (letter) $('letter').querySelector('h2').focus({preventScroll: true}); }
  $('post').addEventListener('click', read);

  /* the camera goes to the tree for a moment and comes back */
  let look = null, back = 0;
  function lookAt(what, ms = 3600) { if (!world) return; look = what; dirty = true; clearTimeout(back); back = setTimeout(() => { look = null; dirty = true; }, ms); }

  function choose(id, scroll) { if (yard) yard.opened(id === 'yard', !!id);
    chosen = id; for (const d of document.querySelectorAll('.who')) d.open = d.dataset.id === id;
    if (folk) folk.choose(id); user.zoom = 1; user.yaw = user.pitch = user.px = user.py = 0; way(); paint(); $('now').textContent = id ? nameOf(by[id]) + '. ' + T(GROUPS[state(by[id])]) + '.' : '';
    if (atTable()) ask(); if (id && scroll) show(id);
  }
  function way() { $('whole').hidden = !(chosen && (world || chosen === 'bots')) && user.zoom === 1 && !user.yaw && !user.pitch && !user.px && !user.py; }
  /* after everything in the card is there, or its button stays below the edge */
  function show(id) { document.querySelector(`.who[data-id="${id}"]`).scrollIntoView({block: 'nearest', behavior: still.matches ? 'auto' : 'smooth'}); }

  /* ---- the town; without WebGL the panel still works ---- */
  const user = {yaw: 0, pitch: 0, zoom: 1, px: 0, py: 0}, labels = {}; let dirty = true, world = null, folk = null, S = null;
  /* the flat map: a still picture of the town and where everybody stands in it, made by tools/stills.js; also until the first 3D frame */
  const flat = () => !$('stage').classList.contains('live'), narrow = matchMedia('(max-width:760px)');
  function redraw() { dirty = true; if (flat()) queueMicrotask(names); }
  try { world = createWorld($('view')); folk = buildFolk(world, city); S = stateAt(STORIES[0], 0, 0); world.setTheme(true); world.setHoliday(true); }
  catch (e) { console.warn(e); world = folk = null; }
  const yard = by.yard ? YardPlug({T, el, code: () => I18N.code, folk, world, bubble: bubbleAt, redraw, calm: still, over: Flags.trying('board') && {stage: $('stage'), open: () => choose('yard', true)}}) : null;   /* ../yard */
  $('view').addEventListener('webglcontextlost', redraw);   /* after the world has heard of it: the still picture takes over at once */
  /* on the board, when one stands in front of it: the name, how it stands with the bot, the marks and the number of those that found no room; under the bot the job itself, in Russian as on the desk, elsewhere or without a job what it is good at. That a job was sent back stands only in the card.
     The card says the same to a reader aloud. The scene draws the marks itself; over the still picture they lie as large as there, where one step from board to board is 2.2 */
  const over = id => Math.max(0, (word(id) && word(id) !== 'none' ? jobs[id].hand.length : 0) - MOST);
  const TAGS = {name: (c, tight) => tight ? c.name.split(' ')[0] : c.name, word: c => { const w = word(c.id); return w && el('b', w, T(STAND[w])); }, marks: (c, tight, unit) => unit && cells(c.id).map(x => el('i', x)), more: c => over(c.id) ? '+' + over(c.id) : '', role: c => { const w = word(c.id), x = I18N.code === 'ru' && w && w !== 'none' && jobs[c.id].hand.find(x => x.state === w); return el('span', '', x ? x.title : T(c.role)); }};
  const tags = Object.keys(TAGS).flatMap(k => crew.map(c => { const s = el('span', 'tag ' + k); s.setAttribute('aria-hidden', 'true'); $('labels').append(s); return {s, k, c}; }));
  /* the hint: what the bot under the pointer does, or the one that was picked on the board or in its card; the card says the same to a reader aloud */
  const tip = el('div', 'tip'); let hovered = null, columns = null; tip.setAttribute('aria-hidden', 'true'); $('labels').append(tip);
  const column = e => { const r = $('stage').getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, k = columns ? columns.top.findIndex((q, i) => Math.abs(x - q.x) < columns.step / 2 && y > q.y - columns.step && y < columns.foot[i].y + 24) : -1; return k < 0 ? null : crew[k].id; };
  function explain(step, read) {
    columns = read.length ? {step, top: read.slice(0, crew.length), foot: read.slice(-crew.length)} : null; const id = columns && (hovered || bot), k = crew.findIndex(c => c.id === id); tip.hidden = k < 0; if (k < 0) return;
    const c = crew[k], key = JSON.stringify([id, jobs[id], I18N.code]); if (tip.dataset.key !== key) { tip.dataset.key = key; const role = el('p', '', T(c.role)); tip.replaceChildren(el('strong', '', c.name), role, ...made(c), ...table(c)); }
    const q = columns.foot[k], w = tip.offsetWidth, h = tip.offsetHeight; tip.style.transform = `translate(${Math.round(Math.max(4, Math.min(size.w - w - 4, q.x - w / 2)))}px,${Math.round(Math.max(4, Math.min(size.h - h - 4, q.y - 10)))}px)`;
  }
  const point = id => { if (id === hovered) return; hovered = id; $('stage').style.cursor = id ? 'pointer' : ''; redraw(); };
  $('stage').addEventListener('pointermove', e => { if (e.pointerType !== 'touch') point(e.buttons || e.target.closest('button') ? null : column(e)); }); $('stage').addEventListener('pointerleave', () => point(null));
  function pickBot(id) { bot = bot === id ? null : id; if (!seen.has('bots')) mark('bots'); board(); redraw(); const d = document.querySelector(`[data-bot="${id}"]`); if (d && bot && !narrow.matches) d.scrollIntoView({block: 'nearest', behavior: still.matches ? 'auto' : 'smooth'}); }
  for (const p of all) { const b = el('button'); b.type = 'button'; b.tabIndex = -1; b.addEventListener('click', () => touch(p.id)); $('labels').append(b); labels[p.id] = b; }
  function paint() {
    for (const p of all) { const b = labels[p.id]; b.className = 'label ' + state(p) + (p.id === (chosen || greet && 'courier') ? ' on' : ''); const k = at >= 0 ? stops.findIndex(s => s.of === p.id) : -1; b.replaceChildren(el('span', 'mark'), ...(k < 0 ? [] : [el('b', '', String(k + 1))]), nameOf(p), ...(seen.has(p.id) ? [tick()] : [])); b.setAttribute('aria-label', nameOf(p) + '. ' + T(GROUPS[state(p)]) + (seen.has(p.id) ? '. ' + T('You have been here') : '')); }
    redraw();
  }
  $('whole').addEventListener('click', () => choose(null));
  I18N.on(() => { hush(); list(); choose(chosen); riddle(); walk(); post(); welcome(); });
  /* what was found in the houses since the last look at the map */
  addEventListener('pageshow', e => { if (e.persisted) location.reload(); });   /* the browser kept the old picture: what was found meanwhile is not in it */
  let last_ = null; try { last_ = JSON.parse(localStorage.getItem('fu-lights')); } catch (e) { /* no storage */ }
  const more = Array.isArray(last_) && toys.size > last_[1]; news = Array.isArray(last_) && (more || lampsLit() > last_[0]); away = Array.isArray(last_) && Date.now() - last_[2] > 36e5;   /* a visit to one house is not a return */
  list(); riddle(); post(); if (at >= 0) goTo(at); else { choose(null); walk(); }
  welcome();
  if (more) lookAt('tree');
  let size = {w: 1, h: 1}, clock = 6, last = 0, raf = 0, drawn = 0, frozen = false;
  const cam = {x: -4, y: 1, z: 0, dist: 50, yaw: 0, pitch: .75};
  /* where somebody stands on the screen: in the scene or in the still picture, whose edges may be cut off */
  const head = who => typeof who === 'string' && who.startsWith('toy:') ? folk.toy(+who.slice(4)) || folk.top('elder') : folk.top(who);
  function spot(who) {
    if (!flat()) return world.project(head(who));
    const {s, k, x0, y0, near} = picture(), [x, y] = s.at[who.startsWith('toy:') ? 'tree' : who] || (near ? [0, 0] : [s.w / 2, s.h / 2]);
    return {x: Math.max(20, Math.min(size.w - 20, x0 + x * k)), y: Math.max(30, Math.min(size.h - 6, y0 + y * k)), z: near && !s.at[who] ? 1 : 0};
  }
  /* the still picture behind the names, how large it is drawn and where it begins: the whole town, or the board of the bots from near, its cloud never cut at the sides */
  function picture() {
    const near = chosen === 'bots' && still_.bots, s = near || still_[narrow.matches ? 'square' : 'wide'], w = size.w / s.w, k = Math.min(Math.max(near ? w * 1.18 : w, size.h / s.h), near ? w * 1.4 : 1 / 0);
    const x0 = (size.w - s.w * k) / 2, y0 = (size.h - s.h * k) / (near ? 2 : 4), z = near ? 1 : 1 / Math.min(1, user.zoom), far_ = (at, half) => Math.max(-half * (z - 1), Math.min(half * (z - 1), at));
    user.px = far_(user.px, size.w / 2); user.py = far_(user.py, size.h / 2);
    return {s, k: k * z, x0: size.w / 2 + (x0 - size.w / 2) * z + user.px, y0: size.h / 2 + (y0 - size.h / 2) * z + user.py, near: !!near, z};
  }
  function goal() {
    const c = look ? folk.tree : chosen && folk.spot(chosen), a = size.w / size.h;
    return {x: c ? c.x : -4.6, y: c ? c.y + 1.2 : 1.4, z: c ? c.z : -.5, dist: (look ? 12 : c ? chosen === 'router' ? 17 : chosen === 'bots' ? Math.max(14.8, 15 / a) : 15 : far) * user.zoom, yaw: user.yaw, pitch: Math.max(.12, Math.min(1.35, (c ? !look && chosen === 'router' ? .82 : !look && chosen === 'bots' ? .22 : .5 : a < .9 ? .95 : .72) + user.pitch))};
  }
  /* how far to stand so that everybody is in the picture */
  let far = 50;
  function fit() {
    const g = goal(), c = world.camera, cp = Math.cos(g.pitch), tops = all.map(p => folk.top(p.id));
    for (far = 24; far < 130; far += 2) {
      c.position.set(g.x, g.y + Math.sin(g.pitch) * far, g.z + cp * far); c.lookAt(g.x, g.y, g.z); c.updateMatrixWorld();
      if (tops.every(q => { const s = world.project(q); return Math.abs(s.nx) < .9 && s.ny < .9 && s.ny > -.8; })) break;
    }
  }
  function aim(k) {
    const g = goal(); let gap = 0; for (const n in cam) { const d = g[n] - cam[n]; cam[n] += d * k; gap = Math.max(gap, Math.abs(d)); }
    const cp = Math.cos(cam.pitch), c = world.camera; c.position.set(cam.x + Math.sin(cam.yaw) * cp * cam.dist, cam.y + Math.sin(cam.pitch) * cam.dist, cam.z + Math.cos(cam.yaw) * cp * cam.dist);
    c.lookAt(cam.x, cam.y, cam.z); c.updateMatrixWorld(); return gap > .02;
  }
  /* a label that finds no room shrinks to its mark, so that nobody disappears from the map */
  const RANK = {open: 0, shut: 1, none: 2}, order = [...all].sort((a, b) => RANK[state(a)] - RANK[state(b)]);
  const KEEP = ['whole', 'post', 'mode', 'board'], ASIDE = [...Array(1089)].map((_, k) => [(k % 33 - 16) / 2, (Math.floor(k / 33) - 16) / 2]).sort((a, b) => Math.hypot(...a) - Math.hypot(...b));   /* a mark steps aside to the nearest free place before it covers a name or a button */
  function names() {
    const taken = KEEP.map($).filter(b => b && b.offsetWidth).map(b => { const r = b.getBoundingClientRect(), o = $('stage').getBoundingClientRect(); return [r.left - o.left, r.top - o.top, r.right - o.left, r.bottom - o.top]; });   /* the buttons over the picture stay free */
    const put = (p, small) => {
      const b = labels[p.id]; b.classList.toggle('dot', small);
      const q = spot(p.id), w = b.offsetWidth, h = b.offsetHeight, l0 = Math.max(2, Math.min(size.w - w - 2, q.x - w / 2)); let l = l0, y = q.y - h;
      const clash = () => taken.some(r => l < r[2] + 2 && l + w + 2 > r[0] && y < r[3] + 2 && y + h + 2 > r[1]);
      if (q.z >= 1 || q.x < 0 || q.x > size.w || q.y < 0 || q.y > size.h + h) { b.style.visibility = 'hidden'; return true; }
      if (!small) { for (const k of [-.5, .5, -1, 1]) if (clash()) y = q.y - h + k * h; else break; }
      else for (const [i, j] of ASIDE) { l = Math.max(2, Math.min(size.w - w - 2, l0 + i * h)); y = Math.max(2, q.y - h + j * h); if (!clash()) break; }
      y = Math.max(2, y); if (clash() && !small) { if (p.id !== chosen) return false; for (y = 2; clash() && y < size.h - h; ) y += 4; }   /* the chosen one is always named, if need be higher or lower */
      taken.push([l, y, l + w, y + h]); b.style.visibility = 'visible'; b.style.transform = `translate(${Math.round(l)}px,${Math.round(y)}px)`; return true;
    };
    const v = flat() && picture(); Houses.lay(v, $('stage'), id => cells(id)[0]); taken.push(...Signs.lay(v, $('labels'), id => [cells(id)[0], jobs[id] ? jobs[id].hand.length : 0], world && (q => world.project(q)), MARKS)); const read = v ? v.near ? v.s.tags.map(([x, y]) => ({x: v.x0 + x * v.k, y: v.y0 + y * v.k})) : [] : chosen === 'bots' ? folk.bots().map(q => world.project(q)) : [];
    const at_ = v && (v.near || v.z > 1) && `${v.x0}px ${v.y0}px/${v.s.w * v.k}px ${v.s.h * v.k}px no-repeat`; $('stage').style.background = at_ ? `${v.near && v.y0 > 0 ? `linear-gradient(#0d3230,transparent 20%,transparent 85%,#0d3230) ${at_},` : ''}url(${v.near ? 'still-bots' : narrow.matches ? 'still-square' : 'still'}.webp) ${at_} #0d3230` : '';
    const step = read.length && read[1].x - read[0].x; $('labels').classList.toggle('tight', step < 84);   /* from one board to the next: the words must find room */
    tags.forEach(({s, k, c}, i) => { const q = read[i], unit = v ? step / 2.2 : 0, key = [word(c.id), cells(c.id), over(c.id), k === 'role' && jobs[c.id] ? jobs[c.id].hand.map(x => x.title) : '', k === 'word' || k === 'role' ? step : step < 84, unit, I18N.code].join('|'); s.hidden = !q; if (!q) return;
      if (s.dataset.key !== key) { s.dataset.key = key; s.replaceChildren(...[TAGS[k](c, step < 84, unit)].flat().filter(Boolean)); s.classList.toggle('two', cells(c.id).length > 2); if (k === 'marks') { const is = String(cells(c.id)), was = s.dataset.cells; s.dataset.cells = is; if (was && was !== is) { s.classList.remove('news'); void s.offsetWidth; s.classList.add('news'); } } s.style.fontSize = k === 'marks' ? unit + 'px' : k === 'word' ? Math.min(12, step / 9.8) + 'px' : ''; s.style.maxWidth = k === 'role' ? Math.min(112, step - 4) + 'px' : ''; }
      s.style.transform = `translate(${Math.round(q.x)}px,${Math.round(q.y)}px) translate(-50%,${k === 'role' ? '-14px' : '-50%'})`; });
    explain(step, read);
    const first = chosen || greet && 'courier', named = first && put(by[first], false);   /* the whole name first: the words then keep off it */
    const toy = speaks && speaks.startsWith('toy:'); if (speaks) { const q = spot(speaks), w = bubble.offsetWidth, h = bubble.offsetHeight; let x = Math.max(4, Math.min(size.w - w - 4, q.x - w / 2)), y = Math.max(4, q.y - (toy ? 0 : labels[speaks].offsetHeight * 1.6) - h - 6);
      for (const r of taken) if (x < r[2] + 4 && x + w + 4 > r[0] && y < r[3] + 4 && y + h + 4 > r[1]) { if (r[2] + 6 + w <= size.w - 4) x = r[2] + 6; else y = r[1] < size.h / 2 ? r[3] + 6 : r[1] - h - 6; }
      bubble.style.visibility = q.z < 1 ? 'visible' : 'hidden'; bubble.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`; taken.push([x, y, x + w, y + h]); }
    for (const p of order) if (p.id !== first || !named) put(p, true);
  }
  function frame() { folk.draw(S, clock, still.matches); if (yard) yard.draw(clock); world.update(S, clock, still.matches); room(); world.render(); names(); }
  function loop(now) {
    raf = requestAnimationFrame(loop); const dt = Math.min(.1, (now - last) / 1000 || 0); last = now; if (!still.matches) clock += dt;
    const moves = aim(still.matches ? 1 : 1 - Math.exp(-dt * 3.5)) || dirty;
    if (!moves && now - drawn < (still.matches ? 1000 : 45)) return;
    drawn = now; dirty = false; frame();
  }
  const go = () => { if (!raf && !document.hidden && !frozen) { last = performance.now(); raf = requestAnimationFrame(loop); } }, stop = () => { cancelAnimationFrame(raf); raf = 0; };
  if (world) document.addEventListener('visibilitychange', () => document.hidden ? stop() : go());
  const near = (x, y) => all.map(p => [spot(p.id), p.id]).filter(([q]) => q.z < 1).map(([q, id]) => [Math.hypot(q.x - x, q.y + 25 - y), id]).filter(l => l[0] < 45).sort((a, b) => a[0] - b[0]).map(l => l[1])[0];   /* a figure of the still picture stands under its label */
  const view = $('view'), fingers = new Map(); let pinch = 0, moved = 0;
  const stage = $('stage'), spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); }, zoom = f => { user.zoom = Math.max(.35, Math.min(flat() ? 1 : 1.8, user.zoom * f)); if (user.zoom > .99 && user.zoom < 1.01) user.zoom = 1; way(); redraw(); };
  const onMap = e => e.target === view || !!e.target.closest('#labels button, #board');
  let held = null, dragged = false;   /* what the first finger came down on */
  stage.addEventListener('pointerdown', e => { if (!onMap(e)) return; fingers.set(e.pointerId, {x: e.clientX, y: e.clientY}); if (fingers.size === 1) { moved = 0; held = e.target; dragged = false; } else pinch = spread(); if (e.target === view) view.setPointerCapture(e.pointerId); });
  stage.addEventListener('pointermove', e => {
    const f = fingers.get(e.pointerId); if (!f) return; if (e.pointerType === 'mouse' && !e.buttons) { fingers.delete(e.pointerId); return; }   /* let go outside the picture */
    const dx = e.clientX - f.x, dy = e.clientY - f.y; f.x = e.clientX; f.y = e.clientY; moved += Math.abs(dx) + Math.abs(dy);
    if (fingers.size === 2) { moved = 99; dragged = true; const d = spread(); if (d && pinch) zoom(pinch / d); pinch = d; return; }
    if (moved < 8 && held !== view) return;   /* a tap on a name stays a tap */
    if (moved >= 8) { dragged = true; if (!view.hasPointerCapture(e.pointerId)) view.setPointerCapture(e.pointerId); }
    if (flat()) { user.px += dx; user.py += dy; picture(); } else { user.yaw -= dx * .005; user.pitch = Math.max(-.6, Math.min(.6, user.pitch + dy * .004)); }
    way(); redraw();
  });
  const lift = e => { if (!fingers.delete(e.pointerId) || e.type !== 'pointerup' || held !== view || dragged) return;
    if (column(e)) pickBot(column(e)); else { const r = view.getBoundingClientRect(), id = flat() ? near(e.clientX - r.left, e.clientY - r.top) : folk.pick((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2); if (id === 'tree') { lookAt('tree'); const d = $('toys'); if (d) { d.open = true; d.scrollIntoView({block: 'nearest', behavior: still.matches ? 'auto' : 'smooth'}); } } else if (id && id.startsWith('toy:')) showToy(+id.slice(4)); else if (id) touch(id, true); } };
  stage.addEventListener('pointerup', lift); stage.addEventListener('pointercancel', lift);
  stage.addEventListener('click', e => { if (dragged && e.detail && onMap(e)) { e.stopPropagation(); e.preventDefault(); } dragged = false; }, true);   /* a drag that began on a name is not a tap on it */
  stage.addEventListener('wheel', e => { if (!onMap(e)) return; e.preventDefault(); zoom(Math.exp(e.deltaY * .001)); }, {passive: false});
  new ResizeObserver(() => { const r = $('stage').getBoundingClientRect(); if (r.width && r.height) { size = {w: r.width, h: r.height}; if (world) { world.resize(size.w, size.h); if (!chosen && !user.yaw && !user.pitch) fit(); } redraw(); } }).observe($('stage'));
  window.__city = {touch, spot, stop() {}};
  if (!world) return;
  Object.assign(cam, goal()); go();
  window.__city = {touch, spot, marks: folk.marks, pose: folk.pose, home: folk.home, tags: () => folk.bots().map(q => world.project(q)).map(q => [Math.round(q.x), Math.round(q.y)]), at: () => Object.fromEntries([...all.map(p => [p.id, world.project(head(p.id))]), ['tree', world.project([folk.tree.x, folk.tree.y + 3, folk.tree.z])]].map(([id, q]) => [id, [Math.round(q.x), Math.round(q.y)]])), riddle: () => today, toys: () => [...toys], toyAt: k => world.project(folk.toy(k)), pick: folk.pick, look: () => lookAt('tree', 6e4), stop() { frozen = true; stop(); }, tick(s) { clock += s; for (let i = 0; i < 60; i++) aim(.3); frame(); }, choose, goTo, labels: () => all.map(p => [p.id, labels[p.id].style.visibility, labels[p.id].classList.contains('dot')])};
})();
