// THE MONDAY CHECK-IN, IN WORDS AND SHAPES (src/checkinFacts.js, mockup 136).
// The three fixtures are GET /api/fuel/checkin as it answered on his data:
// 7 Dec (checked, read on 13 Dec after the 30 Nov card retired), 30 Nov (the
// card still waiting, that Monday) and 2 Nov (refused, replayed with nothing
// stored to check it against). The approved frames are the contract, so the
// sentences and the chart ranges below are the mockup's own, word for word.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { checkinModel, checkinCached, headline, reason, waterWords, burnConfig, chartConfig, stepAt } from '../../src/checkinFacts.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'checkin');
const load = (n) => JSON.parse(readFileSync(path.join(dir, `${n}.json`), 'utf8'));
const text = (segs) => segs.map((s) => s.t).join('');
const bold = (segs) => segs.filter((s) => s.b).map((s) => s.t);

test('7 Dec, on pace: the page says what the approved frame says', () => {
  const m = checkinModel(load('7dec'), { today: '2026-12-07' });
  const L = m.latest;
  assert.equal(L.subtitle, 'Monday 7 Dec · 9 Nov to 7 Dec');
  assert.equal(L.headline, 'On pace. Keep 2,210 a day.');
  assert.equal(text(L.reason), 'You lost 0.42 kg a week eating 2,232 a day. That puts your real burn at about 2,690, within 100 of the 2,710 your numbers already assume. Nothing to approve.');
  assert.deepEqual(bold(L.reason), ['0.42 kg', '2,232', '2,690']);
  assert.deepEqual(L.fig, { big: '−0.42', unit: 'kg a week', em: 'plan −0.45' });
  assert.equal(L.caption, '−0.42 kg a week · plan −0.45');
  assert.deepEqual(L.water, {
    title: '16 Nov · up 1.0 kg in four days',
    text: 'A real kilo needs about 7,700 kcal over your burn. From 12 to 15 Nov you ate about 470 under it, so this was water and food in transit (14 Nov was 3,287). Two days later you weighed 82.5.',
  });
  assert.equal(L.status, null, 'nothing waits on him, so no status line');
  assert.deepEqual(L.read.map((r) => [r.title, r.meta]), [
    ['Weigh-ins', '7 · it needs 4'], ['Food log', '22 of 27 days count'], ['Your burn', '2,689 a day'],
    ['Moving', 'moderate, kept'], ['Last two weeks', '−0.61 kg a week'],
  ]);
  assert.equal(L.read[1].note, "2,232 a day on the days that count, on target. The five hollow days had under half the day's target logged, so they are left out.");
  assert.equal(L.read[1].strip.length, 27);
  assert.equal(L.read[1].strip.filter((d) => d.gap).length, 5);
  assert.equal(L.read[2].note, 'Inside the band, so nothing moves.');
  assert.equal(L.read[3].note, '753 kcal a day of active energy in Apple Health and 5 sessions a week both read as moderate.');
  assert.equal(L.read[4].note, 'Faster than the four-week line, so earned calories are not getting in the way.');
  assert.equal(L.next.kcal, '2,210');
  assert.equal(L.next.kcalNote, 'same');
  assert.deepEqual(L.next.macros.map((x) => [x.label, x.v, x.ch]), [['Protein', '166 g', 'same'], ['Carbs', '238 g', 'same'], ['Fat', '66 g', 'same']]);
  assert.equal(L.next.note, 'Nothing changes, so there is nothing to approve.');
  assert.equal(L.next.proposal, undefined, 'no tick or cross on a week that changes nothing');
  assert.equal(L.how[4], 'Body fat stays your 16–19% estimate until Apple Health has a reading.');
  assert.equal(m.foot, 'Weeks that changed nothing were not kept before now. From the build on, every Monday is. Next check-in: Monday 14 Dec.');
  assert.equal(m.door.sub, 'Mon 7 Dec · on pace');
  assert.equal(m.homeToday, true);
});

