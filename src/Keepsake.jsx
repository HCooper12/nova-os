import { useEffect, useState } from 'react';
import { NovaCore } from './NovaCore.jsx';
import { GlassButton, useHoldLabel } from './GlassButton.jsx';
import { Chip, TextAction } from './Controls.jsx';
import { Interactive } from './Interactive.jsx';
import './keepsake.css';

// THE KEEPSAKE CARD ON HOME (mockup 150 frames B, F, G, H, I, J, K, L). One
// view model (src/keepsakeView.js, as `v.keepsake`) drawn three ways: the
// Summary card (his phone), the cupertino pane, the Command hud. Every word
// and number comes from the server (server/lib/keepsake.js); nothing here
// counts or chooses.

const CAL = <svg viewBox="0 0 24 24" aria-hidden="true" data-dress="accent"><rect x="4" y="5.5" width="16" height="14.5" rx="3" /><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" /></svg>;
const HOLD = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6v12M15 6v12" /></svg>;
const OK = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;
const STAR4 = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2z" /></svg>;
// the mockup's quiet glass pill (.qp, .gpill), drawn with the house Chip
const QP = { background: 'rgba(255,255,255,.08)', color: 'var(--nv-ink)', boxShadow: 'inset 0 0 0 1px rgba(232,236,246,.16)', height: 34, minHeight: 34, padding: '0 14px', whiteSpace: 'nowrap', font: '600 13.5px var(--nv-font-ui)', touchAction: 'manipulation' };
const GPILL = { ...QP, boxShadow: 'inset 0 0 0 1px rgba(232,236,246,.14)', height: 28, minHeight: 28, padding: '0 10px', font: '600 12px var(--nv-font-ui)', flex: 'none' };

/** How he knows, in one row: "From your calendar: XMAS DAY!!" */
export function Why({ e }) {
  if (!e) return null;
  return <div className="nv-ks-why">{CAL}<span>{e.lead} <b>{e.text}</b></span></div>;
}

function Tile({ coreStyle }) {
  return (
    <span className="nv-ks-tile" aria-hidden="true">
      <NovaCore size={26} engine={coreStyle} restFps={15} />
    </span>
  );
}

// the countdown's number rolls from yesterday's to today's once, on arrival
function Countdown({ c }) {
  const [rolled, setRolled] = useState(!c.rollFrom);
  useEffect(() => {
    if (!c.rollFrom) return undefined;
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setRolled(true)));
    return () => cancelAnimationFrame(id);
  }, [c.rollFrom, c.daysOut]);
  return (
    <div className="nv-ks-cd">
      <div className="nv-ks-num" aria-label={`${c.daysOut} ${c.daysOut === 1 ? 'day' : 'days'}`}>
        <b aria-hidden="true">
          <i className={c.rollFrom && rolled ? 'rolled' : undefined}>
            {c.rollFrom ? <><span>{c.rollFrom}</span><span>{c.daysOut}</span></> : <span>{c.daysOut}</span>}
          </i>
        </b>
        <small aria-hidden="true">{c.daysOut === 1 ? 'day' : 'days'}</small>
      </div>
      <div className="nv-ks-beads play" style={{ '--p': c.fill }} aria-hidden="true">
        {c.beads.map((b, i) => <span key={i} className={b.state || undefined}><i />{b.label}</span>)}
      </div>
    </div>
  );
}

// a tap on the credit opens the sheet; the sheet is the focus, not a ring here
const NO_TAP_RING = {};

// The trim's own small glyph (5-point star for tinsel, a heart for ribbon, a
// 4-point star for silver), in the day's accent
const MARK = {
  'gold-tinsel': <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2.6 6.3 6.6.5-5 4.4 1.6 6.6L12 17.3 6.2 20.8l1.6-6.6-5-4.4 6.6-.5z" /></svg>,
  'rose-ribbon': <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21C5 15 3 11 3 8a4.5 4.5 0 0 1 9-1 4.5 4.5 0 0 1 9 1c0 3-2 7-9 13z" /></svg>,
  'silver-stars': STAR4,
};

// A dressed day (mockup 151): the credit, which opens the sheet, and Take it
// down; once down here, the receipt with Undo in its place (frame G)
function Dress({ d, onDown, onOpen, onUndo }) {
  const hold = useHoldLabel('Take the decorations down');
  if (!d || (d.takenDown && !d.takenHere)) return null;
  return (
    <div className="nv-ks-dfold"><div>
      <div className="nv-ks-kfoot">
        {d.takenHere ? (
          <div className="nv-ks-drc" role="status">
            <span className="nv-ks-ok">{OK}</span>
            <p>Taken down. Noted for next time.</p>
            <TextAction onClick={onUndo} ariaLabel="Undo: put the decorations back up" style={{ color: 'var(--nv-cy)', padding: '8px 0 8px 10px', margin: 0, minHeight: 0, font: '600 14.5px var(--nv-font-ui)' }}>Undo</TextAction>
          </div>
        ) : (
          <div className="nv-ks-dress">
            <span className="nv-ks-mark" data-dress="accent">{MARK[d.trim] || STAR4}</span>
            <Interactive as="p" onClick={onOpen} haptic="tick" role="button" focusStyle={NO_TAP_RING} aria-label={`${d.credit}: what is up today`}>{d.credit}</Interactive>
            <span {...hold} style={{ display: 'contents' }}>
              <Chip tone="ink" onClick={onDown} ariaLabel="Take it down: take the decorations down" style={GPILL}>Take it down</Chip>
            </span>
          </div>
        )}
      </div>
    </div></div>
  );
}

