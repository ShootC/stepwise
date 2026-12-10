-- Stepwise reminders. Holds no names, notes or habit details: only where to send a reminder and when.
CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,            -- random id the app picks up when it signs up
  token_hash TEXT NOT NULL,       -- SHA-256 of the device's secret token (the token itself is never stored)
  endpoint TEXT NOT NULL UNIQUE,  -- push address from the browser (Google, Mozilla, Apple or Microsoft)
  p256dh TEXT NOT NULL,           -- the browser's public key, used to encrypt messages
  auth TEXT NOT NULL,             -- the browser's auth secret, used to encrypt messages
  tz TEXT NOT NULL,               -- time zone, like America/New_York
  rh INTEGER NOT NULL DEFAULT 4,  -- hour the app's day starts (4 am by default)
  created INTEGER NOT NULL,
  seen INTEGER NOT NULL,          -- last time the app checked in; devices quiet for 90 days are removed
  last_test INTEGER NOT NULL DEFAULT 0,
  fails INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS reminders (
  device TEXT NOT NULL,
  rid TEXT NOT NULL,              -- h:<habit id> (with @<minutes> when it has several times a day), c:<habit id> (clock out), ci (check-in) or rv (weekly review)
  t INTEGER NOT NULL,             -- minutes after midnight
  days INTEGER NOT NULL,          -- weekdays, bit 0 = Sunday ... bit 6 = Saturday
  done_until TEXT,                -- skip until the end of this day (YYYY-MM-DD), because it's already done
  next_due INTEGER NOT NULL,      -- when it next goes off (ms since 1970)
  snooze INTEGER,                 -- a one-off "remind me later" time
  PRIMARY KEY (device, rid)
);

-- What happened to each reminder that came due, kept for 14 days, so a missing one can be traced.
CREATE TABLE IF NOT EXISTS log (
  device TEXT NOT NULL,
  rid TEXT NOT NULL,              -- as in reminders, or test
  at INTEGER NOT NULL,            -- when it was due
  res TEXT NOT NULL,              -- try, sent, done (skipped), late (skipped) or fail
  tries INTEGER NOT NULL DEFAULT 0,
  status INTEGER NOT NULL DEFAULT 0, -- the push service's last answer
  retry_at INTEGER,               -- when to try again, while res is try
  ts INTEGER NOT NULL,            -- when this was written
  PRIMARY KEY (device, rid, at)
);
CREATE INDEX IF NOT EXISTS log_retry ON log (retry_at) WHERE retry_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS reminders_due ON reminders (next_due);
CREATE INDEX IF NOT EXISTS reminders_snooze ON reminders (snooze);
