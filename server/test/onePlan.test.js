// ONE PLAN (lib/onePlan.js): the table Chef and Coach both work from. Every
// case is a way the joined read could tell him something untrue.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  slotRole, dayKinds, usualOpenMeal, dayShape, totalShape, judgeDay, fitDay, mergeFixes, changeWords,
  cookList, mealsThatFit, paceOf, proteinDays, composeOnePlan, onePlanText, eatNext, OVER_OK,
} from '../lib/onePlan.js';

const m = (kcal, p) => ({ kcal, p, c: 0, f: 0 });
// a plan with dinner left open, the shape that hides a day too big
const HIS = () => {
  const dish = (id, name, macros, focus = false) => ({ id, name, macros, focus });
  return {
    order: ['preworkout', 'breakfast', 'lunch', 'dinner', 'snack', 'extra-3'],
    labels: { preworkout: 'Pre-workout', breakfast: 'Meal 1', lunch: 'Meal 2', dinner: 'Meal 3', snack: 'Snack', 'extra-3': 'Post-workout' },
    options: {
      preworkout: [dish('rice', 'Rice cakes', m(150, 2), true)],
      breakfast: [dish('muffin', 'Almighty Muffin', m(446, 41)), dish('bacon', 'Bacon & Eggs', m(471, 32)), dish('omelette', 'Baked Omelette', m(637, 69), true)],
      lunch: [dish('kibble', 'Beef mince boy-kibble', m(1003, 80), true), dish('burger', 'Works Burger', m(552, 66))],
      dinner: [],
      snack: [dish('yopro', 'YoPRO', m(120, 20), true), dish('bark', 'Protein bark', m(555, 39))],
      'extra-3': [dish('smoothie', 'Smoothie', m(445, 40), true)],
    },
  };
};
const OPEN = { kcal: 700, p: 40, meals: 30, days: 60 };
const TARGETS = { kcal: 2200, protein: 165 };
const SCHEDULE = { monday: 'active-rest', tuesday: 'a', wednesday: 'b', thursday: 'c', friday: 'd', saturday: 'e', sunday: 'active-rest' };
const ROUTINES = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, name: `Day ${id.toUpperCase()}`, exercises: [{ exerciseId: `${id}1`, name: 'x', targetSets: 16 }] }));

test('a slot knows what it is for from its own label', () => {
  assert.equal(slotRole('preworkout', 'Pre-workout'), 'pre');
  assert.equal(slotRole('extra-3', 'Post-workout'), 'post');
  assert.equal(slotRole('extra-4', 'post workout shake'), 'post');
  assert.equal(slotRole('lunch', 'Meal 2'), 'meal');
  assert.equal(slotRole('snack', 'Snack'), 'extra');
  assert.equal(slotRole('extra-5', 'Presentation day cake'), 'extra', '"pre" inside a word is not pre-workout');
});

test('what he did beats what was scheduled: a session on a rest day makes it a training day', () => {
  const kinds = dayKinds({ today: '2026-12-22', schedule: SCHEDULE, routines: ROUTINES,
    sessions: [{ date: '2026-12-22', routineId: 'a', routineName: 'Day A', finishedAt: '2026-12-22T02:00:00Z', exercises: [{ sets: [1, 2, 3] }] }] });
  assert.deepEqual(kinds.map((d) => `${d.short}:${d.kind}`), ['Tue:training', 'Wed:training', 'Thu:training', 'Fri:training', 'Sat:training', 'Sun:rest', 'Mon:rest']);
  assert.equal(kinds[0].state, 'done');
  assert.equal(kinds[0].session.sets, 3);
  const sunday = dayKinds({ today: '2026-12-27', days: 1, schedule: SCHEDULE, routines: ROUTINES, sessions: [{ date: '2026-12-27', routineName: 'Day E', finishedAt: '2026-12-27T02:00:00Z', exercises: [] }] })[0];
  assert.equal(sunday.kind, 'training');
  // an unfinished session is not a training day yet
  assert.equal(dayKinds({ today: '2026-12-27', days: 1, schedule: SCHEDULE, routines: ROUTINES, sessions: [{ date: '2026-12-27', routineName: 'Day E', finishedAt: null }] })[0].kind, 'rest');
  // a make-up planned on a rest day
  assert.equal(dayKinds({ today: '2026-12-27', days: 1, schedule: SCHEDULE, routines: ROUTINES, makeups: [{ date: '2026-12-27', name: 'Day B make-up' }] })[0].session.name, 'Day B make-up');
});

