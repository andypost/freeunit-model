'use strict';
/* The Sweeper: open tasks by the days since anything last moved in them. */
const SHELVES = ['week', 'month', 'quarter', 'older'], TILL = [7, 30, 90, Infinity], DAY = 864e5;
const WORK = {
  id: 'sweeper', moves: true, file: 'data/work.json', format: 'fu-sweep/1', record: 'fu-sweep-check/1',
  hint: 'Compare the two dates: a task cannot move before it is written.',
  names: {week: 'Moved this week', month: 'Up to a month', quarter: 'Up to three months', older: 'Quiet for longer'},
  words: {ok: 'In motion: {n}', wait: 'Quiet: {n}', old: 'Forgotten: {n}', fake: 'With a false date: {n}'},
  say: {before: 'Snow lies on the yard, and the tasks under it.', way: 'The Sweeper is on the way.', go: 'Sweep the yard',
    when: 'The open tasks as they were on {date}. It is a copy, the page fetches nothing.',
    fake: 'By its dates this task moved before it was written. That cannot be. The Changeling was here.', caught: 'The Sweeper has found tasks with a false date: {n}.', fine: 'The yard is swept. A quiet task is not a finished one: somebody has to read it and say what comes next.'},
  shapes(shape, C) {
    const heap = (paper, snow, more) => shape(m => { m.box(.62, .5, .1, paper, 0, .32, 0, {b: .02}); for (const y of [.22, .32, .42]) m.box(.4, .03, .03, C.dark, 0, y, .06); if (snow) { m.ball(.42, C.snow, 0, .1, .05, {sy: snow}, 1); if (snow > 1) m.ball(.3, C.white, .1, .55, 0, {sy: .6}, 1); } if (more) more(m); });
    return {box: {none: heap(C.stone, .8), ok: heap(C.cream, 0, m => m.ball(.07, C.gold, 0, .54, .06)), wait: heap(0x9fd8e6, .6), old: heap(0x8a6a50, 1.1, m => m.ball(.08, C.red, 0, .5, .14)),
      fake: heap(C.cream, 0, m => { m.box(.1, .6, .06, C.red, 0, .32, .12, {rz: .8}); m.box(.1, .6, .06, C.red, 0, .32, .12, {rz: -.8}); })}};
  },
  scene(m, C, w) {                                   /* heaps of snow, a shovel and a barrow */
    for (const [x, z, r] of [[-w + 1.1, 3.8, .7], [-w + 2, 4.7, .5], [w - 1.1, 3.6, .6]]) m.ball(r, C.white, x, .1, z, {sy: .9}, 1);
    m.box(.08, 1.7, .08, C.wood, -w + 1.2, 1.2, 3.9, {rz: .2}); m.box(.5, .5, .06, C.iron, -w + 1.4, .5, 3.95, {rz: .2});
    const x = w - 2, z = 4.7; m.box(1.2, .5, .8, C.wood2, x, .65, z, {b: .05}); m.cyl(.28, .28, .1, 10, C.iron, x - .7, .3, z, {rx: Math.PI / 2}); for (const s of [-.3, .3]) m.box(.9, .06, .06, C.wood3, x + .9, .7, z + s, {rz: .15}); m.ball(.5, C.white, x, .9, z, {sy: .6}, 1);
  },
  extra(box, {T, el, room}) {
    const l = room.older.filter(i => !i.fake && !i.planned).slice(0, 5), ul = el('ul'); ul.style.cssText = 'margin:8px 0 0;padding-left:20px';
    for (const i of l) { const li = el('li'), a = el('a', '', i.name); a.href = i.href; a.target = '_blank'; a.rel = 'noopener'; a.style.color = 'var(--gold)'; const t = el('span', '', ' ' + i.title); t.lang = 'en'; li.append(a, t); ul.append(li); }
    box.hidden = !l.length; box.replaceChildren(el('h2', '', T('Where to take up the broom')), el('p', 'small', T('The oldest tasks without a version. Read one: is it still true? Write there what you have seen: that alone wakes it up.')), ul);
  }
};
const daysOf = (i, at) => Math.floor((Date.parse(at) - Date.parse(i.updated)) / DAY), place = d => SHELVES[TILL.findIndex(t => d <= t)];
function judge(data) {
  const room = Object.fromEntries(SHELVES.map(s => [s, []]));
  for (const i of data.issues) {
    const d = daysOf(i, data.at), where = place(Math.max(0, d));
    room[where].push({id: '#' + i.n, name: '#' + i.n, href: 'https://github.com/freeunitorg/freeunit/issues/' + i.n, title: i.title, planned: !!i.milestone, tone: d <= 30 ? 'ok' : d <= 90 ? 'wait' : 'old', fake: i.updated < i.created || i.updated > data.at,
      lines: [{t: 'Written on {day}', day: i.created}, {t: 'Last moved on {day}', day: i.updated}, {t: 'Comments: {n}.', v: {n: i.talk}}, i.milestone ? {t: 'Planned for version {v}.', v: {v: i.milestone}} : {t: 'No version is planned for it.'}]});
  }
  return room;
}
/* The Changeling writes a last day that lies before the first one */
function prank(data) { const d = structuredClone(data), i = d.issues[Math.floor(d.issues.length / 2)]; if (i) i.updated = new Date(Date.parse(i.created) - 40 * DAY).toISOString().slice(0, 19) + 'Z'; return d; }
if (typeof module !== 'undefined') module.exports = {WORK, SHELVES, judge, prank};
