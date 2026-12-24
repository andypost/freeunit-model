'use strict';
/* The Elder: how far each change of the next version has come. The place is counted from the facts: is it merged, does the release hold a copy of it. */
const SHELVES = ['write', 'check', 'main', 'release'];
const boxOf = c => c.copy ? 'release' : c.merged ? 'main' : c.draft ? 'write' : 'check';
const WORK = {
  id: 'elder', moves: true, file: 'data/work.json', format: 'fu-elder/1', record: 'fu-elder-check/1', folded: true,
  guess: {ask: 'A mistake is repaired, and the repair is accepted. When does everybody get it?', options: ['At once', 'Only with the next version', 'After a day'], right: 1, yes: 'Right. Until then it waits here, with the Elder.', no: 'Not yet: it has to get into a version first. Look how it goes.'},
  hint: 'Look at the release: every change there must have a copy.',
  names: {write: 'Being written', check: 'Being checked', main: 'Accepted', release: 'In the release'},
  words: {ok: 'In the release: {n}', wait: 'Still on the way: {n}', old: 'Held up by a check: {n}', fake: 'In a wrong place: {n}'},
  say: {before: 'The Elder is opening the book of the next version.', way: 'The Elder is turning the pages.', go: 'Open the book',
    when: 'The changes for version {ref} as they were on {date}. It is a copy, the page fetches nothing.',
    fake: 'This change stands in the release, but the release has no copy of it. The Changeling was here.', caught: 'The Elder has found changes in a wrong place: {n}.', fine: 'The book is read. What stands in the release comes to everybody with the next version.'},
  shapes(shape, C) {
    const book = (cover, mark, more) => shape(m => { m.box(.62, .5, .18, cover, 0, .32, 0, {b: .03}); m.box(.56, .44, .12, C.cream, .04, .32, .02); m.box(.1, .52, .2, mark, -.27, .32, 0, {b: .02}); m.box(.26, .07, .03, mark, .06, .42, .1); if (more) more(m); });
    return {box: {none: book(C.stone, C.stone2), ok: book(0x2c5f9e, C.gold, m => m.ball(.09, C.gold, .06, .24, .1)), wait: book(0x9fd8e6, 0x24505c), old: book(0x5b4636, C.red),
      fake: book(C.cream, C.red, m => { m.box(.1, .6, .06, C.red, 0, .32, .16, {rz: .8}); m.box(.1, .6, .06, C.red, 0, .32, .16, {rz: -.8}); })}};
  },
  scene(m, C, w) {                                   /* a desk with the open book, and a sledge that waits for the version */
    const x = -w + 1.5; m.box(1.5, .12, .9, C.wood2, x, 1, 4.2, {b: .03}); for (const a of [-.6, .6]) for (const b of [-.3, .3]) m.box(.12, 1, .12, C.wood3, x + a, .5, 4.2 + b); m.box(.46, .05, .6, C.cream, x - .24, 1.1, 4.2, {rz: .12}); m.box(.46, .05, .6, C.cream, x + .24, 1.1, 4.2, {rz: -.12}); m.box(.07, .07, .62, C.red, x, 1.12, 4.2);
    const s = w - 1.8; for (const z of [4, 4.9]) m.box(2, .1, .1, C.wood3, s, .1, z); m.box(1.7, .14, 1.1, C.wood2, s, .34, 4.45); m.box(.8, .6, .7, 0x2c5f9e, s, .72, 4.45, {b: .04}); m.box(.84, .1, .16, C.gold, s, .74, 4.45); m.box(.16, .64, .74, C.gold, s, .72, 4.45);
  },
  extra(box, {T, el, data}) {
    const p = el('p', 'small'), a = el('a', '', T('The version on GitHub')); a.href = 'https://github.com/freeunitorg/freeunit/' + (data.big ? 'pull/' + data.big : 'releases'); a.target = '_blank'; a.rel = 'noopener'; p.append(a);
    box.replaceChildren(el('h2', '', T('What comes next')), el('p', 'small', T('Version {ref} is put together as one big change. Its last checks run over everything at once. Then a person gives it out.', {ref: data.ref})), p);
  }
};
function judge(data) {
  const room = Object.fromEntries(SHELVES.map(s => [s, []]));
  for (const c of data.changes) {
    const box = boxOf(c);
    room[c.box].push({id: '#' + c.n, name: '#' + c.n, href: 'https://github.com/freeunitorg/freeunit/pull/' + c.n, title: c.title, tone: box === 'release' ? 'ok' : box === 'check' && c.checks.failed ? 'old' : 'wait', fake: c.box !== box,
      lines: [c.merged ? {t: 'Accepted on {day}.', day: c.merged} : {t: c.draft ? 'The author is still writing it.' : 'Nobody has accepted it yet.'}, c.copy ? {t: 'Its copy in the release: {copy}.', v: {copy: c.copy}} : {t: 'The release has no copy of it.'},
        ...(box === 'check' ? [{t: 'Good: {ok}, failed: {failed}, still running: {running}.', v: c.checks}] : []), ...(box === 'main' ? [{t: 'It is copied into this version or waits for the one after it. A person decides that.', verdict: true}] : [])]});
  }
  return room;
}
/* The Changeling slips the newest change without a copy into the release */
function prank(data) { const d = structuredClone(data), c = d.changes.find(c => !c.copy); if (c) c.box = 'release'; return d; }
if (typeof module !== 'undefined') module.exports = {WORK, SHELVES, judge, prank, boxOf};
