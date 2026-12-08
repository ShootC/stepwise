/* Stepwise backup encryption. Runs on the phone; the backup server never sees the recovery code or the key.

   Recovery code: 24 characters from Crockford's base32 alphabet (no I, L, O or U), shown as 6 groups of 4.
   23 are random (115 bits); the last is a check character, so most typos are caught before asking the server.

   From the code, HKDF-SHA256 makes three separate values:
     id   (16 bytes)  names the backup on the server
     auth (32 bytes)  proves the right to read or change it; the server keeps only its SHA-256
     key  (AES-256)   locks the backup; it never leaves the phone

   A sealed backup: [1][flags][12-byte IV][AES-GCM ciphertext and tag], sent as base64url.
   flags bit 0 means the data was gzip-compressed before locking. The id is bound in as associated data,
   so a copy can't be swapped into a different backup. */
'use strict';
(function (root) {
  const ALPHA = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  const LEN = 24;
  const SALT = 'stepwise-backup-v1';
  const te = new TextEncoder(), td = new TextDecoder();
  const subtle = () => root.crypto.subtle;

  const b64u = {
    enc(bytes) {
      const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      let s = '';
      for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
      return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    },
    dec(str) {
      const t = String(str).replace(/-/g, '+').replace(/_/g, '/');
      const s = atob(t + '==='.slice((t.length + 3) % 4));
      const out = new Uint8Array(s.length);
      for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
      return out;
    }
  };

  const check = vals => ALPHA[vals.reduce((a, v, i) => a + (i + 1) * v, 0) % 31];

  function newCode() {
    const r = root.crypto.getRandomValues(new Uint8Array(LEN - 1));
    const vals = Array.from(r, b => b & 31); // 256 is a multiple of 32, so every character is equally likely
    return vals.map(v => ALPHA[v]).join('') + check(vals);
  }
  const fmtCode = c => String(c).match(/.{1,4}/g).join('-');

  // Reads a code typed or pasted by the user. Returns { code } or { error: 'empty' | 'length' | 'chars' | 'typo' }.
  function parseCode(input) {
    const s = String(input || '').toUpperCase().replace(/[\s\-_.]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
    if (!s) return { error: 'empty' };
    if (s.length !== LEN) return { error: 'length' };
    const vals = Array.from(s, ch => ALPHA.indexOf(ch));
    if (vals.some(v => v < 0)) return { error: 'chars' };
    if (check(vals.slice(0, LEN - 1)) !== s[LEN - 1]) return { error: 'typo' };
    return { code: s };
  }

  async function keysFor(code) {
    const base = await subtle().importKey('raw', te.encode(code), 'HKDF', false, ['deriveBits', 'deriveKey']);
    const hk = info => ({ name: 'HKDF', hash: 'SHA-256', salt: te.encode(SALT), info: te.encode(info) });
    const id = b64u.enc(await subtle().deriveBits(hk('id'), base, 128));
    const auth = b64u.enc(await subtle().deriveBits(hk('auth'), base, 256));
    const key = await subtle().deriveKey(hk('key'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    return { id, auth, key };
  }

  async function pipe(bytes, stream) {
    const out = new Response(new Blob([bytes]).stream().pipeThrough(stream));
    return new Uint8Array(await out.arrayBuffer());
  }
  const canZip = () => typeof root.CompressionStream === 'function' && typeof root.DecompressionStream === 'function';

  // Locks any JSON-able value. Returns base64url text.
  async function seal(keys, value, opts) {
    let data = te.encode(JSON.stringify(value)), flags = 0;
    if (canZip() && !(opts && opts.noZip)) { data = await pipe(data, new root.CompressionStream('gzip')); flags |= 1; }
    const iv = root.crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: te.encode('stepwise-backup:' + keys.id) }, keys.key, data));
    const out = new Uint8Array(2 + 12 + ct.length);
    out[0] = 1; out[1] = flags; out.set(iv, 2); out.set(ct, 14);
    return b64u.enc(out);
  }

  // Unlocks a sealed backup. Throws if the key is wrong or the copy was changed.
  async function open(keys, text) {
    const b = b64u.dec(text);
    if (b.length < 14 + 16 || b[0] !== 1) throw new Error('Not a Stepwise backup');
    const flags = b[1], iv = b.subarray(2, 14), ct = b.subarray(14);
    let data = new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv, additionalData: te.encode('stepwise-backup:' + keys.id) }, keys.key, ct));
    if (flags & 1) {
      if (!canZip()) throw new Error('This browser cannot unpack the backup');
      data = await pipe(data, new root.DecompressionStream('gzip'));
    }
    return JSON.parse(td.decode(data));
  }

  const hash = async s => b64u.enc(await subtle().digest('SHA-256', te.encode(s)));
  const randomId = () => b64u.enc(root.crypto.getRandomValues(new Uint8Array(16)));

  root.StepwiseCrypt = { newCode, fmtCode, parseCode, keysFor, seal, open, hash, randomId, b64u, ALPHA, LEN };
})(typeof window !== 'undefined' ? window : globalThis);
