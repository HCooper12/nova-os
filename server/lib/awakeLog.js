// AWAKE, NOTED (12 Dec 2026, his yes to step 2 of design/ALWAYS-ON-STUDY.md).
//
// The study found Nova's server log silent for about a third of the last 30
// days, mostly overnight. A silence cannot tell "the Mac was asleep" from
// "nothing happened", so the count was uncertain. Every five minutes this
// appends one line saying the server was awake, with the power source and
// the lid as macOS reports them. A gap between two lines is time the Mac was
// asleep or the server was down, and the line before a gap says how it went
// (on battery or the charger, lid open or shut). Lines older than 60 days are
// dropped once a day. Nothing reads this while Nova runs; the two-week
// recount does, through awakeGaps().

import { execFile } from 'node:child_process';
import path from 'node:path';
import { mkdir, appendFile, readFile, writeFile, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataRoot = () => process.env.NOVA_DATA_DIR || path.join(__dirname, '..', 'data');
export const AWAKE_PATH = () => path.join(dataRoot(), 'machine', 'awake.jsonl');

export const AWAKE_EVERY_MS = 5 * 60_000;
export const KEEP_DAYS = 60;
const READ_LIMIT_MS = 5_000;

// `pmset -g batt` starts "Now drawing from 'AC Power'" or "'Battery Power'".
export function parsePower(text) {
  const m = /drawing from '([^']+)'/.exec(String(text || ''));
  if (!m) return null;
  if (/AC Power/i.test(m[1])) return 'ac';
  if (/Battery/i.test(m[1])) return 'battery';
  return null;
}

// `ioreg -r -k AppleClamshellState -d 4` holds `"AppleClamshellState" = No`
// while the lid is open and `= Yes` once it is shut.
export function parseLid(text) {
  const m = /"AppleClamshellState"\s*=\s*(Yes|No)/.exec(String(text || ''));
  if (!m) return null;
  return m[1] === 'Yes' ? 'closed' : 'open';
}

function read(cmd, args) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: READ_LIMIT_MS }, (err, stdout) => resolve(err ? '' : String(stdout)));
  });
}

export const readPower = async () => parsePower(await read('/usr/bin/pmset', ['-g', 'batt']));
export const readLid = async () => parseLid(await read('/usr/sbin/ioreg', ['-r', '-k', 'AppleClamshellState', '-d', '4']));

// One line. Never throws: a reader that fails leaves its field null, and a
// line that cannot be written is reported to the caller as false.
export async function noteAwake({ now = new Date(), power = readPower, lid = readLid } = {}) {
  const safe = async (fn) => { try { return await fn(); } catch { return null; } };
  const line = { t: now.toISOString(), power: await safe(power), lid: await safe(lid) };
  try {
    await mkdir(path.dirname(AWAKE_PATH()), { recursive: true });
    await appendFile(AWAKE_PATH(), `${JSON.stringify(line)}\n`);
    return line;
  } catch {
    return false;
  }
}

export function parseLines(text) {
  const out = [];
  for (const raw of String(text || '').split('\n')) {
    if (!raw.trim()) continue;
    try {
      const o = JSON.parse(raw);
      if (o && typeof o.t === 'string' && !Number.isNaN(Date.parse(o.t))) out.push(o);
    } catch { /* a torn last line from a crash is skipped */ }
  }
  return out;
}

// Keep the last KEEP_DAYS days. Written to a temp file and renamed, so a
// crash mid-prune leaves the old file whole.
export async function pruneAwake({ now = new Date(), keepDays = KEEP_DAYS } = {}) {
  let text;
  try { text = await readFile(AWAKE_PATH(), 'utf8'); } catch { return { kept: 0, dropped: 0 }; }
  const cutoff = now.getTime() - keepDays * 86_400_000;
  const all = parseLines(text);
  const keep = all.filter((o) => Date.parse(o.t) >= cutoff);
  const body = keep.map((o) => JSON.stringify(o)).join('\n') + (keep.length ? '\n' : '');
  const tmp = `${AWAKE_PATH()}.tmp`;
  await writeFile(tmp, body);
  await rename(tmp, AWAKE_PATH());
  return { kept: keep.length, dropped: text.split('\n').filter((l) => l.trim()).length - keep.length };
}

// The recount's reading: every stretch longer than minGapMs between two
// lines, with how the Mac stood just before it went quiet.
export function awakeGaps(lines, { minGapMs = 15 * 60_000 } = {}) {
  const sorted = [...lines].sort((a, b) => Date.parse(a.t) - Date.parse(b.t));
  const gaps = [];
  for (let i = 1; i < sorted.length; i += 1) {
    const from = Date.parse(sorted[i - 1].t);
    const to = Date.parse(sorted[i].t);
    if (to - from > minGapMs) {
      gaps.push({
        from: sorted[i - 1].t,
        to: sorted[i].t,
        hours: Math.round(((to - from) / 3_600_000) * 10) / 10,
        power: sorted[i - 1].power ?? null,
        lid: sorted[i - 1].lid ?? null,
      });
    }
  }
  return gaps;
}

const localDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// A line at start (a restart shows as a gap closed by this line), then every
// five minutes; the prune runs with the first line of each local day.
export function startAwakeLog({ every = AWAKE_EVERY_MS, firstAfter = 5_000 } = {}) {
  let busy = false;
  let prunedOn = null;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      const now = new Date();
      await noteAwake({ now });
      if (prunedOn !== localDay(now)) {
        prunedOn = localDay(now);
        await pruneAwake({ now }).catch((e) => console.log(`awake-log: prune failed: ${e.message}`));
      }
    } finally {
      busy = false;
    }
  };
  const first = setTimeout(tick, firstAfter);
  const iv = setInterval(tick, every);
  first.unref?.();
  iv.unref?.();
  return () => { clearTimeout(first); clearInterval(iv); };
}
