/* Stepwise Grow: paths of short lessons, hands-on tools, and the SOS anger option.
   Lesson content lives in content/<area>.json (see content/README.md). */
'use strict';
(function () {
  const A = window.Stepwise;
  if (!A || !A.content) return;
  const $ = (s, r = document) => r.querySelector(s);
  const { esc, toast, today, dayKey, plural, mmss, ringSVG, C } = A;

  const AREAS = [
    { id: 'anger', title: 'Anger toolkit', icon: '🔥' },
    { id: 'journal', title: 'Journaling', icon: '📓' },
    { id: 'mind', title: 'Mental health', icon: '🧠' },
    { id: 'eating', title: 'Eating well', icon: '🥗' },
    { id: 'money', title: 'Money', icon: '💵' },
    { id: 'communication', title: 'Communication', icon: '💬' },
    { id: 'assertive', title: 'Assertiveness', icon: '🛡️' },
    { id: 'philosophy', title: 'Philosophy and ethics', icon: '🏛️' },
    { id: 'sleep', title: 'Sleep', icon: '🌙' },
    { id: 'stress', title: 'Stress', icon: '🌊' },
    { id: 'focus', title: 'Focus', icon: '🎯' },
    { id: 'relationships', title: 'Closer relationships', icon: '❤️' },
    { id: 'run', title: 'Walk to run', icon: '🏃' }
  ].map(a => Object.assign({ ready: !!A.content.files[a.id] }, a));
  /* habits whose page links to a matching path */
  const HABIT_AREA = { caffeine: 'eating', junkfood: 'eating', fruitveg: 'eating', water: 'eating', eatout: 'money', extras: 'money', work: 'stress', metime: 'stress', journal: 'journal', selfhelp: 'mind', sleep: 'sleep', focustime: 'focus', connect: 'relationships', run: 'run', walk: 'run' };

  function G() {
    const S = A.S;
    if (!S.grow || typeof S.grow !== 'object') S.grow = {};
    const g = S.grow;
    if (!g.done || typeof g.done !== 'object') g.done = {};
    if (!g.plans || typeof g.plans !== 'object') g.plans = {};
    return g;
  }
  let cur = { area: null, lesson: null, tool: null, step: 0, ans: {}, back: { view: 'grow' }, finished: false, saved: '', timer: null, t0: 0 };
  const md = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(.+?)\*/g, '<i>$1</i>');
  const paras = s => String(s || '').split(/\n+/).filter(Boolean).map(x => `<p>${md(x)}</p>`).join('');
  const loading = '<div class="empty"><p class="muted">Loading…</p></div>';
  function need(id) {
    const c = A.content.get(id);
    if (!c) A.content.load(id).then(() => A.render()).catch(() => toast("Couldn't load that. Check your connection and try again."));
    return c;
  }
  function findTool(id) {
    for (const c of A.content.all()) { const t = (c.tools || []).find(x => x.id === id); if (t) return { c, t }; }
    return null;
  }
  const doneCount = c => c.lessons.filter(l => G().done[l.id]).length;

  /* ---------- shared cards ---------- */
  function quoteCard() {
    const qs = [], seen = new Set();
    A.content.all().forEach(c => (c.quotes || []).forEach(q => { const k = q.text.slice(0, 60); if (!seen.has(k)) { seen.add(k); qs.push(q); } }));
    if (!qs.length) return '';
    let h = 0; const s = today();
    for (let i = 0; i < s.length; i++) h = (h * 33 + s.charCodeAt(i)) >>> 0;
    const q = qs[h % qs.length];
    return `<div class="card qcard"><div class="lbl">Thought for today</div><p class="qtext">“${esc(q.text)}”</p>
      <div class="muted small">— ${esc(q.by)}, <i>${esc(q.work)}</i>${q.translator ? `, tr. ${esc(q.translator)}` : ''}</div></div>`;
  }
  function practiceCard(c) {
    const g = G(), n = c.lessons.length, d = doneCount(c), idx = c.lessons.findIndex(l => !g.done[l.id]);
    if (idx < 0) {
      return `<div class="card practice"><div class="lbl">${A.glyph(c.icon)} ${esc(c.title)}</div><p>You finished all ${n} lessons. The tools stay here whenever you need them.</p>
        <button class="ghost sm" data-act="tab" data-tab="grow">Pick your next path</button></div>`;
    }
    const next = c.lessons[idx];
    const todayDone = c.lessons.some(l => g.done[l.id] && dayKey(g.done[l.id]) === today());
    return `<div class="card practice"><div class="lbl">${todayDone ? "Today's lesson is done ✓" : "Today's practice"}</div>
      <div class="pc-top">${A.ico(c.icon)}<div class="grow"><div class="ptitle">${esc(next.title)}</div>
        <div class="muted small">${esc(c.title)} · lesson ${idx + 1} of ${n} · ${next.minutes} min${next.tool ? ' plus an exercise' : ''}</div></div></div>
      <div class="bar" style="margin:12px 0"><i style="width:${(d / n * 100).toFixed(1)}%"></i></div>
      <button class="${todayDone ? 'ghost' : 'primary'} block" data-act="growLesson" data-area="${c.id}" data-lesson="${next.id}">${todayDone ? 'Read ahead' : d ? 'Continue' : 'Start'}</button></div>`;
  }
  function planCards(c) {
    const g = G();
    return (c.tools || []).filter(t => t.save === 'plan' && g.plans[t.id]).map(t => {
      const ans = g.plans[t.id].ans || {};
      const rows = t.steps.filter(s => s.key && ans[s.key] != null && String(fmt(s, ans)).trim()).map(s => `<div class="jqa"><div class="muted small">${esc(s.title)}</div><div>${esc(fmt(s, ans))}</div></div>`).join('');
      return `<div class="card"><div class="lbl">${A.glyph(t.icon)} Your ${esc(t.title.toLowerCase())}</div>${rows}
        <button class="ghost block" style="margin-top:8px" data-act="growTool" data-tool="${t.id}" data-from="path">Edit</button></div>`;
    }).join('');
  }

  /* ---------- Grow home ---------- */
  function growHTML() {
    const ready = AREAS.filter(a => a.ready);
    if (ready.some(a => !A.content.get(a.id) && !A.content.failed(a.id))) A.content.loadAll().then(() => { if (A.view === 'grow') A.render(); });
    const g = G(), act = g.active && A.content.get(g.active);
    const rows = AREAS.map(a => {
      const c = a.ready && A.content.get(a.id);
      if (!a.ready) return `<div class="hrow soon">${A.ico(a.icon)}<span class="grow"><b>${esc(a.title)}</b><small>Coming soon</small></span><span class="chip-s">Soon</span></div>`;
      if (!c && A.content.failed(a.id)) return `<div class="hrow soon">${A.ico(a.icon)}<span class="grow"><b>${esc(a.title)}</b><small>Couldn't load. Check your connection.</small></span></div>`;
      return `<button class="hrow" data-act="growPath" data-area="${a.id}">${A.ico(a.icon)}<span class="grow"><b>${esc(a.title)}${g.active === a.id ? ' <span class="donechip">Your path</span>' : ''}</b><small>${c ? `${doneCount(c)} of ${c.lessons.length} lessons · ${esc(c.summary)}` : 'Loading…'}</small>${c ? `<span class="pbar" aria-hidden="true"><i style="width:${(doneCount(c) / c.lessons.length * 100).toFixed(1)}%"></i></span>` : ''}</span><span class="chev">›</span></button>`;
    }).join('');
    /* tools grouped by path, in path order */
    const toolGroups = AREAS.map(a => a.ready && A.content.get(a.id)).filter(c => c && (c.tools || []).length);
    return `<div class="hdr"><div><div class="eyebrow">Learn, practice, reflect</div><h1>Grow</h1></div></div>
      ${quoteCard()}
      ${act ? practiceCard(act) : `<div class="card practice"><div class="lbl">Start here</div><p class="small">Pick a path below. You'll get one short lesson a day, a few minutes each, with tools you can use right away.</p></div>`}
      ${homeCards.map(f => { try { return f() || ''; } catch (e) { return ''; } }).join('')}
      <h2 class="gh">Paths</h2><div class="card list-card">${rows}</div>
      ${toolGroups.length ? `<h2 class="gh">Tools</h2>${toolGroups.map(c => `<div class="tgroup"><div class="lbl">${A.glyph(c.icon)} ${esc(c.title)}</div><div class="chips">${c.tools.map(t => `<button class="chip" data-act="growTool" data-tool="${t.id}" data-from="grow">${A.glyph(t.icon)} ${esc(t.title)}</button>`).join('')}</div></div>`).join('')}` : ''}
      <p class="muted small center" style="margin:22px 8px">Stepwise teaches self-help skills. It isn't therapy. If you're struggling, talk to a doctor or counselor, or call or text <a href="tel:988">988</a>.</p>`;
  }

  /* ---------- path ---------- */
  // Cards other files add near the top of a path (run.js: the Walk to run program); f(path id).
  const pathCards = [];
  // Cards other files add on the Grow page, above the paths (recipes.js).
  const homeCards = [];
  function pathHTML() {
    const back = '<button class="back" data-act="tab" data-tab="grow">‹ Grow</button>';
    if (!A.content.get(cur.area) && A.content.failed(cur.area)) return `${back}${A.emptyHTML('🌐', "Couldn't load this path", 'Its lessons show up here once they load. Check your connection and try again.', '<button class="primary" data-act="growRetry">Try again</button>')}`;
    const c = need(cur.area);
    if (!c) return back + loading;
    const g = G(), n = c.lessons.length, d = doneCount(c);
    return `${back}
      <div class="phead">${A.ico(c.icon, 'lg')}<div class="grow"><div class="eyebrow">${d} of ${n} lessons done</div><h1>${esc(c.title)}</h1></div></div>
      <p>${md(c.intro)}</p>
      <div class="bar" style="margin:4px 0 14px"><i style="width:${(d / n * 100).toFixed(1)}%"></i></div>
      ${g.active === c.id ? '' : `<button class="primary block" data-act="growActive" data-area="${c.id}">Make this my path</button>`}
      ${c.safety ? `<div class="card safety"><p class="small" style="margin:0">${md(c.safety)}</p></div>` : ''}
      ${pathCards.map(f => { try { return f(c.id) || ''; } catch (e) { return ''; } }).join('')}
      <h2 class="gh">Lessons</h2>
      <div class="card list-card">${c.lessons.map((l, i) => { const done = !!g.done[l.id]; return `<button class="hrow" data-act="growLesson" data-area="${c.id}" data-lesson="${l.id}"><span class="lnum${done ? ' done' : ''}">${done ? '✓' : i + 1}</span><span class="grow"><b>${esc(l.title)}</b><small>${l.minutes} min${l.tool ? ' · with an exercise' : ''}</small></span><span class="chev">›</span></button>`; }).join('')}</div>
      ${planCards(c)}
      ${(c.tools || []).length ? `<h2 class="gh">Tools</h2><div class="card list-card">${c.tools.map(t => `<button class="hrow" data-act="growTool" data-tool="${t.id}" data-from="path">${A.ico(t.icon)}<span class="grow"><b>${esc(t.title)}</b><small>${esc(t.summary)} · ${t.minutes} min</small></span><span class="chev">›</span></button>`).join('')}</div>` : ''}`;
  }

  /* ---------- lesson ---------- */
  function blockHTML(b) {
    if (b.p != null) return `<p>${md(b.p)}</p>`;
    if (b.h != null) return `<h3>${md(b.h)}</h3>`;
    if (b.list) return `<ul class="list">${b.list.map(x => `<li>${md(x)}</li>`).join('')}</ul>`;
    if (b.steps) return `<ol class="list">${b.steps.map(x => `<li>${md(x)}</li>`).join('')}</ol>`;
    if (b.tip != null) return `<div class="tipbox">${md(b.tip)}</div>`;
    if (b.example != null) return `<div class="example"><div class="lbl">Example</div>${paras(b.example)}</div>`;
    if (b.quote != null) return `<blockquote class="pdq"><p>“${esc(b.quote)}”</p><cite>— ${esc(b.by || '')}${b.work ? `, <i>${esc(b.work)}</i>` : ''}${b.translator ? `, tr. ${esc(b.translator)}` : ''}</cite></blockquote>`;
    return '';
  }
  function lessonHTML() {
    const c = need(cur.area);
    if (!c) return loading;
    const i = c.lessons.findIndex(l => l.id === cur.lesson), l = c.lessons[i];
    if (!l) return pathHTML();
    const g = G(), done = !!g.done[l.id], next = c.lessons[i + 1];
    const tool = l.tool && (c.tools || []).find(t => t.id === l.tool);
    return `<button class="back" data-act="growPath" data-area="${c.id}">‹ ${esc(c.title)}</button>
      <div class="eyebrow" style="margin-top:10px">Lesson ${i + 1} of ${c.lessons.length} · ${l.minutes} min</div>
      <h1 class="ltitle">${esc(l.title)}</h1>
      <article class="lesson">${l.blocks.map(blockHTML).join('')}</article>
      ${l.practice ? `<div class="card"><div class="lbl">Try this today</div><p class="small" style="margin:0">${md(l.practice)}</p></div>` : ''}
      ${tool ? `<div class="card"><div class="lbl">Try it now</div><div class="hrow" style="border:0;padding:2px 0 10px">${A.ico(tool.icon)}<span class="grow"><b>${esc(tool.title)}</b><small>${esc(tool.summary)} · ${tool.minutes} min</small></span></div>
        <button class="primary block" data-act="growTool" data-tool="${tool.id}" data-from="lesson">Open ${esc(tool.title.toLowerCase())}</button></div>` : ''}
      <div class="card"><div class="lbl">Reflect</div><p class="jprompt" style="margin-top:0">${esc(l.reflect)}</p><button class="ghost block" data-act="growReflect">Write in my journal</button></div>
      ${l.sources && l.sources.length ? `<div class="srcs"><div class="lbl">Sources</div>${l.sources.map(s => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.label)}</a>`).join('')}</div>` : ''}
      <div class="row-btns">${done ? '<span class="chip-s accent">Done ✓</span>' : '<button class="primary" data-act="growDone">Mark as done</button>'}${next ? `<button class="ghost" data-act="growLesson" data-area="${c.id}" data-lesson="${next.id}">Next lesson ›</button>` : ''}</div>`;
  }

  /* ---------- tools ---------- */
  function fmt(s, ans) {
    const v = ans[s.key];
    if (v == null || v === '') return '';
    if (s.type === 'scale') { const lab = scaleLabel(s, v); return `${v} of ${s.max}${lab ? ` (${lab})` : ''}`; }
    if (s.type === 'choice') { const arr = (Array.isArray(v) ? v : [v]).filter(x => x !== '__other'); const o = ans[s.key + '__other']; if ((Array.isArray(v) ? v : [v]).includes('__other') && o) arr.push(o); return arr.join(', '); }
    if (s.type === 'list') return (Array.isArray(v) ? v : []).map(x => String(x).trim()).filter(Boolean).join('; ');
    return String(v);
  }
  function scaleLabel(s, v) {
    const keys = Object.keys(s.labels || {}).map(Number).filter(n => n <= v).sort((a, b) => b - a);
    return keys.length ? s.labels[keys[0]] : '';
  }
  function stepHTML(t, s) {
    const a = cur.ans;
    if (s.type === 'info') return `<h2>${md(s.title)}</h2>${paras(s.text)}`;
    if (s.type === 'scale') {
      const v = a[s.key], nums = [];
      for (let n = s.min; n <= s.max; n++) nums.push(n);
      const adv = v != null && (s.advice || []).find(x => v <= x.upTo);
      return `<h2>${md(s.title)}</h2>${s.help ? `<p class="muted small">${md(s.help)}</p>` : ''}
        <div class="scale" style="grid-template-columns:repeat(${Math.min(nums.length, 5)},1fr)">${nums.map(n => `<button class="${v === n ? 'on' : ''}" data-act="toolScale" data-v="${n}">${n}</button>`).join('')}</div>
        <div class="scale-ends"><span>${esc((s.labels || {})[s.min] || '')}</span><span>${esc((s.labels || {})[s.max] || '')}</span></div>
        ${v != null ? `<div class="scale-now"><b>${v}</b> ${esc(scaleLabel(s, v))}</div>` : ''}
        ${adv ? `<div class="tipbox">${md(adv.text)}</div>` : ''}`;
    }
    if (s.type === 'choice') {
      const v = a[s.key], sel = Array.isArray(v) ? v : v != null ? [v] : [];
      const opts = s.options.map(o => [o, o]).concat(s.other ? [['__other', 'Something else']] : []);
      return `<h2>${md(s.title)}</h2>${s.help ? `<p class="muted small">${md(s.help)}</p>` : s.multi ? '<p class="muted small">Pick any that fit.</p>' : ''}
        <div class="chips">${opts.map(([val, l]) => `<button class="chip${sel.includes(val) ? ' on' : ''}" data-act="toolChoice" data-v="${esc(val)}">${esc(l)}</button>`).join('')}</div>
        ${s.other && sel.includes('__other') ? `<input style="margin-top:10px" data-ta="${esc(s.key)}__other" value="${esc(a[s.key + '__other'] || '')}" placeholder="Type it here">` : ''}`;
    }
    if (s.type === 'text') {
      const left = s.seconds ? Math.max(0, s.seconds * 1000 - (Date.now() - cur.t0)) : 0;
      return `<h2>${md(s.title)}</h2>${s.help ? `<p class="muted small">${md(s.help)}</p>` : ''}
        ${s.seconds ? `<div class="tcount" data-count="${s.seconds}">${left > 0 ? `${mmss(left)} left` : "Time's up. Finish your thought."}</div>` : ''}
        ${s.long ? `<textarea rows="${s.seconds ? 12 : 5}" data-ta="${esc(s.key)}" placeholder="${esc(s.placeholder || '')}">${esc(a[s.key] || '')}</textarea>` : `<input data-ta="${esc(s.key)}" value="${esc(a[s.key] || '')}" placeholder="${esc(s.placeholder || '')}">`}`;
    }
    if (s.type === 'list') {
      const arr = Array.isArray(a[s.key]) ? a[s.key] : [];
      const max = s.max || 8, show = Math.min(max, Math.max(arr.length, s.min || 1, 1));
      const rows = [];
      for (let i = 0; i < show; i++) rows.push(`<input data-li="${esc(s.key)}" data-i="${i}" value="${esc(arr[i] || '')}" placeholder="${esc(i === 0 ? (s.placeholder || '') : '')}">`);
      return `<h2>${md(s.title)}</h2>${s.help ? `<p class="muted small">${md(s.help)}</p>` : ''}<div class="listin">${rows.join('')}</div>
        ${show < max ? `<button class="ghost sm" data-act="toolAddItem">+ Add another</button>` : ''}`;
    }
    if (s.type === 'timer') {
      const tm = cur.timer || { dur: s.seconds * 1000, elapsed: 0, start: 0 };
      const el = tm.elapsed + (tm.start ? Date.now() - tm.start : 0), rem = Math.max(0, tm.dur - el);
      return `<h2>${md(s.title)}</h2>${paras(s.text)}
        <div class="sos-wrap">${ringSVG(rem / tm.dur, 'var(--accent)', 'tool-ring')}
          <div class="breath" id="tool-breath"><div class="breath-circle"></div><div class="breath-txt"><div id="tool-btxt">${rem === 0 ? 'Done' : tm.start ? (s.breathe ? 'Breathe in' : esc(s.label || 'Timer running')) : s.breathe ? 'Breathe with the circle' : 'Ready'}</div><div class="sos-time" id="tool-left">${mmss(rem)} left</div></div></div></div>
        <div class="row-btns">${rem === 0 ? '<span class="chip-s accent">Time\'s up ✓</span>' : tm.start ? '<button class="ghost" data-act="toolTimer" data-v="pause">Pause</button>' : `<button class="primary" data-act="toolTimer" data-v="start">${tm.elapsed ? 'Resume' : 'Start timer'}</button>`}</div>`;
    }
    return '';
  }
  function toolHTML() {
    const f = findTool(cur.tool);
    if (!f) { A.content.loadAll().then(() => { if (A.view === 'tool') A.render(); }); return loading; }
    const t = f.t, n = t.steps.length;
    const head = `<button class="back" data-act="toolExit">‹ Back</button><div class="eyebrow" style="margin-top:10px">${A.glyph(t.icon)} ${esc(t.title)} · step ${Math.min(cur.step + 1, n)} of ${n}</div><div class="tprog"><i style="width:${((Math.min(cur.step + 1, n)) / n * 100).toFixed(1)}%"></i></div>`;
    if (cur.finished) {
      const rows = t.steps.filter(s => s.key && fmt(s, cur.ans)).map(s => `<div class="jqa"><div class="muted small">${esc(s.title)}</div><div>${esc(fmt(s, cur.ans))}</div></div>`).join('');
      return `<button class="back" data-act="toolExit">‹ Back</button><div class="empty" style="padding:20px 10px 8px"><div style="font-size:40px">✓</div><h2>Nice work</h2><p class="muted">${esc(cur.saved)}</p></div>
        ${rows ? `<div class="card">${rows}</div>` : ''}<button class="primary block" data-act="toolExit">Done</button>`;
    }
    const s = t.steps[cur.step], last = cur.step === n - 1;
    const label = !last ? 'Next' : t.save === 'journal' ? 'Save to journal' : t.save === 'plan' ? 'Save my plan' : 'Finish';
    return `${head}<div class="card tstep">${stepHTML(t, s)}</div>
      <div class="setup-nav">${cur.step > 0 ? '<button class="ghost" data-act="toolBack">Back</button>' : '<button class="ghost" data-act="toolExit">Close</button>'}<button class="primary" data-act="toolNext">${label}</button></div>`;
  }
  function openTool(id, from) {
    A.content.loadAll().then(() => {
      const f = findTool(id);
      if (!f) return toast("Couldn't load that tool. Check your connection.");
      const g = G();
      cur = Object.assign({}, cur); // a new run: one still waiting to be saved keeps its own
      cur.back = { view: ['lesson', 'path', 'journal', 'sos', 'today', 'habit', 'runplan'].includes(from) ? from : 'grow' };
      cur.tool = id; cur.step = 0; cur.finished = false; cur.saved = ''; cur.timer = null; cur.t0 = Date.now();
      cur.ans = f.t.save === 'plan' && g.plans[id] ? JSON.parse(JSON.stringify(g.plans[id].ans || {})) : {};
      if (A.modalOpen()) A.closeModal();
      A.go('tool');
    });
  }
  function enterStep() {
    const f = findTool(cur.tool);
    cur.t0 = Date.now();
    const s = f && f.t.steps[cur.step];
    cur.timer = s && s.type === 'timer' ? { dur: s.seconds * 1000, elapsed: 0, start: 0 } : null;
    A.render(); window.scrollTo(0, 0);
  }
  function finishTool() {
    const f = findTool(cur.tool);
    if (!f) return;
    const t = f.t;
    const answers = t.steps.filter(s => s.key && fmt(s, cur.ans)).map(s => ({ q: s.title, a: fmt(s, cur.ans) }));
    if (t.save === 'journal') {
      if (!answers.length) { toast('Nothing to save. Answer at least one step.'); return; }
      const run = cur;
      A.journal.add({ kind: 'tool', title: t.title, ref: t.id, answers }, run).then(() => { run.finished = true; run.saved = 'Saved to your journal.'; if (cur === run && A.view === 'tool') { A.render(); window.scrollTo(0, 0); } });
    } else if (t.save === 'plan') {
      G().plans[t.id] = { ans: JSON.parse(JSON.stringify(cur.ans)), t: Date.now() };
      // Only the cool-down plan shows in SOS; the wind-down plan also shows on a Sleep schedule habit.
      const also = t.id === 'cooldown-plan' ? ' and in SOS' : t.id === 'wind-down' && A.active('sleep').length ? ' and on your Sleep schedule habit' : '';
      A.save(); cur.finished = true; cur.saved = `Your plan is saved. Find it on the ${f.c.title} path${also}.`; A.render(); window.scrollTo(0, 0);
    } else { cur.finished = true; cur.saved = 'You did it.'; A.render(); window.scrollTo(0, 0); }
  }
  function toolTick() {
    if (A.view !== 'tool' || cur.finished) return;
    const f = findTool(cur.tool), s = f && f.t.steps[cur.step];
    if (!s) return;
    if (s.type === 'text' && s.seconds) {
      const n = $('[data-count]');
      if (n) { const left = s.seconds * 1000 - (Date.now() - cur.t0); n.textContent = left > 0 ? `${mmss(left)} left` : "Time's up. Finish your thought."; }
    }
    const tm = cur.timer;
    if (s.type === 'timer' && tm && tm.start) {
      const el = tm.elapsed + Date.now() - tm.start, rem = Math.max(0, tm.dur - el);
      const prog = $('#tool-ring .prog');
      if (prog) prog.style.strokeDasharray = `${((rem / tm.dur) * C).toFixed(1)} ${C.toFixed(1)}`;
      const left = $('#tool-left');
      if (left) left.textContent = `${mmss(rem)} left`;
      if (s.breathe) {
        const ph = Math.floor(el / 4000) % 4, b = $('#tool-breath');
        if (b && b.className !== 'breath ph' + ph) b.className = 'breath ph' + ph;
        const bt = $('#tool-btxt');
        if (bt) bt.textContent = ['Breathe in', 'Hold', 'Breathe out', 'Hold'][ph];
      }
      if (rem === 0) { tm.elapsed = tm.dur; tm.start = 0; A.buzz('alarm'); A.render(); }
    }
  }

  A.addView('grow', growHTML, 'grow');
  A.addView('path', pathHTML, 'grow');
  A.addView('lesson', lessonHTML, 'grow');
  A.addView('tool', toolHTML, 'grow');
  A.addTick(toolTick);
  A.addActs({
    growRetry: () => A.content.load(cur.area).then(() => A.render(), () => A.toast("Still can't load it. Check your connection.")),
    growPath: el => { cur.area = el.dataset.area; A.go('path'); },
    growLesson: el => { cur.area = el.dataset.area; cur.lesson = el.dataset.lesson; A.go('lesson'); },
    growActive: el => { G().active = el.dataset.area; A.save(); toast('Path set. Your next lesson shows on Today.'); A.render(); },
    growDone: () => {
      const g = G();
      g.done[cur.lesson] = Date.now();
      if (!g.active) g.active = cur.area;
      A.save(); toast('Lesson done ✓'); A.render();
    },
    growReflect: () => {
      const c = A.content.get(cur.area), l = c && c.lessons.find(x => x.id === cur.lesson);
      if (l) A.journal.write({ prompt: l.reflect, kind: 'lesson', ref: l.id, title: l.title });
    },
    growTool: el => openTool(el.dataset.tool, el.dataset.from),
    growSeen: el => { G().seen = true; A.save(); if (el.dataset.go) A.go('grow'); else A.render(); },
    toolNext: () => {
      const f = findTool(cur.tool);
      if (!f) return;
      if (cur.step >= f.t.steps.length - 1) return finishTool();
      cur.step++; enterStep();
    },
    toolBack: () => { if (cur.step > 0) { cur.step--; enterStep(); } },
    toolExit: () => {
      cur.timer = null;
      const v = cur.back.view;
      A.go(v === 'lesson' && cur.lesson ? 'lesson' : v === 'path' && cur.area ? 'path' : v);
    },
    toolScale: el => { const f = findTool(cur.tool), s = f.t.steps[cur.step]; cur.ans[s.key] = +el.dataset.v; A.render(); },
    toolChoice: el => {
      const f = findTool(cur.tool), s = f.t.steps[cur.step], v = el.dataset.v;
      if (s.multi) { const arr = Array.isArray(cur.ans[s.key]) ? cur.ans[s.key] : []; const i = arr.indexOf(v); if (i >= 0) arr.splice(i, 1); else arr.push(v); cur.ans[s.key] = arr; }
      else cur.ans[s.key] = cur.ans[s.key] === v ? undefined : v;
      A.render();
    },
    toolAddItem: () => {
      const f = findTool(cur.tool), s = f.t.steps[cur.step];
      const arr = Array.isArray(cur.ans[s.key]) ? cur.ans[s.key] : [];
      while (arr.length < Math.max(s.min || 1, 1)) arr.push('');
      arr.push(''); cur.ans[s.key] = arr; A.render();
      const ins = document.querySelectorAll(`[data-li="${s.key}"]`);
      if (ins.length) ins[ins.length - 1].focus();
    },
    toolTimer: el => {
      const tm = cur.timer;
      if (!tm) return;
      if (el.dataset.v === 'start') tm.start = Date.now();
      else { tm.elapsed += Date.now() - tm.start; tm.start = 0; }
      A.render();
    }
  });
  document.addEventListener('input', e => {
    const el = e.target;
    if (el.dataset.ta) cur.ans[el.dataset.ta] = el.value;
    else if (el.dataset.li) {
      const arr = Array.isArray(cur.ans[el.dataset.li]) ? cur.ans[el.dataset.li] : [];
      arr[+el.dataset.i] = el.value;
      cur.ans[el.dataset.li] = arr;
    }
  });

  /* ---------- SOS: anger ---------- */
  A.addSos({
    id: '@anger', label: '😠 Angry', title: 'Cool down first',
    blurb: 'Anger rises fast and fades slowly. Get some space, breathe, and decide nothing until your number drops.',
    panel: () => {
      const c = need('anger'), plan = G().plans['cooldown-plan'], ans = (plan && plan.ans) || {};
      const actions = Array.isArray(ans.actions) ? ans.actions.filter(x => String(x).trim()) : [];
      return `<div class="card sos-anger">
        ${ans.phrase ? `<div class="lbl">Your time-out phrase</div><p class="jprompt" style="margin-top:0">“${esc(ans.phrase)}”</p>` : ''}
        <div class="row-btns" style="justify-content:flex-start;margin-top:0"><button class="primary sm" data-act="growTool" data-tool="time-out" data-from="sos">Take a time-out</button><button class="ghost sm" data-act="growTool" data-tool="anger-meter" data-from="sos">Rate it 1–10</button></div>
        ${actions.length ? `<div class="lbl" style="margin-top:10px">Your cool-down moves</div><ul class="list small">${actions.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`
          : `<p class="small muted">No cool-down plan yet. <button class="link" data-act="growTool" data-tool="cooldown-plan" data-from="sos">Make one now</button></p>`}
        ${c && c.safety ? `<p class="small muted" style="margin-bottom:0">${md(c.safety)}</p>` : ''}</div>`;
    }
  });

  /* ---------- SOS: anxious and low (Mental health tools) ---------- */
  function mindPanel(kind) {
    return () => {
      const c = need('mind');
      const btn = (id, label, primary) => `<button class="${primary ? 'primary' : 'ghost'} sm" data-act="growTool" data-tool="${id}" data-from="sos">${label}</button>`;
      const btns = kind === 'anxious'
        ? btn('grounding', '5-4-3-2-1 grounding', true) + btn('muscle-relax', 'Relax your muscles') + btn('thought-record', 'Check the thought')
        : (A.lifts ? '<button class="primary sm" data-act="liftOpen">One small step</button>' : btn('small-step', 'One small step', true)) + btn('self-compassion', 'Be kind to yourself') + btn('expressive-writing', 'Write it out');
      return `<div class="card sos-mind"><div class="row-btns" style="justify-content:flex-start;margin-top:0">${btns}</div>
        ${c && c.safety ? `<p class="small muted" style="margin-bottom:0">${md(c.safety)}</p>` : '<p class="small muted" style="margin-bottom:0">If you have thoughts of harming yourself, call or text 988 now.</p>'}</div>`;
    };
  }
  A.addSos({ id: '@anxious', label: '😰 Anxious', title: 'Steady yourself', blurb: 'Anxiety feels urgent, but it passes. Slow your breathing and bring your attention back to right here, right now.', panel: mindPanel('anxious') });
  A.addSos({ id: '@low', label: '😔 Low', title: 'Be gentle with yourself', blurb: "When you feel low, waiting until you feel like it rarely works. One small action can help your mood start to lift.", panel: mindPanel('low') });

  /* ---------- habit pages: link to the matching path ---------- */
  A.addHabitCard(h => {
    const id = HABIT_AREA[h.tpl], a = id && AREAS.find(x => x.id === id && x.ready);
    if (!a) return '';
    return `<div class="card"><div class="lbl">Learn more</div><button class="hrow" style="border:0;padding:4px 0" data-act="growPath" data-area="${a.id}">${A.ico(a.icon)}<span class="grow"><b>${esc(a.title)}</b><small>Short lessons and tools that go with this habit</small></span><span class="chev">›</span></button></div>`;
  });

  /* ---------- Today ---------- */
  // The day sheet: lessons finished that day. Titles show once that path's lessons have loaded.
  const dayTried = new Set(); // paths already asked to load, so a failed load is not retried in a loop
  if (A.addDayInfo) A.addDayInfo(k => {
    const done = (A.S.grow && A.S.grow.done) || {}, out = [];
    Object.keys(done).filter(id => isFinite(done[id]) && dayKey(done[id]) === k).sort((a, b) => done[a] - done[b]).forEach(id => {
      const a = AREAS.find(x => id.startsWith(x.id + '-')), c = a && A.content.get(a.id), l = c && (c.lessons || []).find(x => x.id === id);
      if (a && !c && A.content.files[a.id] && !dayTried.has(a.id)) {
        dayTried.add(a.id);
        A.content.load(a.id).then(() => A.refreshDay && A.refreshDay()).catch(() => {});
      }
      out.push(l ? { icon: a.icon, t: l.title, s: `Lesson · ${a.title}`, act: 'growLesson', data: { area: a.id, lesson: id } }
        : { icon: a ? a.icon : '🌱', t: 'Lesson done', s: a ? a.title : 'Grow' });
    });
    return out;
  });
  A.addTodayCard(() => {
    const g = G();
    if (!g.seen && A.S.news < 2) return '';
    if (!g.seen) {
      return `<div class="card news"><div class="lbl">New</div><h2>Grow and Journal</h2>
        <p class="small">Short daily lessons and hands-on tools, starting with anger control, plus a private journal with daily prompts. Eating well, money, communication and more are on the way.</p>
        <div class="row-btns" style="justify-content:flex-start"><button class="primary sm" data-act="growSeen" data-go="1">Take a look</button><button class="ghost sm" data-act="growSeen">Not now</button></div></div>`;
    }
    if (!g.active) return '';
    const c = A.content.get(g.active);
    if (!c) { A.content.load(g.active).then(() => { if (A.view === 'today') A.render(); }).catch(() => {}); return ''; }
    return practiceCard(c);
  });

  A.grow = { openTool, areas: AREAS, addPathCard: f => pathCards.push(f), addHomeCard: f => homeCards.push(f) };
})();
