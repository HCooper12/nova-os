// WHAT HE LOGGED OFFLINE STAYS WHERE HE PUT IT (offline mode, 2 Nov 2026).
//
// Before this, a meal logged at a gym with no signal went into the Outbox and
// VANISHED from the day; a shopping line and a capture did the same. The
// write was safe, but the screen said it had not happened, which is the one
// thing Apple Notes never does. So every queued write is drawn back into the
// list it belongs to, marked `queued` (the screens say "waiting for your
// Mac"), and the mark goes the moment the Mac files it and the real row
// replaces it.
//
// Pure functions, applied to the live slices whenever the slices or the
// Outbox change. Each call strips every queued row first and re-adds the
// ones still queued, so applying it twice changes nothing, and a row whose
// item has landed (or was discarded) simply stops being added.
//
// Totals: a queued meal counts in the day's totals, exactly as the optimistic
// row of an online log does for the half second before the Mac answers. He
// ate it; only the filing waits. The row itself says so.
export const QUEUED_PREFIX = 'queued-';
export const isQueuedId = (id) => String(id ?? '').startsWith(QUEUED_PREFIX);
export const queuedItemId = (id) => String(id ?? '').slice(QUEUED_PREFIX.length);
export const QUEUED_WORDS = 'Waiting for your Mac';

const waiting = (outbox, kind) => (outbox || []).filter((i) => i && i.kind === kind && i.status === 'queued');
const notQueued = (rows, idOf = (r) => r.id) => (rows || []).filter((r) => !r?.queued && !isQueuedId(idOf(r)));

