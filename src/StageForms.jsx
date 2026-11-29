import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CountUp } from './CountUp.jsx';
import { NumberRoll } from './NumberRoll.jsx';
import { MediaImg } from './MediaImg.jsx';

// THE STAGE'S PANEL FORMS (mockup 114, round two). Drawn only on the Mac
// stage, from the view model src/stageFormFacts.js builds out of each card's
// own data; a card without the data for a form never reaches here (the plain
// StageCard draws it). Numbers count up as they arrive, rings close, bars
// rise and lines draw, all from CSS on the slot's arrival (novaMac.css), so
// nothing animates on a timer and reduced motion simply shows the end state.

const decimals = (s) => (String(s).split('.')[1] || '').length;
// `still`: the figure as it stands, no arrival count (the phone's small
// copies and its See-all grid show the panel finished, as mockup 114 does)
// A FIGURE THAT CHANGES IN PLACE ROLLS (mockup 126's follow-up: "figure
// rolls 640 ms --nv-spring-snappy"): once the panel's value changes, the
// odometer takes over from the figure that was on screen
const numOf = (v) => Number(String(v).replace(/,/g, ''));
const Num = ({ value, still = false }) => {
  const n = numOf(value);
  const prev = useRef(n);
  const [from, setFrom] = useState(null);
  useLayoutEffect(() => {
    if (from == null && Number.isFinite(prev.current) && Number.isFinite(n) && prev.current !== n) setFrom(prev.current);
    prev.current = n;
  }, [n]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!Number.isFinite(n)) return <>{value}</>;
  const d = decimals(value);
  const fmt = (x) => x.toLocaleString('en-AU', { minimumFractionDigits: d, maximumFractionDigits: d });
  if (from != null) return <NumberRoll value={n} from={from} format={fmt} />;
  if (still) return <>{fmt(n)}</>;
  return <CountUp value={n} fromZero format={fmt} />;
};

// WORDS THAT CHANGE IN PLACE blur out and back (mockup 126's follow-up:
// 150 ms out to 2 px of blur, the new words in over 220 ms on --nv-ease;
// reduced motion dips to .2 and back in 100 ms each, no blur). The first
// paint shows the words still; only a change moves.
const EASE = 'cubic-bezier(.32, .72, 0, 1)';
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
export function Swap({ text, className = '' }) {
  const [shown, setShown] = useState(text);
  const ref = useRef(null);
  const out = useRef(null);
  const entering = useRef(false);
  useEffect(() => {
    if (text === shown && !out.current) return;
    const el = ref.current;
    if (!el || typeof el.animate !== 'function') { setShown(text); return; }
    const rm = reduced();
    out.current?.cancel();
    const a = el.animate(rm ? [{ opacity: 1 }, { opacity: 0.2 }] : [{ opacity: 1, filter: 'blur(0px)' }, { opacity: 0, filter: 'blur(2px)' }],
      { duration: rm ? 100 : 150, easing: rm ? 'linear' : EASE, fill: 'forwards' });
    out.current = a;
    a.onfinish = () => { entering.current = true; setShown(text); };
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (!entering.current) return;
    entering.current = false;
    const el = ref.current;
    const rm = reduced();
    el?.animate?.(rm ? [{ opacity: 0.2 }, { opacity: 1 }] : [{ opacity: 0, filter: 'blur(2px)' }, { opacity: 1, filter: 'blur(0px)' }],
      { duration: rm ? 100 : 220, easing: rm ? 'linear' : EASE });
    out.current?.cancel();
    out.current = null;
  }, [shown]);
  return <span ref={ref} className={`nv-swap${className ? ` ${className}` : ''}`}>{shown}</span>;
}
const Ic = ({ d }) => <svg className="ic" viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;

