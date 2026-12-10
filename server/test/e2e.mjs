// End-to-end test against `wrangler dev` on this computer, with a stand-in push service on 127.0.0.1:9999.
// Needs: .dev.vars from setup, the local database (wrangler d1 execute stepwise-reminders --local --file schema.sql)
// and `npx wrangler dev --test-scheduled --port 8787` running. Then: node test/e2e.mjs
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { newPhone, decrypt, checkVapid } from './receiver.mjs';
import { parts } from '../src/when.js';

const W = 'http://127.0.0.1:8787', ORIGIN = 'http://localhost:8766', PUSH = 'http://127.0.0.1:9999';
const vars = Object.fromEntries(readFileSync(new URL('../.dev.vars', import.meta.url), 'utf8').split('\n').filter(l => l.includes('=') && !l.startsWith('#')).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));

// Stand-in push service: stores what arrives. Paths ending in /gone answer 410 like a dropped subscription.
// Set answer to another status to act like a push service in trouble.
const inbox = [];
let answer = 201;
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', c => chunks.push(c));
  req.on('end', () => {
    inbox.push({ path: req.url, headers: req.headers, body: Buffer.concat(chunks) });
    res.writeHead(req.url.endsWith('/gone') ? 410 : answer); res.end();
  });
});
await new Promise(r => server.listen(9999, '127.0.0.1', r));

const post = async (path, body, origin = ORIGIN) => {
  const res = await fetch(W + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(origin ? { Origin: origin } : {}) }, body: JSON.stringify(body) });
  let data = null; try { data = await res.json(); } catch (e) { /* none */ }
  return { status: res.status, data, headers: res.headers };
};
const cron = async () => { const r = await fetch(W + '/cdn-cgi/handler/scheduled?cron=*+*+*+*+*'); assert.equal(r.status, 200, 'scheduled handler'); await r.text(); };
const WRANGLER = fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url));
const sql = cmd => JSON.parse(execFileSync(process.execPath, [WRANGLER, 'd1', 'execute', 'stepwise-reminders', '--local', '--json', '--command', cmd], { cwd: fileURLToPath(new URL('..', import.meta.url)), stdio: ['ignore', 'pipe', 'pipe'] }).toString())[0].results;
const take = async (n, ms = 4000) => { const end = Date.now() + ms; while (inbox.length < n && Date.now() < end) await new Promise(r => setTimeout(r, 100)); return inbox.splice(0, inbox.length); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok   ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e && e.stack || e)); }
}

const TZ = 'America/New_York';
const phone = await newPhone();
const sub = ep => ({ endpoint: PUSH + '/push/' + ep, keys: { p256dh: phone.p256dh, auth: phone.auth } });
let dev;

