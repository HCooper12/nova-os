// THE SHOPPING SCREEN'S VIEW MODEL (mockup 92, built 10 Oct 2026).
//
// Everything the summary Shopping screen draws is computed here from what
// the server sent: the list (the vault's Shopping List.md), today's price
// reads per chain (server/lib/shopPrices.js), the rewards offers read from
// his emails (server/lib/rewardsMail.js) and his rotation. Code adds every
// figure up and writes every sentence; nothing on screen is typed by hand,
// and nothing is guessed. A line with no read says so; a chain that failed
// has its prices hidden and is named in the status line.
//
// Pure: no React, no network. server/test/shopModel.test.js holds it to the
// mockup's sentences and to the honest states.

import {
  CHAINS, CHAIN_NAME, decide, lineNeed, itemNeed, keepFor, keepsWord, perishable, advice, verdict, verdictNoPrice,
  frac, money, dollars, lineKey, productMatches, packWords, ptsWorth, shopWords, gPerMlFor,
} from './shopPrice.js';
import { parseAmount } from './recipeScale.js';
import { foodRows, foodKey, packsFor, shortDish, isDish, fmtNeed } from './shopFood.js';
import { unclearAmount } from './shopAmount.js';

// the aisles, in shop order, each with its house hue and glyph
export const AISLES = [
  { cat: 'Produce', k: 'pr', label: 'Produce', hue: 'var(--nv-m-biceps)' },
  { cat: 'Meat & Protein', k: 'me', label: 'Meat', hue: 'var(--nv-m-chest)' },
  { cat: 'Dairy & Eggs', k: 'da', label: 'Dairy and eggs', hue: 'var(--nv-m-abs)' },
  { cat: 'Pantry & Seasonings', k: 'pa', label: 'Pantry', hue: 'var(--nv-or)' },
  { cat: 'Frozen', k: 'fr', label: 'Frozen', hue: 'var(--nv-m-calves)' },
  { cat: 'Bakery', k: 'ba', label: 'Bakery', hue: 'var(--nv-m-forearms)' },
  { cat: 'Beverages', k: 'be', label: 'Drinks', hue: 'var(--nv-m-hamstrings)' },
  { cat: 'Household & Other', k: 'ho', label: 'Household', hue: 'var(--nv-m-glutes)' },
];
const AISLE_OF = Object.fromEntries(AISLES.map((a) => [a.cat, a]));
export const aisleOf = (cat) => AISLE_OF[cat] || AISLES[AISLES.length - 1];

export const PROG = { er: 'Everyday Rewards', fb: 'Flybuys' };
export const PROG_SHOP = { er: 'w', fb: 'c' };
export const PROG_APP = { er: 'Everyday Rewards app', fb: 'Flybuys app' };
export const PROG_PRESS = { er: 'Boost', fb: 'Activate' };
const FAILED = new Set(['blocked', 'error', 'unreadable']);
// a chain Nova does not read: he checks it himself from each line (Coles, 19 Oct)
const SELF = 'self';
// searched on what is bought, the same words Nova asks the other shops (8 Dec)
export const colesUrl = (name) => `https://www.coles.com.au/search/products?q=${encodeURIComponent(shopWords(name).join(' ') || lineKey(name) || String(name || ''))}`;
const r2 = (n) => Math.round(n * 100) / 100;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const up = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const fmtPts = (n) => Math.round(n).toLocaleString('en-AU');
const MEL = 'Australia/Melbourne';
const dayLabel = (iso) => (iso ? new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: MEL }) : '');
const timeLabel = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit', timeZone: MEL }).replace(' ', ' ') : '');
const whenLabel = (iso, now) => {
  if (!iso) return '';
  const same = dayLabel(iso) === dayLabel(now.toISOString());
  return same ? `today ${timeLabel(iso)}` : `${new Date(iso).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: MEL })}, ${timeLabel(iso)}`;
};
const endLabel = (ymd) => (ymd ? new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) : '');

/* ------------------------------------------------------------ the lines -- */

// The list's items into LINES. Since mockup 142 a line is a FOOD
// (src/shopFood.js): "Dovers beef mince" and "extra lean beef mince" are one
// line, "Beef mince", its need summed from each recipe behind it ("½ + 2 + ½
// = 3 onions"). A line of one name keeps that name and its key, as before.
// `term` is what its prices and pin are filed under.
export function buildLines(items, { labels = {} } = {}) {
  return foodRows(items).map((row) => {
    const its = row.items;
    const first = its[0];
    // A BARE COUNT WITH NO UNIT ("30 low fat cheese", mockup 142) is one of
    // it until he says what it is: 30 is never bought as thirty cheeses
    const counted = its.map((i) => { const u = unclearAmount(i); return u ? { ...i, amount: null, unclear: u } : i; });
    const need = lineNeed(counted);
    // what is still to get (mockup 118): a meal's share ticked on its own
    // leaves the rest to price; a finished line keeps its whole need
    const openIts = counted.every((i) => i.checked) ? counted : counted.filter((i) => !i.checked);
    let open = openIts.length === counted.length ? need : lineNeed(openIts);
    // ONE PACK BETWEEN MEALS (mockup 142): paprika from the omelette and from
    // Boy-kibble, each with no amount or a spoonful, is one jar, never one
    // each; a line he typed twice keeps its "2 of these"
    if (open.fam === 'any' && openIts.length > 1 && openIts.every(spoonOrNone)) open = { ...open, q: 1 };
    const keep = keepFor(first.name);
    const lead = openIts[0] || first;
    // HIS LABEL'S PACK (mockup 142): 2.75 kg of mince is 3 of his 1 kg
    const label = row.food && labels ? labels[row.food] || null : null;
    return {
      key: row.key,
      term: row.term,
      food: row.food,
      merged: row.merged,
      ids: its.map((i) => i.id),
      name: row.name,
      cat: lead.category,
      aisle: aisleOf(lead.category),
      got: row.got,
      pending: !!first.pending,
      // added with no Mac: waiting in the Outbox (outboxOverlay.js)
      queued: !!first.queued,
      items: its,
      need,
      open,
      keep,
      sources: its.filter((i) => i.source).map((i) => ({ from: i.source, amount: i.amount, qty: Math.max(1, Number(i.qty) || 1) })),
      typed: its.every((i) => !i.source),
      unclear: openIts.find((i) => i.unclear) || null,
      label,
      packs: label && !row.got ? packsFor(open, label) : null,
    };
  });
}

