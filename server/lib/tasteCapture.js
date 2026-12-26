// "MY TASTE" (26 Dec 2026). His Taste section on the About-you page reaches
// more than twenty agents, and it held fifty words Claude had drafted once.
// Taste only grows if keeping something costs one breath, so:
//   - words he says about what he likes go in as he said them, at once, with
//     Undo. They are his words about himself; there is nothing to decide.
//   - a link with nothing said is looked at: code reads the page and fetches
//     its picture, a model says in one line what about it would be his, and
//     that line waits for his yes, because it is a guess about him.
// Undo takes out the one line. The page's whole-text undo would also take back
// anything added since, and these lines come often.
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { backupFile } from './backup.js';
import { PROFILE_REL, setSection, readSectionsSync } from './profile.js';

export const TASTE_MAX = 240;

const one = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const lineOf = (s) => { const t = one(s).replace(/^[-*]\s+/, ''); return t.length <= TASTE_MAX ? t : `${t.slice(0, t.lastIndexOf(' ', TASTE_MAX))}…`; };

/** Every line of one yes; the undo takes out exactly the ones it wrote. */
export async function addTaste(vaultPath, text) {
  const raws = []; let last = null;
  for (const l of String(text || '').split('\n').filter((x) => x.trim())) {
    try { raws.push((await addTasteLine(vaultPath, l)).raw); } catch (e) { last = e; }
  }
  if (!raws.length) throw last || new Error('there are no words in that to keep');
  return raws;
}

/** Write one line under Taste. A line already there is not written twice. */
export async function addTasteLine(vaultPath, text) {
  const line = lineOf(text);
  if (line.length < 3) throw new Error('there are no words in that to keep');
  const have = readSectionsSync(vaultPath).find((s) => s.key === 'taste')?.text || '';
  if (have.split('\n').some((l) => one(l.replace(/^[-*]\s+/, '')).toLowerCase() === line.toLowerCase())) throw new Error('that is already in your Taste');
  await setSection(vaultPath, 'taste', line, { append: true });
  return { raw: `- ${line}`, line };
}

export async function removeTasteLine(vaultPath, raw) {
  const full = path.join(vaultPath, PROFILE_REL);
  if (!existsSync(full)) return false;
  const lines = (await readFile(full, 'utf8')).split('\n');
  const from = lines.findIndex((l) => /^## Taste\s*$/i.test(l));
  const at = lines.findIndex((l, i) => i > from && l === raw);
  if (from === -1 || at === -1) return false;
  await backupFile(full);
  lines.splice(at, 1);
  await writeFile(full, lines.join('\n'), 'utf8');
  return true;
}

export function buildTastePrompt({ title, description, host, picture, taste }) {
  return `You are looking at one thing Hayden saved because he likes it. Say what about it is his taste, in ONE line an agent could design or choose from later.

WHAT HE SAVED: ${title || 'no title'}${host ? ` (${host})` : ''}
${description ? `WHAT THE PAGE SAYS: ${description.slice(0, 600)}\n` : ''}${picture ? `ITS PICTURE: open ${picture} with the Read tool. Go by the picture before the words.\n` : 'There is no picture, so go by the words alone and claim nothing visual.\n'}
HIS TASTE SO FAR:
${taste || '(nothing yet)'}

The line: under 30 words, plain and particular (materials, colour, light, shape, spacing, mood), about the qualities and not the product or the shop. No praise words, no "he likes". If it repeats what is above, or there is not enough here to tell, return an empty line.
Output ONLY: {"line": "..."}`;
}

async function look(vaultPath, url, deps) {
  const meta = await import('./stashMeta.js');
  const page = await (deps.fetchPage || meta.fetchPage)(url);
  const info = page?.state === 'ok' ? (deps.parsePage || meta.parsePage)(page.html, url) : null;
  if (!info || !(info.title || info.description)) throw new Error('I could not see that page. Tell me in a few words what you like about it, and I will keep that');
  let dir = null;
  try {
    dir = await mkdtemp(path.join(os.tmpdir(), 'nova-taste-'));
    let picture = null;
    const src = info.images?.[0];
    if (src) {
      const file = await (deps.cacheImage || meta.cacheImage)(src).catch(() => null);
      const bytes = file ? await (deps.readMedia || meta.readMedia)(file) : null;
      if (bytes) { picture = path.join(dir, file); await writeFile(picture, bytes.buf); }
    }
    let host = ''; try { host = new URL(url).hostname.replace(/^www\./, ''); } catch { /* no host */ }
    const taste = readSectionsSync(vaultPath).find((s) => s.key === 'taste')?.text || '';
    const run = deps.runModel || (await import('./playbookLearn.js')).runLearnModel;
    const out = await run(buildTastePrompt({ title: info.title, description: info.description, host, picture, taste }), { cwd: dir });
    const line = one(out?.line);
    if (!line) throw new Error('there was nothing in that page I could tell about your taste. Say it in a few words and I will keep that');
    return { line: lineOf(line), title: info.title || host };
  } finally { if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {}); }
}

