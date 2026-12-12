// The local voice joins Kokoro's chunks into one track (server/voice/
// chunkjoin.py). Each chunk arrives shaped (1, n); the old join demanded equal
// lengths, so every line Kokoro split in two went unspoken with a 500. Run
// with the sidecar's own Python; skipped on a machine without the voice env.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const VOICE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'voice');
const PY = path.join(VOICE, 'env', 'bin', 'python');

test('chunks of different lengths join end to end into one flat track', { skip: existsSync(PY) ? false : 'no voice env on this machine' }, () => {
  const code = [
    'import sys',
    `sys.path.insert(0, ${JSON.stringify(VOICE)})`,
    'import numpy as np',
    'from chunkjoin import join_chunks',
    // the two sizes from his log, 2 Dec: the first chunk then the second, in order
    'w = join_chunks([np.zeros((1, 39000), dtype=np.float32), np.ones((1, 32400), dtype=np.float32)])',
    'assert w.shape == (71400,), w.shape',
    'assert w[38999] == 0 and w[39000] == 1',
    // a single chunk passes through flat, and no chunks is an honest error
    'assert join_chunks([np.ones((1, 5))]).shape == (5,)',
    'try:',
    '    join_chunks([])',
    '    raise SystemExit("no chunks must raise")',
    'except ValueError:',
    '    pass',
    'print("joined")',
  ].join('\n');
  const r = spawnSync(PY, ['-I', '-c', code], { encoding: 'utf8', timeout: 60000 });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  assert.match(r.stdout, /joined/);
});
