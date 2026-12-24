'use strict';
/* The check of the Cellar guard: tools/check-public.sh of freeunit-harness, its rule files unchanged,
   their Python `re` syntax translated here. Runs in worker.js and in tests.mjs. */
const WORD = '\\p{L}\\p{N}_';   /* Python's \w for str */
const SPACE = '\\t-\\r\\x1c-\\x20\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000';   /* str.isspace */

/* One Python pattern into a RegExp. What it cannot translate it refuses, it never guesses. */
function translate(py) {
  let src = py, flags = 'u', out = '', cls = false;
  const global = /^\(\?([a-zA-Z]+)\)/.exec(src);
  if (global) { if (global[1] !== 'i') throw new Error('flag not translated: ' + global[1]); flags += 'i'; src = src.slice(global[0].length); }
  const set = s => cls ? s : '[' + s + ']';
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '\\') {
      const n = src[++i];
      if (n === 'w') out += set(WORD);
      else if (n === 'd') out += '\\p{Nd}';
      else if (n === 's') out += set(SPACE);
      else if (n === 'b' && !cls) out += '(?:(?<=[' + WORD + '])(?![' + WORD + '])|(?<![' + WORD + '])(?=[' + WORD + ']))';
      else if (n === 'Z' && !cls) out += '$';
      else if (/[ntrfvxu]/.test(n)) out += '\\' + n;
      else if (/[A-Za-z0-9]/.test(n)) throw new Error('escape not translated: \\' + n);
      else out += ('^$\\.*+?()[]{}|/'.includes(n) || (cls && n === '-') ? '\\' : '') + n;
    } else if (cls) {
      if (c === ']') cls = false;
      out += c === '[' ? '\\[' : c;
    } else if (c === '[') {
      cls = true; out += c;
      if (src[i + 1] === '^') out += src[++i];
      if (src[i + 1] === ']') { out += '\\]'; i++; }
    } else out += c === '.' ? '[^\\n]' : c === '$' ? '(?=\\n?$)' : c;
  }
  return {src: out, flags};
}

const fileLines = text => text.split(/\r\n|\n|\r/);
const blank = l => new RegExp('^[' + SPACE + ']*$', 'u').test(l);

function load(deny, allow) {
  const rules = [], exact = new Set(), pats = [];
  for (const line of fileLines(deny)) {
    if (blank(line) || line.startsWith('#')) continue;
    const [id, py] = line.split('\t');
    if (py === undefined) throw new Error('rule without a pattern: ' + id);
    const t = translate(py);
    rules.push({id, fold: t.flags.includes('i'), rx: new RegExp(t.src, t.flags + 'g')});
  }
  for (const line of fileLines(allow)) {
    if (blank(line) || line.startsWith('#')) continue;
    if (line.startsWith('re:')) { const t = translate(line.slice(3)); pats.push(new RegExp('^(?:' + t.src + ')$', t.flags)); } else exact.add(line);
  }
  if (!rules.length) throw new Error('no rules');
  return {rules, allowed: s => exact.has(s) || pats.some(p => p.test(s))};
}

/* Every find of one line: {rule, spans: [[from, to]]}. One entry per rule, in the order of the rule file, as the original. */
function scanLine(set, text) {
  const found = [];
  let folded = null;
  for (const {id, rx, fold} of set.rules) {
    /* Under (?i) two tables differ: Python takes the two Turkish i for "i", JavaScript takes the mark U+0345 for a letter.
       Stand-ins of the same length, so the places stay. */
    const t = fold ? folded ?? (folded = text.replace(/[\u0130\u0131]/g, 'i').replace(/\u0345/g, '\u0300')) : text;
    const spans = [];
    rx.lastIndex = 0;
    for (const m of t.matchAll(rx)) {
      const to = m.index + m[0].length;
      if (!set.allowed(text.slice(m.index, to))) spans.push([m.index, to]);
    }
    if (spans.length) found.push({rule: id, spans});
  }
  return found;
}

