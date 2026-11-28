// RECENT, ON THE PHONE (mockup 127). GET /api/recipes/recent answers with
// the recipes added in the last 30 days and the reels that did not land;
// this groups both into one feed by HIS local day, newest first, so a reel
// that failed sits beside the ones that worked, with its reason and one action.
// Pure: the page renders what this returns.

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function shiftISO(iso, days) {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return t.toISOString().slice(0, 10);
}

/** "Today" / "Yesterday" / "Wed 26 Nov" for a local YYYY-MM-DD. */
export function dayLabel(iso, todayISO) {
  if (iso === todayISO) return 'Today';
  if (iso === shiftISO(todayISO, -1)) return 'Yesterday';
  const [y, m, d] = iso.split('-').map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${WD[wd]} ${d} ${MO[m - 1]}`;
}

const VIA = (via) => {
  if (!via) return { reel: false, text: null };
  if (via.kind === 'reel') return { reel: true, text: via.label ? `Reel · ${via.label}` : 'From a reel' };
  if (via.kind === 'photos') return { reel: false, text: 'From your photos' };
  if (via.kind === 'you') return { reel: false, text: 'You added it' };
  return { reel: false, text: null };
};

/**
 * @param recent   the server's answer
 * @param byId     recipe id → the list row (photo, macros, open, tag)
 * @param justAdded { id } of the recipe saved in this session, or null
 */
export function recentFeed(recent, byId, justAdded, todayISO) {
  if (!recent) return null;
  const days = new Map();
  const day = (iso) => {
    if (!days.has(iso)) days.set(iso, { key: iso, label: dayLabel(iso, todayISO), added: 0, missed: 0, rows: [] });
    return days.get(iso);
  };
  for (const a of recent.added || []) {
    const row = byId.get(a.id);
    if (!row) continue; // removed since; nothing to open
    const g = day(a.addedOn);
    const v = VIA(a.via);
    g.added++;
    g.rows.push({ kind: 'added', key: `a-${a.id}`, row, via: v.text || row.tag || '', reel: v.reel, isNew: !!justAdded && justAdded.id === a.id });
  }
  for (const n of recent.notAdded || []) {
    const g = day(n.on);
    g.missed++;
    g.rows.push({ kind: 'miss', key: `n-${n.id}`, title: n.title, reason: n.reason, action: n.action || null });
  }
  // the one just saved leads its day, whatever order the server sent
  const groups = [...days.values()].sort((x, y) => (x.key < y.key ? 1 : -1));
  for (const g of groups) {
    g.rows.sort((a, b) => (b.isNew ? 1 : 0) - (a.isNew ? 1 : 0));
    const parts = [];
    if (g.added) parts.push(`${g.added} added`);
    if (g.missed) parts.push(`${g.missed} not added`);
    g.meta = g.label === 'Today' && g.rows.some((r) => r.isNew) && g.rows.length === 1 ? '' : parts.join(' · ');
  }
  const c = recent.counts || {};
  return {
    summary: { added: c.added ?? (recent.added || []).length, notAdded: c.notAdded ?? (recent.notAdded || []).length, waiting: c.waiting ?? 0 },
    groups,
    olderCount: recent.olderCount || 0,
    days: recent.days || 30,
  };
}

/** The action pill's words. */
export function actionWord(action) {
  if (!action) return null;
  return action.kind === 'open' ? 'Open it' : action.kind === 'retry' ? 'Try again' : 'Add it';
}
