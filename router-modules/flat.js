'use strict';
/* The page without 3D: the same tabs, the bench with a flat picture, and the stories in words. */
function flatPage({progress, houses, frameworks, T, still}) {
  const $ = id => document.getElementById(id), stage = $('flat'), tabs = []; let story = PROTOCOL.wanted().story, bench, configs;
  document.body.classList.add('flat'); stage.hidden = false; $('side').hidden = $('about').hidden = true;
  function show(s) {
    story = s; PROTOCOL.address(s.bench ? 'build-' + ASSEMBLE.toName(bench.result.options) : s.configs ? 'config-' + configs.name : s.id); document.body.classList.toggle('build', !!(s.bench || s.configs)); document.body.classList.toggle('configs', !!s.configs); stage.scrollTop = 0;
    tabs.forEach((b, i) => { b.setAttribute('aria-pressed', String(STORIES[i] === s)); b.textContent = T(STORIES[i].n); });
    if (s.bench) return drawRoad(stage, bench.result, houses, T, still);
    if (s.configs) return configs.relabel();
    if (s.protocol) return PROTOCOL.draw(stage, s, houses, T, still);
    const list = node('ol'); stage.replaceChildren(node('h2', '', T(s.n)), list);
    if (s.id === 'site') for (const [id, parts] of Object.entries(progress.sites)) for (const p of parts) list.append(node('li', '', `${T(PLACE_TEXT[id][0])}: ${T(p.n)} (${T(STATE_TEXT[p.state])}${p.v ? ', ' + p.v : ''}${p.pr ? ', #' + p.pr.split('#')[1] : ''})`));
    else for (const x of s.steps) list.append(node('li', '', T(x.say, {n: METRICS.EACH})));
  }
  bench = createBench({box: $('bench'), start: PROTOCOL.wanted().options, T, houses, changed: () => { if (story.bench) show(story); }});
  configs = createConfigs({box: $('configs'), picture: () => story.configs && stage, list: frameworks, start: CONFIGS.fromName(PROTOCOL.wanted().config || '', frameworks), T, calm: still, changed: () => PROTOCOL.address('config-' + configs.name)});
  for (const s of STORIES) if (!s.flow) { const b = node('button', 'tab'); b.type = 'button'; b.addEventListener('click', () => show(s)); $('tabs').append(b); tabs.push(b); }
  I18N.on(() => { bench.relabel(); configs.relabel(); show(story); });
  show(PROTOCOL.wanted().story); addEventListener('hashchange', () => { const w = PROTOCOL.wanted(); const c = CONFIGS.fromName(w.config || '', frameworks); if (w.options) bench.set(w.options); if (c) configs.set(c); if (w.story !== story) show(w.story); });
  window.PAGE = {bench, configs, flat: true, stories: STORIES.filter(s => !s.flow).map(s => s.id), open: id => show(STORIES.find(s => s.id === id))};
}
