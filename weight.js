/* Stepwise weekly weigh-in: your weight once a week, shown as a trend.
   Optional. Today asks on the day you pick until you log it or skip the week, and the Weight screen (from Habits)
   has the trend, a first goal of 5%, and every weigh-in.
   The trend at each weigh-in is the average of the last three weeks, so one high day barely moves it.
   Saved in S.weight, only once you use it: { on, unit: 'lb' or 'kg', dow: day of the week (0 = Sunday),
   list: [{ day, t, lb }], goal: { from, to, day, done: day you chose to stay there }, skip: the week you skipped,
   no: true if you turned the offer down }. Weights are always kept in pounds. They are never part of the report or
   the week you text to someone. */
'use strict';
(function () {
  const A = window.Stepwise, C = A && A.insights && A.insights.chart;
  if (!C) return;
  const $ = (s, r = document) => r.querySelector(s);
  const { esc, toast, plural, today, addDays, daysBetween, fmtDate } = A;

  /* ---------- saved data ---------- */
  const WT = () => (A.S.weight && typeof A.S.weight === 'object' ? A.S.weight : {});
  function W() { // the same, made on first use
    const S = A.S;
    if (!S.weight || typeof S.weight !== 'object') S.weight = {};
    return S.weight;
  }
  const isDay = k => /^\d{4}-\d{2}-\d{2}$/.test(k);
  const list = () => (Array.isArray(WT().list) ? WT().list.filter(e => e && isDay(e.day) && e.lb > 0) : []);
  const last = () => { const l = list(); return l[l.length - 1] || null; };
  const isOn = () => !!WT().on;

  /* ---------- units ---------- */
  const KG = 0.45359237;
  const unit = () => (WT().unit === 'kg' ? 'kg' : 'lb');
  const out = (lb, u) => ((u || unit()) === 'kg' ? lb * KG : lb);
  const into = (v, u) => Math.round(((u || unit()) === 'kg' ? v / KG : v) * 1000) / 1000;
  const r1 = n => Math.round(n * 10) / 10;
  const num = (lb, u) => String(r1(out(lb, u))); // "231.4"
  const show = (lb, u) => `${num(lb, u)} ${u || unit()}`;
  const UNIT = { lb: 'pounds', kg: 'kilograms' };
  // What was typed, in pounds. NaN if it isn't a weight. A comma works as a decimal point.
  function parse(t, u) {
    const s = String(t || '').trim().replace(',', '.');
    if (!/^\d{1,3}(\.\d*)?$/.test(s)) return NaN;
    const lb = into(Number(s), u);
    return lb >= 50 && lb <= 900 ? lb : NaN;
  }

  /* ---------- the sums ---------- */
  const TREND_DAYS = 21;
  function trend(l) { // the trend at every weigh-in
    return l.map((e, i) => {
      let sum = 0, n = 0;
      for (let j = i; j >= 0 && daysBetween(l[j].day, e.day) < TREND_DAYS; j--) { sum += l[j].lb; n++; }
      return sum / n;
    });
  }
  // Pounds a week over the last month, from a straight line through its weigh-ins. Null until there are enough.
  function rate(l) {
    const e = l[l.length - 1];
    if (!e) return null;
    const m = l.filter(x => daysBetween(x.day, e.day) <= 30), xs = m.map(x => daysBetween(m[0].day, x.day));
    if (m.length < 4 || xs[xs.length - 1] < 18) return null;
    const ax = xs.reduce((a, b) => a + b, 0) / m.length, ay = m.reduce((a, b) => a + b.lb, 0) / m.length;
    let up = 0, dn = 0;
    m.forEach((x, i) => { up += (xs[i] - ax) * (x.lb - ay); dn += (xs[i] - ax) ** 2; });
    return (up / dn) * 7;
  }
  const FLAT = 0.35;                                  // pounds a week that count as holding steady
  const FAST = lb => Math.max(2.5, lb * 0.01);         // pounds a week that count as quick
  // Where things stand: { n, now, start, change, rate, way: 'few' | 'old' | 'down' | 'fast' | 'flat' | 'up', goal, left, there }
  function stand() {
    const l = list(), e = l[l.length - 1];
    if (!e) return { n: 0 };
    const now = trend(l).pop(), r = rate(l), g = WT().goal || null;
    const way = daysBetween(e.day, today()) > 21 ? 'old' : r == null ? 'few' : Math.abs(r) < FLAT ? 'flat' : r > 0 ? 'up' : -r > FAST(now) ? 'fast' : 'down';
    return { n: l.length, now, start: l[0], change: now - l[0].lb, rate: r, way, goal: g, left: g ? now - g.to : null, there: !!g && now <= g.to + 0.05 };
  }
  // A goal of 5% off, in whole pounds or kilograms.
  const five = (lb, u) => into(Math.round(out(lb, u) * 0.95), u);

  /* ---------- the weekly day ---------- */
  const dowOf = k => new Date(k + 'T12:00').getDay();
  const weekStartOn = () => addDays(today(), -((dowOf(today()) - (WT().dow || 0) + 7) % 7)); // the latest weigh-in day, today included
  function due() {
    if (!isOn()) return false;
    const ws = weekStartOn(), e = last();
    return !(e && e.day >= ws) && WT().skip !== ws;
  }
  const nextDay = () => (due() ? today() : addDays(weekStartOn(), 7));
  const dayName = k => fmtDate(k, { weekday: 'long' });

  /* ---------- logging ---------- */
  function put(lb, day) {
    const w = W(), e = { day, t: Date.now(), lb };
    w.list = list().filter(x => x.day !== day).concat(e).sort((a, b) => (a.day < b.day ? -1 : 1));
    delete w.skip;
    A.save();
  }
  function said() {
    const s = stand();
    if (s.n < 2) return "Saved. That's your starting point.";
    if (s.change <= -0.5) return `Saved. Your trend is down ${show(-s.change)} since ${fmtDate(s.start.day)}.`;
    return 'Saved. The trend matters more than one day.';
  }
  // Checks the number, asks about a big jump (usually a typo), then saves it.
  function log(text, day, done) {
    const lb = parse(text);
    if (isNaN(lb)) { toast(`Enter your weight in ${UNIT[unit()]}, like ${unit() === 'kg' ? '82.5' : '182.5'}`); return; }
    const near = list().filter(x => x.day !== day).sort((a, b) => Math.abs(daysBetween(a.day, day)) - Math.abs(daysBetween(b.day, day)))[0];
    const go = () => { put(lb, day); A.buzz('done'); done(); };
    if (near && Math.abs(daysBetween(near.day, day)) <= 28 && Math.abs(near.lb - lb) > Math.max(12, near.lb * 0.06)) {
      return A.confirmModal(`Is ${show(lb)} right?`, `<p>That's ${esc(show(Math.abs(near.lb - lb)))} ${lb < near.lb ? 'less' : 'more'} than on ${esc(fmtDate(near.day))}, when it was ${esc(show(near.lb))}.</p>`, 'Yes, save it', go);
    }
    go();
  }

  /* ---------- setting it up, and its settings ---------- */
  let f = null; // what the sheet holds while it is open: { first, unit, v, dow, goal: 'five' | 'own' | 'keep' | 'none', own }
  const sheet = () => $('#modal-root .sheet');
  // The weight a new goal starts from: the number just typed, or the trend so far.
  const base = () => (f.first ? parse(f.v, f.unit) : stand().now);
  function fiveText() {
    const b = base();
    return isNaN(b) ? 'A first goal worth reaching' : `${f.first ? 'Your first goal' : 'Your next goal'} would be ${show(five(b, f.unit), f.unit)}`;
  }
  function sheetHTML() {
    const g = WT().goal, has = !f.first && !!g;
    const opt = (v, name, sub, id) => `<button type="button" class="hrow wt-opt" data-act="wtGoal" data-v="${v}" aria-pressed="${f.goal === v}"><span class="wt-dot" aria-hidden="true"></span><span class="grow"><b>${name}</b><small${id ? ` id="${id}"` : ''}>${sub}</small></span></button>`;
    return `<h2>${f.first ? 'Weekly weigh-in' : 'Weigh-in settings'}</h2>
      ${f.first ? '<p class="muted small">Weigh in once a week. You see a trend, so one high day doesn\'t look like a setback.</p>' : ''}
      <div class="seg" role="group" aria-label="Units">${[['lb', 'Pounds'], ['kg', 'Kilograms']].map(([v, l]) => `<button type="button" class="${f.unit === v ? 'on' : ''}" data-act="wtUnit" data-v="${v}" aria-pressed="${f.unit === v}">${l}</button>`).join('')}</div>
      ${f.first ? `<label class="fld"><span>Your weight today</span><span class="wt-in"><input id="wt-first" inputmode="decimal" autocomplete="off" maxlength="6" value="${esc(f.v)}" placeholder="${f.unit === 'kg' ? '82.5' : '182.5'}"><b>${f.unit}</b></span></label>` : ''}
      <div class="fld"><span>Weigh-in day</span><div class="daypick">${A.WD.map(([v, l]) => `<button type="button" class="${f.dow === v ? 'on' : ''}" data-act="wtDow" data-v="${v}" aria-label="${A.WDN[v]}" aria-pressed="${f.dow === v}">${l}</button>`).join('')}</div></div>
      <div class="fld"><span>Goal</span>
        ${has ? opt('keep', `Keep ${esc(show(g.to, f.unit))}`, 'Your goal now') : ''}
        ${opt('five', 'Lose 5%', esc(fiveText()), 'wt-five')}
        ${opt('own', 'My own number', 'Up to 10% at a time')}
        ${f.goal === 'own' ? `<span class="wt-in"><input id="wt-own" inputmode="decimal" autocomplete="off" maxlength="6" value="${esc(f.own)}" aria-label="Goal weight in ${UNIT[f.unit]}" placeholder="Goal"><b>${f.unit}</b></span>` : ''}
        ${opt('none', 'No goal', 'Just show the trend')}</div>
      ${f.first ? '<p class="muted small">Losing weight isn\'t right for everyone. Check with a doctor first if you\'re pregnant, under 18, have a health condition or take medicine, or have ever had an eating disorder.</p>' : ''}
      <div class="setup-nav"><button class="ghost" data-act="closeModal">Cancel</button><button class="primary" data-act="wtSet">${f.first ? 'Start' : 'Save'}</button></div>
      ${f.first ? '' : `<div class="row-btns">${isOn() ? '<button class="link small" data-act="wtOff">Turn off weigh-ins</button>' : ''}<button class="link small" data-act="wtWipe">Delete all weigh-ins</button></div>`}`;
  }
  function openSheet(goal) {
    const first = !list().length;
    f = { first, unit: unit(), v: '', dow: WT().dow != null ? WT().dow : dowOf(today()), goal: goal || (first ? 'five' : WT().goal ? 'keep' : 'none'), own: '' };
    A.modal(sheetHTML());
  }
  // Redraws the sheet without sliding it in again, and puts the focus back.
  function redraw(sel) {
    if (!sheet() || !f) return;
    const y = sheet().scrollTop;
    sheet().innerHTML = sheetHTML();
    sheet().scrollTop = y;
    const el = sel && $(sel, sheet());
    if (el) el.focus({ preventScroll: true });
  }
  function saveSheet() {
    const b = base(), bad = `Enter your weight in ${UNIT[f.unit]}, like ${f.unit === 'kg' ? '82.5' : '182.5'}`;
    if (f.first && isNaN(b)) return toast(bad);
    let goal = f.goal === 'keep' ? WT().goal : null;
    if (f.goal === 'five') goal = { from: b, to: five(b, f.unit), day: today() };
    if (f.goal === 'own') {
      const to = parse(f.own, f.unit), least = into(Math.ceil(out(b * 0.9, f.unit)), f.unit);
      if (isNaN(to)) return toast(`Enter a goal in ${UNIT[f.unit]}`);
      if (to >= b) return toast('Pick a goal below your weight now, or choose No goal');
      if (to < least) return toast(`Start with a smaller goal, ${show(least, f.unit)} or more. You can set the next one when you get there.`);
      goal = { from: b, to, day: today() };
    }
    const w = W(), first = f.first;
    w.on = true; w.unit = f.unit; w.dow = f.dow;
    if (goal) w.goal = goal; else delete w.goal;
    delete w.no;
    if (first) put(b, today()); else A.save();
    f = null;
    A.closeModal();
    if (first && A.view !== 'weight') open(); else A.render();
    toast(first ? `You're set. Next weigh-in: ${dayName(nextDay())}.` : 'Saved');
  }

  /* ---------- one weigh-in ---------- */
  let ed = null; // the day being changed, or '' for a new one
  function entrySheet(day) {
    const e = list().find(x => x.day === day);
    ed = e ? e.day : '';
    A.modal(`<h2>${e ? 'Change this weigh-in' : 'Add a weigh-in'}</h2>
      <label class="fld"><span>Day</span><input id="wt-day" type="date" max="${today()}" value="${e ? e.day : today()}"></label>
      <label class="fld"><span>Weight</span><span class="wt-in"><input id="wt-n" inputmode="decimal" autocomplete="off" maxlength="6" value="${e ? num(e.lb) : ''}" placeholder="${unit() === 'kg' ? '82.5' : '182.5'}"><b>${unit()}</b></span></label>
      <div class="setup-nav"><button class="ghost" data-act="closeModal">Cancel</button><button class="primary" data-act="wtPut">Save</button></div>
      ${e ? '<div class="row-btns"><button class="link small" data-act="wtDel">Delete this weigh-in</button></div>' : ''}`);
    if (!e) setTimeout(() => { const i = $('#wt-n'); if (i) i.focus(); }, 60);
  }
  function savePut() {
    const day = $('#wt-day').value, was = ed;
    if (!isDay(day) || day > today()) return toast('Pick a day, today or earlier');
    log($('#wt-n').value, day, () => {
      if (was && was !== day) { W().list = list().filter(x => x.day !== was); A.save(); }
      A.closeModal(); A.render(); toast(was ? 'Saved' : said());
    });
  }

  /* ---------- the Weight screen ---------- */
  let from = 'habits', range = '', all = false;
  // Evenly spaced lines on the scale that leave some room, so a small wobble doesn't look like a cliff.
  function scale(vals, u) {
    let lo = Math.min(...vals), hi = Math.max(...vals);
    const least = u === 'kg' ? 4 : 8;
    if (hi - lo < least) { const mid = (hi + lo) / 2; lo = mid - least / 2; hi = mid + least / 2; }
    const step = [1, 2, 5, 10, 20, 50, 100].find(s => Math.ceil(hi / s) - Math.floor(lo / s) <= 4) || 200;
    const a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step, ticks = [];
    for (let v = a; v <= b; v += step) ticks.push({ v, label: String(v) });
    return { min: a, max: b, ticks };
  }
  function chartCard(s) {
    const l = list(), tr = trend(l), e = l[l.length - 1], long = daysBetween(l[0].day, e.day) > 100, g = s.goal;
    const cut = long && range !== 'all' ? addDays(e.day, -91) : '';
    const pts = l.map((x, i) => ({
      x: fmtDate(x.day), day: x.day, at: daysBetween(l[0].day, x.day), v: out(tr[i]), raw: out(x.lb),
      tip: { v: show(x.lb), t: `${fmtDate(x.day, { month: 'long', day: 'numeric', year: 'numeric' })} · trend ${show(tr[i])}` }
    })).filter(p => !cut || p.day >= cut);
    if (pts.length < 2) return '<div class="card"><div class="lbl">Your trend</div><p class="small" style="margin:0">Your trend starts with your second weigh-in. Each one after that makes it clearer.</p></div>';
    const sc = scale(pts.flatMap(p => [p.v, p.raw]).concat(g ? out(g.to) : []), unit());
    const chart = C.line(pts, Object.assign(sc, {
      padL: 34, ends: true, ref: g ? { v: out(g.to), label: `Your goal, ${show(g.to)}` } : null, xLabels: [0, pts.length - 1],
      fmt: () => '', def: 'Tap the chart to see a weigh-in', aria: `Your weight trend over ${plural(pts.length, 'weigh-in')}, from ${r1(pts[0].v)} to ${r1(pts[pts.length - 1].v)} ${UNIT[unit()]}`
    }));
    return `<div class="card"><div class="lbl">Your trend</div>
      ${long ? `<div class="seg" role="group" aria-label="How far back">${[['', 'Last 3 months'], ['all', 'All']].map(([v, n]) => `<button class="${range === v ? 'on' : ''}" data-act="wtRange" data-v="${v}" aria-pressed="${range === v}">${n}</button>`).join('')}</div>` : ''}
      ${chart}<div class="lc-keys"><span><i class="k-line" aria-hidden="true"></i>Trend, the average of 3 weeks</span><span><i class="k-raw" aria-hidden="true"></i>Each weigh-in</span></div></div>`;
  }
  function sayHTML(s) {
    const wk = r => `${show(Math.abs(r))} a week`, g = s.goal && !s.goal.done;
    if (s.way === 'old') return `Your last weigh-in was on ${fmtDate(last().day)}. Add one to pick your trend back up.`;
    if (s.way === 'few') return s.n < 4 ? `${plural(4 - s.n, 'more weekly weigh-in')} and you'll see which way you're heading.` : "Keep going. After about three weeks you'll see which way you're heading.";
    if (s.way === 'fast') return `You're losing about ${wk(s.rate)}, which is quick. Early on, some of it is often water. Make sure you're eating enough, and talk to your doctor if it keeps up or you aren't trying to lose weight.`;
    if (s.way === 'down') return `Down about ${wk(s.rate)} over the last month.${g ? ' A steady pace like this is more likely to last than losing it quickly.' : ''}`;
    if (s.way === 'flat') return `Holding steady over the last month.${g ? ' Pauses like this are a normal part of losing weight.' : ''}`;
    return `Up about ${wk(s.rate)} over the last month.${g ? " It happens, and it doesn't undo your work. Pick one small thing to change." : ''}`;
  }
  // One thing to try when a goal has stalled: a habit you don't have yet, or dinners that fill you up.
  function tryHTML(s) {
    if (!s.goal || s.goal.done || s.there || (s.way !== 'flat' && s.way !== 'up')) return '';
    const has = t => A.active().some(h => h.tpl === t);
    const [act, data, icon, name, sub] = !has('walk') && !has('run') ? ['addTpl', 'data-t="walk"', '🚶', 'Add a Walk habit', 'Starts at 20 minutes, 3 days a week']
      : !has('workout') ? ['addTpl', 'data-t="workout"', '🏋️', 'Add a Workout habit', 'Strength training helps you keep muscle as you lose weight']
        : ['rcDinners', '', '🍽️', 'High-protein dinners', 'Filling meals from your recipes'];
    return `<div class="card list-card"><div class="lbl" style="margin:12px 0 0">One thing to try</div><button class="hrow" data-act="${act}" ${data}>${A.ico(icon)}<span class="grow"><b>${name}</b><small>${sub}</small></span><span class="chev" aria-hidden="true">›</span></button></div>`;
  }
  function thereHTML(s) {
    if (!s.there || s.goal.done) return '';
    const lost = (s.start.lb - s.now) / s.start.lb;
    return `<div class="card mscard"><div class="lbl">Goal reached</div>${A.ico('🎉', 'lg')}<div class="ms-t">You got to ${esc(show(s.goal.to))}</div>
      <p class="small" style="margin:8px 0 0">${lost >= 0.095 ? `That's about ${Math.round(lost * 100)}% of your starting weight. Before you go further, ask your doctor what weight is right for you.` : `${lost >= 0.045 ? 'Losing 5% is likely to help your blood pressure, cholesterol and blood sugar.' : "That's real progress."} Staying here for a while is a good next step too.`}</p>
      <div class="row-btns"><button class="ghost sm" data-act="wtStay">Stay here</button><button class="primary sm" data-act="wtNext">Set the next goal</button></div></div>`;
  }
  function weightHTML() {
    C.clear();
    const s = stand(), back = `<button class="back" data-act="tab" data-tab="${from}">‹ ${from === 'today' ? 'Today' : 'Habits'}</button>`;
    if (!s.n) {
      return `${back}<div class="phead">${A.ico('⏲', 'lg')}<div class="grow"><h1>Weekly weigh-in</h1></div></div>
        ${A.emptyHTML('⏲', 'Your trend shows up here', 'Weigh in once a week, and Stepwise shows which way you\'re heading instead of one day\'s number.', '<button class="primary" data-act="wtSetup">Set it up</button>')}`;
    }
    const l = list(), g = s.goal, ch = r1(out(Math.abs(s.change)));
    const stats = [[num(s.now), `${unit()}, your trend`], [`${ch}`, `${unit()} ${ch && s.change < 0 ? 'down' : ch ? 'up' : 'change'} since ${fmtDate(s.start.day).replace(' ', '\u00a0')}`]];
    if (g) stats.push(s.there ? ['✓', `at your goal, ${num(g.to)}`] : [num(s.left), `${unit()} to your goal`]);
    const shown = l.slice().reverse().slice(0, all ? undefined : 5);
    return `${back}<div class="phead">${A.ico('⏲', 'lg')}<div class="grow"><div class="eyebrow">${isOn() ? (due() ? 'Weigh-in due' : `Next weigh-in ${esc(dayName(nextDay()))}`) : 'Turned off'}</div><h1>Your weight</h1></div></div>
      ${isOn() ? '' : '<div class="tipbox small">Weigh-ins are off, so Today won\'t ask. Your numbers are still here. <button class="link small" data-act="wtOn">Turn them back on</button></div>'}
      ${thereHTML(s)}
      <div class="card statcard">${stats.map(([v, t]) => `<div><div class="tv">${esc(v)}</div><div class="tl">${esc(t)}</div></div>`).join('')}</div>
      ${chartCard(s)}
      <div class="card"><div class="lbl">How it's going</div><p style="margin:0">${esc(sayHTML(s))}</p></div>
      ${tryHTML(s)}
      <button class="${due() ? 'primary' : 'ghost'} block" data-act="wtAdd">+ Add a weigh-in</button>
      <div class="card list-card"><div class="lbl" style="margin:12px 0 0">Weigh-ins</div>${shown.map(e => `<button class="hrow wt-row" data-act="wtEdit" data-k="${e.day}" aria-label="${esc(fmtDate(e.day, { month: 'long', day: 'numeric' }))}, ${esc(show(e.lb))}. Change it"><span class="grow">${esc(fmtDate(e.day, { weekday: 'short', month: 'short', day: 'numeric', year: e.day.slice(0, 4) === today().slice(0, 4) ? undefined : 'numeric' }))}</span><b>${esc(show(e.lb))}</b><span class="chev" aria-hidden="true">›</span></button>`).join('')}
        ${l.length > 5 ? `<button class="link small" style="margin:8px 0 12px" data-act="wtAll">${all ? 'Show fewer' : `Show all ${l.length}`}</button>` : ''}</div>
      <div class="card list-card"><button class="hrow" data-act="wtSettings">${A.ico('⚙️')}<span class="grow"><b>Settings</b><small>${esc(fmtDate(weekStartOn(), { weekday: 'long' }))}s, in ${UNIT[unit()]}${g ? `, goal ${esc(show(g.to))}` : ''}</small></span><span class="chev" aria-hidden="true">›</span></button></div>
      <p class="muted small center" style="margin:16px 8px 22px">For the clearest trend, weigh in on the same scale, in the morning, before you eat. Weight can move a few pounds from one day to the next with water, salt and food. Your weight is never in the report or week you text to someone.</p>`;
  }
  function open(where) {
    if (where || A.view === 'today' || A.view === 'habits') from = where || A.view;
    all = false;
    if (A.modalOpen()) A.closeModal();
    A.addView('weight', weightHTML, from); // light up the tab it was opened from
    A.go('weight');
  }

  A.addView('weight', weightHTML, 'habits');
  A.onRender(v => { if (v === 'weight') C.bind(); });
  A.addActs({
    wtOpen: () => open(),
    wtSetup: () => openSheet(),
    wtSettings: () => openSheet(),
    wtNo: () => { W().no = true; A.save(); A.render(); toast("OK. It's under Habits if you change your mind."); },
    wtUnit: el => {
      const u = el.dataset.v;
      if (u === f.unit) return;
      // Numbers already typed follow the change.
      ['v', 'own'].forEach(k => { const lb = parse(f[k], f.unit); if (!isNaN(lb)) f[k] = num(lb, u); });
      f.unit = u; redraw(`[data-act="wtUnit"][data-v="${u}"]`);
    },
    wtDow: el => { f.dow = +el.dataset.v; redraw(`[data-act="wtDow"][data-v="${f.dow}"]`); },
    wtGoal: el => { f.goal = el.dataset.v; redraw(f.goal === 'own' ? '#wt-own' : `[data-act="wtGoal"][data-v="${f.goal}"]`); },
    wtSet: saveSheet,
    wtSave: () => log($('#wt-v').value, today(), () => { A.render(); toast(said(), 'See trend', () => open('today')); }),
    wtSkip: () => { W().skip = weekStartOn(); A.save(); A.render(); toast(`Skipped. Back on ${dayName(nextDay())}.`, 'Undo', () => { delete W().skip; A.save(); A.render(); }); },
    wtAdd: () => entrySheet(''),
    wtEdit: el => entrySheet(el.dataset.k),
    wtPut: savePut,
    wtDel: () => {
      const was = list().find(x => x.day === ed);
      if (!was) return;
      W().list = list().filter(x => x.day !== was.day); A.save(); A.closeModal(); A.render();
      toast('Deleted', 'Undo', () => { W().list = list().filter(x => x.day !== was.day).concat(was).sort((a, b) => (a.day < b.day ? -1 : 1)); A.save(); A.render(); });
    },
    wtRange: el => { range = el.dataset.v; A.render(); const b = $(`[data-act="wtRange"][data-v="${range}"]`); if (b) b.focus({ preventScroll: true }); },
    wtAll: () => { all = !all; A.render(); },
    wtStay: () => { const w = W(); if (w.goal) w.goal = Object.assign({}, w.goal, { done: today() }); A.save(); A.render(); toast('Good call. Your trend keeps an eye on it.'); },
    wtNext: () => openSheet('five'),
    wtOn: () => { W().on = true; A.save(); A.render(); },
    wtOff: () => { W().on = false; A.save(); A.closeModal(); A.render(); toast('Weigh-ins are off. Your numbers are kept.'); },
    wtWipe: () => A.confirmModal('Delete all weigh-ins?', '<p>This deletes every weigh-in and your goal. Everything else in Stepwise stays.</p>', 'Delete', () => { A.S.weight = { no: true }; A.save(); A.go('habits'); toast('Deleted'); }, true)
  });
  document.addEventListener('input', e => {
    if (!f) return;
    if (e.target.id === 'wt-first') { f.v = e.target.value; const t = $('#wt-five'); if (t) t.textContent = fiveText(); }
    if (e.target.id === 'wt-own') f.own = e.target.value;
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    const act = { 'wt-v': 'wtSave', 'wt-n': 'wtPut', 'wt-first': 'wtSet', 'wt-own': 'wtSet' }[e.target.id];
    if (act) { e.preventDefault(); A.run(act); }
  });

  /* Today: the weigh-in when it's due, or a one-time offer once you've used the app for a few days */
  A.addTodayCard(() => {
    if (due()) {
      return `<div class="card"><div class="lbl">Weekly weigh-in</div>
        <div class="wt-in"><input id="wt-v" inputmode="decimal" autocomplete="off" maxlength="6" aria-label="Your weight in ${UNIT[unit()]}" placeholder="Your weight"><b>${unit()}</b><button class="primary sm" data-act="wtSave">Save</button></div>
        <p class="muted small" style="margin:10px 0 0">Best in the morning, before you eat. <button class="link small" data-act="wtSkip">Skip this week</button></p></div>`;
    }
    if (isOn() || WT().no || list().length || daysBetween(A.calc.trackStart(), today()) < 3) return '';
    return `<div class="card news"><div class="lbl">New</div><h2>Working on your weight?</h2><p class="small">Weigh in once a week, about 10 seconds. You see a trend, so one high day doesn't look like a setback.</p>
      <div class="row-btns" style="justify-content:flex-start"><button class="primary sm" data-act="wtSetup">Set it up</button><button class="ghost sm" data-act="wtNo">No thanks</button></div></div>`;
  });

  /* Habits tab: a way in. The row never shows the number itself. */
  A.addHabitsTop(() => `<button class="hrow" data-act="wtOpen">${A.ico('⏲')}<span class="grow"><b>Weekly weigh-in</b><small>${isOn() ? (due() ? 'Due now' : `Next on ${esc(dayName(nextDay()))}`) : list().length ? 'Off' : 'Your weight as a trend'}</small></span><span class="chev" aria-hidden="true">›</span></button>`);

  /* The day sheet */
  A.addDayInfo(k => list().filter(e => e.day === k).map(e => ({ icon: '⏲', t: 'Weighed in', s: show(e.lb) })));

  A.weight = { trend, rate, stand, due, list };
})();
