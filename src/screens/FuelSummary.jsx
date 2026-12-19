import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { afterLayout } from '../afterLayout.js';
import { Interactive } from '../Interactive.jsx';
import { LocalInput } from '../LocalInput.jsx';
import { useDictation } from '../useDictation.js';
import { SwipeRow } from '../SwipeRow.jsx';
import { ShopWeekCart, ShopWeekReceipt } from '../ShopWeek.jsx';
import { GlassSheet } from '../GlassSheet.jsx';
import { SafeVisual } from '../SafeVisual.jsx';
import { VoicePanel } from '../VoicePanels.jsx';
import { Button, Eyebrow, Meta } from '../Controls.jsx';
import { Pill } from '../AppleLayout.jsx';
import { PickItUpPanel } from './PickItUp.jsx';
import { CrossBars } from './Recipes.jsx';
import { FIcon } from '../FuelIcon.jsx';
import { CheckinPage } from '../CheckinViews.jsx';
import { PinnedEditSheet } from '../PinnedEditSheet.jsx';
import { CountUp } from '../CountUp.jsx';
import { useSearchMotion } from '../motion/useSearchMotion.js';
import { SearchCount } from '../motion/SearchCount.jsx';
import { AgainRail, RelogSheet, RelogReceipt, AmountTray } from './RelogSheet.jsx';
import { actionWord } from '../recipeRecentView.js';
import { FoodReadSlot } from '../FoodReadCard.jsx';
import { UndoReceipt as Receipt } from '../UndoReceipt.jsx';
import { GlassButton, MenuButton } from '../GlassButton.jsx';
import { Glyph } from '../Glyph.jsx';

// THE SUMMARY FUEL PAGE — mockup 59, variation A ("Fuel is the plate"), his
// pick on 27 Sep 2026. Recipes.jsx returns this under the `summary` style;
// cupertino and command keep Recipes.jsx exactly as it was.
//
// Top to bottom: the title; the plate (ONE instrument — protein a ring
// against its target, calories a bar against theirs, carbs and fat plain
// grams); the composer (type, photo, barcode, talk) with "Log it again"
// under it; then the cards he orders himself (3 Oct 2026, the Edit sheet at
// the foot, src/fuelCards.js): the day's log as rows that swipe the iOS way
// (a partial swipe uncovers Delete or Log again, a long one commits; every
// row comes off, a rotation row by un-ticking its slot), everything he has
// logged, the rotation as a strip of every dish tickable in place, and the
// two doors, Recipes and Pick it up. The bank is its own page (A · 2) and a recipe is
// a sheet (src/RecipeSheet.jsx, A · 3). The audit it answers is
// design/audits/redesign-2026-09/04-fuel.md: every inventoried feature is
// here, moved, never dropped.
//
// Everything it shows is v.fuelSummary (src/vals/valsFuelSummary.js), which
// reshapes the view model valsRecipes built; every action it calls is an
// existing app method. Nothing here fetches, posts or computes a total.

const NO_RING = {};
const PRESSED = { background: 'color-mix(in srgb, var(--nv-ink) 8%, transparent)' };
const kc = (n) => Math.round(Number(n) || 0).toLocaleString('en-AU');

// A text action in the house's sizes: 44pt tall, sentence case.
function Act({ children, onClick, tone, label, disabled }) {
  return (
    <Interactive as="span" className={`nv-fs-ta${tone ? ` ${tone}` : ''}`} onClick={disabled ? undefined : onClick} haptic="tick"
      aria-label={label} aria-disabled={disabled || undefined} focusStyle={NO_RING} base={disabled ? { opacity: 0.45, cursor: 'default' } : undefined}>{children}</Interactive>
  );
}

// THE TILE (mockup 101, 13 Oct 2026: "I like some of the icons used in fuel"):
// every card's header and every row wear one, a gradient square in the colour
// of what it is. Colour means something: protein cyan, calories green, held
// back amber, Nova's read violet, a rotation dish its slot's hue.
function Tile({ n, a, b, size }) {
  return (
    <span className={`nv-tile${size ? ` ${size}` : ''}`} style={{ '--a': a, ...(b ? { '--b': b } : null) }} aria-hidden="true">
      <FIcon n={n} />
    </span>
  );
}

// ---------------------------------------------------------------- the plate --
const RING = 128;
const STROKE = 12;
function PlateRing({ protein, unlogged, since }) {
  const r = (RING - STROKE) / 2;
  const c = 2 * Math.PI * r;
  // a break in the log (mockup 143 frame 6): the dashed ring the plate
  // already draws for a missing target, and a dash, never a zero
  if (unlogged) {
    return (
      <span className="nv-fs-ring" role="img" aria-label={`Protein: not logged since ${since}`}>
        <svg width={RING} height={RING} viewBox={`0 0 ${RING} ${RING}`} aria-hidden="true">
          <circle cx={RING / 2} cy={RING / 2} r={r} fill="none" stroke="var(--nv-fs-p)" strokeOpacity=".6" strokeWidth="6" strokeDasharray="3 6" />
        </svg>
        <span className="nv-fs-ring-c" aria-hidden="true"><b className="unk">—</b><small>protein<br />not logged</small></span>
      </span>
    );
  }
  const said = protein.state === 'dashed'
    ? `Protein ${protein.value} grams, no target set`
    : `Protein ${protein.value} of ${protein.target} grams`;
  return (
    <span className="nv-fs-ring" role="img" aria-label={said}>
      <svg width={RING} height={RING} viewBox={`0 0 ${RING} ${RING}`} aria-hidden="true">
        {protein.state === 'dashed' ? (
          // no target: a dashed ring and no arc, never a zero drawn as a verdict
          <circle cx={RING / 2} cy={RING / 2} r={r} fill="none" stroke="var(--nv-fs-p)" strokeOpacity=".75" strokeWidth="6" strokeDasharray="3 6" />
        ) : (
          <>
            <circle cx={RING / 2} cy={RING / 2} r={r} fill="none" stroke="var(--nv-sum-track)" strokeWidth={STROKE} />
            {protein.pct > 0 && (
              <circle cx={RING / 2} cy={RING / 2} r={r} fill="none" stroke="var(--nv-fs-p)" strokeWidth={STROKE} strokeLinecap="round"
                strokeDasharray={c} strokeDashoffset={c * (1 - protein.pct / 100)}
                style={{ filter: 'drop-shadow(0 0 5px color-mix(in srgb, var(--nv-fs-p) 55%, transparent))', '--nv-arc-full': c,
                  animation: 'nvArcIn .9s cubic-bezier(.2,.8,.2,1) .12s backwards', transition: 'stroke-dashoffset .9s cubic-bezier(.2,.8,.2,1)' }} />
            )}
          </>
        )}
      </svg>
      <span className="nv-fs-ring-c" aria-hidden="true">
        <b>{protein.value > 0 || protein.target != null ? <CountUp value={protein.value} fromZero /> : '—'}</b>
        <small>{protein.target != null ? <>of {protein.target} g<br />protein</> : <>g protein<br />no target</>}</small>
      </span>
    </span>
  );
}

function Plate({ p, onOpen, openRef }) {
  const k = p.kcal;
  const right = p.unlogged ? 'not logged' : k.target == null ? 'no target' : k.over > 0 ? `${kc(k.over)} over` : `${kc(k.left)} left`;
  const wk = p.weekKcal;
  return (
    <Interactive as="section" className="nv-sum-card nv-sum-rise nv-fs-plate" data-gr="back" style={{ '--i': 1, '--nv-sum-tint': 'var(--nv-fs-p)', '--nv-g2': 'var(--nv-fs-k)' }} onClick={onOpen} haptic="tick"
      aria-label={`Today's plate. ${p.line}. Open the week`} focusStyle={NO_RING}>
      <span ref={openRef} style={{ display: 'contents' }} />
      <div className="nv-sum-ch nv-fs-ch">
        <Tile n="fork" a="var(--nv-fs-p)" />
        <span>Today's plate</span>
        <span className="nv-sum-ch-meta">{p.when}</span>
      </div>
      <div className="nv-fs-pl">
        <PlateRing protein={p.protein} unlogged={p.unlogged} since={p.since} />
        <div className="nv-fs-side">
          <div>
            <div className="nv-fs-kh"><span>Calories{k.earned && <em className="nv-fs-earn"> +{k.earned.kcal}{right.length <= 8 && <i> {k.earned.label || 'earned'}</i>}</em>}</span><span>{right}</span></div>
            {p.unlogged ? (
              <>
                <span className="nv-fs-kv unk">—{k.target != null ? <small> of {kc(k.target)}</small> : null}</span>
                <div className="nv-fs-kbar unk" role="img" aria-label="Calories not logged" />
              </>
            ) : (
              <span className="nv-fs-kv"><CountUp value={k.value} format={kc} fromZero />{k.target != null ? <small> of {kc(k.target)}</small> : <small> kcal</small>}</span>
            )}
            {k.target != null && !p.unlogged && (
              <div className="nv-fs-kbar" role="img" aria-label={`${kc(k.value)} of ${kc(k.target)} kilocalories${k.earned ? `, ${k.earned.kcal} of them ${k.earned.label || 'earned'} today` : ''}`}>
                {k.earned && <i className="earn" style={{ left: `${k.earned.basePct}%` }} />}
                <i style={{ width: `${k.pct}%` }} />
                {k.earned && <i className="base" style={{ left: `${k.earned.basePct}%` }} />}
              </div>
            )}
          </div>
          {p.unlogged ? (
            <div className="nv-fs-mf"><span><b className="unk">—</b>carbs</span><span><b className="unk">—</b>fat</span></div>
          ) : p.macros2 ? (
            // carbs left and fat to go, each in its own hue (mockup 143 frame 7)
            <div className="nv-fs-mf2">
              {[['c', 'carbs', p.macros2.carbs, p.carbs.value], ['f', 'fat', p.macros2.fat, p.fat.value]].map(([key, word, m, grams]) => (
                <div key={key} className={`nv-fs-mm ${key}`} role="img" aria-label={m ? `${word}: ${m.value} of ${m.target} grams, ${m.word}` : `${word}: ${grams} grams`}>
                  <div className="v"><CountUp value={m ? m.value : grams} fromZero /><small> g</small></div>
                  <div className="l">{word}{m && <em>{m.word}</em>}</div>
                  {m && <div className="bar"><i style={{ width: `${m.pct}%` }} />{key === 'f' && <span className="floor" />}</div>}
                </div>
              ))}
            </div>
          ) : (
            <div className="nv-fs-mf">
              <span><b><CountUp value={p.carbs.value} fromZero /><small> g</small></b>carbs</span>
              <span><b><CountUp value={p.fat.value} fromZero /><small> g</small></b>fat</span>
            </div>
          )}
        </div>
      </div>
      {wk && (wk.slots ? (
        // during a break the week is its days, each said as what it was
        <div className="nv-fs-wk" role="img" aria-label={`This week: ${wk.right}`}>
          <div className="nv-fs-kh"><span>This week</span><span>{wk.right}</span></div>
          <div className="nv-fs-wdays">
            {wk.slots.map((d) => <span key={d.key} className={d.state === 'today' ? 't' : d.state === 'future' ? 'fu' : d.state === 'logged' ? 'in' : undefined}><i />{d.letter}</span>)}
          </div>
        </div>
      ) : (
        <div className="nv-fs-wk" role="img" aria-label={`This week: ${kc(wk.eaten)} of ${kc(wk.budget)} kilocalories${wk.rest ? `, counting ${wk.rest}` : ''}${wk.gaps ? `, ${wk.right}` : ''}`}>
          <div className="nv-fs-kh"><span>This week</span><span>{wk.right}</span></div>
          <span className="nv-fs-wv"><b>{kc(wk.eaten)}</b><small> of {kc(wk.budget)}{wk.rest ? ` · ${wk.rest}` : ''}</small></span>
          <div className="nv-fs-wbar"><i className={wk.over > 0 ? 'over' : undefined} style={{ width: `${wk.pct}%` }} /></div>
        </div>
      ))}
      <div className="nv-fs-gap">
        <b className={p.protein.target == null && !p.unlogged ? 'none' : undefined}>{p.line}</b>
        {/* going somewhere is grey with a chevron (mockup 144); the protein
            line beside it keeps its colour, being information, not a button */}
        {p.hasWeek && <span className="nv-fs-go nv-fs-go-q">The week<Glyph n="right" size={13} stroke={2.4} /></span>}
      </div>
    </Interactive>
  );
}