test('his usual unplanned meal is the median of the big ones, never the plan’s own dishes', () => {
  const day = (i, entries) => ({ date: `2026-12-${String(i).padStart(2, '0')}`, entries });
  const big = Array.from({ length: 8 }, (_, i) => day(i + 1, [
    { source: 'scan', macros: m(700 + i * 10, 40) },
    { source: 'rotation', macros: m(1003, 80) }, // planned: not his dinner
    { source: 'recipe', macros: m(900, 60) }, // chosen from his recipes: planned
    { source: 'history', macros: m(120, 2) }, // a biscuit
    { source: 'scan', batchId: 'b1', macros: m(900, 60) }, // his own batch cook
  ]));
  assert.deepEqual(usualOpenMeal(big, { today: '2026-12-20' }), { kcal: 735, p: 40, meals: 8, days: 60 });
  assert.equal(usualOpenMeal(big.slice(0, 7), { today: '2026-12-20' }), null, 'seven meals is not a usual');
  assert.equal(usualOpenMeal(big, { today: '2027-04-01' }), null, 'meals from months ago say nothing about now');
  assert.equal(usualOpenMeal(big.map((d) => ({ ...d, date: '2026-12-20' })), { today: '2026-12-20' }), null, 'today is not over');
});

test('the workout meals come off on a rest day, because there is no workout', () => {
  const rest = dayShape('rest', HIS());
  assert.deepEqual(rest.slots.filter((s) => s.state === 'off').map((s) => s.label), ['Pre-workout', 'Post-workout']);
  assert.deepEqual(dayShape('training', HIS()).slots.filter((s) => s.state === 'off'), []);
  // unless he chose otherwise for that kind of day
  const kept = dayShape('rest', { ...HIS(), shapes: { rest: { keep: ['extra-3'], skip: ['snack'], focus: { breakfast: 'muffin' } } } });
  assert.deepEqual(kept.slots.filter((s) => s.state === 'off').map((s) => s.key), ['preworkout', 'snack']);
  assert.equal(kept.slots.find((s) => s.key === 'breakfast').dish.id, 'muffin');
});

test('a plan that cannot add up: 3,055 on a training day with dinner counted, and the fewest changes that fit it', () => {
  const t = dayShape('training', HIS());
  const total = totalShape(t, OPEN);
  assert.equal(total.planned.kcal, 2355);
  assert.equal(total.whole.kcal, 3055);
  assert.equal(judgeDay(total, TARGETS).state, 'over');
  assert.equal(judgeDay(total, TARGETS).over, 855);
  const fit = fitDay(t, { open: OPEN, targets: TARGETS });
  assert.deepEqual(fit.changes.map((c) => [c.slotLabel, c.op, c.name]), [['Meal 2', 'focus', 'Works Burger'], ['Post-workout', 'skip', null]]);
  assert.equal(fit.closes, true);
  assert.ok(fit.whole.kcal <= TARGETS.kcal + OVER_OK && fit.whole.p >= TARGETS.protein);
  // the rest day settles on the same dish, so it is said once
  const r = fitDay(dayShape('rest', HIS()), { open: OPEN, targets: TARGETS, agreed: { lunch: 'burger', 'extra-3': null } });
  assert.deepEqual(r.changes.map((c) => c.name), ['Works Burger']);
  assert.deepEqual(mergeFixes(fit, r).map((c) => [c.slotLabel, c.days]), [['Meal 2', 'every'], ['Post-workout', 'training']]);
  assert.equal(changeWords(mergeFixes(fit, r)[1]), 'leave out Post-workout (Smoothie) on training days');
});

