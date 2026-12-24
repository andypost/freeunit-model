'use strict';
/* The stage of a resident: an islet with racks before the town. What stands on it comes from work.js (WORK). */
const HIGH = .8, DEEP = 23;
const STEP = .92, TIER = 1.02, WALK = 1.35, LOOK = 1.5;
const LENGTH = () => SHELVES.length * (WALK + LOOK);

/* two rows of racks: the first groups stand in front, the rest one step higher behind them */
function layRacks(room) {
  const racks = {}, many = SHELVES.reduce((n, id) => n + room[id].length, 0), half = SHELVES.length > 4 || many > 60 ? Math.ceil(SHELVES.length / 2) : SHELVES.length;
  for (const [row, ids] of [[0, SHELVES.slice(0, half)], [1, SHELVES.slice(half)]]) {
    if (!ids.length) continue;
    const tall = (row ? 3 : 4) + (many > 60), cols = ids.map(id => Math.max(2, Math.ceil((room[id].length + !!WORK.moves) / tall))), all = cols.reduce((n, c) => n + c * STEP + .9, -.9); let x = -all / 2;
    ids.forEach((id, i) => { const w = cols[i] * STEP; racks[id] = {x: x + w / 2, z: row ? -1.6 : 3.2, up: row ? 2 : 0, cols: cols[i]}; x += w + .9; });
  }
  return racks;
}

