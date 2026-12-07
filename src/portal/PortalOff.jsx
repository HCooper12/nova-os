// SCREEN SHARING IS OFF (mockup 134 frame 10): the truth, and the two steps
// that only someone at the Mac can take. Shared by the portal, the stage's
// step card and Home's moment; small on purpose, so a card can show it
// without loading the portal.
import { MacGlyph } from './glyphs.jsx';
import './portal.css';

export function PortalOff({ onClose, inline = false }) {
  return (
    <div className={inline ? 'nv-pt-offcard inline' : 'nv-pt-off'}>
      {!inline && <p className="nv-pt-offline">I can't open your Mac from here yet. Screen Sharing is off, and turning it on takes someone at the Mac.</p>}
      <section className="nv-pt-offcard" style={{ '--h': 'var(--nv-cy)' }}>
        <div className="offpic"><MacGlyph size={26} /><span>Your Mac isn't sharing its screen</span></div>
        <div className="ttl">Turn on Screen Sharing</div>
        <ol className="path">
          <li><span className="n">1</span><span>On the Mac: <em>System Settings › General › Sharing</em></span></li>
          <li><span className="n">2</span><span>Switch on <em>Screen Sharing</em></span></li>
        </ol>
        <div className="remind"><i />I'll remind you next time you're at the Mac.</div>
      </section>
      {!inline && <button type="button" className="nv-pt-quiet" onClick={onClose}>Close</button>}
    </div>
  );
}

