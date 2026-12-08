# Stepwise reminder server

A small Cloudflare Worker that sends Stepwise's push reminders. It runs on the Workers free plan.

## What it knows

For each phone that turns reminders on, the D1 database holds:

- the push address the browser gave it (at Google, Mozilla, Apple or Microsoft) and the browser's two encryption keys
- the phone's time zone and the hour its day starts
- each reminder as a random id (like `h:lx3k9a2f` or `ci`), a time and a set of weekdays
- whether a reminder is already done today, and a one-off "remind me later" time
- a hash of the phone's secret token (the token itself is never stored)

It never sees habit names, notes, the journal or any numbers. A push message carries only `{ r: <reminder id>, at: <due time> }`, encrypted so only the phone can read it. The phone writes the words when it arrives (see `sw.js`). Request logs are turned off. Phones that haven't checked in for 90 days are removed.

## How it works

- `src/index.js`: the routes (`/subscribe`, `/sync`, `/snooze`, `/test`, `/unsubscribe`, `/key`) and the every-minute cron job. Only https://shootc.github.io may call it (CORS), sign-ups are rate limited, and it only sends to known push services.
- `src/webpush.js`: message encryption (RFC 8291, aes128gcm) and VAPID signing (RFC 8292), with WebCrypto and no libraries.
- `src/when.js`: the next time a reminder goes off, in the phone's time zone, including daylight-saving changes.
- `schema.sql`: the two tables.

A reminder more than 30 minutes late (for example after an outage) is dropped rather than sent late. If a push service says a subscription is gone, the phone's data is deleted.

## Tests

```
npm install
npm test
```

Checks the encryption byte for byte against the example in RFC 8291, VAPID signatures, the push-address allowlist, and 5,000 random reminder times across time zones.

End to end, on this computer:

```
node scripts/vapid-keys.mjs     # make test keys; put them in .dev.vars (see below)
npx wrangler d1 execute stepwise-reminders --local --file schema.sql
npx wrangler dev --test-scheduled --port 8787 --ip 127.0.0.1
node test/e2e.mjs               # in another terminal
```

`.dev.vars` (never committed) holds `VAPID_PUBLIC`, `VAPID_PRIVATE`, `ALLOWED_ORIGINS=http://localhost:8766,http://localhost:8765` and `DEV_PUSH_ORIGIN=http://127.0.0.1:9999`, which lets the test use a stand-in push service. `DEV_PUSH_ORIGIN` must never be set on the deployed Worker.

## Deploying

```
npx wrangler login
npx wrangler d1 create stepwise-reminders            # put the database_id in wrangler.jsonc
npx wrangler d1 execute stepwise-reminders --remote --file schema.sql
node scripts/vapid-keys.mjs                          # public key into wrangler.jsonc vars, private key as the secret below
npx wrangler secret put VAPID_PRIVATE
npx wrangler deploy
```

Then set `SERVER` in `../reminders.js` to the Worker's URL. Changing the VAPID keys later is safe: phones notice the new key on their next sync and sign up again.
