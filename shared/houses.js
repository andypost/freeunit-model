'use strict';
/* The houses that are files of their own (houses/<id>/), on the map. page.js calls join() once, stand() once and lay() for every flat picture; folk.js builds the figure in 3D. */
const Houses = (() => {
  /* The town as one visitor sees it. city.trial holds the next versions; trying(id) says whether this visitor asked for one. A next version takes the place of the house of the same name, or stands beside the others. Pure. */
  function join(city, trying) {
    const next = (city.trial || []).filter(p => trying(p.id)); if (!next.length) return city; const said = Object.fromEntries(next.map(p => [p.id, p.says]));
    return {...city, places: [...city.places.map(p => next.find(n => n.id === p.id) || p), ...next.filter(p => p.fresh)], phrases: {...city.phrases, ...said}};
  }
  /* ---- the flat picture: a house that the still picture does not show yet is painted over it, by the camera that made the picture ---- */
  const bulbs = []; const floor = p => p.up || .06, canvases = new Map(); let layers = [], shown = null;
  function stand(still, city) {
    layers = Object.entries(city.camera || {}).map(([k, cam]) => {
      const s = still[k], list = city.places.filter(p => p.figure && (p.trial || !s.at[p.id]));
      for (const p of list) s.at[p.id] = Figure.project([p.at[0], floor(p) + p.figure.tall, p.at[1]], cam).slice(0, 2).map(Math.round); return {s, cam, list};
    }).filter(l => l.list.length);
    /* the lamp of an agent's house: its place in every picture, so that it can burn there as well */
    for (const p of city.places) if (p.spots) { const a = turn(p), [x, y, z] = p.spots.lamp; bulbs.push({p, at: new Map(Object.entries(city.camera || {}).map(([k, cam]) => [still[k], Figure.project([p.at[0] + x * Math.cos(a) + z * Math.sin(a), floor(p) + y, p.at[1] + z * Math.cos(a) - x * Math.sin(a)], cam)]))}); }
    return still;
  }
  /* v: what page.js calls picture(), or a falsy value when 3D is on */
  function lay(v, stage, first) {
    for (const b of bulbs) { const q = v && !v.near && b.at.get(v.s); if (!q) { if (b.i) b.i.hidden = true; continue; } if (!b.i) { b.i = document.createElement('i'); b.i.className = 'bulb'; b.i.setAttribute('aria-hidden', 'true'); stage.querySelector('canvas').after(b.i); } b.i.hidden = false; const w = first(b.p.bot), c = Play.shine(b.p.glow, w); b.i.dataset.on = c ? Play.stands(w) : ''; b.i.style.setProperty('--c', c || '#31504d'); b.i.style.transform = `translate(${v.x0 + q[0] * v.k}px,${v.y0 + q[1] * v.k}px) translate(-50%,-50%)`; }
    const l = v && !v.near && layers.find(l => l.s === v.s) || null; if (l && !canvases.has(l)) {
      const c = document.createElement('canvas'); c.className = 'houses'; c.setAttribute('aria-hidden', 'true'); c.style.cssText = `inset:0 auto auto 0;width:${l.s.w}px;height:${l.s.h}px;opacity:1;transform-origin:0 0;pointer-events:none`;
      Figure.paint(c, l.list.map(p => ({figure: p.figure, at: [p.at[0], floor(p), p.at[1]], ry: turn(p)})), l.cam); stage.querySelector('canvas').after(c); canvases.set(l, c);
    }
    if (shown && shown !== l) canvases.get(shown).hidden = true; shown = l; if (l) { const c = canvases.get(l); c.hidden = false; c.style.transform = `translate(${v.x0}px,${v.y0}px) scale(${v.k})`; }
  }
  const turn = p => .25 - p.at[0] * .02;   /* as in folk.js: everybody looks a little to the middle of the town */
  /* a visitor with something on trial sees it said, and one button ends it */
  function banner(box, places, T, flags) {
    const on = places.filter(p => p.trial); box.hidden = !on.length; if (!on.length) return; const s = document.createElement('p'), b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; s.textContent = T('On trial: {list}. Only this browser shows it.', {list: on.map(p => T(p.name)).join(', ')}); b.textContent = T('Show the usual city'); b.addEventListener('click', () => flags.set('try', 'off')); box.replaceChildren(s, b);
  }
  return {join, stand, lay, turn, banner};
})();
if (typeof module !== 'undefined') module.exports = Houses;
