// MOCKUP 144's PARTS (approved 20 Dec 2026, "profoundly better"): the glass
// circle that holds a glyph, the label a HOLD shows, and the menu a + or a ⋯
// grows into. One of each for the whole app, so a + is the same + on every
// screen.
//
// HOLD TO SEE WHAT IT DOES (his addition on approving: "ensure I can hold the
// buttons to find out what it does just in case I forget or aren't sure what
// a symbol means"). Apple's own answer is the Large Content Viewer: hold a
// bar item and a card shows its symbol and its name. Here: hold any glass
// circle for the house's 480 ms and a glass label rises above the finger with
// the glyph and its words. Letting go after it shows does NOTHING (the hook
// swallows the trailing click), so finding out is never also doing. A tap
// still acts at once. On the Mac a resting pointer shows the same label.

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Interactive } from './Interactive.jsx';
import { Glyph } from './Glyph.jsx';
import { haptic } from './haptics.js';
import { finderOf } from './glassMarks.js';

const reduced = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const HOVER_MS = 650;
const stop = (e) => e.stopPropagation();

// ------------------------------------------------------------ the label --
// One label on screen at a time, owned here rather than by each button, so a
// second hold replaces the first instead of stacking.
let showLabel = () => {};
let hideLabel = () => {};

export function HoldLabelHost() {
  const [lab, setLab] = useState(null); // { text, glyph, rect, key }
  const [phase, setPhase] = useState('out');
  const timer = useRef(0);
  const shown = useRef(null);
  useEffect(() => {
    showLabel = (l) => {
      clearTimeout(timer.current);
      shown.current = l;
      setLab({ ...l, key: Date.now() });
      setPhase('pre');
      requestAnimationFrame(() => requestAnimationFrame(() => setPhase('in')));
      // a right-click (the Mac's hold) has no release to wait for
      timer.current = setTimeout(() => hideLabel(), l.stay || 2600);
    };
    hideLabel = () => {
      clearTimeout(timer.current);
      setPhase((p) => (p === 'out' ? p : 'out'));
      timer.current = setTimeout(() => setLab(null), 170);
    };
    const up = () => hideLabel();
    // a scroll elsewhere (a rail easing, a list loading) leaves it; a scroll
    // that carries the button away takes the label with it
    const moved = () => {
      const l = shown.current;
      const r = l?.el?.getBoundingClientRect?.();
      if (!r || Math.abs(r.top - l.rect.top) > 4 || Math.abs(r.left - l.rect.left) > 4) hideLabel();
    };
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    window.addEventListener('scroll', moved, true);
    return () => {
      showLabel = () => {}; hideLabel = () => {};
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
      window.removeEventListener('scroll', moved, true);
    };
  }, []);
  const ref = useRef(null);
  const [pos, setPos] = useState(null);
  useLayoutEffect(() => {
    if (!lab || !ref.current) return;
    const w = ref.current.offsetWidth; const h = ref.current.offsetHeight;
    const r = lab.rect; const vw = window.innerWidth;
    const cx = r.left + r.width / 2;
    const left = Math.max(12, Math.min(vw - 12 - w, cx - w / 2));
    // above the finger; below the button when the top of the screen is too near
    const above = r.top - 12 - h > 56;
    const top = above ? r.top - 12 - h : r.bottom + 12;
    setPos({ left, top, ox: cx - left, oy: above ? h + 12 : -12 });
  }, [lab]);
  if (!lab) return null;
  return createPortal(
    <div ref={ref} className={`nv-hl ${phase}${reduced() ? ' rm' : ''}`} role="status" aria-live="polite"
      style={pos ? { left: pos.left, top: pos.top, transformOrigin: `${pos.ox}px ${pos.oy}px` } : { left: -999, top: -999 }}>
      {lab.glyph && <span className="nv-hl-g"><Glyph n={lab.glyph} size={20} /></span>}
      <span>{lab.text}</span>
    </div>,
    document.body,
  );
}

/** Hold-to-name for any element (the glass circle uses it; so can a chip):
 *  spread the result onto an Interactive alongside its onClick. */
export function useHoldLabel(text, glyph) {
  const hover = useRef(0);
  const at = (el) => el?.getBoundingClientRect?.();
  return {
    'data-nv-hold': '',
    // the hold is this control's, not the row's or card's around it
    onPointerDown: (e) => { e.stopPropagation(); clearTimeout(hover.current); },
    onLongPress: ({ target }) => { const rect = at(target); if (!rect || !text) return; haptic('tick'); showLabel({ text, glyph, rect, el: target }); },
    onPointerEnter: (e) => {
      if (e.pointerType !== 'mouse' || !text) return;
      const el = e.currentTarget;
      clearTimeout(hover.current);
      hover.current = setTimeout(() => { const rect = at(el); if (rect) showLabel({ text, glyph, rect, el, stay: 4000 }); }, HOVER_MS);
    },
    onPointerLeave: (e) => { if (e.pointerType === 'mouse') { clearTimeout(hover.current); hideLabel(); } },
  };
}

