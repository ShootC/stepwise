/* Stepwise reminders: notifications that arrive while the app is closed.
   A small server (server/ in this repo, a Cloudflare Worker) knows only when to send a reminder and where.
   This file decides what to remind about and keeps the server up to date. When a reminder arrives, sw.js writes
   the words from the data on this phone, so habit names and notes never leave it. */
'use strict';
(function () {
  const A = window.Stepwise;
  if (!A) return;
  const { esc, toast, today, addDays, weekStart } = A;
  const $ = s => document.querySelector(s);

  const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const SERVER = LOCAL ? 'http://127.0.0.1:8787' : 'https://stepwise-reminders.hyperpyre-portal.workers.dev';
  const LEADS = [[0, 'At stop time'], [15, '15 min before'], [30, '30 min before']];
  // Sleep schedule (sleep.js): how long before bedtime the wind-down nudge comes.
  const SLEEP_LEADS = [[15, '15 min'], [30, '30 min'], [45, '45 min'], [60, '1 hour']];
  const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

  const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && window.isSecureContext;
  const blocked = () => supported() && Notification.permission === 'denied';
  const tzName = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) { return 'UTC'; } };

  /* Settings that travel with backups live in S.remind and on each habit (h.remind).
     The sign-up for this phone (id, secret token, push address) lives under 'push' and is never backed up. */
  function R() {
    const S = A.S;
    if (!S.remind || typeof S.remind !== 'object') S.remind = { checkin: '', review: '', init: false, seen: false };
    return S.remind;
  }
  const rec = () => { const v = A.db.get('push'); return v && v.id ? v : null; };
  const isOn = () => !!rec();
  function put(patch) {
    const cur = rec();
    if (!cur) return Promise.resolve(false);
    return A.db.set('push', Object.assign({}, cur, patch));
  }

  /* ---------- what to remind about ---------- */
  const mask = days => (Array.isArray(days) ? days : []).reduce((m, d) => (d >= 0 && d <= 6 ? m | (1 << d) : m), 0);
  const wrap = m => ((Math.round(m) % 1440) + 1440) % 1440;
  const leadOf = h => (h.remind && LEADS.some(([v]) => v === h.remind.lead) ? h.remind.lead : 0);
  const sleepLead = h => (h.remind && SLEEP_LEADS.some(([v]) => v === h.remind.lead) ? h.remind.lead : 30);
  // Reminders the server should know about, and which ones are already done (skip until the end of that day).
  function plan() {
    const S = A.S, r = R(), k = today(), weekEnd = addDays(weekStart(k), 6), rems = [], done = {}, goals = {};
    for (const h of A.active()) {
      if (!h.remind) continue;
      if (h.kind === 'build') {
        const g = A.goalFor(h, k), d = mask(h.remind.days);
        if (!g || !d || !h.remind.t) continue;
        const rid = 'h:' + h.id;
        rems.push({ r: rid, t: A.hm(h.remind.t), d });
        goals[h.id] = g.goal;
        if (A.hitOn(h, k)) done[rid] = k;
        if (g.perWeek < 7 && A.weekInfo(h, k).on) done[rid] = weekEnd;
      } else if (h.kind === 'clock') {
        const d = mask(h.workdays);
        if (!d) continue;
        const rid = 'c:' + h.id;
        rems.push({ r: rid, t: wrap(A.cutoffFor(h, k) - leadOf(h)), d });
        if (h.days[k]) done[rid] = k;
      } else if (h.kind === 'sleep' && A.sleep) {
        // Every evening, a set time before tonight's bedtime. Skipped once you're in bed.
        const wd = A.sleep.windDownAt(h, sleepLead(h));
        if (!wd) continue;
        const rid = 'h:' + h.id;
        rems.push({ r: rid, t: wrap(wd.min), d: 127 });
        if (wd.inBed) done[rid] = A.dayKey(wd.ts);
      }
    }
    if (r.checkin) {
      rems.push({ r: 'ci', t: A.hm(r.checkin), d: 127 });
      const c = S.checkins[k];
      if (c && c.mood) done.ci = k;
    }
    if (r.review) {
      rems.push({ r: 'rv', t: A.hm(r.review), d: 1 });
      if ((S.reviews || []).some(x => x && x.ws === weekStart(k))) done.rv = weekEnd;
    }
    return { rems: rems.slice(0, 40), done, goals };
  }

  /* ---------- talking to the server ---------- */
  async function api(path, body, server) {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 15000);
    try {
      const res = await fetch((server || SERVER) + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal });
      let data = {};
      try { data = await res.json(); } catch (e) { /* empty */ }
      return { status: res.status, data: data || {} };
    } finally { clearTimeout(timer); }
  }
  const b64u = s => { const t = String(s).replace(/-/g, '+').replace(/_/g, '/'); const b = atob(t + '==='.slice((t.length + 3) % 4)); return Uint8Array.from(b, c => c.charCodeAt(0)); };
  function sameKey(sub, key) {
    const k = sub && sub.options && sub.options.applicationServerKey;
    if (!k || !key) return false;
    const a = new Uint8Array(k), b = b64u(key);
    return a.length === b.length && a.every((v, i) => v === b[i]);
  }
  const swReady = () => Promise.race([
    navigator.serviceWorker.ready,
    new Promise((_, rej) => setTimeout(() => rej(new Error('The offline helper is not running yet')), 8000))
  ]);
  async function subscribeWith(reg, key) {
    let sub = await reg.pushManager.getSubscription();
    if (sub && !sameKey(sub, key)) { try { await sub.unsubscribe(); } catch (e) { /* ignore */ } sub = null; }
    return sub || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(key) });
  }
  async function register(sub, key) {
    const res = await api('/subscribe', { sub: sub.toJSON(), tz: tzName(), rh: A.S.resetHour });
    if (res.status !== 200 || !res.data.id) throw new Error(res.data.error || `Sign-up failed (${res.status})`);
    await A.db.set('push', { id: res.data.id, token: res.data.token, key: res.data.key || key, endpoint: sub.endpoint, server: SERVER, sent: '', at: 0, err: null, goals: {} });
  }

  let syncing = null, again = false, timer = 0, rejoined = false;
  const soon = ms => { clearTimeout(timer); timer = setTimeout(() => { sync(); }, ms == null ? 1500 : ms); };
  // Sends the reminder list to the server when it changed, and at least every 20 hours so the server knows the phone is still in use.
  function sync(force) {
    if (syncing) { again = true; return syncing; }
    const before = rec() && rec().err;
    syncing = (async () => {
      for (let i = 0; i < 3; i++) if (await syncOnce(force || i > 0) !== 'retry') break;
    })().catch(e => { console.error(e); }).finally(() => {
      syncing = null;
      const after = rec() && rec().err;
      if (after !== before && A.view === 'more' && !A.modalOpen() && !A.isTyping()) A.render();
      if (again) { again = false; soon(300); }
    });
    return syncing;
  }
  async function syncOnce(force) {
    const r0 = rec();
    if (!r0) return;
    const p = plan(), tz = tzName(), rh = A.S.resetHour;
    if (JSON.stringify(p.goals) !== JSON.stringify(r0.goals || {})) await put({ goals: p.goals });
    let reg = null, sub = null;
    try { reg = await swReady(); sub = await reg.pushManager.getSubscription(); } catch (e) { reg = null; }
    if (reg && !sub) {
      // Notifications were turned off, or the browser dropped the subscription. Get a new one if allowed.
      if (Notification.permission !== 'granted') { await put({ err: 'blocked' }); return; }
      try { sub = await subscribeWith(reg, r0.key); } catch (e) { await put({ err: 'blocked' }); return; }
    }
    const endpoint = sub ? sub.endpoint : r0.endpoint;
    const sent = JSON.stringify([p.rems, p.done, tz, rh, endpoint]);
    if (!force && sent === r0.sent && !r0.err && Date.now() - (r0.at || 0) < 20 * 36e5) return;
    const body = { id: r0.id, token: r0.token, tz, rh, rems: p.rems, done: p.done };
    if (sub && sub.endpoint !== r0.endpoint) body.sub = sub.toJSON();
    let res;
    try { res = await api('/sync', body, r0.server); } catch (e) { await put({ err: 'offline' }); return; }
    if (res.status === 401 && sub && !rejoined) {
      // The server forgot this phone (for example after a long break). Sign up again.
      rejoined = true;
      try { await register(sub, r0.key); } catch (e) { await put({ err: 'server' }); return; }
      return 'retry';
    }
    if (res.status !== 200) { await put({ err: res.status === 401 ? 'gone' : 'server' }); return; }
    if (res.data.key && res.data.key !== r0.key && reg && sub) {
      // The server has a new signing key. Subscribe again with it.
      try { await sub.unsubscribe(); const s2 = await subscribeWith(reg, res.data.key); await register(s2, res.data.key); } catch (e) { await put({ err: 'server' }); return; }
      return 'retry';
    }
    await put({ sent, at: Date.now(), endpoint, err: null });
  }

  /* ---------- turning reminders on and off ---------- */
  let busy = false;
  const refresh = () => { if ((A.view === 'more' || A.view === 'habit' || A.view === 'today') && !A.modalOpen() && !A.isTyping()) A.render(); };
  function firstDefaults() {
    const r = R();
    if (r.init) return;
    r.init = true; r.seen = true;
    if (!r.checkin) r.checkin = '21:00';
    if (!r.review) r.review = '18:00';
    A.active('clock').forEach(h => { if (!h.remind) h.remind = { lead: 0 }; });
  }
  async function enable() {
    if (busy) return false;
    if (!supported()) { toast(A.isIOS() ? 'Add Stepwise to your home screen first' : "This browser can't show reminders"); return false; }
    busy = true; refresh();
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        toast(perm === 'denied' ? 'Notifications are blocked for Stepwise' : 'Reminders need notifications allowed');
        return false;
      }
      const reg = await swReady();
      const k = await fetch(SERVER + '/key').then(r => r.json());
      if (!k || !k.key) throw new Error('No key from server');
      const sub = await subscribeWith(reg, k.key);
      await register(sub, k.key);
      rejoined = false;
      firstDefaults();
      A.save();
      await sync(true);
      toast('Reminders are on');
      return true;
    } catch (e) {
      console.error(e);
      toast("Couldn't turn on reminders. Check your connection and try again.");
      return false;
    } finally { busy = false; refresh(); }
  }
  async function disable(quiet) {
    const r0 = rec();
    busy = true; refresh();
    try {
      if (r0) { try { await api('/unsubscribe', { id: r0.id, token: r0.token }, r0.server); } catch (e) { /* offline: the server drops it after 90 days */ } }
      try { const reg = await swReady(); const sub = await reg.pushManager.getSubscription(); if (sub) await sub.unsubscribe(); } catch (e) { /* ignore */ }
      await A.db.del('push');
    } finally { busy = false; refresh(); }
    if (!quiet) toast('Reminders are off on this phone');
  }
  async function sendTest() {
    const r0 = rec();
    if (!r0) return;
    try {
      const res = await api('/test', { id: r0.id, token: r0.token }, r0.server);
      if (res.status === 200 && res.data.ok) return toast('Test sent. It should arrive in a few seconds.');
      if (res.status === 429) return toast('Wait a few seconds and try again');
      if (res.status === 401 || res.data.status === 404 || res.data.status === 410) { toast('Reconnecting reminders…'); rejoined = false; await A.db.del('push'); return enable(); }
      toast("The test didn't go through. Try turning reminders off and on again.");
    } catch (e) { toast("Couldn't reach the reminder server. Check your connection."); }
  }

  /* ---------- words ---------- */
  function daysText(days) {
    const d = (days || []).slice().sort();
    if (d.length === 7) return 'every day';
    if (d.join() === '1,2,3,4,5') return 'weekdays';
    if (d.join() === '0,6') return 'weekends';
    return A.WD.filter(([v]) => d.includes(v)).map(([v]) => A.WDN[v]).join(', ');
  }
  const timeText = t => A.fmtMin(A.hm(t));
  const habitWhen = h => (h.remind && h.remind.t ? `${timeText(h.remind.t)}, ${daysText(h.remind.days)}` : 'Off');
  const clockWhen = h => {
    if (!h.remind) return 'Off';
    const lead = leadOf(h), at = A.fmtMin(wrap(A.cutoffFor(h, today()) - lead));
    return lead ? `${lead} min before stop time (${at})` : `At stop time (${at})`;
  };
  const sleepWhen = h => {
    if (!h.remind) return 'Off';
    const lead = sleepLead(h), wd = A.sleep && A.sleep.windDownAt(h, lead);
    return `${SLEEP_LEADS.find(([v]) => v === lead)[1]} before bedtime${wd ? ` (${A.fmtMin(wrap(wd.min))})` : ''}`;
  };
  function errText(e) {
    if (e === 'blocked') return 'Notifications are blocked for Stepwise. Allow them in your phone or browser settings, then turn reminders off and on.';
    if (e === 'offline') return "Couldn't reach the reminder server. Changes are sent when you're back online.";
    if (e) return "Your latest changes haven't reached the reminder server yet. Stepwise will keep trying.";
    return '';
  }

  /* ---------- screens ---------- */
  const row = (ic, name, sub, rid) => `<button class="hrow" data-act="remEdit" data-r="${esc(rid)}">${A.ico(ic)}<span class="grow"><b>${esc(name)}</b><small>${esc(sub)}</small></span><span class="chev">›</span></button>`;
  function rows() {
    const r = R(), k = today(), out = [];
    out.push(row('🌙', 'Evening check-in', r.checkin ? `${timeText(r.checkin)}, every day` : 'Off', 'ci'));
    out.push(row('🗓️', 'Weekly review', r.review ? `${timeText(r.review)}, Sundays` : 'Off', 'rv'));
    A.active('clock').forEach(h => out.push(row(h.icon, `${h.name}: clock out`, clockWhen(h), 'c:' + h.id)));
    if (A.sleep) A.active('sleep').forEach(h => out.push(row(h.icon, 'Time to wind down', sleepWhen(h), 'h:' + h.id)));
    A.active('build').forEach(h => { if (A.goalFor(h, k)) out.push(row(h.icon, h.name, habitWhen(h), 'h:' + h.id)); });
    return out.join('');
  }
  A.addMoreCard(() => {
    if (!A.S.setupDone) return '';
    if (!supported()) {
      return `<div class="card" id="remcard"><h2>Reminders</h2><p class="muted small">${A.isIOS()
        ? "On iPhone, reminders work once Stepwise is on your home screen (iOS 16.4 or later). Add it from Safari's Share menu, open it from the new icon, then turn reminders on here."
        : "This browser can't show notifications from websites. Chrome, Edge, Firefox and Samsung Internet can."}</p></div>`;
    }
    const r0 = rec(), on = !!r0, err = on ? errText(r0.err) : '';
    return `<div class="card" id="remcard"><h2>Reminders</h2>
      <div class="kvrow solo"><span><b>Reminders on this phone</b><small>Nudges for your habits, even when Stepwise is closed.</small></span><button class="ghost sm" data-act="remToggle" aria-label="Reminders on this phone" aria-pressed="${on}"${busy ? ' disabled' : ''}>${busy ? '…' : on ? 'On' : 'Off'}</button></div>
      ${on ? `<div class="remlist">${rows()}</div>${err ? `<p class="small warnc">${esc(err)}</p>` : ''}
        <div class="row-btns" style="justify-content:flex-start"><button class="ghost sm" data-act="remTest">Send a test</button></div>`
        : blocked() ? '<p class="small warnc">Notifications are blocked for Stepwise. Allow them in your phone or browser settings, then turn reminders on.</p>' : ''}
      <p class="muted small">Only reminder times are sent to the reminder server. Habit names, notes and your journal stay on this phone.</p></div>`;
  });
  A.addHabitCard(h => {
    if (!A.S.setupDone || !supported() || h.archived) return '';
    let when, rid;
    if (h.kind === 'build' && A.goalFor(h, today())) { when = habitWhen(h); rid = 'h:' + h.id; }
    else if (h.kind === 'clock') { when = clockWhen(h); rid = 'c:' + h.id; }
    else if (h.kind === 'sleep' && A.sleep) { when = sleepWhen(h); rid = 'h:' + h.id; }
    else return '';
    return `<div class="card"><div class="steprow" style="align-items:center"><div><div class="lbl" style="margin:0">Reminder</div><div class="small">${esc(when)}</div></div>
      <button class="ghost sm" data-act="remEdit" data-r="${esc(rid)}">${h.remind ? 'Change' : 'Set'}</button></div>
      ${h.remind && !isOn() ? '<p class="small muted" style="margin:10px 0 0">Reminders are off on this phone. <button class="link" data-act="remToggle">Turn them on</button></p>' : ''}</div>`;
  });
  A.addTodayCard(() => {
    const r = R();
    if (r.seen || isOn() || !supported() || blocked() || !A.S.setupDone || !A.active().length) return '';
    return `<div class="card news"><div class="lbl">New</div><h2>Reminders</h2>
      <p class="small">A nudge for your habits, an evening check-in and your Sunday review, even when Stepwise is closed. Skipped when you've already done it.</p>
      <div class="row-btns" style="justify-content:flex-start"><button class="primary sm" data-act="remStart">Turn on</button><button class="ghost sm" data-act="remLater">Not now</button></div></div>`;
  });

  /* ---------- editing a reminder ---------- */
  function saved(h, msg) {
    A.closeModal();
    A.save();
    A.render();
    if (!isOn() && msg !== 'off') enable();
    else toast(msg === 'off' ? 'Reminder off' : 'Reminder saved');
  }
  function navHTML(hasOff) {
    return `<div class="setup-nav">${hasOff ? '<button class="ghost" id="rm-off">Turn off</button>' : '<button class="ghost" data-act="closeModal">Cancel</button>'}<button class="primary" id="rm-save">Save</button></div>`;
  }
  function habitModal(h) {
    const cur = h.remind && h.remind.t ? h.remind : { t: '19:00', days: ALL_DAYS };
    let days = (cur.days || ALL_DAYS).slice();
    const g = A.goalFor(h, today());
    A.modal(`<h2>${A.glyph(h.icon)} ${esc(h.name)} reminder</h2>
      <label class="fld"><span>Time</span><input id="rm-t" type="time" value="${esc(cur.t)}"></label>
      <div class="fld"><span>Days</span><div class="daypick" id="rm-days">${A.WD.map(([v, l]) => `<button type="button" class="${days.includes(v) ? 'on' : ''}" data-v="${v}" aria-label="${A.WDN[v]}" aria-pressed="${days.includes(v)}">${l}</button>`).join('')}</div></div>
      <p class="muted small">${g && g.perWeek < 7 ? "Skipped on days you've already done it, and for the rest of the week once you hit your weekly goal." : "Skipped on days you've already done it."}</p>
      ${navHTML(!!h.remind)}`);
    $('#rm-days').onclick = e => {
      const b = e.target.closest('button');
      if (!b) return;
      const v = +b.dataset.v;
      days = days.includes(v) ? days.filter(x => x !== v) : days.concat(v);
      b.classList.toggle('on', days.includes(v));
      b.setAttribute('aria-pressed', String(days.includes(v)));
    };
    $('#rm-save').onclick = () => {
      const t = $('#rm-t').value;
      if (!t) return toast('Pick a time');
      if (!days.length) return toast('Pick at least one day');
      h.remind = { t, days: days.sort((a, b) => a - b) };
      saved(h);
    };
    if (h.remind) $('#rm-off').onclick = () => { delete h.remind; saved(h, 'off'); };
  }
  function clockModal(h) {
    let lead = h.remind ? leadOf(h) : 0;
    A.modal(`<h2>${A.glyph(h.icon)} Clock-out reminder</h2>
      <p class="muted small">On work days, a nudge to wrap up. Skipped once you've clocked out.</p>
      <div class="fld"><span>When</span><div class="seg" id="rm-lead">${LEADS.map(([v, l]) => `<button type="button" class="${v === lead ? 'on' : ''}" data-v="${v}">${l}</button>`).join('')}</div></div>
      ${navHTML(!!h.remind)}`);
    $('#rm-lead').onclick = e => {
      const b = e.target.closest('button');
      if (!b) return;
      lead = +b.dataset.v;
      document.querySelectorAll('#rm-lead button').forEach(x => x.classList.toggle('on', x === b));
    };
    $('#rm-save').onclick = () => { h.remind = { lead }; saved(h); };
    if (h.remind) $('#rm-off').onclick = () => { delete h.remind; saved(h, 'off'); };
  }
  function sleepModal(h) {
    let lead = sleepLead(h);
    A.modal(`<h2>${A.glyph(h.icon)} Time to wind down</h2>
      <p class="muted small">Every evening, a nudge to start getting ready for bed. Skipped once you've tapped Going to bed. It follows your bedtime as your plan moves it.</p>
      <div class="fld"><span>Before bedtime</span><div class="seg" id="rm-lead">${SLEEP_LEADS.map(([v, l]) => `<button type="button" class="${v === lead ? 'on' : ''}" data-v="${v}">${l}</button>`).join('')}</div></div>
      ${navHTML(!!h.remind)}`);
    $('#rm-lead').onclick = e => {
      const b = e.target.closest('button');
      if (!b) return;
      lead = +b.dataset.v;
      document.querySelectorAll('#rm-lead button').forEach(x => x.classList.toggle('on', x === b));
    };
    $('#rm-save').onclick = () => { h.remind = { lead }; saved(h); };
    if (h.remind) $('#rm-off').onclick = () => { delete h.remind; saved(h, 'off'); };
  }
  function timeModal(rid) {
    const r = R(), key = rid === 'ci' ? 'checkin' : 'review';
    const def = r[key] || (rid === 'ci' ? '21:00' : '18:00');
    A.modal(`<h2>${rid === 'ci' ? A.glyph('🌙') + ' Evening check-in' : A.glyph('🗓️') + ' Weekly review'}</h2>
      <p class="muted small">${rid === 'ci' ? 'A daily nudge to log your mood. Skipped if you already checked in.' : "Every Sunday. Skipped if you've already done this week's review."}</p>
      <label class="fld"><span>Time</span><input id="rm-t" type="time" value="${esc(def)}"></label>
      ${navHTML(!!r[key])}`);
    $('#rm-save').onclick = () => {
      const t = $('#rm-t').value;
      if (!t) return toast('Pick a time');
      r[key] = t;
      saved(null);
    };
    if (r[key]) $('#rm-off').onclick = () => { r[key] = ''; saved(null, 'off'); };
  }
  function editModal(rid) {
    if (rid === 'ci' || rid === 'rv') return timeModal(rid);
    const m = /^([hc]):(.+)$/.exec(rid || ''), h = m && A.H(m[2]);
    if (!h) return;
    if (m[1] === 'c') clockModal(h); else if (h.kind === 'sleep') sleepModal(h); else habitModal(h);
  }
  const showCard = () => setTimeout(() => { const c = $('#remcard'); if (c) c.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 60);

  A.addActs({
    remToggle: () => {
      if (!isOn()) return enable().then(ok => { if (ok && A.view !== 'more') { A.go('more'); showCard(); } });
      A.confirmModal('Turn off reminders?', '<p>This phone stops getting reminders. Your reminder times are kept, so you can turn them back on any time.</p>', 'Turn off', () => disable());
    },
    remTest: () => sendTest(),
    remEdit: el => editModal(el.dataset.r),
    remStart: () => {
      R().seen = true;
      A.save();
      enable().then(ok => { if (ok) { A.go('more'); showCard(); } else A.render(); });
    },
    remLater: () => { R().seen = true; A.save(); A.render(); }
  });

  /* ---------- keeping the server up to date ---------- */
  A.onSave(() => { if (isOn()) soon(); });
  A.onBoot(() => { if (isOn()) soon(1000); });
  A.onReset(() => { if (isOn()) disable(true); });
  A.onStore(k => { if (k === 'push' && A.view === 'more' && !A.modalOpen() && !A.isTyping()) A.render(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && isOn()) soon(500); });
  setInterval(() => { if (isOn() && !document.hidden) sync(); }, 10 * 6e4);

  /* ---------- opening the app from a notification ---------- */
  A.onDo(want => {
    if (want === 'today') A.go('today');
    else if (want === 'review') A.run('reviewStart');
    else if (want === 'reminders') { A.go('more'); showCard(); }
    else if (want === 'checkin') {
      A.go('today');
      setTimeout(() => {
        const lbl = Array.from(document.querySelectorAll('.card .lbl')).find(n => /Daily check-in/.test(n.textContent));
        if (lbl) lbl.closest('.card').scrollIntoView({ block: 'center', behavior: 'smooth' });
      }, 60);
    }
  });
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', e => {
      const d = e.data;
      if (d && d.type === 'stepwise-open' && typeof d.url === 'string') A.openLink(d.url);
    });
  }

  A.remind = { plan, sync, isOn, supported };
})();
