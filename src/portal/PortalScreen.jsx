// THE PORTAL (mockup 134, design/PORTAL-STUDY.md): his Mac, in his hand.
//
// Apple's Screen Sharing makes the picture and takes the input; Nova's
// server signs in to it and relays the stream (server/lib/macPortal.js).
// Here noVNC only DECODES the stream into a canvas; everything around it is
// Nova's: the zoom and pan, taps as clicks, the keys a phone keyboard lacks,
// the step he came for, and why it ended. Nova never clicks here. Every
// input is his finger, and the server drops input on a view-only stream.
//
// Gestures (the mockup's "Your fingers on the Mac"): a tap is a click where
// he tapped (the ring shows on touch-down, the click lands on touch-up); a
// drag moves the view; hold then drag drags on the Mac; two fingers scroll
// the Mac; a pinch zooms. A double tap is a double click (never a zoom: that
// would hold every single click for 300 ms to find out).

import { useCallback, useEffect, useRef, useState } from 'react';
import { api, getConnection } from '../api.js';
import { KEYSYM, keysymFor, keysymsFor, endingFor } from './portalKeys.js';
import { fitPose, focusPose, zoomAround, panBy, toFb, keepInView, focusToFb, clampPose } from './portalView.js';
import { MacGlyph, XGlyph, TickGlyph, KeyboardGlyph, ReturnGlyph, LeftGlyph, RightGlyph, FitGlyph, KeyGlyph } from './glyphs.jsx';
import { stepDoneWords, AGENT_HUE, saveReceipt } from './stepFacts.js';
import { PortalOff } from './PortalOff.jsx';
import './portal.css';

const HOLD_MS = 450;
const SLOP = 10;
const WHEEL_STEP = 24;
const POLL_STEP_MS = 2000;
const POLL_STATUS_MS = 5000;
const DONE_HOLD_MS = 1600;
const SENTINEL = '  ';

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const reduced = () => typeof matchMedia === 'function' && (matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.nvCalm === '1');

