'use strict';
/*
 * Models of the TLS modules for the game town: four locks and the slot at the gate.
 *
 *   const kit = createTlsModels(THREE, TLS_FACTS);
 *   scene.add(kit.module('openssl3'));     a THREE.Group, 2.6 x 2.6 on the ground, up to 4.4 high, origin in the middle of the foot
 *   scene.add(kit.slot());                 the place for a module; set the module at y = kit.SEAT
 *   kit.setNight(true);
 *
 * One unit is one block, y is up, the front looks to +z, as in request-journey/world.js, where the mesher and the colours come from.
 * A group holds one mesh per part, named after it: foot, body, face, shackle, snow, scaffold, and the parts of the features
 * clients, conf, tickets, ktls. "<part>.glow" is the lit part of it. The looks follow facts.js.
 */
function createTlsModels(T3, FACTS) {
  const V = (x, y, z) => new T3.Vector3(x, y, z);
  const C = {
    snow: 0xeef5f8, snow2: 0xdfeaf2, stone: 0x8d929c, stone2: 0x6f7480, ice: 0xcdeefa, wood: 0xb07a4c, wood2: 0x855739, wood3: 0x60402c,
    pale: 0xd9ad77, brick: 0xb8503b, brick2: 0x9b3f31, copper: 0xc87b42, copper2: 0xa45f31, teal: 0x1f8a86, teal2: 0x17706d, iron: 0x3b4149,
    dark: 0x262b33, cream: 0xf6ead2, white: 0xfbfdff, red: 0xc9362f, green: 0x3f9a58, gold: 0xf2b83d, moss: 0x6f8f4e,
    rust: 0xc4622d, rust2: 0xa34d22
  };
  const WARM = 0xffcf70, CANDLE = 0xe79a45, COOL = 0xc4f5ea;
  const SEAT = .36;                      /* the top of the slot and of a pallet */
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const jit = (hex, a = .05) => new T3.Color(hex).offsetHSL(0, 0, (rnd() - .5) * a);

  /* ---------------- merged geometry, from request-journey/world.js ---------------- */
  class Mesher {
    constructor() { this.pos = []; this.nor = []; this.col = []; }
    tri(a, b, c, n, col) { for (const v of [a, b, c]) { this.pos.push(v.x, v.y, v.z); this.nor.push(n.x, n.y, n.z); this.col.push(col.r, col.g, col.b); } }
    /* A box with a constant bevel. y is the centre. */
    box(w, h, d, color, x = 0, y = 0, z = 0, o = {}) {
      const col = color.isColor ? color : new T3.Color(color);
      const hx = w / 2, hy = h / 2, hz = d / 2, b = Math.min(o.b === undefined ? .07 : o.b, hx * .7, hy * .7, hz * .7);
      const m = new T3.Matrix4().makeRotationFromEuler(new T3.Euler(o.rx || 0, o.ry || 0, o.rz || 0, 'YXZ')).setPosition(x, y, z);
      const c = {};
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1])
        c[[sx, sy, sz]] = [V(sx * hx, sy * (hy - b), sz * (hz - b)), V(sx * (hx - b), sy * hy, sz * (hz - b)), V(sx * (hx - b), sy * (hy - b), sz * hz)];
      const emit = pts => {
        const n = V(0, 0, 0).subVectors(pts[1], pts[0]).cross(V(0, 0, 0).subVectors(pts[2], pts[0]));
        if (n.dot(pts.reduce((s, p) => s.add(p), V(0, 0, 0))) < 0) { pts.reverse(); n.negate(); }
        n.normalize().transformDirection(m);
        const q = pts.map(p => p.clone().applyMatrix4(m));
        for (let i = 1; i < q.length - 1; i++) this.tri(q[0], q[i], q[i + 1], n, col);
      };
      for (let a = 0; a < 3; a++) {
        const u = (a + 1) % 3, v = (a + 2) % 3;
        for (const s of [-1, 1]) emit([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => { const q = []; q[a] = s; q[u] = i; q[v] = j; return c[q][a]; }));
        for (const i of [-1, 1]) for (const j of [-1, 1]) {
          const p0 = [], p1 = []; p0[a] = -1; p1[a] = 1; p0[u] = p1[u] = i; p0[v] = p1[v] = j;
          emit([c[p0][u], c[p1][u], c[p1][v], c[p0][v]]);
        }
      }
      for (const key in c) emit(c[key].slice());
      return this;
    }
    /* Any three.js geometry, flat shaded. */
    geo(g, color, x = 0, y = 0, z = 0, o = {}) {
      const col = color.isColor ? color : new T3.Color(color), q = g.index ? g.toNonIndexed() : g.clone();
      q.applyMatrix4(new T3.Matrix4().compose(V(x, y, z), new T3.Quaternion().setFromEuler(new T3.Euler(o.rx || 0, o.ry || 0, o.rz || 0, 'YXZ')), V(o.sx || 1, o.sy || 1, o.sz || 1)));
      const p = q.attributes.position;
      for (let i = 0; i < p.count; i += 3) {
        const [a, b, c] = [0, 1, 2].map(k => V(0, 0, 0).fromBufferAttribute(p, i + k));
        const n = V(0, 0, 0).subVectors(b, a).cross(V(0, 0, 0).subVectors(c, a));
        if (n.lengthSq() > 1e-12) this.tri(a, b, c, n.normalize(), col);
      }
      g.dispose(); q.dispose();
      return this;
    }
    cyl(rt, rb, h, seg, color, x, y, z, o) { return this.geo(new T3.CylinderGeometry(rt, rb, h, seg), color, x, y, z, o); }
    cone(r, h, seg, color, x, y, z, o) { return this.geo(new T3.ConeGeometry(r, h, seg), color, x, y, z, o); }
    ball(r, color, x, y, z, o, detail = 0) { return this.geo(new T3.IcosahedronGeometry(r, detail), color, x, y, z, o); }
    torus(r, t, color, x, y, z, o, arc = Math.PI * 2) { return this.geo(new T3.TorusGeometry(r, t, 8, 18, arc), color, x, y, z, o); }
    build(material) {
      const g = new T3.BufferGeometry();
      for (const [name, a] of [['position', this.pos], ['normal', this.nor], ['color', this.col]]) g.setAttribute(name, new T3.Float32BufferAttribute(a, 3));
      return new T3.Mesh(g, material);
    }
  }
  const mats = {
    solid: new T3.MeshLambertMaterial({vertexColors: true}), glow: new T3.MeshBasicMaterial({vertexColors: true}),
    hot: new T3.MeshLambertMaterial({vertexColors: true, emissive: 0xffa928, emissiveIntensity: .45})
  };

  /* The parts of one model: p.body.box(...), p['body.glow'].box(...). */
  function model(name, draw) {
    const parts = {}, p = new Proxy(parts, {get: (t, k) => t[k] ||= new Mesher()});
    draw(p);
    const g = new T3.Group(); g.name = name;
    for (const k in parts) {
      if (!parts[k].pos.length) continue;
      const glow = k.endsWith('.glow'), m = parts[k].build(glow ? mats.glow : mats.solid);
      m.name = k; m.castShadow = !glow; m.receiveShadow = !glow; g.add(m);
    }
    return g;
  }

  /* ---------------- what all modules share ---------------- */
  /* The foot with one pin per version of the table. The slot has a hole for each. */
  const pinX = k => (k - (FACTS.tableVersion - 1) / 2) * 1.3;
  function foot(p, col, trim) {
    p.foot.box(2.6, .26, 2.6, col, 0, .13, 0);
    p.foot.box(2.66, .08, 2.66, trim, 0, .2, 0, {b: .03});
    for (let k = 0; k < FACTS.tableVersion; k++) p.foot.box(.44, .3, .44, C.gold, pinX(k), -.14, 0, {b: .05});
  }
  /* Rows of blocks around a round wall. */
  function drum(M, r, y0, rows, rh, n, a, b, depth = .34) {
    M.cyl(r - .12, r - .12, rows * rh, n, b, 0, y0 + rows * rh / 2, 0);
    for (let i = 0; i < rows; i++) for (let k = 0; k < n; k++) {
      const t = (k + (i % 2) * .5) / n * Math.PI * 2, w = 2 * Math.PI * r / n * .98;
      M.box(w, rh * .97, depth, jit(rnd() < .25 ? b : a, .07), Math.sin(t) * (r - .1), y0 + rh * (i + .5), Math.cos(t) * (r - .1), {ry: t, b: .05});
    }
  }
  function bricks(M, w, h, d, x, y, z, a, b) {
    const rows = Math.round(h / .3), rh = h / rows;
    for (let r = 0; r < rows; r++) for (const along of [0, 1]) for (const s of [-1, 1]) {
      const L = along ? d - .5 : w, n = Math.max(2, Math.round(L / .52)), bl = L / n;
      const list = r % 2 ? [bl / 2, ...Array(n - 1).fill(bl), bl / 2] : Array(n).fill(bl);
      let q = -L / 2;
      for (const l of list) {
        const c = q + l / 2; q += l;
        const col = jit(rnd() < .2 ? b : a, .06);
        if (along) M.box(.26, rh, l, col, x + s * (w / 2 - .13), y + rh * (r + .5), z + c, {b: .035});
        else M.box(l, rh, .26, col, x + c, y + rh * (r + .5), z + s * (d / 2 - .13), {b: .035});
      }
    }
  }
  /* The keyhole in its plate; bolts tell the major version. */
  function keyhole(p, y, z, plate, light, bolts) {
    const f = p.face, g = p['face.glow'];
    f.cyl(.4, .4, .14, 16, plate, 0, y, z, {rx: Math.PI / 2});
    f.cyl(.31, .31, .18, 16, C.dark, 0, y, z, {rx: Math.PI / 2});
    g.cyl(.115, .115, .22, 12, light, 0, y + .08, z, {rx: Math.PI / 2});
    g.box(.1, .3, .22, light, 0, y - .1, z, {b: .015});
    for (let k = 0; k < bolts; k++) {
      const x = (k - (bolts - 1) / 2) * .3;
      f.cyl(.115, .115, .16, 6, C.gold, x, y + .64, z + .01, {rx: Math.PI / 2});
      f.cyl(.05, .05, .2, 6, C.copper2, x, y + .64, z + .01, {rx: Math.PI / 2});
    }
  }
  function boards(M, x, y, z, ry, w = .62) {
    const f = [Math.sin(ry) * .13, Math.cos(ry) * .13];
    for (const [rz, dy, k] of [[.42, 0, 1], [-.38, .02, 1.6]]) M.box(w * 1.25, .15, .07, jit(C.pale, .1), x + f[0] * k, y + dy, z + f[1] * k, {ry, rz, b: .02});
  }
  /* The four fittings. x, z and ry say where the wall is; "no" gives a boarded window, or nothing for the chute. */
  const fit = {
    conf(p, on, x, y, z) {
      const m = p.conf, g = p['conf.glow'];
      m.box(.56, .84, .1, C.cream, x, y, z, {b: .03});
      m.box(.46, .74, .12, C.iron, x, y, z, {b: .02});
      if (!on) return boards(m, x, y, z, 0);
      [.18, -.1, .06].forEach((dy, k) => {
        const lx = x + (k - 1) * .15;
        m.box(.035, .5, .14, C.dark, lx, y - .03, z, {b: .005});
        m.box(.05, .05, .24, C.stone, lx, y + dy, z + .12, {b: .01});
        m.ball(.065, [C.red, C.gold, C.green][k], lx, y + dy, z + .26, {}, 1);
        g.box(.06, .06, .15, [0xff7a5a, 0xffd25a, 0x7fe08f][k], lx, y + .3, z, {b: .01});
      });
    },
    tickets(p, on, x, y, z) {
      const m = p.tickets, g = p['tickets.glow'];
      m.box(.56, .84, .1, C.cream, x, y, z, {b: .03});
      m.box(.46, .74, .12, C.wood3, x, y, z, {b: .02});
      if (!on) return boards(m, x, y, z, 0);
      g.box(.4, .26, .14, WARM, x, y + .2, z, {b: .02});
      m.box(.62, .08, .3, C.wood, x, y - .02, z + .12, {b: .02});
      m.cyl(.13, .13, .26, 12, C.red, x, y + .15, z + .15, {rz: Math.PI / 2});
      for (let k = 0; k < 3; k++) m.box(.24, .16, .025, k % 2 ? C.white : 0xffe3b0, x, y - .12 - k * .165, z + .285 - k * .012, {rx: .07, b: .005});
      m.box(.66, .09, .34, C.red, x, y + .5, z + .12, {rx: .35, b: .02});
      for (const s of [-.22, 0, .22]) m.box(.1, .1, .36, C.white, x + s, y + .502, z + .122, {rx: .35, b: .02});
    },
    /* on the right side of the house */
    clients(p, on, x, y, z) {
      const m = p.clients, g = p['clients.glow'], ry = Math.PI / 2;
      m.box(.84, 1.16, .1, C.cream, x, y, z, {ry, b: .04});
      if (!on) { m.box(.66, 1, .13, C.wood3, x, y, z, {ry, b: .02}); boards(m, x, y + .2, z, ry, .7); boards(m, x, y - .25, z, ry, .7); return; }
      m.box(.66, 1, .15, C.green, x, y, z, {ry, b: .03});
      g.box(.3, .24, .17, WARM, x, y + .26, z, {ry, b: .02});
      m.box(.06, .06, .2, C.gold, x, y - .08, z - .22, {ry, b: .02});
      /* the badge: a card with a face and a seal, hung out as a sign */
      m.box(.5, .06, .06, C.iron, x + .22, y + .86, z, {b: .01});
      m.box(.42, .5, .06, C.white, x + .28, y + .5, z, {b: .02});
      for (const s of [-1, 1]) {
        m.ball(.085, 0xe5a37c, x + .28, y + .6, z + s * .02, {}, 1);
        m.box(.22, .1, .07, C.teal, x + .28, y + .47, z + s * .004, {b: .02});
        m.cyl(.06, .06, .075, 8, C.red, x + .4, y + .33, z + s * .004, {rx: Math.PI / 2});
      }
    },
    ktls(p, on, x, y, z) {
      const m = p.ktls, g = p['ktls.glow'];
      if (!on) return;
      m.box(.12, .52, .56, C.iron, x, y, z, {b: .03});
      g.box(.14, .34, .38, 0x8fe4ff, x, y, z, {b: .02});
      /* a slide of ice; the outer half stands only on stakes, because sending files is not merged */
      m.box(.62, .09, .5, C.ice, x + .34, y - .2, z, {rz: -.28, b: .02});
      for (const s of [-.27, .27]) m.box(.64, .2, .07, C.teal2, x + .34, y - .13, z + s, {rz: -.28, b: .02});
      for (const s of [-.24, .24]) { m.box(.08, .42, .08, C.wood3, x + .98, y - .33, z + s, {b: .02}); m.box(.1, .09, .1, C.red, x + .98, y - .1, z + s, {b: .02}); m.box(.5, .03, .03, C.gold, x + .78, y - .16, z + s, {rz: -.1, b: .005}); }
      m.box(.03, .03, .48, C.gold, x + .98, y - .18, z, {b: .005});
    }
  };
  /* The bow of the padlock. An open one is lifted out of one hole and turned aside. */
  function shackle(p, r, t, y, h, col, collar, open) {
    const M = new Mesher(), dy = open ? .34 : 0;
    M.torus(r, t, col, 0, h, 0, {}, Math.PI);
    M.cyl(t, t, h + dy, 8, col, -r, (h - dy) / 2, 0); M.cyl(t, t, h * .55, 8, col, r, h * .725, 0);
    if (!open) M.cyl(t, t, h * .5, 8, col, r, h * .25, 0);
    const a = open ? -.62 : 0, m = new T3.Matrix4().makeTranslation(-r, y + dy, 0).multiply(new T3.Matrix4().makeRotationY(a)).multiply(new T3.Matrix4().makeTranslation(r, 0, 0));
    for (let i = 0; i < M.pos.length; i += 3) {
      const v = V(...M.pos.slice(i, i + 3)).applyMatrix4(m), n = V(...M.nor.slice(i, i + 3)).transformDirection(m);
      p.shackle.pos.push(v.x, v.y, v.z); p.shackle.nor.push(n.x, n.y, n.z); p.shackle.col.push(...M.col.slice(i, i + 3));
    }
    for (const s of [-1, 1]) { p.shackle.cyl(t * 1.7, t * 1.8, .16, 10, collar, s * r, y + .06, 0); if (open && s > 0) p.shackle.cyl(t * 1.05, t * 1.05, .18, 10, C.dark, r, y + .065, 0); }
  }
  function icicles(M, r, y, n, len) {
    for (let k = 0; k < n; k++) { const a = (k + rnd() * .6) / n * Math.PI * 2, l = len * (.4 + rnd() * .8); M.cone(.045 + rnd() * .03, l, 5, C.ice, Math.sin(a) * r, y - l / 2, Math.cos(a) * r, {rx: Math.PI}); }
  }

  /* ---------------- the four locks ---------------- */
  const LOOK = {
    /* low, round, stone; heavy snow, moss, a candle inside, the iron bow has sunk a little */
    openssl1(p, has, bolts) {
      foot(p, C.stone2, C.stone);
      drum(p.body, 1.22, .26, 5, .34, 13, C.stone, C.stone2);
      p.body.cyl(1.3, 1.36, .2, 13, C.stone2, 0, .34, 0);
      p.body.cyl(1.34, 1.26, .2, 13, C.stone2, 0, 2.02, 0);
      p.body.box(2.1, 1.42, .5, C.stone2, 0, 1.0, .98, {b: .1});
      p.body.box(.5, 1.34, 1.1, C.stone2, 1.0, .98, .18, {b: .1});
      for (const [x, y, z, s] of [[-.98, .48, 1.2, .16], [-.55, .4, 1.24, .12], [1.22, .42, -.5, .15], [-1.2, .95, .3, .14], [.95, 1.62, 1.2, .1], [1.05, .42, .95, .13]]) p.body.ball(s, jit(C.moss, .1), x, y, z, {sy: .55}, 1);
      /* a crack */
      for (const [x, y, rz] of [[-.42, 1.62, .5], [-.36, 1.48, -.4], [-.42, 1.34, .4]]) p.body.box(.035, .19, .06, C.dark, x, y, 1.215, {rz, b: .005});
      keyhole(p, 1.0, 1.24, C.stone, CANDLE, bolts);
      p.snow.cyl(.95, 1.36, .3, 13, C.snow, 0, 2.26, 0); p.snow.cyl(.45, .98, .2, 13, C.snow, 0, 2.5, 0);
      p.snow.ball(.42, C.snow, -.72, 2.24, .72, {sy: .42}, 1); p.snow.ball(.46, C.snow, .7, 2.24, .66, {sy: .42}, 1);
      icicles(p.snow, 1.3, 2.0, 15, .42);
      shackle(p, .66, .13, 2.42, .38, C.iron, C.stone2, false);
      for (const [x, y] of [[-.66, 2.66], [.2, 3.42], [.62, 2.95]]) p.shackle.ball(.1, C.copper2, x, y, .1, {sy: .6}, 1);
      p.snow.box(.7, .12, .3, C.snow, 0, 3.58, 0, {b: .05});
      return {y: .98, z: 1.24, x: 1.26, low: .6};
    },
    /* brick house with a copper roof: the one that does the daily work */
    openssl3(p, has, bolts) {
      foot(p, C.stone, C.stone2);
      p.body.box(2.1, 1.9, 2.1, C.brick2, 0, 1.2, 0, {b: .02});
      bricks(p.body, 2.34, 1.92, 2.34, 0, .26, 0, C.brick, C.brick2);
      for (const x of [-1.12, 1.12]) for (const z of [-1.12, 1.12]) p.body.box(.28, 1.98, .28, C.cream, x, 1.24, z, {b: .05});
      p.body.box(2.7, .2, 2.7, C.cream, 0, 2.26, 0);
      p.body.cyl(1.0, 1.86, .52, 4, C.copper, 0, 2.6, 0, {ry: Math.PI / 4});
      p.body.box(1.42, .12, 1.42, C.copper2, 0, 2.9, 0, {b: .04});
      keyhole(p, 1.12, 1.22, C.copper, WARM, bolts);
      p.snow.cyl(1.05, 1.42, .2, 4, C.snow, 0, 2.86, 0, {ry: Math.PI / 4});
      p.snow.box(1.52, .1, 1.52, C.snow, 0, 2.98, 0, {b: .05});
      for (const s of [-1, 1]) { p.snow.box(2.6, .09, .2, C.snow, 0, 2.39, s * 1.24, {b: .04}); p.snow.box(.2, .09, 2.6, C.snow, s * 1.24, 2.39, 0, {b: .04}); }
      p.body.box(.36, .7, .36, C.brick2, -.86, 2.85, -.86); p.body.box(.46, .1, .46, C.dark, -.86, 3.22, -.86, {b: .03}); p.snow.box(.42, .08, .42, C.snow, -.86, 3.3, -.86, {b: .03});
      shackle(p, .56, .13, 3.0, .42, C.copper, C.copper2, false);
      return {y: 1.12, z: 1.19, x: 1.19, low: .62};
    },
    /* a slim tower with eight sides and a glass lantern under a golden bow */
    openssl4(p, has, bolts) {
      foot(p, C.cream, C.gold);
      const t = Math.PI / 8;
      p.body.cyl(1.16, 1.26, 2.1, 8, C.teal, 0, 1.3, 0, {ry: t});
      p.body.box(2.14, 1.62, .4, C.teal2, 0, 1.12, .98, {b: .08}); p.body.box(.4, 1.62, 1.5, C.teal2, .98, 1.12, -.1, {b: .08});
      for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2 + t; p.body.box(.13, 2.1, .13, C.cream, Math.sin(a) * 1.2, 1.3, Math.cos(a) * 1.2, {ry: a, b: .03}); }
      p.body.cyl(1.4, 1.3, .18, 8, C.cream, 0, 2.42, 0, {ry: t}); p.body.cyl(1.32, 1.4, .1, 8, C.gold, 0, 2.55, 0, {ry: t});
      p['body.glow'].cyl(.74, .74, .62, 8, COOL, 0, 2.9, 0, {ry: t});
      for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2 + t; p.body.box(.08, .64, .08, C.gold, Math.sin(a) * .76, 2.9, Math.cos(a) * .76, {ry: a, b: .02}); }
      p.body.cyl(.6, .92, .24, 8, C.teal, 0, 3.32, 0, {ry: t});
      keyhole(p, 1.12, 1.2, C.gold, COOL, bolts);
      p.snow.cyl(.56, .78, .1, 8, C.snow, 0, 3.42, 0, {ry: t});
      for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; p.snow.box(.86, .08, .28, C.snow, Math.sin(a) * 1.12, 2.62, Math.cos(a) * 1.12, {ry: a, b: .03}); }
      shackle(p, .4, .1, 3.4, .32, C.gold, C.cream, false);
      return {y: 1.12, z: 1.2, x: 1.2, low: .62};
    },
    /* iron plates and a cog, the bow still open, scaffolding around */
    rustls(p, has) {
      foot(p, C.iron, C.rust2);
      p.body.box(2.1, 1.8, 2.1, C.dark, 0, 1.15, 0, {b: .05});
      for (const [x, y, w, h] of [[-.58, .72, 1.12, .86], [.58, .72, 1.12, .86], [-.58, 1.6, 1.12, .84], [.58, 1.6, 1.12, .84]]) for (const [ry, c] of [[0, 1], [Math.PI / 2, 0], [Math.PI, 1], [-Math.PI / 2, 0]]) {
        /* the last plate of the left wall is not on yet: the frame shows */
        if (ry < 0 && y > 1 && x > 0) continue;
        const sx = Math.sin(ry), cz = Math.cos(ry), col = jit(rnd() < .4 ? C.rust2 : C.rust, .06);
        p.body.box(w, h, .14, col, sx * 1.09 + cz * x, y, cz * 1.09 - sx * x, {ry, b: .04});
        for (const i of [-1, 1]) for (const j of [-1, 1]) { const u = x + i * (w / 2 - .1), v = y + j * (h / 2 - .1); p.body.ball(.045, C.iron, sx * 1.17 + cz * u, v, cz * 1.17 - sx * u); }
      }
      p.body.box(2.36, .16, 2.36, C.iron, 0, 2.1, 0, {b: .05});
      p.body.box(1.5, .3, 1.5, C.rust, 0, 2.3, 0, {b: .1});
      /* the cog around the keyhole */
      p.face.torus(.5, .1, C.iron, 0, 1.15, 1.22);
      for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2; p.face.box(.15, .17, .17, C.iron, Math.sin(a) * .64, 1.15 + Math.cos(a) * .64, 1.22, {rz: -a, b: .03}); }
      keyhole(p, 1.15, 1.22, C.copper, 0xffa04a, 0);
      shackle(p, .5, .13, 2.44, .42, C.stone, C.iron, true);
      p.snow.box(.8, .08, .6, C.snow, -.6, 2.21, -.75, {b: .03});
      /* scaffolding at the left and at the back, a ladder in front of it */
      const s = p.scaffold;
      for (const [x, z] of [[-1.72, 1.2], [-1.72, -1.72], [1.2, -1.72], [-.25, -1.72], [-1.72, -.25]]) s.box(.11, 3.3, .11, C.wood, x, 1.62, z, {b: .02});
      for (const y of [1.15, 2.35]) { s.box(.1, .1, 3.1, C.wood2, -1.72, y, -.25, {b: .02}); s.box(3.1, .1, .1, C.wood2, -.25, y, -1.72, {b: .02}); }
      s.box(.46, .08, 3.0, C.pale, -1.48, 2.44, -.25, {b: .02}); s.box(2.8, .08, .46, C.pale, -.1, 2.44, -1.48, {b: .02});
      s.box(.08, 3.2, .08, C.wood2, -1.74, 1.6, -.98, {rx: .43, b: .02});
      for (const z of [.72, 1.1]) s.box(.07, 2.75, .07, C.wood3, -1.98, 1.32, z, {rz: -.12, b: .02});
      for (let k = 0; k < 7; k++) s.box(.06, .06, .4, C.wood, -2.14 + k * .043, .3 + k * .35, .91, {b: .01});
      s.box(.05, .62, .05, C.iron, -1.72, 3.5, 1.2, {b: .01}); s.box(.52, .32, .04, C.gold, -1.44, 3.62, 1.2, {b: .01});
      s.box(.26, .22, .26, C.iron, -1.48, 2.6, .7, {b: .04}); s.box(.5, .1, .16, C.rust, -1.46, 2.54, -.5, {ry: .5, b: .02});
      return {y: 1.15, z: 1.18, x: 1.18, low: .6, wide: .94};
    }
  };
  function lock(id) {
    seed = 11 + id.length * 7 + id.charCodeAt(id.length - 1);     /* the same model at every visit */
    const f = FACTS.modules[id];
    return model(id, p => {
      const at = LOOK[id](p, f.has, f.bolts), on = k => f.has[k] !== 'no', side = at.wide || .75;
      fit.conf(p, on('conf'), -side, at.y, at.z + .03);
      fit.tickets(p, on('tickets'), side, at.y, at.z + .03);
      fit.clients(p, on('clients'), at.x + .02, at.y - .1, .42);
      fit.ktls(p, on('ktls'), at.x + .04, at.low, -.62);
    });
  }

  /* ---------------- the slot and the pallet ---------------- */
  /* A stone table with a hole per pin, a post with two lamps behind it. "slot.free" and "slot.busy" are the lamps: show one of them. */
  function slot() {
    seed = 5;
    return model('slot', p => {
      const m = p.base, w = 3.3;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (j || !i) m.box(j ? w / 3 : .64, SEAT, w / 3, jit(i || j ? C.stone : C.stone2, .07), i * w / 3, SEAT / 2, j * w / 3, {b: .05});
      m.box(w - .02, .1, w / 3, C.stone2, 0, .05, 0);
      for (const s of [-1, 1]) { m.box(1.33, SEAT, .32, jit(C.stone, .05), s * .985, SEAT / 2, .39, {b: .04}); m.box(1.33, SEAT, .32, jit(C.stone, .05), s * .985, SEAT / 2, -.39, {b: .04}); m.box(.75, SEAT, .5, jit(C.stone, .05), s * 1.27, SEAT / 2, 0, {b: .04}); }
      for (let k = 0; k < FACTS.tableVersion; k++) {
        const x = pinX(k);
        for (const s of [-1, 1]) { m.box(.66, .06, .08, C.gold, x, SEAT + .01, s * .29, {b: .015}); m.box(.08, .06, .66, C.gold, x + s * .29, SEAT + .01, 0, {b: .015}); }
        m.box(.5, .06, .5, C.dark, x, .13, 0, {b: .01});
      }
      for (const s of [-1, 1]) { m.box(.2, .14, 1.0, C.copper, s * 1.2, SEAT + .04, 1.25, {b: .04}); m.box(.34, .4, .34, C.stone2, s * 1.55, .5, 1.55, {b: .06}); m.box(.36, .1, .36, C.snow, s * 1.55, .74, 1.55, {b: .04}); }
      /* the post behind: two pillars, a beam, a sign with a padlock */
      for (const s of [-1, 1]) {
        for (let r = 0; r < 9; r++) m.box(.5, .5, .5, jit(r % 2 ? C.stone : C.stone2, .07), s * 2.25, .25 + r * .5, -2.15, {b: .06});
        m.box(.66, .16, .66, C.cream, s * 2.25, 4.58, -2.15); m.box(.6, .14, .6, C.snow, s * 2.25, 4.72, -2.15, {b: .06});
      }
      m.box(4.2, .34, .4, C.wood2, 0, 4.3, -2.15); m.box(3.9, .12, .46, C.snow, 0, 4.52, -2.15, {b: .05});
      m.box(1.3, .86, .14, C.wood3, 0, 4.98, -2.11, {b: .04}); m.box(1.12, .68, .18, C.cream, 0, 4.98, -2.11, {b: .03});
      m.box(.38, .3, .24, C.gold, 0, 4.88, -2.11, {b: .04}); m.torus(.13, .04, C.gold, 0, 5.04, -2.03, {}, Math.PI); m.box(.06, .12, .27, C.dark, 0, 4.88, -2.11, {b: .01});
      m.box(1.44, .1, .26, C.snow, 0, 5.44, -2.11, {b: .04});
      for (const s of [-1, 1]) { m.box(.34, .46, .34, C.iron, s * 1.3, 3.8, -2.03, {b: .05}); m.box(.05, .2, .05, C.iron, s * 1.3, 4.1, -2.03, {b: .01}); p['free.glow'].box(.24, .32, .38, 0xff7048, s * 1.3, 3.8, -2.03, {b: .03}); p['busy.glow'].box(.24, .32, .38, 0x7ff09a, s * 1.3, 3.8, -2.03, {b: .03}); }
    });
  }
  /* A sledge pallet with the same holes, for a module that waits outside. */
  function pallet() {
    seed = 3;
    return model('pallet', p => {
      const m = p.base;
      for (const z of [-1.1, -.62, .62, 1.1]) m.box(2.9, .12, .42, jit(C.wood, .1), 0, SEAT - .06, z, {b: .03});
      for (const x of [-1.2, 0, 1.2]) m.box(.36, .12, .8, jit(C.wood, .1), x, SEAT - .06, 0, {b: .03});
      for (const x of [-1.25, 1.25]) { m.box(.18, .24, 3.0, C.wood3, x, .13, 0, {b: .05}); m.box(.18, .18, .5, C.wood3, x, .24, 1.62, {rx: -.6, b: .05}); }
    });
  }
  return {
    IDS: Object.keys(FACTS.modules), SEAT, Mesher, C, mats, module: lock, slot, pallet, model,
    setNight(dark) { mats.glow.color.setScalar(dark ? 1 : .88); },
    /* Lights the parts of one feature, or none. */
    highlight(group, part) { for (const m of group.children) if (!m.name.endsWith('.glow')) m.material = m.name === part ? mats.hot : mats.solid; }
  };
}
if (typeof module !== 'undefined') module.exports = {createTlsModels};
