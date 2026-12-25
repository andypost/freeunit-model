'use strict';
/* The residents and their places in the town. One figure for each: coat, cap and a thing in the hand. */
const ROUTE = [[-21, 0, 9.4], [-18.6, 0, 7.8], [-12.6, 0, 4.6], [-6.6, 0, 3.6], [-4.2, 0, 3.4]];

/* How far a job is: a colour and a mark of thin lines on a field of 24. The scene, the still picture and the cards draw the same ones. */
const MARKS = {
  job: ['#efe7d2', 'M7 3.5h7.5L18 7v13.5H7zM14.5 3.5V7H18M9.8 11.5h5.4M9.8 15h5.4'],
  taken: ['#f0d694', 'M5 19l1-4L15.8 5.2a1.7 1.7 0 0 1 2.4 0l.6.6a1.7 1.7 0 0 1 0 2.4L9 18zM14 7l3 3M12.5 20H19'],
  sent: ['#abd6ea', 'M4 7.5A1.5 1.5 0 0 1 5.5 6h13A1.5 1.5 0 0 1 20 7.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 16.5zM4.5 7l7.5 6 7.5-6'],
  none: ['#a9bdb8', 'M20.7 12.0A8.7 8.7 0 0 1 20.1 15.1M19.0 17.1A8.7 8.7 0 0 1 16.8 19.3M14.7 20.3A8.7 8.7 0 0 1 11.6 20.7M9.3 20.3A8.7 8.7 0 0 1 6.6 18.8M5.0 17.1A8.7 8.7 0 0 1 3.6 14.3M3.3 12.0A8.7 8.7 0 0 1 3.9 8.9M5.0 6.9A8.7 8.7 0 0 1 7.2 4.7M9.3 3.7A8.7 8.7 0 0 1 12.4 3.3M14.7 3.7A8.7 8.7 0 0 1 17.4 5.2M19.0 6.9A8.7 8.7 0 0 1 20.4 9.7M7.8 12a4.2 4.2 0 1 1 8.4 0 4.2 4.2 0 0 1-8.4 0zM12 9.8V12h1.8'],
  free: ['#a9d8b8', 'M5 9.5h11v5a4.5 4.5 0 0 1-4.5 4.5h-2A4.5 4.5 0 0 1 5 14.5zM16 11h1.5a2.25 2.25 0 0 1 0 4.5H16M8.5 3.5c-1 1.3 1 1.9 0 3.2M12.5 3.5c-1 1.3 1 1.9 0 3.2'],
  asked: ['#f0b893', 'M6.5 5h11A2.5 2.5 0 0 1 20 7.5v6a2.5 2.5 0 0 1-2.5 2.5H12l-4 3.5V16H6.5A2.5 2.5 0 0 1 4 13.5v-6A2.5 2.5 0 0 1 6.5 5zM10 8.7a2 2 0 1 1 2.8 1.8c-.6.3-.8.6-.8 1.1M12 13.3v.1']
};

