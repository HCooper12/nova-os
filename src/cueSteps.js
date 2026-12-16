// HOW TO DO IT: THE CUES AS STEPS ON THE MOVEMENT (mockup 139, his
// approval 16 Dec 2026).
//
// A lift's cues become numbered steps joined by one line: the ones done once
// ("Before the first rep") and the ones for every rep. While the figure moves,
// a rep step lights in the muscle's hue for the half of the rep it names
// (Press while it presses, Lowering while it lowers), so the lit step always
// says what the figure is doing.
//
// The phase of each cue is Coach's (server/lib/cuePhases.js: set-up, lift,
// lower, throughout). Which half of the FIGURE is the lift is this file's, in
// code: BodyMap eases from standing (no transform) out to the pattern's
// transform and back, 2.6 s each way (exerciseMotion.js), so for each pattern
// the first half either moves into the lift or away from it. Standing is the
// bottom of a curl, so a curl's first half is the curl; standing is the end of
// a pulldown, so a pulldown's first half is the return.

export const FIGURE_HALF_S = 2.6;

// patterns whose first half (standing -> the pattern's pose) is the lift
const LIFT_FIRST = new Set([
  'curl', 'overhead-extension', 'press-overhead', 'press-horizontal', 'row', 'fly',
  'raise-lateral', 'raise-front', 'shrug', 'leg-curl', 'calf-raise', 'crunch',
]);
// and whose first half is the lowering: pushdown, pulldown, squat, hinge, leg-extension

// A reverse fly works the other way round: the arms coming together on the
// figure are its return.
const reversed = (pattern, name) => pattern === 'fly' && /\b(reverse|rear)\b/i.test(String(name || ''));

export function liftHalf(pattern, name) {
  if (!pattern) return null;
  const first = LIFT_FIRST.has(pattern);
  return (reversed(pattern, name) ? !first : first) ? 'first' : 'second';
}

const LIFT_WORD = {
  'press-horizontal': 'Press', 'press-overhead': 'Press', pushdown: 'Push down', 'overhead-extension': 'Extend',
  row: 'Pull', pulldown: 'Pull', curl: 'Curl', fly: 'Squeeze', 'raise-lateral': 'Raise', 'raise-front': 'Raise',
  shrug: 'Shrug', squat: 'Stand up', hinge: 'Drive up', 'leg-curl': 'Curl', 'leg-extension': 'Extend',
  'calf-raise': 'Rise', crunch: 'Crunch',
};
// the half where the hands or the pad come back rather than go down
const RETURNS = new Set(['pulldown', 'row', 'fly', 'pushdown', 'leg-curl', 'crunch']);

export function tagFor(phase, pattern, name) {
  if (phase === 'throughout') return 'Throughout';
  if (phase === 'lift') return reversed(pattern, name) ? 'Sweep out' : (LIFT_WORD[pattern] || 'Lift');
  if (phase === 'lower') return RETURNS.has(pattern) ? 'Return' : 'Lowering';
  return null;
}

// steps: [{ text, phase }] from the panel (phase null when Coach has not
// marked this wording). Returns the groups to draw, numbered in the order
// they are drawn, and whether any step lights with the figure.
export function stepsView({ steps = [], pattern = null, name = '' } = {}) {
  const list = (steps || []).filter((s) => s && String(s.text || '').trim());
  if (!list.length) return null;
  const phased = list.every((s) => ['setup', 'lift', 'lower', 'throughout'].includes(s.phase));
  if (!phased) {
    return { phased: false, lights: false, groups: [{ key: 'all', label: null, items: list.map((s, i) => ({ n: i + 1, text: s.text, rep: false, tag: null, half: null })) }] };
  }
  const half = liftHalf(pattern, name);
  const other = half === 'first' ? 'second' : half === 'second' ? 'first' : null;
  const setup = list.filter((s) => s.phase === 'setup');
  const reps = list.filter((s) => s.phase !== 'setup');
  // a stretch or a held pose has no lifting or lowering half: "Every rep" over
  // a 30-second hold would be false, and a "Throughout" tag on every step
  // would only repeat the heading
  const held = !reps.some((s) => s.phase === 'lift' || s.phase === 'lower');
  let n = 0;
  const item = (s) => ({
    n: ++n,
    text: s.text,
    rep: s.phase !== 'setup',
    tag: held ? null : tagFor(s.phase, pattern, name),
    half: s.phase === 'lift' ? half : s.phase === 'lower' ? other : null,
  });
  const groups = [];
  if (setup.length) groups.push({ key: 'setup', label: held ? 'Before you start' : 'Before the first rep', items: setup.map(item) });
  if (reps.length) groups.push({ key: 'rep', label: held ? 'Throughout' : 'Every rep', items: reps.map(item) });
  const lights = groups.some((g) => g.items.some((i) => i.half));
  return { phased: true, lights, groups };
}

// THE ONE CLOCK. The steps' animations start on the figure's own start time,
// so the lit step cannot drift from the figure (a remount, a slow frame or a
// lazy chunk would otherwise start them apart). Web Animations: both are CSS
// animations on the page, and a CSS animation's startTime may be set.
export function lockToFigure(figureEl, stepsEl) {
  if (!figureEl || !stepsEl || typeof figureEl.getAnimations !== 'function') return false;
  const fig = figureEl.getAnimations({ subtree: true })[0];
  if (!fig) return false;
  const go = () => {
    const t = fig.startTime;
    if (t == null) return;
    for (const a of stepsEl.getAnimations({ subtree: true })) a.startTime = t;
  };
  if (fig.ready && typeof fig.ready.then === 'function') fig.ready.then(go, () => {});
  else go();
  return true;
}
