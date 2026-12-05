import { readFileSync, existsSync } from 'node:fs';
import { mkdir, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PLACES } from '../../src/where.js';
import { TRIGGERS, ENDED_BY, SURFACES as LISTEN_SURFACES } from '../../src/listenRules.js';

// ---------------------------------------------------------------------------
// WHY HIS TURN ENDED — the receipt, not analytics.
//
// 12 Sep, driving, on cellular: "when I first tried explaining with my ramble
// it somehow thought that I was finished talking even though I did not pause
// while speaking." Three different things could have done that — the
// two-minute cap, a restart that threw and submitted, or the wake word
// fighting dictation for the microphone — and there was no way to tell which,
// because nothing on either side of the wire wrote down what happened.
//
// So every held turn now closes with a line here: when it ended, why, how long
// it ran, how many engines it burned through, and whether it ever heard a
// word. The next time he says "it cut me off", the answer is a record instead
// of a theory.
//
// It is deliberately small and deliberately dumb: last 500 turns, one file, no
// aggregation, nothing reads it but a person. Nothing in Nova behaves
// differently because of what is in here.
// ---------------------------------------------------------------------------

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataRoot = () => process.env.NOVA_DATA_DIR || path.join(__dirname, '..', 'data');
const TURNS_DIR = () => path.join(dataRoot(), 'voice');
const TURNS_PATH = () => path.join(TURNS_DIR(), 'turns.json');

// A receipt nobody can read is not a receipt, so the vocabulary is closed and
// anything unrecognised is stored as 'unknown' rather than as whatever the
// client happened to send. These are turnEnd.js's reasons, and the two names
// must move together.
// 'barge-in' is not a turn ENDING — it is a turn starting because he talked
// over Nova. It rides the same rail because it answers the same question, and
// because the two are read together: a barge-in immediately followed by a turn
// that heard nothing is the signature of a FALSE one (Nova cut itself off on
// its own echo, and there was no one there).
// 'tap', 'hidden', 'mic-timeout' (18 Oct 2026): his own tap (it was logged as
// 'engine', which read as the engine failing), the screen going away mid-turn
// (lock, app switch), and a microphone that never opened (src/useDictation.js).
// 'barge-skip' (1 Nov 2026): Nova's own ears read his voice over Nova's and
// judged it NOT him (echo, the room, one stray word); src/bargeListen.js. Not
// a turn either: with it, a phone that never barges can be told from one
// that never hears.
export const END_REASONS = new Set(['hold', 'lead', 'cap-idle', 'cap-absolute', 'restart-limit', 'engine', 'barge-in', 'barge-skip', 'tap', 'hidden', 'mic-timeout', 'unknown']);
// 'ask' (15 Oct 2026): one row per question sent, carrying how long he waited
// for the ack, the first words and the first sound (scripts/voice-latency.mjs
// reads them back). Its `reason` is 'unknown': an ask is not a turn ending.
// One list, src/listenRules.js.
const SURFACES = new Set(LISTEN_SURFACES);
// what the level meter thought, for a turn heard by Nova's own ears (vad.js)
const VAD_STATES = new Set(['heard', 'silent', 'blind']);

export const MAX_TURNS = 500;

