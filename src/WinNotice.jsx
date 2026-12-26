import './keepsake.css';

// A SMALL WIN, FROM THE TOP (mockup 150 frames D and E). A milestone or a
// best Nova found by himself gets one line in the island's own card, never a
// takeover: a ring closes on the count, a small burst marks it, and the card
// goes back up by itself. Gold only for a personal best (his own exception,
// 30 Sep: "change the red PB colours to gold"). Drawn inside DynamicIsland's
// card, so the drop and the return are the island's; only the ring, the
// burst and the words are this file's, in CSS.
const LOG = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h12v16H6zM9 8.5h6M9 12h6M9 15.5h4" /></svg>;

export function WinNotice({ w }) {
  const hue = w.best ? 'var(--nv-gold)' : 'var(--nv-cy)';
  return (
    <div className="nv-win" style={{ '--h': hue }}>
      <div className="nv-win-rg" aria-hidden="true">
        <svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="23" stroke="rgba(255,255,255,.14)" strokeWidth="4.5" /><circle className="f" cx="26" cy="26" r="23" stroke={hue} strokeWidth="4.5" /></svg>
        {w.mark ? <b className={w.best ? 'best' : undefined}>{w.mark}</b> : null}
        <span className="nv-win-bst">{Array.from({ length: 8 }, (_, i) => <i key={i} style={{ '--a': `${i * 45}deg` }} />)}</span>
      </div>
      <p>{w.title}<span>{w.line}</span>{w.evidence ? <small>{LOG}{w.evidence}</small> : null}</p>
    </div>
  );
}
