/* Stepwise Sleep schedule: a habit for a steady bedtime and wake time.
   It is its own kind of habit ('sleep'), added to the app with Stepwise.addKind. On top of the usual habit fields
   it keeps days = { 'YYYY-MM-DD': { bed: ts, wake: ts } }, one entry per night. The night of day k starts on the
   evening of k and ends the morning of k + 1, so going to bed at 12:30 AM still counts for the night before.
   Either time can be missing until it's logged.
   Each plan is { start, wake, from, to, step, every }. wake is the wake-up time in minutes after midnight. from is
   the bedtime in minutes after midnight on the evening of the night, so past midnight counts on (12:30 AM is 1470).
   Like the Work stop time, the bedtime can step earlier by `step` minutes every `every` days until it reaches `to`.
   A night is on schedule when you were in bed by your bedtime (up to 30 minutes late is fine) and up within
   30 minutes of your wake time. The weekly goal is 5 nights on schedule.
   Nothing is saved until you log a night or change the plan. */
'use strict';
(function () {
  const A = window.Stepwise;
  if (!A || !A.addKind) return;
  const $ = s => document.querySelector(s);
  const { esc, pad, num, plural, today, addDays, daysBetween, weekStart, fmtDate, fmtDay, fmtTime, fmtMin, toHHMM, hm, toast } = A;
  const C = A.calc;

  const GRACE = 30, GOAL = 5, LOOK = 14, NOON = 720;
  const ICON = '🛏️';

  /* ---------- times ---------- */
  const ymd = k => k.split('-').map(Number);
  // The time `min` minutes after midnight, `plus` days after day k (local time, so it follows daylight saving).
  const at = (k, plus, min) => { const [y, m, d] = ymd(k); return new Date(y, m - 1, d + plus, 0, Math.round(min)).getTime(); };
  const calKey = ts => { const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const minOf = ts => { const d = new Date(ts); return d.getHours() * 60 + d.getMinutes(); };
  // Bedtimes before noon belong to the evening before: 12:30 AM is 24:30.
  const evening = m => (m < NOON ? m + 1440 : m);
  // The night you'd be in if you went to bed now. Before noon it's still last night.
  const nightNow = (ts = Date.now()) => (new Date(ts).getHours() < 12 ? addDays(calKey(ts), -1) : calKey(ts));
  // Minutes in bed from bedtime bt to wake-up time wt, both 'HH:MM'.
  const windowMin = (bt, wt) => hm(wt) + 1440 - evening(hm(bt));
  function dur(m) {
    if (m == null || !isFinite(m)) return '–';
    const r = Math.round(m), h = Math.floor(r / 60), mm = r % 60;
    return h ? `${h} h${mm ? ` ${mm} min` : ''}` : `${mm} min`;
  }

  /* ---------- the plan ---------- */
  const planFor = (h, k) => C.planFor(h, k);
  const curPlan = h => C.curPlan(h);
  function bedFor(h, k) {
    const p = planFor(h, k);
    if (!p) return null;
    const steps = p.step > 0 ? Math.floor(daysBetween(p.start, k) / Math.max(1, p.every)) : 0;
    return Math.max(p.to, p.from - p.step * steps);
  }
  const wakeFor = (h, k) => { const p = planFor(h, k); return p ? p.wake : null; };

  /* ---------- nights ---------- */
  const H = () => A.active('sleep')[0] || null;
  function night(h, k) {
    const e = h.days && h.days[k], p = planFor(h, k);
    const bed = e && isFinite(e.bed) ? e.bed : null, wake = e && isFinite(e.wake) ? e.wake : null;
    const tb = p ? at(k, 0, bedFor(h, k)) : null, tw = p ? at(k, 1, p.wake) : null;
    const ok = p && bed != null && wake != null ? bed <= tb + GRACE * 6e4 && Math.abs(wake - tw) <= GRACE * 6e4 : null;
    return { k, bed, wake, tb, tw, ok, plan: !!p, any: bed != null || wake != null, tib: bed != null && wake != null && wake > bed ? (wake - bed) / 6e4 : null };
  }
  // The nights of the week starting ws. A night is over once its day has passed (k before today).
  function week(h, ws) {
    const t = today(), first = h.plans[0] ? h.plans[0].start : null, nights = [];
    let ok = 0, avail = 0, past = 0, sum = 0, n = 0;
    for (let i = 0; i < 7; i++) {
      const k = addDays(ws, i);
      if (!first || k < first) { nights.push({ k, pre: true }); continue; }
      avail++;
      const x = night(h, k);
      x.fut = k >= t;
      nights.push(x);
      if (x.fut) continue;
      past++;
      if (x.ok) ok++;
      if (x.tib != null) { sum += x.tib; n++; }
    }
    const target = Math.min(GOAL, avail);
    return { ws, nights, ok, past, avail, target, on: target > 0 && ok >= target, left: Math.max(0, target - ok), reachable: target - ok <= avail - past, avg: n ? sum / n : null };
  }
  function weekRun(h) {
    const t = today(), first = h.plans[0] && h.plans[0].start;
    if (!first) return 0;
    let n = week(h, weekStart(t)).on ? 1 : 0;
    for (let ws = addDays(weekStart(t), -7); ws >= weekStart(first); ws = addDays(ws, -7)) { if (week(h, ws).on) n++; else break; }
    return n;
  }
  const okNights = h => Object.keys(h.days || {}).filter(k => /^\d{4}-\d{2}-\d{2}$/.test(k) && night(h, k).ok).sort();
  const bedMin = x => (x.bed == null ? null : (x.bed - at(x.k, 0, 0)) / 6e4);
  const wakeMin = x => (x.wake == null ? null : (x.wake - at(x.k, 1, 0)) / 6e4);
  // The last n nights that are over, newest first.
  function recent(h, n) {
    const t = today(), first = h.plans[0] ? h.plans[0].start : t, out = [];
    for (let i = 1; i <= n; i++) { const k = addDays(t, -i); if (k < first) break; out.push(night(h, k)); }
    return out;
  }
  function stats(h) {
    const xs = recent(h, LOOK), full = xs.filter(x => x.tib != null), ws = xs.map(wakeMin).filter(v => v != null);
    const avg = a => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
    const mw = avg(ws);
    return { xs, avg: avg(full.map(x => x.tib)), n: full.length, spread: ws.length >= 3 ? avg(ws.map(v => Math.abs(v - mw))) : null };
  }

  /* ---------- where you are right now ---------- */
  // 'night': bedtime is near or you're in bed. 'morning': last night still needs logging. 'day': all logged.
  function mode(h) {
    const now = Date.now(), tn = nightNow(now), p = planFor(h, tn) || curPlan(h);
    if (!p) return null;
    const bedOf = k => (bedFor(h, k) != null ? bedFor(h, k) : p.from);
    const b = bedOf(tn), w = wakeFor(h, tn) != null ? wakeFor(h, tn) : p.wake, x = night(h, tn);
    if (now >= at(tn, 0, b - 180) && now < at(tn, 1, w - 90) && x.wake == null) return { m: 'night', k: tn, x, b, w };
    // Not bedtime yet: tonight is the evening of today's date.
    const last = addDays(calKey(now), -1), y = night(h, last), tb = bedOf(calKey(now));
    if (y.plan && (y.bed == null || y.wake == null)) return { m: 'morning', k: last, x: y, w: y.tw, tb, up: y.bed != null && y.wake == null && now < y.tw + 3 * 36e5 };
    return { m: 'day', k: last, x: y, b: tb, w: p.wake };
  }
  // "Tonight" until 4 AM, then the night before is "Last night".
  function nightName(k) {
    const c = calKey(Date.now()), y = addDays(c, -1), early = new Date().getHours() < 4;
    if (k === c || (k === y && early)) return 'Tonight';
    if (k === y || (k === addDays(c, -2) && early)) return 'Last night';
    return `Night of ${fmtDay(k)}`;
  }
  const shortName = k => { const n = nightName(k); return n.startsWith('Night of') ? fmtDay(k) : n; };
  function windDown() {
    const g = A.S.grow, p = g && g.plans && g.plans['wind-down'], a = p && p.ans;
    if (!a) return '';
    const steps = (Array.isArray(a.steps) ? a.steps : []).map(s => String(s).trim()).filter(Boolean);
    const bits = [a.start ? `from ${String(a.start).trim()}` : '', steps.slice(0, 3).join(', ')].filter(Boolean);
    return bits.length ? `Wind down ${bits.join(': ')}` : '';
  }
  const grow = () => !!(A.grow && A.grow.areas.some(a => a.id === 'sleep' && a.ready));

  /* ---------- Today ---------- */
  function dots(h) {
    const w = week(h, weekStart(today())), tn = nightNow();
    return `<div class="wk" aria-label="${w.ok} of ${w.target} nights on schedule this week">${w.nights.map((x, i) => `<span class="${x.ok ? 'on' : x.any && !x.fut ? 'part' : ''}${x.k === tn ? ' today' : ''}">${A.WD[i][1]}</span>`).join('')}</div>`;
  }
  function card(h) {
    const md = mode(h);
    if (!md) return '';
    const w = week(h, weekStart(today()));
    const head = `<div class="hc-t">${A.ico(h.icon)}<span class="nm">${esc(h.name)}</span><span class="hc-n">${w.ok} of ${w.target} nights</span></div>`;
    let sub = '', act = '', box = '', done = false;
    if (md.m === 'night') {
      if (md.x.bed != null) {
        done = true;
        sub = `<div class="hc-s okc">In bed since <b>${esc(fmtTime(md.x.bed))}</b>. Sleep well.</div>`;
        act = `<button class="ghost sm" data-act="slUnbed" data-h="${h.id}" data-k="${md.k}">Undo</button>`;
        if (grow()) box = '<div class="hc-x"><button class="link small" data-act="growTool" data-tool="cant-sleep" data-from="today">Can\'t sleep? ›</button></div>';
      } else {
        const left = Math.round((at(md.k, 0, md.b) - Date.now()) / 6e4), wd = windDown();
        sub = `<div class="hc-s">Bed by <b>${esc(fmtMin(md.b))}</b> · up at ${esc(fmtMin(md.w))}</div>
          <div class="hc-s${left < -GRACE ? ' warnc' : ''}">${left > 0 ? `${left >= 60 ? dur(left) : `${left} min`} to bedtime` : left >= -GRACE ? "It's bedtime" : 'Past your bedtime. Head to bed when you can.'}</div>${wd ? `<div class="hc-s">${esc(wd)}</div>` : ''}`;
        act = `<button class="primary sm" data-act="slBed" data-h="${h.id}">Going to bed</button>`;
      }
    } else if (md.m === 'morning') {
      const x = md.x;
      if (md.up) {
        sub = `<div class="hc-s">In bed at <b>${esc(fmtTime(x.bed))}</b>. Up now?</div>`;
        act = `<button class="primary sm" data-act="slUp" data-h="${h.id}">I'm up</button>`;
        box = `<div class="hc-x"><button class="link small" data-act="slEdit" data-h="${h.id}" data-k="${x.k}">Up earlier? Change the time ›</button></div>`;
      } else {
        sub = `<div class="hc-s">Bed by ${esc(fmtMin(md.tb))} tonight</div>`;
        const bed = x.bed != null ? x.bed : x.tb, wake = x.wake != null ? x.wake : x.tw;
        box = `<div class="tagbox"><div class="lbl" style="margin:0 0 4px">${esc(nightName(x.k))}</div>
          <p class="small" style="margin:0 0 10px">In bed at <b>${esc(fmtTime(bed))}</b>, up at <b>${esc(fmtTime(wake))}</b>?</p>
          <div class="row-btns" style="justify-content:flex-start;margin:0"><button class="primary sm" data-act="slLog" data-h="${h.id}" data-k="${x.k}">Log it</button><button class="ghost sm" data-act="slEdit" data-h="${h.id}" data-k="${x.k}">Change</button></div></div>`;
      }
    } else {
      const x = md.x;
      if (x.tib != null) {
        done = !!x.ok;
        sub = `<div class="hc-s${x.ok ? ' okc' : ''}">${esc(nightName(x.k))}: <b>${esc(dur(x.tib))}</b> in bed${x.ok ? ' · on schedule ✓' : ''}</div>`;
      }
      sub += `<div class="hc-s">Bed by <b>${esc(fmtMin(md.b))}</b> tonight · up at ${esc(fmtMin(md.w))}</div>`;
    }
    return `<div class="hc${done ? ' done' : ''}"><div class="hc-row"><button class="hc-main" data-act="openHabit" data-h="${h.id}">${head}${dots(h)}${sub}</button>${act}</div>${box}</div>`;
  }

  /* ---------- the habit page ---------- */
  let chartM = 'tib', more = false;
  const CHART = [['tib', 'Time in bed'], ['bed', 'Bedtime'], ['wake', 'Wake time']];
  const hourLabel = m => new Date(2000, 0, 1, 0, Math.round(m)).toLocaleTimeString([], { hour: 'numeric' });
  function chartCard(h) {
    const ch = A.insights && A.insights.chart;
    const xs = recent(h, LOOK).reverse();
    if (!ch || xs.filter(x => x.any).length < 2) return '';
    const t = today(), m = CHART.find(c => c[0] === chartM) ? chartM : 'tib';
    const get = m === 'tib' ? x => (x.tib != null ? x.tib / 60 : null) : m === 'bed' ? bedMin : wakeMin;
    const vals = xs.map(get), have = vals.filter(v => v != null);
    if (have.length < 2) return '';
    let o, ref, fmt;
    const yb = bedFor(h, addDays(t, -1)) != null ? bedFor(h, addDays(t, -1)) : curPlan(h) ? curPlan(h).from : null;
    if (m === 'tib') {
      const p = planFor(h, addDays(t, -1)) || curPlan(h), plan = p && yb != null ? (p.wake + 1440 - yb) / 60 : null;
      const lo = Math.max(0, Math.floor(Math.min(...have, plan || 99) - 1)), hi = Math.ceil(Math.max(...have, plan || 0) + 0.5);
      fmt = v => dur(v * 60);
      o = { min: lo, max: hi, padL: 34, ticks: [lo, Math.round((lo + hi) / 2), hi].filter((v, i, a) => a.indexOf(v) === i).map(v => ({ v, label: `${v} h` })) };
      if (plan) ref = { v: plan, label: `Your plan: ${dur(plan * 60)} in bed` };
    } else {
      const target = m === 'bed' ? yb : wakeFor(h, addDays(t, -1)) != null ? wakeFor(h, addDays(t, -1)) : curPlan(h) ? curPlan(h).wake : null;
      const lo = Math.floor((Math.min(...have, target == null ? Infinity : target) - 20) / 60) * 60, hi = Math.ceil((Math.max(...have, target == null ? -Infinity : target) + 20) / 60) * 60;
      const ticks = [lo, hi];
      if ((hi - lo) % 120 === 0 && hi - lo > 60) ticks.splice(1, 0, (lo + hi) / 2);
      fmt = v => fmtMin(v);
      o = { min: lo, max: hi, padL: 42, ticks: ticks.map(v => ({ v, label: hourLabel(v) })) };
      if (target != null) ref = { v: target, label: m === 'bed' ? `Your bedtime: ${fmtMin(target)}` : `Your wake time: ${fmtMin(target)}` };
    }
    if (ref) o.ref = ref;
    const pts = xs.map((x, i) => ({ x: fmtDate(x.k), v: vals[i], tip: { v: vals[i] == null ? 'Not logged' : fmt(vals[i]), t: `Night of ${fmtDay(x.k)}` } }));
    const label = CHART.find(c => c[0] === m)[1];
    return `<div class="card"><div class="lbl">Last ${plural(xs.length, 'night')}</div>
      <div class="chips" style="margin-bottom:6px">${CHART.map(([id, l]) => `<button class="chip${id === m ? ' on' : ''}" data-act="slChart" data-m="${id}">${l}</button>`).join('')}</div>
      ${ch.line(pts, Object.assign(o, { xLabels: [0, pts.length - 1], fmt, def: 'Tap the chart to see a night', aria: `${label}, last ${xs.length} nights` }))}
      ${ch.table(['Night of', label], xs.slice().reverse().map((x, i) => { const v = vals[xs.length - 1 - i]; return [fmtDate(x.k), v == null ? '–' : fmt(v)]; }))}</div>`;
  }
  function nightsCard(h) {
    const xs = recent(h, more ? 28 : 7), t = today(), tn = nightNow();
    const rows = xs.slice();
    // Tonight, once you've gone to bed.
    if (tn >= t && night(h, tn).any) rows.unshift(night(h, tn));
    if (!rows.length) return '';
    const row = x => {
      const tag = x.ok ? '<span class="tag good">On schedule</span>' : x.bed != null && x.wake != null ? '<span class="tag bad">Off schedule</span>' : x.bed != null && x.k === tn ? '<span class="tag">In bed</span>' : x.any ? '<span class="tag">Part</span>' : '<span class="tag">Not logged</span>';
      const times = x.any ? `${x.bed != null ? fmtTime(x.bed) : '?'} – ${x.wake != null ? fmtTime(x.wake) : '?'}${x.tib != null ? ` · ${dur(x.tib)}` : ''}` : 'Tap to add it';
      return `<button class="hrow sl-n" data-act="slEdit" data-h="${h.id}" data-k="${x.k}"><span class="grow"><b>${esc(shortName(x.k))}</b><small>${esc(times)}</small></span>${tag}</button>`;
    };
    const first = h.plans[0] ? h.plans[0].start : t, can = daysBetween(first, t) > 7;
    return `<div class="card list-card"><div class="lbl" style="padding-top:8px">Nights · tap one to fix it</div>${rows.map(row).join('')}
      ${can ? `<button class="link small" style="margin:8px 0" data-act="slMore">${more ? 'Show fewer' : 'Show 4 weeks'}</button>` : ''}</div>`;
  }
  function planCard(h) {
    const t = today(), p = curPlan(h), tn = nightNow(), b = bedFor(h, tn) != null ? bedFor(h, tn) : p.from;
    let steps = '';
    if (p.step > 0 && p.to < b) {
      const rows = [], i0 = Math.max(0, Math.floor(daysBetween(p.start, t) / Math.max(1, p.every)));
      for (let i = i0; rows.length < 8; i++) {
        const m = Math.max(p.to, p.from - p.step * i);
        rows.push(`<li class="${i === i0 ? 'now' : ''}"><span class="sl" style="font-size:15px">${esc(fmtMin(m))}</span><span>${i === i0 ? 'Now' : `From ${esc(fmtDate(addDays(p.start, i * p.every)))}`}</span><span class="sr">${esc(dur(p.wake + 1440 - m))} in bed</span></li>`);
        if (m <= p.to) break;
      }
      steps = `<ul class="steps">${rows.join('')}</ul>`;
    }
    const win = p.wake + 1440 - b;
    return `<div class="card"><div class="lbl">Your schedule</div>
      <p>In bed by <b>${esc(fmtMin(b))}</b>, up at <b>${esc(fmtMin(p.wake))}</b>. That's <b>${esc(dur(win))}</b> in bed${p.step > 0 && p.to < b ? `, with your bedtime moving ${p.step} min earlier ${p.every === 7 ? 'each week' : `every ${plural(p.every, 'day')}`} until ${esc(fmtMin(p.to))}` : ''}.</p>${steps}
      ${win < 420 ? '<p class="warnmsg">Most adults need at least 7 hours of sleep. A schedule with 7 or more hours in bed is a good goal.</p>' : ''}
      <button class="ghost block" data-act="editPlan" data-h="${h.id}">✎ Change schedule</button></div>`;
  }
  function page(h) {
    const ui = A.ui, t = today(), p = curPlan(h);
    const ch = A.insights && A.insights.chart;
    if (ch) ch.clear();
    if (!p) return `${ui.pageHead(h, 'Building')}<button class="primary block" data-act="editPlan" data-h="${h.id}">Set your schedule</button>${ui.settingsCard(h)}`;
    const w = week(h, weekStart(t)), st = stats(h), run = weekRun(h), total = okNights(h).length;
    const weekMsg = w.on ? 'Weekly goal hit ✓' : w.reachable ? `${plural(w.left, 'more night')} to hit this week's goal${w.target < GOAL ? ` (${w.target} this first week)` : ''}.` : "This week's goal is out of reach. Next week is a fresh start.";
    const tools = grow() ? `<div class="card"><div class="lbl">Sleep tools</div><div class="chips">
        <button class="chip" data-act="growTool" data-tool="wind-down" data-from="habit">${A.glyph('🕯️')} Wind-down plan</button>
        <button class="chip" data-act="growTool" data-tool="cant-sleep" data-from="habit">${A.glyph('🛌')} Can't sleep?</button>
        <button class="chip" data-act="growTool" data-tool="racing-mind" data-from="habit">${A.glyph('💭')} Racing mind</button></div>
        ${windDown() ? `<p class="small" style="margin-bottom:0">${esc(windDown())}.</p>` : ''}</div>` : '';
    return `${ui.pageHead(h, 'Building', `<span class="chip-s accent">${run ? `${plural(run, 'week')} on target` : `${w.ok} of ${w.target} nights`}</span>`)}
      <div class="tiles2">
        <div class="tile"><div class="tv">${w.ok}<span class="muted" style="font-size:15px">/${w.target}</span></div><div class="tl">nights on schedule this week</div></div>
        <div class="tile"><div class="tv">${st.avg != null ? esc(dur(st.avg)) : '—'}</div><div class="tl">average time in bed (2 weeks)</div></div>
        <div class="tile"><div class="tv">${st.spread != null ? `±${Math.round(st.spread)} min` : '—'}</div><div class="tl">how much your wake time moves</div></div>
        <div class="tile"><div class="tv">${total}</div><div class="tl">nights on schedule in total</div></div>
      </div>
      <div class="card"><div class="lbl">This week</div>${dots(h)}<p class="small"><b>${w.ok} of ${w.target} nights</b> on schedule. ${esc(weekMsg)}</p></div>
      ${nightsCard(h)}
      ${chartCard(h)}
      ${planCard(h)}
      ${tools}
      <div class="card"><div class="lbl">How this works</div>
        <p class="small">A night is on schedule when you're in bed by your bedtime (up to 30 minutes late is fine) and up within 30 minutes of your wake time. The goal is ${GOAL} nights a week.</p>
        <p class="small">Tap <b>Going to bed</b> at night and <b>I'm up</b> in the morning, or log the whole night in one tap the next day. Tap any night to fix it.</p>
        <p class="small muted" style="margin-bottom:0">Keep the same wake time every day, weekends too. It sets your body clock, and a steady wake time makes it easier to fall asleep at night. If you snore loudly, stop breathing in your sleep, or have trouble sleeping most nights for 3 months, see a doctor.</p></div>
      ${ui.ifThenCard(h)}
      ${ui.settingsCard(h)}`;
  }

  /* ---------- editing a night ---------- */
  function setNight(h, k, patch) {
    const e = Object.assign({}, h.days[k] && typeof h.days[k] === 'object' ? h.days[k] : {}, patch);
    Object.keys(e).forEach(f => { if (e[f] == null) delete e[f]; });
    if (Object.keys(e).length) h.days[k] = e; else delete h.days[k];
  }
  // Puts a night back the way it was (for Undo).
  const restore = (h, k, prev) => { if (prev) h.days[k] = prev; else delete h.days[k]; };
  const copy = v => (v && typeof v === 'object' ? Object.assign({}, v) : v);
  function editNight(h, k) {
    const x = night(h, k), p = planFor(h, k) || curPlan(h);
    const bv = toHHMM(x.bed != null ? minOf(x.bed) : p ? bedFor(h, k) != null ? bedFor(h, k) : p.from : hm(A.S.sleep || '23:00'));
    const wv = toHHMM(x.wake != null ? minOf(x.wake) : p ? p.wake : hm(A.S.wake || '07:00'));
    A.modal(`<h2>${esc(nightName(k).startsWith('Night of') ? nightName(k) : `${nightName(k)}, ${fmtDay(k)}`)}</h2>
      <p class="muted small">${x.plan ? `Your plan for this night: in bed by ${esc(fmtMin(bedFor(h, k)))}, up at ${esc(fmtMin(wakeFor(h, k)))}.` : 'Log when you went to bed and when you got up.'}</p>
      <div class="grid2"><label class="fld"><span>Went to bed</span><input id="sl-bed" type="time" value="${esc(bv)}"></label>
      <label class="fld"><span>Got up</span><input id="sl-wake" type="time" value="${esc(wv)}"></label></div>
      <p class="muted small">A bedtime after midnight counts for this night too.</p>
      <div class="setup-nav">${h.days[k] ? '<button class="ghost" id="sl-clear">Clear night</button>' : '<button class="ghost" data-act="closeModal">Cancel</button>'}<button class="primary" id="sl-ok">Save</button></div>`);
    $('#sl-ok').onclick = () => {
      const b = $('#sl-bed').value, w = $('#sl-wake').value;
      if (!b || !w) return toast('Pick both times');
      const bed = at(k, 0, evening(hm(b))), wake = at(k, 1, hm(w));
      if (wake <= bed) return toast('Your wake-up time has to be after your bedtime');
      if (wake - bed > 18 * 36e5) return toast('That is more than 18 hours. Check the times.');
      if (wake > Date.now() + 5 * 6e4) return toast("That wake-up time hasn't happened yet");
      const prev = copy(h.days[k]);
      setNight(h, k, { bed, wake });
      A.save(); A.closeModal(); A.render();
      const y = night(h, k);
      toast(`${fmtDay(k)}: ${dur(y.tib)} in bed${y.ok ? ' · on schedule ✓' : ''}`, 'Undo', () => { restore(h, k, prev); A.save(); A.render(); });
    };
    const cl = $('#sl-clear');
    if (cl) cl.onclick = () => {
      const prev = copy(h.days[k]);
      delete h.days[k];
      A.save(); A.closeModal(); A.render();
      toast('Night cleared', 'Undo', () => { restore(h, k, prev); A.save(); A.render(); });
    };
  }

  /* ---------- the plan editor (add the habit, change the schedule, first-time setup) ---------- */
  function errors(d) {
    if (!d.wakeT || !d.bedT) return 'Pick a wake-up time and a bedtime.';
    const win = windowMin(d.bedT, d.wakeT);
    if (win < 240 || win > 960) return 'Pick a bedtime 4 to 16 hours before you wake up.';
    if (d.earlier) {
      if (!d.goalT) return 'Pick your final bedtime.';
      if (!(evening(hm(d.goalT)) < evening(hm(d.bedT)))) return 'Your final bedtime has to be earlier than the starting one.';
      if (windowMin(d.goalT, d.wakeT) > 960) return 'Your final bedtime is more than 16 hours before you wake up.';
    }
    return '';
  }
  function preview(d) {
    const err = errors(d);
    if (err) return `<p class="warnmsg">${esc(err)}</p>`;
    const win = windowMin(d.bedT, d.wakeT), note = '<p class="small muted">Keep the same wake time every day, weekends too. It\'s the anchor for your body clock.</p>';
    const short = win < 420 ? '<p class="warnmsg">Most adults need at least 7 hours of sleep. A bedtime that gives you 7 or more hours in bed is a good goal, even if you get there step by step.</p>' : '';
    const top = `<p>In bed by <b>${esc(fmtMin(hm(d.bedT)))}</b>, up at <b>${esc(fmtMin(hm(d.wakeT)))}</b>. That's <b>${esc(dur(win))}</b> in bed.</p>`;
    if (!d.earlier) return `${top}${short}${note}`;
    const from = evening(hm(d.bedT)), to = evening(hm(d.goalT)), step = Math.max(5, num(d.step, 15)), every = Math.max(1, num(d.every, 7)), rows = [];
    for (let i = 0, m = from; rows.length < 10; i++) { rows.push({ k: addDays(today(), i * every), m }); if (m <= to) break; m = Math.max(to, m - step); }
    return `${top}<ul class="pv-list">${rows.map(r => `<li><span>${esc(fmtDay(r.k))}</span><b>${esc(fmtMin(r.m))}</b></li>`).join('')}</ul>
      <p class="small">At the end: ${esc(dur(hm(d.wakeT) + 1440 - to))} in bed.</p>${note}`;
  }
  function editor(d) {
    const ui = A.ui;
    return `<div class="grid2"><label class="fld"><span>Wake up at</span><input type="time" data-plan="wakeT" value="${esc(d.wakeT)}"></label>
      <label class="fld"><span>In bed by</span><input type="time" data-plan="bedT" value="${esc(d.bedT)}"></label></div>
      <div class="fld"><span>Over time</span>${ui.segHTML('earlier', d.earlier, [[false, 'Keep this bedtime'], [true, 'Move it earlier']])}</div>
      ${d.earlier ? `<div class="grid2"><label class="fld"><span>Final bedtime</span><input type="time" data-plan="goalT" value="${esc(d.goalT)}"></label>
        <label class="fld"><span>Earlier by</span><select data-plan="step" data-num="1">${ui.optsHTML([10, 15, 30], d.step, n => `${n} min`)}</select></label></div>
        <label class="fld"><span>How often</span><select data-plan="every" data-num="1">${ui.optsHTML([7, 14], d.every, ui.evLabel)}</select></label>` : ''}
      <div class="preview" id="pe-preview">${preview(d)}</div>`;
  }

  A.addKind('sleep', {
    title: 'Change your sleep schedule',
    setupSub: 'Pick a wake-up time you can keep every day, then a bedtime that gives you enough time in bed.',
    draft(d) {
      const wake = toHHMM(hm(A.S.wake || '07:00')), bed = toHHMM(hm(A.S.sleep || '23:00'));
      Object.assign(d, { wakeT: wake, bedT: bed, earlier: false, goalT: toHHMM(evening(hm(bed)) - 60), step: 15, every: 7 });
    },
    fromHabit(h, d) {
      const p = curPlan(h);
      if (!p) return;
      const b = bedFor(h, nightNow()) != null ? bedFor(h, nightNow()) : p.from, down = p.step > 0 && p.to < b;
      Object.assign(d, { wakeT: toHHMM(p.wake), bedT: toHHMM(b), earlier: down, goalT: toHHMM(down ? p.to : b - 60), step: down ? p.step : 15, every: p.every || 7 });
    },
    errors, editor, preview,
    commit(h, d, pushPlan) {
      const from = evening(hm(d.bedT)), to = d.earlier ? Math.min(from, evening(hm(d.goalT))) : from;
      pushPlan(h, { wake: hm(d.wakeT), from, to, step: to < from ? Math.max(5, Math.round(num(d.step, 15))) : 0, every: Math.max(1, Math.round(num(d.every, 7))) });
    },
    sum: d => `Up at <b>${esc(fmtMin(hm(d.wakeT)))}</b>, in bed by <b>${esc(fmtMin(hm(d.bedT)))}</b>`,
    card, page,
    status(h) {
      const b = bedFor(h, nightNow()), w = week(h, weekStart(today()));
      return `${b != null ? `Bed by ${fmtMin(b)} · ` : ''}${w.ok} of ${w.target} nights this week`;
    },
    ychip(h, y) {
      const x = night(h, y);
      if (!x.plan || !x.any) return null;
      return x.ok ? { ok: true, text: '✓' } : { ok: false, text: '✗' };
    },
    fix: editNight,
    // For the day sheet: the night that starts on day k, like the list on the sleep page.
    day(h, k) {
      const x = night(h, k), t = today();
      if (!x.plan) return null;
      const times = `Night: ${x.bed != null ? fmtTime(x.bed) : '?'} – ${x.wake != null ? fmtTime(x.wake) : '?'}${x.tib != null ? ` · ${dur(x.tib)}` : ''}`;
      if (x.ok) return { sub: times, tag: 'On schedule', cls: 'good' };
      if (x.bed != null && x.wake != null) return { sub: times, tag: 'Off schedule', cls: 'bad' };
      if (x.any) return { sub: times, tag: k >= t ? 'In bed' : 'Part', cls: '' };
      const b = bedFor(h, k);
      return { sub: k >= t ? (b != null ? `Bed by ${fmtMin(b)} tonight` : 'Tonight') : 'Night not logged', tag: '', cls: '' };
    },
    week(h, ws) {
      const w = week(h, ws);
      if (!w.target || !w.past) return null;
      const open = addDays(ws, 6) >= today(), need = open ? Math.min(w.target, w.past) : w.target;
      return { status: w.ok >= need ? 'good' : w.ok >= need - 1 ? 'ok' : 'bad', hits: w.ok, target: w.target,
        text: `${w.ok} of ${w.past} nights on schedule${open ? ' so far' : ''}${w.avg != null ? ` · ${dur(w.avg)} in bed on average` : ''}` };
    },
    suggest(h, ws, cur, prev) {
      if (cur.status === 'bad' && prev && prev.status === 'bad') {
        return { h: h.id, tone: 'down', text: `${h.name} has been hard two weeks running. Your wake time matters most, so keep that steady. Then try starting your wind-down earlier, or a bedtime you can really keep.`, label: `Open ${h.name}`, open: true };
      }
      return null;
    },
    report(h) {
      const y = night(h, addDays(today(), -1)), w = week(h, weekStart(today()));
      return `${y.tib != null ? `last night ${dur(y.tib)} in bed ${y.ok ? '✓' : '✗'}` : 'last night not logged'} · ${w.ok}/${w.target} nights on schedule this week`;
    },
    quick(h) {
      const md = mode(h);
      if (!md) return null;
      if (md.m === 'night') {
        return md.x.bed != null ? { sub: `In bed since ${fmtTime(md.x.bed)}`, btn: '' }
          : { sub: `Bed by ${fmtMin(md.b)}`, btn: `<button class="primary sm" data-act="slBed" data-h="${h.id}">Going to bed</button>` };
      }
      if (md.m === 'morning') {
        return md.up ? { sub: `In bed at ${fmtTime(md.x.bed)}`, btn: `<button class="primary sm" data-act="slUp" data-h="${h.id}">I'm up</button>` }
          : { sub: `${nightName(md.k)} isn't logged yet`, btn: `<button class="ghost sm" data-act="slLog" data-h="${h.id}" data-k="${md.k}">Log it</button>` };
      }
      return { sub: md.x.tib != null ? `${nightName(md.k)}: ${dur(md.x.tib)} in bed${md.x.ok ? ' ✓' : ''}` : `Bed by ${fmtMin(md.b)} tonight`, btn: '' };
    }
  });

  /* ---------- buttons ---------- */
  const hOf = el => { const h = A.H(el.dataset.h); return h && h.kind === 'sleep' ? h : null; };
  A.addActs({
    slBed: el => {
      const h = hOf(el);
      if (!h) return;
      const k = nightNow(), now = Date.now(), prev = copy(h.days[k]);
      if (h.days[k] && h.days[k].bed) return toast(`Already in bed since ${fmtTime(h.days[k].bed)}`);
      setNight(h, k, { bed: now });
      A.save(); A.buzz('done'); A.render();
      toast(`Good night. In bed at ${fmtTime(now)}`, 'Undo', () => { restore(h, k, prev); A.save(); A.render(); });
    },
    slUnbed: el => {
      const h = hOf(el), k = el.dataset.k;
      if (!h || !h.days[k]) return;
      const prev = copy(h.days[k]);
      setNight(h, k, { bed: null });
      A.save(); A.render();
      toast('Bedtime removed', 'Undo', () => { restore(h, k, prev); A.save(); A.render(); });
    },
    slUp: el => {
      const h = hOf(el);
      if (!h) return;
      const now = Date.now(), k = addDays(calKey(now), -1), prev = copy(h.days[k]);
      setNight(h, k, { wake: now });
      A.save();
      const x = night(h, k);
      A.buzz(x.ok ? 'goal' : 'done'); A.render();
      toast(x.tib != null ? `Morning. ${dur(x.tib)} in bed${x.ok ? ' · on schedule ✓' : ''}` : `Morning. Up at ${fmtTime(now)}`, 'Undo', () => { restore(h, k, prev); A.save(); A.render(); });
    },
    slLog: el => {
      const h = hOf(el), k = el.dataset.k;
      if (!h || !k) return;
      const x = night(h, k);
      if (!x.plan) return editNight(h, k);
      const prev = copy(h.days[k]);
      setNight(h, k, { bed: x.bed != null ? x.bed : x.tb, wake: x.wake != null ? x.wake : x.tw });
      A.save();
      const y = night(h, k);
      A.buzz(y.ok ? 'goal' : 'done'); A.render();
      toast(`${nightName(k)} logged${y.ok ? ' · on schedule ✓' : ''}`, 'Undo', () => { restore(h, k, prev); A.save(); A.render(); });
    },
    slEdit: el => { const h = hOf(el); if (h && el.dataset.k) editNight(h, el.dataset.k); },
    slMore: () => { more = !more; A.render(); },
    slChart: el => { chartM = el.dataset.m; A.render(); }
  });
  A.onRender(v => { if (v === 'habit' && A.insights && document.querySelector('.lc')) A.insights.chart.bind(); });

  /* ---------- the Sleep path: a way to the habit ---------- */
  if (A.grow && A.grow.addPathCard) {
    A.grow.addPathCard(area => {
      if (area !== 'sleep') return '';
      const h = H();
      if (h) {
        const w = week(h, weekStart(today()));
        return `<div class="card"><div class="lbl">${A.glyph(ICON)} Your sleep schedule</div><p class="small" style="margin-top:0">${w.ok} of ${w.target} nights on schedule this week.</p>
          <button class="ghost block" data-act="openHabit" data-h="${h.id}">Open ${esc(h.name)}</button></div>`;
      }
      return `<div class="card"><div class="lbl">${A.glyph(ICON)} Track your sleep schedule</div><p class="small" style="margin-top:0">Set a wake time and a bedtime, then log your nights with one tap. Stepwise shows how steady your sleep is and how it goes with your mood and energy.</p>
        <button class="primary block" data-act="addTpl" data-t="sleep">Add Sleep schedule</button></div>`;
    });
  }

  // For Your patterns (insights.js), How far you've come (progress.js) and reminders (reminders.js).
  A.sleep = {
    night, week, weekRun, okNights, bedFor, wakeFor, nightNow, dur, at,
    // On schedule the night before day k: what the check-in on day k is about.
    nightBefore: (h, k) => night(h, addDays(k, -1)).ok,
    // The time-in-bed metric (hours a night), plus the usual bedtime.
    metric(h) {
      if (!h.plans[0]) return null;
      const s = h.plans[0].start, p = curPlan(h), b = bedFor(h, nightNow());
      const plan = p && b != null ? (p.wake + 1440 - b) / 60 : null;
      return {
        h, start: s, mode: 'avg', up: true, per: k => { const x = night(h, k); return x.tib != null ? x.tib / 60 : null; },
        fmt: v => `${dur(v * 60)} in bed`, short: v => dur(v * 60), tick: v => `${Math.round(v * 10) / 10} h`, label: 'time in bed a night',
        ref: plan ? { v: plan, label: `Your plan: ${dur(plan * 60)} in bed` } : null,
        also: { h, start: s, mode: 'avg', up: false, time: true, per: k => bedMin(night(h, k)), fmt: v => fmtMin(v), short: v => fmtMin(v), label: 'bedtime' },
        facts: [okNights(h).length ? `${plural(okNights(h).length, 'night')} on schedule` : ''].filter(Boolean)
      };
    },
    // When the wind-down reminder for tonight would go off, given minutes of lead time. Null without a plan.
    windDownAt(h, lead) {
      const k = nightNow(), b = bedFor(h, k);
      return b == null ? null : { k, ts: at(k, 0, b - lead), min: b - lead, inBed: !!(h.days[k] && h.days[k].bed) };
    }
  };
})();
