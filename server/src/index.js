/* Stepwise reminders: a small Cloudflare Worker that sends push reminders to the Stepwise app.
   It knows when to remind and where to send it, nothing else. The phone writes the words when the reminder arrives.

   POST /subscribe    sign a device up, returns { id, token }
   POST /sync         update the device's reminders and which ones are already done
   POST /snooze       remind again in a few minutes
   POST /test         send a test reminder, now or in a few minutes
   POST /log          what happened to this device's recent reminders
   POST /unsubscribe  forget the device
   GET  /key          the public VAPID key the app subscribes with
   Every minute, a cron trigger sends whatever is due. */
import { b64u, okEndpoint, sendPush } from './webpush.js';
import { validTz, nextDue, dayKey } from './when.js';

const MAX_BODY = 16384;
const MAX_REMS = 100;
const MAX_DEVICES = 2000;
const LATE = 2 * 36e5;           // keep trying to deliver a reminder for 2 hours, then drop it
const AGAIN = [1, 2, 5, 10, 15]; // minutes to wait before each new try (the last one repeats)
const BATCH = 25, RETRIES = 15;  // free plan: at most 50 outgoing requests per run
const LOG_DAYS = 14;             // how long the log of sent and skipped reminders is kept
const QUIET = 90 * 864e5;        // devices that haven't checked in for 90 days are removed
const MAX_FAILS = 30;
// A habit with several reminders a day has one per time, like h:abc@540 (9:00, in minutes after midnight).
const RID = /^(?:[hc]:[A-Za-z0-9_-]{1,40}(?:@\d{1,4})?|ci|rv)$/;
const DAYKEY = /^\d{4}-\d{2}-\d{2}$/;

class Bad extends Error { constructor(status, msg) { super(msg); this.status = status; } }

const vapidOf = env => ({ publicKey: env.VAPID_PUBLIC, privateKey: env.VAPID_PRIVATE, subject: env.VAPID_SUBJECT });
const rand = n => b64u.enc(crypto.getRandomValues(new Uint8Array(n)));
const sha = async s => b64u.enc(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
function same(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

function corsFor(req, env) {
  const origin = req.headers.get('Origin');
  const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  if (!origin || !allowed.includes(origin)) return null;
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin'
  };
}
const json = (data, status, extra) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...(extra || {}) }
});

async function readBody(req) {
  if ((+req.headers.get('Content-Length') || 0) > MAX_BODY) throw new Bad(413, 'Too large');
  const text = await req.text();
  if (text.length > MAX_BODY) throw new Bad(413, 'Too large');
  let o = null;
  try { o = JSON.parse(text); } catch (e) { /* below */ }
  if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Bad(400, 'Bad request');
  return o;
}

function subOf(o, env) {
  const s = o.sub;
  if (!s || typeof s !== 'object' || !okEndpoint(s.endpoint, env.DEV_PUSH_ORIGIN) || !s.keys) throw new Bad(400, 'Bad subscription');
  const { p256dh, auth } = s.keys;
  const key = /^[A-Za-z0-9_-]+=*$/;
  if (typeof p256dh !== 'string' || typeof auth !== 'string' || p256dh.length > 100 || auth.length > 30 || !key.test(p256dh) || !key.test(auth)) throw new Bad(400, 'Bad subscription');
  const pk = b64u.dec(p256dh), au = b64u.dec(auth);
  if (pk.length !== 65 || pk[0] !== 4 || au.length !== 16) throw new Bad(400, 'Bad subscription');
  return { endpoint: s.endpoint, p256dh: b64u.enc(pk), auth: b64u.enc(au) };
}
function tzOf(o) { if (!validTz(o.tz)) throw new Bad(400, 'Bad time zone'); return o.tz; }
function rhOf(o) { const r = Math.round(+o.rh); return r >= 0 && r <= 6 ? r : 4; }

