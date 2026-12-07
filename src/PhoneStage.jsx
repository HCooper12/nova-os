import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { StageCard } from './StageCard.jsx';
import { SafeVisual } from './SafeVisual.jsx';
import { StageForm, Swap } from './StageForms.jsx';
import { CodeBody } from './NovaMac.jsx';
import { stageForm, proposalCard, panelShape } from './stageFormFacts.js';
import { stagePanels, followUp, newPanels, twinScale } from './stagePanels.js';
import { stageArrive, stageEyebrow, stageHue } from './wallFacts.js';
import { codePanels, sentencesOf, coveredByCode, dockOrder, liveDock, panelHead } from './novaMacFacts.js';
import { clockNow } from './speechClock.js';
import { islandShown, subscribeIslandShown, dismissIsland } from './island.js';
import { AlertCard } from './AlertCard.jsx';
import { holdLazy } from './lazyHold.js';
import { PH, phoneGeometry, phoneOrder, railX, phoneColumns, openTop, capSentence, phoneFace, countWords, enlargeTo, sideBySide } from './phoneStageFacts.js';
import './novaPhone.css';

// THE LIVING STAGE ON THE PHONE (10 Nov 2026) — mockup 114's phone (`.ph`,
// "The same moment on the phone"), approved in his words: "Yes, it looks
// excellent". The Mac's stage (src/NovaMac.jsx) and this one show the same
// panels from the same card data (src/stagePanels.js), in the same forms
// (src/StageForms.jsx); only where they sit differs:
//   rest      the clock, the date, a few chips; the composer at the foot
//   speaking  one panel per sentence: the newest leaves the core and lands
//             large (the hero); the earlier ones wait below as small copies
//             of the real panel, newest first, the next cut at the edge
//   held      when Nova stops (600 ms after the voice), or on a tap of
//             "See all", the core shrinks and every panel deals out into two
//             columns; "Show latest" brings the hero back
//   open      a tap on any panel opens it full size over a dimmed stage
// The core itself is NovaStage's real core (his one exemption: Nova keeps
// his own icon); this layer only tells it when to shrink. Every number is
// the mockup's (src/phoneStageFacts.js). Transform and opacity only; reduced
// motion swaps every move for a short fade (novaPhone.css).

// a panel with a twin is drawn to the twin's scale (src/stagePanels.js twinScale)
const shownCard = (p) => (p?.twin ? twinScale(p.card, p.twin)[0] : p?.card);
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const cssv = (n) => (typeof document === 'undefined' ? '' : getComputedStyle(document.documentElement).getPropertyValue(n).trim());
const todayIso = () => { const t = new Date(); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; };
const minutesNow = () => { const t = new Date(); return t.getHours() * 60 + t.getMinutes(); };
const Gl = ({ d }) => <svg className="ic" viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;
const X_D = 'M6 6l12 12M18 6 6 18';

