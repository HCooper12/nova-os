import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// PRESENCE: the days he actually arrived.
//
// Day sense wants to say "first day back after 4 days away". Nothing recorded
// when he arrived, so this keeps one small record per day: when he first
// showed up, when he last did, and how many times. It only supplies a fact.
// Whether the fact deserves a word is for the model to judge.
//
// The history starts the day this ships. An empty history is not an absence,
// so a first arrival ever produces no signal.

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataRoot = () => process.env.NOVA_DATA_DIR || path.join(__dirname, '..', 'data');
const FILE = () => path.join(dataRoot(), 'presence.json');

export const KEEP_DAYS = 400;
// A gap is worth a fact from three whole days with no arrival. A weekend away
// from the app is ordinary and says nothing.
export const MIN_DAYS_AWAY = 3;

const pad = (n) => String(n).padStart(2, '0');
function localDay(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

// whole days from a to b, both YYYY-MM-DD, immune to daylight saving
function daysBetween(a, b) {
  const [ya, ma, da] = a.split('-').map(Number);
  const [yb, mb, db] = b.split('-').map(Number);
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86400000);
}

export async function readPresence() {
  if (!existsSync(FILE())) return { days: {} };
  try {
    const raw = JSON.parse(await readFile(FILE(), 'utf8'));
    const days = {};
    for (const [k, v] of Object.entries(raw?.days || {})) {
      if (DAY_RE.test(k) && v && typeof v === 'object') days[k] = { first: v.first, last: v.last, count: Number(v.count) || 1 };
    }
    return { days };
  } catch {
    return { days: {} };
  }
}

async function writePresence(rec) {
  await mkdir(dataRoot(), { recursive: true });
  const tmp = FILE() + '.tmp';
  await writeFile(tmp, JSON.stringify(rec, null, 2), 'utf8');
  await rename(tmp, FILE());
}

let chain = Promise.resolve();

// Records one arrival. Returns the day's record.
export function noteArrival(now = new Date()) {
  const run = chain.catch(() => {}).then(async () => {
    const rec = await readPresence();
    const day = localDay(now);
    const at = now.toISOString();
    const cur = rec.days[day];
    rec.days[day] = cur ? { first: cur.first, last: at, count: cur.count + 1 } : { first: at, last: at, count: 1 };
    const keep = Object.keys(rec.days).sort().slice(-KEEP_DAYS);
    rec.days = Object.fromEntries(keep.map((k) => [k, rec.days[k]]));
    await writePresence(rec);
    return rec.days[day];
  });
  chain = run.catch(() => {});
  return run;
}

// Signals for one date. The answer depends only on the date asked and the
// record, never on the clock.
export async function presenceSignals(dateISO) {
  if (!DAY_RE.test(String(dateISO))) return [];
  const { days } = await readPresence();
  if (!days[dateISO]) return [];
  const earlier = Object.keys(days).filter((d) => d < dateISO).sort();
  if (!earlier.length) return [];
  const prev = earlier[earlier.length - 1];
  const n = daysBetween(prev, dateISO) - 1; // whole days with no arrival between the two
  if (n < MIN_DAYS_AWAY) return [];
  return [{
    id: `presence:back-after:${n}`,
    kind: 'presence',
    label: `First day back after ${n} days away`,
    source: 'his arrivals',
    date: dateISO,
  }];
}
