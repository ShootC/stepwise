/* Stepwise storage: IndexedDB with an in-memory copy, falling back to localStorage.
   init() loads everything once at start. After that, get() is instant and set() writes in the background.
   Also keeps snapshots: a copy of all data from each of the last 14 days, plus copies taken before a restore, a reset or an app update. */
'use strict';
(function () {
  const DB_NAME = 'stepwise', DB_VER = 1;
  // Keys used before the move to IndexedDB. Fallback mode keeps using them.
  const LS_KEYS = { state: 'stepwise:v2', journal: 'stepwise:journal' };
  const KEEP = { daily: 14, other: 5, update: 3 };
  // Set in localStorage once this phone's data is known to live in IndexedDB.
  const HERE = 'stepwise:idb';
  const mem = {};
  let db = null, mode = 'none', last = Promise.resolve();
  let onError = () => {}, onChange = () => {};
  const chan = 'BroadcastChannel' in window ? new BroadcastChannel('stepwise-store') : null;

  const done = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const lsKey = k => LS_KEYS[k] || `stepwise:${k}`;
  const lsGet = k => { try { const raw = localStorage.getItem(lsKey(k)); return raw ? JSON.parse(raw) : null; } catch (e) { return null; } };

  // True if this phone already has data in IndexedDB, so an empty start would be wrong.
  // Versions before 28 didn't leave HERE, but they did leave their own number, or the date of the move.
  // That number alone only makes it 'likely': v27 also left it in a browser with no IndexedDB, before any setup.
  function hasIdbData() {
    try {
      if (localStorage.getItem(HERE) || localStorage.getItem('stepwise:movedToIDB')) return 'sure';
      const ver = Number(localStorage.getItem('stepwise:version')) || 0;
      return ver > 0 && ver < 28 && !localStorage.getItem(LS_KEYS.state) ? 'likely' : '';
    } catch (e) { return ''; }
  }
  const markIdb = () => { try { localStorage.setItem(HERE, '1'); } catch (e) { /* ignore */ } };

  const soon = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('The database took too long to open')), ms))]);
  function open(asked) {
    return new Promise((res, rej) => {
      const r = indexedDB.open(DB_NAME, DB_VER);
      asked();
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
        if (!d.objectStoreNames.contains('snaps')) d.createObjectStore('snaps', { keyPath: 'id' });
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
      r.onblocked = () => rej(new Error('IndexedDB is blocked by another tab'));
    });
  }

  // Runs one read-write transaction. Resolves when it is committed to disk.
  function write(stores, fn) {
    if (mode !== 'idb') return Promise.resolve();
    const p = new Promise(res => {
      let t;
      try {
        t = db.transaction(stores, 'readwrite');
        fn(t);
      } catch (e) { onError(e); res(false); return; }
      t.oncomplete = () => res(true);
      t.onabort = () => { onError(t.error || new Error('Save failed')); res(false); };
    });
    last = p;
    return p;
  }

  // Rejects if this phone's data is in IndexedDB but can't be opened. Falling back to localStorage then would look
  // like all data was gone, and lose whatever was logged next. app.js shows "couldn't open your data" instead.
  async function init(keys) {
    const known = hasIdbData();
    let none = true; // this browser has no IndexedDB at all, or refuses it outright
    try {
      if (!('indexedDB' in window) || !indexedDB) throw new Error('No IndexedDB');
      const opening = open(() => { none = false; });
      const [d, vals] = await soon(opening.then(async o => {
        const t = o.transaction('kv', 'readonly').objectStore('kv');
        return [o, await Promise.all(keys.map(k => done(t.get(k))))];
      }), known ? 12000 : 5000);
      db = d;
      db.onversionchange = () => db.close();
      mode = 'idb';
      keys.forEach((k, i) => { mem[k] = vals[i] === undefined ? null : vals[i]; });
      if (mem.state) markIdb();
    } catch (e) {
      if (known === 'sure' || (known && !none)) throw e;
      console.warn('Stepwise: using localStorage because IndexedDB is unavailable.', e);
      db = null; mode = 'ls';
      keys.forEach(k => { mem[k] = lsGet(k); });
    }
    if (chan) chan.onmessage = async e => {
      const k = e.data && e.data.k;
      if (!k) return;
      if (mode === 'idb') { try { const v = await done(db.transaction('kv', 'readonly').objectStore('kv').get(k)); mem[k] = v === undefined ? null : v; } catch (err) { return; } }
      else mem[k] = lsGet(k);
      onChange(k);
    };
    return mode;
  }

  function get(k) { return mem[k] === undefined ? null : mem[k]; }

  // Tells other open tabs that a key changed, once the change is saved.
  const told = k => ok => { if (ok && chan) chan.postMessage({ k }); return ok; };

  // Resolves true once saved, false if saving failed (onError has been told).
  function set(k, v) {
    mem[k] = v;
    if (mode === 'idb') return write('kv', t => t.objectStore('kv').put(v, k)).then(ok => { if (ok && k === 'state') markIdb(); return told(k)(ok); });
    if (mode === 'ls') {
      try { localStorage.setItem(lsKey(k), JSON.stringify(v)); return Promise.resolve(told(k)(true)); } catch (e) { onError(e); }
    }
    return Promise.resolve(false);
  }

  function del(k) {
    mem[k] = null;
    if (mode === 'idb') return write('kv', t => t.objectStore('kv').delete(k)).then(told(k));
    if (mode === 'ls') { try { localStorage.removeItem(lsKey(k)); told(k)(true); } catch (e) { /* ignore */ } }
    return Promise.resolve(true);
  }

  /* ---------- snapshots ---------- */
  const snapIndex = () => (Array.isArray(mem.snapIndex) ? mem.snapIndex : []);

  // kind: 'daily' (one per day), 'restore' or 'reset' (taken just before those),
  // or 'update' (taken the first time a new version of the app opens, before it changes anything).
  function snap(kind, day, data, info) {
    if (mode !== 'idb') return Promise.resolve(false);
    const t = Date.now(), id = kind === 'daily' ? `daily:${day}` : `${kind}:${t}`;
    let idx = snapIndex().filter(s => s.id !== id);
    idx.unshift({ id, kind, day, t, info: info || {} });
    idx.sort((a, b) => b.t - a.t);
    const drop = [];
    // Each kind keeps its own newest few, so frequent updates never push out a copy from before a restore or reset.
    const daily = idx.filter(s => s.kind === 'daily'), upd = idx.filter(s => s.kind === 'update');
    const other = idx.filter(s => s.kind !== 'daily' && s.kind !== 'update');
    daily.slice(KEEP.daily).concat(upd.slice(KEEP.update), other.slice(KEEP.other)).forEach(s => drop.push(s.id));
    idx = idx.filter(s => !drop.includes(s.id));
    mem.snapIndex = idx;
    return write(['kv', 'snaps'], tr => {
      const ss = tr.objectStore('snaps');
      ss.put({ id, data });
      drop.forEach(d => ss.delete(d));
      tr.objectStore('kv').put(idx, 'snapIndex');
    }).then(told('snapIndex'));
  }

  function snapClear() {
    if (mode !== 'idb') return Promise.resolve(false);
    mem.snapIndex = [];
    return write(['kv', 'snaps'], tr => { tr.objectStore('snaps').clear(); tr.objectStore('kv').put([], 'snapIndex'); }).then(told('snapIndex'));
  }

  async function snapGet(id) {
    if (mode !== 'idb') return null;
    const r = await done(db.transaction('snaps', 'readonly').objectStore('snaps').get(id));
    return r ? r.data : null;
  }

  // Changes the data inside saved copies: fn gets one copy's data and resolves to the new data, or null to leave it.
  // Resolves true once every copy has been looked at and every change is saved.
  async function snapEdit(fn) {
    if (mode !== 'idb') return true;
    let ok = true;
    for (const { id } of snapIndex()) {
      const data = await fn(await snapGet(id));
      if (!data) continue;
      // Only if the copy is still there: it may have been dropped in the meantime.
      ok = await write('snaps', t => { const ss = t.objectStore('snaps'), r = ss.getKey(id); r.onsuccess = () => { if (r.result !== undefined) ss.put({ id, data }); }; }) && ok;
    }
    return ok;
  }

  async function estimate() {
    try { return navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null; } catch (e) { return null; }
  }

  window.StepwiseDB = {
    init, get, set, del, snap, snapGet, snapEdit, snapClear, estimate,
    snaps: () => snapIndex().slice(),
    has: k => mem[k] != null,
    mode: () => mode,
    flush: () => last,
    onError(f) { onError = f; },
    onChange(f) { onChange = f; },
    lsGet
  };
})();
