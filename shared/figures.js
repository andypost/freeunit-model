'use strict';
/* The figures of the residents: coat, cap, apron and a thing in the hand. The same as on the map of the city (citymap/folk.js). */
function residentFigure(kit, id) {
  const {Mesher, C, person, solid, matStatic} = kit;
  if (id === 'elder') { const m = new Mesher(); m.box(.8, .72, .64, 0x2c5f9e, 0, .36, 0, {b: .05}); m.cone(.6, .8, 4, C.gold, 0, 1.08, 0, {ry: Math.PI / 4}); m.ball(.34, C.red, 0, 1.64, 0, {}, 2); for (const s of [-.11, .11]) m.box(.07, .09, .05, C.dark, s, 1.68, .32); return solid(m.build(matStatic)); }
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
  const m = new Mesher(), [coat, cap, apron, thing] = LOOK[id]; person(m, coat, cap, apron); thing(m, coat); return solid(m.build(matStatic));
}
