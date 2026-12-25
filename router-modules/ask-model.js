'use strict';
/*
 * "Ask a language model" on the tab Frameworks: the question of configs.js goes to a free model through the player's own OpenRouter (openrouter.js, the same
 * file as in prompt-workshop), or by hand into any chat. The answer is only text until CONFIGS.judge() has led all requests through it.
 * createAsk({T, now, take}): now() = the framework on the page, take(config) shows a configuration that has passed. .box is the element, .relabel() draws it.
 */
/* Back from the sign-in at OpenRouter: the page opens at the place that was left. */
try { const back = sessionStorage.getItem('fu-configs-back'); if (back && /[?&]code=/.test(location.search)) { sessionStorage.removeItem('fu-configs-back'); history.replaceState(null, '', location.pathname + location.search + back); } } catch (e) { /* no storage */ }

function createAsk({T, now, take}) {
  /* Free models only, so a question can never cost the player money. When one does not answer, the next is asked. The list is that of prompt-workshop/page.js. */
  const FREE = ['nvidia/nemotron-3.5-super-vl:free', 'nvidia/nemotron-3.5-lightning:free', 'z-ai/glm-5.3:free'];
  const FAULTS = {stopped: 'Stopped by you.', offline: 'OpenRouter does not answer now.', busy: 'The free models do not answer now. Try later or copy the question into any chat.', limit: 'The free requests of your account have run out.',
    key: 'The key is no longer valid. Sign in again.', framed: 'Signing in to OpenRouter does not work in this preview. It works when the town stands on its own site.', signin: 'Signing in failed, try again.', open: 'This key has no limit or no end date, so the page does not take it.'};
  const box = node('details'), text = node('textarea'), says = node('p', 'soft'); let running = false, verdict = null, note = null;
  box.id = 'ask'; text.rows = 6; text.spellcheck = false; text.maxLength = 60000; says.setAttribute('role', 'status');
  const button = (name, id, click) => { const b = node('button', 'btn', T(name)); b.type = 'button'; b.dataset.set = id; b.addEventListener('click', click); return b; };
  const say = (s, v) => { note = s ? {s, v} : null; says.textContent = s ? T(s, v) : ''; };
  const fail = e => { const id = FAULTS[e.name] ? e.name : ['nobody', 'fault'].includes(e.name) ? 'busy' : 'offline'; say(FAULTS[id]); if (!FAULTS[e.name]) console.warn(e); };
  function check() {
    verdict = CONFIGS.judge(now(), text.value);
    if (!verdict.config) return say(verdict.s, verdict.v);
    say(verdict.odd.length ? 'It holds: {n} addresses were tried. The page did not check these settings: {l}' : 'It holds: {n} addresses were tried, and none got worse.', {n: verdict.count, l: verdict.odd.join(', ')});
    take(verdict.config);
  }
  async function ask() {
    if (running) return Router.stop();
    const fw = now(); running = true; say('The model is thinking. This can take some minutes.'); draw();
    try {
      let answer, last;
      for (const model of FREE) {
        try {
          const j = await Router.chat({model, messages: [{role: 'user', content: CONFIGS.question(fw)}], max_tokens: 16000}), u = j.usage || {}; answer = j.choices?.[0]?.message?.content || '';
          await Router.spend(model, u.prompt_tokens ?? 0, u.completion_tokens ?? 0, u.cost ?? 0, j.id); if (answer) break;
        } catch (e) { last = e; if (!e.next) throw e; }
      }
      if (!answer) throw last || Object.assign(new Error('empty'), {name: 'busy'});
      if (fw === now()) { text.value = answer; check(); } else say(null);
    } catch (e) { fail(e); }
    running = false; draw();
  }
  async function connect() {
    if (Router.framed) return say(FAULTS.framed);
    try { sessionStorage.setItem('fu-configs-back', location.hash); await Router.signIn(); } catch (e) { say(FAULTS.signin); }
  }
  async function copy() { try { await navigator.clipboard.writeText(CONFIGS.question(now())); say('Copied. Paste it into any chat, then put the answer below.'); } catch (e) { text.value = CONFIGS.question(now()); text.select(); say('The browser did not allow it. The question stands below, copy it yourself.'); } }
  function draw() {
    const row = node('div', 'choices'), hand = button('Copy the question', 'copy', copy); hand.disabled = running;
    row.append(Router.on ? button(running ? 'Stop' : 'Ask a free model', 'ask', ask) : button('Connect your OpenRouter', 'connect', connect), hand);
    const test = button('Check the answer', 'check', check); test.disabled = running; text.setAttribute('aria-label', T('Answer of the model')); text.placeholder = T('Answer of the model');
    box.replaceChildren(node('summary', '', T('Ask a language model')), node('p', 'soft', T('The model only proposes. The page leads every request through its configuration and refuses it when an answer gets worse.')),
      row, node('p', 'soft', T('The question holds only this page of the documentation. Free models only, through your own account. The key stays in this tab.')), text, test, says);
    if (note) say(note.s, note.v);
  }
  draw();
  /* After the page has read its address: comeBack() takes the code out of it, and the place too. */
  setTimeout(async () => { const place = location.hash; try { const back = Router.comeBack(); if (!location.hash && place) history.replaceState(null, '', location.pathname + place); if (await back) { box.open = true; draw(); } } catch (e) { box.open = true; fail(e); } });
  return {box, relabel: draw, reset() { text.value = ''; verdict = null; if (!running) say(null); }};
}