test('Meals 1 to 3 are never dropped, and a change that barely helps is not suggested', () => {
  const two = { order: ['breakfast', 'lunch'], labels: { breakfast: 'Meal 1', lunch: 'Meal 2' }, options: { breakfast: [{ id: 'a', name: 'A', macros: m(2000, 90), focus: true }], lunch: [{ id: 'b', name: 'B', macros: m(1500, 90), focus: true }, { id: 'c', name: 'C', macros: m(1450, 90) }] } };
  assert.equal(fitDay(dayShape('training', two), { open: null, targets: TARGETS }), null, '50 kcal off a 1,300 overshoot is noise');
  const fits = { order: ['breakfast'], labels: { breakfast: 'Meal 1' }, options: { breakfast: [{ id: 'a', name: 'A', macros: m(2200, 170), focus: true }] } };
  assert.equal(fitDay(dayShape('training', fits), { open: null, targets: TARGETS }), null, 'a day that fits is left alone');
});

test('a food he refuses is never the fix, even as one of his own options', () => {
  const fit = fitDay(dayShape('rest', HIS()), { open: OPEN, targets: TARGETS, refused: (n) => /burger/i.test(n) });
  assert.ok(!fit || fit.changes.every((c) => c.recipeId !== 'burger'));
});

test('when his options cannot do it, one dish from his collection may, and it says so', () => {
  const rot = { order: ['breakfast', 'lunch'], labels: { breakfast: 'Meal 1', lunch: 'Meal 2' }, options: { breakfast: [{ id: 'a', name: 'Omelette', macros: m(700, 60), focus: true }], lunch: [{ id: 'b', name: 'Pasta', macros: m(1400, 40), focus: true }] } };
  const short = fitDay(dayShape('training', rot), { open: null, targets: { kcal: 1700, protein: 130 }, bank: [{ id: 'z', name: 'Chicken bowl', macros: m(800, 74) }] });
  assert.equal(short.changes[0].name, 'Chicken bowl');
  assert.equal(short.changes[0].fromBank, true);
});

test('a day with holes in it is not judged: no macros, two open meals, no target, no known dinner', () => {
  const none = HIS(); none.options.lunch[0].macros = null;
  assert.match(judgeDay(totalShape(dayShape('training', none), OPEN), TARGETS).why, /Beef mince boy-kibble has no macros/);
  const holes = HIS(); holes.options.breakfast = [];
  const j = judgeDay(totalShape(dayShape('training', holes), OPEN), TARGETS);
  assert.equal(j.state, 'unjudged');
  assert.match(j.why, /Meal 1 and Meal 3 have nothing planned/);
  assert.equal(judgeDay(totalShape(dayShape('training', HIS()), OPEN), { kcal: null, protein: 165 }).state, 'unjudged');
  assert.match(judgeDay(totalShape(dayShape('training', HIS()), null), TARGETS).why, /Meal 3 is open and too few meals/);
  assert.equal(fitDay(dayShape('training', holes), { open: OPEN, targets: TARGETS }), null, 'nothing is suggested for a day that cannot be judged');
});

