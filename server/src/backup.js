/* Stepwise backup: a small Cloudflare Worker that keeps encrypted backups for the Stepwise app.
   The phone locks the backup with a key made from the user's recovery code before uploading it.
   This server never sees the code or the key, so it can't read what it stores.

   Every request carries  Authorization: Bearer <id>.<auth>  where both parts are made from the recovery code.
   The server stores only a hash of <auth>.

   POST /put?day=YYYY-MM-DD&phone=P[&take=1]   body: the encrypted backup (base64url text). Keeps one copy per day.
   POST /list                                   the stored copies: [{ day, at, size }], newest first
   POST /get?day=YYYY-MM-DD                     body of the reply: that day's encrypted copy
   POST /delete                                 deletes the backup and every copy
   GET  /                                       says hello */

const MAX_COPY = 1900000;          // base64url characters, about 1.4 MB. A D1 row holds at most 2 MB.
const KEEP_DAYS = 14;              // copies kept per backup: the newest 14 days that have one
const MAX_BACKUPS = 500;
const MIN_GAP = 10e3;              // at most one upload every 10 seconds per backup
const STALE = 365 * 864e5;         // a backup not updated for a year is deleted
const ID = /^[A-Za-z0-9_-]{22}$/;  // 16 bytes
const AUTH = /^[A-Za-z0-9_-]{43}$/; // 32 bytes
const PHONE = /^[A-Za-z0-9_-]{16,32}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const B64U = /^[A-Za-z0-9_-]+$/;

class Bad extends Error { constructor(status, msg) { super(msg); this.status = status; } }

const enc = new TextEncoder();
const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const sha = async s => b64u(await crypto.subtle.digest('SHA-256', enc.encode(s)));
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
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin'
  };
}
const headers = (type, extra) => ({ 'Content-Type': type, 'Cache-Control': 'no-store', ...(extra || {}) });
const json = (data, status, extra) => new Response(JSON.stringify(data), { status, headers: headers('application/json', extra) });

function who(req) {
  const m = /^Bearer ([^.\s]+)\.(\S+)$/.exec(req.headers.get('Authorization') || '');
  if (!m || !ID.test(m[1]) || !AUTH.test(m[2])) throw new Bad(401, 'Bad code');
  return { id: m[1], auth: m[2] };
}
async function backupOf(env, w) {
  const b = await env.DB.prepare('SELECT id, auth_hash, phone, updated FROM backups WHERE id = ?').bind(w.id).first();
  if (!b) throw new Bad(404, 'No backup');
  if (!same(await sha(w.auth), b.auth_hash)) throw new Bad(401, 'Bad code');
  return b;
}
// The phone's own date. Allowed up to two days either side of the server's, for time zones and wrong clocks.
function dayOf(url, now) {
  const d = url.searchParams.get('day');
  if (!d || !DAY.test(d)) throw new Bad(400, 'Bad day');
  const t = Date.parse(d + 'T12:00:00Z');
  if (!(Math.abs(t - now) < 3 * 864e5)) throw new Bad(400, 'Bad day');
  return d;
}
async function readCopy(req) {
  if ((+req.headers.get('Content-Length') || 0) > MAX_COPY) throw new Bad(413, 'Too large');
  const text = await req.text();
  if (text.length > MAX_COPY) throw new Bad(413, 'Too large');
  if (text.length < 40 || !B64U.test(text)) throw new Bad(400, 'Bad backup');
  return text;
}
const dropStale = (env, now) => [
  env.DB.prepare('DELETE FROM copies WHERE id IN (SELECT id FROM backups WHERE updated < ?)').bind(now - STALE),
  env.DB.prepare('DELETE FROM backups WHERE updated < ?').bind(now - STALE)
];
const dropAll = (env, id) => [
  env.DB.prepare('DELETE FROM copies WHERE id = ?').bind(id),
  env.DB.prepare('DELETE FROM backups WHERE id = ?').bind(id)
];

