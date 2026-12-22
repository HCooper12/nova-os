// YOUR PROGRAM's tick and cross ride the inbox rails (mockup 145): a tick
// files the change the SERVER computed for that key and leaves Undo; the
// goal-past cross files a removal; any other cross is a declined card.
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
process.env.NOVA_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'nova-program-data-'));

import test from 'node:test';
import assert from 'node:assert/strict';
const { decideFinding, readProgramState } = await import('../lib/trainProgram.js');
const { getFitnessGoals } = await import('../lib/fitnessGoals.js');
const { listRecords } = await import('../lib/inboxStore.js');
const { undoRecord } = await import('../lib/inbox.js');

function vaultWithGoals() {
  const vault = mkdtempSync(path.join(tmpdir(), 'nova-program-vault-'));
  mkdirSync(path.join(vault, 'Wiki/Health'), { recursive: true });
  writeFileSync(path.join(vault, 'Wiki/Health/Fitness Goals.md'), `---
type: fitness-goals
goal: 'Build a V-taper: shoulders, arms and back'
daysPerWeek: 4
stepsTarget: 10000
targets:
  - id: koari79p
    metric: Daily steps
    value: 10000
    unit: steps
    by: '2026-10-21'
    note: Clear 10,000 steps on 5 of 7 days per week.
    setAt: '2026-09-24'
---
# Fitness Goals
`);
  return vault;
}
const now = new Date(2026, 11, 22, 10);
// readers handed in so no live record is touched; goals come from the temp vault
const inputs = { exercises: async () => [], routines: async () => ({ routines: [], schedule: {} }), sessions: async () => [], block: async () => null, health: async () => [], nutrition: async () => [], todayLive: async () => null, profile: async () => null, recipesProfile: async () => null, tunes: async () => [] };

test('a tick on a goal past its date keeps it with the next block end, and Undo puts the old date back', async () => {
  const vault = vaultWithGoals();
  const out = await decideFinding(vault, { key: 'goal-past:koari79p:2026-10-21', yes: true }, { now, inputs });
  assert.equal(out.filed.length, 1);
  assert.equal((await getFitnessGoals(vault)).targets[0].by, '2027-01-25');
  const rec = (await listRecords()).find((r) => r.id === out.filed[0].id);
  assert.equal(rec.status, 'filed');
  assert.equal(rec.decision.route, 'goal-target');
  assert.ok(rec.undoData);
  assert.deepEqual((await readProgramState()).decided['goal-past:koari79p:2026-10-21'].recordIds, [rec.id]);
  await undoRecord(vault, rec.id);
  assert.equal((await getFitnessGoals(vault)).targets[0].by, '2026-10-21');
});

test('a cross on a goal past its date removes it, on the rails, and Undo restores it', async () => {
  const vault = vaultWithGoals();
  const out = await decideFinding(vault, { key: 'goal-past:koari79p:2026-10-21', yes: false }, { now, inputs });
  assert.deepEqual((await getFitnessGoals(vault)).targets, []);
  await undoRecord(vault, out.filed[0].id);
  assert.equal((await getFitnessGoals(vault)).targets[0].id, 'koari79p');
});

test('a key the server does not compute is refused, so a client cannot file its own payload', async () => {
  const vault = vaultWithGoals();
  await assert.rejects(() => decideFinding(vault, { key: 'block-overrun:made-up', yes: true }, { now, inputs }), /no longer on the page/);
});

test('a cross on a Coach change files it as declined with its reason', async () => {
  const vault = vaultWithGoals();
  const block = async () => ({ phase: 'accumulation', startedAt: '2026-10-16', lengthWeeks: 4, deloadLastWeek: true, week: 10, ended: true });
  await decideFinding(vault, { key: 'block-overrun:2026-10-16:4', yes: false }, { now, inputs: { ...inputs, block } });
  const declined = (await listRecords()).filter((r) => r.programFinding === 'block-overrun:2026-10-16:4');
  assert.equal(declined.length, 1);
  assert.equal(declined[0].status, 'discarded');
  assert.equal(declined[0].declineReason, 'Declined on Your program');
});
