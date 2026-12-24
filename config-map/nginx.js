/* What nginx answers to one request, from the text of its configuration: which location takes it and where it ends.
   Written after the phases of nginx 1.24 (rewrite, location, access, try_files, index, static) and compared with a real nginx by check/nginx.py.
   What it does not know, it does not guess: the answer is {kind: 'unknown', what}. */
import { parseNginx } from './migrate/index.js';

const E = globalThis.Engine || (typeof Engine === 'undefined' ? null : Engine);
class Unknown extends Error {}
class Ask extends Error {}
class Done extends Error { constructor(end) { super('done'); this.end = end; } }

/* These change the answer in ways that are not followed here. */
const STOP = /^(auth_\w+|satisfy|limit_except|post_action|disable_symlinks|dav_methods|random_index|empty_gif|flv|mp4|stub_status|js_\w+|perl\w*|\w+_by_lua\w*|modsecurity\w*|memcached_pass|image_filter|xslt_stylesheet|geoip2?|valid_referers|secure_link\w*|slice|if_modified_since|early_hints)$/;
const QUIET = /(^|\/)(mime\.types|(fastcgi|proxy|uwsgi|scgi)(_params|\.conf))$/;
const PASS = ['fastcgi_pass', 'proxy_pass', 'uwsgi_pass', 'scgi_pass', 'grpc_pass'];
/* snippets/fastcgi-php.conf of Debian and Ubuntu */
const DEBIAN = 'fastcgi_split_path_info ^(.+?\\.php)(/.*)$; try_files $fastcgi_script_name =404; set $path_info $fastcgi_path_info; fastcgi_param PATH_INFO $path_info; fastcgi_index index.php;';

