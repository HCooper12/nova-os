// THE BODY MAP, THIS WEEK (mockup 137, approved 13 Dec 2026): the view model
// in src/bodyWeek.js, read against his real Saturday (12 Dec, 8:05). Every
// sentence the approved frames show is derived from his sessions here, so a
// change to the wording rules shows up as a failing frame, not a surprise.
process.env.TZ = 'Australia/Sydney';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  bodyWeekView, weekSessions, restLine, stateAt, lastWorkedView, legsFact, setsSentence, plannedSentence,
  chestSplit, splitReason, partSheetView, plainLift, pathBBox, inBodyOrder, agoOf, weekRange,
} from '../../src/bodyWeek.js';
import { bodyWeekModel } from '../../src/vals/bodyWeekModel.js';

// coach.js resolves its stores at import: its own folder first, so a plain
// `npm test` can never reach his live server/data
process.env.NOVA_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'nova-bodyweek-'));
const { computeDeloadSignal } = await import('../lib/coach.js');

const o = JSON.parse(readFileSync(new URL('./fixtures/bodyweek/overview-2026-12-12.json', import.meta.url), 'utf8'));
const now = new Date('2026-12-12T08:05:00+11:00');
// recovery readings are made up here (his own stay out of the repo): HRV
// at 60 for the last four days against 70 before, which reads 14% under
const day = (n, hrv) => { const d = new Date(now.getTime() - n * 86400e3); return { date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, hrv }; };
const DAYS = [day(0, 60), day(1, 60), day(2, 61), day(3, 59), day(4, 70), day(5, 71), day(6, 69), day(7, 70)];
const muscle = (g) => o.muscleWeek.muscles.find((m) => m.muscle === g);

test('the week: four finished sessions, each with what it added, and the day line at rest', () => {
  const s = weekSessions(o.muscleWeek);
  assert.deepEqual(s.map((x) => x.label), ['Tue 8 Dec · Push A', 'Wed 9 Dec · Push A make-up', 'Thu 10 Dec · Pull A', 'Fri 11 Dec · Push B']);
  assert.deepEqual(s[0].add, { 'Side Delts': [2, 0], Triceps: [0, 4], Chest: [4, 0], 'Front Delts': [0, 4] });
  assert.deepEqual(s[2].add['Biceps'], [5, 8]);
  assert.equal(restLine(s), 'Four sessions so far, Tuesday to Friday');
  assert.equal(restLine(s.slice(0, 1)), 'One session so far, Tuesday');
  assert.equal(restLine([]), 'No sessions yet this week');
  // the sessions add up to the week the card counts
  const full = stateAt(s, s.length);
  for (const m of o.muscleWeek.muscles) {
    const [a, b] = full[m.muscle] || [0, 0];
    assert.equal(a + b / 2, m.done, m.muscle);
  }
});

test('the figure: full at his target, an outline only where the plan adds more by Sunday', () => {
  const v = bodyWeekView({ overview: o, now });
  assert.equal(v.range, '7 to 13 Dec');
  assert.equal(v.startLine, 'Monday 7 December');
  assert.equal(v.guide, true);
  assert.equal(bodyWeekView({ overview: o, now, seen: ['bodymap'] }).guide, false);
  assert.equal(v.frac('Chest'), 1);
  assert.equal(v.frac('Side Delts'), 1);
  assert.equal(v.frac('Rear Delts'), 4 / 12);
  assert.equal(v.frac('Quads'), 0, 'no target, no sets: an empty vessel, never a guess');
  assert.deepEqual([...v.planned].sort(), ['Biceps', 'Forearms', 'Lats', 'Rear Delts', 'Triceps', 'Upper Back']);
  assert.deepEqual(v.bars.map((b) => b.muscle), ['Triceps', 'Side Delts', 'Biceps', 'Lats', 'Chest', 'Upper Back']);
  assert.deepEqual(v.bars[0].rest, [10, 8]);
  assert.equal(bodyWeekView({ overview: {} }), null);
});

