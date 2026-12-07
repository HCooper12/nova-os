// NO AUTOMATIC BRIEF ON HIS PHONE (his instruction, 8 Dec 2026: "stop the
// automatic brief when I open Nova on my phone"). The morning brief is the one
// thing that used to start by itself on open (App.maybeMorningBrief: it
// navigated to Voice and ran runShow('morning', { auto: true })). On the phone
// it must return before any of that; the Mac keeps it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../../src/App.jsx', import.meta.url), 'utf8');

test('the morning brief returns on the phone before it can navigate or speak', () => {
  const start = app.indexOf('  maybeMorningBrief() {');
  assert.ok(start > 0, 'maybeMorningBrief exists');
  const body = app.slice(start, app.indexOf('\n  }\n', start));
  const gate = body.indexOf('if (!isMacDevice()) return;');
  assert.ok(gate > 0, 'the phone gate is in maybeMorningBrief');
  for (const later of ["this.navigate('voice')", "this.runShow('morning', { auto: true })", 'this.morningT = setTimeout']) {
    const at = body.indexOf(later);
    assert.ok(at > gate, `${later} comes after the phone gate`);
  }
});

test('nothing else starts the morning brief by itself', () => {
  const autos = app.match(/runShow\('morning', \{ auto: true \}\)/g) || [];
  assert.equal(autos.length, 1, 'one automatic start, inside maybeMorningBrief');
});
