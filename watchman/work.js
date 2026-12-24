'use strict';
/* The Watchman: the lights of the open pull requests. A light is judged again from the counted checks. */
const SHELVES = ['g0', 'g1', 'g2', 'rest'], OLD_LIGHT = 14;      /* days after which a green light says little: the main branch has moved on */
const WORK = {
  id: 'watchman', file: 'data/work.json', format: 'fu-watch/1', record: 'fu-watch-check/1',
  hint: 'Compare the colour with the count of the checks.',
  names: {rest: 'Without a version'},
  words: {ok: 'Green: {n}', wait: 'Old light or none: {n}', old: 'Red: {n}', fake: 'False: {n}'},
  say: {before: 'The Watchman has not climbed the tower yet.', way: 'The Watchman is on the way.', go: 'Look around',
    when: 'The lights as they were on {date}. It is a copy, the page fetches nothing.',
    fake: 'The lantern shines green, but some of the checks have failed. The Changeling was here.', caught: 'The Watchman has found false lights: {n}.', fine: 'The round is over. Every lantern shows what its checks say.'},
  shapes(shape, C) {
    const lamp = (frame, light, more) => shape(m => { m.box(.5, .1, .5, frame, 0, .06, 0, {b: .02}); m.box(.36, .46, .36, light, 0, .34, 0, {b: .06}); m.cone(.36, .26, 4, frame, 0, .7, 0, {ry: Math.PI / 4}); for (const x of [-.2, .2]) for (const z of [-.2, .2]) m.box(.05, .48, .05, frame, x, .34, z, {b: .01}); if (more) more(m); });
    return {box: {none: lamp(C.stone, C.stone2), ok: lamp(C.copper, C.gold), wait: lamp(0x3f6f83, 0x24505c, m => { m.cone(.1, .14, 8, 0x9fd8e6, 0, 1, 0, {rx: Math.PI}); m.cone(.1, .14, 8, 0x9fd8e6, 0, .88, 0); }), old: lamp(0x5b4636, C.red, m => { m.box(.08, .4, .05, C.white, 0, .34, .2, {rz: .8}); m.box(.08, .4, .05, C.white, 0, .34, .2, {rz: -.8}); }),
      fake: lamp(C.red, C.gold, m => { m.box(.1, .7, .06, C.red, 0, .38, .26, {rz: .8}); m.box(.1, .7, .06, C.red, 0, .38, .26, {rz: -.8}); })}};
  },
  scene(m, C, w) {                                   /* a small watch post with a bell */
    const x = -w + 1.1; for (const a of [-.5, .5]) for (const b of [-.5, .5]) m.box(.14, 2.6, .14, C.wood3, x + a, 1.3, -1.9 + b); m.box(1.5, .14, 1.5, C.wood2, x, 2.6, -1.9); m.cone(1.2, .9, 4, C.brick, x, 4, -1.9, {ry: Math.PI / 4}); for (const a of [-.5, .5]) for (const b of [-.5, .5]) m.box(.1, 1, .1, C.wood3, x + a, 3.1, -1.9 + b); m.cone(.3, .44, 10, C.gold, x, 3.2, -1.9);
  },
  /* a check that is red in many places at once is hardly the fault of each change */
  extra(box, {T, el, room}) {
    const n = {}; for (const id of SHELVES) for (const i of room[id]) for (const f of i.failed) (n[f] = n[f] || []).push(i.id);
    const top = Object.entries(n).filter(([, l]) => l.length > 2).sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1)).slice(0, 6), ul = el('ul'); ul.style.cssText = 'margin:8px 0 0;padding-left:20px';
    for (const [name, l] of top) { const li = el('li'), c = el('code', '', name); c.lang = 'en'; li.append(c, ': ' + l.length); ul.append(li); }
    box.replaceChildren(el('h2', '', T('Red in several places at once')), el('p', 'small', T('When one check is red in many changes, look at the check first. The number says in how many changes it has failed.')), ul);
  }
};
const LIGHT = {green: 'The lantern shines: green', red: 'The lantern shines: red', running: 'The lantern flickers: checks are running', none: 'The lantern is dark'};
const DAY = 864e5, light = p => p.checks.failed ? 'red' : p.checks.running ? 'running' : p.checks.ok ? 'green' : 'none';
function judge(data) {
  const room = Object.fromEntries(SHELVES.map(s => [s, []])); for (const i of [0, 1, 2]) WORK.names['g' + i] = data.groups[i] || '·';
  for (const p of data.prs) {
    const is = light(p), k = data.groups.indexOf(p.milestone), days = p.last ? Math.floor((Date.parse(data.at) - Date.parse(p.last)) / DAY) : 0, old = is === 'green' && days > OLD_LIGHT;
    room[k < 0 ? 'rest' : 'g' + k].push({id: '#' + p.n, name: '#' + p.n, href: 'https://github.com/freeunitorg/freeunit/pull/' + p.n, title: p.title, failed: p.failed, tone: is === 'red' ? 'old' : is === 'green' && !old ? 'ok' : 'wait', fake: p.light !== is,
      lines: [{t: LIGHT[p.light], claim: true}, ...(p.draft ? [{t: 'This is a draft.'}] : []), is === 'none' ? {t: 'No check has run.'} : {t: 'Good: {ok}, failed: {failed}, still running: {running}.', v: p.checks}, ...(p.failed.length ? [{code: p.failed.slice(0, 6).join('\n') + (p.failed.length > 6 ? '\n+ ' + (p.failed.length - 6) : ''), kind: 'bad'}] : []),
        ...(old ? [{t: 'The last check was {n} days ago. Run the checks again before you trust this light.', v: {n: days}, verdict: true}] : [])]});
  }
  return room;
}
/* The Changeling hangs a green light over the newest red change */
function prank(data) { const d = structuredClone(data), p = d.prs.find(p => p.light === 'red'); if (p) p.light = 'green'; return d; }
if (typeof module !== 'undefined') module.exports = {WORK, SHELVES, judge, prank, light};
