/* Time-zone maths for reminders. A reminder is "minute of the day" plus a set of weekdays, in the phone's time zone.
   Uses Intl, which knows every time zone and its daylight-saving rules. */
const WD = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const fmts = new Map();
function fmt(tz) {
  let f = fmts.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', weekday: 'short',
      year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric'
    });
    fmts.set(tz, f);
  }
  return f;
}

export function validTz(tz) {
  if (typeof tz !== 'string' || !tz || tz.length > 64) return false;
  try { fmt(tz); return true; } catch (e) { return false; }
}

// What the wall clock shows in tz at instant ts.
export function parts(ts, tz) {
  const o = {};
  for (const p of fmt(tz).formatToParts(new Date(ts))) o[p.type] = p.value;
  return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour % 24, mi: +o.minute, s: +o.second, wd: WD[o.weekday] };
}

const offset = (ts, tz) => { const p = parts(ts, tz); return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(ts / 1000) * 1000; };

// The instant when the wall clock in tz shows that date and minute of the day.
// In the hour skipped by a daylight-saving change, it lands an hour early or late, which is fine for a reminder.
export function wallToUtc(y, m, d, min, tz) {
  const guess = Date.UTC(y, m - 1, d, Math.floor(min / 60), min % 60);
  return guess - offset(guess - offset(guess, tz), tz);
}

// The first time after `after` that a reminder at `min` minutes past midnight, on the weekdays in `mask`
// (bit 0 = Sunday ... bit 6 = Saturday), goes off. Null when no day is picked.
export function nextDue(min, mask, tz, after) {
  if (!(mask & 127)) return null;
  const p = parts(after, tz);
  for (let i = 0; i < 9; i++) {
    const day = new Date(Date.UTC(p.y, p.m - 1, p.d + i));
    if (!((mask >> day.getUTCDay()) & 1)) continue;
    const t = wallToUtc(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), min, tz);
    if (t > after) return t;
  }
  return null;
}

// The app's idea of "which day is it": the day starts at resetHour (4 am by default), not midnight.
export function dayKey(ts, tz, rh) {
  const p = parts(ts - rh * 36e5, tz);
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}
