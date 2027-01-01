import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Capture history is app telemetry (like the food log), not synthesized
// knowledge — it lives in server/data, not the vault. The filed OUTCOMES land
// in the vault; this file records what was captured, how it was routed, and
// how to undo it. NOVA_DATA_DIR override exists for tests, which must never
// touch the real data directory.
const dataRoot = () => process.env.NOVA_DATA_DIR || path.join(__dirname, '..', 'data');
const STORE_PATH = () => path.join(dataRoot(), 'inbox.json');

// Keep the history bounded: RESOLVED records beyond this many are dropped.
// Unresolved records — classifying, pending, and error — are always kept:
// an errored capture is the only copy of the thought, so trimming it would
// be data loss, not history pruning.
// THE OLDEST SETTLED GO FIRST, BY WHEN THEY WERE SETTLED (22 Dec 2026). It was
// 400, ordered by when a record was CREATED, so the one-time sweep that kept
// 42 Coach notes that morning pushed about 90 older records out, nine of those
// very notes among them, minutes after he was told each had an Undo.
export const MAX_RESOLVED = 1000;
export const settledAt = (r) => r.filedAt || r.discardedAt || r.undoneAt || r.updatedAt || r.createdAt || '';
const UNRESOLVED = new Set(['classifying', 'pending', 'error']);

let cache = null;
let loadPromise = null;
let lock = Promise.resolve();

function withLock(fn) {
  const run = lock.catch(() => {}).then(fn);
  lock = run.catch(() => {});
  return run;
}

// Single-flight load: every caller (including lock-free readers) awaits the
// SAME promise, so two cold-cache first touches can never build two separate
// store objects and clobber each other's writes.
function load() {
  if (cache) return Promise.resolve(cache);
  if (!loadPromise) {
    loadPromise = (async () => {
      if (!existsSync(STORE_PATH())) {
        cache = { items: [] };
        return cache;
      }
      let raw;
      try {
        raw = await readFile(STORE_PATH(), 'utf8');
      } catch (e) {
        // transient I/O failure must not become a permanent wipe — surface it
        loadPromise = null;
        throw new Error('could not read inbox history: ' + e.message);
      }
      try {
        const parsed = JSON.parse(raw);
        cache = Array.isArray(parsed.items) ? parsed : { items: [] };
      } catch {
        // corrupt file (e.g. torn write before atomic persist existed) —
        // quarantine it rather than silently overwriting the evidence
        await rename(STORE_PATH(), STORE_PATH() + '.corrupt-' + Date.now()).catch(() => {});
        cache = { items: [] };
      }
      return cache;
    })();
    loadPromise.catch(() => { loadPromise = null; });
  }
  return loadPromise;
}

// Atomic persist: write a temp file, then rename over the real one, so a
// mid-write kill leaves either the old file or the new file — never a torn one.
async function persist() {
  await mkdir(dataRoot(), { recursive: true });
  const tmp = STORE_PATH() + '.tmp';
  await writeFile(tmp, JSON.stringify(cache, null, 2), 'utf8');
  await rename(tmp, STORE_PATH());
  // every record change is user-visible somewhere — nudge open apps
  import('./events.js').then(({ broadcast }) => broadcast('inbox')).catch(() => {});
}