// THE LISTENING RECEIPT (18 Oct 2026). The audit of 48 iPhone turns could not
// tell a mic Nova opened by itself from one he opened, a tap from the clock,
// or a mic that never opened from one that heard silence, without joining
// three logs by timestamp. These fields say it on the row. Each is a closed
// set or a bounded number; anything else is left off, never stored as a
// guess. The vocabularies are src/listenRules.js's and move with it.
const TRIGGER_SET = new Set(TRIGGERS);
const ENDED_BY_SET = new Set(ENDED_BY);
const TX_STATUS = new Set(['ok', 'empty', 'error', 'skipped', 'none']);
const AUDIO_SESSIONS = new Set(['auto', 'playback', 'play-and-record', 'transient', 'transient-solo', 'ambient', 'unsupported']);
const CAUSES = new Set(['empty-capture', 'hidden', 'mic-timeout', 'blind-draft']);
const TURN_MAX_MS = 900_000;   // turnEnd.js maxSpeakingMs: no turn runs longer
const boundedMs = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= TURN_MAX_MS ? Math.round(v) : undefined);
export function listenFields(body = {}) {
  const out = {};
  if (TRIGGER_SET.has(body.trigger)) out.trigger = body.trigger;
  if (ENDED_BY_SET.has(body.endedBy)) out.endedBy = body.endedBy;
  // null is a fact here: the microphone never opened
  if (body.micOpenMs === null) out.micOpenMs = null;
  else if (boundedMs(body.micOpenMs) !== undefined) out.micOpenMs = boundedMs(body.micOpenMs);
  // tailMs (9 Nov 2026): his last sound → the recorder stopping, the hold he sat through
  for (const k of ['recMs', 'blindMs', 'tailMs']) if (boundedMs(body[k]) !== undefined) out[k] = boundedMs(body[k]);
  if (body.firstSoundMs === null) out.firstSoundMs = null;
  else if (boundedMs(body.firstSoundMs) !== undefined) out.firstSoundMs = boundedMs(body.firstSoundMs);
  if (typeof body.peak === 'number' && Number.isFinite(body.peak) && body.peak >= 0) out.peak = Math.round(Math.min(1, body.peak) * 10000) / 10000;
  if (TX_STATUS.has(body.txStatus)) out.txStatus = body.txStatus;
  if (Number.isInteger(body.txChars) && body.txChars >= 0 && body.txChars <= 100_000) out.txChars = body.txChars;
  if (typeof body.txDropped === 'string' && body.txDropped) out.txDropped = body.txDropped.slice(0, 60);
  if (AUDIO_SESSIONS.has(body.audioSession)) out.audioSession = body.audioSession;
  if (typeof body.novaSpeaking === 'boolean') out.novaSpeaking = body.novaSpeaking;
  if (typeof body.hidden === 'boolean') out.hidden = body.hidden;
  if (CAUSES.has(body.cause)) out.cause = body.cause;
  // A DEAF TURN, DIAGNOSED (29 Oct 2026): how many reads of the clip decided a
  // blind turn, how long the page's own clock was frozen, which meter heard
  // him, what the shared audio graph was doing when it went deaf, and whether
  // the phone handed over a muted microphone
  if (Number.isInteger(body.blindReads) && body.blindReads >= 0 && body.blindReads <= 1000) out.blindReads = body.blindReads;
  if (boundedMs(body.stallMs) !== undefined && body.stallMs > 0) out.stallMs = boundedMs(body.stallMs);
  // WHAT THE SCREEN DID (11 Nov 2026, src/afterPaint.js): the listen's start to
  // its first drawn frame, and the longest gap between frames in the 2.5 s
  // after. Zero is a real reading here (a frame drawn at once), so it is kept.
  for (const k of ['paintMs', 'gapMs']) if (boundedMs(body[k]) !== undefined) out[k] = boundedMs(body[k]);
  if (METERS.has(body.meter)) out.meter = body.meter;
  if (GRAPH_STATES.has(body.graphAtBlind)) out.graphAtBlind = body.graphAtBlind;
  if (body.muted === true) out.muted = true;
  // THE WARM MICROPHONE (src/warmMic.js): did this turn record on the stream
  // the last turn kept, which microphone it was, and what the end of the turn
  // decided about keeping it (warmDecision's closed set of reasons)
  if (typeof body.micReused === 'boolean') out.micReused = body.micReused;
  if (body.micReopened === true) out.micReopened = true;
  if (MIC_ROUTES.has(body.micRoute)) out.micRoute = body.micRoute;
  if (MIC_KEPT.has(body.micKept)) out.micKept = body.micKept;
  // HE CUT IN (1 Nov 2026, src/interruptTurn.js): this ask carried the note
  // of a reply he cut into; and, on a barge row, how much of what was heard
  // was Nova's own words (bargeIn.echoScore, 0..1)
  if (body.interrupted === true) out.interrupted = true;
  if (typeof body.echo === 'number' && Number.isFinite(body.echo) && body.echo >= 0 && body.echo <= 1) out.echo = Math.round(body.echo * 100) / 100;
  return out;
}
const MIC_ROUTES = new Set(['builtin', 'bluetooth', 'unknown']);
const MIC_KEPT = new Set(['conversation', 'off', 'ended', 'muted', 'hidden', 'not-conversing', 'not-his', 'bluetooth', 'none']);
const METERS = new Set(['shared', 'own', 'none']);
const GRAPH_STATES = new Set(['running', 'suspended', 'interrupted', 'closed', 'none']);