function buildFolk(world, city) {
  const T3 = THREE, {scene, Mesher, C, person, halo, solid, matStatic} = world.kit;
  const put = (parent, draw, x = 0, y = 0, z = 0) => { const m = new Mesher(); draw(m); const o = solid(m.build(matStatic)); o.position.set(x, y, z); parent.add(o); return o; };
  const arm = (m, coat, side = 1) => m.box(.18, .2, .5, coat, side * .46, .95, .22, {rx: -.15});
  const lantern = (m, x = .46) => { m.box(.05, .26, .05, C.iron, x, .82, .5); m.box(.24, .3, .24, C.copper, x, .58, .5, {b: .03}); m.ball(.11, C.gold, x, .58, .5); };
  const LOOK = {
    lamplighter: [0x5a3d6e, 0x3a2a4d, false, (m, c) => { arm(m, c); m.box(.07, 2.3, .07, C.wood3, .5, 1.3, .5); m.ball(.17, C.gold, .5, 2.5, .5); m.cone(.4, .6, 10, 0x3a2a4d, 0, 1.95, 0); }],
    ferryman: [0x2c5870, 0xe0b04a, false, (m, c) => { arm(m, c); m.box(.09, 2.5, .09, C.wood, .5, 1.2, .5); m.box(.3, .6, .06, C.wood2, .5, .3, .5); m.cyl(.62, .62, .06, 12, 0xe0b04a, 0, 1.6, 0); }],
    storekeeper: [0x8a4b3a, 0x39506b, true, (m, c) => { m.box(.86, .5, .62, C.pine, 0, .55, .03, {b: .12}); arm(m, c, -1); m.box(.42, .5, .05, C.cream, -.42, 1.02, .5, {rx: -.5, b: .01}); arm(m, c); lantern(m); }],
    'bell-ringer': [0x2e6150, C.red, false, (m, c) => { arm(m, c); m.cone(.26, .36, 10, C.gold, .46, 1.0, .5); m.ball(.08, C.iron, .46, .8, .5); m.ball(.13, C.white, 0, 1.85, 0); }],
    'cellar-guard': [0x6b4a2f, 0x3b2d24, false, (m, c) => { arm(m, c); lantern(m); m.box(.42, .3, .12, 0x9a8f80, 0, 1.08, .28, {b: .05}); m.torus(.14, .04, C.gold, -.44, .5, .3); }],
    weighmaster: [0x6b4a2f, 0x2c3a52, true, (m, c) => { arm(m, c); m.box(.05, .5, .05, C.iron, .5, 1.2, .5); m.box(.9, .06, .06, C.gold, .5, 1.42, .5); for (const s of [-.4, .4]) m.cyl(.2, .12, .08, 10, C.gold, .5 + s, 1.1, .5); }],
    watchman: [0x3d4a5c, 0x26303c, false, (m, c) => { arm(m, c); m.cyl(.08, .11, .7, 8, C.copper, .3, 1.36, .55, {rx: Math.PI / 2}); }],
    sweeper: [0xb0672f, 0x5b4636, true, (m, c) => { arm(m, c); m.box(.07, 1.7, .07, C.wood, .5, 1, .5); m.cone(.26, .5, 8, 0xc9a45a, .5, .25, .5); }],
    guest: [0x47724f, 0xc0a070, false, (m, c) => { arm(m, c); m.box(.7, .5, .26, C.wood2, .62, .35, .35, {b: .04}); m.box(.72, .08, .28, C.gold, .62, .35, .35); m.box(.26, .07, .07, C.wood3, .62, .65, .35); m.cyl(.5, .5, .06, 12, 0xc0a070, 0, 1.58, 0); }],
    changeling: [0x4c3f63, 0x7b3b52, false, (m, c) => { arm(m, c); m.box(.36, .42, .06, C.white, .5, 1.05, .52); m.box(.09, .09, .05, C.dark, .42, 1.1, .56); m.box(.09, .09, .05, C.dark, .58, 1.1, .56); for (const s of [-.28, .28]) m.cone(.13, .4, 6, 0x7b3b52, s, 1.88, 0, {rz: -s}); }],
    'bug-catcher': [0x7c8a3a, 0xd9c48a, false, (m, c) => { arm(m, c); m.box(.06, 1.5, .06, C.wood, .5, 1.3, .5); m.torus(.28, .04, C.iron, .5, 2.2, .5); m.cone(.26, .5, 8, C.white, .5, 2.2, .3, {rx: -Math.PI / 2}); m.cyl(.56, .56, .06, 12, 0xd9c48a, 0, 1.58, 0); }],
    doubter: [0x9a3f58, 0x5a2436, false, (m, c) => { arm(m, c); m.box(.16, .52, .09, C.gold, .5, 1.5, .5, {b: .03}); m.ball(.1, C.gold, .5, 1.06, .5); m.ball(.24, 0x5a2436, 0, 1.76, -.16); }],
    postwoman: [0x2f5f9a, 0x24446b, false, (m, c) => { m.box(.56, .44, .2, C.leather, -.44, .55, .1, {b: .04}); m.box(.1, .9, .06, C.leather, -.05, .85, .27, {rz: -.7}); arm(m, c); m.box(.42, .28, .05, C.white, .5, 1.02, .52); m.box(.1, .1, .06, C.red, .5, 1.02, .55); }]
  };
  /* what stands next to them and does not turn with them */
  const YARD = {
    ferryman: m => { m.box(1.5, .22, 2.6, C.wood2, 0, -.14, 0, {b: .08}); for (const s of [-.75, .75]) m.box(.12, .42, 2.5, C.wood3, s, .06, 0, {b: .04}); for (const s of [-1.3, 1.3]) m.box(1.3, .46, .14, C.wood3, 0, .1, s, {b: .04}); },
    'bell-ringer': m => { for (const s of [-.75, .75]) m.box(.18, 3, .18, C.wood3, s - 1.9, 1.5, -.5); m.box(2, .16, .2, C.wood2, -1.9, 2.7, -.5); m.cone(1.5, .9, 4, C.brick, -1.9, 3.4, -.5, {ry: Math.PI / 4}); m.cone(.76, .46, 4, C.snow, -1.9, 3.64, -.5, {ry: Math.PI / 4}); m.cone(.5, .8, 12, C.gold, -1.9, 2.25, -.5); m.cyl(.52, .56, .14, 12, C.gold, -1.9, 1.85, -.5); m.ball(.13, C.iron, -1.9, 1.74, -.5); },
    'cellar-guard': m => { m.box(1.7, .5, 1.3, C.stone2, -1.7, .2, -.3, {b: .05}); m.box(1.4, .1, 1, C.wood2, -1.7, .5, -.25, {rx: .12}); m.box(.08, .06, .9, C.wood3, -1.7, .58, -.25, {rx: .12}); m.torus(.13, .04, C.gold, -1.4, .62, .05, {rx: 1.4}); },
    weighmaster: m => { m.box(1.3, .3, .8, C.stone2, 1.9, .1, -.4); m.box(.16, 2.2, .16, C.wood3, 1.9, 1.2, -.4); m.box(2.2, .12, .14, C.gold, 1.9, 2.25, -.4); for (const s of [-1, 1]) { m.box(.03, .7, .03, C.iron, 1.9 + s, 1.9, -.4); m.cyl(.42, .3, .12, 12, C.gold, 1.9 + s, 1.5, -.4); } m.box(.4, .3, .4, C.brick, .9, 1.7, -.4, {b: .03}); m.box(.4, .3, .4, C.pine, 2.9, 1.7, -.4, {b: .03}); }
  };
  /* the bots that work for the project, each in front of its column of a common board; everything is drawn about the middle of the cloud */
  let hand = () => {};
  const SIGN = {}, bots = [], boardAt = k => (k - (bots.length - 1) / 2) * 2.2;
  const badge = (m, id, x, y, z, k) => { const c = SIGN[id], B = (w, h, col, dx, dy, rz = 0, dz = .1) => m.box(w * k, h * k, .12 * k, col, x + dx * k, y + dy * k, z + dz * k, {rz, b: .02 * k}), ink = 0x1d2430;
    m.cyl(k, k, .14 * k, 28, c, x, y, z, {rx: Math.PI / 2}); m.cyl(.84 * k, .84 * k, .16 * k, 28, 0xfff8e6, x, y, z + .02 * k, {rx: Math.PI / 2});
    if (id === 'dsh') { B(1.1, .3, 0x6b4a2f, 0, -.56, 0, .13); for (const s of [-1, 1]) { B(.2, .3, 0xf2a7a0, s * .36, -.34, -s * .3, .24); B(.07, .08, 0xffffff, s * .17, .06, 0, .24); } B(.62, .62, 0x4a4048, 0, -.06, 0, .15); B(.28, .2, 0xf2a7a0, 0, -.14, 0, .27); B(.74, .1, 0xf0b429, 0, .24, 0, .2); B(.58, .24, 0xf0b429, 0, .38, 0, .16); B(.24, .2, 0xffffff, 0, .37, 0, .25); }
    if (id === 'pi') { m.ball(.5 * k, 0xe0a458, x, y - .12 * k, z - .12 * k, {sy: .8}, 2); for (const q of [-.24, .04, .3]) B(.09, .52, 0xb06f2c, q, .02, -.6, .36); B(1.06, .14, 0xc98a4b, 0, -.2, 0, .3); B(.84, .24, 0x8fa3ad, 0, -.38, 0, .28); m.ball(.14 * k, 0xc0392b, x, y + .36 * k, z + .2 * k, {}, 2); B(.05, .22, 0x3f9a58, .06, .56, -.4, .2); }
    /* jokes on the names, nothing taken from a real logo: Dot a doughnut, Muse a moose, Grok a mug of grog, Hermes a felt boot with wings, DeepSeek a mole that digs, Pi a pie */
    if (id === 'dot') { m.torus(.43 * k, .23 * k, 0xc98a4b, x, y, z + .06 * k); m.torus(.43 * k, .17 * k, 0xf27ba5, x, y, z + .16 * k); [0xffffff, 0xffd84d, 0x63d0ff, 0x7be07b].forEach((col, n) => { for (let q = 0; q < 3; q++) { const a = (n + q * 4) * .524; B(.05, .15, col, Math.sin(a) * .43, Math.cos(a) * .43, a * 2.3, .33); } }); }
    if (id === 'muse') { for (const s of [-1, 1]) { B(.42, .17, 0xb98a55, s * .4, .3, s * .3); for (let q = 0; q < 3; q++) B(.11, .3, 0xb98a55, s * (.3 + q * .16), .5 + q * .03, -s * .12 * q); B(.2, .1, 0x7a4c2c, s * .3, .12, -s * .3); B(.11, .13, 0xffffff, s * .13, .08, 0, .22); B(.05, .07, ink, s * .11, .06, 0, .29); } B(.46, .6, 0x7a4c2c, 0, 0, 0, .12); B(.6, .34, 0xa87246, 0, -.36, 0, .16); for (const s of [-1, 1]) B(.08, .08, ink, s * .14, -.32, 0, .24); }
    if (id === 'grok') { m.torus(.2 * k, .06 * k, 0xc0392b, x + .4 * k, y - .22 * k, z + .1 * k); B(.66, .72, 0xc0392b, -.06, -.24, 0, .12); B(.74, .15, 0xfff3d6, -.06, .14, 0, .14); B(.3, .1, 0xffd84d, .1, -.25, 0, .2); B(.3, .1, 0xffd84d, -.22, -.25, 0, .2); for (const q of [-1, 0, 1]) { B(.08, .2, 0x8fa3ad, -.06 + q * .22, .36, .35); B(.08, .2, 0x8fa3ad, -.06 + q * .22, .53, -.35); } }
    if (id === 'hermes') { B(.38, .72, 0x7d8590, -.08, .1, 0, .14); B(.78, .32, 0x7d8590, .12, -.4, 0, .14); B(.86, .1, 0x3c4048, .12, -.58, 0, .15); B(.46, .15, 0xfff3d6, -.08, .46, 0, .16); B(.2, .2, 0xc0392b, .26, -.36, .3, .24); for (let q = 0; q < 3; q++) B(.52 - q * .12, .13, c, -.44 + q * .06, .22 - q * .17, -.45, .1); }
  };
  const legs2 = (m, c) => { for (const s of [-.2, .2]) m.box(.2, .3, .28, C.dark, s, .15, .02, {b: .04}); };
  const eyes = (m, y, z, w = .17) => { for (const s of [-w, w]) m.box(.12, .16, .05, 0x9ff5ff, s, y, z, {b: .02}); };
  const BODY = {
    dot: m => { legs2(m); m.ball(.72, 0x2fa7c9, 0, .98, 0, {}, 3); for (const q of [-.2, .2]) { m.ball(.15, C.white, q, 1.36, .56, {}, 2); m.ball(.075, C.dark, q, 1.36, .69, {}, 2); } badge(m, 'dot', 0, .88, .68, .32); m.cone(.3, .4, 10, C.red, 0, 1.82, 0); m.ball(.1, C.white, 0, 2.05, 0); },
    muse: m => { legs2(m); m.box(.84, .8, .6, 0x8a5cc2, 0, .7, 0, {b: .12}); badge(m, 'muse', 0, .74, .33, .31); m.box(.92, .62, .7, C.cream, 0, 1.42, 0, {b: .14}); m.box(.72, .36, .06, C.dark, 0, 1.44, .35, {b: .04}); eyes(m, 1.45, .39); m.box(.6, .6, .3, C.leather, 0, .8, -.42, {b: .08}); m.box(.06, 1.7, .06, C.wood, .62, .85, .3); m.box(.96, .08, .2, C.red, 0, 1.75, 0, {b: .02}); for (const q of [-1, 1]) { m.box(.09, .34, .09, 0xb98a55, q * .3, 1.92, 0, {rz: -q * .3}); m.box(.46, .15, .1, 0xb98a55, q * .56, 2.1, 0, {rz: q * .3}); for (let n = 0; n < 3; n++) m.box(.09, .3, .09, 0xb98a55, q * (.42 + n * .16), 2.26 + n * .05, 0, {rz: -q * .1 * n}); } },
    grok: m => { legs2(m); m.box(.9, .8, .62, 0x39404c, 0, .7, 0, {b: .08}); badge(m, 'grok', 0, .74, .34, .31); m.box(.8, .6, .66, 0xd9772f, 0, 1.42, 0, {b: .06}); m.box(.62, .2, .06, C.dark, 0, 1.46, .34, {b: .02}); m.box(.5, .07, .05, 0xfff0a0, 0, 1.46, .38, {b: .01}); m.cyl(.03, .03, .5, 6, C.iron, .2, 1.95, 0); m.ball(.09, C.red, .2, 2.22, 0); m.cyl(.17, .15, .34, 12, 0xc0392b, .64, .92, .4); m.cyl(.18, .18, .06, 12, 0xfff3d6, .64, 1.11, .4); m.torus(.1, .035, 0xc0392b, .86, .92, .4); m.box(.05, .16, .05, C.white, .6, 1.27, .4, {rz: .35}); m.box(.05, .16, .05, C.white, .6, 1.4, .4, {rz: -.35}); },
    hermes: m => { for (const q of [-.22, .22]) { m.box(.3, .4, .32, 0x7d8590, q, .24, 0, {b: .05}); m.box(.32, .2, .5, 0x7d8590, q, .1, .12, {b: .05}); m.box(.34, .08, .36, 0xfff3d6, q, .42, 0, {b: .02}); for (let n = 0; n < 3; n++) m.box(.3 - n * .06, .08, .05, C.white, Math.sign(q) * (.5 + n * .02), .2 + n * .1, 0, {rz: Math.sign(q) * (.3 + n * .15)}); } m.box(.82, .85, .6, 0x3f9a58, 0, .72, 0, {b: .12}); m.box(.78, .6, .66, C.cream, 0, 1.45, 0, {b: .14}); eyes(m, 1.47, .34); m.cyl(.46, .5, .24, 12, C.gold, 0, 1.84, 0); badge(m, 'hermes', 0, .76, .33, .31); },
    dsh: m => { legs2(m); m.box(.9, .82, .62, 0x8a5a3c, 0, .7, 0, {b: .12}); for (const q of [-1, 1]) { m.box(.11, .84, .04, 0xf0b429, q * .33, .72, .31, {b: .01}); m.box(.26, .22, .3, 0xf2a7a0, q * .56, .62, .2, {rz: q * .3, b: .05}); } m.box(.92, .1, .66, 0xf0b429, 0, .4, 0, {b: .02}); badge(m, 'dsh', 0, .76, .36, .31);
      m.box(.8, .58, .7, 0x4a4048, 0, 1.4, 0, {b: .16}); for (const q of [-.2, .2]) m.ball(.07, C.white, q, 1.46, .37, {}, 1); m.box(.3, .2, .26, 0xf2a7a0, 0, 1.3, .42, {b: .06}); m.cyl(.52, .54, .08, 14, 0xf0b429, 0, 1.68, .04); m.ball(.44, 0xf0b429, 0, 1.7, 0, {sy: .7}, 2); m.cyl(.13, .13, .14, 12, 0xfff6c8, 0, 1.84, .42, {rx: Math.PI / 2}); },
    pi: m => { legs2(m); m.box(.86, .82, .6, 0xc23b4e, 0, .7, 0, {b: .12}); badge(m, 'pi', 0, .74, .33, .31); m.box(.78, .56, .66, C.cream, 0, 1.4, 0, {b: .12}); m.box(.62, .26, .06, C.dark, 0, 1.44, .33, {b: .03}); eyes(m, 1.44, .37, .15); m.cyl(.4, .38, .3, 14, C.white, 0, 1.8, 0); for (const [x, z] of [[-.24, 0], [.24, 0], [0, .2], [0, -.2]]) m.ball(.28, C.white, x, 2.06, z, {}, 1); }
  };
  function crew(f, g, p) {
    for (const c of p.crew) { SIGN[c.id] = parseInt(c.color.slice(1), 16); bots.push({id: c.id}); }
    const w = bots.length * 2.2; f.body.scale.setScalar(.62); f.body.rotation.x = .2; f.turn = -.1; f.tall = 4.15;
    put(f.body, m => { let s = 9; const r = () => (s = s * 16807 % 2147483647) / 2147483647;
      for (let i = 0; i < 40; i++) { const a = i / 40 * Math.PI * 2; m.ball(1 + r() * .5, C.white, Math.cos(a) * (w / 2 + .5), -.8, Math.sin(a) * 2, {sy: .6}, 2); }
      m.box(w + .8, .8, 4, C.snow, 0, -.55, 0, {b: .3}); for (const q of [-1, 1]) m.box(.22, 4.5, .22, C.wood3, q * (w / 2 + .1), 2.2, -1.3);
      m.box(w + .2, 3.3, .16, C.wood2, 0, 2.65, -1.3, {b: .04}); m.box(w - .1, 3, .1, 0xc99a68, 0, 2.65, -1.22, {b: .02}); m.box(w + .8, .16, .7, C.snow, 0, 4.46, -1.25, {b: .06});
      bots.forEach(({id}, k) => { const x = boardAt(k); m.box(1.95, .3, .08, SIGN[id], x, 3.96, -1.14, {b: .02}); m.box(.14, .5, .14, C.wood3, x, 4.65, -1.25); badge(m, id, x, 5.35, -1.1, .68); });
    });
    /* a mark for every job in hand, side by side, from the third on in two rows; a dark edge keeps it readable on the bright part of the board */
    const marks = {}, square = new T3.PlaneGeometry(1, 1), mark = k => marks[k] ||= (() => {
      const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = c.height = 192; g.scale(8, 8); g.lineWidth = 1.6; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = MARKS[k][0]; g.shadowColor = '#0009'; g.shadowBlur = 10; g.stroke(new Path2D(MARKS[k][1]));
      const map = new T3.CanvasTexture(c); map.colorSpace = T3.SRGBColorSpace; return new T3.MeshBasicMaterial({map, transparent: true, depthWrite: false});
    })();
    hand = (id, cells) => {
      const x = bots.find(b => b.id === id), at = boardAt(bots.indexOf(x)), n = cells.length, two = n > 2, size = two ? .68 : .92; if (x.marks) f.body.remove(x.marks); f.body.add(x.marks = new T3.Group()); x.cells = cells;
      cells.forEach((k, i) => { const o = new T3.Mesh(square, mark(k)); o.scale.setScalar(size); o.position.set(at + (n === 1 || n === 3 && i === 2 ? 0 : (i % 2 - .5) * .92), two ? 2.94 - (i >> 1) * .68 : 2.7, -1.1); x.marks.add(o); });
    };
    bots.forEach((x, k) => { x.o = put(f.body, BODY[x.id], boardAt(k), 0, 1); x.o.scale.setScalar(1.12); x.o.rotation.y = -boardAt(k) * .04; x.tags = [[3.96, -1.08], [3.48, -1.08], [2.6, -1.06], [2.02, -1.06, .74], [-.32, 1.5]].map(([y, z, aside = 0]) => { const t = new T3.Object3D(); t.position.set(boardAt(k) + aside, y, z); f.body.add(t); return t; }); });
    const h = halo(0xffc45a, 9, .5); h.position.set(0, 1, -.4); g.add(h);
  }
  const folk = {}, hit = [], hot = [];
  for (const p of [...city.people, ...city.places]) {
    const g = new T3.Group(), body = new T3.Group(), up = p.up || 0; g.position.set(p.at[0], up || .06, p.at[1]); g.add(body); scene.add(g);
    const f = folk[p.id] = {g, body, p, tall: 2.5, turn: .25 - p.at[0] * .02};
    if (p.crew) crew(f, g, p);
    else if (p.id === 'router') f.tall = 6.2;             /* the room itself stands in world.js */
    else if (p.id === 'elder') {                          /* circle, triangle and square */
      put(body, m => { m.box(1, .9, .8, 0x2c5f9e, 0, .45, 0, {b: .05}); m.cone(.75, 1, 4, C.gold, 0, 1.35, 0, {ry: Math.PI / 4}); m.ball(.42, C.red, 0, 2.05, 0, {}, 2); for (const s of [-.14, .14]) m.box(.08, .11, .05, C.dark, s, 2.1, .4); }); f.tall = 3;
    } else if (LOOK[p.id]) {
      const [coat, cap, apron, thing] = LOOK[p.id], ghost = !p.pages.length;
      put(body, m => { person(m, coat, cap, apron); thing(m, coat); }); body.scale.setScalar(ghost ? .96 : 1.12);
    } else if (p.id === 'scene') {                   /* a telescope on a small hill */
      put(body, m => { m.ball(1.5, C.snow, 0, -.7, 0, {sy: .8}, 2); for (const a of [0, 2.1, 4.2]) m.box(.08, 1.2, .08, C.wood3, Math.sin(a) * .3, .95, Math.cos(a) * .3, {rx: -Math.cos(a) * .45, rz: Math.sin(a) * .45}); m.cyl(.13, .2, 1.3, 10, C.gold, 0, 1.6, .1, {rx: 1.1}); }); f.tall = 2.7;
    } else if (p.id === 'spell') {                   /* a tent with a star */
      put(body, m => { m.cone(1.5, 2.2, 8, 0x5a3d8e, 0, 1.1, 0); m.box(.7, 1.1, .1, C.gold, 0, .5, 1.12, {rx: -.55}); m.ball(.22, C.gold, 0, 2.4, 0); for (let k = 0; k < 6; k++) m.ball(.09, C.gold, Math.sin(k * 1.05 + .4) * 1.02, .85, Math.cos(k * 1.05 + .4) * 1.02); }); f.tall = 3;
    } else if (p.id === 'tasks') {                   /* an observatory */
      put(body, m => { m.cyl(1.2, 1.3, 1.5, 14, C.cream, 0, .75, 0); m.ball(1.22, 0x2c5870, 0, 1.5, 0, {sy: .9}, 2); m.box(.34, 1.1, .5, C.gold, 0, 2.1, .7, {rx: .7}); m.cyl(.14, .14, 1.3, 10, C.copper, 0, 2.45, 1, {rx: .8}); m.box(.5, .9, .1, C.wood2, 0, .45, 1.27); }); f.tall = 3.2;
    } else if (p.id === 'toolshed') {                /* a shed with a saw and a hammer on the wall */
      put(body, m => { m.box(1.9, 1.3, 1.3, C.pine, 0, .65, 0, {b: .04}); m.box(2.2, .16, 1.7, C.snow, 0, 1.5, 0, {rx: .16}); m.box(.6, .95, .08, C.wood3, -.45, .5, .68); m.box(.5, .08, .06, C.iron, .5, .95, .7); m.box(.07, .5, .06, C.wood, .5, .75, .7); m.box(.3, .5, .3, C.wood2, 1.25, .25, .5, {b: .03}); }); f.tall = 2.5;
    } else if (p.id === 'mill') {                    /* a windmill: the machine of the visitor turns for us */
      put(body, m => { m.cone(1.15, 3.2, 10, C.cream, 0, 1.3, 0); m.cone(.62, .7, 10, C.brick, 0, 2.75, 0); m.box(.5, .8, .1, C.wood3, 0, .4, .98, {rx: -.2}); m.ball(.13, C.iron, 0, 2.2, .72); for (const a of [.5, 2.07, 3.64, 5.21]) m.box(.3, 1.35, .05, C.wood2, Math.sin(a) * .78, 2.2 + Math.cos(a) * .78, .76, {rz: -a}); }); f.tall = 3.4;
    } else if (p.id === 'prompt-workshop') {         /* a hut with sheets of paper on a line */
      put(body, m => { m.box(2.2, 1.3, 1.6, C.wood2, 0, .65, 0, {b: .04}); for (const z of [-1, 1]) m.box(2.6, .16, 1.25, C.snow, 0, 1.62, z * .5, {rx: z * .62}); m.box(.55, .9, .08, C.wood3, -.55, .45, .82); m.box(.7, .5, .08, C.gold, .5, .8, .82); m.box(2.3, .04, .04, C.iron, 0, 1.3, 1.25); for (const x of [-.8, 0, .8]) m.box(.42, .55, .03, C.cream, x, 1.02, 1.25); }); f.tall = 2.9;
    }
    if (YARD[p.id]) put(g, YARD[p.id]);
    if (up && !p.crew) put(g, m => { let s = 5; const r = () => (s = s * 16807 % 2147483647) / 2147483647; for (let i = 0; i < 18; i++) { const a = i / 18 * Math.PI * 2; m.ball(.9 + r() * .5, C.white, Math.cos(a) * 1.9, -.75, Math.sin(a) * 1.1, {sy: .6}, 2); } m.ball(2, C.snow, 0, -.95, 0, {sy: .5}, 2); m.box(.6, .5, .5, C.pale, 1.4, -.02, .1, {b: .04}); m.box(.6, .5, .5, C.gold, -1.4, -.02, 0, {b: .04}); });
    /* the light at the feet says it without words, the label says it with words */
    const open = !!p.link || !!p.book || !!p.crew || p.pages.some(x => x.open), own = !!p.link || p.pages.length > 0;
    if (own) { const h = halo(open ? 0xffc45a : 0x6fdcc4, open ? 4.6 : 2.6, open ? .85 : .5); h.position.y = open ? 1.2 : .8; g.add(h); hot.push({h, base: open ? .85 : .5, open}); }
    const box = new T3.Mesh(new T3.SphereGeometry(p.crew ? 4 : p.book ? 2.9 : 1.35, 8, 6), new T3.MeshBasicMaterial({visible: false})); box.position.y = p.book ? 1.8 : 1.1; box.userData.id = p.id; g.add(box); hit.push(box);
  }

  /* a street lamp beside every house: dark until the player has been there, then it burns for good */
  const lamps = {}, dark = new T3.MeshBasicMaterial({color: 0x31504d}), lit = new T3.MeshBasicMaterial({color: 0xffd873}), bulb = new T3.SphereGeometry(.21, 10, 8);
  for (const id in folk) {
    const {g, p} = folk[id], up = p.up || 0; if (!p.link && !p.book && !p.crew && !p.pages.length) continue;
    const post = new T3.Group(), side = id === 'courier' ? -1.3 : p.crew ? -4.3 : p.book ? -3.5 : 1.45; post.position.set(p.at[0] + side, up || .02, p.at[1] + (p.crew ? .7 : p.book ? 1.9 : -.55)); scene.add(post);
    put(post, m => { m.cyl(.07, .1, 1.9, 8, C.iron, 0, .95, 0); m.box(.3, .06, .3, C.iron, 0, 1.92, 0); m.cone(.26, .22, 4, C.snow, 0, 2.46, 0, {ry: Math.PI / 4}); });
    const ball = new T3.Mesh(bulb, dark), glow = halo(0xffc45a, 3.4, .95); ball.position.y = 2.14; glow.position.y = 2.14; glow.visible = false; post.add(ball, glow); lamps[id] = {post, ball, glow, up: up ? g : null};
  }
  /* toys on the big tree of world.js, one for each find; the first ones hang in front, where everybody sees them */
  const TREE = [1.6, 9], toys = [], near = new T3.SphereGeometry(.42, 8, 6), unseen = new T3.MeshBasicMaterial({visible: false});
  const trunk = new T3.Mesh(new T3.CylinderGeometry(.5, 1.9, 4.2, 8), unseen); trunk.position.set(TREE[0], 2, TREE[1]); trunk.userData.id = 'tree'; scene.add(trunk);
  function hang(n) {
    while (toys.length < Math.min(n, 24)) {
      const k = toys.length, row = k % 3, a = [.1, -.55, .75, -1.2, 1.4, 2.1, -2, 2.9][Math.floor(k / 3)] + row * .3, rr = [1.42, 1.12, .8][row], y = [.75, 1.45, 2.15][row], g = new T3.Group(), c = Play.paint(k), grip = new T3.Mesh(near, unseen);
      g.position.set(TREE[0] + Math.sin(a) * rr, y, TREE[1] + Math.cos(a) * rr); const b = new T3.Mesh(new T3.SphereGeometry(.23, 12, 9), new T3.MeshBasicMaterial({color: c})), h = halo(c, 1.9, .8); grip.userData.id = 'toy:' + k; g.add(b, h, grip); scene.add(g); toys.push({g, grip, born: null});
    }
  }
  const crown = halo(0xffe28a, 26, 0); crown.position.set(0, 10.45, -10.8); crown.visible = false; scene.add(crown);

  const legs = []; let way = 0;
  for (let i = 1; i < ROUTE.length; i++) { const l = Math.hypot(ROUTE[i][0] - ROUTE[i - 1][0], ROUTE[i][2] - ROUTE[i - 1][2]); legs.push(l); way += l; }
  const ring = new T3.Mesh(new T3.TorusGeometry(1.15, .09, 6, 28), new T3.MeshBasicMaterial({color: 0xffc861})); ring.rotation.x = Math.PI / 2; ring.visible = false; scene.add(ring);
  let chosen = null, clockNow = 0;
  /* touched: a jump and a turn, not when the player asked for calm pictures */
  const HOP = .75, jump = id => { const o = folk[id]; if (o.touched === undefined) return 0; const q = (clockNow - o.touched) / HOP; if (q >= 1 || q < 0) { delete o.touched; return 0; } return q; };
  /* the Postwoman walks her round; she waits while somebody talks to her */
  const mail = folk.postwoman && city.round ? Play.round(city.round.map(r => r.of).filter(id => folk[id])) : null; let walked = 0, before = null, gone = way * .9, host = false;
  function draw(S, clock, calm) {
    /* the courier walks from the clients to the router and back, and stands still while meeting a newcomer; the figure belongs to the world */
    const dt = before === null ? 0 : Math.max(0, Math.min(.2, clock - before)); before = clockNow = clock; if (!calm && !host) gone += dt * 1.6;
    const full = way * 2, q = calm ? way * .9 : gone % full, back = q > way; let d = back ? full - q : q, k = 0;
    while (k < legs.length - 1 && d > legs[k]) d -= legs[k++];
    const a = ROUTE[k], b = ROUTE[k + 1], f = Math.min(1, d / legs[k]), p = a.map((v, i) => v + (b[i] - v) * f);
    Object.assign(S.cour, {p, v: 1, hop: 0, ry: calm || host ? .3 : Math.atan2(b[0] - a[0], b[2] - a[2]) + (back ? Math.PI : 0)});
    folk.courier.g.position.set(p[0], .06, p[2]);
    if (mail && !calm) { if (chosen !== 'postwoman') walked += dt; const w = Play.where(mail, walked), o = folk.postwoman; o.g.position.set(w.at[0], .06, w.at[1]); o.at = w.of; o.walk = w.turn !== null && chosen !== 'postwoman'; if (w.turn !== null) o.turn = w.turn; }
    let i = 0;
    for (const id in folk) { const o = folk[id], s = calm || !LOOK[id] ? 0 : Math.sin(clock * .7 + i * 1.7); o.body.rotation.y = o.turn + s * .22; o.body.position.y = calm || !LOOK[id] ? 0 : Math.abs(Math.sin(clock * 1.4 + i)) * .05; if (o.p.up) o.g.position.y = o.p.up + (calm ? 0 : Math.sin(clock * .6) * .12); 
      const q = calm ? 0 : jump(id); if (q) { const small = LOOK[id] || id === 'elder'; if (id === 'courier') S.cour.hop = Math.sin(q * Math.PI) * .9; else { o.body.position.y += Math.sin(q * Math.PI) * (small ? .9 : .28); if (small) o.body.rotation.y += q * Math.PI * 2; } } else if (o.walk && !calm) { o.body.rotation.y = o.turn; o.body.position.y = Math.abs(Math.sin(clock * 7)) * .12; }
      const l = lamps[id]; if (l && l.up) l.post.position.y = o.g.position.y; i++; }
    for (const t of toys) { if (t.born === null) t.born = clock; const q = calm ? 1 : Math.min(1, (clock - t.born) / .9); t.g.scale.setScalar(q < 1 ? q * (1 + Math.sin(q * Math.PI) * .9) : 1); }
    if (crown.visible) crown.material.opacity = calm ? .6 : .5 + .15 * Math.sin(clock * 1.3);
    for (const x of hot) x.h.material.opacity = x.base * (calm || !x.open ? 1 : .85 + .15 * Math.sin(clock * 2));
    bots.forEach((x, k) => { x.o.position.y = calm ? 0 : Math.abs(Math.sin(clock * 1.3 + k * 1.1)) * .07; });
    ring.visible = !!chosen && !folk[chosen].p.crew; if (ring.visible) { const c = folk[chosen].g.position; ring.position.set(c.x, c.y + .12, c.z); ring.scale.setScalar(LOOK[chosen] || chosen === 'elder' || chosen === 'courier' ? 1 : folk[chosen].p.book ? 3.4 : 1.5); }
  }
  /* the first walk: a garland of small lights from stop to stop */
  const beads = [], old = new T3.MeshBasicMaterial({color: 0xffc861}), ahead = new T3.MeshBasicMaterial({color: 0x5f9c92}), bead = new T3.SphereGeometry(.13, 8, 6);
  function path(ids, upTo) {
    for (const b of beads) scene.remove(b); beads.length = 0;
    for (let i = 1; i < ids.length; i++) {
      const a = folk[ids[i - 1]].p.at, b = folk[ids[i]].p.at, len = Math.hypot(a[0] - b[0], a[1] - b[1]), n = Math.max(4, Math.round(len / .8)), mid = 2 + len * .16;
      for (let k = 0; k <= n; k++) { const q = k / n, m = new T3.Mesh(bead, i <= upTo ? old : ahead); m.position.set(a[0] + (b[0] - a[0]) * q, 2.2 + Math.sin(q * Math.PI) * mid, a[1] + (b[1] - a[1]) * q); scene.add(m); beads.push(m); }
    }
  }
  const ray = new T3.Raycaster();
  const poke = id => { folk[id].touched = clockNow; };
  function light(seen, found, all) { for (const id in lamps) { const on = seen.has(id), l = lamps[id]; l.ball.material = on ? lit : dark; l.glow.visible = on; } hang(found); crown.visible = all; }
  const place = new T3.Vector3();
  return {draw, path, poke, light, hand: (id, cells) => hand(id, cells), marks: () => bots.map(x => (x.cells || []).join(' ')), host: on => { host = on; }, bots: () => [0, 1, 2, 3, 4].flatMap(n => bots.map(x => { const q = x.tags[n].getWorldPosition(place); return [q.x, q.y, q.z]; })), tree: new T3.Vector3(TREE[0], 1.2, TREE[1]), mailAt: () => folk.postwoman && folk.postwoman.at, choose: id => { chosen = id; }, spot: id => folk[id].g.position, toy: k => { const p = toys[k] && toys[k].g.position; return p && [p.x, p.y + .4, p.z]; }, top: id => { const o = folk[id], c = o.g.position; return [c.x, c.y + o.tall, c.z]; },
    /* the id of a resident, 'toy:<number>', 'tree' or null */
    pick: (x, y) => { ray.setFromCamera({x, y}, world.camera); const h = ray.intersectObjects([...hit, ...toys.map(t => t.grip), trunk]).map(h => h.object.userData.id); return h.find(id => id !== 'tree') || h[0] || null; }};
}
