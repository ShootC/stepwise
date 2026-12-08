// End-to-end test of the backup Worker against `wrangler dev` on this computer.
// Needs: the local database (wrangler d1 execute stepwise-backup -c wrangler.backup.jsonc --local --file backup-schema.sql)
// and `npx wrangler dev -c wrangler.backup.jsonc --port 8788 --ip 127.0.0.1` running. Then: node test/backup-e2e.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
require('../../backup-crypto.js');
const C = globalThis.StepwiseCrypt;

const W = 'http://127.0.0.1:8788', ORIGIN = 'http://localhost:8766';
const WRANGLER = fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url));
const sql = cmd => JSON.parse(execFileSync(process.execPath, [WRANGLER, 'd1', 'execute', 'stepwise-backup', '-c', 'wrangler.backup.jsonc', '--local', '--json', '--command', cmd], { cwd: fileURLToPath(new URL('..', import.meta.url)), stdio: ['ignore', 'pipe', 'pipe'] }).toString())[0].results;

const dayOf = (offset = 0) => new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10);
async function call(path, { keys, auth, query, body, origin = ORIGIN } = {}) {
  const h = {};
  if (origin) h.Origin = origin;
  if (keys) h.Authorization = `Bearer ${keys.id}.${keys.auth}`;
  if (auth) h.Authorization = auth;
  if (body != null) h['Content-Type'] = 'text/plain';
  const res = await fetch(W + path + (query ? '?' + new URLSearchParams(query) : ''), { method: 'POST', headers: h, body });
  const text = await res.text();
  let data = null; try { data = JSON.parse(text); } catch (e) { /* plain text */ }
  return { status: res.status, data, text, headers: res.headers };
}
const back = id => sql(`UPDATE backups SET updated = updated - 60000 WHERE id = '${id}'`); // skip the 10-second gap

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok   ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e && e.stack || e)); }
}

sql('DELETE FROM copies'); sql('DELETE FROM backups');
const code = C.newCode(), K = await C.keysFor(code), P1 = C.randomId(), P2 = C.randomId();
const data = { habits: [{ id: 'h1', name: 'Walk' }], extras: { journal: [{ text: 'first' }] } };
let sealed;

