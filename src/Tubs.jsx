import './cook.css';
// A MEAL AS A TUB (mockup 148): amber in the fridge, ice blue in the freezer, an empty
// one already eaten. `rise` lifts the one that is about to come across.
export function Tubs({ n, fridge = null, freezer = 0, label, rise = false }) {
  const f = fridge ?? n, gone = Math.max(0, n - f - freezer);
  return (
    <div className={`nv-ck-tubs${n > 9 ? ' many' : ''}`} style={{ '--n': Math.min(n, 14) }} role="img" aria-label={label || `${n} meals`}>
      {Array.from({ length: n }, (_, i) => <i key={i} className={i < gone ? 'mt' : i < gone + f ? '' : `fz${rise && i === gone + f ? ' go' : ''}`} style={{ '--i': i }} />)}
    </div>
  );
}
