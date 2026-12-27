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
  /* the bots that work for the project, each in a cell of a common cabinet, see ../board */
  let hand = () => {}, seat = () => {}, face = () => null, cells = () => [];
  const SIGN = {}, PEOPLE = new Set(), bots = [], DRAWN = ['dot', 'muse', 'grok', 'hermes', 'dsh', 'pi', 'agy'];
  const badge = (m, id, x, y, z, k) => { const c = SIGN[id], B = (w, h, col, dx, dy, rz = 0, dz = .1) => m.box(w * k, h * k, .12 * k, col, x + dx * k, y + dy * k, z + dz * k, {rz, b: .02 * k}), ink = 0x1d2430;
    m.cyl(k, k, .14 * k, 28, c, x, y, z, {rx: Math.PI / 2}); m.cyl(.84 * k, .84 * k, .16 * k, 28, 0xfff8e6, x, y, z + .02 * k, {rx: Math.PI / 2});
    const O = (r, col, dx, dy, dz = .12, o = {}) => m.ball(r * k, col, x + dx * k, y + dy * k, z + dz * k, {sz: .35, ...o}, 2), D = (r, col, dx, dy, dz = .12, h = .1) => m.cyl(r * k, r * k, h * k, 24, col, x + dx * k, y + dy * k, z + dz * k, {rx: Math.PI / 2}), T = (r, t, col, dx, dy, dz = .14) => m.torus(r * k, t * k, col, x + dx * k, y + dy * k, z + dz * k);
    /* jokes on the names and on what each one does, nothing taken from a real logo or mascot */
    /* Dot a ladybird: full of dots, and it looks for bugs */
    if (id === 'dot') { D(.5, 0xd8402f, 0, -.1, .12, .14); O(.5, 0xd8402f, 0, -.1, .14); D(.27, ink, 0, .44, .1, .12); B(.05, .98, ink, 0, -.1, 0, .32); for (const s of [-1, 1]) { for (const [a, b, r] of [[.23, .12, .11], [.3, -.2, .1], [.15, -.42, .08]]) D(r, ink, s * a, b, .3, .06); B(.05, .24, ink, s * .16, .72, -s * .4); D(.09, 0xffffff, s * .11, .48, .2, .06); D(.045, ink, s * .1, .47, .24, .05); B(.24, .06, ink, s * .58, .06, s * .4); B(.24, .06, ink, s * .6, -.2, 0); B(.24, .06, ink, s * .54, -.45, -s * .4); } }
    /* Muse a moose with a lyre for antlers */
    if (id === 'muse') { for (const s of [-1, 1]) { B(.12, .3, 0xb98a55, s * .26, .22, -s * .75, .14); B(.13, .42, 0xb98a55, s * .42, .42, s * .1, .14); B(.13, .26, 0xb98a55, s * .34, .66, -s * .5 + s * .9, .14); B(.2, .1, 0x7a4c2c, s * .32, .02, -s * .3); B(.11, .13, 0xffffff, s * .13, -.04, 0, .22); B(.05, .07, ink, s * .11, -.06, 0, .29); } B(.86, .08, 0xffd84d, 0, .55, 0, .2); for (const q of [-.2, -.07, .07, .2]) B(.022, .36, 0xc98a1b, q, .36, 0, .2); B(.44, .54, 0x7a4c2c, 0, -.12, 0, .12); B(.58, .32, 0xa87246, 0, -.44, 0, .16); for (const s of [-1, 1]) B(.08, .08, ink, s * .14, -.4, 0, .24); }
    /* Grok a Martian with a drink, because to grok is Martian for to drink (Heinlein) */
    if (id === 'grok') { O(.44, 0x5fb347, -.1, .1, .1); D(.42, 0x5fb347, -.1, .1, .1); for (const s of [-1, 1]) { B(.05, .3, 0x3f8a2e, -.1 + s * .2, .58, -s * .3); O(.08, 0xffd84d, -.1 + s * .26, .74, .14); } for (const [q, h] of [[-.17, .16], [0, .24], [.17, .16]]) { D(.075, 0xffffff, -.1 + q, h, .27, .06); D(.038, ink, -.1 + q, h - .01, .31, .05); } B(.2, .04, 0x2f6b22, -.16, -.08, -.15, .28); B(.42, .44, 0xc0392b, .28, -.36, 0, .26); B(.5, .12, 0xfff3d6, .28, -.12, 0, .28); T(.12, .045, 0xc0392b, .56, -.36, .26); B(.06, .46, 0xffffff, .06, -.02, -.5, .34); }
    /* Hermes a felt boot with wings */
    if (id === 'hermes') { B(.38, .72, 0x7d8590, -.02, .1, 0, .14); B(.78, .32, 0x7d8590, .18, -.4, 0, .14); B(.86, .1, 0x3c4048, .18, -.58, 0, .15); B(.46, .15, 0xfff3d6, -.02, .46, 0, .16); B(.2, .2, 0xc0392b, .32, -.36, .3, .24); for (let q = 0; q < 4; q++) B(.6 - q * .12, .13, q % 2 ? 0xd7e6ea : 0xf4fbff, -.46 + q * .06, .36 - q * .16, -.5, .2); for (let q = 0; q < 3; q++) B(.6 - q * .12, .13, 0x9fb4bb, -.42 + q * .06, .34 - q * .17, -.5, .1); }
    /* DeepSeek an angler of the deep sea with its lamp, in a harness */
    if (id === 'dsh') { D(.46, 0x3d5a63, .08, -.12, .1, .14); O(.46, 0x3d5a63, .08, -.12, .12); B(.24, .4, 0x2f474e, .6, -.08, .3, .1); B(.24, .4, 0x2f474e, .6, -.22, -.3, .1); B(.56, .2, 0x101a1e, -.2, -.3, .12, .28); for (const q of [-.42, -.28, -.14, 0]) { B(.06, .12, 0xffffff, q, -.24, 0, .34); B(.06, .1, 0xffffff, q + .06, -.38, 0, .34); } D(.12, 0xffffff, -.12, .06, .26, .06); D(.06, ink, -.15, .05, .3, .05); B(.05, .36, 0x2f474e, -.04, .46, .35, .14); B(.34, .05, 0x2f474e, -.26, .64, .1, .14); O(.13, 0xffe066, -.46, .5, .18, {sz: .8}); T(.17, .025, 0xffc02e, -.46, .5, .18); B(.1, .84, 0xf0b429, .26, -.12, 0, .3); B(.12, .14, 0xc98a1b, .26, -.02, 0, .34); }
    /* Pi a pie with a slice cut out */
    if (id === 'pi') { D(.56, 0xb06f2c, -.06, -.06, .1, .16); D(.48, 0xe0a458, -.06, -.06, .14, .16); for (let q = 0; q < 14; q++) { const a = q * .449; D(.07, 0xc98a4b, -.06 + Math.cos(a) * .53, -.06 + Math.sin(a) * .53, .2, .08); } for (const q of [-.24, 0, .24]) { B(.07, .8 - Math.abs(q) * .8, 0xb06f2c, -.06 + q, -.06, 0, .24); B(.8 - Math.abs(q) * .8, .07, 0xb06f2c, -.06, -.06 + q, 0, .25); } { const px = -.06, py = -.06, a = .6; for (let q = 1; q < 9; q++) { const r = q * .075; B(.09, r * .86, 0xfff8e6, px + Math.cos(a) * r, py + Math.sin(a) * r, a, .3); } for (let q = 1; q < 8; q++) { const r = q * .072; B(.085, r * .72, q > 6 ? 0xb06f2c : 0xc0392b, px + .2 * Math.cos(a) + Math.cos(a) * r, py + .2 * Math.sin(a) + Math.sin(a) * r, a, .34); } } }
    /* agy a cat with buttered toast on its back: a cat lands on its feet, toast on its butter, so the two never land */
    if (id === 'agy') { B(.78, .36, 0x6b7280, -.02, .12, 0, .14); D(.24, 0x6b7280, .4, .04, .16, .12); for (const s of [-1, 1]) { B(.12, .16, 0x6b7280, .4 + s * .15, -.18, .785 - s * .1, .16); D(.05, 0xffe066, .4 + s * .1, .06, .26, .05); D(.02, ink, .4 + s * .1, .05, .3, .04); } for (const q of [-.32, -.16, .04, .2]) { B(.09, .3, 0x565d69, q, .42, q * .5, .14); B(.1, .08, 0xffffff, q - q * .14, .58, 0, .15); } B(.08, .44, 0x565d69, -.5, .3, .6, .12); B(.56, .14, 0xd99a4a, -.04, -.14, 0, .2); B(.5, .06, 0xffe9a8, -.04, -.23, 0, .22); B(.5, .06, 0xd8402f, -.04, -.27, 0, .22); for (const q of [-.36, 0, .32]) B(.05, .14, 0x63b8d0, q, -.5 - (q ? 0 : .06), 0, .12); }
    /* a person: a round head over round shoulders, never a screen and an aerial */
    if (PEOPLE.has(id)) { D(.24, c, 0, .22, .14); O(.46, c, 0, -.42, .12, {sy: .72}); }
    /* a bot without a drawing of its own: the plain robot */
    else if (!DRAWN.includes(id)) { B(.96, .72, 0xf6ead2, 0, -.08, 0, .14); B(.72, .34, ink, 0, -.02, 0, .22); for (const s of [-1, 1]) B(.14, .2, 0x9ff5ff, s * .18, -.02, 0, .3); B(.06, .26, 0x8d929c, 0, .4, 0, .12); O(.09, 0xffd84d, 0, .56, .14); }
  };
  const legs2 = (m, c) => { for (const s of [-.2, .2]) m.box(.2, .3, .28, C.dark, s, .15, .02, {b: .04}); };
  const eyes = (m, y, z, w = .17) => { for (const s of [-w, w]) m.box(.12, .16, .05, 0x9ff5ff, s, y, z, {b: .02}); };
  /* a bot is put together from two parts: the head says which model thinks, the suit says in which harness it works. So one model can wear several suits, and one suit fits several heads; a new bot needs no new figure */
  const HEAD = {
    robot: m => { m.box(.78, .56, .66, C.cream, 0, 1.4, 0, {b: .12}); m.box(.62, .26, .06, C.dark, 0, 1.44, .33, {b: .03}); eyes(m, 1.44, .37, .15); m.cyl(.03, .03, .3, 6, C.iron, 0, 1.82, 0); m.ball(.08, C.gold, 0, 2.0, 0, {}, 2); },
    /* a person, not a model: a round face with hair and a smile */
    person: m => { m.ball(.44, 0xf0c49a, 0, 1.56, 0, {}, 3); m.ball(.47, 0x4a3426, 0, 1.68, -.08, {sy: .82}, 3); for (const s of [-1, 1]) { m.ball(.055, C.dark, s * .15, 1.56, .43, {}, 2); m.ball(.09, 0xf0c49a, s * .44, 1.52, 0, {}, 2); } m.box(.17, .035, .04, 0x8a3a34, 0, 1.38, .43); },
    deepseek: m => { m.ball(.52, 0x3d5a63, 0, 1.5, 0, {}, 3); m.box(.68, .22, .3, 0x101a1e, 0, 1.36, .4, {b: .07}); for (const q of [-.24, -.12, 0, .12, .24]) { m.cone(.05, .14, 5, C.white, q, 1.43, .56, {rx: Math.PI}); m.cone(.05, .12, 5, C.white, q + .06, 1.29, .56); } for (const s of [-1, 1]) { m.ball(0.12, C.white, s * 0.19, 1.7, 0.42, {}, 2); m.ball(0.06, C.dark, s * 0.19, 1.7, 0.522, {}, 1); } for (const s of [-1, 1]) m.box(.08, .3, .3, 0x2f474e, s * .56, 1.48, -.05, {rz: s * .5, b: .03}); m.cyl(.035, .035, .62, 6, 0x2f474e, 0, 2.06, .5, {rx: .5}); m.ball(.15, 0xffe066, 0, 2.2, .82, {}, 2); m.cyl(.03, .03, .22, 6, 0x2f474e, 0, 2.3, .72, {rx: 1.3}); },
    grok: m => { m.ball(.48, 0x5fb347, 0, 1.5, 0, {sy: .86}, 3); for (const [q, h] of [[-.2, 1.52], [0, 1.64], [.2, 1.52]]) { m.ball(.09, C.white, q, h, .41, {}, 2); m.ball(.045, C.dark, q, h, .5, {}, 1); } m.box(.24, .04, .04, 0x2f6b22, .03, 1.3, .44); for (const s of [-1, 1]) { m.cyl(.03, .03, .44, 6, 0x3f8a2e, s * .5, 1.86, 0, {rz: -s * .6}); m.ball(.09, 0xffd84d, s * .64, 2.06, 0, {}, 2); } },
    nemotron: m => { m.cyl(.5, .56, .18, 16, 0xa8702c, 0, 1.12, 0); m.ball(.52, 0xc98a3a, 0, 1.52, 0, {}, 3); m.cyl(.31, .31, .1, 20, 0xe0b060, 0, 1.52, .47, {rx: Math.PI / 2}); m.cyl(.25, .25, .12, 20, 0x16323a, 0, 1.52, .48, {rx: Math.PI / 2}); eyes(m, 1.54, .55, .1); for (const s of [-1, 1]) { m.cyl(.17, .17, .1, 16, 0xe0b060, s * .5, 1.54, .06, {rz: Math.PI / 2}); m.cyl(.12, .12, .12, 16, 0x16323a, s * .51, 1.54, .06, {rz: Math.PI / 2}); } for (let q = 0; q < 6; q++) m.ball(.035, 0xffe0a0, Math.cos(q * 1.047) * .28, 1.52 + Math.sin(q * 1.047) * .28, .54, {}, 1); },   /* a diver, for Captain Nemo */
    gemini: m => { for (const s of [-1, 1]) { m.ball(.35, 0xf0c49a, s * .31, 1.5, 0, {}, 3); m.ball(.36, s < 0 ? 0x2f9f94 : 0xd98a2f, s * .31, 1.6, -.04, {sy: .82}, 3); m.box(.7, .1, .7, C.white, s * .31, 1.64, 0, {b: .05}); m.ball(.1, C.white, s * .34, 1.94, -.04, {}, 2); for (const q of [-.12, .12]) { m.ball(.065, C.white, s * .31 + q, 1.48, .31, {}, 2); m.ball(.034, C.dark, s * .31 + q, 1.48, .37, {}, 1); } m.box(.14, .035, .04, 0x8a3a34, s * .31, 1.33, .32); } m.box(1.2, .15, .6, C.red, 0, 1.13, 0, {b: .06}); m.box(.16, .36, .08, C.red, .3, .98, .33, {rz: .15, b: .02}); },   /* twins in one scarf */
    dot: m => { m.ball(.54, 0xd8402f, 0, 1.6, -.1, {}, 3); m.box(.05, .1, .9, C.dark, 0, 2.1, -.12); for (const s of [-1, 1]) { for (const [a, b, z] of [[.26, 2.02, .1], [.46, 1.74, .06], [.28, 1.98, -.34]]) m.ball(.11, C.dark, s * a, b, z, {sy: .7}, 1); m.cyl(.025, .025, .34, 6, C.dark, s * .16, 2.12, .4, {rx: .5, rz: -s * .3}); m.ball(.06, C.dark, s * .22, 2.27, .49, {}, 1); } m.ball(.42, C.dark, 0, 1.46, .16, {}, 3); for (const s of [-1, 1]) { m.ball(0.11, C.white, s * 0.16, 1.56, 0.5, {}, 2); m.ball(0.055, C.dark, s * 0.16, 1.56, 0.594, {}, 1); } m.box(.22, .04, .04, C.white, 0, 1.32, .55); },
    muse: m => { m.box(.6, .62, .56, 0x7a4c2c, 0, 1.52, 0, {b: .12}); m.box(.62, .34, .4, 0xa87246, 0, 1.3, .24, {b: .12}); for (const s of [-1, 1]) { m.box(.09, .08, .04, C.dark, s * .13, 1.32, .45); m.box(.3, .12, .1, 0x7a4c2c, s * .42, 1.62, 0, {rz: s * -.3, b: .03}); m.box(.1, .46, .1, 0xb98a55, s * .5, 1.92, 0, {rz: s * -.7, b: .03}); m.box(.1, .44, .1, 0xb98a55, s * .66, 2.24, 0, {rz: s * .15, b: .03}); } m.box(1.3, .06, .06, 0xffd84d, 0, 2.32, 0, {b: .01}); for (const q of [-.3, -.1, .1, .3]) m.box(.025, .5, .025, 0xffd84d, q, 2.08, 0); for (const s of [-1, 1]) { m.ball(0.09, C.white, s * 0.15, 1.62, 0.29, {}, 2); m.ball(0.045, C.dark, s * 0.15, 1.62, 0.366, {}, 1); } }
  }, SUIT = {
    person: (m, id) => { legs2(m); m.cyl(.27, .46, .84, 18, SIGN[id], 0, .7, 0); m.ball(.3, SIGN[id], 0, 1.04, 0, {sy: .6}, 3); for (const s of [-1, 1]) { m.box(.17, .62, .2, SIGN[id], s * .5, .76, 0, {rz: s * .26, b: .08}); m.ball(.1, 0xf0c49a, s * .6, .44, 0, {}, 2); } badge(m, id, 0, .72, .42, .24); },
    own: (m, id) => { legs2(m); m.box(.86, .84, .6, SIGN[id], 0, .7, 0, {b: .12}); badge(m, id, 0, .74, .33, .31); },
    dsh: m => { legs2(m); m.box(.86, .84, .6, 0x6b4a2f, 0, .7, 0, {b: .12}); for (const s of [-1, 1]) m.box(.13, .9, .05, 0xf0b429, s * .29, .74, .3, {b: .01}); m.box(.92, .13, .66, 0xf0b429, 0, .42, 0, {b: .02}); m.box(.6, .11, .05, 0xf0b429, 0, .86, .31, {b: .01}); m.torus(.13, .045, 0xe8eef2, 0, .86, .36); m.box(.26, .2, .06, 0xe8eef2, 0, .42, .34, {b: .02}); m.box(.14, .08, .04, 0x6b4a2f, 0, .42, .38); for (const s of [-1, 1]) m.torus(.12, .04, 0xe8eef2, s * .5, .42, .05, {ry: Math.PI / 2}); },
    hermes: m => { for (const q of [-.24, .24]) { m.box(.34, .44, .36, 0x7d8590, q, .26, 0, {b: .05}); m.box(.36, .22, .56, 0x7d8590, q, .11, .13, {b: .05}); m.box(.4, .1, .42, 0xfff3d6, q, .47, 0, {b: .02}); for (let n = 0; n < 3; n++) m.box(.46 - n * .1, .1, .06, C.white, Math.sign(q) * (.6 - n * .03), .5 - n * .13, 0, {rz: Math.sign(q) * .5}); } m.box(.82, .7, .58, 0x3f9a58, 0, .84, 0, {b: .12}); badge(m, 'hermes', 0, .84, .32, .3); },
    agy: m => { m.box(1.1, .16, .9, 0xd99a4a, 0, .34, 0, {b: .04}); m.box(1.0, .06, .82, 0xffe066, 0, .24, 0, {b: .01}); for (const x of [-.3, 0, .32]) m.cone(.05, .14, 6, 0xffe066, x, .16, .3, {rx: Math.PI}); for (const s of [-1, 1]) m.box(.24, .14, .36, C.white, s * .2, .48, .1, {b: .05}); m.box(.82, .6, .58, 0x6b7280, 0, .8, 0, {b: .14}); badge(m, 'agy', 0, .78, .32, .29); m.box(.1, .5, .1, 0x565d69, .52, .8, -.2, {rz: -.5, b: .03}); m.box(.1, .3, .1, C.white, .66, 1.12, -.2, {rz: .1, b: .03}); },   /* it stands on the toast, and the toast does not land */
    pi: m => { legs2(m); m.box(.84, .84, .58, 0xc23b4e, 0, .7, 0, {b: .12}); m.box(.68, .72, .05, C.cream, 0, .62, .3, {b: .02}); badge(m, 'pi', 0, .7, .36, .28); m.cyl(.34, .32, .28, 14, C.white, 0, 2.0, -.08); for (const [x, z] of [[-.2, 0], [.2, 0], [0, .16], [0, -.18]]) m.ball(.24, C.white, x, 2.24, z - .08, {}, 1); }
  };
  const known = c => { let x = bots.find(b => b.id === c.id); if (!x) { const man = c.kind === 'person'; if (man) PEOPLE.add(c.id); SIGN[c.id] = parseInt(c.color.slice(1), 16); bots.push(x = {id: c.id, head: man ? HEAD.person : HEAD[(c.model || '').toLowerCase()] || HEAD.robot, suit: man ? SUIT.person : SUIT[(c.harness || 'own').toLowerCase()] || SUIT.own}); } return x; };
  function crew(f, g, p) {
    const {W, H} = Board, pane = new T3.PlaneGeometry(W - .36, H - 1.3), light = new T3.Color(), at = new T3.Matrix4(); let shell = null, panes = null, shown = [];
    const all = [...(p.people || []), ...p.crew]; for (const c of all) known(c); f.body.rotation.order = 'YXZ'; f.body.rotation.x = -.16; f.turn = -.1;   /* it leans back, towards those who look from above */
    /* the cabinet is built again only when the number of the bots changes; a figure is made once */
    seat = list => {
      const n = list.length, {cols, rows} = Board.grid(n), w = cols * W, h = rows * H, k = Board.scale(n), sizes = shell && shown.length === n; for (const x of shown) x.box.visible = false; shown = list.map(known);
      if (!sizes) {
        if (shell) { f.body.remove(shell, panes); shell.geometry.dispose(); panes.dispose(); } f.body.scale.setScalar(k); f.tall = (h - .3) * k; f.wide = w * k;
        shell = put(f.body, m => { let s = 9; const r = () => (s = s * 16807 % 2147483647) / 2147483647, q = 1 / k;
          for (let i = 0; i < 34; i++) { const a = i / 34 * Math.PI * 2; m.ball((.62 + r() * .3) * q, C.white, Math.cos(a) * (w / 2 + .1), -1 - .62 * q, Math.sin(a) * 1.3 * q, {sy: .6}, 2); }
          m.box(w - .2, .7 * q, 1.9 * q, C.snow, 0, -1 - .36 * q, 0, {b: .2}); m.box(w + .3, h, .16, C.wood2, 0, h / 2 - 1, -1.3, {b: .04});
          for (const s of [-1, 1]) m.box(.24, h + .1, 2.2, C.wood3, s * (w / 2 + .12), h / 2 - 1, -.3, {b: .04}); m.box(w + .9, .3, 2.6, C.wood3, 0, h - .95, -.2, {b: .06}); m.box(w + 1, .3, 2.7, C.snow, 0, h - .68, -.2, {b: .13});
          for (let y = 0; y < rows; y++) { m.box(w, .12, 2.2, C.wood, 0, y * H - .06, -.2, {b: .02}); m.box(w, .94, .12, C.wood3, 0, y * H - .5, .86, {b: .03}); m.box(w, .09, .2, C.snow, 0, y * H + .02, .86, {b: .04}); }
          for (let x = 1; x < cols; x++) m.box(.1, h - .2, 1, C.wood3, (x - cols / 2) * W, h / 2 - 1, -.8, {b: .02}); });
        shell.castShadow = false; panes = new T3.InstancedMesh(pane, new T3.MeshBasicMaterial(), cols * rows); f.body.add(panes);
        for (let i = 0; i < cols * rows; i++) { const q = Board.seat(i, n); panes.setMatrixAt(i, at.makeTranslation(q.x, q.y + (H - 1.3) / 2 + .08, -1.2)); panes.setColorAt(i, light.set(GLOW.empty)); }
      }
      shown.forEach((x, i) => { const q = Board.seat(i, n); if (!x.box) { f.body.add(x.box = new T3.Group()); put(x.box, m => { badge(m, x.id, -W / 2 + .56, 2.3, -1.1, .4); m.box(W - .3, .8, .06, SIGN[x.id], 0, -.5, .92, {b: .03}); }); x.o = put(x.box, m => { x.suit(m, x.id); x.head(m); }); }
        x.box.visible = true; x.box.position.set(q.x, q.y, 0); x.look = -q.x * .04; x.glass = i; lit(x); });
    };
    /* the window behind a bot says from afar how it stands with it: the colour of its first mark, dim for a free one, dark where the desk is silent */
    const GLOW = {empty: '#2a2622', none: '#26302f', free: '#6b5436'}, lit = x => { const w = (x.cells || [])[0]; panes.setColorAt(x.glass, light.set(GLOW[w] || (MARKS[w] || [GLOW.empty])[0])); panes.instanceColor.needsUpdate = true; };
    hand = (id, cells) => { const x = bots.find(b => b.id === id); if (!x || String(x.cells) === String(cells)) return; x.news = !!(x.cells && x.cells.length); x.cells = cells; if (x.box && x.box.visible) lit(x); };
    const corner = new T3.Vector3(), out = (x, a, b, z = .95) => { corner.set(x.box.position.x + a, x.box.position.y + b, z); const q = f.body.localToWorld(corner); return [q.x, q.y, q.z]; };
    /* of each cell: two corners of its place, the four corners of its name plate (from the upper left, clockwise) and the upper right corner of its window, where the marks hang */
    const PW = (W - .3) / 2;
    cells = () => shown.map(x => [out(x, -W / 2, H - 1), out(x, W / 2, -1), out(x, -PW, -.1), out(x, PW, -.1), out(x, PW, -.9), out(x, -PW, -.9), out(x, W / 2 - .22, H - 1.14, -.3)]);
    /* the picture of one figure for the town without 3D, made by tools/stills.js */
    face = (c, wide, high) => { const s = new T3.Scene(), sun = new T3.DirectionalLight(0xffffff, 1.7), cam = new T3.OrthographicCamera(-W / 2 + .18, W / 2 - .18, H - 1.22, .08, .1, 50), x = known(c); sun.position.set(-4, 7, 9); cam.position.z = 20; s.add(new T3.HemisphereLight(0xe8fbff, 0x886655, 1.7), sun);
      put(s, m => badge(m, x.id, -W / 2 + .56, 2.3, -1.1, .4)); put(s, m => { x.suit(m, x.id); x.head(m); }).rotation.set(.12, .12, 0); world.renderer.setPixelRatio(1); world.renderer.setSize(wide, high, false); world.renderer.render(s, cam); return world.renderer.domElement.toDataURL(); };
    seat(all.slice(0, Board.MOST));
    const h = halo(0xffc45a, 9, .5); h.position.set(0, 2.2, -.4); g.add(h);
  }
  /* an agent that lives in the town: the same figure as before the board, beside its own house, with its sign on the wall; the lamp of the house burns when something lies on its table and blinks when we wait for its answer */
  function settle(f, {bot: id, glow, spots: {stand, sign, lamp}}) { const x = bots.find(b => b.id === id); put(f.body, m => badge(m, id, ...sign)); x.out = put(f.body, m => { x.suit(m, id); x.head(m); }, stand[0], .02, stand[1]);
    x.colors = glow; x.lamp = new T3.Mesh(new T3.SphereGeometry(lamp[3], 14, 10), new T3.MeshBasicMaterial()); x.halo = halo(0xffffff, 1.9, .95); for (const o of [x.lamp, x.halo]) { o.position.set(...lamp); f.body.add(o); } }
  const folk = {}, hit = [], hot = [];
  for (const p of [...city.people, ...city.places]) {
    const g = new T3.Group(), body = new T3.Group(), up = p.up || 0; g.position.set(p.at[0], up || .06, p.at[1]); g.add(body); scene.add(g);
    const f = folk[p.id] = {g, body, p, tall: 2.5, turn: .25 - p.at[0] * .02};
    if (p.crew) crew(f, g, p);
    else if (p.figure) { put(body, m => Figure.mesh(m, p.figure)); f.tall = p.figure.tall; if (p.bot) settle(f, p); }   /* a house of ../houses */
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
    }
    if (YARD[p.id]) put(g, YARD[p.id]);
    if (up && !p.crew) put(g, m => { let s = 5; const r = () => (s = s * 16807 % 2147483647) / 2147483647; for (let i = 0; i < 18; i++) { const a = i / 18 * Math.PI * 2; m.ball(.9 + r() * .5, C.white, Math.cos(a) * 1.9, -.75, Math.sin(a) * 1.1, {sy: .6}, 2); } m.ball(2, C.snow, 0, -.95, 0, {sy: .5}, 2); m.box(.6, .5, .5, C.pale, 1.4, -.02, .1, {b: .04}); m.box(.6, .5, .5, C.gold, -1.4, -.02, 0, {b: .04}); });
    /* the light at the feet says it without words, the label says it with words */
    const open = !!p.link || !!p.book || !!p.crew || !!p.bot || !!p.yard || p.pages.some(x => x.open), own = !!p.link || !!p.bot || !!p.yard || p.pages.length > 0;
    if (own) { const h = halo(open ? 0xffc45a : 0x6fdcc4, open ? 4.6 : 2.6, open ? .85 : .5); h.position.y = open ? 1.2 : .8; g.add(h); hot.push({h, base: open ? .85 : .5, open}); }
    const box = new T3.Mesh(new T3.SphereGeometry(p.crew ? 3.2 : p.book ? 2.9 : 1.35, 8, 6), new T3.MeshBasicMaterial({visible: false})); box.position.y = p.book ? 1.8 : p.crew ? 2 : 1.1; box.userData.id = p.id; g.add(box); hit.push(box);
  }

  /* a street lamp beside every house: dark until the player has been there, then it burns for good */
  const lamps = {}, dark = new T3.MeshBasicMaterial({color: 0x31504d}), lit = new T3.MeshBasicMaterial({color: 0xffd873}), bulb = new T3.SphereGeometry(.21, 10, 8);
  for (const id in folk) {
    const {g, p} = folk[id], up = p.up || 0; if (!p.link && !p.book && !p.crew && !p.bot && !p.pages.length) continue;
    const post = new T3.Group(), side = id === 'courier' ? -1.3 : p.crew ? -4.1 : p.book ? -3.5 : 1.45; post.position.set(p.at[0] + side, up || .02, p.at[1] + (p.crew ? .7 : p.book ? 1.9 : -.55)); scene.add(post);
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
    /* how a bot stands is how it stands with it: it looks at the board when a job lies ready, nods over one it took, sways while an answer is due, looks round for the one who checks, dozes without data. When something changed, it hops once. */
    bots.forEach((x, k) => { if (!x.o && !x.out) return; const w = (x.cells || [])[0], t = calm ? 0 : clock + k * 1.7, sin = Math.sin; if (x.news) { x.news = false; x.hop = clock + k * .12; } const q = calm ? 1 : (clock - x.hop) / .8, hop = q > 0 && q < 1 ? sin(q * Math.PI) : 0;
      const [rx, ry, rz] = w === 'taken' ? [.05 + sin(t * 1.6) * .05, 0, 0] : w === 'asked' ? [0, 0, sin(t) * .08] : w === 'job' ? [0, .7 + sin(t * .7) * .1, 0] : w === 'sent' ? [0, sin(t * .6) * .3, 0] : w === 'none' ? [.1, 0, .14] : [0, sin(t * .4) * .1, 0];
      if (x.o) { x.o.position.y = hop * .5; x.o.rotation.set(rx, x.look + ry, rz); } if (x.out) { x.out.position.y = .02 + hop * .5; x.out.rotation.set(rx, ry, rz); } if (x.lamp) { const c = Play.shine(x.colors, w), on = c && !(w === 'asked' && sin(t * 4) > .4); x.lamp.material.color.set(on ? c : '#31504d'); x.halo.visible = !!on; if (on) x.halo.material.color.set(c); } });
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
  return {body: id => folk[id].body, draw, path, poke, light, hand: (id, cells) => hand(id, cells), seat: list => seat(list), face: (...a) => face(...a), cells: () => cells(), marks: () => bots.map(x => (x.cells || []).join(' ')), home: () => bots.filter(x => x.out && x.out.position.y > 0).map(x => [x.id, ...(x.cells || []), x.halo.visible ? '#' + x.lamp.material.color.getHexString() : 'dark'].join(' ')), pose: () => bots.filter(x => x.o).map(({o}) => [o.position.y, o.rotation.x, o.rotation.y, o.rotation.z].map(q => +q.toFixed(3))), host: on => { host = on; }, tree: new T3.Vector3(TREE[0], 1.2, TREE[1]), mailAt: () => folk.postwoman && folk.postwoman.at, choose: id => { chosen = id; }, spot: id => folk[id].g.position, toy: k => { const p = toys[k] && toys[k].g.position; return p && [p.x, p.y + .4, p.z]; }, top: id => { const o = folk[id], c = o.g.position; return [c.x, c.y + o.tall, c.z]; },
    /* the id of a resident, 'toy:<number>', 'tree' or null */
    pick: (x, y) => { ray.setFromCamera({x, y}, world.camera); const h = ray.intersectObjects([...hit, ...toys.map(t => t.grip), trunk]).map(h => h.object.userData.id); return h.find(id => id !== 'tree') || h[0] || null; }};
}
