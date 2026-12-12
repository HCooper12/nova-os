import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Interactive } from './Interactive.jsx';
import { FIcon } from './FuelIcon.jsx';
import { prefersReducedMotion } from './inboxLeave.js';
import { dname, stepAt } from './checkinFacts.js';

// THE MONDAY CHECK-IN, DRAWN (mockup 136, approved 13 Dec 2026). The page on
// Fuel and the chart the Home card carries. Everything it shows comes from
// src/checkinFacts.js (the view model); the drawing below is the mockup's
// drawW/drawB, kept line for line so the build matches the approved frames.

// the arrivals already played this launch, by check-in (see CheckinHomeBody)
const PLAYED = new Set();

const day = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 864e5;
const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('en-AU');

// read once: the CSS springs, as WAAPI easing strings
function springs() {
  const cs = getComputedStyle(document.documentElement);
  return { spring: cs.getPropertyValue('--nv-spring-smooth').trim() || 'ease-out', bouncy: cs.getPropertyValue('--nv-spring-bouncy').trim() || 'ease-out' };
}

// the width the SVG is drawn at: its own box, followed as it resizes
function useWidth(ref, fallback = 326) {
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const set = () => setW(Math.round(el.getBoundingClientRect().width) || fallback);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, fallback]);
  return w;
}

