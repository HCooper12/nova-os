// THE WATCH'S FIGURES: one looping picture per movement and the muscle it is for.
// tools/wrist/render.mjs draws every row here into watch/NovaWatch/Figures, and the
// server names one per lift. A lift with no honest movement gets none, and the watch
// shows a still body with the right muscle lit instead of somebody doing the wrong lift.

import { patternFor } from './exercise3d.js';

const slug = (s) => String(s).toLowerCase().replace(/[^a-z]+/g, '-');

// movement: the muscles it is drawn for, and where the camera stands.
// ONLY movements that were watched and are right. The lying, sled and overhead ones
// (bench, incline, leg press, leg curl, leg extension, hip thrust, crunch, hanging
// raise, overhead extension, pullover, overhead press, pull-up) are wrong on the figure
// itself as of 29 Dec 2026: arms that hang or cross overhead, a bar below the bench. So is the bent row, whose bar
// leaves the hands at the top. They join when they are fixed there.
// patch: the model's own front and side deltoids are a few stray triangles, so their
// light is placed here: [x, y, half width, half height] on the 900 px picture, where the
// lift starts and where it ends.
export const FIGURES = {
  'calf-raise': { for: ['Calves'], view: 'back' },
  curl: { for: ['Biceps', 'Forearms'], view: 'front' },
  deadlift: { for: ['Glutes'], view: 'side' },
  'face-pull': { for: ['Rear Delts'], view: 'back' },
  'front-squat': { for: ['Quads'], view: 'three-quarter' },
  hinge: { for: ['Hamstrings'], view: 'side' },
  lunge: { for: ['Quads'], view: 'side' },
  'pec-deck': { for: ['Chest'], view: 'front' },
  pulldown: { for: ['Lats'], view: 'side' },
  pushdown: { for: ['Triceps'], view: 'side' },
  'raise-front': { for: ['Front Delts'], view: 'side', patch: [[[548, 205, 21, 38]], [[533, 186, 36, 21]]] },
  'raise-lateral': { for: ['Side Delts'], view: 'front', patch: [[[362, 215, 24, 42], [538, 215, 24, 42]], [[338, 168, 46, 25], [562, 168, 46, 25]]] },
  'reverse-fly': { for: ['Rear Delts'], view: 'back' },
  'reverse-fly-single': { for: ['Rear Delts'], view: 'back' },
  row: { for: ['Lats', 'Upper Back'], view: 'side' },
  shrug: { for: ['Traps'], view: 'back' },
  squat: { for: ['Quads'], view: 'three-quarter' },
};

// a row done leaning over or on a bench is not the standing cable one, and has no figure yet
const LEANING = /\bt[- ]?bar\b|\bchest[- ]supported\b|\blying\b/i;

export const figureId = (pattern, muscle) => `${pattern}_${slug(muscle)}`;

/** The picture for a lift, or null when the figure has no movement that is really this one. */
export function figureFor(name, muscle) {
  const p = patternFor(name);
  if (p === 'row' && LEANING.test(name)) return null;
  return p && FIGURES[p]?.for.includes(muscle) ? figureId(p, muscle) : null;
}
