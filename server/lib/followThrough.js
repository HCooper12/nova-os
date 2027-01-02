// FOLLOW THROUGH: A FINISHED JOB COMES BACK TO THE CONVERSATION (1 Jan 2027).
//
// On 29 Dec 2026 he pasted a reel link in the chat and asked Nova to watch it.
// The Watcher took the job, finished 1 minute 42 seconds later and filed its
// read. Nothing was ever written back into the conversation, and no
// notification could reach his phone, so from his side Nova had dropped it:
// "it never follows through or finishes". The same was true of every job the
// chat hands to somebody else, because each one settles an Inbox record and
// nobody was watching the record on the conversation's behalf.
//
// This file is that watcher. A job started from the conversation is PROMISED
// (promiseIfRunning). When its record settles, the result is written into the
// conversation record as Nova's own line (returnToChat) and, if he has left
// the app, one notice goes to his phone (notifyReturn). The promise is on
// disk, so a restart in the middle of a job still ends in a line: the boot
// reaper marks the record failed and reconcile() says so honestly.
//
// Not every job settles an Inbox record (2 Jan 2027). A deep weave and a book
// settle their own job file (lib/ingest.js), and research he queues for tonight
// sits in the overnight queue until it runs (lib/overnight.js). Each of those
// describes its job to this rail in the shape of a record (followView), so
// there is one promise, one line and one notice whatever did the work.
//
// Code writes every line here from the record itself. The one model in it
// words the notice (lib/doneLine.js), and code checks that too.

import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url'; // never URL.pathname: the repo path can have a space
import { plainCause } from './plainCause.js';
import { hisWords } from './doneLine.js';

const dataRoot = () => process.env.NOVA_DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const STATE_PATH = () => path.join(dataRoot(), 'follow-through.json');

const MAX_ENTRIES = 300;
const TICK_MS = 60_000;
const FAILED_AT_ONCE_MS = 10_000;
const DOOR = /^[a-z][a-z0-9-]{0,23}$/;
const SETTLED = new Set(['pending', 'filed', 'error']);
const WITHDRAWN = new Set(['discarded', 'undone', 'withdrawn']);
// shorter than this and the line in the chat already says all of it
const DOCUMENT_MIN = 600;
// he has not had time to put the phone down: the line in the chat is enough
export const AT_ONCE_MS = 20_000;
// A job he asked for within the hour may notify inside quiet hours: he asked
// moments ago, so he is awake and waiting for it. Past the hour the window is
// respected. This is a call he can change: 0 means quiet hours always hold it.
export const ASKED_RECENTLY_MS = 60 * 60_000;

/* ------------------------------------------------------------------ deps -- */

const realDeps = {
  getRecord: async (id) => (await import('./inboxStore.js')).getRecord(id),
  getIngest: async (id) => (await import('./ingest.js')).followView(id),
  getOvernight: async (id) => (await import('./overnight.js')).followView(id),
  appendTurns: async (rows) => (await import('./conversationLog.js')).appendTurns(rows),
  broadcast: async (kind) => (await import('./events.js')).broadcast(kind),
  writeArtifactFile: async (...a) => (await import('./artifacts.js')).writeArtifactFile(...a),
  sendPush: async (note) => (await import('./push.js')).sendPush(note),
  sendTelegramText: async (text) => (await import('./telegram.js')).sendTelegramText(text),
  telegramConfigured: async () => (await import('./telegram.js')).telegramConfigured(),
  subscriptionCount: async () => (await import('./push.js')).subscriptionCount(),
  composeDoneLine: async (input) => (await import('./doneLine.js')).composeDoneLine(input),
  phoneWatching: async () => (await import('./events.js')).phoneWatching(),
  now: () => Date.now(),
};
let testDeps = null;
/** Tests only: replace any of the above. null restores the real ones. */
export function _setFollowThroughDepsForTests(over) { testDeps = over || null; }
const depsWith = (over) => ({ ...realDeps, ...(testDeps || {}), ...(over || {}) });