/* [{line, rule, spans}], lines from 1, split on "\n" only, as the original. */
function scan(set, text) {
  const hits = [];
  text.split('\n').forEach((l, i) => { for (const f of scanLine(set, l)) hits.push({line: i + 1, ...f}); });
  return hits;
}

/* A file as the original reads it (tests only): a NUL near the start means binary, and it is skipped. */
function scanFile(set, bytes) {
  if (bytes.subarray(0, 8192).includes(0)) return [];
  return scan(set, new TextDecoder('utf-8', {ignoreBOM: true}).decode(bytes));
}

/* ---- the copy with the finds covered; the original has no such thing ---- */
const PEM_END = /-----END [A-Z ]*PRIVATE KEY-----/;
/* What to hide for one find. A rule often marks only the start of a secret, or a word around it. */
function reach(rule, line, [from, to]) {
  const tail = () => { while (to < line.length && !/[\s"'<>`)\],;]/.test(line[to])) to++; return [from, to]; };
  const part = rx => { const m = rx.exec(line.slice(from, to)); return m ? [from + m[1].length, from + m[1].length + m[2].length] : [from, to]; };
  switch (rule) {
    case 'api-key': case 'gh-token': case 'agent-scratch': return tail();
    case 'session-link': return line.slice(from, to) === 'Claude-Session:' ? [0, line.length] : tail();
    case 'ssh-literal': return part(/^((?:ssh|scp)(?: +-[A-Za-z]+)* +)([a-z0-9][A-Za-z0-9._-]*)/);
    case 'host-flag': return part(/^((?:-H|--host) +)(\S+)/);
    case 'host-path': return part(/^()([^:]+)/);
    case 'home-path': case 'mac-home': case 'tilde-checkout': case 'remote-root': return [from, to - 1];   /* the last "/" stays */
    default: return [from, to];
  }
}
function coverOnce(set, text, label) {
  let pem = false;
  return text.split('\n').map(line => {
    if (pem) { if (PEM_END.test(line)) pem = false; return null; }
    const found = scanLine(set, line);
    if (!found.length) return line;
    if (found.some(f => f.rule === 'private-key')) { pem = !PEM_END.test(line); return label('private-key'); }
    const spans = found.flatMap(f => f.spans.map(s => [...reach(f.rule, line, s), f.rule])).sort((a, b) => a[0] - b[0] || b[1] - a[1]);
    let out = '', at = 0, last = null;
    for (const [from, to, rule] of spans) {
      if (last !== null && from < at) { at = Math.max(at, to); continue; }
      out += line.slice(at, from) + label(rule); at = to; last = rule;
    }
    return out + line.slice(at);
  }).filter(l => l !== null).join('\n');
}
/* Covering can uncover: a new neighbour may let a rule match. So check again until nothing is found. */
function cover(set, text, label) {
  let out = text;
  for (let i = 0; i < 6; i++) {
    if (!scan(set, out).length) return {text: out, clean: true};
    out = coverOnce(set, out, label);
  }
  return {text: out, clean: !scan(set, out).length};
}

/* The receipt: the same check and the same text give the same number everywhere. It holds no found text. */
const hex = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(x => x.toString(16).padStart(2, '0')).join('');
async function receipt(files, text, hits) {   /* files: the bytes of check.js and of the two rule files */
  const utf = s => new TextEncoder().encode(s);
  const body = {format: 'fu-cellar/1', check: await hex(utf((await Promise.all(files.map(hex))).join(' '))), text: await hex(utf(text)),
    lines: text.split('\n').length, finds: hits.map(h => h.line + ' ' + h.rule)};
  return {number: (await hex(utf(JSON.stringify(body)))).slice(0, 16), body};
}
if (typeof module !== 'undefined') module.exports = {translate, load, scanLine, scan, scanFile, cover, receipt};
