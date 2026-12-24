'use strict';
/* The Bug Catcher: real fixes of FreeUnit, taken out and put back, with the test that catches the bug. Recorded runs. */
const SHELVES = ['http', 'settings', 'python'];
const WORK = {
  id: 'bug-catcher', file: 'data/work.json', format: 'fu-bugs/1', record: 'fu-bugs-check/1', open: true, keepOrder: true,
  hint: 'A good test fails without the fix and passes with it.',
  names: {http: 'Answers over HTTP', settings: 'Settings', python: 'Python'},
  words: {ok: 'Caught: {n}', wait: 'Waits: {n}', old: 'Got away: {n}', fake: 'False: {n}'},
  say: {before: 'The net is empty, the bugs are still flying.', way: 'The Bug Catcher is on the way.', go: 'Catch the bugs',
    when: 'These are recorded runs from {date}, source at {ref}. The tests do not run in your browser.',
    fake: 'This test passes even without the fix, so it catches nothing. The Changeling was here.', caught: 'The Bug Catcher has found tests that catch nothing: {n}.', fine: 'Every test fails without its fix and passes with it. That is how you know that it catches the bug.'},
  shapes(shape, C) {
    const jar = (glass, lid, more) => shape(m => { m.cyl(.3, .3, .5, 10, glass, 0, .3, 0); m.cyl(.32, .32, .1, 10, lid, 0, .6, 0); if (more) more(m); });
    const bug = (m, col, y) => { m.ball(.17, col, 0, y, .22, {sy: .8}, 1); m.ball(.09, C.dark, 0, y + .06, .37); for (const s of [-1, 1]) for (const k of [-.08, .04]) m.box(.16, .03, .03, C.dark, s * .18, y - .04 + k, .26, {rz: s * .4}); };
    return {box: {none: shape(m => { bug(m, C.stone, .5); for (const s of [-1, 1]) m.box(.26, .03, .18, C.pale, s * .2, .66, .16, {rz: s * .5}); }), ok: jar(0x8fd6c4, C.gold, m => bug(m, C.red, .28)), wait: jar(0x4f8fa8, 0x9fd8e6), old: jar(0x5b4636, C.red),
      fake: jar(0x8fd6c4, C.red, m => { m.box(.1, .6, .06, C.red, 0, .32, .34, {rz: .8}); m.box(.1, .6, .06, C.red, 0, .32, .34, {rz: -.8}); })}};
  },
  scene(m, C, w) {                                   /* bushes and a lantern where bugs like to sit */
    for (const [x, z] of [[-w + 1.2, 3.9], [w - 1.3, 4.4], [w - 2.4, 5]]) { m.ball(.6, C.pine, x, .3, z, {sy: .8}, 1); m.ball(.4, C.pine2, x + .5, .2, z + .2, {sy: .8}, 1); m.ball(.3, C.snow, x, .72, z, {sy: .5}, 1); }
    m.box(.12, 2.4, .12, C.iron, -w + 2.4, 1.2, 4.6); m.box(.34, .4, .34, C.copper, -w + 2.4, 2.5, 4.6); m.ball(.16, C.gold, -w + 2.4, 2.5, 4.6);
  }
};
function judge(data) {
  const room = Object.fromEntries(SHELVES.map(s => [s, []]));
  for (const b of data.bugs) {
    const catches = b.broken.failed > 0 && b.broken.passed === 0, heals = b.fixed.failed === 0 && b.fixed.passed > 0;
    room[b.group].push({id: b.id, name: b.id, say: b.what, tone: catches && heals ? 'ok' : 'old', fake: !catches, state: '',
      lines: [{t: 'The fix came with version {v}.', v: {v: b.version}}, {t: 'Without the fix, passed: {p}, failed: {f}', v: {p: b.broken.passed, f: b.broken.failed}, strong: true}, ...(b.broken.failed ? [{code: b.broken.line, kind: 'bad'}] : []),
        {t: 'With the fix, passed: {p}, failed: {f}', v: {p: b.fixed.passed, f: b.fixed.failed}, strong: true}, {t: 'The test:'}, {code: b.test}, {t: 'What the fix changes, a part of it:'}, {code: b.file + '\n' + b.diff.join('\n'), kind: 'good'}],
      more: 'https://github.com/freeunitorg/freeunit/commit/' + b.commit});
  }
  return room;
}
/* The Changeling makes one test useless: it passes without the fix too */
function prank(data) { const d = structuredClone(data), b = d.bugs.find(b => b.id === 'compression-level'); if (b) b.broken = {...b.broken, passed: 1, failed: 0}; return d; }
if (typeof module !== 'undefined') module.exports = {WORK, SHELVES, judge, prank};
