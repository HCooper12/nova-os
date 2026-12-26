// A STORED CONVERSATION THAT IS NO LONGER ON THE MAC (26 Dec 2026). His phone
// keeps a session id until he starts a new chat; the CLI deletes old
// conversations. Asking Nova and Coach that day both answered "Error: request
// failed" in 0 ms, and every retry would have done the same.
//
// The stub behaves as the real CLI did when the failure was reproduced: a
// --resume with no journal ends in a result with NO `result` field, the reason
// in `errors`, and exit 1. A turn that runs writes its journal. HOME, the data
// dir and CLAUDE_BIN are temp and set BEFORE import: no model runs.
import { mkdtempSync, writeFileSync, chmodSync, mkdirSync, existsSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const root = mkdtempSync(path.join(tmpdir(), 'nova-gone-'));
process.env.HOME = root;
process.env.NOVA_DATA_DIR = path.join(root, 'data');
process.env.NOVA_VAULT_GRACE_MS = '0';
process.env.NOVA_COACH_CADENCE = 'off';
process.env.NOVA_OLLAMA_NO_SPAWN = '1';
delete process.env.ELEVENLABS_API_KEY;
delete process.env.NOVA_TTS_LOCAL;
delete process.env.VAULT_PATH;
mkdirSync(process.env.NOVA_DATA_DIR, { recursive: true });
const vault = path.join(root, 'vault');
mkdirSync(path.join(vault, 'Wiki', 'Health'), { recursive: true });
const journals = path.join(root, '.claude', 'projects', vault.replace(/[^A-Za-z0-9]/g, '-'));
mkdirSync(journals, { recursive: true });
const argvLog = path.join(root, 'argv.log');
const stub = path.join(root, 'claude');
writeFileSync(stub, `#!/usr/bin/env node
const fs = require('node:fs');
const argv = process.argv.slice(2);
const val = (f) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : null; };
const say = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
const id = val('--resume') || val('--session-id');
const file = ${JSON.stringify(journals)} + '/' + id + '.jsonl';
const rl = require('node:readline').createInterface({ input: process.stdin });
rl.on('line', (line) => {
  if (!line.trim()) return;
  fs.appendFileSync(${JSON.stringify(argvLog)}, (val('--resume') ? 'resume ' : 'new ') + id + '\\n');
  if (val('--resume') && !fs.existsSync(file)) {
    const why = 'No conversation found with session ID: ' + id;
    process.stderr.write(why + '\\n');
    process.stdout.write(JSON.stringify({ type: 'result', subtype: 'error_during_execution', duration_ms: 0, is_error: true, total_cost_usd: 0, usage: {}, errors: [why], startup_failure_reason: 'resume_target_not_found' }) + '\\n', () => process.exit(1));
    return;
  }
  fs.appendFileSync(file, line + '\\n');
  say({ type: 'assistant', message: { content: [{ type: 'text', text: 'A plain answer.' }] } });
  say({ type: 'result', is_error: false, result: 'A plain answer.', total_cost_usd: 0 });
});
`);
chmodSync(stub, 0o755);
process.env.CLAUDE_BIN = stub;

import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

const { voiceRouter } = await import('../routes/voice.js');
const { getMessageJob, conversationGone, turnFailure, startAskNova, startAskLeader, _dropAllWarm } = await import('../lib/claudeCode.js');
const { startCoachTurn } = await import('../lib/coachTurn.js');
const { guardAskSession, peekAskSession, GONE_REASON, _reset } = await import('../lib/askSession.js');

test.after(() => { _dropAllWarm(); rmSync(root, { recursive: true, force: true }); });

const settled = async (jobId) => {
  for (let i = 0; i < 400; i++) {
    const j = getMessageJob(jobId);
    if (j && j.status !== 'running') { await new Promise((r) => setImmediate(r)); return j; }
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error('the turn never settled');
};
const lastRun = () => readFileSync(argvLog, 'utf8').trim().split('\n').pop();
const post = async (body) => {
  const app = express();
  app.use(express.json());
  app.use('/api', voiceRouter(vault));
  const s = await new Promise((r) => { const x = app.listen(0, '127.0.0.1', () => r(x)); });
  try {
    const res = await fetch(`http://127.0.0.1:${s.address().port}/api/ask`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return JSON.parse((await res.text()).trim());
  } finally { s.close(); }
};

test('Ask Nova: an id with no conversation behind it is answered in a fresh one, and the next turn continues that', async () => {
  const dead = randomUUID();
  // spoken: Claude's from the start, so no local model is involved
  const first = await settled((await post({ question: 'Tell me something useful about how I rest', spoken: true, sessionId: dead })).jobId);
  assert.equal(first.status, 'ready', first.error);
  assert.notEqual(first.result.sessionId, dead, 'the phone is handed a live id to keep');
  assert.match(lastRun(), /^new /);
  _dropAllWarm(); // as after ten idle minutes: only the journal holds it now
  const next = await settled((await post({ question: 'And what else about how I rest', spoken: true, sessionId: first.result.sessionId })).jobId);
  assert.equal(next.status, 'ready', next.error);
  assert.equal(lastRun(), `resume ${first.result.sessionId}`, 'a conversation that exists is still continued');
});

test('Coach and the Leader start fresh too', async () => {
  for (const start of [
    (id) => startCoachTurn(vault, { question: 'Review my whole program', sessionId: id, claudeOnly: true }),
    (id) => startAskLeader(vault, { question: 'How did that go?', sessionId: id }),
  ]) {
    const dead = randomUUID();
    const j = await settled(await start(dead));
    assert.equal(j.status, 'ready', j.error);
    assert.notEqual(j.result.sessionId, dead);
    assert.match(lastRun(), /^new /);
  }
});

test('a resume the CLI refuses says why, and that id is never tried again', async () => {
  const dead = randomUUID();
  const j = await settled(startAskNova(vault, { question: 'x', sessionId: dead }));
  assert.equal(j.status, 'error');
  assert.match(j.error, /no longer on the Mac/);
  assert.doesNotMatch(j.error, /request failed/);
  writeFileSync(path.join(journals, `${dead}.jsonl`), '');
  assert.equal(conversationGone(vault, dead), true);
});

test('the check never calls a conversation gone when it cannot see the folder', () => {
  assert.equal(conversationGone(path.join(root, 'elsewhere'), randomUUID()), false);
  assert.equal(conversationGone(vault, null), false);
});

test('the guard and the prewarm refuse a gone id the same way', () => {
  _reset();
  assert.deepEqual(guardAskSession('gone', Date.now(), { owner: () => null, gone: () => true }), { sessionId: null, reason: GONE_REASON });
  assert.equal(peekAskSession('gone', Date.now(), { owner: () => null, gone: () => true }), GONE_REASON);
  assert.equal(peekAskSession('here', Date.now(), { owner: () => null, gone: () => false }), null);
});

test('a failed turn reports the reason the CLI gave, wherever it put it', () => {
  assert.equal(turnFailure({ is_error: true, result: 'API Error: 529 overloaded' }).text, 'API Error: 529 overloaded');
  assert.equal(turnFailure({ is_error: true, errors: ['bad settings file'] }).text, 'bad settings file');
  assert.match(turnFailure({ is_error: true, subtype: 'error_max_turns' }).text, /without giving a reason \(error_max_turns\)/);
  const e = { is_error: true, errors: ['No conversation found with session ID: x'] };
  assert.match(turnFailure(e, 'coach').text, /Ask again and it starts a fresh one/);
  assert.match(turnFailure(e, 'practice').text, /Start a new one/);
  assert.ok(existsSync(journals));
});
