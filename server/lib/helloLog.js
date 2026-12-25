// THE HELLO LOG, AND THE HELLOS NOT YET HEARD (26 Dec 2026).
//
// Two things live here.
//
// 1. The composed hellos, in memory, by helloId. A hello used to be written
//    to the spoken log the moment it was composed, so Nova believed he had
//    said lines that never reached anyone (on Christmas Day the app opened
//    four times and no hello landed). Now a composed hello waits here, and
//    the spoken log is written when the client says it landed. A server
//    restart forgets them, which is the honest outcome: a hello nobody can
//    prove was heard is not logged.
//
// 2. An append-only <data dir>/own-accord/hello-log.jsonl: one row per hello
//    request ({ at, gap, how, helloId, readyMs }) and one per landing
//    ({ at, helloId, landed: true, landedMs }). This is how the "ready
//    before he arrives" fix is measured. At most MAX_ROWS rows are kept.

import { appendFile, readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataRoot = () => process.env.NOVA_DATA_DIR || path.join(__dirname, '..', 'data');
export const helloLogPath = () => path.join(dataRoot(), 'own-accord', 'hello-log.jsonl');

export const MAX_ROWS = 2000;
// how many composed hellos are held for their landing
export const KEEP_COMPOSED = 12;
// a landing with no helloId (the deployed client) belongs to a hello composed
// in this window; an older one was never heard and is never logged
export const UNNAMED_LANDING_MS = 15 * 60e3;

// ---- the composed hellos, in memory -----------------------------------------

const composed = new Map();

/** A hello was handed out (planned or kept) or started (live). `text` may
 *  come later, through noteText. Extra fields (kind, evidence, variant, nod,
 *  occasion, requestedAt) ride along for the landing. */
export function noteComposed(helloId, fields = {}) {
  if (!helloId) return null;
  const prev = composed.get(helloId) || {};
  const entry = { ...prev, ...fields, helloId, logged: prev.logged === true || fields.logged === true };
  if (!entry.composedAt && entry.text) entry.composedAt = Date.now();
  composed.delete(helloId);
  composed.set(helloId, entry);
  while (composed.size > KEEP_COMPOSED) composed.delete(composed.keys().next().value);
  return entry;
}

/** The words of a live hello arrived. */
export function noteText(helloId, text) {
  const e = composed.get(helloId);
  if (!e) return null;
  e.text = String(text || '').trim();
  e.composedAt = Date.now();
  return e;
}

export function composedHello(helloId) {
  return composed.get(helloId) || null;
}

/** The most recent hello with words that has not been logged, composed in
 *  the last UNNAMED_LANDING_MS. What a landing with no helloId belongs to. */
export function latestUnlogged(now = Date.now()) {
  const list = [...composed.values()].reverse();
  return list.find((e) => e.text && !e.logged && Number.isFinite(e.composedAt) && now - e.composedAt <= UNNAMED_LANDING_MS) || null;
}

export function markLogged(helloId) {
  const e = composed.get(helloId);
  if (e) e.logged = true;
  return e;
}

/** For tests. */
export function _clearComposed() { composed.clear(); }

// ---- the log on disk ----------------------------------------------------------

let chain = Promise.resolve();

/** Appends one row (an `at` is added when missing) and keeps the last
 *  MAX_ROWS. Never throws: a log that cannot be written must not sink a hello. */
export function appendHelloLog(row) {
  const stored = { at: new Date().toISOString(), ...row };
  const run = chain.then(async () => {
    const file = helloLogPath();
    await mkdir(path.dirname(file), { recursive: true });
    await appendFile(file, JSON.stringify(stored) + '\n', 'utf8');
    const raw = await readFile(file, 'utf8');
    const lines = raw.split('\n').filter(Boolean);
    if (lines.length > MAX_ROWS) {
      const tmp = `${file}.${process.pid}.tmp`;
      await writeFile(tmp, lines.slice(-MAX_ROWS).join('\n') + '\n', 'utf8');
      await rename(tmp, file);
    }
    return stored;
  }).catch((e) => { console.error(`hello log: a row was not written: ${e.message}`); return null; });
  chain = run;
  return run;
}

/** Every row, oldest first. A missing file is an empty log; a bad line is skipped. */
export async function readHelloLog() {
  await chain;
  let raw;
  try { raw = await readFile(helloLogPath(), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  const rows = [];
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try { const r = JSON.parse(line); if (r && typeof r === 'object') rows.push(r); } catch { /* skipped */ }
  }
  return rows;
}
