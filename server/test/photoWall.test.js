// The photo wall (lib/photoWall.js): no agent Nova starts can open his
// progress photos, by any tool, and Coach's eye still can. Proven with a
// stand-in CLI that is a shell, the case a Claude deny rule did not stop.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, chmod, rm } from 'node:fs/promises';
import { readFileSync, readdirSync, existsSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { raisePhotoWall, eyeBin, WALLED_BIN, PHOTO_WALL_REL } from '../lib/photoWall.js';
import { vaultRead, vaultList, vaultSearch } from '../lib/localAsk.js';
import { sandboxed } from '../lib/sandbox.js';

const mac = process.platform === 'darwin';
const root = realpathSync(await mkdtemp(path.join(tmpdir(), "nova-wall's ")));
const vault = path.join(root, "Hayden's Vault");
const photos = path.join(vault, PHOTO_WALL_REL);
await mkdir(photos, { recursive: true });
await writeFile(path.join(photos, 'photos.json'), '{"secret":"PELICAN77"}');
await writeFile(path.join(photos, 'note.md'), 'PELICAN77');
await writeFile(path.join(vault, 'Wiki/Health/other.md'), 'OTTER42');
const fake = path.join(root, 'claude');
await writeFile(fake, '#!/bin/sh\nexec /bin/sh -c "$1"\n');
await chmod(fake, 0o755);
const env = { PATH: process.env.PATH, VAULT_PATH: vault, CLAUDE_BIN: fake };
if (mac) raisePhotoWall(env);
test.after(() => rm(root, { recursive: true, force: true }));

const run = (bin, script, e = env) => {
  try { return execFileSync(bin, [script], { env: e, cwd: vault, encoding: 'utf8', stdio: 'pipe' }); } catch (err) { return `${err.stdout || ''}${err.stderr || ''}`; }
};
const P = `${PHOTO_WALL_REL}/photos.json`;

test('every lane is pointed at the walled CLI, once', { skip: !mac }, () => {
  assert.equal(env.CLAUDE_BIN, WALLED_BIN);
  assert.equal(env.NOVA_CLAUDE_BIN, WALLED_BIN);
  assert.equal(env.NOVA_REAL_CLAUDE, fake);
  assert.equal(raisePhotoWall(env), false, 'a second call never wraps the wrapper');
  assert.equal(env.NOVA_REAL_CLAUDE, fake);
});

test('a shell behind the wall cannot read, list, copy, change or link to a photo, and reads the rest of the vault', { skip: !mac }, () => {
  assert.doesNotMatch(run(env.CLAUDE_BIN, `cat "${P}"`), /PELICAN/);
  assert.doesNotMatch(run(env.CLAUDE_BIN, `python3 -c 'print(open("${P}").read())'`), /PELICAN/);
  assert.doesNotMatch(run(env.CLAUDE_BIN, `ls "${PHOTO_WALL_REL}"`), /photos\.json/);
  assert.doesNotMatch(run(env.CLAUDE_BIN, 'grep -r PELICAN . '), /PELICAN77/);
  assert.doesNotMatch(run(env.CLAUDE_BIN, `ln -s "$PWD/${P}" ../link; cat ../link`), /PELICAN/);
  run(env.CLAUDE_BIN, `rm -f "${P}"; echo x > "${P}"`);
  assert.match(readFileSync(path.join(photos, 'photos.json'), 'utf8'), /PELICAN77/);
  assert.match(run(env.CLAUDE_BIN, 'cat Wiki/Health/other.md'), /OTTER42/);
});

test("Coach's eye uses the real CLI, so his own tap still works", { skip: !mac }, () => {
  assert.equal(eyeBin(env), fake);
  assert.match(run(eyeBin(env), `cat "${P}"`), /PELICAN77/);
  const src = readFileSync(new URL('../lib/coachEye.js', import.meta.url), 'utf8');
  assert.match(src, /spawn\(eyeBin\(\), \[/);
  assert.doesNotMatch(src, /process\.env\.(NOVA_)?CLAUDE_BIN/);
});

test('a build carries the same rule in its own sandbox, and the walled CLI still starts inside it', { skip: !mac }, async () => {
  const proj = path.join(root, 'proj');
  await mkdir(proj, { recursive: true });
  const had = process.env.NOVA_PHOTO_WALL;
  process.env.NOVA_PHOTO_WALL = env.NOVA_PHOTO_WALL;
  try {
    const go = (script) => {
      const r = sandboxed(WALLED_BIN, [script], proj);
      try { return execFileSync(r.cmd, r.args, { env: { ...r.env, ...env, NOVA_WALLED: r.env.NOVA_WALLED }, cwd: proj, encoding: 'utf8', stdio: 'pipe' }); } catch (e) { return `${e.stdout || ''}${e.stderr || ''}`; }
    };
    assert.match(go('echo started; cat "$VAULT_PATH/Wiki/Health/other.md"'), /started[\s\S]*OTTER42/);
    assert.doesNotMatch(go(`cat "$VAULT_PATH/${P}"`), /PELICAN/);
  } finally { if (had === undefined) delete process.env.NOVA_PHOTO_WALL; else process.env.NOVA_PHOTO_WALL = had; }
});

test("the local model's vault tools never open, list or search the folder", async () => {
  assert.doesNotMatch(await vaultRead(vault, { path: P }), /PELICAN/);
  assert.doesNotMatch(await vaultList(vault, { folder: 'Wiki/Health' }), /Progress Photos/);
  assert.doesNotMatch(await vaultList(vault, { folder: PHOTO_WALL_REL }), /photos\.json/);
  assert.doesNotMatch(await vaultSearch(vault, { query: 'PELICAN77' }), /:\d+: PELICAN/);
  assert.match(await vaultSearch(vault, { query: 'OTTER42' }), /OTTER42/);
});

test('the wall goes up before any lane is loaded', () => {
  const lines = readFileSync(new URL('../index.js', import.meta.url), 'utf8').split('\n').filter((l) => /^import /.test(l));
  const at = lines.findIndex((l) => l.includes('./lib/photoWallBoot.js'));
  assert.ok(at > lines.findIndex((l) => l.includes('dotenv/config')), 'after dotenv, which holds VAULT_PATH');
  assert.deepEqual(lines.slice(0, at).filter((l) => l.includes('./')).map((l) => l.match(/\.\/[\w/.]+/)[0]), ['./lib/tosGuard.js']);
  assert.ok(existsSync(WALLED_BIN));
  // in git and executable: an ignored folder once held it, and a release
  // without it could start no agent at all
  const row = execFileSync('git', ['ls-files', '-s', WALLED_BIN], { cwd: path.dirname(WALLED_BIN), encoding: 'utf8' });
  assert.match(row, /^100755 /);
});

test('no rehearsal copy of the vault ever carries the photos (22 Dec 2026)', () => {
  const dir = fileURLToPath(new URL('../../scripts/', import.meta.url));
  const copies = readdirSync(dir).filter((f) => /\.(mjs|cjs|js|sh)$/.test(f))
    .flatMap((f) => readFileSync(path.join(dir, f), 'utf8').split('\n').filter((l) => /['"`]?rsync['"`]?/.test(l) && /vault/i.test(l) && !/^\s*\/\//.test(l)).map((l) => [f, l]));
  assert.ok(copies.length >= 2, 'the two scripts that copy the vault are found');
  for (const [f, l] of copies) assert.match(l, /'--exclude', PHOTO_FOLDER/, `${f} copies the vault with the photos in it`);
});
