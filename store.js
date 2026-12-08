/* Stepwise storage: IndexedDB with an in-memory copy, falling back to localStorage.
   init() loads everything once at start. After that, get() is instant and set() writes in the background.
   Also keeps snapshots: a copy of all data from each of the last 14 days, plus copies taken before a restore, a reset or an app update. */
'use strict';
(function () {
  const DB_NAME = 'stepwise', DB_VER = 1;
  // Keys used before the move to IndexedDB. Fallback mode keeps using them.
  const LS_KEYS = { state: 'stepwise:v2', journal: 'stepwise:journal' };
  const KEEP = { daily: 14, other: 5, update: 3 };
  const mem = {};
  let db = null, mode = 'none', last = Promise.resolve();
  let onError = () => {}, onChange = () => {};
  const chan = 'BroadcastChannel' in window ? new BroadcastChannel('stepwise-store') : null;

  const done = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const lsKey = k => LS_KEYS[k] || `stepwise:${k}`;
  const lsGet = k => { try { const raw = localStorage.getItem(lsKey(k)); return raw ? JSON.parse(raw) : null; } catch (e) { return null; } };

  function open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open(DB_NAME, DB_VER);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
        if (!d.objectStoreNames.contains('snaps')) d.createObjectStore('snaps', { keyPath: 'id' });
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
      r.onblocked = () => rej(new Error('IndexedDB is blocked by another tab'));
      setTimeout(() => rej(new Error('IndexedDB took too long to open')), 5000);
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

  async function init(keys) {
    try {
      if (!('indexedDB' in window) || !indexedDB) throw new Error('No IndexedDB');
      db = await open();
      db.onversionchange = () => db.close();
      mode = 'idb';
      const t = db.transaction('kv', 'readonly').objectStore('kv');
      const vals = await Promise.all(keys.map(k => done(t.get(k))));
      keys.forEach((k, i) => { mem[k] = vals[i] === undefined ? null : vals[i]; });
    } catch (e) {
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
    if (mode === 'idb') return write('kv', t => t.objectStore('kv').put(v, k)).then(told(k));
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

  async function estimate() {
    try { return navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null; } catch (e) { return null; }
  }

  window.StepwiseDB = {
    init, get, set, del, snap, snapGet, snapClear, estimate,
    snaps: () => snapIndex().slice(),
    has: k => mem[k] != null,
    mode: () => mode,
    flush: () => last,
    onError(f) { onError = f; },
    onChange(f) { onChange = f; },
    lsGet
  };
})();