// WHAT HE HAS ALREADY CHOSEN (26 Dec 2026). His wishlist is years of things he
// picked, starred and bought, with pictures: better evidence of his taste than
// anything he would write. Read once, when he asks. A line must stand on three
// things he really chose, or code drops it: one jacket is a jacket, not a taste.
const PICTURES = 14;
export function choicesOf(items) {
  const rank = (i) => (i.status === 'Purchased' ? 10 : 0) + (Number(i.stars) || 0);
  return items.filter((i) => i?.name && i.status !== 'Cancelled').sort((a, b) => rank(b) - rank(a)).slice(0, 90)
    .map((i, k) => ({ n: k + 1, name: one(i.name).slice(0, 90), categories: (i.categories || []).map(String), stars: Number(i.stars) || 0, bought: i.status === 'Purchased', picture: i.image || null }));
}

export function buildChoicesPrompt({ choices, pictures, taste }) {
  return `These are things Hayden picked for himself. Say what they show about his TASTE, so an agent that designs, writes or chooses something for him gets closer the first time.

WHAT HE CHOSE (bought first, then by his own stars):
${choices.map((c) => `${c.n}. ${c.name}${c.categories.length ? ` [${c.categories.join(', ')}]` : ''}${c.stars ? ` ${c.stars} star${c.stars === 1 ? '' : 's'}` : ''}${c.bought ? ' BOUGHT' : ''}`).join('\n')}
${pictures.length ? `\nPICTURES. Open each with the Read tool before you answer; go by what they look like before what they are called:\n${pictures.map((p) => `- ${p.n}: ${p.file}`).join('\n')}\n` : ''}
HIS TASTE SO FAR:
${taste || '(nothing yet)'}

Give three to five lines. Each is under 30 words, plain and particular: colour, material, shape, fit, weight, finish, how much decoration. Say the quality, never the product, brand or price. No praise words, no "he likes". A line must hold across at least three of the things above, from more than one category where it can: give their numbers. Leave out what only repeats his taste so far, what you cannot see or read above, and anything about his body, health or money. Fewer lines, or none, is a right answer.
Output ONLY: {"lines": [{"line": "...", "from": [1, 5, 9]}]}`;
}

/** PURE. The lines that stand on three real choices. */
export function keepLines(out, choices) {
  const known = new Map(choices.map((c) => [c.n, c.name]));
  return (Array.isArray(out?.lines) ? out.lines : []).map((l) => ({ line: lineOf(l?.line), from: [...new Set((Array.isArray(l?.from) ? l.from : []).map(Number))].filter((n) => known.has(n)) }))
    .filter((l) => l.line.length >= 8 && l.from.length >= 3).slice(0, 5).map((l) => ({ ...l, names: l.from.map((n) => known.get(n)) }));
}

