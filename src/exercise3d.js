// HOW EACH LIFT ACTUALLY MOVES — joint angles, not CSS transforms.
//
// The old data (`exerciseMotion.js`) described movement as 2D transform
// strings for the flat figure: a squat was `scaleY(0.86)` on the legs, so the
// 3D figure SHRANK its legs instead of flexing hips and knees. Hayden's
// verdict, 8 Sep 2026: "most of the exercises... completely wrong with how the
// movement is actually meant to be carried out". He was right.
//
// This file states each pattern the way a biomechanist would: the angle every
// joint passes through, in degrees, from the start of the rep to the end.
// Ranges are the ones a competent lifter actually uses — squat depth is hip
// crease below knee (~100° hip, ~120° knee), a strict curl is ~145° of elbow
// flexion, a bench press touches at ~75° of shoulder horizontal adduction.
// They are stated once, per PATTERN, because 135 lifts share about twenty
// shapes; a per-exercise override exists for the lifts whose shape genuinely
// differs (incline vs flat, sumo vs conventional).
//
// Sign convention, in the model's own frame:
//   flexion of a limb that swings FORWARD is positive about X
//   abduction away from the midline is positive about Z (mirrored per side)
//   rotation about the limb's own long axis is Y
// The renderer maps these to bone-local rotations once, in one place.

export const JOINTS = ['spine', 'chest', 'neck', 'shoulder', 'elbow', 'hip', 'knee', 'ankle'];

// THE REAR-DELT SWEEP, shared by the two- and one-arm reverse fly. Solved on
// the rig, 19 Dec 2026: the grip held at shoulder height (within 1 cm) on
// an arc of the arm's length about the shoulder, at 0, 30, 60 and 90
// degrees of horizontal abduction, the elbow soft at 12 and the knuckles
// within 20 degrees of vertical for the vertical handle. The roll climbs at
// the end because this rig's flexion-then-abduction turns the arm about
// itself on the way to a T, and without it the handle lay flat at the finish.
const REAR_DELT_START = { shoulder: 100.5, shoulderAbduct: -0.5, shoulderRoll: -3, elbow: 12 };
const REAR_DELT_VIA = [
  { u: 1 / 3, shoulder: 84, shoulderAbduct: 36.5, shoulderRoll: -2, elbow: 12 },
  { u: 2 / 3, shoulder: 57.5, shoulderAbduct: 71, shoulderRoll: 12, elbow: 12 },
];
const REAR_DELT_END = { shoulder: -21.5, shoulderAbduct: 80.5, shoulderRoll: 77, elbow: 12 };
// the braced arm of the single-arm one: the right, held where the rep starts
const REAR_DELT_BRACE = { shoulder_R: 100.5, shoulderAbduct_R: -0.5, shoulderRoll_R: -3, elbow_R: 12 };

