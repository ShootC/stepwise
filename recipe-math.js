/* Stepwise recipe maths: swaps for foods you avoid, calories, amounts, and the shopping list.
   No screens and no saved data in here, so scripts/validate-recipes.js can test the same code the app runs.
   The data is content/recipes.json. */
(function (root) {
  'use strict';

  /* ---------- foods you avoid ---------- */
  // avoid is a Set of keys: a tag such as 'milk' or 'pepper', or one food's id such as 'mushroom'.
  function hit(D, id, avoid) {
    if (avoid.has(id)) return id;
    const t = (D.foods[id] && D.foods[id].t) || [];
    return t.find(x => avoid.has(x)) || null;
  }
  // The keys a list covers: avoiding legumes also means peanut and soy warnings on packages matter.
  function covers(D, avoid) {
    const out = new Set(avoid);
    D.avoid.forEach(a => { if (avoid.has(a[0]) && a[3]) a[3].forEach(k => out.add(k)); });
    return out;
  }
  const grams = (D, l) => l.q * (D.foods[l.f].u[l.u] || 0);
  const isRaw = (D, id) => D.foods[id].g === 'meat' && !!D.foods[id].done;

  // What could stand in for one line of a recipe, best first: the recipe's own ideas, then the food's usual ones.
  function options(D, line) {
    const out = (line.w || []).map(w => ({ f: w.f, q: w.q, u: w.u, note: w.x || '' }));
    if (line.must) return out;
    const usual = (id, q, u, depth) => {
      (D.foods[id].w || []).forEach(([to, mult, note]) => {
        if (to === line.f || out.some(o => o.f === to)) return;
        // Never raw meat by way of a second food: cooked chicken must not turn into tofu and then raw chicken.
        if (id !== line.f && isRaw(D, to) && !isRaw(D, line.f)) return;
        out.push(Object.assign({ f: to, note: note || '' }, convert(D, id, q, u, to, mult || 1)));
      });
      if (depth) (D.foods[id].w || []).forEach(([to, mult]) => { const c = convert(D, id, q, u, to, mult || 1); usual(to, c.q, c.u, depth - 1); });
    };
    usual(line.f, line.q, line.u, 1);
    return out;
  }
  // The same amount in the same unit where that makes sense, or the same weight in a unit the new food has.
  function convert(D, from, q, u, to, mult) {
    const a = D.foods[from], b = D.foods[to];
    if (u === 'taste') return { q, u };
    if (mult === 1 && b.u[u] && !['each', 'can', 'slice', 'clove'].includes(u)) return { q, u };
    if (mult === 1 && u === 'each' && b.u.each && Math.abs(a.u.each - b.u.each) / a.u.each < .5) return { q, u };
    const g = q * a.u[u] * mult;
    const unit = b.b && b.u[b.b] ? b.b : ['cup', 'tbsp', 'tsp', 'each', 'oz'].find(x => b.u[x]);
    const n = g / b.u[unit];
    const step = b.whole || unit === 'slice' ? 1 : unit === 'each' ? .5 : .25;
    return { q: Math.max(step, Math.round(n / step) * step), u: unit };
  }

  // A recipe with every avoided food swapped or left out. ok is false when a food it can't do without has no safe swap.
  // picks: swaps chosen by hand, { food id: the id to use instead }.
  // limit: foods to keep to a minimum. They are never swapped out, but a swap won't bring one in if there's another choice.
  // bold: use about half again as much of every seasoning. Salt stays the same.
  function resolve(D, r, avoid, picks, limit, bold) {
    const lines = [], blocked = [];
    r.i.forEach(l => {
      const why = hit(D, l.f, avoid), base = { of: l.f, f: l.f, q: l.q, u: l.u, x: l.x || '', opt: !!l.opt };
      let safe = options(D, l).filter(o => !hit(D, o.f, avoid));
      if (limit && limit.size) safe = safe.filter(o => !hit(D, o.f, limit)).concat(safe.filter(o => hit(D, o.f, limit)));
      const pick = picks && picks[l.f] && safe.find(o => o.f === picks[l.f]);
      if (pick) return lines.push(Object.assign(base, { f: pick.f, q: pick.q, u: pick.u, x: keep(l, pick), note: pick.note, why: why || 'pick' }));
      if (!why) return lines.push(base);
      if (safe.length) return lines.push(Object.assign(base, { f: safe[0].f, q: safe[0].q, u: safe[0].u, x: keep(l, safe[0]), note: safe[0].note, why }));
      if (l.opt || (D.foods[l.f].skip && !l.must)) return lines.push(Object.assign(base, { out: true, why }));
      blocked.push({ f: l.f, why });
    });
    if (bold && canBold(D, r)) lines.forEach(l => { if (!l.out && D.foods[l.f].sz) { l.q = bolder(l.q); l.bold = true; } });
    return { ok: !blocked.length, blocked, lines, changed: lines.filter(l => l.why) };
  }
  // Half again as much, rounded up to a quarter spoon so it can be measured: 1 tsp becomes 1½, and ½ becomes ¾.
  const bolder = q => Math.ceil(q * 6 - .01) / 4;
  // A spice mix is already all spice, and some recipes have nothing to turn up.
  const canBold = (D, r) => r.m !== 'mix' && r.i.some(l => D.foods[l.f].sz);
  // The foods in these lines that you keep to a minimum, as their keys.
  const limited = (D, lines, limit) => [...new Set(lines.filter(l => !l.out).map(l => hit(D, l.f, limit)).filter(Boolean))];
  // "sliced" or "chopped" still fits a swap. A note about buying or opening the first food does not.
  function keep(l, o) {
    if ((l.w || []).some(w => w.f === o.f)) return '';
    return /^(finely |thinly )?(chopped|sliced|shredded|halved|chopped small|warm|warmed|to serve|toasted|toasted, to serve)$/.test(l.x || '') ? l.x : '';
  }

  /* ---------- calories, protein, fiber and sugar for one serving ---------- */
  function nutrition(D, lines, servings) {
    let k = 0, p = 0, f = 0, s = 0, a = 0;
    lines.forEach(l => { if (l.out) return; const d = D.foods[l.f], g = grams(D, l) / 100; k += d.k * g; p += d.p * g; f += d.f * g; s += (d.su || 0) * g; if (d.ad) a += (d.su || 0) * g; });
    return { cal: Math.round(k / servings / 10) * 10, protein: Math.round(p / servings), fiber: Math.round(f / servings), sugar: Math.round(s / servings), added: Math.round(a / servings) };
  }
  // Low sugar: 10 g or less in a serving, with no more than a teaspoon of it added.
  const lowSugar = n => n.sugar <= 10 && n.added <= 4;

  /* ---------- amounts ---------- */
  const FR = [[0, ''], [.125, '⅛'], [.25, '¼'], [.333, '⅓'], [.5, '½'], [.667, '⅔'], [.75, '¾'], [1, '']];
  function frac(n) {
    if (n >= 10) return String(Math.round(n));
    let w = Math.floor(n), r = n - w;
    const set = n >= 3 ? FR.filter(x => [0, .5, 1].includes(x[0])) : n >= 1 ? FR.filter(x => x[0] !== .125) : FR;
    let best = set[0];
    set.forEach(x => { if (Math.abs(x[0] - r) < Math.abs(best[0] - r)) best = x; });
    if (best[0] === 1) { w++; best = FR[0]; }
    if (!w && !best[1]) return '⅛';
    return (w || '') + best[1];
  }
  // Scaled amounts move to a handier unit: 8 tbsp becomes ½ cup.
  function tidy(d, q, u) {
    if (u === 'tsp' && q >= 3 && d.u.tbsp) { q /= 3; u = 'tbsp'; }
    if (u === 'cup' && q < .24 && d.u.tbsp) { q *= d.u.cup / d.u.tbsp; u = 'tbsp'; }
    if (u === 'tbsp' && q < .5 && d.u.tsp) { q *= 3; u = 'tsp'; }
    if (u === 'tbsp' && q >= 4 && d.u.cup && d.u.cup / d.u.tbsp > 12) { q *= d.u.tbsp / d.u.cup; u = 'cup'; }
    if (u === 'oz' && q >= 16) { q /= 16; u = 'lb'; }
    if (u === 'lb' && q < .5) { q *= 16; u = 'oz'; }
    return [q, u];
  }
  const UNIT = { cup: ['cup', 'cups'], clove: ['clove', 'cloves'], slice: ['slice', 'slices'] };
  // { amt: '1½ cups', name: 'baby spinach' }
  function amount(D, l, scale) {
    const d = D.foods[l.f];
    if (l.u === 'taste') return { amt: '', name: cap(d.n) + ', to taste' };
    let q = l.q * (scale || 1), u = l.u;
    if ((scale && scale !== 1) || l.bold) [q, u] = tidy(d, q, u);
    if (d.whole && u === 'each') q = Math.max(1, Math.round(q));
    const txt = frac(q), many = q > 1.06;
    if (u === 'each') return { amt: txt, name: d.o ? d.o[many ? 1 : 0] : d.n };
    if (u === 'can') return { amt: `${txt} ${many ? 'cans' : 'can'}`, name: `${d.n} (${d.can})` };
    return { amt: `${txt} ${UNIT[u] ? UNIT[u][many ? 1 : 0] : u}`, name: d.n };
  }
  const shortName = (D, id) => D.foods[id].s || D.foods[id].n;
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const label = (D, id) => { const d = D.foods[id]; return cap(d.sn || (d.o ? d.o[1] : d.n)); };

  /* ---------- steps ---------- */
  // {chx} is the name of the food really being used, {chx@} is how to tell it's cooked, and {shrimp#2 minutes a side} is a time
  // that only holds for shrimp, so a swap shows its own. A food that was left out is marked.
  // wrap(kind, text) lets the app style the pieces; kind is 'swap' or 'out'. way is 'air' in air fryer steps, which have their own times.
  function step(D, text, lines, wrap, way) {
    const w = wrap || ((k, t) => k === 'out' ? `[skip the ${t}]` : t);
    const by = {};
    lines.forEach(l => { by[l.of] = l; });
    return text.split(/(\{\w+(?:@|#[^}]*)?\})/).map(p => {
      const m = /^\{(\w+)(@|#[^}]*)?\}$/.exec(p);
      if (!m) return w('text', p);
      const l = by[m[1]];
      if (!l) return w('text', '');
      if (m[2] === '@') return w('text', D.foods[l.f].done || "it's cooked through");
      if (m[2]) return w(l.f === l.of ? 'text' : 'swap', l.f === l.of ? m[2].slice(1) : (way && D.foods[l.f][way]) || D.foods[l.f].pan || 'a few minutes');
      if (l.out) return w('out', shortName(D, l.of));
      return w(l.why ? 'swap' : 'text', shortName(D, l.f));
    }).join('');
  }

  /* ---------- shopping list ---------- */
  const up = (n, to) => Math.max(to, Math.ceil((n - to * .08) / to) * to);
  // Pounds to buy, never less than needed. Amounts read in quarters up to 3 lb, then halves, then whole pounds,
  // so round up to one of those: 3¼ would read as 3.
  const pounds = n => { const s = n > 10.02 ? 1 : n > 3.02 ? .5 : .25; return `${frac(Math.ceil((n - .02) / s) * s)} lb`; };
  // What to buy for an amount in grams, in the way a store sells it.
  function buy(d, g) {
    const u = d.b;
    if (d.sz) { // seasonings: roughly how much, so you can tell if the jar has enough
      const t = g / d.u.tsp;
      return t < 3 ? `about ${frac(Math.max(.25, Math.ceil(t * 4 - .01) / 4))} tsp` : `about ${frac(Math.ceil(t / 3 * 2 - .01) / 2)} tbsp`;
    }
    if (d.pantry || !u) return '';
    const n = g / d.u[u];
    if (u === 'each') return String(up(n, 1));
    if (u === 'can') { const c = up(n, 1); return `${c} ${c > 1 ? 'cans' : 'can'} (${d.can})`; }
    if (u === 'lb') return n < .45 ? `${up(n * 16, 1)} oz` : pounds(n);
    if (u === 'oz') return n >= 24 ? pounds(n / 16) : `${up(n, 1)} oz`;
    if (u === 'clove') { const c = up(n, 1); return `${c} ${c > 1 ? 'cloves' : 'clove'}`; }
    if (u === 'slice') { const c = up(n, 1); return `${c} ${c > 1 ? 'slices' : 'slice'}`; }
    if (u === 'tbsp') { if (n < 4) return `${up(n, .5) % 1 ? frac(up(n, .5)) : up(n, .5)} tbsp`; }
    const cup = d.u.cup || d.u.tbsp * 16, c = up(g / cup, g / cup < 1 ? .25 : .5);
    const oz = Math.round(g / 28.35), heavy = ['produce', 'frozen', 'nuts', 'grain'].includes(d.g) && oz >= 2;
    return `${frac(c)} ${c > 1 ? 'cups' : 'cup'}${heavy ? ` (about ${oz >= 16 ? frac(Math.round(oz / 4) / 4) + ' lb' : oz + ' oz'})` : ''}`;
  }
  // meals: [{ lines, scale, title }]. Returns the aisles in order, each with its foods and which meals need them.
  function shopping(D, meals) {
    const by = {};
    meals.forEach(m => m.lines.forEach(l => {
      if (l.out || l.f === 'sp') return;
      const e = by[l.f] = by[l.f] || { id: l.f, g: 0, from: [] };
      e.g += grams(D, l) * m.scale;
      if (!e.from.includes(m.title)) e.from.push(m.title);
    }));
    return D.aisles.map(([id, title]) => ({
      id, title,
      items: Object.values(by).filter(e => (D.foods[e.id].pantry ? 'pantry' : D.foods[e.id].g) === id)
        .map(e => Object.assign(e, { name: label(D, e.id), amt: buy(D.foods[e.id], e.g) }))
        .sort((a, b) => a.name.localeCompare(b.name))
    })).filter(a => a.items.length);
  }

  // Package warnings for the foods being avoided, for the lines really being used.
  function labels(D, lines, avoid) {
    const out = [], all = covers(D, avoid);
    lines.forEach(l => {
      if (l.out) return;
      const may = D.foods[l.f].may || {};
      Object.keys(may).filter(k => all.has(k)).forEach(k => { if (!out.some(o => o.txt === may[k])) out.push({ f: l.f, k, name: cap(shortName(D, l.f)), txt: may[k] }); });
    });
    return out;
  }

  root.StepwiseRecipeMath = { hit, covers, isRaw, options, resolve, canBold, limited, nutrition, lowSugar, amount, frac, step, shopping, labels, label, shortName, buy, cap };
})(typeof window !== 'undefined' ? window : globalThis);
