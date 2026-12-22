// THE MONDAY CHECK-IN, IN WORDS AND SHAPES (mockup 136, approved 13 Dec 2026).
//
// Pure: GET /api/fuel/checkin (server/lib/fuelReview.js checkinView) in, the
// page's view model out. Every sentence is written here by code from the
// figures the weekly review kept; nothing is estimated that the review did
// not already say. The chart configs reproduce the mockup's frames: the 7 Dec
// page draws the same 80.8 to 84.6 kg range, the same 1,950 to 2,500 steps.

export const KCAL_PER_KG = 7700;
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

const dayNum = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 864e5;
const addDays = (s, n) => new Date((dayNum(s) + n) * 864e5).toISOString().slice(0, 10);
export const dname = (s) => `${+s.slice(8, 10)} ${MON[+s.slice(5, 7) - 1]}`;
const dowOf = (s) => DOW[new Date(dayNum(s) * 864e5).getUTCDay()];
const shortDay = (s) => `${dowOf(s).slice(0, 3)} ${dname(s)}`;
const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('en-AU');
const signed = (n, dp = 2) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(dp)}`;
const round10 = (n) => Math.round(n / 10) * 10;
const word = (n) => (n >= 0 && n <= 10 ? WORDS[n] : String(n));
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// the planned pace's fan: the pace itself, and the dead band either side
// (100 kcal a day = 0.0909 kg a week), the band inside which nothing moves
function fanOf(f) {
  const s = f?.scale;
  if (!s?.fit || !s.paceKcal || f.goal === 'maintain') return null;
  const sign = f.goal === 'lose' ? -1 : 1;
  return { pace: sign * (s.paceKcal * 7 / KCAL_PER_KG), band: (f.burn?.deadBand ?? 100) * 7 / KCAL_PER_KG };
}

// The pace, in words: on pace when within the band of the plan
export function paceWord(f) {
  const s = f?.scale;
  if (!s || s.perWeek == null) return null;
  const fan = fanOf(f);
  if (!fan) return Math.abs(s.perWeek) <= 0.1 ? 'steady' : s.perWeek > 0 ? 'gaining' : 'losing';
  const diff = s.perWeek - fan.pace; // kg a week ahead (+) or behind (−) the plan, signed for losing
  if (Math.abs(diff) <= fan.band + 0.01) return 'on';
  return (f.goal === 'lose' ? diff > 0 : diff < 0) ? 'slower' : 'faster';
}

// One line of verdict. `full` adds "a day" the way the page and Home say it;
// the earlier-weeks list drops it.
export function headline({ verdict, figures: f, record, plan }, { full = true } = {}) {
  const aDay = full ? ' a day' : '';
  if (verdict === 'implausible') return 'The scale and your log disagree. Your numbers stay.';
  if (verdict === 'not-enough') return 'Not enough to judge this week. Your numbers stay.';
  if (verdict === 'no-intake') return 'No Intake yet, so there are no numbers to check.';
  const d = record?.deltaKcal ?? f?.next?.dKcal ?? null;
  if (verdict === 'propose' && d != null && d !== 0) {
    const pw = paceWord(f);
    const why = record?.why || (f?.burn?.newAdj != null ? (d > 0 ? 'burn-up' : 'burn-down') : 'facts');
    const eat = `Eat ${fmt(Math.abs(d))} ${d > 0 ? 'more' : 'less'}.`;
    if (why === 'burn-down') return `${pw === 'slower' ? 'Slower than planned.' : 'Your burn is lower than assumed.'} ${eat}`;
    if (why === 'burn-up') return `${pw === 'faster' ? 'Faster than planned.' : 'Your burn is higher than assumed.'} ${eat}`;
    if (f?.weightChange) return `Your weight is ${f.weightChange.to} kg now. ${eat}`;
    return `Your numbers moved. ${eat}`;
  }
  if (verdict === 'propose') {
    // calories stay: say what does change, never "+0" or "eat 0 more"
    const dp = record?.protein != null && plan?.protein != null ? record.protein - plan.protein : 0;
    if (dp !== 0) return `Eat ${fmt(Math.abs(dp))} g ${dp > 0 ? 'more' : 'less'} protein.`;
    return 'New numbers to look at.';
  }
  const kcal = plan?.kcal ?? f?.plan?.kcal;
  const keep = kcal ? ` Keep ${fmt(kcal)}${aDay}.` : '';
  const pw = paceWord(f);
  if (pw === 'on') return `On pace.${keep}`;
  if (pw === 'slower') return `A little slower than planned, and your numbers fit.${keep}`;
  if (pw === 'faster') return `A little faster than planned, and your numbers fit.${keep}`;
  return `Your numbers fit.${keep}`;
}

// the reason, as segments: [{t}, {t, b: true}] so figures can be bold
export function reason({ verdict, figures: f }) {
  if (!f) return null;
  const s = f.scale, food = f.food, burn = f.burn;
  const seg = [];
  const t = (x) => seg.push({ t: x });
  const b = (x) => seg.push({ t: x, b: true });
  if (verdict === 'not-enough' && f.needs) {
    const n = f.needs;
    const short = [];
    if (n.weighIns < n.needWeighIns) short.push(`${n.weighIns} of the ${n.needWeighIns} weigh-ins it needs`);
    if (n.spanDays < n.needSpan) short.push(`weigh-ins ${n.spanDays} days apart of the ${n.needSpan} it needs`);
    if (n.logged < n.needLogged) short.push(`${n.logged} of the ${n.needLogged} fully logged days it needs`);
    t(`The last ${n.windowDays} days have `); b(short.join(', ') || 'too little to judge'); t('. Your numbers stay as they are.');
    return seg;
  }
  if (!s?.perWeek && s?.perWeek !== 0) return null;
  const kg = Math.abs(s.perWeek).toFixed(2);
  if (verdict === 'implausible') {
    t(`The scale says you ${s.perWeek > 0 ? 'gained' : 'lost'} `); b(`${Math.abs(s.perWeek).toFixed(1)} kg`); t(' a week eating '); b(fmt(food.avgIn)); t(' a day. That would mean you burn about ');
    b(fmt(round10(burn.observed)));
    if (burn.side === 'high') t(' a day, more than even an athlete burns. A drop that fast is mostly water, so the check-in won\'t move your numbers on it.');
    else t(' a day, less than even a desk-bound day burns. So part of it is water, or food that didn\'t make the log, and the check-in won\'t move your numbers on it.');
    return seg;
  }
  t(`You ${s.perWeek > 0 ? 'gained' : 'lost'} `); b(`${kg} kg`); t(' a week eating '); b(fmt(food.avgIn)); t(' a day');
  if (food.over != null && Math.abs(food.over) >= 50) t(`, ${fmt(Math.abs(food.over))} ${food.over > 0 ? 'over' : 'under'} target`);
  t('. That puts your real burn at about '); b(fmt(round10(burn.observed)));
  if (burn.newAdj == null) {
    t(`, within ${burn.deadBand} of the ${fmt(burn.assumed)} your numbers already assume. Nothing to approve.`);
  } else {
    const lower = burn.observed < burn.assumed;
    t(`, ${lower ? 'under' : 'over'} the ${fmt(burn.assumed)} your numbers assume.`);
    const raw = burn.observed - burn.formula - burn.curAdj;
    if (Math.abs(raw) > burn.step) t(` A check-in moves ${burn.step} at most, so one odd month can't swing it.`);
  }
  return seg;
}

