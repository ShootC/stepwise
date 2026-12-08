-- Stepwise backup. One row per backup in `backups`, up to 14 encrypted copies in `copies` (one per day).
CREATE TABLE IF NOT EXISTS backups (
  id TEXT PRIMARY KEY,           -- made from the recovery code on the phone
  auth_hash TEXT NOT NULL,       -- SHA-256 of the access value, also made from the code
  phone TEXT NOT NULL,           -- random id of the phone that last uploaded (another phone must take over to upload)
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS backups_updated ON backups (updated);

CREATE TABLE IF NOT EXISTS copies (
  id TEXT NOT NULL,
  day TEXT NOT NULL,             -- the phone's date, YYYY-MM-DD
  at INTEGER NOT NULL,
  size INTEGER NOT NULL,
  data TEXT NOT NULL,            -- encrypted, base64url. Kept last so listing copies doesn't read it.
  PRIMARY KEY (id, day)
);
