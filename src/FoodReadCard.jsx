import { useEffect, useRef, useState } from 'react';
import { Interactive } from './Interactive.jsx';
import { Button } from './Controls.jsx';
import { NumberRoll } from './NumberRoll.jsx';
import { haptic } from './haptics.js';
import { plateFacts } from './foodReadFacts.js';
import { readWeight, scaleReading, setLineGrams } from './plateMath.js';

// THE READ AS ONE CARD (mockup 143, frame 8; since 28 Dec 2026 mockup 152: how
// sure it is, a box for the plate's weight, one question answered with a tap),
// shared by the Summary and the cupertino Fuel pages. Everything it shows is the
// view model's own (v.foodRead, v.foodRefine) put through plateMath.js. It keeps
// which fold is open, where Add's button is in its morph, and, while a finger is
// on a tape, the weight under it: the app hears of it once, when he lets go.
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

const pct = (x) => `${(x * 100).toFixed(2)}%`;
const g0 = (n) => Math.round(Number(n) || 0);
const NUMS = [['p', 'protein'], ['c', 'carbs'], ['f', 'fat']];

/* the band: where the true figure falls eight times in ten */
function Sure({ v, onMore }) {
  if (!v.band && !v.exact) return v.how ? <div className="nv-fr-sure"><div className="nv-fr-how">{v.how}</div></div> : null;
  const b = v.band;
  if (!b) {
    return (
      <div className="nv-fr-sure exact">
        <div className="nv-fr-band" />
        {/* nothing to guess, so nothing asked; a tap still opens the way to put it right */}
        {onMore ? <Interactive as="div" role="button" tabIndex={0} className="nv-fr-how" onClick={onMore} haptic="tick" focusStyle={NO_RING}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onMore(); } }}>{v.how}</Interactive>
          : <div className="nv-fr-how">{v.how}</div>}
      </div>
    );
  }
  return (
    <div className="nv-fr-sure">
      <div className="nv-fr-band" role="img" aria-label={`Between ${b.low} and ${b.high} calories`} style={{ '--l': pct(b.l), '--r': pct(b.r) }}><span className="in" /><span className="at" style={{ '--x': pct(b.at) }} /></div>
      <div className="nv-fr-ends" aria-hidden="true"><i style={{ '--x': pct(b.lowAt) }}><b>{b.low}</b></i><i style={{ '--x': pct(b.highAt) }}><b>{b.high}</b></i></div>
      <div className="nv-fr-how">{v.how}</div>
    </div>
  );
}

function Seg({ options, at, onPick, label, className = '' }) {
  return (
    <div className={`nv-fr-seg ${className}`} style={{ '--n': options.length, '--i': Math.max(0, at) }} data-none={at < 0 || undefined} role="group" aria-label={label}>
      {options.map((o, i) => (
        <Interactive key={o.say} as="button" type="button" aria-pressed={i === at} onClick={() => onPick(i)} haptic="tick" focusStyle={NO_RING}>
          {o.say}{o.words && <small>{o.words}</small>}
        </Interactive>
      ))}
    </div>
  );
}

