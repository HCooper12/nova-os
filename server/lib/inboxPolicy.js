// WHAT THE INBOX IS FOR (his instruction, 22 Dec 2026): "My inbox on Nova is
// flooded with a lot of superfluous and unnecessary things for me to review…
// Nova should just automatically recognise and acknowledge as extra data or
// keep in mind for future reference." Measured that day: 118 pending, of which
// 42 were Coach learnings (he approved 5, discarded 0), 30 tier-later alerts
// (news, no decision in them), 12 model-choice questions (never answered),
// 7 calendar follow-ups (0 approved in six weeks) and 2 training checks
// (17 discarded, 0 approved). The pending list is for HIS decisions; this file
// is the code that keeps those five things off it. No model call anywhere.
//
//   1. A Coach learning is kept in mind at once: filed through fileDecision,
//      the same call his approval makes, so it lands on What Works For Hayden
//      (the page "What Nova believes" reads) with the same undoData, marked
//      auto. A filing that fails stays pending with its error.
//   2. A tier-later alert is a notice: recorded filed + auto + notice, never
//      pending. The alert log (alerts.js alertStats) still counts it raised.
//   3. Model-choice questions are not filed (modelChoice.runScheduledLane).
//   4. A calendar follow-up expires 48 hours after it was asked; a training
//      check at the end of the day after the session's day. Expiry is the
//      existing marked discard (expired: true) with a plain reason, and writes
//      nothing to the vault: an unanswered question is never a yes or a no.
//   5. sweepInbox applies 1-4 to what was already pending, once, on request.

//
// ROUND TWO (28 Dec 2026): "There's a lot that comes up I feel like is more
// information for Nova to recognise and use, rather than things that actually
// need my attention." Measured: he cleared 28 cards in 129 seconds. Of the
// weekly reports filed since early November, every debrief, audit, notes
// digest and week plan before that morning had expired unread, and an expired
// debrief is thrown away, so nothing could use it. 20 training checks and 6 of
// 7 calendar questions were never answered. One card he said yes to was a
// calorie pause from seven weeks before; another repeated, number for number,
// one he had approved nine hours earlier.
//
//   6. A report is kept the moment it is written (createKept): filed where his
//      yes would have put it, with its undo, or recorded as a notice when it
//      writes nothing. `kept: 'report'` marks it, and the agents read it
//      (fleetContext keptLines).
//   7. A brief he asked for waits three days, then rests on the record
//      (restPatch). Web text still never enters his vault without his yes: it
//      stays one tap away (canStillFile).
//   8. A question about today does not outlive the day it is about
//      (paused-deficit, 48 hours); a program change does not outlive the
//      numbers it was worked out from (coach-program, 21 days).
//   9. A question he has let pass five times running is not asked (askedInVain).

import { localDateISO } from './localDate.js';

export const KEPT_REASON = 'Kept in mind automatically. Undo takes it back off What Works For Hayden.';
export const KNOWN_REASON = 'What Works For Hayden already says this, so nothing was added.';
export const NOTICE_REASON = 'A notice, kept for reference. Nothing to decide.';
export const FOLLOWUP_EXPIRE_HOURS = 48;
export const FOLLOWUP_EXPIRED_REASON = 'not answered in 48 hours';
export const TRAINING_CHECK_EXPIRED_REASON = 'not answered by the end of the day after the session';
export const modelChoiceReason = (keepLabel) => `No longer asked. This runs each week on ${keepLabel || 'its usual model'}, the model set for it in Settings.`;

export const REPORT_REASON = 'Kept for reference, so Nova and its agents can use it. Nothing to decide.';
export const PAUSE_EXPIRE_HOURS = 48;
export const PAUSE_EXPIRED_REASON = 'the recovery reading it was about is more than two days old';
export const PROGRAM_EXPIRE_DAYS = 21;
export const PROGRAM_EXPIRED_REASON = 'the numbers behind it are more than three weeks old';
export const REST_DAYS = 3;
export const RESTED_REASON = 'Nova has read it and kept it here. It is not in your vault; Save to vault puts it there.';
export const COVERED_REASON = "What it found is in the plan's report, so it is not a card of its own.";

