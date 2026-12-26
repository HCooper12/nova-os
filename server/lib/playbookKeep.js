// SAVE HOW WE DID THIS (26 Dec 2026). A playbook could only come from a video.
// But the best method for a job he has done with Nova is the one they have just
// worked out together: what he asked for, what he sent back, and what he kept.
// "Save how we did this" turns that conversation into a playbook.
//
// The rails are the learn's own (lib/playbookLearn.js). The conversation record
// is written out as a transcript stamped with his clock, one line a turn, so
// every rule must still point at a real moment with real words beside it, and
// one that cannot is dropped by the same check. The draft waits for his yes.
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { readTurns } from './conversationLog.js';
import { assertLaneOn } from './modelPrefs.js';
import { LEARN_LANE, METHOD_RULES, SCHEMA, runLearnModel, validateLearn, parseTranscriptLines, draftBody } from './playbookLearn.js';
import { listPlaybooks, findPlaybookFor, mergePlaybook } from './playbooks.js';
import { localDateISO } from './localDate.js';
import { parseKeepHow } from './playbookAsk.js';

const WINDOW_MS = 6 * 3600_000;   // one sitting; a gap this long is another day's talk
const GAP_MS = 90 * 60_000;
const MAX_TURNS = 80;

/** The sitting that has just happened: back from now to the first long silence. */
export function lastSitting(turns, { now = new Date() } = {}) {
  const rows = turns.filter((t) => (t.who === 'you' || t.who === 'nova') && String(t.text || '').trim());
  const out = [];
  let after = now.getTime();
  for (let i = rows.length - 1; i >= 0; i--) {
    const at = new Date(rows[i].at).getTime();
    if (now.getTime() - at > WINDOW_MS || after - at > GAP_MS) break;
    out.unshift(rows[i]);
    after = at;
  }
  // his own "save how we did this" is the order, not part of the method
  while (out.length && (out.at(-1).who === 'nova' ? false : !!parseKeepHow(out.at(-1).text))) out.pop();
  return out;
}

const NAMES = { nova: 'Nova', coach: 'Coach', leader: 'Leader', chef: 'Chef', researcher: 'Researcher' };
const clock = (iso) => { const d = new Date(iso); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
export function sittingTranscript(rows) {
  return rows.map((r) => `[${clock(r.at)}] ${r.who === 'you' ? 'Hayden' : NAMES[r.by] || 'Nova'}: ${String(r.text).replace(/\s+/g, ' ').trim().slice(0, 1500)}`).join('\n');
}

export function buildKeepPrompt({ purpose, file, existingTitles = [] }) {
  return `You are the PLAYBOOK KEEPER inside Nova. Hayden has just worked something out with Nova and wants the WAY it was done kept, so the next one starts where this one ended. This is not a summary of what was said. The output must change how an agent does the job next time.

WHAT IT IS FOR: ${purpose ? `"${String(purpose).slice(0, 600)}"` : 'he did not say. Name the job this conversation was doing, and say it in "topic".'}
${existingTitles.length ? `\nPLAYBOOKS HE HAS ALREADY (only if this is truly the same job, use that exact title as "topic"):\n${existingTitles.map((t) => `- ${t}`).join('\n')}\n` : ''}
THE CONVERSATION. Read this file with the Read tool. It is source 1:
- ${file}

WHAT COUNTS, in this order:
1. What he sent back or corrected, and what he then accepted. Each one is a rule for next time.
2. What he asked for that an agent would not have known to do.
3. The order that worked.
What Nova said counts only where he accepted it. Leave out everything true only of this once: this week's numbers, dates, one exercise he swapped, one name. If nothing here would help a second time, return {"topic": "", "rules": []}.
"kind" is always "stated": this is his way of working, not evidence.
"triggers" are two or three words he would really say when he starts this job again, taken from how he opened it here.
"agents": who does this job: "nova", "coach", "leader" or "studio".

${METHOD_RULES}

Output ONLY this JSON, no code fences, no commentary:
${SCHEMA}`;
}

export async function runKeepJob(vaultPath, record, { purpose = '', rows }, deps = {}) {
  const { updateRecord } = await import('./inboxStore.js');
  const model = deps.runModel || runLearnModel;
  let workDir = null;
  try {
    workDir = await mkdtemp(path.join(os.tmpdir(), 'nova-keep-'));
    const transcript = sittingTranscript(rows);
    const lines = parseTranscriptLines(transcript);
    const file = path.join(workDir, 'conversation.txt');
    await writeFile(file, transcript, 'utf8');
    const day = localDateISO(new Date(rows[0].at));
    const existing = await listPlaybooks(vaultPath).catch(() => []);
    const raw = await model(buildKeepPrompt({ purpose, file, existingTitles: existing.map((p) => p.title) }), { cwd: workDir });
    if (!String(raw?.topic || '').trim()) throw new Error('nothing in that conversation would help a second time, so there was nothing to keep');
    const norm = lines.map((l) => l.text).join(' ').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
    const source = { n: 1, title: `How we did it, ${day}`, speaker: 'Hayden and Nova', url: '', lines, norm };
    const { playbook, dropped, notes } = validateLearn(raw, [source]);
    const found = await findPlaybookFor(vaultPath, playbook.title);
    const page = mergePlaybook(found, playbook);
    const title = `${found ? 'Extend playbook' : 'New playbook'}: ${playbook.title}`;
    const links = [{ url: '', status: 'read', title: source.title, from: `${rows.length} turns of this conversation` }];
    return await updateRecord(record.id, {
      status: 'pending',
      text: `${title}. ${playbook.rules.length} rule${playbook.rules.length === 1 ? '' : 's'} from how you worked it out together.`,
      decision: {
        route: 'playbook', confidence: 'high', title,
        reason: 'You asked for the way this was done to be kept. A yes writes the page and the matching agents start applying it. Undo takes it back.',
        payload: { title: playbook.title, body: draftBody({ page, links, dropped, notes, extended: !!found, unit: 'conversation' }), playbook },
      },
      learn: { links, purpose: purpose || null, step: 'done', dropped: dropped.length },
      error: null,
    });
  } catch (e) {
    const why = String(e?.message || e).replace(/\s+/g, ' ').slice(0, 300);
    return updateRecord(record.id, { status: 'error', error: why, learn: { links: [], purpose: purpose || null, step: 'failed' } }).catch(() => null);
  } finally {
    if (workDir) await rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function startKeepHow(vaultPath, { purpose = '' } = {}, deps = {}) {
  if (!deps.skipLaneCheck) assertLaneOn(LEARN_LANE);
  const now = deps.now || new Date();
  const rows = lastSitting(await readTurns({ limit: MAX_TURNS, since: new Date(now.getTime() - WINDOW_MS).toISOString(), before: new Date(now.getTime() + 1).toISOString() }), { now });
  if (rows.filter((r) => r.who === 'you').length < 2) throw new Error('there is not enough of a conversation here yet to keep a way of working from. Say it after we have worked something out');
  const why = String(purpose || '').trim().slice(0, 600);
  const { createRecord } = await import('./inboxStore.js');
  const record = await createRecord({
    id: randomUUID().slice(0, 8),
    kind: 'playbook',
    text: `Keeping how we did this${why ? `: ${why.slice(0, 80)}` : ''}`,
    source: 'learn', mode: 'draft', status: 'classifying',
    createdAt: new Date().toISOString(),
    learn: { links: [], purpose: why || null, step: 'starting' },
  });
  const done = runKeepJob(vaultPath, record, { purpose: why, rows }, deps);
  return deps.wait ? { ...record, done } : record;
}