const SPOON = /\b(tsp|tbsp|tbs|teaspoons?|tablespoons?|pinch(?:es)?|dash(?:es)?)\b/i;
const spoonOrNone = (i) => isDish(i.source) && Math.max(1, Number(i.qty) || 1) === 1 && (!i.amount || SPOON.test(String(i.amount)));

// "The omelette’s line has no unit." / "Cheesy Pizza Bowls’ line …"
const possessive = (s) => (/s$/i.test(s) ? `${s}’` : `${s}’s`);
export function unclearWords(item) {
  if (!item?.unclear) return null;
  const src = item.source && isDish(item.source) ? item.source : null;
  const who = src ? (shortDish(src) || src) : null;
  const text = who ? `${up(possessive(who))} line has no unit.` : 'No unit was given.';
  return { say: item.unclear.say, text, fix: src };
}

// every product read for a line, from chains that answered
function productsFor(line, prices, avail) {
  const reads = prices?.reads?.[line.term || line.key] || {};
  const pin = prices?.pins?.[line.term || line.key] || null;
  const out = [];
  for (const ch of CHAINS) {
    const r = reads[ch];
    if (!r || r.status !== 'ok' || !avail(ch)) continue;
    for (const p of r.products || []) {
      // stored reads were filtered by the matcher of their day; today's
      // matcher has the last word (blueberry yoghurt, 19 Oct)
      if (!pin && !productMatches(line.name, p.name)) continue;
      // pinned: only the one he buys prices the line
      if (pin && !(p.chain === pin.chain || ch === pin.chain) ) continue;
      if (pin && !((pin.id && p.id === pin.id) || p.name === pin.name)) continue;
      out.push({ ...p, chain: ch, readAt: r.at });
    }
  }
  return out;
}
const anyRead = (line, prices) => Object.values(prices?.reads?.[line.term || line.key] || {}).some((r) => r && (r.status === 'ok' || r.status === 'none'));

/* ------------------------------------------------------------ offers ---- */

function offerLine(o, lines) {
  if (o.kind !== 'line') return null;
  return lines.find((l) => !l.pending && (productMatches(l.name, o.on) || productMatches(o.on, l.name))) || null;
}

/* ------------------------------------------------------------ the view -- */

