// EACH AREA IN ITS OWN COLOUR (mockup 133, his pick 11 Dec 2026: Soft).
//
// Three screens are areas: Train, Fuel and Practice. While he is in one, the page root carries data-nv-area and src/index.css washes the sky,
// the glass cards' fill and top edge, the screen title and the lit tab in that
// area's own hue (the mockup's Soft block, unchanged). Home and every other
// screen carry no area, so they keep Nova's own colours. The Leader was drawn
// in magenta and left out (his pick, 16 Dec 2026): it keeps Nova's own colours.
//
// The hue itself lives in the stylesheet (--nv-area, from the theme's tokens),
// never here: a theme change re-colours an area without touching this file.

export const AREA_OF = Object.freeze({
  workouts: 'train',
  recipes: 'fuel',
  practice: 'practice',
});

export function areaOf(screen) {
  return Object.prototype.hasOwnProperty.call(AREA_OF, screen) ? AREA_OF[screen] : null;
}

// Called on mount and whenever the screen changes (App.componentDidUpdate).
// Writes only when the value changes, so a commit that keeps the screen costs
// nothing and the root's style is recalculated once per area change.
export function stampArea(screen, root = typeof document !== 'undefined' ? document.documentElement : null) {
  if (!root) return null;
  const area = areaOf(screen);
  const now = root.getAttribute('data-nv-area');
  if (area && now !== area) root.setAttribute('data-nv-area', area);
  else if (!area && now !== null) root.removeAttribute('data-nv-area');
  return area;
}
