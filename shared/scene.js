'use strict';
/*
 * The shipyard in 3D: benches, clouds and letters. See README.md.
 * YardScene(kit, parent): parent is a group whose origin is the middle of the deck at y = 0; the deck itself is the figure of houses/yard.
 * No clock of its own: time comes with draw().
 */
function YardScene(kit, parent) {
  const T3 = THREE, {scene, Mesher, C, halo, solid, matStatic} = kit;
  /* where the benches stand: the front row first, the back row on a step behind it */
  const DECK = .24, STEP = .74, ROWS = [{y: DECK, z: 1.15}, {y: DECK + STEP, z: .22}], APART = 1.85;
  const PLATE = {w: 1.62, h: .53}, GROWN = 1.35;
  /* the sign of a state: its own outline, its own colour and its own tool */
  const SIGNS = {making: '#e8702a', checking: '#2f7fd0', waiting: '#f2b83d', new: '#d6457f'};
  const SHOW = 6, LIFT = 1.5, FLY = 2.2, SPARK = .9, HIGH = 7, WIDE = 5.4, TALL = 2.87;

  function texture(w, h, draw) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'));
    const t = new T3.CanvasTexture(c); t.colorSpace = T3.SRGBColorSpace; t.anisotropy = 4;
    return t;
  }
  function path(g, pts) { g.beginPath(); pts.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x, y)); g.closePath(); }
  function rounded(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

  /* the sign, drawn around (0, 0) in a field of 150 */
  function sign(g, state) {
    g.lineJoin = g.lineCap = 'round';
    g.fillStyle = SIGNS[state]; g.strokeStyle = '#fff'; g.lineWidth = 7;
    if (state === 'making') rounded(g, -60, -60, 120, 120, 14);
    else if (state === 'checking') { g.beginPath(); g.arc(0, 0, 66, 0, Math.PI * 2); }
    else if (state === 'waiting') { g.beginPath(); g.moveTo(-70, 48); g.quadraticCurveTo(-48, 34, -48, -8); g.bezierCurveTo(-48, -82, 48, -82, 48, -8); g.quadraticCurveTo(48, 34, 70, 48); g.closePath(); }
    else path(g, Array.from({length: 10}, (_, k) => { const a = k * Math.PI / 5 - Math.PI / 2, r = k % 2 ? 40 : 73; return [Math.cos(a) * r, Math.sin(a) * r + 4]; }));
    g.fill(); g.stroke();
    g.fillStyle = g.strokeStyle = state === 'waiting' ? '#3a2a10' : '#fff';
    if (state === 'making') {          /* a hammer */
      g.save(); g.rotate(-.7); g.fillRect(-7, -14, 14, 58); rounded(g, -31, -38, 62, 27, 5); g.fill(); g.restore();
    } else if (state === 'checking') { /* a magnifier */
      g.lineWidth = 12; g.beginPath(); g.arc(-9, -9, 25, 0, Math.PI * 2); g.stroke();
      g.lineWidth = 17; g.beginPath(); g.moveTo(11, 11); g.lineTo(34, 34); g.stroke();
    } else if (state === 'waiting') {  /* the clapper and the knob of a bell */
      g.beginPath(); g.arc(0, 62, 13, 0, Math.PI * 2); g.fillStyle = '#f2b83d'; g.fill(); g.lineWidth = 6; g.strokeStyle = '#fff'; g.stroke();
      g.fillStyle = '#3a2a10'; g.fillRect(-34, 22, 68, 9); g.beginPath(); g.arc(0, -54, 8, 0, Math.PI * 2); g.fill();
    }
  }
  function plate(pr) {
    const state = SIGNS[pr.state] ? pr.state : 'new';
    const map = texture(470, 154, g => {
      g.fillStyle = '#1d242e'; rounded(g, 40, 14, 426, 126, 22); g.fill();
      g.lineWidth = 6; g.strokeStyle = '#f6ead2'; g.stroke();
      g.fillStyle = '#fbfdff'; g.font = '900 98px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('#' + pr.n, 301, 82, 300);
      g.translate(76, 77); sign(g, state);
    });
    return new T3.Mesh(new T3.PlaneGeometry(PLATE.w, PLATE.h), new T3.MeshBasicMaterial({map, transparent: true, alphaTest: .05}));
  }

  /* a tiny figure with its tool; pale = its reading is of an older head */
  const tint = new T3.Color(), white = new T3.Color(0xffffff);
  function mini(into, x, y, z, coat, cap, tool, pale) {
    const M = new Mesher();
    const c = hex => tint.set(hex).lerp(white, pale ? .68 : 0).clone();
    M.box(.19, .34, .15, c(coat), x, y + .17, z, {b: .04});
    M.box(.21, .2, .19, c(C.skin), x, y + .44, z, {b: .055});
    M.box(.23, .08, .21, c(cap), x, y + .575, z, {b: .03});
    for (const s of [-.048, .048]) M.box(.032, .05, .02, c(C.dark), x + s, y + .455, z + .098, {b: .005});
    if (tool === 'hammer') {
      M.box(.04, .36, .04, c(C.wood), x - .11, y + .48, z + .1, {rz: .35, b: .008});
      M.box(.19, .1, .1, c(C.iron), x - .175, y + .66, z + .1, {rz: .35, b: .02});
    } else {
      M.torus(.09, .026, c(C.dark), x + .08, y + .57, z + .14);
      M.box(.04, .18, .04, c(C.dark), x + .08, y + .4, z + .14, {b: .008});
    }
    /* larger around its own feet, so that head and tool show above the plate */
    for (let i = 0; i < M.pos.length; i += 3) { into.pos.push(x + (M.pos[i] - x) * GROWN, y + (M.pos[i + 1] - y) * GROWN, z + (M.pos[i + 2] - z) * GROWN); into.nor.push(M.nor[i], M.nor[i + 1], M.nor[i + 2]); into.col.push(M.col[i], M.col[i + 1], M.col[i + 2]); }
  }
  function bench(M, x, y, z) {
    M.box(1.62, .1, .42, C.pale, x, y + .37, z, {b: .03});
    for (const s of [-.7, .7]) M.box(.13, .33, .32, C.wood3, x + s, y + .16, z, {b: .025});
    M.box(1.34, .1, .08, C.wood2, x, y + .14, z - .06, {b: .02});
  }

  const benches = new T3.Group(); parent.add(benches);
  let spots = [];                                        /* {n, x, y, z} of every bench */
  function clear() {
    for (const o of benches.children) {
      o.geometry.dispose();
      if (o.material !== matStatic) { o.material.map.dispose(); o.material.dispose(); }
    }
    benches.clear();
  }
  function set(prs) {
    clear();
    const list = (prs || []).slice(0, 6), M = new Mesher();
    spots = list.map((pr, i) => {
      const row = i < 3 ? 0 : 1, inRow = Math.min(3, list.length - row * 3), x = (i % 3 - (inRow - 1) / 2) * APART, {y, z} = ROWS[row];
      return {n: pr.n, x, y, z};
    });
    if (list.length > 3) {                               /* the step of the back row */
      M.box(5.5, STEP - .1, .96, C.wood2, 0, DECK + (STEP - .1) / 2, .05, {b: .03});
      M.box(5.56, .1, 1.02, C.wood, 0, DECK + STEP - .05, .05, {b: .03});
    }
    list.forEach((pr, i) => {
      const {x, y, z} = spots[i], made = Math.min(2, (pr.made || []).length), read = (pr.read || []).slice(0, 3);
      bench(M, x, y, z);
      for (let k = 0; k < made; k++) mini(M, x - .62 + k * .33, y + .04, z - .34, 0xd9662f, C.brick2, 'hammer', false);
      read.forEach((r, k) => mini(M, x + .0 + k * .32, y + .04, z - .34, C.teal, 0x2c3a52, 'glass', !r.now));
      const p = plate(pr); p.position.set(x, y + .25, z + .28); p.rotation.x = -.24; benches.add(p);
    });
    if (M.pos.length) { const m = solid(M.build(matStatic)); m.castShadow = false; benches.add(m); }   /* the shadow map of the town is not drawn again for us */
    if (cloud.visible) anchor();
  }

  /* ---- the small cloud with the number ---- */
  function cloudMap(text) {
    return texture(512, 272, g => {
      const puffs = [[96, 170, 72], [170, 108, 84], [285, 92, 90], [390, 130, 80], [428, 184, 66], [320, 190, 78], [200, 192, 76]];
      g.fillStyle = '#35607e'; for (const [x, y, r] of puffs) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }
      g.fillStyle = '#fbfdff'; for (const [x, y, r] of puffs) { g.beginPath(); g.arc(x, y, r - 9, 0, Math.PI * 2); g.fill(); }
      g.fillStyle = '#14212e'; g.font = '900 132px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(text, 262, 158, 400);
    });
  }
  const sprite = (map, w, h, order) => { const s = new T3.Sprite(new T3.SpriteMaterial({map, transparent: true, depthWrite: false})); s.scale.set(w, h, 1); s.renderOrder = order; s.visible = false; return s; };
  const cloud = sprite(null, WIDE, TALL, 3), glow = halo(0xffc43a, 8, 0); glow.renderOrder = 2; glow.visible = false; parent.add(glow, cloud);

  /* ---- the letter and its sparkle, in the space of the world ---- */
  const letterMap = texture(192, 136, g => {
    g.fillStyle = '#fffdf6'; g.strokeStyle = '#4a5a6a'; g.lineWidth = 8; g.lineJoin = 'round';
    rounded(g, 8, 8, 176, 120, 10); g.fill(); g.stroke();
    g.lineWidth = 6; g.beginPath(); g.moveTo(14, 16); g.lineTo(96, 80); g.lineTo(178, 16); g.stroke();
    g.fillStyle = '#c9362f'; g.beginPath(); g.arc(96, 80, 26, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#e8655a'; g.beginPath(); g.arc(90, 73, 8, 0, Math.PI * 2); g.fill();
  });
  const letter = sprite(letterMap, 1.5, 1.06, 4), trail = halo(0xffd25a, 2.6, .7); trail.visible = false; scene.add(trail, letter);
  const sparks = Array.from({length: 8}, () => { const s = halo(0xffc21a, 1.5, 0); s.renderOrder = 4; s.visible = false; scene.add(s); return s; });

  const start = new T3.Vector3(), here = new T3.Vector3(), end = new T3.Vector3();
  let about = null, t0 = null, fresh = false, size = 1;
  function anchor() {
    const at = spots.find(s => s.n === about) || {x: 0, z: 0};
    cloud.position.set(at.x, size < 1 ? 5.4 : HIGH, at.z); glow.position.copy(cloud.position);
  }
  function hide() {
    cloud.visible = glow.visible = letter.visible = trail.visible = false;
    for (const s of sparks) s.visible = false;
  }
  /* prs: the new ones, oldest first; one cloud over the newest of them */
  function news(prs) {
    if (!prs || !prs.length) return;
    about = prs[prs.length - 1].n;
    if (cloud.material.map) cloud.material.map.dispose();
    cloud.material.map = cloudMap('#' + about + (prs.length > 1 ? ' +' + (prs.length - 1) : ''));
    cloud.material.needsUpdate = true;
    hide(); anchor(); cloud.visible = glow.visible = true; fresh = true;
    cloud.material.opacity = 1; glow.material.opacity = .85;
  }
  function draw(clock, calm, postwoman) {
    if (!cloud.visible && !letter.visible && !sparks[0].visible) return;
    if (fresh) { fresh = false; t0 = clock; }
    const t = clock - t0, arrive = LIFT + FLY;
    if (t >= SHOW) { hide(); return; }
    const q = calm ? 1 : Math.min(1, t / .35), fade = calm ? 1 : Math.min(1, (SHOW - t) / .6);
    cloud.material.opacity = q * fade;
    glow.material.opacity = (calm ? .7 : .7 + .25 * Math.sin(t * 5)) * q * fade;
    const pop = calm ? 1 : .6 + .4 * q + Math.sin(q * Math.PI) * .18;
    cloud.scale.set(WIDE * pop * size, TALL * pop * size, 1); glow.scale.set(8 * size, 8 * size, 1);

    const flying = !calm && !!postwoman && t >= LIFT && t < arrive;
    letter.visible = trail.visible = flying;
    if (flying) {
      const f = (t - LIFT) / FLY, e = f * f * (3 - 2 * f);
      start.copy(cloud.position); start.y -= 1; parent.updateWorldMatrix(true, false); parent.localToWorld(start);
      end.copy(postwoman); end.y += 1.3;
      letter.position.lerpVectors(start, end, e); letter.position.y += Math.sin(e * Math.PI) * 3.5;
      trail.position.copy(letter.position);
      letter.material.rotation = Math.sin(t * 6) * .18;
    }
    const s = t - arrive, lit = !calm && !!postwoman && s >= 0 && s < SPARK;
    for (let k = 0; k < sparks.length; k++) {
      const o = sparks[k]; o.visible = lit;
      if (!lit) continue;
      const a = k / sparks.length * Math.PI * 2, r = .4 + s * 2;
      o.position.set(postwoman.x + Math.cos(a) * r, postwoman.y + 1.3 + Math.sin(a) * r, postwoman.z);
      o.material.opacity = 1 - s / SPARK;
    }
  }
  function spot() {
    if (!cloud.visible) return null;
    parent.updateWorldMatrix(true, false);
    return parent.localToWorld(here.copy(cloud.position));
  }
  /* somebody stands before the yard: the cloud need not be read from the other end of the town */
  const near = is => { size = is ? .42 : 1; anchor(); };
  return {set, news, near, draw, spot};
}
