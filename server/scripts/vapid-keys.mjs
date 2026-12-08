// Makes a new VAPID key pair (P-256). Prints JSON: { publicKey, privateKey }, both base64url.
// The public key goes in wrangler.jsonc; the private key goes straight into `wrangler secret put VAPID_PRIVATE`.
const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const jwk = await crypto.subtle.exportKey('jwk', k.privateKey);
const raw = new Uint8Array(await crypto.subtle.exportKey('raw', k.publicKey));
const b64u = b => Buffer.from(b).toString('base64url');
process.stdout.write(JSON.stringify({ publicKey: b64u(raw), privateKey: jwk.d }));