export function buildShopView({
  list, prices, offers, rotation, recipes, logos = {}, offline = false, demo = false, syncedLabel = null,
  outboxCount = 0, group = 'aisle', now = new Date(), waiting = null,
} = {}) {
  if (!list) {
    return { state: offline ? 'offline-empty' : 'loading', head: { news: [], stat: offline ? { tone: 'off', text: 'Offline, and Nova has no list from before' } : { tone: 'load', text: 'Reading your vault…' } } };
  }
  const lines = buildLines(list.items, { labels: list.labels || {} });
  const live = lines.filter((l) => !l.pending);
  const left = live.filter((l) => !l.got);
  const chains = prices?.chains || {};
  const failedChains = CHAINS.filter((c) => FAILED.has(chains[c]?.state));
  const avail = (c) => !FAILED.has(chains[c]?.state) && chains[c]?.state !== SELF;
  const havePrices = !!prices && Object.keys(prices.reads || {}).length > 0;
  const noSource = !prices; // nothing came back from the reader at all

  // each line decided once
  for (const l of lines) {
    l.pin = prices?.pins?.[l.term || l.key] || null;
    l.products = productsFor(l, prices, avail);
    l.d = l.pending ? null : decide({ need: l.open.fam === 'any' || l.open.q > 0 ? l.open : { fam: 'any', q: 1 }, products: l.products, keep: l.keep, gPerMl: gPerMlFor(l.name) });
    l.read = anyRead(l, prices);
  }

  /* ---- offers ---- */
  // an offer with no end date is never shown (the server refuses one too)
  const allOffers = (offers?.offers || []).filter((o) => !o.dismissed && /^\d{4}-\d{2}-\d{2}$/.test(String(o.ends || '')));
  const matched = [];
  let unmatched = 0;
  for (const o of allOffers) {
    const line = offerLine(o, live);
    if (o.kind === 'line' && (!line || line.got)) { unmatched += !line ? 1 : 0; continue; }
    // what a rate comes to: the rate × what this line costs at that chain
    const shop = PROG_SHOP[o.programme];
    let pts = o.pts;
    let spend = null;
    if (!pts && o.mult) {
      if (o.kind === 'gift') { spend = 100; pts = o.mult * 100; }
      else if (line) {
        const at = line.d?.cand.find((c) => c.chain === shop);
        if (at) { spend = at.total; pts = Math.round(o.mult * at.total); }
      }
    }
    matched.push({ ...o, shop, line, pts: pts || null, spend, worth: pts ? ptsWorth(pts) : null });
  }
  for (const l of live) l.offer = matched.find((o) => o.line === l) || null;

  const whyOf = (o) => {
    const l = o.line;
    if (o.kind === 'gift') return 'Worth it only for a card you would spend anyway.';
    if (o.kind === 'shop') return `On a shop at ${CHAIN_NAME[o.shop]}.`;
    if (!l) return '';
    const d = l.d;
    const at = d?.cand.find((c) => c.chain === o.shop);
    if (!d || !at) return 'On your list now.';
    if (d.pick.chain === o.shop) return `On your list, and ${CHAIN_NAME[o.shop]} is already cheapest.`;
    const gap = at.total - (o.worth || 0) - d.pick.total;
    return gap < 0
      ? `On your list. With the points, ${CHAIN_NAME[o.shop]} comes in ${money(-gap)} under ${CHAIN_NAME[d.pick.chain]}.`
      : `On your list. Even with the points, ${CHAIN_NAME[d.pick.chain]} is ${money(gap)} cheaper.`;
  };
  const offerCard = (o) => ({
    id: o.id, programme: o.programme, prog: PROG[o.programme], shop: o.shop, shopName: CHAIN_NAME[o.shop], kind: o.kind,
    mult: o.mult || null, pts: o.pts, worth: o.worth, spend: o.spend, on: o.on,
    daysLeft: o.daysLeft, soon: o.daysLeft != null && o.daysLeft <= 3,
    daysLabel: o.daysLeft == null ? '' : o.daysLeft <= 0 ? 'Ends today' : o.daysLeft === 1 ? '1 day left' : `${o.daysLeft} days left`,
    ends: o.ends, endsLabel: endLabel(o.ends),
    why: whyOf(o).replace(/^On your list[,.] (and )?/, ''),
    whyFull: whyOf(o),
    activate: !!o.activate, activated: !!o.activated,
    source: o.via === 'model' ? 'Email, read by a model and checked' : 'Email',
    sourceAt: o.mailDate ? dayLabel(o.mailDate) : dayLabel(o.readAt),
    sourceLong: `Your ${PROG[o.programme]} email${o.mailDate ? ` of ${new Date(o.mailDate).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: MEL })}` : ''}, saved for Nova by the Mail rule on your Mac${o.via === 'model' ? '; read by a model, every figure checked against the email by code' : ''}`,
    personal: o.kind === 'line' || o.kind === 'shop',
    lineKey: o.line?.key || null,
    lineName: o.line?.name || null,
    cond: o.cond || '',
  });
  const cards = matched.map(offerCard);
  const gift = cards.find((c) => c.kind === 'gift') || null;
  const rest = cards.filter((c) => c !== gift).sort((a, b) => (a.programme === b.programme ? (a.daysLeft ?? 99) - (b.daysLeft ?? 99) : a.programme === 'er' ? -1 : 1));
  const totalPts = cards.reduce((t, c) => t + (c.pts || 0), 0);
  const endedRecent = (offers?.ended || []).filter((o) => o.daysLeft >= -1);
  const points = cards.length ? {
    total: totalPts,
    worth: ptsWorth(totalPts),
    progs: ['er', 'fb'].filter((p) => cards.some((c) => c.programme === p)).map((p) => ({ p, name: PROG[p], n: cards.filter((c) => c.programme === p).length })),
    gift: cards.filter((c) => c.kind === 'gift').slice(0, 1)[0] || null,
    gifts: cards.filter((c) => c.kind === 'gift'),
    cards: rest.concat(cards.filter((c) => c.kind === 'gift').slice(1)),
    ended: endedRecent.length ? `${up(numberWord(endedRecent.length))} ended ${endLabel(endedRecent[0].ends)} and ${endedRecent.length === 1 ? 'was' : 'were'} dropped.` : null,
  } : null;

  /* ---- each row ---- */
  const asOf = (c) => dayLabel(c.readAt);
  const rowOf = (l) => {
    const d = l.d;
    const meta = [];
    // what the row speaks for: what is still to get, or all of it once got
    const scope = l.got ? l.items : l.items.filter((i) => !i.checked);
    const shares = !l.pending && !l.typed ? inlineShares(l) : null;
    // added with no signal (mockup 142): a phone mark until the Mac files it,
    // on the row, or on its share when the row has shares
    const phone = !l.pending && !shares && scope.some((i) => i.queued);
    const unclear = !l.got && l.unclear ? unclearWords(l.unclear) : null;
    const ph = phone ? { phone: true } : {};
    if (l.pending) meta.push({ text: l.queued ? 'waiting for your Mac' : 'finding its aisle' });
    else if (unclear) { /* the gold line says it (mockup 142 frame 5) */ }
    else if (l.typed) {
      const it = scope[0] || l.items[0];
      const copies = scope.reduce((t, i) => t + Math.max(1, Number(i.qty) || 1), 0);
      if (it.amount) meta.push({ ...ph, b: `${it.amount}${scope.length > 1 ? ` × ${scope.length}` : ''}` });
      else if (copies > 1) meta.push({ ...ph, b: `${copies} of these` });
      else if (phone) meta.push({ ...ph, text: 'on this phone' });
    } else {
      const srcs = scope.filter((i) => i.source);
      const named = [...new Set(srcs.map((i) => i.source))];
      const n = l.got ? l.need : l.open;
      const one = srcs.length === 1 ? srcs[0] : null;
      const oneQty = one ? Math.max(1, Number(one.qty) || 1) : 1;
      const amt = one && one.amount && !l.unclear
        ? `${one.amount.replace(/\s*x\s*/i, ' × ')}${oneQty > 1 ? ` × ${oneQty}` : ''}`
        : n.fam !== 'any' ? fmtNeed(n).replace(/\u00a0/g, ' ') : (one ? one.amount : '') || '';
      meta.push({ ...ph, b: amt || null, text: `for ${named.length > 1 ? plural(named.length, 'meal') : named[0] || 'a meal'}` });
    }
    if (l.pin) meta.push({ pin: l.pin.name });
    let saving = null;
    const adv = d && !l.got ? advice(d, l.keep) : null;
    if (!adv && d && d.other && d.other.total - d.pick.total > 0.004 && !l.got) saving = `${money(d.other.total - d.pick.total)} less than ${CHAIN_NAME[d.other.chain]}`;
    let cell;
    if (!l.pending && noSource) cell = { kind: 'none', v: 'No price', w: 'not read yet' };
    else if (l.pending) cell = { kind: 'none', v: 'No price', w: 'sorting first' };
    else if (d) cell = { kind: 'price', total: d.pick.total, chains: d.tie ? [d.pick.chain, d.other.chain] : [d.pick.chain], date: asOf(d.pick), approx: d.pick.perKgPrice != null };
    else if (l.pin && l.read) cell = { kind: 'none', v: 'No price', w: 'pin not listed' };
    else if (l.read) cell = { kind: 'none', v: 'No price', w: 'not matched' };
    else if (failedChains.length && failedChains.length === CHAINS.length) cell = { kind: 'none', v: 'No price', w: failedChains.length > 1 ? 'shops failed' : `${CHAIN_NAME[failedChains[0]]} failed` };
    else cell = { kind: 'none', v: 'No price', w: 'not read yet' };
    // his label says how many packs (mockup 142); then the cheapest pick; then the need
    const buy = l.packs ? l.packs.count : d ? d.pick.count : l.open.fam === 'n' ? Math.max(1, Math.ceil(l.open.q - 1e-9)) : l.open.fam === 'any' ? Math.max(1, Math.round(l.open.q)) : 1;
    return {
      key: l.key, term: l.term, ids: l.ids, name: l.name, got: l.got, pending: l.pending, queued: scope.length > 0 && scope.every((i) => i.queued), aisle: l.aisle,
      meta, saving, advice: adv,
      prod: l.packs ? l.packs.text : null,
      need: unclear,
      shares,
      offerCap: l.offer && !l.got ? { programme: l.offer.programme, mult: l.offer.mult || null, pts: l.offer.mult ? null : l.offer.pts, id: l.offer.id } : null,
      cell, buy, stepItem: l.items[0]?.id || null, stepQty: Math.max(1, Number(l.items[0]?.qty) || 1),
      label: `${l.name}${cell.kind === 'price' ? `: ${dollars(cell.total)} at ${cell.chains.map((c) => CHAIN_NAME[c]).join(' or ')}, read ${cell.date}` : `: ${cell.v.toLowerCase()}, ${cell.w}`}`,
    };
  };
  const rows = new Map(lines.map((l) => [l.key, rowOf(l)]));

  /* ---- groups ---- */
  const groups = [];
  if (group === 'shop' && havePrices) {
    for (const ch of CHAINS) {
      const ls = live.filter((l) => l.d && l.d.pick.chain === ch);
      if (!ls.length) continue;
      groups.push({ key: `s-${ch}`, store: ch, label: CHAIN_NAME[ch], logo: logos[ch] || null, sub: r2(ls.filter((l) => !l.got).reduce((s, l) => s + l.d.pick.total, 0)), rows: ls.map((l) => rows.get(l.key)) });
    }
    const none = live.filter((l) => !l.d);
    if (none.length) groups.push({ key: 's-none', label: 'No price', glyph: 'list', hue: 'var(--nv-m-glutes)', count: none.length, rows: none.map((l) => rows.get(l.key)) });
  } else {
    for (const a of AISLES) {
      const ls = live.filter((l) => l.aisle.k === a.k);
      if (!ls.length) continue;
      // a line that needs him (a count with no unit) leads its aisle
      ls.sort((x, y) => Number(!(x.unclear && !x.got)) - Number(!(y.unclear && !y.got)));
      const leftN = ls.filter((l) => !l.got).length;
      groups.push({ key: `g-${a.k}`, aisle: a.k, label: a.label, hue: a.hue, glyph: a.k, left: leftN, rows: ls.map((l) => rows.get(l.key)) });
    }
  }
  const sorting = lines.filter((l) => l.pending).map((l) => rows.get(l.key));

  /* ---- the basket ---- */
  const totals = { w: { t: 0, n: 0 }, c: { t: 0, n: 0 }, a: { t: 0, n: 0 } };
  const one = { w: { t: 0, n: 0 }, c: { t: 0, n: 0 }, a: { t: 0, n: 0 } };
  let split = 0;
  let priced = 0;
  for (const l of left) {
    if (!l.d) continue;
    totals[l.d.pick.chain].t += l.d.pick.total; totals[l.d.pick.chain].n += 1; split += l.d.pick.total; priced += 1;
    for (const ch of CHAINS) { const c = l.d.cand.find((x) => x.chain === ch); if (c) { one[ch].t += c.total; one[ch].n += 1; } }
  }
  const total = live.length;
  const arcs = [];
  let start = 0;
  for (const a of AISLES) {
    const ls = live.filter((l) => l.aisle.k === a.k);
    if (!ls.length) continue;
    const share = ls.length / Math.max(1, total);
    arcs.push({ key: a.k, hue: a.hue, start, share, got: ls.filter((l) => l.got).length / ls.length });
    start += share;
  }
  const chips = AISLES.map((a) => ({ key: a.k, label: a.label, hue: a.hue, left: live.filter((l) => l.aisle.k === a.k && !l.got).length })).filter((c) => c.left > 0);
  const best1 = CHAINS.filter((ch) => avail(ch) && one[ch].n === priced && priced > 0).sort((a, b) => one[a].t - one[b].t)[0];
  const basket = {
    left: left.length, total,
    arcs, chips,
    noPrices: noSource || (!havePrices && !failedChains.length),
    legend: CHAINS.map((ch) => (avail(ch)
      ? { chain: ch, name: CHAIN_NAME[ch], n: totals[ch].n, total: r2(totals[ch].t), ok: true, logo: logos[ch] || null }
      : chains[ch]?.state === SELF ? { chain: ch, name: CHAIN_NAME[ch], ok: false, self: true, why: 'you check it' }
      : { chain: ch, name: CHAIN_NAME[ch], ok: false, why: chains[ch]?.state === 'blocked' ? 'blocked' : chains[ch]?.state === 'unreadable' ? 'page changed' : 'did not answer' })),
    split: CHAINS.map((ch) => (avail(ch) ? (totals[ch].n ? { chain: ch, grow: totals[ch].t } : null) : chains[ch]?.state === SELF ? null : { chain: ch, na: true })).filter(Boolean),
    foot: priced ? { split: r2(split), priced, best: best1 || null, less: best1 ? r2(one[best1].t - split) : null } : null,
  };

  /* ---- the head ---- */
  let news;
  if (!live.length) news = [{ text: 'Nothing to get.' }];
  else if (priced) {
    const tally = { w: 0, c: 0, a: 0 };
    let n = 0;
    for (const l of live) { if (!l.d) continue; n += 1; if (!l.d.tie) tally[l.d.pick.chain] += 1; }
    const top = CHAINS.slice().sort((a, b) => tally[b] - tally[a])[0];
    news = [{ text: `${CHAIN_NAME[top]} is cheapest on ` }, { b: String(tally[top]), num: tally[top] }, { text: ` of ${n} priced line${n === 1 ? '' : 's'}.` }];
  } else {
    const aisles = new Set(left.map((l) => l.aisle.k)).size;
    news = left.length ? [{ b: String(left.length), num: left.length }, { text: ` to get, across ${plural(aisles, 'aisle')}.` }] : [{ text: 'Everything is got.' }];
  }
  let stat;
  const lastRead = Object.values(prices?.reads || {}).flatMap((r) => Object.values(r)).filter((r) => r && (r.status === 'ok' || r.status === 'none')).map((r) => r.at).sort().pop();
  if (offline) stat = { tone: 'off', text: `Offline · the list as of ${syncedLabel || 'the last read'}${outboxCount ? ` · ${plural(outboxCount, 'change')} waiting in the Outbox` : ''}` };
  else if (failedChains.length) {
    const names = failedChains.map((c) => CHAIN_NAME[c]);
    const c0 = chains[failedChains[0]];
    const how = failedChains.length > 1 ? 'did not answer' : c0.state === 'blocked' ? `blocked since ${whenLabel(c0.since, now)}` : c0.state === 'unreadable' ? `changed its page ${whenLabel(c0.lastAt, now)}` : `did not answer ${whenLabel(c0.lastAt, now)}`;
    stat = { tone: 'bad', text: `${names.join(' and ')} ${how} · ${failedChains.length > 1 ? 'their' : 'its'} prices are hidden`, retry: failedChains[0], retryName: names[0] };
  } else if (!live.length) stat = { tone: 'ok', text: syncedLabel ? `Synced ${syncedLabel}` : 'Synced' };
  else if (noSource) stat = { tone: 'ok', text: `${syncedLabel ? `Synced ${syncedLabel} · ` : ''}no prices read yet` };
  else stat = { tone: 'ok', text: `${syncedLabel ? `Synced ${syncedLabel} · ` : ''}${lastRead ? `prices read ${whenLabel(lastRead, now)}` : prices?.pending ? 'reading prices…' : 'no prices read yet'}` };
  if (demo && havePrices && !offline) stat.demo = true;

  /* ---- your meals ---- */
  const listKeys = new Set(live.map((l) => l.key));
  const listFoods = new Set(live.map((l) => l.food).filter(Boolean));
  const onList = (name) => listKeys.has(lineKey(name)) || listFoods.has(foodKey(name)) || live.some((l) => productMatches(l.name, name) || productMatches(name, l.name));
  const meals = [];
  for (const k of rotation?.order || Object.keys(rotation?.slots || {})) {
    const dish = rotation?.slots?.[k];
    if (!dish?.id) continue;
    const r = (recipes || []).find((x) => x.id === dish.id);
    const ing = (r?.ingredients || []).map((raw) => {
      const p = parseAmount(String(raw));
      const name = (p.qty != null ? p.rest : String(raw)).replace(/^(of|x)\s+/i, '').replace(/\(.*?\)/g, '').replace(/,.*$/, '').trim();
      return { raw: String(raw), name, amount: p.qty != null ? String(raw).slice(0, String(raw).length - p.rest.length).trim() : '', on: name ? onList(name) : false, aisle: aisleOf(guessAisle(name)) };
    }).filter((i) => i.name);
    meals.push({ id: dish.id, slot: rotation?.labels?.[k] || up(k), slotKey: k, name: dish.name || r?.name || 'A dish', ing, on: ing.filter((i) => i.on).length, of: ing.length });
  }

  return {
    state: live.length || sorting.length ? 'list' : 'empty',
    head: { news, stat },
    basket,
    points,
    unmatched,
    offersSource: offers?.source || null,
    offersSetUp: !!offers?.source?.setUp,
    groups,
    sorting,
    // every ticked item goes with Clear, a meal's share ticked on its own too
    got: live.flatMap((l) => l.items.filter((i) => i.checked).map((i) => i.id)),
    gotLines: live.filter((l) => l.items.some((i) => i.checked)).length,
    feed: waiting,
    meals,
    group: group === 'shop' && havePrices ? 'shop' : 'aisle',
    canByShop: havePrices,
    // the sheets read these
    _lines: new Map(lines.map((l) => [l.key, l])),
    _cards: new Map(cards.map((c) => [c.id, c])),
    _matched: new Map(matched.map((o) => [o.id, o])),
    chains,
    noSource,
    offline,
    syncedLabel,
  };
}

