// HIS TASTE (lib/tasteCapture.js). Everything here is made up.
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
process.env.NOVA_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'nova-taste-data-'));
process.env.HOME = mkdtempSync(path.join(tmpdir(), 'nova-taste-home-'));

import test from 'node:test';
import assert from 'node:assert/strict';

await import('../lib/verbs.js'); // the registry first: verbJobs reads it back
const { parseTaste } = await import('../lib/tasteAsk.js');
const { startTaste, buildTastePrompt } = await import('../lib/tasteCapture.js');
const { parseJobCommand } = await import('../lib/verbJobs.js');
const { startCapture, undoRecord, fileDecision } = await import('../lib/inbox.js');
const { getRecord } = await import('../lib/inboxStore.js');

const vault = mkdtempSync(path.join(tmpdir(), 'nova-taste-vault-'));
mkdirSync(path.join(vault, 'Wiki'), { recursive: true });
const PAGE = path.join(vault, 'Wiki', 'Profile.md');
writeFileSync(PAGE, '---\ntype: profile\n---\n# Profile\n\n## Taste\n\nPlain things.\n\n## Work\n\nMakes chairs.\n');
const page = () => readFileSync(PAGE, 'utf8');

test('what is taste, and what only has the word in it', () => {
  assert.deepEqual(parseTaste('My taste: warm wood and low light'), { words: 'warm wood and low light', url: null });
  assert.deepEqual(parseTaste('Hey Nova, this is so me https://example.com/lamp.'), { words: '', url: 'https://example.com/lamp' });
  assert.deepEqual(parseTaste('add this to my taste: brushed steel'), { words: 'brushed steel', url: null });
  assert.equal(parseTaste('this is my style https://example.com/a the stitching').words, 'the stitching');
  for (const t of ['the taste was off', 'taste the soup', 'my taste has changed lately', 'my taste', 'what is my taste', 'this is my list', 'this is me being late', 'save this https://example.com/a']) assert.equal(parseTaste(t), null, t);
  assert.deepEqual(parseJobCommand('my taste: warm wood'), { verb: 'taste.add', args: { words: 'warm wood' } });
});

test('his words go in as he said them, and undo takes out that line only', async () => {
  const a = await startCapture(vault, { text: 'my taste: warm wood and low light' });
  assert.equal(a.status, 'filed');
  await startTaste(vault, { words: 'heavy paper' });
  assert.match(page(), /## Taste\n\nPlain things\.\n- warm wood and low light\n- heavy paper\n\n## Work/);
  await undoRecord(vault, a.id);
  assert.doesNotMatch(page(), /warm wood/);
  assert.match(page(), /- heavy paper/, 'a line added since is still there');
  assert.match(page(), /## Work\n\nMakes chairs\./);
  await assert.rejects(startTaste(vault, { words: 'Heavy paper' }), /already in your Taste/);
});

test('a bare link is looked at, and the guess waits for a yes', async () => {
  let prompt = '';
  const deps = {
    wait: true, fetchPage: async () => ({ state: 'ok', html: '' }), parsePage: () => ({ title: 'A lamp', description: 'Paper shade.', images: ['https://example.com/l.jpg'] }),
    cacheImage: async () => 'l.jpg', readMedia: async () => ({ buf: Buffer.from('x') }), runModel: async (p) => { prompt = p; return { line: 'Paper shades, warm light held low.' }; },
  };
  const before = page();
  const r = await startTaste(vault, { url: 'https://example.com/lamp' }, deps);
  await r.done;
  const rec = await getRecord(r.id);
  assert.equal(rec.status, 'pending', rec.error);
  assert.match(prompt, /l\.jpg with the Read tool/);
  assert.equal(page(), before, 'nothing is written before his yes');
  await fileDecision(vault, rec.decision, {});
  assert.match(page(), /- Paper shades, warm light held low\./);
});

test('a page nobody can see says so; it never invents a line', async () => {
  const r = await startTaste(vault, { url: 'https://example.com/wall' }, { wait: true, fetchPage: async () => ({ state: 'blocked' }), runModel: async () => assert.fail('no model without a page') });
  await r.done;
  const rec = await getRecord(r.id);
  assert.equal(rec.status, 'error');
  assert.match(rec.error, /could not see that page/);
  assert.match(buildTastePrompt({ title: 'A lamp' }), /claim nothing visual/);
});
