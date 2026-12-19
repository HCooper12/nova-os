import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Interactive } from './Interactive.jsx';
import { AgentAsk } from './GlassButton.jsx';
import { FRONT, BACK, SILHOUETTE } from './bodyRegions.js';
import { ANATOMY_GROUP } from './muscleHue.js';
import { hueOf, pathBBox, stateAt } from './bodyWeek.js';
import { formatSets } from './muscleCredit.js';
import { useSheetDrag } from './useSheetDrag.js';
import { prefersReducedMotion } from './inboxLeave.js';

// THE BODY MAP, THIS WEEK, DRAWN (mockup 137, approved 13 Dec 2026). Nova's
// own flat figure (src/bodyRegions.js, the one BodyMap.jsx draws beside an
// exercise) as glass: each muscle a vessel that fills in its own colour as
// the week's hard sets reach his target, a bright outline where the plan
// adds more by Sunday. The model is src/bodyWeek.js; the drawing below is
// the mockup's drawBody/setLevels/setBars, kept line for line.

const TICK = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;
const CROSS = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" /></svg>;
const TRAIN = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9v6M18 9v6M3.5 10.5v3M20.5 10.5v3M6 12h12" /></svg>;

// read once: the CSS springs, as WAAPI easing strings
function springs() {
  const cs = getComputedStyle(document.documentElement);
  return { spring: cs.getPropertyValue('--nv-spring-smooth').trim() || 'ease-out', bouncy: cs.getPropertyValue('--nv-spring-bouncy').trim() || 'ease-out' };
}
// a muscle's state, in words, for the screen reader (the figure's fill said aloud)
const stateWord = (f) => (f >= 1 ? 'at this week\'s target' : f > 0 ? `${Math.round(f * 100)} percent of this week's target` : 'nothing yet this week');
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const safeId = (s) => String(s).replace(/[^a-zA-Z0-9_-]/g, '');

// ------------------------------------------------------------ figure --
// one vessel: the region's outline, a level clipped inside it, the outline
// a plan draws on top. Mirrored regions draw a flipped copy (BodyMap's rule).
function Vessel({ d, flip, cid, frac, chestSplit }) {
  const bb = useMemo(() => pathBBox(d), [d]);
  const h = bb.height + 2;
  const cut = bb.y + bb.height * 0.36;
  return (
    <g transform={flip ? 'translate(100,0) scale(-1,1)' : undefined}>
      <clipPath id={cid}><path d={d} /></clipPath>
      <path d={d} className="rb" />
      <g clipPath={`url(#${cid})`}>
        <rect className="lv" x={bb.x - 1} y={bb.y - 1} width={bb.width + 2} height={h} data-h={h} style={{ transform: `translateY(${(1 - frac) * h}px)` }} />
        {chestSplit && <>
          <rect className="up" x={bb.x - 1} y={bb.y - 1} width={bb.width + 2} height={cut - bb.y + 1} />
          <line className="spl" x1={bb.x - 1} x2={bb.x + bb.width + 1} y1={cut} y2={cut} />
        </>}
      </g>
      <path d={d} className="plo" />
    </g>
  );
}

/**
 * Nova's figure, one view. `frac(g)` is each muscle's fill (0 to 1),
 * `planned` the muscles the plan adds to by Sunday, `only` the muscles a
 * sheet is about (the rest dimmed), `crop` a viewBox that zooms onto them.
 */