// THE LISTENING TABLE (scripts/voice-latency.mjs): per trigger, how often the
// mic heard him, how the turns ended, and how long the mic took to open.
// Turns only (not asks, not barge-ins). `deaf` is the health count: turns
// that heard nothing, leaving out the mics Nova opened by itself ('auto',
// 'reply-window'), where silence is usually him having nothing to add, and
// the turns he ended with a tap.
const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor((s.length - 1) / 2)];
};
export function listeningTable(turns = []) {
  const rows = turns.filter((t) => t && (t.surface === 'voice' || t.surface === 'presence'));
  const by = new Map();
  for (const t of rows) {
    const k = t.trigger || '?';
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(t);
  }
  const groups = [...by.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([trigger, ts]) => {
    const endedBy = {};
    for (const t of ts) { const e = t.endedBy || '?'; endedBy[e] = (endedBy[e] || 0) + 1; }
    const opens = ts.map((t) => t.micOpenMs).filter((v) => Number.isFinite(v));
    return {
      trigger,
      n: ts.length,
      heard: ts.filter((t) => t.heard).length,
      endedBy,
      micOpenMedianMs: median(opens),
      neverOpened: ts.filter((t) => t.micOpenMs === null).length,
    };
  });
  const deaf = rows.filter((t) => !t.heard && t.trigger !== 'auto' && t.trigger !== 'reply-window' && t.endedBy !== 'tap').length;
  return { turns: rows.length, deaf, groups };
}

export function readTurns() {
  const file = TURNS_PATH();
  if (!existsSync(file)) return [];
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8'));
    return Array.isArray(raw?.turns) ? raw.turns : [];
  } catch {
    // a half-written file must not take the voice endpoint down with it
    return [];
  }
}

// preAskMs (18 Oct 2026): his words back from the Mac → the ask leaving the
// phone, client time. firstSpeakableMs: → the first text that is not a
// withheld VIS line or document body (src/App.jsx attachAskPoll).
const LATENCY_FIELDS = ['ackMs', 'firstTextMs', 'firstAudioMs', 'preAskMs', 'firstSpeakableMs'];
// a wait longer than ten minutes is not a wait he sat through; it is a clock fault
const LATENCY_MAX_MS = 10 * 60_000;
function latency(body) {
  const out = {};
  for (const k of LATENCY_FIELDS) {
    const v = body[k];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= LATENCY_MAX_MS) out[k] = Math.round(v);
  }
  return out;
}