const isLearning = (r) => r?.decision?.route === 'coach-learning';

function dayOf(record) {
  const p = record?.decision?.payload || {};
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(p.date || ''))) return p.date;
  return record?.createdAt ? localDateISO(new Date(record.createdAt)) : null;
}

/**
 * When an unanswered question stops waiting: { at (ms), reason } or null.
 * Follow-ups (source calendar): 48 hours after creation. Training checks:
 * local midnight at the end of the day after the session's day. Pure.
 */
export function expiryFor(record) {
  if (!record || record.status !== 'pending') return null;
  if (record.kind === 'followup' && record.source === 'calendar') {
    const made = Date.parse(record.createdAt);
    if (!Number.isFinite(made)) return null;
    return { at: made + FOLLOWUP_EXPIRE_HOURS * 3600e3, reason: FOLLOWUP_EXPIRED_REASON };
  }
  const made = Date.parse(record.createdAt);
  if (record.kind === 'paused-deficit') return Number.isFinite(made) ? { at: made + PAUSE_EXPIRE_HOURS * 3600e3, reason: PAUSE_EXPIRED_REASON } : null;
  // a card he put back (reopenRecord) starts its three weeks again
  if (record.kind === 'coach-program') {
    const from = Math.max(made || 0, Date.parse(record.reopenedAt || '') || 0);
    return from ? { at: from + PROGRAM_EXPIRE_DAYS * 86400e3, reason: PROGRAM_EXPIRED_REASON } : null;
  }
  if (record.kind === 'training-check') {
    const day = dayOf(record);
    if (!day) return null;
    const [y, m, d] = day.split('-').map(Number);
    return { at: new Date(y, m - 1, d + 2).getTime(), reason: TRAINING_CHECK_EXPIRED_REASON };
  }
  return null;
}

/** The patch that sets an unanswered question down. Nothing goes to the vault. */
export function expiryPatch(reason, now = new Date()) {
  return { status: 'discarded', discardedAt: now.toISOString(), expired: true, error: null, declineReason: reason, expiredBy: 'inbox-policy' };
}

/**
 * Keep a Coach learning in mind: file it through fileDecision (the same call
 * approveRecord makes for it), so the line, the dedupe against the page and
 * the undoData are exactly what his yes would have produced.
 * Returns the patch for the record:
 *   filed   { status:'filed', auto:true, destination, undoData, … }
 *   known   the page already says it: set down as expired, nothing written
 *   failed  { error } and the record stays pending for his call
 */
export async function keepLearningPatch(vaultPath, record, { now = new Date(), file = null, readPage = null } = {}) {
  const insight = record?.decision?.payload?.insight;
  try {
    const page = readPage ? await readPage() : await readPlaybook(vaultPath);
    const { isKnownLearning } = await import('./coachReflection.js');
    if (insight && isKnownLearning(insight, page)) return { outcome: 'known', patch: expiryPatch(KNOWN_REASON, now) };
  } catch { /* an unreadable page is checked again by the filing itself */ }
  try {
    const fileDecision = file || (await import('./inbox.js')).fileDecision;
    // the line carries the day Coach noticed it, never the day it was kept
    const notedOn = record.createdAt ? localDateISO(new Date(record.createdAt)) : null;
    const decision = notedOn ? { ...record.decision, payload: { ...record.decision.payload, notedOn } } : record.decision;
    const { destination, undo } = await fileDecision(vaultPath, decision, { recordId: record.id, closeConcerns: false });
    if (!undo) throw new Error('the filing came back without a way to undo it');
    return {
      outcome: 'filed',
      patch: { status: 'filed', destination, undoData: undo, filedAt: now.toISOString(), auto: true, autoReason: KEPT_REASON, error: null },
    };
  } catch (e) {
    return { outcome: 'failed', patch: { status: 'pending', error: `Could not keep this in mind on its own: ${e.message}` } };
  }
}

async function readPlaybook(vaultPath) {
  const { readFile } = await import('node:fs/promises');
  const path = await import('node:path');
  const { PLAYBOOK_REL } = await import('./coachKnowledge.js');
  try { return await readFile(path.join(vaultPath, PLAYBOOK_REL), 'utf8'); } catch { return ''; }
}

