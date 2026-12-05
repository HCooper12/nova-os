import { Fragment, useCallback, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { edgeDragInProgress } from '../edgeBack.js';
import { capModel, tryModel, askModel, strandRows, feetModel, short, ORDER } from './growthModel.js';
import { SP, LEAVE, calm, f1, morphFrames, sheetNow } from './motion.js';
import { Layer, usePresence } from './useGrowth.js';
import { Blk, NoneBlk, Chev, Odo, SayRow } from './LeaderBits.jsx';

// HOME (mockup 124, phone 1): one focus, one line to try today, the ask
// once a month, and a row of evidence for each part of leading. Tap a row
// to see what is in it. "I tried it" opens a sheet out of its own button;
// the block he picks flies into its row and the count rolls.

// above the dock (72) and the app's status pill (80), as a modal sheet should be
const Z_SHEET = 82;

/* ------------------------------- the sheets ------------------------------- */

// A sheet over a 60% scrim, opening out of the button that asked for it and
// closing back into it. A history level of its own: Back, the scrim and the
// edge swipe all close it through the same door.
function SheetLayer({ open, anchor, label, onClose, onGone, mob, wide, children, sheetStyle }) {
  const { mounted, closing, gone } = usePresence(open);
  const sheetRef = useRef(null);
  const scrimRef = useRef(null);
  const anim = useRef({ s: null, c: null });
  const done = useCallback(() => { gone(); onGone?.(); }, [gone, onGone]);

  useLayoutEffect(() => {
    if (!mounted || closing) return;
    const sh = sheetRef.current, sc = scrimRef.current;
    if (!sh || calm()) return;
    anim.current.s?.cancel(); anim.current.c?.cancel();
    anim.current.s = sh.animate(morphFrames(sh, anchor?.()), { ...SP.sheet, fill: 'none' });
    anim.current.c = sc.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' });
  }, [mounted]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    if (!closing) return;
    const sh = sheetRef.current, sc = scrimRef.current;
    if (!sh || calm() || edgeDragInProgress()) { done(); return; }
    const from = sheetNow(sh);
    anim.current.s?.cancel(); anim.current.c?.cancel();
    const end = morphFrames(sh, anchor?.())[0];
    const me = sh.animate([from, end], { ...LEAVE, fill: 'forwards' });
    anim.current.s = me;
    anim.current.c = sc.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: 'ease-in', fill: 'forwards' });
    me.onfinish = () => { if (anim.current.s === me) done(); };
  }, [closing]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!mounted) return null;
  return (
    <Layer>
      <div className={`nvlead over${mob ? ' mob' : ''}${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-label={label}
        style={{ position: 'fixed', inset: 0, zIndex: Z_SHEET, background: 'transparent', pointerEvents: closing ? 'none' : undefined }}>
        <div className="scrim" ref={scrimRef} data-edge-close="" onClick={onClose} />
        <div className="sheet" data-sheet="" ref={sheetRef} style={sheetStyle}>{children}</div>
      </div>
    </Layer>
  );
}

function TriedSheet({ open, strand, anchor, onClose, onChoose, onSkip, mob, wide }) {
  const [note, setNote] = useState('');
  const [picked, setPicked] = useState(false);
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) { setPrevOpen(open); if (open) { setNote(''); setPicked(false); } }
  const pick = (e, k) => { if (!open || picked) return; setPicked(true); onChoose(k, e.currentTarget, note.trim()); };
  return (
    <SheetLayer open={open} anchor={anchor} label="How did it go?" onClose={onClose} mob={mob} wide={wide}
      sheetStyle={{ '--fc': `var(--${strand})`, '--fct': `var(--${strand}-t)` }}>
      <span className="grab" />
      <h3 className="q disp">How did it go?</h3>
      <div className="pick3">
        <button className="big" type="button" data-k="landed" onClick={(e) => pick(e, 'landed')}><span>Landed</span></button>
        <button className="big half" type="button" data-k="half" onClick={(e) => pick(e, 'half')}><span>Half</span></button>
        <button className="big flat" type="button" data-k="flat" onClick={(e) => pick(e, 'flat')}><span>Fell flat</span></button>
      </div>
      <p className="how">Be honest.<br />Fell flat teaches him as much as Landed.</p>
      <button className="tlink nochance" type="button" style={{ marginTop: '8px' }} onClick={() => open && onSkip(note.trim())}>Didn{'’'}t get the chance</button>
      <SayRow label="Say what happened, if you like" value={note} onChange={setNote} />
    </SheetLayer>
  );
}

function AskSheet({ open, question, anchor, onClose, onSave, onGone, mob, wide }) {
  const [answer, setAnswer] = useState('');
  const [poke, setPoke] = useState(0);
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) { setPrevOpen(open); if (open) setAnswer(''); }
  return (
    <SheetLayer open={open} anchor={anchor} label="What did they say?" onClose={onClose} onGone={onGone} mob={mob} wide={wide}>
      <span className="grab" />
      <h3 className="q disp">What did they say?</h3>
      <p className="askq">You asked: {'“'}{question}{'”'}</p>
      <SayRow label="Say it, or type it" value={answer} onChange={setAnswer} style={{ marginTop: 0 }} poke={poke} />
      <p className="how">As close to their words as you remember.</p>
      <div className="acts" style={{ marginTop: '18px' }}>
        <button className="btn pri" type="button" onClick={() => { if (!open) return; if (answer.trim()) onSave(answer.trim()); else setPoke((n) => n + 1); }}>Save</button>
        <button className="btn" type="button" onClick={onClose}>Not now</button>
      </div>
    </SheetLayer>
  );
}

/* --------------------------------- Home ---------------------------------- */

export function LeaderHome({ data, nav, mob, wide, onRehearse }) {
  const { g, write, undo } = data;
  const root = useRef(null);
  const [pick, setPick] = useState(0);        // which proposal the cap shows
  const [qPick, setQPick] = useState(0);      // which question the ask shows
  const [fans, setFans] = useState({});       // strand -> 'open' | 'closing'
  const [flight, setFlight] = useState(null); // the strand a block is flying to
  const [err, setErr] = useState(null);       // { at, text }
  const [busy, setBusy] = useState(false);
  const anchorRect = useRef({ tried: null, asked: null });
  const pendingAnswer = useRef(null);
  const askLand = useRef(false);
  const prevAsk = useRef(null);
  const prevBlocks = useRef(null);
  const flightSeq = useRef(0);
  const flyLayer = useRef(null); // the flying block's own layer, while it is in the air

  const cap = capModel(g, pick);
  const t = tryModel(g);
  const a = cap?.kind === 'focus' && t?.kind !== 'return' ? askModel(g, qPick) : null;
  const rows = strandRows(g);
  const feet = feetModel(g);
  const proposing = cap?.kind === 'proposal';
  const stack = nav.stack;
  const triedOpen = stack[stack.length - 1] === 'tried';
  const askOpen = stack[stack.length - 1] === 'ask';
  const lb = g?.lookBack?.id ? g.lookBack : null;
  if (a?.kind === 'due') prevAsk.current = g.ask;

  // the anchors a sheet opens out of and closes back into: the live button,
  // or where it stood when he tapped (it may have gone by the time it closes)
  const anchorOf = (k, sel) => () => {
    const b = root.current?.querySelector(sel);
    if (b) {
      const r = b.getBoundingClientRect();
      anchorRect.current[k] = { getBoundingClientRect: () => r, isConnected: true, offsetParent: document.body };
      return b;
    }
    return anchorRect.current[k];
  };

  /* the rows: a block that arrived pops in; one that is flying lands on its own */
  useLayoutEffect(() => {
    const now = Object.fromEntries(rows.map((r) => [r.key, r.blocks.length]));
    const was = prevBlocks.current;
    prevBlocks.current = now;
    if (!was || calm()) return;
    for (const s of ORDER) {
      if (now[s] > was[s] && flight !== s) {
        const bs = root.current?.querySelectorAll(`.strow[data-s="${s}"] .blks .blk`);
        const b = bs?.[bs.length - 1];
        b?.animate([{ transform: 'scale(0)' }, { transform: 'none' }], SP.land);
      }
    }
  });

  /* B: a strand row fans out into its tries; each line's block flies out of the row's block */
  const toggleFan = (s) => {
    const r = rows.find((x) => x.key === s);
    if (!r?.blocks.length) return;
    if (fans[s] === 'open') {
      const ul = root.current?.querySelector(`.fan[data-s="${s}"]`);
      if (calm() || !ul) { setFans((f) => ({ ...f, [s]: undefined })); return; }
      setFans((f) => ({ ...f, [s]: 'closing' }));
      const lis = [...ul.children].reverse();
      let left = lis.length;
      lis.forEach((li, i) => {
        const an = li.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(-10px) scale(.96)', opacity: 0 }], { duration: 170, delay: i * 30, easing: 'cubic-bezier(.5,0,.75,0)', fill: 'forwards' });
        an.onfinish = () => { if (--left === 0) setFans((f) => (f[s] === 'closing' ? { ...f, [s]: undefined } : f)); };
      });
      return;
    }
    flushSync(() => setFans((f) => ({ ...f, [s]: 'open' })));
    if (calm()) return;
    const row = root.current?.querySelector(`.strow[data-s="${s}"]`);
    const wrap = row?.nextElementSibling;
    [...(wrap?.querySelectorAll('li') || [])].forEach((li, i) => {
      li.getAnimations().forEach((x) => x.cancel());
      const mini = li.querySelector('.blk');
      const src = row.querySelector(`.blks [data-id="${mini.dataset.of}"]`);
      if (src) {
        const p = src.getBoundingClientRect(), q = mini.getBoundingClientRect();
        mini.animate([{ transform: `translate(${f1(p.left - q.left)}px,${f1(p.top - q.top)}px) scale(${f1(p.width / q.width)})` }, { transform: 'none' }], { ...SP.fan, delay: i * 40, fill: 'backwards' });
      }
      li.querySelector('span').animate([{ opacity: 0, transform: 'translateX(-6px)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: 80 + i * 40, easing: 'ease-out', fill: 'backwards' });
    });
  };

  /* Another question: the question swaps in place, nothing else on Home moves */
  const qRef = useRef(null);
  const firstQ = useRef(true);
  useLayoutEffect(() => {
    if (firstQ.current) { firstQ.current = false; return; }
    const q = qRef.current;
    if (!q || calm()) return;
    q.getAnimations().forEach((x) => x.cancel());
    q.animate([{ transform: 'translateY(10px)' }, { transform: 'none' }], SP.soft);
    q.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'linear' });
  }, [qPick]);

  /* the answer lands back in the feed as a receipt (the one hero), its line follows */
  useLayoutEffect(() => {
    if (!askLand.current || a?.kind !== 'asked') return;
    askLand.current = false;
    if (calm()) return;
    const sd = root.current?.querySelector('.ask .said');
    if (!sd) return;
    sd.querySelector('p')?.animate([{ transform: 'translateY(22px)', opacity: 0 }, { transform: 'none', opacity: 1 }], SP.soft);
    sd.querySelector('.meta')?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, delay: 240, easing: 'linear', fill: 'backwards' });
  });

  const fail = (at, e) => setErr({ at, text: e?.message || String(e) });

  const start = async () => {
    if (!cap?.catalogueId || busy) return;
    setBusy(true); setErr(null);
    try { await write('focus', { catalogueId: cap.catalogueId }); setPick(0); } catch (e) { fail('cap', e); } finally { setBusy(false); }
  };

  /* A: the chosen block lifts, the sheet drops away, the block flies to the end of its row and lands */
  const choose = async (kind, big, note) => {
    const me = ++flightSeq.current;
    setErr(null);
    const strand = t?.strand || cap?.strand || 'say';
    const from = big.getBoundingClientRect();
    if (!calm()) await big.animate([{ transform: 'none' }, { transform: 'translateY(-8px) scale(1.04)' }], { duration: 160, easing: 'ease-out', fill: 'forwards' }).finished.catch(() => {});
    if (me !== flightSeq.current) return;
    // the flyer rides its own layer above the sheet, in the strand's colours
    const layer = document.createElement('div');
    layer.className = 'nvlead over';
    layer.style.cssText = `position:fixed;inset:0;z-index:${Z_SHEET + 2};pointer-events:none;background:transparent`;
    const fly = big.cloneNode(true);
    fly.classList.add('flyer'); fly.removeAttribute('data-k'); fly.style.visibility = '';
    fly.getAnimations?.().forEach((x) => x.cancel());
    Object.assign(fly.style, { left: `${from.left}px`, top: `${from.top - (calm() ? 0 : 8)}px`, width: `${from.width}px`, height: `${from.height}px`, margin: '0', transform: 'none' });
    fly.style.setProperty('--fc', `var(--${strand})`); fly.style.setProperty('--fct', `var(--${strand}-t)`);
    layer.appendChild(fly);
    flyLayer.current?.remove();
    flyLayer.current = layer;
    document.body.appendChild(layer);
    big.style.visibility = 'hidden';
    // the record as it will be, drawn now; the request rides underneath.
    // The Leader's reply sits above the rows, so the block can only fly
    // once the reply's lines are drawn: from the line itself when it carries
    // its replies, else from the answer (the block stays lifted meanwhile).
    // Otherwise the rows move under a landed block (seen 6 Dec in WebKit).
    const reply0 = g?.line?.replies?.[kind] || null;
    let req;
    flushSync(() => {
      setFlight(strand);
      req = write('try', note ? { kind, note } : { kind }, (x) => {
        const y = structuredClone(x);
        y.strands = { ...y.strands, [strand]: [...(y.strands?.[strand] || []), { id: 'pending-try', date: y.today, kind, via: 'tap', focusId: y.focus?.id }] };
        y.todayTry = { id: 'pending-try', kind, via: 'tap', at: new Date().toISOString(), receiptId: null, reply: reply0 };
        y.skippedToday = false;
        return y;
      });
    });
    nav.back();
    const drop = () => { layer.remove(); if (flyLayer.current === layer) flyLayer.current = null; };
    let failed = false;
    req.catch((e) => { failed = true; fail('try', e); drop(); if (me === flightSeq.current) setFlight(null); });
    if (!reply0) await req.catch(() => {});
    if (failed) return;
    // a frame for the drawn record (the block and the reply hide themselves while it flies)
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    if (me !== flightSeq.current) { drop(); return; }
    const lastBlock = () => { const bs = root.current?.querySelectorAll(`.strow[data-s="${strand}"] .blks .blk`); return bs?.[bs.length - 1] || null; };
    // the layer always goes, however the flight ended; a flight overtaken
    // (an Undo, or another tap) only skips its landing
    const land = () => {
      drop();
      if (me !== flightSeq.current) return;
      flushSync(() => setFlight(null));
      const tgt = lastBlock();
      if (tgt && !calm()) tgt.animate([{ transform: 'scale(1.35,.7)' }, { transform: 'none' }], SP.land);
      const said = root.current?.querySelector('.try .said');
      if (said && !calm()) said.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: 'linear' });
    };
    const tgt = lastBlock();
    if (!tgt || calm()) { land(); return; }
    const to = tgt.getBoundingClientRect();
    const fw = from.width, fh = from.height;
    fly.querySelector('span')?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, fill: 'forwards' });
    const an = fly.animate([
      { transform: 'translate(0px,-8px) scale(1.04)', borderRadius: '10px' },
      { transform: `translate(${f1(to.left - from.left)}px,${f1(to.top - from.top + 8)}px) scale(${f1((to.width / fw) * 1000) / 1000},${f1((to.height / fh) * 1000) / 1000})`, borderRadius: `${f1((7 * fw) / to.width)}px / ${f1((7 * fh) / to.height)}px` },
    ], { ...SP.fly, delay: reply0 ? 120 : 0, fill: 'forwards' });
    an.onfinish = land;
  };

  const skip = (note) => {
    setErr(null);
    nav.back();
    write('skip', note ? { note } : {}, (x) => ({ ...x, skippedToday: true })).catch((e) => fail('try', e));
  };

  const undoTry = () => {
    const rc = g?.todayTry?.receiptId;
    if (!rc) return;
    flightSeq.current++;
    // a block still in the air is taken off the screen with the try
    flyLayer.current?.remove();
    flyLayer.current = null;
    setFlight(null);
    setErr(null);
    undo(rc, (x) => {
      const y = structuredClone(x);
      const id = y.todayTry?.id;
      for (const s of ORDER) y.strands[s] = (y.strands[s] || []).filter((e) => e.id !== id);
      y.todayTry = null;
      return y;
    }).catch((e) => fail('try', e));
  };

  const saveAnswer = (answer) => { pendingAnswer.current = { question: a?.question, answer }; nav.back(); };
  const askGone = () => {
    const p = pendingAnswer.current;
    pendingAnswer.current = null;
    if (!p?.question) return;
    askLand.current = true;
    write('ask', p, (x) => ({ ...x, ask: { askedToday: { id: 'pending-ask', question: p.question, answer: p.answer, receiptId: null } }, answers: [{ id: 'pending-ask', question: p.question, answer: p.answer, askedAt: x.today }, ...(x.answers || [])] }))
      .catch((e) => fail('ask', e));
  };
  const unask = () => {
    const rc = g?.ask?.askedToday?.receiptId;
    if (!rc) return;
    const was = prevAsk.current;
    undo(rc, (x) => ({ ...x, ask: was || x.ask, answers: (x.answers || []).filter((y) => y.id !== x.ask?.askedToday?.id) })).catch((e) => fail('ask', e));
  };

  const errAt = (k) => (err?.at === k ? <p className="err" role="alert">{err.text}</p> : null);
  const strandOfTry = t?.strand || cap?.strand || 'say';

  return (
    <div className="scr" ref={root}>
      {cap && (proposing ? (
        <div className="cap" style={{ '--h': `var(--${cap.strand})` }}>
          <span className="strand">{cap.strandName}</span>
          <p className="sub" style={{ marginTop: '2px' }}>{cap.sub}</p>
          <h3 className="hl disp">{cap.title}</h3>
          <div className="acts">
            <button className="btn capbtn" type="button" disabled={busy} onClick={start}>Start with this</button>
            <button className="btn capbtn2" type="button" disabled={busy || cap.count < 2} onClick={() => setPick((p) => p + 1)}>Pick another</button>
          </div>
          {errAt('cap')}
        </div>
      ) : (
        <div className="cap" style={{ '--h': `var(--${cap.strand})` }}>
          <span className="strand">{cap.strandName}</span>
          <h3 className="hl disp">{cap.title}</h3>
          <div className="prog"><span>{cap.dayText}</span><span className="tr"><i style={{ transform: `scaleX(${cap.frac})` }} /></span></div>
        </div>
      ))}
      <div className="bd">
        {t && (
          <div className="try">
            <span className="lab">{t.label}</span>
            {t.kind === 'return' && (
              <div className="old"><Blk s={t.old.strand} /><span><b>{String(t.old.title).replace(/\.$/, '')}</b><small>{t.old.strandName}</small></span></div>
            )}
            <p className="line">{t.quoted}</p>
            <p className="moment">{t.moment}</p>
            {!t.tapped && (
              <>
                <div className="acts">
                  {t.rehearse && <button className="btn pri" type="button" onClick={onRehearse}>Rehearse it first</button>}
                  <button className="btn" type="button" data-a="tried" onClick={() => { anchorOf('tried', '[data-a="tried"]')(); nav.push('tried'); }}>I tried it</button>
                </div>
                <p className="how">{t.how}</p>
              </>
            )}
            {t.tapped ? (
              <div className="said" style={flight ? { opacity: 0 } : undefined}>
                {t.reply && <p>{t.reply}</p>}
                <span className="meta"><Blk s={strandOfTry} k={t.tapped.kind} />Counted on your row<button className="tlink" type="button" disabled={!t.tapped.receiptId} onClick={undoTry}>Undo</button></span>
              </div>
            ) : t.skipped ? (
              <div className="said"><p>No harm. It keeps for tomorrow.</p></div>
            ) : null}
            {errAt('try')}
          </div>
        )}
        {a && (a.kind === 'due' ? (
          <div className="ask">
            <span className="lab">{a.label}</span>
            <p className="aq" ref={qRef}>{a.quoted}</p>
            <p className="hint">{a.hint}</p>
            <div className="acts">
              <button className="btn" type="button" data-a="asked" onClick={() => { anchorOf('asked', '[data-a="asked"]')(); nav.push('ask'); }}>I asked</button>
              <button className="btn" type="button" disabled={a.count < 2} onClick={() => setQPick((q) => q + 1)}>Another question</button>
            </div>
            {errAt('ask')}
          </div>
        ) : (
          <div className="ask">
            <span className="lab">{a.label}</span>
            <div className="said">
              <p>{a.quoted}</p>
              <span className="meta">{a.meta}<button className="tlink" type="button" disabled={!a.receiptId} onClick={unask}>Undo</button></span>
            </div>
            {errAt('ask')}
          </div>
        ))}
        <div>
          <span className="lab">What you are building</span>
          <div className="rows">
            {rows.map((r) => {
              const st = fans[r.key];
              const w = r.words;
              return (
                <Fragment key={r.key}>
                  <button className="strow" type="button" data-s={r.key} aria-expanded={st === 'open'} onClick={() => toggleFan(r.key)}>
                    <span>
                      <span className="nm">{r.name}</span>
                      <span className="ct">{w.empty ? 'Not started' : (
                        <>{w.n ? <><Odo n={w.n} held={flight === r.key} /> {w.unit}</> : null}{w.n && w.reh ? ', ' : ''}{w.reh}</>
                      )}</span>
                    </span>
                    <span className="blks">{r.blocks.length ? r.blocks.map((b) => <Blk key={b.id} s={r.key} k={b.kind} id={b.id} style={flight === r.key && b.id === g?.todayTry?.id ? { visibility: 'hidden' } : undefined} />) : <NoneBlk />}</span>
                  </button>
                  <div className="fanwrap">
                    {st && r.fan.length > 0 && (
                      <ul className="fan" data-s={r.key}>
                        {r.fan.map((f) => <li key={f.id}><Blk s={r.key} k={f.kind} of={f.id} /><span>{f.text}</span></li>)}
                      </ul>
                    )}
                  </div>
                </Fragment>
              );
            })}
          </div>
        </div>
        <div className="feet">
          {feet.work
            ? <button className="knows" type="button" onClick={() => nav.push('work')}><span>{feet.work}</span><Chev /></button>
            : <p className="foot">{feet.quiet}</p>}
          {lb && <button className="knows" type="button" onClick={() => nav.push('back')}><span>Four weeks of you, {short(lb.date)}</span><Chev /></button>}
          <button className="knows" type="button" onClick={() => nav.push('guide')}><span>How this works</span><Chev /></button>
        </div>
      </div>
      <TriedSheet open={triedOpen} strand={strandOfTry} anchor={anchorOf('tried', '[data-a="tried"]')} mob={mob} wide={wide}
        onClose={nav.back} onChoose={choose} onSkip={skip} />
      <AskSheet open={askOpen} question={a?.question || ''} anchor={anchorOf('asked', '[data-a="asked"]')} mob={mob} wide={wide}
        onClose={nav.back} onSave={saveAnswer} onGone={askGone} />
    </div>
  );
}

// re-exported for the screen's skeleton (same element names, no data)
export function HomeSkeleton() {
  return (
    <div className="scr" aria-busy="true">
      <div className="cap" style={{ '--h': 'var(--raise)' }}>
        <span className="sk" style={{ width: '38%', height: 13 }} />
        <span className="sk" style={{ width: '82%', height: 34, marginTop: 10 }} />
        <span className="sk" style={{ width: '60%', height: 34, marginTop: 6 }} />
        <span className="sk" style={{ width: '100%', height: 3, marginTop: 22 }} />
      </div>
      <div className="bd">
        <div>
          <span className="sk" style={{ width: '30%', height: 13 }} />
          <span className="sk" style={{ width: '92%', height: 22, marginTop: 12 }} />
          <span className="sk" style={{ width: '70%', height: 22, marginTop: 6 }} />
          <span className="sk" style={{ width: '56%', height: 44, marginTop: 18, borderRadius: 999 }} />
        </div>
        <div>
          <span className="sk" style={{ width: '40%', height: 13 }} />
          {[0, 1, 2, 3].map((i) => <span key={i} className="sk" style={{ width: '100%', height: 36, marginTop: 10 }} />)}
        </div>
        <p className="srx" role="status">Reading the Leader from your Mac</p>
      </div>
    </div>
  );
}
