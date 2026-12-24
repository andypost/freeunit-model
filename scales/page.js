'use strict';
/* The panel, the worker, the languages and the camera. */
(async function () {
  const $ = id => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const still = matchMedia('(prefers-reduced-motion: reduce)');

  /* ---- languages: the English string is the key, lang/<code>.json holds {English: translation} ---- */
  let words = {}, code = 'en', langs = {en: 'English'};
  const T = (s, v) => (words[s] || s).replace(/\{(\w+)\}/g, (m, k) => v && k in v ? v[k] : m);
  const getJson = async f => { const r = await fetch(f); if (!r.ok) throw new Error(f + ': ' + r.status); return r.json(); };
  async function setLang(c) {
    if (c !== 'en') { try { words = await getJson('lang/' + c + '.json'); } catch (e) { console.warn(e); c = 'en'; } }
    if (c === 'en') words = {};
    code = c; document.documentElement.lang = c; $('lang').value = c;
    document.title = T('The Weighmaster');
    for (const e of document.querySelectorAll('[data-t]')) { if (!e.dataset.k) e.dataset.k = e.textContent; e.textContent = T(e.dataset.k); }
    for (const e of document.querySelectorAll('[data-a]')) e.setAttribute('aria-label', T(e.dataset.a));
  }

  /* ---- what stands in the lists ---- */
  const METRICS = {
    server_us: 'server CPU time per request, microseconds', s_instructions: 'server instructions per request', s_cycles: 'server cycles per request',
    rps: 'requests per second', p50_ms: 'typical response time, ms', p99_ms: 'slowest 1 % response time, ms', router_us: 'router CPU time per request, microseconds',
    db_us: 'database CPU time per request, microseconds'
  };
  const measure = m => METRICS[m] ? T(METRICS[m]) : m;
  const VERDICT = {
    CLAIM: 'There is a difference', 'NO CLAIM': 'Nothing can be claimed', NOISY: 'The scales are noisy', INVALID: 'Not weighed: the run is spoiled',
    'NO DATA': 'Not weighed: no data', 'NO NULL GATE': 'Not weighed: the scales were not checked', PASS: 'The scales are fine'
  };
  const own = () => $('choice').value === 'own';
  function fillChoices() {
    const was = $('choice').value || 'fpm', prim = $('primary').value || 'server_us';
    $('choice').textContent = ''; $('primary').textContent = '';
    for (const [id, s] of Object.entries(SAMPLES)) { const o = el('option', '', s.date ? T(s.name) + ', ' + s.date : T(s.name)); o.value = id; $('choice').append(o); }
    const o = el('option', '', T('My own results.tsv')); o.value = 'own'; $('choice').append(o);
    for (const m in METRICS) { const o = el('option', '', measure(m)); o.value = m; $('primary').append(o); }
    $('choice').value = was; $('primary').value = prim; about();
  }
  function about() {
    const id = $('choice').value, s = SAMPLES[id];
    $('own').hidden = id !== 'own';
    $('about').textContent = id === 'own' ? T('The columns: {cols}', {cols: 'job phase side rev cell block slot metric value'}) :
      id === 'prank' ? T('The Changeling made two results of B in an honest run better by 10 %. A plain average now shows that B wins.') :
      T('A: {a}. B: {b}. Machine: {m}.', {a: T(s.a), b: T(s.b), m: T(s.machine)});
  }

  /* ---- the town; without WebGL the panel still works ---- */
  let world = null, scales = null, S = null;
  try { world = createWorld($('view')); scales = buildScales(world); S = stateAt(STORIES[0], 0, 0); world.setTheme(true); world.setHoliday(true); }
  catch (e) { console.warn(e); world = null; $('stage').hidden = true; $('app').style.display = 'block'; document.body.style.overflow = document.documentElement.style.overflow = 'auto'; document.body.style.height = document.documentElement.style.height = 'auto'; }

  /* ---- the check, in a worker ---- */
  const cache = {};
  const bytes = async f => cache[f] || (cache[f] = await fetch(f).then(async r => { if (!r.ok) throw new Error(f + ': ' + r.status); return new Uint8Array(await r.arrayBuffer()); }));
  const inSandbox = msg => new Promise((ok, no) => {
    const w = new Worker('worker.js');
    const end = (f, x) => { clearTimeout(timer); w.terminate(); f(x); };
    const timer = setTimeout(() => end(no, {key: 'The check ran longer than 10 seconds, the sandbox is closed.'}), 10000);
    w.onmessage = ({data}) => end(ok, {out: JSON.parse(data.json), ms: data.ms});
    w.onerror = e => { e.preventDefault(); end(no, {key: 'The sandbox failed: {why}', v: {why: e.message || '?'}}); };
    w.postMessage(msg);
  });
  const ERRORS = {
    header: 'Line 1: wrong header. The first line must hold these nine names, separated by tabs: {cols}', fields: 'Line {n}: {x} fields, 9 are needed.',
    phase: 'Line {n}: the phase must be null, ab or build, not "{x}".', side: 'Line {n}: the side must be A or B, not "{x}".',
    block: 'Line {n}: the block must be a whole number, not "{x}".', slot: 'Line {n}: the slot must be a whole number up to 999, not "{x}".',
    value: 'Line {n}: the value must be a number, not "{x}".', empty: 'There are no data lines under the header.', big: 'Too large: the limit is {x} lines.',
    utf8: 'The file is not text.'
  };
  let expected = {}, run = null, busy = false, failure = null;

  /* ---- the result ---- */
  /* the program gives its numbers as text with a point; here they get the marks of the chosen language */
  const num = s => String(s).replace(/, /g, code === 'en' ? ', ' : '; ').replace(/\d+(\.\d+)?/g, x => { const d = (x.split('.')[1] || '').length; return Number(x).toLocaleString(code, {minimumFractionDigits: d, maximumFractionDigits: d}); });
  const pct = x => (x > 0 ? '+' : '') + x + ' %';
  const primaryRows = (phase) => run.out.results.filter(r => r.phase === phase && r.metric === run.primary);
  function plain(r) {
    const n = {n: r.delta_pct === null ? '' : num(Math.abs(r.delta_pct).toFixed(2)), band: num(r.s.band), limit: num(run.out.limit)};
    if (r.verdict === 'CLAIM') return T(r.delta_pct > 0 ? 'The difference is larger than the noise of the scales. B shows {n} % more than A.' : 'The difference is larger than the noise of the scales. B shows {n} % less than A.', n);
    if (r.verdict === 'NO CLAIM') return Math.abs(r.delta_pct) <= r.null_band_pct ? T('The difference is smaller than the noise of the scales, so nothing can be claimed.') :
      T('The difference is larger than the noise, but the results do not agree with each other, so nothing can be claimed.');
    if (r.verdict === 'NOISY') return T('Even A against a copy of A wobbles by up to {band} %, more than the limit of {limit} %. Nothing can be claimed; the run must be repeated on a quiet machine.', n);
    if (r.verdict === 'INVALID') return T('Some requests failed or the server raised an alert, so the numbers cannot be trusted.') + ' ' + spoiled(r);
    if (r.verdict === 'NO NULL GATE') return T('There is no check of A against a copy of A for this measure, so nothing can be claimed.');
    return T('There is nothing to compare: a side is missing or A is zero.');
  }
  const spoiled = r => r.invalid ? T('Bad cells: {k}. First: side {side}, block {block}, slot {slot}, {what} = {value}.', {k: r.invalid.cells, side: r.invalid.side, block: r.invalid.block, slot: r.invalid.slot, what: r.invalid.metric, value: r.invalid.value}) : '';
  function drawing(r) {
    const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
    const add = (tag, at, text) => { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); if (text !== undefined) e.textContent = text; svg.append(e); return e; };
    const d = r.delta_pct, band = r.null_band_pct;
    const max = Math.max(Math.abs(d), band, Math.abs(r.ci_low || 0), Math.abs(r.ci_high || 0), 1e-9) * 1.2, x = v => 180 + v / max * 165;
    svg.setAttribute('viewBox', '0 0 360 92'); svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', T('Noise band from −{band} % to +{band} %, difference {d} %.', {band: num(r.s.band), d: num(r.s.d)}));
    add('text', {x: 180, y: 13, 'text-anchor': 'middle'}, T('noise band ±{band} %', {band: num(r.s.band)}));
    add('rect', {x: x(-band), y: 22, width: Math.max(2, x(band) - x(-band)), height: 34, rx: 4, fill: r.verdict === 'NOISY' ? '#e8742c' : '#17c7a8', opacity: .45});
    add('line', {x1: 8, x2: 352, y1: 39, y2: 39, stroke: '#a9c5bd', 'stroke-width': 1});
    add('line', {x1: 180, x2: 180, y1: 18, y2: 60, stroke: '#f4efe2', 'stroke-width': 1, 'stroke-dasharray': '3 3'});
    add('text', {x: 180, y: 72, 'text-anchor': 'middle'}, '0');
    if (r.ci_low !== null) add('path', {d: `M${x(r.ci_low)} 32V46M${x(r.ci_low)} 39H${x(r.ci_high)}M${x(r.ci_high)} 32V46`, stroke: '#f4efe2', 'stroke-width': 2, fill: 'none'});
    add('circle', {cx: x(d), cy: 39, r: 7, fill: '#ffc861', stroke: '#2a1a02', 'stroke-width': 2});
    add('text', {x: Math.max(48, Math.min(312, x(d))), y: 88, 'text-anchor': 'middle'}, T('difference {d} %', {d: num(r.s.d)}));
    return svg;
  }
  function numbers(r) {
    const dl = el('dl');
    const add = (k, v) => dl.append(el('dt', '', k), el('dd', '', v));
    add(T('A'), num(r.s.a)); add(T('B'), num(r.s.b));
    add(T('Difference, B against A'), r.delta_pct === null ? T('none') : num(r.s.d) + ' %');
    add(T('Noise band'), r.null_band_pct === null ? T('none') : '±' + num(r.s.band) + ' %');
    add(T('Confidence interval, 95 %'), r.ci_low === null ? T('none') : num(r.s.ci) + ' %');
    add(T('Pairs that agree'), T('{a} of {b}', {a: r.cells_agree, b: r.cells_total}));
    return dl;
  }
  function gaveAway(r) {
    const box = el('div', 'note'), naive = (r.b_mean - r.a_mean) / r.a_mean * 100;
    box.append(el('h2', '', T('What gave the prank away')));
    box.append(el('p', '', T('A plain average says: B is {n} % cheaper, {k} times the noise band.', {n: num(Math.abs(naive).toFixed(2)), k: Math.round(Math.abs(naive) / r.null_band_pct)})));
    box.append(el('p', '', T('But neighbouring results of A and B agree with that only in {a} pairs of {b}. A claim needs at least {need}.', {a: r.cells_agree, b: r.cells_total, need: Math.ceil(r.cells_total * 3 / 4)})));
    if (r.ci_low < 0 && r.ci_high > 0) box.append(el('p', '', T('And the confidence interval {ci} % includes zero: the win comes from two results only, the rest do not repeat it.', {ci: num(r.s.ci)})));
    box.append(el('p', '', T('An honest limit: if all of B, or even one whole series, is sweetened evenly, this method is fooled. In the archive, making one series of B 3 % better turned {f} of {n} runs without a claim into runs with a claim.', {f: 13, n: 111})));
    return box;
  }
  function card(r, nul) {
    const box = el('div', 'card');
    box.append(el('h2', '', T('Cell: {name}', {name: r.cell})), el('p', 'small', measure(r.metric)));
    if (/_us$|^s_/.test(r.metric)) box.append(el('p', 'small', T('A smaller number is better here: the server needs less for one request.')));
    box.append(el('p', 'verdict' + (r.verdict === 'CLAIM' ? ' claim' : r.verdict === 'NO CLAIM' || r.verdict === 'PASS' ? '' : ' bad'), T(VERDICT[r.verdict])));
    const spoilt = nul && nul.verdict === 'INVALID' && r.verdict === 'NO NULL GATE';
    box.append(el('p', 'plain', spoilt ? T('A request failed while the scales were being checked, so nothing can be claimed from this run.') + ' ' + spoiled(nul) : plain(r)), numbers(r));
    if (r.delta_pct !== null && r.null_band_pct !== null && r.verdict !== 'INVALID') box.append(drawing(r));
    if (run.id === 'prank' && r.verdict !== 'CLAIM') box.append(gaveAway(r));
    return box;
  }
  function nullCard(r, open) {
    const d = el('details'); d.open = open;
    d.append(el('summary', '', T('Check of the scales, A against a copy of A: {v}', {v: T(VERDICT[r.verdict])})));
    const p = r.verdict === 'PASS' ? T('The copy differs from A by {d} %. The noise band is ±{band} %, the limit is {limit} %.', {d: num(r.s.d), band: num(r.s.band), limit: num(run.out.limit)}) : plain(r);
    d.append(el('p', 'plain', measure(r.metric) + ' (' + r.cell + '). ' + p), numbers(r));
    return d;
  }
  function render() {
    const R = $('result'); R.textContent = '';
    if (!run || !run.shown) return;
    const nul = primaryRows('null'), ab = run.only ? [] : run.out.results.filter(r => r.phase !== 'null' && r.metric === run.primary);
    if (!nul.length && !ab.length) R.append(el('p', 'card', T(run.only ? 'This run has no check of the scales for the primary measure.' : 'This run has no lines for the primary measure "{m}".', {m: run.primary})));
    for (const r of ab) R.append(card(r, nul.find(n => n.cell === r.cell)));
    for (const r of nul) R.append(nullCard(r, run.only));
    if (!run.only) {
      const others = run.out.results.filter(r => r.metric !== run.primary);
      if (others.length) {
        const d = el('details'); d.append(el('summary', '', T('Other measures: {n}', {n: others.length})));
        for (const r of others) {
          const row = el('div', 'row');
          row.append(el('code', '', r.metric), ' ' + (METRICS[r.metric] ? measure(r.metric) : ''), el('div', '', T(r.phase === 'null' ? 'Check of the scales' : 'A against B') + ', ' + r.cell + ': ' + T(VERDICT[r.verdict])),
            el('div', 'small', T('A {a}, B {b}, difference {d} %, band {band}, pairs {p}', {a: num(r.s.a), b: num(r.s.b), d: num(r.s.d), band: num(r.s.band), p: r.cells_agree + '/' + r.cells_total})));
          d.append(row);
        }
        R.append(d);
      }
      if (run.out.sizes.length) {
        const d = el('details'); d.append(el('summary', '', T('Function sizes: {n}', {n: run.out.sizes.length})));
        for (const s of run.out.sizes) d.append(el('div', 'row', T('{name}: {a} → {b} bytes', {name: s.cell, a: s.a, b: s.b})));
        R.append(d);
      }
    }
  }
  function slip() {
    $('slip').hidden = !(run && run.shown);
    if ($('slip').hidden) return;
    $('number').textContent = run.slip.number;
    const known = SAMPLES[run.id];
    $('proof').textContent = (known ? T(expected[run.id] === run.slip.number ? 'The number matches the one the same check gave outside the browser.' : 'The number does not match the control one, do not trust the result.') : T('The same file and settings give the same number on any machine.')) +
      ' ' + T('The check itself took {n} ms; the weighing on screen only shows the finished result.', {n: Math.max(1, Math.round(run.ms))});
  }
  function headWords() {
    if (!run) return T('The scales are empty.');
    if (!run.shown) return '';
    const rows = run.only ? primaryRows('null') : run.out.results.filter(r => r.phase !== 'null' && r.metric === run.primary);
    return rows.length ? rows.map(r => r.cell + ': ' + T(VERDICT[r.verdict])).join('. ') + '.' : T('Not weighed: no data');
  }

  /* ---- the weighing ---- */
  function bar(q) { $('bar').firstChild.style.width = q * 100 + '%'; $('bar').setAttribute('aria-valuenow', Math.round(q * 100)); }
  function controls() {
    for (const id of ['choice', 'weigh', 'check', 'text', 'pick', 'file', 'primary', 'limit']) $(id).disabled = busy;
    $('skip').hidden = !(busy && run && run.plan);
  }
  function reset() { run = null; failure = null; bar(0); $('error').textContent = ''; render(); slip(); $('now').textContent = headWords(); if (scales) scales.draw(null, 0, 0); controls(); }
  /* ---- the journal of checks in this browser: verdicts and numbers, never the pasted file ---- */
  const journal = Store.panel($('journal'), {by: 'weighmaster', T, lang: () => code, describe: r => (Object.hasOwn(SAMPLES, r.data.what) ? T(SAMPLES[r.data.what].name) : T('My own results.tsv')) +
    (r.data.scalesOnly ? ', ' + T('Check of the scales') : '') + ': ' + T(Object.hasOwn(VERDICT, r.data.verdict) ? VERDICT[r.data.verdict] : 'Not weighed: no data')});
  function note() {
    const r = (run.only ? primaryRows('null') : run.out.results.filter(r => r.phase !== 'null' && r.metric === run.primary))[0];
    const n = {}; if (r) for (const [k, v] of [['difference', r.delta_pct], ['band', r.null_band_pct]]) if (typeof v === 'number') n[k] = v;
    journal.add({what: run.id, number: run.slip.number, measure: run.primary.slice(0, 60), verdict: r ? r.verdict : 'NO DATA', scalesOnly: !!run.only, ...n});
  }
  function finish() {
    run.t = run.plan ? run.plan.length : 0; run.shown = true; busy = false; bar(1); render(); slip(); controls(); $('now').textContent = headWords(); note();
  }
  async function start(only) {
    if (busy) return;
    reset(); busy = true; controls();
    const id = $('choice').value;
    try {
      let tsv, primary, limit;
      if (id === 'own') {
        if (!$('text').value.trim()) throw {key: 'Paste the text of results.tsv or choose a file first.'};
        limit = Number($('limit').value);
        if ($('limit').value === '' || !(limit >= 0)) throw {key: 'The limit must be a number, 0 or more.'};
        if ($('text').value.length > 5e6) throw {key: 'The text is too large: the limit is 5 million characters.'};
        tsv = new TextEncoder().encode($('text').value); primary = $('primary').value;
      } else {
        const s = SAMPLES[id], from = s.from ? SAMPLES[s.from] : s;
        tsv = await bytes(from.file); primary = from.primary; limit = from.limit;
        if (id === 'prank') tsv = new TextEncoder().encode(sweeten(new TextDecoder().decode(tsv)));
      }
      const wasm = await bytes('perf.wasm');
      $('now').textContent = T('Checking in the sandbox.');
      const {out, ms} = await inSandbox({wasm, tsv, primary, limit});
      if (out.error) throw {key: ERRORS[out.error.code], v: {n: out.error.line, x: out.error.detail, cols: 'job phase side rev cell block slot metric value'}};
      run = {id, only, primary, out, ms, slip: await receipt(wasm, tsv, primary, limit, out), t: 0, shown: false};
      const first = out.results.find(r => r.metric === primary && r.phase !== 'null') || out.results.find(r => r.metric === primary);
      if (first && world && !(only && !primaryRows('null').length)) run.plan = plan(out.results.find(r => r.phase === 'null' && r.metric === primary && r.cell === first.cell), first.phase === 'null' ? null : first, only);
      if (!run.plan || still.matches) return finish();
      controls(); user.zoom = 1; user.yaw = user.pitch = 0; say();
    } catch (e) {
      console.warn(e); busy = false; run = null; controls();
      failure = e.key ? e : {key: 'It did not work: {why}', v: {why: e.message}};
      $('error').textContent = T(failure.key, failure.v); $('now').textContent = T('Not weighed');
    }
  }
  const SAY = {walk: 'The Weighmaster walks to the scales.', load: 'He puts the loads on the pans.', null: 'First the scales are checked: A against a copy of A.', swap: 'He takes off the copy and puts B on.', ab: 'Now A against B.',
    nulBad: 'The check run is spoiled: the copy does not go on the pans.', abBad: 'The run is spoiled: B does not go on the pans.'};
  let said = '';
  function say() {
    const [stage] = stageAt(run.plan, run.t);
    const key = SAY[stage === 'null' && run.plan.nulBad ? 'nulBad' : (stage === 'ab' || stage === 'swap') && run.plan.abBad ? 'abBad' : stage];
    said = stage; $('now').textContent = T(key);
  }
  function step(dt) {
    if (!busy || !run || !run.plan) return;
    run.t += dt; bar(Math.min(1, run.t / run.plan.length));
    if (run.t >= run.plan.length) return finish();
    if (stageAt(run.plan, run.t)[0] !== said) say();
  }

  /* ---- start of the page ---- */
  try { langs = await getJson('lang/index.json'); expected = await getJson('expected.json'); } catch (e) { console.warn(e); }
  for (const c in langs) { const o = el('option', '', langs[c]); o.value = c; $('lang').append(o); }
  let wanted = null;
  try { wanted = sessionStorage.getItem('fu-lang') || localStorage.getItem('fu-lang'); } catch (e) { /* no storage */ }
  if (!langs[wanted]) wanted = (navigator.languages || [navigator.language]).map(l => l.slice(0, 2)).find(l => langs[l]) || 'en';
  try { sessionStorage.setItem('fu-lang', wanted); } catch (e) { /* no storage */ }
  await setLang(wanted); fillChoices(); reset(); journal.render();
  $('lang').addEventListener('change', async e => {
    await setLang(e.target.value); fillChoices(); render(); slip(); journal.render();
    if (failure) $('error').textContent = T(failure.key, failure.v);
    if (busy && run && run.plan) say(); else $('now').textContent = headWords();
    try { sessionStorage.setItem('fu-lang', code); localStorage.setItem('fu-lang', code); } catch (err) { /* no storage */ }
  });
  $('weigh').addEventListener('click', () => start(false));
  $('check').addEventListener('click', () => start(true));
  $('skip').addEventListener('click', () => { if (busy && run) { finish(); draw(); } });
  for (const id of ['choice', 'primary', 'limit', 'text']) $(id).addEventListener(id === 'text' ? 'input' : 'change', () => { about(); reset(); });
  $('pick').addEventListener('click', () => $('file').click());
  $('file').addEventListener('change', async () => {
    const f = $('file').files[0]; if (!f) return;
    reset();
    if (f.size > 5e6) { failure = {key: 'The text is too large: the limit is 5 million characters.'}; $('error').textContent = T(failure.key); return; }
    $('text').value = await f.text(); $('file').value = '';
  });
  $('copy').addEventListener('click', async () => {
    const t = JSON.stringify({number: run.slip.number, ...run.slip.body}, null, 1);
    let ok = true;
    try { await navigator.clipboard.writeText(t); } catch (e) { ok = false; }
    $('copy').textContent = T(ok ? 'Copied' : 'The browser did not allow copying');
    setTimeout(() => { $('copy').textContent = T('Copy the check record'); }, 2000);
  });

  /* ---- camera, labels, loop ---- */
  const user = {yaw: 0, pitch: 0, zoom: 1};
  let size = {w: 1, h: 1}, clock = 0, last = 0, raf = 0, drawn = 0, frozen = false, draw = () => {};
  window.__scales = {get run() { return run; }};
  if (!world) return;
  const labels = {};
  for (const k of ['board', 'left', 'right', 'man']) { labels[k] = el('div', 'label'); $('labels').append(labels[k]); }
  function names(stage) {
    const p = scales.points(), show = {};
    show.man = [T('Weighmaster'), ''];
    if (run && run.plan) {
      if (stage === 'null' || stage === 'load') { show.left = [T('A'), '']; show.right = [run.plan.nulBad ? T('not weighed') : T('A again'), run.plan.nulBad ? ' bad' : '']; }
      if (stage === 'swap' || stage === 'ab') { show.left = [T('A'), '']; show.right = [run.plan.abBad ? T('not weighed') : T('B'), run.plan.abBad ? ' bad' : '']; }
      const rows = run.only ? primaryRows('null') : run.out.results.filter(r => r.phase !== 'null' && r.metric === run.primary);
      if (run.shown && rows.length) { const r = rows[0]; show.board = [T(VERDICT[r.verdict]) + (r.delta_pct === null || r.verdict === 'INVALID' ? '' : ': ' + num(r.s.d) + ' %'), r.verdict === 'CLAIM' ? ' gold' : r.verdict === 'NO CLAIM' || r.verdict === 'PASS' ? '' : ' bad']; }
      else if (stage === 'null') show.board = [T('Check of the scales'), ''];
      else if (stage === 'ab') show.board = [T('A against B'), ''];
      if (stage === 'walk') delete show.board; else delete show.man;
    }
    for (const k in labels) {
      const b = labels[k];
      if (!show[k]) { b.style.visibility = 'hidden'; continue; }
      if (b.textContent !== show[k][0]) b.textContent = show[k][0];
      b.className = 'label' + show[k][1];
      const q = world.project(p[k]), w = b.offsetWidth, h = b.offsetHeight;
      const l = Math.max(4, Math.min(size.w - w - 4, q.x - w / 2)), t = Math.max(4, Math.min(size.h - h - 4, q.y - h / 2));
      b.style.visibility = 'visible'; b.style.transform = 'translate(' + Math.round(l) + 'px,' + Math.round(t) + 'px)';
    }
  }
  function resize() {
    const r = $('stage').getBoundingClientRect(); if (!r.width || !r.height) return;
    size = {w: r.width, h: r.height}; world.resize(size.w, size.h); draw();
  }
  function aim() {
    const c = scales.centre;
    /* far enough that the whole balance, 7 wide and 6 high, fits */
    const tan = Math.tan(17 * Math.PI / 180), dist = Math.max(7.6 / (2 * tan * size.w / size.h), 7.4 / (2 * tan)) + 1;
    world.aim({x: c[0], z: c[2], dist: dist * user.zoom, yaw: TURN + user.yaw, pitch: Math.max(.1, Math.min(1.3, .3 + user.pitch)), off: 0});
    /* the scales are tall: look above the ground */
    world.camera.position.y += 1.6; world.camera.lookAt(c[0], 2.6, c[2]); world.camera.updateMatrixWorld();
  }
  draw = () => { aim(); const stage = scales.draw(run && run.plan || null, run ? run.t : 0, clock); world.update(S, clock, still.matches); world.render(); names(stage); };
  function loop(now) {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(.1, (now - last) / 1000 || 0); last = now;
    if (!still.matches) clock += dt;
    step(dt);
    if (!busy && now - drawn < (still.matches ? 250 : 50)) return;
    drawn = now; draw();
  }
  const go = () => { if (!raf && !document.hidden && !frozen) { last = performance.now(); raf = requestAnimationFrame(loop); } }, halt = () => { cancelAnimationFrame(raf); raf = 0; };
  document.addEventListener('visibilitychange', () => document.hidden ? halt() : go());
  const view = $('view'), fingers = new Map(); let pinch = 0;
  const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  const zoom = f => { user.zoom = Math.max(.6, Math.min(3, user.zoom * f)); };
  view.addEventListener('pointerdown', e => { view.setPointerCapture(e.pointerId); fingers.set(e.pointerId, {x: e.clientX, y: e.clientY}); if (fingers.size === 2) pinch = spread(); });
  view.addEventListener('pointermove', e => {
    const f = fingers.get(e.pointerId); if (!f) return;
    const dx = e.clientX - f.x, dy = e.clientY - f.y; f.x = e.clientX; f.y = e.clientY;
    if (fingers.size === 2) { const d = spread(); if (d && pinch) zoom(pinch / d); pinch = d; } else { user.yaw -= dx * .006; user.pitch = Math.max(-.2, Math.min(.8, user.pitch + dy * .004)); }
  });
  for (const n of ['pointerup', 'pointercancel']) view.addEventListener(n, e => fingers.delete(e.pointerId));
  view.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(e.deltaY * .001)); }, {passive: false});
  new ResizeObserver(resize).observe($('stage'));
  resize(); go();

  /* For tests: stop the loop, move the clock by hand, draw one frame. */
  Object.assign(window.__scales, {stop() { frozen = true; halt(); }, tick(s) { for (let i = 0; i < s * 20; i++) { clock += .05; step(.05); } draw(); }});
})();
