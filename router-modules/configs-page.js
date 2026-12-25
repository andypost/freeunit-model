'use strict';
/*
 * The tab "Configurations of frameworks": the choices, the way of one request in words, the advice and the picture. The rules are in configs.js.
 * createConfigs({box, picture, list, start, T, calm, changed}) fills box and picture; list = frameworks/*.json, start = {fw, ask, chosen} from the address.
 */
function createConfigs({box, picture, list, start, T, calm, changed}) {
  let state = start || {fw: list[0], ask: list[0].asks[0], chosen: []}, own = null;          /* own: a configuration from a model that has passed CONFIGS.judge() */
  const ask = createAsk({T, now: () => state.fw, take: config => { own = config; draw(); }});
  const button = (text, on, name, click) => { const b = node('button', 'btn', text); b.type = 'button'; b.dataset.set = name; b.setAttribute('aria-pressed', String(on)); b.addEventListener('click', click); return b; };
  function group(title, buttons) { const f = node('fieldset'), row = node('div', 'choices'); row.append(...buttons); f.append(node('legend', '', T(title)), row); return f; }
  function set(change) {
    const at = document.activeElement?.dataset?.set, open = box.querySelector('#all')?.open, top = box.scrollTop;
    if (change.fw && change.fw !== state.fw) ask.reset(); if (change.fw || change.chosen) own = null;
    state = {...state, ...change}; draw(); changed();
    if (open) box.querySelector('#all').open = true; box.scrollTop = top;
    if (at) box.querySelector(`[data-set="${CSS.escape(at)}"]`)?.focus({preventScroll: true});
  }
  /* The end of a request in one line. */
  function ending(w) {
    if (w.end.kind === 'file') return T(w.secret ? 'The source of the script goes out' : 'The router gives out the file');
    if (w.lost) return T('PHP answers {n}', {n: 404});
    if (w.end.kind === 'app') return T('The request goes to {name}', {name: state.fw.name});
    return T('The router answers {n}', {n: w.end.status});
  }
  function draw() {
    const {fw, ask: target, chosen} = state, config = own || CONFIGS.make(fw, chosen), w = CONFIGS.walk(fw, config, target), other = CONFIGS.changed(fw, config);
    const out = node('div', 'answer'), says = node('ol'), page = `https://docs.freeunit.org/${fw.from.page}/`; out.setAttribute('role', 'status');
    says.append(...w.say.map(x => node('li', '', T(x.s, x.v)))); out.append(node('h2', w.secret ? 'shut' : '', ending(w)), says);
    box.replaceChildren(group('Framework', list.map(f => button(f.name, f === fw, 'fw:' + f.id, () => set({fw: f, ask: f.asks[0], chosen: []})))),
      group('Request', fw.asks.map(a => button(a, a === target, 'ask:' + a, () => set({ask: a})))), out, node('h2', '', T('What can be better')));
    for (const a of CONFIGS.advice(fw)) {
      const on = chosen.includes(a.id), one = node('div', 'advice'); one.append(button((on ? '✓ ' : '+ ') + T(a.n), on, 'advice:' + a.id, () => set({chosen: on ? chosen.filter(x => x !== a.id) : [...chosen, a.id]})), node('p', 'soft', T(a.why, a.gap)));
      box.append(one);
    }
    if (own) box.append(node('p', 'soft', T('Now the picture shows the configuration of the model.')), button(T('Back to the documentation'), false, 'back', () => set({chosen: []})));
    const moved = node('ul', 'goals'); moved.append(...other.map(x => node('li', '', x.ask + ': ' + T(x.after.end.kind === 'app' ? 'now the framework answers' : 'now the answer is another one'))));
    if (chosen.length || own) box.append(node('h2', '', T('What changed for the requests above')), other.length ? moved : node('p', 'soft', T('Nothing: every request goes the same way as before.')));
    const all = node('details'), link = node('a', '', T('This page of the documentation')); link.href = page; link.target = '_blank'; link.rel = 'noopener';
    all.id = 'all'; all.append(node('summary', '', T('The whole configuration')), node('pre', '', CONFIGS.text(config))); box.append(all, ask.box, link,
      node('p', 'soft', T('The answers were compared with FreeUnit 1.37.3. Small scripts stood in for the framework.')));
    drawWay(picture(), config, w, target, ending(w), T, calm);
  }
  return {set, relabel() { ask.relabel(); draw(); }, get state() { return state; }, get name() { return CONFIGS.toName(state.fw, state.ask, state.chosen); }};
}

