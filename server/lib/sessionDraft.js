import { readFile, writeFile, mkdir, rename, unlink } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWriteLock } from './vaultStateFile.js';
import { mergeWatch, tickedCount } from '../../src/sessionMerge.js';

// Server-side mirror of the in-progress workout session. The device copy
// (localStorage) is first line; this is the belt-and-braces second line that
// survives storage eviction, reinstalls, and reconnect cycles — after logged
// progress was lost repeatedly, "the draft can't be lost" became a hard
// requirement. Operational state, data/ not vault: the finished session still
// lands in the vault like always.
//
// DISCARD IS UNDOABLE (19 Aug, the hard way). A discard used to unlink the
// draft outright — the one write in Nova with no undo, against the standing
// doctrine that everything writeable is undoable. It cost Hayden a live
// workout: his phone's tab had been reclaimed, it asked the server for its
// safety net, and the safety net had been deleted. Clearing now ARCHIVES
// the draft (kept ARCHIVE_KEEP_MS) so any discard — his, mine, a stray tap —
// is recoverable from the Train screen or GET/POST …/session-draft/discarded.
//
// THE GHOST-SESSION RACE: the client debounces draft uploads by 1.5s.
// Discarding cancels the PENDING timer, but an upload already on the wire
// can land after the clear and resurrect a dead session on every device.
// The archive carries clearedAt, and a save whose state was captured
// strictly before it is dropped as a stale echo.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataRoot = () => path.join(process.env.NOVA_DATA_DIR || path.join(__dirname, '..', 'data'));
const DRAFT_PATH = () => path.join(dataRoot(), 'session-draft.json');
const ARCHIVE_PATH = () => path.join(dataRoot(), 'session-draft.discarded.json');
const KEEP_MS = 7 * 24 * 3600_000; // same 7-day draft window as the client
const ARCHIVE_KEEP_MS = 7 * 24 * 3600_000;

const tickedIn = (ws) => (ws?.exercises || []).reduce((n, e) => n + (e.sets || []).filter((s) => s.done).length, 0);

async function readArchive() {
  try { return JSON.parse(await readFile(ARCHIVE_PATH(), 'utf8')); } catch { return null; }
}

// TWO WRITERS SINCE THE WATCH (23 Dec 2026): the phone sends its whole copy, the
// wrist sends one set. Every read-then-write below runs one at a time, and a
// phone's copy is merged with what the wrist logged (src/sessionMerge.js).
const locked = createWriteLock();
async function writeDraft(draft) {
  await mkdir(dataRoot(), { recursive: true });
  const tmp = DRAFT_PATH() + '.tmp';
  await writeFile(tmp, JSON.stringify(draft, null, 2), 'utf8');
  await rename(tmp, DRAFT_PATH());
}
const endOf = (a) => (a?.reason === 'finished' && a.startedAt ? { startedAt: a.startedAt, by: a.by || null, sessionId: a.sessionId || null, routineName: a.routineName || null, ticked: a.ticked || 0, missed: a.missed || [], at: a.clearedAt } : null);

/** The last workout that was finished, so the other device can put its copy down. */
export async function lastFinish({ within = 12 * 3600_000, now = Date.now() } = {}) {
  const end = endOf(await readArchive());
  return end && now - end.at < within ? end : null;
}

/** Change the live session in place: `fn(session)` returns the next one. Null when there is none. */
export async function editSessionDraft(fn) {
  return locked(async () => {
    const draft = await getSessionDraft();
    if (!draft?.workoutSession) return null;
    const next = await fn(draft.workoutSession);
    if (!next || next === draft.workoutSession) return draft;
    const out = { ...draft, workoutSession: next, savedAt: Date.now(), capturedAt: Date.now() };
    await writeDraft(out);
    return out;
  });
}

// capturedAt: when the CLIENT snapshotted this state (its savedAt), so an
// in-flight echo of a pre-discard state identifies itself. Absent (older
// clients) falls back to arrival time — the race stays possible for them
// but nothing breaks.
export function saveSessionDraft(body) { return locked(() => saveNow(body)); }
async function saveNow({ workoutSession, editingSessionId, capturedAt } = {}) {
  if (!workoutSession || !Array.isArray(workoutSession.exercises)) throw new Error('a session draft needs exercises');
  const captured = Number(capturedAt) || Date.now();
  const archive = await readArchive();
  // strictly BEFORE: an echo's state predates the discard tap by design;
  // a same-instant capture is a genuinely new session and must save
  if (archive?.clearedAt && archive.reason !== 'replaced' && captured < archive.clearedAt) {
    return { saved: false, dropped: 'a deliberate clear is newer than this state — stale echo ignored' };
  }
  // finished on the other device: a copy still open here must not bring it back
  const end = endOf(archive);
  if (end && !editingSessionId && end.startedAt === workoutSession.startedAt) return { saved: false, ended: end };
  await mkdir(dataRoot(), { recursive: true });
  // A DIFFERENT SESSION NEVER WRITES OVER LOGGED WORK UNARCHIVED (26 Sep 2026).
  // A Begin tap after a reload built a fresh session over a recovered one; the
  // next upload replaced the server copy and ten minutes of ticked sets had no
  // copy anywhere. Now the old one is archived first and Train offers it back.
  const prior = await getSessionDraft();
  if (prior?.workoutSession && prior.workoutSession.startedAt !== workoutSession.startedAt && tickedIn(prior.workoutSession) > 0) {
    await writeFile(ARCHIVE_PATH(), JSON.stringify({ ...prior, clearedAt: Date.now(), reason: 'replaced' }, null, 2), 'utf8');
  }
  const merged = mergeWatch(workoutSession, prior?.workoutSession);
  const draft = { workoutSession: merged, editingSessionId: editingSessionId || null, savedAt: Date.now(), capturedAt: captured };
  await writeDraft(draft);
  // the phone had not seen a set his wrist logged: it gets the joined copy back
  return { saved: true, savedAt: draft.savedAt, ...(merged !== workoutSession ? { workoutSession: merged } : {}) };
}

