// The journal wall (lib/journalWall.js): his journal is private until he opens
// it, for every way an agent could come by the words. A stand-in CLI that is
// a shell proves the macOS half, as in photoWall.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, readFile, chmod, rm } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const mac = process.platform === 'darwin';
const root = realpathSync(await mkdtemp(path.join(tmpdir(), "nova-journal's ")));
process.env.NOVA_DATA_DIR = path.join(root, 'data');
const vault = path.join(root, "Hayden's Vault");
process.env.VAULT_PATH = vault;
await mkdir(path.join(vault, 'Wiki/Journal'), { recursive: true });
await mkdir(path.join(vault, 'Wiki/Concepts'), { recursive: true });
await writeFile(path.join(vault, 'Wiki/index.md'), '# Index\n\n## Journal\n\n## Concepts\n');
await writeFile(path.join(vault, 'Wiki/Concepts/Otter.md'), '# Otter\n\nOTTER42 is a public page.\n');
const fake = path.join(root, 'claude');
await writeFile(fake, '#!/bin/sh\nexec /bin/sh -c "$1"\n');
await chmod(fake, 0o755);
process.env.CLAUDE_BIN = fake;

const { raisePhotoWall, WALLED_BIN } = await import('../lib/photoWall.js');
const W = await import('../lib/journalWall.js');
const J = await import('../lib/journal.js');
const { Vault } = await import('../lib/vault.js');
const { vaultRead, vaultList, vaultSearch } = await import('../lib/localAsk.js');
const { sandboxed } = await import('../lib/sandbox.js');
const { journalWeekContext } = await import('../lib/weeklyDebrief.js');
const { journalInsightLines } = await import('../lib/healthInsight.js');
const { searchVault, forgetIndex } = await import('../lib/recall.js');
if (mac) raisePhotoWall(process.env);
W.raiseJournalWall();
test.after(() => rm(root, { recursive: true, force: true }));

const SECRET = 'PELICAN77 is what I am carrying out of this year.';
const his = await J.addEntry(vault, { text: SECRET, author: 'hayden', tag: 'deep' });
await J.addEntry(vault, { text: 'HERON9 noted by the plan.', author: 'nova', label: 'Plan today' });
const P = `Wiki/Journal/${his.date}.md`;
const run = (script) => { try { return execFileSync(process.env.CLAUDE_BIN, [script], { cwd: vault, encoding: 'utf8', stdio: 'pipe' }); } catch (e) { return `${e.stdout || ''}${e.stderr || ''}`; } };

test('private is the default, and what a broken setting means', async () => {
  assert.equal(W.journalPrivate(), true);
  await mkdir(process.env.NOVA_DATA_DIR, { recursive: true });
  for (const bad of ['{', 'null', '{"private":"no"}', '[]']) {
    await writeFile(path.join(process.env.NOVA_DATA_DIR, 'journal-privacy.json'), bad);
    assert.equal(W.journalPrivate(), true, bad);
  }
  await assert.rejects(W.setJournalPrivate('false'));
});

test('a shell started by any lane cannot read, list, search or copy it, backups included', { skip: !mac }, () => {
  assert.equal(process.env.CLAUDE_BIN, WALLED_BIN);
  for (const s of [`cat "${P}"`, `python3 -c 'print(open("${P}").read())'`, 'grep -r PELICAN .', 'ls -a Wiki/Journal; cat Wiki/Journal/.nova-backups/*', `ln "${P}" ../hard; cat ../hard`, `cp -R Wiki/Journal ../copy; cat ../copy/*`]) {
    assert.doesNotMatch(run(s), /PELICAN77|HERON9/, s);
  }
  assert.match(run('cat Wiki/Concepts/Otter.md'), /OTTER42/);
});

test('a build is refused it too', { skip: !mac }, async () => {
  const proj = path.join(root, 'proj'); await mkdir(proj, { recursive: true });
  const r = sandboxed(WALLED_BIN, [`echo started; cat "${path.join(vault, P)}"`], proj);
  let out = ''; try { out = execFileSync(r.cmd, r.args, { env: r.env, cwd: proj, encoding: 'utf8', stdio: 'pipe' }); } catch (e) { out = `${e.stdout}${e.stderr}`; }
  assert.match(out, /started/); assert.doesNotMatch(out, /PELICAN77/);
});

test('nothing outside the folder quotes him: index.md, the page list, search, the local model', async () => {
  const index = await readFile(path.join(vault, 'Wiki/index.md'), 'utf8');
  assert.doesNotMatch(index, /PELICAN77/);
  assert.match(index, /2 entries, latest: HERON9/, "Nova's own line still reads as it did");
  const v = new Vault(vault);
  assert.ok(!(await v.listPages()).some((p) => /Journal/.test(p.id)));
  assert.ok((await v.listPages({ his: true })).some((p) => /Journal/.test(p.id)), 'his own Notes list keeps it');
  for (const id of [P, 'Wiki/Concepts/../Journal/x.md', 'wiki/journal/x.md']) await assert.rejects(v.getPage(id.replace(/\.md$/, '')), { code: 'ENOENT' });
  assert.doesNotMatch(JSON.stringify(await searchVault(vault, 'PELICAN77 carrying')), /PELICAN77/);
  assert.doesNotMatch(await vaultRead(vault, { path: P }), /PELICAN77/);
  assert.doesNotMatch(await vaultRead(vault, { path: his.date }), /PELICAN77/);
  assert.doesNotMatch(await vaultSearch(vault, { query: 'PELICAN77' }), /:\d+: /);
  assert.match(await vaultList(vault, { folder: 'Wiki/Journal' }), /^Refused/);
  assert.match(await vaultSearch(vault, { query: 'OTTER42' }), /OTTER42/);
});