export async function listRecords() {
  const store = await load();
  // newest first
  return [...store.items].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export async function getRecord(id) {
  const store = await load();
  return store.items.find((r) => r.id === id) || null;
}

// anything newly WAITING on Hayden earns a phone notification — web push,
// and (when the bridge is up) a Telegram message with the Approve/Leave
// buttons, so acting is one tap in the thread he already reads
function notifyIfPending(record, previousStatus) {
  if (record.status !== 'pending' || previousStatus === 'pending') return;
  // a money event pushes by its own rule (lib/moneySignals.js pushRule: a
  // price rise, a bill due tomorrow, a category over budget), never because
  // it is pending: an unusual charge or a bill three days out is for the
  // Inbox and Home, not his lock screen
  if (record.kind === 'money') return;
  // the same for a Stash signal: lib/stashSignals.js pushes it once, held
  // through quiet hours
  if (record.kind === 'stash') return;
  // a tier-later alert (lib/alerts.js) is the Inbox ONLY, by definition:
  // no push, no Telegram
  if (record.kind === 'alert') return;
  // a job he started in the conversation is told to him once, by the rail
  // that brings it back there (lib/followThrough.js ownsNotice, 1 Jan 2027)
  import('./followThrough.js').then(({ ownsNotice }) => ownsNotice(record.id)).catch(() => false).then((owned) => {
    if (owned) return;
    import('./push.js').then(({ pushForRecord }) => pushForRecord(record)).catch(() => {});
    import('./telegram.js').then(({ announceRecord }) => announceRecord(record)).catch(() => {});
  });
}

export async function createRecord(record) {
  return withLock(async () => {
    const store = await load();
    store.items.push(record);
    const unresolved = store.items.filter((r) => UNRESOLVED.has(r.status));
    const resolved = store.items.filter((r) => !UNRESOLVED.has(r.status));
    if (resolved.length > MAX_RESOLVED) {
      resolved.sort((a, b) => (settledAt(a) < settledAt(b) ? 1 : -1));
      store.items = [...unresolved, ...resolved.slice(0, MAX_RESOLVED)];
    }
    await persist();
    notifyIfPending(record, null);
    return record;
  });
}

export async function updateRecord(id, patch) {
  return withLock(async () => {
    const store = await load();
    const idx = store.items.findIndex((r) => r.id === id);
    if (idx === -1) throw new Error('inbox record not found');
    const previousStatus = store.items[idx].status;
    store.items[idx] = { ...store.items[idx], ...patch };
    await persist();
    notifyIfPending(store.items[idx], previousStatus);
    // a job the conversation is waiting on comes back to it (1 Jan 2027,
    // lib/followThrough.js); for every other record this is one Set lookup
    import('./followThrough.js').then(({ onRecordChange }) => onRecordChange(store.items[idx], previousStatus)).catch(() => {});
    return store.items[idx];
  });
}

// ONE CAPTURE STAGE, merged under the lock (mockup 146, lib/captureStages.js):
// a job that stamps "read" while another write lands on the same record must
// not lose either. `data` is the stage's own fields ({ ok, cause, … }); `at`
// is stamped here unless given. A missing record is not an error: the stage
// simply has nowhere to go.
export async function stampStage(id, key, data = {}) {
  return withLock(async () => {
    const store = await load();
    const idx = store.items.findIndex((r) => r.id === id);
    if (idx === -1) return null;
    const r = store.items[idx];
    store.items[idx] = { ...r, stages: { ...(r.stages || {}), [key]: { at: new Date().toISOString(), ...data } } };
    await persist();
    return store.items[idx];
  });
}

// Startup reaper. A record left in 'classifying' belongs to a child process
// of a server that no longer exists — it can never resolve, shows "Nova is
// routing this…" forever, and (worse) satisfies the per-day dedupe guards, so
// an orphaned review/dispatch silently blocked that day's re-run. At boot,
// every classifying record is by definition orphaned; flip them to error with
// an honest message so they can be discarded and the day's loops can re-run.
export async function reapOrphanedClassifying() {
  return withLock(async () => {
    const store = await load();
    let reaped = 0;
    for (const r of store.items) {
      if (r.status === 'classifying') {
        r.status = 'error';
        r.error = 'Interrupted — the server restarted while this was being processed. Discard it, or re-run the loop.';
        reaped++;
      }
    }
    if (reaped) await persist();
    return { reaped };
  });
}

// STALE FAILURES AGE OUT. A record that errored keeps its place in the queue
// forever: twelve were sitting there on 4 Sep, five of them over a fortnight
// old, four of those ENOTFOUND from 9 August — network blips from a morning
// nobody will ever retry. They are not information, they are silt, and they
// make the real failures harder to see.
//
// Aged to 'discarded' rather than deleted, because that is the reversible
// state the rails already understand and it keeps the history honest. The
// reason says why, so a record that turns up in history explains itself.
//
// Pure, so the threshold is testable without a store.
export function isStaleError(record, now = Date.now(), days = 21) {
  if (!record || record.status !== 'error' || !record.createdAt) return false;
  const at = Date.parse(record.createdAt);
  return Number.isFinite(at) && now - at > days * 86400000;
}

export async function reapStaleErrors({ now = Date.now(), days = 21 } = {}) {
  return withLock(async () => {
    const store = await load();
    let reaped = 0;
    for (const r of store.items) {
      if (!isStaleError(r, now, days)) continue;
      r.status = 'discarded';
      r.discardReason = `aged out — this failed over ${days} days ago and was never retried`;
      r.discardedAt = new Date(now).toISOString();
      reaped++;
    }
    if (reaped) await persist();
    return { reaped };
  });
}

// test hook — drops the in-memory cache so a fresh NOVA_DATA_DIR is re-read
export function _resetInboxStore() {
  cache = null;
  loadPromise = null;
}

// THE SYNC CARRIES RECENT HISTORY ONLY (his yes, 14 Oct 2026). 426 records,
// most of them long settled, were half the sync's weight. Anything still
// open rides every sync; a settled record rides it for `days` (the undo row,
// the proposed-rule nudges and today's counts all read recent history), and
// the older ones are counted so the Inbox can say so and fetch them on a tap.
const SETTLED = new Set(['filed', 'discarded', 'undone', 'withdrawn', 'error']);
export function recentInbox(items, { days = 14, now = Date.now() } = {}) {
  const cutoff = now - days * 86_400_000;
  const kept = [];
  let olderCount = 0;
  for (const r of items) {
    const stamp = Date.parse(r.filedAt || r.updatedAt || r.createdAt || '');
    if (SETTLED.has(r.status) && Number.isFinite(stamp) && stamp < cutoff) olderCount += 1;
    else kept.push(r);
  }
  return { items: kept, olderCount };
}
