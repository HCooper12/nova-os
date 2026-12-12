// When each muscle last did hard work (lib/lastWorked.js).
process.env.TZ = 'Australia/Sydney';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
process.env.NOVA_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'nova-lastworked-'));

import test from 'node:test';
import assert from 'node:assert/strict';

const { lastWorked, agoOf } = await import('../lib/lastWorked.js');

const EX = [
  { id: 'bench', name: 'Bench', muscleGroup: 'Chest', secondary: ['Front Delts', 'Triceps'] },
  { id: 'lateral', name: 'Lateral', muscleGroup: 'Side Delts', secondary: [] },
  { id: 'row', name: 'Row', muscleGroup: 'Lats', secondary: ['Upper Back', 'Biceps'] },
  { id: 'squat', name: 'Squat', muscleGroup: 'Quads', secondary: ['Glutes'] },
  { id: 'hang', name: 'Hang', muscleGroup: 'Grip', secondary: [] },
  { id: 'mystery', name: 'Mystery', muscleGroup: 'Abs', audit: 'pending' },
];
const set = { weight: 50, reps: 8 };
const ses = (date, at, name, ids, sets = [set]) => ({ date, finishedAt: at, routineName: name, exercises: ids.map((id) => ({ exerciseId: id, name: id, sets })) });
const NOW = new Date('2026-12-12T08:05:00+11:00');
const S = [
  ses('2026-12-11', '2026-12-11T11:48:00+11:00', 'Push B', ['bench', 'lateral']),
  ses('2026-12-10', '2026-12-10T11:26:00+11:00', 'Pull A', ['row']),
  ses('2026-11-11', '2026-11-11T10:00:00+11:00', 'Legs A', ['squat', 'hang']),
  ses('2026-07-17', '2026-07-17T10:00:00+10:00', 'Push B', ['mystery'], [{ weight: 0, reps: 0 }]),
];

test('ago wording is pinned', () => {
  assert.equal(agoOf('2026-12-11T11:48:00+11:00', NOW).text, '20 h');
  assert.equal(agoOf('2026-12-10T11:26:00+11:00', NOW).text, '45 h');
  assert.equal(agoOf('2026-11-11T10:00:00+11:00', NOW).text, '31 days');
  assert.equal(agoOf('2026-10-14T10:00:00+11:00', NOW).text, '8 weeks');
  assert.equal(agoOf('2026-12-10T08:05:00+11:00', NOW).text, '2 days');
  assert.deepEqual(agoOf('2026-11-11T10:00:00+11:00', NOW).unit, 'days');
  // days are the calendar's, as the date beside them says: a Wednesday 06:00
  // session read on Saturday at 22:00 is 88 hours old, "4 days" by the clock
  const satNight = new Date('2026-12-12T22:00:00+11:00');
  assert.equal(agoOf('2026-12-09T06:00:00+11:00', satNight).text, '3 days');
  assert.equal(agoOf('2026-12-10T23:30:00+11:00', satNight).text, '47 h', 'under two days still counts hours');
});

test('each muscle once, newest session wins, in body order', () => {
  const r = lastWorked({ sessions: S, exercises: EX, now: NOW });
  assert.deepEqual(r.groups.map((g) => g.date), ['2026-12-11', '2026-12-10', '2026-11-11']);
  assert.deepEqual(r.groups[0].muscles, ['Chest', 'Front Delts', 'Side Delts', 'Triceps']);
  assert.deepEqual(r.groups[1].muscles, ['Lats', 'Upper Back', 'Biceps']);
  assert.deepEqual(r.groups[2].muscles, ['Quads', 'Glutes']); // Grip is not volume
  assert.equal(r.groups[0].far, false);
  assert.equal(r.groups[2].far, true);
  assert.equal(r.groups[0].routine, 'Push B');
  assert.equal(r.asOf, NOW.toISOString());
});

test('an older session only supplies muscles not seen since', () => {
  const r = lastWorked({ sessions: [...S, ses('2026-10-14', '2026-10-14T10:00:00+11:00', 'Pull', ['row'])], exercises: [...EX, { id: 'row', name: 'Row', muscleGroup: 'Lats', secondary: ['Upper Back', 'Biceps'] }], now: NOW });
  assert.equal(r.groups.length, 3); // all of Pull's muscles were already placed
});

test('never: nothing credited, unaudited and no-working-set sessions do not count', () => {
  const r = lastWorked({ sessions: S, exercises: EX, now: NOW });
  assert.equal(r.never.since, '2026-07-17');
  assert.ok(r.never.muscles.includes('Abs'));
  assert.ok(!r.never.muscles.includes('Chest'));
  assert.ok(!r.never.muscles.includes('Grip'));
});

test('legs: only when 14+ days old and no leg routine is scheduled; since comes from plan history', () => {
  const legRoutine = { id: 'L', name: 'Legs A', exercises: [{ exerciseId: 'squat' }] };
  const pushRoutine = { id: 'P', name: 'Push', exercises: [{ exerciseId: 'bench' }] };
  const withLegs = { routines: [legRoutine, pushRoutine], schedule: { monday: 'L', tuesday: 'P' } };
  const noLegs = { routines: [legRoutine, pushRoutine], schedule: { tuesday: 'P' } };
  const versions = [
    { at: '2026-10-01T00:00:00Z', plan: withLegs },
    { at: '2026-11-25T23:38:00Z', plan: withLegs },
    { at: '2026-11-29T00:26:00Z', plan: noLegs },
  ];
  const r = lastWorked({ sessions: S, exercises: EX, now: NOW, planVersions: versions, currentPlan: noLegs });
  assert.deepEqual(r.legs, { lastOn: '2026-11-11', routine: 'Legs A', outOfWeekSince: '2026-11-29' });
  assert.equal(lastWorked({ sessions: S, exercises: EX, now: NOW, planVersions: versions, currentPlan: withLegs }).legs, null);
  assert.equal(lastWorked({ sessions: S, exercises: EX, now: new Date('2026-11-20T00:00:00+11:00'), planVersions: versions, currentPlan: noLegs }).legs, null);
  assert.equal(lastWorked({ sessions: S, exercises: EX, now: NOW, planVersions: [{ at: '2026-10-01T00:00:00Z', plan: noLegs }], currentPlan: noLegs }).legs.outOfWeekSince, null);
});
