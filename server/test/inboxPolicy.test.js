// WHAT THE INBOX IS FOR (his instruction, 22 Dec 2026; lib/inboxPolicy.js).
// Pins: a Coach learning is kept at once through fileDecision with its undo,
// shows on What Nova believes, and Undo takes it back; a failed filing waits
// pending with its error; a tier-later alert is a notice and still counts in
// alertStats; no model-choice card is filed and the lane runs on its keep
// option; follow-ups and training checks expire on time and not before,
// writing nothing; the sweep on a fixture shaped like his measured Inbox does
// 42 keep / 30 notice / 12 default / 9 expire, leaves the rest, and a second
// run does nothing.
//
// NOVA_DATA_DIR is set BEFORE any import (the 30-fake-greetings lesson).
import { mkdtemp, mkdir, rm, readFile, readdir } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dataDir = await mkdtemp(path.join(tmpdir(), 'nova-inboxpolicy-data-'));
const vault = await mkdtemp(path.join(tmpdir(), 'nova-inboxpolicy-vault-'));
process.env.NOVA_DATA_DIR = dataDir;
process.env.NOVA_VAULT_GRACE_MS = '0';

import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

const here = path.dirname(fileURLToPath(import.meta.url));
const P = await import('../lib/inboxPolicy.js');
const { createCoachEditRecord } = await import('../lib/coach.js');
const { undoRecord, expireStaleDrafts } = await import('../lib/inbox.js');
const { createRecord, getRecord, listRecords, updateRecord } = await import('../lib/inboxStore.js');
const { PLAYBOOK_REL } = await import('../lib/coachKnowledge.js');
const { loadBeliefs } = await import('../lib/beliefs.js');
const A = await import('../lib/alerts.js');
const { runScheduledLane } = await import('../lib/modelChoice.js');
const { inboxRouter } = await import('../routes/inbox.js');

await mkdir(path.join(vault, 'Wiki/Health'), { recursive: true });

test.after(async () => {
  A._setAlertDepsForTests(null);
  await new Promise((r) => setTimeout(r, 100));
  await rm(dataDir, { recursive: true, force: true });
  await rm(vault, { recursive: true, force: true });
});

// every record this file made goes off pending before the next test's counts
async function clearPending() {
  for (const r of await listRecords()) if (r.status === 'pending') await updateRecord(r.id, { status: 'discarded', expired: true });
}
const page = () => readFile(path.join(vault, PLAYBOOK_REL), 'utf8');
const learnRecord = (id, insight, extra = {}) => ({
  id, kind: 'coach', text: `Coach: remember ${insight}`, source: 'nova', mode: 'draft', status: 'pending',
  createdAt: new Date().toISOString(),
  decision: { route: 'coach-learning', confidence: 'high', title: `Coach: remember ${insight}`, reason: 'nightly reflection', payload: { action: 'learn', insight, kind: 'works', reason: '' } },
  ...extra,
});

test('a Coach learning is kept at creation: filed, auto, with undoData; What Nova believes shows it; Undo takes it back', async () => {
  const insight = 'He keeps his form best when rest periods run near three minutes';
  const rec = await createCoachEditRecord(vault, { question: 'how did that go', proposal: { action: 'learn', insight, kind: 'works', reason: 'seen across four sessions' } });
  assert.equal(rec.status, 'filed', 'never pending: he is not asked');
  assert.equal(rec.auto, true);
  assert.equal(rec.decision.route, 'coach-learning');
  assert.ok(rec.undoData?.line, 'the undo carries the exact line, as his yes would');
  assert.equal(rec.undoData.route, 'coach-learning');
  assert.match(rec.destination, /What Works For Hayden/);
  assert.ok((await page()).includes(insight));

  const beliefs = await loadBeliefs(vault);
  const all = beliefs.groups.flatMap((g) => g.items);
  assert.ok(all.some((b) => b.text.includes('rest periods run near three minutes') && b.canCross), 'the kept learning is on What Nova believes, where he can correct it');

  const undone = await undoRecord(vault, rec.id);
  assert.equal(undone.status, 'undone');
  assert.equal((await page()).includes(insight), false, 'Undo removes exactly that line');
});

test('a learning the page already holds is not written twice and never waits on him', async () => {
  const insight = 'He responds to slower eccentrics on the pressing work';
  const first = await P.createKeptLearning(vault, learnRecord('known001', insight));
  assert.equal(first.status, 'filed');
  const second = await P.createKeptLearning(vault, learnRecord('known002', insight));
  assert.equal(second.status, 'discarded');
  assert.equal(second.expired, true);
  assert.equal(second.declineReason, P.KNOWN_REASON);
  assert.equal((await page()).split(insight).length - 1, 1, 'one line, not two');
});