/**
 * A new Coach learning, created already kept (never a pending push). The
 * record is stored once, in its final state; a failed filing is stored
 * pending with its error so he can still say yes to it.
 */
export async function createKeptLearning(vaultPath, record, { now = new Date(), store = null, file = null } = {}) {
  const { createRecord } = store || await import('./inboxStore.js');
  const { patch } = await keepLearningPatch(vaultPath, record, { now, file });
  return createRecord({ ...record, ...patch });
}

/* ------------------------------------------------- reports, kept at once -- */

/**
 * A report with no decision in it, created already kept. With a `decision` it
 * is filed through fileDecision, exactly where his yes would have put it and
 * with the same undo; without one it wrote nothing, so it is a notice. A
 * filing that fails is stored pending with its error, so it is never lost.
 * `hold`: keep it and write nothing, though it could be filed; his tap still
 * can (canStillFile).
 */
export async function createKept(vaultPath, record, { now = new Date(), store = null, file = null, reason = REPORT_REASON, hold = false } = {}) {
  const { createRecord } = store || await import('./inboxStore.js');
  const base = { ...record, mode: 'auto', kept: 'report' };
  const done = { status: 'filed', filedAt: now.toISOString(), auto: true, autoReason: reason, error: null };
  if (!record.decision || hold) return createRecord({ ...base, ...done, notice: true, destination: null });
  try {
    const fileDecision = file || (await import('./inbox.js')).fileDecision;
    const { destination, undo } = await fileDecision(vaultPath, record.decision, { recordId: record.id });
    if (!undo) throw new Error('the filing came back without a way to undo it');
    return createRecord({ ...base, ...done, destination, undoData: undo });
  } catch (e) {
    return createRecord({ ...record, status: 'pending', error: `Could not keep this on its own: ${e.message}` });
  }
}

const BRIEFS = new Set(['research', 'coach-review', 'plan']);

/** The patch that lets an unanswered brief rest on the record, or null. Pure. */
export function restPatch(r, { now = Date.now(), reason = RESTED_REASON, days = REST_DAYS } = {}) {
  if (!r || r.status !== 'pending' || !BRIEFS.has(r.kind)) return null;
  // a plan that has not run is a question; a plan that has is a report
  if (r.kind === 'plan' && !r.finishedAt) return null;
  if (!r.decision?.payload?.body) return null;
  const since = Date.parse(r.finishedAt || r.createdAt);
  if (!Number.isFinite(since) || now - since < days * 86400e3) return null;
  return { status: 'filed', filedAt: new Date(now).toISOString(), auto: true, notice: true, kept: 'report', destination: null, autoReason: reason };
}

/** A rested brief he may still put in his vault: nothing has been written yet. */
export const canStillFile = (r) => !!(r && r.status === 'filed' && r.notice && r.kept === 'report' && r.decision?.route && !r.undoData);

/**
 * When a plan's report is written, the steps that fed it stop being cards: the
 * Apple Watch question left three (9 Nov 2026), all saying the same thing.
 */
export async function restPlanSteps(planId, { now = Date.now(), store = null } = {}) {
  const s = store || await import('./inboxStore.js');
  let rested = 0;
  for (const r of await s.listRecords()) {
    if (r.parentPlanId !== planId || r.id === planId) continue;
    const patch = restPatch(r, { now, reason: COVERED_REASON, days: 0 });
    if (patch) { await s.updateRecord(r.id, patch); rested += 1; }
  }
  return rested;
}

/* ---------------------------------------- a question that gets no answer -- */

export const VAIN_ASKS = 5;
export const VAIN_WINDOW_DAYS = 60;
// answered: he said yes, or said no with a reason (each reason has a consumer)
const answered = (r) => (r.status === 'filed' && !r.auto) || (r.status === 'discarded' && !r.expired && !!r.declineReason);

/**
 * Has this question gone unanswered five times running? Then Nova stops asking
 * it. The evidence ages out after sixty days, so it is tried again then. Pure.
 */
