/* Stepwise service worker: makes the app work offline, and shows reminders.
   Network first (so updates show up), falling back to the cache when offline or slow. */
const CACHE = 'stepwise-v31';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './store.js',
  './icons.js',
  './limits.js',
  './app.js',
  './journal.js',
  './grow.js',
  './recipe-math.js',
  './recipes.js',
  './life.js',
  './insights.js',
  './weight.js',
  './harddays.js',
  './progress.js',
  './reviews.js',
  './sleep.js',
  './run.js',
  './planner.js',
  './juststart.js',
  './points.js',
  './values.js',
  './reminders.js',
  './backup-crypto.js',
  './backup.js',
  './content/anger.json',
  './content/journal.json',
  './content/mind.json',
  './content/eating.json',
  './content/money.json',
  './content/communication.json',
  './content/assertive.json',
  './content/philosophy.json',
  './content/sleep.json',
  './content/stress.json',
  './content/focus.json',
  './content/relationships.json',
  './content/run.json',
  './content/recipes.json',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-192.png',
  './icons/icon-maskable-512.png',
  './icons/icon-monochrome-512.png',
  './icons/apple-touch-icon.png',
  './icons/sc-log.png',
  './icons/sc-sos.png',
  './icons/sc-journal.png',
  './icons/badge.png'
];

// All or nothing: if any file can't be fetched the update stops here, the old version keeps its full offline copy,
// and the browser tries again later. 'reload' skips the browser's own cache, which GitHub Pages lets keep a file for
// 10 minutes, so the new copy never gets files from the version before.
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await Promise.race([
        fetch(req, { cache: 'no-cache' }), // always asks the server if the file changed
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 4000))
      ]);
      // Pages opened with ?do=... (home-screen shortcuts) are the same page, so only the plain URL is cached.
      if (res && res.ok && !new URL(req.url).search) cache.put(req, res.clone());
      return res;
    } catch (err) {
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      if (req.mode === 'navigate') {
        const shell = await cache.match('./index.html');
        if (shell) return shell;
      }
      return Response.error();
    }
  })());
});

/* ---------- reminders (see reminders.js and server/) ----------
   A push message carries only which reminder it is and when it was due, like { r: 'h:abc123', at: 1765... }.
   A habit reminded several times a day has one reminder per time, like 'h:abc123@540' (9:00, in minutes).
   The words come from the data on this phone, read here from IndexedDB. */
