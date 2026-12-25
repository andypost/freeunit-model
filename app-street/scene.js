'use strict';
/* What happens inside a house, drawn flat as SVG. No page code and no clock here: every function takes the time, so node can check it.
   scene (core shared with the scenes of the protocols): {kind: 'app', entry: [step], handling: [step], answer: [step], forgets, crowd}
   step: {title, say, ms, code}; only say is required. forgets: the rooms go dark when the answer is out.
   crowd: [{id, title, by: 'process' | 'thread' | 'loop', all, rows: [[begin, end, lane, answer], ...], says}], milliseconds, measured. */
const Scene = {
  steps: s => ['entry', 'handling', 'answer'].flatMap(part => s[part].map((x, i) => ({...x, part, i}))),
  /* where the letter stands at step n of one letter */
  spot(s, n) {
    const x = Scene.steps(s)[n], w = 216 / s.handling.length;
    if (x.part === 'entry') return [82, 128 - x.i * 60 / Math.max(1, s.entry.length - 1)];
    if (x.part === 'handling') return [134 + w * (x.i + .5), 104];
    return x.i === s.answer.length - 1 ? [22, 118] : [82, 92];
  },
  /* where the eight letters are at the time t: waiting, inside (on which lane), or answered */
  at: (c, t) => c.rows.map(([begin, end, lane, answer], n) => ({n, lane, state: t < begin ? 'queue' : t < end ? 'in' : t < answer ? 'out' : 'done', part: Math.min(1, Math.max(0, (t - begin) / (end - begin)))})),
  lanes: c => 1 + Math.max(...c.rows.map(r => r[2])),
  letter: (x, y, n, fill = '#ffc861') => `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"><rect x="-11" y="-8" width="22" height="16" rx="2" fill="${fill}" stroke="#2a1a02" stroke-width="1.5"/>${n ? `<text y="4.5" text-anchor="middle" font-size="12" font-weight="600" fill="#2a1a02">${n}</text>` : '<path d="M-11 -8l11 9 11-9" fill="none" stroke="#2a1a02" stroke-width="1.5"/>'}</g>`,
  /* one letter; n is a step, a fraction is the way to the next one */
  one(s, n) {
    const all = Scene.steps(s), k = Math.floor(n), a = Scene.spot(s, k), b = Scene.spot(s, Math.min(k + 1, all.length - 1)), f = n - k, w = 216 / s.handling.length, now = all[k];
    const over = k === all.length - 1, lit = i => s.forgets && over ? false : now.part === 'answer' || now.part === 'handling' && i <= now.i;
    return '<path d="M0 146h360" stroke="#f4efe2" stroke-width="3"/><path d="M10 146v-18M34 146v-18" stroke="#5a3a1e" stroke-width="4"/><path d="M4 126h36" stroke="#5a3a1e" stroke-width="5"/>'
      + `<path d="M58 146V44h48v102z" fill="#17403c" stroke="#2f5f58" stroke-width="2"/><path d="M52 46l30-26 30 26z" fill="#f4efe2"/>`
      + `<path d="M122 62L242 14l120 48z" fill="#f4efe2"/>` + s.handling.map((x, i) => `<rect x="${134 + w * i}" y="62" width="${w}" height="84" fill="${lit(i) ? '#7a5418' : '#0a2624'}" stroke="#2f5f58" stroke-width="2"/><text x="${134 + w * (i + .5)}" y="82" text-anchor="middle" font-size="13" font-weight="600" fill="#f4efe2">${s.entry.length + i + 1}</text>`).join('')
      + Scene.letter(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f - Math.sin(f * Math.PI) * 14);
  },
  /* eight letters at once */
  crowd(c, t) {
    const n = Scene.lanes(c), h = 144 / n, wait = [], out = [], here = Array.from({length: n}, () => []); let s = '';
    for (const x of Scene.at(c, t)) (x.state === 'queue' ? wait : x.state === 'in' ? here[x.lane] : out).push(x);
    /* one frame around everything that shares one process */
    if (c.by !== 'process') s += '<rect x="101" y="1" width="158" height="154" rx="10" fill="none" stroke="#3fe0bd" stroke-width="2" stroke-dasharray="5 4"/>';
    here.forEach((l, i) => {
      const y = 6 + h * i, m = y + h / 2; s += `<rect x="106" y="${y + 2}" width="148" height="${h - 4}" rx="8" fill="${l.length ? '#4a3a1c' : '#0a2624'}" stroke="#2f5f58" stroke-width="2"/>`;
      if (c.by === 'loop') { s += `<circle cx="180" cy="${m}" r="46" fill="none" stroke="#2f5f58" stroke-width="4"/>`; l.forEach((x, k) => { const a = l.length > 1 ? x.n / c.rows.length * 2 * Math.PI + t / 60 : -Math.PI / 2; s += Scene.letter(180 + 46 * Math.cos(a), m + 46 * Math.sin(a), x.n + 1); }); }
      else l.forEach(x => { s += Scene.letter(124 + 112 * x.part, m, x.n + 1); });
    });
    const pile = (l, x) => l.map((p, i) => Scene.letter(x + (i % 2) * 28, 26 + (i >> 1) * 34, p.n + 1, x > 200 ? '#3fe0bd' : '#ffc861')).join('');
    return s + pile(wait, 28) + pile(out, 300);
  }
};
if (typeof module !== 'undefined') module.exports = Scene;