test('a learning whose filing fails stays pending with its error, never dropped', async () => {
  const boom = async () => { throw new Error('the vault page could not be written'); };
  const rec = await P.createKeptLearning(vault, learnRecord('fail0001', 'He trains harder after a full rest day than after cardio'), { file: boom });
  assert.equal(rec.status, 'pending');
  assert.match(rec.error, /could not be written/);
  assert.equal(rec.undoData, undefined);
  assert.ok(await getRecord('fail0001'), 'the record exists');
  await clearPending();
});

test('a tier-later alert is a notice, never pending, and still counts in alertStats (raised, not acted)', async () => {
  A._setAlertDepsForTests({ push: async () => ({ sent: 0 }), broadcast: async () => {}, gate: async () => true, verbIds: async () => [] });
  const out = await A.raiseAlert({ tier: 'later', label: 'health', what: 'HRV is down 13% on your baseline', where: 'this morning', source: 'from Apple Health', kind: 'hrv-low' });
  const rec = await getRecord(out.recordId);
  assert.equal(rec.kind, 'alert');
  assert.equal(rec.status, 'filed');
  assert.equal(rec.auto, true);
  assert.equal(rec.notice, true);
  assert.equal(rec.undoData, undefined, 'nothing was written, so nothing to undo');
  assert.equal((await listRecords()).filter((r) => r.status === 'pending').length, 0);
  const stats = A.alertStats();
  assert.equal(stats['hrv-low'].raised, 1, 'the scout still sees it raised');
  assert.equal(stats['hrv-low'].acted, 0, 'a notice is not his tap');
  assert.equal(stats['hrv-low'].tier, 'later');
});

