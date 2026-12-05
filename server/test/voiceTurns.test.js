// THE TURN RECEIPT. He said, driving on cellular, that Nova decided he had
// finished talking while he was still mid-ramble — and there was no way to
// tell which of three separate faults had done it. This store is the answer
// to that: one line per held turn, saying why it ended. These tests pin the
// two things that make it trustworthy — it never grows without bound, and it
// never stores a reason nobody can read.
import { mkdtemp, rm, readFile, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dataDir = await mkdtemp(path.join(tmpdir(), 'nova-voiceturns-'));
process.env.NOVA_DATA_DIR = dataDir;

import test from 'node:test';
import assert from 'node:assert/strict';

const { appendTurn, readTurns, turnRecord, MAX_TURNS, END_REASONS } = await import('../lib/voiceTurns.js');
const { endReason } = await import('../../src/turnEnd.js');

const turnsFile = path.join(dataDir, 'voice', 'turns.json');

test('the first receipt creates the directory and the file', async () => {
  assert.deepEqual(readTurns(), [], 'nothing written yet is an empty log, not a crash');
  await appendTurn({ reason: 'hold', ms: 4200, restarts: 1, heard: true, surface: 'voice', preset: 'natural' }, 'iPhone');
  const saved = JSON.parse(await readFile(turnsFile, 'utf8'));
  assert.equal(saved.turns.length, 1);
  assert.equal(saved.turns[0].reason, 'hold');
  assert.equal(saved.turns[0].heard, true);
  assert.equal(saved.turns[0].surface, 'voice');
  assert.ok(saved.turns[0].at, 'a receipt with no time cannot be read back against a memory');
});

test('turns append in order and the log keeps only the last 500', async () => {
  await rm(turnsFile, { force: true });
  for (let i = 0; i < MAX_TURNS + 20; i++) {
    await appendTurn({ reason: 'lead', ms: i, restarts: 0, heard: false, surface: 'presence' });
  }
  const kept = readTurns();
  assert.equal(kept.length, MAX_TURNS);
  assert.equal(kept[0].ms, 20, 'the oldest 20 fell off the front');
  assert.equal(kept[kept.length - 1].ms, MAX_TURNS + 19, 'the newest is last');
});

test('a reason nobody recognises is stored as unknown, never as whatever arrived', async () => {
  const r = turnRecord({ reason: 'because-i-said-so', ms: 10, surface: 'nope' });
  assert.equal(r.reason, 'unknown');
  assert.equal(r.surface, 'voice');
});

test('junk from a browser cannot make a receipt enormous or negative', () => {
  const r = turnRecord({ reason: 'hold', ms: -5, restarts: -3, preset: 'x'.repeat(400), ua: 'u'.repeat(9000) });
  assert.equal(r.ms, 0);
  assert.equal(r.restarts, 0);
  assert.ok(r.preset.length <= 24);
  assert.ok(r.ua.length <= 200);
});

test('a corrupt log reads as empty instead of taking the endpoint down', async () => {
  await mkdir(path.dirname(turnsFile), { recursive: true });
  await writeFile(turnsFile, '{ "turns": [ {', 'utf8');
  assert.deepEqual(readTurns(), []);
});

// The two vocabularies must not drift: turnEnd.js decides the reason and this
// store is the only thing that writes it down.
test('every reason turnEnd.js can produce is one this log accepts', () => {
  const produced = new Set([
    endReason(null, 1, {}),                                                        // engine / caller stopped
    endReason({ startedAt: 0, lastHeardAt: 1000, engineIdle: false, restarts: 0 }, 9000, { holdMs: 2000, leadMs: 7000 }),      // hold
    endReason({ startedAt: 0, lastHeardAt: null, engineIdle: false, restarts: 0 }, 9000, { holdMs: 2000, leadMs: 7000 }),      // lead
    endReason({ startedAt: 0, lastHeardAt: 119000, engineIdle: false, restarts: 0 }, 125000, { holdMs: 2000, leadMs: 7000 }),  // cap-idle
    endReason({ startedAt: 0, lastHeardAt: 899900, engineIdle: false, restarts: 0 }, 900000, { holdMs: 2000, leadMs: 7000 }),  // cap-absolute
    endReason({ startedAt: 0, lastHeardAt: 100, engineIdle: true, restarts: 40 }, 600, { holdMs: 2000, leadMs: 7000 }),        // restart-limit
  ]);
  assert.equal(produced.size, 6, 'each case produced a distinct reason');
  for (const r of produced) assert.ok(END_REASONS.has(r), `${r} would be logged as unknown`);
});

test.after(() => rm(dataDir, { recursive: true, force: true }));


test('a barge-in rides the same rail, carrying why it fired and what it heard', async () => {
  const rec = turnRecord({
    reason: 'barge-in', surface: 'barge', heard: true, ms: 0, restarts: 0,
    why: '3 words Nova never said', text: 'no wait the site visit moved',
  }, 'iPhone');
  assert.equal(rec.reason, 'barge-in');
  assert.equal(rec.surface, 'barge');
  assert.equal(rec.why, '3 words Nova never said');
  assert.equal(rec.text, 'no wait the site visit moved');
});

test('the excerpt and the reason are clamped, and absent when not sent', async () => {
  const long = turnRecord({ reason: 'barge-in', why: 'w'.repeat(400), text: 't'.repeat(400) });
  assert.equal(long.why.length, 120);
  assert.equal(long.text.length, 80);
  const plain = turnRecord({ reason: 'hold', surface: 'voice' });
  assert.ok(!('why' in plain), 'an ordinary turn carries no excerpt of his speech');
  assert.ok(!('text' in plain));
});

// HOW QUICKLY HE HEARD SOMETHING (15 Oct 2026): one 'ask' row per question,
// carrying the ack, first-words and first-sound waits. Bounded like the rest.
test('an ask row carries its waits, its lane and its ack, each bounded', async () => {
  const rec = turnRecord({
    surface: 'ask', ms: 4100.4, restarts: 0, heard: true,
    ackMs: 612.6, firstTextMs: 2380, firstAudioMs: 3120,
    lane: 'coach-and-more-than-twelve', ackText: 'Checking your sleep this week. '.repeat(4), ackId: 'ask.check',
  }, 'Mozilla/5.0 (iPhone)');
  assert.equal(rec.surface, 'ask');
  assert.equal(rec.reason, 'unknown', 'an ask is not a turn ending: the closed vocabulary is unchanged');
  assert.equal(rec.ackMs, 613);
  assert.equal(rec.firstTextMs, 2380);
  assert.equal(rec.firstAudioMs, 3120);
  assert.equal(rec.lane, 'coach-and-mo');
  assert.equal(rec.ackText.length, 60);
  assert.equal(rec.ackId, 'ask.check');
});

test('a wait that is not a real number is dropped, never stored as a guess', async () => {
  const rec = turnRecord({ surface: 'ask', ackMs: -5, firstTextMs: 'fast', firstAudioMs: Infinity });
  assert.ok(!('ackMs' in rec));
  assert.ok(!('firstTextMs' in rec));
  assert.ok(!('firstAudioMs' in rec));
  assert.ok(!('firstAudioMs' in turnRecord({ surface: 'ask', firstAudioMs: 99 * 60_000 })), 'an hour-long "wait" is a clock fault');
  const plain = turnRecord({ reason: 'hold', surface: 'voice' });
  for (const k of ['ackMs', 'firstTextMs', 'firstAudioMs', 'lane', 'ackText', 'ackId']) assert.ok(!(k in plain), k);
});

// 18 Oct 2026: the pre-ask time, the first speakable text, the dropped count
test('the pacing fields ride the ask row, each bounded', () => {
  const rec = turnRecord({ surface: 'ask', preAskMs: 1840.6, firstSpeakableMs: 2100, droppedSentences: 2, preAskSlowest: 'prime:1840' });
  assert.equal(rec.preAskMs, 1841);
  assert.equal(rec.firstSpeakableMs, 2100);
  assert.equal(rec.droppedSentences, 2);
  assert.equal(rec.preAskSlowest, 'prime:1840');
  const bad = turnRecord({ surface: 'ask', preAskMs: -1, firstSpeakableMs: 99 * 60_000, droppedSentences: 1.5, preAskSlowest: 'x'.repeat(400) });
  for (const k of ['preAskMs', 'firstSpeakableMs', 'droppedSentences', 'preAskSlowest']) assert.ok(!(k in bad), k);
  assert.ok(!('droppedSentences' in turnRecord({ surface: 'ask', droppedSentences: 1e6 })));
  assert.equal(turnRecord({ surface: 'ask', droppedSentences: 0 }).droppedSentences, 0, 'none dropped is a fact worth keeping');
});

test('an ask row lands in the file like any other', async () => {
  await appendTurn({ surface: 'ask', ms: 900, heard: true, lane: 'reflex', firstTextMs: 40, firstAudioMs: 410 }, 'Macintosh');
  const last = readTurns().at(-1);
  assert.equal(last.surface, 'ask');
  assert.equal(last.lane, 'reflex');
  assert.equal(last.firstAudioMs, 410);
});

// 18 Oct 2026: two appends racing the same `turns.json.tmp` threw
// `ENOENT ... turns.json.tmp` 8 times in 14 days — whichever write renamed
// second found its tmp file already moved by the first. Every write now
// goes through one chain with its own tmp name; 20 concurrent appends must
// all survive.
test('20 concurrent appends race the same file and lose nothing', async () => {
  await rm(turnsFile, { force: true });
  const before = readTurns().length;
  await Promise.all(Array.from({ length: 20 }, (_, i) => (
    appendTurn({ reason: 'hold', ms: i, restarts: 0, heard: true, surface: 'voice' })
  )));
  const after = readTurns();
  assert.equal(after.length, before + 20, 'no write was clobbered by a sibling');
  const seen = new Set(after.map((t) => t.ms));
  for (let i = 0; i < 20; i++) assert.ok(seen.has(i), `turn ${i} is missing from the log`);
});

// THE NETWORK AGAINST THE MAIN THREAD (22 Nov 2026, src/turnNet.js): the
// phone's two clocks per request, the watchdog and the sync story ride the
// ask row. A contract: the client writes them, voiceTurns.js keeps them
// bounded, scripts/voice-latency.mjs reads them, and old rows still read.
const NET_ROW = {
  surface: 'ask', ms: 9100, heard: true, lane: 'nova', firstAudioMs: 8800,
  txRtMs: 8312.4, txNetMs: 331, txConnectMs: 0, txTlsMs: 0, txTtfbMs: 290,
  askRtMs: 1800, askNetMs: 60, askConnectMs: 410, askTlsMs: 220, askTtfbMs: 41,
  pollN: 14, pollNetN: 13, pollRtMaxMs: 4000, pollRtSumMs: 9800, pollNetMaxMs: 12,
  pollHeldMaxMs: 3990, pollHeldSumMs: 9600, pollConnectN: 1, pollConnectMaxMs: 380, pollTtfbMaxMs: 6,
  stallMaxMs: 2100, stallSumMs: 5400, sync: 'fallback', syncDeferred: 3, syncAborted: true,
};

test('the turn instrument round-trips through the file, every field bounded', async () => {
  await appendTurn(NET_ROW, 'Mozilla/5.0 (iPhone)');
  const last = readTurns().at(-1);
  assert.equal(last.txRtMs, 8312, 'rounded');
  for (const k of Object.keys(NET_ROW)) {
    if (['surface', 'ms', 'heard', 'lane', 'firstAudioMs', 'txRtMs'].includes(k)) continue;
    assert.deepEqual(last[k], NET_ROW[k], k);
  }
});

test('junk in the instrument fields is left off, never stored as a guess', () => {
  const rec = turnRecord({
    surface: 'ask', txRtMs: -1, txNetMs: 'fast', askRtMs: Infinity, askNetMs: 99 * 60_000,
    pollN: 1.5, pollNetN: -2, pollConnectN: 1e9, syncDeferred: '3', stallSumMs: 99 * 60_000,
    sync: 'everything', syncAborted: 'yes', pollHeldSumMs: 14 * 60_000,
  });
  for (const k of ['txRtMs', 'txNetMs', 'askRtMs', 'askNetMs', 'pollN', 'pollNetN', 'pollConnectN', 'syncDeferred', 'stallSumMs', 'sync', 'syncAborted']) assert.ok(!(k in rec), k);
  assert.equal(rec.pollHeldSumMs, 14 * 60_000, 'a sum over a turn may outlast ten minutes, not fifteen');
  assert.equal(turnRecord({ surface: 'ask', pollN: 0, syncDeferred: 0, sync: 'none' }).pollN, 0, 'no polls is a fact worth keeping');
  const plain = turnRecord({ reason: 'hold', surface: 'voice' });
  for (const k of ['pollN', 'sync', 'syncDeferred', 'stallMaxMs', 'askRtMs']) assert.ok(!(k in plain), k);
});

test('the latency script reads old rows and new rows, and prints the new columns', async () => {
  const { spawnSync } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  const script = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'scripts', 'voice-latency.mjs');
  const file = path.join(dataDir, 'latency-fixture.json');
  const old = turnRecord({ surface: 'ask', ms: 4000, heard: true, lane: 'nova', ackMs: 600, firstTextMs: 2000, firstAudioMs: 3000 }, 'Mozilla/5.0 (iPhone)');
  const fresh = turnRecord(NET_ROW, 'Mozilla/5.0 (iPhone)');
  await writeFile(file, JSON.stringify({ turns: [old] }), 'utf8');
  const before = spawnSync(process.execPath, [script, '--file', file], { encoding: 'utf8' });
  assert.equal(before.status, 0, before.stderr);
  assert.match(before.stdout, /no ask carries these numbers yet/);
  await writeFile(file, JSON.stringify({ turns: [old, fresh] }), 'utf8');
  const after = spawnSync(process.execPath, [script, '--file', file], { encoding: 'utf8' });
  assert.equal(after.status, 0, after.stderr);
  assert.match(after.stdout, /THE NETWORK AGAINST THE MAIN THREAD, 1 spoken ask\(s\) measured/);
  assert.match(after.stdout, /8312\/331/, 'the upload: what the code waited / what the network took');
  assert.match(after.stdout, /1800\/60/);
  assert.match(after.stdout, /fallback, 3 held, one called off/);
  assert.match(after.stdout, /2 ask\(s\)/, 'the old row still counts in the tables above');
});

