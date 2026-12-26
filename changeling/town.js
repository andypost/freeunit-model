'use strict';
/* Made by make.mjs from the pages of the others, do not edit. */
const RESIDENTS = {};
RESIDENTS["guest"] = (module => {
'use strict';
/* The Guest with a suitcase: a recorded build of FreeUnit from the source in a clean container, step by step. */
const SHELVES = ['source', 'build', 'language', 'start'];
const WORK = {
  id: 'guest', file: 'data/work.json', format: 'fu-guest/1', record: 'fu-guest-check/1', open: true, keepOrder: true,
  hint: 'Compare the exit code with what the machine has answered.',
  names: {source: 'Get the source', build: 'Build the server', language: 'Add a language', start: 'Start it'},
  words: {ok: 'Worked: {n}', wait: 'Stops: {n}', old: 'Stuck: {n}', fake: 'False: {n}'},
  say: {before: 'The Guest has just arrived, the suitcase is empty.', way: 'The Guest is on the way.', go: 'See how it was built',
    when: 'This is a recording: a clean Ubuntu 24.04 in a container, {date}, source at {ref}. Nothing is built in your browser.',
    fake: 'The step says that it worked, but its own output says otherwise. The Changeling was here.', caught: 'The Guest has found false steps: {n}.', fine: 'The page opens. It took several stops, and each one says what was missing.'},
  shapes(shape, C) {
    const bag = (skin, band, more) => shape(m => { m.box(.76, .5, .34, skin, 0, .3, 0, {b: .06}); for (const x of [-.24, .24]) m.box(.08, .53, .37, band, x, .3, 0, {b: .02}); m.box(.3, .06, .08, band, 0, .62, 0); for (const x of [-.13, .13]) m.box(.05, .1, .06, band, x, .57, 0); if (more) more(m); });
    return {box: {none: bag(C.stone, C.stone2), ok: bag(C.wood2, C.gold, m => m.ball(.12, C.gold, 0, .8, 0)), wait: bag(0x4f8fa8, 0x9fd8e6, m => { m.cone(.13, .18, 8, C.teal, 0, .92, 0, {rx: Math.PI}); m.cone(.13, .18, 8, C.teal, 0, .77, 0); }), old: bag(0x5b4636, C.red),
      fake: bag(C.wood2, C.red, m => { m.box(.1, .6, .06, C.red, 0, .32, .24, {rz: .8}); m.box(.1, .6, .06, C.red, 0, .32, .24, {rz: -.8}); })}};
  },
  scene(m, C, w) {                                   /* a signpost and an open suitcase at the edge */
    m.box(.16, 2.6, .16, C.wood3, -w + 1, 1.3, 3.6); m.box(1.5, .4, .12, C.wood2, -w + 1.3, 2.3, 3.6, {rz: .06}); m.box(1.2, .36, .12, C.wood, -w + .8, 1.75, 3.62, {rz: -.08});
    m.box(1.3, .35, .9, C.wood2, w - 1.4, .2, 4.6, {b: .05}); m.box(1.3, .9, .12, C.wood2, w - 1.4, .75, 4.1, {rx: -.3, b: .05}); m.box(.7, .16, .5, C.cream, w - 1.5, .42, 4.6);
  },
  /* all that was missing, in one command; run in a clean container before it went on the page */
  recipe: ["apt-get update",
    "apt-get install -y git ca-certificates build-essential libssl-dev libpcre2-dev python3-dev curl",
    "git clone https://github.com/freeunitorg/freeunit",
    "cd freeunit",
    "./configure --openssl",
    "./configure python --config=python3-config",
    "make -j4 && make install",
    "unitd",
    "mkdir -p /srv/hello",
    "cat > /srv/hello/app.py <<'END'",
    "def application(environ, start_response):",
    "    start_response('200 OK', [('Content-Type', 'text/plain')])",
    "    return [b'Hello from FreeUnit\\n']",
    "END",
    "cat > config.json <<'END'",
    "{\"listeners\": {\"*:8300\": {\"pass\": \"applications/hello\"}},",
    " \"applications\": {\"hello\": {\"type\": \"python\", \"path\": \"/srv/hello\", \"module\": \"app\"}}}",
    "END",
    "curl -X PUT --data-binary @config.json --unix-socket /usr/local/var/run/unit/control.unit.sock http://localhost/config",
    "curl -i http://127.0.0.1:8300/"],
  extra(box, {T, el}) {
    const h = el('h2', '', T('What to pack')), a = el('textarea'), b = el('button', 'btn', T('Copy the commands'));
    a.readOnly = true; a.value = WORK.recipe.join('\n'); a.rows = 12; a.style.height = '300px'; a.style.whiteSpace = 'pre-wrap'; a.setAttribute('aria-label', T('What to pack')); b.type = 'button';
    b.addEventListener('click', async () => { try { await navigator.clipboard.writeText(a.value); b.textContent = T('Copied'); } catch (e) { a.select(); b.textContent = T('The browser did not allow it'); } setTimeout(() => { b.textContent = T('Copy the commands'); }, 2000); });
    box.replaceChildren(h, el('p', '', T('With everything packed beforehand there are no stops. These commands are for a clean Ubuntu 24.04, as an administrator. Without tracing, because it needs a newer Rust than Ubuntu has.')), a, b);
  }
};
const STEP_NAME = {
  clone: 'Take the source', 'install-git': 'Install git and take the source', configure: 'Prepare the build', 'install-compiler': 'Install a compiler', 'install-openssl': 'Install OpenSSL', 'install-pcre': 'Install PCRE2',
  'install-rust': 'Install Rust', 'make-otel': 'Build with tracing', 'make-without-otel': 'Build without tracing', 'configure-python': 'Prepare the Python module', 'python-module': 'Build the Python module', 'start-unitd': 'Start the server',
  'put-config': 'Hand over the settings', 'install-curl': 'Install curl and hand over the settings', 'get-page': 'Open the page'
};
const TROUBLE = /command not found|error:|not found\b/;
function judge(data) {
  const room = Object.fromEntries(SHELVES.map(s => [s, []]));
  for (const s of data.steps) {
    const fixed = data.steps.some(x => x.fixes === s.id), bad = s.out.some(l => TROUBLE.test(l));
    room[s.group].push({id: s.id, name: s.id, say: STEP_NAME[s.id], tone: s.exit === 0 ? 'ok' : fixed ? 'wait' : 'old', fake: s.exit === 0 && bad,
      lines: [{code: '$ ' + s.cmd}, {code: s.out.join('\n'), kind: s.exit ? 'bad' : 'good'}, {t: 'Exit code: {code}. Seconds: {s}.', v: {code: s.exit, s: s.seconds}},
        ...(s.needs ? [{t: 'Missing here: {what}.', tv: {what: s.needs}, strong: true, verdict: true}] : [])]});
  }
  return room;
}
/* The Changeling paints one failed step as a good one */
function prank(data) { const d = structuredClone(data), s = d.steps.find(s => s.id === 'install-openssl'); if (s) s.exit = 0; return d; }
if (typeof module !== 'undefined') module.exports = {WORK, SHELVES, STEP_NAME, judge, prank};

return {judge, prank}; })();
RESIDENTS["bug-catcher"] = (module => {
'use strict';
/* The Bug Catcher: real fixes of FreeUnit, taken out and put back, with the test that catches the bug. Recorded runs. */
const SHELVES = ['http', 'settings', 'python'];
const WORK = {
  id: 'bug-catcher', file: 'data/work.json', format: 'fu-bugs/1', record: 'fu-bugs-check/1', open: true, keepOrder: true,
  hint: 'A good test fails without the fix and passes with it.',
  names: {http: 'Answers over HTTP', settings: 'Settings', python: 'Python'},
  words: {ok: 'Caught: {n}', wait: 'Waits: {n}', old: 'Got away: {n}', fake: 'False: {n}'},
  say: {before: 'The net is empty, the bugs are still flying.', way: 'The Bug Catcher is on the way.', go: 'Catch the bugs',
    when: 'These are recorded runs from {date}, source at {ref}. The tests do not run in your browser.',
    fake: 'This test passes even without the fix, so it catches nothing. The Changeling was here.', caught: 'The Bug Catcher has found tests that catch nothing: {n}.', fine: 'Every test fails without its fix and passes with it. That is how you know that it catches the bug.'},
  shapes(shape, C) {
    const jar = (glass, lid, more) => shape(m => { m.cyl(.3, .3, .5, 10, glass, 0, .3, 0); m.cyl(.32, .32, .1, 10, lid, 0, .6, 0); if (more) more(m); });
    const bug = (m, col, y) => { m.ball(.17, col, 0, y, .22, {sy: .8}, 1); m.ball(.09, C.dark, 0, y + .06, .37); for (const s of [-1, 1]) for (const k of [-.08, .04]) m.box(.16, .03, .03, C.dark, s * .18, y - .04 + k, .26, {rz: s * .4}); };
    return {box: {none: shape(m => { bug(m, C.stone, .5); for (const s of [-1, 1]) m.box(.26, .03, .18, C.pale, s * .2, .66, .16, {rz: s * .5}); }), ok: jar(0x8fd6c4, C.gold, m => bug(m, C.red, .28)), wait: jar(0x4f8fa8, 0x9fd8e6), old: jar(0x5b4636, C.red),
      fake: jar(0x8fd6c4, C.red, m => { m.box(.1, .6, .06, C.red, 0, .32, .34, {rz: .8}); m.box(.1, .6, .06, C.red, 0, .32, .34, {rz: -.8}); })}};
  },
  scene(m, C, w) {                                   /* bushes and a lantern where bugs like to sit */
    for (const [x, z] of [[-w + 1.2, 3.9], [w - 1.3, 4.4], [w - 2.4, 5]]) { m.ball(.6, C.pine, x, .3, z, {sy: .8}, 1); m.ball(.4, C.pine2, x + .5, .2, z + .2, {sy: .8}, 1); m.ball(.3, C.snow, x, .72, z, {sy: .5}, 1); }
    m.box(.12, 2.4, .12, C.iron, -w + 2.4, 1.2, 4.6); m.box(.34, .4, .34, C.copper, -w + 2.4, 2.5, 4.6); m.ball(.16, C.gold, -w + 2.4, 2.5, 4.6);
  }
};
function judge(data) {
  const room = Object.fromEntries(SHELVES.map(s => [s, []]));
  for (const b of data.bugs) {
    const catches = b.broken.failed > 0 && b.broken.passed === 0, heals = b.fixed.failed === 0 && b.fixed.passed > 0;
    room[b.group].push({id: b.id, name: b.id, say: b.what, tone: catches && heals ? 'ok' : 'old', fake: !catches, state: '',
      lines: [{t: 'The fix came with version {v}.', v: {v: b.version}}, {t: 'Without the fix, passed: {p}, failed: {f}', v: {p: b.broken.passed, f: b.broken.failed}, strong: true}, ...(b.broken.failed ? [{code: b.broken.line, kind: 'bad'}] : []),
        {t: 'With the fix, passed: {p}, failed: {f}', v: {p: b.fixed.passed, f: b.fixed.failed}, strong: true}, {t: 'The test:'}, {code: b.test}, {t: 'What the fix changes, a part of it:'}, {code: b.file + '\n' + b.diff.join('\n'), kind: 'good'}],
      more: 'https://github.com/freeunitorg/freeunit/commit/' + b.commit});
  }
  return room;
}
/* The Changeling makes one test useless: it passes without the fix too */
function prank(data) { const d = structuredClone(data), b = d.bugs.find(b => b.id === 'compression-level'); if (b) b.broken = {...b.broken, passed: 1, failed: 0}; return d; }
if (typeof module !== 'undefined') module.exports = {WORK, SHELVES, judge, prank};

return {judge, prank}; })();
RESIDENTS["watchman"] = (module => {
'use strict';
/* The Watchman: the lights of the open pull requests. A light is judged again from the counted checks. */
const SHELVES = ['g0', 'g1', 'g2', 'rest'], OLD_LIGHT = 14;      /* days after which a green light says little: the main branch has moved on */
const WORK = {
  id: 'watchman', file: 'data/work.json', format: 'fu-watch/1', record: 'fu-watch-check/1',
  hint: 'Compare the colour with the count of the checks.',
  names: {rest: 'Without a version'},
  words: {ok: 'Green: {n}', wait: 'Old light or none: {n}', old: 'Red: {n}', fake: 'False: {n}'},
  say: {before: 'The Watchman has not climbed the tower yet.', way: 'The Watchman is on the way.', go: 'Look around',
    when: 'The lights as they were on {date}. It is a copy, the page fetches nothing.',
    fake: 'The lantern shines green, but some of the checks have failed. The Changeling was here.', caught: 'The Watchman has found false lights: {n}.', fine: 'The round is over. Every lantern shows what its checks say.'},
  shapes(shape, C) {
    const lamp = (frame, light, more) => shape(m => { m.box(.5, .1, .5, frame, 0, .06, 0, {b: .02}); m.box(.36, .46, .36, light, 0, .34, 0, {b: .06}); m.cone(.36, .26, 4, frame, 0, .7, 0, {ry: Math.PI / 4}); for (const x of [-.2, .2]) for (const z of [-.2, .2]) m.box(.05, .48, .05, frame, x, .34, z, {b: .01}); if (more) more(m); });
    return {box: {none: lamp(C.stone, C.stone2), ok: lamp(C.copper, C.gold), wait: lamp(0x3f6f83, 0x24505c, m => { m.cone(.1, .14, 8, 0x9fd8e6, 0, 1, 0, {rx: Math.PI}); m.cone(.1, .14, 8, 0x9fd8e6, 0, .88, 0); }), old: lamp(0x5b4636, C.red, m => { m.box(.08, .4, .05, C.white, 0, .34, .2, {rz: .8}); m.box(.08, .4, .05, C.white, 0, .34, .2, {rz: -.8}); }),
      fake: lamp(C.red, C.gold, m => { m.box(.1, .7, .06, C.red, 0, .38, .26, {rz: .8}); m.box(.1, .7, .06, C.red, 0, .38, .26, {rz: -.8}); })}};
  },
  scene(m, C, w) {                                   /* a small watch post with a bell */
    const x = -w + 1.1; for (const a of [-.5, .5]) for (const b of [-.5, .5]) m.box(.14, 2.6, .14, C.wood3, x + a, 1.3, -1.9 + b); m.box(1.5, .14, 1.5, C.wood2, x, 2.6, -1.9); m.cone(1.2, .9, 4, C.brick, x, 4, -1.9, {ry: Math.PI / 4}); for (const a of [-.5, .5]) for (const b of [-.5, .5]) m.box(.1, 1, .1, C.wood3, x + a, 3.1, -1.9 + b); m.cone(.3, .44, 10, C.gold, x, 3.2, -1.9);
  },
  /* a check that is red in many places at once is hardly the fault of each change */
  extra(box, {T, el, room}) {
    const n = {}; for (const id of SHELVES) for (const i of room[id]) for (const f of i.failed) (n[f] = n[f] || []).push(i.id);
    const top = Object.entries(n).filter(([, l]) => l.length > 2).sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1)).slice(0, 6), ul = el('ul'); ul.style.cssText = 'margin:8px 0 0;padding-left:20px';
    for (const [name, l] of top) { const li = el('li'), c = el('code', '', name); c.lang = 'en'; li.append(c, ': ' + l.length); ul.append(li); }
    box.replaceChildren(el('h2', '', T('Red in several places at once')), el('p', 'small', T('When one check is red in many changes, look at the check first. The number says in how many changes it has failed.')), ul);
  }
};
const LIGHT = {green: 'The lantern shines: green', red: 'The lantern shines: red', running: 'The lantern flickers: checks are running', none: 'The lantern is dark'};
const DAY = 864e5, light = p => p.checks.failed ? 'red' : p.checks.running ? 'running' : p.checks.ok ? 'green' : 'none';
function judge(data) {
  const room = Object.fromEntries(SHELVES.map(s => [s, []])); for (const i of [0, 1, 2]) WORK.names['g' + i] = data.groups[i] || '·';
  for (const p of data.prs) {
    const is = light(p), k = data.groups.indexOf(p.milestone), days = p.last ? Math.floor((Date.parse(data.at) - Date.parse(p.last)) / DAY) : 0, old = is === 'green' && days > OLD_LIGHT;
    room[k < 0 ? 'rest' : 'g' + k].push({id: '#' + p.n, name: '#' + p.n, href: 'https://github.com/freeunitorg/freeunit/pull/' + p.n, title: p.title, failed: p.failed, tone: is === 'red' ? 'old' : is === 'green' && !old ? 'ok' : 'wait', fake: p.light !== is,
      lines: [{t: LIGHT[p.light], claim: true}, ...(p.draft ? [{t: 'This is a draft.'}] : []), is === 'none' ? {t: 'No check has run.'} : {t: 'Good: {ok}, failed: {failed}, still running: {running}.', v: p.checks}, ...(p.failed.length ? [{code: p.failed.slice(0, 6).join('\n') + (p.failed.length > 6 ? '\n+ ' + (p.failed.length - 6) : ''), kind: 'bad'}] : []),
        ...(old ? [{t: 'The last check was {n} days ago. Run the checks again before you trust this light.', v: {n: days}, verdict: true}] : [])]});
  }
  return room;
}
/* The Changeling hangs a green light over the newest red change */
function prank(data) { const d = structuredClone(data), p = d.prs.find(p => p.light === 'red'); if (p) p.light = 'green'; return d; }
if (typeof module !== 'undefined') module.exports = {WORK, SHELVES, judge, prank, light};

