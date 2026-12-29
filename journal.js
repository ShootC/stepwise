/* Stepwise journal. Entries stay on this device, under their own key in the app's database (store.js).
   With a passcode they are encrypted with AES-GCM using a key derived from the passcode (PBKDF2, SHA-256).
   Also hosts the shared content loader used by Grow. */
'use strict';
(function () {
  const A = window.Stepwise;
  if (!A) return;
  const JKEY = 'stepwise:journal';
  const ITER = 310000;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const { esc, toast, modal, closeModal, confirmModal, today, dayKey, fmtDay, fmtTime, addDays, plural } = A;
  const MOODS = ['Calm', 'Grateful', 'Hopeful', 'Proud', 'Tired', 'Stressed', 'Anxious', 'Angry', 'Low'];
  const KIND = { free: 'Free write', prompt: 'Prompt', tool: 'Exercise', lesson: 'Lesson reflection' };

  /* ---------- content loader (shared with Grow) ---------- */
  const FILES = {};
  ['anger', 'journal', 'mind', 'eating', 'money', 'communication', 'assertive', 'philosophy', 'sleep', 'stress', 'focus', 'relationships', 'run'].forEach(id => { FILES[id] = `content/${id}.json`; });
  const cache = {}, pending = {}, failed = {};
  A.content = {
    files: FILES,
    get: id => cache[id] || null,
    failed: id => !!failed[id],
    load(id) {
      if (cache[id]) return Promise.resolve(cache[id]);
      if (!FILES[id]) return Promise.reject(new Error('unknown content ' + id));
      if (!pending[id]) {
        pending[id] = fetch(FILES[id]).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
          .then(d => { cache[id] = d; delete failed[id]; return d; })
          .catch(e => { delete pending[id]; failed[id] = true; throw e; });
      }
      return pending[id];
    },
    loadAll() { return Promise.all(Object.keys(FILES).map(id => A.content.load(id).catch(() => null))); },
    all: () => Object.values(cache)
  };

  /* ---------- storage + crypto ---------- */
  let store, entries, key = null, hiddenAt = 0, query = '', promptBump = 0, jdraft = null, waiting = [];
  let writing = null, held = null; // { opts, d }: the editor on screen, and one the auto-lock put away
  let copiesLocked = false;
  function readStore() {
    store = A.db ? A.db.get('journal') : null;
    if (!store || typeof store !== 'object') store = { v: 1, enc: false, entries: [] };
    entries = store.enc ? null : (Array.isArray(store.entries) ? store.entries : []);
    key = null;
  }
  readStore();
  A.onBoot(readStore); // the database has loaded by then
  A.onStore(k => { if (k === 'journal') { readStore(); saveKept(); addWaiting(); if (A.view === 'journal' && !A.modalOpen() && !A.isTyping()) A.render(); } });
  const forget = () => { A.db.del('journal'); try { localStorage.removeItem(JKEY); } catch (e) { /* ignore */ } readStore(); };
  const isLocked = () => !!store.enc && !entries;
  const hasPass = () => !!store.enc;
  const canCrypto = () => !!(window.crypto && crypto.subtle && window.isSecureContext !== false);
  function b64(bytes) { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); }
  function unb64(str) { const s = atob(str), out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out; }
  async function derive(pass, salt, iter) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter || ITER, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  // Saves run one at a time. What to save is fixed the moment persist() is called, so locking the journal right
  // after can't empty it. The lock itself (store and key) only changes together with the entries it belongs to:
  // as is { key, salt } for a new passcode, or { key: null } for none; without it the lock stays as it is.
  // Resolves true once saved. A locked journal has nothing to save, so nothing is written.
  let chain = Promise.resolve();
  function persist(as) {
    if (!entries) return Promise.resolve(false);
    const text = JSON.stringify(entries);
    const p = chain.then(async () => {
      const k = as ? as.key : store.enc ? key : null;
      if (k) {
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(text)));
        store = { v: 1, enc: true, it: as ? ITER : store.it || ITER, salt: as ? as.salt : store.salt, iv: b64(iv), data: b64(data) };
      } else if (as || !store.enc) store = { v: 1, enc: false, entries: JSON.parse(text) };
      else throw new Error('The journal has no key to save with');
      key = k;
      return A.db.set('journal', store);
    }).catch(e => { console.error(e); toast('Could not save the journal'); return false; });
    chain = p;
    return p;
  }
  // One at a time, and after any save still running, so it always reads the newest entries.
  let turn = Promise.resolve();
  const unlock = pass => (turn = turn.then(() => unlockNow(pass)));
  async function unlockNow(pass) {
    await chain;
    if (!isLocked()) return true;
    try {
      const k = await derive(pass, unb64(store.salt), store.it);
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(store.iv) }, k, unb64(store.data));
      entries = JSON.parse(new TextDecoder().decode(pt));
      if (!Array.isArray(entries)) entries = [];
      key = k;
    } catch (e) { return false; }
    addWaiting();
    lockCopies();
    return true;
  }
  // The key goes once any save still running is done with it.
  function lock() { if (!store.enc) return; if (jdraft && jdraft.text.trim()) jdraft.sealed = true; entries = null; chain = chain.then(() => { if (!entries) key = null; }); }
  // Both resolve false, with nothing changed, if the journal was locked in the meantime.
  async function setPass(pass) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const ok = await persist({ key: await derive(pass, salt, ITER), salt: b64(salt) });
    if (ok) { copiesLocked = false; saveKept(); lockCopies(); }
    return ok;
  }
  const removePass = () => persist({ key: null });

  // Copies of the data from before the passcode was set (store.js) hold the journal as plain text. Locks the journal
  // in those too, with the same passcode, so they can still be restored. If the app closes halfway, the next unlock
  // goes on with it.
  async function lockCopies() {
    if (copiesLocked || !store.enc || !key || A.db.mode() !== 'idb') return;
    const k = key, { it, salt } = store;
    copiesLocked = true;
    try { localStorage.removeItem(JKEY); } catch (e) { /* ignore */ } // from before the move to IndexedDB
    const ok = await A.db.snapEdit(async data => {
      const j = data && data.extras && data.extras.journal;
      if (!j || j.enc || !Array.isArray(j.entries) || !j.entries.length) return null;
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(JSON.stringify(j.entries))));
      return Object.assign({}, data, { extras: Object.assign({}, data.extras, { journal: { v: 1, enc: true, it, salt, iv: b64(iv), data: b64(ct) } }) });
    }).catch(e => { console.error(e); return false; });
    if (!ok) copiesLocked = false;
  }

  /* ---------- unfinished reviews (life.js, reviews.js) ---------- */
  // Their answers end up in the journal, so with a passcode they are only kept in memory until then.
  let drafts = {};
  const readKept = () => { const d = A.db.get('drafts'); if (d && typeof d === 'object' && !hasPass()) drafts = d; saveKept(); };
  function saveKept() {
    if (!hasPass() && Object.keys(drafts).length) A.db.set('drafts', Object.assign({}, drafts));
    else if (A.db.get('drafts')) A.db.del('drafts');
  }
  function keep(name, d) {
    if (!d && !drafts[name]) return;
    if (d) drafts[name] = JSON.parse(JSON.stringify(d)); else delete drafts[name];
    saveKept();
  }
  A.onBoot(readKept);

  /* ---------- entries ---------- */
  const newId = () => 'j' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  function withUnlocked(fn) {
    if (!isLocked()) return fn();
    unlockModal(fn);
  }
  // An entry written while the journal is locked waits in memory (never on disk, where it would be readable)
  // until the journal is unlocked, so cancelling the unlock doesn't lose it.
  // run: the exercise or review it comes from. Saving that same one again while it waits replaces the earlier try.
  // Resolves once saved, which can be much later, so callers check that what they saved is still on screen.
  function addEntry(e, run) {
    return new Promise(resolve => {
      const as = JSON.stringify(e), same = waiting.find(w => (run ? w.run === run : w.as === as));
      if (same) { same.as = as; Object.assign(same.entry, e); same.tell.push(resolve); }
      else waiting.push({ as, run, entry: Object.assign({ id: newId(), t: Date.now(), kind: 'free', text: '' }, e), tell: [resolve] });
      if (isLocked()) unlockModal(); else addWaiting();
      if (isLocked() && A.view === 'journal') A.render();
    });
  }
  function addWaiting() {
    if (!waiting.length || isLocked()) return;
    const list = waiting; waiting = [];
    list.forEach(w => entries.push(w.entry));
    persist();
    const h = list.some(w => dayKey(w.entry.t) === today()) ? A.markDone('journal') : null;
    list.forEach(w => w.tell.forEach(f => f(w.entry)));
    if (A.view === 'journal' || A.view === 'today') A.render();
    toast(h ? 'Saved. Journal checked off for today ✓' : 'Saved to your journal');
  }
  function streak() {
    if (!entries || !entries.length) return 0;
    const days = new Set(entries.map(e => dayKey(e.t)));
    let k = today(), n = 0;
    if (!days.has(k)) k = addDays(k, -1);
    while (days.has(k)) { n++; k = addDays(k, -1); }
    return n;
  }

  /* ---------- prompts ---------- */
  function partOfDay() { const h = new Date().getHours(); return h < 12 ? 'morning' : h >= 17 ? 'evening' : 'any'; }
  function promptPool() {
    const all = [];
    A.content.all().forEach(c => (c.prompts || []).forEach(p => all.push(Object.assign({ area: c.title }, p))));
    const pod = partOfDay();
    const pool = all.filter(p => pod === 'any' ? p.when === 'any' : p.when === pod || p.when === 'any');
    return pool.length ? pool : all;
  }
  function todaysPrompt() {
    const pool = promptPool();
    if (!pool.length) return null;
    let h = 0; const s = today() + partOfDay();
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return pool[(h + promptBump) % pool.length];
  }

  /* ---------- modals ---------- */
  function unlockModal(then) {
    modal(`<h2>${A.glyph('🔒')} Unlock your journal</h2><p class="muted small">Enter your journal passcode.</p>
      <input id="jp-in" type="password" autocomplete="current-password" placeholder="Passcode">
      <div class="setup-nav"><button class="ghost" data-act="closeModal">Cancel</button><button class="primary" id="jp-ok">Unlock</button></div>`);
    const inp = $('#jp-in');
    setTimeout(() => inp && inp.focus(), 60);
    const go = async () => {
      if ($('#jp-ok').disabled) return; // Enter pressed twice
      $('#jp-ok').disabled = true;
      const ok = await unlock(inp.value);
      if (!ok) { $('#jp-ok').disabled = false; inp.value = ''; return toast('That passcode is not right'); }
      closeModal();
      if (then) then(); else A.render();
      if (!A.modalOpen()) backToWriting();
    };
    $('#jp-ok').onclick = go;
    inp.onkeydown = e => { if (e.key === 'Enter') go(); };
  }
  function editor(opts) {
    opts = opts || {};
    if (held && held.d.prompt === (opts.prompt || '') && held.d.ref === (opts.ref || '')) jdraft = held.d;
    const same = jdraft && jdraft.prompt === (opts.prompt || '') && jdraft.ref === (opts.ref || '');
    const d = same ? jdraft : { prompt: opts.prompt || '', ref: opts.ref || '', text: opts.text || '', mood: opts.mood || '', editId: opts.editId || '' };
    // Written before the journal locked: the passcode first.
    if (d.sealed && isLocked()) return unlockModal(() => editor(opts));
    if (held && held.d === d) held = null;
    jdraft = d; writing = { opts, d };
    modal(`<h2>${esc(opts.title || (d.prompt ? 'Write' : 'Free write'))}</h2>
      ${d.prompt ? `<p class="jprompt">${esc(d.prompt)}</p>` : '<p class="muted small">Anything on your mind. No rules, and no one else reads it.</p>'}
      <textarea id="j-text" rows="9" placeholder="Start writing…">${esc(d.text)}</textarea>
      <div class="lbl" style="margin-top:12px">How are you feeling? (optional)</div>
      <div class="chips" id="j-moods">${MOODS.map(m => `<button class="chip${d.mood === m ? ' on' : ''}" data-m="${m}">${m}</button>`).join('')}</div>
      <div class="setup-nav"><button class="ghost" data-act="closeModal">Close</button><button class="primary" id="j-ok">Save</button></div>`);
    const ta = $('#j-text');
    ta.oninput = () => { d.text = ta.value; };
    setTimeout(() => ta.focus(), 80);
    $('#j-moods').onclick = e => { const b = e.target.closest('[data-m]'); if (!b) return; d.mood = d.mood === b.dataset.m ? '' : b.dataset.m; $$('#j-moods .chip').forEach(x => x.classList.toggle('on', x.dataset.m === d.mood)); };
    $('#j-ok').onclick = () => {
      const text = ta.value.trim();
      if (!text) return toast('Write at least a few words first');
      if (d.editId) {
        withUnlocked(() => {
          const e = entries.find(x => x.id === d.editId);
          if (e) { e.text = text; e.mood = d.mood; e.edited = Date.now(); persist(); }
          jdraft = null; closeModal(); A.render(); toast('Entry updated');
        });
        return;
      }
      jdraft = null; closeModal();
      addEntry({ kind: opts.kind || (d.prompt ? 'prompt' : 'free'), title: opts.title || '', prompt: d.prompt, ref: d.ref, text, mood: d.mood });
    };
  }
  // The auto-lock: nothing you wrote stays on screen. What you were writing comes back after unlocking.
  function hideOpen() {
    if (!A.modalOpen()) return;
    if ($('#modal-root #j-text')) {
      if (writing.d.text.trim()) { held = writing; unlockModal(); } else closeModal();
    } else if ($('#modal-root #jv-del, #modal-root [data-go="jOpen"]')) closeModal();
  }
  function backToWriting() {
    if (!held || isLocked()) return;
    const w = held;
    held = null; jdraft = w.d;
    editor(w.opts);
  }
  function entryHTML(e, full) {
    const ans = Array.isArray(e.answers) ? e.answers : [];
    const body = full
      ? `${e.prompt ? `<p class="jprompt">${esc(e.prompt)}</p>` : ''}${e.text ? `<p class="jtext">${esc(e.text)}</p>` : ''}${ans.map(a => `<div class="jqa"><div class="muted small">${esc(a.q)}</div><div>${esc(a.a)}</div></div>`).join('')}`
      : esc((e.text || ans.map(a => a.a).join(' · ') || '').slice(0, 140)) + ((e.text || '').length > 140 ? '…' : '');
    return body;
  }
  function viewModal(id) {
    const e = entries && entries.find(x => x.id === id);
    if (!e) return;
    modal(`<div class="eyebrow">${esc(fmtDay(dayKey(e.t)))} · ${esc(fmtTime(e.t))}${e.mood ? ` · ${esc(e.mood)}` : ''}</div>
      <h2 style="margin-top:4px">${esc(e.title || KIND[e.kind] || 'Entry')}</h2>${entryHTML(e, true)}
      <div class="setup-nav"><button class="ghost danger" id="jv-del">Delete</button>${e.kind !== 'tool' ? '<button class="ghost" id="jv-edit">Edit</button>' : ''}<button class="primary" data-act="closeModal">Done</button></div>`);
    $('#jv-del').onclick = () => confirmModal('Delete this entry?', '<p>It will be gone for good.</p>', 'Delete', () => withUnlocked(() => {
      entries = entries.filter(x => x.id !== id); persist(); A.render(); toast('Entry deleted');
    }), true);
    const ed = $('#jv-edit');
    if (ed) ed.onclick = () => editor({ prompt: e.prompt, text: e.text, mood: e.mood, editId: e.id, title: 'Edit entry', ref: 'edit:' + e.id });
  }
  function passModal(change) {
    if (!canCrypto()) return toast('This browser cannot encrypt. Open the app from its https address.');
    modal(`<h2>${change ? 'Change passcode' : 'Lock your journal'}</h2>
      <p class="muted small">Your entries will be encrypted on this phone. You'll need the passcode to read them.</p>
      <p class="warnmsg">If you forget the passcode, your entries can't be recovered by anyone, including you.</p>
      <label class="fld"><span>New passcode (at least 4 characters)</span><input id="ps-1" type="password" autocomplete="new-password"></label>
      <label class="fld"><span>Type it again</span><input id="ps-2" type="password" autocomplete="new-password"></label>
      <div class="setup-nav"><button class="ghost" data-act="closeModal">Cancel</button><button class="primary" id="ps-ok">Lock it</button></div>`);
    $('#ps-ok').onclick = async () => {
      const a = $('#ps-1').value, b = $('#ps-2').value;
      if (a.length < 4) return toast('Use at least 4 characters');
      if (a !== b) return toast("Those don't match");
      $('#ps-ok').disabled = true;
      const save = async () => {
        if (!(await setPass(a))) return isLocked() ? unlockModal(save) : closeModal();
        closeModal(); A.render(); toast('Journal locked with your passcode');
      };
      withUnlocked(save);
    };
  }

  /* ---------- view ---------- */
  function lockedHTML() {
    return `<div class="hdr"><div><div class="eyebrow">${esc(fmtDay(today()))}</div><h1>Journal</h1></div></div>
      <div class="card center lockcard">${A.ico('🔒', 'xl')}<h2>Your journal is locked</h2>
        <p class="muted small">Enter your passcode to read and write.</p>
        ${waiting.length ? `<p class="warnmsg">${waiting.length === 1 ? '1 entry is' : `${waiting.length} entries are`} waiting to be saved. Unlock before you close the app to keep ${waiting.length === 1 ? 'it' : 'them'}.</p>` : ''}
        ${held ? '<p class="warnmsg">You have an unfinished entry. Unlock before you close the app to go on with it.</p>' : ''}
        <input id="jl-in" type="password" autocomplete="current-password" placeholder="Passcode" style="margin:8px 0">
        <button class="primary block" data-act="jUnlock">Unlock</button>
        <button class="ghost sm" style="margin-top:14px" data-act="jForgot">Forgot it?</button></div>`;
  }
  function journalHTML() {
    if (isLocked()) return lockedHTML();
    if (!A.content.all().length) A.content.loadAll().then(() => { if (A.view === 'journal') A.render(); });
    const p = todaysPrompt(), pod = partOfDay(), st = streak();
    const q = query.trim().toLowerCase();
    const list = entries.slice().sort((a, b) => b.t - a.t).filter(e => !q || JSON.stringify([e.text, e.prompt, e.title, e.mood, e.answers]).toLowerCase().includes(q));
    // Entries by day: each day is one card, with the time on the left of each entry.
    const days = [];
    list.slice(0, 60).forEach(e => { const k = dayKey(e.t); if (!days.length || days[days.length - 1].k !== k) days.push({ k, es: [] }); days[days.length - 1].es.push(e); });
    const groups = days.map(d => `<h2 class="gh">${esc(fmtDay(d.k))}</h2><div class="card list-card">${d.es.map(e => `<button class="jrow" data-act="jOpen" data-id="${e.id}"><span class="jt">${esc(fmtTime(e.t))}</span><div class="grow"><b>${esc(e.title || KIND[e.kind] || 'Entry')}${e.mood ? ` ${A.glyph(e.mood)}` : ''}</b><div class="jpre">${entryHTML(e, false)}</div></div></button>`).join('')}</div>`).join('');
    const tools = [['morning-intention', '☀️ Morning intention'], ['evening-review', '🌙 Evening review'], ['three-good-things', '✨ Three good things'], ['expressive-writing', '✍️ Write it out'], ['thought-record', '🧠 Thought record'], ['anger-log', '🔥 Anger log']];
    return `<div class="hdr"><div><div class="eyebrow">${esc(fmtDay(today()))}</div><h1>Journal</h1></div><div class="hdr-r">${st ? `<span class="chip-s accent">${plural(st, 'day')} in a row</span>` : ''}${hasPass() ? '<button class="gear" data-act="jLock" aria-label="Lock journal">' + A.glyph('🔒') + '</button>' : ''}</div></div>
      <div class="card jcard"><div class="jc-top">${A.ico(pod === 'morning' ? '☀️' : pod === 'evening' ? '🌙' : '✍️')}<div class="lbl grow">${pod === 'morning' ? "This morning's prompt" : pod === 'evening' ? "Tonight's prompt" : "Today's prompt"}</div><button class="link small" data-act="jAnother">${A.glyph('🔄')} Another</button></div>
        ${p ? `<p class="jprompt">${esc(p.text)}</p>` : '<p class="muted">Loading prompts…</p>'}
        <div class="row-btns" style="justify-content:flex-start"><button class="primary sm" data-act="jWrite"${p ? '' : ' disabled'}>Write</button><button class="ghost sm" data-act="jFree">Free write</button></div></div>
      <h2 class="gh">Guided</h2>
      <div class="chips">${tools.map(([id, l]) => `<button class="chip" data-act="growTool" data-tool="${id}" data-from="journal">${A.lab(l)}</button>`).join('')}</div>
      ${entries.length ? `<input class="jsearch" id="j-search" type="search" placeholder="Search your entries" value="${esc(query)}">` : ''}
      ${list.length ? groups : entries.length ? '<p class="muted center">Nothing matches that search.</p>' : A.emptyHTML('📓', 'Your first entry', 'Your entries show up here, newest first. A few lines is plenty.', '<button class="primary" data-act="jFree">Start writing</button>')}
      ${list.length > 60 ? `<p class="muted small center">Showing the latest 60. Search to find older entries.</p>` : ''}
      <h2 class="gh">Privacy</h2><div class="card">
        <p class="small">Entries stay on this phone and are never uploaded. ${hasPass() ? 'They are encrypted with your passcode.' : 'Add a passcode to encrypt them.'}</p>
        <p class="small muted">Backups from Settings include your journal${hasPass() ? ', still encrypted' : ' as plain text'}.</p>
        <div class="row-btns" style="justify-content:flex-start">${hasPass() ? '<button class="ghost sm" data-act="jPassChange">Change passcode</button><button class="ghost sm" data-act="jPassRemove">Remove passcode</button>' : '<button class="ghost sm" data-act="jPassSet">' + A.glyph('🔒') + ' Add a passcode</button>'}</div></div>
      <p class="muted small center" style="margin:16px 8px">If writing brings up thoughts of harming yourself, stop and call or text <a href="tel:988">988</a>.</p>`;
  }
  A.addView('journal', journalHTML, 'journal');
  A.addActs({
    jWrite: () => { const p = todaysPrompt(); editor({ prompt: p ? p.text : '' }); },
    jAnother: () => { promptBump++; A.render(); },
    jFree: () => editor({}),
    jOpen: el => viewModal(el.dataset.id),
    jLock: () => { lock(); A.render(); toast('Journal locked'); },
    jUnlock: async () => {
      const inp = $('#jl-in');
      if (!inp || !inp.value) return toast('Enter your passcode');
      const ok = await unlock(inp.value);
      if (!ok) { inp.value = ''; return toast('That passcode is not right'); }
      A.render(); backToWriting();
    },
    jForgot: () => confirmModal('Forgot your passcode?', '<p>There is no way to recover it. The only option is to delete the locked journal and start a new one. Your habits and everything else stay.</p>', 'Delete journal', () => {
      if (held && held.d.editId) held = null;
      forget(); toast('Journal deleted. You can start fresh.'); addWaiting(); A.render(); backToWriting();
    }, true),
    jPassSet: () => passModal(false),
    jPassChange: () => withUnlocked(() => passModal(true)),
    jPassRemove: () => withUnlocked(() => confirmModal('Remove the passcode?', '<p>Your entries will be stored without encryption on this phone.</p>', 'Remove', () => withUnlocked(async () => { if (await removePass()) { A.render(); toast('Passcode removed'); } })))
  });
  document.addEventListener('input', e => {
    if (e.target.id === 'j-search') {
      query = e.target.value;
      const pos = e.target.selectionStart;
      A.render();
      const s = $('#j-search');
      if (s) { s.focus(); try { s.setSelectionRange(pos, pos); } catch (err) { /* ignore */ } }
    }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'jl-in') { const b = document.querySelector('[data-act="jUnlock"]'); if (b) b.click(); } });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (hasPass() && !isLocked() && hiddenAt && Date.now() - hiddenAt > 5 * 60000) { lock(); hideOpen(); if (A.view === 'journal') A.render(); }
  });

  A.addBackup({
    key: 'journal',
    get: () => (store.enc ? store : { v: 1, enc: false, entries: entries || [] }),
    set: v => { if (v && typeof v === 'object') { A.db.set('journal', v); copiesLocked = false; readStore(); saveKept(); addWaiting(); } }
  });
  A.onReset(() => { waiting = []; held = null; drafts = {}; saveKept(); forget(); });

  // The day sheet: entries written that day. While the journal is locked, just say so.
  if (A.addDayInfo) A.addDayInfo(k => {
    if (isLocked()) return [{ icon: '🔒', t: 'Journal is locked', s: 'Unlock it in Journal to see entries from this day' }];
    return (entries || []).filter(e => e && isFinite(e.t) && dayKey(e.t) === k).sort((a, b) => a.t - b.t)
      .map(e => ({ icon: '📓', t: `${fmtTime(e.t)} · ${e.title || KIND[e.kind] || 'Entry'}`, s: String(e.text || (Array.isArray(e.answers) ? e.answers.map(a => a.a).join(' · ') : '')).replace(/\s+/g, ' ').slice(0, 90), act: 'jOpen', data: { id: e.id } }));
  });
  A.journal = { unlocked: withUnlocked, keep, kept: name => drafts[name] || null, add: addEntry, write: editor, isLocked, hasPass, prompt: todaysPrompt, count: () => (entries ? entries.length : null),
    // When each entry was written (milestones in progress.js); null while the journal is locked.
    times: () => (entries ? entries.map(e => e.t).filter(t => isFinite(t)).sort((a, b) => a - b) : null) };
})();