const CLIP_ROW = {
  surface: 'ask', ms: 9000, heard: true, lane: 'leader', firstAudioMs: 8000, decodeDeadlineN: 1,
  ackFetchMs: 640.4, clip1FetchMs: 18800.2, clip1Bytes: 183456, clip1DecodeMs: 1500, clip1Decode: 'deadline',
  clip2FetchMs: 700, clip2Bytes: 91000, clip2DecodeMs: 35, clip2Decode: 'ok',
};

test('where a clip\'s time went: numbers and one closed word, each bounded', () => {
  const rec = turnRecord(CLIP_ROW, 'Mozilla/5.0 (iPhone)');
  assert.equal(rec.ackFetchMs, 640, 'rounded');
  assert.equal(rec.clip1FetchMs, 18800);
  assert.equal(rec.clip1Bytes, 183456);
  assert.equal(rec.clip1Decode, 'deadline');
  assert.equal(rec.clip2Decode, 'ok');
  const bad = turnRecord({ surface: 'ask', clip1FetchMs: -1, clip1Bytes: 9e9, clip1DecodeMs: 'x', clip1Decode: 'his words here', clip2Decode: 'ok; drop', ackFetchMs: 99 * 60_000 });
  for (const k of ['clip1FetchMs', 'clip1Bytes', 'clip1DecodeMs', 'clip1Decode', 'clip2Decode', 'ackFetchMs']) assert.ok(!(k in bad), k);
  const plain = turnRecord({ surface: 'ask', ms: 1 });
  for (const k of ['ackFetchMs', 'clip1FetchMs', 'clip1Decode', 'decodeDeadlineN']) assert.ok(!(k in plain), k);
});