await test('says hello, and answers the app\'s preflight only', async () => {
  assert.equal(await (await fetch(W + '/')).text(), 'Stepwise backup\n');
  const ok = await fetch(W + '/put', { method: 'OPTIONS', headers: { Origin: ORIGIN, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type' } });
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get('access-control-allow-origin'), ORIGIN);
  assert.match(ok.headers.get('access-control-allow-headers'), /Authorization/);
  const bad = await fetch(W + '/put', { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' } });
  assert.equal(bad.status, 403);
});
await test('refuses requests without the app\'s origin', async () => {
  assert.equal((await call('/list', { keys: K, origin: null })).status, 403);
  assert.equal((await call('/list', { keys: K, origin: 'https://evil.example' })).status, 403);
});
await test('refuses a missing or malformed code', async () => {
  assert.equal((await call('/list')).status, 401);
  assert.equal((await call('/list', { auth: 'Bearer nope' })).status, 401);
  assert.equal((await call('/list', { auth: `Bearer ${K.id}.short` })).status, 401);
  assert.equal((await call('/list', { auth: `Basic ${K.id}.${K.auth}` })).status, 401);
});
await test('an unknown code has no backup', async () => {
  assert.equal((await call('/list', { keys: K })).status, 404);
  assert.equal((await call('/get', { keys: K, query: { day: dayOf() } })).status, 404);
  assert.equal((await call('/delete', { keys: K })).status, 404);
});
await test('the first upload creates the backup', async () => {
  sealed = await C.seal(K, data);
  const r = await call('/put', { keys: K, query: { day: dayOf(), phone: P1 }, body: sealed });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.ok, true); assert.equal(r.data.day, dayOf()); assert.equal(r.data.size, sealed.length);
  const [b] = sql(`SELECT * FROM backups WHERE id = '${K.id}'`);
  assert.equal(b.phone, P1);
  assert.notEqual(b.auth_hash, K.auth, 'only a hash of the access value is stored');
  assert.equal(b.auth_hash, await C.hash(K.auth));
});
await test('the server stores only the locked copy', async () => {
  const [c] = sql(`SELECT data FROM copies WHERE id = '${K.id}'`);
  assert.equal(c.data, sealed);
  assert.ok(!Buffer.from(C.b64u.dec(c.data)).toString('latin1').includes('Walk'));
});
await test('list shows the copy and whether this phone owns the backup', async () => {
  const r = await call('/list', { keys: K, query: { phone: P1 } });
  assert.equal(r.status, 200);
  assert.equal(r.data.copies.length, 1);
  assert.equal(r.data.copies[0].day, dayOf()); assert.equal(r.data.copies[0].size, sealed.length);
  assert.equal(r.data.copies[0].data, undefined, 'list does not send the data');
  assert.equal(r.data.mine, true);
  assert.equal((await call('/list', { keys: K, query: { phone: P2 } })).data.mine, false);
});
await test('get returns the copy, and it opens with the code', async () => {
  const r = await call('/get', { keys: K, query: { day: dayOf() } });
  assert.equal(r.status, 200);
  assert.equal(r.text, sealed);
  assert.ok(+r.headers.get('x-backup-at') > 0);
  assert.match(r.headers.get('access-control-expose-headers'), /X-Backup-At/);
  assert.deepEqual(await C.open(K, r.text), data);
  assert.equal((await call('/get', { keys: K, query: { day: dayOf(-1) } })).status, 404);
  assert.equal((await call('/get', { keys: K, query: { day: 'yesterday' } })).status, 400);
});
await test('the right id with the wrong access value is refused everywhere', async () => {
  const wrong = { id: K.id, auth: (await C.keysFor(C.newCode())).auth };
  for (const [p, q, body] of [['/list'], ['/get', { day: dayOf() }], ['/delete'], ['/put', { day: dayOf(), phone: P1 }, sealed]]) {
    assert.equal((await call(p, { keys: wrong, query: q, body })).status, 401, p);
  }
  assert.equal(sql(`SELECT COUNT(*) AS n FROM copies WHERE id = '${K.id}'`)[0].n, 1);
});
await test('a second upload within 10 seconds is refused', async () => {
  const r = await call('/put', { keys: K, query: { day: dayOf(), phone: P1 }, body: sealed });
  assert.equal(r.status, 429);
});
await test('a later upload the same day replaces that day\'s copy', async () => {
  back(K.id);
  const s2 = await C.seal(K, { ...data, v: 2 });
  assert.equal((await call('/put', { keys: K, query: { day: dayOf(), phone: P1 }, body: s2 })).status, 200);
  const rows = sql(`SELECT day, data FROM copies WHERE id = '${K.id}'`);
  assert.equal(rows.length, 1); assert.equal(rows[0].data, s2);
});
await test('another phone cannot overwrite the backup unless it takes it over', async () => {
  back(K.id);
  const s3 = await C.seal(K, { from: 'phone 2' });
  const r = await call('/put', { keys: K, query: { day: dayOf(), phone: P2 }, body: s3 });
  assert.equal(r.status, 409);
  const t = await call('/put', { keys: K, query: { day: dayOf(), phone: P2, take: '1' }, body: s3 });
  assert.equal(t.status, 200);
  assert.equal(sql(`SELECT phone FROM backups WHERE id = '${K.id}'`)[0].phone, P2);
  back(K.id);
  assert.equal((await call('/put', { keys: K, query: { day: dayOf(), phone: P1 }, body: sealed })).status, 409, 'the old phone is now refused');
  assert.equal((await call('/list', { keys: K, query: { phone: P1 } })).data.mine, false);
  assert.deepEqual(await C.open(K, (await call('/get', { keys: K, query: { day: dayOf() } })).text), { from: 'phone 2' });
});
await test('bad uploads are refused', async () => {
  back(K.id);
  const q = { day: dayOf(), phone: P2 };
  assert.equal((await call('/put', { keys: K, query: { ...q, day: dayOf(5) }, body: sealed })).status, 400, 'day too far ahead');
  assert.equal((await call('/put', { keys: K, query: { ...q, day: dayOf(-5) }, body: sealed })).status, 400, 'day too far back');
  assert.equal((await call('/put', { keys: K, query: { ...q, day: '2026-13-45' }, body: sealed })).status, 400, 'not a date');
  assert.equal((await call('/put', { keys: K, query: { ...q, phone: 'x' }, body: sealed })).status, 400, 'bad phone id');
  assert.equal((await call('/put', { keys: K, query: q, body: 'not base64url!' + 'A'.repeat(60) })).status, 400, 'bad characters');
  assert.equal((await call('/put', { keys: K, query: q, body: 'AAAA' })).status, 400, 'too short');
  assert.equal((await call('/put', { keys: K, query: q, body: 'A'.repeat(1900001) })).status, 413, 'too large');
});
await test('a copy near the size limit is accepted and comes back whole', async () => {
  back(K.id);
  const big = 'A'.repeat(1899000);
  assert.equal((await call('/put', { keys: K, query: { day: dayOf(), phone: P2 }, body: big })).status, 200);
  assert.equal((await call('/get', { keys: K, query: { day: dayOf() } })).text, big);
});
await test('only the newest 14 days are kept', async () => {
  const vals = Array.from({ length: 16 }, (_, i) => `('${K.id}', '2025-01-${String(i + 1).padStart(2, '0')}', 1, 4, 'AAAA')`).join(',');
  sql(`INSERT INTO copies (id, day, at, size, data) VALUES ${vals}`);
  back(K.id);
  assert.equal((await call('/put', { keys: K, query: { day: dayOf(-1), phone: P2 }, body: sealed })).status, 200);
  const days = (await call('/list', { keys: K })).data.copies.map(c => c.day);
  assert.equal(days.length, 14);
  assert.deepEqual(days.slice(0, 2), [dayOf(), dayOf(-1)]);
  assert.equal(days[13], '2025-01-05');
});
await test('backups not updated for a year are deleted on the next upload', async () => {
  const old = await C.keysFor(C.newCode()), year = Date.now() - 366 * 864e5;
  sql(`INSERT INTO backups (id, auth_hash, phone, created, updated) VALUES ('${old.id}', '${await C.hash(old.auth)}', '${P1}', ${year}, ${year})`);
  sql(`INSERT INTO copies (id, day, at, size, data) VALUES ('${old.id}', '2025-12-01', ${year}, 4, 'AAAA')`);
  assert.equal((await call('/list', { keys: old })).status, 200);
  back(K.id);
  assert.equal((await call('/put', { keys: K, query: { day: dayOf(), phone: P2 }, body: sealed })).status, 200);
  assert.equal((await call('/list', { keys: old })).status, 404);
  assert.equal(sql(`SELECT COUNT(*) AS n FROM copies WHERE id = '${old.id}'`)[0].n, 0);
});
await test('delete removes the backup and every copy', async () => {
  const r = await call('/delete', { keys: K });
  assert.equal(r.status, 200); assert.equal(r.data.ok, true);
  assert.equal((await call('/list', { keys: K })).status, 404);
  assert.equal(sql(`SELECT COUNT(*) AS n FROM copies WHERE id = '${K.id}'`)[0].n, 0);
});
await test('after delete, the same code can start a new backup', async () => {
  assert.equal((await call('/put', { keys: K, query: { day: dayOf(), phone: P1 }, body: sealed })).status, 200);
  assert.equal((await call('/list', { keys: K })).data.copies.length, 1);
});
await test('no new backups once the server is full', async () => {
  sql(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 500) INSERT INTO backups (id, auth_hash, phone, created, updated) SELECT 'fill' || i, 'x', 'p', 1, ${Date.now()} FROM n`);
  const k = await C.keysFor(C.newCode());
  assert.equal((await call('/put', { keys: k, query: { day: dayOf(), phone: P1 }, body: sealed })).status, 503);
  back(K.id);
  assert.equal((await call('/put', { keys: K, query: { day: dayOf(), phone: P1 }, body: sealed })).status, 200, 'existing backups still update');
  sql(`DELETE FROM backups WHERE id LIKE 'fill%'`);
});
await test('new backups from one address are limited to 10 a minute', async () => {
  let created = 0, limited = 0;
  for (let i = 0; i < 14; i++) {
    const k = await C.keysFor(C.newCode());
    const s = (await call('/put', { keys: k, query: { day: dayOf(), phone: P1 }, body: sealed })).status;
    if (s === 200) created++; else if (s === 429) limited++;
  }
  assert.ok(limited > 0 && created <= 10, `${created} created, ${limited} limited`);
});

sql('DELETE FROM copies'); sql('DELETE FROM backups');
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
