import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, getConnection } from '../api.js';
import { pollJob } from '../jobPoller.js';
import { stripPracticeDirective } from '../vals/valsPractice.js';
import { plainCause } from '../../server/lib/plainCause.js';
import { useDictation } from '../useDictation.js';
import { LEVELS, LEVEL_LINES, rehearseModel } from './growthModel.js';
import { FIXTURE_SCENE } from './fixture.js';
import { SP, LEAVE, calm, f1, wait } from './motion.js';
import { Layer } from './useGrowth.js';
import { Blk, Mic, Send } from './LeaderBits.jsx';

// REHEARSE IT FIRST (mockup 124, phone 3). The Leader plays the other
// person, already set up from today's line and the focus's moves. One line,
// before and during the scene, says how. A finished rehearsal counts as
// practice, an outline block on its row. The scene runs on the practice
// lane as an ad hoc scene (POST /practice/rehearse with `adhoc`); its turns
// are polled like every other practice turn.

/* ------------------------------ the stickers ------------------------------ */

const SHAPES = [
  <circle key="c" className="sf" cx="10" cy="10" r="7.6" />,
  <rect key="r" className="sf" x="3" y="3" width="14" height="14" rx="4.2" />,
  <path key="t" className="sf" d="M10 3 L17.4 16.2 H2.6 Z" />,
  <path key="s" className="sf" d="M10 2.4 L12.3 7.6 L17.9 8.1 L13.6 11.8 L15 17.3 L10 14.4 L5 17.3 L6.4 11.8 L2.1 8.1 L7.7 7.6 Z" />,
  <path key="h" className="sf" d="M10 2.4 L16.6 6.2 V13.8 L10 17.6 L3.4 13.8 V6.2 Z" />,
];
const Stk = ({ i, out }) => <svg className={`stk${out ? ' out' : ''}`} viewBox="0 0 20 20" aria-hidden="true">{SHAPES[i % SHAPES.length]}</svg>;

/* -------------------------------- the face -------------------------------- */

const POSES = {
  calm: { ba: 0, by: 0, mw: 9, mc: 0, mo: 0, lean: 0 },
  press: { ba: 16, by: 2, mw: 6, mc: -2, mo: 0, lean: 0 },
  press2: { ba: 25, by: 3, mw: 5, mc: -4, mo: 0, lean: -4 },
  soft: { ba: -4, by: -6, mw: 13, mc: 9, mo: 0, lean: 0 },
};
const LVPOSE = ['calm', 'press', 'press2'];
function newFace() {
  return { cur: { ...POSES.calm }, v: { ba: 0, by: 0, mw: 0, mc: 0, mo: 0, lean: 0 }, tgt: { ...POSES.calm }, talking: false, raf: 0, draw: null };
}
function kick(f) {
  if (f.raf) return;
  let last = performance.now();
  const tick = (t) => {
    const d = Math.min(0.032, (t - last) / 1000); last = t; let busy = false;
    for (const k of ['ba', 'by', 'mw', 'mc', 'lean']) {
      f.v[k] += (220 * (f.tgt[k] - f.cur[k]) - 17 * f.v[k]) * d; f.cur[k] += f.v[k] * d;
      if (Math.abs(f.v[k]) > 0.05 || Math.abs(f.tgt[k] - f.cur[k]) > 0.05) busy = true;
    }
    if (f.talking) { f.cur.mo = 5 + 5 * Math.sin(t * 0.017); busy = true; } else {
      f.v.mo += (220 * (0 - f.cur.mo) - 17 * f.v.mo) * d; f.cur.mo += f.v.mo * d;
      if (Math.abs(f.cur.mo) > 0.05 || Math.abs(f.v.mo) > 0.05) busy = true;
    }
    f.draw?.();
    f.raf = busy ? requestAnimationFrame(tick) : 0;
  };
  f.raf = requestAnimationFrame(tick);
}
const pose = (f, name) => { f.tgt = { ...POSES[name] }; if (calm()) { f.cur = { ...f.tgt }; f.draw?.(); } else kick(f); };
const talk = (f, on) => { if (calm()) return; f.talking = on; if (on) kick(f); };

