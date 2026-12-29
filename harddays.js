/* Stepwise: hard days.
   1. "I slipped": after a slip, or when over the day's limit, a short walk-through puts it in proportion, tags
      what triggered it, sharpens the if-then plan and gets you back on track. It follows relapse prevention
      (Marlatt and Gordon): the "abstinence violation effect", the "I've blown it anyway" thought, is what turns
      one lapse into a relapse. The slip itself is logged by app.js before this opens, with Undo.
   2. Small steps for low moods (behavioral activation): a low mood in the daily check-in brings up a few small
      activities, favoring ones that lifted your mood before. Saved as
      S.lifts = { mine: [{ id, kind, text }], hide: [ids], log: [{ id, day, t, act, text, before, after, done }], skip }.
      Nothing is written until a step is picked, so opening the app never changes stored data. */
(function () {
  'use strict';
  const A = window.Stepwise;
  if (!A) return;
  const { esc, toast, modal, closeModal, today, plural, money, fmtDay, dayKey } = A;
  const $ = s => document.querySelector(s);
  const f1 = x => (Math.round(x * 10) / 10).toFixed(1);
  const faces = () => A.ciRows[0].opts;

  /* =================== "I slipped" =================== */
  let sl = null; // { h, t, logged, from, step, tag, block, edit, when, action }
  const STEPS = 4;
  const BLOCKS = [
    ['I forgot my plan', "Put the plan where the moment happens: a note on your lock screen, or a reminder at that time of day."],
    ['It happened too fast', 'Add a pause between the urge and the act. Keep it further away, so you have time to open SOS.'],
    ["The plan didn't fit", "Change it below so it's something you'd really do in that moment."],
    ["I didn't want to stop", "That's honest, and common. Next time, start the SOS timer first. Wanting to stop often comes back once the urge peaks."],
    ['Something else', '']
  ];

  function openSlip(h, t, logged) {
    const v = A.view;
    sl = {
      h: h.id, t: t || null, logged: !!logged, from: v === 'habit' || v === 'habits' ? v : 'today', step: 0,
      tag: t && h.tags && h.tags[t] ? h.tags[t] : '', block: '', edit: false, when: '', action: ''
    };
    if (A.modalOpen()) closeModal();
    A.addView('slip', slipHTML, sl.from === 'today' ? 'today' : 'habits');
    // Undo sits on the first screen, where a toast would cover the buttons; clear any left from logging.
    const tt = $('#toast');
    if (tt) tt.classList.remove('show', 'act');
    A.go('slip'); window.scrollTo(0, 0);
  }
  function leaveSlip() {
    const to = sl ? sl.from : 'today';
    sl = null;
    A.go(to); window.scrollTo(0, 0);
  }
  const planFor = (h, tag) => (tag ? A.ifThenFor(h).find(x => x.trigger === tag) : null);

  function slipHTML() {
    const h = sl && A.H(sl.h);
    if (!h) return A.emptyHTML('🌱', 'Nothing open here', 'This page closed. Your habits are on the Today screen.', '<button class="primary" data-act="tab" data-tab="today">Back to Today</button>');
    const f = A.slipFacts(h), n = sl.step;
    const head = `<button class="back" data-act="slipBack">‹ ${n ? 'Back' : 'Close'}</button><div class="eyebrow" style="margin-top:10px">${A.glyph(h.icon)} ${esc(h.name)} · step ${n + 1} of ${STEPS}</div><div class="tprog"><i style="width:${((n + 1) / STEPS * 100).toFixed(1)}%"></i></div>`;
    return head + [perspective, trigger, nextTime, backOnTrack][n](h, f);
  }

  // 1. The real record, so one slip is seen in proportion.
  function perspective(h, f) {
    // Only the parts of the record that put the slip in proportion; a weak month is not news on a hard day.
    const facts = [];
    if (f.quit) {
      if (f.qDays >= 2 && f.qFree * 2 >= f.qDays) facts.push(`Free on <b>${f.qFree} of the ${f.qDays} days</b> since you quit`);
    } else {
      if (f.days >= 2 && f.under * 2 >= f.days) facts.push(`Within your limit on <b>${f.under} of the last ${f.days} days</b>`);
      if (f.baseline > 0 && f.avg != null && f.days >= 2 && f.avg < f.baseline) facts.push(`About <b>${f.avg >= 10 ? Math.round(f.avg) : f1(f.avg)}</b> ${esc(h.units)} a day lately, down from <b>${f.baseline}</b> before you started`);
    }
    if (f.avoided > 0) facts.push(`<b>${f.avoided}</b> fewer ${esc(h.units)} since you started${f.saved >= 1 ? `, and <b>${money(f.saved)}</b> saved` : ''}`);
    const lead = f.quit
      ? 'Slips happen to almost everyone who quits, often more than once. What matters now is the next choice, not the last one.'
      : f.sober && !f.L ? `This was a sober day, and that's ${f.c} so far. ${f.c === 1 ? 'Stop at one' : 'Stop here'}, and the rest of your week still stands.`
      : f.caught ? `You're at ${f.c} today, ${f.c - f.L} over your limit of ${f.L}. Stop by ${f.line} and your streak is safe.`
      : `You're at ${f.c} today, ${f.c - f.L} over your limit of ${f.L}. One hard day doesn't undo the steps behind you.`;
    const plan = f.quit
      ? "Your plan stays the same. You don't start over, and you don't lose what you've built."
      : f.sober ? `Your plan stays the same. Tomorrow is ${f.tomorrow ? `a drinking day, up to ${f.tomorrow}` : 'a sober day'}.`
      : `Your plan stays the same.${f.tomorrow != null ? ` Tomorrow's limit is ${f.tomorrow}.` : ''}`;
    return `<h1 style="margin:12px 0 6px">${f.quit ? 'A slip, not a fall' : f.sober && !f.L ? 'A drink on a sober day' : "Over today's limit"}</h1>
      <p>${lead}</p>
      <div class="card"><div class="lbl">Your real record</div>
        ${facts.length ? `<ul class="slipfacts">${facts.map(x => `<li>${x}</li>`).join('')}</ul>` : '<p class="small" style="margin:0">You are early in your plan. Every honest log makes it work better.</p>'}
        <p class="small" style="margin:10px 0 0">${plan}</p></div>
      <div class="card"><div class="lbl">Why one slip can feel so big</div>
        <p class="small" style="margin:0">After a slip it's easy to think “I've blown it, so I might as well keep going.” Researchers call this the abstinence violation effect. That thought, not the slip, is what turns one lapse into a full relapse. A slip is information: it shows you a moment your plan doesn't cover yet. The next steps turn it into a better plan.</p></div>
      ${sl.logged ? `<p class="small muted center">1 ${esc(h.unit)} logged. <button class="link small" data-act="slipUndo">Logged by mistake? Undo</button></p>` : ''}
      <div class="setup-nav"><button class="ghost" data-act="slipDone">Not now</button><button class="primary" data-act="slipNext">Next</button></div>`;
  }
  // 2. What triggered it, saved as the tag on that log.
  function trigger(h) {
    const tg = A.trigFor(h);
    return `<div class="card tstep"><h2>What was going on?</h2><p class="muted small">Pick the closest one. It's saved with this ${esc(h.unit)}, so your patterns can show what sets you off.</p>
      <div class="chips">${tg.list.map(t => `<button class="chip${sl.tag === t ? ' on' : ''}" data-act="slipTag" data-t="${esc(t)}" aria-pressed="${sl.tag === t}">${esc(t)}</button>`).join('')}</div></div>
      <div class="setup-nav"><button class="ghost" data-act="slipBack">Back</button><button class="primary" data-act="slipNext">${sl.tag ? 'Next' : 'Skip'}</button></div>`;
  }
  // 3. The if-then plan for that trigger: what got in the way, or a new plan to save.
  function nextTime(h) {
    const plan = planFor(h, sl.tag);
    if (plan && !sl.edit) {
      const tip = (BLOCKS.find(b => b[0] === sl.block) || [])[1];
      return `<div class="card tstep"><h2>Your plan for “${esc(sl.tag)}”</h2>
        <div class="it"><div><b>If</b> ${esc(plan.when)}, <b>then</b> I will ${esc(plan.action)}.</div></div>
        <div class="lbl" style="margin-top:14px">What got in the way?</div>
        <div class="chips">${BLOCKS.map(([b]) => `<button class="chip${sl.block === b ? ' on' : ''}" data-act="slipBlock" data-b="${esc(b)}" aria-pressed="${sl.block === b}">${esc(b)}</button>`).join('')}</div>
        ${tip ? `<p class="small" style="margin:12px 0 0">${esc(tip)}</p>` : ''}
        <button class="ghost sm" style="margin-top:12px" data-act="slipEdit">Change the plan</button></div>
        <div class="setup-nav"><button class="ghost" data-act="slipBack">Back</button><button class="primary" data-act="slipNext">Next</button></div>`;
    }
    return `<div class="card tstep"><h2>${plan ? 'Change your plan' : 'Plan for next time'}</h2>
      <p class="muted small">${sl.tag ? `Next time “${esc(sl.tag)}” comes up, what will you do instead? Edit it so it fits your life.` : 'Name the moment, then the exact thing you will do instead.'}</p>
      <label class="fld"><span>If…</span><input data-sl="when" value="${esc(sl.when)}" placeholder="I just woke up"></label>
      <label class="fld"><span>…then I will</span><textarea data-sl="action" rows="2" placeholder="drink a full glass of water first">${esc(sl.action)}</textarea></label></div>
      <div class="setup-nav"><button class="ghost" data-act="slipNext">Skip</button><button class="primary" data-act="slipPlanSave">Save plan</button></div>`;
  }
  // 4. Back on track. After a hard week, the option to hold the step or change the plan, never a push.
  function backOnTrack(h, f) {
    const heavy = f.quit ? f.overUnits >= 3 : f.overDays >= 3;
    const now = f.quit
      ? "Back to zero from right now. You don't have to make up for it. Just make the next choice."
      : 'For the rest of today, keep logging honestly and stay as close to your plan as you can.';
    const hard = heavy ? `<div class="card"><div class="lbl">This week has been hard</div>
      <p class="small" style="margin-top:0">${f.quit
        ? `You've slipped ${plural(f.overUnits, 'time')} in the last 7 days. Quitting often takes a few tries, and that doesn't mean you can't do it. If it keeps happening, you can change the plan, for example a few more weeks of stepping down.`
        : `You've gone over on ${f.overDays} of the last 7 days. That can mean the plan is too steep right now, not that you can't do this. ${f.canHold ? `You can hold this step for ${plural(f.holdDays, 'more day')}, or change the plan.` : 'You can change the plan.'}`} Keeping it as it is is fine too.</p>
      <div class="row-btns" style="justify-content:flex-start;margin-top:0">${f.canHold ? `<button class="ghost sm" data-act="hold" data-h="${h.id}">Hold this step</button>` : ''}<button class="ghost sm" data-act="editPlan" data-h="${h.id}">Change the plan</button></div>
      ${f.nicotine ? '<p class="small muted" style="margin-bottom:0">Nicotine patches or gum can take the edge off. A pharmacist can help you pick.</p>' : ''}</div>` : '';
    return `<div class="empty" style="padding:16px 10px 4px">${A.ico('🌱', 'xl')}<h2>Back on track</h2><p>${now}</p></div>
      ${hard}
      ${A.values ? A.values.remindCard(h) : ''}
      <div class="card"><div class="lbl">If another urge comes</div><p class="small" style="margin:0">Open SOS and ride it out with the timer. Urges build, peak and fade, usually within minutes.</p></div>
      <div class="row-btns">${sl.journaled ? '<span class="chip-s accent">Saved to your journal ✓</span>' : A.journal ? '<button class="ghost" data-act="slipJournal">Save to my journal</button>' : ''}<button class="primary" data-act="slipDone">Done</button></div>`;
  }

  function journalSlip() {
    const h = sl && A.H(sl.h);
    if (!h || !A.journal || sl.journaled) return;
    const day = fmtDay(today()), p = planFor(h, sl.tag);
    const answers = [{ q: 'What happened', a: sl.logged ? `I slipped: ${h.name}, ${day}` : `I went over my ${h.name} limit, ${day}` }];
    if (sl.tag) answers.push({ q: 'What was going on', a: sl.tag });
    if (sl.block) answers.push({ q: 'What got in the way', a: sl.block });
    if (p) answers.push({ q: 'My plan for next time', a: `If ${p.when}, then I will ${p.action}.` });
    const cur = sl;
    A.journal.add({ kind: 'tool', title: 'After a slip', ref: 'slip', answers }, cur).then(() => { cur.journaled = true; if (A.view === 'slip') A.render(); });
  }

  A.addView('slip', slipHTML, 'today');
  A.onSlip(openSlip);
  document.addEventListener('input', e => { const k = e.target.dataset && e.target.dataset.sl; if (k && sl) sl[k] = e.target.value; });

  A.addActs({
    // "Take a minute" when over the limit: nothing new is logged; the trigger goes on today's latest one.
    slipOpen: el => {
      const h = A.H(el.dataset.h);
      if (!h) return;
      const last = h.ts.length ? h.ts[h.ts.length - 1] : null;
      openSlip(h, last != null && dayKey(last) === today() ? last : null, false);
    },
    slipNext: () => {
      if (!sl) return;
      if (sl.step === 1) {
        const h = A.H(sl.h), tg = h ? A.trigFor(h) : null, p = h ? planFor(h, sl.tag) : null;
        sl.edit = false;
        sl.when = p ? p.when : tg && sl.tag && tg.phrase[sl.tag] ? tg.phrase[sl.tag] : '';
        sl.action = p ? p.action : tg && sl.tag && tg.idea[sl.tag] ? tg.idea[sl.tag] : '';
      }
      sl.step = Math.min(STEPS - 1, sl.step + 1);
      A.render(); window.scrollTo(0, 0);
    },
    slipBack: () => {
      if (!sl) return leaveSlip();
      if (sl.step === 2 && sl.edit && planFor(A.H(sl.h), sl.tag)) { sl.edit = false; return A.render(); }
      if (sl.step > 0) { sl.step--; A.render(); window.scrollTo(0, 0); } else leaveSlip();
    },
    slipDone: () => leaveSlip(),
    slipUndo: () => {
      if (!sl) return;
      const h = A.H(sl.h);
      if (h && sl.logged && sl.t) A.unlogCut(h, sl.t);
      leaveSlip();
      toast('Removed');
    },
    slipTag: el => {
      const h = sl && A.H(sl.h);
      if (!h) return;
      const t = el.dataset.t;
      sl.tag = sl.tag === t ? '' : t;
      if (sl.t != null && h.ts.includes(sl.t)) {
        if (sl.tag) h.tags[sl.t] = sl.tag; else delete h.tags[sl.t];
        A.save();
      }
      A.buzz('tap'); A.render();
    },
    slipBlock: el => { if (!sl) return; sl.block = sl.block === el.dataset.b ? '' : el.dataset.b; A.render(); },
    slipEdit: () => { if (sl) { sl.edit = true; A.render(); } },
    slipPlanSave: () => {
      const h = sl && A.H(sl.h);
      if (!h) return;
      const when = String(sl.when || '').trim(), action = String(sl.action || '').trim();
      if (!when || !action) return toast('Fill in both parts');
      const p = planFor(h, sl.tag);
      if (p) Object.assign(p, { when, action });
      else A.S.ifThen.push({ h: h.id, trigger: sl.tag || '', when, action });
      A.save(); toast(p ? 'Plan updated' : 'Plan saved');
      sl.edit = false; sl.step = 3; A.render(); window.scrollTo(0, 0);
    },
    slipJournal: () => journalSlip()
  });

  /* =================== small steps for low moods =================== */
  const KINDS = [
    { id: 'move', name: 'Move', icon: '🚶' },
    { id: 'connect', name: 'Connect', icon: '💬' },
    { id: 'enjoy', name: 'Enjoy', icon: '☕' },
    { id: 'do', name: 'Get something done', icon: '✅' },
    { id: 'help', name: 'Help someone', icon: '🤝' },
    { id: 'mine', name: 'Your own', icon: '⭐' }
  ];
  const DEFAULTS = [
    { id: 'walk', kind: 'move', text: 'Walk outside for 10 minutes' },
    { id: 'stretch', kind: 'move', text: 'Stretch for 5 minutes' },
    { id: 'song', kind: 'move', text: 'Put on a song you love and move' },
    { id: 'text', kind: 'connect', text: 'Text someone you like' },
    { id: 'call', kind: 'connect', text: 'Call a friend or family member' },
    { id: 'out', kind: 'connect', text: 'Spend time around people, like a café or park' },
    { id: 'drink', kind: 'enjoy', text: 'Make a hot drink and enjoy it slowly' },
    { id: 'music', kind: 'enjoy', text: 'Listen to an album you love' },
    { id: 'sun', kind: 'enjoy', text: 'Sit in daylight for 10 minutes' },
    { id: 'shower', kind: 'do', text: 'Take a shower and get dressed' },
    { id: 'tidy', kind: 'do', text: 'Tidy one small space for 10 minutes' },
    { id: 'task', kind: 'do', text: "Do one small task you've been putting off" },
    { id: 'kind', kind: 'help', text: 'Send someone a kind message' },
    { id: 'favor', kind: 'help', text: 'Do a small favor for someone' },
    { id: 'thank', kind: 'help', text: 'Thank someone who helped you' }
  ];
  const EMPTY = { mine: [], hide: [], log: [], skip: '' };
  // Read without creating anything; LF(true) creates S.lifts the first time something is saved.
  function LF(create) {
    const S = A.S;
    if (!S.lifts || typeof S.lifts !== 'object') { if (!create) return EMPTY; S.lifts = {}; }
    const l = S.lifts;
    if (!Array.isArray(l.mine)) l.mine = [];
    if (!Array.isArray(l.hide)) l.hide = [];
    if (!Array.isArray(l.log)) l.log = [];
    return l;
  }
  const allActs = () => { const l = LF(); return DEFAULTS.filter(a => !l.hide.includes(a.id)).concat(l.mine.filter(a => a && a.text)); };
  const actById = id => DEFAULTS.concat(LF().mine).find(a => a && a.id === id) || null;
  const kindOf = id => KINDS.find(k => k.id === id) || KINDS[KINDS.length - 1];

  // Mood before and after, for each small step that was done and rated.
  function liftStats() {
    const m = {};
    LF().log.forEach(e => {
      if (!e || !e.done || !(e.before >= 1) || !(e.after >= 1)) return;
      const s = m[e.act] || (m[e.act] = { id: e.act, text: e.text, n: 0, b: 0, a: 0 });
      s.n++; s.b += e.before; s.a += e.after;
      if (e.text) s.text = e.text;
    });
    return Object.values(m).map(s => {
      const a = actById(s.id);
      const lift = (s.a - s.b) / s.n;
      // score: the average lift, trusted more the more times it was tried (one lucky try ranks below a steady habit)
      return { id: s.id, text: a ? a.text : s.text, n: s.n, before: s.b / s.n, after: s.a / s.n, lift, score: lift * s.n / (s.n + 1) };
    });
  }
  const hash = s => { let x = 2166136261; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); } return x >>> 0; };
  // Three ideas: up to two that lifted your mood before, then a mix of kinds. Stable through the day.
  function suggest(k) {
    const all = allActs(), st = liftStats();
    const helped = st.filter(s => s.lift > 0).sort((a, b) => b.score - a.score || b.n - a.n).map(s => all.find(a => a.id === s.id)).filter(Boolean);
    const out = helped.slice(0, 2);
    const pool = all.filter(a => !out.includes(a)).sort((a, b) => hash(a.id + k) - hash(b.id + k));
    for (const a of pool) { if (out.length >= 3) break; if (!out.some(o => o.kind === a.kind)) out.push(a); }
    for (const a of pool) { if (out.length >= 3) break; if (!out.includes(a)) out.push(a); }
    return out;
  }
  const helpedSet = () => new Set(liftStats().filter(s => s.lift > 0).map(s => s.id));
  // In the grouped list the kind is the heading, so only "lifted your mood before" is worth a second line.
  const actBtn = (a, helped, grouped) => {
    const sub = helped ? 'Lifted your mood before' : grouped ? '' : kindOf(a.kind).name;
    return `<button class="swap${grouped ? ' tight' : ''}" data-act="liftPick" data-id="${esc(a.id)}">${grouped ? '' : `${A.ico(kindOf(a.kind).icon)}`}<span class="grow"><b>${esc(a.text)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span><span class="chev" aria-hidden="true">›</span></button>`;
  };

  /* Today, right under the check-in */
  // The day sheet: small steps done that day.
  if (A.addDayInfo) A.addDayInfo(k => LF().log.filter(e => e && e.day === k && e.done).map(e => ({ icon: '👣', t: e.text, s: e.before && e.after ? `Small step · mood ${e.before} → ${e.after}` : 'Small step' })));
  A.addCheckinExtra(k => {
    const l = LF(), ci = A.S.checkins[k] || {}, mine = l.log.filter(e => e && e.day === k);
    const open = mine.find(e => !e.done), done = mine.filter(e => e.done);
    const low = ci.mood >= 1 && ci.mood <= 2;
    if (open) {
      return `<div class="card practice"><div class="lbl">Your small step</div><p style="margin:0 0 4px"><b>${esc(open.text)}</b></p>
        <p class="small muted" style="margin-top:0">No need to feel like it first. Start, even for two minutes.</p>
        <div class="row-btns" style="justify-content:flex-start;margin-top:0"><button class="primary sm" data-act="liftDone">Done</button><button class="ghost sm" data-act="liftSwap">Pick another</button><button class="ghost sm" data-act="liftDrop">Not today</button></div></div>`;
    }
    const doneHTML = done.length ? `<div class="card"><div class="lbl">Small steps today</div>${done.map(e => `<div class="liftdone"><span aria-hidden="true">✓</span><span class="grow">${esc(e.text)}</span>${e.before && e.after ? `<span class="muted small">mood ${A.glyph(faces()[e.before - 1])} → ${A.glyph(faces()[e.after - 1])}</span>` : ''}</div>`).join('')}
      ${low ? '<button class="link small" style="margin-top:8px" data-act="liftOpen">Another small step ›</button>' : ''}</div>` : '';
    if (done.length || !low || l.skip === k) return doneHTML;
    const hs = helpedSet();
    return `<div class="card"><div class="lbl">Low today? Try one small step</div>
      <p class="small" style="margin-top:0">When you feel low, waiting until you feel like doing things rarely works. Doing one small thing usually comes first, and the mood follows.</p>
      ${suggest(k).map(a => actBtn(a, hs.has(a.id))).join('')}
      <div class="row-btns" style="justify-content:flex-start"><button class="ghost sm" data-act="liftOpen">More ideas</button><button class="ghost sm" data-act="liftSkip">Not today</button></div></div>`;
  });

  /* The full list: pick one, or edit the list */
  let pk = null; // { mood, edit }
  const sheet = () => $('#modal-root .sheet');
  function pickerHTML() {
    const hs = helpedSet(), l = LF(), all = allActs();
    const groups = KINDS.map(kd => {
      const items = all.filter(a => (kd.id === 'mine' ? !KINDS.some(k => k.id === a.kind && k.id !== 'mine') : a.kind === kd.id));
      if (!items.length) return '';
      return `<div class="lbl" style="margin-top:16px">${A.glyph(kd.icon)} ${esc(kd.name)}</div>${items.map(a => (pk.edit
        ? `<div class="liftrow"><span class="grow">${esc(a.text)}</span><button class="x" data-act="liftDel" data-id="${esc(a.id)}" aria-label="Remove ${esc(a.text)}">✕</button></div>`
        : actBtn(a, hs.has(a.id), true))).join('')}`;
    }).join('');
    return `<h2>One small step</h2><p class="muted small">Pick something small you can do in the next hour. Doing comes first; the mood often follows.</p>
      ${pk.edit ? '' : `<div class="lbl">How's your mood right now?</div><div class="ci">${faces().map((e, i) => `<button class="${pk.mood === i + 1 ? 'on' : ''}" data-act="liftMood" data-v="${i + 1}" aria-label="Mood ${i + 1} of 5" aria-pressed="${pk.mood === i + 1}">${A.glyph(e)}</button>`).join('')}</div>`}
      ${groups || '<p class="small muted">Your list is empty. Add a small step below.</p>'}
      ${pk.edit ? `<div class="valadd" style="margin-top:14px"><input id="lift-new" maxlength="60" placeholder="Add your own small step"><button class="ghost sm" data-act="liftAdd">Add</button></div>
        ${l.hide.length ? '<button class="link small" style="margin-top:10px" data-act="liftRestore">Bring back the ones I removed</button>' : ''}` : ''}
      <div class="setup-nav"><button class="ghost" data-act="liftEdit">${pk.edit ? 'Done editing' : 'Edit my list'}</button><button class="ghost" data-act="liftClose">Close</button></div>`;
  }
  function openPicker() {
    const ci = A.S.checkins[today()] || {};
    pk = { mood: ci.mood || 0, edit: false };
    modal(pickerHTML());
  }
  const redraw = () => { if (sheet() && pk) sheet().innerHTML = pickerHTML(); };

  function pick(id) {
    const a = actById(id);
    if (!a) return;
    const l = LF(true), k = today(), ci = A.S.checkins[k] || {};
    // An unfinished step from an earlier day clears; so does today's open one when you pick another.
    l.log = l.log.filter(e => e && e.done);
    l.log.push({ id: 'l' + A.uid().slice(1), day: k, t: Date.now(), act: a.id, text: a.text, before: (pk && pk.mood) || ci.mood || null, done: false });
    if (l.skip === k) delete l.skip;
    A.save(); A.buzz('tap');
    pk = null;
    if (A.modalOpen()) closeModal();
    if (A.view !== 'today') A.go('today'); else A.render();
    toast('Added to Today. Tap Done when you have done it.');
  }
  const openStep = () => LF().log.find(e => e && e.day === today() && !e.done) || null;

  A.addActs({
    liftOpen: () => openPicker(),
    liftClose: () => { pk = null; closeModal(); },
    liftMood: el => { if (!pk) return; const v = Number(el.dataset.v); pk.mood = pk.mood === v ? 0 : v; redraw(); },
    liftEdit: () => { if (!pk) return; pk.edit = !pk.edit; redraw(); },
    liftPick: el => pick(el.dataset.id),
    liftSkip: () => { LF(true).skip = today(); A.save(); A.render(); toast("Okay. It's here if you change your mind: SOS → Low."); },
    liftSwap: () => openPicker(),
    liftDrop: () => {
      const l = LF(true);
      l.log = l.log.filter(e => e && (e.done || e.day !== today()));
      l.skip = today(); A.save(); A.render();
    },
    liftDone: () => {
      const e = openStep();
      if (!e) return;
      modal(`<h2>Nice. You did it.</h2><p class="muted small">How's your mood now? Over time this shows which small steps help you most.</p>
        <div class="ci">${faces().map((f, i) => `<button data-act="liftRate" data-v="${i + 1}" aria-label="Mood ${i + 1} of 5">${f}</button>`).join('')}</div>
        <div class="setup-nav"><button class="ghost" data-act="liftRate" data-v="0">Skip</button></div>`);
    },
    liftRate: el => {
      const e = openStep();
      if (!e) return closeModal();
      const v = Number(el.dataset.v);
      e.done = true; e.doneT = Date.now();
      if (v >= 1 && v <= 5) e.after = v;
      A.save(); closeModal(); A.buzz('goal'); A.render();
      toast(e.before && e.after > e.before ? 'Your mood went up. Remember this one.' : 'Done. Small steps add up.');
    },
    liftDel: el => {
      const l = LF(true), id = el.dataset.id;
      if (DEFAULTS.some(a => a.id === id)) { if (!l.hide.includes(id)) l.hide.push(id); } else l.mine = l.mine.filter(a => a.id !== id);
      A.save(); redraw();
    },
    liftRestore: () => { const l = LF(true); l.hide = []; A.save(); redraw(); },
    liftAdd: () => {
      const inp = $('#lift-new'), text = inp ? inp.value.trim().replace(/\s+/g, ' ').slice(0, 60) : '';
      if (!text) return toast('Type a small step first');
      const l = LF(true);
      if (allActs().some(a => a.text.toLowerCase() === text.toLowerCase())) return toast('Already on your list');
      l.mine.push({ id: 'm' + A.uid().slice(1), kind: 'mine', text });
      A.save(); redraw();
      const n = $('#lift-new'); if (n) n.focus();
    }
  });

  /* Patterns: what lifts your mood */
  if (A.insights && A.insights.addCard) {
    A.insights.addCard(() => {
      const st = liftStats().sort((a, b) => b.score - a.score || b.n - a.n);
      if (!st.length) return '';
      const n = st.reduce((s, x) => s + x.n, 0);
      return `<div class="card"><div class="lbl">What lifts your mood</div>
        <p class="small muted" style="margin-top:0">Mood before and after the small steps you rated (${plural(n, 'time')}), on the same 1 to 5 scale as your check-in.</p>
        ${st.slice(0, 6).map(s => {
          // Change from the rounded figures, so the three numbers shown add up.
          const b = Number(f1(s.before)), a = Number(f1(s.after)), d = Math.round((a - b) * 10) / 10, cls = d >= 0.3 ? ' good' : d <= -0.3 ? ' bad' : '';
          return `<div class="liftstat"><span class="grow"><b>${esc(s.text)}</b><small>${plural(s.n, 'time')}</small></span><span class="lsv">${f1(b)} → <b>${f1(a)}</b></span><span class="tag${cls}">${d > 0 ? '+' : d < 0 ? '−' : ''}${f1(Math.abs(d))}</span></div>`;
        }).join('')}</div>`;
    });
  }

  A.lifts = { open: openPicker, stats: liftStats };
})();
