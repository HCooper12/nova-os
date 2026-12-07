// TELL NOVA (mockup 124, plan decision 6): the leader.try verb counts a try
// told to Nova, on the act rail, with one Undo; and the Leader chat's REFLECT
// receipt reaches the turn result. A stub claude binary stands in for the
// model; temp data dir and temp vault BEFORE any import; invented words only.
import { mkdtempSync, writeFileSync, chmodSync, mkdirSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const stubDir = mkdtempSync(path.join(tmpdir(), 'nova-trytell-stub-'));
const stubBin = path.join(stubDir, 'claude');
writeFileSync(stubBin, `#!/usr/bin/env node
const argv = process.argv.slice(2);
const reply = (text) => (/REFLECT_ME/.test(text) ? 'Good, that is progress.\\nREFLECT {"working":["An invented early raise landed"]}' : 'A plain answer.');
if (argv.includes('--input-format')) {
  const rl = require('node:readline').createInterface({ input: process.stdin });
  rl.on('line', (line) => {
    if (!line.trim()) return;
    let text = '';
    try { text = JSON.parse(line).message.content.map((c) => c.text).join(''); } catch {}
    const out = reply(text);
    process.stdout.write(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: out }] } }) + '\\n');
    process.stdout.write(JSON.stringify({ type: 'result', is_error: false, result: out }) + '\\n');
  });
} else {
  const prompt = argv[argv.indexOf('-p') + 1] || '';
  process.stdout.write(JSON.stringify({ type: 'result', is_error: false, result: reply(prompt) }));
}
`);
chmodSync(stubBin, 0o755);
process.env.CLAUDE_BIN = stubBin;
const dataDir = mkdtempSync(path.join(tmpdir(), 'nova-trytell-data-'));
process.env.NOVA_DATA_DIR = dataDir;
const vault = mkdtempSync(path.join(tmpdir(), 'nova-trytell-vault-'));
mkdirSync(path.join(vault, 'Wiki', 'Concepts'), { recursive: true });

import test from 'node:test';
import assert from 'node:assert/strict';

const { runVerb, describeForModel, verbFor } = await import('../lib/verbs.js');
const G = await import('../lib/leaderGrowth.js');
const { undoRecord, approveRecord } = await import('../lib/inbox.js');
const { getRecord } = await import('../lib/inboxStore.js');
const { startAskLeader, getMessageJob, _dropAllWarm } = await import('../lib/claudeCode.js');

test.after(async () => {
  _dropAllWarm();
  for (const d of [stubDir, dataDir, vault]) await rm(d, { recursive: true, force: true });
});

const waitFor = async (pred, ms = 20_000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const r = pred();
    if (r) return r;
    await new Promise((res) => setTimeout(res, 20));
  }
  throw new Error('timed out');
};
const settled = (jobId) => waitFor(() => { const j = getMessageJob(jobId); return j.status !== 'running' ? j : null; });

test('the verb is in the registry, act tier, and the model is told about it', () => {
  const v = verbFor('leader.try');
  assert.equal(v.tier, 'act');
  assert.match(describeForModel(), /"verb":"leader\.try","args":\{"kind":"<landed, half or flat>","note":"<optional, what happened, in his words>"\}/);
});

test('with no focus running it refuses in words and files nothing', async () => {
  await assert.rejects(runVerb(vault, 'it went fine', { verb: 'leader.try', args: { kind: 'landed' } }), /no focus running/);
});

test('telling Nova counts a try under the strand, names it, and the act receipt undoes it', async () => {
  await G.startFocus(vault, { catalogueId: 'say-early' });
  const out = await runVerb(vault, 'raised the invented roster thing early, it went fine', { verb: 'leader.try', args: { kind: 'landed', note: 'raised the invented roster thing early' } });
  assert.equal(out.acted.said, 'Counted under Communicating, landed.');
  assert.equal(out.acted.undoable, true);
  const s = await G.readGrowth();
  assert.equal(s.tries.length, 1);
  assert.equal(s.tries[0].via, 'nova');
  assert.equal(s.tries[0].kind, 'landed');
  assert.equal(s.tries[0].note, 'raised the invented roster thing early');
  assert.equal(s.tries[0].receiptId, out.acted.recordId, 'the try points at the one receipt');
  const rec = await getRecord(out.acted.recordId);
  assert.equal(rec.kind, 'act');
  assert.equal(rec.destination, 'Counted as a try: Communicating, landed.');
  assert.equal(out.acted.title, 'Counted as a try: Communicating, landed.');
  assert.equal(rec.undoData.route, 'act');
  assert.equal(rec.undoData.verb, 'leader.try');
  // the screen's todayTry carries it
  const view = await G.readGrowthView();
  assert.equal(view.todayTry.via, 'nova');
  assert.equal(view.todayTry.receiptId, out.acted.recordId);

  // a second telling the same day replaces the first
  const again = await runVerb(vault, 'actually it only half landed', { verb: 'leader.try', args: { kind: 'half landed' } });
  assert.equal(again.acted.said, 'Counted under Communicating, half landed.');
  assert.equal((await G.readGrowth()).tries.length, 1);

  await undoRecord(vault, again.acted.recordId);
  const back = await G.readGrowth();
  assert.equal(back.tries.length, 1);
  assert.equal(back.tries[0].kind, 'landed', 'the first is back');
  await undoRecord(vault, out.acted.recordId);
  assert.equal((await G.readGrowth()).tries.length, 0);
});

test('a kind that is not landed, half or flat is refused', async () => {
  await assert.rejects(runVerb(vault, 'meh', { verb: 'leader.try', args: { kind: 'sideways' } }), /landed, half landed or fell flat/);
});

test('the Leader chat\'s REFLECT receipt reaches the turn result', async () => {
  const done = await settled(startAskLeader(vault, { question: 'REFLECT_ME I raised it early and it went fine', context: 'ctx', sessionId: null }));
  assert.equal(done.status, 'ready', done.error);
  assert.equal(done.result.reflected.working, 1);
  assert.ok(done.result.reflected.receiptId, 'the receipt id is threaded through');
  const rec = await getRecord(done.result.reflected.receiptId);
  assert.equal(rec.kind, 'leader-reflect');
  assert.ok(!/REFLECT/.test(done.result.text), 'the directive never reaches his screen');
});

test('driving: the try waits for his yes, and the yes gives it the card\'s own receipt', async () => {
  const out = await runVerb(vault, 'it landed', { verb: 'leader.try', args: { kind: 'landed' } }, { forceConfirm: true });
  assert.ok(out.proposal?.recordId, 'it lands pending');
  assert.equal((await G.readGrowth()).tries.length, 0, 'nothing counted before his yes');
  await approveRecord(vault, out.proposal.recordId);
  const s = await G.readGrowth();
  assert.equal(s.tries.length, 1);
  assert.equal(s.tries[0].receiptId, out.proposal.recordId, 'the try points at the card his yes filed');
  assert.equal((await G.readGrowthView()).todayTry.receiptId, out.proposal.recordId, 'so the screen\'s Undo is that card\'s');
  await undoRecord(vault, out.proposal.recordId);
  assert.equal((await G.readGrowth()).tries.length, 0);
});
