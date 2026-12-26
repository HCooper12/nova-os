// The own-accord routes (routes/ownAccord.js) on a bare express app.
// Every fixture is invented; no model and no calendar is reached.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = await mkdtemp(path.join(tmpdir(), 'nova-own-accord-routes-'));
process.env.NOVA_DATA_DIR = path.join(root, 'data');
process.env.CLAUDE_BIN = path.join(root, 'no-claude-here');

import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

const { ownAccordRouter } = await import('../routes/ownAccord.js');
const { runNoticing } = await import('../lib/noticing.js');

let server;
let base;
test.before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api', ownAccordRouter(path.join(root, 'vault')));
  server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(async () => {
  await new Promise((r) => server.close(r));
  await rm(root, { recursive: true, force: true });
});

test('GET /day-stance answers the stance shape', async () => {
  const r = await fetch(`${base}/day-stance`);
  assert.equal(r.status, 200);
  const s = await r.json();
  assert.match(s.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(typeof s.eased, 'boolean');
  assert.ok(['noticing', 'table', 'empty', 'none'].includes(s.source));
  assert.equal(s.pushedAnyway, false);
});

test('POST /day-stance/push and /day-stance/ease flip the override, with ledger rows', async () => {
  const pushed = await (await fetch(`${base}/day-stance/push`, { method: 'POST' })).json();
  assert.equal(pushed.pushedAnyway, true);
  assert.equal(pushed.eased, false);
  const eased = await (await fetch(`${base}/day-stance/ease`, { method: 'POST' })).json();
  assert.equal(eased.pushedAnyway, false);
  const { rows } = await (await fetch(`${base}/own-accord/ledger?days=30`)).json();
  assert.deepEqual(rows.map((r) => r.gesture), ['pushed-anyway', 'eased-again']);
});

test('GET /own-accord/plan: 400 on a malformed date, { plan: null } when none, the plan when stored', async () => {
  assert.equal((await fetch(`${base}/own-accord/plan?date=tomorrow`)).status, 400);
  assert.equal((await fetch(`${base}/own-accord/plan`)).status, 400);
  assert.deepEqual(await (await fetch(`${base}/own-accord/plan?date=2027-02-10`)).json(), { plan: null });
  const empty = { date: '2027-02-10', builtAt: '2027-02-09T09:00:00.000Z', signals: [], recent: [], ahead: [], sources: {} };
  await runNoticing(path.join(root, 'vault'), '2027-02-10', { now: new Date(2027, 1, 10, 8), deps: { getReading: async () => empty, runModel: async () => { throw new Error('no model in this test'); }, talk: '' } });
  const plan = await (await fetch(`${base}/own-accord/plan?date=2027-02-10`)).json();
  assert.equal(plan.date, '2027-02-10');
  assert.equal(plan.source, 'empty');
});

test('GET /own-accord/ledger takes a bad days value as the default', async () => {
  const r = await fetch(`${base}/own-accord/ledger?days=banana`);
  assert.equal(r.status, 200);
  assert.ok(Array.isArray((await r.json()).rows));
});

test('POST /own-accord/take-down with nothing up changes nothing; the touches switch reads and writes', async () => {
  const r = await (await fetch(`${base}/own-accord/take-down`, { method: 'POST' })).json();
  assert.equal(r.changed, false);
  assert.equal(r.record, null);
  assert.equal(r.dress, null);
  assert.deepEqual(await (await fetch(`${base}/own-accord/touches`)).json(), { talk: true, dress: true, ease: true });
  const put = await fetch(`${base}/own-accord/touches`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dress: false }) });
  assert.deepEqual(await put.json(), { talk: true, dress: false, ease: true });
  const bad = await fetch(`${base}/own-accord/touches`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dress: 'off' }) });
  assert.equal(bad.status, 400);
});
