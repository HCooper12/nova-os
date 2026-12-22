// THE WEEKLY NUMBERS REVIEW — code reads his weight, food log, Apple Health
// and training, and proposes new facts only when the record really supports it.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
// his days are Sydney days (the check-in runs Monday morning there): the
// file says so, so it reads the same on any machine
process.env.TZ = 'Australia/Sydney';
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
  assert.equal(r.retiredWhy, 'fit');
  // Undo on Tue 15 Dec, after the 14 Dec run: it holds the Undo's own day, so
  // neither Monday it has already seen retires it again (the review's case:
  // it held 7 Dec, and the 14 Dec run reversed his Undo within the half hour)
  const back = await reopenRecord(card.id, { now: new Date('2026-12-15T09:00:00+11:00') });
  assert.equal(back.status, 'pending');
  assert.equal(back.keptAfter, '2026-12-15');
  assert.deepEqual(await retireOutdatedCards({ runs: [{ on: '2026-12-07', verdict: 'checked' }, { on: '2026-12-14', verdict: 'checked' }] }), []);
  // a Monday newer than the Undo decides again
  const [again] = await retireOutdatedCards({ runs: [{ on: '2026-12-21', verdict: 'checked' }] });
  assert.equal(again.retiredBy, '2026-12-21');
});

test('his own no on a check-in card, or a yes he undid, goes back to waiting with Undo', async () => {
  const { createRecord, updateRecord, getRecord, _resetInboxStore } = await import('../lib/inboxStore.js');
  const { reopenRecord } = await import('../lib/inbox.js');
  _resetInboxStore();
  const base = { kind: 'intake', text: 'Weekly review: 2,060 kcal (−150) · 166 g protein', source: 'fuel-review', mode: 'review-all',
    decision: { route: 'intake', title: 'Weekly review: 2,060 kcal (−150) · 166 g protein', payload: { facts: {}, plan: { targetKcal: 2060, proteinG: 166 }, body: '' } } };
  const no = await createRecord({ ...base, id: 'frno1', status: 'discarded', discardedAt: '2026-11-30T21:00:00Z' });
  const back = await reopenRecord(no.id, { now: new Date('2026-12-15T09:00:00+11:00') });
  assert.equal(back.status, 'pending');
  // it holds the Undo's day too: with none, the next tick retired it at once
  assert.equal(back.keptAfter, '2026-12-15');
  const { retireOutdatedCards } = await import('../lib/fuelReview.js');
  assert.deepEqual(await retireOutdatedCards({ runs: [{ on: '2026-12-14', verdict: 'checked' }] }), [], 'a Monday older than his Undo');
  const yes = await createRecord({ ...base, id: 'fryes1', status: 'pending' });
  await updateRecord(yes.id, { status: 'undone', undoneAt: '2026-11-30T21:05:00Z' });
  assert.equal((await reopenRecord(yes.id)).status, 'pending');
  // a card it expired itself is not his answer, so it stays closed
  const old = await createRecord({ ...base, id: 'frexp1', status: 'discarded', expired: true });
  await assert.rejects(() => reopenRecord(old.id), /can be reopened/);
  assert.equal((await getRecord(old.id)).status, 'discarded');
});

test('a card a newer Monday replaced with its own numbers is not put back', async () => {
  const { createRecord, getRecord, _resetInboxStore } = await import('../lib/inboxStore.js');
  const { reopenRecord } = await import('../lib/inbox.js');
  _resetInboxStore();
  const base = { kind: 'intake', text: 'Weekly review: 2,060 kcal (−150) · 166 g protein', source: 'fuel-review', mode: 'review-all',
    decision: { route: 'intake', title: 'Weekly review: 2,060 kcal (−150) · 166 g protein', payload: { facts: {}, plan: { targetKcal: 2060, proteinG: 166 }, body: '' } } };
  const replaced = await createRecord({ ...base, id: 'frrep1', status: 'discarded', retiredBy: '2026-12-14', retiredWhy: 'replaced', discardedAt: '2026-12-13T21:30:00Z' });
  await assert.rejects(() => reopenRecord(replaced.id), /replaced this card/);
  assert.equal((await getRecord(replaced.id)).status, 'discarded', 'two waiting cards would let a yes apply the older week');
  // a card retired before 13 Dec carries no reason: it was a Monday that found the numbers fit
  const older = await createRecord({ ...base, id: 'frold1', status: 'discarded', retiredBy: '2026-12-07', discardedAt: '2026-12-06T21:30:00Z' });
  assert.equal((await reopenRecord(older.id)).status, 'pending');
});

