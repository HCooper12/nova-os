// THE MEAL SLOTS' LETTERS AND COLOURS (12 Oct 2026; moved here 23 Dec so the watch
// wears the same ones as the tiles on Fuel). Deliberately none of the macro
// colours, so a slot's name never reads as a figure. Pure.
import { slotRole } from './mealDay.js';

export const ROTATION_SLOT_DEFS = [
  { key: 'preworkout', label: 'P', name: 'Pre-workout', hue: '199,120,158' },
  { key: 'breakfast', label: '1', name: 'Meal 1', hue: '214,142,74' },
  { key: 'lunch', label: '2', name: 'Meal 2', hue: '90,150,224' },
  { key: 'dinner', label: '3', name: 'Meal 3', hue: '95,105,190' },
];
export const CUSTOM_SLOT_HUE = '199,99,99';

/** A slot's letter, name and colour. A snack and a post-workout wear a hue of their
 *  own (mockup 147); any other meal he adds keeps the shared one. */
export function slotDefFor(key, name = key) {
  const own = ROTATION_SLOT_DEFS.find((s) => s.key === key);
  if (own) return own;
  const post = slotRole(key, name) === 'post', snack = /snack/i.test(name);
  return { key, label: snack ? 'S' : '+', name, hue: post ? '150,120,210' : snack ? '86,178,132' : CUSTOM_SLOT_HUE, custom: true };
}