test('7 Dec: the earlier weeks, joined, with the retired card one Undo away', () => {
  const m = checkinModel(load('7dec'), { today: '2026-12-13' });
  assert.deepEqual(m.earlier.map((e) => [e.label, e.line, e.note, e.tone, e.undo]), [
    ['Mon 7 Dec', 'On pace. Keep 2,210.', 'This week', 'now', null],
    ['Mon 30 Nov', 'Slower than planned. Eat 150 less.', 'Out of date: the 7 Dec check-in found your numbers fit, so this one retired and nothing changed.', 'old', 'b2348750'],
    ['Mon 16 Nov', 'Your burn is higher than assumed. Eat 100 more.', 'You said no.', 'no', null],
  ]);
  assert.equal(m.homeToday, false, 'Home carries it on the Monday only, once nothing waits');
});

test('7 Dec: the charts draw the frames\' own ranges', () => {
  const L = checkinModel(load('7dec'), { today: '2026-12-07' }).latest;
  const c = L.chart;
  assert.deepEqual([c.from, c.to, c.min, c.max, c.h, c.mark], ['2026-10-12', '2026-12-14', 80.8, 84.6, 168, '2026-11-16']);
  assert.deepEqual(c.axis, ['2026-10-19', '2026-11-09', '2026-12-07']);
  assert.deepEqual(c.fit, ['2026-11-09', 83.57, '2026-12-06', 81.97]);
  assert.equal(c.dots.length, 13);
  assert.ok(c.dots.every((d) => d.on <= '2026-12-07'), 'that Monday morning: no weigh-in from after it');
  assert.deepEqual([c.steps.smin, c.steps.smax, c.steps.prop], [1950, 2500, null]);
  const h = L.homeChart;
  assert.deepEqual([h.from, h.to, h.min, h.max, h.h, h.dots.length, h.mark], ['2026-11-08', '2026-12-07', 81.2, 84.2, 72, 7, null]);
  assert.deepEqual(L.burn, { min: 2400, max: 2950, formula: 2860, measured: 2689, assumed: 2710, floor: null, move: null, step: 150 });
});

test('30 Nov, a week that moves: the decision, the change per macro, and the line it would draw', () => {
  const data = load('30nov');
  const m = checkinModel(data, { today: '2026-11-30' });
  const L = m.latest;
  assert.equal(L.subtitle, 'Monday 30 Nov · 26 Oct to 30 Nov');
  assert.equal(L.status, 'wait');
  assert.equal(L.statusText, 'Waiting on you');
  assert.equal(L.headline, 'Slower than planned. Eat 150 less.');
  assert.equal(text(L.reason), "You lost 0.18 kg a week eating 2,268 a day, 101 over target. That puts your real burn at about 2,470, under the 2,710 your numbers assume. A check-in moves 150 at most, so one odd month can't swing it.");
  assert.deepEqual(L.fig, { big: '−0.18', unit: 'kg a week', em: 'plan −0.45' });
  assert.equal(L.next.kcalLabel, 'Calories a day, if you say yes');
  assert.equal(L.next.kcal, '2,060');
  assert.equal(L.next.kcalNote, '−150 from 2,210');
  assert.deepEqual(L.next.macros.map((x) => [x.label, x.v, x.ch, x.changed]), [['Protein', '166 g', 'same', false], ['Carbs', '201 g', '−37 g', true], ['Fat', '66 g', 'same', false]]);
  assert.deepEqual(L.next.proposal, { id: 'b2348750', kcal: 2060, keep: 2210, status: 'pending', canUndo: false, yesLabel: 'Yes, eat 150 less', decidedOn: null, setWhen: null });
  assert.equal(L.water, null, 'a week that moves is about the decision; the water note stays on checked weeks');
  const c = L.chart;
  assert.deepEqual([c.from, c.to, c.min, c.max, c.h, c.mark], ['2026-10-19', '2026-12-07', 81, 84.2, 120, null]);
  assert.deepEqual(c.steps.prop, ['2026-11-30', 2060]);
  assert.deepEqual([c.steps.smin, c.steps.smax], [1950, 2500]);
  assert.deepEqual(L.burn, { min: 2400, max: 2950, formula: 2860, measured: 2470, assumed: 2710, floor: null, move: 2560, step: 150 });
  assert.equal(m.homeToday, true);
  assert.equal(m.door.sub, 'Mon 30 Nov · waiting on you');
});

