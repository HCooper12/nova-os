import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { NovaCore } from './NovaCore.jsx';
import { lineParts, MOMENT_HOLD_MS } from './keepsakeView.js';
import './keepsake.css';

// THE ARRIVAL MOMENT (mockup 150 frames A, B, C, M, N). On a big or marked
// day, the first hello of the day lands as this instead of the island toast:
// Home dims and steps back, Nova's core walks out of his own button, a ring
// of light opens once, the line lands (on Christmas Day the letters light
// like a string of lights and the Southern Cross settles beside the core; on
// his birthday a candle-warm light sweeps the wish and the "!" lights a
// flame), then after 7 seconds from its start, or a tap, it settles in one
// move into the keepsake card on Home. The words are the hello's own, written
// the evening before and checked by code (server/lib/noticing.js); every
// part here is CSS transitions on transform and opacity from the house
// springs, so nothing runs per frame in JS. Reduced motion is frame M: a
// fifth-of-a-second cross-fade, the core already in place, the lights on.

// warm points of starlight round the words, then the Southern Cross (Gacrux,
// Mimosa, Delta, Epsilon, Acrux) to the right of the core: the mockup's own
// positions, measured from the core's top and the screen's centre
const STARS = [[40, 432, .75], [352, 438, .7], [30, 500, .55], [362, 506, .6], [62, 232, .7], [78, 318, .5], [343, 222, 1.05], [317, 258, 1.15], [370, 249, .9], [357, 281, .55], [347, 304, 1.35]]
  .map(([x, y, z]) => [x - 195, y - 205, z]);
const CORE_TOP = 205;
const SETTLE_MS = 1100;
const CAL = <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5.5" width="16" height="14.5" rx="3" /><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" /></svg>;

const root = () => document.documentElement;
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// Where a point drawn inside a scaled element will sit once the element is at
// rest: undo its scale about its origin and its translate. Every transform on
// the way here is a scale and a translate (Home stepping back, the card
// waiting to arrive), so this is exact.
function atRest(p, el) {
  const cs = getComputedStyle(el);
  if (!cs.transform || cs.transform === 'none') return p;
  const m = new DOMMatrixReadOnly(cs.transform);
  const s = m.a || 1;
  const [ox, oy] = cs.transformOrigin.split(' ').map(parseFloat);
  const r = el.getBoundingClientRect();
  const P = { x: r.left + s * ox - m.e, y: r.top + s * oy - m.f };
  return { x: P.x + (p.x - m.e - P.x) / s, y: P.y + (p.y - m.f - P.y) / s };
}
function restRect(el, chain) {
  const r = el.getBoundingClientRect();
  let a = { x: r.left, y: r.top };
  let b = { x: r.right, y: r.bottom };
  for (const anc of chain) { if (anc) { a = atRest(a, anc); b = atRest(b, anc); } }
  return { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y };
}

