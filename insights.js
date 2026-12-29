/* Stepwise "Your patterns" screen and the monthly well-being check.
   Reads the daily check-in (S.checkins, see CI_ROWS in app.js) and the habits, and shows:
   - which habits go with better days: check-in averages on days a habit went well vs days it didn't,
   - week-by-week averages for each check-in question,
   - a mood calendar with one square per day,
   - the monthly well-being check (WHO-5).
   It never changes habits or check-ins. The only things it saves are S.wellbeing, a list of
   { day, t, a: [five answers, 0 to 5], score: 0 to 100 }, and S.wbSnooze, the day the Today nudge comes back
   after "Not now". */
'use strict';
(function () {
  const A = window.Stepwise;
  if (!A) return;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const { esc, pad, modal, closeModal, today, addDays, weekStart, fmtDate, plural } = A;

  /* ---------- check-in data ---------- */
  const UP = { mood: true, energy: true, stress: false, sleep: true, crave: false };
  const TAGS = { mood: ['Better mood', 'Lower mood'], energy: ['More energy', 'Less energy'], stress: ['Less stress', 'More stress'], sleep: ['Better sleep', 'Worse sleep'], crave: ['Fewer urges', 'Stronger urges'] };
  const MET = A.ciRows.map(r => ({ f: r.f, name: r.short || r.name, words: r.opts, emoji: !!r.emoji, up: UP[r.f] !== false, tags: TAGS[r.f] || ['Better', 'Worse'] }));
  const MET_BY = Object.fromEntries(MET.map(m => [m.f, m]));
  const CI = () => (A.S.checkins && typeof A.S.checkins === 'object' ? A.S.checkins : {});
  function val(k, f) {
    const c = CI()[k], v = c ? Number(c[f]) : NaN;
    return v >= 1 && v <= 5 ? Math.round(v) : null;
  }
  const avg = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const one = n => (Math.round(n * 10) / 10).toFixed(1);
  const isDay = k => /^\d{4}-\d{2}-\d{2}$/.test(k);
  const ciDays = () => Object.keys(CI()).filter(k => isDay(k) && MET.some(m => val(k, m.f) != null)).sort();
  // The mood faces, in words, for text and screen readers (the faces themselves are drawn).
  const FACE = ['very low', 'low', 'okay', 'good', 'great'];
  const word = (m, v) => (m.emoji ? FACE[v - 1] : String(m.words[v - 1]).toLowerCase());

  /* ---------- what goes with better days ---------- */
  // A difference shows once each side has at least MIN_N days and the averages differ by MIN_DIFF on the 1 to 5 scale.
  const MIN_N = 5, MIN_DIFF = 0.3;
  // How a habit went on day k: true (went well), false (didn't), or null (the day doesn't count).
  function testFor(h) {
    if (h.kind === 'build') {
      const g = A.goalFor(h, today());
      // Daily amount goals (water, servings) compare goal days; the rest compare days you did it at all.
      const goalDays = !!g && g.perWeek >= 7 && h.type !== 'check';
      return {
        on: k => { const gk = A.goalFor(h, k); if (!gk) return null; return goalDays ? A.valOn(h, k) >= gk.goal : A.valOn(h, k) > 0; },
        yes: goalDays ? 'on days you reached your goal' : 'on days you did it', no: "on days you didn't"
      };
    }
    if (h.kind === 'cut') {
      const L = h.phase === 'measure' ? null : A.limitFor(h, today());
      return {
        on: k => { if (h.phase === 'measure' || A.calc.awayOn(h, k)) return null; const lk = A.limitFor(h, k); return lk == null ? null : A.countOn(h, k) <= lk; },
        yes: A.calc.soberPlan(h, today()) ? 'on days you kept to your plan' : L === 0 ? 'on slip-free days' : 'on days within your limit', no: A.calc.soberPlan(h, today()) ? "on days you didn't" : L === 0 ? 'on days with a slip' : 'on days over it'
      };
    }
    if (h.kind === 'clock') {
      return { on: k => { const s = A.clockStatus(h, k); return s === 'ok' ? true : s === 'late' ? false : null; }, yes: 'on days you stopped work on time', no: 'on days you worked late' };
    }
    if (h.kind === 'spend') return { on: k => (A.calc.awayOn(h, k) ? null : A.spentOn(h, k) === 0), yes: 'on days you spent nothing on it', no: 'on days you did' };
    // Sleep schedule (sleep.js): the day after a night on schedule. The check-in that day is already about that night.
    if (h.kind === 'sleep' && A.sleep) return { on: k => A.sleep.nightBefore(h, k), yes: 'after nights on schedule', no: 'after other nights', sameDay: true };
    return null;
  }
  // Averages of each metric on "went well" days vs the rest. Sleep is logged the next morning, so for habits
  // it is read from the day after ("sleep that night").
  function compare(on, metrics, days, nextSleep) {
    const out = [], gs = days.map(on);
    metrics.forEach(m => {
      const yes = [], no = [];
      days.forEach((k, i) => {
        const g = gs[i];
        if (g == null) return;
        const v = val(nextSleep && m.f === 'sleep' ? addDays(k, 1) : k, m.f);
        if (v != null) (g ? yes : no).push(v);
      });
      if (yes.length < MIN_N || no.length < MIN_N) return;
      const a = avg(yes), b = avg(no);
      if (Math.abs(a - b) < MIN_DIFF) return;
      out.push({ m, a, b, na: yes.length, nb: no.length, d: a - b, good: m.up ? a > b : a < b, night: nextSleep && m.f === 'sleep' });
    });
    return out;
  }
  function findings() {
    const t = today(), all = ciDays(), res = [];
    if (!all.length) return res;
    const days = [];
    for (let k = all[0]; k < t; k = addDays(k, 1)) days.push(k); // today is not over yet, so habits skip it
    A.active().forEach(h => {
      const tst = testFor(h);
      if (!tst) return;
      const on = k => (k < h.created ? null : tst.on(k));
      compare(on, MET, days, !tst.sameDay).forEach(r => res.push(Object.assign(r, { icon: h.icon, name: h.name, yes: tst.yes, no: tst.no })));
    });
    const slept = k => { const v = val(k, 'sleep'); return v == null ? null : v >= 4; };
    compare(slept, MET.filter(m => m.f !== 'sleep'), days.concat(t), false)
      .forEach(r => res.push(Object.assign(r, { icon: '🛏️', name: 'Sleep', yes: "after a good night's sleep", no: 'after other nights' })));
    return res.sort((x, y) => Math.abs(y.d) - Math.abs(x.d) || Math.min(y.na, y.nb) - Math.min(x.na, x.nb));
  }
  let showAll = false;
  function findingsCard() {
    const n = ciDays().length, list = findings();
    const intro = '<p class="muted small">Averages from your check-in, on its 1 to 5 scale. These are patterns in your own days, not proof that one causes the other, but they are a good place to start experimenting.</p>';
    if (!list.length) {
      const msg = n < 14
        ? `Patterns show up here after about two weeks of check-ins. You have ${plural(n, 'check-in')} so far.`
        : 'No clear patterns yet. A pattern shows up once there are at least 5 days on each side and the averages differ by 0.3 or more.';
      return `<div class="card"><div class="lbl">What goes with your better days</div><p class="small">${msg}</p></div>`;
    }
    const shown = showAll ? list : list.slice(0, 5);
    const row = r => {
      const what = r.night ? 'Sleep that night' : r.m.name;
      return `<div class="pat"><div class="pat-t">${A.ico(r.icon)}<b>${esc(r.name)}</b><span class="tag ${r.good ? 'good' : 'bad'}">${esc(r.m.tags[r.good ? 0 : 1])}</span></div>
        <div class="pat-s">${esc(what)} ${r.m.f === 'crave' && !r.night ? 'average' : 'averages'} <b>${one(r.a)}</b> ${esc(r.yes)}, vs <b>${one(r.b)}</b> ${esc(r.no)}.</div>
        <div class="pat-n">${plural(r.na, 'day')} vs ${plural(r.nb, 'day')}</div></div>`;
    };
    return `<div class="card"><div class="lbl">What goes with your better days</div>${intro}${shown.map(row).join('')}
      ${list.length > 5 ? `<button class="link small" data-act="patAll">${showAll ? 'Show fewer' : `Show ${list.length - 5} more`}</button>` : ''}</div>`;
  }

  /* ---------- line chart ---------- */
  // One series: 2px line, 8px dots ringed in the card colour, hairline grid. Tapping (or hovering) snaps a
  // crosshair to the nearest point and fills the readout above the chart. Gaps (null) break the line.
  // A point can also carry at (a day number, so uneven gaps show as they were) and raw (a second value, drawn as
  // a small ring behind the line: one weigh-in next to the trend). o.ends draws only the line's last dot.
  const charts = {};
  let chartN = 0;
  function lineChart(pts, o) {
    const W = 320, H = 150, L = o.padL || 30, R = 16, T = 18, B = 24, pw = W - L - R, ph = H - T - B, n = pts.length;
    const span = n > 1 && pts[0].at != null ? pts[n - 1].at - pts[0].at : 0;
    const X = i => L + (n === 1 ? pw / 2 : span ? ((pts[i].at - pts[0].at) * pw) / span : (i * pw) / (n - 1)), Y = v => T + ((o.max - v) / (o.max - o.min)) * ph;
    const id = 'lc' + ++chartN;
    charts[id] = { xs: pts.map((p, i) => X(i)), tips: pts.map(p => p.tip), W, def: o.def || '' };
    const grid = o.ticks.map(t => `<line class="lc-grid" x1="${L}" x2="${W - R}" y1="${Y(t.v)}" y2="${Y(t.v)}"/>${t.icon ? A.glyphAt(t.icon, L - 24, Y(t.v) - 9, 18, 'lc-face') : `<text class="lc-y" x="${L - 6}" y="${Y(t.v) + 4}">${esc(t.label)}</text>`}`).join('');
    // A reference line (a baseline or a goal): o.ref = { v, label }. The label goes in a key under the chart.
    const ref = o.ref ? `<line class="lc-ref${o.ref.label ? ' dash' : ''}" x1="${L}" x2="${W - R}" y1="${Y(o.ref.v)}" y2="${Y(o.ref.v)}"/>` : '';
    let d = '', pen = false, last = -1;
    pts.forEach((p, i) => {
      if (p.v == null) { pen = false; return; }
      d += `${pen ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(p.v).toFixed(1)}`;
      pen = true; last = i;
    });
    const raw = pts.map((p, i) => (p.raw == null ? '' : `<circle class="lc-raw" cx="${X(i).toFixed(1)}" cy="${Y(p.raw).toFixed(1)}" r="3"/>`)).join('');
    const dots = pts.map((p, i) => (p.v == null || (o.ends && i !== last) ? '' : `<circle class="lc-dot" cx="${X(i).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="4"/>`)).join('');
    const xl = (o.xLabels || [0, n - 1]).filter((i, j, a) => i >= 0 && i < n && a.indexOf(i) === j)
      .map(i => `<text class="lc-x" x="${X(i)}" y="${H - 6}" text-anchor="${n > 1 && i === 0 ? 'start' : n > 1 && i === n - 1 ? 'end' : 'middle'}">${esc(pts[i].x)}</text>`).join('');
    // The last value, above its dot, or below it when the line comes down into it (or there's no room above).
    let prev = last - 1;
    while (prev >= 0 && pts[prev].v == null) prev--;
    const ly = last >= 0 ? Y(pts[last].v) : 0, under = last >= 0 && ((prev >= 0 && Y(pts[prev].v) < ly - 2) || ly - 9 < T) && ly + 18 <= T + ph + 4;
    const end = last >= 0 ? `<text class="lc-end" x="${X(last)}" y="${under ? ly + 18 : ly - 9}" text-anchor="${n > 1 && last === n - 1 ? 'end' : 'middle'}">${esc(o.fmt(pts[last].v))}</text>` : '';
    return `<div class="lc" data-id="${id}"><div class="lc-read" aria-live="polite">${esc(o.def || '')}</div>
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.aria)}" tabindex="0">${grid}${ref}${raw}<path class="lc-line" d="${d}"/>${dots}${xl}${end}
      <line class="lc-xh" x1="0" x2="0" y1="${T - 6}" y2="${T + ph}" visibility="hidden"/></svg>${o.ref && o.ref.label ? `<div class="lc-key"><i aria-hidden="true"></i>${esc(o.ref.label)}</div>` : ''}</div>`;
  }
  function bindCharts() {
    $$('.lc').forEach(el => {
      const c = charts[el.dataset.id];
      if (!c || el.dataset.bound) return;
      el.dataset.bound = '1';
      const svg = $('svg', el), xh = $('.lc-xh', el), read = $('.lc-read', el);
      let cur = -1;
      const show = i => {
        cur = i;
        xh.setAttribute('x1', c.xs[i]); xh.setAttribute('x2', c.xs[i]); xh.setAttribute('visibility', 'visible');
        const b = document.createElement('b'), s = document.createElement('span');
        b.textContent = c.tips[i].v; s.textContent = c.tips[i].t;
        read.replaceChildren(b, s);
      };
      const hide = () => { cur = -1; xh.setAttribute('visibility', 'hidden'); read.textContent = c.def; };
      const at = e => {
        const box = svg.getBoundingClientRect(), x = ((e.clientX - box.left) / box.width) * c.W;
        let best = 0;
        c.xs.forEach((xx, i) => { if (Math.abs(xx - x) < Math.abs(c.xs[best] - x)) best = i; });
        return best;
      };
      svg.addEventListener('pointerdown', e => show(at(e)));
      svg.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') show(at(e)); });
      svg.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hide(); });
      svg.addEventListener('keydown', e => {
        if (e.key === 'ArrowRight') show(cur < 0 ? 0 : Math.min(c.xs.length - 1, cur + 1));
        else if (e.key === 'ArrowLeft') show(cur < 0 ? c.xs.length - 1 : Math.max(0, cur - 1));
        else if (e.key === 'Escape') hide();
        else return;
        e.preventDefault();
      });
      svg.addEventListener('blur', hide);
    });
  }
  const tableView = (head, rows) => `<details class="tblv"><summary>Show the numbers</summary><table><thead><tr>${head.map((h, i) => `<th${i ? ' class="n"' : ''}>${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(r => `<tr>${r.map((c, i) => `<td${i ? ' class="n"' : ''}>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></details>`;

  /* ---------- week by week ---------- */
  let wkMetric = 'mood';
  function weekly(f) {
    const ws0 = weekStart(today()), out = [];
    for (let i = 11; i >= 0; i--) {
      const ws = addDays(ws0, -7 * i), vs = [];
      for (let d = 0; d < 7; d++) { const v = val(addDays(ws, d), f); if (v != null) vs.push(v); }
      out.push({ ws, v: avg(vs), n: vs.length });
    }
    return out;
  }
  function weeklyCard() {
    const have = MET.filter(m => weekly(m.f).some(w => w.n));
    if (!have.length) return '';
    const m = have.find(x => x.f === wkMetric) || have[0], wk = weekly(m.f);
    const pts = wk.map((w, i) => ({
      x: i === wk.length - 1 ? 'This week' : fmtDate(w.ws),
      v: w.v,
      tip: {
        v: w.v == null ? 'No check-ins' : `${one(w.v)} (${word(m, Math.round(w.v))})`,
        t: `${i === wk.length - 1 ? 'This week' : `Week of ${fmtDate(w.ws)}`} · ${plural(w.n, 'check-in')}`
      }
    }));
    const chart = lineChart(pts, {
      min: 1, max: 5, padL: m.emoji ? 30 : 58, ticks: [1, 3, 5].map(v => (m.emoji ? { v, icon: m.words[v - 1], label: word(m, v) } : { v, label: m.words[v - 1] })), xLabels: [0, 5, 11],
      fmt: v => one(v), def: 'Tap the chart to see a week', aria: `${m.name}, weekly average over the last 12 weeks, on a 1 to 5 scale`
    });
    return `<div class="card"><div class="lbl">Week by week</div>
      <div class="chips mchips" role="group" aria-label="Pick what to chart">${have.map(x => `<button class="chip${x.f === m.f ? ' on' : ''}" data-act="patMetric" data-f="${x.f}" aria-pressed="${x.f === m.f}">${esc(x.name)}</button>`).join('')}</div>
      <p class="muted small" style="margin:10px 0 0">${esc(m.name)}, weekly average, last 12 weeks.${m.up ? '' : ' Lower is better.'}</p>
      ${chart}
      ${tableView(['Week of', m.name, 'Check-ins'], wk.slice().reverse().map(w => [fmtDate(w.ws), w.v == null ? '–' : one(w.v), String(w.n)]))}</div>`;
  }

  /* ---------- mood calendar (a year in pixels) ---------- */
  let pxYear = null, pxM = '', pxSel = '';
  const MONTH_LETTERS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
  const monthName = (y, m, o) => new Date(y, m - 1, 1).toLocaleDateString(undefined, o || { month: 'long' });
  function calendarCard() {
    const t = today(), ty = +t.slice(0, 4), y = pxYear || ty, all = ciDays();
    const years = [...new Set(all.map(k => +k.slice(0, 4)).concat(ty))].sort();
    if (!all.length) return '';
    const since = all[0]; // days before the first check-in stay blank rather than showing as missed
    const cols = MONTH_LETTERS.map((ml, i) => {
      const m = i + 1, dim = new Date(y, m, 0).getDate(), mk = `${y}-${pad(m)}`;
      let cells = '', n = 0, sum = 0;
      for (let d = 1; d <= 31; d++) {
        const k = `${mk}-${pad(d)}`;
        if (d > dim || k > t || k < since) { cells += '<i class="px"></i>'; continue; }
        const v = val(k, 'mood');
        if (v) { n++; sum += v; }
        cells += `<i class="px ${v ? 'm' + v : 'e'}"></i>`;
      }
      const label = `${monthName(y, m)}: ${n ? `${plural(n, 'mood')} logged, average ${one(sum / n)} out of 5` : 'nothing logged'}`;
      return `<button class="pxcol" data-act="pxMonth" data-m="${mk}"${`${mk}-01` > t ? ' disabled' : ''} aria-label="${esc(label)}"><span class="pxm" aria-hidden="true">${ml}</span>${cells}</button>`;
    }).join('');
    const dayCol = `<div class="pxdays" aria-hidden="true"><span class="pxm"></span>${Array.from({ length: 31 }, (_, i) => `<i>${[1, 10, 20, 31].includes(i + 1) ? i + 1 : ''}</i>`).join('')}</div>`;
    const yi = years.indexOf(y);
    const nav = years.length > 1 ? `<div class="pxnav"><button class="ghost sm" data-act="pxYear" data-y="${years[yi - 1]}"${yi > 0 ? '' : ' disabled'} aria-label="Previous year">‹</button><b>${y}</b><button class="ghost sm" data-act="pxYear" data-y="${years[yi + 1]}"${yi < years.length - 1 ? '' : ' disabled'} aria-label="Next year">›</button></div>` : '';
    const legend = `<div class="pxleg">${MET_BY.mood.words.map((e, i) => `<span><i class="px m${i + 1}"></i>${A.glyph(e)}<span class="vh">${FACE[i]}</span></span>`).join('')}<span><i class="px e"></i>None</span></div>`;
    return `<div class="card"><div class="steprow" style="align-items:center"><div class="lbl" style="margin:0">Mood calendar${years.length > 1 ? '' : ` · ${y}`}</div>${nav}</div>
      <p class="muted small" style="margin:6px 0 12px">One square per day. Tap a month to see its days.</p>
      <div class="pxgrid">${dayCol}${cols}</div>${legend}</div>`;
  }
  function dayLine(k) {
    const parts = MET.map(m => { const v = val(k, m.f); return v == null ? '' : m.emoji ? `${m.name} ${A.glyph(m.words[v - 1])}` : `${m.name} <b>${esc(word(m, v))}</b>`; }).filter(Boolean);
    return `<p class="small"><b>${esc(fmtDate(k, { weekday: 'long', month: 'long', day: 'numeric' }))}</b><br>${parts.length ? parts.join(' · ') : '<span class="muted">No check-in that day.</span>'}</p>`;
  }
  function monthHTML() {
    const [y, m] = pxM.split('-').map(Number), t = today(), dim = new Date(y, m, 0).getDate(), lead = (new Date(y, m - 1, 1).getDay() + 6) % 7;
    let cells = ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(d => `<span class="wd">${d}</span>`).join('') + '<span></span>'.repeat(lead);
    const days = [];
    for (let d = 1; d <= dim; d++) {
      const k = `${pxM}-${pad(d)}`, v = val(k, 'mood');
      if (k <= t) days.push(k);
      cells += `<button class="pxd${v ? ' m' + v : ''}${k === pxSel ? ' sel' : ''}" data-act="pxDay" data-k="${k}"${k > t ? ' disabled' : ''} aria-label="${esc(fmtDate(k, { month: 'long', day: 'numeric' }))}${v ? `, mood ${v} of 5` : ''}"><span>${d}</span>${v ? MET_BY.mood.words[v - 1] : ''}</button>`;
    }
    const logged = days.filter(k => MET.some(x => val(k, x.f) != null));
    const avgs = MET.map(x => { const vs = days.map(k => val(k, x.f)).filter(v => v != null); return vs.length ? `${x.name} <b>${one(avg(vs))}</b>` : ''; }).filter(Boolean);
    const next = `${m === 12 ? y + 1 : y}-${pad(m === 12 ? 1 : m + 1)}`;
    const detail = pxSel ? dayLine(pxSel)
      : `<p class="small">${logged.length ? `${plural(logged.length, 'check-in')}. Averages: ${avgs.join(' · ')}` : 'No check-ins this month.'}</p><p class="muted small">Tap a day to see its check-in.</p>`;
    return `<div class="pxhead"><button class="ghost sm" data-act="pxNav" data-d="-1" aria-label="Previous month">‹</button><h2>${esc(monthName(y, m, { month: 'long', year: 'numeric' }))}</h2>
      <button class="ghost sm" data-act="pxNav" data-d="1"${`${next}-01` > t ? ' disabled' : ''} aria-label="Next month">›</button></div>
      <div class="pxcal">${cells}</div>${detail}
      <div class="setup-nav"><button class="primary" data-act="closeModal">Close</button></div>`;
  }
  const sheet = () => $('#modal-root .sheet');

  /* ---------- monthly well-being check (WHO-5) ---------- */
  // The WHO-5 Well-Being Index: five statements about the last two weeks, each 0 to 5, total times 4 = 0 to 100.
  // 50 or below suggests low well-being; 28 or below is often a sign of depression; a change of 10 points is meaningful.
  const WHO_Q = ['I have felt cheerful and in good spirits', 'I have felt calm and relaxed', 'I have felt active and vigorous', 'I woke up feeling fresh and rested', 'My daily life has been filled with things that interest me'];
  const WHO_A = ['All of the time', 'Most of the time', 'More than half of the time', 'Less than half of the time', 'Some of the time', 'At no time'];
  const WB_EVERY = 28;
  const wbList = () => (Array.isArray(A.S.wellbeing) ? A.S.wellbeing.filter(e => e && isDay(e.day) && isFinite(e.score)) : []);
  const wbLast = () => { const l = wbList(); return l[l.length - 1] || null; };
  const wbNext = () => { const l = wbLast(); return l ? addDays(l.day, WB_EVERY) : today(); };
  const wbDue = () => wbNext() <= today() && !(A.S.wbSnooze && A.S.wbSnooze > today());
  function wbMeaning(s) {
    if (s <= 28) return { low: true, crisis: true, t: "That's low. Scores this low can be a sign of depression, which is common and treatable. Please think about talking to your doctor about how you've been feeling." };
    if (s <= 50) return { low: true, t: "That's on the low side. A score of 50 or below suggests your well-being could use some care. If it's still low next month, it's worth talking to your doctor." };
    return { low: false, t: s >= 76 ? "That's a strong score. Your well-being looks good." : "That's in the healthy range." };
  }
  function wbChange(e) {
    const l = wbList(), i = l.indexOf(e), prev = i > 0 ? l[i - 1] : null;
    if (!prev) return 'Take it again next month to start seeing your trend.';
    const d = e.score - prev.score, when = fmtDate(prev.day);
    if (d >= 10) return `Up ${d} points since ${when}. A change of 10 or more is a real change.`;
    if (d <= -10) return `Down ${-d} points since ${when}. A change of 10 or more is a real change, so keep an eye on it.`;
    return `About the same as on ${when}, when it was ${prev.score}.`;
  }
  const crisis = '<p class="small">If you\'re struggling right now, call or text <a href="tel:988">988</a> any time.</p>';
  function wbChart() {
    const l = wbList().slice(-12);
    if (l.length < 2) return '';
    const pts = l.map(e => ({ x: fmtDate(e.day), v: e.score, tip: { v: String(e.score), t: fmtDate(e.day, { month: 'long', day: 'numeric', year: 'numeric' }) } }));
    return lineChart(pts, {
      min: 0, max: 100, padL: 30, ticks: [0, 50, 100].map(v => ({ v, label: String(v) })), ref: { v: 50 }, xLabels: [0, pts.length - 1],
      fmt: v => String(v), def: 'Tap the chart to see a score', aria: `Well-being score out of 100, ${plural(l.length, 'check')}`
    }) + tableView(['Date', 'Score'], l.slice().reverse().map(e => [fmtDate(e.day, { month: 'short', day: 'numeric', year: 'numeric' }), String(e.score)]));
  }
  function wbCard() {
    const last = wbLast(), due = wbNext() <= today();
    if (!last) {
      return `<div class="card"><div class="lbl">Well-being</div><p class="small">A five-question check, once a month. Over time it answers the real question: am I actually doing better?</p>
        <button class="primary block" data-act="wbStart">Take the check</button></div>`;
    }
    const mn = wbMeaning(last.score);
    return `<div class="card"><div class="lbl">Well-being</div>
      <div class="wbline"><span class="wbnum">${last.score}</span><span class="muted small">out of 100 on ${esc(fmtDate(last.day))}</span></div>
      <p class="small">${esc(mn.t)}</p>${wbChart()}
      ${due ? '<button class="primary block" data-act="wbStart">Take this month\'s check</button>' : `<p class="muted small">Next check from ${esc(fmtDate(wbNext()))}. <button class="link small" data-act="wbStart">Take it now</button></p>`}</div>`;
  }
  let run = null, from = 'habits';
  function wellbeingHTML() {
    clearCharts();
    if (!run) {
      const last = wbLast();
      if (!last) { run = { i: 0, a: [], from }; return wellbeingHTML(); }
      run = { done: last, from };
    }
    if (run.done) {
      const e = run.done, mn = wbMeaning(e.score);
      return `<div class="hdr"><div><div class="eyebrow">Well-being check · ${esc(fmtDate(e.day))}</div><h1>Your score</h1></div></div>
        <div class="card wbres"><div class="wbnum big">${e.score}</div><div class="muted small">out of 100</div>
        <p>${esc(mn.t)}</p><p class="small">${esc(wbChange(e))}</p>${mn.crisis ? crisis : ''}</div>
        ${wbList().length > 1 ? `<div class="card"><div class="lbl">Month by month</div>${wbChart()}</div>` : ''}
        <div class="setup-nav"><button class="ghost" data-act="patternsOpen">Your patterns</button><button class="primary" data-act="wbDone">Done</button></div>
        <p class="muted small">This is the WHO-5 Well-Being Index, a widely used five-question check (<a href="https://doi.org/10.1159/000376585" target="_blank" rel="noopener">Topp et al., 2015</a>). It isn't a diagnosis.</p>`;
    }
    const i = run.i;
    return `<button class="back" data-act="wbBack">‹ ${i ? 'Back' : 'Cancel'}</button>
      <div class="hdr"><div><div class="eyebrow">Well-being check · ${i + 1} of 5</div><h1>Over the last two weeks…</h1></div></div>
      <div class="card"><p class="wbq">${esc(WHO_Q[i])}</p>
      <div class="wbopts">${WHO_A.map((a, j) => `<button class="ghost block${run.a[i] === 5 - j ? ' on' : ''}" data-act="wbAns" data-v="${5 - j}">${esc(a)}</button>`).join('')}</div></div>
      <p class="muted small">Pick the answer closest to how you've felt.</p>`;
  }
  // Saves one check (five answers, 0 to 5) as today's and returns it. Also used inside the monthly review (reviews.js).
  function wbAdd(answers) {
    const S = A.S, a = answers.slice(0, 5), e = { day: today(), t: Date.now(), a, score: a.reduce((x, y) => x + y, 0) * 4 };
    if (!Array.isArray(S.wellbeing)) S.wellbeing = [];
    S.wellbeing = S.wellbeing.filter(x => !x || x.day !== e.day).concat(e).sort((x, y) => (x.day < y.day ? -1 : x.day > y.day ? 1 : 0));
    A.save();
    return e;
  }
  function wbSave() { run.done = wbAdd(run.a); }

  /* ---------- the patterns screen ---------- */
  const clearCharts = () => Object.keys(charts).forEach(k => delete charts[k]);
  // Cards other modules add to this screen (harddays.js: what lifts your mood).
  const extra = [];
  const extraCards = () => extra.map(f => { try { return f() || ''; } catch (e) { return ''; } }).join('');
  function patternsHTML() {
    clearCharts();
    const n = ciDays().length;
    const back = `<button class="back" data-act="tab" data-tab="${from}">‹ ${from === 'today' ? 'Today' : 'Habits'}</button>`;
    return `${back}<div class="hdr"><div><div class="eyebrow">${n ? `From ${plural(n, 'check-in')}` : 'From your daily check-in'}</div><h1>Your patterns</h1></div></div>
      ${n ? `${findingsCard()}${extraCards()}${weeklyCard()}${calendarCard()}` : A.emptyHTML('📈', 'Your patterns build up here', 'Check in on the Today screen each day: mood, energy, stress, sleep and urges, about 15 seconds. After two weeks, what goes with your better days shows up here.', `<button class="primary" data-act="tab" data-tab="today">Check in on Today</button>`)}${wbCard()}`;
  }

  A.addView('patterns', patternsHTML, 'habits');
  A.addView('wellbeing', wellbeingHTML, 'habits');
  A.onRender(v => { if (v === 'patterns' || v === 'wellbeing') bindCharts(); });

  A.addActs({
    patternsOpen: () => {
      const v = A.view;
      if (v === 'today' || v === 'habits') from = v;
      showAll = false;
      if (A.modalOpen()) closeModal();
      A.addView('patterns', patternsHTML, from); // light up the tab it was opened from
      A.go('patterns');
    },
    patAll: () => { showAll = !showAll; A.render(); },
    patMetric: el => { wkMetric = el.dataset.f; A.render(); },
    pxYear: el => { if (el.dataset.y && el.dataset.y !== 'undefined') { pxYear = +el.dataset.y; A.render(); } },
    pxMonth: el => { pxM = el.dataset.m; pxSel = ''; modal(monthHTML()); },
    pxNav: el => {
      const [y, m] = pxM.split('-').map(Number), d = new Date(y, m - 1 + Number(el.dataset.d), 1);
      pxM = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; pxSel = '';
      if (sheet()) sheet().innerHTML = monthHTML();
    },
    pxDay: el => { pxSel = pxSel === el.dataset.k ? '' : el.dataset.k; if (sheet()) sheet().innerHTML = monthHTML(); },
    wbStart: () => {
      const v = A.view;
      run = { i: 0, a: [], from: v === 'patterns' || v === 'today' ? v : 'habits' };
      A.addView('wellbeing', wellbeingHTML, (run.from === 'patterns' ? from : run.from) === 'today' ? 'today' : 'habits');
      A.go('wellbeing');
    },
    wbAns: el => {
      if (!run || run.done) return;
      run.a[run.i] = Number(el.dataset.v);
      A.buzz('tap');
      if (run.i < 4) { run.i++; A.go('wellbeing'); } else { wbSave(); A.buzz('goal'); A.go('wellbeing'); }
    },
    wbBack: () => {
      if (run && !run.done && run.i > 0) { run.i--; A.go('wellbeing'); return; }
      const to = run ? run.from : 'habits';
      run = null;
      A.go(to);
    },
    wbDone: () => { const to = run ? run.from : 'habits'; run = null; A.go(to); },
    wbLater: () => { A.S.wbSnooze = addDays(today(), 3); A.save(); A.render(); }
  });

  /* Today: the monthly nudge */
  A.addTodayCard(() => {
    // The monthly review asks these five questions itself while its nudge is showing.
    if (!wbDue() || (A.reviews && A.reviews.holdsWb())) return '';
    const first = !wbLast();
    return `<div class="card"><div class="lbl">Monthly well-being check</div>
      <p class="small">${first ? 'Five quick questions about the last two weeks. Done once a month, it shows whether you are really doing better.' : `It's been a month since your last check (${wbLast().score} out of 100). Five quick questions.`}</p>
      <div class="row-btns" style="justify-content:flex-start"><button class="primary sm" data-act="wbStart">Start</button><button class="ghost sm" data-act="wbLater">Not now</button></div></div>`;
  });

  /* Habits tab: a way in */
  A.addHabitsTop(() => {
    const n = ciDays().length, last = wbLast();
    const sub = [n ? plural(n, 'check-in') : 'What helps, a mood calendar and a monthly well-being check', last ? `well-being ${last.score}` : ''].filter(Boolean).join(' · ');
    return `<button class="hrow" data-act="patternsOpen">${A.ico('📈')}<span class="grow"><b>Your patterns</b><small>${esc(sub)}</small></span><span class="chev" aria-hidden="true">›</span></button>`;
  });

  A.insights = {
    findings, wbList, addCard: f => extra.push(f),
    // Shared with progress.js and reviews.js.
    chart: { line: lineChart, bind: bindCharts, clear: clearCharts, table: tableView },
    ci: { metrics: MET, val, days: ciDays },
    wb: { Q: WHO_Q, A: WHO_A, due: () => wbNext() <= today(), last: wbLast, add: wbAdd, meaning: wbMeaning, change: wbChange, crisis }
  };
})();
