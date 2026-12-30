// WHAT HE HAS WRITTEN AND NOT YET SAVED (31 Dec 2026). A long entry can take
// an evening, so nothing about it may depend on the app staying open. Three
// holes this closes, all of them ways the page could "reset":
//   - the draft's words came back after a relaunch but the QUESTION he was
//     answering did not, so the answer was saved with no prompt and as Own
//   - a draft older than a week was thrown away unasked
//   - at the tap of Save the box and its stored copy were emptied before the
//     Mac had answered: an app closed in those seconds lost the entry
// The entry on its way is held under its own key until the Mac says it has
// it. Found at the next start, it goes through the Outbox under the SAME
// idempotency key, so one that did land is never filed twice.
// `novaos.*` keys, so the iPhone app keeps its second copy (src/durable.js).

import { makeOutboxItem } from './outbox.js';

export const DRAFTS_KEY = 'novaos.drafts';
export const SENDING_KEY = 'novaos.journalSending';
const store = () => (typeof localStorage !== 'undefined' ? localStorage : null);
const KINDS = ['host', 'deep', 'review', 'life'];

const goodStep = (s) => {
  if (!s || !Array.isArray(s.queue)) return null;
  const queue = s.queue.filter((q) => q && KINDS.includes(q.kind) && typeof q.prompt === 'string' && q.prompt);
  return queue.length === s.queue.length && Number.isInteger(s.i) && s.i >= 0 && s.i < queue.length ? { queue, i: s.i } : null;
};

export function saveDrafts({ inboxInput, journalComposerText, journalStep }, now = Date.now(), ls = store()) {
  try {
    if (inboxInput || journalComposerText || journalStep) ls.setItem(DRAFTS_KEY, JSON.stringify({ inboxInput, journalComposerText, journalStep: journalStep || null, savedAt: now }));
    else ls.removeItem(DRAFTS_KEY);
  } catch { /* storage full: this sitting still has it */ }
}

// The capture box keeps its week; what he wrote in his Journal has no expiry.
export function restoreDrafts({ now = Date.now(), inboxKeepMs = 7 * 86400_000, ls = store() } = {}) {
  try {
    const d = JSON.parse(ls.getItem(DRAFTS_KEY) || 'null');
    if (!d) return {};
    const out = {};
    if (d.inboxInput && now - (d.savedAt || 0) <= inboxKeepMs) out.inboxInput = d.inboxInput;
    if (typeof d.journalComposerText === 'string' && d.journalComposerText) out.journalComposerText = d.journalComposerText;
    const step = goodStep(d.journalStep);
    if (step) out.journalStep = step;
    return out;
  } catch { return {}; }
}

const all = (ls) => { try { const v = JSON.parse(ls.getItem(SENDING_KEY) || '[]'); return Array.isArray(v) ? v.filter((x) => x?.key && x.payload?.text) : []; } catch { return []; } };
const put = (ls, list) => { try { if (list.length) ls.setItem(SENDING_KEY, JSON.stringify(list)); else ls.removeItem(SENDING_KEY); return true; } catch { return false; } };

/** Held before the request goes; false when the phone could not keep it. */
export const holdSending = (key, payload, ls = store()) => !!ls && put(ls, [...all(ls).filter((x) => x.key !== key), { key, payload }]);
export const releaseSending = (key, ls = store()) => { if (ls) put(ls, all(ls).filter((x) => x.key !== key)); };

/** At start: anything still held joins the Outbox (saved there first, and
 *  only then let go here), ahead of nothing it was not already behind. */
export function takeUnsent(outbox, save, ls = store()) {
  if (!ls) return outbox;
  const held = all(ls).filter((x) => !outbox.some((i) => i.key === x.key));
  const next = held.length ? [...outbox, ...held.map((x) => makeOutboxItem('journal', x.payload.text.slice(0, 44), x.payload, x.key))] : outbox;
  if (held.length) save(next);
  put(ls, []);
  return next;
}