// ----------------------------------------------------- the glass circle --
/** A glyph in the house glass (.nv-rp-fab's material). 44 pt to the finger
 *  whatever its drawn size. `label` is what VoiceOver reads AND what a hold
 *  shows, so write it as words he would say: "Swap Meal 1", "Not now". */
export function GlassButton({ glyph, label, onClick, size = 36, disabled, className = '', style, haptic: hapticWord = 'tick', turn, btnRef, ...rest }) {
  const hold = useHoldLabel(label, glyph);
  return (
    <Interactive as="button" type="button" ref={btnRef}
      className={`nv-gb s${size}${disabled ? ' dim' : ''}${turn ? ' turn' : ''} ${className}`}
      onClick={disabled ? undefined : onClick} aria-label={label} aria-disabled={disabled || undefined}
      haptic={disabled ? undefined : hapticWord} activeStyle={{ transform: 'scale(.94)' }} focusStyle={{}}
      style={style} {...hold} {...rest}>
      <Glyph n={glyph} size={Math.round(size / 2)} />
    </Interactive>
  );
}

// ------------------------------------------------------ the growing menu --
/** The menu a + or a ⋯ grows into (frame 3 of mockup 144). `items`:
 *  { key, label, sub?, glyph, hue? (a coloured tile: an ADD menu, the colour
 *  of what it makes), danger? (red, at the foot), run }. A managing menu
 *  passes no hue and gets plain glyphs. */
export function GrowMenu({ open, onClose, anchor, items, label, glyph = 'more', turn = false, width = 252 }) {
  const [shown, setShown] = useState(false);
  const [phase, setPhase] = useState('pre');
  const [geo, setGeo] = useState(null);
  const panel = useRef(null);
  const closeT = useRef(0);

  useLayoutEffect(() => {
    clearTimeout(closeT.current);
    if (open && anchor) {
      const r = anchor.getBoundingClientRect();
      const vw = window.innerWidth; const vh = window.innerHeight;
      const w = Math.min(width, vw - 24);
      const cx = r.left + r.width / 2; const cy = r.top + r.height / 2;
      const left = cx > vw / 2 ? Math.max(12, r.right - w) : Math.min(vw - 12 - w, r.left);
      const estH = 12 + items.length * 52;
      const below = r.bottom + 8 + estH < vh - 96 || r.top - 8 - estH < 56;
      setGeo({ r, left, w, top: below ? r.bottom + 8 : null, bottom: below ? null : vh - r.top + 8, ox: cx - left, oy: below ? cy - (r.bottom + 8) : null, below, cyFromBottom: below ? null : (vh - r.top + 8) - (vh - cy) });
      setShown(true);
      setPhase('pre');
      haptic('tick');
      requestAnimationFrame(() => requestAnimationFrame(() => setPhase('in')));
    } else if (shown) {
      setPhase('out');
      closeT.current = setTimeout(() => { setShown(false); anchor?.focus?.({ preventScroll: true }); }, 200);
    }
    return () => clearTimeout(closeT.current);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return undefined;
    const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); onClose(); } };
    document.addEventListener('keydown', key);
    const t = setTimeout(() => panel.current?.querySelector('[role="menuitem"]')?.focus({ preventScroll: true }), 60);
    return () => { document.removeEventListener('keydown', key); clearTimeout(t); };
  }, [open, onClose]);

  if (!shown || !geo) return null;
  const rm = reduced();
  // the menu lives at the page's root, outside the screen that set its
  // colours (Fuel's --nv-fs-* live on .nv-fs): read a token where the button is
  const hueAt = (h) => {
    const m = /^var\((--[\w-]+)\)$/.exec(h || '');
    return m && anchor ? (getComputedStyle(anchor).getPropertyValue(m[1]).trim() || h) : h;
  };
  const plain = items.filter((i) => !i.danger);
  const danger = items.filter((i) => i.danger);
  const origin = geo.below ? `${geo.ox}px ${geo.oy}px` : `${geo.ox}px calc(100% + ${geo.r.height / 2 + 8}px)`;
  const row = (it, i) => (
    <Interactive key={it.key || it.label} as="div" role="menuitem" tabIndex={-1} className={`nv-gm-i${it.danger ? ' danger' : ''}`}
      style={{ '--i': i }} haptic={it.danger ? 'warn' : 'tick'} activeStyle={{ background: 'rgba(255,255,255,.08)' }} focusStyle={{}}
      onClick={() => { onClose(); it.run?.(); }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClose(); it.run?.(); }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const all = [...panel.current.querySelectorAll('[role="menuitem"]')];
          const k = all.indexOf(e.currentTarget) + (e.key === 'ArrowDown' ? 1 : -1);
          all[(k + all.length) % all.length]?.focus();
        }
      }}>
      {it.hue
        ? <span className="nv-gm-t" style={{ '--a': hueAt(it.hue) }}><Glyph n={it.glyph} size={16} stroke={2.2} /></span>
        : <span className="nv-gm-g"><Glyph n={it.glyph} size={19} stroke={2} /></span>}
      <span className="nv-gm-l">{it.label}{it.sub && <small>{it.sub}</small>}</span>
    </Interactive>
  );
  return createPortal(
    // React carries a portal's events up ITS tree, not the page's: without
    // this, a press in the menu reaches whatever holds the button (a sheet's
    // drag zone, a row's swipe, a card's tap) as if it landed there
    <div className={`nv-gm-root ${phase}${rm ? ' rm' : ''}`}
      onPointerDown={stop} onPointerUp={stop} onClick={stop} onTouchStart={stop}
      // Escape closes the MENU and goes no further (a sheet under it stays open)
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); onClose(); } }}>
      <div className="nv-gm-scrim" onClick={onClose} aria-hidden="true" />
      {/* the button itself, lit above the dim; a + turns into × */}
      <button type="button" className={`nv-gb s${Math.round(geo.r.width)} nv-gm-lit${turn ? ' turn' : ''}`} aria-label={`Close ${label}`} onClick={onClose}
        style={{ left: geo.r.left, top: geo.r.top, width: geo.r.width, height: geo.r.height }}>
        <Glyph n={glyph} size={Math.round(geo.r.width / 2)} />
      </button>
      <div ref={panel} className="nv-gm" role="menu" aria-label={label}
        style={{ left: geo.left, width: geo.w, top: geo.top ?? undefined, bottom: geo.bottom ?? undefined, transformOrigin: origin }}>
        {plain.map(row)}
        {danger.length > 0 && <div className="nv-gm-gap" aria-hidden="true" />}
        {danger.map((it, i) => row(it, plain.length + i))}
      </div>
    </div>,
    document.body,
  );
}

