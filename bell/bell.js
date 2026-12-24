'use strict';
/* The Bell-ringer: which versions he knows, the prank, the receipt, his belfry and himself. */

/* data/<ver>.xml and data/<ver>.txt are the parts of docs/changes.xml and CHANGES for one version,
   cut unchanged from the commits named here (freeunitorg/freeunit). */
const TAG = 'b8796ec7f3f4049a14469d75fccdbf42de347487';   /* tag 1.37.3 */
const PR = '15068e592786ddc472c738988d6cf870b9644ab7';    /* head of PR 1138 */
const SAMPLES = {
  '1.37.4': {ver: '1.37.4', commit: PR},
  '1.37.3': {ver: '1.37.3', commit: TAG},
  '1.37.2': {ver: '1.37.2', commit: TAG},
  '1.37.1': {ver: '1.37.1', commit: TAG},
  '1.37.0': {ver: '1.37.0', commit: TAG},
  prank: {ver: '1.37.3', commit: TAG}
};

/* "Changeling's prank": an entry lost from CHANGES, one word changed in another, and a wrong date. */
function prank(changes) {
  const edit = (t, from, to) => { const n = t.replace(from, to); if (n === t) throw new Error('the prank found nothing to change'); return n; };
  let t = edit(changes, / {4}\*\) Security: the timer code [\s\S]*?\n\n(?= {4}\*\))/, '');
  t = edit(t, 'still gets 502.', 'still gets 503.');
  return edit(t, '27 Nov 2026', '17 Nov 2026');
}

/* The receipt: the same inputs give the same number on every machine. Time and browser are not in it. */
async function receipt(wasm, xml, changes, result) {
  const hex = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(x => x.toString(16).padStart(2, '0')).join('');
  const verdict = result.error ? {error: result.error} :
    {version: result.ver, header: result.header, spacing: result.spacing, entries: result.items.map(i => [i.xml, i.file, i.state].join(' '))};
  const body = {format: 'fu-changes/1', check: await hex(wasm), xml: await hex(xml), changes: await hex(changes), verdict};
  return {number: (await hex(new TextEncoder().encode(JSON.stringify(body)))).slice(0, 16), body};
}

/* The belfry stands on the free snow in front of the shared memory yard. */
const BELFRY = [3.2, 0, 7.5], ROPE_AT = [3.25, 0, 9.3], NEST = [3.2, .36, 7.4];
const CANDLES = 116;   /* the largest release so far, 1.37.0; more entries share the last candle */