await test('health and public key', async () => {
  assert.equal(await (await fetch(W + '/')).text(), 'Stepwise reminders\n');
  const k = await (await fetch(W + '/key')).json();
  assert.equal(k.key, vars.VAPID_PUBLIC);
});
await test('other websites are refused (CORS)', async () => {
  const pre = await fetch(W + '/subscribe', { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' } });
  assert.equal(pre.status, 403);
  assert.equal((await post('/subscribe', { sub: sub('a'), tz: TZ, rh: 4 }, 'https://evil.example')).status, 403);
  assert.equal((await post('/subscribe', { sub: sub('a'), tz: TZ, rh: 4 }, null)).status, 403);
  const ok = await fetch(W + '/subscribe', { method: 'OPTIONS', headers: { Origin: ORIGIN, 'Access-Control-Request-Method': 'POST' } });
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get('access-control-allow-origin'), ORIGIN);
});
await test('bad sign-ups are refused', async () => {
  assert.equal((await post('/subscribe', { sub: { endpoint: 'https://evil.example/x', keys: sub('a').keys }, tz: TZ })).status, 400);
  assert.equal((await post('/subscribe', { sub: { endpoint: sub('a').endpoint, keys: { p256dh: 'AAAA', auth: phone.auth } }, tz: TZ })).status, 400);
  assert.equal((await post('/subscribe', { sub: sub('a'), tz: 'Mars/Base' })).status, 400);
  const big = await fetch(W + '/subscribe', { method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'application/json' }, body: 'x'.repeat(20000) });
  assert.equal(big.status, 413);
});
await test('sign up', async () => {
  const r = await post('/subscribe', { sub: sub('dev1'), tz: TZ, rh: 4 });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok(r.data.id && r.data.token && r.data.key === vars.VAPID_PUBLIC);
  dev = r.data;
  const row = sql(`SELECT * FROM devices WHERE id = '${dev.id}'`)[0];
  assert.ok(row && row.token_hash !== dev.token, 'token is stored hashed');
});
await test('a wrong token is refused', async () => {
  assert.equal((await post('/sync', { id: dev.id, token: 'nope', rems: [] })).status, 401);
  assert.equal((await post('/test', { id: 'nope', token: dev.token })).status, 401);
});
await test('test reminder arrives encrypted and signed', async () => {
  inbox.length = 0;
  const r = await post('/test', { id: dev.id, token: dev.token });
  assert.equal(r.status, 200);
  assert.deepEqual([r.data.ok, r.data.status], [true, 201]);
  const [m] = await take(1);
  assert.equal(m.path, '/push/dev1');
  assert.equal(m.headers['content-encoding'], 'aes128gcm');
  assert.equal(m.headers.urgency, 'high');
  const claims = await checkVapid(m.headers.authorization, vars.VAPID_PUBLIC);
  assert.equal(claims.aud, PUSH);
  const msg = JSON.parse(await decrypt(m.body, phone));
  assert.equal(msg.r, 'test');
  assert.deepEqual(Object.keys(msg).sort(), ['at', 'r'], 'only an id and a time travel');
  assert.equal((await post('/test', { id: dev.id, token: dev.token })).status, 429, 'second test right away is held back');
});
await test('bad reminders are refused', async () => {
  const bad = [[{ r: 'Walk the dog', t: 450, d: 127 }], [{ r: 'h:a', t: 1440, d: 127 }], [{ r: 'h:a', t: 450, d: 0 }], [{ r: 'h:a', t: 450, d: 127 }, { r: 'h:a', t: 460, d: 127 }],
    [{ r: 'ci@540', t: 540, d: 127 }], [{ r: 'h:a@12345', t: 540, d: 127 }],
    Array.from({ length: 101 }, (_, i) => ({ r: 'h:x' + i, t: 450, d: 127 }))];
  for (const rems of bad) assert.equal((await post('/sync', { id: dev.id, token: dev.token, tz: TZ, rh: 4, rems })).status, 400, JSON.stringify(rems).slice(0, 60));
});