export async function getSessionDraft() {
  if (!existsSync(DRAFT_PATH())) return null;
  try {
    const draft = JSON.parse(await readFile(DRAFT_PATH(), 'utf8'));
    if (!draft?.workoutSession || Date.now() - (draft.savedAt || 0) > KEEP_MS) return null;
    return draft;
  } catch {
    return null; // corrupt draft — the client's own copy is still first line
  }
}

// The discarded draft, if one is still inside the recovery window and
// actually holds logged work (an untouched session isn't worth offering).
//
// A FINISH IS NOT A DISCARD. Every clear used to archive as a discard, so a
// workout he had just saved came back a minute later as "DISCARDED WORKOUT —
// STILL RECOVERABLE" for seven days — which read as Nova having lost or
// duplicated it. The clear now carries its reason; and because older
// tombstones carry none, `sessions` (the vault's saved sessions, passed by
// the route) lets a legacy archive be recognised as a finish: a saved
// session of the same routine within half an hour of the clear IS that
// workout, safely in the vault.
const FINISH_MATCH_MS = 30 * 60_000;
export async function getDiscardedDraft({ sessions = [] } = {}) {
  const a = await readArchive();
  if (!a?.workoutSession || Date.now() - (a.clearedAt || 0) > ARCHIVE_KEEP_MS) return null;
  if (a.reason === 'finished') return null;
  const ticked = (a.workoutSession.exercises || []).reduce((n, e) => n + (e.sets || []).filter((s) => s.done).length, 0);
  if (!ticked) return null;
  const saved = (sessions || []).some((s) => {
    const sameRoutine = (s.routineId && s.routineId === a.workoutSession.routineId) || (s.routineName && s.routineName === a.workoutSession.routineName);
    const at = new Date(s.finishedAt || 0).getTime();
    return sameRoutine && at && Math.abs(at - a.clearedAt) < FINISH_MATCH_MS;
  });
  if (saved) return null; // it was a finish that predates the reason stamp
  return { ...a, tickedSets: ticked };
}

// reason: 'finished' (the session was saved — the archive is only the echo
// tombstone) or 'discarded' (recoverable for a week). Unknown → discarded,
// the safe side.
export function clearSessionDraft(opts) { return locked(() => clearNow(opts)); }
async function clearNow({ reason, by = null, sessionId = null, missed = [] } = {}) {
  const draft = await getSessionDraft();
  // the other device already finished it: this clear is that device's copy being
  // put down, and must not wipe the note that says what was finished
  if (!draft && reason === 'finished' && endOf(await readArchive())) return { cleared: true, recoverable: false };
  const ws = draft?.workoutSession;
  const end = reason === 'finished' && ws ? { startedAt: ws.startedAt, routineName: ws.routineName, ticked: tickedCount(ws), by, ...(sessionId ? { sessionId } : {}), ...(missed.length ? { missed } : {}) } : {};
  try { await unlink(DRAFT_PATH()); } catch { /* already gone */ }
  try {
    await mkdir(dataRoot(), { recursive: true });
    // the archive doubles as the tombstone — one file, one truth
    await writeFile(ARCHIVE_PATH(), JSON.stringify({ ...(draft || {}), ...end, clearedAt: Date.now(), reason: reason === 'finished' ? 'finished' : 'discarded' }, null, 2), 'utf8');
  } catch { /* best-effort — worst case is the old race, not a new failure */ }
  return { cleared: true, recoverable: !!draft && reason !== 'finished' };
}

// Undo a discard: the archived draft becomes the live draft again.
export function restoreDiscardedDraft() { return locked(restoreNow); }
async function restoreNow() {
  const a = await getDiscardedDraft();
  if (!a) throw new Error('no discarded workout is available to restore');
  await mkdir(dataRoot(), { recursive: true });
  const current = await getSessionDraft();
  const draft = { workoutSession: a.workoutSession, editingSessionId: a.editingSessionId || null, savedAt: Date.now(), capturedAt: Date.now() };
  const tmp = DRAFT_PATH() + '.tmp';
  await writeFile(tmp, JSON.stringify(draft, null, 2), 'utf8');
  await rename(tmp, DRAFT_PATH());
  // a restore is a swap when the current draft holds logged sets of its own
  if (current?.workoutSession && tickedIn(current.workoutSession) > 0) {
    await writeFile(ARCHIVE_PATH(), JSON.stringify({ ...current, clearedAt: Date.now(), reason: 'replaced' }, null, 2), 'utf8');
  } else {
    await unlink(ARCHIVE_PATH()).catch(() => {}); // restored — no longer discarded
  }
  return draft;
}
