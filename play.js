'use strict';
/* The rules of the game on the map, without a picture and without words: the riddle of the day, what the player has found,
   the round of the Postwoman. Pure functions, tests.mjs calls them in node. */
const Play = (() => {
  /* the day of the player's own calendar, so that a new riddle comes at their midnight */
  const dayOf = (d = new Date()) => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
  /* a small generator: the same day gives the same riddle to everybody */
  const dice = seed => { let s = (seed * 48271 + 11) % 2147483647; return n => { s = s * 16807 % 2147483647; return s % n; }; };
  /* three residents speak, one of them says the false sentence, two or more of the three are easy; the liar of yesterday is never the liar of today */
  const liarOf = (list, day) => list[day * (list.length - 1) % list.length].of;
  function riddle(list, day) {
    const roll = dice(day), liar = liarOf(list, day), false_ = list.find(r => r.of === liar);
    const one = easy => { const l = list.filter(r => r.of !== liar && !honest.includes(r) && !!r.easy === easy); honest.push(l[roll(l.length)]); }, honest = []; one(true); one(!false_.easy);
    const three = [false_, ...honest]; for (let i = 2; i > 0; i--) { const k = roll(i + 1); [three[i], three[k]] = [three[k], three[i]]; }
    return {day, liar, three: three.map(r => ({of: r.of, says: r.of === liar ? r.false : r.true, proof: r.proof, why: r.why}))};
  }
  /* what hangs on the big tree: one toy for a solved riddle, a prank found by oneself, a right answer on the walk, a first signed letter */
  function finds(records) {
    const toys = new Set();
    for (const r of [...records].sort((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : 0)) {
      if (r.type === 'riddle' && r.by === 'city-map') toys.add('riddle:' + r.data.day);
      if (r.type === 'check' && r.data.self === true) toys.add('prank:' + r.by);
      if (r.type === 'stop' && r.by === 'city-map' && r.data.answered === true) toys.add('stop:' + r.data.stop);
      if (r.type === 'letter' && r.by === 'first-spell') toys.add('letter');
    }
    return toys;
  }
  /* the colours of the toys, in the order in which they were hung up */
  const PAINT = [0xffd84a, 0xff5a4a, 0x57d6ff, 0xff9ad5, 0xb6ff6a, 0xffffff], paint = k => PAINT[k % PAINT.length];
  /* the letters of the residents that this player has earned, the newest reason first */
  const letters = (toys, lamps) => [[[...toys].some(k => k.startsWith('riddle:')), 'riddle'], [toys.has('letter'), 'letter'], [lamps > 2, 'lamps'], [true, 'welcome']].filter(l => l[0]).map(l => l[1]);
  /* The roads a resident can walk on, by the coordinates of world.js. A round goes from house to house by the shortest way. */
  const SPOT = {isle: [-18.4, -9.6], up: [-14.6, -8.3], edge: [-12, -6.4], road: [-9.4, -1.4], bend: [-8.4, 2.2], table: [-6.6, 4.9], gate: [-11.2, 4.5], bridge: [-15.4, 6.2], coast: [-18.6, 7.8], west: [-21, 8.6],
    south: [-3.4, 6], lane: [.2, 6.4], east: [6.2, 6.2], forge: [7.4, 3], corner: [7.9, 7.4], tent: [10.9, 8.4]};
  const ROAD = ['isle up', 'up edge', 'edge road', 'road bend', 'bend table', 'bend gate', 'table gate', 'gate bridge', 'bridge coast', 'coast west', 'table south', 'south lane', 'lane east', 'east forge', 'east corner', 'corner tent'].map(s => s.split(' '));
  const DOOR = {postwoman: 'isle', courier: 'table', lamplighter: 'gate', scene: 'west', ferryman: 'bridge', spell: 'tent', doubter: 'forge', changeling: 'road', 'bug-catcher': 'forge', 'reading-room': 'road', 'bell-ringer': 'edge', guest: 'west', 'prompt-workshop': 'corner', mill: 'corner', weighmaster: 'corner', sweeper: 'south', 'cellar-guard': 'south'};
  const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  function way(from, to) {
    const cost = {[from]: 0}, back = {}, left = new Set(Object.keys(SPOT));
    while (left.size) {
      const k = [...left].reduce((a, b) => (cost[b] ?? 1e9) < (cost[a] ?? 1e9) ? b : a); left.delete(k); if (k === to) break;
      for (const r of ROAD) if (r.includes(k)) { const n = r[0] === k ? r[1] : r[0], c = cost[k] + far(SPOT[k], SPOT[n]); if (c < (cost[n] ?? 1e9)) { cost[n] = c; back[n] = k; } }
    }
    const l = [to]; while (l[0] !== from) l.unshift(back[l[0]]); return l;
  }
  /* houses -> a closed line of points with the time she reaches each and how long she stands there */
  const SPEED = 1.7, STAND = 5;
  function round(houses) {
    const stops = ['postwoman', ...houses, 'postwoman'], points = [{at: SPOT[DOOR.postwoman], t: 0, stand: STAND, of: 'postwoman'}]; let t = STAND;
    for (let i = 1; i < stops.length; i++) way(DOOR[stops[i - 1]], DOOR[stops[i]]).slice(1).forEach((k, j, l) => {
      const last = points.at(-1); t += far(last.at, SPOT[k]) / SPEED; const stop = j === l.length - 1; points.push({at: SPOT[k], t, stand: stop && i < stops.length - 1 ? STAND : 0, of: stop ? stops[i] : null}); if (stop && i < stops.length - 1) t += STAND;
    });
    return {points, length: t};
  }
  /* where she is at the moment t: place, direction, and the house she stands at */
  function where(round, t) {
    const {points, length} = round, q = (t % length + length) % length; let i = points.length - 1; while (points[i].t > q) i--;
    const a = points[i], b = points[i + 1]; if (!b || q < a.t + a.stand) return {at: a.at, of: a.of, turn: null};
    const f = Math.min(1, (q - a.t - a.stand) / (b.t - a.t - a.stand)); return {at: [a.at[0] + (b.at[0] - a.at[0]) * f, a.at[1] + (b.at[1] - a.at[1]) * f], of: null, turn: Math.atan2(b.at[0] - a.at[0], b.at[1] - a.at[1])};
  }
  /* the lamp of an agent's house: how it stands with the bot, and with it the colour that its house has chosen; null is a dark lamp. asks: it blinks, because we wait for an answer */
  const stands = first => ({taken: 'busy', job: 'busy', asked: 'asks'})[first] || first || '', shine = (glow, first) => glow[stands(first)] || null;
  return {stands, shine, dayOf, riddle, finds, paint, letters, round, where, DOOR};
})();
if (typeof module !== 'undefined') module.exports = Play;
