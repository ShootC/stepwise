/* Stepwise: the rules for limits that adapt. No screens and no saved data here, so scripts/test-limits.js can
   run months of days through them.
   - The limit follows the last 7 finished days: over on 4 or more eases it off to the real average, within it on
     5 or more drops it by about 10%, anything else leaves it alone. One change a week at most.
   - The second line sits a little above the limit: stopping by it is a day "caught", not a day lost.
   - Drinking days: Friday and Saturday, or Sunday in place of one of them that stayed sober. */
(function (root) {
  'use strict';
  const DAYS = 7, EASE = 4, DROP = 5, LAST = 3;
  // Where a limit goes next. When the goal is to quit it stops at 3: from there a quit day works better than 2, 1, 0.
  // Drinking goes on down to 1 instead (last), because stopping on one day can be dangerous.
  const nextDown = (L, target, last = LAST) => Math.max(Math.min(L, target > 0 ? target : last), Math.min(L - 1, Math.round(L * 0.9)));
  const line = L => L + Math.max(2, Math.round(L * 0.2));

  // days: [{ c: count, L: that day's limit, known: false when nothing was logged }], the last 7 finished days.
  // A good day is within the limit it had and within today's, so days under an old, higher limit can't lower it more.
  function judge(days, { limit, top, target, last }) {
    const known = days.filter(d => d.known && d.L != null);
    const over = known.filter(d => d.c > d.L).length, good = known.filter(d => d.c <= Math.min(d.L, limit)).length;
    const avg = known.length ? Math.round(known.reduce((n, d) => n + d.c, 0) / known.length) : 0;
    let act = '', to = limit;
    if (over >= EASE) { to = Math.min(Math.max(top, limit), Math.max(limit + 1, avg)); if (to > limit) act = 'ease'; }
    else if (good >= DROP) { to = nextDown(limit, target, last); if (to < limit) act = 'drop'; }
    return { over, good, known: known.length, avg, act, to };
  }

  // The steps ahead if every week goes well: an estimate, never a promise. first: days the present limit lasts.
  function project(level, target, first, quitIn, last) {
    if (quitIn != null) return { segs: [{ k: 0, start: 0, end: quitIn, limit: level }], quitIdx: quitIn, n: DAYS, T: 0 };
    if (target > 0 && level <= target) return { segs: [], quitIdx: 0, n: DAYS, T: level };
    const segs = [];
    let L = level, at = 0;
    for (;;) {
      const end = at + (segs.length ? DAYS : Math.max(1, first));
      segs.push({ k: segs.length, start: at, end, limit: L });
      at = end;
      const to = nextDown(L, target, last);
      if (to >= L || (target > 0 && to <= target)) break;
      L = to;
    }
    return { segs, quitIdx: at, n: DAYS, T: target };
  }

  // dow: 0 is Sunday. used: drinking days already taken on Friday and Saturday.
  const MOST = 2;
  const drinkDay = (dow, swapped, used) => dow === 5 || dow === 6 || (dow === 0 && !!swapped && used < MOST);

  // Before sober days are set up. Answers stay on the screen: they are never saved.
  // Stopping suddenly is dangerous for people who drink most days or a lot, or feel ill without it.
  function drinkRisk(a) {
    const { often, most, ill } = Object.fromEntries(['often', 'most', 'ill'].map(k => [k, a[k] == null ? '' : String(a[k])]));
    if (!often || !most || !ill) return null;
    return ill !== 'no' || often === '5' || most === '6' || (often === '3' && most === '4');
  }
  root.StepwiseLimits = { DAYS, EASE, DROP, LAST, MOST, nextDown, line, judge, project, drinkDay, drinkRisk };
})(typeof window !== 'undefined' ? window : globalThis);
