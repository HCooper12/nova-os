// THE WEEKLY NUMBERS REVIEW — code reads his weight, food log, Apple Health
// and training, and proposes new facts only when the record really supports it.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
process.env.NOVA_DATA_DIR = path.join(os.tmpdir(), `nova-fuelreview-${process.pid}`);
const { reviewNumbers, weightSlope, isoWeek, KCAL_PER_KG } = await import('../lib/fuelReview.js');
const { compute } = await import('../lib/intake.js');

const FACTS = { sex: 'male', age: 28, heightCm: 188.5, weightKg: 83, activity: 'moderate', goal: 'lose', pace: 'aggressive', eating: '' };
const intake = (facts = FACTS) => ({ on: '2026-10-18', facts, plan: compute(facts) });
const iso = (base, i) => new Date(Date.UTC(2026, 9, base + i)).toISOString().slice(0, 10);
// 28 days ending 25 Oct
const days = (fn) => Array.from({ length: 28 }, (_, i) => fn(iso(-2 + 1, i), i)).filter(Boolean);

test('the slope is a line through every weigh-in, in kg a day', () => {
  const s = weightSlope([{ on: '2026-10-01', kg: 84 }, { on: '2026-10-08', kg: 83.5 }, { on: '2026-10-15', kg: 83 }]);
  assert.ok(Math.abs(s * 7 - -0.5) < 1e-9);
  assert.equal(weightSlope([{ on: '2026-10-01', kg: 84 }]), null);
});

