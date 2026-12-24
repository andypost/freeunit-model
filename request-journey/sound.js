'use strict';
/*
 * Quiet sounds for the pages of the forge town. Everything is made here with Web Audio, there are no sound files.
 *
 *   const sound = createSound({key: 'fu-sound'});
 *   sound.set({on: true});             call it from a click: a browser lets a page sound only after one
 *   sound.play('bell', {pan: -.3});    pan from -1 (left) to 1 (right), gain scales the loudness
 *   sound.state                        {on, volume: 0..1, music}, kept in localStorage under the key
 *   sound.onchange = state => {}       redraw the controls
 *
 * Off until the player turns it on. When a player who had it on comes back, it starts with the first tap or key.
 * A hidden tab is silent. The melody is made up on the spot from five notes, so it never repeats or clashes.
 */
function createSound({key = 'fu-sound', volume = .5} = {}) {
  const state = {on: false, volume, music: true};
  try {
    const v = JSON.parse(localStorage.getItem(key));
    if (v) { state.on = v.on === true; state.music = v.music !== false; if (v.volume >= 0 && v.volume <= 1) state.volume = v.volume; }
  } catch (e) { /* no storage */ }
  const save = () => { try { localStorage.setItem(key, JSON.stringify(state)); } catch (e) { /* no storage */ } };

  const Ctx = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
  let ctx = null, out, room, noise, wind, tune = 0, voices = 0;
  const SCALE = [0, 2, 4, 7, 9];                                   /* a major pentatonic */
  const note = n => 293.66 * 2 ** (Math.floor(n / 5) + SCALE[((n % 5) + 5) % 5] / 12);

  /* Builds the whole chain. It also takes an OfflineAudioContext, for the test. */
  function build(c) {
    ctx = c;
    out = c.createGain(); out.gain.value = 0;
    const limit = c.createDynamicsCompressor(); limit.threshold.value = -14; limit.ratio.value = 6;
    out.connect(limit).connect(c.destination);
    noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    /* a small snowy room: a soft tail of dark noise */
    const tail = c.createBuffer(2, c.sampleRate * 1.6, c.sampleRate);
    for (let k = 0; k < 2; k++) { const t = tail.getChannelData(k); let low = 0; for (let i = 0; i < t.length; i++) { low += (Math.random() * 2 - 1 - low) * .35; t[i] = low * (1 - i / t.length) ** 3; } }
    room = c.createGain(); room.gain.value = .35;
    const echo = c.createConvolver(); echo.buffer = tail;
    room.connect(echo).connect(out);
    /* wind */
    const src = c.createBufferSource(), f = c.createBiquadFilter(), slow = c.createOscillator(), deep = c.createGain();
    src.buffer = noise; src.loop = true;
    f.type = 'bandpass'; f.frequency.value = 340; f.Q.value = .8;
    slow.frequency.value = .07; deep.gain.value = 130; slow.connect(deep).connect(f.frequency);
    wind = c.createGain(); wind.gain.value = .022;
    src.connect(f).connect(wind).connect(out); src.start(); slow.start();
  }
  const level = () => state.on ? state.volume ** 1.6 * 4.5 : 0;

  /* ---- voices ---- */
  function port(pan, wet) {
    const g = ctx.createGain(), p = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
    if (p.pan) p.pan.value = Math.max(-.8, Math.min(.8, pan));
    g.connect(p); p.connect(out);
    if (wet) { const w = ctx.createGain(); w.gain.value = wet; p.connect(w).connect(room); }
    return g;
  }
  function tone(to, at, freq, gain, long, {type = 'sine', slide = 0, attack = .004} = {}) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, at);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, at + long);
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(gain, at + attack); g.gain.exponentialRampToValueAtTime(.0001, at + long);
    o.connect(g).connect(to); o.start(at); o.stop(at + long + .02);
    voices++; o.onended = () => { voices--; };
  }
  function hiss(to, at, freq, gain, long, {type = 'bandpass', q = 1, slide = 0, attack = .005} = {}) {
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noise; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(freq, at);
    if (slide) f.frequency.exponentialRampToValueAtTime(slide, at + long);
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(gain, at + attack); g.gain.exponentialRampToValueAtTime(.0001, at + long);
    s.connect(f).connect(g).connect(to); s.start(at, Math.random() * 1.5); s.stop(at + long + .02);
    voices++; s.onended = () => { voices--; };
  }
  /* A bar of a music box: the second and third partials are not harmonic, that makes it metal. */
  const bar = (to, at, freq, gain, long) => { tone(to, at, freq, gain, long); tone(to, at, freq * 2.76, gain * .22, long * .45); tone(to, at, freq * 5.4, gain * .07, long * .2); };

  const SOUNDS = {
    step: (g, t) => { hiss(g, t, 1700 + Math.random() * 700, .055, .07, {q: .7}); hiss(g, t + .035, 900, .04, .06); },
    wood: (g, t) => { const f = 190 + Math.random() * 50; tone(g, t, f, .2, .12, {slide: f * .7}); hiss(g, t, 800, .1, .04); },
    paper: (g, t) => hiss(g, t, 2600, .05, .22, {slide: 5200, attack: .06, q: .9}),
    slide: (g, t) => { hiss(g, t, 1300, .045, .7, {slide: 2600, attack: .15, q: 2}); bar(g, t, note(7), .035, .7); },
    bell: (g, t) => { for (const k of [0, .34]) { bar(g, t + k, note(10), .1, 1.5); bar(g, t + k, note(12), .05, 1.2); } },
    hammer: (g, t) => { const f = 1180 + Math.random() * 60; tone(g, t, f, .045, .28); tone(g, t, f * 1.51, .022, .18); tone(g, t, 150, .11, .08); hiss(g, t, 3200, .035, .03); },
    turn: (g, t) => { for (let i = 0; i < 9; i++) tone(g, t + i * .13 + i * i * .012, 330 - i * 9, .035, .05, {type: 'triangle'}); hiss(g, t, 260, .05, 1.8, {attack: .4, q: 2}); },
    up: (g, t) => { bar(g, t, note(5), .05, .6); bar(g, t + .09, note(7), .045, .7); },
    down: (g, t) => { bar(g, t, note(9), .05, .6); bar(g, t + .09, note(6), .045, .7); },
    open: (g, t) => [0, 2, 4, 5, 7, 9].forEach((n, i) => bar(g, t + i * .22, note(n), .06, 1.6)),
    close: (g, t) => [9, 7, 5, 4, 2].forEach((n, i) => bar(g, t + i * .24, note(n), .05, 1.5)),
    grow: (g, t) => { tone(g, t, 90, .1, 3.8, {slide: 180, attack: 1.2, type: 'triangle'}); [0, 3, 5, 8, 10].forEach((n, i) => bar(g, t + 1 + i * .55, note(n), .045, 1.6)); },
    done: (g, t) => [5, 7, 10].forEach((n, i) => bar(g, t + i * .16, note(n), .06, 1.8)),
    tap: (g, t) => bar(g, t, note(8), .05, .4)
  };
  const WET = {bell: .8, open: .8, close: .8, done: .8, grow: .8, up: .5, down: .5, hammer: .35, slide: .3, tap: .3};

  function play(name, {pan = 0, gain = 1, at = 0} = {}) {
    if (!state.on || !ctx || ctx.state === 'suspended' || !SOUNDS[name] || voices > 60) return;
    const g = port(pan, WET[name] || .12);
    g.gain.value = gain;
    SOUNDS[name](g, (at || ctx.currentTime) + .005);
  }

  /* ---- melody: a few slow notes, then a rest ---- */
  let place = 5, left = 4;
  function phrase(at) {
    place = Math.max(0, Math.min(11, place + [-2, -1, -1, 1, 1, 2][Math.floor(Math.random() * 6)]));
    const g = port(Math.random() * .6 - .3, .9);
    bar(g, at, note(place), .038, 2.6);
    if (left === 1 || Math.random() < .25) bar(g, at + .02, note(place - 5), .028, 3);
    if (--left > 0) return Math.random() < .3 ? .45 : .9;
    left = 3 + Math.floor(Math.random() * 4);
    return 3 + Math.random() * 3;
  }
  function next() {
    clearTimeout(tune);
    if (!running()) return;
    tune = setTimeout(next, (state.music ? phrase(ctx.currentTime + .05) : 1) * 1000);
  }

  /* ---- switch ---- */
  const running = () => state.on && ctx && ctx.state === 'running' && !document.hidden;
  async function wake() {
    if (!state.on || document.hidden || !Ctx) return;
    try {
      if (!ctx) build(new Ctx());
      if (ctx.state !== 'running') await ctx.resume();
      /* a second look: the player may have turned it off meanwhile */
      out.gain.cancelScheduledValues(ctx.currentTime);
      out.gain.setTargetAtTime(level(), ctx.currentTime, .12);
      next();
    } catch (e) { console.warn(e); }
  }
  let sleep = 0;
  function rest() {
    clearTimeout(tune);
    if (!ctx) return;
    out.gain.cancelScheduledValues(ctx.currentTime);
    out.gain.setTargetAtTime(0, ctx.currentTime, .05);
    clearTimeout(sleep);
    sleep = setTimeout(() => { if (!state.on || document.hidden) ctx.suspend(); }, 300);
  }
  const api = {
    state, play, onchange: null, supported: !!Ctx,
    set(change) {
      const was = state.on;
      Object.assign(state, change); save();
      if (!state.on) rest();
      else if (!was || !ctx || ctx.state !== 'running') wake();
      else { out.gain.cancelScheduledValues(ctx.currentTime); out.gain.setTargetAtTime(level(), ctx.currentTime, .05); }
      if (api.onchange) api.onchange(state);
    },
    /* Renders the given [seconds, name] list without a speaker. For the test only. */
    async render(list, seconds, melody = false) {
      const live = [ctx, out, room, noise, wind, state.on];
      state.on = true;
      build(new OfflineAudioContext(2, 44100 * seconds, 44100));
      const c = ctx; out.gain.value = level();
      for (const [at, name] of list) { const g = port(0, WET[name] || .12); SOUNDS[name](g, at); }
      if (melody) for (let t = .2; t < seconds - 3;) t += phrase(t);
      const b = await c.startRendering();
      [ctx, out, room, noise, wind, state.on] = live; voices = 0;
      return b;
    },
    names: Object.keys(SOUNDS)
  };
  if (Ctx) {
    document.addEventListener('visibilitychange', () => { if (document.hidden) rest(); else wake(); });
    /* a phone can also stop the sound by itself, for a call: the next tap brings it back */
    for (const e of ['pointerup', 'keydown']) document.addEventListener(e, () => { if (state.on && (!ctx || ctx.state !== 'running')) wake(); }, true);
  }
  return api;
}
