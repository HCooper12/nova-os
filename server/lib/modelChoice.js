import { randomUUID } from 'node:crypto';
import { modelFor } from './modelPrefs.js';
import { familyOf, resolvedModels, modelLabel } from './modelWatch.js';

// THE MODEL CHOICE GATE — his ask: before a reasoning-heavy job runs on its
// default model, offer the stronger one for THIS run specifically. Distinct
// from the model board (lib/modelPrefs.js), which sets a LANE's standing
// default; this is a per-job override laid on top of it, and it never
// changes the board itself — the next run reverts to whatever the board
// still says. Two options only (opus vs the lane's own default), because
// that is the actual choice being offered, not a tour of every model.
//
// Four lanes gate, per his ask: Researcher and Watcher (both explicitly
// named — "if I give it a video to research... prompt me for Opus"), and
// Pattern Scout / Distill (the cross-vault connection-making he named).
// Interactive lanes (Researcher, Watcher) ask INSIDE the request that
// triggered them — voice, the Inbox composer, or the command palette — and
// hold the run until answered. Scheduled lanes (Pattern Scout, Distill) have
// no one "in the room" when their weekly cron fires, so their gate is a
// durable Inbox card instead (server/routes/modelChoice.js): the week's run
// waits there, same as any other draft awaiting a decision.
export const GATE_LANES = {
  researcher: { label: 'this research', questionNoun: 'this' },
  librarian: { label: 'this book — deeper research finds more of its ideas and connections', questionNoun: 'this book' },
  watcher: { label: 'this video', questionNoun: 'this video' },
  'pattern-scout': { label: "this week's pattern scout — connecting what's spread across your vault", questionNoun: 'this' },
  distill: { label: "this week's distillation", questionNoun: 'this' },
};

export const STRONG_MODEL = 'opus';
export const DEFAULT_MODEL_CHOICE = 'sonnet'; // the "no, keep it normal" answer an older client still sends
// "Keep it" — run on whatever the model board says for that lane. Since
// 25 Sep this is what "no" means: the old literal 'sonnet' ran a lane he had
// set to Opus on Sonnet the moment he said "that's fine".
export const KEEP = 'keep';

// THE GATE ASKS ONLY WHEN THE ANSWER CAN CHANGE SOMETHING (25 Sep 2026).
// The board (lib/modelPrefs.js) is his standing choice per lane; the gate
// used to ignore it and always offer "Opus, or is Sonnet fine?". With the
// Researcher, the Watcher, Scout and the Librarian already set to Opus on
// his board, that question had no real choice in it, and "Sonnet is fine"
// quietly ran them BELOW his setting. Each gated surface maps to the board
// lane that actually runs it.
export const BOARD_LANE = {
  research: 'researcher', researcher: 'researcher',
  watch: 'watcher-verdict', watcher: 'watcher-verdict',
  book: 'librarian', librarian: 'librarian',
  scout: 'scout',
  study: 'paper',
  'pattern-scout': 'pattern-scout',
  distill: 'distill',
};
// Surfaces whose run cannot carry a per-run model at all: asking there is
// a question whose answer is thrown away, so they never ask.
const NO_PER_RUN_MODEL = new Set(['study']);
const STRONG_FAMILIES = new Set(['opus', 'fable']);

const CLIENT_NOUN = {
  research: 'this research', watch: 'this video', book: 'this book',
  scout: 'researching this person', study: 'this study',
};

// What the board runs for this surface, its name as he reads it, and
// whether offering Opus is a real choice.
export function gateFor(lane) {
  const boardLane = BOARD_LANE[lane];
  if (!boardLane) throw new Error(`unknown gate lane: ${lane}`);
  const model = modelFor(boardLane);
  const family = familyOf(model);
  const label = family && model === family ? resolvedModels()[family].label : modelLabel(model);
  const ask = !NO_PER_RUN_MODEL.has(lane) && !STRONG_FAMILIES.has(family);
  return { lane, boardLane, model, label, ask };
}

export function needsGate(lane) {
  try { return gateFor(lane).ask; } catch { return true; }
}

// The question, phrased the same way everywhere it appears (voice, popup,
// Inbox card) — one honest sentence, naming what "keep it" actually runs.
export function gateQuestion(lane) {
  const meta = GATE_LANES[lane];
  const noun = meta ? (meta.questionNoun === 'this video' ? 'this video' : meta.label) : CLIENT_NOUN[lane];
  if (!noun) throw new Error(`unknown gate lane: ${lane}`);
  return `Want Opus for ${noun}, or is ${gateFor(lane).label} fine?`;
}

// Everything a client needs to gate honestly, per surface it gates.
export function modelGates() {
  const out = {};
  for (const lane of Object.keys(CLIENT_NOUN)) {
    const g = gateFor(lane);
    out[lane] = { ask: g.ask, keepLabel: g.label, question: gateQuestion(lane) };
  }
  return out;
}

export function isGateModel(model) {
  return model === 'opus' || model === 'sonnet';
}