// Reminders one minute from now, so the next cron run has something due.
const now = Date.now(), p = parts(now + 60e3, TZ), soon = p.h * 60 + p.mi, todayBit = 1 << parts(now + 60e3, TZ).wd;
const today = (() => { const q = parts(now - 4 * 36e5, TZ); return `${q.y}-${String(q.m).padStart(2, '0')}-${String(q.d).padStart(2, '0')}`; })();
await test('sync stores reminders, and done ones are marked', async () => {
  const rems = [{ r: 'h:walk', t: soon, d: 127 }, { r: 'h:water', t: soon, d: 127 }, { r: 'ci', t: soon, d: 127 & ~todayBit }, { r: 'c:work', t: soon, d: 127 }];
  const r = await post('/sync', { id: dev.id, token: dev.token, tz: TZ, rh: 4, rems, done: { 'h:water': today, 'c:work': '2020-01-01' } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const rows = sql(`SELECT rid, t, days, done_until, next_due FROM reminders WHERE device = '${dev.id}' ORDER BY rid`);
  assert.deepEqual(rows.map(x => x.rid), ['c:work', 'ci', 'h:walk', 'h:water']);
  assert.equal(rows.find(x => x.rid === 'h:water').done_until, today);
  assert.equal(rows.find(x => x.rid === 'h:walk').done_until, null);
  for (const x of rows) assert.ok(x.next_due > now, 'next time is in the future');
});
await test('when they come due: undone ones are sent, done and off-day ones are not', async () => {
  const wait = Math.max(0, Math.ceil((now + 60e3) / 6e4) * 6e4 - Date.now()) + 1500;
  console.log(`       waiting ${Math.round(wait / 1000)}s for the next minute…`);
  await sleep(wait);
  inbox.length = 0;
  await cron();
  const got = await take(2);
  const ids = (await Promise.all(got.map(async m => JSON.parse(await decrypt(m.body, phone)).r))).sort();
  assert.deepEqual(ids, ['c:work', 'h:walk']);
  const rows = sql(`SELECT rid, next_due FROM reminders WHERE device = '${dev.id}'`);
  for (const x of rows.filter(x => x.rid !== 'ci')) assert.ok(x.next_due > Date.now() + 23 * 36e5 - 120e3, x.rid + ' moved on to tomorrow');
  await cron();
  assert.equal((await take(1, 1500)).length, 0, 'nothing sent twice');
});
await test('snooze sends once more later, then stops', async () => {
  assert.equal((await post('/snooze', { id: dev.id, token: dev.token, r: 'h:walk', min: 10 })).status, 200);
  const s = sql(`SELECT snooze FROM reminders WHERE device = '${dev.id}' AND rid = 'h:walk'`)[0].snooze;
  assert.ok(Math.abs(s - (Date.now() + 10 * 6e4)) < 30e3, 'about 10 minutes from now');
  sql(`UPDATE reminders SET snooze = ${Date.now() - 1000} WHERE device = '${dev.id}' AND rid = 'h:walk'`);
  inbox.length = 0;
  await cron();
  const [m] = await take(1);
  assert.equal(JSON.parse(await decrypt(m.body, phone)).r, 'h:walk');
  assert.equal(sql(`SELECT snooze FROM reminders WHERE device = '${dev.id}' AND rid = 'h:walk'`)[0].snooze, null);
});
await test('marking a habit done cancels its snooze', async () => {
  await post('/snooze', { id: dev.id, token: dev.token, r: 'h:walk', min: 10 });
  const rems = [{ r: 'h:walk', t: soon, d: 127 }];
  await post('/sync', { id: dev.id, token: dev.token, tz: TZ, rh: 4, rems, done: { 'h:walk': today } });
  const row = sql(`SELECT snooze, done_until FROM reminders WHERE device = '${dev.id}' AND rid = 'h:walk'`)[0];
  assert.deepEqual([row.snooze, row.done_until], [null, today]);
  assert.equal(sql(`SELECT COUNT(*) AS n FROM reminders WHERE device = '${dev.id}'`)[0].n, 1, 'removed reminders are deleted');
});
const logRows = (where = '') => sql(`SELECT rid, at, res, tries, status, retry_at FROM log WHERE device = '${dev.id}' ${where} ORDER BY at, rid`);
const only = rems => post('/sync', { id: dev.id, token: dev.token, tz: TZ, rh: 4, rems, done: {} });
const dueNow = (ago, rid = 'h:walk') => { const at = Date.now() - ago; sql(`UPDATE reminders SET next_due = ${at} WHERE device = '${dev.id}' AND rid = '${rid}'`); return at; };
await test('the log says what was sent and what was skipped, and only to the phone it belongs to', async () => {
  assert.deepEqual(logRows().map(x => [x.rid, x.res]), [['test', 'sent'], ['c:work', 'sent'], ['h:walk', 'sent'], ['h:water', 'done'], ['h:walk', 'sent']]);
  const r = await post('/log', { id: dev.id, token: dev.token });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.log.map(x => [x.r, x.s]).reverse().map(x => x.join(' ')).sort(), ['c:work sent', 'h:walk sent', 'h:walk sent', 'h:water done', 'test sent']);
  assert.deepEqual(Object.keys(r.data.log[0]).sort(), ['at', 'r', 's', 'ts']);
  assert.equal((await post('/log', { id: dev.id, token: 'nope' })).status, 401);
});
await test('45 minutes late is still sent, with the rest of the 2 hours to deliver it', async () => {
  await only([{ r: 'h:walk', t: soon, d: 127 }]);
  const at = dueNow(45 * 6e4);
  inbox.length = 0;
  await cron();
  const [m] = await take(1);
  assert.equal(JSON.parse(await decrypt(m.body, phone)).at, at);
  assert.ok(Math.abs(+m.headers.ttl - 75 * 60) < 30, 'ttl ' + m.headers.ttl);
});
await test('more than 2 hours late is dropped, and logged', async () => {
  const at = dueNow(125 * 6e4);
  inbox.length = 0;
  await cron();
  assert.equal((await take(1, 1500)).length, 0);
  assert.ok(sql(`SELECT next_due FROM reminders WHERE device = '${dev.id}'`)[0].next_due > Date.now());
  assert.equal(logRows(`AND at = ${at}`)[0].res, 'late');
});
await test('a push service in trouble: tries again until it works', async () => {
  const at = dueNow(1000), row = () => logRows(`AND at = ${at}`)[0];
  for (const [i, code, wait] of [[1, 503, 1], [2, 429, 2], [3, 500, 5]]) {
    answer = code; inbox.length = 0;
    await cron();
    assert.equal((await take(1)).length, 1, 'try ' + i);
    await sleep(300);
    const x = row();
    assert.deepEqual([x.res, x.tries, x.status], ['try', i, code]);
    assert.ok(Math.abs(x.retry_at - Date.now() - wait * 6e4) < 15e3, 'waits ' + wait + ' min');
    await cron();
    assert.equal((await take(1, 800)).length, 0, 'not before the wait is over');
    sql(`UPDATE log SET retry_at = ${Date.now() - 1} WHERE device = '${dev.id}' AND at = ${at}`);
  }
  answer = 201; inbox.length = 0;
  await cron();
  const [m] = await take(1);
  assert.deepEqual(JSON.parse(await decrypt(m.body, phone)), { r: 'h:walk', at });
  await sleep(300);
  assert.deepEqual([row().res, row().tries, row().retry_at], ['sent', 4, null]);
  await cron();
  assert.equal((await take(1, 800)).length, 0, 'nothing sent twice');
});
await test('a retry stops when the habit gets done, or the 2 hours are up', async () => {
  answer = 503;
  const at = dueNow(1000);
  await cron(); await take(1); await sleep(300);
  await post('/sync', { id: dev.id, token: dev.token, tz: TZ, rh: 4, rems: [{ r: 'h:walk', t: soon, d: 127 }], done: { 'h:walk': today } });
  sql(`UPDATE log SET retry_at = 1 WHERE device = '${dev.id}' AND at = ${at}`);
  answer = 201;
  await cron();
  assert.equal((await take(1, 800)).length, 0);
  assert.equal(logRows(`AND at = ${at}`)[0].res, 'done');
  await only([{ r: 'h:walk', t: soon, d: 127 }]);
  answer = 503;
  const at2 = dueNow(119.5 * 6e4);
  await cron(); await take(1); await sleep(300);
  assert.equal(logRows(`AND at = ${at2}`)[0].res, 'fail');
  answer = 201;
});
await test('a refused message is logged as failed and not tried again', async () => {
  answer = 400;
  const at = dueNow(2000);
  await cron(); await take(1); await sleep(300);
  const x = logRows(`AND at = ${at}`)[0];
  assert.deepEqual([x.res, x.status, x.retry_at], ['fail', 400, null]);
  assert.equal(sql(`SELECT fails FROM devices WHERE id = '${dev.id}'`)[0].fails, 1);
  answer = 201;
});
await test('several reminders a day for one habit go off one by one', async () => {
  await only([{ r: 'h:water@540', t: 540, d: 127 }, { r: 'h:water@720', t: 720, d: 127 }, { r: 'h:water@900', t: 900, d: 127 }]);
  const next = rid => sql(`SELECT next_due FROM reminders WHERE device = '${dev.id}' AND rid = '${rid}'`)[0].next_due;
  const b = next('h:water@720');
  dueNow(1000, 'h:water@540');
  inbox.length = 0;
  await cron();
  const got = await take(2, 1500);
  assert.deepEqual(await Promise.all(got.map(async m => JSON.parse(await decrypt(m.body, phone)).r)), ['h:water@540']);
  assert.equal(next('h:water@720'), b, 'the others keep their time');
  assert.equal((await post('/snooze', { id: dev.id, token: dev.token, r: 'h:water@540', min: 10 })).status, 200);
  // Goal reached: the rest of the day is skipped.
  const done = { 'h:water@540': today, 'h:water@720': today, 'h:water@900': today };
  await post('/sync', { id: dev.id, token: dev.token, tz: TZ, rh: 4, rems: [540, 720, 900].map(t => ({ r: 'h:water@' + t, t, d: 127 })), done });
  const at = dueNow(1000, 'h:water@720');
  await cron();
  assert.equal((await take(1, 800)).length, 0);
  assert.equal(logRows(`AND at = ${at}`)[0].res, 'done');
  // Dropping one time leaves the others.
  await only([{ r: 'h:water@540', t: 540, d: 127 }, { r: 'h:water@900', t: 900, d: 127 }]);
  assert.deepEqual(sql(`SELECT rid FROM reminders WHERE device = '${dev.id}' ORDER BY rid`).map(x => x.rid), ['h:water@540', 'h:water@900']);
});
await test('100 reminders fit in one sync', async () => {
  const rems = Array.from({ length: 100 }, (_, i) => ({ r: 'h:' + 'x'.repeat(14) + String(i).padStart(2, '0') + '@' + (600 + i), t: 600 + i, d: 127 }));
  const r = await post('/sync', { id: dev.id, token: dev.token, tz: TZ, rh: 4, rems, done: Object.fromEntries(rems.map(x => [x.r, today])) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(sql(`SELECT COUNT(*) AS n FROM reminders WHERE device = '${dev.id}' AND done_until = '${today}'`)[0].n, 100);
});
await test('a test for later waits its turn, then arrives', async () => {
  sql(`UPDATE devices SET last_test = 0 WHERE id = '${dev.id}'`);
  const r = await post('/test', { id: dev.id, token: dev.token, in: 60 });
  assert.equal(r.data.ok, true);
  assert.ok(Math.abs(r.data.at - Date.now() - 36e5) < 5000);
  sql(`UPDATE devices SET last_test = 0 WHERE id = '${dev.id}'`);
  const r2 = await post('/test', { id: dev.id, token: dev.token, in: 2 });
  const waiting = logRows("AND rid = 'test' AND res = 'try'");
  assert.deepEqual(waiting.map(x => x.at), [r2.data.at], 'only the latest one waits');
  inbox.length = 0;
  await cron();
  assert.equal((await take(1, 800)).length, 0, 'not early');
  sql(`UPDATE log SET at = at - 120000, retry_at = retry_at - 120000 WHERE device = '${dev.id}' AND rid = 'test' AND res = 'try'`);
  await cron();
  const [m] = await take(1);
  assert.deepEqual(JSON.parse(await decrypt(m.body, phone)), { r: 'test', at: r2.data.at - 120000 });
});
await test('a renewed push address is picked up', async () => {
  const r = await post('/sync', { id: dev.id, token: dev.token, sub: sub('dev1b') });
  assert.equal(r.status, 200);
  inbox.length = 0;
  await sleep(10500);
  await post('/test', { id: dev.id, token: dev.token });
  const [m] = await take(1);
  assert.equal(m.path, '/push/dev1b');
});
await test('a dropped subscription removes the device', async () => {
  const r = await post('/subscribe', { sub: sub('x/gone'), tz: TZ, rh: 4 });
  const t = await post('/test', { id: r.data.id, token: r.data.token });
  assert.equal(t.data.status, 410);
  assert.equal((await post('/sync', { id: r.data.id, token: r.data.token })).status, 401);
  // The same when a scheduled one finds out, and its log goes too.
  const g = await post('/subscribe', { sub: sub('y/gone'), tz: TZ, rh: 4 });
  await post('/sync', { id: g.data.id, token: g.data.token, tz: TZ, rh: 4, rems: [{ r: 'ci', t: 600, d: 127 }, { r: 'h:a', t: 600, d: 127 }] });
  sql(`UPDATE reminders SET next_due = ${Date.now() - 1000} WHERE device = '${g.data.id}'`);
  await cron(); await sleep(500);
  for (const t of ['devices WHERE id', 'reminders WHERE device', 'log WHERE device']) assert.equal(sql(`SELECT COUNT(*) AS n FROM ${t} = '${g.data.id}'`)[0].n, 0, t);
});
await test('signing up again with the same push address replaces the old sign-up', async () => {
  const r = await post('/subscribe', { sub: sub('dev1b'), tz: TZ, rh: 4 });
  assert.equal((await post('/sync', { id: dev.id, token: dev.token })).status, 401);
  dev = r.data;
});
await test('unsubscribe forgets everything', async () => {
  await post('/sync', { id: dev.id, token: dev.token, tz: TZ, rh: 4, rems: [{ r: 'rv', t: 1080, d: 1 }] });
  assert.equal((await post('/unsubscribe', { id: dev.id, token: dev.token })).status, 200);
  assert.equal(sql(`SELECT COUNT(*) AS n FROM devices WHERE id = '${dev.id}'`)[0].n, 0);
  assert.equal(sql(`SELECT COUNT(*) AS n FROM reminders WHERE device = '${dev.id}'`)[0].n, 0);
  assert.equal(sql(`SELECT COUNT(*) AS n FROM log WHERE device = '${dev.id}'`)[0].n, 0);
});

server.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
