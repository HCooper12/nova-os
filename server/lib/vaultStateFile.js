import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { backupFile } from './backup.js';

// Shared cache for the single-file vault state modules (rotation, shopping
// list, workout routines, exercise library, exercise state).
//
// Why a cache at all: the vault lives on iCloud Drive, and re-reading a file
// from a long-running process shortly after writing it has been observed to
// intermittently return the stale pre-write version (an iCloud
// FileProvider/fs-caching quirk; a fresh process reads the same path fine).
// So the last state this process read or wrote stays authoritative.
//
// Why not forever (the old behavior): Obsidian edits these same files. With
// an eternal cache, a user edit made while the server is running gets
// silently clobbered by Nova's next write. So before trusting the cache we
// stat the file — an mtime this process didn't produce means an external
// edit, and the disk version wins. Two guards keep the original quirk fixed:
// the cache is trusted unconditionally for a short grace window after our own
// write (exactly the stale-read window), and a re-read that returns
// byte-identical content to our last write is recognized as that write
// surfacing late, not as an external edit.

// Env override exists for tests, which need the grace window out of the way
// to exercise external-edit detection without waiting.
const GRACE_MS = Number(process.env.NOVA_VAULT_GRACE_MS ?? 10_000);

export function createVaultStateFile({ relPath, parse, empty }) {
  let cached = null;
  let loaded = false;
  let knownMtimeMs = null; // mtime as of our last read/write (null = file absent)
  let lastWrittenRaw = null;
  let lastWriteAt = 0;
  // A read that failed for any reason but absence (iCloud refuses reads of
  // an evicted file in bursts: EDEADLK, "Unknown system error -11", all over
  // the log on 11 Dec 2026) leaves the file UNKNOWN, not empty. Handed back as
  // empty and cached, the next write puts back whatever the caller built from
  // nothing: the exercise library reseeded over his real one, his routines
  // replaced by a single edit, every lift's last sets but one session's gone.
  // So a failed read is never cached, the next load reads again, and writes
  // refuse until a read succeeds.
  let unreadable = null;

  async function mtimeOf(full) {
    try {
      return (await stat(full)).mtimeMs;
    } catch {
      return null;
    }
  }

  async function readDisk(full) {
    try {
      const raw = await readFile(full, 'utf8');
      return { raw, value: parse(raw), failed: null };
    } catch (err) {
      return { raw: null, value: empty(), failed: err?.code === 'ENOENT' ? null : err };
    }
  }

  return {
    async load(vaultPath) {
      const full = path.join(vaultPath, relPath);
      if (!loaded) {
        const mtime = await mtimeOf(full);
        const { value, failed } = await readDisk(full);
        unreadable = failed;
        if (failed) return value;
        knownMtimeMs = mtime;
        cached = value;
        loaded = true;
        return cached;
      }
      if (Date.now() - lastWriteAt < GRACE_MS) return cached;
      const mtime = await mtimeOf(full);
      if (mtime === knownMtimeMs) return cached;
      const { raw, value, failed } = await readDisk(full);
      unreadable = failed;
      if (failed) return cached; // the last good copy; read again next time
      if (raw !== null && raw === lastWrittenRaw) {
        knownMtimeMs = mtime;
        return cached;
      }
      cached = value;
      knownMtimeMs = mtime;
      lastWrittenRaw = null;
      return cached;
    },

    async write(vaultPath, content, value) {
      const full = path.join(vaultPath, relPath);
      if (unreadable) throw new Error(`${relPath} could not be read (${unreadable.code || unreadable.message}), so it is not being written over`);
      await mkdir(path.dirname(full), { recursive: true });
      await backupFile(full);
      await writeFile(full, content, 'utf8');
      cached = value;
      loaded = true;
      lastWrittenRaw = content;
      lastWriteAt = Date.now();
      knownMtimeMs = await mtimeOf(full);
    },

    // Why the last read failed, or null when it worked. A caller that finds
    // nothing in what load() handed back can then say the file could not be
    // read, instead of "not found" (a refused first read looks empty).
    readFailure() {
      return unreadable;
    },

    // Test hook: reset module-level state between test cases.
    _reset() {
      cached = null;
      loaded = false;
      knownMtimeMs = null;
      lastWrittenRaw = null;
      lastWriteAt = 0;
      unreadable = null;
    },
  };
}

// Serialize read-modify-write cycles on a shared file — concurrent updates
// would otherwise race and silently drop one of them.
export function createWriteLock() {
  let chain = Promise.resolve();
  return function withLock(fn) {
    const run = chain.catch(() => {}).then(fn);
    chain = run.catch(() => {});
    return run;
  };
}