export function ArrivalMoment({ m, coreStyle, onDone, onSettle, onBegin, lead = 0 }) {
  const ref = useRef(null);
  // pre | dim | in | out. `lead` (ms) is a dressed day's beat (mockup 151):
  // Home dims at once and the lights switch on, and the moment itself begins
  // `lead` later; the hold still counts from the dim (his call: 7 s from the
  // start). Without a lead there is no dim phase, as mockup 150 draws it.
  const [phase, setPhase] = useState('pre');
  const leadRef = useRef(lead); // read once, at the start
  const timers = useRef([]);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  // the moment settling, at the instant it does (7 s or his tap): a dressed
  // day's decorations follow it in (mockup 151)
  const settleCb = useRef(onSettle);
  settleCb.current = onSettle;
  // the instant Home dims: t = 0 of the approved timeline, the clock the
  // lights and the chime keep (they start here, not when this mounts)
  const beginCb = useRef(onBegin);
  beginCb.current = onBegin;
  const big = m.variant === 'xmas' || m.variant === 'bday' ? m.variant : null;
  const parts = lineParts(m.lines);
  const long = m.lines.join(' ').length > 24;

  // before the first frame: walk out of his own button (the dock's Nova)
  useLayoutEffect(() => {
    const el = ref.current;
    const dock = document.querySelector('.nv-sum-nova-orb, .nv-sum-nova, [data-nova-dock-core]');
    const r = dock?.getBoundingClientRect();
    const cx = window.innerWidth / 2; const cy = CORE_TOP + 95;
    if (r && r.width) {
      el.style.setProperty('--fx', `${r.left + r.width / 2 - cx}px`);
      el.style.setProperty('--fy', `${r.top + r.height / 2 - cy}px`);
    } else {
      el.style.setProperty('--fx', '0px');
      el.style.setProperty('--fy', `${window.innerHeight - 60 - cy}px`);
    }
    const id = requestAnimationFrame(() => requestAnimationFrame(() => {
      root().setAttribute('data-nv-moment', 'in');
      beginCb.current?.();
      const beat = leadRef.current > 0 && !reduced() ? leadRef.current : 0;
      setPhase(beat ? 'dim' : 'in');
      if (beat) timers.current.push(setTimeout(() => setPhase((p) => (p === 'dim' ? 'in' : p)), beat));
    }));
    return () => cancelAnimationFrame(id);
  }, []);

  const settle = () => {
    if (phase !== 'in' && phase !== 'dim') return;
    timers.current.forEach(clearTimeout);
    timers.current = [];
    const el = ref.current;
    // the card on Home, where it will rest: the tile and the line
    const main = document.querySelector('main');
    const slot = document.querySelector('.nv-ks-slot');
    const card = slot?.querySelector('.nv-ks-card') || slot;
    const tile = slot?.querySelector('.nv-ks-tile');
    const sent = slot?.querySelector('.nv-ks-sent');
    const text = el.querySelector('.nv-am-text');
    const first = el.querySelector('.nv-am-line .w');
    if (tile && sent && text && first && !reduced()) {
      const chain = [card !== slot ? card : null, main];
      const t = restRect(tile, chain);
      const line = restRect(sent, chain);
      const cx = window.innerWidth / 2; const cy = CORE_TOP + 95;
      el.style.setProperty('--tx', `${t.x + t.w / 2 - cx}px`);
      el.style.setProperty('--ty', `${t.y + t.h / 2 - cy}px`);
      el.style.setProperty('--ts', (26 / 190).toFixed(3));
      const tr = text.getBoundingClientRect();
      const fr = first.getBoundingClientRect();
      const lineEl = el.querySelector('.nv-am-line');
      const k = parseFloat(getComputedStyle(sent).fontSize) / parseFloat(getComputedStyle(lineEl).fontSize);
      el.style.setProperty('--ws', k.toFixed(3));
      // origin is the block's top centre: a local point (x, y) lands at
      // (left + w/2 + (x - w/2) * k + wx, top + y * k + wy)
      const fx = fr.left - tr.left; const fy = fr.top - tr.top;
      el.style.setProperty('--wx', `${line.x - tr.left - tr.width / 2 - (fx - tr.width / 2) * k}px`);
      el.style.setProperty('--wy', `${line.y - tr.top - fy * k}px`);
    }
    root().setAttribute('data-nv-moment', 'out');
    setPhase('out');
    settleCb.current?.();
    timers.current.push(setTimeout(() => doneRef.current?.(), SETTLE_MS));
    // the line's one glow on the card (1.4 s from .55 s) plays out, then Home is plain again
    timers.current.push(setTimeout(() => { if (root().getAttribute('data-nv-moment') === 'out') root().removeAttribute('data-nv-moment'); }, 2100));
  };
  const settleRef = useRef(settle);
  settleRef.current = settle;

  // 7 seconds from the moment's start (the dim, on a dressed day), then it
  // settles by itself
  const started = phase === 'dim' || phase === 'in';
  useEffect(() => {
    if (!started) return undefined;
    const id = setTimeout(() => settleRef.current(), MOMENT_HOLD_MS);
    timers.current.push(id);
    return () => clearTimeout(id);
  }, [started]);
  useEffect(() => () => {
    timers.current.forEach(clearTimeout);
    if (root().getAttribute('data-nv-moment') === 'in') root().removeAttribute('data-nv-moment');
  }, []);

  const cls = `nv-am${big ? ` big-${big}` : ''}${phase === 'dim' ? ' s-dim' : ''}${phase === 'in' || phase === 'out' ? ' s-in' : ''}${phase === 'out' ? ' s-out' : ''}`;
  return (
    <div ref={ref} className={cls} onClick={() => settle()} role="dialog" aria-modal="false" aria-label={`${m.title}. ${m.lines.join(' ')}`}
      style={{ '--top': `${CORE_TOP}px`, '--cy': `${CORE_TOP + 95}px` }}>
      <i className="nv-am-scrim" />
      <i className="nv-am-light" />
      <i className="nv-am-burst" />
      {big === 'bday' && <i className="nv-am-bglow" />}
      <div className="nv-am-core" aria-hidden="true"><NovaCore size={190} engine={coreStyle} /></div>
      {big === 'xmas' && (
        <div className="nv-am-stars" aria-hidden="true">
          {STARS.map(([x, y, z], k) => <i key={k} className="nv-am-st" style={{ '--x': `${x}px`, '--y': `${y}px`, '--z': z, '--k': k }} />)}
        </div>
      )}
      <div className="nv-am-text">
        <p className="nv-am-eb">{m.dateLine ? <>{m.dateLine} · </> : null}<b>{m.title}</b></p>
        <p className={`nv-am-line${long ? ' long' : ''}`}>
          {parts.map((sentence, s) => (
            <span key={s}>
              {s > 0 && <br />}
              {sentence.map((w, wi) => (
                <span key={w.i}>
                  {wi > 0 ? ' ' : ''}
                  <span className="w" style={{ '--i': w.i }}>
                    {big ? w.letters.map(({ ch, j }) => (
                      <span key={j} className="c" style={{ '--j': j }}>
                        {ch}
                        <span className="l" aria-hidden="true">{ch}</span>
                        {big === 'bday' && <span className="f" aria-hidden="true">{ch}</span>}
                        {big === 'bday' && ch === '!' && <i className="nv-am-flame" />}
                      </span>
                    )) : w.text}
                  </span>
                </span>
              ))}
            </span>
          ))}
        </p>
        {m.then ? <p className="nv-am-two">{m.then}</p> : null}
        {m.evidence ? <span className="nv-am-ev">{CAL}{m.evidence.lead} <b>{m.evidence.text}</b></span> : null}
      </div>
      <div className="nv-am-hint">Tap to put it on Home now</div>
    </div>
  );
}
