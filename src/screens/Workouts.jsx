import SessionClockEdit from '../SessionClockEdit.jsx';
import { css } from '../css.js';
import { TickButton } from '../TickButton.jsx';
import { muscleVar } from '../muscleHue.js';
import { AlsoWorks, AlsoSegment } from '../AlsoWorks.jsx';
import { FormCheckPanel } from '../FormCheckPanel.jsx';
import { LocalInput } from '../LocalInput.jsx';
import { Interactive } from '../Interactive.jsx';
import { Term } from '../Glossary.jsx';
import { TypeText } from '../TypeText.jsx';
import { ChatMarkdown } from '../ChatMarkdown.jsx';
import { TrainToday } from '../TrainToday.jsx';
import { SafeVisual } from '../SafeVisual.jsx';
import { VoicePanel } from '../VoicePanels.jsx';
import { Eyebrow, TextAction, Chip, Tag, Meta, Segmented, isAppleStyle, ScreenHead, AttachStrip, AttachPending, Button } from '../Controls.jsx';
import { useStickToBottom } from '../useStickToBottom.js';
import { CoachChangesBanner, CoachSuggestionDeck } from '../CoachSuggestions.jsx';
import { RingTile } from '../RingTile.jsx';
import { ProgramCard, ProgramPage } from '../ProgramPage.jsx';
import { ChefCoachTrain, CoachPageTurn } from '../ChefCoach.jsx';
import { TrainSummary } from './TrainSummary.jsx';
import { SessionSummary } from './SessionSummary.jsx';
import { ConsultFlow } from '../motion/ConsultFlow.jsx';
import { RecordBanner } from '../motion/RecordBanner.jsx';
import '../motion/recordBanner.css';
import { useRef } from 'react';
import { useSearchMotion } from '../motion/useSearchMotion.js';
import { SearchCount } from '../motion/SearchCount.jsx';
import { DayPlanSheet } from '../DayPlanSheet.jsx';
import { RoutineEditor, RoutineTitleEdit } from '../RoutineEditor.jsx';
import { ReachLine, ReachDots } from '../ReachMarks.jsx';