// ---------------------------------------------------------------- composer --
function Composer({ c, likely, likelyReceipt, again, manual: [manualOpen, setManualOpen] }) {
  const dict = useDictation(c.dictBase, (text) => c.set(text), null);
  const camRef = useRef(null);
  const hold = useRef({ t: 0, held: false, skip: false });
  const [holding, setHolding] = useState(false);
  const manualVisible = manualOpen || c.manual.hasData;
  const [readHeld, setReadHeld] = useState(false); // the read card is still on screen while Add writes
  const sending = c.canSend && !dict.on;
  return (
    <>
      <div className="nv-fs-comp nv-sum-rise" style={{ '--i': 2 }}>
        <input value={c.value} onChange={c.set} onKeyDown={c.onKey} disabled={c.busy} enterKeyHint="search"
          placeholder="What did you eat?" aria-label="What did you eat?" autoComplete="off" />
        {/* the camera is a label wrapping the input: on iOS that one element
            offers Take Photo or the library (Recipes.jsx has the reason) */}
        {/* HOLD THE CAMERA (13 Oct, faster logging): a tap still opens the
            review; a hold arms "log it straight from the photo" and opens the
            camera itself on release, inside the same gesture */}
        <label className={`nv-fs-ib nv-fs-cam${holding ? ' held' : ''}`} aria-label="Shoot or add photos. Hold to log straight from the photo"
          onPointerDown={() => { clearTimeout(hold.current.t); hold.current.held = false; hold.current.t = setTimeout(() => { hold.current.held = true; setHolding(true); c.armSnap?.(true); }, 450); }}
          onPointerUp={() => { clearTimeout(hold.current.t); if (hold.current.held) { hold.current.held = false; hold.current.skip = true; setHolding(false); camRef.current?.click(); } }}
          onPointerCancel={() => { clearTimeout(hold.current.t); if (hold.current.held) { hold.current.held = false; setHolding(false); c.armSnap?.(false); } }}
          onClick={(e) => { if (hold.current.skip && e.target !== camRef.current) { hold.current.skip = false; e.preventDefault(); } }}
          onContextMenu={(e) => e.preventDefault()}>
          <FIcon n="photo" />
          <i className="nv-fs-holdring" aria-hidden="true" />
          <input ref={camRef} type="file" accept="image/*" multiple onChange={c.addPhotos} disabled={c.busy} />
        </label>
        <Interactive as="span" className="nv-fs-ib" onClick={c.busy ? undefined : c.openBarcode} aria-label="Scan a barcode" haptic="tick" focusStyle={NO_RING}>
          <FIcon n="code" />
        </Interactive>
        {sending ? (
          <Interactive as="span" className="nv-fs-ib send" onClick={c.send} aria-label="Look this food up" haptic="commit" focusStyle={NO_RING}>
            <FIcon n="up" />
          </Interactive>
        ) : dict.supported ? (
          <Interactive as="span" className="nv-fs-ib talk" data-on={dict.on ? 'true' : undefined} onClick={dict.toggle}
            aria-label={dict.on ? 'Stop dictating' : 'Say it'} haptic="tick" focusStyle={NO_RING}>
            <FIcon n="mic" />
          </Interactive>
        ) : null}
      </div>

      {/* the line under the well, only when it has news: the tap landed,
          or the entry lands on a day that is not today */}
      {(c.busy || c.logsTo) && (
        <div className={`nv-fs-status${c.busy ? ' busy' : ''}`} role="status">
          <i aria-hidden="true" />
          <span style={{ minWidth: 0 }}>{c.busy ? (c.slow ? 'Still looking. A named product can take a moment.' : 'Looking it up…') : c.logsTo}</span>
        </div>
      )}

      {c.recipeMatches.length > 0 && (
        <div className="nv-sum-card nv-fs-list nv-deck-rise" data-gr="focus" style={{ marginTop: '10px', '--nv-sum-tint': 'var(--nv-fs-k)' }} aria-label="Matches">
          {c.recipeMatches.map((r) => (
            <Interactive key={r.id} as="div" className="nv-fs-lrow" onClick={r.open} haptic={r.kind === 'log' ? 'commit' : 'tick'} activeStyle={PRESSED} focusStyle={NO_RING}
              aria-label={r.kind === 'log' ? `Log ${r.name}. ${r.sub}` : `${r.name}, from your recipes. Open it to choose a portion`} base={{ gridTemplateColumns: '30px minmax(0, 1fr) auto' }}>
              <Tile n={r.kind === 'log' ? 'plate' : 'book'} a={r.kind === 'log' ? 'var(--nv-fs-k)' : 'var(--nv-fs-hold)'} />
              <span className="nv-fs-lx"><span className="nv-fs-nm">{r.name}</span><span className="nv-fs-sv">{r.sub}</span></span>
              {r.kind === 'log' ? <span className="nv-fs-tag">Log</span> : <FIcon n="right" className="nv-fs-cv" />}
            </Interactive>
          ))}
          <p className="nv-fs-sv" style={{ margin: 0, padding: '8px 12px 10px', whiteSpace: 'normal' }}>Return asks Nova to estimate something new.</p>
        </div>
      )}

      {/* LIKELY NOW (13 Oct, his yes to faster logging): three one-tap logs in
          place of the "Log it again" rail, each saying why it is there
          (src/fuelSummaryFacts.js likelyNow). A rotation dish is a tick, so
          its receipt and Undo ride the rotation's rails. */}
      {again}
      {!again && likely?.length > 0 && (
        <>
          <div className="nv-fs-rhd nv-sum-rise" style={{ '--i': 2, marginTop: '16px' }}>
            <span className="nv-fs-hk" style={{ margin: 0 }}>Likely now</span>
            <span className="nv-fs-rcount">tap once to log</span>
          </div>
          <div className="nv-fs-rail nv-fs-likely nv-sum-rise" style={{ '--i': 2 }} role="group" aria-label="Likely now">
            {likely.map((it) => (
              <Interactive key={it.key} as="span" className="nv-sum-card nv-fs-lk" data-gr="back" style={{ '--nv-sum-tint': it.hue || 'var(--nv-vi)' }} onClick={it.log} haptic="commit" focusStyle={NO_RING}
                aria-label={`Log ${it.name}, ${it.p} grams protein, ${it.kcal} kilocalories. ${it.why}`}>
                <Tile n="plate" a={it.hue || 'var(--nv-vi)'} />
                <span className="nv-fs-lx"><span className="nv-fs-nm">{it.name}</span><span className="nv-fs-sv">{it.why} · <span className="nv-fs-p">{it.p} g</span></span></span>
              </Interactive>
            ))}
          </div>
          {likelyReceipt && <Receipt key={likelyReceipt.key} tone="fuel" icon="check" r={likelyReceipt} />}
        </>
      )}

      {/* the slower way in, typing the macros by hand, lives in Fuel's + since
          mockup 144; the quiet word under the rail is left only to put the
          open form away */}
      {/* with a read on the page the same words sit under its card instead */}
      {!c.read && !readHeld && manualOpen && (
        <div style={{ display: 'flex', margin: '2px 0 -12px -6px' }}>
          <Act tone="quiet" onClick={() => setManualOpen((o) => !o)}>{manualVisible ? 'Hide the macros' : 'Type the macros'}</Act>
        </div>
      )}
      <InProgress c={c} manualVisible={manualVisible} onHold={setReadHeld} />
    </>
  );
}

