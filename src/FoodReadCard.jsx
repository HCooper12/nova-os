import { useEffect, useRef, useState } from 'react';
import { Interactive } from './Interactive.jsx';
import { Button } from './Controls.jsx';
import { lineMacros, lineName } from './foodReadFacts.js';

// THE READ AS ONE CARD (mockup 143, frame 8), shared by the Summary and the
// cupertino Fuel pages. Everything it shows is the view model's own
// (v.foodRead, v.foodLogPending, v.foodRefine); the only thing it keeps is
// which fold is open and where Add's button is in its morph.
//
// ADD'S MOMENT (keynote-motion §4, button that becomes done). The write is
// optimistic: App.submitFoodLog clears the form in the same frame, which would
// pull this card away before the button could say anything. So the slot holds a
// snapshot of the read while the write is in flight, and the button follows the
// REAL outcome of the promise: a ring runs (indeterminate, never a fake
// percentage) until the server answers, then a tick; the card leaves and the
// receipt with Undo is the log row already in place. A refusal shakes and says
// what failed; the form is already back in his hands.
const DONE_HOLD = 620; // ms the tick is held before the card goes
const LEAVE = 300;
const FAIL_HOLD = 1500;

const NO_RING = {};

function Quiet({ children, onClick, dim, open }) {
  return (
    <Interactive as="span" className={`nv-fr-q${dim ? ' dim' : ''}`} onClick={onClick} haptic="tick" focusStyle={NO_RING}
      role="button" aria-expanded={open} tabIndex={0}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } }}>{children}</Interactive>
  );
}

function Panels({ read, refine, panel, saveToRecipe }) {
  return (
    <>
      {panel === 'refine' && refine && (
        <div className="nv-fr-panel nv-deck-rise">
          {refine.thread.map((t) => (
            <div key={t.key} className="nv-fs-turn nv-deck-rise" style={{ marginTop: '8px' }}>
              <span className="nv-fs-said">{t.said}</span>
              <span style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'baseline' }}>
                {t.removed.map((n) => <span key={`r-${n}`} className="gone">{n}</span>)}
                {t.added.map((n) => <span key={`a-${n}`} className="came">{n}</span>)}
                {t.delta && <span className="nv-fr-delta">{t.delta}</span>}
              </span>
              {t.changes && <span className="nv-fr-note">{t.changes}</span>}
            </div>
          ))}
          <div className="nv-fs-frow">
            <input className="nv-fs-field" value={refine.value} onChange={refine.set} aria-label="Correct the estimate"
              onKeyDown={(e) => { if (e.key === 'Enter' && !refine.busy) refine.send(); }}
              placeholder={refine.thread.length ? 'Anything else different?' : 'Anything different? “the rissole was vegetarian”'} />
            <Button tone="cyan" onClick={refine.send} disabled={refine.busy || !String(refine.value || '').trim()}>{refine.busy ? 'Refining…' : 'Refine'}</Button>
          </div>
          <span className="nv-fr-note" style={{ display: 'block', marginTop: '6px' }}>Correct it as often as you like. Nothing is logged until Add.</span>
        </div>
      )}
      {panel === 'numbers' && (
        <div className="nv-fr-panel nv-deck-rise">
          <input className="nv-fs-field" value={read.nameField.value} onChange={read.nameField.set} placeholder="What did you eat?" aria-label="What you ate" />
          <div className="nv-fs-macros">
            {read.fields.map((f) => (
              <label key={f.key}>{f.label}
                <input className="nv-fs-field" type="number" inputMode="decimal" value={f.value} onChange={f.set} aria-label={f.label} />
              </label>
            ))}
          </div>
          {saveToRecipe && (
            <div style={{ marginTop: '8px' }}>
              <Quiet dim onClick={saveToRecipe}>Save to my recipes</Quiet>
            </div>
          )}
        </div>
      )}
    </>
  );
}