/* the scale: he types what it says, and every line moves with each digit */
function Scale({ v, tune, plate, plateG, set, setPlateG, onTyping }) {
  const [typing, setTyping] = useState(false);
  const [empty, setEmpty] = useState(null); // what his plate weighs, being typed
  // the box row folds after the tap that ended the typing has landed: folding at
  // once moved the card under his finger, and the tap missed what it aimed at
  const away = useRef(0);
  useEffect(() => () => clearTimeout(away.current), []);
  const s = v.scale;
  const read = readWeight(plate.lines);
  const apply = (typed, tareOn, g = plateG) => {
    const r = scaleReading(typed, { plateG: g, tareOn, read });
    set({ ...tune, typed, tareOn, w: r.w, own: null, sure: null, wasWeighed: false });
  };
  const keepPlate = () => {
    const g = Number(empty);
    setEmpty(null);
    if (!(g >= 20 && g <= 3000)) return;
    setPlateG(g);
    apply(tune.typed || '', true, g);
  };
  // there while he types, once he has used it, and when the scale says far more than the food looked
  const shown = typing || s.tare || empty != null || (tune.tareOn != null && s.typed) || Number(s.typed) > read * 1.8;
  return (
    <>
      <div className={`nv-fr-scale${s.on || typing ? ' on' : ''}`}>
        <svg viewBox="0 0 40 34" aria-hidden="true"><path className="food" d="M11 12c2-6 16-7 18 0z" /><path d="M5 13h30M9 13l2 5h18l2-5M8 18h24a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3v-8a3 3 0 0 1 3-3zM15 25h10" /></svg>
        <div><b>{s.on && !typing ? 'Weighed by you' : 'Weigh the plate'}</b><small>{s.small}</small></div>
        <label className="nv-fr-lcd">
          <input inputMode="numeric" pattern="[0-9]*" maxLength={4} placeholder={String(s.read)} value={s.typed} aria-label="What the scale says, in grams"
            onFocus={() => { clearTimeout(away.current); setTyping(true); onTyping(true); }} onBlur={() => { onTyping(false); away.current = setTimeout(() => setTyping(false), 260); }}
            onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); }}
            onChange={(e) => apply(e.target.value.replace(/\D/g, '').slice(0, 4), tune.tareOn ?? null)} />g
        </label>
      </div>
      {shown && (
        <div className="nv-fr-tare">
          {/* pointerdown keeps the keypad up: ticking the box is part of typing the weight */}
          <button type="button" role="checkbox" aria-checked={s.tare} onPointerDown={(e) => e.preventDefault()}
            onClick={() => { haptic('tick'); if (plateG) apply(tune.typed || '', !s.tare); else setEmpty(''); }}>
            <i>{s.tare && <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12.6l4 4 8-9" /></svg>}</i>The plate is on there too
          </button>
          {empty != null ? (
            <label className="nv-fr-empty">empty<input autoFocus inputMode="numeric" pattern="[0-9]*" maxLength={4} value={empty} placeholder={plateG ? String(plateG) : '0'} aria-label="What your plate weighs empty, in grams"
              onChange={(e) => setEmpty(e.target.value.replace(/\D/g, '').slice(0, 4))} onBlur={keepPlate} onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); }} />g</label>
          ) : (
            <button type="button" className="g" onPointerDown={(e) => e.preventDefault()} onClick={() => { haptic('tick'); setEmpty(''); }}
              aria-label={plateG ? `Your plate weighs ${plateG} grams. Change it` : 'Say what your plate weighs empty'}>{plateG ? `−${plateG} g` : 'weigh it once'}</button>
          )}
        </div>
      )}
    </>
  );
}

/* one weight on a tape: glued to the finger, carries its speed, lands on 5 g */
const PX = 2.4;
function Tape({ grams, onDrag, onLand, label }) {
  const rail = useRef(null);
  const drag = useRef(null);
  const [top] = useState(() => Math.max(400, Math.ceil(grams * 2 / 50) * 50));
  const at = useRef(grams);
  const [now, setNow] = useState(grams);
  const place = (g, ease) => { if (rail.current) { rail.current.style.transition = ease ? '' : 'none'; rail.current.style.transform = `translateX(${-g * PX}px)`; } };
  const say = (g, land) => {
    const step = Math.max(5, Math.min(top, Math.round(g / 5) * 5));
    if (step !== at.current) { at.current = step; setNow(step); haptic('tick'); if (!land) onDrag(step); }
    if (land) onLand(step);
    return step;
  };
  // his weight changed somewhere else (the scale, an undo): the tape follows it
  useEffect(() => { if (!drag.current && grams !== at.current) { at.current = grams; setNow(grams); place(grams, true); } }, [grams]);
  const down = (e) => { e.currentTarget.setPointerCapture?.(e.pointerId); drag.current = { x: e.clientX, g: at.current, last: [[e.timeStamp, e.clientX]] }; };
  const move = (e) => {
    const d = drag.current; if (!d) return;
    const g = Math.max(0, Math.min(top, d.g - (e.clientX - d.x) / PX));
    d.last = [...d.last, [e.timeStamp, e.clientX]].slice(-5); d.now = g;
    place(g, false); say(g, false);
  };
  const up = () => {
    const d = drag.current; if (!d) return; drag.current = null;
    if (d.now == null) return;
    const [a, b] = [d.last[0], d.last[d.last.length - 1]];
    const v = b[0] > a[0] ? (b[1] - a[1]) / (b[0] - a[0]) : 0;
    place(say(Math.max(5, Math.min(top, d.now - v * 60 / PX)), true), true);
  };
  const key = (e) => {
    const by = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5 }[e.key]; if (!by) return;
    e.preventDefault(); place(say(Math.round(at.current / 5) * 5 + by, true), true);
  };
  const marks = [];
  for (let v = 0; v <= top; v += 5) marks.push(<i key={v} className={v % 50 ? undefined : 'm'} style={{ left: `${v * PX}px` }} />, v % 50 ? null : <span key={`n${v}`} style={{ left: `${v * PX}px` }}>{v}</span>);
  return (
    <div className="nv-fr-tape" data-no-swipe role="slider" tabIndex={0} aria-label={label} aria-valuemin={5} aria-valuemax={top} aria-valuenow={now} aria-valuetext={`${now} grams`}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key}>
      <div className="t" ref={rail} style={{ transform: `translateX(${-grams * PX}px)` }}>{marks}</div>
    </div>
  );
}

