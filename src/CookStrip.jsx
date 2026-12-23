import './cook.css';
// THE COOK AS ONE LINE (mockup 148): thick is his hands, coloured by dish; thin is what
// cooks by itself beneath. The same picture says how long before he starts and
// how far he is while he cooks.
export function CookStrip({ rows, dishes, mins, place = null }) {
  const hue = new Map(dishes.map((d) => [d.r, d.hue]));
  const paint = (r) => { const a = hue.get(r.for[0]), b = r.for[1] && hue.get(r.for[1]); return b ? `linear-gradient(180deg, rgb(${a}) 50%, rgb(${b}) 50%)` : `rgb(${a})`; };
  const lanes = [], bars = [];
  for (const r of [...rows].sort((a, b) => a.at - b.at)) {
    if (r.end <= r.handsEnd) continue;
    let k = lanes.findIndex((e) => e <= r.handsEnd);
    if (k < 0) { k = lanes.length; lanes.push(0); }
    lanes[k] = r.end; bars.push({ r, k });
  }
  const pc = (x) => `${(x / mins) * 100}%`;
  return (
    <div className="nv-ck-strip" style={{ height: 30 + lanes.length * 10 }} role="img" aria-label={`The order: ${rows.filter((r) => r.handsEnd > r.at).map((r) => `${r.say} at ${r.at} minutes`).join(', ')}`}>
      {rows.filter((r) => r.handsEnd > r.at).map((r) => <u key={r.id} style={{ left: pc(r.at), width: pc(r.handsEnd - r.at), background: paint(r) }} />)}
      {bars.map(({ r, k }) => <i key={r.id} style={{ left: pc(r.handsEnd), width: pc(r.end - r.handsEnd), top: 34 + k * 10, background: paint(r) }} />)}
      {place != null && <span className="ph" style={{ left: pc(place * mins) }} />}
    </div>
  );
}
