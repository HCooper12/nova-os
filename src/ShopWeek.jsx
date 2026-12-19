import { useState } from 'react';
import { ShopReceipt, noteReceiptOrigin } from './ShopReceipt.jsx';
import { SwipeRow } from './SwipeRow.jsx';
import { NumberRoll } from './NumberRoll.jsx';
import { FIcon } from './FuelIcon.jsx';
import './shopWeek.css';

// SHOP THIS WEEK, ONE TAP (mockup 143 frame 9, his yes 19 Dec 2026). The cart
// at the right of the Rotation heading, and the receipt that grows under it.
// His call: the heading keeps "Rotation" and its eaten count, and the action
// is a small cart (no new blue words on a heading). The receipt is 142's own
// (ring, count, three joined steps, Open the list, Undo) with a row per dish
// in place of a row per line; every figure on it is src/shopWeek.js's plan of
// what was filed. Reduce Motion: it is simply there.

export function ShopWeekCart({ shop }) {
  if (!shop) return null;
  return (
    <button type="button" className="nv-wk-cart" aria-label="Shop this week" aria-expanded={shop.open}
      onClick={(e) => { if (shop.open) return; noteReceiptOrigin(e.currentTarget); shop.tap(); }}>
      <FIcon n="cart" />
    </button>
  );
}

function Dish({ d, k }) {
  const hue = d.hue ? `rgb(${d.hue})` : 'var(--nv-ink60)';
  const skipped = d.state === 'skipped';
  return (
    <div className="nv-wk-sw">
      <SwipeRow radius={0} left={{ label: 'Take off', icon: <FIcon n="trash" />, tone: 'var(--nv-warn)', run: d.takeOff, collapse: true }}>
        <div className={`nv-wk-dish${skipped ? ' skip' : ''}`} style={{ '--k': k }}>
          <i style={{ background: hue }} aria-hidden="true" />
          <span className="w">{d.name}<small className={d.tone === 'join' ? 'j' : ''}>{d.sub}</small></span>
          {d.again ? (
            <button type="button" className="again" onClick={d.again} aria-label={`Add ${d.name} again`}>Add again</button>
          ) : d.cycle ? (
            <button type="button" className="q" onClick={d.cycle}
              aria-label={`${d.name}, ${d.batches} ${d.batches === 1 ? 'batch' : 'batches'}. Tap for ${d.batches >= d.maxBatches ? 1 : d.batches + 1}`}>
              ×<NumberRoll value={d.batches} />
            </button>
          ) : <span />}
        </div>
      </SwipeRow>
    </div>
  );
}

export function ShopWeekReceipt({ rc, glass = true }) {
  const [done, setDone] = useState(false);
  if (!rc) return null;
  const body = rc.dishes.map((d, k) => <Dish key={d.key} d={d} k={k} />);
  return (
    <div className={`nv-wk-grow${done ? ' done' : ''}`} onAnimationEnd={(e) => { if (e.target === e.currentTarget) setDone(true); }}>
      <div className="nv-wk-in">
        <div className={`nv-wk ${glass ? 'nv-sum-card' : 'nv-wk-plain'}`} style={{ '--nv-sum-tint': 'var(--nv-good)' }}>
          <ShopReceipt key={rc.key} rc={{ ...rc, body }} />
        </div>
      </div>
    </div>
  );
}
