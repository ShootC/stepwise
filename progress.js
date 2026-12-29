/* Stepwise "How far you've come": totals, then vs now for each habit, how you feel, and milestones.
   It reads habits, check-ins, the well-being checks, the life wheel and the journal, and never changes them.
   The only thing it saves is S.milestones = { got: { id: { d: day reached, x: text, s: habit name, i: icon, l: size } } },
   written when you tap "Nice!" on a milestone card or open this screen. A milestone stays once it is saved, even if the
   numbers behind it change later. A slip never takes one away: free time is worked out from your whole history (your
   longest run counts), not only the current run. */
'use strict';
(function () {
  const A = window.Stepwise;
  if (!A || !A.calc) return;
  const C = A.calc;
  const { esc, pad, today, dayKey, addDays, daysBetween, dayStartTs, weekStart, fmtDate, plural, cash, money, fmtMin } = A;
  const DAY = 864e5;
  const CH = () => A.insights && A.insights.chart;
  const fmtYear = k => fmtDate(k, { month: 'short', day: 'numeric', year: 'numeric' });
  const num1 = n => (n == null || !isFinite(n) ? '–' : Math.abs(n) >= 10 ? Math.round(n).toLocaleString() : String(Math.round(n * 10) / 10));
  const one = n => (Math.round(n * 10) / 10).toFixed(1);
  const avg = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const yesterday = () => addDays(today(), -1);
  const monthLabel = (k, o) => new Date(+k.slice(0, 4), +k.slice(5, 7) - 1, 1).toLocaleDateString(undefined, o || { month: 'short' });

  /* ---------- what to measure for each habit ---------- */
  // per(k): the day's number, or null when the day doesn't count. mode 'avg' is a daily average; 'week' is a
  // 7-day total (scaled up when fewer days count). up: whether higher is better. time: minutes after midnight.
  function spendDays(h) { const m = {}; h.ents.forEach(e => { const k = dayKey(e.t); m[k] = (m[k] || 0) + e.amt; }); return m; }
  // Days in the archive don't count.
  function metric(h) {
    const m = metricOf(h);
    if (m && h.away) { const per = m.per; m.per = k => (C.awayOn(h, k) ? null : per(k)); }
    return m;
  }
  function metricOf(h) {
    // Sleep schedule (sleep.js) brings its own: time in bed a night, plus the usual bedtime (also).
    if (h.kind === 'sleep') return A.sleep ? A.sleep.metric(h) : null;
    if (h.kind === 'cut') {
      if (h.phase === 'measure' || !h.plans[0]) return null;
      const w = v => C.uWord(h, num1(v) === '1' ? 1 : 2);
      return { h, start: h.plans[0].start, mode: 'avg', up: false, per: k => A.countOn(h, k), fmt: v => `${num1(v)} ${w(v)} a day`, short: num1, label: `${h.units} a day`, base: Number(h.baseline) || 0 };
    }
    if (h.kind === 'build') {
      if (!h.plans[0]) return null;
      const s = h.plans[0].start;
      if (h.type === 'count') return { h, start: s, mode: 'avg', up: true, per: k => A.valOn(h, k), fmt: v => `${num1(v)} ${C.bUnit(h, num1(v) === '1' ? 1 : 2)} a day`, short: num1, label: `${h.units || 'amount'} a day` };
      if (h.type === 'min') return { h, start: s, mode: 'week', up: true, per: k => A.valOn(h, k), fmt: v => `${Math.round(v).toLocaleString()} min a week`, short: v => String(Math.round(v)), label: 'minutes a week' };
      return { h, start: s, mode: 'week', up: true, per: k => (A.valOn(h, k) >= 1 ? 1 : 0), fmt: v => `${num1(v)} ${num1(v) === '1' ? 'day' : 'days'} a week`, short: num1, label: 'days a week' };
    }
    if (h.kind === 'clock') {
      return { h, start: h.plans[0] ? h.plans[0].start : h.created, mode: 'avg', up: false, time: true, per: k => (C.isWorkday(h, k) ? C.outMin(h, k) : null), fmt: v => fmtMin(v), short: v => fmtMin(v), label: 'usual stop time' };
    }
    if (h.kind === 'spend') {
      if (!h.plans[0]) return null;
      const day = spendDays(h);
      return { h, start: h.plans[0].start, mode: 'week', up: false, per: k => day[k] || 0, fmt: v => `${cash(Math.round(v))} a week`, short: v => cash(Math.round(v)), label: 'spent a week', base: Number(h.baseline) || 0 };
    }
    return null;
  }
  // The metric over days a to b (only days since the habit started, up to yesterday). Null with fewer than 3 days.
  function mean(a, b, m) {
    const end = yesterday();
    if (a < m.start) a = m.start;
    if (b > end) b = end;
    let s = 0, n = 0;
    for (let k = a; k <= b; k = addDays(k, 1)) { const v = m.per(k); if (v != null) { s += v; n++; } }
    if (n < 3) return null;
    return m.mode === 'week' ? (s / n) * 7 : s / n;
  }
  // A labelled change from a to b. c is 'good', 'bad' or '' (about the same).
  function change(a, b, m) {
    if (a == null || b == null) return null;
    if (m.time) {
      const d = Math.round(b - a);
      if (Math.abs(d) < 5) return { t: 'About the same', c: '' };
      return { t: `${Math.abs(d)} min ${d < 0 ? 'earlier' : 'later'}`, c: (d < 0) === !m.up ? 'good' : 'bad' };
    }
    if (a <= 0) return b > 0 ? { t: 'Up from zero', c: m.up ? 'good' : 'bad' } : { t: 'About the same', c: '' };
    let p = Math.round(((b - a) / a) * 100);
    if (p <= -100 && b > 0) p = -99; // not quite all the way to zero
    if (Math.abs(p) < 5) return { t: 'About the same', c: '' };
    return { t: `${p < 0 ? 'Down' : 'Up'} ${Math.abs(p)}%`, c: (p > 0) === m.up ? 'good' : 'bad' };
  }
  const tag = ch => (ch ? `<span class="tag${ch.c ? ' ' + ch.c : ''}">${esc(ch.t)}</span>` : '');
  // "Then" and "now": the first and last 14 days once there are 28, or 7 and 7 from 14 days on.
  function windows(start) {
    const end = yesterday(), span = daysBetween(start, end) + 1;
    if (span < 14) return { wait: addDays(start, 14) };
    const w = span >= 28 ? 14 : 7;
    return { then: [start, addDays(start, w - 1)], now: [addDays(end, -(w - 1)), end], w };
  }

  /* ---------- week by week (month by month past half a year) ---------- */
  function series(m) {
    const end = yesterday(), start = m.start, out = [];
    if (start > end) return out;
    const bucket = (a, b, x, t, cur) => {
      let s = 0, n = 0;
      for (let k = a < start ? start : a; k <= b && k <= end; k = addDays(k, 1)) { const v = m.per(k); if (v != null) { s += v; n++; } }
      const v = !n ? null : m.mode === 'avg' ? s / n : n >= 4 ? (s / n) * 7 : null;
      out.push({ x, v, t, cur });
    };
    const weeks = daysBetween(weekStart(start), weekStart(end)) / 7 + 1, thisWs = weekStart(today());
    if (weeks <= 26) {
      for (let ws = weekStart(start); ws <= end; ws = addDays(ws, 7)) bucket(ws, addDays(ws, 6), ws === thisWs ? 'This week' : fmtDate(ws), ws === thisWs ? 'This week so far' : `Week of ${fmtDate(ws)}`, ws === thisWs);
    } else {
      let y = +start.slice(0, 4), mo = +start.slice(5, 7);
      for (;;) {
        const a = `${y}-${pad(mo)}-01`;
        if (a > end) break;
        const nx = mo === 12 ? `${y + 1}-01-01` : `${y}-${pad(mo + 1)}-01`;
        bucket(a, addDays(nx, -1), monthLabel(a), monthLabel(a, { month: 'long', year: 'numeric' }), false);
        y = mo === 12 ? y + 1 : y; mo = mo === 12 ? 1 : mo + 1;
      }
    }
    while (out.length && out[out.length - 1].v == null) out.pop();
    while (out.length && out[0].v == null) out.shift();
    out.months = weeks > 26;
    return out;
  }
  const niceMax = v => {
    if (!(v > 0)) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v))), r = v / p;
    return ([1, 1.5, 2, 3, 4, 5, 6, 8, 10].find(x => r <= x) || 10) * p;
  };
  const hourLabel = m => new Date(2000, 0, 1, 0, Math.round(m)).toLocaleTimeString([], { hour: 'numeric' });
  function chartFor(m, ref) {
    const ch = CH(), ser = series(m);
    if (!ch || ser.filter(p => p.v != null).length < 2) return '';
    const vals = ser.filter(p => p.v != null).map(p => p.v);
    let o;
    if (m.time) {
      const lo = Math.floor((Math.min(...vals, ref ? ref.v : Infinity) - 20) / 60) * 60, hi = Math.ceil((Math.max(...vals, ref ? ref.v : -Infinity) + 20) / 60) * 60;
      const ticks = [lo, hi];
      if ((hi - lo) % 120 === 0) ticks.splice(1, 0, (lo + hi) / 2);
      o = { min: lo, max: hi, padL: 40, ticks: ticks.map(v => ({ v, label: hourLabel(v) })) };
    } else {
      const max = niceMax(Math.max(...vals, ref ? ref.v : 0) * 1.05);
      o = { min: 0, max, padL: m.h.kind === 'spend' ? 44 : 30, ticks: [0, max / 2, max].map(v => ({ v, label: m.tick ? m.tick(v) : m.h.kind === 'spend' ? cash(v) : num1(v) })) };
    }
    if (ref) o.ref = { v: ref.v, label: ref.label };
    const months = !!ser.months;
    const pts = ser.map(p => ({ x: p.x, v: p.v, tip: { v: p.v == null ? 'Not enough days' : m.fmt(p.v), t: p.t } }));
    return ch.line(pts, Object.assign(o, {
      xLabels: [0, pts.length - 1], fmt: m.short, def: `Tap the chart to see a ${months ? 'month' : 'week'}`,
      aria: `${m.h.name}: ${m.label}, ${months ? 'month' : 'week'} by week since ${fmtDate(m.start)}${m.up ? '' : '. Lower is better.'}`
    })) + ch.table([months ? 'Month' : 'Week of', m.label[0].toUpperCase() + m.label.slice(1)], ser.slice().reverse().map(p => [p.cur ? 'This week' : p.x, p.v == null ? '–' : m.fmt(p.v)]));
  }

  /* ---------- then vs now, one card per habit ---------- */
  const tn = (a, b) => `<div class="tn"><div><small>Then</small><b>${esc(a)}</b></div><span class="arr" aria-hidden="true">→</span><div><small>Now</small><b>${esc(b)}</b></div></div>`;
  function habitCard(h) {
    const m = metric(h), head = ch => `<div class="pg-h">${A.ico(h.icon)}<b>${esc(h.name)}</b>${tag(ch)}</div>`;
    if (!m) {
      if (h.kind === 'cut' && h.phase === 'measure') return `<div class="card">${head(null)}<p class="small">Still counting your normal amount. Your before and after starts once your plan does.</p></div>`;
      return '';
    }
    const wn = windows(m.start), facts = [];
    let body = '', ch = null, ref = null;
    if (h.kind === 'cut') {
      const sv = C.savings(h), p = C.curPlan(h);
      if (m.base > 0 && sv.avoided > 0) facts.push(`${sv.avoided.toLocaleString()} ${h.units} avoided`);
      if (sv.money > 0) facts.push(`${money(sv.money)} saved`);
      if (p && !C.sched(p).T && C.quitKey(p) <= today()) { const d = Math.floor((Date.now() - C.quitSince(h)) / DAY); facts.push(d >= 1 ? `${plural(d, 'day')} free` : 'Free since your last one'); }
      if (m.base > 0) ref = { v: m.base, label: `Your normal amount before the plan: ${m.fmt(m.base)}` };
    } else if (h.kind === 'build') {
      let tot = 0, n = 0;
      Object.keys(h.days).forEach(k => { const v = A.valOn(h, k); if (v > 0) { tot += v; n++; } });
      if (h.type === 'min' && tot) facts.push(tot < 60 ? `${tot} min in total` : `${num1(tot / 60)} hours in total`);
      else if (h.type === 'count' && tot) facts.push(`${tot.toLocaleString()} ${C.bUnit(h, tot)} in total`);
      else if (n) facts.push(`Done on ${plural(n, 'day')}`);
      const s = C.buildStreak(h);
      if (s.n > 1) facts.push(`${plural(s.n, s.unit)} streak`);
    } else if (h.kind === 'clock') {
      ref = { v: A.cutoffFor(h, today()), label: `Your stop time now: ${fmtMin(A.cutoffFor(h, today()))}` };
    } else if (h.kind === 'spend') {
      const sv = C.spendSavings(h);
      if (sv > 0) facts.push(`${money(sv)} saved`);
      if (m.base > 0) ref = { v: m.base, label: `Your normal spending before the plan: ${m.fmt(m.base)}` };
    } else {
      if (m.facts) facts.push(...m.facts);
      if (m.ref) ref = m.ref;
    }
    if (wn.wait) {
      body = `<p class="small">Your before and after shows up after two weeks. Check back on ${esc(fmtDate(wn.wait))}.</p>`;
    } else {
      const usesBase = (h.kind === 'cut' || h.kind === 'spend') && m.base > 0;
      const a = usesBase ? m.base : mean(wn.then[0], wn.then[1], m), b = mean(wn.now[0], wn.now[1], m);
      if (a == null || b == null) body = `<p class="small">Not enough days logged yet to compare. Keep logging and check back next week.</p>`;
      else {
        ch = change(a, b, m);
        const note = usesBase ? `Then is your normal amount before your plan. Now is the last ${wn.w} days.` : `Then is your first ${wn.w} days. Now is the last ${wn.w}.`;
        // A second number for the same days, like the usual bedtime next to time in bed.
        const x = m.also, xa = x ? mean(wn.then[0], wn.then[1], x) : null, xb = x ? mean(wn.now[0], wn.now[1], x) : null;
        const also = xa != null && xb != null ? `<div class="tnrow"><span class="grow">${esc(x.label[0].toUpperCase() + x.label.slice(1))}</span><span class="tnv">${esc(x.short(xa))} → ${esc(x.short(xb))}</span>${tag(change(xa, xb, x))}</div>` : '';
        body = `${tn(m.fmt(a), m.fmt(b))}${also}<p class="muted small" style="margin:6px 0 0">${esc(note)}</p>`;
      }
    }
    return `<div class="card">${head(ch)}${body}${wn.wait ? '' : chartFor(m, ref)}${facts.length ? `<p class="pg-facts">${esc(facts.join(' · '))}</p>` : ''}</div>`;
  }

  /* ---------- how you feel ---------- */
  function ciCompare(ra, rb, minN) {
    const ci = A.insights && A.insights.ci;
    if (!ci) return [];
    const vals = (r, f) => { const out = []; for (let k = r[0]; k <= r[1]; k = addDays(k, 1)) { const v = ci.val(k, f); if (v != null) out.push(v); } return out; };
    return ci.metrics.map(m => {
      const va = vals(ra, m.f), vb = vals(rb, m.f);
      if (va.length < minN || vb.length < minN) return null;
      const a = avg(va), b = avg(vb), d = b - a, better = m.up ? d > 0 : d < 0;
      return { m, a, b, ch: Math.abs(d) < 0.3 ? { t: 'About the same', c: '' } : { t: m.tags[better ? 0 : 1], c: better ? 'good' : 'bad' } };
    }).filter(Boolean);
  }
  const ciRows = rows => rows.map(r => `<div class="tnrow"><span class="grow">${esc(r.m.name)}</span><span class="tnv">${one(r.a)} → ${one(r.b)}</span>${tag(r.ch)}</div>`).join('');
  function feelCards() {
    const out = [], ci = A.insights && A.insights.ci;
    if (ci) {
      const days = ci.days();
      let body;
      if (!days.length) body = '<p class="small">Check in on the Today screen each day. After two weeks you can see how your days compare with when you started.</p>';
      else {
        const span = daysBetween(days[0], today()) + 1;
        if (span < 14) body = `<p class="small">Check back on ${esc(fmtDate(addDays(days[0], 14)))} to compare your first check-ins with your latest.</p>`;
        else {
          const w = span >= 60 ? 30 : Math.floor(span / 2), rows = ciCompare([days[0], addDays(days[0], w - 1)], [addDays(today(), -(w - 1)), today()], 4);
          body = rows.length ? `<p class="muted small">Your average on the 1 to 5 check-in scale: your first ${w === 30 ? 'month' : `${w} days`} of check-ins → the last ${w} days.</p>${ciRows(rows)}`
            : '<p class="small">Not enough check-ins on both sides to compare yet. A comparison needs at least 4 check-ins at the start and 4 recently.</p>';
        }
      }
      out.push(`<div class="card"><div class="lbl">Daily check-in</div>${body}</div>`);
    }
    const wb = A.insights ? A.insights.wbList() : [];
    if (wb.length) {
      const f = wb[0], l = wb[wb.length - 1], d = l.score - f.score;
      const ch = d >= 10 ? { t: `Up ${d}`, c: 'good' } : d <= -10 ? { t: `Down ${-d}`, c: 'bad' } : { t: 'About the same', c: '' };
      out.push(`<div class="card"><div class="lbl">Well-being</div>${wb.length > 1
        ? `${tn(`${f.score} on ${fmtDate(f.day)}`, `${l.score} on ${fmtDate(l.day)}`)}<p class="muted small" style="margin:6px 0 0">Out of 100. A change of 10 or more is a real change.</p><div class="pg-h" style="margin-top:8px">${tag(ch)}</div>`
        : `<p class="small">One check so far: ${l.score} out of 100 on ${esc(fmtDate(l.day))}. Your next one shows how it's changing.</p>`}</div>`);
    }
    if (A.life && A.life.ratings) {
      const r = A.life.ratings();
      if (r.length) {
        const f = r[0], l = r[r.length - 1];
        const rows = r.length > 1 ? A.life.areas.map(a => {
          const x = f.r[a.id], y = l.r[a.id];
          if (x == null || y == null) return '';
          const d = y - x;
          return `<div class="tnrow"><span class="grow">${A.glyph(a.icon)} ${esc(a.name)}</span><span class="tnv">${x} → ${y}</span>${tag(d >= 1 ? { t: `Up ${d}`, c: 'good' } : d <= -1 ? { t: `Down ${-d}`, c: 'bad' } : { t: 'Same', c: '' })}</div>`;
        }).join('') : '';
        out.push(`<div class="card"><div class="lbl">Life wheel</div>${r.length > 1
          ? `<p class="muted small">Out of 10: ${esc(fmtDate(dayKey(f.t)))} → ${esc(fmtDate(dayKey(l.t)))}.</p>${rows}`
          : `<p class="small">Rated once, on ${esc(fmtDate(dayKey(f.t)))}. Rate it again in your quarterly review to see what has changed.</p>`}</div>`);
      }
    }
    return out.join('');
  }

  /* ---------- milestones ---------- */
  const FREE = [[1, '1 day'], [3, '3 days'], [7, '1 week'], [14, '2 weeks'], [30, '1 month'], [60, '2 months'], [91, '3 months'], [182, '6 months'], [365, '1 year']];
  const MONEY = [50, 100, 250, 500, 1000];
  const URGES = [10, 25, 50, 100, 250, 500, 1000];
  const COUNTS = [7, 30, 100, 365];
  const WEEKS = [2, 4, 8, 12, 26, 52];
  const inDays = n => (n <= 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`);
  // Milestones reached (with the day) and the next one on each ladder. lvl (0 to 1) ranks how big one is.
  function compute() {
    const out = [], next = [], t = today(), now = Date.now();
    const add = (id, d, x, s, i, lvl) => out.push({ id, d, x, s: s || '', i, lvl });
    const nx = (x, s, i, p, when) => next.push({ x, s: s || '', i, p: Math.max(0, Math.min(0.999, p)), when });
    const ladder = (key, steps, n, dayOf, text, sub, icon, left) => {
      steps.forEach((m, j) => { if (n >= m) add(`${key}:${m}`, dayOf(m), text(m), sub, icon, 0.15 + (0.75 * j) / Math.max(1, steps.length - 1)); });
      const nm = steps.find(m => n < m);
      if (nm) nx(text(nm), sub, icon, n / nm, left(nm - n));
    };
    A.active().forEach(h => {
      if (h.kind === 'cut') {
        const p = C.curPlan(h);
        if (h.phase === 'measure' || !p || p.mode === 'days') return;
        if (p.mode === 'adapt') {
          // Steps reached on the schedule it had before, then every time the limit dropped by itself.
          const at = h.plans.findIndex(x => x.mode === 'adapt'), old = h.plans[at - 1], say = n => `Stepped down to ${n} ${C.uWord(h, n)} a day`;
          if (old && old.mode !== 'days') C.sched(old).segs.forEach((g, j) => { const d = addDays(old.start, g.start); if (j && d < h.plans[at].start) add(`step:${h.id}:${old.start}:${j}`, d, say(g.limit), h.name, h.icon, 0.3); });
          h.plans.forEach(x => { if (x.mode === 'adapt' && x.why === 'drop') add(`step:${h.id}:${x.start}:drop`, x.start, say(x.level), h.name, h.icon, 0.35); });
          const lim = A.limitFor(h, t);
          if (lim > 0) {
            if (p.quitDate) nx('Quit day', h.name, h.icon, daysBetween(p.start, t) / Math.max(1, daysBetween(p.start, p.quitDate)), inDays(daysBetween(t, p.quitDate)));
            else if (C.limits.nextDown(lim, p.target, p.last) < lim) nx(`Step down to ${C.limits.nextDown(lim, p.target, p.last)} ${C.uWord(h, 2)} a day`, h.name, h.icon, Math.min(0.95, daysBetween(p.start, t) / 7), 'after 5 good days in a week');
            return;
          }
        }
        const sc = C.sched(p), T = sc.T, base = `${h.id}:${p.start}`, q = addDays(p.start, sc.quitIdx), half = addDays(p.start, Math.floor(sc.quitIdx / 2));
        const lim = L => `${L} ${C.uWord(h, L)} a day`, fut = [];
        let prev = p.start;
        sc.segs.forEach((g, j) => {
          if (!j) return;
          const d = addDays(p.start, g.start);
          if (d <= t) { add(`step:${base}:${j}`, d, `Stepped down to ${lim(g.limit)}`, h.name, h.icon, 0.2 + (0.3 * j) / sc.segs.length); prev = d; } else fut.push([d, `Step down to ${lim(g.limit)}`]);
        });
        if (sc.quitIdx >= 6) { if (half <= t) add(`half:${base}`, half, T ? 'Halfway to your goal' : 'Halfway to quit day', h.name, h.icon, 0.5); else fut.push([half, T ? 'Halfway to your goal' : 'Halfway to quit day']); }
        if (q <= t) add(`quit:${base}`, q, T ? `Down to your goal: ${lim(T)}` : 'Quit day', h.name, h.icon, 0.7);
        else fut.push([q, T ? `Your goal: ${lim(T)}` : 'Quit day']);
        if (fut.length) {
          fut.sort((a, b) => (a[0] < b[0] ? -1 : 1));
          if (half <= t && half > prev) prev = half;
          nx(fut[0][1], h.name, h.icon, daysBetween(prev, t) / Math.max(1, daysBetween(prev, fut[0][0])), inDays(daysBetween(t, fut[0][0])));
        }
        if (!T && q <= t) {
          // Free time: every run between slips since quit day, so a slip ends a run but never undoes one.
          const q0 = dayStartTs(q), runs = [];
          let s = q0;
          // Time in the archive ends a run too, and the next one starts when the habit comes back.
          const ends = h.ts.map(x => [x, x]).concat((h.away || []).map(a => [dayStartTs(a.from), dayStartTs(a.to)])).sort((a, b) => a[0] - b[0]);
          for (const [x, y] of ends) { if (y <= q0 - DAY) continue; if (x <= q0) { s = Math.max(s === q0 ? y : s, y); continue; } if (x > s) runs.push([s, x]); s = Math.max(s, y); }
          runs.push([s, now]);
          let nextFree = null;
          FREE.forEach(([n, label], j) => {
            const r = runs.find(([a, b]) => b - a >= n * DAY);
            if (r) add(`free:${base}:${n}`, dayKey(r[0] + n * DAY), `${label} free`, h.name, h.icon, 0.45 + (0.55 * j) / (FREE.length - 1));
            else if (!nextFree) nextFree = [n, label];
          });
          if (nextFree) nx(`${nextFree[1]} free`, h.name, h.icon, (now - s) / (nextFree[0] * DAY), inDays(Math.ceil((s + nextFree[0] * DAY - now) / DAY)));
        }
      } else if (h.kind === 'build' && h.plans[0]) {
        const start = h.plans[0].start, thisWs = weekStart(t);
        let run = 0, got = 0;
        for (let ws = weekStart(start); ws <= t; ws = addDays(ws, 7)) {
          const w = A.weekInfo(h, ws), on = w.on, cur = ws === thisWs;
          if (w.off) continue; // everything let go in the week plan: it neither adds nor breaks
          if (on) {
            run++;
            while (got < WEEKS.length && run >= WEEKS[got]) { add(`bwk:${h.id}:${WEEKS[got]}`, cur ? t : addDays(ws, 6), `${WEEKS[got]} weeks in a row on target`, h.name, h.icon, 0.25 + (0.65 * got) / (WEEKS.length - 1)); got++; }
          } else if (!cur) run = 0;
        }
        if (got < WEEKS.length) nx(`${WEEKS[got]} weeks in a row on target`, h.name, h.icon, run / WEEKS[got], `${plural(WEEKS[got] - run, 'more week')}`);
        const keys = Object.keys(h.days).filter(k => A.valOn(h, k) > 0).sort();
        const cum = [];
        let tot = 0;
        keys.forEach(k => { tot += h.type === 'check' ? 1 : A.valOn(h, k); cum.push([tot, k]); });
        const dayAt = m => (cum.find(c => c[0] >= m) || [0, t])[1];
        if (h.type === 'min') ladder(`bmin:${h.id}`, [5, 10, 25, 50, 100, 250, 500], tot / 60, hrs => dayAt(hrs * 60), hrs => `${hrs} hours in total`, h.name, h.icon, hrs => `${num1(hrs)} hours to go`);
        else if (h.type === 'count') ladder(`bcnt:${h.id}`, [50, 100, 250, 500, 1000, 2500, 5000], tot, dayAt, n => `${n.toLocaleString()} ${C.bUnit(h, n)} in total`, h.name, h.icon, n => `${n.toLocaleString()} to go`);
        else ladder(`bday:${h.id}`, [10, 25, 50, 100, 200, 365], tot, dayAt, n => `Done on ${n} days`, h.name, h.icon, n => `${plural(n, 'more day')}`);
      } else if (h.kind === 'sleep' && A.sleep && h.plans[0]) {
        // Nights on schedule (reached the morning after), and weeks in a row with 5 of them.
        const ok = A.sleep.okNights(h), thisWs = weekStart(t);
        ladder(`snt:${h.id}`, COUNTS, ok.length, n => { const k = addDays(ok[n - 1], 1); return k > t ? t : k; }, n => `${n} nights on schedule`, h.name, h.icon, n => `${plural(n, 'more night')}`);
        let run = 0, got = 0;
        for (let ws = weekStart(h.plans[0].start); ws <= t; ws = addDays(ws, 7)) {
          const on = A.sleep.week(h, ws).on, cur = ws === thisWs;
          if (on) {
            run++;
            while (got < WEEKS.length && run >= WEEKS[got]) { add(`swk:${h.id}:${WEEKS[got]}`, cur ? t : addDays(ws, 6), `${WEEKS[got]} weeks in a row on schedule`, h.name, h.icon, 0.25 + (0.65 * got) / (WEEKS.length - 1)); got++; }
          } else if (!cur) run = 0;
        }
        if (got < WEEKS.length) nx(`${WEEKS[got]} weeks in a row on schedule`, h.name, h.icon, run / WEEKS[got], `${plural(WEEKS[got] - run, 'more week')}`);
      }
    });
    // Walk to run (run.js): first session, each week done, and the whole program.
    if (A.running) {
      const r = A.running.milestones();
      r.got.forEach(m => add(m.id, m.d, m.x, 'Walk to run', '🏃', m.lvl));
      if (r.next) nx(r.next.x, 'Walk to run', '🏃', r.next.p, r.next.when);
    }
    moneyLadder(add, nx);
    const wins = (A.S.wins || []).map(w => w && w.t).filter(x => isFinite(x)).sort((a, b) => a - b);
    ladder('urges', URGES, wins.length, n => dayKey(wins[n - 1]), n => `${n} urges beaten`, '', '💪', n => `${plural(n, 'more urge')} to beat`);
    const ci = A.insights && A.insights.ci, cd = ci ? ci.days() : [];
    if (ci) ladder('checkins', COUNTS, cd.length, n => cd[n - 1], n => `${n} check-ins`, '', '📋', n => `${plural(n, 'more check-in')}`);
    const jt = A.journal && A.journal.times ? A.journal.times() : null;
    if (jt) ladder('journal', COUNTS, jt.length, n => dayKey(jt[n - 1]), n => `${n} journal entries`, '', '📓', n => `${n} more ${n === 1 ? 'entry' : 'entries'}`);
    return { out, next };
  }
  // Money saved, all habits together, dated from a day-by-day running total.
  function moneyHabits() {
    return {
      cuts: A.active('cut').filter(h => h.plans[0] && h.baseline > 0 && C.perUnit(h) > 0),
      spends: A.active('spend').filter(h => h.plans[0] && h.baseline > 0)
    };
  }
  // What was saved on each day from a to b (before today), all money habits together. Null if none track money.
  function savedByDay(a, b) {
    const { cuts, spends } = moneyHabits();
    if (!cuts.length && !spends.length) return null;
    const sd = spends.map(spendDays), end = b < yesterday() ? b : yesterday(), out = [];
    for (let k = a; k <= end; k = addDays(k, 1)) {
      let v = 0;
      cuts.forEach(h => { if (k >= h.plans[0].start && !C.awayOn(h, k)) v += (h.baseline - A.countOn(h, k)) * C.perUnit(h); });
      spends.forEach((h, j) => { if (k >= h.plans[0].start && !C.awayOn(h, k)) v += h.baseline / 7 - (sd[j][k] || 0); });
      out.push([k, v]);
    }
    return out;
  }
  function moneyLadder(add, nx) {
    const { cuts, spends } = moneyHabits();
    if (!cuts.length && !spends.length) return;
    const total = A.totalSaved(), t = today(), steps = MONEY.slice();
    for (let m = 2000; m <= Math.max(1000, total) + 1000; m += 1000) steps.push(m);
    const first = cuts.concat(spends).map(h => h.plans[0].start).sort()[0], when = {};
    let run = 0, i = 0;
    (savedByDay(first, yesterday()) || []).forEach(([k, v]) => { run += v; while (i < steps.length && run >= steps[i]) when[steps[i++]] = k; });
    steps.forEach((m, j) => {
      const d = when[m] || (total >= m ? t : null);
      if (d) add(`money:${m}`, d, `${cash(m)} saved`, '', '💵', Math.min(1, 0.3 + (0.7 * j) / 6));
    });
    const nm = steps.find(m => !when[m] && total < m);
    if (nm) nx(`${cash(nm)} saved`, '', '💵', total / nm, `${money(nm - total)} to go`);
  }
  let memo = null, memoKey = '', saves = 0;
  A.onSave(() => { saves++; });
  A.onStore(() => { saves++; });
  function cached() {
    const jc = A.journal && A.journal.count ? A.journal.count() : null;
    const key = `${today()}|${Math.floor(Date.now() / 6e4)}|${saves}|${jc}|${(A.S.wins || []).length}`;
    if (!memo || key !== memoKey) {
      memoKey = key;
      try { memo = compute(); } catch (e) { console.error(e); memo = { out: [], next: [] }; }
    }
    return memo;
  }
  const MS = () => (A.S.milestones && typeof A.S.milestones === 'object' ? A.S.milestones : null);
  // Everything reached: the saved ones plus any worked out now. seen: already saved.
  function all() {
    const { out, next } = cached(), got = (MS() && MS().got && typeof MS().got === 'object' && MS().got) || {}, map = {};
    Object.keys(got).forEach(id => { const g = got[id]; if (g && g.d && g.x) map[id] = { id, d: g.d, x: g.x, s: g.s || '', i: g.i || '🏅', lvl: +g.l || 0, seen: true }; });
    out.forEach(m => { if (!map[m.id]) map[m.id] = Object.assign({ seen: false }, m); });
    const list = Object.values(map).sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : b.lvl - a.lvl));
    return { list, next: next.slice().sort((a, b) => b.p - a.p) };
  }
  // Saves the ones not saved yet. Returns their ids.
  function markSeen() {
    const un = all().list.filter(m => !m.seen);
    if (!un.length) return [];
    const S = A.S;
    if (!MS()) S.milestones = {};
    if (!S.milestones.got || typeof S.milestones.got !== 'object') S.milestones.got = {};
    un.forEach(m => { S.milestones.got[m.id] = { d: m.d, x: m.x, s: m.s, i: m.i, l: Math.round(m.lvl * 100) / 100 }; });
    A.save();
    return un.map(m => m.id);
  }
  const biggest = l => l.slice().sort((a, b) => b.lvl - a.lvl || (a.d < b.d ? 1 : a.d > b.d ? -1 : 0))[0];

  /* ---------- the screen ---------- */
  let from = 'habits', showAll = false, fresh = new Set();
  const extra = [];
  const msRow = m => `<div class="msrow">${A.ico(m.i)}<span class="grow"><b>${esc(m.x)}</b><small>${esc([m.s, fmtYear(m.d)].filter(Boolean).join(' · '))}</small></span>${fresh.has(m.id) ? '<span class="tag good">New</span>' : ''}</div>`;
  const nextRow = m => `<div class="msrow next">${A.ico(m.i)}<span class="grow"><b>${esc(m.x)}</b><small>${esc([m.s, m.when].filter(Boolean).join(' · '))}</small>
    <div class="hbar" role="img" aria-label="${Math.round(m.p * 100)}% of the way"><i style="width:${(m.p * 100).toFixed(0)}%;background:var(--accent)"></i></div></span></div>`;
  function msCard() {
    const { list, next } = all(), shown = showAll ? list : list.slice(0, 5);
    if (!list.length && !next.length) return '';
    return `<div class="card"><div class="lbl">Milestones${list.length ? ` · ${list.length}` : ''}</div>
      ${list.length ? shown.map(msRow).join('') : '<p class="small">Your first milestones are close. They show up here with the day you reached them.</p>'}
      ${list.length > 5 ? `<button class="link small" data-act="msAll">${showAll ? 'Show fewer' : `Show all ${list.length}`}</button>` : ''}
      ${next.length ? `<div class="lbl" style="margin-top:14px">Next up</div>${next.slice(0, 3).map(nextRow).join('')}` : ''}</div>`;
  }
  function progressHTML() {
    const ch = CH();
    if (ch) ch.clear();
    const S = A.S, start = C.trackStart(), days = daysBetween(start, today());
    const back = `<button class="back" data-act="tab" data-tab="${from}">‹ ${from === 'today' ? 'Today' : 'Habits'}</button>`;
    const { cuts, spends } = moneyHabits(), tiles = [];
    tiles.push(`<div class="tile"><div class="tv">${days.toLocaleString()}</div><div class="tl">${days === 1 ? 'day' : 'days'} since you started</div></div>`);
    if (cuts.length || spends.length) tiles.push(`<div class="tile"><div class="tv okc">${money(A.totalSaved())}</div><div class="tl">money saved</div></div>`);
    A.active('cut').forEach(h => { const sv = C.savings(h); if (h.baseline > 0 && h.phase !== 'measure' && sv.avoided > 0) tiles.push(`<div class="tile"><div class="tv">${sv.avoided.toLocaleString()}</div><div class="tl">${esc(h.units)} avoided</div></div>`); });
    tiles.push(`<div class="tile"><div class="tv">${(S.wins || []).length.toLocaleString()}</div><div class="tl">urges beaten</div></div>`);
    const ci = A.insights && A.insights.ci;
    if (ci) tiles.push(`<div class="tile"><div class="tv">${ci.days().length.toLocaleString()}</div><div class="tl">check-ins</div></div>`);
    const jc = A.journal && A.journal.count ? A.journal.count() : null;
    if (jc != null) tiles.push(`<div class="tile"><div class="tv">${jc.toLocaleString()}</div><div class="tl">journal entries</div></div>`);
    const mf = A.reviews ? A.reviews.monthFocus() : '';
    const habits = A.active().map(habitCard).filter(Boolean);
    const more = extra.map(f => { try { return f() || ''; } catch (e) { return ''; } }).join('');
    return `${back}<div class="hdr"><div><div class="eyebrow">Since ${esc(fmtYear(start))}</div><h1>How far you've come</h1></div></div>
      <div class="tiles2">${tiles.join('')}</div>
      ${mf ? `<div class="card focuscard"><div class="lbl">This month's focus</div><p style="margin:0">${esc(mf)}</p></div>` : ''}
      ${msCard()}${more}
      ${habits.length ? `<div class="sec">Then and now</div>${habits.join('')}` : ''}
      <div class="sec">How you feel</div>${feelCards()}
      <p class="muted small center" style="margin:16px 8px">Progress is rarely a straight line. Look at the trend over weeks, not any single day.</p>`;
  }

  A.addView('progress', progressHTML, 'habits');
  const buzzed = new Set();
  A.onRender(v => {
    if (v === 'progress' && CH()) CH().bind();
    // A buzz for a milestone reached since you last looked (not for the ones filled in the first time).
    if (v !== 'today' || !MS()) return;
    const un = all().list.filter(m => !m.seen && !buzzed.has(m.id));
    if (!un.length) return;
    un.forEach(m => buzzed.add(m.id));
    // Phones only allow a buzz after a tap, so none when the app has just opened.
    if (!navigator.userActivation || navigator.userActivation.hasBeenActive) A.buzz('goal');
  });
  A.addActs({
    progressOpen: () => {
      const v = A.view;
      if (v === 'today' || v === 'habits') from = v;
      if (A.modalOpen()) A.closeModal();
      showAll = false;
      fresh = new Set(markSeen());
      A.addView('progress', progressHTML, from);
      A.go('progress');
    },
    msSeen: () => { markSeen(); A.render(); },
    msAll: () => { showAll = !showAll; A.render(); }
  });

  /* Today: a card for a new milestone, and a way in under the tiles */
  A.addTodayCard(() => {
    const un = all().list.filter(m => !m.seen);
    if (!un.length) return '';
    const first = !MS(), big = biggest(un), more = un.length - 1;
    const note = first && more ? `You've reached ${plural(un.length, 'milestone')} so far. This is the biggest.`
      : more ? `And ${plural(more, 'more milestone')}.` : '';
    return `<div class="card mscard"><div class="lbl">${first && more ? 'Your milestones' : 'Milestone reached'}</div>
      ${A.ico(big.i, 'lg')}<div class="ms-t">${esc(big.x)}</div>
      <p class="muted small" style="margin:4px 0 0">${esc([big.s, `reached ${fmtDate(big.d)}`].filter(Boolean).join(' · '))}</p>
      ${note ? `<p class="small" style="margin:8px 0 0">${esc(note)}</p>` : ''}
      <div class="row-btns" style="justify-content:center"><button class="ghost sm" data-act="progressOpen">See all</button><button class="primary sm" data-act="msSeen">Nice!</button></div></div>`;
  });
  A.addAfterTiles(() => '<button class="link small tlink" data-act="progressOpen">How far you\'ve come ›</button>');

  /* Habits tab: a way in */
  A.addHabitsTop(() => {
    const n = all().list.length;
    const sub = `Since ${fmtDate(C.trackStart())} · ${n ? plural(n, 'milestone') : 'then and now for each habit'}`;
    return `<button class="hrow" data-act="progressOpen">${A.ico('🏅')}<span class="grow"><b>How far you've come</b><small>${esc(sub)}</small></span><span class="chev" aria-hidden="true">›</span></button>`;
  });

  A.progress = {
    addCard: f => extra.push(f),
    metric, mean, change, ciCompare, ciRows, tag, savedByDay,
    reachedIn: (a, b) => all().list.filter(m => m.d >= a && m.d <= b)
  };
})();
