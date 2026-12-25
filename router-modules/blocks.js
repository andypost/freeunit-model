'use strict';
/* The block mesher and the colours of the town, taken unchanged from request-journey/world.js. */
const BLOCKS = (() => {
  const T3 = THREE, V = (x, y, z) => new T3.Vector3(x, y, z);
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

  return {C, Mesher, jit, rnd, V};
})();