function Card({ snap, phase, panel, setPanel, onAdd, error, cardClass }) {
  const { read, pending, refine, saveToRecipe } = snap;
  const busy = phase === 'busy';
  const failed = phase === 'fail';
  const toggle = (k) => setPanel((p) => (p === k ? null : k));
  return (
    <div className={`nv-fr ${cardClass} nv-deck-rise${phase === 'leave' ? ' leaving' : ''}`}>
      <div className="nv-fr-h"><span>{read.source}</span>{read.count && <em>{read.count}</em>}</div>
      <div className="nv-fr-name">{read.name}</div>
      <div className="nv-fr-mac">
        {read.nums.map((n) => <span key={n.key}><b className={`n-${n.key}`}>{n.value}</b> {n.unit}</span>)}
      </div>
      {pending && (
        <div className="nv-fr-lines">
          {pending.lines.map((l) => (
            <div key={l.key} className={l.fresh ? 'fresh nv-deck-rise' : undefined} title={l.source || undefined}>
              <span>{lineName(l)}</span><span>{lineMacros(l.macros)}</span>
            </div>
          ))}
        </div>
      )}
      <div className="nv-fr-addw">
        <Interactive as="button" type="button" className={`nv-fr-add${phase !== 'idle' ? ` ${phase}` : ''}`}
          onClick={phase === 'idle' ? onAdd : undefined} haptic={phase === 'idle' ? 'commit' : undefined} focusStyle={NO_RING}
          aria-busy={busy || undefined} aria-live="polite"
          aria-label={busy ? 'Adding' : phase === 'done' || phase === 'leave' ? 'Added' : failed ? `Could not add: ${error || 'it did not save'}` : `${read.addLabel} ${read.addKcal.replace('· ', '')}`}>
          <span className="lab">{read.addLabel} <small>{read.addKcal}</small></span>
          <span className="busylab">Adding…</span>
          <span className="failab">{error || 'Couldn’t add it. Your numbers are back.'}</span>
          <svg className="ring" viewBox="0 0 50 50" aria-hidden="true"><circle cx="25" cy="25" r="21" /></svg>
          <svg className="tick" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12.6l4 4 8-9" /></svg>
        </Interactive>
      </div>
      <div className="nv-fr-under">
        <Quiet dim open={panel === 'numbers'} onClick={() => toggle('numbers')}>Change the numbers</Quiet>
        {refine && <Quiet open={panel === 'refine'} onClick={() => toggle('refine')}>Not quite right?</Quiet>}
      </div>
      <Panels read={read} refine={refine} panel={panel} saveToRecipe={saveToRecipe} />
    </div>
  );
}

// `quiet` is the page's own "Type the macros" row, rendered under the card
// when a read is showing (it opens the same four boxes, already filled).
export function FoodReadSlot({ read, pending, refine, saveToRecipe, error, cardClass = 'nv-fr-plain', renderQuiet, onHold }) {
  const [held, setHeld] = useState(null); // { snap, phase }
  const [panel, setPanel] = useState(null);
  const timers = useRef([]);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; const t = timers.current; return () => { alive.current = false; t.forEach(clearTimeout); }; }, []);
  const later = (fn, ms) => { timers.current.push(setTimeout(() => { if (alive.current) fn(); }, ms)); };

  useEffect(() => { onHold?.(!!held); }, [held, onHold]);

  const live = read ? { read, pending, refine, saveToRecipe } : null;
  const snap = held ? held.snap : live;
  if (!snap) return null;

  const onAdd = () => {
    if (held || !live) return;
    setHeld({ snap: live, phase: 'busy' });
    Promise.resolve(live.read.add()).then((res) => {
      if (!alive.current) return;
      if (res === 'failed') {
        setHeld((h) => h && { ...h, phase: 'fail' });
        later(() => setHeld(null), FAIL_HOLD);
      } else if (res === 'skipped') {
        setHeld(null);
      } else {
        // 'ok' or 'queued': the entry is in the log (queued says so there)
        setHeld((h) => h && { ...h, phase: 'done' });
        later(() => setHeld((h) => h && { ...h, phase: 'leave' }), DONE_HOLD);
        later(() => { setHeld(null); setPanel(null); }, DONE_HOLD + LEAVE);
      }
    });
  };

  return (
    <>
      <Card snap={snap} phase={held ? held.phase : 'idle'} panel={panel} setPanel={setPanel} onAdd={onAdd} error={error} cardClass={cardClass} />
      {renderQuiet && !held && renderQuiet(() => setPanel((p) => (p === 'numbers' ? null : 'numbers')), panel === 'numbers')}
    </>
  );
}
