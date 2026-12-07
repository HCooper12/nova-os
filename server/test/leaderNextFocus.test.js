// THE NEXT FOCUS, QUEUED (mockup 124, the look back's "Start it" while a
// focus is running: "Starts when this focus ends."). It waits as `next`, the
// read shows it as focus.next, its Undo takes it off, and it starts on the
// day after the running focus's day 14, at the next read or daily run.
// Temp data dir and temp vault BEFORE any import; every word is invented.
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dataDir = await mkdtemp(path.join(tmpdir(), 'nova-next-focus-'));
const vault = await mkdtemp(path.join(tmpdir(), 'nova-next-focus-vault-'));
process.env.NOVA_DATA_DIR = dataDir;

import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

const G = await import('../lib/leaderGrowth.js');
const L = await import('../lib/leader.js');
const { undoRecord } = await import('../lib/inbox.js');
const { getRecord } = await import('../lib/inboxStore.js');
const { leaderGrowthRouter } = await import('../routes/leaderGrowth.js');
const { localDateISO } = await import('../lib/localDate.js');

const LOG = path.join(vault, G.GROWTH_LOG_REL);
const logLines = async () => (existsSync(LOG) ? (await readFile(LOG, 'utf8')).split('\n').filter((l) => l.startsWith('- ')) : []);
const at = (iso, h = 9) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d, h, 0); };

async function reset({ growth = {}, daily = [] } = {}) {
  await mkdir(dataDir, { recursive: true });
  await writeFile(path.join(dataDir, 'leader.json'), JSON.stringify({ profile: { struggles: [], working: [] }, research: [], daily, spacing: {} }), 'utf8');
  await writeFile(path.join(dataDir, 'leader-growth.json'), JSON.stringify({ ...G.EMPTY_GROWTH(), ...growth }), 'utf8');
  await rm(LOG, { force: true });
}
// "Say the hard thing early" running since 1 Dec: day 14 is 14 Dec, the next starts 15 Dec
const RUNNING = { id: 'fa', catalogueId: 'say-early', strand: 'say', startedOn: '2026-12-01', at: '2026-12-01T08:00:00.000Z' };

test.after(async () => {
  await rm(dataDir, { recursive: true, force: true });
  await rm(vault, { recursive: true, force: true });
});

test('Start it from the look back while a focus runs: it waits, the read says so, Undo takes it off', async () => {
  await reset({ growth: { focuses: [RUNNING] } });
  const now = at('2026-12-10');
  const out = await G.startFocus(vault, { catalogueId: 'grow-ask', when: 'next' }, { now, fillLine: null });
  assert.equal(out.queued, true);
  assert.equal(out.switched, false);
  assert.equal(out.startsOn, '2026-12-15', 'the day after day 14');
  const g = await G.readGrowth();
  assert.equal(g.focuses.length, 1, 'nothing started');
  assert.equal(g.next.catalogueId, 'grow-ask');
  assert.equal(g.next.afterFocusId, 'fa');
  const v = G.growthView(g, await L.readLeaderState(), now);
  assert.equal(v.focus.catalogueId, 'say-early', 'the running focus runs on');
  assert.deepEqual(v.focus.next, { id: out.focusId, catalogueId: 'grow-ask', strand: 'grow', title: 'Ask before you answer.', startsOn: '2026-12-15', receiptId: out.receiptId });
  const rec = await getRecord(out.receiptId);
  assert.equal(rec.kind, 'leader-focus');
  assert.equal(rec.undoData.queued, true);
  assert.match(rec.text, /^Your next focus: Ask before you answer\. \(Developing people\)\. It starts on 2026-12-15, when Say the hard thing early\. ends$/);
  assert.deepEqual(await logLines(), ['- 2026-12-10 · Chose the next focus: Ask before you answer. (Developing people, 14 days), to start on 2026-12-15 when Say the hard thing early. ends']);
  assert.ok(!/[\u2013\u2014]/.test(rec.text + (await logLines()).join('')), 'no dash');
  // a second choice is refused in words; the first stands
  await assert.rejects(G.startFocus(vault, { catalogueId: 'steer-heading', when: 'next' }, { now, fillLine: null }), /Ask before you answer\. already starts when this focus ends; undo it first/);
  // Undo: it stops waiting, and the page holds nothing of it
  const said = (await undoRecord(vault, out.receiptId)).undoSummary;
  assert.match(said, /took Ask before you answer\. back off; it will not start after this one/);
  assert.equal((await G.readGrowth()).next, null);
  assert.equal(G.growthView(await G.readGrowth(), await L.readLeaderState(), now).focus.next, null);
  assert.deepEqual(await logLines(), []);
});

