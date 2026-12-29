// THE WATCH OPENS WHEN HE BEGINS ON HIS PHONE (29 Dec 2026, his yes: "nova should
// record the apple workout itself"). Only Nova's iPhone app can do it: iOS opens the
// watch app through HealthKit (NovaWatch in ios/App/App/NovaHealthPlugin.swift). In
// the Home Screen page and in any browser this does nothing, and the workout is the
// same workout either way.

const FRESH_MS = 30_000;

/**
 * Did this change begin a workout here, now? A session put back after a reload keeps
 * its old start, an edit of a past one is not a workout, and one begun on the watch
 * has the watch open already. Pure.
 */
export function beganHere(prev, next, { editing = null, now = Date.now() } = {}) {
  if (!next || editing || next.from === 'watch' || !Number.isFinite(next.startedAt)) return false;
  if (prev?.startedAt === next.startedAt) return false;
  const age = now - next.startedAt;
  return age >= 0 && age < FRESH_MS;
}

/** Asks iOS to open Nova on the watch. { opened }, or null where that cannot be asked. */
export async function openWatch(C = typeof window !== 'undefined' ? window.Capacitor : null) {
  const plugin = C?.isNativePlatform?.() ? C.Plugins?.NovaWatch : null;
  if (!plugin) return null;
  try { await plugin.open(); return { opened: true }; } catch (e) { return { opened: false, why: String(e?.message || e) }; }
}
