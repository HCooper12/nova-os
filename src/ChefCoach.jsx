import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Interactive } from './Interactive.jsx';
import { GlassButton } from './GlassButton.jsx';
import { GlassSheet } from './GlassSheet.jsx';
import { Glyph } from './Glyph.jsx';
import { NumberRoll } from './NumberRoll.jsx';
import { Tubs } from './Tubs.jsx';
import './chefCoach.css';

// CHEF AND COACH, ONE CARD (mockup 147, his yes 23 Dec 2026). In place of "Right
// now" and "Today's read" on Fuel, and on Train under his session. Everything it
// draws is v.chefCoach (src/vals/valsChefCoach.js); nothing here fetches or adds
// a number up. Frames: 1 and 2 are Decide, 3 to 5 Line, 6 and 7 PlanSheet, 8
// Talk, 9 the Train card and its receipt.

const LookAgain = lazy(() => import('./LookAgain.jsx'));
const NO_RING = {};
const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('en-AU');
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const spring = () => getComputedStyle(document.documentElement).getPropertyValue('--nv-spring-bouncy').trim() || 'cubic-bezier(.22,1,.36,1)';

export function Duo() {
  return <span className="nv-cc-duo" aria-hidden="true"><i className="co"><Glyph n="bell" /></i><i className="ch"><Glyph n="pot" /></i></span>;
}

function Says({ who, children }) {
  return <div className={`nv-cc-says ${who}`}><Glyph n={who === 'coach' ? 'bell' : 'pot'} /><span><b>{who === 'coach' ? 'Coach' : 'Chef'}</b> {children}</span></div>;
}

// the header's right side is the door to the plan
function Head({ meta, done, onOpen, openRef }) {
  return (
    <Interactive as="div" className="nv-cc-hd" onClick={onOpen || undefined} haptic="tick" focusStyle={NO_RING} aria-label={`Chef and Coach${meta ? `, ${meta}` : ''}. Open the plan`}>
      <span ref={openRef} style={{ display: 'contents' }}><Duo /></span>
      <b>Chef and Coach</b>
      {meta && <span className="nv-cc-go">{meta}<Glyph n={done ? 'check' : 'right'} /></span>}
    </Interactive>
  );
}