test('with no focus running, or one that is done, Start it starts at once', async () => {
  await reset();
  const now = at('2026-12-10');
  const fresh = await G.startFocus(vault, { catalogueId: 'grow-ask', when: 'next' }, { now, fillLine: null });
  assert.equal(fresh.queued, false);
  assert.equal(fresh.startsOn, '2026-12-10');
  assert.equal(G.activeFocusOf(await G.readGrowth(), '2026-12-10').catalogueId, 'grow-ask');
  await reset({ growth: { focuses: [{ ...RUNNING, startedOn: '2026-11-20' }] } });
  const done = await G.startFocus(vault, { catalogueId: 'grow-ask', when: 'next' }, { now, fillLine: null });
  assert.equal(done.queued, false, 'a focus past its day 14 is done');
  await assert.rejects(G.startFocus(vault, { catalogueId: 'grow-ask', when: 'later' }, { now }), /a focus starts now or next/);
});

test('it starts on the day after day 14, keeping its id and receipt; today\'s line is seeded and filled in', async () => {
  await reset({ growth: { focuses: [RUNNING] } });
  const q = await G.startFocus(vault, { catalogueId: 'grow-ask', when: 'next' }, { now: at('2026-12-10'), fillLine: null });
  assert.equal(await G.promoteNext(vault, { now: at('2026-12-14'), fillLine: null }), null, 'day 14: still running');
  assert.ok((await G.readGrowth()).next);
  const fills = [];
  const p = await G.promoteNext(vault, { now: at('2026-12-15', 7), fillLine: async (a) => { fills.push(a); } });
  assert.deepEqual(p, { focusId: q.focusId, catalogueId: 'grow-ask', startedOn: '2026-12-15' });
  const g = await G.readGrowth();
  assert.equal(g.next, null);
  const f = g.focuses.find((x) => x.id === q.focusId);
  assert.equal(f.receiptId, q.receiptId, 'the receipt he was shown still reaches it');
  const v = G.growthView(g, await L.readLeaderState(), at('2026-12-15'));
  assert.equal(v.focus.catalogueId, 'grow-ask');
  assert.equal(v.focus.day, 1);
  assert.equal(v.line.text, 'What would you try first?', 'the seed line, at once');
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(fills.map((x) => x.focusId), [q.focusId], 'one fill for its first line');
  assert.equal(await G.promoteNext(vault, { now: at('2026-12-15', 8) }), null, 'only once');
  const lines = await logLines();
  assert.equal(lines[0], '- 2026-12-15 · Started a focus: Ask before you answer. (Developing people, 14 days)');
  // its Undo, after it started, takes it off and both its lines with it
  await undoRecord(vault, q.receiptId);
  assert.equal((await G.readGrowth()).focuses.some((x) => x.id === q.focusId), false);
  assert.deepEqual(await logLines(), []);
  assert.equal(L.todayLead(await L.readLeaderState(), at('2026-12-15')), null, 'its seeded line goes too');
});

test('a Mac asleep on the day does not move it: started late, it counts from the day it was due', async () => {
  await reset({ growth: { focuses: [RUNNING] } });
  await G.startFocus(vault, { catalogueId: 'grow-ask', when: 'next' }, { now: at('2026-12-10'), fillLine: null });
  await G.promoteNext(vault, { now: at('2026-12-17'), fillLine: null });
  const v = G.growthView(await G.readGrowth(), await L.readLeaderState(), at('2026-12-17'));
  assert.equal(v.focus.startedAt, '2026-12-15');
  assert.equal(v.focus.day, 3);
});

