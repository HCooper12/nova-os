// YOUR PROGRAM (mockup 145): the page's one deterministic read. These pin
// each finding on a fixture shaped like his live data on 22 Dec 2026 (a
// 4-week block in week 10, a five-session rotation on three weekdays, a steps
// goal dated 21 Oct, protein unlogged since 10 Dec), each honest-absent
// state, and the phase table's rule that every line is one of his numbers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { composeProgram, composeAll, placeSessions, ruleOf, deloadTakenIn, phaseKeyOf, adviceFor, nextMonday, programText, goalKeyOf } from '../lib/trainProgram.js';
import { rotationOrder } from '../../src/rotationRule.js';

const TODAY = '2026-12-22'; // a Tuesday
const ex = (id, name) => ({ exerciseId: id, name, targetSets: 3 });
const routines = [
  { id: 'pa', name: 'Push A', rotationRank: 0, exercises: [ex('idb', 'Incline Dumbbell Bench'), ex('clr', 'Cable Lateral Raise'), ex('ce', 'Carter Extension'), ex('x4', 'Pec Deck')] },
  { id: 'pla', name: 'Pull A', rotationRank: 1, exercises: [ex('ic', 'Incline Curl'), ex('wgp', 'Wide-Grip Pulldown')] },
  { id: 'pb', name: 'Push B', rotationRank: 2, exercises: [ex('ibb', 'Incline Barbell Bench'), ex('lr', 'Lateral Raise'), ex('ce', 'Carter Extension')] },
  { id: 'plb', name: 'Pull B', rotationRank: 3, exercises: [ex('wpu', 'Weighted Pull-Up'), ex('tbr', 'T-Bar Row'), ex('sc', 'Spider Curl'), ex('x5', 'Face Pull')] },
  { id: 'la', name: 'Legs A', rotationRank: 4, exercises: [ex('hs', 'Hack Squat'), ex('cr', 'Calf Raise'), ex('le', 'Leg Extension'), ex('x6', 'Leg Curl')] },
  { id: 'old', name: 'Old Full Body', rotation: 'out', exercises: [ex('x7', 'Squat')] },
];
const schedule = { monday: 'active-rest', tuesday: 'active-rest', wednesday: 'active-rest', thursday: null, friday: 'pla', saturday: 'pb', sunday: 'plb' };
const goals = {
  goal: 'Build a V-taper: shoulders, arms and back', daysPerWeek: 4, stepsTarget: 10000, proteinTarget: 166, kcalTarget: 2210,
  goalMuscles: ['Side Delts', 'Rear Delts', 'Lats', 'Upper Back', 'Biceps', 'Triceps'],
  volumeRanges: { 'Side Delts': [12, 20], 'Rear Delts': [12, 20], Lats: [12, 20], 'Upper Back': [12, 20], Biceps: [12, 20], Triceps: [14, 22] },
  volumeRangesSource: { by: 'coach-research', date: '2026-10-31', sources: [] },
  targets: [{ id: 'koari79p', metric: 'Daily steps', value: 10000, unit: 'steps', by: '2026-10-21', note: 'Clear 10,000 steps on 5 of 7 days per week.', setAt: '2026-09-24' }],
};
// 16 Oct start, 4 weeks: on 22 Dec he is in week 10
const block = { phase: 'accumulation', startedAt: '2026-10-16', lengthWeeks: 4, deloadLastWeek: true, week: 10, ended: true, isDeloadWeek: false };
// steps W..M: 4 met, 2 missed; today (Tue) has a partial count
const health = [
  ['2026-12-16', 11200], ['2026-12-17', 10100], ['2026-12-18', 11500], ['2026-12-19', 6200], ['2026-12-20', 2900], ['2026-12-21', 10400], ['2026-12-22', 800],
].map(([date, steps]) => ({ date, steps }));
// protein last logged 10 Dec
const nutrition = [{ date: '2026-12-09', p: 170 }, { date: '2026-12-10', p: 150 }, { date: '2026-12-11', p: null }];
const plateaus = [{ exerciseId: 'ce', name: 'Carter Extension', spanDays: 49, sessions: 6 }];
const stale = [{ kind: 'stale', exerciseId: 'ce', name: 'Carter Extension', alternatives: [{ id: 'oht', name: 'Overhead Cable Extension' }], fix: { action: 'swap', exerciseId: 'ce', replaceWith: 'oht' } }];
const base = {
  today: TODAY, goals, goalMuscles: goals.goalMuscles, block, routines, schedule, sessions: [],
  health, nutrition, proteinTarget: 166, kcalTarget: 2210, weekGroups: {}, plateaus, stale,
  prs: { name: 'Cable Lateral Raise', date: '2026-12-19', weight: 11.25, reps: 10 },
  standingPhase: { current: 'cut' }, weightRate: -0.4,
};

