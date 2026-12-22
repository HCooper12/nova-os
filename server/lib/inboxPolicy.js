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

import { localDateISO } from './localDate.js';

export const KEPT_REASON = 'Kept in mind automatically. Undo takes it back off What Works For Hayden.';
export const KNOWN_REASON = 'What Works For Hayden already says this, so nothing was added.';
export const NOTICE_REASON = 'A notice, kept for reference. Nothing to decide.';
export const FOLLOWUP_EXPIRE_HOURS = 48;
export const FOLLOWUP_EXPIRED_REASON = 'not answered in 48 hours';
export const TRAINING_CHECK_EXPIRED_REASON = 'not answered by the end of the day after the session';
export const modelChoiceReason = (keepLabel) => `No longer asked. This runs each week on ${keepLabel || 'its usual model'}, the model set for it in Settings.`;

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