// a figure line: the week's kilos, with the plan or (refused) the log beside it
function figLine({ verdict, figures: f }) {
  const s = f?.scale;
  if (!s || s.perWeek == null) return null;
  const fan = fanOf(f);
  const em = verdict === 'implausible'
    ? `${f.food.counted} of ${f.food.total} days logged`
    : fan ? `plan ${signed(Math.round(fan.pace * 100) / 100)}` : 'maintain aims for 0';
  return { big: signed(s.perWeek), unit: 'kg a week', em };
}

// ------------------------------------------------------------- the chart --
const pad = (lo, hi, padLo, padHi) => ({ min: Math.floor((lo - padLo) * 5) / 5, max: Math.ceil((hi + padHi) * 5) / 5 });

// the target on a day: the history's step, else the plan, else nothing
export function stepAt(st, iso) {
  let v = st.targets?.[0]?.kcal ?? st.base ?? null;
  for (const t of st.targets || []) if (t.from <= iso) v = t.kcal;
  return v;
}

export function chartConfig(view, kind) {
  const L = view.latest, f = L?.figures;
  if (!f?.scale?.fit) return null;
  const fit = f.scale.fit;
  const asOf = L.on;
  const win = [fit.from.on, asOf];
  const fan = fanOf(f);
  const refused = L.verdict === 'implausible';
  const moving = L.verdict === 'propose';
  // the approved frames' ranges: Home and the checked page fit every dot drawn;
  // a week that moves is drawn shorter, so its range fits the four weeks it
  // read and an older dot may sit in the top margin (30 Nov: 81.0 to 84.2)
  const preset = kind === 'home'
    ? { from: addDays(win[0], -1), to: asOf, h: 72, only: 'win', padLo: 0.25, padHi: 0.4 }
    : refused ? { from: addDays(win[0], -7), to: addDays(asOf, 7), h: 110, axis: [win[0], asOf], padLo: 0.5, padHi: 0.3 }
      : moving ? { from: addDays(win[0], -7), to: addDays(asOf, 7), h: 120, axis: [win[0], asOf], padLo: 0.15, padHi: 0.3, rangeWin: true }
        : { from: addDays(win[0], -28), to: addDays(asOf, 7), h: 168, axis: [addDays(win[0], -21), win[0], asOf], padLo: 0.5, padHi: 0.3 };
  const dots = (view.around?.length ? view.around : f.weighIns)
    .filter((w) => w.on >= preset.from && w.on <= asOf)
    .filter((w) => preset.only !== 'win' || (w.on >= win[0] && w.on <= win[1]))
    .map((w) => ({ ...w, inWin: w.on >= win[0] && w.on <= win[1] }));
  const wk = (dayNum(fit.to.on) - dayNum(fit.from.on)) / 7;
  const fanEnds = fan && !refused ? [fit.from.kg + (fan.pace - fan.band) * wk, fit.from.kg + (fan.pace + fan.band) * wk, fit.from.kg + fan.pace * wk] : [];
  const vals = [...dots.filter((d) => !preset.rangeWin || d.inWin).map((d) => d.kg), fit.from.kg, fit.to.kg, ...fanEnds];
  let { min, max } = pad(Math.min(...vals), Math.max(...vals), preset.padLo, preset.padHi);
  // a dot left out of the range may use the 8px margin, never more
  const margin = 8 / (preset.h - 16) * (max - min);
  const outHi = Math.max(...dots.map((d) => d.kg)), outLo = Math.min(...dots.map((d) => d.kg));
  if (outHi > max + margin || outLo < min - margin) ({ min, max } = pad(Math.min(outLo, min), Math.max(outHi, max), 0.3, 0.3));
  const cfg = {
    kind, asOf, from: preset.from, to: preset.to, h: preset.h, min, max, win, only: preset.only || null,
    fit: [fit.from.on, fit.from.kg, fit.to.on, fit.to.kg],
    fan: fan && !refused ? fan : null,
    dots,
    axis: preset.axis || null, y: kind !== 'home', labels: kind !== 'home',
    // the water note rides a week that checked out, as in the approved frames:
    // a week that moves is about the decision, a refused one about the record
    mark: kind !== 'home' && !refused && !moving && f.water && f.water.on >= win[0] ? f.water.on : null,
    steps: null,
  };
  if (kind !== 'home' && !refused) {
    const targets = (view.targets || []).filter((t) => t.kcal != null);
    // with no target history the plan stands in, as the one flat step; with
    // neither there is nothing to draw, and no step or band is drawn
    const base = f.plan?.kcal ?? null;
    const at = (iso) => stepAt({ targets, base }, iso);
    const inRange = [at(cfg.from), ...targets.filter((t) => t.from > cfg.from && t.from <= cfg.to).map((t) => t.kcal)].filter((v) => Number.isFinite(v));
    const prop = moving && L.record?.kcal && inRange.length ? [asOf, L.record.kcal] : null;
    if (prop) inRange.push(prop[1]);
    if (inRange.length) {
      const smin = Math.floor((Math.min(...inRange) - 38) / 50) * 50, smax = Math.ceil((Math.max(...inRange) + 36) / 50) * 50;
      cfg.steps = { targets, base, smin, smax, prop, set: L.record?.status === 'approved', nope: L.record?.status === 'declined' || L.record?.status === 'retired' };
    }
  }
  return cfg;
}