export function BodyFigure({ view, frac, planned, only = null, crop = null, split = false, drawSplit = false, onTap, showPlanned = true }) {
  const uid = safeId(useId());
  const regions = view === 'front' ? FRONT : BACK;
  const onlySet = only ? new Set(only) : null;
  return (
    <svg viewBox={crop || '0 0 100 220'} className={`nv-bw-svg${split ? ' split' : ''}`} role={onTap && !onlySet ? 'group' : 'img'} aria-label={`${view} view`}>
      <defs>
        <linearGradient id={`${uid}xr`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="rgb(200,225,255)" stopOpacity=".13" />
          <stop offset=".55" stopColor="rgb(200,225,255)" stopOpacity=".06" />
          <stop offset="1" stopColor="rgb(200,225,255)" stopOpacity=".03" />
        </linearGradient>
      </defs>
      {SILHOUETTE.map((s, i) => <path key={i} d={s.d} className="sil" style={{ fill: `url(#${uid}xr)` }} />)}
      {Object.entries(regions).map(([id, shapes]) => {
        const g = ANATOMY_GROUP[id];
        const dim = onlySet && !onlySet.has(g);
        const pl = showPlanned && planned?.has(g);
        const copies = shapes.flatMap((sh) => (sh.mx ? [[sh.d, false], [sh.d, true]] : [[sh.d, false]]));
        const tap = onTap && !onlySet ? () => onTap(g) : undefined;
        return (
          <g key={id} className={`rg${dim ? ' dim' : ''}${pl ? ' pl' : ''}${tap ? ' tap' : ''}`} data-g={g} style={{ '--h': hueOf(g) }}
            onClick={tap} role={tap ? 'button' : undefined} aria-label={tap ? `${g}, ${stateWord(frac(g))}${pl ? ', more planned by Sunday' : ''}. Opens its parts and when it last worked.` : undefined}
            tabIndex={tap ? 0 : undefined} onKeyDown={tap ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tap(); } } : undefined}>
            {copies.map(([d, flip], k) => (
              <Vessel key={k} d={d} flip={flip} cid={`${uid}${safeId(id)}${k}`} frac={dim ? 0 : frac(g)} chestSplit={drawSplit && g === 'Chest'} />
            ))}
          </g>
        );
      })}
    </svg>
  );
}

function Bodies({ views = ['front', 'back'], sm = false, ...fig }) {
  return (
    <div className={`nv-bw-bodies${sm ? ' sm' : ''}`}>
      {views.map((v) => (
        <figure key={v}>
          <BodyFigure view={v} {...fig} />
          <figcaption>{v.toUpperCase()}</figcaption>
        </figure>
      ))}
    </div>
  );
}

// the level in each vessel: a rect lowered by what is still empty
function setLevels(root, fracOf, animate, only, ease) {
  for (const grp of root.querySelectorAll('svg.nv-bw-svg .rg')) {
    const g = grp.dataset.g;
    if (only && !only.includes(g)) continue;
    const f = fracOf(g);
    grp.querySelectorAll('.lv').forEach((lv, i) => {
      const h = +lv.dataset.h;
      const to = (1 - f) * h;
      const from = lv._y == null ? h : lv._y;
      lv._y = to;
      lv.style.transform = `translateY(${to}px)`;
      if (animate && from !== to) lv.animate([{ transform: `translateY(${from}px)` }, { transform: `translateY(${to}px)` }], { duration: 760, delay: i * 30, easing: ease });
    });
  }
}

// the bars: solid for direct sets, hatched after them for sets at half
function setBars(root, pairOf, animate, ease) {
  for (const row of root.querySelectorAll('.nv-bw-vr')) {
    const t = +row.dataset.t;
    const [dir, ind] = pairOf(row.dataset.g);
    const dPct = t ? Math.min(100, (dir / t) * 100) : 0;
    const aPct = t ? Math.min(100, ((dir + ind / 2) / t) * 100) : 0;
    for (const [el, pct] of [[row.querySelector('.d'), dPct], [row.querySelector('.a'), aPct]]) {
      const to = `inset(0 ${100 - pct}% 0 0 round 4px)`;
      const from = el.style.clipPath || 'inset(0 100% 0 0 round 4px)';
      el.style.clipPath = to;
      if (animate && from !== to) el.animate([{ clipPath: from }, { clipPath: to }], { duration: 620, easing: ease });
    }
  }
}

