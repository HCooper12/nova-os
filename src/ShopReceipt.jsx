import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { NumberRoll } from './NumberRoll.jsx';
import './shopReceipt.css';

// EVERY LINE, ACCOUNTED FOR (mockup 142, his yes 19 Dec 2026). What a
// recipe's Add all put on his list, drawn in the page where he tapped: one
// count, three joined steps (on this phone, on your list, in your vault) and
// every line with its aisle, or the food it joined and the new total. The
// view is src/shopReceipt.js's receiptView of the same plan the phone filed,
// so nothing here is a claim the list does not hold.
//
// The moment (keynote-motion §4 and §6): the ring sweeps closed as the lines
// land, the count rolls up to its figure, the lines arrive one after another,
// and the tick draws when the ring closes. The third step ticks only when the
// Mac has really written the list; with no signal it stays open and says
// what it waits for. Reduce Motion: everything is simply there.

const TICK = 'M2 5.2l2 2L8 3';
const PLUS = 'M5 2v6M2 5h6';
const R = 23;
const C = 2 * Math.PI * R;
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// THE BUTTON BECOMES THE RING (keynote-motion §4). The tap notes where the
// button was; the ring then starts there, at the button's size, and springs
// to its own place. Read once, so a later render never replays it.
let origin = null;
export function noteReceiptOrigin(el) {
  const r = el?.getBoundingClientRect?.();
  origin = r && r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, at: Date.now() } : null;
}

function Glyph({ d }) {
  return <svg viewBox="0 0 10 10" aria-hidden="true"><path d={d} /></svg>;
}

function Line({ x, k, onShow }) {
  const show = x.kind === 'fold' || x.kind === 'more';
  return (
    <div className={`nv-rc-ln${x.kind === 'join' ? ' join' : ''}${x.kind === 'need' ? ' need' : ''}${x.kind === 'already' ? ' already' : ''}`} style={{ '--k': k }}>
      <span className="g"><Glyph d={x.kind === 'join' ? PLUS : TICK} /></span>
      <span className="w">{x.text || x.label}</span>
      <span className="a">{show ? <button type="button" className="show" onClick={onShow} aria-label={`Show the ${x.label}`}>Show</button> : x.aisle || ''}</span>
      {x.need ? <span className="why"><b>{x.need}</b> The line has no unit, so it goes on as one.</span>
        : x.why ? <span className="why">{x.why}</span> : null}
    </div>
  );
}

export function ShopReceipt({ rc }) {
  const [reduced] = useState(reducedMotion);
  const [leaving, setLeaving] = useState(false);
  const leaveT = useRef(0);
  const ringRef = useRef(null);
  useEffect(() => () => clearTimeout(leaveT.current), []);
  useLayoutEffect(() => {
    const o = origin;
    origin = null;
    const el = ringRef.current;
    if (!o || reduced || !el || Date.now() - o.at > 1500 || typeof el.animate !== 'function') return;
    const r = el.getBoundingClientRect();
    if (!r.width) return;
    const dx = o.x - (r.left + r.width / 2);
    const dy = o.y - (r.top + r.height / 2);
    const s0 = Math.max(0.3, Math.min(1.2, o.h / r.height));
    const ease = getComputedStyle(el).getPropertyValue('--nv-spring-snappy').trim() || 'cubic-bezier(.23, 1, .32, 1)';
    el.animate([
      { transform: `translate(${dx}px, ${dy}px) scale(${s0})`, opacity: 0.4 },
      { transform: 'translate(0, 0) scale(1)', opacity: 1 },
    ], { duration: 560, easing: ease });
  }, [reduced]);
  if (!rc) return null;
  const vault = rc.steps[2].done;
  // Undo folds the receipt away first (200 ms), then takes the lines off
  const undo = () => {
    if (leaving) return;
    if (reduced) { rc.undo(); return; }
    setLeaving(true);
    leaveT.current = setTimeout(rc.undo, 200);
  };
  return (
    <div className={`nv-rc${leaving ? ' leaving' : ''}`} style={{ '--n': (rc.rows || rc.dishes || []).length }}>
      <div className="nv-rc-in">
        <div className="nv-rc-head">
          <svg ref={ringRef} className="nv-rc-ring" viewBox="0 0 54 54" aria-hidden="true">
            <circle className="tr" cx="27" cy="27" r={R} />
            <circle className="on" cx="27" cy="27" r={R} strokeDasharray={`${C} ${C}`} />
            <path className="tk" d="M19 27.5l5.5 5.5L35.5 21" />
          </svg>
          <div className="nv-rc-count" role="status">
            <b aria-label={`${rc.count} of ${rc.of}`}>
              <NumberRoll value={rc.count} from={reduced ? null : 0} /> of {rc.of}
            </b>
            <span>{rc.line || 'on your shopping list'}</span>
          </div>
        </div>
        <div className={`nv-rc-path${vault ? '' : ' half'}`} aria-label={rc.steps.map((s) => `${s.label}${s.done ? '' : s.wait ? `, ${s.wait}` : ', sending'}`).join(', ')}>
          <span className="track" aria-hidden="true"><i /></span>
          {rc.steps.map((s, k) => (
            <div key={s.key} className={`st${s.done ? ' done' : ' wait'}${s.sending ? ' sending' : ''}`} style={{ '--k': k }}>
              <i>{s.done ? <Glyph d={TICK} /> : null}</i>
              {s.label}
              {s.wait ? <small>{s.wait}</small> : null}
            </div>
          ))}
        </div>
        {rc.note && <div className="nv-rc-note">{rc.note}</div>}
        <div className="nv-rc-lns">
          {/* the week's receipt (mockup 143) draws its own rows: a row per dish */}
          {rc.body || rc.rows.map((x, k) => <Line key={x.key} x={x} k={k} onShow={rc.show} />)}
        </div>
      </div>
      <div className="nv-rc-foot">
        <button type="button" className="open" onClick={rc.open}>Open the list ›</button>
        <button type="button" className="undo" onClick={undo} aria-label={`Undo: take the ${rc.count === 1 ? 'line' : `${rc.count} lines`} back off your list`}>Undo</button>
      </div>
    </div>
  );
}