// Monday morning: the dots land, the line draws through them, the fan opens
// under it, the target steps follow, and the verdict settles last
function arriveChart(svg, card) {
  if (!svg || prefersReducedMotion()) return;
  const { spring, bouncy } = springs();
  const dots = [...svg.querySelectorAll('.dot')];
  dots.forEach((d, i) => d.animate([{ opacity: 0, transform: 'translateY(-10px) scale(.6)' }, { opacity: 1, transform: 'none' }], { duration: 560, delay: i * 40, easing: bouncy, fill: 'backwards' }));
  const t0 = dots.length * 40 + 140;
  const fit = svg.querySelector('.fit');
  if (fit?.getTotalLength) { const n = fit.getTotalLength(); fit.animate([{ strokeDasharray: n, strokeDashoffset: n }, { strokeDasharray: n, strokeDashoffset: 0 }], { duration: 760, delay: t0, easing: spring, fill: 'backwards' }); }
  svg.querySelectorAll('.fan,.aim,.win').forEach((f) => f.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 520, delay: t0 + 160, easing: 'ease-out', fill: 'backwards' }));
  svg.querySelectorAll('.step,.stepfill,.lb,.tg,.ring,.lead').forEach((f) => f.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 420, delay: t0 + 420, easing: 'ease-out', fill: 'backwards' }));
  const news = card?.querySelector('.nv-ci-news');
  if (news) news.animate([{ opacity: 0, transform: 'translateY(6px)', filter: 'blur(3px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }], { duration: 620, delay: t0 + 640, easing: spring, fill: 'backwards' });
  const bub = card?.querySelector('.nv-ci-bub:not([hidden])');
  if (bub) bub.animate([{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }], { duration: 420, delay: t0 + 900, easing: spring, fill: 'backwards' });
}

// ------------------------------------------------------------ the weight --
// dots, the line the review fitted, the fan of the planned pace, and the
// target as steps underneath; the water jump ringed and tappable
export function WeightChart({ cfg, label, onMark, onMarkX, propOn = null }) {
  const ref = useRef(null);
  const W = useWidth(ref);
  const o = cfg;
  const L = o?.y ? 20 : 2, R = o?.labels ? 44 : 4;
  const width = W || 326;
  const x = (s) => L + (day(s) - day(o.from)) / (day(o.to) - day(o.from)) * (width - L - R);
  // where the ringed dot sits, so the note below can point at it
  const markAt = o?.mark && W && o.dots.some((d) => d.on === o.mark) ? Math.round(x(o.mark) * 10) / 10 : null;
  useEffect(() => { onMarkX?.(markAt); }, [markAt, onMarkX]);
  if (!o) return null;
  const H = o.h, HS = o.steps ? 50 : 0, XA = o.axis ? 16 : 0;
  const y = (kg) => 8 + (o.max - kg) / (o.max - o.min) * (H - 16);
  const els = [];
  if (o.y) for (let k = Math.ceil(o.min); k <= Math.floor(o.max); k++) {
    els.push(<line key={`g${k}`} x1={L} x2={width - R + 6} y1={y(k)} y2={y(k)} className="gl" />);
    els.push(<text key={`gy${k}`} x={0} y={y(k) + 4}>{k}</text>);
  }
  if (o.win && o.only !== 'win') els.push(<rect key="win" x={x(o.win[0])} y={0} width={x(o.win[1]) - x(o.win[0])} height={H + HS} rx={6} className="win" />);
  const [fa, fka, fb, fkb] = o.fit;
  if (o.fan) {
    const wk = (day(fb) - day(fa)) / 7;
    const up = fka + (o.fan.pace + o.fan.band) * wk, lo = fka + (o.fan.pace - o.fan.band) * wk, aim = fka + o.fan.pace * wk;
    els.push(<path key="fan" d={`M${x(fa)},${y(fka)}L${x(fb)},${y(up)}L${x(fb)},${y(lo)}Z`} className="fan" />);
    els.push(<line key="aim" x1={x(fa)} y1={y(fka)} x2={x(fb)} y2={y(aim)} className="aim" />);
    if (o.labels) els.push(<text key="aiml" x={x(fb) + 6} y={y(aim) + 12} className="lb g">plan</text>);
  }
  els.push(<line key="fit" x1={x(fa)} y1={y(fka)} x2={x(fb)} y2={y(fkb)} className="fit" />);
  if (o.labels) els.push(<text key="fitl" x={x(fb) + 6} y={y(fkb) - (o.fan ? 4 : -4)} className="lb s">you</text>);
  let markX = null;
  for (const d of o.dots) {
    if (o.mark === d.on) {
      markX = x(d.on);
      els.push(<line key={`ld${d.on}`} x1={x(d.on)} x2={x(d.on)} y1={y(d.kg) + 8} y2={H + HS + XA} className="lead" />);
      els.push(<circle key={`rg${d.on}`} cx={x(d.on)} cy={y(d.kg)} r={7.5} className="ring" />);
    }
    els.push(<circle key={`d${d.on}`} cx={x(d.on)} cy={y(d.kg)} r={3.7} className={`dot${d.inWin ? '' : ' out'}`} />);
    if (o.mark === d.on) {
      els.push(<circle key={`h${d.on}`} cx={x(d.on)} cy={y(d.kg)} r={16} className="hit" data-mark="1" onClick={onMark} role="button" tabIndex={0}
        aria-label={`${dname(d.on)}: what this jump was`} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onMark?.(); } }} />);
    }
  }
  if (o.steps) {
    const st = o.steps;
    const y0 = H + 8, h = HS - 14;
    const ys = (k) => y0 + (st.smax - k) / (st.smax - st.smin) * h;
    const at = (iso) => stepAt(st, iso);
    const end = st.prop ? st.prop[0] : o.to;
    let d = `M${x(o.from)},${ys(at(o.from))}`;
    for (const t of st.targets) if (t.from > o.from && t.from <= end) d += `H${x(t.from)}V${ys(t.kcal)}`;
    d += `H${x(end)}`;
    els.push(<path key="sf" d={`${d}V${y0 + h}H${x(o.from)}Z`} className="stepfill" />);
    els.push(<path key="st" d={d} className="step" />);
    if (st.prop) {
      const p = `M${x(end)},${ys(at(end))}V${ys(st.prop[1])}H${x(o.to)}`;
      const set = propOn != null ? propOn === 'set' : st.set;
      const nope = propOn != null ? propOn === 'nope' : st.nope;
      els.push(<path key="pr" d={p} className="prop" style={{ opacity: set ? 0 : nope ? 0.25 : 1 }} />);
      els.push(<path key="ps" d={p} className="propset" pathLength={1} strokeDasharray={1} style={{ strokeDashoffset: set ? 0 : 1 }} />);
      els.push(<text key="pl1" x={x(end) - 4} y={ys(at(end)) - 5} className="lb i" textAnchor="end">{fmt(at(end))}</text>);
      els.push(<text key="pl2" x={x(o.to) + 6} y={ys(st.prop[1]) + 4} className="lb g">{fmt(st.prop[1])}</text>);
      els.push(<text key="pl3" x={x(o.to) + 6} y={ys(st.prop[1]) + 17} className="tg">if yes</text>);
    } else {
      els.push(<text key="tl1" x={x(o.to) + 6} y={ys(at(o.to)) + 4} className="lb g">{fmt(at(o.to))}</text>);
      els.push(<text key="tl2" x={x(o.to) + 6} y={ys(at(o.to)) + 17} className="tg">target</text>);
    }
  }
  if (o.axis) for (const s of o.axis) els.push(<text key={`ax${s}`} x={x(s)} y={H + HS + XA - 2} textAnchor="middle">{dname(s)}</text>);
  return (
    <svg ref={ref} className={`nv-ci-wc${o.kind === 'home' ? ' mini' : ''}`} viewBox={`0 0 ${width} ${H + HS + XA}`} height={H + HS + XA}
      role={o.mark ? 'group' : 'img'} aria-label={label} data-markx={markX ?? undefined}>
      {W ? els : null}
    </svg>
  );
}

