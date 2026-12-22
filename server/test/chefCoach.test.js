// CHEF AND COACH AS ONE (22 Dec 2026): the talk between them (lib/chefCoach.js)
// and Chef's own voice (lib/chefAsk.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.NOVA_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'nova-chefcoach-'));
const { readingOf, changesBetween, answerTo, checkIn, readTalk, talkContext, noteChange, worthALook } = await import('../lib/chefCoach.js');
const { composeOnePlan } = await import('../lib/onePlan.js');
const { runChefAsk, buildChefPrompt } = await import('../lib/chefAsk.js');
const { AGENTS, runConsults, parseConsult } = await import('../lib/consult.js');

const m = (kcal, p) => ({ kcal, p, c: 0, f: 0 });
const dish = (id, name, macros, focus = false) => ({ id, name, macros, focus });
const rotation = (over = {}) => ({
  order: ['preworkout', 'breakfast', 'lunch', 'dinner', 'extra-3'],
  labels: { preworkout: 'Pre-workout', breakfast: 'Meal 1', lunch: 'Meal 2', dinner: 'Meal 3', 'extra-3': 'Post-workout' },
  options: {
    preworkout: [dish('rice', 'Rice cakes', m(150, 2), true)],
    breakfast: [dish('omelette', 'Omelette', m(637, 69), true)],
    lunch: [dish('kibble', 'Boy-kibble', m(1003, 80), true), dish('burger', 'Works Burger', m(552, 66))],
    dinner: [],
    'extra-3': [dish('smoothie', 'Smoothie', m(445, 40), true)],
    ...over,
  },
});
const schedule = { tuesday: 'a', wednesday: 'b', monday: 'active-rest' };
const routines = (setsA = 16) => [
  { id: 'a', name: 'Push A', exercises: [{ exerciseId: 'x', name: 'x', targetSets: setsA }] },
  { id: 'b', name: 'Pull A', exercises: [{ exerciseId: 'y', name: 'y', targetSets: 16 }] },
];
const foodDays = Array.from({ length: 9 }, (_, i) => ({ date: `2026-12-0${i + 1}`, entries: [{ source: 'scan', macros: m(700, 40) }] }));
const plan = (over = {}) => composeOnePlan({ today: '2026-12-22', phase: 'cut', targets: { kcal: 2200, protein: 165 }, deficit: 500, schedule, routines: routines(), sessions: [], rotation: rotation(), foodDays, ...over });

test('each side’s change is said by whoever owns it, and nothing is said when nothing moved', () => {
  const a = readingOf(plan());
  assert.deepEqual(changesBetween(a, readingOf(plan())), []);
  assert.deepEqual(changesBetween(null, a), [], 'the first reading has nothing to compare with');
  const week = changesBetween(a, readingOf(plan({ schedule: { ...schedule, thursday: 'a' } })));
  assert.deepEqual(week, [{ by: 'coach', kind: 'week', said: 'Thursday is Push A now, it was rest.' }]);
  assert.deepEqual(changesBetween(a, readingOf(plan({ routines: routines(20) }))), [{ by: 'coach', kind: 'sets', said: 'Push A is 20 sets now, it was 16.' }]);
  const meal = changesBetween(a, readingOf(plan({ rotation: rotation({ lunch: [dish('kibble', 'Boy-kibble', m(1003, 80)), dish('burger', 'Works Burger', m(552, 66), true)] }) })));
  assert.deepEqual(meal, [{ by: 'chef', kind: 'meals', said: 'Meal 2 is Works Burger now, it was Boy-kibble.' }]);
  assert.deepEqual(changesBetween(a, readingOf(plan({ targets: { kcal: 2100, protein: 160 } }))), [{ by: 'both', kind: 'targets', said: 'The target is 2,100 kcal and 160 g now, it was 2,200 and 165.' }]);
  const block = changesBetween(a, readingOf(plan({ block: { phase: 'accumulation', week: 1, lengthWeeks: 4, startedAt: '2026-12-28' } })));
  assert.deepEqual(block.map((c) => c.said), ['A new 4-week accumulation block, from 28 Dec.']);
  const done = changesBetween(a, readingOf(plan({ sessions: [{ id: 's9', date: '2026-12-22', routineId: 'a', routineName: 'Push A', finishedAt: '2026-12-22T02:00:00Z', exercises: [{ sets: [1, 2] }] }] })));
  assert.deepEqual(done.map((c) => c.said), ['Push A is done, 2 sets.']);
  // an older session filed late is not today's news
  assert.deepEqual(changesBetween(readingOf(plan({ sessions: [{ id: 's9', date: '2026-12-22', routineName: 'Push A', finishedAt: '2026-12-22T02:00:00Z', exercises: [] }] })), readingOf(plan({ sessions: [{ id: 's1', date: '2026-12-15', routineName: 'Pull A', finishedAt: '2026-12-22T09:00:00Z', exercises: [] }] }))).filter((c) => c.kind === 'session'), []);
});

