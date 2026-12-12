import { useMemo, useRef, useState } from 'react';
// The redesigned Train TODAY pane — mockup v2 made real. One component,
// both layouts: the hero row wraps on phones and widens on the MacBook
// (spec: uniform across platforms, never a stretched phone view).
// Every number comes from /api/train/overview in one read; a missing
// overview renders nothing (honest absence, no skeleton fiction).
import { css } from './css.js';
import { muscleVar } from './muscleHue.js';
import { AlsoSegment } from './AlsoWorks.jsx';
import { formatSets } from './muscleCredit.js';
import { leaveMs, prefersReducedMotion } from './inboxLeave.js';
import { Interactive } from './Interactive.jsx';
import { Term } from './Glossary.jsx';
import { Eyebrow, TextAction, Chip, Tag, Meta, isAppleStyle, Button, Rail } from './Controls.jsx';
import { todayPanels } from './trainPanels.js';
import { weekSetsView, uncountedView } from './weekSets.js';
import { Uncounted } from './Uncounted.jsx';
import { WeekSetsSheet } from './WeekSets.jsx';
import { BodyWeekBlock, LastWorkedCard, PartSheet } from './BodyWeek.jsx';
import { useBodyTap } from './useBodyTap.js';

// the material pass (5 Sep 2026): labels through Controls.jsx; a filled
// button is sentence case in the UI face under the Apple styles
const cap = (s) => { const t = String(s || '').toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };

function Ring({ score, basis }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const off = score != null ? c * (1 - score / 100) : c;
  return (
    <div style={css('position:relative;width:118px;height:118px;flex:none')} title={basis || ''}>
      <svg viewBox="0 0 118 118" style={{ width: 118, height: 118, transform: 'rotate(-90deg)' }} aria-label={score != null ? `Readiness ${score}` : 'Readiness unknown'}>
        <circle cx="59" cy="59" r={r} fill="none" stroke="rgba(130,175,255,.10)" strokeWidth="9" />
        <circle cx="59" cy="59" r={r} fill="none" stroke="var(--nv-cy)" strokeWidth="9" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={off}
          style={{ filter: 'drop-shadow(0 0 6px rgba(89,230,255,.6))', transition: 'stroke-dashoffset 1s cubic-bezier(.2,.8,.2,1)' }} />
      </svg>
      <div style={css('position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center')}>
        <b style={css('font-size:26px;font-weight:600;color:var(--nv-cy);text-shadow:0 0 14px rgba(89,230,255,.5);font-variant-numeric:tabular-nums')}>{score != null ? score : '—'}</b>
        <Eyebrow as="span" style={{ fontSize: isAppleStyle() ? '10px' : '8px' }}>Ready</Eyebrow>
      </div>
    </div>
  );
}

// THE MOMENTUM CARDS. Equal height, so a three-card rail does not read as a
// broken staircase; snapped, so a flick lands on a card rather than halfway
// through one; and bordered in the lifted muscle's own hue rather than gold —
// a personal record is decided, and gold means "not yet decided" (§2b r8).
// Fixed 128px because the tallest of them is a two-line name plus two lines
// of detail, and a rail whose cards agree on height is the difference between
// a row of cards and a row of boxes.
const fcardBase = (edge) => `flex:0 0 164px;min-height:128px;box-sizing:border-box;display:flex;flex-direction:column;scroll-snap-align:start;border-radius:14px;padding:12px;border:1px solid ${edge};background:var(--nv-glass);cursor:pointer;transition:transform .2s var(--nv-ease),border-color .2s ease`;

