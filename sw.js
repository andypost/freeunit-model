'use strict';
/* Some networks freeze a connection to our server after about 16 KB. So large files also lie cut into
   small parts (parts/, made by parts/build.py), and every request of the town is watched: one that
   stops moving is dropped, which closes its connection, and asked again. A part that has arrived is
   kept, so a visitor never loses progress. Without parts/manifest.json this only retries. */
const CACHE = 'fu-parts-1', ROOT = new URL('./', location).href, LIST = ROOT + 'parts/manifest.json';
const WAIT = [2000, 2500, 4000, 5000, 8000, 12000, 20000, 30000];   /* ms without a byte, by attempt */

addEventListener('install', () => skipWaiting());
addEventListener('activate', e => e.waitUntil(clients.claim()));

/* at most six at once, as the browser has six connections: a queued request must not look frozen */
let free = 6; const queue = [];
const slot = () => free > 0 ? (free--, Promise.resolve()) : new Promise(r => queue.push(r));
const done = () => queue.length ? queue.shift()() : free++;

async function once(url, init, ms) {
  const stop = new AbortController(); let timer;
  const alive = () => { clearTimeout(timer); timer = setTimeout(() => stop.abort(), ms); };
  alive();
  try {
    const res = await fetch(url, {...init, signal: stop.signal}), chunks = [];
    if (res.body) for (const read = res.body.getReader(); ;) {
      alive();
      const {done: end, value} = await read.read();
      if (end) break;
      chunks.push(value);
    }
    return {res, body: await new Blob(chunks).arrayBuffer()};
  } finally { clearTimeout(timer); }
}

async function get(url, init = {}) {
  await slot();
  try {
    for (let i = 0; ; i++) {
      try { return await once(url, init, WAIT[i]); }
      catch (e) { if (i === WAIT.length - 1) throw e; }
    }
  } finally { done(); }
}

const answer = ({res, body}) => new Response([101, 204, 205, 304].includes(res.status) ? null : body, {status: res.status, statusText: res.statusText, headers: res.headers});

/* the list of the cut files: asked anew for every page, from the cache only when the network fails */
let list = null;
function manifest(fresh) {
  if (!fresh && list) return list;
  return list = (async () => {
    const cache = await caches.open(CACHE);
    try {
      const got = await get(LIST, {cache: 'no-store'});
      if (got.res.status === 404) { await caches.delete(CACHE); return {}; }
      if (!got.res.ok) throw new Error(got.res.status);
      const files = JSON.parse(new TextDecoder().decode(got.body)).files;
      await cache.put(LIST, answer(got));
      const keep = new Set(Object.values(files).map(f => f.h));
      for (const r of await cache.keys()) { const h = /\/parts\/([0-9a-f]+)/.exec(r.url); if (h && !keep.has(h[1])) await cache.delete(r); }
      return files;
    } catch (e) {
      const old = await cache.match(LIST);
      list = null;
      return old ? (await old.json()).files : {};
    }
  })();
}

async function part(cache, url) {
  const had = await cache.match(url);
  if (had) return had.arrayBuffer();
  const {res, body} = await get(url, {cache: 'no-store'});
  if (!res.ok) throw new Error(url + ' ' + res.status);
  await cache.put(url, new Response(body));
  return body;
}

const running = new Map();
function whole(f) {
  if (!running.has(f.h)) running.set(f.h, (async () => {
    const cache = await caches.open(CACHE);
    const all = await Promise.allSettled(Array.from({length: f.n}, (_, i) => part(cache, ROOT + 'parts/' + f.h + '.' + i + '.bin')));
    const bad = all.find(x => x.status === 'rejected');
    if (bad) throw bad.reason;
    const blob = new Blob(all.map(x => x.value));
    return f.gz ? new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).blob() : blob;
  })().finally(() => running.delete(f.h)));
  return running.get(f.h);
}

async function reply(request) {
  const url = new URL(request.url), page = request.mode === 'navigate';
  let name = decodeURIComponent(url.href.slice(ROOT.length).split(/[?#]/)[0]);
  if (name === '' || name.endsWith('/')) name += 'index.html';
  const files = await manifest(page), f = Object.hasOwn(files, name) && files[name];
  if (f && (!f.gz || self.DecompressionStream) && !request.headers.has('range')) {
    try { return new Response(await whole(f), {headers: {'Content-Type': f.type}}); }
    catch (e) { console.warn(e); }
  }
  const headers = {};
  for (const h of ['accept', 'range']) if (request.headers.has(h)) headers[h] = request.headers.get(h);
  const got = await get(request.url, {headers, cache: page ? 'no-cache' : request.cache === 'only-if-cached' ? 'default' : request.cache});
  return got.res.redirected && page ? Response.redirect(got.res.url) : answer(got);
}

addEventListener('fetch', e => {
  const r = e.request;
  if (r.method === 'GET' && r.url.startsWith(ROOT)) e.respondWith(reply(r));
});