function buildStage(world, room) {
  const RACKS = layRacks(room), WIDE = Math.max(9, ...SHELVES.map(id => Math.abs(RACKS[id].x) + RACKS[id].cols * STEP / 2 + 1.6)), UP = SHELVES.some(id => RACKS[id].up);
  const T3 = THREE, {scene, Mesher, C, person, halo, solid, matStatic} = world.kit;
  const root = new T3.Group(); root.position.set(0, HIGH, DEEP); scene.add(root);
  const make = draw => { const m = new Mesher(); draw(m); return solid(m.build(matStatic)); };
  const put = (parent, draw, x = 0, y = 0, z = 0) => { const o = make(draw); o.position.set(x, y, z); parent.add(o); return o; };
  let seed = 11; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;

  put(root, m => {                                   /* an islet of its own before the town: snow, stone, a step for the second row */
    m.box(WIDE * 2, .7, 9.6, C.snow, 0, -.35, 1.2, {b: .2});
    for (let i = 0; i < 90; i++) { const x = (rnd() * 2 - 1) * (WIDE - .8), k = 1 - Math.abs(x) / WIDE; m.box(1.5 + rnd(), 1 + rnd() * 2.4 * k, 1.5 + rnd(), i % 3 ? C.stone : C.stone2, x, -1.1 - rnd() * 1.6 * k, 1.2 + (rnd() * 2 - 1) * (3.9 - 1.6 * (1 - k)), {b: .1}); }
    if (UP) m.box(WIDE * 2 - 1.6, 2, 2.6, C.snow2, 0, 1, -1.8, {b: .2});
    for (let i = 0; i < 16; i++) m.ball(.4 + rnd() * .4, C.white, (i % 2 ? 1 : -1) * (WIDE - .7 - rnd()), .05, -2.6 + i * .5, {sy: .5}, 1);
    WORK.scene(m, C, WIDE);
  });
  const SHAPE = WORK.shapes(draw => make(draw).geometry, C);
  const crates = [], racks = {}, hit = [];           /* WORK.moves: a prank can carry a thing to another rack, so each has one place to spare */
  for (const id of SHELVES) {
    const r = RACKS[id], items = WORK.moves ? [...room[id], null] : room[id], cols = r.cols, rows = Math.max(1, Math.ceil(items.length / cols)), w = cols * STEP + .2, g = new T3.Group();
    g.position.set(r.x, r.up, r.z); root.add(g); racks[id] = {rows, first: crates.length};
    put(g, m => {
      for (let y = 0; y < rows; y++) m.box(w, .1, .85, C.wood2, 0, .22 + y * TIER, 0, {b: .02});
      const h = rows * TIER + .3;
      for (const x of [-w / 2, w / 2]) for (const z of [-.36, .36]) m.box(.12, h, .12, C.wood3, x, h / 2, z, {b: .02});
      m.box(w + .3, .14, 1.05, C.snow, 0, h + .04, 0, {b: .05});
    });
    items.forEach((item, i) => {
      const kind = item && item.shape || 'box', o = new T3.Mesh(SHAPE[kind].none, matStatic), row = rows - 1 - Math.floor(i / cols), inRow = Math.min(cols, items.length - Math.floor(i / cols) * cols);
      o.position.set((i % cols - (inRow - 1) / 2) * STEP, .28 + row * TIER, 0); o.scale.setScalar(.98); g.add(o);
      const glow = halo(0xffc45a, 1.1, .5); glow.position.set(o.position.x, o.position.y + .7, .1); glow.visible = false; g.add(glow);
      o.userData = {shelf: id, i, id: item && item.id}; o.visible = !!item; hit.push(o); crates.push({o, glow, item, kind, shown: 'none', at: 0});
    });
  }

  /* the resident */
  const man = new T3.Group(); root.add(man);
  const figure = new T3.Group(); figure.scale.setScalar(1.25); man.add(figure); figure.add(residentFigure(world.kit, WORK.id));
  const light = halo(0xffd27a, 3.4, .8); man.add(light);
  root.updateMatrixWorld(true);

  const ease = q => q < .5 ? 2 * q * q : 1 - 2 * (1 - q) * (1 - q);
  const stand = id => { const r = RACKS[id]; return [r.x, r.up ? r.up : 0, r.z + (r.up ? 1 : 1.35)]; };
  const EDGE = WIDE - .8, HOME = [-EDGE, 0, 4.7], STAIR = [[EDGE, 0, 1.5], [EDGE, 2, -.6]];
  const ways = SHELVES.map((id, i) => {
    const from = i ? stand(SHELVES[i - 1]) : HOME, to = stand(id), up = RACKS[id].up && !(i && RACKS[SHELVES[i - 1]].up);
    const pts = up ? [from, [EDGE, 0, from[2]], ...STAIR, to] : [from, to], len = []; let all = 0;
    for (let k = 1; k < pts.length; k++) { const l = Math.hypot(...pts[k].map((v, n) => v - pts[k - 1][n])); len.push(l); all += l; }
    return q => { let d = q * all, k = 0; while (k < len.length - 1 && d > len[k]) d -= len[k++]; const f = Math.min(1, d / len[k]), a = pts[k], b = pts[k + 1]; return {p: a.map((v, n) => v + (b[n] - v) * f), ry: Math.atan2(b[0] - a[0], b[2] - a[2])}; };
  });

  /* t: seconds of the walk, or null before it; returns how many shelves are done */
  function draw(t, clock) {
    const before = t === null, all = SHELVES.length, at = before ? 0 : Math.min(all - 1, Math.floor(t / (WALK + LOOK))), rest = before ? 0 : t - at * (WALK + LOOK), over = !before && t >= LENGTH();
    let p = HOME, ry = .5, look = 0;
    if (!before) { const s = ways[at](ease(Math.min(1, rest / WALK))); p = s.p; ry = s.ry; if (rest >= WALK) { ry = Math.PI; look = (rest - WALK) / LOOK; } if (over) ry = .25; }
    const moves = !before && rest < WALK;
    man.position.set(p[0], p[1] + (moves ? Math.abs(Math.sin(rest * 13)) * .12 : 0), p[2]); figure.rotation.y = ry;
    figure.rotation.x = over || before ? 0 : .16 * Math.sin(Math.min(1, look) * Math.PI); light.position.set(.3, .8, .3);
    root.position.y = HIGH + Math.sin(clock * .6) * .06;
    for (const c of crates) {
      if (!c.item) { c.glow.visible = false; continue; }
      const k = SHELVES.indexOf(c.o.userData.shelf), n = room[c.o.userData.shelf].length, open = !before && (over || k < at || k === at && look > (c.o.userData.i + .5) / n * .9);
      const want = open && !c.item.secret ? (c.item.fake ? 'fake' : c.item.tone) : 'none';
      if (want !== c.shown) { c.shown = want; c.at = clock; c.o.geometry = SHAPE[c.kind][want]; c.glow.visible = want === 'ok'; }
      const q = Math.min(1, (clock - c.at) / .35); c.o.scale.setScalar(.98 * (open ? .75 + .25 * q + Math.sin(q * Math.PI) * .14 : 1));
      c.o.rotation.z = want === 'old' ? .13 : 0; c.o.position.z = c.o === chosen ? .5 : 0;
    }
    return over ? all : before ? 0 : at + (look > .92 ? 1 : 0);
  }
  let chosen = null;
  const ray = new T3.Raycaster();
  const sign = id => { const r = RACKS[id]; return [r.x, HIGH + r.up + racks[id].rows * TIER + .75, DEEP + r.z]; };
  const setRoom = r => { room = r; for (const c of crates) { c.item = r[c.o.userData.shelf][c.o.userData.i]; c.shown = ''; c.o.visible = !!c.item; c.o.userData.id = c.item && c.item.id; } };
  return {draw, sign, setRoom, wide: WIDE, man: () => [man.position.x, HIGH + man.position.y + 1, DEEP + man.position.z],
    choose: id => { const c = crates.find(c => c.item && c.item.id === id); chosen = c ? c.o : null; },
    pick: (nx, ny) => { ray.setFromCamera({x: nx, y: ny}, world.camera); const h = ray.intersectObjects(hit.filter(o => o.visible))[0]; return h ? h.object.userData : null; }};
}
