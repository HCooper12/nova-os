// WHERE THE ONE PLAN IS SPOKEN (22 Dec 2026): the morning line, the word at the
// rack, and what Coach is told on every turn. Each case is a way a true
// sentence turns into noise, or a hole in the data into "all clear".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.NOVA_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'nova-chefrails-'));
const { moveLine, debriefFacts, MOVE_AGAIN_DAYS } = await import('../lib/coachCadence.js');
const { splitLiveLine, liveDelta, _resetLiveMemory } = await import('../lib/coachTurn.js');
const { composeOnePlan, onePlanText, onePlanShort, todayLine } = await import('../lib/onePlan.js');
const { buildCoachPrompt } = await import('../lib/claudeCode.js');

const move = (over = {}) => ({ failed: [], move: { key: 'plan-over', lead: 'chef', bold: 'Your meals add up to more than your target.', chef: 'Make Meal 2 Works Burger.', coach: 'Sessions stay as they are.', ...over } });
const DAY = 86_400_000;

test('the morning says the one change the day it becomes true, then leaves him alone for a week', async () => {
  const t0 = Date.parse('2026-12-23T21:00:00Z');
  assert.equal(await moveLine(move(), { now: t0 }), 'Your meals add up to more than your target. Chef: Make Meal 2 Works Burger.');
  assert.equal(await moveLine(move(), { now: t0 + DAY }), null, 'the same sentence every morning is how a true thing gets ignored');
  assert.equal(await moveLine(move({ key: 'steps-short:2026-12-14', lead: 'coach', bold: 'Steps came up short.' }), { now: t0 + DAY }), 'Steps came up short. Coach: Sessions stay as they are.', 'a different change is news');
  assert.match(await moveLine(move(), { now: t0 + 2 * DAY }), /^Your meals/, 'and so is the first one coming back');
  assert.match(await moveLine(move(), { now: t0 + (2 + MOVE_AGAIN_DAYS) * DAY }), /^Your meals/, 'still true a week later: said again');
  assert.equal(await moveLine({ failed: [], move: null }), null);
  assert.match(await moveLine({ ...move(), failed: ['food log'] }), /could not check the plan today: food log could not be read/, 'silence would read as all clear');
});

const session = { id: 's1', date: '2026-12-22', routineId: 'a', routineName: 'Push A', exercises: [{ name: 'Bench', sets: [{ weight: 80, reps: 8 }] }] };
const m = (kcal, p) => ({ kcal, p, c: 0, f: 0 });
const plan = (over = {}) => composeOnePlan({
  today: '2026-12-22', phase: 'cut', targets: { kcal: 2200, protein: 165 },
  schedule: { tuesday: 'a' }, routines: [{ id: 'a', name: 'Push A', exercises: [] }],
  rotation: { order: ['breakfast', 'lunch'], labels: { breakfast: 'Meal 1', lunch: 'Meal 2' }, options: { breakfast: [{ id: 'o', name: 'Omelette', macros: m(637, 69), focus: true }], lunch: [{ id: 'b', name: 'Works Burger', macros: m(552, 66), focus: true }] } },
  ...over,
});
const deps = { sessions: [session], recentDays: [], carryovers: [], lastDebrief: null };

test('the word at the rack carries Chef’s half, for the day it happened and no other', async () => {
  const { facts } = await debriefFacts('/nonexistent-vault', session, { ...deps, plan: { ...plan({ live: m(637, 69) }), fridge: { b: { count: 4 } } }, eatenIds: ['o'] });
  const line = facts.find((f) => /^From Chef/.test(f));
  assert.match(line, /Left today: 96 g protein and 1,563 kcal\. Next in the plan: Works Burger, 66 g and 552 kcal, 4 in the fridge\./);
  // a session filed late is not about today's food
  const late = await debriefFacts('/nonexistent-vault', { ...session, date: '2026-12-20' }, { ...deps, sessions: [{ ...session, date: '2026-12-20' }], plan: plan(), eatenIds: [] });
  assert.ok(!late.facts.some((f) => /^From Chef/.test(f)));
  const none = await debriefFacts('/nonexistent-vault', session, { ...deps, plan: null });
  assert.ok(!none.facts.some((f) => /^From Chef/.test(f)));
});

test('on a resumed turn a meal moves one line, never the whole plan', () => {
  _resetLiveMemory();
  const line = (live) => [`LIVE UPDATE (recomputed this turn): today is Tue; today's training and food: ${todayLine(plan({ live })).replace(/;/g, ',').replace(/\.$/, '')}.`, onePlanText(plan({ live }), { today: false })].join('\n');
  const first = line(m(637, 69));
  assert.equal(liveDelta('s', first), first, 'the first turn gets everything');
  const second = liveDelta('s', line(m(1189, 135)));
  assert.match(second, /changed since your last turn[\s\S]*Logged 1,189 kcal and 135 g/);
  assert.doesNotMatch(second, /ONE PLAN/, 'the plan did not change, so it is not sent again');
  assert.ok(splitLiveLine(first).bits.length === 2, 'today’s line stays one fact');
});

test('what Nova is handed is a few lines, with the figures and who to ask', () => {
  const s = onePlanShort(plan());
  assert.ok(s.length < 900, `${s.length}`);
  assert.match(s, /Consult the Coach or Chef/);
  assert.doesNotMatch(s, /undefined|NaN|[—–]/);
});

test('Coach is told he can change a meal, that Chef is his other half, and to bring one change', () => {
  const p = buildCoachPrompt({ question: 'q', context: 'c' });
  assert.match(p, /PROPOSE \{"action":"meal","slot":"Meal 2","to":"Works Burger"/);
  assert.match(p, /YOU AND CHEF ARE ONE COACHING TEAM/);
  assert.match(p, /Bring ONE change at a time/);
  assert.match(p, /"chef" \(Chef\)/, 'and he can ask him');
});
