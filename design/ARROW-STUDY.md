# The Arrow study: what Nova can take from it (12 Dec 2026)

His ask, 12 Dec: "Analyse this account and research the app. What can we take
away from this and improve into Nova that we either don't have all features
that we could build upon further with ideas from this, whether it is
aesthetics or functionality?" Link: instagram.com/arrowfitnessapp.

**Sources, and what each could show.**
- The Instagram account, read logged out in a clean browser. That covered 12
  posts, the 3 "Feature Guide" carousels (Adaptive calories, Form cues, RIR
  tracking), the 10-slide FAQ, and the 12-reel grid. Three reels were
  watched with transcripts: shoulders, upper chest, rounded shoulders.
- The App Store listings, US and AU, and arrowfitnessapp.com.
- User reviews from justuseapp, MWM and Apple.
- Google Play returned an empty page.
- The app itself was not installed. It needs a subscription, so everything
  below comes from its own marketing, store pages and reviews.

---

## 1 · What Arrow is

- **"Arrow: Workout & Macro Tracker"** (App Store id 6451746641, LevelUp App
  Studios LLC).
- **Instagram:** @arrowfitnessapp has 62.3k followers and 258 posts. The bio
  reads "Feel great in your clothes / Get your diet & training plan".
  "1M+ members" is their own claim and is not verified.
- **Price:** a subscription with a 7-day free trial; there is no free version.
- **Ratings:** 4.8 from 9.8k ratings (US) and 4.7 from 1.1k (AU).
- **History:** it started as a social gym log with levels and trophies.
  - Aug 2026: an AI coach and the Arrow Score.
  - Nov 2026: a full calorie and macro tracker, then the new exercise screen
    and cardio-only workouts.
  - Dec 2026: a Train + Eat home-screen widget.
- **Its pitch, from the FAQ:** "Your training, nutrition, recovery, steps and
  weight trend all live in one app, and they all work together to improve
  your plan. Your lifts, goal, and step count shape your calorie targets,
  your weight trend shapes your plan, and your recovery decides when you
  train." That is Nova's pitch for the body half of his life. Arrow is
  worth studying because it draws each of those links on screen.

## 2 · What it does, from its own screens

| Feature | What the screen shows | Source |
|---|---|---|
| Adaptive calories | **"Review updated nutrition plan":** 2,050 cal/day (−150); each macro with its change (Protein 180 g "No change", Fat 65 g −5 g, Carbs 186 g −26 g); one Coach sentence giving the reason; "Accept updated plan" or keep the current one. **Week 1:** seven ticks, "Trend weight 184.2 → 182.7", "Suggested target 2,050". **"Weekly check-ins" chart:** the trend weight line falls through steps of the calorie target, 2,200 → 2,125 → 2,050. | Feature Guide, 3 Dec |
| Trend weight | "Smooths out water and salt swings." "Trend weight 182.7 · This week −0.6 · Planned −1.0". | FAQ |
| Form cues | **Exercise screen:** a demo video of a white figure with callouts ("Set the bench to about 30 degrees", "30° incline"). **Cues on the scrubber:** three numbered markers sit on the video's progress bar, and the cue lights up when the demo reaches it. **Key cues:** 1 to 3. **Common mistakes:** each shown red, each with a green Fix ("Bench set too steep" → "Lower it to about 30 degrees so your chest does the work"). **Badge:** a laurel, "Gold · One of the best exercises for upper chest". | Feature Guide, 11 Dec |
| RIR tracking | **Keypad:** the in-session keypad has an RIR key. Tap it, pick 0, 1, 2, 3 or 4+ (one hue, brightest at 0 "Nothing left", dimmest at 4+ "Plenty left"), and it saves to the set; tap again to clear. **On each set:** a small RIR figure on every set row. **Same weight, two days:** "Monday 135 × 8, Easy, RIR 3" beside "Thursday 135 × 8, A grind, RIR 0". The Coach uses it to pick the next weight. | Feature Guide, 2 Dec |
| Load in the session | "After each set, it asks how many reps you had left. Had reps to spare? The weight goes up for your next set, in real time." **Next session:** "Push day Friday. You topped out at 150 × 12 on incline bench, so Friday targets 155." | FAQ |
| Recovery | **Rest-day card:** front and back figures coloured by readiness (green, yellow, orange). "Recovery 82/100", "Next up · Friday · Pull A". **The reason:** "You trained 4 of the last 5 days. Chest and lats need about 24 more hours before they're ready to load again." | FAQ |
| Food | **Logging:** photo, barcode, voice or text, with 2.3M foods (fatsecret), saved meals and copy-a-day. **Meal score:** a gauge arc, "86 · Scored against today's leg session". **Coach line:** "Perfect protein hit after your leg PRs. 32 g more tonight closes out today's target." **Heads up:** it flags a scanned meal before logging if it doesn't fit the goal. | FAQ, store |
| Arrow Coach | **What it reads:** nutrition, steps, weight trend and training together. **Format:** "a summary card, not a chat", one recommendation a week, and "every note ends with what to do next". **Weekly recap:** finds cross-domain patterns ("your strength dropping alongside your protein intake"). **After a bad weekend:** tells you whether the scale jump is likely water. | FAQ, website |
| Arrow Score | **Rings:** a 78 ring with "+4 this week", and three sub-rings: Strength 84, Nutrition 72, Consistency 76. **Reasons:** "A new PR earned you +4", "hit protein 5 of 7 days". **Percentile:** "Top 12% of users". | FAQ |
| The rest | **Session tools:** Live Activity and Dynamic Island, a rest timer that starts on the tick, an AI planner built from a questionnaire. **Home screen:** widgets. **Social:** friends' workouts, workout cards for Instagram Stories, optional levels, streaks and trophies. | Store |

