// THE DRESS LAYER (mockup 151 version 2; design/OWN-ACCORD-PLAN.md 6.4).
//
// <Dress look={spec} phase="arriving|up|coming-down|off" onDown={...} />
// Mounted ONCE at the app root. It hangs the lights in its own fixed layer
// and places every other part into the furniture the app marks with
// data-dress hooks (README.md in this folder lists them). It never touches
// his saved look: everything it sets on <html> is removed when it comes down.
//
// Choreography (times as approved):
//   arriving     the night fades in, the lights switch on one by one from
//                0.35 s; the furniture waits. The app's own arrival moment
//                plays meanwhile (not this layer's). When that moment settles,
//                call settle() (a ref) or set momentSettled: 0.35 s later the
//                decorations spring onto the furniture and the palette swaps.
//   up           dressed and held. Entering 'up' from 'off' or 'coming-down'
//                is Undo: everything goes back at once, with no arrival.
//   coming-down  bulbs out right to left, parts lift away, palette back at
//                0.6 s, done at about 1.15 s, then onDown().
//   off          nothing drawn, nothing set.
// Reduced motion (the OS setting, or reducedMotion): dressed and still, one fade.
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { validateLook } from './spec.js';
import { paletteVars } from './kit.js';
import { DressDefs, Lights, Backdrop, Topper, Garland, CardTrim, HeadlineLeaf } from './parts.jsx';
import './dress.css';

const SETTLE_DELAY = 350;   // the moment settles; the decorations follow 0.35 s later
const SETTLE_DONE = 2500;   // the last decoration (the bauble's swing) has landed
const RETURN_DONE = 2200;   // Undo's put-back has landed
const DOWN_PALETTE = 600;   // the palette returns
const DOWN_DONE = 1150;     // the take-down is over

// The hooks, and the host each gets.
const HOOKS = [
  { kind: 'sky', sel: '[data-dress~="sky"]', tag: 'div', cls: 'nvd-host nvd-sky nvd-dz' },
  { kind: 'core', sel: '[data-dress~="core"]', tag: 'div', cls: 'nvd-host nvd-topper nvd-furn nvd-dz' },
  { kind: 'tabbar', sel: '[data-dress~="tabbar"]', tag: 'div', cls: 'nvd-host nvd-garl nvd-furn nvd-dz' },
  { kind: 'card', sel: '[data-dress~="card"]', tag: 'span', cls: 'nvd-host nvd-cardhost' },
  { kind: 'headline', sel: '[data-dress~="headline"]', tag: 'span', cls: 'nvd-host nvd-fx nvd-g nvd-furn nvd-dz' },
  { kind: 'standfirst', sel: '[data-dress~="standfirst"]', tag: 'span', cls: 'nvd-host nvd-fx nvd-s nvd-furn nvd-dz' },
];

const textOf = (el) => [...el.childNodes].filter((n) => !(n.nodeType === 1 && n.classList.contains('nvd-host'))).map((n) => n.textContent).join('');

function initialMode(phase) {
  return phase === 'arriving' ? 'arriving' : phase === 'up' ? 'up' : 'off';
}