export function askedInVain(records, kind, { now = Date.now() } = {}) {
  const since = now - VAIN_WINDOW_DAYS * 86400e3;
  const last = (records || [])
    .filter((r) => r.kind === kind && !['pending', 'classifying', 'withdrawn'].includes(r.status) && Date.parse(r.createdAt) >= since)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .slice(0, VAIN_ASKS);
  return last.length >= VAIN_ASKS && !last.some(answered);
}

/** The questions Nova has stopped asking, for the app (its own live ask stands down too). */
export const quietQuestions = (records, opts) => ['followup', 'training-check'].filter((k) => askedInVain(records, k, opts));

/* ------------------------------------------------------------- the sweep -- */

/**
 * What the sweep would do with each record. Pure: records + now in, a list of
 * { id, kind, action, reason } out. Actions: keep (a Coach learning), notice
 * (a tier-later alert), default (a model-choice question), expire (an
 * unanswered follow-up or training check past its time). Records not named
 * are left exactly as they are.
 */
export function decideSweep(records = [], { now = Date.now() } = {}) {
  const t = typeof now === 'number' ? now : new Date(now).getTime();
  const out = [];
  for (const r of records) {
    if (!r || r.status !== 'pending') continue;
    if (isLearning(r)) { out.push({ id: r.id, kind: r.kind || null, action: 'keep', reason: KEPT_REASON }); continue; }
    if (r.kind === 'alert') { out.push({ id: r.id, kind: r.kind, action: 'notice', reason: NOTICE_REASON }); continue; }
    if (r.kind === 'model-choice') { out.push({ id: r.id, kind: r.kind, action: 'default', reason: modelChoiceReason(r.decision?.payload?.keepLabel) }); continue; }
    const exp = expiryFor(r);
    if (exp && t >= exp.at) out.push({ id: r.id, kind: r.kind, action: 'expire', reason: exp.reason });
  }
  return out;
}

/** The patch for one decided item (keep is async: it files). */
export async function applySweepItem(vaultPath, record, item, { now = new Date(), file = null } = {}) {
  if (item.action === 'keep') return keepLearningPatch(vaultPath, record, { now, file });
  if (item.action === 'notice') {
    // filed as seen by Nova: no undo (nothing was written), and the alert log
    // row is left as it is, so alertStats counts it raised and not acted on
    return { outcome: 'notice', patch: { status: 'filed', destination: null, filedAt: now.toISOString(), auto: true, notice: true, autoReason: item.reason, error: null } };
  }
  if (item.action === 'default' || item.action === 'expire') return { outcome: item.action, patch: expiryPatch(item.reason, now) };
  throw new Error(`unknown sweep action: ${item.action}`);
}

/**
 * The one-time sweep over what is already pending. `dryRun` returns exactly
 * what it would do and touches nothing. Idempotent: every action moves a
 * record off pending, so a second run finds nothing (a learning whose filing
 * failed stays pending with its error and is tried again).
 */
export async function sweepInbox(vaultPath, { dryRun = true, now = new Date(), store = null, file = null } = {}) {
  const s = store || await import('./inboxStore.js');
  const records = await s.listRecords();
  const items = decideSweep(records, { now: now.getTime() });
  const counts = { keep: 0, notice: 0, default: 0, expire: 0, failed: 0, known: 0, untouched: 0 };
  const pending = records.filter((r) => r.status === 'pending').length;
  if (dryRun) {
    for (const it of items) counts[it.action] += 1;
    counts.untouched = pending - items.length;
    return { dryRun: true, items, counts, pendingBefore: pending, pendingAfter: pending - items.length };
  }
  const done = [];
  for (const it of items) {
    const record = records.find((r) => r.id === it.id);
    const { outcome, patch } = await applySweepItem(vaultPath, record, it, { now, file });
    await s.updateRecord(it.id, patch);
    if (outcome === 'failed') { counts.failed += 1; done.push({ ...it, outcome, error: patch.error }); continue; }
    if (outcome === 'known') counts.known += 1;
    counts[it.action] += 1;
    done.push({ ...it, outcome });
  }
  const after = (await s.listRecords()).filter((r) => r.status === 'pending').length;
  counts.untouched = pending - items.length;
  return { dryRun: false, items: done, counts, pendingBefore: pending, pendingAfter: after };
}
