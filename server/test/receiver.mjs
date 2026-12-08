// The phone's side of Web Push, for tests: makes subscription keys and decrypts messages.
import { b64u, concat } from '../src/webpush.js';

const enc = new TextEncoder();
const ECDH = { name: 'ECDH', namedCurve: 'P-256' };

async function hkdf(salt, ikm, info, len) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, len * 8));
}

export async function keysFrom(pubB64, dB64) {
  const pub = b64u.dec(pubB64);
  const jwk = { kty: 'EC', crv: 'P-256', x: b64u.enc(pub.slice(1, 33)), y: b64u.enc(pub.slice(33)), d: dB64, ext: true };
  return {
    privateKey: await crypto.subtle.importKey('jwk', jwk, ECDH, true, ['deriveBits']),
    publicKey: await crypto.subtle.importKey('raw', pub, ECDH, true, [])
  };
}

export async function newPhone() {
  const keys = await crypto.subtle.generateKey(ECDH, true, ['deriveBits']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return { keys, p256dh: b64u.enc(pub), auth: b64u.enc(auth) };
}

export async function decrypt(body, phone) {
  const b = body instanceof Uint8Array ? body : new Uint8Array(body);
  const salt = b.slice(0, 16), idlen = b[20], asPublic = b.slice(21, 21 + idlen), ct = b.slice(21 + idlen);
  const rs = new DataView(b.buffer, b.byteOffset).getUint32(16);
  if (rs !== 4096) throw new Error('unexpected record size ' + rs);
  const ua = b64u.dec(phone.p256dh);
  const asKey = await crypto.subtle.importKey('raw', asPublic, ECDH, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey }, phone.keys.privateKey, 256));
  const ikm = await hkdf(b64u.dec(phone.auth), ecdh, concat(enc.encode('WebPush: info\0'), ua, asPublic), 32);
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, ct));
  let i = plain.length - 1;
  while (i >= 0 && plain[i] === 0) i--;
  if (plain[i] !== 2) throw new Error('missing padding delimiter');
  return new TextDecoder().decode(plain.slice(0, i));
}

// Checks a VAPID Authorization header the way a push service would. Returns the token's claims.
export async function checkVapid(header, expectKey) {
  const m = /^vapid t=([^,]+), k=(.+)$/.exec(header || '');
  if (!m) throw new Error('bad Authorization header: ' + header);
  const [h, c, s] = m[1].split('.');
  if (expectKey && m[2] !== expectKey) throw new Error('wrong VAPID key');
  const pub = await crypto.subtle.importKey('raw', b64u.dec(m[2]), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, b64u.dec(s), enc.encode(`${h}.${c}`));
  if (!ok) throw new Error('VAPID signature does not verify');
  const head = JSON.parse(new TextDecoder().decode(b64u.dec(h)));
  if (head.alg !== 'ES256') throw new Error('wrong alg');
  return JSON.parse(new TextDecoder().decode(b64u.dec(c)));
}