// Every pattern: the pose at the START of the rep and at the END (the working
// position). The renderer eases between them, so one entry is a whole rep.
export const PATTERNS = {
  squat: {
    label: 'Squat — hip and knee flexion under load',
    equipment: 'barbell-back',
    cue: 'Hip crease below the knee, bar over midfoot, chest up.',
    start: { hip: 0, knee: 0, ankle: 0, spine: 5, shoulder: 15, elbow: 95 },
    end: { hip: -100, knee: 120, ankle: 25, spine: 22, shoulder: 15, elbow: 95 },
  },
  'front-squat': {
    label: 'Front squat — the same descent, a more upright torso',
    equipment: 'barbell-front',
    cue: 'Elbows high, torso vertical, the bar rides the front delts.',
    start: { hip: 0, knee: 0, ankle: 0, spine: 2, shoulder: 85, elbow: 130 },
    end: { hip: -105, knee: 125, ankle: 28, spine: 10, shoulder: 85, elbow: 130 },
  },
  hinge: {
    label: 'Hip hinge — the hips travel back, the spine holds',
    equipment: 'barbell-hands',
    cue: 'Push the hips back, soft knees, bar against the legs.',
    start: { hip: 0, knee: 5, ankle: 0, spine: 3, shoulder: 0, elbow: 5 },
    end: { hip: -95, knee: 20, ankle: 5, spine: 8, shoulder: 0, elbow: 5 },
  },
  deadlift: {
    label: 'Deadlift — hips and knees extend together from the floor',
    equipment: 'barbell-floor',
    cue: 'Hips set, lats tight, the bar leaves the floor over midfoot.',
    // Set against Zac Perna's side-view demo rather than against my own idea
    // of it: a deadlift SETUP is a hinge with the hips high, not a squat with
    // a bar in front. 118 degrees of knee put his hips at 0.58 — squat depth —
    // where the reference has them well above the knees with the trunk pitched
    // around fifty. Knee down, hip flexion up; the hands stay at the bar
    // because the trunk carries them there instead of the depth.
    start: { hip: -131, knee: 99, ankle: 18, spine: -18, shoulder: -4, elbow: 3 },
    end: { hip: 0, knee: 0, ankle: 0, spine: 2, shoulder: 0, elbow: 3 },
  },
  'press-horizontal': {
    label: 'Horizontal press — the elbow drives the load away from the chest',
    stance: 'supine',
    equipment: 'bench-flat',
    lying: true,
    cue: 'Shoulder blades set, bar to the sternum, elbows ~60° from the torso.',
    // At the BOTTOM the upper arm is out to the side and roughly horizontal,
    // with the forearm vertical under the bar — that is what a bench press
    // looks like. Written with the arm nearly overhead and the elbow folded,
    // it read as an overhead triceps extension, which is what it was.
    // Bar to the CHEST, checked against side-view footage: the reference
    // touches the sternum and the elbows drop below the line of the torso.
    // At 94 degrees of elbow the bar stopped 10 cm short — wrist 0.800 against
    // a chest surface at 0.617 — which is a press that never finishes its
    // eccentric, the half of the rep the chest is actually built in.
    start: { shoulder: 52, shoulderAbduct: 68, elbow: 122, hip: -8, knee: 76, ankle: 0 },
    end: { shoulder: 90, shoulderAbduct: 14, elbow: 4, hip: -8, knee: 76, ankle: 0 },
  },
  'press-incline': {
    label: 'Incline press — the same press on a 30° bench',
    stance: 'incline30',
    equipment: 'bench-incline',
    lying: true,
    cue: 'Bench at 30°, bar to the upper chest just below the collarbone.',
    start: { shoulder: 56, shoulderAbduct: 58, elbow: 92, hip: -14, knee: 74, ankle: 0 },
    end: { shoulder: 88, shoulderAbduct: 16, elbow: 4, hip: -14, knee: 74, ankle: 0 },
  },
  'press-overhead': {
    label: 'Overhead press — shoulder flexion to lockout',
    equipment: 'barbell-hands',
    cue: 'Bar from the front delts to over the midfoot; head moves back, then through.',
    start: { shoulder: 10, elbow: 130, spine: 4 },
    end: { shoulder: 170, elbow: 5, spine: 0 },
  },
  pulldown: {
    stance: 'seated',
    label: 'Vertical pull — the elbow drives down and back',
    equipment: 'lat-pulldown',
    cue: 'Chest up, drive the elbows to the ribs, no swing.',
    start: { shoulder: 155, elbow: 10, spine: 4, hip: -88, knee: 82, ankle: 0 },
    end: { shoulder: 35, elbow: 105, spine: 10, hip: -88, knee: 82, ankle: 0 },
  },
  'pull-up': {
    label: 'Pull-up — the body rises to the bar',
    stance: 'hanging',
    equipment: 'pullup-bar',
    hanging: true,
    cue: 'Full hang to chin over the bar, ribs down.',
    // A PULL-UP IS NOT A VERTICAL SLIDE. Checked against TylerPath's side-on
    // demo: the chest travels toward the bar, so the trunk leans BACK through
    // the pull and the knees fold behind — mine stayed bolt upright at 0.8
    // degrees from top to bottom, which is a man being winched.
    start: { shoulder: 170, elbow: 5, hip: 4, knee: 26, spine: 2 },
    end: { shoulder: 42, elbow: 142, hip: -6, knee: 48, spine: 18 },
  },
  row: {
    label: 'Horizontal pull — the elbow drives past the ribs',
    equipment: 'cable-mid',
    cue: 'Torso still, pull to the navel, shoulder blades finish the rep.',
    start: { shoulder: 45, elbow: 15, spine: 6 },
    end: { shoulder: -25, elbow: 115, spine: 3 },
  },
  'row-bent': {
    label: 'Bent-over row — hinged, the pull is to the lower ribs',
    equipment: 'barbell-hands',
    cue: 'Hinged ~60°, back flat, the bar comes to the navel.',
    start: { hip: -70, knee: 20, spine: 6, shoulder: 60, elbow: 10 },
    end: { hip: -70, knee: 20, spine: 6, shoulder: 10, elbow: 110 },
  },
  curl: {
    label: 'Elbow flexion',
    equipment: 'dumbbells',
    cue: 'Elbows pinned to the ribs; the forearm is the only thing that moves.',
    start: { elbow: 5, shoulder: 0 },
    end: { elbow: 145, shoulder: 8 },
  },
  pushdown: {
    label: 'Elbow extension',
    equipment: 'cable-high',
    cue: 'Upper arm still, elbows locked to the sides.',
    start: { elbow: 100, shoulder: -5 },
    end: { elbow: 5, shoulder: -5 },
  },
  'overhead-extension': {
    label: 'Overhead elbow extension',
    equipment: 'dumbbell-single',
    cue: 'Upper arms vertical beside the ears, only the elbow moves.',
    start: { shoulder: 165, elbow: 130 },
    end: { shoulder: 165, elbow: 10 },
  },
  // TWO PULLOVERS, both stood still until 19 Dec 2026 (no rule matched, and a
  // lift with no pattern is drawn as a hold). His PJR pullover stood beside a
  // Kelso shrug that moved. Lying on a flat bench, one dumbbell cupped in
  // both hands, upper arms close: the two differ only at the elbow.
  //
  // PJR (exerciseCues: "Cup one dumbbell over your upper chest, ribs down.
  // Lower it behind your head into a deep triceps stretch, then drive the
  // upper arms back as the elbows straighten"): the shoulder AND the elbow
  // travel, together. It starts at the top, so the descent comes first.
  // Both lifts hold ONE dumbbell in two hands, so the arms come IN across
  // the midline: measured on the rig, +12 of abduction put the hands 78 cm
  // apart at the top (a wide V, shoulders 28 cm). These keep the hands 13 to
  // 23 cm apart and the elbows about shoulder width through the whole rep;
  // the PJR's bottom needs a little external rotation, or the elbows close
  // to 7 cm as they fold and the forearms splay.
  'pullover-triceps': {
    label: 'PJR pullover: a pullover and an elbow extension in one',
    stance: 'supine',
    equipment: 'bench-flat-db-single',
    lying: true,
    cue: 'Ribs down; the upper arms go back as the elbows bend, and return as they straighten.',
    start: { shoulder: 70, shoulderAbduct: -24, elbow: 16, hip: -8, knee: 76, ankle: 0 },
    end: { shoulder: 180, shoulderAbduct: -10, shoulderRotate: 35, elbow: 150, hip: -8, knee: 76, ankle: 0 },
  },
  // The straight-arm pullover ("Elbows soft and fixed. Lower the bell behind
  // your head until the lats and chest stretch, then pull it back over the
  // chest, not the face"): all of it at the shoulder. Overhead, the arms
  // open a little again or the elbows cross (2 cm at -22); hands 4 to 20 cm.
  pullover: {
    label: 'Pullover: shoulder flexion with the elbows soft and fixed',
    stance: 'supine',
    equipment: 'bench-flat-db-single',
    lying: true,
    cue: 'Elbows soft and fixed; finish over the chest, not the face.',
    start: { shoulder: 84, shoulderAbduct: -24, elbow: 22, hip: -8, knee: 76, ankle: 0 },
    end: { shoulder: 175, shoulderAbduct: 26, elbow: 26, hip: -8, knee: 76, ankle: 0 },
  },
  fly: {
    label: 'Shoulder horizontal adduction',
    stance: 'supine',
    // on a BENCH, not the floor — with 'dumbbells' the renderer had nothing to
    // lay him on and put him on the ground with his knees up
    equipment: 'bench-flat-db',
    lying: true,
    cue: 'A soft, fixed elbow angle; the arc is at the shoulder.',
    start: { shoulder: 88, shoulderAbduct: 82, elbow: 24, hip: -8, knee: 76, ankle: 0 },
    end: { shoulder: 90, shoulderAbduct: 10, elbow: 18, hip: -8, knee: 76, ankle: 0 },
  },
  'raise-lateral': {
    label: 'Shoulder abduction',
    equipment: 'dumbbells',
    cue: 'Lead with the elbow to shoulder height; no shrug at the top.',
    start: { shoulderAbduct: 8, elbow: 12 },
    end: { shoulderAbduct: 88, elbow: 12 },
  },
  'raise-front': {
    label: 'Shoulder flexion',
    equipment: 'dumbbells',
    cue: 'Straight arm to eye level, ribs down.',
    start: { shoulder: 5, elbow: 8 },
    end: { shoulder: 95, elbow: 8 },
  },
  shrug: {
    label: 'Scapular elevation',
    equipment: 'dumbbells',
    cue: 'Straight up, no roll; the arms are hooks.',
    start: { shoulderShrug: 0, elbow: 5 },
    end: { shoulderShrug: 1, elbow: 5 },
  },
  'leg-curl': {
    label: 'Knee flexion',
    stance: 'prone',
    equipment: 'machine-legcurl',
    prone: true,
    cue: 'Hips down, heels to the glutes.',
    start: { knee: 5, hip: 0 },
    end: { knee: 110, hip: 0 },
  },
  'leg-extension': {
    label: 'Knee extension',
    stance: 'seated',
    equipment: 'machine-legext',
    seated: true,
    cue: 'Sit tall, extend to straight without slamming the joint.',
    start: { knee: 95, hip: -85 },
    end: { knee: 5, hip: -85 },
  },
  'leg-press': {
    label: 'Leg press — hip and knee flexion on a sled',
    stance: 'seated-back',
    equipment: 'machine-legpress',
    seated: true,
    cue: 'Knees track the toes; stop before the lower back rounds.',
    start: { knee: 20, hip: -75 },
    end: { knee: 100, hip: -115 },
  },
  lunge: {
    label: 'Split squat — one leg forward, one behind',
    equipment: 'dumbbells',
    split: true,
    cue: 'Front shin vertical, back knee under the hip.',
    start: { hip: 0, knee: 5, hipBack: 0, kneeBack: 5, spine: 4 },
    end: { hip: -85, knee: 95, hipBack: 15, kneeBack: 105, spine: 6 },
  },
  'hip-thrust': {
    label: 'Hip extension against a bench',
    stance: 'thrust',
    equipment: 'bench-thrust',
    cue: 'Ribs down, chin tucked, finish with the glutes not the back.',
    start: { hipTilt: -38, hip: -34, knee: 88, spine: 2 },
    end: { hipTilt: 4, hip: 2, knee: 88, spine: 2 },
  },
  'calf-raise': {
    label: 'Ankle plantarflexion',
    equipment: 'none',
    cue: 'Full stretch at the bottom, pause at the top.',
    start: { ankle: 0, knee: 2 },
    end: { ankle: -34, knee: 2 },
  },
  crunch: {
    label: 'Spinal flexion',
    stance: 'supine',
    equipment: 'none',
    lying: true,
    cue: 'Ribs toward the hips; the neck does not lead.',
    start: { spine: 0, chest: 0, hip: -85, knee: 85 },
    end: { spine: 28, chest: 18, hip: -85, knee: 85 },
  },
  'hanging-knee-raise': {
    label: 'Hip flexion from a hang',
    stance: 'hanging',
    equipment: 'pullup-bar',
    hanging: true,
    cue: 'Curl the pelvis; do not just swing the legs.',
    start: { hip: 0, knee: 15, shoulder: 170, elbow: 5, spine: 0 },
    end: { hip: -95, knee: 90, shoulder: 170, elbow: 5, spine: 15 },
  },
  // FOUR OF HIS LIFTS stood still until 19 Dec 2026: no rule matched them,
  // and a lift with no pattern is drawn as a hold. Every angle below was
  // SOLVED on the rig rather than guessed (the elbow and the grip placed
  // against targets measured from his own head and shoulders), because on
  // this rig `shoulder: 90` does not put an arm level: the scapula's share
  // of the elevation leaves it 17 degrees low (measured 19 Dec).
  //
  // Seated hip adduction. Hips and knees at about ninety, the pads on the
  // inside of the knees; only the thighs move, from wide to together, about
  // a vertical axis through each hip, which is where the machine's arms
  // pivot. The hands hold the handles beside the seat. It starts open, so
  // the squeeze comes first. It closes to where the two knee pads meet
  // (1 cm apart, measured), not to thighs touching: on the machine the pads
  // are between the knees, so the knees stop about a pad's width apart.
  'hip-adduction': {
    label: 'Hip adduction: the thighs squeeze together from wide',
    stance: 'seated',
    equipment: 'machine-adductor',
    seated: true,
    cue: 'Sit tall against the pad; squeeze the knees together, then let them back out under control.',
    // the hands hold the side handles: closed, thumbs up
    gripStyle: 'full', grip: 0.9, forearmTwist: -14,
    start: { hip: -88, knee: 90, ankle: 0, hipAbduct: 34, shoulder: 4, shoulderAbduct: 22, elbow: 20 },
    end: { hip: -88, knee: 90, ankle: 0, hipAbduct: 3, shoulder: 4, shoulderAbduct: 22, elbow: 20 },
  },
  // Standing, a rope at face height in front of him. The elbows lead, back
  // and out, and stay level with his shoulders the whole way (3 to 7 cm
  // under the joint, measured), with the forearms pointing in at the rope.
  // The path has two waypoints because eased straight from start to finish
  // the elbows dropped toward his ribs, which is a row.
  // It finishes with the elbows straight out to his sides and the hands at
  // eye height, just in front of his face and outside it. On this rig the
  // forearm and grip are 39 cm, so with the elbows at shoulder height a
  // ninety-degree bend stands the hands level with the crown of his head (it
  // did, and from the side it read as a pull-apart over the head). Bringing
  // the hands down beside the face takes the deeper bend used here.
  'face-pull': {
    label: 'Face pull: the elbows drive back high and wide, the rope comes to the face',
    equipment: 'cable-face-rope',
    cue: 'Pull the rope to your face, elbows high and wide; finish with the hands beside your head.',
    start: { shoulder: 104, shoulderAbduct: -6, shoulderRoll: 0, elbow: 8 },
    via: [
      { u: 0.33, shoulder: 87.5, shoulderAbduct: 32.5, shoulderRoll: -60.5, elbow: 56 },
      { u: 0.66, shoulder: 69, shoulderAbduct: 68, shoulderRoll: -66.5, elbow: 107 },
    ],
    end: { shoulder: -21, shoulderAbduct: 85, shoulderRoll: -8, elbow: 140 },
  },
  // Seated FACING the machine, chest on the pad: the arms sweep back from in
  // front to a T, level with the shoulders the whole way. A fly run
  // backwards, so it must never borrow the fly (see RULES). Vertical
  // handles: the palms face each other at the start and forward at the T,
  // and the elbows stay soft and fixed.
  'reverse-fly': {
    label: 'Reverse fly: the arms sweep back level to a T',
    stance: 'seated',
    equipment: 'machine-pecdeck',
    seated: true,
    cue: 'Chest on the pad, elbows soft; sweep back at shoulder height until the arms are in line with the shoulders.',
    gripStyle: 'full', grip: 0.95, forearmTwist: -14,
    start: { ...REAR_DELT_START, hip: -88, knee: 88, ankle: 0 },
    via: REAR_DELT_VIA,
    end: { ...REAR_DELT_END, hip: -88, knee: 88, ankle: 0 },
  },
  // The same, ONE arm: the left sweeps (the side the camera sees) while the
  // right holds its own handle where the rep starts, which is how he braces.
  'reverse-fly-single': {
    label: 'Single-arm reverse fly: one arm sweeps back, the other holds its handle',
    stance: 'seated',
    equipment: 'machine-pecdeck',
    seated: true,
    cue: 'Chest on the pad, the free hand holding the other handle; sweep one arm back level to the shoulder.',
    gripStyle: 'full', grip: 0.95, forearmTwist: -14,
    start: { ...REAR_DELT_START, ...REAR_DELT_BRACE, hip: -88, knee: 88, ankle: 0 },
    via: REAR_DELT_VIA,
    end: { ...REAR_DELT_END, ...REAR_DELT_BRACE, hip: -88, knee: 88, ankle: 0 },
  },
  // THE PEC DECK FLY, his "Pec Deck Machine": the reverse fly's arc run the
  // other way, on the same machine turned round (gym3d.pecDeck, facing
  // 'out'): sitting tall, his back to the pad, the arms start out in a T and
  // sweep in at shoulder height until the handles meet in front of his
  // sternum. Never the `fly`, which lies him on a bench with dumbbells.
  // Solved on the rig, 20 Dec 2026. The open end and three waypoints are the
  // rear-delt sweep's own poses (90, 65, 37 and 8 degrees from straight
  // ahead); eased straight between those, the grip sank 5 cm between the T
  // and 65, so three more were solved between them (79, 51 and 22), each
  // with the grip at the same height and the vertical handle still upright.
  // Measured over 24 phases the grip stays within 2.4 cm of one height. The
  // squeeze was solved for the grip 5 cm off his midline, 6 degrees past
  // straight ahead: the fists stop 2.8 cm apart (skin to skin) and never
  // cross. Each waypoint sits at the share of the sweep it has covered, so
  // the arms travel at an even speed.
  'pec-deck': {
    label: 'Pec deck fly: the arms sweep in level from a T until the handles meet',
    stance: 'seated',
    equipment: 'machine-pecdeck-fly',
    seated: true,
    cue: 'Back to the pad, chest up, elbows soft; squeeze the handles together in front of your chest, then let them back out under control.',
    gripStyle: 'full', grip: 0.95, forearmTwist: -14,
    start: { ...REAR_DELT_END, hip: -88, knee: 88, ankle: 0 },
    // (the rear-delt poses' own `u` replaced: that sweep spaces them by thirds)
    via: [
      { shoulder: 18.5, shoulderAbduct: 80, shoulderRoll: 44.5, elbow: 12, u: 0.122 },
      { ...REAR_DELT_VIA[1], u: 0.264 },
      { shoulder: 75, shoulderAbduct: 53.5, shoulderRoll: 4.5, elbow: 12, u: 0.412 },
      { ...REAR_DELT_VIA[0], u: 0.558 },
      { shoulder: 93, shoulderAbduct: 17.5, shoulderRoll: -1, elbow: 12, u: 0.706 },
      { ...REAR_DELT_START, u: 0.851 },
    ],
    end: { shoulder: 111.5, shoulderAbduct: -24, shoulderRoll: 14, elbow: 12, hip: -88, knee: 88, ankle: 0 },
  },
};