// WHAT GROWS UNDER THE WELL, and only while a log is in progress: the
// photos waiting to be read, Nova's question, the lines it found, "say
// what's different", the macros by hand. Each is the view model's own.
function InProgress({ c, manualVisible, onHold }) {
  return (
    <>
      {c.photoCount > 0 && (
        <div className="nv-sum-card nv-fs-work nv-deck-rise">
          <span className="nv-fs-work-h">{c.photoCount} photo{c.photoCount === 1 ? '' : 's'} to read</span>
          <div className="nv-fs-thumbs">
            {c.photos.map((ph, i) => (
              <span key={`${i}-${ph.src.slice(-24)}`}>
                <img src={ph.src} alt="" />
                <button type="button" onClick={ph.remove} aria-label="Take this photo out"><i><FIcon n="x" /></i></button>
              </span>
            ))}
          </div>
          <div className="nv-fs-frow">
            <input className="nv-fs-field" value={c.note} onChange={c.setNote} placeholder="A note, like “ate half” (optional)" aria-label="A note for the photos" />
            <Button tone="good" onClick={c.canRunScan ? c.runScan : undefined} disabled={!c.canRunScan}>{c.busy ? 'Reading…' : 'Read them'}</Button>
          </div>
          <Meta as="div" tone="faint" style={{ marginTop: '8px' }}>Up to five: labels and the food itself. More photos and a note give a sharper estimate.</Meta>
        </div>
      )}
      {c.question && (
        <div className="nv-sum-card nv-fs-work nv-deck-rise" style={{ boxShadow: 'inset 0 0 0 1px color-mix(in srgb, var(--nv-gold) 36%, transparent)' }}>
          {/* gold is earned here: Nova asked, and files nothing until he answers */}
          <span className="nv-fs-work-h ask">Nova asks</span>
          <p style={{ margin: '6px 0 0', font: '400 17px/1.35 var(--nv-font-serif)', color: 'var(--nv-ink)' }}>{c.question.text}</p>
          {c.question.canAnswer ? (
            <div className="nv-fs-frow">
              <input className="nv-fs-field" value={c.question.answer} onChange={c.question.setAnswer} aria-label="Your answer"
                onKeyDown={(e) => { if (e.key === 'Enter' && !c.busy) c.question.send(); }} placeholder="“the whole packet”, “about 300 g”" />
              <Button tone="undecided" onClick={c.question.send} disabled={c.busy || !String(c.question.answer || '').trim()}>{c.busy ? 'Refining…' : 'Answer'}</Button>
            </div>
          ) : <Meta as="div" tone="faint" style={{ marginTop: '6px' }}>Adjust the numbers below if they need it. Saving works either way.</Meta>}
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}><Act tone="quiet" onClick={c.question.dismiss}>Keep it as it is</Act></div>
        </div>
      )}
      {/* always mounted: it holds the card while Add's write is in flight */}
      <FoodReadSlot read={c.read} pending={c.pending} refine={c.refine} saveToRecipe={c.saveToRecipe} error={c.error}
        cardClass="nv-sum-card nv-fs-work" onHold={onHold}
        renderQuiet={(toggle, open) => <div className="nv-fr-quiet"><Act tone="quiet" onClick={toggle}>{open ? 'Hide the macros' : 'Type the macros'}</Act></div>} />
      {!c.read && c.pending && (
        <div className="nv-sum-card nv-fs-work nv-deck-rise">
          <span className="nv-fs-work-h" style={{ color: 'var(--nv-fs-k)' }}>Found {c.pending.count} lines</span>
          <div className="nv-fs-lines">
            {c.pending.lines.map((l) => (
              <div key={l.key} className={`nv-fs-line${l.fresh ? ' fresh nv-deck-rise' : ''}`} title={l.source || undefined}>
                <span>{l.name}{l.grams ? `, ${l.grams} g` : ''}</span>
                <span>{l.macros.replace(/(\d+)P · /, '$1 g protein · ')}</span>
              </div>
            ))}
          </div>
          <Meta as="div" tone="faint" style={{ marginTop: '6px' }}>They ride with the entry. Any one of them can go after it is logged.</Meta>
        </div>
      )}
      {!c.read && c.refine && (
        <div className="nv-sum-card nv-fs-work nv-deck-rise">
          <span className="nv-fs-work-h">Say what’s different</span>
          {c.refine.thread.map((t) => (
            <div key={t.key} className="nv-fs-turn nv-deck-rise" style={{ marginTop: '8px' }}>
              <span className="nv-fs-said">{t.said}</span>
              <span style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'baseline' }}>
                {t.removed.map((n) => <span key={`r-${n}`} className="gone">{n}</span>)}
                {t.added.map((n) => <span key={`a-${n}`} className="came">{n}</span>)}
                {t.delta && <span className="nv-fs-k">{t.delta}</span>}
              </span>
              {t.changes && <Meta tone="faint">{t.changes}</Meta>}
            </div>
          ))}
          <div className="nv-fs-frow">
            <input className="nv-fs-field" value={c.refine.value} onChange={c.refine.set} aria-label="Correct the estimate"
              onKeyDown={(e) => { if (e.key === 'Enter' && !c.refine.busy) c.refine.send(); }}
              placeholder={c.refine.thread.length ? 'Anything else different?' : 'Anything different? “the rissole was vegetarian”'} />
            <Button tone="cyan" onClick={c.refine.send} disabled={c.refine.busy || !String(c.refine.value || '').trim()}>{c.refine.busy ? 'Refining…' : 'Refine'}</Button>
          </div>
          <Meta as="div" tone="faint" style={{ marginTop: '6px' }}>Correct it as often as you like. Nothing is logged until Add.</Meta>
        </div>
      )}
      {manualVisible && !c.read && (
        <div className="nv-sum-card nv-fs-work nv-deck-rise">
          <span className="nv-fs-work-h">The macros, by hand</span>
          <input className="nv-fs-field" style={{ marginTop: '8px' }} value={c.manual.name} onChange={c.manual.setName} placeholder="What did you eat?" aria-label="What you ate" />
          <div className="nv-fs-macros">
            {c.manual.fields.map((f) => (
              <label key={f.key}>{f.label}
                <input className="nv-fs-field" type="number" inputMode="decimal" value={f.value} onChange={f.set} placeholder={f.hint || undefined} aria-label={f.label} />
              </label>
            ))}
          </div>
          <div className="nv-fs-frow" style={{ justifyContent: 'space-between' }}>
            {c.saveToRecipe ? <Act tone="quiet" onClick={c.saveToRecipe}>Save to my recipes</Act> : <span />}
            <Button tone="good" onClick={c.manual.submit} disabled={c.manual.busy}>{c.manual.busy ? 'Adding…' : 'Add'}</Button>
          </div>
        </div>
      )}
      {c.error && <p className="nv-fs-err" role="alert">{c.error}</p>}
    </>
  );
}

// ------------------------------------------------------------------- the log --
// the house receipt and its countdown ring live in src/UndoReceipt.jsx (shared with Home from mockup 143)