/** The Summary card: counting down, the day, or the day after. */
export function KeepsakeCard({ c, coreStyle, onOff, onDressDown, onDressOpen, onDressUp }) {
  const day = c.state === 'day';
  const after = c.state === 'after';
  const style = after ? undefined : { '--nv-sum-tint': 'var(--nv-cy)', '--nv-g1': 'var(--nv-cy)', '--nv-g2': 'var(--nv-vi)' };
  return (
    <section className={`nv-sum-card nv-ks-card${after ? ' rest' : ''}`} data-gr={after ? 'link' : undefined} data-dress={day ? 'card day' : 'card'} style={style} aria-label={c.title}>
      <div className="nv-sum-ch nv-sum-cht">
        <Tile coreStyle={coreStyle} />
        <span className="lbl">{c.title}</span>
        <span className="nv-sum-ch-meta">{c.meta}</span>
        <GlassButton glyph="x" size={30} label="Take it off" onClick={onOff} className="nv-ks-x" />
      </div>
      {c.state === 'countdown' ? (
        <>
          <Countdown c={c} />
          {c.say ? <p className="nv-ks-say">{c.say}</p> : null}
          <Why e={c.evidence} />
        </>
      ) : (
        <>
          <p className="nv-ks-sent">{c.lines.map((l, i) => <span key={i}>{l}</span>)}</p>
          {after && c.sub ? <p className="nv-ks-sent2">{c.sub}</p> : null}
          {after ? (
            <div className="nv-ks-leaves">
              <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.5" stroke="rgba(255,255,255,.14)" strokeWidth="2.4" /><circle cx="10" cy="10" r="7.5" stroke="var(--nv-nova)" strokeWidth="2.4" strokeDasharray={`${(47.1 * (c.left || 0)).toFixed(1)} 47.1`} /></svg>
              Leaves Home tonight
            </div>
          ) : <Why e={c.evidence} />}
          {day ? <Dress d={c.dress} onDown={onDressDown} onOpen={onDressOpen} onUndo={onDressUp} /> : null}
        </>
      )}
    </section>
  );
}

/** "I am holding my own pushing today." and, once pushed, its receipt. */
export function EaseCard({ e, onPush, onUndo }) {
  return (
    <section className={`nv-sum-card nv-ks-easec${e.state === 'pushed' ? ' flipped' : ''}`} data-dress="card" data-gr="link" aria-label="Nova is easing off today">
      <div className="nv-ks-ef a"><div>
        <div className="nv-ks-ease">
          <span className="nv-ks-hold" data-dress="accent-soft">{HOLD}</span>
          <p>I am holding my own pushing today.<small>The plan's orders, reminders and Coach's nudges wait until tomorrow. Every number stays.</small></p>
          <div className="nv-ks-acts"><Chip tone="ink" onClick={onPush} style={QP}>Push me anyway</Chip></div>
        </div>
      </div></div>
      <div className="nv-ks-ef b"><div>
        <Receipt title="Pushing again, as asked." sub="The plan and the nudges are back." onUndo={onUndo} />
      </div></div>
    </section>
  );
}

function Receipt({ title, sub, onUndo }) {
  return (
    <div className="nv-ks-rcp" role="status">
      <span className="nv-ks-ok">{OK}</span>
      <p>{title}<small>{sub}</small></p>
      <TextAction onClick={onUndo} ariaLabel={`Undo: ${title}`} style={{ color: 'var(--nv-cy)', padding: '8px 0', margin: 0, minHeight: 0, font: '600 14.5px var(--nv-font-ui)' }}>Undo</TextAction>
    </div>
  );
}

/** Home's keepsake block on the Summary Home: the card (folding away when he
 *  takes it off, with its receipt), then the ease line. */
