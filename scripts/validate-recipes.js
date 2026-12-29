// Checks content/recipes.json with the same code the app uses. Run: node scripts/validate-recipes.js
// Pass -v to list every swap made for each food on the avoid list.
const fs = require('fs'), path = require('path');
require('../recipe-math.js');
const M = globalThis.StepwiseRecipeMath, V = process.argv.includes('-v');
const D = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'content', 'recipes.json'), 'utf8'));
const errs = [], bad = m => errs.push(m), F = D.foods, aisles = new Set(D.aisles.map(a => a[0])), keys = new Set(D.avoid.map(a => a[0]));
const UNITS = new Set(['each', 'cup', 'tbsp', 'tsp', 'oz', 'lb', 'can', 'clove', 'slice', 'taste']);
const BEEF = /\b(beef|steak|veal|tallow|suet|brisket|bresaola|gelatin|oxtail|worcestershire|meatloaf)\b/i;

/* foods */
for (const id in F) {
  const d = F[id];
  if (!d.n || !aisles.has(d.g) && d.g !== 'sauce' && d.g !== 'spice') bad(`${id}: name or aisle`);
  if ((d.g === 'sauce' || d.g === 'spice') && !d.pantry && id !== 'nooch') bad(`${id}: sauces and spices are pantry foods`);
  if (![d.k, d.p, d.f].every(n => typeof n === 'number' && n >= 0) || d.k > 900 || d.p > 60) bad(`${id}: nutrition`);
  if (!['sp', 'salt', 'bpowder'].includes(id) && !d.k) bad(`${id}: no calories`);
  if (d.su !== undefined && !(d.su >= 0 && d.su <= 100 && d.su * 3.6 <= d.k + 15)) bad(`${id}: ${d.su} g of sugar does not fit ${d.k} calories`);
  for (const u in d.u) if (!UNITS.has(u) || !(d.u[u] > 0)) bad(`${id}: unit ${u}`);
  if (d.sz && (d.g !== 'spice' || !d.u.tsp || !d.u.tbsp)) bad(`${id}: a seasoning needs tsp and tbsp`);
  if (d.b && !d.u[d.b]) bad(`${id}: is sold by ${d.b} but has no such unit`);
  if (d.u.each && !d.o) bad(`${id}: needs singular and plural names`);
  if (d.u.can && !d.can) bad(`${id}: needs a can size`);
  (d.w || []).forEach(([to]) => { if (!F[to]) bad(`${id}: unknown swap ${to}`); });
  (d.t || []).forEach(t => { if (!keys.has(t) && !F[t] && t !== 'garlic') bad(`${id}: tag ${t} is not on the avoid list`); });
  Object.keys(d.may || {}).forEach(t => { if (!keys.has(t)) bad(`${id}: label note for unknown ${t}`); if ((d.t || []).includes(t)) bad(`${id}: label note for ${t}, which it contains`); });
  if (BEEF.test([d.n, d.s, d.sn, ...(d.o || [])].join(' '))) bad(`${id}: beef`);
}
// Foods that contain an allergen by their name must carry its tag.
const MUST = { vinegar: /\b(vinegar|mustard|pickle|hot sauce|chili garlic sauce)\b/i, milk: /\b(yogurt|cheese|cheddar|feta|mozzarella|parmesan|ricotta|low-fat milk|butter$)/i, egg: /\begg/i, wheat: /\b(whole-wheat|flour|bulgur|couscous|soy sauce|cracker)/i, soy: /\b(soy|tofu|edamame|tamari|miso|tempeh)/i, sesame: /\b(sesame|tahini|hummus)/i, fish: /\b(salmon|tuna|cod|tilapia|anchov|sardine)/i, shellfish: /\b(shrimp|crab|lobster|clam)/i, peanut: /\bpeanut/i, treenut: /\b(almond|walnut|pistachio|cashew|pecan|hazelnut)/i, chicken: /\bchicken\b/i, turkey: /\bturkey\b/i, pork: /\bpork\b|\bham\b|\bbacon\b/i };
const NOT = { milk: ['soyyog', 'cocoyog', 'pb', 'almb', 'sunb'], wheat: ['gfflour'] };
for (const id in F) for (const t in MUST) if (MUST[t].test(F[id].n) && !(F[id].t || []).includes(t) && id !== t && !(NOT[t] || []).includes(id)) bad(`${id} (${F[id].n}) should be tagged ${t}`);