// ------------------------------------------------------------- the burn --
export function BurnLine({ cfg, label }) {
  const ref = useRef(null);
  const W = useWidth(ref) || 326;
  if (!cfg) return null;
  const o = cfg;
  const H = o.move ? 78 : 70, ty = 40;
  const X = (k) => 10 + (k - o.min) / (o.max - o.min) * (W - 20);
  const lx = X(o.measured) - 50 < 0 ? Math.max(0, X(o.measured) - 8) : X(o.measured);
  return (
    <svg ref={ref} className="nv-ci-bl" viewBox={`0 0 ${W} ${H}`} height={H} role="img" aria-label={label}>
      {o.floor != null && (
        <>
          <defs>
            <pattern id="nv-ci-hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1="0" y1="0" x2="0" y2="5" className="hatch" />
            </pattern>
          </defs>
          <rect x={X(o.min)} y={ty - 9} width={X(o.floor) - X(o.min)} height={18} rx={4} className="floor" />
        </>
      )}
      {o.assumed != null && <rect x={X(o.assumed - 100)} y={ty - 9} width={X(o.assumed + 100) - X(o.assumed - 100)} height={18} rx={5} className="band" />}
      <line x1={X(o.min)} x2={X(o.max)} y1={ty} y2={ty} className="trk" />
      <line x1={X(o.formula)} x2={X(o.formula)} y1={ty - 7} y2={ty + 7} className="tk" />
      <text x={X(o.formula)} y={ty - 26} textAnchor="middle">{`formula ${fmt(o.formula)}`}</text>
      {o.assumed != null && (
        <>
          <line x1={X(o.assumed)} x2={X(o.assumed)} y1={ty - 7} y2={ty + 7} className="tk" />
          <text x={X(o.assumed)} y={ty - 13} className="lb i" textAnchor="middle">{`assumed ${fmt(o.assumed)}`}</text>
        </>
      )}
      {o.floor != null && (
        <>
          <line x1={X(o.floor)} x2={X(o.floor)} y1={ty - 9} y2={ty + 9} className="tk" />
          <text x={X(o.floor) + 4} y={ty - 13} className="lb i">{`desk-bound day ${fmt(o.floor)}`}</text>
        </>
      )}
      {o.move != null && (
        <>
          <path d={`M${X(o.assumed)},${ty + 13}V${ty + 18}H${X(o.move)}M${X(o.move) + 5},${ty + 14}L${X(o.move)},${ty + 18}L${X(o.move) + 5},${ty + 22}`} className="mv" />
          <text x={X(o.assumed) + 6} y={ty + 33} className="lb">{`moves ${o.step} to ${fmt(o.move)}`}</text>
        </>
      )}
      <circle cx={X(o.measured)} cy={ty} r={6} className="ms" />
      <text x={lx} y={o.move != null ? ty + 33 : ty + 26} className="lb g" textAnchor={lx === X(o.measured) ? 'middle' : 'start'}>{`measured ${fmt(o.measured)}`}</text>
    </svg>
  );
}

