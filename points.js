/* Stepwise points: good habits and kept limits earn points, and points buy rewards you choose. Never vapes or drinks.
   Saved in S.points:
     start    the day points began; days before it earn nothing
     days     { day: { 'g:habit id': [points, what was logged, goal], 'v:…': …, 'd:…': … } } g good habit, v vaping,
              d drinking. A deleted habit's keys get a ~ so the same habit added again starts its own.
              Kept per day, so archiving or deleting a habit, or changing its goal, takes nothing away. Only a changed
              log changes its own day, and only in the last 35 days.
     zone     day start and time zone, seen: the last day looked at. When the zone changes, late logs can land on
              another day; nobody corrected anything, so days already counted keep their points.
     gift     points written off when a correction left fewer earned than spent, so new ones show at once
     rewards  [{ id, name, size }]   got  [{ id, t, name, cost }]
   Good habits count at once, up to 40 a day. Vaping and drinking count when the day is over. */
'use strict';
(function () {
  const A = window.Stepwise;
  if (!A || !A.addTodayTop) return;
  const { esc, toast, modal, closeModal, confirmModal, today, addDays, plural, fmtDate, dayKey, uid, calc: C } = A;
  const $ = s => document.querySelector(s);
  const GOAL = 10, MORE = 5, CAP = 40, KEPT = 10, CAUGHT = 5, BACK = 35;
  const SIZES = [['small', 'Small', 100, 'A movie night'], ['medium', 'Medium', 500, 'A new game'], ['big', 'Big', 2000, 'New headphones']];
  const sizeOf = r => SIZES.find(s => s[0] === r.size) || SIZES[0];
  const NOT = /\b(vap(e|es|ing|ori[sz]ers?)|elf ?bars?|zyns?|champagne|prosecco|white claws?|hard seltzers?|gin(?! rummy)|bourbon|scotch|brandy|margaritas?|martinis?|mojitos?|lagers?|ipas?|happy hour|pub crawl|puffs?|juuls?|nicotine|cigs?|cigars?|cigarettes?|smokes?|smoking|alcohol|booze|beers?|wines?|liquor|vodka|whiske?y|tequila|rum(?! (cake|raisin))|cocktails?|drinks|drinking|a drink)\b/i;
  const allowed = name => !NOT.test(String(name).replace(/\b\w+[- ]free\b/gi, ''));

  /* ---------- saved data ---------- */
  const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
  const isDay = k => /^\d{4}-\d{2}-\d{2}$/.test(k);
  const P = () => (isObj(A.S.points) ? A.S.points : {});
  const rewards = () => (Array.isArray(P().rewards) ? P().rewards.filter(r => isObj(r) && r.id && r.name) : []);
  const got = () => (Array.isArray(P().got) ? P().got.filter(g => isObj(g) && g.cost > 0) : []);
  function ensure() {
    if (!isObj(A.S.points)) A.S.points = {};
    const p = A.S.points;
    if (!isDay(p.start)) p.start = today();
    if (!isObj(p.days)) p.days = {};
    p.rewards = rewards(); p.got = got();
    return p;
  }

  /* ---------- earning ---------- */
  // A week plan block that was moved to another day, but done on its first day after all.
  const early = (h, k, v) => v > 0 && !!A.planner && A.planner.blocks(A.weekStart(k)).some(b => b.h.id === h.id && b.moved && b.base === k && b.done && !(A.valOn(h, b.day) > 0));
  const isVape = h => h.kind === 'cut' && h.tpl === 'vape', isDrink = h => h.kind === 'cut' && h.tpl === 'drinks';
  const keyOf = h => `${h.kind === 'build' || h.kind === 'sleep' ? 'g' : isVape(h) ? 'v' : isDrink(h) ? 'd' : ''}:${h.id}`;
  // What one habit earned on one day: [points, what was logged, goal], or null when that day says nothing about it.
  // was: what the day had before. A goal raised since then doesn't make it harder to keep.
  function earn(h, k, was) {
    if (k < h.created || C.awayOn(h, k)) return null;
    if (h.kind === 'build') {
      const g = A.goalFor(h, k), v = A.valOn(h, k);
      if (!g) return null;
      const goal = was && was[2] > 0 ? Math.min(was[2], g.goal) : g.goal;
      const n = v >= goal || A.hitOn(h, k) || early(h, k, v) ? GOAL + (h.type !== 'check' && v >= goal * 1.5 ? MORE : 0) : 0;
      return [was && v > was[1] ? Math.max(n, was[0]) : n, v, goal];
    }
    if (h.kind === 'sleep') { const x = A.sleep && A.sleep.night(h, k); return x ? [x.ok ? GOAL : 0, `${x.bed || ''}|${x.wake || ''}`] : null; }
    if (!(isVape(h) || isDrink(h)) || k >= today() || h.phase === 'measure') return null;
    const d = C.cutDay(h, k), none = !!(isObj(h.none) && h.none[k]);
    if (d.L == null) return null;
    // While cutting down on vaping, an empty day could be a day you forgot to log.
    const known = d.c > 0 || none || isDrink(h) || d.L === 0;
    return [!known ? 0 : d.ok ? KEPT : d.caught ? CAUGHT : 0, d.c + (none ? 'n' : '')];
  }
  // Brings the last weeks up to date. Only a changed log can lower a day.
  function sync() {
    if (!A.S.setupDone) return;
    const p = P(), t = today(), fresh = !isDay(p.start) || !isObj(p.days);
    let changed = fresh;
    const o = fresh ? ensure() : p, zone = `${A.S.resetHour}|${Intl.DateTimeFormat().resolvedOptions().timeZone}`, moved = !!o.zone && o.zone !== zone, seen = isDay(o.seen) ? o.seen : '';
    if (o.start > t) { o.start = t; changed = true; } // the clock was ahead when points began
    if (o.zone !== zone || seen !== t) { o.zone = zone; o.seen = t; changed = true; }
    const from = o.start > addDays(t, 1 - BACK) ? o.start : addDays(t, 1 - BACK);
    const ids = new Set(A.S.habits.map(h => h.id));
    for (let k = from; k <= t; k = addDays(k, 1)) {
      const d = o.days[k];
      if (isObj(d)) Object.keys(d).forEach(id => {
        if (id.includes('~') || ids.has(id.slice(2))) return;
        let to = id + '~';
        while (d[to]) to += '~';
        d[to] = d[id]; delete d[id]; changed = true;
      });
    }
    A.S.habits.forEach(h => {
      const id = keyOf(h);
      if (id[0] === ':') return;
      for (let k = from; k <= t; k = addDays(k, 1)) {
        const day = isObj(o.days[k]) ? o.days[k] : null, was = day && Array.isArray(day[id]) ? day[id] : null, now = earn(h, k, was);
        if (!now) continue;
        const same = !!was && was[1] === now[1];
        let next = now;
        if (moved && k < seen && h.kind !== 'build') { if (was ? same : !now[0]) continue; next = [was ? was[0] : 0, now[1], 0, 1]; }
        else if (was ? same && (was[3] || now[0] <= was[0]) : !now[0]) continue;
        if (!day) o.days[k] = {};
        o.days[k][id] = next; changed = true;
      }
    });
    const short = spent() - earned() - (Number(o.gift) || 0);
    if (short > 0) { o.gift = (Number(o.gift) || 0) + short; changed = true; }
    if (changed) A.save();
  }
  function day(k) {
    const d = isObj(P().days) && isObj(P().days[k]) ? P().days[k] : {}, sum = { g: 0, v: 0, d: 0 };
    Object.entries(d).forEach(([id, x]) => { const n = Array.isArray(x) && x[0] > 0 ? Number(x[0]) : 0; if (id[0] === 'g') sum.g += n; else if (id[0] in sum) sum[id[0]] = Math.max(sum[id[0]], n); });
    return Math.min(CAP, sum.g) + sum.v + sum.d;
  }
  const earned = () => (isObj(P().days) ? Object.keys(P().days).filter(isDay).reduce((n, k) => n + day(k), 0) : 0);
  const spent = () => got().reduce((n, g) => n + g.cost, 0);
  const balance = () => Math.max(0, earned() + (Number(P().gift) || 0) - spent());
  const num = n => n.toLocaleString('en-US');

  /* ---------- the points screen ---------- */
  const entry = (h, k) => { const d = isObj(P().days) && P().days[k]; return isObj(d) && Array.isArray(d[keyOf(h)]) ? d[keyOf(h)] : null; };
  const amt = (h, n) => (h.type === 'min' ? `${n} min` : `${n} ${C.bUnit(h, n)}`);
  function todayRows() {
    const t = today(), row = (h, sub, n, on) => `<div class="hrow">${A.ico(h.icon)}<span class="grow"><b>${esc(h.name)}</b><small>${sub}</small></span><span class="tag${on ? ' good' : ''}">${on ? `+${n}` : n}</span></div>`;
    const good = [], cut = [], last = addDays(t, -1);
    let sum = 0, waiting = false;
    A.active('build').forEach(h => { const e = earn(h, t, entry(h, t)); if (e) sum += e[0]; });
    const full = sum >= CAP;
    A.active().forEach(h => {
      if (h.kind === 'build') {
        const g = A.goalFor(h, t), e = earn(h, t, entry(h, t));
        if (!g || !e) return;
        const top = Math.ceil(g.goal * 1.5), more = !full && h.type !== 'check' && e[0] < GOAL + MORE;
        if (full && !e[0]) return good.push(row(h, h.type === 'check' ? 'Just for you' : `Goal: ${esc(amt(h, g.goal))}, just for you`, 0, false));
        good.push(row(h, e[0] ? (more ? `Goal met. 5 more at ${esc(amt(h, top))}` : 'Goal met') : h.type === 'check' ? 'Do it today' : `Goal: ${esc(amt(h, g.goal))}, or 15 points at ${top}`, e[0] || GOAL, e[0] > 0));
      } else if (h.kind === 'sleep') { const e = earn(h, last), on = !!e && e[0] > 0; good.push(row(h, on ? 'Last night was on schedule' : 'Keep to your schedule tonight. Counts tomorrow', GOAL, on)); }
      else if ((isVape(h) || isDrink(h)) && h.phase === 'measure') waiting = true;
      else if ((isVape(h) || isDrink(h)) && h.phase !== 'measure') {
        const d = C.cutDay(h, t);
        if (d.L == null) return;
        const u = esc(C.uWord(h, d.L)), say = d.L === 0 ? (C.quitOn(h, t) ? 'None today' : 'Stay sober today') : `Stay within ${d.L} ${u}${d.line ? `, or 5 points if you stop by ${d.line}` : ''}`;
        cut.push(row(h, d.ok ? `${say}. Counts tomorrow` : d.caught ? `Stop by ${d.line}. Counts tomorrow` : 'Not today. Tomorrow is a new one', d.ok ? KEPT : d.caught ? CAUGHT : 0, false));
      }
    });
    return (full ? '<p class="small" style="margin:12px 0"><b>You\'ve reached today\'s 40 from good habits.</b> Anything more today is just for you.</p>' : '') + good.concat(cut).join('')
      + (waiting ? '<p class="muted small" style="margin:12px 0">Points for cutting down start when your limit does.</p>' : '') || '<p class="muted small" style="margin:12px 0">Add a habit to start earning.</p>';
  }
  function rewardRow(r, bal) {
    const cost = sizeOf(r)[2], can = bal >= cost;
    return `<div class="card"><div class="steprow"><div class="grow"><b>${esc(r.name)}</b><br><small class="muted">${num(cost)} points${can ? '' : ` · ${num(cost - bal)} to go`}</small></div><button class="link small" data-act="ptEdit" data-id="${esc(r.id)}" aria-label="Edit ${esc(r.name)}">Edit</button></div>
      <div class="bar" style="margin-top:10px"><i style="width:${(Math.min(1, bal / cost) * 100).toFixed(1)}%"></i></div>
      ${can ? `<button class="primary block" style="margin-top:12px" data-act="ptGet" data-id="${esc(r.id)}">Get it for ${num(cost)} points</button>` : ''}</div>`;
  }
  function viewHTML() {
    sync();
    const bal = balance(), list = rewards(), g = got().slice().sort((a, b) => b.t - a.t);
    return `<button class="back" data-act="tab" data-tab="today">‹ Today</button>
      <div class="phead">${A.ico('⭐', 'lg')}<div class="grow"><div class="eyebrow">${plural(day(today()), 'point')} earned today</div><h1>${num(bal)} ${bal === 1 ? 'point' : 'points'} to spend</h1></div></div>
      <div class="sec">Rewards</div>
      ${SIZES.map(([id, name, cost, eg]) => { const mine = list.filter(r => sizeOf(r)[0] === id); return mine.map(r => rewardRow(r, bal)).join('') + `<button class="ghost block" style="margin:8px 0" data-act="ptAdd" data-s="${id}">+ Add a ${name.toLowerCase()} reward · ${num(cost)} points${mine.length ? '' : `<br><small class="muted">For example: ${esc(id === 'big' && A.S.rewardName ? A.S.rewardName : eg.toLowerCase())}</small>`}</button>`; }).join('')}
      <div class="sec">Today</div><div class="card list-card">${todayRows()}</div>
      ${g.length ? `<div class="sec">Rewards you got</div><div class="card"><ul class="pv-list">${g.slice(0, 20).map(x => `<li><span>${esc(x.name)} <small class="muted">${esc(fmtDate(dayKey(x.t)))}</small></span><b>${num(x.cost)}</b></li>`).join('')}</ul></div>` : ''}
      <div class="card"><div class="lbl">How points work</div><p class="small">Meet a good habit's goal: <b>10</b>. Go half again past it: <b>5 more</b>. Good habits stop at 40 a day, so rest counts too.</p>
        <p class="small">Stay within your vape limit: <b>10</b>. Go over, but stop by the second line: <b>5</b>. A sober day, or a drinking day within your number: <b>10</b>. These count once the day is over. If you had no puffs, tap <b>None today</b> on the Vape card so the day counts.</p>
        <p class="small">Points never expire, and a bad day never takes any away. If you correct a log, that day's points follow it. They don't buy vapes or drinks.</p></div>`;
  }
  function rewardModal(r, size) {
    let s = r ? sizeOf(r)[0] : size;
    modal(`<h2>${r ? 'Change this reward' : 'Add a reward'}</h2><p class="muted small">Something you'd look forward to. Not a vape or a drink.</p>
      <label class="fld"><span>Reward</span><input id="pt-name" maxlength="60" autocomplete="off" value="${esc(r ? r.name : s === 'big' && !rewards().some(x => x.name === A.S.rewardName) ? A.S.rewardName || '' : '')}" placeholder="${esc(SIZES.find(x => x[0] === s)[3])}"></label>
      <div class="fld"><span>Size</span><div class="seg" id="pt-size">${SIZES.map(([id, n, c]) => `<button data-s="${id}" class="${id === s ? 'on' : ''}" aria-pressed="${id === s}">${n} · ${num(c)}</button>`).join('')}</div></div>
      <div class="setup-nav"><button class="ghost" data-act="closeModal">Cancel</button><button class="primary" id="pt-ok">Save</button></div>${r ? '<button class="link small center" id="pt-del" style="display:block;margin:12px auto 0">Remove this reward</button>' : ''}`);
    document.querySelectorAll('#pt-size button').forEach(b => { b.onclick = () => { s = b.dataset.s; document.querySelectorAll('#pt-size button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); }; });
    $('#pt-ok').onclick = () => {
      const name = $('#pt-name').value.trim();
      if (!name) return toast('Name the reward first');
      if (!allowed(name)) return toast("Points don't buy vapes or drinks. Pick something else you'd enjoy.");
      const p = ensure(), mine = r && p.rewards.find(x => x.id === r.id);
      if (mine) Object.assign(mine, { name, size: s }); else p.rewards.push({ id: uid(), name, size: s });
      A.save(); closeModal(); A.render(); toast('Reward saved');
    };
    if (r) $('#pt-del').onclick = () => { const p = ensure(); p.rewards = p.rewards.filter(x => x.id !== r.id); A.save(); closeModal(); A.render(); toast('Reward removed'); };
  }

  A.addView('points', viewHTML, 'today');
  A.addActs({
    ptOpen: () => { A.go('points'); window.scrollTo(0, 0); },
    ptAdd: el => rewardModal(null, sizeOf({ size: el.dataset.s })[0]),
    ptEdit: el => { const r = rewards().find(x => x.id === el.dataset.id); if (r) rewardModal(r); },
    ptGet: el => {
      const r = rewards().find(x => x.id === el.dataset.id);
      if (!r) return;
      const cost = sizeOf(r)[2];
      confirmModal('Get this reward?', `<p><b>${esc(r.name)}</b> for ${num(cost)} points. You'll have ${num(Math.max(0, balance() - cost))} left.</p>`, 'Get it', () => {
        if (balance() < cost) return toast('Not enough points yet');
        const id = uid();
        ensure().got.push({ id, t: Date.now(), name: r.name, cost }); A.save(); A.render();
        toast(`Enjoy it: ${r.name}`, 'Undo', () => { const p = ensure(); p.got = p.got.filter(x => x.id !== id); A.save(); A.render(); });
      });
    }
  });
  A.addTodayTop(() => {
    if (!A.active().some(h => keyOf(h)[0] !== ':')) return '';
    sync();
    const bal = balance(), now = day(today()), list = rewards().sort((a, b) => sizeOf(a)[2] - sizeOf(b)[2]), can = list.filter(r => sizeOf(r)[2] <= bal).pop(), next = list.find(r => sizeOf(r)[2] > bal);
    const sub = can ? `You can get: ${esc(can.name)}` : next ? `${esc(next.name)}: ${num(sizeOf(next)[2] - bal)} to go` : 'Pick a reward to work toward';
    return `<div class="card list-card"><button class="hrow" data-act="ptOpen">${A.ico('⭐')}<span class="grow"><b>${num(bal)} ${bal === 1 ? 'point' : 'points'}${now ? ` · ${now} today` : ''}</b><small>${sub}</small></span><span class="chev" aria-hidden="true">›</span></button></div>`;
  });
  A.onRender(sync);

  A.points = { balance, day, sync, allowed };
})();