// THE PANELS THE ANSWER RAISED, in the order they came up: the Mac's own
// rules (NovaMac.jsx), for the phone. The briefing's beats and an answer's
// glass accumulate while one mode speaks; once it is over the line's settled
// panels stand; code's panels (his week, a brief, the day) rise with the
// sentence that names them; a new question clears it all.
function usePhonePanels(T, S, said, gone, faceRef) {
  const speaking = S.key === 'speaking';
  const lastNova = useMemo(() => [...T.lines].reverse().find((m) => m.who === 'nova' && !m.streaming && !m.glassLine) || null, [T.lines]);
  const askedText = useMemo(() => [...T.lines].reverse().find((m) => m.who === 'you')?.text || '', [T.lines]);
  // code's panels only for an answer that arrived while this page was open
  const mountedAt = useRef(lastNova?.at ?? null);
  const [freshAt, setFreshAt] = useState(null);
  useEffect(() => {
    if (lastNova?.at != null && lastNova.at !== mountedAt.current && lastNova.at !== freshAt) setFreshAt(lastNova.at);
  }, [lastNova?.at]); // eslint-disable-line react-hooks/exhaustive-deps
  const fresh = freshAt != null && lastNova?.at === freshAt ? lastNova : null;
  const code = useMemo(() => (fresh ? codePanels({
    question: askedText, answer: fresh.text || '', week: T.week, inbox: T.inbox,
    briefIds: fresh.briefIds, proposal: fresh.proposal, events: T.calendarEvents, steps: T.macSteps, at: fresh.at,
  }) : []), [fresh, askedText, T.week, T.inbox, T.calendarEvents, T.macSteps]);
  const wantsCal = !!fresh?.proposal?.recordId && T.calendarEvents == null;
  useEffect(() => { if (wantsCal) T.loadCalendar?.(); }, [wantsCal]); // eslint-disable-line react-hooks/exhaustive-deps
  const sents = useMemo(() => sentencesOf(fresh?.text || ''), [fresh?.text]);
  const [sayIdx, setSayIdx] = useState(-1);
  useEffect(() => {
    if (!speaking || !sents.length) { setSayIdx(-1); return undefined; }
    const norm = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 28);
    const tick = () => {
      const now = clockNow();
      const started = said.filter((x) => Number.isFinite(x.at) && x.at <= now);
      const last = started[started.length - 1];
      if (!last) { setSayIdx(-1); return; }
      const k = sents.findIndex((x) => norm(x) && (norm(last.text).startsWith(norm(x).slice(0, 18)) || norm(x).startsWith(norm(last.text).slice(0, 18))));
      setSayIdx(k >= 0 ? k : Math.min(sents.length - 1, started.length - 1));
    };
    tick();
    const id = setInterval(tick, 150);
    return () => clearInterval(id);
  }, [speaking, sents, said]);
  const codeNow = speaking ? code.filter((p) => p.sentence <= sayIdx) : code;

  const [answer, setAnswer] = useState({ panels: [], from: null, mode: null });
  const liveSig = T.stage ? `${T.stage.key}|${(T.stage.rail || []).length}` : '';
  const live = T.stage ? liveDock(T.stage, Infinity) : null;
  const liveMode = T.stage ? (String(T.stage.key || '').startsWith('stage:') ? 'brief' : 'glass') : null;
  const liveRef = useRef(live);
  liveRef.current = live;
  const liveModeRef = useRef(liveMode);
  liveModeRef.current = liveMode;
  useEffect(() => {
    if (!liveSig) return;
    const l = liveRef.current;
    const mode = liveModeRef.current;
    setAnswer((a) => ({ panels: dockOrder([...((a.from === 'live' || a.from === 'answer') && a.mode === mode ? a.panels.map((p) => p.card) : []), ...l.panels.map((p) => p.card)], Infinity), from: 'live', mode }));
  }, [liveSig]);
  const panelsNow = answer.from === 'live' && live ? answer.panels.map((p) => live.panels.find((q) => q.key === p.key) || p) : answer.panels;
  const wasSpeaking = useRef(speaking);
  useEffect(() => {
    if (wasSpeaking.current && !speaking) {
      const kept = lastNova?.settled?.panels;
      setAnswer((a) => (kept?.length ? { panels: dockOrder(kept, Infinity), from: 'answer', mode: a.mode } : a.panels.length ? { ...a, from: 'answer' } : a));
    }
    wasSpeaking.current = speaking;
  }, [speaking, lastNova]);
  // a new question clears the stage (the reply window's listening does not)
  // A FOLLOW-UP CHANGES THE SAME PANEL IN PLACE (mockup 126, slice 2): while
  // he is answered, the board that was up is HELD as it stood (its face, the
  // panel he enlarged). When the answer's first panel is the same panel as
  // one up (src/stagePanels.js followUp: same kind, same name), that panel
  // changes where it is and keeps what it showed as its twin; anything else
  // (another panel, no panel once he is spoken to, the turn ending) clears
  // the stage as before.
  const wasTurn = useRef(S.key);
  const [turnId, setTurnId] = useState(0);
  const [hold, setHold] = useState(null);   // { base: [{ key, card, twin? }], face, matched }
  const boardNow = useRef([]);
  useEffect(() => {
    if (S.key === 'thinking' && wasTurn.current !== 'thinking') {
      setAnswer({ panels: [], from: null, mode: null });
      setFreshAt(null);
      mountedAt.current = lastNova?.at ?? null;
      const up = boardNow.current;
      if (up.length) setHold({ base: up, face: faceRef?.current || null, matched: false });
      else { setHold(null); setTurnId((n) => n + 1); }
    }
    wasTurn.current = S.key;
  }, [S.key]); // eslint-disable-line react-hooks/exhaustive-deps

  const allModel = panelsNow.filter((p) => !code.some((c) => c.key === p.key) && !coveredByCode(p.card, code));
  const stageProposal = (!speaking || !!(T.stage?.total && T.stage.n >= T.stage.total)) ? (lastNova?.proposal || null) : null;
  const stageIn = {
    lookup: T.lookup?.cards || [],
    model: [...codeNow.map((c) => ({ key: c.key, card: c })), ...allModel],
    proposal: stageProposal && !code.some((c) => c.macKind === 'calendar') ? proposalCard(stageProposal, (T.inbox || []).find((r) => r.id === stageProposal.recordId) || null) : null,
  };
  const fresh_ = stagePanels({ ...stageIn, gone });
  // the held board, with the follow-up's panel changed in place
  const came = hold ? newPanels(hold.base, fresh_) : [];
  const merged = hold ? (followUp(hold.base, came) || hold.base) : null;
  const list = hold ? merged.filter((p) => !gone.has(p.key)) : fresh_;
  const cameSig = came.map((p) => p.key).join('|');
  const clearNow = () => { setHold(null); setTurnId((n) => n + 1); };
  useEffect(() => {
    if (!hold) return undefined;
    if (came.length) {
      if (followUp(hold.base, came)) { if (!hold.matched) setHold((h) => (h ? { ...h, matched: true } : h)); }
      else if (!hold.matched) clearNow();
      return undefined;
    }
    if (hold.matched) return undefined;
    // spoken to with nothing to show, or the turn over without a panel: as before
    if (speaking) { const id = setTimeout(clearNow, 700); return () => clearTimeout(id); }
    if (S.key !== 'thinking' && S.key !== 'hearing') clearNow();
    return undefined;
  }, [hold, cameSig, speaking, S.key]); // eslint-disable-line react-hooks/exhaustive-deps
  // WHAT HE PUT AWAY, the one put away last first, for "bring back the chart":
  // the panels the stage would draw but for the put-away filter, so one whose
  // data has since gone is never offered back
  const away = (() => {
    if (!gone.size) return [];
    const all = new Map(stagePanels(stageIn).map((p) => [p.key, p]));
    return [...gone].reverse().map((k) => all.get(k)).filter(Boolean);
  })();
  // the order they came up (one put away keeps its place; a new question starts again)
  const keys = list.map((p) => p.key).join('|');
  const [arrivals, setArrivals] = useState([]);
  useEffect(() => { setArrivals([]); }, [turnId]);
  useEffect(() => {
    const ks = keys ? keys.split('|') : [];
    setArrivals((a) => {
      const have = new Set(ks);
      const kept = a.filter((e) => have.has(e.key));
      const base = kept.length === a.length ? a : kept;
      return stageArrive(base, ks, base.reduce((m, e) => Math.max(m, e.sent + 1), 0));
    });
  }, [keys]);
  const byKey = new Map(list.map((p) => [p.key, p]));
  boardNow.current = list.map((p) => ({ key: p.key, card: p.card, ...(p.twin ? { twin: p.twin } : {}) }));
  // each with the shape and the name it is drawn with, so "the steps ring"
  // and "the steps line" find the panel he sees (src/glassVoice.js matchPanel)
  const ordered = arrivals.map((e) => byKey.get(e.key)).filter(Boolean).map((p) => ({ ...p, shape: panelShape(p.card), tag: stageEyebrow(p.card, { today: todayIso() }).tag || '' }));
  return { ordered, away, proposal: lastNova?.proposal || null, fresh, turnId, holdFace: hold ? hold.face : null };
}