const NUMW = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
function numberWord(n) { return NUMW[n] || String(n); }

// an ingredient's aisle, by kind, for the dish sheet's tile (the list's own
// aisles come from its category)
function guessAisle(name) {
  const s = String(name).toLowerCase();
  if (/frozen/.test(s)) return 'Frozen';
  if (/\b(beef|chicken|mince|steak|lamb|pork|fish|salmon|tuna|prawn|bacon|sausage|turkey)\b/.test(s)) return 'Meat & Protein';
  if (/\b(milk|yoghurt|yogurt|cheese|egg|eggs|butter|cream|feta)\b/.test(s)) return 'Dairy & Eggs';
  if (/\b(bread|loaf|wrap|wraps|roll|rolls|bagel|sourdough|tortilla)\b/.test(s)) return 'Bakery';
  if (/\b(water|juice|soda|coffee|tea|kombucha)\b/.test(s)) return 'Beverages';
  const k = keepFor(s);
  if (k && ['onion', 'garlic', 'citrus', 'avocado', 'spinach', 'herbs', 'banana', 'berries', 'tomato', 'veg', 'potato', 'apple'].includes(k.k)) return 'Produce';
  return 'Pantry & Seasonings';
}

/* ------------------------------------------------------------ the sheets -- */

// The price sheet: the need, each recipe's share, the verdict, the points
// note, every way to buy it, and where the prices came from.
// an amount in its family, as the sheet writes it ("1.55 kg", "450 g", "2")
export function showNeed(n) {
  if (!n) return '';
  if (n.fam === 'g') return n.q >= 1000 ? `${+(n.q / 1000).toFixed(2)}\u00a0kg` : `${Math.round(n.q)}\u00a0g`;
  if (n.fam === 'ml') return n.q >= 1000 ? `${+(n.q / 1000).toFixed(2)}\u00a0L` : `${Math.round(n.q)}\u00a0ml`;
  if (n.fam === 'n') return frac(n.q);
  return n.say || '';
}
const SELF_SOURCE = /^(reminders|text|voice|inbox|siri)$/i;

