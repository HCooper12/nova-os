// What the Inbox lets go of (lib/inboxStore.js): the longest-settled first,
// never a record settled a moment ago because it was made long ago.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'nova-retention-'));
process.env.NOVA_DATA_DIR = dir;
const day = (n) => new Date(Date.UTC(2026, 0, 1) + n * 3600e3).toISOString();
const items = Array.from({ length: 1000 }, (_, i) => ({ id: `s${i}`, status: 'filed', createdAt: day(500 + i), filedAt: day(500 + i) }));
// made first of all, settled last of all
items.push({ id: 'old-kept-today', status: 'filed', createdAt: day(1), filedAt: day(9000), undoData: { route: 'coach-learning', line: 'x' } });
items.push({ id: 'old-waiting', status: 'pending', createdAt: day(0) });
writeFileSync(path.join(dir, 'inbox.json'), JSON.stringify({ items }));

test('a note made weeks ago and kept today keeps its Undo; the longest-settled goes', async () => {
  const { createRecord, listRecords, MAX_RESOLVED } = await import('../lib/inboxStore.js');
  await createRecord({ id: 'new', status: 'filed', kind: 'alert', createdAt: day(9001), filedAt: day(9001) });
  const ids = new Set((await listRecords()).map((r) => r.id));
  assert.ok(ids.has('old-kept-today'));
  assert.ok(ids.has('old-waiting'), 'a waiting record is never let go');
  assert.ok(ids.has('new'));
  assert.ok(!ids.has('s0') && !ids.has('s1') && ids.has('s2'));
  assert.equal([...ids].length, MAX_RESOLVED + 1);
});
