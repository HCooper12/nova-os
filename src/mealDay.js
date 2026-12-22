// WHICH MEALS A DAY HOLDS (23 Dec 2026, mockup 147 frame 5). A training day and
// a rest day hold different meals at the same calories: with no workout there is
// no pre-workout, and he may leave a meal out on one kind of day. One rule, read
// by the server's totals (lib/rotation.js), the plan Chef and Coach share
// (lib/onePlan.js) and the tiles on Fuel, so a total can never leave out a meal
// the page still draws, or count one it does not. Pure.

// Pre and post are the workout's; Meals 1 to 3 are the day itself, so an empty
// one is an OPEN meal (he eats something, it is just not planned). The rest are extras.
export function slotRole(key, label = '') {
  const t = `${key} ${label}`.toLowerCase();
  if (/\bpre[\s-]?(work|train)/.test(t)) return 'pre';
  if (/\bpost[\s-]?(work|train)/.test(t)) return 'post';
  if (['breakfast', 'lunch', 'dinner'].includes(key)) return 'meal';
  return 'extra';
}

/** The slots a kind of day leaves out. `kind` null (nobody knows) leaves out nothing. */
export function offSlots(kind, { order = [], labels = {}, shapes = null } = {}) {
  if (kind !== 'training' && kind !== 'rest') return [];
  const saved = shapes?.[kind] || {};
  const skip = new Set(saved.skip || []);
  const keep = new Set(saved.keep || []);
  return order.filter((key) => {
    if (skip.has(key)) return true;
    const role = slotRole(key, labels[key]);
    return kind === 'rest' && (role === 'pre' || role === 'post') && !keep.has(key);
  });
}

/** The dish a slot holds on a kind of day: his choice for that kind, else the one in focus. */
export function dishOn(kind, slot, dishes = [], shapes = null) {
  const own = kind ? shapes?.[kind]?.focus?.[slot] : null;
  return dishes.find((d) => d.id === own) || dishes.find((d) => d.focus) || dishes[0] || null;
}
