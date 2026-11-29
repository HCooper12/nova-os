// THE STAGE'S PANELS, ONE LIST FOR THE MAC AND THE PHONE (10 Nov 2026,
// mockup 114). Lifted out of NovaMac.jsx so the phone stage shows exactly the
// panels the Mac shows, from the same card data, in the same order:
//   kept (pinned) panels, then ones brought back, then the lookup's pages and
//   clips, then the answer's own panels (code's first, then the model's), then
//   the pending proposal as its own panel.
// A panel is drawn only when its card can be (cardDrawable), never twice for
// the same key, never when he put it away, and never a second time for a
// later card that says what an earlier one already says (cardLineKey: his
// real brief once had the Coach line twice). A page or video beat the model
// wrote is a LIGHT on the lookup's own card, never a second card.
// Pure; tested in server/test/stagePanels.test.js.

import { cardDrawable, cardLineKey } from './stageFormFacts.js';

/** The lookup card a page or video beat points at ("lk:p<n>" / "lk:v<n>"),
 *  or null when the card is not such a beat. Pure. */
export function panelLight(card) {
  if (card?.kind === 'page' && !card.lookup && card.source) return `lk:p${card.source}`;
  if (card?.kind === 'video' && !card.lookup && card.clip) return `lk:v${card.clip}`;
  return null;
}

const pairs = (x) => (x ? [...x] : []);

/**
 * The stage's panels, in order. `pinned` and `brought` are Maps (or arrays of
 * [key, card]); `lookup` is [{ key, card }]; `model` is [{ key, card }] (code's
 * panels first, then the model's); `proposal` is the proposal's own card (from
 * proposalCard) or null; `gone` holds the keys he put away.
 * Returns [{ key, card, pinned?, brought? }]. Pure.
 */
export function stagePanels({ pinned = null, brought = null, lookup = [], model = [], proposal = null, gone = null } = {}) {
  const seen = new Set();
  const said = new Set();
  const out = [];
  const add = (key, card, extra = {}) => {
    if (!key || !card || seen.has(key) || gone?.has(key) || !cardDrawable(card)) return;
    const line = cardLineKey(card);
    if (line && said.has(line)) return;
    if (line) said.add(line);
    seen.add(key);
    out.push({ key, card, ...extra });
  };
  for (const [key, card] of pairs(pinned)) add(key, card, { pinned: true });
  for (const [key, card] of pairs(brought)) add(key, card, { brought: true });
  for (const l of lookup || []) add(l.key, l.card);
  for (const p of model || []) { if (panelLight(p.card)) continue; add(p.key, p.card); }
  if (proposal) add(proposal.key, proposal);
  return out;
}

// A FOLLOW-UP CHANGES THE SAME PANEL IN PLACE (mockup 126, "And last month?",
// his yes to slice 2 on 30 Nov 2026). When the next answer's card is the same
// panel for another period or slice, the panel on the glass keeps its place
// and its key and its contents change; the values it showed before stay with
// it as its twin, for "put them side by side". Which panel a card is comes
// from the card's own fields, never from his words: the same kind, and the
// same name (a metric's or chart's label, an instrument's own name). A card
// with no name is no panel's follow-up.

const nameKey = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** What panel a card is: its kind and its name, or null when it has no
 *  name to know it by. Pure. */
export function panelIdentity(card) {
  if (!card || !card.kind || card.macKind) return null;
  const name = card.kind === 'instrument' ? nameKey(card.instrument) : nameKey(card.label || card.title || card.name);
  return name ? `${card.kind}:${name}` : null;
}

/** True when two cards are the same panel (for a follow-up). Pure. */
export function samePanel(a, b) {
  const x = panelIdentity(a);
  return !!x && x === panelIdentity(b);
}

// two cards that say exactly the same (keys aside) are one state of the panel
const bare = (c) => JSON.stringify(c, (k, v) => (k === 'key' || k === 'hostKey' ? undefined : v));

/**
 * The board after a follow-up, or null when the new answer is not one.
 * `board` is what is up ([{ key, card, twin? }]); `next` is the new answer's
 * panels ([{ key, card }]). Every new card that is the same panel as one up
 * takes that panel's place and key, and the card it replaces becomes its
 * twin (an unchanged card changes nothing); new cards that are no panel up
 * join the board after it. Null when no new card is a panel that is up: the
 * stage then clears for the new answer, as before. Pure.
 */
export function followUp(board, next) {
  if (!board?.length || !next?.length) return null;
  const out = board.map((p) => ({ ...p }));
  const extra = [];
  let hit = false;
  for (const n of next) {
    if (!n?.card) continue;
    const i = out.findIndex((p) => samePanel(p.card, n.card));
    if (i < 0) { extra.push(n); continue; }
    const was = out[i];
    // the card already up, unchanged (a lookup's cards stay across turns):
    // nothing new, so no follow-up on its account
    if (bare(was.card) === bare(n.card)) continue;
    hit = true;
    out[i] = { ...was, card: n.card, twin: was.card };
  }
  if (!hit) return null;
  const have = new Set(out.map((p) => p.key));
  for (const e of extra) if (e.key && !have.has(e.key)) { have.add(e.key); out.push(e); }
  return out;
}

/** The panels of `next` that are not already up as they are on `board`
 *  (same key, same card): what a new answer really brought. Pure. */
export function newPanels(board, next) {
  const up = new Map((board || []).map((p) => [p.key, bare(p.card)]));
  return (next || []).filter((n) => n?.card && up.get(n.key) !== bare(n.card));
}

/**
 * A panel and its twin drawn to one scale, so side by side (and the bars
 * moving in place) compare honestly: each bars card's own scale is read back
 * from its values (pct is value over its own peak), and both are redrawn
 * against the larger peak. Anything but two bars cards with values comes back
 * as it was. Returns [card, twin]. Pure.
 */
export function twinScale(card, twin) {
  const peak = (c) => {
    if (c?.kind !== 'bars' || !Array.isArray(c.bars) || c.bars.length < 2) return null;
    const ref = c.bars.reduce((a, b) => (Number(b.pct) > Number(a.pct) ? b : a), c.bars[0]);
    const v = Number(ref.value);
    const p = Number(ref.pct);
    return Number.isFinite(v) && p > 0 ? (v * 100) / p : null;
  };
  const a = peak(card);
  const b = peak(twin);
  if (a == null || b == null || Math.abs(a - b) < 1e-9) return [card, twin];
  const max = Math.max(a, b);
  const redraw = (c) => ({
    ...c,
    bars: c.bars.map((x) => ({ ...x, pct: Math.max(2, Math.round((Number(x.value) / max) * 100)) })),
    ...(Number.isFinite(Number(c.target)) && Number(c.target) > 0 ? { targetPct: Math.round((Number(c.target) / max) * 1000) / 10 } : {}),
  });
  return [redraw(card), redraw(twin)];
}