// Which pattern a lift uses. FIRST match wins, so the specific rules come
// before the general — "incline bench press" must be tested before "press".
const RULES = [
  // Holds and stretches do not move, the same first rule as the flat
  // figure's (src/exerciseMotion.js). Until 13 Dec 2026 his Plank and Side
  // Plank did crunches here and a lunge stretch lunged.
  [/\b(plank|dead hang|carry|hold|wall sit|pinch|stretch)\b/i, null],
  [/\bfront squat\b/i, 'front-squat'],
  [/\bhack squat\b|\bleg press\b/i, 'leg-press'],
  [/\bsplit squat\b|\blunge\b|\bstep[- ]?up\b/i, 'lunge'],
  [/\bsquat\b/i, 'squat'],
  [/\bhip thrust\b|\bglute bridge\b/i, 'hip-thrust'],
  [/\bromanian\b|\brdl\b|\bstiff[- ]?leg|\bgood morning\b|\bhyperextension\b/i, 'hinge'],
  [/\bdeadlift\b/i, 'deadlift'],
  [/\bleg curls?\b|\bhamstring curls?\b/i, 'leg-curl'],
  [/\bleg extension\b/i, 'leg-extension'],
  // the adductor, not the abductor: they are opposite lifts
  [/\badductor\b/i, 'hip-adduction'],
  [/\bcalf\b|\bcalve\b/i, 'calf-raise'],
  [/\bpull[- ]?up\b|\bchin[- ]?up\b/i, 'pull-up'],
  [/\bknee raise\b|\bleg raise\b|\bhanging\b/i, 'hanging-knee-raise'],
  [/\bface ?pulls?\b/i, 'face-pull'],
  [/\bpulldown\b|\bpull[- ]?down\b/i, 'pulldown'],
  [/\bbent[- ]?over row\b|\bbarbell row\b|\bpendlay\b/i, 'row-bent'],
  [/\brow\b/i, 'row'],
  [/\bincline\b[^\n]*\b(press|bench)\b|\bbench\b[^\n]*\bincline\b/i, 'press-incline'],
  [/\b(bench|chest) press\b|\bfloor press\b|\bpush[- ]?up\b|\bdip\b/i, 'press-horizontal'],
  [/\boverhead press\b|\bshoulder press\b|\bmilitary\b|\bpush press\b|\barnold\b/i, 'press-overhead'],
  // A REVERSE pec deck is the opposite motion of a fly, so it is caught
  // first: the arms open from in front to a T instead of closing.
  [/^(?=.*\breverse\b)(?=.*\b(single|one)[- ]?arm\b)(?=.*\bpec ?deck?\b)/i, 'reverse-fly-single'],
  [/^(?=.*\breverse\b)(?=.*\bpec ?deck?\b)/i, 'reverse-fly'],
  // A REAR-DELT or REVERSE fly is the same opposite motion, and matched the
  // fly below until 20 Dec 2026: his "Rear Delt Fly" drew a chest fly. On the
  // machine (his, or a name that says no other), it is the reverse pec deck.
  // Bent over, lying face down or with dumbbells, cables or a band it is a
  // standing or prone lift this figure has no shape for, so it stands still
  // rather than sit him at the machine (c0e893c1).
  [/^(?=.*\b(rear[- ]?delts?|reverse)\b)(?=.*\bfl(y|ye|yes|ies)\b)(?=.*\b(dumbbells?|db|bent|cable|band|prone|incline|lying|standing)\b)/i, null],
  [/\b(rear[- ]?delts?|reverse) fl(y|ye|yes|ies)\b/i, 'reverse-fly'],
  // A plain pec deck is the FORWARD fly, sat with his back to the pad: never
  // the `fly`, which lies him on a bench with dumbbells (his "Pec Deck
  // Machine" stood still for that reason until 20 Dec 2026).
  [/\bpec ?deck?\b/i, 'pec-deck'],
  [/\bfly\b|\bflye\b|\bcross[- ]?over\b/i, 'fly'],
  // the PJR first: it is a pullover by name and a triceps lift by motion
  [/\bpjr\b/i, 'pullover-triceps'],
  [/\bpull[- ]?over\b/i, 'pullover'],
  [/\blateral raise\b|\bside raise\b|\blat raise\b/i, 'raise-lateral'],
  [/\bfront raise\b/i, 'raise-front'],
  [/\bshrug\b/i, 'shrug'],
  // plural too: "Skull Crushers" fell through \bcrusher\b and stood still.
  // A Carter extension is drawn as the flat figure draws it (exerciseMotion.js)
  [/\bskull ?crushers?\b|\boverhead (tricep|extension)|\btricep extension\b|\bcarter\b/i, 'overhead-extension'],
  [/\bpushdown\b|\bpress[- ]?down\b|\bkickback\b/i, 'pushdown'],
  [/\bcurls?\b/i, 'curl'],
  [/\bcrunch\b|\bsit[- ]?up\b|\bab wheel\b/i, 'crunch'],
];

