// Unit tests: encryption against the RFC 8291 example, VAPID signing, push-address checks and time-zone maths.
// Run: npm test
import assert from 'node:assert/strict';
import { b64u, encrypt, vapidHeader, okEndpoint } from '../src/webpush.js';
import { nextDue, dayKey, parts, validTz } from '../src/when.js';
import { keysFrom, newPhone, decrypt, checkVapid } from './receiver.mjs';

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok   ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e && e.message)); }
}

console.log('Encryption (RFC 8291)');
const V = {
  plaintext: 'V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24',
  as_public: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  as_private: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  ua_public: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  ua_private: 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  header: 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  ciphertext: '8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ'
};
await test('matches the RFC 8291 Appendix A example byte for byte', async () => {
  const asKeys = await keysFrom(V.as_public, V.as_private);
  const out = await encrypt(b64u.dec(V.plaintext), V.ua_public, V.auth, { salt: b64u.dec(V.salt), asKeys });
  assert.equal(b64u.enc(out.slice(0, 86)), V.header);
  assert.equal(b64u.enc(out.slice(86)), V.ciphertext);
});
await test('the example decrypts back with the phone key', async () => {
  const asKeys = await keysFrom(V.as_public, V.as_private);
  const out = await encrypt(b64u.dec(V.plaintext), V.ua_public, V.auth, { salt: b64u.dec(V.salt), asKeys });
  const phone = { keys: await keysFrom(V.ua_public, V.ua_private), p256dh: V.ua_public, auth: V.auth };
  assert.equal(await decrypt(out, phone), 'When I grow up, I want to be a watermelon');
});
await test('a fresh message round-trips with random keys and salt', async () => {
  const phone = await newPhone();
  const msg = JSON.stringify({ r: 'h:abc123', at: Date.now() });
  const a = await encrypt(msg, phone.p256dh, phone.auth), b = await encrypt(msg, phone.p256dh, phone.auth);
  assert.equal(await decrypt(a, phone), msg);
  assert.notEqual(b64u.enc(a), b64u.enc(b), 'two encryptions of the same message should differ');
});
await test('refuses bad keys and oversized messages', async () => {
  const phone = await newPhone();
  await assert.rejects(encrypt('x', 'AAAA', phone.auth));
  await assert.rejects(encrypt('x', phone.p256dh, 'AAAA'));
  await assert.rejects(encrypt('x'.repeat(4000), phone.p256dh, phone.auth));
});

console.log('VAPID (RFC 8292)');
await test('signs a token the push service can verify', async () => {
  const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const v = { publicKey: b64u.enc(await crypto.subtle.exportKey('raw', k.publicKey)), privateKey: (await crypto.subtle.exportKey('jwk', k.privateKey)).d, subject: 'https://shootc.github.io/stepwise/' };
  const now = Date.now();
  const h = await vapidHeader('https://fcm.googleapis.com/fcm/send/abc:def', v, now);
  const claims = await checkVapid(h, v.publicKey);
  assert.equal(claims.aud, 'https://fcm.googleapis.com');
  assert.equal(claims.sub, v.subject);
  assert.ok(claims.exp * 1000 > now + 11 * 36e5 && claims.exp * 1000 <= now + 12 * 36e5 + 1000, 'expires in about 12 hours');
  assert.equal(await vapidHeader('https://fcm.googleapis.com/fcm/send/other', v, now + 1000), h, 'reused for the same service');
  const moz = await checkVapid(await vapidHeader('https://updates.push.services.mozilla.com/wpush/v2/x', v, now), v.publicKey);
  assert.equal(moz.aud, 'https://updates.push.services.mozilla.com');
});

console.log('Push addresses');
await test('only real push services are allowed', () => {
  const yes = ['https://fcm.googleapis.com/fcm/send/abc', 'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://web.push.apple.com/QK2x', 'https://wns2-by3p.notify.windows.com/w/?token=abc'];
  const no = ['http://fcm.googleapis.com/fcm/send/abc', 'https://evil.example/fcm', 'https://fcm.googleapis.com.evil.example/x',
    'https://user:pw@fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'https://127.0.0.1/x', 'javascript:alert(1)', '', null, 42,
    'https://notify.windows.com.evil.example/x', 'https://' + 'a'.repeat(1000) + '.fcm.googleapis.com/'];
  for (const u of yes) assert.ok(okEndpoint(u), u);
  for (const u of no) assert.ok(!okEndpoint(u), String(u));
  assert.ok(okEndpoint('http://127.0.0.1:9999/push/x', 'http://127.0.0.1:9999'), 'dev origin when set');
  assert.ok(!okEndpoint('http://127.0.0.1:9999/push/x'), 'dev origin when not set');
});

