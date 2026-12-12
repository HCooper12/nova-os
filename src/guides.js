// THE FEATURE GUIDES (his yes, 12 Dec 2026, from the Arrow study): a new
// card says what it is the first time it appears, and never again once he
// taps Got it. Kept as one list under a novaos.* key, so the iPhone app's
// durable copy (src/durable.js) keeps it through a storage wipe.
export const GUIDES_KEY = 'novaos.guidesSeen';

export function readGuidesSeen() {
  try {
    if (typeof localStorage === 'undefined') return [];
    const v = JSON.parse(localStorage.getItem(GUIDES_KEY) || '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch { return []; }
}

export function markGuideSeen(key, seen = readGuidesSeen()) {
  const next = seen.includes(key) ? seen : [...seen, key];
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(GUIDES_KEY, JSON.stringify(next)); } catch { /* storage blocked: seen for this session only */ }
  return next;
}