function Lines({ v, open, setOpen, drag, land }) {
  return (
    <div className="nv-fr-lines">
      {v.lines.map((l) => (
        <div key={`${l.i}-${l.name}`}>
          <Interactive as="button" type="button" className={`nv-fr-ln${l.fresh ? ' fresh' : ''}`} haptic={l.canSet ? 'tick' : undefined} focusStyle={NO_RING} title={[l.name, l.source].filter(Boolean).join('\n')}
            aria-label={`${l.name}${l.grams ? `, ${l.grams} grams` : ''}, ${l.kcal == null ? 'no figures yet' : `${l.kcal} calories`}`} aria-expanded={l.canSet ? open === l.i : undefined} disabled={!l.canSet} onClick={() => l.canSet && setOpen(open === l.i ? null : l.i)}>
            <span className="n">{l.short}</span><span className="g">{l.grams ? `${l.grams} g` : ''}</span><span className="k">{l.kcal == null ? '—' : l.kcal}</span>
            <span className="share"><i style={{ '--s': l.share.toFixed(3) }} /></span>
          </Interactive>
          {open === l.i && <Tape grams={l.grams} label={`Weight of ${l.name}`} onDrag={(g) => drag(l.i, g)} onLand={(g) => land(l.i, g)} />}
        </div>
      ))}
    </div>
  );
}

