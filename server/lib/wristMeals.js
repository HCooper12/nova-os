// TODAY'S PLANNED MEALS ON HIS WRIST (23 Dec 2026, mockup 149): the same meals as the
// tiles on Fuel, in the same order and colours, and a tick that is the phone's tick
// (lib/mealTick.js). A meal with no place today (src/mealDay.js) is not sent, and
// a meal of the day with nothing planned in it says so. No model, nothing guessed.

import { loadRecipeData } from './recipes.js';
import { loadRotation } from './rotation.js';
import { tickMeal } from './mealTick.js';
import { scaleEntryOn, getDay } from './foodLog.js';
import { recordDaySnapshot } from './nutritionSnapshot.js';
import { slotDefFor } from '../../src/mealSlots.js';
import { slotRole } from '../../src/mealDay.js';
import { dishTitle, theDish } from '../../src/dishTitle.js';
import { shortDish } from '../../src/shopFood.js';

const OPEN_NAME = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner' };
const FITS = 15; // letters a row on a 45 mm screen has room for

/** "Beef mince boy-kibble" -> "Boy-kibble": the dish in as few words as a wrist needs. */
export function wristDish(name) {
  const t = dishTitle(name);
  if (t.length <= FITS) return t;
  const short = (shortDish(t) || theDish(t)).replace(/^the /i, '');
  return short.length < t.length && !short.includes(' ') ? short[0].toUpperCase() + short.slice(1) : t;
}

const whole = (m) => (m ? { p: Math.round(m.p || 0), c: Math.round(m.c || 0), f: Math.round(m.f || 0), kcal: Math.round(m.kcal || 0) } : null);

/** The rotation as the watch's rows. Pure. `entries` is today's log, for a meal he ate more or less of. */
export function mealRows(rotation, entries = []) {
  const off = new Set(rotation?.today?.off || []);
  const logged = (slot, id) => entries.find((e) => e.source === 'rotation' && e.slot === slot && e.recipeId === id) || null;
  return (rotation?.order || []).flatMap((slot) => {
    if (off.has(slot)) return [];
    const label = rotation.labels?.[slot] || slot, def = slotDefFor(slot, label);
    const base = { slot, letter: def.label, hue: def.hue.split(',').map(Number), label, role: slotRole(slot, label) };
    const dishes = (rotation.options?.[slot] || []).map((d) => ({ id: d.id, title: wristDish(d.name), name: d.name, macros: whole(d.macros), eaten: !!d.eaten, left: d.portionsLeft ?? null }));
    // a slot he added and left empty asks nothing of him; a meal of the day does
    if (!dishes.length) return OPEN_NAME[slot] ? [{ ...base, title: OPEN_NAME[slot], open: true, options: [] }] : [];
    const had = dishes.filter((d) => d.eaten);
    const show = had.length ? had : [dishes.find((d) => d.id === rotation.slots?.[slot]?.id) || dishes[0]];
    return show.map((d) => {
      const e = d.eaten ? logged(slot, d.id) : null;
      return { ...base, ...d, macros: whole(e?.macros) || d.macros, options: dishes.length > 1 ? dishes : [] };
    });
  });
}

/** What Chef's plan has him eat next: after a workout its own meal first, then the day's meals in order. */
export function nextToEat(rows, { afterTraining = false } = {}) {
  const left = (rows || []).filter((m) => !m.open && !m.eaten && m.macros && m.role !== 'pre');
  return (afterTraining && left.find((m) => m.role === 'post')) || left.find((m) => m.role === 'meal') || left[0] || null;
}

export async function wristMeals(vaultPath) {
  const { recipes } = await loadRecipeData(vaultPath);
  const [rotation, day] = await Promise.all([loadRotation(vaultPath, recipes), getDay()]);
  return mealRows(rotation, day.entries || []);
}

/** Eaten, or taken back; `times` when he had more or less than a serve of it. */
export async function eatOnWrist(vaultPath, { slot, recipeId, eaten = true, times = 1 }) {
  const { recipes } = await loadRecipeData(vaultPath);
  const { day } = await tickMeal(vaultPath, recipes, { slot, recipeId, eaten, strict: true });
  if (eaten && times !== 1 && day) {
    const e = day.entries.find((x) => x.source === 'rotation' && x.slot === slot && x.recipeId === recipeId);
    if (e) { await scaleEntryOn(day.date, e.id, { factor: times }); recordDaySnapshot(vaultPath, day.date).catch(() => {}); }
  }
  const { buildWidgetToday } = await import('./widgetToday.js');
  const [meals, t] = await Promise.all([wristMeals(vaultPath), buildWidgetToday(vaultPath)]);
  return { meals, protein: t.protein, kcal: t.kcal };
}
