'use strict';
/*
 * Drawing of the island. Reads PLACES, P, cell, IN, OUT, BIN, BOUT from story.js.
 * createWorld(canvas) returns the world; world.draw(state, time) draws one frame.
 */
function createWorld(canvas) {
  const T3 = THREE, V = (x, y, z) => new T3.Vector3(x, y, z);
  const renderer = new T3.WebGLRenderer({canvas, antialias: true, alpha: true});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T3.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const scene = new T3.Scene();
  const camera = new T3.PerspectiveCamera(34, 1, 1, 400);

  /* ---------------- colours ---------------- */
  const C = {
    snow: 0xeef5f8, snow2: 0xdfeaf2, soil: 0x86593f, soil2: 0x6d4634, stone: 0x8d929c, stone2: 0x6f7480, ice: 0xcdeefa,
    wood: 0xb07a4c, wood2: 0x855739, wood3: 0x60402c, pale: 0xd9ad77, brick: 0xb8503b, brick2: 0x9b3f31, copper: 0xc87b42,
    copper2: 0xa45f31, pine: 0x2f6b52, pine2: 0x3f8260, teal: 0x1f8a86, iron: 0x3b4149, dark: 0x262b33, cream: 0xf6ead2,
    white: 0xfbfdff, red: 0xc9362f, green: 0x3f9a58, gold: 0xf2b83d, skin: 0xf0bd92, cobble: 0xbd9a76, cobble2: 0xa8825f, leather: 0x8a5a35
  };

  /* A seeded random: the island is the same on every visit. */
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const jit = (hex, a = .04) => new T3.Color(hex).offsetHSL(0, 0, (rnd() - .5) * a);

  /* ---------------- merged geometry ---------------- */
  class Mesher {
    constructor() { this.pos = []; this.nor = []; this.col = []; }
    tri(a, b, c, n, col) {
      for (const v of [a, b, c]) { this.pos.push(v.x, v.y, v.z); this.nor.push(n.x, n.y, n.z); this.col.push(col.r, col.g, col.b); }
    }
    /* A box with a constant bevel: 44 triangles, flat normals. y is the centre. */
    box(w, h, d, color, x = 0, y = 0, z = 0, o = {}) {
      const col = color.isColor ? color : new T3.Color(color);
      const hx = w / 2, hy = h / 2, hz = d / 2, b = Math.min(o.b === undefined ? .07 : o.b, hx * .7, hy * .7, hz * .7);
      const m = new T3.Matrix4().makeRotationFromEuler(new T3.Euler(o.rx || 0, o.ry || 0, o.rz || 0, 'YXZ')).setPosition(x, y, z);
      const k = (sx, sy, sz) => [V(sx * hx, sy * (hy - b), sz * (hz - b)), V(sx * (hx - b), sy * hy, sz * (hz - b)), V(sx * (hx - b), sy * (hy - b), sz * hz)];
      const c = {}; for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) c[[sx, sy, sz]] = k(sx, sy, sz);
      const at = (s, axis) => c[s][axis];
      const emit = pts => {
        const n = V(0, 0, 0).subVectors(pts[1], pts[0]).cross(V(0, 0, 0).subVectors(pts[2], pts[0]));
        const mid = pts.reduce((s, p) => s.add(p), V(0, 0, 0));
        if (n.dot(mid) < 0) { pts.reverse(); n.negate(); }
        n.normalize().transformDirection(m);
        const q = pts.map(p => p.clone().applyMatrix4(m));
        for (let i = 1; i < q.length - 1; i++) this.tri(q[0], q[i], q[i + 1], n, col);
      };
      for (let a = 0; a < 3; a++) {
        const u = (a + 1) % 3, v = (a + 2) % 3;
        for (const s of [-1, 1]) emit([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => { const q = []; q[a] = s; q[u] = i; q[v] = j; return at(q, a); }));
        /* edges that run along axis a */
        for (const i of [-1, 1]) for (const j of [-1, 1]) {
          const p0 = [], p1 = []; p0[a] = -1; p1[a] = 1; p0[u] = p1[u] = i; p0[v] = p1[v] = j;
          emit([at(p0, u), at(p1, u), at(p1, v), at(p0, v)]);
        }
      }
      for (const key in c) emit(c[key].slice());
      return this;
    }
    /* Any three.js geometry, flat shaded. */
    geo(g, color, x = 0, y = 0, z = 0, o = {}) {
      const col = color.isColor ? color : new T3.Color(color);
      const q = g.index ? g.toNonIndexed() : g.clone();
      const m = new T3.Matrix4().compose(V(x, y, z), new T3.Quaternion().setFromEuler(new T3.Euler(o.rx || 0, o.ry || 0, o.rz || 0, 'YXZ')), V(o.sx || 1, o.sy || 1, o.sz || 1));
      q.applyMatrix4(m);
      const p = q.attributes.position;
      for (let i = 0; i < p.count; i += 3) {
        const a = V(0, 0, 0).fromBufferAttribute(p, i), b = V(0, 0, 0).fromBufferAttribute(p, i + 1), c = V(0, 0, 0).fromBufferAttribute(p, i + 2);
        const n = V(0, 0, 0).subVectors(b, a).cross(V(0, 0, 0).subVectors(c, a));
        if (n.lengthSq() < 1e-12) continue;
        this.tri(a, b, c, n.normalize(), col);
      }
      g.dispose(); q.dispose();
      return this;
    }
    cyl(rt, rb, h, seg, color, x, y, z, o) { return this.geo(new T3.CylinderGeometry(rt, rb, h, seg), color, x, y, z, o); }
    cone(r, h, seg, color, x, y, z, o) { return this.geo(new T3.ConeGeometry(r, h, seg), color, x, y, z, o); }
    ball(r, color, x, y, z, o, detail = 0) { return this.geo(new T3.IcosahedronGeometry(r, detail), color, x, y, z, o); }
    torus(r, t, color, x, y, z, o) { return this.geo(new T3.TorusGeometry(r, t, 6, 14), color, x, y, z, o); }
    build(material) {
      const g = new T3.BufferGeometry();
      g.setAttribute('position', new T3.Float32BufferAttribute(this.pos, 3));
      g.setAttribute('normal', new T3.Float32BufferAttribute(this.nor, 3));
      g.setAttribute('color', new T3.Float32BufferAttribute(this.col, 3));
      return new T3.Mesh(g, material);
    }
  }

  const matStatic = new T3.MeshLambertMaterial({vertexColors: true});
  const matGlass = new T3.MeshBasicMaterial({vertexColors: true});
  const matProtoGlass = new T3.MeshBasicMaterial({vertexColors: true});
  const solid = mesh => { mesh.castShadow = true; mesh.receiveShadow = true; return mesh; };

  const S0 = new Mesher(), G0 = new Mesher();   /* static solids and static glowing windows */
  const eaves = [];                               /* lines where the holiday garlands hang */
  const WARM = 0xffcf70;

  /* ---------------- terrain ---------------- */
  const islets = [{x: -22.4, z: 9.8, r: 3.7}, {x: -21.6, z: -13, r: 3.9}];
  function land(cx, cz, R, layers) {
    const n = Math.ceil(R);
    const inside = (i, j, r) => Math.hypot(i, j) <= r;
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      if (!inside(i, j, R)) continue;
      const top = -rnd() * .05;
      S0.box(1.0, .6, 1.0, jit(rnd() < .12 ? C.snow2 : C.snow, .025), cx + i, top - .3, cz + j, {b: .08});
    }
    let y = -.55;
    layers.forEach(([r, h, col], li) => {
      for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
        const rr = r + (rnd() - .5) * .9;
        if (!inside(i, j, rr)) continue;
        const next = layers[li + 1] ? layers[li + 1][0] : -1;
        const edge = !inside(Math.abs(i) + 1, Math.abs(j), r - .5) || !inside(Math.abs(i), Math.abs(j) + 1, r - .5) || !inside(i, j, next - 1);
        if (!edge) continue;
        const hh = h * (1 + rnd() * .25);
        S0.box(1.0, hh, 1.0, jit(col, .09), cx + i, y - hh / 2, cz + j, {b: .1});
      }
      y -= h;
    });
    for (let a = 0; a < Math.PI * 2; a += .9 / R) {
      if (rnd() < .45) continue;
      const r = R - .15 - rnd() * .3, len = .35 + rnd() * .9;
      S0.cone(.11 + rnd() * .07, len, 5, C.ice, cx + Math.cos(a) * r, -.55 - len / 2, cz + Math.sin(a) * r, {rx: Math.PI});
    }
  }
  land(0, 0, 16, [[15.6, 1, C.soil], [14.2, 1.1, C.soil2], [12, 1.2, C.stone], [9, 1.3, C.stone2], [5.5, 1.4, C.stone], [2.4, 1.6, C.stone2]]);
  for (const s of islets) land(s.x, s.z, s.r, [[s.r - .3, .8, C.soil], [s.r - 1.1, .9, C.stone], [s.r - 2.1, 1.1, C.stone2]]);

  const onLand = (x, z, m = 0) => Math.hypot(x, z) < 16 - m || islets.some(s => Math.hypot(x - s.x, z - s.z) < s.r - m);

  /* ---------------- roads and bridges ---------------- */
  const roads = [
    [P.home, P.bridge1, P.gate, P.table, P.disp, P.yardW],
    [P.disp, [-3.4, 0, 6], P.files],
    [P.disp, [-6, 0, 6], P.logs],
    [P.table, [-8.4, 0, 2.2], P.upRoad, P.upEdge, P.up],
    [P.yardE, P.anvil1], [P.yardE, [8.2, 0, .9], P.anvil2], [[8.2, 0, .9], [6.2, 0, 5.4], P.anvil3]
  ];
  const bridgeRails = [];
  for (const line of roads) for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], dx = b[0] - a[0], dz = b[2] - a[2], len = Math.hypot(dx, dz), ang = Math.atan2(dx, dz);
    const nx = dz / len, nz = -dx / len;
    let from = null, last = null;
    for (let s = 0; s <= len; s += .48) {
      const x = a[0] + dx * s / len, z = a[2] + dz * s / len;
      if (onLand(x, z, .35)) {
        for (const side of [-.34, .34]) S0.box(.52 + rnd() * .14, .16, .4 + rnd() * .08, jit(rnd() < .5 ? C.cobble : C.cobble2, .08), x + nx * (side + (rnd() - .5) * .12), -.035 + rnd() * .015, z + nz * (side + (rnd() - .5) * .12), {ry: ang + (rnd() - .5) * .25, b: .06});
        if (from) { bridgeRails.push([from, last]); from = null; }
      } else {
        S0.box(1.7, .16, .4, jit(C.wood, .1), x, -.06, z, {ry: ang, b: .05});
        if (!from) from = [x - dx / len * .5, z - dz / len * .5, nx, nz];
        last = [x + dx / len * .5, z + dz / len * .5];
      }
    }
    if (from) bridgeRails.push([from, last]);
  }
  for (const [[x0, z0, nx, nz], [x1, z1]] of bridgeRails) {
    const len = Math.hypot(x1 - x0, z1 - z0), ang = Math.atan2(x1 - x0, z1 - z0), n = Math.max(1, Math.round(len / 1.5));
    for (const side of [-.82, .82]) {
      const ax = x0 + nx * side, az = z0 + nz * side, bx = x1 + nx * side, bz = z1 + nz * side;
      for (let k = 0; k <= n; k++) S0.box(.17, .9, .17, C.wood3, ax + (bx - ax) * k / n, .3, az + (bz - az) * k / n);
      S0.box(.11, .11, len, C.wood2, (ax + bx) / 2, .66, (az + bz) / 2, {ry: ang});
      eaves.push([[ax, .72, az], [bx, .72, bz]]);
      S0.box(.2, .26, len, C.wood3, (ax + bx) / 2, -.2, (az + bz) / 2, {ry: ang});
    }
  }

  /* ---------------- building blocks ---------------- */
  /* A gable roof with snow; the ridge runs along x when alongX is true. */
  function roof(M, cx, y, cz, len, span, rise, color, alongX, wall) {
    const a = Math.atan2(rise, span / 2), sl = Math.hypot(rise, span / 2) + .28;
    for (const s of [-1, 1]) {
      const off = s * (span / 4 + .07), yy = y + rise / 2 + .02;
      const put = (w, h, d, col, up, shift) => {
        const along = shift || 0, o = off + s * Math.sin(a) * up, v = yy + Math.cos(a) * up;
        if (alongX) M.box(w, h, d, col, cx + along, v, cz + o, {rx: s * a, b: .05});
        else M.box(d, h, w, col, cx + o, v, cz + along, {rz: -s * a, b: .05});
      };
      put(len, .2, sl, color, 0);
      put(len + .06, .14, sl * .72, jit(C.snow, .02), .16);
    }
    if (alongX) M.box(len + .12, .24, .34, C.snow, cx, y + rise + .2, cz, {b: .1});
    else M.box(.34, .24, len + .12, C.snow, cx, y + rise + .2, cz, {b: .1});
    if (wall !== undefined) {
      const sh = new T3.Shape(); sh.moveTo(-span / 2 + .1, 0); sh.lineTo(span / 2 - .1, 0); sh.lineTo(0, rise - .08);
      const g = new T3.ExtrudeGeometry(sh, {depth: len - .5, bevelEnabled: false});
      g.translate(0, 0, -(len - .5) / 2);
      M.geo(g, wall, cx, y, cz, {ry: alongX ? Math.PI / 2 : 0});
    }
  }
  /* A window on a wall that faces +z (ry 0), +x (PI/2) and so on. */
  function pane(M, G, x, y, z, ry, w = .55, h = .65, frame = C.cream) {
    const fx = Math.sin(ry), fz = Math.cos(ry);
    M.box(w + .18, h + .18, .1, frame, x, y, z, {ry, b: .03});
    G.box(w, h, .08, WARM, x + fx * .04, y, z + fz * .04, {ry, b: .02});
    M.box(.06, h, .06, frame, x + fx * .08, y, z + fz * .08, {ry, b: .01});
    M.box(w, .06, .06, frame, x + fx * .08, y, z + fz * .08, {ry, b: .01});
    M.box(w + .26, .09, .18, C.snow, x + fx * .08, y - h / 2 - .12, z + fz * .08, {ry, b: .04});
  }
  /* Rows of bricks give the walls the look of toy blocks. */
  function wall(M, w, h, d, x, y, z, a, b) {
    const rows = Math.round(h / .46), rh = h / rows, alongX = w >= d, L = alongX ? w : d;
    for (let r = 0; r < rows; r++) {
      const n = Math.max(1, Math.round(L / .85)), bl = L / n;
      let s = -L / 2;
      const parts = r % 2 ? [bl / 2, ...Array(n - 1).fill(bl), bl / 2] : Array(n).fill(bl);
      for (const l of parts) {
        const c = s + l / 2; s += l;
        M.box(alongX ? l : w, rh, alongX ? d : l, jit(rnd() < .18 ? b : a, .05), x + (alongX ? c : 0), y + rh * (r + .5), z + (alongX ? 0 : c), {b: .045});
      }
    }
  }

  /* The forge of a worker: an open front towards the anvil in the west. */
  function forge(M, G, roofCol = C.pine) {
    M.box(3.7, .3, 3.5, C.stone, 0, .1, 0);
    wall(M, .3, 2.2, 3.1, 1.4, .2, 0, C.brick, C.brick2);
    wall(M, 2.6, 2.2, .3, 0, .2, -1.4, C.brick, C.brick2);
    wall(M, 2.6, 2.2, .3, 0, .2, 1.4, C.brick, C.brick2);
    for (const s of [-1.4, 1.4]) M.box(.36, 2.3, .36, C.wood3, -1.35, 1.35, s);
    M.box(.34, .34, 3.2, C.wood3, -1.35, 2.3, 0);
    roof(M, .05, 2.42, 0, 3.5, 3.55, 1.25, roofCol, true, C.wood);
    /* the hearth inside */
    M.box(.7, 1.1, 1.5, C.stone2, .9, .8, 0);
    G.box(.1, .5, .9, 0xff8a2a, .52, .75, 0);
    G.box(.12, .22, .5, 0xffd25a, .5, .66, .05);
    pane(M, G, -.4, 1.35, 1.58, 0); pane(M, G, .7, 1.35, 1.58, 0);
    pane(M, G, 1.58, 1.35, .2, Math.PI / 2, .7);
    pane(M, G, -.2, 1.35, -1.58, Math.PI);
    G.box(.04, .34, .34, WARM, -1.62, 2.82, 0, {rx: Math.PI / 4});
    /* chimney */
    wall(M, .75, 1.9, .75, .75, 2.5, -.8, C.stone, C.stone2);
    M.box(.95, .2, .95, C.dark, .75, 4.45, -.8);
    M.box(.9, .12, .9, C.snow, .75, 4.6, -.8, {b: .05});
    /* a barrel and a sack */
    M.cyl(.33, .3, .7, 9, C.wood, -1.1, .6, 2.05);
    M.cyl(.35, .35, .08, 9, C.iron, -1.1, .72, 2.05);
    M.cyl(.3, .3, .06, 9, C.snow, -1.1, .97, 2.05);
  }
  function anvil(M, x, z) {
    M.cyl(.34, .4, .5, 8, C.wood2, x, .22, z);
    M.box(.34, .2, .42, C.iron, x, .55, z, {b: .04});
    M.box(.5, .24, .85, C.iron, x, .76, z, {b: .05});
    M.cone(.13, .36, 6, C.iron, x, .77, z + .58, {rx: Math.PI / 2});
  }
  function place(M, G, fn, x, z, s = 1, ry = 0) {
    const m = new Mesher(), g = new Mesher();
    fn(m, g);
    const mat = new T3.Matrix4().compose(V(x, 0, z), new T3.Quaternion().setFromAxisAngle(V(0, 1, 0), ry), V(s, s, s));
    for (const [from, to] of [[m, M], [g, G]]) {
      const n3 = new T3.Matrix3().getNormalMatrix(mat);
      for (let i = 0; i < from.pos.length; i += 3) {
        const p = V(from.pos[i], from.pos[i + 1], from.pos[i + 2]).applyMatrix4(mat), n = V(from.nor[i], from.nor[i + 1], from.nor[i + 2]).applyMatrix3(n3).normalize();
        to.pos.push(p.x, p.y, p.z); to.nor.push(n.x, n.y, n.z); to.col.push(from.col[i], from.col[i + 1], from.col[i + 2]);
      }
    }
  }

  /* ---- worker forges ---- */
  place(S0, G0, forge, 12.1, P.anvil1[2], .9);
  place(S0, G0, forge, 11.9, P.anvil2[2], .9);
  anvil(S0, P.anvil1[0] + 1, P.anvil1[2]); anvil(S0, P.anvil2[0] + 1, P.anvil2[2]); anvil(S0, P.anvil3[0] + 1, P.anvil3[2]);
  for (const z of [P.anvil1[2], P.anvil2[2]]) {
    const x = z > 0 ? 12.15 : 11.95;
    eaves.push([[x - 1.57, 2.2, z + 1.67], [x + 1.57, 2.2, z + 1.67]]);
  }

  /* ---- prototype: a larger forge with a crane ---- */
  const GP = new Mesher();   /* its windows light up on their own */
  place(S0, GP, (m, g) => forge(m, g, C.copper), 6.6, -10.2, 1.2);
  S0.box(.28, 5.6, .28, C.gold, 3.9, 2.8, -10.8);
  S0.box(3.4, .24, .24, C.gold, 5.1, 5.55, -10.8);
  S0.box(.6, .5, .5, C.iron, 3.3, 5.4, -10.8);
  S0.box(.9, 1.1, .14, C.gold, 3.9, 4.9, -10.8, {rz: .7, b: .03});
  S0.box(.05, 1.0, .05, C.dark, 6.3, 5.0, -10.8, {b: .01});
  S0.box(.5, .4, .5, C.brick, 6.3, 4.4, -10.8);
  for (let y = .5; y < 4.6; y += .7) S0.box(.5, .08, .08, C.wood3, 3.9, y, -10.62, {b: .02});
  for (const [x, z] of [[4.3, -8], [4.9, -7.7], [4.55, -7.85]]) S0.box(.5, .34, .5, jit(C.brick, .08), x, x === 4.55 ? .56 : .2, z, {ry: rnd()});

  /* ---- the station of the router ---- */
  const HX = -5.6, HZ = -2;
  S0.cyl(3.15, 3.3, .4, 20, C.stone, HX, .1, HZ);
  for (let r = 0; r < 5; r++) for (let k = 0; k < 20; k++) {
    const a = (k + (r % 2) * .5) / 20 * Math.PI * 2;
    S0.box(.9, .5, .36, jit(rnd() < .2 ? C.brick2 : C.brick, .05), HX + Math.sin(a) * 2.72, .55 + r * .5, HZ + Math.cos(a) * 2.72, {ry: a, b: .05});
  }
  S0.cyl(2.6, 2.6, 2.5, 20, C.brick2, HX, 1.55, HZ);
  for (let k = 0; k < 10; k++) {
    const a = (k + .5) / 10 * Math.PI * 2;
    if (Math.cos(a) > .85) continue;
    const x = HX + Math.sin(a) * 2.9, z = HZ + Math.cos(a) * 2.9;
    pane(S0, G0, x, 1.55, z, a, .55, .85);
    S0.cyl(.36, .36, .1, 10, C.cream, x, 2.1, z, {ry: a, rx: Math.PI / 2});
    G0.cyl(.26, .26, .13, 10, WARM, x, 2.1, z, {ry: a, rx: Math.PI / 2});
  }
  S0.cyl(3.25, 3.25, .26, 20, C.cream, HX, 3.05, HZ);
  S0.cone(3.5, 1.9, 16, C.copper, HX, 4.1, HZ);
  S0.cyl(3.42, 3.55, .16, 16, C.snow, HX, 3.24, HZ);
  S0.cone(1.85, 1.02, 16, C.snow, HX, 4.56, HZ);
  for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2; S0.box(.09, .09, 3.95, C.copper2, HX + Math.sin(a) * 1.74, 4.11, HZ + Math.cos(a) * 1.74, {ry: a, rx: .496, b: .02}); }
  S0.cyl(.62, .62, .8, 10, C.cream, HX, 5.25, HZ);
  for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + .4; G0.box(.28, .46, .06, WARM, HX + Math.sin(a) * .6, 5.25, HZ + Math.cos(a) * .6, {ry: a}); }
  S0.cone(.85, .9, 10, C.teal, HX, 6.1, HZ);
  S0.ball(.17, C.gold, HX, 6.62, HZ);
  /* the porch with the clock, behind the turntable */
  const porchZ = HZ + 2.95;
  S0.box(2.5, 2.8, .7, C.cream, HX, 1.6, porchZ - .1);
  S0.box(1.2, 1.55, .12, C.wood3, HX, .95, porchZ + .28, {b: .04});
  G0.box(.9, 1.3, .08, 0xffb95a, HX, .9, porchZ + .33);
  S0.box(.08, 1.3, .1, C.wood3, HX, .9, porchZ + .37, {b: .01});
  for (const s of [-1, 1]) S0.box(.3, 2.9, .3, C.brick, HX + s * 1.25, 1.6, porchZ + .22);
  roof(S0, HX, 3.0, porchZ - .1, 1.25, 3.0, 1.45, C.teal, false, C.cream);
  S0.cyl(.62, .62, .14, 20, C.gold, HX, 3.4, porchZ + .55, {rx: Math.PI / 2});
  S0.cyl(.5, .5, .18, 20, C.white, HX, 3.4, porchZ + .56, {rx: Math.PI / 2});
  S0.box(.07, .38, .05, C.dark, HX, 3.54, porchZ + .67, {b: .01});
  S0.box(.28, .07, .05, C.dark, HX + .1, 3.4, porchZ + .67, {b: .01});
  eaves.push([[HX - 1.45, 3.0, porchZ + .6], [HX, 4.4, porchZ + .6]], [[HX, 4.4, porchZ + .6], [HX + 1.45, 3.0, porchZ + .6]]);
  for (let k = -4; k < 4; k++) {
    const a = k / 10 * Math.PI * 2 + Math.PI / 10, b = a + Math.PI / 5;
    eaves.push([[HX + Math.sin(a) * 3.55, 3.28, HZ + Math.cos(a) * 3.55], [HX + Math.sin(b) * 3.55, 3.28, HZ + Math.cos(b) * 3.55]]);
  }
  /* the turntable */
  const [tx, , tz] = P.table;
  S0.cyl(1.55, 1.6, .14, 24, C.stone2, tx, -.01, tz);
  S0.cyl(1.35, 1.35, .14, 24, C.pale, tx, .02, tz);
  for (const a of [Math.PI / 2, .55, -2.5, -1.9]) S0.box(.22, .1, .3, C.gold, tx + Math.sin(a) * 1.45, .08, tz + Math.cos(a) * 1.45, {ry: a});

  /* ---- the gate ---- */
  {
    const [gx, , gz] = P.gate, ang = 2.7;   /* turned a little, so that it reads as an arch */
    place(S0, G0, (m, g) => {
      for (const s of [-1.75, 1.75]) {
        wall(m, .9, 3, .9, s, 0, 0, C.stone, C.stone2);
        m.box(1.1, .22, 1.1, C.cream, s, 3.1, 0);
        m.cone(.8, .8, 4, C.brick, s, 3.6, 0, {ry: Math.PI / 4});
        m.cone(.42, .42, 4, C.snow, s, 3.86, 0, {ry: Math.PI / 4});
        for (const f of [-1, 1]) g.box(.26, .34, .1, WARM, s, 2.3, f * .48);
      }
      m.box(2.8, .5, .6, C.wood2, 0, 2.75, 0);
      roof(m, 0, 2.98, 0, 2.8, 1.1, .45, C.copper, true);
      for (const f of [-1, 1]) {
        m.box(.5, .44, .12, C.gold, 0, 2.66, f * .33);
        m.torus(.15, .05, C.gold, 0, 2.92, f * .33);
        m.box(.08, .16, .05, C.dark, 0, 2.64, f * .4, {b: .01});
      }
    }, gx, gz, 1, ang);
    const c = Math.cos(ang), s = Math.sin(ang);
    eaves.push([[gx - c * 1.75 + s * .5, 3.05, gz + s * 1.75 + c * .5], [gx + c * 1.75 + s * .5, 3.05, gz - s * 1.75 + c * .5]]);
  }

  /* ---- shared memory: a timber deck with 6 x 4 cells ---- */
  S0.box(6.3, .3, 4.3, C.wood2, 2.5, .15, 3);
  for (let k = 0; k < 24; k++) { const [x, , z] = cell(k); S0.box(.9, .14, .9, jit(C.pale, .1), x, .35, z, {b: .05}); }
  for (const x of [-.62, 5.62]) for (const z of [.9, 5.1]) {
    S0.box(.26, 1.2, .26, C.wood3, x, .6, z);
    G0.box(.24, .26, .24, WARM, x, 1.34, z);
    S0.box(.34, .1, .34, C.copper2, x, 1.52, z);
  }
  for (const x of [-.62, 5.62]) S0.box(.1, .1, 4.2, C.wood3, x, .8, 3);
  S0.box(6.2, .1, .1, C.wood3, 2.5, .8, .9);

  /* ---- the two queues ---- */
  for (const [a, b, col] of [[IN, OUT, C.pale], [BOUT, BIN, C.copper]]) {
    const x0 = a[0] - .3, x1 = b[0] + .3, z = a[2];
    S0.box(x1 - x0, .12, .66, col, (x0 + x1) / 2, 1.64, z, {b: .04});
    for (const s of [-.36, .36]) S0.box(x1 - x0, .2, .1, C.wood2, (x0 + x1) / 2, 1.76, z + s, {b: .03});
    for (const x of [x0 + .3, 1, 4.2, x1 - .3]) S0.box(.16, 1.6, .16, C.wood3, x, .8, z);
  }
  /* the bell at the far end */
  S0.box(.18, 3.3, .18, C.wood3, OUT[0] + .7, 1.65, OUT[2]);
  S0.box(.8, .14, .14, C.wood3, OUT[0] + .4, 3.25, OUT[2]);

  /* ---- the watch tower of the main process ---- */
  {
    const [x, z] = [0, -10.8];
    S0.box(3.1, .5, 3.1, C.stone2, x, .2, z);
    wall(S0, 2.3, 6, .34, x, .4, z + 1, C.stone, C.stone2); wall(S0, 2.3, 6, .34, x, .4, z - 1, C.stone, C.stone2);
    wall(S0, .34, 6, 1.7, x - 1, .4, z, C.stone, C.stone2); wall(S0, .34, 6, 1.7, x + 1, .4, z, C.stone, C.stone2);
    for (const y of [2.2, 4.4]) { pane(S0, G0, x, y, z + 1.18, 0, .42, .65); pane(S0, G0, x + 1.18, y, z, Math.PI / 2, .42, .65); }
    S0.box(3.2, .3, 3.2, C.wood2, x, 6.5, z);
    for (const dx of [-1.45, 0, 1.45]) for (const dz of [-1.45, 0, 1.45]) if (dx || dz) S0.box(.14, .6, .14, C.wood3, x + dx, 6.9, z + dz);
    for (const s of [-1.45, 1.45]) { S0.box(3, .1, .1, C.wood3, x, 7.2, z + s); S0.box(.1, .1, 3, C.wood3, x + s, 7.2, z); }
    G0.box(1.15, 1.1, 1.15, 0xffe08a, x, 7.3, z);
    for (const dx of [-.62, .62]) for (const dz of [-.62, .62]) S0.box(.18, 1.3, .18, C.iron, x + dx, 7.3, z + dz);
    S0.cone(1.65, 1.5, 4, C.brick, x, 8.7, z, {ry: Math.PI / 4});
    S0.cone(.82, .76, 4, C.snow, x, 9.12, z, {ry: Math.PI / 4});
    S0.box(.08, .8, .08, C.iron, x, 9.75, z, {b: .01});
  }

  /* ---- the office of the controller ---- */
  place(S0, G0, (m, g) => {
    m.box(3.1, .3, 2.6, C.stone, 0, .1, 0);
    wall(m, 2.8, 1.9, 2.2, 0, .2, 0, C.cream, 0xecdcbd);
    m.box(.6, 1.2, .1, C.teal, -.7, .85, 1.12);
    pane(m, g, .55, 1.25, 1.12, 0, .8, .65, C.wood2);
    pane(m, g, 1.42, 1.25, 0, Math.PI / 2, .8, .65, C.wood2);
    roof(m, 0, 2.1, 0, 3.2, 2.8, 1.1, C.teal, true, C.cream);
    m.box(.45, .9, .45, C.brick, -.8, 3.0, -.4);
    m.box(.07, .9, .07, C.wood3, 1.8, .6, 1.3); m.box(.6, .42, .08, C.pale, 1.8, 1.15, 1.3); m.box(.4, .05, .03, C.dark, 1.8, 1.22, 1.35, {b: .01}); m.box(.4, .05, .03, C.dark, 1.8, 1.08, 1.35, {b: .01});
  }, -6.6, -9.8);
  eaves.push([[-8.2, 2.1, -8.3], [-5, 2.1, -8.3]]);

  /* ---- the library of files: open shelves under a roof ---- */
  {
    const [x, z] = [-2.4, 12.6];
    S0.box(4.1, .24, 2.2, C.wood2, x, .08, z);
    const books = [C.red, C.teal, C.gold, C.pine2, C.brick2, C.cream, 0x3f6fa8];
    for (const sx of [-1.75, 0, 1.75]) S0.box(.16, 1.8, 1, C.wood3, x + sx, 1.05, z);
    S0.box(3.4, 1.8, .1, C.wood2, x, 1.05, z);
    for (const y of [.3, 1.05, 1.85]) S0.box(3.6, .1, 1.05, C.wood3, x, y, z);
    for (const face of [-1, 1]) for (const y of [.35, 1.1]) for (let bx = -1.6; bx < 1.55;) {
      const w = .12 + rnd() * .11, h = .45 + rnd() * .2;
      if (Math.abs(bx) > .14 && rnd() < .9) S0.box(w, h, .3, jit(books[(rnd() * books.length) | 0], .08), x + bx + w / 2, y + h / 2, z + face * .3, {b: .02});
      bx += w + .02;
    }
    for (const sx of [-2, 2]) for (const sz of [-.95, .95]) S0.box(.2, 2.1, .2, C.wood3, x + sx, 1.2, z + sz);
    roof(S0, x, 2.25, z, 4.4, 2.3, .8, C.brick, true, C.wood);
    eaves.push([[x - 2.2, 2.28, z + 1.3], [x + 2.2, 2.28, z + 1.3]]);
  }

  /* ---- the log hut and the woodpile ---- */
  {
    const [x, z] = [-10.3, 10.2];
    for (let r = 0; r < 5; r++) for (const s of [-.85, .85]) {
      S0.cyl(.19, .19, 2.3, 7, jit(C.wood, .1), x, .2 + r * .36, z + s, {rz: Math.PI / 2});
      S0.cyl(.19, .19, 2.0, 7, jit(C.wood2, .1), x + s, .36 + r * .36, z, {rx: Math.PI / 2});
    }
    pane(S0, G0, x, 1.15, z + 1.05, 0, .5, .5, C.wood3);
    roof(S0, x, 1.95, z, 2.7, 2.4, 1.0, C.pine, true, C.wood2);
    eaves.push([[x - 1.35, 1.98, z + 1.35], [x + 1.35, 1.98, z + 1.35]]);
    const wx = -8, wz = 9.6;
    for (const [row, n] of [[0, 4], [1, 3], [2, 2]]) for (let k = 0; k < n; k++) {
      const px = wx + (k - (n - 1) / 2) * .4, py = .2 + row * .33;
      S0.cyl(.19, .19, .9, 8, jit(C.wood2, .1), px, py, wz, {rx: Math.PI / 2});
      for (const f of [-.46, .46]) S0.cyl(.13, .13, .02, 8, C.pale, px, py, wz + f, {rx: Math.PI / 2});
    }
  }

  /* ---- islet of the clients ---- */
  function cottage(m, g, col, roofCol) {
    wall(m, 1.6, 1.3, 1.4, 0, 0, 0, col, col);
    m.box(.4, .8, .08, C.wood3, -.35, .42, .72);
    pane(m, g, .35, .75, .72, 0, .36, .4);
    pane(m, g, .82, .75, 0, Math.PI / 2, .36, .4);
    roof(m, 0, 1.3, 0, 1.95, 1.8, .85, roofCol, true, col);
    m.box(.3, .6, .3, C.stone2, .45, 2.0, -.3);
  }
  place(S0, G0, (m, g) => cottage(m, g, C.cream, C.brick), -23.6, 7.9, 1.1);
  place(S0, G0, (m, g) => cottage(m, g, 0xf0c9a0, C.pine), -24, 11, .9, .3);
  /* a big screen: the browser */
  S0.box(.16, .9, .16, C.iron, -21.4, .45, 11.9);
  S0.box(1.9, 1.3, .16, C.iron, -21.4, 1.5, 11.9);
  G0.box(1.65, .82, .04, 0xbfe8f5, -21.4, 1.38, 11.99);
  G0.box(1.65, .2, .04, 0xfff2c8, -21.4, 1.94, 11.99);
  for (let k = 0; k < 3; k++) S0.box(.1, .1, .04, [C.red, C.gold, C.green][k], -22.1 + k * .17, 1.94, 12.02, {b: .02});
  S0.box(1.2, .1, .04, C.teal, -21.45, 1.55, 12.02, {b: .01}); S0.box(.85, .1, .04, C.stone2, -21.62, 1.32, 12.02, {b: .01});
  /* islet of the other server: a small station */
  S0.cyl(1.55, 1.65, 1.9, 12, C.cream, -22.6, .95, -14);
  for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2 + .5; pane(S0, G0, -22.6 + Math.sin(a) * 1.62, 1.05, -14 + Math.cos(a) * 1.62, a, .4, .55, C.wood2); }
  S0.cone(2.1, 1.4, 12, C.teal, -22.6, 2.6, -14);
  S0.cone(1.06, .7, 12, C.snow, -22.6, 2.96, -14);
  S0.box(.1, 1, .1, C.wood3, -22.6, 3.6, -14); S0.box(.7, .4, .06, C.red, -22.25, 3.85, -14);

  /* ---------------- trees, lamps, rocks ---------------- */
  const keepOut = [[HX, HZ, 4.3], [tx, tz, 2.4], [-12.6, 4.6, 2.8], [12.2, 4.2, 3.2], [12.1, -3.6, 3.2], [9.3, 4.2, 2], [9.1, -3.4, 2], [7.6, 10.2, 3.6], [6.2, -10, 3.8], [4, -10.5, 2.5], [0, -10.8, 2.8], [-6.6, -9.8, 2.8], [-2.4, 12.6, 3.2], [-9.6, 10, 2.8], [1.6, 9, 2.4], [-2.8, 8.4, 1.6], [-8.6, 8.2, 1.6]];
  const nearRoad = (x, z, m) => roads.some(l => l.some((b, i) => {
    if (!i) return false;
    const a = l[i - 1], dx = b[0] - a[0], dz = b[2] - a[2], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / (dx * dx + dz * dz)));
    return Math.hypot(x - a[0] - dx * t, z - a[2] - dz * t) < m;
  }));
  const free = (x, z, m) => onLand(x, z, m * .6 + .3) && !nearRoad(x, z, m + .5) && !(x > -1.6 - m && x < 6.6 + m && z > -2.5 - m && z < 5.6 + m) && keepOut.every(k => Math.hypot(x - k[0], z - k[1]) > k[2] + m * .5);
  function pine(M, x, z, s) {
    M.cyl(.13 * s, .17 * s, .5 * s, 6, C.wood3, x, .22 * s, z);
    const col = jit(rnd() < .5 ? C.pine : C.pine2, .06), turn = rnd() * 6;
    for (let k = 0; k < 3; k++) {
      const r = (.85 - k * .2) * s, y = (.75 + k * .52) * s;
      M.cone(r, .85 * s, 8, col, x, y, z, {ry: turn + k});
      M.cone(r * .56, .46 * s, 8, C.snow, x, y + .23 * s, z, {ry: turn + k});
    }
  }
  const planted = [];
  for (const [x, z, s] of [[-13.6, -3.2, 1.3], [-12.2, -8.6, 1.5], [-9.8, -11.6, 1.2], [-3.4, -13.6, 1.4], [3.2, -13.8, 1.2], [10, -10.6, 1.5], [12.6, -8, 1.1], [-13.8, 0, 1], [14.4, .4, 1.1], [13.2, 7.4, 1.1], [-3.6, -7, 1], [2.2, -6.2, 1.15], [-11.4, -1.6, .9]])
    if (free(x, z, .4)) { pine(S0, x, z, s); planted.push([x, z]); }
  for (let tries = 0; tries < 1400 && planted.length < 62; tries++) {
    const a = rnd() * Math.PI * 2, r = 6 + rnd() * 9.3, x = Math.cos(a) * r, z = Math.sin(a) * r;
    const s = (z > 5 ? .45 : .65) + rnd() * (z > 5 ? .3 : .55);
    if (!free(x, z, s * .75) || planted.some(p => Math.hypot(p[0] - x, p[1] - z) < 1.3)) continue;
    pine(S0, x, z, s); planted.push([x, z]);
  }
  for (const [x, z, s] of [[-24.6, 9.4, .9], [-20.2, 7.2, .6], [-19.6, -14.6, .8], [-23.6, -11, .7]]) pine(S0, x, z, s);
  for (let k = 0, tries = 0; k < 34 && tries < 600; tries++) {
    const a = rnd() * Math.PI * 2, r = 3 + rnd() * 12.4, x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (!free(x, z, .3)) continue;
    k++;
    if (rnd() < .55) { S0.ball(.2 + rnd() * .2, jit(C.stone, .1), x, .08, z, {ry: rnd() * 6, sy: .7}); S0.ball(.17, C.snow, x, .2, z, {sy: .5}); }
    else { S0.ball(.34, C.snow, x, .02, z, {sy: .55}, 1); S0.ball(.22, C.snow2, x + .3, 0, z + .1, {sy: .55}, 1); }
  }
  /* a snowman near the yard: a winter town has one */
  S0.ball(.42, C.white, 1, .34, -5.2, {}, 1); S0.ball(.3, C.white, 1, .93, -5.2, {}, 1); S0.ball(.22, C.white, 1, 1.35, -5.2, {}, 1);
  S0.cone(.06, .3, 6, C.copper, 1, 1.36, -4.93, {rx: Math.PI / 2}); S0.cyl(.17, .2, .24, 8, C.brick, 1, 1.6, -5.2);
  for (const s of [-.08, .08]) S0.box(.05, .05, .05, C.dark, 1 + s, 1.43, -4.99, {b: .01});
  const lamps = [[-11.3, 2.8], [-8.8, 5.3], [-2, 5.5], [-4.8, 7.9], [7.2, 2.3], [-11, -3.4], [6.8, -6.3]];
  for (const [x, z] of lamps) {
    S0.box(.14, 1.9, .14, C.iron, x, .9, z, {b: .03});
    G0.box(.3, .34, .3, WARM, x, 2.0, z);
    S0.cone(.32, .26, 4, C.iron, x, 2.3, z, {ry: Math.PI / 4});
    S0.box(.2, .08, .2, C.snow, x, 2.45, z, {b: .03});
  }

  const town = solid(S0.build(matStatic));
  const glass = G0.build(matGlass), protoGlass = GP.build(matProtoGlass);
  scene.add(town, glass, protoGlass);

  /* clouds under the island */
  const cl = new Mesher();
  for (const [x, y, z, s] of [[-23, -9, -1, 1.2], [23, -7, 9, 1], [9, -11, -19, 1.4], [-17, -13, 22, 1.3], [24, -10, -9, .9], [-31, -7, -4, .8]]) {
    for (let k = 0; k < 7; k++) cl.ball((1 + rnd() * .9) * s, C.white, x + (k - 3) * 1.25 * s + rnd(), y + rnd() * .5, z + (rnd() - .5) * 2 * s, {sy: .5}, 1);
  }
  const matCloud = new T3.MeshLambertMaterial({vertexColors: true, transparent: true, opacity: .75, depthWrite: false});
  scene.add(cl.build(matCloud));

  /* ---------------- moving parts ---------------- */
  const tex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.45, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    return new T3.CanvasTexture(c);
  })();
  const halo = (color, size, opacity = .8) => {
    const s = new T3.Sprite(new T3.SpriteMaterial({map: tex, color, transparent: true, opacity, depthWrite: false}));
    s.scale.set(size, size, 1);
    return s;
  };
  const blobMat = new T3.MeshBasicMaterial({map: tex, color: 0x102030, transparent: true, opacity: .45, depthWrite: false});
  const blobGeo = new T3.PlaneGeometry(1, 1);

  /* the pointer of the turntable */
  const pointer = (() => {
    const m = new Mesher();
    m.box(.26, .12, 1.2, C.red, 0, 0, .35);
    m.cone(.34, .5, 3, C.red, 0, 0, 1.12, {rx: Math.PI / 2, sz: .35});
    m.cyl(.22, .22, .18, 10, C.gold, 0, .02, 0);
    const o = solid(m.build(matStatic)); o.position.set(tx, .2, tz); scene.add(o); return o;
  })();
  const bell = (() => {
    const g = new T3.Group(), m = new Mesher();
    m.box(.06, .2, .06, C.iron, 0, -.1, 0, {b: .01});
    m.cyl(.16, .36, .46, 10, C.gold, 0, -.42, 0);
    m.ball(.17, C.gold, 0, -.2, 0);
    m.ball(.1, C.copper2, 0, -.7, 0);
    g.add(m.build(matStatic)); g.position.set(OUT[0], 3.18, OUT[2]); scene.add(g); return g;
  })();

  /* the forge that the prototype copies */
  const copy = new T3.Group(), stakes = new T3.Group();
  {
    const m = new Mesher(), g = new Mesher();
    forge(m, g);
    copy.add(solid(m.build(matStatic)), g.build(matGlass)); scene.add(copy);
    const s = new Mesher();
    for (const x of [-1.7, 1.7]) for (const z of [-1.6, 1.6]) { s.box(.18, .9, .18, C.wood3, x, .4, z); s.box(.22, .14, .22, C.red, x, .9, z); }
    for (const x of [-1.7, 1.7]) s.box(.05, .05, 3.2, C.gold, x, .62, 0, {b: .01});
    for (const z of [-1.6, 1.6]) s.box(3.4, .05, .05, C.gold, 0, .62, z, {b: .01});
    s.box(.9, .5, .1, C.pale, -1.9, .95, 0, {ry: -Math.PI / 2}); s.box(.1, .9, .1, C.wood3, -1.85, .4, 0);
    stakes.add(solid(s.build(matStatic))); stakes.position.set(8.2, 0, P.anvil3[2]); scene.add(stakes);
  }
  const logGlow = new T3.Group();
  {
    const m = new Mesher();
    m.cyl(.2, .2, .95, 8, 0xffd36a, 0, 0, 0, {rx: Math.PI / 2});
    logGlow.add(m.build(matGlass), halo(0xffc04a, 2, .7)); logGlow.position.set(-8, 1.2, 9.6); scene.add(logGlow);
  }

  /* ---- characters ---- */
  const actors = {}, hats = [], ribbons = [];
  function actor(id, build, opts = {}) {
    const g = new T3.Group(), body = new T3.Group(), m = new Mesher(), l = new Mesher();
    const mat = new T3.MeshLambertMaterial({vertexColors: true, emissive: 0xffc860, emissiveIntensity: 0});
    const extra = build(m, l, body, mat) || {};
    if (m.pos.length) body.add(m.build(mat));
    if (l.pos.length) body.add(l.build(matGlass));
    body.scale.setScalar(opts.scale || 1);
    g.add(body);
    let blob = null;
    if (opts.blob) { blob = new T3.Mesh(blobGeo, blobMat); blob.rotation.x = -Math.PI / 2; blob.scale.setScalar(opts.blob); scene.add(blob); }
    let ring = null;
    if (opts.halo) { ring = halo(opts.halo, opts.haloSize || 1.2); ring.position.y = opts.haloY || 0; g.add(ring); }
    else { ring = halo(0xffd978, 2.6, 0); ring.position.y = opts.haloY || .8; g.add(ring); }
    scene.add(g);
    return (actors[id] = Object.assign({g, body, mat, blob, ring, glowing: !opts.halo}, extra));
  }
  const eyes = (m, y, z, dx = .13, s = .09) => { for (const k of [-dx, dx]) { m.box(s, s * 1.35, .05, C.dark, k, y, z, {b: .02}); m.box(s * .35, s * .35, .06, C.white, k + s * .18, y + s * .3, z, {b: .005}); } };

  /* the courier: a walking lantern */
  actor('cour', (m, l) => {
    for (const s of [-.2, .2]) { m.box(.18, .34, .2, C.dark, s, .19, 0); m.box(.24, .14, .34, C.wood3, s, .07, .06); }
    m.box(.78, .14, .72, C.copper, 0, .43, 0);
    l.box(.64, .72, .58, 0xffd874, 0, .86, 0, {b: .09});
    for (const x of [-.33, .33]) for (const z of [-.3, .3]) m.box(.09, .76, .09, C.copper2, x, .86, z, {b: .02});
    m.box(.8, .12, .74, C.copper, 0, 1.28, 0);
    m.cone(.55, .3, 4, C.copper, 0, 1.48, 0, {ry: Math.PI / 4});
    m.torus(.14, .045, C.copper2, 0, 1.72, 0);
    eyes(m, .96, .31, .14, .1);
    m.box(.2, .055, .05, C.dark, 0, .76, .31, {b: .015});
    for (const s of [-.25, .25]) m.box(.1, .07, .04, 0xf08a6a, s, .8, .3, {b: .02});
    m.box(.86, .17, .8, C.red, 0, .53, 0, {b: .06});
    m.box(.2, .42, .09, C.red, .22, .36, -.44, {rx: .5});
    for (const s of [-.46, .46]) m.box(.13, .34, .16, C.copper2, s, .78, .06, {rz: s * .5});
    m.box(.42, .29, .07, C.white, -.5, .67, .28, {rz: .15, b: .02});
    m.box(.1, .1, .04, C.red, -.5, .66, .33, {b: .02});
  }, {blob: 1.3, scale: 1.12});

  function person(m, coat, cap, apron) {
    for (const s of [-.17, .17]) { m.box(.22, .34, .24, C.dark, s, .2, 0); m.box(.26, .14, .36, C.wood3, s, .07, .06); }
    m.box(.72, .66, .5, coat, 0, .68, 0, {b: .12});
    if (apron) { m.box(.54, .58, .08, C.leather, 0, .6, .27, {b: .03}); for (const s of [-.2, .2]) m.box(.08, .3, .05, C.leather, s, .98, .26, {b: .01}); }
    else { for (const y of [.55, .75, .92]) m.box(.09, .09, .05, C.gold, 0, y, .26, {b: .02}); m.box(.76, .11, .54, C.wood3, 0, .45, 0); }
    m.box(.62, .54, .54, C.skin, 0, 1.3, 0, {b: .14});
    eyes(m, 1.33, .275);
    m.box(.1, .11, .08, 0xe5a37c, 0, 1.22, .29, {b: .03});
    for (const s of [-.21, .21]) m.box(.09, .06, .04, 0xe88a72, s, 1.19, .27, {b: .015});
    m.box(.68, .2, .6, cap, 0, 1.62, -.01, {b: .08});
  }
  actor('disp', m => {
    person(m, 0x2f5d7c, C.teal, false);
    m.box(.5, .2, .46, C.teal, 0, 1.75, -.02, {b: .08});
    m.box(.5, .07, .26, C.dark, 0, 1.55, .35);
    m.box(.12, .12, .05, C.gold, 0, 1.64, .3, {b: .03});
    m.box(.3, .06, .05, C.wood3, 0, 1.12, .29, {b: .02});
    for (const s of [-.46, .46]) m.box(.17, .52, .22, 0x2f5d7c, s, .72, 0, {rz: s * .22});
  }, {blob: 1.2, scale: 1.08});
  [['s1', C.red, C.brick2], ['s2', C.green, C.pine], ['s3', 0x3f6fa8, C.gold]].forEach(([id, coat, cap]) => {
    actor(id, (m, l, body, mat) => {
      person(m, coat, cap, true);
      m.box(.46, .24, .14, C.wood2, 0, 1.06, .24, {b: .06});
      m.box(.17, .52, .22, coat, -.47, .72, 0, {rz: -.2});
      const arm = new T3.Group(), a = new Mesher();
      a.box(.18, .22, .5, coat, 0, 0, .2);
      a.box(.18, .18, .16, C.skin, 0, 0, .5);
      a.box(.09, .52, .09, C.wood, 0, .14, .54, {b: .02});
      a.box(.22, .22, .44, C.iron, 0, .44, .56);
      arm.add(a.build(mat)); arm.position.set(.47, .9, .02); body.add(arm);
      return {arm};
    }, {blob: 1.2, scale: 1.08});
  });

  const crate = (col, dark) => (m, l, body) => {
    m.box(.6, .46, .6, col, 0, .23, 0);
    m.box(.66, .12, .66, dark, 0, .5, 0, {b: .04});
    for (const x of [-.29, .29]) for (const z of [-.29, .29]) m.box(.09, .46, .09, dark, x, .23, z, {b: .02});
    m.box(.26, .17, .04, C.cream, 0, .25, .31, {b: .01});
    const r = new Mesher();
    r.box(.1, .5, .68, C.gold, 0, .28, 0, {b: .02}); r.box(.68, .5, .1, C.gold, 0, .28, 0, {b: .02});
    r.torus(.12, .045, C.gold, -.11, .63, 0, {ry: .3}); r.torus(.12, .045, C.gold, .11, .63, 0, {ry: -.3});
    const rib = r.build(matStatic); body.add(rib); ribbons.push(rib);
  };
  for (const id of ['q0', 'q1']) actor(id, crate(C.red, C.brick2), {blob: .9});
  for (const id of ['r0', 'r1', 'r2']) actor(id, crate(C.green, C.pine), {blob: .9});

  const note = (paper, seal) => (m, l) => {
    l.box(.58, .38, .1, paper, 0, 0, 0, {b: .03});
    l.box(.4, .05, .03, seal, -.1, .07, .06, {rz: -.5, b: .01}); l.box(.4, .05, .03, seal, .1, .07, .06, {rz: .5, b: .01});
    l.box(.13, .13, .05, seal, 0, -.02, .07, {b: .03});
  };
  actor('tk', note(0xfff4cf, 0xd2683a), {halo: 0xffd25a, haloSize: 1.5});
  actor('ack', note(0xd9fbf2, 0x1f8a86), {halo: 0x5ff0d0, haloSize: 1.5});
  /* messages of the open WebSocket: gold from the client, teal from the server */
  for (const id of ['m0', 'm3', 'm5']) actor(id, note(0xfff0c2, 0xc9531f), {halo: 0xffa51f, haloSize: 2});
  for (const id of ['m1', 'm2', 'm4']) actor(id, note(0xd2fff4, 0x0d7a78), {halo: 0x17e0c0, haloSize: 2});

  /* ---- the ribbon of the open WebSocket ---- */
  const wsMat = new T3.MeshBasicMaterial({color: 0x19d9c8, transparent: true, opacity: 0, depthWrite: false});
  const wsMat2 = new T3.MeshBasicMaterial({color: 0x7ffff0, transparent: true, opacity: 0, depthWrite: false});
  const wsRoad = new T3.Group(), wsDots = [];
  {
    const pts = [P.home, P.bridge1, P.gate, P.table, P.disp, P.yardW, P.yardE, P.anvil1];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], dx = b[0] - a[0], dz = b[2] - a[2], len = Math.hypot(dx, dz), ang = Math.atan2(dx, dz);
      /* over the deck of the shared memory the ribbon lies on top of the cells */
      const y = i === 6 ? .5 : .1;
      for (const [w, mat, up] of [[.85, wsMat, 0], [.22, wsMat2, .02]]) {
        const s = new T3.Mesh(new T3.BoxGeometry(w, .04, len + w * .5), mat);
        s.position.set((a[0] + b[0]) / 2, y + up, (a[2] + b[2]) / 2); s.rotation.y = ang; wsRoad.add(s);
      }
      for (let d = .5; d < len; d += 1.5) { const h = halo(0x6fffe6, 1, 0); h.position.set(a[0] + dx * d / len, y + .35, a[2] + dz * d / len); wsRoad.add(h); wsDots.push(h); }
    }
    scene.add(wsRoad);
  }

  /* ---- smoke and sparks ---- */
  const smokeMat = new T3.MeshLambertMaterial({color: 0xf4f8fb, transparent: true, opacity: .6, depthWrite: false});
  const puffGeo = new T3.IcosahedronGeometry(.34, 1);
  const chimneys = [[12.8, 4.35, 3.48], [12.6, 4.35, -4.32], [7.5, 5.75, -11.16], [8.9, 4.35, 9.28]].map(([x, y, z], c) => {
    const puffs = Array.from({length: 5}, () => { const p = new T3.Mesh(puffGeo, smokeMat); scene.add(p); return p; });
    return {x, y, z, c, puffs};
  });
  const sparkMat = new T3.MeshBasicMaterial({color: 0xffc23d});
  const sparkGeo = new T3.BoxGeometry(.08, .08, .08);
  const sparks = [P.anvil1, P.anvil2, P.anvil3].map(a => {
    const g = new T3.Group();
    for (let k = 0; k < 9; k++) g.add(new T3.Mesh(sparkGeo, sparkMat));
    const flash = halo(0xffa63a, 1.6, .9); g.add(flash);
    g.position.set(a[0] + 1, .95, a[2]); g.visible = false; scene.add(g); return g;
  });

  /* ---------------- the holiday layer: everything festive is here ---------------- */
  const holiday = new T3.Group();
  let snow = null;
  const bulbsA = new Mesher(), bulbsB = new Mesher(), bulbMatA = new T3.MeshBasicMaterial({vertexColors: true}), bulbMatB = bulbMatA.clone();
  function buildHoliday() {
    const H = new Mesher(), L = new Mesher();
    const lightCols = [0xff5a48, 0xffc93a, 0x49d67a, 0x52c6ff, 0xfff0b0];
    let n = 0;
    for (const [a, b] of eaves) {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), count = Math.max(2, Math.round(len / .42));
      for (let k = 0; k <= count; k++) {
        const t = k / count, sag = Math.sin((t * Math.max(1, Math.round(len / 1.6)) % 1) * Math.PI) * .2;
        const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t - sag, z = a[2] + (b[2] - a[2]) * t;
        H.box(.1, .09, .1, C.pine, x, y + .06, z, {b: .02});
        (n % 2 ? bulbsA : bulbsB).ball(.085, lightCols[n % lightCols.length], x, y - .04, z);
        n++;
      }
    }
    /* wreaths */
    const wreath = (x, y, z, ry, r = .3) => {
      H.torus(r, r * .3, C.pine, x, y, z, {ry});
      for (let k = 0; k < 5; k++) { const a = k * 1.3, fx = Math.sin(ry), fz = Math.cos(ry); L.ball(.05, 0xff4a3c, x + Math.cos(a) * r * fz + fx * .09, y + Math.sin(a) * r, z - Math.cos(a) * r * fx + fz * .09); }
      H.box(.22, .12, .1, C.red, x + Math.sin(ry) * .1, y - r, z + Math.cos(ry) * .1, {ry});
    };
    wreath(HX, 2.3, porchZ + .42, 0, .32);
    wreath(12.1, 2.57, 5.86, 0, .24); wreath(11.9, 2.57, -1.94, 0, .24);
    wreath(0, 3.35, -9.55, 0, .34); wreath(-7.3, 1.5, -8.6, 0, .24);
    /* the big spruce */
    const [sx, sz] = [1.6, 9];
    H.cyl(.24, .3, .6, 8, C.wood3, sx, .25, sz);
    const tiers = [[1.45, 1.15, .9], [1.17, 1.1, 1.6], [.88, 1.05, 2.3], [.57, .95, 2.98]];
    tiers.forEach(([r, h, y], t) => {
      H.cone(r, h, 11, t % 2 ? C.pine2 : C.pine, sx, y, sz, {ry: t * .7});
      for (let k = 0; k < 12 - t * 2; k++) {
        const a = k / (12 - t * 2) * Math.PI * 2 + t, rr = r * .86, yy = y - h * .36 + (k % 2) * .12;
        L.ball(.11, lightCols[(k + t) % 4], sx + Math.sin(a) * rr, yy, sz + Math.cos(a) * rr);
        H.ball(.09, C.snow, sx + Math.sin(a + .26) * rr * .72, y + .05, sz + Math.cos(a + .26) * rr * .72, {sy: .6});
      }
    });
    const star = (x, y, z, r) => {
      const sh = new T3.Shape();
      for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2 + Math.PI / 2, rr = k % 2 ? r * .45 : r; sh[k ? 'lineTo' : 'moveTo'](Math.cos(a) * rr, Math.sin(a) * rr); }
      const g = new T3.ExtrudeGeometry(sh, {depth: r * .3, bevelEnabled: false}); g.translate(0, 0, -r * .15);
      L.geo(g, 0xffd84a, x, y, z, {ry: .5});
      const h = halo(0xffd25a, r * 5, .65); h.position.set(x, y, z); holiday.add(h);
    };
    star(sx, 3.72, sz, .32);
    star(0, 10.45, -10.8, .55);
    for (const [x, z, col] of [[.5, 10.1, C.red], [2.8, 9.9, 0x3f6fa8], [2.5, 7.8, C.gold], [.4, 8.2, C.teal]]) {
      H.box(.46, .36, .46, col, x, .18, z, {ry: x}); H.box(.1, .39, .48, C.cream, x, .19, z, {ry: x, b: .02}); H.box(.48, .39, .1, C.cream, x, .19, z, {ry: x, b: .02});
    }
    /* a red hat for the courier */
    const h = new Mesher();
    h.box(.66, .16, .66, C.white, 0, 1.45, 0, {b: .07});
    h.cone(.36, .55, 10, C.red, 0, 1.78, 0);
    h.cone(.2, .34, 8, C.red, .1, 2.05, 0, {rz: -.9});
    h.ball(.11, C.white, .28, 2.14, 0, {}, 1);
    const hat = h.build(matStatic); actors.cour.body.add(hat); hats.push(hat);
    holiday.add(solid(H.build(matStatic)), L.build(matGlass), bulbsA.build(bulbMatA), bulbsB.build(bulbMatB));
    /* falling snow */
    const pos = new Float32Array(650 * 3);
    for (let i = 0; i < 650; i++) { pos[i * 3] = -30 + rnd() * 52; pos[i * 3 + 1] = rnd() * 16; pos[i * 3 + 2] = -21 + rnd() * 42; }
    const g = new T3.BufferGeometry(); g.setAttribute('position', new T3.BufferAttribute(pos, 3));
    snow = new T3.Points(g, new T3.PointsMaterial({map: tex, color: 0xffffff, size: .24, transparent: true, depthWrite: false, opacity: .95}));
    snow.userData.base = pos.slice();
    holiday.add(snow);
    scene.add(holiday);
  }
  buildHoliday();

  /* ---------------- light ---------------- */
  const hemi = new T3.HemisphereLight(0xffffff, 0x886655, 1.5);
  const sun = new T3.DirectionalLight(0xffffff, 2);
  sun.position.set(-18, 30, 18); sun.target.position.set(-4, 0, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, {left: -28, right: 28, top: 25, bottom: -25, near: 5, far: 80});
  sun.shadow.bias = -.0004; sun.shadow.normalBias = .03;
  scene.add(hemi, sun, sun.target);
  const lamp = (x, y, z, col) => { const l = new T3.PointLight(col, 0, 11, 1.6); l.position.set(x, y, z); scene.add(l); return l; };
  const points = [lamp(tx, 2.4, tz, 0xffc070), lamp(9.6, 2.2, 4.2, 0xff9840), lamp(9.4, 2.2, -3.4, 0xff9840), lamp(1.6, 3, 10.4, 0xffb060)];

  let night = false, festive = true;
  function setTheme(dark) {
    night = dark;
    hemi.color.setHex(dark ? 0x8fc9c4 : 0xdcefff); hemi.groundColor.setHex(dark ? 0x22403f : 0xc49a80); hemi.intensity = dark ? 1.15 : 1.55;
    sun.color.setHex(dark ? 0xa8dfe6 : 0xffe1bb); sun.intensity = dark ? 1.0 : 1.95;
    points.forEach(l => { l.intensity = dark ? 14 : 0; });
    matGlass.color.setScalar(dark ? 1 : .86);
    matCloud.opacity = dark ? .16 : .72;
    smokeMat.opacity = dark ? .3 : .6;
    blobMat.opacity = dark ? .55 : .38;
    renderer.shadowMap.needsUpdate = true;
  }
  function setHoliday(on) {
    festive = on;
    holiday.visible = on;
    hats.forEach(h => { h.visible = on; });
    ribbons.forEach(r => { r.visible = on; });
    renderer.shadowMap.needsUpdate = true;
  }

  /* ---------------- one frame ---------------- */
  let copyShadow = -1;
  const HEAD = {cour: 2.25, disp: 2.05};
  function update(S, time, calm) {
    const pos = {};
    for (const id in actors) {
      const e = S[id], a = actors[id];
      if (!e) continue;
      let x = e.p[0], y = e.p[1] + e.hop, z = e.p[2], ry = e.ry, v = e.v;
      if (e.on) {
        const c = S[e.on];
        x = c.p[0]; z = c.p[2]; y = c.p[1] + c.hop + (HEAD[e.on] || 1.9) + e.k * .58; ry = c.ry;
        if (e.on === 'cour' && festive) y += .12;
        v = e.v && c.v;
      }
      a.g.visible = !!v;
      if (a.blob) {
        a.blob.visible = !!v && !e.on;
        /* stand on the deck of the shared memory and on the turntable, not inside them */
        const deck = x > -.7 && x < 5.7 && z > .8 && z < 5.2 ? .43 : Math.hypot(x - tx, z - tz) < 1.35 ? .1 : .06;
        a.blob.position.set(x, deck, z);
        if (!e.on && e.p[1] < deck) y += deck - .06;
      }
      a.g.position.set(x, y, z);
      a.g.rotation.y = a.glowing ? ry : Math.atan2(camera.position.x - x, camera.position.z - z);
      a.mat.emissiveIntensity = e.glow * .45;
      if (a.glowing) a.ring.material.opacity = e.glow * .75;
      pos[id] = [x, y, z];
    }
    for (let i = 1; i <= 3; i++) {
      const hit = S.hit[i], a = actors['s' + i], sp = sparks[i - 1], on = hit && S['s' + i].v;
      const ph = (time * 1.7 + i * .37) % 1;
      /* up slowly, down fast */
      a.arm.rotation.x = on ? (ph < .7 ? -1.5 * Math.sin(ph / .7 * Math.PI / 2) : -1.5 * (1 - (ph - .7) / .3)) + .15 : .35;
      sp.visible = !!on && ph < .3;
      if (sp.visible) sp.children.forEach((s, k) => {
        if (s.isSprite) { s.material.opacity = 1 - ph / .3; return; }
        const an = k * 2.4 + i, r = ph * 3.4 * (.5 + (k % 3) * .25);
        s.position.set(Math.cos(an) * r, ph * 3.5 - ph * ph * 8 + (k % 2) * .2, Math.sin(an) * r);
      });
    }
    pointer.rotation.y = S.turn;
    bell.rotation.z = Math.sin(S.bell * 30) * S.bell * .7;
    const q = S.w3;
    copy.visible = q > 0;
    stakes.visible = q < .97;
    copy.position.set(6.6 + (8.2 - 6.6) * q, Math.sin(q * Math.PI) * 6, -10.2 + (P.anvil3[2] + 10.2) * q);
    copy.scale.setScalar(.9 * (.22 + .78 * q));
    copy.rotation.y = (1 - q) * Math.PI * 2;
    const settled = q >= 1 ? 1 : 0;
    if (settled !== copyShadow) { copyShadow = settled; renderer.shadowMap.needsUpdate = true; }
    matProtoGlass.color.setScalar(S.protoOn ? 1.25 : night ? .28 : .55);
    logGlow.visible = S.logged > 0;
    wsMat.opacity = S.road * .7; wsMat2.opacity = S.road * .95;
    wsRoad.visible = S.road > .001;
    wsDots.forEach((h, k) => { h.material.opacity = S.road * (.25 + .35 * Math.max(0, Math.sin(time * 3 - k * .9))); });

    for (const ch of chimneys) {
      const on = ch.c !== 3 || q >= 1;
      const busy = ch.c < 2 ? S.hit[ch.c + 1] : ch.c === 2 ? S.protoOn : S.hit[3];
      ch.puffs.forEach((p, k) => {
        const f = (time * (busy ? .32 : .18) + k / 5 + ch.c * .13) % 1;
        p.visible = on;
        p.position.set(ch.x + f * 1.3 + Math.sin(f * 5 + k) * .2, ch.y + f * 2.6, ch.z - f * .5);
        p.scale.setScalar((.35 + f * .9) * (f > .75 ? (1 - f) * 4 : 1) * (busy ? .9 : .65));
      });
    }
    if (festive) {
      snow.visible = !calm;
      if (!calm) {
        const a = snow.geometry.attributes.position, b = snow.userData.base;
        for (let i = 0; i < a.count; i++) {
          a.array[i * 3] = b[i * 3] + Math.sin(time * .6 + i) * .4;
          a.array[i * 3 + 1] = ((b[i * 3 + 1] - time * (.7 + (i % 5) * .12)) % 16 + 16) % 16;
        }
        a.needsUpdate = true;
      }
      const blink = calm ? 0 : Math.sin(time * 2.4);
      bulbMatA.color.setScalar(1 + .25 * blink); bulbMatB.color.setScalar(1 - .25 * blink);
    }
    return pos;
  }

  /* ---------------- camera ---------------- */
  let width = 1, height = 1;
  function resize(w, h) {
    width = w; height = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    if (camera.view) camera.clearViewOffset();
    camera.updateProjectionMatrix();
  }
  function aim(c) {
    const cp = Math.cos(c.pitch);
    camera.position.set(c.x + Math.sin(c.yaw) * cp * c.dist, 1 + Math.sin(c.pitch) * c.dist, c.z + Math.cos(c.yaw) * cp * c.dist);
    camera.lookAt(c.x, 1, c.z);
    /* c.off moves the picture to the left, away from a card on the right */
    if (c.off) camera.setViewOffset(width, height, c.off, 0, width, height); else camera.clearViewOffset();
    camera.updateMatrixWorld();
  }
  const tmp = new T3.Vector3();
  function project(at) {
    tmp.set(at[0], at[1], at[2]).project(camera);
    return {x: (tmp.x + 1) / 2 * width, y: (1 - tmp.y) / 2 * height, z: tmp.z, nx: tmp.x, ny: tmp.y};
  }
  const ray = new T3.Raycaster(), sphere = new T3.Sphere();
  /* The place under a point of the canvas, or null. */
  function pick(px, py) {
    ray.setFromCamera({x: px / width * 2 - 1, y: 1 - py / height * 2}, camera);
    let best = null, bd = 1e9;
    for (const id in PLACES) {
      const a = PLACES[id].at;
      const centre = id === 'router' ? [-5.6, 2.6, -2] : id === 'queue' ? [2.6, 2, -1.2] : [a[0], Math.min(2, a[1] / 2), a[2]];
      sphere.set(tmp.set(...centre), id === 'router' || id === 'shm' ? 3 : id === 'queue' ? 1.6 : 2.3);
      const hit = ray.ray.intersectSphere(sphere, new T3.Vector3());
      if (hit && hit.distanceTo(camera.position) < bd) { bd = hit.distanceTo(camera.position); best = id; }
    }
    return best;
  }
  /* Everybody who can be touched and where they stand: before the places, so that a tap on a person never opens the house behind them. */
  const FOLK = {cour: 'cour', disp: 'disp', s1: 'smith', s2: 'smith', s3: 'smith'};
  function head(who) {
    if (who === 'snowman') return [1, 1.75, -5.2];
    const p = actors[who].g.position;
    return [p.x, p.y + 2.1, p.z];
  }
  function touch(px, py) {
    let best = null, bd = 1e9;
    for (const who of [...Object.keys(FOLK), 'snowman']) {
      if (who !== 'snowman' && !actors[who].g.visible) continue;
      const [x, y, z] = head(who), top = project([x, y, z]), foot = project([x, y - 2, z]);
      const reach = Math.max(24, (foot.y - top.y) * .55), d = Math.hypot(px - top.x, py - (top.y + foot.y) / 2);
      if (top.z < 1 && d < reach && d < bd) { bd = d; best = who; }
    }
    return best && {who: best, name: FOLK[best] || best};
  }
  const render = () => renderer.render(scene, camera);
  setTheme(false);
  return {setTheme, setHoliday, update, resize, aim, project, pick, touch, head, render, camera, renderer};
}
