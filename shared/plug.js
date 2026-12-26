'use strict';
/* The shipyard on the map: the only thing citymap/page.js talks to. The facts of the last build come from data/yard.json. While the card is open, and at most every two minutes, the page asks GitHub itself for the list of open pull requests:
   one public address, no account. So a new one shows up at once, its details with the next build. */
function YardPlug({T, el, code, folk, world, bubble, redraw, calm, over}) {
  const KEY = 'fu-yard', EVERY = 12e4, now = () => performance.now() / 1000;
  const style = el('style', '', YardCard.css); document.head.append(style);
  let base = null, data = null, fresh = [], fault = false, askedAt = -EVERY, open = false, card = null, scene = null, last = null;
  try { last = +localStorage.getItem(KEY) || null; } catch (e) { /* no storage: every look is the first one */ }
  if (folk) scene = YardScene(world.kit, folk.body('yard'));
  const postwoman = folk && new THREE.Vector3();
  const board = over && YardBoard({T, el, code, open: over.open}); if (board) over.stage.append(board.node);
  function show() {
    if (!data) return; if (card) card.show(data, {news: fresh, old: Yard.old(data, Date.now()), fault});
    if (board) board.show(data, {old: Yard.old(data, Date.now())});
    if (scene) scene.set(data.prs.map(p => ({...p, state: Yard.state(p)}))); redraw();
  }
  function take(list) {
    data = Yard.join(base, list); const came = Yard.fresh(data, last, Date.now());
    if (came.length) {
      fresh = came; last = Math.max(...came.map(p => p.n)); try { localStorage.setItem(KEY, last); } catch (e) { /* no storage */ }
      if (scene) { scene.news(came); if (calm.matches) setTimeout(redraw, 6200); } else bubble('yard', T(came.length > 1 ? 'New: {list}. The Postwoman has a letter about them.' : 'New: {list}. The Postwoman has a letter about it.', {list: came.map(p => '#' + p.n).join(', ')}));
    }
    show();
  }
  async function ask() {
    if (!open || !base || document.hidden || Date.now() - askedAt < EVERY) return; askedAt = Date.now();
    try { const r = await fetch(Yard.LIST(base.repos[0].repo), {credentials: 'omit', referrerPolicy: 'no-referrer'}); if (!r.ok) throw new Error('GitHub ' + r.status); const list = await r.json(); fault = false; take(list); }
    catch (e) { console.warn(e); fault = true; show(); }
  }
  fetch('data/yard.json').then(r => { if (!r.ok) throw new Error('yard ' + r.status); return r.json(); }).then(d => { if (d.format !== 'fu-yard/1') throw new Error(d.format); base = d; take(null); ask(); }).catch(e => console.warn(e));
  setInterval(ask, 1e4); document.addEventListener('visibilitychange', ask);
  return {
    card() { card = YardCard({T, el, code: code()}); show(); return card.node; },
    opened(is, somebody) { open = is; if (board) board.node.style.visibility = somebody ? 'hidden' : ''; if (scene) scene.near(is); ask(); },
    draw(clock) { if (scene) scene.draw(calm.matches ? now() : clock, calm.matches, folk.body('postwoman').getWorldPosition(postwoman)); }
  };
}
