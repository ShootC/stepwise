/* Stepwise recipes: 160 recipes in Grow > Eating well, sauces and spice mixes, swaps for foods you avoid, and a shopping list.
   The recipes are in content/recipes.json and the sums are in recipe-math.js.
   Today also gets one dinner idea a day (see "Tonight's dinner").
   Saved in S.recipes, and only once you use something: { set, avoid: [keys], limit: [keys], lowsugar, bold, nocal, dinner: { day, id, n }, nodinner, fav: { id: time }, swap: { recipe: { food: food } },
   list: { recipe: servings }, got: { food: grams when ticked }, extra: [{ id, t, done }] } */
'use strict';
(function () {
  const A = window.Stepwise, M = window.StepwiseRecipeMath;
  if (!A || !M) return;
  const $ = (s, r = document) => r.querySelector(s);
  const { esc, toast, plural } = A;

  let D = null, failed = false, pending = null;
  function load() {
    if (D) return Promise.resolve(D);
    if (!pending) {
      pending = fetch('content/recipes.json').then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then(d => { D = d; failed = false; return d; })
        .catch(e => { failed = true; throw e; })
        .finally(() => { pending = null; });
    }
    return pending;
  }
  // Asks for the recipes and draws the screen again once they are here.
  function need() {
    if (D) return true;
    if (!failed) { const v = A.view; load().catch(() => {}).then(() => { if (A.view === v) A.render(); }); }
    return false;
  }
  const waiting = () => failed
    ? A.emptyHTML('🌐', "Couldn't load the recipes", 'Check your connection and try again. After the first time, they work offline.', '<button class="primary" data-act="rcRetry">Try again</button>')
    : '<div class="empty"><p class="muted">Loading…</p></div>';

  /* ---------- saved choices ---------- */
  const R = () => (A.S.recipes && typeof A.S.recipes === 'object' ? A.S.recipes : {});
  const part = k => { const v = R()[k]; return v && typeof v === 'object' ? v : {}; };
  function W(k) { // the saved part k, made on first use
    const S = A.S;
    if (!S.recipes || typeof S.recipes !== 'object') S.recipes = {};
    if (k && (!S.recipes[k] || typeof S.recipes[k] !== 'object')) S.recipes[k] = k === 'extra' || k === 'avoid' ? [] : {};
    return k ? S.recipes[k] : S.recipes;
  }
  const avoidList = () => (Array.isArray(R().avoid) ? R().avoid : []);
  const extras = () => (Array.isArray(R().extra) ? R().extra : []);
  const avoidSet = () => new Set(avoidList());
  const limitList = () => (Array.isArray(R().limit) ? R().limit : []); // foods to keep to a minimum
  const limitSet = () => new Set(limitList());
  const nameOf = id => { const d = D.foods[id]; return d.o ? d.o[1] : d.n; }; // "peeled shrimp", without shopping tips
  const keyName = k => { const a = D.avoid.find(x => x[0] === k); return a ? a[1] : D.foods[k] ? M.label(D, k).replace(/ \(.*/, '') : k; };
  const recipe = id => D.recipes.find(r => r.id === id);
  const solve = (r, av) => M.resolve(D, r, av || avoidSet(), part('swap')[r.id], limitSet(), !!R().bold);
  const kindOf = r => { const m = D.meals.find(x => x[0] === r.m); return m ? m[1] : D.extras.find(x => x[0] === r.m)[2]; }; // "Dinner", or "Sauce"
  const isExtra = r => D.extras.some(x => x[0] === r.m); // a sauce or spice mix, not a meal
  const hasLimited = x => M.limited(D, x.lines, limitSet());
  const nums = (x, r) => M.nutrition(D, x.lines, r.sv);
  const calTxt = n => (R().nocal ? '' : `${n.cal} cal · `);
  const listCount = () => Object.keys(part('list')).length + extras().length;
  const low = s => { s = String(s); return /^(Brussels|Dijon|Greek|Swiss|Parmesan|Italian)/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1); };
  const and = a => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);

  /* ---------- the list of recipes ---------- */
  const FILTERS = [['quick', '15 min or less'], ['nocook', 'No cooking'], ['air', 'Air fryer'], ['slow', 'Slow cooker'], ['protein', 'High protein'], ['sugar', 'Low sugar'], ['pack', 'Packs well'], ['saved', 'Saved']];
  // Low sugar stays on until you turn it off, so it is saved. The others are for this visit.
  const filterOn = v => (v === 'sugar' ? !!R().lowsugar : !!ui.f[v]);
  // A recipe can be written for the air fryer or slow cooker, or have a second way that uses one.
  const own = r => (r.tags.includes('air') ? 'air' : r.tags.includes('slow') ? 'slow' : '');
  const can = (r, w) => own(r) === w || !!(r.ways && r.ways[w]);
  const wayFor = r => ['air', 'slow'].find(w => ui.f[w] && r.ways && r.ways[w]) || '';
  const how = (r, w) => (w && r.ways && r.ways[w] ? r.ways[w] : r);
  const WAY = { air: 'Air fryer', slow: 'Slow cooker' };
  const usual = r => WAY[own(r)] || (/\boven\b/i.test(r.st.join(' ')) ? 'Oven' : 'Stovetop');
  const waitShort = t => { const m = /^\d+ (hours?|minutes)/.exec(t || ''); return m ? ` + ${m[0]}` : t ? ' + wait' : ''; };
  const hour = new Date().getHours();
  let ui = { meal: hour < 10 ? 'breakfast' : hour < 15 ? 'lunch' : 'dinner', q: '', f: {}, y: 0, from: 'path' };
  let cur = { id: null, sv: 0, back: 'recipes', way: '' };
  let trail = []; // the recipes you came through, so Back from a sauce returns to the meal you were reading
  const highProtein = (r, n) => n.protein >= (r.m === 'snack' ? 10 : r.m === 'breakfast' ? 20 : 30);

  // "Tofu peanut bowls" made with chicken should say so. Looks for a swapped food that is in the recipe's name.
  const DULL = /^(greek|fresh|low|sodium|whole|wheat|ground|lean|plain|butter|sauce|part|skim|large|with|reduced|sugar|free|cooked|sliced|shredded|dried|canned|green|milk|white)$/;
  function nameSwap(r, x) {
    const t = r.t.toLowerCase(), l = x.changed.find(c => (c.out || M.shortName(D, c.f) !== M.shortName(D, c.of)) && `${M.shortName(D, c.of)} ${D.foods[c.of].n}`.toLowerCase().split(/[^a-z]+/).map(w => w.replace(/s$/, '')).some(w => w.length > 3 && !DULL.test(w) && new RegExp(`\\b${w}`).test(t)));
    return !l ? '' : l.out ? `No ${M.shortName(D, l.of)}` : `${M.cap(M.shortName(D, l.f))} instead of ${M.shortName(D, l.of)}`;
  }
  function rowHTML(r, x, showMeal, from) {
    const n = nums(x, r), on = part('list')[r.id], fav = part('fav')[r.id];
    const swapped = x.changed.some(l => l.why !== 'pick'), lim = hasLimited(x), h = how(r, wayFor(r));
    return `<button class="hrow" data-act="rcShow" data-id="${r.id}" data-from="${from || 'recipes'}">${A.ico(r.ic)}<span class="grow"><b>${esc(r.t)}</b><small>${showMeal ? `${esc(kindOf(r))} · ` : ''}${h.min} min${waitShort(h.wait)} · ${isExtra(r) ? `${R().nocal ? '' : `${n.cal} cal in `}${esc(r.per)}` : `${calTxt(n)}${n.protein} g protein${R().lowsugar ? ` · ${n.sugar} g sugar` : ''}`}</small>
      ${swapped || on || fav || lim.length ? `<span class="rc-tags">${on ? '<span class="tag good">On your list</span>' : ''}${fav ? '<span class="tag">Saved</span>' : ''}${swapped ? '<span class="tag">' + esc(nameSwap(r, x) || 'Swapped for you') + '</span>' : ''}${lim.length ? `<span class="tag">Has ${esc(and(lim.map(k => low(keyName(k)))))}</span>` : ''}</span>` : ''}</span><span class="chev">›</span></button>`;
  }
  function listHTML() {
    const av = avoidSet(), q = ui.q.trim().toLowerCase(), words = q.split(/\s+/).filter(Boolean), f = ui.f;
    let hidden = 0;
    const held = []; // recipes set aside because they have a food you keep to a minimum
    const rows = D.recipes.filter(r => q || f.saved || r.m === ui.meal).map(r => ({ r, x: solve(r, av) })).filter(({ r, x }) => {
      if (words.length) {
        const hay = (r.t + ' ' + x.lines.filter(l => !l.out).map(l => D.foods[l.f].n + ' ' + M.label(D, l.f)).join(' ')).toLowerCase();
        if (!words.every(w => hay.includes(w))) return false;
      }
      if ((f.air || f.slow) && !['air', 'slow'].some(w => f[w] && can(r, w))) return false;
      const h = how(r, wayFor(r));
      if (f.quick && (h.min > 15 || h.wait)) return false;
      if (f.nocook && !r.tags.includes('nocook')) return false;
      if (f.pack && !r.tags.includes('pack')) return false;
      if (f.saved && !part('fav')[r.id]) return false;
      if (!x.ok) { hidden++; return false; }
      const n = nums(x, r);
      if ((f.protein && !highProtein(r, n)) || (R().lowsugar && !M.lowSugar(n))) return false;
      if (!q && !f.saved && hasLimited(x).length) { held.push(x); return !!ui.lim; }
      return true;
    });
    const heldKeys = [...new Set(held.flatMap(hasLimited))], heldBy = and(heldKeys.map(k => low(keyName(k))));
    const less = held.length ? `<div class="tipbox small rc-held">${ui.lim ? `Showing ${plural(held.length, 'recipe')} with ${esc(heldBy)} too.` : `${plural(held.length, 'recipe')} with ${esc(heldBy)} set aside, because you keep ${heldKeys.length > 1 ? 'them' : 'it'} to a minimum.`} <button class="link small" data-act="rcLim" aria-pressed="${!!ui.lim}">${ui.lim ? 'Set them aside' : 'Show them'}</button></div>` : '';
    const sugar = R().lowsugar ? '<p class="muted small rc-sugar">Low sugar means 10 g or less in a serving, counting what is naturally in fruit and milk, with no more than 1 teaspoon added.</p>' : '';
    const note = hidden ? `<p class="muted small center" style="margin:10px 8px">${plural(hidden, 'recipe')} hidden, because ${hidden === 1 ? 'it needs' : 'they need'} a food you avoid and there's no good swap.</p>` : '';
    if (!rows.length) {
      return f.saved && !q && !Object.keys(part('fav')).length ? A.emptyHTML('⭐', 'Nothing saved here yet', 'Open a recipe and tap Save to keep it here.') + note
        : A.emptyHTML('🔍', 'No recipes match', 'Try fewer filters or a different word.', '<button class="ghost" data-act="rcClear">Clear filters</button>') + sugar + less + note;
    }
    return `<p class="muted small rc-count">${plural(rows.length, 'recipe')}</p>${sugar}<div class="card list-card">${rows.map(({ r, x }) => rowHTML(r, x, q || f.saved)).join('')}</div>${less}${note}`;
  }
  function recipesHTML() {
    const back = ui.from === 'grow' ? '<button class="back" data-act="tab" data-tab="grow">‹ Grow</button>' : '<button class="back" data-act="growPath" data-area="eating">‹ Eating well</button>';
    if (!need()) return back + waiting();
    const av = avoidList(), li = limitList(), c = listCount(), names = a => esc(and(a.map((k, i) => (i ? low(keyName(k)) : keyName(k)))));
    return `${back}
      <div class="phead">${A.ico('🍽️', 'lg')}<div class="grow"><div class="eyebrow">Healthy, filling, mostly 30 minutes or less</div><h1>Recipes</h1></div></div>
      ${R().set ? `<div class="card list-card"><button class="hrow" data-act="rcAvoid">${A.ico('🛡️')}<span class="grow"><b>Foods you avoid</b><small>${av.length ? names(av) : li.length ? 'None' : 'None set'}</small>${li.length ? `<small>Keeping to a minimum: ${esc(and(li.map(k => low(keyName(k)))))}</small>` : ''}</span><span class="chev">›</span></button>
        <button class="hrow" data-act="rcList" data-from="recipes">${A.ico('🛒')}<span class="grow"><b>Shopping list</b><small>${c ? esc(listLine()) : 'Empty. Add a recipe to start one.'}</small></span><span class="chev">›</span></button>
        ${saucesRow()}${R().nodinner ? `<button class="hrow" data-act="rcDinnerOn">${A.ico('🍽️')}<span class="grow"><b>Dinner idea on Today</b><small>Off. Tap to turn it on.</small></span></button>` : ''}</div>`
        : `<div class="card"><div class="lbl">Before you start</div><h2 style="margin:4px 0 6px">Any foods you don't eat?</h2><p class="small">Pick allergies, foods you dislike, or foods you want less of. Recipes will swap them for something safe, or hide the recipe if there's no good swap.</p>
          <div class="row-btns" style="justify-content:flex-start"><button class="primary sm" data-act="rcAvoid">Choose foods</button><button class="ghost sm" data-act="rcNone">I eat everything</button></div></div><div class="card list-card">${saucesRow()}</div>`}
      <div class="seg" role="group" aria-label="Meal">${D.meals.map(([v, l]) => `<button class="${ui.meal === v && !ui.q && !ui.f.saved ? 'on' : ''}" data-act="rcMeal" data-v="${v}" aria-pressed="${ui.meal === v && !ui.q && !ui.f.saved}">${l}</button>`).join('')}</div>
      <input id="rc-q" type="search" value="${esc(ui.q)}" placeholder="Search all recipes or ingredients" aria-label="Search all recipes or ingredients" autocomplete="off" enterkeyhint="search">
      <div class="chips rc-filters">${FILTERS.map(([v, l]) => `<button class="chip${filterOn(v) ? ' on' : ''}" data-act="rcFilter" data-v="${v}" aria-pressed="${filterOn(v)}">${l}</button>`).join('')}</div>
      <div id="rc-list">${listHTML()}</div>
      <p class="muted small center" style="margin:22px 8px">Ideas for everyday meals, not a diet plan or medical advice. If you have a health condition, check with your doctor or a dietitian.</p>`;
  }
  const saucesRow = () => `<button class="hrow" data-act="rcSauces">${A.ico('🌶️')}<span class="grow"><b>Sauces and spice mixes</b><small>Quick ways to add more flavor. Seasoning is set to ${R().bold ? 'Bold' : 'Regular'}.</small></span><span class="chev">›</span></button>`;
  // How heavily every recipe is seasoned. One setting for all of them, saved as bold.
  const seasonHTML = () => `<div class="rc-season"><span id="rc-sea">Seasoning</span><div class="seg" role="group" aria-labelledby="rc-sea">${[['', 'Regular'], ['1', 'Bold']].map(([v, l]) => `<button class="${!!v === !!R().bold ? 'on' : ''}" data-act="rcBold" data-v="${v}" aria-pressed="${!!v === !!R().bold}">${l}</button>`).join('')}</div></div>`;
  const BOLD = "About half again as much of every spice. Salt stays the same, and it's on for every recipe.";

  /* ---------- sauces and spice mixes ---------- */
  function saucesHTML() {
    const back = '<button class="back" data-act="rcSaucesBack">‹ Recipes</button>';
    if (!need()) return back + waiting();
    const av = avoidSet(), all = D.recipes.filter(isExtra).map(r => ({ r, x: solve(r, av) })), no = all.filter(o => !o.x.ok).length;
    const NOTE = { sauce: 'Good on bowls, salads, sandwiches and anything plain.', mix: 'Stir one together and keep it in a jar. None have added salt or sugar.' };
    return `${back}
      <div class="phead">${A.ico('🌶️', 'lg')}<div class="grow"><div class="eyebrow">Made without dairy, wheat or legumes</div><h1>Sauces and spice mixes</h1></div></div>
      <div class="card">${seasonHTML()}<p class="muted small" style="margin:6px 0 0">${R().bold ? BOLD : 'Like more spice? Bold uses about half again as much in every recipe. Salt stays the same.'}</p></div>
      ${D.extras.map(([k, l]) => { const rows = all.filter(o => o.r.m === k && o.x.ok); return rows.length ? `<h2 class="rc-h">${l}</h2><p class="muted small rc-hs">${NOTE[k]}</p><div class="card list-card">${rows.map(o => rowHTML(o.r, o.x, false, 'sauces')).join('')}</div>` : ''; }).join('')}
      ${no ? `<p class="muted small center" style="margin:14px 8px">${no} hidden, because ${no === 1 ? 'it needs' : 'they need'} a food you avoid.</p>` : ''}
      ${av.size ? '<p class="muted small center" style="margin:14px 8px 22px">Single spices are the safest buy. Store-bought mixes can have wheat, milk, soy or sugar added, so read the label.</p>' : '<p class="muted small center" style="margin:14px 8px 22px">Keep spices away from the stove. Heat and light make them fade.</p>'}`;
  }
  // Under a meal: the sauces and mixes that suit it. Under a sauce or mix: some meals to try it with.
  function goesHTML(r, av) {
    const ex = isExtra(r), all = (ex ? D.recipes.filter(x => (x.go || []).includes(r.id)) : (r.go || []).map(recipe)).map(x => ({ r: x, x: solve(x, av) })).filter(o => o.x.ok && !(ex && hasLimited(o.x).length));
    if (!all.length) return '';
    const sub = o => (ex ? `${kindOf(o.r)} · ${o.r.min} min` : o.r.m === 'mix' ? 'Spice mix, to use in place of the spices above' : `${kindOf(o.r)} · ${o.r.min} min`);
    return `<div class="card list-card"><div class="lbl rc-go">${ex ? 'Try it with' : 'More flavor'}</div>${all.slice(0, 6).map(o => `<button class="hrow" data-act="rcShow" data-id="${o.r.id}" data-from="recipe">${A.ico(o.r.ic)}<span class="grow"><b>${esc(o.r.t)}</b><small>${esc(sub(o))}</small></span><span class="chev">›</span></button>`).join('')}</div>`;
  }
  function listLine() {
    const s = shop(), n = s.todo;
    return n ? `${plural(n, 'thing')} to get` : 'Everything is ticked off';
  }

  /* ---------- one recipe ---------- */
  function changeLine(l) {
    const was = nameOf(l.of), why = l.why && l.why !== 'pick' ? ` <span class="muted">(you avoid ${esc(low(keyName(l.why)))})</span>` : ' <span class="muted">(your choice)</span>';
    if (l.out) return `<li><b>Leave out</b> the ${esc(was)}${why}</li>`;
    return `<li><b>${esc(M.cap(nameOf(l.f)))}</b> instead of ${esc(was)}${why}${l.note ? `<span class="muted small rc-note">${esc(l.note)}</span>` : ''}</li>`;
  }
  function recipeHTML() {
    const from = trail.length && recipe(trail[trail.length - 1].id);
    const back = `<button class="back" data-act="rcBack">‹ ${cur.back === 'recipe' && from ? esc(from.t) : cur.back === 'shopping' ? 'Shopping list' : cur.back === 'sauces' ? 'Sauces and spice mixes' : cur.back === 'today' ? 'Today' : 'Recipes'}</button>`;
    if (!need()) return back + waiting();
    const r = recipe(cur.id);
    if (!r) return back + A.emptyHTML('🔍', "That recipe isn't here", '');
    const av = avoidSet(), x = solve(r, av), n = nums(x, r), sv = cur.sv || part('list')[r.id] || r.sv, scale = sv / r.sv;
    const on = !!part('list')[r.id], fav = !!part('fav')[r.id], lab = M.labels(D, x.lines, av), extra = isExtra(r);
    const way = cur.way && r.ways && r.ways[cur.way] ? cur.way : '', h = how(r, way), kind = way || own(r), lim = hasLimited(x);
    const wrap = (k, t) => (k === 'swap' ? `<b class="rc-sw">${esc(t)}</b>` : k === 'out' ? `<s class="muted">${esc(t)}</s> <span class="muted">(leave out)</span>` : esc(t));
    const row = l => {
      const a = M.amount(D, l, scale), other = (D.foods[l.of].g !== 'spice' || l.why) && M.options(D, r.i.find(i => i.f === l.of)).some(o => !M.hit(D, o.f, av));
      const text = l.out ? `<s class="muted">${esc(M.amount(D, { f: l.of, q: l.q, u: l.u }, scale).name)}</s> <span class="muted small">leave out</span>`
        : `${a.amt ? `<b>${esc(a.amt)}</b> ` : ''}${esc(a.name)}${l.x ? `<span class="muted">, ${esc(l.x)}</span>` : ''}${l.opt ? ' <span class="muted">(optional)</span>' : ''}${D.foods[l.f].hot ? ' <span class="muted">(hot, so add to taste)</span>' : ''}`;
      return `<li><span class="grow">${text}</span>${other ? `<button class="tbtn rc-swap" data-act="rcSwap" data-f="${l.of}" aria-label="Swap ${esc(M.shortName(D, l.f))}">${A.glyph('🔄')}</button>` : ''}</li>`;
    };
    const blocked = x.ok ? '' : `<div class="card warncard"><div class="lbl">Not for you</div><p class="small" style="margin:0">This recipe needs ${esc(and(x.blocked.map(b => low(M.label(D, b.f).replace(/ \(.*/, '')))))}, and you avoid ${esc(and([...new Set(x.blocked.map(b => low(keyName(b.why))))]))}. There's no good swap, so pick another recipe.</p></div>`;
    const stats = [...(R().nocal ? [] : [[n.cal, 'calories']]), [`${n.protein} g`, 'protein'], [`${n.fiber} g`, 'fiber'], [`${n.sugar} g`, 'sugar']];
    const ways = r.ways ? `<div class="seg rc-ways" role="group" aria-label="How to cook it">${[['', usual(r)], ...Object.keys(r.ways).map(w => [w, WAY[w]])].map(([v, l]) => `<button class="${way === v ? 'on' : ''}" data-act="rcWay" data-v="${v}" aria-pressed="${way === v}">${l}</button>`).join('')}</div>` : '';
    const meat = x.lines.some(l => !l.out && M.isRaw(D, l.f) && l.f !== 'tofu');
    const care = kind === 'slow' ? `${meat ? 'Thaw meat or fish before it goes in, never from frozen. ' : ''}Keep the lid on while it cooks. Reheat leftovers on the stove or in the microwave, not in the slow cooker.` : kind === 'air' ? 'Air fryers vary, so check a few minutes early the first time. Leave space around the food so the hot air can reach it.' : '';
    const spare = lim.length && x.lines.some(l => !l.out && M.hit(D, l.f, limitSet()) && M.options(D, r.i.find(i => i.f === l.of)).some(o => !M.hit(D, o.f, av) && !M.hit(D, o.f, limitSet())));
    return `${back}
      <div class="phead">${A.ico(r.ic, 'lg')}<div class="grow"><div class="eyebrow">${esc(kindOf(r))} · ${h.min} min${h.wait ? ` + ${esc(h.wait)}` : ''}</div><h1>${esc(r.t)}</h1></div></div>
      ${blocked || `<div class="card statcard">${stats.map(([v, l]) => `<div><div class="tv">${v}</div><div class="tl">${l}</div></div>`).join('')}</div>
      <p class="muted small center" style="margin:-4px 8px 10px">About this much in ${r.per ? esc(r.per) : 'one serving'}</p>
      <div class="rc-do"><button class="${on ? 'ghost' : 'primary'}" data-act="rcPick" data-id="${r.id}" aria-pressed="${on}">${on ? 'On your list ✓' : 'Add to shopping list'}</button><button class="ghost" data-act="rcFav" data-id="${r.id}" aria-pressed="${fav}">${fav ? 'Saved ✓' : 'Save'}</button></div>
      ${lim.length ? `<div class="tipbox small">This has ${esc(and(lim.map(k => low(keyName(k)))))}, which you keep to a minimum.${spare ? ` Tap ${A.glyph('🔄')} beside it below to use something else.` : ''}</div>` : ''}
      ${x.changed.length ? `<div class="card"><div class="lbl">Changed for you</div><ul class="rc-ch">${x.changed.map(changeLine).join('')}</ul></div>` : ''}
      <div class="card"><div class="rc-sv"><div class="lbl">Ingredients</div><div class="rc-step"><button class="tbtn" data-act="rcServ" data-v="-1" aria-label="Fewer servings"${sv <= 1 ? ' disabled' : ''}>−</button><span aria-live="polite">${plural(sv, 'serving')}</span><button class="tbtn" data-act="rcServ" data-v="1" aria-label="More servings"${sv >= 24 ? ' disabled' : ''}>+</button></div></div>
        ${r.per ? `<p class="muted small" style="margin:2px 0 0">Each serving is ${esc(r.per)}</p>` : ''}${M.canBold(D, r) ? seasonHTML() : ''}
        <ul class="rc-ing">${x.lines.map(row).join('')}</ul>${R().bold && M.canBold(D, r) ? `<p class="muted small rc-boldnote">${BOLD}</p>` : ''}</div>
      <div class="card"><div class="lbl">Steps</div>${ways}<ol class="rc-steps">${h.st.map(s => `<li>${M.step(D, s, x.lines, wrap, kind)}</li>`).join('')}</ol>
        ${care ? `<p class="muted small" style="margin:10px 0 0">${care}</p>` : ''}
        ${sv !== r.sv ? `<p class="muted small" style="margin:10px 0 0">Times, pan sizes and water in the steps are for ${plural(r.sv, 'serving')}.</p>` : ''}</div>
      ${r.tip ? `<div class="tipbox">${esc(r.tip)}</div>` : ''}
      ${goesHTML(r, av)}
      ${lab.length ? `<div class="card"><div class="lbl">Check the label</div><ul class="rc-ch">${lab.map(l => `<li><b>${esc(l.name)}.</b> ${esc(l.txt)}</li>`).join('')}</ul></div>` : ''}
      ${extra ? '' : `<div class="card list-card"><button class="hrow" data-act="rcGoto" data-id="${r.id}">${A.ico('📋')}<span class="grow"><b>${inPlan(r) ? 'On your go-to meals ✓' : 'Add to My go-to meals'}</b><small>${inPlan(r) ? 'Tap to take it off' : 'Your short list of easy meals on the Eating well page'}</small></span></button></div>`}`}
      ${av.size ? '<p class="muted small center" style="margin:16px 8px 0">Brands differ. Always read the label, and be extra careful if a reaction could be serious.</p>' : ''}
      <p class="muted small center" style="margin:12px 8px 22px">Estimates, worked out from USDA food data. <button class="link small" data-act="rcCal">${R().nocal ? 'Show calories' : 'Hide calories'}</button></p>`;
  }

  // Choose a swap by hand. Foods you avoid are never offered.
  function swapSheet(fid) {
    const r = recipe(cur.id), l = r.i.find(i => i.f === fid), av = avoidSet(), lim = limitSet(), scale = (cur.sv || r.sv) / r.sv;
    const now = (solve(r, av).lines.find(x => x.of === fid) || {}).f, why = M.hit(D, fid, av);
    const opts = (why ? [] : [{ f: fid, q: l.q, u: l.u, note: 'As written' }]).concat(M.options(D, l).filter(o => !M.hit(D, o.f, av)).sort((a, b) => !!M.hit(D, a.f, lim) - !!M.hit(D, b.f, lim)).slice(0, 5));
    A.modal(`<h2>Swap ${esc(nameOf(fid))}</h2>
      ${why ? `<p class="muted small">You avoid ${esc(low(keyName(why)))}, so only safe swaps are shown.</p>` : ''}
      <div class="rc-opts">${opts.map(o => { const a = M.amount(D, o, scale); return `<button class="hrow" data-act="rcUse" data-f="${fid}" data-v="${o.f}" aria-pressed="${o.f === now}"><span class="grow"><b>${esc(`${a.amt} ${a.name}`.trim())}</b>${o.note ? `<small>${esc(o.note)}</small>` : ''}</span>${o.f === now ? '<span class="tag good">Using</span>' : ''}</button>`; }).join('')}</div>
      <div class="setup-nav"><button class="ghost" data-act="closeModal">Close</button></div>`);
  }

  /* ---------- foods you avoid, and foods you keep to a minimum ---------- */
  let sel = null, mode = 'avoid'; // sel: Map of key to 'avoid' or 'limit'. mode: which of the two a tap sets.
  const COVERS = {
    legume: 'Legumes covers beans, lentils, chickpeas, peas, peanuts and soy, including tofu and soy sauce. Green beans stay.',
    bread: 'Bread covers bread, pita, English muffins and flour tortillas, even gluten-free ones. Corn tortillas stay.',
    redmeat: 'Red meat covers beef, pork, lamb and other land mammals. Chicken, turkey and fish stay.'
  };
  const say = t => { const b = $('#rc-say'); if (b) b.innerHTML = t ? `<div class="tipbox small">${esc(t)}</div>` : ''; };
  // keep: the sheet is already open and only the Avoid / Keep to a minimum switch changed.
  function avoidSheet(keep) {
    if (!keep) { mode = 'avoid'; sel = new Map(limitList().map(k => [k, 'limit']).concat(avoidList().map(k => [k, 'avoid']))); }
    const lim = mode === 'limit', chips = g => `<div class="chips">${D.avoid.filter(a => a[2] === g).map(([k, l]) => `<button class="chip" data-act="rcKey" data-v="${k}" data-l="${esc(l)}">${l}</button>`).join('')}</div>`;
    const html = `<h2>Your foods</h2>
      <div class="seg" role="group" aria-label="What to do with the foods you pick"><button class="${lim ? '' : 'on'}" data-act="rcMode" data-v="avoid" aria-pressed="${!lim}">Avoid</button><button class="${lim ? 'on' : ''}" data-act="rcMode" data-v="limit" aria-pressed="${lim}">Keep to a minimum</button></div>
      <p class="muted small">${lim ? 'Recipes with these are set aside until you ask for them. The food is not swapped, so if you are allergic to it, use Avoid.' : 'Recipes swap these for something safe, or hide the recipe.'}</p>
      <div class="lbl" style="margin-top:12px">Whole groups</div>${chips('kind')}
      <div id="rc-say" aria-live="polite"></div>
      <div class="lbl" style="margin-top:16px">${lim ? 'Common foods' : 'Common allergies'}</div>${chips('allergen')}
      <div class="lbl" style="margin-top:16px">Meat</div>${chips('meat')}
      <div id="rc-beef"></div>
      <div class="lbl" style="margin-top:16px">Anything else</div>
      <input id="rc-food" placeholder="Type a food, like mushrooms" aria-label="${lim ? 'Type a food to keep to a minimum' : 'Type a food to avoid'}" autocomplete="off">
      <div id="rc-found"></div><div id="rc-mine"></div>
      <p class="warnmsg">This helps you choose recipes. It can't check the packages in your kitchen, so always read labels. If a reaction could be serious, ask your doctor or allergist what's safe.</p>
      <div class="setup-nav"><button class="ghost" data-act="closeModal">Cancel</button><button class="primary" data-act="rcAvoidSave">Save</button></div>`, open = keep && $('#modal-root.open .sheet');
    if (open) open.innerHTML = html; else A.modal(html); // switching doesn't slide the sheet in again
    avoidParts();
  }
  function avoidParts() {
    const beef = $('#rc-beef'), mine = $('#rc-mine'), avoided = new Set([...sel].filter(x => x[1] === 'avoid').map(x => x[0])), all = M.covers(D, avoided);
    // Each chip says where the food stands, including when a whole group already covers it.
    document.querySelectorAll('.sheet .chip[data-l]').forEach(b => {
      const k = b.dataset.v, s = sel.get(k), on = s === mode;
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
      b.textContent = b.dataset.l + (on ? '' : s === 'limit' ? ' · minimum' : s === 'avoid' ? ' · avoided' : all.has(k) ? ' · covered' : '');
    });
    if (beef) beef.innerHTML = mode === 'avoid' && (avoided.has('beef') || avoided.has('redmeat')) ? `<div class="tipbox small">None of these recipes use beef, beef broth or gelatin. Recipes will also point out packaged foods that can hide it.<br><br>If your beef allergy came from a tick bite (alpha-gal syndrome), pork, lamb and gelatin can cause it too, and so can dairy for some people. Ask your doctor or allergist. <a href="https://www.cdc.gov/alpha-gal-syndrome/about/index.html" target="_blank" rel="noopener">CDC: alpha-gal syndrome</a></div>` : '';
    const own = [...sel].filter(x => x[1] === mode).map(x => x[0]).filter(k => !D.avoid.some(a => a[0] === k && a[2] !== 'food'));
    if (mine) mine.innerHTML = own.length ? `<div class="chips" style="margin-top:10px">${own.map(k => `<button class="chip on" data-act="rcKey" data-v="${esc(k)}" aria-pressed="true" aria-label="Remove ${esc(keyName(k))}">${esc(keyName(k))} ✕</button>`).join('')}</div>` : '';
  }
  // Foods whose name matches what was typed: groups first ("Beans and chickpeas"), then single foods.
  function findFoods(q) {
    const w = q.trim().toLowerCase().replace(/(ies|es|s)$/, '');
    if (w.length < 2) return [];
    const out = D.avoid.filter(a => a[1].toLowerCase().includes(w)).map(a => [a[0], a[1]]);
    Object.keys(D.foods).forEach(id => {
      const d = D.foods[id], l = M.label(D, id).replace(/ \(.*/, '');
      if (['sp', 'salt'].includes(id) || out.some(o => o[0] === id || o[1].toLowerCase() === l.toLowerCase())) return;
      if ([d.n, d.sn || '', l].some(t => t.toLowerCase().includes(w))) out.push([id, l]);
    });
    return out.slice(0, 8);
  }
  function foundParts(q) {
    const box = $('#rc-found');
    if (!box) return;
    const all = findFoods(q), f = all.filter(x => sel.get(x[0]) !== mode);
    box.innerHTML = q.trim().length < 2 ? '' : all.length && !f.length ? '<p class="muted small" style="margin:10px 2px">Already on your list.</p>' : f.length ? `<div class="chips" style="margin-top:10px">${f.map(([k, l]) => `<button class="chip" data-act="rcKey" data-v="${k}" aria-pressed="false">+ ${esc(l)}</button>`).join('')}</div>`
      : `<p class="muted small" style="margin:10px 2px">No recipe uses “${esc(q.trim())}”, so there's nothing to avoid.</p>`;
  }

  /* ---------- Tonight's dinner (a card on Today) ---------- */
  // Dinners that fit your foods, without a long wait in the slow cooker. High-protein ones only, when there are enough.
  let poolKey = '', poolIds = [];
  function dinners() {
    const key = JSON.stringify([avoidList(), limitList(), part('swap'), !!R().lowsugar]);
    if (key === poolKey) return poolIds;
    const av = avoidSet(), all = D.recipes.filter(r => r.m === 'dinner' && own(r) !== 'slow' && !r.wait).map(r => ({ r, x: solve(r, av) })).filter(o => o.x.ok && !hasLimited(o.x).length);
    const some = (rows, test) => { const a = rows.filter(test); return a.length >= 8 ? a : rows; };
    const sweet = R().lowsugar ? some(all, o => M.lowSugar(nums(o.x, o.r))) : all;
    // Mixed up, in an order that stays the same, so each one comes round once before any repeats.
    const mix = id => { let h = 2166136261; for (const c of 'dinner ' + id) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h = Math.imul(h ^ (h >>> 15), 2246822507); return (h ^ (h >>> 13)) >>> 0; };
    poolIds = some(sweet, o => highProtein(o.r, nums(o.x, o.r))).map(o => o.r.id).sort((a, b) => mix(a) - mix(b));
    poolKey = key;
    return poolIds;
  }
  const picked = () => { const d = part('dinner'); return d.day === A.today() ? d : {}; }; // today's choice, if you made one
  function tonight() {
    const p = picked(), r = p.id && recipe(p.id), ids = dinners();
    if (r && solve(r).ok) return r;
    return ids.length ? recipe(ids[A.daysBetween('2026-01-01', A.today()) % ids.length]) : null;
  }
  // "Something else" starts half way round the list, so it doesn't use up tomorrow's idea.
  function another() {
    const ids = dinners(), n = (picked().n || 0) + 1, i = A.daysBetween('2026-01-01', A.today()), now = tonight();
    let k = n, id = null;
    do { id = ids[(i + Math.floor(ids.length / 2) + k - 1) % ids.length]; k++; } while (now && id === now.id && k <= n + ids.length);
    W().dinner = { day: A.today(), id, n: k - 1 };
    A.save();
  }
  function dinnerCard() {
    if (R().nodinner) return '';
    const head = '<div class="rc-dh"><div class="lbl">What\'s for dinner</div><button class="link small" data-act="rcDinnerOff" aria-label="Hide dinner ideas">Hide</button></div>';
    if (!R().set) {
      if (A.daysBetween(A.calc.trackStart(), A.today()) < 3) return '';
      return `<div class="card news"><div class="lbl">New</div><h2>What's for dinner?</h2><p class="small">Get one dinner idea a day, picked from the recipes. First, are there any foods you don't eat?</p>
        <div class="row-btns" style="justify-content:flex-start"><button class="primary sm" data-act="rcDinnerSet">Choose foods</button><button class="ghost sm" data-act="rcNone">I eat everything</button></div>
        <button class="link small" data-act="rcDinnerOff">No thanks</button></div>`;
    }
    if (!D) {
      if (failed) return '';
      // Swaps in just this card when the recipes arrive, so nothing you're typing on Today is lost.
      load().catch(() => {}).then(() => { const c = $('#rc-dinner'); if (c) c.outerHTML = dinnerCard(); });
      return `<div class="card" id="rc-dinner">${head}<p class="muted small rc-dwait">Picking a dinner…</p></div>`;
    }
    const r = tonight();
    if (!r) return '';
    const on = !!part('list')[r.id];
    return `<div class="card" id="rc-dinner">${head}${rowHTML(r, solve(r), false, 'today')}
      <div class="rc-do"><button class="ghost sm" data-act="rcTonight" data-id="${r.id}" aria-pressed="${on}">${on ? 'On your list ✓' : 'Add to shopping list'}</button>${dinners().length > 1 ? '<button class="ghost sm" data-act="rcOther">Something else</button>' : ''}</div></div>`;
  }

  /* ---------- My go-to meals (the tool on the Eating well page) ---------- */
  const PLAN = { breakfast: 'breakfasts', lunch: 'lunches', dinner: 'dinners', snack: 'snacks' }, PLAN_MAX = { breakfasts: 5, lunches: 5, dinners: 6, snacks: 6 };
  const planArr = r => { const p = A.S.grow && A.S.grow.plans && A.S.grow.plans['meal-plan'], a = p && p.ans && p.ans[PLAN[r.m]]; return Array.isArray(a) ? a : []; };
  const inPlan = r => planArr(r).includes(r.t);
  function togglePlan(r) {
    const S = A.S, k = PLAN[r.m], had = inPlan(r), arr = planArr(r).filter(x => String(x).trim());
    if (!had && arr.length >= PLAN_MAX[k]) return toast(`Your go-to ${k} are full (${PLAN_MAX[k]}). Take one off first.`);
    if (!S.grow || typeof S.grow !== 'object') S.grow = {};
    if (!S.grow.plans || typeof S.grow.plans !== 'object') S.grow.plans = {};
    const p = S.grow.plans['meal-plan'] = S.grow.plans['meal-plan'] || { ans: {} };
    if (!p.ans || typeof p.ans !== 'object') p.ans = {};
    p.ans[k] = had ? arr.filter(x => x !== r.t) : arr.concat(r.t);
    p.t = Date.now();
    A.save(); A.render();
    toast(had ? `Taken off your go-to ${k}` : `Added to your go-to ${k}`);
  }

  /* ---------- shopping list ---------- */
  function shop() {
    const list = part('list'), av = avoidSet(), got = part('got'), meals = [], out = [];
    Object.keys(list).forEach(id => {
      const r = recipe(id);
      if (!r) return;
      const x = solve(r, av);
      out.push({ r, sv: list[id], ok: x.ok });
      if (x.ok) meals.push({ lines: x.lines, scale: list[id] / r.sv, title: r.t });
    });
    const aisles = M.shopping(D, meals);
    let todo = 0, done = 0;
    aisles.forEach(a => a.items.forEach(i => { i.on = got[i.id] >= i.g * .995; if (a.id !== 'pantry') { if (i.on) done++; else todo++; } }));
    extras().forEach(e => { if (e.done) done++; else todo++; });
    return { meals: out, aisles, todo, done };
  }
  const tick = (on, act, id, name, sub, x) => `<div class="rc-row${on ? ' on' : ''}"><button class="rc-tick" role="checkbox" aria-checked="${on}" data-act="${act}" data-id="${esc(id)}"><span class="rc-box" aria-hidden="true">${on ? '✓' : ''}</span><span class="grow">${esc(name)}${sub ? `<small>${esc(sub)}</small>` : ''}</span></button>${x || ''}</div>`;
  function shoppingHTML() {
    const back = `<button class="back" data-act="rcListBack">‹ ${cur.lback === 'grow' ? 'Grow' : cur.lback === 'recipe' ? 'Recipe' : cur.lback === 'path' ? 'Eating well' : cur.lback === 'today' ? 'Today' : 'Recipes'}</button>`;
    if (!need()) return back + waiting();
    const s = shop(), ex = extras(), any = s.meals.length || ex.length;
    const add = `<div class="card"><div class="lbl">Add your own</div><div class="rc-add"><input id="rc-own" placeholder="Paper towels, coffee…" aria-label="Add your own item" maxlength="80" enterkeyhint="done"><button class="primary sm" data-act="rcOwn">Add</button></div>
      ${ex.map(e => tick(!!e.done, 'rcOwnTick', e.id, e.t, '', `<button class="x" data-act="rcOwnDel" data-id="${esc(e.id)}" aria-label="Remove ${esc(e.t)}">✕</button>`)).join('')}</div>`;
    if (!any) return `${back}<div class="phead">${A.ico('🛒', 'lg')}<div class="grow"><h1>Shopping list</h1></div></div>${A.emptyHTML('🛒', 'Your list is empty', 'Add a few recipes and everything you need shows up here, sorted by aisle.', '<button class="primary" data-act="rcFind">Find recipes</button>')}${add}`;
    return `${back}
      <div class="phead">${A.ico('🛒', 'lg')}<div class="grow"><div class="eyebrow">${s.todo ? `${s.todo} to get` : 'All done'}${s.done ? ` · ${s.done} ticked off` : ''}</div><h1>Shopping list</h1></div></div>
      ${s.meals.length ? `<div class="card"><div class="lbl">Recipes on this list</div>${s.meals.map(({ r, sv, ok }) => `<div class="rc-meal"><button class="grow" data-act="rcShow" data-id="${r.id}" data-from="shopping"><b>${esc(r.t)}</b><small>${ok ? plural(sv, 'serving') : 'Needs a food you avoid, so it was left out of the list'}</small></button>
        ${ok ? `<span class="rc-step"><button class="tbtn" data-act="rcMeals" data-id="${r.id}" data-v="-1" aria-label="Fewer servings of ${esc(r.t)}"${sv <= 1 ? ' disabled' : ''}>−</button><button class="tbtn" data-act="rcMeals" data-id="${r.id}" data-v="1" aria-label="More servings of ${esc(r.t)}"${sv >= 24 ? ' disabled' : ''}>+</button></span>` : ''}<button class="x" data-act="rcDrop" data-id="${r.id}" aria-label="Remove ${esc(r.t)}">✕</button></div>`).join('')}
        <button class="ghost sm" data-act="rcFind" style="margin-top:10px">+ Add another recipe</button></div>` : ''}
      ${s.aisles.map(a => `<div class="card"><div class="lbl">${esc(a.title)}</div>${a.items.map(i => tick(i.on, 'rcTick', i.id, i.name, [i.amt, i.from.length > 1 ? `for ${i.from.length} recipes` : ''].filter(Boolean).join(' · '))).join('')}</div>`).join('')}
      ${add}
      <div class="row-btns"><button class="ghost" data-act="rcShare">Share list</button><button class="ghost" data-act="rcReset">Start over</button></div>
      ${avoidList().length ? '<p class="muted small center" style="margin:16px 8px">Foods you avoid are already swapped. Read labels as you shop.</p>' : ''}`;
  }
  function shareText() {
    const s = shop(), out = ['Shopping list'];
    s.aisles.forEach(a => { const it = a.items.filter(i => !i.on); if (it.length) out.push('', a.title.toUpperCase(), ...it.map(i => `- ${i.name}${i.amt ? `: ${i.amt}` : ''}`)); });
    const ex = extras().filter(e => !e.done);
    if (ex.length) out.push('', 'OTHER', ...ex.map(e => `- ${e.t}`));
    return out.join('\n');
  }
  const copy = t => (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject(new Error('no clipboard'))).then(() => toast('List copied'), () => toast("Couldn't copy the list"));
  function addOwn() {
    const i = $('#rc-own'), t = i && i.value.trim();
    if (!t) return;
    W('extra').push({ id: A.uid(), t: t.slice(0, 80), done: false });
    A.save(); A.render();
    const n = $('#rc-own');
    if (n) n.focus();
  }

  /* ---------- hook up ---------- */
  A.addView('recipes', recipesHTML, 'grow');
  A.addView('recipe', recipeHTML, 'grow');
  A.addView('sauces', saucesHTML, 'grow');
  A.addView('shopping', shoppingHTML, 'grow');
  const relist = () => { const b = $('#rc-list'); if (b) b.innerHTML = listHTML(); };
  const toList = y => { A.go('recipes'); if (y) window.scrollTo(0, y); };
  A.addActs({
    rcRetry: () => { failed = false; load().catch(() => toast("Still can't load them. Check your connection.")).then(() => A.render()); },
    rcOpen: el => { ui.from = el.dataset.from || 'path'; ui.y = 0; A.go('recipes'); },
    rcShow: el => {
      const f = el.dataset.from;
      if (f === 'recipe') trail.push({ id: cur.id, sv: cur.sv, back: cur.back, way: cur.way, y: window.scrollY }); else trail = [];
      if (f === 'recipes') ui.y = window.scrollY; else if (f === 'sauces') ui.sy = window.scrollY; else if (f === 'shopping' && cur.lback === 'recipe') cur.lback = 'recipes';
      cur = Object.assign(cur, { id: el.dataset.id, sv: 0, back: el.dataset.from, way: f === 'recipes' ? wayFor(recipe(el.dataset.id)) : '' });
      if (f !== 'recipe') A.addView('recipe', recipeHTML, f === 'today' ? 'today' : 'grow'); // light up the tab it was opened from
      A.go('recipe');
    },
    rcBack: () => {
      const p = cur.back === 'recipe' && trail.pop();
      if (p) { cur = Object.assign(cur, { id: p.id, sv: p.sv, back: p.back, way: p.way }); A.go('recipe'); return window.scrollTo(0, p.y); }
      if (cur.back === 'shopping' || cur.back === 'today') return A.go(cur.back);
      if (cur.back === 'sauces') { A.go('sauces'); return window.scrollTo(0, ui.sy || 0); }
      toList(ui.y);
    },
    rcSauces: () => { ui.y = window.scrollY; A.go('sauces'); },
    rcSaucesBack: () => toList(ui.y),
    rcBold: el => { const w = W(); if (el.dataset.v) w.bold = true; else delete w.bold; A.save(); A.render(); const b = $(`[data-act="rcBold"][data-v="${el.dataset.v}"]`); if (b) b.focus({ preventScroll: true }); },
    rcList: el => { const f = el.dataset.from; if (f === 'recipes') ui.y = window.scrollY; cur.lback = f; A.go('shopping'); },
    rcListBack: () => (cur.lback === 'grow' || cur.lback === 'today' ? A.go(cur.lback) : cur.lback === 'path' ? A.run('growPath', { area: 'eating' }) : cur.lback === 'recipe' && cur.id ? A.go('recipe') : toList(ui.y)),
    rcFind: () => { cur.lback = cur.lback === 'recipe' ? 'recipes' : cur.lback; toList(ui.y); },
    rcMeal: el => { ui.meal = el.dataset.v; ui.q = ''; delete ui.f.saved; A.render(); },
    rcFilter: el => { const v = el.dataset.v; if (v === 'sugar') { const w = W(); if (w.lowsugar) delete w.lowsugar; else w.lowsugar = true; A.save(); } else if (ui.f[v]) delete ui.f[v]; else ui.f[v] = 1; A.render(); },
    rcClear: () => { ui.q = ''; ui.f = {}; if (R().lowsugar) { delete W().lowsugar; A.save(); } A.render(); },
    rcLim: () => { ui.lim = !ui.lim; relist(); const b = $('[data-act="rcLim"]'); if (b) b.focus({ preventScroll: true }); },
    rcWay: el => { cur.way = el.dataset.v; A.render(); const b = $(`[data-act="rcWay"][data-v="${cur.way}"]`); if (b) b.focus({ preventScroll: true }); },
    rcNone: () => { const w = W(); w.set = true; w.avoid = avoidList(); A.save(); A.render(); },
    rcAvoid: () => avoidSheet(),
    rcKey: el => {
      const k = el.dataset.v, was = sel.get(k);
      // A food you avoid never turns into one you only limit by a stray tap. Take it off Avoid first.
      if (mode === 'limit' && was === 'avoid') return say(`You avoid ${low(keyName(k))}. To change that, tap Avoid above and turn it off first.`);
      if (was === mode) sel.delete(k); else sel.set(k, mode);
      say(sel.get(k) === mode ? COVERS[k] || '' : '');
      avoidParts();
      const i = $('#rc-food'), typed = !!el.closest('#rc-found');
      if (typed && i) { i.value = ''; i.focus(); }
      if (i) foundParts(i.value);
    },
    rcMode: el => { mode = el.dataset.v; avoidSheet(true); const b = $(`[data-act="rcMode"][data-v="${mode}"]`); if (b) b.focus(); },
    rcAvoidSave: () => {
      const w = W(), of = m => [...sel].filter(x => x[1] === m).map(x => x[0]), l = of('limit');
      w.avoid = of('avoid'); w.set = true;
      if (l.length) w.limit = l; else delete w.limit;
      A.save(); A.closeModal(); A.render(); toast(sel.size ? 'Saved. Recipes now work around those foods.' : 'Saved');
    },
    rcServ: el => {
      const r = recipe(cur.id), sv = Math.min(24, Math.max(1, (cur.sv || part('list')[r.id] || r.sv) + +el.dataset.v));
      cur.sv = sv;
      if (part('list')[r.id]) { W('list')[r.id] = sv; A.save(); }
      A.render();
    },
    rcSwap: el => swapSheet(el.dataset.f),
    rcUse: el => {
      const all = W('swap'), mine = all[cur.id] = all[cur.id] || {}, f = el.dataset.f, v = el.dataset.v;
      if (v === f) delete mine[f]; else mine[f] = v;
      if (!Object.keys(mine).length) delete all[cur.id];
      A.save(); A.closeModal(); A.render();
    },
    rcPick: el => {
      const id = el.dataset.id, r = recipe(id), list = W('list');
      if (list[id]) { delete list[id]; A.save(); A.render(); return toast('Taken off your shopping list'); }
      list[id] = cur.sv || r.sv;
      A.save(); A.render();
      toast('Added to your shopping list', 'See list', () => { cur.lback = 'recipe'; A.go('shopping'); });
    },
    rcFav: el => { const f = W('fav'), id = el.dataset.id; if (f[id]) delete f[id]; else f[id] = Date.now(); A.save(); A.render(); toast(f[id] ? 'Saved. Find it with the Saved filter.' : 'No longer saved'); },
    rcTonight: el => {
      const id = el.dataset.id, list = W('list');
      if (list[id]) { delete list[id]; A.save(); A.render(); return toast('Taken off your shopping list'); }
      list[id] = recipe(id).sv;
      W().dinner = { day: A.today(), id, n: picked().n || 0 }; // it stays tonight's dinner, even if your food settings change
      A.save(); A.render();
      toast('Added to your shopping list', 'See list', () => { cur.lback = 'today'; A.go('shopping'); });
    },
    rcOther: () => { another(); A.render(); const b = $('[data-act="rcOther"]'); if (b) b.focus({ preventScroll: true }); },
    rcDinnerOff: () => { W().nodinner = true; A.save(); A.render(); toast('Dinner ideas are off. Turn them on in Recipes.', 'Undo', () => { delete W().nodinner; A.save(); A.render(); }); },
    rcDinnerOn: () => { delete W().nodinner; A.save(); A.render(); toast("Today's dinner idea is back on Today"); },
    rcDinnerSet: () => load().then(() => avoidSheet(), () => toast("Can't load the recipes. Check your connection.")),
    rcDinners: () => { ui.meal = 'dinner'; ui.q = ''; ui.f = { protein: 1 }; ui.y = 0; ui.from = 'grow'; A.go('recipes'); },
    rcGoto: el => togglePlan(recipe(el.dataset.id)),
    rcCal: () => { const w = W(); if (w.nocal) delete w.nocal; else w.nocal = true; A.save(); A.render(); },
    rcTick: el => { const g = W('got'), id = el.dataset.id, i = shop().aisles.flatMap(a => a.items).find(x => x.id === id); if (!i) return; if (i.on) delete g[id]; else g[id] = Math.round(i.g * 10) / 10 + .1; A.save(); A.render(); },
    rcMeals: el => { const l = W('list'), id = el.dataset.id; l[id] = Math.min(24, Math.max(1, l[id] + +el.dataset.v)); A.save(); A.render(); },
    rcDrop: el => { const l = W('list'), id = el.dataset.id, was = l[id]; delete l[id]; A.save(); A.render(); toast('Removed', 'Undo', () => { W('list')[id] = was; A.save(); A.render(); }); },
    rcOwn: addOwn,
    rcOwnTick: el => { const e = extras().find(x => x.id === el.dataset.id); if (e) { e.done = !e.done; A.save(); A.render(); } },
    rcOwnDel: el => { W().extra = extras().filter(x => x.id !== el.dataset.id); A.save(); A.render(); },
    rcShare: () => { const t = shareText(); if (navigator.share) navigator.share({ title: 'Shopping list', text: t }).catch(e => { if (e && e.name !== 'AbortError') copy(t); }); else copy(t); },
    rcReset: () => A.confirmModal('Start a new list?', '<p>This takes off every meal, tick and item you added. Your saved recipes stay.</p>', 'Start over', () => { const w = W(); w.list = {}; w.got = {}; w.extra = []; A.save(); A.render(); toast('List cleared'); })
  });
  document.addEventListener('input', e => {
    if (e.target.id === 'rc-q') {
      ui.q = e.target.value; relist();
      document.querySelectorAll('[data-act="rcMeal"]').forEach(b => { const on = !ui.q && !ui.f.saved && b.dataset.v === ui.meal; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    }
    if (e.target.id === 'rc-food') foundParts(e.target.value);
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    if (e.target.id === 'rc-own') { e.preventDefault(); addOwn(); }
    if (e.target.id === 'rc-q') e.target.blur();
  });

  /* ---------- ways in ---------- */
  const entry = from => {
    const c = listCount();
    if (c && !D && !failed) need();
    return `<div class="card list-card"><button class="hrow" data-act="rcOpen" data-from="${from}">${A.ico('🍽️')}<span class="grow"><b>Recipes</b><small>160 healthy meals and snacks, plus sauces and spice mixes</small></span><span class="chev">›</span></button>
      ${c ? `<button class="hrow" data-act="rcList" data-from="${from}">${A.ico('🛒')}<span class="grow"><b>Shopping list</b><small>${D ? esc(listLine()) : 'Your meals and what to buy'}</small></span><span class="chev">›</span></button>` : ''}</div>`;
  };
  if (A.grow && A.grow.addPathCard) A.grow.addPathCard(area => (area === 'eating' ? entry('path') : ''));
  if (A.grow && A.grow.addHomeCard) A.grow.addHomeCard(() => entry('grow'));
  A.addTodayCard(dinnerCard);
})();