export function patternFor(name = '') {
  const n = String(name || '');
  for (const [re, id] of RULES) if (re.test(n)) return id;
  return null;
}

// Equipment a pattern implies, unless the exercise's own name says otherwise —
// "dumbbell bench press" is a horizontal press holding dumbbells, and showing
// a barbell there would be teaching the wrong thing.
export function equipmentFor(name = '', pattern = null) {
  const n = String(name || '').toLowerCase();
  const base = pattern && PATTERNS[pattern] ? PATTERNS[pattern].equipment : 'none';
  if (/\bdumbbell\b|\bdb\b/.test(n)) {
    // a pullover's one dumbbell stays one dumbbell
    if (base.endsWith('-single')) return base;
    if (base.startsWith('bench')) return base === 'bench-incline' ? 'bench-incline-db' : 'bench-flat-db';
    if (base.startsWith('barbell')) return 'dumbbells';
    return base === 'none' ? 'dumbbells' : base;
  }
  if (/\blat[- ]?pull ?down\b|\bpull ?down\b/.test(n)) return 'lat-pulldown';
  if (/\bez[- ]?bar\b|\bpreacher\b/.test(n)) return 'barbell-ez';
  if (/\btrap[- ]?bar\b|\bhex[- ]?bar\b/.test(n)) return 'trap-bar';
  if (/\bsmith\b/.test(n)) return 'smith-bar';
  // a face pull is a ROPE at face height in FRONT of him, whatever the name
  // says: the high pulley stands behind him, and a "Cable Face Pull" drawn
  // from it was a pulldown with a straight bar (19 Dec 2026)
  if (/\bface ?pulls?\b/.test(n)) return 'cable-face-rope';
  if (/\brope\b/.test(n)) return 'cable-rope';
  // a Carter extension is a cable lift by definition (exerciseAtlas), from
  // high behind him like any overhead cable extension, whether or not the
  // name says "cable"
  if (/\bcarter\b/.test(n)) return 'cable-high';
  if (/\bcable\b/.test(n)) {
    // where the cable LEAVES the machine is the whole shape of the exercise:
    // a pushdown comes from above, a curl and a kickback from the floor
    if (/pull ?down|pushdown|push ?down|overhead|crossover/.test(n)) return 'cable-high';
    if (/curl|kick ?back|lateral|side|shrug|row|pull ?through|abduction/.test(n)) return 'cable-low';
    return 'cable-mid';
  }
  if (/\bmachine\b/.test(n) && base.startsWith('barbell')) return base;
  if (/\bbodyweight\b|\bpush[- ]?up\b/.test(n)) return 'none';
  return base;
}