// THE NETWORK AGAINST THE MAIN THREAD (22 Nov 2026, src/turnNet.js). On the
// ask row of a spoken turn: for the transcribe upload and the ask, the time
// the code waited (RtMs) and the network's own time for that request (NetMs),
// with connect, TLS and time to first byte when the server allowed the
// browser to read them; for the polls until the first reply, a count and the
// worst and summed waits; the 100 ms watchdog's worst and summed lateness;
// and what refreshed beside the turn. Numbers and one closed word only; a
// value that is not a bounded, non-negative number is left off, never kept as
// a guess. Rows from before 22 Nov carry none of them and read as before.
const NET_ONE_MS = ['txRtMs', 'txNetMs', 'txConnectMs', 'txTlsMs', 'txTtfbMs', 'askRtMs', 'askNetMs', 'askConnectMs', 'askTlsMs', 'askTtfbMs', 'pollRtMaxMs', 'pollNetMaxMs', 'pollHeldMaxMs', 'pollConnectMaxMs', 'pollTtfbMaxMs', 'stallMaxMs', 'ackFetchMs', 'clip1FetchMs', 'clip1DecodeMs', 'clip2FetchMs', 'clip2DecodeMs'];
const NET_SUM_MS = ['pollRtSumMs', 'pollHeldSumMs', 'stallSumMs'];
const NET_COUNTS = ['pollN', 'pollNetN', 'pollConnectN', 'syncDeferred', 'decodeDeadlineN'];
// a spoken clip is a few hundred KB; fifty million bytes is a fault, not a clip
const NET_BYTES = ['clip1Bytes', 'clip2Bytes'];
const CLIP_BYTES_MAX = 50_000_000;
export const CLIP_DECODES = new Set(['ok', 'deadline', 'failed', 'nofetch']);
const NET_WORDS = ['clip1Decode', 'clip2Decode'];
// EVERY SNAPSHOT THAT STARTED BESIDE THE TURN (5 Dec 2026, src/snapshotLog.js):
// how many requests of /api/snapshot began between the ask leaving and the
// first sound, how many were whole, the slowest and the summed time, and the
// first eight itemised: the trigger (a closed word), whole or not, when it
// started after the ask, and how long it ran. A zero count is kept: "none
// started" is a finding. Numbers and closed words only.
export const SNAP_TRIGGERS = new Set(['boot', 'resume', 'timer', 'watchdog', 'online', 'outbox', 'event', 'owed', 'fallback', 'retry', 'action', 'other']);
const SNAP_LIST_MAX = 8;
function snapFields(body) {
  const out = {};
  for (const k of ['snapN', 'snapFullN']) if (Number.isInteger(body[k]) && body[k] >= 0 && body[k] <= 1000) out[k] = body[k];
  for (const k of ['snapMaxMs', 'snapSumMs']) {
    const v = body[k];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= TURN_MAX_MS) out[k] = Math.round(v);
  }
  if (Array.isArray(body.snaps)) {
    const list = [];
    for (const s of body.snaps.slice(0, SNAP_LIST_MAX)) {
      if (!s || typeof s !== 'object') continue;
      const startMs = boundedMs(s.startMs);
      const ms = boundedMs(s.ms);
      if (startMs === undefined || ms === undefined) continue;
      list.push({ trigger: SNAP_TRIGGERS.has(s.trigger) ? s.trigger : 'other', full: s.full === true, startMs, ms, ...(s.open === true ? { open: true } : {}) });
    }
    if (list.length) out.snaps = list;
  }
  return out;
}
export const SYNC_STORIES = new Set(['none', 'slices', 'snapshot', 'fallback']);
// THE EFFORT THE ANSWER RAN AT (5 Dec 2026): the thinking level of the process
// that wrote it, from the poll (job.effort). A spoken Leader turn runs one
// step under his board, or at its kept process's level (claudeCode.js
// leaderTurnEffort), so the board alone cannot say what a turn ran at. The
// closed set is modelPrefs.js EFFORT_LEVELS (voiceTurns.test.js holds them
// equal); anything else is left off.
export const TURN_EFFORTS = new Set(['low', 'medium', 'high', 'xhigh', 'max']);
export const NET_FIELDS = [...NET_ONE_MS, ...NET_SUM_MS, ...NET_COUNTS, ...NET_BYTES, ...NET_WORDS, 'snapN', 'snapFullN', 'snapMaxMs', 'snapSumMs', 'snaps', 'sync', 'syncAborted'];
export function netFields(body = {}) {
  const out = {};
  const ms = (v, cap) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= cap ? Math.round(v) : undefined);
  for (const k of NET_ONE_MS) { const v = ms(body[k], LATENCY_MAX_MS); if (v !== undefined) out[k] = v; }
  // a sum over a whole turn may outlast one wait, never the longest turn
  for (const k of NET_SUM_MS) { const v = ms(body[k], TURN_MAX_MS); if (v !== undefined) out[k] = v; }
  for (const k of NET_COUNTS) if (Number.isInteger(body[k]) && body[k] >= 0 && body[k] <= 10_000) out[k] = body[k];
  for (const k of NET_BYTES) { const v = ms(body[k], CLIP_BYTES_MAX); if (v !== undefined) out[k] = v; }
  for (const k of NET_WORDS) if (CLIP_DECODES.has(body[k])) out[k] = body[k];
  if (SYNC_STORIES.has(body.sync)) out.sync = body.sync;
  if (body.syncAborted === true) out.syncAborted = true;
  Object.assign(out, snapFields(body));
  return out;
}

