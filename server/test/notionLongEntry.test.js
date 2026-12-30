// A LONG, SHAPED ENTRY SURVIVES THE TRIP TO NOTION (31 Dec 2026). His first
// year-end reflection is many pages with headings. The first version of the
// bridge refused more than a hundred paragraphs, read back only the first
// hundred (and could then write THAT over the vault), cut an entry in two at
// a "## " of his, and took a page he had moved for one he had deleted. The
// fake here keeps Notion's real limits. No real call is ever made; every
// word is invented.
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dataDir = await mkdtemp(path.join(tmpdir(), 'nova-nlong-data-'));
const vault = await mkdtemp(path.join(tmpdir(), 'nova-nlong-vault-'));
process.env.NOVA_DATA_DIR = dataDir;
delete process.env.NOTION_TOKEN;

import test from 'node:test';
import assert from 'node:assert/strict';

const J = await import('../lib/journal.js');
const N = await import('../lib/notionJournal.js');
const B = await import('../lib/notionBlocks.js');
test.after(async () => { for (const d of [dataDir, vault]) await rm(d, { recursive: true, force: true }); });

function strictNotion() {
  const pages = new Map(); const blocks = new Map(); const calls = [];
  let n = 0; let clock = Date.parse('2026-10-11T10:00:00Z'); let failAt = null; const hidden = new Set();
  const tick = () => new Date((clock += 60_000)).toISOString();
  const json = (status, body) => ({ ok: status < 400, status, headers: { get: () => null }, json: async () => structuredClone(body) });
  const keep = (c) => {
    const v = c[c.type];
    for (const t of v.rich_text || []) assert.ok(t.text.content.length <= 2000, 'a piece past 2000 characters');
    assert.ok((v.rich_text || []).length <= 100, 'more than a hundred pieces in a block');
    return { id: `b${++n}`, type: c.type, has_children: false, [c.type]: { ...v, ...(v.rich_text ? { rich_text: v.rich_text.map((t) => ({ plain_text: t.text.content, annotations: t.annotations || {}, href: t.text.link?.url || null })) } : {}) } };
  };
  const fetchImpl = async (url, opts = {}) => {
    const u = new URL(url); const p = u.pathname.replace('/v1', ''); const body = opts.body ? JSON.parse(opts.body) : null; const method = opts.method || 'GET';
    calls.push({ method, path: p });
    if (failAt && failAt(method, p)) return json(502, {});
    if (body?.children && body.children.length > 100) return json(400, { message: 'body.children.length should be ≤ 100' });
    let m;
    if (/^\/databases\/[^/]+\/query$/.test(p)) return json(200, { results: [...pages.values()].filter((x) => !x.archived && !hidden.has(x.id)), has_more: false });
    if (method === 'POST' && p === '/pages') {
      const id = `page-${++n}`; const page = { id, created_time: tick(), last_edited_time: tick(), archived: false, properties: body.properties };
      pages.set(id, page); blocks.set(id, (body.children || []).map(keep)); return json(200, page);
    }
    if ((m = p.match(/^\/pages\/([^/]+)$/))) {
      const page = pages.get(m[1]); if (!page || hidden.has(m[1])) return json(404, { message: 'not found' });
      if (method === 'PATCH') { Object.assign(page.properties, body.properties || {}); if (body.archived != null) page.archived = body.archived; page.last_edited_time = tick(); }
      return json(200, page);
    }
    if ((m = p.match(/^\/blocks\/([^/]+)\/children$/))) {
      const list = blocks.get(m[1]) || [];
      if (method === 'PATCH') { list.push(...body.children.map(keep)); blocks.set(m[1], list); pages.get(m[1]).last_edited_time = tick(); return json(200, {}); }
      const from = Number(u.searchParams.get('start_cursor') || 0);
      return json(200, { results: list.slice(from, from + 100), has_more: from + 100 < list.length, next_cursor: from + 100 < list.length ? String(from + 100) : null });
    }
    if ((m = p.match(/^\/blocks\/([^/]+)$/)) && method === 'DELETE') { for (const [k, l] of blocks) blocks.set(k, l.filter((b) => b.id !== m[1])); return json(200, {}); }
    return json(400, { message: 'unhandled' });
  };
  return { fetchImpl, pages, blocks, calls, hidden, tick, set failAt(f) { failAt = f; } };
}
const deps = (fk) => ({ fetchImpl: fk.fetchImpl, getToken: async () => 'secret-test-token', sleep: async () => {}, minGapMs: 0 });
const only = (fk) => { assert.equal(fk.pages.size, 1, 'one entry, one page'); return [...fk.pages.values()][0]; };
const text = (b) => (b[b.type].rich_text || []).map((t) => t.plain_text).join('');
const start = async () => {
  await rm(path.join(vault, 'Wiki'), { recursive: true, force: true }); await mkdir(path.join(vault, 'Wiki/Journal'), { recursive: true });
  await rm(path.join(dataDir, 'notion-journal.json'), { force: true });
};

