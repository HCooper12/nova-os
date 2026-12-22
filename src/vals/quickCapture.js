import { captureTag, PLACES, TAG_HUE } from '../captureTag.js';
import { urlsIn } from '../linkKind.js';
import { recipeReceipt, captureProof, slotChoices, linkOf, shortLink } from '../captureReceipt.js';
import { ROTATION_SLOT_DEFS } from './valsRecipes.js';

// THE WISHLIST CHIP (31 Oct 2026): his ask, "quickly add things into the inbox
// for it to then be added to my wish list". Shown only when the box holds
// exactly one link (the Wishlist lane takes one); `dest` is what the capture
// sends. Pure, so the App and the card read the same answer.
export function wishChip(text, on) {
  const show = urlsIn(text).length === 1;
  return { show, on: show && !!on, dest: show && on ? 'wishlist' : null };
}

// QUICK CAPTURE's view model (mockup 103), shared by both Inbox layouts so
// the box, the receipts and the tag sheet are one thing: this visit's
// captures as rows with the tag naming where each went, and the sheet that
// moves one. Records come from the live Inbox; a capture still in flight is
// the provisional card captureToInbox already puts on the board.
const WHERE = { shopping: 'on your shopping list', todo: 'on your to-do list', note: 'a note in your vault', journal: 'in your journal', idea: 'in your ideas', reminder: 'a reminder' };

// A Wishlist add (server/lib/wishlist.js): the ONE open question as taps
// (category, colour or size; priority is never asked), a few up front and
// the rest behind "Show all"; a failed add shows its real cause.
// ONE builder for the taps, shared with the Nova thread's receipt
// (valsNovaThread.js), so a question asked by voice and one asked in Quick
// Capture are the same object answering through the same POST.
export function wishlistAsk(recordId, questions, app) {
  const q = (questions || []).find((x) => x && Array.isArray(x.options) && x.options.length);
  if (!q || !recordId) return null;
  return {
    text: q.ask,
    upFront: q.upFront || 6,
    options: q.options.map((o) => ({ label: o, pick: () => app.answerWishlist(recordId, q.field, o) })),
  };
}

function wishlistExtras(r, app) {
  if (r.status === 'error') return { why: r.error || null };
  if (r.status !== 'filed') return {};
  const ask = wishlistAsk(r.id, r.decision?.payload?.questions, app);
  return ask ? { ask } : {};
}

// THE RECEIPT FOR A LINK (mockup 146): a recipe link, a video, or a link held
// on the phone is its own card under the box; a recipe that saved wears its
// page's hero. Everything on it is read from the record (captureReceipt.js);
// every button is an existing write on the inbox rails.
function receiptCard(r, byId, st, app) {
  const busy = st.qcReceiptBusy || {};
  const err = (st.qcReceiptError || {})[r.id] || null;
  if (r.kind === 'recipe-video') {
    const card = r.receipt?.cardId ? byId.get(r.receipt.cardId) || null : null;
    const rot = r.receipt?.rotation?.recordId ? byId.get(r.receipt.rotation.recordId) || null : null;
    const v = recipeReceipt(r, { card, rotRecord: rot });
    const picking = v.mode === 'saved' && st.qcRotate === r.id && !v.rotation;
    return {
      ...v,
      key: r.id,
      error: err,
      busy: !!busy[r.id],
      photo: v.recipeId ? (st.liveRecipePhotoUrls || {})[v.recipeId] || null : null,
      picking,
      slots: picking ? slotChoices(st.liveRotation, ROTATION_SLOT_DEFS).map((s) => ({ ...s, pick: () => app.addCaptureToRotation(r.id, s.key) })) : null,
      fewest: picking ? (slotChoices(st.liveRotation, ROTATION_SLOT_DEFS).find((s) => s.suggested)?.name || null) : null,
      addToRotation: v.mode === 'saved' && !v.rotation ? () => app.setState({ qcRotate: picking ? null : r.id }) : null,
      undo: v.mode === 'saved' && v.cardId ? () => app.inboxAction(v.cardId, 'undo') : v.undo ? () => app.inboxAction(r.id, 'undo') : null,
      undoRotation: v.rotation ? () => app.inboxAction(v.rotation.recordId, 'undo') : null,
      open: v.recipeId ? () => app.openRecipe(v.recipeId) : null,
      countMacros: v.recipeId && !v.macrosSet ? () => app.countCaptureMacros(v.recipeId) : null,
      move: v.cardId ? () => app.openCaptureTag(v.cardId) : null,
      retry: v.retry ? () => app.inboxAction(r.id, 'retry') : null,
      keepLink: v.keepLink ? () => app.keepCaptureAsLink(r.id) : null,
    };
  }
  // a video he sent, or a link held on the phone (frame 6): rail and sentence
  const p = captureProof(r, { hue: r.kind === 'video' ? 'var(--nv-cy)' : null });
  const url = linkOf(r.text);
  return {
    kind: r.kind || 'link', key: r.id, id: r.id, mode: 'rail', rail: p.rail, say: p.say,
    hue: p.hue && !p.hue.startsWith('var(') ? p.hue : null, hueValue: p.hue && p.hue.startsWith('var(') ? p.hue : null,
    link: url ? shortLink(url) : null, showLink: r.status === 'classifying' && !r.queued,
    error: err, busy: !!busy[r.id],
    retry: r.kind === 'video' && r.status === 'error' ? () => app.inboxAction(r.id, 'retry') : null,
  };
}

