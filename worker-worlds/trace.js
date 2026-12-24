'use strict';
/* Reads a trace of the module fu_worker_trace (format fu-worker-trace/1) and cuts it into steps.
   The steps touch each other: together they are exactly the whole request. No page needed, so check.mjs can test it. */
const Trace = (() => {
  const LISTENER = {route: 'RouterListener::onKernelRequest', dynamic: 'DynamicPageCacheSubscriber::onRequest', strategy: 'HtmlResponsePlaceholderStrategySubscriber::onRespond', fill: 'HtmlResponseSubscriber::onRespond'};
  function steps(tr) {
    const S = tr.spans, one = (k, n) => S.find(s => s.k === k && s.n === n), by = n => S.find(s => s.k === 'listener' && s.n.endsWith(n));
    const all = one('shell', 'all'), cut = [], at = (id, t) => { if (t !== undefined) cut.push([id, t]); };
    if (!all) throw new Error('no span "all"');
    const prepare = one('shell', 'prepare'), kernel = one('shell', 'symfony kernel');
    const asked = one('event', 'kernel.request'), called = one('event', 'kernel.controller'), view = one('event', 'kernel.view'), answer = one('event', 'kernel.response'), after = one('event', 'kernel.terminate');
    const collect = one('page', 'prepare'), route = by(LISTENER.route), dynamic = by(LISTENER.dynamic), strategy = by(LISTENER.strategy), fill = by(LISTENER.fill);
    at('wake', 0);
    at('pagecache', all.s);
    if (kernel) {
      at('prepare', prepare?.s); at('who', kernel.s); at('route', route?.s); at('dynamic', dynamic?.s);
      if (called) at('controller', called.s);
      if (view && collect) {
        at('content', view.s);
        const inside = S.filter(s => s.up === S.indexOf(collect) && s.k === 'template');
        at('assemble', inside.length ? Math.max(...inside.map(s => s.e)) : collect.s);
        at('html', collect.e);
      }
      if (answer) {
        at('store', answer.s);
        if (strategy && fill) {
          at('holes', strategy.s); at('fill', fill.s);
          const filled = S.filter(s => s.k === 'fill' && s.up === S.indexOf(fill));
          at('assets', filled.length ? Math.max(...filled.map(s => s.e)) : fill.s);
        }
        at('out', kernel.e);
      }
    }
    at('send', all.e);
    if (after) at('after', after.s);
    /* a half-finished copy was found: there is nothing to put on the shelf */
    const list = cut.filter(([id]) => !(id === 'store' && tr.dynamic_cache === 'HIT')).map(([id, s]) => ({id, s}));
    list.forEach((x, i) => { x.e = i + 1 < list.length ? list[i + 1].s : tr.end; x.ms = x.e - x.s; });
    for (const x of list) x.queries = tr.query_at.filter(q => q >= x.s && q < x.e).length;
    return list;
  }
  /* pieces of the page: what was made, what came from the cache */
  function pieces(tr) {
    const made = tr.spans.filter(s => s.k === 'fill' && s.n !== 'ready');
    return tr.spans.filter(s => s.k === 'piece' || s.k === 'hole').map(s => {
      const f = s.k === 'hole' && s.r !== 'hit' ? made.find(m => m.n === s.n) : null;
      return {name: s.n, hole: s.k === 'hole', r: s.r, t: s.s, ms: f ? f.e - f.s : 0, q: f ? f.q : 0, done: f ? f.e : s.s};
    });
  }
  const short = n => n.replace(/^entity_view:/, '').replace(/^Drupal\\.*\\/, '').replace(/^.*\\/, '');
  function read(text) {
    const tr = JSON.parse(text);
    if (tr?.format !== 'fu-worker-trace/1' || !Array.isArray(tr.spans) || !Array.isArray(tr.query_at)) throw new Error('format');
    steps(tr);
    return tr;
  }
  return {steps, pieces, short, read};
})();
if (typeof module !== 'undefined') module.exports = Trace;
