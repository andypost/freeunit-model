'use strict';
/* The panel, the labels, the camera and the clock of the page. */
(async function () {
  await I18N.start();
  const $ = id => document.getElementById(id), T = I18N.t, root = document.documentElement;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const still = matchMedia('(prefers-reduced-motion: reduce)'), darkQuery = matchMedia('(prefers-color-scheme: dark)'), narrow = matchMedia('(max-width: 820px)');
  const isDark = () => root.dataset.theme ? root.dataset.theme === 'dark' : darkQuery.matches;
  const get = async f => { const r = await fetch(f); if (!r.ok) throw new Error(f + ': ' + r.status); return r.json(); };
  let progress, sample, houses, frameworks, scene = null;
  [progress, sample, ...frameworks] = await Promise.all(['progress.json', 'metrics-sample.json', ...['yii', 'drupal'].map(id => `frameworks/${id}.json`)].map(get));
  houses = await Promise.all([...['tls', 'h1', 'h2', 'h3'].map(id => `houses/${id}.json`)].map(get));
  houses = Object.fromEntries(houses.map(h => [h.id, h]));
  PROTOCOL.install(Object.values(houses));
  try { scene = createScene($('view'), progress, houses); } catch (e) { console.warn(e); }
  if (!scene) { flatPage({progress, houses, frameworks, T, still: still.matches}); return; }

  /* ---- state ---- */
  let story = STORIES[0], sim = null, starts = [], end = 0, t = 0, playing = !still.matches, clock = 0, air = 0, about = null, sideOpen = false;
  const nameOf = s => s.bench ? 'build-' + ASSEMBLE.toName(bench.result.options) : s.configs ? 'config-' + configs.name : s.id;
  const user = {yaw: 0, pitch: 0, zoom: 1, x: 0, z: 0}, cam = {}, size = {w: 1, h: 1};
  let target = null, dirty = true;
  const stepAt = () => { let k = 0; while (k < starts.length - 1 && t >= starts[k + 1]) k++; return k; };
  const span = k => (starts[k + 1] === undefined ? end : starts[k + 1]) - starts[k];
  /* A step lasts at least as long as its caption needs to be read: the picture then goes slower. */
  const pace = k => Math.min(1.25, span(k) / (1.5 + T(story.steps[k].say).length * .055));

  /* ---- camera ---- */
  function goal() {
    const tall = size.w / size.h < 1, [x0, x1, z0, z1] = story.box;
    const yaw = tall ? -1.25 : .3, pitch = tall ? .95 : story.id === 'worker' ? .6 : .74;
    let c = {x: (x0 + x1) / 2, z: (z0 + z1) / 2};
    const pts = [];
    for (const x of [x0, x1]) for (const z of [z0, z1]) for (const y of [0, 3.6]) pts.push([x, y, z]);
    const cardW = !$('side').hidden && !narrow.matches ? $('side').offsetWidth + 16 : 0;
    let dist = 12, shift = {x: 0, y: 0};
    for (let i = 0; i < 90; i++) {
      scene.aim({...c, dist, yaw, pitch});
      const q = pts.map(scene.project), a = Math.min(...q.map(p => p.x)), b = Math.max(...q.map(p => p.x)), u = Math.min(...q.map(p => p.y)), v = Math.max(...q.map(p => p.y));
      shift = {x: (a + b) / 2 - (size.w - cardW) / 2, y: (u + v) / 2 - size.h / 2 - 4};
      if (b - a < (size.w - cardW) * .97 && v - u < size.h * .9) break;
      dist *= 1.035;
    }
    return {x: c.x + user.x, z: c.z + user.z, dist: dist * user.zoom, yaw: yaw + user.yaw, pitch: Math.max(.25, Math.min(1.45, pitch + user.pitch)), offx: shift.x, offy: shift.y};
  }
  const retarget = () => { target = goal(); if (cam.x === undefined) Object.assign(cam, target); dirty = true; };
  function moveCamera(dt) {
    let far = 0; const k = still.matches ? 1 : 1 - Math.exp(-dt * 3.2);
    for (const key in target) { const d = target[key] - cam[key]; cam[key] += d * k; far = Math.max(far, Math.abs(d)); }
    scene.aim(cam); return far > .02;
  }

  /* ---- labels ---- */
  const labels = {};
  for (const id in SITES) {
    const b = el('button', 'label'); b.type = 'button'; b.tabIndex = -1; b.append(el('span'));
    b.addEventListener('click', () => openAbout(id)); $('labels').append(b); labels[id] = b;
  }
  function bar(parts) { const b = el('div', 'bar'); for (const p of parts) b.append(el('i', p.state)); return b; }
  function nameLabels() {
    for (const id in labels) {
      const s = labels[id].firstChild; s.textContent = T(PLACE_TEXT[id][0]);
      if (progress.sites[id]) s.append(bar(progress.sites[id]));
    }
    dirty = true;
  }
  function placeLabels() {
    const step = story.steps[stepAt()], taken = [], stage = $('stage').getBoundingClientRect();
    for (const id of ['side', 'about', 'note']) if (!$(id).hidden) { const r = $(id).getBoundingClientRect(); taken.push([r.left - stage.left, r.top - stage.top, r.right - stage.left, r.bottom - stage.top]); }
    for (const id of [...step.hot, ...story.show.filter(i => !step.hot.includes(i)), ...Object.keys(labels).filter(i => !story.show.includes(i))]) {
      const b = labels[id], q = scene.project(SITES[id].at), hot = step.hot.includes(id), w = b.offsetWidth, h = b.offsetHeight;
      b.classList.toggle('hot', hot);
      let x = q.x - w / 2, y = q.y - h / 2;
      if (hot && q.x > -60 && q.x < size.w + 60) { x = Math.max(4, Math.min(size.w - w - 4, x)); y = Math.max(-4, y); }
      const box = [x, y + 7, x + w, y + h - 7];
      const show = story.show.includes(id) && x >= 0 && x + w <= size.w && box[1] >= 0 && box[3] <= size.h && !taken.some(r => box[0] < r[2] + 3 && box[2] > r[0] - 3 && box[1] < r[3] + 3 && box[3] > r[1] - 3);
      if (show) taken.push(box);
      b.style.visibility = show ? 'visible' : 'hidden';
      b.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
    }
  }

  /* ---- cards ---- */
  function partList(parts) {
    const ul = el('ul', 'parts');
    for (const p of parts) {
      const li = el('li', p.state); li.append(el('i'), el('span', '', T(p.n)));
      const small = el('small', '', T(STATE_TEXT[p.state]) + (p.v ? ', ' + p.v : '') + (p.pr ? ' ' : ''));
      if (p.pr) { const [repo, n] = p.pr.split('#'), a = el('a', '', '#' + n); a.href = `https://github.com/${repo}/pull/${n}`; a.target = '_blank'; a.rel = 'noopener'; small.append(a); }
      li.append(small); ul.append(li);
    }
    return ul;
  }
  let lock = 'openssl3';
  function openAbout(id) {
    about = id; const c = $('about'); c.replaceChildren(el('h2', '', T(PLACE_TEXT[id][0])), el('p', '', T(PLACE_TEXT[id][1])));
    if (progress.sites[id]) c.append(partList(progress.sites[id]));
    if (id === 'tls' && !story.bench) {
      const row = el('div', 'locks');
      for (const m in TLS_FACTS.modules) { const x = el('button', 'btn', TLS_FACTS.modules[m].lib); x.type = 'button'; x.setAttribute('aria-pressed', String(m === lock)); x.addEventListener('click', () => { lock = m; scene.setLock(m); openAbout('tls'); }); row.append(x); }
      c.append(row);
    }
    const b = el('button', 'btn', T('Close')); b.type = 'button'; b.id = 'close'; b.addEventListener('click', closeAbout); c.append(b);
    if (narrow.matches) { sideOpen = false; drawSide(); }
    c.hidden = false; b.focus({preventScroll: true}); dirty = true;
  }
  function closeAbout() { about = null; $('about').hidden = true; dirty = true; $('view').focus({preventScroll: true}); }
  let live = null;          /* the last numbers of the flow */
  function sideTitle() { return story.wire ? T('On the wire') : story.id === 'site' ? T('What is ready') : story.flow ? T('Numbers') : ''; }
  function drawSide() {
    const c = $('side'), title = sideTitle(); $('sideBtn').hidden = !title; $('sideBtn').textContent = title; $('sideBtn').setAttribute('aria-expanded', String(sideOpen));
    c.hidden = !title || (narrow.matches && !sideOpen);
    c.replaceChildren(el('h2', '', title));
    if (story.wire) {
      const w = WIRE[story.wire];
      c.append(el('pre', '', w.text ? w.text.trimEnd() : w.hex), el('p', '', T(w.note)), el('h2', '', T('In the common table')));
      const dl = el('dl'); for (const [k, v] of FIELDS) dl.append(el('dt', '', k), el('dd', '', v)); c.append(dl);
    } else if (story.id === 'site') {
      const all = Object.values(progress.sites).flat(), ul = el('ul', 'key');
      for (const s of ['release', 'merged', 'open', 'trial', 'plan']) { const n = all.filter(p => p.state === s).length; if (!n) continue; const li = el('li'), i = el('i', s); li.append(i, el('span', '', T(STATE_TEXT[s])), el('b', '', String(n))); ul.append(li); }
      c.append(ul, el('p', '', T('Release {v}, state of {d}', {v: progress.release, d: progress.at})));
      const all2 = el('div', 'key'); for (const id of story.show) { const b = el('button', 'btn', T(PLACE_TEXT[id][0])); b.type = 'button'; b.addEventListener('click', () => openAbout(id)); all2.append(b); } c.append(all2);
    } else if (story.flow) {
      c.id = 'side'; const box = el('div'); box.id = 'flow'; const dl = el('dl');
      const n = live || {rate: 0, act: 0, idle: 0, run: 0, free: 0};
      for (const [k, v] of [['Requests in a second', Math.round(n.rate)], ['Connections with a request', n.act], ['Quiet connections', n.idle], ['Processes at work', Math.max(0, n.run - n.free)], ['Processes ready', n.free]]) { const d = el('dd', '', String(v)); dl.append(el('dt', '', T(k)), d); }
      box.append(dl, el('p', '', T('All of them came by HTTP/1. HTTP/2 and HTTP/3 are in no release and have no counters yet, so their roads stay empty.')));
      box.append(el('p', '', T(onLive ? 'Live, from this server.' : 'A recording of two minutes from a test server with a made load.')));
      c.append(box);
    }
    dirty = true;
  }
  $('sideBtn').addEventListener('click', () => { sideOpen = !sideOpen; if (sideOpen && about) closeAbout(); drawSide(); });

  /* ---- the bench ---- */
  const sitesOf = r => ({tls: r.lock ? 'later' : 'plot', h1: 'later', h2: r.options.h2 ? 'later' : 'plot', h3: 'plot', quic: 'plot', table: 'later', core: 'later', warm: 'now'});
  function build(r) {
    if (!story.bench) return;
    sim = ASSEMBLE.way(r); end = sim.end; t = 0; scene.load(sim); story.steps[0].hot = r.open ? [r.speaks] : ['tls'];
    scene.setLock(r.options.build === 'files' && r.lock ? 'openssl3' : null); panel(); dirty = true; if (still.matches) t = r.open ? 5.2 : 2.6;
    PROTOCOL.address(nameOf(story));
  }
  const bench = createBench({box: $('bench'), start: PROTOCOL.wanted().options, T, houses, changed: build});

  /* ---- the configurations of frameworks: a flat picture instead of the island ---- */
  const configs = createConfigs({box: $('configs'), picture: () => story.configs && $('flat'), list: frameworks, start: CONFIGS.fromName(PROTOCOL.wanted().config || '', frameworks), T, calm: still.matches, changed: () => PROTOCOL.address(nameOf(story))});

  /* ---- live numbers ---- */
  /* With #live in the address the page reads "metrics" beside itself (see README.md). Otherwise it plays the recording. */
  const onLive = location.hash === '#live';
  const speed = createSpeed({button: $('speed'), t: T}); if (onLive) speed.enable(false);     /* live numbers come in their own time */
  let last = null, asked = -9, owed = 0;
  async function readLive() {
    try { const r = await fetch('metrics', {cache: 'no-store'}), v = r.ok ? METRICS.parse(await r.text()) : null; if (!v) throw new Error('no metrics'); feed([performance.now() / 1000, v]); }
    catch (e) { live = null; last = null; console.warn(e); drawSide(); }
  }
  function feed(now) { if (last) live = {...now[1], rate: METRICS.rate(last, now)}; last = now; if (story.flow) drawSide(); }
  function runFlow(dt) {
    if (onLive) { if (clock - asked >= 1) { asked = clock; readLive(); } }
    else {
      t = t % (sample.samples.length - 1); const k = Math.floor(t);
      if (k !== asked) { asked = k; const s = sample.samples; last = k ? s[k - 1] : null; if (k) feed(s[k]); }
    }
    owed += (live ? live.rate : 0) / METRICS.EACH * dt;
    while (owed >= 1) { owed--; scene.born(clock - Math.random() * .08); }
  }

  /* ---- panel ---- */
  const tabs = STORIES.map(s => { const b = el('button', 'tab'); b.type = 'button'; b.addEventListener('click', () => open(s, true)); $('tabs').append(b); return b; });
  let segments = [], drawn = -1;
  function open(s, run) {
    const left = story; story = s; document.body.classList.toggle('build', !!(s.bench || s.configs)); document.body.classList.toggle('configs', !!s.configs); $('flat').hidden = !s.configs; if (left.bench && !s.bench) scene.setLock(lock); sideOpen = false; about = null; $('about').hidden = true; Object.assign(user, {yaw: 0, pitch: 0, zoom: 1, x: 0, z: 0});
    sim = s.flow ? scene.flow() : s.sim(); scene.load(sim);
    end = s.flow ? sample.samples.length - 1 : s.until ? s.until(sim.ev) : sim.end;
    starts = s.steps.map(x => Math.max(0, x.at(sim.ev || {})));
    t = 0; owed = 0; asked = -9; last = live = null; playing = run && !still.matches;
    tabs.forEach((b, i) => b.setAttribute('aria-pressed', String(STORIES[i] === s)));
    const on = tabs[STORIES.indexOf(s)], nav = $('tabs'); nav.scrollLeft = on.offsetLeft - nav.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2;
    segments = s.steps.length < 2 ? [] : s.steps.map((x, k) => { const b = el('button'); b.type = 'button'; const i = el('i'), f = el('b'); i.append(f); b.append(i); b.addEventListener('click', () => go(k, playing)); return {b, f}; });
    $('segments').replaceChildren(...segments.map(x => x.b)); $('prev').hidden = $('next').hidden = !segments.length;
    if (still.matches && !s.flow) t = Math.min(end, starts[0] + .5);
    drawn = -1; if (s.bench) build(bench.result); if (s.configs) configs.relabel(); drawSide(); panel(); retarget(); if (!onLive) PROTOCOL.address(nameOf(s));
  }
  function go(k, run) { if (k < 0 || k >= starts.length) return; t = starts[k] + (run ? 0 : Math.min(.6, span(k) / 2)); playing = run; panel(); dirty = true; }
  function panel() {
    const k = stepAt(), over = t >= end && !story.loop && !story.flow; drawn = k;
    $('say').textContent = T(story.steps[k].say, {n: METRICS.EACH});
    segments.forEach((g, i) => { g.b.setAttribute('aria-label', T('Step {k} of {n}', {k: i + 1, n: starts.length})); if (i === k) g.b.setAttribute('aria-current', 'step'); else g.b.removeAttribute('aria-current'); });
    $('prev').disabled = k === 0; $('next').disabled = k === starts.length - 1;
    $('playIcon').setAttribute('d', over ? 'M12 5V1L6 6.500l6 5.500V8a5 5 0 11-5 5H4a8 8 0 108-8z' : playing ? 'M7 5h4v14H7zM13 5h4v14h-4z' : 'M7 5l12 7-12 7z');
    $('play').setAttribute('aria-label', T(over ? 'Again' : playing ? 'Pause' : 'Play'));
    const nxt = STORIES[(STORIES.indexOf(story) + 1) % STORIES.length];
    $('nextStory').hidden = !over; $('nextStory').textContent = T('Next: {s}', {s: T(nxt.n)});
    $('note').textContent = story.bench ? T(bench.result.options.build === 'release' ? 'The released server' : 'A draft, in no release') : T(story.view === 'today' ? 'The real state of {d}' : 'How it is meant to be. What is ready: see "{s}"', {d: progress.at, s: T(STORIES.find(x => x.id === 'site').n)});
  }
  function toggle() { if (t >= end && !story.loop && !story.flow) { t = 0; playing = true; } else playing = !playing; panel(); dirty = true; }
  $('play').addEventListener('click', toggle);
  $('prev').addEventListener('click', () => go(stepAt() - 1, false));
  $('next').addEventListener('click', () => go(stepAt() + 1, false));
  $('nextStory').addEventListener('click', () => open(STORIES[(STORIES.indexOf(story) + 1) % STORIES.length], true));
  document.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest('select,.desk')) return;
    if (e.key === ' ' && !e.target.closest('button,a')) { e.preventDefault(); toggle(); }
    else if (e.key === 'ArrowLeft') go(stepAt() - 1, false);
    else if (e.key === 'ArrowRight') go(stepAt() + 1, false);
    else if (e.key >= '1' && e.key <= String(STORIES.length)) open(STORIES[+e.key - 1], true);
    else if (e.key === 'Escape') { if (about) closeAbout(); else if (sideOpen) { sideOpen = false; drawSide(); $('sideBtn').focus(); } }
  });

  /* ---- drag, wheel, pinch ---- */
  const canvas = $('view'), fingers = new Map(); let pinch = 0;
  const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  const zoomBy = f => { user.zoom = Math.max(.35, Math.min(1.8, user.zoom * f)); retarget(); };
  canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); fingers.set(e.pointerId, {x: e.clientX, y: e.clientY}); if (fingers.size === 2) pinch = spread(); });
  canvas.addEventListener('pointermove', e => {
    const f = fingers.get(e.pointerId); if (!f) return;
    const dx = e.clientX - f.x, dy = e.clientY - f.y; f.x = e.clientX; f.y = e.clientY;
    if (fingers.size === 2) { const s = spread(); if (pinch > 0 && s > 0) zoomBy(pinch / s); pinch = s; }
    else if (e.shiftKey || user.zoom < .8 && !e.altKey) { const k = cam.dist / size.h * .55, a = cam.yaw; user.x -= (Math.cos(a) * dx + Math.sin(a) * dy * 1.3) * k; user.z -= (-Math.sin(a) * dx + Math.cos(a) * dy * 1.3) * k; user.x = Math.max(-18, Math.min(18, user.x)); user.z = Math.max(-9, Math.min(9, user.z)); retarget(); }
    else { user.yaw -= dx * .005; user.pitch += dy * .004; user.pitch = Math.max(-.6, Math.min(.6, user.pitch)); retarget(); }
  });
  for (const n of ['pointerup', 'pointercancel']) canvas.addEventListener(n, e => fingers.delete(e.pointerId));
  canvas.addEventListener('wheel', e => { e.preventDefault(); zoomBy(Math.exp(e.deltaY * .0012)); }, {passive: false});
  canvas.addEventListener('dblclick', () => { Object.assign(user, {yaw: 0, pitch: 0, zoom: 1, x: 0, z: 0}); retarget(); });

  /* ---- size, theme, language ---- */
  new ResizeObserver(() => { const r = $('stage').getBoundingClientRect(); if (!r.width || !r.height) return; size.w = r.width; size.h = r.height; scene.resize(size.w, size.h); if (target) { drawSide(); retarget(); frame(0); } }).observe($('stage'));
  narrow.addEventListener('change', () => { drawSide(); retarget(); });
  const theme = () => { scene.setTheme(isDark()); dirty = true; };
  darkQuery.addEventListener('change', theme); new MutationObserver(theme).observe(root, {attributes: true, attributeFilter: ['data-theme']});
  function words() { tabs.forEach((b, i) => { b.textContent = T(STORIES[i].n); }); nameLabels(); speed.relabel(); bench.relabel(); configs.relabel(); if (sim) { drawSide(); panel(); if (about) openAbout(about); retarget(); } }
  I18N.on(words);

  /* ---- the clock ---- */
  function frame(dt) {
    if (playing) {
      const d = speed.scale(dt); clock += d; air += dt;
      if (story.flow) { t += d; runFlow(d); }
      else if (t < end) { t = Math.min(end, t + d * (story.loop ? 1 : pace(stepAt()))); if (story.loop && t >= end) t = 0; if (t >= end) { playing = false; panel(); } }
    }
    if (stepAt() !== drawn) panel();
    const k = stepAt(); segments.forEach((g, i) => { g.f.style.width = (i < k ? 100 : i > k ? 0 : Math.min(100, (t - starts[k]) / span(k) * 100)) + '%'; });
    const moving = moveCamera(dt);
    if (playing || moving || dirty) { dirty = false; scene.update(t, clock, {air, today: story.view === 'today', sites: story.bench && sitesOf(bench.result), calm: still.matches}); placeLabels(); scene.render(); if (moving) dirty = true; }
  }
  const r = $('stage').getBoundingClientRect(); size.w = r.width; size.h = r.height; scene.resize(size.w, size.h);
  scene.setTheme(isDark()); words(); open(PROTOCOL.wanted().story, true);
  addEventListener('hashchange', () => { const w = PROTOCOL.wanted(); const c = CONFIGS.fromName(w.config || '', frameworks); if (w.options) bench.set(w.options); if (c) configs.set(c); if (w.story !== story) open(w.story, true); });
  if (document.fonts) document.fonts.ready.then(() => { dirty = true; });
  let before = 0, held = false;
  function loop(now) { if (held) return; const dt = Math.min(.1, (now - before) / 1000 || 0); before = now; frame(dt); requestAnimationFrame(loop); }
  requestAnimationFrame(loop);
  /* For the tests: stop the clock and draw one chosen moment. */
  window.PAGE = {bench, configs, hold: () => { held = true; }, run: dt => { frame(dt); return t; }, open: id => open(STORIES.find(s => s.id === id), true), show: (id, at) => { open(STORIES.find(s => s.id === id), false); t = Math.min(end, at); dirty = true; for (let i = 0; i < 60; i++) moveCamera(1); if (story.flow) { playing = true; for (let i = 0; i < 90; i++) { clock += .1; runFlow(.1); } } frame(0); return {step: stepAt(), end, starts}; }, stories: STORIES.map(s => s.id)};
})();
