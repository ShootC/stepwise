/* Stepwise Walk to run: a 9-week program from brisk walking to about 30 minutes of easy running, with a guided timer.
   Every session is a 5-minute brisk walk, then runs with walks in between, then a 5-minute easy walk. Three sessions
   finish a week. Any week can be repeated, and you can jump to any week.
   Saves S.run once you start, and never before:
     week   the week you're on (1 to 9)
     since  when you started that week, so the three sessions after it finish the week
     log    every session: { t: when it ended, w: week, sec: seconds, done: false if stopped early }
     cur    the session going on now: { w, t0: start, pausedAt, pausedMs } or null. It is timed from timestamps,
            so closing the app or turning off the screen doesn't lose your place.
     sound  beeps at each change (the buzz follows the app's vibrate setting)
     finished  when you finished week 9 for the first time
   Finishing a session checks off the Run habit for today if you have one. */
'use strict';
(function () {
  const A = window.Stepwise;
  if (!A) return;
  const $ = s => document.querySelector(s);
  const { esc, pad, plural, today, dayKey, addDays, fmtDay, fmtTime, toast } = A;
  const DAY = 864e5, WARM = 300, COOL = 300, PER_WEEK = 3;

  /* ---------- the program ---------- */
  // r: run seconds, w: walk seconds between runs, n: runs. Weeks 8 and 9 are written out.
  const WEEKS = [
    { r: 60, w: 90, n: 8 },
    { r: 90, w: 120, n: 6 },
    { r: 120, w: 90, n: 6 },
    { r: 180, w: 90, n: 5 },
    { r: 270, w: 90, n: 4 },
    { r: 420, w: 90, n: 3 },
    { r: 720, w: 60, n: 2 },
    { segs: [['run', 1200], ['walk', 60], ['run', 360]] },
    { segs: [['run', 1800]] }
  ];
  const _segs = {};
  function segsOf(w) {
    if (_segs[w]) return _segs[w];
    const d = WEEKS[w - 1], raw = [['warm', WARM]];
    if (d.segs) d.segs.forEach(s => raw.push(s));
    else for (let i = 0; i < d.n; i++) { raw.push(['run', d.r]); if (i < d.n - 1) raw.push(['walk', d.w]); }
    raw.push(['cool', COOL]);
    let t = 0, ri = 0, wi = 0;
    const runs = raw.filter(s => s[0] === 'run').length, walks = raw.filter(s => s[0] === 'walk').length;
    _segs[w] = raw.map(([kind, sec]) => {
      const s = { kind, sec, from: t, to: t + sec, n: kind === 'run' ? ++ri : kind === 'walk' ? ++wi : 0, of: kind === 'run' ? runs : kind === 'walk' ? walks : 0 };
      t += sec;
      return s;
    });
    return _segs[w];
  }
  const totalSec = w => { const s = segsOf(w); return s[s.length - 1].to; };
  const runSec = w => segsOf(w).filter(s => s.kind === 'run').reduce((a, s) => a + s.sec, 0);
  const len = s => (s % 60 ? `${Math.floor(s / 60)}:${pad(s % 60)}` : `${s / 60} min`);
  function weekText(w) {
    const d = WEEKS[w - 1];
    if (d.segs) return d.segs.map(([k, s]) => `${k === 'run' ? 'run' : 'walk'} ${len(s)}`).join(', ').replace(/^r/, 'R');
    return `${d.n} × run ${len(d.r)}, walk ${len(d.w)}`;
  }
  const mins = w => Math.round(totalSec(w) / 60);
  const NAME = { warm: 'Brisk walk', run: 'Run', walk: 'Walk', cool: 'Easy walk' };
  const SUB = { warm: 'Warm up at a brisk pace', run: 'Easy pace. You should be able to talk.', walk: 'Walk and catch your breath', cool: 'Cool down. Let your breathing settle.' };

  /* ---------- saved state ---------- */
  const R = () => (A.S.run && typeof A.S.run === 'object' ? A.S.run : null);
  // Fills in only what's missing; never removes anything.
  function ensure() {
    if (!A.S.run || typeof A.S.run !== 'object') A.S.run = {};
    const r = A.S.run;
    if (!(r.week >= 1 && r.week <= 9)) r.week = 1;
    if (!isFinite(r.since)) r.since = Date.now();
    if (!Array.isArray(r.log)) r.log = [];
    if (r.cur === undefined) r.cur = null;
    if (r.sound === undefined) r.sound = true;
    return r;
  }
  const log = r => (r && Array.isArray(r.log) ? r.log.filter(x => x && isFinite(x.t)) : []);
  const done = r => log(r).filter(x => x.done);
  const doneThisWeek = r => done(r).filter(x => x.w === r.week && x.t >= r.since).length;
  const weekDone = r => !!r && doneThisWeek(r) >= PER_WEEK;
  // Weeks you've finished at least once (three sessions of that week, any time).
  function finishedWeeks(r) {
    const n = {};
    done(r).forEach(x => { n[x.w] = (n[x.w] || 0) + 1; });
    return Object.keys(n).filter(w => n[w] >= PER_WEEK).map(Number);
  }

  /* ---------- the timer ---------- */
  const cur = () => { const r = R(); return r && r.cur && isFinite(r.cur.t0) && r.cur.w >= 1 && r.cur.w <= 9 ? r.cur : null; };
  const elapsed = c => ((c.pausedAt || Date.now()) - c.t0 - (c.pausedMs || 0)) / 1000;
  const endTs = c => c.t0 + (c.pausedMs || 0) + totalSec(c.w) * 1000;
  function where(c) {
    const segs = segsOf(c.w), e = Math.max(0, elapsed(c)), total = totalSec(c.w);
    if (e >= total) return { segs, e: total, total, end: true, i: segs.length };
    const i = segs.findIndex(s => e < s.to);
    return { segs, e, total, i, s: segs[i], left: segs[i].to - e, next: segs[i + 1] || null };
  }
  let lastI = null, seen = 0, wake = null, actx = null, justDone = null, from = 'today';

  function audio() {
    if (actx) return actx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try { actx = new AC(); } catch (e) { actx = null; }
    return actx;
  }
  function beep(kind) {
    const r = R();
    if (!r || r.sound === false) return;
    const ctx = audio();
    if (!ctx) return;
    try {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const tones = kind === 'run' ? [880, 880] : kind === 'done' ? [660, 880, 1175] : [523];
      tones.forEach((f, i) => {
        const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + 0.02 + i * 0.22;
        o.type = 'sine'; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.35, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
        o.connect(g); g.connect(ctx.destination);
        o.start(t); o.stop(t + 0.2);
      });
    } catch (e) { /* no sound, the buzz still works */ }
  }
  function cue(kind) {
    A.buzz(kind === 'run' ? 'alarm' : kind === 'done' ? 'big' : 'warn');
    beep(kind);
  }
  // Keeps the screen on during a session where the browser allows it.
  const canLock = () => 'wakeLock' in navigator;
  async function lock() {
    if (!canLock() || wake || document.hidden) return;
    try { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } catch (e) { wake = null; }
  }
  function unlock() { if (wake) { try { wake.release(); } catch (e) { /* ignore */ } wake = null; } }

  function tick() {
    const c = cur();
    if (!c || c.pausedAt) return;
    const p = where(c);
    if (p.end) {
      // Ended while you were watching (the last look at the running clock was just before the end): it's done.
      // Ended while the app was closed or hidden: ask first.
      const e = endTs(c);
      if (lastI != null && e >= seen - 3000 && e <= seen + 3000) finish(true, e);
      else if (lastI != null) { lastI = null; A.render(); }
      return;
    }
    if (!document.hidden) seen = Date.now();
    if (lastI != null && p.i !== lastI) { cue(p.s.kind); lastI = p.i; if (A.view === 'run') A.render(); return; }
    lastI = p.i;
    if (A.view === 'run') paint(p);
  }
  function paint(p) {
    const big = $('#run-big');
    if (!big) return;
    big.textContent = A.mmss(Math.ceil(p.left) * 1000);
    const bar = $('#run-bar');
    if (bar) bar.style.width = `${(p.e / p.total * 100).toFixed(2)}%`;
    const el = $('#run-left');
    if (el) el.textContent = `${A.mmss(Math.ceil(p.total - p.e) * 1000)} left`;
    const sg = $('#run-seg');
    if (sg) sg.style.width = `${((p.e - p.s.from) / p.s.sec * 100).toFixed(2)}%`;
  }

  /* ---------- starting, pausing, finishing ---------- */
  function start() {
    const r = ensure();
    if (cur()) return A.go('run');
    r.cur = { w: r.week, t0: Date.now(), pausedAt: null, pausedMs: 0 };
    A.save();
    justDone = null; lastI = 0; seen = Date.now();
    audio();
    cue('warm');
    lock();
    A.go('run');
  }
  function pause() {
    const c = cur();
    if (!c) return;
    if (c.pausedAt) { c.pausedMs = (c.pausedMs || 0) + (Date.now() - c.pausedAt); c.pausedAt = null; lastI = where(c).i; seen = Date.now(); audio(); lock(); }
    else { c.pausedAt = Date.now(); unlock(); }
    A.save(); A.render();
  }
  // done: whether it counts. at: when it ended.
  function finish(ok, at) {
    const r = R(), c = cur();
    if (!r || !c) return;
    const p = where(c), sec = Math.round(Math.min(p.e, p.total)), before = doneThisWeek(r);
    if (ok || sec >= 60) r.log.push({ t: at || Date.now(), w: c.w, sec, done: !!ok });
    r.cur = null; lastI = null;
    unlock();
    let habit = null;
    if (ok && dayKey(at || Date.now()) === today()) habit = A.markDone('run');
    const after = doneThisWeek(r), wkDone = ok && c.w === r.week && before < PER_WEEK && after >= PER_WEEK;
    if (wkDone && c.w === 9 && !r.finished) r.finished = Date.now();
    A.save();
    if (ok) {
      cue('done');
      justDone = { w: c.w, n: c.w === r.week ? Math.min(after, PER_WEEK) : null, wkDone, habit: habit ? habit.name : '', sec, last: c.w === 9 && wkDone };
      A.go('run');
    } else {
      justDone = null;
      A.go('runplan');
      toast(sec >= 60 ? 'Session stopped. Saved as stopped early.' : 'Session stopped');
    }
  }
  function nextWeek(w) {
    const r = ensure();
    if (cur()) return toast('Finish or stop your session first');
    r.week = Math.max(1, Math.min(9, w)); r.since = Date.now();
    A.save();
  }

  /* ---------- screens ---------- */
  const backBtn = () => {
    const label = { today: 'Today', path: 'Walk to run', grow: 'Grow', habits: 'Habits' }[from] || 'Back';
    return `<button class="back" data-act="runBack">‹ ${esc(label)}</button>`;
  };
  function timeline(w, p) {
    const segs = segsOf(w), total = totalSec(w);
    return `<div class="run-tl" aria-hidden="true">${segs.map((s, i) => `<i class="${s.kind}${p && i < p.i ? ' past' : ''}${p && i === p.i ? ' now' : ''}" style="flex:${s.sec}">${p && i === p.i ? '<b id="run-seg"></b>' : ''}</i>`).join('')}</div>
      <div class="run-key small muted"><span><i class="run"></i>Run ${len(runSec(w))} in all</span><span><i class="walk"></i>Walk</span><span>${Math.round(total / 60)} min</span></div>`;
  }
  function sessionHTML() {
    const r = R(), c = cur();
    if (justDone) return doneHTML();
    if (!c) return planHTML();
    const p = where(c);
    if (p.end) {
      return `${backBtn()}<div class="hdr"><div><div class="eyebrow">Walk to run · week ${c.w}</div><h1>Session ended</h1></div></div>
        <div class="card"><p>This session ran to the end at <b>${esc(fmtTime(endTs(c)))}</b>${dayKey(endTs(c)) !== today() ? ` on ${esc(fmtDay(dayKey(endTs(c))))}` : ''}, while Stepwise was closed or in the background.</p>
        <p class="small muted">Did you finish it? Logging it counts it toward this week.</p>
        <div class="row-btns"><button class="ghost" data-act="runDiscard">Didn't finish</button><button class="primary" data-act="runEndLog">Log it</button></div></div>`;
    }
    const s = p.s, paused = !!c.pausedAt;
    const what = s.kind === 'run' && s.of > 1 ? `Run ${s.n} of ${s.of}` : s.kind === 'walk' && s.of > 1 ? `Walk ${s.n} of ${s.of}` : NAME[s.kind];
    const next = p.next ? `Next: ${NAME[p.next.kind].toLowerCase()} ${len(p.next.sec)}` : 'Last part. Nearly done.';
    return `${backBtn()}
      <div class="hdr"><div><div class="eyebrow">Walk to run · week ${c.w}</div><h1>${paused ? 'Paused' : esc(NAME[s.kind])}</h1></div><span class="chip-s" id="run-left">${A.mmss(Math.ceil(p.total - p.e) * 1000)} left</span></div>
      <div class="run-now ${s.kind}${paused ? ' paused' : ''}" role="timer" aria-live="off">
        <div class="run-what">${esc(what)}</div>
        <div class="run-big" id="run-big">${A.mmss(Math.ceil(p.left) * 1000)}</div>
        <div class="run-sub">${esc(SUB[s.kind])}</div>
      </div>
      <div class="bar" style="margin:12px 0 4px"><i id="run-bar" style="width:${(p.e / p.total * 100).toFixed(2)}%;transition:none"></i></div>
      <p class="muted small center" style="margin:6px 0 0">${esc(next)}</p>
      <div class="row-btns"><button class="ghost" data-act="runStop">Stop</button><button class="primary run-pp" data-act="runPause">${paused ? A.glyph('▶') + ' Resume' : A.glyph('⏸') + ' Pause'}</button></div>
      <div class="card">${timeline(c.w, p)}
        <div class="kvrow solo" style="margin-top:10px"><span><b>Sound</b><small>A beep at each change${navigator.vibrate ? ', plus a buzz' : ''}.</small></span><button class="ghost sm" data-act="runSound" aria-label="Sound" aria-pressed="${r.sound !== false}">${r.sound !== false ? 'On' : 'Off'}</button></div>
        <p class="muted small" style="margin:10px 0 0">${canLock() ? 'Your screen stays on while the timer runs.' : 'Keep your screen on to hear the changes.'} Leaving Stepwise doesn't stop the clock, so you can always come back to it.</p></div>
      <p class="muted small center">Stop right away if you feel chest pain, faint or very short of breath.</p>`;
  }
  function doneHTML() {
    const d = justDone, r = R();
    const head = `${backBtn()}<div class="empty" style="padding:24px 10px 6px">${A.ico(d.last ? '🏅' : '🎉', 'xl')}
      <h2>${d.last ? 'You finished Walk to run!' : 'Session done'}</h2>
      <p class="muted">Week ${d.w}${d.n ? `, session ${d.n} of ${PER_WEEK}` : ''} · ${Math.round(d.sec / 60)} minutes${d.habit ? ` · ${esc(d.habit)} checked off ✓` : ''}</p></div>`;
    if (d.last) {
      return `${head}<div class="card"><p>Nine weeks ago this started with one-minute runs. Now you can run for 30 minutes.</p>
        <p class="small">Keep it going: run three times a week, and repeat week 9 as long as you like. The last lesson has ideas for what comes next.</p>
        <div class="row-btns"><button class="primary" data-act="runDone">Done</button></div></div>`;
    }
    if (d.wkDone && r && d.w === r.week) return `${head}${pickNext(r)}`;
    return `${head}<div class="row-btns"><button class="primary" data-act="runDone">Done</button></div>
      <p class="muted small center">Take a rest day before your next session.</p>`;
  }
  function pickNext(r) {
    const w = r.week;
    if (w >= 9) return `<div class="card"><div class="lbl">Week 9 done ✓</div><p class="small">Keep repeating week 9, three times a week.</p><button class="primary block" data-act="runRepeat">Repeat week 9</button></div>`;
    return `<div class="card practice"><div class="lbl">Week ${w} done ✓</div>
      <p style="margin-top:0">Ready for week ${w + 1}? <span class="muted">${esc(weekText(w + 1))}.</span></p>
      <p class="small muted">If this week felt hard, repeat it. There's no prize for finishing in exactly 9 weeks.</p>
      <div class="row-btns" style="justify-content:flex-start"><button class="primary sm" data-act="runNext">Start week ${w + 1}</button><button class="ghost sm" data-act="runRepeat">Repeat week ${w}</button></div></div>`;
  }
  function sessionDots(n) {
    return `<div class="wk" aria-label="${n} of ${PER_WEEK} sessions">${Array.from({ length: PER_WEEK }, (_, i) => `<span class="${i < n ? 'on' : ''}">${i < n ? '✓' : i + 1}</span>`).join('')}</div>`;
  }
  function planHTML() {
    const r = R(), w = r ? r.week : 1, n = r ? doneThisWeek(r) : 0, c = cur(), fin = r ? finishedWeeks(r) : [];
    const runHabit = A.S.habits.find(h => h.tpl === 'run' && h.kind === 'build' && !h.archived);
    const hist = log(r).sort((a, b) => b.t - a.t).slice(0, 12);
    const lessons = A.grow && A.grow.areas.some(a => a.id === 'run' && a.ready);
    const now = c ? `<div class="card practice"><div class="lbl">Session in progress</div><p class="small" style="margin-top:0">Week ${c.w}${c.pausedAt ? ' · paused' : ''}</p><button class="primary block" data-act="runResume">${where(c).end ? 'Finish up' : 'Back to the timer'}</button></div>` : '';
    const weekCard = r && weekDone(r) && !c ? pickNext(r) : `<div class="card"><div class="steprow" style="align-items:center"><div class="lbl" style="margin:0">Week ${w} · this week</div>${sessionDots(n)}</div>
        <p style="margin:12px 0 4px"><b>${esc(weekText(w))}</b></p>
        <p class="small muted" style="margin:0 0 10px">About ${mins(w)} minutes: a 5-minute brisk walk, then the runs, then a 5-minute easy walk.</p>
        ${timeline(w)}
        ${c ? '' : `<button class="primary block" style="margin-top:14px" data-act="runStart">${r ? 'Start session' : 'Start week 1'}</button>`}
        <p class="small muted center" style="margin:10px 0 0">Run slowly enough that you could talk. Rest a day between sessions.</p></div>`;
    const weeks = WEEKS.map((_, i) => {
      const k = i + 1, isNow = r && k === w, ok = fin.includes(k);
      return `<button class="hrow" data-act="runPick" data-w="${k}"><span class="lnum${ok ? ' done' : ''}">${ok ? '✓' : k}</span><span class="grow"><b>Week ${k}${isNow ? ' <span class="donechip">Now</span>' : ''}</b><small>${esc(weekText(k))} · ${mins(k)} min</small></span><span class="chev">›</span></button>`;
    }).join('');
    return `${backBtn()}
      <div class="hdr"><div><div class="eyebrow">${r ? `Week ${w} of 9` : '9 weeks · 3 sessions a week'}</div><h1>${A.glyph('🏃')} Walk to run</h1></div></div>
      ${r ? '' : '<p>Go from brisk walking to about 30 minutes of easy running in 9 weeks. Three sessions a week, each about half an hour, with a timer that tells you when to run and when to walk.</p>'}
      ${now}${weekCard}
      ${c ? '' : `<div class="center"><button class="ghost sm" data-act="runManual">Log a session without the timer</button></div>`}
      <div class="card safety"><p class="small" style="margin:0">Check with a doctor before you start if you have a heart condition, have had chest pain, get dizzy or faint, or have another health concern. Stop right away if you feel chest pain, faint, or much more out of breath than usual.</p></div>
      ${runHabit ? '' : `<div class="card"><div class="lbl">Track it as a habit</div><p class="small" style="margin-top:0">Add a Run habit, 3 days a week. Each finished session checks it off.</p><button class="ghost block" data-act="addTpl" data-t="run">Add a Run habit</button></div>`}
      <div class="sec">All weeks · tap one to switch to it</div>
      <div class="card list-card">${weeks}</div>
      ${hist.length ? `<div class="sec">Your sessions</div><div class="card list-card">${hist.map(x => `<div class="hrow"><span class="grow"><b>Week ${x.w}</b><small>${esc(fmtDay(dayKey(x.t)))} · ${Math.max(1, Math.round(x.sec / 60))} min</small></span>${x.done ? '<span class="tag good">Done</span>' : '<span class="tag">Stopped early</span>'}</div>`).join('')}</div>` : ''}
      ${r ? `<div class="card"><div class="kvrow solo"><span><b>Sound</b><small>A beep when it's time to run or walk.</small></span><button class="ghost sm" data-act="runSound" aria-label="Sound" aria-pressed="${r.sound !== false}">${r.sound !== false ? 'On' : 'Off'}</button></div></div>` : ''}
      ${lessons ? `<button class="ghost block" data-act="growPath" data-area="run">${A.glyph('📖')} Walk to run lessons</button>` : ''}`;
  }

  A.addView('runplan', planHTML, 'grow');
  A.addView('run', sessionHTML, 'grow');
  A.addTick(tick);
  const openFrom = () => { const v = A.view; if (v !== 'run' && v !== 'runplan' && v !== 'tool') from = v; };
  A.addActs({
    runOpen: () => { openFrom(); justDone = null; if (A.modalOpen()) A.closeModal(); A.go('runplan'); },
    runBack: () => { justDone = null; A.go(['today', 'habit', 'path', 'grow', 'habits'].includes(from) ? from : 'today'); },
    runStart: () => { openFrom(); start(); },
    runResume: () => {
      openFrom();
      const c = cur();
      // An ended session waits for Log it or Didn't finish, so it is never logged by itself here.
      if (c && !c.pausedAt && !where(c).end) { lastI = where(c).i; seen = Date.now(); audio(); lock(); } else lastI = null;
      A.go('run');
    },
    runPause: () => pause(),
    runStop: () => {
      const c = cur();
      if (!c) return;
      A.confirmModal('Stop this session?', '<p>It\'s saved as stopped early and doesn\'t count toward this week. That\'s okay. Start again whenever you\'re ready.</p>', 'Stop', () => finish(false));
    },
    runEndLog: () => { const c = cur(); if (c) finish(true, endTs(c)); },
    runDiscard: () => {
      const r = R(), c = cur();
      if (!c) return;
      A.confirmModal("Didn't finish?", '<p>The session is saved as stopped early and doesn\'t count toward this week.</p>', 'Save as stopped', () => {
        r.log.push({ t: endTs(c), w: c.w, sec: Math.round(totalSec(c.w)), done: false });
        r.cur = null; lastI = null; unlock(); A.save(); A.go('runplan');
      });
    },
    runDone: () => { justDone = null; A.go('runplan'); },
    runNext: () => { const r = R(); if (!r) return; nextWeek(r.week + 1); justDone = null; A.go('runplan'); toast(`Week ${r.week} starts now`); },
    runRepeat: () => { const r = R(); if (!r) return; nextWeek(r.week); justDone = null; A.go('runplan'); toast(`Repeating week ${r.week}`); },
    runPick: el => {
      const w = +el.dataset.w, r = R();
      if (!(w >= 1 && w <= 9)) return;
      if (cur()) return toast('Finish or stop your session first');
      if (r && r.week === w && !weekDone(r)) return toast(`You're on week ${w}`);
      A.confirmModal(`${r && r.week === w ? 'Repeat' : 'Switch to'} week ${w}?`, `<p>${esc(weekText(w))}, about ${mins(w)} minutes. Your next three sessions count toward week ${w}.</p>${r && w > r.week + 1 ? '<p class="small">Skipping ahead adds running faster than the plan. If it feels like too much, go back a week.</p>' : ''}`, `Start week ${w}`, () => {
        nextWeek(w); A.render(); toast(`Week ${w} starts now`);
      });
    },
    runManual: () => {
      const r = R(), w = r ? r.week : 1;
      A.confirmModal('Log a session?', `<p>Logs a finished week ${w} session for today, for when you did it without the timer.</p>`, 'Log it', () => {
        const rr = ensure(), before = doneThisWeek(rr);
        rr.log.push({ t: Date.now(), w: rr.week, sec: totalSec(rr.week), done: true, manual: true });
        const habit = A.markDone('run'), after = doneThisWeek(rr);
        if (before < PER_WEEK && after >= PER_WEEK && rr.week === 9 && !rr.finished) rr.finished = Date.now();
        A.save(); A.render();
        toast(`Week ${rr.week}: session ${Math.min(after, PER_WEEK)} of ${PER_WEEK} logged${habit ? ` · ${habit.name} ✓` : ''}`);
      });
    },
    runSound: () => { const r = ensure(); r.sound = r.sound === false; A.save(); if (r.sound) { audio(); beep('walk'); } A.render(); }
  });
  document.addEventListener('visibilitychange', () => {
    const c = cur();
    if (document.hidden || !c || c.pausedAt) return;
    if (A.view === 'run') lock();
  });
  // Opened again after closing: pick the session up where the clock says it is, without a cue for the change you missed.
  A.onBoot(() => { const c = cur(); if (c && !c.pausedAt && !where(c).end) { lastI = where(c).i; seen = Date.now(); } });

  /* ---------- Today ---------- */
  // The day sheet: Walk to run sessions that day.
  if (A.addDayInfo) A.addDayInfo(k => log(R()).filter(x => dayKey(x.t) === k).map(x => ({ icon: '🏃', t: `Walk to run · week ${x.w}`, s: `${plural(Math.max(1, Math.round(x.sec / 60)), 'minute')}${x.done ? '' : ', stopped early'}` })));
  A.addTodayCard(() => {
    const r = R();
    if (!r) return '';
    const c = cur();
    const head = sub => `<div class="hc-t">${A.ico('🏃')}<span class="nm">Walk to run</span>${sub ? `<span class="hc-n">${esc(sub)}</span>` : ''}</div>`;
    if (c) {
      const p = where(c);
      return `<div class="hc"><div class="hc-row"><button class="hc-main" data-act="runResume">${head(`Week ${c.w}`)}<div class="hc-s">${p.end ? 'Your session ran to the end. Log it?' : c.pausedAt ? 'Session paused' : `Session in progress · ${A.mmss(Math.ceil(p.total - p.e) * 1000)} left`}</div></button>
        <button class="primary sm" data-act="runResume">${p.end ? 'Finish' : 'Open'}</button></div></div>`;
    }
    const k = today(), last = done(r).reduce((a, x) => (!a || x.t > a.t ? x : a), null), lastT = Math.max(r.since || 0, last ? last.t : 0);
    if (r.finished && r.week === 9) return '';
    if (Date.now() - lastT > 14 * DAY) return '';
    if (last && (dayKey(last.t) === k || dayKey(last.t) === addDays(k, -1))) return '';
    if (weekDone(r)) return `<div class="hc"><div class="hc-row"><button class="hc-main" data-act="runOpen">${head(`Week ${r.week} done ✓`)}<div class="hc-s">Pick your next week</div></button><button class="ghost sm" data-act="runOpen">Open</button></div></div>`;
    const n = doneThisWeek(r);
    return `<div class="hc"><div class="hc-row"><button class="hc-main" data-act="runOpen">${head(`Week ${r.week} · ${n} of ${PER_WEEK}`)}<div class="hc-s">${esc(weekText(r.week))} · about ${mins(r.week)} min</div></button>
      <button class="primary sm" data-act="runStart">Start</button></div></div>`;
  });

  /* ---------- habit pages: Run and Walk ---------- */
  A.addHabitCard(h => {
    if ((h.tpl !== 'run' && h.tpl !== 'walk') || h.kind !== 'build') return '';
    const r = R(), c = cur();
    if (h.tpl === 'walk' && !r) {
      return `<div class="card"><div class="lbl">${A.glyph('🏃')} Ready to run?</div><p class="small" style="margin-top:0">Walk to run takes you from brisk walks to 30 minutes of easy running in 9 weeks: three short sessions a week, with a timer that tells you when to run and when to walk.</p>
        <button class="ghost block" data-act="runOpen">See the program</button></div>`;
    }
    const w = r ? r.week : 1, n = r ? doneThisWeek(r) : 0;
    return `<div class="card"><div class="steprow" style="align-items:center"><div class="lbl" style="margin:0">${A.glyph('🏃')} Walk to run · week ${w}</div>${sessionDots(Math.min(n, PER_WEEK))}</div>
      <p class="small" style="margin:10px 0">${esc(weekText(w))} · about ${mins(w)} min</p>
      <div class="row-btns" style="justify-content:flex-start;margin:0"><button class="primary sm" data-act="${c ? 'runResume' : 'runStart'}">${c ? 'Back to session' : r ? 'Start session' : 'Start week 1'}</button><button class="ghost sm" data-act="runOpen">Program</button></div></div>`;
  });

  /* ---------- the Walk to run path ---------- */
  if (A.grow && A.grow.addPathCard) {
    A.grow.addPathCard(area => {
      if (area !== 'run') return '';
      const r = R(), c = cur(), w = r ? r.week : 1, n = r ? doneThisWeek(r) : 0;
      return `<div class="card practice"><div class="lbl">The program</div>
        <p style="margin-top:0"><b>${r ? `Week ${w} · ${n} of ${PER_WEEK} sessions` : '9 weeks · 3 sessions a week'}</b><br><span class="small muted">${esc(weekText(w))} · about ${mins(w)} min</span></p>
        <div class="row-btns" style="justify-content:flex-start;margin:0"><button class="primary sm" data-act="${c ? 'runResume' : 'runStart'}">${c ? 'Back to session' : r ? 'Start session' : 'Start week 1'}</button><button class="ghost sm" data-act="runOpen">See all weeks</button></div></div>`;
    });
  }

  // For How far you've come (progress.js): milestones reached, and the next one.
  function milestones() {
    const r = R(), got = [];
    if (!r) return { got, next: null };
    const ds = done(r).slice().sort((a, b) => a.t - b.t);
    if (ds.length) got.push({ id: 'run:first', d: dayKey(ds[0].t), x: 'First session', lvl: 0.3 });
    // A week counts the first time its third session is done.
    const cnt = {};
    let top = 0, next = null;
    ds.forEach(x => {
      cnt[x.w] = (cnt[x.w] || 0) + 1;
      if (cnt[x.w] === PER_WEEK) {
        if (x.w === 9) got.push({ id: 'run:done', d: dayKey(x.t), x: 'Finished the program: 30 minutes of running', lvl: 1 });
        else got.push({ id: `run:wk:${x.w}`, d: dayKey(x.t), x: `Week ${x.w} done`, lvl: 0.3 + 0.5 * x.w / 9 });
        top = Math.max(top, x.w);
      }
    });
    if (!got.some(m => m.id === 'run:done')) {
      // The first week from the one you're on that isn't done yet.
      const have = new Set(got.map(m => m.id)), w = r.week, n = Math.min(doneThisWeek(r), PER_WEEK);
      let k = w;
      while (k < 9 && (have.has(`run:wk:${k}`) || (k === w && n >= PER_WEEK))) k++;
      const x = k === 9 ? 'Finish the program' : `Week ${k} done`;
      next = k === w ? { x, p: n / PER_WEEK, when: plural(PER_WEEK - n, 'more session') } : { x, p: 0, when: `after week ${k - 1}` };
    }
    return { got, next, top };
  }
  A.running = { milestones, weekText, R };
})();