function Card({ snap, phase, panel, setPanel, onAdd, error, cardClass }) {
  const { read, refine, saveToRecipe } = snap;
  const busy = phase === 'busy';
  const failed = phase === 'fail';
  const toggle = (k) => setPanel((p) => (p === k ? null : k));
  const box = useRef(null);
  const [draft, setDraft] = useState(null); // the plate while a finger is on a tape
  const [open, setOpen] = useState(null);
  const [more, setMore] = useState(false);
  const tune = draft || read.tune || {};
  const v = plateFacts(read.plate, tune, { photo: read.isPhoto, plateG: read.plateG });
  // a new plate (another read, a correction) starts with everything folded
  useEffect(() => { setDraft(null); setOpen(null); setMore(false); }, [read.plate]);

  // the keypad covers half the screen: the card moves up so the calories stay in view
  const raise = (typing) => {
    if (!typing) return;
    const go = () => box.current?.scrollIntoView({ block: 'start', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    const vv = window.visualViewport;
    if (vv) { const once = () => { vv.removeEventListener('resize', once); go(); }; vv.addEventListener('resize', once); setTimeout(() => vv.removeEventListener('resize', once), 1500); }
    setTimeout(go, 320);
  };
  const held = phase !== 'idle';
  const set = (t) => { if (!held) { setDraft(null); read.setTune(t); } };
  const at = (i, g) => ({ ...setLineGrams(read.plate, read.tune || {}, i, g), typed: '', tareOn: null });
  const kcal = v ? v.macros.kcal : read.kcal;
  const m = v ? v.macros : read.macros;
  const unknown = read.unknown;
  const under = !v?.bare || more;
  return (
    <div ref={box} className={`nv-fr ${cardClass} nv-deck-rise${phase === 'leave' ? ' leaving' : ''}`}>
      <div className="nv-fr-h"><span>{v?.heading || read.source}</span>{read.count && <em>{read.count}</em>}</div>
      <div className={`nv-fr-id${read.photo ? ' pic' : ''}`}>
        {read.photo && <img src={read.photo} alt="Your photo of it" />}
        <div className="nv-fr-name">{read.name}</div>
      </div>
      <div className="nv-fr-hero">
        <div className="nv-fr-kc">{unknown ? '—' : <NumberRoll value={kcal} />}<small>kcal</small></div>
        <div className="nv-fr-mac">{NUMS.map(([k, word]) => <span key={k}><b className={`n-${k}`}>{unknown ? '—' : `${g0(m[k])} g`}</b>{word}</span>)}</div>
      </div>
      {v && <Sure v={v} onMore={v.bare ? () => setMore((x) => !x) : null} />}
      {v?.bare && more && v.only && <Tape grams={v.only} label={`Weight of ${read.name}`} onDrag={(g) => setDraft(at(0, g))} onLand={(g) => set(at(0, g))} />}
      {v?.scale && <Scale v={v} tune={tune} plate={read.plate} plateG={read.plateG} set={set} setPlateG={read.setPlateG} onTyping={raise} />}
      {v?.ask && (
        <div className="nv-fr-ask"><p>{v.ask.text}</p><Seg options={v.ask.options} at={v.ask.at} label={v.ask.text} onPick={(i) => set({ ...tune, a: i })} /></div>
      )}
      {v?.count && (
        <div className="nv-fr-many"><span>How many</span><Seg options={v.count.options} at={v.count.at} label="How many" onPick={(i) => set({ ...tune, times: v.count.options[i].times })} /></div>
      )}
      {v?.lines.length > 0 && <Lines v={v} open={open} setOpen={setOpen} drag={(i, g) => setDraft(at(i, g))} land={(i, g) => set(at(i, g))} />}
      <div className="nv-fr-addw">
        <Interactive as="button" type="button" className={`nv-fr-add${held ? ` ${phase}` : ''}`}
          onClick={!held ? onAdd : undefined} haptic={!held ? 'commit' : undefined} focusStyle={NO_RING}
          aria-busy={busy || undefined} aria-live="polite"
          aria-label={busy ? 'Adding' : phase === 'done' || phase === 'leave' ? 'Added' : failed ? `Could not add: ${error || 'it did not save'}` : `${read.addLabel} ${read.addKcal.replace('· ', '')}`}>
          <span className="lab">{read.addLabel} <small>{unknown ? read.addKcal : `· ${kcal.toLocaleString('en-AU')} kcal`}</small></span>
          <span className="busylab">Adding…</span>
          <span className="failab">{error || 'Couldn’t add it. Your numbers are back.'}</span>
          <svg className="ring" viewBox="0 0 50 50" aria-hidden="true"><circle cx="25" cy="25" r="21" /></svg>
          <svg className="tick" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12.6l4 4 8-9" /></svg>
        </Interactive>
      </div>
      {under && (
        <div className="nv-fr-under">
          <Quiet dim open={panel === 'numbers'} onClick={() => toggle('numbers')}>Change the numbers</Quiet>
          {refine && <Quiet open={panel === 'refine'} onClick={() => toggle('refine')}>Not quite right?</Quiet>}
        </div>
      )}
      <Panels read={read} refine={refine} panel={panel} saveToRecipe={saveToRecipe} />
    </div>
  );
}

export function FoodReadSlot({ read, refine, saveToRecipe, error, cardClass = 'nv-fr-plain', onHold }) {
  const [held, setHeld] = useState(null); // { snap, phase }
  const [panel, setPanel] = useState(null);
  const timers = useRef([]);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; const t = timers.current; return () => { alive.current = false; t.forEach(clearTimeout); }; }, []);
  const later = (fn, ms) => { timers.current.push(setTimeout(() => { if (alive.current) fn(); }, ms)); };

  useEffect(() => { onHold?.(!!held); }, [held, onHold]);

  const live = read ? { read, refine, saveToRecipe } : null;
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

  return <Card snap={snap} phase={held ? held.phase : 'idle'} panel={panel} setPanel={setPanel} onAdd={onAdd} error={error} cardClass={cardClass} />;
}
