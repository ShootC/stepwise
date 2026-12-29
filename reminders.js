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
  // Good habits: how often "Every few hours" can be, in minutes, and the most reminders a day for one habit.
  const EVERY = [[60, 'hour'], [90, '1½ hours'], [120, '2 hours'], [180, '3 hours'], [240, '4 hours'], [360, '6 hours']];
  const MAX_TIMES = 24;
  const CI_FRESH = 240; // minutes: a check-in this close to the evening reminder, or after it, means it can be skipped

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
  /* A habit's reminder is h.remind = { t, days }, plus one of these for several a day:
     times: ['09:00', '13:00', ...], or every: { m: 180, from: '09:00', to: '21:00' } (every 180 minutes between the two).
     t is always the first time. */
  const isTime = t => /^\d{1,2}:\d{2}$/.test(t || '');
  function timesOf(r) {
    if (!r) return [];
    let ts = [];
    const ev = r.every;
    if (ev && EVERY.some(([m]) => m === ev.m) && isTime(ev.from) && isTime(ev.to)) {
      for (let m = A.hm(ev.from); m <= A.hm(ev.to); m += ev.m) ts.push(m);
    } else ts = (Array.isArray(r.times) && r.times.length ? r.times : [r.t]).filter(isTime).map(A.hm);
    return Array.from(new Set(ts)).sort((a, b) => a - b).slice(0, MAX_TIMES);
  }
  // True when today's check-in was made this evening. One from the morning doesn't cancel the evening reminder.
  function checkedIn(k, t) {
    const c = A.S.checkins[k], rh = A.S.resetHour;
    if (!c || !c.mood || !c.at) return false;
    const d = new Date(c.at - rh * 36e5);
    return d.getHours() * 60 + d.getMinutes() >= wrap(A.hm(t) - rh * 60) - CI_FRESH;
  }
  // Reminders the server should know about, and which ones are already done (skip until the end of that day).
  function plan() {
    const S = A.S, r = R(), k = today(), weekEnd = addDays(weekStart(k), 6), rems = [], done = {}, goals = {}, weeks = {}, open = {};
    if (r.checkin) {
      rems.push({ r: 'ci', t: A.hm(r.checkin), d: 127 });
      if (checkedIn(k, r.checkin)) done.ci = k;
    }
    if (r.review) {
      rems.push({ r: 'rv', t: A.hm(r.review), d: 1 });
      if ((S.reviews || []).some(x => x && x.ws === weekStart(k))) done.rv = weekEnd;
    }
    for (const h of A.active()) {
      if (!h.remind) continue;
      if (h.kind === 'build') {
        const g = A.goalFor(h, k), d = mask(h.remind.days), ts = timesOf(h.remind);
        if (!g || !d || !ts.length) continue;
        // For sw.js: what finishes the day, and the week or the week plan's next block, when it's logged from a reminder.
        goals[h.id] = g.goal;
        const own = !!(A.planner && A.planner.owns(h));
        if (own) open[h.id] = A.planner.openDays(h, k); else if (g.perWeek < 7) weeks[h.id] = g.perWeek;
        // In a week plan (planner.js), only on days with a block still to do.
        const until = own ? A.planner.skipUntil(h, k) : g.perWeek < 7 && A.weekInfo(h, k).on ? weekEnd : A.hitOn(h, k) ? k : '';
        ts.forEach(t => {
          // One a day keeps the plain id. Several have the time in it, so changing one leaves the others alone.
          const rid = 'h:' + h.id + (ts.length > 1 ? '@' + t : '');
          rems.push({ r: rid, t, d });
          if (until) done[rid] = until;
        });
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
    return { rems: rems.slice(0, 100), done, goals, weeks, open };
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
    startLog();
  }
  // Reminders this phone showed are kept under 'remlog' (sw.js adds them). since is when it started keeping track.
  function startLog() { if (!A.db.get('remlog')) A.db.set('remlog', { since: Date.now(), list: [] }); }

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
    const known = r => JSON.stringify([r.goals || {}, r.weeks || {}, r.open || {}]);
    if (known(p) !== known(r0)) await put({ goals: p.goals, weeks: p.weeks, open: p.open });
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
  const everyText = m => (EVERY.find(([v]) => v === m) || EVERY[3])[1];
  function habitWhen(h) {
    const r = h.remind, ts = timesOf(r), t = ts.map(m => A.fmtMin(m));
    if (!ts.length) return 'Off';
    const days = (r.days || []).length === 7 ? '' : ` · ${daysText(r.days)}`;
    if (r.every && ts.length > 1) return `Every ${everyText(r.every.m)}, ${t[0]} to ${t[t.length - 1]}${days}`;
    if (ts.length > 3) return `${ts.length} times a day, ${t[0]} to ${t[t.length - 1]}${days}`;
    if (ts.length > 1) return `${t.slice(0, -1).join(', ')} and ${t[t.length - 1]}${days}`;
    return `${t[0]}, ${daysText(r.days)}`;
  }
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
        <div class="row-btns" style="justify-content:flex-start"><button class="ghost sm" data-act="remTest">Send a test</button><button class="ghost sm" data-act="remLog">Recent reminders</button></div>`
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
  const hhmm = m => `${A.pad(Math.floor(m / 60))}:${A.pad(m % 60)}`;
  function habitModal(h) {
    const cur = h.remind && timesOf(h.remind).length ? h.remind : null, g = A.goalFor(h, today());
    // Something you do many times a day, like glasses of water, starts on "Every few hours".
    let mode = cur ? (cur.every ? 'every' : 'set') : h.type === 'count' && g && g.goal >= 4 ? 'every' : 'set';
    let days = (cur && cur.days ? cur.days : ALL_DAYS).slice();
    let times = cur && !cur.every ? timesOf(cur).map(hhmm) : ['19:00'];
    const ev = Object.assign({ m: 180, from: '09:00', to: '21:00' }, cur && cur.every);
    const draft = () => (mode === 'every' ? { every: ev } : { times });
    const preview = () => {
      const ts = timesOf(draft());
      return ts.length ? `${ts.length === 1 ? '1 reminder' : `${ts.length} reminders`} a day: ${ts.map(t => A.fmtMin(t)).join(', ')}` : 'Until needs to be later than From.';
    };
    const whenHTML = () => (mode === 'every'
      ? `<label class="fld"><span>Remind me every</span><select id="rm-m">${EVERY.map(([v, l]) => `<option value="${v}"${v === ev.m ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
        <div class="grid2"><label class="fld"><span>From</span><input id="rm-from" type="time" value="${esc(ev.from)}"></label><label class="fld"><span>Until</span><input id="rm-to" type="time" value="${esc(ev.to)}"></label></div>
        <p class="small muted" id="rm-prev" aria-live="polite">${esc(preview())}</p>`
      : `<div class="fld"><span>${times.length > 1 ? 'Times' : 'Time'}</span>${times.map((t, i) => `<div class="rmtime"><input type="time" data-i="${i}" value="${esc(t)}" aria-label="${times.length > 1 ? `Time ${i + 1}` : 'Time'}">${times.length > 1 ? `<button type="button" class="x" data-del="${i}" aria-label="Remove time ${i + 1}">✕</button>` : ''}</div>`).join('')}
        ${times.length < MAX_TIMES ? '<button type="button" class="ghost sm" id="rm-add">Add another time</button>' : ''}</div>`);
    A.modal(`<h2>${A.glyph(h.icon)} ${esc(h.name)} reminders</h2>
      <div class="seg" id="rm-mode">${[['set', 'At set times'], ['every', 'Every few hours']].map(([v, l]) => `<button type="button" class="${v === mode ? 'on' : ''}" data-v="${v}" aria-pressed="${v === mode}">${l}</button>`).join('')}</div>
      <div id="rm-when">${whenHTML()}</div>
      <div class="fld"><span>Days</span><div class="daypick" id="rm-days">${A.WD.map(([v, l]) => `<button type="button" class="${days.includes(v) ? 'on' : ''}" data-v="${v}" aria-label="${A.WDN[v]}" aria-pressed="${days.includes(v)}">${l}</button>`).join('')}</div></div>
      <p class="muted small">They stop for the day once you've ${h.type === 'check' ? 'done it' : 'reached your goal'}${g && g.perWeek < 7 ? ', and for the week once you hit your weekly goal' : ''}.</p>
      ${navHTML(!!h.remind)}`);
    const box = $('#rm-when'), draw = () => { box.innerHTML = whenHTML(); };
    $('#rm-mode').onclick = e => {
      const b = e.target.closest('button');
      if (!b || b.dataset.v === mode) return;
      mode = b.dataset.v;
      document.querySelectorAll('#rm-mode button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
      draw();
    };
    box.oninput = e => {
      const i = e.target, v = i.value;
      if (i.dataset.i != null) times[+i.dataset.i] = v;
      else if (i.id === 'rm-m') ev.m = +v;
      else if (i.id === 'rm-from') ev.from = v;
      else if (i.id === 'rm-to') ev.to = v;
      const p = $('#rm-prev');
      if (p) p.textContent = preview();
    };
    box.onclick = e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.id === 'rm-add') {
        // The next one starts 3 hours after the latest, or before the earliest when the day is full.
        const ts = timesOf({ times }), last = ts[ts.length - 1], first = ts[0];
        times.push(!ts.length ? '09:00' : hhmm(last + 180 < 1440 ? last + 180 : Math.max(0, first - 180)));
        draw();
        const n = box.querySelectorAll('input');
        n[n.length - 1].focus();
      } else if (b.dataset.del != null) { times.splice(+b.dataset.del, 1); draw(); }
    };
    $('#rm-days').onclick = e => {
      const b = e.target.closest('button');
      if (!b) return;
      const v = +b.dataset.v;
      days = days.includes(v) ? days.filter(x => x !== v) : days.concat(v);
      b.classList.toggle('on', days.includes(v));
      b.setAttribute('aria-pressed', String(days.includes(v)));
    };
    $('#rm-save').onclick = () => {
      if (mode === 'set' && times.some(t => !isTime(t))) return toast(times.length > 1 ? 'Fill in every time, or remove the empty one' : 'Pick a time');
      const ts = timesOf(draft());
      if (!ts.length) return toast(isTime(ev.from) && isTime(ev.to) ? 'Until needs to be later than From' : 'Pick both times');
      if (!days.length) return toast('Pick at least one day');
      h.remind = { t: hhmm(ts[0]), days: days.sort((x, y) => x - y) };
      if (mode === 'every') h.remind.every = { m: ev.m, from: ev.from, to: ev.to };
      else if (ts.length > 1) h.remind.times = ts.map(hhmm);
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
      <p class="muted small">${rid === 'ci' ? 'A daily nudge to log your mood. Skipped if you checked in during the 4 hours before it.' : "Every Sunday. Skipped if you've already done this week's review."}</p>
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
  /* ---------- recent reminders: what the server did with each one, and whether this phone showed it ---------- */
  const HOLD = 2 * 36e5; // the server and the push service keep trying for 2 hours
  let logv = null; // while the list is open: { rows: from the server, err, all: show 7 days, not just 2 }
  function nameOf(rid) {
    if (rid === 'test') return ['🔔', 'Test'];
    if (rid === 'ci') return ['🌙', 'Evening check-in'];
    if (rid === 'rv') return ['🗓️', 'Weekly review'];
    const m = /^([hc]):([^@]+)/.exec(rid), h = m && A.H(m[2]);
    if (!h) return ['🔔', 'A removed habit'];
    return [h.icon, m[1] === 'c' ? `${h.name}: clock out` : h.kind === 'sleep' ? 'Time to wind down' : h.name];
  }
  // Both lists as one, newest first, for the last 7 days: { r, at, s (from the server), shown, ok }.
  function recent() {
    const by = new Map(), key = x => x.r + '|' + x.at, L = A.db.get('remlog');
    ((logv && logv.rows) || []).forEach(x => by.set(key(x), { r: x.r, at: x.at, s: x.s }));
    ((L && L.list) || []).forEach(x => {
      const o = by.get(key(x)) || { r: x.r, at: x.at || x.ts };
      if (!o.shown || (!o.ok && x.ok)) { o.shown = x.ts; o.ok = x.ok; }
      by.set(key(x), o);
    });
    return Array.from(by.values()).filter(x => x.at > Date.now() - 7 * 864e5).sort((a, b) => b.at - a.at);
  }
  // [tag, its colour, what happened]
  function fate(o) {
    const now = Date.now(), L = A.db.get('remlog'), since = (L && L.since) || now;
    if (o.shown) {
      if (!o.ok) return ['Blocked', 'bad', "Your phone didn't allow it"];
      const late = Math.round((o.shown - o.at) / 6e4);
      return late >= 5 ? ['Late', '', `Arrived at ${A.fmtTime(o.shown)}`] : ['Shown', 'good', ''];
    }
    if (o.s === 'done') return ['Skipped', '', 'Already done'];
    if (o.s === 'late') return ['Missed', 'bad', 'The reminder server had a problem'];
    if (o.s === 'fail') return ['Not sent', 'bad', "It couldn't be sent"];
    if (o.s === 'try') return o.at > now ? ['Coming up', '', ''] : ['Trying', '', 'Not sent yet. Trying again soon'];
    if (o.at < since) return ['Sent', '', ''];
    return now - o.at < HOLD ? ['Sent', '', "Hasn't reached this phone yet"] : ['Not shown', 'bad', 'Sent, but it never reached this phone'];
  }
  function dayLabel(ts) {
    const d = new Date(ts), n = new Date(), y = new Date(n.getFullYear(), n.getMonth(), n.getDate() - 1);
    if (d.toDateString() === n.toDateString()) return 'Today';
    if (d.toDateString() === y.toDateString()) return 'Yesterday';
    return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  }
  const helpHTML = () => (A.isIOS()
    ? '<p><b>Shown, but you missed it:</b> in Settings, Notifications, Stepwise, turn on sounds and the lock screen. Check that a Focus or Sleep mode is not hiding it.</p><p><b>Not shown:</b> turn reminders off and on again, then send a test.</p>'
    : "<p><b>Shown, but you missed it:</b> your phone kept it quiet. In your phone's settings, turn on sound for Stepwise notifications, and check Do Not Disturb and Bedtime mode.</p><p><b>Late or not shown:</b> your phone may be holding them back to save battery. In Settings, Apps, Chrome, Battery, pick Unrestricted. On a Samsung phone, also take Chrome off the Sleeping apps list.</p>")
    + "<p><b>Skipped:</b> you'd already done it. For the evening check-in, that means within the 4 hours before it. For a habit in your week plan, it also means nothing was left to do for it that day.</p>";
  function logHTML() {
    const list = recent(), out = [], n = new Date(), from = new Date(n.getFullYear(), n.getMonth(), n.getDate() - 1).getTime();
    const some = logv && logv.all ? list : list.filter(o => o.at >= from);
    let day = '';
    some.forEach(o => {
      const d = dayLabel(o.at), [ic, name] = nameOf(o.r), [tag, cls, note] = fate(o);
      if (d !== day) { if (day) out.push('</div>'); out.push(`<div class="lbl" style="margin-top:16px">${esc(d)}</div><div class="dlist">`); day = d; }
      out.push(`<div class="hrow">${A.ico(ic)}<span class="grow"><b>${esc(name)}</b><small>${esc(A.fmtTime(o.at))}${note ? ` · ${esc(note)}` : ''}</small></span><span class="tag${cls ? ' ' + cls : ''}">${esc(tag)}</span></div>`);
    });
    if (day) out.push('</div>');
    const empty = logv && logv.rows === null && !logv.err ? 'Loading…' : 'Nothing yet. Reminders show here once they come due.';
    return `<h2>Recent reminders</h2>
      <p class="muted small" style="margin-bottom:0">What came due, and whether it reached this phone.</p>
      ${logv && logv.err ? "<p class=\"small warnc\">Couldn't reach the reminder server, so this only lists what arrived here.</p>" : ''}
      ${out.join('') || (list.length ? '<p class="small">Nothing since yesterday.</p>' : `<p class="small">${empty}</p>`)}
      ${list.length > some.length ? '<button class="link small" style="margin-top:12px" data-act="remLogAll">Show the last 7 days</button>' : ''}
      <div class="lbl" style="margin-top:18px">Test it with your phone locked</div>
      <p class="small" style="margin-top:0">Pick a time, lock your phone and leave it alone. The test shows up in this list.</p>
      <div class="row-btns" style="justify-content:flex-start;margin-top:0"><button class="ghost sm" data-act="remTestIn" data-m="2">In 2 minutes</button><button class="ghost sm" data-act="remTestIn" data-m="60">In 1 hour</button></div>
      <details class="learn" style="margin-top:14px"><summary>Not getting them?</summary>${helpHTML()}</details>
      <div class="setup-nav"><button class="ghost" data-act="closeModal">Close</button></div>`;
  }
  function drawLog() {
    const el = document.querySelector('#modal-root .sheet.remlog');
    if (!el || !logv) return;
    const open = !!el.querySelector('details[open]'), y = el.scrollTop;
    el.innerHTML = logHTML();
    if (open) el.querySelector('details').open = true;
    el.scrollTop = y;
  }
  async function loadLog() {
    const r0 = rec(), v = logv;
    if (!r0 || !v) return;
    try {
      const res = await api('/log', { id: r0.id, token: r0.token }, r0.server);
      if (res.status !== 200 || !Array.isArray(res.data.log)) throw new Error('log ' + res.status);
      v.rows = res.data.log; v.err = false;
    } catch (e) { v.err = true; }
    if (logv === v) drawLog();
  }
  function openLog() {
    logv = { rows: null, err: false, all: false };
    A.modal(logHTML());
    $('#modal-root .sheet').classList.add('remlog');
    loadLog();
  }
  async function testLater(m) {
    const r0 = rec();
    if (!r0) return;
    try {
      const res = await api('/test', { id: r0.id, token: r0.token, in: m }, r0.server);
      if (res.status === 429) return toast('Wait a few seconds and try again');
      if (res.status !== 200 || !res.data.ok) throw new Error('test ' + res.status);
      toast(`Test set for ${A.fmtTime(res.data.at)}. Lock your phone now.`);
      loadLog();
    } catch (e) { toast("Couldn't reach the reminder server. Check your connection."); }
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
    remLog: () => openLog(),
    remLogAll: () => { if (logv) { logv.all = true; drawLog(); } },
    remTestIn: el => testLater(+el.dataset.m),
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
  A.onBoot(() => { if (isOn()) { startLog(); soon(1000); } });
  A.onReset(() => { A.db.del('remlog'); if (isOn()) disable(true); });
  A.onStore(k => { if (k === 'remlog') drawLog(); });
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
      // Already checked in earlier today: open it again, to update it for the rest of the day.
      if ((A.S.checkins[today()] || {}).mood) A.run('ciEdit');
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