// local calendar day, the same shape the server's food log uses (YYYY-MM-DD)
export function localDay(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// a food day ({ date, entries }) with its queued meals; a payload without a
// date was logged to "today" as it was then, which is the day it was queued
export function foodDayWithQueued(day, outbox) {
  if (!day || !Array.isArray(day.entries)) return day;
  const add = waiting(outbox, 'food')
    .filter((i) => (i.payload?.date || localDay(new Date(i.queuedAt))) === day.date)
    .map((i) => ({
      id: QUEUED_PREFIX + i.id, name: i.payload.name, macros: i.payload.macros || { p: 0, c: 0, f: 0, kcal: 0 },
      source: i.payload.source || 'manual', ...(i.payload.items ? { items: i.payload.items } : {}),
      time: new Date(i.queuedAt).toTimeString().slice(0, 5), pending: true, queued: true,
    }));
  // MEAL TICKS KEPT ON THE PHONE (10 Dec: three ticks lost to a refused
  // vault read). The last word per meal wins, so a tick then an un-tick
  // cancel; a tick the Mac already has is not drawn twice; an un-tick hides
  // the Mac's row until it files.
  let kept = notQueued(day.entries);
  const before = kept.length;
  const isRotRow = (e, q) => e.source === 'rotation' && e.slot === q.slot && (e.recipeId === q.recipeId || !e.recipeId);
  for (const i of lastTicks(outbox, day.date).values()) {
    const q = i.payload;
    if (!q.eaten) { kept = kept.filter((e) => !isRotRow(e, q)); continue; }
    if (kept.some((e) => isRotRow(e, q))) continue;
    add.push({
      id: QUEUED_PREFIX + i.id, name: q.name || 'A meal', macros: q.macros || { p: 0, c: 0, f: 0, kcal: 0 },
      source: 'rotation', slot: q.slot, recipeId: q.recipeId,
      time: new Date(i.queuedAt).toTimeString().slice(0, 5), pending: true, queued: true,
    });
  }
  if (!add.length && before === day.entries.length && kept.length === before) return day;
  return { ...day, entries: [...kept, ...add] };
}

// the newest waiting tick per meal on one day
function lastTicks(outbox, date) {
  const last = new Map();
  for (const i of waiting(outbox, 'rotationEaten')) {
    if (!i.payload?.slot || !i.payload?.recipeId) continue;
    if ((i.payload.date || localDay(new Date(i.queuedAt))) !== date) continue;
    last.set(`${i.payload.slot}|${i.payload.recipeId}`, i);
  }
  return last;
}

// today's rotation with its waiting ticks drawn on the tiles, the same
// change toggleOptionEaten makes the moment he taps
export function rotationWithQueued(rot, outbox, today = localDay()) {
  if (!rot?.options) return rot;
  const last = lastTicks(outbox, today);
  if (!last.size) return rot;
  let options = null;
  let slots = null;
  for (const i of last.values()) {
    const q = i.payload;
    const list = (options || rot.options)[q.slot];
    const at = Array.isArray(list) ? list.findIndex((d) => d.id === q.recipeId) : -1;
    if (at < 0 || !!list[at].eaten === !!q.eaten) continue;
    const next = list.map((d, k) => (k === at ? { ...d, eaten: !!q.eaten, consumed: !!q.eaten } : d));
    options = { ...(options || rot.options), [q.slot]: next };
    const focused = next.find((d) => d.focus) || next[0] || null;
    slots = { ...(slots || rot.slots || {}), [q.slot]: focused ? { ...focused, options: next, optionCount: next.length, eatenCount: next.filter((d) => d.eaten).length } : null };
  }
  return options ? { ...rot, options, slots } : rot;
}

// A mark the overlay made keeps what it replaced, so an Undo that takes the
// waiting write back (a tick, a count, a removal) puts the row back exactly
// as the Mac last sent it, with no signal needed. Rows taken off with no Mac
// wait on the list object itself, with where they stood.
function pristine(list) {
  const rows = notQueued(list.items).map((it) => {
    if (!('_checked0' in it) && !('_qty0' in it) && !it.tickQueued) return it;
    const { _checked0, _qty0, tickQueued: _t, ...rest } = it;
    return { ...rest, ...(_checked0 !== undefined ? { checked: _checked0 } : {}), ...(_qty0 !== undefined ? { qty: _qty0 } : {}) };
  });
  for (const g of list._gone || []) {
    if (g?.row?.id && !rows.some((r) => r.id === g.row.id)) rows.splice(Math.min(Math.max(0, g.at | 0), rows.length), 0, g.row);
  }
  return rows;
}

export function shoppingWithQueued(list, outbox) {
  if (!list || !Array.isArray(list.items)) return list;
  const base = pristine(list);
  const have = new Set(base.map((i) => i.id));
  // PLANNED ON THE PHONE (mockup 142): each item already has its id, its
  // amount, its aisle and its meal, so it goes straight into its aisle,
  // joined to the same food, tickable, and only marks itself as waiting.
  // An id the list already has (the Mac has filed it) is not drawn twice.
  // An add from before 142 (names only) still waits to be sorted.
  const add = waiting(outbox, 'shopping').flatMap((i) => (i.payload?.items || []).map((it, n) => (i.payload?.planned && it.id
    ? (have.has(it.id) ? null : {
      id: it.id, name: it.name, amount: it.amount || null, source: it.source || null, checked: false, qty: Math.max(1, Number(it.qty) || 1),
      category: it.category || it.plannedCategory || 'Household & Other', queued: true,
    })
    : {
      id: `${QUEUED_PREFIX}${i.id}-${n}`, name: it.name, source: it.source || null, checked: false, qty: 1,
      category: 'Household & Other', pending: true, queued: true,
    })).filter(Boolean));
  // a tick made with no Mac (mockup 118): the item reads as ticked, marked
  // as waiting, until the Outbox drains and the server's list replaces it;
  // the same for a count changed and a line taken off with no Mac (142)
  const ticks = new Map();
  for (const t of waiting(outbox, 'shopTick')) for (const id of t.payload?.ids || []) ticks.set(id, !!t.payload.checked);
  const qtys = new Map();
  for (const t of waiting(outbox, 'shopQty')) if (t.payload?.id) qtys.set(t.payload.id, Math.max(1, Number(t.payload.qty) || 1));
  const gone = new Set(waiting(outbox, 'shopRemove').flatMap((t) => t.payload?.ids || []));
  const mark = (it, own) => {
    let out = it;
    if (ticks.has(it.id) && ticks.get(it.id) !== !!it.checked) out = { ...out, checked: ticks.get(it.id), tickQueued: true, ...(own ? {} : { _checked0: !!it.checked }) };
    else if (ticks.has(it.id)) out = { ...out, tickQueued: true };
    if (qtys.has(it.id) && qtys.get(it.id) !== it.qty) out = { ...out, qty: qtys.get(it.id), ...(own ? {} : { _qty0: it.qty }) };
    return out;
  };
  const stash = [];
  const kept = [];
  base.forEach((it, at) => { if (gone.has(it.id)) stash.push({ row: it, at }); else kept.push(mark(it, false)); });
  const added = add.filter((it) => !gone.has(it.id)).map((it) => mark(it, true));
  const items = [...kept, ...added];
  const same = !stash.length && !(list._gone || []).length && items.length === list.items.length && items.every((it, k) => it === list.items[k]);
  if (same) return list;
  const { _gone: _g, ...rest } = list;
  return stash.length ? { ...rest, items, _gone: stash } : { ...rest, items };
}

// the Inbox draws a capture with no routing yet as a card of its own
export function inboxWithQueued(inbox, outbox) {
  if (!inbox || !Array.isArray(inbox.items)) return inbox;
  const add = waiting(outbox, 'capture').map((i) => ({
    id: QUEUED_PREFIX + i.id, kind: null, text: i.payload?.text || i.label, status: 'classifying',
    source: i.payload?.source || 'text', mode: i.payload?.mode, createdAt: i.queuedAt,
    pendingLocally: true, queued: true,
  }));
  const kept = notQueued(inbox.items);
  if (!add.length && kept.length === inbox.items.length) return inbox;
  return { ...inbox, items: [...add, ...kept] };
}

export function todosWithQueued(todos, outbox) {
  if (!todos || !Array.isArray(todos.items)) return todos;
  const add = waiting(outbox, 'todo').map((i) => ({
    raw: QUEUED_PREFIX + i.id, text: i.payload?.text || i.label, checked: false, category: null, pending: true, queued: true,
  }));
  // the add's own optimistic row (`__pending__…`) is superseded by the queued one
  const kept = notQueued(todos.items, (r) => r.raw).filter((r) => !(add.length && String(r.raw || '').startsWith('__pending__')));
  if (!add.length && kept.length === todos.items.length) return todos;
  return { ...todos, items: [...kept, ...add] };
}

// his journal days ([{ date, sections }]) with the lines he wrote offline
export function journalWithQueued(days, outbox) {
  if (!Array.isArray(days)) return days;
  const add = waiting(outbox, 'journal').map((i) => {
    const at = new Date(i.queuedAt);
    const p = i.payload || {};
    return { date: localDay(at), section: {
      time: at.toTimeString().slice(0, 5), category: 'personal', by: 'Hayden', author: 'hayden',
      tag: p.tag || 'own', prompt: p.prompt || null, promptFrom: p.promptFrom || null,
      words: p.text, text: p.text, novaId: QUEUED_PREFIX + i.id, queued: true,
    } };
  });
  const had = days.some((d) => (d.sections || []).some((x) => x.queued));
  if (!add.length && !had) return days;
  let out = days.map((d) => ({ ...d, sections: (d.sections || []).filter((x) => !x.queued) }));
  for (const { date, section } of add) {
    const at = out.findIndex((d) => d.date === date);
    out = at === -1 ? [{ date, sections: [section] }, ...out] : out.map((d, n) => (n === at ? { ...d, sections: [...d.sections, section] } : d));
  }
  return out;
}

// a finished session waiting to file, drawn into the history it will join
export function historyWithQueued(sessions, outbox, routineId = null) {
  if (!Array.isArray(sessions)) return sessions;
  const add = waiting(outbox, 'session')
    .filter((i) => i.payload?.payload && (!routineId || i.payload.payload.routineId === routineId))
    .map((i) => ({
      ...i.payload.payload, id: QUEUED_PREFIX + i.id,
      date: localDay(new Date(i.queuedAt)), queued: true,
    }));
  const kept = notQueued(sessions);
  return add.length ? [...add, ...kept] : kept;
}

// every slice above at once: the state patch to merge after a sync, a boot
// hydrate, or a change to the Outbox. Only the keys that changed come back.
export function queuedPatch(st) {
  const out = {};
  const pairs = [
    ['liveFoodLog', foodDayWithQueued], ['liveFoodLogView', foodDayWithQueued], ['liveRotation', rotationWithQueued],
    ['liveShoppingList', shoppingWithQueued], ['liveInbox', inboxWithQueued], ['liveTodos', todosWithQueued],
    ['liveJournalEntries', journalWithQueued],
  ];
  for (const [key, fn] of pairs) {
    const next = fn(st[key], st.outbox);
    if (next !== st[key]) out[key] = next;
  }
  return out;
}