const TICK = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;
const CROSS = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" /></svg>;

// his answer on a week that moves: the tick lands, the status turns, the
// target line commits; Undo takes it back
function Answer({ n, answer, busy, onLine }) {
  const p = n.proposal;
  // an undone card waits again, so its tick and cross are live (the page
  // reopens it first); only a yes or a no he gave shows as answered
  const [state, setState] = useState(p.status === 'approved' ? 'set' : p.status === 'declined' ? 'nope' : null);
  const [here, setHere] = useState(false);
  useEffect(() => { setState(p.status === 'approved' ? 'set' : p.status === 'declined' ? 'nope' : null); setHere(false); }, [p.status]);
  const tickRef = useRef(null);
  useEffect(() => { onLine?.(state); }, [state, onLine]);
  const go = (kind) => {
    const next = kind === 'approve' ? 'set' : kind === 'discard' ? 'nope' : null;
    setState(next);
    setHere(next === 'set');
    if (next && !prefersReducedMotion() && tickRef.current) {
      const { bouncy } = springs();
      tickRef.current.querySelector('path')?.animate([{ strokeDashoffset: 24 }, { strokeDashoffset: 0 }], { duration: 320, delay: 80, easing: 'ease-out', fill: 'backwards' });
      tickRef.current.animate([{ transform: 'scale(.85)' }, { transform: 'none' }], { duration: 520, easing: bouncy });
    }
    Promise.resolve(answer(kind)).catch(() => { setState(state); setHere(false); });
  };
  return (
    <>
      {!state && (
        <div className="nv-ci-act">
          <Interactive as="button" type="button" className="yes" onClick={() => go('approve')} disabled={busy} haptic="commit" aria-label={p.yesLabel}>{TICK}</Interactive>
          <Interactive as="button" type="button" className="no" onClick={() => go('discard')} disabled={busy} haptic="tick" aria-label={`No, keep ${fmt(p.keep)}`}>{CROSS}</Interactive>
          {n.talk && <Interactive as="button" type="button" className="talk" onClick={n.talk} haptic="tick">Talk it over</Interactive>}
        </div>
      )}
      {state && (
        <div className="nv-ci-done">
          <span className={`tick${state === 'nope' ? ' nope' : ''}`} ref={tickRef}>{state === 'nope' ? CROSS : TICK}</span>
          <span>{state === 'set' ? `${here ? 'Yours from today' : p.setWhen ? `Yours from ${p.setWhen}` : 'Yours'}: ${fmt(p.kcal)} a day` : `Kept at ${fmt(p.keep)} a day`}</span>
          <Interactive as="button" type="button" className="undo" onClick={() => go('undo')} disabled={busy} haptic="tick">Undo</Interactive>
        </div>
      )}
    </>
  );
}

const Segs = ({ segs }) => (segs || []).map((s, i) => (s.b ? <b key={i}>{s.t}</b> : <span key={i}>{s.t}</span>));

