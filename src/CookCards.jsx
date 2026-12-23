import { useEffect, useState } from 'react';
import { Interactive } from './Interactive.jsx';
import { GlassButton } from './GlassButton.jsx';
import { Glyph } from './Glyph.jsx';
import { CookStrip } from './CookStrip.jsx';
import { Tubs } from './Tubs.jsx';
import { cookView } from './cookSession.js';
import './chefCoach.css';
import './cook.css';

// WHAT COOKING LEAVES ON FUEL (mockup 148 frames 4 and D): one card, one Undo. And
// while something is still on, the way back to it, with what is ticking.
const NO_RING = {};
const Undo = ({ onClick }) => (onClick ? <Interactive as="span" role="button" className="nv-cc-undo" onClick={onClick} haptic="tick" focusStyle={NO_RING}>Undo</Interactive> : null);

function Resume({ r }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(t); }, []);
  const v = cookView(r.session, now);
  const say = v.turn ? v.turn.say : v.wait ? `${v.wait.row.say} in ${v.wait.mins} min` : 'All done';
  return (
    <Interactive as="section" className="nv-sum-card nv-sum-rise nv-cc" style={{ '--i': 1, '--nv-sum-tint': 'var(--nv-m-shoulders)' }} onClick={r.open} haptic="tick" focusStyle={NO_RING} aria-label={`${r.title}. ${say}. Carry on`}>
      <div className="nv-cc-hd"><span className="nv-ck-ico"><Glyph n="pot" size={17} /></span><b>{r.title}</b><span className="nv-cc-go">Carry on<Glyph n="right" /></span></div>
      <CookStrip rows={r.session.rows} dishes={r.session.recipes} mins={r.session.plan.mins} place={v.place} />
      <p className="nv-cc-cap"><b>{say}</b>{v.on[0] ? ` · ${v.on[0].short} ${v.on[0].left} min` : ''}{v.off[0] ? ` · ${v.off[0].text}` : ''}</p>
    </Interactive>
  );
}

function PotCard({ p }) {
  return (
    <section className="nv-sum-card nv-cc nv-cc-in" style={{ '--nv-sum-tint': 'var(--nv-m-shoulders)' }} role="status" aria-label="What you cooked">
      <div className="nv-cc-rcp"><span className="ok" aria-hidden="true"><Glyph n="check" /></span><p>{p.title}<small>{p.sub}</small></p><Undo onClick={p.undo} /></div>
      {p.meals > 0 && p.stock && <Tubs n={p.meals} fridge={p.stock.fridge} freezer={p.stock.freezer} label={`${p.stock.fridge} for the fridge, ${p.stock.freezer} to freeze`} />}
      {p.stock && (
        <div className="nv-ck-two">
          <div><b style={{ color: 'var(--nv-m-shoulders)' }}>{p.stock.fridge}<small>in the fridge</small></b><span>{p.days}</span></div>
          {p.stock.freezer > 0 && <div><b style={{ color: 'var(--nv-ck-ice)' }}>{p.stock.freezer}<small>to freeze</small></b><span>good for up to three months</span></div>}
        </div>
      )}
      {p.stock?.freezer > 0 && <p className="nv-cc-cap">Cooked food is best inside two days, so the rest goes in the freezer.</p>}
      {p.check && <p className="nv-cc-cap"><b>{p.check}</b></p>}
      {p.coach && <div className="nv-cc-says coach"><Glyph n="bell" /><span><b>Coach</b> {p.coach}</span></div>}
      {p.portion && <Interactive as="span" role="button" className="nv-cc-pill wide" onClick={p.portion} haptic="tick" focusStyle={NO_RING}><Glyph n="scale" />Weigh a portion</Interactive>}
    </section>
  );
}

function Cooked({ c }) {
  const [edit, setEdit] = useState(null);
  return (
    <section className="nv-sum-card nv-cc nv-cc-in" style={{ '--nv-sum-tint': 'var(--nv-m-shoulders)' }} role="status" aria-label="What you cooked">
      <div className="nv-cc-rcp"><span className="ok" aria-hidden="true"><Glyph n="check" /></span><p>{c.title}<small>{c.sub}</small></p><Undo onClick={c.undo} /></div>
      <div>
        {c.rows.map((r) => (
          <div key={r.id} className="nv-cc-li" style={{ minHeight: 62 }}>
            <span className="nv-ck-let" style={{ '--s': `rgb(${r.hue})` }} aria-hidden="true">{r.letter}</span>
            <span className="p">{r.title}<small style={r.warn ? { color: 'var(--nv-warn)' } : undefined}>{r.sub}</small></span>
            {r.right ? <span className="nv-cc-cap">{r.right}</span> : r.count ? (edit === r.id
              ? <span className="nv-ck-mini nv-cc-in"><GlassButton glyph="minus" size={36} label="One fewer" onClick={() => r.count.set(Math.max(1, r.count.n - 1))} /><b>{r.count.n}</b><GlassButton glyph="plus" size={36} label="One more" onClick={() => r.count.set(r.count.n + 1)} /></span>
              : <Interactive as="span" role="button" className="nv-cc-pill" onClick={() => setEdit(r.id)} haptic="tick" focusStyle={NO_RING} aria-label={`${r.count.n} ${r.count.word}. Change it`}>{r.count.n} {r.count.word}</Interactive>) : <span />}
          </div>
        ))}
      </div>
      {c.chef && <div className="nv-cc-says chef"><Glyph n="pot" /><span><b>Chef</b> {c.chef}</span></div>}
    </section>
  );
}

let onPage = 0;
export function CookCards({ c }) {
  const leave = c.leave;
  // by his next visit the receipts have been read: gone once the page really is, and
  // not when a card only makes way for a moment (an Undo the Mac refuses puts it back)
  useEffect(() => { onPage += 1; return () => { onPage -= 1; setTimeout(() => { if (!onPage) leave?.(); }, 1500); }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <>{c.resume && <Resume r={c.resume} />}{c.cooked && <Cooked c={c.cooked} />}{c.pot && <PotCard key={c.pot.id} p={c.pot} />}</>;
}
