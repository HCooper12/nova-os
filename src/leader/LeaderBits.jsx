import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useDictation } from '../useDictation.js';
import { kcls } from './growthModel.js';
import { roll, calm } from './motion.js';

// The Leader's small printed parts (mockup 124): the evidence block, the
// icons the mockup draws from its own sprite, the count that rolls, and the
// say-it row that becomes a field when he taps it.

export function Blk({ s, k = 'landed', id, of, className = '', style }) {
  return <i className={`blk ${kcls(k)} s-${s}${className ? ` ${className}` : ''}`} data-id={id || undefined} data-of={of || undefined} style={style} />;
}
export const NoneBlk = () => <i className="blk none" />;

export const Chev = () => (
  <svg viewBox="0 0 8 13" aria-hidden="true"><path d="M1.5 1.5l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
export const Tick = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3L13 4.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
export const Cross = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
);
export const Mic = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="5.5" y="1.5" width="5" height="8.5" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.7" /><path d="M3 7.5a5 5 0 0010 0M8 12.5v2" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></svg>
);
export const LR = () => (
  <svg viewBox="0 0 16 12" aria-hidden="true"><path d="M5 2L1.5 6 5 10M11 2l3.5 4-3.5 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
export const Send = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 13V3M3.5 7.5L8 3l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>
);

/**
 * The count that rolls (A). It owns its own DOM, so a roll mid-flight can
 * never fight React. `held` keeps the old number on screen (a block still
 * in the air); when it lets go, the number rolls to the new one.
 */
export function Odo({ n, held = false }) {
  const ref = useRef(null);
  const shown = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (shown.current == null) { el.innerHTML = `<span>${n}</span>`; shown.current = n; return; }
    if (held || shown.current === n) return;
    const was = shown.current;
    shown.current = n;
    if (was > 0 && n > 0 && !calm()) roll(el, was, n, 0);
    else el.innerHTML = `<span>${n}</span>`;
  }, [n, held]);
  return <span className="odo" ref={ref} />;
}

/**
 * The say-it row (the mockup's .mic): at rest it is the row exactly as drawn;
 * a tap opens a field in it, typed or spoken (the house dictation where it
 * works). The words go with whatever he taps next.
 */
export function SayRow({ label, value, onChange, style, poke = 0 }) {
  const [open, setOpen] = useState(!!value);
  // a Save with nothing said yet opens the field instead
  const [seenPoke, setSeenPoke] = useState(poke);
  if (poke !== seenPoke) { setSeenPoke(poke); if (!open) setOpen(true); }
  const box = useRef(null);
  const valRef = useRef(value);
  valRef.current = value;
  const dict = useDictation(() => valRef.current || '', (t) => onChange(t), null);
  useEffect(() => { if (open) box.current?.focus({ preventScroll: true }); }, [open, poke]);
  if (!open) {
    return <button className="mic" type="button" style={style} onClick={() => setOpen(true)}><Mic />{label}</button>;
  }
  return (
    <div className={`mic${dict.on ? ' on' : ''}`} style={{ ...style, cursor: 'text' }} onClick={() => box.current?.focus()}>
      <button type="button" aria-label={dict.on ? 'Stop listening' : 'Speak it'} aria-pressed={dict.on}
        onClick={(e) => { e.stopPropagation(); if (dict.supported) dict.toggle(); else box.current?.focus(); }}
        style={{ appearance: 'none', border: 0, background: 'none', padding: 0, display: 'grid', placeItems: 'center', cursor: 'pointer', color: 'inherit' }}><Mic /></button>
      <textarea ref={box} rows={1} value={value} placeholder={label} aria-label={label}
        onChange={(e) => onChange(e.target.value)}
        onInput={(e) => { const t = e.currentTarget; t.style.height = 'auto'; t.style.height = `${Math.min(140, t.scrollHeight)}px`; }} />
    </div>
  );
}
