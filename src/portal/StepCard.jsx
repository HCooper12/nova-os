// THE STEP CARD (mockup 134): one picture of his Mac, the step in his words,
// one button. On the stage it is a code panel (novaMacFacts.stepPanel →
// NovaMac.CodeBody); on Home it is a moment while it waits (gold, like every
// hand that is up). The picture is live: a view-only stream the server will
// not take input on, cropped to the window that needs him, connected only
// while the card is on screen. Done, the picture gives way to the tick and
// the time, and the card stays.

import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { cardPose, focusToFb } from './portalView.js';
import { openPortal, portalConn, portalStatusNow } from './portalBridge.js';
import { AGENT_HUE, stepDoneWords, stepDoneLine, clockOf, waitingFor, readReceipt, receiptLine } from './stepFacts.js';
import { MacGlyph, TickGlyph } from './glyphs.jsx';
import { PortalOff } from './PortalOff.jsx';
import './portal.css';

/* ---------------------------------------------------- the live picture -- */
export function LiveMac({ focus = null, screen = null, live = true }) {
  const boxRef = useRef(null);
  const feedRef = useRef(null);
  const hostRef = useRef(null);
  const [state, setState] = useState('waiting'); // waiting | live | still | none
  const fx = focus ? `${focus.x},${focus.y},${focus.w},${focus.h}` : '';
  useEffect(() => {
    const conn = portalConn();
    if (!conn || !live) { setState(live ? 'none' : 'still'); return undefined; }
    let gone = false;
    let rfb = null;
    let retry = null;
    let seen = true;
    const stop = () => { try { rfb?.disconnect(); } catch { /* closed */ } rfb = null; };
    const start = async () => {
      if (gone || rfb || !seen || document.visibilityState !== 'visible') return;
      let t;
      try { t = await api.portalOpen(conn, { viewOnly: true, device: 'card' }); } catch { if (!gone) setState((s) => (s === 'live' ? 'still' : 'none')); return; }
      let RFB;
      try { RFB = (await import('@novnc/novnc')).default; } catch { if (!gone) setState('none'); return; }
      if (gone || rfb) return;
      const ws = new WebSocket(api.portalSocketUrl(conn, t.ticket, t.path));
      ws.binaryType = 'arraybuffer';
      ws.addEventListener('close', (ev) => {
        rfb = null;
        if (gone) return;
        // a live view ends at 90 s on the server; while he is looking, it goes on
        if (ev.code === 4410 && seen && document.visibilityState === 'visible') { retry = setTimeout(start, 300); return; }
        setState((s) => (s === 'live' ? 'still' : 'none'));
      });
      try { rfb = new RFB(hostRef.current, ws, { shared: true }); } catch { setState('none'); return; }
      rfb.viewOnly = true;
      rfb.scaleViewport = false;
      rfb.clipViewport = false;
      rfb.focusOnClick = false;
      rfb.addEventListener('connect', () => {
        const c = rfb?._canvas;
        const box = boxRef.current;
        if (!c || !box || !feedRef.current) return;
        feedRef.current.replaceChildren(c);
        const fb = { w: rfb._fbWidth || c.width, h: rfb._fbHeight || c.height };
        const r = box.getBoundingClientRect();
        const pose = cardPose(fb, { w: r.width, h: r.height }, focusToFb(focus, screen, fb));
        feedRef.current.style.transform = `translate3d(${pose.tx}px, ${pose.ty}px, 0) scale(${pose.k})`;
        setState('live');
      });
    };
    const io = typeof IntersectionObserver === 'function' ? new IntersectionObserver(([e]) => {
      seen = !!e?.isIntersecting;
      if (seen) start(); else stop();
    }) : null;
    if (io && boxRef.current) io.observe(boxRef.current); else start();
    const vis = () => { if (document.visibilityState === 'visible') start(); else stop(); };
    document.addEventListener('visibilitychange', vis);
    return () => { gone = true; clearTimeout(retry); io?.disconnect(); document.removeEventListener('visibilitychange', vis); stop(); };
  }, [fx, live]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <div className="feed" ref={feedRef} aria-hidden="true" />
      <div ref={hostRef} className="nv-pt-host" aria-hidden="true" />
      {state === 'none' && <span className="none" ref={boxRef}><MacGlyph size={22} />Live once you've opened it</span>}
      {state !== 'none' && <span ref={boxRef} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }} aria-hidden="true" />}
      {state === 'live' && <span className="nv-livep"><i />Live · your Mac</span>}
      {state === 'still' && <span className="nv-livep still"><i />Your Mac</span>}
    </>
  );
}