// PLAY THE WEEK, as the card's arrival: the figure empties, then Tuesday to
// Friday fill it a session at a time, the day line naming each, and the
// plan's outlines come up last. Once a day, when the card is first on
// screen; never under reduced motion.
const PLAY_KEY = 'novaos.bodyWeekPlayed';
function usePlayWeek(rootRef, v) {
  const [line, setLine] = useState(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    let alive = true;
    let started = false;
    const root = rootRef.current;
    if (!root || !v || !v.sessions.length || prefersReducedMotion()) return undefined;
    let played = null;
    try { played = localStorage.getItem(PLAY_KEY); } catch { /* storage blocked */ }
    if (played === v.today || typeof IntersectionObserver !== 'function') return undefined;
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      try { localStorage.setItem(PLAY_KEY, v.today); } catch { /* storage blocked */ }
      play();
    }, { threshold: 0.45 });
    io.observe(root);
    const play = async () => {
      const { spring } = springs();
      started = true;
      setPlaying(true);
      setLevels(root, () => 0, false, null, spring);
      setBars(root, () => [0, 0], false, spring);
      setLine({ text: v.startLine, key: 0, st: {} });
      for (let n = 1; n <= v.sessions.length; n++) {
        await wait(n === 1 ? 500 : 1100);
        if (!alive) return;
        const st = stateAt(v.sessions, n);
        const touched = Object.keys(v.sessions[n - 1].add);
        setLine({ text: v.sessions[n - 1].label, key: n, st });
        setLevels(root, v.fracAt(st), true, touched, spring);
        setBars(root, (g) => st[g] || [0, 0], true, spring);
      }
      await wait(1200);
      if (!alive) return;
      // the week as it stands: the card's own numbers, and the plan's outlines
      setBars(root, (g) => v.bars.find((b) => b.muscle === g)?.rest || [0, 0], false, spring);
      setPlaying(false);
      setLine(null);
    };
    return () => {
      io.disconnect();
      alive = false;
      // inputs changed (or he left) mid-play: put the figure back to the full
      // week as it stands, so the card never freezes half-played
      if (started) {
        const { spring } = springs();
        setLevels(root, v.frac, false, null, spring);
        setBars(root, (g) => v.bars.find((b) => b.muscle === g)?.rest || [0, 0], false, spring);
        setPlaying(false);
        setLine(null);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v?.today, v?.sessions.length]);
  return { line, playing };
}

