'use strict';
/* The Guest with a suitcase: a recorded build of FreeUnit from the source in a clean container, step by step. */
const SHELVES = ['source', 'build', 'language', 'start'];
const WORK = {
  id: 'guest', file: 'data/work.json', format: 'fu-guest/1', record: 'fu-guest-check/1', open: true, keepOrder: true,
  hint: 'Compare the exit code with what the machine has answered.',
  names: {source: 'Get the source', build: 'Build the server', language: 'Add a language', start: 'Start it'},
  words: {ok: 'Worked: {n}', wait: 'Stops: {n}', old: 'Stuck: {n}', fake: 'False: {n}'},
  say: {before: 'The Guest has just arrived, the suitcase is empty.', way: 'The Guest is on the way.', go: 'Build it from scratch',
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
