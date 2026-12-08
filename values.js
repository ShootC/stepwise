/* Stepwise: values (from Acceptance and Commitment Therapy). A five-minute exercise in the life plan: pick three to
   five values and write one line on what living each one looks like. Habits and life goals can be linked to one,
   and the values show up where they help most: habit pages, SOS, the slip walk-through and Today's
   "Why I'm doing this" card.
   Saved as S.values = { list: [{ id, name, why }], t }. A habit's link is h.value; a life goal's is g.value.
   Nothing is written until the exercise is saved, so opening the app never changes stored data. */
(function () {
  'use strict';
  const A = window.Stepwise;
  if (!A) return;
  const { esc, toast, closeModal, plural } = A;
  const $ = s => document.querySelector(s);

  // Same choices as Grow → Philosophy → "My values", so picks made there carry over.
  const OPTIONS = ['Honesty', 'Family', 'Health', 'Self-control', 'Kindness', 'Courage', 'Fairness', 'Freedom', 'Responsibility', 'Friendship', 'Learning', 'Hard work', 'Patience', 'Loyalty', 'Peace of mind', 'Being of service', 'Creativity', 'Gratitude', 'Independence', 'Financial security', 'Humor'];
  const HINT = {
    'Honesty': "I tell the truth, even when it's awkward",
    'Family': "I'm present at dinner, phone away",
    'Health': 'I look after my body so it lasts',
    'Self-control': 'I pause before I act on an urge',
    'Kindness': 'I go easy on people, including me',
    'Courage': 'I do the hard thing instead of avoiding it',
    'Fairness': "I treat people the way I'd want to be treated",
    'Freedom': 'No habit gets to decide for me',
    'Responsibility': 'I keep my word and own my mistakes',
    'Friendship': 'I reach out first and show up',
    'Learning': 'I stay curious and try new things',
    'Hard work': 'I finish what I start',
    'Patience': 'I give change time to work',
    'Loyalty': 'I stand by the people who stand by me',
    'Peace of mind': 'I keep my days calm and simple',
    'Being of service': 'I help someone in a small way each day',
    'Creativity': 'I make things, even small ones',
    'Gratitude': "I notice what's going right",
    'Independence': 'I rely on myself, not on a substance',
    'Financial security': 'I spend on what matters and save the rest',
    'Humor': "I don't take every setback so seriously"
  };
  const MAX = 5;

  /* ---------- stored values ---------- */
  const list = () => {
    const v = A.S.values;
    return v && typeof v === 'object' && Array.isArray(v.list) ? v.list.filter(x => x && x.id && x.name) : [];
  };
  const byId = id => (id ? list().find(x => x.id === id) || null : null);
  const forHabit = h => (h ? byId(h.value) : null);
  const nameOf = id => { const v = byId(id); return v ? v.name : ''; };
  const line = (v, strong) => `<li${strong ? ' class="on"' : ''}><b>${esc(v.name)}</b>${v.why ? `<span>${esc(v.why)}</span>` : ''}</li>`;

  /* ---------- the exercise ---------- */
  let ex = null; // { step, sel: [names], why: { name: text }, ids: { name: id }, from, pre }

  // Picks and "why" lines from Grow → Philosophy → "My values", if that tool was done. Lines written there as
  // "Family: ..." are matched to the value they name.
  function fromGrow() {
    const g = A.S.grow, p = g && g.plans && g.plans.values, a = p && p.ans;
    if (!a) return { sel: [], why: {} };
    const raw = Array.isArray(a.values) ? a.values : a.values ? [a.values] : [];
    const sel = raw.filter(x => x && x !== '__other').map(String);
    if (raw.includes('__other') && a.values__other) String(a.values__other).split(',').map(x => x.trim()).filter(Boolean).forEach(x => sel.push(x.slice(0, 30)));
    const why = {};
    String(a.why || '').split(/\n+/).forEach(s => {
      const m = s.match(/^\s*([^:]{1,40}):\s*(.+)$/);
      const n = m && sel.find(x => x.toLowerCase() === m[1].trim().toLowerCase());
      if (n && !why[n]) why[n] = m[2].trim().slice(0, 140);
    });
    return { sel: [...new Set(sel)].slice(0, MAX), why };
  }
  function start(from) {
    const cur = list();
    if (cur.length) {
      ex = { step: 0, sel: cur.map(v => v.name), why: {}, ids: {}, from, pre: false };
      cur.forEach(v => { ex.why[v.name] = v.why || ''; ex.ids[v.name] = v.id; });
    } else {
      const g = fromGrow();
      ex = { step: 0, sel: g.sel, why: g.why, ids: {}, from, pre: g.sel.length > 0 };
    }
    if (A.modalOpen()) closeModal();
    A.addView('values', valuesHTML, from === 'today' ? 'today' : 'habits');
    A.go('values'); window.scrollTo(0, 0);
  }
  function leave() {
    const to = ex ? ex.from : 'life';
    ex = null;
    A.go(to || 'life'); window.scrollTo(0, 0);
  }
  function valuesHTML() {
    if (!ex) return A.emptyHTML('🧭', 'Nothing open here', 'This exercise closed. Your values are on the Habits screen.', '<button class="primary" data-act="tab" data-tab="habits">Back to Habits</button>');
    const head = `<button class="back" data-act="valBack">‹ ${ex.step ? 'Back' : 'Cancel'}</button><div class="eyebrow" style="margin-top:10px">My values · step ${ex.step + 1} of 2</div><div class="tprog"><i style="width:${ex.step ? 100 : 50}%"></i></div>`;
    if (ex.step === 0) {
      const opts = OPTIONS.concat(ex.sel.filter(n => !OPTIONS.includes(n)));
      return `${head}<div class="card tstep"><h2>What matters most to you?</h2>
        <p class="muted small">A value is a direction you keep heading in, like a point on a compass. Unlike a goal, you never finish it. Three to five works best.${ex.pre ? ' Your picks from “My values” in Grow are already chosen.' : ''}</p>
        <div class="chips">${opts.map(n => `<button class="chip${ex.sel.includes(n) ? ' on' : ''}" data-act="valPick" data-v="${esc(n)}" aria-pressed="${ex.sel.includes(n)}">${esc(n)}</button>`).join('')}</div>
        <div class="valadd"><input id="val-own" maxlength="30" placeholder="Add your own"><button class="ghost sm" data-act="valAdd">Add</button></div>
        <p class="small muted" style="margin-bottom:0">${ex.sel.length ? `${ex.sel.length} of up to ${MAX} chosen` : 'None chosen yet'}</p></div>
        <div class="setup-nav"><button class="ghost" data-act="valBack">Cancel</button><button class="primary" data-act="valNext">Next</button></div>`;
    }
    return `${head}<div class="card tstep"><h2>What does living it look like?</h2>
      <p class="muted small">One line for each. Make it something you could actually see yourself doing.</p>
      ${ex.sel.map((n, i) => `<label class="fld"><span>${esc(n)}</span><input data-vw="${i}" maxlength="140" value="${esc(ex.why[n] || '')}" placeholder="${esc(HINT[n] || 'What I do when I live by this')}"></label>`).join('')}</div>
      <div class="setup-nav"><button class="ghost" data-act="valBack">Back</button><button class="primary" data-act="valSave">Save my values</button></div>`;
  }
  function save() {
    const S = A.S, old = list();
    S.values = Object.assign({}, S.values && typeof S.values === 'object' ? S.values : {}, {
      list: ex.sel.map(n => ({ id: ex.ids[n] || 'v' + A.uid().slice(1), name: n, why: String(ex.why[n] || '').trim() })),
      t: Date.now()
    });
    A.save();
    toast(old.length ? 'Values updated' : 'Values saved. Link them to your habits and goals.');
    leave();
  }

  document.addEventListener('input', e => {
    const i = e.target.dataset && e.target.dataset.vw;
    if (i != null && ex && ex.sel[+i] != null) ex.why[ex.sel[+i]] = e.target.value;
  });
  // A habit's value is saved by app.js (data-hb); redraw so the line above the picker matches.
  document.addEventListener('change', e => { if (e.target.dataset && e.target.dataset.hb === 'value' && A.view === 'habit') A.render(); });

  A.addView('values', valuesHTML, 'habits');
  A.addActs({
    valStart: el => start(el.dataset.from || A.view || 'life'),
    valPick: el => {
      if (!ex) return;
      const n = el.dataset.v, i = ex.sel.indexOf(n);
      if (i >= 0) ex.sel.splice(i, 1);
      else if (ex.sel.length >= MAX) return toast(`${MAX} is the most. Unpick one first.`);
      else ex.sel.push(n);
      A.render();
    },
    valAdd: () => {
      const inp = $('#val-own'), n = inp ? inp.value.trim().replace(/\s+/g, ' ').slice(0, 30) : '';
      if (!ex || !n) return toast('Type a value first');
      const have = ex.sel.find(x => x.toLowerCase() === n.toLowerCase()) || OPTIONS.find(x => x.toLowerCase() === n.toLowerCase());
      if (have && ex.sel.includes(have)) return toast('Already chosen');
      if (ex.sel.length >= MAX) return toast(`${MAX} is the most. Unpick one first.`);
      ex.sel.push(have || n);
      A.render();
    },
    valNext: () => {
      if (!ex) return;
      if (!ex.sel.length) return toast('Pick at least one');
      ex.step = 1; A.render(); window.scrollTo(0, 0);
    },
    valBack: () => { if (ex && ex.step) { ex.step = 0; A.render(); window.scrollTo(0, 0); } else leave(); },
    valSave: () => { if (ex && ex.sel.length) save(); }
  });

  /* ---------- where values show up ---------- */
  // Life plan: the card that holds them (life.js calls this).
  function lifeCard() {
    const l = list();
    if (!l.length) {
      return `<div class="card"><div class="lbl">My values</div><p class="small" style="margin-top:0">What matters most to you? Pick three to five values, so your habits and goals point somewhere. About 5 minutes.</p>
        <button class="primary sm" data-act="valStart" data-from="life">Choose my values</button></div>`;
    }
    const goals = (A.S.life && Array.isArray(A.S.life.goals) ? A.S.life.goals : []).filter(g => g && !g.done);
    const linked = v => {
      const hs = A.active().filter(h => h.value === v.id), gs = goals.filter(g => g.value === v.id);
      const bits = hs.map(h => h.name).concat(gs.length ? [plural(gs.length, 'goal')] : []);
      return bits.length ? `<small>${esc(bits.join(' · '))}</small>` : '';
    };
    return `<div class="card"><div class="steprow" style="align-items:center"><div class="lbl" style="margin:0">My values</div><button class="link small" data-act="valStart" data-from="life">Edit</button></div>
      <ul class="vals">${l.map(v => `<li><b>${esc(v.name)}</b>${v.why ? `<span>${esc(v.why)}</span>` : ''}${linked(v)}</li>`).join('')}</ul>
      <p class="small muted" style="margin-bottom:0">Link a habit to a value on its page, and a goal when you edit it.</p></div>`;
  }
  // A picker for a life goal's value (life.js goal editor).
  function selectHTML(sel, id) {
    const l = list();
    if (!l.length) return '';
    return `<label class="fld"><span>The value it serves</span><select id="${esc(id)}"><option value="">None</option>${l.map(v => `<option value="${esc(v.id)}"${v.id === sel ? ' selected' : ''}>${esc(v.name)}</option>`).join('')}</select></label>`;
  }
  // SOS and the slip walk-through: the habit's own value first, then the rest.
  function remindCard(h) {
    const l = list();
    if (!l.length) return '';
    const v = forHabit(h), order = v ? [v].concat(l.filter(x => x !== v)) : l;
    return `<div class="card"><div class="lbl">Remember what matters</div><ul class="vals">${order.map((x, i) => line(x, v && i === 0)).join('')}</ul></div>`;
  }

  A.addHabitCard(h => {
    const l = list(), v = forHabit(h);
    if (!l.length) {
      return `<div class="card"><div class="lbl">What it's for</div><p class="small muted" style="margin-top:0">Link this habit to something you care about. It helps on hard days.</p>
        <button class="ghost sm" data-act="valStart" data-from="habit">Choose my values</button></div>`;
    }
    return `<div class="card"><div class="lbl">What it's for</div>${v ? `<ul class="vals" style="margin-bottom:10px">${line(v, true)}</ul>` : ''}
      <label class="fld" style="margin:0"><span>${v ? 'Value' : 'Link it to one of your values'}</span><select data-hb="value" data-h="${h.id}"><option value=""${v ? '' : ' selected'}>None</option>${l.map(x => `<option value="${esc(x.id)}"${v && v.id === x.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label></div>`;
  });
  A.addSosCard(uh => remindCard(uh));
  A.addWhy(where => {
    const l = list();
    if (where !== 'today' || !l.length) return '';
    return `<div class="lbl" style="margin-top:12px">My values</div><div class="ychips">${l.map(v => `<span class="chip-s">${esc(v.name)}</span>`).join('')}</div>`;
  });

  A.values = { list, forHabit, nameOf, lifeCard, selectHTML, remindCard, start };
})();
