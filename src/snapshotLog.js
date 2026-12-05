// EVERY SNAPSHOT THE PHONE ASKS FOR, AND WHAT STARTED BESIDE A TURN (5 Dec 2026).
//
// On 4 Dec two spoken turns had slow polls while full /api/snapshot requests
// from the phone's address were on the Mac, and the receipts said no sync ran:
// the turn's `sync` field (src/turnNet.js) is the heaviest story only, it
// exists only for a turn that marked its phase, and it never says WHICH
// refresh it was. The client has exactly two places that ask for a snapshot
// (App.refreshSlices, ?only=, and App.refreshLiveData, whole), and a dozen
// things that reach them. This log sits at those two places and keeps, for
// each request: its trigger, whether it was whole, when it started and how
// long it took. The turn receipt takes the ones that STARTED between the ask
// leaving and the first sound (or, with no sound, the receipt itself).
//
// Numbers and a closed word only (the trigger names below); never a path,
// never his words. server/lib/voiceTurns.js snapFields reads them back.

// What reached the snapshot. 'action' is anything he or a write did (a meal
// logged, a record approved, settings saved): the many small callers that
// say "refresh" without a name of their own. 'other' is never produced here;
// the server maps an unknown word to it.
export const SNAP_TRIGGERS = Object.freeze([
  'boot',       // the app opened
  'resume',     // the page became visible again
  'timer',      // the 5-minute refresh
  'watchdog',   // the dead-stream watchdog reconnecting the event stream
  'online',     // the network came back
  'outbox',     // queued writes were delivered
  'event',      // the live event stream said something changed
  'owed',       // a sync held back during a turn, run when it ended (src/turnPhase.js)
  'fallback',   // a targeted refresh failed and asked for the whole
  'retry',      // the degraded-sync retry
  'action',     // the rest: something he did
  'other',
]);
export const SNAP_MAX = 32;
// the receipt itemises at most this many requests; the count covers them all
export const SNAP_LIST_MAX = 8;

const fin = (v) => typeof v === 'number' && Number.isFinite(v);

export function createSnapshotLog({ now = () => Date.now(), max = SNAP_MAX } = {}) {
  const rows = [];
  return {
    // A request is leaving. Returns the function that says it has finished
    // (answered or failed); calling it twice does nothing.
    begin(trigger, full) {
      const row = { trigger: SNAP_TRIGGERS.includes(trigger) ? trigger : 'other', full: !!full, at: now(), ms: null };
      rows.push(row);
      while (rows.length > max) rows.shift();
      return () => { if (row.ms === null) row.ms = Math.max(0, now() - row.at); };
    },
    // The ones that started in [from, to], oldest first. One still on the
    // wire is read as long as it has run so far and marked open.
    within(from, to) {
      if (!fin(from) || !fin(to)) return [];
      const t = now();
      return rows
        .filter((r) => r.at >= from && r.at <= to)
        .map((r) => ({ trigger: r.trigger, full: r.full, startMs: Math.max(0, Math.round(r.at - from)), ms: Math.round(r.ms === null ? Math.max(0, t - r.at) : r.ms), open: r.ms === null }));
    },
    size: () => rows.length,
  };
}

// The receipt's fields for one turn. Nothing when none ran, so a quiet turn's
// row stays as small as before; `snapN: 0` is said only when the log exists
// and the window was measurable, because "none started" is a finding.
export function snapshotFields(log, from, to) {
  if (!log || !fin(from) || !fin(to)) return {};
  const list = log.within(from, to);
  const out = { snapN: list.length, snapFullN: list.filter((s) => s.full).length };
  if (list.length) {
    out.snapMaxMs = Math.max(...list.map((s) => s.ms));
    out.snapSumMs = list.reduce((n, s) => n + s.ms, 0);
    out.snaps = list.slice(0, SNAP_LIST_MAX).map((s) => ({ trigger: s.trigger, full: s.full, startMs: s.startMs, ms: s.ms, ...(s.open ? { open: true } : {}) }));
  }
  return out;
}
