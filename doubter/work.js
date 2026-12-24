'use strict';
/* The Doubter: what models said about the code in public reviews, and what a check against the code said. */
const SHELVES = ['build', 'config', 'tests', 'languages'];
const WORK = {
  id: 'doubter', file: 'data/work.json', format: 'fu-doubt/1', record: 'fu-doubt-check/1', keepOrder: true, linkText: 'The conversation on GitHub',
  hint: 'Compare the label with what the command has answered.',
  names: {build: 'Building and checking', config: 'Settings', tests: 'Tests', languages: 'Languages'},
  words: {ok: 'Proved right: {n}', wait: 'Nobody has proved it: {n}', old: 'Turned out wrong: {n}', fake: 'False: {n}'},
  say: {before: 'The Doubter believes nobody yet, and has checked nobody.', way: 'The Doubter is on the way.', go: 'Check the claims',
    when: 'These are claims from public reviews and recorded checks, collected on {date}. No model is asked here.',
    fake: 'The label and the check disagree. The check decides. The Changeling was here.', caught: 'The Doubter has found false labels: {n}.', fine: 'All claims are checked. They sounded equally sure, and only the check told the right ones from the wrong.'},
  shapes(shape, C) {
    const bubble = (paper, mark, more) => shape(m => { m.box(.72, .46, .2, paper, 0, .42, 0, {b: .1}); m.cone(.13, .26, 6, paper, -.18, .14, 0, {rx: Math.PI}); if (more) more(m, mark); });
    const yes = (m, c) => { m.box(.1, .2, .06, c, -.1, .38, .12, {rz: .7}); m.box(.1, .36, .06, c, .08, .43, .12, {rz: -.6}); }, no = (m, c) => { m.box(.09, .4, .06, c, 0, .42, .12, {rz: .8}); m.box(.09, .4, .06, c, 0, .42, .12, {rz: -.8}); };
    return {box: {none: bubble(C.stone), ok: bubble(C.cream, C.pine, yes), wait: bubble(0x9fd8e6, 0x24505c, (m, c) => { for (const x of [-.18, 0, .18]) m.ball(.06, c, x, .42, .12); }), old: bubble(0x8a6a50, C.red, no), fake: bubble(C.red, C.white, no)}};
  },
  scene(m, C, w) {                                   /* a speaker's desk and a magnifier on a stand */
    const x = -w + 1.2; m.box(.9, 1.1, .7, C.wood2, x, .55, 3.8, {b: .04}); m.box(1.1, .1, .8, C.wood, x, 1.15, 3.8, {rx: .25}); m.box(.5, .04, .4, C.cream, x, 1.23, 3.85, {rx: .25});
    const s = w - 1.4; m.box(.1, 1.3, .1, C.wood3, s, .65, 4.3); m.torus(.45, .07, C.gold, s, 1.75, 4.3); m.cyl(.42, .42, .03, 14, 0x9fd8e6, s, 1.75, 4.3, {rx: Math.PI / 2});
  }
};
const TRUTH = {true: 'right', false: 'wrong', null: 'open'}, TONE = {right: 'ok', wrong: 'old', open: 'wait'};
const LABEL = {right: 'The label: right', wrong: 'The label: wrong', open: 'The label: not proved'};
function judge(data) {
  const room = Object.fromEntries(SHELVES.map(s => [s, []]));
  for (const c of data.claims) {
    const is = TRUTH[String(c.check.holds)];
    room[c.group].push({id: c.id, name: c.id, say: c.claim, tone: TONE[is], fake: c.verdict !== is, more: c.link,
      lines: [{t: c.model === 'a model' ? 'Said by a model, the review does not say which.' : 'Said by {model}.', v: {model: c.model}}, {t: 'The check:'}, {t: c.check.how}, {code: '$ ' + c.check.cmd + '\n\n' + c.check.out.join('\n'), kind: c.check.holds === false ? 'bad' : 'good'},
        {t: LABEL[c.verdict], strong: true}, {t: c.lesson, verdict: true}]});
  }
  return room;
}
/* The Changeling writes "right" on a claim that the check has refuted */
function prank(data) { const d = structuredClone(data), c = d.claims.filter(c => c.verdict === 'wrong')[1]; if (c) c.verdict = 'right'; return d; }
if (typeof module !== 'undefined') module.exports = {WORK, SHELVES, judge, prank};
