// First spell: seal (Ed25519 key), signed bus lines, budgeted agent loop, spend ledger.
// No page code here, so the same file runs in the browser and in tests.
(function (root) {
'use strict';
const enc = new TextEncoder();
const bytes = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};
const u32 = n => new Uint8Array([n >>> 24, n >>> 16, n >>> 8, n]);
const str = x => { const b = typeof x === 'string' ? enc.encode(x) : x; return bytes(u32(b.length), b); };
const b64 = b => btoa(String.fromCharCode(...b));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const sha = async (alg, data) => new Uint8Array(await crypto.subtle.digest(alg, typeof data === 'string' ? enc.encode(data) : data));
const hex = b => [...b].map(x => x.toString(16).padStart(2, '0')).join('');

// ---- seal: the format of `ssh-keygen -Y sign -n fu-bus`
const NAMESPACE = 'fu-bus';
const makeSeal = () => crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify']);
const rawPublic = async key => new Uint8Array(await crypto.subtle.exportKey('raw', key.publicKey));
const sshBlob = raw => bytes(str('ssh-ed25519'), str(raw));
const publicLine = async key => 'ssh-ed25519 ' + b64(sshBlob(await rawPublic(key)));
const fingerprint = async line => 'SHA256:' + b64(await sha('SHA-256', unb64(line.split(' ')[1]))).replace(/=+$/, '');
const signedData = async text =>
  bytes(enc.encode('SSHSIG'), str(NAMESPACE), str(''), str('sha512'), str(await sha('SHA-512', text)));

async function sign(key, text) {
  const sig = new Uint8Array(await crypto.subtle.sign('Ed25519', key.privateKey, await signedData(text)));
  const blob = bytes(enc.encode('SSHSIG'), u32(1), str(sshBlob(await rawPublic(key))), str(NAMESPACE), str(''),
    str('sha512'), str(bytes(str('ssh-ed25519'), str(sig))));
  return '-----BEGIN SSH SIGNATURE-----\n' + b64(blob).match(/.{1,70}/g).join('\n') + '\n-----END SSH SIGNATURE-----\n';
}
async function verify(publicKeyLine, text, armored) {
  try {
    const blob = unb64(armored.replace(/-----[A-Z ]+-----|\s/g, ''));
    const known = unb64(publicKeyLine.split(' ')[1]);
    const head = bytes(enc.encode('SSHSIG'), u32(1), str(known), str(NAMESPACE), str(''), str('sha512'));
    if (blob.length !== head.length + 4 + 83 || head.some((x, i) => blob[i] !== x)) return false;
    const pub = await crypto.subtle.importKey('raw', known.slice(-32), 'Ed25519', false, ['verify']);
    return await crypto.subtle.verify('Ed25519', pub, blob.slice(-64), await signedData(text));
  } catch (e) { return false; }
}

// ---- one line of the bus, as in docs/agent-messages.md of freeunit-harness
const KINDS = ['fact', 'request', 'ack', 'finding', 'claim'];
async function busLine(sender, kind, text, tail) {
  text = text.replace(/\s+/g, ' ').trim();
  if (!KINDS.includes(kind)) throw Error('kind');
  if (!/^[^\s@]+@[^\s@]+$/.test(sender)) throw Error('sender');
  if (!text || text.length > 500) throw Error('text');
  const ts = new Date().toISOString().replace(/\.\d+Z/, 'Z');
  const id = hex(await sha('SHA-256', `${ts} ${sender} ${text}${Math.random()}`)).slice(0, 6);
  return { id, line: `${ts} ${sender} ${kind} ${id} ${text}${tail ? ' ' + JSON.stringify(tail) : ''}` };
}

// ---- budget
// Upper estimate: real tokenizers give fewer tokens than one per two bytes on text and JSON.
const estimate = x => Math.ceil(enc.encode(typeof x === 'string' ? x : JSON.stringify(x)).length / 2) + 50;
const CLOSING = { message: { role: 'user', content: 'This is the last step. Write your conclusion in one sentence, and say so if the cause is not found yet.' } };
CLOSING.size = estimate(CLOSING.message);
const costOf = (price, tokensIn, tokensOut) => tokensIn * price.in + tokensOut * price.out;
// The most a spell can take: every step sends the whole memory and writes the whole answer.
function worstCase(limits, price) {
  const tokens = limits.steps * (limits.memory + limits.answer);
  const usd = limits.steps * costOf(price, limits.memory, limits.answer);
  return { tokens: Math.min(tokens, limits.tokens ?? Infinity), usd: Math.min(usd, limits.usd ?? Infinity) };
}
const FORGOTTEN = '[forgotten: it did not fit into the memory]';
function fitMemory(messages, tools, memory) {
  const out = messages.map(m => ({ ...m }));
  const size = () => estimate({ messages: out, tools });
  for (const m of out.slice(0, -1)) {
    if (size() <= memory) break;
    if (m.role === 'tool') m.content = FORGOTTEN;
  }
  return { messages: out, size: size() };
}

// limits: {steps, memory, answer, tokens|null, usd|null}; the first one to run out stops the spell.
// The spell always keeps enough for one closing step, so a limit ends it with a conclusion, not in the middle.
// why: 'done' = the model finished by itself; 'steps', 'tokens', 'usd' = this limit forced the closing step.
const GROWTH = 500, LEAST = 200;                  // room for the findings of one more step; the shortest answer worth asking for
async function cast({ call, model, effort, price, limits, tools, run, task, system, onEvent = () => {}, stopped = () => false }) {
  const messages = [{ role: 'system', content: system }, { role: 'user', content: task }];
  const spent = { steps: 0, tokensIn: 0, tokensOut: 0, tokens: 0, usd: 0 };
  let text = '';
  const end = why => ({ why, text, spent });
  while (true) {
    if (stopped()) return end('player');
    if (spent.steps >= limits.steps) return end('steps');
    const fit = fitMemory(messages, tools, limits.memory);
    if (fit.size > limits.memory) return end('memory');
    // The longest answer that the budget allows, after `sent` tokens go in and `keep` tokens and dollars stay untouched.
    const room = (sent, keepTokens, keepUsd) => {
      const t = limits.tokens == null ? Infinity : limits.tokens - spent.tokens - sent - keepTokens;
      const u = limits.usd == null || !(price.out > 0) ? Infinity : Math.floor((limits.usd - spent.usd - keepUsd - sent * price.in) / price.out);
      return { answer: Math.min(limits.answer, t, u), by: t < u ? 'tokens' : 'usd' };
    };
    const later = Math.min(limits.memory, fit.size + GROWTH), least = Math.min(LEAST, limits.answer);
    let step = room(fit.size, later + limits.answer, costOf(price, later, limits.answer)), forced = null;
    if (spent.steps === limits.steps - 1) forced = 'steps';
    else if (step.answer < least) forced = step.by;
    if (forced) {
      step = room(fit.size + CLOSING.size, 0, 0);
      if (step.answer < least) return end(step.by);
    }
    const last = !!forced, answer = step.answer;
    const body = { model, messages: fit.messages, tools, tool_choice: last ? 'none' : 'auto', max_tokens: answer };
    if (last) body.messages = [...fit.messages, CLOSING.message];
    if (effort) body.reasoning = { effort };
    onEvent({ type: 'step', n: spent.steps + 1, sent: fit.size, answer });
    let reply;
    try { reply = await call(body); }
    catch (e) { text ||= ''; onEvent({ type: 'error', text: e.message }); return end('error'); }
    const u = reply.usage || {};
    const tin = u.prompt_tokens ?? fit.size, tout = u.completion_tokens ?? answer;
    const usd = u.cost ?? costOf(price, tin, tout);
    spent.steps++; spent.tokensIn += tin; spent.tokensOut += tout; spent.tokens += tin + tout; spent.usd += usd;
    onEvent({ type: 'spent', step: { tokensIn: tin, tokensOut: tout, usd, id: reply.id }, spent: { ...spent } });
    const m = reply.choices?.[0]?.message;
    if (!m) return end('error');
    if (m.content) text = m.content;
    if (last || !m.tool_calls?.length) {
      if (reply.choices[0].finish_reason === 'length' && !m.content) return end(answer < limits.answer ? step.by : 'answer');
      return end(forced || 'done');
    }
    messages.push({ role: 'assistant', content: m.content || '', tool_calls: m.tool_calls,
      ...(m.reasoning_details ? { reasoning_details: m.reasoning_details } : {}) });
    for (const c of m.tool_calls) {
      let args = {}, result;
      try { args = JSON.parse(c.function.arguments || '{}'); result = run(c.function.name, args); }
      catch (e) { result = 'error: the action was not understood'; }
      onEvent({ type: 'action', name: c.function.name, args, result });
      messages.push({ role: 'tool', tool_call_id: c.id, content: String(result) });
    }
  }
}

// ---- spend ledger: one record per model call, kept in this browser only
function sumLedger(records, now = Date.now()) {
  const zero = () => ({ calls: 0, tokens: 0, usd: 0 });
  const add = (s, r) => { s.calls++; s.tokens += r.tokensIn + r.tokensOut; s.usd += r.usd; };
  const day = t => new Date(t).toDateString();
  const out = { all: zero(), today: zero(), models: {}, keys: {} };
  for (const r of records) {
    add(out.all, r);
    if (day(r.at) === day(now)) add(out.today, r);
    add(out.models[r.model] ||= zero(), r);
    add(out.keys[r.key] ||= zero(), r);
  }
  return out;
}

root.Spell = { makeSeal, publicLine, fingerprint, sign, verify, busLine, estimate, costOf, worstCase, fitMemory, cast, sumLedger, sha, hex, b64, FORGOTTEN };
})(typeof window === 'undefined' ? globalThis : window);
