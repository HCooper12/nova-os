// WHAT HIS PLATE WEIGHS (28 Dec 2026, mockup 152, his yes). Weighed empty once,
// so dinner can go on the scale already served and Nova takes the plate off.
// One small file, kept on the Mac so every device of his knows the same plate.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = () => process.env.NOVA_DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const file = () => path.join(root(), 'plate-weight.json');
// lighter is a sheet of paper, heavier is not a plate
const LIGHTEST = 20; const HEAVIEST = 3000;

export async function getPlateWeight() {
  try {
    const { g, at } = JSON.parse(await readFile(file(), 'utf8'));
    return g > 0 ? { g, at: at || null } : { g: null, at: at || null };
  } catch (e) {
    if (e.code === 'ENOENT') return { g: null, at: null };
    throw e; // unreadable is not "never weighed"
  }
}

/** `g` null forgets it. `at`: when he weighed it, so an older phone never wins. */
export async function setPlateWeight(g, at = new Date().toISOString()) {
  const n = g == null ? null : Math.round(Number(g));
  if (n != null && !(n >= LIGHTEST && n <= HEAVIEST)) throw new Error(`a plate weighs between ${LIGHTEST} and ${HEAVIEST} g`);
  const when = Number.isNaN(Date.parse(at)) ? new Date().toISOString() : new Date(at).toISOString();
  const now = await getPlateWeight();
  if (now.at && now.at > when) return now;
  await mkdir(root(), { recursive: true });
  const tmp = `${file()}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify({ g: n, at: when }));
  await rename(tmp, file());
  return { g: n, at: when };
}