export function TrainToday({ o, actions, resume, done = null, body = null }) {
  // the Coach's ask leaves in its verdict colour for one beat, then the
  // action runs (finding 13); nothing while it is leaving can be tapped twice
  const [askLeaving, setAskLeaving] = useState(null);
  // the planned week behind the bars: tap the card and it grows into it
  const [weekOpen, setWeekOpen] = useState(false);
  // the body map (mockup 137): the figure over the bars, Last worked below
  const bodyTap = useBodyTap(body || { hasSheet: () => false, open: () => {} });
  const volumeCard = useRef(null);
  const week = useMemo(() => weekSetsView(o?.week), [o?.week]);
  const leaveThen = (verdict, run) => {
    if (askLeaving) return;
    const wait = leaveMs(prefersReducedMotion());
    if (!wait) { run(); return; }
    setAskLeaving(verdict);
    setTimeout(() => { run(); setAskLeaving(null); }, wait);
  };
  // one rule for which cards are up, kept pure and tested (src/trainPanels.js)
  const panels = todayPanels(o, resume);
  // the RESUME card renders from device state alone — it must appear
  // instantly on reopen, before the overview has even been fetched
  if (!o && !resume) return null;
  const sleepH = o?.recovery?.sleepMin != null ? (o.recovery.sleepMin / 60).toFixed(1) : null;
  // a goal muscle is "under" when the plan as written cannot carry it to
  // target by Sunday (src/weekSets.js), not merely because today's session
  // has not happened yet; without the planned week, the old count stands
  const shortOnPlan = week ? new Set(week.cta?.muscles || []) : null;
  const under = (o?.volume || []).filter((v) => v.goalMuscle && v.sets < v.target && (!shortOnPlan || shortOnPlan.has(v.muscle)));
  // sets ticked in the session he is in right now, already folded into the totals
  // (SETS: each counted once under its own muscle, never its ½ credit elsewhere)
  const liveNow = (o?.volume || []).reduce((n, v) => n + (v.liveDirect ?? v.live ?? 0), 0);
  return (
    <div style={css('display:flex;flex-direction:column;gap:12px;margin-bottom:16px')}>
      {/* hero: ring + facts + today card — widens into one row on desktop */}
      <div style={css('display:flex;gap:14px;flex-wrap:wrap;align-items:stretch')}>
        {o && <div style={css('display:flex;gap:14px;align-items:center;flex:1 1 300px;background:var(--nv-glass);border:1px solid var(--nv-edge);border-radius:18px;padding:14px')}>
          <Ring score={o.readiness?.score} basis={o.readiness?.basis} />
          <div style={css('flex:1;display:flex;flex-direction:column;gap:6px;min-width:0')}>
            <div style={css('display:flex;justify-content:space-between;font-size:13px;color:var(--nv-ink60)')}><span>HRV</span><b style={css('color:var(--nv-ink);font-variant-numeric:tabular-nums')}>{o.recovery?.hrv != null ? `${o.recovery.hrv} ms` : '—'}</b></div>
            <div style={css('display:flex;justify-content:space-between;font-size:13px;color:var(--nv-ink60)')}><span>Sleep</span><b style={css('color:var(--nv-ink);font-variant-numeric:tabular-nums')}>{sleepH != null ? `${sleepH} h` : '—'}</b></div>
            <div style={css('display:flex;justify-content:space-between;font-size:13px;color:var(--nv-ink60)')}><span>Resting HR</span><b style={css('color:var(--nv-ink);font-variant-numeric:tabular-nums')}>{o.recovery?.restingHr ?? '—'}</b></div>
            {o.block && !o.block.ended && (
              <Tag tone="gold" style={{ alignSelf: 'flex-start' }}>
                <Term k={o.block.isDeloadWeek ? 'deload' : o.block.phase}>{`${o.block.phase} · wk ${o.block.week}/${o.block.lengthWeeks}`}</Term>
              </Tag>
            )}
            {o.deload?.advise && <span style={css('font-size:11px;color:var(--nv-warn)')}>{o.deload.reason}</span>}
            {actions?.askTired && (
              <Chip tone="cyan" onClick={actions.askTired} style={{ alignSelf: 'flex-start' }}>Why am I tired?</Chip>
            )}
            {actions?.askPeak && (
              <Chip tone="gold" onClick={actions.askPeak} style={{ alignSelf: 'flex-start' }}>When am I at my best?</Chip>
            )}
            {o.watch?.length > 0 && (
              <div style={css('display:flex;justify-content:space-between;gap:8px;font-size:13px;color:var(--nv-ink60)')}>
                <span>Watch today</span>
                <b style={css('color:var(--nv-ink);font-variant-numeric:tabular-nums;text-align:right;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap')}>
                  {o.watch.map((w) => `${w.type} ${w.minutes}m`).join(' · ')}
                </b>
              </div>
            )}
          </div>
        </div>}

        {resume && (
          <div style={css('flex:1 1 300px;border-radius:18px;padding:16px;position:relative;overflow:hidden;border:1px solid color-mix(in srgb, var(--nv-gold) 45%, transparent);background:linear-gradient(135deg,color-mix(in srgb, var(--nv-gold) 12%, transparent),transparent)')}>
            <Eyebrow tone="gold">Session in progress</Eyebrow>
            <div style={css('font-size:24px;font-weight:600;letter-spacing:.04em;margin-top:2px')}>{isAppleStyle() ? resume.name : resume.name.toUpperCase()}</div>
            <div style={css('color:var(--nv-ink60);font-size:12.5px;margin-top:2px;font-variant-numeric:tabular-nums')}>
              {resume.done} set{resume.done === 1 ? '' : 's'} ticked — pick up where you left off
            </div>
            {/* the card is gold because the session is UNFINISHED; the
                button is the accent because resuming is an action, not a
                state — §2b r8, gold is "not yet decided", not "commit" */}
            <Button onClick={resume.go}
              style={{ marginTop: '12px', boxShadow: '0 0 26px -8px color-mix(in srgb, var(--nv-acc) 70%, transparent)' }}
            >▶ Resume</Button>
          </div>
        )}
        {/* MAKE-UP DAY — his own plan for today beats the weekday template.
            Before this, a day he had moved forward to FINISH still offered a
            full standard session (his report, 8 Sep 2026). */}
        {panels.makeup && (
          <div style={css('flex:1 1 300px;border-radius:18px;padding:16px;position:relative;overflow:hidden;border:1px solid color-mix(in srgb, var(--nv-gold) 45%, transparent);background:color-mix(in srgb, var(--nv-gold) 06%, transparent)')}>
            <Eyebrow tone="gold">Today is a make-up</Eyebrow>
            <div style={css('font-size:22px;font-weight:600;letter-spacing:.03em;margin-top:2px')}>Finish {o.makeup.sourceRoutineName}</div>
            <div style={css('color:var(--nv-ink60);font-size:12.5px;margin-top:3px;line-height:1.5')}>
              {o.makeup.exercises.length} left{o.makeup.sourceDate ? ` from ${o.makeup.sourceDate}` : ''} — {o.makeup.exercises.map((e) => e.name).join(', ')}
            </div>
            {actions?.beginMakeup && (
              <Button onClick={actions.beginMakeup}
                style={{ marginTop: '12px' }}
              >▶ Finish the session</Button>
            )}
            {actions?.clearMakeup && (
              <div style={{ marginTop: '10px' }}>
                {/* the scheduled session is shown alongside now, so this no
                    longer "reveals" it — it just says today is a normal day */}
                <TextAction compact tone="faint" onClick={actions.clearMakeup}>Not a make-up after all</TextAction>
              </div>
            )}
          </div>
        )}
        {panels.madeUp && (
          <div className="nv-deck-rise" style={css('flex:1 1 300px;border-radius:18px;padding:16px;position:relative;overflow:hidden;border:1px solid color-mix(in srgb, var(--nv-good) 40%, transparent);background:color-mix(in srgb, var(--nv-good) 06%, transparent)')}>
            {/* 3 Oct: the whole day, not the first make-up — the same card
                the Gym tab draws (src/doneToday.js) */}
            <Eyebrow tone="good">{done?.lines ? '✓ Done today' : '✓ Make-up done'}</Eyebrow>
            <div style={css('font-size:22px;font-weight:600;letter-spacing:.03em;margin-top:2px')}>{done ? done.title : `Made up ${o.doneToday.madeUp[0].routineName}`}</div>
            <div style={css('color:var(--nv-ink60);font-size:12.5px;margin-top:3px;line-height:1.5;font-variant-numeric:tabular-nums')}>
              {done ? done.meta : `${o.doneToday.madeUp[0].exerciseCount} exercises · ${o.doneToday.madeUp[0].setCount} sets, filed today`}
            </div>
            {done?.lines && (
              <div style={css('margin-top:8px;display:flex;flex-direction:column')}>
                {done.lines.map((l, i) => (
                  <div key={l.key} style={css(`display:flex;gap:8px;align-items:baseline;padding:6px 0${i === 0 ? '' : ';border-top:1px solid color-mix(in srgb, var(--nv-ink) 08%, transparent)'}`)}>
                    <span aria-hidden="true" style={css('flex:none;color:var(--nv-good);font-weight:700')}>✓</span>
                    <span style={css('min-width:0;flex:1;font-weight:600;overflow-wrap:anywhere')}>{l.title}</span>
                    <span title={l.leftOffWhy || undefined} style={css('flex:none;color:var(--nv-ink60);font-size:12px;font-variant-numeric:tabular-nums;text-align:right')}>{l.meta}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        {/* the scheduled routine already among today's sessions is listed
            above as done; offering to begin it again is the template
            talking over the record (3 Oct) */}
        {(panels.scheduled || panels.rest) && !(panels.madeUp && o.doneToday?.scheduledDone) && (
          <div style={css('flex:1 1 300px;border-radius:18px;padding:16px;position:relative;overflow:hidden;border:1px solid color-mix(in srgb, var(--nv-cy) 35%, transparent);background:linear-gradient(135deg,color-mix(in srgb, var(--nv-cy) 10%, transparent),color-mix(in srgb, var(--nv-vi) 06%, transparent))')}>
            {/* 9 Sep: when a make-up is also up, this one names itself as
                the extra — two cards saying "today" is one thing said twice */}
            <Eyebrow tone="cyan">{panels.alsoScheduled ? 'Also scheduled today' : o.today ? "On today's card" : 'Today'}</Eyebrow>
            <div style={css('font-size:24px;font-weight:600;letter-spacing:.04em;margin-top:2px')}>{o.today ? (isAppleStyle() ? o.today.name : o.today.name.toUpperCase()) : (isAppleStyle() ? 'Rest day' : 'REST DAY')}</div>
            {o.today && (
              <div style={css('color:var(--nv-ink60);font-size:12.5px;margin-top:2px;font-variant-numeric:tabular-nums')}>
                {o.today.exerciseCount} exercises{o.today.lastVolume ? ` · last time ${o.today.lastVolume.toLocaleString()} kg` : ''}
              </div>
            )}
            {o.today && actions?.begin && (
              <Button onClick={actions.begin}
                style={{ marginTop: '12px', boxShadow: '0 0 22px -6px color-mix(in srgb, var(--nv-acc) 70%, transparent)' }}
              >▶ Begin session</Button>
            )}
          </div>
        )}
      </div>

      {/* focus for today — only when something meaningful exists */}
      {o?.focus && (
        <div style={css('border-radius:16px;padding:13px 14px;border:1px solid color-mix(in srgb, var(--nv-gold) 40%, transparent);background:linear-gradient(135deg,color-mix(in srgb, var(--nv-gold) 10%, transparent),color-mix(in srgb, var(--nv-gold) 2%, transparent))')}>
          <Eyebrow as="span" tone="gold">◈ Focus for today</Eyebrow>
          {/* THE THING HE EARNED, AS A FIGURE. This was a five-line paragraph
              in a gold-bordered box with "+1 rep" somewhere in the middle of
              it (review finding 12). On a day that earned something, the
              number leads and the evidence sits under it demoted; on a
              recovery or rest day there is no number, and the advice is the
              whole card, which is honest. */}
          {o.focus.verdict ? (
            <div style={css('margin-top:7px')}>
              <div style={css('font-size:13px;font-weight:600;color:var(--nv-ink);line-height:1.3')}>{o.focus.verdict.lift}</div>
              <div style={css('display:flex;align-items:baseline;gap:7px;margin-top:3px')}>
                {o.focus.verdict.delta != null ? (
                  <>
                    <span style={{ font: '400 32px var(--nv-font-serif)', lineHeight: 1, color: 'var(--nv-gold)', fontVariantNumeric: 'tabular-nums' }}>+{o.focus.verdict.delta}</span>
                    <span style={css('font:600 13px var(--nv-font-ui);color:var(--nv-gold)')}>{o.focus.verdict.unit}{o.focus.verdict.delta === 1 ? '' : 's'} earned</span>
                  </>
                ) : (
                  <span style={{ font: '400 22px var(--nv-font-serif)', lineHeight: 1.1, color: 'var(--nv-gold)' }}>has outgrown its prescription</span>
                )}
              </div>
              <div style={css('font-size:12px;color:var(--nv-ink60);margin-top:6px;line-height:1.5')}>{o.focus.verdict.why}</div>
            </div>
          ) : (
            <div style={css('font-size:13.5px;color:var(--nv-ink);margin-top:5px;line-height:1.5')}>{o.focus.text}</div>
          )}
          {o.focus.fix && actions?.applyFocusFix && (
            <div style={css('margin-top:10px')}>
              <Button compact onClick={() => actions.applyFocusFix(o.focus.fix, o.focus.text)}>Make the change</Button>
            </div>
          )}
        </div>
      )}

      {/* MOMENTUM. The third card used to be sliced vertically by the screen
          edge — "Sp…" / "no…" — with no peek treatment and nothing to say
          there was more (review finding 12). Rail fades the side it has more
          on, and the snap means a flick lands on a card rather than halfway
          through one. */}
      {o && (o.momentum?.prs?.length > 0 || o.momentum?.plateau || o.momentum?.streak >= 2) && (
        <Rail style={{ gap: '10px', padding: '2px 2px 6px', scrollSnapType: 'x mandatory', scrollPaddingLeft: '2px', alignItems: 'stretch' }}
          ariaLabel="Recent momentum">
          {o.momentum.prs.map((p) => {
            const hue = p.muscleGroup ? muscleVar(p.muscleGroup) : 'var(--nv-good)';
            return (
              <div key={p.name + p.kind} style={css(fcardBase(`color-mix(in srgb, ${hue} 45%, transparent)`) + `;background:linear-gradient(160deg,color-mix(in srgb, ${hue} 10%, transparent),var(--nv-glass))`)}>
                <Eyebrow style={{ marginBottom: '6px', color: hue }}>◆ PR{p.date ? ` · ${p.date.slice(5)}` : ''}</Eyebrow>
                <div style={css('font-size:14.5px;font-weight:600;line-height:1.25')}>{p.name}</div>
                <div style={css('font-size:10.5px;color:var(--nv-ink40);margin-top:auto;padding-top:6px;font-variant-numeric:tabular-nums')}>
                  {p.kind === 'weight' ? `${p.value}kg × ${p.reps} — heaviest ever` : <span><Term k="e1RM">e1RM</Term> {`${p.value}kg`}</span>}{p.previous ? ` · was ${Math.round(p.previous * 10) / 10}` : ''}
                </div>
              </div>
            );
          })}
          {o.momentum.plateau && (
            <Interactive as="div" onClick={actions?.askPlateau ? () => actions.askPlateau(o.momentum.plateau.name) : undefined}
              base={fcardBase('color-mix(in srgb, var(--nv-warn) 45%, transparent)')} hoverStyle="transform:translateY(-2px);border-color:var(--nv-warn)">
              <Eyebrow tone="warn" style={{ marginBottom: '6px' }}>▲ <Term k="stalled">Stalled</Term> · {o.momentum.plateau.spanDays}d</Eyebrow>
              <div style={css('font-size:14.5px;font-weight:600;line-height:1.25')}>{o.momentum.plateau.name}</div>
              <div style={css('font-size:10.5px;color:var(--nv-ink40);margin-top:auto;padding-top:6px')}>no strength gain — tap for Coach's fix</div>
            </Interactive>
          )}
          {o.momentum.streak >= 2 && (
            <div style={css(fcardBase('var(--nv-edge)'))}>
              <Eyebrow tone="good" style={{ marginBottom: '6px' }}>● Streak</Eyebrow>
              <div style={css('font-size:14.5px;font-weight:600;font-variant-numeric:tabular-nums')}>{o.momentum.streak} sessions</div>
              <div style={css('font-size:10.5px;color:var(--nv-ink40);margin-top:auto;padding-top:6px')}>in a row</div>
            </div>
          )}
        </Rail>
      )}

      {/* THE COACH'S OPEN ASK — a proposed program change, on the screen
          where programs are actually decided. Three ways out: take it,
          argue it with Coach, or leave it (and it will ask again, twice). */}
      {o?.coachAsk && (
        <div className={askLeaving ? `nv-leave-${askLeaving}` : undefined} style={css(`background:color-mix(in srgb, ${o.coachAsk.nudges ? 'var(--nv-warn)' : 'var(--nv-gold)'} 07%, transparent);border:1px solid color-mix(in srgb, ${o.coachAsk.nudges ? 'var(--nv-warn)' : 'var(--nv-gold)'} 40%, transparent);border-radius:16px;padding:14px`)}>
          <Eyebrow tone={o.coachAsk.nudges ? 'warn' : 'gold'}>
            ◆ Coach{o.coachAsk.nudges ? ` · asked ${o.coachAsk.nudges + 1}× · ${o.coachAsk.daysOpen}d open` : ' · a change worth making'}
          </Eyebrow>
          <div style={css('margin-top:7px;font-size:13.5px;line-height:1.5')}>{o.coachAsk.text}</div>
          <div style={css('margin-top:11px;display:flex;gap:8px;flex-wrap:wrap')}>
            {/* A LIGHT TICK AND CROSS, AND TALKING BACK (finding 13, §2b r8):
                the verdict is one mark in its colour, arguing is the cyan
                verb, and the card acts its exit out before the action lands
                (src/inboxLeave.js — the Inbox deck's beat, reused). */}
            {o.coachAsk.applies && actions?.applyCoachAsk && (
              <TextAction compact tone="good" haptic="commit" disabled={!!askLeaving} ariaLabel="Do it"
                onClick={() => leaveThen('approve', () => actions.applyCoachAsk(o.coachAsk.recordId, o.coachAsk.fix, o.coachAsk.text))}>✓ Do it</TextAction>
            )}
            {/* the same Discuss as the deck: Coach opens the conversation
                about THIS card (App.discussCoachSuggestion). It used to send
                the under-target template, so Coach read "My weekly sets for
                About your suggestion: … are under target". */}
            {actions?.discussCoachAsk && (
              <TextAction compact tone="cyan" onClick={() => actions.discussCoachAsk(o.coachAsk.recordId)}>Discuss it</TextAction>
            )}
            {actions?.dismissCoachAsk && (
              <TextAction compact tone="warn" disabled={!!askLeaving} ariaLabel="Not this"
                onClick={() => leaveThen('discard', () => actions.dismissCoachAsk(o.coachAsk.recordId))}>✕ Not this</TextAction>
            )}
          </div>
        </div>
      )}

      {/* weekly volume vs goal-aware targets — Monday to Sunday, and the
          session in progress counts toward it as he ticks */}
      {o?.volume?.length > 0 && (
        <div ref={volumeCard} style={css('background:var(--nv-glass);border:1px solid var(--nv-edge);border-radius:16px;padding:14px')}>
          {/* THE BARS OPEN THE WEEK (25 Sep 2026, his ask): the header and
              bars are one tap target that grows into every planned exercise,
              per muscle, per day (src/WeekSets.jsx). The Coach row below
              stays its own target: nothing tappable nests in another. */}
          <Interactive as="div" onClick={o?.muscleWeek ? () => setWeekOpen(true) : undefined}
            aria-label={o?.muscleWeek ? 'Hard sets this week. Open the weekly muscle sets, exercise by exercise' : undefined}
            base={o?.muscleWeek ? 'cursor:pointer;border-radius:10px' : ''}>
          <div style={css('display:flex;justify-content:space-between;align-items:baseline;gap:8px')}>
            <Eyebrow as="span"><Term k="hard sets">Hard sets this week</Term></Eyebrow>
            <span style={css('display:inline-flex;align-items:baseline;gap:8px;min-width:0')}>
              {liveNow > 0
                ? <Meta tone="gold">◆ {liveNow} live this session</Meta>
                : under.length > 0 && <Meta tone="warn">{week ? 'Short by Sunday ▲' : 'Goal muscles under ▲'}</Meta>}
              {week && <span aria-hidden="true" style={css('align-self:center;font:400 22px/0.6 var(--nv-font-ui);color:var(--nv-ink40)')}>›</span>}
            </span>
          </div>
          </Interactive>
          {/* THE BODY MAP (mockup 137): the figure is its own target, so
              the header above it and the bars below it each open the week */}
          {body && <BodyWeekBlock b={body} onTap={bodyTap.onTap} />}
          <Interactive as="div" onClick={o?.muscleWeek ? () => setWeekOpen(true) : undefined}
            aria-label={o?.muscleWeek ? 'The bars: open the weekly muscle sets, exercise by exercise' : undefined}
            base={o?.muscleWeek ? 'cursor:pointer;border-radius:10px' : ''}>
          {o.volume.slice(0, 6).map((v) => {
            const pct = Math.min(100, Math.round((v.sets / v.target) * 100));
            // solid: sets of lifts filed under this muscle; the lighter part
            // after it: lifts that also train it, each set at ½ (15 Oct)
            const directPct = v.direct == null ? pct : Math.min(pct, Math.round((v.direct / v.target) * 100));
            const low = v.goalMuscle && v.sets < v.target && (!shortOnPlan || shortOnPlan.has(v.muscle));
            // past the top of the growth range (16 Oct, 10 to 20): more sets stop buying growth
            const past = Array.isArray(v.range) && v.sets > v.range[1];
            // the bar wears the muscle's own hue (the figure's, the legend's);
            // a goal muscle carries its name in that hue too, and a short one
            // says so in the number, not by repainting the bar red
            const hue = muscleVar(v.muscle);
            return (
              <div key={v.muscle} style={css('display:flex;align-items:center;gap:8px;margin-top:7px')}>
                <Meta tone={v.goalMuscle ? 'ink' : 'faint'} style={{ width: '76px', flex: 'none', fontWeight: 600, ...(v.goalMuscle ? { color: hue } : {}) }}>{cap(v.muscle)}</Meta>
                <div style={css('flex:1;height:8px;border-radius:4px;background:rgba(130,175,255,.08);overflow:hidden;position:relative')}>
                  <i style={css(`display:block;height:100%;width:${directPct}%;border-radius:4px;background:linear-gradient(90deg,color-mix(in srgb, ${hue} 55%, transparent),${hue});opacity:${low ? .6 : 1}`)} />
                  <AlsoSegment hue={hue} from={directPct} width={pct - directPct} />
                  {/* what he has ticked in THIS session, lit at the head of the
                      bar — the part that is happening right now reads as
                      happening right now */}
                  {v.live > 0 && (
                    <i style={css(`position:absolute;top:0;bottom:0;left:${Math.max(0, pct - Math.min(100, Math.round((v.live / v.target) * 100)))}%;width:${Math.min(100, Math.round((v.live / v.target) * 100))}%;background:var(--nv-gold);box-shadow:0 0 8px color-mix(in srgb, var(--nv-gold) 70%, transparent)`)} />
                  )}
                  <span style={css('position:absolute;top:-2px;bottom:-2px;width:2px;background:rgba(232,236,246,.35);left:100%')} />
                </div>
                <span style={css(`width:44px;text-align:right;font:var(--nv-micro-m);color:${low || past ? 'var(--nv-warn)' : 'var(--nv-ink60)'};font-variant-numeric:tabular-nums`)}
                  title={[v.indirect ? `${formatSets(v.direct)} direct + ${formatSets(v.indirect)} indirect at ½` : null, past ? `past the ${v.range[0]}–${v.range[1]} growth range` : null].filter(Boolean).join('; ') || undefined}>{formatSets(v.sets)}/{v.target}</span>
              </div>
            );
          })}
          <Uncounted u={uncountedView(o.uncounted)} compact />
          {o?.muscleWeek && (
            <Meta as="div" tone="cyan" style={{ marginTop: '9px' }}>Every exercise, day by day</Meta>
          )}
          </Interactive>
          {under.length > 0 && (week?.cta ? actions?.askCoach : actions?.askVolume) && (
            /* 26px tall, and it is the one thing on the card worth tapping
               (measured 23 Sep). A row, not a line of small print. With the
               planned week it names the projection and hands Coach the
               figures; without it, the old count and question stand. */
            <Interactive as="div" onClick={() => (week?.cta ? actions.askCoach(week.cta.question) : actions.askVolume(under.map((u) => u.muscle).join(', ')))}
              base="margin-top:9px;min-height:44px;display:flex;align-items:center;font-size:12.5px;line-height:1.4;color:var(--nv-gold);cursor:pointer" hoverStyle="text-decoration:underline">
              {week?.cta ? week.cta.text : `${under.map((u) => u.muscle).join(' & ')} under target for your goal — ask Coach how to add sets →`}
            </Interactive>
          )}
        </div>
      )}
      {body?.lw && (
        <div ref={bodyTap.lwRef}>
          <LastWorkedCard lw={body.lw} onAsk={body.ask} surface="nv-bw-cu" />
        </div>
      )}
      {body?.sheet && <PartSheet s={body.sheet} planned={body.v.planned} onClose={body.close} onAnswer={body.answer} onUndo={body.undo} onTalk={body.talk} busy={body.busy} surface="nv-pane" />}
      {weekOpen && o?.muscleWeek && (
        <WeekSetsSheet model={o.muscleWeek} originEl={volumeCard.current} onClose={() => setWeekOpen(false)}
          onAskCoach={actions?.askCoach} onReviewRanges={actions?.reviewRanges} />
      )}
    </div>
  );
}