test('his 26 Oct record: gaining while logging over target — the target is NOT cut on a burn no body has', () => {
  // the real shape: four weigh-ins rising ~0.5 kg/week, ~2,575 kcal logged against 2,153
  const weighIns = [{ on: '2026-09-25', kg: 82.1 }, { on: '2026-10-08', kg: 83.4 }, { on: '2026-10-15', kg: 83 }, { on: '2026-10-19', kg: 84.3 }];
  const logs = days((date) => ({ date, kcal: 2575, targetKcal: 2153 }));
  const health = days((date) => ({ date, activeEnergyKcal: 727 }));
  const r = reviewNumbers({ intake: intake(), weighIns, logs, health, sessions: 19, today: '2026-10-26' });
  assert.equal(r.verdict, 'implausible');
  assert.equal(r.proposal, null, 'no card');
  assert.ok(r.lines.some((l) => /422 above the day's target on average/.test(l)), 'says the real thing: he is eating over');
  assert.ok(r.lines.some((l) => /target is not changed on it/.test(l)));
  assert.ok(r.lines.some((l) => /Kept moderate/.test(l)));
});

test('a consistent record calibrates the burn — one capped step, and the card carries the new numbers', () => {
  // eating 2,400 and holding weight flat on an aggressive cut → he burns ~2,400, not ~2,900
  const weighIns = [0, 7, 14, 21].map((d) => ({ on: iso(-1, d), kg: 83 }));
  const logs = days((date) => ({ date, kcal: 2400, targetKcal: 2153 }));
  const health = days((date) => ({ date, activeEnergyKcal: 700 }));
  const r = reviewNumbers({ intake: intake(), weighIns, logs, health, sessions: 16, today: '2026-10-26' });
  assert.equal(r.verdict, 'propose');
  assert.equal(r.proposal.change.tdeeAdjust, -150, 'moved at most 150 a week');
  assert.equal(r.proposal.change.tdeeAdjustOn, '2026-10-26');
  assert.equal(r.proposal.plan.targetKcal, intake().plan.targetKcal - 150);
  assert.ok(r.lines.some((l) => /moved at most 150 a week/.test(l)));
});

test('the calibration converges: inside the dead band it holds', () => {
  const f = { ...FACTS, tdeeAdjust: -500 };
  const base = compute({ ...FACTS });
  const weighIns = [0, 7, 14, 21].map((d) => ({ on: iso(-1, d), kg: 83 }));
  const logs = days((date) => ({ date, kcal: base.formulaTdee - 460, targetKcal: 2000 }));
  const r = reviewNumbers({ intake: intake(f), weighIns, logs, health: [], sessions: null, today: '2026-10-26' });
  assert.ok(r.lines.some((l) => /within 100 kcal/.test(l)));
  assert.equal(r.proposal, null);
});

test('thin data says what it lacks and calibrates nothing', () => {
  const r = reviewNumbers({ intake: intake(), weighIns: [{ on: '2026-10-19', kg: 83.2 }], logs: [], health: [], today: '2026-10-26' });
  assert.equal(r.verdict, 'not-enough');
  assert.ok(r.lines.some((l) => /1 weigh-in across 0 days and 0 logged days/.test(l)));
  assert.equal(r.proposal, null);
});

test('a body fat reading arrives → the card switches him to Katch-McArdle', () => {
  const health = [{ date: '2026-10-24', bodyFatPct: 17.5 }];
  const r = reviewNumbers({ intake: intake(), weighIns: [], logs: [], health, today: '2026-10-26' });
  assert.equal(r.verdict, 'propose');
  assert.equal(r.proposal.facts.bodyFatPct, 17.5);
  assert.equal(r.proposal.plan.bmrFormula, 'katch-mcardle');
});

test('activity changes only when Apple Health AND his training both say so', () => {
  const health = days((date) => ({ date, activeEnergyKcal: 450 }));
  const both = reviewNumbers({ intake: intake(), weighIns: [], logs: [], health, sessions: 4, today: '2026-10-26' });
  assert.equal(both.proposal?.change.activity, 'light');
  const one = reviewNumbers({ intake: intake(), weighIns: [], logs: [], health, sessions: 16, today: '2026-10-26' });
  assert.equal(one.proposal, null);
  assert.ok(one.lines.some((l) => /do not agree/.test(l)));
});

test('a new weigh-in that moves the numbers enough is proposed; a small one is only reported', () => {
  const big = reviewNumbers({ intake: intake(), weighIns: [{ on: '2026-10-24', kg: 87 }], logs: [], health: [], today: '2026-10-26' });
  assert.equal(big.proposal.facts.weightKg, 87);
  assert.equal(big.proposal.plan.proteinG, Math.round(87 * 2));
  const small = reviewNumbers({ intake: intake(), weighIns: [{ on: '2026-10-24', kg: 84.2 }], logs: [], health: [], today: '2026-10-26' });
  assert.equal(small.proposal, null);
  assert.ok(small.lines.some((l) => /too close to change/.test(l)));
});

test('one review per ISO week', () => {
  assert.equal(isoWeek(new Date(2026, 9, 26)), '2026-W44');
  assert.equal(isoWeek(new Date(2026, 10, 1)), '2026-W44');
  assert.equal(isoWeek(new Date(2026, 10, 2)), '2026-W45');
  assert.equal(KCAL_PER_KG, 7700);
});

test('Apple Health body fat arrives as a fraction and is stored as a percent', async () => {
  const { normalizeMetric, HEALTH_METRICS } = await import('../lib/healthData.js');
  assert.ok(HEALTH_METRICS.includes('bodyFatPct') && HEALTH_METRICS.includes('leanBodyMassKg'));
  assert.equal(normalizeMetric('bodyFatPct', 0.182), 18.2);
  assert.equal(normalizeMetric('bodyFatPct', 18.2), 18.2);
  assert.equal(normalizeMetric('bodyFatPct', 95), null);
  assert.equal(normalizeMetric('leanBodyMassKg', 69000), 69);
});

// ---------------------------------------------------- the check-in, drawn --
// mockup 136 (approved 13 Dec 2026): the figures the page draws, the water
// note, and a newer Monday retiring an older card with Undo

test('the figures are the very numbers the lines print', () => {
  const weighIns = [0, 7, 14, 21].map((d) => ({ on: iso(-1, d), kg: 83 - d * 0.05 }));
  const logs = days((date) => ({ date, kcal: 2400, targetKcal: 2153 }));
  const health = days((date) => ({ date, activeEnergyKcal: 700 }));
  const r = reviewNumbers({ intake: intake(), weighIns, logs, health, sessions: 16, today: '2026-10-26' });
  const f = r.figures;
  assert.equal(f.verdict, r.verdict);
  assert.equal(f.food.avgIn, 2400);
  assert.equal(f.food.counted, 28);
  assert.equal(f.scale.perWeek, -0.35);
  assert.ok(r.lines.some((l) => l.includes(`${f.scale.perWeek} kg a week`)));
  assert.ok(r.lines.some((l) => l.includes(`= ${f.burn.observed.toLocaleString('en-AU')} kcal a day really burned`)));
  assert.equal(f.burn.assumed, f.burn.formula + f.burn.curAdj);
  // the fitted line's ends sit on the line through every weigh-in
  assert.equal(f.scale.fit.from.on, weighIns[0].on);
  assert.equal(f.scale.fit.to.on, weighIns[3].on);
  assert.ok(Math.abs((f.scale.fit.to.kg - f.scale.fit.from.kg) - (-1.05)) < 0.01, 'three weeks at -0.35');
  assert.equal(f.next?.kcal, r.proposal?.plan.targetKcal);
});

test('not enough says what is short, as numbers too', () => {
  const r = reviewNumbers({ intake: intake(), weighIns: [{ on: '2026-10-19', kg: 83.2 }], logs: [], health: [], today: '2026-10-26' });
  assert.deepEqual([r.figures.needs.weighIns, r.figures.needs.needWeighIns, r.figures.needs.logged, r.figures.needs.needLogged], [1, 4, 0, 10]);
});

test('that jump is water: his 16 Nov, 1.0 kg in four days on 470 under his burn', async () => {
  const { waterNote } = await import('../lib/fuelReview.js');
  const weighIns = [{ on: '2026-11-09', kg: 83.8 }, { on: '2026-11-12', kg: 82.8 }, { on: '2026-11-16', kg: 83.8 }, { on: '2026-11-18', kg: 82.5 }];
  const food = [['2026-11-12', 2817], ['2026-11-13', 2345], ['2026-11-14', 3287], ['2026-11-15', 1838]].map(([date, kcal]) => ({ date, kcal, target: 2210, counted: true }));
  const w = waterNote({ weighIns, food, burn: 2689 });
  assert.equal(w.on, '2026-11-16');
  assert.equal(w.rise, 1);
  assert.equal(w.days, 4);
  assert.deepEqual([w.from, w.to], ['2026-11-12', '2026-11-15'], 'the days eaten before the heavier morning');
  assert.equal(w.ate, 10287);
  assert.equal(w.balance, -469);
  assert.deepEqual(w.maxDay, { date: '2026-11-14', kcal: 3287 });
  assert.deepEqual(w.next, { on: '2026-11-18', kg: 82.5, days: 2 });
  assert.deepEqual(w.unlogged, []);
});

test('the water note names unlogged days, and stays quiet for a small rise or a long gap', async () => {
  const { waterNote } = await import('../lib/fuelReview.js');
  const food = [{ date: '2026-11-12', kcal: 2817, target: 2210, counted: true }, { date: '2026-11-13', kcal: 400, target: 2210, counted: false }];
  const w = waterNote({ weighIns: [{ on: '2026-11-12', kg: 82.8 }, { on: '2026-11-15', kg: 84 }], food, burn: 2689 });
  assert.deepEqual(w.unlogged, ['2026-11-13', '2026-11-14']);
  assert.equal(waterNote({ weighIns: [{ on: '2026-11-12', kg: 82.8 }, { on: '2026-11-15', kg: 83.7 }], food, burn: 2689 }), null, 'under a kilo');
  assert.equal(waterNote({ weighIns: [{ on: '2026-11-01', kg: 82.8 }, { on: '2026-11-15', kg: 84.2 }], food, burn: 2689 }), null, 'more than a week apart');
});

test('a newer Monday that finds the numbers fit retires the older card, and Undo keeps it', async () => {
  const { retireOutdatedCards } = await import('../lib/fuelReview.js');
  const { createRecord, getRecord, _resetInboxStore } = await import('../lib/inboxStore.js');
  const { reopenRecord } = await import('../lib/inbox.js');
  _resetInboxStore();
  const card = await createRecord({ id: 'fr30nov1', kind: 'intake', text: 'Weekly review: 2,060 kcal (−150) · 166 g protein', source: 'fuel-review', mode: 'review-all', status: 'pending',
    decision: { route: 'intake', title: 'Weekly review: 2,060 kcal (−150) · 166 g protein', payload: { facts: {}, plan: { targetKcal: 2060, proteinG: 166 }, body: '' } }, createdAt: '2026-11-29T20:25:31.961Z' });
  // a week that judged nothing retires nothing
  assert.deepEqual(await retireOutdatedCards({ runs: [{ on: '2026-12-07', verdict: 'not-enough' }] }), []);
  assert.equal((await getRecord(card.id)).status, 'pending');
  const [r] = await retireOutdatedCards({ runs: [{ on: '2026-12-07', verdict: 'checked' }] });
  assert.equal(r.status, 'discarded');
  assert.equal(r.retiredBy, '2026-12-07');
  assert.match(r.discardReason, /7 Dec check-in found your numbers fit/);
  // Undo puts it back, and the same Monday never retires it again
  const back = await reopenRecord(card.id);
  assert.equal(back.status, 'pending');
  assert.equal(back.keptAfter, '2026-12-07');
  assert.deepEqual(await retireOutdatedCards({ runs: [{ on: '2026-12-07', verdict: 'checked' }] }), []);
  // a Monday newer than the Undo decides again
  const [again] = await retireOutdatedCards({ runs: [{ on: '2026-12-14', verdict: 'checked' }] });
  assert.equal(again.retiredBy, '2026-12-14');
});

test('his own no on a check-in card, or a yes he undid, goes back to waiting with Undo', async () => {
  const { createRecord, updateRecord, getRecord, _resetInboxStore } = await import('../lib/inboxStore.js');
  const { reopenRecord } = await import('../lib/inbox.js');
  _resetInboxStore();
  const base = { kind: 'intake', text: 'Weekly review: 2,060 kcal (−150) · 166 g protein', source: 'fuel-review', mode: 'review-all',
    decision: { route: 'intake', title: 'Weekly review: 2,060 kcal (−150) · 166 g protein', payload: { facts: {}, plan: { targetKcal: 2060, proteinG: 166 }, body: '' } } };
  const no = await createRecord({ ...base, id: 'frno1', status: 'discarded', discardedAt: '2026-11-30T21:00:00Z' });
  const back = await reopenRecord(no.id);
  assert.equal(back.status, 'pending');
  assert.equal(back.keptAfter, undefined, 'only a retired card remembers the Monday that retired it');
  const yes = await createRecord({ ...base, id: 'fryes1', status: 'pending' });
  await updateRecord(yes.id, { status: 'undone', undoneAt: '2026-11-30T21:05:00Z' });
  assert.equal((await reopenRecord(yes.id)).status, 'pending');
  // a card it expired itself is not his answer, so it stays closed
  const old = await createRecord({ ...base, id: 'frexp1', status: 'discarded', expired: true });
  await assert.rejects(() => reopenRecord(old.id), /can be reopened/);
  assert.equal((await getRecord(old.id)).status, 'discarded');
});
