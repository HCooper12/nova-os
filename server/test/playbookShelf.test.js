// THE SHELF (lib/playbookShelf.js): code decides when he is talking about a
// person, the model opens the page that fits, and only a page it really opened
// is logged and named. The sentences here are made up; none of them is his.
import { mkdtempSync, writeFileSync, chmodSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const stubDir = mkdtempSync(path.join(tmpdir(), 'nova-shelf-stub-'));
const logFile = path.join(stubDir, 'spawns.log');
const stubBin = path.join(stubDir, 'claude');
// opens "Give Feedback" when the shelf is in front of it and the words are about feedback
writeFileSync(stubBin, `#!/usr/bin/env node
const fs = require('node:fs');
if (process.argv[2] === '--help') { process.stdout.write('  --effort <level>  Effort level\\n'); process.exit(0); }
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  if (!line.trim()) return;
  let text = '';
  try { text = JSON.parse(line).message.content[0].text; } catch {}
  fs.appendFileSync(${JSON.stringify(logFile)}, JSON.stringify({ text }) + '\\n');
  const say = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
  if (/HIS PLAYBOOKS/.test(text) && /FAIL NOW/.test(text)) { say({ type: 'result', is_error: true, result: 'boom', total_cost_usd: 0 }); return; }
  if (/HIS PLAYBOOKS/.test(text) && /feedback to/.test(text)) {
    const read = (f) => say({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: f } }] } });
    read(process.cwd() + '/Wiki/Playbooks/Give Feedback.md');
    read(process.cwd() + '/Wiki/Playbooks/Give Feedback.md');
    read(process.cwd() + '/Wiki/Concepts/Something Else.md');
  }
  say({ type: 'assistant', message: { content: [{ type: 'text', text: 'Say it plainly.' }] } });
  say({ type: 'result', is_error: false, result: 'Say it plainly.', total_cost_usd: 0.01, usage: { input_tokens: 10, output_tokens: 5 } });
});
`);
chmodSync(stubBin, 0o755);
process.env.CLAUDE_BIN = stubBin;
process.env.NOVA_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'nova-shelf-data-'));
process.env.HOME = mkdtempSync(path.join(tmpdir(), 'nova-shelf-home-'));

import test from 'node:test';
import assert from 'node:assert/strict';

const cc = await import('../lib/claudeCode.js');
const { writePlaybookPage, emptyPlaybook, appliedLogPath, appliedSummary } = await import('../lib/playbooks.js');
const { peopleTalk, shelfBlock, shelfForTurn, playbookOpened, forgetShelf, _resetShelf } = await import('../lib/playbookShelf.js');
test.after(() => cc._dropAllWarm());

