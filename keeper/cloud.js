'use strict';
/* The cloud with the store: shelves, crates, letters and the Storekeeper. */
const HIGH = 13;                                     /* how high the cloud hangs over the town */
/* x, z: middle of the shelf; up: height of its floor over the cloud; cols: crates in a row */
const RACKS = {
  letters: {x: -8.6, z: 3.2, up: 0, cols: 3}, c: {x: -4.7, z: 3.2, up: 0, cols: 4}, wasm: {x: -.7, z: 3.2, up: 0, cols: 3}, java: {x: 2.8, z: 3.2, up: 0, cols: 3},
  crates: {x: 6.9, z: 3.2, up: 0, cols: 4}, runtimes: {x: 4.6, z: -1.6, up: 2, cols: 9}, os: {x: -4.6, z: -1.6, up: 2, cols: 9}
};
const STEP = .92, TIER = 1.02, WALK = 1.35, LOOK = 1.5;
const LENGTH = () => SHELVES.length * (WALK + LOOK);

function buildCloud(world, room) {
  const T3 = THREE, {scene, Mesher, C, person, halo, solid, matStatic} = world.kit;
  const root = new T3.Group(); root.position.set(0, HIGH, 6); scene.add(root);
  const make = draw => { const m = new Mesher(); draw(m); return solid(m.build(matStatic)); };
  const put = (parent, draw, x = 0, y = 0, z = 0) => { const o = make(draw); o.position.set(x, y, z); parent.add(o); return o; };
  let seed = 11; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;

  put(root, m => {                                   /* the cloud: a floor with round edges, a higher step behind */
    for (let i = 0; i < 46; i++) { const a = i / 46 * Math.PI * 2, r = 1.5 + rnd() * .9; m.ball(r, i % 3 ? C.white : C.snow2, Math.cos(a) * 11, -1.25 + rnd() * .3, 1.4 + Math.sin(a) * 4.6, {sy: .62}, 2); }
    for (let i = 0; i < 24; i++) m.ball(2.2 + rnd() * .8, C.snow, -9 + i % 8 * 2.6, -1.9, -1 + Math.floor(i / 8) * 2.6, {sy: .6}, 1);
    m.box(20.5, .5, 8.6, C.snow, 0, -.25, 1.5, {b: .2});
    m.box(18.6, 2, 2.6, C.snow2, 0, 1, -1.8, {b: .3});
    for (let i = 0; i < 15; i++) m.ball(.9 + rnd() * .5, C.white, -9.6 + i * 1.37, 1.35, -3.1, {sy: .8}, 2);
  });

  /* one shape for each state; a crate changes its shape when it has been looked at */
  const crate = (wood, band, more) => make(m => { m.box(.72, .62, .6, wood, 0, .31, 0, {b: .05}); m.box(.75, .1, .63, band, 0, .14, 0, {b: .02}); m.box(.75, .1, .63, band, 0, .48, 0, {b: .02}); if (more) more(m); }).geometry;
  const letter = (paper, seal, more) => make(m => { m.box(.74, .5, .1, paper, 0, .32, 0, {b: .02, rx: -.25}); m.box(.52, .04, .03, C.iron, 0, .42, .03, {rz: .5, rx: -.25}); m.ball(.1, seal, 0, .3, .1, {sy: 1}); if (more) more(m); }).geometry;
  const web = m => { for (const r of [-.6, -.1, .4]) m.box(.62, .025, .02, C.white, -.05, .36, .33, {rz: r}); m.ball(.16, C.stone, .2, .64, .1, {sy: .4}); m.ball(.12, C.stone, -.2, .64, -.1, {sy: .4}); };
  const glass = m => { m.cone(.13, .18, 8, C.teal, 0, .85, 0, {rx: Math.PI}); m.cone(.13, .18, 8, C.teal, 0, .7, 0); };
  const lit = m => { m.ball(.13, C.gold, 0, .7, 0); };
  const fake = m => { m.box(.1, .5, .06, C.red, 0, .34, .36, {rz: .75}); m.box(.1, .5, .06, C.red, 0, .34, .36, {rz: -.75}); };
  const SHAPE = {
    box: {none: crate(C.stone, C.stone2, m => m.box(.7, .1, .58, C.snow, 0, .66, 0, {b: .04})), ok: crate(C.pale, C.gold, lit), wait: crate(0x4f8fa8, 0x9fd8e6, glass), old: crate(0x5b4636, 0x8a3c2c, web), fake: crate(C.pale, C.red, fake)},
    paper: {none: letter(C.stone, C.stone2), wait: letter(C.cream, C.teal), old: letter(0xb9a98c, C.red, web), ok: letter(C.cream, C.gold), fake: letter(C.cream, C.red)}
  };

  const crates = [], racks = {}, hit = [];
  for (const id of SHELVES) {
    const r = RACKS[id], items = room[id], cols = r.cols, rows = Math.max(1, Math.ceil(items.length / cols)), w = cols * STEP + .2, g = new T3.Group();
    g.position.set(r.x, r.up, r.z); root.add(g); racks[id] = {rows, first: crates.length};
    put(g, m => {
      for (let y = 0; y < rows; y++) m.box(w, .1, .85, C.wood2, 0, .22 + y * TIER, 0, {b: .02});
      const h = rows * TIER + .3;
      for (const x of [-w / 2, w / 2]) for (const z of [-.36, .36]) m.box(.12, h, .12, C.wood3, x, h / 2, z, {b: .02});
      m.box(w + .3, .14, 1.05, C.snow, 0, h + .04, 0, {b: .05});
    });
    items.forEach((item, i) => {
      const kind = id === 'letters' ? 'paper' : 'box', o = new T3.Mesh(SHAPE[kind].none, matStatic), row = rows - 1 - Math.floor(i / cols), inRow = Math.min(cols, items.length - Math.floor(i / cols) * cols);
      o.position.set((i % cols - (inRow - 1) / 2) * STEP, .28 + row * TIER, 0); o.scale.setScalar(.98); g.add(o);
      const glow = halo(0xffc45a, 1.1, .5); glow.position.set(o.position.x, o.position.y + .7, .1); glow.visible = false; g.add(glow);
      o.userData = {shelf: id, i, id: item.id}; hit.push(o); crates.push({o, glow, item, kind, shown: 'none', at: 0});
    });
  }

  /* the Storekeeper: round, in a green apron, with a flat cap, a list in one hand and a lantern in the other */
  const man = new T3.Group(); root.add(man);
  const figure = new T3.Group(); figure.scale.setScalar(1.05); man.add(figure);
  put(figure, m => {
    person(m, 0x8a4b3a, 0x39506b, true);
    m.box(.86, .5, .62, C.pine, 0, .55, .03, {b: .12});
    m.box(.44, .09, .12, 0x7a5636, 0, 1.14, .32, {b: .03});
    m.box(.62, .1, .62, 0x39506b, 0, 1.58, .08, {b: .04});
    m.cyl(.13, .13, .04, 10, C.gold, .36, .5, .34, {rx: Math.PI / 2});
    for (const k of [0, .09, .18]) m.box(.04, .2, .03, C.gold, .28 + k, .34, .36, {b: .01});
  });
  const hand = new T3.Group(); hand.position.set(.46, .95, .05); figure.add(hand);
  put(hand, m => { m.box(.18, .2, .5, 0x8a4b3a, 0, 0, .2); m.box(.05, .3, .05, C.iron, 0, -.12, .5); m.box(.22, .3, .22, C.copper, 0, -.38, .5, {b: .03}); m.ball(.1, C.gold, 0, -.38, .5); });
  put(figure, m => { m.box(.18, .2, .46, 0x8a4b3a, -.46, .92, .2, {rx: -.2}); m.box(.42, .5, .05, C.cream, -.42, 1.02, .5, {rx: -.5, b: .01}); });
  const light = halo(0xffd27a, 3.4, .8); man.add(light);
  root.updateMatrixWorld(true);

  const ease = q => q < .5 ? 2 * q * q : 1 - 2 * (1 - q) * (1 - q);
  const stand = id => { const r = RACKS[id]; return [r.x, r.up ? r.up : 0, r.z + (r.up ? 1 : 1.35)]; };
  const HOME = [-10.2, 0, 4.7], STAIR = [[9.6, 0, 1.5], [9.6, 2, -.6]];
  const ways = SHELVES.map((id, i) => {
    const from = i ? stand(SHELVES[i - 1]) : HOME, to = stand(id), up = RACKS[id].up && !(i && RACKS[SHELVES[i - 1]].up);
    const pts = up ? [from, [9.6, 0, from[2]], ...STAIR, to] : [from, to], len = []; let all = 0;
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
    hand.rotation.x = over || before ? .1 : -.5 * Math.sin(Math.min(1, look) * Math.PI); light.position.set(.3, .8, .3);
    root.position.y = HIGH + Math.sin(clock * .6) * .12;
    for (const c of crates) {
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
  const sign = id => { const r = RACKS[id]; return [r.x, HIGH + r.up + racks[id].rows * TIER + .75, 6 + r.z]; };
  const setRoom = r => { room = r; for (const c of crates) { c.item = r[c.o.userData.shelf][c.o.userData.i]; c.shown = ''; } };
  return {draw, sign, setRoom, man: () => [man.position.x, HIGH + man.position.y + 1, 6 + man.position.z],
    choose: id => { const c = crates.find(c => c.item.id === id); chosen = c ? c.o : null; },
    pick: (nx, ny) => { ray.setFromCamera({x: nx, y: ny}, world.camera); const h = ray.intersectObjects(hit)[0]; return h ? h.object.userData : null; }};
}