export async function startTasteFromWishlist(vaultPath, deps = {}) {
  const root = process.env.NOVA_DATA_DIR || path.join(import.meta.dirname, '..', 'data');
  const items = deps.items || await readFile(path.join(root, 'wishlist', 'items.json'), 'utf8').then((t) => { const d = JSON.parse(t); return Object.values(d.items || d); }).catch(() => []);
  const choices = choicesOf(items);
  if (choices.length < 6) throw new Error('there is not enough on your wishlist yet to tell a taste from');
  const { createRecord, updateRecord } = await import('./inboxStore.js');
  const record = await createRecord({ id: randomUUID().slice(0, 8), kind: 'taste', text: 'Your taste, from your wishlist', source: 'text', mode: 'review-all', status: 'classifying', createdAt: new Date().toISOString() });
  const work = async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'nova-taste-'));
    try {
      const { readMedia } = await import('./stashMeta.js');
      const pictures = [];
      for (const c of choices) {
        if (pictures.length >= PICTURES) break;
        const name = path.basename(String(c.picture || '').split('?')[0]);
        const got = name ? await (deps.readMedia || readMedia)(name).catch(() => null) : null;
        if (!got) continue;
        const file = path.join(dir, `${c.n}-${name}`);
        await writeFile(file, got.buf);
        pictures.push({ n: c.n, file });
      }
      const taste = readSectionsSync(vaultPath).find((s) => s.key === 'taste')?.text || '';
      const run = deps.runModel || (await import('./playbookLearn.js')).runLearnModel;
      const lines = keepLines(await run(buildChoicesPrompt({ choices, pictures, taste }), { cwd: dir }), choices);
      if (!lines.length) throw new Error('nothing held across three of the things on your wishlist, so there was no line worth keeping');
      return await updateRecord(record.id, {
        status: 'pending', error: null, evidence: lines,
        decision: { route: 'taste', confidence: 'high', title: `Your taste, from what you have chosen: ${lines.length} line${lines.length === 1 ? '' : 's'}`,
          reason: `Read from ${choices.length} things on your wishlist and ${pictures.length} of their pictures. Each line holds across at least three of them. A yes adds them to your Taste; Undo takes them out.`,
          payload: { text: lines.map((l) => l.line).join('\n') } },
      });
    } catch (e) {
      return updateRecord(record.id, { status: 'error', error: one(e.message).slice(0, 300) }).catch(() => null);
    } finally { await rm(dir, { recursive: true, force: true }).catch(() => {}); }
  };
  const done = work();
  return deps.wait ? { ...record, done } : record;
}

/** The one door: Quick Capture, the share sheet, chat and voice all come here. */
export async function startTaste(vaultPath, { words = '', url = null, source = 'text', door = null } = {}, deps = {}) {
  const { createRecord, updateRecord } = await import('./inboxStore.js');
  const { fileDecision } = await import('./inbox.js');
  const now = new Date().toISOString();
  const base = { id: randomUUID().slice(0, 8), kind: 'taste', text: one([words, url].filter(Boolean).join(' ')).slice(0, 300), source: source === 'voice' ? 'voice' : 'text', createdAt: now, ...(door ? { door } : {}) };
  const decisionFor = (line, reason) => ({ route: 'taste', confidence: 'high', title: `Your taste: ${line.slice(0, 80)}${line.length > 80 ? '…' : ''}`, reason, payload: { text: line, ...(url ? { url } : {}) } });
  if (words) {
    const decision = decisionFor(lineOf(words), 'Your own words, so they went straight in. Undo takes them out.');
    const { destination, undo } = await fileDecision(vaultPath, decision, { source: 'taste' });
    return createRecord({ ...base, mode: 'auto', status: 'filed', auto: true, decision, destination, undoData: undo, filedAt: now });
  }
  const record = await createRecord({ ...base, mode: 'review-all', status: 'classifying' });
  const done = look(vaultPath, url, deps)
    .then(({ line, title }) => updateRecord(record.id, { status: 'pending', decision: decisionFor(line, `What I saw in ${title}. A yes adds it to your Taste, which every agent that makes or picks something reads.`), error: null }))
    .catch((e) => updateRecord(record.id, { status: 'error', error: one(e.message).slice(0, 300) }).catch(() => null));
  return deps.wait ? { ...record, done } : record;
}