test('the fridge: needs follow the kind of day, and an old count is asked about, never used', () => {
  const week = dayKinds({ today: '2026-12-23', schedule: SCHEDULE, routines: ROUTINES });
  const shapes = { training: dayShape('training', HIS()), rest: dayShape('rest', HIS()) };
  const recipes = [
    { id: 'kibble', name: 'Beef mince boy-kibble', servings: 6, ingredients: [{ name: '1 kg mince' }] },
    { id: 'omelette', name: 'Baked Omelette', servings: 1, ingredients: [{ name: '4 eggs' }] },
    { id: 'yopro', name: 'YoPRO', ingredients: [] },
    { id: 'smoothie', name: 'Smoothie', servings: 1, ingredients: [{ name: 'milk' }] },
    { id: 'rice', name: 'Rice cakes', servings: 2, ingredients: [{ name: '2 rice cakes' }] },
  ];
  const list = cookList({ week, shapes, recipes, today: '2026-12-23', fridge: { kibble: { count: 4, at: '2026-12-10T02:00:00Z' }, smoothie: { count: 2, at: '2026-12-22T02:00:00Z' } } });
  const by = Object.fromEntries(list.map((c) => [c.recipeId, c]));
  assert.equal(by.kibble.need, 7);
  assert.equal(by.kibble.have, 0, 'a count from 13 days ago covers nothing');
  assert.deepEqual(by.kibble.stale, { count: 4, on: '2026-12-10' });
  assert.equal(by.kibble.batches, 1, 'one pot of six for seven days, not twelve meals');
  assert.equal(by.kibble.covers, 6);
  assert.equal(by.smoothie.need, 5, 'training days only: Wed to Sat, then Tue');
  assert.equal(by.smoothie.have, 2);
  assert.equal(by.smoothie.runsOut, '2026-12-25', 'Wednesday and Thursday are covered, Friday is not');
  assert.equal(by.yopro.style, 'buy');
  assert.equal(by.omelette.style, 'fresh');
  // Works Burger never says how many it makes; the last pot of it does
  const silent = [{ id: 'kibble', name: 'Boy-kibble', ingredients: [{ name: '1 kg mince' }] }];
  assert.equal(cookList({ week, shapes, recipes: silent, today: '2026-12-23' }).find((c) => c.recipeId === 'kibble').style, 'unknown');
  const known = cookList({ week, shapes, recipes: silent, made: { kibble: 5 }, today: '2026-12-23' }).find((c) => c.recipeId === 'kibble');
  assert.deepEqual([known.style, known.makes, known.batches], ['cook', 5, 1]);
});

test('pace: his own 1 kg line is the fast one, and thin weigh-ins are no verdict', () => {
  assert.equal(paceOf({ phase: 'cut', perWeekKg: -0.5, kg: 88, weighIns: 5 }).state, 'on-pace');
  assert.equal(paceOf({ phase: 'cut', perWeekKg: -1.0, kg: 88, weighIns: 5 }).state, 'fast');
  assert.equal(paceOf({ phase: 'cut', perWeekKg: -0.95, kg: 88, weighIns: 5 }).state, 'on-pace');
  assert.equal(paceOf({ phase: 'cut', perWeekKg: -0.2, kg: 88, weighIns: 5 }).state, 'slow');
  assert.equal(paceOf({ phase: 'cut', perWeekKg: 0.1, kg: 88, weighIns: 5 }).state, 'still');
  assert.equal(paceOf({ phase: 'gain', perWeekKg: 0.2, kg: 88, weighIns: 5 }).state, 'on-pace');
  assert.equal(paceOf({ phase: 'gain', perWeekKg: 0.6, kg: 88, weighIns: 5 }).state, 'fast');
  assert.equal(paceOf({ phase: 'cut', perWeekKg: null, kg: 88 }).state, 'unknown');
  assert.equal(paceOf({ phase: null, perWeekKg: -0.5, kg: 88 }).state, 'unknown');
});

test('protein is judged on full days only, and not at all on fewer than five', () => {
  const day = (d, p, kcal = 2100) => ({ date: `2026-12-${String(d).padStart(2, '0')}`, p, kcal, targetKcal: 2200 });
  const read = proteinDays({ nutrition: [day(10, 170), day(11, 90), day(12, 100), day(13, 168), day(14, 80), day(15, 30, 400)], today: '2026-12-16', protein: 165, kcal: 2200 });
  assert.deepEqual([read.judged, read.full, read.met], [true, 5, 2], 'the 400 kcal day is a half-kept log');
  assert.equal(proteinDays({ nutrition: [day(10, 170), day(11, 90)], today: '2026-12-16', protein: 165, kcal: 2200 }).judged, false);
  assert.equal(proteinDays({ nutrition: [10, 11, 12, 13, 14].map((d) => day(d, 90)), today: '2027-01-20', protein: 165, kcal: 2200 }).judged, false, 'last month is not now');
});