test('2 Nov, a week it refuses: the record named, nothing to approve, one thing to do', () => {
  const m = checkinModel(load('2nov'), { today: '2026-11-02' });
  const L = m.latest;
  assert.equal(L.subtitle, 'Monday 2 Nov · 25 Sep to 2 Nov, replayed');
  assert.equal(L.headline, 'The scale and your log disagree. Your numbers stay.');
  assert.equal(text(L.reason), "The scale says you gained 0.4 kg a week eating 2,594 a day. That would mean you burn about 2,160 a day, less than even a desk-bound day burns. So part of it is water, or food that didn't make the log, and the check-in won't move your numbers on it.");
  assert.deepEqual(L.fig, { big: '+0.40', unit: 'kg a week', em: '26 of 27 days logged' });
  assert.equal(L.next, null);
  assert.equal(L.water, null);
  assert.equal(L.action, 'Weigh in on three mornings this week, so next Monday has a clearer line.');
  const c = L.chart;
  assert.deepEqual([c.from, c.to, c.min, c.max, c.h, c.fan, c.steps, c.mark], ['2026-09-18', '2026-11-09', 81.6, 84.6, 110, null, null, null]);
  assert.deepEqual(L.burn, { min: 2050, max: 2950, formula: 2860, measured: 2156, assumed: null, floor: 2214, move: null, step: 150 });
});

test('not enough to judge names what is short', () => {
  const f = { needs: { weighIns: 3, needWeighIns: 4, spanDays: 20, needSpan: 14, logged: 20, needLogged: 10, windowDays: 28 } };
  assert.equal(headline({ verdict: 'not-enough', figures: f }), 'Not enough to judge this week. Your numbers stay.');
  assert.equal(text(reason({ verdict: 'not-enough', figures: f })), 'The last 28 days have 3 of the 4 weigh-ins it needs. Your numbers stay as they are.');
});

test('the water note: over the burn, it says how much was real; an unlogged day makes it a floor', () => {
  const w = { on: '2026-10-19', rise: 1.3, days: 4, from: '2026-10-15', to: '2026-10-18', balance: 1540, burn: 2700, unlogged: ['2026-10-17'], maxDay: { date: '2026-10-16', kcal: 2600 }, next: null };
  assert.deepEqual(waterWords(w), {
    title: '19 Oct · up 1.3 kg in four days',
    text: 'A real kilo needs about 7,700 kcal over your burn. From 15 to 18 Oct you ate about 1,540 over it, and one of those days was not fully logged, so that is a floor, about 0.2 kg of it real. The rest was water and food in transit.',
  });
  assert.equal(waterWords(null), null);
});

test('a burn with nothing measured draws nothing', () => {
  assert.equal(burnConfig({ verdict: 'checked', figures: { burn: { observed: null } } }), null);
  assert.equal(chartConfig({ latest: { on: '2026-12-07', verdict: 'checked', figures: { scale: {} } } }, 'page'), null);
});

test('no check-in yet says when the first one runs', () => {
  assert.deepEqual(checkinModel({ today: '2026-12-13', nextOn: '2026-12-14', latest: null }), { state: 'none', foot: 'The first check-in runs on Monday 14 Dec.' });
});

test('Home, the door and the page share one model per payload and day', () => {
  const data = load('7dec');
  const a = checkinCached(data, '2026-12-07');
  assert.equal(checkinCached(data, '2026-12-07'), a);
  assert.notEqual(checkinCached(data, '2026-12-08'), a, 'a new day is read again');
  assert.equal(checkinCached(null, '2026-12-07'), null);
});

// ---- review fixes, 13 Dec ----
test('a yes he undid in the Inbox waits on him again, with the tick and cross live', () => {
  const data = load('30nov');
  data.latest.record.status = 'undone';
  const m = checkinModel(data, { today: '2026-11-30' });
  assert.equal(m.latest.status, 'wait');
  assert.equal(m.latest.statusText, 'Waiting on you');
  assert.equal(m.latest.next.proposal.status, 'undone');
  assert.equal(m.door.sub, 'Mon 30 Nov · waiting on you');
  assert.equal(m.homeToday, true);
});