/* ---------- routes ---------- */
async function put(req, env, url, now) {
  const w = who(req), day = dayOf(url, now), phone = url.searchParams.get('phone') || '';
  if (!PHONE.test(phone)) throw new Bad(400, 'Bad phone');
  const take = url.searchParams.get('take') === '1';
  const data = await readCopy(req);
  const st = [];
  const b = await env.DB.prepare('SELECT id, auth_hash, phone, updated FROM backups WHERE id = ?').bind(w.id).first();
  if (!b) {
    if (env.LIMIT) {
      const { success } = await env.LIMIT.limit({ key: 'new:' + (req.headers.get('CF-Connecting-IP') || '?') });
      if (!success) throw new Bad(429, 'Too many tries. Wait a minute.');
    }
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM backups').first('n');
    if (n >= MAX_BACKUPS) throw new Bad(503, 'No room for new backups');
    st.push(env.DB.prepare('INSERT INTO backups (id, auth_hash, phone, created, updated) VALUES (?, ?, ?, ?, ?)').bind(w.id, await sha(w.auth), phone, now, now));
  } else {
    if (!same(await sha(w.auth), b.auth_hash)) throw new Bad(401, 'Bad code');
    // Another phone took this backup over. Don't let this one overwrite it unless asked to.
    if (b.phone !== phone && !take) throw new Bad(409, 'Used by another phone');
    if (now - b.updated < MIN_GAP) throw new Bad(429, 'Too soon. Try again in a few seconds.');
    st.push(env.DB.prepare('UPDATE backups SET phone = ?, updated = ? WHERE id = ?').bind(phone, now, w.id));
  }
  st.push(env.DB.prepare(`INSERT INTO copies (id, day, at, size, data) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (id, day) DO UPDATE SET at = excluded.at, size = excluded.size, data = excluded.data`).bind(w.id, day, now, data.length, data));
  st.push(env.DB.prepare(`DELETE FROM copies WHERE id = ?1 AND day < (SELECT day FROM copies WHERE id = ?1 ORDER BY day DESC LIMIT 1 OFFSET ${KEEP_DAYS - 1})`).bind(w.id));
  await env.DB.batch(st);
  await env.DB.batch(dropStale(env, now));
  return json({ ok: true, day, at: now, size: data.length }, 200);
}

async function list(req, env, url) {
  const b = await backupOf(env, who(req));
  const { results } = await env.DB.prepare('SELECT day, at, size FROM copies WHERE id = ? ORDER BY day DESC').bind(b.id).all();
  const phone = url.searchParams.get('phone');
  return json({ copies: results, mine: !!phone && phone === b.phone }, 200);
}

async function get(req, env, url, now) {
  const b = await backupOf(env, who(req)), day = url.searchParams.get('day');
  if (!day || !DAY.test(day)) throw new Bad(400, 'Bad day');
  const c = await env.DB.prepare('SELECT at, data FROM copies WHERE id = ? AND day = ?').bind(b.id, day).first();
  if (!c) throw new Bad(404, 'No copy for that day');
  return new Response(c.data, { status: 200, headers: headers('text/plain', { 'X-Backup-At': String(c.at) }) });
}

async function del(req, env) {
  const b = await backupOf(env, who(req));
  await env.DB.batch(dropAll(env, b.id));
  return json({ ok: true }, 200);
}

const ROUTES = { '/put': put, '/list': list, '/get': get, '/delete': del };

export default {
  async fetch(req, env) {
    const url = new URL(req.url), cors = corsFor(req, env);
    if (req.method === 'OPTIONS') return cors ? new Response(null, { status: 204, headers: cors }) : new Response(null, { status: 403 });
    if (req.method === 'GET' && url.pathname === '/') return new Response('Stepwise backup\n', { headers: { 'Content-Type': 'text/plain' } });
    const route = req.method === 'POST' && ROUTES[url.pathname];
    if (!route) return json({ error: 'Not found' }, 404, cors);
    if (!cors) return json({ error: 'Not allowed' }, 403);
    try {
      const res = await route(req, env, url, Date.now());
      for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
      if (url.pathname === '/get') res.headers.set('Access-Control-Expose-Headers', 'X-Backup-At');
      return res;
    } catch (e) {
      if (e instanceof Bad) return json({ error: e.message }, e.status, cors);
      console.error('error', e && e.message);
      return json({ error: 'Server error' }, 500, cors);
    }
  }
};
