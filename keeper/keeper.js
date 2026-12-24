'use strict';
/* The Storekeeper: what he reads (fu-deps/1), how he judges it, the prank and the check record. No page in here. */
const REPO = 'https://github.com/freeunitorg/freeunit';
const nums = v => String(v).split('+')[0].split(/[^\d]+/).filter(Boolean).map(Number);
const cmp = (a, b) => { const x = nums(a), y = nums(b); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; } return 0; };
/* Cargo's rule: the first number that is not zero is the line of a crate */
const line = v => { const n = nums(v), i = n.findIndex(Boolean); return n.slice(0, i < 0 ? n.length : i + 1).join('.'); };

/* The state again from the versions and dates, without looking at the label */
const RULES = {
  library: d => d.pinned === null ? 'distro' : d.line_newest && cmp(d.line_newest, d.pinned) > 0 ? 'update' : cmp(d.newest, d.pinned) <= 0 ? 'fresh' : 'newer_line',
  support: (d, month) => d.state === 'missing' ? 'missing' : d.eol.slice(0, 7) >= month ? 'supported' : d.state === 'must_go' ? 'must_go' : 'grace',
  crate: d => line(d.pinned) === line(d.newest) ? 'minor' : 'major'
};
const OLD_LETTER = 14;                              /* days after which a letter counts as forgotten */
const TONE = {fresh: 'ok', distro: 'ok', supported: 'ok', newer_line: 'wait', update: 'old', must_go: 'old', missing: 'old'};

/* The shelves in the order of the walk. An item: {id, name, tone, state, label (as the snapshot says), d, advice} */
const SHELVES = ['letters', 'c', 'wasm', 'java', 'crates', 'runtimes', 'os'];
function judge(data) {
  const said = Object.fromEntries((data.verdicts || []).map(v => [v.of, v])), month = data.at.slice(0, 7), out = Object.fromEntries(SHELVES.map(s => [s, []]));
  for (const d of data.dependabot) out.letters.push({id: 'dependabot #' + d.number, name: '#' + d.number, state: 'letter', label: 'letter', tone: d.days >= OLD_LETTER ? 'old' : 'wait', d});
  for (const d of data.libraries) {
    const state = RULES.library(d);
    out[d.group === 'rust' ? 'wasm' : d.group].push({id: 'library ' + d.name, name: d.name, state, label: d.state, tone: TONE[state], d});
  }
  for (const d of data.locks) {
    const steps = d.behind.map(RULES.crate), state = steps.includes('minor') ? 'behind' : steps.length ? 'only_major' : 'fresh';
    out.crates.push({id: 'lock ' + d.lock, name: d.lock.replace(/\/?Cargo\.lock$/, ''), state, label: d.behind.every((b, i) => b.step === steps[i]) ? state : 'steps',
      tone: state === 'behind' ? 'old' : state === 'only_major' ? 'wait' : 'ok', d, notes: d.behind.map(b => said['crate ' + b.name + ' in ' + d.lock]).filter(Boolean)});
  }
  for (const d of data.support) {
    const state = RULES.support(d, month);
    out[d.kind].push({id: 'support ' + d.name, name: d.name.replace('_', ' '), state, label: d.state, tone: state === 'grace' ? (d.marked ? 'wait' : 'old') : TONE[state], d});
  }
  for (const s of SHELVES) for (const i of out[s]) { if (said[i.id]) i.advice = said[i.id]; i.fake = i.label !== i.state; }
  return out;
}
/* The Changeling repaints one old thing as a fresh one: the last library with a newer release */
function prank(data) {
  const d = structuredClone(data), a = d.libraries.findLast(l => l.state === 'update');
  if (a) a.state = 'fresh';
  return d;
}
const count = room => { const n = {ok: 0, wait: 0, old: 0, fake: 0}; for (const s of SHELVES) for (const i of room[s]) { n[i.tone]++; if (i.fake) n.fake++; } return n; };
/* The check record: the same snapshot gives the same number on every machine */
async function proofOf(data, room) {
  const hex = async t => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map(x => x.toString(16).padStart(2, '0')).join('');
  const body = {format: 'fu-storeroom/1', at: data.at, input: await hex(JSON.stringify(data)), verdicts: SHELVES.flatMap(s => room[s].map(i => `${i.id}: ${i.state}${i.fake ? ', the label says ' + i.label : ''}`))};
  return {number: (await hex(JSON.stringify(body))).slice(0, 16), body};
}
if (typeof module !== 'undefined') module.exports = {RULES, SHELVES, REPO, judge, prank, count, proofOf, cmp, line};