test('the rotation is numbered in his order by the shared rule, each with its days, lifts and first lifts', () => {
  const p = composeProgram(base);
  assert.deepEqual(p.rotation.map((r) => r.name), ['Push A', 'Pull A', 'Push B', 'Pull B', 'Legs A']);
  assert.deepEqual(p.rotation.map((r) => r.daysShort.join()), ['', 'Fri', 'Sat', 'Sun', '']);
  assert.equal(p.rotation[0].liftsLine, 'Incline dumbbell bench, cable lateral raise, carter extension…');
  assert.equal(p.rotation[1].liftsLine, 'Incline curl, wide-grip pulldown');
  assert.equal(p.rotation[0].minutes, 35);
  // the hidden routine is not his program; the client's tiles use the same order
  assert.deepEqual(rotationOrder(routines, schedule).map((x) => x.routine.id), p.rotation.map((r) => r.id));
});

test('frame 1: the card counts and its one line come from the block', () => {
  const p = composeProgram(base);
  assert.deepEqual(p.card.facts.map((f) => `${f.n} ${f.label}`), ['5 sessions', '4 days a week', '10 weeks in']);
  assert.equal(p.card.note, 'Its 4-week block ended 6 weeks ago. Coach has a next one to put to you.');
  assert.equal(p.days.line, 'Your goal says 4 days a week. 3 days hold a session.');
});

test('frame 2: the block that ran past its plan says so, and no deload is claimed without evidence', () => {
  const p = composeProgram(base);
  assert.equal(p.block.weeksPast, 6);
  assert.equal(p.block.line, 'Planned as 4 weeks; you are in week 10 with no deload on record.');
  // sessions in week 4 at full load: no deload taken
  const sessions = [
    { date: '2026-10-20', exercises: [{ exerciseId: 'ibb', sets: [{ weight: 80, reps: 8 }] }] },
    { date: '2026-11-08', exercises: [{ exerciseId: 'ibb', sets: [{ weight: 82.5, reps: 8 }] }] },
  ];
  assert.equal(deloadTakenIn(block, sessions), false);
  const p2 = composeProgram({ ...base, sessions });
  assert.equal(p2.block.line, 'Planned as 4 weeks; you are in week 10 with no deload taken.');
  // a lighter week 4 is a deload, and then there is no overrun finding
  const light = [sessions[0], { date: '2026-11-08', exercises: [{ exerciseId: 'ibb', sets: [{ weight: 60, reps: 8 }] }] }];
  assert.equal(deloadTakenIn(block, light), true);
  assert.ok(!composeProgram({ ...base, sessions: light }).findings.some((f) => f.kind === 'block-overrun'));
});