test('the lanes handed the journal by code get it without him, and are told so', async () => {
  const days = await J.journalForAgents(vault);
  const said = `${journalWeekContext(days, '2000-01-01')}\n${journalInsightLines(days).join('\n')}`;
  assert.doesNotMatch(said, /PELICAN77|none\. He wrote/);
  assert.match(said, /HERON9/); assert.match(said, /PRIVATE/i);
  assert.match(J.journalRule(), /PRIVATE/); assert.match(J.journalRule(), /Settings, under Nova/);
  assert.match(JSON.stringify(await J.listEntries(vault)), /PELICAN77/, 'his Journal page and the Notion copy are whole');
});

test('a delete made in Notion leaves none of his words in the inbox record, and still undoes exactly', async () => {
  const { fileNotionDelete, undoNotionDelete } = await import('../lib/notionJournal.js');
  const before = await readFile(path.join(vault, P), 'utf8');
  const removed = await J.deleteEntry(vault, his.novaId);
  const rec = await fileNotionDelete({ vaultPath: vault, novaId: his.novaId, pageId: 'p', removed });
  assert.doesNotMatch(JSON.stringify(rec), /PELICAN77/);
  await undoNotionDelete(vault, rec.undoData);
  assert.equal(await readFile(path.join(vault, P), 'utf8'), before);
});

test('he opens it, agents can read it; he closes it, it is shut again and index.md is cleaned', async () => {
  await W.setJournalPrivate(false); forgetIndex();
  if (mac) assert.match(run(`cat "${P}"`), /PELICAN77/);
  assert.match(await vaultRead(vault, { path: P }), /PELICAN77/);
  assert.match(J.journalRule(), /WHO WROTE A JOURNAL ENTRY/);
  assert.match(journalWeekContext(await J.journalForAgents(vault), '2000-01-01'), /PELICAN77/);
  await J.addEntry(vault, { text: 'PELICAN77 again.', author: 'hayden' });
  assert.match(await readFile(path.join(vault, 'Wiki/index.md'), 'utf8'), /latest: PELICAN77/);
  await W.setJournalPrivate(true); await J.quietIndex(vault); forgetIndex();
  assert.doesNotMatch(await readFile(path.join(vault, 'Wiki/index.md'), 'utf8'), /PELICAN77/);
  if (mac) assert.doesNotMatch(run(`cat "${P}"`), /PELICAN77/);
  assert.doesNotMatch(JSON.stringify(await searchVault(vault, 'PELICAN77 again')), /PELICAN77/);
});

test('the route: private is in the status, a change retires the warm agents, a replayed save keeps no words', async () => {
  const express = (await import('express')).default;
  const { journalRouter } = await import('../routes/journal.js');
  const { idempotency } = await import('../lib/idempotency.js');
  let retired = 0;
  const app = express(); app.use(express.json({ limit: '40mb' })); app.use('/api', idempotency());
  app.use('/api', journalRouter(new Vault(vault), vault, { kickSync: () => {}, retireWarm: () => { retired++; } }));
  const srv = await new Promise((r) => { const x = app.listen(0, '127.0.0.1', () => r(x)); });
  const at = `http://127.0.0.1:${srv.address().port}/api/journal`;
  const send = (method, p, body, headers = {}) => fetch(at + p, { method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  try {
    assert.deepEqual(await (await fetch(`${at}/privacy`)).json(), { private: true });
    assert.equal((await send('PUT', '/privacy', { private: 'no' })).status, 400);
    assert.deepEqual(await (await send('PUT', '/privacy', { private: false })).json(), { private: false });
    assert.deepEqual(await (await send('PUT', '/privacy', { private: true })).json(), { private: true });
    assert.equal(retired, 2);
    const long = `${'A long year. '.repeat(40000)}PELICAN78`; // about 120,000 words
    const first = await (await send('POST', '/entries', { text: long }, { 'idempotency-key': 'journal-wall-1' })).json();
    assert.equal(first.entry.text, long, 'no word limit');
    const again = await (await send('POST', '/entries', { text: long }, { 'idempotency-key': 'journal-wall-1' })).json();
    assert.equal(again.entry.novaId, first.entry.novaId);
    assert.equal((await readFile(path.join(vault, P), 'utf8')).split('PELICAN78').length - 1, 1, 'one copy, however often it is sent');
    await new Promise((r) => setTimeout(r, 150));
    assert.doesNotMatch(await readFile(path.join(process.env.NOVA_DATA_DIR, 'idempotency.json'), 'utf8'), /PELICAN78|A long year/);
  } finally { srv.close(); }
});
