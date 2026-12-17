// WHAT MOVES EACH LIFT UP (mockup 140): the words and marks for one lift's
// reach, one view model for the routine row, the lift sheet and the live card
// in both idioms. The numbers are the server's (progressionReach.test.js);
// these check the wording against the approved frames and the states the
// frames did not draw.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const { reachFor, reachRuleFor } = await import('../../src/reachView.js');

// his incline bench on 16 Dec, as the server answers it
const HIS = { top: 12, sets: [9, 9], weight: 65, to: 67.5, step: 2.5, need: 2, done: 0, effort: 9, left: 2, leastLeft: null, lastDate: '2026-12-11', lastEffort: [8.5, 9] };
const RULE = { sessions: 2, effort: 9, left: 2, stepKg: 2.5 };

test('the approved frames, word for word', () => {
  const x = reachFor(HIS);
  assert.deepEqual(x.bars, [{ n: 9, of: 12 }, { n: 9, of: 12 }]);
  assert.equal(x.to, '67.5');
  assert.deepEqual(x.dots, { on: 0, of: 2 });
  // the sheet (frame 2)
  assert.equal(x.sheet.to, '67.5');
  assert.deepEqual(x.sheet.sets.map((s) => `${s.label} ${s.from} → ${s.of}`), ['Set 1 9 → 12', 'Set 2 9 → 12']);
  assert.equal(x.sheet.sessions, 'Two sessions running at 65 kg. None yet.');
  assert.equal(`At ${x.sheet.effort}${x.sheet.gate} ${x.sheet.last}`, 'At effort 9 or easier on the hardest set, or with 2 reps left. Last time, 11 Dec: effort 8.5 and 9.');
  assert.equal(x.sheet.label, 'To move up to 67.5 kilograms: set 1, 9 of 12 last time; set 2, 9 of 12. Two sessions running, at 65 kilograms, effort 9 or easier');
  // the live card (frame 3)
  assert.equal(`To move up ${x.live.reps} ${x.live.times} → ${x.live.to}`, 'To move up 12, 12 twice → 67.5 kg');
  // the rule row (frame 1)
  const r = reachRuleFor(RULE, [HIS]);
  assert.equal(`${r.lead}${r.rest}`, '12 on every set, two sessions running, at effort 9 or easier, moves a lift up 2.5 kg. Each bar is a set from last time.');
});

test('one session in: the first dot fills, the live card asks once more', () => {
  const x = reachFor({ ...HIS, sets: [12, 12], done: 1, lastDate: '2026-12-18' });
  assert.deepEqual(x.dots, { on: 1, of: 2 });
  assert.equal(x.sheet.sessions, 'Two sessions running at 65 kg. One so far, 18 Dec.');
  assert.equal(x.live.times, 'once more');
  assert.ok(x.sheet.sets.every((s) => s.met), 'a set already at the top shows its reps, no arrow');
});

test('earned: both dots, no line in the live card (the session starts at the new weight)', () => {
  const x = reachFor({ ...HIS, sets: [12, 12], done: 2 });
  assert.deepEqual(x.dots, { on: 2, of: 2 });
  assert.equal(x.sheet.sessions, 'Two sessions running at 65 kg. Both done: next time starts at 67.5 kg.');
  assert.equal(x.live, null);
});

test('more reps than the top fill the bar and no more; a set not logged is empty', () => {
  const x = reachFor({ ...HIS, sets: [14, 0] });
  assert.deepEqual(x.bars, [{ n: 12, of: 12 }, { n: 0, of: 12 }]);
  assert.equal(x.sheet.sets[1].from, '—');
});

test('no effort logged says so; three sets list in order', () => {
  assert.equal(reachFor({ ...HIS, lastEffort: [null, null] }).sheet.last, 'Last time, 11 Dec: no effort logged.');
  assert.equal(reachFor({ ...HIS, sets: [8, 7, 6], lastEffort: [9, 9, 8.5] }).sheet.last, 'Last time, 11 Dec: effort 9, 9 and 8.5.');
});

test('an autoregulated lift: one session, effort 8, a rep left', () => {
  const x = reachFor({ ...HIS, need: 1, effort: 8, left: null, leastLeft: 1 });
  assert.deepEqual(x.dots, { on: 0, of: 1 });
  assert.equal(x.sheet.sessions, 'One session at 65 kg. Not yet.');
  assert.equal(`At ${x.sheet.effort}${x.sheet.gate}`, 'At effort 8 or easier on the hardest set, with at least a rep left.');
  assert.equal(x.live.times, 'once');
});

test('a held lift shows why in place of the line', () => {
  assert.equal(reachFor({ held: { by: 'asked', note: 'shoulder niggle', date: '2026-12-01' }, weight: 65 }).held.line, 'Held at 65 kg: you asked Coach to hold it');
  const form = reachFor({ held: { by: 'form', note: 'form broke down', date: '2026-12-11' }, weight: 65 });
  assert.equal(form.held.line, 'Held at 65 kg: your note, 11 Dec');
  assert.equal(form.held.note, 'form broke down');
  assert.equal(reachFor({ held: { by: 'pain', note: null, date: '2026-12-11' }, weight: 65 }).held.line, 'Held at 65 kg: pain you logged, 11 Dec');
});

test('nothing to say draws nothing; the rule needs a lift with a line', () => {
  assert.equal(reachFor(null), null);
  assert.equal(reachFor({ sets: [], to: 1 }), null);
  assert.equal(reachRuleFor(RULE, [null, { held: { by: 'asked' } }]), null);
  assert.equal(reachRuleFor(null, [HIS]), null);
  // lifts with different tops: the rule names the top of the range
  assert.match(reachRuleFor(RULE, [HIS, { ...HIS, top: 15 }]).lead, /^The top of the range on every set, two sessions running,$/);
});

test('every surface draws it: the row, the rule, the sheet, the live card, both idioms', async () => {
  const src = (f) => readFile(new URL(`../../src/${f}`, import.meta.url), 'utf8');
  const ts = await src('screens/TrainSummary.jsx');
  assert.match(ts, /<ReachLine x=\{r\.reach\}/);
  assert.match(ts, /\{d\.rule && <ReachRule rule=\{d\.rule\} \/>\}/);
  assert.match(ts, /\{r\.reach && <ReachGoal g=\{r\.reach\}/);
  assert.match(await src('screens/SessionSummary.jsx'), /className="nv-ss-reach"/);
  const cup = await src('screens/Workouts.jsx');
  assert.match(cup, /<ReachLine x=\{e\.reach\}/);
  assert.match(cup, /e\.reachLive &&/);
});