test('findings: the rotation with no weekday gets weekdays that keep rest between sessions', () => {
  assert.deepEqual(placeSessions(schedule, 2), ['monday', 'wednesday']);
  const { program, findings } = composeAll(base);
  const f = findings.find((x) => x.kind === 'rotation-no-day');
  assert.equal(f.bold, 'Put Push A on Monday and Legs A on Wednesday.');
  assert.equal(f.rest, 'That makes 5 days; drop one if you want your 4.');
  assert.deepEqual(f.proposal.map((c) => [c.route, c.payload.day, c.payload.routineId]), [['schedule-edit', 'monday', 'pa'], ['schedule-edit', 'wednesday', 'la']]);
  assert.equal(program.coach.serif, 'Three sessions a week cannot carry a five-session rotation. Fix the week first, then the block.');
  // no free weekday: the honest move is a conversation
  const full = { monday: 'pla', tuesday: 'pb', wednesday: 'plb', thursday: 'pla', friday: 'pb', saturday: 'plb', sunday: 'pla' };
  const none = composeAll({ ...base, schedule: full }).findings.find((x) => x.kind === 'rotation-no-day');
  assert.equal(none.proposal, null);
});

test('findings: the block overrun proposes a new block next Monday on the training-block route', () => {
  const f = composeAll(base).findings.find((x) => x.kind === 'block-overrun');
  assert.equal(nextMonday(TODAY), '2026-12-28');
  assert.equal(f.bold, 'Start a new 4-week block this Monday,');
  assert.equal(f.rest, 'deload in week 4.');
  assert.deepEqual(f.proposal[0].payload, { phase: 'accumulation', startedAt: '2026-12-28', lengthWeeks: 4, deloadLastWeek: true, note: f.proposal[0].payload.note });
  assert.equal(f.key, 'block-overrun:2026-10-16:4');
});

test('findings: a flat lift in the rotation carries the review lane\'s swap as a routine edit per routine', () => {
  const f = composeAll(base).findings.find((x) => x.kind === 'plateau');
  assert.equal(f.bold, 'Carter Extension has not moved in 49 days.');
  assert.equal(f.rest, 'Swap it, or change its rep range?');
  assert.deepEqual(f.proposal.map((c) => [c.route, c.payload.routineId, c.payload.addExerciseId]), [['routine-edit', 'pa', 'oht'], ['routine-edit', 'pb', 'oht']]);
  // no review-lane fix: the row is a conversation
  assert.equal(composeAll({ ...base, stale: [] }).findings.find((x) => x.kind === 'plateau').proposal, null);
  // a lift outside his rotation is not his program's finding
  assert.ok(!composeAll({ ...base, plateaus: [{ exerciseId: 'x7', name: 'Squat', spanDays: 60 }] }).findings.some((x) => x.kind === 'plateau'));
});

test('frame 4: Coach leads with the week, then the block, then the lift; Yes to all counts changes only', () => {
  const p = composeProgram(base);
  assert.deepEqual(p.coach.rows.map((r) => r.kind), ['rotation-no-day', 'block-overrun', 'plateau']);
  assert.equal(p.coach.withChange, 3);
  // the public rows carry no payload: a tick sends the key, the server files its own finding
  assert.ok(p.coach.rows.every((r) => !('proposal' in r)));
  assert.deepEqual(p.working.map((w) => `${w.bold} ${w.rest}`), ['Cable lateral raise: a best on 19 Dec, 11.3 kg for 10.']);
});

test('findings: a goal past its date asks on its own card, yes redates to the next block end, no removes it', () => {
  const f = composeAll(base).findings.find((x) => x.kind === 'goal-past');
  assert.equal(f.bold, "This goal's date was 21 Oct.");
  assert.equal(f.rest, 'Keep it running through this block?');
  assert.deepEqual(f.proposal[0].payload, { action: 'target-date', targetId: 'koari79p', metric: 'Daily steps', by: '2027-01-25' });
  assert.deepEqual(f.decline[0].payload, { action: 'target-remove', targetId: 'koari79p', metric: 'Daily steps' });
  assert.ok(!composeProgram(base).coach.rows.some((r) => r.kind === 'goal-past'), 'it is not one of Coach\'s rows');
});