// Which store holds the job this entry is about, read as a record.
const readJob = (d, id, lane) => (lane === 'ingest' ? d.getIngest(id) : lane === 'overnight' ? d.getOvernight(id) : d.getRecord(id));

/** The job an act started, from the undo it handed back: every job verb names
 *  it there (lib/verbJobs.js). null when it started nothing. Pure. */
export function jobRef(undo) {
  const is = (v) => typeof v === 'string' && v;
  if (is(undo?.ingestJobId)) return { id: undo.ingestJobId, lane: 'ingest' };
  if (is(undo?.overnightId)) return { id: undo.overnightId, lane: 'overnight' };
  if (is(undo?.recordId)) return { id: undo.recordId, lane: null };
  return null;
}

/** Is that job still to come? The receipt in the chat says "Started" rather
 *  than "Done" while it is. Never throws: unknown reads as not running. */
export async function jobRunning(ref, deps) {
  try { return !!ref && (await readJob(depsWith(deps), ref.id, ref.lane))?.status === 'classifying'; } catch { return false; }
}

/* ----------------------------------------------------------------- state -- */

let vault = null;
let entries = [];
let loading = null;
let timer = null;
let writes = Promise.resolve();
// The Inbox store calls onRecordChange on EVERY record write, so the question
// "is this one ours?" is a Set lookup and nothing else.
const openIds = new Set();
const failedIds = new Set();      // returned as failed: a retry reopens them
const returning = new Set();      // in flight: the hook and the tick must not both speak
const noticing = new Set();

function reindex() {
  openIds.clear();
  failedIds.clear();
  for (const e of entries) {
    if (!e.returnedAt) openIds.add(e.recordId);
    else if (e.outcome === 'failed') failedIds.add(e.recordId);
  }
}

function load() {
  loading ||= (async () => {
    if (!existsSync(STATE_PATH())) return;
    // a read that fails is thrown, never taken for an empty file: the next
    // write would then erase every open promise
    const raw = await readFile(STATE_PATH(), 'utf8').catch((e) => { loading = null; throw e; });
    try {
      const parsed = JSON.parse(raw);
      entries = Array.isArray(parsed.entries) ? parsed.entries.filter((e) => e?.recordId) : [];
    } catch {
      await rename(STATE_PATH(), `${STATE_PATH()}.corrupt-${Date.now()}`).catch(() => {});
      entries = [];
    }
    reindex();
  })();
  return loading;
}

