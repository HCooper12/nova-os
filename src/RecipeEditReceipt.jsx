import { useEffect, useRef, useState } from 'react';
import { TextAction } from './Controls.jsx';
import './recipeEditReceipt.css';

// A RECIPE EDIT'S RECEIPT (mockup 143 frame 10, approved 19 Dec 2026). Save
// changes folds the editor into this, in the place the editor was: the house
// receipt (a ring that empties over the 30 seconds Undo is on the page, a
// tick, what was saved, Undo), then each change old to new, then, while the
// numbers stand still, the gold line with Recount. The view is
// src/recipeEditDiff.js's editReceiptView; nothing here is a claim the file
// does not hold. Both idioms render it (RecipeSheet's group, RecipeOverlay).
//
// The moment (keynote-motion): the editor's height folds to this one's on a
// spring, the ring's tick draws once, the change rows arrive one after
// another, and Undo folds the receipt away before the page changes back.
// After the 30 seconds the ring is empty and Undo is the Inbox's. Reduce
// Motion: everything is simply there.

const WINDOW_MS = 30_000;
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const TICK = 'M3 7.4l2.6 2.6L11 4.2';

function Row({ x, k }) {
  const mark = x.kind === 'added' ? '+' : null;
  return (
    <div className={`nv-erx-row ${x.kind}`} style={{ '--k': k }}>
      {x.kind === 'method' ? (
        <><span className="k">method</span><span className="v">{x.steps} step{x.steps === 1 ? '' : 's'} changed</span></>
      ) : x.kind === 'macros' ? (
        <><span className="k">macros</span><span className="v"><s>{x.was}</s> → <b>{x.now}</b></span></>
      ) : x.kind === 'removed' ? (
        <><span className="k"><s>{x.name}</s></span><span className="v"><s>{x.was || 'removed'}</s></span></>
      ) : x.kind === 'added' ? (
        <><span className="k">{x.name}</span><span className="v">{mark} <b>{x.now || 'added'}</b></span></>
      ) : (
        <><span className="k">{x.name}</span><span className="v"><s>{x.was}</s> → <b>{x.now}</b></span></>
      )}
    </div>
  );
}

function Held({ h, leaving }) {
  return (
    <div className={`nv-erx-held${leaving ? ' leaving' : ''}`} role="note">
      <span>
        <b>Macros kept as they were.</b> The {h.name} changed, so {h.p} g protein and {h.kcal} kcal a {h.portion} may be out.
        {h.error && <span className="err" role="alert"> {h.error}</span>}
      </span>
      <TextAction onClick={h.busy ? undefined : h.recount} disabled={h.busy} ariaLabel={`Recount the macros for the ${h.name}`}>{h.busy ? 'Counting…' : 'Recount'}</TextAction>
    </div>
  );
}

export function RecipeEditReceipt({ rc }) {
  const [reduced] = useState(reducedMotion);
  const [leaving, setLeaving] = useState(false);
  const [expired, setExpired] = useState(() => Date.now() - rc.at >= WINDOW_MS);
  // the ring starts where the clock already is, as the house Countdown does
  const [delay] = useState(() => -Math.min(WINDOW_MS, Math.max(0, Date.now() - rc.at)));
  const leaveT = useRef(0);
  useEffect(() => {
    if (expired) return undefined;
    const t = setTimeout(() => setExpired(true), Math.max(0, WINDOW_MS - (Date.now() - rc.at)));
    return () => clearTimeout(t);
  }, [rc.at, expired]);
  useEffect(() => () => clearTimeout(leaveT.current), []);

  // the gold line leaves in its own time once Recount has put the numbers right
  const [heldShown, setHeldShown] = useState(rc.held);
  const [heldLeaving, setHeldLeaving] = useState(false);
  useEffect(() => {
    if (rc.held) { setHeldShown(rc.held); setHeldLeaving(false); return undefined; }
    if (!heldShown) return undefined;
    if (reduced) { setHeldShown(null); return undefined; }
    setHeldLeaving(true);
    const t = setTimeout(() => { setHeldShown(null); setHeldLeaving(false); }, 240);
    return () => clearTimeout(t);
  }, [rc.held]); // eslint-disable-line react-hooks/exhaustive-deps

  const undo = () => {
    if (leaving) return;
    if (reduced) { rc.undo(); return; }
    setLeaving(true);
    leaveT.current = setTimeout(rc.undo, 220);
  };

  return (
    <div className={`nv-erx${leaving ? ' leaving' : ''}`}>
      <div className="nv-erx-fold">
        <div className="nv-erx-in">
          <div className="nv-erx-rcpt" role="status">
            <span className={`nv-erx-cd${expired ? ' done' : ''}`} aria-hidden="true">
              <svg className="r" viewBox="0 0 28 28"><circle cx="14" cy="14" r="12.5" style={{ animationDelay: `${delay}ms` }} /></svg>
              <svg className="i" viewBox="0 0 14 14"><path d={TICK} /></svg>
            </span>
            <span className="rx"><b>{rc.title}</b><span>{rc.sub}</span></span>
            {expired
              ? <span className="inbox">Undo is in your Inbox</span>
              : <TextAction onClick={undo} ariaLabel={`Undo: ${rc.title}`}>Undo</TextAction>}
          </div>
          {rc.rows.length > 0 && (
            <div className="nv-erx-diff">
              {rc.rows.map((x, k) => <Row key={x.key} x={x} k={k} />)}
            </div>
          )}
          {heldShown && <Held h={heldShown} leaving={heldLeaving} />}
        </div>
      </div>
    </div>
  );
}
