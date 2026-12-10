# Stepwise reminder server

A small Cloudflare Worker that sends Stepwise's push reminders. It runs on the Workers free plan.

## What it knows

For each phone that turns reminders on, the D1 database holds:

- the push address the browser gave it (at Google, Mozilla, Apple or Microsoft) and the browser's two encryption keys
- the phone's time zone and the hour its day starts
- each reminder as a random id (like `h:lx3k9a2f` or `ci`), a time and a set of weekdays; a habit with several a day has one per time, like `h:lx3k9a2f@540`
- whether a reminder is already done today, and a one-off "remind me later" time
- a log of reminders that came due in the last 14 days: the id, when it was due, and whether it was sent, skipped or failed
- a hash of the phone's secret token (the token itself is never stored)

It never sees habit names, notes, the journal or any numbers. A push message carries only `{ r: <reminder id>, at: <due time> }`, encrypted so only the phone can read it. The phone writes the words when it arrives (see `sw.js`). Request logs are turned off. Phones that haven't checked in for 90 days are removed.

## How it works

- `src/index.js`: the routes (`/subscribe`, `/sync`, `/snooze`, `/test`, `/log`, `/unsubscribe`, `/key`) and the every-minute cron job. Only https://shootc.github.io may call it (CORS), sign-ups are rate limited, and it only sends to known push services.
- `src/webpush.js`: message encryption (RFC 8291, aes128gcm) and VAPID signing (RFC 8292), with WebCrypto and no libraries.
- `src/when.js`: the next time a reminder goes off, in the phone's time zone, including daylight-saving changes.
- `schema.sql`: the three tables. Every statement is `IF NOT EXISTS`, so running it again only adds what's missing.

If the push service is busy or can't be reached, the reminder is tried again after 1, 2, 5, 10 and then every 15 minutes. A reminder is dropped 2 hours after it was due, and the push service holds it no longer than that for a phone it can't reach. If a push service says a subscription is gone, the phone's data is deleted.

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

# Stepwise backup server

A second, separate Worker (`stepwise-backup`) that keeps encrypted cloud backups. Also on the free plan, with no cron trigger and no secrets.

## What it knows

For each backup, its own D1 database holds:

- an id and a hash of an access value, both made on the phone from the user's recovery code (the code itself never leaves the phone)
- a random id for the phone that last uploaded, so a second phone can't overwrite the backup without taking it over
- up to 14 copies, one per day, each with its date, upload time and size
- each copy's data, locked on the phone with AES-256-GCM under a key made from the recovery code, so the server can't read it

Request logs are turned off. A backup that isn't updated for a year is deleted. Turning cloud backup off in the app deletes the backup and every copy straight away.

## How it works

- `src/backup.js`: the routes. Every call sends `Authorization: Bearer <id>.<access value>`.
  - `POST /put?day=&phone=[&take=1]`, with the locked copy as the body: saves that day's copy, keeps the newest 14 days. Answers 409 if another phone took the backup over, unless `take=1`. At most one upload every 10 seconds per backup; new backups are rate limited per address.
  - `POST /list`, `POST /get?day=`, `POST /delete`.
  - Only https://shootc.github.io may call it (CORS). Copies are limited to 1.9 million base64url characters (about 1.4 MB), under D1's 2 MB row limit.
- `backup-schema.sql`: the two tables.
- `../backup-crypto.js` (in the app): recovery codes, key making (HKDF-SHA256) and locking (gzip, then AES-GCM with the backup id as associated data).

## Tests

`npm test` also runs `test/backup-unit.mjs`: recovery codes and their check character, key making, and locking (round trips, wrong code, changed bytes, a copy moved to another backup).

End to end, on this computer:

```
npx wrangler d1 execute stepwise-backup -c wrangler.backup.jsonc --local --file backup-schema.sql
npx wrangler dev -c wrangler.backup.jsonc --port 8788 --ip 127.0.0.1
node test/backup-e2e.mjs        # in another terminal
```

It uses `ALLOWED_ORIGINS` from the same `.dev.vars`.

## Deploying

```
npx wrangler d1 create stepwise-backup              # put the database_id in wrangler.backup.jsonc
npx wrangler d1 execute stepwise-backup -c wrangler.backup.jsonc --remote --file backup-schema.sql
npx wrangler deploy -c wrangler.backup.jsonc
```

Then set `SERVER` in `../backup.js` to the Worker's URL.
