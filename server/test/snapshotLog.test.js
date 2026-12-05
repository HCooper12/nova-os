// EVERY SNAPSHOT THE PHONE ASKS FOR (5 Dec 2026, src/snapshotLog.js). Two
// spoken turns on 4 Dec ran beside whole snapshots while the receipt said no
// sync ran. The log records each request at the two places the client asks,
// and the turn's receipt takes the ones that started between the ask and the
// first sound.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createSnapshotLog, snapshotFields, SNAP_TRIGGERS, SNAP_LIST_MAX } from '../../src/snapshotLog.js';
import { turnRecord, SNAP_TRIGGERS as SERVER_TRIGGERS } from '../lib/voiceTurns.js';

const clock = (t0 = 1_000_000) => { let t = t0; const f = () => t; f.at = (v) => { t = v; }; return f; };

test('only the requests that started between the ask and the first sound are counted', () => {
  const now = clock();
  const log = createSnapshotLog({ now });
  now.at(1_000_000); log.begin('timer', true)();            // before the ask: not this turn's
  now.at(1_005_000); const a = log.begin('resume', true);   // 120 ms after the ask
  now.at(1_005_900); a();                                   // ran 900 ms
  now.at(1_006_500); const b = log.begin('event', false);   // targeted, 1.5 s after
  now.at(1_006_700); b();
  now.at(1_011_000); log.begin('timer', true)();            // after the first sound
  const f = snapshotFields(log, 1_004_880, 1_010_000);
  assert.equal(f.snapN, 2);
  assert.equal(f.snapFullN, 1);
  assert.equal(f.snapMaxMs, 900);
  assert.equal(f.snapSumMs, 1100);
  assert.deepEqual(f.snaps, [
    { trigger: 'resume', full: true, startMs: 120, ms: 900 },
    { trigger: 'event', full: false, startMs: 1620, ms: 200 },
  ]);
});

test('one still on the wire is read as long as it has run, and marked open', () => {
  const now = clock();
  const log = createSnapshotLog({ now });
  now.at(2_000_100); log.begin('owed', true);
  now.at(2_004_100);
  const f = snapshotFields(log, 2_000_000, 2_004_100);
  assert.equal(f.snaps[0].ms, 4000);
  assert.equal(f.snaps[0].open, true);
});

test('finishing twice changes nothing; an unknown trigger is "other"; none is a finding, not silence', () => {
  const now = clock(5_000);
  const log = createSnapshotLog({ now });
  const done = log.begin('somethingNew', true);
  now.at(5_300); done(); now.at(9_000); done();
  assert.equal(log.within(0, 99_999)[0].ms, 300);
  assert.equal(log.within(0, 99_999)[0].trigger, 'other');
  const quiet = snapshotFields(createSnapshotLog({ now }), 0, 100);
  assert.deepEqual(quiet, { snapN: 0, snapFullN: 0 });
  assert.deepEqual(snapshotFields(null, 0, 1), {});
  assert.deepEqual(snapshotFields(log, NaN, 1), {});
});

test('the receipt itemises eight and counts them all; the log keeps the last 32', () => {
  const now = clock(0);
  const log = createSnapshotLog({ now });
  for (let i = 0; i < 40; i += 1) { now.at(i * 10); log.begin('event', false)(); }
  assert.equal(log.size(), 32);
  const f = snapshotFields(log, 0, 1000);
  assert.equal(f.snapN, 32);
  assert.equal(f.snaps.length, SNAP_LIST_MAX);
});

test('the client and the server agree on the trigger words', () => {
  assert.deepEqual([...SERVER_TRIGGERS].sort(), [...SNAP_TRIGGERS].sort());
});

test('the server keeps counts and closed words, bounded, and drops the rest', () => {
  const rec = turnRecord({
    surface: 'ask', snapN: 2, snapFullN: 1, snapMaxMs: 6950.4, snapSumMs: 7100,
    snaps: [
      { trigger: 'resume', full: true, startMs: 120, ms: 6950.4 },
      { trigger: '/api/snapshot?only=secret', full: 'yes', startMs: 1500, ms: 150, open: true },
      { trigger: 'timer', full: false, startMs: -1, ms: 5 },
      'not a row',
    ],
  });
  assert.equal(rec.snapN, 2);
  assert.equal(rec.snapMaxMs, 6950);
  assert.deepEqual(rec.snaps, [
    { trigger: 'resume', full: true, startMs: 120, ms: 6950 },
    { trigger: 'other', full: false, startMs: 1500, ms: 150, open: true },
  ]);
  assert.equal(turnRecord({ surface: 'ask', snapN: 0, snapFullN: 0 }).snapN, 0);
  const bad = turnRecord({ surface: 'ask', snapN: -3, snapFullN: 1.5, snapMaxMs: 'x', snaps: 'resume' });
  for (const k of ['snapN', 'snapFullN', 'snapMaxMs', 'snaps']) assert.ok(!(k in bad), k);
  const many = turnRecord({ surface: 'ask', snaps: Array.from({ length: 30 }, () => ({ trigger: 'event', full: false, startMs: 1, ms: 1 })) });
  assert.equal(many.snaps.length, 8);
});

test('App asks for a snapshot in exactly two places, and both are on the log', () => {
  const app = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'App.jsx'), 'utf8');
  const asks = app.match(/api\.snapshot\(/g) || [];
  assert.equal(asks.length, 2, 'a third place that asks for a snapshot needs the log too');
  assert.match(app, /this\.snapLog\?\.begin\(trigger, false\)/);
  assert.match(app, /this\.snapLog\?\.begin\(trigger, true\)/);
});
