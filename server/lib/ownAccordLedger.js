// THE OWN-ACCORD LEDGER (design/OWN-ACCORD-PLAN.md 6.7).
//
// Every thing Nova does about a day by himself leaves one row here: a hello
// he wrote ahead ('say'), a day he eased off ('ease'), a passing word about
// something coming ('nod'), a pusher that stayed quiet because the day was
// eased ('held'), a part the validator dropped ('refused', with `reason`),
// and what he did about it ('pushed-anyway', 'eased-again', 'landed').
//
// Append-only. A line is never rewritten: a later event is a new row whose
// `ref` names the row it is about. The file is derived and operational, so it
// lives in the data dir, never in the vault.

import { appendFile, readFile, mkdir } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataRoot = () => process.env.NOVA_DATA_DIR || path.join(__dirname, '..', 'data');
export const ledgerPath = () => path.join(dataRoot(), 'own-accord', 'ledger.jsonl');

export const GESTURES = ['say', 'ease', 'nod', 'held', 'refused', 'pushed-anyway', 'eased-again', 'asked-ease', 'asked-ease-undone', 'landed', 'keepsake', 'taken-off', 'put-back', 'dress', 'taken-down', 'put-up'];

const DAY = 24 * 60 * 60 * 1000;
const pad = (n) => String(n).padStart(2, '0');
const localMonth = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;

// one writer at a time, so two rows written together never interleave
let chain = Promise.resolve();

/** Adds `id` and `at` when missing and appends the row. Returns the stored row. */
export async function appendLedger(row) {
  const stored = {
    id: row?.id || randomBytes(4).toString('hex'),
    at: row?.at || new Date().toISOString(),
    ...row,
  };
  if (!stored.id) stored.id = randomBytes(4).toString('hex');
  if (!stored.at) stored.at = new Date().toISOString();
  const line = JSON.stringify(stored) + '\n';
  const write = chain.then(async () => {
    await mkdir(path.dirname(ledgerPath()), { recursive: true });
    await appendFile(ledgerPath(), line, 'utf8');
  });
  chain = write.catch(() => {});
  await write;
  return stored;
}

/** The rows of the last `sinceDays` days, oldest first. A corrupt line is
 *  skipped. A missing file is an empty ledger. */
export async function readLedger({ sinceDays = 60, now = new Date() } = {}) {
  await chain;
  let raw;
  try {
    raw = await readFile(ledgerPath(), 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
  const cutoff = now.getTime() - sinceDays * DAY;
  const rows = [];
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    let row;
    try { row = JSON.parse(line); } catch { continue; }
    if (!row || typeof row !== 'object') continue;
    const t = Date.parse(row.at);
    if (!Number.isFinite(t) || t < cutoff) continue;
    rows.push(row);
  }
  return rows;
}

const SHOWN = ['say', 'ease', 'nod', 'pushed-anyway', 'keepsake', 'taken-off'];

/** PURE. What the prompt and the rules need to know about the ledger.
 *  thisMonth counts the gestures dated in the local month of `now`.
 *  last is the latest eight gestures he could have seen.
 *  noddedFor keys a nod that reached him by what it was about and the
 *  occasion's date. */
export function summarizeLedger(rows, { now = new Date() } = {}) {
  const month = localMonth(now);
  const thisMonth = { say: 0, ease: 0, nod: 0 };
  const noddedFor = {};
  const shown = [];
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r || typeof r !== 'object') continue;
    const day = typeof r.date === 'string' ? r.date : null;
    if (r.gesture in thisMonth && day && day.slice(0, 7) === month) thisMonth[r.gesture]++;
    // A nod counts as said only once it has REACHED him: a `landed` row with
    // what: 'nod'. One that was planned on a day he never opened the app has
    // not been said, and the next day may offer it again.
    if (r.gesture === 'landed' && r.what === 'nod') {
      const about = Array.isArray(r.evidence) ? r.evidence[0] : null;
      if (about && r.occasion) noddedFor[`${about}@${r.occasion}`] = true;
    }
    if (SHOWN.includes(r.gesture)) shown.push(r);
  }
  const last = shown.slice(-8).map((r) => ({ date: r.date ?? null, gesture: r.gesture, kind: r.kind ?? null, label: r.label ?? null }));
  return { thisMonth, last, noddedFor };
}
