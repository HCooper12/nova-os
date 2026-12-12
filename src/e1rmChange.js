// A lift's estimated one-rep max against the prior block, in words and a
// colour that means something: a rise is ▲ in the good green, a fall ▼ in
// amber, and no change says so in the quiet text colour. Until 13 Dec 2026 a
// change of 0 (the rule rounds to half a kilo) read "▲ 0kg vs prior block" in
// green on his incline bench, claiming a rise that had not happened.
export function e1rmChange(delta) {
  if (delta == null || delta === '') return null;
  const d = Number(delta);
  if (!Number.isFinite(d)) return null;
  if (d === 0) return { text: 'same as the prior block', tone: 'flat' };
  return { text: `${d > 0 ? '▲' : '▼'} ${Math.abs(d)}kg vs prior block`, tone: d > 0 ? 'up' : 'down' };
}