/* The road of the request: the rules stand in a row, under each one its goal; the spare way goes further down. */
function drawWay(box, config, w, ask, ending, T, calm) {
  if (!box) return;
  const rules = config.routes, n = rules.length, X = i => 150 + i * (n > 1 ? 330 / (n - 1) : 0), top = 74, goal = 190, low = 306;
  const esc = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt()};`), text = (x, y, s, cls = '') => `<text x="${x}" y="${y}" text-anchor="middle" class="${cls}">${esc(s)}</text>`, road = (d, on) => `<path d="${d}" class="road${on ? ' on' : ''}"/>`;
  const at = w.rule, end = at === null ? n - 1 : at, app = (x, y, on) => `<g data-goal="app"><rect x="${x - 26}" y="${y - 14}" width="52" height="34" fill="#2d6fb7"/><path d="M${x - 34} ${y - 14}h68L${x} ${y - 38}z" fill="#1d4c80"/><rect x="${x - 7}" y="${y + 2}" width="14" height="18" fill="${on ? '#ffcf70' : '#fff'}"/></g>`;
  const files = (x, y) => `<g data-goal="files"><rect x="${x - 28}" y="${y - 24}" width="56" height="46" rx="4" fill="#c79a63"/>${[0, 1].map(k => `<rect x="${x - 22}" y="${y - 18 + k * 19}" width="44" height="15" rx="2" fill="#fffaf2"/><rect x="${x - 5}" y="${y - 12 + k * 19}" width="10" height="3" fill="#c79a63"/>`).join('')}</g>`;
  const shut = (x, y) => `<g data-goal="shut"><circle cx="${x}" cy="${y}" r="22" fill="#c8452f"/><rect x="${x - 13}" y="${y - 4}" width="26" height="8" rx="2" fill="#fff"/></g>`;
  let s = road(`M40 ${top}H${X(n - 1)}`) + rules.map((r, i) => road(`M${X(i)} ${top}V${r.action.fallback ? low : goal}`)).join('');
  const y = w.fallback ? low : goal, path = `M40 ${top}H${X(end)}` + (at === null ? '' : `V${y}`); s += road(path, true);
  s += `<rect x="12" y="${top - 26}" width="56" height="40" rx="5" fill="#333b45"/><rect x="17" y="${top - 21}" width="46" height="30" rx="2" fill="#ffcf70"/>` + text(270, 24, ask, 'hot') + text(40, top + 36, T('Browser'));
  rules.forEach((r, i) => {
    const x = X(i), hot = i === at, a = r.action;
    s += `<g data-rule="${i}" data-on="${hot}"><rect x="${x - 19}" y="${top - 19}" width="38" height="38" rx="9" fill="${hot ? '#a8432f' : '#fffaf2'}" stroke="#a8432f" stroke-width="3"/><text x="${x}" y="${top + 6}" text-anchor="middle" style="fill:${hot ? '#fff' : '#1d3138'};font-weight:700">${i + 1}</text></g>`;
    s += a.return ? shut(x, goal) + text(x, goal + 44, a.return, hot ? 'hot' : 'off') : a.share ? files(x, goal) : app(x, goal, hot) + text(x, goal + 42, (a.pass || a.proxy).split('/').at(-1), hot ? 'hot' : 'off');
    if (a.share) s += text(x, goal + 44, T('Files'), hot && !w.fallback ? 'hot' : 'off');
    if (a.fallback) s += app(x, low, hot && w.fallback) + text(x, low + 42, String(a.fallback.pass || a.fallback.proxy || a.fallback.return || T('Files')).split('/').at(-1), hot && w.fallback ? 'hot' : 'off');
  });
  const lamp = '<g id="letter"><circle r="16" fill="#ffd874" opacity=".4"/><rect x="-13" y="-9" width="26" height="18" rx="2" fill="#fffaf2" stroke="#b5762e" stroke-width="2.500"/><path d="M-12 -8L0 3L12 -8" fill="none" stroke="#b5762e" stroke-width="2.500"/>';
  s += calm ? `${lamp.replace('<g ', `<g transform="translate(${X(end) + (at === null ? 0 : 38)} ${at === null ? top : y - 30})" `)}</g>` : `${lamp}<animateMotion dur="5s" repeatCount="indefinite" keyPoints="0;1;1" keyTimes="0;.7;1" calcMode="linear" path="${path}"/></g>`;
  box.innerHTML = `<svg viewBox="0 0 540 362" role="img" aria-label="${esc(ask + ': ' + ending)}">${s}</svg>`;
}
