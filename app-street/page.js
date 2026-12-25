'use strict';
/* One page for all houses of the street. A house is one file, houses/<id>.json; nothing here knows a framework by name.
   Which rule decides is asked from the engine of the configuration map, who really answered stands in the house ("got"). */
const Street = {
  /* who answers a door: the engine names the road, the recorded status says if anybody was at home */
  who: (end, got) => got.status === 404 ? 'none' : end.kind === 'file' ? 'file' : 'app',
  /* what a rule asks of the address, as it stands in the configuration */
  rule: step => { const u = step.m.get('match')?.m.get('uri'); return u ? (u.a || [u]).map(x => x.v).join('  ') : ''; },
  /* the way of a letter in words: [English text, values, the pattern of a rule] */
  way(trace, end, got) {
    const out = [];
    for (const s of trace) {
      if (s.at === 'step') out.push([s.ok ? 'Rule {n} fits.' : 'Rule {n} does not fit.', {n: s.i + 1}, Street.rule(s.node)]);
      if (s.at === 'share') out.push([s.is === 'file' ? 'The file {file} is there.' : 'There is no file {file}.', {file: s.file}]);
      if (s.at === 'fallback') out.push(['The rule has a second choice for this case, the “fallback”.', {}]);
      if (s.at === 'app') out.push(['The letter goes to the application, entrance “{to}”.', {to: end.target || end.app}]);
      if (s.at === 'proxy') out.push(['The router passes the letter on to {to}.', {to: end.to}]);
    }
    out.push([got.title ? 'Answer {status}, page “{title}”.' : 'Answer {status}.', got]);
    return out;
  }
};
if (typeof module !== 'undefined') module.exports = Street;
else (async () => {
  const $ = id => document.getElementById(id), T = I18N.t, read = async f => { const r = await fetch(f); if (!r.ok) throw new Error(f + ': ' + r.status); return r.json(); };
  const el = (tag, text, more = {}) => Object.assign(document.createElement(tag), {textContent: text, ...more});
  const pick = (text, on, go) => { const b = el('button', text, {type: 'button', className: 'pick', onclick: go}); b.setAttribute('aria-pressed', on); return b; };
  const link = (text, href) => el('a', text, {href, target: '_blank', rel: 'noopener'});
  const CODE = 'https://github.com/freeunitorg/freeunit/blob/1.37.3/';
  /* houses/<id>.next.json is a new version that only ?try=<id> shows */
  const load = async id => typeof Flags !== 'undefined' && Flags.trying(id) ? read(`houses/${id}.next.json`).catch(() => read(`houses/${id}.json`)) : read(`houses/${id}.json`);
  let houses, house, root, door = null, guess = null; const done = new Set();
  let crowd = null, step = 0, run = 0; const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const REST = 50;                                 /* the picture before the first letters are sent: 50 ms after the start */

  function show(n) { step = n; $('one').innerHTML = Scene.one(house.scene, n); [...$('steps').children].forEach((li, i) => li.classList.toggle('now', i === Math.round(n))); }
  const eight = t => { $('crowd').innerHTML = Scene.crowd(crowd, t); };
  function stop() { cancelAnimationFrame(run); eight(REST); }
  /* frame(seconds) draws and says if it goes on */
  function move(frame) { stop(); const from = performance.now(), go = now => { if (frame(Math.max(0, now - from) / 1000)) run = requestAnimationFrame(go); }; run = requestAnimationFrame(go); }
  $('play8').onclick = () => move(s => { eight(s * 100); return s * 100 < crowd.all + 50; });
  $('play1').onclick = () => { const last = Scene.steps(house.scene).length - 1; move(s => { const k = Math.floor(s / 2), f = Math.max(0, s / 2 % 1 * 2.5 - 1.5), n = Math.min(last, k + f * f * (3 - 2 * f)); show(n); return n < last; }); };
  $('next').onclick = () => { stop(); show((Math.round(step) + 1) % Scene.steps(house.scene).length); };
  const quiet = () => { $('play1').hidden = $('play8').hidden = calm.matches; }; calm.addEventListener('change', quiet); quiet();


  function street() {
    $('street').replaceChildren(...houses.map(h => {
      const b = pick('', h === house, () => { location.hash = h.id; }), c = el('canvas', ''); b.className = ''; c.setAttribute('aria-hidden', 'true');
      Figure.paint(c, [{figure: h.figure, at: [0, 0, 0]}], {w: 120, h: 110, fov: 10, pitch: .25, dist: 27, look: [0, 1.9, 0]}); b.append(c); b.append(h.name); return b;
    }));
  }
  function draw() {
    street();
    $('name').textContent = house.name; $('does').textContent = T(house.does);
    $('doors').replaceChildren(...house.doors.map(d => { const b = pick(d.ask, d === door, () => { door = d; guess = null; draw(); $('doors').querySelector('[aria-pressed=true]').focus(); }); b.classList.toggle('done', done.has(house.id + d.ask)); return b; }));
    $('ask').hidden = !door; $('answer').hidden = !guess;
    if (door) {
      const {trace, end} = Engine.send(root, {target: door.ask}, {files: house.disk}), who = Street.who(end, door.got);
      const names = {file: T('The router, with a file'), app: T('The application: {name}', {name: house.name}), none: T('Nobody: 404')};
      $('who').replaceChildren(...Object.keys(names).map(k => pick(names[k], k === guess, () => { guess = k; done.add(house.id + door.ask); draw(); $('who').querySelector('[aria-pressed=true]').focus(); })));
      if (guess) {
        $('verdict').className = guess === who ? 'right' : 'wrong';
        $('verdict').textContent = guess === who ? T('Right!') : T('Not quite. The answer: {who}.', {who: names[who]});
        $('way').replaceChildren(...Street.way(trace, end, door.got).map(([s, v, rule]) => { const li = el('li', T(s, v)); if (rule) li.append(' ', el('code', rule)); return li; })); $('says').textContent = T(door.says);
      }
    }
    $('ways').replaceChildren(...house.scene.crowd.map(c => pick(T(c.title), c === crowd, () => { crowd = c; stop(); draw(); $('ways').querySelector('[aria-pressed=true]').focus(); })));
    for (const b of $('ways').children) b.classList.add('go');
    $('crowdsays').textContent = T(crowd.says); $('times').replaceChildren(...house.scene.crowd.map(c => el('li', T('{title}: all answered after {ms} ms', {title: T(c.title), ms: c.all}))));
    $('steps').replaceChildren(...Scene.steps(house.scene).map(s => { const li = el('li', ''); li.append(el('b', T(s.title)), s.ms ? ' ' + T('({ms} ms)', {ms: s.ms.toLocaleString(I18N.code)}) : '', el('br'), T(s.say)); if (s.code) li.append(' ', link(s.code[1] + '()', CODE + s.code[0] + '#L' + s.code[2])); return li; }));
    show(step);
    $('facts').replaceChildren(...house.facts.map(f => { const li = el('li', T(f.text)); if (f.doc) li.append(' ', link(T('In the documentation'), f.doc)); return li; }));
    $('config').textContent = JSON.stringify(house.config, null, 4);
  }
  function enter() {
    const id = decodeURIComponent(location.hash.slice(1)), was = house; house = houses.find(h => h.id === id) || houses[0];
    if (house === was) return;
    root = Engine.parse(JSON.stringify(house.config)); door = guess = null; crowd = house.scene.crowd[0]; step = 0; draw(); stop(); if (was) $('name').focus();
  }
  try {
    houses = await Promise.all((await read('houses/index.json')).map(load)); await I18N.start();
    enter(); addEventListener('hashchange', enter); I18N.on(draw);
  } catch (e) { $('error').textContent = String(e.message); throw e; }
})();
