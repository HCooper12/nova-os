// The portal's glyphs (mockup 134): drawn for Nova, one stroke weight, round
// caps, currentColor. No icon set.

const G = ({ children, size = 18, sw = 1.9 }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{children}</svg>
);

export const MacGlyph = (p) => <G {...p}><rect x="4" y="5" width="16" height="11" rx="1.5" /><path d="M2.5 19h19" /></G>;
export const XGlyph = (p) => <G {...p}><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" /></G>;
export const TickGlyph = (p) => <G sw={2.5} {...p}><path d="M5 12.5l4.2 4.2L19 7" /></G>;
export const KeyboardGlyph = (p) => <G {...p}><rect x="2.5" y="6" width="19" height="12" rx="2.2" /><path d="M6.5 10h.01M10 10h.01M13.5 10h.01M17 10h.01M7.5 14h9" /></G>;
export const ReturnGlyph = (p) => <G {...p}><path d="M19 6v5.5a3 3 0 0 1-3 3H6" /><path d="M9.5 11L6 14.5 9.5 18" /></G>;
export const LeftGlyph = (p) => <G {...p}><path d="M14.5 6.5L9 12l5.5 5.5" /></G>;
export const RightGlyph = (p) => <G {...p}><path d="M9.5 6.5L15 12l-5.5 5.5" /></G>;
export const FitGlyph = (p) => <G {...p}><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></G>;
export const KeyGlyph = (p) => <G size={14} {...p}><circle cx="8" cy="12" r="3.5" /><path d="M11.5 12H20M17 12v3M20 12v2" /></G>;
