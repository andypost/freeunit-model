'use strict';
/* The Ferryman answers a question about a lesson through our own server (backend/ferryman). Without that server, and in "Open my own",
   this part of the page stays hidden and nothing is sent. map.js tells what the player sees by the event "fu-map". */
{
const T = I18N.t, box = document.getElementById('ferryman'), DOOR = '../resident/ferryman';
let now = null, ready = false, adult = false, said = null, turn = 0;      /* said: {wait} | {text} | {reason} */
const REASON = r => r === 'player' ? T('You have asked a lot today. The Ferryman answers you again tomorrow, and the map works as before.')
  : ['hour', 'day', 'month'].includes(r) ? T('The Ferryman has no words left for now. Follow the steps on the map: the first rule that fits takes the request.')
  : T('The Ferryman is on the other bank and does not hear you. Follow the steps on the map: the first rule that fits takes the request.');
const QUESTIONS = () => [['why', T('Why did my request end there?')], ['hint', T('Give me a hint')], ['real', T('What matters on a real server?')]];
const el = (name, text, more = {}) => Object.assign(document.createElement(name), {textContent: text, ...more});

function config() { try { const c = JSON.parse(now.text); return c && typeof c === 'object' && !Array.isArray(c) ? c : null; } catch { return null; } }
function draw() {
  box.hidden = !ready || !now || now.lesson === 'own'; if (box.hidden) return;
  const focus = box.contains(document.activeElement) ? document.activeElement.dataset.q || document.activeElement.id : null;
  const tick = el('input', '', {type: 'checkbox', id: 'adult', checked: adult}), label = el('label', '', {className: 'row'}); label.append(tick, ' ' + T('I am 18 or older'));
  const row = el('p', '', {className: 'row'}), able = adult && !now.more && config() && !said?.wait;
  for (const [q, text] of QUESTIONS()) { const b = el('button', text, {type: 'button', disabled: !able}); b.dataset.q = q; row.append(b); }
  const out = el('div', '', {role: 'status'}); out.setAttribute('role', 'status');
  if (said?.wait) out.append(el('p', T('The Ferryman is thinking…')));
  else if (said?.text) out.append(el('p', said.text, {className: 'said'}), el('p', T('Written by an AI, it can be wrong. If it disagrees with the map, the map is right.'), {className: 'note'}));
  else if (said) out.append(el('p', REASON(said.reason), {className: 'said'}));
  box.replaceChildren(el('h2', T('Ask the Ferryman')),
    el('p', T('An AI answers here: Claude, made by Anthropic. The lesson with your changes and your test request are sent to Anthropic, so write nothing personal into them.')),
    label, row, ...(now.more ? [el('p', T('The Ferryman looks only at the method and the path. Clear host, headers and address to ask.'), {className: 'note'})] : []), out);
  if (focus) (box.querySelector(`[data-q="${focus}"]:enabled`) || (focus === 'adult' ? tick : null))?.focus({preventScroll: true});
}
async function ask(question) {
  const my = ++turn, {lesson, method, target, result} = now;
  said = {wait: true}; const body = JSON.stringify({lesson, config: config(), method, target, result, question, lang: I18N.code}); draw();
  let answer = {reason: 'error'};
  try {
    const r = await fetch(DOOR, {method: 'POST', headers: {'Content-Type': 'application/json'}, body, signal: AbortSignal.timeout(45000)}), d = await r.json();
    answer = d.answered && typeof d.text === 'string' ? {text: d.text} : {reason: String(d.reason)};
  } catch (e) { console.warn('Ferryman:', e.message); }
  if (my === turn) { said = answer; draw(); }
}
box.addEventListener('click', e => { const q = e.target.closest('button')?.dataset.q; if (q) ask(q); });
box.addEventListener('change', e => { if (e.target.id === 'adult') { adult = e.target.checked; draw(); } });
addEventListener('fu-map', e => {
  const same = now && ['lesson', 'text', 'method', 'target'].every(k => now[k] === e.detail[k]);
  now = e.detail; if (!same) { said = null; turn++; } draw();       /* an answer belongs to what was on the map */
});
fetch(DOOR).then(r => r.ok ? r.json() : null).then(d => { ready = d?.ready === true; draw(); }).catch(() => { /* no server behind this page */ });
}