const base = (over = {}) => ({
  today: '2026-12-22', phase: 'cut', targets: TARGETS, deficit: 500, schedule: SCHEDULE, routines: ROUTINES,
  sessions: [{ id: 's1', date: '2026-12-22', routineId: 'a', routineName: 'Day A', finishedAt: '2026-12-22T02:00:00Z', exercises: [{ sets: [1, 2, 3] }] }],
  rotation: HIS(), recipes: [], fridge: {}, foodDays: Array.from({ length: 9 }, (_, i) => ({ date: `2026-12-0${i + 1}`, entries: [{ source: 'scan', macros: m(700, 40) }] })),
  weight: { perWeekKg: -0.5, kg: 88, weighIns: 5 }, perWeekSessions: 4, ...over,
});

test('one change at a time: the plan that cannot add up leads, and the rest wait behind it', () => {
  const steps = { target: 10000, rule: { days: 5, of: 7 }, missedTwice: true, lastTwo: [{}, { monday: '2026-12-14' }] };
  const p = composeOnePlan(base({ steps }));
  assert.equal(p.move.key, 'plan-over');
  assert.equal(p.move.lead, 'chef');
  assert.deepEqual(p.matters.map((x) => x.rank), [4, 6]);
  assert.match(p.move.bold, /^As written, your meals come to more than your target once your usual dinner is counted \(about 700 kcal, from 9 logged\)/);
  // losing on pace: the plan is too big, he is not overeating, and it says so
  assert.match(p.move.rest, /The scale is still coming down, so you are not eating all of it\./);
  assert.doesNotMatch(composeOnePlan(base({ weight: { perWeekKg: null, kg: 88, weighIns: 1 } })).move.rest, /still coming down/, 'an unknown pace claims nothing');
  // losing too fast outranks it, and Coach backs it by adding nothing
  const fast = composeOnePlan(base({ checks: [{ key: 'losing-too-fast', line: 'Weight is falling about 1.2 kg a week, and lifts are going backwards.' }] }));
  assert.equal(fast.move.key, 'losing-fast');
  assert.match(fast.move.coach, /Add nothing/);
});

test('a cut that has stopped: steps first when steps are the gap, so food stays put and the effect can be read', () => {
  const steps = { target: 10000, rule: { days: 5, of: 7 }, missedTwice: true, lastTwo: [{}, { monday: '2026-12-14' }] };
  const p = composeOnePlan(base({ steps, weight: { perWeekKg: 0.02, kg: 88, weighIns: 5 } }));
  assert.equal(p.move.key, 'not-dropping');
  assert.equal(p.move.lead, 'coach');
  assert.match(p.move.chef, /Food stays where it is/);
  const noSteps = composeOnePlan(base({ weight: { perWeekKg: 0.02, kg: 88, weighIns: 5 } }));
  assert.equal(noSteps.move.lead, 'chef');
  assert.match(noSteps.move.chef, /make Meal 2 Works Burger/);
  // three weigh-ins are not a stall
  assert.notEqual(composeOnePlan(base({ weight: { perWeekKg: 0.02, kg: 88, weighIns: 3 } })).move.key, 'not-dropping');
});

test('a break in the log leaves the food side unjudged, never a run of zeros', () => {
  const nutrition = Array.from({ length: 12 }, (_, i) => ({ date: `2026-12-${String(10 + i).padStart(2, '0')}`, p: 60, kcal: 1500, targetKcal: 2200 }));
  const p = composeOnePlan(base({ gap: { active: true, lastLog: { date: '2026-12-14' } }, nutrition }));
  assert.equal(p.proteinDays.judged, false);
  assert.ok(!p.matters.some((x) => x.key === 'protein-days'));
  assert.match(p.verdict, /Nothing has been logged since 14 Dec, so the food side is not judged/);
  assert.ok(!p.matters.some((x) => x.key.startsWith('cook:')), 'and nobody nags him to cook during it');
});