test('findings: steps missed by his rule two full weeks running, judged so absent days cannot fake a miss', () => {
  const low = [];
  for (let i = 1; i <= 16; i++) { const d = new Date(2026, 11, 22 - i, 12); low.push({ date: d.toISOString().slice(0, 10), steps: 4000 }); }
  const f = composeAll({ ...base, health: low }).findings.find((x) => x.kind === 'missed-twice');
  assert.equal(f.bold, 'Steps: under your 5 of 7 days, two weeks running.');
  assert.equal(f.proposal, null);
  // the same weeks with no counts at all are not a miss: nothing arrived
  assert.ok(!composeAll({ ...base, health: [] }).findings.some((x) => x.kind === 'missed-twice'));
});

test('findings: a changed goal or phase raises ONE question for the Researcher; the first read is only a baseline', () => {
  assert.ok(!composeAll({ ...base, baseline: null }).findings.some((x) => x.kind === 'goal-changed'));
  const was = goalKeyOf(goals, 'fat-loss');
  assert.ok(!composeAll({ ...base, baseline: { goalKey: was } }).findings.some((x) => x.kind === 'goal-changed'));
  const changed = composeAll({ ...base, standingPhase: { current: 'gain' }, baseline: { goalKey: was } }).findings.filter((x) => x.kind === 'goal-changed');
  assert.equal(changed.length, 1);
  assert.equal(changed[0].proposal[0].kind, 'research');
  assert.match(changed[0].proposal[0].question, /lean bulk/);
});

test('an answered finding stays answered until every change it filed is undone', () => {
  const key = 'block-overrun:2026-10-16:4';
  const decided = { [key]: { yes: true, recordIds: ['r1'] } };
  assert.ok(!composeProgram({ ...base, decided, records: [{ id: 'r1', status: 'filed' }] }).findings.some((f) => f.key === key));
  assert.ok(composeProgram({ ...base, decided, records: [{ id: 'r1', status: 'undone' }] }).findings.some((f) => f.key === key));
  assert.ok(!composeProgram({ ...base, decided: { [key]: { yes: false } } }).findings.some((f) => f.key === key));
});

test('frame 3: steps as days hit by his rule, today as a track, a hole never a zero', () => {
  const s = composeProgram(base).steps;
  assert.equal(ruleOf(goals.targets[0].note).days, 5);
  assert.equal(s.targetWords, '10,000 on 5 of 7 days');
  assert.deepEqual(s.big, { value: 4, of: 'of the last 6 days' });
  assert.deepEqual(s.week.map((d) => d.state), ['met', 'met', 'met', 'missed', 'missed', 'met', 'today']);
  const gap = composeProgram({ ...base, health: health.filter((d) => d.date !== '2026-12-19') }).steps;
  assert.equal(gap.week[3].state, 'absent');
  assert.deepEqual(gap.big, { value: 4, of: 'of the last 5 days' });
  const none = composeProgram({ ...base, goals: { ...goals, stepsTarget: null, targets: [] } }).steps;
  assert.equal(none.target, null, 'no house default is borrowed');
  assert.match(none.absent, /No step target/);
});

test('frame 3: protein says the logging break plainly; sets ring each goal muscle against its range', () => {
  const p = composeProgram(base);
  assert.equal(p.protein.line, 'Not logged since 10 Dec, so there is nothing to judge. It picks up with your next meal.');
  assert.deepEqual(p.sets.muscles.map((m) => `${m.muscle} ${m.sets} ${m.range.join('-')}`), ['Side Delts 0 12-20', 'Rear Delts 0 12-20', 'Lats 0 12-20', 'Upper Back 0 12-20', 'Biceps 0 12-20', 'Triceps 0 14-22']);
  assert.equal(p.sets.caption, "The week is two days old and both were rest. Each ring fills in its muscle's colour as sets land.");
  const some = composeProgram({ ...base, weekGroups: { Triceps: 15, Biceps: 4.5 } }).sets.muscles;
  assert.equal(some.find((m) => m.muscle === 'Triceps').state, 'in');
  assert.equal(some.find((m) => m.muscle === 'Biceps').state, 'short');
  assert.equal(composeProgram({ ...base, proteinTarget: null }).protein.target, null);
  assert.equal(composeProgram({ ...base, goalMuscles: [] }).sets.absent.startsWith('No goal muscles'), true);
});