// SHARED FROM ANOTHER APP (mockup 146 frame 5: "the full receipt stays at the
// top of the Inbox"). This visit's list holds only what he typed here, so a
// link shared from Instagram, saved or failed, was nowhere he looked. For a
// day after it settled, the newest two are drawn under the box. Pure.
export const SHARED_RECEIPT_MS = 24 * 3600e3;
export function sharedReceiptIds(items, now = Date.now()) {
  const at = (r) => Date.parse(r.stages?.saved?.at || r.stages?.read?.at || r.createdAt || '');
  return (items || [])
    .filter((r) => r.kind === 'recipe-video' && r.door === 'share' && !r.keptAsLink && ['classifying', 'filed', 'error', 'failed'].includes(r.status))
    .filter((r) => now - at(r) < SHARED_RECEIPT_MS)
    .sort((a, b) => at(b) - at(a)).slice(0, 2).map((r) => r.id);
}

const isReceiptCard = (r) => r.kind === 'recipe-video' || r.kind === 'video' || (r.queued && !!linkOf(r.text));

export function quickCaptureModel(st, app) {
  const items = st.liveInbox?.items || [];
  const byId = new Map(items.map((r) => [r.id, r]));
  // what he captured with no Mac sits at the top, saying it is waiting
  const queued = items.filter((r) => r.queued).map((r) => r.id);
  const recent = [...new Set([...queued, ...(st.qcRecent || []), ...sharedReceiptIds(items)])].map((id) => byId.get(id)).filter(Boolean);
  const receipts = recent.filter(isReceiptCard).map((r) => receiptCard(r, byId, st, app));
  const rows = recent.filter((r) => !isReceiptCard(r))
    .map((r) => {
      const tag = captureTag(r);
      if (!tag) return null;
      const proof = captureProof(r, { hue: TAG_HUE[tag.tone] || TAG_HUE.quiet });
      return {
        proof: { rail: proof.rail, say: proof.say, hue: ['held', 'fail'].includes(proof.hue) ? proof.hue : null, hueValue: ['held', 'fail'].includes(proof.hue) ? null : proof.hue },
        id: r.id,
        text: r.kind === 'wishlist' && r.decision?.payload?.draft?.name ? r.decision.payload.draft.name : r.text,
        tag,
        onTag: tag.movable ? () => app.openCaptureTag(r.id) : null,
        onUndo: r.status === 'filed' && (r.kind !== 'wishlist' || r.undoData) ? () => app.inboxAction(r.id, 'undo') : null,
        ...(r.kind === 'wishlist' ? wishlistExtras(r, app) : {}),
      };
    }).filter(Boolean);
  const open = st.qcSheetId ? byId.get(st.qcSheetId) : null;
  const tag = open ? captureTag(open) : null;
  const here = open?.decision && !open.decision.unsorted && open.status !== 'error' ? open.decision.route : null;
  // the real cause the server recorded (plainCause), never a guessed one
  const unsorted = rows.filter((r) => r.tag.tone === 'unsorted');
  const cause = unsorted.map((r) => byId.get(r.id)?.modelCause).find(Boolean);
  return {
    rows,
    receipts,
    wish: { ...wishChip(st.inboxInput, st.qcWish), toggle: () => app.setState({ qcWish: !st.qcWish }) },
    error: st.qcError || null,
    unsortedNote: unsorted.length
      ? `${cause ? `${cause}, so ` : ''}Claude couldn't sort ${unsorted.length === 1 ? 'this one' : 'these'}. Nova's own rules filed what they know. Pick a place for the rest, or it sorts itself on the next try.`
      : null,
    sheet: open ? {
      text: open.text,
      where: here ? `"${open.text}" is ${WHERE[here] || 'filed'} now.` : `"${open.text}" hasn't been placed yet.`,
      places: PLACES.map((p) => ({ ...p, current: p.route === here, pick: () => app.rerouteCapture(p.route) })),
      detail: st.qcDetail || '',
      setDetail: (e) => app.setState({ qcDetail: e.target.value }),
      sendDetail: () => app.rerouteCapture(null),
      busy: !!st.qcBusy,
      error: st.qcError || null,
      close: () => app.closeCaptureTag(),
    } : null,
  };
}
