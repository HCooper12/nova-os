// The Leader box's hue, as a --nv-* token NAME: the strand of his focus
// (mockup 124, 6 Dec 2026), one hue per part of leading, the same hues his
// Leader page is printed in. Before the growth record has loaded there is
// no strand, and the box wears Nova's own accent.
//
// Its own module (not an export of LeaderBox.jsx, where fast refresh wants
// components only) because two surfaces read it: the box's own lit panel,
// and the summary Home's lit card, which draws the box bare and lights its
// own material in the same hue. One table, so the two cannot disagree.
const ACCENT = { say: '--nv-lead-say', grow: '--nv-lead-grow', steer: '--nv-lead-steer', stand: '--nv-lead-stand' };

export const leaderAccent = (box) => ACCENT[box?.face?.strand] || '--nv-cy';