function LogRow({ row, open, onToggle, edit }) {
  const time = row.time;
  const lineCount = row.lines.length;
  return (
    <div>
      <div className="nv-fs-swipe">
        {/* iOS's grammar (SwipeRow): a partial swipe left uncovers Delete and
            stays open on it, a long one deletes with the row sliding out and
            folding away; right does the same for Log again. A rotation row's
            delete un-ticks its slot for that day (removeFoodLogRow). */}
        <SwipeRow radius={0}
          right={{ label: 'Log again', icon: <FIcon n="again" />, tone: 'var(--nv-fs-k)', run: row.relog }}
          left={{ label: 'Delete', icon: <FIcon n="trash" />, tone: 'var(--nv-fs-rm)', run: row.remove, collapse: true }}>
          <Interactive as="div" className="nv-fs-lrow log" onClick={onToggle} haptic="tick" activeStyle={PRESSED} focusStyle={NO_RING}
            aria-expanded={open} aria-label={`${row.name}, ${row.p} grams protein, ${row.kcal} kilocalories${lineCount > 1 ? `, ${lineCount} lines` : ''}. Swipe right to log it again, left to delete, or open it for Remove.`}>
            <Tile n="plate" a={row.fromRotation ? 'var(--nv-fs-k)' : 'var(--nv-fs-p)'} />
            <span className="nv-fs-lx">
              <span className="nv-fs-nm">{row.name}</span>
              <span className="nv-fs-sv">{row.queued && <span style={{ color: 'var(--nv-gold)' }}>{row.queued} · </span>}<span className="nv-fs-p">{row.p} g</span> protein · <span className="nv-fs-k">{kc(row.kcal)}</span> kcal{row.tail ? ` · ${row.tail}` : ''}{row.edited ? ' · edited' : ''}</span>
            </span>
            <span className="nv-fs-tm">{time ? <>{time.clock}<small>{time.ampm}</small></> : <small>—</small>}</span>
          </Interactive>
        </SwipeRow>
      </div>
      {open && (
        <div className="nv-fs-open">
          {/* THE ITEMISED PLATE: its lines, each droppable; the entry's figures
              are the server's sum of what is left */}
          {row.lines.map((l) => (
            <div key={l.id} className="nv-fs-ln">
              <span className="nv-fs-lx"><span className="nv-fs-nm">{l.name}</span><span className="nv-fs-sv">{l.sub}</span></span>
              <Interactive as="span" className="nv-fs-x" onClick={l.remove} aria-label={`Drop ${l.name} from ${row.name}`} haptic="tick" focusStyle={NO_RING}><FIcon n="x" /></Interactive>
            </div>
          ))}
          {edit && row.editing ? (
            <div className="nv-deck-rise" style={{ paddingTop: '8px' }}>
              <input className="nv-fs-field" value={edit.name} onChange={edit.setName} aria-label="Name" />
              <div className="nv-fs-macros">
                {edit.fields.map((f) => (
                  <label key={f.key}>{f.key === 'p' ? 'Protein' : f.key === 'c' ? 'Carbs' : f.key === 'f' ? 'Fat' : 'kcal'}
                    <input className="nv-fs-field" inputMode="decimal" value={f.value} onChange={f.set} placeholder={f.hint || undefined} aria-label={f.label} />
                  </label>
                ))}
              </div>
              <Eyebrow as="div" style={{ marginTop: '10px' }}>Ate less</Eyebrow>
              <div className="nv-fs-chips" style={{ marginTop: '6px' }}>
                {edit.quick.map((q) => <Interactive key={q.label} as="span" onClick={q.apply} haptic="tick" focusStyle={NO_RING}>{q.label}</Interactive>)}
              </div>
              <div className="nv-fs-frow" style={{ justifyContent: 'flex-end' }}>
                <Act tone="quiet" onClick={edit.cancel}>Cancel</Act>
                <Button onClick={edit.save}>Save</Button>
              </div>
            </div>
          ) : (
            <div className="nv-fs-acts">
              <Act onClick={row.edit} label={`Edit ${row.name}, or say you ate less of it`}>Edit or ate less</Act>
              <Act tone="quiet" onClick={row.toRecipe}>Save to my recipes</Act>
              {/* the plain way off, for anyone who does not swipe */}
              <Act tone="rm" onClick={row.remove} label={`${row.removeWord}: ${row.name}`}>{row.removeWord}</Act>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function History({ h, i }) {
  return (
    <>
      <div className="nv-sum-card nv-fs-doors nv-sum-rise" data-gr="link" style={{ marginTop: '12px', '--i': i }}>
        <Interactive as="div" className="nv-fs-door" onClick={h.toggle} haptic="tick" focusStyle={NO_RING} aria-expanded={h.open}>
          <Tile n="list" a="var(--nv-ink60)" />
          <span className="nv-fs-lx"><span className="nv-fs-nm">Everything you’ve logged</span><span className="nv-fs-sv">Log again, or save to your recipes</span></span>
          <span />
          <FIcon n="right" className="nv-fs-cv" />
        </Interactive>
        {h.open && (
          <div className="nv-fs-rpanel">
            {!h.loaded && <div className="nv-fs-sk" aria-hidden="true"><span><i /><i /></span><b /></div>}
            {h.loaded && !h.items.length && <p className="nv-fs-empty" style={{ padding: '8px 0' }}>Nothing logged yet. Foods you log collect here, and the newest ride the rail under the field.</p>}
            {h.items.map((it) => (
              <div key={it.key} className="nv-fs-ln" style={{ gridTemplateColumns: 'minmax(0, 1fr) auto' }}>
                <span className="nv-fs-lx"><span className="nv-fs-nm">{it.name}</span><span className="nv-fs-sv">{it.sub}{it.seen ? ` · ${it.seen}` : ''}</span></span>
                <span style={{ display: 'flex' }}>
                  <Act tone="fuel" onClick={it.relog} label={`Log ${it.name} again`}>Log</Act>
                  <Act tone="quiet" onClick={it.toRecipe} label={`Save ${it.name} to your recipes`}>Save</Act>
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

function Log({ log, i }) {
  const [openId, setOpenId] = useState(null);
  return (
    <>
      <div className="nv-fs-lhead nv-sum-rise" style={{ '--i': i }}>
        <h2>{log.heading}</h2>
        {/* the day steps back and forward (mockup 144 frame 5); forward is
            dim on today, and a hold on either says which day it shows */}
        {(log.prev || log.next) && (
          <span className="nv-fs-daystep">
            <GlassButton glyph="left" size={34} onClick={log.prev?.go} disabled={!log.prev} label={log.prev ? `Show ${log.prev.label}'s log` : 'No earlier day'} />
            <GlassButton glyph="right" size={34} onClick={log.next?.go} disabled={!log.next} label={log.next ? `Show ${log.next.label}'s log` : 'Today is the newest day'} />
          </span>
        )}
      </div>
      {log.days && (
        <div className="nv-fs-drail" role="group" aria-label="Which day">
          {log.days.map((d) => (
            <Interactive key={d.key} as="span" onClick={d.pick} aria-pressed={d.active} haptic="tick" focusStyle={NO_RING} aria-label={d.label}>
              <b>{d.num}</b>{d.short}
            </Interactive>
          ))}
        </div>
      )}
      <div className="nv-sum-card nv-sum-rise nv-fs-list" data-gr="back" style={{ '--i': i, '--nv-sum-tint': 'var(--nv-fs-p)' }}>
        {log.rows.length === 0 && <p className="nv-fs-empty" style={{ margin: 0 }}>{log.empty}</p>}
        {log.rows.map((row) => (
          <LogRow key={row.id} row={row} open={openId === row.id} edit={log.edit}
            onToggle={() => setOpenId((o) => (o === row.id ? null : row.id))} />
        ))}
      </div>
      {log.receipts.map((r) => <Receipt key={r.key} r={r} />)}
      {log.total && <p className="nv-fs-total">{log.total}</p>}
    </>
  );
}

// ------------------------------------------------------------ Right now --
// One card, one situation (src/fuelNow.js). Silent when nothing applies.
function NowCard({ n, openKitchen }) {
  return (
    <section className="nv-sum-card nv-sum-rise nv-fs-now" data-gr="focus" style={{ '--i': 3, '--nv-sum-tint': 'var(--nv-cy)', '--nv-g2': 'var(--nv-vi)' }} aria-label="Right now">
      <div className="nv-sum-ch nv-fs-ch">
        <Tile n="bolt" a="var(--nv-cy)" b="var(--nv-vi)" />
        <span>Right now</span><i className="nv-fs-live" aria-hidden="true" />
        <span className="nv-sum-ch-meta">{n.clock}</span>
      </div>
      <p className="nv-fs-nowl">{n.line}</p>
      <p className="nv-fs-nowy">{n.why}</p>
      {n.proj && (
        <div className="nv-fs-proj" role="img" aria-label={`${n.proj.now} grams now, ${n.proj.now + n.proj.add} with this meal, of ${n.proj.target}`}>
          <div className="nv-fs-projbar">
            <i style={{ width: `${Math.min(100, (n.proj.now / (n.proj.target * 1.3)) * 100)}%` }} />
            <i className="add" style={{ left: `${Math.min(100, (n.proj.now / (n.proj.target * 1.3)) * 100)}%`, width: `${Math.min(100, (n.proj.add / (n.proj.target * 1.3)) * 100)}%` }} />
            <b style={{ left: `${100 / 1.3}%` }} />
          </div>
          <div className="nv-fs-projk"><span>{n.proj.now} g now</span><span>+{n.proj.add} g → {n.proj.now + n.proj.add} g</span></div>
        </div>
      )}
      {n.actions.length > 0 && (
        <div className="nv-fs-nowa">
          {n.actions.map((a, i) => (
            <Interactive key={a.label} as="span" className={`nv-fs-pill${i === 0 ? ' go' : ''}`} haptic={i === 0 ? 'commit' : 'tick'} focusStyle={NO_RING}
              onClick={a.kind === 'kitchen' ? openKitchen : a.run || undefined}>{a.label}</Interactive>
          ))}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------- Today's read --
// Folded to one line by default (his ask: "normally toggled to be collapsed
// but I am able to scroll down and log a meal much quicker"). The breakdown
// and the score are src/fuelRead.js; the planned part is drawn dashed.
const READ_HUE = { p: ['var(--nv-fs-p)', 'prot'], kcal: ['var(--nv-fs-k)', 'flame'], f: ['var(--nv-fs-f)', 'drop'] };
function ReadCard({ r }) {
  const [open, setOpen] = useState(false);
  const C = 2 * Math.PI * 22;
  const groups = r.state === 'empty' ? [] : [
    { key: 'ok', label: r.state === 'done' ? 'Helped' : 'On track', tone: 'good', facts: r.facts.filter((x) => x.ok === true) },
    { key: 'no', label: r.state === 'done' ? 'Held back' : 'Watch', tone: 'hold', facts: r.facts.filter((x) => x.ok === false) },
    { key: 'fx', label: 'For reference', tone: 'ref', facts: r.facts.filter((x) => x.ok === null) },
  ].filter((g) => g.facts.length);
  return (
    <section className={`nv-sum-card nv-sum-rise nv-fs-read${open ? ' open' : ''}`} data-gr="focus" style={{ '--i': 4, '--nv-sum-tint': 'var(--nv-vi)', '--nv-g2': r.dots.includes('warn') ? 'var(--nv-fs-hold)' : 'var(--nv-fs-k)', '--nv-g3': 'var(--nv-fs-p)' }} aria-label="Today's read">
      <Interactive as="div" className="nv-fs-fold" onClick={() => setOpen((o) => !o)} haptic="tick" focusStyle={NO_RING} aria-expanded={open}
        aria-label={`Today's read. ${r.news}${r.score ? ` Score ${r.score.value}${r.score.projected ? ', projected' : ''}.` : ''} ${open ? 'Fold it' : 'Open it'}`}>
        <Tile n="read" a="var(--nv-vi)" />
        <span className="nv-fs-lx">
          <span className="nv-fs-nm">Today's read
            {r.dots.length > 0 && <span className="nv-fs-dots" aria-hidden="true">{r.dots.map((d, i) => <i key={i} className={d} />)}</span>}
            {r.score && <b className="nv-fs-sc">{r.score.value}{r.score.projected ? '*' : ''}</b>}
          </span>
          <span className="nv-fs-sv wrap">{r.news}</span>
        </span>
        <FIcon n="right" className="nv-fs-cv nv-fs-chev" />
      </Interactive>
      <div className="nv-fs-fb"><div>
        {r.state === 'empty' && <p className="nv-fs-wait">Nothing logged yet today. The read fills in as you log.</p>}
        {r.score && (
          <div className="nv-fs-score">
            <svg viewBox="0 0 56 56" aria-hidden="true"><circle cx="28" cy="28" r="22" fill="none" stroke="var(--nv-sum-track)" strokeWidth="6" />
              <circle cx="28" cy="28" r="22" fill="none" stroke={r.score.value >= 80 ? 'var(--nv-fs-k)' : 'var(--nv-fs-hold)'} strokeWidth="6" strokeLinecap="round"
                strokeDasharray={r.score.projected ? `${(C * r.score.value / 100).toFixed(1)} ${C}` : C} strokeDashoffset={r.score.projected ? 0 : C * (1 - r.score.value / 100)} transform="rotate(-90 28 28)" /></svg>
            <span><b>{r.score.value}</b><small>{r.score.projected ? `of 100, projected if ${r.plan} go${r.plan.includes(' and ') ? '' : 'es'} as planned` : 'of 100 · the day as logged'}</small></span>
          </div>
        )}
        {groups.map((g) => (
          <div key={g.key}>
            <span className={`nv-fs-grp ${g.tone}`}>{g.label}</span>
            {g.facts.map((x) => {
              const hue = x.ok === false ? 'var(--nv-fs-hold)' : READ_HUE[x.key][0];
              return (
                <div key={x.key} className="nv-fs-fr">
                  <Tile n={READ_HUE[x.key][1]} a={hue} />
                  <span className="nv-fs-lx"><span className="nv-fs-nm">{x.label}</span><span className="nv-fs-sv wrap">{x.sub}</span></span>
                  <span className="nv-fs-frn">{x.value.toLocaleString('en-AU')}<small>{x.unit}</small></span>
                  <span className="nv-fs-mt" style={{ '--c': hue }}>
                    {x.then > x.now && <i className="then" style={{ width: `${(x.then * 100).toFixed(1)}%` }} />}
                    <i style={{ width: `${(x.now * 100).toFixed(1)}%` }} />
                    {x.mark != null && <b style={{ left: `${(x.mark * 100).toFixed(1)}%` }} />}
                  </span>
                </div>
              );
            })}
          </div>
        ))}
        {r.score && <p className="nv-fs-how">How this is scored: protein is worth 50 (your share of the floor), calories 50 (less one point for every 2% away from the target). Fat has no target in your profile, so it is shown, not judged.</p>}
      </div></div>
    </section>
  );
}

// ----------------------------------------------------- one tile per slot --
// His words (13 Oct): "this should only be one tile for meal one, two and
// three (as well as the pre-workout tile) plus the ability to click on a
// skeleton + label at the far end ... so that I can then add an additional
// meal to the rotation". Swap cycles the slot's options; the dots say which.
function SlotRail({ rot, onOpen, onAdd, i }) {
  const railRef = useRef(null);
  const T = rot.tiles;
  useLayoutEffect(() => {
    const rail = railRef.current;
    if (!rail || !T.nextKey) return undefined;
    // the rail starts at the start (mockup 101) unless dishes he has already
    // eaten sit before the next one; an empty slot is never scrolled past
    const before = T.tiles.slice(0, T.tiles.findIndex((t) => t.key === T.nextKey));
    if (!before.some((t) => !t.empty && t.eaten)) { rail.scrollLeft = 0; return undefined; }
    // read where the next tile sits once the browser has laid the page out
    // (still before the first paint), not inside the commit: here it forced
    // the whole Fuel screen's layout, 32 ms at 4x (fluidity audit, finding 3)
    const key = T.nextKey;
    return afterLayout(rail, () => {
      const el = rail.querySelector(`[data-tile="${CSS.escape(key)}"]`);
      if (el) rail.scrollLeft = Math.max(0, el.offsetLeft - parseFloat(getComputedStyle(rail).paddingLeft || '0'));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [T.dayKey]);
  return (
    <div ref={railRef} className="nv-fs-strip nv-sum-rise" style={{ '--i': i }} role="list" aria-label="The rotation, one tile per meal">
      {T.tiles.map((t) => {
        const hue = t.hue ? `rgb(${t.hue})` : 'var(--nv-ink60)';
        if (t.empty) {
          return (
            <Interactive key={t.key} as="div" role="listitem" className="nv-fs-rt empty" data-tile={t.key} onClick={onOpen} haptic="tick" focusStyle={NO_RING}
              style={{ '--h': hue }} aria-label={`${t.slotName}: nothing planned. Pick one`}>
              <Tile n="plate" a={hue} />
              <span className="nv-fs-rt-slot">{t.slotName}</span>
              <span className="nv-fs-rt-nm quiet">Nothing here yet</span>
              <span className="nv-fs-skl" aria-hidden="true"><i /><i /></span>
              <span className="nv-fs-rt-m nv-fs-go">Pick one<FIcon n="right" /></span>
            </Interactive>
          );
        }
        return (
          <div key={t.key} role="listitem" className={`nv-sum-card nv-fs-rt${t.eaten ? ' on' : ''}`} data-gr="back" data-tile={t.key} style={{ '--h': hue, '--nv-sum-tint': hue }}>
            <Interactive as="span" className="nv-fs-rt-body" onClick={onOpen} haptic="tick" focusStyle={NO_RING}
              aria-label={`${t.slotName}: ${t.name}, ${t.p} grams protein, ${t.kcal} kilocalories${t.eaten ? ', eaten' : ''}${t.count > 1 ? `, option ${t.index + 1} of ${t.count}` : ''}. Open the rotation`}>
              <Tile n="plate" a={hue} />
              <span className="nv-fs-rt-slot">{t.slotName}</span>
              <span className="nv-fs-rt-nm" key={t.id}>{t.name}{t.variant ? ` · ${t.variant}` : ''}</span>
              <span className="nv-fs-rt-m"><span className="nv-fs-p">{t.p} g</span> · <span className="nv-fs-k">{kc(t.kcal)}</span> kcal</span>
              {t.portionsLeft != null && <span className={`nv-fs-rt-f${t.out ? ' out' : t.portionsLeft <= 1 ? ' low' : ''}`}>{t.out ? 'Out, cook more' : `${t.portionsLeft} in the fridge`}</span>}
            </Interactive>
            {t.count > 1 && (
              <span className="nv-fs-opts">
                <span aria-hidden="true">{Array.from({ length: t.count }, (_, k) => <i key={k} className={k === t.index ? 'on' : undefined} />)}</span>
                {/* a small move is a glyph (mockup 144 frame 5); hold it for its words */}
                {t.swap && <GlassButton glyph="swap" size={30} style={{ margin: '1px 0' }} onClick={t.swap} label={`Swap ${t.slotName} to ${t.alt?.name || 'the next option'}`} />}
              </span>
            )}
            <Interactive as="span" className="nv-fs-rt-tk" onClick={t.toggle} haptic={t.eaten ? 'tick' : 'commit'} focusStyle={NO_RING} aria-pressed={t.eaten}
              aria-label={t.eaten ? `${t.name} is ticked. Take it back off` : `Tick it: log ${t.name}`}>
              <i><FIcon n="check" /></i>
            </Interactive>
          </div>
        );
      })}
      {rot.tiles.addMeal && (
        <Interactive as="div" role="listitem" className="nv-fs-rt add" onClick={onAdd} haptic="tick" focusStyle={NO_RING} aria-label="Add a meal, snack or pre-workout to the rotation">
          <span className="nv-fs-plus" aria-hidden="true"><FIcon n="plus" /></span>
          <span className="nv-fs-rt-nm">Add</span>
          <span className="nv-fs-rt-m wrap">a meal, snack or pre-workout</span>
        </Interactive>
      )}
    </div>
  );
}

// Add to the rotation: name the slot, then the rotation opens to fill it.
// Pre-workout and Meal 1 to 3 are fixed (280e231); these are the extras.
const ADD_LABELS = ['Meal 4', 'Snack', 'Post-workout', 'Supper'];
// a suggestion never repeats a name he already has: Snack becomes Snack 2
const freeName = (base, taken) => {
  if (!taken.has(base.toLowerCase())) return base;
  const m = /^(.*?)(?:\s(\d+))?$/.exec(base);
  for (let n = Number(m[2] || 1) + 1; n < 20; n += 1) { const t = `${m[1]} ${n}`; if (!taken.has(t.toLowerCase())) return t; }
  return base;
};
function AddSlotSheet({ onAdd, onClose, taken = [] }) {
  const have = new Set(taken.map((t) => String(t).toLowerCase()));
  const labels = ADD_LABELS.map((l) => freeName(l, have));
  const [label, setLabel] = useState(labels[0]);
  const [own, setOwn] = useState(false);
  const name = label.trim();
  return (
    <GlassSheet label="Add to the rotation" onClose={onClose} originEl={null}>
      <div className="nv-fs" style={{ padding: '0 2px' }}>
        <div className="nv-fs-rhead"><div><h2>Add to the rotation</h2><p>Name it, then pick what goes in it. Any slot can be renamed the same way.</p></div></div>
        <div className="nv-fs-chips" style={{ marginTop: '12px' }} role="group" aria-label="Its name">
          {labels.map((l) => <Interactive key={l} as="span" onClick={() => { setOwn(false); setLabel(l); }} aria-pressed={!own && label === l} haptic="tick" focusStyle={NO_RING}>{l}</Interactive>)}
          <Interactive as="span" onClick={() => { setOwn(true); setLabel(''); }} aria-pressed={own} haptic="tick" focusStyle={NO_RING}>Own name…</Interactive>
        </div>
        {own && <input className="nv-fs-field" autoFocus style={{ marginTop: '10px' }} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Second breakfast, supper…" aria-label="Name it" />}
        <div className="nv-fs-frow" style={{ justifyContent: 'flex-end' }}>
          <Act tone="quiet" onClick={onClose}>Cancel</Act>
          <Button onClick={() => { if (name) { onAdd(name); onClose(); } }} disabled={!name}>Add {name || 'it'}</Button>
        </div>
      </div>
    </GlassSheet>
  );
}

// THE ROTATION, WHOLE: every slot and its options, behind the one row.
// Everything the rotation card did on the old page — tick, make it the one
// that counts, swap to a version, drop, rename, add a meal — in words and
// 44pt targets, with no hold menus and no window.prompt.
function KitchenSheet({ rot, onClose, openRecipes, originEl }) {
  const [naming, setNaming] = useState(null);   // a slot key being renamed, or 'new'
  const [label, setLabel] = useState('');
  const commit = (fn) => { const l = label.trim(); if (l) fn(l); setNaming(null); setLabel(''); };
  return (
    <GlassSheet label="The rotation" onClose={onClose} originEl={originEl}>
      <div className="nv-fs" style={{ padding: '0 2px' }}>
        <div className="nv-fs-rhead"><div><h2>The rotation</h2><p>{rot.eatenLine}</p></div></div>
        {rot.slots.map((s) => (
          <section key={s.key} style={{ marginTop: '16px' }} aria-label={s.name}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
              <span className="nv-fs-hk" style={{ margin: '0 0 0 4px' }}>{s.name}</span>
              <span style={{ display: 'flex' }}>
                {s.rename && <Act tone="quiet" onClick={() => { setNaming(s.key); setLabel(s.name); }}>Rename</Act>}
                {s.removeSlot && <Act tone="rm" onClick={s.removeSlot}>Remove</Act>}
              </span>
            </div>
            {naming === s.key && (
              <div className="nv-fs-frow">
                <input className="nv-fs-field" autoFocus value={label} onChange={(e) => setLabel(e.target.value)} aria-label={`Name for ${s.name}`}
                  onKeyDown={(e) => { if (e.key === 'Enter') commit(s.rename); }} />
                <Button onClick={() => commit(s.rename)}>Save</Button>
              </div>
            )}
            <div className="nv-sum-card nv-fs-list" style={{ marginTop: '6px' }}>
              {s.options.length === 0 && (
                <Interactive as="div" className="nv-fs-lrow" onClick={() => { onClose(); openRecipes(); }} haptic="tick" focusStyle={NO_RING}
                  base={{ gridTemplateColumns: 'minmax(0, 1fr) 14px' }}>
                  <span className="nv-fs-sv" style={{ whiteSpace: 'normal' }}>Empty. Plan a dish for it from Recipes.</span>
                  <FIcon n="right" className="nv-fs-cv" />
                </Interactive>
              )}
              {s.options.map((o) => (
                <div key={o.id} style={{ padding: '4px 10px 6px' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '44px minmax(0, 1fr) 44px', gap: '10px', alignItems: 'center' }}>
                    <Interactive as="span" className={`nv-fs-tk${o.eaten ? ' on' : ''}`} onClick={o.tick} haptic={o.eaten ? 'tick' : 'commit'} focusStyle={NO_RING}
                      aria-label={o.eaten ? `Mark ${o.name} not eaten` : `Tick it: log ${o.name}`}><FIcon n="check" /></Interactive>
                    <Interactive as="span" className="nv-fs-lx nv-fs-press" onClick={() => { onClose(); o.open(); }} haptic="tick" focusStyle={NO_RING} aria-label={`Open ${o.name}`}>
                      <span className="nv-fs-nm">{o.name}{o.variant ? ` · ${o.variant}` : ''}</span>
                      {/* wraps rather than cuts: "out" must never be left to colour alone (the audit's finding 6) */}
                      <span className="nv-fs-sv" style={{ whiteSpace: 'normal' }}>
                        <span className="nv-fs-p">{o.p} g</span> protein · <span className="nv-fs-k">{kc(o.kcal)}</span> kcal
                        {o.portionsLeft != null ? (o.out ? ' · out, cook more' : ` · ${o.portionsLeft} in the fridge`) : ''}
                        {s.options.length > 1 ? (o.focus ? ' · counts today' : '') : ''}
                      </span>
                    </Interactive>
                    <Interactive as="span" className="nv-fs-x" onClick={o.remove} haptic="tick" focusStyle={NO_RING} aria-label={`Drop ${o.name} from ${s.name}`}><FIcon n="x" /></Interactive>
                  </div>
                  {(s.options.length > 1 && !o.focus) || o.alts.length > 0 || o.variantId ? (
                    <div className="nv-fs-acts" style={{ marginLeft: '44px' }}>
                      {s.options.length > 1 && !o.focus && <Act onClick={o.focusIt}>Make it the one that counts</Act>}
                      {o.alts.slice(0, 3).map((a) => <Act key={a.id} tone="quiet" onClick={() => o.setVariant(a.id)}>Swap to {a.label}</Act>)}
                      {o.variantId && <Act tone="quiet" onClick={() => o.setVariant(null)}>Back to the original</Act>}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </section>
        ))}
        {rot.addMeal && (
          naming === 'new' ? (
            <div className="nv-fs-frow" style={{ marginTop: '16px' }}>
              <input className="nv-fs-field" autoFocus value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Pre-workout, second breakfast…" aria-label="Name the meal"
                onKeyDown={(e) => { if (e.key === 'Enter') commit(rot.addMeal); }} />
              <Button onClick={() => commit(rot.addMeal)}>Add</Button>
            </div>
          ) : (
            <div style={{ marginTop: '12px' }}><Act onClick={() => { setNaming('new'); setLabel(''); }}>Add a meal</Act></div>
          )
        )}
      </div>
    </GlassSheet>
  );
}

// ------------------------------------------------------------------ the week --
// "Where did my protein go?", the seven days and the training × fuel check,
// one tap behind the plate.
function WeekSheet({ week, onClose, originEl }) {
  const x = week.cross;
  return (
    <GlassSheet label="The week" onClose={onClose} originEl={originEl}>
      <div className="nv-fs" style={{ padding: '0 2px' }}>
        <div className="nv-fs-rhead"><div><h2>The week</h2><p>The last seven days{x ? ', and the check against training' : ''}</p></div></div>
        <div style={{ marginTop: '12px' }}>
          {week.data
            ? <SafeVisual what="panel:nutrition-week"><VoicePanel panel={{ type: 'nutrition-week', data: { ...week.data, onAskWeek: week.askCalories } }} /></SafeVisual>
            : <p className="nv-fs-note">No week yet: the archive has not answered.</p>}
        </div>
        {x && (
          <section className="nv-sum-card" style={{ marginTop: '14px', padding: '14px 16px' }} aria-label="Training and fuel">
            <Eyebrow tone={x.couldntLook ? 'warn' : 'violet'}>Training × fuel{x.couldntLook ? ', couldn’t check' : ''}</Eyebrow>
            {x.bars && <CrossBars bars={x.bars} severity={x.severity} />}
            <p className="nv-fs-note" style={{ margin: '8px 0 0' }}>{x.line}</p>
            {x.draft && <div style={{ marginTop: '6px' }}><Act onClick={() => { onClose(); x.draft(); }}>Draft the fix with Coach</Act></div>}
          </section>
        )}
        {week.askProtein && (
          <div style={{ marginTop: '14px' }}><Pill tone="quiet" label="Where did my protein go?" onClick={() => { onClose(); week.askProtein(); }} /></div>
        )}
      </div>
    </GlassSheet>
  );
}

// No origin rect for this one: the finder's Segmented measures its clip with
// getBoundingClientRect on every render, and a re-render landing mid-morph
// measured the scaled sheet and left the highlight in the wrong place. It
// fades in instead.
function PickSheet({ s }) {
  return (
    <GlassSheet label="Pick it up" onClose={s.close} originEl={null}>
      <div className="nv-fs">
        <div className="nv-fs-rhead" style={{ gridTemplateColumns: '30px minmax(0, 1fr)', alignItems: 'center', padding: '0 2px' }}>
          <span className="nv-fs-tile"><FIcon n="bag" /></span>
          <div><h2>Pick it up</h2><p>What fits the rest of today</p></div>
        </div>
        <div style={{ margin: '4px -14px 0' }}><PickItUpPanel k={s.k} /></div>
      </div>
    </GlassSheet>
  );
}

// ------------------------------------------------------------ Recipes page --
// THE RECIPES PAGE (mockup 127, approved 29 Nov 2026): a photo or letter at
// the left, protein and kcal stacked at the right where the eye lands, the
// rotation as a violet corner and a word. Planning a meal is a swipe left
// (or the recipe page); the dashed "+" on every row is gone. Recent groups
// what arrived by day, with the reels that did not land in the same feed.
const MISS_ICON = {
  open: <svg className="nv-fs-ico" viewBox="0 0 18 18" aria-hidden="true"><rect x="5" y="5" width="11" height="11" rx="3" /><path d="M13 3.5A2.5 2.5 0 0 0 10.5 1H4a3 3 0 0 0-3 3v6.5A2.5 2.5 0 0 0 3.5 13" /></svg>,
  add: <svg className="nv-fs-ico" viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="7.5" /><path d="M5.5 9h7" /></svg>,
  retry: <FIcon n="again" />,
};

function RecipeRow({ r, onPlan, planOpen, extra, isNew, onUndo }) {
  const body = (
    <Interactive as="div" className={`nv-rb-row${isNew ? ' new land' : ''}`} onClick={r.open} haptic="tick" activeStyle={PRESSED} focusStyle={NO_RING}
      aria-label={`${r.name}${r.pending ? ', macros not set' : `, ${r.p} grams protein, ${r.kcal} kilocalories`}${r.rotation ? `, ${r.rotation}` : ''}`}>
      <span className={`nv-rb-th${r.photoUrl ? ' ph' : ''}`}>
        {r.photoUrl ? <img src={r.photoUrl} alt="" /> : r.letter}
        {r.slot?.letter && <span className="nv-rb-rot" aria-hidden="true">{r.slot.letter}</span>}
      </span>
      <span style={{ minWidth: 0 }}>
        <span className="nv-rb-nm">{r.name}</span>
        {isNew ? (
          <span className="nv-rb-sv">
            <span className="nv-rb-tick" aria-hidden="true"><svg width="11" height="9" viewBox="0 0 11 9" fill="none" stroke="var(--nv-void)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M1.5 4.8 4 7.2 9.5 1.5" /></svg></span>
            You added it · <span className="nv-rb-undo" role="button" tabIndex={0} onClick={(e) => { e.stopPropagation(); onUndo(); }}>Undo</span>
          </span>
        ) : (
          <span className="nv-rb-sv">
            {r.pending ? <span className="pend">{r.sub}</span>
              : extra ? <>{extra.reel && <FIcon n="reel" />}{extra.text}</>
              : <>{r.tag}{r.rotation && <> · <span className="r">{r.rotation}</span></>}</>}
          </span>
        )}
      </span>
      {r.pending ? <span /> : (
        <span className="nv-rb-num"><span className="p">{r.p}<small> g</small></span><span className="k">{kc(r.kcal)}<small> kcal</small></span></span>
      )}
    </Interactive>
  );
  if (!r.slot || !onPlan) return body;
  return (
    <SwipeRow radius={0} left={{ label: planOpen ? 'Done' : 'Plan', icon: <FIcon n="plus" />, tone: 'var(--nv-vi)', run: onPlan }}>
      {body}
    </SwipeRow>
  );
}

function PlanFor({ r }) {
  return (
    <div className="nv-fs-planfor">
      <span>Plan it for a meal. Tap it again to take it out.</span>
      <div className="nv-fs-pf" style={{ gridTemplateColumns: `repeat(${Math.min(5, r.slot.choices.length)}, minmax(0, 1fr))` }}>
        {r.slot.choices.map((c) => (
          <Interactive key={c.key} as="span" onClick={c.toggle} aria-pressed={c.active} haptic="tick" focusStyle={NO_RING} aria-label={`${c.name}${c.active ? ', planned' : ''}`}>
            {c.letter}<small>{c.name.split(' ')[0]}</small>
          </Interactive>
        ))}
      </div>
    </div>
  );
}

function RecentFeed({ rc, planFor, setPlanFor }) {
  if (rc.state === 'loading') {
    return (
      <div className="nv-sum-card nv-fs-rlist" aria-label="Loading what was added">
        {[0, 1, 2].map((i) => <div key={i} className="nv-fs-sk" aria-hidden="true"><span><i /><i /></span><b /></div>)}
      </div>
    );
  }
  if (rc.state === 'error') {
    return <p className="nv-fs-note" role="status">Nova could not load what was added: {rc.error || 'the Mac did not answer'}. <Interactive as="span" className="nv-rb-undo" onClick={rc.retryLoad} focusStyle={NO_RING}>Try again</Interactive></p>;
  }
  const f = rc.feed;
  return (
    <>
      <div className="nv-sum-card nv-rb-sum nv-sum-rise" style={{ '--i': 2 }} role="group" aria-label={`In the last ${f.days} days`}>
        <div className="a"><b><CountUp value={f.summary.added} fromZero /></b><span>added in the<br />last {f.days} days</span></div>
        <div className="x"><b><CountUp value={f.summary.notAdded} fromZero /></b><span>reels not<br />added</span></div>
        <div className="w"><b><CountUp value={f.summary.waiting} fromZero /></b><span>waiting<br />to retry</span></div>
      </div>
      {f.groups.length === 0 && <p className="nv-fs-note">Nothing added in the last {f.days} days.</p>}
      {f.groups.map((g, gi) => (
        <section key={g.key} aria-label={g.label}>
          <div className="nv-rb-day nv-sum-rise" style={{ '--i': 3 + gi }}><span>{g.label}</span>{g.meta && <em>{g.meta}</em>}</div>
          <div className="nv-sum-card nv-rb-list nv-sum-rise" style={{ '--i': 3 + gi }}>
            {g.rows.map((x) => (x.kind === 'added' ? (
              <div key={x.key} data-flip={x.key}>
                <RecipeRow r={x.row} isNew={x.isNew} onUndo={rc.undo} extra={x.isNew ? null : { text: x.via, reel: x.reel }}
                  planOpen={planFor === x.row.key} onPlan={() => setPlanFor(planFor === x.row.key ? null : x.row.key)} />
                {planFor === x.row.key && x.row.slot && <PlanFor r={x.row} />}
              </div>
            ) : (
              <div key={x.key} className="nv-rb-row miss">
                <span className="nv-rb-th" aria-hidden="true">{MISS_ICON[x.action?.kind] || MISS_ICON.add}</span>
                <span style={{ minWidth: 0 }}><span className="nv-rb-nm">{x.title}</span><span className="nv-rb-sv">Not added: {x.reason}</span></span>
                {x.action && (
                  <Interactive as="button" type="button" className={`nv-rb-act${x.action.kind === 'open' ? ' qt' : ''}`} onClick={() => rc.act(x)} haptic="tick" focusStyle={NO_RING}>
                    {actionWord(x.action)}
                  </Interactive>
                )}
              </div>
            )))}
          </div>
        </section>
      ))}
      {f.olderCount > 0 && <p className="nv-rb-older">{f.olderCount} older recipes have no date. They are under All.</p>}
    </>
  );
}

function RecipesPage({ page }) {
  const [planFor, setPlanFor] = useState(null);
  // a filter chip moves the recipes to their new places (FLIP) instead of
  // jumping them there; the search field plays search → results: matches
  // stack in, misses step out, the rest close the gap
  const listRef = useRef(null);
  useSearchMotion(listRef, page.search, page.rows.map((r) => r.key), { also: page.scope.filter((f) => f.active).map((f) => f.key).join('|') });
  const dict = useDictation(() => page.search || '', (text) => page.setSearch(text), null);
  return (
    <>
      <Interactive as="span" className="nv-fs-back nv-sum-rise" style={{ '--i': 0 }} onClick={page.back} haptic="tick" focusStyle={NO_RING} aria-label="Back to Fuel">
        <FIcon n="left" />Fuel
      </Interactive>
      <div className="nv-rb-titlerow nv-sum-rise" style={{ '--i': 0 }}>
        <h1 className="nv-fs-title">Recipes</h1>
        {page.addNew && <Interactive as="button" type="button" className="nv-rb-new" onClick={page.addNew} haptic="tick" focusStyle={NO_RING} aria-label="A new recipe"><FIcon n="plus" />New</Interactive>}
      </div>
      {page.count && <div className="nv-rb-count nv-sum-rise" style={{ '--i': 0 }}>{page.count}</div>}
      <div className="nv-rb-srch nv-sum-rise" style={{ '--i': 1 }}>
        <FIcon n="search" />
        {/* local echo: typing re-renders this field, not the app */}
        <LocalInput value={page.search} onChange={(t) => page.setSearch(t)} submitOnEnter={false} placeholder={page.placeholder} aria-label={page.placeholder} enterKeyHint="search" />
        {dict.supported && (
          <Interactive as="span" className={`nv-fs-ib${dict.on ? ' talk' : ''}`} data-on={dict.on ? 'true' : undefined} onClick={dict.toggle} haptic="tick" focusStyle={NO_RING}
            aria-label={dict.on ? 'Stop dictating' : 'Say it'}><FIcon n="mic" /></Interactive>
        )}
      </div>
      {page.scope.length > 0 && (
        <div className="nv-rb-chips nv-sum-rise" style={{ '--i': 1 }} role="group" aria-label="Which recipes">
          {page.scope.map((f) => (
            <Interactive key={f.key} as="span" className={f.fits ? 'fits' : undefined} onClick={f.pick} aria-pressed={!!f.active} aria-label={f.aria} haptic="tick" focusStyle={NO_RING}>
              {f.label}{f.n != null && <span className="n">{f.n}</span>}
            </Interactive>
          ))}
        </div>
      )}
      {page.recent ? <RecentFeed rc={page.recent} planFor={planFor} setPlanFor={setPlanFor} /> : (
        <>
          <SearchCount query={page.search} n={page.rows.length} one="recipe" />
          {page.bankState === 'loading' && (
            <div className="nv-sum-card nv-fs-rlist" aria-label="Loading your recipes">
              {[0, 1, 2, 3].map((i) => <div key={i} className="nv-fs-sk" aria-hidden="true"><span><i /><i /></span><b /></div>)}
            </div>
          )}
          {page.bankNote && <p className="nv-fs-note" role="status">{page.bankNote}</p>}
          {page.rows.length > 0 && (
            <div ref={listRef} className="nv-sum-card nv-rb-list nv-sum-rise" style={{ '--i': 2 }}>
              {page.rows.map((r) => (
                <div key={r.key} data-flip={r.key}>
                  <RecipeRow r={r} planOpen={planFor === r.key} onPlan={() => setPlanFor(planFor === r.key ? null : r.key)} />
                  {planFor === r.key && r.slot && <PlanFor r={r} />}
                </div>
              ))}
            </div>
          )}
          {page.rows.length === 0 && page.bankState !== 'loading' && !page.bankNote && (
            <p className="nv-fs-note">{page.search ? 'No recipe matches that.' : 'Nothing in this list.'}</p>
          )}
          {page.demo && <p className="nv-fs-note">Demo recipes. Connect Nova to your Mac and your own bank replaces them.</p>}
        </>
      )}
    </>
  );
}

function Doors({ keys, F, i }) {
  return (
    <div className="nv-sum-card nv-fs-doors nv-sum-rise" data-gr="link" style={{ '--i': i }}>
      {keys.map((k) => (k === 'recipes' ? (
        <Interactive key={k} as="div" className="nv-fs-door" onClick={F.doors.recipes.open} haptic="tick" activeStyle={PRESSED} focusStyle={NO_RING}
          aria-label={`Recipes${F.doors.recipes.count != null ? `, ${F.doors.recipes.count}` : ''}`}>
          <Tile n="book" a="var(--nv-fs-hold)" />
          <span className="nv-fs-lx"><span className="nv-fs-nm">Recipes</span><span className="nv-fs-sv">{F.doors.recipes.sub}</span></span>
          <span className="cnt">{F.doors.recipes.count ?? ''}</span>
          <FIcon n="right" className="nv-fs-cv" />
        </Interactive>
      ) : k === 'checkin' ? (F.doors.checkin ? (
        <Interactive key={k} as="div" className="nv-fs-door" onClick={F.doors.checkin.open} haptic="tick" activeStyle={PRESSED} focusStyle={NO_RING}
          aria-label={`Check-in${F.doors.checkin.sub ? `, ${F.doors.checkin.sub}` : ''}`}>
          <Tile n="scale" a="var(--nv-good)" />
          <span className="nv-fs-lx"><span className="nv-fs-nm">Check-in</span><span className="nv-fs-sv">{F.doors.checkin.sub}</span></span>
          {F.doors.checkin.wait ? <span className="cnt nv-ci-due" aria-label="1 waiting on you">1</span> : <span className="cnt" />}
          <FIcon n="right" className="nv-fs-cv" />
        </Interactive>
      ) : null) : F.doors.pickItUp ? (
        <Interactive key={k} as="div" className="nv-fs-door" onClick={F.doors.pickItUp.open} haptic="tick" activeStyle={PRESSED} focusStyle={NO_RING}
          aria-label="Pick it up: takeaway and shop food that fits what is left">
          <Tile n="bag" a="var(--nv-fs-k)" />
          <span className="nv-fs-lx"><span className="nv-fs-nm">Pick it up</span><span className="nv-fs-sv">{F.doors.pickItUp.sub}</span></span>
          <span className="cnt" />
          <FIcon n="right" className="nv-fs-cv" />
        </Interactive>
      ) : null))}
    </div>
  );
}

// THE PAGE UNDER A SHEET STAYS PUT (the fluidity audit, round 3, 3 Nov 2026).
// Opening the week, the kitchen or Add a meal is FuelSummary's own state; it
// re-rendered this whole page (~220 components: every log row, every tile)
// under the sheet. With `sheets` made once and F the memo's same object when
// nothing fed Fuel changed, the page is skipped.
const FuelPage = memo(function FuelPage({ F, sheets }) {
  const live = F.state === 'live';
  const C = F.cards;
  // a Likely-now tap that ticks the rotation shows its receipt and Undo
  // right under the rail he tapped, not further down under the rotation
  const [likelyAt, setLikelyAt] = useState(0);
  const likely = (F.likely || []).map((it) => ({ ...it, log: () => { setLikelyAt(Date.now()); it.log(); } }));
  const rr = F.rotation?.receipt || null;
  // the first log after a gap has its receipt under the plate (mockup 143
  // frame 7); a rail's own receipt for that same log steps aside: one Undo
  const back = F.backReceipt;
  const sameLog = (at) => !!(back && at && Math.abs(at - back.at) < 5000);
  const receiptUp = rr && likelyAt && rr.at >= likelyAt - 50 && !sameLog(rr.at) ? rr : null;
  // LOG AGAIN's rail (mockup 110): a tap logs at the amount he had last and
  // leaves its receipt under the rail, the amount still changeable
  const R = F.relog;
  // the hand-typed macros, opened from the + (mockup 144) or put away under the rail
  const manual = useState(false);
  const openManual = () => {
    manual[1](true);
    // after the menu has gone back into its button (0.2 s)
    setTimeout(() => {
      const f = document.querySelector('.nv-fs-work .nv-fs-field');
      f?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      f?.focus({ preventScroll: true });
    }, 220);
  };
  const [railRc, setRailRc] = useState(null);
  const [railTray, setRailTray] = useState(null);
  useEffect(() => {
    if (!railRc) return undefined;
    const t = setTimeout(() => setRailRc((x) => (x === railRc ? null : x)), 30000);
    return () => clearTimeout(t);
  }, [railRc]);
  const toRc = (food, amount, res) => (res?.entry ? setRailRc({ key: `${food.key}-${Date.now()}`, at: Date.now(), food, amount, entries: [res.entry], date: res.date, day: res.day, title: food.base, dayWord: R?.logsTo }) : null);
  const railR = R ? { ...R, rail: R.rail.map((it) => ({ ...it, tap: () => R.log(it.food, it.amount).then((res) => toRc(it.food, it.amount, res)).catch(() => {}) })) } : null;
  const again = railR?.rail.length ? (
    <AgainRail r={railR} onAll={sheets.openRelog} onHold={(it) => setRailTray({ food: it.food, amt: it.amount, mode: 'log' })}
      receipt={railRc && !sameLog(railRc.at) ? (
        <RelogReceipt key={railRc.key} rc={railRc} targetKcal={R.targetKcal}
          onAmount={() => setRailTray({ food: railRc.food, amt: railRc.amount, mode: 'change' })}
          onUndo={() => { R.undo(railRc.entries, railRc.date); setRailRc(null); }} />
      ) : null} />
  ) : null;
  return (
    <>
      {/* THE + (mockup 144 frames 2-3): the ways to add on Fuel, grown out
          of one button on the title's own line; the title and all below it
          keep their places */}
      <div className="nv-fs-titlebox">
        <h1 className="nv-fs-title nv-sum-rise" style={{ '--i': 0 }}>Fuel</h1>
        {live && <MenuButton glyph="plus" label="Add" className="nv-fs-titleplus" items={[
          F.composer && { key: 'macros', label: 'Type the macros', glyph: 'keys', hue: 'var(--nv-fs-p)', run: openManual },
          F.newRecipe && { key: 'recipe', label: 'New recipe', glyph: 'book', hue: 'var(--nv-fs-hold)', run: F.newRecipe },
          F.rotation?.addMeal && { key: 'rot', label: 'Add to the rotation', glyph: 'plate', hue: 'var(--nv-fs-k)', run: sheets.openAdd },
        ]} />}
      </div>

      {live && <Plate p={F.plate} onOpen={sheets.openWeek} openRef={sheets.plateRef} />}
      {/* the first log after a gap, directly under the plate (mockup 143 frame 7) */}
      {F.backReceipt && <div className="nv-fs-backlog"><Receipt key={F.backReceipt.key} r={F.backReceipt} /></div>}
      {F.state === 'loading' && (
        <div className="nv-sum-card" style={{ padding: '6px 0' }} aria-label="Loading today's plate">
          {[0, 1, 2].map((i) => <div key={i} className="nv-fs-sk" aria-hidden="true"><span><i /><i /></span><b /></div>)}
        </div>
      )}
      {!live && F.state !== 'loading' && (
        <div className="nv-sum-card nv-sum-rise" style={{ '--i': 1, padding: '14px 16px' }}>
          <div className="nv-sum-ch nv-fs-ch"><Tile n="fork" a="var(--nv-fs-p)" /><span>Today's plate</span></div>
          <p className="nv-fs-note" style={{ margin: '8px 0 0' }}>
            {F.state === 'demo'
              ? 'Demo mode. Your plate, your log and your rotation appear once Nova is connected to your Mac; Recipes holds the demo bank until then.'
              : F.bankNote || 'Today’s plate is not here yet.'}
          </p>
        </div>
      )}

      {/* logging first (13 Oct, his words: "quickly get onto the fuel tab and
          log a meal ... without having to scroll much") */}
      {F.composer && <Composer c={F.composer} likely={likely} likelyReceipt={receiptUp} again={again} manual={manual} />}
      {railTray && R && (
        <AmountTray key={`${railTray.food.key}-${railTray.mode}`} food={railTray.food} start={railTray.amt} mode={railTray.mode} onClose={() => setRailTray(null)}
          onDone={(amt) => (railTray.mode === 'change'
            ? R.change(railRc.entries[0], railRc.date, railRc.food, amt).then((res) => { setRailRc((x) => (x ? { ...x, amount: amt, entries: res?.entry ? [res.entry] : x.entries, day: res?.day || x.day } : x)); setRailTray(null); })
            : R.log(railTray.food, amt).then((res) => { toRc(railTray.food, amt, res); setRailTray(null); }))} />
      )}

      {/* THE CARDS, in his order and only the ones he keeps on (the Edit
          sheet at the foot, the same one Home's Pinned uses) */}
      {C.runs.map((run, n) => {
        const i = 5 + n;
        if (run.kind === 'doors') return <Doors key={`doors-${run.keys.join('-')}`} keys={run.keys} F={F} i={i} />;
        if (run.key === 'log') return <Log key="log" log={F.log} i={i} />;
        if (run.key === 'history') return <History key="history" h={F.log.history} i={i} />;
        if (run.key === 'rotation') {
          return (
            <section key="rotation" aria-label="Rotation">
              <div className="nv-fs-rhd nv-sum-rise" style={{ '--i': i }}>
                <span className="nv-fs-hk" style={{ margin: 0 }}>Rotation</span>
                <span className="nv-fs-rright">
                  {F.rotation.tiles?.line && <span className="nv-fs-rcount">{F.rotation.tiles.line}</span>}
                  <ShopWeekCart shop={F.rotation.shop} />
                </span>
              </div>
              {F.rotation.shop?.receipt && <ShopWeekReceipt rc={F.rotation.shop.receipt} />}
              <SlotRail rot={F.rotation} onOpen={sheets.openKitchen} onAdd={sheets.openAdd} i={i} />
              {rr && !receiptUp && !sameLog(rr.at) && <Receipt key={rr.key} tone="fuel" icon="check" r={rr} />}
            </section>
          );
        }
        return null;
      })}

      {/* "Right now" and "Today's read" sit at the foot (29 Nov, his call:
          "doesn't feel like I use it"); kept, below the cards he does use */}
      {F.now && <NowCard n={F.now} openKitchen={sheets.openKitchen} />}
      {F.read && <ReadCard r={F.read} />}

      <div className="nv-fs-foot nv-sum-rise" style={{ '--i': 5 + C.runs.length }}>
        {/* managing is a ⋯ (mockup 144); with one thing to manage it opens
            the card editor straight away, and a hold names it */}
        <GlassButton glyph="more" size={34} label={`Edit the cards on Fuel${C.hidden ? `, ${C.hidden} hidden` : ''}`} onClick={C.edit.show} />
        {C.hidden ? <span className="nv-fs-hid" aria-hidden="true">{C.hidden} hidden</span> : null}
      </div>
    </>
  );
});

export function FuelSummary({ v }) {
  const F = v.fuelSummary;
  const [weekOpen, setWeekOpen] = useState(false);
  const [kitchenOpen, setKitchenOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [relogOpen, setRelogOpen] = useState(false);
  const plateRef = useRef(null);
  const sheets = useMemo(() => ({
    openWeek: () => setWeekOpen(true),
    openKitchen: () => setKitchenOpen(true),
    openAdd: () => setAddOpen(true),
    openRelog: () => setRelogOpen(true),
    plateRef,
  }), []);
  const page = F.recipesPage;
  // the Monday check-in (mockup 136) is the other page pushed over Fuel
  const ci = v.checkinPage;
  const sub = page.open || !!ci?.open;
  return (
    <div className="nv-fs" style={v.wrapRecipes} data-screen-label="Recipes">
      <div style={{ maxWidth: '760px', margin: '0 auto' }}>
        {page.open ? <RecipesPage key="recipes" page={page} /> : ci?.open ? <CheckinPage key="checkin" c={ci} /> : <FuelPage key="fuel" F={F} sheets={sheets} />}
      </div>
      {weekOpen && F.plate && <WeekSheet week={F.week} onClose={() => setWeekOpen(false)} originEl={plateRef.current?.parentElement || null} />}
      {kitchenOpen && F.rotation && <KitchenSheet rot={F.rotation} onClose={() => setKitchenOpen(false)} openRecipes={F.doors.recipes.open} />}
      {addOpen && F.rotation?.addMeal && <AddSlotSheet taken={(F.rotation.slots || []).map((x) => x.name)} onAdd={(l) => { F.rotation.addMeal(l); setKitchenOpen(true); }} onClose={() => setAddOpen(false)} />}
      {F.pickItUpSheet?.open && !sub && <PickSheet s={F.pickItUpSheet} />}
      {relogOpen && F.relog && !sub && <RelogSheet r={F.relog} onClose={() => setRelogOpen(false)} runLog={F.relog.log} />}
      {F.cards.edit.open && !sub && (
        <PinnedEditSheet edit={F.cards.edit} rows={F.cards.rows} title="Fuel" dialogLabel="Edit Fuel"
          listLabel="Fuel's cards, in order" showLabel={(l) => `Show ${l} on Fuel`} />
      )}
    </div>
  );
}