// ONE PANEL, in mockup 114's grammar (.pnl): the square tag and the subject
// in its hue, the scope on the right, the serif claim, then its form
function PhonePanel({ card, still = false, open = false, decide = null, T = null, onDiscuss = null, refFn = null }) {
  const e = stageEyebrow(card, { today: todayIso() });
  const hue = stageHue(card, panelHead(card).hue);
  const form = card.macKind ? null : stageForm(card, { now: minutesNow() });
  return (
    <div ref={refFn} className="nv-ph-pnl" style={{ '--h': hue }}>
      <div className="peye"><i className="ptag" /><em>{e.tag}</em>{e.meta ? <i className="pmeta"><Swap text={e.meta} /></i> : null}</div>
      {e.title && <div className="ptitle"><Swap text={e.title} /></div>}
      <SafeVisual what="nova-phone-panel" resetKey={`${card.key || e.tag}:${open ? 1 : 0}`}>
        {card.macKind ? <CodeBody c={card} open={open} still={still} proposal={null} onRecord={T?.openRecord} onUndo={null} />
          : form?.form ? <StageForm f={form} still={still} decide={decide} onDiscuss={onDiscuss} records={T?.inbox || null} onRecordAct={open ? T?.inboxAct : null} />
            : <div className="pbody"><StageCard card={{ ...card, label: '', compact: !open }} face="summary" /></div>}
      </SafeVisual>
    </div>
  );
}

// THE HERO IN ITS ROOM (his real Pull A has eight lifts; the mockup's has
// four): a panel taller than the room between the caption and the count row
// keeps the mockup's full width and is cut at the room's foot under a fade,
// the way the rail's small copies end; the whole of it is one tap away,
// opened full size
function HeroFit({ children }) {
  const ref = useRef(null);
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    const box = el?.parentElement?.parentElement;
    if (!el || !box) return undefined;
    const run = () => {
      const inner = el.firstElementChild;
      const h = inner ? inner.offsetHeight : 0;
      const r = box.clientHeight;
      const next = h > r && r > 0 ? r : 0;
      setRoom((x) => (x === next ? x : next));
    };
    run();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(run);
    ro?.observe(el.firstElementChild || el);
    ro?.observe(box);
    return () => ro?.disconnect();
  }, []);
  return <div ref={ref} className={`nv-ph-fit${room ? ' cut' : ''}`} style={room ? { maxHeight: room } : undefined}>{children}</div>;
}

const dateLine = (d) => `${d.toLocaleDateString('en-AU', { weekday: 'long' })} ${d.getDate()} ${d.toLocaleDateString('en-AU', { month: 'long' })}`;
function useMinute() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let id = 0;
    const arm = () => { const n = new Date(); id = setTimeout(() => { setNow(new Date()); arm(); }, (60 - n.getSeconds()) * 1000 - n.getMilliseconds() + 20); };
    arm();
    return () => clearTimeout(id);
  }, []);
  return now;
}

/**
 * The phone's stage layer. `st` is the state in words (stageState), `close`
 * the brief's waiting question (it takes the chips' place at rest), `core`
 * the real core's element (told when to shrink), `glassRef` the glass's voice
 * door (src/glassVoice.js).
 */
