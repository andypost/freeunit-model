'use strict';
/*
 * The motion of the scene, without any drawing. simulate(options) returns every parcel with its key frames.
 * The rules of the three protocols are here and only here; tests.mjs checks them.
 *
 *   options: {protos: ['h1', 'h2', 'h3'], loss: true, slow: true}
 *   parcel:  {id, proto, s, k, kind, lost, keys: [{t, at, form, q}]}
 *            s is the stream 0..2, k the part of a response, kind 'req' | 'res'
 *            at: client, held, mid, sink, gate, house, table, exit, core, work
 *            form: 'wire' as it looks on the network, 'core' as it looks behind the module; q is a place in a queue
 *   ev:      named moments for the captions
 */
const MODEL = (() => {
  const STREAMS = 3, PARTS = 3;
  const NET = 2.3, GATE = 1.0, PARSE = 1.0, ROAD = .8, WORK = .9;   /* seconds of the scene */
  const PACE = [1.0, .8, .9];          /* the application makes the parts of a response at this pace */
  const RESEND = 3.2, READ = 5;        /* a lost packet is sent again after RESEND; the slow reader needs READ for a part */

  /* What a protocol is like comes from its description, houses/<id>.json, "scene": see protocol.js.
     streams 'one by one' | 'together'; loss 'all' = a lost packet stops every stream, 'own' = only its own */
  const rules = {};

  function simulate(o) {
    const together = p => rules[p].streams === 'together';
    const parcels = [], ev = {}, B = 1;
    let road = -9;                                   /* one road into the core: one request after another */
    const mark = (n, t) => { if (!(n in ev) || t < ev[n]) ev[n] = t; };
    const last = (n, t) => { if (!(n in ev) || t > ev[n]) ev[n] = t; };

    /* 1. The requests. HTTP/1 sends the next one only after the whole response, so its times come stream by stream. */
    const asked = [];
    function request(proto, s, t0) {
      const keys = [{t: t0, at: 'client', form: 'wire'}];
      let t = t0 + NET; keys.push({t, at: 'gate', form: 'wire'}); mark(proto + 'Gate', t);
      t += GATE; keys.push({t, at: 'house', form: 'wire'}); mark(proto + 'Parse', t);
      t += PARSE; keys.push({t, at: 'house', form: 'core'});
      t += ROAD; keys.push({t, at: 'table', form: 'core'}); mark('table', t);
      const go = Math.max(t + .1, road + .55); road = go;
      keys.push({t: go, at: 'table', form: 'core'});
      t = go + ROAD; keys.push({t, at: 'exit', form: 'core'});
      t += ROAD; keys.push({t, at: 'core', form: 'core'}); mark('core', t);
      t += ROAD; keys.push({t, at: 'work', form: 'core'}); mark('work', t);
      parcels.push({id: `${proto}-${s}-req`, proto, s, k: 0, kind: 'req', lost: false, keys});
      return t;
    }

    /* 2. The responses. A connection has one wire: its parts leave one after another. */
    function responses(proto, list) {
      const wire = {free: -9}, state = list.map(q => ({...q, k: 0, ready: q.t + WORK, read: -9}));
      const sent = [];
      for (;;) {
        /* The next part to leave the house: the one that is ready first. A stream waits only for itself. */
        const next = state.filter(x => x.k < PARTS).map(x => ({x, at: Math.max(x.ready + 2 * ROAD + .3, x.read)})).sort((a, b) => a.at - b.at || a.x.s - b.x.s)[0];
        if (!next) break;
        const {x} = next, made = x.ready, there = made + 2 * ROAD;
        const out = Math.max(next.at, wire.free + .5); wire.free = out;
        sent.push({s: x.s, k: x.k, made, there, out, due: out + GATE + NET});
        const slow = o.slow && together(proto) && x.s === B;
        if (slow && x.k > 0) mark('wait', there), mark('waitOver', out);
        x.k++;
        /* Back pressure: the application makes the next part of a slow stream only when the last one has left. */
        x.ready = slow ? Math.max(made + PACE[x.s], out + .2) : made + PACE[x.s];
        if (slow) x.read = out + READ;
      }
      const gone = o.loss && together(proto) ? sent.find(p => p.s === B && p.k === 0) : null;
      const again = gone ? gone.out + RESEND + GATE + NET : 0;
      let q = 0, behind = 0;
      const done = [];
      for (const p of sent) {
        const keys = [{t: p.made, at: 'work', form: 'core'}, {t: p.made + ROAD, at: 'core', form: 'core'}, {t: p.there, at: 'house', form: 'core', q: 0}];
        if (p.out - .3 > p.there) keys.push({t: p.out - .3, at: 'house', form: 'core', q: 0});
        keys.push({t: p.out, at: 'house', form: 'wire'}, {t: p.out + GATE, at: 'gate', form: 'wire'});
        const one = (id, k, lost) => { parcels.push({id, proto, s: p.s, k: p.k, kind: 'res', lost, keys: k}); };
        const id = `${proto}-${p.s}-res${p.k}`;
        if (p === gone) {
          const half = p.out + GATE + NET / 2;
          one(id + '-lost', [...keys, {t: half, at: 'mid', form: 'wire'}, {t: half + .9, at: 'sink', form: 'wire'}], true);
          mark('lost', half); mark('resent', p.out + RESEND);
          const o2 = p.out + RESEND;
          one(id, [{t: o2 - .01, at: 'house', form: 'wire'}, {t: o2 + GATE, at: 'gate', form: 'wire'}, {t: again, at: 'client', form: 'wire'}], false);
          p.arrive = again;
        } else {
          /* TCP gives the bytes to the reader in order, for the whole connection. QUIC keeps an order only inside a stream. */
          const stuck = gone && p.out > gone.out && p.due < again && (rules[proto].loss === 'all' || p.s === B);
          if (stuck) {
            const place = rules[proto].loss === 'all' ? q++ : behind++;
            p.arrive = again + .35 * (place + 1);
            keys.push({t: p.due - .2, at: 'held', form: 'wire', q: place}, {t: p.arrive - .3, at: 'held', form: 'wire', q: place});
            mark(proto + 'Held', p.due); last('free', p.arrive);
          } else p.arrive = p.due;
          keys.push({t: p.arrive, at: 'client', form: 'wire'});
          one(id, keys, false);
        }
        done[p.s] = Math.max(done[p.s] || 0, p.arrive);
        mark(proto + 'First', p.arrive);
      }
      return done;
    }

    o.protos.forEach((proto, i) => {
      const from = i * .5;
      if (together(proto)) return;
      let t = from;
      for (let s = 0; s < STREAMS; s++) {
        asked.push({proto, s, t0: t});
        const w = request(proto, s, t);
        t = responses(proto, [{s, t: w}])[s] + .4;
        if (s === 0) ev[proto + 'Next'] = t;
      }
    });
    const rest = o.protos.filter(together);
    const calls = rest.flatMap(proto => [0, 1, 2].map(s => ({proto, s, t0: .3 + rest.indexOf(proto) * .5 + (o.protos.length > rest.length ? .5 : 0) + s * .7})));
    calls.sort((a, b) => a.t0 - b.t0);
    if (rest.length < o.protos.length) road = -9;
    const got = {};
    for (const c of calls) (got[c.proto] ||= []).push({s: c.s, t: request(c.proto, c.s, c.t0)});
    for (const proto of rest) responses(proto, got[proto]);
    parcels.forEach(p => { p.from = p.keys[0].t; p.to = p.keys[p.keys.length - 1].t; });
    return {parcels, ev, end: Math.max(...parcels.map(p => p.to)) + 1.2};
  }

  /* The place of a parcel at the time t: between two key frames, or null when it is not on the way. */
  function at(p, t) {
    if (t < p.from || t > p.to) return null;
    let i = 1; while (i < p.keys.length - 1 && p.keys[i].t < t) i++;
    const a = p.keys[i - 1], b = p.keys[i], f = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 1;
    return {a, b, f, form: a.form};
  }
  return {rules, simulate, at, STREAMS, PARTS};
})();
if (typeof module !== 'undefined') module.exports = MODEL;

