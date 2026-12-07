// "I'LL REMIND YOU NEXT TIME YOU'RE AT THE MAC" (lib/sharingNudge.js, mockup 134).
// NOVA_DATA_DIR is set BEFORE any import.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dataDir = await mkdtemp(path.join(tmpdir(), 'nova-sharing-nudge-'));
process.env.NOVA_DATA_DIR = dataDir;

import test from 'node:test';
import assert from 'node:assert/strict';

const N = await import('../lib/sharingNudge.js');
const T0 = Date.parse('2026-12-08T09:00:00Z');
const atMac = { sharing: 'off', locked: false, idleSeconds: 12 };
const reset = () => rm(path.join(dataDir, 'portal'), { recursive: true, force: true });

test('shouldNudge: wanted, off, unlocked and touched within the minute; nothing else', () => {
  const s = { wantedAt: new Date(T0).toISOString() };
  assert.equal(N.shouldNudge(s, atMac, T0 + 60_000), true);
  assert.equal(N.shouldNudge({}, atMac, T0), false, 'never wanted');
  assert.equal(N.shouldNudge(s, { ...atMac, sharing: 'on' }, T0), false, 'already on');
  assert.equal(N.shouldNudge(s, { ...atMac, locked: true }, T0), false, 'locked: not at it');
  assert.equal(N.shouldNudge(s, { ...atMac, locked: null }, T0), false, 'unknown is not at it');
  assert.equal(N.shouldNudge(s, { ...atMac, idleSeconds: 600 }, T0), false, 'away from the keys');
  assert.equal(N.shouldNudge(s, atMac, T0 + N.WANT_FOR_MS + 1), false, 'a want three days old has passed');
  assert.equal(N.shouldNudge({ ...s, remindedAt: new Date(T0 + 1000).toISOString() }, atMac, T0 + 5000), false, 'this want was answered');
  assert.equal(N.shouldNudge({ wantedAt: new Date(T0 + 9000).toISOString(), remindedAt: new Date(T0 + 1000).toISOString() }, atMac, T0 + 10_000), true, 'a new want after the reminder');
});

test('nudgeTick: one alert for one want, in the alert anatomy', async () => {
  await reset();
  await N.noteWanted({ now: T0 });
  const raised = [];
  const raiseAlert = async (a) => { raised.push(a); return { id: 'a1' }; };
  assert.equal(await N.nudgeTick({ status: { ...atMac, locked: true }, raiseAlert, now: T0 + 1000 }), false);
  assert.equal(await N.nudgeTick({ status: atMac, raiseAlert, now: T0 + 2000 }), true);
  assert.equal(await N.nudgeTick({ status: atMac, raiseAlert, now: T0 + 3000 }), false, 'once per want');
  assert.equal(raised.length, 1);
  assert.equal(raised[0].label, 'YOUR MAC');
  assert.ok(raised[0].what.length <= 90, 'WHAT is one sentence of at most 90');
  assert.equal(raised[0].what, N.NUDGE_WHAT);
});
