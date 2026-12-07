// HOLD A MAKE-UP (his ask, 8 Dec 2026): hold a make-up in Train's week to
// move it to another day or remove it, with no new section. The rules
// (src/makeupMenu.js) and the wiring no screenshot would catch.
process.env.TZ = 'Australia/Sydney';

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const M = await import('../../src/makeupMenu.js');
const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

const MON = new Date(2026, 11, 8, 9, 0); // Tuesday 8 Dec 2026
const pushA = { id: 'a1', forDate: '2026-12-01', sourceRoutineName: 'Push A', sourceRoutineId: 'r-pa', exercises: [{ name: 'Bench' }, { name: 'Dips' }] };

test('the days on offer: today and the next six, never its own date', () => {
  const days = M.moveDays({ ...pushA, forDate: '2026-12-10' }, [], MON);
  assert.deepEqual(days.map((d) => d.at), ['2026-12-08', '2026-12-09', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14']);
  assert.deepEqual(days.map((d) => d.word), ['today', 'tomorrow', 'Friday', 'Saturday', 'Sunday', 'Monday']);
  assert.equal(M.moveDays(pushA, [], MON).length, 7, 'an overdue one can go to any of the seven');
});

test('a day already holding this routine\'s make-up is not offered (Undo could not split a merge)', () => {
  const other = { id: 'a2', forDate: '2026-12-09', sourceRoutineName: 'Push A', sourceRoutineId: 'r-pa', exercises: [] };
  const pullOnWed = { id: 'b1', forDate: '2026-12-10', sourceRoutineName: 'Pull A', exercises: [] };
  const at = M.moveDays(pushA, [pushA, other, pullOnWed], MON).map((d) => d.at);
  assert.ok(!at.includes('2026-12-09'), 'Tuesday holds Push A already');
  assert.ok(at.includes('2026-12-10'), 'another routine on Wednesday is no reason');
  assert.equal(M.sameRoutine({ sourceRoutineName: 'push a' }, { sourceRoutineName: 'Push A' }), true, 'by name when an id is missing');
});

test('a make-up DAY moved beside a workout joins it; a plain one stays plain', () => {
  assert.equal(M.demotesOn({ plannedAs: 'day' }, { workout: true }), true);
  assert.equal(M.demotesOn({ plannedAs: 'day' }, { workout: false }), false);
  assert.equal(M.demotesOn({}, { workout: true }), false);
});

test('Undo restates the make-up exactly as the store holds it', () => {
  assert.deepEqual(M.makeupBody(pushA), { forDate: '2026-12-01', sourceRoutineName: 'Push A', exercises: pushA.exercises, sourceRoutineId: 'r-pa' });
  assert.deepEqual(M.makeupBody({ ...pushA, sourceRoutineId: null, plannedAs: 'day', sourceDate: '2026-11-30' }),
    { forDate: '2026-12-01', sourceRoutineName: 'Push A', exercises: pushA.exercises, plannedAs: 'day', sourceDate: '2026-11-30' });
  assert.equal(M.makeupTitle(pushA), 'PUSH A MAKE-UP · 2 LIFTS');
});

test('the wiring: every make-up line in the week is held, and the hold swallows its click', () => {
  const vals = read('src/vals/valsTrainSummary.js');
  assert.match(vals, /mk: true,[^\n]*hold: \(pt\) => app\.openMakeupMenu\(c, pt\)/, 'a make-up beside a workout');
  assert.match(vals, /hold: x\.makeup \?/, 'a make-up day');
  const screen = read('src/screens/TrainSummary.jsx');
  assert.match(screen, /function RowLine\(\{ r \}\) \{\n {2}const \{ style: holdStyle, \.\.\.hold \} = useLongPress\(r\.hold \|\| null\);/);
  assert.match(screen, /<RowLine key=\{r\.key\} r=\{r\} \/>/);
  // the house primitive stops the trailing click in the capture phase, so the
  // day sheet under the line never opens on a hold
  assert.match(read('src/longPress.js'), /onClickCapture: \(e\) => \{\n\s+\/\/[^\n]*\n\s+if \(s\.fired\) \{ s\.fired = false; e\.preventDefault\(\); e\.stopPropagation\(\); \}/);
  const app = read('src/App.jsx');
  for (const m of ['openMakeupMenu(c, { x = 0, y = 0 } = {}) {', 'moveMakeup(c, forDate, word) {', 'removeMakeup(c) {']) assert.ok(app.includes(m), m);
  assert.match(app, /title: `Removed \$\{name\}`,\n\s+undo: \(\) => api\.addCarryover\(conn, makeupBody\(c\)\)/, 'a remove has its Undo');
});
