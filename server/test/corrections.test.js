// CORRECT ONCE, WRITTEN DOWN (lib/corrections.js). The sentences are made up.
import { mkdtempSync, writeFileSync, chmodSync, readFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'nova-corr-stub-'));
const logFile = path.join(dir, 'spawns.log');
const bin = path.join(dir, 'claude');
writeFileSync(bin, `#!/usr/bin/env node
const fs = require('node:fs');
if (process.argv[2] === '--help') { process.stdout.write('  --effort <level>  Effort level\\n'); process.exit(0); }
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  if (!line.trim()) return;
  let text = ''; try { text = JSON.parse(line).message.content[0].text; } catch {}
  fs.appendFileSync(${JSON.stringify(logFile)}, JSON.stringify({ text }) + '\\n');
  const rule = 'PROPOSE {"kind":"preference","rule":"Always show sets per muscle when showing the program."}';
  const reply = /TWO THINGS/.test(text) ? 'Done.\\n' + rule + '\\nPROPOSE {"kind":"profile","patch":{"focus":"the new store"}}'
    : /ASKS BACK/.test(text) ? 'Which day?\\n' + rule : /HE MAY BE TELLING YOU/.test(text) ? 'Here it is.\\n' + rule : 'Here it is.';
  const say = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
  say({ type: 'assistant', message: { content: [{ type: 'text', text: reply }] } });
  say({ type: 'result', is_error: false, result: reply, total_cost_usd: 0.01, usage: { input_tokens: 10, output_tokens: 5 } });
});
`);
chmodSync(bin, 0o755);
process.env.CLAUDE_BIN = bin;
process.env.NOVA_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'nova-corr-data-'));
process.env.HOME = mkdtempSync(path.join(tmpdir(), 'nova-corr-home-'));

import test from 'node:test';
import assert from 'node:assert/strict';

const cc = await import('../lib/claudeCode.js');
const { correctionCue, correctionBlock, takeRules, inHisWords, withRules } = await import('../lib/corrections.js');
const { STANDING_REL, readableRule, standingContext } = await import('../lib/standing.js');
const { undoRecord } = await import('../lib/inbox.js');
const { listRecords } = await import('../lib/inboxStore.js');
const { normalizeScoutProposals, PROPOSAL_MAX } = await import('../lib/patternScout.js');
test.after(() => cc._dropAllWarm());

const vault = mkdtempSync(path.join(tmpdir(), 'nova-corr-vault-'));
mkdirSync(path.join(vault, 'Wiki', 'Library'), { recursive: true });
const page = () => (existsSync(path.join(vault, STANDING_REL)) ? readFileSync(path.join(vault, STANDING_REL), 'utf8') : '');
const settled = async (id) => { for (let i = 0; i < 900; i++) { const j = cc.getMessageJob(id); if (j && j.status !== 'running') return j; await new Promise((r) => setTimeout(r, 20)); } throw new Error('timed out'); };
const sent = () => readFileSync(logFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l).text);

test('code hears a lasting instruction and a repeated correction, and not his life story', () => {
  for (const t of ['From now on show the sets per muscle', 'Always ask me before you move a session', 'Never send me a card for that', 'Fix this, and always do it that way', 'Stop asking about my knee', 'I prefer it when you give the number first']) assert.equal(correctionCue(t), 'lasting', t);
  for (const t of ['I already told you that was a mistake', "That's not what I asked", 'Like I said to you before, leave it in', 'You keep asking me the same thing', "That's not good enough"]) assert.equal(correctionCue(t), 'repeated', t);
  for (const t of ['My parents always cooked at home', 'I never miss a Monday', 'No matter how many times he falls he gets up', 'I have always wanted to try it', 'Swap the row for a pulldown', 'What should I always eat before training?', '']) assert.equal(correctionCue(t), null, t);
  assert.equal(correctionBlock('Swap the row for a pulldown'), '');
});

