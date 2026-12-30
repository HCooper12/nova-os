// WHAT HE WROTE AND HAS NOT SAVED (31 Dec 2026): src/journalDraft.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { saveDrafts, restoreDrafts, holdSending, releaseSending, takeUnsent, SENDING_KEY } from '../../src/journalDraft.js';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const step = { queue: [{ kind: 'deep', tag: 'deep', prompt: 'Demo question?' }, { kind: 'life', tag: 'life', prompt: 'Another?' }], i: 1 };
const DAY = 86400_000;

test('a relaunch brings back the words AND the question they answer, however old', () => {
  const ls = memory();
  saveDrafts({ inboxInput: 'demo capture', journalComposerText: 'Demo draft.', journalStep: step }, 0, ls);
  assert.deepEqual(restoreDrafts({ now: DAY, ls }), { inboxInput: 'demo capture', journalComposerText: 'Demo draft.', journalStep: step });
  assert.deepEqual(restoreDrafts({ now: 60 * DAY, ls }), { journalComposerText: 'Demo draft.', journalStep: step }, 'his journal has no expiry');
  saveDrafts({ inboxInput: '', journalComposerText: '', journalStep: null }, 0, ls);
  assert.deepEqual(restoreDrafts({ ls }), {});
});

test('a draft kept by the version before this one still opens, and a broken step is left out', () => {
  const ls = memory();
  ls.setItem('novaos.drafts', JSON.stringify({ inboxInput: '', journalComposerText: 'Old demo.', savedAt: 1 }));
  assert.deepEqual(restoreDrafts({ ls }), { journalComposerText: 'Old demo.' });
  ls.setItem('novaos.drafts', JSON.stringify({ journalComposerText: 'x', journalStep: { queue: [{}], i: 4 } }));
  assert.deepEqual(restoreDrafts({ ls }), { journalComposerText: 'x' });
  ls.setItem('novaos.drafts', 'not json');
  assert.deepEqual(restoreDrafts({ ls }), {});
});

test('an app closed while Save was on its way sends the entry at the next start, once, under the same key', () => {
  const ls = memory();
  const payload = { text: 'Demo entry on its way.', tag: 'deep', prompt: 'Demo question?', promptFrom: 'deep' };
  assert.equal(holdSending('nova-journal-abcdefgh', payload, ls), true);
  let saved = null;
  const box = takeUnsent([], (l) => { saved = l; }, ls);
  assert.equal(box.length, 1);
  assert.deepEqual([box[0].kind, box[0].key, box[0].status, box[0].payload], ['journal', 'nova-journal-abcdefgh', 'queued', payload]);
  assert.equal(saved, box, 'in the Outbox before it is let go here');
  assert.equal(ls.getItem(SENDING_KEY), null);
  assert.equal(takeUnsent(box, () => assert.fail('nothing new to save'), ls), box);
});

test('one the Outbox already holds is not added twice, and one the Mac has is let go', () => {
  const ls = memory();
  holdSending('nova-journal-abcdefgh', { text: 'Demo.' }, ls);
  const box = [{ key: 'nova-journal-abcdefgh', kind: 'journal' }];
  assert.equal(takeUnsent(box, () => assert.fail('no'), ls), box);
  holdSending('nova-journal-11111111', { text: 'One.' }, ls); holdSending('nova-journal-22222222', { text: 'Two.' }, ls);
  releaseSending('nova-journal-11111111', ls);
  assert.deepEqual(takeUnsent([], () => {}, ls).map((i) => i.payload.text), ['Two.']);
});
