'use strict';
/*
 * The bench "Build a router": the choices, the answer and the flat picture. The rules are in assemble.js, the four modules in houses/<id>.json.
 * createBench({box, T, houses, changed}) fills box; .result is the last answer. drawRoad(box, result, houses, T, calm) draws the picture without 3D.
 */
const node = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const PROTO = {h1: 'HTTP/1.1', h2: 'HTTP/2', h3: 'HTTP/3'};

function createBench({box, start, T, houses, changed}) {
  const LEGEND = {build: 'Server', tls: 'TLS lock', h2: 'HTTP/2 module', config: 'Listener', want: 'Browser knows up to'}, won = new Set(), choices = [], sets = [];
  let result = ASSEMBLE.assemble(start || {}), parts;
  const set = o => { result = ASSEMBLE.assemble(o); refresh(); changed(result); }, choose = (key, value) => set({...result.options, [key]: value});
  function relabel() {
    choices.length = 0; sets.length = 0;
    parts = {head: node('h2'), say: node('ol'), state: node('p', 'soft'), goals: node('ul', 'goals'), hood: node('details')};
    const out = node('div', 'answer'); out.setAttribute('role', 'status'); out.append(parts.head, parts.say); box.replaceChildren(out);
    for (const key in LEGEND) {
      const set = node('fieldset'), row = node('div', 'choices'); set.append(node('legend', '', T(LEGEND[key])), row);
      for (const [value, name] of ASSEMBLE.CHOICES[key]) { const b = node('button', 'btn', T(name)); b.type = 'button'; b.dataset.set = `${key}:${value}`; b.addEventListener('click', () => choose(key, value)); row.append(b); choices.push({b, key, value}); }
      box.append(set); sets.push({set, key});
    }
    const mods = node('details'), list = node('dl', 'mods'); mods.append(node('summary', '', T('The four modules')), list);
    for (const h of ['tls', 'h1', 'h2', 'h3'].map(id => houses[id])) { const d = node('dd', '', T(h.does)); for (const f of h.facts) d.append(node('span', '', T(f.say)), node('code', '', f.src)); list.append(node('dt', '', h.name), d); }
    box.append(node('h2', '', T('Three tasks')), parts.goals, parts.state, parts.hood, mods); refresh();
  }
  function refresh() {
    const o = result.options, r = result;
    for (const c of choices) { c.b.hidden = !ASSEMBLE.can(o, c.key, c.value); c.b.setAttribute('aria-pressed', String(o[c.key] === c.value)); }
    for (const {set, key} of sets) set.hidden = choices.filter(c => c.key === key && !c.b.hidden).length < 2;      /* nothing to choose */
    parts.head.textContent = r.open ? T('They speak {p}', {p: PROTO[r.speaks]}) : T('The door stays closed'); parts.head.className = r.open ? '' : 'shut';
    parts.say.replaceChildren(...r.say.map(s => node('li', '', T(s))));
    for (const g of ASSEMBLE.GOALS) if (g.done(r)) won.add(g.id);
    parts.goals.replaceChildren(...ASSEMBLE.GOALS.map(g => { const li = node('li', won.has(g.id) ? 'done' : '', (won.has(g.id) ? '✓ ' : '○ ') + T(g.n)); li.dataset.goal = g.id; return li; }));
    parts.state.textContent = T(o.build === 'release' ? 'This is the released server.' : 'This server is a draft and in no release. The answers were recorded from test builds of open pull requests.');
    const k = ASSEMBLE.recipe(o), open = parts.hood.open; parts.hood.replaceChildren(node('summary', '', T('Commands, configuration, log')), node('pre', '', k.build), node('pre', '', k.config));
    if (r.error) parts.hood.append(node('p', '', T('The server answers:')), node('pre', '', r.error));
    if (r.log.length) parts.hood.append(node('p', '', T('In the log:')), node('pre', '', r.log.join('\n')));
    parts.hood.open = open;
  }
  relabel();
  return {relabel, set, choose, get result() { return result; }};
}

