// SAVE HOW WE DID THIS (lib/playbookKeep.js). The conversation is made up.
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
process.env.NOVA_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'nova-keep-data-'));
process.env.HOME = mkdtempSync(path.join(tmpdir(), 'nova-keep-home-'));

import test from 'node:test';
import assert from 'node:assert/strict';

const { parseKeepHow } = await import('../lib/playbookAsk.js');
const { lastSitting, sittingTranscript, startKeepHow } = await import('../lib/playbookKeep.js');
await import('../lib/verbs.js'); // the registry first: verbJobs reads it back
const { parseJobCommand } = await import('../lib/verbJobs.js');
const { appendTurns } = await import('../lib/conversationLog.js');
const { getRecord } = await import('../lib/inboxStore.js');
const { fileDecision, undoRecord } = await import('../lib/inbox.js');
const { updateRecord } = await import('../lib/inboxStore.js');

const vault = mkdtempSync(path.join(tmpdir(), 'nova-keep-vault-'));
const NOW = new Date(2026, 5, 10, 20, 0, 0);
const ago = (min) => new Date(NOW.getTime() - min * 60_000).toISOString();
const turn = (min, who, text) => ({ id: `t${min}-${who}`, at: ago(min), who, text });

test('his ways of asking for it, and the sentences that are not', () => {
  for (const [t, purpose] of [['Save how we did this', ''], ['Hey Nova, save how we just did that for next time I plan a trip', 'next time I plan a trip'], ['turn this into a playbook', ''], ['Remember the way we worked this out', ''], ['make a playbook from this conversation', '']]) assert.equal(parseKeepHow(t)?.purpose, purpose, t);
  for (const t of ['turn this into a playbook https://youtu.be/abcdefghijk', 'save this', 'remember that I like tea', 'how did we do this week', 'keep it on my list', 'save how much I spent']) assert.equal(parseKeepHow(t), null, t);
  assert.deepEqual(parseJobCommand('save how we did this'), { verb: 'playbook.keep', args: {} });
  assert.equal(parseJobCommand('turn this into a playbook https://youtu.be/abcdefghijk').verb, 'playbook.learn');
});

test('one sitting: back to the first long silence, never past now, without his order to save it', () => {
  const rows = [turn(400, 'you', 'old talk'), turn(200, 'you', 'another day'), turn(30, 'you', 'plan the trip'), turn(29, 'nova', 'Here is a plan.'), turn(10, 'you', 'cost first please'), turn(1, 'you', 'save how we did this')];
  assert.deepEqual(lastSitting(rows, { now: NOW }).map((r) => r.text), ['plan the trip', 'Here is a plan.', 'cost first please']);
  assert.match(sittingTranscript([turn(30, 'you', 'plan the  trip')]), /^\[19:30\] Hayden: plan the trip$/);
});

test('too little said is refused in plain words, and nothing is filed', async () => {
  await assert.rejects(startKeepHow(vault, {}, { now: NOW, skipLaneCheck: true }), /not enough of a conversation/);
});

test('a rule must point at a real moment; the draft waits for his yes and undoes', async () => {
  await appendTurns([turn(30, 'you', 'Plan a weekend trip for two'), turn(29, 'nova', 'Three days, here is the list.'), turn(12, 'you', 'Put the total cost at the top before the list'), turn(11, 'nova', 'Done, cost first.'), turn(1, 'you', 'save how we did this')]);
  let asked = '';
  const model = async (prompt) => {
    asked = readFileSync(prompt.match(/^- (\/.*conversation\.txt)$/m)[1], 'utf8');
    return { topic: 'Plan a trip', summary: 'How he likes a trip laid out.', triggers: ['weekend trip'], agents: ['nova'], method: ['Total the cost', 'List the days'], rules: [
      { text: 'Lead with the total cost, then the days.', kind: 'stated', source: 1, at: '19:48', quote: 'total cost at the top' },
      { text: 'Always book the window seat for him.', kind: 'stated', source: 1, at: '19:48', quote: 'he wants the window seat' },
    ] };
  };
  const out = await startKeepHow(vault, { purpose: 'trips' }, { now: NOW, wait: true, skipLaneCheck: true, runModel: model });
  await out.done;
  const rec = await getRecord(out.id);
  assert.equal(rec.status, 'pending', rec.error);
  assert.doesNotMatch(asked, /save how we did this/);
  assert.equal(rec.decision.payload.playbook.rules.length, 1, 'the invented rule was dropped');
  assert.match(rec.decision.payload.body, /1 dropped by the checks/);
  assert.match(rec.decision.payload.body, /Read 1 conversation/);
  const page = path.join(vault, 'Wiki', 'Playbooks', 'Plan a trip.md');
  assert.equal(existsSync(page), false, 'nothing is written before his yes');
  const { undo } = await fileDecision(vault, rec.decision, {});
  assert.match(readFileSync(page, 'utf8'), /Lead with the total cost/);
  await updateRecord(rec.id, { status: 'filed', undoData: undo });
  await undoRecord(vault, rec.id);
  assert.equal(existsSync(page), false);
});

test('nothing worth keeping says so and files nothing to decide', async () => {
  const out = await startKeepHow(vault, {}, { now: NOW, wait: true, skipLaneCheck: true, runModel: async () => ({ topic: '', rules: [] }) });
  await out.done;
  const rec = await getRecord(out.id);
  assert.equal(rec.status, 'error');
  assert.match(rec.error, /nothing in that conversation would help a second time/);
});
