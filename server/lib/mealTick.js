// A PLANNED MEAL, EATEN (moved out of routes/recipes.js 23 Dec 2026 so a tick on the
// watch is the phone's tick): the rotation remembers it, the day's log holds it,
// a counted dish loses a portion, and the day's snapshot follows.
import { setOptionEaten } from './rotation.js';
import { setRotationEntry } from './foodLog.js';
import { recordDaySnapshot } from './nutritionSnapshot.js';

export async function tickMeal(vaultPath, recipes, { slot, recipeId, eaten, strict = false }) {
  const rotation = await setOptionEaten(vaultPath, recipes, slot, recipeId, !!eaten);
  const dish = (rotation.options?.[slot] || []).find((d) => d.id === recipeId) || null;
  let day = null;
  if (dish) {
    const write = setRotationEntry({ slot, name: dish.name, macros: dish.macros, recipeId: dish.id, consumed: !!eaten, batch: dish.batch || null });
    day = strict ? await write : await write.catch(() => null);
  }
  const { localDateISO } = await import('./localDate.js');
  recordDaySnapshot(vaultPath, day?.date || localDateISO(new Date())).catch(() => {});
  return { rotation, dish, day };
}
