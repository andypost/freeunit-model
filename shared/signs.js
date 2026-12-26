'use strict';
/* A sign over the head of an agent that stands at its house (?try=signs): colour and shape say how it stands with its job, as on the board. Nothing over a free one.
   One element of the page for 3D and for the still picture. The words for a reader aloud are in the card of the bot. */
const Signs = (() => {
  const SHAPE = {taken: '<circle cx="16" cy="16" r="14"/>', sent: '<rect x="3" y="3" width="26" height="26" rx="6"/>', asked: '<path d="M16 1.5 30.5 16 16 30.5 1.5 16z"/>', job: '<circle cx="16" cy="16" r="12"/>', none: '<circle cx="16" cy="16" r="13"/>'};
  /* state: the first word of the table of the bot; n: how many jobs; marks: MARKS of folk.js. Empty when there is no sign. Pure. */
  function draw(state, n, marks) {
    if (!SHAPE[state]) return ''; const [colour, line] = marks[state], quiet = state === 'none';
    return `<svg viewBox="0 0 32 32" width="30" height="30"><g fill="${quiet ? '#0e2b2acc' : colour}" stroke="${quiet ? colour : '#0e2b2a'}" stroke-width="2"${quiet ? ' stroke-dasharray="4 3"' : ''}>${SHAPE[state]}</g>`
      + `<path transform="translate(7.6 7.6) scale(.7)" fill="none" stroke="${quiet ? colour : '#0e2b2a'}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="${quiet ? 'M12 8v5M12 16.5v.1' : line}"/></svg>`
      + (n > 1 ? `<b>${n > 9 ? '9+' : n}</b>` : '');
  }
  /* where the heads are: in the world for 3D, and in every still picture by the camera that made it */
  const heads = [];
  function stand(still, city, places, turn) {
    for (const p of places) if (p.bot && p.spots) { const a = turn(p), [x, z] = p.spots.stand, at = [p.at[0] + x * Math.cos(a) + z * Math.sin(a), (p.up || .06) + 2.45, p.at[1] + z * Math.cos(a) - x * Math.sin(a)];
      heads.push({bot: p.bot, at, on: new Map(Object.entries(city.camera || {}).map(([k, cam]) => [still[k], Figure.project(at, cam)]))}); }
  }
  /* v: the still picture as page.js sees it, or a falsy value in 3D, where project(point) is asked; of(bot) gives [state, n] */
  function lay(v, box, of, project, marks) {
    const rects = [];   /* where the signs lie, so that the labels step aside */
    for (const h of heads) {
      const [state, n] = of(h.bot), html = v && v.near ? '' : draw(state, n, marks), q = !html ? null : v ? h.on.has(v.s) && {x: v.x0 + h.on.get(v.s)[0] * v.k, y: v.y0 + h.on.get(v.s)[1] * v.k, z: 0} : project(h.at);
      if (!h.i) { h.i = document.createElement('i'); h.i.className = 'sign'; h.i.setAttribute('aria-hidden', 'true'); box.prepend(h.i); }
      h.i.hidden = !q || q.z >= 1; if (h.i.hidden) continue; const key = state + n;
      if (h.i.dataset.key !== key) { h.i.dataset.key = key; h.i.dataset.bot = h.bot; h.i.innerHTML = html; }
      h.i.style.transform = `translate(${Math.round(q.x)}px,${Math.round(q.y)}px) translate(-50%,-100%)`; rects.push([q.x - 16, q.y - 32, q.x + 16, q.y]);
    }
    return rects;
  }
  return {draw, stand, lay};
})();
if (typeof module !== 'undefined') module.exports = Signs;