// the burn on a number line: the formula, what his numbers assume with the
// dead band either side, and what the scale and log say he really burns
export function burnConfig(L) {
  const b = L?.figures?.burn;
  if (!b || b.observed == null) return null;
  const refused = L.verdict === 'implausible';
  const move = !refused && b.newAdj != null ? b.formula + b.newAdj : null;
  const pts = [b.formula, b.observed, ...(refused ? [b.floor] : [b.assumed - 100, b.assumed + 100]), ...(move ? [move] : [])];
  const lo = Math.min(...pts), hi = Math.max(...pts);
  // at least 550 kcal of scale, with room left of the lowest point for its
  // dot and label (the approved frames: 2,400, 2,400 and 2,050 to 2,950)
  const max = Math.ceil((hi + 75) / 50) * 50;
  return {
    min: Math.min(max - 550, Math.floor((lo - 70) / 50) * 50), max,
    formula: b.formula, measured: b.observed,
    assumed: refused ? null : b.assumed,
    floor: refused && b.side !== 'high' ? b.floor : null,
    move, step: b.step,
  };
}

// ----------------------------------------------------- that jump is water --
export function waterWords(w) {
  if (!w) return null;
  const title = `${dname(w.on)} · up ${w.rise.toFixed(1)} kg in ${word(w.days)} day${w.days === 1 ? '' : 's'}`;
  const span = w.from === w.to ? `On ${dname(w.from)}` : `From ${+w.from.slice(8, 10)}${w.from.slice(5, 7) === w.to.slice(5, 7) ? '' : ` ${MON[+w.from.slice(5, 7) - 1]}`} to ${dname(w.to)}`;
  const floor = w.unlogged.length ? `, and ${word(w.unlogged.length)} of those days ${w.unlogged.length === 1 ? 'was' : 'were'} not fully logged, so that is a floor` : '';
  let body;
  if (w.balance <= 0) {
    body = `${span} you ate about ${fmt(round10(-w.balance))} under it${floor}, so this was water and food in transit`;
  } else {
    const fat = Math.max(0.1, Math.round((w.balance / KCAL_PER_KG) * 10) / 10);
    body = `${span} you ate about ${fmt(round10(w.balance))} over it${floor}, about ${fat.toFixed(1)} kg of it real. The rest was water and food in transit`;
  }
  const big = w.maxDay && w.maxDay.kcal > w.burn ? ` (${dname(w.maxDay.date)} was ${fmt(w.maxDay.kcal)})` : '';
  const after = w.next ? ` ${cap(word(w.next.days))} day${w.next.days === 1 ? '' : 's'} later you weighed ${w.next.kg}.` : '';
  return { title, text: `A real kilo needs about ${fmt(KCAL_PER_KG)} kcal over your burn. ${body}${big}.${after}` };
}

