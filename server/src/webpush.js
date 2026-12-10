/* Web Push with nothing but WebCrypto, so it runs on Cloudflare Workers and in Node for tests.
   RFC 8291: the message is encrypted so only the phone can read it (aes128gcm).
   RFC 8292: VAPID, a signed token that proves the message comes from this server. */
const enc = new TextEncoder();

export const b64u = {
  enc(buf) {
    const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  },
  dec(str) {
    const s = String(str).replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(s + '==='.slice((s.length + 3) % 4));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
};

export function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

async function hkdf(salt, ikm, info, len) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, len * 8));
}

const RS = 4096;
export const MAX_PAYLOAD = RS - 86 - 16 - 1;

/* Encrypts one push message for a subscription's p256dh and auth keys.
   opts.salt and opts.asKeys are only for the RFC test vector; normally both are random. */
export async function encrypt(payload, p256dh, auth, opts = {}) {
  const ua = typeof p256dh === 'string' ? b64u.dec(p256dh) : p256dh;
  const secret = typeof auth === 'string' ? b64u.dec(auth) : auth;
  if (ua.length !== 65 || ua[0] !== 4) throw new Error('Bad p256dh key');
  if (secret.length !== 16) throw new Error('Bad auth secret');
  const data = typeof payload === 'string' ? enc.encode(payload) : payload;
  if (data.length > MAX_PAYLOAD) throw new Error('Payload too large');

  const asKeys = opts.asKeys || await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', asKeys.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', ua, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, asKeys.privateKey, 256));

  const ikm = await hkdf(secret, ecdh, concat(enc.encode('WebPush: info\0'), ua, asPublic), 32);
  const salt = opts.salt || crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);

  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(data, new Uint8Array([2]))));

  const header = new Uint8Array(86);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, RS);
  header[20] = 65;
  header.set(asPublic, 21);
  return concat(header, ct);
}

/* VAPID keys: publicKey is the raw 65-byte P-256 point and privateKey the 32-byte "d", both base64url. */
const keyCache = new Map();
async function signingKey(v) {
  let k = keyCache.get(v.publicKey);
  if (!k) {
    const pub = b64u.dec(v.publicKey);
    k = await crypto.subtle.importKey('jwk', {
      kty: 'EC', crv: 'P-256', d: v.privateKey, x: b64u.enc(pub.slice(1, 33)), y: b64u.enc(pub.slice(33, 65)), ext: false
    }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    keyCache.set(v.publicKey, k);
  }
  return k;
}

// One signed token per push service, reused until an hour before it expires.
const jwtCache = new Map();
export async function vapidHeader(endpoint, v, now = Date.now()) {
  const aud = new URL(endpoint).origin;
  const ck = aud + '|' + v.publicKey;
  const hit = jwtCache.get(ck);
  if (hit && hit.until > now + 36e5) return hit.header;
  const exp = Math.floor(now / 1000) + 12 * 3600;
  const head = b64u.enc(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = b64u.enc(enc.encode(JSON.stringify({ aud, exp, sub: v.subject })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, await signingKey(v), enc.encode(`${head}.${body}`));
  const header = `vapid t=${head}.${body}.${b64u.enc(sig)}, k=${v.publicKey}`;
  jwtCache.set(ck, { header, until: exp * 1000 });
  return header;
}

/* Only the real push services. Anything else is refused, so the server can't be used to send requests elsewhere. */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/, /^push\.services\.mozilla\.com$/,
  /^web\.push\.apple\.com$/, /\.push\.apple\.com$/,
  /\.notify\.windows\.com$/
];
export function okEndpoint(s, devOrigin) {
  if (typeof s !== 'string' || s.length > 1000) return false;
  let u;
  try { u = new URL(s); } catch (e) { return false; }
  // Local testing only: DEV_PUSH_ORIGIN in .dev.vars points at a fake push service. Never set when deployed.
  if (devOrigin && u.origin === devOrigin) return true;
  return u.protocol === 'https:' && !u.username && !u.password && (!u.port || u.port === '443') && PUSH_HOSTS.some(r => r.test(u.hostname));
}

const SLOW = 10000;   // give up on a push service that doesn't answer within 10 seconds
/* Sends one message. Returns the push service's HTTP status (201 means accepted). */
export async function sendPush(sub, payload, v, opt = {}) {
  const body = await encrypt(JSON.stringify(payload), sub.p256dh, sub.auth);
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await vapidHeader(sub.endpoint, v),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(opt.ttl == null ? 1800 : opt.ttl),
      Urgency: opt.urgency || 'high'
    },
    body,
    signal: AbortSignal.timeout(SLOW)
  });
  try { if (res.body) await res.body.cancel(); } catch (e) { /* ignore */ }
  return res.status;
}