// A hand holding a bar is doing three things the joint table never said: the
// forearm is rolled to face the palms the right way, the wrist is set, and the
// fingers are closed round it. Rather than repeat that on every one of the
// twenty-six patterns, it is derived — a lift that holds something grips it,
// pronated unless the lift is a curl or a chin-up, which are supinated.
const SUPINATED = /curl|chin|underhand|supinat/;
const NEUTRAL = /hammer|neutral|rope|farmer|trap|shrug/;

// Which SHAPE the hand makes, not just how far it closes. A hook grip, a
// thumbless press, a rope, a machine handle and a hang are five different
// hands, and closing all five digits from one number made them one.
function gripStyle(id, holds) {
  if (/hook/.test(id)) return 'hook';
  if (/rope/.test(id)) return 'rope';
  if (/deadlift|barbell-floor|trap-bar/.test(id)) return 'hook';
  if (/thumbless|false grip/.test(id)) return 'thumbless';
  if (/pull ?-?up|chin|hang/.test(id)) return 'hang';
  if (!holds || /^machine-|push ?-?up|bodyweight/.test(id)) return 'open';
  return 'full';
}

export function gripFor(pattern, equipment = '') {
  const p = PATTERNS[pattern] || {};
  const holds = equipment && equipment !== 'none' && !/^machine-/.test(equipment);
  const id = `${pattern} ${p.equipment || ''} ${equipment}`;
  return {
    gripStyle: p.gripStyle || gripStyle(id, holds),
    grip: p.grip != null ? p.grip : (holds ? 1 : 0.18),
    // + rolls the palm to face down/away, which is how almost everything is
    // held; a curl and a chin-up are the exceptions
    forearmTwist: p.forearmTwist != null ? p.forearmTwist
      : (SUPINATED.test(id) ? -62 : NEUTRAL.test(id) ? -14 : 58),
    // the bar sits in the heel of the palm, so a loaded wrist is slightly
    // extended, never bent forward
    wrist: p.wrist != null ? p.wrist : (holds ? -12 : 0),
  };
}

