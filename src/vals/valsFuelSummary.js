import { isQueuedId, QUEUED_WORDS } from '../outboxOverlay.js';
import { dtf } from './fmt.js';
import { recentFeed } from '../recipeRecentView.js';
import { localDateISO } from '../localDate.js';
import { plateInstrument, proteinLine, logRows, tonightRotation, rotationStrip, rotationSlotTiles, likelyNow } from '../fuelSummaryFacts.js';
import { fuelRead } from '../fuelRead.js';
import { shortDate, gapDaysWords, restWords } from '../foodGap.js';
import { fuelNow, workoutEventFor } from '../fuelNow.js';
import { getFuelCards, fuelCardRuns, FUEL_CARDS } from '../fuelCards.js';
import { dayWord, loggedLine } from '../fuelDay.js';
import { relogMemo, usualNow, whenShort, amountLabel, logPayload } from '../relogFacts.js';

// THE SUMMARY FUEL PAGE's view model (mockup 59, variation A, his pick on
// 27 Sep 2026: "Fuel: option A"). Fuel is the plate: one instrument, the
// composer under it, the day's log as rows, one rotation row, and two doors.
//
// Like valsSummary and valsIndex it takes the MERGED view model and goes
// last in App.renderVals: it reshapes what valsRecipes already built (the
// composer, the itemised lines, the Undo rails, the recipe overlay's every
// action, Pick it up) and computes nothing a second time. The one derivation
// it owns, the plate, is src/fuelSummaryFacts.js, from the same ctx fields
// Home's Body ring reads. Every action below is an EXISTING app method: this
// file adds no write path. Null under every style but `summary`.