const LONG = [
  '# The demo year', '', 'An opening line with **one strong word** and *a quiet one*.', 'A second line in the same paragraph.', '',
  '## What it asked of me', '', ...Array.from({ length: 140 }, (_, i) => [`Demo paragraph ${i + 1}.`, '']).flat(),
  'Long thought. '.repeat(400).trim(), '',
  '## What I keep', '', '- the first thing', '- the second thing', '', '1. then this', '2. then that', '', '> a line worth keeping', '', '---', '', 'The last line of the demo year.',
].join('\n');

test('his long entry with headings stays ONE entry in the vault and arrives whole, in order and shaped, in Notion', async () => {
  await start(); const fk = strictNotion();
  const made = await J.addEntry(vault, { text: LONG, author: 'hayden', tag: 'deep' });
  const file = path.join(vault, 'Wiki/Journal', `${made.date}.md`);
  const [day] = await J.listEntries(vault);
  assert.equal(day.sections.length, 1, 'a heading of his never cuts the entry');
  assert.ok(day.sections[0].words.endsWith('The last line of the demo year.'));
  const raw = await readFile(file, 'utf8');

  const r = await N.syncOnce(vault, deps(fk));
  assert.equal(r.state, 'synced'); assert.equal(r.pushed, 1);
  const pg = only(fk); const list = fk.blocks.get(pg.id);
  assert.equal(pg.properties.Entry.title[0].text.content, 'The demo year', 'the title carries no marks');
  assert.ok(list.length > 140);
  assert.deepEqual(list.filter((b) => b.type === 'heading_2').map(text), ['The demo year', 'What it asked of me', 'What I keep']);
  assert.deepEqual(list.filter((b) => b.type === 'bulleted_list_item').map(text), ['the first thing', 'the second thing']);
  assert.equal(list.filter((b) => b.type === 'paragraph' && text(b).startsWith('Long thought.')).length, 1, 'one long paragraph stays one');
  assert.equal(text(list.at(-1)), 'The last line of the demo year.');
  assert.deepEqual(list.filter((b) => /^Demo paragraph/.test(text(b))).map(text), Array.from({ length: 140 }, (_, i) => `Demo paragraph ${i + 1}.`));

  // the passes after it change nothing, on either side
  for (let i = 0; i < 3; i++) { const q = await N.syncOnce(vault, deps(fk)); assert.deepEqual([q.edited, q.pushed, q.updated, q.deleted], [0, 0, 0, 0]); }
  assert.equal(await readFile(file, 'utf8'), raw, 'the vault page is untouched, byte for byte');

  // he fixes the last line in Notion: the vault gets the WHOLE entry, not the first hundred blocks
  list.at(-1).paragraph.rich_text = [{ plain_text: 'A better last line.', annotations: {} }]; pg.last_edited_time = fk.tick();
  const e = await N.syncOnce(vault, deps(fk)); assert.equal(e.edited, 1);
  const w = (await J.listEntries(vault))[0].sections[0].words;
  assert.ok(w.includes('Demo paragraph 140.') && w.endsWith('A better last line.') && w.includes('**one strong word**'));
});

test('a pass that dies half way through is finished by the next one, with no second page and the vault untouched', async () => {
  await start(); const fk = strictNotion();
  const made = await J.addEntry(vault, { text: LONG, author: 'hayden' });
  const file = path.join(vault, 'Wiki/Journal', `${made.date}.md`); const raw = await readFile(file, 'utf8');
  fk.failAt = (method, p) => method === 'PATCH' && /children$/.test(p);
  assert.equal((await N.syncOnce(vault, deps(fk))).state, 'error');
  assert.equal(fk.blocks.get(only(fk).id).length, 100, 'only the first hundred landed');
  fk.failAt = null;
  assert.equal((await N.syncOnce(vault, deps(fk))).state, 'synced');
  assert.equal(await readFile(file, 'utf8'), raw, 'a half page is never read back as his edit');
  assert.equal(B.blocksToWords(fk.blocks.get(only(fk).id)), B.settled((await J.listEntries(vault))[0].sections[0].words));
});

