// THE FIGURE'S REGIONS, shared (13 Dec 2026): the flat body Nova draws beside
// an exercise (src/BodyMap.jsx) and the week's body map on Train
// (src/BodyWeek.jsx, mockup 137) are one figure, so they read their shapes
// from here. Moved verbatim from BodyMap.jsx.
//
// Region ids are the vocabulary in server/lib/muscles.js; src/muscleHue.js
// ANATOMY_GROUP maps each to its muscle group.

// Mirrored pairs are declared once, on the LEFT of the figure, and reflected
// about x=50. Hand-writing both sides is how a diagram ends up subtly
// lopsided, and nobody can see which half is wrong.
export const mirror = (shapes) => shapes.map((s) => ({ ...s, mx: true }));

// Each region: the shapes that make it up, per view.
export const FRONT = {
  chest: [
    { d: 'M30 46 Q40 43 48 47 L48 66 Q38 69 31 62 Z' },
    { d: 'M70 46 Q60 43 52 47 L52 66 Q62 69 69 62 Z' },
  ],
  'front-delts': mirror([{ d: 'M33 42 Q26 44 24 54 Q30 57 34 49 Z', limb: 'arm' }]),
  'side-delts': mirror([{ d: 'M25 46 Q20 51 21 62 Q27 62 27 54 Z', limb: 'arm' }]),
  abs: [{ d: 'M42 68 L58 68 L57 106 Q50 110 43 106 Z' }],
  obliques: mirror([{ d: 'M35 72 Q41 71 41 76 L41 102 Q36 100 34 92 Z' }]),
  biceps: mirror([{ d: 'M22 58 Q28 57 28 65 L27 83 Q22 85 20 74 Z', limb: 'arm' }]),
  forearms: mirror([{ d: 'M19 89 Q24 89 24 97 L23 116 Q18 117 17 103 Z', limb: 'arm' }]),
  quads: mirror([{ d: 'M37 118 Q46 116 48 124 L46 166 Q39 167 36 156 Z', limb: 'leg' }]),
  adductors: mirror([{ d: 'M44 120 Q49 119 49 126 L48 150 Q44 149 43 138 Z', limb: 'leg' }]),
};

export const BACK = {
  traps: [{ d: 'M38 42 Q50 38 62 42 L58 62 Q50 66 42 62 Z' }],
  'side-delts': mirror([{ d: 'M25 46 Q20 51 21 62 Q27 62 27 54 Z', limb: 'arm' }]),
  'rear-delts': mirror([{ d: 'M33 42 Q26 44 24 54 Q30 57 34 49 Z', limb: 'arm' }]),
  rhomboids: [{ d: 'M41 58 L59 58 L57 76 L43 76 Z' }],
  lats: mirror([{ d: 'M29 62 Q40 60 42 70 L42 96 Q33 94 28 80 Z' }]),
  'lower-back': [{ d: 'M41 92 L59 92 L57 112 Q50 115 43 112 Z' }],
  triceps: mirror([{ d: 'M22 57 Q28 56 28 65 L27 84 Q22 86 20 74 Z', limb: 'arm' }]),
  forearms: mirror([{ d: 'M19 89 Q24 89 24 97 L23 116 Q18 117 17 103 Z', limb: 'arm' }]),
  glutes: mirror([{ d: 'M36 114 Q47 112 49 122 Q48 134 38 134 Q34 126 36 114 Z' }]),
  hamstrings: mirror([{ d: 'M37 137 Q46 135 48 143 L46 172 Q39 173 36 162 Z', limb: 'leg' }]),
  calves: mirror([{ d: 'M36 176 Q44 175 45 184 L43 204 Q37 205 35 194 Z', limb: 'leg' }]),
};

// The silhouette everything sits on, drawn faintly so the lit regions read as
// the figure rather than as shapes floating in space.
//
// Composed of SEPARATE limbs rather than one outline path. The first version
// was a single path and the arms fused into the torso and the legs into each
// other, so a lit bicep looked like a lit ribcage — the diagram has one job
// and that broke it. Gaps between the parts are what make the shape read.
export const SILHOUETTE = [
  { part: 'torso', d: 'M50 7 a11.5 11.5 0 1 1 -0.01 0 Z' },                    // head
  { part: 'torso', d: 'M45 30 h10 v9 h-10 Z' },                                // neck
  { part: 'torso', d: 'M50 38 q14 1 19 10 l3 20 q1 22 -3 42 q-19 5 -38 0 q-4 -20 -3 -42 l3 -20 q5 -9 19 -10 Z' },
  { part: 'armL', d: 'M28 50 q-6 4 -7 13 l-3 22 q-1 8 1 15 l1 20 q0 6 3 9 l6 -1 q1 -5 -1 -10 l-2 -19 q-1 -7 1 -14 l4 -21 q1 -8 -3 -14 Z' },
  { part: 'armR', d: 'M72 50 q6 4 7 13 l3 22 q1 8 -1 15 l-1 20 q0 6 -3 9 l-6 -1 q-1 -5 1 -10 l2 -19 q1 -7 -1 -14 l-4 -21 q-1 -8 3 -14 Z' },
  { part: 'legL', d: 'M41 111 q7 2 8 12 l-1 32 q0 8 -2 16 l-2 30 q-1 8 0 14 l-8 1 q-2 -7 -1 -15 l2 -30 q1 -9 0 -17 l-3 -30 q-1 -9 7 -13 Z' },
  { part: 'legR', d: 'M59 111 q-7 2 -8 12 l1 32 q0 8 2 16 l2 30 q1 8 0 14 l8 1 q2 -7 1 -15 l-2 -30 q-1 -9 0 -17 l3 -30 q1 -9 -7 -13 Z' },
];