// THE MATERIAL PASS (5 Sep 2026, "Nova feels stiff"): labels and tap targets
// on this screen are set through src/Controls.jsx — sentence case in the UI
// face under the Apple styles, the console idiom under Command. The two
// button helpers below do the same for filled/outlined buttons.
const cap = (s) => { const t = String(s || '').toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };
const outline = (color, extra = {}) => (isAppleStyle()
  ? { cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', font: '600 14px var(--nv-font-ui)', padding: '10px 16px', borderRadius: '999px', background: `color-mix(in srgb, ${color} 12%, transparent)`, color, border: '1px solid transparent', ...extra }
  : { cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', font: 'var(--nv-micro-m)', textTransform: 'uppercase', padding: '9px 16px', borderRadius: '8px', border: `1px solid color-mix(in srgb, ${color} 35%, transparent)`, color, background: `color-mix(in srgb, ${color} 06%, transparent)`, ...extra });

// Inputs render at 16px (global rule in index.css) so iOS never zoom-jumps on
// focus — widths/padding here are sized for that, not the old 11–12px text.
const numInputStyle = { width: '48px', background: 'var(--nv-well)', border: '1px solid color-mix(in srgb, var(--nv-ink) 15%, transparent)', borderRadius: '6px', padding: '7px 4px', color: 'var(--nv-ink)', fontSize: '16px', fontFamily: "var(--nv-font-mono)", textAlign: 'center', outline: 'none' };
// Inputs FLEX on a phone — 7 fixed-width columns overflowed 390px and
// pushed the done-tick (the most-tapped control in the app) off the row;
// his report, 19 Aug. The tick alone keeps a hard 40px target.
// ONE column template for the set header and every set row beneath it, so a
// label can never sit over the wrong number. Order: set no · [weight] ·
// reps · RPE · RIR · type · tick · remove. The weight column disappears for
// bodyweight work, in both the header and the rows, together.
const setCols = (isBodyweight) =>
  `20px ${isBodyweight ? '' : 'minmax(44px,1fr) '}minmax(44px,1fr) 44px 38px 32px 40px 26px`;

const setInputStyle = { flex: '1 1 48px', width: 'auto', minWidth: '40px', background: 'var(--nv-well)', border: '1px solid color-mix(in srgb, var(--nv-ink) 15%, transparent)', borderRadius: '6px', padding: '8px 6px', color: 'var(--nv-ink)', fontSize: '16px', fontFamily: "var(--nv-font-mono)", outline: 'none', boxSizing: 'border-box' };


function ExercisePicker({ v }) {
  // search → results: matches stack in as he types; a muscle chip is a plain FLIP
  const listRoot = useRef(null);
  useSearchMotion(listRoot, v.exercisePickerQuery, v.exercisePickerResults.map((r) => r.id), { also: v.exercisePickerMuscle });
  return (
    <div style={css("margin-top:14px;border:1px solid color-mix(in srgb, var(--nv-cy) 18%, transparent);border-radius:12px;padding:16px 18px;background:color-mix(in srgb, var(--nv-cy) 03%, transparent)")}>
      <div style={css("display:flex;justify-content:space-between;align-items:center")}>
        <span style={css("font:italic 400 15px var(--nv-font-serif);color:var(--nv-cy)")}>{v.exercisePickerMode === 'session' ? 'Add for this session' : v.exercisePickerMode === 'swap' ? `Swap ${v.exercisePickerSwapName || 'the lift'} for…` : 'Add an exercise'}</span>
        <Interactive as="span" onClick={v.closeExercisePicker} base="cursor:pointer;font-size:16px;color:color-mix(in srgb, var(--nv-ink) 40%, transparent)" hoverStyle="color:var(--nv-ink)">×</Interactive>
      </div>
      <Interactive
        as="input"
        autoFocus
        value={v.exercisePickerQuery}
        onChange={v.setExercisePickerQuery}
        placeholder="Search exercises…"
        base="margin-top:12px;width:100%;box-sizing:border-box;background:var(--nv-well);border:1px solid color-mix(in srgb, var(--nv-ink) 12%, transparent);border-radius:8px;padding:9px 13px;color:var(--nv-ink);font-size:12.5px;font-family:var(--nv-font-ui);outline:none"
        focusStyle="border-color:color-mix(in srgb, var(--nv-cy) 50%, transparent)"
      />
      <SearchCount query={v.exercisePickerQuery} n={v.exercisePickerResults.length} one="exercise" />
      {v.exercisePickerRecent ? (
        <div className="nv-pick-short">
          <Eyebrow style={{ marginTop: '12px' }}>{v.exercisePickerRecentFor} · you used these last</Eyebrow>
          <div style={css("margin-top:6px;display:flex;flex-direction:column;gap:2px")}>
            {v.exercisePickerRecent.map((r) => (
              <Interactive key={r.id} as="div" onClick={r.onAdd} onLongPress={r.onOpen} title="Tap to add · hold to see the lift" base="cursor:pointer;display:flex;align-items:center;gap:10px;padding:8px 6px;border-radius:6px" hoverStyle="background:rgba(255,255,255,.04)">
                <span style={{ width: '8px', height: '8px', borderRadius: '50%', flex: 'none', background: muscleVar(r.muscleGroup) }} />
                <span style={css("font-size:12.5px;flex:1;min-width:0")}>{r.name}</span>
                <span style={css("flex:none;white-space:nowrap;font:var(--nv-micro-m);color:color-mix(in srgb, var(--nv-ink) 40%, transparent)")}>{r.lastLabel}</span>
              </Interactive>
            ))}
          </div>
          <div style={{ marginTop: '10px' }}><Button tone="cyan" variant="quiet" onClick={v.showAllExercises}>Show all {v.exercisePickerAllCount}</Button></div>
        </div>
      ) : (<>
      <div style={css("margin-top:10px;display:flex;gap:6px;flex-wrap:wrap")}>
        {v.exercisePickerMuscleGroups.map((m) => (
          <Interactive
            key={m}
            as="span"
            onClick={() => v.setExercisePickerMuscle(m)}
            base={{
              cursor: 'pointer', font: 'var(--nv-micro-m)', padding: '5px 10px', borderRadius: '6px',
              border: m === v.exercisePickerMuscle ? '1px solid color-mix(in srgb, var(--nv-cy) 50%, transparent)' : '1px solid color-mix(in srgb, var(--nv-ink) 12%, transparent)',
              color: m === v.exercisePickerMuscle ? 'var(--nv-cy)' : 'color-mix(in srgb, var(--nv-ink) 50%, transparent)',
              background: m === v.exercisePickerMuscle ? 'color-mix(in srgb, var(--nv-cy) 08%, transparent)' : 'transparent',
            }}
            hoverStyle="border-color:color-mix(in srgb, var(--nv-cy) 50%, transparent)"
          >{m}</Interactive>
        ))}
      </div>
      <div ref={listRoot} style={css("margin-top:12px;max-height:220px;overflow-y:auto;display:flex;flex-direction:column;gap:2px")}>
        {v.exercisePickerResults.map((r) => (
          <Interactive key={r.id} data-flip={r.id} as="div" onClick={r.onAdd} onLongPress={r.onOpen} title="Tap to add · hold to see the lift" base="cursor:pointer;display:flex;justify-content:space-between;padding:8px 6px;border-radius:6px" hoverStyle="background:rgba(255,255,255,.04)">
            <span style={css("font-size:12.5px")}>{r.name}</span>
            <span style={css("font:var(--nv-micro-m);color:color-mix(in srgb, var(--nv-ink) 35%, transparent)")}>{r.muscleGroup}</span>
          </Interactive>
        ))}
        {v.exercisePickerResults.length === 0 && !v.exercisePickerShowCreate && (
          <div style={css("padding:10px 6px;font-size:12px;color:color-mix(in srgb, var(--nv-ink) 35%, transparent)")}>No matches.</div>
        )}
      </div>
      </>)}
      {v.exercisePickerShowCreate && (
        <div style={css("margin-top:10px;padding-top:10px;border-top:1px solid color-mix(in srgb, var(--nv-ink) 08%, transparent);display:flex;gap:8px;flex-wrap:wrap;align-items:center")}>
          <span style={css("font-size:11.5px;color:color-mix(in srgb, var(--nv-ink) 50%, transparent)")}>Not listed — add "{v.exercisePickerQuery.trim()}" as</span>
          <select
            value={v.exercisePickerCreateMuscle}
            onChange={(e) => v.setExercisePickerCreateMuscle(e.target.value)}
            style={{ background: 'var(--nv-well)', border: '1px solid color-mix(in srgb, var(--nv-ink) 15%, transparent)', borderRadius: '6px', color: 'var(--nv-ink)', fontSize: '11px', padding: '4px 6px', outline: 'none' }}
          >
            <option value="">choose muscle group…</option>
            {v.exercisePickerMuscleGroups.filter((m) => m !== 'Any').map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
          <select
            value={v.exercisePickerCreateTrackingType}
            onChange={(e) => v.setExercisePickerCreateTrackingType(e.target.value)}
            style={{ background: 'var(--nv-well)', border: '1px solid color-mix(in srgb, var(--nv-ink) 15%, transparent)', borderRadius: '6px', color: 'var(--nv-ink)', fontSize: '11px', padding: '4px 6px', outline: 'none' }}
          >
            {v.exercisePickerTrackingTypeOptions.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
          <Button compact onClick={v.createExercise} disabled={!v.exercisePickerCreateMuscle}>ADD</Button>
        </div>
      )}
    </div>
  );
}

// THE DAY'S SESSIONS, one row each under the Done Today title (3 Oct). The
// tick is the good hue because each one is done; the left-off note is ink,
// never gold or warn, because nothing here is owed. Rows rise in turn.
function DoneLines({ lines }) {
  return (
    <div style={css("margin-top:10px;display:flex;flex-direction:column")}>
      {lines.map((l, i) => (
        <div key={l.key} className="nv-deck-rise" style={{ ...css(`display:flex;gap:9px;align-items:baseline;padding:7px 0${i === 0 ? '' : ';border-top:1px solid color-mix(in srgb, var(--nv-ink) 08%, transparent)'}`), animationDelay: `${60 + i * 50}ms` }}>
          <span aria-hidden="true" style={css("flex:none;color:var(--nv-good);font:700 13px var(--nv-font-ui)")}>✓</span>
          <div style={css("min-width:0;flex:1")}>
            <div style={css("font:600 15px/1.25 var(--nv-font-ui);overflow-wrap:anywhere")}>{l.title}</div>
            <Meta as="div" tone="faint" style={{ marginTop: '2px' }} title={l.leftOffWhy || undefined}>{l.meta}</Meta>
          </div>
        </div>
      ))}
    </div>
  );
}

// the week row's ticks for the day: wraps right-aligned on a 375px row
function DayDoneMarks({ marks }) {
  return (
    <span style={css("display:flex;flex-wrap:wrap;justify-content:flex-end;gap:2px 10px")}>
      {marks.map((m) => (
        <span key={m.key} title={m.why || undefined} style={css("font:var(--nv-micro-m);color:var(--nv-good)")}>
          ✓ {m.text}{m.extra ? <span style={css("color:var(--nv-ink40)")}> · extra</span> : null}{m.note ? <span style={css("color:var(--nv-ink40)")}> · {m.note}</span> : null}
        </span>
      ))}
    </span>
  );
}

function RoutinesView({ v }) {
  return (
    <>
      <h1 style={css("margin:18px 0 0;font:700 30px/1.1 var(--nv-font-ui);letter-spacing:var(--nv-display-track)")}>Train, <span style={css("font:italic 400 27px var(--nv-font-serif);color:var(--nv-gold)")}>your way.</span></h1>

      {/* the mockup's hero: ON TODAY'S CARD, front and centre — a session
          in progress replaces it with the resume card below */}
      {/* DONE TODAY — what was filed today leads the card (26 Sep). A tick
          ring in the good hue: the day's verdict, not decoration. */}
      {v.gymHero?.done && !v.resumeSession && (
        <div className="nv-deck-rise" style={css("margin-top:18px;display:flex;gap:14px;align-items:center;border:1px solid color-mix(in srgb, var(--nv-good) 34%, transparent);border-radius:16px;padding:18px 20px;background:linear-gradient(180deg,color-mix(in srgb, var(--nv-good) 09%, transparent),transparent);box-shadow:inset 0 1px 0 rgba(255,255,255,.06)")}>
          <span aria-hidden="true" style={css("flex:none;width:44px;height:44px;border-radius:50%;display:flex;align-items:center;justify-content:center;border:3px solid var(--nv-good);color:var(--nv-good);font:700 20px var(--nv-font-ui);box-shadow:0 0 18px -4px color-mix(in srgb, var(--nv-good) 60%, transparent)")}>✓</span>
          <div style={css("min-width:0;flex:1")}>
            <Eyebrow tone="good">Done today</Eyebrow>
            <div style={css("margin-top:5px;font:700 22px/1.1 var(--nv-font-ui);overflow-wrap:anywhere")}>{v.gymHero.done.title}</div>
            <Meta as="div" tone="quiet" style={{ marginTop: '5px' }}>{v.gymHero.done.meta}</Meta>
            {/* THE WHOLE DAY (his report, 3 Oct): every session filed today,
                in the order done, each with its own tick. A make-up he
                finished reads finished; what he left off is said quietly,
                in ink, because it was his call and is not owed. */}
            {v.gymHero.done.lines && <DoneLines lines={v.gymHero.done.lines} />}
          </div>
        </div>
      )}
      {v.gymHero?.done && !v.resumeSession && !v.gymHero.rest && !v.gymHero.done.scheduledDone && (
        <div style={css("margin-top:10px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:0 4px")}>
          <Meta tone="faint">Also scheduled today · {v.gymHero.name}</Meta>
          {v.gymHero.begin && <TextAction tone="accent" onClick={v.gymHero.begin}>▶ Begin it anyway</TextAction>}
        </div>
      )}
      {v.gymHero && !v.gymHero.done && !v.resumeSession && (v.gymHero.rest ? (
        <div style={css("margin-top:18px;border:1px solid color-mix(in srgb, var(--nv-ink) 12%, transparent);border-radius:16px;padding:18px 22px;background:linear-gradient(180deg,rgba(255,255,255,.03),transparent)")}>
          <Eyebrow>On today's card</Eyebrow>
          <div style={css("margin-top:7px;font:700 24px/1.1 var(--nv-font-ui)")}>Active rest</div>
          <div style={css("margin-top:7px;font-size:12.5px;color:var(--nv-ink60);line-height:1.55;max-width:520px")}>{v.gymHero.focusText}</div>
        </div>
      ) : (
        <div style={css("margin-top:18px;border:1px solid color-mix(in srgb, var(--nv-cy) 30%, transparent);border-radius:16px;padding:20px 22px;background:linear-gradient(180deg,color-mix(in srgb, var(--nv-cy) 09%, transparent),transparent);box-shadow:inset 0 1px 0 rgba(255,255,255,.06),0 18px 44px -26px color-mix(in srgb, var(--nv-cy) 55%, transparent)")}>
          <Eyebrow tone="cyan">On today's card</Eyebrow>
          <div style={css("margin-top:7px;font:700 30px/1.05 var(--nv-font-ui);letter-spacing:var(--nv-display-track)")}>{isAppleStyle() ? v.gymHero.name : v.gymHero.name.toUpperCase()}</div>
          <Meta as="div" tone="quiet" style={{ marginTop: '7px' }}>{v.gymHero.meta}</Meta>
          {/* TODAY ONLY: the Coach card he said yes to, shown before he
              starts, so the session is never a surprise (src/trainToday.js) */}
          {v.gymHero.todayOnly && (
            <div style={css("margin-top:12px;padding:10px 12px;border-radius:12px;border:1px dashed color-mix(in srgb, var(--nv-gold) 45%, transparent);background:color-mix(in srgb, var(--nv-gold) 07%, transparent)")}>
              <Eyebrow>Today only · your routine is unchanged</Eyebrow>
              <div style={css("margin-top:6px;display:flex;flex-direction:column;gap:4px;font-size:13.5px;line-height:1.4")}>
                {v.gymHero.todayOnly.map((line, i) => <div key={i}>{line}</div>)}
              </div>
            </div>
          )}
          {/* WHAT IT HITS — the muscles this session trains, before he
              commits to it. Collapsed to chips; tap for the per-exercise
              breakdown, which is the thing he actually asked to see. */}
          {v.gymHero.targets && (
            <div style={css("margin-top:12px")}>
              <div style={css("display:flex;flex-wrap:wrap;gap:6px;align-items:center")}>
                {v.gymHero.targets.map((t) => <MuscleTag key={t.muscle} muscle={t.muscle} count={t.count} />)}
                {v.gymHero.targetRows && (
                  <TextAction tone="quiet" onClick={v.gymHero.toggleTargets}>{v.gymHero.targetsOpen ? 'Hide ▴' : 'Per exercise ▾'}</TextAction>
                )}
              </div>
              {v.gymHero.targetsOpen && v.gymHero.targetRows && (
                <div style={css("margin-top:9px;display:flex;flex-direction:column")}>
                  {v.gymHero.targetRows.map((row, i) => (
                    <div key={i} style={css(`padding:6px 0${i === 0 ? '' : ';border-top:1px solid color-mix(in srgb, var(--nv-ink) 07%, transparent)'}`)}>
                      <div style={css("display:flex;align-items:baseline;justify-content:space-between;gap:14px")}>
                        <span style={css("min-width:0;font:450 13px var(--nv-font-ui);overflow-wrap:anywhere")}>{row.name}</span>
                        <Meta tone="faint" style={{ flex: 'none' }}>{cap(row.muscle)}</Meta>
                      </div>
                      <AlsoWorks muscles={row.also} style={{ marginTop: '4px' }} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          {v.gymHero.begin && (
            <Button onClick={v.gymHero.begin} haptic="commit"
              style={{ marginTop: '15px' }}
            >▶ Begin session</Button>
          )}
        </div>
      ))}

      {v.structured ? (
        /* Apple layout: the week as a grouped card — full-width rows fit real
           16px pickers, where the compact chips truncated ("Pu…"). Same
           weekStrip objects, same onChange writes. */
        <div className="nv-pane" style={{ marginTop: '18px', padding: '4px 0', overflow: 'hidden' }}>
          {v.weekStrip.map((d, i) => (
            <div key={d.day} style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '7px 16px', borderTop: i === 0 ? 'none' : '1px solid color-mix(in srgb, var(--nv-ink) 07%, transparent)' }}>
              <span style={{ font: '600 12px var(--nv-font-ui)', letterSpacing: '.06em', textTransform: 'uppercase', width: '46px', flex: 'none', color: d.isToday ? 'var(--nv-cy)' : 'var(--nv-ink60)' }}>{d.dayLabel}</span>
              <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
                {/* the day sheet (mockup 104): tick one or more */}
                <button type="button" onClick={d.openPlan} aria-label={`${d.dayLabel}: plan the day`}
                  style={{ width: '100%', minHeight: '36px', background: 'transparent', border: 'none', cursor: 'pointer', color: d.isToday ? 'var(--nv-cy)' : 'var(--nv-ink)', font: '550 15px var(--nv-font-ui)', textAlign: 'right', paddingRight: '2px', display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '6px' }}>
                  {d.planHues && <span aria-hidden="true" style={css("display:inline-flex;gap:3px")}>{d.planHues.map((h, k) => <i key={k} style={{ width: '8px', height: '8px', borderRadius: '50%', background: h }} />)}</span>}
                  <span style={css("min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap")}>{d.planNames ? d.planNames.join(' + ') : (d.options.find((o) => o.value === d.value)?.label || 'Rest')}</span>
                </button>
                {/* everything done this day, a tick each (3 Oct): the
                    make-ups finished and anything beside them */}
                {d.doneMarks?.length
                  ? <DayDoneMarks marks={d.doneMarks} />
                  : d.makeup
                    ? (d.makeup.done
                      ? <span style={css("font:var(--nv-micro-m);color:var(--nv-good)")}>✓ Made up {d.makeup.sourceRoutineName}{d.makeup.leftOff ? <span style={css("color:var(--nv-ink40)")}> · {d.makeup.leftOff}</span> : null}</span>
                      : <span style={css("font:var(--nv-micro-m);color:var(--nv-gold)")}>Make-up · finish {d.makeup.sourceRoutineName} · {d.makeup.count} left</span>)
                    : d.carryoverNote && <span style={css("font:var(--nv-micro-m);color:var(--nv-gold)")}>{d.carryoverNote}</span>}
                {/* MAKE-UP DAY is now a FOCUS, in the select above — it was
                    a second control stacked here, which let a day be Push and
                    also be a make-up, and that is what briefed him with two
                    facts for one day's training (his report, 22 Sep). To stop
                    making it up, pick a routine or Rest. */}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div style={css("margin-top:20px;display:flex;gap:8px;overflow-x:auto;padding-bottom:4px")}>
          {v.weekStrip.map((d) => (
            <div key={d.day} style={d.style}>
              <Meta as="div" tone={d.labelColor}>{d.dayLabel}</Meta>
              <button type="button" className="nv-compact" onClick={d.openPlan} aria-label={`${d.dayLabel}: plan the day`}
                style={{ marginTop: '6px', width: '100%', background: 'transparent', border: 'none', cursor: 'pointer', color: d.isToday ? 'var(--nv-cy)' : 'var(--nv-ink)', fontFamily: 'var(--nv-font-ui)', textAlign: 'center', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {d.planNames ? d.planNames.join(' + ') : (d.options.find((o) => o.value === d.value)?.label || 'Rest')}
              </button>
              {d.doneMarks?.length > 1
                ? <div style={css("margin-top:3px;font:var(--nv-micro-s);color:var(--nv-good);white-space:nowrap;overflow:hidden;text-overflow:ellipsis")} title={d.doneMarks.map((m) => `${m.text}${m.note ? ` (${m.note})` : ''}`).join(', ')}>✓ {d.doneMarks.length} sessions</div>
                : d.makeup
                ? (d.makeup.done
                  ? <div style={css("margin-top:3px;font:var(--nv-micro-s);color:var(--nv-good);white-space:nowrap;overflow:hidden;text-overflow:ellipsis")} title={`Made up ${d.makeup.sourceRoutineName} today${d.makeup.leftOff ? `, ${d.makeup.leftOff}` : ''}`}>✓ Made up</div>
                  : <div style={css("margin-top:3px;font:var(--nv-micro-s);color:var(--nv-gold);white-space:nowrap;overflow:hidden;text-overflow:ellipsis")} title={`Make-up: finish ${d.makeup.sourceRoutineName}`}>Make-up · {d.makeup.count}</div>)
                : d.carryoverNote && <div style={css("margin-top:3px;font:var(--nv-micro-s);color:var(--nv-gold);white-space:nowrap;overflow:hidden;text-overflow:ellipsis")} title={d.carryoverNote}>{d.carryoverNote}</div>}
              {/* MAKE-UP DAY is a FOCUS now, in the select above — same view
                  model as the Apple strip, and the same reason: two controls
                  let one day be two things (his report, 22 Sep). */}
            </div>
          ))}
        </div>
      )}

      {/* a discarded workout, still recoverable — discard is undoable now */}
      {v.discardedDraft && (
        <div style={css("margin-top:18px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;border:1px solid color-mix(in srgb, var(--nv-warn) 42%, transparent);border-radius:14px;padding:15px 18px;background:linear-gradient(180deg,color-mix(in srgb, var(--nv-warn) 09%, transparent),transparent)")}>
          <div>
            <Eyebrow tone="warn">{v.discardedDraft.replaced ? 'Replaced workout — still recoverable' : 'Discarded workout — still recoverable'}</Eyebrow>
            <div style={css("margin-top:5px;font:600 16px var(--nv-font-ui)")}>{v.discardedDraft.name}</div>
            <div style={css("margin-top:2px;font-size:11.5px;color:var(--nv-ink60)")}>{v.discardedDraft.sets} set{v.discardedDraft.sets === 1 ? '' : 's'} logged · {v.discardedDraft.replaced ? 'replaced' : 'discarded'} {v.discardedDraft.when}</div>
          </div>
          <div style={css("display:flex;gap:10px;align-items:center")}>
            <Button onClick={v.discardedDraft.restore} tone="warn">Restore it</Button>
            <TextAction tone="faint" onClick={v.discardedDraft.dismiss}>Dismiss</TextAction>
          </div>
        </div>
      )}

      {/* a workout you parked mid-set — pick it back up */}
      {v.resumeSession && (
        <Interactive
          onClick={v.resumeSession.resume}
          base={{ cursor: 'pointer', marginTop: '18px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', border: '1px solid color-mix(in srgb, var(--nv-gold) 40%, transparent)', borderRadius: '14px', padding: '15px 18px', background: 'linear-gradient(180deg,color-mix(in srgb, var(--nv-gold) 10%, transparent),transparent)' }}
          hoverStyle="border-color:color-mix(in srgb, var(--nv-gold) 65%, transparent)"
        >
          <div>
            <Eyebrow tone="gold">Workout in progress</Eyebrow>
            <div style={css("margin-top:5px;font:600 16px var(--nv-font-ui)")}>{v.resumeSession.routineName}</div>
            <div style={css("margin-top:2px;font-size:11.5px;color:var(--nv-ink60)")}>{v.resumeSession.done} set{v.resumeSession.done === 1 ? '' : 's'} logged · {v.resumeSession.ageLabel}</div>
          </div>
          <Button style={{ whiteSpace: 'nowrap' }}>Resume →</Button>
        </Interactive>
      )}

      {/* just finished, but left exercises undone — offer to push them forward */}
      {v.finishMissed && (
        <div style={css("margin-top:18px;border:1px solid color-mix(in srgb, var(--nv-cy) 34%, transparent);border-radius:14px;padding:16px 18px;background:linear-gradient(180deg,color-mix(in srgb, var(--nv-cy) 08%, transparent),transparent)")}>
          <Eyebrow tone="cyan">{v.finishMissed.count} exercise{v.finishMissed.count === 1 ? '' : 's'} not done</Eyebrow>
          <div style={css("margin-top:6px;font-size:12.5px;color:color-mix(in srgb, var(--nv-ink) 78%, transparent);line-height:1.5")}>{v.finishMissed.names}</div>
          <div style={css("margin-top:12px;display:flex;gap:10px;align-items:center;flex-wrap:wrap")}>
            <span style={css("font-size:11.5px;color:var(--nv-ink60)")}>Push to</span>
            <select value={v.finishMissed.date} onChange={v.finishMissed.setDate}
              style={{ background: 'var(--nv-well)', border: '1px solid color-mix(in srgb, var(--nv-cy) 30%, transparent)', borderRadius: '8px', color: 'var(--nv-ink)', font: 'var(--nv-micro-l)', padding: '9px 10px', outline: 'none' }}>
              {v.finishMissed.dayOptions.map((o) => <option key={o.value} value={o.value} style={{ background: '#141019' }}>{o.label}</option>)}
            </select>
            <Button onClick={v.finishMissed.push}>Push these forward</Button>
            <TextAction tone="faint" onClick={v.finishMissed.dismiss}>No thanks</TextAction>
          </div>
        </div>
      )}

      {/* carry-overs — makeup exercises Nova is holding for a day */}
      {v.carryovers.length > 0 && (
        <div style={css("margin-top:22px")}>
          <Eyebrow as="span">Carry-overs</Eyebrow>
          <div style={css("margin-top:12px;display:flex;flex-direction:column;gap:10px")}>
            {v.carryovers.map((c) => (
              <div key={c.id} style={{ border: `1px solid ${c.overdue ? 'color-mix(in srgb, var(--nv-mag,#e0607e) 42%, transparent)' : c.dueSoon ? 'color-mix(in srgb, var(--nv-gold) 38%, transparent)' : 'color-mix(in srgb, var(--nv-ink) 10%, transparent)'}`, borderRadius: '13px', padding: '15px 17px', background: 'linear-gradient(180deg,rgba(255,255,255,.035),transparent)' }}>
                <div style={css("display:flex;justify-content:space-between;align-items:baseline;gap:10px")}>
                  <span style={css("font:600 15px var(--nv-font-ui)")}>{c.title}</span>
                  <Meta tone={c.overdue ? 'var(--nv-mag,#e0607e)' : c.dueSoon ? 'gold' : 'faint'} style={{ whiteSpace: 'nowrap' }}>{cap(c.when)}</Meta>
                </div>
                <div style={css("margin-top:5px;font-size:11.5px;color:var(--nv-ink60);line-height:1.5")}>{c.count} exercise{c.count === 1 ? '' : 's'} · {c.names}</div>
                {!c.rescheduling ? (
                  <div style={css("margin-top:12px;display:flex;gap:12px;align-items:center")}>
                    <Button onClick={c.start}>Do it now</Button>
                    <TextAction tone="quiet" onClick={c.startReschedule}>Reschedule</TextAction>
                    <TextAction tone="faint" onClick={c.remove}>Remove</TextAction>
                  </div>
                ) : (
                  <div style={css("margin-top:12px;display:flex;gap:8px;align-items:center;flex-wrap:wrap")}>
                    <span style={css("font-size:11px;color:var(--nv-ink60)")}>Move to</span>
                    <select defaultValue="" onChange={c.reschedule}
                      style={{ background: 'var(--nv-well)', border: '1px solid color-mix(in srgb, var(--nv-gold) 30%, transparent)', borderRadius: '8px', color: 'var(--nv-ink)', font: 'var(--nv-micro-l)', padding: '8px 10px', outline: 'none' }}>
                      <option value="" disabled style={{ background: '#141019' }}>Pick a day…</option>
                      {c.dayOptions.map((o) => <option key={o.value} value={o.value} style={{ background: '#141019' }}>{o.label}</option>)}
                    </select>
                    <TextAction tone="faint" onClick={c.cancelReschedule}>Cancel</TextAction>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div style={css("margin-top:22px;display:flex;justify-content:space-between;align-items:baseline")}>
        <span style={css("display:flex;align-items:baseline;gap:12px")}>
          <Eyebrow as="span">Routines</Eyebrow>
          <TextAction tone="faint" onClick={v.openAllSessions}>All sessions →</TextAction>
        </span>
        {!v.routineCreating && (
          <Interactive as="span" onClick={v.startCreateRoutine} base={outline('var(--nv-gold)')} hoverStyle={{ filter: 'brightness(1.1)' }}>+ New routine</Interactive>
        )}
      </div>

      {v.routineCreating && (
        <div style={css("margin-top:12px;display:flex;gap:8px")}>
          <Interactive
            as="input"
            autoFocus
            value={v.routineNewName}
            onChange={v.setRoutineNewName}
            onKeyDown={(e) => { if (e.key === 'Enter') v.submitCreateRoutine(); if (e.key === 'Escape') v.cancelCreateRoutine(); }}
            placeholder="Routine name — e.g. Push Day"
            base="flex:1;background:var(--nv-well);border:1px solid color-mix(in srgb, var(--nv-ink) 12%, transparent);border-radius:8px;padding:10px 14px;color:var(--nv-ink);font-size:13px;font-family:var(--nv-font-ui);outline:none"
            focusStyle="border-color:color-mix(in srgb, var(--nv-gold) 50%, transparent)"
          />
          <Button onClick={v.submitCreateRoutine}>Create</Button>
          <TextAction tone="quiet" onClick={v.cancelCreateRoutine}>Cancel</TextAction>
        </div>
      )}

      {v.routinesList.length === 0 && !v.routineCreating ? (
        <div style={css("margin-top:60px;text-align:center;font-size:13px;color:color-mix(in srgb, var(--nv-ink) 40%, transparent)")}>
          No routines yet — create one to start logging real workouts.
        </div>
      ) : (
        <div style={css("margin-top:16px;display:flex;flex-wrap:wrap;gap:14px")}>
          {v.routinesList.map((r) => (
            <Interactive
              key={r.id}
              onClick={r.onOpen}
              onLongPress={r.onLongPress}
              base={{ cursor: 'pointer', flex: '1 1 260px', minWidth: '240px', border: '1px solid color-mix(in srgb, var(--nv-ink) 09%, transparent)', borderRadius: '14px', padding: '18px 20px', background: 'linear-gradient(180deg,rgba(255,255,255,.04),rgba(255,255,255,.01))', boxShadow: 'inset 0 1px 0 rgba(255,255,255,.06),0 14px 34px -20px rgba(0,0,0,.9)' }}
              hoverStyle="border-color:color-mix(in srgb, var(--nv-cy) 35%, transparent)"
            >
              <div style={css("display:flex;justify-content:space-between;align-items:baseline")}>
                <span style={css("font-size:15.5px;font-weight:500")}>{r.name}</span>
                {r.completedCount > 0 && <Meta tone="gold">◆ {r.completedCount}×</Meta>}
              </div>
              <div style={css("margin-top:8px;font-size:12px;color:color-mix(in srgb, var(--nv-ink) 50%, transparent);line-height:1.5")}>{r.exercisesPreview}</div>
              {/* what the routine trains, so browsing says more than names */}
              {r.targetChips && (
                <div style={css("margin-top:7px;display:flex;flex-wrap:wrap;gap:5px")}>
                  {r.targetChips.map((c) => <MuscleTag key={c.muscle} muscle={c.muscle} count={c.count} />)}
                </div>
              )}
            </Interactive>
          ))}
        </div>
      )}

      {/* the Coach's impromptu session builder */}
      <div className="nv-pane" style={{ marginTop: '26px', padding: '16px 18px' }}>
        <div style={css("display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap")}>
          <Eyebrow as="span" tone="cyan">Quick session</Eyebrow>
          <Meta tone="faint">Off-program days · built for your goals + time</Meta>
        </div>
        {!v.quickPlan ? (
          <div style={css("margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;align-items:center")}>
            <select value={v.quickMinutes} onChange={v.setQuickMinutes}
              style={{ background: 'var(--nv-well)', border: '1px solid color-mix(in srgb, var(--nv-ink) 15%, transparent)', borderRadius: '8px', color: 'var(--nv-ink)', font: 'var(--nv-micro-l)', padding: '9px 10px', outline: 'none' }}>
              {['20', '30', '45', '60', '90'].map((m) => <option key={m} value={m} style={{ background: '#141019' }}>{m} MIN</option>)}
            </select>
            <LocalInput submitOnEnter={false} value={v.quickNote} onChange={v.setQuickNote} placeholder="Optional — “hotel gym, dumbbells only”, “feeling beat”, “arms”…"
              autoCorrect="on" autoCapitalize="sentences" spellCheck
              style={{ flex: '1 1 240px', minWidth: 0, background: 'var(--nv-well)', border: '1px solid color-mix(in srgb, var(--nv-ink) 14%, transparent)', borderRadius: '8px', color: 'var(--nv-ink)', font: "500 12.5px var(--nv-font-ui)", padding: '9px 12px', outline: 'none' }} />
            <Button onClick={v.buildQuickSession} disabled={v.quickBusy}
            >{v.quickBusy ? 'Coach is planning…' : 'Build my session'}</Button>
          </div>
        ) : (
          <div style={css("margin-top:10px")}>
            <div style={css("font:600 15px var(--nv-font-ui)")}>{v.quickPlan.name}</div>
            <div style={css("margin-top:3px;font:500 12px/1.55 var(--nv-font-ui);color:var(--nv-ink60)")}>{v.quickPlan.rationale}</div>
            <div style={css("margin-top:8px;display:flex;flex-direction:column;gap:4px")}>
              {v.quickPlan.exercises.map((e) => (
                <div key={e.key} style={css("font:500 12.5px var(--nv-font-ui);color:color-mix(in srgb, var(--nv-ink) 80%, transparent)")}>· {e.label}</div>
              ))}
            </div>
            <div style={css("margin-top:12px;display:flex;gap:10px;align-items:center")}>
              <Button onClick={v.quickPlan.start}>Start this session</Button>
              <TextAction tone="faint" onClick={v.quickPlan.dismiss}>Discard</TextAction>
            </div>
          </div>
        )}
      </div>

      <GoalsCoachPane v={v} />
    </>
  );
}

function RoutineDetailView({ v }) {
  return (
    <>
      <TextAction tone="quiet" onClick={v.backToRoutines} style={{ marginTop: '18px', marginLeft: '-8px' }}>← Routines</TextAction>
      {/* EDIT MODE (mockup 104): the same model and editor as the summary page */}
      {v.routineEdit?.on ? (
        <>
          <div style={css("margin-top:10px;display:flex;align-items:center;gap:12px")}>
            <RoutineTitleEdit m={v.routineEdit} />
            <TextAction onClick={v.routineEdit.done}>Done</TextAction>
          </div>
          <Meta as="div" tone="faint" style={{ marginTop: '6px' }}>{v.routineEdit.sub}</Meta>
          <RoutineEditor m={v.routineEdit} picker={v.exercisePickerOpen ? <ExercisePicker v={v} /> : null} />
        </>
      ) : <>
      <div style={css("margin-top:10px;display:flex;align-items:center;justify-content:space-between;gap:12px")}>
        <h1 style={css("margin:0;font:700 28px/1.1 var(--nv-font-ui);letter-spacing:var(--nv-display-track)")}>{v.openRoutineName}</h1>
        {v.routineEdit && <TextAction onClick={v.routineEdit.start}>Edit</TextAction>}
      </div>

      <div style={css("margin-top:18px;display:flex;gap:10px;flex-wrap:wrap")}>
        <Button
          onClick={v.startWorkout}
          haptic="commit"
          disabled={v.startWorkoutDisabled}
        >Start workout</Button>
        <Interactive as="span" onClick={v.viewWorkoutHistory} base={outline('var(--nv-ink60)')} hoverStyle={{ filter: 'brightness(1.1)' }}>View history</Interactive>
      </div>

      {v.routineDetailExercises.length === 0 && (
        <div style={css("margin-top:24px;font-size:12.5px;color:color-mix(in srgb, var(--nv-ink) 40%, transparent)")}>No exercises yet — add one below.</div>
      )}

      <div style={css("margin-top:20px;display:flex;flex-direction:column;gap:10px")}>
        {v.routineDetailExercises.map((e) => (
          <div key={e.exerciseId} style={css("border:1px solid color-mix(in srgb, var(--nv-ink) 09%, transparent);border-radius:12px;padding:14px 16px;background:rgba(255,255,255,.02)")}>
            <div style={css("display:flex;justify-content:space-between;align-items:baseline;gap:10px;flex-wrap:wrap")}>
              <div>
                <div style={css("display:flex;align-items:center;gap:8px;flex-wrap:wrap")}>
                  <span style={css("font-size:14.5px;font-weight:500")}>{e.name}</span>
                  {e.onOpen && <Chip tone="violet" onClick={e.onOpen} title="See the lift — the 3D figure, the muscles it trains, cues and your history">◉ 3D</Chip>}
                  {e.coachLabel && (e.coachOpen
                    ? <Chip tone="cyan" onClick={(ev) => e.coachOpen({ x: ev.clientX, y: ev.clientY })} title="Why the Coach set this">{e.coachLabel}</Chip>
                    : <Tag tone="cyan" title={e.coachEvidence || ''}>{e.coachLabel}</Tag>)}
                  {e.coachAdded && <Tag tone="gold" title={e.coachAdded.why || ''}>◆ Coach{e.coachAdded.startWeightKg ? ` · start ~${e.coachAdded.startWeightKg}kg` : ''}</Tag>}
                </div>
                <Meta as="div" tone="faint" style={{ marginTop: '2px' }}>{e.muscleGroup} · last: {e.lastLabel}</Meta>
                {e.reach && <span className="nv-reach-classic" role="img" aria-label={e.reach.held ? e.reach.held.line : `${e.name}: ${e.reach.label}`}><ReachLine x={e.reach} hue={muscleVar(e.muscleGroup)} /></span>}
                <AlsoWorks muscles={e.also} style={{ marginTop: '4px' }} />
                {e.coachEvidence && <Meta as="div" tone="color-mix(in srgb, var(--nv-cy) 70%, transparent)" style={{ marginTop: '2px' }}>Coach: {e.coachEvidence} — next session prefills the step up.</Meta>}
              </div>
              <div style={css("display:flex;align-items:center;gap:4px;font:var(--nv-micro-m);color:color-mix(in srgb, var(--nv-ink) 40%, transparent)")}>
                <input type="number" inputMode="numeric" min="1" defaultValue={e.targetSets} onBlur={e.onTargetSetsBlur} style={numInputStyle} />
                <span>×</span>
                <input type="number" inputMode="numeric" min="1" defaultValue={e.targetRepsLow} onBlur={e.onTargetLowBlur} style={numInputStyle} />
                <span>–</span>
                <input type="number" inputMode="numeric" min="1" defaultValue={e.targetRepsHigh} onBlur={e.onTargetHighBlur} style={numInputStyle} />
                <span>{e.targetUnit}</span>
              </div>
            </div>
            <div style={css("margin-top:10px;display:flex;align-items:center;gap:6px")}>
              <Interactive as="span" onClick={e.canMoveUp ? e.onMoveUp : undefined} base={{ cursor: e.canMoveUp ? 'pointer' : 'default', fontSize: '11px', color: e.canMoveUp ? 'color-mix(in srgb, var(--nv-ink) 50%, transparent)' : 'color-mix(in srgb, var(--nv-ink) 15%, transparent)', padding: '2px 6px' }} hoverStyle={e.canMoveUp ? { color: 'var(--nv-ink)' } : {}}>↑</Interactive>
              <Interactive as="span" onClick={e.canMoveDown ? e.onMoveDown : undefined} base={{ cursor: e.canMoveDown ? 'pointer' : 'default', fontSize: '11px', color: e.canMoveDown ? 'color-mix(in srgb, var(--nv-ink) 50%, transparent)' : 'color-mix(in srgb, var(--nv-ink) 15%, transparent)', padding: '2px 6px' }} hoverStyle={e.canMoveDown ? { color: 'var(--nv-ink)' } : {}}>↓</Interactive>
              <TextAction onClick={e.formCheck ? e.formCheck.close : e.formCheckOpen} style={{ marginLeft: 'auto' }}>Form check</TextAction>
              <TextAction tone="warn" onClick={e.onRemove}>Remove</TextAction>
            </div>
            {e.formCheck && <FormCheckPanel fc={e.formCheck} />}
          </div>
        ))}
      </div>

      {v.exercisePickerOpen ? (
        <ExercisePicker v={v} />
      ) : (
        <Interactive as="span" onClick={v.openExercisePicker} base={outline('var(--nv-gold)', { marginTop: '14px' })} hoverStyle={{ filter: 'brightness(1.1)' }}>+ Add exercise</Interactive>
      )}

      <div style={css("margin-top:36px;padding-top:16px;border-top:1px solid color-mix(in srgb, var(--nv-ink) 08%, transparent)")}>
        {!v.routineDeleteConfirm ? (
          <TextAction tone="faint" onClick={v.requestDeleteRoutine}>Delete routine</TextAction>
        ) : (
          <div style={css("display:flex;align-items:center;gap:10px;flex-wrap:wrap")}>
            <span style={css("font-size:12px;color:var(--nv-warn)")}>Delete "{v.openRoutineName}" and unschedule it? History stays.</span>
            <Interactive as="span" onClick={v.confirmDeleteRoutine} base={outline('var(--nv-warn)')} hoverStyle={{ filter: 'brightness(1.1)' }}>Confirm delete</Interactive>
            <TextAction tone="faint" onClick={v.cancelDeleteRoutine}>Cancel</TextAction>
          </div>
        )}
      </div>
      </>}
    </>
  );
}

function SessionView({ v }) {
  const midSessionLogRef = useStickToBottom();
  return (
    <>
      <h1 style={css("margin:18px 0 0;font:700 28px/1.1 var(--nv-font-ui);letter-spacing:var(--nv-display-track)")}>{v.sessionRoutineName}{v.sessionEditing && <span style={css("font:italic 400 26px var(--nv-font-serif);color:var(--nv-gold)")}> — editing the record.</span>}</h1>
      <Meta as="div" tone="faint" style={{ marginTop: '4px', textTransform: 'none', letterSpacing: 0 }}>{v.sessionEditing ? 'Untick anything that didn’t actually happen — only ticked sets stay in history.' : 'Session in progress — sets auto-fill from last time. Only ticked sets are saved.'}</Meta>
      {/* PAUSE (14 Oct, his ask): the clock stops; ticking a set starts it again */}
      {v.sessionTogglePause && (
        <div style={css("margin-top:12px;display:flex;align-items:center;gap:12px;flex-wrap:wrap")}>
          <Button compact variant={v.sessionPaused ? 'solid' : 'soft'} onClick={v.sessionTogglePause}
            ariaLabel={v.sessionPaused ? 'Resume workout' : 'Pause workout'}>{v.sessionPaused ? 'Resume' : 'Pause'}</Button>
          <Meta as="span" tone={v.sessionPaused ? 'gold' : 'faint'} style={{ textTransform: 'none', letterSpacing: 0, fontVariantNumeric: 'tabular-nums' }}>
            <SessionClockEdit minutes={v.sessionMinutes} onSet={v.sessionSetMinutes} prefix={v.sessionPaused ? 'Paused at ' : ''} />
          </Meta>
        </div>
      )}

      {/* THE GYM BY VOICE (src/gymVoice.js) is invisible without this line.
          A capability he cannot find is a capability he does not have — his
          words, 6 Sep, about the 3D figure and this. */}
      {!v.sessionEditing && (
        <Interactive as="div" onClick={v.openVoiceForSession}
          base={css("cursor:pointer;margin-top:14px;display:flex;align-items:center;gap:10px;flex-wrap:wrap;border:1px solid color-mix(in srgb, var(--nv-cy) 26%, transparent);border-radius:11px;padding:10px 13px;background:color-mix(in srgb, var(--nv-cy) 05%, transparent)")}
          hoverStyle="background:color-mix(in srgb, var(--nv-cy) 12%, transparent)">
          <Tag tone="cyan" style={{ flex: 'none' }}>Hands free</Tag>
          <span style={css(`flex:1;min-width:0;font:400 ${isAppleStyle() ? '13px' : '11.5px'}/1.45 var(--nv-font-ui);color:color-mix(in srgb, var(--nv-ink) 62%, transparent)`)}>
            Log it by talking — say “80 for 8”, “same again”, “next”, “skip it”, “what’s next”, then “finish”.
          </span>
          <Meta tone="cyan" style={{ flex: 'none', fontWeight: 600 }}>Open →</Meta>
        </Interactive>
      )}

      <div style={css("margin-top:20px;display:flex;flex-direction:column;gap:14px")}>
        {v.sessionExercises.map((e) => (
          <div key={e.exerciseId} style={{ ...css(`border:1px solid color-mix(in srgb, var(--nv-ink) 09%, transparent);border-radius:12px;padding:16px 18px;background:rgba(255,255,255,.02);transition:opacity var(--nv-dur-slow) var(--nv-ease)${e.skipped ? ';opacity:.5' : ''}`), ...e.vtStyle }}>
            <div style={css("display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap")}>
              <Interactive as="span" onLongPress={e.onLongPress} base={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                {/* skipping draws its strike across the name and the card fades down
                    (13 Oct keynote pass): a transition, so a session opened
                    with a lift already skipped simply shows it struck */}
                <span className="nv-struck" data-struck={e.skipped ? '1' : '0'} style={css('font-size:15px;font-weight:500')}>{e.name}</span>
                {!e.skipped && e.onOpen && (
                  <Chip tone="violet" onClick={e.onOpen} title="See the lift — the 3D figure, the muscles it trains, cues and your history">◉ 3D</Chip>
                )}
                {!e.skipped && (
                  <Chip tone={e.formCurated ? 'cyan' : 'quiet'} onClick={() => window.open(e.formUrl, '_blank', 'noopener')}
                    title={e.formCurated ? 'Curated form clip for this lift — Coach-approved' : 'Technique videos for this lift (no curated pick yet — hold the exercise name to have Coach curate one)'}>▶ Form</Chip>
                )}
                {e.skipped && <Tag tone="warn">Skipped today</Tag>}
                {/* THE COACH CHIP IS A DOOR (7 Sep 2026). It used to carry its
                    reasoning in a `title` tooltip, which a phone has no way
                    to show — so the moment he tapped Start, the why behind
                    every prescription vanished. Tapping it now opens the same
                    sheet the overview opens: what the Coach decided, the
                    evidence, and a way to argue with it. */}
                {!e.skipped && e.coachLabel && (e.coachOpen ? (
                  <Chip tone={e.coachAsk ? 'gold' : 'cyan'} onClick={(ev) => e.coachOpen({ x: ev.clientX, y: ev.clientY })} title="Why the Coach set this">{e.coachLabel}</Chip>
                ) : (
                  <Tag tone="cyan" title={e.coachEvidence || ''}>{e.coachLabel}</Tag>
                ))}
                {!e.skipped && e.coachAdded && (
                  <Chip tone="gold" onClick={(ev) => e.coachOpen?.({ x: ev.clientX, y: ev.clientY })} title={e.coachAdded.why || ''}>◆ Coach{e.coachAdded.startWeightKg ? ` · start ~${e.coachAdded.startWeightKg}kg` : ''}</Chip>
                )}
                {!e.skipped && e.focusNote && <Tag tone="gold">Focus: {e.focusNote}</Tag>}
              </Interactive>
              <span style={css("display:flex;align-items:center;gap:10px")}>
                {!e.skipped && <Meta tone="faint" style={{ textTransform: 'none', letterSpacing: 0 }}>{e.targetLabel}{e.weightHint ? ` · Coach: ${e.weightHint}` : ''}</Meta>}
                <Interactive as="span" onClick={e.onToggleSkip} haptic="tick" title={e.skipped ? 'Put it back in today\'s session' : 'Drop this exercise for today only — your program stays as it is'}
                  base={`cursor:pointer;flex:none;width:26px;height:26px;border-radius:50%;display:flex;align-items:center;justify-content:center;font:500 13px/1 var(--nv-font-ui);border:1.3px solid color-mix(in srgb, var(--nv-warn) ${e.skipped ? 75 : 40}%, transparent);color:var(--nv-warn);background:color-mix(in srgb, var(--nv-warn) ${e.skipped ? 18 : 5}%, transparent)`}
                  hoverStyle="background:color-mix(in srgb, var(--nv-warn) 16%, transparent)">{e.skipped ? '↺' : '✕'}</Interactive>
              </span>
            </div>
            {/* WHAT THIS FEEDS. His ask: a subtle note per exercise naming
                the muscle, so the weekly volume can be trusted. It reads from
                the exercise LIBRARY — the same source the server counts from —
                so it describes the number he is actually looking at. Mobility
                says so plainly, because it is deliberately not volume. */}
            {!e.skipped && (e.muscleGroup || e.lastLabel) && (
              <div style={css("margin-top:6px;display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;font:var(--nv-micro-m);color:color-mix(in srgb, var(--nv-ink) 45%, transparent)")}>
                {e.muscleGroup && (
                  <span
                    title={e.volumeNote === 'not audited, not counted'
                      ? 'Nobody has checked which muscles this lift works yet, so its sets count for no muscle until you approve a mapping in your Inbox.'
                      : e.volumeNote
                        ? `${e.muscleGroup} is tracked for adherence and never counts toward hypertrophy volume.`
                        : `Every working set here counts toward ${e.muscleGroup} in this week's hard sets.`}
                    style={{ display: 'contents' }}
                  ><Tag tone={e.volumeNote ? 'faint' : 'violet'}>{e.muscleGroup}{e.volumeNote ? ` · ${e.volumeNote}` : ''}</Tag></span>
                )}
                <AlsoWorks muscles={e.also} />
                {/* a temporary, this-session-only lift — never part of the
                    program, held apart from anything he actually planned */}
                {e.todayOnly ? (
                  <Tag tone="gold" dashed title="From the Coach card you approved: this session only, your routine is unchanged">{e.todayOnly} · today only</Tag>
                ) : e.adhoc && (
                  <Tag tone="gold" dashed title="Added mid-session — not part of your program">Extra · today only</Tag>
                )}
                {e.lastLabel && <span>{e.lastLabel}</span>}
              </div>
            )}
            {!e.skipped && e.reachLive && (
              <div className="nv-ss-reach nv-reach-classic" role="img" aria-label={e.reachLive.label}>
                {'To move up '}<b>{e.reachLive.reps}</b>{` ${e.reachLive.times} `}<span>→</span>{' '}<b>{e.reachLive.to}</b><ReachDots on={e.reachLive.dots.on} of={e.reachLive.dots.of} />
              </div>
            )}
            {/* THE RECORD BANNER (15 Oct, his ask): the summary session's moment
                on his phone's session. Keyed by the record, so a heavier set
                plays its own; un-ticking the set takes it away. The decider is
                sessionSummaryFacts.liveRecord, shared with the summary idiom. */}
            {!e.skipped && e.record && (
              <div className="nv-rb-classic"><RecordBanner key={e.record.key} r={e.record} /></div>
            )}
            <div style={css(`margin-top:12px;display:${e.skipped ? 'none' : 'flex'};flex-direction:column;gap:8px`)}>
              {/* HEADER AND ROWS SHARE ONE GRID. They used to be two flex rows
                  with different gaps (10 vs 6) and different trailing items —
                  the header had no tick or remove column, so its flexible KG
                  and REPS cells absorbed that leftover space and every label
                  from REPS rightward drifted off its data. He caught RIR
                  sitting over the wrong column mid-workout. One template for
                  both makes drift impossible. */}
              <div style={{ display: 'grid', gridTemplateColumns: setCols(e.isBodyweight), gap: '6px', alignItems: 'center',
                font: isAppleStyle() ? '600 10.5px var(--nv-font-ui)' : '500 9px var(--nv-font-mono)', letterSpacing: isAppleStyle() ? '.04em' : '.1em', color: 'color-mix(in srgb, var(--nv-ink) 40%, transparent)' }}>
                <span>SET</span>
                {!e.isBodyweight && <span>{e.weightLabel}</span>}
                <span>{e.amountLabel}</span>
                {/* his words (mockup 138, 16 Dec 2026): the columns are 37-44 px,
                    so Reps left takes two lines and the header grows once */}
                <span style={{ lineHeight: 1.15 }}><Term k="Effort">EFFORT</Term></span>
                <span style={{ lineHeight: 1.15 }}><Term k="Reps left">REPS<br />LEFT</Term></span>
                <span><Term k="SET TYPE">TYPE</Term></span>
                <span></span>
                <span></span>
              </div>
              {e.sets.map((s, i) => (
                <div key={i} style={{ display: 'grid', gridTemplateColumns: setCols(e.isBodyweight), gap: '6px', alignItems: 'center' }}>
                  <span style={{ width: '20px', flex: 'none', font: 'var(--nv-micro-l)', color: 'color-mix(in srgb, var(--nv-ink) 40%, transparent)' }}>{i + 1}</span>
                  {/* gym-proof: number pad instead of the full keyboard, and the
                      tick — the app's most-repeated tap — at a 40px target */}
                  {!e.isBodyweight && <LocalInput type="number" inputMode="decimal" step="0.5" min="0" value={s.weight} onChange={s.onWeight} submitOnEnter={false} style={{ ...setInputStyle, width: '100%', minWidth: 0 }} />}
                  <LocalInput type="number" inputMode="numeric" min="0" value={s.reps} onChange={s.onReps} style={{ ...setInputStyle, width: '100%', minWidth: 0 }} submitOnEnter={false} />
                  {/* optional effort (RPE 1-10) and reps left (RIR); no placeholder, the clipped "RF" and "R" went with mockup 138 */}
                  <LocalInput type="number" inputMode="decimal" step="0.5" min="1" max="10" value={s.rpe || ''} onChange={s.onRpe} submitOnEnter={false} aria-label={`Set ${i + 1} effort`} style={{ ...setInputStyle, width: '100%', minWidth: 0, opacity: s.rpe ? 1 : 0.65 }} />
                  <LocalInput type="number" inputMode="decimal" step="0.5" min="0" max="6" value={s.rir} onChange={s.onRir} submitOnEnter={false} aria-label={`Set ${i + 1} reps left`} style={{ ...setInputStyle, width: '100%', minWidth: 0, opacity: s.rir !== '' ? 1 : 0.55 }} />
                  {/* set type cycles working → backoff → warm-up; warm-ups are
                      excluded from volume counts and PRs */}
                  <Interactive as="span" onClick={s.cycleType} haptic="tick" title="Tap to cycle: working / backoff / drop / warm-up"
                    base={`cursor:pointer;text-align:center;transition:color .22s var(--nv-ease),border-color .22s var(--nv-ease);font:600 ${isAppleStyle() ? '10.5px var(--nv-font-ui)' : '8px var(--nv-font-mono)'};letter-spacing:.08em;padding:5px 7px;border-radius:6px;border:1px solid ${s.setType === 'warmup' ? 'color-mix(in srgb, var(--nv-gold) 45%, transparent)' : s.setType === 'backoff' ? 'color-mix(in srgb, var(--nv-vi) 45%, transparent)' : 'color-mix(in srgb, var(--nv-ink) 18%, transparent)'};color:${s.setType === 'warmup' ? 'var(--nv-gold)' : s.setType === 'backoff' ? 'var(--nv-vi)' : 'color-mix(in srgb, var(--nv-ink) 45%, transparent)'}`}
                  >{s.setType === 'warmup' ? 'WU' : s.setType === 'backoff' ? 'BO' : s.setType === 'drop' ? 'DR' : 'WK'}</Interactive>
                  {/* THE SET TICK, his most-tapped control (13 Oct, keynote-motion
                      §4): the box fills on a spring and the check DRAWS itself.
                      Transitions, not animations, so it plays when he ticks a
                      set and never when a session full of done sets opens. */}
                  <Interactive
                    as="span"
                    role="checkbox"
                    aria-checked={!!s.done}
                    aria-label={s.done ? 'Set done. Tap to undo' : 'Mark set done'}
                    onClick={s.onToggleDone}
                    haptic="tick"
                    className="nv-setdone"
                    data-done={s.done ? '1' : '0'}
                    base={{ cursor: 'pointer', width: '40px', height: '40px', margin: '-6px 0', justifySelf: 'start' }}
                  >
                    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  </Interactive>
                  {s.canRemove ? (
                    <Interactive as="span" onClick={s.onRemove} haptic="tick" base="cursor:pointer;width:26px;height:36px;margin:-4px 0;display:flex;align-items:center;justify-content:center;font-size:16px;color:color-mix(in srgb, var(--nv-ink) 30%, transparent)" hoverStyle="color:var(--nv-warn)">×</Interactive>
                  ) : <span></span>}
                </div>
              ))}
            </div>
            {!e.skipped && (
              <TextAction tone="faint" onClick={e.onAddSet} style={{ marginTop: '10px', marginLeft: '-8px' }}>+ Extra set</TextAction>
            )}
            {!e.skipped && (
              <div style={css("margin-top:10px;display:flex;gap:7px;align-items:center;flex-wrap:wrap")}>
                {/* a NOTE grows as he types — a one-line box that scrolls
                    sideways is unreadable the moment a note earns its place */}
                <LocalInput multiline submitOnEnter={false} value={e.note} rows={1} placeholder={'Note — "felt strong", "grip gave first"…'}
                  onChange={e.onNote}
                  autoCorrect="on" autoCapitalize="sentences" spellCheck
                  // the grow-on-type behaviour used to live in onChange, which
                  // LocalInput now owns (it hands onChange the VALUE, not the
                  // event) — onInput fires on the same keystrokes and still
                  // sees the real DOM node, so the height logic just moves here
                  onInput={(ev) => { ev.target.style.height = 'auto'; ev.target.style.height = `${ev.target.scrollHeight}px`; }}
                  ref={(el) => { if (el && el.scrollHeight > el.clientHeight) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px`; } }}
                  style={{ flex: 1, minWidth: '150px', resize: 'none', overflow: 'hidden', lineHeight: 1.5, background: 'rgba(0,0,0,.22)', border: '1px dashed color-mix(in srgb, var(--nv-ink) 20%, transparent)', borderRadius: '9px', padding: '8px 11px', color: 'var(--nv-ink)', fontSize: '12px', fontFamily: 'var(--nv-font-ui)', outline: 'none', boxSizing: 'border-box' }} />
                <Chip tone={e.anomaly ? 'gold' : 'quiet'} active={e.anomaly} onClick={e.toggleAnomaly} title={'Off day — exclude today from progression and plateau signals'}>{e.anomaly ? 'Off day ✓' : 'Anomaly'}</Chip>
                <Chip tone="warn" active={e.painLogged} onClick={e.painOpen ? e.closePain : e.openPain}>{e.painLogged ? '⚠ Pain logged' : 'Pain?'}</Chip>
                <Chip tone={e.formCheck ? 'accent' : 'quiet'} active={!!e.formCheck} onClick={e.formCheck ? e.formCheck.close : e.formCheckOpen}>Form check</Chip>
              </div>
            )}
            {e.formCheck && <FormCheckPanel fc={e.formCheck} />}
            {e.painOpen && e.painState && (
              <div style={css("margin-top:10px;border:1px solid color-mix(in srgb, var(--nv-warn) 45%, transparent);border-radius:13px;padding:12px;background:color-mix(in srgb, var(--nv-warn) 05%, transparent)")}>
                <Eyebrow as="span" tone="warn">⚠ Pain — where?</Eyebrow>
                <div style={css("display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;align-items:center")}>
                  {e.painAreas.map((a) => (
                    <Chip key={a} tone={e.painState.area === a ? 'warn' : 'quiet'} active={e.painState.area === a} onClick={() => e.setPainField('area')(a)}>{cap(a)}</Chip>
                  ))}
                  <select value={e.painState.area && !e.painAreas.includes(e.painState.area) ? e.painState.area : ''} onChange={(ev) => ev.target.value && e.setPainField('area')(ev.target.value)}
                    style={{ background: 'var(--nv-well)', border: '1px solid var(--nv-edge)', borderRadius: '8px', color: 'var(--nv-ink)', font: '500 11px var(--nv-font-ui)', padding: '6px 8px', outline: 'none' }}>
                    <option value="" style={{ background: '#141019' }}>Other…</option>
                    {e.painOther.map((o) => <option key={o} value={o} style={{ background: '#141019' }}>{o}</option>)}
                  </select>
                </div>
                {e.painState.area && (
                  <>
                    <div style={css("display:flex;gap:6px;flex-wrap:wrap;margin-top:9px")}>
                      {['left', 'right', 'both/centre'].map((sd) => (
                        <Chip key={sd} tone={e.painState.side === sd ? 'warn' : 'quiet'} active={e.painState.side === sd} onClick={() => e.setPainField('side')(sd)}>{cap(sd)}</Chip>
                      ))}
                      {['during the rep', 'after sets', 'constant'].map((w) => (
                        <Chip key={w} tone={e.painState.when === w ? 'warn' : 'quiet'} active={e.painState.when === w} onClick={() => e.setPainField('when')(w)}>{cap(w)}</Chip>
                      ))}
                    </div>
                    <LocalInput submitOnEnter={false} value={e.painState.detail} onChange={e.setPainField('detail')} placeholder="Exact spot + anything else — optional"
                      autoCorrect="on" autoCapitalize="sentences" spellCheck
                      style={{ marginTop: '9px', width: '100%', boxSizing: 'border-box', background: 'rgba(0,0,0,.22)', border: '1px solid var(--nv-edge)', borderRadius: '9px', padding: '8px 11px', color: 'var(--nv-ink)', fontSize: '12px', fontFamily: 'var(--nv-font-ui)', outline: 'none' }} />
                    <div style={css("display:flex;gap:8px;margin-top:10px")}>
                      <Button onClick={e.submitPain} tone="warn">Ask Coach — triage this</Button>
                      <TextAction tone="faint" onClick={e.closePain}>Cancel</TextAction>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* his 21-Aug ask: a temporary extra lift for TODAY only — never
          touches the program. Same picker as the routine editor, just a
          different destination for the tap. */}
      {v.exercisePickerOpen && v.exercisePickerMode === 'session' ? (
        <ExercisePicker v={v} />
      ) : (
        <Interactive as="span" onClick={v.openSessionExercisePicker}
          base={outline('var(--nv-gold)', { marginTop: '14px' })}
          hoverStyle={{ filter: 'brightness(1.1)' }}>+ Add exercise — this session only</Interactive>
      )}

      {v.sessionHasUndone && !v.sessionEditing && (
        <div style={css("margin-top:18px;border:1px solid color-mix(in srgb, var(--nv-gold) 35%, transparent);border-radius:13px;padding:11px 13px")}>
          <Eyebrow as="span" tone="gold">Finishing early? One tap tells Coach why</Eyebrow>
          <div style={css("display:flex;gap:7px;flex-wrap:wrap;margin-top:8px")}>
            {['out of time', 'low energy', 'gym busy', 'pain'].map((r) => (
              <Chip key={r} tone={v.sessionCutShort === r ? 'gold' : 'quiet'} active={v.sessionCutShort === r} onClick={() => v.setSessionCutShort(r)}>{cap(r)}</Chip>
            ))}
          </div>
        </div>
      )}
      <div style={css("margin-top:24px;display:flex;gap:14px;align-items:center;flex-wrap:wrap")}>
        {v.sessionEditing
          ? <Button onClick={v.finishSession}>Save changes</Button>
          : <TickButton state={v.sessionFinishing ? 'working' : 'idle'} onClick={v.finishSession} label="Finish workout" ariaLabel="Finish workout and save it" />}
        {v.canSaveForLater && (
          <Interactive as="span" onClick={v.saveForLater} base={outline('var(--nv-gold)')} hoverStyle={{ filter: 'brightness(1.1)' }}>Save for later</Interactive>
        )}
        {!v.sessionCancelConfirm ? (
          <TextAction tone="faint" onClick={v.requestCancelSession}>Cancel session</TextAction>
        ) : (
          <>
            <span style={css("font-size:12px;color:var(--nv-warn)")}>Discard this session?</span>
            <Interactive as="span" onClick={v.discardSession} base={outline('var(--nv-warn)')} hoverStyle={{ filter: 'brightness(1.1)' }}>Discard</Interactive>
            <TextAction tone="faint" onClick={v.cancelSessionCancel}>Keep going</TextAction>
          </>
        )}
      </div>

      {/* Mid-workout coaching — same Coach, same conversation, but it sees
          THIS session's live state. Not shown when editing a past record. */}
      {!v.sessionEditing && (
        <div className="nv-pane" style={{ marginTop: '20px', padding: '16px 18px', display: 'flex', flexDirection: 'column', maxHeight: '340px' }}>
          <div style={css("display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap")}>
            <Eyebrow as="span" tone="cyan">Ask Coach — mid-session</Eyebrow>
            <Meta tone="faint">Sees this session live</Meta>
          </div>
          <div ref={midSessionLogRef} style={css("flex:1;overflow-y:auto;margin-top:10px;display:flex;flex-direction:column;gap:10px;font:500 12.5px/1.6 var(--nv-font-ui)")}>
            {v.coachMsgs.length === 0 && !v.coachBusy && (
              <div style={css("color:color-mix(in srgb, var(--nv-ink) 40%, transparent)")}>"That last set felt heavy — drop the weight?" · "Shoulder's niggling on these, alternative?" · "Only 20 minutes left, what do I cut?"</div>
            )}
            {v.coachMsgs.map((m, i) => (
              <div key={i} style={m.style}>
                <span style={m.tagStyle}>{m.tag}</span> {m.typing ? <TypeText text={m.text} active /> : <ChatMarkdown text={m.text} />}
                {/* Coach answers questions ABOUT DATA — the figure belongs on
                    screen beside the words, same as everywhere else. */}
                {m.panel && (
                  <SafeVisual what={`panel:${m.panel.type}`} resetKey={m.at}>
                    <VoicePanel panel={m.panel} />
                  </SafeVisual>
                )}
                {/* A CHANGE HE CAN ACCEPT HERE. Coach could always draft a
                    program edit — it just landed in the Inbox with a toast,
                    so from the chat it looked like Coach could not edit at
                    all. Yes applies it on the same rails, with the same undo. */}
                {m.proposal && (
                  <div style={css("margin-top:10px;padding:11px 13px;border-radius:11px;border:1px solid var(--nv-acc-border);background:var(--nv-acc-bg)")}>
                    {/* the title gets its own line: inside a chat bubble a
                        flex row squeezed it to one word per line */}
                    <div style={css("font-size:12.5px;line-height:1.45;color:var(--nv-ink)")}>{m.proposal.title}</div>
                    <div style={css("margin-top:9px;display:flex;align-items:center;gap:8px;flex-wrap:wrap")}>
                    {m.proposal.status === 'open' && (
                      <>
                        <Button compact onClick={m.proposal.apply}>Apply it</Button>
                        <TextAction tone="quiet" onClick={m.proposal.decline}>Not now</TextAction>
                      </>
                    )}
                    {m.proposal.status === 'working' && <Meta tone="cyan">Applying…</Meta>}
                    {m.proposal.status === 'done' && <Meta tone="good">✓ Applied — undo in Inbox</Meta>}
                    {m.proposal.status === 'dismissed' && <Meta tone="faint">✕ Left alone</Meta>}
                    {m.proposal.status === 'error' && <Meta tone="warn">Still pending in Inbox</Meta>}
                    </div>
                  </div>
                )}
                {m.proposals && (
                  <div style={css("margin-top:10px;display:flex;flex-direction:column;gap:8px")}>
                    {m.proposals.map((p, i) => (
                      <div key={p.recordId} className="nv-deck-rise" style={{ ...css("padding:11px 13px;border-radius:11px;border:1px solid var(--nv-acc-border);background:var(--nv-acc-bg)"), animationDelay: `calc(var(--nv-stagger) * ${Math.min(i, 6)})` }}>
                        <div style={css("font-size:12.5px;line-height:1.45;color:var(--nv-ink)")}>{i + 1}. {p.title}</div>
                        <div style={css("margin-top:9px;display:flex;align-items:center;gap:8px;flex-wrap:wrap")}>
                          {p.status === 'open' && (
                            <>
                              <Button compact onClick={p.apply}>Apply it</Button>
                              <TextAction tone="quiet" onClick={p.decline}>Not now</TextAction>
                            </>
                          )}
                          {p.status === 'working' && <Meta tone="cyan">Applying…</Meta>}
                          {p.status === 'done' && <Meta tone="good">✓ Applied — undo in Inbox</Meta>}
                          {p.status === 'dismissed' && <Meta tone="faint">✕ Left alone</Meta>}
                          {p.status === 'error' && <Meta tone="warn">Still pending in Inbox</Meta>}
                        </div>
                      </div>
                    ))}
                    {m.openCount > 1 && (
                      <div style={css("display:flex;justify-content:flex-end")}>
                        <Button compact onClick={m.applyAll}>Apply all {m.openCount}</Button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
            <ConsultFlow lane="coach" live={v.coachWorking} />
            {v.coachBusy && <Meta as="div" tone="cyan" style={{ textTransform: 'none', letterSpacing: 0 }}>» Coach looking at your session…▍</Meta>}
          </div>
          <div style={css("display:flex;gap:8px;margin-top:10px")}>
            <LocalInput
              submitOnEnter={false}
              data-coach-input
              value={v.coachInput}
              onChange={v.setCoachInput}
              onKeyDown={v.coachKey}
              placeholder="Ask mid-workout…"
              autoCorrect="on" autoCapitalize="sentences" spellCheck
              style={css("flex:1;background:var(--nv-well);border:1px solid color-mix(in srgb, var(--nv-ink) 12%, transparent);border-radius:9px;padding:10px 14px;color:var(--nv-ink);font:500 12.5px var(--nv-font-ui);outline:none")}
            />
            <Button onClick={v.sendCoach} style={{ padding: '0 16px' }}>Ask</Button>
          </div>
        </div>
      )}
    </>
  );
}

function HistoryView({ v }) {
  return (
    <>
      <TextAction tone="quiet" onClick={v.backFromWorkoutHistory} style={{ marginTop: '18px', marginLeft: '-8px' }}>← Back</TextAction>
      <h1 style={css("margin:10px 0 0;font:700 28px/1.1 var(--nv-font-ui);letter-spacing:var(--nv-display-track)")}>{v.historyRoutineName} <span style={css("font:italic 400 27px var(--nv-font-serif);color:var(--nv-gold)")}>history.</span></h1>

      {v.historyOffline && <Meta as="div" tone="faint" role="status" style={{ marginTop: '10px', textTransform: 'none', letterSpacing: 0, lineHeight: 1.45 }}>{v.historyOffline}</Meta>}
      {v.historyLoading ? (
        <div style={css("margin-top:40px;text-align:center;font-size:13px;color:color-mix(in srgb, var(--nv-ink) 40%, transparent)")}>Loading…</div>
      ) : v.historyNone && v.historySessions.length === 0 ? null : v.historySessions.length === 0 ? (
        <div style={css("margin-top:40px;text-align:center;font-size:13px;color:color-mix(in srgb, var(--nv-ink) 40%, transparent)")}>No sessions logged yet.</div>
      ) : (
        <div style={css("margin-top:20px;display:flex;flex-direction:column;gap:12px")}>
          {v.historySessions.map((s) => (
            <div key={s.id} style={css("border:1px solid color-mix(in srgb, var(--nv-ink) 09%, transparent);border-radius:12px;padding:14px 18px;background:rgba(255,255,255,.02)")}>
              <div style={css("display:flex;justify-content:space-between;align-items:baseline")}>
                <span style={css("font-size:13.5px;font-weight:500")}>{s.date}{s.queued && <span style={css("margin-left:8px;font-size:11.5px;font-weight:500;color:var(--nv-gold)")}>Waiting for your Mac</span>}</span>
                <Meta tone="faint" style={{ textTransform: 'none', letterSpacing: 0 }}>{s.totalSets} sets · {s.totalVolume}kg volume</Meta>
              </div>
              <div style={css("margin-top:8px;display:flex;flex-direction:column;gap:3px")}>
                {s.exercises.map((e, i) => (
                  <div key={i} style={css("font-size:12px;color:color-mix(in srgb, var(--nv-ink) 55%, transparent)")}><span style={css("color:var(--nv-ink)")}>{e.name}:</span> {e.setsLabel}</div>
                ))}
              </div>
              {s.cutShort && <Meta as="div" tone="warn" style={{ marginTop: '8px' }}>Cut short — {s.cutShort}</Meta>}
              {s.coachSaid && (
                <div style={css("margin-top:10px;padding:10px 12px;border-left:2px solid color-mix(in srgb, var(--nv-gold) 55%, transparent);background:color-mix(in srgb, var(--nv-gold) 6%, transparent);border-radius:0 8px 8px 0")}>
                  <Eyebrow tone="gold">Coach said</Eyebrow>
                  <div style={css("margin-top:4px;font:400 12.5px/1.5 var(--nv-font-ui);color:color-mix(in srgb, var(--nv-ink) 80%, transparent)")}>{s.coachSaid}</div>
                </div>
              )}
              {!s.queued && <div style={css("margin-top:10px;display:flex;gap:8px;align-items:center;flex-wrap:wrap")}>
                <TextAction tone="cyan" onClick={s.onEdit}>Edit</TextAction>
                {!s.deleteConfirm ? (
                  <TextAction tone="faint" onClick={s.requestDelete}>Delete</TextAction>
                ) : (
                  <>
                    <span style={css("font-size:11.5px;color:var(--nv-warn)")}>Remove this session from history?</span>
                    <Interactive as="span" onClick={s.confirmDelete} base={outline('var(--nv-warn)')} hoverStyle={{ filter: 'brightness(1.1)' }}>Confirm</Interactive>
                    <TextAction tone="faint" onClick={s.cancelDelete}>Keep</TextAction>
                  </>
                )}
              </div>}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function MockWorkouts({ v }) {
  const demoLogRef = useStickToBottom();
  return (
    <>
      <h1 style={css("margin:18px 0 0;font:700 30px/1.1 var(--nv-font-ui);letter-spacing:var(--nv-display-track)")}>Push day, <span style={css("font:italic 400 27px var(--nv-font-serif);color:var(--nv-gold)")}>week six.</span></h1>
      <div style={css("display:flex;gap:8px;margin-top:18px;overflow-x:auto;padding-bottom:4px")}>
        {v.week.map((d) => (
          <div key={d.day} style={d.style}><div style={css("font:var(--nv-micro-s);letter-spacing:var(--nv-micro-track)")}>{d.day}</div><div style={css("margin-top:4px;font-size:11.5px")}>{d.label}</div></div>
        ))}
      </div>
      <div style={v.gridWork}>
        <div style={css("border:1px solid var(--nv-edge);border-radius:var(--nv-radius);padding:20px 24px;background:var(--nv-glass);box-shadow:inset 0 1px 0 var(--nv-spec),0 14px 34px -20px rgba(0,0,0,.9)")}>
          <div style={css("display:flex;justify-content:space-between;align-items:baseline")}>
            <span style={css("font:italic 400 20px var(--nv-font-serif);color:var(--nv-gold)")}>Today's session</span>
            <span style={css("font:var(--nv-micro-m);color:color-mix(in srgb, var(--nv-ink) 45%, transparent)")}>{v.planMeta}</span>
          </div>
          {v.planNoteOn && (
            <div style={css("margin-top:12px;display:flex;align-items:center;gap:9px;font-size:12px;color:var(--nv-cy);border:1px solid color-mix(in srgb, var(--nv-cy) 25%, transparent);border-radius:8px;padding:8px 12px;background:color-mix(in srgb, var(--nv-cy) 05%, transparent);animation:fadeUp var(--nv-dur-base) var(--nv-ease)")}><span>◆</span><span>{v.planNote}</span></div>
          )}
          <div style={css("margin-top:14px;display:flex;flex-direction:column")}>
            {v.plan.map((ex) => (
              <div key={ex.idx} style={css("display:flex;align-items:baseline;gap:14px;padding:11px 0;border-bottom:1px solid color-mix(in srgb, var(--nv-ink) 06%, transparent)")}>
                <span style={css("font:var(--nv-micro-m);color:color-mix(in srgb, var(--nv-gold) 60%, transparent);width:20px")}>{ex.idx}</span>
                <span onClick={ex.onOpen} title="See the lift — anatomy, form, history" style={css("font-size:14px;font-weight:500;cursor:pointer;text-decoration:underline dotted color-mix(in srgb, var(--nv-cy) 45%, transparent);text-underline-offset:3px")}>{ex.name}</span>
                {ex.pr && <span style={css("font:var(--nv-micro-s);letter-spacing:.1em;color:var(--nv-gold);border:1px solid color-mix(in srgb, var(--nv-gold) 35%, transparent);border-radius:5px;padding:2px 7px")}>PR WATCH</span>}
                <span style={css("margin-left:auto;font:400 12px var(--nv-font-mono);color:color-mix(in srgb, var(--nv-ink) 60%, transparent);font-variant-numeric:tabular-nums")}>{ex.scheme}</span>
              </div>
            ))}
          </div>
        </div>
        <div style={css("border:1px solid color-mix(in srgb, var(--nv-cy) 18%, transparent);border-radius:14px;padding:20px 22px;background:linear-gradient(180deg,color-mix(in srgb, var(--nv-cy) 05%, transparent),color-mix(in srgb, var(--nv-cy) 01%, transparent));box-shadow:inset 0 1px 0 var(--nv-spec);display:flex;flex-direction:column;min-height:420px")}>
          <div style={css("display:flex;justify-content:space-between;align-items:baseline")}>
            <span style={css("font:italic 400 20px var(--nv-font-serif);color:var(--nv-cy)")}>Ask Coach</span>
            <span style={css("font:var(--nv-micro-s);letter-spacing:var(--nv-micro-track-wide);color:color-mix(in srgb, var(--nv-ink) 40%, transparent)")}>EDITS WRITE BACK TO VAULT</span>
          </div>
          <div ref={demoLogRef} style={css("flex:1;overflow-y:auto;margin-top:14px;display:flex;flex-direction:column;gap:12px")}>
            {v.coachMsgs.map((m, i) => (
              <div key={i} style={m.wrapStyle}><div style={m.bubbleStyle}><TypeText text={m.text} active={m.typing} /></div></div>
            ))}
          </div>
          <div style={css("display:flex;gap:8px;margin-top:14px")}>
            <LocalInput
              submitOnEnter={false}
              data-coach-input
              value={v.coachInput}
              onChange={v.setCoachInput}
              onKeyDown={v.coachKey}
              placeholder='Try "make it shorter" or "go harder"…'
              autoCorrect="on" autoCapitalize="sentences" spellCheck
              style={css("flex:1;background:var(--nv-well);border:1px solid color-mix(in srgb, var(--nv-ink) 12%, transparent);border-radius:9px;padding:10px 14px;color:var(--nv-ink);font-size:12.5px;font-family:var(--nv-font-ui);outline:none")}
            />
            <Interactive as="span" onClick={v.sendCoach} base="cursor:pointer;display:flex;align-items:center;font:var(--nv-micro-l);padding:0 16px;border-radius:9px;background:var(--nv-cy);color:var(--nv-on-acc)" hoverStyle="background:color-mix(in srgb, var(--nv-cy) 80%, white)">SEND</Interactive>
          </div>
        </div>
      </div>
    </>
  );
}


// The receipt a chat reply leaves for the changes it proposed: each one's
// live status, and one way up to the deck where they are answered.
function ChangesPointer({ list }) {
  const items = (list || []).filter(Boolean);
  if (!items.length) return null;
  const waiting = items.some((p) => p.status === 'open' || p.status === 'working');
  const mark = (st) => (st === 'done' ? ['✓', 'var(--nv-good)'] : st === 'dismissed' ? ['✕', 'var(--nv-ink40)'] : st === 'error' ? ['!', 'var(--nv-warn)'] : ['•', 'var(--nv-gold)']);
  return (
    <div style={css('margin-top:10px;padding:10px 12px;border-radius:12px;background:color-mix(in srgb, var(--nv-ink) 4%, transparent);display:flex;flex-direction:column;gap:5px')}>
      {items.map((p) => {
        const [g, c] = mark(p.status);
        return (
          <div key={p.recordId || p.title} style={css('display:flex;gap:8px;align-items:baseline;font:500 13px/1.4 var(--nv-font-ui);color:var(--nv-ink60)')}>
            <span aria-hidden="true" style={{ flex: 'none', width: 12, textAlign: 'center', color: c, fontWeight: 700 }}>{g}</span>
            <span style={css('min-width:0')}>{String(p.title || '').replace(/^Coach:\s*/, '')}</span>
          </div>
        );
      })}
      {waiting && (
        <TextAction tone="cyan" compact onClick={() => document.querySelector('[data-coach-deck]')?.scrollIntoView({ behavior: 'smooth', block: 'start' })} style={{ alignSelf: 'flex-start', marginTop: 2 }}>
          Answer {items.length === 1 ? 'it' : 'them'} above ↑
        </TextAction>
      )}
    </div>
  );
}

// THE BOARD — his three daily numbers at a glance (his ask, 23 Sep 2026).
// Each is the house ring (colour is the verdict: green on track, gold behind
// pace, red missed or over, a dashed hole when nothing arrived), with the
// last seven days under it as a strip of the same verdicts and today as the
// open cell, and one sentence from code beneath — the same record the Coach
// coaches from, so what he sees and what she says can never disagree.
function GoalBoard({ b }) {
  const dot = (d) => d.met === true ? 'var(--nv-good)' : d.met === false ? 'var(--nv-warn)' : 'transparent';
  return (
    <div style={css("display:flex;flex-direction:column;gap:10px;margin:4px 0 2px")}>
      <div style={css("display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;align-items:start")}>
        {b.rings.map((r) => (
          <div key={r.key} style={css("display:flex;flex-direction:column;align-items:center;gap:7px;min-width:0")}>
            <RingTile label={r.label} value={r.value} small={r.small} pct={r.pct} state={r.state} hint={r.hint} onOpen={() => b.ask(r.key)} />
            {/* the week: one cell a day, today open — a strip, not a sentence */}
            <span style={css("display:flex;gap:3px")} aria-label={`${r.label}: met ${r.met} of ${r.tracked} tracked days this week`} title={`Met ${r.met} of ${r.tracked} tracked days${r.streak ? ` · ${r.streak}-day streak` : ''}`}>
              {r.week.map((d) => (
                <span key={d.date} style={{ width: 8, height: 8, borderRadius: '50%', boxSizing: 'border-box', background: dot(d),
                  border: d.today ? '1.5px solid color-mix(in srgb, var(--nv-ink) 55%, transparent)' : d.met == null ? '1px dashed color-mix(in srgb, var(--nv-ink) 28%, transparent)' : 'none',
                  opacity: d.today && d.met == null ? 1 : d.met == null ? .7 : 1 }} />
              ))}
            </span>
            <span style={css("font:var(--nv-micro-s);letter-spacing:var(--nv-micro-track);color:var(--nv-ink60);white-space:nowrap")}>{r.small ? r.small.replace('/', '') : 'no target'}{r.source === 'default' ? ' · default' : ''}</span>
          </div>
        ))}
      </div>
      {b.headline && <div style={css("font:400 13px/1.45 var(--nv-font-serif);font-style:italic;color:color-mix(in srgb, var(--nv-ink) 82%, transparent);text-wrap:pretty")}>{b.headline}</div>}
    </div>
  );
}

// Goals + the Coach chat, extracted so the COACH tab can render it
// standalone (previously buried inside RoutinesView).
function GoalsCoachPane({ v }) {
  const coachLogRef = useStickToBottom();
  return (
    <>
      <CoachSuggestionDeck d={v.coachDeck} />
      {/* goals + the real coach, side by side */}
      <div style={{ display: 'flex', gap: '14px', marginTop: '14px', flexWrap: 'wrap' }}>
        <div className="nv-pane" style={{ flex: '1 1 300px', minWidth: 0, padding: '16px 18px', alignSelf: 'flex-start' }}>
          <div style={css("display:flex;justify-content:space-between;align-items:baseline;gap:8px")}>
            <Eyebrow as="span" tone="gold">Goals</Eyebrow>
            {!v.goalsEditing && (
              <TextAction tone="gold" onClick={v.startGoalsEdit}>{v.goalsSet ? 'Edit' : 'Set goals'}</TextAction>
            )}
          </div>
          {v.goalsEditing ? (
            <div style={css("margin-top:10px;display:flex;flex-direction:column;gap:8px")}>
              <input value={v.goalsDraft.goal} onChange={v.setGoalsField('goal')} placeholder="The goal — e.g. lean muscle gain, 78kg by December"
                style={{ background: 'var(--nv-well)', border: '1px solid color-mix(in srgb, var(--nv-ink) 14%, transparent)', borderRadius: '8px', color: 'var(--nv-ink)', font: "500 12.5px var(--nv-font-ui)", padding: '9px 12px', outline: 'none' }} />
              <input value={v.goalsDraft.focus} onChange={v.setGoalsField('focus')} placeholder="Focus — e.g. upper-body strength, protein consistency"
                style={{ background: 'var(--nv-well)', border: '1px solid color-mix(in srgb, var(--nv-ink) 14%, transparent)', borderRadius: '8px', color: 'var(--nv-ink)', font: "500 12.5px var(--nv-font-ui)", padding: '9px 12px', outline: 'none' }} />
              <div style={css("display:flex;gap:8px;align-items:center")}>
                <Meta tone="faint">Days/week</Meta>
                <select value={v.goalsDraft.daysPerWeek} onChange={v.setGoalsField('daysPerWeek')}
                  style={{ background: 'var(--nv-well)', border: '1px solid color-mix(in srgb, var(--nv-ink) 15%, transparent)', borderRadius: '7px', color: 'var(--nv-ink)', font: 'var(--nv-micro-l)', padding: '5px 8px', outline: 'none' }}>
                  <option value="" style={{ background: '#141019' }}>—</option>
                  {[1, 2, 3, 4, 5, 6, 7].map((n) => <option key={n} value={n} style={{ background: '#141019' }}>{n}</option>)}
                </select>
              </div>
              {/* THE THREE NUMBERS (his ask, 23 Sep): typed here they beat the
                  Intake's; left blank the board says which figure it used */}
              <div style={css("display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px")}>
                {[['stepsTarget', 'Steps a day', '10,000'], ['proteinTarget', 'Protein g', '150'], ['kcalTarget', 'Calories', '2,200']].map(([f, label, ph]) => (
                  <label key={f} style={css("display:flex;flex-direction:column;gap:4px;min-width:0")}>
                    <Meta tone="faint" style={{ textTransform: 'none', letterSpacing: 0 }}>{label}</Meta>
                    <input value={v.goalsDraft[f]} onChange={v.setGoalsField(f)} inputMode="numeric" placeholder={ph} aria-label={label}
                      style={{ width: '100%', boxSizing: 'border-box', background: 'var(--nv-well)', border: '1px solid color-mix(in srgb, var(--nv-ink) 14%, transparent)', borderRadius: '8px', color: 'var(--nv-ink)', font: '600 13px var(--nv-font-mono)', padding: '8px 10px', outline: 'none', fontVariantNumeric: 'tabular-nums' }} />
                  </label>
                ))}
              </div>
              <input value={v.goalsDraft.equipment} onChange={v.setGoalsField('equipment')} placeholder="Equipment — e.g. full gym weekdays, dumbbells only at weekends"
                style={{ marginTop: '8px', width: '100%', boxSizing: 'border-box', background: 'var(--nv-well)', border: '1px solid color-mix(in srgb, var(--nv-ink) 12%, transparent)', borderRadius: '8px', padding: '9px 12px', color: 'var(--nv-ink)', fontSize: '12.5px', fontFamily: "var(--nv-font-ui)", outline: 'none' }} />
              <input value={v.goalsDraft.limitations} onChange={v.setGoalsField('limitations')} placeholder="Injuries / limitations — e.g. left shoulder impingement, no overhead pressing"
                style={{ marginTop: '8px', width: '100%', boxSizing: 'border-box', background: 'var(--nv-well)', border: '1px solid color-mix(in srgb, var(--nv-warn) 25%, transparent)', borderRadius: '8px', padding: '9px 12px', color: 'var(--nv-ink)', fontSize: '12.5px', fontFamily: "var(--nv-font-ui)", outline: 'none' }} />
              <LocalInput multiline submitOnEnter={false} value={v.goalsDraft.notes} onChange={v.setGoalsField('notes')} rows={3} placeholder="Anything else the Coach should always know — preferences, schedule quirks…"
                autoCorrect="on" autoCapitalize="sentences" spellCheck
                style={{ background: 'var(--nv-well)', border: '1px solid color-mix(in srgb, var(--nv-ink) 14%, transparent)', borderRadius: '8px', color: 'var(--nv-ink)', font: "500 12.5px var(--nv-font-ui)", padding: '9px 12px', outline: 'none', resize: 'vertical' }} />
              <div style={css("display:flex;gap:8px")}>
                <Button onClick={v.saveGoals}>Save</Button>
                <TextAction tone="faint" onClick={v.cancelGoalsEdit}>Cancel</TextAction>
              </div>
            </div>
          ) : v.goalsSet ? (
            <div style={css("margin-top:10px;display:flex;flex-direction:column;gap:9px")}>
              {/* the goal is the news line; the rest are instruments (finding 8) */}
              <div style={css("font:400 19px/1.25 var(--nv-font-serif);text-wrap:pretty")}>{v.goalsView.goal}</div>
              {v.goalBoard && <GoalBoard b={v.goalBoard} />}
              {(v.goalsView.days || v.goalsView.updated) && (
                <div style={css("display:flex;align-items:center;gap:12px;flex-wrap:wrap")}>
                  {v.goalsView.days && (
                    <span style={css("display:flex;align-items:center;gap:8px")} title={`${v.goalsView.days} days a week`}>
                      <span style={css("display:flex;gap:3px")} aria-hidden="true">
                        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
                          <span key={i} style={{ width: 9, height: 14, borderRadius: 3, background: i < v.goalsView.days ? 'var(--nv-acc)' : 'color-mix(in srgb, var(--nv-ink) 10%, transparent)', boxShadow: i < v.goalsView.days ? '0 0 8px -2px var(--nv-acc)' : 'none' }} />
                        ))}
                      </span>
                      <Meta tone="quiet" style={{ textTransform: 'none', letterSpacing: 0 }}>{v.goalsView.days} days a week</Meta>
                    </span>
                  )}
                  {v.goalsView.updated && (
                    <Meta tone="faint" style={{ textTransform: 'none', letterSpacing: 0, display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span aria-hidden="true" style={{ width: 5, height: 5, borderRadius: '50%', background: 'currentColor', opacity: .6 }} />updated {v.goalsView.updated}
                    </Meta>
                  )}
                </div>
              )}
              {v.goalsView.priority.length > 0 && (
                <div style={css("display:flex;flex-wrap:wrap;gap:6px;align-items:center")}>
                  <Meta tone="faint" style={{ textTransform: 'none', letterSpacing: 0 }}>Priority</Meta>
                  {v.goalsView.priority.map((m) => <MuscleTag key={m} muscle={m} />)}
                </div>
              )}
              {v.goalsView.focus && <div style={css("font:500 12.5px/1.5 var(--nv-font-ui);color:var(--nv-ink60)")}>{v.goalsView.focus}</div>}
              {v.goalsView.notes && <div style={css("font:500 11.5px/1.55 var(--nv-font-ui);color:var(--nv-ink60);white-space:pre-wrap")}>{v.goalsView.notes}</div>}
            </div>
          ) : (
            <div style={css("margin-top:10px;font:500 11.5px/1.6 var(--nv-font-ui);color:var(--nv-ink60)")}>{v.goalBoard && <GoalBoard b={v.goalBoard} />}Tell Nova what you're training for — the Coach, the briefs, and meal-prep all key off this. Lives in the vault at Wiki/Health/Fitness Goals.</div>
          )}
        </div>

        {/* minWidth:0 — a flex item will not shrink past its content unless
            told to, and this one holds panels with nowrap rows. Without it the
            pane grew to 403px inside a 390px screen and the whole Train screen
            panned sideways (his recording, 6 Sep). */}
        {/* 420px WAS A DESKTOP COLUMN'S HEIGHT, APPLIED TO A PHONE. Once the
            header, the chips, the study row and the composer had taken their
            share, the reply itself had about five lines to live in — his
            report, 15 Sep: "the coach field is small and clunky to try to
            read", with the answer clipped at both ends. On a phone the reply
            IS the panel, so it gets the room; the desktop column is unchanged. */}
        <div className="nv-pane" style={{ flex: '1.4 1 340px', minWidth: 0, padding: '16px 18px', display: 'flex', flexDirection: 'column', maxHeight: v.isMobile ? 'min(72vh, 640px)' : '420px' }}>
          <div style={css("display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap")}>
            <Eyebrow as="span" tone="cyan">Ask Coach</Eyebrow>
            <span style={css("display:flex;gap:10px;align-items:center")}>
              <Meta tone="faint">{v.coachContinuing ? 'Remembers across days' : 'Evidence-based · reads your real data'}</Meta>
              {v.coachContinuing && (
                <TextAction tone="faint" onClick={v.newCoachChat}>New</TextAction>
              )}
            </span>
          </div>
          {/* and the reply is set to be READ, not scanned: a conversational
              size on a phone rather than the 12.5px the dense tables use */}
          <div ref={coachLogRef} style={css(`flex:1;min-width:0;overflow-y:auto;overflow-x:hidden;margin-top:10px;display:flex;flex-direction:column;gap:10px;font:500 ${v.isMobile ? '15px/1.65' : '12.5px/1.6'} var(--nv-font-ui)`)}>
            {v.coachMsgs.length === 0 && !v.coachBusy && (
              <div style={css("display:flex;flex-direction:column;gap:14px")}>
                <div style={css("color:color-mix(in srgb, var(--nv-ink) 40%, transparent)")}>Ask anything a coach should answer — "should I deload?", "why is my bench stuck?", "build me a plan for a 4-day week."</div>
                {/* WHAT THE COACH IS READING (finding 8): the empty log used
                    to be a void; it is the week's volume instrument, small,
                    each muscle in its own hue, goal muscles first. Real rows
                    only — no volume, no instrument. */}
                {v.coachWeek && (
                  <div style={css("border-top:1px solid color-mix(in srgb, var(--nv-ink) 07%, transparent);padding-top:12px")}>
                    <div style={css("display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap")}>
                      <Eyebrow as="span" tone="faint">What the Coach is reading</Eyebrow>
                      <span style={css("font:400 14px var(--nv-font-serif);color:var(--nv-ink60)")}>{v.coachWeek.line}</span>
                    </div>
                    {v.coachWeek.rows.map((r) => (
                      <div key={r.muscle} style={css("display:flex;align-items:center;gap:8px;margin-top:7px")}>
                        <Meta tone={r.goal ? 'ink' : 'faint'} style={{ width: '76px', flex: 'none', fontWeight: 600, ...(r.goal ? { color: muscleVar(r.muscle) } : {}) }}>{cap(r.muscle)}</Meta>
                        <div style={css("flex:1;height:6px;border-radius:3px;background:rgba(130,175,255,.08);overflow:hidden;position:relative")}>
                          {/* solid: his own sets on it; lighter: lifts that also train it, at ½ */}
                          <i style={css(`display:block;height:100%;width:${r.directPct ?? r.pct}%;border-radius:3px;background:linear-gradient(90deg,color-mix(in srgb, ${muscleVar(r.muscle)} 55%, transparent),${muscleVar(r.muscle)});opacity:${r.short ? .6 : 1}`)} />
                          <AlsoSegment hue={muscleVar(r.muscle)} from={r.directPct ?? r.pct} width={r.pct - (r.directPct ?? r.pct)} />
                        </div>
                        <span style={css(`width:44px;text-align:right;font:var(--nv-micro-m);color:${r.short ? 'var(--nv-warn)' : 'var(--nv-ink60)'};font-variant-numeric:tabular-nums`)}>{r.label ?? r.sets}/{r.target}</span>
                      </div>
                    ))}
                    {v.coachWeek.more > 0 && <Meta as="div" tone="faint" style={{ marginTop: '6px', textTransform: 'none', letterSpacing: 0 }}>and {v.coachWeek.more} more on Today</Meta>}
                  </div>
                )}
              </div>
            )}
            {v.coachMsgs.map((m, i) => (m.page && m.who !== 'system' ? (
              <CoachPageTurn key={i} m={m}>
                {m.typing ? <TypeText text={m.text} active /> : <ChatMarkdown text={m.text} />}
                {m.panel && <SafeVisual what={`panel:${m.panel.type}`} resetKey={m.at}><VoicePanel panel={m.panel} /></SafeVisual>}
                {(m.proposal || m.proposals) && !m.page.meals.length && <ChangesPointer list={m.proposals || [m.proposal]} />}
              </CoachPageTurn>
            ) : (
              <div key={i} style={m.wrapStyle}>
                <div style={m.bubbleStyle}>
                  <span style={m.tagStyle}>{m.tag}</span> {m.typing ? <TypeText text={m.text} active /> : <ChatMarkdown text={m.text} />}
                  {/* who answered, quietly, as the Nova chat says it: "answered on this Mac"
                      or "asked Claude · why" (v.coachMsgs where; none for an ordinary Claude reply) */}
                  {m.where && !m.typing && <Meta as="div" tone="faint" style={{ marginTop: '6px', textTransform: 'none', letterSpacing: 0 }}>{m.where}</Meta>}
                  {/* Coach answers questions ABOUT DATA — the figure belongs on
                    screen beside the words, same as everywhere else. */}
                {m.panel && (
                  <SafeVisual what={`panel:${m.panel.type}`} resetKey={m.at}>
                    <VoicePanel panel={m.panel} />
                  </SafeVisual>
                )}
                {/* A CHANGE HE CAN ACCEPT HERE. Coach could always draft a
                    program edit — it just landed in the Inbox with a toast,
                    so from the chat it looked like Coach could not edit at
                    all. Yes applies it on the same rails, with the same undo. */}
                {/* ONE PLACE TO ANSWER (25 Sep): the changes this reply proposed
                    are cards on the deck above; here they are a receipt that
                    reads each one's live status, and a way up to them. */}
                {(m.proposal || m.proposals) && <ChangesPointer list={m.proposals || [m.proposal]} />}
                </div>
              </div>
            )))}
            <ConsultFlow lane="coach" live={v.coachWorking} />
            {v.coachBusy && <Meta as="div" tone="cyan" style={{ textTransform: 'none', letterSpacing: 0 }}>» Coach reading your training history…▍</Meta>}
          </div>
          {v.coachChips?.length > 0 && (
            <div className="nv-cc-chips" data-run={v.coachMsgs[0]?.page && v.coachMsgs.length ? '' : undefined} style={css("display:flex;gap:7px;margin-top:10px")}>
              {v.coachChips.map((c) => (
                <Chip key={c.label} tone={c.tone === 'gold' ? 'gold' : c.tone === 'warn' ? 'warn' : 'quiet'} onClick={c.go}>{c.label}</Chip>
              ))}
            </div>
          )}
          <AttachPending attach={v.attach} />
          {v.coachDiscussing && (
            <div className="nv-deck-rise" style={css('margin-top:10px;display:flex;align-items:center;gap:8px;padding:8px 10px 8px 12px;border-radius:12px;background:color-mix(in srgb, var(--nv-cy) 9%, transparent);border:1px solid color-mix(in srgb, var(--nv-cy) 30%, transparent)')}>
              <span aria-hidden="true" style={css('flex:none;width:6px;height:6px;border-radius:50%;background:var(--nv-cy)')} />
              <span style={css('flex:1;min-width:0;font:500 13px/1.35 var(--nv-font-ui);color:var(--nv-ink)')}><span style={css('color:var(--nv-cy);font-weight:600')}>Discussing</span> · {v.coachDiscussing.headline}</span>
              <TextAction tone="quiet" compact onClick={v.coachDiscussing.clear} ariaLabel="Stop discussing this change">✕</TextAction>
            </div>
          )}
          {/* a study for the block — the sentence the router reads, then paste the link */}
          <div style={css("margin-top:10px;display:flex;gap:6px;flex-wrap:wrap;align-items:center")}>
            <Chip tone="quiet" onClick={v.bringStudy} title="Paste a paper's link after it — the Researcher reads it, the Coach says what it changes for you">Bring a study</Chip>
          </div>
          <div style={css("display:flex;gap:8px;margin-top:8px;align-items:center")}>
            <AttachStrip attach={v.attach} tone="cyan" />
            <LocalInput
              submitOnEnter={false}
              data-coach-input
              value={v.coachInput}
              onChange={v.setCoachInput}
              onKeyDown={v.coachKey}
              placeholder="Ask your coach…"
              autoCorrect="on" autoCapitalize="sentences" spellCheck
              style={css("flex:1;background:var(--nv-well);border:1px solid color-mix(in srgb, var(--nv-ink) 12%, transparent);border-radius:9px;padding:10px 14px;color:var(--nv-ink);font:500 12.5px var(--nv-font-ui);outline:none")}
            />
            <Button onClick={v.sendCoach} style={{ padding: '0 16px' }}>Ask</Button>
          </div>
        </div>
      </div>
    </>
  );
}

// A MUSCLE, IN ITS OWN HUE (Session C of the 22 Sep review, finding 4). Gym
// named four muscles and painted every one cyan; the volume bars two screens
// away already used the one map. This is that map on a Tag: the hue from
// src/muscleHue.js, the count in the serif face, a neutral fallback for a
// group the map does not know rather than a colour that means nothing.
function MuscleTag({ muscle, count }) {
  const hue = muscleVar(muscle);
  return (
    <Tag style={{ color: hue, background: `color-mix(in srgb, ${hue} 11%, transparent)`, borderColor: `color-mix(in srgb, ${hue} 35%, transparent)` }}>
      {cap(muscle)}{count != null && <span style={{ font: '400 12px var(--nv-font-serif)', textTransform: 'none', marginLeft: 4 }}>×{count}</span>}
    </Tag>
  );
}

// The parts of this screen the summary Train page reuses as they are — handed
// over rather than imported, so TrainSummary.jsx never imports this file back.
const TRAIN_PARTS = { HistoryView, ExercisePicker, GoalsCoachPane };
// …and the one part the summary live session reuses: the exercise picker,
// drawn in its Add exercise sheet
const SESSION_PARTS = { ExercisePicker };

export function Workouts({ v }) {
  // THE SUMMARY TRAIN PAGE (redesign variation A, 27 Sep): under `summary`
  // Train is one page with Coach as a door (src/screens/TrainSummary.jsx).
  // First, so nothing below renders under it; everything below is the
  // classic three tabs, untouched, and the live session under every style.
  if (v.summary && v.trainSummary) return <TrainSummary v={v} parts={TRAIN_PARTS} />;
  // THE SUMMARY LIVE SESSION (Train round B, mockup 61, 28 Sep): under
  // `summary` the open session is src/screens/SessionSummary.jsx; its view
  // model is null under every other style, so they keep SessionView below.
  if (v.summary && v.sessionSummary) return <SessionSummary v={v} parts={SESSION_PARTS} />;
  return (
    <div style={v.wrapWorkouts} data-screen-label="Workouts">
      <div style={css("display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px")}>
        <ScreenHead numeral="IX." label="Vault · Training" />
        {v.usingLiveWorkouts ? (
          <Meta tone="cyan" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}><span style={css("width:5px;height:5px;border-radius:50%;background:var(--nv-cy);animation:novaPulse 2s infinite")}></span>{v.workoutHeaderLabel}</Meta>
        ) : (
          <Meta tone="faint">{v.workoutsDemo ? 'Demo plan — connect a backend in Settings' : 'Syncing…'}</Meta>
        )}
      </div>

      {/* the mockup's structure, for real: TODAY / GYM / COACH tabs.
          Demo mode keeps the scripted plan below; live mode IS the tabs. */}
      {(v.usingLiveWorkouts || v.sessionLive) && (
        <div style={css('margin-top:14px')}>
          {/* one segmented control, not three bordered words (Controls.jsx) */}
          <Segmented stretch ariaLabel="Train" value={v.trainTab}
            onChange={(k) => v.trainTabs.find((t) => t.key === k)?.go()}
            options={v.trainTabs.map((t) => [t.key, <>{cap(t.label)}{t.live && <span style={css("margin-left:6px;color:var(--nv-good)")}>●</span>}</>])} />
        </div>
      )}
      {/* COACH'S CHANGES (25 Sep): one line under Today and Gym that leads to
          the deck on the Coach tab — only while something is waiting */}
      {v.usingLiveWorkouts && (v.trainTab === 'today' || v.trainTab === 'gym') && <CoachChangesBanner b={v.coachBanner} />}
      {(v.usingLiveWorkouts || v.sessionLive) && v.trainTab === 'today' && (
        <div style={css('margin-top:14px')}>
          {(v.trainToday?.o || v.trainToday?.resume)
            ? <TrainToday o={v.trainToday.o} actions={v.trainToday.actions} resume={v.trainToday.resume} done={v.trainToday.done} body={v.trainToday.body} />
            : <div style={css('color:color-mix(in srgb, var(--nv-ink) 45%, transparent);font:400 12px var(--nv-font-mono);padding:20px 0')}>Syncing today's picture…</div>}
          {/* YOUR PROGRAM (mockup 145): the same card the summary page shows */}
          {v.program?.card && <div style={css('margin-top:14px')}><ProgramCard c={v.program.card} /></div>}
          {/* Chef and Coach (mockup 147), the same card the summary page shows */}
          {v.chefCoach?.train && <div style={css('margin-top:14px;display:grid;gap:14px')}><ChefCoachTrain t={v.chefCoach.train} /></div>}
        </div>
      )}
      {v.usingLiveWorkouts && v.trainTab === 'coach' && <GoalsCoachPane v={v} />}

      {/* the scripted demo plan renders ONLY in demo mode — a connected session
          whose workouts haven't loaded says so instead of showing fiction */}
      {v.workoutsDemo && !v.usingLiveWorkouts && <MockWorkouts v={v} />}
      {!v.workoutsDemo && !v.usingLiveWorkouts && (
        <div style={css("margin-top:60px;text-align:center;font-size:13px;line-height:1.7;color:color-mix(in srgb, var(--nv-ink) 45%, transparent)")}>
          Workouts haven't loaded from the vault yet.<br />If this persists, check the connection in Settings — Nova never shows placeholder training data on a live connection.
        </div>
      )}
      {v.usingLiveWorkouts && v.trainTab === 'gym' && v.workoutsView === 'routines' && <RoutinesView v={v} />}
      {v.usingLiveWorkouts && v.trainTab === 'gym' && v.workoutsView === 'routine' && <RoutineDetailView v={v} />}
      {(v.usingLiveWorkouts || v.sessionLive) && v.trainTab === 'gym' && v.workoutsView === 'session' && <SessionView v={v} />}
      {v.usingLiveWorkouts && v.trainTab === 'gym' && v.workoutsView === 'history' && <HistoryView v={v} />}
      {v.program?.page && <ProgramPage p={v.program.page} photos={v.program.photos} compare={v.program.compare} />}
      {v.dayPlanSheet && <DayPlanSheet s={v.dayPlanSheet} />}
    </div>
  );
}
