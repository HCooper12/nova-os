// THE CHEST'S PARTS (mockup 137): "Split your chest into upper and mid?"
// A READING preference only. Chest stays one muscle group for credit,
// targets and ranges; this store only says how the body map reads it.
// Each answer is one inbox record on the rails (kind 'muscle-parts', filed,
// with undoData), so Undo (inbox.js undoFiling) puts the previous state back.

import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dataRoot = () => process.env.NOVA_DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const FILE = () => path.join(dataRoot(), 'muscle-parts.json');

export const PARTS_MUSCLES = ['Chest'];
export const PARTS_ANSWERS = ['yes', 'no'];

export async function partsState() {
  if (!existsSync(FILE())) return {};
  try {
    const raw = JSON.parse(await readFile(FILE(), 'utf8'));
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch { return {}; }
}

async function save(state) {
  await mkdir(dataRoot(), { recursive: true });
  const tmp = `${FILE()}.tmp`;
  await writeFile(tmp, JSON.stringify(state), 'utf8');
  await rename(tmp, FILE());
}

export async function answerParts(vaultPath, { muscle, answer } = {}) {
  if (!PARTS_MUSCLES.includes(muscle)) throw new Error(`Only ${PARTS_MUSCLES.join(', ')} can be split into parts for now`);
  if (!PARTS_ANSWERS.includes(answer)) throw new Error('answer must be "yes" or "no"');
  const state = await partsState();
  const before = state[muscle] || null;
  const at = new Date().toISOString();
  const title = answer === 'yes' ? `${muscle} reads in two parts` : `${muscle} kept as one part`;
  const { createRecord } = await import('./inboxStore.js');
  const id = randomUUID().slice(0, 8);
  const record = await createRecord({
    id,
    kind: 'muscle-parts',
    text: title,
    source: 'train',
    mode: 'auto',
    status: 'filed',
    auto: true,
    createdAt: at,
    filedAt: at,
    destination: `Body map: ${title.toLowerCase()}`,
    decision: { route: 'muscle-parts', confidence: 'high', title, reason: 'His own answer about how the body map reads this muscle.', by: 'code', payload: { muscle, answer } },
    undoData: { kind: 'muscle-parts', muscle, before, recordId: id },
  });
  await save({ ...state, [muscle]: { answer, recordId: record.id, at } });
  return record;
}

// the undo half: the entry goes back exactly as it was (deleted when there was
// none), and only while this answer is the one standing. Undoing an older
// answer put back what stood before it, over his newer one (review, 13 Dec).
export async function undoParts(undo) {
  const muscle = undo?.muscle;
  if (!PARTS_MUSCLES.includes(muscle)) throw new Error('that answer names no muscle');
  const state = await partsState();
  if (undo.recordId && state[muscle]?.recordId !== undo.recordId) {
    throw new Error(`a newer answer about the ${muscle.toLowerCase()} stands, so undo that one first`);
  }
  if (undo.before) state[muscle] = undo.before; else delete state[muscle];
  await save(state);
  return `${muscle} reads as it did before`;
}
