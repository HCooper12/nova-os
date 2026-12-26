// A TURN THAT GOT NO ANSWER, SENT AGAIN IN ONE TAP (his yes, 26 Dec 2026: "so
// I can click retry"). That evening a question with four screenshots failed,
// and both were gone from the box: he would have retyped and reattached them.
//
// The failed line carries `retry`: the clock of his own line it belongs to.
// His words are read from that line, so the button survives a reload. A photo
// does too (the line's thumbnail IS the downscaled picture that was sent); a
// video or a document is only in memory (`kept`), and when it is gone there is
// no Retry, because sending his question without its file would be a lie.

const ofLine = (chat, at) => (chat || []).find((m) => m?.who === 'you' && m.at === at) || null;

/** The files his line went with, ready to attach again, or null when any is gone. */
export function filesFor(line, kept = null) {
  const attached = line?.attached || [];
  if (!attached.length) return [];
  if (kept?.at === line.at && kept.files?.length === attached.length) return kept.files;
  const files = attached.map((a) => (a.kind === 'image' && /^data:image\//.test(a.thumb || '') ? { ...a, dataUrl: a.thumb } : null));
  return files.every(Boolean) ? files : null;
}

/** What Retry on the failed line at `i` would send, or null for no button.
 *  Only the newest line offers it: once he has moved on, it is history. */
export function retryOf(chat, i, { busy = false, kept = null } = {}) {
  const m = chat?.[i];
  if (busy || m?.who !== 'system' || !m.retry || i !== chat.length - 1) return null;
  const line = ofLine(chat, m.retry);
  const files = line ? filesFor(line, kept) : null;
  return line?.text && files ? { youAt: line.at, text: line.text, files } : null;
}

/** The composer after a typed turn failed: his words and files back in it.
 *  Anything he has typed or attached since is his, and stays. */
export function backInBox(state, line, kept = null) {
  if (!line) return {};
  const out = {};
  if (!String(state.orbInput || '').trim()) out.orbInput = line.text;
  const files = filesFor(line, kept);
  if (!(state.pendingAttach || []).length && files?.length) out.pendingAttach = files;
  return out;
}