console.log('Time zones');
const iso = t => new Date(t).toISOString().slice(0, 16) + 'Z';
const at = s => Date.parse(s);
const ALL = 127, WEEKDAYS = 0b0111110, SUN = 1;
await test('time zone names', () => {
  assert.ok(validTz('America/New_York') && validTz('Asia/Kolkata') && validTz('UTC'));
  assert.ok(!validTz('Mars/Base') && !validTz('') && !validTz(null) && !validTz('x'.repeat(80)));
});
await test('daily 7:30 across the spring daylight-saving change (New York)', () => {
  assert.equal(iso(nextDue(450, ALL, 'America/New_York', at('2026-03-07T20:00Z'))), '2026-03-08T11:30Z');
  assert.equal(iso(nextDue(450, ALL, 'America/New_York', at('2026-03-08T12:00Z'))), '2026-03-09T11:30Z');
  assert.equal(iso(nextDue(450, ALL, 'America/New_York', at('2026-03-06T20:00Z'))), '2026-03-07T12:30Z');
});
await test('daily 7:30 across the autumn change (New York)', () => {
  assert.equal(iso(nextDue(450, ALL, 'America/New_York', at('2026-10-31T20:00Z'))), '2026-11-01T12:30Z');
  assert.equal(iso(nextDue(450, ALL, 'America/New_York', at('2026-10-30T20:00Z'))), '2026-10-31T11:30Z');
});
await test('a time inside the skipped hour still goes off once, an hour early or late', () => {
  const t = nextDue(150, ALL, 'America/New_York', at('2026-03-07T20:00Z'));
  assert.ok(['2026-03-08T06:30Z', '2026-03-08T07:30Z'].includes(iso(t)), iso(t));
  const t2 = nextDue(150, ALL, 'America/New_York', t);
  assert.equal(iso(t2), '2026-03-09T06:30Z');
});
await test('weekdays only: Friday evening jumps to Monday', () => {
  assert.equal(iso(nextDue(450, WEEKDAYS, 'America/New_York', at('2026-12-12T01:00Z'))), '2026-12-14T12:30Z');
});
await test('Sundays only', () => {
  assert.equal(iso(nextDue(18 * 60, SUN, 'Europe/London', at('2026-12-07T09:00Z'))), '2026-12-13T18:00Z');
  assert.equal(iso(nextDue(18 * 60, SUN, 'Europe/London', at('2026-12-13T18:00Z'))), '2026-12-20T18:00Z');
});
await test('half-hour and 45-minute zones', () => {
  assert.equal(iso(nextDue(21 * 60, ALL, 'Asia/Kolkata', at('2026-12-07T00:00Z'))), '2026-12-07T15:30Z');
  assert.equal(iso(nextDue(9 * 60, ALL, 'Pacific/Chatham', at('2026-12-07T00:00Z'))), '2026-12-07T19:15Z');
  assert.equal(iso(nextDue(8 * 60, ALL, 'Australia/Lord_Howe', at('2026-12-07T00:00Z'))), '2026-12-07T21:00Z');
});
await test('no days picked means never', () => { assert.equal(nextDue(450, 0, 'UTC', Date.now()), null); });
await test('"today" starts at 4 am like the app', () => {
  assert.equal(dayKey(at('2026-12-08T06:00Z'), 'America/New_York', 4), '2026-12-07');
  assert.equal(dayKey(at('2026-12-08T10:00Z'), 'America/New_York', 4), '2026-12-08');
  assert.equal(dayKey(at('2026-12-08T06:00Z'), 'America/New_York', 0), '2026-12-08');
});
await test('5,000 random reminders land on the right minute and weekday', () => {
  const zones = ['America/New_York', 'America/Los_Angeles', 'Europe/London', 'Europe/Berlin', 'Asia/Kolkata', 'Asia/Tokyo',
    'Australia/Sydney', 'Australia/Lord_Howe', 'Pacific/Chatham', 'America/Sao_Paulo', 'Africa/Cairo', 'America/St_Johns', 'UTC'];
  let seed = 7;
  const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let i = 0; i < 5000; i++) {
    const tz = zones[rnd(zones.length)], min = rnd(1440), mask = 1 + rnd(127);
    const after = at('2026-01-01T00:00Z') + rnd(365) * 864e5 + rnd(1440) * 6e4;
    const t = nextDue(min, mask, tz, after);
    assert.ok(t > after && t - after <= 8 * 864e5, `${tz} ${min} ${mask} ${iso(after)} -> ${iso(t)}`);
    const p = parts(t, tz), got = p.h * 60 + p.mi;
    // Only a time in a skipped daylight-saving hour may move, and then by at most an hour.
    assert.ok(got === min || Math.abs(got - min) <= 60, `${tz} wanted ${min} got ${got} on ${iso(t)}`);
    if (got === min) assert.ok((mask >> p.wd) & 1, `${tz} weekday ${p.wd} not in ${mask}`);
    // Nothing earlier was skipped: one minute before t, the next one is t again.
    assert.equal(nextDue(min, mask, tz, t - 6e4), t);
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