// ---------------------------------------------------------- what it read --
function readRows(L) {
  const f = L.figures;
  if (!f) return null;
  const rows = [];
  const need = f.needs?.needWeighIns ?? 4;
  rows.push({ key: 'weigh', title: 'Weigh-ins', meta: `${f.weighIns.length} · it needs ${need}`, dots: f.weighIns.length, need });
  const hollow = f.food.days.filter((d) => !d.counted).length;
  const onTarget = f.food.over == null || Math.abs(f.food.over) < 50;
  rows.push({
    key: 'food', title: 'Food log', meta: `${f.food.counted} of ${f.food.total} days count`,
    strip: f.food.days.map((d) => ({ date: d.date, v: d.kcal && d.target ? Math.min(d.kcal / d.target, 1.5) / 1.5 : 0, gap: !d.counted, kcal: d.kcal })),
    from: f.food.days[0]?.date, to: f.food.days[f.food.days.length - 1]?.date,
    note: f.food.avgIn == null ? null
      : `${fmt(f.food.avgIn)} a day on the days that count, ${onTarget ? 'on target' : `${fmt(Math.abs(f.food.over))} ${f.food.over > 0 ? 'over' : 'under'} target`}.${hollow ? ` The ${word(hollow)} hollow day${hollow === 1 ? '' : 's'} had under half the day's target logged, so ${hollow === 1 ? 'it is' : 'they are'} left out.` : ''}`,
  });
  if (f.burn.observed != null) {
    const b = f.burn;
    const note = L.verdict === 'implausible'
      ? (b.side === 'high' ? 'More than an athlete burns, so it is not believed.' : 'Below a desk-bound day, so it is not believed.')
      : b.newAdj == null ? 'Inside the band, so nothing moves.'
        : `${b.observed < b.assumed ? 'Below' : 'Above'} the band, so the assumption moves ${Math.abs(b.newAdj - b.curAdj)} to ${fmt(b.formula + b.newAdj)}.`;
    rows.push({ key: 'burn', title: 'Your burn', meta: `${fmt(b.observed)} a day`, burn: true, note });
  }
  const a = f.activity;
  if (a) {
    const kept = !a.changed;
    let note;
    if (a.avgActive == null) note = `Only ${a.activeDays} days of active energy in Apple Health, too few to judge.`;
    else if (a.changed) note = `${fmt(a.avgActive)} kcal a day of active energy in Apple Health and ${a.perWeek} sessions a week both read as ${a.changed}.`;
    else if (a.byEnergy === a.level && (a.bySessions == null || a.bySessions === a.level)) note = `${fmt(a.avgActive)} kcal a day of active energy in Apple Health${a.perWeek != null ? ` and ${a.perWeek} sessions a week` : ''} both read as ${a.level}.`;
    else note = `${fmt(a.avgActive)} kcal a day of active energy reads as ${a.byEnergy}${a.perWeek != null ? `, ${a.perWeek} sessions a week as ${a.bySessions || 'neither'}` : ''}. The two do not agree, so it stays ${a.level}.`;
    rows.push({ key: 'move', title: 'Moving', meta: kept ? `${a.level}, kept` : `now ${a.changed}`, note });
  }
  const tw = f.twoWeeks;
  if (tw && tw.perWeek != null) {
    const faster = f.scale?.perWeek != null && tw.perWeek < f.scale.perWeek;
    const note = tw.verdict === 'stalled'
      ? 'Not dropping, with earned calories on.'
      : `${faster ? 'Faster than' : 'Slower than'} the four-week line, so earned calories are not getting in the way.`;
    rows.push({ key: 'two', title: 'Last two weeks', meta: `${signed(tw.perWeek)} kg a week`, note });
  }
  return rows;
}

