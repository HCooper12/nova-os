// THE JOURNAL WALL (his words, 31 Dec 2026: "Keep private for now and make a
// note of it somewhere that it's private in case I remember and want to
// change it for agent access").
//
// Private is the default, and what a missing or broken setting means. While
// it is private, no agent Nova starts can read Wiki/Journal by any tool: it is
// the same macOS refusal as the photo wall (lib/photoWall.js, lib/claude-walled.sh,
// lib/sandbox.js), read from the environment each time a lane is started. The
// lanes that are handed the journal by code get it with his entries left out
// (journalForAgents), and the page list every search and agent reads has no
// journal in it (lib/vault.js). Nova's own Journal page, his Notes list and
// the Notion copy are his, and still see everything.
//
// What it does not cover: words he says or types to Nova himself, and a
// Claude session he opens in a terminal.
import { readFileSync, existsSync, mkdirSync, realpathSync } from 'node:fs';
import { mkdir, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dataRoot = () => process.env.NOVA_DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const PREFS_PATH = () => path.join(dataRoot(), 'journal-privacy.json');
export const JOURNAL_WALL_REL = 'Wiki/Journal';

/** Closed unless the file says, in so many words, that he opened it. */
export function journalPrivate() {
  try { return JSON.parse(readFileSync(PREFS_PATH(), 'utf8'))?.private !== false; } catch { return true; }
}

/** The path is the journal folder or something in it, however it is spelled. */
export function inJournal(rel) {
  const p = path.posix.normalize(String(rel || '').split(path.sep).join('/')).replace(/^\.?\//, '').toLowerCase();
  return p === JOURNAL_WALL_REL.toLowerCase() || p.startsWith(`${JOURNAL_WALL_REL.toLowerCase()}/`);
}
/** Closed to agents right now. */
export const walledOff = (rel) => inJournal(rel) && journalPrivate();

/** Put the setting where every lane's sandbox reads it. */
export function raiseJournalWall(env = process.env, { platform = process.platform } = {}) {
  delete env.NOVA_JOURNAL_WALL;
  if (platform !== 'darwin' || !env.VAULT_PATH || !existsSync(env.VAULT_PATH) || !journalPrivate()) return false;
  // a sandbox rule on an unresolved path matches nothing, so the folder must exist
  const dir = path.join(env.VAULT_PATH, JOURNAL_WALL_REL);
  mkdirSync(dir, { recursive: true });
  env.NOVA_JOURNAL_WALL = realpathSync(dir);
  return true;
}

export async function setJournalPrivate(value) {
  if (typeof value !== 'boolean') throw new Error('private must be true or false');
  await mkdir(dataRoot(), { recursive: true });
  const tmp = `${PREFS_PATH()}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify({ private: value, updatedAt: new Date().toISOString() }, null, 2), 'utf8');
  await rename(tmp, PREFS_PATH());
  raiseJournalWall();
  return { private: value };
}
