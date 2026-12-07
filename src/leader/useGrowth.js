// THE LEADER'S DATA, READ AND WRITTEN (mockup 124; design/LEADER-124-BUILD.md).
//
// One read, GET /api/leader/growth, on open, on a long beat, and on his
// return (iOS suspends timers in the background). Every write rides the
// inbox rails and returns a receiptId; Undo is the existing inbox undo.
// A write may show its result at once (the try's block lands while the
// request is on the wire); a failure puts the record back as it was and
// says why. The invented fixture (fixture.js) stands in for the server only
// when asked for, and its writes never leave memory.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, getConnection } from '../api.js';
import { plainCause } from '../../server/lib/plainCause.js';
import { depthOf } from '../edgeBack.js';
import { fixtureKind, makeFixture, fixtureWrite } from './fixture.js';
import { forToday, localDay, readGate } from './growthModel.js';

const CALLS = {
  try: (c, b) => api.leaderGrowthTry(c, b.kind, b.note),
  skip: (c, b) => api.leaderGrowthSkip(c, b.note),
  focus: (c, b) => api.leaderGrowthFocus(c, b.catalogueId, b.when || null),
  ask: (c, b) => api.leaderGrowthAsk(c, b.question, b.answer),
  verdict: (c, b) => api.leaderGrowthVerdict(c, b),
  known: (c, b) => api.leaderGrowthKnown(c, b.text),
  'guide-seen': (c) => api.leaderGrowthGuideSeen(c),
  work: (c, b) => api.leaderGrowthWork(c, b.id, b.action),
};

// when the screen reads again after a focus starts (the background fill)
const FILL_READS = [8_000, 20_000];

export function useGrowth({ seed = null, onLanded = null } = {}) {
  const fx = useMemo(fixtureKind, []);
  const [st, setSt] = useState(() => (fx
    ? { g: makeFixture(fx), error: null, ready: true }
    : { g: seed || null, error: null, ready: !!seed }));
  const gRef = useRef(st.g);
  gRef.current = st.g;
  const landed = useRef(onLanded);
  landed.current = onLanded;
  const undos = useRef(new Map());
  const inFlight = useRef(null);
  const fillReads = useRef([]);
  useEffect(() => () => fillReads.current.forEach(clearTimeout), []);
  // a read that left before a write must not draw over the write's answer
  const gate = useRef(null);
  if (!gate.current) gate.current = readGate();

  const draw = useCallback((g) => {
    gRef.current = g;
    setSt({ g, error: null, ready: true });
    landed.current?.(g);
  }, []);

  const load = useCallback(async () => {
    if (fx) return gRef.current;
    const conn = getConnection();
    if (!conn) { setSt((s) => ({ ...s, ready: true, error: s.g ? null : 'none' })); return null; }
    // ride a read already on the wire only if it left after the last write
    const cur = inFlight.current;
    if (cur && gate.current.fresh(cur.ticket)) return cur.p;
    const ticket = gate.current.issue();
    const p = api.leaderGrowth(conn).then((g) => {
      if (!gate.current.fresh(ticket)) return gRef.current; // older than a write: dropped
      draw(g);
      return g;
    }).catch((e) => {
      if (gate.current.fresh(ticket)) setSt((s) => ({ ...s, ready: true, error: plainCause(e) }));
      return null;
    }).finally(() => { if (inFlight.current?.p === p) inFlight.current = null; });
    inFlight.current = { p, ticket };
    return p;
  }, [fx, draw]);

  useEffect(() => {
    if (fx) return undefined;
    load();
    const onVis = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', onVis);
    const t = setInterval(() => { if (document.visibilityState !== 'hidden') load(); }, 60_000);
    return () => { document.removeEventListener('visibilitychange', onVis); window.removeEventListener('focus', onVis); clearInterval(t); };
  }, [fx, load]);

  /** A write: `shown` (optional) is the record as it will be, drawn at once. */
  const write = useCallback(async (route, body = {}, shown = null) => {
    if (fx) {
      const { next, receiptId, undo, queued = false } = fixtureWrite(gRef.current, route, body);
      if (undo) undos.current.set(receiptId, undo);
      gRef.current = next;
      setSt((s) => ({ ...s, g: next }));
      return { ok: true, receiptId, queued, said: next.todayTry?.reply || null };
    }
    const conn = getConnection();
    if (!conn) throw new Error('Offline. Requires Mac connection.');
    const before = gRef.current;
    if (shown && before) { const g = shown(before); gRef.current = g; setSt((s) => ({ ...s, g })); }
    const n = gate.current.writeStart();
    let r;
    try {
      r = await CALLS[route](conn, body);
    } catch (e) {
      gate.current.writeEnd();
      if (shown) { gRef.current = before; setSt((s) => ({ ...s, g: before })); }
      throw new Error(plainCause(e));
    }
    gate.current.writeEnd();
    // the write's own answer is the view after it; a read only when it has none
    if (r?.growth && typeof r.growth === 'object') { if (gate.current.take(n)) draw(r.growth); } else await load();
    // a focus started today: the Leader fills in its first line's moment,
    // partner and replies in the background (a few seconds of model time),
    // so the screen reads again shortly after, then once more
    if (route === 'focus' && r && !r.queued) for (const ms of FILL_READS) fillReads.current.push(setTimeout(() => load(), ms));
    return r || { ok: true };
  }, [fx, load, draw]);

  /** Undo, where it happened: the receipt's own inbox undo (the exact reversal). */
  const undo = useCallback(async (receiptId, shown = null) => {
    if (!receiptId) return;
    if (fx) {
      const u = undos.current.get(receiptId);
      if (!u) return;
      undos.current.delete(receiptId);
      const g = u(gRef.current);
      gRef.current = g;
      setSt((s) => ({ ...s, g }));
      return;
    }
    const conn = getConnection();
    if (!conn) throw new Error('Offline. Requires Mac connection.');
    const before = gRef.current;
    if (shown && before) { const g = shown(before); gRef.current = g; setSt((s) => ({ ...s, g })); }
    // an undo is a write too: a read that left before it is dropped, and the
    // read after it starts fresh
    gate.current.writeStart();
    try {
      await api.inboxUndo(conn, receiptId);
    } catch (e) {
      gate.current.writeEnd();
      if (shown) { gRef.current = before; setSt((s) => ({ ...s, g: before })); }
      throw new Error(plainCause(e));
    }
    gate.current.writeEnd();
    await load();
  }, [fx, load]);

  /** Redo, after an Undo: the receipt's own inbox redo puts back exactly what the undo took off. */
  const redo = useCallback(async (receiptId) => {
    if (!receiptId || fx) return;
    const conn = getConnection();
    if (!conn) throw new Error('Offline. Requires Mac connection.');
    gate.current.writeStart();
    try {
      await api.inboxRedo(conn, receiptId);
    } catch (e) {
      gate.current.writeEnd();
      throw new Error(plainCause(e));
    }
    gate.current.writeEnd();
    await load();
  }, [fx, load]);

  // a copy from another day (the seed cached by the app, or this screen left
  // open overnight with no Mac) never shows that day's line, tap or answer
  // as today's; the date is read each render, so midnight is enough
  const day = localDay(new Date());
  const g = useMemo(() => forToday(st.g, day), [st.g, day]);

  return { g, error: st.error, ready: st.ready, fixture: fx, load, write, undo, redo };
}