test('no model-choice card is filed: a weekly lane runs on its keep option (no per-run model)', async () => {
  const calls = [];
  for (const lane of ['pattern-scout', 'distill']) {
    await runScheduledLane(vault, lane, { run: async (v, opts) => { calls.push({ lane, v, opts }); return { ok: true }; } });
  }
  assert.equal(calls.length, 2);
  for (const c of calls) assert.equal(c.opts.model, undefined, 'undefined is the keep option: the board model for the lane');
  assert.equal((await listRecords()).some((r) => r.kind === 'model-choice'), false);
  await assert.rejects(() => runScheduledLane(vault, 'researcher', { run: async () => {} }), /unknown scheduled gate lane/);
  for (const f of ['patternScout.js', 'distill.js']) {
    const src = readFileSync(path.join(here, '..', 'lib', f), 'utf8');
    assert.doesNotMatch(src, /raiseWeeklyModelChoice\(/, `${f} no longer files the question`);
    assert.match(src, /runScheduledLane\(/);
  }
});

test('a calendar follow-up expires 48 hours after it was asked, not before, and writes nothing', async () => {
  const made = new Date('2026-12-10T09:00:00.000Z');
  await createRecord({ id: 'fu000001', kind: 'followup', source: 'calendar', text: 'Did “Tank Wash” happen?', mode: 'draft', status: 'pending', createdAt: made.toISOString(),
    decision: { route: 'journal', confidence: 'high', title: '✓ Tank Wash', reason: '', payload: { text: '✓ Tank Wash — done.', category: 'system', author: 'nova', label: 'Calendar follow-up' } } });
  const before = await readdir(vault, { recursive: true });
  await expireStaleDrafts({ now: new Date(made.getTime() + 47.9 * 3600e3) });
  assert.equal((await getRecord('fu000001')).status, 'pending', 'not before 48 hours');
  await expireStaleDrafts({ now: new Date(made.getTime() + 48 * 3600e3) });
  const r = await getRecord('fu000001');
  assert.equal(r.status, 'discarded');
  assert.equal(r.expired, true, 'a marked expiry, never his no');
  assert.equal(r.declineReason, 'not answered in 48 hours');
  assert.equal(r.undoData, undefined);
  assert.deepEqual((await readdir(vault, { recursive: true })).sort(), before.sort(), 'nothing written to the vault');
});

test('a training check expires at the end of the day after the session, not before', async () => {
  await createRecord({ id: 'tc000001', kind: 'training-check', source: 'nova', text: 'Did Pull B happen today?', mode: 'draft', status: 'pending',
    createdAt: new Date(2026, 11, 14, 19, 30).toISOString(),
    decision: { route: 'journal', confidence: 'high', title: 'Did Pull B happen today?', reason: '', payload: { text: 'Training reconciled 2026-12-14: completed Pull B.', plannedName: 'Pull B', date: '2026-12-14' } } });
  await expireStaleDrafts({ now: new Date(2026, 11, 15, 23, 59, 59) });
  assert.equal((await getRecord('tc000001')).status, 'pending', 'still his on the day after');
  await expireStaleDrafts({ now: new Date(2026, 11, 16, 0, 0, 0) });
  const r = await getRecord('tc000001');
  assert.equal(r.status, 'discarded');
  assert.equal(r.expired, true);
  assert.equal(r.declineReason, P.TRAINING_CHECK_EXPIRED_REASON);
  const { classifyReason } = await import('../lib/trainingCheck.js');
  assert.equal(classifyReason(r.declineReason), null, 'the reason is never read as "didn\'t happen" or "tonight"');
});

// his Inbox on 22 Dec 2026, by shape
async function seedMeasuredInbox() {
  const old = new Date(Date.now() - 10 * 86400e3).toISOString();
  const fresh = new Date().toISOString();
  const add = (r) => createRecord({ mode: 'draft', status: 'pending', createdAt: fresh, ...r });
  for (let i = 0; i < 42; i++) await add(learnRecord(`lrn${String(i).padStart(5, '0')}`, `He responds well to variation code k${i}x in his week`, { createdAt: old }));
  for (let i = 0; i < 30; i++) await add({ id: `alr${String(i).padStart(5, '0')}`, kind: 'alert', source: 'alert', mode: 'review-all', text: `HRV is down ${i}% on your baseline`, createdAt: old, alertId: `a${i}`, alert: { label: 'HEALTH', what: 'HRV is down', kind: 'hrv-low' } });
  for (let i = 0; i < 12; i++) await add({ id: `mch${String(i).padStart(5, '0')}`, kind: 'model-choice', source: 'model-choice', text: 'Model choice', createdAt: old, decision: { route: 'model-choice', confidence: 'n/a', title: "Pick a model — this week's pattern scout", payload: { lane: 'pattern-scout', keepLabel: 'Sonnet 5.5' } } });
  for (let i = 0; i < 7; i++) await add({ id: `fup${String(i).padStart(5, '0')}`, kind: 'followup', source: 'calendar', text: 'Did “Tank Wash” happen?', createdAt: old, decision: { route: 'journal', confidence: 'high', title: '✓ Tank Wash', payload: { text: '✓ Tank Wash — done.' } } });
  for (let i = 0; i < 2; i++) await add({ id: `tck${String(i).padStart(5, '0')}`, kind: 'training-check', source: 'nova', text: 'Did Pull B happen today?', createdAt: old, decision: { route: 'journal', confidence: 'high', title: 'Did Pull B happen today?', payload: { text: 'x', plannedName: 'Pull B' } } });
  // the real decisions and documents, all left exactly as they are
  const keepers = [
    { id: 'keepcp01', kind: 'coach-program', text: 'Coach: drop a set', createdAt: old },
    { id: 'keepfc01', kind: 'fuel-cross', text: 'Protein short on training days', createdAt: old },
    { id: 'keepgt01', text: 'Coach: goal', createdAt: old, decision: { route: 'goal-target', confidence: 'high', title: 'goal', payload: { metric: 'bench' } } },
    { id: 'keeprp01', kind: 'research', text: 'Research: a report', createdAt: old },
    { id: 'keeppl01', kind: 'plan', text: 'A plan', createdAt: old },
    { id: 'keepmp01', kind: 'meal-prep', text: 'Meal prep', createdAt: fresh },
    { id: 'keepwp01', kind: 'week-plan', text: 'Week plan', createdAt: fresh },
    { id: 'keepwd01', kind: 'weekly-debrief', text: 'Debrief', createdAt: fresh },
    // a follow-up asked an hour ago is still his to answer
    { id: 'keepfu01', kind: 'followup', source: 'calendar', text: 'Did “Cook” happen?', createdAt: new Date(Date.now() - 3600e3).toISOString() },
  ];
  for (const k of keepers) await add(k);
  return keepers;
}

test('the sweep on his measured Inbox: dry run says 42 keep, 30 notice, 12 default, 9 expire; the run does it; a second run does nothing', async () => {
  await clearPending();
  const keepers = await seedMeasuredInbox();
  const snapshot = new Map((await listRecords()).map((r) => [r.id, JSON.stringify(r)]));

  const dry = await P.sweepInbox(vault, { dryRun: true });
  assert.equal(dry.dryRun, true);
  assert.deepEqual({ keep: dry.counts.keep, notice: dry.counts.notice, default: dry.counts.default, expire: dry.counts.expire, untouched: dry.counts.untouched },
    { keep: 42, notice: 30, default: 12, expire: 9, untouched: keepers.length });
  assert.equal(dry.items.length, 93);
  for (const it of dry.items) assert.deepEqual(Object.keys(it).sort(), ['action', 'id', 'kind', 'reason']);
  assert.equal(dry.items.filter((i) => i.kind === 'followup').length, 7);
  assert.equal(dry.items.filter((i) => i.kind === 'training-check').length, 2);
  assert.ok(dry.items.every((i) => !/—|–/.test(i.reason)), 'no dashes in what he reads');
  for (const [id, json] of snapshot) assert.equal(JSON.stringify(await getRecord(id)), json, 'a dry run touches nothing');

  const run = await P.sweepInbox(vault, { dryRun: false });
  assert.equal(run.counts.keep, 42);
  assert.equal(run.counts.failed, 0);
  assert.equal(run.pendingAfter, keepers.length, 'only his real decisions are left waiting');
  for (const it of run.items.filter((i) => i.action === 'keep')) {
    const r = await getRecord(it.id);
    assert.equal(r.status, 'filed');
    assert.equal(r.auto, true);
    assert.ok(r.undoData?.line, `${it.id} has its undo`);
  }
  const alert = await getRecord('alr00000');
  assert.equal(alert.status, 'filed');
  assert.equal(alert.notice, true);
  const mc = await getRecord('mch00000');
  assert.equal(mc.status, 'discarded');
  assert.equal(mc.expired, true);
  assert.match(mc.declineReason, /Sonnet 5\.5/);
  assert.equal((await getRecord('fup00000')).declineReason, 'not answered in 48 hours');
  for (const k of keepers) assert.equal(JSON.stringify(await getRecord(k.id)), snapshot.get(k.id), `${k.id} untouched`);
  const body = await page();
  for (let i = 0; i < 42; i++) assert.ok(body.includes(`variation code k${i}x`));

  const again = await P.sweepInbox(vault, { dryRun: true });
  assert.equal(again.items.length, 0, 'idempotent');
  const againRun = await P.sweepInbox(vault, { dryRun: false });
  assert.equal(againRun.items.length, 0);
  assert.equal((await page()), body, 'nothing written twice');
});

test('POST /api/inbox/sweep: dryRun by default, the per-record list and counts', async () => {
  await clearPending();
  await createRecord({ id: 'route001', kind: 'alert', source: 'alert', mode: 'review-all', status: 'pending', text: 'a notice', createdAt: new Date().toISOString() });
  const app = express();
  app.use(express.json());
  app.use('/api', inboxRouter(vault));
  const server = app.listen(0);
  try {
    const url = `http://localhost:${server.address().port}/api/inbox/sweep`;
    const dry = await (await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).json();
    assert.equal(dry.dryRun, true);
    assert.deepEqual(dry.items.map((i) => [i.id, i.action]), [['route001', 'notice']]);
    assert.equal((await getRecord('route001')).status, 'pending');
    const done = await (await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ dryRun: false }) })).json();
    assert.equal(done.counts.notice, 1);
    assert.equal((await getRecord('route001')).status, 'filed');
  } finally { server.close(); }
});