export function PortalScreen({ p }) {
  const { stepId = null, rect = null, close, toast } = p;
  const [conn] = useState(() => p.conn || getConnection());
  const [phase, setPhase] = useState('checking'); // checking | off | password | connecting | live | ended
  const [status, setStatus] = useState(null);
  const [step, setStep] = useState(null);
  const [done, setDone] = useState(false);
  const [ending, setEnding] = useState(null);
  const [pwError, setPwError] = useState('');
  const [kbd, setKbd] = useState(0);
  const [cmd, setCmd] = useState(false);
  const [grown, setGrown] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [fitted, setFitted] = useState(false);

  const viewRef = useRef(null);
  const layerRef = useRef(null);
  const hostRef = useRef(null);
  const inputRef = useRef(null);
  const ringRef = useRef(null);
  const rfbRef = useRef(null);
  const RFBRef = useRef(null);
  const poseRef = useRef(null);
  const fbRef = useRef(null);
  const focusRef = useRef(null);
  const byHimRef = useRef(false);
  const everLiveRef = useRef(false);
  const lastTapRef = useRef(null);
  const leavingRef = useRef(false);
  const doneRef = useRef(false);
  const cmdRef = useRef(false);
  const kbdRef = useRef(0);
  const G = useRef({ pts: new Map(), mode: null, start: null, hold: null, two: null, last: null });
  const tapsRef = useRef(0);
  const startedRef = useRef(null);

  cmdRef.current = cmd;
  kbdRef.current = kbd;

  /* ------------------------------------------------------------ the view -- */
  const viewSize = () => {
    const r = viewRef.current?.getBoundingClientRect();
    return { w: r?.width || window.innerWidth, h: r?.height || window.innerHeight };
  };
  const avail = () => ({ top: 0, bottom: viewSize().h - kbdRef.current });
  const applyPose = useCallback((pose) => {
    poseRef.current = pose;
    const el = layerRef.current;
    if (el) el.style.transform = `translate3d(${pose.tx}px, ${pose.ty}px, 0) scale(${pose.k})`;
    const fb = fbRef.current;
    if (fb) setFitted(Math.abs(pose.k - fitPose(fb, viewSize()).k) < 0.001);
  }, []);

  /* --------------------------------------------------------- leaving -- */
  const leave = useCallback(() => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    byHimRef.current = true;
    if (startedRef.current) saveReceipt(stepId, { startedAt: startedRef.current, endedAt: new Date().toISOString(), taps: tapsRef.current });
    try { rfbRef.current?.disconnect(); } catch { /* already closed */ }
    try { inputRef.current?.blur(); } catch { /* fine */ }
    setLeaving(true);
    setTimeout(() => close(), reduced() ? 160 : 520);
  }, [close, stepId]);

  /* ------------------------------------------------------- the stream -- */
  const onClosed = useCallback((code) => {
    rfbRef.current = null;
    if (byHimRef.current) return;
    const e = endingFor(code, { everLive: everLiveRef.current });
    if (e.setup) { setPhase('off'); return; }
    if (e.password) { setPwError(e.text); setPhase('password'); return; }
    if (e.silent) { leave(); return; }
    setEnding(e);
    setPhase('ended');
  }, [leave]);

  const connect = useCallback(async (creds = null) => {
    setPhase('connecting');
    setEnding(null);
    let t;
    try {
      t = await api.portalOpen(conn, { stepId, device: 'phone', ...(creds || {}) });
    } catch (e) {
      if (e.status === 409 && e.detail?.needsPassword) { setPhase('password'); return; }
      setEnding({ text: e.message || 'Your Mac could not be opened.', again: true });
      setPhase('ended');
      return;
    }
    let RFB;
    try { RFB = (await import('@novnc/novnc')).default; } catch (e) {
      setEnding({ text: `The viewer did not load (${e.message}).`, again: true });
      setPhase('ended');
      return;
    }
    if (leavingRef.current) return;
    RFBRef.current = RFB;
    const ws = new WebSocket(api.portalSocketUrl(conn, t.ticket, t.path));
    ws.binaryType = 'arraybuffer';
    // our own listener: noVNC's disconnect event does not carry the code
    ws.addEventListener('close', (ev) => onClosed(ev.code));
    let rfb;
    try {
      rfb = new RFB(hostRef.current, ws, { shared: true });
    } catch (e) {
      setEnding({ text: `The viewer could not start (${e.message}).`, again: true });
      setPhase('ended');
      return;
    }
    rfb.scaleViewport = false;
    rfb.clipViewport = false;
    rfb.focusOnClick = false;
    rfb.showDotCursor = false;
    rfbRef.current = rfb;
    rfb.addEventListener('connect', () => {
      everLiveRef.current = true;
      if (!startedRef.current) startedRef.current = new Date().toISOString();
      const canvas = rfb._canvas;
      if (!canvas || !layerRef.current) return;
      canvas.style.pointerEvents = 'none';
      layerRef.current.replaceChildren(canvas);
      const fb = { w: rfb._fbWidth || canvas.width, h: rfb._fbHeight || canvas.height };
      fbRef.current = fb;
      const f = focusToFb(focusRef.current?.focus, focusRef.current?.screen, fb);
      applyPose(f ? focusPose(fb, viewSize(), f) : fitPose(fb, viewSize()));
      setPhase('live');
    });
  }, [conn, stepId, onClosed, applyPose]);

  // the Mac's screen changed size (a display change): keep the view inside it
  useEffect(() => {
    if (phase !== 'live') return undefined;
    const canvas = rfbRef.current?._canvas;
    if (!canvas || typeof ResizeObserver !== 'function') return undefined;
    const ro = new ResizeObserver(() => {
      const rfb = rfbRef.current;
      if (!rfb) return;
      const fb = { w: rfb._fbWidth || canvas.width, h: rfb._fbHeight || canvas.height };
      if (fbRef.current && fb.w === fbRef.current.w && fb.h === fbRef.current.h) return;
      fbRef.current = fb;
      applyPose(fitPose(fb, viewSize()));
    });
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [phase, applyPose]);

  /* ------------------------------------------------------------- boot -- */
  useEffect(() => {
    let gone = false;
    (async () => {
      let s;
      try { s = await api.portalStatus(conn); } catch (e) {
        if (!gone) { setEnding({ text: e.message || 'Your Mac did not answer.', again: true }); setPhase('ended'); }
        return;
      }
      if (gone) return;
      setStatus(s);
      if (s.sharing === 'off') { setPhase('off'); return; }
      if (stepId) {
        try {
          const r = await api.portalStepOpen(conn, stepId);
          if (gone) return;
          setStep(r.step);
          focusRef.current = { focus: r.focus, screen: r.screen };
        } catch (e) {
          // the step is already done, or its window could not open: the Mac
          // still opens, and he hears why the step line is missing
          if (!gone && e.message) toast?.(e.message);
        }
      }
      if (!gone) connect();
    })();
    return () => { gone = true; byHimRef.current = true; try { rfbRef.current?.disconnect(); } catch { /* closed */ } };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // the grow out of the card it came from (two frames, so the start is
  // painted). Not while it asks (checking, the password): then the screen he
  // came from stays, dimmed, under the sheet (mockup 134 frame 9)
  const bare = phase === 'checking' || phase === 'password';
  useEffect(() => {
    if (grown || bare) return undefined;
    let a = 0;
    a = requestAnimationFrame(() => { a = requestAnimationFrame(() => setGrown(true)); });
    return () => cancelAnimationFrame(a);
  }, [grown, bare]);

  /* ---------------------------------- the step, watched by the server -- */
  useEffect(() => {
    if (phase !== 'live') return undefined;
    const ivs = [];
    if (stepId) {
      ivs.push(setInterval(async () => {
        if (doneRef.current) return;
        try {
          const { steps } = await api.portalSteps(conn);
          const s = (steps || []).find((x) => x.id === stepId);
          if (!s) return;
          setStep(s);
          if (s.status === 'done') {
            doneRef.current = true;
            setDone(true);
            setTimeout(() => leave(), DONE_HOLD_MS);
          }
        } catch { /* the next tick tries again */ }
      }, POLL_STEP_MS));
    }
    ivs.push(setInterval(async () => {
      try { setStatus(await api.portalStatus(conn)); } catch { /* keep the last */ }
    }, POLL_STATUS_MS));
    return () => ivs.forEach(clearInterval);
  }, [phase, stepId, conn, leave]);

  /* ---------------------------------------------------------- the keys -- */
  const press = useCallback((sym, { withCmd = false } = {}) => {
    const rfb = rfbRef.current;
    if (!rfb || sym == null) return;
    if (withCmd) rfb.sendKey(KEYSYM.cmd, null, true);
    rfb.sendKey(sym, null, true);
    rfb.sendKey(sym, null, false);
    if (withCmd) rfb.sendKey(KEYSYM.cmd, null, false);
  }, []);
  const typeText = useCallback((text) => {
    for (const sym of keysymsFor(text)) {
      const withCmd = cmdRef.current;
      press(sym, { withCmd });
      if (withCmd) { cmdRef.current = false; setCmd(false); }
    }
  }, [press]);
  const tapKey = (sym) => {
    const withCmd = cmdRef.current;
    press(sym, { withCmd });
    if (withCmd) { cmdRef.current = false; setCmd(false); }
  };

  // his phone keyboard: a hidden field that never keeps what he types
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return undefined;
    const before = (e) => {
      const t = e.inputType || '';
      if (t === 'insertCompositionText') return;
      if (t === 'insertText' || t === 'insertReplacementText' || t === 'insertFromPaste') {
        e.preventDefault();
        typeText(e.data || e.dataTransfer?.getData('text') || '');
      } else if (t.startsWith('deleteContentBackward') || t === 'deleteWordBackward') {
        e.preventDefault();
        tapKey(KEYSYM.backspace);
      } else if (t === 'insertLineBreak' || t === 'insertParagraph') {
        e.preventDefault();
        tapKey(KEYSYM.ret);
      }
    };
    const input = () => {
      // whatever got past beforeinput (a finished composition): send, reset
      const v = el.value;
      if (v === SENTINEL) return;
      const added = v.startsWith(SENTINEL) ? v.slice(SENTINEL.length) : v.trim();
      if (added) typeText(added);
      el.value = SENTINEL;
    };
    el.addEventListener('beforeinput', before);
    el.addEventListener('input', input);
    return () => { el.removeEventListener('beforeinput', before); el.removeEventListener('input', input); };
  }); // re-bound each render so the handlers see this render's helpers

  const onKeyDown = (e) => {
    // a hardware keyboard (the iPad) sends named keys
    const named = { Escape: KEYSYM.esc, Tab: KEYSYM.tab, ArrowLeft: KEYSYM.left, ArrowRight: KEYSYM.right, ArrowUp: KEYSYM.up, ArrowDown: KEYSYM.down };
    if (named[e.key]) { e.preventDefault(); press(named[e.key], { withCmd: e.metaKey }); return; }
    if (e.metaKey && e.key.length === 1) { e.preventDefault(); press(keysymFor(e.key), { withCmd: true }); }
  };

  // the keyboard's height, from the visual viewport (iOS shrinks it)
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return undefined;
    const on = () => {
      const h = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      setKbd(h > 80 ? Math.round(h) : 0);
    };
    vv.addEventListener('resize', on);
    vv.addEventListener('scroll', on);
    return () => { vv.removeEventListener('resize', on); vv.removeEventListener('scroll', on); };
  }, []);
  useEffect(() => {
    const fb = fbRef.current;
    const pose = poseRef.current;
    if (!fb || !pose) return;
    const v = viewSize();
    const a = avail();
    const y = lastTapRef.current?.y;
    applyPose(kbd && y != null ? keepInView(pose, y, fb, v, a) : clampPose(pose, fb, v, a));
  }, [kbd]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleKeyboard = () => {
    const el = inputRef.current;
    if (!el) return;
    if (document.activeElement === el) el.blur();
    else { el.value = SENTINEL; el.focus({ preventScroll: true }); }
  };
  const toggleFit = () => {
    const fb = fbRef.current;
    const pose = poseRef.current;
    if (!fb || !pose) return;
    const v = viewSize();
    if (fitted) {
      const f = focusToFb(focusRef.current?.focus, focusRef.current?.screen, fb);
      const c = lastTapRef.current ? toFb(pose, lastTapRef.current.x, lastTapRef.current.y, fb) : null;
      applyPose(f ? focusPose(fb, v, f) : focusPose(fb, v, c ? { x: c.x - 1, y: c.y - 1, w: 2, h: 2 } : { x: fb.w / 2 - 1, y: fb.h / 2 - 1, w: 2, h: 2 }));
    } else applyPose(fitPose(fb, v));
  };

  /* ------------------------------------------------------- the fingers -- */
  const local = (e) => {
    const r = viewRef.current.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const pointer = (f, mask) => {
    const rfb = rfbRef.current;
    const R = RFBRef.current;
    if (!rfb || !R?.messages || !rfb._sock) return;
    R.messages.pointerEvent(rfb._sock, f.x, f.y, mask);
  };
  const ring = (pt, mode) => {
    const el = ringRef.current;
    if (!el) return;
    el.style.left = `${pt.x}px`;
    el.style.top = `${pt.y}px`;
    el.className = `nv-pt-ring ${mode}`;
    if (mode === 'go') { void el.offsetWidth; el.classList.add('run'); }
  };
  const onDown = (e) => {
    if (phase !== 'live' || !fbRef.current) return;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* fine */ }
    const g = G.current;
    const pt = local(e);
    g.pts.set(e.pointerId, pt);
    if (g.pts.size === 1) {
      g.mode = 'pending';
      g.start = { ...pt, pose: poseRef.current };
      ring(pt, 'press');
      clearTimeout(g.hold);
      g.hold = setTimeout(() => {
        if (g.mode !== 'pending') return;
        g.mode = 'hold';
        const f = toFb(poseRef.current, pt.x, pt.y, fbRef.current);
        g.last = f;
        pointer(f, 0);
        pointer(f, 1);
        tapsRef.current += 1;
        ring(pt, 'hold');
      }, HOLD_MS);
    } else if (g.pts.size === 2) {
      clearTimeout(g.hold);
      if (g.mode === 'hold' && g.last) pointer(g.last, 0);
      const [a, b] = [...g.pts.values()];
      g.mode = 'two';
      g.two = { d0: Math.max(1, dist(a, b)), m0: mid(a, b), pose0: poseRef.current, decided: null, lastMid: mid(a, b), accY: 0, accX: 0 };
      ring(pt, 'off');
    }
  };
  const onMove = (e) => {
    const g = G.current;
    if (!g.pts.has(e.pointerId)) return;
    const pt = local(e);
    g.pts.set(e.pointerId, pt);
    const fb = fbRef.current;
    if (!fb) return;
    const v = viewSize();
    if (g.mode === 'pending' && dist(pt, g.start) > SLOP) { clearTimeout(g.hold); g.mode = 'pan'; ring(pt, 'off'); }
    if (g.mode === 'pan') {
      applyPose(panBy(g.start.pose, pt.x - g.start.x, pt.y - g.start.y, fb, v, avail()));
    } else if (g.mode === 'hold') {
      const f = toFb(poseRef.current, pt.x, pt.y, fb);
      g.last = f;
      pointer(f, 1);
      ring(pt, 'hold');
    } else if (g.mode === 'two' && g.pts.size >= 2) {
      const [a, b] = [...g.pts.values()];
      const d = dist(a, b);
      const m = mid(a, b);
      const T = g.two;
      if (!T.decided) {
        if (Math.abs(d / T.d0 - 1) > 0.06) T.decided = 'pinch';
        else if (dist(m, T.m0) > 12) T.decided = 'scroll';
      }
      if (T.decided === 'pinch') {
        const z = zoomAround(T.pose0, d / T.d0, T.m0.x, T.m0.y, fb, v, avail());
        applyPose(panBy(z, m.x - T.m0.x, m.y - T.m0.y, fb, v, avail()));
      } else if (T.decided === 'scroll') {
        T.accY += m.y - T.lastMid.y;
        T.accX += m.x - T.lastMid.x;
        T.lastMid = m;
        const f = toFb(poseRef.current, m.x, m.y, fb);
        // fingers down shows what is above: the wheel's "up" (button 4)
        while (T.accY >= WHEEL_STEP) { pointer(f, 8); pointer(f, 0); T.accY -= WHEEL_STEP; }
        while (T.accY <= -WHEEL_STEP) { pointer(f, 16); pointer(f, 0); T.accY += WHEEL_STEP; }
        while (T.accX >= WHEEL_STEP) { pointer(f, 32); pointer(f, 0); T.accX -= WHEEL_STEP; }
        while (T.accX <= -WHEEL_STEP) { pointer(f, 64); pointer(f, 0); T.accX += WHEEL_STEP; }
      }
    }
  };
  const onUp = (e, cancelled = false) => {
    const g = G.current;
    if (!g.pts.has(e.pointerId)) return;
    const pt = local(e);
    g.pts.delete(e.pointerId);
    const fb = fbRef.current;
    if (g.mode === 'pending') {
      clearTimeout(g.hold);
      if (!cancelled && fb) {
        const s = g.start;
        const f = toFb(poseRef.current, s.x, s.y, fb);
        pointer(f, 0);
        pointer(f, 1);
        pointer(f, 0);
        lastTapRef.current = { x: s.x, y: s.y };
        tapsRef.current += 1;
        ring(s, 'go');
      } else ring(pt, 'off');
      g.mode = null;
    } else if (g.mode === 'hold') {
      if (fb) pointer(toFb(poseRef.current, pt.x, pt.y, fb), 0);
      lastTapRef.current = { x: pt.x, y: pt.y };
      ring(pt, 'off');
      g.mode = null;
    } else if (g.mode === 'pan') {
      g.mode = null;
    } else if (g.mode === 'two' && g.pts.size === 0) {
      g.mode = null;
    }
  };

  /* ------------------------------------------------------------ drawing -- */
  const live = phase === 'live';
  const hue = AGENT_HUE[step?.agent] || 'var(--nv-m-calves)';
  const doneWords = stepDoneWords(step);
  const locked = live && status?.locked === true;
  const keep = (e) => e.preventDefault(); // a key never takes the focus from the keyboard field
  const style = rect ? { '--rt': `${rect.top}px`, '--rl': `${rect.left}px`, '--rr': `${Math.max(0, window.innerWidth - rect.right)}px`, '--rb': `${Math.max(0, window.innerHeight - rect.bottom)}px` } : undefined;

  return (
    <div className={`nv-pt${bare ? ' bare' : ''}${rect ? ' from-card' : ''}${grown && !leaving ? ' grown' : ''}${leaving ? ' leaving' : ''}${kbd ? ' kbd' : ''}`}
      style={{ ...style, '--kbd': `${kbd}px` }} data-edge-page="portal" role="dialog" aria-modal="true" aria-label="Your Mac">
      <div className="nv-pt-view" ref={viewRef}>
        <div className="nv-pt-layer" ref={layerRef} />
        {!live && phase !== 'off' && (
          <div className={`nv-pt-wait${phase === 'checking' || phase === 'connecting' ? ' on' : ''}`} aria-hidden={phase === 'ended' || phase === 'password'}>
            <span className="glyph"><MacGlyph size={28} /></span>
            <span className="bar" />
            <span className="words">{phase === 'connecting' ? 'Opening your Mac…' : phase === 'checking' ? 'Asking your Mac…' : ''}</span>
          </div>
        )}
        <div className="nv-pt-touch" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={(e) => onUp(e)} onPointerCancel={(e) => onUp(e, true)} onContextMenu={(e) => e.preventDefault()} />
        <span className="nv-pt-ring off" ref={ringRef} aria-hidden="true" />
      </div>
      <div ref={hostRef} className="nv-pt-host" aria-hidden="true" />
      <div className="nv-pt-edge top" aria-hidden="true" />
      <div className="nv-pt-edge bot" aria-hidden="true" />

      <div className="nv-pt-top">
        <button type="button" className="nv-pt-gbtn" onClick={leave} aria-label="Close your Mac"><XGlyph /></button>
        <span className={`nv-pt-live${live ? ' on' : ''}`}><i />{live ? 'Live · your Mac' : 'Your Mac'}</span>
      </div>

      {(live || phase === 'connecting') && (
        <div className="nv-pt-foot">
          {locked && !done && !(stepId && step?.status === 'done') && (
            <button type="button" className="nv-pt-step hint" onPointerDown={keep} onClick={toggleKeyboard}>
              <i className="ptag" /><span className="sw"><span className="d1"><span className="what">Your Mac is locked</span><span className="who">Type its password</span></span></span>
            </button>
          )}
          {(!locked || done) && stepId && step && (
            <div className={`nv-pt-step${done ? ' done' : ''}`} style={{ '--h': hue }} role="status">
              <i className="ptag" />
              <span className="sw">
                <span className="d1"><span className="what">{step.title}</span><span className="who"><i />I'm watching</span></span>
                <span className="d2"><span className="tk"><TickGlyph size={15} /></span><span className="what">{doneWords.done}</span>{doneWords.after ? <span className="who">{doneWords.after}</span> : null}</span>
              </span>
            </div>
          )}
          <div className="nv-pt-keys" role="toolbar" aria-label="Keys for your Mac">
            <button type="button" className={`nv-pt-key${kbd ? ' lit' : ''}`} onPointerDown={keep} onClick={toggleKeyboard} aria-label={kbd ? 'Hide the keyboard' : 'Type on your Mac'}><KeyboardGlyph size={19} /></button>
            <button type="button" className="nv-pt-key" onPointerDown={keep} onClick={() => tapKey(KEYSYM.esc)}>esc</button>
            <button type="button" className="nv-pt-key" onPointerDown={keep} onClick={() => tapKey(KEYSYM.tab)}>tab</button>
            <button type="button" className="nv-pt-key" onPointerDown={keep} onClick={() => tapKey(KEYSYM.ret)} aria-label="Return"><ReturnGlyph size={19} /></button>
            <button type="button" className={`nv-pt-key cmd${cmd ? ' lit' : ''}`} onPointerDown={keep} onClick={() => setCmd((c) => !c)} aria-pressed={cmd} aria-label="Command, for the next key">&#8984;</button>
            <button type="button" className="nv-pt-key" onPointerDown={keep} onClick={() => tapKey(KEYSYM.left)} aria-label="Left"><LeftGlyph size={19} /></button>
            <button type="button" className="nv-pt-key" onPointerDown={keep} onClick={() => tapKey(KEYSYM.right)} aria-label="Right"><RightGlyph size={19} /></button>
            <button type="button" className={`nv-pt-key${fitted ? ' lit' : ''}`} onPointerDown={keep} onClick={toggleFit} aria-label={fitted ? 'Go closer' : 'Show the whole screen'}><FitGlyph size={19} /></button>
          </div>
        </div>
      )}
      <input ref={inputRef} className="nv-pt-type" type="text" inputMode="text" autoCapitalize="off" autoComplete="off" autoCorrect="off" spellCheck={false}
        enterKeyHint="go" aria-label="Type on your Mac" defaultValue={SENTINEL} onKeyDown={onKeyDown} />

      {phase === 'off' && <PortalOff onClose={leave} />}
      {phase === 'password' && <PasswordSheet account={status?.account || ''} error={pwError} onCancel={leave} onSubmit={(c) => { setPwError(''); connect(c); }} />}
      {phase === 'ended' && ending && (
        <div className="nv-pt-ended" role="alertdialog" aria-label="Your Mac closed">
          <p>{ending.text}</p>
          <div className="acts">
            {ending.again ? <button type="button" className="nv-pt-sbtn" onClick={() => connect()}><MacGlyph size={17} />Open it again</button> : null}
            <button type="button" className="nv-pt-quiet" onClick={leave}>Close</button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------- the Mac's password, once -- */
function PasswordSheet({ account, error, onCancel, onSubmit }) {
  const [user, setUser] = useState(account || '');
  const [pw, setPw] = useState('');
  const [keep, setKeep] = useState(true);
  useEffect(() => { if (account && !user) setUser(account); }, [account]); // eslint-disable-line react-hooks/exhaustive-deps
  const submit = (e) => {
    e.preventDefault();
    if (!user.trim() || !pw) return;
    onSubmit({ username: user.trim(), password: pw, remember: keep });
  };
  return (
    <>
      <div className="nv-pt-scrim" onClick={onCancel} aria-hidden="true" />
      <form className="nv-pt-sheet" onSubmit={submit} aria-label="Your Mac's password">
        <div className="grab" aria-hidden="true" />
        <div className="sh"><span className="tile"><MacGlyph /></span><h2>Your Mac's password, once</h2></div>
        <p>Apple's Screen Sharing asks for it. I keep it in your Mac's Keychain, never in Nova, and never type it anywhere else.</p>
        {error ? <p className="err" role="alert">{error}</p> : null}
        <div className="fgroup">
          <label className="frow"><span className="k">Account</span>
            <input className="v" name="username" autoComplete="username" autoCapitalize="off" autoCorrect="off" spellCheck={false} value={user} onChange={(e) => setUser(e.target.value)} /></label>
          <label className="frow"><span className="k">Password</span>
            <input className="v pw" name="password" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
            <span className="fill"><KeyGlyph />Passwords</span></label>
        </div>
        <label className="tog">
          <input type="checkbox" switch="" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
          <span>Keep it in my Mac's Keychain<small>Off: I ask every time you open it.</small></span>
        </label>
        <button type="submit" className="nv-pt-sbtn wide" disabled={!user.trim() || !pw}><MacGlyph size={17} />Open your Mac</button>
      </form>
    </>
  );
}