// One turn in. Everything is clamped here rather than trusted: this is written
// by a browser, and a receipt that can be made enormous is a receipt that
// fills his disk.
export function turnRecord(body = {}, ua = '') {
  const reason = END_REASONS.has(body.reason) ? body.reason : 'unknown';
  const ms = Number.isFinite(body.ms) ? Math.max(0, Math.round(body.ms)) : 0;
  const restarts = Number.isFinite(body.restarts) ? Math.max(0, Math.round(body.restarts)) : 0;
  return {
    at: new Date().toISOString(),
    reason,
    ms,
    restarts,
    heard: !!body.heard,
    surface: SURFACES.has(body.surface) ? body.surface : 'voice',
    preset: typeof body.preset === 'string' ? body.preset.slice(0, 24) : '',
    // WHY, and WHAT IT HEARD. A false barge-in cannot be diagnosed from a count:
    // the useful question is whether it misheard Nova's own echo or a passenger,
    // and only the words answer that. Kept short, kept on his own Mac, in his
    // own data directory, and deletable like any other file in it — a deliberate
    // trade for being able to fix this rather than guess at it.
    ...(typeof body.why === 'string' && body.why ? { why: body.why.slice(0, 120) } : {}),
    ...(typeof body.text === 'string' && body.text ? { text: body.text.slice(0, 80) } : {}),
    // WHICH EARS. 'nova' = recorded and transcribed on the Mac (src/recorder.js);
    // absent = the browser's own engine, as every turn before 25 Sep was. Read
    // by device AND engine: the whole point is to see whether the recording
    // path hears him on the phone where the engine never did.
    ...(body.engine === 'nova' ? {
      engine: 'nova',
      vad: VAD_STATES.has(body.vad) ? body.vad : 'unknown',
      bytes: Number.isFinite(body.bytes) ? Math.max(0, Math.round(body.bytes)) : 0,
      ...(Number.isFinite(body.txMs) ? { txMs: Math.max(0, Math.round(body.txMs)) } : {}),
    } : {}),
    // what opened and closed the mic, and what the capture held (listenFields)
    ...listenFields(body),
    // HOW QUICKLY HE HEARD SOMETHING (15 Oct 2026, his E.V. note): ms after
    // the ask left the device until the ack started playing, the first
    // words of the reply arrived, and the reply's first sentence was heard.
    // A value that is not a finite, non-negative number is dropped, never
    // stored as a guess.
    ...latency(body),
    ...netFields(body),
    ...(typeof body.lane === 'string' && body.lane ? { lane: body.lane.slice(0, 12) } : {}),
    ...(TURN_EFFORTS.has(body.effort) ? { effort: body.effort } : {}),
    ...(typeof body.ackText === 'string' && body.ackText ? { ackText: body.ackText.slice(0, 60) } : {}),
    ...(typeof body.ackId === 'string' && body.ackId ? { ackId: body.ackId.slice(0, 40) } : {}),
    // WHERE HE WAS (src/where.js): the closed set only, so voice-latency can
    // group by it; anything else is left off rather than stored as a guess
    ...(PLACES.includes(body.place) ? { place: body.place } : {}),
    // THE SENTENCES HE SAW BUT DID NOT HEAR (18 Oct 2026): shown as text
    // after the engine refused them twice. A count, bounded; and the slowest
    // step before the ask left ("prime:1840"), only in its own small shape.
    ...(Number.isInteger(body.droppedSentences) && body.droppedSentences >= 0 && body.droppedSentences <= 500 ? { droppedSentences: body.droppedSentences } : {}),
    ...(typeof body.preAskSlowest === 'string' && /^[a-z]{1,12}:\d{1,6}$/.test(body.preAskSlowest) ? { preAskSlowest: body.preAskSlowest } : {}),
    ua: String(body.ua || ua || '').slice(0, 200),
  };
}

// Two turns can land in the same tick (a barge-in racing the turn it cut
// off): both used to read-modify-write the SAME `turns.json.tmp`, and
// whichever renamed second found its own tmp file already moved — ENOENT.
// Every write now goes through one chain (one writer at a time, the way
// acks.js serialises its ledger) and gets its own tmp name, so a crash
// mid-write never collides with the next call.
let writing = Promise.resolve();
let tmpCounter = 0;

export async function appendTurn(body, ua) {
  const record = turnRecord(body, ua);
  const job = writing.then(async () => {
    const next = [...readTurns(), record].slice(-MAX_TURNS);
    await mkdir(TURNS_DIR(), { recursive: true });
    const tmp = `${TURNS_PATH()}.${process.pid}.${Date.now()}.${tmpCounter++}.tmp`;
    await writeFile(tmp, JSON.stringify({ turns: next }, null, 2), 'utf8');
    await rename(tmp, TURNS_PATH());
    return record;
  });
  writing = job.then(() => {}, () => {});
  return job;
}
