'use strict';
/* A figure as data: {tall, parts: [[kind, size, colour, [x, y, z], turn], ...]}. The same data gives the shape in 3D, the picture without 3D and the checks in node.
   kinds: box [width, height, depth], cyl [radius on top, radius below, height, sides], cone [radius, height, sides], ball [radius], torus [radius, thickness].
   x to the right, y up, z to the viewer; the ground is y = 0, the middle of a part stands at [x, y, z]. turn: rx, ry, rz in radians, sx, sy, sz stretch, b the bevel of a box. */
const Figure = (() => {
  const COLORS = {   /* the palette C of world.js; tests.mjs compares the two */
    snow: 0xeef5f8, snow2: 0xdfeaf2, soil: 0x86593f, soil2: 0x6d4634, stone: 0x8d929c, stone2: 0x6f7480, ice: 0xcdeefa,
    wood: 0xb07a4c, wood2: 0x855739, wood3: 0x60402c, pale: 0xd9ad77, brick: 0xb8503b, brick2: 0x9b3f31, copper: 0xc87b42,
    copper2: 0xa45f31, pine: 0x2f6b52, pine2: 0x3f8260, teal: 0x1f8a86, iron: 0x3b4149, dark: 0x262b33, cream: 0xf6ead2,
    white: 0xfbfdff, red: 0xc9362f, green: 0x3f9a58, gold: 0xf2b83d, skin: 0xf0bd92, cobble: 0xbd9a76, cobble2: 0xa8825f, leather: 0x8a5a35
  };
  const SIZES = {box: 3, cyl: 4, cone: 3, ball: 1, torus: 2}, TURN = ['rx', 'ry', 'rz', 'sx', 'sy', 'sz', 'b'], num = Number.isFinite;
  const color = c => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? parseInt(c.slice(1), 16) : COLORS[c];
  /* in the scene: every part goes to the Mesher of world.js under its own name */
  function mesh(m, {parts}) { for (const [kind, size, c, [x, y, z], turn] of parts) m[kind](...size, color(c), x, y, z, turn, ...(kind === 'ball' ? [2] : [])); }

  /* ---- without 3D: the same parts as triangles, seen by the camera of the still picture ---- */
  const TAU = Math.PI * 2, ring = (n, f) => Array.from({length: n}, (_, i) => f(i / n * TAU));
  const quad = (a, b, c, d) => [[a, b, c], [a, c, d]], strip = (p, q) => p.flatMap((_, i) => { const j = (i + 1) % p.length; return quad(p[i], q[i], q[j], p[j]); }), fan = (p, y) => p.map((a, i) => [a, p[(i + 1) % p.length], [0, y, 0]]);
  const round = rows => rows.slice(1).flatMap((r, i) => strip(rows[i], r)), SHAPE = {
    box: (w, h, d) => [[0, 1, 2], [1, 2, 0], [2, 0, 1]].flatMap(([a, u, v]) => [-1, 1].flatMap(s => { const at = (i, j) => { const q = []; q[a] = s; q[u] = i; q[v] = j; return [q[0] * w / 2, q[1] * h / 2, q[2] * d / 2]; }; return quad(at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)); })),
    cyl: (top, low, h, n) => { const a = ring(n, t => [Math.sin(t) * top, h / 2, Math.cos(t) * top]), b = ring(n, t => [Math.sin(t) * low, -h / 2, Math.cos(t) * low]); return [...strip(a, b), ...fan(a, h / 2), ...fan(b, -h / 2)]; },
    cone: (r, h, n) => SHAPE.cyl(0, r, h, n),
    ball: r => round(Array.from({length: 9}, (_, k) => ring(14, t => [Math.sin(t) * Math.sin(k * Math.PI / 8) * r, Math.cos(k * Math.PI / 8) * r, Math.cos(t) * Math.sin(k * Math.PI / 8) * r]))),
    torus: (r, t) => round([...Array(7)].map((_, k) => ring(14, a => { const q = r + Math.cos(k * TAU / 6) * t; return [Math.cos(a) * q, Math.sin(a) * q, Math.sin(k * TAU / 6) * t]; })))
  };
  /* the order of three.js "YXZ": first about z, then x, then y */
  function turned([x, y, z], {rx = 0, ry = 0, rz = 0}) {
    [x, y] = [x * Math.cos(rz) - y * Math.sin(rz), x * Math.sin(rz) + y * Math.cos(rz)]; [y, z] = [y * Math.cos(rx) - z * Math.sin(rx), y * Math.sin(rx) + z * Math.cos(rx)];
    return [x * Math.cos(ry) + z * Math.sin(ry), y, z * Math.cos(ry) - x * Math.sin(ry)];
  }
  function triangles({parts}, at = [0, 0, 0], ry = 0, scale = 1) {
    return parts.flatMap(([kind, size, c, pos, turn = {}]) => SHAPE[kind](...size).map(t => ({color: color(c), at: t.map(p => {
      const q = turned([p[0] * (turn.sx || 1), p[1] * (turn.sy || 1), p[2] * (turn.sz || 1)], turn), w = turned([0, 1, 2].map(i => (q[i] + pos[i]) * scale), {ry}); return w.map((v, i) => v + at[i]);
    })})));
  }
  function size(figure) { const all = triangles(figure).flatMap(t => t.at), pick = f => [0, 1, 2].map(i => all.reduce((m, p) => f(m, p[i]), f === Math.min ? 1 / 0 : -1 / 0)); return {min: pick(Math.min), max: pick(Math.max)}; }
  /* a point of the town in a picture of w by h points. cam: {w, h, fov in degrees, pitch, dist, look: [x, y, z]}; the last number is the distance from the eye */
  function project([x, y, z], {w, h, fov, pitch, dist, look}) {
    x -= look[0]; y -= look[1]; z -= look[2]; const s = Math.sin(pitch), c = Math.cos(pitch), far = dist - y * s - z * c, f = h / 2 / Math.tan(fov * Math.PI / 360) / far;
    return [w / 2 + x * f, h / 2 - (y * c - z * s) * f, far];
  }
  /* The picture itself, point by point, the nearest part wins: {x, y, w, h, data} with data as in ImageData, or null when nothing of it is in the picture. */
  const SUN = [.42, .72, .55], EVENING = [.68, .8, .73];   /* measured on the snow of the 3D town */
  function render(list, cam) {
    const seen = list.map(({color: c, at}) => {
      const [a, b, d] = at, u = b.map((v, i) => v - a[i]), v = d.map((q, i) => q - a[i]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1, eye = [cam.look[0] - a[0], cam.look[1] + Math.sin(cam.pitch) * cam.dist - a[1], cam.look[2] + Math.cos(cam.pitch) * cam.dist - a[2]];
      const side = n[0] * eye[0] + n[1] * eye[1] + n[2] * eye[2] < 0 ? -1 : 1, sun = Math.max(0, (n[0] * SUN[0] + n[1] * SUN[1] + n[2] * SUN[2]) * side / l), k = .3 + .7 * sun; return {p: at.map(q => project(q, cam)), rgb: [c >> 16 & 255, c >> 8 & 255, c & 255].map((x, i) => x * k * EVENING[i])};
    }), xs = seen.flatMap(t => t.p.map(q => q[0])), ys = seen.flatMap(t => t.p.map(q => q[1]));
    const low = (l, end) => Math.max(0, Math.min(end, Math.floor(l.reduce((a, b) => Math.min(a, b), 1 / 0)))), top = (l, end) => Math.max(0, Math.min(end, Math.ceil(l.reduce((a, b) => Math.max(a, b), 0)))), x = low(xs, cam.w), y = low(ys, cam.h), w = top(xs, cam.w) - x, h = top(ys, cam.h) - y;
    if (w <= 0 || h <= 0) return null; const data = new Uint8ClampedArray(w * h * 4), near = new Float32Array(w * h);
    for (const {p: [a, b, c], rgb} of seen) {
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]); if (Math.abs(area) < 1e-9) continue;
      for (let j = Math.max(y, Math.floor(Math.min(a[1], b[1], c[1]))); j < Math.min(y + h, Math.max(a[1], b[1], c[1])); j++) for (let i = Math.max(x, Math.floor(Math.min(a[0], b[0], c[0]))); i < Math.min(x + w, Math.max(a[0], b[0], c[0])); i++) {
        const q = i + .5, r = j + .5, u = ((b[0] - q) * (c[1] - r) - (c[0] - q) * (b[1] - r)) / area, v = ((c[0] - q) * (a[1] - r) - (a[0] - q) * (c[1] - r)) / area, t = 1 - u - v; if (u < 0 || v < 0 || t < 0) continue;
        const d = u / a[2] + v / b[2] + t / c[2], k = (j - y) * w + i - x; if (d <= near[k]) continue; near[k] = d; data.set([...rgb, 255], k * 4);
      }
    }
    return {x, y, w, h, data};
  }
  /* figures into a canvas as large as the picture: list of {figure, at: [x, y, z], ry, scale}; fine: points of the canvas for one point of the picture */
  function paint(canvas, list, cam, fine = 2) {
    const c = {...cam, w: cam.w * fine * 2, h: cam.h * fine * 2}, g = canvas.getContext('2d'); canvas.width = cam.w * fine; canvas.height = cam.h * fine;
    const px = list.map(f => { const [a, b] = [project(f.at, cam), project([f.at[0] + 1.6, f.at[1], f.at[2]], cam)], r = (b[0] - a[0]) * fine, shade = (x, y, r, flat, c1) => { g.save(); g.translate(x, y); g.scale(1, flat); const s = g.createRadialGradient(0, 0, 0, 0, 0, r); s.addColorStop(0, c1); s.addColorStop(1, c1.slice(0, 7) + '00'); g.fillStyle = s; g.fillRect(-r, -r, r * 2, r * 2); g.restore(); }; shade(a[0] * fine, a[1] * fine, r, .6, '#0a2030a0'); return f; });
    const r = render(px.flatMap(f => triangles(f.figure, f.at, f.ry, f.scale)), c); if (!r) return; const t = document.createElement('canvas'); t.width = r.w; t.height = r.h; t.getContext('2d').putImageData(new ImageData(r.data, r.w, r.h), 0, 0); g.imageSmoothingQuality = 'high'; g.drawImage(t, r.x / 2, r.y / 2, r.w / 2, r.h / 2);
  }
  /* what is wrong with a figure, in words; nothing means it can be built */
  function faults(f) {
    if (!f || !Array.isArray(f.parts) || !f.parts.length) return ['no parts']; const out = [], say = (i, s) => out.push(`part ${i}: ${s}`);
    f.parts.forEach((p, i) => {
      const [kind, size, c, at, turn = {}] = p; if (!SIZES[kind]) return say(i, 'unknown kind ' + kind);
      if (!Array.isArray(size) || size.length !== SIZES[kind] || !size.every((v, k) => num(v) && (v > 0 || kind === 'cyl' && k < 2 && v === 0))) say(i, `${kind} needs ${SIZES[kind]} sizes above zero`); else if ((kind === 'cyl' || kind === 'cone') && !(size.at(-1) >= 3 && size.at(-1) <= 24 && Number.isInteger(size.at(-1)))) say(i, 'sides: a whole number from 3 to 24');
      if (color(c) === undefined) say(i, 'unknown colour ' + c); if (!Array.isArray(at) || at.length !== 3 || !at.every(num)) say(i, 'no place [x, y, z]'); for (const k in turn) if (!TURN.includes(k) || !num(turn[k])) say(i, 'unknown turn ' + k);
    });
    if (f.parts.length > 80) out.push('more than 80 parts'); if (Object.keys(f).some(k => !['tall', 'parts'].includes(k))) out.push('unknown field'); if (out.length) return out;
    const {min, max} = size(f); if (Math.max(max[0], -min[0], max[2], -min[2]) > 3) out.push('wider than 3 to one side'); if (max[1] > 6) out.push('higher than 6'); if (min[1] < -1.5) out.push('deeper than 1.5 in the ground'); if (min[1] > .1) out.push('hangs in the air');
    if (!num(f.tall) || f.tall < max[1] - .3 || f.tall > max[1] + 1) out.push(`tall is where the name hangs: about ${(max[1] + .2).toFixed(1)}`); return out;
  }
  return {COLORS, mesh, triangles, size, project, render, paint, faults};
})();
if (typeof module !== 'undefined') module.exports = Figure;
