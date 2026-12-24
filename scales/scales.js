'use strict';
/* The Weighmaster: the runs he offers, the prank, the receipt, and his scales in the town. */

/* primary and limit: PRIMARY and NULL_LIMIT_PCT of the job's job.txt. Files: results.tsv of the run, unchanged. */
const SAMPLES = {
  fpm: {file: 'data/fpm.tsv', primary: 's_instructions', limit: 5, date: '2026-10-15', machine: 'x86 server',
    name: 'FreeUnit against nginx + PHP-FPM, Drupal front page', a: 'FreeUnit, development version', b: 'nginx + PHP-FPM'},
  release: {file: 'data/release.tsv', primary: 's_instructions', limit: 5, date: '2026-10-10', machine: 'x86 server',
    name: 'FreeUnit 1.37.0 against the development version, Drupal front page', a: 'FreeUnit 1.37.0', b: 'FreeUnit, development version'},
  noisy: {file: 'data/noisy.tsv', primary: 'server_us', limit: 5, date: '2026-10-18', machine: 'ARM (aarch64) machine',
    name: 'FreeUnit against nginx + PHP-FPM, Drupal page for a signed-in user', a: 'FreeUnit, development version', b: 'nginx + PHP-FPM'},
  arm: {file: 'data/arm.tsv', primary: 'server_us', limit: 5, date: '2026-10-20', machine: 'ARM (aarch64) machine',
    name: 'FreeUnit 1.37.0 against a newer commit, plain PHP page', a: 'FreeUnit 1.37.0', b: 'FreeUnit, a newer commit'},
  prank: {from: 'release', name: "The Changeling's prank"}
};

/* The prank: in the honest no-claim run "release", two results of B (block 0, the first two B cells) are made 10 % cheaper. */
function sweeten(tsv) {
  let left = 2;
  return tsv.split('\n').map(line => {
    const p = line.split('\t');
    if (left && p[1] === 'ab' && p[2] === 'B' && p[5] === '0' && p[7] === 's_instructions') { left--; p[8] = (p[8] * .9).toFixed(4); }
    return p.join('\t');
  }).join('\n');
}

/* The receipt: the same inputs give the same number on every machine. Time and browser are not in it. */
async function receipt(wasm, tsv, primary, limit, out) {
  const hex = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(x => x.toString(16).padStart(2, '0')).join('');
  const body = {format: 'fu-scales/1', check: await hex(wasm), input: await hex(tsv), primary, limit: String(limit),
    verdicts: out.results.map(r => [r.phase, r.cell, r.metric, r.verdict, r.s.a, r.s.b, r.s.d, r.s.ci, r.s.band, r.cells_agree + '/' + r.cells_total].join(' ')),
    sizes: out.sizes.map(s => s.line)};
  return {number: (await hex(new TextEncoder().encode(JSON.stringify(body)))).slice(0, 16), body};
}

/* ---------------- the scene ---------------- */
/* where the scales stand: the free front edge of the island, with a small timber store of their own */
const SPOT = [8, 0, 11.8], TURN = .5;
const STAGES = {walk: 2.4, load: 1.6, null: 5.5, swap: 1.8, ab: 6};

/* Angles of the needle in radians; positive leans to the right pan (B), which then goes down.
   The picture is scaled to the band: the band always has the same width on the dial. */
function lean(r) {
  if (!r || r.delta_pct === null || r.null_band_pct === null) return {band: 0, at: 0, noisy: false};
  const noisy = r.verdict === 'NOISY', unit = noisy ? .5 : .24, band = r.null_band_pct;
  const at = band ? r.delta_pct / band * unit : Math.sign(r.delta_pct) * .62;
  /* outside the band and still no claim: the pairs disagree, so the needle never settles */
  const shaky = noisy || (r.verdict === 'NO CLAIM' && Math.abs(r.delta_pct) > band);
  return {band: unit, at: Math.max(-.62, Math.min(.62, at)), noisy, shaky};
}
/* one cell's result of the null phase and of the ab phase, either may be missing */
function plan(nul, ab, only) {
  const p = {nul: lean(nul), ab: lean(ab), only,
    nulBad: !!nul && (nul.verdict === 'INVALID' || nul.verdict === 'NO DATA'),
    abBad: !ab || ab.verdict === 'INVALID' || ab.verdict === 'NO DATA' || ab.delta_pct === null};
  const stages = [['walk', STAGES.walk], ['load', STAGES.load], ['null', nul ? STAGES.null : 0]];
  if (!only) stages.push(['swap', STAGES.swap], ['ab', STAGES.ab]);
  p.stages = stages; p.length = stages.reduce((n, s) => n + s[1], 0);
  return p;
}
function stageAt(p, t) {
  for (const [name, len] of p.stages) { if (t < len) return [name, t / len, t]; t -= len; }
  const [name, len] = p.stages[p.stages.length - 1];
  return [name, 1, len];
}

