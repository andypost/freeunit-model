/* One request on both sides: nginx.js for the file of the player, engine.js for the configuration of FreeUnit.
   A probe carries its own picture of the disk: "yes" files are there, "no" files are not. */
import * as Nginx from './nginx.js';
const E = globalThis.Engine || Engine, {get} = E;

/* The script that the PHP module of FreeUnit runs, after nxt_php_sapi.c */
function script(root, end, path) {
  const a = get(root, 'applications', end.app); if (get(a, 'type')?.v?.split(' ')[0] !== 'php') return null;
  const t = end.target ? get(a, 'targets', end.target) : a, dir = (get(t, 'root')?.v || '').replace(/\/+$/, ''), one = get(t, 'script')?.v;
  if (one) return dir + '/' + one.replace(/^\/+/, '');
  const i = path.indexOf('.php/'); if (i >= 0) return dir + path.slice(0, i + 4);
  if (path.endsWith('/')) return dir + path + (get(t, 'index')?.v || 'index.php');
  return dir + path;
}
const there = (disk, f) => E.onDisk(disk, f);
/* Both ends in the same words. A program that is not on the disk answers 404 on both sides. */
export function mine(root, sent, disk) {
  const e = sent.end;
  if (e.kind === 'app') {
    const f = script(root, e, sent.request.path); if (f === null) return 'app ' + e.app;
    const is = there(disk, f); if (is === 'ask') return {ask: f}; if (is === 'dir') return '301 ' + sent.request.path + '/'; if (is === 'no') return '404'; return /\.php$/.test(f) ? 'php ' + f : '503';
  }
  if (e.kind === 'proxy') return 'proxy ' + e.to.replace(/\/$/, '');
  if (e.kind === 'upstream') return 'proxy http://' + e.to;
  if (e.kind === 'ask') return {ask: e.file};
  return E.key(e);
}
export function theirs(sent, disk) {
  const e = sent.end;
  if (e.kind === 'ask') return {ask: e.file};
  if (e.kind === 'php') { const is = there(disk, e.script); if (is === 'ask') return {ask: e.script}; return is === 'file' ? 'php ' + e.script : '404'; }
  return Nginx.key(e);
}

