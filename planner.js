/* Stepwise week plan: your habits on days of the week, by part of the day, and a plan that bends when life gets in
   the way. A block that didn't happen moves to the next open spot that week instead of counting as missed: the
   catch-up spots you marked (a night off, flex time) first, then other days. A day takes at most one extra block,
   and never two of the same habit. Short versions count in full. Whatever is left when the week ends closes quietly.
   Done or not comes from the habit itself: a block is done when its habit has something logged on the block's day.
   Saved in S.planner, only once you save a plan (or turn down the offer):
   { on, start: first day, auto: false to be asked before anything moves, no: true if the offer was turned down,
     tpl: [{ from: day, slots: [{ id, h: habit id, dow: 0 = Monday, part: 'am' | 'pm' | 'eve' }],
             spots: [{ dow, part, kind: 'off' | 'flex' }] }], each version counts from its day on,
     opt: { habit id: { len: minutes, short: text, parts: [names], ask: true | false } },
     weeks: { week start: { mv: { slot id: { day, part, n, at, from, seen, did } }, gone: [slot ids],
                            short: [slot ids], part: { slot id: part name } } }, the last 12 weeks,
     steps: { habit id: { part name, or '' without parts: the next step } }, last: { habit id: part done last },
     next: { habit id: { part, text } }, what the next block shows (sw.js puts it in that habit's reminder),
     synced: the day of the plan version that weekly goals were last set from,
     nudge: { suggestion key: 'done' | 'no' } } */