// the day line: blurs in with each new label
function DayLine({ text, k }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    if (!k || !ref.current || prefersReducedMotion()) return;
    ref.current.animate([{ opacity: 0, transform: 'translateY(4px)', filter: 'blur(2px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }], { duration: 380, easing: springs().spring });
  }, [k, text]);
  return <p ref={ref} className="nv-bw-dayl" aria-live="polite">{text}</p>;
}

/**
 * The figure, its guide, the day line and the key: the part of the card
 * both idioms share (Summary's card below wraps it; the cupertino card in
 * src/TrainToday.jsx puts it over its own bars).
 */
export function BodyWeekFigure({ v, onTap, guide, playing, line, pill = null }) {
  return (
    <>
      {guide && (
        <div className="nv-ci-guide"><div>
          <p><b>New.</b> Each muscle fills in its own colour as this week's hard sets reach your target. A bright outline means the plan adds more by Sunday. Tap a muscle for its parts and when it last worked.</p>
          {pill && <div className="nv-bw-gotit"><Interactive as="button" type="button" className="nv-ci-pill" onClick={pill.dismiss} haptic="tick" tabIndex={pill.show ? undefined : -1} aria-hidden={!pill.show}>Got it</Interactive></div>}
        </div></div>
      )}
      <Bodies frac={v.frac} planned={v.planned} onTap={onTap} showPlanned={!playing} />
      <DayLine text={line?.text || v.restLine} k={line?.key || 0} />
      <div className="nv-bw-key" aria-hidden="true">
        <span><i className="f" />Done this week</span><span><i className="o" />More planned by Sunday</span><span><i className="n" />None this week</span>
      </div>
    </>
  );
}

/** The cupertino card's figure: the same block, over the bars that card already has. */
export function BodyWeekBlock({ b, onTap }) {
  const ref = useRef(null);
  const { line, playing } = usePlayWeek(ref, b.v);
  const [guided] = useState(() => !!b.guide?.show);
  return (
    <div ref={ref} className={`nv-bw nv-bw-block${b.guide?.show ? '' : ' seen'}`}>
      <BodyWeekFigure v={b.v} onTap={onTap} guide={guided} playing={playing} line={line} pill={guided ? b.guide : null} />
    </div>
  );
}

/** Summary's card: the figure on top of the bars it already had. */
export function BodyWeekCard({ v, onTap, onOpenWeek, guide, style, children }) {
  const ref = useRef(null);
  const { line, playing } = usePlayWeek(ref, v);
  // the guide shows the first time only, and folds away on Got it
  const [guided] = useState(() => !!guide?.show);
  return (
    <article ref={ref} className={`nv-sum-card nv-bw nv-bw-card${guide?.show ? '' : ' seen'}`} style={style} aria-label={`Hard sets this week, ${v.range}`}>
      <div className="nv-bw-hd"><span className="bd" aria-hidden="true">{TRAIN}</span><b>Hard sets this week</b><span className="m">{v.range}</span></div>
      <BodyWeekFigure v={v} onTap={onTap} guide={guided} playing={playing} line={line} />
      <div className="nv-bw-vb">
        {v.bars.map((b) => {
          const dPct = b.target ? Math.min(100, (b.rest[0] / b.target) * 100) : 0;
          const aPct = b.target ? Math.min(100, (b.sets / b.target) * 100) : 0;
          return (
            <div key={b.muscle} className={`nv-bw-vr${b.goal ? ' goal' : ''}`} data-g={b.muscle} data-t={b.target} style={{ '--h': b.hue }}>
              <span className="n">{b.muscle}</span>
              <span className="tr">
                <i className="a" style={{ clipPath: `inset(0 ${100 - aPct}% 0 0 round 4px)` }} />
                <i className="d" style={{ clipPath: `inset(0 ${100 - dPct}% 0 0 round 4px)` }} />
              </span>
              <span className="v">{line?.st ? formatSets((line.st[b.muscle]?.[0] || 0) + (line.st[b.muscle]?.[1] || 0) / 2) : formatSets(b.sets)}/{b.target}</span>
            </div>
          );
        })}
      </div>
      {children}
      <div className="nv-ci-ft">
        {onOpenWeek && <Interactive as="a" className="nv-ci-link" role="link" onClick={onOpenWeek} haptic="tick">Every exercise, day by day ›</Interactive>}
        {guided && guide && <Interactive as="button" type="button" className="nv-ci-pill" onClick={guide.dismiss} haptic="tick" tabIndex={guide.show ? undefined : -1} aria-hidden={!guide.show}>Got it</Interactive>}
      </div>
    </article>
  );
}

// ------------------------------------------------------- last worked --
/** When each muscle last did hard work, joined by one line. */
export function LastWorkedCard({ lw, onAsk, legsRef, surface = 'nv-sum-card', style }) {
  return (
    <article className={`${surface} nv-bw nv-bw-card`} style={style} aria-label="Last worked">
      <div className="nv-bw-hd"><b>Last worked</b><span className="m">{lw.asOf}</span></div>
      <ol className="nv-bw-lw">
        {lw.rows.map((r) => (
          <li key={r.key} className={r.far ? 'far' : undefined} ref={r.legs ? legsRef : undefined} data-muscles={r.muscles.map((m) => m.name).join(',')}>
            <i />
            <div>
              <div className="t"><b>{r.title}</b><em>{r.ago}</em></div>
              <div className="ms">{r.muscles.map((m) => <span key={m.name} style={{ '--h': m.hue }}>{m.name}</span>)}</div>
              {r.legs && <>
                <p className="fact">{r.legs.fact}</p>
                {/* asking Coach wears Coach's own colour and mark (mockup 144);
                    VoiceOver and a hold say the whole ask */}
                {onAsk && <AgentAsk who="coach" text={r.legs.chip || r.legs.ask} label={r.legs.ask} onClick={() => onAsk(r.legs.question)} />}
              </>}
            </div>
          </li>
        ))}
        {lw.never && <li className="never" data-muscles={lw.neverMuscles.join(',')}><i /><div><p>{lw.never}</p></div></li>}
      </ol>
      {lw.whole && <p className="nv-bw-whole"><b>Whole body.</b> {lw.whole}</p>}
    </article>
  );
}

// ------------------------------------------------------------- sheet --
function Chips({ chips }) {
  const ref = useRef(null);
  const key = chips.map((c) => `${c.key}:${c.frac}`).join('|');
  useLayoutEffect(() => {
    if (!ref.current || prefersReducedMotion()) return;
    const { spring } = springs();
    ref.current.querySelectorAll('.nv-bw-part .fl').forEach((fl, i) => {
      const f = +fl.parentNode.dataset.f;
      fl.animate([{ transform: 'scaleX(0)' }, { transform: `scaleX(${f})` }], { duration: 700, delay: 200 + i * 90, easing: spring, fill: 'backwards' });
    });
  }, [key]);
  return (
    <div ref={ref} className="nv-bw-parts">
      {chips.map((c) => (
        <div key={c.key} className="nv-bw-part" style={{ '--h': c.hue, '--f': c.frac }} data-f={c.frac}>
          <i className="fl" /><span>{c.chip}</span>{c.ok ? <svg viewBox="0 0 24 24" aria-label="at target"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg> : <small>{c.small}</small>}
        </div>
      ))}
    </div>
  );
}

// his answer on the chest: tick, cross or talk; Undo puts it back
function SplitCard({ chest, busy, onAnswer, onUndo, onTalk, surface }) {
  const r = chest.reason;
  const state = chest.answer === 'yes' ? 'set' : chest.answer === 'no' ? 'nope' : null;
  const tickRef = useRef(null);
  const prev = useRef(state);
  useLayoutEffect(() => {
    if (state && prev.current !== state && tickRef.current && !prefersReducedMotion()) {
      tickRef.current.animate([{ transform: 'scale(.6)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 520, easing: springs().bouncy });
    }
    prev.current = state;
  }, [state]);
  if (!r) return null;
  return (
    <article className={`${surface} nv-bw-mac${state ? ` ${state}` : ''}`} aria-label="Split your chest into upper and mid?">
      <span className={`nv-ci-st ${state || 'wait'}`}>{state === 'set' ? 'Yours from today' : state === 'nope' ? 'You said no' : 'Waiting on you'}</span>
      <p className="nv-ci-news">Split your chest into upper and mid?</p>
      <p className="nv-ci-rs">{r.first} This week that reads <b>upper {r.upper}</b>, <b>mid {r.mid}</b>. Nothing counts until you say yes.</p>
      {!state ? (
        <div className="nv-ci-act">
          <Interactive as="button" type="button" className="yes" onClick={() => onAnswer('yes')} disabled={busy} haptic="commit" aria-label="Yes, split the chest">{TICK}</Interactive>
          <Interactive as="button" type="button" className="no" onClick={() => onAnswer('no')} disabled={busy} haptic="tick" aria-label="No, keep the chest as one">{CROSS}</Interactive>
          {onTalk && <Interactive as="button" type="button" className="talk" onClick={onTalk} haptic="tick">Talk it over</Interactive>}
        </div>
      ) : (
        <div className="nv-ci-done">
          <span ref={tickRef} className={`tick${state === 'nope' ? ' nope' : ''}`}>{TICK}</span>
          <span>{state === 'set' ? 'Chest reads in two parts from today' : 'Kept as one part'}</span>
          {chest.recordId && <Interactive as="button" type="button" className="undo" onClick={onUndo} disabled={busy} haptic="tick">Undo</Interactive>}
        </div>
      )}
    </article>
  );
}

/** A tapped muscle's sheet: the page dims behind it, the sheet holds the focus. */
export function PartSheet({ s, planned = null, onClose, onAnswer, onUndo, onTalk, busy = false, surface = 'nv-sum-card' }) {
  const leaving = useRef(false);
  const scrimRef = useRef(null);
  const drag = useSheetDrag(onClose, { threshold: 90 });
  const close = () => {
    if (leaving.current) return;
    leaving.current = true;
    const el = drag.sheetRef.current;
    if (!el || prefersReducedMotion()) { onClose(); return; }
    const t = getComputedStyle(el).transform;
    // the edge swipe (edgeBack.js) has already slid the dialog off to the
    // right and clicks the close button: closing from there must not sweep
    // it back across the screen, so it closes with no exit of its own
    try { if (t && t !== 'none' && Math.abs(new DOMMatrixReadOnly(t).m41) > 40) { onClose(); return; } } catch { /* no matrix: animate as usual */ }
    el.getAnimations?.().forEach((a) => a.cancel());
    scrimRef.current?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, easing: 'cubic-bezier(.23,1,.32,1)', fill: 'forwards' });
    el.animate([{ transform: t === 'none' ? 'none' : t }, { transform: 'translateY(100%)' }], { duration: 260, easing: 'cubic-bezier(.23,1,.32,1)', fill: 'forwards' })
      .finished.catch(() => {}).then(onClose);
  };
  useLayoutEffect(() => {
    const el = drag.sheetRef.current;
    if (!el || prefersReducedMotion()) return;
    const { spring } = springs();
    el.animate([{ transform: 'translateY(100%)' }, { transform: 'none' }], { duration: 520, easing: spring });
    scrimRef.current?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // the Escape listener is added once, so it reads the latest close through a ref
  const closeRef = useRef(close);
  useLayoutEffect(() => { closeRef.current = close; });
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') closeRef.current(); };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    // focus moves into the dialog, and back to the muscle he tapped when it closes
    const opener = document.activeElement;
    drag.sheetRef.current?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      const back = opener && opener !== document.body && opener.isConnected ? opener : document.querySelector(`.nv-bw-card .rg.tap[data-g="${s.only?.[0]}"], .nv-bw-block .rg.tap[data-g="${s.only?.[0]}"]`);
      back?.focus?.({ preventScroll: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div className="nv-bw nv-bw-layer">
      {/* the app's pull-down (sheetDrag.js) moves the sheet itself and closes
          through the scrim; the edge swipe (edgeBack.js) and VoiceOver close
          through the button only a screen reader shows */}
      <div ref={scrimRef} className="nv-bw-scrim" data-sheet-close="" onClick={close} aria-hidden="true" />
      <section ref={drag.sheetRef} className="nv-bw-sheet" role="dialog" aria-modal="true" aria-label={s.title} data-sheet="root" tabIndex={-1}>
        <button type="button" className="nv-bw-sr" data-edge-close="" onClick={close}>Close</button>
        <span className="nv-bw-grab" {...drag.handleProps} aria-hidden="true" />
        <div className="nv-bw-shhd"><h3>{s.title}</h3><p>{s.sub}</p></div>
        <Chips chips={s.chips} />
        <Bodies views={s.views} sm frac={(g) => s.heads.find((h) => h.muscle === g)?.frac || 0} planned={planned} only={s.only} crop={s.crop || cropFor(s)} split={s.split} drawSplit={s.key === 'Chest'} />
        <ul className="nv-bw-heads">
          {s.heads.map((h) => (
            <li key={h.muscle} style={{ '--h': h.hue }}>
              <div className="hr"><b>{h.label}</b><span>{h.doneText}{h.range && <small> · {h.range}</small>}</span></div>
              <p className="w">{h.when}</p>
              {h.sentence && <p>{h.sentence}</p>}
              {h.next && <p className="nx">{h.next}</p>}
            </li>
          ))}
        </ul>
        {s.chest && <SplitCard chest={s.chest} busy={busy} onAnswer={onAnswer} onUndo={onUndo} onTalk={onTalk} surface={surface} />}
      </section>
    </div>,
    document.body,
  );
}

// a muscle with no fixed crop: the box of its own regions, padded, at the
// shoulder sheet's proportions so every sheet's figure sits the same size
function cropFor(s) {
  const boxes = [];
  for (const regions of [FRONT, BACK]) {
    for (const [id, shapes] of Object.entries(regions)) {
      if (!s.only.includes(ANATOMY_GROUP[id])) continue;
      for (const sh of shapes) {
        const b = pathBBox(sh.d);
        boxes.push(b);
        if (sh.mx) boxes.push({ ...b, x: 100 - b.x - b.width });
      }
    }
  }
  if (!boxes.length) return '14 30 72 56';
  const x0 = Math.min(...boxes.map((b) => b.x)), x1 = Math.max(...boxes.map((b) => b.x + b.width));
  const y0 = Math.min(...boxes.map((b) => b.y)), y1 = Math.max(...boxes.map((b) => b.y + b.height));
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const h = Math.max(56, (y1 - y0) + 12), w = Math.max(72, (x1 - x0) + 12, h * (72 / 56));
  const hh = w * (56 / 72);
  return `${(cx - w / 2).toFixed(1)} ${(cy - hh / 2).toFixed(1)} ${w.toFixed(1)} ${hh.toFixed(1)}`;
}
