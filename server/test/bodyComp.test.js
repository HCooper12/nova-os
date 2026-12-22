// WHERE HE STANDS: pure arithmetic over his records, honest "unknown" when a
// record is missing, and the phase verdict by the published bands.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

// before ANY lib import: nothing here may touch his live server/data
const dataDir = await mkdtemp(path.join(tmpdir(), 'nova-bodycomp-data-'));
process.env.NOVA_DATA_DIR = dataDir;

import test from 'node:test';
import assert from 'node:assert/strict';
const { computeStanding, formatStanding, STANDING_HEAD } = await import('../lib/bodyComp.js');

test.after(async () => { await rm(dataDir, { recursive: true, force: true }); });

const TODAY = '2026-10-26';
const isoBack = (n) => new Date(Date.parse(`${TODAY}T12:00:00Z`) - n * 86400000).toISOString().slice(0, 10);

// his real shape, 18 Oct Intake
const INTAKE = {
  on: '2026-10-18',
  facts: { sex: 'male', age: 28, heightCm: 188.5, weightKg: 83, bodyFatPct: 17.5, bodyFatRange: [16, 19], bodyFatMethod: 'visual+navy', activity: 'moderate', goal: 'lose', pace: 'aggressive' },
  plan: { bmr: 1849, tdee: 2866, targetKcal: 2116, proteinG: 166 },
};
const GOALS = { goal: 'Bigger arms and shoulders', daysPerWeek: 4, stepsTarget: 10000, goalMuscles: ['Side Delts', 'Biceps', 'Triceps'], targets: [] };

// 28 days: steps alternate 6,000 / 10,000 (avg 8,000, 14 days met), sleep on
// 10 nights at 6.4 h, HRV 50 for the prior 21 and 42.5 for the last 7 (−15%)
function healthDays() {
  const days = [];
  for (let i = 27; i >= 0; i--) {
    const d = { date: isoBack(i), steps: i % 2 ? 6000 : 10000, hrv: i < 7 ? 42.5 : 50, restingHeartRate: i < 7 ? 58 : 55, activeEnergyKcal: 600 };
    if (i < 10) d.sleepAsleepMinutes = 384; // 6.4 h
    if (i % 7 === 0) { d.weightKg = 83 - (27 - i) * 0.02; d.weightMeasuredOn = d.date; }
    days.push(d);
  }
  return days;
}
const sessions19 = Array.from({ length: 19 }, (_, i) => ({ date: isoBack(i), finishedAt: `${isoBack(i)}T09:00:00.000Z` }));