export function PhoneStage({ T, S: S0, st, said, close = null, core = null, glassRef = null, outerGlass = null, asks = [] }) {
  // WRITING IT DOWN IS NOT A NEW TURN (23 Nov 2026, mockup 126). On his iPhone
  // the Mac writes his words down after he stops ("Writing it down", which
  // stateOf files under thinking), and only then is there anything to send.
  // Read as thinking, it cleared the board and dropped the dealt face before
  // "make that bigger" could reach it. Here it is its own state: the board
  // stays as it is until a question has really been asked.
  // A LINE THE GLASS SAYS IS NOT AN ANSWER (mockup 126 state 8): while Nova
  // says "There's no map up." the board stays dealt, nothing is lit or raised
  // as a hero, and the line stands under the core
  const lastLine = T.lines[T.lines.length - 1] || null;
  const glassSays = !!(lastLine && lastLine.who === 'nova' && lastLine.glassLine);
  const S = S0.hearing ? { ...S0, key: 'hearing' } : S0.key === 'speaking' && glassSays ? { ...S0, key: 'turn' } : S0;
  const speaking = S.key === 'speaking';
  const turning = S.key === 'listening' || S.key === 'hearing' || S.key === 'thinking' || speaking;
  const [gone, setGone] = useState(() => new Set());
  const faceRef = useRef(null);
  const { ordered, away, proposal, turnId, holdFace } = usePhonePanels(T, S, said, gone, faceRef);
  const [view, setView] = useState(() => ({ w: typeof window === 'undefined' ? 402 : window.innerWidth, h: typeof window === 'undefined' ? 874 : window.innerHeight }));
  useEffect(() => {
    const on = () => setView({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  const g = phoneGeometry(view.w, view.h);

  // while he is spoken to, the history above waits to draw its heavy parts
  // (src/LazyMount.jsx): they cost the stage its frames
  useEffect(() => { holdLazy(turning); }, [turning]);
  useEffect(() => () => holdLazy(false), []);

  // the voice has stopped long enough: everything deals out (mockup: 600 ms)
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (speaking || S.key === 'thinking') { setHeld(false); return undefined; }
    const id = setTimeout(() => setHeld(true), PH.dealAfter);
    return () => clearTimeout(id);
  }, [speaking, S.key]);
  const [forced, setForced] = useState(null);
  const [openKey, setOpenKey] = useState(null);
  useEffect(() => { setForced(null); setOpenKey(null); }, [turnId]);
  // asleep: the stage clears to the core (his yes, 8 Nov)
  useEffect(() => { if (T.standby) setGone((x) => new Set([...x, ...ordered.map((p) => p.key)])); }, [T.standby]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (S.key === 'thinking') setGone(new Set()); }, [S.key]);

  const shown = ordered.length;
  // a held board keeps the face it had while he is answered (a follow-up
  // changes it in place, mockup 126); his own tap on the count row still wins
  const face = phoneFace({ turning, speaking, panels: shown, forced: forced || holdFace, held });
  faceRef.current = face;
  const all = face === 'all';
  const { hero: heroKey, rail } = phoneOrder(ordered.map((p) => p.key));
  const hero = heroKey ? ordered[ordered.length - 1] : null;
  const words = countWords(face, shown);

  // NOTHING ON THE STAGE BUT THE PANELS (his call on the Mac, 8 Nov: "I
  // don't like that notification pop up on the same page"): while the answer's
  // panels are up the island's notices stay off this page (novaMac.css)
  const panelsUp = shown > 0;
  useEffect(() => {
    const r = document.documentElement;
    if (panelsUp) r.setAttribute('data-nova-wall', '1'); else r.removeAttribute('data-nova-wall');
    return () => r.removeAttribute('data-nova-wall');
  }, [panelsUp]);

  // the core shrinks while everything is dealt out (mockup .ph.all .ph-core)
  useEffect(() => { if (core) core.toggleAttribute('data-ph-all', all); }, [core, all]);
  useEffect(() => () => core?.removeAttribute('data-ph-all'), [core]);

  // the caption: the sentence being said; once he has been answered, the
  // last one stays (the mockup's held frame)
  const capNow = speaking ? capSentence(T.stage?.line) : null;
  const lastCap = useRef(null);
  if (capNow) lastCap.current = capNow;
  if (!shown && !turning) lastCap.current = null;
  useEffect(() => { lastCap.current = null; }, [turnId]);
  const yours = [...T.lines].reverse().find((m) => m.who === 'you')?.text || '';
  const heard = S.key === 'listening' ? (T.composer?.value || '') : S.key === 'thinking' ? yours : '';
  // his words, once there are any, take the line; until then (the reply
  // window after a brief) the last sentence stays, as the mockup's held frame
  // HIS COMMAND, SHOWN (mockup 126 state 7): the words a display command was
  // taken from stand as one line for 1.6 s, then go in 300 ms. On the iPhone
  // they arrive whole once the Mac has written them down; nothing is faked
  // word by word. A command also lets the last sentence go: the board is his
  // now, and the line stays empty after it.
  const [cmdLine, setCmdLine] = useState(null);   // { text, at, id, out }
  const cmdSeq = useRef(0);
  const lastCmdAt = useRef(0);
  const heardCmd = (text) => {
    const t = String(text || '').trim();
    lastCap.current = null;
    lastCmdAt.current = Date.now();
    if (!t) return;
    cmdSeq.current += 1;
    setCmdLine({ text: t, at: Date.now(), id: cmdSeq.current, out: false });
  };
  useEffect(() => {
    if (!cmdLine) return undefined;
    const id = setTimeout(() => setCmdLine((c) => (c && c.id === cmdLine.id ? (c.out ? null : { ...c, out: true }) : c)), cmdLine.out ? PH.heardOutMs : PH.heardHoldMs);
    return () => clearTimeout(id);
  }, [cmdLine]);
  useEffect(() => { setCmdLine(null); }, [turnId]);
  // while the microphone is open or his words are being written down, the
  // line waits for them: the last sentence does not hang there (mockup 126)
  const micTurn = (S.key === 'listening' || S.key === 'hearing') && !heard;
  // the glass's own line, once said, replaces his words and stays as the held line
  const missLine = glassSays && !heard && !micTurn && (lastLine.at || 0) >= lastCmdAt.current ? lastLine.text : null;
  const showCmd = cmdLine && !heard && !micTurn && !missLine ? cmdLine : null;
  const cap = heard || showCmd || micTurn ? null : missLine ? { lit: missLine, rest: '' } : capNow || (shown ? lastCap.current : null);

  // ---- See all: each panel measured at the panel width, then two columns
  const measureRefs = useRef(new Map());
  const [heights, setHeights] = useState({});
  const keysSig = ordered.map((p) => p.key).join('|');
  useLayoutEffect(() => {
    const next = {};
    let changed = false;
    for (const p of ordered) {
      const el = measureRefs.current.get(p.key);
      const h = el ? el.offsetHeight : 0;
      if (h && heights[p.key] !== h) { next[p.key] = h; changed = true; }
    }
    if (changed) setHeights((x) => ({ ...x, ...next }));
  }, [keysSig]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver((entries) => {
      setHeights((x) => {
        let n = null;
        for (const en of entries) { const k = en.target.dataset.phkey; const h = en.target.offsetHeight; if (k && h && x[k] !== h) { n = n || { ...x }; n[k] = h; } }
        return n || x;
      });
    });
    for (const [k, el] of measureRefs.current) { el.dataset.phkey = k; ro.observe(el); }
    return () => ro.disconnect();
  }, [keysSig]);
  const cells = phoneColumns(ordered.map((p) => ({ key: p.key, h: (heights[p.key] || 0) * g.colScale })), { dealX: g.dealX, dealY: g.dealY });
  const cellAt = new Map(cells.map((c) => [c.key, c]));
  const gridH = cells.reduce((m, c) => Math.max(m, c.top + c.h), 0);
  const gridRef = useRef(null);
  useEffect(() => { if (all && gridRef.current) gridRef.current.scrollTop = 0; }, [all]);
  const railRef = useRef(null);
  useEffect(() => { if (railRef.current) railRef.current.scrollLeft = 0; }, [heroKey, shown]);

  // ---- open: full size over a dimmed stage, from where it was tapped
  const openRef = useRef(null);
  const openFrom = useRef(null);
  const openAnim = useRef(null);
  const [closing, setClosing] = useState(false);
  const openP = openKey ? ordered.find((p) => p.key === openKey) : null;
  const openIt = (key, el) => { openFrom.current = el ? el.getBoundingClientRect() : null; setClosing(false); setOpenKey(key); };
  useLayoutEffect(() => {
    const el = openRef.current;
    if (!openP || !el) return;
    const top = openTop(el.offsetHeight, view.h);
    el.style.top = `${top}px`;
    const r = openFrom.current;
    openAnim.current?.cancel();
    if (!r || reducedMotion() || !el.animate) return;
    const from = `translate3d(${(r.left - PH.side).toFixed(1)}px, ${(r.top - top).toFixed(1)}px, 0) scale(${(r.width / g.openW).toFixed(4)})`;
    el.dataset.from = from;
    openAnim.current = el.animate([{ transform: from, opacity: 0.5 }, { transform: 'none', opacity: 1 }], { duration: 560, easing: cssv('--nv-spring-smooth') || 'cubic-bezier(.23,1,.32,1)' });
  }, [openKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const closeOpen = () => {
    const el = openRef.current;
    if (!openKey) return;
    openAnim.current?.cancel();
    if (!el || !el.dataset.from || reducedMotion() || !el.animate) { setOpenKey(null); return; }
    setClosing(true);
    const a = el.animate([{ transform: 'none', opacity: 1 }, { transform: el.dataset.from, opacity: 0 }], { duration: 240, easing: 'cubic-bezier(.23,1,.32,1)', fill: 'forwards' });
    const done = () => { setOpenKey(null); setClosing(false); };
    a.onfinish = done; a.oncancel = done;
  };
  useEffect(() => {
    if (!openKey) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') closeOpen(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- ENLARGE IN PLACE (mockup 126 state 2, approved 23 Nov 2026): on the
  // dealt board, "make that bigger" brings the panel to the middle of the
  // grid's room at 1.4 times its column, lit, while the others stay where
  // they are at a tenth; no scrim, nothing said. "Put it back" returns it
  // along the same path. The hero face keeps today's full-size open.
  const [big, setBig] = useState(null);       // { key, st, side } st: the grid's scroll when it came forward; side: with its twin
  const [back, setBack] = useState(null);     // the key on its way home
  const [moved, setMoved] = useState(false);  // a move has run on this board: the move's own timings hold
  const bigKey = all && big && ordered.some((p) => p.key === big.key) ? big.key : null;
  useEffect(() => { if (!all) { setBig(null); setBack(null); setMoved(false); } }, [all]);
  useEffect(() => { setBig(null); setBack(null); }, [turnId]);
  useEffect(() => {
    if (!back) return undefined;
    const id = setTimeout(() => setBack(null), PH.moveMs + 60);
    return () => clearTimeout(id);
  }, [back]);
  // the lift: a 4 px blur that comes and goes as it moves (on the filter
  // alone, so an engine that will not animate it still moves the panel);
  // reduced motion fades it out where it was and in where it lands
  const lift = (key) => {
    const el = gridRef.current?.querySelector(`.nv-ph-c[data-key="${String(key).replace(/["\\]/g, '\\$&')}"]`);
    if (!el?.animate) return;
    if (reducedMotion()) { el.animate([{ opacity: 1 }, { opacity: 0, offset: 0.5 }, { opacity: 1 }], { duration: PH.rmFadeMs, easing: 'linear' }); return; }
    const ease = cssv('--nv-ease') || 'cubic-bezier(.32,.72,0,1)';
    el.animate([{ filter: 'blur(0px)', easing: ease }, { filter: `blur(${PH.liftBlur}px)`, offset: PH.liftUpMs / (PH.liftUpMs + PH.liftDownMs), easing: ease }, { filter: 'blur(0px)' }], { duration: PH.liftUpMs + PH.liftDownMs });
  };
  const enlarge = (key) => {
    if (bigKey === key && !big.side) return;
    if (bigKey && bigKey !== key) { setBack(bigKey); lift(bigKey); }
    setMoved(true);
    setBig({ key, st: bigKey === key ? big.st : gridRef.current?.scrollTop || 0, side: false });
    if (bigKey !== key || reducedMotion()) lift(key);
  };
  // SIDE BY SIDE (mockup 126, "Put them side by side."): the panel a
  // follow-up changed and its twin come to the middle together, the panel on
  // the left, the twin leaving from behind it to the right and fading in; the
  // rest stay at a tenth, as for the enlarge. From the enlarged place the
  // move is one travel (no lift); from the board it lifts as an enlarge does.
  const sideBy = (key) => {
    const p = ordered.find((x) => x.key === key);
    if (!p?.twin) return false;
    if (bigKey && bigKey !== key) { setBack(bigKey); lift(bigKey); }
    setMoved(true);
    setBig({ key, st: bigKey === key ? big.st : gridRef.current?.scrollTop || 0, side: true });
    if (bigKey !== key || reducedMotion()) lift(key);
    return true;
  };
  const putBack = () => {
    if (!bigKey) return;
    setBack(bigKey);
    lift(bigKey);
    setBig(null);
  };
  const bigCell = bigKey ? cellAt.get(bigKey) : null;
  const bigTo = bigCell ? enlargeTo(bigCell, { colW: g.col, focusX: g.focusX, focusY: g.focusY, room: g.room, scroll: big.st }) : null;
  // each twin measured as its panel is (a column wide)
  const twinRefs = useRef(new Map());
  const [twinH, setTwinH] = useState({});
  const twinSig = ordered.filter((p) => p.twin).map((p) => `${p.key}:${JSON.stringify(p.twin).length}`).join('|');
  useLayoutEffect(() => {
    const next = {};
    for (const [k, el] of twinRefs.current) next[k] = el.offsetHeight * g.colScale;
    setTwinH((x) => (JSON.stringify(x) === JSON.stringify(next) ? x : next));
  }, [twinSig, g.colScale]);
  const sideOn = !!(bigKey && big?.side && ordered.find((p) => p.key === bigKey)?.twin);
  const sideTo = sideOn && bigCell ? sideBySide(bigCell, twinH[bigKey] || 0, { width: view.w, colW: g.col, focusX: g.focusX, focusY: g.focusY, room: g.room, scroll: big.st }) : null;
  // where the panel he named goes: beside its twin, or forward alone
  const aTo = sideTo ? sideTo.a : bigTo;

  // ---- RECALL AS A BOARD (mockup 126 state 5): a past lookup brought back
  // by name replaces what is up. The board that was there folds away where it
  // stands (220 ms, to .96, 6 px of blur), then the recalled one arrives in
  // the columns, 45 ms apart, with Nova's "It's up.". The app swaps the
  // lookup's own cards; the answer's panels are put away here (not dropped:
  // "bring back" still finds them), as the mockup shows the old board gone.
  const boardRef = useRef({ all: false, items: [] });
  useEffect(() => {
    boardRef.current = { all, items: ordered.map((p) => { const c = cellAt.get(p.key); return { key: p.key, card: p.card, left: c?.col ? g.col + PH.gap : 0, top: c?.top || 0, h: c?.h || 0 }; }) };
  });
  const recalled = T.lookup?.recalled || null;
  const seenRecall = useRef(recalled);
  const [recallFx, setRecallFx] = useState(null);   // { gen, leaving, settled }
  useLayoutEffect(() => {
    if (!recalled || recalled === seenRecall.current) return;
    seenRecall.current = recalled;
    setOpenKey(null); setForced('all');
    const was = boardRef.current;
    const answer = was.items.filter((x) => !String(x.key).startsWith('lk:')).map((x) => x.key);
    if (answer.length) setGone((s) => new Set([...s, ...answer]));
    setBig(null); setBack(null);
    setRecallFx((r) => ({ gen: (r?.gen || 0) + 1, leaving: was.all ? was.items : [], settled: false }));
  }, [recalled]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!recallFx || recallFx.settled) return undefined;
    const gen = recallFx.gen;
    const id = setTimeout(() => setRecallFx((r) => (r && r.gen === gen ? { gen, leaving: [], settled: true } : r)), PH.recallInMs + 315 + 700);
    return () => clearTimeout(id);
  }, [recallFx]);
  const rin = recallFx && !recallFx.settled ? recallFx.gen : 0;

  const heardRef = useRef(null);
  heardRef.current = heardCmd;

  // ---- the glass obeys words on the phone too (src/glassVoice.js)
  // What `run` hands back is what he is told (NovaThread.moveGlass): true means
  // something on this stage really moved, so the receipt ("Back as it was.") is
  // true; false means nothing could, and his words go to Nova as an ordinary
  // turn; null is not this layer's (the camera, handled by the stage around it).
  const glassApi = useRef(null);
  glassApi.current = {
    state: () => {
      const named = (p) => ({ key: p.key, kind: p.card.kind, title: p.card.title || p.card.name || p.card.label || '', label: p.card.label || '', host: p.card.host || '', channel: p.card.channel || '', tag: p.tag || '', shape: p.shape || '',
        ...(p.twin ? { twin: true } : {}), ...(p.key === bigKey ? { big: true } : {}) });
      return { panels: ordered.map(named), hero: hero ? named(hero) : null, history: away.map(named) };
    },
    run: (cmd) => {
      const find = (k) => ordered.find((p) => p.key === k);
      // as on the Mac: what he put away before stays away, and a panel opened
      // full size that goes with it closes
      const putAway = (keys) => {
        setGone((x) => new Set([...x, ...keys]));
        if (openKey && keys.includes(openKey)) setOpenKey(null);
      };
      switch (cmd.cmd) {
        // on the dealt board it comes forward in place (mockup 126); on the
        // hero face it opens full size, as before
        case 'maximise': { const p = find(cmd.key); if (!p) return false; if (all) enlarge(p.key); else openIt(p.key, null); return true; }
        // the panel and its twin, side by side, on the dealt board
        case 'side': { if (!find(cmd.key)?.twin) return false; if (!all) setForced('all'); return sideBy(cmd.key); }
        case 'away': putAway([cmd.key]); return true;
        case 'clear': putAway(ordered.map((p) => p.key)); return true;
        case 'clear-except': putAway(ordered.filter((p) => p.key !== cmd.key).map((p) => p.key)); return true;
        case 'tidy': setForced('all'); return true;
        // a panel he put away comes back the way a new one arrives, the newest;
        // one that is still up has nothing to come back from
        case 'bring': {
          if (!away.some((p) => p.key === cmd.key)) return false;
          setGone((x) => { const n = new Set(x); n.delete(cmd.key); return n; });
          return true;
        }
        // the opened panel goes back to its place, as the cross and the scrim
        // close it; with nothing open there is nothing to put back
        case 'restore': {
          if (bigKey) { putBack(); return true; }
          if (!openKey) return false;
          if (!closing) closeOpen();
          return true;
        }
        // no surface here: the conversation is the page above the stage and the
        // words are the sentence being said under the core, nothing a voice
        // command can open or fold. These said "Words on." and "History." over
        // a screen that had not changed; now his words go on to Nova.
        case 'history': case 'words': case 'nowords': return false;
        case 'recall': return T.recallGlass ? T.recallGlass(cmd) : false;
        default: return null;
      }
    },
  };
  useEffect(() => {
    if (!glassRef) return undefined;
    glassRef.current = {
      state: () => glassApi.current.state(),
      // the words a command was taken from, for the line under the core
      heard: (t) => heardRef.current?.(t),
      // what this layer does not know (the camera) goes to the stage around it
      run: (c) => { const r = glassApi.current.run(c); return r === null ? (outerGlass?.current?.run?.(c) ?? false) : r; },
    };
    return () => { glassRef.current = null; };
  }, [glassRef, outerGlass]);

  // NOTHING COVERS THE CORE AT REST (10 Nov, his catch in the WebKit proof:
  // a "Steps behind" nudge dropped over Nova). While the stage is at rest the
  // island's drop stays off this page and the same notice stands as content
  // in the free space under the core: its words and its own actions, gone
  // when the island would have let it go (the content feed, the banner-
  // blindness law). The island still owns it: timing, queue, every other page.
  const [islandN, setIslandN] = useState(islandShown);
  useEffect(() => subscribeIslandShown(setIslandN), []);
  const restNow = face === 'rest';
  useEffect(() => {
    const r = document.documentElement;
    if (restNow) r.setAttribute('data-island-feed', '1'); else r.removeAttribute('data-island-feed');
    return () => r.removeAttribute('data-island-feed');
  }, [restNow]);
  const feedDone = (fn) => { try { fn?.(); } finally { if (islandN) dismissIsland(islandN.id); } };

  const now = useMinute();
  const chips = [
    ...asks.map((a) => ({ key: a.key, label: a.label, hue: 'var(--nv-cy)', run: a.run })),
    T.status?.briefMe ? { key: 'brief', label: 'Morning briefing', hue: 'var(--nv-cy)', run: T.status.briefMe } : null,
    T.go ? { key: 'word', label: 'What needs my word', hue: 'var(--nv-gold)', run: () => T.go('inbox') } : null,
    T.go ? { key: 'train', label: 'Train', hue: 'var(--nv-m-chest)', run: () => T.go('workouts') } : null,
    T.go ? { key: 'fuel', label: 'Fuel', hue: 'var(--nv-or)', run: () => T.go('recipes') } : null,
  ].filter(Boolean);
  const decideOf = (card) => (card.kind === 'proposal' ? proposal : null);
  const rest = face === 'rest';

  return (
    <div className={`nv-ph${all ? ' all' : ''}`} data-s={rest ? 'rest' : 'on'} data-st={st.tone} data-face={face} data-key={S.key}
      style={{ '--ph-vh': `${view.h}px`, '--ph-col': `${g.col}px`, '--ph-colk': g.colScale.toFixed(4), '--ph-minik': g.miniScale.toFixed(4), '--ph-count-dy': `${g.countAllDy}px`, '--ph-openw': `${g.openW}px` }}>

      <p className="nv-ph-st" role="status"><i className="sd" data-tone={st.tone} aria-hidden="true" /><b>{st.word}</b></p>
      <p className={`nv-ph-cap${heard || showCmd ? ' heard' : ''}`} aria-live="polite">
        {heard ? heard : showCmd ? <span key={showCmd.id} className={`you${showCmd.out ? ' out' : ''}`}>{showCmd.text}</span> : cap ? <><span className="s">{cap.lit}</span>{cap.rest ? <span>{cap.rest.startsWith(' ') ? cap.rest : ` ${cap.rest}`}</span> : null}</> : null}
      </p>

      {rest && islandN && (
        <div key={islandN.id} className="nv-ph-feed" role="status" onClick={islandN.onPress ? () => feedDone(islandN.onPress) : undefined}>
          {islandN.card ? <AlertCard card={islandN.card} onAction={(a) => feedDone(() => islandN.card.onAction?.(a))} /> : (
            <>
              <b>{islandN.title}</b>
              {islandN.message ? <span>{islandN.message}</span> : null}
              {islandN.actions?.length > 0 && (
                <span className="acts">{islandN.actions.map((a, i) => <button key={a.label + i} type="button" className={i === 0 ? 'y' : undefined} onClick={(e) => { e.stopPropagation(); feedDone(a.run); }}>{a.label}</button>)}</span>
              )}
            </>
          )}
        </div>
      )}
      <div className="nv-ph-rest" aria-hidden={!rest}>
        <div className="nv-ph-clock">{now.getHours()}<i>:</i>{String(now.getMinutes()).padStart(2, '0')}</div>
        <div className="nv-ph-date">{dateLine(now)}</div>
        {close ? <div className="nv-ph-close">{close}</div> : (
          <div className="nv-ph-chips">
            {chips.map((c) => <button key={c.key} type="button" className="nv-ph-chip" style={{ '--c': c.hue }} onClick={c.run} tabIndex={rest ? 0 : -1}><i />{c.label}</button>)}
          </div>
        )}
      </div>

      {/* the hero: the newest panel, large, arriving in its own place (mockup 126) */}
      <div className="nv-ph-hero" data-key={heroKey || ''} style={hero ? { '--h': stageHue(hero.card, panelHead(hero.card).hue) } : undefined}>
        {hero && (
          <div key={heroKey} className="nv-ph-heroin" role="button" tabIndex={0} aria-label={`${stageEyebrow(hero.card, { today: todayIso() }).tag}. Tap to open`}
            onClick={(e) => { if (e.target.closest('button, a, input, label')) return; openIt(hero.key, e.currentTarget); }}
            onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openIt(hero.key, e.currentTarget); } }}>
            <HeroFit><PhonePanel card={shownCard(hero)} decide={decideOf(hero.card)} T={T} /></HeroFit>
          </div>
        )}
      </div>

      {/* everything from this answer, dealt out of the core into two columns */}
      <div ref={gridRef} className="nv-ph-grid" aria-hidden={!all} data-big={bigKey ? '1' : undefined} data-moved={moved ? '1' : undefined}>
        <div className="nv-ph-gridin" style={{ height: gridH }}>
          {/* the board a recall replaced, folding away where it stood */}
          {(recallFx?.leaving || []).map((x) => (
            <div key={`out:${x.key}#${recallFx.gen}`} className="nv-ph-c in out" aria-hidden="true"
              style={{ '--h': stageHue(x.card, panelHead(x.card).hue), left: x.left, top: x.top, height: x.h }}>
              <div className="mi"><PhonePanel card={x.card} still T={T} /></div>
            </div>
          ))}
          {ordered.map((p) => {
            const c = cellAt.get(p.key);
            const measured = !!heights[p.key];
            // its twin, drawn beneath it in its own cell: hidden where the
            // panel stands (enlarged or at home), beside it when side by side
            const tw = p.twin && measured && !rin ? (() => {
              const isA = bigKey === p.key;
              const to = isA && sideTo ? sideTo.b : isA ? bigTo : null;
              const on = isA && !!sideTo;
              return (
                <div key={`twin:${p.key}`} data-key={`twin:${p.key}`} className={`nv-ph-c in twin${on ? ' on' : ''}`} aria-hidden="true"
                  style={{ '--h': stageHue(p.card, panelHead(p.card).hue), left: c.col ? g.col + PH.gap : 0, top: c.top, height: twinH[p.key] || c.h, '--i': c.i,
                    ...(to ? { '--bx': `${to.dx}px`, '--by': `${to.dy}px`, '--bk': to.k } : null) }}>
                  <div className="mi"><PhonePanel card={twinScale(p.card, p.twin)[1]} still T={T} refFn={(el) => { if (el) twinRefs.current.set(p.key, el); else twinRefs.current.delete(p.key); }} /></div>
                </div>
              );
            })() : null;
            return [tw, (
              <div key={rin ? `${p.key}#${rin}` : p.key} data-key={p.key} className={`nv-ph-c${measured ? ' in' : ''}${rin ? ' rin' : ''}${bigKey === p.key ? ' big' : ''}${bigKey === p.key && sideTo ? ' side' : ''}${back === p.key ? ' back' : ''}`} role="button" tabIndex={all ? 0 : -1}
                aria-label={`Open ${stageEyebrow(p.card, { today: todayIso() }).tag}`}
                style={{ '--h': stageHue(p.card, panelHead(p.card).hue), left: c.col ? g.col + PH.gap : 0, top: c.top, height: c.h, '--dx': `${c.dx}px`, '--dy': `${c.dy}px`, '--i': c.i,
                  ...(bigKey === p.key && aTo ? { '--bx': `${aTo.dx}px`, '--by': `${aTo.dy}px`, '--bk': aTo.k } : null) }}
                onClick={(e) => openIt(p.key, e.currentTarget)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openIt(p.key, e.currentTarget); } }}>
                <div className="mi"><PhonePanel card={shownCard(p)} still T={T} refFn={(el) => { if (el) measureRefs.current.set(p.key, el); else measureRefs.current.delete(p.key); }} /></div>
              </div>
            )];
          })}
        </div>
      </div>

      <button type="button" className="nv-ph-count" onClick={() => setForced(all ? 'hero' : 'all')} tabIndex={shown > 1 || all ? 0 : -1}
        aria-label={all ? 'Show the latest panel' : `See all ${shown} panels from this answer`}>
        <span>{words.from}</span><b>{words.act}</b>
      </button>

      {/* the rail: the earlier panels as small copies, newest first, the next cut at the edge */}
      <div ref={railRef} className="nv-ph-rail" aria-hidden={all || rest}>
        <div className="nv-ph-track" style={{ width: Math.max(1, rail.length * PH.slot) }}>
          {ordered.map((p) => {
            const at = rail.indexOf(p.key);
            const inr = at >= 0;
            return (
              <div key={p.key} data-key={p.key} className={`nv-ph-mini${inr ? ' in' : ''}`} role="button" tabIndex={inr && !all ? 0 : -1}
                aria-label={`Open ${stageEyebrow(p.card, { today: todayIso() }).tag}`}
                style={{ '--h': stageHue(p.card, panelHead(p.card).hue), transform: `translate3d(${railX(Math.max(0, at))}px, 0, 0)` }}
                onClick={(e) => openIt(p.key, e.currentTarget)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openIt(p.key, e.currentTarget); } }}>
                {inr && <div className="mi"><PhonePanel card={shownCard(p)} still T={T} /></div>}
              </div>
            );
          })}
        </div>
      </div>

      {/* over everything (the core and the composer too): one panel opened
          full size over a dimmed stage (~60%: the figure/ground law). The
          spark where the hero left the core went with 114's flight (mockup
          126: a panel arrives in its own place) */}
      {typeof document !== 'undefined' && createPortal(
        <div className={`nv-ph-top${all ? ' all' : ''}${openKey ? ' opened' : ''}${closing ? ' closing' : ''}`} style={{ '--ph-openw': `${g.openW}px` }}>
          <div className="nv-ph-scrim" onClick={closeOpen} aria-hidden="true" data-sheet-close="" />
          {openP && (
        <div ref={openRef} className="nv-ph-open" role="dialog" aria-modal="true" data-sheet="root" aria-label={stageEyebrow(openP.card, { today: todayIso() }).tag} style={{ '--h': stageHue(openP.card, panelHead(openP.card).hue) }}>
          <PhonePanel card={shownCard(openP)} open decide={decideOf(openP.card)} T={T} onDiscuss={() => { closeOpen(); }} />
          <button type="button" className="nv-ph-x" aria-label="Close" onClick={closeOpen} data-sheet-close=""><Gl d={X_D} /></button>
        </div>
          )}
        </div>,
        document.body,
      )}
    </div>
  );
}