export function KeepsakeFeed({ k, coreStyle }) {
  if (!k || (!k.card && !k.ease)) return null;
  const c = k.card;
  // taken off on another visit: nothing at all; this visit: the fold and its receipt
  const hidden = c?.takenOff && !k.offHere;
  return (
    <div className={`nv-ks-stack${c?.takenOff && k.offHere ? ' gone' : ''}`}>
      {c && !hidden && (
        <>
          <div className="nv-ks-fold"><div className="nv-ks-slot">
            <KeepsakeCard c={c} coreStyle={coreStyle} onOff={k.takeOff} onDressDown={k.takeDown} onDressOpen={k.openSheet} onDressUp={k.putUp} />
          </div></div>
          <div className="nv-ks-rfold"><div>
            <section className="nv-sum-card" data-gr="link"><Receipt title="Taken off for today." sub="I will do less of this." onUndo={k.putBack} /></section>
          </div></div>
        </>
      )}
      {k.ease && <EaseCard e={k.ease} onPush={k.push} onUndo={k.unpush} />}
    </div>
  );
}

/** Frame K: the cupertino pane, from the same model. */
export function KeepsakePane({ k, onOff }) {
  const c = k?.card;
  if (!c || c.takenOff) return null;
  return (
    <section className="nv-ks-pane nv-ks-slot" data-dress={c.state === 'day' ? 'card day' : 'card'} aria-label={c.title}>
      <div className="nv-ks-eyeb">{c.title}<span>{c.meta}</span><GlassButton glyph="x" size={30} label="Take it off" onClick={onOff || k.takeOff} className="nv-ks-x" /></div>
      {c.state === 'countdown' ? (
        <><Countdown c={c} />{c.say ? <p className="nv-ks-say">{c.say}</p> : null}<Why e={c.evidence} /></>
      ) : (
        <><p className="nv-ks-sent">{c.lines.map((l, i) => <span key={i}>{l}</span>)}</p>
          {c.state === 'after' ? (c.sub ? <p className="nv-ks-sent2">{c.sub}</p> : null) : <Why e={c.evidence} />}
          {c.state === 'day' ? <Dress d={c.dress} onDown={k.takeDown} onOpen={k.openSheet} onUndo={k.putUp} /> : null}</>
      )}
    </section>
  );
}

/** Frame K's Today row: the ease line as a grouped-list row. */
export function EaseRow({ k }) {
  const e = k?.ease;
  if (!e) return null;
  if (e.state === 'pushed') return <div className="nv-ks-erow" style={{ gridTemplateColumns: '1fr' }}><Receipt title="Pushing again, as asked." sub="The plan and the nudges are back." onUndo={k.unpush} /></div>;
  return (
    <div className="nv-ks-erow">
      <span className="nv-ks-hold">{HOLD}</span>
      <div>
        <b>I am holding my own pushing today.</b>
        <small>Every number stays.</small>
        <Chip tone="ink" onClick={k.push} style={{ ...QP, marginTop: 8 }}>Push me anyway</Chip>
      </div>
    </div>
  );
}

/** Frame L: the Command hud, with its corner marks. */
export function KeepsakeHud({ k }) {
  const c = k?.card && !k.card.takenOff ? k.card : null;
  if (!c && !k?.ease) return null;
  return (
    <section className="nv-ks-hud nv-ks-slot" aria-label={c ? c.title : 'Nova is easing off today'}>
      {c && <>
        <div className="nv-ks-lab">{c.title}<span>Nova noticed</span></div>
        {c.state === 'countdown'
          ? <><Countdown c={c} />{c.say ? <p className="nv-ks-say">{c.say}</p> : null}</>
          : <p className="nv-ks-sent">{c.lines.map((l, i) => <span key={i}>{l}</span>)}</p>}
        <Why e={c.evidence} />
      </>}
      {c?.state === 'day' && c.dress && !(c.dress.takenDown && !c.dress.takenHere) && (
        <div className="nv-ks-ease2">
          {c.dress.takenHere ? <>
            <span>Taken down. Noted for next time.</span>
            <Interactive as="b" onClick={k.putUp} haptic="tick" role="button">Undo</Interactive>
          </> : <>
            <Interactive as="span" onClick={k.openSheet} haptic="tick" role="button" focusStyle={NO_TAP_RING}>{c.dress.credit}</Interactive>
            <Interactive as="b" onClick={k.takeDown} haptic="tick" role="button">Take it down</Interactive>
          </>}
        </div>
      )}
      {k.ease?.state === 'held' && (
        <div className="nv-ks-ease2" style={c ? undefined : { marginTop: 0, paddingTop: 0, borderTop: 0 }}>
          <span>Holding my own pushing today. Every number stays.</span>
          <Interactive as="b" onClick={k.push} haptic="tick" role="button">Push me anyway</Interactive>
        </div>
      )}
      {k.ease?.state === 'pushed' && (
        <div className="nv-ks-ease2" style={c ? undefined : { marginTop: 0, paddingTop: 0, borderTop: 0 }}>
          <span>Pushing again, as asked.</span>
          <Interactive as="b" onClick={k.unpush} haptic="tick" role="button">Undo</Interactive>
        </div>
      )}
    </section>
  );
}