/* The figure of a house from the front: a box is a rectangle, a cone a triangle, and so on. Far parts first. */
function front(figure, x, y, size, ghost) {
  const S = v => +(v * size).toFixed(1), g = [];
  for (const [kind, dim, colour, [px, py]] of [...figure.parts].sort((a, b) => a[3][2] - b[3][2])) {
    const look = ghost ? 'fill="none" stroke="var(--plan)" stroke-width="1.5" stroke-dasharray="4 3"' : `fill="${colour}"`, cx = x + S(px), cy = y - S(py);
    if (kind === 'box') g.push(`<rect x="${cx - S(dim[0] / 2)}" y="${cy - S(dim[1] / 2)}" width="${S(dim[0])}" height="${S(dim[1])}" rx="1.5" ${look}/>`);
    else if (kind === 'cyl') g.push(`<rect x="${cx - S(dim[1])}" y="${cy - S(dim[2] / 2)}" width="${S(dim[1] * 2)}" height="${S(dim[2])}" ${look}/>`);
    else if (kind === 'cone') g.push(`<path d="M${cx - S(dim[0])} ${cy + S(dim[1] / 2)}h${S(dim[0] * 2)}L${cx} ${cy - S(dim[1] / 2)}z" ${look}/>`);
    else if (kind === 'ball') g.push(`<circle cx="${cx}" cy="${cy}" r="${S(dim[0])}" ${look}/>`);
    else if (kind === 'torus') g.push(`<circle cx="${cx}" cy="${cy}" r="${S(dim[0])}" fill="none" stroke="${ghost ? 'var(--plan)' : colour}" stroke-width="${S(dim[1] * 2)}"/>`);
  }
  return g.join('');
}

/* One lane for every house with a "scene"; ids = only these. */
function drawRoad(box, r, houses, T, calm, ids = Object.keys(houses).filter(i => houses[i].scene)) {
  const o = r.options, Y = Object.fromEntries(ids.map((p, i) => [p, 112 + i * 120])), low = 112 + (ids.length - 1) * 120, mid = (112 + low) / 2 - 6, went = r.speaks || ids[0], y = Y[went] - 6, has = {h1: true, h2: o.h2};
  const esc = s => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt()};`), text = (x, v, s, cls = '') => `<text x="${x}" y="${v}" text-anchor="middle" class="${cls}">${esc(s)}</text>`;
  const road = (v, on) => `<path d="M60 ${v}H372" class="road${on ? ' on' : ''}"/>`;
  const path = r.open ? `M60 ${y}H400V${mid}H520` : `M60 ${y}H165`;
  let s = Object.keys(Y).map(p => road(Y[p] - 6, r.open && p === went)).join('');
  s += `<path d="M400 ${mid}H520" class="road${r.open ? ' on' : ''}"/>`;
  s += `<g data-at="browser"><rect x="14" y="${y - 34}" width="56" height="40" rx="5" fill="#333b45"/><rect x="19" y="${y - 29}" width="46" height="30" rx="2" fill="#ffcf70"/><rect x="34" y="${y + 6}" width="16" height="6" fill="#333b45"/></g>` + text(42, y + 30, T('Browser'));
  for (const p of ids) if (houses[p].scene.gate === 'tls') s += `<g data-at="tls-${p}" data-in="${r.lock}">${front(houses.tls.figure, 172, Y[p], 17, !r.lock)}</g>`;
  s += text(172, 28, 'TLS', r.open || r.lock ? '' : 'off');
  for (const p in Y) s += `<g data-at="${p}" data-in="${!!has[p]}">${front(houses[p].figure, 292, Y[p], 20, !has[p])}</g>` + text(292, Y[p] + 19, houses[p].name, p === r.speaks ? 'hot' : has[p] ? '' : 'off');
  s += `<rect x="386" y="40" width="28" height="${low - 34}" rx="4" fill="#c79a63"/>` + [...Array(Math.floor((low - 40) / 34))].map((_, i) => `<rect x="391" y="${50 + i * 34}" width="18" height="20" rx="2" fill="#fffaf2"/>`).join('') + text(400, 28, T('Table'));
  s += `<circle cx="478" cy="${mid}" r="34" fill="#a8432f"/><circle cx="478" cy="${mid}" r="24" fill="#f3e6cc"/>` + text(478, mid + 54, T('Core'));
  const lamp = '<g id="lamp"><circle r="15" fill="#ffd874" opacity=".35"/><rect x="-7" y="-9" width="14" height="18" rx="3" fill="#ffd874" stroke="#b5762e" stroke-width="3"/>';
  const [ex, ey] = r.open ? [520, mid] : [130, y];
  s += calm ? `${lamp.replace('<g ', `<g transform="translate(${ex} ${ey})" `)}</g>` : `${lamp}<animateMotion dur="${r.open ? 6 : 4}s" repeatCount="indefinite" path="${path}${r.open ? `H400V${y}H60` : 'H60'}"/></g>`;
  if (!r.open) s += `<g data-at="shut"><circle cx="172" cy="${y}" r="19" fill="#c8452f"/><rect x="160" y="${y - 4}" width="24" height="8" rx="2" fill="#fff"/></g>`;
  box.innerHTML = `<svg viewBox="0 0 540 ${Math.max(low + 33, mid + 66)}" role="img" aria-label="${esc(r.open ? T('They speak {p}', {p: PROTO[r.speaks]}) : T('The door stays closed'))}">${s}</svg>`;
}