// Every food in a group must carry the group's tag, so one tap covers them all.
const LEG = /\b(lentil|chickpea|hummus|peas?|peanuts?|edamame|tofu|soy|tamari|(black|kidney|white) beans)\b/i, BREAD = /\b(bread|muffin|pita|whole-wheat tortilla)/i, RED = /\b(pork|ham|bacon|lamb|venison|bison)\b/i;
for (const id in F) for (const [tag, re] of [['legume', LEG], ['bread', BREAD], ['redmeat', RED]]) { const has = (F[id].t || []).includes(tag), says = re.test(F[id].n); if (says && !has) bad(`${id} (${F[id].n}) should be tagged ${tag}`); }
for (const id in F) for (const t of ['bean', 'lentil', 'pea', 'peanut', 'soy']) if ((F[id].t || []).includes(t) && !F[id].t.includes('legume')) bad(`${id}: ${t} without legume`);

/* recipes */
// The same checks for the main steps and for an air fryer or slow cooker way of making it.
function steps(at, r, st, seen, way) {
  const txt = st.join(' '), tok = new Set([...txt.matchAll(/\{(\w+)(?:@|#[^}]+)?\}/g)].map(m => m[1]));
  tok.forEach(t => { if (!seen.has(t)) bad(`${at}: a step uses ${t}, which is not an ingredient`); });
  seen.forEach(f => { if (!tok.has(f)) bad(`${at}: ${f} is never used in the steps`); });
  if (/[{}]/.test(txt.replace(/\{\w+(?:@|#[^}]+)?\}/g, ''))) bad(`${at}: stray bracket`);
  r.i.filter(l => M.isRaw(D, l.f) && l.f !== 'tofu').forEach(l => { if (!txt.includes(`{${l.f}@}`)) bad(`${at}: no step says how to tell the ${l.f} is cooked`); });
  if (/\b1\d\d°F/.test(txt.replace(/\((160|165)°F\)/g, ''))) bad(`${at}: an inside temperature is typed into a step. Use {food@}`);
  if (BEEF.test(txt)) bad(`${at}: beef`);
  if (way === 'air' && !/\bair fry/i.test(txt)) bad(`${at}: air fryer steps never air fry`);
  if (way === 'slow' && !/slow cooker/i.test(txt)) bad(`${at}: slow cooker steps never use it`);
  if (way !== 'air' && !way && /\{(chx|thigh|salmon|cod|tilapia|shrimp|tofu)#/.test(txt) && !r.tags.includes('air') && /air fry/i.test(txt)) bad(`${at}: uses the air fryer but isn't tagged`);
  return txt;
}
const ids = new Set(), per = {}; // per: recipes of each kind
const RANGE = { breakfast: [270, 460], lunch: [310, 500], dinner: [350, 530], snack: [80, 230], sauce: [10, 140], mix: [5, 40] };
const EXTRA = new Set(D.extras.map(a => a[0])), SEASON = { lunch: 2, dinner: 2 };
for (const r of D.recipes) {
  const at = r.t;
  if (ids.has(r.id)) bad(`${at}: id used twice`); ids.add(r.id);
  per[r.m] = (per[r.m] || 0) + 1;
  if (!RANGE[r.m] || !(r.sv > 0) || !(r.min > 0) || !r.ic || r.st.length < 1 || r.i.length < 2) bad(`${at}: missing parts`);
  const seen = new Set();
  r.i.forEach(l => { if (seen.has(l.f)) bad(`${at}: ${l.f} listed twice`); seen.add(l.f); [l, ...(l.w || [])].forEach(x => { if (!F[x.f]) bad(`${at}: unknown food ${x.f}`); else if (!F[x.f].u[x.u] || !(x.q > 0)) bad(`${at}: amount of ${x.f}`); }); });
  const own = r.tags.includes('air') ? 'air' : r.tags.includes('slow') ? 'slow' : '', txt = steps(at, r, r.st, seen, own);
  for (const w in r.ways || {}) { const x = r.ways[w]; if (!['air', 'slow'].includes(w) || w === own || !(x.min > 0) || (w === 'slow') !== !!x.wait) bad(`${at}: ${w} way is incomplete`); steps(`${at} (${w})`, r, x.st, seen, w); }
  if (own === 'slow' && !r.wait) bad(`${at}: slow cooker recipe without a cooking time`);
  const n = M.nutrition(D, r.i, r.sv), [lo, hi] = RANGE[r.m];
  if (n.cal < lo || n.cal > hi) bad(`${at}: ${n.cal} calories is outside ${lo} to ${hi}`);
  if (r.tags.includes('nocook') && /\b(oven|simmer|boil|bake|roast|fry|microwave|air fry|slow cooker|heat the)\b/i.test(txt)) bad(`${at}: marked no-cook but a step cooks`);
  if (BEEF.test(at) || BEEF.test(r.tip || '')) bad(`${at}: beef`);
  if (EXTRA.has(r.m) !== !!r.per) bad(`${at}: a sauce or mix says how big a serving is, and a meal does not`);
  (r.go || []).forEach(g => { const x = D.recipes.find(y => y.id === g); if (!x || !EXTRA.has(x.m)) bad(`${at}: goes with ${g}, which is not a sauce or mix`); });
  // Savory food needs seasoning: 2 or more for lunch and dinner, and something wherever salt and pepper go.
  const sz = r.i.filter(l => F[l.f].sz);
  if (sz.length < (SEASON[r.m] || (seen.has('sp') && !['soy', 'hot'].some(f => seen.has(f)) && !EXTRA.has(r.m) ? 1 : 0))) bad(`${at}: only ${sz.length} seasonings`);
  const bold = M.resolve(D, r, new Set(), null, null, true).lines;
  r.i.forEach((l, i) => { const up = bold[i].q / l.q, want = F[l.f].sz && r.m !== 'mix'; if (want ? !(up >= 1.5 && up <= 2) : up !== 1) bad(`${at}: Bold changes ${l.f} by ${up}`); const a = M.amount(D, bold[i], 1); if (/undefined|NaN/.test(a.amt + a.name)) bad(`${at}: Bold ${l.f} reads "${a.amt} ${a.name}"`); });
  if (EXTRA.has(r.m) && ['milk', 'wheat', 'legume', 'redmeat'].some(t => r.i.some(l => (F[l.f].t || []).includes(t)))) bad(`${at}: sauces and mixes are made without milk, wheat, legumes or red meat`);
  if (EXTRA.has(r.m) && !M.lowSugar(n)) bad(`${at}: ${n.sugar} g of sugar is not low sugar`);
}
for (const [m] of D.meals) if (!(per[m] >= 30)) bad(`${m}: ${per[m]} recipes, expected at least 30`);

/* the avoid list: nothing avoided may ever come through, alone or in pairs */
const opts = D.avoid.map(a => a[0]).concat(Object.keys(F).filter(i => !['sp', 'salt'].includes(i)));
const core = D.avoid.filter(a => a[2] !== 'food').map(a => a[0]);
let runs = 0;
// Raw meat may only stand in for other raw meat, or for tofu in a recipe that cooks it and says when it's done.
function rawOK(r, from, to) {
  if (from === to || !M.isRaw(D, to) || M.isRaw(D, from)) return;
  if (r.tags.includes('nocook') || !r.st.join(' ').includes(`{${from}@}`)) bad(`${r.t}: ${from} could become raw ${to}`);
}
function check(list, limit) {
  const avoid = new Set(list), lim = new Set(limit || []), left = {};
  for (const r of D.recipes) {
    const x = M.resolve(D, r, avoid, null, lim); runs++;
    if (!x.ok || (limit && M.limited(D, x.lines, lim).length)) continue;
    left[r.m] = (left[r.m] || 0) + 1;
    x.lines.forEach(l => {
      if (!l.out) rawOK(r, l.of, l.f);
      if (!l.out && M.hit(D, l.f, avoid)) bad(`${r.t}: still has ${l.f} when avoiding ${list}`);
      if (!F[l.f].u[l.u] || !(l.q > 0)) bad(`${r.t}: swap to ${l.f} has no amount`);
      const a = M.amount(D, l, 1); if (/undefined|NaN/.test(a.amt + a.name)) bad(`${r.t}: ${l.f} reads "${a.amt} ${a.name}"`);
    });
    const st = r.st.map(s => M.step(D, s, x.lines)).concat(...Object.entries(r.ways || {}).map(([w, y]) => y.st.map(s => M.step(D, s, x.lines, null, w)))).join(' ');
    if (/undefined|\{|\}/.test(st)) bad(`${r.t}: step text breaks when avoiding ${list}`);
    const n = M.nutrition(D, x.lines, r.sv); if (!(n.cal > 40 && n.cal < 650) && !EXTRA.has(r.m)) bad(`${r.t}: ${n.cal} calories when avoiding ${list}`);
  }
  return left;
}
opts.forEach(k => check([k]));
console.log('Recipes left for each food on the avoid list (breakfast, lunch, dinner, snacks):');
core.forEach(k => { const l = check([k]); console.log(`  ${k.padEnd(10)} ${D.meals.map(([m]) => String(l[m] || 0).padStart(3)).join(' ')}`); if (D.meals.some(([m]) => (l[m] || 0) < 15)) bad(`only a few recipes left when avoiding ${k}`); });
for (let i = 0; i < core.length; i++) for (let j = i + 1; j < core.length; j++) check([core[i], core[j]]);
check(core);
// Common mixes of foods to avoid, and to keep to a minimum. Each should still leave plenty for every meal.
const MIXES = [[['milk', 'wheat']], [['peanut', 'treenut', 'sesame']], [['fish', 'shellfish']], [['redmeat', 'milk']], [['legume', 'bread']], [['chicken'], ['redmeat']], [['legume', 'milk', 'wheat', 'bread', 'beef'], ['redmeat']]];
MIXES.forEach(([no, less]) => {
  const left = check(no, less || []), what = `without ${no.join(', ')}${less ? `, less ${less.join(', ')}` : ''}`;
  console.log(`  ${what}: ${D.meals.map(([m]) => left[m] || 0).join('  ')}`);
  D.meals.forEach(([m]) => { if ((left[m] || 0) < 30) bad(`${m}: only ${left[m] || 0} recipes ${what}`); });
});
// every swap offered by hand must be one the maths can show
for (const r of D.recipes) for (const l of r.i) for (const o of M.options(D, l)) { rawOK(r, l.f, o.f); const x = M.resolve(D, r, new Set(), { [l.f]: o.f }); if (!x.lines.some(y => y.of === l.f && y.f === o.f)) bad(`${r.t}: picking ${o.f} for ${l.f} does nothing`); }
// the shopping list for everything at once
const list = M.shopping(D, D.recipes.map(r => ({ lines: M.resolve(D, r, new Set()).lines, scale: 1, title: r.t })));
list.forEach(a => a.items.forEach(i => { if (/undefined|NaN/.test(i.name + i.amt) || (a.id !== 'pantry' && F[i.id].b && !i.amt)) bad(`shopping list: ${i.name} "${i.amt}"`); }));

// what the list says to buy is enough, and never more than a pound too much
const FRAC = { '¼': .25, '½': .5, '¾': .75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': .125 };
for (const id of ['chx', 'lentilc'].concat(Object.keys(F).filter(i => ['lb', 'oz'].includes(F[i].b)))) if (F[id].u.lb || F[id].u.oz) for (let lb = .1; lb < 15; lb += .05) {
  const said = M.buy(F[id], lb * (F[id].u.lb || F[id].u.oz * 16)), m = /^(\d*)([¼½¾⅓⅔⅛]?) (lb|oz)$/.exec(said);
  if (!m) continue;
  const got = ((+m[1] || 0) + (FRAC[m[2]] || 0)) / (m[3] === 'oz' ? 16 : 1);
  if (got < lb - .03 || got > lb + 1) bad(`shopping list: ${id}, ${lb.toFixed(2)} lb needed but it says ${said}`);
}

if (V) { const seen = new Set(); for (const r of D.recipes) for (const l of r.i) for (const o of M.options(D, l)) { const a = M.amount(D, l, 1), b = M.amount(D, o, 1), t = `${a.amt} ${a.name} -> ${b.amt} ${b.name}`; if (!seen.has(t)) { seen.add(t); console.log('  ' + t); } } }
if (errs.length) { [...new Set(errs)].slice(0, 60).forEach(e => console.log('✗ ' + e)); console.log(`${new Set(errs).size} problems`); process.exit(1); }
const ways = w => D.recipes.filter(r => r.tags.includes(w) || (r.ways && r.ways[w])).length;
console.log(`Air fryer: ${ways('air')} recipes. Slow cooker: ${ways('slow')}. Low sugar as written: ${D.recipes.filter(r => !EXTRA.has(r.m) && M.lowSugar(M.nutrition(D, r.i, r.sv))).length}.`);
console.log(`Sauces: ${per.sauce}. Spice mixes: ${per.mix}.`);
console.log(`OK: ${D.recipes.length - per.sauce - per.mix} recipes, ${Object.keys(F).length} foods, ${runs} checks with foods avoided. None of them contain beef.`);
