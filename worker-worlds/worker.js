'use strict';
{
  const $ = id => document.getElementById(id), t = I18N.t;
  const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt() + ';');
  const num = (x, d = 0) => new Intl.NumberFormat(I18N.code, {minimumFractionDigits: d, maximumFractionDigits: d}).format(x);
  const ms = x => t('{n} ms', {n: num(x, x < 10 ? 1 : 0)});
  const SHAPE = {door: '<circle cx="12" cy="12" r="11"/>', ask: '<path d="M12 1 23 22H1z"/>', work: '<path d="M2 2h20v20H2z"/>', shelf: '<path d="M1 3h22v4H1zM1 10h22v4H1zM1 17h22v4H1z"/>', ready: '<path d="M1 17a11 11 0 0 1 22 0z"/>'};
  const icon = k => `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${SHAPE[k]}</svg>`;
  const link = c => c ? `<a class="mono" href="${c[0]}" target="_blank" rel="noopener">${c[1]}</a>` : '';
  const still = matchMedia('(prefers-reduced-motion:reduce)');
  let traces = null, lab = null, world = 'drupal', road = 'miss', at = 0, timer = 0;
  let variant = {python: 'w1', node: 'node', go: 'go'}, job = 'wait', run = 0;

  /* ---- Drupal ---- */
  const steps = () => { const tr = traces[road], s = tr.cut ||= [...Trace.steps(tr), {id: 'rest', s: tr.end, e: tr.end, ms: 0, queries: 0}]; return s; };
  const pieces = () => traces[road].parts ||= Trace.pieces(traces[road]);
  const has = id => steps().findIndex(s => s.id === id);
  const answer = v => v === 'HIT' || v === 'MISS' ? v : 'other';
  const title = s => t(road === 'own' && STEPS[s.id].own ? STEPS[s.id].own[0] : STEPS[s.id].title);
  function words(s) {
    const tr = traces[road], x = STEPS[s.id];
    if (road === 'own' && x.own) return t(x.own[1]);
    if (typeof x.say === 'string') {
      const h = pieces().filter(p => p.hole), hits = h.filter(p => p.r === 'hit').length;
      return t(x.say, {holes: h.length, hits, made: h.length - hits});
    }
    const v = answer(s.id === 'dynamic' ? tr.dynamic_cache : tr.page_cache);
    if (road === 'own' && s.id === 'pagecache' && v !== 'HIT') return t('Drupal looks for a finished copy of the page. It cannot use one, so the request goes deeper.');
    return t(x.say[v] || x.say.other);
  }

  function drawRoads() {
    const max = Math.max(...Object.values(traces).map(x => x.end));
    const all = traces.own ? [...ROADS, {id: 'own', name: 'Your recording'}] : ROADS;
    $('roads').innerHTML = all.map(r => `<button id="road-${r.id}" aria-pressed="${r.id === road}"><span>${t(r.name)}</span><b>${ms(traces[r.id].end)}</b><i style="width:${traces[r.id].end / max * 100}%"></i></button>`).join('');
    for (const r of all) $('road-' + r.id).onclick = () => { stop(); road = r.id; at = 0; draw(); $('road-' + r.id).focus(); };
  }
  function drawMap(s) {
    const x = STEPS[s.id], on = c => c ? 'part on' : 'part', q = s.queries, gone = s.id === 'rest';
    const events = [['kernel.request', 165], ['kernel.controller', 231], ['kernel.view', 288], ['kernel.response', 350]];
    const small = (k, cx, cy, n, c) => `<g class="${on(c)}" fill="${c ? {ask: '#f5b912', work: '#f04a3a', ready: '#c4c4be'}[k] : '#fff'}" transform="translate(${cx - n / 2} ${cy - n / 2}) scale(${n / 24})">${SHAPE[k]}</g>`;
    if (!$('dot')) $('map').innerHTML = '<svg viewBox="0 0 480 480" role="img"><g id="ground"></g><g id="dot"><circle r="13" fill="#1c4fa1" stroke="#fff" stroke-width="4"/></g></svg>';
    $('map').firstChild.setAttribute('aria-label', t('Map of the worker. The request is here: {place}', {place: title(s)}));
    $('ground').innerHTML = `<path fill="#d62718" d="M0 0h480v400H0z"/><text x="24" y="36" font-size="23" fill="#fff">${t('Worker, process {n}', {n: +traces[road].pid || ''})}</text>
      <g opacity="${gone ? .25 : 1}"><path fill="#fff" d="M24 54h432v326H24z"/><text x="40" y="82" font-size="20" fill="#141414">${t('PHP world of this request')}</text>
      <path fill="none" stroke="#141414" stroke-width="3" d="M46 98h388v232H46zM68 110h344v208H68zM90 122h300v184H90z"/>
      <path fill="${s.id === 'pagecache' ? '#f5b912' : '#fff'}" stroke="#141414" stroke-width="3" d="M68 186 92 234H44z"/>
      <path fill="#141414" d="M108 134h274v160H108z"/><text x="122" y="160" font-size="20" fill="#fff">Symfony</text>
      <path stroke="#fff" stroke-width="3" d="M165 188H350"/>${events.map(([n, cx]) => `<circle class="${on(x.ev === n)}" cx="${cx}" cy="188" r="11" fill="${x.ev === n ? '#6f9ff0' : '#fff'}"/>`).join('')}
      ${small('ask', 140, 236, 20, s.id === 'who')}${small('ask', 165, 236, 20, s.id === 'route')}${small('ask', 190, 236, 20, s.id === 'dynamic')}${small('work', 231, 236, 24, s.id === 'controller')}${small('work', 288, 236, 34, x.ev === 'kernel.view')}${small('ready', 350, 236, 34, x.ev === 'kernel.response')}
      <text class="mono" x="122" y="282" fill="#fff">${x.ev && x.ev !== 'kernel.terminate' ? x.ev : ''}</text>
      <text class="mono" x="262" y="358" fill="#141414">${s.id === 'after' ? x.ev : ''}</text></g>
      ${q ? `<path stroke="#141414" stroke-width="8" d="M46 372V424"/><path stroke="#fff" stroke-width="3" d="M46 372V424"/>` : ''}
      <path fill="#fff" stroke="var(--ink)" stroke-width="3" d="M2 414h476v64H2z"/><g fill="#141414" transform="translate(24 428) scale(1.5)">${SHAPE.shelf}</g>
      <text x="78" y="453" font-size="21" fill="#141414">${q ? t('Database and caches, queries: {n}', {n: q}) : t('Database and caches')}</text>`;
    const [cx, cy] = x.at; $('dot').style.transform = `translate(${cx}px,${cy}px) scale(${x.ev ? .7 : 1})`;
  }
  /* How a piece looks when the step is over */
  function look(p, i) {
    const n = id => { const k = has(id); return k < 0 ? 1e9 : k; };
    if (road === 'hit' || traces[road].page_cache === 'HIT') return i >= n('pagecache') ? 'ready' : '';
    if (!p) return i >= (n('dynamic') < 1e9 && traces[road].dynamic_cache === 'HIT' ? n('dynamic') : n('content')) ? 'ready' : '';
    if (p.hole) {
      const start = traces[road].dynamic_cache === 'HIT' ? n('dynamic') : n('html');
      if (i < Math.min(start, n('holes'))) return '';
      if (p.r === 'hit') return i >= n('holes') ? 'ready' : 'hole';
      return i >= n('fill') ? 'made' : 'hole';
    }
    const s = steps(), k = s.findIndex(x => p.t >= x.s && p.t < x.e);
    if (i < k) return '';
    return p.r === 'hit' ? 'ready' : s[k].id === 'content' && i === k ? 'making' : 'made';
  }
  function drawSheet(i) {
    const cell = (name, state, w, h, mono) => `<div class="${state}" style="grid-column:span ${w}${h ? `;min-height:${h}px` : ''}">${state === 'ready' ? icon('ready') : state === 'made' || state === 'making' ? icon('work') : ''}<span${mono ? ' class="mono"' : ''}>${name}</span></div>`;
    const list = pieces(), find = n => { const f = list.filter(p => p.name.endsWith(n)); return f.find(p => p.hole) || f[0]; };
    if (road === 'own') {
      const seen = new Map(); for (const p of list) if (!seen.has(p.name) || p.hole) seen.set(p.name, p);
      const some = [...seen.values()].slice(0, 40);
      $('sheet').innerHTML = some.length ? some.map(p => cell(esc(Trace.short(p.name)), look(p, i), 4, 0, 1)).join('') : cell(t('The whole page'), look(null, i), 4, 200);
    } else $('sheet').innerHTML = LAYOUT.filter(l => !l[3] || l[3] === road || (l[3] === 'miss' && road === 'hit')).map(([n, label, w, , h]) => {
      if (n === 'block:umami_account_menu' && road === 'user') label = 'My account';
      return cell(t(label), look(find(n), i), w, h);
    }).join('');
    $('key').innerHTML = [['hole', 'gap'], ['ready', 'from the cache'], ['made', 'made now']].map(([c, n]) => `<span><i class="${c}"></i>${t(n)}</span>`).join('');
  }
  function drawStep() {
    const list = steps(), s = list[at], x = STEPS[s.id];
    $('step').innerHTML = `<p class="now">${t('Step {n} of {all}', {n: at + 1, all: list.length})}</p><div class="top"><span class="tile k-${x.k}">${icon(x.k)}</span><h3>${title(s)}</h3></div><p>${words(s)}</p>
      <dl><div><dt>${t('This step')}</dt><dd>${ms(s.ms)}</dd></div><div><dt>${t('Since the start')}</dt><dd>${ms(s.e)}</dd></div><div><dt>${t('Queries')}</dt><dd>${num(s.queries)}</dd></div></dl>
      <p>${t('In the code:')} ${x.code.map(link).join(', ')}</p>`;
    drawMap(s); drawSheet(at);
    $('back').disabled = at === 0; $('next').disabled = at === list.length - 1;
    [...$('strip').children].forEach((e, i) => e.className = `k-${STEPS[list[i].id].k}${i === at ? ' on' : i < at ? ' was' : ''}`);
    [...$('list').children].forEach((e, i) => i === at ? e.firstChild.setAttribute('aria-current', 'step') : e.firstChild.removeAttribute('aria-current'));
    $('play').textContent = t(timer ? 'Stop' : 'Play');
  }
  function drawDrupal() {
    if (!traces) return;
    const list = steps(), max = Math.max(...list.map(s => s.ms)), tr = traces[road];
    drawRoads();
    $('strip').innerHTML = list.map(s => `<span style="flex:${s.ms} 1 0"></span>`).join('');
    [...$('strip').children].forEach((e, i) => e.onclick = () => go(i));
    $('list').innerHTML = list.map(s => `<li><button>${icon(STEPS[s.id].k)}<span>${title(s)}</span><span><i style="width:${s.ms / max * 100}%"></i></span><b>${s.ms ? ms(s.ms) : ''}</b></button></li>`).join('');
    [...$('list').children].forEach((e, i) => e.firstChild.onclick = () => go(i));
    const v = {drupal: esc(tr.drupal), php: esc(tr.php), server: esc(tr.server), files: num(tr.files_end), mb: num(tr.memory / 1e6, 1), q: num(tr.queries), kb: num(tr.bytes / 1000)};
    $('howDrupal').innerHTML = (road === 'own' ? '' : t('Measured on 22 December 2026 on a cloud machine, with SQLite as the database: the middle one of at least 25 recordings of each kind. On another machine the numbers will differ, the order of the steps will not. Recording itself takes a little time too.') + ' ')
      + t('This request: Drupal {drupal}, PHP {php}, {server}, {files} files of code, {mb} MB of memory, {q} queries, {kb} KB of HTML.', v);
    drawStep();
  }
  const go = i => { stop(); at = i; drawStep(); };
  const stop = () => { clearInterval(timer); timer = 0; $('play').textContent = t('Play'); };
  $('back').onclick = () => go(Math.max(0, at - 1)); $('next').onclick = () => go(Math.min(steps().length - 1, at + 1));
  $('play').onclick = () => {
    if (timer) return stop();
    if (at === steps().length - 1) at = 0; else at++;
    timer = setInterval(() => { if (at >= steps().length - 1) stop(); else { at++; drawStep(); } }, 4500);
    drawStep();
  };
  $('file').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try { traces.own = Trace.read(await f.text()); stop(); road = 'own'; at = 0; draw(); $('fileSay').textContent = t('Here is your page: {n} steps.', {n: steps().length}); $('roads').scrollIntoView({block: 'center'}); }
    catch (err) { console.warn(err); $('fileSay').textContent = t('This is not a recording of the module. Nothing has changed.'); }
    e.target.value = '';
  };

  /* ---- Python, Node.js, Go ---- */
  function drawLab(again) {
    if (!lab) return;
    const v = variant[world], r = lab[v + '.' + job], [title, say] = LANGS[world];
    $('langIntro').innerHTML = `<h2>${t(title)}</h2><p>${t(say)}</p>`;
    const mine = Object.keys(VARIANTS).filter(k => VARIANTS[k].lang === world);
    $('variants').innerHTML = mine.length > 1 ? mine.map(k => `<button id="v-${k}" aria-pressed="${k === v}">${t(VARIANTS[k].name)}</button>`).join('') : '';
    if (mine.length > 1) for (const k of mine) $('v-' + k).onclick = () => { variant[world] = k; drawLab(1); $('v-' + k).focus(); };
    $('jobs').innerHTML = [['wait', 'The code waits'], ['compute', 'The code computes']].map(([k, n]) => `<button id="j-${k}" aria-pressed="${k === job}">${t(n)}</button>`).join('');
    for (const k of ['wait', 'compute']) $('j-' + k).onclick = () => { job = k; drawLab(1); $('j-' + k).focus(); };
    const all = Math.max(...Object.keys(VARIANTS).map(k => lab[k + '.' + job].all)), pc = x => x / all * 100;
    $('lanes').innerHTML = `<div class="cap"><span>${t(job === 'wait' ? 'Each request waits 0.1 s for something, for example a database.' : 'Each request computes for about 0.1 s.')}</span></div>`
      + r.rows.map((x, i) => `<div class="r"><u style="width:${pc(x[0])}%"></u><s style="left:${pc(x[0])}%;width:${pc(x[1] - x[0])}%">${i + 1}</s><span class="veil"></span></div>`).join('')
      + `<div class="cap"><span>${t('Thin line: in the queue. White bar: in your code.')}</span><b>${ms(r.all)}</b></div>`;
    $('verdict').textContent = t(VERDICT[v + '.' + job]);
    $('all').innerHTML = Object.keys(VARIANTS).map(k => `<li class="${k === v ? 'on' : ''}"><span>${k[0] === 'w' || k === 'asgi' ? 'Python ' : ''}${t(VARIANTS[k].name)}</span><span><i style="width:${pc(lab[k + '.' + job].all)}%"></i></span><b>${ms(lab[k + '.' + job].all)}</b></li>`).join('');
    $('conf').textContent = JSON.stringify({applications: {app: VARIANTS[v].conf}}, null, 2);
    $('path').innerHTML = PATH.map(p => {
      let x = p.all || p[v] || p[world]; if (typeof x === 'string') x = p[x];
      return `<li class="${p.own ? 'own' : ''}"><h3>${t(p.title)}</h3><p>${t(x[0])}</p>${x[1] ? `<p>${link(x[1])}</p>` : ''}</li>`;
    }).join('');
    $('howLab').textContent = t('Measured on 22 December 2026 on a cloud machine with four cores, FreeUnit 1.37.3, Python 3.13, Node.js 22, Go 1.27, PHP 8.5: the middle one of 11 runs. Speeds of languages cannot be compared here: the amount of work was chosen for each so that one request takes about 0.1 s. Compare only how they share the time.');
    replay(again, all);
  }
  function replay(again, all) {
    const my = ++run, veils = [...document.querySelectorAll('.veil')], put = p => veils.forEach(e => e.style.width = (1 - p) * 100 + '%');
    if (!again || still.matches) return put(1);
    const from = performance.now(), last = all * 4;     /* four times slower than it was */
    const f = now => { if (my !== run) return; const p = Math.min(1, Math.max(0, (now - from) / last)); put(p); if (p < 1) requestAnimationFrame(f); };
    put(0); requestAnimationFrame(f);
  }

  /* ---- both ---- */
  const NAMES = {drupal: 'Drupal', python: 'Python', node: 'Node.js', go: 'Go'};
  function draw(again) {
    $('alphabet').innerHTML = [['door', 'Door', 'The request comes in, the answer goes out'], ['ask', 'Question', 'Where to go next?'], ['work', 'Work', 'The code makes something'], ['shelf', 'Shelf', 'Put away for later'], ['ready', 'Ready piece', 'Taken from the cache']].map(([k, n, s]) => `<li class="k-${k}">${icon(k)}<div><b>${t(n)}</b><span>${t(s)}</span></div></li>`).join('');
    $('worlds').innerHTML = Object.keys(NAMES).map(k => `<a href="#${k}"${k === world ? ' aria-current="page"' : ''}>${NAMES[k]}</a>`).join('');
    $('drupal').hidden = world !== 'drupal'; $('common').hidden = world === 'drupal';
    if (world === 'drupal') drawDrupal(); else drawLab(again);
  }
  function place() { const h = location.hash.slice(1); stop(); world = Object.hasOwn(NAMES, h) ? h : 'drupal'; draw(1); }
  addEventListener('hashchange', place);
  I18N.on(() => draw());
  const get = async n => { const r = await fetch('data/' + n + '.json'); if (!r.ok) throw new Error(n + ': ' + r.status); return r.json(); };
  place();
  Promise.all([get('drupal'), get('lab')]).then(([a, b]) => { traces = a; lab = b; draw(1); }).catch(e => { console.error(e); $('step').textContent = $('verdict').textContent = t('The recordings did not load. Please reload the page.'); });
}
