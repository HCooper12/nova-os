import { useEffect, useRef, useState } from 'react';
import './program.css';
import { Interactive } from './Interactive.jsx';
import { Glyph } from './Glyph.jsx';
import { GlassButton, MenuButton, AgentAsk } from './GlassButton.jsx';
import { CountUp } from './CountUp.jsx';
import { ProgressPhotos } from './ProgressPhotos.jsx';
import { PhotoCompare } from './PhotoCompare.jsx';

// YOUR PROGRAM (mockup 145, approved 22 Dec 2026): the card on Train (frame
// 1) and the page it opens (frames 2 to 5). Both Train idioms render these
// two from one view model (src/vals/valsProgram.js), so his phone (summary)
// and the classic tabs show the same program.
//
// The page is a history level of its own (App.openProgram): the root is an
// aria-modal page marked data-edge-page, so the iOS edge swipe slides it off
// and its back control ([data-edge-close]) is what the swipe presses.
//
// Mockup 144's grammar: one filled button (Coach's "Yes to all"), grey for
// going somewhere, the + that grows a menu, Coach in coral, gold only for
// what waits on his call. Each muscle wears its own hue (--nv-m-*). Motion:
// the cards rise in turn, the big figures count up, the bars spring from the
// baseline, the rings sweep in their muscle's colour, and a ticked row is
// acted out and held. Under reduced motion all of it is a cross-fade.

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

function Tile({ glyph, hue }) {
  return <span className="nv-pg-tile" style={{ '--h': hue }} aria-hidden="true"><Glyph n={glyph} size={18} stroke={2} /></span>;
}

// ----------------------------------------------------------- frame 1 --
export function ProgramCard({ c, i = 1 }) {
  if (!c) return null;
  if (c.loading) {
    return (
      <section className="nv-sum-card nv-sum-rise nv-pg-card" style={{ '--i': i, '--nv-sum-tint': 'var(--nv-vi)', '--h': 'var(--nv-vi)' }} aria-label="Your program, loading" aria-busy="true">
        <div className="nv-pg-hd"><Tile glyph="flag" hue="var(--nv-vi)" /><b>Your program</b></div>
        <span className="nv-pg-skel w80" /><span className="nv-pg-skel w50" />
      </section>
    );
  }
  return (
    <Interactive as="section" role="link" className="nv-sum-card nv-sum-rise nv-pg-card" style={{ '--i': i, '--nv-sum-tint': 'var(--nv-vi)', '--h': 'var(--nv-vi)' }}
      onClick={c.open} haptic="tick" activeStyle={{ transform: 'scale(.985)' }} base={{ cursor: 'pointer' }}
      aria-label={c.error ? `Your program. ${c.error} Open` : `Your program: ${c.goal}. ${(c.facts || []).map((f) => `${f.n} ${f.label}`).join(', ')}.${c.note ? ` ${c.note}` : ''} Open`}>
      <div className="nv-pg-hd">
        <Tile glyph="flag" hue="var(--nv-vi)" />
        <b>Your program</b>
        <span className="nv-go" aria-hidden="true">Open<Glyph n="right" size={13} stroke={2.4} /></span>
      </div>
      {c.error ? <p className="nv-pg-cap">{c.error}</p> : (
        <>
          <p className="nv-pg-serif">{c.goal}</p>
          {c.facts?.length > 0 && (
            <div className="nv-pg-facts">
              {c.facts.map((f) => <span key={f.label}><b><CountUp value={f.n} fromZero /></b>{f.label}</span>)}
            </div>
          )}
          {c.note && <p className="nv-pg-note"><i aria-hidden="true" /><span>{c.note}</span></p>}
        </>
      )}
    </Interactive>
  );
}

