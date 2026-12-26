'use strict';
/*
 * Drawing of the island with the modules of the router. Uses BLOCKS (blocks.js) and MODEL (model.js).
 * createScene(canvas, progress) returns the scene; scene.update(t, clock, options) places everything for one moment; options.air is the time of the snow and the builders.
 * The road runs along x, from the clients (x = -17) to the applications (x = 15).
 */
const LANE = {h1: -6, h2: 0, h3: 6};
/* Sites with a name on the picture: where the label stands. */
const SITES = {
  h1: {at: [-1.9, 5.3, -6]}, h2: {at: [-1.9, 5.3, 0]}, h3: {at: [-1.9, 5.3, 6]},
  tls: {at: [-7, 4.9, -3]}, quic: {at: [-7, 4.3, 6]}, table: {at: [2.7, 1.6, 2.6]},
  core: {at: [8, 6.4, -4]}, app: {at: [15.2, 4.4, 0]}, classic: {at: [15.4, 4.4, -6.3]}, warm: {at: [15.4, 5, 6.3]},
  client: {at: [-18.4, 3.4, 0]}
};

function createScene(canvas, progress, houses) {
  const look = p => houses[p].scene;      /* way 'bridge' | 'rails' | 'ice', carrier 'walk' | 'wagon' | 'sled' */
  if (window.FLAT) throw new Error('the still picture was chosen');
  const T3 = THREE, {C, Mesher, jit, rnd, V} = BLOCKS;
  const renderer = new T3.WebGLRenderer({canvas, antialias: true, alpha: true});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T3.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
  const scene = new T3.Scene(), camera = new T3.PerspectiveCamera(30, 1, 1, 400);
  const mat = new T3.MeshLambertMaterial({vertexColors: true}), glow = new T3.MeshBasicMaterial({vertexColors: true});
  const solid = m => { m.castShadow = m.receiveShadow = true; return m; };
  const WARM = 0xffcf70, BLUE = 0x3f6fa8, PLAN = 0x4b86c2;
  const HOUSE = {h1: [C.cream, C.copper], h2: [0xd6ebe4, C.teal], h3: [0xd8e4f4, BLUE], warm: [0xf0d9c0, C.brick], core: [C.brick, C.copper]};
  const STREAM = [C.red, C.gold, C.green, BLUE], STREAM2 = [C.brick2, 0xc98a1c, C.pine, 0x2c5480];
  const S = new Mesher(), G = new Mesher();

  /* ---------------- land, ice and water ---------------- */
  const inside = (x, z) => x >= -9 && x <= 18 && Math.abs(z) <= 9.5 && !(x < -8 && Math.abs(z) > 8.5) && !(x > 17 && Math.abs(z) > 8.5);
  for (let x = -9; x <= 18; x++) for (let z = -9; z <= 9; z++) if (inside(x, z)) {
    const paved = x >= 1 && x <= 17 && Math.abs(z) < 8.6;           /* the floor of the core is stone, the modules stand on snow */
    S.box(1, .6, 1, paved ? jit((x + z) % 2 ? 0xc9c2b8 : 0xd5cec3, .03) : jit(rnd() < .12 ? C.snow2 : C.snow, .025), x, -.3 - rnd() * .04, z, {b: .05});
  }
  let y = -.55;
  for (const [cut, h, col] of [[0, 1, C.soil], [1.2, 1, C.soil2], [2.8, 1.2, C.stone], [5, 1.3, C.stone2]]) {
    const x0 = -9 + cut, x1 = 18 - cut, zz = 9 - cut;
    for (let x = x0; x <= x1; x++) for (const z of [-zz, zz]) S.box(1.02, h * (1 + rnd() * .25), 1, jit(col, .09), x, y - h / 2, z + (rnd() - .5) * .3, {b: .1});
    for (let z = -zz; z <= zz; z++) for (const x of [x0, x1]) S.box(1, h * (1 + rnd() * .25), 1.02, jit(col, .09), x + (rnd() - .5) * .3, y - h / 2, z, {b: .1});
    S.box(x1 - x0, .1, zz * 2, C.stone2, (x0 + x1) / 2, y - h, 0, {b: 0});
    y -= h;
  }
  /* three islets of clients */
  for (const p in LANE) {
    const cz = LANE[p], r = 2.3;
    for (let x = -21; x <= -16; x++) for (let z = -3; z <= 3; z++) if (Math.hypot(x + 18.4, z) <= r + .3) {
      S.box(1, .6, 1, jit(C.snow, .03), x, -.3, cz + z, {b: .06});
      if (Math.hypot(x + 18.4, z) < r - .2) S.box(1, .9 + rnd() * .8, 1, jit(C.soil, .1), x, -1, cz + z, {b: .1});
    }
    /* a cottage with a screen: the browser */
    const x = -19.2;
    S.box(1.5, 1.4, 1.7, C.cream, x, .7, cz - .1);
    for (const s of [-1, 1]) { S.box(1.7, .16, 1.35, HOUSE[p][1], x, 1.75, cz - .1 + s * .5, {rx: s * .65}); S.box(1.75, .12, .95, C.snow, x, 1.92, cz - .1 + s * .43, {rx: s * .65}); }
    G.box(.06, .5, .5, WARM, x + .77, .85, cz - .45); S.box(.08, .9, .45, C.wood3, x + .76, .45, cz + .35);
  }

  /* ---------------- the ways over the water ---------------- */
  /* HTTP/1 and HTTP/2 travel over TCP: one bridge for a connection. HTTP/1 walks, HTTP/2 has rails. */
  for (const p in LANE) if (look(p).way !== 'ice') {
    for (let x = -16.4; x <= -8.8; x += .5) S.box(.42, .16, 2, jit(C.wood, .1), x, -.06, LANE[p], {b: .05});
    for (const s of [-1, 1]) {
      S.box(8, .1, .12, C.wood2, -12.6, .62, LANE[p] + s * 1.02);
      for (let x = -16.4; x <= -8.6; x += 1.3) S.box(.15, .85, .15, C.wood3, x, .25, LANE[p] + s * 1.02);
      S.box(8, .26, .2, C.wood3, -12.6, -.25, LANE[p] + s * .7);
    }
    for (const x of [-14.6, -12.6, -10.6]) S.box(.4, 3.2, .4, C.wood3, x, -1.8, LANE[p]);
  }
  for (const p in LANE) if (look(p).way === 'rails') {
    for (let x = -16.4; x <= -3.4; x += .55) S.box(.2, .08, 1.7, C.wood3, x, .05, LANE[p], {b: .02});
    for (const s of [-.72, -.08, .08, .72]) S.box(13.2, .1, .08, C.iron, -9.9, .12, LANE[p] + s, {b: .02});
  }
  /* HTTP/3 travels over UDP: no bridge, a lane of ice for every stream. */
  for (const p in LANE) if (look(p).way === 'ice') for (let s = 0; s < 3; s++) for (let x = -16; x <= -9.2; x += 1.15) S.box(1.02, .2, .92, jit(C.ice, .05), x + (s % 2) * .3, -.12 - rnd() * .05, LANE[p] + (s - 1) * 1.15, {b: .08, ry: (rnd() - .5) * .08});
  /* the roads on the land */
  const pave = (x0, z0, x1, z1, w = .8) => {
    const len = Math.hypot(x1 - x0, z1 - z0), a = Math.atan2(x1 - x0, z1 - z0);
    for (let d = 0; d <= len; d += .48) for (const o of [-.5, .5]) S.box(w * .95, .14, .42, jit(rnd() < .5 ? C.cobble : C.cobble2, .08), x0 + (x1 - x0) * d / len + Math.cos(a) * o * w, .0, z0 + (z1 - z0) * d / len - Math.sin(a) * o * w, {ry: a + (rnd() - .5) * .12, b: .05});
  };
  for (const p in LANE) { if (look(p).way !== 'rails') pave(-8.6, LANE[p], -3.4, LANE[p], look(p).way === 'ice' ? 1.6 : .9); pave(-.5, LANE[p], 1.6, LANE[p], 1.1); }
  pave(3.8, 0, 12.4, 0, 1.0); pave(8.4, -.8, 11.8, -5.4, .7); pave(8.4, .8, 11.8, 5.4, .7);

  /* ---------------- a part of a building ---------------- */
  const CARD = 0xe6edf2;
  /* A wall w x h x d at (x, y0, z) in one of five states. A finished part is solid, an open pull request is timber,
     a prototype (trial) is white cardboard, a plan is only the lines of a drawing. */
  function part(M, L, state, w, h, d, x, y0, z, col) {
    const yy = y0 + h / 2;
    if (state === 'release' || state === 'merged') {
      const rows = Math.max(1, Math.round(h / .42)), hh = h / rows;
      for (let r = 0; r < rows; r++) {
        const shift = r % 2 ? .18 : 0;
        M.box(w - shift * .2, hh * .98, d - shift * .2, jit(col, .06), x, y0 + (r + .5) * hh, z, {b: .05});
      }
    } else if (state === 'open') {
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) M.box(.16, h, .16, C.wood3, x + sx * (w / 2 - .08), yy, z + sz * (d / 2 - .08), {b: .03});
      const n = Math.max(1, Math.round(h / .3));
      for (let k = 0; k < n; k++) { const v = y0 + (k + .5) * h / n; for (const s of [-1, 1]) { M.box(w - .1, .17, .07, jit(C.pale, .12), x, v, z + s * (d / 2 - .05), {b: .02}); M.box(.07, .17, d - .1, jit(C.pale, .12), x + s * (w / 2 - .05), v, z, {b: .02}); } }
    } else if (state === 'trial') {
      M.box(w - .06, h - .04, d - .06, jit(CARD, .02), x, yy, z, {b: .01});
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) L.box(.06, h, .06, PLAN, x + sx * (w / 2 - .02), yy, z + sz * (d / 2 - .02), {b: 0});
    } else {
      const t = .07;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) L.box(t, h, t, PLAN, x + sx * w / 2, yy, z + sz * d / 2, {b: 0});
      for (const v of [y0, y0 + h]) for (const s of [-1, 1]) { L.box(w, t, t, PLAN, x, v, z + s * d / 2, {b: 0}); L.box(t, t, d, PLAN, x + s * w / 2, v, z, {b: 0}); }
    }
  }
  /* What is released takes most of the height: it is the building that stands today. */
  function storeys(parts, height) {
    const w = parts.map(p => p.state === 'release' ? 2.5 : 1), sum = w.reduce((a, b) => a + b, 0);
    let y0 = .05;
    return [...parts].sort((a, b) => order(a) - order(b)).map(p => { const h = height * (p.state === 'release' ? 2.5 : 1) / sum, r = {state: p.state, y0, h}; y0 += h; return r; });
  }
  const order = p => ['release', 'merged', 'open', 'trial', 'plan'].indexOf(p.state);
  function gable(M, x, y0, z, w, d, rise, col, alongX = true) {
    const span = alongX ? d : w, len = alongX ? w : d, a = Math.atan2(rise, span / 2), sl = Math.hypot(rise, span / 2) + .25;
    for (const s of [-1, 1]) for (const [t, c, k, up] of [[.18, col, 1, 0], [.13, jit(C.snow, .02), .72, .15]]) {
      const o = s * (span / 4 + .06 + Math.sin(a) * up), v = y0 + rise / 2 + Math.cos(a) * up;
      if (alongX) M.box(len + .3, t, sl * k, c, x, v, z + o, {rx: s * a, b: .04}); else M.box(sl * k, t, len + .3, c, x + o, v, z, {rz: -s * a, b: .04});
    }
    if (alongX) M.box(len + .35, .22, .3, C.snow, x, y0 + rise + .16, z); else M.box(.3, .22, len + .35, C.snow, x, y0 + rise + .16, z);
    const sh = new T3.Shape(); sh.moveTo(-span / 2 + .08, 0); sh.lineTo(span / 2 - .08, 0); sh.lineTo(0, rise - .06);
    const g = new T3.ExtrudeGeometry(sh, {depth: len - .1, bevelEnabled: false}); g.translate(0, 0, -(len - .1) / 2);
    M.geo(g, C.cream, x, y0, z, {ry: alongX ? Math.PI / 2 : 0});
  }
  const group = () => { const g = new T3.Group(); scene.add(g); return g; };
  /* Every site is drawn as it is and as it will be, a module also as an empty plot for the bench. */
  const views = {};
  const planned = parts => parts.map(() => ({state: 'release'}));
  function twice(id, draw) {
    const v = views[id] = {now: group(), later: group()}, all = [[v.now, progress.sites[id]], [v.later, planned(progress.sites[id])]];
    if (['tls', 'quic', 'h2', 'h3'].includes(id)) all.push([v.plot = group(), [{state: 'plan'}]]);
    for (const [box, parts] of all) {
      const M = new Mesher(), L = new Mesher();
      draw(M, L, parts);
      if (M.pos.length) box.add(solid(M.build(mat)));
      if (L.pos.length) box.add(L.build(glow));
    }
  }
  const stands = parts => parts.every(p => p.state === 'release' || p.state === 'merged');
  const isRelease = parts => parts.some(p => p.state === 'release');

  /* ---- the houses of the protocols: the road goes through them ---- */
  const TUNNEL = 1.5;
  for (const p in LANE) twice(p, (M, L, parts) => {
    const x = -1.9, z = LANE[p], half = look(p).way === 'ice' ? 1.85 : 1.6, gap = look(p).way === 'ice' ? 1.35 : .95, side = half - gap + .15;
    const [col, top] = HOUSE[p];
    for (const {state, y0, h} of storeys(parts, 3.1)) {
      const low = Math.min(y0 + h, TUNNEL) - y0;
      if (low > .02) for (const s of [-1, 1]) part(M, L, state, 2.5, low, side, x, y0, z + s * (half - side / 2 + .1), col);
      if (y0 + h > TUNNEL + .02) { const b = Math.max(y0, TUNNEL); part(M, L, state, 2.5, y0 + h - b, half * 2 + .2, x, b, z, col); }
    }
    if (isRelease(parts) || stands(parts)) {
      gable(M, x, 3.15, z, 2.6, half * 2 + .3, 1.1, top);
      for (const s of [-.8, 0, .8]) { L.box(.05, .5, .42, WARM, x - 1.29, 2.4, z + s); L.box(.05, .5, .42, WARM, x + 1.29, 2.4, z + s); M.box(.08, .08, .56, C.wood3, x - 1.29, 2.1, z + s); }
      L.box(.5, .5, .05, WARM, x, 2.3, z + half + .12); M.box(.7, .1, .12, C.wood3, x, 2.02, z + half + .14);
      /* the sign: a sheet of text, a book of codes on rails, a book of codes on ice */
      const sx = x - 1.45, sy = 3.55;
      M.box(.1, .95, 1.25, C.wood2, sx, sy, z);
      if (p === 'h1') { M.box(.05, .75, .8, C.white, sx - .07, sy, z); for (let k = 0; k < 4; k++) M.box(.03, .06, k === 3 ? .3 : .56, C.dark, sx - .1, sy + .24 - k * .15, z, {b: .01}); }
      else for (let i = 0; i < 3; i++) for (let k = 0; k < 2; k++) M.box(.06, .24, .24, p === 'h2' ? [C.red, C.gold, C.green][(i + k) % 3] : [C.gold, C.green, C.red][i], sx - .07, sy + .17 - k * .33, z + (i - 1) * .34, {b: .03});
    }
    scaffold(M, parts, x, z + half + .75, 2.7);
  });
  function scaffold(M, parts, x, z, w) {
    if (!parts.some(p => p.state === 'open')) return;
    for (const sx of [-w / 2, 0, w / 2]) for (const dz of [0, .75]) M.box(.09, 3.4, .09, C.gold, x + sx, 1.7, z + dz, {b: .02});
    for (const v of [1.2, 2.4]) M.box(w + .2, .09, .8, jit(C.wood, .1), x, v, z + .37, {b: .02});
    for (const v of [1.75, 2.95]) M.box(w, .06, .06, C.gold, x, v, z + .75, {b: .01});
    M.box(.08, 1.7, .08, C.wood3, x + w / 2 + .3, .75, z + .5, {rz: .25}); M.box(.08, 1.7, .08, C.wood3, x + w / 2 + .3, .75, z + .2, {rz: .25});
  }

  /* ---- the TLS gate over the TCP roads, and the gate of QUIC ---- */
  twice('tls', (M, L, parts) => {
    const x = -7;
    for (const {state, y0, h} of storeys(parts, 2.5)) for (const [z, d] of [[-7.6, 1], [-4.45, .8], [-1.55, .8], [1.6, 1]]) part(M, L, state, 1, h, d, x, y0, z, C.stone);
    if (parts.every(p => p.state === 'plan')) return;
    M.box(1.1, .4, 4, C.stone2, x, 2.75, -6); M.box(1.1, .4, 4, C.stone2, x, 2.75, 0);
    M.box(1.2, .14, 4.1, C.snow, x, 3.02, -6); M.box(1.2, .14, 4.1, C.snow, x, 3.02, 0);
    for (const z of [-7.6, -4.45, -1.55, 1.6]) { M.cone(.72, .7, 4, C.brick, x, 3.4, z, {ry: Math.PI / 4}); M.cone(.38, .36, 4, C.snow, x, 3.62, z, {ry: Math.PI / 4}); }
    /* the lock that hangs over each road */
    for (const z of [-6, 0]) { M.box(.14, .46, .5, C.gold, x - .6, 2.7, z); M.torus(.16, .05, C.gold, x - .6, 2.98, z, {ry: Math.PI / 2}); M.box(.05, .18, .08, C.dark, x - .69, 2.68, z, {b: .01}); }
  });
  /* The slot of the TLS module between the two roads. The models come from the TLS thread, tls-models.js is unchanged. */
  const locks = createTlsModels(T3, TLS_FACTS), slot = group(); let lock = null;
  S.box(2.2, .3, 2, C.stone2, -7, .1, -3); S.box(2, .1, 1.9, C.gold, -7, .28, -3);
  slot.position.set(-7, .5, -3); slot.scale.setScalar(.68); slot.rotation.y = -.35;
  function setLock(name) { if (lock) slot.remove(lock); lock = null; renderer.shadowMap.needsUpdate = true; if (!name) return; lock = locks.module(name); lock.traverse(m => { m.castShadow = true; }); slot.add(lock); renderer.shadowMap.needsUpdate = true; }
  twice('quic', (M, L, parts) => {
    for (const {state, y0, h} of storeys(parts, 2.4)) {
      for (const s of [-1, 1]) part(M, L, state, .9, h, .7, -7, y0, 6 + s * 2.15, 0x9fd3ea);
    }
    if (stands(parts)) {
      M.box(1, .4, 5, 0x7dbbd8, -7, 2.62, 6); M.box(1.1, .14, 5.1, C.snow, -7, 2.88, 6);
      for (const s of [-2.15, 0, 2.15]) M.cone(.4, 1, 5, C.ice, -7, 3.4, 6 + s);
      M.box(.14, .46, .5, C.gold, -7.55, 2.6, 6); M.torus(.16, .05, C.gold, -7.55, 2.88, 6, {ry: Math.PI / 2});
    } else part(M, L, 'plan', 1, .4, 5, -7, 2.45, 6);
  });

  /* ---- the common table of the header fields ---- */
  twice('table', (M, L, parts) => {
    const spans = parts.length === 2 ? [[-8, -2.6], [-2.6, 8]] : [[-8, 8]];
    spans.forEach(([a, b], i) => {
      const st = parts[Math.min(i, parts.length - 1)].state, x = 2.7;
      if (st === 'plan') return part(M, L, st, 1.7, .3, b - a - .1, x, .08, (a + b) / 2);
      M.box(1.8, .26, b - a - .04, st === 'open' ? C.pale : st === 'trial' ? CARD : C.wood2, x, .18, (a + b) / 2);
      for (let z = a + .5; z < b - .2; z += .92) {
        M.box(.5, .12, .74, C.white, x - .42, .34, z, {b: .03}); M.box(.72, .12, .74, C.cream, x + .3, .34, z, {b: .03});
        M.box(.3, .03, .08, C.dark, x - .42, .41, z, {b: 0}); M.box(.5, .03, .08, C.teal, x + .3, .41, z - .12, {b: 0}); M.box(.34, .03, .08, C.teal, x + .22, .41, z + .12, {b: 0});
      }
    });
  });

  /* ---- the core: a round station by the road ---- */
  twice('core', (M, L, parts) => {
    const [x, z] = [8, -4];
    M.cyl(2.3, 2.4, .34, 18, C.stone, x, .1, z);
    for (const {state, y0, h} of storeys(parts, 3.2)) {
      if (state === 'plan') for (let k = 0; k < 12; k++) { const a = k / 12 * 6.283, r = 1.95; L.box(.07, h, .07, PLAN, x + Math.sin(a) * r, y0 + h / 2 + .2, z + Math.cos(a) * r, {b: 0}); for (const v of [y0, y0 + h]) L.box(1.02, .07, .07, PLAN, x + Math.sin(a + .262) * r * .966, v + .2, z + Math.cos(a + .262) * r * .966, {ry: a + .262, b: 0}); }
      else if (state === 'trial') { M.cyl(1.9, 1.9, h - .04, 12, jit(CARD, .02), x, y0 + .2 + h / 2, z); for (let k = 0; k < 12; k++) { const a = k / 12 * 6.283; L.box(.06, h, .06, PLAN, x + Math.sin(a) * 1.92, y0 + .2 + h / 2, z + Math.cos(a) * 1.92, {b: 0}); } }
      else { const rows = Math.max(1, Math.round(h / .45)); for (let r = 0; r < rows; r++) for (let k = 0; k < 16; k++) { const a = (k + (r % 2) / 2) / 16 * 6.283; M.box(.78, h / rows * .97, .34, jit(rnd() < .2 ? C.brick2 : C.brick, .05), x + Math.sin(a) * 1.9, y0 + .2 + (r + .5) * h / rows, z + Math.cos(a) * 1.9, {ry: a, b: .05}); } M.cyl(1.8, 1.8, h, 16, C.brick2, x, y0 + .2 + h / 2, z); }
    }
    const top = stands(parts) ? 3.3 : .25 + 3.2 * storeys(parts, 1)[0].h;
    M.cyl(2.25, 2.25, .2, 18, C.cream, x, top + .1, z); M.cone(2.45, 1.5, 14, C.copper, x, top + .95, z); M.cone(1.3, .8, 14, C.snow, x, top + 1.36, z); M.ball(.16, C.gold, x, top + 1.82, z);
    for (let k = 0; k < 8; k++) { const a = (k + .5) / 8 * 6.283; L.box(.4, .6, .08, WARM, x + Math.sin(a) * 2.07, Math.min(1.6, top - .5), z + Math.cos(a) * 2.07, {ry: a}); }
  });
  /* the signpost of the routes at the crossing */
  S.cyl(1.15, 1.2, .14, 20, C.pale, 8, .06, 0); S.box(.14, 2.3, .14, C.wood3, 8, 1.1, -1.25);
  for (const [v, s, col] of [[2, .25, C.red], [1.6, -.2, C.teal], [1.2, .2, C.gold]]) S.box(.95, .26, .08, col, 8 + s, v, -1.15, {b: .03});

  /* ---- the application and the two PHP workshops ---- */
  function shop(M, L, x, z, col, top) {
    M.box(2.6, .24, 2.8, C.stone2, x, .08, z);
    for (let r = 0; r < 5; r++) M.box(2.1 - (r % 2) * .03, .4, 2.3 - (r % 2) * .03, jit(col, .06), x, .4 + r * .41, z, {b: .05});
    M.box(.1, 1.2, .8, C.wood3, x - 1.07, .8, z); L.box(.06, .42, .42, WARM, x - 1.07, 1.75, z + .75); L.box(.06, .42, .42, WARM, x - 1.07, 1.75, z - .75); L.box(.6, .5, .06, WARM, x, 1.35, z + 1.17);
    gable(M, x, 2.25, z, 2.3, 2.5, 1, top);
    M.box(.45, 1.1, .45, C.stone, x + .5, 3.2, z - .5); M.box(.52, .12, .52, C.snow, x + .5, 3.78, z - .5);
  }
  shop(S, G, 15.2, 0, C.brick, C.teal);
  shop(S, G, 15.6, -6.3, 0xe3d3b4, C.stone2);
  for (const z of [-6.3, 6.3]) { S.box(2.3, .2, 2.3, C.wood2, 13, .1, z); S.box(2.1, .08, 2.1, C.pale, 13, .22, z); }
  twice('warm', (M, L, parts) => {
    const x = 15.6, z = 6.3;
    for (const {state, y0, h} of storeys(parts, 2.2)) part(M, L, state, 2.1, h, 2.3, x, y0, z, HOUSE.warm[0]);
    if (stands(parts)) { gable(M, x, 2.25, z, 2.3, 2.5, 1, HOUSE.warm[1]); M.box(.1, 1.2, .8, C.wood3, x - 1.07, .7, z); for (const s of [-.75, .75]) L.box(.06, .42, .42, WARM, x - 1.07, 1.7, z + s); L.box(.6, .5, .06, WARM, x, 1.35, z + 1.17); }
    scaffold(M, parts, x, z + 1.5, 2.1);
  });
  /* the framework: seven blocks that a request needs before the page can be made */
  const tower = {};
  for (const [who, z] of [['classic', -6.3], ['warm', 6.3]]) {
    tower[who] = [[.45, .45], [-.45, .45], [.45, -.45], [-.45, -.45], [0, .3], [0, -.35], [0, 0]].map(([dx, dz], k) => {
      const M = new Mesher(), v = k < 4 ? .62 : k < 6 ? 1.3 : 1.98;
      M.box(k === 6 ? .7 : k > 3 ? 1.1 : .84, .64, k === 6 ? .7 : k > 3 ? .66 : .84, [BLUE, C.teal, 0x5b8fc4, C.pine2, 0x4a7fb8, C.teal, C.gold][k], 0, 0, 0);
      const m = solid(M.build(mat)); m.position.set(13 + dx, v, z + dz); m.userData.y = v; scene.add(m); return m;
    });
  }

  /* ---------------- trees and lamps ---------------- */
  const pine = (x, z, s) => { S.cyl(.13 * s, .17 * s, .5 * s, 6, C.wood3, x, .22 * s, z); const c = jit(rnd() < .5 ? C.pine : C.pine2, .06), r0 = rnd() * 6; for (let k = 0; k < 3; k++) { const r = (.85 - k * .2) * s, v = (.75 + k * .52) * s; S.cone(r, .85 * s, 8, c, x, v, z, {ry: r0 + k}); S.cone(r * .56, .46 * s, 8, C.snow, x, v + .23 * s, z, {ry: r0 + k}); } };
  for (const [x, z, s] of [[-5, -3, .9], [-4.4, 3, .8], [-7.8, -9, 1], [-4.6, -8.9, 1.2], [-2, -9, .8], [.4, -3, .9], [.2, 3.1, .7], [-5.6, 9, .7], [5.3, -7.9, 1.2], [6.8, -8.2, .9], [10.8, -8.3, 1.1], [17.4, -3.2, 1.1], [17.5, 3.2, 1.2], [6, 5, .9], [7.4, 7.4, .8], [9.8, 8.2, .6], [-19.7, -7.4, .6], [-19.8, 1.5, .6], [-19.7, 7.5, .6]]) pine(x, z, s);
  for (const [x, z] of [[-5.2, -7.7], [-5.2, 1.7], [-5.2, 3.6], [5, 1.5], [10.6, 1.7], [5, -1.6]]) { S.box(.14, 1.9, .14, C.iron, x, .9, z, {b: .03}); G.box(.3, .34, .3, WARM, x, 2, z); S.cone(.32, .26, 4, C.iron, x, 2.3, z, {ry: Math.PI / 4}); S.box(.2, .08, .2, C.snow, x, 2.45, z, {b: .03}); }
  scene.add(solid(S.build(mat)), G.build(glow));
  {
    const M = new Mesher(), m2 = new T3.MeshLambertMaterial({vertexColors: true, transparent: true, opacity: .7, depthWrite: false});
    for (const [x, v, z] of [[-14, -8, -10], [-16, -9, 9], [4, -9, 13], [22, -8, 4], [12, -10, -14]]) for (let k = 0; k < 6; k++) M.ball(1.1 + rnd() * .8, C.white, x + (k - 3) * 1.3, v + rnd() * .5, z + (rnd() - .5) * 2, {sy: .5}, 1);
    const m = M.build(m2); scene.add(m); scene.userData.cloud = m2;
  }

  /* ---------------- builders on the open sites ---------------- */
  function person(M, coat, cap) {
    for (const s of [-.17, .17]) { M.box(.22, .34, .24, C.dark, s, .2, 0); M.box(.26, .14, .36, C.wood3, s, .07, .06); }
    M.box(.72, .66, .5, coat, 0, .68, 0, {b: .12}); M.box(.76, .11, .54, C.wood3, 0, .45, 0);
    M.box(.62, .54, .54, C.skin, 0, 1.3, 0, {b: .14});
    for (const k of [-.13, .13]) { M.box(.09, .12, .05, C.dark, k, 1.33, .275, {b: .02}); M.box(.09, .06, .04, 0xe88a72, k * 1.6, 1.19, .27, {b: .015}); }
    M.box(.1, .11, .08, 0xe5a37c, 0, 1.22, .29, {b: .03}); M.cyl(.36, .4, .2, 10, cap, 0, 1.62, 0); M.cyl(.46, .46, .05, 10, cap, 0, 1.54, .04);
    M.box(.17, .5, .22, coat, -.47, .72, 0, {rz: -.2});
  }
  const crew = [];
  const YARD = {h1: [-1.6, -3.1], h2: [-2.4, 3.1], tls: [-5.6, -3], warm: [13.6, 8.6], table: [4.4, -4.4], h3: [-3.4, 8.9], core: [5.4, -3.6], quic: [-5.8, 8.6]};
  for (const id in YARD) if (progress.sites[id].some(p => p.state === 'open')) {
    const g = new T3.Group(), M = new Mesher(), A = new Mesher(), arm = new T3.Group();
    person(M, [BLUE, C.red, C.pine2, C.teal][crew.length % 4], C.gold);
    A.box(.18, .22, .5, BLUE, 0, 0, .2); A.box(.18, .18, .16, C.skin, 0, 0, .5); A.box(.09, .52, .09, C.wood, 0, .14, .54, {b: .02}); A.box(.22, .22, .44, C.iron, 0, .44, .56);
    arm.add(A.build(mat)); arm.position.set(.47, .9, .02); g.add(solid(M.build(mat)), arm);
    g.position.set(YARD[id][0], .04, YARD[id][1]); g.rotation.y = id === 'h2' || id === 'warm' || id === 'h3' ? Math.PI : id === 'table' ? -1.6 : id === 'h1' ? Math.PI : 1.2;
    views[id].now.add(g); crew.push({g, arm});
  }

  /* ---------------- parcels ---------------- */
  const tex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.45, 'rgba(255,255,255,.4)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new T3.CanvasTexture(c); })();
  const blobMat = new T3.MeshBasicMaterial({map: tex, color: 0x102030, transparent: true, opacity: .45, depthWrite: false}), blobGeo = new T3.PlaneGeometry(1.2, 1.2).rotateX(-Math.PI / 2);
  const cache = {};
  function shape(name, build) { return cache[name] ||= (() => { const M = new Mesher(), L = new Mesher(); build(M, L); return [M.pos.length ? solid(M.build(mat)) : null, L.pos.length ? L.build(glow) : null]; })(); }
  const LOOK = {
    /* A request behind the module: a walking lantern, the same for every protocol, with the scarf of its stream. */
    req: (M, L, s) => {
      for (const k of [-.2, .2]) { M.box(.18, .3, .2, C.dark, 0, .17, k); }
      M.box(.66, .12, .7, C.copper, 0, .4, 0); L.box(.52, .62, .56, 0xffd874, 0, .76, 0, {b: .09});
      for (const a of [-.27, .27]) for (const b of [-.3, .3]) M.box(.08, .66, .08, C.copper2, a, .76, b, {b: .02});
      M.box(.72, .11, .74, C.copper, 0, 1.12, 0); M.cone(.52, .3, 4, C.copper, 0, 1.3, 0, {ry: Math.PI / 4}); M.torus(.12, .04, C.copper2, 0, 1.52, 0);
      M.box(.78, .2, .82, STREAM[s], 0, .52, 0, {b: .06});
      for (const k of [-.13, .13]) M.box(.05, .13, .09, C.dark, .29, .82, k, {b: .02});
    },
    /* A part of a response: a gift box in the colour of the stream. */
    res: (M, L, s) => { M.box(.62, .5, .62, STREAM[s], 0, .3, 0); M.box(.68, .13, .68, STREAM2[s], 0, .56, 0, {b: .04}); M.box(.12, .54, .7, C.cream, 0, .32, 0, {b: .02}); M.box(.7, .54, .12, C.cream, 0, .32, 0, {b: .02}); M.torus(.11, .045, C.cream, -.1, .7, 0, {ry: .3}); M.torus(.11, .045, C.cream, .1, .7, 0, {ry: -.3}); },
    /* On the network. HTTP/1: a sheet that everybody can read. HTTP/2 and HTTP/3: a sealed box with codes. */
    h1: (M, L, s) => { M.box(.1, .95, .8, C.white, 0, .75, 0, {b: .03}); for (let k = 0; k < 5; k++) for (const x of [-.06, .06]) M.box(.02, .06, k === 4 ? .25 : .55, C.dark, x, 1.05 - k * .15, 0, {b: 0}); M.box(.16, .14, .84, STREAM[s], 0, .3, 0); for (const k of [-.18, .18]) M.box(.2, .24, .16, C.dark, 0, .12, k); },
    code: (M, L, s) => { M.box(.66, .4, .62, STREAM[s], 0, .28, 0); for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) if ((i * 2 + k + s) % 3) M.box(.13, .05, .12, C.cream, (i - 1) * .19, .5, (k - 1) * .19, {b: .01}); M.box(.2, .2, .04, C.gold, 0, .28, .32, {b: .02}); },
    wagon: M => { M.box(.86, .12, .78, C.iron, 0, .16, 0, {b: .03}); for (const a of [-.27, .27]) for (const b of [-.36, .36]) M.cyl(.14, .14, .07, 9, C.dark, a, .12, b, {rx: Math.PI / 2}); M.box(.2, .06, .1, C.iron, .5, .16, 0, {b: .01}); },
    sled: M => { for (const s of [-.3, .3]) { M.box(.95, .07, .08, C.copper2, 0, .05, s, {b: .02}); M.box(.2, .07, .08, C.copper2, -.52, .12, s, {rz: -.7, b: .02}); } M.box(.8, .08, .72, C.wood, 0, .16, 0, {b: .02}); }
  };
  function dress(name, s) {
    const g = new T3.Group();
    for (const m of shape(name + (s === undefined ? '' : s), (M, L) => LOOK[name](M, L, s))) if (m) { const c = m.clone(); g.add(c); }
    return g;
  }
  let sim = null, crowd = [];
  /* A lantern of the live numbers goes to the application and comes back as a box, 9 seconds in all. */
  const FLOW = [['client', 0, 'req', 'wire'], ['gate', 1.4, 'req', 'wire'], ['house', 2, 'req', 'wire'], ['house', 2.4, 'req', 'core'], ['table', 2.9, 'req', 'core'], ['exit', 3.7, 'req', 'core'], ['core', 4.2, 'req', 'core'], ['work', 5, 'req', 'core']];
  const BACK = [['work', 5.2, 'res', 'core'], ['core', 6, 'res', 'core'], ['house', 7, 'res', 'core'], ['house', 7.3, 'res', 'wire'], ['gate', 7.8, 'res', 'wire'], ['client', 9, 'res', 'wire']];
  const POOL = 64, flow = () => ({flow: true, parcels: Array.from({length: POOL * 2}, (_, i) => {
    const keys = (i % 2 ? BACK : FLOW).map(([at, t, , form]) => ({at, t, form}));
    return {proto: 'h1', s: (i >> 1) % 3, k: 0, kind: i % 2 ? 'res' : 'req', keys, from: keys[0].t, to: keys[keys.length - 1].t};
  })});
  let nextBorn = 0;
  function born(clock) { for (const i of [0, 1]) crowd[nextBorn * 2 + i].born = clock; nextBorn = (nextBorn + 1) % POOL; }
  function load(next) {
    for (const c of crowd) scene.remove(c.g, c.blob);
    sim = next; nextBorn = 0;
    crowd = sim.parcels.map(p => {
      const g = new T3.Group(), core = dress(p.kind, p.s), wire = new T3.Group();
      if (p.proto && look(p.proto).carrier === 'walk') wire.add(p.kind === 'req' ? dress('h1', p.s) : dress('res', p.s));
      else if (p.proto) { const cargo = dress(p.kind === 'req' ? 'code' : 'res', p.s); cargo.position.y = .2; wire.add(cargo, dress(look(p.proto).carrier)); }
      g.add(core, wire); scene.add(g);
      const blob = new T3.Mesh(blobGeo, blobMat); scene.add(blob);
      return {p, g, core, wire, blob};
    });
  }

  /* ---------------- places ---------------- */
  function place(k, p) {
    if (p.who) { const s = p.who === 'classic' ? -1 : 1; return k.at === 'core' ? [8.4, .1, s * .9] : [11.6, .1, s * 6.3 + (p.kind === 'res' ? .5 : -.5)]; }
    const z = LANE[p.proto], side = p.kind === 'req' ? -1 : 1;
    const way = look(p.proto).way, lane = way === 'ice' ? z + (p.s - 1) * 1.15 : z + side * (way === 'rails' ? .4 : .42);
    const deck = way === 'rails' ? .12 : way === 'bridge' ? .04 : 0;
    switch (k.at) {
      case 'client': return [-17.2, deck, lane];
      case 'held': return [-15.9 + (k.q || 0) * .98, deck, lane];
      case 'mid': return [-12.4, deck, lane];
      case 'sink': return [-12.4, -5, lane + 2.2];
      case 'gate': return [-7, .08, lane];
      case 'house': return k.form === 'wire' ? [-3.2, .08, lane] : p.kind === 'req' ? [-.6, .08, z - .4] : [.2, .08, z + (p.s - 1) * (way === 'ice' ? 1.15 : 1)];
      case 'table': return [2.7, .4, z];
      case 'exit': return [4.8, .08, -.4];
      case 'core': return [8, .13, side * .4];
      default: return [12.9, .08, (p.s - 1) * .95];
    }
  }
  const lerp = (a, b, f) => a.map((v, i) => v + (b[i] - v) * f);
  function via(q, p) {
    const a = place(q.a, p), b = place(q.b, p), f = q.f;
    if (q.a.at === 'table' && q.b.at === 'exit') { const m = [2.7, .4, -.4], c = .7; return f < c ? lerp(a, m, f / c) : lerp(m, b, (f - c) / (1 - c)); }        /* along the table, then down */
    if (q.a.at === 'core' && q.b.at === 'house') { const m = [4.4, .1, .5], c = .45; return f < c ? lerp(a, m, f / c) : lerp(m, b, (f - c) / (1 - c)); }
    if (q.b.at === 'sink') return [a[0] + f * .5, a[1] + f * 1.2 - f * f * 6.5, a[2] + (b[2] - a[2]) * f];
    return lerp(a, b, f);
  }

  /* ---------------- snow and light ---------------- */
  const flakes = 420, base = new Float32Array(flakes * 3);
  for (let i = 0; i < flakes; i++) { base[i * 3] = -24 + rnd() * 46; base[i * 3 + 1] = rnd() * 15; base[i * 3 + 2] = -14 + rnd() * 28; }
  const sg = new T3.BufferGeometry(); sg.setAttribute('position', new T3.BufferAttribute(base.slice(), 3));
  const snow = new T3.Points(sg, new T3.PointsMaterial({map: tex, color: 0xffffff, size: .24, transparent: true, depthWrite: false, opacity: .9})); scene.add(snow);
  const hemi = new T3.HemisphereLight(), sun = new T3.DirectionalLight();
  sun.position.set(-14, 30, 20); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, {left: -26, right: 26, top: 22, bottom: -22, near: 5, far: 80}); sun.shadow.bias = -.0004; sun.shadow.normalBias = .03;
  scene.add(hemi, sun, sun.target);
  const lamps = [[-5, 2.4, -2], [5, 2.4, 1.4], [12, 2.4, 4], [12, 2.4, -4]].map(([x, v, z]) => { const l = new T3.PointLight(0xffb060, 0, 12, 1.6); l.position.set(x, v, z); scene.add(l); return l; });
  function setTheme(dark) {
    hemi.color.setHex(dark ? 0x8fc9c4 : 0xdcefff); hemi.groundColor.setHex(dark ? 0x22403f : 0xc49a80); hemi.intensity = dark ? 1.2 : 1.55;
    sun.color.setHex(dark ? 0xa8dfe6 : 0xffe1bb); sun.intensity = dark ? 1.05 : 1.95;
    locks.setNight(dark); lamps.forEach(l => { l.intensity = dark ? 14 : 0; });
    scene.userData.cloud.opacity = dark ? .16 : .7;
    renderer.shadowMap.needsUpdate = true;
  }

  /* ---------------- one moment ---------------- */
  let shown = null;
  function update(t, clock, o) {
    const want = o.sites ? JSON.stringify(o.sites) : String(o.today);      /* o.sites = {id: 'now' | 'later' | 'plot'} for the bench */
    if (shown !== want) { shown = want; for (const id in views) { const v = o.sites && o.sites[id] || (o.today ? 'now' : 'later'); for (const k in views[id]) views[id][k].visible = k === v; } renderer.shadowMap.needsUpdate = true; }
    for (const c of crowd) {
      const q = MODEL.at(c.p, sim.flow ? clock - (c.born === undefined ? 1e9 : c.born) : t), on = !!q;
      c.g.visible = on; c.blob.visible = on;
      if (!on) continue;
      const pos = via(q, c.p), next = via({...q, f: Math.min(1, q.f + .02)}, c.p), dx = next[0] - pos[0], dz = next[2] - pos[2], moves = Math.hypot(dx, dz) > .0005;
      const walks = q.form === 'core' ? c.p.kind === 'req' : c.p.proto && look(c.p.proto).carrier === 'walk';
      c.core.visible = q.form === 'core'; c.wire.visible = !c.core.visible;
      c.g.position.set(pos[0], pos[1] + (moves && walks && !o.calm ? Math.abs(Math.sin(t * 9 + c.p.s)) * .13 : 0), pos[2]);
      if (moves && q.b.at !== 'sink') c.g.rotation.set(0, Math.atan2(-dz, dx), 0);
      if (q.b.at === 'sink') c.g.rotation.z = q.f * 2.4; else c.g.rotation.z = 0;
      c.blob.position.set(pos[0], Math.max(pos[1], .02) + .06, pos[2]);
      if (q.b.at === 'sink') c.blob.visible = false;
    }
    for (const who in tower) {
      const v = sim.builds ? WORKSHOP.built(sim, who, t) : 1;
      tower[who].forEach((m, k) => { const f = Math.max(0, Math.min(1, v * 7 - k)); m.visible = f > 0; m.position.y = m.userData.y + (1 - f) * 1.2; m.scale.setScalar(.3 + .7 * f); });
    }
    if (o.today) crew.forEach((c, k) => { const ph = (o.air * 1.5 + k * .37) % 1; c.arm.rotation.x = o.calm ? -.4 : (ph < .7 ? -1.5 * Math.sin(ph / .7 * Math.PI / 2) : -1.5 * (1 - (ph - .7) / .3)) + .15; });
    snow.visible = !o.calm;
    if (!o.calm) { const a = sg.attributes.position; for (let i = 0; i < flakes; i++) { a.array[i * 3] = base[i * 3] + Math.sin(o.air * .6 + i) * .4; a.array[i * 3 + 1] = ((base[i * 3 + 1] - o.air * (.7 + (i % 5) * .12)) % 15 + 15) % 15; } a.needsUpdate = true; }
  }

  /* ---------------- camera ---------------- */
  let width = 1, height = 1;
  function resize(w, h) { width = w; height = h; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  function aim(c) {
    const cp = Math.cos(c.pitch);
    camera.position.set(c.x + Math.sin(c.yaw) * cp * c.dist, 1 + Math.sin(c.pitch) * c.dist, c.z + Math.cos(c.yaw) * cp * c.dist);
    camera.lookAt(c.x, 1, c.z);
    if (c.offx || c.offy) camera.setViewOffset(width, height, c.offx || 0, c.offy || 0, width, height); else camera.clearViewOffset();
    camera.updateMatrixWorld();
  }
  const tmp = new T3.Vector3();
  function project(at) { tmp.set(at[0], at[1], at[2]).project(camera); return {x: (tmp.x + 1) / 2 * width, y: (1 - tmp.y) / 2 * height, z: tmp.z}; }
  const stage = canvas.parentElement, render = () => { renderer.render(scene, camera); stage.classList.toggle('live', !renderer.getContext().isContextLost()); };
  canvas.addEventListener('webglcontextlost', () => stage.classList.remove('live'));
  setLock('openssl3'); setTheme(false);
  return {setTheme, load, flow, born, update, resize, aim, project, setLock, render, renderer};
}