const partsOf = rid => /^([hc]):([^@]+)(?:@\d+)?$/.exec(String(rid || ''));
function openDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('stepwise');
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
      if (!d.objectStoreNames.contains('snaps')) d.createObjectStore('snaps', { keyPath: 'id' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
// Reads a key. With fn, changes it in the same transaction: fn returns 'changed' to save, anything else to leave it.
// init is what fn gets when the key isn't there yet (without it, fn isn't called).
async function kv(key, fn, init) {
  const db = await openDB();
  try {
    return await new Promise((res, rej) => {
      const t = db.transaction('kv', fn ? 'readwrite' : 'readonly'), st = t.objectStore('kv');
      let out = null;
      const g = st.get(key);
      g.onsuccess = () => {
        const v = g.result === undefined || g.result === null ? (init === undefined ? null : init) : g.result;
        if (!fn) { out = v; return; }
        out = v == null ? 'none' : fn(v);
        if (out === 'changed') st.put(v, key);
      };
      t.oncomplete = () => res(out);
      t.onerror = t.onabort = () => rej(t.error);
    });
  } finally { db.close(); }
}
function told(key) {
  // The same channel store.js listens on, so an open Stepwise tab reloads the change.
  try { const c = new BroadcastChannel('stepwise-store'); c.postMessage({ k: key }); c.close(); } catch (e) { /* ignore */ }
}
const pad2 = n => String(n).padStart(2, '0');
const resetHour = S => (S && isFinite(S.resetHour) ? S.resetHour : 4);
const dayKeyOf = (ts, rh) => { const d = new Date(ts - rh * 36e5); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
const addDay = (k, n) => { const d = new Date(k + 'T12:00'); d.setDate(d.getDate() + n); return dayKeyOf(d.getTime(), 0); };
const weekdayOf = k => new Date(k + 'T12:00').toLocaleDateString([], { weekday: 'long' });
// The day a reminder is about: the day it was due, even when it arrives or is tapped later.
const dayOfNote = (S, at) => { const now = dayKeyOf(Date.now(), resetHour(S)), d = at > 0 ? dayKeyOf(at, resetHour(S)) : now; return d < now ? d : now; };
// What habit h needs in a day. Unknown (0) until the app has passed it on.
const goalOf = (h, P) => (P && P.goals && Number(P.goals[h.id])) || (h.type === 'check' ? 1 : 0);
// Days of this week habit h met its goal, against how many it needs. Not for a habit in a week plan.
function weekMet(h, P, k) {
  const per = P && P.weeks && Number(P.weeks[h.id]), goal = goalOf(h, P);
  if (!per || !goal) return '';
  const mon = addDay(k, -((new Date(k + 'T12:00').getDay() + 6) % 7));
  let n = 0;
  for (let i = 0; i < 7; i++) if (Number(h.days && h.days[addDay(mon, i)]) >= goal) n++;
  return n >= per ? addDay(mon, 6) : '';
}
// The last day habit h's reminders can be skipped now, or '' (the same rules as plan() in reminders.js).
function doneUntil(h, P, k) {
  const v = Number(h.days && h.days[k]) || 0, open = P.open && P.open[h.id];
  if (Array.isArray(open)) { const next = open.find(d => d > k); return v > 0 ? (next ? addDay(next, -1) : k) : ''; }
  const goal = goalOf(h, P);
  return weekMet(h, P, k) || (goal && v >= goal ? k : '');
}
// Every reminder this phone showed, for the Recent reminders list (reminders.js). Newest last.
const remember = (rid, at, ok) => kv('remlog', v => {
  v.list = (Array.isArray(v.list) ? v.list : []).concat({ r: rid, at, ts: Date.now(), ok }).slice(-150);
  return 'changed';
}, { since: Date.now(), list: [] }).then(() => told('remlog'));
const CI_FRESH = 4 * 36e5; // a check-in from the last 4 hours counts as this evening's (the same rule as reminders.js)
const clockText = ts => new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const habitOf = (S, id) => (S && Array.isArray(S.habits) ? S.habits.find(x => x && x.id === id && !x.archived) : null);
// Sleep schedule (sleep.js): the night you're in. Before noon it's still last night, by the calendar.
const nightOf = ts => { const d = new Date(ts); if (d.getHours() < 12) d.setDate(d.getDate() - 1); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
function windDownText(S) {
  const p = S && S.grow && S.grow.plans && S.grow.plans['wind-down'], a = p && p.ans;
  const steps = a && Array.isArray(a.steps) ? a.steps.map(x => String(x).trim()).filter(Boolean).slice(0, 3) : [];
  return steps.length ? `Your wind-down: ${steps.join(', ')}.` : 'Start winding down.';
}

function reminderNote(rid, S, P, at) {
  const now = dayKeyOf(Date.now(), resetHour(S)), k = dayOfNote(S, at), late = k < now, later = { action: 'later', title: 'Later' };
  if (rid === 'test') return { title: 'Reminders are working', body: "You'll get reminders like this one, even when Stepwise is closed.", url: './?do=reminders' };
  if (rid === 'ci') {
    const c = S && S.checkins && S.checkins[now];
    if (c && c.mood && c.at && Date.now() - c.at < CI_FRESH) return { title: '🌙 Evening check-in', body: "You've already checked in this evening. Nice.", url: './' };
    return c && c.mood ? { title: '🌙 Evening check-in', body: 'How did the rest of today go? Update your check-in if anything changed.', url: './?do=checkin', actions: [later] }
      : { title: '🌙 Evening check-in', body: 'How did today go? Ten seconds to log your mood.', url: './?do=checkin', actions: [later] };
  }
  if (rid === 'rv') return { title: '🗓️ Weekly review', body: 'Five minutes to look back at your week and set up the next one.', url: './?do=review', actions: [later] };
  const m = partsOf(rid), h = m && habitOf(S, m[2]);
  if (!h) return { title: 'Stepwise', body: 'Time to check in on your habits.', url: './' };
  const icon = h.icon ? h.icon + ' ' : '', name = String(h.name || 'Habit');
  if (m[1] === 'c') {
    if (h.days && h.days[k]) return { title: `${icon}${name}`, body: late ? `You clocked out on ${weekdayOf(k)} ✓` : "You've already clocked out today ✓", url: './' };
    const lead = h.remind && h.remind.lead > 0 ? h.remind.lead : 0;
    // Minutes left until the stop time. A reminder that arrives late has fewer, or none.
    const stop = at + lead * 6e4, left = Math.min(lead, Math.ceil((stop - Date.now()) / 6e4));
    return {
      title: `${icon}Time to wrap up`,
      body: at && left > 0 ? `Clock out by ${clockText(stop)}. ${left} ${left === 1 ? 'minute' : 'minutes'} to go.`
        : at && left < -5 ? `Your stop time was ${clockText(stop)}. Clock out and enjoy the rest of your day.`
          : "It's your stop time. Clock out and enjoy the rest of your day.",
      url: './?do=today', actions: [{ action: 'clockout', title: 'Clock out' }, later]
    };
  }
  const url = `./?do=habit&h=${encodeURIComponent(h.id)}`;
  if (h.kind === 'sleep') {
    const e = h.days && h.days[nightOf(Date.now())];
    if (e && isFinite(e.bed)) return { title: icon + name, body: "You're already in bed. Sleep well.", url };
    const lead = h.remind && h.remind.lead > 0 ? h.remind.lead : 30;
    return { title: `${icon}Time to wind down`, body: `${at ? `Bedtime ${at + lead * 6e4 < Date.now() ? 'was' : 'is'} ${clockText(at + lead * 6e4)}. ` : ''}${windDownText(S)}`, url, actions: [{ action: 'bed', title: 'Going to bed' }, later] };
  }
  if (h.kind !== 'build') return { title: icon + name, body: 'Time to check in on your habits.', url };
  const v = Number(h.days && h.days[k]) || 0, goal = P && P.goals ? Number(P.goals[h.id]) || 0 : 0, check = h.type === 'check';
  if (check ? v >= 1 : goal && v >= goal) return { title: icon + name, body: late ? `Done on ${weekdayOf(k)} ✓ Nice work.` : 'Done for today ✓ Nice work.', url };
  if (weekMet(h, P, k)) return { title: icon + name, body: "You've met your goal for this week ✓ Nice work.", url };
  const plan = Array.isArray(S.ifThen) ? S.ifThen.find(x => x && x.h === h.id && x.when && x.action) : null;
  // In a week plan, the next step written last time (planner.js keeps it in S.planner.next).
  const nx = S.planner && S.planner.on && S.planner.next && S.planner.next[h.id];
  const step = nx && typeof nx === 'object' ? (nx.text ? `Next step${nx.part ? ` (${nx.part})` : ''}: ${String(nx.text).replace(/[.!?]?$/, '.')}` : nx.part ? `Next up: ${String(nx.part).replace(/[.!?]?$/, '.')}` : '') : '';
  const tip = step || (plan ? `${plan.when}, ${plan.action}.` : '');
  const units = n => (h.type === 'min' ? 'min' : (n === 1 ? h.unit || h.units : h.units) || '');
  let body;
  if (late) body = check ? `Did you do it on ${weekdayOf(k)}? Tap Done if you did.` : `${v ? `${v}${goal ? ` of ${goal}` : ''} ${units(goal || v)} logged` : 'Nothing logged'} on ${weekdayOf(k)}. Did you do any more?`;
  else if (check) body = tip || `Time for ${name.toLowerCase()}. Tap Done when you have.`;
  else body = (v ? `${v}${goal ? ` of ${goal}` : ''} ${units(goal || v)} so far today.` : `Nothing logged yet today.${goal ? ` Goal: ${goal} ${units(goal)}.` : ''}`) + (tip ? ` ${tip}` : '');
  const q = Math.max(1, Math.round(Number(h.quick) || 1));
  const log = check ? { action: 'done', title: 'Done ✓' } : { action: 'add', title: h.type === 'min' ? `Log ${q} min` : `+${q} ${units(q)}`.trim() };
  return { title: icon + name, body, url, actions: [log, later] };
}

async function showReminder(msg) {
  const rid = String(msg.r || ''), at = Number(msg.at) || 0;
  let S = null, P = null, n;
  try { S = await kv('state'); P = await kv('push'); } catch (e) { /* show a plain one below */ }
  try { n = reminderNote(rid, S, P, at); } catch (e) { n = { title: 'Stepwise', body: 'Time to check in on your habits.', url: './' }; }
  let err = null;
  try {
    await self.registration.showNotification(n.title, {
      // One notification per habit: the next reminder for the same one takes its place instead of piling up.
      body: n.body, tag: rid.replace(/@\d+$/, '') || 'stepwise', renotify: true, timestamp: at || Date.now(),
      icon: './icons/icon-192.png', badge: './icons/badge.png',
      actions: n.actions || [], data: { r: rid, at, url: n.url || './' }
    });
  } catch (e) { err = e; }
  if (rid) { try { await remember(rid, at, !err); } catch (e) { /* the list is only for checking */ } }
  if (err) throw err;
}
self.addEventListener('push', e => {
  let msg = {};
  try { msg = (e.data && e.data.json()) || {}; } catch (err) { msg = {}; }
  // Every push has to show a notification, or the browser shows its own generic one instead.
  e.waitUntil(showReminder(msg));
});

// "Done", "+1" or "Clock out" from the notification: log it without opening the app.
// It goes on the day the reminder was for. A reminder can sit there until the next morning.
async function logFromNote(rid, action, at) {
  const m = partsOf(rid);
  if (!m) return false;
  const now = Date.now();
  const out = await kv('state', S => {
    const h = habitOf(S, m[2]);
    if (!h || !h.days || typeof h.days !== 'object') return 'none';
    const k = dayOfNote(S, at);
    if (action === 'clockout') {
      // The next day, nobody knows when you stopped: the app opens so you can say.
      if (h.kind !== 'clock' || k !== dayKeyOf(now, resetHour(S))) return 'none';
      if (h.days[k]) return 'same';
      h.days[k] = { out: now };
      return 'changed';
    }
    if (action === 'bed') {
      // Going to bed: logs bedtime for tonight, keeping anything already logged for that night.
      if (h.kind !== 'sleep' || (at > 0 && (nightOf(at) !== nightOf(now) || now - at > 6 * 36e5))) return 'none'; // tapped the next morning: nobody knows when
      const nk = nightOf(now), e = h.days[nk] && typeof h.days[nk] === 'object' ? h.days[nk] : null;
      if (e && isFinite(e.bed)) return 'same';
      h.days[nk] = Object.assign({}, e || {}, { bed: now });
      return 'changed';
    }
    if (h.kind !== 'build') return 'none';
    if (action === 'done') {
      if (Number(h.days[k]) >= 1) return 'same';
      h.days[k] = 1;
      return 'changed';
    }
    h.days[k] = (Number(h.days[k]) || 0) + Math.max(1, Math.round(Number(h.quick) || 1));
    return 'changed';
  });
  if (out === 'changed') { told('state'); try { await tellDone(m[2]); } catch (e) { /* offline: the app sends it when it opens */ } }
  return out === 'changed' || out === 'same';
}
// The app may stay closed for days, so the reminder server hears from here that habit id is done for now.
async function tellDone(id) {
  const S = await kv('state'), P = await kv('push'), h = habitOf(S, id);
  if (!h || h.kind !== 'build' || !P || !P.id || !P.server || !P.sent) return;
  const until = doneUntil(h, P, dayKeyOf(Date.now(), resetHour(S)));
  const [rems, was, tz, rh, endpoint] = JSON.parse(P.sent);
  if (!until || !Array.isArray(rems)) return;
  const done = Object.assign({}, was);
  rems.forEach(r => { const m = partsOf(r.r); if (m && m[2] === id && !(done[r.r] > until)) done[r.r] = until; });
  if (JSON.stringify(done) === JSON.stringify(was || {})) return;
  const res = await fetch(P.server + '/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: P.id, token: P.token, tz, rh, rems, done }) });
  // If the app sent something else in the meantime, forget what was sent, so it sends the newest again.
  if (res.ok && await kv('push', p => { p.sent = p.sent === P.sent ? JSON.stringify([rems, done, tz, rh, endpoint]) : ''; return 'changed'; }) === 'changed') told('push');
}
async function snooze(rid) {
  const P = await kv('push');
  if (!P || !P.id || !P.server || !rid || rid === 'test') return;
  const min = /^[hc]:/.test(rid) ? 10 : 30;
  try {
    await fetch(P.server + '/snooze', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: P.id, token: P.token, r: rid, min }) });
  } catch (e) { /* offline: nothing more to do */ }
}
async function openApp(url) {
  const target = new URL(url || './', self.registration.scope).href;
  const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const w = wins.find(c => c.url.startsWith(self.registration.scope));
  if (w) {
    try { await w.focus(); } catch (e) { /* ignore */ }
    w.postMessage({ type: 'stepwise-open', url: target });
    return;
  }
  if (self.clients.openWindow) await self.clients.openWindow(target);
}
self.addEventListener('notificationclick', e => {
  const n = e.notification, d = n.data || {};
  n.close();
  e.waitUntil((async () => {
    if (e.action === 'later') return snooze(d.r);
    if (['done', 'add', 'clockout', 'bed'].includes(e.action)) {
      try { if (await logFromNote(d.r, e.action, Number(d.at) || 0)) return; } catch (err) { /* open the app instead */ }
      const m = partsOf(d.r);
      if (m) return openApp(`./?do=habit&h=${encodeURIComponent(m[2])}`);
    }
    return openApp(d.url);
  })());
});

// The browser can swap the push address. Tell the server the new one.
self.addEventListener('pushsubscriptionchange', e => {
  e.waitUntil((async () => {
    const P = await kv('push');
    if (!P || !P.id || !P.server) return;
    let sub = e.newSubscription;
    if (!sub) {
      const t = String(P.key || '').replace(/-/g, '+').replace(/_/g, '/');
      const key = Uint8Array.from(atob(t + '==='.slice((t.length + 3) % 4)), c => c.charCodeAt(0));
      sub = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    }
    const res = await fetch(P.server + '/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: P.id, token: P.token, sub: sub.toJSON() }) });
    if (res.ok && await kv('push', p => { p.endpoint = sub.endpoint; return 'changed'; }) === 'changed') told('push');
  })().catch(() => {}));
});