// ----------------------------------------------------- the page root --
export function ProgramPage({ p, photos, compare }) {
  const rootRef = useRef(null);
  const [leaving, setLeaving] = useState(false);
  const close = () => {
    if (leaving) return;
    if (reduced() || !rootRef.current?.animate) { p.close(); return; }
    setLeaving(true);
    rootRef.current.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateX(28%)', opacity: 0 }], { duration: 240, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' })
      .finished.catch(() => {}).then(() => p.close());
  };
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !document.querySelector('.nv-gm-root')) { if (compare) compare.close(); else close(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  return (
    <>
    <div ref={rootRef} className="nv-pg" role="dialog" aria-modal="true" aria-label="Your program" data-edge-page="" data-sheet="off" style={{ zIndex: 71 }}>
      <header className="nv-pg-bar">
        <GlassButton glyph="left" label="Back to Train" size={34} onClick={close} data-edge-close="" />
        <b>Your program</b>
        {p.coach && (
          <MenuButton glyph="more" label="More for your program" size={34} items={[
            { key: 'ask', label: 'Ask Coach about it', glyph: 'talk', run: p.coach.talk },
            { key: 'routines', label: 'See your routines', glyph: 'list', run: close },
          ]} />
        )}
      </header>
      <div className="nv-pg-scroll">
        {p.loading && (
          <div className="nv-pg-v" aria-busy="true" aria-label="Reading your program">
            <span className="nv-pg-skel w80 big" /><span className="nv-pg-skel w50" />
            <div className="nv-sum-card nv-pg-c"><span className="nv-pg-skel w80" /><span className="nv-pg-skel w50" /></div>
            <div className="nv-sum-card nv-pg-c"><span className="nv-pg-skel w80" /><span className="nv-pg-skel w80" /><span className="nv-pg-skel w50" /></div>
          </div>
        )}
        {p.error && <p className="nv-pg-v nv-pg-cap">{p.error}</p>}
        {p.goal && <Body p={p} photos={photos} />}
      </div>
    </div>
    {compare && <PhotoCompare c={compare} />}
    </>
  );
}

function Body({ p, photos }) {
  let k = 0;
  const n = () => k++;
  return (
    <div className="nv-pg-v">
      {/* frame 2: the goal in his words, each goal muscle in its own colour */}
      <h2 className="nv-pg-serif big nv-sum-rise" style={{ '--i': n() }}>{p.goal.line || p.goal.absent}</h2>
      {p.goal.chips.length > 0 && (
        <div className="nv-pg-chips nv-sum-rise" style={{ '--i': n() }} aria-label="Goal muscles">
          {p.goal.chips.map((c) => <span key={c.muscle} className="nv-pg-chip" style={{ '--h': c.hue }}><i aria-hidden="true" />{c.label}</span>)}
        </div>
      )}
      {p.block ? <Block b={p.block} i={n()} /> : (
        <section className="nv-sum-card nv-pg-c nv-sum-rise" style={{ '--i': n() }}>
          <div className="nv-pg-hd"><b>The block</b></div>
          <p className="nv-pg-cap">No training block is set, so there are no weeks to count.</p>
        </section>
      )}
      <Rotation r={p.rotation} i={n()} />

      {/* frame 3: the goals he can measure */}
      <Steps s={p.steps} i={n()} />
      <Sets s={p.sets} i={n()} />
      <Protein pr={p.protein} i={n()} />
      {p.otherGoals.length > 0 && (
        <section className="nv-sum-card nv-pg-c nv-sum-rise" style={{ '--i': n() }} aria-label="Goals past their date">
          <div className="nv-pg-hd"><b>Goals past their date</b></div>
          {p.otherGoals.map((r) => <Row key={r.key} r={r} />)}
        </section>
      )}

      {/* frame 4: Coach, like a coach */}
      <Coach c={p.coach} i={n()} />
      <section className="nv-sum-card nv-pg-c nv-sum-rise" style={{ '--i': n() }} aria-label="What is working">
        <div className="nv-pg-hd"><b>What is working</b></div>
        {p.working.length ? p.working.map((w) => <div key={w.kind} className="nv-pg-row"><p><b>{w.bold}</b> {w.rest}</p></div>)
          : <p className="nv-pg-cap">No best and no goal met in the last three weeks to show yet.</p>}
      </section>
      <section className="nv-sum-card nv-pg-c nv-sum-rise" style={{ '--i': n() }} aria-label="Keep in mind this block">
        <div className="nv-pg-hd"><b>Keep in mind this block</b>{p.advice.phaseWords && <span className="nv-pg-m">{p.advice.phaseWords}</span>}</div>
        {p.advice.lines.length ? p.advice.lines.map((l) => <div key={l} className="nv-pg-row"><p>{l}</p></div>) : <p className="nv-pg-cap">{p.advice.absent}</p>}
        {p.advice.source && p.advice.lines.length > 0 && <p className="nv-pg-cap">{p.advice.source}</p>}
      </section>

      {/* frame 5: progress photos, kept with the program */}
      {photos && <ProgressPhotos ph={photos} i={n()} />}
    </div>
  );
}

// ------------------------------------------------------------ the block --
function Block({ b, i }) {
  return (
    <section className="nv-sum-card nv-pg-c nv-sum-rise" style={{ '--i': i }} aria-label={`The block: ${b.phase}. ${b.line}`}>
      <div className="nv-pg-hd"><b>The block</b><span className="nv-pg-m">{b.phase}</span></div>
      <div className="nv-pg-blk" aria-hidden="true">
        {b.weeks.map((w, k) => (
          <span key={w.n} className="nv-pg-blkseg" style={{ '--k': k }}>
            {k > 0 && <span className="l" />}
            <span className={`w ${w.state}`}>{w.n}</span>
          </span>
        ))}
        {b.over && <span className="nv-pg-blkseg over" style={{ '--k': b.weeks.length }}><span className="l o" /><span className="w o">{b.over.week}</span></span>}
      </div>
      {b.warn ? <p className="nv-pg-note"><i aria-hidden="true" /><span>{b.line}</span></p> : <p className="nv-pg-cap">{b.line}</p>}
      <AgentAsk who="coach" text={b.ask.text} onClick={b.ask.run} className="nv-pg-askc" />
    </section>
  );
}

// --------------------------------------------------------- the rotation --
// One numbered path. A row opens its routine; the number is a handle that
// drags to reorder (pointer, 1:1) or moves with the arrow keys.
function Rotation({ r, i }) {
  const [order, setOrder] = useState(r.ids);
  const [drag, setDrag] = useState(null); // { id, from, to, dy }
  const listRef = useRef(null);
  const geo = useRef(null);
  const key = r.ids.join('|');
  useEffect(() => { setOrder(r.ids); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = order.map((id) => r.rows.find((x) => x.id === id)).filter(Boolean);
  const commit = (ids) => { setOrder(ids); r.reorder(ids); };
  const move = (from, to) => { const n = [...order]; const [x] = n.splice(from, 1); n.splice(to, 0, x); return n; };
  const down = (e, id) => {
    e.stopPropagation();
    const els = [...listRef.current.querySelectorAll('[data-rot]')];
    geo.current = { y0: e.clientY, tops: els.map((el) => el.offsetTop), h: els[0]?.offsetHeight || 46 };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const from = order.indexOf(id);
    setDrag({ id, from, to: from, dy: 0 });
  };
  const moveP = (e) => {
    if (!drag || !geo.current) return;
    const dy = e.clientY - geo.current.y0;
    const at = geo.current.tops[drag.from] + dy + geo.current.h / 2;
    let to = geo.current.tops.findIndex((t) => at < t + geo.current.h);
    if (to < 0) to = order.length - 1;
    setDrag({ ...drag, dy, to });
  };
  const up = () => {
    if (!drag) return;
    const d = drag; setDrag(null);
    if (d.to !== d.from) commit(move(d.from, d.to));
  };
  const keyMove = (e, idx) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault(); e.stopPropagation();
    const to = idx + (e.key === 'ArrowUp' ? -1 : 1);
    if (to < 0 || to >= order.length) return;
    commit(move(idx, to));
    requestAnimationFrame(() => listRef.current?.querySelectorAll('[data-rot] .n')[to]?.focus());
  };
  const shift = (k) => {
    if (!drag || k === drag.from) return 0;
    const h = geo.current?.h || 46;
    if (drag.from < drag.to && k > drag.from && k <= drag.to) return -h;
    if (drag.from > drag.to && k < drag.from && k >= drag.to) return h;
    return 0;
  };
  return (
    <section className="nv-sum-card nv-pg-c nv-sum-rise" style={{ '--i': i }} aria-label={`The rotation, ${r.count} sessions`}>
      <div className="nv-pg-hd"><b>The rotation</b><span className="nv-pg-m">{r.count} session{r.count === 1 ? '' : 's'}</span>
        <GlassButton glyph="plus" label="Add a session" size={30} onClick={r.add} /></div>
      {rows.length ? (
        <ol ref={listRef} className="nv-pg-rot" aria-label="Sessions in order">
          {rows.map((x, k) => (
            <li key={x.id} data-rot="" className={drag?.id === x.id ? 'drag' : undefined} style={{ '--h': x.hue, '--k': k, transform: drag ? `translateY(${drag.id === x.id ? drag.dy : shift(k)}px)` : undefined }}>
              <button type="button" className="n" aria-label={`Move ${x.name}, number ${x.n}. Drag, or use the arrow keys`}
                onPointerDown={(e) => down(e, x.id)} onPointerMove={moveP} onPointerUp={up} onPointerCancel={up}
                onClick={(e) => e.stopPropagation()} onKeyDown={(e) => keyMove(e, k)}>{k + 1}</button>
              <Interactive as="div" className="nv-pg-rotb" onClick={x.open} aria-label={`${x.aria}. Open`} haptic="tick" activeStyle={{ opacity: 0.7 }} base={{ cursor: 'pointer' }}>
                <b>{x.name}</b><small>{x.liftsLine}</small>
              </Interactive>
              {x.day ? <span className="d">{x.day}</span>
                : x.give ? <Interactive as="button" type="button" className="nv-pg-pill" style={{ '--h': x.hue }} onClick={x.give} haptic="tick" activeStyle={{ transform: 'scale(.96)' }} aria-label={`Give ${x.name} a day`}>Give it a day</Interactive>
                  : <span className="d dim">No day</span>}
            </li>
          ))}
        </ol>
      ) : <p className="nv-pg-cap">No routine is in your rotation yet.</p>}
      <p className="nv-pg-cap">{r.caption}</p>
    </section>
  );
}

// ---------------------------------------------------- a tick or a cross --
function Row({ r }) {
  const st = r.state;
  return (
    <div className={`nv-pg-row yn${st ? ` ${st}` : ''}`} aria-live="polite">
      <p><b>{r.bold}</b> {r.rest}</p>
      <span className="nv-pg-yn">
        {st === 'yes' || st === 'busy-yes' ? <span className="nv-pg-done y" role="img" aria-label={st === 'yes' ? 'Done' : 'Filing'}><Glyph n="check" size={15} stroke={2.6} /></span>
          : st === 'no' || st === 'busy-no' ? <span className="nv-pg-done n" role="img" aria-label={st === 'no' ? 'Set aside' : 'Setting aside'}><Glyph n="x" size={14} stroke={2.4} /></span>
            : (
              <>
                {r.hasChange && <GlassButton glyph="check" label={r.label || 'Yes'} size={30} className="y" onClick={r.yes} haptic="commit" />}
                {r.ask && <GlassButton glyph="talk" label="Answer Coach" size={30} className="t" onClick={r.ask} haptic="tick" />}
                <GlassButton glyph="x" label={r.declineLabel || 'Not this'} size={30} className="n" onClick={r.no} />
              </>
            )}
      </span>
    </div>
  );
}

// ------------------------------------------------------------- frame 3 --
function Bars({ bars, label }) {
  const line = bars[0]?.line ?? 0.6;
  return (
    <div className="nv-pg-bars" role="img" aria-label={`${label}: ${bars.map((b) => b.aria).join('; ')}`} style={{ '--line': line }}>
      {bars.map((b, k) => (
        <div key={b.key}>
          <u className={b.state} style={{ '--k': k, height: b.h == null ? (b.state === 'today' ? 3 : 14) : `${Math.round(b.h * 56)}px` }} />
          <s aria-hidden="true">{b.day}</s>
        </div>
      ))}
    </div>
  );
}

function Steps({ s, i }) {
  return (
    <section className="nv-sum-card nv-pg-c nv-sum-rise" style={{ '--i': i, '--nv-sum-tint': 'var(--nv-good)' }} aria-label="Steps">
      <div className="nv-pg-hd"><b>Steps</b>{s.meta && <span className="nv-pg-m">{s.meta}</span>}</div>
      {s.big && <div className="nv-pg-big"><CountUp value={s.big.value} fromZero /><small>{s.big.of}</small></div>}
      {s.absent && <p className="nv-pg-cap">{s.absent}</p>}
      {s.bars && <Bars bars={s.bars} label="Steps, the last seven days" />}
      {s.rows?.map((r) => <Row key={r.key} r={r} />)}
    </section>
  );
}

function Ring({ g, k }) {
  const C = 2 * Math.PI * 26;
  return (
    <div className="nv-pg-rg" style={{ '--h': g.hue, '--k': k }} role="img" aria-label={`${g.muscle}: ${g.sets} sets of ${g.range[0]} to ${g.range[1]} this week`}>
      <svg viewBox="0 0 62 62" aria-hidden="true">
        <circle cx="31" cy="31" r="26" className="t" />
        {g.sets > 0 && <circle cx="31" cy="31" r="26" className="a" style={{ strokeDasharray: `${C}px`, '--off': `${(C * (1 - g.frac)).toFixed(2)}px`, '--full': `${C.toFixed(2)}px` }} transform="rotate(-90 31 31)" />}
        <text x="31" y="37">{g.sets}</text>
      </svg>
      <span>{g.muscle.charAt(0) + g.muscle.slice(1).toLowerCase()}</span>
      <em>of {g.range[0]} to {g.range[1]}</em>
    </div>
  );
}

function Sets({ s, i }) {
  return (
    <section className="nv-sum-card nv-pg-c nv-sum-rise" style={{ '--i': i }} aria-label="Sets on your goal muscles this week">
      <div className="nv-pg-hd"><b>Sets on your goal muscles</b><span className="nv-pg-m">this week</span></div>
      {s.rings.length ? <div className="nv-pg-rings">{s.rings.map((g, k) => <Ring key={g.muscle} g={g} k={k} />)}</div> : <p className="nv-pg-cap">{s.absent}</p>}
      {s.caption && <p className="nv-pg-cap">{s.caption}</p>}
    </section>
  );
}

function Protein({ pr, i }) {
  return (
    <section className="nv-sum-card nv-pg-c nv-sum-rise" style={{ '--i': i }} aria-label="Protein">
      <div className="nv-pg-hd"><b>Protein</b>{pr.meta && <span className="nv-pg-m">{pr.meta}</span>}</div>
      {pr.absent && <p className="nv-pg-cap">{pr.absent}</p>}
      {pr.gap && <p className="nv-pg-cap">{pr.gap}</p>}
      {pr.big && <div className="nv-pg-big"><CountUp value={pr.big.value} fromZero /><small>{pr.big.of}</small></div>}
      {pr.bars && <Bars bars={pr.bars} label="Protein, the last seven days" />}
    </section>
  );
}

// ------------------------------------------------------------- frame 4 --
function Coach({ c, i }) {
  return (
    <section className="nv-sum-card nv-pg-c nv-sum-rise" style={{ '--i': i, '--nv-sum-tint': c.hue, '--h': c.hue }} aria-label="Coach on this program">
      <div className="nv-pg-hd"><Tile glyph="talk" hue={c.hue} /><b>Coach on this program</b><span className="nv-pg-m">today</span></div>
      <p className="nv-pg-serif s">{c.serif}</p>
      {c.rows.map((r) => <Row key={r.key} r={r} />)}
      <div className="nv-pg-cfoot">
        {c.yesAll && (
          <Interactive as="button" type="button" className="nv-pg-pill big" style={{ '--h': c.hue }} onClick={c.yesAll.run} haptic="commit" activeStyle={{ transform: 'scale(.96)' }}>
            Yes to all {c.yesAll.n}
          </Interactive>
        )}
        <AgentAsk who="coach" text="Talk it through" label="Talk it through with Coach" onClick={c.talk} />
      </div>
    </section>
  );
}
