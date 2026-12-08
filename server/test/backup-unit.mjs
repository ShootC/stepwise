// Tests for the app's backup encryption (../../backup-crypto.js). Run: node test/backup-unit.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
require('../../backup-crypto.js');
const C = globalThis.StepwiseCrypt;

let pass = 0, fail = 0;
async function t(name, fn) {
  try { await fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.stack || e)); }
}

const sample = () => ({
  v: 2, setupDone: true, habits: [{ id: 'h1', name: 'Vape', icon: '💨', days: { '2026-12-01': 12, '2026-12-02': 9 } }],
  extras: { journal: [{ t: 1765000000000, text: 'Hard day. Went for a walk instead — it helped. 🙂 «quotes» and ünïcödé' }] }
});

console.log('Recovery codes');
await t('new codes are 24 characters from the alphabet and pass their own check', () => {
  for (let i = 0; i < 2000; i++) {
    const c = C.newCode();
    assert.equal(c.length, 24);
    assert.ok([...c].every(ch => C.ALPHA.includes(ch)), c);
    assert.deepEqual(C.parseCode(c), { code: c });
  }
});
await t('codes never contain I, L, O or U', () => {
  for (let i = 0; i < 2000; i++) assert.ok(!/[ILOU]/.test(C.newCode()));
});
await t('random characters are evenly spread', () => {
  const n = new Array(32).fill(0), N = 4000;
  for (let i = 0; i < N; i++) for (const ch of C.newCode().slice(0, 23)) n[C.ALPHA.indexOf(ch)]++;
  const exp = N * 23 / 32;
  for (const c of n) assert.ok(Math.abs(c - exp) < exp * 0.12, `count ${c} vs ${exp}`);
});
await t('formatting groups by 4 and parsing accepts dashes, spaces, lower case and look-alikes', () => {
  const c = C.newCode(), f = C.fmtCode(c);
  assert.match(f, /^([0-9A-Z]{4}-){5}[0-9A-Z]{4}$/);
  assert.equal(C.parseCode(f).code, c);
  assert.equal(C.parseCode(' ' + f.toLowerCase().replace(/-/g, ' ') + ' ').code, c);
  const withO = c.replace(/0/g, 'O').replace(/1/g, 'l');
  assert.equal(C.parseCode(withO).code, c);
});
await t('wrong length, bad characters and empty input are refused', () => {
  const c = C.newCode();
  assert.equal(C.parseCode('').error, 'empty');
  assert.equal(C.parseCode(c.slice(1)).error, 'length');
  assert.equal(C.parseCode(c + 'A').error, 'length');
  assert.equal(C.parseCode('U' + c.slice(1)).error, 'chars');
});
await t('a single wrong character is caught (except the 0/Z pair)', () => {
  let tried = 0, missed = 0;
  for (let k = 0; k < 300; k++) {
    const c = C.newCode();
    for (let i = 0; i < 24; i++) for (const ch of C.ALPHA) {
      if (ch === c[i]) continue;
      tried++;
      const bad = c.slice(0, i) + ch + c.slice(i + 1);
      if (!C.parseCode(bad).error) {
        missed++;
        assert.ok((c[i] === '0' && ch === 'Z') || (c[i] === 'Z' && ch === '0'), `missed ${c} -> ${bad}`);
      }
    }
  }
  // Only 0<->Z slips through: about 1.5 of a code's 24 characters are 0 or Z, each with 1 miss out of 24 * 31
  // tries, so the expected rate is 1.5 / 744 = 0.2%. Allow for chance on top of that.
  assert.ok(missed / tried < 0.003, `${missed} of ${tried} missed`);
});
await t('two swapped neighbours are caught (except the 0/Z pair)', () => {
  let tried = 0, missed = 0;
  for (let k = 0; k < 2000; k++) {
    const c = C.newCode();
    for (let i = 0; i < 22; i++) {
      if (c[i] === c[i + 1]) continue;
      tried++;
      const bad = c.slice(0, i) + c[i + 1] + c[i] + c.slice(i + 2);
      if (!C.parseCode(bad).error) {
        missed++;
        assert.ok([c[i], c[i + 1]].sort().join('') === '0Z', `missed ${c} -> ${bad}`);
      }
    }
  }
  assert.ok(missed / tried < 0.003, `${missed} of ${tried} missed`);
});

