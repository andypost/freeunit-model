'use strict';
/*
 * Configurations of frameworks from the documentation: the way of a request and advice by fixed rules. No drawing here, configs-page.js draws.
 * The rules of the router itself are in engine.js, a copy of config-map/engine.js. frameworks/<id>.json: {id, name, from, config, disk, asks}.
 */
const CONFIGS = (() => {
  const E = typeof Engine !== 'undefined' ? Engine : require('./engine.js'), RULES = typeof ADVISE !== 'undefined' ? ADVISE : require('./advice.js'), shares = RULES.shares, copy = x => JSON.parse(JSON.stringify(x));
  const text = config => JSON.stringify(config, null, 4), tree = config => E.parse(text(config));

  /* The address of a file: where the share puts "$uri". */
  const address = (config, file) => shares(config).flatMap(a => a.share).filter(s => s.endsWith('$uri') && file.startsWith(s.slice(0, -4) + '/')).map(s => file.slice(s.length - 4))[0];
  /* Scripts and hidden files that a visitor can read as they are. */
  const open = (fw, config) => { const root = tree(config); return fw.disk.filter(f => /\.php$|\/\.[^/]+$/.test(f)).map(f => address(config, f)).filter(u => u && E.send(root, {target: u}, {files: fw.disk}).end.kind === 'file'); };

  /* What each advice of advice.js changes. Each one is tried on a real FreeUnit by record/frameworks.py. */
  const APPLY = {
    types: c => { for (const a of shares(c)) a.types ??= ['image/*', 'text/css', 'text/plain', 'application/javascript', 'font/*']; },
    processes: c => { for (const a of Object.values(c.applications)) a.processes ??= {max: 8, spare: 2, idle_timeout: 20}; },
    cache: c => { for (const a of shares(c)) a.response_headers ??= {'Cache-Control': 'max-age=3600'}; }
  };
  const ADVICE = Object.keys(APPLY).map(id => ({id, n: RULES.TEXTS[id][0], why: RULES.TEXTS[id][1], apply: APPLY[id], due: (fw, c) => RULES(c).some(x => x.rule === id) ? {f: open(fw, c).join(', ')} : null}));
  /* The configuration of the documentation with the chosen advice in it. */
  function make(fw, chosen = []) { const c = copy(fw.config); for (const a of ADVICE) if (chosen.includes(a.id) && a.due(fw, c)) a.apply(c); return c; }
  const advice = (fw, config = fw.config) => ADVICE.map(a => ({...a, gap: a.due(fw, config)})).filter(a => a.gap);

  /* One request: which rule took it, the sentences that tell the way, and how it ends. */
  function walk(fw, config, target) {
    const root = tree(config), bad = E.check(root); if (bad.length) throw new Error(`${fw.id}: ${bad[0].detail}`);
    const r = E.send(root, {target}, {files: fw.disk}), say = [], add = (s, v) => say.push({s, v}); let rule = null, fallback = false, file = null;
    for (const t of r.trace) {
      if (t.at === 'step') {
        const i = t.i + 1, last = t.tests.at(-1), not = last?.by?.v?.[0] === '!';
        if (t.ok) { rule = t.i; add(t.all ? 'Rule {i} takes everything that is left.' : last.by ? 'Rule {i} fits: {p}' : 'Rule {i} fits.', {i, p: last?.by?.v}); }
        else if (not) add('Rule {i} leaves this address out: {p}', {i, p: last.by.v});
        else add('Rule {i} does not fit. Patterns in it: {n}.', {i, n: E.list(E.get(t.node, 'match', last.k)).length});
      }
      if (t.at === 'share') { file = t; add(t.is === 'file' ? 'The file is there, and the router gives it out by itself: {f}' : 'There is no such file: {f}', {f: t.file}); }
      if (t.at === 'fallback') { if (!file) add('The list of types refuses this file.', {}); fallback = true; add('So the request takes the spare way.', {}); }
      if (t.at === 'app') add(r.end.target === 'index' ? 'The application always starts index.php and gives it the address.' : 'The application starts the script named in the address.', {});
    }
    /* the script of the address is looked for inside "root" of the entrance */
    const from = r.end.kind === 'app' && config.applications[r.end.app].targets?.[r.end.target], script = from && !from.script && /^.*?\.php/.exec(r.request.path)?.[0];
    const lost = !!script && !fw.disk.includes(from.root.replace(/\/$/, '') + script); if (lost) add('There is no such script, so PHP answers 404.', {});
    if (r.end.kind === 'status') add('The router answers {n} by itself, the application does not hear of it.', {n: r.end.status});
    const secret = r.end.kind === 'file' && open(fw, config).includes(target); if (secret) add('Careful: this is the source of a script, open for everybody.', {});
    return {key: E.key(r.end), end: r.end, rule, fallback, say, secret, lost, path: r.request.path};
  }
  /* Requests of the framework that get another answer than with the configuration of the documentation. */
  const changed = (fw, config) => fw.asks.map(ask => ({ask, before: walk(fw, fw.config, ask), after: walk(fw, config, ask)})).filter(x => x.before.key !== x.after.key);

  /* The question for a language model: the configuration, what it does now, and what the answer must keep. */
  const question = fw => `You tune the configuration of the application server FreeUnit (a fork of NGINX Unit) for ${fw.name}.

The configuration from the documentation:
${text(fw.config)}

Files on the disk:
${fw.disk.join('\n')}

What requests get now:
${fw.asks.map(a => `${a} -> ${walk(fw, fw.config, a).key}`).join('\n')}

Found by fixed rules:
${RULES(fw.config).map(a => `${a.level} ${a.rule} at ${a.path}`).join('\n')}

Improve it. Keep "listeners" as they are. Keep "type", "root", "targets" and "script" of the application. "routes" stays one array of at most 8 rules. Every request keeps its answer, except that the source of a script must never be given out. In the application you may add "processes" and "limits". A share may get "types" (MIME types, .js is application/javascript) and "response_headers".
Say in at most three short sentences what you changed and why. Then give the whole new configuration as one block \`\`\`json.`;

  const same = (a, b) => typeof a !== 'object' || !a || !b ? a === b : typeof b === 'object' && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => same(a[k], b[k]));
  const whole = (v, min) => Number.isInteger(v) && v >= min;
  /* The answer of a model is only a proposal. {config, notes} when it may be shown, {s, v} says why not. */
  function judge(fw, answer) {
    const block = /```(?:json)?\s*\n([\s\S]*?)```/.exec(answer)?.[1] ?? answer.slice(answer.indexOf('{'), answer.lastIndexOf('}') + 1), no = (s, v = {}) => ({s, v});
    let config, root;
    try { config = JSON.parse(block); root = tree(config); } catch (e) { return no('There is no whole configuration in the answer.'); }
    const bad = E.check(root); if (bad.length) return no('FreeUnit would refuse it: {t}', {t: bad[0].detail});
    if (!Array.isArray(config.routes) || !config.routes.length || config.routes.length > 8) return no('The rules have another form than was asked for.');
    if (!same(config.listeners, fw.config.listeners)) return no('It changes the listeners, that was not asked for.');
    const apps = fw.config.applications, odd = Object.keys(config).filter(k => !['listeners', 'routes', 'applications'].includes(k));
    if (!same(Object.keys(apps), Object.keys(config.applications || {})) || Object.keys(apps).some(n => Object.keys(apps[n]).some(k => !same(apps[n][k], config.applications[n][k])))) return no('It changes the application itself, that was not asked for.');
    for (const a of Object.values(config.applications)) {
      const p = a.processes; if (p !== undefined && !whole(p, 1) && !(p && typeof p === 'object' && Object.keys(p).every(k => ['max', 'spare', 'idle_timeout'].includes(k) && whole(p[k], k === 'max' ? 1 : 0)) && (p.spare ?? 0) <= (p.max ?? 1))) return no('FreeUnit would refuse it: {t}', {t: '"processes"'});
      odd.push(...Object.keys(a).filter(k => !['type', 'targets', 'processes'].includes(k)));
    }
    /* the requests of the page and every file on the disk */
    const asks = [...new Set([...fw.asks, ...fw.disk.map(f => address(fw.config, f)).filter(Boolean)])];
    for (const ask of asks) {
      const old = walk(fw, fw.config, ask), now = walk(fw, config, ask);
      if (now.secret) return no('It still gives out the source of a script: {a}', {a: ask});
      /* an application also has to get the same address: after a "rewrite" it would start another script or none */
      if ((old.key !== now.key || now.end.kind === 'app' && old.path !== now.path) && !old.secret) return no('It breaks a request: {a}', {a: ask});
    }
    return {config, count: asks.length, odd};
  }

  /* "yii-5-types.cache": the framework, the request and the chosen advice, for the address of the page. */
  const toName = (fw, ask, chosen) => [fw.id, fw.asks.indexOf(ask), ...(chosen.length ? [chosen.join('.')] : [])].join('-');
  function fromName(name, all) {
    const [id, n, more = ''] = name.split('-'), fw = all.find(f => f.id === id);
    return fw && fw.asks[n] ? {fw, ask: fw.asks[n], chosen: ADVICE.map(a => a.id).filter(a => more.split('.').includes(a))} : null;
  }
  return {ADVICE, shares, make, advice, walk, changed, text, toName, fromName, question, judge};
})();
if (typeof module !== 'undefined') module.exports = CONFIGS;