function save() {
  // the oldest returned ones go first; an open promise is never dropped
  for (let i = 0; entries.length > MAX_ENTRIES && i < entries.length;) {
    if (entries[i].returnedAt && !(entries[i].notice?.dueAt && !entries[i].notice.at)) {
      failedIds.delete(entries[i].recordId);
      entries.splice(i, 1);
    } else i += 1;
  }
  const run = async () => {
    await mkdir(dataRoot(), { recursive: true });
    const tmp = `${STATE_PATH()}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify({ entries }, null, 2), 'utf8');
    await rename(tmp, STATE_PATH());
  };
  const p = writes.then(run, run);
  writes = p.catch(() => {});
  return p;
}

const entryOf = (id) => entries.find((e) => e.recordId === id) || null;
const iso = (ms) => new Date(ms).toISOString();

/** Tests only: forget everything in memory (the file stays). */
export function _resetFollowThroughForTests() {
  if (timer) clearInterval(timer);
  timer = null;
  vault = null;
  entries = [];
  loading = null;
  for (const s of [openIds, failedIds, returning, noticing]) s.clear();
}

/** ONE NOTICE PER FINISHED JOB. A record this rail has promised is told to
 *  him by the rail's own sentence (or by none, when he is in the app or it
 *  finished at once), so the older per-record push and the Telegram card stand
 *  aside for it (lib/inboxStore.js notifyIfPending, lib/watcher.js). Without
 *  this a research brief he asked for in the chat would buzz twice. */
export function ownsNotice(recordId) {
  return !!recordId && entries.some((e) => e.recordId === recordId || e.resultId === recordId);
}

/** A promised overnight question has started: this is the record its brief
 *  lands on, so that record's own notices stand aside too. */
export function linkResult(id, recordId) {
  const e = entryOf(id);
  if (!e || !recordId) return;
  e.resultId = recordId;
  save().catch((err) => console.log(`follow-through ${id}: not saved (${err.message})`));
}

/** A kept weave he pressed Retry on runs as a NEW job: the promise follows it. */
export async function followRetry(oldId, { id, lane }, deps) {
  await load();
  const e = entryOf(oldId);
  if (!e || e.outcome !== 'failed') return null;
  return promiseIfRunning(id, { ask: e.ask, what: e.what, verb: e.verb, door: e.door, projectId: e.projectId, lane }, deps);
}

/** Tests only: the entries as they stand. */
export function _followThroughEntries() { return entries; }

export async function initFollowThrough({ vaultPath } = {}) {
  vault = vaultPath || null;
  if (!timer) {
    timer = setInterval(() => { reconcile().catch((e) => console.log(`follow-through: reconcile failed (${e.message})`)); }, TICK_MS);
    timer.unref?.();
  }
  await reconcile();
}

/* ------------------------------------------------------------- the words -- */

const stripMarks = (s) => s
  .replace(/!?\[\[([^\]|]*\|)?([^\]]*)\]\]/g, '$2')
  .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/\*\*|__|`/g, '')
  .replace(/(^|[\s(])[*_](?=\S)([^*_\n]*\S)[*_](?=[\s).,;:!?]|$)/g, '$1$2')
  .replace(/\s+/g, ' ')
  .trim();

const GIST_MAX = 420;
function cutGist(s) {
  if (s.length <= GIST_MAX) return s;
  const head = s.slice(0, GIST_MAX);
  const ends = [...head.matchAll(/[.!?]["'”’)]?(?=\s)/g)];
  const last = ends.length ? ends[ends.length - 1].index + ends[ends.length - 1][0].length : 0;
  // a first sentence of three words is not a gist: then a word boundary is better
  if (last >= 80) return head.slice(0, last);
  return `${s.slice(0, GIST_MAX - 1).replace(/\s+\S*$/, '').replace(/[\s,;:]+$/, '')}…`;
}

/** The first real prose of a finished body: the verdict when it carries one,
 *  else the first paragraph. Pure. */
export function gistOf(body) {
  const lines = String(body || '').replace(/^---\n[\s\S]*?\n---\n/, '').split('\n').map((l) => l.trim());
  const verdict = lines.find((l) => /^\*\*Verdict:?\*\*/i.test(l));
  if (verdict) return cutGist(stripMarks(verdict));
  const skip = (l) => !l || /^#{1,6}\s/.test(l) || /^\*\*Source:?\*\*/i.test(l) || /^([-*_]\s*){3,}$/.test(l);
  const from = lines.findIndex((l) => !skip(l));
  if (from === -1) return '';
  const para = [];
  for (let i = from; i < lines.length && !skip(lines[i]); i += 1) para.push(lines[i].replace(/^(?:[-*+]|\d+[.)]|>)\s+/, ''));
  return cutGist(stripMarks(para.join(' ')));
}

// The boot reaper's words are for the Inbox card ("Discard it, or re-run the
// loop."); in the conversation the cause is the one fact in them.
function causeOf(record) {
  const said = String(record?.error || 'no reason was recorded');
  if (/^Interrupted\b.*server restarted/i.test(said)) return 'the server restarted while it was running';
  return plainCause(new Error(said)).replace(/\s*[—–]\s*/g, ', ').replace(/\.\s*$/, '');
}

/** The line Nova says in the conversation when a job has settled. Pure. */
export function returnLine(record, entry, { documentId = null, cause = '' } = {}) {
  const what = entry?.what || 'that job';
  const title = String(record?.decision?.title || what).trim().replace(/\.$/, '').trim();
  if (record?.status === 'error') {
    const why = String(cause || 'no reason was recorded').trim().replace(/\.$/, '');
    return { title, outcome: 'failed', text: `Sir, ${what} did not finish: ${why}. ${record.retryWords || 'Nothing was lost. It is in your Inbox, where you can run it again.'}` };
  }
  const gist = gistOf(record?.decision?.payload?.body || record?.decision?.payload?.text || '');
  const head = `Done, sir. ${title.charAt(0).toUpperCase()}${title.slice(1)}${/[!?…]$/.test(title) ? '' : '.'}${gist ? `\n\n${gist}` : ''}`;
  if (record?.status === 'pending') return { title, outcome: 'waiting', text: `${head}\n\n${record.waitingWords || 'It is in your Inbox, waiting for your yes.'}` };
  const where = documentId ? `\n[[artifact:${documentId}]]`
    : record?.destination ? `\n\nIt is kept in ${String(record.destination).trim().replace(/\.$/, '')}.` : '';
  return { title, outcome: 'done', text: `${head}${where}` };
}

/* ------------------------------------------------------------ the promise -- */

/** A job the conversation just started: remember to bring it back. Ignores a
 *  record that is not running (an instant capture has nothing to come back
 *  with). Never throws. */
export async function promiseIfRunning(recordId, { ask, what, verb, door, projectId, lane } = {}, deps) {
  try {
    if (!recordId) return null;
    const d = depsWith(deps);
    await load();
    const record = await readJob(d, recordId, lane);
    if (!record || entryOf(recordId)) return entryOf(recordId);
    const at = d.now();
    const failedAtOnce = record.status === 'error' && at - Date.parse(record.createdAt || '') < FAILED_AT_ONCE_MS;
    if (record.status !== 'classifying' && !failedAtOnce) return null;
    const entry = {
      recordId,
      ...(lane ? { lane } : {}),
      ask: hisWords(ask),
      what: what || null,
      verb: verb || null,
      door: door || null,
      projectId: projectId || null,
      promisedAt: iso(at),
      returnedAt: null,
      outcome: null,
      rowId: null,
      notice: null,
    };
    entries.push(entry);
    openIds.add(recordId);
    await save();
    // it may have settled in the moment between the read and the promise
    const again = failedAtOnce ? record : await readJob(d, recordId, lane);
    if (again && SETTLED.has(again.status)) await returnToChat(recordId, deps);
    return entry;
  } catch (e) {
    console.log(`follow-through ${recordId}: could not be promised (${e.message})`);
    return null;
  }
}

/** A weave's job file changed (lib/ingest.js persistJob). A weave writes its
 *  progress often, so the Set lookup comes first here as well. */
export async function onJobChange(id) {
  if (!openIds.has(id)) return;
  const e = entryOf(id);
  const view = await readJob(depsWith(), id, e.lane);
  if (view && SETTLED.has(view.status)) await returnToChat(id);
}

/** Every Inbox write lands here (lib/inboxStore.js updateRecord), so the
 *  first line has to be the cheap one. */
export function onRecordChange(record) {
  const id = record?.id;
  if (!openIds.has(id) && !failedIds.has(id)) return;
  const status = record.status;
  if (failedIds.has(id)) {
    if (status === 'classifying') reopen(id);
    return;
  }
  if (SETTLED.has(status)) returnToChat(id).catch((e) => console.log(`follow-through ${id}: ${e.message}`));
  else if (WITHDRAWN.has(status)) closeQuietly(id, 'withdrawn').catch(() => {});
}

// He pressed retry on one that failed: the same promise, asked again now. The
// clock restarts because the notice rules are about when he last asked.
function reopen(id) {
  const e = entryOf(id);
  if (!e) return;
  Object.assign(e, { promisedAt: iso(depsWith().now()), returnedAt: null, outcome: null, rowId: null, notice: null, retries: (e.retries || 0) + 1 });
  failedIds.delete(id);
  openIds.add(id);
  save().catch((err) => console.log(`follow-through ${id}: not saved (${err.message})`));
}

// He took it back, or the record is gone: no line, no notice.
async function closeQuietly(id, outcome, deps) {
  const e = entryOf(id);
  if (!e || e.returnedAt || returning.has(id)) return;
  e.returnedAt = iso(depsWith(deps).now());
  e.outcome = outcome;
  openIds.delete(id);
  await save();
}

/* ------------------------------------------------------------- the return -- */

/** Write the finished job into the conversation, once, then tell his phone. */
export async function returnToChat(recordId, deps) {
  const d = depsWith(deps);
  await load();
  const entry = entryOf(recordId);
  if (!entry || entry.returnedAt || returning.has(recordId)) return null;
  returning.add(recordId);
  let record;
  let info;
  try {
    record = await readJob(d, recordId, entry.lane);
    if (!record || !SETTLED.has(record.status)) return null;
    const body = String(record.decision?.payload?.body || '');
    const gist = gistOf(body || record.decision?.payload?.text || '');
    // A long read comes back as a document he can open in the chat. A project's
    // note lives only in that project's folder, so it is never copied out.
    if (record.status === 'filed' && !entry.documentId && body.length >= DOCUMENT_MIN && !record.project && !record.projectId && vault) {
      try {
        const doc = await d.writeArtifactFile(vault, {
          title: returnLine(record, entry).title, kind: 'doc', summary: gist.slice(0, 280), tags: [], agent: 'nova', question: entry.ask || null, body,
        });
        entry.documentId = doc?.id || null; // kept, so a second try never writes a second copy
      } catch (e) {
        console.log(`follow-through ${recordId}: the document could not be written (${e.message})`);
      }
    }
    info = { ...returnLine(record, entry, { documentId: entry.documentId || null, cause: causeOf(record) }), gist };
    const projectId = entry.projectId || record.projectId || null;
    // A retry's line gets its own id. The record keeps an edited row at its
    // FIRST time, so reusing the id would bury the good news up the thread.
    const rowId = `ft-${recordId}${entry.retries ? `-r${entry.retries}` : ''}`;
    await d.appendTurns([{
      id: rowId, who: 'nova', by: 'nova', via: DOOR.test(entry.door || '') ? entry.door : 'voice', text: info.text, ...(projectId ? { projectId } : {}),
    }]);
    entry.returnedAt = iso(d.now());
    entry.outcome = info.outcome;
    entry.rowId = rowId;
    openIds.delete(recordId);
    if (info.outcome === 'failed') failedIds.add(recordId);
    await save();
  } finally {
    returning.delete(recordId);
  }
  try { await d.broadcast('conversation'); } catch { /* the next sync carries it */ }
  const { returnedAt, promisedAt } = entry; // a retry may reset these while the notice is composed
  let notice;
  try {
    notice = await notifyReturn(entry, record, info, deps);
  } catch (e) {
    notice = { line: null, by: null, via: null, at: null, why: `the notice failed: ${e.message}` };
  }
  if (entry.returnedAt === returnedAt) {
    entry.notice = notice;
    await save();
  }
  const secs = Math.round((Date.parse(returnedAt) - Date.parse(promisedAt)) / 1000);
  console.log(`follow-through ${recordId}: ${info.outcome} after ${secs}s, notice ${notice.via || `none: ${notice.why}`}`);
  return entry;
}

/* ------------------------------------------------------------- the notice -- */

/** One notice per finished job, and only when he is not already looking.
 *  Returns { line, by, via, at, dueAt?, why }. */
export async function notifyReturn(entry, record, lineInfo, deps) {
  const d = depsWith(deps);
  const waited = Date.parse(entry.returnedAt || iso(d.now())) - Date.parse(entry.promisedAt);
  const none = (why, more = {}) => ({ line: null, by: null, via: null, at: null, why, ...more });
  if (waited < AT_ONCE_MS) return none('finished at once');
  if (await d.phoneWatching()) return none('he is in the app');

  const { line, by, why: wordedWhy } = await d.composeDoneLine({
    ask: entry.ask, title: lineInfo.title, gist: lineInfo.gist, outcome: lineInfo.outcome, what: entry.what,
  });
  if (wordedWhy) console.log(`follow-through ${entry.recordId}: the notice was worded by code (${wordedWhy})`);
  let push;
  try {
    push = await d.sendPush({
      title: 'Nova', body: line, tag: `ft-${entry.recordId}`, url: './#/voice', kind: 'answer-returned', pastQuiet: waited <= ASKED_RECENTLY_MS,
    });
  } catch (e) {
    push = { sent: 0, error: e.message };
  }
  if (push?.quiet) return none('the notification rules keep this kind quiet', { line, by });
  if (push?.standby) return none('standing by: it is said when he is back', { line, by });
  if (push?.held) return none(`held for quiet hours until ${push.deliverAt}`, { line, by, dueAt: push.deliverAt });
  if (push?.sent > 0) return { line, by, via: 'push', at: iso(d.now()), why: null };
  return { line, by, ...(await byTelegram(line, d, push?.error)) };
}

// No phone took the push (none is registered today), so the same words go
// through the thread he already reads.
async function byTelegram(line, d, pushError = null) {
  let took = false;
  try { took = (await d.sendTelegramText(line)) === true; } catch { took = false; }
  const at = iso(d.now());
  if (took) return { via: 'telegram', at, why: null };
  const [phones, telegram] = await Promise.all([
    Promise.resolve(d.subscriptionCount()).catch(() => 0),
    Promise.resolve(d.telegramConfigured()).catch(() => false),
  ]);
  const first = pushError ? `the push failed (${pushError})` : phones ? 'no registered phone took the push' : 'no phone is registered for notifications';
  return { via: null, at: null, why: `${first} and Telegram ${telegram ? 'did not take it' : 'is not set up'}` };
}

/* ---------------------------------------------------------- the safety net -- */

/** Everything the hook could have missed: a restart mid-job, a record settled
 *  while the rail was not loaded, and a notice quiet hours held. */
export async function reconcile(deps) {
  const d = depsWith(deps);
  await load();
  for (const e of entries.filter((x) => !x.returnedAt)) {
    try {
      const record = await readJob(d, e.recordId, e.lane); // a failed read throws: that is not "missing"
      if (!record) await closeQuietly(e.recordId, 'gone', deps);
      else if (SETTLED.has(record.status)) await returnToChat(e.recordId, deps);
      else if (WITHDRAWN.has(record.status)) await closeQuietly(e.recordId, 'withdrawn', deps);
    } catch (err) {
      console.log(`follow-through ${e.recordId}: will try again (${err.message})`);
    }
  }
  for (const e of entries.filter((x) => x.notice?.dueAt && !x.notice.at && Date.parse(x.notice.dueAt) <= d.now())) {
    if (noticing.has(e.recordId)) continue;
    noticing.add(e.recordId);
    try {
      const held = e.notice;
      // with a phone registered, the push queue delivered it when the window ended
      const went = (await d.subscriptionCount()) > 0
        ? { via: 'push', at: iso(d.now()), why: null }
        : await byTelegram(held.line, d);
      // one attempt: a notice that could not go is recorded, never repeated each minute
      Object.assign(held, went, { at: went.at || iso(d.now()) });
      await save();
      console.log(`follow-through ${e.recordId}: held notice ${went.via || `none: ${went.why}`}`);
    } catch (err) {
      console.log(`follow-through ${e.recordId}: the held notice will be tried again (${err.message})`);
    } finally {
      noticing.delete(e.recordId);
    }
  }
}