// FOR EACH MEAL (mockup 118): one row per meal behind a line, its amount,
// its share of the whole, and whether it is bought. A meal added twice
// counts its copies ("400 g × 2"). Lines he typed group as one row.
export function mealShares(l, meals = []) {
  if (!l || l.typed) return null;
  const by = new Map();
  for (const it of l.items) {
    const k = it.source || '';
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(it);
  }
  const fam = l.need.fam;
  const qOf = (its) => its.reduce((t, i) => { const n = itemNeed(i); return t + (n && n.fam === fam ? n.q : Math.max(1, Number(i.qty) || 1)); }, 0);
  const total = fam === 'any' ? l.items.reduce((t, i) => t + Math.max(1, Number(i.qty) || 1), 0) : l.need.q;
  const rows = [...by.entries()].map(([src, its], k) => {
    const copies = its.reduce((t, i) => t + Math.max(1, Number(i.qty) || 1), 0);
    const same = its.every((i) => (i.amount || '') === (its[0].amount || ''));
    const one = itemNeed({ ...its[0], qty: 1 });
    const all = fam === 'any' ? copies : qOf(its);
    const each = same && one && one.fam !== 'any' ? showNeed(one) : same && its[0].amount ? its[0].amount : null;
    const amt = each ? `${each}${copies > 1 ? ` × ${copies}` : ''}` : (fam === 'any' ? its.map((i) => i.amount).filter(Boolean).join(' + ') : showNeed({ fam, q: all }));
    const meal = meals.find((m) => m.name === src);
    const self = !src || SELF_SOURCE.test(src);
    const times = its.length === 2 ? 'added twice' : its.length > 2 ? `added ${its.length} times` : null;
    const slot = [self ? (src ? `Added in ${src[0].toUpperCase()}${src.slice(1)}` : 'Added by you') : meal ? meal.slot : null, times].filter(Boolean).join(' · ');
    return {
      key: src || `self-${k}`, name: self ? (src ? `From ${src}` : 'Typed in') : src, slot,
      ids: its.map((i) => i.id), got: its.every((i) => i.checked), wait: its.some((i) => i.tickQueued), phone: its.some((i) => i.queued),
      amt, allLabel: copies > 1 && each && fam !== 'any' ? showNeed({ fam, q: all }) : null,
      q: all, s: total > 0 ? Math.min(1, all / total) : 0,
    };
  });
  const got = rows.filter((r) => r.got).reduce((t, r) => t + r.q, 0);
  const show = (q) => (fam === 'any' ? String(q) : showNeed({ fam, q }));
  const bigOf = fam === 'g' ? (total >= 1000 ? { n: +(total / 1000).toFixed(2), u: 'kg' } : { n: Math.round(total), u: 'g' })
    : fam === 'ml' ? (total >= 1000 ? { n: +(total / 1000).toFixed(2), u: 'L' } : { n: Math.round(total), u: 'ml' })
      : { n: fam === 'n' ? frac(total) : String(total), u: fam === 'any' ? (total === 1 ? 'item' : 'items') : '' };
  return {
    rows, count: rows.length, big: bigOf, fam,
    got, left: Math.max(0, total - got), total,
    gotLabel: show(got), leftLabel: show(Math.max(0, total - got)), totalLabel: show(total),
  };
}

