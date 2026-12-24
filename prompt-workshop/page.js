'use strict';
/* The Prompt workshop: the player chooses a task and a model, sees the prompt and why it is written so, copies it or
   runs it. Without an own OpenRouter account the answer is written in advance and says so. */
(async () => {
  const $ = id => document.getElementById(id), W = Workshop, T = I18N.t;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const num = n => new Intl.NumberFormat(I18N.code, {maximumFractionDigits: 2}).format(n);
  const cents = usd => usd === 0 ? T('free') : usd < 0.0001 ? T('less than {n}', {n: num(0.01) + ' ¢'}) : num(Math.ceil(usd * 1e4) / 100) + ' ¢';
  /* Prices of 2026-12-24; the live list replaces them when OpenRouter answers. */
  let models = [
    {id: 'nvidia/nemotron-3.5-super-vl:free', in: 0, out: 0, efforts: null, most: 131072},
    {id: 'nvidia/nemotron-3-ultra-550b-a55b:free', in: 0, out: 0, efforts: ['high', 'medium', 'none'], most: 65536},
    {id: 'nvidia/nemotron-3.5-lightning:free', in: 0, out: 0, efforts: null, most: null},
    {id: 'z-ai/glm-5.3:free', in: 0, out: 0, efforts: ['high', 'low'], most: null},
    {id: 'anthropic/claude-haiku-5.5', in: 1e-7, out: 5e-7, efforts: ['high', 'medium', 'low'], most: null},
    {id: 'deepseek/deepseek-v4.1-flash', in: 1.3e-7, out: 5.9e-7, efforts: ['high', 'low'], most: null},
    {id: 'anthropic/claude-sonnet-5.6', in: 2e-6, out: 1e-5, efforts: ['high', 'medium', 'low'], most: 128000},
    {id: 'anthropic/claude-opus-5.6', in: 4e-6, out: 2e-5, efforts: ['high', 'medium', 'low'], most: 128000},
    {id: 'openai/gpt-6.3-astra', in: 8e-6, out: 4e-5, efforts: ['high', 'medium', 'low'], most: null},
  ];
  /* When a free model does not answer, the next one of these is asked, never a paid one. The first two answered on 2026-12-24. */
  const FREE = ['nvidia/nemotron-3.5-super-vl:free', 'nvidia/nemotron-3.5-lightning:free', 'z-ai/glm-5.3:free', 'nvidia/nemotron-3-ultra-550b-a55b:free'], ASKED = 3;
  const isFree = m => !(m.in + m.out > 0), firstFree = () => FREE.map(id => models.find(m => m.id === id)).find(m => m && isFree(m)) || models[0];
  const MONEY = [0.01, 0.05, 0.25, 1];
  const set = {task: 'find', model: models[0].id, tier: W.tierOf(models[0].id), sample: 'name', money: 0.05};
  let own = '', edited = null, running = false, hops = [], stopped = false, last = null, account = null, note = null;
  try { const s = JSON.parse(localStorage.getItem('fu-workshop')) || {}; if (W.TASKS[s.task]) set.task = s.task; if (typeof s.model === 'string') { set.model = s.model; set.tier = W.TIERS[s.tier] ? s.tier : W.tierOf(s.model); } if (MONEY.includes(s.money)) set.money = s.money; } catch (e) { /* the first visit */ }
  const keep = () => { try { localStorage.setItem('fu-workshop', JSON.stringify({task: set.task, model: set.model, tier: set.tier, money: set.money})); } catch (e) { /* no storage */ } };
  const model = () => models.find(m => m.id === set.model) || models[0];
  const samples = () => Object.keys(W.SAMPLES).filter(k => W.SAMPLES[k].tasks.includes(set.task));
  if (!samples().includes(set.sample)) set.sample = samples()[0];
  const prompt = () => edited ?? W.build({...set, own, lang: I18N.code});

  /* A row of buttons, one of them pressed. The focus stays on the button after a redraw. */
  function row(id, list, now, pick) {
    const box = $(id), had = box.contains(document.activeElement) && document.activeElement.value;
    box.replaceChildren(...list.map(([value, name, sub]) => {
      const b = el('button', 'pick', name); b.type = 'button'; b.value = value; b.disabled = running; b.setAttribute('aria-pressed', value === now);
      if (sub) b.append(el('small', '', sub));
      b.onclick = () => pick(value); return b;
    }));
    if (had) [...box.children].find(b => b.value === had)?.focus();
  }
  const change = part => { Object.assign(set, part); edited = null; last = null; if (!samples().includes(set.sample) && set.sample !== null) set.sample = samples()[0]; keep(); draw(); };

  function draw() {
    row('tasks', Object.entries(W.TASKS).map(([k, t]) => [k, T(t.name)]), set.task, task => change({task}));
    row('tiers', Object.entries(W.TIERS).map(([k, t]) => [k, T(t.name), T(t.short)]), set.tier, tier => change({tier}));
    row('samples', [...samples().map(k => [k, T(W.SAMPLES[k].name)]), ['own', T('My own text')]], set.sample ?? 'own', k => { change({sample: k === 'own' ? null : k}); if (k === 'own') $('own').focus(); });
    const list = $('model');
    list.replaceChildren(...models.map(m => { const o = el('option', '', m.id + (m.in + m.out > 0 || m.id.endsWith(':free') ? '' : ', ' + T('free'))); o.value = m.id; return o; }));
    list.value = model().id; list.disabled = running;
    const guess = W.tierOf(model().id);
    $('guess').textContent = set.tier === guess ? T('Judging by its name, this model is: {tier}. This is a guess: if you know better, choose another way of writing.', {tier: T(W.TIERS[guess].name)})
      : T('This way of writing is meant for another model. That is a good experiment: run both and compare.');
    $('ownbox').hidden = set.sample !== null; $('claimhint').hidden = set.task !== 'claim'; $('own').disabled = running;
    $('why').replaceChildren(...W.TIERS[set.tier].why.map(s => el('li', '', T(s))));
    if ($('paper') !== document.activeElement || edited === null) $('paper').value = prompt();
    $('paper').readOnly = running; $('again').hidden = edited === null;
    fit(); price(); answer(); journal();
  }
  function fit() { const p = $('paper'); p.style.height = 'auto'; p.style.height = p.scrollHeight + 4 + 'px'; }

  function price() {
    const m = model(), free = !(m.in + m.out > 0), p = W.plan(m, prompt(), set.money), empty = set.sample === null && !own.trim() && edited === null, real = Router.on;
    $('moneybox').hidden = free;
    row('money', MONEY.map(x => [String(x), cents(x)]), String(set.money), x => { set.money = +x; keep(); price(); });
    $('most').textContent = empty ? T('Put in your text first.') : !p.ok ? T('Too little for this model: even a short answer needs {n}.', {n: cents(p.need)})
      : free ? T('This model is free. Its owner may keep what you send and train on it.') : T('At most {n}: that is your whole text and the longest answer, {k} tokens with the thinking.', {n: cents(p.usd), k: num(p.answer)});
    $('run').disabled = running || empty || real && !p.ok; $('stop').hidden = !running;
    $('run').textContent = real ? free ? T('Run, free') : T('Run, at most {n}', {n: cents(p.usd)}) : T('Try without a model');
    $('mode').textContent = real ? T('A real model will answer: {model}. Your prompt goes to OpenRouter and to the owner of the model.', {model: m.id}) + (free ? ' ' + T('If it does not answer, the page asks another free model and tells you so.') : '')
      : T('Now no model is called and nothing is sent: you get an answer written in advance, to see how it works.');
    $('connect').textContent = T(real ? 'Sign in again' : 'Connect your OpenRouter'); $('connect').disabled = running;
    $('account').textContent = note ? T(NOTES[note]) : account ? T('Left on this key: {n}. It lives until {when}.', {n: cents(account.left), when: new Date(account.until).toLocaleString(I18N.code, {dateStyle: 'medium', timeStyle: 'short'})}) + (account.free === null ? '' : ' ' + T('Free requests left today: {n}.', {n: num(account.free)})) : '';
  }
  const NOTES = {
    framed: 'Signing in to OpenRouter does not work in this preview. It works when the town stands on its own site.',
    signin: 'Signing in failed, try again.', offline: 'OpenRouter does not answer now.',
    open: 'This key has no limit or no end date, so the page does not take it. Delete it in the settings of OpenRouter and sign in again, keeping the limit and the date.',
  };
  const FAULTS = {
    stopped: 'Stopped by you. OpenRouter may still count what the model has already written, but never more than the price above.',
    offline: 'OpenRouter does not answer now.', busy: 'The model is busy or the free requests have run out. Try later or take another model.',
    limit: 'The limit of the key has run out, or the key may not use this model.', key: 'The key is no longer valid. Sign in again.',
    nobody: 'Nobody offers this model at the price shown now. Take another one.', fault: 'The call failed. Nothing was repeated by itself.',
  };
  const VERDICT = {right: 'The answer is right.', wrong: 'The answer is wrong.', none: 'The last line “ANSWER: …” is missing, so the page cannot check the answer.'};

  function answer() {
    $('result').hidden = !last && !running; $('answer').hidden = !last?.text;
    const other = hops.map(([a, b]) => T('{a} did not answer, so the page asks another free model: {b}.', {a, b}) + ' ').join('');
    if (running) { $('said').textContent = other + T('The model is writing. This can take some minutes.'); $('verdict').textContent = $('reason').textContent = $('cost').textContent = ''; return; }
    if (!last) return;
    const s = last.sample && W.SAMPLES[last.sample], verdict = last.fault || last.cut || !last.text ? null : W.check(last.task, last.sample, last.text);
    $('said').textContent = last.practice ? T('This answer was written in advance, no model was called.') : other + (last.none ? T('None of the free models answered. Try later or take another model.') : last.fault ? T(FAULTS[last.fault]) : T('{model} has answered.', {model: last.model}));
    $('answer').textContent = last.practice ? practice(last) : last.text || '';
    $('verdict').textContent = last.cut ? T('The answer was cut off: thinking and text took all of its length. Give it more money or take another model.') : verdict ? T(VERDICT[verdict]) : last.fault || last.practice ? '' : last.text ? T('There is no ready answer to compare with. Read the answer with doubt and check it yourself.') : T('The model sent an empty answer.');
    $('verdict').className = verdict || '';
    $('reason').textContent = verdict ? T(s.why[last.task]) : '';
    $('cost').textContent = last.cost ? T('Tokens in: {a}, out: {b}. Price: {n}.', {a: num(last.cost.in), b: num(last.cost.out), n: cents(last.cost.usd)}) : '';
  }
  const practice = l => { const key = l.sample && W.SAMPLES[l.sample].answer[l.task]; return key ? T(W.SAMPLES[l.sample].why[l.task]) + '\n\nANSWER: ' + key : T('Here you would read the answer of the model. Copy the prompt into any chat, or connect your OpenRouter and run it here.'); };

  /* What real models have answered to the samples: the way of writing, right or wrong, the price. No texts. */
  async function journal() {
    const mine = (await Store.all()).filter(r => r.by === 'prompt-workshop' && r.type === 'prompt'), sums = new Map();
    for (const {data: d} of mine) { const k = d.model + ' ' + d.tier, s = sums.get(k) || {...d, runs: 0, good: 0, usd: 0}; s.runs++; s.good += d.verdict === 'right'; s.usd += d.usd; sums.set(k, s); }
    $('empty').hidden = sums.size > 0; $('table').hidden = !sums.size;
    $('rows').replaceChildren(...[...sums.values()].map(s => { const tr = el('tr'); tr.append(el('td', '', s.model), el('td', '', T(W.TIERS[s.tier]?.name || s.tier)), el('td', '', T('{a} of {b}', {a: s.good, b: s.runs})), el('td', '', cents(s.usd))); return tr; }));
  }

  $('run').onclick = async () => {
    if (running) return;
    const text = prompt(); let m = model(), p = W.plan(m, text, set.money); if (Router.on && !p.ok) return;
    const job = {task: set.task, sample: set.sample, tier: set.tier, model: m.id};
    hops = [];
    if (!Router.on) last = {...job, practice: true, text: ''};
    if (last && !Router.on) { last.text = practice(last); draw(); $('result').scrollIntoView({block: 'nearest'}); return; }
    running = true; stopped = false; last = null; draw();
    try {
      let j;
      for (const asked = [m.id]; !j;) try { j = await Router.chat(W.body(m, text, p.answer)); } catch (e) {
        const n = e.next && isFree(m) && asked.length < ASKED && FREE.map(id => models.find(x => x.id === id)).find(x => x && isFree(x) && !asked.includes(x.id));
        if (!n) { job.none = !!e.next && hops.length > 0; throw e; }
        console.warn(m.id, e.status, 'did not answer, asking', n.id);
        hops.push([m.id, n.id]); asked.push(n.id); m = n; p = W.plan(m, text, set.money); job.model = m.id; answer();
      }
      if (hops.length) set.model = m.id;                    /* the next run starts with the one that answers; the way of writing stays */
      const c = j.choices?.[0] || {}, u = j.usage || {};
      const cost = {in: u.prompt_tokens ?? p.sent, out: u.completion_tokens ?? p.answer}; cost.usd = u.cost ?? cost.in * m.in + cost.out * m.out;
      last = {...job, text: c.message?.content || '', cut: c.finish_reason === 'length', cost};
      await Router.spend(m.id, cost.in, cost.out, cost.usd, j.id);
      const verdict = !last.cut && last.text && edited === null ? W.check(job.task, job.sample, last.text) : null;    /* a prompt changed by hand is not counted */
      if (verdict) await Store.add('prompt', 'prompt-workshop', {model: m.id, tier: job.tier, task: job.task, sample: job.sample, verdict, usd: cost.usd}).catch(e => console.warn(e));
    } catch (e) { last = {...job, fault: FAULTS[e.name] ? e.name : 'fault'}; if (!FAULTS[e.name]) console.warn(e); }
    running = false; draw(); $('result').scrollIntoView({block: 'nearest'});
    try { if (Router.on) { account = await Router.look(); note = null; } } catch (e) { account = null; if (NOTES[e.name]) note = e.name; }
    price();
  };
  $('stop').onclick = () => Router.stop();
  $('model').onchange = () => change({model: $('model').value, tier: W.tierOf($('model').value)});
  $('own').oninput = () => { own = $('own').value; edited = null; last = null; draw(); };
  $('paper').oninput = () => { edited = $('paper').value; last = null; $('again').hidden = false; fit(); price(); answer(); };
  $('again').onclick = () => { edited = null; draw(); $('paper').focus(); };
  $('copy').onclick = async () => {
    try { await navigator.clipboard.writeText(prompt()); $('copied').textContent = T('Copied. Paste it into any chat with a model.'); }
    catch (e) { $('paper').focus(); $('paper').select(); $('copied').textContent = T('The browser did not allow it. The text is selected, copy it yourself.'); }
    setTimeout(() => { $('copied').textContent = ''; }, 6000);
  };
  $('connect').onclick = async () => { if (Router.framed) { note = 'framed'; price(); return; } try { await Router.signIn(); } catch (e) { note = 'signin'; price(); } };
  addEventListener('resize', fit);

  await I18N.start();
  I18N.on(draw); draw();
  try { const a = await Router.comeBack(); if (a) { account = a; $('step4').scrollIntoView(); } } catch (e) { note = NOTES[e.name] ? e.name : 'signin'; }
  price();
  /* only after the sign-in: before it nobody else's server is asked */
  if (Router.on) try { const live = W.models(await Router.list()); if (live.length && !running) { models = live; if (!models.some(m => m.id === set.model)) { set.model = firstFree().id; set.tier = W.tierOf(set.model); edited = null; } draw(); } } catch (e) { /* the list above stays */ }
})();