test('a page he moved out of sight is kept in the vault, and joined again when it comes back', async () => {
  await start(); const fk = strictNotion();
  const made = await J.addEntry(vault, { text: 'Demo words, moved.', author: 'hayden' });
  await N.syncOnce(vault, deps(fk)); const pg = only(fk);
  fk.hidden.add(pg.id);
  const r = await N.syncOnce(vault, deps(fk));
  assert.equal(r.deleted, 0); assert.equal((await J.listEntries(vault))[0].sections[0].words, 'Demo words, moved.');
  assert.equal((await N.syncStatus(vault, { getToken: async () => 'x' })).entries[made.novaId], 'unseen');
  fk.hidden.clear(); await N.syncOnce(vault, deps(fk));
  assert.equal((await N.syncStatus(vault, { getToken: async () => 'x' })).entries[made.novaId], 'ok');
  assert.equal(fk.pages.size, 1);
});

test('a retag leaves the words alone, and a rewrite keeps his photo and the title he gave the page', async () => {
  await start(); const fk = strictNotion();
  const made = await J.addEntry(vault, { text: 'Demo first line.\n\nMore.', author: 'hayden', tag: 'own' });
  await N.syncOnce(vault, deps(fk)); const pg = only(fk);
  fk.blocks.get(pg.id).push({ id: 'photo', type: 'image', has_children: false, image: {} });
  pg.properties.Entry = { title: [{ plain_text: 'My own title' }] }; pg.last_edited_time = fk.tick();
  await N.syncOnce(vault, deps(fk));
  assert.equal((await J.listEntries(vault))[0].sections[0].words, 'Demo first line.\n\nMore.');
  const before = fk.calls.length;
  await J.updateEntry(vault, made.novaId, { tag: 'deep' }); await N.syncOnce(vault, deps(fk));
  assert.equal(fk.calls.slice(before).filter((c) => /^\/blocks/.test(c.path) && c.method !== 'GET').length, 0);
  assert.equal(pg.properties.Tag.select.name, 'Deep');
  await J.updateEntry(vault, made.novaId, { words: 'Demo rewritten.' }); await N.syncOnce(vault, deps(fk));
  const list = fk.blocks.get(pg.id);
  assert.ok(list.some((b) => b.id === 'photo')); assert.deepEqual(list.filter((b) => b.type === 'paragraph').map(text), ['Demo rewritten.']);
  assert.equal(pg.properties.Entry.title[0].plain_text, 'My own title');
});

test('an entry he opens with a quote keeps it, and a refused entry says so', async () => {
  await start(); const fk = strictNotion();
  const made = await J.addEntry(vault, { text: '> a demo quote\n\nWhat I think of it.', author: 'hayden', tag: 'own' });
  const s = (await J.listEntries(vault))[0].sections[0];
  assert.equal(s.prompt, null); assert.equal(s.words, '> a demo quote\n\nWhat I think of it.');
  const refuse = { ...deps(fk), fetchImpl: async (u, o) => (o.method === 'POST' && /\/pages$/.test(u) ? { ok: false, status: 400, headers: { get: () => null }, json: async () => ({ message: 'no' }) } : fk.fetchImpl(u, o)) };
  await N.syncOnce(vault, refuse);
  assert.equal((await N.syncStatus(vault, { getToken: async () => 'x' })).entries[made.novaId], 'error');
  await N.syncOnce(vault, deps(fk));
  assert.equal((await N.syncStatus(vault, { getToken: async () => 'x' })).entries[made.novaId], 'ok');
});

test('the trip is stable: words that have made it once come back the same every time after', () => {
  for (const w of [LONG, 'plain', '**bold** at the start and 2 * 3 * 4', '- [ ] a task\n- [x] done\n- a point', 'emoji '.repeat(332) + '😀😀😀😀 end', '[a link](https://example.com/x) then *soft*', '####  small heading\ntext straight under it']) {
    const once = B.settled(w); assert.equal(B.settled(once), once, w.slice(0, 40));
  }
  assert.equal(B.settled('2 * 3 * 4'), '2 * 3 * 4');
  assert.ok(!/\uFFFD/.test(B.settled('x'.repeat(1999) + '😀')));
});

test('no entry is too long for Notion: every request stays under 100 blocks and 500 KB, in any script', async () => {
  const { inBatches, wordsToBlocks } = await import('../lib/notionBlocks.js');
  for (const w of ['A long year with no break in it. '.repeat(40000), '\u9577\u3044\u4e00\u5e74'.repeat(100000), Array.from({ length: 3000 }, (_, i) => `Line ${i}.`).join('\n\n')]) {
    const blocks = wordsToBlocks(w);
    const parts = inBatches(blocks);
    assert.equal(parts.flat().length, blocks.length);
    for (const p of parts) assert.ok(p.length <= 100 && Buffer.byteLength(JSON.stringify({ children: p })) < 500_000);
  }
});