test('his real shape: cutting at ~17.5% fits, the lean bulk comes after 14%, weeks counted at his pace', () => {
  const s = computeStanding({ intake: INTAKE, goals: GOALS, health: healthDays(), sessions: sessions19, today: TODAY });
  assert.equal(s.phase.current, 'cut');
  assert.equal(s.phase.fits, true);
  assert.match(s.phase.advice, /lean bulk/i);
  assert.match(s.phase.advice, /14%/);
  assert.ok(Number.isInteger(s.phase.weeksToBand) && s.phase.weeksToBand > 0, `weeksToBand ${s.phase.weeksToBand}`);
  assert.equal(s.bodyComp.pct, 17.5);
  assert.deepEqual(s.bodyComp.range, [16, 19]);
  assert.equal(s.bodyComp.methodWords, 'visual guide + Navy tape');
  assert.ok(s.bodyComp.leanKg > 60 && s.bodyComp.leanKg < 75);
  // activity
  assert.equal(s.activity.stepsAvg, 8000);
  assert.equal(s.activity.stepsLogged, 28);
  assert.equal(s.activity.stepsMet, 14);
  assert.equal(s.activity.sessions, 19);
  assert.equal(s.activity.sessionsPerWeek, 4.8);
  // recovery
  assert.equal(s.recovery.sleepNights, 10);
  assert.equal(s.recovery.sleepAvgH, 6.4);
  assert.equal(s.recovery.hrvChangePct, -15);
  assert.equal(s.recovery.hrvDown, true);
  assert.equal(s.recovery.rhrChange, 3);
  // weight slope from the weigh-ins
  assert.ok(s.weight.perWeekKg < 0);
  // the block
  const text = formatStanding(s, ['Weight: 82.5 kg on 2026-10-25.']);
  assert.ok(text.startsWith(STANDING_HEAD));
  // half a kilo lost since the reading is already off the fat; the scale moves
  // too slowly to be a rate, so the weeks are at the pace he chose
  assert.match(text, /STRATEGY: He is cutting at about 17% now \(17\.5%, estimate 16-19%, visual guide \+ Navy tape, less the 0\.5 kg lost since\)\. A lean bulk usually starts at or below 12-15%, so the cut comes first: about 4 weeks to 14% at his aggressive pace \(2 to 6 across the body-fat estimate\)\. Then a lean bulk for his goal muscles/);
  assert.match(text, /14 of 28 days met his 10,000 target/);
  assert.match(text, /That is a down-trend/);
  assert.match(text, /THIS WEEK'S NUMBERS REVIEW \(code\):\n- Weight: 82\.5 kg/);
  assert.doesNotMatch(text, /[—–]/, 'no em or en dashes');
});

test('no body fat known: fits is null and the advice names the estimate', () => {
  const intake = { ...INTAKE, facts: { ...INTAKE.facts, bodyFatPct: undefined, bodyFatRange: undefined, bodyFatMethod: undefined } };
  const s = computeStanding({ intake, goals: GOALS, health: healthDays(), sessions: sessions19, today: TODAY });
  assert.equal(s.phase.current, 'cut');
  assert.equal(s.phase.fits, null);
  assert.equal(s.phase.weeksToBand, null);
  assert.match(s.phase.advice, /Estimate it/);
  assert.equal(s.bodyComp.pct, null);
  assert.match(s.lines[0], /^Body fat: unknown/);
});

test('empty health, no intake, unreadable sessions: every line says unknown, nothing invented', () => {
  const s = computeStanding({ intake: null, goals: null, health: [], sessions: null, today: TODAY });
  for (const l of s.lines) assert.match(l, /unknown/i, l);
  assert.equal(s.activity.stepsAvg, null);
  assert.equal(s.recovery.sleepAvgH, null);
  assert.equal(s.recovery.hrvAvg, null);
  assert.equal(s.weight.latestKg, null);
  assert.equal(s.phase.fits, null);
  assert.doesNotMatch(formatStanding(s), /\d{2,} (kcal|steps|ms|bpm)/);
});

test('goal gain at 19%: does not fit, the advice says cut first', () => {
  const intake = { ...INTAKE, facts: { ...INTAKE.facts, goal: 'gain', pace: 'steady', bodyFatPct: 19, bodyFatRange: undefined, bodyFatMethod: 'visual' } };
  const s = computeStanding({ intake, goals: GOALS, health: healthDays(), sessions: sessions19, today: TODAY });
  assert.equal(s.phase.current, 'gain');
  assert.equal(s.phase.fits, false);
  assert.match(s.phase.advice, /cut first/);
  assert.ok(s.phase.weeksToBand > 0);
});

test('a lean man gaining fits; a woman at 20% is inside her band', () => {
  const lean = computeStanding({ intake: { ...INTAKE, facts: { ...INTAKE.facts, goal: 'gain', bodyFatPct: 12 } }, goals: GOALS, health: [], sessions: [], today: TODAY });
  assert.equal(lean.phase.fits, true);
  assert.equal(lean.phase.weeksToBand, 0);
  const her = computeStanding({ intake: { ...INTAKE, facts: { ...INTAKE.facts, sex: 'female', goal: 'gain', bodyFatPct: 20 } }, goals: null, health: [], sessions: [], today: TODAY });
  assert.equal(her.phase.fits, true);
  assert.deepEqual(her.phase.band, [20, 23]);
});

test('days outside the 28-day window are ignored', () => {
  const old = [{ date: isoBack(40), steps: 30000, hrv: 90 }];
  const s = computeStanding({ intake: null, goals: GOALS, health: old, sessions: [], today: TODAY });
  assert.equal(s.activity.stepsAvg, null);
  assert.equal(s.recovery.hrvAvg, null);
  assert.equal(s.activity.sessions, 0);
});

// ---- THE FINISH LINE (22 Dec 2026). A made-up man, the real fault: a body fat
// read by eye at one weight was laid over a lighter one, so the loss was called
// muscle and the end of the cut moved further away.
const NOV = {
  on: '2026-11-11',
  facts: { sex: 'male', age: 35, heightCm: 180, weightKg: 90, bodyFatPct: 20, bodyFatRange: [18, 22], bodyFatMethod: 'visual', activity: 'moderate', goal: 'lose', pace: 'steady' },
};
const weighed = (...rows) => rows.map(([date, kg, more = {}]) => ({ date, weightKg: kg, weightMeasuredOn: date, ...more }));
const LIGHTER = weighed(['2026-11-26', 89.4], ['2026-12-06', 88.9], ['2026-12-11', 88.2], ['2026-12-18', 88]);
const stand = (over = {}) => computeStanding({ intake: NOV, goals: GOALS, health: LIGHTER, sessions: [], today: '2026-12-22', ...over });

test('what he has lost since the estimate comes off the fat, never off the muscle', () => {
  const s = stand();
  assert.equal(s.bodyComp.leanKg, 72, 'the same lean mass the estimate found, not 70.4');
  assert.deepEqual(s.bodyComp.now, { pct: 18.2, range: [16.1, 20.2], lostKg: 2 });
  assert.deepEqual([s.bodyComp.pct, s.bodyComp.range, s.bodyComp.readKg, s.bodyComp.readOn], [20, [18, 22], 90, '2026-11-11'], 'what he read is kept as he read it');
  assert.match(s.lines[0], /^Body fat: about 18\.2% now \(16\.1-20\.2%\), if the 2 kg lost since was fat\. The reading was 20% \(estimate 18-22%, visual guide\) at 90 kg/);
});

test('the finish line: the weight he is going to, the weeks at the rate his scale shows, and the spread', () => {
  const f = stand().phase.finish;
  assert.deepEqual([f.pct, f.kg, f.toGoKg], [14, 83.7, 4.3]);
  assert.equal(f.measured, true);
  assert.equal(f.weeks, Math.ceil(4.3 / f.ratePerWeek));
  assert.ok(f.low < f.weeks && f.high > f.weeks, 'read by eye, so it is a range');
  assert.equal(f.reached, false);
  assert.equal(f.on, '2026-12-18');
  // a scale that is not moving is no rate: the pace he chose, and it says so
  const flat = stand({ health: weighed(['2026-11-26', 88], ['2026-12-06', 88.1], ['2026-12-18', 88]) });
  assert.deepEqual([flat.phase.finish.measured, flat.phase.finish.ratePerWeek], [false, 0.5]);
  assert.match(flat.phase.advice, /at his steady pace/);
});

test('the line is reached, and nobody keeps him cutting past it', () => {
  const s = stand({ health: weighed(['2026-12-04', 84.8], ['2026-12-11', 84.1], ['2026-12-18', 83.5]) });
  assert.equal(s.phase.finish.reached, true);
  assert.deepEqual([s.phase.finish.toGoKg, s.phase.finish.weeks], [0, 0]);
  assert.match(s.phase.advice, /already at or under 14%/);
});

test('a gain is not carried (part of it is muscle), and a goal other than a cut has no finish line', () => {
  const up = stand({ intake: { ...NOV, facts: { ...NOV.facts, goal: 'gain' } }, health: weighed(['2026-11-26', 90.2], ['2026-12-06', 90.6], ['2026-12-18', 91]) });
  assert.equal(up.bodyComp.now.lostKg, 0);
  assert.equal(up.bodyComp.now.pct, 20);
  assert.equal(up.bodyComp.leanKg, 72.8);
  assert.equal(up.phase.finish, null);
});

test('an estimate keeps its own weight and day when the weight on file moves on', () => {
  const s = stand({ intake: { on: '2026-12-21', facts: { ...NOV.facts, weightKg: 88, bodyFatKg: 90, bodyFatOn: '2026-11-11' } } });
  assert.equal(s.bodyComp.leanKg, 72);
  assert.equal(s.bodyComp.readOn, '2026-11-11');
  assert.match(s.lines[0], /the Intake, 2026-11-11/);
  assert.equal(s.bodyComp.lookAgain, true, 'six weeks old, or 1.5 kg ago');
  assert.equal(stand({ intake: { ...NOV, on: '2026-12-10' }, health: weighed(['2026-12-10', 90], ['2026-12-18', 89.4]) }).bodyComp.lookAgain, false);
});

test('a reading from a scale is laid over the weight of its own day', () => {
  const s = stand({ health: weighed(['2026-11-26', 89.4], ['2026-12-06', 89, { bodyFatPct: 19 }], ['2026-12-18', 88]) });
  assert.equal(s.bodyComp.method, 'health');
  assert.equal(s.bodyComp.leanKg, 72.1, '89 kg at 19%');
  assert.equal(s.bodyComp.now.lostKg, 1);
  assert.equal(s.bodyComp.lookAgain, false, 'the scale looks again by itself');
});

// ---- HIS RANGE (23 Dec 2026, his answer to where the cut ends: a range)
test('the cut ends in the range he chose: near end to start building, lean end to stop', () => {
  const mine = { ...NOV, facts: { ...NOV.facts, cutTo: [12, 14] } };
  const f = stand({ intake: mine }).phase.finish;
  assert.deepEqual([f.pct, f.kg, f.toGoKg], [14, 83.7, 4.3]);
  assert.deepEqual([f.far.pct, f.far.kg, f.far.toGoKg], [12, 81.8, 6.2]);
  assert.ok(f.far.weeks > f.weeks);
  assert.deepEqual([f.chosen, f.reached, f.done], [true, false, false]);
  assert.match(stand({ intake: mine }).phase.advice, /about 10 weeks to 14%, the top of the 12 to 14% he chose, at the 0\.47 kg a week he is losing/);
  // the published band stands in when he has never said, and does not claim to be his
  const d = stand().phase.finish;
  assert.deepEqual([d.far.pct, d.chosen], [12, false]);
  assert.doesNotMatch(stand().phase.advice, /he chose/);
  // another range is another line; nonsense is ignored
  assert.deepEqual((({ pct, far }) => [pct, far.pct])(stand({ intake: { ...NOV, facts: { ...NOV.facts, cutTo: [15, 11] } } }).phase.finish), [15, 11]);
  assert.equal(stand({ intake: { ...NOV, facts: { ...NOV.facts, cutTo: [1, 90] } } }).phase.finish.pct, 14);
});

test('inside the range it is his call; at the lean end the cut is over', () => {
  const mine = { ...NOV, facts: { ...NOV.facts, cutTo: [12, 14] } };
  const inside = stand({ intake: mine, health: weighed(['2026-12-04', 84.6], ['2026-12-11', 83.9], ['2026-12-18', 83.2]) });
  assert.deepEqual([inside.phase.finish.reached, inside.phase.finish.done, inside.phase.fits], [true, false, true]);
  assert.match(inside.phase.advice, /inside the 12 to 14% he chose: a lean bulk can start whenever he likes/);
  const over = stand({ intake: mine, health: weighed(['2026-12-04', 82.6], ['2026-12-11', 82], ['2026-12-18', 81.5]) });
  assert.deepEqual([over.phase.finish.done, over.phase.fits], [true, false]);
  assert.match(over.phase.advice, /A lean bulk can start now/);
});
