// THE DAY'S DRESS, SERVED AND TAKEN DOWN (mockup 151 version 2, approved 26
// Dec 2026; design/OWN-ACCORD-PLAN.md 6.4).
//
// The Noticing stores a checked look in the day's plan (lib/noticing.js, by
// lib/dressSpec.js lookForPlan). This file decides, by code, whether that look
// is worn right now and carries it to the phone:
//   - worn on its own day only, and through the eased-day tail: it comes down
//     by itself at 05:00 the next morning (lib/dayStance.js EASE_TAIL_HOUR);
//   - never when his "Dressing the app" switch is off (lib/ownTouches.js);
//   - he can take it down at any moment: one record on the inbox rails with
//     its undo, one ledger row each way ('taken-down', 'put-up'). Twice is once.
// Pure functions first (server/test/dressDay.test.js); the small store last.

import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateLook, isSolemn, creditFor, DRESS_KINDS } from './dressSpec.js';

export const DRESS_TAIL_HOUR = 5;

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n) => String(n).padStart(2, '0');
const isoOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (iso, n) => { const [y, m, d] = String(iso).split('-').map(Number); return isoOf(new Date(y, m - 1, d + n)); };
const list = (x) => (Array.isArray(x) ? x : []);

/** PURE. A stored plan's look, judged again on the way out: a plan written by
 *  an older build, or edited by hand, never puts an unchecked look on screen. */
export function wornLook(plan) {
  if (!plan || typeof plan !== 'object' || !plan.look) return null;
  if (!DRESS_KINDS.includes(plan.kind)) return null;
  if (isSolemn({ kind: plan.kind, signals: list(plan.facts) })) return null;
  return validateLook(plan.look).look || null;
}

/**
 * PURE. The dress for `now`: today's plan's look, or before 05:00 yesterday's.
 * `takenDown`: the dates he took the dress down. `enabled`: his switch.
 * → { date, look, credit, takenDown } | null
 */
export function dressFor({ now, today, plan, yesterday, takenDown = [], enabled = true }) {
  if (!enabled || !DAY_RE.test(String(today))) return null;
  const down = new Set(list(takenDown));
  let date = null;
  let look = wornLook(plan);
  if (look) date = today;
  else if (now.getHours() < DRESS_TAIL_HOUR) {
    look = wornLook(yesterday);
    if (look) date = addDays(today, -1);
  }
  if (!look) return null;
  return { date, look, credit: creditFor(look), takenDown: down.has(date) };
}

// ---- the store ---------------------------------------------------------------

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataRoot = () => process.env.NOVA_DATA_DIR || path.join(__dirname, '..', 'data');
const storePath = () => path.join(dataRoot(), 'own-accord', 'dress.json');

export async function readTakenDown() {
  try {
    const s = JSON.parse(await readFile(storePath(), 'utf8'));
    return s && typeof s === 'object' && s.takenDown && typeof s.takenDown === 'object' ? s.takenDown : {};
  } catch (e) {
    if (e.code === 'ENOENT' || e instanceof SyntaxError) return {};
    throw e;
  }
}
async function writeTakenDown(map) {
  await mkdir(path.dirname(storePath()), { recursive: true });
  const tmp = `${storePath()}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify({ takenDown: map }, null, 2), 'utf8');
  await rename(tmp, storePath());
}

/** The dress worn now, read from the stored plans and his switch. Read only. */
export async function dressNow(now = new Date()) {
  const { readPlan } = await import('./noticing.js');
  const { todayISO } = await import('./briefState.js');
  const { getOwnTouches } = await import('./ownTouches.js');
  const today = todayISO(now);
  const [plan, yesterday, map] = await Promise.all([readPlan(today), readPlan(addDays(today, -1)), readTakenDown()]);
  return dressFor({ now, today, plan, yesterday, takenDown: Object.keys(map), enabled: getOwnTouches().dress });
}

/** He took the dress down. One record on the inbox rails (filed, with
 *  undoData) and one ledger row. Twice is once; nothing worn is a no-op.
 *  `receiptId`: said by voice, the verb's own receipt is the record (the
 *  dress.down verb), so none is made here. */
export async function takeDown(now = new Date(), { receiptId = null } = {}) {
  const { createRecord, getRecord } = await import('./inboxStore.js');
  const { appendLedger } = await import('./ownAccordLedger.js');
  const dress = await dressNow(now);
  if (!dress) return { record: null, changed: false, dress: null };
  const map = await readTakenDown();
  if (map[dress.date]?.recordId) {
    const rec = await getRecord(map[dress.date].recordId).catch(() => null);
    if (rec && rec.status === 'filed') return { record: rec, changed: false, dress: { ...dress, takenDown: true } };
    if (!rec && map[dress.date].byVoice) return { record: null, changed: false, dress: { ...dress, takenDown: true } };
  }
  const at = now.toISOString();
  if (receiptId) {
    await writeTakenDown({ ...map, [dress.date]: { at, recordId: receiptId, look: dress.look.id, byVoice: true } });
    await appendLedger({ date: dress.date, gesture: 'taken-down', label: dress.look.occasion, what: dress.look.id, ref: receiptId, source: 'him', at });
    return { record: null, changed: true, dress: { ...dress, takenDown: true } };
  }
  const record = await createRecord({
    id: randomUUID().slice(0, 8),
    kind: 'own-accord',
    text: `Taken down: ${dress.credit || 'the decorations'}`,
    source: 'own-accord',
    mode: 'auto',
    status: 'filed',
    auto: false,
    createdAt: at,
    filedAt: at,
    destination: 'Home',
    undoData: { kind: 'own-accord-take-down', date: dress.date },
    decision: { route: 'own-accord-take-down', confidence: 'high', title: 'Taken down. Noted for next time.', reason: 'His tap.', payload: { date: dress.date, look: dress.look.id } },
  });
  await writeTakenDown({ ...map, [dress.date]: { at, recordId: record.id, look: dress.look.id } });
  await appendLedger({ date: dress.date, gesture: 'taken-down', label: dress.look.occasion, what: dress.look.id, ref: record.id, source: 'him', at });
  return { record, changed: true, dress: { ...dress, takenDown: true } };
}

/** Undo of a take-down (lib/inbox.js undoRoute): the dress goes back up for
 *  that date, with no arrival. Only that date changes. */
export async function putUp(date, now = new Date()) {
  const { appendLedger } = await import('./ownAccordLedger.js');
  const map = await readTakenDown();
  if (!map[date]) return 'left the decorations as they were';
  const { [date]: _gone, ...rest } = map;
  await writeTakenDown(rest);
  await appendLedger({ date, gesture: 'put-up', source: 'him', at: now.toISOString() });
  return 'put the decorations back up';
}
