// A BREAK FROM LOGGING, AS HE SAID IT (mockup 143, approved 19 Dec 2026).
// Home asks once, on the third day without a log: "Taking a break, or has
// logging stopped working?" Taking a break settles it until he next logs:
// Fuel says "On a break since 10 Dec", protein nudges stop, nothing asks
// again, and Coach and the Monday review read the days as a break, never as
// days he ate nothing.
//
// The break is keyed to the last log it was declared over (`over`), so the
// next log ends it by itself: src/foodGap.js compares, nothing has to write.
// Operational state, not his record, so it lives in server/data. One file,
// written whole through a rename.
import { readFile, writeFile, mkdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FILE = () => path.join(process.env.NOVA_DATA_DIR || path.join(__dirname, '..', 'data'), 'fuel-break.json');
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export async function readBreak() {
  try {
    const b = JSON.parse(await readFile(FILE(), 'utf8'));
    return b && ISO.test(b.over || '') ? b : null;
  } catch { return null; }
}

// `over`: the date of the last log the break follows (foodGap's lastLog.date)
export async function setBreak(over, now = new Date()) {
  if (!ISO.test(String(over || ''))) throw new Error('a break needs the date of the last log it follows');
  const b = { over, at: now.toISOString() };
  await mkdir(path.dirname(FILE()), { recursive: true });
  const tmp = `${FILE()}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmp, JSON.stringify(b, null, 2), 'utf8');
  await rename(tmp, FILE());
  return b;
}

export async function clearBreak() {
  await rm(FILE(), { force: true });
  return null;
}
