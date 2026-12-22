// COACH'S EYE (mockup 145 frame 6, approved 22 Dec 2026): Coach looks at two
// of his progress photos, ONLY when he taps "Ask Coach to look at these two".
//
// One model call through Coach's Claude lane (modelPrefs 'coach', the model
// he chose for Ask Coach; always Claude, since the local model cannot see an
// image), with the shared NOVA_LENS first. The call is given:
//   - exactly the two photo files he picked (by path; nothing is copied),
//   - their dates, views, block weeks and the weight measured that day,
//   - the program's code-computed facts (trainProgram.programText).
// Read is the only tool, for those two files. No session is kept.
//
// What it may say: what is visible, tied to his logged sets and weight. What
// it may not: body fat, measurements or any number read off the pixels. The
// reply goes through form check's honesty guard (scrubUnmeasurable), plus a
// body-fat guard, with the placeholder saying "photo", then is kept beside
// the pair as text (progressPhotos.saveLook). The image never enters a
// prompt as text, a log line or a JSON file.

import { spawn } from 'node:child_process';
import { NOVA_LENS } from './lens.js';
import { scrubUnmeasurable } from './formCheck.js';
import { boundaryArgs } from './spawnBoundary.js';
import { modelFor, laneEnabled, laneOffError, effortArgs } from './modelPrefs.js';
import { parseEnvelope } from './modelSpend.js';
import { photoFile, readIndex, saveLook } from './progressPhotos.js';

const CLAUDE_BIN = process.env.NOVA_CLAUDE_BIN || 'claude';
export const EYE_LANE = 'coach';
const PHOTO_SAYS = '[a measurement Nova cannot make from a photo]';
// a body-fat figure in either order ("15% body fat", "body fat around 15
// percent", "BF 18"), and a guessed weight of muscle or fat. Run BEFORE the
// video guard, so a percentage and its words go as one.
const BODY_FAT = /\b\d+(?:\.\d+)?\s*(?:%|percent)\s*(?:body[\s-]?fat|bf)\b|\b(?:body[\s-]?fat|bf)\b[^.\d\n]{0,24}\d+(?:\.\d+)?\s*(?:%|percent)?/gi;
const MASS_GUESS = /\b\d+(?:\.\d+)?\s*(?:kg|kilos?|lbs?|pounds?)\s+(?:of\s+)?(?:muscle|fat|lean mass)\b/gi;

// The photo version of form check's guard: everything a phone picture cannot
// measure, said plainly as what it is.
export function scrubPhotoReply(text) {
  let hits = 0;
  const own = String(text || '')
    .replace(BODY_FAT, () => { hits++; return PHOTO_SAYS; })
    .replace(MASS_GUESS, () => { hits++; return PHOTO_SAYS; });
  const base = scrubUnmeasurable(own);
  return { text: base.text.replaceAll('[a measurement Nova cannot make from a video]', PHOTO_SAYS).trim(), hits: hits + base.hits };
}

const fmtDate = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
const describe = (p, tag) => `${tag}: ${p.view} view, taken ${fmtDate(p.date)}${p.blockWeek ? `, week ${p.blockWeek} of the block` : ''}, ${p.weightKg != null ? `weighed ${p.weightKg} kg that day` : 'not weighed that day'}.`;

export function eyePrompt({ older, newer, olderPath, newerPath, facts }) {
  return `${NOVA_LENS}

You are Coach, Hayden's strength coach, looking at two of his progress photos because he asked you to, this once. He is "he" to you; talk to him as "you".

Read these two image files with the Read tool, and nothing else:
- ${describe(older, 'EARLIER')} File: ${olderPath}
- ${describe(newer, 'LATER')} File: ${newerPath}

${facts || 'His program facts could not be read; say so if it matters.'}

WHAT TO DO:
- Say what is VISIBLE between the two, plainly, in 3 to 5 short sentences: shape, posture, which muscle groups look fuller or flatter. If the light, angle or distance differ so much that a comparison would mislead, say that instead and what to change for the next photo.
- Tie what you see to what he logged: the sets on his goal muscles and the weigh-ins above. Weights come from his log, never from the picture.
- End with at most one thing to keep doing or change, aimed at his CURRENT phase.

WHAT YOU MAY NOT DO:
- Never estimate body fat, a percentage, a measurement, a circumference or a weight of muscle or fat from a photo. Nova removes any that slip through, and the gap will show.
- Never describe anything but his training and physique. No judgement of looks.
- Never claim to see what the photos do not show.

Reply with the sentences only, no heading, no list.`;
}

function runClaude(prompt) {
  return new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, [
      '-p', prompt,
      '--permission-mode', 'bypassPermissions',
      ...boundaryArgs('Read'),
      '--output-format', 'json',
      '--model', modelFor(EYE_LANE),
      ...effortArgs(EYE_LANE),
      '--no-session-persistence',
    ], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; let err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) return reject(new Error(err.trim().split('\n').pop() || `claude exited with code ${code}`));
      try { resolve(String(parseEnvelope(out, { lane: EYE_LANE }).result || '')); } catch (e) { reject(e); }
    });
  });
}

// His tap: two ids (any order; the earlier is read as the earlier). Returns
// { text, scrubbed, at }. Throws a plain error the route names via plainCause.
export async function coachEye(vaultPath, ids, deps = {}) {
  const pair = [...new Set((ids || []).map(String))];
  if (pair.length !== 2) throw new Error('Coach looks at exactly two photos');
  const enabled = deps.laneEnabled || laneEnabled;
  if (!enabled(EYE_LANE)) throw laneOffError(EYE_LANE);
  const files = await Promise.all(pair.map((id) => photoFile(vaultPath, id)));
  if (files.some((f) => !f)) throw new Error('one of those photos is no longer in Progress Photos');
  const [a, b] = files.sort((x, y) => (x.entry.date === y.entry.date ? String(x.entry.addedAt).localeCompare(String(y.entry.addedAt)) : x.entry.date.localeCompare(y.entry.date)));
  const facts = deps.facts ? await deps.facts() : await import('./trainProgram.js').then((m) => m.programContext(vaultPath)).catch(() => null);
  const prompt = eyePrompt({ older: a.entry, newer: b.entry, olderPath: a.full, newerPath: b.full, facts });
  const raw = await (deps.run || runClaude)(prompt, { paths: [a.full, b.full] });
  if (!String(raw || '').trim()) throw new Error('Coach returned an empty answer');
  const { text, hits } = scrubPhotoReply(raw);
  const at = new Date().toISOString();
  const ordered = [a.entry.id, b.entry.id];
  await saveLook(vaultPath, ordered, text, { scrubbed: hits });
  return { pair: ordered, text, scrubbed: hits, at };
}

export async function lookFor(vaultPath, ids) {
  const key = [...ids].sort().join('|');
  const { looks } = await readIndex(vaultPath);
  return looks.find((l) => [...l.pair].sort().join('|') === key) || null;
}
