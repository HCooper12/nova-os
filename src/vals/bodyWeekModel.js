import { bodyWeekView, lastWorkedView, partSheetView, BODY_GUIDE } from '../bodyWeek.js';

// THE BODY MAP'S VIEW MODEL, ONE FOR BOTH IDIOMS (mockup 137). Summary's
// Train page (valsTrainSummary) and the cupertino Train card (valsWorkouts'
// trainToday) read this same object, so the figure, the Last worked list and
// a muscle's sheet can never say two different things.
//
// Nothing here writes on its own: the sheet is UI state (bodyPart), and his
// answer on the chest goes through App.bodyPartsAnswer, on the inbox rails.

// renderVals runs on every keystroke; the figure's model is rebuilt only
// when what it reads changes
let memo = { key: null, overview: null, value: null };

export function bodyWeekModel(app, overview, { askCoach } = {}) {
  const st = app.state;
  const o = overview || null;
  if (!o?.muscleWeek) return null;
  const parts = { ...(o.muscleParts || {}), ...(st.bodyPartsLocal || {}) };
  const seen = (st.guidesSeen || []).includes(BODY_GUIDE);
  const key = [seen, JSON.stringify(parts), st.bodyPart || '', !!st.bodyPartsBusy].join('|');
  if (memo.overview === o && memo.key === key) return memo.value;
  const now = new Date();
  const v = bodyWeekView({ overview: o, now, seen: seen ? [BODY_GUIDE] : [] });
  if (!v) return null;
  const sheet = st.bodyPart ? partSheetView(st.bodyPart, { overview: o, parts, now }) : null;
  const weekHas = new Set((o.muscleWeek.muscles || []).map((m) => m.muscle));
  const value = {
    v,
    lw: lastWorkedView(o.lastWorked, { now, deload: o.deload }),
    guide: { show: !seen, dismiss: () => app.dismissGuide(BODY_GUIDE) },
    sheet,
    // a muscle with sets or a target this week opens its sheet; one with
    // none points at when it last worked (the screen scrolls to it)
    hasSheet: (g) => weekHas.has(g),
    open: (g) => app.openBodyPart(g),
    close: () => app.closeBodyPart(),
    answer: (a) => app.bodyPartsAnswer('Chest', a),
    undo: () => app.bodyPartsAnswer('Chest', 'undo'),
    talk: askCoach ? () => {
      app.closeBodyPart();
      const r = sheet?.chest?.reason;
      askCoach(`Should my chest read as two parts, upper and mid? ${r ? `${r.first} This week that would read upper ${r.upper}, mid ${r.mid}.` : ''}`.trim());
    } : null,
    ask: askCoach || null,
    busy: !!st.bodyPartsBusy,
  };
  memo = { key, overview: o, value };
  return value;
}