// ------------------------------------------------------------- the day bar --
// Each meal a piece in its slot's colour, his target a line standing through it.
// A change moves the pieces themselves: what goes lifts out, what is left slides
// into its place on a spring, and the line, the one fixed thing, never moves.
function DayBar({ d, on }) {
  const ref = useRef(null);
  const was = useRef(null);
  const scale = d.scale || 1;
  const now = on ? d.after : d.before;
  const kept = new Set(d.after.segments.map((s) => s.slot));
  const goneNow = on ? d.before.segments.filter((s) => !kept.has(s.slot)) : [];
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const rects = new Map([...el.querySelectorAll('[data-seg]')].map((x) => [x.dataset.seg, { l: x.offsetLeft, w: x.offsetWidth }]));
    const before = was.current;
    was.current = rects;
    if (!before || reduced()) return;
    for (const x of el.querySelectorAll('[data-seg]')) {
      const a = before.get(x.dataset.seg), b = rects.get(x.dataset.seg);
      if (!a || !b?.w || (a.l === b.l && a.w === b.w)) { if (!a) x.animate([{ opacity: 0, transform: 'translateY(-26px)' }, { opacity: 1, transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.22,1,.36,1)' }); continue; }
      x.animate([{ transform: `translateX(${a.l - b.l}px) scaleX(${a.w / b.w})` }, { transform: 'none' }], { duration: 760, easing: spring() });
    }
  }, [on, d.sign]);
  let run = 0;
  const at = d.before.segments.reduce((m, s) => { m.set(s.slot, run); run += s[d.unit]; return m; }, new Map());
  const line = (d.target / scale) * 100;
  let sum = 0;
  return (
    <div className="nv-cc-db" ref={ref} role="img" aria-label={`${fmt(now.total)} of ${fmt(d.target)}: ${now.segments.map((s) => `${s.label} ${fmt(s[d.unit])}`).join(', ')}`}>
      {now.segments.map((s) => {
        sum += s[d.unit];
        const past = !on && d.gap.includes('over') && sum > d.target;
        return <u key={s.slot} data-seg={s.slot} className={`${s.est ? 'est' : ''}${past ? ' past' : ''}`} style={{ '--s': s.hue, width: `${(s[d.unit] / scale) * 100}%` }} />;
      })}
      {goneNow.map((s) => <i key={`g-${s.slot}`} className="gone" style={{ '--s': s.hue, left: `${(at.get(s.slot) / scale) * 100}%`, width: `${(s[d.unit] / scale) * 100}%` }} />)}
      <span className="tg" style={{ left: `${line}%` }} />
    </div>
  );
}

function Fold({ open, children }) {
  return <div className={`nv-cc-fold${open ? '' : ' shut'}`} inert={open ? undefined : true}><div>{children}</div></div>;
}

function Decide({ x, onOpen, openRef }) {
  const { d, on } = x;
  const side = on ? d.after : d.before;
  return (
    <>
      <Head meta={d.meta} onOpen={onOpen} openRef={openRef} />
      <div>
        <Fold open={!on}><p className="nv-cc-serif">{d.head}</p></Fold>
        <Fold open={on}><p className="nv-cc-serif">{d.done.head}</p></Fold>
      </div>
      <div className="nv-cc-day">
        <div className="top">
          <span className="n"><NumberRoll value={side.total} /><small>{d.unit === 'p' ? 'g protein' : 'kcal'}</small></span>
          <span className="r"><span className={`over${on ? ' out' : ''}`} aria-hidden={on}>{d.gap}</span><span className={`fits${on ? '' : ' out'}`} aria-hidden={!on}>{d.fits}</span></span>
        </div>
        <DayBar d={d} on={on} />
        <div className="nv-cc-key" aria-hidden="true">{side.segments.map((s) => <span key={s.slot}><i className={s.est ? 'est' : ''} style={{ '--s': s.hue }} />{s.label} {fmt(s[d.unit])}</span>)}</div>
      </div>
      <div>
        <Fold open={!on}>
          <div className="nv-cc-chg">
            {d.changes.map((c) => (
              <div key={c.slot} className="nv-cc-sw"><span className="k" style={{ '--s': c.hue }} aria-hidden="true">{c.letter}</span><p>{c.title}<small>{c.was && <><s>{c.was}</s> · </>}{c.days}</small></p></div>
            ))}
            <Says who="coach">{d.coach}</Says>
            <div className="nv-cc-yn">
              <Interactive as="span" className="nv-cc-main yes" role="button" onClick={x.yes} haptic="commit" focusStyle={NO_RING}><Glyph n="check" />{d.yes}</Interactive>
              <GlassButton glyph="talk" size={44} label="Talk it over with Coach" onClick={x.talk} />
              <GlassButton glyph="x" size={44} label="No, leave my meals as they are" onClick={x.no} />
            </div>
          </div>
        </Fold>
        <Fold open={on}>
          <div className="nv-cc-rcp" role="status"><span className="ok" aria-hidden="true"><Glyph n="check" /></span><p>{d.done.title}<small>{d.done.sub}</small></p>
            <Interactive as="span" role="button" className={`nv-cc-undo${x.canUndo ? '' : ' wait'}`} onClick={x.canUndo ? x.undo : undefined} haptic="tick" focusStyle={NO_RING}>{x.saving ? 'Saving' : 'Undo'}</Interactive></div>
        </Fold>
      </div>
    </>
  );
}

function Line({ l, onOpen, openRef, openKitchen }) {
  return (
    <>
      <Head meta={l.meta?.text || 'The plan'} done={l.meta?.done} onOpen={onOpen} openRef={openRef} />
      <p className="nv-cc-serif nv-cc-in" key={l.head}>{l.head}</p>
      {l.cap && <p className="nv-cc-cap">{typeof l.cap === 'string' ? l.cap : <><b>{l.cap.b}</b>{l.cap.t}</>}</p>}
      {l.thaw && <><Tubs n={l.thaw.meals} fridge={0} freezer={l.thaw.freezer} rise label={`${l.thaw.freezer} in the freezer`} />
        <div className="nv-cc-yn"><Interactive as="span" role="button" className="nv-cc-main log" onClick={l.thaw.busy ? undefined : l.thaw.done} haptic="commit" focusStyle={NO_RING}><Glyph n="check" />It’s in the fridge</Interactive></div></>}
      {l.log && (
        <div className="nv-cc-yn">
          <Interactive as="span" role="button" className="nv-cc-main log" onClick={l.log.run} haptic={l.log.out ? 'tick' : 'commit'} focusStyle={NO_RING}>{!l.log.out && <Glyph n="check" />}{l.log.label}</Interactive>
          {l.swap && <GlassButton glyph="swap" size={44} label={l.swap.label} onClick={l.swap.run || openKitchen} />}
        </div>
      )}
    </>
  );
}

/** The card on Fuel. `openKitchen` is the page's own rotation sheet. */
export function ChefCoachCard({ c, openKitchen, className = '' }) {
  const [open, setOpen] = useState(false);
  const cardRef = useRef(null);
  const leave = c.leave;
  // by his next visit the card is one line again
  useEffect(() => () => leave?.(), []); // eslint-disable-line react-hooks/exhaustive-deps
  const show = c.sheet ? () => setOpen(true) : null;
  return (
    <>
      <section ref={cardRef} className={`nv-sum-card nv-sum-rise nv-cc ${className}`} data-gr="focus" style={{ '--i': 3, '--nv-sum-tint': 'var(--nv-m-chest)', '--nv-g2': 'var(--nv-m-shoulders)' }} aria-label="Chef and Coach">
        {c.decide ? <Decide x={c.decide} onOpen={show} /> : <Line l={c.line} onOpen={show} openKitchen={openKitchen} />}
      </section>
      {open && c.sheet && <PlanSheet s={c.sheet} originEl={cardRef.current} onClose={() => setOpen(false)} />}
    </>
  );
}

/** The same card on Train, and the receipt of a change he made to his week. */
export function ChefCoachTrain({ t, i = 1.7 }) {
  const [open, setOpen] = useState(false);
  const cardRef = useRef(null);
  const r = t.receipt;
  return (
    <>
      {r && (
        <section className="nv-sum-card nv-cc nv-cc-in" style={{ '--nv-sum-tint': 'var(--nv-good)' }} role="status" aria-label="What changed">
          <div className="nv-cc-rcp"><span className="ok" aria-hidden="true"><Glyph n="check" /></span><p>{r.title}<small>{r.sub}</small></p>
            {r.undo ? <Interactive as="span" role="button" className="nv-cc-undo" onClick={r.undo} haptic="tick" focusStyle={NO_RING}>Undo</Interactive> : <GlassButton glyph="x" size={34} label="Close" onClick={r.close} />}</div>
          {r.chef && <div className="nv-cc-in"><Says who="chef">{r.chef}</Says></div>}
        </section>
      )}
      <section ref={cardRef} className="nv-sum-card nv-sum-rise nv-cc" data-gr="focus" style={{ '--i': i, '--nv-sum-tint': 'var(--nv-m-chest)', '--nv-g2': 'var(--nv-m-shoulders)' }} aria-label="Chef and Coach">
        {t.decide ? <Decide x={t.decide} onOpen={() => setOpen(true)} /> : (
          <>
            <Head meta="The week" onOpen={() => setOpen(true)} />
            <p className="nv-cc-serif">{t.says.head}</p>
            {t.says.coach && <Says who="coach">{t.says.coach}</Says>}
            {t.says.chef && <Says who="chef">{t.says.chef}</Says>}
          </>
        )}
      </section>
      {open && <PlanSheet s={t.sheet} originEl={cardRef.current} onClose={() => setOpen(false)} />}
    </>
  );
}

// ------------------------------------------------- a turn on Coach's page --
// Frame 10: his question on the right, who answered and how long it took, the
// answer set to be read, and a meal change he can say yes to right under it.
export function CoachPageTurn({ m, children }) {
  if (m.who === 'you') return <div className="nv-cc-q">{m.text}</div>;
  return (
    <div className="nv-cc-turn">
      {!m.typing && m.page.by && <div className="nv-cc-who"><Duo />{m.page.by}</div>}
      <div className="nv-cc-a">{children}</div>
      {m.page.meals.map((c) => (
        <div key={c.id} className="nv-cc-chg nv-cc-in">
          <div className="nv-cc-sw"><span className="k" style={{ '--s': c.hue }} aria-hidden="true">{c.letter}</span><p>{c.title}<small>{c.sub}</small></p></div>
          <div className="nv-cc-yn"><Interactive as="span" role="button" className="nv-cc-main yes" onClick={c.yes} haptic="commit" focusStyle={NO_RING}><Glyph n="check" />Yes</Interactive><GlassButton glyph="x" size={44} label="No, keep it as it is" onClick={c.no} /></div>
        </div>
      ))}
    </div>
  );
}

// --------------------------------------------------------- the finish line --
// The scale as a road: every weigh-in a dot, the green stretch his own range,
// its edges soft because the body fat under it was read by eye.
function Road({ r }) {
  const ends = [r.far?.kg, r.span?.[0], r.near.kg].filter((x) => x != null);
  const top = Math.max(r.start.kg, r.now, ...r.dots.map((d) => d.kg)), low = Math.min(...ends, r.now) - 0.3;
  const X = (kg) => 9 + ((top - kg) / Math.max(0.5, top - low)) * 340;
  const n = X(r.now), a = X(r.near.kg), b = r.far ? X(r.far.kg) : null;
  const soft = r.span ? Math.max(8, (X(r.span[0]) - X(r.span[1])) / 2) : 10;
  const z0 = a - soft, z1 = Math.min(356, (b ?? a) + soft);
  const pc = (x) => `${Math.round(((x - z0) / (z1 - z0)) * 100)}%`;
  const start = n > 128 ? r.start.label : n > 66 ? String(r.start.kg) : null;
  return (
    <svg className="nv-cc-road" viewBox="0 0 358 74" role="img" aria-label={`From ${r.start.label}, now ${r.now} kg. Your range is ${r.near.kg} kg at ${r.near.pct}%${r.far ? ` to ${r.far.kg} kg at ${r.far.pct}%` : ''}`}>
      <defs><linearGradient id="nvccz" x1="0" x2="1"><stop offset="0" stopColor="var(--nv-good)" stopOpacity="0" /><stop offset={pc(a)} stopColor="var(--nv-good)" stopOpacity=".6" /><stop offset={pc(b ?? a)} stopColor="var(--nv-good)" stopOpacity=".6" /><stop offset="1" stopColor="var(--nv-good)" stopOpacity="0" /></linearGradient></defs>
      <rect x="2" y="31" width="354" height="12" rx="6" fill="var(--nv-sum-track)" />
      <rect x={z0} y="31" width={z1 - z0} height="12" fill="url(#nvccz)" className="zone" />
      <g className="went"><rect x="2" y="31" width={Math.max(6, n - 2)} height="12" rx="6" fill="var(--nv-cy)" />{r.dots.filter((d) => Math.abs(X(d.kg) - n) > 11).map((d) => <circle key={d.on} cx={X(d.kg)} cy="37" r="2.6" fill="var(--nv-bg1)" />)}</g>
      <circle className="me" cx={n} cy="37" r="9" fill="var(--nv-bg1)" stroke="var(--nv-cy)" strokeWidth="4" />
      {[a, b].filter((x) => x != null).map((x) => <path key={x} d={`M${x} 26v22`} stroke="var(--nv-good)" strokeWidth="3" strokeLinecap="round" />)}
      <text className="big" x={n} y="18" textAnchor="middle">{r.now}</text><text x={n} y="66" textAnchor="middle">now</text>
      <text className="big gd" x={a} y="18" textAnchor="middle">{r.near.kg}</text><text x={a} y="66" textAnchor="middle">{r.near.pct}%</text>
      {b != null && <><text className="big gd" x={b} y="18" textAnchor="middle">{r.far.kg}</text><text x={b} y="66" textAnchor="middle">{r.far.pct}%</text></>}
      {start && <text x="3" y="66">{start}</text>}
    </svg>
  );
}

const STYLE_GLYPH = { cook: 'pot', unknown: 'pot', fresh: 'fork', buy: 'cart' };

function Week({ s }) {
  const top = s.target ? 40 + 132 * (1 - Math.min(1, s.target / s.scale)) : null;
  return (
    <div className="nv-cc-wk" role="img" aria-label={s.week.map((d) => `${d.short}: ${d.session?.name || 'rest'}, ${fmt(d.total)} kilocalories planned`).join('. ')}>
      {s.week.map((d, k) => (
        <div key={d.date} className={`d${d.today ? ' now' : ''}`} style={{ '--k': k }}>
          <span className={`s${d.session ? d.state === 'done' ? ' dn' : '' : ' rest'}`} style={d.hue ? { '--h': d.hue } : undefined}>{d.word}</span>
          <span className="b">{d.segments.map((x) => <u key={x.slot} className={x.est ? 'est' : ''} style={{ '--s': x.hue, height: `${(x.kcal / s.scale) * 100}%` }} />)}</span>
          <small>{d.short}</small>
        </div>
      ))}
      {top != null && <span className="tl" data-t={fmt(s.target)} style={{ top: `${top}px` }} />}
    </div>
  );
}

function Need({ n }) {
  return (
    <div className="nv-cc-li">
      <span className="k" style={{ '--s': n.hue }} aria-hidden="true"><Glyph n={STYLE_GLYPH[n.style] || 'pot'} /></span>
      <Interactive as="span" className="p" onClick={n.open} haptic="tick" focusStyle={NO_RING} aria-label={`${n.name}, ${n.need} needed, ${n.sub}. Open the recipe`}>{n.title} ×{n.need}<small className={n.ask ? 'hint' : ''}>{n.sub}</small></Interactive>
      {n.ask && <span className="acts"><Interactive as="span" role="button" className="nv-cc-pill" onClick={n.busy ? undefined : n.frozen} haptic="tick" focusStyle={NO_RING} aria-label={`The ${n.ask.count} are in the freezer`}>Frozen</Interactive><Interactive as="span" role="button" className="nv-cc-pill" onClick={n.busy ? undefined : n.gone} haptic="tick" focusStyle={NO_RING} aria-label="None are left">Gone</Interactive></span>}
    </div>
  );
}

export function PlanSheet({ s, originEl, onClose }) {
  const [view, setView] = useState('plan'); // plan | talk | look
  const f = s.finish;
  const back = () => setView('plan');
  const title = view === 'talk' ? 'What they told each other' : view === 'look' ? 'Look again' : 'The plan';
  return (
    <GlassSheet label={title} title={title} tall onBack={view === 'plan' ? null : back} originEl={originEl} onClose={onClose}>
      {view === 'plan' && (
        <div className="nv-cc-sheet">
          {f && <><p className="nv-cc-serif big">{f.head}</p>
            {f.road && <Road r={f.road} />}
            {f.cap && <div className="nv-cc-capr"><p className="nv-cc-cap">{f.cap}</p>{f.look && s.look && <Interactive as="span" role="button" className="nv-cc-pill" onClick={() => setView('look')} haptic="tick" focusStyle={NO_RING}>{f.look}</Interactive>}</div>}</>}
          <div className="nv-cc-sec" style={{ marginTop: 10 }}>This week</div>
          <Week s={s} />
          {s.needs.length > 0 && <><div className="nv-cc-sec" style={{ marginTop: 8 }}>What it needs</div>
            <div className="nv-cc-box">
              {s.needs.map((n) => <Need key={n.recipeId} n={n} />)}
              {s.cook && <div className="nv-cc-li one"><Interactive as="span" role="button" className="nv-cc-pill wide" onClick={() => { onClose(); s.cook(); }} haptic="commit" focusStyle={NO_RING}><Glyph n="pot" />Cook what it needs</Interactive></div>}
              {s.shop && <div className="nv-cc-li one"><Interactive as="span" role="button" className="nv-cc-pill wide" onClick={() => { s.shop(); onClose(); }} haptic="commit" focusStyle={NO_RING}><Glyph n="cart" />{s.shopping ? 'On the list' : 'Put it all on the list'}</Interactive></div>}
            </div></>}
          {s.failed.length > 0 && <p className="nv-cc-cap">Could not read {s.failed.join(', ')}, so this may be missing something.</p>}
          <Interactive as="div" className="nv-cc-hd link" onClick={() => setView('talk')} haptic="tick" focusStyle={NO_RING}><Duo /><b>What they told each other</b><span className="nv-cc-go">{s.talk.length || ''}<Glyph n="right" /></span></Interactive>
        </div>
      )}
      {view === 'talk' && (
        <div className="nv-cc-sheet nv-cc-in">
          <div className="nv-cc-talk">
            {s.talk.flatMap((x) => [
              <div key={`${x.id}a`} className={`tw ${x.from}`}><span className="f"><Glyph n={x.from === 'chef' ? 'pot' : 'bell'} /></span><p><b>{x.from === 'chef' ? 'Chef' : 'Coach'}<span>{x.when}</span></b>{x.said}</p></div>,
              <div key={`${x.id}b`} className={`tw ${x.by}`}><span className="f"><Glyph n={x.by === 'chef' ? 'pot' : 'bell'} /></span><p><b>{x.by === 'chef' ? 'Chef' : 'Coach'}</b>{x.answer}</p></div>,
            ])}
          </div>
          <p className="nv-cc-cap">{s.talk.length ? 'Written only when something really changed, from your own records. Nothing here is made up to look busy.' : 'Nothing yet. They speak when you finish a session, step on the scale, move a day or change a meal.'}</p>
        </div>
      )}
      {view === 'look' && s.look && <Suspense fallback={<div className="nv-cc-sheet"><div className="nv-fs-sk" aria-hidden="true"><span><i /><i /></span><b /></div></div>}><LookAgain look={s.look} onDone={back} /></Suspense>}
    </GlassSheet>
  );
}