test('Last worked: his sessions newest first, in the order a Push, Pull or Legs day trains them', () => {
  const sig = computeDeloadSignal(DAYS, { now });
  const lw = lastWorkedView(o.lastWorked, { now, deload: { advise: sig.advise, reason: sig.reason, plain: sig.plain } });
  assert.equal(lw.asOf, 'hard sets, as of 8:05');
  assert.deepEqual(lw.rows.map((r) => [r.title, r.ago, r.far]), [
    ['Fri 11 Dec, 11:48 · Push B', '20 h', false],
    ['Thu 10 Dec, 11:26 · Pull A', '45 h', false],
    ['Wed 11 Nov · Legs A', '31 days', true],
    ['Wed 14 Oct · Pull', '8 weeks', true],
  ]);
  assert.deepEqual(lw.rows[1].muscles.map((m) => m.name), ['Lats', 'Upper Back', 'Biceps', 'Rear Delts', 'Forearms']);
  assert.deepEqual(lw.rows[2].muscles.map((m) => m.name), ['Quads', 'Hamstrings', 'Glutes', 'Calves', 'Adductors']);
  assert.equal(lw.never, 'Not in your log since it began on 17 Jul: abs, lower back, abductors.');
  assert.equal(lw.whole, "HRV is 14% under your baseline across the last 4 logged days, so today's advice is a lighter session: loads down 15%, stop 2 to 3 reps short.");
  // steady only when the server's own reading says so; too little data says nothing
  assert.equal(lastWorkedView(o.lastWorked, { now, deload: { advise: false, reason: 'recovery trend looks steady' } }).whole, 'Recovery looks steady on your baseline.');
  assert.equal(lastWorkedView(o.lastWorked, { now, deload: computeDeloadSignal(DAYS.slice(0, 2), { now }) }).whole, null, 'not enough recovery data: no line, never "steady"');
  // the legs, said plainly: the date comes from his plan history (29 Nov),
  // not the mockup's hand-written 12 Nov
  assert.equal(lw.rows[2].legs.fact, 'No leg routine has been in your week since 29 Nov. Your goal names shoulders, arms and back.');
  assert.equal(lw.rows[2].legs.ask, 'Ask Coach whether legs fit the V-taper');
  assert.equal(lw.rows[2].legs.chip, 'Do legs fit the V-taper?', 'the chip holds the question itself (mockup 144)');
  assert.match(lw.rows[2].legs.question, /Legs A, Wed 11 Nov\. No leg routine has been in my week since 29 Nov\./);
  assert.equal(lw.rows[0].legs, undefined);
});

test('the legs fact names only what his goal says', () => {
  const base = { lastOn: '2026-11-11', routine: 'Legs A', outOfWeekSince: '2026-11-29' };
  assert.equal(legsFact({ ...base, goal: { text: 'Get stronger', muscles: ['Quads', 'Lats'] } }).fact, 'No leg routine has been in your week since 29 Nov.');
  assert.equal(legsFact({ ...base, goal: { text: 'Get stronger', muscles: ['Lats'] } }).ask, 'Ask Coach whether legs fit your goal');
  assert.equal(legsFact({ ...base, outOfWeekSince: null }).fact, 'No leg routine is in your week.');
});

test("a muscle's sheet says where its sets came from, from his own lifts", () => {
  assert.equal(setsSentence(muscle('Front Delts').lines), 'Machine shoulder press 2, and 3 more at half from three presses.');
  assert.equal(setsSentence(muscle('Side Delts').lines), 'Lateral raises on cable, dumbbell and machine, 2 sets each: Tue 2, Wed 4, Fri 6.');
  assert.equal(setsSentence(muscle('Rear Delts').lines), 'Reverse pec deck 2, and 2 more at half from two rows.');
  assert.equal(setsSentence(muscle('Chest').lines), 'Incline dumbbell bench (palms in) 2 · machine chest press 2 · incline barbell bench 2.');
  assert.equal(setsSentence([]), null);
  assert.equal(plannedSentence(muscle('Rear Delts'), { today: '2026-12-12' }), 'Pull B today and Sunday add 12, which takes it to 16.');
  assert.equal(plannedSentence(muscle('Side Delts'), { today: '2026-12-12' }), null, 'nothing more planned: no line');
});

test('lift names read as a sentence says them', () => {
  assert.equal(plainLift('Reverse Single Arm Pec Deck Vertical Grip'), 'Reverse pec deck');
  assert.equal(plainLift('Incline Dumbbell Bench With Palms Facing In'), 'Incline dumbbell bench (palms in)');
  assert.equal(plainLift('Incline Barbell Bench Press'), 'Incline barbell bench');
  assert.equal(plainLift('Cable Lateral Raise (behind back, wrist height)'), 'Cable lateral raise');
  assert.equal(plainLift('Lying T Bar Close Grip Row'), 'Lying T bar close grip row');
  assert.equal(plainLift('EZ-Bar Reverse Curl'), 'EZ-bar reverse curl');
});

