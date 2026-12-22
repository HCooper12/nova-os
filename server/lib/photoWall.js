// THE PHOTO WALL (his words, 22 Dec 2026: "Ensure that the photos are private
// and only I am able to see it"; "Coach can see the photos I allow").
//
// Nova's agents read his vault, and his progress photos live in it, so without
// this any of them could open one. A Claude deny rule is not enough: probed on
// 22 Dec, it stopped Read, Grep and Glob, and a lane with a shell read the
// file anyway through python. So the wall is macOS's own (sandbox-exec),
// which holds for the CLI and everything it starts.
//
// Thirty-odd modules each read CLAUDE_BIN from the environment as they load.
// Setting it once, before any of them is imported (index.js imports this right
// after dotenv), puts every lane behind the wall, and a lane written later is
// behind it too. Builds already run inside their own sandbox, and one cannot
// be started inside another, so lib/sandbox.js carries the same rule itself.
//
// What it does not cover: a Claude session he opens himself in a terminal.

import path from 'node:path';
import os from 'node:os';
import { existsSync, mkdirSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const PHOTO_FOLDER = 'Progress Photos';
export const PHOTO_WALL_REL = `Wiki/Health/${PHOTO_FOLDER}`;
export const WALLED_BIN = fileURLToPath(new URL('./claude-walled.sh', import.meta.url));

/** Point every lane at the walled CLI. Safe to call twice. */
export function raisePhotoWall(env = process.env, { platform = process.platform } = {}) {
  if (platform !== 'darwin' || !env.VAULT_PATH || env.CLAUDE_BIN === WALLED_BIN) return false;
  if (!existsSync(env.VAULT_PATH) || !existsSync(WALLED_BIN)) return false;
  // the sandbox matches REAL paths, and a rule on an unresolved one matches
  // nothing: make the folder first so it can be resolved
  const dir = path.join(env.VAULT_PATH, PHOTO_WALL_REL);
  mkdirSync(dir, { recursive: true });
  env.NOVA_PHOTO_WALL = realpathSync(dir);
  env.NOVA_REAL_CLAUDE = env.CLAUDE_BIN || path.join(os.homedir(), '.local/bin/claude');
  env.CLAUDE_BIN = WALLED_BIN;
  env.NOVA_CLAUDE_BIN = WALLED_BIN;
  return true;
}

/** The real CLI, for the one lane he lets see a photo (lib/coachEye.js). */
export const eyeBin = (env = process.env) => env.NOVA_REAL_CLAUDE || env.NOVA_CLAUDE_BIN || env.CLAUDE_BIN || 'claude';