/* THE POSE AT A POINT IN THE REP.
 *
 * A rep is not a smooth interpolation between a top and a bottom. It has a
 * shape: a controlled descent, a turnaround, a hard patch where the leverage
 * is worst and the bar barely moves, then an easier finish. Two keyframes
 * eased between give a bar path no lifter has ever produced — it accelerates
 * out of the hole and decelerates into lockout, which is exactly backwards.
 *
 * So a pattern may give `keys`: four to six poses along the rep, each with the
 * time `at` it happens. The STICKING POINT is expressed the way it actually
 * looks — two keys close together in pose and far apart in time, so the figure
 * hangs there. Patterns that still give only `start`/`end` are read as a
 * two-key rep, so nothing breaks while they are converted.
 */
function lerpPose(a, b, t) {
  const out = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (k === 'at' || k === 'u') continue;
    const x = a[k] ?? 0; const y = b[k] ?? 0;
    if (typeof x === 'number' && typeof y === 'number') out[k] = x + (y - x) * t;
  }
  return out;
}

/* THE SHAPE OF A REP, as a path through the range rather than a smooth ease.
 *
 * `progress` is how far the lift has travelled from `start` toward `end`; the
 * pairs below say how much of it has happened by each moment. Both profiles
 * bunch their middle keys around the STICKING POINT — the patch where the
 * leverage is worst, where a real bar slows almost to nothing and then speeds
 * up once past it. Read them as [phase, progress].
 *
 * Which profile a lift uses depends on which half of its cycle is the hard
 * one: a squat lowers first and grinds on the way up, a bench press starts on
 * the chest and grinds a hand's width off it.
 */