/** A glass + or ⋯ that owns its menu. One item and `direct`: the button does
 *  that one thing straight away, as the rule says (no menu of one). */
export function MenuButton({ glyph = 'more', label, items, size = 36, width, style, className, direct }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const list = (items || []).filter(Boolean);
  if (!list.length) return null;
  if (direct && list.length === 1) return <GlassButton glyph={glyph} label={list[0].label} onClick={list[0].run} size={size} style={style} className={className} />;
  return (
    <>
      <GlassButton btnRef={ref} glyph={glyph} label={label} size={size} style={style} className={className}
        onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open} />
      <GrowMenu open={open} onClose={() => setOpen(false)} anchor={ref.current} items={list} label={label} glyph={glyph} turn={glyph === 'plus'} width={width} />
    </>
  );
}

// ------------------------------------------------------ an agent's chip --
/** Asking an agent wears that agent's colour and mark (mockup 144, Last
 *  worked): the Coach coral, the Researcher blue, and so on, from the same
 *  table the glass marks use. `text` is the short question on the chip;
 *  `label` the whole ask, for VoiceOver and a hold. */
export function AgentAsk({ who = 'coach', text, label, onClick, className = '', style }) {
  const f = finderOf(who);
  const hold = useHoldLabel(label || text, 'talk');
  return (
    <Interactive as="button" type="button" className={`nv-ask ${className}`} style={{ '--h': f.hue, ...style }}
      onClick={onClick} aria-label={label || text} haptic="tick" activeStyle={{ transform: 'scale(.97)' }} focusStyle={{}} {...hold}>
      <i aria-hidden="true"><Glyph n="talk" size={13} stroke={2.3} /></i>
      <span>{text}</span>
    </Interactive>
  );
}

// ------------------------------------------------------ going somewhere --
/** Going somewhere (mockup 144's rule): the words in grey and a grey
 *  chevron, never a blue word, so blue is left to the main button. */
export function GoLink({ children, onClick, label, count, className = '', style }) {
  return (
    <Interactive as="span" role="link" className={`nv-go${count ? ' n' : ''} ${className}`} style={style}
      onClick={onClick} aria-label={label} haptic="tick" activeStyle={{ opacity: 0.6 }} focusStyle={{}}>
      {children}<Glyph n="right" size={13} stroke={2.4} />
    </Interactive>
  );
}