const CATEGORY = { 'CORE DAILY MEALS': 'Core', 'ROTATION / SWAP MEALS': 'Rotation', TREATS: 'Treats' };
// the rotation's own labels win (13 Oct: Pre-workout and Meal 1-3, keys kept);
// these only stand in when a rotation carries none
const SLOT_NAMES = { preworkout: 'Pre-workout', breakfast: 'Meal 1', lunch: 'Meal 2', dinner: 'Meal 3' };
const SLOT_LETTERS = { preworkout: 'P', breakfast: '1', lunch: '2', dinner: '3' };
const round = (n) => Math.round(Number(n) || 0);
const RECIPE_CAT = { 'CORE DAILY MEALS': 'Core', 'ROTATION / SWAP MEALS': 'Rotation', TREATS: 'Treats' };
const kc = (n) => round(n).toLocaleString('en-AU');
const weekday = (iso, style = 'long') => dtf('en-AU', { weekday: style }).format(new Date(`${iso}T12:00:00`));
const longDay = (iso) => dtf('en-AU', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${iso}T12:00:00`)).replace(/,/g, '');

export function valsFuelSummary(app, ctx, v) {
  const st = app.state;
  if (st.novaStyle !== 'summary') return { fuelSummary: null };

  const live = !!v.foodLogVisible;
  const bank = v.recipeBankState;
  // what the page as a whole can honestly show
  const state = live ? 'live' : bank === 'demo' ? 'demo' : bank === 'loading' ? 'loading' : bank || 'missing';

  // ---- the plate: Home's fields, one instrument -------------------------
  const inst = plateInstrument({
    proteinCurrent: ctx.proteinCurrent, proteinTarget: ctx.proteinTarget,
    kcalCurrent: ctx.kcalCurrent, targetKcal: ctx.targetKcal, earnedKcal: ctx.earnedKcal, earnedLabel: ctx.earnedLabel,
    c: v.dayMacros?.c, f: v.dayMacros?.f,
  });
  const now = new Date();
  // A BREAK IN THE LOG (mockup 143 frame 6): every number is a dash and the
  // foot names the last log. A day simply not logged yet, after one he did,
  // stays as it always was.
  const g = ctx.foodGap;
  const unlogged = !!(g?.lastLog && (g.active || g.onBreak));
  // CARBS LEFT, FAT TO GO (frame 7): carbs are what the calories leave once
  // protein and fat are in, so they read "left"; fat is a floor (0.8 g/kg,
  // held to the share the evidence supports), so it reads "to go". Both from
  // his Intake's own numbers; without them the plate shows grams as before.
  const plan = st.liveProfile?.intake?.plan;
  const meter = (value, target) => ({ value: round(value), target, pct: Math.round(Math.min(1, Math.max(0, round(value) / target)) * 100) });
  const cT = Number(plan?.carbsG) > 0 ? Math.round(plan.carbsG) : null;
  const fT = Number(plan?.fatG) > 0 ? Math.round(plan.fatG) : null;
  const cw = v.fuelWeek?.calWeek;
  const plate = live ? {
    ...inst,
    when: dtf('en-AU', { weekday: 'long' }).format(now),
    unlogged,
    since: unlogged ? g.sinceWord : null,
    line: unlogged ? (g.onBreak ? `On a break since ${shortDate(g.lastLog.date)}` : `Last log ${g.sinceLong}`) : proteinLine(inst.protein),
    macros2: !unlogged && (cT || fT) ? {
      carbs: cT ? { ...meter(inst.carbs.value, cT), word: inst.carbs.value > cT ? `${round(inst.carbs.value - cT)} over` : `${cT - round(inst.carbs.value)} left` } : null,
      fat: fT ? { ...meter(inst.fat.value, fT), word: inst.fat.value >= fT ? 'floor met' : `${fT - round(inst.fat.value)} to go` } : null,
    } : null,
    hasWeek: !!(v.fuelWeek || v.fuelCross || v.askProteinVerdict),
    // the week's calories beside today's (17 Oct 2026); a day not logged
    // leaves its budget and is named, never counted as zero (mockup 143)
    weekKcal: cw && cw.budget != null ? {
      eaten: cw.eaten, budget: cw.budget, pct: cw.pct, left: cw.left, over: cw.over, gaps: cw.gaps,
      slots: unlogged ? cw.days.map((d) => ({ key: d.date, letter: d.letter, state: d.state })) : null,
      right: unlogged ? `${cw.gaps} ${cw.gaps === 1 ? 'day' : 'days'} not logged`
        : cw.gaps ? `${gapDaysWords(cw.days)} not logged`
          : cw.over > 0 ? `${kc(cw.over)} over` : `${kc(cw.left)} left`,
      rest: !unlogged && cw.gaps ? restWords(cw.days) : null,
    } : null,
  } : null;
  // THE FIRST LOG BACK (frame 7): directly under the plate, with its Undo
  const fb = st.foodBackReceipt;
  const backReceipt = live && fb?.first ? {
    key: `back-${fb.at}`, at: fb.at, tone: 'fuel', icon: 'check', note: true, title: fb.first.name,
    sub: `First log since ${fb.since}. The days between stay out of your averages.`,
    undo: () => app.undoFirstLogBack(),
  } : null;

  // ---- the day in view ----------------------------------------------------
  const viewingPast = !!st.foodLogDate;
  const rawEntries = (viewingPast ? st.liveFoodLogView?.entries : st.liveFoodLog?.entries) || [];
  const shaped = new Map(logRows(rawEntries).map((r) => [r.id, r]));
  const days = (v.foodLogDays || []).map((d, i) => ({
    key: d.key, active: d.active, pick: d.pick,
    label: i === 0 ? 'Today' : i === 1 ? 'Yesterday' : weekday(d.key),
    short: i === 0 ? 'Today' : weekday(d.key, 'short'),
    num: Number(d.key.slice(8, 10)),
  }));
  const at = Math.max(0, days.findIndex((d) => d.active));
  const prev = days[at + 1] || null;
  const next = at > 0 ? days[at - 1] : null;
  const viewIso = viewingPast ? st.foodLogDate : null;

  const rows = (v.foodLogEntries || []).map((e) => {
    const s = shaped.get(e.id) || {};
    const macros = { p: e.p, c: e.c, f: e.f, kcal: e.kcal };
    return {
      id: e.id, name: e.name, time: s.time || null, p: e.p, kcal: e.kcal, tail: s.tail || '',
      sub: s.sub || `${e.p} g protein · ${kc(e.kcal)} kcal`,
      fromRotation: !!s.fromRotation, edited: e.edited,
      // logged with no Mac: on the plate and in the totals, filed when it is
      // back (outboxOverlay.js); delete takes it out of the Outbox
      // the Mac answered but could not write it: kept, not waiting on a signal
      queued: isQueuedId(e.id) ? (st.foodHeldError && !st.outboxOffline ? 'Kept on this phone' : QUEUED_WORDS) : null,
      // the lines are the entry's own; its figures are the server's sum of them
      lines: e.items.map((it) => ({ id: it.id, name: it.grams ? `${it.name}, ${it.grams} g` : it.name, sub: it.macros.replace(/(\d+)P · /, '$1 g protein · '), remove: it.remove })),
      relog: () => app.relogFoodItem({ name: e.name, macros }),
      // every row comes off; a rotation row un-ticks its slot for that day
      // (app.removeFoodLogRow, through valsRecipes' e.remove)
      remove: e.remove,
      removeWord: s.fromRotation ? 'Remove and un-tick' : 'Remove',
      edit: e.edit,
      editing: e.editing,
      toRecipe: () => app.openAddRecipeFrom({ name: e.name, macros }),
    };
  });

  // THE RECEIPTS: a removal leaves its way back for the 30 seconds App keeps
  // it (foodEntryUndo / foodItemUndo, the same rails the toast's Undo rides)
  const receipts = [];
  if (st.foodEntryUndo?.entry) {
    const en = st.foodEntryUndo.entry;
    receipts.push({ key: `entry-${en.id}`, at: st.foodEntryUndo.at || Date.now(), title: `${en.name || 'That meal'} removed`,
      sub: `${round(en.macros?.p)} g and ${kc(en.macros?.kcal)} kcal came off the plate`, undo: () => app.undoFoodLogEntry() });
  }
  if (st.foodItemUndo?.item) {
    const it = st.foodItemUndo.item;
    receipts.push({ key: `item-${it.id || it.name}`, at: st.foodItemUndo.at || Date.now(), title: `${it.name || 'That line'} dropped`,
      sub: `${round(it.macros?.p)} g and ${kc(it.macros?.kcal)} kcal came off ${st.foodItemUndo.entry?.name || 'the meal'}`, undo: () => app.undoFoodLogItem() });
  }
  // a rotation row taken off un-ticks its slot (src/fuelDay.js removalFor),
  // and its way back re-ticks it on the same day
  const rr = st.rotationReceipt;
  if (rr?.kind === 'untick') {
    const word = dayWord(rr.date);
    receipts.push({ key: `rot-${rr.slot}-${rr.recipeId}`, at: rr.at || Date.now(), title: `${rr.name} removed${word ? ` from ${word}` : ''}`,
      sub: `Un-ticked${rr.macros ? ` · ${round(rr.macros.p)} g, ${kc(rr.macros.kcal)} kcal off the plate` : ' from the rotation'}`, undo: () => app.undoRotationReceipt() });
  }
  // an add to a day that is not today says where it landed (his lasagne)
  const lr = st.foodLoggedReceipt;
  if (lr?.entry && dayWord(lr.date)) {
    receipts.push({ key: `logged-${lr.entry.id}`, at: lr.at || Date.now(), tone: 'fuel', icon: 'check', title: loggedLine(lr.entry.name, lr.date),
      sub: `${round(lr.entry.macros?.p)} g and ${kc(lr.entry.macros?.kcal)} kcal on ${weekday(lr.date)}'s plate`,
      undo: () => app.undoLoggedReceipt(lr.entry, lr.date) });
  }
  receipts.sort((a, b) => b.at - a.at);

  const tot = v.foodLogTotals || { p: 0, kcal: 0 };
  const history = (st.liveFoodHistory || []).map((it) => ({
    key: it.key, name: it.name, seen: it.count > 1 ? `${it.count} times` : '',
    sub: `${round(it.macros?.p)} g protein · ${kc(it.macros?.kcal)} kcal`,
    relog: () => app.relogFoodItem(it),
    toRecipe: () => app.openAddRecipeFrom({ name: it.name, macros: it.macros }),
  }));

  const log = live ? {
    heading: viewingPast ? `${weekday(viewIso)}'s log` : "Today's log",
    viewingPast,
    rows,
    empty: viewingPast ? `Nothing was logged on ${weekday(viewIso)}.` : 'Nothing logged yet today. The field above takes it in words, a photo or a barcode.',
    total: rows.length ? `${rows.length} ${rows.length === 1 ? 'entry' : 'entries'} · ${kc(tot.kcal)} kcal · ${round(tot.p)} g protein, the whole day` : null,
    prev: prev ? { label: prev.label, go: prev.pick } : null,
    next: next ? { label: next.label, go: next.pick } : null,
    days: viewingPast ? days : null,
    receipts,
    edit: v.foodEdit,
    history: { open: !!v.foodHistoryOpen, toggle: v.toggleFoodHistory, loaded: v.foodHistoryLoaded, items: history },
  } : null;

  // ---- the composer: every way in, and what grows under it ---------------
  const typed = String(st.foodDescribeInput || '').trim().toLowerCase();
  // INSTANT MATCHES (13 Oct, faster logging): three letters and his rotation,
  // his past logs and his recipes answer under the field, no model wait. A
  // rotation dish or a past log is logged by the tap; a recipe opens for its
  // portion. Return still asks Nova to estimate anything new.
  // from the start of a word: "kin" finds Kinder, not pumpkin
  const wordStart = new RegExp(`(^|[^a-z0-9])${typed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);
  const hay = (n) => wordStart.test(String(n || '').toLowerCase());
  const recipeMatches = [];
  if (live && typed.length >= 3) {
    const seenNames = new Set();
    const push = (m) => { const k = m.name.toLowerCase(); if (seenNames.has(k) || recipeMatches.length >= 4) return; seenNames.add(k); recipeMatches.push(m); };
    for (const s of v.rotationSlots || []) {
      for (const o of s.options || []) {
        if (hay(o.name)) push({ id: `rot:${s.key}:${o.id}`, kind: 'log', name: o.name, sub: `Rotation · ${s.name} · ${o.p} g protein · ${kc(o.kcal)} kcal`, open: o.eaten ? () => app.relogFoodItem({ name: o.name, macros: { p: o.p, c: o.c, f: o.f, kcal: o.kcal } }) : () => app.tickRotation(s.key, o.id, true) });
      }
    }
    for (const it of st.liveFoodHistory || []) {
      if (hay(it.name)) push({ id: `hist:${it.key}`, kind: 'log', name: it.name, sub: `${it.count > 1 ? `Logged ${it.count} times` : 'Logged before'} · ${round(it.macros?.p)} g protein · ${kc(it.macros?.kcal)} kcal`, open: () => app.relogFoodItem(it) });
    }
    for (const r of st.liveRecipes || []) {
      if (r.macros && hay(r.name)) push({ id: r.id, kind: 'recipe', name: r.name, sub: `From your recipes · ${round(r.macros.p)} g protein · ${kc(r.macros.kcal)} kcal`, open: () => app.openRecipe(r.id) });
    }
  }
  const manualHasData = !!(v.foodLogName || v.foodLogP || v.foodLogC || v.foodLogF || v.foodLogKcal);
  const composer = live ? {
    value: v.foodDescribeInput, set: v.setFoodDescribeInput, onKey: v.describeFoodKey,
    dictBase: () => v.foodDescribeValue || '',
    canSend: v.canDescribeFood, send: v.describeFoodSearch,
    busy: !!v.foodScanBusy, slow: !!v.foodScanSlow,
    addPhotos: v.addFoodScanPhotos, openBarcode: v.openBarcodeScanner, armSnap: v.armFoodSnap,
    photos: v.foodScanPhotos, photoCount: v.foodScanCount, runScan: v.runFoodScan, canRunScan: v.canRunFoodScan,
    note: v.foodScanNote, setNote: v.setFoodScanNote,
    error: v.foodScanError || v.foodLogError || null,
    question: v.foodScanQuestion ? {
      text: v.foodScanQuestion, canAnswer: v.foodScanCanAnswer, answer: v.foodScanAnswer, setAnswer: v.setFoodScanAnswer,
      send: v.answerFoodScan, dismiss: v.dismissFoodScanQuestion,
    } : null,
    pending: v.foodLogPending,
    read: v.foodRead || null,
    refine: v.foodRefine,
    manual: {
      hasData: manualHasData,
      name: v.foodLogName, setName: v.setFoodLogName,
      fields: [
        { key: 'p', label: 'Protein', value: v.foodLogP, set: v.setFoodLogP },
        { key: 'c', label: 'Carbs', value: v.foodLogC, set: v.setFoodLogC },
        { key: 'f', label: 'Fat', value: v.foodLogF, set: v.setFoodLogF },
        { key: 'kcal', label: 'kcal', value: v.foodLogKcal, set: v.setFoodLogKcal, hint: v.foodLogKcalHint !== 'kcal' ? v.foodLogKcalHint : '' },
      ],
      submit: v.submitFoodLog, busy: !!v.foodLogBusy,
    },
    saveToRecipe: v.canSaveScanToRecipe ? v.saveScanToRecipe : null,
    again: (v.foodQuickLog || []).map((it) => ({ key: it.key, name: it.name, p: it.p, kcal: it.kcal, log: it.log })),
    recipeMatches,
    logsTo: viewingPast ? `Entries land on ${longDay(viewIso)}` : null,
  } : null;

  // ---- mockup 101 (13 Oct): one tile per slot, Likely now, Right now, the read
  // Every figure below is computed by code from what the page already holds;
  // every action is an existing app method. Today only: a past day shows its
  // log and rotation, not a read of a day that is over.
  const slotDefs = v.rotationSlots || [];
  const slotTiles = rotationSlotTiles(slotDefs);
  const tiles = live ? {
    tiles: slotTiles.tiles.map((t) => {
      const def = slotDefs.find((d) => d.key === t.slot);
      return {
        ...t,
        toggle: t.empty ? null : () => app.tickRotation(t.slot, t.id, !t.eaten),
        swap: t.canSwap && def?.next ? def.next : null,
      };
    }),
    nextKey: slotTiles.nextIndex >= 0 ? slotTiles.tiles[slotTiles.nextIndex].key : null,
    line: slotTiles.dishes ? `${slotTiles.eaten} of ${slotTiles.dishes} eaten${viewingPast ? ` on ${weekday(viewIso)}` : ' today'}` : null,
    dayKey: `${viewIso || 'today'}:${viewingPast ? (st.liveFoodLogView ? 'in' : 'wait') : 'in'}`,
    addMeal: v.rotationAddMeal || null,
  } : null;

  const nowMin = now.getHours() * 60 + now.getMinutes();
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const todayEntries = st.liveFoodLog?.entries || [];
  const fresh = live && !viewingPast;
  const restPlan = slotTiles.tiles.filter((t) => !t.empty && !t.eaten)
    .map((t) => ({ label: t.slotName, p: t.p, kcal: t.kcal, c: t.c, f: t.f }));
  const read = fresh ? fuelRead({
    logged: todayEntries.length,
    p: ctx.proteinCurrent || 0, kcal: ctx.kcalCurrent || 0, f: v.dayMacros?.f || 0, c: v.dayMacros?.c || 0,
    proteinTarget: ctx.proteinTarget ?? null, kcalTarget: ctx.targetKcal ?? null,
    rest: restPlan,
  }) : null;

  const routine = ctx.todayRoutine || null;
  const wEvent = routine ? workoutEventFor(routine.name, st.liveCalendar) : null;
  const nowRaw = fresh ? fuelNow({
    nowMin,
    slots: slotTiles.tiles.map((t) => ({
      key: t.slot, label: t.slotName, eaten: t.eaten, alt: t.alt,
      focus: t.empty ? null : { id: t.id, name: t.name, p: t.p, kcal: t.kcal, portionsLeft: t.portionsLeft, out: t.out },
    })),
    p: ctx.proteinCurrent || 0, proteinTarget: ctx.proteinTarget ?? null,
    workout: routine ? { name: routine.name, time: wEvent?.time || null, done: st.liveStreaks?.lastWorkoutDate === todayKey } : null,
  }) : null;
  const act = (a) => {
    const def = slotDefs.find((d) => d.key === a.slot);
    if (a.kind === 'tick') return () => app.tickRotation(a.slot, a.id, true);
    if (a.kind === 'swap') return def?.next || null;
    if (a.kind === 'open') return () => app.openRecipe(a.id);
    return null; // 'kitchen' is the page's own sheet
  };
  const nowCard = nowRaw ? {
    ...nowRaw,
    clock: dtf('en-AU', { hour: 'numeric', minute: '2-digit' }).format(now).replace(/\s/g, ' ').toLowerCase(),
    actions: nowRaw.actions.map((a) => ({ ...a, run: act(a) })),
  } : null;

  const likely = fresh ? likelyNow({ tiles: slotTiles.tiles, history: st.liveFoodHistory || [], nowMin }).map((x) => ({
    ...x,
    hue: x.slot ? (slotDefs.find((d) => d.key === x.slot)?.hue ? `rgb(${slotDefs.find((d) => d.key === x.slot).hue})` : null) : null,
    log: x.kind === 'relog' ? () => app.relogFoodItem(x.item) : () => app.tickRotation(x.slot, x.id, true),
  })) : [];

  // ---- LOG AGAIN (mockup 110, his yes 4 Nov): the rail in Likely now's
  // place and the sheet behind "All", everything he has logged that is not
  // in today's rotation (src/relogFacts.js derives all of it). Every write
  // is app.relogAt / relogChange / relogUndoMany.
  const rotNames = (v.rotationSlots || []).flatMap((s) => (s.options || []).map((o) => o.name));
  const R = live && Array.isArray(st.liveFoodRecent) ? relogMemo(st.liveFoodRecent, rotNames, now) : null;
  const relog = R ? {
    today: R.today,
    total: R.foods.length,
    foods: R.foods,
    regulars: R.regulars,
    days: R.days,
    rail: fresh || viewingPast ? R.foods.slice(0, 12).map((f) => {
      const usual = usualNow(f, now);
      const amt = f.last.amount;
      const m = f.last.macros;
      const when = whenShort(f.last, R.today);
      const mid = f.kind === 'count' ? amountLabel(f, amt) : `${round(m.p)} g`;
      return {
        key: f.key, name: f.base, food: f, amount: amt, usual, p: round(m.p), kcal: round(m.kcal),
        when, mid,
        // "usual now" leads when it is true; the time follows
        sub: usual ? { lead: 'usual now', rest: [f.last.time || when, mid] } : { lead: null, rest: [when, mid, `${kc(m.kcal)} kcal`] },
      };
    }) : [],
    log: (food, amt, exact) => { const pl = logPayload(food, amt, exact); return app.relogAt(pl.name, pl.macros); },
    change: (entry, date, food, amt) => { const pl = logPayload(food, amt); return app.relogChange(entry, date, pl.name, pl.macros); },
    undo: (entries, date) => app.relogUndoMany(entries, date),
    // Return in the sheet's search asks Nova, the same as the field above
    describe: (text) => { app.setState({ foodDescribeInput: text }, () => v.describeFoodSearch?.()); },
    targetKcal: ctx.targetKcal ?? null,
    logsTo: viewingPast ? weekday(viewIso) : null,
  } : null;

  // ---- the rotation: one row, and the whole of it behind the row --------
  const slotList = (v.rotationSlots || []).map((s) => ({ key: s.key, name: s.name }));
  const tonight = live ? tonightRotation(ctx.rotation, slotList) : null;
  const filled = (v.rotationSlots || []).filter((s) => s.recipeName);
  // THE STRIP (3 Oct 2026): every dish in every slot, tickable in place,
  // reading and writing the day the log is showing (app.tickRotation)
  const strip = rotationStrip(v.rotationSlots || []);
  const rec = st.rotationReceipt?.kind === 'tick' ? st.rotationReceipt : null;
  const rotation = live ? {
    state: tonight ? 'next' : filled.length ? 'done' : 'empty',
    tonight,
    tick: tonight ? () => app.tickRotation(tonight.slot, tonight.id, true) : null,
    untick: (slot, id) => app.tickRotation(slot, id, false),
    strip: {
      tiles: strip.tiles.map((t) => ({
        ...t,
        toggle: t.empty ? null : () => app.tickRotation(t.slot, t.id, !t.eaten),
      })),
      nextKey: strip.nextIndex >= 0 ? strip.tiles[strip.nextIndex].key : null,
      line: strip.dishes ? `${strip.eaten} of ${strip.dishes} eaten${viewingPast ? ` on ${weekday(viewIso)}` : ' today'}` : null,
      // the day, and whether its log has arrived: the strip scrolls its next
      // dish into view once per day, after that day's ticks are known
      dayKey: `${viewIso || 'today'}:${viewingPast ? (st.liveFoodLogView ? 'in' : 'wait') : 'in'}`,
    },
    receipt: rec ? {
      key: `tick-${rec.slot}-${rec.recipeId}-${rec.at}`, at: rec.at, title: loggedLine(rec.name, rec.date),
      sub: rec.macros ? `${round(rec.macros.p)} g and ${kc(rec.macros.kcal)} kcal went on ${dayWord(rec.date) ? `${weekday(rec.date)}'s` : 'the'} plate${!rec.date && rec.portionsLeft != null ? ', one came out of the fridge' : ''}` : 'It went on the plate',
      undo: () => app.undoRotationReceipt(),
    } : null,
    openDish: tonight ? () => app.openRecipe(tonight.id) : null,
    slots: v.rotationSlots || [],
    addMeal: v.rotationAddMeal,
    // the cart on the heading and the week's receipt (mockup 143 frame 9)
    shop: v.rotationShop || null,
    tiles,
    eatenLine: filled.length ? `${filled.filter((s) => s.consumed).length} of ${filled.length} eaten today` : 'Nothing planned for today',
  } : null;

  // ---- the doors ------------------------------------------------------------
  const k = v.pickItUp;
  const pickAvailable = !!k?.available;
  const doors = {
    recipes: {
      count: live ? (st.liveRecipes || []).length : bank === 'demo' ? (v.recipeList || []).length : null,
      open: () => app.openFuelRecipes(),
      sub: bank === 'demo' ? 'The demo bank, as a list' : 'Your bank, as a list',
    },
    // the Monday check-in (mockup 136): its last verdict, gold while a card waits
    checkin: v.checkinDoor || null,
    pickItUp: pickAvailable ? {
      open: k.open ? () => {} : k.toggle,
      sub: k.summaryLoaded && !k.countLine ? 'No catalogue yet' : 'What to buy with what’s left',
    } : null,
  };
  // Pick it up as a sheet: its own panel, unchanged. A result logs through
  // the portion sheet, which sits below this sheet, so the sheet steps aside
  // first rather than opening the portion choice behind itself.
  const close = () => app.setState({ eatOutOpen: false });
  const pickItUpSheet = pickAvailable ? {
    open: !!k.open,
    close,
    k: {
      ...k,
      results: k.results.map((r) => ({ ...r, log: () => { close(); r.log(); } })),
      pairs: k.pairs.map((pr) => ({ ...pr, log: () => { close(); pr.log(); } })),
    },
  } : null;

  // ---- Recipes, as its own page -------------------------------------------
  const kcalLeft = ctx.targetKcal != null ? Math.max(0, Math.round(ctx.targetKcal - (ctx.kcalCurrent || 0))) : null;
  // MOCKUP 127: Recent first (the day each arrived, and the reels that did
  // not land), then the categories with their counts, then Fits today
  const all = st.liveRecipes || [];
  const catCount = (label) => (label === 'All' ? all.length : all.filter((r) => RECIPE_CAT[r.category] === label).length);
  const recentOn = live && st.recipeFilter === 'Recent';
  const scope = [
    ...(live ? [{ key: 'Recent', label: 'Recent', active: recentOn, pick: () => { app.setState({ recipeFilter: 'Recent' }); app.loadRecipesRecent(); } }] : []),
    ...(v.recipeFilters || []).map((f) => ({ key: f.label, label: f.label, n: live ? catCount(f.label) : null, active: f.active && !recentOn, pick: f.go })),
    ...(v.recipeFitsAvailable && kcalLeft != null ? [{ key: 'fits', label: 'Fits today', aria: `Fits the ${kcalLeft.toLocaleString('en-AU')} kcal left today`, active: v.recipeFitsOn, pick: v.toggleRecipeFits, fits: true }] : []),
  ];
  const rowOf = (r) => {
    const toggles = r.slotToggles || [];
    const on = toggles.filter((x) => x.active);
    return {
      key: r.name, id: r.id || null, name: r.name,
      p: r.macrosPending ? null : round(r.p), kcal: r.macrosPending ? null : round(r.kcal),
      tag: r.tag || '',
      makes: r.meta || r.time || '',
      // macros not set yet: said in words, never a 0 g / 0 kcal, with what it makes
      sub: r.macrosPending ? `Macros not set${r.meta || r.time ? ` · ${r.meta || r.time}` : ''}` : (r.tag || ''),
      rotation: on.length ? `${on[0].title} rotation` : '',
      reel: !!r.reel,
      pending: !!r.macrosPending,
      photoUrl: r.photoUrl || null,
      letter: String(r.name || '?').trim().charAt(0).toUpperCase(),
      open: r.open,
      slot: toggles.length ? {
        letter: on[0]?.label || null,
        names: on.map((x) => x.title),
        choices: toggles.map((x) => ({ key: x.key, letter: x.label, name: x.title, active: x.active, toggle: x.onClick })),
      } : null,
    };
  };
  const bankRows = (v.recipeList || []).map(rowOf);
  let recent = null;
  if (recentOn) {
    const byId = new Map(bankRows.filter((r) => r.id).map((r) => [r.id, r]));
    const feed = recentFeed(st.recipesRecent, byId, st.recipeJustAdded, localDateISO());
    recent = {
      state: st.recipesRecentState === 'error' && !feed ? 'error' : feed ? 'ready' : 'loading',
      error: st.recipesRecentError || null,
      retryLoad: () => app.loadRecipesRecent(),
      feed,
      undo: () => app.undoRecipeJustAdded(),
      act: (a) => {
        if (!a?.action) return;
        if (a.action.kind === 'open' && a.action.recipeId) app.openRecipe(a.action.recipeId);
        else if (a.action.kind === 'retry' && a.action.recordId) { app.inboxAction(a.action.recordId, 'retry'); app.toastMsg('Nova is trying that reel again. It shows here when it lands.'); }
        else app.openAddRecipe();
      },
    };
  }
  const recipesPage = {
    open: st.fuelView === 'recipes' && st.screen === 'recipes',
    back: () => app.closeFuelRecipes(),
    search: v.recipeSearch, setSearch: v.setRecipeSearch,
    placeholder: 'Search recipes or ingredients',
    count: live ? `${all.length} recipes` : null,
    scope,
    rows: recentOn ? [] : bankRows,
    recent,
    bankState: bank,
    bankNote: v.recipeBankNote,
    demo: bank === 'demo',
    addNew: v.recipeAddVisible ? v.openAddRecipe : null,
  };

  // ---- the recipe, as a sheet ---------------------------------------------
  const recipeSheet = v.recipeOpen ? buildRecipeSheet(app, st, v, { live }) : null;

  // ---- the bottom of the page, in his order (src/fuelCards.js) -----------
  // The cards below the composer, each switchable and draggable in the same
  // Health-style sheet as Home's Pinned. A card with nothing to draw is
  // skipped, never drawn empty; a hidden one is one tap away in the sheet.
  const cardList = st.fuelCards || getFuelCards();
  const present = { log: !!log, history: !!log && !relog, rotation: !!rotation, recipes: true, pick: !!doors.pickItUp, checkin: !!doors.checkin };
  const cards = {
    runs: fuelCardRuns(cardList, present),
    hidden: cardList.filter((c) => !c.on).length,
    edit: {
      open: !!st.fuelCardsEditOpen,
      show: () => app.openFuelCardsEdit(),
      close: () => app.closeFuelCardsEdit(),
      setList: (list) => app.setFuelCards(list),
    },
    rows: cardList.map((c) => ({ ...c, present: present[c.key] !== false })),
    all: FUEL_CARDS.length,
  };

  return {
    fuelSummary: {
      state,
      cards,
      bankNote: v.recipeBankNote,
      plate,
      backReceipt,
      week: { data: v.fuelWeek || null, cross: v.fuelCross || null, askProtein: v.askProteinVerdict || null, askCalories: v.askWeekCalories || null },
      composer,
      // Fuel's + (mockup 144): a new recipe, as the Recipes page starts one
      newRecipe: live ? () => app.openAddRecipe() : null,
      likely,
      relog,
      now: nowCard,
      read,
      log,
      rotation,
      doors,
      pickItUpSheet,
      recipesPage,
      recipeSheet,
    },
  };
}

// Which rotation slots a recipe can be planned into, and where it already is.
function slotChoices(app, st, id) {
  const rot = st.liveRotation;
  if (!rot || !id) return [];
  const order = rot.order || Object.keys(SLOT_NAMES);
  return order.map((key) => {
    const name = rot.labels?.[key] || SLOT_NAMES[key] || key;
    return {
      key, name,
      letter: SLOT_LETTERS[key] || String(name).slice(0, 1).toUpperCase(),
      active: (rot.options?.[key] || []).some((d) => d.id === id),
      toggle: () => app.toggleRotationSlot(key, id),
    };
  });
}

function buildRecipeSheet(app, st, v, { live }) {
  const liveOr = live ? (st.liveRecipes || []).find((r) => r.id === st.openRecipeId) || null : null;
  const demoOr = !liveOr && Array.isArray(app.recipes) ? app.recipes.find((r) => r.id === st.openRecipeId) || null : null;
  const activeAlt = liveOr ? (liveOr.alternates || []).find((a) => a.id === st.recipeAltSelected) || null : null;
  const baseMacros = activeAlt?.macros || liveOr?.macros || (demoOr ? { p: demoOr.p, c: demoOr.c, f: demoOr.f, kcal: demoOr.kcal } : null);
  const slots = liveOr ? slotChoices(app, st, liveOr.id) : [];
  // slot names are names now ("Meal 3", "Pre-workout"), so their case stays
  const inSlots = slots.filter((s) => s.active).map((s) => s.name);
  const meta = liveOr
    ? [activeAlt ? `Version: ${activeAlt.label}` : null, CATEGORY[liveOr.category] || liveOr.category, liveOr.makes || null,
      inSlots.length ? `in today's ${inSlots.join(' and ')}` : null].filter(Boolean).join(' · ')
    : demoOr ? `${demoOr.tag} · ${demoOr.time} · demo recipe` : '';
  const logName = liveOr ? (activeAlt ? `${liveOr.name} (${activeAlt.label})` : liveOr.name) : '';
  const portions = v.orPortions;
  const removals = v.ingredientRemovals || [];
  // THE RECIPE PAGE (29 Sep 2026): the same view model the cupertino page
  // renders — meta row, scale, the scaled checklist, the method — so the
  // sheet can never lack a field the page has
  const P = v.recipePage || null;

  return {
    id: st.openRecipeId,
    name: v.orName,
    meta,
    description: v.orDescription || null,
    live: !!liveOr,
    photo: liveOr ? { url: v.orPhotoUrl, busy: v.orPhotoUploadBusy, onFile: v.onRecipePhotoFile, reveal: P?.hero?.reveal || null } : null,
    macros: baseMacros ? { p: round(baseMacros.p), c: round(baseMacros.c), f: round(baseMacros.f), kcal: round(baseMacros.kcal), raw: baseMacros } : null,
    // a live recipe with no macros yet: the sheet says so in gold, offers the
    // editor to add them, and Log it waits (never a zero on his plate)
    pending: liveOr && !baseMacros ? { add: v.orAddMacros || null } : null,
    // ONE portion picker, and Log it: the existing recipe-portion write
    // (logRecipePortion), handed the version he is looking at
    log: liveOr && baseMacros ? (factor, custom = '') => {
      app.setState({ foodRecipePick: { id: liveOr.id, name: logName, macros: baseMacros }, foodPortionFactor: factor, foodPortionCustom: String(custom || '') },
        () => app.logRecipePortion());
    } : null,
    logsTo: st.foodLogDate ? `Logs to ${longDay(st.foodLogDate)}` : null,
    fridge: portions ? {
      left: portions.left, out: portions.out,
      more: () => (portions.left == null ? portions.set(1) : portions.cooked(1)),
      less: portions.left > 0 ? portions.ate : null,
      stop: portions.left != null ? portions.stop : null,
    } : null,
    page: P,
    // the lines as the batch he is looking at (scaled), for the per-line
    // shopping list and the removal pipeline; group labels are the page's
    lines: (P ? P.ingredients.filter((it) => !it.group) : []).map((it) => ({
      key: it.key, name: it.line, raw: it.raw, dropped: it.dropped,
      toggle: it.drop, shop: it.shop,
    })),
    removals: removals.length ? {
      count: removals.length,
      names: removals,
      canToday: !!v.removalCanToday,
      today: () => v.confirmRemovalSave('today'),
      keep: () => v.confirmRemovalSave('alt'),
    } : null,
    shopping: liveOr && P?.shopping ? {
      whole: P.shopping.whole ? P.shopping.add : null,
      // the scaled batch, dropped lines left out (recipePage.shopping)
      all: !P.shopping.whole && P.shopping.count > 0 ? P.shopping.add : null,
      count: P.shopping.count,
      scaled: P.shopping.scaled,
      allOn: !!P.shopping.allOn,
    } : null,
    shopReceipt: P?.shopReceipt || null,
    tweak: v.orShowTweak ? {
      value: v.recipeTweakInput, set: v.setRecipeTweakInput, onKey: v.recipeTweakKey, submit: v.submitRecipeTweak,
      setValue: v.setRecipeTweakValue, submitVoice: v.submitRecipeTweakVoice, dictError: v.recipeDictationError,
      busy: !!v.recipeTweakBusy, error: v.recipeTweakError, preview: v.recipeTweakPreview,
      photos: v.recipeTweakPhotos, addPhotos: v.addRecipeTweakPhotos,
      save: v.saveRecipeTweak, saveToday: v.saveRecipeTweakToday, discard: v.discardRecipeTweak,
    } : null,
    ask: v.orShowAskNova ? { msgs: v.recipeMsgs, value: v.recipeInput, set: v.setRecipeInput, onKey: v.recipeKey, send: v.sendRecipe } : null,
    rotation: slots.length ? { slots, inSlots } : null,
    method: v.orSteps || [],
    versions: {
      list: v.orAlternates || [],
      rename: v.renameAltId ? { value: v.renameValue, set: v.setRenameValue, onKey: v.renameKey, commit: v.commitRename, cancel: v.cancelRename, error: v.renameError } : null,
    },
    notes: v.orNotes || [],
    edit: v.orCanEdit ? { editing: v.orEditing, start: v.startEdit, target: v.orEditTarget } : null,
    editReceipt: v.recipeEditReceipt || null,
    remove: v.orDelete ? { armed: !!v.orDeleteArmed, run: v.orDelete } : null,
    close: v.closeRecipe,
  };
}