test('the latency script prints where the audio time went', async () => {
  const { spawnSync } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  const script = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'scripts', 'voice-latency.mjs');
  const file = path.join(dataDir, 'latency-clips-fixture.json');
  const old = turnRecord({ surface: 'ask', ms: 4000, heard: true, lane: 'nova', firstAudioMs: 3000 }, 'Mozilla/5.0 (iPhone)');
  await writeFile(file, JSON.stringify({ turns: [old] }), 'utf8');
  const before = spawnSync(process.execPath, [script, '--file', file], { encoding: 'utf8' });
  assert.equal(before.status, 0, before.stderr);
  assert.match(before.stdout, /WHERE THE AUDIO TIME WENT: no ask carries these numbers yet/);
  await writeFile(file, JSON.stringify({ turns: [old, turnRecord(CLIP_ROW, 'Mozilla/5.0 (iPhone)')] }), 'utf8');
  const after = spawnSync(process.execPath, [script, '--file', file], { encoding: 'utf8' });
  assert.equal(after.status, 0, after.stderr);
  assert.match(after.stdout, /WHERE THE AUDIO TIME WENT, 1 spoken ask\(s\) measured/);
  assert.match(after.stdout, /18800 179K 1500 deadline/, 'the stalled clip: fetch, size, decode, outcome');
  assert.match(after.stdout, /700 89K 35/);
  assert.match(after.stdout, /decodes given up on: 1/);
});

