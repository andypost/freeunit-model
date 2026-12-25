'use strict';
/*
 * "Build a router": what a server with these modules does with a request. No drawing here.
 * assemble(options) is checked by tests.mjs against truth.json, the answers of real builds of unitd (record/record.py).
 *
 *   options: build  'release' | 'static' | 'files'       1.37.3 | the draft, all inside | the draft, modules as files
 *            tls    'none' | 'one' | 'two' | 'named'     the locks in the slot; 'named' = two files and --tls-module
 *            h2     true | false                         the module of HTTP/2 is there
 *            config 'plain' | 'tls' | 'http2'            the listener
 *            want   'h1' | 'h2' | 'h3'                   the newest protocol that the browser knows
 *   answer:  options  the same after impossible choices are taken away
 *            open     the server took the configuration; error is its own answer if not
 *            speaks   'h1' | 'h2' | null
 *            say      English texts, one for each stop
 *            log      alerts in the log of the server
 */
const ASSEMBLE = (() => {
  const CHOICES = {
    build: [['release', 'Release 1.37.3'], ['static', 'Draft, all inside'], ['files', 'Draft, modules as files']],
    tls: [['none', 'No lock'], ['one', 'One lock'], ['two', 'Two files'], ['named', 'Two files and a name']],
    h2: [[false, 'Not there'], [true, 'There']],
    config: [['plain', 'Without TLS'], ['tls', 'With TLS'], ['http2', 'With TLS and "http2"']],
    want: [['h1', 'HTTP/1.1'], ['h2', 'HTTP/2'], ['h3', 'HTTP/3']]
  };
  const START = {build: 'release', tls: 'one', h2: false, config: 'tls', want: 'h2'};

  /* Can this value be chosen now? */
  function can(o, key, value) {
    if (key === 'tls') return o.build === 'files' || value === 'one' || (value === 'none' && o.build === 'static');
    if (key === 'h2') return !value || o.build === 'files' || (o.build === 'static' && o.tls !== 'none');   /* ./configure --h2 needs TLS */
    return true;
  }
  function clean(from) {
    const o = {...START, ...from};
    if (!can(o, 'tls', o.tls)) o.tls = 'one';
    if (!can(o, 'h2', o.h2)) o.h2 = false;
    return o;
  }

  function refusal(o, lock) {
    if (o.config === 'plain') return null;
    if (o.build === 'files') return lock ? null : ['The TLS module is not loaded, so "tls" cannot be used.', o.tls === 'two' ? 'Two locks and no name: the server takes neither of them.' : 'There is no lock in the slot.'];
    if (!lock) return ['Unknown parameter "tls".', 'This server was built without TLS.'];
    if (o.config === 'http2' && o.build === 'release') return ['Unknown parameter "http2".', 'The release does not know this option yet.'];
    if (o.config === 'http2' && !o.h2) return ['Unit is built without the "http2" option support.', 'This server was built without HTTP/2.'];
    return null;
  }

  function assemble(from) {
    const o = clean(from), lock = o.tls === 'one' || o.tls === 'named', no = refusal(o, lock), log = [], say = [];
    if (o.build === 'files') {
      if (!o.h2) log.push('no HTTP/2 module: no accessible file matches "modules/http2*.proto.so"');
      if (o.tls === 'none') log.push('no TLS module: no accessible file matches "modules/*.tls.so"');
      if (o.tls === 'two') log.push('no TLS module is loaded: more than one file matches "modules/*.tls.so": "modules/openssl3.tls.so" and "modules/openssl4.tls.so"; choose one with --tls-module NAME');
    }
    const r = {options: o, lock, open: !no, error: no && no[0], speaks: null, say, log};
    if (no) { say.push(no[1], 'The server refuses the configuration, so this door does not open.'); return r; }
    r.speaks = o.config === 'http2' && o.h2 && o.want !== 'h1' ? 'h2' : 'h1';
    if (o.want === 'h3') say.push('Nobody answers at the gate of QUIC, so the browser takes an older protocol.');
    say.push(o.config === 'plain' ? 'This listener has no TLS. The letter goes in as it is.' : 'TLS opens the envelope and asks which protocol the browser wants.');
    if (r.speaks === 'h2') say.push('Both sides know HTTP/2, so they take it.');
    else if (o.want === 'h1') say.push('The browser knows only HTTP/1.1.');
    else if (o.config === 'plain') say.push('Browsers use HTTP/2 only over TLS, so this is HTTP/1.1.');
    else if (o.config === 'http2') say.push('The option is on, but the file of HTTP/2 is missing. The server writes an alert into the log and offers only HTTP/1.1.');
    else say.push('The listener does not offer HTTP/2, so they take HTTP/1.1.');
    say.push('Behind the house of the protocol the road is the same for all.');
    return r;
  }

  /* What a person types to get this server. */
  function recipe(o) {
    const tls = o.tls !== 'none', on = {pass: 'routes'};
    if (o.config !== 'plain') on.tls = {certificate: 'shop', ...(o.config === 'http2' ? {http2: true} : {})};
    const lines = o.build === 'files' ? ['./configure --tls-module --h2-module', ...(tls ? ['./configure openssl'] : []), ...(o.h2 ? ['./configure http2'] : [])]
      : ['./configure' + (tls ? ' --openssl' : '') + (o.h2 ? ' --h2' : '')];
    return {build: [...lines, 'make', 'unitd' + (o.tls === 'named' ? ' --tls-module openssl3' : '')].join('\n'), config: JSON.stringify({listeners: {'*:443': on}}, null, 2).replace('*:443', o.config === 'plain' ? '*:80' : '*:443')};
  }

  const GOALS = [
    {id: 'talk', n: 'Let the browser speak HTTP/2.', done: r => r.speaks === 'h2'},
    {id: 'away', n: 'Take the HTTP/2 module away so that the door still opens with "http2" switched on.', done: r => r.open && r.options.config === 'http2' && !r.options.h2},
    {id: 'locks', n: 'Put two locks in the slot and open the door with TLS all the same.', done: r => r.open && r.options.config !== 'plain' && r.options.tls === 'named'}
  ];

  /* The way of one letter for the 3D scene, in the form of MODEL.simulate() (model.js). */
  function way(r) {
    const proto = r.speaks || 'h1', walk = (list, form) => list.map(([t, at, f]) => ({t, at, form: f || form})), one = (kind, keys) => ({id: `${proto}-0-${kind}`, proto, s: 0, k: 0, kind, lost: false, keys, from: keys[0].t, to: keys.at(-1).t});
    const parcels = r.open ? [
      one('req', walk([[0, 'client', 'wire'], [2.3, 'gate', 'wire'], [3.3, 'house', 'wire'], [4.1, 'house'], [4.9, 'table'], [5.7, 'exit'], [6.5, 'core'], [7.3, 'work']], 'core')),
      one('res', walk([[8.2, 'work'], [9, 'core'], [9.8, 'house'], [10.3, 'house', 'wire'], [11.3, 'gate', 'wire'], [13.6, 'client', 'wire']], 'core'))
    ] : [one('req', walk([[0, 'client'], [2.3, 'gate'], [3.3, 'gate'], [5.6, 'client']], 'wire'))];
    return {parcels, ev: {}, end: parcels.at(-1).to + 1.2};
  }
  /* The choices as a name for the address, "files-one-yes-http2-h2": the link opens the same server on another device. */
  const KEYS = Object.keys(CHOICES), word = v => v === true ? 'yes' : v === false ? 'no' : v;
  const toName = o => KEYS.map(k => word(o[k])).join('-');
  function fromName(name) {
    const w = name.split('-'), o = {};
    if (w.length !== KEYS.length) return null;
    for (const [i, k] of KEYS.entries()) { const c = CHOICES[k].find(x => word(x[0]) === w[i]); if (!c) return null; o[k] = c[0]; }
    return clean(o);
  }
  return {toName, fromName, CHOICES, START, GOALS, can, clean, assemble, recipe, way};
})();
if (typeof module !== 'undefined') module.exports = ASSEMBLE;