test('the same target on both kinds of day: his call was no calorie cycling', () => {
  const p = composeOnePlan(base());
  assert.deepEqual(p.targets, { kcal: 2200, protein: 165 });
  assert.ok(!('targets' in p.shapes.training) && !('targets' in p.shapes.rest));
  assert.match(onePlanText(p), /Same target every day \(his call: no calorie cycling\): 2,200 kcal/);
});

test('what both of them are told: his figures, the honest limit of a cut, and no loose ends', () => {
  const p = composeOnePlan(base());
  for (const who of ['coach', 'chef']) {
    const text = onePlanText(p, { who });
    assert.doesNotMatch(text, /undefined|NaN|null|\[object/);
    assert.doesNotMatch(text, /[—–]/, 'plain punctuation');
    assert.match(text, /3,055 kcal/);
    assert.match(text, /size comes after the cut/);
    assert.ok(text.length < 4200, `the table stays short (${text.length})`);
  }
  assert.doesNotMatch(onePlanText(composeOnePlan(base({ phase: 'gain', weight: { perWeekKg: 0.2, kg: 81, weighIns: 5 } }))), /size comes after the cut/);
  assert.doesNotMatch(onePlanText(composeOnePlan(base({ deficit: 200 }))), /size comes after the cut/, 'a small deficit is not that limit');
});

test('nothing set up yet: an empty rotation and no intake say so and invent nothing', () => {
  const p = composeOnePlan({ today: '2026-12-22' });
  assert.equal(p.move, null);
  assert.equal(p.fix, null);
  assert.deepEqual(p.cook, []);
  assert.match(p.verdict, /too few weigh-ins/);
  const text = onePlanText(p);
  assert.doesNotMatch(text, /undefined|NaN/);
  assert.match(text, /Nothing needs changing this week/);
});

test('after a session: what is left, and the dish in his own plan that closes the most of it', () => {
  const p = composeOnePlan(base({ live: { kcal: 787, p: 71 } }));
  const next = eatNext(p, { eatenIds: ['omelette', 'rice'], fridge: { kibble: { count: 3 } } });
  assert.deepEqual(next.left, { kcal: 1413, p: 94 });
  assert.equal(next.dish.id, 'kibble');
  assert.match(next.line, /Left today: 94 g protein and 1,413 kcal\. Next in the plan: Beef mince boy-kibble, 80 g and 1,003 kcal, 3 in the fridge\./);
  // with nothing logged there is no "left" to state
  assert.doesNotMatch(eatNext(composeOnePlan(base()), {}).line, /Left today/);
  // over already: it says so and offers nothing bigger than what is left
  const over = eatNext(composeOnePlan(base({ live: { kcal: 2400, p: 120 } })), {});
  assert.equal(over.dish, null);
  assert.match(over.line, /^You are 200 kcal over today, with 45 g protein still to go\./);
});

test('a pot is split so his days fit: the biggest meal that works, or no suggestion at all', () => {
  const pot = { kcal: 6000, p: 480 };
  // with the smoothie in, no size of it fits a training day
  assert.equal(mealsThatFit(composeOnePlan(base()), 'kibble', pot), null);
  const rot = { ...HIS(), shapes: { training: { skip: ['extra-3'] } } };
  const fit = mealsThatFit(composeOnePlan(base({ rotation: rot })), 'kibble', pot);
  assert.deepEqual([fit.meals, fit.kcal, fit.p], [9, 667, 53]);
  assert.ok(fit.days.every((d) => d.kcal <= TARGETS.kcal + OVER_OK && d.p >= TARGETS.protein));
  assert.equal(mealsThatFit(composeOnePlan(base({ rotation: rot })), 'not-in-his-plan', pot), null);
});

// ---- THE FINISH LINE: "achieve my goal as quickly as possible"
const FINISH = { pct: 14, kg: 83.7, toGoKg: 4.3, weeks: 9, reached: false, low: 5, high: 13, ratePerWeek: 0.5, measured: true, from: 88, on: '2026-12-18', by: '2027-02-19' };
const FAT = { pct: 18.2, range: [16.1, 20.2], readPct: 20, readRange: [18, 22], readOn: '2026-11-11', readKg: 90, lostKg: 2, lookAgain: true };

test('both of them work to the same finish line, with the spread said out loud', () => {
  const p = composeOnePlan(base({ finish: FINISH, bodyFat: FAT }));
  assert.match(p.verdict, /About 4\.3 kg to go to 14% body fat, where the cut ends: around 9 weeks at this pace, and anywhere from 5 to 13 because your body fat was read by eye\./);
  for (const who of ['coach', 'chef']) {
    const text = onePlanText(p, { who });
    assert.match(text, /THE FINISH LINE of this phase: 14% body fat, near 83\.7 kg\. He is at 88 kg, so 4\.3 kg to go: around 9 weeks at the 0\.5 kg a week his scale shows, 5 to 13 across the estimate/);
    assert.match(text, /20% read by eye at 90 kg \(11 Nov\)/);
    assert.match(text, /After it comes a lean bulk/);
  }
  // no estimate, no line: nothing is made up
  assert.doesNotMatch(onePlanText(composeOnePlan(base())), /FINISH LINE/);
  // a gain has no cut to finish
  assert.equal(composeOnePlan(base({ phase: 'gain', finish: FINISH })).finish, null);
});

test('at the line the thing that matters is to check and start building, ahead of any meal swap', () => {
  const p = composeOnePlan(base({ finish: { ...FINISH, reached: true, toGoKg: 0, weeks: 0, from: 83.5 }, bodyFat: FAT }));
  assert.equal(p.move.key, 'cut-done');
  assert.match(p.move.rest, /Pick your photo band again before you switch/);
  assert.match(p.move.chef, /calories go up by about 750 a day and protein stays/);
  assert.match(p.move.coach, /goal muscles climb/);
  // losing too fast still outranks it
  assert.equal(composeOnePlan(base({ finish: { ...FINISH, reached: true }, checks: [{ key: 'losing-too-fast', line: 'Weight is falling about 1.2 kg a week.' }] })).move.key, 'losing-fast');
});

test('his range has two ends, and both agents say the same thing about each', () => {
  const far = { pct: 12, kg: 81.8, toGoKg: 6.2, weeks: 13, by: '2027-03-19' };
  const going = composeOnePlan(base({ finish: { ...FINISH, far, chosen: true, done: false, now: 18.2 }, bodyFat: FAT }));
  assert.match(going.verdict, /About 4\.3 kg to go to 14% body fat, the top of your 12 to 14% range: around 9 weeks at this pace, .* 12% is 6\.2 kg away, around 13 weeks\./);
  assert.match(onePlanText(going), /THE FINISH LINE of this phase \(12 to 14% body fat, his own choice: from 14% he can start building, at 12% the cut is over\)/);
  const inside = composeOnePlan(base({ finish: { ...FINISH, far, chosen: true, reached: true, done: false, now: 13.6, toGoKg: 0, weeks: 0, from: 83.2 }, bodyFat: FAT }));
  assert.equal(inside.move.key, 'cut-range');
  assert.equal(inside.move.bold, 'You are inside your 12 to 14% range.');
  assert.match(inside.move.chef, /say when you want to build: calories go up by about 750 a day/);
  const done = composeOnePlan(base({ finish: { ...FINISH, far, chosen: true, reached: true, done: true, now: 11.9, toGoKg: 0, weeks: 0, from: 81.5 }, bodyFat: FAT }));
  assert.equal(done.move.key, 'cut-done');
  assert.match(done.verdict, /the lean end of your 12 to 14% range\. The cut is over\./);
});