test('the latency script prints every snapshot that started beside a turn', async () => {
  const { spawnSync } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  const script = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'scripts', 'voice-latency.mjs');
  const file = path.join(dataDir, 'latency-snaps-fixture.json');
  const old = turnRecord({ surface: 'ask', ms: 4000, heard: true, lane: 'nova', firstAudioMs: 3000 }, 'Mozilla/5.0 (iPhone)');
  await writeFile(file, JSON.stringify({ turns: [old] }), 'utf8');
  const before = spawnSync(process.execPath, [script, '--file', file], { encoding: 'utf8' });
  assert.equal(before.status, 0, before.stderr);
  assert.match(before.stdout, /SNAPSHOTS BESIDE THE TURN: no ask carries these numbers yet/);
  const fresh = turnRecord({ surface: 'ask', ms: 9000, heard: true, lane: 'leader', firstAudioMs: 8000, snapN: 2, snapFullN: 1, snapMaxMs: 6950, snapSumMs: 7100,
    snaps: [{ trigger: 'resume', full: true, startMs: 120, ms: 6950 }, { trigger: 'event', full: false, startMs: 1500, ms: 150, open: true }] }, 'Mozilla/5.0 (iPhone)');
  await writeFile(file, JSON.stringify({ turns: [old, fresh] }), 'utf8');
  const after = spawnSync(process.execPath, [script, '--file', file], { encoding: 'utf8' });
  assert.equal(after.status, 0, after.stderr);
  assert.match(after.stdout, /SNAPSHOTS BESIDE THE TURN, 1 spoken ask\(s\) measured; 1 had one start/);
  assert.match(after.stdout, /resume F @120 6950ms; event s @1500 150ms\*/);
  assert.match(after.stdout, /by trigger: /);
});