/* ---------------------------- the history levels ---------------------------- */

// Every page and sheet over the Leader's Home is a history level of its own,
// so the back swipe (src/edgeBack.js) and iOS's own swipe close the top one.
// The stack rides on the entry: Back pops it, Forward brings it back.
const KEY = 'leaderStack';
export const PAGES = ['guide', 'rehearse', 'back', 'work'];
const readStack = () => {
  try { const s = window.history.state?.[KEY]; return Array.isArray(s) ? s.filter((x) => typeof x === 'string') : []; } catch { return []; }
};

export function useLeaderNav() {
  // a reload on a sheet's entry reopens the page under it, not the sheet
  const [stack, setStack] = useState(() => readStack().filter((x) => PAGES.includes(x)));
  useEffect(() => {
    const on = () => setStack(readStack());
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, []);
  const push = useCallback((layer) => {
    const cur = readStack();
    if (cur[cur.length - 1] === layer) { setStack(cur); return; }
    const next = [...cur, layer];
    try { window.history.pushState({ novaDepth: depthOf(window.history.state) + 1, novaView: 'leader', [KEY]: next }, ''); } catch { /* sandboxed */ }
    setStack(next);
  }, []);
  const back = useCallback(() => {
    if (readStack().length) window.history.back();
    else setStack([]);
  }, []);
  return useMemo(() => ({ stack, push, back }), [stack, push, back]);
}

/** A layer that plays its own exit: kept mounted until it says it is gone. */
export function usePresence(open) {
  const [mounted, setMounted] = useState(open);
  const [prev, setPrev] = useState(open);
  if (open !== prev) { setPrev(open); if (open) setMounted(true); }
  const gone = useCallback(() => setMounted(false), []);
  return { mounted: mounted || open, closing: !open && mounted, gone };
}

/** Overlays render at the body, so nothing under <main> can clip or transform them. */
export function Layer({ children }) {
  if (typeof document === 'undefined') return null;
  return createPortal(children, document.body);
}
