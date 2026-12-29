/* Stepwise cloud backup: an encrypted copy of everything, kept by a small server (server/src/backup.js).
   Before upload, the phone locks the copy with a key made from the user's recovery code (backup-crypto.js),
   so the server can't read it. The server keeps one copy per day for the newest 14 days.
   The code and this phone's random id live under 'cloud' on this phone and are never put in a backup. */
'use strict';
(function () {
  const A = window.Stepwise, X = window.StepwiseCrypt;
  if (!A || !X) return;
  const { esc, toast } = A;
  const $ = s => document.querySelector(s);

  const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const SERVER = LOCAL ? 'http://127.0.0.1:8788' : 'https://stepwise-backup.hyperpyre-portal.workers.dev';
  const MAX = 1900000;           // the server's limit, in base64url characters (about 1.4 MB)
  const DELAY = 2 * 6e4;         // back up two minutes after a change
  const REFRESH = 7 * 864e5;     // and at least once a week even without changes, so the server keeps it

  const supported = () => !!(window.isSecureContext && window.crypto && crypto.subtle && window.fetch);
  const rec = () => { const v = A.db.get('cloud'); return v && v.code ? v : null; };
  const isOn = () => !!rec();
  function put(patch, code) {
    const cur = rec();
    if (!cur || (code && cur.code !== code)) return Promise.resolve(false);
    return A.db.set('cloud', Object.assign({}, cur, patch));
  }
  let cache = null;
  async function keysOf(code) {
    if (!cache || cache.code !== code) cache = { code, k: await X.keysFor(code) };
    return cache.k;
  }
  const pad = n => String(n).padStart(2, '0');
  const localDay = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const fmtBytes = b => (b < 1048576 ? `${Math.max(1, Math.round(b * 0.75 / 1024))} KB` : `${(b * 0.75 / 1048576).toFixed(1)} MB`); // base64 text -> bytes
  function when(ts) {
    const d = new Date(ts), t = A.fmtTime(ts), k = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const days = Math.round((new Date(localDay() + 'T12:00').getTime() - new Date(k + 'T12:00').getTime()) / 864e5);
    if (days === 0) return `Today, ${t}`;
    if (days === 1) return `Yesterday, ${t}`;
    return `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}, ${t}`;
  }
  // "today at 7:25 PM", "yesterday at 7:25 PM", "on Dec 5 at 7:25 PM", for use inside a sentence.
  const whenIn = ts => when(ts).replace(/^Today, /, 'today at ').replace(/^Yesterday, /, 'yesterday at ').replace(/^(\w+ \d+), /, 'on $1 at ');

  /* ---------- talking to the server ---------- */
  async function api(path, k, o) {
    o = o || {};
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), o.timeout || 30000);
    try {
      const h = { Authorization: `Bearer ${k.id}.${k.auth}` };
      if (o.body != null) h['Content-Type'] = 'text/plain';
      const res = await fetch(SERVER + path + (o.query ? '?' + new URLSearchParams(o.query) : ''), { method: 'POST', headers: h, body: o.body, signal: ctl.signal, keepalive: !!o.keepalive });
      const text = await res.text();
      let data = {};
      try { data = JSON.parse(text) || {}; } catch (e) { /* plain text */ }
      return { status: res.status, data, text, at: +res.headers.get('X-Backup-At') || 0 };
    } finally { clearTimeout(timer); }
  }

  /* ---------- backing up ---------- */
  let running = null, again = false, timer = 0, timerAt = 0;
  // Starts a backup after ms (default: two minutes). An earlier time replaces a later one.
  function queue(ms) {
    if (!isOn()) return;
    const at = Date.now() + (ms == null ? DELAY : ms);
    if (timer && timerAt <= at) return;
    clearTimeout(timer);
    timerAt = at;
    timer = setTimeout(() => { timer = 0; backup(); }, at - Date.now());
  }
  function backup(opts) {
    if (running) { again = true; return running; }
    const before = JSON.stringify(rec() && [rec().err, rec().last]);
    running = backupOnce(opts || {}).catch(e => { console.error(e); return 'error'; }).finally(() => {
      running = null;
      if (JSON.stringify(rec() && [rec().err, rec().last]) !== before) refresh();
      if (again) { again = false; queue(); }
    });
    return running;
  }
  async function backupOnce(o) {
    const r0 = rec();
    if (!r0) return 'off';
    if (r0.err === 'moved' && !o.take) return 'moved';
    const data = A.backupData(), json = JSON.stringify(data), hash = await X.hash(json);
    // Nothing changed since the last good upload: skip, unless the last try failed or a week has passed.
    if (!o.force && !o.take && !r0.err && !r0.take && hash === r0.hash && Date.now() - (r0.last || 0) < REFRESH) return 'same';
    const k = await keysOf(r0.code);
    const sealed = await X.seal(k, { app: 'stepwise', v: 1, at: Date.now(), data });
    if (sealed.length > MAX) { await put({ err: 'big', size: sealed.length }, r0.code); return 'big'; }
    const query = { day: localDay(), phone: r0.phone };
    if (o.take || r0.take) query.take = '1';
    let res;
    try { res = await api('/put', k, { query, body: sealed, keepalive: o.keepalive && sealed.length < 60000 }); } catch (e) { await put({ err: 'offline' }, r0.code); return 'offline'; }
    if (res.status === 200) { await put({ last: Date.now(), hash, size: sealed.length, err: null, take: false }, r0.code); return 'ok'; }
    if (res.status === 409) { await put({ err: 'moved' }, r0.code); return 'moved'; }
    if (res.status === 429) { queue(15000); return 'later'; }
    if (res.status === 413) { await put({ err: 'big', size: sealed.length }, r0.code); return 'big'; }
    await put({ err: 'server' }, r0.code);
    return 'server';
  }

  /* ---------- turning it on and off ---------- */
  const refresh = () => { if ((A.view === 'more' || A.view === 'today') && !A.modalOpen() && !A.isTyping()) A.render(); };
  const showCard = () => setTimeout(() => { const c = $('#cloudcard'); if (c) c.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 60);
  const canStore = () => 'PasswordCredential' in window && !!(navigator.credentials && navigator.credentials.store);
  async function storeCode(code) {
    try {
      await navigator.credentials.store(new PasswordCredential({ id: 'Stepwise backup', name: 'Stepwise recovery code', password: X.fmtCode(code) }));
    } catch (e) { toast("Your browser didn't save it. Copy it instead."); }
  }
  async function copyCode(code) {
    try { await navigator.clipboard.writeText(X.fmtCode(code)); toast('Copied'); } catch (e) {
      // No clipboard access: select the code so it can be copied by hand.
      const box = $('#cb-code'), sel = window.getSelection();
      if (box && sel) { const r = document.createRange(); r.selectNodeContents(box); sel.removeAllRanges(); sel.addRange(r); }
      toast("Couldn't copy. The code is selected, so you can copy it yourself.");
    }
  }
  const codeHTML = code => `<div class="codebox" id="cb-code" role="img" aria-label="Recovery code ${esc(X.fmtCode(code).split('').join(' '))}">${X.fmtCode(code).split('-').map(g => `<span>${esc(g)}</span>`).join('')}</div>
    <div class="row-btns" style="justify-content:flex-start">${canStore() ? '<button class="ghost sm" id="cb-pm">Save to password manager</button>' : ''}<button class="ghost sm" id="cb-copy">Copy</button></div>`;
  function wireCode(code) {
    const pm = $('#cb-pm'), cp = $('#cb-copy');
    if (pm) pm.onclick = () => storeCode(code);
    if (cp) cp.onclick = () => copyCode(code);
  }

  function startModal(code) {
    code = code || X.newCode();
    A.modal(`<h2>${A.glyph('☁️')} Your recovery code</h2>
      <p class="small">This code unlocks your cloud backup. You'll need it to restore on a new phone.</p>
      ${codeHTML(code)}
      <p class="muted small">Keep it somewhere safe, like your password manager or written down. Without it, nobody can open your backup, not even Stepwise. With it, anyone can, so keep it private.</p>
      <div class="setup-nav"><button class="ghost" data-act="closeModal">Cancel</button><button class="primary" id="cb-next">I've saved it</button></div>`);
    wireCode(code);
    $('#cb-next').onclick = () => checkModal(code);
  }
  const norm = s => String(s || '').toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  function checkModal(code) {
    A.modal(`<h2>Check your code</h2>
      <p class="small">Type the last 4 characters of your recovery code, from where you saved it.</p>
      <label class="fld"><span>Last 4 characters</span><input id="cb-last" class="codein" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="6"></label>
      <div class="setup-nav"><button class="ghost" id="cb-back">Back</button><button class="primary" id="cb-ok">Turn on</button></div>`);
    const inp = $('#cb-last');
    inp.focus();
    $('#cb-back').onclick = () => startModal(code);
    const go = () => {
      if (norm(inp.value) !== code.slice(-4)) { toast("That doesn't match. Check the code you saved."); inp.focus(); return; }
      enable(code);
    };
    $('#cb-ok').onclick = go;
    inp.onkeydown = e => { if (e.key === 'Enter') go(); };
  }
  let busy = false;
  async function enable(code) {
    if (busy) return;
    busy = true;
    A.closeModal();
    await A.db.set('cloud', { code, phone: X.randomId(), take: false, last: 0, hash: '', err: null, size: 0, since: Date.now() });
    if (A.view !== 'more') A.go('more'); else A.render();
    showCard();
    const r = await backup({ force: true });
    busy = false;
    refresh();
    toast(r === 'ok' ? 'Cloud backup is on. First copy saved.' : r === 'offline' ? "Cloud backup is on. It will upload when you're online." : 'Cloud backup is on, but the first upload failed. Stepwise will keep trying.');
  }
  async function turnOff() {
    const r0 = rec();
    if (!r0) return;
    busy = true; refresh();
    let res = null;
    try { res = await api('/delete', await keysOf(r0.code), { timeout: 20000 }); } catch (e) { res = null; }
    busy = false;
    if (!res || (res.status !== 200 && res.status !== 404)) { refresh(); toast("Couldn't reach the backup server. Try again when you're online."); return; }
    clearTimeout(timer); timer = 0;
    await A.db.del('cloud');
    refresh();
    toast('Cloud backup is off. Your copies were deleted.');
  }
  async function forget(quiet) {
    clearTimeout(timer); timer = 0;
    await A.db.del('cloud');
    if (!quiet) { refresh(); toast('Cloud backup is off on this phone'); }
  }

  /* ---------- restoring ---------- */
  const canGet = () => 'PasswordCredential' in window && !!(navigator.credentials && navigator.credentials.get);
  const CODE_ERR = {
    empty: 'Enter your recovery code.',
    length: 'A recovery code has 24 characters. Check it and try again.',
    chars: "That code has a character that recovery codes don't use. Check it and try again.",
    typo: 'That code has a typo. Check it and try again.'
  };
  function restoreModal(prefill) {
    A.modal(`<h2>${A.glyph('☁️')} Restore from cloud</h2>
      <p class="small">Enter the recovery code you saved when you turned on cloud backup.</p>
      <label class="fld"><span>Recovery code</span><input id="cr-code" class="codein" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" value="${esc(prefill || '')}"></label>
      ${canGet() ? '<button class="link" id="cr-pm" type="button">Fill in from password manager</button>' : ''}
      <div class="setup-nav"><button class="ghost" data-act="closeModal">Cancel</button><button class="primary" id="cr-find">Find backup</button></div>`);
    const inp = $('#cr-code'), btn = $('#cr-find');
    if (!prefill) inp.focus();
    const pm = $('#cr-pm');
    if (pm) pm.onclick = async () => {
      try {
        const c = await navigator.credentials.get({ password: true, mediation: 'optional' });
        if (c && c.password) inp.value = c.password; else toast('No saved code found in your password manager');
      } catch (e) { toast('No saved code found in your password manager'); }
    };
    const find = async () => {
      const p = X.parseCode(inp.value);
      if (p.error) { toast(CODE_ERR[p.error]); inp.focus(); return; }
      btn.disabled = true; btn.textContent = 'Looking…';
      try {
        const k = await keysOf(p.code), r0 = rec();
        const res = await api('/list', k, { query: r0 && r0.code === p.code ? { phone: r0.phone } : undefined });
        if (res.status === 404) { toast('No backup found for that code. Check it and try again.'); return; }
        if (res.status !== 200 || !Array.isArray(res.data.copies)) { toast("The backup server didn't answer properly. Try again in a minute."); return; }
        if (!res.data.copies.length) { toast('That backup has no copies yet.'); return; }
        pickModal(p.code, res.data.copies, !!res.data.mine);
      } catch (e) {
        toast("Couldn't reach the backup server. Check your connection.");
      } finally {
        if (btn.isConnected) { btn.disabled = false; btn.textContent = 'Find backup'; }
      }
    };
    btn.onclick = find;
    inp.onkeydown = e => { if (e.key === 'Enter') find(); };
  }
  const dayLabel = day => {
    const d = new Date(day + 'T12:00'), today = new Date(localDay() + 'T12:00');
    const n = Math.round((today - d) / 864e5);
    return n === 0 ? 'Today' : n === 1 ? 'Yesterday' : d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
  };
  function pickModal(code, copies, mine) {
    A.modal(`<h2>Pick a copy</h2>
      <p class="muted small">One copy is kept for each day, the newest first. Each one is everything as it was at that time.</p>
      <div class="snaps">${copies.map(c => `<button class="snaprow" data-day="${esc(c.day)}"><span><b>${esc(dayLabel(c.day))}</b><small>Saved ${esc(A.fmtTime(c.at))} · ${esc(fmtBytes(c.size))}</small></span><span class="chev" aria-hidden="true">›</span></button>`).join('')}</div>
      <div class="setup-nav"><button class="ghost" id="cr-back">Back</button></div>`);
    $('#cr-back').onclick = () => restoreModal(X.fmtCode(code));
    document.querySelectorAll('.snaprow[data-day]').forEach(b => {
      b.onclick = async () => {
        if (b.disabled) return;
        b.disabled = true;
        const day = b.dataset.day;
        try {
          const k = await keysOf(code), res = await api('/get', k, { query: { day }, timeout: 60000 });
          if (res.status !== 200) { toast("Couldn't download that copy. Try again."); return; }
          let p;
          try { p = await X.open(k, res.text); } catch (e) { toast("That copy couldn't be unlocked with this code."); return; }
          const data = p && p.app === 'stepwise' ? p.data : null;
          if (!data || !Array.isArray(data.habits)) { toast("That copy isn't a Stepwise backup."); return; }
          confirmRestore(code, data, p.at || res.at, mine);
        } catch (e) {
          toast("Couldn't reach the backup server. Check your connection.");
        } finally { if (b.isConnected) b.disabled = false; }
      };
    });
  }
  function confirmRestore(code, data, at, mine) {
    const r0 = rec(), S = A.S;
    const has = `It has ${A.plural(data.habits.filter(h => !h.archived).length, 'habit')}${data.extras && data.extras.journal ? ' and your journal' : ''}.`;
    const undo = S.setupDone && A.db.mode() === 'idb' ? ' A copy of what is here now is saved first, so you can undo it.' : '';
    const switching = r0 && r0.code !== code ? ' From now on, this phone backs up with this code instead of your current one.' : '';
    A.confirmModal('Restore this backup?', `<p>Saved ${esc(whenIn(at))}. ${esc(has)} This replaces everything currently on this phone.${undo}${switching}</p>`, 'Restore', async () => {
      const same = r0 && r0.code === code;
      await A.db.set('cloud', same
        ? Object.assign({}, r0, { take: !mine, err: null, hash: '' })
        : { code, phone: X.randomId(), take: true, last: 0, hash: '', err: null, size: 0, since: Date.now() });
      await A.restoreFrom(data, 'Backup restored');
      // This phone now holds the newest data, so it takes the backup over from any other phone.
      queue(5000);
    });
  }

  /* ---------- screens ---------- */
  function errText(r) {
    if (r.err === 'offline') return "Couldn't reach the backup server. Stepwise will try again when you're online.";
    if (r.err === 'big') return `Your data is too big for cloud backup (${fmtBytes(r.size)}, the limit is 1.4 MB). Use backup files instead.`;
    if (r.err) return "The latest backup didn't go through. Stepwise will keep trying.";
    return '';
  }
  A.addMoreCard(() => {
    if (!A.S.setupDone || !supported()) return '';
    const r = rec();
    const foot = '<p class="muted small">Locked on this phone before it\'s uploaded, so nobody else can read it, not even Stepwise. Copies from your last 14 days are kept. A backup that isn\'t updated for 12 months is deleted.</p>';
    if (!r) {
      return `<div class="card" id="cloudcard"><h2>Cloud backup</h2>
        <div class="kvrow solo"><span><b>Back up automatically</b><small>An encrypted copy of everything, updated automatically. Only your recovery code unlocks it.</small></span><button class="ghost sm" data-act="cloudToggle" aria-label="Back up automatically" aria-pressed="false"${busy ? ' disabled' : ''}>Off</button></div>
        <div class="row-btns" style="justify-content:flex-start"><button class="ghost sm" data-act="cloudRestore">Restore from cloud</button></div>${foot}</div>`;
    }
    if (r.err === 'moved') {
      return `<div class="card" id="cloudcard"><h2>Cloud backup</h2>
        <p class="small warnc">Another phone restored this backup and now keeps it up to date, so this phone has stopped backing up.</p>
        <div class="row-btns" style="justify-content:flex-start"><button class="ghost sm" data-act="cloudTake">Use this phone instead</button><button class="ghost sm" data-act="cloudForget">Turn off here</button></div></div>`;
    }
    const last = r.last ? when(r.last) : 'Not yet';
    const err = errText(r);
    return `<div class="card" id="cloudcard"><h2>Cloud backup</h2>
      <div class="kvrow solo"><span><b>Back up automatically</b><small>Updates a couple of minutes after each change.</small></span><button class="ghost sm" data-act="cloudToggle" aria-label="Back up automatically" aria-pressed="true"${busy ? ' disabled' : ''}>${busy ? '…' : 'On'}</button></div>
      <div class="kvrow" style="margin-top:12px"><span>Last backup</span><b>${esc(last)}</b></div>
      ${r.size ? `<div class="kvrow"><span>Size</span><b>${esc(fmtBytes(r.size))}</b></div>` : ''}
      ${err ? `<p class="small warnc">${esc(err)}</p>` : ''}
      <div class="row-btns" style="justify-content:flex-start;flex-wrap:wrap"><button class="ghost sm" data-act="cloudNow">Back up now</button><button class="ghost sm" data-act="cloudCode">Show recovery code</button><button class="ghost sm" data-act="cloudRestore">Restore</button></div>
      ${foot}</div>`;
  });
  A.addWelcome(() => supported() ? `<button class="hrow" data-act="cloudRestore">${A.ico('☁️')}<span class="grow"><b>Restore from cloud backup</b><small>With your recovery code</small></span><span class="chev" aria-hidden="true">›</span></button>` : '');

  A.addActs({
    cloudToggle: () => {
      const r = rec();
      if (!r) return startModal();
      if (r.err === 'moved') return A.run('cloudForget');
      A.confirmModal('Turn off cloud backup?', '<p>This deletes your backup and all its copies from the backup server now. Everything on this phone stays as it is. Your recovery code stops working.</p>', 'Turn off and delete', () => turnOff(), true);
    },
    cloudStart: () => { if (!isOn()) startModal(); else { A.go('more'); showCard(); } },
    cloudNow: async () => {
      if (running) return toast('Backing up…');
      const r = await backup({ force: true });
      if (r === 'ok') toast('Backed up');
      else if (r === 'offline') toast("Couldn't reach the backup server. Check your connection.");
      else if (r === 'later') toast('Just backed up. Try again in a few seconds.');
      else if (r === 'big') toast('Too big for cloud backup. Use a backup file instead.');
      else if (r !== 'moved') toast("The backup didn't go through. Try again later.");
    },
    cloudCode: () => {
      const r = rec();
      if (!r) return;
      A.modal(`<h2>${A.glyph('☁️')} Your recovery code</h2>
        <p class="small">You need this code to restore your backup on a new phone.</p>
        ${codeHTML(r.code)}
        <p class="muted small">Keep it private. Anyone with the code can open your backup.</p>
        <div class="setup-nav"><button class="primary" data-act="closeModal">Done</button></div>`);
      wireCode(r.code);
    },
    cloudRestore: () => restoreModal(),
    cloudTake: () => A.confirmModal('Use this phone instead?', '<p>This phone takes over the backup, and what is on this phone becomes the newest copy. The other phone stops backing up. Copies from earlier days are kept.</p>', 'Use this phone', async () => {
      const r = await backup({ take: true });
      toast(r === 'ok' ? 'This phone keeps the backup up to date now' : "Couldn't reach the backup server. Try again later.");
    }),
    cloudForget: () => A.confirmModal('Turn off cloud backup on this phone?', '<p>The backup stays on the server for the other phone. This phone stops backing up and forgets the recovery code. Make sure you still have it saved.</p>', 'Turn off here', () => forget())
  });

  /* ---------- when to back up ---------- */
  A.onSave(() => { if (isOn()) { if (running) again = true; else queue(); } });
  A.onBoot(() => { if (isOn()) queue(8000); });
  A.onReset(() => { if (isOn()) forget(true); });
  A.onStore(k => { if (k === 'cloud') { cache = null; refresh(); } });
  document.addEventListener('visibilitychange', () => {
    if (!isOn()) return;
    // Leaving the app: send a change that is still waiting, instead of two minutes from now.
    if (document.hidden) { if (timer) { clearTimeout(timer); timer = 0; backup({ keepalive: true }); } }
    else queue(5000);
  });
  setInterval(() => { if (isOn() && !document.hidden) queue(0); }, 10 * 6e4);
  window.addEventListener('online', () => { if (isOn() && (rec().err === 'offline' || timer)) queue(3000); });

  A.cloud = { isOn, backup, supported, queue };
})();