const REP_ECCENTRIC_FIRST = [
  [0, 0], [0.14, 0.28], [0.28, 0.68], [0.44, 1], [0.54, 0.94],
  [0.66, 0.80], [0.76, 0.66], [0.88, 0.28], [1, 0],
];
const REP_CONCENTRIC_FIRST = [
  [0, 0], [0.10, 0.10], [0.22, 0.24], [0.32, 0.38], [0.42, 0.74], [0.5, 1],
  [0.62, 0.90], [0.76, 0.58], [0.9, 0.20], [1, 0],
];
// lifts whose START is the bottom of the rep, so the drive comes first
const DRIVE_FIRST = new Set([
  'deadlift', 'press-horizontal', 'press-incline', 'press-overhead', 'pulldown',
  'pull-up', 'row', 'row-bent', 'curl', 'pushdown', 'overhead-extension', 'fly',
  'raise-lateral', 'raise-front', 'shrug', 'leg-curl', 'leg-extension',
  'hip-thrust', 'calf-raise', 'crunch', 'hanging-knee-raise',
  // each starts stretched, at the machine's rest or arms out to the rope
  'hip-adduction', 'face-pull', 'reverse-fly', 'reverse-fly-single',
  // starts open, the arms out at the machine's rest; the squeeze comes first
  'pec-deck',
]);

