// THE DRESS KIT'S CLOSED SETS (mockup 151, version 2, approved 26 Dec 2026).
//
// One data file, imported by the client validator (src/dress/spec.js) and by
// the server (server/lib/dressSpec.js), so the two can never disagree about
// what a look may contain. Plain data only: no JSX, no DOM, no Node.
//
// Nine parts, named as the mockup's kit panels name them. Eight have three
// options each; the arrival is the one approved path ("The arrival, the same
// every time"), so it has one. A new option is a new mockup first.

export const PARTS = Object.freeze({
  // "Lights across the top". The ornament at the dip belongs to the string:
  // coloured bulbs hang a gold star and a bauble, fairy lights a mirror ball,
  // bunting a rosette.
  lights: Object.freeze(['coloured-bulbs', 'fairy-lights', 'bunting']),
  // "Toppers for Nova's button". Round the core, never on it.
  topper: Object.freeze(['wreath', 'candles', 'sparkler-ring']),
  // "Garlands for the tab bar".
  garland: Object.freeze(['pine', 'silver-tinsel', 'candle-lights']),
  // "Card trims": the rim and the small things on the cards.
  trim: Object.freeze(['gold-tinsel', 'rose-ribbon', 'silver-stars']),
  // "Backdrops". No snow.
  backdrop: Object.freeze(['summer-night', 'candle-dusk', 'fireworks']),
  // "Palettes": the house accents for the day, never the data colours.
  palette: Object.freeze(['christmas', 'birthday', 'new-year']),
  // "Headline treatment": the greeting's leaf and the line under it.
  headline: Object.freeze(['gold-leaf', 'rose-gold', 'silver-leaf']),
  // "Chimes".
  chime: Object.freeze(['christmas-bells', 'music-box', 'midnight-bell']),
  // "The arrival, the same every time".
  arrival: Object.freeze(['standard']),
});

export const PART_NAMES = Object.freeze(Object.keys(PARTS));

// The headline's leaf and glow were drawn and approved as one piece with a
// palette (mockup 151 keeps foil, glow and accents in one palette object), so
// a headline only goes with its own palette. Every other part mixes freely.
export const HEADLINE_PALETTE = Object.freeze({
  'gold-leaf': 'christmas',
  'rose-gold': 'birthday',
  'silver-leaf': 'new-year',
});

// The three looks the mockup composes, exactly.
export const EXAMPLE_LOOKS = Object.freeze({
  christmas: Object.freeze({
    id: 'christmas', occasion: 'Christmas',
    lights: 'coloured-bulbs', topper: 'wreath', garland: 'pine', trim: 'gold-tinsel',
    backdrop: 'summer-night', palette: 'christmas', headline: 'gold-leaf',
    chime: 'christmas-bells', arrival: 'standard',
  }),
  birthday: Object.freeze({
    id: 'birthday', occasion: 'Birthday',
    lights: 'bunting', topper: 'candles', garland: 'candle-lights', trim: 'rose-ribbon',
    backdrop: 'candle-dusk', palette: 'birthday', headline: 'rose-gold',
    chime: 'music-box', arrival: 'standard',
  }),
  'new-year': Object.freeze({
    id: 'new-year', occasion: "New Year's Day",
    lights: 'fairy-lights', topper: 'sparkler-ring', garland: 'silver-tinsel', trim: 'silver-stars',
    backdrop: 'fireworks', palette: 'new-year', headline: 'silver-leaf',
    chime: 'midnight-bell', arrival: 'standard',
  }),
});

// The fields a look may carry besides its parts.
export const LOOK_META = Object.freeze(['id', 'occasion']);
export const ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
export const OCCASION_MAX = 60;
