import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { keyOf } from '../../src/shopAisle.js';

// THE AISLE, BY CODE FIRST (18 Oct 2026). His report: "I can't add items
// unless my Claude usage is active". Every add went past a model to pick a
// category, and when his usage ran out the add failed and the item was lost.
// Sorting is the model's job only for what code cannot place: an item goes on
// the list at once, in the aisle code knows, and a model (when there is one)
// tidies only the unknowns afterwards.
//
// Two sources, in order: what HIS list has filed this name under before (the
// memory, server/data/shopping-categories.json, operational and rebuildable),
// then a plain word table. No match is an honest "unknown", never a guess.
// The table and the guess live in src/shopAisle.js since mockup 142, so the
// phone sorts a recipe added with no signal exactly as the Mac does.
export { guessCategory, keyOf } from '../../src/shopAisle.js';

const DATA_DIR = () => process.env.NOVA_DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const MEMORY = () => path.join(DATA_DIR(), 'shopping-categories.json');

export async function loadCategoryMemory() {
  try { return JSON.parse(await readFile(MEMORY(), 'utf8')) || {}; } catch { return {}; }
}

// remember where a name was filed (by a model, or by him moving it)
export async function rememberCategories(pairs) {
  const mem = await loadCategoryMemory();
  let changed = false;
  for (const { name, category } of pairs || []) {
    const k = keyOf(name);
    if (!k || !category || mem[k] === category) continue;
    mem[k] = category;
    changed = true;
  }
  if (!changed) return mem;
  await mkdir(DATA_DIR(), { recursive: true });
  await writeFile(MEMORY(), JSON.stringify(mem, null, 2), 'utf8');
  return mem;
}