const waitFor = async (pred, ms = 20_000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const r = await pred(); if (r) return r; await new Promise((r2) => setTimeout(r2, 20)); }
  throw new Error('timed out waiting');
};
const settled = (id) => waitFor(() => { const j = cc.getMessageJob(id); return j && j.status !== 'running' ? j : null; });
const sent = () => readFileSync(logFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l).text);
const rows = () => (existsSync(appliedLogPath()) ? readFileSync(appliedLogPath(), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

const vault = mkdtempSync(path.join(tmpdir(), 'nova-shelf-vault-'));
mkdirSync(path.join(vault, 'Wiki'), { recursive: true });
const page = (title, extra = {}) => writePlaybookPage(vault, { ...emptyPlaybook(), title, summary: `${title}.`, triggers: [`zz ${title}`], sources: [{ n: 1, title: 'Talk', speaker: 'A. Teacher', url: 'https://youtu.be/abcdefghijk' }], ...extra });
await page('Give Feedback');
await page('Say No');
await page('Warm Up Properly', { agents: ['coach'] });

test('people talk is people talk, and the gym is not', () => {
  for (const yes of [
    'I need to be more assertive with my manager',
    'What is a good opener for my team when they arrive?',
    'How do I give feedback to someone who gets defensive?',
    'My coworker keeps interrupting me in meetings',
    'I have a difficult conversation coming up tomorrow',
    'How do I say no to people without feeling bad',
  ]) assert.equal(peopleTalk(yes), true, yes);
  for (const no of [
    'Somewhere between aggressive and steady, maybe more aggressive',
    'Swap my barbell bench press to a machine press',
    'What do the experts say about sets per week for back?',
    'Give me an overview of the whole program and the sets per muscle',
    'My shoulder is fine so ignore it and keep the lateral raises',
    'Add this to my recipes https://www.instagram.com/reel/confrontation-with-my-boss/',
    'No thanks',
    '',
  ]) assert.equal(peopleTalk(no), false, no);
});

test('the shelf names the pages this agent may use, and only once a conversation', () => {
  _resetShelf();
  const b = shelfBlock(vault, 'nova');
  assert.match(b, /- Give Feedback: Give Feedback\n- Say No: Say No\]/);
  assert.doesNotMatch(b, /Warm Up Properly/, 'a Coach playbook stays with the Coach');
  assert.equal(shelfBlock(mkdtempSync(path.join(tmpdir(), 'empty-')), 'nova'), '', 'no playbooks, no block');
  const ask = { text: 'I need to be more assertive with my manager', agent: 'nova', vaultPath: vault, sessionId: 's1' };
  assert.ok(shelfForTurn(ask));
  assert.equal(shelfForTurn(ask), '', 'already in this conversation');
  assert.ok(shelfForTurn({ ...ask, sessionId: 's2' }), 'another conversation gets its own');
  assert.equal(shelfForTurn({ ...ask, text: 'how many sets for chest this week', sessionId: 's3' }), '');
  assert.ok(shelfForTurn({ ...ask, text: 'how was my night', sessionId: 's3', force: true }), 'the Leader always has it');
  forgetShelf('s1');
  assert.ok(shelfForTurn(ask), 'a turn that failed never carried it');
});

test('only a real playbook page counts as opened', () => {
  const job = { status: 'running', result: null };
  assert.equal(playbookOpened(job, '/v/Wiki/Concepts/Say No.md'), null);
  assert.equal(playbookOpened(job, '/v/Wiki/Playbooks/.nova-backups/Say No.md'), null);
  assert.equal(playbookOpened(job, undefined), null);
  assert.equal(playbookOpened(job, '/v/Wiki/Playbooks/Say No.md', { agent: 'nova' }), 'Say No');
});

test('Nova: the page it opened is logged once and named on the reply', async () => {
  const before = rows().length;
  const j = await settled(cc.startAskNova(vault, { question: 'How do I give feedback to my team without it being awkward?', context: 'CTX' }));
  assert.equal(j.status, 'ready', j.error);
  assert.deepEqual(j.result.usedPlaybooks, ['Give Feedback']);
  await waitFor(() => rows().length > before);
  const fresh = rows().slice(before);
  assert.equal(fresh.filter((r) => r.playbook === 'Give Feedback').length, 1, 'read twice, logged once');
  assert.equal(fresh.at(-1).agent, 'nova');
  assert.equal(fresh.at(-1).how, 'opened');
  assert.ok((await appliedSummary()).byPlaybook['Give Feedback'].uses >= 1);
});

test('Nova: the shelf without a page opened claims nothing', async () => {
  const j = await settled(cc.startAskNova(vault, { question: 'How do I say no to people at work?', context: 'CTX' }));
  assert.match(sent().at(-1), /HIS PLAYBOOKS/);
  assert.equal(j.result.usedPlaybooks, undefined);
});

test('the Leader has the shelf on turn one, not again, and again after a failed turn', async () => {
  const one = await settled(cc.startAskLeader(vault, { question: 'How do I give better feedback to the night crew', context: 'CTX' }));
  assert.match(sent().at(-1), /HIS PLAYBOOKS/);
  assert.deepEqual(one.result.usedPlaybooks, ['Give Feedback']);
  await settled(cc.startAskLeader(vault, { question: 'And what about tomorrow', sessionId: one.result.sessionId }));
  assert.doesNotMatch(sent().at(-1), /HIS PLAYBOOKS/);
  const bad = await settled(cc.startAskLeader(vault, { question: 'FAIL NOW', context: 'CTX' }));
  assert.equal(bad.status, 'error');
});

test('a turn about training is what it was before', async () => {
  await settled(cc.startAskNova(vault, { question: 'How many sets for chest this week?', context: 'CTX' }));
  assert.doesNotMatch(sent().at(-1), /HIS PLAYBOOKS/);
});