export function StageForm({ f, decide = null, onDiscuss = null, records = null, onRecordAct = null, still = false }) {
  // once its values have changed in place (a follow-up, mockup 126), the
  // bars reshape on the move's own timing, not the arrival's
  const sig = f.rows ? f.rows.map((r) => r.pct).join(',') : '';
  const was = useRef(sig);
  const [re, setRe] = useState(false);
  useLayoutEffect(() => { if (!re && sig !== was.current) setRe(true); was.current = sig; }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps
  const body = formBody(f, decide, onDiscuss, records, onRecordAct, still);
  return body ? <div className="nv-mac-sform" data-form={f.form} data-re={re ? '' : undefined}>{body}</div> : null;
}

function formBody(f, decide, onDiscuss, records, onRecordAct, still) {
  switch (f.form) {
    case 'ring':
      return (
        <div className="ringrow">
          <svg className="ring" viewBox="0 0 100 100" aria-hidden="true"><circle className="tr" cx="50" cy="50" r="42" pathLength="100" /><circle className="fg" cx="50" cy="50" r="42" pathLength="100" style={{ '--v': f.pct }} /></svg>
          <div className="fig"><b><Num value={f.value} still={still} /><span className="u">of {f.of}{f.unit ? ` ${f.unit}` : ''}</span></b>{f.small && <small>{f.small}</small>}</div>
        </div>
      );
    case 'fig':
      // the figure as the bars' figure is drawn (mockup 126 .fig .num/.unit):
      // one rule for both (novaMac.css .sfig)
      return (
        <>
          <div className="sfig"><span className="num"><Num value={f.value} still={still} /></span>{f.unit && <span className="unit"><Swap text={f.unit} /></span>}</div>
          {f.small && <small className="sfsmall"><Swap text={f.small} /></small>}
          {f.spark && <svg className="trend" viewBox="0 0 280 84" preserveAspectRatio="none" aria-hidden="true"><path className="area" d={f.spark.area} /><path className="ln" pathLength="1" d={f.spark.d} /><circle cx={f.spark.end[0]} cy={f.spark.end[1]} r="4" /></svg>}
        </>
      );
    case 'bars':
      // a series over time leads with its mean (mockup 126 .fig, .bars, .tgt,
      // .leg); the claim is one smaller line under the bars
      if (f.fig != null) {
        return (
          <>
            <div className="sfig">
              <span className="num"><Num value={f.fig} still={still} /></span>
              {f.unit && <span className="unit"><Swap text={f.unit} /></span>}
              {f.goal && <span className="leg"><i /><Swap text={f.goal} /></span>}
            </div>
            <div className="sbars" style={f.target != null ? { '--t': f.target } : undefined}>
              {f.rows.map((r, i) => <i key={i} style={{ '--i': i, ...(r.hue ? { '--c': r.hue } : {}) }}><b style={{ '--s': r.pct / 100 }} /><u><Swap text={r.name} /></u></i>)}
              {f.target != null && <span className="tgt" aria-hidden="true" />}
            </div>
            {f.line && <p className="sline"><Swap text={f.line} /></p>}
          </>
        );
      }
      return (
        <>
          <div className={`bars${f.target != null ? ' tgt' : ''}`} style={f.target != null ? { '--t': `${f.target}%` } : undefined}>
            {f.rows.map((r, i) => <i key={i} className={r.low ? 'low' : undefined} style={{ '--v': `${r.pct}%`, '--i': i, ...(r.hue ? { '--c': r.hue } : {}) }} />)}
          </div>
          <div className="barl">{f.rows.map((r, i) => <span key={i}>{r.name}</span>)}</div>
          {(f.legend || f.foot) && <div className="pfoot">{f.legend || f.foot}</div>}
        </>
      );
    case 'rows':
      return <><ul className="rows">{f.items.map((it, i) => <li key={i}><i style={it.hue ? { '--c': it.hue } : undefined} />{it.name}{it.note && <span>{it.note}</span>}</li>)}</ul>{f.foot && <div className="pfoot">{f.foot}</div>}</>;
    case 'timeline':
      return <><ul className="tl">{f.items.map((it, i) => <li key={i} className={it.now ? 'now' : it.past ? 'past' : undefined}><time>{it.time}</time>{it.name}</li>)}</ul>{f.foot && <div className="pfoot">{f.foot}</div>}</>;
    case 'dots':
      return <><ul className="dots">{f.items.map((it, i) => <li key={i}>{it.name}</li>)}</ul>{f.foot && <div className="pfoot">{f.foot}</div>}</>;
    case 'agents':
      // each draft's tick and cross act on its own Inbox record; a row with no
      // record, or no way to reach the Inbox, has no buttons; a decided one
      // says what became of it, from the record itself
      return (
        <>
          <ul className="drafts">{f.items.map((it, i) => {
            const rec = it.id && records ? records.find((r) => r.id === it.id) : null;
            const st = rec?.status || null;
            return (
              <li key={it.id || i}>
                <div><small style={it.hue ? { '--c': it.hue } : undefined}>{it.who}</small>{it.name}</div>
                {it.id && onRecordAct && st === 'pending' && (
                  <>
                    <button type="button" className="dec y" aria-label={`Keep: ${it.name}`} onClick={() => onRecordAct(it.id, 'approve')}><Ic d="M5 12.5l4.5 4.5L19 7.5" /></button>
                    <button type="button" className="dec" aria-label={`Drop: ${it.name}`} onClick={() => onRecordAct(it.id, 'discard')}><Ic d="M6 6l12 12M18 6 6 18" /></button>
                  </>
                )}
                {it.id && st && st !== 'pending' && <span className={`dres${st === 'filed' ? ' y' : ''}`}>{st === 'filed' ? 'Kept' : st === 'discarded' ? 'Dropped' : st}</span>}
              </li>
            );
          })}</ul>
          {f.foot && <div className="pfoot">{f.foot}</div>}
        </>
      );
    case 'week':
      return <div className="week">{f.days.map((d, i) => <div key={i} className={d.free ? 'free' : d.on ? 'on' : undefined}>{d.d}<b>{d.note || '·'}</b></div>)}</div>;
    case 'sources':
      return <ol className="srcs">{f.items.map((it, i) => <li key={i}>{it.name}{it.note && <span>{it.note}</span>}</li>)}</ol>;
    case 'quote':
      return <div className="quote"><div className="q">“{f.text}”</div>{f.who && <div className="w">{f.who}</div>}</div>;
    case 'page':
      return (
        <>
          <div className="pg">
            {f.image && <MediaImg className="img" src={f.image} alt="" />}
            <div><div className="t">{f.name}</div>{f.line && <div className="l">{f.line}</div>}</div>
          </div>
          {f.host && <div className="host">{f.host}</div>}
        </>
      );
    case 'video':
      return (
        <div className="vid">
          <div className="box">{f.poster && <MediaImg src={f.poster} alt="" />}<b aria-hidden="true">▶</b>{f.start && <time>{f.start}</time>}</div>
          <div className="t">{f.name}</div>
          {f.host && <div className="host">{f.host}</div>}
        </div>
      );
    case 'note':
      return <div className="pbody">{f.lines.map((l, i) => <p key={i}>{l}</p>)}</div>;
    case 'proposal': {
      // the real proposal's own actions (valsNovaThread: resolveVoiceProposal);
      // none, and the panel says what became of it
      const st = decide?.status || f.status;
      return (
        <>
          {f.body && <div className="pbody">{f.body}</div>}
          {st === 'pending' && decide?.approve ? (
            <div className="sacts">
              <button type="button" className="sact y" onClick={decide.approve} aria-label={`Yes: ${f.title}`}><Ic d="M5 12.5l4.5 4.5L19 7.5" />Yes</button>
              <button type="button" className="sact" onClick={decide.dismiss} aria-label="No"><Ic d="M6 6l12 12M18 6 6 18" />No</button>
              {onDiscuss && <button type="button" className="sact q" onClick={onDiscuss}>Discuss</button>}
            </div>
          ) : (
            <div className="pres">{st === 'done' ? 'Done on your word' : st === 'dismissed' ? 'Left as it was' : st === 'undone' ? 'Taken back' : 'Waiting in your Inbox'}</div>
          )}
        </>
      );
    }
    default:
      return null;
  }
}