function nextWeek(L, plan, today) {
  const f = L.figures;
  const rec = L.record;
  const cur = f?.plan || plan;
  if (!cur) return null;
  const n = rec?.kcal ? { kcal: rec.kcal, protein: rec.protein, carbs: rec.carbs, fat: rec.fat } : null;
  const chg = (a, b, u = '') => (a == null || b == null || a === b ? 'same' : `${a > b ? '+' : '−'}${fmt(Math.abs(a - b))}${u}`);
  const macros = [
    { key: 'protein', label: 'Protein', hue: 'pro', v: `${n?.protein ?? cur.protein} g`, ch: n ? chg(n.protein, cur.protein, ' g') : 'same' },
    { key: 'carbs', label: 'Carbs', hue: 'carb', v: `${n?.carbs ?? cur.carbs} g`, ch: n ? chg(n.carbs, cur.carbs, ' g') : 'same' },
    { key: 'fat', label: 'Fat', hue: 'fat', v: `${n?.fat ?? cur.fat} g`, ch: n ? chg(n.fat, cur.fat, ' g') : 'same' },
  ].map((m) => ({ ...m, changed: m.ch !== 'same' }));
  if (!n) return { kcal: fmt(cur.kcal), kcalLabel: 'Calories a day', kcalNote: 'same', macros, note: 'Nothing changes, so there is nothing to approve.' };
  const dk = n.kcal - cur.kcal;
  const changedNames = macros.filter((m) => m.changed).map((m) => m.label.toLowerCase());
  const list = changedNames.length > 1 ? `${changedNames.slice(0, -1).join(', ')} and ${changedNames[changedNames.length - 1]}` : changedNames[0];
  const yesLabel = dk !== 0 ? `Yes, eat ${fmt(Math.abs(dk))} ${dk < 0 ? 'less' : 'more'}` : list ? `Yes, change your ${list}` : 'Yes, use these numbers';
  return {
    kcal: fmt(n.kcal), kcalLabel: 'Calories a day, if you say yes',
    kcalNote: dk === 0 ? `stays ${fmt(cur.kcal)}` : `${dk < 0 ? '−' : '+'}${fmt(Math.abs(dk))} from ${fmt(cur.kcal)}`,
    macros, proposal: { id: rec.id, kcal: n.kcal, keep: cur.kcal, status: rec.status, canUndo: rec.canUndo, yesLabel, decidedOn: rec.decidedOn || null, setWhen: setWhen(rec.decidedOn, today) },
  };
}