async function deviceOf(env, o) {
  if (typeof o.id !== 'string' || typeof o.token !== 'string' || o.id.length > 40 || o.token.length > 80) throw new Bad(401, 'Unknown device');
  const d = await env.DB.prepare('SELECT * FROM devices WHERE id = ?').bind(o.id).first();
  if (!d || !same(await sha(o.token), d.token_hash)) throw new Bad(401, 'Unknown device');
  return d;
}

const forgetSt = (env, id) => [
  env.DB.prepare('DELETE FROM log WHERE device = ?').bind(id),
  env.DB.prepare('DELETE FROM reminders WHERE device = ?').bind(id),
  env.DB.prepare('DELETE FROM devices WHERE id = ?').bind(id)
];

const sentOk = status => status >= 200 && status < 300;
/* The log has one row per reminder that came due. res is:
   try   being sent, or waiting for another try at retry_at
   sent  the push service accepted it
   done  skipped, because it was already done
   late  skipped, because this server was more than 2 hours late
   fail  couldn't be sent */
const logSt = (env, x, now) => env.DB.prepare(`INSERT INTO log (device, rid, at, res, tries, status, retry_at, ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT (device, rid, at) DO UPDATE SET res = excluded.res, tries = excluded.tries, status = excluded.status, retry_at = excluded.retry_at, ts = excluded.ts`)
  .bind(x.device, x.rid, x.at, x.res, x.tries, x.status, x.retry_at, now);

