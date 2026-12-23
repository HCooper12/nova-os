// A COOK, UNDER WAY (23 Dec 2026, mockup 148 frame C). The plan says an order; a real
// kitchen says when. So nothing here runs off the plan's clock: a step begins when
// he gets to it, a pan's time counts from when he took his hands off it, and what is
// next is worked out from what is really finished and what is really free. If he
// runs late nothing breaks, because no step was ever waiting for a time of day.
//
// Pure, and shared: the phone acts on a tap at once and the Mac keeps the same
// session with the same rules, so closing the app mid-cook loses nothing.

const MIN = 60_000;
const rowOf = (s, id) => s.rows.find((r) => r.id === id) || null;
const auto = (r) => !(r.hands > 0); // resting, cooling: it starts by itself

/** When a step is (or will be) finished; null while it has not begun. */
export function endOf(s, r) {
  const b = s.began[r.id];
  if (b == null) return null;
  const more = (s.extra[r.id] || 0) * MIN;
  const f = s.finished[r.id];
  if (r.hands >= r.mins) return f ?? null; // all hands: it is done when he says so
  return (f != null ? f + (r.mins - r.hands) * MIN : b + r.mins * MIN) + more;
}
const over = (s, r, now) => { const e = endOf(s, r); return e != null && e <= now; };
const running = (s, now) => s.rows.filter((r) => s.began[r.id] != null && !over(s, r, now));

// when a step could begin: its own dependencies out of the way, and its kit free
function freeAt(s, r, now) {
  let t = now;
  for (const a of r.after) { const d = rowOf(s, a); if (!d) continue; const e = endOf(s, d); if (e == null) return null; t = Math.max(t, e); }
  for (const u of r.uses || []) {
    const on = running(s, t).filter((x) => x.id !== r.id && (x.uses || []).includes(u)).map((x) => endOf(s, x) ?? t + MIN).sort((a, b) => a - b);
    const cap = s.kit?.[u] ?? 1;
    if (on.length >= cap) t = Math.max(t, on[on.length - cap]);
  }
  return t;
}

// steps that need no hands begin the moment they can
function settle(s, now) {
  let out = s;
  for (;;) {
    const r = out.rows.find((x) => auto(x) && out.began[x.id] == null && (() => { const f = freeAt(out, x, 0); return f != null && f <= now; })());
    if (!r) return out;
    const at = Math.max(out.startedAt, ...r.after.map((a) => { const d = rowOf(out, a); return d ? endOf(out, d) : 0; }));
    out = { ...out, began: { ...out.began, [r.id]: at }, finished: { ...out.finished, [r.id]: at } };
  }
}

/** The next thing for his hands: the first in the plan's order that can be done now, else the one that frees up soonest. */
export function pickNext(s, now) {
  let soon = null;
  for (const r of s.rows) {
    if (auto(r) || s.began[r.id] != null) continue;
    const t = freeAt(s, r, now);
    if (t == null) continue;
    if (t <= now) return { row: r, at: now };
    if (!soon || t < soon.at) soon = { row: r, at: t };
  }
  return soon;
}

function goOn(s, now) {
  const next = settle(s, now), n = pickNext(next, now);
  if (!n) return { ...next, turn: null, waitFor: null };
  if (n.at > now) return { ...next, turn: null, waitFor: n.row.id };
  return { ...next, turn: n.row.id, waitFor: null, began: { ...next.began, [n.row.id]: now } };
}

export function beginCook({ id, recipes, rows, kit, plan, now }) {
  const s = { id, startedAt: now, recipes, kit, plan, rows: rows.map((r) => ({ ...r, hands: r.handsEnd - r.at })), began: {}, finished: {}, extra: {}, seen: {}, weighed: {}, turn: null, waitFor: null, past: [] };
  return goOn(s, now);
}

const snap = ({ began, finished, extra, seen, turn, waitFor }) => ({ began, finished, extra, seen, turn, waitFor });