// the other person's face: its brows and mouth ride springs, it blinks now and then
function Face({ f }) {
  const svg = useRef(null);
  useLayoutEffect(() => {
    const s = svg.current;
    if (!s) return undefined;
    const b1 = s.querySelector('.b1'), b2 = s.querySelector('.b2'), mo = s.querySelector('.mo'), g = s.querySelector('.fg');
    f.draw = () => {
      const c = f.cur; const a = c.ba;
      b1.setAttribute('transform', `translate(0 ${f1(c.by)}) rotate(${f1(a)} 36 33)`);
      b2.setAttribute('transform', `translate(0 ${f1(c.by)}) rotate(${f1(-a)} 64 33)`);
      const mw = Math.max(1, c.mw), m = Math.max(0, c.mo);
      mo.setAttribute('d', `M${f1(50 - mw)} 70 Q50 ${f1(70 + c.mc)} ${f1(50 + mw)} 70 Q50 ${f1(70 + c.mc + m * 2)} ${f1(50 - mw)} 70 Z`);
      g.setAttribute('transform', `rotate(${f1(c.lean)} 50 50)`);
    };
    f.draw();
    let t = 0, u = 0;
    if (!calm()) {
      const blink = () => { t = setTimeout(() => { if (s.isConnected) { s.classList.add('blink'); u = setTimeout(() => s.classList.remove('blink'), 130); } blink(); }, 4000 + Math.random() * 2000); };
      blink();
    }
    return () => { clearTimeout(t); clearTimeout(u); if (f.draw) f.draw = null; };
  }, [f]);
  return (
    <svg ref={svg} className="face" viewBox="0 0 100 100" aria-hidden="true"><g className="fg">
      <path d="M50 5 C75 3 97 22 95 50 C99 77 74 97 50 95 C24 99 3 78 5 50 C1 23 26 7 50 5 Z" fill="#ffb3d9" stroke="#151517" strokeWidth="3.5" />
      <ellipse className="eye" cx="36" cy="47" rx="5.6" ry="7" fill="#151517" /><ellipse className="eye" cx="64" cy="47" rx="5.6" ry="7" fill="#151517" />
      <path className="b1" d="M26 33 L46 33" stroke="#151517" strokeWidth="4" strokeLinecap="round" /><path className="b2" d="M54 33 L74 33" stroke="#151517" strokeWidth="4" strokeLinecap="round" />
      <path className="mo" fill="#151517" stroke="#151517" strokeWidth="3.4" strokeLinejoin="round" strokeLinecap="round" />
    </g></svg>
  );
}

/* -------------------------------- the dial -------------------------------- */