const compiled = new Map();
function regex(src, flags = '') {
  const k = flags + src; if (compiled.has(k)) { const r = compiled.get(k); if (!r) throw new Unknown('~' + src); return r; }
  let s = src, f = flags; if (/^\(\?i\)/.test(s)) { s = s.slice(4); f = 'i'; }
  let r = null; try { r = new RegExp(s.replace(/\(\?P</g, '(?<'), f); } catch (e) { /* another kind of regex */ }
  compiled.set(k, r); if (!r) throw new Unknown('~' + src); return r;
}

/* ---- reading ---- */
export function plan(text) {
  const tree = parseNginx(text), missing = [], servers = [];
  const open = list => list.flatMap(d => {
    if (d.name !== 'include') return [d.block ? {...d, block: open(d.block)} : d];
    const f = d.args[0] || '';
    if (/snippets\/fastcgi-php\.conf$/.test(f)) return parseNginx(DEBIAN).map(x => ({...x, line: d.line}));
    if (!QUIET.test(f)) missing.push({line: d.line, file: f});
    return [];
  });
  const place = (d, up, more) => {
    const c = {d: d.block, up, line: d.line, ...more};
    c.locs = c.d.filter(x => x.name === 'location' && x.block).map(x => {
      const [a, b] = x.args, mod = b === undefined ? (/^(=|\^~|~\*?)/.exec(a) || [''])[0] : a, name = b === undefined ? a.slice(mod.length) : b;
      return place(x, c, {mod, name, title: x.args.join(' ')});
    });
    return c;
  };
  const top = {d: open(tree), up: null}, http = top.d.find(d => d.name === 'http' && d.block), base = http ? {d: http.block, up: null} : {d: top.d.filter(d => d.name !== 'server'), up: null};
  for (const s of (http ? http.block : top.d)) if (s.name === 'server' && s.block) servers.push(place(s, base, {server: true}));
  if (!servers.length && top.d.some(d => d.name === 'location')) servers.push(place({block: top.d, line: 1}, null, {server: true}));
  const upstreams = {}; for (const u of (http ? http.block : top.d)) if (u.name === 'upstream' && u.block) upstreams[u.args[0]] = u.block.filter(x => x.name === 'server');
  return {servers, missing, upstreams};
}
const own = (c, name) => c.d.filter(d => d.name === name);
/* a directive that a level inherits as a whole when it has none of its own */
function near(c, name, also) { for (; c; c = c.up) { const l = c.d.filter(d => d.name === name || d.name === also); if (l.length) return {list: l, at: c}; } return null; }

/* ---- one request ---- */
export function send(server, ask, disk) {
  const trace = [], [, raw, q = ''] = /^([^?#]*)\??([^#]*)/.exec(ask.target), host = (ask.host || 'localhost').toLowerCase().replace(/:\d*$/, '');
  let method = ask.method || 'GET';
  const r = {uri: E.normal(raw), args: q, cap: [], vars: {}, internal: false, turns: 11, error: 0, code: 0, loc: server};
  const headers = (ask.headers || []).map(h => [h[0].toLowerCase(), h[1]]);
  const done = end => { throw new Done(end); };
  const status = (n, more = {}) => {
    /* error_page: a page of our own or a handler takes over, once */
    const pages = near(r.loc, 'error_page');
    if (n >= 300 && !r.error && pages) for (const p of pages.list) {
      const to = p.args.at(-1), set = p.args.slice(0, -1).find(a => a[0] === '='), codes = p.args.slice(0, -1).filter(a => a[0] !== '=');
      if (!codes.includes(String(n))) continue;
      trace.push({at: 'error_page', line: p.line, status: n, to});
      r.error = n; r.code = set === undefined ? n : +set.slice(1) || 0;
      if (/^(https?:\/\/|\$scheme)/.test(to)) done({kind: 'redirect', status: [301, 302, 303, 307, 308].includes(r.code) ? r.code : 302, to: fill(to)});
      if (to[0] === '@') return named(to);
      return inside(fill(to), 'error_page', true);
    }
    done({kind: 'status', status: n >= 300 ? n : r.code || n, ...more});
  };
  const root = () => {
    const x = near(r.loc, 'root', 'alias'), d = x?.list.at(-1);
    if (!d) return {path: '/etc/nginx/html', cut: 0};
    if (d.name === 'alias') { let l = x.at; while (l && !l.mod && !l.name) l = l.up; if (/^~/.test(l.mod)) return {path: fill(d.args[0]), whole: true}; return {path: fill(d.args[0]), cut: l.name.length, alias: true}; }
    return {path: fill(d.args[0]).replace(/\/$/, ''), cut: 0};
  };
  const file = () => { const x = root(); return x.whole ? x.path : x.path + r.uri.slice(x.cut); };
  const split = () => {
    const uri = r.uri.endsWith('/') ? r.uri + (near(r.loc, 'fastcgi_index')?.list.at(-1).args[0] || '') : r.uri, s = near(r.loc, 'fastcgi_split_path_info');
    const m = s && regex(s.list.at(-1).args[0]).exec(r.uri);
    return m ? [m[1], m[2] || ''] : [uri, ''];
  };
  function value(v) {
    if (/^\d$/.test(v)) return r.cap[v] ?? '';
    if (Object.hasOwn(r.vars, v)) return r.vars[v];
    const m = /^(arg|http|cookie)_(.+)$/.exec(v);
    if (m) {
      if (m[1] === 'http') return m[2] === 'host' ? ask.host || 'localhost' : headers.find(h => h[0].replace(/-/g, '_') === m[2])?.[1] ?? '';
      if (m[1] === 'arg') return r.args.split('&').map(a => a.split(/=(.*)/s)).find(a => a[0].toLowerCase() === m[2].toLowerCase() && a.length > 1)?.[1] ?? '';
      return (headers.find(h => h[0] === 'cookie')?.[1] || '').split(/;\s*/).map(a => a.split(/=(.*)/s)).find(a => a[0] === m[2])?.[1] ?? '';
    }
    const known = {uri: () => r.uri, document_uri: () => r.uri, request_uri: () => ask.target, args: () => r.args, query_string: () => r.args, is_args: () => r.args ? '?' : '', host: () => host, scheme: () => ask.tls ? 'https' : 'http',
      https: () => ask.tls ? 'on' : '', request_method: () => method, remote_addr: () => ask.source || '127.0.0.1', document_root: () => root().path, request_filename: file, fastcgi_script_name: () => split()[0], fastcgi_path_info: () => split()[1],
      content_type: () => headers.find(h => h[0] === 'content-type')?.[1] ?? '', status: null};
    if (!known[v]) throw new Unknown('$' + v);
    return known[v]();
  }
  const fill = s => s.replace(/\$(?:\{(\w+)\}|(\w+))/g, (all, a, b) => { const v = a || b; return !a && /^\d/.test(v) ? value(v[0]) + v.slice(1) : value(v); });
  const match = (re, s) => { const m = re.exec(s); if (m) { r.cap = m; Object.assign(r.vars, m.groups || {}); } return m; };
  /* 'file', 'dir' or 'no' */
  const look = path => {
    if (path.replace(/\/*$/, '/') === root().path.replace(/\/*$/, '/')) return 'dir';
    const is = E.onDisk(disk, path); if (is === 'dir') return 'dir';
    if (path.endsWith('/')) return disk.files.some(f => f.startsWith(path.replace(/\/+/g, '/'))) ? 'dir' : is === 'ask' ? ask0(path.replace(/\/+$/, '')) : 'no';
    if (is === 'ask') throw new Ask(path.replace(/\/+/g, '/'));
    return is;
  };
  const ask0 = path => { const is = E.onDisk(disk, path); if (is === 'ask') throw new Ask(path.replace(/\/+/g, '/')); return is === 'dir' ? 'dir' : 'no'; };

  /* ---- rewrite ---- */
  function truth(d) {
    const a = d.args.slice(); a[0] = a[0].replace(/^\(/, ''); a[a.length - 1] = a.at(-1).replace(/\)$/, ''); const w = a.filter(x => x !== '');
    const op = /^!?(-[fdex])(.*)$/.exec(w[0]);
    if (op) { const is = look(fill(op[2] || w[1])), ok = {'-f': is === 'file', '-d': is === 'dir', '-e': is !== 'no'}[op[1]]; if (ok === undefined) throw new Unknown('if ' + op[1]); return w[0][0] === '!' ? !ok : ok; }
    const v = fill(w[0]); if (w.length === 1) return v !== '' && v !== '0';
    const right = w.slice(2).join(' ');
    if (w[1] === '=') return v === fill(right); if (w[1] === '!=') return v !== fill(right);
    const t = /^(!?)~(\*?)$/.exec(w[1]); if (!t) throw new Unknown('if ' + w.join(' '));
    return !!match(regex(right, t[2] ? 'i' : ''), v) !== !!t[1];
  }
  const redirect = (code, to) => done({kind: 'redirect', status: code, to: /[^\x21-\x7e]/.test(to) ? encodeURI(to).replace(/%25([\da-f]{2})/gi, '%$1') : to});
  function rewrite(c) {                 /* true: stop this level */
    for (const d of c.d) {
      if (d.name === 'set') r.vars[d.args[0].slice(1)] = fill(d.args[1]);
      else if (d.name === 'break') { r.changed = false; return true; }
      else if (d.name === 'return') {
        trace.push({at: 'return', line: d.line});
        const [a, b] = d.args, code = /^\d+$/.test(a) ? +a : 302, to = /^\d+$/.test(a) ? b : a;
        if ([301, 302, 303, 307, 308].includes(code) && to !== undefined) redirect(code, fill(to));
        if (code === 444) done({kind: 'status', status: 444});
        if (to !== undefined) done({kind: 'status', status: r.code || code, why: 'return'});
        status(code, {why: 'return'});
      } else if (d.name === 'rewrite') {
        const [re, to, flag] = d.args;
        if (!match(regex(re), r.uri)) continue;
        trace.push({at: 'rewrite', line: d.line, from: r.uri});
        const i = to.indexOf('?'), path = fill(i < 0 ? to : to.slice(0, i)), more = i < 0 ? null : fill(to.slice(i + 1));
        const args = more === null ? r.args : to.endsWith('?') ? more.replace(/\?$/, '') : more + (r.args ? (more ? '&' : '') + r.args : '');
        if (/^(https?:\/\/|\$scheme)/.test(to) || flag === 'redirect' || flag === 'permanent') redirect(flag === 'permanent' ? 301 : 302, path + (args ? '?' + args : ''));
        if (path[0] !== '/') throw new Unknown('rewrite ' + d.args.join(' '));
        r.uri = path; r.args = args; r.changed = r.internal = r.moved = true;
        if (flag === 'break') { r.changed = false; r.broke = true; return true; }
        if (flag === 'last') return true;
      } else if (d.name === 'if' && d.block) {
        if (!truth(d)) continue;
        trace.push({at: 'if', line: d.line});
        const inner = {d: d.block, up: c, line: d.line, noname: true, locs: [], server: c.server}; r.loc = inner;
        if (rewrite(inner)) return true;
      }
    }
    return false;
  }

  /* ---- which location ---- */
  function find(c) {                    /* {loc, done} */
    const plain = c.locs.filter(l => ['', '=', '^~'].includes(l.mod) && l.name[0] !== '@');
    const exact = plain.find(l => l.mod === '=' && l.name === r.uri); if (exact) return {loc: exact, done: true};
    const slash = !plain.some(l => l.name === r.uri) && ['=', '', '^~'].map(m => plain.find(l => l.mod === m && l.name === r.uri + '/')).find(l => l && PASS.some(p => own(l, p).length));
    const best = plain.filter(l => l.mod !== '=' && r.uri.startsWith(l.name)).sort((a, b) => b.name.length - a.name.length)[0];
    if (slash) { trace.push({at: 'location', line: slash.line, title: slash.title}); r.loc = slash; if (!r.internal && near(slash, 'internal')) status(404); redirect(301, r.uri + '/' + (r.args ? '?' + r.args : '')); }
    let found = null;
    if (best) { found = find(best); found = {loc: found.loc || best, done: found.done}; if (found.done) return found; }
    if (best?.mod !== '^~') for (const l of c.locs) if (l.mod[0] === '~' && match(regex(l.name, l.mod === '~*' ? 'i' : ''), r.uri)) { const deep = find(l); return {loc: deep.loc || l, done: true}; }
    return found || {loc: null, done: false};
  }

  /* ---- the way through the phases ---- */
  const inside = (to, why, error) => {
    r.broke = false;
    if (--r.turns <= 0) done({kind: 'loop', status: 500});
    const i = to.indexOf('?'); r.uri = i < 0 ? to : to.slice(0, i); r.args = i < 0 ? '' : to.slice(i + 1); r.internal = true; if (error && method !== 'HEAD') method = 'GET';
    r.loc = server; r.changed = false; rewrite(server); return search();
  };
  const named = name => {
    if (--r.turns <= 0) done({kind: 'loop', status: 500});
    const l = server.locs.find(x => x.name === name); if (!l) done({kind: 'status', status: 500});
    r.internal = true; trace.push({at: 'location', line: l.line, title: name}); return enter(l);
  };
  function search() {
    r.changed = false;
    const {loc} = find(server); r.loc = loc || server; trace.push({at: 'location', line: r.loc.line, title: loc ? loc.title : ''});
    if (loc && !r.internal && near(loc, 'internal')) status(404);
    return enter(r.loc, !loc);
  }
  function enter(l, bare) {
    r.loc = l;
    if (!bare) rewrite(l);              /* the server's own rewrite directives have run already */
    if (r.changed) { if (--r.turns <= 0) done({kind: 'loop', status: 500}); r.loc = l; return search(); }
    return answer();
  }
  function access() {
    const x = near(r.loc, 'deny', 'allow'); if (!x) return;
    for (const d of x.list) { if (d.args[0] !== 'all') { if (d.args[0] === (ask.source || '127.0.0.1')) { if (d.name === 'deny') { trace.push({at: 'deny', line: d.line}); status(403); } return; } if (/^[\d.]+$/.test(d.args[0])) continue; throw new Unknown(d.name + ' ' + d.args[0]); } if (d.name === 'deny') { trace.push({at: 'deny', line: d.line}); status(403); } return; }
  }
  function answer() {
    for (let c = r.loc; c; c = c.up) for (const d of c.d) if (STOP.test(d.name) && !(/^(auth_basic|auth_request)$/.test(d.name) && d.args[0] === 'off')) throw new Unknown(d.name);
    access();
    /* try_files is not inherited, not even by "if" */
    const t = own(r.loc, 'try_files')[0];
    if (t) {
      const x = root(), tries = t.args.slice(0, -1), last = t.args.at(-1); let hit = false;
      if (x.alias && r.moved) throw new Unknown('alias, rewrite, try_files');
      for (const a of tries) {
        const dir = a.endsWith('/'), v = fill(dir ? a.slice(0, -1) : a), has = /\$/.test(a);
        let path = x.whole ? x.path + v : x.path + (x.alias && has && v.startsWith(r.uri.slice(0, x.cut)) ? v.slice(x.cut) : v);
        const is = look(path); if (dir ? is !== 'dir' : is !== 'file') continue;
        trace.push({at: 'try_files', line: t.line, by: a});
        if (x.whole) { if (!dir) r.whole = path; } else r.uri = x.alias ? r.uri.slice(0, x.cut) + path.slice(x.path.length) : v;
        hit = true; break;
      }
      if (!hit) {
        trace.push({at: 'try_files', line: t.line, by: last});
        if (last[0] === '=') status(+last.slice(1), {why: 'file'});
        if (last[0] === '@') return named(last);
        const to = fill(last);          /* with an alias nginx cuts the name of the location off here too */
        return inside(x.alias && /\$/.test(last) && to.startsWith(r.uri.slice(0, x.cut)) ? to.slice(x.cut) : to);
      }
    }
    /* a handler: "if" takes it from the location around it, other levels do not */
    for (let c = r.loc; c; c = c.noname ? c.up : null) for (const p of PASS) { const d = own(c, p)[0]; if (d) { trace.push({at: 'pass', line: d.line}); return handler(p, d); } }
    return give();
  }
  function handler(p, d) {
    if (p === 'fastcgi_pass') {
      const s = near(r.loc, 'fastcgi_param')?.list.findLast(x => x.args[0] === 'SCRIPT_FILENAME');
      done({kind: 'php', script: fill(s ? s.args[1] : '$document_root$fastcgi_script_name').replace(/\/+/g, '/'), to: d.args[0]});
    }
    if (/\$/.test(d.args[0])) throw new Unknown(d.args.join(' '));
    const m = /^(?:\w+:\/\/)?(unix:[^:]+|[^/]+)(.*)$/.exec(d.args[0]);
    done({kind: 'proxy', to: d.args[0].replace(/^(\w+:\/\/(?:unix:[^:]+|[^/]+)).*$/, '$1'), name: m?.[1], path: m?.[2] || ''});
  }
  /* files on the disk */
  function give() {
    if (r.broke && root().alias) status(500);            /* nginx refuses an alias after "rewrite ... break" */
    const path = r.whole || file(), get = ['GET', 'HEAD'].includes(method);
    if (!get && method !== 'POST') status(405, {why: 'method'});
    if (r.uri.endsWith('/')) {
      const list = near(r.loc, 'index'), names = list ? list.list.flatMap(x => x.args) : ['index.html'];
      for (const n of names) {
        const f = fill(n); if (f[0] === '/') { trace.push({at: 'index', by: f}); return inside(f); }
        if (look(path + f) === 'file') { trace.push({at: 'index', line: list?.list[0].line, by: f}); const a = r.args, u = r.uri + f; return inside(u + (a ? '?' + a : '')); }
        if (look(path) === 'no') status(404, {why: 'file'});
      }
      if (look(path) === 'no') status(404, {why: 'file'});
      if (near(r.loc, 'autoindex')?.list.at(-1).args[0] === 'on' && get) done({kind: 'status', status: 200, why: 'list'});
      status(403, {why: 'list'});
    }
    const is = look(path);
    if (is === 'no') status(404, {why: 'file'});
    if (is === 'dir') redirect(301, encodeURI(r.uri).replace(/[?#]/g, encodeURIComponent) + '/' + (r.args ? '?' + r.args : ''));
    if (!get) status(405, {why: 'method'});
    done(r.code && r.code !== 200 ? {kind: 'status', status: r.code, page: path} : {kind: 'file', status: 200, file: path.replace(/\/+/g, '/')});
  }
  try {
    if (r.uri === null) return {trace, end: {kind: 'status', status: 400, why: 'path'}};
    rewrite(server); r.loc = server; search();
  } catch (e) {
    if (e instanceof Done) return {trace, end: e.end};
    if (e instanceof Ask) return {trace, end: {kind: 'ask', file: e.message}};
    if (e instanceof Unknown) return {trace, end: {kind: 'unknown', what: e.message}};
    throw e;
  }
}
/* The end as text, for a comparison */
export const key = e => e.kind === 'php' ? 'php ' + e.script : e.kind === 'proxy' ? 'proxy ' + e.to : e.kind === 'file' ? 'file ' + e.file : e.kind === 'redirect' ? e.status + ' ' + e.to : e.kind === 'status' || e.kind === 'loop' ? String(e.status) : e.kind;