'use strict';
(function () {
  const A = window.Stepwise;
  if (!A || !A.addTodayTop) return;
  const { esc, toast, today, addDays, daysBetween, weekStart, fmtDate, plural } = A;
  const $ = s => document.querySelector(s);

  const PARTS = ['am', 'pm', 'eve'], PI = { am: 0, pm: 1, eve: 2 };
  const PNAME = { am: 'Morning', pm: 'Afternoon', eve: 'Evening' }, PSHORT = { am: 'AM', pm: 'PM', eve: 'Eve' };
  const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const DSHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const KIND = { off: 'Night off', flex: 'Flex' };
  const KEEP_WEEKS = 260; // five years: streaks look back at what was moved, let go and done as a short version
  const CHECK = '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

  const isDay = k => typeof k === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(k);
  const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
  const arr = a => (Array.isArray(a) ? a : []);
  const clone = o => JSON.parse(JSON.stringify(o));
  const dowOf = k => daysBetween(weekStart(k), k);
  // Which part of the day it is now: 0 morning, 1 afternoon, 2 evening, 3 after midnight (still today in the app).
  function nowIdx() {
    const hr = new Date().getHours();
    if (hr < (A.S.resetHour == null ? 4 : A.S.resetHour)) return 3;
    return hr < 12 ? 0 : hr < 17 ? 1 : 2;
  }
  function whenName(day, part) {
    const t = today();
    if (day === t) return { am: 'this morning', pm: 'this afternoon', eve: 'tonight' }[part];
    return `${day === addDays(t, 1) ? 'tomorrow' : DAYS[dowOf(day)]} ${PNAME[part].toLowerCase()}`;
  }
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

  /* ---------- saved data ---------- */
  const P = () => (isObj(A.S.planner) ? A.S.planner : {});
  function PW() { // the same, made on first use
    if (!isObj(A.S.planner)) A.S.planner = {};
    return A.S.planner;
  }
  const versions = () => arr(P().tpl).filter(v => v && isDay(v.from)).sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
  const isOn = () => !!P().on && isDay(P().start) && versions().length > 0;
  // The plan decides how a day went only while it was on, and past days keep the plan they had: turning it off, or
  // taking a habit out, changes nothing about them. p.offAt is the day it was turned off, p.gaps the earlier times.
  const hadPlan = () => isDay(P().start) && versions().length > 0 && (!!P().on || isDay(P().offAt));
  const gaps = () => arr(P().gaps).filter(g => g && isDay(g.from) && isDay(g.to)).concat(!P().on && isDay(P().offAt) ? [{ from: P().offAt, to: '9999-12-31' }] : []);
  const planRuled = k => hadPlan() && k >= P().start && !gaps().some(g => k >= g.from && k < g.to);
  // The rest of the week it was turned off in keeps its blocks, so days let go in that week still count as let go.
  const inGap = k => gaps().some(g => k > addDays(weekStart(g.from), 6) && k < g.to);
  function verOn(k) { let v = null; for (const x of versions()) if (x.from <= k) v = x; return v; }
  const latest = () => { const v = versions(); return v[v.length - 1] || null; };
  const live = id => { const h = A.H(id); return h && !h.archived && h.kind === 'build' ? h : null; };
  const cleanSlots = v => arr(v && v.slots).filter(s => s && s.id && s.h && s.dow >= 0 && s.dow <= 6 && PI[s.part] != null);
  const cleanSpots = v => arr(v && v.spots).filter(s => s && s.dow >= 0 && s.dow <= 6 && PI[s.part] != null && KIND[s.kind]);
  // p.held: blocks already done or let go on the day the plan was changed. They stay on that day.
  const slotsOn = k => { const d = dowOf(k), held = isObj(P().held) ? arr(P().held[k]) : []; return cleanSlots(verOn(k)).concat(cleanSlots({ slots: held })).filter(s => s.dow === d && live(s.h)); };
  const spotsOn = k => { const d = dowOf(k); return cleanSpots(verOn(k)).filter(s => s.dow === d); };
  // The habits in the plan now (or in the version that starts later, if that's the newest).
  const nowVer = () => verOn(today()) || latest();
  const planned = () => [...new Set(cleanSlots(nowVer()).map(s => s.h))].map(live).filter(Boolean);
  // Worked out again after every save and when the day changes: the planned habits' ids, and each week's blocks.
  let ownIds = null, memo = new Map(), memoDay = '';
  const fresh = () => { memo = new Map(); ownIds = null; };
  const newDay = () => { if (memoDay !== today()) { fresh(); memoDay = today(); } };
  const owns = h => { if (!h || !isOn()) return false; newDay(); if (!ownIds) ownIds = new Set(planned().map(x => x.id)); return ownIds.has(h.id); };
  const DEF_ASK = ['buildOther', 'learn', 'focustime', 'read', 'selfhelp'];
  // A planned habit's settings, from the saved plan or (src) the one being edited.
  function opt(id, src) {
    const all = src || P().opt, o = isObj(all) && isObj(all[id]) ? all[id] : {}, h = A.H(id);
    return {
      len: Math.max(0, Math.round(Number(o.len) || 0)),
      short: typeof o.short === 'string' ? o.short : '',
      parts: arr(o.parts).filter(x => typeof x === 'string' && x.trim()).map(x => x.trim()),
      ask: typeof o.ask === 'boolean' ? o.ask : !!(arr(o.parts).length || (h && DEF_ASK.includes(h.tpl)))
    };
  }
  const shortText = h => opt(h.id).short || h.swap || '';
  const wkR = ws => (isObj(P().weeks) && isObj(P().weeks[ws]) ? P().weeks[ws] : {});
  function WK(ws) {
    const p = PW();
    if (!isObj(p.weeks)) p.weeks = {};
    if (!isObj(p.weeks[ws])) p.weeks[ws] = {};
    const w = p.weeks[ws];
    if (!Array.isArray(w.gone)) w.gone = [];
    if (!Array.isArray(w.short)) w.short = [];
    if (!isObj(w.mv)) w.mv = {};
    if (!isObj(w.part)) w.part = {};
    return w;
  }
  const stepOf = (hid, part) => { const s = isObj(P().steps) && isObj(P().steps[hid]) ? P().steps[hid] : {}; return typeof s[part || ''] === 'string' ? s[part || ''] : ''; };

  /* ---------- this week's blocks ---------- */
  // Every block of week ws, in time order: { id, ws, h, base, basePart, day, part, moved, n, at, seen, gone, short, done }.
  // Worked out again after every save (the habit's own log decides done), so the answers are kept until then.
  A.onSave(fresh);
  A.onStore(fresh);
  function blocks(ws) {
    newDay();
    if (memo.has(ws)) return memo.get(ws);
    const out = [];
    if (hadPlan()) {
      const start = P().start, w = wkR(ws), mvs = isObj(w.mv) ? w.mv : {}, seen = new Set(), end = addDays(ws, 6);
      for (let i = 0; i < 7; i++) {
        const day = addDays(ws, i);
        if (day < start || inGap(day)) continue;
        slotsOn(day).forEach((s, j) => {
          if (seen.has(s.id)) return; // a plan change moved this slot later in the week: it keeps its first place
          seen.add(s.id);
          const raw = mvs[s.id], m = isObj(raw) && isDay(raw.day) && raw.day >= ws && raw.day <= end && PI[raw.part] != null ? raw : null;
          const h = live(s.h);
          const b = {
            id: s.id, ws, h, base: day, basePart: s.part, day: m ? m.day : day, part: m ? m.part : s.part,
            moved: !!m, n: m ? Math.max(1, m.n || 1) : 0, at: m ? m.at || '' : '', seen: m ? m.seen !== false : true, did: !!(m && m.did),
            gone: arr(w.gone).includes(s.id), short: arr(w.short).includes(s.id), order: i * 10 + j
          };
          out.push(b);
        });
      }
      // Done when its habit has something logged that day. A moved block also counts a log on its own day, unless
      // another block of that habit has moved there.
      out.forEach(b => {
        b.done = !b.gone && (A.valOn(b.h, b.day) > 0 || (b.moved && A.valOn(b.h, b.base) > 0 && !out.some(x => x !== b && !x.gone && x.h.id === b.h.id && x.day === b.base)));
      });
      out.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : PI[a.part] - PI[b.part] || a.order - b.order));
    }
    memo.set(ws, out);
    return out;
  }
  const findB = (ws, id) => blocks(ws).find(b => b.id === id) || null;
  const bOf = el => findB(el.dataset.ws || weekStart(today()), el.dataset.id);
  function totals(ws) {
    const m = new Map();
    blocks(ws).forEach(b => {
      const x = m.get(b.h.id) || { h: b.h, planned: 0, done: 0, short: 0, moved: 0, gone: 0 };
      if (b.gone) x.gone++;
      else { x.planned++; if (b.done) { x.done++; if (b.short) x.short++; } }
      if (b.moved && !b.did) x.moved++;
      m.set(b.h.id, x);
    });
    return [...m.values()];
  }
  const isWork = day => A.active('clock').some(h => A.calc.isWorkday(h, day));

  // Open places this week for block b, from now on. auto: only what an automatic move may use (a day with room,
  // not during work), catch-up spots first, then evenings, mornings, afternoons. Otherwise all of them, in time order.
  function spotsFor(b, o = {}) {
    const t = today(), np = nowIdx(), bs = blocks(b.ws), out = [];
    for (let i = 0; i < 7; i++) {
      const day = addDays(b.ws, i);
      if (day < t || day < P().start || (o.notToday && day === t)) continue;
      const here = bs.filter(x => x.id !== b.id && !x.gone && x.day === day);
      if (here.some(x => x.h.id === b.h.id)) continue; // never two of the same habit on one day
      const room = here.length < slotsOn(day).length + 1, sp = spotsOn(day), work = isWork(day);
      PARTS.forEach(part => {
        // Today, a move goes to a later part of the day. You can also pick the one you're in now.
        if (day === t && (o.auto ? PI[part] <= np : PI[part] < np)) return;
        if (day === b.day && part === b.part) return; // where it is now
        if (here.some(x => x.part === part)) return;
        const kind = (sp.find(s => s.part === part) || {}).kind || '';
        const atWork = part === 'pm' && work && !kind;
        if (o.auto && (!room || atWork)) return;
        out.push({ day, part, kind, room, work: atWork, n: here.length });
      });
    }
    const pref = { eve: 0, am: 1, pm: 2 };
    const autoOrder = (a, c) => (!!c.kind - !!a.kind) || (a.day < c.day ? -1 : a.day > c.day ? 1 : pref[a.part] - pref[c.part]);
    if (o.auto) return out.sort(autoOrder);
    const best = out.filter(x => x.room && !x.work).sort(autoOrder)[0];
    if (best) best.best = true;
    return out.sort((a, c) => (a.day < c.day ? -1 : a.day > c.day ? 1 : PI[a.part] - PI[c.part]));
  }
  function place(b, to, auto) {
    const w = WK(b.ws);
    if (to.day === b.base && to.part === b.basePart) delete w.mv[b.id];
    else w.mv[b.id] = { day: to.day, part: to.part, n: (b.n || 0) + 1, at: today(), from: b.day, seen: !auto || !!to.did, did: !!to.did };
    w.gone = w.gone.filter(x => x !== b.id);
    fresh();
  }

  // Days gone by: a block that didn't happen moves on. If its habit was logged on a day with nothing planned for it,
  // that's where it went. Runs whenever Today or the week plan is drawn; it only saves when something changed.
  function settle() {
    if (!isOn()) return;
    const t = today(), ws = weekStart(t), p = P();
    if (t < p.start) return;
    let changed = false;
    // A plan change from a weekly review starts on a Monday: weekly goals follow it from then.
    const v = verOn(t);
    if (v && p.synced !== v.from) { syncGoals(cleanSlots(v).filter(s => live(s.h))); p.synced = v.from; changed = true; }
    blocks(ws).filter(b => !b.done && !b.gone && b.day < t).forEach(b0 => {
      const bs = blocks(ws), b = bs.find(x => x.id === b0.id);
      if (!b || b.done || b.gone || b.day >= t) return;
      let to = null;
      for (let d = ws; d <= t && !to; d = addDays(d, 1)) {
        if (d < p.start || A.valOn(b.h, d) <= 0) continue;
        const here = bs.filter(x => x !== b && !x.gone && x.day === d);
        if (here.some(x => x.h.id === b.h.id)) continue;
        const free = PARTS.find(part => !here.some(x => x.part === part));
        to = { day: d, part: free || b.part, did: true };
      }
      if (!to && p.auto !== false) to = spotsFor(b, { auto: true })[0] || null;
      if (to) { place(b, to, true); changed = true; }
    });
    const old = addDays(ws, -7 * KEEP_WEEKS);
    if (isObj(p.weeks)) Object.keys(p.weeks).forEach(k => { if (k < old) { delete p.weeks[k]; changed = true; } });
    if (refreshNext()) changed = true;
    if (changed) A.save();
  }

  /* ---------- parts and next steps ---------- */
  // The part to suggest for habit h's next block: the one with the fewest sessions this week, not the one done last.
  function suggestPart(h, ws, skipId) {
    const parts = opt(h.id).parts;
    if (!parts.length) return '';
    const w = wkR(ws), cnt = {};
    parts.forEach(x => { cnt[x] = 0; });
    blocks(ws).forEach(b => { if (b.h.id === h.id && b.done && b.id !== skipId) { const x = isObj(w.part) ? w.part[b.id] : null; if (x && cnt[x] != null) cnt[x]++; } });
    const last = isObj(P().last) ? P().last[h.id] : '';
    return parts.slice().sort((a, c) => cnt[a] - cnt[c] || (a === last) - (c === last) || parts.indexOf(a) - parts.indexOf(c))[0];
  }
  function partCounts(h, ws) {
    const w = wkR(ws), cnt = {};
    opt(h.id).parts.forEach(x => { cnt[x] = 0; });
    blocks(ws).forEach(b => { if (b.h.id === h.id && b.done) { const x = isObj(w.part) ? w.part[b.id] : null; if (x && cnt[x] != null) cnt[x]++; } });
    return cnt;
  }
  function nextFor(h) {
    const part = suggestPart(h, weekStart(today()));
    const text = stepOf(h.id, part);
    return part || text ? { part, text } : null;
  }
  // What each planned habit's next block shows, kept in S.planner.next for its reminder. True if anything changed.
  function refreshNext() {
    if (!isOn()) return false;
    const was = JSON.stringify(P().next || {}), next = {};
    planned().forEach(h => { const n = nextFor(h); if (n) next[h.id] = n; });
    if (JSON.stringify(next) === was) return false;
    PW().next = next;
    return true;
  }

  /* ---------- doing a block ---------- */
  // Logs the block on its habit. Returns a function that takes it back, or null when the habit's timer did the logging.
  function logBlock(b) {
    const h = b.h, d = b.day;
    if (h.type === 'check') { h.days[d] = 1; return () => { delete h.days[d]; }; }
    if (A.S.timers && A.S.timers[h.id] && d === today()) { A.run('timerStop', { h: h.id }); return null; }
    const g = A.goalFor(h, d), o = opt(h.id);
    let n;
    if (h.type === 'min') n = b.short ? Math.max(1, Math.round(h.swapAmt || 10)) : Math.max(1, Math.round(o.len || (g ? g.goal : 0) || h.quick || 10));
    else n = b.short ? 1 : Math.max(1, Math.round((g ? g.goal : 0) || h.quick || 1));
    h.days[d] = (Number(h.days[d]) || 0) + n;
    return () => { const v = (Number(h.days[d]) || 0) - n; if (v > 0) h.days[d] = v; else delete h.days[d]; };
  }
  function doneLine(b) {
    const t = totals(b.ws).find(x => x.h.id === b.h.id);
    return `${t ? `${t.done} of ${t.planned} this week` : ''}${b.short ? ' · short version' : ''}`;
  }
  function didIt(b) {
    const undo = logBlock(b);
    if (undo) A.save();
    fresh();
    A.buzz('done');
    const nb = findB(b.ws, b.id) || b;
    if (opt(b.h.id).ask) { A.render(); openDone(nb); return; }
    A.render();
    if (undo) toast(`${b.h.name} done. ${doneLine(nb)}`, 'Undo', () => { undo(); A.save(); A.render(); });
  }

  /* ---------- the "done" sheet: which part, and the next step ---------- */
  let ds = null; // { id, ws, h, part, line }
  function openDone(b) {
    ds = { id: b.id, ws: b.ws, h: b.h.id, part: suggestPart(b.h, b.ws, b.id), line: doneLine(b) };
    A.modal(doneHTML());
  }
  function doneHTML() {
    const h = A.H(ds.h), o = opt(ds.h);
    if (!h) return '';
    const after = o.parts.length ? (() => {
      const cnt = partCounts(h, ds.ws);
      if (ds.part && cnt[ds.part] != null) cnt[ds.part]++;
      const last = ds.part, nx = o.parts.slice().sort((a, c) => cnt[a] - cnt[c] || (a === last) - (c === last) || o.parts.indexOf(a) - o.parts.indexOf(c))[0];
      return nx && nx !== ds.part ? `Next time: ${nx}${cnt[nx] === 0 ? ", which hasn't had a session this week" : ''}.` : '';
    })() : '';
    return `<div class="pl-donehd">${A.ico('✅', 'lg')}<div><h2>${esc(h.name)} done</h2><div class="muted small">${esc(ds.line)}</div></div></div>
      ${o.parts.length ? `<div class="lbl" style="margin-top:14px">Which part was it?</div><div class="chips">${o.parts.map(x => `<button class="chip${x === ds.part ? ' on' : ''}" data-act="plPart" data-p="${esc(x)}" aria-pressed="${x === ds.part}">${esc(x)}</button>`).join('')}</div>` : ''}
      <label class="fld"><span>What's the next step${ds.part ? ` for ${esc(ds.part)}` : ''}?</span><input id="pl-step" maxlength="140" value="${esc(stepOf(ds.h, ds.part))}" placeholder="One line, so next time starts right away"></label>
      ${after ? `<p class="muted small">${esc(after)}</p>` : '<p class="muted small">It shows on your next block and in its reminder.</p>'}
      <div class="setup-nav"><button class="ghost" data-act="plStepSave" data-skip="1">Skip</button><button class="primary" data-act="plStepSave">Save</button></div>`;
  }
  function saveStep(skip) {
    if (!ds) return A.closeModal();
    const p = PW(), text = skip ? '' : ($('#pl-step') ? $('#pl-step').value.trim() : '');
    if (ds.part) {
      WK(ds.ws).part[ds.id] = ds.part;
      if (!isObj(p.last)) p.last = {};
      p.last[ds.h] = ds.part;
    }
    if (text) {
      if (!isObj(p.steps)) p.steps = {};
      if (!isObj(p.steps[ds.h])) p.steps[ds.h] = {};
      p.steps[ds.h][ds.part || ''] = text;
    }
    fresh();
    refreshNext();
    A.save();
    const h = A.H(ds.h), part = ds.part, nx = h ? nextFor(h) : null;
    ds = null;
    A.closeModal();
    A.render();
    if (text && h) toast(!part || (nx && nx.part === part) ? `Saved. It shows on your next ${h.name} block.` : `Saved. It shows next time you work on ${part}.`);
  }

  /* ---------- Today ---------- */
  function blockRow(b) {
    const h = b.h, o = opt(h.id), run = A.S.timers && A.S.timers[h.id];
    const meta = [PNAME[b.part], o.len ? `${o.len} min` : '', b.moved && !b.did ? `moved from ${DSHORT[dowOf(b.base)]}` : ''].filter(Boolean).join(' · ');
    const data = `data-id="${esc(b.id)}" data-ws="${b.ws}"`;
    if (b.done) {
      return `<div class="pl-b done" data-k="pl:${esc(b.id)}" data-done="1"><div class="pl-bh">${A.ico(h.icon)}<div class="grow"><b>${esc(h.name)}</b><small>${esc(meta)}${b.short ? ' · short version' : ''}</small></div>
        <button class="pl-chk on" data-act="plBlock" ${data} aria-label="${esc(h.name)} is done. Options">${CHECK}</button></div></div>`;
    }
    const nx = nextFor(h), sh = shortText(h);
    let note = '';
    if (b.short) note = `<div class="pl-note"><span>Short version</span>${esc(sh || 'Any shorter amount counts in full.')}</div>`;
    else if (nx) note = `<div class="pl-note"><span>${nx.part ? `Next up: ${esc(nx.part)}` : 'Next step'}</span>${esc(nx.text || 'No next step written yet.')}</div>`;
    const timer = h.timer && h.type !== 'check'
      ? (run ? `<button class="primary sm pl-go" data-act="plStop" ${data}><span class="tm" data-tm="${esc(h.id)}">${A.mmss(Date.now() - run)}</span> Stop</button>` : `<button class="primary sm pl-go" data-act="plStart" ${data}>${A.glyph('▶')} Start</button>`)
      : '';
    return `<div class="pl-b" data-k="pl:${esc(b.id)}" data-done="0"><div class="pl-bh">${A.ico(h.icon)}<div class="grow"><b>${esc(h.name)}</b><small>${esc(meta)}</small></div>
      <button class="pl-chk" data-act="plDone" ${data} aria-label="Mark ${esc(h.name)} done">${CHECK}</button></div>
      ${note}
      <div class="pl-acts">${timer}<button class="ghost sm" data-act="${b.short ? 'plFull' : 'plShort'}" ${data}>${b.short ? 'Full version' : 'Short version'}</button><button class="ghost sm" data-act="plMove" ${data}>Move</button></div></div>`;
  }
  // Notes at the top: what moved on its own, and what didn't happen and is waiting for a new spot.
  function bannersHTML() {
    const t = today(), ws = weekStart(t), out = [];
    blocks(ws).forEach(b => {
      const data = `data-id="${esc(b.id)}" data-ws="${ws}"`, name = esc(b.h.name);
      if (b.moved && !b.seen && !b.did && !b.done && !b.gone && b.day >= t) {
        out.push(`<div class="banner pl-ban">${A.glyph('🔄')}<span class="grow">${esc(DAYS[dowOf(b.base)])}'s <b>${name}</b> moved to ${esc(whenName(b.day, b.part))}.</span>
          <button class="link" data-act="plMove" ${data}>Change</button><button class="link" data-act="plSeen" ${data}>OK</button></div>`);
      } else if (!b.done && !b.gone && b.day < t) {
        const all = spotsFor(b), sp = all.find(x => x.best);
        const note = sp ? '' : all.length ? ' Every day left is full, but you can still squeeze it in.' : ' There\'s no open spot left this week.';
        out.push(`<div class="banner pl-ban col"><span>${esc(DAYS[dowOf(b.day)])}'s <b>${name}</b> didn't happen.${note}</span>
          <div class="pl-bbtn">${sp ? `<button class="primary sm" data-act="plPlace" ${data} data-d="${sp.day}" data-p="${sp.part}">Move to ${esc(whenName(sp.day, sp.part))}</button>` : ''}${all.length ? `<button class="ghost sm" data-act="plMove" ${data}>${sp ? 'Another spot' : 'Pick a day'}</button>` : ''}<button class="ghost sm" data-act="plGone" ${data}>Let it go</button></div></div>`);
      }
    });
    return out.join('');
  }
  function weekLine(ws) {
    const ts = totals(ws), p = ts.reduce((n, x) => n + x.planned, 0), d = ts.reduce((n, x) => n + x.done, 0);
    return p ? `This week: ${d} of ${p} done` : 'This week';
  }
  A.addTodayTop(() => {
    if (!isOn()) return '';
    settle();
    const t = today(), ws = weekStart(t), mine = blocks(ws).filter(b => b.day === t && !b.gone), open = mine.filter(b => !b.done).length;
    return `${bannersHTML()}<div class="card plcard"><div class="pl-top"><div class="lbl">Today's plan</div>${mine.length ? `<span class="chip-s${open ? '' : ' accent'}">${mine.length - open} of ${mine.length} done</span>` : ''}</div>
      ${mine.length ? mine.map(blockRow).join('') : '<p class="muted small pl-none">Nothing planned today. Rest is part of the plan.</p>'}
      ${open ? `<button class="ghost block pl-day" data-act="plDay">${A.glyph('☁')} Day not going to plan?</button>` : ''}
      <button class="hrow pl-wk" data-act="plWeek"><span class="grow"><b>${esc(weekLine(ws))}</b></span><span class="muted small">Week plan</span><span class="chev" aria-hidden="true">›</span></button></div>`;
  });
  A.ownToday(h => owns(h));
  A.planLess((h, ws) => blocks(ws).filter(b => b.h.id === h.id && b.gone).length);
  A.planDay((h, d) => {
    if (!planRuled(d) && !(hadPlan() && gaps().some(g => g.from === d))) return null;
    const all = blocks(weekStart(d)).filter(b => b.h.id === h.id && b.day === d), mine = all.filter(b => !b.gone);
    if (!all.length && !cleanSlots(verOn(d)).some(s => s.h === h.id)) return null; // not in the plan that day
    // The day it was turned off, only what was already done or let go still counts.
    if (!planRuled(d) && !all.some(b => b.done || b.gone)) return null;
    return { due: mine.length > 0, done: mine.length > 0 && mine.every(b => b.done), off: all.length > 0 && !mine.length };
  });
  // The offer, once: for anyone with a few good habits who hasn't planned a week yet.
  A.addTodayCard(() => {
    const p = P();
    if (isOn() || p.no || versions().length || A.active('build').length < 2) return '';
    return `<div class="card news"><div class="lbl">New</div><h2>Plan your week</h2><p class="small">Put your habits on days of the week. When life gets in the way, a block that didn't happen moves to an open spot instead of counting as missed.</p>
      <div class="row-btns" style="justify-content:flex-start"><button class="primary sm" data-act="plEdit" data-from="today">Plan my week</button><button class="ghost sm" data-act="plNo">Not now</button></div></div>`;
  });

  /* ---------- the week plan screen ---------- */
  const wv = { ws: null, from: 'today' };
  function pill(b, at) {
    const data = `data-act="plBlock" data-id="${esc(b.id)}" data-ws="${b.ws}"`, name = esc(b.h.name), t = today();
    if (at === 'from') return `<button class="pl-pill away" ${data} aria-label="${name}, moved to ${esc(whenName(b.day, b.part))}">${name} → ${esc(DSHORT[dowOf(b.day)])}</button>`;
    if (b.gone) return `<button class="pl-pill away" ${data}>${name} · let go</button>`;
    if (b.done) return `<button class="pl-pill done" ${data}>${A.glyph('✅')}${name}${b.short ? ' <small>short</small>' : ''}</button>`;
    const tag = b.moved && !b.did ? `<small class="from">from ${esc(DSHORT[dowOf(b.base)])}</small>` : `<small>${PSHORT[b.part]}</small>`;
    return `<button class="pl-pill${b.day < t ? ' away' : ''}" ${data}>${name} ${b.day < t ? '<small>not done</small>' : tag}</button>`;
  }
  function weekHTML() {
    const back = `<button class="back" data-act="tab" data-tab="${wv.from === 'habits' ? 'habits' : 'today'}">‹ ${wv.from === 'habits' ? 'Habits' : 'Today'}</button>`;
    if (!isOn()) {
      return `${back}<div class="hdr"><div><div class="eyebrow">Your habits, by day</div><h1>Week plan</h1></div></div>
        ${A.emptyHTML('🗓', 'Plan your week', 'Put your habits on days of the week, by morning, afternoon or evening. A block that doesn\'t happen moves to an open spot instead of counting as missed.', '<button class="primary" data-act="plEdit">Plan my week</button>')}`;
    }
    settle();
    const t = today(), cur = weekStart(t), first = weekStart(P().start), ws = wv.ws && wv.ws >= first && wv.ws <= addDays(cur, 7) ? wv.ws : cur;
    const bs = blocks(ws), ts = totals(ws), end = addDays(ws, 6);
    const range = `${fmtDate(ws, { month: 'long', day: 'numeric' })} – ${fmtDate(end, ws.slice(5, 7) === end.slice(5, 7) ? { day: 'numeric' } : { month: 'long', day: 'numeric' })}`;
    const nav = (to, ok, label, ch) => `<button class="dnav" data-act="plWk" data-ws="${to}" aria-label="${label}"${ok ? '' : ' disabled'}>${ch}</button>`;
    const days = Array.from({ length: 7 }, (_, i) => {
      const day = addDays(ws, i), here = bs.filter(b => b.day === day), away = bs.filter(b => b.moved && b.base === day && b.day !== day);
      const sp = day >= t ? spotsOn(day).filter(s => !here.some(b => !b.gone && b.part === s.part)) : [];
      const pills = here.map(b => pill(b)).concat(away.map(b => pill(b, 'from')), sp.map(s => `<span class="pl-pill spot">${esc(KIND[s.kind])} · ${PSHORT[s.part]}</span>`));
      return `<div class="pl-day${day === t ? ' today' : ''}"><div class="pl-dl"><b>${DSHORT[i]}</b><span>${Number(day.slice(8))}</span></div><div class="pl-pills">${pills.join('') || `<span class="muted small">${day < P().start ? 'Before your plan started' : 'Nothing planned'}</span>`}</div></div>`;
    }).join('');
    return `${back}<div class="hdr"><div><div class="eyebrow">${esc(range)}${ws === cur ? '' : ws > cur ? ' · next week' : ''}</div><h1>Week plan</h1></div><div class="hdr-r"><button class="ghost sm" data-act="plEdit">Edit plan</button></div></div>
      ${ws === cur ? bannersHTML() : ''}
      <div class="card">${ts.length ? ts.map(x => `<div class="hb pl-hb"><span>${esc(x.h.name)}</span><span class="trk"><i data-k="plbar:${esc(x.h.id)}" style="width:${x.planned ? ((x.done / x.planned) * 100).toFixed(1) : 0}%"></i></span><span class="n">${x.done} of ${x.planned}</span></div>`).join('') : '<p class="muted small" style="margin:0">Nothing planned this week.</p>'}
        <p class="muted small" style="margin:8px 0 0">${ws > cur ? 'Next week, as planned. Changes show up here as the week goes.' : 'Short versions count in full. Moved blocks still count.'}</p></div>
      <div class="pl-wnav">${nav(addDays(ws, -7), ws > first, 'Week before', '‹')}<span class="muted small">${ws === cur ? 'This week' : ws > cur ? 'Next week' : 'Earlier week'}</span>${nav(addDays(ws, 7), ws < addDays(cur, 7), 'Week after', '›')}</div>
      <div class="card list-card pl-days">${days}</div>
      <div class="legend pl-legend"><span><i class="lg-done"></i>Done</span><span><i class="lg-plan"></i>Planned</span><span><i class="lg-away"></i>Moved away, let go or open</span></div>`;
  }

  /* ---------- sheets: one block, a rough day, moving ---------- */
  function blockSheet(b) {
    const t = today(), cur = b.ws === weekStart(t), h = b.h, data = `data-id="${esc(b.id)}" data-ws="${b.ws}"`;
    const where = `${cap(whenName(b.day, b.part))}${b.moved && !b.did ? `, moved from ${DAYS[dowOf(b.base)]}` : ''}`;
    let status, btns;
    if (!cur) { status = b.gone ? 'Let go that week.' : b.done ? 'Done.' : b.day < t ? 'Not done.' : 'Planned.'; btns = '<button class="ghost" data-act="closeModal">Close</button>'; }
    else if (b.gone) { status = "Let go this week. It doesn't count against you."; btns = `<button class="ghost" data-act="closeModal">Close</button><button class="primary" data-act="plBack" ${data}>Bring it back</button>`; }
    else if (b.done) {
      status = `Done${b.short ? ', short version' : ''}. ${doneLine(b)}.`;
      btns = `<button class="ghost" data-act="closeModal">Close</button>${h.type === 'check' ? `<button class="ghost" data-act="plUndo" ${data}>Mark not done</button>` : `<button class="ghost" data-act="openHabit" data-h="${esc(h.id)}">Change on ${esc(h.name)}</button>`}`;
    } else if (b.day < t) {
      status = 'Not done yet. Did you do it and forget to log it?';
      btns = `<button class="primary block" data-act="plDone" ${data}>I did it</button><div class="setup-nav" style="margin-top:8px"><button class="ghost" data-act="plMove" ${data}>Move</button><button class="ghost" data-act="plGone" ${data}>Let it go</button></div>`;
    } else {
      const nx = nextFor(h);
      status = nx && nx.text ? `${nx.part ? `Next up: ${nx.part}. ` : 'Next step: '}${nx.text}` : 'Planned.';
      btns = `<button class="primary block" data-act="plDone" ${data}>Done</button><div class="setup-nav" style="margin-top:8px"><button class="ghost" data-act="${b.short ? 'plFull' : 'plShort'}" ${data}>${b.short ? 'Full version' : 'Short version'}</button><button class="ghost" data-act="plMove" ${data}>Move</button></div>
        <button class="ghost block" style="margin-top:8px" data-act="plGone" ${data}>Let it go this week</button>`;
    }
    A.modal(`<div class="pl-donehd">${A.ico(h.icon, 'lg')}<div><h2>${esc(h.name)}</h2><div class="muted small">${esc(where)}</div></div></div><p>${esc(status)}</p>${btns}`);
  }
  function daySheet() {
    const t = today(), open = blocks(weekStart(t)).filter(b => b.day === t && !b.gone && !b.done);
    if (!open.length) return;
    const names = open.map(b => b.h.name), list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
    const ex = open.find(b => shortText(b.h));
    const sp = open.length === 1 ? spotsFor(open[0], { auto: true, notToday: true })[0] : null;
    const opt1 = (act, icon, title, sub, extra) => `<button class="swap" data-act="${act}"${extra || ''}>${A.ico(icon)}<span class="grow"><b>${title}</b><small>${esc(sub)}</small></span></button>`;
    A.modal(`<h2>Day not going to plan?</h2><p class="muted small">Pick what fits today. Nothing here counts against you.</p>
      ${opt1('plRough', '☁', 'Rough day', `Switch today to short versions.${ex ? ` ${open.length === 1 ? '' : 'For example, '}${ex.h.name} becomes: ${shortText(ex.h)}.` : ' Any shorter amount counts in full.'}`)}
      ${opt1('plBusy', '💼', 'Busy day', sp ? `Move ${list} to ${whenName(sp.day, sp.part)}.` : `Move ${list} to open spots later this week.`)}
      ${opt1('plMove', '🔄', 'Pick a new spot', `Choose where ${open.length === 1 ? list : 'each one'} goes this week.`, open.length === 1 ? ` data-id="${esc(open[0].id)}" data-ws="${open[0].ws}"` : ' data-id=""')}
      ${opt1('plGoneAll', '➖', 'Let it go this week', `${list} won't count against you. You'll see it in your weekly review.`)}
      <button class="ghost block" style="margin-top:14px" data-act="closeModal">Keep today as planned</button>`);
  }
  let mvs = null; // the move sheet: { id, ws, list, i, short }
  function moveSheet(b) {
    const list = spotsFor(b);
    mvs = { id: b.id, ws: b.ws, list, i: Math.max(0, list.findIndex(x => x.best)), short: b.short };
    A.modal(moveHTML());
  }
  function moveHTML() {
    const b = findB(mvs.ws, mvs.id);
    if (!b) return '';
    const name = esc(b.h.name), sh = shortText(b.h), data = `data-id="${esc(b.id)}" data-ws="${b.ws}"`;
    const head = `<div class="pl-donehd">${A.ico(b.h.icon, 'lg')}<div><h2>Move ${name}</h2><div class="muted small">${esc(cap(whenName(b.day, b.part)))}</div></div></div>`;
    if (!mvs.list.length) {
      return `${head}<p class="muted">There's no open spot left this week. Every day left already has ${name}, or its time has passed.</p>
        <div class="setup-nav"><button class="ghost" data-act="closeModal">Close</button><button class="primary" data-act="plGone" ${data}>Let it go</button></div>`;
    }
    const rows = mvs.list.map((x, i) => {
      const sub = x.kind ? `${KIND[x.kind]}, open` : [x.n ? `${plural(x.n, 'block')} that day` : 'Nothing else that day', x.work ? 'during work' : '', x.room ? '' : 'already has an extra block'].filter(Boolean).join(' · ');
      return `<button class="swap tight${i === mvs.i ? ' on' : ''}" role="radio" aria-checked="${i === mvs.i}" data-act="plPick" data-i="${i}"><span class="ck">${i === mvs.i ? '✓' : ''}</span><span class="grow"><b>${esc(cap(whenName(x.day, x.part)))}</b><small>${esc(sub)}</small></span>${x.best ? '<span class="chip-s accent">Suggested</span>' : ''}</button>`;
    }).join('');
    const pick = mvs.list[mvs.i];
    return `${head}<p class="muted small">Open spots left this week. A day can take one extra block.</p><div role="radiogroup" aria-label="New spot" class="pl-spots">${rows}</div>
      <button class="swap tight pl-sw${mvs.short ? ' on' : ''}" role="switch" aria-checked="${!!mvs.short}" data-act="plMvShort"><span class="grow"><b>Do the short version there</b><small>${esc(sh || 'Any shorter amount counts in full')}</small></span><span class="ck">${mvs.short ? '✓' : ''}</span></button>
      <div class="setup-nav"><button class="ghost" data-act="closeModal">Cancel</button><button class="primary" data-act="plMoveGo">Move to ${esc(whenName(pick.day, pick.part))}</button></div>
      ${!b.done ? `<button class="ghost block" style="margin-top:8px" data-act="plGone" ${data}>Let it go this week instead</button>` : ''}`;
  }
  const swapSheet = html => { const s = $('#modal-root .sheet'); if (s) s.innerHTML = html; };
  function letGo(list) {
    if (!list.length) return;
    const ws = list[0].ws, w = WK(ws), ids = list.map(b => b.id);
    ids.forEach(id => { if (!w.gone.includes(id)) w.gone.push(id); });
    fresh(); A.save(); A.closeModal(); A.render();
    toast(`Let go. ${list.length === 1 ? 'It doesn\'t' : 'They don\'t'} count against you.`, 'Undo', () => { WK(ws).gone = WK(ws).gone.filter(x => !ids.includes(x)); fresh(); A.save(); A.render(); });
  }
  function setShort(list, on) {
    if (!list.length) return;
    const w = WK(list[0].ws);
    list.forEach(b => { w.short = w.short.filter(x => x !== b.id); if (on) w.short.push(b.id); });
    fresh(); A.save();
  }

  /* ---------- setting up the plan ---------- */
  let ed = null; // the plan being edited: { slots, spots, opt, auto, dirty }
  let cell = null; // the spot open in the cell sheet: { d, p }
  function startEdit(from) {
    const v = latest();
    ed = { slots: cleanSlots(v).map(s => ({ id: s.id, h: s.h, dow: s.dow, part: s.part })).filter(s => live(s.h)), spots: cleanSpots(v).map(s => ({ dow: s.dow, part: s.part, kind: s.kind })), opt: clone(isObj(P().opt) ? P().opt : {}), auto: P().auto !== false, dirty: false };
    if (from) wv.from = from;
    A.addView('plansetup', setupHTML, wv.from === 'habits' ? 'habits' : 'today');
    if (A.modalOpen()) A.closeModal();
    A.go('plansetup');
  }
  const edOpt = id => opt(id, ed.opt);
  function cellHTML(d, p) {
    const hs = ed.slots.filter(s => s.dow === d && s.part === p).map(s => live(s.h)).filter(Boolean), sp = ed.spots.find(s => s.dow === d && s.part === p);
    const work = p === 'pm' && A.active('clock').some(h => arr(h.workdays).includes((d + 1) % 7));
    const label = `${DAYS[d]} ${PNAME[p].toLowerCase()}: ${hs.length ? hs.map(h => h.name).join(', ') : sp ? KIND[sp.kind] : work ? 'work, nothing planned' : 'nothing planned'}`;
    const inner = hs.length ? hs.map(h => `<span class="pl-cn">${esc(h.name)}</span>`).join('') : sp ? `<span class="pl-ck">${A.glyph(sp.kind === 'off' ? '🌙' : '🔄')} ${KIND[sp.kind]}</span>` : work ? '<span class="pl-cw">Work</span>' : '<span class="pl-cp" aria-hidden="true">+</span>';
    return `<button class="pl-cell${hs.length ? ' on' : sp ? ' spot' : ''}" data-act="plCell" data-d="${d}" data-p="${p}" aria-label="${esc(label)}. Change">${inner}</button>`;
  }
  function setupHTML() {
    if (!ed) startEditQuiet();
    const builds = A.active('build');
    const back = `<button class="back" data-act="plSetupBack">‹ ${isOn() ? 'Week plan' : wv.from === 'habits' ? 'Habits' : 'Today'}</button>`;
    if (!builds.length) {
      return `${back}<div class="hdr"><div><h1>Plan your week</h1></div></div>${A.emptyHTML('🌱', 'Add a habit first', 'A week plan puts your good habits, like a workout or study time, on days of the week.', '<button class="primary" data-act="openAdd">Add a habit</button>')}`;
    }
    const counts = {};
    ed.slots.forEach(s => { if (live(s.h)) counts[s.h] = (counts[s.h] || 0) + 1; });
    const inPlan = Object.keys(counts).map(live).filter(Boolean);
    const grid = `<div class="pl-grid"><span></span>${PARTS.map(p => `<span class="pl-gh">${PNAME[p]}</span>`).join('')}
      ${DAYS.map((n, d) => `<b class="pl-gd">${DSHORT[d]}</b>${PARTS.map(p => cellHTML(d, p)).join('')}`).join('')}</div>`;
    const goals = inPlan.map(h => `${esc(h.name)} ${counts[h.id]}`).join(' · ');
    const rows = inPlan.map(h => {
      const o = edOpt(h.id), sub = [o.len ? `${o.len} min` : 'No length set', `Short: ${o.short || h.swap || 'any shorter amount'}`, o.parts.length ? `Parts: ${o.parts.join(', ')}` : ''].filter(Boolean).join(' · ');
      return `<button class="hrow" data-act="plOpt" data-h="${esc(h.id)}">${A.ico(h.icon)}<span class="grow"><b>${esc(h.name)}</b><small>${esc(sub)}</small></span><span class="chev" aria-hidden="true">›</span></button>`;
    }).join('');
    return `${back}<div class="hdr"><div><div class="eyebrow">${isOn() ? 'Changes count from today' : 'Your habits, by day'}</div><h1>Plan your week</h1></div></div>
      <p class="muted small" style="margin-top:-6px">Tap a spot to put habits there, or keep it open for catching up. Start small: a plan you keep beats a full one.</p>
      ${grid}
      <p class="small pl-goals">${goals ? `Weekly goals: <b>${goals}</b>.` : 'Nothing planned yet.'} ${ed.spots.length ? `${plural(ed.spots.length, 'catch-up spot')}.` : 'No catch-up spots yet. A night off or some flex time gives missed blocks somewhere to go.'}</p>
      ${rows ? `<div class="lbl" style="margin:14px 4px 6px">Length, short version and parts</div><div class="card list-card">${rows}</div>` : ''}
      <div class="card list-card"><button class="swap tight pl-sw${ed.auto ? ' on' : ''}" role="switch" aria-checked="${ed.auto}" data-act="plAuto" style="margin:8px 0"><span class="grow"><b>Move missed blocks for me</b><small>${ed.auto ? 'They move to the next open spot, and Today tells you where.' : 'Stepwise asks before moving anything.'}</small></span><span class="ck">${ed.auto ? '✓' : ''}</span></button></div>
      <button class="primary block" data-act="plSave" style="margin-top:6px">Save plan</button>
      ${isOn() ? '<button class="ghost block" style="margin-top:8px" data-act="plOff">Turn off the week plan</button>' : ''}`;
  }
  function startEditQuiet() {
    const v = latest();
    ed = { slots: cleanSlots(v).map(s => ({ id: s.id, h: s.h, dow: s.dow, part: s.part })), spots: cleanSpots(v).map(s => ({ dow: s.dow, part: s.part, kind: s.kind })), opt: clone(isObj(P().opt) ? P().opt : {}), auto: P().auto !== false, dirty: false };
  }
  function cellSheetHTML() {
    const { d, p } = cell, here = ed.slots.filter(s => s.dow === d && s.part === p), sp = ed.spots.find(s => s.dow === d && s.part === p);
    const hs = A.active('build');
    const rows = hs.map(h => {
      const on = here.some(s => s.h === h.id), other = !on ? ed.slots.find(s => s.dow === d && s.h === h.id) : null;
      return `<button class="swap tight${on ? ' on' : ''}" role="checkbox" aria-checked="${on}" data-act="plCellH" data-h="${esc(h.id)}"${other ? ' disabled' : ''}>${A.ico(h.icon)}<span class="grow"><b>${esc(h.name)}</b>${other ? `<small>Already on ${DAYS[d]} ${PNAME[other.part].toLowerCase()}</small>` : ''}</span><span class="ck">${on ? '✓' : ''}</span></button>`;
    }).join('');
    const k = here.length ? '' : sp ? sp.kind : '';
    return `<h2>${DAYS[d]} ${PNAME[p].toLowerCase()}</h2><p class="muted small">Pick what goes here. A habit can be on a day only once.</p>${rows}
      <div class="lbl" style="margin-top:16px">Or keep it open for catching up</div>
      <div class="seg">${[['', 'Neither'], ['off', 'Night off'], ['flex', 'Flex']].map(([x, l]) => `<button class="${k === x ? 'on' : ''}" data-act="plCellK" data-k="${x}" aria-pressed="${k === x}">${l}</button>`).join('')}</div>
      <p class="muted small">Missed blocks move to catch-up spots first.</p>
      <div class="setup-nav"><button class="primary" data-act="plCellDone">Done</button></div>`;
  }
  function optSheet(id) {
    const h = A.H(id), o = edOpt(id);
    A.modal(`<div class="pl-donehd">${A.ico(h.icon, 'lg')}<div><h2>${esc(h.name)}</h2><div class="muted small">In your week plan</div></div></div>
      <label class="fld"><span>How long, in minutes (optional)</span><input id="po-len" type="number" inputmode="numeric" min="0" max="600" value="${o.len || ''}" placeholder="60"></label>
      <label class="fld"><span>Short version, for rough days</span><input id="po-short" maxlength="80" value="${esc(o.short || h.swap || '')}" placeholder="10 practice problems"></label>
      <label class="fld"><span>Parts to take turns between (optional)</span><input id="po-parts" maxlength="140" value="${esc(o.parts.join(', '))}" placeholder="F.E., BCxP"></label>
      <p class="muted small" style="margin-top:-4px">Separate them with commas. Stepwise suggests the part with the fewest sessions this week.</p>
      <button class="swap tight pl-sw${o.ask ? ' on' : ''}" role="switch" aria-checked="${o.ask}" data-act="plAsk" id="po-ask"><span class="grow"><b>Ask for the next step when done</b><small>It shows on the next block and in its reminder.</small></span><span class="ck">${o.ask ? '✓' : ''}</span></button>
      <div class="setup-nav"><button class="ghost" data-act="closeModal">Cancel</button><button class="primary" data-act="plOptSave" data-h="${esc(id)}">Save</button></div>`);
  }
  // Each planned habit's weekly goal follows the plan: days a week, held there instead of growing on its own.
  function syncGoals(slots) {
    const t = today(), counts = {}, changed = [];
    slots.forEach(s => { counts[s.h] = (counts[s.h] || 0) + 1; });
    Object.keys(counts).forEach(id => {
      const h = live(id);
      if (!h) return;
      const n = Math.min(7, counts[id]), pl = A.calc.planFor(h, t), g = A.goalFor(h, t);
      if (!g) return;
      // Days a week that grow on their own stop growing; minutes that grow keep growing.
      const byDays = h.type === 'check' || (pl && pl.grow === 'days');
      if (byDays && (g.perWeek !== n || (pl && pl.step > 0))) A.setGoal(h.id, n, true);
      else if (!byDays && g.perWeek !== n) A.setGoal(h.id, n, false, true);
      else return;
      changed.push(`${h.name} ${n} a week`);
    });
    return changed;
  }
  function savePlan() {
    const slots = ed.slots.filter(s => live(s.h));
    if (!slots.length) return toast('Put at least one habit on a day first');
    const p = PW(), t = today();
    const kept = blocks(weekStart(t)).filter(b => b.base === t && (b.done || b.gone) && !slots.some(s => s.dow === dowOf(t) && s.h === b.h.id));
    if (kept.length) p.held = Object.assign({}, isObj(p.held) ? p.held : {}, { [t]: kept.map(b => ({ id: b.id, h: b.h.id, dow: dowOf(t), part: b.basePart })) });
    p.tpl = versions().filter(v => v.from < t).concat({ from: t, slots: slots.map(s => ({ id: s.id, h: s.h, dow: s.dow, part: s.part })), spots: ed.spots.map(s => ({ dow: s.dow, part: s.part, kind: s.kind })) });
    if (!isDay(p.start)) p.start = t;
    if (!p.on && isDay(p.offAt) && p.offAt < t) p.gaps = arr(p.gaps).concat({ from: p.offAt, to: t });
    delete p.offAt;
    p.on = true;
    delete p.no;
    p.auto = ed.auto;
    p.opt = ed.opt;
    fresh();
    const changed = syncGoals(slots);
    p.synced = t;
    refreshNext();
    A.save();
    ed = null;
    wv.ws = null;
    A.addView('week', weekHTML, wv.from === 'habits' ? 'habits' : 'today');
    A.go('week');
    toast(changed.length ? `Plan saved. Weekly goals now match it: ${changed.join(', ')}.` : 'Plan saved');
  }

  /* ---------- weekly review (life.js) ---------- */
  function reviewCard(ws) {
    if (!isOn() || addDays(ws, 6) < P().start) return '';
    const ts = totals(ws);
    if (!ts.length) return '';
    const rows = ts.map(x => {
      const pc = opt(x.h.id).parts.length ? partCounts(x.h, ws) : null;
      const notes = [x.short ? `${x.short} short` : '', x.moved ? `${x.moved} moved` : '', x.gone ? `${x.gone} let go` : '', pc ? Object.entries(pc).map(([k, v]) => `${k} ${v}`).join(', ') : ''].filter(Boolean).join(' · ');
      return `<div class="hrow">${A.ico(x.h.icon)}<span class="grow"><b>${esc(x.h.name)}</b>${notes ? `<small>${esc(notes)}</small>` : ''}</span><b class="pl-of">${x.done} of ${x.planned}</b></div>`;
    }).join('');
    return `<div class="card list-card"><div class="lbl" style="margin:12px 0 0">Week plan</div>${rows}<p class="muted small" style="margin:4px 0 12px">Moved blocks and short versions count in full.</p></div>`;
  }
  const verAt = k => verOn(k) || latest();
  function freeCell(v, h, prefer) {
    // The quietest day without this habit, at the part of the day it usually has.
    const slots = cleanSlots(v), parts = [prefer].concat(PARTS.filter(x => x !== prefer));
    const days = [0, 1, 2, 3, 4, 5, 6].filter(d => !slots.some(s => s.dow === d && s.h === h.id)).sort((a, c) => slots.filter(s => s.dow === a).length - slots.filter(s => s.dow === c).length || a - c);
    for (const d of days) for (const p of parts) {
      if (slots.some(s => s.dow === d && s.part === p) || cleanSpots(v).some(s => s.dow === d && s.part === p)) continue;
      if (p === 'pm' && A.active('clock').some(c => arr(c.workdays).includes((d + 1) % 7))) continue;
      return { dow: d, part: p };
    }
    return null;
  }
  // Suggestions for the weekly review of week ws. Each is about the plan that week had; a yes changes the plan from
  // next Monday. One you've answered stays, marked, until the review is over.
  function suggestions(ws) {
    if (!isOn() || addDays(ws, -1) < P().start) return [];
    const nudge = isObj(P().nudge) ? P().nudge : {}, out = [], prev = addDays(ws, -7), prev2 = addDays(ws, -14), next = addDays(weekStart(today()), 7);
    const v = verAt(next), vw = verOn(addDays(ws, 6)) || v, nextSlots = cleanSlots(v);
    // A block that keeps moving: offer the place it moves to most, if that place is free in the plan (not another
    // block, and not a catch-up spot, which stays open). Otherwise offer the plan editor.
    cleanSlots(vw).forEach(s => {
      const h = live(s.h), key = `home:${s.id}:${ws}`;
      if (!h || (!nudge[key] && !nextSlots.some(x => x.id === s.id && x.dow === s.dow && x.part === s.part))) return;
      const ms = [ws, prev, prev2].map(w => { const m = wkR(w).mv; return isObj(m) && isObj(m[s.id]) && !m[s.id].did ? m[s.id] : null; });
      if (ms.some(m => !m)) return;
      const free = (dow, pt) => !(dow === s.dow && pt === s.part) && !cleanSpots(v).some(x => x.dow === dow && x.part === pt)
        && !nextSlots.some(x => x.id !== s.id && x.dow === dow && (x.h === s.h || x.part === pt));
      const tally = {};
      ms.forEach(m => { const dow = dowOf(m.day); if (free(dow, m.part)) { const k = `${dow}:${m.part}`; tally[k] = (tally[k] || 0) + 1; } });
      const best = Object.entries(tally).sort((x, c) => c[1] - x[1])[0];
      const text = `${DAYS[s.dow]}'s ${h.name} has moved 3 weeks in a row. ${DAYS[s.dow]}s may be too full. Give it a new home?`;
      if (!best) { out.push({ key, state: nudge[key], text, yes: 'Change the plan', no: `Keep ${DAYS[s.dow]}`, data: { edit: 1 } }); return; }
      const [dw, pt] = best[0].split(':'), dow = +dw;
      out.push({ key, state: nudge[key], text, yes: `Move it to ${DAYS[dow]} ${PNAME[pt].toLowerCase()}s`, no: `Keep ${DAYS[s.dow]}`, data: { s: s.id, d: dow, p: pt } });
    });
    totals(ws).forEach(x => {
      const y = totals(prev).find(z => z.h.id === x.h.id);
      if (!y || !x.planned || !y.planned) return;
      const n = cleanSlots(vw).filter(s => s.h === x.h.id).length, more = `more:${x.h.id}:${ws}`, less = `less:${x.h.id}:${ws}`;
      if (nudge[more] || (x.done === x.planned && y.done === y.planned && !x.gone && !y.gone && n < 7)) {
        out.push({ key: more, state: nudge[more], text: `${x.h.name}: ${x.done} of ${x.planned} for two weeks running. Ready for one more?`, yes: 'Add one from next week', no: 'Not yet', data: { h: x.h.id, more: 1 } });
      } else if (nudge[less] || (x.planned >= 2 && y.planned >= 2 && x.done * 2 <= x.planned && y.done * 2 <= y.planned && n > 1)) {
        out.push({ key: less, state: nudge[less], text: `${x.h.name}: ${x.done} of ${x.planned} this week and ${y.done} of ${y.planned} the week before. A smaller plan you keep beats a bigger one you don't. Plan one less?`, yes: 'Plan one less from next week', no: 'Keep it', data: { h: x.h.id, more: 0 } });
      }
    });
    return out;
  }
  function reviewSugg(ws) {
    return suggestions(ws).map(x => {
      const data = Object.entries(x.data).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('');
      return `<div class="card sugg up"><p style="margin-top:0">${esc(x.text)}</p>${x.state === 'done' ? '<span class="chip-s accent">Done ✓</span>' : x.state === 'no' ? '<span class="chip-s">Kept as it is</span>'
        : `<div class="row-btns" style="justify-content:flex-start"><button class="primary sm" data-act="plSug" data-key="${esc(x.key)}"${data}>${esc(x.yes)}</button><button class="ghost sm" data-act="plSugNo" data-key="${esc(x.key)}">${esc(x.no)}</button></div>`}</div>`;
    }).join('');
  }
  // A change from the weekly review starts next Monday, as a new version of the plan.
  function changeFromNextWeek(fn) {
    const p = PW(), from = addDays(weekStart(today()), 7), base = verAt(from);
    const v = { from, slots: cleanSlots(base).map(s => Object.assign({}, s)), spots: cleanSpots(base).map(s => Object.assign({}, s)) };
    const msg = fn(v);
    if (!msg) return '';
    p.tpl = versions().filter(x => x.from !== from).concat(v);
    fresh();
    refreshNext();
    return msg;
  }
  function applySugg(el) {
    const d = el.dataset;
    if (d.edit) {
      const p = PW();
      if (!isObj(p.nudge)) p.nudge = {};
      p.nudge[d.key] = 'done';
      A.save();
      return startEdit('habits');
    }
    const msg = changeFromNextWeek(v => {
      if (d.s) {
        const s = v.slots.find(x => x.id === d.s);
        if (!s) return '';
        s.dow = +d.d; s.part = d.p;
        return `From next week, ${live(s.h).name} is on ${DAYS[s.dow]} ${PNAME[s.part].toLowerCase()}s.`;
      }
      const h = live(d.h);
      if (!h) return '';
      const mine = v.slots.filter(s => s.h === h.id);
      if (d.more === '1') {
        const common = PARTS.slice().sort((a, c) => mine.filter(s => s.part === c).length - mine.filter(s => s.part === a).length)[0];
        const c = freeCell(v, h, common);
        if (!c) return '';
        v.slots.push({ id: A.uid(), h: h.id, dow: c.dow, part: c.part });
        return `From next week, there's one more ${h.name}, on ${DAYS[c.dow]} ${PNAME[c.part].toLowerCase()}s.`;
      }
      // One less: the one that moved or was let go most over the last weeks, else the last in the week.
      const ws = weekStart(today()), score = s => [0, 1, 2, 3].reduce((n, i) => { const w = wkR(addDays(ws, -7 * i)); return n + (isObj(w.mv) && w.mv[s.id] ? 1 : 0) + (arr(w.gone).includes(s.id) ? 1 : 0); }, 0);
      const drop = mine.slice().sort((a, c) => score(c) - score(a) || c.dow - a.dow)[0];
      if (!drop || mine.length < 2) return '';
      v.slots = v.slots.filter(s => s.id !== drop.id);
      return `From next week, ${h.name} is off ${DAYS[drop.dow]}s.`;
    });
    if (!msg) return toast("That didn't fit the plan. Change it in Week plan instead.");
    const p = PW();
    if (!isObj(p.nudge)) p.nudge = {};
    p.nudge[d.key] = 'done';
    A.save(); A.render(); toast(msg);
  }

  /* ---------- for reminders.js ---------- */
  // A planned habit's reminder waits until the day of its next open block: the last day to skip, or '' for none.
  function skipUntil(h, k) {
    if (!owns(h)) return '';
    const d = openDays(h, k)[0];
    return !d ? addDays(k, 13) : d > k ? addDays(d, -1) : '';
  }
  // The days with a block of habit h still to do, in the two weeks from day k.
  function openDays(h, k) {
    const out = [];
    for (let i = 0; i < 14; i++) {
      const d = addDays(k, i), ws = weekStart(d);
      if (ws <= weekStart(today()) ? blocks(ws).some(b => b.h.id === h.id && b.day === d && !b.gone && !b.done) : slotsOn(d).some(s => s.h === h.id)) out.push(d);
    }
    return out;
  }

  /* ---------- registration ---------- */
  A.addView('week', weekHTML, 'today');
  A.addView('plansetup', setupHTML, 'today');
  function openWeek(from) {
    wv.from = from || (A.view === 'habits' || A.view === 'habit' ? 'habits' : 'today');
    wv.ws = null;
    A.addView('week', weekHTML, wv.from === 'habits' ? 'habits' : 'today');
    if (A.modalOpen()) A.closeModal();
    A.go('week');
  }
  A.addActs({
    plWeek: el => openWeek(el.dataset.from),
    plWk: el => { wv.ws = el.dataset.ws; A.render(); },
    plEdit: el => startEdit(el.dataset.from),
    plNo: () => { PW().no = true; A.save(); A.render(); toast("OK. It's under Habits if you want it later."); },
    plDone: el => { const b = bOf(el); A.closeModal(); if (b && !b.done && !b.gone) didIt(b); },
    plUndo: el => {
      const b = bOf(el);
      if (!b || b.h.type !== 'check') return;
      delete b.h.days[b.day]; fresh(); A.save(); A.closeModal(); A.render();
      toast(`${b.h.name} marked not done`, 'Undo', () => { b.h.days[b.day] = 1; A.save(); A.render(); });
    },
    plStart: el => { const b = bOf(el); if (b) A.run('timerStart', { h: b.h.id }); },
    plStop: el => { const b = bOf(el); if (!b) return; A.run('timerStop', { h: b.h.id }); fresh(); const nb = findB(b.ws, b.id); if (nb && nb.done && opt(b.h.id).ask) openDone(nb); },
    plShort: el => { const b = bOf(el); if (!b) return; setShort([b], true); A.closeModal(); A.render(); toast(`${b.h.name}: short version today. It counts in full.`); },
    plFull: el => { const b = bOf(el); if (!b) return; setShort([b], false); A.closeModal(); A.render(); },
    plBlock: el => { const b = bOf(el); if (b) blockSheet(b); },
    plMove: el => {
      if (el.dataset.id === '') {
        // More than one block today: pick which one first.
        const open = blocks(weekStart(today())).filter(b => b.day === today() && !b.gone && !b.done);
        swapSheet(`<h2>Which one?</h2>${open.map(b => `<button class="swap tight" data-act="plMove" data-id="${esc(b.id)}" data-ws="${b.ws}">${A.ico(b.h.icon)}<span class="grow"><b>${esc(b.h.name)}</b><small>${esc(PNAME[b.part])}</small></span></button>`).join('')}<button class="ghost block" style="margin-top:12px" data-act="closeModal">Cancel</button>`);
        return;
      }
      const b = bOf(el);
      if (b) moveSheet(b);
    },
    plPick: el => { mvs.i = +el.dataset.i; swapSheet(moveHTML()); },
    plMvShort: () => { mvs.short = !mvs.short; swapSheet(moveHTML()); },
    plMoveGo: () => {
      const b = findB(mvs.ws, mvs.id), to = mvs.list[mvs.i];
      if (!b || !to) return A.closeModal();
      place(b, to, false);
      setShort([findB(b.ws, b.id)], !!mvs.short);
      A.closeModal(); A.render();
      toast(`${b.h.name} moved to ${whenName(to.day, to.part)}`);
    },
    plPlace: el => { const b = bOf(el); if (!b) return; place(b, { day: el.dataset.d, part: el.dataset.p }, false); A.save(); A.render(); toast(`${b.h.name} moved to ${whenName(el.dataset.d, el.dataset.p)}`); },
    plSeen: el => { const w = WK(el.dataset.ws), m = w.mv[el.dataset.id]; if (m) m.seen = true; fresh(); A.save(); A.render(); },
    plGone: el => { const b = bOf(el); if (b) letGo([b]); },
    plGoneAll: () => letGo(blocks(weekStart(today())).filter(b => b.day === today() && !b.gone && !b.done)),
    plBack: el => { const b = bOf(el); if (!b) return; const w = WK(b.ws); w.gone = w.gone.filter(x => x !== b.id); fresh(); A.save(); A.closeModal(); A.render(); toast(`${b.h.name} is back in the plan`); },
    plDay: () => daySheet(),
    plRough: () => { const open = blocks(weekStart(today())).filter(b => b.day === today() && !b.gone && !b.done); setShort(open, true); A.closeModal(); A.render(); toast('Short versions today. They count in full.'); },
    plBusy: () => {
      const open = blocks(weekStart(today())).filter(b => b.day === today() && !b.gone && !b.done), moved = [], stuck = [];
      open.forEach(b0 => { const b = findB(b0.ws, b0.id), sp = spotsFor(b, { auto: true, notToday: true })[0]; if (sp) { place(b, sp, false); moved.push(`${b.h.name} to ${whenName(sp.day, sp.part)}`); } else stuck.push(b.h.name); });
      A.save(); A.closeModal(); A.render();
      toast(moved.length ? `Moved ${moved.join(', ')}.${stuck.length ? ` No room left for ${stuck.join(', ')}.` : ''}` : 'No open spot left this week. Try a short version, or let it go.');
    },
    plPart: el => { if (!ds) return; ds.part = el.dataset.p; swapSheet(doneHTML()); },
    plStepSave: el => saveStep(!!el.dataset.skip),
    plCell: el => { cell = { d: +el.dataset.d, p: el.dataset.p }; A.modal(cellSheetHTML()); },
    plCellH: el => {
      const id = el.dataset.h, { d, p } = cell, on = ed.slots.some(s => s.dow === d && s.part === p && s.h === id);
      if (on) ed.slots = ed.slots.filter(s => !(s.dow === d && s.part === p && s.h === id));
      else {
        ed.slots = ed.slots.filter(s => !(s.dow === d && s.h === id));
        ed.slots.push({ id: A.uid(), h: id, dow: d, part: p });
        ed.spots = ed.spots.filter(s => !(s.dow === d && s.part === p));
      }
      ed.dirty = true; swapSheet(cellSheetHTML());
    },
    plCellK: el => {
      const k = el.dataset.k, { d, p } = cell;
      ed.spots = ed.spots.filter(s => !(s.dow === d && s.part === p));
      if (k) { ed.spots.push({ dow: d, part: p, kind: k }); ed.slots = ed.slots.filter(s => !(s.dow === d && s.part === p)); }
      ed.dirty = true; swapSheet(cellSheetHTML());
    },
    plCellDone: () => { A.closeModal(); A.render(); },
    plOpt: el => optSheet(el.dataset.h),
    plAsk: el => { const on = el.getAttribute('aria-checked') !== 'true'; el.setAttribute('aria-checked', String(on)); el.classList.toggle('on', on); el.querySelector('.ck').textContent = on ? '✓' : ''; },
    plOptSave: el => {
      const id = el.dataset.h, len = Math.round(Number($('#po-len').value) || 0), short = $('#po-short').value.trim();
      const parts = [...new Set($('#po-parts').value.split(',').map(x => x.trim().slice(0, 30)).filter(Boolean))].slice(0, 6);
      const ask = $('#po-ask').getAttribute('aria-checked') === 'true', h = A.H(id);
      ed.opt[id] = { len: Math.max(0, Math.min(600, len)), short: short === (h && h.swap) ? '' : short, parts, ask };
      ed.dirty = true; A.closeModal(); A.render();
    },
    plAuto: () => { ed.auto = !ed.auto; ed.dirty = true; A.render(); },
    plSave: () => savePlan(),
    plSetupBack: () => {
      const leave = () => { ed = null; A.go(isOn() ? 'week' : wv.from === 'habits' ? 'habits' : 'today'); };
      if (ed && ed.dirty) A.confirmModal('Leave without saving?', '<p>Your changes to the plan will be lost.</p>', 'Leave', leave);
      else leave();
    },
    plOff: () => A.confirmModal('Turn off the week plan?', '<p>Your habits go back to their usual cards on Today. The plan is kept, so you can turn it back on by saving it again. Weekly goals stay where they are.</p>', 'Turn off', () => { PW().on = false; PW().offAt = today(); ed = null; fresh(); A.save(); A.go('today'); toast('Week plan is off'); }),
    plSug: el => applySugg(el),
    plSugNo: el => { const p = PW(); if (!isObj(p.nudge)) p.nudge = {}; p.nudge[el.dataset.key] = 'no'; A.save(); A.render(); }
  });
  A.addHabitsTop(() => {
    let sub = 'Put your habits on days of the week';
    if (isOn()) { const ts = totals(weekStart(today())), p = ts.reduce((n, x) => n + x.planned, 0), d = ts.reduce((n, x) => n + x.done, 0); sub = p ? `${d} of ${p} done this week` : 'Nothing planned this week'; }
    return `<button class="hrow" data-act="plWeek" data-from="habits">${A.ico('🗓')}<span class="grow"><b>Week plan</b><small>${esc(sub)}</small></span><span class="chev" aria-hidden="true">›</span></button>`;
  });
  A.addHabitCard(h => {
    if (!owns(h)) return '';
    const ss = cleanSlots(nowVer()).filter(s => s.h === h.id).sort((a, c) => a.dow - c.dow || PI[a.part] - PI[c.part]);
    const t = totals(weekStart(today())).find(x => x.h.id === h.id);
    return `<div class="card list-card"><button class="hrow" data-act="plWeek" data-from="habits">${A.ico('🗓')}<span class="grow"><b>In your week plan</b><small>${esc(ss.map(s => `${DSHORT[s.dow]} ${PNAME[s.part].toLowerCase()}`).join(', '))}${t ? ` · ${t.done} of ${t.planned} this week` : ''}</small></span><span class="chev" aria-hidden="true">›</span></button></div>`;
  });
  A.addDayInfo(k => {
    if (!isOn() || k < P().start || k > addDays(weekStart(today()), 13)) return [];
    const t = today(), out = [];
    blocks(weekStart(k)).forEach(b => {
      if (b.day === k) {
        const s = b.gone ? 'Let go' : b.done ? (b.short ? 'Done, short version' : 'Done') : b.moved && !b.did ? `Moved here from ${DAYS[dowOf(b.base)]}${k < t ? ', not done' : ''}` : k < t ? 'Not done' : 'Planned';
        out.push({ icon: '🗓', t: `Week plan: ${b.h.name}, ${PNAME[b.part].toLowerCase()}`, s });
      } else if (b.base === k && b.moved && !b.did) out.push({ icon: '🗓', t: `Week plan: ${b.h.name}, ${PNAME[b.basePart].toLowerCase()}`, s: `Moved to ${whenName(b.day, b.part)}` });
    });
    return out;
  });
  A.onDo(want => { if (want === 'week') openWeek('today'); });

  A.planner = { isOn, owns, blocks, totals, settle, reviewCard, reviewSugg, skipUntil, openDays, spotsFor };
})();