test('the phase table: every line is one of his numbers, a missing number drops its line, an unknown phase says so', () => {
  assert.equal(phaseKeyOf({ current: 'cut' }, []), 'fat-loss');
  assert.equal(phaseKeyOf({ current: 'maintain' }, ['Biceps']), 'recomposition');
  assert.equal(phaseKeyOf({ current: 'maintain' }, []), 'maintenance');
  assert.equal(phaseKeyOf({ current: 'gain' }, []), 'lean-bulk');
  const a = composeProgram(base).advice;
  assert.equal(a.phaseWords, 'Fat loss');
  assert.deepEqual(a.lines, [
    'Steps: 10,000 on 5 of 7 days; 4 of the last 6 days so far.',
    'Protein: 166 g a day, every day of the deficit.',
    'Calories: 2,210 a day, the deficit. Your weight is moving -0.4 kg a week.',
    'Keep sets on your goal muscles inside range while in a deficit: side delts 12 to 20, rear delts 12 to 20, lats 12 to 20, upper back 12 to 20, biceps 12 to 20, triceps 14 to 22 a week.',
  ]);
  assert.equal(a.source, "From your goals page and Coach's research of 31 Oct.");
  const bulk = composeProgram({ ...base, standingPhase: { current: 'gain' }, kcalTarget: null, weightRate: null }).advice;
  assert.match(bulk.lines[0], /^Progress sets inside range/);
  assert.ok(!bulk.lines.some((l) => l.startsWith('Calories')), 'no calorie target, no calorie line');
  const unknown = adviceFor(null, {});
  assert.deepEqual(unknown.lines, []);
  assert.match(unknown.absent, /phase is unknown/);
  // every number in a line appears in his records
  for (const l of a.lines) for (const n of l.match(/\d[\d,.]*/g) || []) assert.ok(/^(10,000|5|7|4|6|166|2,210|0\.4|12|20|14|22)$/.test(n.replace(/[.,]+$/, '')), `${n} in "${l}" is his`);
});

test('honest absence: no block, no goals page, no routines', () => {
  const p = composeProgram({ ...base, block: null, goals: null, goalMuscles: [], routines: [], schedule: {}, proteinTarget: null, kcalTarget: null, standingPhase: null });
  assert.equal(p.block, null);
  assert.equal(p.goal.absent, 'No goal is set on your goals page.');
  assert.deepEqual(p.rotation, []);
  assert.equal(p.coach.serif, 'Nothing in the program needs changing this week.');
  assert.deepEqual(p.card.facts.map((f) => f.label), ['sessions']);
  assert.match(programText(p), /Block: none set/);
});

test("Coach's prompt block carries the same facts the page draws", () => {
  const t = programText(composeProgram(base));
  assert.match(t, /Rotation \(5, in his order\): 1 Push A \(no weekday/);
  assert.match(t, /Planned as 4 weeks; you are in week 10/);
  assert.match(t, /Put Push A on Monday and Legs A on Wednesday/);
  assert.match(t, /Phase: Fat loss/);
});

test('a block that begins next Monday is ahead of him, never "week 1" already', () => {
  const p = composeProgram({ today: '2026-12-22', block: { phase: 'accumulation', startedAt: '2026-12-28', lengthWeeks: 4, deloadLastWeek: true, week: 1, ended: false } });
  assert.equal(p.block.notStarted, true);
  assert.equal(p.block.line, 'Starts 28 Dec: 4 weeks, deload in week 4.');
  assert.ok(!p.card.facts.some((f) => /week/.test(f.label) && f.label !== 'days a week'));
});