test('the chest split: incline presses read upper, the rest mid, and nothing changes until he says yes', () => {
  const split = chestSplit(muscle('Chest'));
  assert.equal(split.upper.sets, 4);
  assert.equal(split.mid.sets, 2);
  const r = splitReason(split);
  assert.equal(r.first, 'Your two incline presses would count for the upper chest and the machine press for the mid.');
  const waiting = partSheetView('Chest', { overview: o, parts: {}, now });
  assert.equal(waiting.sub, 'One part so far · this week');
  assert.deepEqual(waiting.chips.map((c) => c.chip), ['CHEST']);
  assert.equal(waiting.chest.answer, null);
  const yes = partSheetView('Chest', { overview: o, parts: { Chest: { answer: 'yes', recordId: 'r1' } }, now });
  assert.equal(yes.sub, 'Two parts · this week');
  assert.deepEqual(yes.chips.map((c) => [c.chip, c.small]), [['UPPER', '4 sets'], ['MID', '2 sets']]);
  assert.equal(yes.split, true);
  const no = partSheetView('Chest', { overview: o, parts: { Chest: { answer: 'no', recordId: 'r2' } }, now });
  assert.equal(no.sub, 'One part so far · this week');
  assert.equal(no.split, false);
});

test("the shoulder sheet: three heads, each chip filling to his target", () => {
  const s = partSheetView('Rear Delts', { overview: o, parts: {}, now });
  assert.equal(s.title, 'Shoulders');
  assert.equal(s.sub, 'Three heads · this week');
  assert.deepEqual(s.chips.map((c) => [c.chip, c.ok || false, c.small]), [['FRONT', true, null], ['SIDE', true, null], ['REAR', false, '4 of 12']]);
  assert.deepEqual(s.heads.map((h) => [h.label, h.doneText, h.range, h.when]), [
    ['Front', '5', 'range 4–8', 'Fri 11:48 · 20 h ago'],
    ['Side', '12', 'range 12–20', 'Fri 11:48 · 20 h ago'],
    ['Rear', '4', 'range 12–20', 'Thu 11:26 · 45 h ago'],
  ]);
  assert.deepEqual(s.views, ['front', 'back']);
  assert.equal(s.crop, '14 30 72 56');
  assert.equal(partSheetView('Lats', { overview: o, now }).sub, 'This week');
});

test('small rules: the outline box, ages, ranges and the body order', () => {
  const b = pathBBox('M30 46 Q40 43 48 47 L48 66 Q38 69 31 62 Z');
  assert.equal(b.x, 30);
  assert.ok(Math.abs(b.y - 44.7142857) < 1e-6);
  assert.ok(Math.abs(b.height - 22.1857143) < 1e-6);
  assert.deepEqual(pathBBox('M42 68 L58 68 L57 106 Q50 110 43 106 Z'), { x: 42, y: 68, width: 16, height: 40 });
  assert.equal(agoOf('2026-12-11T00:48:00Z', now), '20 h');
  assert.equal(agoOf('2026-11-11T02:46:00Z', now), '31 days');
  assert.equal(agoOf('2026-10-14T03:10:00Z', now), '8 weeks');
  // calendar days past two days, as the server counts them (lastWorked.js)
  assert.equal(agoOf('2026-12-09T06:00:00+11:00', new Date('2026-12-12T22:00:00+11:00')), '3 days');
  assert.equal(weekRange('2026-12-28', '2027-01-03'), '28 Dec to 3 Jan');
  assert.deepEqual(inBodyOrder(['Lower Back', 'Abductors', 'Abs']), ['Abs', 'Lower Back', 'Abductors']);
});