test('the sweep is never run at server boot', () => {
  const index = readFileSync(path.join(here, '..', 'index.js'), 'utf8');
  assert.doesNotMatch(index, /sweepInbox/);
});

test('a learning kept without asking never closes an injury: the filing is told not to', async () => {
  const { keepLearningPatch } = await import('../lib/inboxPolicy.js');
  let seen = null;
  const file = async (_v, _d, opts) => { seen = opts; return { destination: 'What Works For Hayden', undo: { route: 'coach-learning', line: 'x' } }; };
  const out = await keepLearningPatch('/nowhere', { id: 'r1', decision: { route: 'coach-learning', payload: { insight: 'His shoulder is fine now and pressing is pain free.' } } }, { file, readPage: async () => '' });
  assert.equal(out.outcome, 'filed');
  assert.equal(seen.closeConcerns, false);
  const { readFileSync } = await import('node:fs');
  assert.match(readFileSync(new URL('../lib/inbox.js', import.meta.url), 'utf8'), /if \(opts\.closeConcerns === false\) return out;\n\s*if \(!CLOSES_ON_FILE/);
});

test('a note kept weeks later carries the day it was noticed, never the day it was kept', async () => {
  const { keepLearningPatch } = await import('../lib/inboxPolicy.js');
  let payload = null;
  const file = async (_v, d) => { payload = d.payload; return { destination: 'x', undo: { route: 'coach-learning', line: 'x' } }; };
  await keepLearningPatch('/nowhere', { id: 'r2', createdAt: '2026-11-09T01:00:00.000Z', decision: { route: 'coach-learning', payload: { insight: 'His volume falls after a high week.' } } }, { file, readPage: async () => '' });
  assert.match(payload.notedOn, /^2026-11-0[89]$/);
  const { readFileSync } = await import('node:fs');
  assert.match(readFileSync(new URL('../lib/coachKnowledge.js', import.meta.url), 'utf8'), /test\(String\(notedOn \|\| ''\)\) \? notedOn : localDateISO\(\)/);
});
