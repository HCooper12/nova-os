import { test } from 'node:test';
import assert from 'node:assert/strict';
import { beganHere, openWatch } from '../../src/watchStart.js';

const now = 1_000_000_000;
const ws = (o = {}) => ({ startedAt: now - 5, exercises: [], ...o });

test('a workout begun on the phone opens the watch, once', () => {
  assert.equal(beganHere(null, ws(), { now }), true);
  assert.equal(beganHere(ws(), ws({ exercises: [1] }), { now }), false, 'a ticked set is not a start');
  assert.equal(beganHere(ws({ startedAt: 5 }), ws(), { now }), true, 'a new one over an old one is');
});

test('nothing else does: a reload, an edit, one the watch began, an end', () => {
  assert.equal(beganHere(null, ws({ startedAt: now - 60_000 }), { now }), false);
  assert.equal(beganHere(null, ws(), { now, editing: 'abc' }), false);
  assert.equal(beganHere(null, ws({ from: 'watch' }), { now }), false);
  assert.equal(beganHere(ws(), null, { now }), false);
  assert.equal(beganHere(null, { exercises: [] }, { now }), false);
});

test('outside the iPhone app it does nothing, and a refusal is said, never thrown', async () => {
  assert.equal(await openWatch(null), null);
  assert.equal(await openWatch({ isNativePlatform: () => true, Plugins: {} }), null);
  const app = (open) => ({ isNativePlatform: () => true, Plugins: { NovaWatch: { open } } });
  assert.deepEqual(await openWatch(app(async () => {})), { opened: true });
  assert.deepEqual(await openWatch(app(async () => { throw new Error('no watch'); })), { opened: false, why: 'no watch' });
});