test('Chef answers a training change with the food side, once, and stops when the plate does not change', () => {
  const was = readingOf(plan());
  const same = answerTo({ by: 'coach', kind: 'sets' }, plan({ routines: routines(20) }), { was, now: readingOf(plan({ routines: routines(20) })) });
  assert.equal(same.by, 'chef');
  assert.match(same.text, /Nothing on your plate changes for it\. As before, a training day runs/);
  assert.doesNotMatch(same.text, /To fit/, 'the fix is said when it becomes needed, not after every edit');
  // it was fine and now it is not: the fix is said
  const okRot = rotation({ lunch: [dish('burger', 'Works Burger', m(620, 66), true), dish('kibble', 'Boy-kibble', m(1003, 80))], 'extra-3': [] });
  const fine = plan({ rotation: okRot });
  assert.deepEqual([fine.shapes.training.verdict.state, fine.shapes.rest.verdict.state], ['fits', 'fits']);
  const broke = plan({ rotation: okRot, targets: { kcal: 1500, protein: 165 } });
  assert.match(answerTo({ by: 'both', kind: 'targets' }, broke, { was: readingOf(fine), now: readingOf(broke) }).text, /with dinner counted\./);
  assert.equal(answerTo({ by: 'coach', kind: 'sets' }, fine, { was: readingOf(fine), now: readingOf(fine) }).text, 'Your meals do not need to change for it.');
  // a deload: food holds, in a cut or not
  assert.match(answerTo({ by: 'coach', kind: 'deload' }, plan(), {}).text, /nothing comes off your plate/);
  // more training days: the workout meals follow
  const more = plan({ schedule: { ...schedule, thursday: 'a' } });
  assert.match(answerTo({ by: 'coach', kind: 'week' }, more, { was, now: readingOf(more) }).text, /^3 training days a week now, and Pre-workout and Post-workout follow them\./);
});

test('Coach answers a meal change with what it does to the training', () => {
  assert.match(answerTo({ by: 'chef', kind: 'meals' }, plan(), {}).text, /^Protein is covered on training days, 231 g\. It runs 735 kcal over, which slows the cut\.$/);
  const thin = plan({ rotation: rotation({ breakfast: [dish('toast', 'Toast', m(400, 10), true)], lunch: [dish('soup', 'Soup', m(500, 20), true)] }) });
  assert.match(answerTo({ by: 'chef', kind: 'meals' }, thin, {}).text, /short of 165 g on a training day\. In a deficit that is muscle at risk\./);
  assert.match(answerTo({ by: 'chef', kind: 'meals' }, plan({ rotation: rotation({ breakfast: [] }) }), {}).text, /I can't tell whether that covers your sessions: Meal 1 and Meal 3 have nothing planned\./);
});

test('after a session Chef says what is left and what is next, not a fact about the week', () => {
  const p = plan({ live: { kcal: 787, p: 71 } });
  const a = answerTo({ by: 'coach', kind: 'session' }, p, { eatenIds: ['omelette', 'rice'], fridge: { kibble: { count: 3 } } });
  assert.match(a.text, /^Left today: 94 g protein and 1,413 kcal\. Next in the plan: Boy-kibble/);
});

test('a check-in writes one exchange per change, keeps the reading, and says nothing the second time', async () => {
  const run = (p) => checkIn('/v', { deps: { load: async () => ({ ...p, failed: [], fridge: {} }), eatenIds: [] } });
  assert.deepEqual(await run(plan()), [], 'the first reading is only a reading');
  const rows = await run(plan({ schedule: { ...schedule, thursday: 'a' } }));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].from, 'coach');
  assert.equal(rows[0].by, 'chef');
  assert.deepEqual(await run(plan({ schedule: { ...schedule, thursday: 'a' } })), []);
  assert.equal((await readTalk()).exchanges.length, 1);
  const text = await talkContext();
  assert.match(text, /Coach: Thursday is Push A now, it was rest\. Chef: 3 training days/);
  assert.equal(await talkContext({ now: Date.now() + 5 * 86_400_000 }), null, 'last week’s talk is not lately');
});

test('a table that could not be read is not evidence that anything changed', async () => {
  const before = await readTalk();
  const rows = await checkIn('/v', { deps: { load: async () => ({ ...plan({ schedule: {} }), failed: ['rotation'] }) } });
  assert.deepEqual(rows, []);
  assert.deepEqual(await readTalk(), before, 'an iCloud refusal must never read as "every session is gone"');
});