function how(f) {
  const bf = f?.bodyFat;
  return [
    `Burn = what you ate − (kg a week × ${fmt(KCAL_PER_KG)} ÷ 7). ${fmt(KCAL_PER_KG)} kcal is the energy in a kilogram of body mass.`,
    'A day counts when at least 1,000 kcal and half that day\'s target are logged.',
    'The line is a straight fit through every weigh-in in the 28 days, so one heavy morning does not decide the week.',
    `Within ${f?.burn?.deadBand ?? 100} kcal of what your numbers assume, nothing changes. Otherwise it moves ${f?.burn?.step ?? 150} at most a week.`,
    bf?.measuredPct != null ? `Body fat is ${bf.measuredPct}% from Apple Health on ${dname(bf.measuredOn)}.`
      : bf?.now ? `Body fat was ${bf.range[0]}–${bf.range[1]}% at ${bf.now.atKg} kg. ${bf.now.lostKg} kg lighter, it is about ${bf.now.range[0]}–${bf.now.range[1]}% now if that was fat.`
      : bf?.range ? `Body fat stays your ${bf.range[0]}–${bf.range[1]}% estimate until Apple Health has a reading.`
        : 'Body fat: none yet, so your resting burn uses Mifflin-St Jeor.',
  ];
}

// --------------------------------------------------------- earlier weeks --
// "today" only when he answered today; otherwise the day, as the page names days
function setWhen(decidedOn, today) {
  if (!decidedOn) return null;
  return decidedOn === today ? 'today' : shortDay(decidedOn);
}

function earlierNote(e, latestOn) {
  const r = e.record;
  if (!r) return e.verdict === 'checked' ? 'Nothing changed.' : e.verdict === 'not-enough' ? 'Not enough to judge, so nothing moved.' : e.verdict === 'implausible' ? 'The record could not be right, so nothing moved.' : '';
  if (r.status === 'retired') {
    const by = dname(r.retiredBy || latestOn);
    if (r.retiredWhy === 'fit') return `Out of date: the ${by} check-in found your numbers fit, so this one retired and nothing changed.`;
    if (r.retiredWhy === 'replaced') return `Out of date: the ${by} check-in proposed different numbers, and its card replaced this one.`;
    return `Out of date: the ${by} check-in retired this one.`;
  }
  if (r.status === 'declined') return 'You said no.';
  if (r.status === 'approved') return r.decidedOn ? `You said yes. Yours from ${dname(r.decidedOn)}.` : 'You said yes.';
  if (r.status === 'undone') return 'You said yes, then undid it.';
  if (r.status === 'pending') return 'Still waiting on you in the Inbox.';
  return '';
}

// one model per payload and day: Home, the Fuel door and the page share it
let memo = { data: null, today: null, model: null };
export function checkinCached(data, today) {
  if (!data) return null;
  if (memo.data === data && memo.today === today) return memo.model;
  memo = { data, today, model: checkinModel(data, { today }) };
  return memo.model;
}

