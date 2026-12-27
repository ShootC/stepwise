/* Stepwise Just start: for a task you're dreading. Guess how long it takes, say how much you dread it, pick a tiny
   first step and do 5 minutes. Then stop or keep going, and see how it compared with what you expected.
   Saved in S.juststart, only once you start a task:
     cur  the task going on now, or null: { id, task, guess: minutes or null, dread: 1 to 10 or null, step, t0: start,
          pausedAt, pausedMs, more: true after Keep going, gap: true if the app was away for a long time while it ran,
          end: { at, done } once you stop, until it's saved }. Timed from timestamps, so closing the app keeps your place.
     log  every saved task: { id, t: when it ended, task, step, guess, dread, mins, done: false if you stopped before
          it was finished, real: how bad it was, 1 to 10, or null }
   Guess against actual only uses finished tasks. Nothing here is ever part of the report or week you text to someone. */
'use strict';
(function () {
  const A = window.Stepwise;
  if (!A || !A.addTodayTop) return;
  const { esc, toast, mmss, plural, dayKey, fmtDay } = A;
  const $ = s => document.querySelector(s);
  const FIRST = 5 * 60000, GAP = 30 * 60000, LONG = 3 * 3600000, NEED = 5, MAXMIN = 24 * 60;
  const GUESSES = [5, 15, 30, 60, 120], NOSTEP = 'Work out the first step';

  /* ---------- saved data ---------- */
  const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
  const J = () => (isObj(A.S.juststart) ? A.S.juststart : {});
  function ensure() {
    if (!isObj(A.S.juststart)) A.S.juststart = {};
    const j = A.S.juststart;
    if (!Array.isArray(j.log)) j.log = [];
    if (j.cur === undefined) j.cur = null;
    return j;
  }
  const log = () => (Array.isArray(J().log) ? J().log.filter(x => isObj(x) && isFinite(x.t) && x.mins > 0) : []);
  const cur = () => (isObj(J().cur) && isFinite(J().cur.t0) ? J().cur : null);
  const elapsed = c => Math.max(0, ((c.end && c.end.at) || c.pausedAt || Date.now()) - c.t0 - (c.pausedMs || 0));
  const isUp = c => !c.more && elapsed(c) >= FIRST;
  const toMin = ms => Math.min(MAXMIN, Math.max(1, Math.round(ms / 60000)));
  const dur = m => (m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`);
  // Typed minutes: a whole number from 1 to a day, or null.
  function minutes(v) {
    const s = String(v == null ? '' : v).trim();
    return /^\d{1,4}$/.test(s) && +s >= 1 && +s <= MAXMIN ? +s : null;
  }

  /* ---------- what your own tasks show ---------- */
  const median = a => { const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const avg = a => Math.round(a.reduce((n, x) => n + x, 0) / a.length * 10) / 10;
  function patterns() {
    const l = log(), t = l.filter(x => x.done && x.guess > 0), d = l.filter(x => x.dread > 0 && x.real > 0);
    return {
      timed: t.length, ratio: t.length >= NEED ? median(t.map(x => x.mins / x.guess)) : null,
      quick: t.filter(x => x.mins < x.guess).length, slow: t.filter(x => x.mins > x.guess).length,
      rated: d.length, dread: d.length ? avg(d.map(x => x.dread)) : null, real: d.length ? avg(d.map(x => x.real)) : null,
      easier: d.filter(x => x.real < x.dread).length, harder: d.filter(x => x.real > x.dread).length
    };
  }
  // A likely time in round numbers, so it doesn't sound more exact than it is.
  const about = m => (m < 10 ? Math.max(1, Math.round(m)) : Math.min(MAXMIN, Math.round(m / 5) * 5));
  // One line from your own history, for the moment before you start.
  function reminder(guess) {
    const p = patterns();
    if (p.ratio != null) {
      const g = guess || 30, m = about(g * p.ratio);
      if (p.ratio >= 0.8 && p.ratio <= 1.25) return `Your guesses are usually close, so ${dur(g)} is a fair bet.`;
      return p.ratio < 1 ? `When you guess ${dur(g)}, it usually takes about ${dur(m)}.` : `When you guess ${dur(g)}, plan for about ${dur(m)}. Your tasks tend to run long.`;
    }
    const e = log().filter(x => x.done && x.guess > 0).sort((a, b) => b.t - a.t)[0];
    return e ? `Last time: you guessed ${dur(e.guess)} for “${e.task}” and it took ${dur(e.mins)}.` : '';
  }

  /* ---------- the clock ---------- */
  let seen = 0, rang = '', wake = null, last = null; // last: id of the task just saved, for its result
  async function lock() { // the screen stays on for the first 5 minutes, so the buzz can reach you
    if (!('wakeLock' in navigator) || wake || document.hidden) return;
    try {
      const w = await navigator.wakeLock.request('screen'), c = cur();
      if (!c || c.end || c.pausedAt || c.more || A.view !== 'jsrun') { w.release().catch(() => {}); return; }
      wake = w; w.addEventListener('release', () => { if (wake === w) wake = null; });
    } catch (e) { /* the timer works without it */ }
  }
  function unlock() { const w = wake; wake = null; if (w) w.release().catch(() => {}); }
  // Away for a long time while the clock ran: the time gets checked with you at the end.
  function noteGap(c) {
    const now = Date.now(), from = Math.max(seen, c.t0);
    if (!c.gap && !c.pausedAt && !c.end && now - from > GAP) { c.gap = true; A.save(); }
    seen = now;
  }
  const clock = c => mmss(c.more || isUp(c) ? elapsed(c) : Math.ceil((FIRST - elapsed(c)) / 1000) * 1000);
  const rowText = c => (c.end ? 'Finish up: how did it go?' : c.pausedAt ? `Paused at ${mmss(elapsed(c))}` : isUp(c) ? '5 minutes are up. Stop or keep going?' : c.more ? `${mmss(elapsed(c))} so far` : `${clock(c)} left of your 5 minutes`);
  function tick() {
    const c = cur();
    if (!c || document.hidden) return;
    const row = $('#js-row');
    if (row) { const t = rowText(c); if (row.textContent !== t) row.textContent = t; }
    if (c.end || c.pausedAt) return;
    const before = seen;
    noteGap(c);
    if (isUp(c) && rang !== c.id) {
      rang = c.id; unlock();
      if (Date.now() - before < 5000) A.buzz('alarm'); // not when it ran out while you were away
      if (A.view === 'jsrun') A.render();
      return;
    }
    const n = $('#js-time');
    if (!n) return;
    n.textContent = clock(c);
    const ring = $('#js-ring .prog');
    if (ring) ring.style.strokeDasharray = `${(ringPct(c) * A.C).toFixed(1)} ${A.C.toFixed(1)}`;
  }
  // The first 5 minutes run down. After that the ring stays full.
  const ringPct = c => (c.more || isUp(c) ? 1 : Math.max(0, 1 - elapsed(c) / FIRST));

  /* ---------- the Just start screen ---------- */
  const blank = () => ({ task: '', guess: null, own: false, ownV: '', dread: null, step: '' });
  let dr = blank(), all = false, w = null; // w: answers on the wrap-up screen, { id, mins, real }
  const guessOf = () => (dr.own ? minutes(dr.ownV) : dr.guess);
  const scale = (act, v, label) => `<div class="scale js-scale" role="group" aria-label="${label}">${Array.from({ length: 10 }, (_, i) => `<button class="${v === i + 1 ? 'on' : ''}" data-act="${act}" data-v="${i + 1}" aria-pressed="${v === i + 1}">${i + 1}</button>`).join('')}</div>`;
  const back = '<button class="back" data-act="tab" data-tab="today">‹ Today</button>';
  function formHTML() {
    const r = reminder(guessOf());
    return `<div class="card">
      <label class="fld" style="margin-top:0"><span>What are you putting off?</span><input id="js-task" maxlength="80" autocomplete="off" value="${esc(dr.task)}" placeholder="For example: the dishes"></label>
      <div class="fld"><span>How long do you think it will take?</span><div class="chips" role="group" aria-label="Your guess">${GUESSES.map(m => `<button class="chip${!dr.own && dr.guess === m ? ' on' : ''}" data-act="jsGuess" data-v="${m}" aria-pressed="${!dr.own && dr.guess === m}">${dur(m)}</button>`).join('')}<button class="chip${dr.own ? ' on' : ''}" data-act="jsGuess" data-v="own" aria-pressed="${dr.own}">Other</button></div>
        ${dr.own ? `<div class="wt-in" style="margin-top:10px"><input id="js-own" inputmode="numeric" autocomplete="off" maxlength="4" aria-label="Your guess in minutes" value="${esc(dr.ownV)}" placeholder="Minutes"><b>min</b></div>` : ''}</div>
      <p class="tipbox small" id="js-hint"${r ? '' : ' hidden'}>${esc(r)}</p>
      <div class="fld"><span>How much are you dreading it?</span>${scale('jsDread', dr.dread, 'Dread, 1 to 10')}<div class="scale-ends"><span>Barely</span><span>A lot</span></div></div>
      <label class="fld"><span>Your tiny first step</span><input id="js-step" maxlength="120" autocomplete="off" value="${esc(dr.step)}" placeholder="For example: put one plate in the sink"></label>
      <p class="muted small" style="margin:0 0 14px">Make it almost too easy. Leave it blank if you're not sure, and working it out is your first step.</p>
      <button class="primary block" data-act="jsStart">Start 5 minutes</button>
      <p class="muted small center" style="margin:10px 0 0">You're allowed to stop after that.</p></div>`;
  }
  function patternsHTML() {
    const p = patterns();
    if (!log().length) return '';
    const more = (n, what) => `<p class="small muted" style="margin:4px 0 0">${plural(NEED - n, what)} to go before this shows a pattern.</p>`;
    let time, dread;
    if (p.ratio == null) time = more(p.timed, 'finished task');
    else {
      const m = about(30 * p.ratio), close = p.ratio >= 0.8 && p.ratio <= 1.25;
      time = `<p style="margin:4px 0 0">${close ? 'Your guesses are usually close.' : `When you guess 30 min, it usually takes about <b>${dur(m)}</b>.`}</p>
        <p class="small muted" style="margin:4px 0 0">${p.quick} of ${p.timed} finished sooner than you guessed, and ${p.slow} took longer.${p.ratio > 1.25 ? ' Allow extra time, or split big tasks up.' : ''}</p>`;
    }
    if (p.rated < NEED) dread = more(p.rated, 'rated task');
    else {
      const say = p.easier * 2 > p.rated ? 'It was easier than you dreaded' : p.harder * 2 > p.rated ? 'It was harder than you expected' : '';
      dread = `<p style="margin:4px 0 0">Dread before: <b>${p.dread}</b>. How bad it was: <b>${p.real}</b>.</p>
        <p class="small muted" style="margin:4px 0 0">${say ? `${say} ${say.includes('easier') ? p.easier : p.harder} of ${p.rated} times.` : `Easier than you dreaded ${p.easier} of ${p.rated} times, and harder ${p.harder}.`}</p>`;
    }
    return `<div class="card"><div class="lbl">Guess and actual time</div>${time}<div class="lbl" style="margin-top:18px">Dread and how it was</div>${dread}</div>`;
  }
  function subText(e) {
    const s = [e.guess ? `Guessed ${dur(e.guess)}, ${e.done ? 'took' : 'did'} ${dur(e.mins)}` : dur(e.mins)];
    if (e.dread && e.real) s.push(`dread ${e.dread}, actual ${e.real}`);
    return s.join(' · ');
  }
  function logHTML() {
    const l = log().sort((a, b) => b.t - a.t), show = l.slice(0, all ? undefined : 5);
    if (!l.length) return '';
    return `<div class="card list-card"><div class="lbl" style="margin:12px 0 0">Your tasks</div>${show.map(e => `<button class="hrow" data-act="jsEdit" data-id="${esc(e.id)}"><span class="grow"><b class="js-name">${esc(e.task)}</b><small>${esc(fmtDay(dayKey(e.t)))}</small><small>${esc(subText(e))}</small></span><span class="tag${e.done ? ' good' : ''}">${e.done ? 'Finished' : 'Started'}</span></button>`).join('')}
      ${l.length > 5 ? `<button class="link small" style="margin:8px 0 12px" data-act="jsAll">${all ? 'Show fewer' : `Show all ${l.length}`}</button>` : ''}</div>`;
  }
  function homeHTML() {
    const c = cur();
    return `${back}<div class="hdr"><div><div class="eyebrow">Stuck on something?</div><h1>Just start</h1></div></div>
      ${c ? `<div class="card practice"><div class="lbl">${c.end ? 'Almost done' : 'Going on now'}</div><p style="margin-top:0" class="js-name"><b>${esc(c.task)}</b><br><span class="small muted" id="js-row">${esc(rowText(c))}</span></p><button class="primary block" data-act="jsOpen">${c.end ? 'Finish up' : 'Back to it'}</button></div>`
        : `<p class="muted small">The dread is often worse than the task. Do 5 minutes and find out.</p>${formHTML()}`}
      ${patternsHTML()}${logHTML()}
      <div class="card list-card"><button class="hrow" data-act="growTool" data-tool="unstick" data-from="today">${A.ico('🪜')}<span class="grow"><b>Unstick</b><small>Look into why you're stuck, about 10 minutes</small></span><span class="chev" aria-hidden="true">›</span></button></div>`;
  }

  /* ---------- while it runs, wrapping up, and the result ---------- */
  function runHTML() {
    const c = cur();
    if (!c) return last && log().some(x => x.id === last) ? resultHTML() : homeHTML();
    if (c.end) return wrapHTML(c);
    const up = isUp(c) && !c.pausedAt, open = c.more || isUp(c);
    const label = c.pausedAt ? 'Paused' : up ? "Time's up" : c.more ? 'So far' : 'Just this';
    return `<div class="sosfocus jsfocus" role="region" aria-label="Just start timer">
      <button class="back jsback" data-act="tab" data-tab="today">‹ Today</button>
      <div class="eyebrow js-name">${esc(c.task)}</div>
      <h1 class="js-step js-name">${esc(c.step || NOSTEP)}</h1>
      <div class="sos-wrap">${A.ringSVG(ringPct(c), 'var(--accent)', 'js-ring')}
        <div class="breath"><div class="breath-txt"><div>${label}</div><div class="js-time" id="js-time" role="timer" aria-live="off">${clock(c)}</div></div></div></div>
      ${up ? `<h2>You started. That's the hard part.</h2><p class="muted small">Stopping here is a win too.</p>
        <div class="row-btns"><button class="ghost" data-act="jsStop">Stop here</button><button class="primary" data-act="jsMore">Keep going</button></div>
        <button class="link" data-act="jsDone">I finished it</button>`
        : `<p class="muted small">${c.pausedAt ? 'Take the time you need.' : open ? 'Stop whenever you like.' : 'When the time runs out, you can stop.'}</p>
        <div class="row-btns"><button class="ghost" data-act="jsPause">${c.pausedAt ? 'Resume' : 'Pause'}</button><button class="primary" data-act="jsDone">Finished</button></div>
        <button class="link" data-act="jsStop">Stop here</button>`}</div>`;
  }
  function answers(c) {
    if (!w || w.id !== c.id) w = { id: c.id, mins: c.gap && elapsed(c) > LONG ? '' : String(toMin(elapsed(c))), real: null };
    return w;
  }
  function wrapHTML(c) {
    const a = answers(c);
    return `${back}<div class="hdr"><div><div class="eyebrow js-name">${esc(c.task)}</div><h1>${c.end.done ? 'You finished it' : 'You started it'}</h1></div></div>
      <div class="card"><div class="fld" style="margin-top:0"><span>How bad was it really?</span>${scale('jsReal', a.real, 'How bad it was, 1 to 10')}<div class="scale-ends"><span>Fine</span><span>Awful</span></div></div>
        ${c.gap ? '<p class="tipbox small">Stepwise was closed or in the background for a while, so check the time.</p>' : ''}
        <label class="fld"><span>Time it took</span><span class="wt-in"><input id="js-mins" inputmode="numeric" autocomplete="off" maxlength="4" value="${esc(a.mins)}" placeholder="Minutes"><b>min</b></span></label>
        <button class="primary block" data-act="jsSave">Save</button></div>
      <div class="row-btns" style="gap:28px"><button class="link small" data-act="jsResume">Go back to the timer</button><button class="link small" data-act="jsDrop">Don't save this one</button></div>`;
  }
  function resultHTML() {
    const e = log().find(x => x.id === last), lines = [];
    let note = '';
    if (e.done) {
      if (e.guess) {
        lines.push(`You guessed ${dur(e.guess)}. It took ${dur(e.mins)}.`);
        if (e.mins > e.guess * 1.25) note = 'It ran longer than you guessed. Good to know for next time.';
      } else lines.push(`It took ${dur(e.mins)}.`);
    } else lines.push(`You gave it ${dur(e.mins)}. That counts.`);
    if (e.dread && e.real) {
      lines.push(`Dread ${e.dread}, actual ${e.real}.`);
      if (!note && e.real < e.dread) note = "It wasn't as bad as it felt beforehand.";
      if (!note && e.real > e.dread) note = 'That was a tough one, and you did it anyway.';
    }
    return `${back}<div class="empty" style="padding:28px 10px 10px">${A.ico(e.done ? '🎉' : '🌱', 'xl')}<h2>${e.done ? 'Done' : 'You started'}</h2></div>
      <div class="card center js-res">${lines.map(x => `<p><b>${esc(x)}</b></p>`).join('')}${note ? `<p class="muted small">${esc(note)}</p>` : ''}</div>
      <button class="primary block" data-act="tab" data-tab="today">Done</button>
      <div class="center" style="margin-top:8px"><button class="ghost sm" data-act="jsHome">Start something else</button></div>`;
  }

  /* ---------- changing a saved task ---------- */
  let ed = '';
  const opts = v => `<option value="">Not rated</option>${Array.from({ length: 10 }, (_, i) => `<option value="${i + 1}"${v === i + 1 ? ' selected' : ''}>${i + 1}</option>`).join('')}`;
  function editSheet(id) {
    const e = log().find(x => x.id === id);
    if (!e) return;
    ed = id;
    A.modal(`<h2>Change this task</h2>
      <label class="fld"><span>Task</span><input id="jse-task" maxlength="80" autocomplete="off" value="${esc(e.task)}"></label>
      <div class="js-two"><label class="fld"><span>Your guess, min</span><input id="jse-guess" inputmode="numeric" maxlength="4" value="${e.guess || ''}"></label>
      <label class="fld"><span>Time it took, min</span><input id="jse-mins" inputmode="numeric" maxlength="4" value="${e.mins}"></label></div>
      <div class="js-two"><label class="fld"><span>Dread before</span><select id="jse-dread">${opts(e.dread)}</select></label>
      <label class="fld"><span>How bad it was</span><select id="jse-real">${opts(e.real)}</select></label></div>
      <label class="fld"><span>Did you finish it?</span><select id="jse-done"><option value="1"${e.done ? ' selected' : ''}>Yes, finished</option><option value=""${e.done ? '' : ' selected'}>Not yet, just started</option></select></label>
      <div class="setup-nav"><button class="ghost" data-act="closeModal">Cancel</button><button class="primary" data-act="jsEditSave">Save</button></div>
      <div class="row-btns"><button class="link small" data-act="jsDel">Delete this task</button></div>`);
  }

  function finish(done) {
    const c = cur();
    if (!c || c.end) return;
    noteGap(c);
    // Paused when it ended: the time stops at the pause.
    if (c.pausedAt) { c.pausedMs = (c.pausedMs || 0) + Date.now() - c.pausedAt; c.pausedAt = null; }
    c.end = { at: Date.now(), done };
    w = null; unlock(); A.save(); A.go('jsrun');
  }
  function open() {
    const c = cur();
    A.go(c ? 'jsrun' : 'juststart');
    if (c && !c.end && !c.pausedAt && !c.more && !isUp(c)) lock();
  }

  A.addView('juststart', homeHTML, 'today');
  A.addView('jsrun', runHTML, 'today');
  A.addTick(tick);
  A.onRender(v => { if (v !== 'jsrun') unlock(); });
  A.addActs({
    jsOpen: open,
    jsHome: () => { last = null; A.go('juststart'); },
    jsGuess: el => {
      if (el.dataset.v === 'own') { dr.own = true; A.render(); const i = $('#js-own'); if (i) i.focus(); return; }
      dr.own = false; dr.guess = +el.dataset.v; A.render();
    },
    jsDread: el => { dr.dread = +el.dataset.v; A.render(); },
    jsStart: () => {
      if (cur()) return open();
      const task = dr.task.trim();
      if (!task) { toast('Write what you\'re putting off'); const i = $('#js-task'); if (i) i.focus(); return; }
      if (dr.own && dr.ownV.trim() && guessOf() == null) return toast('Enter your guess in whole minutes');
      ensure().cur = { id: A.uid(), task, guess: guessOf(), dread: dr.dread, step: dr.step.trim(), t0: Date.now(), pausedAt: null, pausedMs: 0, more: false };
      seen = Date.now(); last = null; w = null; dr = blank();
      A.save(); A.buzz('tap'); open();
    },
    jsPause: () => {
      const c = cur();
      if (!c || c.end) return;
      if (c.pausedAt) { c.pausedMs = (c.pausedMs || 0) + Date.now() - c.pausedAt; c.pausedAt = null; seen = Date.now(); if (!c.more) lock(); }
      else { noteGap(c); c.pausedAt = Date.now(); unlock(); }
      A.save(); A.render();
    },
    jsMore: () => { const c = cur(); if (!c) return; noteGap(c); c.more = true; A.save(); A.render(); },
    jsDone: () => finish(true),
    jsStop: () => finish(false),
    jsReal: el => { const c = cur(); if (!c) return; answers(c).real = +el.dataset.v; A.render(); },
    jsResume: () => { // time spent on the wrap-up screen doesn't count
      const c = cur();
      if (!c || !c.end) return;
      c.pausedMs = (c.pausedMs || 0) + Date.now() - c.end.at; delete c.end;
      seen = Date.now(); w = null; A.save(); open();
    },
    jsSave: () => {
      const c = cur();
      if (!c || !c.end) return;
      const a = answers(c), mins = minutes(a.mins);
      if (mins == null) { toast('Enter the time in whole minutes'); const i = $('#js-mins'); if (i) i.focus(); return; }
      const j = ensure();
      j.log.push({ id: c.id, t: c.end.at, task: c.task, step: c.step, guess: c.guess, dread: c.dread, mins, done: !!c.end.done, real: a.real });
      j.cur = null; last = c.id; w = null;
      A.save(); A.buzz('goal'); A.go('jsrun');
    },
    jsDrop: () => {
      const was = cur();
      if (!was) return;
      ensure().cur = null; w = null; A.save(); A.go('juststart');
      toast('Not saved', 'Undo', () => { if (cur()) return; ensure().cur = was; A.save(); A.go('jsrun'); });
    },
    jsAll: () => { all = !all; A.render(); },
    jsEdit: el => editSheet(el.dataset.id),
    jsEditSave: () => {
      const e = log().find(x => x.id === ed);
      if (!e) return;
      const task = $('#jse-task').value.trim(), g = $('#jse-guess').value, guess = minutes(g), mins = minutes($('#jse-mins').value);
      if (!task) return toast('Write a name for the task');
      if (mins == null || (g.trim() && guess == null)) return toast('Enter times in whole minutes');
      Object.assign(e, { task, guess, mins, dread: +$('#jse-dread').value || null, real: +$('#jse-real').value || null, done: !!$('#jse-done').value });
      A.save(); A.closeModal(); A.render(); toast('Saved');
    },
    jsDel: () => {
      const was = log().find(x => x.id === ed);
      if (!was) return;
      const j = ensure();
      j.log = j.log.filter(x => x !== was); A.save(); A.closeModal(); A.render();
      toast('Deleted', 'Undo', () => { ensure().log.push(was); A.save(); A.render(); });
    }
  });
  // What you type is kept as you go, because the screen can redraw when you come back to the app.
  document.addEventListener('input', e => {
    const id = e.target.id, v = e.target.value;
    if (id === 'js-task') dr.task = v;
    else if (id === 'js-step') dr.step = v;
    else if (id === 'js-own') {
      dr.ownV = v;
      const h = $('#js-hint'), r = reminder(guessOf());
      if (h) { h.textContent = r; h.hidden = !r; }
    } else if (id === 'js-mins' && cur()) answers(cur()).mins = v;
  });
  document.addEventListener('visibilitychange', () => {
    const c = cur();
    if (!document.hidden && c && A.view === 'jsrun' && !c.end && !c.pausedAt && !c.more && !isUp(c)) lock();
  });
  A.onReset(() => { dr = blank(); last = null; w = null; all = false; });

  /* ---------- Today and the day sheet ---------- */
  A.addTodayTop(() => {
    const c = cur();
    return `<div class="card list-card js-today"><button class="hrow" data-act="jsOpen">${A.ico('⏱')}<span class="grow">${c ? `<b class="js-name">${esc(c.task)}</b><small id="js-row">${esc(rowText(c))}</small>` : '<b>Stuck on something?</b><small>Just start with 5 minutes</small>'}</span><span class="chev" aria-hidden="true">›</span></button></div>`;
  });
  A.addDayInfo(k => log().filter(e => dayKey(e.t) === k).map(e => ({ icon: '⏱', t: `${e.done ? 'Finished' : 'Started'}: ${e.task}`, s: subText(e) })));

  A.justStart = { patterns, reminder, log, cur };
})();
