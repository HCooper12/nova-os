// THE OLD FOLLOW-UP CARDS (mockup 124). Pending leader-followup records from
// before the redesign asked him to answer in the Leader, which has no answer
// place now. At boot they are set down once, by Nova, with the reason on the
// record; nothing else in the Inbox is touched. Temp data dir BEFORE any
// import; every word is invented.
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dataDir = await mkdtemp(path.join(tmpdir(), 'nova-followup-retire-'));
process.env.NOVA_DATA_DIR = dataDir;

import test from 'node:test';
import assert from 'node:assert/strict';

const { retireLeaderFollowups, FOLLOWUP_RETIRED_REASON } = await import('../lib/inbox.js');
const { createRecord, getRecord } = await import('../lib/inboxStore.js');

test.after(async () => { await rm(dataDir, { recursive: true, force: true }); });

test('pending follow-ups are set down once with the reason; every other record is left as it was', async () => {
  const at = '2026-11-20T08:00:00.000Z';
  await createRecord({ id: 'fu1', kind: 'leader-followup', status: 'pending', createdAt: at, text: 'Where does the invented rota stand?', source: 'nova', mode: 'draft', decision: { route: 'journal', confidence: 'high', title: 'Leader', payload: { text: 'Invented.' } } });
  await createRecord({ id: 'fu2', kind: 'leader-followup', status: 'pending', createdAt: at, text: 'Has the invented plan changed?', source: 'nova', mode: 'draft' });
  await createRecord({ id: 'fu3', kind: 'leader-followup', status: 'filed', createdAt: at, filedAt: at, text: 'An invented filed one.', source: 'nova', mode: 'draft' });
  await createRecord({ id: 'other', kind: 'read-next', status: 'pending', createdAt: at, text: 'An invented read.', source: 'librarian', mode: 'draft' });

  const first = await retireLeaderFollowups({ now: new Date('2026-12-06T22:00:00.000Z') });
  assert.equal(first.retired, 2);
  for (const id of ['fu1', 'fu2']) {
    const r = await getRecord(id);
    assert.equal(r.status, 'discarded');
    assert.equal(r.expired, true, 'set down by Nova, not declined by him');
    assert.equal(r.declineReason, FOLLOWUP_RETIRED_REASON);
    assert.equal(r.discardedAt, '2026-12-06T22:00:00.000Z');
  }
  assert.equal((await getRecord('fu3')).status, 'filed');
  assert.equal((await getRecord('other')).status, 'pending');

  const again = await retireLeaderFollowups();
  assert.equal(again.retired, 0, 'idempotent: a second boot finds none');
  assert.equal((await getRecord('fu1')).discardedAt, '2026-12-06T22:00:00.000Z');
});

test('the server runs it at start', async () => {
  const src = await readFile(path.join(import.meta.dirname, '..', 'index.js'), 'utf8');
  assert.match(src, /retireLeaderFollowups\(\)/);
});