export function checkinModel(data, { today } = {}) {
  if (!data?.latest) return { state: 'none', foot: data?.nextOn ? `The first check-in runs on ${dowOf(data.nextOn)} ${dname(data.nextOn)}.` : null };
  const L = data.latest;
  const plan = L.figures?.plan || null;
  const status = L.record ? ({ pending: 'wait', undone: 'wait', approved: 'set', declined: 'nope', retired: 'nope' }[L.record.status] || null) : null;
  const now = today || data.today;
  const when = setWhen(L.record?.decidedOn, now);
  // a yes he gave on an earlier day never says "today"; with no day kept it says only that he said yes
  const statusText = { wait: 'Waiting on you', set: when ? `Yours from ${when}` : 'You said yes', nope: L.record?.status === 'retired' ? 'Out of date' : 'You said no' }[status] || null;
  const firstFood = L.figures?.food?.days?.[0]?.date;
  const winFrom = [L.figures?.weighIns?.[0]?.on, firstFood].filter(Boolean).sort()[0];
  const replayed = L.figures?.verified === 'replay-unverified';
  const view = {
    on: L.on,
    dayLabel: shortDay(L.on),
    subtitle: `${dowOf(L.on)} ${dname(L.on)}${winFrom ? ` · ${dname(winFrom)} to ${dname(L.on)}` : ''}${replayed ? ', replayed' : ''}`,
    verdict: L.verdict,
    status, statusText,
    headline: headline({ verdict: L.verdict, figures: L.figures, record: L.record, plan }),
    reason: reason({ verdict: L.verdict, figures: L.figures }),
    fig: figLine({ verdict: L.verdict, figures: L.figures }),
    chart: chartConfig(data, 'page'),
    homeChart: chartConfig(data, 'home'),
    burn: burnConfig(L),
    water: L.verdict === 'checked' ? waterWords(L.figures?.water) : null,
    read: readRows(L),
    next: L.verdict === 'implausible' || L.verdict === 'not-enough' ? null : nextWeek(L, plan, now),
    how: L.figures ? how(L.figures) : null,
    // the refusal's one action: what would make next Monday judge
    action: L.verdict === 'implausible' || L.verdict === 'not-enough' ? 'Weigh in on three mornings this week, so next Monday has a clearer line.' : null,
    // no figures were kept and the replay did not reproduce the week: the lines, plainly
    linesOnly: !L.figures ? (L.lines || []) : null,
    recordId: L.record?.id || null,
  };
  const cap7 = L.figures?.scale?.perWeek;
  view.caption = cap7 != null && view.fig ? `${view.fig.big} kg a week · ${view.fig.em}` : null;
  const earlier = [
    { on: L.on, label: shortDay(L.on), line: headline({ verdict: L.verdict, figures: L.figures, record: L.record, plan }, { full: false }), note: 'This week', tone: 'now', undo: null },
    ...(data.earlier || []).map((e) => ({
      on: e.on, label: shortDay(e.on),
      line: headline({ verdict: e.verdict, figures: e.figures, record: e.record, plan: e.figures?.plan || null }, { full: false }),
      note: earlierNote(e, L.on),
      tone: e.record?.status === 'declined' ? 'no' : 'old',
      undo: e.record?.canUndo && e.record.retiredWhy !== 'replaced' ? e.record.id : null,
    })),
  ];
  return {
    state: 'ready',
    latest: view,
    earlier,
    foot: `Weeks that changed nothing were not kept before now. From the build on, every Monday is. Next check-in: ${dowOf(data.nextOn)} ${dname(data.nextOn)}.`,
    // Home: the Monday it ran, and any day a card it filed waits on him
    homeToday: L.on === (today || data.today) || L.record?.status === 'pending' || L.record?.status === 'undone',
    door: { sub: `${shortDay(L.on)} · ${L.verdict === 'propose' && (L.record?.status === 'pending' || L.record?.status === 'undone') ? 'waiting on you' : L.verdict === 'checked' && paceWord(L.figures) === 'on' ? 'on pace' : L.verdict === 'propose' ? 'new numbers' : L.verdict === 'checked' ? 'numbers fit' : 'numbers stay'}` },
  };
}