// A FOOD FROM TWO RECIPES (mockup 142 frame 5): its shares under the row,
// each tickable, the biggest first and what is got last. One recipe's line
// (even added twice) has no shares: the row says it.
export function inlineShares(l) {
  const m = mealShares(l, []);
  if (!m || m.count < 2) return null;
  return m.rows
    .map((r, k) => ({ key: r.key, ids: r.ids, amt: r.amt, name: r.name, got: r.got, wait: r.wait, phone: r.phone, q: r.q, k }))
    .sort((a, b) => Number(a.got) - Number(b.got) || b.q - a.q || a.k - b.k);
}

// WHAT IS WAITING ON THIS PHONE (mockup 142 frame 7): said once at the top
// of the list, as part of it, never a banner. Only while the phone is off
// its Mac, or the Mac could not write; online the Outbox empties in a beat.
export function waitingFeed(outbox, { offline = false, error = null } = {}) {
  const q = (outbox || []).filter((i) => i && i.status === 'queued');
  const lines = q.filter((i) => i.kind === 'shopping').flatMap((i) => i.payload?.items || []);
  const ticks = q.filter((i) => i.kind === 'shopTick').reduce((t, i) => t + (i.payload?.ids?.length || 0), 0);
  if ((!lines.length && !ticks) || (!offline && !error)) return null;
  const dishes = [...new Set(lines.map((l) => l.source || ''))];
  const from = dishes.length === 1 && isDish(dishes[0]) ? `from ${dishes[0]}`
    : dishes.every(isDish) ? `from ${dishes.length} recipes` : 'you added';
  const head = lines.length
    ? `${plural(lines.length, 'line')} ${from} ${lines.length === 1 ? 'is' : 'are'} on this phone`
    : `${plural(ticks, 'tick')} ${ticks === 1 ? 'is' : 'are'} on this phone`;
  const one = lines.length + ticks === 1;
  const text = error
    ? `${error}. ${one ? 'It stays on this phone and files' : 'They stay on this phone and file'} when your Mac can write ${one ? 'it' : 'them'}. Shop from the list as it is.`
    : lines.length ? 'Your Mac files them, and anything you tick, when it’s back. Shop from the list as it is.'
      : 'Your Mac files them when it’s back.';
  return { head, text, error: !!error };
}