console.log('Keys');
await t('the same code always gives the same id and access value', async () => {
  const c = C.newCode(), a = await C.keysFor(c), b = await C.keysFor(c);
  assert.equal(a.id, b.id); assert.equal(a.auth, b.auth);
  assert.match(a.id, /^[A-Za-z0-9_-]{22}$/);
  assert.match(a.auth, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(a.id, a.auth.slice(0, 22));
});
await t('different codes give different ids', async () => {
  const ids = new Set();
  for (let i = 0; i < 200; i++) ids.add((await C.keysFor(C.newCode())).id);
  assert.equal(ids.size, 200);
});
await t('the encryption key cannot be read out', async () => {
  const k = await C.keysFor(C.newCode());
  assert.equal(k.key.extractable, false);
  await assert.rejects(crypto.subtle.exportKey('raw', k.key));
});

console.log('Sealing');
await t('seal then open gives back the same data, including emoji and accents', async () => {
  const k = await C.keysFor(C.newCode()), d = sample();
  const s = await C.seal(k, d);
  assert.match(s, /^[A-Za-z0-9_-]+$/);
  assert.deepEqual(await C.open(k, s), d);
});
await t('sealing twice gives different text (fresh IV each time)', async () => {
  const k = await C.keysFor(C.newCode()), d = sample();
  assert.notEqual(await C.seal(k, d), await C.seal(k, d));
});
await t('the sealed text does not contain the data in readable form', async () => {
  const k = await C.keysFor(C.newCode()), s = await C.seal(k, sample(), { noZip: true });
  const raw = Buffer.from(C.b64u.dec(s)).toString('latin1');
  assert.ok(!raw.includes('Vape') && !raw.includes('walk'));
});
await t('compression makes repetitive data much smaller', async () => {
  const k = await C.keysFor(C.newCode());
  const big = { days: Object.fromEntries(Array.from({ length: 3000 }, (_, i) => [`2026-${String(i % 12 + 1).padStart(2, '0')}-${i}`, { n: i % 20, note: 'felt okay' }])) };
  const z = await C.seal(k, big), plain = await C.seal(k, big, { noZip: true });
  assert.ok(z.length < plain.length / 4, `${z.length} vs ${plain.length}`);
  assert.deepEqual(await C.open(k, z), big);
  assert.deepEqual(await C.open(k, plain), big);
});
await t('a different code cannot open it', async () => {
  const k = await C.keysFor(C.newCode()), k2 = await C.keysFor(C.newCode());
  await assert.rejects(C.open(k2, await C.seal(k, sample())));
});
await t('a changed byte anywhere is refused', async () => {
  const k = await C.keysFor(C.newCode()), s = C.b64u.dec(await C.seal(k, sample()));
  for (const i of [1, 2, 13, 14, 20, s.length - 1]) {
    const b = s.slice(); b[i] ^= 1;
    await assert.rejects(C.open(k, C.b64u.enc(b)), `byte ${i}`);
  }
});
await t('a copy moved to a different backup id is refused', async () => {
  const k = await C.keysFor(C.newCode()), s = await C.seal(k, sample());
  await assert.rejects(C.open({ id: (await C.keysFor(C.newCode())).id, key: k.key }, s));
});
await t('garbage and other formats are refused', async () => {
  const k = await C.keysFor(C.newCode());
  await assert.rejects(C.open(k, 'AAAA'));
  const s = C.b64u.dec(await C.seal(k, sample())); s[0] = 2;
  await assert.rejects(C.open(k, C.b64u.enc(s)));
});
await t('about 1 MB of data seals and opens in reasonable time', async () => {
  const k = await C.keysFor(C.newCode());
  const words = 'walk breathe water sleep tea read call stretch write rest'.split(' ');
  const journal = Array.from({ length: 6000 }, (_, i) => ({ t: 1.7e12 + i * 864e5, text: Array.from({ length: 30 }, (_, j) => words[(i * 7 + j * 3) % words.length]).join(' ') + ' ' + i }));
  const d = { extras: { journal } };
  const t0 = Date.now(), s = await C.seal(k, d), t1 = Date.now();
  assert.deepEqual(await C.open(k, s), d);
  const t2 = Date.now();
  assert.ok(JSON.stringify(d).length > 1e6);
  assert.ok(t1 - t0 < 3000 && t2 - t1 < 3000, `${t1 - t0} ms, ${t2 - t1} ms`);
  console.log(`       ${(JSON.stringify(d).length / 1e6).toFixed(1)} MB of JSON -> ${(s.length / 1e3).toFixed(0)} KB sealed, ${t1 - t0} ms / ${t2 - t1} ms`);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
