import { useState } from 'react';
import { Interactive } from './Interactive.jsx';
import { FIcon } from './FuelIcon.jsx';

// THE HOUSE RECEIPT (mockup 101's Fuel, shared from 143 on so Home's Food log
// card says a break the same way Fuel says a removal): a ring that empties
// over the 30 seconds App keeps the Undo for, what happened, and Undo. Its
// styles are .nv-fs-receipt / .nv-fs-cd; a surface outside Fuel wears
// .nv-fg for the Fuel hues (src/index.css).

const NO_RING = {};

// the ring starts where the clock already is when it mounts
export function Countdown({ at, icon, tone }) {
  const [delay] = useState(() => -Math.min(30000, Math.max(0, Date.now() - at)));
  return (
    <span className={`nv-fs-cd${tone ? ` ${tone}` : ''}`} aria-hidden="true">
      <svg viewBox="0 0 28 28"><circle cx="14" cy="14" r="12.5" fill="none" stroke="currentColor" strokeOpacity=".9" strokeWidth="2" strokeDasharray="78.54" style={{ animationDelay: `${delay}ms` }} /></svg>
      <FIcon n={icon} />
    </span>
  );
}

export function UndoReceipt({ r, icon = r.icon || 'trash', tone = r.tone }) {
  return (
    // `note` is mockup 143's flat tinted receipt, its line wrapping in full
    <div className={`nv-fs-receipt${r.note ? ' note' : ''}`} role="status">
      <Countdown at={r.at} icon={icon} tone={tone} />
      <span className="nv-fs-rx"><b>{r.title}</b><span>{r.sub}</span></span>
      <Interactive as="span" className="nv-fs-ta" onClick={r.undo} haptic="tick" aria-label={`Undo: ${r.title}`} focusStyle={NO_RING}>Undo</Interactive>
    </div>
  );
}