// A spoken reply answering the gate question — deterministic, no model call
// (the choice is one of two words; spending an LLM turn to parse "opus" vs
// "sonnet" would be slower than just asking and add a failure mode of its
// own). Returns null when genuinely ambiguous; the caller's honest fallback
// is DEFAULT_MODEL_CHOICE — a hard gate that can never resolve would leave
// the original request unanswered forever, which is worse than proceeding
// on the safe default and saying so.
export function parseSpokenGateReply(text) {
  const t = String(text || '').toLowerCase().trim();
  if (!t) return null;
  if (/\b(opus|deeper|stronger|the strong one|go big|more thorough|go deep|really dig in)\b/.test(t)) return 'opus';
  if (/\b(sonnet|haiku|no|nah|nope|fine|default|quick|as.is|go ahead|that'?s fine|keep it|normal|standard)\b/.test(t)) return KEEP;
  return null;
}

// ---------------------------------------------------------------------------
// SCHEDULED LANES (Pattern Scout, Distill) — no one is "in the room" when a
// weekly cron fires, so their gate is a durable Inbox card instead of an
// in-conversation question: the scheduler raises it here (once per week —
// re-ticking while it's still unanswered is a no-op) and the week's run
// waits, same as any other draft awaiting a decision, until he picks a
// model from the Inbox.
// ---------------------------------------------------------------------------

// THE QUESTION IS NOT ASKED ANY MORE (his instruction, 22 Dec 2026). Twelve
// "Pick a model" cards sat in his Inbox and he never answered one. A weekly
// lane now runs on its keep option, the model his board (Settings) sets for
// it, and nothing is filed. The board stays his control; the card is gone.
// `run` is injectable for tests; the real lanes take no model, which IS the
// keep option (each falls back to modelFor(its board lane)).
export const SCHEDULED_LANES = ['pattern-scout', 'distill'];
export async function runScheduledLane(vaultPath, lane, { run = null } = {}) {
  if (!SCHEDULED_LANES.includes(lane)) throw new Error(`unknown scheduled gate lane: ${lane}`);
  const go = run || (lane === 'pattern-scout'
    ? (await import('./patternScout.js')).runPatternScout
    : (await import('./distill.js')).runDistillation);
  return go(vaultPath, { model: undefined });
}

// Kept for a card raised before 22 Dec that he still taps; nothing calls it now.
export async function raiseWeeklyModelChoice(lane) {
  const meta = GATE_LANES[lane];
  if (!meta) throw new Error(`unknown gate lane: ${lane}`);
  const { createRecord, listRecords } = await import('./inboxStore.js');
  const records = await listRecords();
  const cutoff = Date.now() - 6 * 86400e3; // matches this lane's own "ran this week" window
  const existing = records.find((r) => r.kind === 'model-choice' && r.decision?.payload?.lane === lane && new Date(r.createdAt).getTime() >= cutoff);
  if (existing) return { skipped: true, record: existing };
  const record = await createRecord({
    id: randomUUID().slice(0, 8),
    kind: 'model-choice',
    text: `Model choice — ${meta.label}`,
    source: 'model-choice',
    mode: 'draft',
    status: 'pending',
    createdAt: new Date().toISOString(),
    decision: {
      route: 'model-choice',
      confidence: 'n/a',
      title: `Pick a model — ${meta.label}`,
      reason: gateQuestion(lane),
      // what "keep it" runs, so the card's second button can say so
      payload: { lane, keepLabel: gateFor(lane).label },
    },
  });
  return { record };
}

// Answering the card actually runs the lane — `force: true` because the
// standing "already ran this week" guard inside runPatternScout/
// runDistillation must not block the very answer that was waiting on it.
// Both of those functions are already fire-and-forget (they spawn the CLI,
// create their OWN in-flight marker record, and return immediately without
// waiting for it to finish) — so this resolves quickly, files the CHOICE
// card as answered, and the real job's progress lives on its own separate
// record from here, same as it always has.
export async function resolveWeeklyModelChoice(vaultPath, recordId, choice) {
  if (!isGateModel(choice) && choice !== KEEP) throw new Error("model must be 'opus', 'sonnet' or 'keep'");
  const model = choice === KEEP ? undefined : choice; // keep = the board's own model for the lane
  const { getRecord, updateRecord } = await import('./inboxStore.js');
  const record = await getRecord(recordId);
  if (!record || record.kind !== 'model-choice') throw new Error('model-choice record not found');
  if (record.status !== 'pending') throw new Error('this choice was already answered');
  const lane = record.decision?.payload?.lane;
  await updateRecord(recordId, { status: 'classifying' }); // in-flight while the real job spawns
  try {
    let outcome;
    if (lane === 'pattern-scout') {
      const { runPatternScout } = await import('./patternScout.js');
      outcome = await runPatternScout(vaultPath, { force: true, model });
    } else if (lane === 'distill') {
      const { runDistillation } = await import('./distill.js');
      outcome = await runDistillation(vaultPath, { force: true, model });
    } else {
      throw new Error(`unknown scheduled gate lane: ${lane}`);
    }
    const filed = await updateRecord(recordId, { status: 'filed', filedAt: new Date().toISOString(), auto: false });
    return { record: filed, outcome };
  } catch (e) {
    const errored = await updateRecord(recordId, { status: 'error', error: e.message });
    return { record: errored, outcome: null, error: e.message };
  }
}