export function priceSheet(view, key, now = new Date()) {
  const l = view._lines.get(key);
  if (!l) return null;
  const d = l.d;
  const need = l.open;
  const big = need.fam === 'n' ? frac(need.q) : need.fam === 'g' ? (need.q >= 1000 ? { n: +(need.q / 1000).toFixed(2), u: 'kg' } : { n: Math.round(need.q), u: 'g' }) : need.fam === 'ml' ? (need.q >= 1000 ? { n: +(need.q / 1000).toFixed(2), u: 'L' } : { n: Math.round(need.q), u: 'ml' }) : (l.typed ? frac(need.q) : '?');
  const shares = l.typed
    ? [{ text: 'You typed ', b: l.items.map((i) => `${i.amount ? `${i.amount} ` : ''}${i.name}`).join(', '), rest: '; no recipe behind it, so it is priced as written.' }]
    : l.sources.map((s) => ({ b: s.amount ? `${s.amount}${s.qty > 1 ? ` × ${s.qty}` : ''}` : `${s.qty}`, text: ' for ', rest: s.from }));
  if (need.fam === 'any' && !l.typed) shares.push({ text: 'These amounts are not shop sizes, so it is priced as one of each.' });
  const named = l.items.map((i) => itemNeed({ ...i, qty: 1 })).find((n) => n?.from === 'name');
  if (named && need.fam === 'n') shares.push({ text: `${named.say ? `${named.say} is not a shop size; ` : ''}the line itself says about ${frac(named.q)} ${named.word}, so that is what is priced.` });
  let verdictText;
  let ways = [];
  if (view.noSource) verdictText = verdictNoPrice(need, l.keep);
  else if (d) {
    verdictText = verdict(d, l.keep);
    const gone = [];
    for (const ch of CHAINS) {
      const st = view.chains?.[ch]?.state;
      if (FAILED.has(st)) gone.push({ chain: ch, why: st === 'blocked' ? `${CHAIN_NAME[ch]} blocked the read` : st === 'unreadable' ? `${CHAIN_NAME[ch]}'s page changed` : `${CHAIN_NAME[ch]} did not answer` });
    }
    ways = d.cand.map((c) => ({
      chain: c.chain,
      label: `${c.count > 1 ? `${c.count} × ` : ''}${c.name}${c.sizeText && !String(c.name).toLowerCase().includes(String(c.sizeText).toLowerCase()) ? ` ${c.sizeText}` : ''}`,
      total: c.total,
      pick: c === d.pick,
      spare: c.spare > 1e-9 ? (need.fam === 'g' ? `${Math.round(c.spare)} g spare` : need.fam === 'ml' ? `${Math.round(c.spare)} ml spare` : `${frac(c.spare)} spare`) : need.fam === 'any' ? null : 'no spare',
      keeps: c.spare > 1e-9 ? keepsWord(l.keep) : null,
      perishable: perishable(l.keep),
      approx: c.perKgPrice != null,
      countApprox: c.approx,
      perKg: c.perKgPrice ? `${dollars(c.perKgPrice)} a kilo` : null,
      special: c.special || null,
      was: c.was || null,
      unit: c.unitPrice || null,
      url: c.url || null,
      at: dayLabel(c.readAt),
    })).concat(gone.map((g) => ({ chain: g.chain, gone: true, label: g.why })));
  } else if (l.read) verdictText = 'Nothing the shops listed matches this line. Nova only prices what it can match by name.';
  else if (!view.noSource && Object.keys(view.chains || {}).every((c) => FAILED.has(view.chains[c]?.state))) verdictText = 'No shop answered today, so there is no price.';
  else verdictText = 'Not read yet. Nova reads each line once a day, one shop at a time.';
  const o = view._matched ? [...view._matched.values()].find((x) => x.line === l) : null;
  const card = o ? view._cards.get(o.id) : null;
  const lastAt = d ? d.pick.readAt : null;
  return {
    key, term: l.term || key, name: l.name, aisle: l.aisle, big, shares, fam: need.fam, typed: l.typed,
    meals: mealShares(l, view.meals || []),
    // the ticks on this line, so the sheet can say a price is for what is left
    part: l.items.some((i) => i.checked) && !l.got,
    stepItem: l.items[0]?.id, stepQty: Math.max(1, Number(l.items[0]?.qty) || 1),
    verdict: verdictText,
    points: card,
    ways,
    offFoot: d ? `Prices as Nova last read them${lastAt ? `, ${whenLabel(lastAt, now)}` : ''}. Nova prices it again when your Mac answers.` : null,
    foot: d ? `Prices read by Nova from each shop's own site${lastAt ? `, ${whenLabel(lastAt, now)}` : ''}, as listed online for Melbourne. A pack sold by weight is an "about" count. The pick counts cash only.` : null,
    dish: l.sources[0]?.from || null,
    pin: l.pin,
    pick: d ? { chain: d.pick.chain, id: d.pick.id, name: d.pick.name } : null,
    coles: view.chains?.c?.state === SELF ? colesUrl(l.name) : null,
  };
}