test('the first Monday after the build keeps the week before it', async () => {
  const { mkdtemp: mk, writeFile: wf, readFile: rf } = await import('node:fs/promises');
  const vaultDir = await mk(path.join(os.tmpdir(), 'nova-fuelreview-vault-'));
  const { runFuelReview } = await import('../lib/fuelReview.js');
  const STATE = path.join(process.env.NOVA_DATA_DIR, 'fuel-review.json');
  // his live file on 13 Dec: the 7 Dec Monday as `last`, no history
  await wf(STATE, JSON.stringify({ week: '2026-W50', last: { on: '2026-12-07', week: '2026-W50', verdict: 'checked', lines: ['Calibration: no change.'], recordId: null } }));
  await runFuelReview(vaultDir, { now: new Date('2026-12-13T21:30:00Z') }); // Mon 14 Dec, 08:30 in Sydney
  const s = JSON.parse(await rf(STATE, 'utf8'));
  assert.deepEqual(s.history.map((h) => h.on), [s.last.on, '2026-12-07']);
  assert.notEqual(s.last.on, '2026-12-07');
  const { readdir } = await import('node:fs/promises');
  assert.deepEqual((await readdir(process.env.NOVA_DATA_DIR)).filter((f) => f.endsWith('.tmp')), [], 'the write leaves no temp file behind');
});

test('one waiting check-in card at a time: an older one is not put back beside a newer one', async () => {
  const { createRecord, getRecord, _resetInboxStore } = await import('../lib/inboxStore.js');
  const { reopenRecord } = await import('../lib/inbox.js');
  _resetInboxStore();
  const base = { kind: 'intake', text: 'Weekly review: 2,060 kcal (−150) · 166 g protein', source: 'fuel-review', mode: 'review-all',
    decision: { route: 'intake', title: 'Weekly review: 2,060 kcal (−150) · 166 g protein', payload: { facts: {}, plan: { targetKcal: 2060, proteinG: 166 }, body: '' } } };
  const old = await createRecord({ ...base, id: 'frfit1', status: 'discarded', retiredBy: '2026-12-07', retiredWhy: 'fit', createdAt: '2026-11-29T20:25:31.961Z' });
  await createRecord({ ...base, id: 'frnew1', status: 'pending', createdAt: '2026-12-13T21:30:00.000Z' });
  await assert.rejects(() => reopenRecord(old.id), /newer check-in card is waiting/);
  assert.equal((await getRecord(old.id)).status, 'discarded');
});

test('the page: the day he answered, and Monday names itself before its run', async () => {
  const { writeFile: wf } = await import('node:fs/promises');
  const { createRecord, _resetInboxStore } = await import('../lib/inboxStore.js');
  const { checkinView } = await import('../lib/fuelReview.js');
  _resetInboxStore();
  const STATE = path.join(process.env.NOVA_DATA_DIR, 'fuel-review.json');
  await wf(STATE, JSON.stringify({ week: '2026-W50', last: { on: '2026-12-07', week: '2026-W50', verdict: 'propose', lines: [], recordId: 'frdec1' } }));
  await createRecord({ id: 'frdec1', kind: 'intake', text: 'Weekly review: 2,060 kcal (−150) · 166 g protein', source: 'fuel-review', mode: 'review-all', status: 'filed',
    filedAt: '2026-12-08T22:00:00.000Z', createdAt: '2026-12-06T21:30:00.000Z',
    decision: { route: 'intake', title: 'Weekly review: 2,060 kcal (−150) · 166 g protein', payload: { facts: {}, plan: { targetKcal: 2060, proteinG: 166 }, body: '' } } });
  const vaultDir = path.join(os.tmpdir(), `nova-fuelreview-novault-${process.pid}`);
  const v = await checkinView(vaultDir, { now: new Date('2026-12-09T10:00:00+11:00') });
  assert.equal(v.latest.record.decidedOn, '2026-12-09', 'a yes on Wednesday 9 Dec (22:00 UTC on the 8th)');
  assert.equal(v.nextOn, '2026-12-14');
  // Monday 14 Dec at 06:30, before its run: the next check-in is today
  const mon = await checkinView(vaultDir, { now: new Date('2026-12-14T06:30:00+11:00') });
  assert.equal(mon.nextOn, '2026-12-14');
  // once it has run, next week
  await wf(STATE, JSON.stringify({ week: '2026-W51', last: { on: '2026-12-14', week: '2026-W51', verdict: 'checked', lines: [], recordId: null } }));
  const after = await checkinView(vaultDir, { now: new Date('2026-12-14T09:00:00+11:00') });
  assert.equal(after.nextOn, '2026-12-21');
});