/* ------------------------------------------- on the stage (a code panel) -- */
export function StepBody({ c, still = false }) {
  const s = c.step || {};
  const picRef = useRef(null);
  const done = s.status === 'done';
  const sharing = portalStatusNow()?.sharing || 'unknown';
  const open = () => openPortal({ stepId: s.id, rect: picRef.current?.getBoundingClientRect() || null });
  if (!done && sharing === 'off') {
    return (
      <div className="nv-step">
        <div className="stitle" style={{ marginTop: 0 }}>{s.title}</div>
        <div className="sbody">{s.where} Screen Sharing is off, so it waits for you at the Mac.</div>
        <PortalOff inline />
      </div>
    );
  }
  const words = stepDoneWords(s);
  const receipt = done ? receiptLine(readReceipt(s.id)) : '';
  return (
    <div className={`nv-step${done ? ' done' : ''}`}>
      <div className="pic" ref={picRef} onClick={done ? undefined : open} role={done ? undefined : 'button'} aria-label={done ? undefined : `Open your Mac: ${s.title}`}>
        <LiveMac focus={s.focus} screen={s.screen} live={!done && !still} />
        <span className="face" aria-hidden={!done}><span className="ft"><TickGlyph size={24} /></span><span className="fw">{words.done} · {clockOf(s.doneAt)}</span></span>
      </div>
      <div className="stitle">{s.title}</div>
      <div className="sbody">{done ? (stepDoneLine(s) || s.where) : s.where}</div>
      <div className="sact">
        {done
          ? (receipt ? <span className="sstat">{receipt}</span> : null)
          : <><button type="button" className="sbtn" onClick={open}><MacGlyph size={17} />Open your Mac</button>{s.then ? <span className="sstat">{s.then}</span> : null}</>}
      </div>
    </div>
  );
}

/* ------------------------------------------------ on Home, while it waits -- */
export function StepMoment({ m, className = '', style = null }) {
  const picRef = useRef(null);
  const open = () => m.open(picRef.current?.getBoundingClientRect() || null);
  return (
    <section className={`nv-stepmo ${className}`} style={{ '--h': AGENT_HUE[m.agent] || 'var(--nv-gold)', ...(style || {}) }} aria-label={`Your Mac: ${m.title}`}>
      <div className="mohd">
        <span className="tile" aria-hidden="true"><MacGlyph size={17} /></span>
        <span className="lab">Your Mac</span>
        <span className="meta">{waitingFor(m.raisedAt)}</span>
      </div>
      {m.sharing === 'off' ? (
        // Screen Sharing off: which step waits first, then the two steps at the Mac
        <>
          <div className="t">{m.title}</div>
          <div className="b">{m.where} Screen Sharing is off, so it waits for you at the Mac.</div>
          <div className="off"><PortalOff inline /></div>
        </>
      ) : (
        <>
          <div className="pic" ref={picRef} onClick={open} role="button" aria-label={`Open your Mac: ${m.title}`}><LiveMac focus={m.focus} screen={m.screen} /></div>
          <div className="t">{m.title}</div>
          <div className="b">{m.line}</div>
        </>
      )}
      {m.sharing !== 'off' && <button type="button" className="go" onClick={open}><MacGlyph size={17} />Open your Mac</button>}
    </section>
  );
}