return {judge, prank}; })();
RESIDENTS["storekeeper"] = (module => {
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

return {judge, prank}; })();
RESIDENTS["sweeper"] = (module => {
'use strict';
/* The Sweeper: open tasks by the days since anything last moved in them. */
const SHELVES = ['week', 'month', 'quarter', 'older'], TILL = [7, 30, 90, Infinity], DAY = 864e5;
const WORK = {
  id: 'sweeper', moves: true, file: 'data/work.json', format: 'fu-sweep/1', record: 'fu-sweep-check/1',
  hint: 'Compare the two dates: a task cannot move before it is written.',
  names: {week: 'Moved this week', month: 'Up to a month', quarter: 'Up to three months', older: 'Quiet for longer'},
  words: {ok: 'In motion: {n}', wait: 'Quiet: {n}', old: 'Forgotten: {n}', fake: 'With a false date: {n}'},
  say: {before: 'Snow lies on the yard, and the tasks under it.', way: 'The Sweeper is on the way.', go: 'Sweep the yard',
    when: 'The open tasks as they were on {date}. It is a copy, the page fetches nothing.',
    fake: 'By its dates this task moved before it was written. That cannot be. The Changeling was here.', caught: 'The Sweeper has found tasks with a false date: {n}.', fine: 'The yard is swept. A quiet task is not a finished one: somebody has to read it and say what comes next.'},
  shapes(shape, C) {
    const heap = (paper, snow, more) => shape(m => { m.box(.62, .5, .1, paper, 0, .32, 0, {b: .02}); for (const y of [.22, .32, .42]) m.box(.4, .03, .03, C.dark, 0, y, .06); if (snow) { m.ball(.42, C.snow, 0, .1, .05, {sy: snow}, 1); if (snow > 1) m.ball(.3, C.white, .1, .55, 0, {sy: .6}, 1); } if (more) more(m); });
    return {box: {none: heap(C.stone, .8), ok: heap(C.cream, 0, m => m.ball(.07, C.gold, 0, .54, .06)), wait: heap(0x9fd8e6, .6), old: heap(0x8a6a50, 1.1, m => m.ball(.08, C.red, 0, .5, .14)),
      fake: heap(C.cream, 0, m => { m.box(.1, .6, .06, C.red, 0, .32, .12, {rz: .8}); m.box(.1, .6, .06, C.red, 0, .32, .12, {rz: -.8}); })}};
  },
  scene(m, C, w) {                                   /* heaps of snow, a shovel and a barrow */
    for (const [x, z, r] of [[-w + 1.1, 3.8, .7], [-w + 2, 4.7, .5], [w - 1.1, 3.6, .6]]) m.ball(r, C.white, x, .1, z, {sy: .9}, 1);
    m.box(.08, 1.7, .08, C.wood, -w + 1.2, 1.2, 3.9, {rz: .2}); m.box(.5, .5, .06, C.iron, -w + 1.4, .5, 3.95, {rz: .2});
    const x = w - 2, z = 4.7; m.box(1.2, .5, .8, C.wood2, x, .65, z, {b: .05}); m.cyl(.28, .28, .1, 10, C.iron, x - .7, .3, z, {rx: Math.PI / 2}); for (const s of [-.3, .3]) m.box(.9, .06, .06, C.wood3, x + .9, .7, z + s, {rz: .15}); m.ball(.5, C.white, x, .9, z, {sy: .6}, 1);
  },
  extra(box, {T, el, room}) {
    const l = room.older.filter(i => !i.fake && !i.planned).slice(0, 5), ul = el('ul'); ul.style.cssText = 'margin:8px 0 0;padding-left:20px';
    for (const i of l) { const li = el('li'), a = el('a', '', i.name); a.href = i.href; a.target = '_blank'; a.rel = 'noopener'; a.style.color = 'var(--gold)'; const t = el('span', '', ' ' + i.title); t.lang = 'en'; li.append(a, t); ul.append(li); }
    box.hidden = !l.length; box.replaceChildren(el('h2', '', T('Where to take up the broom')), el('p', 'small', T('The oldest tasks without a version. Read one: is it still true? Write there what you have seen: that alone wakes it up.')), ul);
  }
};
const daysOf = (i, at) => Math.floor((Date.parse(at) - Date.parse(i.updated)) / DAY), place = d => SHELVES[TILL.findIndex(t => d <= t)];
function judge(data) {
  const room = Object.fromEntries(SHELVES.map(s => [s, []]));
  for (const i of data.issues) {
    const d = daysOf(i, data.at), where = place(Math.max(0, d));
    room[where].push({id: '#' + i.n, name: '#' + i.n, href: 'https://github.com/freeunitorg/freeunit/issues/' + i.n, title: i.title, planned: !!i.milestone, tone: d <= 30 ? 'ok' : d <= 90 ? 'wait' : 'old', fake: i.updated < i.created || i.updated > data.at,
      lines: [{t: 'Written on {day}', day: i.created}, {t: 'Last moved on {day}', day: i.updated}, {t: 'Comments: {n}.', v: {n: i.talk}}, i.milestone ? {t: 'Planned for version {v}.', v: {v: i.milestone}} : {t: 'No version is planned for it.'}]});
  }
  return room;
}
/* The Changeling writes a last day that lies before the first one */
function prank(data) { const d = structuredClone(data), i = d.issues[Math.floor(d.issues.length / 2)]; if (i) i.updated = new Date(Date.parse(i.created) - 40 * DAY).toISOString().slice(0, 19) + 'Z'; return d; }
if (typeof module !== 'undefined') module.exports = {WORK, SHELVES, judge, prank};

return {judge, prank}; })();
RESIDENTS["postwoman"] = (module => {
'use strict';
/* The Postwoman: which box a letter (an open pull request) belongs to. The box is counted from the changed files, not taken from the title. */
const SHELVES = ['core', 'languages', 'tools', 'tests', 'docs'];
const LANGUAGES = /^(src\/(python|php|perl|ruby|java|nodejs|go|wasm|wasm-wasi-component)\/|src\/(nxt_php|nxt_unit)|src\/perl|go\/|auto\/modules\/)/;
/* the first rule that fits decides */
const RULES = [['docs', /(^docs\/|\.(md|txt|rst)$|^CHANGES$|docs\/changes\.xml$)/], ['tests', /^(test|src\/test|fuzzing)\//], ['languages', LANGUAGES], ['tools', /^(\.github|pkg|tools|auto|\.ci|\.devcontainer)\/|^(configure|Makefile|version|\.[^/]+)$/], ['core', /./]];
const sectionOf = name => RULES.find(([, r]) => r.test(name))[0];
const linesOf = files => { const n = {core: 0, languages: 0, tools: 0, tests: 0, docs: 0}; for (const f of files) n[sectionOf(f.name)] += Math.max(1, f.lines); return n; };
/* tests and docs come along with almost every change, so they give the box only when there is nothing else */
const boxOf = lines => { const own = ['core', 'languages', 'tools'].filter(k => lines[k]), all = own.length ? own : SHELVES; return all.reduce((a, b) => lines[b] > lines[a] ? b : a); };
const TITLE = [['docs', /^(docs?|changes|readme)\b/i], ['tests', /^tests?\b/i], ['languages', /^(python|php|perl|ruby|java|node(\.?js)?|go|wasm[\w-]*|wasi[\w-]*|asgi|wsgi)\b/i], ['tools', /^(ci|pkg|packages?|docker|tools?|build|unitctl|github|configure|auto|release)\b/i]];
const saysOf = title => { const t = TITLE.find(([, r]) => r.test(title)); return t && t[0]; };
const WORK = {
  id: 'postwoman', moves: true, file: 'data/work.json', format: 'fu-post/1', record: 'fu-post-check/1',
  hint: 'Look at the files: do they fit the box?',
  names: {core: 'The server itself', languages: 'Languages', tools: 'Building and checking', tests: 'Tests', docs: 'Texts'},
  words: {ok: 'In the right box: {n}', wait: 'The title says something else: {n}', old: 'No box: {n}', fake: 'In a wrong box: {n}'},
  say: {before: 'The bag is full, nothing is sorted yet.', way: 'The Postwoman is on the way.', go: 'Sort the letters',
    when: 'The newest open changes as they were on {date}. They are a copy, GitHub is not asked.',
    fake: 'This letter lies in the wrong box: its files belong to “{box}”. The Changeling was here.', caught: 'The Postwoman has found letters in a wrong box: {n}.', fine: 'All letters are sorted. Take the box that you know something about and read one of them.'},
  shapes(shape, C) {
    const letter = (paper, seal, more) => shape(m => { m.box(.72, .5, .12, paper, 0, .3, 0, {b: .03}); m.box(.46, .05, .04, seal, -.13, .42, .08, {rz: -.55}); m.box(.46, .05, .04, seal, .13, .42, .08, {rz: .55}); m.ball(.08, seal, 0, .27, .09); if (more) more(m); });
    return {box: {none: letter(C.stone, C.stone2), ok: letter(C.cream, C.gold), wait: letter(0x9fd8e6, 0x24505c, m => { m.box(.08, .26, .05, 0x24505c, .25, .22, .09); }), old: letter(0x5b4636, C.red),
      fake: letter(C.cream, C.red, m => { m.box(.1, .6, .06, C.red, 0, .32, .14, {rz: .8}); m.box(.1, .6, .06, C.red, 0, .32, .14, {rz: -.8}); })}};
  },
  scene(m, C, w) {                                   /* a post box and a sledge with a sack */
    const x = -w + 1.1; m.box(.18, 1.1, .18, C.wood3, x, .55, 3.7); m.box(.9, .8, .6, C.red, x, 1.4, 3.7, {b: .1}); m.box(.6, .08, .1, C.dark, x, 1.5, 4.02); m.box(1, .14, .7, C.snow, x, 1.86, 3.7, {b: .05});
    const s = w - 1.8; for (const z of [4, 4.9]) m.box(2, .1, .1, C.wood3, s, .1, z); m.box(1.7, .14, 1.1, C.wood2, s, .34, 4.45); m.ball(.6, C.leather, s, .8, 4.45, {sy: .9}, 1); m.box(.4, .28, .06, C.white, s - .1, 1.4, 4.5, {rz: .3});
  }
};
function judge(data) {
  const room = Object.fromEntries(SHELVES.map(s => [s, []]));
  for (const l of data.letters) {
    const box = boxOf(l.lines), says = saysOf(l.title), odd = says && says !== box, own = ['core', 'languages', 'tools'].some(k => l.lines[k]) ? ['core', 'languages', 'tools'] : SHELVES, all = own.reduce((n, k) => n + l.lines[k], 0);
    room[l.box].push({id: '#' + l.n, name: '#' + l.n, href: 'https://github.com/freeunitorg/freeunit/pull/' + l.n, title: l.title, tone: odd ? 'wait' : 'ok', fake: l.box !== box, fakeV: {box},
      lines: [{t: own === SHELVES ? 'Files: {files}. Of the changed lines, {p}% are in “{box}”.' : 'Files: {files}. Of the changed lines, {p}% are in “{box}”, tests and texts not counted.', v: {files: l.files, p: Math.round(l.lines[box] / all * 100)}, tv: {box: WORK.names[box]}, verdict: true}, {code: l.sample.join('\n')},
        ...(odd ? [{t: 'The title points to “{says}”, the files to “{box}”. The files decide.', tv: {says: WORK.names[says], box: WORK.names[box]}, verdict: true}] : [])]});
    const i = room[l.box].at(-1); if (i.fake) i.fakeV = {box: WORK.names[box]};
  }
  return room;
}
/* The Changeling puts one letter about the server among the texts */
function prank(data) { const d = structuredClone(data), l = d.letters.find(l => l.box === 'core' && !saysOf(l.title)); if (l) l.box = 'docs'; return d; }
/* Letters of guests, let through by people on the server. It is text of strangers: it is only ever set as text, and nothing in it becomes a link.
   They are asked for when the player opens the section, so that a town without this service makes no request in vain. */
WORK.mail = (box, T, el, day) => {
  const text = (v, n) => String(v ?? '').slice(0, n), list = el('div');
  const open = new Set([...box.querySelectorAll('details[open]')].map(d => d.dataset.id));   /* another language: the same letters stay open, nothing is asked again */
  const draw = l => list.replaceChildren(...(l.length ? [el('p', 'small', T('Guests wrote these letters, some of the guests are bots. The words are theirs.')), ...l.map(x => {
    const d = el('details', 'item'); d.dataset.id = x.id; d.open = open.has(String(x.id)); const s = el('summary', '', text(x.title, 200)), at = new Date(x.at); d.append(s, el('p', 'small', text(x.name, 60) + (isNaN(at) ? '' : ', ' + day(at))), Object.assign(el('p', '', text(x.report, 8000)), {style: 'white-space:pre-wrap'})); return d;
  })] : [el('p', 'small', T('No letters yet.'))]));
  const load = async () => { let l = []; try { const r = await fetch('/control/bot/letters.json'), j = r.ok && await r.json(); if (j && j.format === 'fu-residents/1' && Array.isArray(j.letters)) l = j.letters.filter(x => x && x.title).slice(0, 50); } catch (e) { /* no such service here */ } draw(box.letters = l); };
  box.replaceChildren(el('summary', '', T('Letters from guests')), list); box.ontoggle = () => { if (box.open && !box.letters) load(); }; if (box.letters) draw(box.letters);
};
/* The tray: letters where the files and the words do not agree. The round runs on the server of the town once an hour and leaves
   /post/work.json there. The choice of the player stays in this browser. Titles are text of strangers, set as text only. */
WORK.tray = (box, T, el, day) => {
  const list = el('div'), KEY = 'fu-tray';
  const open = new Set([...box.querySelectorAll('details[open]')].map(d => d.dataset.id));
  const kept = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };
  const name = b => T(WORK.names[b]);
  function letter(l) {
    const d = el('details', 'item'); d.dataset.id = String(l.n); d.open = open.has(d.dataset.id);
    const a = el('a', '', '#' + l.n); a.href = 'https://github.com/freeunitorg/freeunit/pull/' + l.n; a.target = '_blank'; a.rel = 'noopener';
    const s = el('summary'), head = el('span', '', '#' + l.n + ' '); head.append(Object.assign(el('span', '', String(l.title).slice(0, 200)), {lang: 'en'})); s.append(head);
    const link = el('p', 'small'), mine = el('p', 'small'), say = () => { const c = kept()[l.n]; mine.textContent = SHELVES.includes(c) ? T('Your choice: {box}. It is kept only in this browser.', {box: name(c)}) : T('Which box would you take?'); };
    const row = el('p'); row.append(...SHELVES.map(b => { const k = el('button', 'btn', name(b)); k.type = 'button'; k.style.cssText = 'margin:0 6px 6px 0;width:auto;flex:none'; k.onclick = () => { try { localStorage.setItem(KEY, JSON.stringify({...kept(), [l.n]: b})); } catch (e) { mine.textContent = T('The browser did not allow it'); return; } say(); }; return k; }));
    d.append(s, el('p', 'small', T('By the files: {files}. By the words: {words}.', {files: name(l.box), words: name(l.words)}) + (l.words === l.box ? ' ' + T('The model is not sure.') : '')), link, mine, row);
    link.append(a); say(); return d;
  }
  function draw(j) {
    if (!j) return list.replaceChildren(el('p', 'small', T('The tray did not load.')));
    const all = j.letters.filter(l => l && Number.isInteger(l.n) && SHELVES.includes(l.box)), tray = all.filter(l => l.state === 'tray' && SHELVES.includes(l.words));
    list.replaceChildren(el('p', 'small', T('Last round: {date}.', {date: day(j.at)})),
      el('p', 'small', T('By the clock: {n} letters read and sorted by their files.', {n: all.length})),
      el('p', 'small', j.round.key.off ? T('With a key: the model was not asked this time.') : T('With a key: a model read the words, {n} letters are in doubt.', {n: tray.length})),
      el('p', 'small', T('By an agent: nothing yet.')),
      ...(tray.length ? tray.map(letter) : [el('p', 'small', T('The tray is empty.'))]));
  }
  const load = async () => { let j = null; try { const r = await fetch('/post/work.json'), got = r.ok && await r.json(); if (got && got.format === 'fu-post/1' && got.round && got.round.key && Array.isArray(got.letters)) j = got; } catch (e) { /* no round on this server */ } box.tray = j; draw(j); };
  box.replaceChildren(el('summary', '', T('The tray of doubtful letters')), list); box.ontoggle = () => { if (box.open && !box.tray) load(); }; if (box.tray) draw(box.tray); else if (box.open) load();
};
if (typeof module !== 'undefined') module.exports = {WORK, SHELVES, judge, prank, sectionOf, linesOf, boxOf, saysOf};

return {judge, prank}; })();
RESIDENTS["doubter"] = (module => {
'use strict';
/* The Doubter: what models said about the code in public reviews, and what a check against the code said. */
const SHELVES = ['build', 'config', 'tests', 'languages'];
const WORK = {
  id: 'doubter', file: 'data/work.json', format: 'fu-doubt/1', record: 'fu-doubt-check/1', keepOrder: true, linkText: 'The conversation on GitHub',
  hint: 'Compare the label with what the command has answered.',
  names: {build: 'Building and checking', config: 'Settings', tests: 'Tests', languages: 'Languages'},
  words: {ok: 'Proved right: {n}', wait: 'Nobody has proved it: {n}', old: 'Turned out wrong: {n}', fake: 'False: {n}'},
  say: {before: 'The Doubter believes nobody yet, and has checked nobody.', way: 'The Doubter is on the way.', go: 'Check the claims',
    when: 'These are claims from public reviews and recorded checks, collected on {date}. No model is asked here.',
    fake: 'The label and the check disagree. The check decides. The Changeling was here.', caught: 'The Doubter has found false labels: {n}.', fine: 'All claims are checked. They sounded equally sure, and only the check told the right ones from the wrong.'},
  shapes(shape, C) {
    const bubble = (paper, mark, more) => shape(m => { m.box(.72, .46, .2, paper, 0, .42, 0, {b: .1}); m.cone(.13, .26, 6, paper, -.18, .14, 0, {rx: Math.PI}); if (more) more(m, mark); });
    const yes = (m, c) => { m.box(.1, .2, .06, c, -.1, .38, .12, {rz: .7}); m.box(.1, .36, .06, c, .08, .43, .12, {rz: -.6}); }, no = (m, c) => { m.box(.09, .4, .06, c, 0, .42, .12, {rz: .8}); m.box(.09, .4, .06, c, 0, .42, .12, {rz: -.8}); };
    return {box: {none: bubble(C.stone), ok: bubble(C.cream, C.pine, yes), wait: bubble(0x9fd8e6, 0x24505c, (m, c) => { for (const x of [-.18, 0, .18]) m.ball(.06, c, x, .42, .12); }), old: bubble(0x8a6a50, C.red, no), fake: bubble(C.red, C.white, no)}};
  },
  scene(m, C, w) {                                   /* a speaker's desk and a magnifier on a stand */
    const x = -w + 1.2; m.box(.9, 1.1, .7, C.wood2, x, .55, 3.8, {b: .04}); m.box(1.1, .1, .8, C.wood, x, 1.15, 3.8, {rx: .25}); m.box(.5, .04, .4, C.cream, x, 1.23, 3.85, {rx: .25});
    const s = w - 1.4; m.box(.1, 1.3, .1, C.wood3, s, .65, 4.3); m.torus(.45, .07, C.gold, s, 1.75, 4.3); m.cyl(.42, .42, .03, 14, 0x9fd8e6, s, 1.75, 4.3, {rx: Math.PI / 2});
  }
};
const TRUTH = {true: 'right', false: 'wrong', null: 'open'}, TONE = {right: 'ok', wrong: 'old', open: 'wait'};
const LABEL = {right: 'The label: right', wrong: 'The label: wrong', open: 'The label: not proved'};
function judge(data) {
  const room = Object.fromEntries(SHELVES.map(s => [s, []]));
  for (const c of data.claims) {
    const is = TRUTH[String(c.check.holds)];
    room[c.group].push({id: c.id, name: c.id, say: c.claim, tone: TONE[is], fake: c.verdict !== is, more: c.link,
      lines: [{t: c.model === 'a model' ? 'Said by a model, the review does not say which.' : 'Said by {model}.', v: {model: c.model}}, {t: 'The check:'}, {t: c.check.how}, {code: '$ ' + c.check.cmd + '\n\n' + c.check.out.join('\n'), kind: c.check.holds === false ? 'bad' : 'good'},
        {t: LABEL[c.verdict], strong: true}, {t: c.lesson, verdict: true}]});
  }
  return room;
}
/* The Changeling writes "right" on a claim that the check has refuted */
function prank(data) { const d = structuredClone(data), c = d.claims.filter(c => c.verdict === 'wrong')[1]; if (c) c.verdict = 'right'; return d; }
if (typeof module !== 'undefined') module.exports = {WORK, SHELVES, judge, prank};

return {judge, prank}; })();
if (typeof module !== 'undefined') module.exports = RESIDENTS;