test('a kept week with lines and no figures is replayed on the page, like the latest', async () => {
  const { writeFile: wf, mkdtemp: mk, mkdir: md, readFile: rf } = await import('node:fs/promises');
  const { _resetInboxStore } = await import('../lib/inboxStore.js');
  const { runFuelReview, checkinView } = await import('../lib/fuelReview.js');
  const saved = process.env.NOVA_DATA_DIR;
  process.env.NOVA_DATA_DIR = await mk(path.join(os.tmpdir(), 'nova-fuelreview-replaydata-'));
  try {
    _resetInboxStore();
    const vaultDir = await mk(path.join(os.tmpdir(), 'nova-fuelreview-replay-'));
    await md(path.join(vaultDir, 'Wiki'), { recursive: true });
    await wf(path.join(vaultDir, 'Wiki', 'Profile.md'), `---\nintake: ${JSON.stringify(intake())}\n---\n# Profile\n`);
    // the 7 Dec run, then its figures taken away: a week kept before the build
    await runFuelReview(vaultDir, { now: new Date('2026-12-07T07:30:00+11:00') });
    const STATE = path.join(process.env.NOVA_DATA_DIR, 'fuel-review.json');
    const dec7 = JSON.parse(await rf(STATE, 'utf8')).last;
    assert.ok(dec7.figures, 'the run itself stores figures');
    const latest = { on: '2026-12-14', week: '2026-W51', verdict: 'checked', lines: ['Calibration: no change.'], recordId: null, figures: { kcal: 1 } };
    await wf(STATE, JSON.stringify({ week: '2026-W51', last: latest, history: [latest, { ...dec7, figures: null }] }));
    const v = await checkinView(vaultDir, { now: new Date('2026-12-14T09:00:00+11:00') });
    const e = v.earlier.find((x) => x.on === '2026-12-07');
    assert.ok(e, 'the week before last is listed');
    assert.equal(e.figures?.verified, 'replay', 'replayed from the same records, and it matched its lines');
  } finally { process.env.NOVA_DATA_DIR = saved; }
});

test('lighter since the estimate: the lean mass holds, so the review does not trim his food for it (22 Dec 2026)', () => {
  const f = { ...FACTS, weightKg: 90, heightCm: 180, age: 35, pace: 'steady', bodyFatPct: 20, bodyFatRange: [18, 22], bodyFatMethod: 'visual' };
  const it = intake(f);
  const weighIns = [{ on: '2026-09-29', kg: 90 }, { on: '2026-10-08', kg: 89.2 }, { on: '2026-10-16', kg: 88.6 }, { on: '2026-10-24', kg: 88 }];
  const logs = days((date) => ({ date, kcal: 2380, targetKcal: 2480 })); // what he burns, less what the scale says he lost
  const r = reviewNumbers({ intake: it, weighIns, logs, health: [], sessions: null, today: '2026-10-26' });
  assert.equal(r.figures.next.kcal, it.plan.targetKcal);
  assert.deepEqual(r.figures.bodyFat.now, { pct: 18.2, range: [16.1, 20.2], lostKg: 2, atKg: 90 });
  assert.ok(r.lines.some((l) => /your estimate of 18–22% was at 90 kg\. You are 2 kg lighter, so it is about 16\.1–20\.2% now if that was fat/.test(l)), r.lines.join('\n'));
});
