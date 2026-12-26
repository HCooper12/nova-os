// THE THREE CHIMES AS DATA (pure), ported from mockup 151 version 2.
// chime.js plays them through Web Audio; this file only says what to play,
// so a test can check the keys and lengths without an audio stack.
//
// Event shapes, times in seconds from the start:
//   { bell: f, at, dur, gain }  a bell: the note and three inharmonic partials
//   { tone: f, at, dur, gain }  one sine with a fast attack and an exponential fall
//   { shimmer: n, at, gap }     n tiny high-passed noise ticks, `gap` apart

export const CHIME_SCORES = {
  // a shimmer and three bells, about 1.6 s
  'christmas-bells': [
    { shimmer: 7, at: 0, gap: 0.06 },
    { bell: 1318.5, at: 0.05, dur: 1.5, gain: 0.09 },
    { bell: 1975.5, at: 0.2, dur: 1.3, gain: 0.07 },
    { bell: 2637, at: 0.36, dur: 1.1, gain: 0.05 },
  ],
  // four plucked notes, about 1.4 s
  'music-box': [[1046.5, 0], [1318.5, 0.14], [1568, 0.28], [2093, 0.46]].flatMap(([f, d]) => [
    { tone: f, at: d, dur: 0.9, gain: 0.075 },
    { tone: f * 4, at: d, dur: 0.16, gain: 0.012 },
  ]),
  // one low bell and a sparkle, about 1.8 s
  'midnight-bell': [
    { bell: 392, at: 0, dur: 1.8, gain: 0.11 },
    { bell: 784, at: 0.02, dur: 1.2, gain: 0.04 },
    { shimmer: 5, at: 0.25, gap: 0.09 },
    { tone: 2349, at: 0.3, dur: 0.8, gain: 0.03 },
    { tone: 2960, at: 0.42, dur: 0.7, gain: 0.025 },
  ],
};

export const CHIME_KEYS = Object.freeze(Object.keys(CHIME_SCORES));

// The partials a bell rings with: [frequency multiple, duration share, gain share].
export const BELL_PARTIALS = [[1, 1, 1], [2.0, 0.6, 0.35], [2.76, 0.4, 0.22], [5.4, 0.18, 0.1]];

// When the last sound of a chime has rung out, in seconds.
export function chimeLength(key) {
  const s = CHIME_SCORES[key];
  if (!s) return 0;
  return Math.max(...s.map((e) => e.shimmer ? e.at + e.shimmer * e.gap + 0.08 : e.at + e.dur));
}
