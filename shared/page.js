'use strict';
/* The page of a resident. What is judged, how it looks and what it says comes from work.js (WORK). */
(async function () {
  const $ = id => document.getElementById(id), T = I18N.t;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  await I18N.start();
  const NAME = WORK.names, WORD = WORK.words;
  let data = null, room = null;
  try { const r = await fetch(WORK.file); if (!r.ok) throw new Error(String(r.status)); data = await r.json(); if (data.format !== WORK.format) throw new Error(data.format); }
  catch (e) { console.warn(e); $('error').textContent = T('The data did not load: {why}', {why: e.message}); $('walk').disabled = true; return; }
  const honest = judge(data); room = honest;
  let input = data, busy = false, over = false, hunt = false, t = null, done = 0, slip = null, line = () => T(WORK.say.before);
  const day = at => new Date(at).toLocaleString(I18N.code, {dateStyle: 'long', timeStyle: 'short'});
  const link = (href, text) => { const a = el('a', '', text); a.href = href; a.target = '_blank'; a.rel = 'noopener'; return a; };
  const tally = items => { const n = {ok: 0, wait: 0, old: 0, fake: 0}; for (const i of items) n[i.fake ? 'fake' : i.tone]++; return ['fake', 'old', 'wait', 'ok'].filter(k => n[k]).map(k => T(WORD[k], {n: n[k]})).join(', '); };
  /* the same coloured numbers as on the shelves of the picture, here with their words */
  const chips = (box, items) => { const n = {}; for (const i of items) { const k = i.fake ? 'fake' : i.tone; n[k] = (n[k] || 0) + 1; } box.replaceChildren(...['fake', 'old', 'wait', 'ok'].filter(k => n[k]).map(k => { const s = el('span', 'sumup'); s.append(el('i', k, k === 'fake' ? '✕ ' + n[k] : String(n[k]))); s.append(T(WORD[k], {n: n[k]})); return s; })); };

  /* ---- the panel ---- */
  /* a line of an item: {t: text to translate, v: values} or {code: text as it is} */
  function put(box, l) {
    if (l.code !== undefined) { const c = el('pre', l.kind || '', l.code); c.lang = 'en'; c.tabIndex = 0; return box.append(c); }
    const v = {...l.v}; for (const k in l.tv || {}) v[k] = T(l.tv[k]); for (const k in v) if (typeof v[k] === 'number' && !Number.isInteger(v[k])) v[k] = v[k].toLocaleString(I18N.code); if (l.day) v.day = new Date(l.day).toLocaleDateString(I18N.code, {dateStyle: 'medium'});
    box.append(el('p', l.strong ? '' : 'small', T(l.t, v)));
  }
  function row(i) {
    const box = el('div', 'item ' + (hunt ? 'ask' : i.fake ? 'fake' : i.tone)), name = el('b'); box.dataset.id = i.id; box.tabIndex = -1;
    if (i.href) name.append(link(i.href, i.name)); else name.textContent = i.say ? T(i.say) : i.name; box.append(name);
    if (i.title) box.append(' ', Object.assign(el('span', '', i.title), {lang: 'en'}));
    for (const l of i.lines) if (hunt ? !l.verdict : !l.claim) put(box, l);
    if (i.more) { const p = el('p', 'small'); p.append(link(i.more, T(WORK.linkText || 'The whole fix on GitHub'))); box.append(p); }
    if (i.fake && !hunt) box.append(el('p', '', T(WORK.say.fake, i.fakeV && Object.fromEntries(Object.entries(i.fakeV).map(([k, v]) => [k, T(v)])))));
    if (i.mine) box.append(el('p', '', T('You found it yourself.')));
    if (hunt) { const b = el('button', 'btn', T('The prank is here')); b.type = 'button'; b.addEventListener('click', () => { if (i.fake) { found = i.id; i.mine = true; finish(); } else { b.disabled = true; b.textContent = T('Everything is in order here'); } }); box.append(b); }
    return box;
  }
  let found = null; const FEW = 5, whole = new Set();
  /* only this shelf is drawn again: the tried buttons of the others stay as they are */
  function unfold(id) { whole.add(id); document.querySelector(`#result details[data-id="${id}"]`).replaceWith(shelf(id, true)); }
  const ORDER = {fake: 0, old: 1, wait: 2, ok: 3}, rank = i => WORK.keepOrder || hunt ? 0 : ORDER[i.fake ? 'fake' : i.tone];
  function shelf(id, open) {
    const d = el('details', 'shelf'), s = el('summary'); d.dataset.id = id; d.open = open;
    s.append(el('span', '', T(NAME[id])), el('small', '', !room[id].length ? T('empty') : hunt ? String(room[id].length) : tally(room[id])));
    /* a long shelf shows its first FEW things; in a search it shows the page of the list where the prank lies */
    const l = [...room[id]].sort((a, b) => rank(a) - rank(b)), long = l.length > FEW + 2 && !whole.has(id), from = hunt ? Math.floor(Math.max(0, l.findIndex(i => i.fake)) / FEW) * FEW : 0;
    d.append(s, ...(long ? l.slice(from, from + FEW) : l).map(row));
    if (long) { const b = el('button', 'btn', T('Show all: {n}', {n: l.length})); b.type = 'button'; b.addEventListener('click', () => { unfold(id); const x = document.querySelectorAll(`#result details[data-id="${id}"] .item`)[hunt ? 0 : FEW]; if (x) x.focus({preventScroll: hunt}); }); d.append(b); }
    return d;
  }
  function render() {
    const open = new Set([...document.querySelectorAll('#result details[open]')].map(d => d.dataset.id)), had = new Set([...document.querySelectorAll('#result details')].map(d => d.dataset.id));
    const list = SHELVES.slice(0, done);
    $('result').replaceChildren(...list.map(id => shelf(id, had.has(id) ? open.has(id) : WORK.open || hunt || room[id].some(i => i.fake))));
    $('sum').hidden = $('who').hidden = $('slip').hidden = !over; $('extra').hidden = !over || !WORK.extra;
    if (over) { chips($('sum'), SHELVES.flatMap(id => room[id])); $('number').textContent = slip ? slip.number : ''; if (WORK.extra) WORK.extra($('extra'), {T, el, data, room}); }
    paint();
  }
  function words() {
    $('when').textContent = T(WORK.say.when, {date: day(data.at), ref: (data.ref || '').slice(0, 8)});
    $('now').textContent = line(); $('walk').textContent = T(over ? 'Walk again' : WORK.say.go); $('copy').textContent = T('Copy the check record');
  }
  const say = f => { line = f; $('now').textContent = f(); };
  const bar = q => { $('bar').firstChild.style.width = q * 100 + '%'; $('bar').setAttribute('aria-valuenow', Math.round(q * 100)); };

  /* ---- the town and the cloud; without WebGL the panel still works ---- */
  let world = null, cloud = null, S = null; const labels = {};
  try { world = createWorld($('view')); cloud = buildStage(world, room); S = stateAt(STORIES[0], 0, 0); world.setTheme(true); world.setHoliday(true); }
  catch (e) { console.warn(e); world = null; }   /* the still picture stays, and the panel says it all */
  for (const id of SHELVES) { const b = el('button', 'label'); b.type = 'button'; b.tabIndex = -1; b.addEventListener('click', () => { if (done) show(id); }); $('labels').append(b); labels[id] = b; }
  function paint() {
    for (const id of SHELVES) {
      const k = !hunt && SHELVES.indexOf(id) < done, b = labels[id], n = {fake: 0, old: 0, wait: 0, ok: 0}; if (k) for (const i of room[id]) n[i.fake ? 'fake' : i.tone]++;
      b.replaceChildren(T(NAME[id]), ...['fake', 'old', 'wait', 'ok'].filter(x => n[x]).map(x => el('i', x, x === 'fake' ? '✕ ' + n[x] : String(n[x]))));
      b.className = 'label' + (k && !n.fake && !n.old && !n.wait ? ' gold' : n.fake ? ' bad' : ''); b.setAttribute('aria-label', T(NAME[id]) + (k ? ': ' + tally(room[id]) : ''));
    }
    dirty = true;
  }
  function show(id, item) {
    let d = document.querySelector(`#result details[data-id="${id}"]`); if (!d) return;
    if (item && ![...d.querySelectorAll('.item')].some(x => x.dataset.id === item)) { unfold(id); d = document.querySelector(`#result details[data-id="${id}"]`); }
    d.open = true; for (const x of document.querySelectorAll('.item.on')) x.classList.remove('on');
    const r = item && [...d.querySelectorAll('.item')].find(x => x.dataset.id === item); if (r) r.classList.add('on');
    if (cloud) cloud.choose(item || null); dirty = true;
    (r || d).scrollIntoView({block: 'nearest', behavior: still.matches ? 'auto' : 'smooth'});
  }

  /* ---- a guess before the walk: an answer starts it, and nobody has to give one ---- */
  function guess() {
    const g = WORK.guess, box = $('guess'); if (!g) return; const said = guessed;
    if (said !== null) { const p = el('p', '', T(said === g.right ? g.yes : g.no)); p.setAttribute('role', 'status'); return box.replaceChildren(el('b', '', T(g.ask)), p); }
    box.hidden = over || busy; box.replaceChildren(el('b', '', T(g.ask)), ...g.options.map((o, i) => { const b = el('button', 'btn', T(o)); b.type = 'button'; b.addEventListener('click', () => { guessed = i; guess(); start(); }); return b; }));
  }
  let guessed = null;

  /* ---- the walk ---- */
  const journal = Store.panel($('journal'), {by: WORK.id, T, lang: () => I18N.code, describe: r => (r.data.what === 'prank' ? T("The Changeling's prank") + '. ' : '') + ['fake', 'old', 'wait', 'ok'].filter(k => r.data[k]).map(k => T(WORD[k], {n: r.data[k]})).join(', ')});
  function step(shelves) {
    if (shelves === done) return; done = shelves; render();
    if (done) { const id = SHELVES[done - 1]; say(() => T(NAME[id]) + '. ' + tally(room[id])); }
  }
  async function finish() {
    if (over) return; over = true; busy = hunt = false; for (const i of all()) delete i.secret; done = SHELVES.length; t = cloud ? LENGTH() : 0; bar(1); slip = await proofOf(input, room); render();
    for (const id of ['walk', 'choice']) $(id).disabled = false; $('skip').hidden = true;
    const n = {fake: 0, old: 0, wait: 0, ok: 0}; for (const id of SHELVES) for (const i of room[id]) n[i.fake ? 'fake' : i.tone]++;
    const mine = found; found = null; say(() => mine ? T('You found it yourself.') : n.fake ? T(WORK.say.caught, {n: n.fake}) : T(WORK.say.fine)); words();
    const first = SHELVES.find(id => room[id].some(i => i.fake || i.tone === 'old')) || SHELVES.find(id => room[id].length); if (first) { if (!WORK.folded || mine) document.querySelector(`#result details[data-id="${first}"]`).open = true; if (mine) show(first, mine); }
    journal.add({what: $('choice').value, self: !!mine, number: slip.number, snapshot: data.at, ...n});
  }
  function reset() { over = busy = hunt = false; found = null; whole.clear(); done = 0; t = null; slip = null; bar(0); $('error').textContent = ''; $('result').replaceChildren(); say(() => T(WORK.say.before)); render(); words(); }
  function start() {
    if (busy) return; reset(); busy = true; guess();
    input = $('choice').value === 'prank' ? prank(data) : data; room = input === data ? honest : judge(input);
    if (!world || still.matches) { if (cloud) cloud.setRoom(room); return finish(); }
    cloud.setRoom(room); cloud.choose(null); t = 0; for (const id of ['walk', 'choice']) $(id).disabled = true; $('skip').hidden = false; user.zoom = 1; user.yaw = user.pitch = 0;
    say(() => T(WORK.say.way));
  }
  const all = () => SHELVES.flatMap(id => room[id]);
  /* the prank as a game: everything lies open, nothing is judged yet */
  function search() {
    if (busy) return; reset(); hunt = true; input = prank(data); room = judge(input); for (const i of all()) i.secret = true; if (cloud) { cloud.setRoom(room); cloud.choose(null); }
    done = SHELVES.length; $('result').replaceChildren(); render(); const many = all().length > 8, where = SHELVES.find(id => room[id].some(i => i.fake)); if (many) for (const d of document.querySelectorAll('#result details')) d.open = d.dataset.id === where;
    say(() => [T('One thing here is false. Read and find it, or let the resident look.'), T(WORK.hint), many ? T('It lies here: {shelf}.', {shelf: T(NAME[where])}) : ''].filter(Boolean).join(' ')); $('now').scrollIntoView({block: 'start', behavior: still.matches ? 'auto' : 'smooth'});
  }
  /* the map sends the player here to look for the prank: the page opens in the search. A press on the same link again starts it anew */
  function called() { if (location.hash !== '#hunt') return; $('choice').value = 'prank'; $('hunt').hidden = false; room = honest; search(); }
  addEventListener('hashchange', called);
  $('hunt').addEventListener('click', search);
  $('walk').addEventListener('click', start);
  $('skip').addEventListener('click', () => { if (busy) finish(); });
  $('choice').addEventListener('change', () => { $('hunt').hidden = $('choice').value !== 'prank'; room = honest; if (cloud) { cloud.setRoom(room); cloud.choose(null); } reset(); });
  $('copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(JSON.stringify({number: slip.number, ...slip.body}, null, 1)); $('copy').textContent = T('Copied'); } catch (e) { $('copy').textContent = T('The browser did not allow it'); }
    setTimeout(() => { $('copy').textContent = T('Copy the check record'); }, 2000);
  });

  /* ---- camera, labels, loop ---- */
  let dirty = true, size = {w: 1, h: 1}, clock = 0, last = 0, raf = 0, drawn = 0, frozen = false;
  const user = {yaw: 0, pitch: 0, zoom: 1}, cam = {x: 0, y: HIGH + 2, z: DEEP, dist: 40, yaw: .1, pitch: .3};
  I18N.on(() => { words(); render(); journal.render(); guess(); });
  words(); render(); journal.render(); guess(); called();
  if (WORK.tray) { const tray = () => WORK.tray($('tray'), T, el, day); $('tray').hidden = false; tray(); I18N.on(tray); }
  if (WORK.mail) { const mail = () => WORK.mail($('mail'), T, el, day); $('mail').hidden = false; mail(); I18N.on(mail); }
  if (!world) return;
  function goal() {
    const wide = (cloud.wide * 2.5 + 8) / Math.min(1.5, Math.max(.6, size.w / size.h)) * 1.32, near = busy && size.w < 700, m = cloud.man();
    return {x: near ? m[0] : 0, y: HIGH + (near ? 1.9 : 2.2), z: near ? m[2] : DEEP, dist: (near ? 21 : Math.min(wide, size.w < 700 ? 74 : 64)) * user.zoom, yaw: .06 + user.yaw, pitch: Math.max(.05, Math.min(1.2, .3 + user.pitch))};
  }
  function aim(k) {
    const g = goal(); let far = 0; for (const n in cam) { const d = g[n] - cam[n]; cam[n] += d * k; far = Math.max(far, Math.abs(d)); }
    const cp = Math.cos(cam.pitch), c = world.camera; c.position.set(cam.x + Math.sin(cam.yaw) * cp * cam.dist, cam.y + Math.sin(cam.pitch) * cam.dist, cam.z + Math.cos(cam.yaw) * cp * cam.dist);
    c.lookAt(cam.x, cam.y, cam.z); c.updateMatrixWorld(); return far > .02;
  }
  function names() {
    const taken = [];
    for (const id of [...SHELVES].reverse()) {
      const b = labels[id], q = world.project(cloud.sign(id)), w = b.offsetWidth, h = b.offsetHeight, l = Math.max(2, Math.min(size.w - w - 2, q.x - w / 2)); let y = q.y - h / 2;
      const clash = () => taken.some(r => l < r[2] && l + w > r[0] && y < r[3] && y + h > r[1]);
      for (const k of [-1, 1, -2, 2, -3, 3]) if (clash()) y = q.y - h / 2 + k * (h + 2);
      const ok = q.z < 1 && q.x > 0 && q.x < size.w && y > 0 && y + h < size.h && !clash(); if (ok) taken.push([l, y, l + w, y + h]);
      b.style.visibility = ok ? 'visible' : 'hidden'; b.style.transform = `translate(${Math.round(l)}px,${Math.round(y)}px)`;
    }
  }
  function frame() { const n = cloud.draw(t, clock); if (busy) { bar(Math.min(1, t / LENGTH())); step(n); } world.update(S, clock, still.matches); world.render(); names(); }
  function tick(dt) { clock += dt; if (busy) { t += dt; if (t >= LENGTH()) { cloud.draw(t, clock); finish(); } } }
  function loop(now) {
    raf = requestAnimationFrame(loop); const dt = Math.min(.1, (now - last) / 1000 || 0); last = now;
    if (!still.matches) tick(dt); else if (dirty) clock += 1;
    const moves = aim(still.matches ? 1 : 1 - Math.exp(-dt * 3)) || busy || dirty;
    if (!moves && now - drawn < (still.matches ? 1000 : 50)) return;
    drawn = now; dirty = false; frame();
  }
  const go = () => { if (!raf && !document.hidden && !frozen) { last = performance.now(); raf = requestAnimationFrame(loop); } }, stop = () => { cancelAnimationFrame(raf); raf = 0; };
  document.addEventListener('visibilitychange', () => document.hidden ? stop() : go());
  const view = $('view'), fingers = new Map(); let pinch = 0, moved = 0;
  const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  const zoom = f => { user.zoom = Math.max(.35, Math.min(1.6, user.zoom * f)); dirty = true; };
  view.addEventListener('pointerdown', e => { view.setPointerCapture(e.pointerId); fingers.set(e.pointerId, {x: e.clientX, y: e.clientY}); if (fingers.size === 1) moved = 0; else pinch = spread(); });
  view.addEventListener('pointermove', e => {
    const f = fingers.get(e.pointerId); if (!f) return; const dx = e.clientX - f.x, dy = e.clientY - f.y; f.x = e.clientX; f.y = e.clientY; moved += Math.abs(dx) + Math.abs(dy);
    if (fingers.size === 2) { moved = 99; const d = spread(); if (d && pinch) zoom(pinch / d); pinch = d; } else { user.yaw = Math.max(-1.1, Math.min(1.1, user.yaw - dx * .005)); user.pitch = Math.max(-.25, Math.min(.8, user.pitch + dy * .004)); }
  });
  view.addEventListener('pointerup', e => { fingers.delete(e.pointerId); if (moved < 8) { const r = view.getBoundingClientRect(), h = cloud.pick((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2); if (h) show(h.shelf, h.id); } });
  view.addEventListener('pointercancel', e => fingers.delete(e.pointerId));
  view.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(e.deltaY * .001)); }, {passive: false});
  new ResizeObserver(() => { const r = $('stage').getBoundingClientRect(); if (r.width && r.height) { size = {w: r.width, h: r.height}; world.resize(size.w, size.h); dirty = true; } }).observe($('stage'));
  Object.assign(cam, goal()); go();
  window.__page = {stop() { frozen = true; stop(); }, async tick(s) { for (let i = 0; i < s * 10; i++) { tick(.1); cloud.draw(t, clock); aim(.3); if (busy) step(cloud.draw(t, clock)); } frame(); }, get over() { return over; }, get slip() { return slip; }};
})();