test('the daily run starts it and writes its line itself, with no seed', async () => {
  await reset({ growth: { focuses: [RUNNING] } });
  await G.startFocus(vault, { catalogueId: 'grow-ask', when: 'next' }, { now: at('2026-12-10'), fillLine: null });
  const calls = [];
  const runImpl = async (args) => { calls.push(args); return { line: 'What would you try here first?', moment: 'x', why: 'An invented why.', rehearse: null, refs: [] }; };
  const { lead } = await L.generateDailyLead(vault, { now: at('2026-12-15', 7), runImpl, calendarImpl: async () => [], notify: async () => {} });
  assert.equal(calls.length, 1);
  assert.equal(lead.catalogueId, 'grow-ask');
  assert.equal(lead.line, 'What would you try here first?');
  assert.equal(lead.seeded, undefined);
  assert.equal((await G.readGrowth()).next, null);
});

test('a try told to Nova on the morning it is due counts under the new focus', async () => {
  await reset({ growth: { focuses: [RUNNING] } });
  await G.startFocus(vault, { catalogueId: 'grow-ask', when: 'next' }, { now: at('2026-12-10'), fillLine: null });
  const t = await G.recordTry(vault, { kind: 'landed', via: 'nova' }, { now: at('2026-12-15', 7) });
  assert.equal(t.strand, 'grow');
});

test('switching at once while one waits takes the waiting one off; Undo of the switch puts it back', async () => {
  await reset({ growth: { focuses: [RUNNING] } });
  const now = at('2026-12-10');
  const q = await G.startFocus(vault, { catalogueId: 'grow-ask', when: 'next' }, { now, fillLine: null });
  const sw = await G.startFocus(vault, { catalogueId: 'steer-heading' }, { now, fillLine: null });
  assert.equal(sw.switched, true);
  assert.equal((await G.readGrowth()).next, null);
  assert.ok(!(await logLines()).some((l) => l.includes('Chose the next focus')));
  await undoRecord(vault, sw.receiptId);
  const g = await G.readGrowth();
  assert.equal(g.next?.id, q.focusId, 'waiting again behind the focus that is back');
  assert.ok((await logLines()).some((l) => l.includes('Chose the next focus: Ask before you answer.')));
});

test('the running focus undone: the one waiting behind it goes too, and never starts by surprise', async () => {
  await reset();
  const now = at('2026-12-10');
  const first = await G.startFocus(vault, { catalogueId: 'say-early' }, { now, fillLine: null });
  await G.startFocus(vault, { catalogueId: 'grow-ask', when: 'next' }, { now, fillLine: null });
  await undoRecord(vault, first.receiptId);
  const g = await G.readGrowth();
  assert.equal(g.next, null);
  assert.equal(g.focuses.length, 0);
  assert.equal(await G.promoteNext(vault, { now }), null);
  assert.deepEqual(await logLines(), []);
});

test('the route: when next queues, the read shows focus.next and the proposals leave it out', async () => {
  await reset();
  const app = express();
  app.use(express.json());
  app.use('/api', leaderGrowthRouter(vault));
  const srv = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  try {
    const base = `http://127.0.0.1:${srv.address().port}/api/leader/growth`;
    const post = async (b) => (await fetch(`${base}/focus`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })).json();
    const today = localDateISO(new Date());
    const a = await post({ catalogueId: 'say-early' });
    assert.equal(a.queued, false);
    // a look back stands, so the proposals list is filled (its Pick another)
    const g0 = await G.readGrowth();
    g0.lookBacks = [{ id: 'lb1', date: today, createdAt: new Date().toISOString(), sees: [], style: null, thenNow: null, next: { catalogueId: 'grow-ask', strand: 'grow', title: 'Ask before you answer.' } }];
    await writeFile(path.join(dataDir, 'leader-growth.json'), JSON.stringify(g0), 'utf8');
    const b = await post({ catalogueId: 'grow-ask', when: 'next' });
    assert.equal(b.queued, true);
    assert.equal(b.growth.focus.catalogueId, 'say-early');
    assert.equal(b.growth.focus.next.catalogueId, 'grow-ask');
    assert.equal(b.growth.focus.next.receiptId, b.receiptId);
    assert.ok(!b.growth.proposals.some((p) => p.catalogueId === 'grow-ask' || p.catalogueId === 'say-early'));
    const read = await (await fetch(base)).json();
    assert.equal(read.focus.next.title, 'Ask before you answer.');
  } finally { srv.close(); }
});