// the pressure dial: drag along it (it snaps near a stop), or use the arrow keys
function Dial({ level, onLevel }) {
  const ref = useRef(null);
  const dragging = useRef(false);
  const lv = useRef(level);
  lv.current = level;
  const dW = () => Math.max(1, (ref.current?.clientWidth || 0) - 44);
  const posOf = (fr) => 22 + fr * dW();
  const paint = useCallback((fr) => {
    const d = ref.current;
    if (!d) return;
    d.querySelector('.kn').style.transform = `translateX(${f1(posOf(fr))}px)`;
    d.querySelector('.fl').style.transform = `scaleX(${f1(Math.max(0.001, fr) * 1000) / 1000})`;
  }, []);
  const layout = useCallback(() => {
    const d = ref.current;
    if (!d || !d.clientWidth) return;
    [...d.querySelectorAll('.sp')].forEach((e, i) => { e.style.left = `${posOf(i / 2)}px`; });
    [...d.querySelectorAll('.lb')].forEach((e, i) => { e.style.left = `${posOf(i / 2)}px`; });
    paint(lv.current / 2);
  }, [paint]);
  useLayoutEffect(() => {
    layout();
    const on = () => requestAnimationFrame(layout);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, [layout]);
  useLayoutEffect(() => { if (!dragging.current) paint(level / 2); }, [level, paint]);
  const down = (e) => {
    const d = ref.current;
    dragging.current = true; d.classList.add('drag');
    try { d.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
    const mv = (ev) => {
      const r = d.getBoundingClientRect(); let fr = Math.min(1, Math.max(0, (ev.clientX - r.left - 22) / dW()));
      const near = Math.round(fr * 2); if (Math.abs(fr - near / 2) < 0.15) fr += (near / 2 - fr) * 0.7;
      paint(fr); const n = Math.round(fr * 2); if (n !== lv.current) onLevel(n);
    };
    mv(e);
    const up = () => {
      dragging.current = false; d.classList.remove('drag');
      d.removeEventListener('pointermove', mv); d.removeEventListener('pointerup', up); d.removeEventListener('pointercancel', up);
      paint(lv.current / 2);
    };
    d.addEventListener('pointermove', mv); d.addEventListener('pointerup', up); d.addEventListener('pointercancel', up);
  };
  const key = (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { onLevel(Math.min(2, level + 1)); e.preventDefault(); }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { onLevel(Math.max(0, level - 1)); e.preventDefault(); }
  };
  return (
    <div className="dial" ref={ref} role="slider" tabIndex={0} aria-label="How hard" aria-valuemin={0} aria-valuemax={2} aria-valuenow={level} aria-valuetext={LEVELS[level]}
      onPointerDown={down} onKeyDown={key}>
      <div className="tr"><i className="fl" /></div><i className="sp" /><i className="sp" /><i className="sp" /><i className="kn" />
      {LEVELS.map((l, i) => <span key={l} className={`lb${i === level ? ' on' : ''}`}>{l}</span>)}
    </div>
  );
}

/* ------------------------------ his line in ------------------------------- */

function Compose({ onSend, busy, placeholder }) {
  const [v, setV] = useState('');
  const vr = useRef('');
  vr.current = v;
  const dict = useDictation(() => vr.current || '', (t) => setV(t), null);
  const send = () => { const t = v.trim(); if (!t || busy) return; if (dict.on) dict.toggle(); onSend(t); setV(''); };
  const has = !!v.trim();
  return (
    <div className="compose" style={{ margin: '0 0 -14px' }}>
      <textarea rows={1} value={v} placeholder={placeholder} aria-label={placeholder} onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
      {has || !dict.supported
        ? <button className="go" type="button" aria-label="Say it" disabled={!has || busy} onClick={send}><Send /></button>
        : <button className={`go${dict.on ? ' on' : ''}`} type="button" aria-label={dict.on ? 'Stop listening' : 'Speak your line'} aria-pressed={dict.on} onClick={dict.toggle}><Mic /></button>}
    </div>
  );
}

/* -------------------------------- the page -------------------------------- */

const HOW = ['Say it how you would at work.', 'Tap Ask the Leader if you get stuck.'];

export function RehearseBody({ data, onDone, onPage, mob, wide }) {
  const { g, undo, redo, fixture, load } = data;
  const m = rehearseModel(g);
  const face = useRef(null);
  if (!face.current) face.current = newFace();
  const F = face.current;
  const [step, setStep] = useState('setup');
  const [level, setLevel] = useState(1);
  const [more, setMore] = useState(false);
  const [turns, setTurns] = useState([]);       // { id, by: 'them'|'me', text, move, taken, fresh, stamp }
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [whisper, setWhisper] = useState(null); // { text } while Ask the Leader is up
  const [retried, setRetried] = useState(false);
  const [debrief, setDebrief] = useState(null);
  const [rcpt, setRcpt] = useState(null);       // { receiptId, off }
  const [flipped, setFlipped] = useState(false);
  const sess = useRef(null);
  const poller = useRef(null);
  const retryNext = useRef(false);
  const run = useRef(0);
  const seq = useRef(0);
  const stampFrom = useRef({});
  const talkRef = useRef(null);
  const askRef = useRef(null);
  const wRef = useRef(null);
  const wScrim = useRef(null);
  const wAnim = useRef(null);
  const bestRef = useRef(null);
  const pegsRef = useRef(null);

  useEffect(() => () => { poller.current?.cancel(); run.current++; cancelAnimationFrame(F.raf); F.raf = 0; }, [F]);
  useEffect(() => { pose(F, step === 'debrief' ? 'soft' : LVPOSE[level]); }, [F, step, level]);

  const nextId = () => `t${++seq.current}`;
  const addTurn = (t, animate = true) => {
    setTurns((ts) => [...ts, { id: nextId(), fresh: animate && !calm(), stamp: animate && !calm(), ...t }]);
    if (t.by === 'them' && animate) {
      pose(F, t.soft ? 'soft' : LVPOSE[level]); talk(F, true);
      setTimeout(() => talk(F, false), Math.min(2000, 60 * String(t.text).length));
    }
  };
  // the newest turn stays in view
  useLayoutEffect(() => { const el = talkRef.current?.lastElementChild; el?.scrollIntoView?.({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' }); }, [turns.length]);

  // one job, polled like every practice turn; the partner's words arrive whole
  const pollTurn = (jobId) => new Promise((resolve, reject) => {
    const conn = getConnection();
    poller.current?.cancel();
    poller.current = pollJob(() => api.claudeCodeJob(conn, jobId), {
      intervalMs: 700, timeoutMs: 3 * 60_000,
      onReady: (job) => resolve(job.result || {}),
      onError: (msg) => reject(new Error(msg)),
    });
  });
  const movesHit = (r) => (r?.notes?.moves || []).filter((x) => x && x.hit && x.name).map((x) => x.name);
  const moveIndex = (name) => (m?.moves || []).findIndex((x) => x.toLowerCase() === String(name).toLowerCase());

  const start = async (lv = level) => {
    if (!m) return;
    const me = ++run.current;
    setStep('scene'); setTurns([]); setErr(null); setRetried(false); setDebrief(null); setRcpt(null); setFlipped(false);
    retryNext.current = false; sess.current = null;
    pose(F, LVPOSE[lv]);
    if (fixture) {
      sess.current = { fx: 1 };
      await wait(450);
      if (me === run.current) addTurn({ by: 'them', text: FIXTURE_SCENE.turns[0] });
      return;
    }
    setBusy(true);
    try {
      const conn = getConnection();
      const r = await api.practiceRehearseAdhoc(conn, { who: m.who, want: m.want, pressure: lv, moves: m.moves, focusId: m.focusId });
      sess.current = { id: r.sessionId };
      const res = await pollTurn(r.jobId);
      if (me !== run.current) return;
      const text = stripPracticeDirective(res.text || '');
      if (text) addTurn({ by: 'them', text });
    } catch (e) {
      if (me === run.current) setErr(`The scene could not start: ${plainCause(e)}`);
    } finally { if (me === run.current) setBusy(false); }
  };

  const say = async (text) => {
    if (!sess.current || busy) return;
    const me = run.current;
    const retry = retryNext.current;
    retryNext.current = false;
    setErr(null);
    if (fixture) {
      const mv = FIXTURE_SCENE.moveFor(text);
      addTurn({ by: 'me', text, move: mv && moveIndex(mv) >= 0 ? mv : null });
      sess.current.fx++;
      setBusy(true);
      await wait(1350);
      setBusy(false);
      if (me !== run.current) return;
      const nxt = retry ? FIXTURE_SCENE.turns[3] : FIXTURE_SCENE.turns[Math.min(sess.current.fx - 1, 2)];
      addTurn({ by: 'them', text: nxt, soft: retry });
      return;
    }
    const id = nextId();
    setTurns((ts) => [...ts, { id, by: 'me', text, fresh: !calm() }]);
    setBusy(true);
    try {
      const conn = getConnection();
      const r = await api.practiceRehearse(conn, retry ? { sessionId: sess.current.id, text, retry: true } : { sessionId: sess.current.id, text });
      const res = await pollTurn(r.jobId);
      if (me !== run.current) return;
      const hit = movesHit(res).find((n) => moveIndex(n) >= 0);
      if (hit) setTurns((ts) => ts.map((t) => (t.id === id ? { ...t, move: hit, stamp: !calm() } : t)));
      const reply = stripPracticeDirective(res.text || '');
      if (reply) addTurn({ by: 'them', text: reply, soft: retry });
      if (res.sceneOver || res.notes?.sceneOver) end();
    } catch (e) {
      if (me === run.current) setErr(`That line did not reach the scene: ${plainCause(e)}`);
    } finally { if (me === run.current) setBusy(false); }
  };

  /* Ask the Leader: white on ink, over a 60% scrim, rising from the button and returning to it */
  const wTravel = () => {
    const b = askRef.current?.getBoundingClientRect(), w = wRef.current?.getBoundingClientRect();
    return b && w ? (b.top + b.height / 2) - (w.top + w.height / 2) : 0;
  };
  const wOpen = !!whisper;
  useLayoutEffect(() => {
    if (!wOpen || calm() || !wRef.current) return;
    wAnim.current?.cancel();
    wAnim.current = wRef.current.animate([{ transform: `translateY(${f1(wTravel())}px) scale(.5)`, opacity: 0 }, { transform: 'none', opacity: 1 }], SP.sheet);
    wScrim.current?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: 'ease-out' });
  }, [wOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  const askLeader = async () => {
    if (!sess.current || whisper) return;
    onPage?.('whisper');
    if (fixture) { setWhisper({ text: FIXTURE_SCENE.hint }); return; }
    setWhisper({ text: null });
    try {
      const conn = getConnection();
      // the hint comes back in the answer itself: there is no job to poll,
      // and a partner turn still on its way keeps its own poller
      const r = await api.practiceRehearse(conn, { sessionId: sess.current.id, ask: true });
      const text = stripPracticeDirective(String(r?.hint || ''));
      setWhisper((w) => (w ? { ...w, text: text || 'He had nothing to add. Carry on.' } : w));
    } catch (e) {
      setWhisper((w) => (w ? { ...w, text: null, err: plainCause(e) } : w));
    }
  };
  const closeWhisper = useCallback(() => {
    const w = wRef.current;
    if (!w || calm()) { setWhisper(null); return; }
    wAnim.current?.cancel();
    const me = w.animate([{ transform: 'none', opacity: 1 }, { transform: `translateY(${f1(wTravel())}px) scale(.5)`, opacity: 0 }], { ...LEAVE, fill: 'forwards' });
    wAnim.current = me;
    wScrim.current?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: 'ease-in', fill: 'forwards' });
    me.onfinish = () => { if (wAnim.current === me) setWhisper(null); };
  }, []);
  // the whisper is a history level: Back (or the edge swipe) closes it
  useEffect(() => {
    if (!whisper) return undefined;
    const on = () => { if (!window.history.state?.leaderStack?.includes('whisper')) closeWhisper(); };
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, [whisper, closeWhisper]);
  const backToScene = () => { if (window.history.state?.leaderStack?.includes('whisper')) window.history.back(); else closeWhisper(); };

  /* Try again: his last line is struck and taken back; the next one replaces it */
  const tryAgain = async () => {
    if (retried || busy) return;
    const idx = turns.map((t) => t.by).lastIndexOf('me');
    if (idx < 0) return;
    setRetried(true);
    setTurns((ts) => ts.map((t, i) => (i === idx ? { ...t, taken: true, move: null } : t)));
    retryNext.current = true;
    const me = run.current;
    await wait(950);
    if (me !== run.current) return;
    setTurns((ts) => ts.slice(0, idx + 1));
    pose(F, LVPOSE[level]);
    if (fixture) say('If we split, neither gets finished. I can give you the front half done by nine.');
  };

  const end = async () => {
    if (!sess.current) return;
    const me = ++run.current;
    poller.current?.cancel();
    // where each move's sticker is now, so it can fly into the debrief
    const from = {};
    talkRef.current?.querySelectorAll('.mv').forEach((mv) => { const sv = mv.querySelector('.stk'); if (sv) from[mv.dataset.m] = sv.getBoundingClientRect(); });
    stampFrom.current = from;
    setErr(null);
    if (fixture) {
      setStep('debrief');
      // the scripted debrief credits only the moves he actually used in this scene
      const used = new Set(turns.filter((t) => t.by === 'me' && t.move && !t.taken).map((t) => t.move));
      setDebrief({ ...FIXTURE_SCENE.debrief, landed: FIXTURE_SCENE.debrief.landed.filter((l) => used.has(l.move)) });
      setRcpt({ receiptId: 'fx-reh', off: false });
      return;
    }
    setBusy(true);
    setStep('ending');
    try {
      const conn = getConnection();
      const r = await api.practiceRehearse(conn, { sessionId: sess.current.id, end: true });
      const res = await pollTurn(r.jobId);
      if (me !== run.current) return;
      const d = res.debrief && typeof res.debrief === 'object' ? res.debrief : null;
      if (!d) { setStep('scene'); setErr(stripPracticeDirective(res.text || '') || 'The debrief did not come back as a receipt, so nothing was filed. End the scene again to retry.'); return; }
      setDebrief(d);
      const rc = res.tryReceiptId || res.leaderTry?.receiptId || null;
      setRcpt(rc ? { receiptId: rc, off: false } : null);
      setStep('debrief');
      load();
    } catch (e) {
      if (me === run.current) { setStep('scene'); setErr(`The debrief could not be written: ${plainCause(e)}`); }
    } finally { if (me === run.current) setBusy(false); }
  };

  // the strongest line steps in word by word; each move that landed flies from where it was stamped
  useLayoutEffect(() => {
    if (step !== 'debrief') return;
    const ws = [...(bestRef.current?.children || [])];
    if (calm()) ws.forEach((w) => w.classList.add('on'));
    else requestAnimationFrame(() => requestAnimationFrame(() => ws.forEach((w) => w.classList.add('on'))));
    if (calm()) return;
    pegsRef.current?.querySelectorAll('li.hit').forEach((li) => {
      const sv = li.querySelector('.stk'); const a = stampFrom.current[li.dataset.m];
      if (!sv || !a) return;
      const r = sv.getBoundingClientRect();
      sv.animate([{ transform: `translate(${f1(a.left - r.left)}px,${f1(a.top - r.top)}px) rotate(-4deg)` }, { transform: 'rotate(-4deg)' }], { ...SP.fly, delay: 300, fill: 'backwards' });
    });
  }, [step]);

  // the receipt's Undo, and after it Redo (the mockup's toggle): Redo puts
  // back exactly the block the Undo took off
  const [rcptBusy, setRcptBusy] = useState(false);
  const toggleRcpt = async () => {
    if (!rcpt || rcptBusy) return;
    setRcptBusy(true); setErr(null);
    try {
      if (rcpt.off) await redo(rcpt.receiptId); else await undo(rcpt.receiptId);
      setRcpt((r) => (r ? { ...r, off: !r.off } : r));
    } catch (e) { setErr(plainCause(e)); } finally { setRcptBusy(false); }
  };

  if (!m) {
    return (
      <>
        <div className="cap" style={{ '--h': 'var(--them)' }}><span className="strand">Rehearse</span><h3 className="hl disp">Nobody to play yet</h3></div>
        <div className="bd plain"><p>Today{'’'}s line has no one to rehearse with.</p><small>The Leader sets up a scene with the line each morning.</small></div>
      </>
    );
  }

  const capFace = <span className="fc"><Face f={F} /></span>;
  const cap = step === 'setup' ? (
    <div className="cap" style={{ '--h': 'var(--them)' }}>
      <div className="capface">{capFace}<div><span className="strand">Rehearse with</span><h3 className="hl disp">{m.heading}</h3>{m.role && <span className="role">{m.role}</span>}</div></div>
    </div>
  ) : (
    <div className="cap small" style={{ '--h': 'var(--them)', paddingBottom: '18px' }}>
      <div className="capface sm">{capFace}<div><h3 className="hl disp">{step === 'debrief' ? 'How it went' : m.heading}</h3>{step === 'debrief' && <span className="role">With {m.name}</span>}</div>{step !== 'debrief' && <span className="lvl">{LEVELS[level]}</span>}</div>
    </div>
  );

  const errLine = err ? <p className="err" role="alert">{err}</p> : null;

  if (step === 'setup') {
    return (
      <>
        {cap}
        <div className="bd">
          <div className="kv">
            <div><span className="lab">You want</span><p className="v">{m.want}</p><p className="from">{m.from}</p></div>
            {m.moves.length > 0 && <div><span className="lab">Moves to use</span><ul className="moves">{m.moves.map((x, i) => <li key={x}><Stk i={i} /><span>{x}</span></li>)}</ul></div>}
            <div><span className="lab">How hard</span><Dial level={level} onLevel={setLevel} /><p className="dialline">{LEVEL_LINES[level]}</p></div>
          </div>
          <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <p className="how" style={{ margin: '0 0 6px' }}>{HOW[0]}<br />{HOW[1]}</p>
            <button className="btn pri" type="button" onClick={() => start()}>Start</button>
            <button className="tlink" type="button" aria-expanded={more} style={{ alignSelf: 'center' }} onClick={() => setMore((x) => !x)}>More ways to practise</button>
            <p className="foot" hidden={!more} style={{ textAlign: 'center' }}>Also here: Test an idea, and Drill a skill.</p>
            {errLine}
          </div>
        </div>
      </>
    );
  }

  if (step === 'debrief' && debrief) {
    const B = debrief;
    const landed = Array.isArray(B.landed) ? B.landed : [];
    const list = m.moves.length ? m.moves : [...landed.map((l) => l.move), ...(B.missed || []).map((x) => x.move)].filter(Boolean);
    const best = String(B.best || '').replace(/^["“]|["”]$/g, '');
    return (
      <>
        {cap}
        <div className="bd">
          {best && (
            <div className="sayc" style={{ background: `var(--${m.strand})` }}>
              <span className="lab">Your strongest line</span>
              <p className="best disp" ref={bestRef}>{best.split(' ').map((w, i) => <span key={`${w}-${i}`} className="w" style={{ transitionDelay: `${i * 40}ms` }}>{w} </span>)}</p>
              {B.why && <p className="bestwhy">{B.why}</p>}
            </div>
          )}
          {list.length > 0 && (
            <div>
              <span className="lab">What landed</span>
              <ul className="pegs" ref={pegsRef}>{list.map((name, mi) => {
                const hit = landed.find((l) => String(l.move).toLowerCase() === String(name).toLowerCase());
                return hit
                  ? <li key={name} className="hit" data-m={name}><Stk i={mi} /><b>{name}</b><q>{String(hit.quote || '').replace(/^["“]|["”]$/g, '')}</q></li>
                  : <li key={name} data-m={name}><Stk i={mi} out /><b>{name}</b><small>Not used this time</small></li>;
              })}</ul>
            </div>
          )}
          {B.held && (
            <button className="flip" type="button" aria-pressed={flipped} onClick={() => setFlipped((x) => !x)}>
              <span className="in3"><span className="f"><b>What they were holding back</b><small>Tap to turn it over</small></span><span className="bk"><span className="lab">What they were holding back</span><p>{B.held}</p></span></span>
            </button>
          )}
          {B.work && <div><span className="lab">Try next time</span><p className="nextl">{B.work}</p></div>}
          {rcpt && (
            <div className="rcpt"><Blk s={m.strand} k="reh" /><p>{rcpt.off ? 'Taken off your row. ' : `Added to ${m.strandName} as a rehearsal. `}<button className="tlink" type="button" disabled={rcptBusy} onClick={toggleRcpt}>{rcpt.off ? 'Redo' : 'Undo'}</button></p></div>
          )}
          {errLine}
          <div className="acts" style={{ marginTop: 'auto' }}>
            <button className="btn pri" type="button" onClick={onDone}>Done</button>
            <button className="btn" type="button" onClick={() => { setLevel(2); start(2); }}>Run it again, tougher</button>
          </div>
        </div>
      </>
    );
  }

  // the scene
  return (
    <>
      {cap}
      <div className="bd">
        <div className="talk" ref={talkRef}>
          {turns.map((t) => {
            const mi = t.move ? moveIndex(t.move) : -1;
            return (
              <div key={t.id} className={`tu${t.fresh ? ' in' : ''}`}>
                {t.by === 'them'
                  ? <div className="msg them">{t.text}</div>
                  : <>
                    <div className={`msg mine${t.taken ? ' taken' : ''}`}>{t.text}</div>
                    {mi >= 0 && <div className={`mv${t.stamp ? ' stamp' : ''}`} data-m={t.move}><Stk i={mi} /><span>{t.move}</span></div>}
                  </>}
              </div>
            );
          })}
          {busy && step === 'scene' && <div className="tu"><div className="msg them typing" aria-label={`${m.name} is answering`}>{'…'}</div></div>}
          {step === 'ending' && <p className="how" role="status">The Leader is writing how it went.</p>}
        </div>
        <p className="how" style={{ margin: 'auto 0 -14px' }}>{HOW[0]}<br />{HOW[1]}</p>
        {step === 'scene' && <Compose onSend={say} busy={busy || !sess.current} placeholder={`Say it to ${m.name}`} />}
        {errLine}
        <div className="ctl" style={{ marginTop: 0 }}>
          <button className="btn" type="button" ref={askRef} disabled={!sess.current || step !== 'scene'} onClick={askLeader}>Ask the Leader</button>
          {!retried && <button className="btn" type="button" disabled={busy || step !== 'scene' || !turns.some((t) => t.by === 'me')} onClick={tryAgain}>Try again</button>}
          <button className="btn pri" type="button" disabled={step !== 'scene' || !sess.current} onClick={end}>End scene</button>
        </div>
      </div>
      {whisper && (
        <Layer>
          <div className={`nvlead over${mob ? ' mob' : ''}${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-label="The Leader" style={{ position: 'fixed', inset: 0, zIndex: 82, background: 'transparent' }}>
            <div className="scrim" ref={wScrim} data-edge-close="" onClick={backToScene} />
            <div className="whisper" ref={wRef}>
              <span className="who">The Leader, out of the scene</span>
              {whisper.text ? <p>{whisper.text}</p> : whisper.err ? <p className="wait">{whisper.err}</p> : <p className="wait">He is thinking about it{'…'}</p>}
              <button className="tlink" type="button" onClick={backToScene}>Back to the scene</button>
            </div>
          </div>
        </Layer>
      )}
    </>
  );
}