test('any change worth a look causes one read, a burst causes one read, and a to-do causes none', async () => {
  assert.equal(worthALook('todos'), false);
  assert.equal(worthALook('write', ['journal', 'notes']), false);
  assert.equal(worthALook('write', ['foodLog', 'nutritionWeek']), false, 'one more food entry changes no plan');
  assert.equal(worthALook('write', ['rotation', 'fuelCross']), true);
  assert.equal(worthALook('write', null), true, 'an untagged write could be anything');
  assert.equal(worthALook('inbox', null), true, 'an approved card may have moved either side');
  assert.equal(worthALook('health', ['healthData', 'streaks']), true);
  let reads = 0;
  const run = async () => { reads += 1; return []; };
  for (let i = 0; i < 6; i++) noteChange('/v', 'write', ['workoutRoutines'], { settleMs: 15, run });
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(reads, 1);
  assert.equal(noteChange('/v', 'todos', ['todos'], { settleMs: 5, run }), false);
});

test('Chef can be asked by anyone, can ask anyone, and never whoever is waiting on him', async () => {
  assert.equal(AGENTS.chef.canConsult, true);
  assert.equal(parseConsult('CONSULT {"asks":[{"agent":"chef","question":"what should he cook on Sunday?"}]}', { from: 'coach' }).asks[0].label, 'Chef');
  const prompts = [];
  const replies = ['CONSULT {"asks":[{"agent":"coach","question":"Is Thursday heavy?"}]}', 'Cook the boy-kibble on Sunday; it covers Monday to Saturday.\nPROPOSE {"action":"meal"}'];
  const out = await runChefAsk('/v', 'What should he cook on Sunday?', {
    from: 'nova', question: 'plan my cooking', chain: ['nova'], context: 'ONE PLAN …',
    ask: async (_, o) => { prompts.push(o); return replies.shift(); },
    deps: { coach: async () => ({ text: 'Thursday is a normal Push B.' }) },
  }).catch((e) => { throw e; });
  assert.equal(prompts.length, 2);
  assert.match(prompts[0].prompt, /ONE PLAN …/);
  assert.match(prompts[0].prompt, /Nova is waiting on your answer/);
  assert.match(prompts[1].prompt, /FROM THE COACH[\s\S]*Thursday is a normal Push B/);
  assert.equal(prompts[1].resume, true);
  assert.doesNotMatch(out.text, /PROPOSE/, 'he files nothing: whoever asked does');
  assert.equal(out.consult[0].agent, 'coach');
  // through the rail, as Coach asks him
  const [r] = await runConsults('/v', [{ agent: 'chef', question: 'q', label: 'Chef' }], { from: 'coach', deps: { chef: async () => ({ text: 'Works Burger.' }) } });
  assert.equal(r.ok, true);
});

test('Chef’s prompt: one team with Coach, no adding up, the same target every day, and no timing lectures', () => {
  const p = buildChefPrompt({ question: 'q', context: 'c' });
  for (const re of [/one coaching team/, /NEVER ADD UP/, /SAME EVERY DAY/, /do not coach him on timing/, /WITH COACH, NEVER AGAINST/, /You cannot write anything/]) assert.match(p, re);
  assert.doesNotMatch(p, /undefined/);
});

test('a new weigh-in is news to both of them; the same reading pushed twice is not', () => {
  const at = (kg, on, over = {}) => plan({ weight: { kg, on, perWeekKg: -0.5, weighIns: 5 }, finish: { pct: 14, kg: 83.7, toGoKg: 3.9, weeks: 8, reached: false, low: 4, high: 12, ratePerWeek: 0.5, measured: true, from: kg }, ...over });
  const was = readingOf(at(88, '2026-12-18'));
  const now = at(87.6, '2026-12-23');
  const news = changesBetween(was, readingOf(now));
  assert.deepEqual(news, [{ by: 'coach', kind: 'weigh-in', said: 'You weighed 87.6 kg, 0.4 kg down on 18 Dec.' }]);
  assert.deepEqual(answerTo(news[0], now, { was }), { by: 'chef', text: '0.5 kg a week down across 5 weigh-ins. About 3.9 kg to go. Your meals stay as they are.' });
  assert.deepEqual(changesBetween(was, readingOf(at(88, '2026-12-18'))), []);
  assert.deepEqual(changesBetween(was, readingOf(at(87.7, '2026-12-16'))), [], 'a late push of an older day');
  // one heavy morning never changes a meal
  const up = at(88.7, '2026-12-23');
  assert.match(answerTo(changesBetween(was, readingOf(up))[0], up, { was }).text, /Your meals stay as they are/);
  assert.match(answerTo({ by: 'coach', kind: 'weigh-in' }, plan({ weight: { kg: 87.6, on: '2026-12-23', perWeekKg: null, weighIns: 1 } }), {}).text, /2 more and I can say how fast/);
  // the finish line reached: look before the food goes up
  const done = at(83.5, '2026-12-23', { finish: { pct: 14, kg: 83.7, toGoKg: 0, weeks: 0, reached: true, ratePerWeek: 0.5, measured: true, from: 83.5 } });
  assert.match(answerTo({ by: 'coach', kind: 'weigh-in' }, done, {}).text, /look at your photo band again before I raise your food/);
});