/* A ROUTE, for the lifts whose start and end do not say how to get between.
 *
 * Eased in a straight line from arms-forward to a T, a reverse fly's hands
 * dipped a hand's width below the shoulder at mid-sweep (the angles of this
 * rig do not add up to a level arc), and a face pull's elbows sank to his
 * ribs. `via` names poses part-way along the range, each at the progress
 * `u` it belongs to; the rep keeps its timing and only the route bends. A
 * channel a waypoint leaves out is read off the straight line, so a
 * waypoint names only what it changes.
 */
function poseOnPath(p, u) {
  if (!p.via || !p.via.length) return lerpPose(p.start, p.end, u);
  const pts = [{ u: 0, ...p.start }];
  for (const v of p.via) pts.push({ ...lerpPose(p.start, p.end, v.u), ...v });
  pts.push({ u: 1, ...p.end });
  let i = 0;
  while (i < pts.length - 2 && pts[i + 1].u <= u) i += 1;
  const a = pts[i]; const b = pts[i + 1];
  return lerpPose(a, b, Math.max(0, Math.min(1, (u - a.u) / Math.max(1e-6, b.u - a.u))));
}

export function keyframes(pattern) {
  const p = PATTERNS[pattern];
  if (!p) return null;
  if (p.keys && p.keys.length >= 2) return p.keys;
  const shape = p.shape
    || (DRIVE_FIRST.has(pattern) ? REP_CONCENTRIC_FIRST : REP_ECCENTRIC_FIRST);
  return shape.map(([at, u]) => ({ at, u, ...poseOnPath(p, u) }));
}

export function poseAt(pattern, phase) {
  const keys = keyframes(pattern);
  if (!keys) return null;
  const t = ((phase % 1) + 1) % 1;
  let i = 0;
  while (i < keys.length - 2 && keys[i + 1].at <= t) i += 1;
  const a = keys[i]; const b = keys[i + 1];
  const span = Math.max(1e-6, (b.at ?? 1) - (a.at ?? 0));
  const u = Math.max(0, Math.min(1, (t - (a.at ?? 0)) / span));
  // eased within each leg, so the turnarounds are smooth and the middle of a
  // leg moves at speed — a rep is not one long ease
  const e = u * u * (3 - 2 * u);
  // a lift with a route follows it between keys too; a straight line
  // between two keys would cut the corner the route was written to make
  const p = PATTERNS[pattern];
  if (p.via && a.u != null && b.u != null) return poseOnPath(p, a.u + (b.u - a.u) * e);
  return lerpPose(a, b, e);
}

/* A SET IS NOT ONE REP REPEATED.
 *
 * The figure has always looped a single perfect rep, which is the one thing in
 * it that no body does. A real last rep is slower than the first, shallower by
 * a few degrees at both ends, and it shakes where the leverage is worst — and
 * a lifter reading a demonstration knows that difference on sight, because it
 * is what their own eighth rep felt like.
 *
 * It is also the only part of this figure that can carry INFORMATION rather
 * than polish: driven from the RPE he logged, the same lift demonstrates
 * differently for a set he left three in the tank on and a set he emptied.
 *
 * Numbers chosen to be conservative, and then halved after measuring. Giving
 * each joint a tenth of its range back sounds modest and is not: the closed
 * chain amplifies it, and a squat came out 8.7 cm shallower on the last rep —
 * a fifth of its whole travel. Measured again at half that it loses about 4 cm
 * of depth, which is what a hard eighth rep actually looks like.
 */
export const REP_SECONDS = 3.4;

export function fatigueAt(rep, reps, rpe = 8) {
  if (!reps || reps < 2) return 0;
  // effort decides how much of the set is spent tired: at RPE 10 the last rep
  // is a grind, at RPE 6 he never gets there
  const ceiling = Math.max(0, Math.min(1, (rpe - 5) / 5));
  const through = Math.max(0, Math.min(1, rep / (reps - 1)));
  return ceiling * through * through;      // the cost is not linear; it bites late
}

/* What fatigue does to a rep: less range, and a tremor where it is hardest. */
export function tire(pose, pattern, f, phase) {
  if (!f) return pose;
  const p = PATTERNS[pattern];
  if (!p || !p.start) return pose;
  const out = { ...pose };
  // ROM first. Every channel gives a little back toward where the rep began —
  // the lockout is not quite reached and the bottom is not quite made.
  for (const k of Object.keys(out)) {
    if (typeof out[k] !== 'number' || typeof p.start[k] !== 'number') continue;
    out[k] = out[k] + (p.start[k] - out[k]) * 0.055 * f;
  }
  // ...and the shake, only through the drive and only where the leverage is
  // worst. A tremor at the top of a rep is not fatigue, it is a bad rig.
  const grind = Math.max(0, Math.sin(Math.PI * Math.min(1, phase * 2))) ** 2;
  const amp = 1.5 * f * grind;
  if (amp > 0.02) {
    const t = phase * 61.0;
    for (const k of ['hip', 'knee', 'elbow', 'shoulder', 'spine']) {
      if (typeof out[k] === 'number') out[k] += Math.sin(t + k.length) * amp;
    }
  }
  return out;
}
