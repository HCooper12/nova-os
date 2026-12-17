// WHAT MOVES EACH LIFT UP (mockup 140): the two marks the reach is drawn
// with, shared by the routine row, the lift sheet, the live card and the
// cupertino rows. A bar per set: a cell per rep that counts, filled to last
// time's reps in the lift's hue (`--h` on a parent), the rest outlined; the
// cells fill once, left to right, as the line arrives. Two dots joined by a
// line: the sessions it takes, green as each one lands.

export function ReachBar({ n, of, row = 0, big = false }) {
  return (
    <span className={`nv-reach-bar${big ? ' big' : ''}`} style={{ '--n': of, '--r': row }} aria-hidden="true">
      {Array.from({ length: of }, (_, k) => <i key={k} className={k < n ? '' : 'o'} style={{ '--k': k }} />)}
    </span>
  );
}

export function ReachDots({ on, of, big = false }) {
  return (
    <span className={`nv-reach-ses${big ? ' big' : ''}`} aria-hidden="true">
      {Array.from({ length: of }, (_, k) => <i key={k} className={k < on ? 'on' : ''} />)}
    </span>
  );
}

// the row's line: the bars, the weight it moves to, the sessions; or, for a
// lift the rule holds, the reason in its place
export function ReachLine({ x, row = 0, hue }) {
  if (!x) return null;
  if (x.held) return <span className="nv-reach held">{x.held.line}</span>;
  return (
    <span className="nv-reach" style={hue ? { '--h': hue } : undefined}>
      <span className="nv-reach-bars">{x.bars.map((b, i) => <ReachBar key={i} n={b.n} of={b.of} row={row} />)}</span>
      <span className="nv-reach-to"><span>→</span>{x.to} kg</span>
      <ReachDots on={x.dots.on} of={x.dots.of} />
    </span>
  );
}
