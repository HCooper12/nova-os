// A STEP ON HIS MAC, as the phone shows it (mockup 134, server/lib/macSteps.js).
// Pure; tested in server/test/portalClient.test.js.

// each agent's own hue (src/agentWorld/beings.js BEING_HUES → HUE_VAR); a
// step wears the colour of the agent that met the wall
export const AGENT_HUE = {
  watcher: 'var(--nv-m-calves)', nova: 'var(--nv-cy)', commander: 'var(--nv-cy)', researcher: 'var(--nv-m-quads)',
  coach: 'var(--nv-m-chest)', librarian: 'var(--nv-m-back)', mealprep: 'var(--nv-m-shoulders)', leader: 'var(--nv-mg)',
  practice: 'var(--nv-or)', guardian: 'var(--nv-vi)', cfo: 'var(--nv-good)',
};
export const AGENT_NAME = {
  watcher: 'Watcher', nova: 'Nova', commander: 'Commander', researcher: 'Researcher', coach: 'Coach', librarian: 'Librarian',
  mealprep: 'Chef', leader: 'Leader', practice: 'Practice', guardian: 'Guardian', cfo: 'CFO',
};

/** What the step says when code has seen it done (the portal's step line
 *  and the card's done face). */
export function stepDoneWords(step) {
  if (!step) return { done: 'Done', after: '' };
  if (step.kind === 'browser-sign-in') return { done: 'Signed in', after: 'I closed my window' };
  if (step.kind === 'screen-sharing') return { done: 'Screen Sharing is on', after: '' };
  return { done: 'Done', after: '' };
}

/** The card's done sentence (under the title, once done). */
export function stepDoneLine(step) {
  if (!step) return '';
  const then = String(step.then || '');
  if (step.kind === 'browser-sign-in') {
    if (/watch the reel/i.test(then)) return "I closed my window, and I'm watching the reel.";
    if (/watch/i.test(then)) return "I closed my window, and I'm watching it.";
    return "I closed my window, and I'm reading it.";
  }
  return '';
}

const pad = (n) => String(n).padStart(2, '0');
/** "7:12 pm", his clock. */
export function clockOf(iso, { hour12 = true } = {}) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  if (!hour12) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const h = d.getHours() % 12 || 12;
  return `${h}:${pad(d.getMinutes())} ${d.getHours() < 12 ? 'am' : 'pm'}`;
}

/** "Waiting 3 min", from when the step was raised. */
export function waitingFor(iso, now = Date.now()) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const m = Math.max(0, Math.floor((now - t) / 60_000));
  if (m < 1) return 'Waiting now';
  if (m < 60) return `Waiting ${m} min`;
  const h = Math.floor(m / 60);
  return `Waiting ${h} h${m % 60 ? ` ${m % 60} min` : ''}`;
}

/** The receipt line on a done card: how long, and how many TAPS (clicks).
 *  Never keystrokes: a count of keys would say how long a password is.
 *  From the receipt this phone kept when the portal closed, or nothing. */
export function receiptLine(session) {
  if (!session || !session.startedAt || !session.endedAt) return '';
  const ms = Date.parse(session.endedAt) - Date.parse(session.startedAt);
  if (!Number.isFinite(ms) || ms < 0) return '';
  const min = Math.max(1, Math.round(ms / 60_000));
  const taps = Number(session.taps) || 0;
  return `${min} min on your Mac${taps ? ` · ${taps} ${taps === 1 ? 'tap' : 'taps'}` : ''}`;
}

// The phone's own receipt per step: kept when the portal closes, read by the
// done card. Duration and taps only.
const RECEIPT_KEY = (id) => `novaos.portal.receipt.${id}`;
export function saveReceipt(stepId, r) {
  if (!stepId) return;
  try { localStorage.setItem(RECEIPT_KEY(stepId), JSON.stringify({ startedAt: r.startedAt, endedAt: r.endedAt, taps: r.taps | 0 })); } catch { /* storage refused: no receipt line */ }
}
export function readReceipt(stepId) {
  if (!stepId) return null;
  try { return JSON.parse(localStorage.getItem(RECEIPT_KEY(stepId)) || 'null'); } catch { return null; }
}