test('with no target history the plan is the one flat step; with neither there is no step to draw', () => {
  const data = load('7dec');
  data.targets = [];
  const c = chartConfig(data, 'page');
  assert.equal(c.steps.base, 2210);
  assert.equal(stepAt(c.steps, '2026-11-20'), 2210, 'never undefined, so no path with NaN');
  assert.ok(Number.isFinite(c.steps.smin) && Number.isFinite(c.steps.smax));
  const none = load('7dec');
  none.targets = [];
  delete none.latest.figures.plan;
  assert.equal(chartConfig(none, 'page').steps, null, 'no target at all: no step and no band, never a 0');
});

test('a retired card says why: fit keeps its Undo, replaced has none', () => {
  const fit = checkinModel(load('7dec'), { today: '2026-12-13' }).earlier[1];
  assert.match(fit.note, /found your numbers fit, so this one retired and nothing changed\.$/);
  assert.equal(fit.undo, 'b2348750');
  const data = load('7dec');
  Object.assign(data.earlier[0].record, { retiredWhy: 'replaced', canUndo: false });
  const rep = checkinModel(data, { today: '2026-12-13' }).earlier[1];
  assert.equal(rep.note, 'Out of date: the 7 Dec check-in proposed different numbers, and its card replaced this one.');
  assert.equal(rep.undo, null);
  data.earlier[0].record.canUndo = true; // even a stray flag cannot offer Undo on a replaced card
  assert.equal(checkinModel(data, { today: '2026-12-13' }).earlier[1].undo, null);
});

test('"today" is said only for a yes given today; otherwise the day is named', () => {
  const data = load('30nov');
  Object.assign(data.latest.record, { status: 'approved', decidedOn: '2026-12-01' });
  assert.equal(checkinModel(data, { today: '2026-12-01' }).latest.statusText, 'Yours from today');
  assert.equal(checkinModel(data, { today: '2026-12-14' }).latest.statusText, 'Yours from Tue 1 Dec');
  assert.equal(checkinModel(data, { today: '2026-12-14' }).latest.next.proposal.setWhen, 'Tue 1 Dec');
  const e = load('7dec');
  Object.assign(e.earlier[0].record, { status: 'approved', retiredBy: null, retiredWhy: null, decidedOn: '2026-12-02' });
  assert.equal(checkinModel(e, { today: '2026-12-13' }).earlier[1].note, 'You said yes. Yours from 2 Dec.', 'the day he answered, not the filing date (30 Nov)');
  data.latest.record.decidedOn = null;
  assert.equal(checkinModel(data, { today: '2026-12-14' }).latest.statusText, 'You said yes', 'no day kept: never "today"');
});

test('a proposal that leaves calories alone is worded by what changes', () => {
  const data = load('30nov');
  Object.assign(data.latest.record, { kcal: 2210, deltaKcal: 0, protein: 176, carbs: 238, fat: 66 });
  const L = checkinModel(data, { today: '2026-11-30' }).latest;
  assert.equal(L.headline, 'Eat 10 g more protein.');
  assert.equal(L.next.kcalNote, 'stays 2,210');
  assert.equal(L.next.proposal.yesLabel, 'Yes, change your protein');
  const plain = checkinModel(load('30nov'), { today: '2026-11-30' }).latest.next.proposal.yesLabel;
  assert.equal(plain, 'Yes, eat 150 less');
});

test('body fat under "how": an estimate from a heavier body is brought forward, and says so', () => {
  const run = load('7dec');
  run.latest.figures.bodyFat = { ...run.latest.figures.bodyFat, range: [18, 22], measuredPct: null, now: { pct: 18.2, range: [16.1, 20.2], lostKg: 2, atKg: 90 } };
  assert.equal(checkinModel(run, { today: '2026-12-07' }).latest.how[4], 'Body fat was 18–22% at 90 kg. 2 kg lighter, it is about 16.1–20.2% now if that was fat.');
});
