'use strict';
/* The game's store in the browser, format "fu-store/1". Copy this file into the page folder.
   One IndexedDB database "fu-store" with one list "records". Every artifact on claude.ai has its own address, so its own
   store: a file made by "Save to a file" carries records from page to page. On one site all pages share one store.

   A record: {id, type, by, at, data}
     id    unique and never changed: the same record from two files is stored once
     type  what it is, for example "check"
     by    who wrote it: the resident or the page, for example "cellar-guard"
     at    time, ISO 8601, UTC
     data  a flat object of short strings, numbers and booleans
   A file or a later cloud copy: {format: "fu-store/1", saved, records: [...]}.
   Never put into a record: keys, tokens, private seals, texts of the player. clean() refuses names that look like secrets. */
const Store = (() => {
  const FORMAT = 'fu-store/1', KEEP = 1000, MAX_FILE = 5e6;
  const NAME = /^[a-z][a-z0-9-]{0,39}$/, ID = /^[\w:.+-]{1,120}$/, SECRET = /key|token|secret|seal|password|private/i;
  let db = null, opened = null;
  const memory = new Map();
  const wait = q => new Promise((ok, no) => { q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
  const done = t => new Promise((ok, no) => { t.oncomplete = () => ok(); t.onerror = t.onabort = () => no(t.error || new Error('the store refused')); });
  const open = () => opened ||= (async () => {
    try {
      const q = indexedDB.open('fu-store', 1);
      q.onupgradeneeded = () => q.result.createObjectStore('records', {keyPath: 'id'});
      db = await wait(q);
      db.onversionchange = () => { db.close(); db = null; };
    } catch (e) { db = null; }          /* the page still works, the records live until it is closed */
  })();

  /* A record as it may be stored, or null. Nothing unknown gets in. */
  function clean(r) {
    if (!r || typeof r !== 'object' || !ID.test(r.id) || !NAME.test(r.type) || !NAME.test(r.by) || typeof r.at !== 'string') return null;
    const t = Date.parse(r.at), data = {};
    if (Number.isNaN(t) || !r.data || typeof r.data !== 'object' || Array.isArray(r.data)) return null;
    const all = Object.entries(r.data);
    if (all.length > 30) return null;
    for (const [k, v] of all) {
      if (!/^[a-z]\w{0,39}$/i.test(k) || SECRET.test(k)) return null;
      if (!(typeof v === 'boolean' || typeof v === 'number' && Number.isFinite(v) || typeof v === 'string' && v.length <= 300)) return null;
      data[k] = v;
    }
    return {id: r.id, type: r.type, by: r.by, at: new Date(t).toISOString(), data};
  }
  async function all() {
    await open();
    const list = db ? await wait(db.transaction('records').objectStore('records').getAll()) : [...memory.values()];
    return list.sort((a, b) => a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? 1 : -1);   /* newest first */
  }
  /* Adds records that are not there yet, then drops the oldest over KEEP of each writer,
     so that a page that writes often does not push out the others. Returns how many are new. */
  async function put(list) {
    const have = new Map((await all()).map(r => [r.id, r])), fresh = list.filter(r => !have.has(r.id) && have.set(r.id, r));
    const count = {}, old = [];
    for (const r of [...have.values()].sort((a, b) => a.at < b.at ? 1 : -1)) if ((count[r.by] = (count[r.by] || 0) + 1) > KEEP) old.push(r.id);
    if (db) {
      const t = db.transaction('records', 'readwrite'), s = t.objectStore('records');
      for (const r of fresh) s.put(r);
      for (const id of old) s.delete(id);
      await done(t);
    } else { for (const r of fresh) memory.set(r.id, r); for (const id of old) memory.delete(id); }
    return fresh.length;
  }
  async function add(type, by, data) {
    const at = new Date().toISOString();
    const r = clean({id: by + ':' + at + ':' + Math.random().toString(36).slice(2, 8), type, by, at, data});
    if (!r) throw new Error('this record does not fit the store');
    await put([r]);
    return r;
  }
  async function clear(by) {
    const gone = (await all()).filter(r => r.by === by);
    if (db) { const t = db.transaction('records', 'readwrite'), s = t.objectStore('records'); for (const r of gone) s.delete(r.id); await done(t); }
    else for (const r of gone) memory.delete(r.id);
  }
  const save = async () => JSON.stringify({format: FORMAT, saved: new Date().toISOString(), records: await all()}, null, 1);
  /* Reads such a file. Throws when it is not one; bad records are counted, not stored. */
  async function load(text) {
    let f = null;
    try { f = text.length <= MAX_FILE ? JSON.parse(text) : null; } catch (e) { /* below */ }
    if (!f || f.format !== FORMAT || !Array.isArray(f.records)) throw new Error('not a ' + FORMAT + ' file');
    const good = f.records.map(clean).filter(Boolean);
    return {fresh: await put(good), bad: f.records.length - good.length};
  }

  /* The panel "Journal of checks" of one resident. T translates, describe(record) gives one line, lang() the language code. */
  function panel(box, {by, T, describe, lang}) {
    const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
    const d = el('details', 'journal'), head = el('summary'), body = el('div'), list = el('ol'), empty = el('p'), where = el('p'), said = el('p');
    const out = el('button', 'btn'), into = el('button', 'btn'), wipe = el('button', 'btn'), file = el('input'), copy = el('textarea');
    for (const b of [out, into, wipe]) b.type = 'button';
    file.type = 'file'; file.accept = '.json,application/json'; file.hidden = true; copy.hidden = true; copy.readOnly = true; said.setAttribute('role', 'status');
    body.append(empty, list, where, out, into, wipe, file, said, copy); d.append(head, body); box.append(d);
    let word = null, sure = false;
    const tell = f => { word = f; said.textContent = f ? f() : ''; };
    async function render() {
      const mine = (await all()).filter(r => r.by === by && r.type === 'check');
      head.textContent = T('Journal of checks: {n}', {n: mine.length});
      empty.textContent = T('No checks yet.'); empty.hidden = mine.length > 0;
      list.textContent = '';
      for (const r of mine.slice(0, 20)) {
        const li = el('li'), t = el('time', '', new Date(r.at).toLocaleString(lang(), {dateStyle: 'medium', timeStyle: 'short'}));
        t.dateTime = r.at; li.append(t, el('span', '', describe(r))); if (r.data.number) li.append(el('code', '', r.data.number)); list.append(li);
      }
      where.textContent = (mine.length > 20 ? T('The last 20 are shown, the file has all of them.') + ' ' : '') +
        T(db ? 'The journal is kept only in this browser, without your texts. The browser can delete it, so save a file from time to time.' : 'This browser does not let the page keep data: the journal is gone when you close the page.');
      out.textContent = T('Save to a file'); into.textContent = T('Load from a file');
      wipe.textContent = T(sure ? 'Press again to delete the journal' : 'Delete the journal'); wipe.hidden = !mine.length; out.disabled = !mine.length;
      copy.setAttribute('aria-label', T('The journal as text')); said.textContent = word ? word() : '';
    }
    out.addEventListener('click', async () => {
      const text = await save(), name = 'fu-store-' + new Date().toISOString().slice(0, 10) + '.json';
      copy.hidden = true;
      try {
        if (window.claude && window.claude.use) {
          const downloads = await Promise.race([window.claude.use('downloads'), new Promise(ok => setTimeout(ok, 4000, null))]);
          if (!downloads) throw new Error('no downloads here');
          await downloads.save({filename: name, data: text});
        } else {
          const a = el('a'); a.href = URL.createObjectURL(new Blob([text], {type: 'application/json'})); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        }
        tell(() => T('The file is ready: {name}', {name}));
      } catch (e) { copy.value = text; copy.hidden = false; copy.select(); tell(() => T('The file was not saved. Copy the text below.')); }
    });
    into.addEventListener('click', () => file.click());
    file.addEventListener('change', async () => {
      const f = file.files[0]; file.value = ''; if (!f) return;
      try {
        if (f.size > MAX_FILE) throw new Error('too large');
        const {fresh, bad} = await load(await f.text());
        tell(() => T('New records: {n}. Refused: {m}.', {n: fresh, m: bad}));
      } catch (e) { console.warn(e); tell(() => T('This is not a file of the journal. Nothing was changed.')); }
      render();
    });
    wipe.addEventListener('click', async () => {
      if (!sure) { sure = true; setTimeout(() => { if (sure) { sure = false; render(); } }, 5000); return render(); }
      sure = false; await clear(by); tell(() => T('The journal is deleted.')); render();
    });
    return {render, async add(data) { try { await add('check', by, data); } catch (e) { console.warn(e); } await render(); }};
  }
  return {FORMAT, KEEP, clean, all, put, add, clear, save, load, panel};
})();
if (typeof module !== 'undefined') module.exports = Store;