The reels are a separate genre. A translucent "X-ray" figure performs the
movement with the worked part lit, and a dashed path traces the motion. A
small TOP VIEW or SIDE VIEW inset shows the joint action. A row of chips
ticks as each requirement is met: "FRONT ✓ SIDE ✓ REAR ✓" for the three
shoulder heads, each in its own colour, and "1 ACROSS ✓ 2 UP ✓" for the
upper chest.
**"Your shoulders need 3 exercises. Most people only do 1."** (15k views,
the account's most watched.)

**What users say.**
- Liked: the levels and trophies, and the muscle diagram ("one of the
  standout features").
- Disliked: paywalls on basics, logging bugs, and since the AI coach
  arrived, "now its just ai slop and clutter everywhere … Finish a set? Let
  ai comment on it" (MWM, 5 Nov 2026, v4.0.6).

## 3 · Where Nova stands, surveyed in code on 12 Dec

Nova already has more of this than Arrow does:

| Arrow has | Nova | Where |
|---|---|---|
| Per-set effort | **Has, twice.** RPE and RIR steppers on every set row. | `src/screens/SessionSummary.jsx:615-626`, `src/vals/valsSessionSummary.js:385-386` |
| Next weight | **Between sessions only.** Two sessions topped out at the high end of the range give +2.5 kg. Effort-gated, with his own holds and tunes, and nothing written without him. Nothing changes within a session. | `server/lib/coach.js:97`, `server/lib/sessionPrefill.js`, `server/lib/progressionTunes.js` |
| Rest timer, Live Activity, widgets | **Has**, and more widgets than Arrow. | `valsSessionSummary.js:146,318,457`, `ios/App/NovaLiveActivity/` |
| Exercise screen with cues | **Has.** A card with a muscle diagram, a 3D figure that performs the lift (`poseAt`, tiring over reps), a "Cues:" line (seeded for about 135 lifts; his own cues win) and a video link. **Missing:** a "common mistakes" field (one seed string), cues tied to the movement, and a link to the form check's rubric. | `src/ExerciseSheet.jsx`, `server/lib/data/exerciseCues.js`, `src/Body3D.jsx`, `src/exerciseMotion.js` |
| Form check | **Has, and Arrow doesn't.** He films a set, it is judged against a per-lift rubric, and the result comes as a proposal he approves. | `server/lib/formCheck.js` |
| Weekly calorie check-in | **The engine has, the page doesn't.** It runs Monday 07:00 over 28 days and needs 4 weigh-ins and 10 logged days. The slope × 7,700 gives the burn, the calibration moves at most 150 kcal a week, and it can refuse with 'not-enough' or 'implausible'. It files ONE Inbox card he approves, with Undo. Otherwise it appears only as a Settings line. Ark study A2 asked for the page on 13 Nov and it is still not built. | `server/lib/fuelReview.js`, `src/NumbersEditor.jsx:164-185` |
| Trend weight | **Not smoothed.** "Trend" is the latest weigh-in minus the first in a 14-day window. A real slope exists only inside the review. | `server/lib/healthData.js:374-400` |
| Water vs fat | **Only as a refusal** inside the weekly review. Nothing tells him why the scale jumped. | `fuelReview.js` |
| Muscle map, recovery | **Weekly sets per muscle as bars** (WeekSetsSheet) and a whole-body readiness from HRV and resting heart rate. **Missing:** per-muscle time since trained, and any body figure on Train. The OxeAI plan's front/back map (F) is unbuilt. | `server/lib/muscleWeek.js`, `src/WeekSets.jsx`, `coachCadence.js:85` |
| Food inputs | **Has** photo, barcode, typed, dictated and "Log again". No whole-day copy (his rotation covers repeats). | `server/routes/foodLog.js`, `src/BarcodeScanner.jsx` |
| Feature guides | **One only:** "How the Leader works" on first open. | `src/leader/LeaderScreen.jsx:77-95` |
| Score, XP, levels | **Streaks yes, no composite score. Levels and XP: refused by him on 7 Dec.** | `server/lib/streaks.js`, `design/LOYA-OS-PLAN.md:483` |
| Share card, social | **None.** | |

### A finding from his own log

Since 1 Sep he has logged 76 sessions and 932 sets. 906 carry an RPE and 901
an RIR, so he answers the effort question twice on nearly every set. On a
stepper that starts empty, that is about five taps per set. The two answers
disagree:
- On the standard scale (RPE = 10 − reps left), **81% of the 901 pairs are a
  full point or more apart**.
- The commonest pairs are RPE 9 with 0 left (247 sets) and RPE 8.5 with 0
  left (159). Taken literally, each means "nothing left, but not a maximum
  effort".
- Progression reads only the RPE (`coach.js:137-141`; `rir` does not appear
  in `coach.js`). Every one of the 901 RIR answers is stored and never used.

## 4 · What to take, ranked by value to him

Every visible item is mockup first and built identical to the approved
mockup. Each one ships in both Home idioms, survives 375 px, honours reduced
motion, and is proven on his real data in WebKit.

### 1. One effort question, one tap (S, after his answer)

**What Arrow does:** a row of chips on its keypad, 0 / 1 / 2 / 3 / 4+, in one
hue that dims as the number grows. One tap saves; a second tap clears.

**Nova:** two steppers on every row, answers that disagree, and one of them
unread.

**Proposal:**
- Ask him what he means by each.
- If it is one question, keep one, shown as a chip row fitted to his range:
  0, ½, 1, 2, 3+ (his RIR answers sit at 0 for 57% of sets and ½ for 31%).
  Progression reads the one he keeps.
- If he means two different things, label the row with his own words for
  each and keep both.
- Measure taps per set before and after.

### 2. The weight trend, the weekly check-in and "that jump is water" (S + M)

The weekly engine is done and invisible, and its numbers are already
stored. Arrow shows how to draw them.

- **The trend line (S).** Weigh-in dots and a smoothed trend (7-day mean
  across his irregular weigh-ins). His planned pace shown as a band, and the
  week in words (example wording, not his numbers): "this week −0.4 kg, plan
  −0.5".
- **The check-in page (M), Ark A2 drawn the Arrow way.**
  - The target drawn as steps under the trend line; `targetHistory` already
    holds those steps.
  - The new number with each macro's change written under it.
  - One sentence of reason, made from the engine's own fields.
  - His tick or cross on the same card, with Undo.
  - The 'not-enough' and 'implausible' refusals shown in plain words rather
    than silence.
- **"That jump is water" (S), code only.**
  - When a weigh-in rises by 1 kg or more within three days, take the
    logged surplus over those days and divide by 7,700 kcal per kg (the
    constant `fuelReview.js` already uses).
  - Say it with the numbers (example wording): "Up 1.3 kg since Friday. Your
    log shows about 900 kcal over your burn, about 0.1 kg of fat. The rest is
    water and food in transit, and should come back off within a few days."
  - If days are unlogged, it says so and calls the figure a floor.
  - It sits under the weight in the feed, never as a banner.

### 3. Feature guides for what shipped and he has not seen (S to M)

**What Arrow does:** each feature gets a "Feature Guide". The headline says
what it does, then one idea per card, each lifting the real element out of
the screen with a lit edge.

**Why Nova needs it:** its most repeated failure is a feature that is
pushed, served and never seen on his phone. Session after session closes on
"unseen on his phone".

**Proposal:**
- The first time he lands where a newly shipped feature lives, one card in
  the feed (content, not a banner) shows it on his own data, in two to four
  steps.
- "Got it" retires it.
- The release writes the guide, not a model.
- The Leader's guide (`guideSeen`) is the pattern to generalise.

### 4. The muscle map, with recovery and parts covered (M to L)

This is the OxeAI plan's unbuilt F with two layers from Arrow.

- **The map:** a front and back figure on Train. Each muscle in its own hue
  (`muscleHue.js`), filled by this week's hard sets against his range
  (`muscleWeek.js` already counts them).
- **Recovery, as a fact:**
  - Hours since each muscle last did hard work, from his sets (example
    wording: "chest, 26 h ago, 8 hard sets").
  - "Needs about 24 more hours" is a model claim. It appears only labelled
    as an estimate with its basis, or not at all.
  - His HRV and resting-heart-rate readiness stays the whole-body signal.
- **Parts covered, the reel idea on his own week:**
  - A muscle's sheet shows a chip per part that ticks from his logged sets,
    and the figure lights each part in its hue.
  - The library already splits the shoulder into front, side and rear
    (reverse pec deck = rear, cable lateral raise = side, single-arm press =
    front), so the shoulder works today. His Push routine covers all three.
  - Chest (upper and mid), triceps (long head) and hamstrings (hip and knee)
    are one entry each today. Adding parts goes through his muscle-accuracy
    rule (15 Oct: nothing counts until he approves it).
  - With parts added, the check could also ask whether the hamstrings get a
    hip movement as well as curls. His Legs routines have lying and seated
    curls and a hip thrust (hamstrings secondary) and no hinge. Whether that
    matters is Coach's call, not this check's.

### 5. The exercise page: cues on the movement, mistakes with their fix (M)

**What Arrow does:** numbered cues sit on the demo's timeline and light up
as the demo reaches them. Each common mistake comes with its fix, the pair
joined by a dotted line.

**What Nova already has:**
- A figure that performs the lift.
- Researched cues, for example incline bench: "Set the bench at about 30
  degrees · Shoulder blades pinned back and down · Lower to the upper chest
  · Press straight up without shrugging". That is the same first cue as
  Arrow's.
- Variations, each with a how and a why.

**Proposal:**
- Split the cues into numbered steps tied to the figure's phases (set-up,
  lowering, bottom, press). `exerciseMotion.js` already moves through them.
- Light each step as the figure reaches it.
- Add "Common mistakes", each with its fix, sourced per lift by the
  existing research lane (dated, model named, checked like the `research`
  block).
- Let the form check judge his film by the same numbered cues, so the cue
  he reads is the cue he is marked on.
- In the live session, show the first cue of the current lift on its row.
- **Skip Arrow's "Gold" badge** unless the Study lane can cite the paper
  behind it on the badge.

**Drawn 13 Dec as mockup 139** (`design/mockups/139-the-exercise-page.html`,
private artifact https://claude.ai/artifact/XXzzmmFP9nJmSXyJ2zA3Uj), not yet
his call. What drawing it established, on a copy of his data:
- The live-row cue is **already built** (the Form line, `CueLine` in
  `SessionSummary.jsx`, since 16 Oct). That bullet is done.
- All 44 lifts in his 16 routines have four research cues. After the 13 Dec
  motion fix, 38 have a moving figure; 6 stand still (adductor machine,
  three stretches, cat-cow, reverse tabletop) and would show the steps unlit.
- The cues do not always split into phases: some hold all the way through
  ("Keep ribs down"). So each cue needs a stored phase (set-up, lowering,
  press, throughout), written with the cue and checked by code. A word rule
  fails on his own cues: "pinned back and down" reads as lowering.
- The mistakes in the mockup come from the form check's own family list
  (`RUBRICS` in `server/lib/formCheck.js`), not a new research run, so the
  page and the form check share one list. That is a change from the
  proposal above, and it is part of what he approves.
- One wording to settle before a build: the bench list's fault "straight up
  and forward" sits beside his incline cue "Press straight up". The mockup
  words it "drifts forward"; Coach should confirm the J for incline.
- He has never sent film, so no form-check verdict is drawn.

### 6. Next session's numbers, shown ahead (S)

**What Arrow does:** "Push day Friday. You topped out at 150 × 12, so
Friday targets 155."

**Nova:** `computeProgressions` already makes this exact judgement, with the
reason, and shows it as a chip only once he is in the session.

**Proposal:** put it on the next session's card on Train ahead of the day,
in the form (example wording): "Incline bench 65 → 67.5 kg · you topped out
twice".

**Measured on his week, 13 Dec (before any mockup), on a copy of his data:**
the four routines in his week (Push A Mon and Tue, Pull A Thu, Push B Fri,
Pull B Sat and Sun) hold 32 lifts, every one prescribed 2 × 6–12. The rule
moves load after 12 on every working set twice running; his last sets sit at
7 to 11 (incline bench 65 × 9, 9; seated row 59 × 11, 10; lateral raise
12.5 × 12, 11). So **0 of the 32 move now, and 0 would move even if he
repeated his last session set for set** (the real rule run on a copy of that
session dated tomorrow). The one lift due a step, adductor machine +2.5 kg,
is in Legs A, which has not been in his week since 29 Nov. The card as
proposed would say "nothing moves" every day of this week, so it is not drawn.
What his week could honestly show instead is the gap, from the same rule:
"Incline bench 65 kg: 9 and 9 on Friday. 12 on both, twice, moves it to 67.5."
The closest two are dumbbell lateral raise (12.5 kg × 12, 11) and spider
curl (40 kg × 12, 11): one more rep on the second set, twice running. That is
a rep target per lift, a coaching choice, so it waits on his word. A
second question sits under it for Coach, not for this card: whether 12 on
every set is the right point to add load on a 6–12 range he trains at effort
8.5 to 9 with half a rep or none left. Measured with
`scripts/progression-reach.mjs` (read-only, scratch copy only).

### 7. A rule for the Coach's notes (no build)

Arrow's best line is that every Coach note "ends with what to do next". Its
one user complaint about the AI is a comment on every set. Hold Nova's
proactive Coach notes to both:
- one action he can tick, at the end;
- no model comment on routine events.

### The look worth taking

1. **The X-ray figure.** A translucent body with the worked part glowing in
   its own hue, a dashed path for the motion, and a small top or side inset
   for the joint action. This is a material for Body3D's muscle views, and
   it suits Nova's dark ground and per-muscle hues.
2. **Chips that fill as requirements are met** ("FRONT ✓ SIDE ✓ REAR ✓"),
   each filling with its part's colour. Progress as a checklist, for item 4.
3. **Mistake → Fix joined by a dotted line.** The connectedness law, used to
   teach. For item 5.
4. **One hue at five strengths for a scale.** The effort chips encode the
   scale itself. For item 1.
5. **The step chart under the trend line.** It shows the plan moved because
   the body moved. For item 2.
6. **The change written under each number** ("−26 g"). For item 2.
7. **The two-tone headline.** The claim in full white and its continuation
   in grey ("Arrow checks your weight trend | after your first week"). For
   feature guides only; Nova's serif news line stays for the feed.
8. **The lifted element with a lit edge.** OxeAI J2's lift-out, shown
   working as a teaching device. For item 3.

## 5 · Do not take

- **Levels, XP and trophies.** His no, 7 Dec.
- **The Arrow Score's single number and "Top 12% of users".** There are no
  other users, and his rule is no unexplained scores. The explained version
  (boosts and drags) is OxeAI B, still waiting on his number-or-reasons
  call.
- **Changing the next set's weight mid-session.** Arrow's headline feature,
  but his reps left were 2 or more on 20 of 901 sets (2.2%), so for how he
  trains it would almost never fire.
- **Recovery hours stated as fact.**
- **An AI comment on every set.**
- **A plan from a questionnaire.** His Coach builds from his history.
- **Social:** the feed, friends, and Story share cards (Ark: nobody to send
  to).
- **The look:** black with one neon green (Nova has its own palette, and
  neon is on the global AI-default list), photos of models behind the
  screens (he scrapped photo backgrounds on 13 Oct), the fake iOS
  notification inside their reels, and the "1 month / 1 year / 3 years"
  physique images.

## 6 · Suggested order

1. Item 1 once he answers the effort question. It is small and he logs
   sets every training day.
2. Item 2 as one mockup: trend line, check-in page, water line.
3. Item 3, so items 2 and 4 are actually seen when they ship.
4. Item 4, then item 5, each mockup first.
5. Item 6 alongside whichever Train mockup comes first.
