/* Stepwise life plan ("where I want to be") and weekly review. */
'use strict';
(function () {
  const A = window.Stepwise;
  if (!A) return;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const { esc, toast, modal, closeModal, confirmModal, today, dayKey, addDays, daysBetween, weekStart, fmtDate, fmtDay, plural, money, uid } = A;

  const LIFE = [
    { id: 'health', name: 'Health', icon: '💪', hint: 'Body, energy, sleep, food, nicotine and alcohol', vision: 'I wake up with energy. I am nicotine-free, I drink a lot less, and I move every day.', goal: 'Be vape-free and walk 30 minutes a day' },
    { id: 'mind', name: 'Mind', icon: '🧠', hint: 'Mood, stress, anger, peace of mind', vision: 'I handle stress without blowing up, and I feel calm most days.', goal: 'Go a full month without losing my temper' },
    { id: 'money', name: 'Money', icon: '💵', hint: 'Spending, saving, debt, security', vision: 'I know where my money goes, I have savings, and money stress is gone.', goal: 'Save a $1,000 emergency fund' },
    { id: 'people', name: 'Relationships', icon: '❤️', hint: 'Partner, family, friends, how you treat people', vision: 'The people I love feel heard by me, and I say what I need without fighting.', goal: 'Have a screen-free dinner with my family every week' },
    { id: 'work', name: 'Work and rest', icon: '⚖️', hint: 'Work hours, boundaries, rest, me time, home', vision: 'I stop work on time, I rest without guilt, and my home feels calm.', goal: 'Stop work by 6 PM on weekdays' },
    { id: 'growth', name: 'Growth', icon: '🌱', hint: 'Learning, reading, purpose, values', vision: 'I keep learning, I read most days, and I live by my values.', goal: 'Read 12 books this year' }
  ];
  const AREA = Object.fromEntries(LIFE.map(a => [a.id, a]));
  const HABIT_LIFE = { vape: 'health', drinks: 'health', caffeine: 'health', junkfood: 'health', water: 'health', fruitveg: 'health', walk: 'health', workout: 'health', yoga: 'health', journal: 'mind', selfhelp: 'mind', eatout: 'money', extras: 'money', work: 'work', metime: 'work', clean: 'work', read: 'growth', learn: 'growth', sleep: 'health', run: 'health', focustime: 'growth', connect: 'people' };
  const PATH_LIFE = { anger: 'mind', journal: 'mind', mind: 'mind', eating: 'health', money: 'money', communication: 'people', assertive: 'people', philosophy: 'growth', sleep: 'health', stress: 'mind', focus: 'growth', relationships: 'people', run: 'health' };

  function L() {
    const S = A.S;
    if (!S.life || typeof S.life !== 'object') S.life = {};
    const l = S.life;
    if (!l.vision || typeof l.vision !== 'object') l.vision = {};
    if (!Array.isArray(l.goals)) l.goals = [];
    if (!Array.isArray(l.ratings)) l.ratings = [];
    if (!Array.isArray(l.focus)) l.focus = [];
    if (!Array.isArray(S.reviews)) S.reviews = [];
    return l;
  }
  const latest = () => { const r = L().ratings; return r.length ? r[r.length - 1] : null; };
  const first = () => L().ratings[0] || null;
  const hasPlan = () => L().ratings.length > 0;
  const areaOf = h => (h.area === 'none' ? null : h.area || HABIT_LIFE[h.tpl] || null);
  /* Friday to Sunday review the current week; Monday to Thursday review the one before */
  // The day of the week by the app's day, so Sunday lasts until the new day starts (4 AM unless changed).
  const dowNow = () => new Date(today() + 'T12:00').getDay();
  const reviewWeek = () => { const ws = weekStart(today()), dow = dowNow(); return dow === 0 || dow >= 5 ? ws : addDays(ws, -7); };
  const fmtYear = k => fmtDate(k, { month: 'short', day: 'numeric', year: 'numeric' });
  const reviewDone = ws => A.S.reviews && A.S.reviews.some(r => r.ws === ws);
  const growArea = id => (A.grow && A.grow.areas ? A.grow.areas.find(x => x.id === id) : null);
  const word = n => (n >= 8 ? 'Strong' : n >= 6 ? 'Okay' : n >= 4 ? 'Shaky' : 'Struggling');

  /* ---------- life wheel ---------- */
  function wheelSVG(now, start) {
    const W = 320, c = W / 2, R = 108, n = LIFE.length;
    const pt = (i, v) => { const a = -Math.PI / 2 + i * 2 * Math.PI / n, r = R * v / 10; return [c + r * Math.cos(a), c + r * Math.sin(a)]; };
    const pts = rt => LIFE.map((a, i) => pt(i, (rt.r[a.id] || 0)).map(x => x.toFixed(1)).join(',')).join(' ');
    let g = '';
    [2, 4, 6, 8, 10].forEach(v => { g += `<polygon class="wgrid" points="${LIFE.map((_, i) => pt(i, v).map(x => x.toFixed(1)).join(',')).join(' ')}"/>`; });
    LIFE.forEach((a, i) => {
      const [x, y] = pt(i, 10), [lx, ly] = pt(i, 12.6);
      g += `<line class="wgrid" x1="${c}" y1="${c}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}"/>`;
      g += `<text class="wlbl" x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" dominant-baseline="middle">${a.icon}${now && now.r[a.id] != null ? ` ${now.r[a.id]}` : ''}</text>`;
    });
    if (start && now && start !== now) g += `<polygon class="wstart" points="${pts(start)}"/>`;
    if (now) g += `<polygon class="wnow" points="${pts(now)}"/>`;
    return `<svg class="wheel" viewBox="0 0 ${W} ${W}" role="img" aria-label="Life wheel: ${LIFE.map(a => `${a.name} ${now ? now.r[a.id] : ''}`).join(', ')}">${g}</svg>`;
  }
  function rateRows(vals) {
    return LIFE.map(a => `<div class="rate-row"><label for="rt-${a.id}"><b>${A.glyph(a.icon)} ${esc(a.name)}</b><small>${esc(a.hint)}</small></label>
      <span class="rate-val" id="rv-${a.id}">${vals[a.id] || 5}</span>
      <input id="rt-${a.id}" type="range" min="1" max="10" step="1" value="${vals[a.id] || 5}" data-rate="${a.id}"></div>`).join('');
  }
  function readRates() { const r = {}; LIFE.forEach(a => { const el = $(`#rt-${a.id}`); r[a.id] = el ? +el.value : 5; }); return r; }
  document.addEventListener('input', e => {
    const id = e.target.dataset && e.target.dataset.rate;
    if (!id) return;
    const v = $(`#rv-${id}`);
    if (v) v.textContent = e.target.value;
    if (wiz) wiz.ratings[id] = +e.target.value;
    if (rv) rv.ratings[id] = +e.target.value;
  });

  /* ---------- life plan view ---------- */
  function goalRow(g) {
    const st = g.steps || [], d = st.filter(x => x.done).length, pct = g.done ? 1 : st.length ? d / st.length : 0;
    return `<button class="goalrow" data-act="lifeGoalOpen" data-id="${g.id}"><b>${g.done ? '✓ ' : ''}${esc(g.text)}</b>
      <div class="hbar"><i style="width:${(pct * 100).toFixed(0)}%;background:var(--accent)"></i></div>
      <div class="muted small">${g.done ? 'Achieved' : st.length ? `${d} of ${st.length} steps done` : 'Add steps to track progress'}${g.by && !g.done ? ` · by ${esc(fmtYear(g.by))}` : ''}${g.value && A.values && A.values.nameOf(g.value) ? ` · for ${esc(A.values.nameOf(g.value))}` : ''}</div></button>`;
  }
  function areaCard(a) {
    const l = L(), now = latest(), s0 = first(), r = now ? now.r[a.id] : null, r0 = s0 ? s0.r[a.id] : null;
    const goals = l.goals.filter(g => g.area === a.id);
    const habits = A.active().filter(h => areaOf(h) === a.id);
    const paths = Object.keys(PATH_LIFE).filter(p => PATH_LIFE[p] === a.id).map(growArea).filter(Boolean);
    const focus = l.focus.includes(a.id), ws = weekStart(today());
    const delta = r != null && r0 != null && r !== r0 && now !== s0 ? ` <span class="${r > r0 ? 'okc' : 'badc'}">${r > r0 ? '▲' : '▼'}${Math.abs(r - r0)}</span>` : '';
    return `<div class="card${focus ? ' practice' : ''}">
      <div class="steprow"><div class="hc-t">${A.ico(a.icon)}${esc(a.name)}${focus ? '<span class="donechip">Focus</span>' : ''}</div><span class="chip-s">${r != null ? `${r}/10` : '—'}${delta}</span></div>
      ${l.vision[a.id] ? `<p class="jprompt" style="font-size:15.5px;margin:10px 0 4px">${esc(l.vision[a.id])}</p>` : `<p class="muted small" style="margin:8px 0 4px">${esc(a.hint)}</p>`}
      <button class="link small" data-act="lifeVision" data-a="${a.id}">${l.vision[a.id] ? 'Edit where I want to be' : 'Describe where you want to be'}</button>
      ${goals.length ? `<div class="lbl" style="margin-top:12px">Goals</div>${goals.map(goalRow).join('')}` : ''}
      <button class="ghost sm" style="margin-top:10px" data-act="lifeGoalNew" data-a="${a.id}">+ Add a goal</button>
      ${habits.length ? `<div class="lbl" style="margin-top:14px">Habits this week</div><div class="ychips">${habits.map(h => { const s = A.weekSummary(h, ws); const cls = s ? (s.status === 'good' ? ' ok' : s.status === 'bad' ? ' bad' : '') : ''; return `<button class="ychip${cls}" data-act="openHabit" data-h="${h.id}">${esc(h.icon)} ${esc(h.name)}</button>`; }).join('')}</div>` : ''}
      ${paths.length ? `<div class="lbl" style="margin-top:12px">Lessons</div><div class="chips">${paths.map(p => `<button class="chip" data-act="growPath" data-area="${p.id}">${A.glyph(p.icon)} ${esc(p.title)}</button>`).join('')}</div>` : ''}
    </div>`;
  }
  function reviewsCard() {
    const rs = (A.S.reviews || []).slice(-6).reverse();
    if (!rs.length) return '';
    return `<div class="card list-card"><div class="lbl" style="padding-top:4px">Past weekly reviews</div>${rs.map(r => `<div class="hrow"><span class="grow"><b>Week of ${esc(fmtDate(r.ws))}</b><small>${r.good} of ${r.total} habits on target${r.focus ? ` · focus: ${esc(r.focus)}` : ''}</small></span></div>`).join('')}</div>`;
  }
  function lifeHTML() {
    const l = L(), back = '<button class="back" data-act="tab" data-tab="habits">‹ Habits</button>';
    if (!hasPlan()) {
      return `${back}<div class="hdr"><div><div class="eyebrow">Where I want to be</div><h1>Your life plan</h1></div></div>
        <div class="card"><p>Picture your life a year from now, back on track. This takes about 10 minutes:</p>
        <ul class="checks"><li>Rate six areas of your life as they are today</li><li>Pick one to three to focus on first</li><li>Describe where you want to be, and set a goal with small steps</li></ul>
        <p class="muted small">Your weekly review checks in on your goals every Sunday. You can change anything later.</p></div>
        <button class="primary block" data-act="lifeStart">Start my life plan</button>`;
    }
    const now = latest(), start = first();
    const order = [...LIFE.filter(a => l.focus.includes(a.id)), ...LIFE.filter(a => !l.focus.includes(a.id))];
    const wf = l.weekFocus && l.weekFocus.text && daysBetween(dayKey(l.weekFocus.t), today()) <= 8 ? l.weekFocus.text : '';
    return `${back}<div class="hdr"><div><div class="eyebrow">Where I want to be</div><h1>Your life plan</h1></div></div>
      <div class="card center">${wheelSVG(now, start)}
        <div class="legend" style="justify-content:center"><span><i style="background:var(--accent)"></i>Now · ${esc(fmtDate(dayKey(now.t)))}</span>${start !== now ? `<span><i style="background:transparent;border:2px dashed var(--muted)"></i>When you started</span>` : ''}</div>
        <div class="row-btns"><button class="ghost sm" data-act="lifeRate">Rate again</button><button class="ghost sm" data-act="lifeFocus">Change focus</button></div></div>
      ${wf ? `<div class="card practice"><div class="lbl">This week's focus</div><p style="margin:0">${esc(wf)}</p></div>` : ''}
      ${A.values ? A.values.lifeCard() : ''}
      ${order.map(areaCard).join('')}
      ${reviewsCard()}
      <button class="primary block" data-act="reviewStart">${A.glyph('🗓️')} Do a weekly review</button>
      <p class="muted small center" style="margin:16px 8px">Ratings are just your own sense of how each area feels. There are no right answers, and they're meant to change.</p>`;
  }

  /* ---------- life plan modals ---------- */
  function visionModal(id) {
    const a = AREA[id], l = L();
    modal(`<h2>${A.glyph(a.icon)} ${esc(a.name)}</h2><p class="muted small">A year from now, with things back on track, what does good look like? Write it as if it's already true.</p>
      <textarea id="lv-text" rows="4" placeholder="${esc(a.vision)}">${esc(l.vision[id] || '')}</textarea>
      <div class="setup-nav"><button class="ghost" data-act="closeModal">Cancel</button><button class="primary" id="lv-ok">Save</button></div>`);
    $('#lv-ok').onclick = () => { l.vision[id] = $('#lv-text').value.trim(); A.save(); closeModal(); A.render(); };
  }
  function goalModal(area, id) {
    const l = L();
    const g = id ? l.goals.find(x => x.id === id) : { id: uid(), area, text: '', by: addDays(today(), 365), why: '', steps: [], done: false };
    if (!g) return;
    const a = AREA[g.area] || LIFE[0];
    const steps = (g.steps || []).map(x => Object.assign({}, x));
    while (steps.length < 3) steps.push({ text: '', done: false });
    const stepsHTML = () => steps.map((x, i) => `<div class="gstep"><button class="chk${x.done ? ' on' : ''}" data-gi="${i}" aria-label="Step done">✓</button><input data-gs="${i}" value="${esc(x.text)}" placeholder="${i === 0 ? 'A first small step' : 'Next step'}"></div>`).join('');
    modal(`<h2>${A.glyph(a.icon)} ${id ? 'Your goal' : 'New goal'}</h2>
      <label class="fld"><span>In a year, I want to…</span><textarea id="g-text" rows="2" placeholder="${esc(a.goal)}">${esc(g.text)}</textarea></label>
      <label class="fld"><span>Why it matters to me</span><input id="g-why" value="${esc(g.why || '')}" placeholder="For my kids, for my health…"></label>
      ${A.values ? A.values.selectHTML(g.value || '', 'g-val') : ''}
      <label class="fld"><span>By</span><input id="g-by" type="date" value="${esc(g.by || '')}"></label>
      <div class="lbl">Steps to get there</div><p class="muted small" style="margin-top:0">Break it into three to six smaller steps. Tap ✓ when one is done.</p>
      <div id="g-steps">${stepsHTML()}</div><button class="ghost sm" id="g-add">+ Add a step</button>
      ${id ? `<div class="fld"><span>Status</span><div class="seg" id="g-done"><button class="${g.done ? '' : 'on'}" data-d="0">Working on it</button><button class="${g.done ? 'on' : ''}" data-d="1">Achieved</button></div></div>` : ''}
      <div class="setup-nav">${id ? '<button class="ghost danger" id="g-del">Delete</button>' : '<button class="ghost" data-act="closeModal">Cancel</button>'}<button class="primary" id="g-ok">Save</button></div>`);
    let done = !!g.done;
    const box = $('#g-steps');
    box.oninput = e => { const i = e.target.dataset.gs; if (i != null) steps[+i].text = e.target.value; };
    box.onclick = e => { const b = e.target.closest('[data-gi]'); if (!b) return; const s = steps[+b.dataset.gi]; s.done = !s.done; b.classList.toggle('on', s.done); };
    $('#g-add').onclick = () => { if (steps.length >= 8) return toast('Eight steps is plenty'); steps.push({ text: '', done: false }); box.innerHTML = stepsHTML(); const ins = $$('#g-steps input'); ins[ins.length - 1].focus(); };
    const seg = $('#g-done');
    if (seg) seg.onclick = e => { const b = e.target.closest('[data-d]'); if (!b) return; done = b.dataset.d === '1'; $$('#g-done button').forEach(x => x.classList.toggle('on', x === b)); };
    $('#g-ok').onclick = () => {
      const text = $('#g-text').value.trim();
      if (!text) return toast('Write your goal first');
      Object.assign(g, { text, why: $('#g-why').value.trim(), by: $('#g-by').value, steps: steps.filter(x => x.text.trim()).map(x => ({ text: x.text.trim(), done: !!x.done })), done });
      const gv = $('#g-val');
      if (gv && (gv.value || g.value)) g.value = gv.value;
      if (!id) l.goals.push(g);
      A.save(); closeModal(); A.render();
      toast(done && id ? 'Goal achieved. That is a big deal.' : 'Goal saved');
    };
    const del = $('#g-del');
    if (del) del.onclick = () => confirmModal('Delete this goal?', '<p>It will be removed from your life plan.</p>', 'Delete', () => { l.goals = l.goals.filter(x => x !== g); A.save(); A.render(); }, true);
  }
  function rateModal() {
    const now = latest();
    modal(`<h2>How is each area right now?</h2><p class="muted small">1 means struggling, 10 means great. Go with your gut.</p>${rateRows(now ? now.r : {})}
      <div class="setup-nav"><button class="ghost" data-act="closeModal">Cancel</button><button class="primary" id="rt-ok">Save</button></div>`);
    $('#rt-ok').onclick = () => { L().ratings.push({ t: Date.now(), r: readRates() }); A.save(); closeModal(); A.render(); toast('Ratings saved'); };
  }
  function focusModal() {
    const l = L(), sel = l.focus.slice();
    const chips = () => LIFE.map(a => `<button class="chip${sel.includes(a.id) ? ' on' : ''}" data-f="${a.id}">${A.glyph(a.icon)} ${esc(a.name)}</button>`).join('');
    modal(`<h2>What to focus on</h2><p class="muted small">Pick one to three areas. Changing everything at once is the most common way people stall.</p>
      <div class="chips" id="lf-chips">${chips()}</div>
      <div class="setup-nav"><button class="ghost" data-act="closeModal">Cancel</button><button class="primary" id="lf-ok">Save</button></div>`);
    $('#lf-chips').onclick = e => { const b = e.target.closest('[data-f]'); if (!b) return; const i = sel.indexOf(b.dataset.f); if (i >= 0) sel.splice(i, 1); else { if (sel.length >= 3) return toast('Pick up to three'); sel.push(b.dataset.f); } $('#lf-chips').innerHTML = chips(); };
    $('#lf-ok').onclick = () => { if (!sel.length) return toast('Pick at least one area'); l.focus = sel; A.save(); closeModal(); A.render(); };
  }

  /* ---------- life plan setup ---------- */
  let wiz = null;
  function wizSteps() { return ['intro', 'rate', 'focus', ...wiz.focus.map(f => 'area:' + f), 'done']; }
  function wizHTML() {
    if (!wiz) return lifeHTML();
    const steps = wizSteps(), id = steps[wiz.step];
    const dots = `<div class="dots">${steps.map((_, i) => `<i class="${i === wiz.step ? 'on' : ''}"></i>`).join('')}</div>`;
    const nav = label => `<div class="setup-nav"><button class="ghost" data-act="${wiz.step ? 'wizBack' : 'wizExit'}">${wiz.step ? 'Back' : 'Cancel'}</button><button class="primary" data-act="wizNext">${label || 'Next'}</button></div>`;
    if (id === 'intro') {
      return `${dots}<h1>Where do you want to be?</h1>
        <div class="card"><p>Close your eyes for a moment and picture your life a year from now, with things back on track.</p>
        <p>How do your mornings feel? What have you stopped doing? Who's around you? What are you proud of?</p>
        <p class="muted small">Next you'll rate six areas of your life today, pick where to start, and turn the picture into a goal with small steps.</p></div>${nav("Let's go")}`;
    }
    if (id === 'rate') return `${dots}<h1>How is each area today?</h1><p class="muted">1 means struggling, 10 means great. Go with your gut. This is just your starting point.</p><div class="card">${rateRows(wiz.ratings)}</div>${nav()}`;
    if (id === 'focus') {
      const low = LIFE.slice().sort((a, b) => (wiz.ratings[a.id] || 5) - (wiz.ratings[b.id] || 5)).slice(0, 2).map(a => a.name.toLowerCase());
      return `${dots}<h1>Where do you want to start?</h1><p class="muted">Pick one to three areas. Your lowest right now: ${esc(low.join(' and '))}. Start where a change would make the biggest difference to you.</p>
        <div class="chips">${LIFE.map(a => `<button class="chip${wiz.focus.includes(a.id) ? ' on' : ''}" data-act="wizFocus" data-f="${a.id}">${A.glyph(a.icon)} ${esc(a.name)} · ${wiz.ratings[a.id] || 5}</button>`).join('')}</div>${nav()}`;
    }
    if (id.startsWith('area:')) {
      const a = AREA[id.slice(5)], d = wiz.areas[a.id] || (wiz.areas[a.id] = { vision: L().vision[a.id] || '', goal: '', why: '', steps: ['', '', ''] });
      return `${dots}<h1>${A.glyph(a.icon)} ${esc(a.name)}</h1><p class="muted">${esc(a.hint)}</p>
        <div class="card"><label class="fld"><span>A year from now, this is what good looks like</span><textarea rows="3" data-wz="vision" data-a="${a.id}" placeholder="${esc(a.vision)}">${esc(d.vision)}</textarea></label>
        <label class="fld"><span>One goal for the year</span><input data-wz="goal" data-a="${a.id}" value="${esc(d.goal)}" placeholder="${esc(a.goal)}"></label>
        <label class="fld"><span>Why it matters to me</span><input data-wz="why" data-a="${a.id}" value="${esc(d.why)}"></label>
        <div class="lbl">First steps</div>${d.steps.map((s, i) => `<input style="margin-bottom:8px" data-wz="step" data-i="${i}" data-a="${a.id}" value="${esc(s)}" placeholder="${i === 0 ? 'Something you could do this week' : 'Then…'}">`).join('')}</div>${nav()}`;
    }
    const goals = wiz.focus.map(f => wiz.areas[f]).filter(d => d && d.goal.trim()).length;
    return `${dots}<h1>Your plan is ready</h1><div class="card center">${wheelSVG({ r: wiz.ratings }, null)}</div>
      <div class="card"><p>You're focusing on <b>${esc(wiz.focus.map(f => AREA[f].name).join(', '))}</b> with ${plural(goals, 'goal')}.</p>
      <p class="small muted">Every Sunday, the weekly review shows how your habits went, suggests changes, and checks in on these goals. You can add goals for the other areas any time.</p></div>${nav('Save my plan')}`;
  }
  document.addEventListener('input', e => {
    const el = e.target, k = el.dataset && el.dataset.wz;
    if (!k || !wiz) return;
    const d = wiz.areas[el.dataset.a];
    if (!d) return;
    if (k === 'step') d.steps[+el.dataset.i] = el.value; else d[k] = el.value;
  });
  function finishWiz() {
    const l = L();
    l.ratings.push({ t: Date.now(), r: Object.assign({}, wiz.ratings) });
    l.focus = wiz.focus.slice();
    wiz.focus.forEach(f => {
      const d = wiz.areas[f];
      if (!d) return;
      if (d.vision.trim()) l.vision[f] = d.vision.trim();
      if (d.goal.trim()) l.goals.push({ id: uid(), area: f, text: d.goal.trim(), why: d.why.trim(), by: addDays(today(), 365), steps: d.steps.map(s => s.trim()).filter(Boolean).map(text => ({ text, done: false })), done: false });
    });
    l.prompted = true;
    wiz = null;
    A.save(); A.go('life'); toast('Your life plan is saved');
  }

  /* ---------- weekly review ---------- */
  let rv = null;
  const RV_STEPS = ['score', 'reflect', 'adjust', 'life', 'next', 'done'];
  const dot = s => `<span class="sdot ${s || 'none'}"></span>`;
  function weekNumbers(ws) {
    const S = A.S, we = addDays(ws, 6);
    const inWeek = t => { const k = dayKey(t); return k >= ws && k <= we; };
    const habits = A.active().map(h => ({ h, s: A.weekSummary(h, ws) })).filter(x => x.s);
    return {
      habits,
      good: habits.filter(x => x.s.status === 'good').length,
      wins: (S.wins || []).filter(w => inWeek(w.t)).length,
      lessons: Object.values((S.grow && S.grow.done) || {}).filter(inWeek).length
    };
  }
  function reportText(ws, n) {
    const lines = [`Stepwise weekly review — week of ${fmtDate(ws)}`];
    n.habits.forEach(({ h, s }) => lines.push(`${s.status === 'good' ? '✅' : s.status === 'bad' ? '❌' : '➖'} ${h.icon} ${h.name}: ${s.text}`));
    lines.push(`Urges beaten: ${n.wins}${n.lessons ? ` · Lessons done: ${n.lessons}` : ''}`);
    if (A.active('cut').length || A.active('spend').length) lines.push(`Money saved so far: ${money(A.totalSaved())}`);
    if (rv && rv.focus.trim()) lines.push(`My focus next week: ${rv.focus.trim()}`);
    return lines.join('\n');
  }
  function reviewHTML() {
    if (!rv) return lifeHTML();
    const ws = rv.ws, n = rv.n, id = RV_STEPS[rv.step], S = A.S;
    const dots = `<div class="dots">${RV_STEPS.map((_, i) => `<i class="${i === rv.step ? 'on' : ''}"></i>`).join('')}</div>`;
    const nav = label => `<div class="setup-nav"><button class="ghost" data-act="${rv.step ? 'rvBack' : 'rvExit'}">${rv.step ? 'Back' : 'Close'}</button><button class="primary" data-act="rvNext">${label || 'Next'}</button></div>`;
    const head = `<div class="eyebrow">Weekly review · week of ${esc(fmtDate(ws))}</div>`;
    if (id === 'score') {
      return `${dots}${head}<h1>Your week</h1>
        <div class="tiles3"><div class="tile"><div class="tv">${n.good}<span class="muted" style="font-size:15px">/${n.habits.length}</span></div><div class="tl">habits on target</div></div>
        <div class="tile"><div class="tv">${n.wins}</div><div class="tl">urges beaten</div></div><div class="tile"><div class="tv">${n.lessons}</div><div class="tl">lessons done</div></div></div>
        <div class="card list-card">${n.habits.length ? n.habits.map(({ h, s }) => `<button class="hrow" data-act="openHabit" data-h="${h.id}">${dot(s.status)}${A.ico(h.icon)}<span class="grow"><b>${esc(h.name)}</b><small>${esc(s.text)}</small></span></button>`).join('') : '<p class="muted small">No habits to score yet this week.</p>'}</div>
        ${A.planner ? A.planner.reviewCard(ws) : ''}
        ${A.active('cut').length || A.active('spend').length ? `<p class="center small">Money saved so far: <b class="okc">${money(A.totalSaved())}</b></p>` : ''}
        <p class="muted small center">Progress, not perfection. A mixed week you learn from still counts.</p>${nav()}`;
    }
    if (id === 'reflect') {
      return `${dots}${head}<h1>Look back</h1><div class="card">
        <label class="fld"><span>What went well this week? Name at least one thing.</span><textarea rows="3" data-rv="well" placeholder="I kept my clock-out time three days…">${esc(rv.well)}</textarea></label>
        <label class="fld"><span>What got in the way?</span><textarea rows="3" data-rv="hard" placeholder="Late nights, a stressful Thursday…">${esc(rv.hard)}</textarea></label></div>${nav()}`;
    }
    if (id === 'adjust') {
      // Habits in a week plan get the plan's own suggestions instead (planner.js), so their goals keep matching it.
      if (!rv.sug) rv.sug = A.active().filter(h => !(A.planner && A.planner.owns(h))).map(h => A.suggestFor(h, ws)).filter(Boolean);
      const sug = rv.sug, plSug = A.planner ? A.planner.reviewSugg(ws) : '';
      return `${dots}${head}<h1>Adjust your plan</h1>
        ${sug.length ? sug.map(x => { const done = rv.applied.includes(x.h); return `<div class="card sugg ${x.tone}"><p style="margin-top:0">${esc(x.text)}</p>
          ${done ? '<span class="chip-s accent">Done ✓</span>' : x.value != null ? `<button class="primary sm" data-act="rvApply" data-h="${x.h}" data-v="${x.value}">${esc(x.label)}</button>` : x.tool ? `<button class="ghost sm" data-act="growTool" data-tool="${x.tool}" data-from="grow">${esc(x.label)}</button>` : `<button class="ghost sm" data-act="openHabit" data-h="${x.h}">${esc(x.label)}</button>`}</div>`; }).join('')
          : plSug ? '' : '<div class="card"><p style="margin:0">Nothing needs changing. Your goals look the right size. Keep going.</p></div>'}
        ${plSug}
        <p class="muted small">Goals should feel doable on a bad day and still a little bit of a stretch on a good one.</p>${nav()}`;
    }
    if (id === 'life') {
      if (!hasPlan()) {
        return `${dots}${head}<h1>Where you're headed</h1><div class="card"><p style="margin-top:0">You don't have a life plan yet. It turns "get my life back on track" into a few clear goals your weekly review can check in on.</p>
          <button class="ghost sm" data-act="lifeStartFromReview">Make one after this review</button></div>${nav()}`;
      }
      const l = L(), goals = l.goals.filter(g => !g.done);
      return `${dots}${head}<h1>Where you're headed</h1>
        <div class="card"><div class="lbl">How does each area feel now?</div>${rateRows(rv.ratings)}</div>
        ${goals.length ? `<div class="card"><div class="lbl">Goal steps · tap any you finished</div>${goals.map(g => `<div class="rvgoal"><b>${AREA[g.area] ? A.glyph(AREA[g.area].icon) : ''} ${esc(g.text)}</b>${(g.steps || []).map((s, i) => `<button class="rvstep${s.done ? ' on' : ''}" data-act="rvStep" data-g="${g.id}" data-i="${i}"><span class="ck">${s.done ? '✓' : ''}</span>${esc(s.text)}</button>`).join('') || '<p class="muted small">No steps yet. Add some from your life plan.</p>'}</div>`).join('')}</div>` : ''}
        ${nav()}`;
    }
    if (id === 'next') {
      const l = L(), fg = l.goals.filter(g => !g.done && l.focus.includes(g.area));
      const ideas = fg.map(g => (g.steps || []).find(s => !s.done)).filter(Boolean).map(s => s.text).slice(0, 3);
      const mf = A.reviews ? A.reviews.monthFocus() : '';
      return `${dots}${head}<h1>Next week</h1>${mf ? `<div class="card focuscard"><div class="lbl">This month's focus</div><p style="margin:0">${esc(mf)}</p></div>` : ''}<div class="card">
        <label class="fld"><span>Your one focus for next week</span><input data-rv="focus" value="${esc(rv.focus)}" placeholder="${esc(ideas[0] || 'Walk every day after lunch')}"></label>
        ${ideas.length ? `<p class="muted small">Ideas from your goals:</p><div class="chips">${ideas.map(t => `<button class="chip" data-act="rvIdea" data-t="${esc(t)}">${esc(t)}</button>`).join('')}</div>` : ''}
        <label class="fld" style="margin-top:14px"><span>What will you do differently?</span><textarea rows="2" data-rv="change" placeholder="Prep lunches on Sunday so I'm not ordering out">${esc(rv.change)}</textarea></label></div>${nav('Finish review')}`;
    }
    const partner = S.partnerPhone ? `<a class="primary block center" style="text-decoration:none" href="${esc(A.smsLink(S.partnerPhone, reportText(ws, n)))}">💬 Text my week to ${esc(S.partnerName || 'my partner')}</a>` : '';
    return `<div class="empty" style="padding:24px 10px 8px">${A.ico('🎉', 'xl')}<h2>Review done</h2><p class="muted">${esc(rv.saved || 'Saved.')}</p></div>
      ${rv.focus.trim() ? `<div class="card practice"><div class="lbl">Your focus next week</div><p style="margin:0">${esc(rv.focus.trim())}</p></div>` : ''}
      ${partner}<button class="ghost block" style="margin-top:8px" data-act="rvShare">Share my week…</button>
      <button class="ghost block" style="margin-top:8px" data-act="rvExit">Done</button>`;
  }
  document.addEventListener('input', e => { const k = e.target.dataset && e.target.dataset.rv; if (k && rv) { rv[k] = e.target.value; rvSave(); } });
  // An unfinished review is kept, so leaving or closing the app doesn't lose the answers (journal.js).
  const RV_KEEP = ['well', 'hard', 'focus', 'change', 'ratings', 'applied'];
  const rvText = () => JSON.stringify(RV_KEEP.map(k => rv[k]));
  function rvSave() {
    if (!rv || !A.journal || rv.finished) return;
    A.journal.keep('weekly', rvText() === rv.blank ? null : Object.assign({ ws: rv.ws, step: rv.step }, ...RV_KEEP.map(k => ({ [k]: rv[k] }))));
  }
  const rvKept = () => { const d = A.journal && A.journal.kept('weekly'); return d && d.ws === reviewWeek() ? d : null; };
  function startReview() {
    if (rvKept() && A.journal.isLocked()) return A.journal.unlocked(startReview); // the answers are as private as the journal
    const ws = reviewWeek(), now = latest();
    rv = { step: 0, ws, n: weekNumbers(ws), well: '', hard: '', focus: '', change: '', applied: [], ratings: Object.assign({}, now ? now.r : {}), saved: '' };
    rv.blank = rvText();
    const d = rvKept();
    if (d) { RV_KEEP.forEach(k => { if (typeof d[k] === typeof rv[k] && d[k]) rv[k] = JSON.parse(JSON.stringify(d[k])); }); rv.step = Math.max(0, Math.min(RV_STEPS.length - 2, Number(d.step) || 0)); }
    A.go('review');
  }
  function finishReview() {
    const S = A.S, l = L(), ws = rv.ws, n = weekNumbers(ws);
    rv.n = n;
    rv.finished = true;
    if (A.journal) A.journal.keep('weekly', null);
    if (hasPlan()) {
      const prev = latest(), changed = !prev || LIFE.some(a => prev.r[a.id] !== rv.ratings[a.id]);
      if (changed) l.ratings.push({ t: Date.now(), r: Object.assign({}, rv.ratings) });
    }
    if (rv.focus.trim()) l.weekFocus = { text: rv.focus.trim(), t: Date.now() };
    S.reviews = (S.reviews || []).filter(r => r.ws !== ws);
    S.reviews.push({ ws, t: Date.now(), good: n.good, total: n.habits.length, wins: n.wins, focus: rv.focus.trim() });
    A.save();
    const answers = [{ q: 'Scorecard', a: n.habits.map(({ h, s }) => `${h.name}: ${s.text}`).join('; ') || 'No habits scored' }];
    if (rv.well.trim()) answers.push({ q: 'What went well', a: rv.well.trim() });
    if (rv.hard.trim()) answers.push({ q: 'What got in the way', a: rv.hard.trim() });
    if (rv.focus.trim()) answers.push({ q: 'Focus for next week', a: rv.focus.trim() });
    if (rv.change.trim()) answers.push({ q: 'What I will do differently', a: rv.change.trim() });
    const run = rv, done = () => { run.step = RV_STEPS.length - 1; if (rv === run && A.view === 'review') { A.render(); window.scrollTo(0, 0); } };
    if (A.journal) A.journal.add({ kind: 'tool', title: 'Weekly review', ref: 'weekly-review', answers }, run).then(() => { run.saved = 'Saved to your journal.'; done(); });
    else { rv.saved = 'Saved.'; done(); }
  }

  /* ---------- registration ---------- */
  A.addView('life', lifeHTML, 'habits');
  A.addView('lifeSetup', wizHTML, 'habits');
  A.addView('review', reviewHTML, 'habits');
  A.addActs({
    lifeStart: () => startLife(),
    lifeStartFromReview: () => { L().wantPlan = true; A.save(); toast("Got it. You'll see it when you finish."); },
    wizNext: () => {
      const id = wizSteps()[wiz.step];
      if (id === 'rate') wiz.ratings = readRates();
      if (id === 'focus' && !wiz.focus.length) return toast('Pick at least one area');
      if (id === 'done') return finishWiz();
      wiz.step++; A.render(); window.scrollTo(0, 0);
    },
    wizBack: () => { if (wizSteps()[wiz.step] === 'rate') wiz.ratings = readRates(); wiz.step = Math.max(0, wiz.step - 1); A.render(); window.scrollTo(0, 0); },
    wizExit: () => { wiz = null; A.go(hasPlan() ? 'life' : 'habits'); },
    wizFocus: el => { const f = el.dataset.f, i = wiz.focus.indexOf(f); if (i >= 0) wiz.focus.splice(i, 1); else { if (wiz.focus.length >= 3) return toast('Pick up to three'); wiz.focus.push(f); } A.render(); },
    lifeVision: el => visionModal(el.dataset.a),
    lifeGoalNew: el => goalModal(el.dataset.a, null),
    lifeGoalOpen: el => { const g = L().goals.find(x => x.id === el.dataset.id); if (g) goalModal(g.area, g.id); },
    lifeRate: () => rateModal(),
    lifeFocus: () => focusModal(),
    lifeDismiss: () => { L().prompted = true; A.save(); A.render(); },
    reviewStart: () => startReview(),
    rvNext: () => {
      if (RV_STEPS[rv.step] === 'life' && hasPlan()) rv.ratings = readRates();
      if (RV_STEPS[rv.step] === 'next') return finishReview();
      rv.step++; rvSave(); A.render(); window.scrollTo(0, 0);
    },
    rvBack: () => { if (RV_STEPS[rv.step] === 'life' && hasPlan()) rv.ratings = readRates(); rv.step = Math.max(0, rv.step - 1); rvSave(); A.render(); window.scrollTo(0, 0); },
    rvExit: () => {
      const wantPlan = L().wantPlan && !hasPlan();
      rv = null;
      if (wantPlan) { L().wantPlan = false; A.save(); startLife(); return; }
      A.go('today');
    },
    rvApply: el => {
      A.setGoal(el.dataset.h, +el.dataset.v);
      rv.applied.push(el.dataset.h); rvSave();
      const h = A.H(el.dataset.h);
      toast(h ? `${h.name} goal updated. It starts today.` : 'Goal updated');
      A.render();
    },
    rvStep: el => {
      const g = L().goals.find(x => x.id === el.dataset.g), s = g && g.steps[+el.dataset.i];
      if (!s) return;
      if (RV_STEPS[rv.step] === 'life') rv.ratings = readRates();
      s.done = !s.done; A.save(); A.render();
    },
    rvIdea: el => { rv.focus = el.dataset.t; rvSave(); A.render(); },
    rvShare: async () => {
      const text = reportText(rv.ws, rv.n);
      if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
      try { await navigator.clipboard.writeText(text); toast('Copied. Paste it anywhere'); } catch (e) { modal(`<h2>Your week</h2><textarea rows="10" readonly>${esc(text)}</textarea><div class="setup-nav"><button class="primary" data-act="closeModal">Done</button></div>`); }
    }
  });
  function startLife() {
    const now = latest();
    wiz = { step: 0, ratings: Object.assign({}, now ? now.r : {}), focus: L().focus.slice(), areas: {} };
    LIFE.forEach(a => { if (wiz.ratings[a.id] == null) wiz.ratings[a.id] = 5; });
    A.go('lifeSetup');
  }

  /* habit pages: pick the life area */
  A.addHabitCard(h => `<div class="card"><label class="fld" style="margin:0"><span>Life area</span><select data-hb="area" data-h="${h.id}">
    <option value="none"${areaOf(h) ? '' : ' selected'}>None</option>${LIFE.map(a => `<option value="${a.id}"${areaOf(h) === a.id ? ' selected' : ''}>${a.icon} ${esc(a.name)}</option>`).join('')}</select></label></div>`);

  /* Habits tab: life plan and weekly review */
  A.addHabitsTop(() => {
    const l = L(), ws = reviewWeek();
    const goals = l.goals.filter(g => !g.done).length;
    const sub = hasPlan() ? `${plural(goals, 'goal')} · focus: ${l.focus.map(f => AREA[f] ? AREA[f].name : '').filter(Boolean).join(', ') || 'none yet'}` : 'Turn "get my life back on track" into a plan';
    // Rows in the list at the top of Habits
    return `<button class="hrow" data-act="tab" data-tab="life">${A.ico('🧭')}<span class="grow"><b>Where I want to be</b><small>${esc(sub)}</small></span><span class="chev" aria-hidden="true">›</span></button>
      <button class="hrow" data-act="reviewStart">${A.ico('🗓️')}<span class="grow"><b>Weekly review</b><small>${rvKept() ? 'Not finished yet. Your answers are kept.' : reviewDone(ws) ? 'Done this week ✓' : 'About 5 minutes, best on Sundays'}</small></span><span class="chev" aria-hidden="true">›</span></button>`;
  });

  /* Today: review nudge, weekly focus, and a one-time life plan invite */
  A.addTodayCard(() => {
    const S = A.S, l = L(), ws = reviewWeek(), dow = dowNow();
    let out = '';
    const existed = A.active().some(h => h.created <= addDays(ws, 4));
    if (existed && !reviewDone(ws) && (dow === 0 || dow === 1 || dow === 2)) {
      out += `<div class="card practice"><div class="lbl">Weekly review</div><p style="margin:0 0 10px">${dow === 0 ? 'It\'s Sunday. ' : ''}Take 5 minutes to look back at the week and set up the next one.</p><button class="primary sm" data-act="reviewStart">Start review</button></div>`;
    }
    const wf = l.weekFocus && l.weekFocus.text && daysBetween(dayKey(l.weekFocus.t), today()) <= 8 ? l.weekFocus.text : '';
    if (wf) out += `<div class="card focuscard"><div class="lbl">This week's focus</div><p style="margin:0">${esc(wf)}</p></div>`;
    else if (!hasPlan() && !l.prompted && S.grow && S.grow.seen && A.active().length) {
      out += `<div class="card news"><div class="lbl">New</div><h2>Where do you want to be?</h2><p class="small">Make a one-year life plan: rate six areas of your life, pick where to start, and set goals with small steps. Your weekly review checks in on them.</p>
        <div class="row-btns" style="justify-content:flex-start"><button class="primary sm" data-act="lifeStart">Make my plan</button><button class="ghost sm" data-act="lifeDismiss">Later</button></div></div>`;
    }
    return out;
  });

  A.life = {
    areas: LIFE, areaOf,
    // Shared with the quarterly review (reviews.js).
    rateRows, readRates, wheel: wheelSVG, ratings: () => L().ratings, goals: () => L().goals, focus: () => L().focus, hasPlan,
    addRating(r) { const prev = latest(); if (!prev || LIFE.some(a => prev.r[a.id] !== r[a.id])) L().ratings.push({ t: Date.now(), r: Object.assign({}, r) }); },
    setFocus(list) { L().focus = list.filter(id => AREA[id]).slice(0, 3); }
  };
})();