test('the decode-deadline count is a bounded whole number and nothing else', () => {
  assert.equal(turnRecord({ surface: 'ask', decodeDeadlineN: 2 }).decodeDeadlineN, 2);
  assert.equal(turnRecord({ surface: 'ask', decodeDeadlineN: 0 }).decodeDeadlineN, 0);
  for (const bad of [-1, 1.5, '2', 99999, null]) assert.ok(!('decodeDeadlineN' in turnRecord({ surface: 'ask', decodeDeadlineN: bad })), String(bad));
});

// THE EFFORT THE ANSWER RAN AT (5 Dec 2026): a spoken Leader turn runs one
// step under his board, or at its kept process's level, so the receipt says
// which; one closed word, the same set the model board offers.
test('an ask row carries the effort its answer ran at, one closed word and nothing else', async () => {
  const { TURN_EFFORTS } = await import('../lib/voiceTurns.js');
  const { EFFORT_LEVELS } = await import('../lib/modelPrefs.js');
  assert.deepEqual([...TURN_EFFORTS], EFFORT_LEVELS, 'the receipt and the board name the same levels');
  for (const e of EFFORT_LEVELS) assert.equal(turnRecord({ surface: 'ask', lane: 'leader', effort: e }).effort, e);
  for (const bad of ['extreme', 'LOW', '', null, 3, { level: 'low' }]) assert.ok(!('effort' in turnRecord({ surface: 'ask', effort: bad })), String(bad));
  assert.ok(!('effort' in turnRecord({ surface: 'ask', lane: 'reflex' })), 'a reflex answer ran no model: nothing to say');
  await appendTurn({ surface: 'ask', ms: 9900, heard: true, lane: 'leader', effort: 'low', firstAudioMs: 6100 }, 'Mozilla/5.0 (iPhone)');
  assert.equal(readTurns().at(-1).effort, 'low');
  // the path: the poll hands over job.effort (both shapes, the driving one
  // too), the phone keeps the first it sees and posts it with the receipt
  const route = await readFile(new URL('../routes/claudeCode.js', import.meta.url), 'utf8');
  assert.match(route, /const effort = typeof job\.effort === 'string' \? job\.effort : null;/);
  assert.equal((route.match(/, effort \}\);/g) || []).length, 2, 'both poll responses carry it');
  const app = await readFile(new URL('../../src/App.jsx', import.meta.url), 'utf8');
  assert.equal((app.match(/if \(turn && !turn\.effort && job\.effort\) turn\.effort = job\.effort;/g) || []).length, 2, 'from a partial or the finished answer');
  assert.match(app, /\.\.\.\(turn\.effort \? \{ effort: turn\.effort \} : \{\}\),\n\s*\}\);\n\s*\/\/ the turn is over; what it held back may run/);
});
