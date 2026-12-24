'use strict';
/* The Changeling: spoils the data of the other residents, one thing at a time, and counts who notices. Everything runs again on this page.
   RESIDENTS (town.js) holds the judges of the others, the same code as on their own pages. */
const SHELVES = ['label', 'both'];
const TOWN = typeof module !== 'undefined' ? require('./town.js') : RESIDENTS;
const spoil = (list, change) => data => data[list].flatMap((x, i) => { const f = change(x, i, data); return f ? [() => { const d = {...data, [list]: [...data[list]]}; d[list][i] = f(structuredClone(x)); return d; }] : []; });
const later = at => new Date(Date.parse(at) - 864e5).toISOString().slice(0, 19) + 'Z';
/* what he does to whom; every entry gives one spoiled copy of the data per thing that can be spoiled */
const TRICKS = {
  guest: {label: ['A failed step says that it worked.', spoil('steps', s => s.exit && (x => ({...x, exit: 0})))], both: ['The step says that it worked, and the output is replaced too.', spoil('steps', s => s.exit && (x => ({...x, exit: 0, out: ['done']})))]},
  'bug-catcher': {label: ['A test passes without the fix.', spoil('bugs', () => x => ({...x, broken: {...x.broken, passed: 1, failed: 0}}))]},
  watchman: {label: ['A lantern shines green over failed checks.', spoil('prs', p => p.checks.failed && (x => ({...x, light: 'green'})))], both: ['The lantern shines green, and the failed checks are rubbed out too.', spoil('prs', p => p.checks.failed && (x => ({...x, light: 'green', failed: [], checks: {...x.checks, ok: x.checks.ok + x.checks.failed, failed: 0}})))]},
  storekeeper: {label: ['An outdated library carries the label “fresh”.', spoil('libraries', l => l.state === 'update' && (x => ({...x, state: 'fresh'})))], both: ['The label says “fresh”, and the newest version is rubbed out too.', spoil('libraries', l => l.state === 'update' && (x => ({...x, state: 'fresh', newest: x.pinned, line_newest: x.pinned})))]},
  sweeper: {label: ['A task moved before it was written.', spoil('issues', () => x => ({...x, updated: '2020-01-01T00:00:00Z'}))], both: ['An old task looks as if it moved yesterday.', spoil('issues', (i, k, d) => i.updated < later(d.at) && (x => ({...x, updated: later(d.at)})))]},
  postwoman: {label: ['A letter lies in a wrong box.', spoil('letters', l => x => ({...x, box: l.box === 'docs' ? 'core' : 'docs'}))], both: ['The letter lies in a wrong box, and its list of files is replaced too.', spoil('letters', l => l.box !== 'docs' && (x => ({...x, box: 'docs', lines: {core: 0, languages: 0, tools: 0, tests: 0, docs: 9}})))]},
  doubter: {label: ['A refuted claim is called right.', spoil('claims', c => c.verdict === 'wrong' && (x => ({...x, verdict: 'right'})))], both: ['The claim is called right, and the result of the check is changed too.', spoil('claims', c => c.verdict === 'wrong' && (x => ({...x, verdict: 'right', check: {...x.check, holds: true}})))]}
};
const NAMES = {guest: 'Guest with a suitcase', 'bug-catcher': 'Bug Catcher', watchman: 'Watchman', storekeeper: 'The Storekeeper', sweeper: 'Sweeper', postwoman: 'Postwoman', doubter: 'Doubter'};
const falses = (id, data) => Object.values(TOWN[id].judge(data)).flat().filter(i => i.fake).length;
const cache = new WeakMap();
function attempts(facts) {
  if (cache.has(facts)) return cache.get(facts); const out = {};
  for (const id in TRICKS) for (const kind in TRICKS[id]) { const copies = TRICKS[id][kind][1](facts[id]); out[kind + '/' + id] = {tried: copies.length, noticed: copies.filter(make => falses(id, make()) > 0).length}; }
  cache.set(facts, out); return out;
}
const WORK = {
  id: 'changeling', file: 'data/work.json', format: 'fu-pranks/1', record: 'fu-pranks-check/1', folded: true, keepOrder: true,
  /* a guess before the count; the judges of the residents decide which answer is right, see tests.mjs of the kit */
  guess: {ask: 'He swaps the label and also rubs out the facts. Who will notice?', options: ['Every resident', 'Almost nobody', 'Only the Doubter'], right: 1, yes: 'You guessed it. Now look how it goes.', no: 'It is worse than that. Look how it goes.'},
  hint: 'Whoever counts again notices a swapped label every time.',
  names: {label: 'He swaps only the label', both: 'He swaps the label and the facts'},
  words: {ok: 'Noticed every time: {n}', wait: 'Never noticed: {n}', old: 'Noticed only in part: {n}', fake: 'He boasts: {n}'},
  say: {before: 'The Changeling is hiding among the firs and waiting for you to look away.', way: 'The Changeling sneaks along the shelves.', go: 'Let the Changeling loose',
    when: 'The pranks are played on copies, here in your browser, with the facts of {date}. Nothing is changed in the project.',
    fake: 'The Changeling claims that {said} were noticed. Counted again, it is {real}. He makes himself out to be cleverer than he is.', caught: 'The Changeling has been caught boasting: {n}.', fine: 'A swapped label is noticed, because everybody counts again from the facts. If the facts are swapped too, only the source helps: follow the link and look there.'},
  shapes(shape, C) {
    const mask = (face, eyes, more) => shape(m => { m.ball(.3, face, 0, .36, 0, {sy: 1.15, sz: .5}, 1); for (const s of [-.11, .11]) { m.ball(.06, eyes, s, .42, .14); m.cone(.08, .24, 6, eyes, s * 1.9, .74, 0, {rz: -s * 2}); } m.box(.22, .05, .05, eyes, 0, .24, .15); if (more) more(m); });
    return {box: {none: mask(C.stone, C.stone2), ok: mask(C.cream, 0x7b3b52, m => m.torus(.4, .04, C.gold, 0, .4, 0)), wait: mask(0x9fd8e6, 0x24505c), old: mask(0x8a6a50, C.red), fake: mask(C.red, C.white)}};
  },
  scene(m, C, w) {                                   /* firs to hide behind and a chest of masks */
    for (const [x, z, h] of [[-w + 1, 3.6, 1.6], [-w + 1.9, 4.7, 1.2], [w - 1.1, 3.5, 1.5], [w - .9, -.4, 1.3]]) { m.box(.16, .4, .16, C.wood3, x, .2, z); m.cone(.7, h, 7, C.pine, x, .4 + h / 2, z); m.cone(.5, h * .7, 7, C.pine2, x, .8 + h * .75, z); m.ball(.16, C.snow, x, .8 + h * 1.1, z, {sy: .6}, 1); }
    const x = w - 2.4; m.box(1.1, .5, .7, C.wood2, x, .3, 4.6, {b: .04}); m.box(1.14, .1, .74, C.gold, x, .58, 4.6); m.ball(.2, C.cream, x - .2, .72, 4.6, {sz: .5}, 1); m.ball(.18, C.red, x + .2, .7, 4.65, {sz: .5}, 1);
  }
};
function judge(data) {
  const room = {label: [], both: []}, real = attempts(data.facts);
  for (const key in data.tries) {
    const [kind, id] = key.split('/'), r = real[key], s = data.tries[key];
    room[kind].push({id: key, name: id, say: NAMES[id], tone: r.noticed === r.tried ? 'ok' : r.noticed ? 'old' : 'wait', fake: r.noticed !== s.noticed || r.tried !== s.tried, fakeV: {said: `${s.noticed} / ${s.tried}`, real: `${r.noticed} / ${r.tried}`},
      lines: [{t: TRICKS[id][kind][0]}, {t: 'Tried: {tried}. Noticed: {noticed}.', v: s, strong: true}, ...(kind === 'both' && !r.noticed ? [{t: 'The resident cannot see this: all that lies here fits together. The link to the source shows the truth.', verdict: true}] : [])]});
  }
  return room;
}
/* Of course he plays one on himself: he claims that nobody noticed one of his tricks */
function prank(data) { return {...data, tries: {...data.tries, 'label/postwoman': {...data.tries['label/postwoman'], noticed: 0}}}; }
if (typeof module !== 'undefined') module.exports = {WORK, SHELVES, judge, prank, attempts};