// ------------------------------------------------------------- the page --
export function CheckinPage({ c }) {
  const m = c.model;
  // each idiom's own card: Summary's glass, or the cupertino Group's pane
  const surface = c.pane ? 'nv-pane' : 'nv-sum-card';
  const L = m?.latest;
  const [waterOpen, setWaterOpen] = useState(true);
  const [markX, setMarkX] = useState(null);
  const [line, setLine] = useState(null);
  const topRef = useRef(null);
  const played = useRef(false);
  useEffect(() => {
    if (played.current || !L?.chart) return undefined;
    // after the chart has its width (one frame), the morning plays once
    const id = requestAnimationFrame(() => requestAnimationFrame(() => {
      const svg = topRef.current?.querySelector('.nv-ci-wc');
      if (svg?.querySelector('.dot')) { played.current = true; arriveChart(svg, topRef.current); }
    }));
    return () => cancelAnimationFrame(id);
  });
  const head = (
    <>
      <Interactive as="span" className="nv-fs-back nv-sum-rise" style={{ '--i': 0 }} onClick={c.back} haptic="tick" aria-label="Back to Fuel">
        <FIcon n="left" />Fuel
      </Interactive>
      <div className="nv-ci-ttl nv-sum-rise" style={{ '--i': 0 }}>
        <h1 className="nv-fs-title nv-ci-title">Check-in</h1>
        {L && <p>{L.subtitle}</p>}
      </div>
    </>
  );
  if (c.state === 'loading' && !L) {
    return (
      <>
        {head}
        <div className={`${surface} nv-ci-card`} aria-label="Loading the check-in">
          {[0, 1, 2].map((i) => <div key={i} className="nv-fs-sk" aria-hidden="true"><span><i /><i /></span><b /></div>)}
        </div>
      </>
    );
  }
  if (!L) {
    return (
      <>
        {head}
        <div className={`${surface} nv-ci-card nv-sum-rise`} style={{ '--i': 1 }}>
          <p className="nv-ci-rs" style={{ marginTop: 0 }}>{c.error ? `The check-in could not be read: ${c.error}` : 'No check-in has run yet.'}</p>
          {m?.foot && <p className="nv-ci-en">{m.foot}</p>}
        </div>
      </>
    );
  }
  const n = L.next;
  const moving = !!n?.proposal;
  const refused = L.verdict === 'implausible' || L.verdict === 'not-enough';
  const chartCard = (
    <>
      {L.fig && (
        <div className="nv-ci-fig" style={moving ? { marginTop: 0 } : undefined}><b>{L.fig.big}</b><span>{L.fig.unit}</span><em>{L.fig.em}</em></div>
      )}
      <WeightChart cfg={L.chart} propOn={moving ? line : null} onMark={() => setWaterOpen((o) => !o)} onMarkX={setMarkX}
        label={`Weigh-ins and the line the check-in fitted${L.chart?.fan ? ', inside the fan of the planned pace' : ''}${L.chart?.steps ? '. Under it, the daily target as steps.' : ''}`} />
    </>
  );
  return (
    <div ref={topRef}>
      {head}
      {/* the verdict, the reason, and the four weeks it read */}
      <article className={`${surface} nv-ci-card nv-sum-rise`} style={{ '--i': 1 }}>
        {L.statusText && <span className={`nv-ci-st ${line === 'set' ? 'set' : line === 'nope' ? 'nope' : L.status}`}>{line === 'set' ? (L.status === 'set' ? L.statusText : 'Yours from today') : line === 'nope' ? 'You said no' : L.statusText}</span>}
        <p className="nv-ci-news big">{L.headline}</p>
        {L.reason && <p className="nv-ci-rs"><Segs segs={L.reason} /></p>}
        {L.linesOnly && (
          <>
            <p className="nv-ci-en">This week's figures were not kept, so here is what it said:</p>
            <ul className="nv-ci-lines">{L.linesOnly.map((l) => <li key={l}>{l}</li>)}</ul>
          </>
        )}
        {!moving && chartCard}
        {!moving && L.burn && refused && <BurnLine cfg={L.burn} label={`Measured burn ${fmt(L.burn.measured)}`} />}
        {!moving && L.water && (
          <div className="nv-ci-bub" hidden={!waterOpen} style={markX != null ? { '--cx': `${markX}px` } : undefined} data-water="1">
            <b>{L.water.title}</b><p>{L.water.text}</p>
          </div>
        )}
        {L.action && <p className="nv-ci-do">{L.action}</p>}
      </article>

      {moving && (
        <>
          <article className={`${surface} nv-ci-card nv-ci-mac nv-sum-rise`} style={{ '--i': 2 }}>
            <div className="nv-ci-kc"><span>{n.kcalLabel}</span><b>{n.kcal}</b><em>{n.kcalNote}</em></div>
            <Macros list={n.macros} />
            <Answer n={{ ...n, talk: c.talk }} answer={c.answer} busy={c.busy} onLine={setLine} />
          </article>
          <article className={`${surface} nv-ci-card nv-sum-rise`} style={{ '--i': 3 }}>
            {chartCard}
            {L.burn && <BurnLine cfg={L.burn} label={`Measured burn ${fmt(L.burn.measured)}`} />}
          </article>
        </>
      )}

      {!moving && !refused && L.read && (
        <>
          <h4 className="nv-ci-sh nv-sum-rise" style={{ '--i': 2 }}>What it read</h4>
          <article className={`${surface} nv-ci-card nv-sum-rise`} style={{ '--i': 2 }}>
            {L.read.map((r) => <ReadRow key={r.key} r={r} burn={L.burn} />)}
          </article>
        </>
      )}

      {!moving && n && (
        <>
          <h4 className="nv-ci-sh nv-sum-rise" style={{ '--i': 3 }}>Next week</h4>
          <article className={`${surface} nv-ci-card nv-sum-rise`} style={{ '--i': 3 }}>
            <div className="nv-ci-kc"><span>{n.kcalLabel}</span><b>{n.kcal}</b><em>{n.kcalNote}</em></div>
            <Macros list={n.macros} />
            {n.note && <p className="nv-ci-en">{n.note}</p>}
          </article>
        </>
      )}

      {!moving && !refused && L.how && (
        <details className={`${surface} nv-ci-card nv-ci-how nv-sum-rise`} style={{ '--i': 4 }}>
          <summary>How this was worked out</summary>
          <ul>{L.how.map((h) => <li key={h}>{h}</li>)}</ul>
        </details>
      )}

      {/* the first row is this week: a refused week lists only when a week
          came before it (mockup 136's 2 Nov frame has none), and then its
          Undo is reachable there too */}
      {!moving && m.earlier?.length > (refused ? 1 : 0) && (
        <>
          <h4 className="nv-ci-sh nv-sum-rise" style={{ '--i': 5 }}>Earlier check-ins</h4>
          <article className={`${surface} nv-ci-card nv-sum-rise`} style={{ '--i': 5 }}>
            <ol className="nv-ci-tl">
              {m.earlier.map((e) => (
                <li key={e.on} className={e.tone === 'now' ? undefined : e.tone}>
                  <i aria-hidden="true" />
                  <div>
                    <b>{e.label}</b>
                    <p>{e.line}</p>
                    {e.note && (
                      <span>{e.note}{e.undo && <> <Interactive as="button" type="button" onClick={() => { Promise.resolve(c.reopen(e.undo)).catch(() => {}); }} disabled={c.busy} haptic="tick">Undo</Interactive></>}</span>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          </article>
          {m.foot && <p className="nv-ci-fn nv-sum-rise" style={{ '--i': 6 }}>{m.foot}</p>}
        </>
      )}
    </div>
  );
}

function Macros({ list }) {
  return (
    <div className="nv-ci-m3">
      {list.map((x) => (
        <div key={x.key} style={{ '--h': `var(--nv-ci-${x.hue})` }}>
          <span>{x.label}</span><b>{x.v}</b><em className={x.changed ? 'ch' : undefined}>{x.ch}</em>
        </div>
      ))}
    </div>
  );
}

function ReadRow({ r, burn }) {
  return (
    <div className="nv-ci-er">
      <div className="nv-ci-eh"><b>{r.title}</b><span>{r.meta}</span></div>
      {r.dots != null && (
        <div className="nv-ci-wd" role="img" aria-label={`${r.dots} weigh-ins; the line marks the ${r.need} it needs`}>
          {Array.from({ length: Math.min(r.dots, r.need) }, (_, i) => <i key={`a${i}`} />)}
          <span className="nd" />
          {Array.from({ length: Math.max(0, r.dots - r.need) }, (_, i) => <i key={`b${i}`} />)}
        </div>
      )}
      {r.strip && (
        <>
          <div className="nv-ci-strip" style={{ gridTemplateColumns: `repeat(${r.strip.length}, minmax(0, 1fr))` }}>
            {r.strip.map((d) => <i key={d.date} className={d.gap ? 'gap' : undefined} style={{ '--v': d.v }} title={d.kcal != null ? `${dname(d.date)}: ${fmt(d.kcal)}` : dname(d.date)} />)}
          </div>
          <div className="nv-ci-sx"><span>{r.from ? dname(r.from) : ''}</span><span>the dashes are each day's target</span><span>{r.to ? dname(r.to) : ''}</span></div>
        </>
      )}
      {r.burn && <BurnLine cfg={burn} label={`Measured burn ${fmt(burn?.measured)}, ${burn?.assumed != null ? `against the ${fmt(burn.assumed)} your numbers assume` : ''}`} />}
      {r.note && <p className="nv-ci-en">{r.note}</p>}
    </div>
  );
}

// ------------------------------------------------- the Home card's body --
// The serif verdict, the mini chart, the week in one line, and the door to
// the page; the guide rides it the first Monday only.
export function CheckinHomeBody({ c, guide }) {
  const L = c.model?.latest;
  const ref = useRef(null);
  // the pill stays in the card it was shown in, so Got it can fade it out
  const [guided] = useState(guide.show);
  // Got it hides the pill, so focus moves to the link beside it
  const gotIt = () => { ref.current?.querySelector('.nv-ci-link')?.focus(); guide.dismiss(); };
  useEffect(() => {
    // once per check-in per launch: Home re-renders on the clock, and a card
    // that remounts must not play its morning again
    const key = `home:${L?.on}`;
    if (!L?.homeChart || PLAYED.has(key)) return undefined;
    const id = requestAnimationFrame(() => requestAnimationFrame(() => {
      const svg = ref.current?.querySelector('.nv-ci-wc');
      if (svg?.querySelector('.dot')) { PLAYED.add(key); arriveChart(svg, ref.current); }
    }));
    return () => cancelAnimationFrame(id);
  });
  if (!L) return null;
  return (
    <div ref={ref} className={`nv-ci-home${guide.show ? '' : ' seen'}`}>
      {guided && <div className="nv-ci-guide" aria-hidden={!guide.show}><div><p><b>New.</b> {guide.text}</p></div></div>}
      {L.statusText && L.status === 'wait' && <span className="nv-ci-st wait" style={{ marginTop: 10, marginBottom: 0 }}>{L.statusText}</span>}
      <p className="nv-ci-news">{L.headline}</p>
      <WeightChart cfg={L.homeChart} label={`${L.homeChart?.dots?.length || 0} weigh-ins from ${L.homeChart ? dname(L.homeChart.win[0]) : ''}, the fitted line${L.homeChart?.fan ? ' inside the planned pace' : ''}`} />
      {L.caption && <p className="nv-ci-cap">{L.caption}</p>}
      <div className="nv-ci-ft">
        <Interactive as="button" type="button" className="nv-ci-link" onClick={c.open} haptic="tick">See the check-in ›</Interactive>
        {guided && <Interactive as="button" type="button" className="nv-ci-pill" onClick={gotIt} haptic="tick" tabIndex={guide.show ? undefined : -1} aria-hidden={!guide.show}>Got it</Interactive>}
      </div>
    </div>
  );
}

