import { chefCoachLine, talkTime } from '../chefCoachCard.js';
import { rotationSlotTiles } from '../fuelSummaryFacts.js';
import { dishTitle, logName } from '../dishTitle.js';
import { muscleVar } from '../muscleHue.js';
import { localDateISO } from '../localDate.js';

// CHEF AND COACH, ONE CARD (mockup 147, his yes 23 Dec 2026), for both idioms of
// Fuel and Train. The figures and the words are the server's (GET /one-plan,
// lib/onePlanView.js); the ordinary day's line is src/chefCoachCard.js, because
// only the phone knows what he ticked this second. Every action is an app
// method. Null when there is nothing true to say.

const OPEN_HUE = '95,105,190';
const STACK = { meal: 0, extra: 1, pre: 2, post: 3, open: 4 };

export function valsChefCoach(app, ctx, v) {
  const st = app.state;
  const P = st.liveOnePlan || null;
  const slots = v.rotationSlots || [];
  const live = !!v.foodLogVisible;
  if (!live && !P) return { chefCoach: null };
  const today = localDateISO();
  const fresh = !st.foodLogDate;
  const rot = st.liveRotation;

  const hueOf = (key) => `rgb(${slots.find((s) => s.key === key)?.hue || OPEN_HUE})`;
  const letterOf = (key) => slots.find((s) => s.key === key)?.letter || '+';
  const byName = new Map((v.routinesList || []).map((r) => [String(r.name).toLowerCase(), r]));
  const sessionHue = (name) => {
    const lead = byName.get(String(name || '').split(' and ')[0].toLowerCase())?.targetChips?.[0]?.muscle;
    return lead ? muscleVar(lead) : 'var(--nv-cy)';
  };

  // a decision, or the receipt of one he has just made (kept until he leaves
  // the page, so the bar he watched settle is still there to look at)
  const rc = st.planReceipt;
  const paint = (d) => d && {
    ...d,
    before: { ...d.before, segments: d.before.segments.map((s) => ({ ...s, hue: hueOf(s.slot) })) },
    after: { ...d.after, segments: d.after.segments.map((s) => ({ ...s, hue: hueOf(s.slot) })) },
    changes: d.changes.map((c) => ({ ...c, hue: hueOf(c.slot), letter: letterOf(c.slot) })),
    meta: `${d.day.when === 'today' ? 'Today' : d.day.short} · ${d.day.name || 'rest'}`,
  };
  const decision = paint(rc?.decision || P?.decision || null);
  const decide = decision ? {
    d: decision, on: !!rc, saving: rc?.status === 'saving', canUndo: !!rc?.recordId,
    yes: () => app.planYes(), no: () => app.planNo(), talk: () => app.planTalk(), undo: () => app.planUndo(),
  } : null;

  // the ordinary line
  const T = rotationSlotTiles(slots);
  const day = rot?.today?.date === today ? rot.today : P?.date === today ? { ...P.today } : null;
  const g = ctx.foodGap;
  const blind = !!(g?.lastLog && (g.active || g.onBreak));
  const left = blind || ctx.targetKcal == null ? null
    : { kcal: Math.round(ctx.targetKcal - (ctx.kcalCurrent || 0)), p: ctx.proteinTarget != null ? Math.max(0, Math.round(ctx.proteinTarget - (ctx.proteinCurrent || 0))) : 0 };
  const line = live && fresh ? chefCoachLine({ day, tiles: T.tiles, left }) : null;
  const def = line?.slot ? slots.find((s) => s.key === line.slot) : null;
  const T2 = v.kitchenThaw;
  const quiet = T2 && fresh ? {
    key: 'thaw', meta: { text: T2.session ? `Tomorrow: ${T2.session}` : 'Tomorrow' }, head: `Take ${/^[aeiou]/i.test(T2.title) ? 'an' : 'a'} ${T2.title.includes(' ') ? logName(T2.title) : T2.title.toLowerCase()} out of the freezer for tomorrow.`, cap: null, log: null, swap: null,
    thaw: { meals: T2.meals, freezer: T2.freezer, busy: T2.busy, done: T2.done },
  } : line ? {
    ...line,
    log: line.log ? { ...line.log, run: line.log.out ? () => app.openRecipe(line.log.id) : () => app.tickRotation(line.log.slot, line.log.id, true) } : null,
    // the other option in that slot; with only one, the rotation opens to pick another
    swap: line.log ? { label: line.alt ? `Swap to ${dishTitle(line.alt)}` : 'Pick another dish', run: line.canSwap ? def?.next || null : null } : null,
  } : null;

  const sheet = P ? {
    finish: P.finish, seen: P.date,
    scale: P.weekScale, target: P.targets?.kcal || null,
    week: P.week.map((d) => ({
      ...d, hue: d.session ? sessionHue(d.session.name) : null, word: d.session ? d.session.name.split(' and ')[0] : 'rest',
      // stacked from the ground: the day's meals, then what the workout adds, the
      // dinner that is an estimate on top
      segments: [...(P.shapes[d.kind]?.segments || [])].sort((a, b) => STACK[a.role] - STACK[b.role]).map((s) => ({ ...s, hue: hueOf(s.slot) })),
      total: P.shapes[d.kind]?.total || 0,
    })),
    needs: (P.needs || []).map((n) => ({
      ...n, hue: n.slot ? hueOf(n.slot) : 'var(--nv-ink60)', busy: st.planFridgeBusy === n.recipeId,
      frozen: n.ask ? () => app.planFridge(n, 'frozen') : null, gone: n.ask ? () => app.planFridge(n, 'gone') : null,
      open: () => app.openRecipe(n.recipeId),
    })),
    shop: (P.needs || []).some((n) => n.short > 0) && v.rotationShop ? () => app.planShop(v.rotationShop.dishes()) : null,
    shopping: !!st.shopWeek,
    cook: v.kitchenDoors?.needs || null,
    talk: (P.talk || []).map((x) => ({ ...x, when: talkTime(x.at) })),
    look: st.liveProfile?.intake?.facts ? { facts: st.liveProfile.intake.facts, save: (change) => app.planLook(change) } : null,
    failed: P.failed || [],
  } : null;

  // TRAIN: the thing that matters now in words, food or training, and the
  // receipt of a change he made to his week with Chef's answer joined to it
  const m = P?.move;
  const tr = st.planTrainReceipt;
  const train = sheet ? {
    receipt: tr ? { ...tr, undo: tr.undo ? () => app.undoTrainReceipt() : null, close: () => app.setState({ planTrainReceipt: null }) } : null,
    decide,
    says: decide ? null : m ? { head: m.head, coach: m.coach, chef: m.chef } : { head: P.quiet || 'Nothing needs changing this week.', coach: null, chef: null },
    sheet,
  } : null;

  // tonight's job goes before a change to the plan that can wait for the morning
  const first = quiet?.thaw && !rc ? null : decide;
  return { chefCoach: { fuel: first || quiet ? { decide: first, line: quiet, sheet, leave: () => app.clearPlanReceipt() } : null, train } };
}
