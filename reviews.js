/* Stepwise monthly and quarterly reviews.
   Monthly (about 5 minutes, nudged on Today in the first week of a month): last month in numbers next to the month
   before, the well-being check when it is due, three questions to look back, and a focus for the month ahead.
   Quarterly (the reviews done in January, April, July and October): the same, plus re-rating the life wheel, going
   through goals, rating how well you lived each value, and picking focus areas for the next three months.
   Saves S.periodReviews, a list of { id: 'YYYY-MM' (the month reviewed), kind: 'month' or 'quarter', t, focus,
   wb: well-being score or null, vals: { value id: 1 to 5 }, areas: [life area ids] }, and S.monthSnooze, the day
   the Today nudge comes back after "Not now". What you write goes to the journal, where a passcode can protect it. */
'use strict';
(function () {
  const A = window.Stepwise;
  if (!A || !A.calc || !A.progress) return;
  const C = A.calc, P = A.progress;
  const { esc, pad, toast, today, dayKey, addDays, fmtDate, plural, money } = A;
  const DAY = 864e5;

  /* ---------- months ---------- */
  const ym = k => k.slice(0, 7);
  const mStart = id => `${id}-01`;
  const nextM = id => { const [y, m] = id.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${pad(m + 1)}`; };
  const prevM = id => { const [y, m] = id.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`; };
  const mEnd = id => addDays(mStart(nextM(id)), -1);
  const mName = id => new Date(+id.slice(0, 4), +id.slice(5, 7) - 1, 1).toLocaleDateString(undefined, { month: 'long' });
  const isQuarter = id => [3, 6, 9, 12].includes(+id.slice(5, 7));
  const reviewMonth = () => prevM(ym(today()));
  const list = () => (Array.isArray(A.S.periodReviews) ? A.S.periodReviews.filter(r => r && r.id && r.t) : []);
  const lastFor = id => list().filter(r => r.id === id).pop() || null;
  // The nudge needs at least 14 days of the month on record.
  const enough = id => C.trackStart() <= addDays(mEnd(id), -13);
  function nudge() {
    const t = today(), id = reviewMonth();
    return +t.slice(8, 10) <= 7 && A.active().length > 0 && enough(id) && !lastFor(id) && !(A.S.monthSnooze && A.S.monthSnooze > t);
  }
  // The focus picked in last month's review, for this month.
  function monthFocus() {
    const cur = ym(today()), r = list().filter(x => x.focus && nextM(x.id) === cur).pop();
    return r ? r.focus : '';
  }

  /* ---------- the month in numbers ---------- */
  function numbers(id) {
    const a = mStart(id), b = mEnd(id), pid = prevM(id), pa = mStart(pid), pb = mEnd(pid);
    const habits = A.active().map(h => {
      const m = P.metric(h);
      if (!m) return null;
      const cur = P.mean(a, b, m);
      if (cur == null) return null;
      const prev = P.mean(pa, pb, m);
      return { h, m, cur, prev, ch: prev == null ? null : P.change(prev, cur, m) };
    }).filter(Boolean);
    const sd = P.savedByDay(a, b), inM = t => { const k = dayKey(t); return k >= a && k <= b; };
    return {
      habits,
      saved: sd ? sd.reduce((s, d) => s + d[1], 0) : null,
      wins: (A.S.wins || []).filter(w => w && inM(w.t)).length,
      ms: P.reachedIn(a, b),
      ci: P.ciCompare([pa, pb], [a, b], 4),
      ciN: A.insights ? A.insights.ci.days().filter(k => k >= a && k <= b).length : 0
    };
  }

  /* ---------- the review ---------- */
  let mr = null;
  // An unfinished review is kept, so leaving or closing the app doesn't lose the answers (journal.js).
  const MR_KEEP = ['wbi', 'wba', 'wbE', 'ratings', 'goalIds', 'areas', 'vals', 'notes', 'proud', 'hard', 'change', 'focus'];
  const mrText = () => JSON.stringify(MR_KEEP.map(k => mr[k]));
  function mrSave() {
    if (!mr || !A.journal || mr.finished) return;
    A.journal.keep('period', mrText() === mr.blank ? null : Object.assign({ id: mr.id, steps: mr.steps, step: mr.step }, ...MR_KEEP.map(k => ({ [k]: mr[k] }))));
  }
  const LIFE = () => (A.life ? A.life.areas : []);
  const vals = () => (A.values ? A.values.list() : []);
  const openGoals = () => (A.life && A.life.goals ? A.life.goals().filter(g => !g.done) : []);
  function start() {
    if (A.journal && A.journal.kept('period') && A.journal.isLocked()) return A.journal.unlocked(start); // the answers are as private as the journal
    const id = reviewMonth(), q = isQuarter(id), v = A.view, plan = !!(A.life && A.life.hasPlan && A.life.hasPlan());
    const wb = !!(A.insights && A.insights.wb && A.insights.wb.due());
    const steps = ['numbers'];
    if (wb) steps.push('wb');
    if (q) {
      if (plan) steps.push('wheel');
      if (openGoals().length) steps.push('goals');
      if (vals().length) steps.push('values');
      if (plan) steps.push('areas');
    }
    steps.push('reflect', 'next', 'done');
    const rs = A.life && A.life.ratings ? A.life.ratings() : [], now = rs[rs.length - 1];
    const lastQ = list().filter(r => r.kind === 'quarter' && r.vals).pop();
    mr = {
      id, q, steps, step: 0, from: v === 'today' || v === 'progress' ? v : 'habits', n: numbers(id),
      wbi: 0, wba: [], wbE: null,
      ratings: Object.assign({}, now ? now.r : {}), old: rs.filter(r => r.t <= Date.now() - 80 * DAY).pop() || rs[0] || null,
      goalIds: openGoals().map(g => g.id), areas: A.life && A.life.focus ? A.life.focus().slice() : [],
      vals: {}, notes: {}, lastVals: lastQ ? lastQ.vals : {},
      proud: '', hard: '', change: '', focus: '', saved: ''
    };
    LIFE().forEach(a => { if (mr.ratings[a.id] == null) mr.ratings[a.id] = 5; });
    mr.blank = mrText();
    const d = A.journal && A.journal.kept('period');
    if (d && d.id === id && Array.isArray(d.steps)) {
      MR_KEEP.forEach(k => { if (d[k] !== undefined) mr[k] = JSON.parse(JSON.stringify(d[k])); });
      mr.steps = d.steps.slice(); mr.step = Math.max(0, Math.min(d.steps.length - 2, Number(d.step) || 0));
    }
    A.addView('monthReview', reviewHTML, mr.from === 'today' ? 'today' : 'habits');
    A.go('monthReview');
  }
  const tagOf = ch => P.tag(ch);
  function reviewHTML() {
    if (!mr) return '';
    const id = mr.id, sid = mr.steps[mr.step], n = mr.n, name = mName(id), nextName = mName(nextM(id));
    const shown = mr.steps.filter(s => s !== 'done');
    const dots = `<div class="dots">${shown.map((_, i) => `<i class="${i === mr.step ? 'on' : ''}"></i>`).join('')}</div>`;
    const nav = label => `<div class="setup-nav"><button class="ghost" data-act="${mr.step ? 'mrBack' : 'mrExit'}">${mr.step ? 'Back' : 'Close'}</button><button class="primary" data-act="mrNext">${label || 'Next'}</button></div>`;
    const head = `<div class="eyebrow">${mr.q ? 'Quarterly' : 'Monthly'} review · ${esc(name)}</div>`;
    if (sid === 'numbers') {
      const tiles = [];
      if (n.saved != null && n.saved > 0) tiles.push(`<div class="tile"><div class="tv okc">${money(n.saved)}</div><div class="tl">saved in ${esc(name)}</div></div>`);
      tiles.push(`<div class="tile"><div class="tv">${n.wins}</div><div class="tl">urges beaten</div></div>`);
      tiles.push(`<div class="tile"><div class="tv">${n.ms.length}</div><div class="tl">${n.ms.length === 1 ? 'milestone' : 'milestones'}</div></div>`);
      tiles.push(`<div class="tile"><div class="tv">${n.ciN}</div><div class="tl">${n.ciN === 1 ? 'check-in' : 'check-ins'}</div></div>`);
      const rows = n.habits.map(x => `<div class="mrow">${A.ico(x.h.icon)}<span class="grow"><b>${esc(x.h.name)}</b>
        <small>${esc(x.m.fmt(x.cur))}${x.prev != null ? ` · last month ${esc(x.m.fmt(x.prev))}` : ' · no month before to compare'}</small></span>${tagOf(x.ch)}</div>`).join('');
      return `${dots}${head}<h1>${esc(name)} in numbers</h1>
        <div class="tiles2">${tiles.join('')}</div>
        ${rows ? `<div class="card"><div class="lbl">Your habits, ${esc(name)} vs the month before</div>${rows}</div>` : ''}
        ${n.ms.length ? `<div class="card"><div class="lbl">Milestones in ${esc(name)}</div>${n.ms.slice(0, 6).map(m => `<div class="mrow">${A.ico(m.i)}<span class="grow"><b>${esc(m.x)}</b><small>${esc([m.s, fmtDate(m.d)].filter(Boolean).join(' · '))}</small></span></div>`).join('')}${n.ms.length > 6 ? `<p class="muted small">And ${n.ms.length - 6} more.</p>` : ''}</div>` : ''}
        ${n.ci.length ? `<div class="card"><div class="lbl">How you felt</div><p class="muted small">Check-in averages, 1 to 5: the month before → ${esc(name)}.</p>${P.ciRows(n.ci)}</div>` : ''}
        <p class="muted small center">Progress, not perfection. A mixed month you learn from still counts.</p>${nav()}`;
    }
    if (sid === 'wb') {
      const W = A.insights.wb;
      if (mr.wbE) {
        const e = mr.wbE, mn = W.meaning(e.score);
        return `${dots}${head}<h1>Your well-being</h1>
          <div class="card wbres"><div class="wbnum big">${e.score}</div><div class="muted small">out of 100</div><p>${esc(mn.t)}</p><p class="small">${esc(W.change(e))}</p>${mn.crisis ? W.crisis : ''}</div>${nav()}`;
      }
      const i = mr.wbi;
      return `${dots}${head}<h1>Over the last two weeks…</h1>
        <div class="card"><div class="lbl">Well-being check · ${i + 1} of 5</div><p class="wbq">${esc(W.Q[i])}</p>
        <div class="wbopts">${W.A.map((a, j) => `<button class="ghost block${mr.wba[i] === 5 - j ? ' on' : ''}" data-act="mrWb" data-v="${5 - j}">${esc(a)}</button>`).join('')}</div></div>
        <div class="setup-nav"><button class="ghost" data-act="mrBack">Back</button><button class="ghost" data-act="mrWbSkip">Skip this check</button></div>`;
    }
    if (sid === 'wheel') {
      const o = mr.old;
      return `${dots}${head}<h1>Your life, three months on</h1>
        <div class="card"><div class="lbl">How does each area feel now?</div>
        ${o ? `<p class="muted small">On ${esc(fmtDate(dayKey(o.t)))}: ${LIFE().map(a => `${A.glyph(a.icon)} ${o.r[a.id] != null ? o.r[a.id] : '–'}`).join(' · ')}</p>` : ''}
        ${A.life.rateRows(mr.ratings)}</div>${nav()}`;
    }
    if (sid === 'goals') {
      const goals = (A.life.goals() || []).filter(g => mr.goalIds.includes(g.id)), area = id => LIFE().find(a => a.id === id);
      return `${dots}${head}<h1>Your goals</h1><p class="muted small">Tap any steps you finished. Mark a goal achieved if you got there.</p>
        <div class="card">${goals.map(g => `<div class="rvgoal"><b>${area(g.area) ? A.glyph(area(g.area).icon) : ''} ${esc(g.text)}</b>
          ${(g.steps || []).map((s, i) => `<button class="rvstep${s.done ? ' on' : ''}" data-act="mrStep" data-g="${g.id}" data-i="${i}"><span class="ck">${s.done ? '✓' : ''}</span>${esc(s.text)}</button>`).join('')}
          <div class="row-btns" style="justify-content:flex-start;margin-top:10px"><button class="${g.done ? 'primary' : 'ghost'} sm" data-act="mrGoal" data-g="${g.id}" aria-pressed="${!!g.done}">${g.done ? 'Achieved' : 'Mark achieved'}</button></div></div>`).join('')}</div>${nav()}`;
    }
    if (sid === 'values') {
      return `${dots}${head}<h1>Living your values</h1><p class="muted small">How well did you live each one these last three months? 1 is not at all, 5 is fully. A line on why is optional.</p>
        ${vals().map(v => `<div class="card"><b>${esc(v.name)}</b>${v.why ? `<div class="muted small">${esc(v.why)}</div>` : ''}
          <div class="seg" role="group" aria-label="How well you lived ${esc(v.name)}, 1 to 5">${[1, 2, 3, 4, 5].map(k => `<button class="${mr.vals[v.id] === k ? 'on' : ''}" data-act="mrVal" data-id="${esc(v.id)}" data-v="${k}" aria-pressed="${mr.vals[v.id] === k}">${k}</button>`).join('')}</div>
          ${mr.lastVals && mr.lastVals[v.id] ? `<p class="muted small" style="margin:-4px 0 8px">Last quarter: ${mr.lastVals[v.id]} of 5</p>` : ''}
          <input data-mrnote="${esc(v.id)}" value="${esc(mr.notes[v.id] || '')}" placeholder="Optional: one line on why" aria-label="Why, for ${esc(v.name)}"></div>`).join('')}${nav()}`;
    }
    if (sid === 'areas') {
      return `${dots}${head}<h1>The next three months</h1><div class="card"><p style="margin-top:0">Pick up to three areas of your life to focus on until your next quarterly review.</p>
        <div class="chips">${LIFE().map(a => `<button class="chip${mr.areas.includes(a.id) ? ' on' : ''}" data-act="mrArea" data-a="${a.id}" aria-pressed="${mr.areas.includes(a.id)}">${A.glyph(a.icon)} ${esc(a.name)}</button>`).join('')}</div></div>${nav()}`;
    }
    if (sid === 'reflect') {
      const span = mr.q ? 'the last three months' : name;
      return `${dots}${head}<h1>Look back</h1><div class="card">
        <label class="fld"><span>What are you proudest of from ${esc(span)}?</span><textarea rows="3" data-mr="proud" placeholder="I got through a whole week without…">${esc(mr.proud)}</textarea></label>
        <label class="fld"><span>What was hardest?</span><textarea rows="3" data-mr="hard" placeholder="Weekends, a stressful stretch at work…">${esc(mr.hard)}</textarea></label>
        <label class="fld"><span>One thing to change next month</span><textarea rows="2" data-mr="change" placeholder="Plan my Friday evenings ahead">${esc(mr.change)}</textarea></label></div>${nav()}`;
    }
    if (sid === 'next') {
      const ideas = [];
      if (mr.change.trim()) ideas.push(mr.change.trim());
      openGoals().forEach(g => { const s = (g.steps || []).find(x => !x.done); if (s && ideas.length < 3) ideas.push(s.text); });
      return `${dots}${head}<h1>${esc(nextName)}</h1><div class="card">
        <label class="fld"><span>Your one focus for ${esc(nextName)}</span><input data-mr="focus" value="${esc(mr.focus)}" placeholder="${esc(ideas[0] || 'Walk after lunch on work days')}"></label>
        ${ideas.length ? `<p class="muted small">Ideas:</p><div class="chips">${ideas.map(t => `<button class="chip" data-act="mrIdea" data-t="${esc(t)}">${esc(t)}</button>`).join('')}</div>` : ''}
        <p class="muted small">It shows on your progress screen and in your weekly reviews all month.</p></div>${nav('Finish review')}`;
    }
    return `<div class="empty" style="padding:24px 10px 8px">${A.ico('🎉', 'xl')}<h2>Review done</h2><p class="muted">${esc(mr.saved || 'Saved.')}</p></div>
      ${mr.focus.trim() ? `<div class="card focuscard"><div class="lbl">Your focus for ${esc(nextName)}</div><p style="margin:0">${esc(mr.focus.trim())}</p></div>` : ''}
      <button class="ghost block" data-act="progressOpen">How far you've come</button>
      <button class="primary block" style="margin-top:8px" data-act="mrExit">Done</button>`;
  }
  function finish() {
    const S = A.S, n = mr.n, has = s => mr.steps.includes(s), name = mName(mr.id);
    mr.finished = true;
    if (A.journal) A.journal.keep('period', null);
    if (has('wheel')) A.life.addRating(mr.ratings);
    if (has('areas') && mr.areas.length) A.life.setFocus(mr.areas);
    const e = { id: mr.id, kind: mr.q ? 'quarter' : 'month', t: Date.now(), focus: mr.focus.trim(), wb: mr.wbE ? mr.wbE.score : null };
    if (has('values')) e.vals = Object.assign({}, mr.vals);
    if (has('areas')) e.areas = mr.areas.slice();
    S.periodReviews = (Array.isArray(S.periodReviews) ? S.periodReviews : []).concat(e);
    A.save();
    const lines = n.habits.map(x => `${x.h.name}: ${x.m.fmt(x.cur)}${x.prev != null ? ` (the month before: ${x.m.fmt(x.prev)})` : ''}`);
    if (n.saved != null && n.saved > 0) lines.push(`Money saved: ${money(n.saved)}`);
    lines.push(`Urges beaten: ${n.wins}`);
    if (n.ms.length) lines.push(`Milestones: ${n.ms.map(m => m.x).join(', ')}`);
    const answers = [{ q: `${name} in numbers`, a: lines.join('; ') }];
    if (mr.wbE) answers.push({ q: 'Well-being', a: `${mr.wbE.score} out of 100` });
    if (has('wheel')) answers.push({ q: 'Life wheel', a: LIFE().map(a => `${a.name} ${mr.ratings[a.id]}${mr.old && mr.old.r[a.id] != null ? ` (was ${mr.old.r[a.id]})` : ''}`).join(', ') });
    if (has('values')) {
      const v = vals().filter(x => mr.vals[x.id] || (mr.notes[x.id] || '').trim());
      if (v.length) answers.push({ q: 'Living my values', a: v.map(x => `${x.name}: ${mr.vals[x.id] ? `${mr.vals[x.id]} of 5` : 'not rated'}${(mr.notes[x.id] || '').trim() ? ` (${mr.notes[x.id].trim()})` : ''}`).join('; ') });
    }
    if (has('areas') && mr.areas.length) answers.push({ q: 'Focus areas for the next three months', a: mr.areas.map(id => (LIFE().find(a => a.id === id) || {}).name).filter(Boolean).join(', ') });
    if (mr.proud.trim()) answers.push({ q: 'Proudest of', a: mr.proud.trim() });
    if (mr.hard.trim()) answers.push({ q: 'Hardest', a: mr.hard.trim() });
    if (mr.change.trim()) answers.push({ q: 'One thing to change', a: mr.change.trim() });
    if (mr.focus.trim()) answers.push({ q: `Focus for ${mName(nextM(mr.id))}`, a: mr.focus.trim() });
    const cur = mr, done = () => { if (mr !== cur) return; mr.step = mr.steps.length - 1; A.render(); window.scrollTo(0, 0); };
    if (A.journal) A.journal.add({ kind: 'tool', title: mr.q ? 'Quarterly review' : 'Monthly review', ref: mr.q ? 'quarterly-review' : 'monthly-review', answers }, cur).then(() => { cur.saved = 'Saved to your journal.'; done(); });
    else { mr.saved = 'Saved.'; done(); }
  }
  const move = d => { mr.step = Math.max(0, Math.min(mr.steps.length - 1, mr.step + d)); mrSave(); A.render(); window.scrollTo(0, 0); };
  document.addEventListener('input', e => {
    if (!mr || !e.target.dataset) return;
    const k = e.target.dataset.mr, nk = e.target.dataset.mrnote;
    if (k) mr[k] = e.target.value;
    else if (nk) mr.notes[nk] = e.target.value;
    if (k || nk) mrSave();
  });

  A.addView('monthReview', reviewHTML, 'habits');
  A.addActs({
    mrStart: () => start(),
    mrNext: () => {
      if (!mr) return;
      const sid = mr.steps[mr.step];
      if (sid === 'wheel') mr.ratings = A.life.readRates();
      if (sid === 'next') { finish(); return; }
      move(1);
    },
    mrBack: () => {
      if (!mr) return;
      const sid = mr.steps[mr.step];
      if (sid === 'wheel') mr.ratings = A.life.readRates();
      if (sid === 'wb' && !mr.wbE && mr.wbi > 0) { mr.wbi--; A.render(); return; }
      move(-1);
    },
    mrExit: () => { const to = mr ? mr.from : 'habits'; mr = null; A.go(to); },
    mrWb: el => {
      if (!mr || mr.wbE) return;
      mr.wba[mr.wbi] = Number(el.dataset.v);
      A.buzz('tap');
      if (mr.wbi < 4) { mr.wbi++; mrSave(); A.render(); window.scrollTo(0, 0); return; }
      mr.wbE = A.insights.wb.add(mr.wba);
      mrSave();
      A.buzz('goal'); A.render(); window.scrollTo(0, 0);
    },
    mrWbSkip: () => { if (mr) move(1); },
    mrStep: el => {
      const g = A.life.goals().find(x => x.id === el.dataset.g), s = g && g.steps && g.steps[+el.dataset.i];
      if (!s) return;
      s.done = !s.done; A.save(); A.render();
    },
    mrGoal: el => {
      const g = A.life.goals().find(x => x.id === el.dataset.g);
      if (!g) return;
      g.done = !g.done; A.save();
      if (g.done) { A.buzz('goal'); toast('Goal achieved'); }
      A.render();
    },
    mrVal: el => { if (!mr) return; const id = el.dataset.id, v = +el.dataset.v; mr.vals[id] = mr.vals[id] === v ? undefined : v; if (mr.vals[id] === undefined) delete mr.vals[id]; mrSave(); A.render(); },
    mrArea: el => {
      if (!mr) return;
      const a = el.dataset.a, i = mr.areas.indexOf(a);
      if (i >= 0) mr.areas.splice(i, 1);
      else { if (mr.areas.length >= 3) { toast('Pick up to three'); return; } mr.areas.push(a); }
      mrSave(); A.render();
    },
    mrIdea: el => { if (mr) { mr.focus = el.dataset.t; mrSave(); A.render(); } },
    mrLater: () => { A.S.monthSnooze = addDays(today(), 2); A.save(); A.render(); }
  });

  /* Today: the nudge in the first week of a month */
  A.addTodayCard(() => {
    if (!nudge()) return '';
    const id = reviewMonth(), q = isQuarter(id), wb = A.insights && A.insights.wb && A.insights.wb.due();
    const text = q ? `Look back at ${mName(id)} and the last three months, and set up the next three. About 10 minutes.`
      : `Take 5 minutes to look back at ${mName(id)} and pick a focus for ${mName(nextM(id))}.`;
    return `<div class="card practice"><div class="lbl">${q ? 'Quarterly review' : 'Monthly review'}</div><p style="margin:0 0 10px">${esc(text)}${wb ? ' Your monthly well-being check is part of it.' : ''}</p>
      <div class="row-btns" style="justify-content:flex-start;margin:0"><button class="primary sm" data-act="mrStart">Start</button><button class="ghost sm" data-act="mrLater">Not now</button></div></div>`;
  });

  /* The progress screen: this month's review */
  P.addCard(() => {
    const id = reviewMonth(), r = lastFor(id), q = isQuarter(id);
    if (C.trackStart() > mEnd(id)) {
      return `<div class="card"><div class="lbl">Monthly review</div><p class="small" style="margin:0">Once a month, look back at the month and pick a focus for the next one. Your first review opens on ${esc(fmtDate(mStart(nextM(ym(today())))))}.</p></div>`;
    }
    return `<div class="card"><div class="steprow" style="align-items:center;gap:12px"><div><div class="lbl" style="margin:0">${q ? 'Quarterly' : 'Monthly'} review · ${esc(mName(id))}</div>
      <div class="small">${r ? `Done ${esc(fmtDate(dayKey(r.t)))} ✓` : q ? 'Looks back at three months · about 10 minutes' : 'About 5 minutes'}</div></div>
      <button class="${r ? 'ghost' : 'primary'} sm" data-act="mrStart">${r ? 'Again' : 'Start'}</button></div></div>`;
  });

  A.reviews = { monthFocus, holdsWb: () => nudge(), list };
})();
