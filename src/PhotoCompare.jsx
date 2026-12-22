import { useRef, useState } from 'react';
import { Glyph } from './Glyph.jsx';
import { GlassButton, AgentAsk } from './GlassButton.jsx';

// COMPARE, AND COACH'S EYE (mockup 145 frame 6). A page over Your program
// (its own history level, novaOverlay 'photo-compare'; the edge swipe and
// the × go back). The wipe: the later photo underneath, the earlier one on
// top clipped to the handle. The handle follows a finger 1:1 (pointer
// capture) and is a slider for the keyboard (arrows, Home, End).
//
// Coach looks only when he taps, and the line under the button says what
// that sends. His read is kept beside the pair (server: progressPhotos
// saveLook), so opening the same two again shows it.

export function PhotoCompare({ c }) {
  const boxRef = useRef(null);
  const [x, setX] = useState(50);
  const [drag, setDrag] = useState(false);
  const at = (e) => {
    const r = boxRef.current.getBoundingClientRect();
    setX(Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100)));
  };
  const down = (e) => { e.currentTarget.setPointerCapture?.(e.pointerId); setDrag(true); at(e); };
  const move = (e) => { if (drag) at(e); };
  const up = () => setDrag(false);
  const key = (e) => {
    const step = e.shiftKey ? 20 : 5;
    const k = { ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step }[e.key];
    if (k) { e.preventDefault(); setX((v) => Math.max(0, Math.min(100, v + k))); }
    if (e.key === 'Home') { e.preventDefault(); setX(0); }
    if (e.key === 'End') { e.preventDefault(); setX(100); }
  };
  const { before: a, after: b } = c;
  return (
    <div className="nv-pg nv-pc" role="dialog" aria-modal="true" aria-label="Compare" data-edge-page="" data-sheet="off" style={{ zIndex: 73 }}>
      <header className="nv-pg-bar">
        <GlassButton glyph="x" label="Close compare" size={34} onClick={c.close} data-edge-close="" />
        <b>Compare</b>
      </header>
      <div className="nv-pg-scroll">
        <div className="nv-pg-v">
          {a && b ? (
            <div ref={boxRef} className={`nv-pc-wipe${drag ? ' drag' : ''}`} style={{ '--x': `${x}%` }}
              onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
              {b.url ? <img className="after" src={b.url} alt={b.aria} draggable={false} /> : <span className="nv-pg-skel fill" />}
              <div className="before" aria-hidden={!a.url}>
                {a.url ? <img src={a.url} alt={a.aria} draggable={false} /> : <span className="nv-pg-skel fill" />}
              </div>
              <span className="hl" aria-hidden="true" />
              <span className="hk" role="slider" tabIndex={0} aria-label={`Wipe between ${a.label} and ${b.label}`}
                aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(x)} aria-valuetext={`${Math.round(x)}% of ${a.label} showing`} onKeyDown={key}>
                <Glyph n="left" size={11} stroke={2.6} /><Glyph n="right" size={11} stroke={2.6} />
              </span>
              <span className="lb l">{a.label}</span>
              <span className="lb r">{b.label}</span>
            </div>
          ) : <p className="nv-pg-cap">One of those photos is no longer there.</p>}
          {/* the mockup's second sentence said "lined up at the shoulders";
              nothing lines them up, so the line says what is true */}
          <p className="nv-pg-cap">Drag the handle across. Same view, each as you took it.</p>
          {c.ask && <AgentAsk who="coach" text={c.asked ? 'Ask Coach to look again' : 'Ask Coach to look at these two'} onClick={c.ask} className="nv-pg-askc" />}
          {c.look && (
            <section className="nv-sum-card nv-pg-c nv-sum-rise" style={{ '--i': 0, '--h': c.coachHue, '--nv-sum-tint': c.coachHue }} aria-label="Coach on these two" aria-live="polite" aria-busy={!!c.look.busy}>
              <div className="nv-pg-hd">
                <span className="nv-pg-tile" style={{ '--h': c.coachHue }} aria-hidden="true"><Glyph n="talk" size={18} stroke={2} /></span>
                <b>Coach</b>
                {c.look.when && <span className="nv-pg-m">{c.look.when}</span>}
              </div>
              {c.look.busy && <><p className="nv-pg-cap">Coach is looking at the two photos.</p><span className="nv-pg-skel w80" /><span className="nv-pg-skel w50" /></>}
              {c.look.error && <p className="nv-pg-cap">Coach could not look. {c.look.error}.</p>}
              {c.look.text && <p className="nv-pg-serif s">{c.look.text}</p>}
              <p className="nv-pg-cap">Coach says what he can see and ties it to your logged sets and weight. He never guesses a body-fat number from a photo.</p>
            </section>
          )}
          <p className="nv-pg-cap">Asking sends these two photos to Claude for this one answer. Nothing is sent until you tap.</p>
        </div>
      </div>
    </div>
  );
}
