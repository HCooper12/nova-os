// The chest's parts: a reading preference on the inbox rails.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
process.env.NOVA_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'nova-parts-'));

import test from 'node:test';
import assert from 'node:assert/strict';

const { answerParts, partsState } = await import('../lib/muscleParts.js');
const { undoFiling } = await import('../lib/inbox.js');

test('yes writes the store and files a record with undoData', async () => {
  const rec = await answerParts('/nonexistent', { muscle: 'Chest', answer: 'yes' });
  assert.equal(rec.kind, 'muscle-parts');
  assert.equal(rec.status, 'filed');
  assert.equal(rec.text, 'Chest reads in two parts');
  assert.deepEqual(rec.undoData, { kind: 'muscle-parts', muscle: 'Chest', before: null, recordId: rec.id });
  const s = await partsState();
  assert.equal(s.Chest.answer, 'yes');
  assert.equal(s.Chest.recordId, rec.id);
  await undoFiling('/nonexistent', rec.undoData);
  assert.deepEqual(await partsState(), {});
});

test('no then undo goes back to nothing', async () => {
  const rec = await answerParts('/nonexistent', { muscle: 'Chest', answer: 'no' });
  assert.equal(rec.text, 'Chest kept as one part');
  assert.equal((await partsState()).Chest.answer, 'no');
  await undoFiling('/nonexistent', rec.undoData);
  assert.equal((await partsState()).Chest, undefined);
});

test('a second answer undoes to the first', async () => {
  const a = await answerParts('/nonexistent', { muscle: 'Chest', answer: 'yes' });
  const b = await answerParts('/nonexistent', { muscle: 'Chest', answer: 'no' });
  assert.equal(b.undoData.before.recordId, a.id);
  await undoFiling('/nonexistent', b.undoData);
  const s = await partsState();
  assert.equal(s.Chest.answer, 'yes');
  assert.equal(s.Chest.recordId, a.id);
});

test('a muscle other than Chest is refused, and a bad answer too', async () => {
  await assert.rejects(answerParts('/nonexistent', { muscle: 'Biceps', answer: 'yes' }), /Chest/);
  await assert.rejects(answerParts('/nonexistent', { muscle: 'Chest', answer: 'maybe' }), /yes/);
});

test('the route: a muscle or answer the store does not take is a 400 and writes nothing', async () => {
  const { default: express } = await import('express');
  const { workoutsRouter } = await import('../routes/workouts.js');
  const app = express();
  app.use(express.json());
  app.use('/api', workoutsRouter('/nonexistent'));
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const url = `http://127.0.0.1:${server.address().port}/api/train/parts`;
  const post = (body) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  try {
    const before = await partsState();
    const badMuscle = await post({ muscle: 'Quads', answer: 'yes' });
    assert.equal(badMuscle.status, 400);
    assert.match((await badMuscle.json()).error, /Only Chest can be split/);
    const badAnswer = await post({ muscle: 'Chest', answer: 'maybe' });
    assert.equal(badAnswer.status, 400);
    assert.deepEqual(await partsState(), before);
    const ok = await post({ muscle: 'Chest', answer: 'yes' });
    assert.equal(ok.status, 200);
    const out = await ok.json();
    assert.equal(out.parts.Chest.answer, 'yes');
    await undoFiling('/nonexistent', out.record.undoData);
    assert.deepEqual(await partsState(), before);
  } finally { server.close(); }
});

test('undoing an older answer while a newer one stands is refused and changes nothing', async () => {
  const start = (await partsState()).Chest; // what the earlier tests left standing
  const a = await answerParts('/nonexistent', { muscle: 'Chest', answer: 'yes' });
  const b = await answerParts('/nonexistent', { muscle: 'Chest', answer: 'no' });
  // the old undo put back what stood before the yes, and wiped his newer no
  await assert.rejects(undoFiling('/nonexistent', a.undoData), /newer answer/);
  assert.equal((await partsState()).Chest.recordId, b.id);
  // newest first still unwinds the whole way
  await undoFiling('/nonexistent', b.undoData);
  assert.equal((await partsState()).Chest.recordId, a.id);
  await undoFiling('/nonexistent', a.undoData);
  assert.deepEqual((await partsState()).Chest, start);
});
