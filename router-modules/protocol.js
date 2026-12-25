'use strict';
/*
 * The constructor of protocol scenes. One template for all: entry, handling, answer. A protocol gives only its details, in houses/<id>.json:
 *
 *   "about"  what the house is, one text
 *   "scene"  {kind: 'protocol', way: 'bridge' | 'rails' | 'ice', carrier: 'walk' | 'wagon' | 'sled', gate: 'tls' | 'quic',
 *             streams: 'one by one' | 'together', loss: 'all' | 'own',          the rules of the motion, model.js
 *             entry, handling, answer: [{at: [moment, seconds], hot: [places], say}],
 *             wire: {text | hex, note}, end: [moment, seconds]}
 *   moment:  Gate, Parse, First (part of an answer), Next (request), table, core, work; without "at" the scene begins
 *
 * install(houses) makes a tab, the captions, the rules and the sample on the wire of every house that has a scene. Texts are English keys of lang/.
 */
const PROTOCOL = (() => {
  const PHASES = [['entry', 'Entry'], ['handling', 'Handling'], ['answer', 'Answer']], SET = {kind: ['protocol'], way: ['bridge', 'rails', 'ice'], carrier: ['walk', 'wagon', 'sled'], gate: ['tls', 'quic'], streams: ['one by one', 'together'], loss: ['all', 'own']};
  const moment = (id, [name, plus]) => ev => (id + name in ev ? ev[id + name] : ev[name]) + plus;

  /* What is wrong with a description: a list of words for its author, empty when all is well. */
  function faults(h) {
    const s = h.scene, bad = [];
    for (const k in SET) if (!SET[k].includes(s[k])) bad.push(`${k}: ${s[k]}`);
    if (!h.about) bad.push('about');
    for (const [k] of PHASES) if (!s[k]?.length) bad.push(k + ' is empty'); else for (const x of s[k]) if (!x.say || !x.hot) bad.push(k + ': say or hot');
    if (!s.wire?.note || !(s.wire.text || s.wire.hex)) bad.push('wire');
    return bad;
  }
  function story(h, lane) {
    const s = h.scene, id = h.id, steps = PHASES.flatMap(([phase]) => s[phase].map(x => ({phase, hot: x.hot, say: x.say, at: x.at ? moment(id, x.at) : () => 0})));
    return {id, n: h.name, protocol: true, view: 'plan', box: [-19.5, 9, lane * 6 - 9.2, lane * 6 - 2.8], show: ['client', id, s.gate, 'table', 'core'], wire: id, sim: () => MODEL.simulate({protos: [id]}), ...(s.end ? {until: moment(id, s.end)} : {}), steps};
  }
  function install(houses) {
    const list = houses.filter(h => h.scene?.kind === 'protocol'), at = STORIES.findIndex(s => s.id === 'site') + 1;
    for (const h of list) { const bad = faults(h); if (bad.length) throw new Error(`houses/${h.id}.json: ${bad.join(', ')}`); MODEL.rules[h.id] = h.scene; WIRE[h.id] = h.scene.wire; PLACE_TEXT[h.id] = [h.name, h.about]; }
    STORIES.splice(at, 0, ...list.map(story));
  }

  /* The scene without 3D: its lane as a picture and the three parts side by side. */
  function draw(box, s, houses, T, still) {
    const lane = node('div', 'lane'), row = node('div', 'phases'), w = WIRE[s.wire];
    drawRoad(lane, {open: true, lock: true, speaks: s.id, options: {h2: true}}, houses, T, still, [s.id]);
    for (const [k, name] of PHASES) { const c = node('section'); c.append(node('h2', '', T(name)), ...houses[s.id].scene[k].map(x => node('p', '', T(x.say)))); row.append(c); }
    box.replaceChildren(node('h2', '', T(s.n)), node('p', '', T(PLACE_TEXT[s.id][1])), node('p', 'soft', T('How it is meant to be. What is ready: see "{s}"', {s: T(STORIES.find(x => x.id === 'site').n)})), lane, row, node('h2', '', T('On the wire')), node('pre', '', w.text ? w.text.trimEnd() : w.hex), node('p', '', T(w.note)));
  }

  /* Every scene has its own address, #h2 or #build-<choices>, so a link or a reload brings back the same place. */
  function wanted(name = location.hash.slice(1)) {
    const options = name.startsWith('build-') ? ASSEMBLE.fromName(name.slice(6)) : null;
    return {options, config: name.startsWith('config-') ? name.slice(7) : null, story: STORIES.find(s => s.id === name || (name === 'live' && s.flow) || (s.configs && name.startsWith('config-'))) || STORIES[0]};
  }
  const address = name => { try { history.replaceState(null, '', '#' + name); } catch (e) { /* a frame that forbids it */ } };
  return {PHASES, faults, story, install, draw, wanted, address};
})();
if (typeof module !== 'undefined') module.exports = PROTOCOL;