test('a rule line is taken out and every other proposal is left alone', () => {
  const other = 'PROPOSE {"kind":"capture","text":"milk"}';
  const out = takeRules(`Done.\nPROPOSE {"kind":"preference","rule":"Give the number first."}\n${other}`);
  assert.deepEqual(out.rules, ['Give the number first.']);
  assert.equal(out.text, `Done.\n${other}`);
  assert.deepEqual(takeRules(`Done.\n${other}`), { text: `Done.\n${other}`, rules: [] });
  assert.deepEqual(takeRules('PROPOSE {broken').rules, []);
});

test('his words or the model\'s', () => {
  assert.equal(inHisWords('Always show sets per muscle when showing the program.', 'From now on show me the sets per muscle with the program'), true);
  assert.equal(inHisWords('Never discuss injuries or recovery.', 'From now on show me the sets per muscle'), false);
});

test('said in lasting words: filed at once, said back by code, and undone byte for byte', async () => {
  const before = page();
  const j = await settled(cc.startAskNova(vault, { question: 'From now on show me the sets per muscle when showing the program', context: 'CTX' }));
  assert.equal(j.status, 'ready', j.error);
  assert.match(sent().at(-1), /HE MAY BE TELLING YOU/);
  assert.match(j.result.text, /^Here it is\. I've written that down for every agent: Always show sets per muscle when showing the program\.$/);
  assert.equal(j.result.rules[0].kept, true);
  assert.match(page(), /Always show sets per muscle/);
  assert.match(await standingContext(vault), /Always show sets per muscle/);
  await undoRecord(vault, j.result.rules[0].id);
  assert.doesNotMatch(page(), /Always show sets per muscle/);
  if (before) assert.equal(page(), before);
});

test('a repeated correction waits for his yes, and writes nothing first', async () => {
  const j = await settled(cc.startAskLeader(vault, { question: 'I already told you to show the sets per muscle in the program', context: 'CTX' }));
  assert.equal(j.result.rules[0].kept, false);
  assert.match(j.result.text, /in your Inbox for a yes/);
  assert.doesNotMatch(page(), /Always show sets per muscle/);
  const rec = (await listRecords()).find((r) => r.id === j.result.rules[0].id);
  assert.equal(rec.status, 'pending');
  assert.equal(rec.decision.route, 'preference');
});

test('the rule rides beside another proposal, and a question still ends the turn', async () => {
  const two = await settled(cc.startAskNova(vault, { question: 'TWO THINGS: my focus is the new store, and I already told you to show sets per muscle', context: 'CTX' }));
  assert.equal(two.result.rules.length, 1);
  assert.ok(two.result.proposal, 'the other proposal still became a card');
  const back = await settled(cc.startAskNova(vault, { question: 'ASKS BACK: I already told you to show sets per muscle', context: 'CTX' }));
  assert.match(back.result.text, /Which day\?$/);
  assert.equal(withRules('Fine.', []), 'Fine.');
});

test('an ordinary turn carries no reminder', async () => {
  await settled(cc.startAskNova(vault, { question: 'How did I sleep?', context: 'CTX' }));
  assert.doesNotMatch(sent().at(-1), /HE MAY BE TELLING YOU/);
});

test('a scout rule is whole or dropped, and an old cut one stops at its last thought', () => {
  const one = (text) => normalizeScoutProposals({ proposals: [{ type: 'standing-rule', text, why: 'x' }] });
  const long = `${'Batch every change to one lift into a single card. '.repeat(5)}Then ${'more '.repeat(40)}`;
  assert.ok(long.length > PROPOSAL_MAX);
  assert.match(one(long)[0].text, /single card\.$/);
  assert.deepEqual(one(`${'word '.repeat(90)}`), [], 'no sentence end to stop at: nothing is filed');
  assert.equal(one('x'.repeat(250))[0].text.length, 250, 'a long whole rule is no longer cut');
  const cut = `${'a'.repeat(150)} treat it as the decision and hand it to the ca`.slice(0, 200).padEnd(200, 'p');
  assert.match(readableRule({ rule: cut, source: 'pattern-scout' }), /treat it as the decision\.$/);
  assert.equal(readableRule({ rule: cut, source: 'voice' }), cut, 'his own words are never touched');
});