function buildScales(world) {
  const T3 = THREE, {scene, Mesher, C, person, halo, solid, matStatic} = world.kit;
  const root = new T3.Group(); root.position.set(...SPOT); root.rotation.y = TURN; scene.add(root);
  const mesh = (parent, draw, x = 0, y = 0, z = 0) => { const m = new Mesher(); draw(m); const o = solid(m.build(matStatic)); o.position.set(x, y, z); parent.add(o); return o; };
  const H = 3.5, ARM = 2.15, DROP = 1.95;

  mesh(root, m => {                                           /* deck, foot, post */
    m.box(6.4, .2, 3, C.wood2, 0, .12, 0, {b: .05});
    for (let x = -2.8; x <= 2.8; x += .8) m.box(.7, .06, 2.9, C.wood, x, .24, 0, {b: .02});
    m.cyl(.5, .7, .4, 8, C.stone, 0, .45, 0);
    m.box(.24, H - .4, .24, C.iron, 0, H / 2 + .2, -.16, {b: .04});
    m.box(.5, .18, .5, C.copper, 0, H - .25, -.16, {b: .04});
  });
  mesh(root, m => {                                           /* the dial behind the needle */
    m.geo(new T3.CircleGeometry(1.75, 30, .5, Math.PI - 1), C.cream, 0, H, -.27);
    m.geo(new T3.RingGeometry(1.75, 1.86, 30, 1, .5, Math.PI - 1), C.copper, 0, H, -.26);
    m.box(.05, .26, .03, C.dark, 0, H + 1.6, -.25, {b: .01});
  });
  const bandMat = new T3.MeshBasicMaterial({color: 0x17c7a8, transparent: true, opacity: 0, depthWrite: false});
  const band = new T3.Mesh(new T3.RingGeometry(.4, 1.72, 20, 1, 1.4, .3), bandMat);
  band.position.set(0, H, -.24); root.add(band);
  let bandHalf = -1;
  const setBand = (half, noisy) => {
    bandMat.color.setHex(noisy ? 0xe8742c : 0x17c7a8);
    if (half === bandHalf) return;
    bandHalf = half; band.geometry.dispose();
    band.geometry = new T3.RingGeometry(.4, 1.72, 24, 1, Math.PI / 2 - Math.max(.01, half), 2 * Math.max(.01, half));
  };

  const beam = new T3.Group(); beam.position.set(0, H, 0); root.add(beam);
  mesh(beam, m => {
    m.box(ARM * 2 + .2, .16, .16, C.copper, 0, 0, 0, {b: .04});
    m.cyl(.18, .18, .3, 10, C.gold, 0, 0, 0, {rx: Math.PI / 2});
    m.box(.08, 1.5, .05, C.red, 0, .75, .1, {b: .01});        /* the needle */
    m.cone(.13, .28, 4, C.red, 0, 1.6, .1);
    for (const s of [-ARM, ARM]) m.ball(.13, C.gold, s, 0, 0);
  });
  const pans = [-1, 1].map(side => {
    const g = new T3.Group(); root.add(g);
    mesh(g, m => {
      for (const [x, z] of [[-.72, 0], [.72, 0]]) {
        const len = Math.hypot(x, DROP);
        m.box(.05, len, .05, C.iron, x / 2, -DROP / 2, z, {rz: Math.atan2(x, DROP), b: .01});
      }
      m.cyl(.95, .8, .16, 14, C.copper2, 0, -DROP, 0);
      m.cyl(.98, .98, .05, 14, C.gold, 0, -DROP + .1, 0);
    });
    return g;
  });
  /* a load: a bundle of sawn timber, green for A, red for B */
  const load = (band) => {
    const g = new T3.Group();
    mesh(g, m => {
      for (const [x, y] of [[-.34, .17], [0, .17], [.34, .17], [-.17, .47], [.17, .47], [0, .77]]) {
        m.cyl(.16, .16, 1.05, 9, C.wood, x, y, 0, {rx: Math.PI / 2});
        m.cyl(.12, .12, 1.07, 9, C.pale, x, y, 0, {rx: Math.PI / 2});
      }
      m.box(1.08, .12, .12, band, 0, .34, .48, {b: .02}); m.box(.3, .12, .12, band, 0, .77, .5, {b: .02});
    });
    root.add(g); return g;
  };
  const loadA = load(C.green), loadCopy = load(C.green), loadB = load(C.red);

  /* the Weighmaster: an old man with a white beard, a long coat and a tally stick */
  const man = new T3.Group(); scene.add(man);
  const figure = new T3.Group(); figure.scale.setScalar(1.3); man.add(figure);
  mesh(figure, m => {
    person(m, 0x6b4a2f, 0x2c3a52, true);
    m.box(.8, .34, .56, 0x6b4a2f, 0, .34, 0, {b: .08});        /* the long coat */
    m.box(.5, .36, .2, C.white, 0, 1.0, .27, {b: .09});        /* beard */
    m.box(.26, .24, .16, C.white, 0, .78, .3, {b: .07});
    m.box(.34, .08, .1, C.white, 0, 1.14, .33, {b: .03});      /* moustache */
    for (const s of [-.32, .32]) m.box(.1, .3, .4, C.snow2, s, 1.36, -.04, {b: .04});
    for (const s of [-.21, .21]) m.box(.17, .05, .03, C.iron, s * .62, 1.43, .3, {b: .01});
    m.box(.5, .07, .26, 0x2c3a52, 0, 1.55, .34);
    m.box(.17, .52, .22, 0x6b4a2f, -.47, .72, 0, {rz: -.2});
    m.box(.08, 1.55, .08, C.wood3, -.62, .78, .12, {b: .02});  /* stick */
  });
  const arm = new T3.Group(); arm.position.set(.47 * 1, .92, .02); figure.add(arm);
  mesh(arm, m => { m.box(.18, .22, .5, 0x6b4a2f, 0, 0, .2); m.box(.18, .18, .16, C.skin, 0, 0, .5); m.box(.3, .4, .05, C.pale, 0, .06, .6, {b: .01}); });
  const glow = halo(0xffc45a, 3.2, .35); glow.position.y = 1.6; man.add(glow);
  mesh(root, m => { m.cyl(.07, .09, 2.2, 8, C.iron, -3, 1.2, -1.1); m.box(.36, .1, .36, C.copper, -3, 2.66, -1.1); });
  const lantern = halo(0xffd27a, 3.4, .85); lantern.position.set(-3, 2.45, -1.1); root.add(lantern);

  mesh(root, m => {                                           /* the timber store behind */
    for (const [n, y] of [[5, .24], [4, .68], [3, 1.12]]) for (let i = 0; i < n; i++) {
      const x = 4.4 + (i - (n - 1) / 2) * .5;
      m.cyl(.24, .24, 1.7, 9, C.wood2, x, y, -1.7, {rx: Math.PI / 2});
      m.cyl(.18, .18, 1.72, 9, C.pale, x, y, -1.7, {rx: Math.PI / 2});
    }
    m.box(1.5, .14, .5, C.snow, 4.4, 1.4, -1.7, {b: .06});
  });
  root.updateMatrixWorld(true);
  const wp = (x, y, z) => new T3.Vector3(x, y, z).applyMatrix4(root.matrixWorld).toArray();
  const stand = wp(3.55, 0, .9), store = wp(4.6, 0, -.3);
  const ease = q => q < .5 ? 2 * q * q : 1 - 2 * (1 - q) * (1 - q);
  const rest = x => [x, H - DROP + .2, 0];

  /* draws the moment t of a plan; without a plan he waits at the timber store with empty pans */
  function draw(p, t, clock) {
    let angle = 0, half = 0, noisy = false, shake = 0, walk = 1, nod = 0, stage = 'idle';
    let a = 0, copy = 0, b = 0;                     /* how far each load is onto its pan */
    if (p) {
      const [name, q, secs] = stageAt(p, t); stage = name;
      if (name === 'walk') walk = q;
      const swing = (target, secs, shaky) => {
        const free = Math.exp(-secs * .75) * Math.sin(secs * 4.2) * .34;
        const k = Math.min(1, secs / 1.6);
        return target * k + (p.stages ? free : 0) + (shaky ? (Math.sin(secs * 11) + Math.sin(secs * 7.3)) * .035 : 0);
      };
      if (name === 'load') { a = copy = ease(q); if (p.nulBad) copy = 0; nod = Math.sin(q * Math.PI); }
      if (name === 'null') {
        a = 1; copy = p.nulBad ? 0 : 1;
        if (!p.nulBad) { angle = swing(p.nul.at, secs, p.nul.shaky); half = p.nul.band; noisy = p.nul.noisy; }
        else shake = Math.sin(secs * 7) * Math.max(0, 1 - secs / 3);
      }
      if (name === 'swap') {
        a = 1; copy = p.nulBad ? 0 : 1 - ease(Math.min(1, q * 2)); b = p.abBad ? 0 : ease(Math.max(0, q * 2 - 1));
        angle = p.nulBad ? 0 : p.nul.at * (1 - q); half = p.nul.band; noisy = p.nul.noisy; nod = Math.sin(q * Math.PI);
      }
      if (name === 'ab') {
        a = 1; b = p.abBad ? 0 : 1; half = p.abBad ? 0 : p.ab.band; noisy = p.ab.noisy;
        if (!p.abBad) angle = swing(p.ab.at, secs, p.ab.shaky);
        else shake = Math.sin(secs * 7) * Math.max(0, 1 - secs / 4);
      }
      if (p.only && t >= p.length) { a = 1; copy = p.nulBad ? 0 : 1; }
    }
    beam.rotation.z = -angle;
    pans.forEach((g, i) => { const s = i ? 1 : -1; g.position.set(s * ARM * Math.cos(angle), H - s * ARM * Math.sin(angle), 0); });
    setBand(half, noisy); bandMat.opacity = half ? .55 + .15 * Math.sin(clock * 3) : 0;
    const on = (obj, q, side, home) => {               /* from its place on the deck to the pan */
      const to = [pans[side].position.x, pans[side].position.y - DROP + .12, 0], e = q;
      obj.position.set(home[0] + (to[0] - home[0]) * e, home[1] + (to[1] - home[1]) * e + Math.sin(e * Math.PI) * .9, home[2] + (to[2] - home[2]) * e);
      obj.scale.setScalar(e > 0 ? 1 : .8);
    };
    on(loadA, a, 0, [-2.7, .28, 1.05]); on(loadCopy, copy, 1, [1.2, .28, 1.15]); on(loadB, b, 1, [2.55, .28, 1.15]);
    /* the Weighmaster: from the woodpile to his place */
    const w = ease(walk), x = store[0] + (stand[0] - store[0]) * w, z = store[2] + (stand[2] - store[2]) * w;
    man.position.set(x, walk < 1 ? Math.abs(Math.sin(w * 14)) * .14 : .06, z);
    figure.rotation.y = walk < 1 && walk > 0 ? Math.atan2(stand[0] - store[0], stand[2] - store[2]) : TURN - .35 + shake * .5;
    arm.rotation.x = .25 - nod * 1.1;
    return stage;
  }
  draw(null, 0, 0);
  return {
    draw,
    points: () => ({
      left: wp(pans[0].position.x, pans[0].position.y - DROP - .35, .9), right: wp(pans[1].position.x, pans[1].position.y - DROP - .35, .9),
      board: wp(0, H + 2.35, 0), man: [man.position.x, man.position.y + 2.9, man.position.z]
    }),
    centre: wp(.25, 0, .2)
  };
}
if (typeof module !== 'undefined') module.exports = {SAMPLES, sweeten, receipt};
