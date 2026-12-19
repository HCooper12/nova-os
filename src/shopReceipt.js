// EVERY LINE, ACCOUNTED FOR (mockup 142, his yes 19 Dec 2026).
//
// His words: "not knowing if the ingredients have all been added, not being
// in the correct quantities, doubled up with other recipes having the same
// ingredient". A recipe's Add all used to say "Added to shopping list ✓" and
// nothing else. Now the phone plans the add itself, line by line, before
// anything leaves it: each line's amount and name (src/shopAmount.js), its
// aisle (src/shopAisle.js), the same food already on the list from another
// meal (src/shopFood.js), and a count with no unit. The plan is what goes on
// the list, with or without a signal, and the receipt the recipe page draws
// is that same plan: nothing on it is written by a model or guessed.
//
// Two pure halves: planAdd (the items and a row per line) and receiptView
// (what the page draws for a plan at a stage). Tested in
// server/test/shopReceipt.test.js against his real recipes.

import { splitForAdd, unclearAmount } from './shopAmount.js';
import { guessCategory } from './shopAisle.js';
import { foodKey, fmtNeed, shortDish, isDish, up } from './shopFood.js';
import { lineNeed } from './shopPrice.js';

// the aisle a receipt line names, short (the list's own labels, AISLES)
export const SHORT_AISLE = {
  'Produce': 'Produce', 'Meat & Protein': 'Meat', 'Dairy & Eggs': 'Dairy', 'Pantry & Seasonings': 'Pantry',
  'Frozen': 'Frozen', 'Bakery': 'Bakery', 'Beverages': 'Drinks', 'Household & Other': 'Household',
};
const amountOf = (its) => {
  const n = lineNeed(its);
  if (n.fam !== 'any') return fmtNeed(n);
  return its.map((i) => i.amount).filter(Boolean).join(' + ') || String(its.length);
};
const whose = (source) => (isDish(source) ? `for ${source}` : 'you added');

/** The add, planned on the phone. `lines` are the recipe's lines as he sees
 * them (scaled, dropped ones left out); `items` the list as it is now;
 * `memory` the aisles his list has learned; `newId(n)` an item id.
 * Returns { items, rows }: the items to file, and one row per line. Pure. */
export function planAdd({ lines, source = null, items = [], memory = {}, newId }) {
  const planned = [];
  const rows = [];
  const open = (items || []).filter((i) => i && i.name && !i.checked);
  (lines || []).forEach((raw, n) => {
    const text = String(raw ?? '').replace(/\s+/g, ' ').trim();
    if (!text) return;
    const s = splitForAdd({ name: text, source });
    if (!s.name) return;
    const guess = guessCategory(s.name, memory);
    const item = { id: newId(n), name: s.name, amount: s.amount || null, category: guess.category || 'Household & Other', source: source || null, qty: 1, sure: !!guess.sure };
    planned.push(item);
    const food = foodKey(s.name);
    const others = open.filter((i) => foodKey(i.name) === food);
    const need = unclearAmount(item);
    let join = null;
    if (others.length) {
      const bySrc = new Map();
      for (const o of others) {
        const k = o.source || '';
        if (!bySrc.has(k)) bySrc.set(k, []);
        bySrc.get(k).push(o);
      }
      const parts = [...bySrc.entries()].map(([src, its]) => ({ source: src || null, amount: amountOf(its) }));
      const total = lineNeed([item, ...others]);
      join = { food, parts, total: total.fam === 'any' ? null : fmtNeed(total) };
    }
    rows.push({
      key: item.id, n, text, name: s.name, amount: s.amount || null, food,
      cat: item.category, aisle: SHORT_AISLE[item.category] || 'Household',
      kind: need ? 'need' : join ? 'join' : 'add', join, need,
    });
  });
  return { items: planned, rows };
}

// "Joins the 750 g for Cheesy Pizza Bowls: beef mince, 2.75 kg"
export function joinWords(join) {
  if (!join) return '';
  const parts = join.parts.map((p) => `${p.amount} ${whose(p.source)}`).join(' and the ');
  return `Joins the ${parts}${join.total ? `: ${join.food}, ${join.total}` : ''}`;
}
// "Paprika joins the omelette’s."
function joinsShort(row) {
  const p = row.join.parts[0];
  const short = p.source && isDish(p.source) ? shortDish(p.source) : null;
  return `${up(row.food)} joins ${short ? `${short}’s` : `the ${row.food} ${whose(p.source)}`}.`;
}
const namesOf = (rows) => up(rows.map((r) => r.name).join(', '));