/** One thing he did. `at` is when, on whichever device it was. */
export function cookAct(s, { type, id = null, mins = null, at }) {
  const now = Number(at);
  if (!s || !Number.isFinite(now)) return s;
  const keep = { ...s, past: [...s.past, snap(s)].slice(-40) };
  if (type === 'done') {
    if (!s.turn || (id && id !== s.turn)) return s;
    const began = s.began[s.turn];
    // what finished before this step even began has been on his screen a whole step
    const seen = { ...s.seen };
    for (const r of s.rows) { const e = endOf(s, r); if (e != null && e <= began && r.id !== s.turn) seen[r.id] = true; }
    return goOn({ ...keep, seen, finished: { ...s.finished, [s.turn]: now } }, now);
  }
  if (type === 'more') { const k = id || s.turn; return k && s.began[k] != null ? { ...keep, seen: { ...s.seen, [k]: false }, extra: { ...s.extra, [k]: (s.extra[k] || 0) + (Number(mins) || 5) } } : s; }
  if (type === 'back') { const p = s.past[s.past.length - 1]; return p ? { ...s, ...p, past: s.past.slice(0, -1) } : s; }
  // a wait is over, or something that needs no hands has begun: nobody tapped anything
  if (type === 'tick') { const t = settle(s, now); if (s.turn || !s.waitFor) return t; const n = pickNext(t, now); return n && n.at <= now ? goOn(t, now) : t; }
  if (type === 'weighed') return { ...s, weighed: { ...s.weighed, [id]: mins || true } };
  return s;
}

/** Run the rest forward from now, to say when it will all be done. */
export function finishAt(s, now) {
  let t = now, x = s;
  for (let i = 0; i < 200; i += 1) {
    if (x.turn) {
      const r = rowOf(x, x.turn);
      t = Math.max(t, x.began[r.id] + (r.hands + (r.hands >= r.mins ? x.extra[r.id] || 0 : 0)) * MIN);
      x = goOn({ ...x, finished: { ...x.finished, [r.id]: t } }, t);
    } else if (x.waitFor) {
      const n = pickNext(settle(x, t), t);
      if (!n) break;
      t = Math.max(t + 1, n.at); x = goOn(x, t);
    } else break;
  }
  return Math.max(t, ...x.rows.map((r) => endOf(x, r) || 0));
}

/** Everything the screen draws, for this moment. */
export function cookView(s, now) {
  const turn = s.turn ? rowOf(s, s.turn) : null;
  const timed = s.rows.filter((r) => s.began[r.id] != null && r.id !== s.turn && r.hands < r.mins);
  const on = timed.filter((r) => !over(s, r, now)).map((r) => ({ id: r.id, r: r.r, short: r.of ? `${r.short} ${r.lot}` : r.short, mind: !!r.mind, left: Math.max(1, Math.ceil((endOf(s, r) - now) / MIN)), share: Math.max(0, Math.min(1, (endOf(s, r) - now) / ((r.mins + (s.extra[r.id] || 0)) * MIN))) })).sort((a, b) => a.left - b.left);
  const off = timed.filter((r) => over(s, r, now) && !s.seen[r.id] && r.off).map((r) => ({ id: r.id, text: r.off, at: endOf(s, r) })).sort((a, b) => b.at - a.at).slice(0, 4);
  const wait = !turn && s.waitFor ? pickNext(settle(s, now), now) : null;
  const done = !turn && !wait;
  // what comes after this one, as it stands now
  let next = null;
  if (turn) { const t = Math.max(now, s.began[turn.id] + turn.hands * MIN); next = pickNext(settle({ ...s, finished: { ...s.finished, [turn.id]: t } }, t), t)?.row || null; }
  const planned = Math.max(1, ...s.rows.map((r) => r.end));
  const place = turn ? turn.at : wait ? wait.row.at : planned;
  return {
    turn, mins: turn ? turn.hands + (turn.hands >= turn.mins ? s.extra[turn.id] || 0 : 0) : null,
    then: turn && turn.hands < turn.mins ? turn.mins - turn.hands + (s.extra[turn.id] || 0) : 0, on, off, next, done,
    wait: wait ? { row: wait.row, mins: Math.max(1, Math.ceil((wait.at - now) / MIN)), ready: wait.at <= now } : null,
    finishAt: finishAt(s, now), place: place / planned, canBack: s.past.length > 0,
  };
}

/** How it went: the time it took, against the plan, and the step that made the difference. */
export function cookSummary(s, now) {
  const last = Math.max(s.startedAt, ...s.rows.map((r) => Math.min(now, endOf(s, r) || 0)));
  const mins = Math.max(1, Math.round((last - s.startedAt) / MIN));
  const took = {};
  for (const r of s.rows) {
    if (r.hands < r.mins || s.finished[r.id] == null || r.of) continue; // only what he did himself, start to end
    const m = Math.round((s.finished[r.id] - s.began[r.id]) / MIN);
    // a phone put down for an hour is not how long an onion takes
    if (m >= 1 && m <= r.mins * 3 && m * 3 >= r.mins) took[r.id] = m;
  }
  const slow = s.rows.filter((r) => took[r.id]).map((r) => ({ row: r, by: took[r.id] - r.mins, took: took[r.id] })).sort((a, b) => b.by - a.by)[0] || null;
  return { mins, planned: s.plan.mins, over: mins - s.plan.mins, took, slow: slow && slow.by >= 2 ? slow : null };
}
