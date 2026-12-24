'use strict';
/* The player's own OpenRouter account. The key lives in one variable of this script and nowhere else: not in the
   storage of the browser, not in an address, not in the journal. Without a key nothing is sent.
   sign-in: OAuth with PKCE, https://openrouter.ai/docs/guides/overview/auth/oauth
   The book of expenses is the one of the School of spells (first-spell/page.js): the same database and the same record. */
const Router = (() => {
  const API = 'https://openrouter.ai/api/v1/', KEEP = 'fu-pkce-workshop';
  const framed = window.top !== window || !/^https?:$/.test(location.protocol);
  let key = null, label = null, abort = null;
  const url64 = b => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const random = n => url64(crypto.getRandomValues(new Uint8Array(n)));
  const sha = async s => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  const fault = (name, status, next = false) => Object.assign(new Error(name), {name, status, next});      /* next: another model may answer */

  async function ask(path, body) {
    abort = new AbortController();
    let r;
    try { r = await fetch(API + path, {method: body ? 'POST' : 'GET', signal: abort.signal, headers: {Authorization: 'Bearer ' + key, 'Content-Type': 'application/json'}, body: body && JSON.stringify(body)}); }
    catch (e) { throw fault(abort.signal.aborted ? 'stopped' : 'offline'); }
    const j = await r.json().catch(() => { throw fault(abort.signal.aborted ? 'stopped' : 'offline'); });
    const bad = r.ok ? j.error && (+j.error.code || 500) : r.status;
    /* The limits of the player's account for free models hold for all of them, so another one would not help. */
    const own = /free-models-per|free_tier/.test(JSON.stringify(j.error ?? ''));
    if (bad) throw fault(bad === 429 ? 'busy' : bad === 402 || bad === 403 ? 'limit' : bad === 401 ? 'key' : bad === 404 ? 'nobody' : 'fault', bad, !own && (bad === 404 || bad === 408 || bad === 429 || bad >= 500));
    return j;
  }
  /* A key without a limit or without an end is not taken: the limit is the last fence around the player's money. */
  async function look() {
    const d = (await ask('key')).data;
    if (d.limit == null || !d.expires_at) { key = null; throw fault('open'); }
    label = 'key-' + [...await sha(key)].map(x => x.toString(16).padStart(2, '0')).join('').slice(0, 8);
    return {left: d.limit_remaining, until: d.expires_at, free: d.free_model_daily_requests?.remaining ?? null};
  }
  async function signIn() {
    const verifier = random(32), state = random(12);
    sessionStorage.setItem(KEEP, JSON.stringify({verifier, state}));
    location.href = 'https://openrouter.ai/auth?' + new URLSearchParams({callback_url: location.origin + location.pathname, code_challenge: url64(await sha(verifier)), code_challenge_method: 'S256', key_label: 'FreeUnit prompt workshop', limit: '1', expiration: '1-day', state});
  }
  /* After the way back from OpenRouter. null: nobody came back, otherwise what look() says. */
  async function comeBack() {
    const q = new URLSearchParams(location.search), code = q.get('code'); if (!code) return null;
    history.replaceState(null, '', location.pathname);
    let kept = {}; try { kept = JSON.parse(sessionStorage.getItem(KEEP)) || {}; sessionStorage.removeItem(KEEP); } catch (e) { /* refused below */ }
    if (!kept.verifier || kept.state !== q.get('state')) throw fault('signin');
    try {
      const r = await fetch(API + 'auth/keys', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({code, code_verifier: kept.verifier, code_challenge_method: 'S256'})});
      key = (await r.json()).key || null;
    } catch (e) { key = null; }
    if (!key) throw fault('signin');
    try { return await look(); } catch (e) { key = null; throw e; }
  }

  const wait = q => new Promise((ok, no) => { q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
  let book = null;
  async function spend(model, tokensIn, tokensOut, usd, call) {
    try {
      if (!book) {
        const q = indexedDB.open('fu-first-spell', 1);
        q.onupgradeneeded = () => {
          q.result.createObjectStore('kv');
          q.result.createObjectStore('bus', {keyPath: 'n', autoIncrement: true});
          q.result.createObjectStore('spend', {keyPath: 'n', autoIncrement: true});
        };
        book = await wait(q); book.onversionchange = () => { book.close(); book = null; };
      }
      await wait(book.transaction('spend', 'readwrite').objectStore('spend').add({at: Date.now(), model, key: label, tokensIn, tokensOut, usd, call: call ?? null}));
    } catch (e) { console.warn(e); }
  }
  return {
    framed, look, signIn, comeBack, spend,
    get on() { return !!key; },
    stop: () => abort?.abort(),
    chat: body => ask('chat/completions', body),
    list: async () => (await (await fetch(API + 'models')).json()).data,          /* public, needs no key */
  };
})();
