#!/usr/bin/env node
/* Tests the rules in limits.js, then runs simulated months through them. Usage: node scripts/test-limits.js */
const assert = require('assert/strict');
require('../limits.js');
const R = globalThis.StepwiseLimits;
let n = 0;
const test = (name, fn) => { fn(); n++; };
const week = (cs, L = 14) => cs.map(c => ({ c: c == null ? 0 : c, L, known: c != null }));
const J = (cs, o = {}) => { const r = R.judge(week(cs, o.L), Object.assign({ limit: 14, top: 40, target: 0 }, o)); return [r.act, r.to]; };

test('eases off after 4 days over, to the real average', () => {
  assert.deepEqual(J([20, 20, 20, 20, 14, 14, 14]), ['ease', 17]);
  assert.deepEqual(J([15, 15, 15, 15, 2, 2, 2]), ['ease', 15]); // at least 1 higher
  assert.deepEqual(J([90, 90, 90, 90, 90, 90, 90]), ['ease', 40]); // never above where it started
  assert.deepEqual(J([50, 50, 50, 50, 50, 50, 50], { limit: 40, L: 40 }), ['', 40]);
});
test('drops after 5 good days, stays in between', () => {
  assert.deepEqual(J([14, 14, 14, 14, 14, 30, 30]), ['drop', 13]);
  assert.deepEqual(J([14, 14, 14, 14, 20, 20, 20]), ['', 14]);
  assert.deepEqual([21, 14, 5, 4, 3, 2].map(L => R.nextDown(L, 0)), [19, 13, 4, 3, 3, 2]);
  assert.deepEqual([3, 2, 1].map(L => R.nextDown(L, 0, 1)), [2, 1, 1]);
  assert.deepEqual([12, 11, 10].map(L => R.nextDown(L, 10)), [11, 10, 10]);
});
test('days with nothing logged count for neither', () => {
  assert.deepEqual(J([null, null, null, 0, 0, 0, 0]), ['', 14]);
  assert.deepEqual(J([null, null, 0, 0, 0, 0, 0]), ['drop', 13]);
  assert.deepEqual(J([null, null, null, 20, 20, 20, 20]), ['ease', 20]);
});
test('good days under an older, higher limit never lower the new one', () => {
  const days = week([20, 20, 20, 20, 20], 21).concat(week([20, 20], 14));
  assert.equal(R.judge(days, { limit: 14, top: 40, target: 0 }).act, '');
});
test('the second line', () => assert.deepEqual([14, 21, 5, 1].map(R.line), [17, 25, 7, 3]));
test('from 14, the fastest is about 12 weeks', () => {
  const p = R.project(14, 0, 7);
  assert.equal(p.quitIdx, 84); assert.equal(p.segs[0].limit, 14); assert.equal(p.segs.at(-1).limit, 3);
  assert.equal(R.project(14, 0, 7, 10).quitIdx, 10);
  assert.deepEqual(R.project(12, 10, 7).segs.map(s => s.limit), [12, 11]);
  assert.equal(R.project(2, 0, 7).segs.length, 1);
});
test('drinking days', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 0].map(d => R.drinkDay(d, false, 0)), [false, false, false, false, true, true, false]);
  assert.deepEqual([0, 1, 2].map(u => R.drinkDay(0, true, u)), [true, true, false]);
});
test('the doctor comes first when drinking less suddenly could be dangerous', () => {
  const q = (often, most, ill) => R.drinkRisk({ often, most, ill });
  assert.equal(q('0', '1', 'no'), false); assert.equal(q('0', '4', 'no'), false); assert.equal(q('3', '1', 'no'), false);
  [['5', '1', 'no'], ['0', '6', 'no'], ['0', '1', 'yes'], ['0', '1', 'unsure'], ['3', '4', 'no']].forEach(a => assert.equal(q(...a), true, a.join()));
  assert.equal(q('0', '1', ''), null);
  assert.equal(R.drinkRisk({ often: 0, most: 1, ill: 'no' }), false);
});

/* ---------- simulated months ---------- */
// need(day, limit): how much is really wanted that day. Returns the limit after each week.
function run(start, top, weeks, count) {
  let limit = start;
  const out = [], acts = [];
  for (let w = 0; w < weeks; w++) {
    const days = [];
    for (let d = 0; d < 7; d++) days.push({ c: Math.max(0, Math.round(count(w * 7 + d, limit))), L: limit, known: true });
    const r = R.judge(days, { limit, top, target: 0 });
    assert.ok(r.to <= Math.max(top, limit) && r.to >= Math.min(limit, 3), 'stays between the floor and the start');
    if (r.act === 'drop') assert.ok(limit - r.to <= Math.max(1, Math.ceil(limit * 0.1)), 'a drop is small');
    limit = r.to; out.push(limit); acts.push(r.act);
  }
  return { out, acts };
}
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
test('a good stretch goes straight down to 3', () => { const r = run(21, 40, 20, (d, L) => L); assert.equal(r.out.at(-1), 3); assert.ok(!r.acts.includes('ease')); });
test('a hard stretch settles at what is manageable', () => { const r = run(14, 40, 12, () => 20); assert.ok(r.out.slice(1).every(L => L >= 18 && L <= 20), r.out.join()); });
test('a hard stretch never climbs past the start', () => assert.ok(run(14, 21, 30, (d, L) => L * 1.6).out.every(L => L <= 21)));
test('up and down: need shrinks slowly, the limit follows without swinging', () => {
  for (let i = 0; i < 300; i++) {
    const r = run(14, 40, 40, (d, L) => { const need = Math.max(3, 20 - d / 16) + (rnd() - 0.5) * 6; return need > L ? (rnd() < 0.5 ? L : need) : need; });
    assert.ok(r.out.at(-1) < 14, 'ends lower than it began: ' + r.out.join());
    r.out.forEach((L, w) => assert.ok(!w || Math.abs(L - r.out[w - 1]) <= 7, 'no big swing: ' + r.out.join()));
  }
});
console.log(`OK: ${n} checks of the limit rules, with 300 simulated stretches of 40 weeks`);