/*
 * The two PHP workshops: classic mode builds the framework for every request, worker mode builds it once.
 * simulateWorker() returns {parcels, builds, ev, end}; builds = [{who, from, up, down, gone}] in seconds.
 */
const WORKSHOP = (() => {
  const BUILD = 1.6, ANSWER = .7, TEAR = .5, GAP = 2.2, WAY = 1.0;
  function simulateWorker() {
    const parcels = [], builds = [], ev = {};
    builds.push({who: 'warm', from: .2, up: .2 + BUILD, down: 0, gone: 0});   /* before the first request */
    const free = {classic: 0, warm: 0};
    function call(s, t0) {
      let end = 0;
      for (const who of ['classic', 'warm']) {
        const come = t0 + WAY, begin = Math.max(come, free[who]);
        let ready = begin;
        if (who === 'classic') {
          ready = begin + BUILD;
          builds.push({who, from: begin, up: ready, down: ready + ANSWER, gone: free.classic = ready + ANSWER + TEAR});
        }
        const out = ready + ANSWER;
        if (who === 'warm') free.warm = out + .2;
        parcels.push({id: `${who}-${s}-req`, who, s, kind: 'req', keys: [{t: t0, at: 'core', form: 'core'}, {t: come, at: 'work', form: 'core'}, {t: begin + .01, at: 'work', form: 'core'}]});
        parcels.push({id: `${who}-${s}-res`, who, s, kind: 'res', keys: [{t: out, at: 'work', form: 'core'}, {t: out + WAY, at: 'core', form: 'core'}]});
        if (s === 0) ev[who + 'Out'] = out;
        end = Math.max(end, out + WAY);
      }
      return end;
    }
    let t = 2.4;
    for (let s = 0; s < 3; s++) { if (s === 1) ev.second = t; ev.third = call(s, t); t += GAP + 1.6; }
    /* A changed file: the worker leaves its loop, a new process builds the framework once more. */
    const first = builds[0];
    ev.edit = ev.third + .4;
    first.down = ev.edit + 1.2; first.gone = first.down + TEAR;
    ev.rebuilt = first.gone + .2 + BUILD;
    builds.push({who: 'warm', from: first.gone + .2, up: ev.rebuilt, down: 0, gone: 0});
    ev.fourth = ev.rebuilt + .6;
    call(3, ev.fourth);
    parcels.forEach(p => { p.from = p.keys[0].t; p.to = p.keys[p.keys.length - 1].t; });
    return {parcels, builds, ev, end: Math.max(...parcels.map(p => p.to)) + 1.2};
  }
  /* How much of the framework stands at the time t, 0..1. */
  function built(sim, who, t) {
    let v = 0;
    for (const b of sim.builds) if (b.who === who && t >= b.from) {
      if (t < b.up) v = (t - b.from) / (b.up - b.from);
      else if (!b.down || t < b.down) v = 1;
      else v = t < b.gone ? 1 - (t - b.down) / (b.gone - b.down) : 0;
    }
    return v;
  }
  return {simulateWorker, built};
})();
if (typeof module !== 'undefined') module.exports.WORKSHOP = WORKSHOP;