/* ---- requests worth asking ---- */
/* A text that a regular expression takes: the shortest way through it. Wrong guesses are thrown away by the caller. */
export function sample(src, pick = 0) {
  let i = src.startsWith('(?i)') ? 4 : 0, n = 0;
  const one = () => {                                 /* one piece */
    const c = src[i++];
    if (c === '(') {
      let skip = false;
      if (src[i] === '?') { if (/^\?(=|!|<=|<!)/.test(src.slice(i))) { skip = true; } i = src[i + 1] === ':' ? i + 2 : /^\?P?<\w+>/.test(src.slice(i)) ? i + /^\?P?<\w+>/.exec(src.slice(i))[0].length : i + (src[i + 2] === '=' || src[i + 2] === '!' ? 3 : 2); }
      const t = all(); i++; return skip ? '' : t;
    }
    if (c === '[') { const not = src[i] === '^'; if (not) i++; let set = ''; do { if (src[i] === '\\') { set += esc(src[++i]); i++; } else set += src[i++]; } while (i < src.length && src[i] !== ']'); i++; const m = /^(.)-(.)/.exec(set); return not ? [...'az0_'].find(x => !set.includes(x) && !/[a-z]-[a-z]/.test(set)) || '0' : m ? m[1] : set[0]; }
    if (c === '\\') return esc(src[i++]);
    if (c === '.') return 'x'; if (c === '^' || c === '$') return '';
    return c;
  };
  const esc = c => ({d: '1', w: 'a', s: ' ', S: 'a', D: 'a', b: '', W: '-'})[c] ?? c;
  const all = () => {                                 /* alternatives up to ")" */
    const ways = ['']; let k = 0;
    while (i < src.length && src[i] !== ')') {
      if (src[i] === '|') { i++; ways[++k] = ''; continue; }
      const t = one(), q = /^([*+?]|\{(\d+)[^}]*\})\??/.exec(src.slice(i)); if (q) i += q[0].length;
      ways[k] += !q || q[1] === '+' ? t : q[1] === '?' || q[1] === '*' ? (pick % 2 ? t : '') : t.repeat(+q[2]);
    }
    return ways[(pick + n++) % ways.length];
  };
  return all();
}
const COMMON = ['/', '/index.php', '/index.html', '/about', '/about/', '/style.css', '/img/logo.png', '/app.js', '/admin.php', '/index.php/page', '/.env', '/.git/config', '/robots.txt', '/news/item-1?page=2', '/file.txt', '/backup.sql'];
/* [{target, method, title}]: for every location at least one request that it takes, then the common ones */
export function requests(plan) {
  const out = new Map(), blind = [], s = plan.server, add = (target, method = 'GET') => { const k = method + target; if (!out.has(k) && out.size < 80 && /^\/[^\s]*$/.test(target)) out.set(k, {target, method}); };
  const open = {files: [], none: [], open: false}, walk = c => c.locs.flatMap(l => [l, ...walk(l)]);
  for (const l of walk(s)) {
    if (l.name[0] === '@') continue;
    const hits = t => { try { return Nginx.send(s, {target: t}, open).trace.some(x => x.at === 'location' && x.line === l.line); } catch (e) { return false; } };
    let tries = [];
    if (l.mod === '=') tries = [l.name];
    else if (l.mod[0] !== '~') tries = [l.name, l.name.replace(/\/$/, ''), l.name.replace(/\/$/, '') + '/file', l.name.replace(/\/$/, '') + '/file.txt'];
    else { for (let k = 0; k < 24; k++) { const x = sample(l.name, k); for (const y of [x.replace(/^\/?/, '/file'), x, x + 'x', x.replace(/^\/?/, '/'), '/dir' + x.replace(/^\/?/, '/')]) tries.push(encodeURI(y).replace(/[?#]/g, encodeURIComponent)); } }
    let n = 0; for (const t of new Set(tries)) if (t && hits(t)) { add(t); if (l.mod[0] === '~' && ++n > 1) break; }
    if (![...tries, ...COMMON].some(t => t && hits(t))) blind.push({line: l.line, title: l.title});
  }
  COMMON.forEach(t => add(t)); add('/', 'POST'); add('/style.css', 'POST');
  return {list: [...out.values()], blind};
}
/* Every request with every picture of the disk that matters to one of the two sides */
export function probes(plan, root, known = [], max = 200) {
  const {list, blind} = plan.asked ||= requests(plan), out = [], unknown = [];
  const go = (ask, disk, depth) => {
    const n = Nginx.send(plan.server, ask, disk), want = theirs(n, disk);
    if (want === 'unknown') { unknown.push({ask, what: n.end.what}); return; }
    let next = want.ask; if (!next) { const s = E.send(root, ask, disk), m = mine(root, s, disk); next = m.ask; }
    if (next && disk.files.some(f => next.startsWith(f + '/') || f.startsWith(next + '/'))) { go(ask, {...disk, none: [...disk.none, next]}, depth); return; }
    if (next && depth < 5) { go(ask, {...disk, files: [...disk.files, next]}, depth + 1); go(ask, {...disk, none: [...disk.none, next]}, depth + 1); return; }
    if (next || out.length >= max) return;
    out.push({...ask, want, disk, line: n.trace.findLast(t => t.line && t.at !== 'try_files')?.line, trace: n.trace});
  };
  for (const a of list) go(a, {files: known, none: [], open: true}, 0);
  return {list: out, blind, unknown};
}
/* The answer of FreeUnit in the words of the probe */
export const now = (root, p) => { const s = E.send(root, p, p.disk), m = mine(root, s, p.disk); return {sent: s, key: m.ask ? 'ask' : m}; };
/* Files that the answer stands on: the front controller is on every working site */
export const fronts = root => { const out = []; for (const a of get(root, 'applications')?.m?.values() || []) for (const t of [a, ...(get(a, 'targets')?.m?.values() || [])]) if (get(t, 'script') && get(t, 'root')) out.push(get(t, 'root').v.replace(/\/+$/, '') + '/' + get(t, 'script').v.replace(/^\/+/, '')); return [...new Set(out)]; };
/* Why the two differ, where the reason is known and no order of rules helps */
export function why(p, got) {
  if (/^30[12] .*\/(\?|$)/.test(got) && !/^30/.test(p.want)) return 'folder';
  if (p.want === '405') return 'method';
  if (/^30[12] .*\/(\?|$)/.test(p.want) && !/^30/.test(got)) return 'slash';
  if (p.trace.some(t => t.at === 'error_page')) return 'error';
  if (p.trace.some(t => t.at === 'index')) return 'index';
  return '';
}
/* How many requests get the same answer, whatever is on the disk */
export function judge(plan, root, known) {
  const p = probes(plan, root, known), all = new Set(), bad = new Set();
  for (const x of p.list) { const k = x.method + ' ' + x.target; all.add(k); x.got = now(root, x); if (x.got.key !== x.want) bad.add(k); }
  return {...p, total: all.size, same: all.size - bad.size};
}

/* ---- what to change ---- */
const walk = c => c.locs.flatMap(l => [l, ...walk(l)]);
const uri = l => l.mod === '=' ? l.name : l.mod[0] === '~' ? '~' + (l.mod === '~*' ? '(?i)' : '') + l.name : l.name + '*';
const address = s => /^(\d{1,3}\.){3}\d{1,3}(:\d+)?$/.test(s) ? s.includes(':') ? s : s + ':80' : null;
/* The goal of a rule that gives the answer of nginx: {action, upstream?} or null */
function goal(plan, l, end) {
  const have = n => l.d.findLast(d => d.name === n && d.args.length);
  if (end.kind === 'proxy') {
    if (end.path || !/^http:/.test(end.to)) return null;                  /* a proxy_pass that changes the path has no short equal */
    const u = plan.upstreams[end.name];
    if (u) { const servers = {}; for (const s of u) { const a = address(s.args[0]), w = s.args.find(x => /^weight=\d+$/.test(x)); if (!a) return null; servers[a] = w ? {weight: +w.slice(7)} : {}; } return {action: {pass: 'upstreams/' + encodeURIComponent(end.name)}, upstream: [end.name, servers]}; }
    if (/^http:\/\/unix:/.test(end.to)) return {action: {proxy: end.to}};
    const a = address(end.name.replace(/^localhost(?=:|$)/, '127.0.0.1')); return a ? {action: {proxy: 'http://' + a}} : null;
  }
  const ret = have('return');
  if (ret && end.kind === 'redirect') { const to = ret.args.at(-1); if (/\$(?!(request_uri|uri|host)\b)/.test(to)) return null; return {action: {return: end.status, location: to.replace(/\$(\w+)/g, '${$1}')}}; }
  if (end.kind === 'status' && (ret || l.d.some(d => d.name === 'deny'))) return {action: {return: end.status}};
  return null;
}
const indent = (o, n) => JSON.stringify(o, null, 4).replace(/\n/g, '\n' + ' '.repeat(n));
/* Tries single changes of the text and names the best one: {what: 'add' | 'fallback' | 'move', text, same, ...} */
export function suggest(text, root, plan, known, base) {
  const road = get(root, 'routes'); if (road?.t !== 'array') return null;
  let best = null;
  const attempt = (next, about) => { let r; try { r = E.parse(next); } catch (e) { return; } if (E.check(r).length) return; const {same} = judge(plan, r, known); if (same > base.same && (!best || same > best.same)) best = {...about, text: next, same, now: base.same, total: base.total}; };
  const withUpstream = (t, u) => { if (!u || get(root, 'upstreams', u[0])) return t; const up = get(root, 'upstreams'); if (up) { const at = up.from + 1; return t.slice(0, at) + `\n        ${JSON.stringify(u[0])}: ${indent({servers: u[1]}, 8)}${up.m.size ? ',' : '\n    '}` + t.slice(at); } const at = root.from + 1; return t.slice(0, at) + `\n    "upstreams": ${indent({[u[0]]: {servers: u[1]}}, 4)},` + t.slice(at); };
  const bad = base.list.filter(p => p.got.key !== p.want), seen = new Set();
  for (const p of bad) {
    const l = walk(plan.server).find(x => x.line === p.trace.findLast(t => t.at === 'location')?.line); if (!l) continue;
    const end = Nginx.send(plan.server, p, p.disk).end, g = goal(plan, l, end); if (!g) continue;
    const say = JSON.stringify(g.action);
    if (l.name[0] !== '@' && p.trace.filter(t => t.at === 'location').length === 1) {
      const k = 'a' + uri(l) + say; if (seen.has(k)) continue; seen.add(k);
      const step = {match: {uri: uri(l)}, action: g.action}; if (!l.mod && l.name === '/') delete step.match;
      road.a.forEach((s, i) => attempt(withUpstream(text.slice(0, s.from) + indent(step, 8) + ',\n        ' + text.slice(s.from), g.upstream), {what: 'add', uri: uri(l), action: g.action, place: i + 1, line: l.line}));
      const last = road.a.at(-1); if (last && get(last, 'match')?.m?.size) attempt(withUpstream(text.slice(0, last.to) + ',\n        ' + indent(step, 8) + text.slice(last.to), g.upstream), {what: 'add', uri: uri(l), action: g.action, place: road.a.length + 1, line: l.line});
    } else road.a.forEach((s, i) => {
      const k = 'f' + i + say, act = get(s, 'action'); if (seen.has(k) || !get(act, 'share') || get(act, 'fallback')) return; seen.add(k);
      attempt(withUpstream(text.slice(0, act.to - 1).replace(/\s*$/, '') + `,\n                "fallback": ${indent(g.action, 16)}\n            }` + text.slice(act.to), g.upstream), {what: 'fallback', action: g.action, place: i + 1, line: l.line});
    });
  }
  for (let f = 0; f < road.a.length; f++) for (let t = 0; t < road.a.length; t++) if (f !== t && bad.length) attempt(E.move(text, road, f, t), {what: 'move', from: f + 1, to: t + 1});
  return best;
}
export const plan = text => { const p = Nginx.plan(text); return {...p, server: p.servers[0]}; };
/* The answer of nginx to one request, for the page */
export const ask = (plan, a, disk) => { const s = Nginx.send(plan.server, a, disk); return {key: theirs(s, disk), what: s.end.what, line: s.trace.findLast(t => t.line && t.at !== 'try_files')?.line}; };
