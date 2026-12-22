// ONE GLYPH SET (mockup 144, approved 20 Dec 2026). Before it the app drew
// the same plus, cross, chevron and tick in about eight hand-made sets
// (FIcon, Ico, MIcon, SIcon, RGlyph…); every control of mockup 144's grammar
// (the glass circle, the growing menu, a heading's chevron) draws from here.
// Line glyphs on a 24 grid, round caps, stroke from currentColor, so a glyph
// takes the colour of what holds it. Paths are the mockup's own symbols.

const P = {
  plus: <path d="M12 5v14M5 12h14" />,
  // three small rings, as every approved frame of mockup 144 draws them
  more: <><circle cx="5.5" cy="12" r="1.9" /><circle cx="12" cy="12" r="1.9" /><circle cx="18.5" cy="12" r="1.9" /></>,
  right: <path d="M9 5.5l6.5 6.5L9 18.5" />,
  left: <path d="M15 5.5L8.5 12l6.5 6.5" />,
  x: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />,
  swap: <path d="M4.5 11a7.5 7.5 0 0 1 13-4.6L19.5 8.6M19.5 3.8v4.8h-4.8M19.5 13a7.5 7.5 0 0 1-13 4.6L4.5 15.4M4.5 20.2v-4.8h4.8" />,
  clock: <><circle cx="12" cy="12" r="8.2" /><path d="M12 7.6V12l3 2" /></>,
  keys: <><rect x="3" y="6" width="18" height="12" rx="2.5" /><path d="M7 10h.01M10.5 10h.01M14 10h.01M17 10h.01M8 14h8" /></>,
  book: <><path d="M5 5.2A2.2 2.2 0 0 1 7.2 3H19v14.5H7.2A2.2 2.2 0 0 0 5 19.7z" /><path d="M5 19.7A1.3 1.3 0 0 0 6.3 21H19" /></>,
  plate: <><circle cx="12" cy="12" r="7.5" /><circle cx="12" cy="12" r="3.4" /></>,
  list: <path d="M9 7h10.5M9 12h10.5M9 17h10.5M4.6 7h.01M4.6 12h.01M4.6 17h.01" />,
  pencil: <path d="M4.5 19.5h4L19 9l-4-4L4.5 15.5z M13.5 6.5l4 4" />,
  scale: <path d="M12 4v16M8 20h8M5.5 7.5h13M5.5 7.5L3 13a2.6 2.6 0 0 0 5 0zM18.5 7.5L16 13a2.6 2.6 0 0 0 5 0z" />,
  stop: <><circle cx="12" cy="12" r="8.2" /><path d="M8.2 12h7.6" /></>,
  talk: <path d="M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-4 3.2V17H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z" />,
  skip: <path d="M7 6l7 6-7 6M17 6v12" />,
  play: <path d="M7 4.5l13 7.5-13 7.5z" fill="currentColor" stroke="none" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  trash: <><path d="M4.5 7h15M9.5 7V4.8h5V7M6.5 7l1 12.2h9L17.5 7" /><path d="M10.2 10.5v5.5M13.8 10.5v5.5" /></>,
  retry: <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4v4.5H15" />,
  archive: <><rect x="3.5" y="4.5" width="17" height="4.5" rx="1.2" /><path d="M5 9v9.5h14V9M10 12.5h4" /></>,
  sliders: <path d="M5 7h9M18 7h1M5 17h1M10 17h9M14 4.8v4.4M6 14.8v4.4" />,
  cart: <><path d="M3.5 4.5h2.3l2.1 10.2h10l1.8-7.2H7" /><circle cx="9.5" cy="19" r="1.4" /><circle cx="16.5" cy="19" r="1.4" /></>,
  share: <path d="M12 3.8v11M7.8 8L12 3.8 16.2 8M6 12.5V19a1.5 1.5 0 0 0 1.5 1.5h9A1.5 1.5 0 0 0 18 19v-6.5" />,
  search: <><circle cx="10.8" cy="10.8" r="6.3" /><path d="M15.5 15.5l4.5 4.5" /></>,
  copy: <><rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2.2" /><path d="M15.5 8.5V6.2A2.2 2.2 0 0 0 13.3 4H6.2A2.2 2.2 0 0 0 4 6.2v7.1a2.2 2.2 0 0 0 2.2 2.2h2.3" /></>,
  open: <path d="M13.5 4.5H19.5V10.5M19.5 4.5l-8.5 8.5M17.5 14v4.3a1.7 1.7 0 0 1-1.7 1.7H5.7A1.7 1.7 0 0 1 4 18.3V8.2a1.7 1.7 0 0 1 1.7-1.7H10" />,
  info: <><circle cx="12" cy="12" r="8.2" /><path d="M12 11v5.2M12 7.8h.01" /></>,
  up: <path d="M12 19V5.5M6 11.5l6-6 6 6" />,
  down: <path d="M12 5v13.5M6 12.5l6 6 6-6" />,
  // Chef and Coach (mockup 147): the bar and the pot they wear, and a dish made on the day
  bell: <path d="M4 9.5v5M7 7v10M17 7v10M20 9.5v5M7 12h10" />,
  pot: <path d="M5 10h14v6a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3zM3 10h18M9 6.5c0-1.2 1.2-1.2 1.2-2.5M13.5 6.5c0-1.2 1.2-1.2 1.2-2.5" />,
  fork: <path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10M16 3c-2 0-3 2-3 5v3h3v10M16 3v18" />,
  minus: <path d="M5 12h14" />,
  snow: <path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9M9.5 4.5L12 7l2.5-2.5M9.5 19.5L12 17l2.5 2.5" />,
  // Your program (mockup 145): the flag its card and page wear
  flag: <path d="M6 21V4h11l-2 4 2 4H6" />,
  camera: <><path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2.3l1.6-2h5.2l1.6 2h2.3A1.5 1.5 0 0 1 20 8.5v9A1.5 1.5 0 0 1 18.5 19h-13A1.5 1.5 0 0 1 4 17.5z" /><circle cx="12" cy="13" r="3.4" /></>,
};

export const GLYPHS = Object.keys(P);

/** A line glyph. `n` names it (see GLYPHS); size in points. */
export function Glyph({ n, size = 18, stroke = 2.1, className, style }) {
  const g = P[n];
  if (!g) return null;
  return (
    <svg className={className} viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" focusable="false"
      style={{ fill: 'none', stroke: 'currentColor', strokeWidth: stroke, strokeLinecap: 'round', strokeLinejoin: 'round', flex: 'none', ...style }}>
      {g}
    </svg>
  );
}
