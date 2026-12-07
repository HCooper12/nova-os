import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { edgeDragInProgress } from '../edgeBack.js';
import { STEPS, HOLDS, ORDER, STRANDS, lookBackModel, workModel, goneLine } from './growthModel.js';
import { SP, LEAVE, calm, f1, springNum } from './motion.js';
import { Layer, usePresence } from './useGrowth.js';
import { Blk, Chev, Tick, Cross, Mic, LR } from './LeaderBits.jsx';

// THE LEADER'S OWN PAGES (mockup 124): how he works (phone 0), the look back
// (phone 4) and what he knows about work (phone 5). Each is a page of its
// own over Home and a history level of its own, so Back and the edge swipe
// close it (data-edge-page, its back control is the [data-edge-close]).

/* -------------------------------- the page -------------------------------- */

export function Page({ open, label, z = 73, mob, wide, onBack, children, scrRef }) {
  const { mounted, closing, gone } = usePresence(open);
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!mounted || closing || !el) return;
    if (calm()) { el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: 'linear' }); return; }
    el.animate([{ transform: 'translateX(100%)' }, { transform: 'none' }], SP.sheet);
  }, [mounted]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const el = ref.current;
    if (!closing) return;
    if (!el || edgeDragInProgress()) { gone(); return; }
    const an = calm()
      ? el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, easing: 'linear', fill: 'forwards' })
      : el.animate([{ transform: 'none' }, { transform: 'translateX(100%)' }], { ...LEAVE, fill: 'forwards' });
    an.onfinish = gone;
  }, [closing]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!mounted) return null;
  return (
    <Layer>
      <div ref={ref} className={`nvlead layer${mob ? ' mob' : ''}${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-label={label}
        data-edge-page="" style={{ zIndex: z, pointerEvents: closing ? 'none' : undefined }}>
        <button className="back" type="button" data-edge-close="" onClick={onBack}><Chev />Leader</button>
        <div className="scr" ref={scrRef}>{children}</div>
      </div>
    </Layer>
  );
}

/* ------------------------------- the guide -------------------------------- */

// phone 0: how the Leader works. The five steps are one path: the line
// joining them draws once, when they come into view.
export function GuideBody({ onStart, starting, err }) {
  const listRef = useRef(null);
  const railRef = useRef(null);
  useLayoutEffect(() => {
    const ol = listRef.current, rail = railRef.current;
    if (!ol || !rail) return undefined;
    const lay = () => {
      const lis = ol.children;
      if (!lis.length) return;
      const a = lis[0].offsetTop, b = lis[lis.length - 1].offsetTop;
      rail.style.top = `${a + 14}px`; rail.style.height = `${Math.max(0, b - a)}px`;
    };
    lay();
    document.fonts?.ready.then(lay).catch(() => {});
    const on = () => requestAnimationFrame(lay);
    window.addEventListener('resize', on);
    if (!calm()) rail.style.transform = 'scaleY(0)';
    let io = null;
    if (!calm() && typeof IntersectionObserver === 'function') {
      io = new IntersectionObserver((es) => {
        if (!es[0].isIntersecting) return;
        io.disconnect(); io = null;
        rail.style.transform = '';
        rail.animate([{ transform: 'scaleY(0)' }, { transform: 'scaleY(1)' }], SP.draw);
      }, { threshold: 0.4 });
      io.observe(ol);
    } else rail.style.transform = '';
    return () => { window.removeEventListener('resize', on); io?.disconnect(); };
  }, []);
  return (
    <>
      <div className="cap ink small"><span className="strand">How the Leader works</span><h3 className="hl disp">He helps you grow as a leader, one skill at a time.</h3></div>
      <div className="bd">
        <div>
          <span className="lab">How you use it</span>
          <div className="stepw">
            <i className="rail" aria-hidden="true" ref={railRef} />
            <ol className="steps" ref={listRef}>
              {STEPS.map(([t, h], i) => <li key={t}><span className="n">{i + 1}</span><span><b>{t}</b><small>{h}</small></span></li>)}
            </ol>
          </div>
        </div>
        <div>
          <span className="lab">To get the most from it</span>
          <ul className="tips">
            <li><b>About a minute a day.</b> Read the line, use it once, tap how it went.</li>
            <li><b>Be honest.</b> A Fell flat teaches him as much as a Landed.</li>
            <li><b>Once a month, ask one person one question.</b> What they say goes in your look back.</li>
          </ul>
        </div>
        <div>
          <span className="lab">The four parts of leading</span>
          <ul className="parts">{ORDER.map((s) => <li key={s}><Blk s={s} /><span><b>{STRANDS[s]}</b><small>{HOLDS[s]}</small></span></li>)}</ul>
        </div>
        <div className="guidego">
          {onStart && <button className="btn pri" type="button" disabled={starting} onClick={onStart}>Start with my first focus</button>}
          {err && <p className="err" role="alert">{err}</p>}
          <p className="foot">Find this again under How this works, at the foot of Home.</p>
        </div>
      </div>
    </>
  );
}

/* ------------------------------ the look back ----------------------------- */

// a line he can say or type, opened from a quiet row (the mockup's .tell)
function TellRow({ text, onSave, busy }) {
  const [open, setOpen] = useState(false);
  const [v, setV] = useState('');
  const box = useRef(null);
  useEffect(() => { if (open) box.current?.focus({ preventScroll: true }); }, [open]);
  if (!open) return <button type="button" className="tell" style={{ appearance: 'none', border: 0, width: '100%', cursor: 'pointer', textAlign: 'left' }} onClick={() => setOpen(true)}><Mic />{text}</button>;
  return (
    <div className="tell" style={{ flexWrap: 'wrap' }}>
      <Mic />
      <textarea ref={box} rows={1} value={v} placeholder={text} aria-label={text} onChange={(e) => setV(e.target.value)} />
      {v.trim() && <button className="tlink" type="button" disabled={busy} style={{ padding: 0 }} onClick={() => onSave(v.trim())}>Tell him</button>}
    </div>
  );
}

function See({ k, text, basis, verdict, onVerdict, onTell, busy }) {
  return (
    <div className={`see${verdict === 'y' ? ' kept' : ''}`}>
      {k && <span className="k">{k}</span>}
      <p>{text}<span className="basis">{basis}</span></p>
      <span className="tc">
        <button className="tk" type="button" aria-label="That is right" aria-pressed={verdict === 'y'} disabled={busy} onClick={() => onVerdict(verdict === 'y' ? null : 'y')}><Tick /></button>
        <button className="tk" type="button" aria-label="That is wrong" aria-pressed={verdict === 'n'} disabled={busy} onClick={() => onVerdict(verdict === 'n' ? null : 'n')}><Cross /></button>
      </span>
      {verdict === 'n' && <TellRow text="Tell the Leader what is wrong with it." busy={busy} onSave={onTell} />}
    </div>
  );
}

const WMIN = 0.04, WMAX = 0.96;
// E: the wipe follows the finger 1:1, rubber-banded past the ends
function Wipe({ strand, then, now, open }) {
  const ref = useRef(null);
  const st = useRef({ x: 0.88, v: 0, raf: 0 });
  const set = useCallback((x) => {
    st.current.x = x;
    const w = ref.current;
    if (!w) return;
    w.style.setProperty('--x', `${f1(x * 1000) / 10}%`);
    w.setAttribute('aria-valuenow', String(Math.round(Math.min(1, Math.max(0, x)) * 100)));
  }, []);
  useEffect(() => {
    const w = ref.current;
    if (!w || !open) return undefined;
    let t = 0;
    let io = null;
    const go = () => { t = setTimeout(() => springNum(st.current, WMIN, set, 120, 16), calm() ? 0 : 500); };
    if (typeof IntersectionObserver === 'function') {
      io = new IntersectionObserver((es) => { if (es[0].isIntersecting) { io.disconnect(); io = null; go(); } }, { threshold: 0.5 });
      io.observe(w);
    } else go();
    const s = st.current;
    return () => { clearTimeout(t); io?.disconnect(); cancelAnimationFrame(s.raf); };
  }, [open, set]);
  const down = (e) => {
    if (e.button > 0) return;
    // a mouse drag across the wipe must not start a text selection on the page
    if (e.pointerType === 'mouse') e.preventDefault();
    const w = ref.current;
    cancelAnimationFrame(st.current.raf);
    try { w.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
    const r = w.getBoundingClientRect();
    const mv = (ev) => {
      let x = (ev.clientX - r.left) / r.width; const band = 24 / r.width;
      if (x < WMIN) x = WMIN - band * Math.tanh((WMIN - x) / band); else if (x > WMAX) x = WMAX + band * Math.tanh((x - WMAX) / band);
      set(x);
    };
    mv(e);
    const up = () => {
      w.removeEventListener('pointermove', mv); w.removeEventListener('pointerup', up); w.removeEventListener('pointercancel', up);
      const c = Math.min(WMAX, Math.max(WMIN, st.current.x));
      if (c !== st.current.x) { st.current.v = 0; springNum(st.current, c, set, 260, 24); }
    };
    w.addEventListener('pointermove', mv); w.addEventListener('pointerup', up); w.addEventListener('pointercancel', up);
  };
  const key = (e) => {
    const d = e.key === 'ArrowRight' ? 0.1 : e.key === 'ArrowLeft' ? -0.1 : 0;
    if (!d) return;
    e.preventDefault();
    const s = st.current;
    springNum(s, Math.min(WMAX, Math.max(WMIN, s.to != null ? s.to + d : s.x + d)), set);
  };
  return (
    <div className="wipe" ref={ref} style={{ '--h': `var(--${strand})`, '--x': '88%' }} role="slider" tabIndex={0} aria-label="Then and now" aria-valuemin={0} aria-valuemax={100} aria-valuenow={88}
      onPointerDown={down} onKeyDown={key}>
      <div className="card then"><small>{then.label}</small><p>{then.text}</p></div>
      <div className="card now"><small>{now.label}</small><p>{now.text}</p></div>
      <span className="hd"><i><LR /></i></span>
    </div>
  );
}

export function LookBackBody({ data, open }) {
  const { g, write, undo } = data;
  const m = lookBackModel(g);
  const [busy, setBusy] = useState(false);
  const [vbusy, setVbusy] = useState(false);
  const [err, setErr] = useState(null);
  const [nextPick, setNextPick] = useState(0);
  const [started, setStarted] = useState(null); // { receiptId }
  const [setting, setSetting] = useState(false);
  const [known, setKnown] = useState('');
  const run = async (fn) => {
    if (busy) return null;
    setBusy(true); setErr(null);
    try { return await fn(); } catch (e) { setErr(e?.message || String(e)); return null; } finally { setBusy(false); }
  };
  const cap = <div className="cap small" style={{ '--h': `var(--${m.strand})` }}><span className="strand">Look back</span><h3 className="hl disp">Four weeks of you</h3></div>;
  if (!m.ready) {
    return (
      <>
        {cap}
        <div className="bd">
          <div className="empty"><Blk s={m.strand} k="flat" /><p>{m.empty}</p></div>
          <div><span className="lab">How you lead</span><div className="styles">{m.chips.map((c) => <span key={c.key} className="sty">{c.name}</span>)}</div><p className="how">{m.chipsHow}</p></div>
        </div>
      </>
    );
  }
  // a tick or a cross is its own small write: it never greys out Start it
  // and Pick another while it is on the wire (the mockup's buttons stay put)
  const runVerdict = async (fn) => {
    if (vbusy) return null;
    setVbusy(true); setErr(null);
    try { return await fn(); } catch (e) { setErr(e?.message || String(e)); return null; } finally { setVbusy(false); }
  };
  const verdict = (key, v, tell) => runVerdict(() => write('verdict', tell ? { lookBackId: m.id, key, verdict: v, tell } : { lookBackId: m.id, key, verdict: v }, (x) => {
    const y = structuredClone(x);
    if (key === 'style') { if (y.lookBack.style) y.lookBack.style.verdict = v; } else y.lookBack.sees = y.lookBack.sees.map((s) => (s.key === key ? { ...s, verdict: v } : s));
    return y;
  }));
  // once started, the block keeps naming the focus he started: the
  // proposals list is re-read after the write and no longer holds it. One
  // he chose while a focus runs waits for it to end (the server queues it,
  // and the read says so after a reload too).
  const shown = started || (m.queued ? { receiptId: m.queued.receiptId, queued: true, nx: m.queued } : null);
  const nx = shown?.nx || (m.nexts.length ? m.nexts[nextPick % m.nexts.length] : null);
  const startNext = async () => {
    const r = await run(() => write('focus', { catalogueId: nx.catalogueId, when: 'next' }));
    if (r) setStarted({ receiptId: r.receiptId || null, queued: !!r.queued, nx });
  };
  const unstart = () => run(async () => { if (shown?.receiptId) await undo(shown.receiptId); setStarted(null); });
  const saveKnown = () => run(async () => { await write('known', { text: known.trim() }); setSetting(false); });
  return (
    <>
      {cap}
      <div className="bd">
        <div>
          <span className="lab">You said you want to be known for</span>
          {m.knownFor ? <p className="kfor">{m.knownFor}</p> : setting ? (
            <div className="kset">
              <div className="mic" style={{ margin: 0, cursor: 'text' }}><Mic /><textarea rows={2} autoFocus value={known} placeholder="Say it, or type it" aria-label="What you want to be known for" onChange={(e) => setKnown(e.target.value)} /></div>
              <div className="acts"><button className="btn pri" type="button" disabled={busy || !known.trim()} onClick={saveKnown}>Save</button><button className="btn" type="button" onClick={() => setSetting(false)}>Not now</button></div>
            </div>
          ) : (
            <button type="button" className="kfor none" style={{ appearance: 'none', border: 0, background: 'none', padding: 0, textAlign: 'left', cursor: 'pointer' }} onClick={() => setSetting(true)}>{m.knownNone}</button>
          )}
        </div>
        {m.thenNow && (
          <div><span className="lab">Then and now, in your own words</span><Wipe strand={m.strand} then={m.thenNow.then} now={m.thenNow.now} open={open} /></div>
        )}
        {m.sees.length > 0 && (
          <div>
            <span className="lab">What the Leader sees</span>
            <p className="how" style={{ margin: '0 0 14px' }}>{m.seesHow[0]}<br />{m.seesHow[1]}</p>
            <div className="sees">
              {m.sees.map((s) => <See key={s.key} k={s.k} text={s.text} basis={s.basis} verdict={s.verdict} busy={vbusy} onVerdict={(v) => verdict(s.key, v)} onTell={(tell) => verdict(s.key, 'n', tell)} />)}
            </div>
          </div>
        )}
        <div>
          <span className="lab">How you lead</span>
          <div className="styles">{m.chips.map((c) => <span key={c.key} className={`sty${c.cls ? ` ${c.cls}` : ''}`}>{c.name}</span>)}</div>
          {m.style
            ? <See text={m.style.text} basis={m.style.basis} verdict={m.style.verdict} busy={vbusy} onVerdict={(v) => verdict('style', v)} onTell={(tell) => verdict('style', 'n', tell)} />
            : <p className="how">{m.chipsHow}</p>}
        </div>
        {m.answers.length > 0 && (
          <div><span className="lab">What they told you</span><div className="told">{m.answers.map((x) => <div key={x.id}><p>{x.quoted}</p><span className="basis">{x.basis}</span></div>)}</div></div>
        )}
        {nx && (
          <div>
            <span className="lab">Next focus, proposed</span>
            <div className="nf"><Blk s={nx.strand} /><span><b>{nx.strandName}</b><span className="t">{nx.title}</span></span></div>
            {shown
              ? <p className="foot">{shown.queued ? m.startsLine : 'Started. It is your focus from today.'} {shown.receiptId && <button className="tlink" type="button" style={{ padding: 0 }} disabled={busy} onClick={unstart}>Undo</button>}</p>
              : <div className="acts"><button className="btn pri" type="button" disabled={busy} onClick={startNext}>Start it</button><button className="btn" type="button" disabled={busy || m.nexts.length < 2} onClick={() => setNextPick((p) => p + 1)}>Pick another</button></div>}
          </div>
        )}
        {err && <p className="err" role="alert">{err}</p>}
      </div>
    </>
  );
}

/* ------------------------- what the Leader knows -------------------------- */

export function WorkBody({ data }) {
  const { g, write, undo } = data;
  const m = workModel(g);
  const [gone, setGone] = useState({}); // id -> { text, why, age, receiptId }
  const [openRow, setOpenRow] = useState(null);
  const [err, setErr] = useState(null);
  const listRef = useRef(null);
  const drag = useRef(null);

  // a row he sorted keeps its place in the list (the mockup's "sorted, off
  // the list" line stands where the row stood), with its Undo
  const rows = m.rows.filter((r) => !gone[r.id]);
  Object.entries(gone).map(([id, x]) => ({ id, text: x.text, age: x.age, gone: x, pos: x.pos ?? rows.length }))
    .sort((a, b) => a.pos - b.pos)
    .forEach((x) => rows.splice(Math.min(x.pos, rows.length), 0, x));

  const widthOf = (li) => (li?.querySelector('.bk')?.offsetWidth || 0) + 10;
  const snap = (li, open) => {
    const fg = li?.querySelector('.fg');
    if (!fg) return;
    const W = widthOf(li); const to = open ? -W : 0;
    const cur = new DOMMatrix(getComputedStyle(fg).transform).m41;
    fg.style.setProperty('--sx', `${to}px`);
    fg.setAttribute('aria-expanded', String(open));
    if (!calm() && Math.abs(cur - to) > 0.5) fg.animate([{ transform: `translateX(${f1(cur)}px)` }, { transform: `translateX(${to}px)` }], SP.soft);
    if (open) {
      if (openRow && openRow !== li.dataset.id) snap(listRef.current?.querySelector(`.wrow[data-id="${openRow}"]`), false);
      setOpenRow(li.dataset.id);
    } else if (openRow === li.dataset.id) setOpenRow(null);
  };
  const down = (e) => {
    const fg = e.target.closest('.wrow .fg');
    if (!fg || e.button > 0) return;
    const li = fg.closest('.wrow');
    const W = widthOf(li); const base = li.dataset.id === openRow ? -W : 0;
    const x0 = e.clientX, y0 = e.clientY; let dragging = false;
    const mv = (ev) => {
      const dx = ev.clientX - x0;
      if (!dragging && Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(ev.clientY - y0)) {
        dragging = true; try { fg.setPointerCapture(ev.pointerId); } catch { /* not capturable */ }
        fg.getAnimations().forEach((a) => a.cancel());
      }
      if (!dragging) return;
      let x = base + dx; if (x > 0) x = 18 * Math.tanh(x / 18); if (x < -W) x = -W - 18 * Math.tanh((-W - x) / 18);
      fg.style.setProperty('--sx', `${f1(x)}px`);
    };
    const up = () => {
      fg.removeEventListener('pointermove', mv); fg.removeEventListener('pointerup', up); fg.removeEventListener('pointercancel', up);
      if (dragging) {
        const x = new DOMMatrix(getComputedStyle(fg).transform).m41;
        snap(li, x < -W / 2);
        drag.current = Date.now();
      }
    };
    fg.addEventListener('pointermove', mv); fg.addEventListener('pointerup', up); fg.addEventListener('pointercancel', up);
  };
  const act = async (r, why) => {
    setErr(null);
    const pos = rows.findIndex((x) => x.id === r.id);
    setGone((x) => ({ ...x, [r.id]: { text: r.text, why, age: r.age, receiptId: null, item: r, pos: pos < 0 ? rows.length : pos } }));
    setOpenRow(null);
    try {
      const res = await write('work', { id: r.id, action: why }, (x) => ({ ...x, work: (x.work || []).filter((w) => w.id !== r.id) }));
      setGone((x) => (x[r.id] ? { ...x, [r.id]: { ...x[r.id], receiptId: res?.receiptId || null } } : x));
    } catch (e) {
      setGone((x) => { const y = { ...x }; delete y[r.id]; return y; });
      setErr(e?.message || String(e));
    }
  };
  const restore = async (r) => {
    setErr(null);
    const rc = r.gone.receiptId;
    if (!rc) return;
    try {
      await undo(rc);
      setGone((x) => { const y = { ...x }; delete y[r.id]; return y; });
    } catch (e) { setErr(e?.message || String(e)); }
  };
  return (
    <>
      <div className="cap small ink"><span className="strand">Leader</span><h3 className="hl disp">What I know about work</h3><p className="sub">Nothing here needs an answer.</p></div>
      <div className="bd">
        <div>
          <ul className="wlist" ref={listRef} onPointerDown={down}>
            {rows.map((r) => (r.gone ? (
              <li key={r.id} className="wrow gone" data-id={r.id}><span>{goneLine(String(r.text).replace(/[.\s]+$/, ''), r.gone.why)}</span><button className="tlink" type="button" disabled={!r.gone.receiptId} onClick={() => restore(r)}>Undo</button></li>
            ) : (
              <li key={r.id} className={`wrow${r.fading ? ' fading' : ''}`} data-id={r.id}>
                <div className="bk"><button className="btn pri" type="button" onClick={() => act(r, 'sorted')}>Sorted</button><button className="btn" type="button" onClick={() => act(r, 'wrong')}>Wrong</button></div>
                <button className="fg" type="button" aria-expanded={openRow === r.id}
                  onClick={(e) => { if (drag.current && Date.now() - drag.current < 80) return; snap(e.currentTarget.closest('.wrow'), openRow !== r.id); }}>
                  <b>{r.text}</b>
                  <small>{r.usedToday && <Blk s={m.strand} />}{r.small}</small>
                </button>
              </li>
            )))}
          </ul>
          <p className="foot" style={{ marginTop: '12px' }}>Things fade after three quiet weeks unless you bring them up.</p>
          {err && <p className="err" role="alert">{err}</p>}
        </div>
        <p className="foot" style={{ marginTop: 'auto' }}>Heard from your chat with Nova. You never have to come here.</p>
      </div>
    </>
  );
}
