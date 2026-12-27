'use strict';
/* The board of the bots: a cabinet of equal cells, one for each bot, and what the desk says about it. Pure: the scene, the page, the still picture and the tests ask the same functions. */
const Board = (() => {
  const W = 2.5, H = 4, MOST = 24;   /* one cell in the units of the scene; how many bots stand in the cabinet: the others are in the list beside it */
  /* n cells in a field of w by h: as many columns as make a cell largest, and how large one unit of it is then */
  function pack(n, w, h) {
    let cols = 1, u = 0; for (let c = 1; c <= n; c++) { const v = Math.min(w / (c * W + .4), h / (Math.ceil(n / c) * H)); if (v > u * 1.001) [cols, u] = [c, v]; }
    return {cols, rows: Math.max(1, Math.ceil(n / cols)), u};
  }
  /* the cabinet of the scene, made for a picture a little wider than high */
  const grid = n => pack(n, 1.45, 1);
  /* where the bot k stands: x from the middle of the cabinet, y the floor of its cell. From the top row to the bottom one; what is left over in the last row stays empty, for the next bots */
  const seat = (k, n) => { const {cols, rows} = grid(n); return {x: (k % cols - (cols - 1) / 2) * W, y: (rows - 1 - Math.floor(k / cols)) * H}; };
  /* the whole cabinet keeps its size, the cells give way */
  const scale = n => { const {cols, rows} = grid(n); return Math.min(6.6 / (cols * W), 5.2 / (rows * H)); };
  const ROOM = [88, 60];   /* pixels above and below the cabinet for the name of the place and the buttons of the map */
  /* the same in a flat picture of w by h pixels: the left upper corner and the size of every cell, the empty ones of the last row too */
  function flat(n, w, h) {
    const high = Math.max(80, h - ROOM[0] - ROOM[1]), {cols, rows, u: most} = pack(n, w, high), u = Math.min(80, most);
    return Array.from({length: cols * rows}, (_, k) => ({x: w / 2 + (k % cols - cols / 2) * W * u, y: ROOM[0] + (high - rows * H * u) / 2 + Math.floor(k / cols) * H * u, w: W * u, h: H * u}));
  }

  /* ---- what lies on the table of a bot ---- */
  const KINDS = ['asked', 'taken', 'job', 'sent'], STAND = ['taken', 'asked', 'job', 'sent'];   /* the order of the jobs: what waits for the bot comes first; and which one says how it stands with the bot */
  const list = x => Array.isArray(x) ? x.filter(j => j && j.title) : [];
  /* one answer of the desk, of the page of one bot or of the common one. Every kind of job is counted; the letters that wait for our check come newest first. A job that lies ready counts once, also when the desk does not send "hand" */
  function read(j) {
    const done = list(j.done).slice(0, 5), hand = list(j.hand).filter(x => KINDS.includes(x.state));
    if (j.job && j.title && !hand.some(x => x.job === j.job)) hand.push({job: j.job, title: j.title, state: 'job', again: done.some(x => x.state !== 'accepted' && x.title === j.title)});
    const count = Object.fromEntries(KINDS.map(k => [k, Math.max(hand.filter(x => x.state === k).length, k !== 'job' && j.count && +j.count[k] || 0)]).filter(([, n]) => n));
    hand.sort((a, b) => KINDS.indexOf(a.state) - KINDS.indexOf(b.state) || (a.state === 'sent' ? String(b.since || '').localeCompare(String(a.since || '')) : 0));
    return {count, hand, next: list(j.next).slice(0, 3), done};
  }
  /* '' before the first answer, 'none' where the desk is silent, also when older data is there */
  const word = d => d === undefined ? '' : !d || d.old ? 'none' : STAND.find(k => d.count[k]) || 'free';
  /* the marks of a bot, one for every kind and so four at most, each with its number; one of its own for a bot with nothing to do and for a silent desk */
  const marks = d => { const w = word(d); return !w ? [] : w === 'none' || w === 'free' ? [[w, 0]] : KINDS.filter(k => d.count[k]).map(k => [k, d.count[k]]); };
  /* in the list: who works comes first, who only waits for us after them, the free and the silent ones last; the same order as on the board among equals */
  const RANK = ['taken', 'asked', 'job', 'sent', 'free', '', 'none'], order = (crew, of) => crew.map((c, k) => [RANK.indexOf(word(of(c.id))), k, c]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
  /* the desk says who is a person; everybody else is a bot */
  const person = (bots, id) => bots.some(b => b && b.name === id && b.kind === 'person');
  /* the bots that the desk names and the town does not know yet: a name, and what the owner wrote about them there. Nothing but plain words and one colour comes through */
  function fresh(bots, crew) {
    const said = (x, most) => typeof x === 'string' && x.trim() ? x.trim().slice(0, most) : '';
    return list((Array.isArray(bots) ? bots : []).map(b => b && b.card && /^[a-z][a-z0-9-]{0,23}$/.test(b.name) && !crew.some(c => c.id === b.name) && {id: b.name, title: said(b.card.name, 24), card: b.card}))
      .map(({id, title, card}) => ({id, name: title, ...(person(bots, id) ? {kind: 'person', model: '', harness: ''} : {model: said(card.model, 40), harness: said(card.harness, 40)}), color: /^#[0-9a-f]{6}$/i.test(card.color) ? card.color : '#6f7f7b', role: said(card.role, 60), does: said(card.does, 200)}));
  }
  return {W, H, MOST, ROOM, grid, seat, scale, flat, KINDS, read, word, marks, order, fresh};
})();
if (typeof module !== 'undefined') module.exports = Board;
