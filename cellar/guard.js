'use strict';
/* The Cellar guard: the figure, the hatch in the snow and the walk of one sack. Drawing only. */
const HOUSE = [4.3, 0, 20];   /* an islet of its own before the island: no tree or roof hides the guard */

function cellarTown(world) {
  const T = THREE, {scene, Mesher, C, actor, person, halo, solid, matStatic, matGlass} = world.kit;
  const [hx, , hz] = HOUSE, at = (x, y, z) => new T.Vector3(hx + x, y, hz + z);
  const lambert = color => new T.MeshLambertMaterial({color});
  const box = (w, h, d, mat) => { const m = new T.Mesh(new T.BoxGeometry(w, h, d), mat); m.castShadow = true; return m; };

  /* ---- the storehouse: a stone mouth in a snow mound, two doors that slope towards the viewer ---- */
  const s = new Mesher(), dark = new Mesher(), PI = Math.PI;
  for (let i = -4; i <= 4; i++) for (let j = -3; j <= 3; j++) {
    const r = Math.hypot(i / 4.3, j / 3.1);
    if (r > 1.08) continue;
    const x = hx + i, z = hz + j * .95 + .2, low = .7 + (1 - r) * 1.6 + ((i * 7 + j * 13 + 99) % 5) * .12;
    s.box(1.02, .5, 1.02, (i + j) % 3 ? C.snow : C.snow2, x, -.25 - ((i * 5 + j * 3 + 40) % 4) * .012, z, {b: .08});
    s.box(1.0, low, 1.0, r > .6 ? C.soil : C.stone2, x, -.5 - low / 2, z, {b: .1});
  }
  /* planks to the town */
  for (let z = 15.4; z < 17.4; z += .46) s.box(1.5, .14, .38, C.wood2, hx - .1, -.08, z, {b: .04});
  s.ball(.9, C.snow, hx - 1.3, .35, hz - 1.75, {sy: .9}, 1); s.ball(.6, C.snow, hx - 2.3, .15, hz - 1.45, {sy: .8}, 1); s.ball(.55, C.snow2, hx - .35, .15, hz - 1.55, {sy: .8}, 1);
  for (const x of [-2.28, -.32]) { s.box(.26, .42, 1.5, C.stone, hx + x, .24, hz - .25, {b: .06}); s.box(.3, .12, 1.54, C.snow, hx + x, .5, hz - .25, {b: .05}); }
  s.box(2.2, 1.0, .28, C.stone2, hx - 1.3, .52, hz - .95);
  s.box(2.3, .16, .34, C.snow, hx - 1.3, 1.08, hz - .95, {b: .07});
  dark.box(1.7, .1, 1.3, 0x10161c, hx - 1.3, .12, hz - .22);
  /* the bench for the lines that pass, and a peg rail for the ones put aside */
  s.box(1.0, .1, .7, C.wood, hx + 1.35, .5, hz + .85); for (const x of [.95, 1.75]) s.box(.1, .5, .55, C.wood3, hx + x, .25, hz + .85);
  scene.add(solid(s.build(matStatic)), dark.build(matGlass));
  const doors = [-1, 1].map(side => {
    const g = new T.Group(), leaf = new T.Group(), m = new Mesher();
    m.box(.86, .1, 1.42, C.wood, -side * .43, 0, 0, {b: .03});
    for (const z of [-.45, .45]) m.box(.78, .05, .12, C.iron, -side * .43, .07, z, {b: .01});
    m.box(.1, .09, .26, C.gold, -side * .76, .08, 0, {b: .02});
    m.box(.8, .07, .12, C.snow, -side * .43, .07, -.66, {b: .03});
    leaf.add(solid(m.build(matStatic))); g.add(leaf);
    g.position.set(hx - 1.3 + side * .86, .6, hz - .2); g.rotation.x = .42; scene.add(g);
    return {g: leaf, side};
  });

  /* ---- the guard: sheepskin coat, fur hat, a key on the belt and a lantern on a short staff ---- */
  let arm, keyHalo;
  const man = actor('cellar', (m, l, body) => {
    person(m, 0x6b4a2f, 0x3b2d24, false);
    m.box(.8, .2, .66, C.cream, 0, 1.02, 0, {b: .09}); m.box(.7, .26, .62, 0x3b2d24, 0, 1.82, -.01, {b: .1});
    m.box(.5, .3, .12, 0xd8d3c8, 0, 1.08, .27, {b: .05});                              /* the beard */
    m.box(.17, .52, .22, 0x6b4a2f, -.47, .72, .04, {rz: -.25});
    m.torus(.13, .045, C.gold, -.2, .55, .32); m.box(.08, .36, .07, C.gold, -.2, .26, .33, {b: .01});
    for (const y of [.13, .24]) m.box(.14, .06, .07, C.gold, -.13, y, .33, {b: .01});   /* the key stays on the belt */
    arm = new T.Group();
    const a = new Mesher(), g = new Mesher();
    a.box(.18, .2, .55, 0x6b4a2f, 0, 0, .22); a.box(.19, .19, .18, C.skin, 0, 0, .55);
    a.box(.05, .26, .05, C.iron, 0, -.18, .58, {b: .01}); a.box(.34, .06, .34, C.iron, 0, -.3, .58, {b: .02}); a.box(.34, .07, .34, C.iron, 0, -.68, .58, {b: .02});
    for (const x of [-.13, .13]) for (const z of [-.13, .13]) a.box(.035, .34, .035, C.iron, x, -.49, .58 + z, {b: .005});
    g.box(.22, .3, .22, 0xffd873, 0, -.49, .58, {b: .05});
    arm.add(a.build(matStatic), g.build(matGlass));
    const glow = halo(0xffc45a, 1.7, .75); glow.position.set(0, -.49, .58); arm.add(glow);
    arm.position.set(.47, .98, .02); body.add(arm);
    keyHalo = halo(0xffe08a, .9, 0); keyHalo.position.set(-.17, .33, .4); body.add(keyHalo);
  }, {blob: 1.3, scale: 1.2, halo: 0xffc45a, haloSize: .1});

  /* ---- the sack ---- */
  const sack = new T.Group();
  {
    const m = new Mesher(), r = new Mesher();
    m.ball(.42, 0xb99a6b, 0, .34, 0, {sy: .95}, 1); m.cyl(.13, .26, .3, 8, 0xb99a6b, 0, .74, 0); m.cyl(.19, .13, .16, 8, 0xc8ab7d, 0, .93, 0);
    r.torus(.14, .04, C.red, 0, .84, 0, {rx: PI / 2});
    sack.add(solid(m.build(matStatic)), r.build(matStatic)); scene.add(sack);
  }

  /* ---- the lines of the text: small cards ---- */
  const paper = lambert(0xfff6df), bad = lambert(0xffd2c4), ink = lambert(0x5a6272), red = lambert(0xc9362f);
  const pool = [];
  function card() {
    const g = new T.Group(), sheet = box(.6, .42, .04, paper), ribbon = new T.Group();
    g.add(sheet);
    for (const [y, w] of [[.1, .44], [0, .36], [-.1, .4]]) { const l = box(w, .035, .02, ink); l.position.set((w - .44) / 2, y, .03); g.add(l); }
    const a = box(.11, .46, .03, red), b = box(.2, .11, .05, red), c = box(.2, .11, .05, red);
    a.position.set(.14, 0, .045); b.position.set(.06, .24, .045); c.position.set(.22, .24, .045); b.rotation.z = -.5; c.rotation.z = .5;
    ribbon.add(a, b, c); g.add(ribbon); scene.add(g);
    return {g, sheet, ribbon};
  }

  const SACK0 = at(2.3, 0, .9), LANTERN = at(.3, 2.25, .9), GUARD = at(.35, 0, 0);
  const pile = i => at(1.35, .57 + i * .045, .85);
  const aside = i => at(-2.25 + (i % 6) * .68, .42 + Math.floor(i / 6) * .5, 1.55 - Math.floor(i / 6) * .28);
  const smooth = p => p < 0 ? 0 : p > 1 ? 1 : p * p * (3 - 2 * p);
  const mix = (a, b, p, high = 0) => { const v = a.clone().lerp(b, p); v.y += Math.sin(p * Math.PI) * high; return v; };
  const INTRO = 2, OUTRO = 3.2;
  let lines = [], per = 1;

  return {
    INTRO,
    /* list: one flag per card, true for a bad line. null: an empty scene. Returns the length of the walk in seconds. */
    load(list) {
      lines = list || [];
      per = lines.length ? Math.max(.55, Math.min(2.2, 13 / lines.length)) : 1;
      while (pool.length < lines.length) pool.push(card());
      let n = 0;
      lines.forEach((l, i) => { pool[i].slot = l ? n++ : i - n; pool[i].sheet.material = l ? bad : paper; });
      return lines.length ? Math.max(10, INTRO + per * lines.length + OUTRO) : 0;
    },
    per: () => per,
    /* The whole picture from the time alone. t < 0: nothing has been brought yet. end: the finished picture. */
    draw(t, clock, calm, clean) {
      const count = lines.length, total = INTRO + per * count, live = t >= 0 && count;
      const k = live ? Math.max(0, Math.min(count, (t - INTRO) / per)) : 0, i = Math.min(count - 1, Math.floor(k)), f = k >= count ? 1 : k - i;
      const inWork = live && t > INTRO && k < count, end = live ? smooth((t - total) / OUTRO) : 0;
      /* the sack comes, and at the end a clean one goes down; one with finds stays with the guard */
      const come = smooth(live ? t / INTRO : 1);
      sack.visible = true; sack.scale.setScalar(1);
      sack.position.copy(mix(at(4.6, 0, 1.3), SACK0, come, come < 1 ? .8 : 0));
      if (live && clean && end > .35) {
        const q = smooth((end - .35) / .5);
        sack.position.copy(mix(SACK0, at(-1.3, .25, -.2), q, 2.2)); sack.scale.setScalar(1 - .45 * q);
        sack.visible = end < .9;
      }
      const open = live && clean ? smooth(end / .3) * (1 - smooth((end - .88) / .12)) : 0;
      for (const d of doors) d.g.rotation.z = d.side * open * 1.5;
      keyHalo.material.opacity = live && clean && end > 0 && end < .5 ? Math.sin(end / .5 * PI) : 0;

      man.g.position.copy(GUARD); man.blob.position.set(GUARD.x, .1, GUARD.z); man.g.position.y = .06;
      man.g.rotation.y = .25 - (live && clean && end > 0 ? smooth(end / .2) * 1.1 : 0);
      /* the lantern goes up to the line and comes down again */
      const lift = inWork ? Math.sin(Math.min(1, f / .8) * PI) : 0;
      arm.rotation.x = -.25 - lift * .9 + (calm || inWork ? 0 : Math.sin(clock * 1.3) * .04);
      man.body.rotation.z = calm ? 0 : Math.sin(clock * .9) * .012;

      pool.forEach((c, j) => {
        const done = live && j < k - .001 && (j < i || f >= 1), now = inWork && j === i;
        c.g.visible = j < count && (done || now);
        if (!c.g.visible) return;
        const rest = lines[j] ? aside(c.slot) : pile(c.slot);
        let p, flat = 0;
        if (done) { p = rest; flat = lines[j] ? 0 : 1; }
        else if (f < .42) p = mix(SACK0.clone().setY(.9), LANTERN, smooth(f / .42), .5);
        else if (f < .66) p = LANTERN;
        else { const q = smooth((f - .66) / .34); p = mix(LANTERN, rest, q, .5); flat = lines[j] ? 0 : q; }
        c.g.position.copy(p);
        c.g.rotation.set(-flat * PI / 2, done && lines[j] ? (j % 3 - 1) * .08 : .25 * (1 - flat), 0);
        c.g.scale.setScalar(now && f > .3 && f < .7 ? 1.5 : 1);
        c.ribbon.visible = lines[j] && (done || f > .55);
        c.sheet.material = c.ribbon.visible ? bad : paper;
      });
      return {index: live ? Math.max(0, Math.min(count, Math.floor(k + (k % 1 > .6 ? 1 : 0)))) : 0, over: live && t >= total + OUTRO};
    }
  };
}