function bellTown(world) {
  const T = THREE, {scene, Mesher, C, actor, person, halo, solid, matStatic, matGlass} = world.kit;
  const [bx, , bz] = BELFRY, m = new Mesher();
  m.box(2.6, .18, 2.6, C.stone, bx, .09, bz, {b: .05});
  m.box(1.9, .2, 1.9, C.stone2, bx, .27, bz, {b: .04});
  for (const x of [-.6, .6]) for (const z of [-.6, .6]) m.box(.16, 3.05, .16, C.wood3, bx + x, 1.87, bz + z, {b: .03});
  for (const z of [-.6, .6]) m.box(1.55, .16, .18, C.wood, bx, 3.34, bz + z, {b: .03});
  m.box(.18, .18, 1.35, C.wood, bx, 3.32, bz, {b: .03});
  m.cone(1.45, .85, 4, C.copper, bx, 3.85, bz, {ry: Math.PI / 4});
  m.cone(1.12, .66, 4, C.snow, bx, 4.04, bz, {ry: Math.PI / 4});
  m.ball(.12, C.gold, bx, 4.44, bz);
  scene.add(solid(m.build(matStatic)));

  /* the bell hangs on a pivot under the beam: it swings or tilts */
  const bell = new T.Group(), b = new Mesher();
  b.cyl(.05, .05, .3, 6, C.iron, 0, -.12, 0);
  b.ball(.2, C.gold, 0, -.34, 0, {sy: .8}, 1);
  b.cyl(.2, .34, .42, 12, C.gold, 0, -.55, 0);
  b.cyl(.34, .48, .16, 12, C.gold, 0, -.83, 0);
  b.torus(.46, .04, C.copper2, 0, -.91, 0, {rx: Math.PI / 2});
  b.ball(.11, C.iron, 0, -.99, 0);
  bell.add(solid(b.build(matStatic))); bell.position.set(bx, 3.26, bz); bell.scale.setScalar(1.1); scene.add(bell);

  const rope = new T.Mesh(new T.CylinderGeometry(.05, .05, 1, 6), new T.MeshLambertMaterial({color: C.red})); scene.add(rope);
  const up = new T.Vector3(0, 1, 0), from = new T.Vector3(), to = new T.Vector3();

  /* one candle for each checked entry: the outer step first, then the inner one */
  const spots = [];
  const ring = (half, y, n) => {
    for (let i = 0; i < n; i++) {
      const s = (i / n * 4 + 1) % 4, side = Math.floor(s), f = (s - side) * 2 - 1;
      const [x, z] = [[f, -1], [1, f], [-f, 1], [-1, -f]][side];
      spots.push([bx + x * half, y, bz + z * half]);
    }
  };
  ring(1.19, .18, 64); ring(.85, .37, CANDLES - 64);
  const wax = new T.InstancedMesh(new T.CylinderGeometry(.052, .06, .24, 6), new T.MeshBasicMaterial(), CANDLES);
  const flame = new T.InstancedMesh(new T.ConeGeometry(.078, .23, 6), new T.MeshBasicMaterial(), CANDLES);
  const at = new T.Matrix4(), size = new T.Vector3(), q = new T.Quaternion(), colour = new T.Color();
  wax.frustumCulled = flame.frustumCulled = false; scene.add(wax, flame);
  const glow = halo(0xffc45a, 5, 0); glow.position.set(bx, .7, bz); scene.add(glow);

  let ringer = null;
  actor('bellman', (mm, l, body, mat) => {
    person(mm, 0x2e6150, C.red, false);
    mm.box(.46, .3, .12, C.cream, 0, 1.08, .28, {b: .05}); mm.box(.3, .2, .1, C.cream, 0, .9, .29, {b: .05});   /* the beard */
    mm.cone(.34, .42, 8, C.red, 0, 1.92, -.02); mm.ball(.1, C.white, 0, 2.17, -.02);
    mm.box(.72, .12, .64, C.white, 0, 1.68, -.01, {b: .05});
    const arms = new T.Group(), a = new Mesher(), lids = new Mesher();
    for (const s of [-.45, .45]) { a.box(.17, .5, .22, 0x2e6150, s, -.24, 0); a.box(.18, .17, .2, C.skin, s, -.55, 0); }
    arms.add(a.build(mat)); arms.position.set(0, 1, 0); body.add(arms);
    for (const s of [-.13, .13]) { lids.box(.13, .15, .03, C.skin, s, 1.34, .31, {b: .01}); lids.box(.13, .03, .02, C.dark, s, 1.3, .33, {b: .005}); }
    const eyes = lids.build(matGlass); body.add(eyes);
    ringer = {arms, eyes, body};
    return {};
  }, {blob: 1.2, scale: 1.12});

  const zed = document.createElement('canvas'); zed.width = zed.height = 64;
  const pen = zed.getContext('2d'); pen.font = '700 54px sans-serif'; pen.textAlign = 'center'; pen.fillStyle = '#fff'; pen.strokeStyle = '#17403c'; pen.lineWidth = 6;
  pen.strokeText('z', 32, 48); pen.fillText('z', 32, 48);
  const map = new T.CanvasTexture(zed);
  const zs = [0, 1, 2].map(() => { const s = new T.Sprite(new T.SpriteMaterial({map, transparent: true, depthWrite: false})); scene.add(s); return s; });

  return {
    entity: () => ({p: NEST.slice(), v: 1, ry: 1.2, on: null, k: 0, hop: 0, glow: 0}),
    /* v: {mood: doze|walk|count|stop|ring|silent, t: seconds in this mood, n: candles lit, bad: Set of candle numbers} */
    draw(clock, v, e, calm) {
      const dozing = v.mood === 'doze', ringing = v.mood === 'ring', wrong = v.bad.size > 0;
      const swing = ringing && !calm ? Math.sin(v.t * 5.2) * .55 * Math.max(.12, 1 - v.t / 6) : 0;
      bell.rotation.x = swing + (wrong ? .55 : 0);
      ringer.eyes.visible = dozing;
      ringer.body.rotation.x = dozing ? -.16 : 0;
      ringer.body.rotation.z = dozing ? .16 : v.mood === 'stop' && !calm ? Math.sin(v.t * 9) * .09 * Math.max(0, 1 - v.t / 1.6) : 0;
      ringer.body.position.y = dozing ? -.2 + (calm ? 0 : Math.sin(clock * 1.6) * .025) : 0;
      ringer.arms.rotation.x = dozing ? -.35 : ringing ? -1.6 - swing * 1.1 : v.mood === 'count' ? -1.1 - (calm ? 0 : Math.sin(v.t * 8) * .25) : -.3;
      /* the rope: from the bell to his hands when he holds it, else it hangs down */
      from.set(bx, 3.26 - Math.cos(bell.rotation.x) * 1.04, bz - Math.sin(bell.rotation.x) * 1.04);
      if (ringing || v.mood === 'silent' || v.mood === 'count' || v.mood === 'stop') to.set(e.p[0] + .57, (ringing ? 1.6 + swing * .45 : 1.05) + e.hop, e.p[2] - .32); else to.set(bx + .1, 1.5, bz + .6);
      rope.position.copy(from).add(to).multiplyScalar(.5);
      size.copy(to).sub(from); rope.scale.set(1, size.length(), 1); rope.quaternion.setFromUnitVectors(up, size.normalize());
      for (let i = 0; i < CANDLES; i++) {
        const lit = i < v.n, red = v.bad.has(i), [x, y, z] = spots[i], f = calm ? 1 : .9 + .12 * Math.sin(clock * 9 + i);
        at.compose(from.set(x, y + .12, z), q.identity(), size.setScalar(lit ? 1 : 0)); wax.setMatrixAt(i, at);
        wax.setColorAt(i, colour.set(red ? 0xd8402c : 0xfff1d6));
        at.compose(from.set(x, y + (red ? .45 : .37), z), q, size.set(1, f, 1).multiplyScalar(lit ? (red ? 1.7 : 1) : 0)); flame.setMatrixAt(i, at);
        flame.setColorAt(i, colour.set(red ? 0xff3b1f : 0xffc13a));
      }
      for (const mesh of [wax, flame]) { mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true; }
      glow.material.opacity = wrong ? .1 : Math.min(.55, v.n / 40);
      zs.forEach((s, i) => {
        const f = ((calm ? i / 3 : clock * .3 + i / 3) % 1);
        s.visible = dozing; s.position.set(bx + .5 + f * .8, 1.7 + f * 1.5, bz + .9); s.scale.setScalar(.25 + f * .4); s.material.opacity = 1 - f * f;
      });
    }
  };
}
if (typeof module !== 'undefined') module.exports = {SAMPLES, prank, receipt, BELFRY, CANDLES};
