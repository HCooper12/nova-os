import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rawSourceLabel } from '../lib/rawSourceLabel.js';
import { resolveSource } from '../lib/conceptReview.js';

// The opening lines below are the ones the real writers produce (ingest.js,
// scout.js, inbox.js); the Scout one is his 3139464c copy's own first lines.
const raw = (id, body, extra = {}) => ({ id: `r-${id}`, relPath: `Raw/Original - ${id}.md`, title: `Original - ${id}`, type: 'raw', raw: body, ...extra });

const SCOUT = raw('3139464c', "Research dossier authored by Nova's Scout (Nova's own synthesis about a person's public work — not their words reproduced), received 2026-08-27.\n\n---\n\nResearch dossier authored by Nova's Scout about @conversationalfreedom on Instagram — https://www.instagram.com/conversationalfreedom.\nPROVENANCE: researched from public sources.\n");
const REEL = raw('01793524', "Verbatim video transcript fetched by Nova's Watcher from the link Hayden submitted, received 2026-10-20.\nSource URL: https://www.instagram.com/reel/DeuuaFxugAc/?cplk=x\n\n---\n\n[00:01] hello");
const YT = raw('06a43495', "Verbatim video transcript fetched by Nova's Watcher from the link Hayden submitted, received 2026-09-03.\nSource URL: https://youtu.be/rVcGQuwDPzw?si=q\n\n---\n\ntext");
const PASTED = raw('7d42d111', 'Verbatim original text pasted by Hayden via Nova OS, received 2026-10-09.\n\n---\n\nLeadership research — week of 2026-10-09');
const BOOK = raw('8fe69531', 'Text/notes of a book supplied by Hayden from his own copy via Nova OS, received 2026-10-06.\n\n---\n\nThank you for downloading this');
const NAMED = raw('aa11bb22', "Verbatim video transcript fetched by Nova's Watcher, received 2026-11-02.\nSource URL: https://youtu.be/abc\nSource page: [[Wiki/Sources/Ten One-Liners (Payton Flynn)]]\n\n---\n\nx");

test('his Scout dossier reads as what it is, with the account it is about', () => {
  assert.deepEqual(rawSourceLabel(SCOUT), { title: 'Scout notes on @conversationalfreedom', url: 'https://www.instagram.com/conversationalfreedom' });
});

test('each kind of raw copy is named from its own opening lines, never by its id', () => {
  assert.deepEqual(rawSourceLabel(REEL), { title: 'Instagram reel, 20 Oct', url: 'https://www.instagram.com/reel/DeuuaFxugAc/?cplk=x' });
  assert.equal(rawSourceLabel(YT).title, 'YouTube video, 3 Sep');
  assert.equal(rawSourceLabel(PASTED).title, 'Text you pasted, 9 Oct');
  assert.equal(rawSourceLabel(BOOK).title, 'Notes from your copy of a book, 6 Oct');
  assert.equal(rawSourceLabel(NAMED).title, 'Ten One-Liners (Payton Flynn)', 'a copy that names its source page takes that page\'s name');
  for (const p of [SCOUT, REEL, YT, PASTED, BOOK, NAMED]) assert.doesNotMatch(rawSourceLabel(p).title, /Original|[0-9a-f]{8}/);
});

test('a source page that claims the copy as its raw: lends it its title and link', () => {
  const src = { id: 's', relPath: 'Wiki/Sources/A Talk.md', title: 'A Talk (Someone)', type: 'source', rawLink: 'Original - 06a43495', url: 'https://youtu.be/x' };
  assert.deepEqual(rawSourceLabel(YT, [YT, src]), { title: 'A Talk (Someone)', url: 'https://youtu.be/x' });
  assert.equal(rawSourceLabel(src), null, 'only a raw copy is relabelled');
});

test('the review card names the raw copy, and an unreadable one still never shows its id', () => {
  const concept = { id: 'c', title: 'Frame control', type: 'concept', sources: [{ title: 'Original - 3139464c', time: null }, { title: 'Other' }] };
  assert.deepEqual(resolveSource(concept, [concept, SCOUT]), { title: 'Scout notes on @conversationalfreedom', time: null, url: 'https://www.instagram.com/conversationalfreedom', extra: 1 });
  // a raw body with a "# " heading takes it as its title: found by file name
  const headed = { ...SCOUT, title: 'Some heading' };
  assert.equal(resolveSource(concept, [concept, headed]).title, 'Scout notes on @conversationalfreedom');
  assert.equal(resolveSource(concept, [concept]).title, 'A source Nova saved');
  // a raw file with a human name keeps it, whatever its opening says
  const human = { id: 'h', relPath: 'Raw/Jefferson Fisher/Stop Overexplaining.md', title: 'Stop Overexplaining', type: 'raw', raw: 'transcript text' };
  assert.equal(resolveSource({ ...concept, sources: [{ title: 'Stop Overexplaining' }] }, [human]).title, 'Stop Overexplaining');
  // an ordinary source page is untouched
  const plain = { id: 'p', title: 'The Talk', type: 'source', url: 'https://x.test/t' };
  assert.deepEqual(resolveSource({ ...concept, sources: [{ title: 'The Talk', time: '12:03' }] }, [plain]), { title: 'The Talk', time: '12:03', url: 'https://x.test/t', extra: 0 });
});
