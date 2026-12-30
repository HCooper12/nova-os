// A PAGE IS PARSED ONCE PER VERSION OF ITS FILE (31 Dec 2026). Pins what the
// cache may never do: serve an old page after an edit, hand one caller's
// changes to another, keep a failed read, or remember a deleted file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, utimes, stat, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Vault, _pageCacheSize } from '../lib/vault.js';

const root = await mkdtemp(path.join(tmpdir(), 'nova-pagecache-'));
const dir = path.join(root, 'Wiki', 'Concepts');
await mkdir(dir, { recursive: true });
test.after(() => rm(root, { recursive: true, force: true }));
const file = path.join(dir, 'Demo.md');
const page = (words) => `---\ntype: concept\ntags: [demo]\nsources:\n  - "[[Demo source]] 1:20"\n---\n# Demo\n\n${words}\n`;
const v = new Vault(root);

test('an unchanged page is the same answer, and an edit is seen on the very next read', async () => {
  await writeFile(file, page('First words.'));
  const a = await v.getPage('Wiki/Concepts/Demo');
  assert.deepEqual(a.paragraphs, ['First words.']);
  assert.deepEqual(await v.getPage('Wiki/Concepts/Demo'), a);
  // the same length, so only the stamp can tell
  await writeFile(file, page('Other words.'));
  assert.deepEqual((await v.getPage('Wiki/Concepts/Demo')).paragraphs, ['Other words.']);
  assert.deepEqual((await v.listPages())[0].paragraphs, ['Other words.']);
});

test('an edit that keeps the modified time and the length is still seen (iCloud and rsync can do that)', async () => {
  await writeFile(file, page('Aaaa words.'));
  const st = await stat(file);
  await v.getPage('Wiki/Concepts/Demo');
  await writeFile(file, page('Bbbb words.'));
  await utimes(file, st.atime, st.mtime);
  assert.deepEqual((await v.getPage('Wiki/Concepts/Demo')).paragraphs, ['Bbbb words.']);
});

test("one caller changing its page never reaches another's", async () => {
  await writeFile(file, page('Kept words.'));
  const a = await v.getPage('Wiki/Concepts/Demo');
  a.paragraphs.push('mine'); a.tags.push('mine'); a.links.push('mine'); a.sources[0].title = 'mine'; a.title = 'mine';
  const b = await v.getPage('Wiki/Concepts/Demo');
  assert.deepEqual(b.paragraphs, ['Kept words.']);
  assert.deepEqual(b.tags, ['demo']);
  assert.deepEqual(b.links, []);
  assert.equal(b.sources[0].title, 'Demo source');
  assert.equal(b.title, 'Demo');
});

test('a read that fails is an error each time and is never kept', { skip: process.getuid?.() === 0 }, async () => {
  await writeFile(file, page('Readable again.'));
  await chmod(file, 0o000);
  await assert.rejects(v.getPage('Wiki/Concepts/Demo'));
  await chmod(file, 0o644);
  assert.deepEqual((await v.getPage('Wiki/Concepts/Demo')).paragraphs, ['Readable again.']);
});

test('a deleted page is gone from the list, from getPage and from the cache', async () => {
  const other = path.join(dir, 'Other.md');
  await writeFile(other, page('Other.'));
  assert.equal((await v.listPages()).length, 2);
  await rm(other);
  assert.equal((await v.listPages()).length, 1);
  await assert.rejects(v.getPage('Wiki/Concepts/Other'), { code: 'ENOENT' });
  assert.equal(_pageCacheSize(), 1);
});

test('work kept with samePages is done once per wiki, again after an edit, and never shared by reference', async () => {
  const { samePages } = await import('../lib/vault.js');
  let ran = 0;
  const titles = samePages((pages) => { ran += 1; return pages.map((p) => ({ t: p.paragraphs[0] })); });
  await writeFile(file, page('One.'));
  const a = titles(await v.listPages());
  a[0].t = 'changed by a caller';
  assert.deepEqual(titles(await v.listPages()), [{ t: 'One.' }]);
  assert.equal(ran, 1);
  await writeFile(file, page('Two.'));
  assert.deepEqual(titles(await v.listPages()), [{ t: 'Two.' }]);
  assert.equal(ran, 2);
  titles([{ paragraphs: ['x'] }]); titles([{ paragraphs: ['x'] }]);
  assert.equal(ran, 4, 'a list with no mark is always worked out');
});