// The offer sheet's facts, from a card
export function offerFacts(card) {
  if (!card) return null;
  const facts = [];
  if (card.kind === 'gift') {
    facts.push({ g: 'pts', main: [{ rate: card.mult }, { text: ' a dollar: a $100 card earns ' }, { pts: card.pts }, { text: ', about ' }, { sv: dollars(card.worth) }], k: 'Worth it only for a card you would spend anyway. Valued at 2,000 points for $10.' });
  } else {
    const main = card.mult
      ? card.pts ? [{ rate: card.mult }, { text: ` a dollar on ${dollars(card.spend)} comes to ` }, { pts: card.pts }, { text: ', about ' }, { sv: money(card.worth) }] : [{ rate: card.mult }, { text: ' a dollar on what you spend there' }]
      : [{ pts: card.pts }, { text: ', about ' }, { sv: money(card.worth) }];
    facts.push({ g: 'pts', main, k: `${card.cond ? `${card.cond.slice(0, 120)}${card.cond.length > 120 ? '…' : ''} ` : ''}Valued at 2,000 points for $10.` });
    if (card.lineName) facts.push({ g: 'list', main: [{ text: 'On your list: ' }, { b: card.lineName }], k: up(card.whyFull.replace(/^On your list[,.] ?(and )?/, '')) });
  }
  facts.push({ g: 'clock', main: [{ text: 'Ends ' }, { b: card.endsLabel }], k: `${card.daysLabel}. It leaves this screen the morning after.` });
  facts.push({ g: 'mail', main: [{ text: 'Where Nova got it: ' }, { b: 'email' }], k: `${card.sourceLong}. ${card.personal ? 'Personalised, so another member may not have it.' : 'Open to every member.'}` });
  return facts;
}

export { fmtPts, endLabel, dayLabel, whenLabel, packWords };