const MAX = 5;

/** The three steps (on this phone, on your list, in your vault) and the
 * note under them, for a receipt at its stage. Shared by the recipe page's
 * receipt and the week's (src/shopWeek.js): one reading of "where is it". Pure. */
export function stagesOf(r, { all, joins }) {
  const vault = r.stage === 'vault';
  const waiting = !vault && (r.offline || r.error);
  const them = all === 1 ? 'it' : `all ${all}`;
  const sorted = `sorted${joins ? ' and joined' : ''} on this phone, so you can shop from it.`;
  return {
    steps: [
      { key: 'phone', label: 'On this phone', done: true },
      { key: 'list', label: 'On your list', done: true },
      { key: 'vault', label: 'In your vault', done: vault, wait: waiting ? (r.offline ? 'when your Mac is back' : 'when your Mac can write it') : null, sending: !vault && !waiting },
    ],
    half: !vault,
    note: !waiting ? null : r.offline
      ? `No signal. Your list has ${them} now, ${sorted}`
      : `${r.error}. Your list has ${them} now, ${sorted}`,
  };
}

/** What the recipe page draws for a receipt (App state shopReceipt):
 * { plan, stage: 'list' | 'vault', offline, error, expanded, already }.
 * Pure. */
export function receiptView(r) {
  if (!r?.plan) return null;
  const rows = r.plan.rows;
  const n = r.plan.items.length;
  const already = Math.max(0, Number(r.already?.count) || 0);
  const joins = rows.some((x) => x.join);
  const lineOf = (x) => ({
    key: x.key, kind: x.kind, text: x.text, aisle: x.aisle,
    why: x.kind === 'need' ? null : x.join ? joinWords(x.join) : null,
    need: x.kind === 'need' ? x.need.say : null,
  });

  // the lines with no amount fold into one, where they stood in the recipe
  const bare = rows.filter((x) => !x.amount && x.kind !== 'need');
  let shown;
  let fold = null;
  if (bare.length >= 2 && rows.length - bare.length + 1 <= MAX) {
    const pantry = bare.every((x) => x.cat === 'Pantry & Seasonings');
    const joined = bare.filter((x) => x.join);
    fold = {
      key: 'fold', kind: 'fold',
      label: `${bare.length} ${pantry ? 'seasonings' : 'without amounts'}`,
      why: ['One of each, since the recipe gives no amounts.', ...joined.map(joinsShort)].join(' '),
      rows: bare.map(lineOf),
    };
    const at = rows.indexOf(bare[0]);
    shown = rows.filter((x) => !bare.includes(x)).map(lineOf);
    shown.splice(rows.slice(0, at).filter((x) => !bare.includes(x)).length, 0, fold);
  } else if (rows.length <= MAX) {
    shown = rows.map(lineOf);
  } else {
    // joins and lines that need him never hide behind Show
    const hoist = rows.filter((x) => x.kind !== 'add');
    const rest = rows.filter((x) => x.kind === 'add');
    const vis = hoist.length >= MAX - 1 ? hoist : [...hoist, ...rest.slice(0, MAX - 1 - hoist.length)];
    const hidden = rows.filter((x) => !vis.includes(x));
    shown = vis.map(lineOf);
    if (hidden.length) shown.push({ key: 'more', kind: 'more', label: `${hidden.length} more`, why: namesOf(hidden), rows: hidden.map(lineOf) });
  }
  if (r.expanded) shown = shown.flatMap((x) => (x.rows ? x.rows : [x]));
  if (already) shown.push({ key: 'already', kind: 'already', label: `${already} already on`, why: up(r.already.names || '') || null });

  const { steps, half, note } = stagesOf(r, { all: n + already, joins });
  return {
    count: n + already,
    of: n + already,
    steps, half, note,
    rows: shown,
    canShow: !r.expanded && shown.some((x) => x.rows),
    undone: !!r.undone,
  };
}
