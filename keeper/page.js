'use strict';
(async function () {
  const $ = id => document.getElementById(id), T = I18N.t;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const getJson = async f => { const r = await fetch(f); if (!r.ok) throw new Error(f + ': ' + r.status); return r.json(); };
  await I18N.start();

  const NAME = {letters: 'Dependabot’s letters', c: 'C libraries', wasm: 'Wasm and Rust', java: 'Java jars', crates: 'Rust crates', runtimes: 'Languages', os: 'Systems'};
  const STATE = {
    fresh: 'The newest one is on the shelf.', distro: 'Comes with the system, so nothing is pinned here.', update: 'There is a newer release of the same line.',
    newer_line: 'The newest of its line. A newer line exists.', supported: 'Its authors support it until {eol}.', grace: 'Its authors stopped supporting it in {eol}.',
    must_go: 'Out of support, time to remove it.', missing: 'It is out, but not on our list yet.', letter: 'Open for {n} days.',
    behind: 'Some crates have small updates.', only_major: 'Only new lines are out, small updates are not.'
  };
  const LABEL = {fresh: 'fresh', update: 'old', newer_line: 'newer line', distro: 'from the system', supported: 'supported', grace: 'out of support', must_go: 'must go', missing: 'missing', steps: 'wrong step'};
  const ADVICE = {take: 'Take it', wait: 'Wait', join: 'Take it together with others', drop: 'Do not take it', known: 'Already known'};
  const WORD = {ok: 'Fresh: {n}', wait: 'Waits: {n}', old: 'Old: {n}', fake: 'Wrong label: {n}'};

  let data = null, room = null, notes = {}, notesOf = '';
  try { data = await getJson('data/deps.json'); if (data.format !== 'fu-deps/1') throw new Error(data.format); }
  catch (e) { console.warn(e); $('error').textContent = T('The data did not load: {why}', {why: e.message}); $('walk').disabled = true; return; }
  const honest = judge(data); room = honest;
  let input = data, busy = false, over = false, hunt = false, found = null, t = null, done = 0, slip = null, chosen = null, line = () => T('The Storekeeper has not looked yet.');

  /* the reasons are English in the data; notes/<code>.json may hold translations of some of them */
  async function loadNotes() {
    const c = I18N.code; if (c === notesOf) return; notesOf = c; notes = {};
    if (c === 'ru') try { const n = await getJson('notes/' + c + '.json'); if (c === notesOf) notes = n; } catch (e) { console.warn(e); }
  }
  await loadNotes();
  const day = at => new Date(at).toLocaleString(I18N.code, {dateStyle: 'long', timeStyle: 'short'});
  const link = (href, text) => { const a = el('a', '', text); a.href = href; a.target = '_blank'; a.rel = 'noopener'; return a; };
  const tally = items => { const n = {ok: 0, wait: 0, old: 0, fake: 0}; for (const i of items) n[i.fake ? 'fake' : i.tone]++; return ['fake', 'old', 'wait', 'ok'].filter(k => n[k]).map(k => T(WORD[k], {n: n[k]})).join(', '); };

  /* ---- the panel ---- */
  function reason(v) {
    const own = Object.hasOwn(notes, v.why), text = own ? notes[v.why] : v.why, p = el('p'); if (!own) p.lang = 'en';
    text.split(/(#\d{3,5})/).forEach((s, i) => p.append(i % 2 ? link(REPO + '/pull/' + s.slice(1), s) : s));
    return p;
  }
  function advice(v, about) {
    const box = el('div', 'advice'); box.append(el('b', '', T('The model’s advice') + (about ? ', ' + about : '') + (I18N.code === 'fr' ? '\u00a0: ' : ': ') + T(ADVICE[v.verdict] || ADVICE.known)), reason(v)); return box;
  }
  function row(i) {
    const d = i.d, box = el('div', 'item ' + (hunt ? 'ask' : i.fake ? 'fake' : i.tone)); box.dataset.id = i.id; box.tabIndex = -1;
    const name = el('b', '', i.name || '/');
    if (i.state === 'letter') {
      name.textContent = ''; name.append(link(REPO + '/pull/' + d.number, i.name)); box.append(name, ' ', Object.assign(el('span', '', d.title.replace(/^build\(deps\): /, '')), {lang: 'en'}));
      box.append(el('p', 'small', T(STATE.letter, {n: d.days}) + ' ' + (d.failed.length ? T('Failed checks: {n}', {n: d.failed.length}) + ' (' + d.failed.join(', ') + ').' : T('No failed checks.')) + (d.days >= OLD_LETTER ? ' ' + T('This letter is forgotten.') : '')));
    } else if (d.behind) {
      box.append(name, el('p', 'small', d.crates ? (hunt ? '' : d.behind.length ? T(STATE[i.state]) : T('Everything we named ourselves is up to date.')) + ' ' + T('Crates in all: {n}, named by us: {m}.', {n: d.crates, m: d.direct}) : T('Takes no crates from others.')));
      for (const b of d.behind) box.append(el('p', 'ver', `${b.name} ${b.pinned} → ${b.newest}` + (RULES.crate(b) === 'major' ? ' (' + T('new line') + ')' : '')));
      if (!hunt) for (const n of i.notes) box.append(advice(n, n.of.split(' ')[1]));
    } else {
      if (d.source) { name.textContent = ''; name.append(link(d.source, i.name)); }
      box.append(name);
      if (d.source) box.append(el('p', 'ver', d.pinned ? d.pinned + (d.line_newest && d.line_newest !== d.pinned ? ' → ' + d.line_newest : '') + (d.newest !== (d.line_newest || d.pinned) ? ' · ' + T('newest of all: {v}', {v: d.newest}) : '') : T('newest of all: {v}', {v: d.newest})));
      if (hunt) box.append(el('p', 'small', d.eol ? T('The support ends in {eol}.', {eol: month(d.eol)}) : ''));
      else box.append(el('p', 'small', T(STATE[i.state], {eol: d.eol ? month(d.eol) : ''}) + (i.state === 'grace' ? ' ' + T(d.marked ? 'Our list says so too.' : 'Our list does not say so yet.') : '')));
    }
    if (hunt && LABEL[i.label]) box.append(el('p', '', T('The label says: {label}.', {label: T(LABEL[i.label])})));
    if (i.fake && !hunt) box.append(el('p', '', T('The label says "{label}", but the versions and dates say otherwise. The Changeling was here.', {label: T(LABEL[i.label] || i.label)})));
    if (i.advice && !hunt) box.append(advice(i.advice));
    if (i.mine) box.append(el('p', '', T('You found it yourself.')));
    if (hunt) { const b = el('button', 'btn', T('The prank is here')); b.type = 'button'; b.addEventListener('click', () => { if (i.fake) { found = i.id; i.mine = true; finish(); } else { b.disabled = true; b.textContent = T('Everything is in order here'); } }); box.append(b); }
    return box;
  }
  const month = s => new Date(s.slice(0, 7) + '-15T12:00:00Z').toLocaleDateString(I18N.code, {year: 'numeric', month: 'long', timeZone: 'UTC'});
  const ORDER = {fake: 0, old: 1, wait: 2, ok: 3}, rank = i => hunt ? 0 : ORDER[i.fake ? 'fake' : i.tone];
  function shelf(id, open) {
    const d = el('details', 'shelf'), s = el('summary'); d.dataset.id = id; d.open = open;
    s.append(el('span', '', T(NAME[id])), el('small', '', !room[id].length ? T('empty') : hunt ? String(room[id].length) : tally(room[id])));
    d.append(s, ...[...room[id]].sort((a, b) => rank(a) - rank(b)).map(row)); return d;
  }
  const where = () => SHELVES.find(id => room[id].some(i => i.fake)), all = () => SHELVES.flatMap(id => room[id]);
  function render() {
    const open = new Set([...document.querySelectorAll('#result details[open]')].map(d => d.dataset.id)), had = new Set([...document.querySelectorAll('#result details')].map(d => d.dataset.id));
    const list = SHELVES.slice(0, done);
    $('result').replaceChildren(...list.map(id => shelf(id, had.has(id) ? open.has(id) : hunt ? id === where() : room[id].some(i => i.fake))));
    $('sum').hidden = $('who').hidden = $('slip').hidden = !over;
    if (over) { $('sum').textContent = tally(SHELVES.flatMap(id => room[id])); $('number').textContent = slip ? slip.number : ''; }
    paint();
  }
  function words() {
    $('when').textContent = T('The data were collected on {date}. It is a copy, the page fetches nothing.', {date: day(data.at)}) + (data.failed.length ? ' ' + T('Sources that did not answer: {list}', {list: data.failed.join(', ')}) : '');
    $('now').textContent = line(); $('walk').textContent = T(over ? 'Walk again' : 'Walk the shelves'); $('copy').textContent = T('Copy the check record');
  }
  const say = f => { line = f; $('now').textContent = f(); };
  const bar = q => { $('bar').firstChild.style.width = q * 100 + '%'; $('bar').setAttribute('aria-valuenow', Math.round(q * 100)); };

  /* ---- the town and the cloud; without WebGL the panel still works ---- */
  let world = null, cloud = null, S = null; const labels = {};
  try { world = createWorld($('view')); cloud = buildCloud(world, room); S = stateAt(STORIES[0], 0, 0); world.setTheme(true); world.setHoliday(true); }
  catch (e) { console.warn(e); world = null; $('stage').hidden = true; $('app').style.display = 'block'; for (const x of [document.body, document.documentElement]) { x.style.overflow = 'auto'; x.style.height = 'auto'; } }
  for (const id of SHELVES) { const b = el('button', 'label'); b.type = 'button'; b.tabIndex = -1; b.addEventListener('click', () => show(id)); $('labels').append(b); labels[id] = b; }
  function paint() {
    for (const id of SHELVES) {
      const k = !hunt && SHELVES.indexOf(id) < done, b = labels[id], n = {fake: 0, old: 0, wait: 0, ok: 0}; if (k) for (const i of room[id]) n[i.fake ? 'fake' : i.tone]++;
      b.replaceChildren(T(NAME[id]), ...['fake', 'old', 'wait', 'ok'].filter(x => n[x]).map(x => el('i', x, x === 'fake' ? '✕ ' + n[x] : String(n[x]))));
      b.className = 'label' + (k && !n.fake && !n.old && !n.wait ? ' gold' : n.fake ? ' bad' : ''); b.setAttribute('aria-label', T(NAME[id]) + (k ? ': ' + tally(room[id]) : ''));
    }
    dirty = true;
  }
  function show(id, item) {
    const d = document.querySelector(`#result details[data-id="${id}"]`); if (!d) return;
    d.open = true; for (const x of document.querySelectorAll('.item.on')) x.classList.remove('on');
    const r = item && [...d.querySelectorAll('.item')].find(x => x.dataset.id === item); if (r) r.classList.add('on');
    if (cloud) cloud.choose(item || null); dirty = true;
    (r || d).scrollIntoView({block: 'nearest', behavior: still.matches ? 'auto' : 'smooth'});
  }

  /* ---- the walk ---- */
  const journal = Store.panel($('journal'), {by: 'storekeeper', T, lang: () => I18N.code, describe: r => (r.data.what === 'prank' ? T("The Changeling's prank") + '. ' : '') + ['fake', 'old', 'wait', 'ok'].filter(k => r.data[k]).map(k => T(WORD[k], {n: r.data[k]})).join(', ')});
  function step(shelves) {
    if (shelves === done) return; done = shelves; render();
    if (done) { const id = SHELVES[done - 1]; say(() => T(NAME[id]) + '. ' + tally(room[id])); }
  }
  async function finish() {
    if (over) return; over = true; busy = hunt = false; for (const i of all()) delete i.secret; done = SHELVES.length; t = cloud ? LENGTH() : 0; bar(1); slip = await proofOf(input, room); render();
    for (const id of ['walk', 'choice']) $(id).disabled = false; $('skip').hidden = true;
    const n = {fake: 0, old: 0, wait: 0, ok: 0}; for (const id of SHELVES) for (const i of room[id]) n[i.fake ? 'fake' : i.tone]++;
    const mine = found; found = null; say(() => mine ? T('You found it yourself.') : n.fake ? T('The Storekeeper has found false labels: {n}.', {n: n.fake}) : T('The walk is over. All labels agree with the versions and dates.')); words();
    if (!n.fake) document.querySelector('#result details[data-id=letters]').open = true; else if (mine) show(where(), mine);
    journal.add({what: $('choice').value, self: !!mine, number: slip.number, snapshot: data.at, ...n});
  }
  function reset() { over = busy = hunt = false; found = null; done = 0; t = null; slip = null; bar(0); $('error').textContent = ''; $('result').replaceChildren(); say(() => T('The Storekeeper has not looked yet.')); render(); words(); }
  function start() {
    if (busy) return; reset(); busy = true;
    input = $('choice').value === 'prank' ? prank(data) : data; room = input === data ? honest : judge(input);
    if (!world || still.matches) { if (cloud) cloud.setRoom(room); return finish(); }
    cloud.setRoom(room); cloud.choose(null); t = 0; for (const id of ['walk', 'choice']) $(id).disabled = true; $('skip').hidden = false; user.zoom = 1; user.yaw = user.pitch = 0;
    say(() => T('The Storekeeper is on the way.'));
  }
  /* the prank as a game: the crates are not judged yet, and the shelf with the false label lies open */
  function search() {
    if (busy) return; reset(); hunt = true; input = prank(data); room = judge(input); for (const i of all()) i.secret = true; if (cloud) { cloud.setRoom(room); cloud.choose(null); }
    done = SHELVES.length; $('result').replaceChildren(); render(); const id = where();
    say(() => [T('One thing here is false. Read and find it, or let the resident look.'), T('An arrow between two versions means that a newer release is out. Does the label agree?'), T('It lies here: {shelf}.', {shelf: T(NAME[id])})].join(' ')); $('now').scrollIntoView({block: 'start', behavior: still.matches ? 'auto' : 'smooth'});
  }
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
  const user = {yaw: 0, pitch: 0, zoom: 1}, cam = {x: 0, y: HIGH + 2, z: 6, dist: 40, yaw: .1, pitch: .3};
  I18N.on(async () => { await loadNotes(); words(); render(); journal.render(); });
  words(); render(); journal.render();
  if (!world) return;
  function goal() {
    const wide = 31 / Math.min(1.5, Math.max(.75, size.w / size.h)) * 1.5, near = busy && size.w < 700, m = cloud.man();
    return {x: near ? m[0] : 0, y: HIGH + (near ? 1.9 : 1.2), z: near ? m[2] : 6, dist: (near ? 21 : Math.min(wide, size.w < 700 ? 46 : 60)) * user.zoom, yaw: .06 + user.yaw, pitch: Math.max(.05, Math.min(1.2, .3 + user.pitch))};
  }
  function aim(k) {
    const g = goal(); let far = 0; for (const n in cam) { const d = g[n] - cam[n]; cam[n] += d * k; far = Math.max(far, Math.abs(d)); }
    const cp = Math.cos(cam.pitch), c = world.camera; c.position.set(cam.x + Math.sin(cam.yaw) * cp * cam.dist, cam.y + Math.sin(cam.pitch) * cam.dist, cam.z + Math.cos(cam.yaw) * cp * cam.dist);
    c.lookAt(cam.x, cam.y, cam.z); c.updateMatrixWorld(); return far > .02;
  }
  function names() {
    const taken = [];
    for (const id of ['letters', ...SHELVES.slice(1).reverse()]) {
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
  window.__keeper = {stop() { frozen = true; stop(); }, async tick(s) { for (let i = 0; i < s * 10; i++) { tick(.1); cloud.draw(t, clock); aim(.3); if (busy) step(cloud.draw(t, clock)); } frame(); }, get over() { return over; }, get slip() { return slip; }};
})();
