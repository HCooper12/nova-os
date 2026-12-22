// ONE FINISH, ONE SESSION (16 Oct 2026). His Pull on 14 Oct was filed twice,
// 3.6 s apart (03:10:19 and 03:10:22 UTC), each POST carrying a fresh
// randomUUID clientKey, so the server's clientKey de-duplication never saw a
// repeat. The key now belongs to the session (routine + startedAt), and a
// synchronous flag stops a same-frame second tap. Source contract, because the
// finish path lives in App.jsx.
import test from 'node:test';
import assert from 'node:assert/strict';
import { finishOf } from '../../src/sessionBuild.js';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../../src/App.jsx', import.meta.url), 'utf8');
const finish = app.slice(app.indexOf('  finishWorkoutSession() {'), app.indexOf('  finishWorkoutSession() {') + 9000);

test("the finish's clientKey is the session's, never a fresh random per tap", () => {
  // the rule lives in src/sessionBuild.js since 23 Dec 2026, shared with the watch
  assert.match(finish, /= finishOf\(session/);
  const s = { routineId: 'r1', startedAt: 42, exercises: [] };
  assert.equal(finishOf(s).payload.clientKey, 'session-r1-42');
  assert.equal(finishOf(s).payload.clientKey, finishOf({ ...s }).payload.clientKey, 'two taps, or two devices, one key');
  assert.equal(finishOf({ ...s, clientKey: 'mine' }).payload.clientKey, 'mine');
});

test('a second finish of the same session is refused before any re-render', () => {
  assert.match(finish, /if \(this\.finishingSessionAt === session\.startedAt\) return;/);
  assert.match(finish, /this\.finishingSessionAt = session\.startedAt;/);
  assert.match(finish, /finally\(\(\) => \{ this\.finishingSessionAt = null;/);
});
