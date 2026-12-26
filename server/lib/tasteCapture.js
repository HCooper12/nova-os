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