test("the recovery advice has a plain sentence, with no dash in it", () => {
  const sig = computeDeloadSignal(DAYS, { now });
  assert.equal(sig.advise, true);
  assert.equal(sig.signal, 'hrv');
  assert.match(sig.plain, /^HRV is \d+% under your baseline across the last \d+ logged days, so today's advice is a lighter session: loads down 15%, stop 2 to 3 reps short\.$/);
  assert.doesNotMatch(sig.plain, /[—–]/);
  assert.match(sig.reason, /—/, 'the old sentence stays for the readers that quote it');
});

// ---- review fixes, 13 Dec ----
const clone = (x) => JSON.parse(JSON.stringify(x));

test('after his yes, UPPER and MID fill with the chest progress to its target, never a fixed full', () => {
  // his week: the chest at 6 of 6, so both chips full, as mockup 137 draws them
  const yes = partSheetView('Chest', { overview: o, parts: { Chest: { answer: 'yes', recordId: 'r1' } }, now });
  assert.deepEqual(yes.chips.map((c) => [c.chip, c.frac, c.small]), [['UPPER', 1, '4 sets'], ['MID', 1, '2 sets']]);
  // half the target done: half full, whatever each part's share
  const half = clone(o);
  Object.assign(half.muscleWeek.muscles.find((m) => m.muscle === 'Chest'), { done: 3 });
  assert.deepEqual(partSheetView('Chest', { overview: half, parts: { Chest: { answer: 'yes' } }, now }).chips.map((c) => c.frac), [0.5, 0.5]);
  // a week with no chest sets: empty chips, never full
  const none = clone(o);
  Object.assign(none.muscleWeek.muscles.find((m) => m.muscle === 'Chest'), { done: 0, lines: [] });
  const empty = partSheetView('Chest', { overview: none, parts: { Chest: { answer: 'yes' } }, now });
  assert.deepEqual(empty.chips.map((c) => [c.frac, c.small]), [[0, '0 sets'], [0, '0 sets']]);
});

test('a head with no sets and no goal reads against the default range, not 0 of 0', () => {
  const x = clone(o);
  x.muscleWeek.muscles = x.muscleWeek.muscles.filter((m) => m.muscle !== 'Rear Delts');
  const s = partSheetView('Rear Delts', { overview: x, parts: {}, now });
  const rear = s.chips.find((c) => c.chip === 'REAR');
  assert.equal(rear.small, '0 of 10');
  assert.equal(s.heads[2].range, 'range 10–20');
});

test('a history the server could not build is said so, never "no hard sets"', () => {
  const x = clone(o);
  x.lastWorked = null;
  assert.equal(partSheetView('Rear Delts', { overview: x, parts: {}, now }).heads[2].when, 'Last worked could not be read');
  assert.equal(partSheetView('Abs', { overview: o, parts: {}, now }).heads[0].when, 'No hard sets on record', 'a real history with nothing for it still says so');
});

test('one set each is singular, and a chest with no incline lift counts its real lifts', () => {
  const line = (exercise) => ({ status: 'done', sets: 1, credit: 1, exercise, date: '2026-12-08', short: 'Tue' });
  assert.equal(setsSentence([line('Cable Lateral Raise'), line('Dumbbell Lateral Raise')]), 'Lateral raises on cable and dumbbell, 1 set each: Tue 2.');
  const none = { sets: 0, lifts: [] };
  assert.equal(splitReason({ upper: none, mid: { sets: 4, lifts: ['Machine Chest Press', 'Barbell Bench Press'] } }).first, 'Your two chest lifts would count for the mid chest.');
  assert.equal(splitReason({ upper: none, mid: { sets: 2, lifts: ['Machine Chest Press'] } }).first, 'Your machine press would count for the mid chest.');
});

test("the sheet model moves with the clock, and each idiom keeps its own action", () => {
  const app = { state: { guidesSeen: [], bodyPart: 'Rear Delts' }, openBodyPart() {}, closeBodyPart() {}, dismissGuide() {}, bodyPartsAnswer() {} };
  const real = Date.now;
  try {
    const t0 = Date.parse('2026-12-12T08:05:00+11:00');
    Date.now = () => t0;
    const askA = (q) => `cupertino ${q}`;
    const askB = (q) => `summary ${q}`;
    const a1 = bodyWeekModel(app, o, { askCoach: askA, idiom: 'cupertino' });
    const b1 = bodyWeekModel(app, o, { askCoach: askB, idiom: 'summary' });
    assert.notEqual(a1, b1, 'one slot per idiom');
    assert.equal(bodyWeekModel(app, o, { askCoach: askA, idiom: 'cupertino' }), a1, 'same minute: cached');
    assert.equal(bodyWeekModel(app, o, { askCoach: askB, idiom: 'summary' }), b1);
    assert.equal(b1.ask, askB);
    Date.now = () => t0 + 61000;
    assert.notEqual(bodyWeekModel(app, o, { askCoach: askA, idiom: 'cupertino' }), a1, 'the next minute reads the clock again');
  } finally { Date.now = real; }
});