export function Dress({ look: spec, phase = 'off', onDown, onSettled, onRefused, momentSettled = false, reducedMotion, zTop, zEdge, ref }) {
  const specKey = spec ? JSON.stringify(spec) : '';
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const look = useMemo(() => (spec ? validateLook(spec) : { refused: ['no look'] }), [specKey]);
  const L = look.look || null;
  useEffect(() => { if (spec && look.refused) onRefused?.(look.refused); }, [spec, look, onRefused]);

  const [mode, setModeState] = useState(() => (L ? initialMode(phase) : 'off'));
  const [pal, setPalState] = useState(() => !!L && phase === 'up');
  const modeRef = useRef(mode);
  // A transition writes <html>'s attribute at once, in the same task as the
  // call (settle(), a timer), so the CSS starts on the very next frame rather
  // than after a React render; the state follows for the render itself.
  const setMode = (m) => {
    modeRef.current = m;
    const root = document.documentElement;
    if (m !== 'off' && root.hasAttribute('data-nv-dress')) root.setAttribute('data-nv-dress', m);
    setModeState(m);
  };
  const setPal = (p) => {
    const root = document.documentElement;
    if (root.hasAttribute('data-nv-dress')) { if (p) root.setAttribute('data-nv-dress-pal', ''); else root.removeAttribute('data-nv-dress-pal'); }
    setPalState(p);
  };
  const timers = useRef([]);
  const prevPhase = useRef(phase);
  const cb = useRef({ onDown, onSettled });
  cb.current = { onDown, onSettled };

  const clear = () => { for (const t of timers.current) clearTimeout(t); timers.current = []; };
  const later = (ms, fn) => timers.current.push(setTimeout(fn, ms));

  const settle = useCallback(() => {
    if (modeRef.current !== 'arriving') return false;
    clear();
    setMode('settling');
    later(SETTLE_DELAY, () => setPal(true));
    later(SETTLE_DONE, () => { setMode('up'); cb.current.onSettled?.(); });
    return true;
  }, []);
  useImperativeHandle(ref, () => ({ settle }), [settle]);

  // the phase machine
  useEffect(() => {
    const prev = prevPhase.current;
    prevPhase.current = phase;
    if (!L) { clear(); setMode('off'); setPal(false); return; }
    if (phase === 'arriving') {
      if (modeRef.current === 'arriving' || modeRef.current === 'settling') return;
      clear(); setMode('arriving'); setPal(false);
    } else if (phase === 'up') {
      if (modeRef.current === 'arriving') { settle(); return; }
      if (modeRef.current === 'settling' || (modeRef.current === 'up' && prev === 'up')) return;
      clear();
      if (prev === 'off' || prev === 'coming-down') {
        setMode('returning'); setPal(true);
        later(RETURN_DONE, () => setMode('up'));
      } else { setMode('up'); setPal(true); }
    } else if (phase === 'coming-down') {
      if (modeRef.current === 'off' || modeRef.current === 'down') return;
      clear(); setMode('down'); setPal(true);
      later(DOWN_PALETTE, () => setPal(false));
      later(DOWN_DONE, () => { setMode('off'); cb.current.onDown?.(); });
    } else {
      clear(); setMode('off'); setPal(false);
    }
  }, [phase, L, settle]);
  useEffect(() => () => clear(), []);
  useEffect(() => { if (momentSettled && mode === 'arriving') settle(); }, [momentSettled, mode, settle]);

  // reduced motion: his OS setting, unless the prop says otherwise
  const [osReduced, setOsReduced] = useState(() => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return undefined;
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setOsReduced(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  const rm = reducedMotion ?? osReduced;

  const live = mode !== 'off' && !!L;

  // the root attributes and the palette's custom properties
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (!live) return undefined;
    root.setAttribute('data-nv-dress', mode);
    if (rm) root.setAttribute('data-nv-dress-rm', ''); else root.removeAttribute('data-nv-dress-rm');
    if (pal) root.setAttribute('data-nv-dress-pal', ''); else root.removeAttribute('data-nv-dress-pal');
    return undefined;
  }, [live, mode, rm, pal]);
  useLayoutEffect(() => {
    if (!live) return undefined;
    const root = document.documentElement, vars = paletteVars(L);
    for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
    const hidden = () => { if (document.hidden) root.setAttribute('data-nv-dress-hidden', ''); else root.removeAttribute('data-nv-dress-hidden'); };
    hidden();
    document.addEventListener('visibilitychange', hidden);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      for (const k of Object.keys(vars)) root.style.removeProperty(k);
      for (const a of ['data-nv-dress', 'data-nv-dress-rm', 'data-nv-dress-pal', 'data-nv-dress-hidden']) root.removeAttribute(a);
    };
  }, [live, L]);

  // the furniture: find the hooks, give each a host, keep them through re-renders
  const [hosts, setHosts] = useState([]);
  useLayoutEffect(() => {
    if (!live) return undefined;
    const made = new Map();   // element -> host, per kind
    let raf = 0;
    const scan = () => {
      raf = 0;
      const next = [];
      for (const h of HOOKS) {
        let j = 0;
        for (const el of document.querySelectorAll(h.sel)) {
          const key = `${h.kind}`;
          let byEl = made.get(key);
          if (!byEl) { byEl = new WeakMap(); made.set(key, byEl); }
          let host = byEl.get(el);
          if (!host || host.parentNode !== el) {
            host = document.createElement(h.tag);
            host.className = h.cls;
            host.setAttribute('aria-hidden', 'true');
            host.setAttribute('data-nvd-kind', h.kind);
            el.appendChild(host);
            byEl.set(el, host);
          }
          next.push({ kind: h.kind, el, host, j: j++, day: h.kind === 'card' && el.matches('[data-dress~="day"]'), text: h.kind === 'headline' || h.kind === 'standfirst' ? textOf(el) : '' });
        }
      }
      setHosts((old) => (old.length === next.length && old.every((o, i) => o.host === next[i].host && o.text === next[i].text && o.j === next[i].j) ? old : next));
    };
    scan();
    const mo = new MutationObserver((recs) => {
      // our own hosts changing is not news
      if (recs.every((r) => r.target.nodeType === 1 && r.target.closest?.('.nvd-host, .nvd-layer'))) return;
      if (!raf) raf = requestAnimationFrame(scan);
    });
    mo.observe(document.body, { childList: true, subtree: true, characterData: true });
    return () => {
      mo.disconnect();
      if (raf) cancelAnimationFrame(raf);
      for (const n of document.querySelectorAll('.nvd-host')) n.remove();
      setHosts([]);
    };
  }, [live]);

  // the scroll edge: shown while a hooked scroller (or the window) is scrolled
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    if (!live) return undefined;
    const els = [...document.querySelectorAll('[data-dress~="scroll"]')];
    const check = () => setScrolled(window.scrollY > 8 || els.some((e) => e.scrollTop > 8));
    check();
    for (const e of els) e.addEventListener('scroll', check, { passive: true });
    window.addEventListener('scroll', check, { passive: true });
    return () => { for (const e of els) e.removeEventListener('scroll', check); window.removeEventListener('scroll', check); };
  }, [live, hosts]);

  if (!live) return null;
  const vars = {};
  if (zTop != null) vars['--nvd-z-top'] = zTop;
  if (zEdge != null) vars['--nvd-z-edge'] = zEdge;
  return (
    <>
      <DressDefs />
      {scrolled && <div className="nvd-edge" style={vars} aria-hidden="true" />}
      <div className="nvd-layer nvd-dz" style={vars} aria-hidden="true">
        <Lights look={L} />
      </div>
      {hosts.map((h) => createPortal(
        h.kind === 'sky' ? <Backdrop look={L} />
          : h.kind === 'core' ? <Topper look={L} />
            : h.kind === 'tabbar' ? <Garland look={L} />
              : h.kind === 'card' ? <CardTrim look={L} day={h.day} index={h.j} />
                : <HeadlineLeaf text={h.text} />,
        h.host,
        `${h.kind}-${h.j}`,
      ))}
    </>
  );
}

export default Dress;