/* ---------- routes ---------- */
async function subscribe(req, env, o, now) {
  if (env.LIMIT) {
    const { success } = await env.LIMIT.limit({ key: 'sub:' + (req.headers.get('CF-Connecting-IP') || '?') });
    if (!success) throw new Bad(429, 'Too many tries. Wait a minute.');
  }
  const sub = subOf(o, env), tz = tzOf(o), rh = rhOf(o);
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM devices').first('n');
  if (n >= MAX_DEVICES) throw new Bad(503, 'No room for new devices');
  const id = rand(16), token = rand(32);
  const old = await env.DB.prepare('SELECT id FROM devices WHERE endpoint = ?').bind(sub.endpoint).first('id');
  const st = old ? forgetSt(env, old) : [];
  st.push(env.DB.prepare('INSERT INTO devices (id, token_hash, endpoint, p256dh, auth, tz, rh, created, seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, await sha(token), sub.endpoint, sub.p256dh, sub.auth, tz, rh, now, now));
  await env.DB.batch(st);
  return { id, token, key: env.VAPID_PUBLIC };
}

async function sync(req, env, o, now) {
  const d = await deviceOf(env, o);
  const tz = o.tz != null ? tzOf(o) : d.tz, rh = o.rh != null ? rhOf(o) : d.rh;
  const sub = o.sub ? subOf(o, env) : null;
  const st = [];
  if (sub && sub.endpoint !== d.endpoint) {
    // The browser renewed its push address. If an old sign-up still holds it, remove that one.
    const other = await env.DB.prepare('SELECT id FROM devices WHERE endpoint = ? AND id != ?').bind(sub.endpoint, d.id).first('id');
    if (other) st.push(...forgetSt(env, other));
  }
  st.push(sub
    ? env.DB.prepare('UPDATE devices SET tz = ?, rh = ?, seen = ?, endpoint = ?, p256dh = ?, auth = ?, fails = 0 WHERE id = ?').bind(tz, rh, now, sub.endpoint, sub.p256dh, sub.auth, d.id)
    : env.DB.prepare('UPDATE devices SET tz = ?, rh = ?, seen = ? WHERE id = ?').bind(tz, rh, now, d.id));

  if (Array.isArray(o.rems)) {
    if (o.rems.length > MAX_REMS) throw new Bad(400, 'Too many reminders');
    const done = o.done && typeof o.done === 'object' ? o.done : {};
    const { results } = await env.DB.prepare('SELECT rid, t, days, done_until, next_due, snooze FROM reminders WHERE device = ?').bind(d.id).all();
    const have = new Map(results.map(r => [r.rid, r]));
    const keep = new Set();
    for (const r of o.rems) {
      const rid = r && r.r, t = r && r.t, days = r && r.d;
      if (typeof rid !== 'string' || !RID.test(rid) || keep.has(rid)) throw new Bad(400, 'Bad reminder');
      if (!Number.isInteger(t) || t < 0 || t > 1439 || !Number.isInteger(days) || days < 1 || days > 127) throw new Bad(400, 'Bad reminder');
      keep.add(rid);
      const until = typeof done[rid] === 'string' && DAYKEY.test(done[rid]) ? done[rid] : null;
      const old = have.get(rid);
      // Same time and days as before: keep the stored next time, so a reminder that is due right now isn't skipped.
      const next = old && old.t === t && old.days === days && tz === d.tz ? old.next_due : nextDue(t, days, tz, now);
      const snooze = old && !until ? old.snooze : null;
      if (old && old.t === t && old.days === days && old.done_until === until && old.next_due === next && old.snooze === snooze) continue;
      st.push(env.DB.prepare(`INSERT INTO reminders (device, rid, t, days, done_until, next_due, snooze) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (device, rid) DO UPDATE SET t = excluded.t, days = excluded.days, done_until = excluded.done_until, next_due = excluded.next_due, snooze = excluded.snooze`)
        .bind(d.id, rid, t, days, until, next, snooze));
    }
    for (const rid of have.keys()) if (!keep.has(rid)) st.push(env.DB.prepare('DELETE FROM reminders WHERE device = ? AND rid = ?').bind(d.id, rid));
  }
  await env.DB.batch(st);
  return { ok: true, key: env.VAPID_PUBLIC };
}

async function snooze(req, env, o, now) {
  const d = await deviceOf(env, o);
  if (typeof o.r !== 'string' || !RID.test(o.r)) throw new Bad(400, 'Bad reminder');
  const min = Math.min(120, Math.max(5, Math.round(+o.min) || 10));
  await env.DB.prepare('UPDATE reminders SET snooze = ? WHERE device = ? AND rid = ?').bind(now + min * 6e4, d.id, o.r).run();
  return { ok: true };
}

async function test(req, env, o, now) {
  const d = await deviceOf(env, o);
  if (now - d.last_test < 10000) throw new Bad(429, 'Wait a few seconds and try again.');
  await env.DB.prepare('UPDATE devices SET last_test = ? WHERE id = ?').bind(now, d.id).run();
  if (o.in != null) {
    // A test for later, to see whether reminders arrive while the phone is locked. Only one waits at a time.
    const at = now + Math.min(180, Math.max(1, Math.round(+o.in) || 1)) * 6e4;
    await env.DB.batch([
      env.DB.prepare("DELETE FROM log WHERE device = ? AND rid = 'test' AND res = 'try'").bind(d.id),
      logSt(env, { device: d.id, rid: 'test', at, res: 'try', tries: 0, status: 0, retry_at: at }, now)
    ]);
    return { ok: true, at };
  }
  let status = 0;
  try { status = await sendPush(d, { r: 'test', at: now }, vapidOf(env), { ttl: 600 }); } catch (e) { console.error('test push failed', e && e.message); }
  if (status === 404 || status === 410) await env.DB.batch(forgetSt(env, d.id));
  else await logSt(env, { device: d.id, rid: 'test', at: now, res: sentOk(status) ? 'sent' : 'fail', tries: 1, status, retry_at: null }, now).run();
  return { ok: sentOk(status), status };
}

// What happened to recent reminders: which one, when it was due, and whether it was sent, skipped or failed.
async function log(req, env, o, now) {
  const d = await deviceOf(env, o);
  const { results } = await env.DB.prepare('SELECT rid, at, res, ts FROM log WHERE device = ? AND at > ? ORDER BY at DESC LIMIT 150').bind(d.id, now - LOG_DAYS * 864e5).all();
  return { log: results.map(x => ({ r: x.rid, at: x.at, s: x.res, ts: x.ts })) };
}

async function unsubscribe(req, env, o) {
  const d = await deviceOf(env, o);
  await env.DB.batch(forgetSt(env, d.id));
  return { ok: true };
}

const ROUTES = { '/subscribe': subscribe, '/sync': sync, '/snooze': snooze, '/test': test, '/log': log, '/unsubscribe': unsubscribe };

/* ---------- every minute ---------- */
export async function runDue(env, now) {
  const [due, again] = (await env.DB.batch([
    env.DB.prepare(`SELECT r.device, r.rid, r.t, r.days, r.done_until, r.next_due, r.snooze,
        d.endpoint, d.p256dh, d.auth, d.tz, d.rh, d.fails
      FROM reminders r JOIN devices d ON d.id = r.device
      WHERE r.next_due <= ?1 OR r.snooze <= ?1 ORDER BY r.next_due LIMIT ${BATCH}`).bind(now),
    env.DB.prepare(`SELECT l.device, l.rid, l.at, l.tries, r.t, r.done_until,
        d.endpoint, d.p256dh, d.auth, d.tz, d.rh, d.fails
      FROM log l JOIN devices d ON d.id = l.device LEFT JOIN reminders r ON r.device = l.device AND r.rid = l.rid
      WHERE l.retry_at <= ?1 ORDER BY l.retry_at LIMIT ${RETRIES}`).bind(now)
  ])).map(x => x.results);
  if (!due.length && !again.length) return { sent: 0, skipped: 0 };
  const st = [], sends = [];
  let skipped = 0;
  const skip = (r, at, res, tries) => { skipped++; st.push(logSt(env, { device: r.device, rid: r.rid, at, res, tries: tries || 0, status: 0, retry_at: null }, now)); };
  // Logged before it goes out, with another try in 2 minutes, so a run that dies halfway doesn't lose it.
  const send = (r, at, tries) => { sends.push({ r, at, tries }); st.push(logSt(env, { device: r.device, rid: r.rid, at, res: 'try', tries, status: 0, retry_at: now + 12e4 }, now)); };
  for (const r of due) {
    const doneOn = day => !!r.done_until && day <= r.done_until;
    let at = 0, next = r.next_due, snoozed = r.snooze;
    if (r.next_due <= now) {
      if (doneOn(dayKey(r.next_due, r.tz, r.rh))) skip(r, r.next_due, 'done');
      else if (now - r.next_due > LATE) skip(r, r.next_due, 'late');
      else at = r.next_due;
      next = nextDue(r.t, r.days, r.tz, now) || now + 7 * 864e5;
    }
    if (r.snooze != null && r.snooze <= now) {
      if (!at && now - r.snooze <= LATE && !doneOn(dayKey(now, r.tz, r.rh))) at = r.snooze;
      snoozed = null;
    }
    st.push(env.DB.prepare('UPDATE reminders SET next_due = ?, snooze = ? WHERE device = ? AND rid = ?').bind(next, snoozed, r.device, r.rid));
    if (at) send(r, at, 1);
  }
  for (const r of again) {
    // Done or removed since the last try? Then there's nothing left to send.
    if (r.rid !== 'test' && (r.t == null || (r.done_until && dayKey(r.at, r.tz, r.rh) <= r.done_until))) skip(r, r.at, 'done', r.tries);
    else if (now - r.at > LATE) { st.push(logSt(env, { device: r.device, rid: r.rid, at: r.at, res: 'fail', tries: r.tries, status: 0, retry_at: null }, now)); }
    else send(r, r.at, r.tries + 1);
  }
  // Move them on before sending, so a slow run can't overlap the next one and send twice.
  await env.DB.batch(st);

  const v = vapidOf(env);
  const res = await Promise.all(sends.map(async x => {
    let status = 0;
    // The push service holds it for a phone it can't reach until the 2 hours are up.
    const ttl = Math.max(60, Math.round((x.at + LATE - now) / 1000));
    try { status = await sendPush(x.r, { r: x.r.rid, at: x.at }, v, { ttl }); } catch (e) { console.error('push failed', e && e.message); }
    return { ...x, status };
  }));
  const after = [], gone = new Set();
  let sent = 0, retry = 0;
  for (const { r, at, tries, status } of res) {
    const row = { device: r.device, rid: r.rid, at, tries, status, retry_at: null };
    if (sentOk(status)) {
      sent++;
      after.push(logSt(env, { ...row, res: 'sent' }, now));
      if (r.fails) after.push(env.DB.prepare('UPDATE devices SET fails = 0 WHERE id = ?').bind(r.device));
    } else if (status === 404 || status === 410) {
      // The browser dropped this subscription (app uninstalled, site data cleared, or notifications turned off).
      gone.add(r.device);
    } else if (status === 0 || status === 429 || status >= 500) {
      // The push service is busy or can't be reached. Try again soon, as long as it would still be in time.
      const when = now + AGAIN[Math.min(tries, AGAIN.length) - 1] * 6e4, ok = when - at <= LATE;
      if (ok) retry++;
      after.push(logSt(env, { ...row, res: ok ? 'try' : 'fail', retry_at: ok ? when : null }, now));
    } else {
      after.push(logSt(env, { ...row, res: 'fail' }, now));
      after.push(env.DB.prepare('UPDATE devices SET fails = fails + 1 WHERE id = ?').bind(r.device));
    }
  }
  // Last, so nothing is written for a phone that was just removed.
  for (const id of gone) after.push(...forgetSt(env, id));
  if (after.length) await env.DB.batch(after);
  if (sent || skipped || retry || gone.size) console.log(`reminders: ${sent} sent, ${skipped} skipped, ${retry} to try again, ${gone.size} gone`);
  return { sent, skipped, retry, gone: gone.size };
}

export async function cleanup(env, now) {
  const old = `SELECT id FROM devices WHERE seen < ?1 OR fails > ?2`;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM log WHERE at < ?').bind(now - LOG_DAYS * 864e5),
    env.DB.prepare(`DELETE FROM log WHERE device IN (${old})`).bind(now - QUIET, MAX_FAILS),
    env.DB.prepare(`DELETE FROM reminders WHERE device IN (${old})`).bind(now - QUIET, MAX_FAILS),
    env.DB.prepare(`DELETE FROM devices WHERE id IN (${old})`).bind(now - QUIET, MAX_FAILS)
  ]);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url), cors = corsFor(req, env);
    if (req.method === 'OPTIONS') return cors ? new Response(null, { status: 204, headers: cors }) : new Response(null, { status: 403 });
    if (req.method === 'GET' && url.pathname === '/') return new Response('Stepwise reminders\n', { headers: { 'Content-Type': 'text/plain' } });
    if (req.method === 'GET' && url.pathname === '/key') return json({ key: env.VAPID_PUBLIC }, 200, cors);
    const route = req.method === 'POST' && ROUTES[url.pathname];
    if (!route) return json({ error: 'Not found' }, 404, cors);
    if (!cors) return json({ error: 'Not allowed' }, 403);
    try {
      return json(await route(req, env, await readBody(req), Date.now()), 200, cors);
    } catch (e) {
      if (e instanceof Bad) return json({ error: e.message }, e.status, cors);
      console.error('error', e && e.message);
      return json({ error: 'Server error' }, 500, cors);
    }
  },
  async scheduled(event, env) {
    const now = Date.now();
    await runDue(env, now);
    const d = new Date(now);
    if (d.getUTCHours() === 3 && d.getUTCMinutes() === 17) await cleanup(env, now);
  }
};
