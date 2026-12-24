'use strict';
/* The Reading room: a visitor reads the text of one open change and says how clear it is. The pure parts are in read.js.
   Rules of this page: every text from GitHub goes in by textContent, links are built from the number of the change,
   GitHub is asked once per visit (the answer lives 15 minutes in sessionStorage), nothing is sent anywhere. */
(async function () {
  const $ = id => document.getElementById(id), T = I18N.t, R = READ;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const btn = (text, cls, go) => { const b = el('button', 'btn' + (cls ? ' ' + cls : ''), text); b.type = 'button'; b.addEventListener('click', go); return b; };
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const API = 'https://api.github.com/', WAIT = 6000, FRESH = 15 * 60 * 1000;
  const SEARCH = API + 'search/issues?q=repo:' + R.REPO + '+is:pr+is:open+draft:false+review:none&sort=created&order=asc&per_page=100';
  await I18N.start();

  /* the questions; the saved value of an answer is R.ANSWERS[question][button] */
  const ASK = [
    {q: 'After the first paragraph, do you know what was wrong or what is new?', a: ['Yes', 'Partly', 'No']},
    {q: 'Does the text say how the change was checked?', a: ['Yes', 'Only a little', 'I did not find it']},
    {q: 'Could you tell a friend in one sentence what this change does?', a: ['Yes', 'No']}
  ];
  const SIZE = {short: 'A short text', middle: 'A middle text', long: 'A long text'};

  const S = {src: 'loading', at: '', list: [], sizes: {}, read: new Set(), kept: true, view: 'pick', round: 0, pr: null, size: null, whole: false,
    step: 0, answers: [], own: '', quote: '', text: '', said: null, now: null, allOpen: false, wordsOpen: false};

  /* ---- storage of the session: the answer of GitHub, for 15 minutes ---- */
  const session = {
    get(key) { try { const v = JSON.parse(sessionStorage.getItem(key)); return v && Date.now() - v.at < FRESH && v.at <= Date.now() ? v : null; } catch (e) { return null; } },
    set(key, v) { try { sessionStorage.setItem(key, JSON.stringify({...v, at: Date.now()})); } catch (e) { /* no storage: GitHub is asked again on the next visit */ } }
  };
  async function ask(url) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), WAIT);
    try {
      const r = await fetch(url, {signal: c.signal, credentials: 'omit', referrerPolicy: 'no-referrer'});
      if (!r.ok) throw Object.assign(new Error('GitHub: ' + r.status), {status: r.status});
      return await r.json();
    } finally { clearTimeout(t); }
  }
  const tidy = items => { const seen = new Set(); return (Array.isArray(items) ? items : []).map(R.normalise).filter(p => p && !seen.has(p.number) && seen.add(p.number)); };

  async function load() {
    /* the copy first: it is a file of this page, and it knows whom the project trusts (see vouch() in read.js) */
    let copy = null;
    try {
      const r = await fetch('data/prs.json'); if (!r.ok) throw new Error(String(r.status));
      const f = await r.json(); if (!f || f.format !== 'fu-read/1' || !Array.isArray(f.items) || Number.isNaN(Date.parse(f.at))) throw new Error('not a fu-read/1 file');
      copy = f;
    } catch (e) { console.warn('the copy did not load:', e.message); }
    const sizes = () => { for (const p of S.list) { const z = size(copy && copy.sizes && copy.sizes[p.number]); if (z) S.sizes[p.number] = z; } };
    const had = session.get('fu-read-list');
    if (had && Array.isArray(had.items)) { S.list = tidy(had.items); S.src = 'live'; S.at = new Date(had.at).toISOString(); return; }
    try {
      const found = await ask(SEARCH);
      if (!found || !Array.isArray(found.items)) throw new Error('GitHub: no list');
      const items = R.vouch(found.items, copy && copy.items).map(R.slim).filter(Boolean);
      S.list = tidy(items); S.src = 'live'; S.at = new Date().toISOString(); session.set('fu-read-list', {items});
      return;
    } catch (e) { console.warn('GitHub did not answer, the copy is used:', e.message); }
    if (copy) { S.list = tidy(copy.items); S.at = new Date(Date.parse(copy.at)).toISOString(); S.src = 'copy'; sizes(); } else S.src = 'none';
  }
  function size(d) {
    const n = k => Number.isInteger(d[k]) && d[k] >= 0 ? d[k] : null;
    if (!d || typeof d !== 'object') return null;
    const z = {additions: n('additions'), deletions: n('deletions'), changed_files: n('changed_files')};
    return z.additions === null || z.deletions === null || z.changed_files === null ? null : z;
  }
  /* The details of one change, asked only when the visitor picks it: {size} or 'closed' or null (not known). */
  async function detail(number) {
    const key = 'fu-read-pr-' + number, had = session.get(key);
    if (had) return had.closed ? 'closed' : size(had);
    try {
      const d = await ask(API + 'repos/' + R.REPO + '/pulls/' + number);
      if (!d || d.number !== number) return null;
      if (d.state !== 'open') { session.set(key, {closed: true}); return 'closed'; }
      const z = size(d); if (z) session.set(key, z); return z;
    } catch (e) {
      if (e.status === 404 || e.status === 410) { session.set(key, {closed: true}); return 'closed'; }
      console.warn('no details for #' + number + ':', e.message); return null;
    }
  }

  /* ---- small helpers of the view ---- */
  const day = at => at ? new Date(at).toLocaleDateString(I18N.code, {dateStyle: 'long'}) : '';
  const about = p => [p.created_at ? T('Opened on {day}.', {day: day(p.created_at)}) : '', T('Comments: {n}', {n: p.comments})].filter(Boolean).join(' ');
  const english = (e, text) => { e.lang = 'en'; e.dir = 'auto'; if (text !== undefined) e.textContent = text; return e; };
  const focus = e => { if (!e) return; if (!e.matches('button,a,textarea,select')) e.tabIndex = -1; e.focus({preventScroll: true}); e.scrollIntoView({block: 'start', behavior: still.matches ? 'auto' : 'smooth'}); };
  const say = f => { S.now = f; $('now').textContent = f ? f() : ''; };
  const count = () => el('p', 'count', T('Changes you have read: {n}', {n: S.read.size}));

  function pieces(box, text) { for (const x of text) if (typeof x === 'string') box.append(x); else box.append(el('code', '', x.code)); return box; }
  function block(b) {
    if (b.type === 'h') return pieces(el(b.level <= 2 ? 'h3' : 'h4'), b.text);
    if (b.type === 'code') return el('pre', '', b.code);
    if (b.type === 'quote') return pieces(el('blockquote'), b.text);
    if (b.type === 'item') { const d = el('div', 'item'); d.style.marginLeft = b.depth * 18 + 'px'; d.append(el('span', '', b.mark), pieces(el('span'), b.text)); return d; }
    if (b.type === 'table') {
      const box = el('div', 'scroll'), t = el('table'); box.tabIndex = 0; box.setAttribute('role', 'group'); box.setAttribute('aria-label', T('A table from the text'));
      b.rows.forEach((r, i) => { const tr = el('tr'); for (const c of r) tr.append(pieces(el(i ? 'td' : 'th'), c)); t.append(tr); });
      box.append(t); return box;
    }
    return pieces(el('p'), b.text);
  }

  /* ---- the line about the source ---- */
  function source() {
    const box = $('source'), mark = el('b', S.src);
    if (S.src === 'loading') { box.replaceChildren(T('Asking GitHub which changes wait for a reader…')); return; }
    if (S.src === 'live') { mark.textContent = T('Live from GitHub'); box.replaceChildren(mark, T('The list is as GitHub gave it at {time}.', {time: new Date(S.at).toLocaleTimeString(I18N.code, {timeStyle: 'short'})})); }
    else if (S.src === 'copy') { mark.textContent = T('A copy from {date}', {date: day(S.at)}); box.replaceChildren(mark, T('GitHub did not answer from here, so the list can be old.')); }
    else { mark.textContent = T('No data'); box.replaceChildren(mark, T('GitHub did not answer, and the copy did not load.')); }
  }

  /* ---- 1. the choice ---- */
  function drawPick() {
    const room = $('room'), h = el('h2', '', T('Choose a change to read'));
    if (S.src === 'loading') return room.replaceChildren();
    if (S.src === 'none') {
      h.textContent = T('The reading room is closed for now');
      room.replaceChildren(h, el('p', '', T('The list of changes did not load. Check the connection and try again in a few minutes.')), btn(T('Try again'), 'main', () => location.reload()));
      return;
    }
    const readable = S.list.filter(p => p.trusted && R.clean(p.body).trim()), three = R.pickThree(S.list, S.read, S.round), more = R.rounds(S.list, S.read) > 1;
    room.replaceChildren(h);
    if (!readable.length) room.append(el('p', '', T('No change waits for a reader now. Come back in a few days.')));
    else if (!three.length) { h.textContent = T('Nothing is left to read'); room.append(el('p', '', T('You have read every change that waits here. Thank you. Come back in a few days: new ones will come.'))); }
    else {
      room.append(el('p', '', T('Here are three changes that few people have looked at. Pick the one whose length suits you.')));
      const ul = el('ul', 'three');
      for (const x of three) {
        const li = el('li'), b = el('button', 'card'); b.type = 'button';
        b.append(el('span', 'tag', T(SIZE[x.size])), english(el('span', 'title'), x.pr.title), el('span', 'small', about(x.pr)));
        b.addEventListener('click', () => open(x.pr.number)); li.append(b); ul.append(li);
      }
      room.append(ul);
      if (more) room.append(btn(T('Other three'), '', () => { S.round++; draw(); focus($('room').querySelector('.card')); say(() => T('Three other changes are shown.')); }));
    }
    if (S.read.size) room.append(count());
    if (!S.kept) room.append(el('p', 'small', T('This browser does not let the page keep data: the list of what you have read is gone when you close the page.')));
    if (!S.list.length) return;
    const d = el('details'), ol = el('ol', 'all'); d.open = S.allOpen; d.addEventListener('toggle', () => { S.allOpen = d.open; });
    d.append(el('summary', '', T('All changes: {n}', {n: S.list.length})));
    for (const p of S.list) {
      const li = el('li');
      if (p.trusted) { const b = btn('', 'plain', () => open(p.number)); english(b, '#' + p.number + ' ' + p.title); li.append(b); if (S.read.has(p.number)) li.append(el('span', 'tick', '✓ ' + T('read'))); }
      else { const a = el('a', '', T('Open #{n} on GitHub', {n: p.number})); a.href = R.link(p.number); a.target = '_blank'; a.rel = 'noopener noreferrer'; li.append(el('span', 'guest', T('A change by a guest')), a); }
      ol.append(li);
    }
    d.append(ol, el('p', 'small', T('A change by a guest is shown without its title and text: this page shows only the words of people whom the project trusts. A very new change is listed like this too, until the page learns who wrote it. You can read it on GitHub.')));
    room.append(d);
  }

  /* ---- 2. the text, and 3. the questions ---- */
  function drawText() {
    const room = $('room'), p = S.pr, tree = R.render(p.body), part = S.whole ? {head: tree, rest: []} : R.cut(tree, 40);
    const h = english(el('h2'), p.title), meta = el('p', 'small', T('Change #{n}.', {n: p.number}) + ' ' + about(p));
    room.replaceChildren(btn('← ' + T('Back to the choice'), 'plain', () => go('pick')), h, meta);
    if (S.size) room.append(el('p', 'small', T('Files changed: {f}. Lines added: {a}. Lines removed: {d}.', {f: S.size.changed_files, a: S.size.additions, d: S.size.deletions})));
    else room.append(el('p', 'small', T('The size of the change is not known.')));
    if (I18N.code !== 'en') room.append(el('p', 'small', T('The author wrote the text in English. It is shown as it is. Your browser can translate the page: look for “Translate” in its menu.')));
    const text = english(el('div', 'text')); text.id = 'text';
    if (tree.length) text.append(...part.head.map(block)); else text.append(el('p', '', T('This change has no text.')));
    if (part.rest.length) { const b = btn('', '', () => { S.whole = true; draw(); focus($('text').children[part.head.length]); }); b.lang = I18N.code; b.textContent = T('Show the rest'); text.append(b); }
    room.append(text);

    const known = R.findWords(p.title + '\n' + R.plain(tree), WORDS);
    if (known.length) {
      const d = el('details'), dl = el('dl'); d.open = S.wordsOpen; d.addEventListener('toggle', () => { S.wordsOpen = d.open; });
      d.append(el('summary', '', T('Words of this text, explained: {n}', {n: known.length})));
      for (const w of known) dl.append(english(el('dt'), w.id), el('dd', '', T(w.says)));
      d.append(dl); room.append(d);
    }

    const sec = el('section'); sec.id = 'ask'; sec.append(el('h3', '', T('Your reading')), el('p', 'small', T('You need not know the terms. If you do not understand what the change is for, say so: that helps the author most.')));
    if (S.step) {
      const ul = el('ul', 'done');
      for (let i = 0; i < S.step && i < ASK.length; i++) { const li = el('li'); li.append(T(ASK[i].q) + ' ', el('b', '', T(ASK[i].a[R.ANSWERS[i].indexOf(S.answers[i])]))); ul.append(li); }
      sec.append(ul);
    }
    if (S.step < ASK.length) {
      const f = el('fieldset'), l = el('legend'), a = ASK[S.step]; f.id = 'question';
      l.append(el('small', '', T('Question {k} of {n}', {k: S.step + 1, n: ASK.length})), T(a.q)); f.append(l);
      a.a.forEach((text, i) => f.append(btn(T(text), '', () => { S.answers[S.step] = R.ANSWERS[S.step][i]; S.step++; draw(); focus($('question') || $('own')); })));
      sec.append(f);
    } else {
      const hint = el('p', 'small', T('You may leave both empty. At most {n} characters each. They go only into your comment and are not kept.', {n: R.MAX_QUOTE})); hint.id = 'quote-hint';
      const field = (key, text) => { const l = el('label', '', text), t = el('textarea'); l.htmlFor = t.id = key; t.setAttribute('aria-describedby', hint.id); t.maxLength = R.MAX_QUOTE; t.value = S[key]; t.dir = 'auto'; t.addEventListener('input', () => { S[key] = t.value; }); return [l, t]; };
      sec.append(...field('own', T('In your own words, in one sentence: what does this change do? A wrong guess helps too.')), ...field('quote', T('Which sentence or word stopped you? Copy it here.')), hint, btn(T('Make the comment'), 'main', finish), btn(T('Answer again'), 'plain', () => { S.step = 0; S.answers = []; draw(); focus($('question')); }));
    }
    room.append(sec);
  }

  /* ---- 4. the comment, 5. the record ---- */
  async function finish() {
    const p = S.pr; S.text = R.comment(S.answers, S.quote, S.own); S.asModel = R.comment(S.answers, S.quote, S.own, true); S.model = false; S.quote = S.own = ''; S.said = null;
    if (!S.read.has(p.number)) {
      S.read.add(p.number);
      try { await Store.add('reading', 'reading-room', {pr: p.number, answers: S.answers.join(',')}); } catch (e) { console.warn(e); }
    }
    go('result');
  }
  function drawResult() {
    const room = $('room'), p = S.pr, out = el('textarea'), said = el('p'), a = el('a', 'btn', T('Open the change on GitHub'));
    const title = el('p', 'small'); title.append(T('Change #{n}.', {n: p.number}) + ' ', english(el('span'), p.title));
    out.id = 'out'; out.readOnly = true; out.value = S.text; out.lang = 'en'; out.setAttribute('aria-label', T('The comment, in English'));
    said.id = 'said'; said.setAttribute('role', 'status'); said.textContent = S.said ? S.said() : '';
    a.href = R.link(p.number); a.target = '_blank'; a.rel = 'noopener noreferrer';
    const who = el('label', 'who'), box = el('input'); box.type = 'checkbox'; box.id = 'model'; box.checked = S.model;
    who.append(box, ' ' + T('A program reads here, not a person: say so in the comment')); out.value = S.model ? S.asModel : S.text;
    box.onchange = () => { S.model = box.checked; out.value = S.model ? S.asModel : S.text; S.said = null; said.textContent = ''; };
    const copy = btn(T('Copy the comment'), 'main', async () => {
      let ok = false;
      try { await navigator.clipboard.writeText(out.value); ok = true; } catch (e) { out.focus(); out.select(); try { ok = document.execCommand('copy'); } catch (x) { ok = false; } }
      S.said = ok ? () => T('The comment is copied.') : () => T('The copy did not work. The text is selected: copy it yourself.'); said.textContent = S.said();
    });
    room.replaceChildren(el('h2', '', T('Your comment is ready')), title, out, who, copy, a, said,
      el('p', 'small', T('Nothing is sent from here. If you like, post the comment yourself, with your GitHub account: open the change, put the text into the field at the end of the page and press “Comment”.')),
      el('p', 'small', T('The page writes in English, because the author reads English. Your own words stay as you wrote them. You can change everything on GitHub.')),
      count(), btn(T('Read another change'), '', () => go('pick')));
    out.style.height = Math.min(600, out.scrollHeight + 6) + 'px';
  }
  function drawClosed() {
    $('room').replaceChildren(el('h2', '', T('This change is not open any more')),
      el('p', '', T('Change #{n} was closed or taken into the project while you were here. Please choose another one.', {n: S.pr.number})), btn(T('Back to the choice'), 'main', () => go('pick')));
  }

  function draw() {
    source(); $('now').textContent = S.now ? S.now() : '';
    ({pick: drawPick, text: drawText, result: drawResult, closed: drawClosed})[S.view]();
  }
  function go(view) { S.view = view; say(null); draw(); focus($('room').querySelector('h2')); }

  let busy = false;
  async function open(number) {
    const p = S.list.find(x => x.number === number); if (!p || !p.trusted || busy) return;
    busy = true; say(() => T('Opening change #{n}…', {n: number}));
    let d = S.sizes[number] || null;
    try { if (S.src === 'live') d = await detail(number); } finally { busy = false; }
    S.pr = p; S.step = 0; S.answers = []; S.quote = S.own = ''; S.whole = false; S.wordsOpen = false; S.text = '';
    if (d === 'closed') { S.list = S.list.filter(x => x.number !== number); S.size = null; return go('closed'); }
    S.size = d; go('text');
  }

  I18N.on(draw);
  draw();
  try {
    const all = await Store.all();
    for (const r of all) if (r.by === 'reading-room' && r.type === 'reading' && Number.isInteger(r.data.pr)) S.read.add(r.data.pr);
    S.kept = !!window.indexedDB && await new Promise(ok => { try { const q = indexedDB.open('fu-store'); q.onsuccess = () => { q.result.close(); ok(true); }; q.onerror = () => ok(false); } catch (e) { ok(false); } });
  } catch (e) { console.warn(e); S.kept = false; }
  await load();
  draw();
})();
