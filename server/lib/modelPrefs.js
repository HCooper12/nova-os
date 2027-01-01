import { readFileSync, statSync, existsSync } from 'node:fs';
import { mkdir, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolvedModels, lastCheckedAt, modelLabel, newestSeen } from './modelWatch.js';
import { spendSummary } from './modelSpend.js';
import { effortFlag } from './spawnBoundary.js';
import {
  localModelStatus, localModelConfigured, defaultModel as localDefaultModel, localModelLabel,
  localBackend, cachedLocalModels, listLocalModels, setPreferredModel, looksLikeModelId, modelFitsBackend,
  APPLE_MODEL_ID, appleConfigured, appleAvailable, refreshApple,
} from './localModel.js';

// ---------------------------------------------------------------------------
// THE MODEL BOARD — one place that names every lane in Nova that spawns the
// Claude CLI, which model it runs on, and whether it runs at all.
//
// Why this exists: on 21 Aug the Coach silently inherited the ACCOUNT's
// ambient default (`claude-fable-5[1m]` in ~/.claude/settings.json) and ate
// Hayden's usage mid-conversation. The fix that day pinned ten lanes by hand,
// and the pins then lived scattered across ~30 files as bare string literals —
// which is exactly how the next lane gets missed. (Eight still were: the
// session debrief, quick session, the Breaker, the weekly debrief, the Studio
// outline, the recipe tweak, the study lane and the statement scan all still
// had no --model when this file was written.)
//
// So: the registry below is the single source of truth. Every spawn site asks
// it for its model, and a lane with no entry here cannot exist. The same
// registry backs the Settings screen, so choosing a model is a tap rather
// than a code change — and turning a lane OFF is a real, honest stop, never a
// silent no-op.
// ---------------------------------------------------------------------------

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataRoot = () => process.env.NOVA_DATA_DIR || path.join(__dirname, '..', 'data');
const PREFS_PATH = () => path.join(dataRoot(), 'model-prefs.json');

// The models the CLI will actually accept. The plain aliases track the newest
// release in their family automatically (`claude --help`: "Provide an alias
// for the latest model … or a model's full name"); the pinned ids below them
// are for when he wants a version that CANNOT move under him. Both forms are
// passed straight through to --model.
//
// Labels and pinned ids used to be hand-written here — 'Opus 5' sat on
// screen for weeks after Opus 5.5 shipped, and the pinned option was
// literally the wrong CLI arg. They now come from modelWatch.js, which asks
// the CLI itself what each alias currently means and remembers the answer.
// This ONLY changes what Hayden sees; a lane set to the alias 'opus' always
// ran the newest Opus regardless — the CLI resolves aliases on its own.

const ALIAS_DEFS = [
  { value: 'opus', family: 'opus', hint: 'deepest reasoning — alias, always the newest Opus' },
  { value: 'sonnet', family: 'sonnet', hint: 'the balanced workhorse — alias, always the newest Sonnet' },
  { value: 'haiku', family: 'haiku', hint: 'fastest and cheapest — alias, always the newest Haiku' },
  { value: 'fable', family: 'fable', hint: 'alias, always the newest Fable' },
];

// Pinned ids this board has ever offered, kept valid forever so a saved
// choice never silently falls back — but excluded from what's OFFERED once
// they stop being the newest in their family (they show as `outdated`).
const LEGACY_PINNED = [
  { value: 'claude-opus-5', family: 'opus' },
  { value: 'claude-sonnet-5', family: 'sonnet' },
  { value: 'claude-haiku-4-5-20251001', family: 'haiku' },
  { value: 'claude-fable-5', family: 'fable' },
];

// Built fresh from modelWatch's resolved models: aliases first (label =
// today's actual model in that family), then one pinned choice per family
// at the current newest id, then any legacy pinned id that isn't already
// covered — offered only while it still matches nothing above, i.e. only
// while it's genuinely stale.
export function buildModelChoices() {
  const resolved = resolvedModels();
  const choices = [];
  for (const a of ALIAS_DEFS) {
    const r = resolved[a.family];
    choices.push({ value: a.value, label: r.label, family: a.family, alias: true, hint: a.hint });
  }
  for (const a of ALIAS_DEFS) {
    const r = resolved[a.family];
    choices.push({ value: r.id, label: `${r.label} · pinned`, family: a.family, hint: 'this exact version, never moves' });
  }
  const offered = new Set(choices.map((c) => c.value));
  for (const legacy of LEGACY_PINNED) {
    if (offered.has(legacy.value)) continue; // already the current newest pin
    choices.push({
      value: legacy.value,
      label: `${modelLabel(legacy.value)} · pinned`,
      family: legacy.family,
      outdated: true,
      hint: 'an older pinned version — a saved choice keeps working, but this is no longer offered',
    });
  }
  return choices;
}

// A snapshot for readers that want a plain import rather than a function
// call (the Code tab's fallback list, tests). getModelPrefs() below always
// returns a FRESH set — this snapshot is taken once, at import time, from
// whatever modelWatch already knows (the real probe, or NEWEST_KNOWN before
// the first one has ever run).
export const MODEL_CHOICES = buildModelChoices();

// Dynamic on purpose: which ids are acceptable moves — over the app's
// lifetime — grows as new versions are probed, so a Set frozen at import
// time (the 21-Aug-era bug class, one step removed) can't go stale again.
export function isValidModel(value) {
  if (!value || typeof value !== 'string') return false;
  if (ALIAS_DEFS.some((a) => a.value === value)) return true;
  const resolved = resolvedModels();
  if (Object.values(resolved).some((r) => r.id === value)) return true;
  if (LEGACY_PINNED.some((l) => l.value === value)) return true;
  // A pin he chose must survive the NEXT release too. When Opus 5.6 ships,
  // yesterday's newest (claude-opus-5-5) is neither current nor on the legacy
  // list — refusing it here would quietly move a lane labelled "never moves"
  // onto the alias. Any well-formed Claude id stays valid; laneModelOutdated
  // is what says it has been overtaken.
  return PINNED_SHAPE.test(value);
}

const PINNED_SHAPE = /^claude-(?:opus|sonnet|haiku|fable)-\d+(?:-\d+)*$/;

// Is a lane's SAVED model a pinned id that has fallen behind its family's
// current newest? An alias is never outdated (it always tracks); an unset
// lane runs the default alias and is never outdated either.
function laneModelOutdated(saved) {
  if (!saved) return false;
  if (ALIAS_DEFS.some((a) => a.value === saved)) return false;
  const resolved = resolvedModels();
  if (Object.values(resolved).some((r) => r.id === saved)) return false; // the current newest pin
  return PINNED_SHAPE.test(saved); // any other pin has been overtaken
}

export const LANE_GROUPS = [
  { id: 'conversation', label: 'CONVERSATION', hint: 'the surfaces you talk to' },
  { id: 'coach', label: 'COACH & TRAINING', hint: 'the strength coach and everything it writes' },
  { id: 'capture', label: 'CAPTURE & SCAN', hint: 'turning a photo, a paste or a sentence into real data' },
  { id: 'daily', label: 'DAILY & BACKGROUND', hint: 'the scheduled lanes that run without you' },
  { id: 'research', label: 'RESEARCH & MEDIA', hint: 'reading the web and watching video for you' },
  { id: 'build', label: 'BUILD', hint: 'the lanes that write code' },
];

// Each lane: what it is, where it runs, what it costs to run, and — the part
// that keeps a toggle honest — exactly what stops happening when it is off.
// `def` preserves each lane's behaviour as it shipped, except for the eight
// that were never pinned at all; those are named here for the first time.
// Every lane below carries a `defEffort` (except the deterministic ones, which
// spawn nothing): the ambient `effortLevel: xhigh` must never reach a spawn.
// `local: true` marks a lane whose only model call is pure text through
// lib/textLane.js (or Ask Nova through lib/askDispatch.js, or the Coach's
// answers through lib/coachTurn.js, 27 Oct), so it may run on
// the model on this Mac; it does by default since 27 Oct (localFirst). The
// audit that day (every runTextLane / runLocalLane / startAsk caller under
// lib/ and routes/) found no lane missing the mark. `think: true` would let
// a local lane reason before answering (laneThinks); none is marked yet.
export const LANES = [
  // ---- conversation -------------------------------------------------------
  {
    // local: the model on this Mac answers with code-run vault lookups
    // (lib/localAsk.js), and stands in when Claude fails (lib/askDispatch.js)
    id: 'ask-nova', label: 'Ask Nova', group: 'conversation', local: true, def: 'haiku', defEffort: 'low',
    hint: 'the voice screen’s brain — read-only over the vault, streams as it speaks',
    off: 'The voice screen and the Siri shortcut stop answering and say so; everything deterministic (the panels on screen, the brief’s numbers) still works.',
  },
  {
    // PROJECTS (29 Oct 2026, PROJECTS-PLAN §1): the short questions in turns
    // that end in one BRIEF line, which code validates and files as a card.
    // No vault tools: what the project may read is handed in, never found.
    id: 'project-intake', label: 'Project intake', group: 'conversation', def: 'sonnet', defEffort: 'high',
    hint: 'asks the few questions a new project needs, then writes the brief you approve in the Inbox',
    off: 'Starting a project by talking to Nova is refused with a plain message; nothing is created.',
  },
  {
    id: 'greeting', label: 'Doorman greeting', group: 'conversation', local: true, def: 'haiku', defEffort: 'low',
    hint: 'the unscripted hello when you arrive — composition only, no vault reads',
    off: 'Nova opens without a spoken greeting. Nothing is faked in its place.',
  },
  {
    // 1 Jan 2027: his ask, "a very cheap model that won't really waste any
    // usage". One sentence, checked by code before it goes (lib/doneLine.js).
    id: 'done-line', label: 'Finished-work notice', group: 'conversation', local: true, def: 'haiku', defEffort: 'low',
    hint: 'the one sentence that tells you a job you asked for is finished',
    off: 'The notice still arrives, in a plain code-written sentence.',
  },
  {
    // one id from a list code built, and code checks the id (lib/nutritionFacts.js)
    id: 'food-pick', label: 'Food database match', group: 'conversation', def: 'haiku', defEffort: 'low',
    hint: 'picks the right USDA entry for a food you logged; the numbers are always USDA\'s',
    off: 'Foods with no exact name match stay marked estimated.',
  },
  {
    id: 'calendar-command', label: 'Calendar in plain words', group: 'conversation', local: true,
    def: process.env.NOVA_CALENDAR_MODEL || 'haiku', defEffort: 'low',
    hint: 'reads “move gym to 6pm tomorrow” into a typed calendar change',
    off: 'Calendar commands are refused with a plain message — nothing is guessed at your diary.',
  },

  {
    // local: pure text in, JSON out; code checks and files every fact (lib/profileTalk.js)
    id: 'profile-talk', label: 'About you conversation', group: 'conversation', local: true, def: 'sonnet', defEffort: 'low',
    hint: 'a back-and-forth where Nova learns about you, one question at a time, and keeps what you say on your profile page',
    off: 'The About-you conversation says it is off; your profile page can still be edited by hand.',
  },

  // ---- coach --------------------------------------------------------------
  {
    // local: answers only, on this Mac (lib/localCoach.js); a change to his
    // program, a consult and any turn this Mac cannot answer go to Claude
    // (lib/coachTurn.js). His call, 27 Oct 2026. `standIn: false`: when
    // Claude's Coach fails, this Mac does not stand in (that rail is Ask
    // Nova's and the text lanes'), so the board's fallback list leaves it out.
    // LOCAL BY DEFAULT SINCE 2 NOV 2026, behind the code hand-ups. The 27 Oct
    // bench had the 4B confidently wrong and never handing itself up, so the
    // lane sat on Claude. lib/coachRoute.js now sends form cues, reviews,
    // named experts, pain, why/comparison, open advice and exercise choices
    // to Claude before the model runs; the 1 Nov rerun left 4 of his 17 real
    // questions on this Mac, all four grounded, 13 to Claude by code in 0.5 s.
    // So the Mac answers the lookups it can and nothing it cannot. One setting
    // (his pick or local-first off) puts it back on Claude.
    id: 'coach', label: 'Ask Coach', group: 'coach', local: true, standIn: false, def: 'opus', defEffort: 'medium',
    hint: 'the Train screen’s chat — reasoning-heavy, and the lane that proposes program changes',
    off: 'Coach chat is refused with a plain message. Your program, history and analytics are untouched.',
  },
  {
    id: 'quick-session', label: 'Quick Session designer', group: 'coach', def: 'sonnet', defEffort: 'low',
    hint: 'designs a one-off, time-boxed workout for a day outside the program',
    off: 'The Quick Session button reports it is off; build the session by hand instead.',
  },
  {
    // local (2 Nov 2026, Phase B): reacts to a fact sheet code computed, no
    // tools; this Mac's words must cite only numbers on the sheet (lib/claudeCode.js readDebrief).
    // On the bench (design/audits/2026-11-02-phase-b-lanes.md) the 4B called
    // HRV "lower than usual" with nothing to compare it to and asked about
    // protein on sheets that never mention food, after the rules said not to.
    // The 9B was acceptable here (same audit, "The 9B"), so since 3 Nov 2026
    // (his call: each lane on the model it was measured to do well with) it
    // runs on this Mac first, on the 9B by default. No stand-in still: a
    // Claude failure is not handed to a model on this Mac.
    id: 'session-debrief', label: 'Post-session debrief', group: 'coach', local: true, localModel: 'qwen3.5:9b', standIn: false, def: 'sonnet', defEffort: 'low',
    hint: 'the words a coach says as the bar goes back in the rack',
    off: 'Sessions log exactly as they do now, just without the spoken reaction.',
  },
  {
    id: 'coach-reflection', label: 'Coach nightly reflection', group: 'coach', def: 'sonnet', defEffort: 'low',
    hint: 'the Coach reviewing its own recent calls overnight',
    off: 'The nightly reflection is skipped. The deterministic program-review detectors keep running.',
  },
  {
    id: 'exercise-research', label: 'Exercise research', group: 'coach', def: 'sonnet', defEffort: 'high',
    hint: 'a new exercise researched and added properly; the library improved weekly',
    off: 'New exercises keep only the name and filing you gave them, and the weekly library pass is skipped.',
  },
  {
    // one phase per cue from a closed list; code checks it (lib/cuePhases.js)
    id: 'cue-phases', label: 'Cue phases', group: 'coach', def: 'haiku', defEffort: 'low',
    hint: 'marks each researched cue set-up, lift, lower or throughout, so the steps light with the figure',
    off: 'The exercise page still numbers every cue; the rep steps just stay unlit.',
  },
  {
    id: 'weekly-debrief', label: 'Weekly training debrief', group: 'coach', def: 'sonnet', defEffort: 'low',
    hint: 'the week held against what you said you were training for',
    off: 'No weekly debrief is drafted into your Inbox.',
  },

  // ---- capture ------------------------------------------------------------
  {
    id: 'inbox-classify', label: 'Capture classifier', group: 'capture', local: true, def: 'haiku', defEffort: 'low',
    hint: 'reads a captured line and decides what kind of thing it is',
    off: 'Captures still land on the rails and stop there, flagged with the reason — switch it back on and RETRY to file them.',
  },
  {
    id: 'scan-food-label', label: 'Food label scan', group: 'capture',
    def: process.env.NOVA_FOOD_SCAN_MODEL || 'haiku', defEffort: 'low',
    hint: 'a photographed nutrition label into macros',
    off: 'Label scanning is refused; barcode lookup and manual entry still work.',
  },
  {
    id: 'scan-food-meal', label: 'Meal photo scan', group: 'capture',
    def: process.env.NOVA_FOOD_SCAN_MEAL_MODEL || 'sonnet', defEffort: 'low',
    hint: 'a photographed plate into an estimated entry — judgment, not OCR',
    off: 'Meal photo scanning is refused; log the meal by hand or from a recipe.',
  },
  {
    id: 'recipe-video', label: 'Recipe from a reel', group: 'capture', def: 'sonnet', defEffort: 'low',
    hint: 'a recipe reel’s caption (and transcript if needed) into recipes for his collection — code decides the macros',
    off: 'Recipe links go to the Watcher for a verdict instead; add the recipe by hand in Fuel.',
  },
  {
    id: 'food-refine', label: 'Meal correction', group: 'capture', def: 'sonnet', defEffort: 'low',
    hint: 'his words about a scanned or described plate (“the rissole was vegetarian”) into a revised plate — code keeps untouched lines and does every sum',
    off: 'An estimate can still be edited by hand before it is logged; corrections in words are refused with a plain message.',
  },
  {
    id: 'eat-out-menu', label: 'Takeaway menu read', group: 'capture', def: 'sonnet', defEffort: 'low',
    hint: 'a chain’s published nutrition PDF into catalogue rows — code rejects any row whose numbers don’t add up',
    off: 'Chains that only publish a PDF stay out of the takeaway catalogue; Open Food Facts brands still refresh.',
  },
  {
    id: 'paper', label: 'Study → program', group: 'coach', def: 'opus', defEffort: 'high',
    hint: 'a paper read into claims, then judged against his real block — a change lands as a Coach proposal',
    off: 'Studies are refused; the Researcher can still read a link into a note.',
  },
  {
    // CHEF, ASKED (22 Dec 2026): the food half of the coaching team, read-only,
    // from the plan he shares with Coach (lib/onePlan.js). Any agent can consult
    // him (lib/consult.js).
    id: 'chef-ask', label: 'Chef · questions', group: 'coach', def: 'sonnet', defEffort: 'low',
    hint: 'answers about food, cooking and shopping from the plan he shares with Coach, read-only',
    off: 'Agents that ask Chef are told he is off and answer without him; the shared plan still reaches Coach.',
  },
  {
    // his ask, 31 Oct 2026: the weekly set ranges must come from research,
    // not the house default. Code decides when it runs; the model decides
    // only the numbers and the reasons; code validates them (coachRanges.js)
    id: 'coach-ranges', label: 'Weekly set ranges from research', group: 'coach', def: 'opus', defEffort: 'high',
    hint: 'his vault research on weekly volume read into one ranges card — every muscle a range, a reason and its sources',
    off: 'No ranges card is raised; the 10–20 default and any ranges already approved stand.',
  },
  {
    id: 'coach-program-check', label: 'Weekly program check', group: 'coach', def: 'opus', defEffort: 'high',
    hint: 'code finds the volume gaps in his plan; Coach proposes the fewest-minutes changes that close them, each a card',
    off: 'No weekly program-change cards; the program review still raises its own findings.',
  },
  {
    id: 'form-check', label: 'Form check', group: 'coach', def: 'opus', defEffort: 'high',
    hint: 'frames of one working set read against a written rubric — refuses a clip it cannot read',
    off: 'Form checks are refused; film the set and review it yourself.',
  },
  {
    id: 'food-describe', label: 'Food from a description', group: 'capture', def: 'sonnet', defEffort: 'low',
    hint: '“two eggs on sourdough” into macros — searches the web for real product numbers',
    off: 'Describing a meal in words is refused; scan, barcode and manual entry still work.',
  },
  {
    id: 'scan-recipe', label: 'Recipe scan', group: 'capture',
    def: process.env.NOVA_SCAN_MODEL || 'haiku', defEffort: 'low',
    hint: 'photographed recipe pages into a structured recipe you review before saving',
    off: 'Recipe scanning is refused; add the recipe manually.',
  },
  {
    id: 'recipe-describe', label: 'Recipe from a description', group: 'capture',
    def: process.env.NOVA_FOOD_SCAN_MEAL_MODEL || 'sonnet', defEffort: 'low',
    hint: 'one sentence and a few photos into ingredient lines with weights; code does every sum',
    off: 'Describing a recipe is refused; the form and the label calculator still work.',
  },
  {
    id: 'recipe-steps', label: 'Recipe into timed steps', group: 'capture', def: 'sonnet', defEffort: 'low',
    hint: 'a recipe’s method into steps with times, once per recipe — code finds the quickest order to cook them',
    off: 'Cooking several recipes together is refused for a recipe not read yet; the ones already read still work.',
  },
  {
    id: 'scan-statement', label: 'Bank statement scan', group: 'capture', def: 'sonnet', defEffort: 'high',
    hint: 'photographed statement rows into reviewable transactions',
    off: 'Statement scanning is refused; the CSV import path is unaffected.',
  },
  {
    // HIS PRODUCTS (1 Nov 2026): once per recipe, how many grams each line is
    // and a database food name; code does every sum (lib/products.js)
    id: 'recipe-lines', label: 'Recipe lines', group: 'capture', def: 'sonnet', defEffort: 'low',
    hint: 'how many grams each ingredient line is, so your products can be counted exactly',
    off: 'Linking a product to a recipe line is refused with a plain message; the recipe keeps its numbers.',
  },
  {
    id: 'tweak-recipe', label: 'Recipe tweak', group: 'capture', def: 'sonnet', defEffort: 'low',
    hint: '“make it higher protein” into a real alternate version',
    off: 'Tweaks are refused; the original recipe and its saved alternates stay as they are.',
  },
  {
    id: 'shopping-categorize', label: 'Shopping list sorting', group: 'capture', local: true, def: 'sonnet', defEffort: 'low',
    hint: 'files added items under the right supermarket aisle',
    off: 'Items still get added — they just land uncategorised.',
  },
  {
    id: 'rewards-offer-read', label: 'Rewards email offers', group: 'capture', local: true, def: 'haiku', defEffort: 'low',
    hint: 'an Everyday Rewards or Flybuys email code could not read, into offers — code checks every figure is in the email before one is kept',
    off: 'Offers code can read still arrive; an email it cannot read is noted as unread and shows nothing.',
  },
  {
    id: 'ingest', label: 'Vault ingest', group: 'capture', def: 'opus', defEffort: 'high',
    hint: 'a pasted note or article woven into real vault pages — one pass doing all the thinking',
    off: 'Ingest is refused. The verbatim original is still saved to Raw/ untouched.',
  },
  {
    id: 'ingest-digest', label: 'Vault ingest · long transcripts', group: 'capture', def: 'sonnet', defEffort: 'high',
    hint: 'the same weave over a digested long transcript — structured transformation, deliberately cheaper (a 4-hour podcast once burned $8.15 on the ambient default)',
    off: 'Long transcripts are refused rather than run on the expensive path.',
  },

  // ---- daily --------------------------------------------------------------
  {
    // local (2 Nov 2026, Phase B): a compact context to this Mac, the full one
    // with vault reads to Claude; code checks shape and every number (lib/dailyReview.js readReview).
    // Claude by default, no stand-in: the bench's 08:00 review called HRV
    // "low" where the picture said -2 % against the week (audit 2026-11-02),
    // and the 9B was still wrong here when benched ("The 9B", same audit), so
    // it did not move with the three 9B lanes on 3 Nov 2026. Re-benched that
    // night with code's verdicts (lib/dayVerdicts.js) and a required
    // "yesterday" field: the comparisons came right, but it still suggested a
    // 06:45 session at 08:00 and repeated a stale fact from yesterday's
    // review, neither of which code can check, so it stays on Claude.
    id: 'daily-review', label: 'Daily review', group: 'daily', local: true, localFirst: false, standIn: false, def: 'sonnet', defEffort: 'low',
    hint: 'the end-of-day read across what actually happened',
    off: 'No daily review is drafted. Your receipts and streaks are deterministic and keep working.',
  },
  {
    // local (2 Nov 2026, Phase B): the review's twin (lib/planToday.js readPlan).
    // On the 4B two of three bench plans broke his stuck-promise rule (the
    // whole stale job, not a two-minute step) and one said "breakfast now" at
    // 13:00 (audit 2026-11-02). The 9B was acceptable ("The 9B"), so since
    // 3 Nov 2026 it runs on this Mac first, on the 9B by default; no stand-in.
    id: 'plan-today', label: 'Plan today', group: 'daily', local: true, localModel: 'qwen3.5:9b', standIn: false, def: 'sonnet', defEffort: 'low',
    hint: 'the morning shape of the day, drafted for your yes',
    off: 'No plan is drafted; the brief still reports the day’s real numbers.',
  },
  {
    // Claude only (31 Dec 2026): asked the same four, the small model claimed
    // to know him ("you say you chase the peak") and once asked nothing. The
    // app has written questions of its own for when this cannot answer.
    id: 'journal-interview', label: 'Interview question', group: 'daily', def: 'sonnet', defEffort: 'low',
    hint: 'the opening question of an interview in your Journal; it reads nothing of yours',
    off: 'The interview opens with one of the questions the app keeps.',
  },
  {
    id: 'journal-prompt', label: 'Journal prompt', group: 'daily', local: true, def: 'sonnet', defEffort: 'low',
    hint: 'the one question worth answering tonight',
    off: 'The journal opens blank instead of prompted.',
  },
  {
    // local (2 Nov 2026, Phase B): one sentence from numbers code read, no
    // tools; a compact prompt to this Mac (lib/healthInsight.js readInsight).
    // On the 9B since 3 Nov 2026 (night), no stand-in. Its old faults were
    // all comparisons ("only 178 g … close the gap" with the 167 g floor met);
    // code now makes every comparison and refuses a sentence that points the
    // other way or changes a unit (lib/dayVerdicts.js), and a refusal goes to
    // Claude. Re-benched: four of four answers right on a human read.
    id: 'health-insight', label: 'Health insight', group: 'daily', local: true, localModel: 'qwen3.5:9b', standIn: false, def: 'sonnet', defEffort: 'low',
    hint: 'reads your health data for the thing worth telling you',
    off: 'Health numbers, charts and the Sentinel’s deterministic alerts are unaffected; only the written read stops.',
  },
  {
    id: 'note-summary', label: 'Note summaries', group: 'daily', local: true, def: 'sonnet', defEffort: 'low',
    hint: 'the one-line gist cached against a vault page',
    off: 'Notes show their own opening lines instead of a summary.',
  },
  {
    // the Noticing (design/OWN-ACCORD-PLAN.md 6.2): one pass a day, judging
    // what the day's facts mean. Code supplies the facts and checks the answer
    // (lib/noticing.js validatePlan). Claude only: the model on this Mac
    // wished him a happy bin day on the 25 Dec bench.
    id: 'noticing', label: 'Noticing the day', group: 'daily', def: 'haiku', defEffort: 'low',
    hint: 'decides by itself whether a day deserves a word, and whether Nova eases off',
    off: 'Nova says nothing of his own about the day. A public holiday still eases the day, by the table.',
  },
  {
    id: 'pattern-scout', label: 'Pattern scout', group: 'daily', def: 'sonnet', defEffort: 'low',
    hint: 'hunts for cross-surface patterns worth raising',
    off: 'No patterns are raised.',
  },
  {
    id: 'leader-daily', label: 'Leader — daily idea', group: 'daily', def: 'sonnet', defEffort: 'low',
    hint: 'the one leadership idea on your homepage each morning',
    off: 'No Try Today card is generated; the Leader’s library and your reflections are untouched.',
  },
  {
    id: 'leader-research', label: 'Leader — weekly research', group: 'daily', def: 'opus', defEffort: 'high',
    hint: 'Saturday’s web-research run, steered by your stated struggles',
    off: 'The research library stops growing; daily ideas keep drawing on the vault and what’s already gathered.',
  },
  {
    id: 'leader-chat', label: 'Leader — conversation', group: 'conversation', def: 'opus', defEffort: 'medium',
    hint: 'the leadership sit-down — struggles in, research directions out',
    off: 'The Leader chat is refused with a plain message; the daily idea keeps arriving.',
  },
  {
    id: 'practice-prepare', label: 'Practice — preparing a skill', group: 'daily', def: 'opus', defEffort: 'high',
    hint: 'reads your sources into a practice page: moves, lines, scenes',
    off: 'New practice pages are refused with a plain message; the pages you have, and rehearsing them, are untouched.',
  },
  {
    id: 'practice-chat', label: 'Practice — the scene', group: 'conversation', def: 'opus', defEffort: 'high',
    hint: 'the scene partner and the debrief',
    off: 'Scenes are refused with a plain message; your practice pages and their session history stay readable.',
  },
  {
    id: 'distill', label: 'Distill', group: 'daily', def: 'sonnet', defEffort: 'high',
    hint: 'compresses a long thing into the part that matters',
    off: 'Distillation is refused; the source stays whole and readable.',
  },
  {
    id: 'pulse', label: 'Pulse', group: 'daily', def: 'haiku', defEffort: 'low',
    hint: 'the overnight what’s-new sweep across your Interests',
    off: 'Pulse topics report honestly that nothing was fetched, rather than showing stale news as new.',
  },
  {
    // Claude only until its local run is measured (the local list is gated by test); code checks the phrase (lib/lineWidget.js)
    id: 'linePhrase', label: 'The Line, accent phrase', group: 'daily', def: 'haiku', defEffort: 'low',
    hint: 'picks the few words of the day’s quote the widget shows in colour; code accepts only words that are really in the quote',
    off: 'The widget shows the line with no coloured phrase; nothing else changes.',
  },
  {
    // Claude only until its local run is measured; code accepts YES or NO and nothing else (lib/lineWidget.js)
    id: 'lineStands', label: 'The Line, stands on its own', group: 'daily', def: 'haiku', defEffort: 'low',
    hint: 'asks once per quote whether it reads as a whole thought on a card; a piece of a sentence or of a story is kept off the widget',
    off: 'Every checked quote can appear on the widget, pieces of sentences included.',
  },
  {
    // Claude only; code finds each proposed line in the source word for word and stores the SOURCE's words (lib/lineHarvest.js)
    id: 'lineHarvest', label: 'The Line, harvest', group: 'daily', def: 'haiku', defEffort: 'low',
    hint: 'reads his word-for-word transcripts and book once, a chunk at a time, and proposes lines for the widget; code keeps only what it finds in the source',
    off: 'No new lines are harvested; the ones already found stay.',
  },
  {
    id: 'study-lane', label: 'Study lane', group: 'daily', def: 'sonnet', defEffort: 'high',
    hint: 'turns study material into recall questions',
    off: 'The study lane is refused; existing cards are unaffected.',
  },

  // ---- research -----------------------------------------------------------
  {
    id: 'planner', label: 'Planner · delegation', group: 'research', def: 'sonnet', defEffort: 'high',
    hint: 'breaks a multi-part request into steps and puts an agent on each — and writes the report at the end. Never runs a plan without showing it to you first.',
    off: 'Multi-step requests are answered as ordinary questions instead of being planned out; single-lane requests are unaffected.',
  },
  {
    id: 'browse', label: 'The browser hand', group: 'research', def: 'sonnet', defEffort: 'high',
    hint: 'drives Nova’s OWN Chrome profile: opens pages, reads them, fills forms — and stops before anything that buys, sends, posts or deletes. Every run lands in your Inbox with screenshots.',
    off: 'Nova can still read the web through the Researcher; it just cannot open a browser and act in it.',
  },
  {
    // The briefing runs the Researcher N times in parallel, so these two lanes
    // are the ONLY model cost it adds on top: a cheap decompose and one
    // expensive synthesis. The synthesis gets no tools at all — every fact it
    // may use is already in the citation-checked findings it was handed.
    // local (2 Nov 2026, Phase B): a topic into 2-5 questions, JSON that
    // normalizeAngles checks (lib/briefing.js planAngles). On the 4B one of
    // seven bench topics came back with an angle built on a misreading ("a
    // session that began at 74 minutes"; audit 2026-11-02). The 9B was
    // acceptable ("The 9B"), so since 3 Nov 2026 it runs on this Mac first,
    // on the 9B by default; no stand-in.
    id: 'briefing-plan', label: 'Briefing · the angles', group: 'research', local: true, localModel: 'qwen3.5:9b', standIn: false, def: 'haiku', defEffort: 'low',
    hint: 'breaks a topic into the 2-5 angles that get researched in parallel',
    off: 'Briefings are refused with a plain message; nothing half-researched is filed.',
  },
  {
    id: 'briefing-compose', label: 'Briefing · the report', group: 'research', def: 'sonnet', defEffort: 'low',
    hint: 'writes the report AND its spoken script from the research, defining every term',
    off: 'Briefings are refused; the research angles are not started, so nothing is spent.',
  },
  {
    id: 'leader-answer', label: 'Leader · record his answer', group: 'conversation', def: 'haiku', defEffort: 'low',
    hint: 'turns what he types or says back to a situation question into the record — no coaching, just bookkeeping',
    off: 'Answering a situation question inline is refused; the Leader chat still takes it the long way.',
  },
  {
    id: 'repertoire', label: 'Repertoire · analyse & learn', group: 'research', def: 'sonnet', defEffort: 'low',
    hint: 'a clip read for the technique in it, then researched outward into a curriculum you practise one a day',
    off: 'Sending a link to analyse is refused with a plain message. Today’s technique and your practice log are untouched — the catalogue you already have keeps teaching.',
  },
  {
    id: 'researcher', label: 'Researcher', group: 'research', def: 'sonnet', defEffort: 'high',
    hint: 'web-read-only, citation-required — the brief always lands in your Inbox for review',
    off: 'Research requests (including “research this” from Ask Nova and the overnight queue) are refused with a plain message.',
  },
  {
    id: 'watcher-chunk', label: 'Watcher · transcript pass', group: 'research', def: 'sonnet', defEffort: 'low',
    hint: 'the parallel extraction over a long video’s transcript chunks',
    off: 'Long videos are refused rather than judged from a partial read.',
  },
  {
    // MENTORS stage 1 (21 Nov 2026). Claude only: the read-v1 prompt was
    // measured on Sonnet at low effort, never on the model on this Mac. Never
    // Fable, his words: "The digest should not use fable as the Claude model
    // to complete that task." lib/mentorRead.js mentorModel enforces it
    // whatever this board says.
    id: 'mentor-read', label: 'Mentors · reading a source', group: 'research', def: 'sonnet', defEffort: 'low',
    hint: 'reads every word of one transcript from a person you follow into structured notes; code checks every quoted line against the transcript',
    off: 'No new source is read; what was read stays.',
  },
  {
    // MENTORS stage 2 (22 Nov 2026): a few single-turn calls that return
    // STRUCTURE (which ideas are one concept, a chapter's method and rules,
    // the book's principles); code writes every page. Claude only, and never
    // Fable by the same guard as the read (mentorRead.js mentorModelChoice).
    id: 'mentor-weave', label: 'Mentors · weaving into the vault', group: 'research', def: 'sonnet', defEffort: 'medium',
    hint: 'sorts a batch of read sources into concepts and playbook chapters and drafts the book; code checks every cite and writes the pages',
    off: 'Nothing new is woven into the vault; what was read waits, and what was woven stays.',
  },
  {
    // MENTORS News (25 Nov 2026): three questions per raised item, and the
    // three takeaways of a "Brief me". The model chooses and judges; code
    // supplies every other word. No tools, never Fable (mentorModelChoice).
    id: 'mentor-brief', label: 'Mentors · takeaways and questions', group: 'research', def: 'sonnet', defEffort: 'low',
    hint: 'writes three research questions for each raised item, and picks the three takeaways of a video you asked to be briefed on; code words the takeaways from the read',
    off: 'No new questions or briefs are written; what was written stays.',
  },
  {
    // MENTORS News (25 Nov 2026): one raised item's question answered from
    // the web. WebSearch and WebFetch only (boundaryArgs), never Fable.
    id: 'mentor-research', label: 'Mentors · answering a question', group: 'research', def: 'sonnet', defEffort: 'medium',
    hint: 'searches the web to answer one question about something raised for your review, with its sources; code checks the answer and every link',
    off: 'Asking a question about a raised item is refused; answers already given stay.',
  },
  {
    id: 'playbook-learn', label: 'Playbooks · learning a method', group: 'research', def: 'sonnet', defEffort: 'medium',
    hint: 'reads the videos and podcasts you drop and drafts the playbook; code checks every rule against the transcript',
    off: 'Learn-this requests are refused with a plain message; the playbooks you have keep being applied.',
  },
  {
    id: 'watcher-verdict', label: 'Watcher · verdict pass', group: 'research', def: 'sonnet', defEffort: 'high',
    hint: 'the judgment that becomes the Coach’s evidence check or a distilled note',
    off: 'Video watching is refused; nothing is written about a video Nova has not read.',
  },
  {
    // PROJECTS phase 2 (1 Nov 2026, PROJECTS-PLAN §2, Q33): a project's design
    // lens. The model runs inside the folder of frames the watch plugin sampled,
    // with Read and nothing else, and says what the frames SHOW.
    id: 'watcher-design', label: 'Watcher · design lens', group: 'research', def: 'sonnet', defEffort: 'medium',
    hint: 'looks at frames from a video sent to a project: palette, materials, layout, light, storage, furniture',
    off: 'A design-lens watch is refused with a plain message; the reference and claims lenses still work.',
  },
  {
    // PROJECTS phase 2: research FOR a project. The Researcher's panel (web,
    // citation-required) with the merge writing per-claim sources, which code
    // validates and writes into the project's research/ folder.
    id: 'project-research', label: 'Project research', group: 'research', def: 'sonnet', defEffort: 'high',
    hint: 'researches a question for one project; every claim must name its source, code drops the rest',
    off: 'Asking a project to research is refused with a plain message; its research folder is unchanged.',
  },
  {
    id: 'scout', label: 'Scout · people research', group: 'research', def: 'sonnet', defEffort: 'high',
    hint: 'researches a person or a social account into a dossier your vault can weave',
    off: 'Researching a person is refused with a plain message; nothing already in your vault changes.',
  },
  {
    id: 'librarian', label: 'Librarian · book research', group: 'research', def: 'sonnet', defEffort: 'high',
    hint: 'a book title + author into a triangulated dossier — the weave into your vault then rides the ingest lane',
    off: 'Book requests are refused with a plain message; pasting your own notes about a book still works via ingest.',
  },
  {
    // THE LIBRARIAN, ASKED (29 Sep). Distinct from book research above: this
    // one answers a question from what his library already holds, read-only,
    // citing the note paths it read. Any agent can consult it (lib/consult.js).
    id: 'librarian-ask', label: 'Librarian · questions', group: 'research', def: 'sonnet', defEffort: 'low',
    hint: 'answers from his library, read-only (books, podcasts, videos, concepts, the Repertoire), citing the notes it read',
    off: 'Agents that ask the Librarian are told it is off and answer without it; nothing in your library changes.',
  },
  {
    id: 'studio-outline', label: 'Studio outline', group: 'research', def: 'sonnet', defEffort: 'low',
    hint: 'an idea into a real outline in your voice',
    off: 'Outlines are refused; the idea stays in Studio as you wrote it.',
  },

  // ---- build --------------------------------------------------------------
  {
    // THE PROJECTS LANE (16 Sep). Distinct from 'code' above: that one edits
    // Nova's own repo from the phone; this one builds something new from a
    // brief, unattended, inside the projects directory and with no shell.
    // Opus by default because he is not there to correct it — the model has to
    // be right on paper, and the cheap mistake here is an hour of his time
    // rather than a few cents.
    id: 'build', label: 'Builder · projects', group: 'build', def: 'opus', defEffort: 'high',
    hint: 'builds a project from a brief while you are elsewhere — writes source, never runs it',
    off: 'Build requests are refused with a plain message; nothing half-made is left in the projects folder.',
  },
  {
    // PROJECTS phase 3 (1 Nov 2026): the queued jobs a project runs while he
    // sleeps. Both run behind the sandbox in the project's folder with tools
    // from its allowances (lib/projectJobs.js); code commits, never the model.
    id: 'project-draft', label: 'Project drafts', group: 'build', def: 'sonnet', defEffort: 'high',
    hint: 'writes a project’s documents into its deliverables folder, from its brief and research',
    off: 'A project’s draft jobs fail with a plain message (Retry runs them again); nothing in its folder changes.',
  },
  {
    id: 'project-build', label: 'Project code', group: 'build', def: 'opus', defEffort: 'high',
    hint: 'writes a project’s code in its own folder, then its checks and the Breaker run',
    off: 'A project’s code jobs fail with a plain message (Retry runs them again); nothing in its folder changes.',
  },
  {
    id: 'code', label: 'Code tab · Builder', group: 'build', def: 'sonnet', defEffort: 'high',
    hint: 'the one lane that can edit real files. The Code screen’s own picker overrides this per message.',
    off: 'The Code tab refuses to send. Nothing can be edited from the phone while it is off.',
  },
  {
    id: 'breaker', label: 'Code tab · Breaker', group: 'build', def: 'sonnet', defEffort: 'high',
    hint: 'the adversarial read-only reviewer in the sparring loop',
    off: 'SPAR reports it is off. The Builder is unaffected.',
  },
  {
    id: 'forge', label: 'Forge', group: 'build', def: 'sonnet', defEffort: 'high',
    hint: 'the autonomous build lane — its own sandbox, proof required. Forge jobs may name their own model.',
    off: 'New Forge jobs are refused. Jobs already running are left alone.',
  },
  // ---- deterministic lanes: no model runs, the switch is the whole setting.
  // Every sibling scheduled lane had an off ramp here; the CFO and the meal
  // prep drafted forever (an unused ledger meant a monthly no-data record for
  // ever). `deterministic: true` hides the model picker on the board.
  {
    id: 'cfo', label: 'Monthly CFO report', group: 'daily', def: null, deterministic: true,
    hint: 'the first-of-the-month money report — computed from the ledger, no model',
    off: 'No monthly CFO report is drafted. The ledger, imports and the Money screen keep working; nothing is summarised for you.',
  },
  {
    id: 'meal-prep', label: 'Weekly meal-prep list', group: 'daily', def: null, deterministic: true,
    hint: 'Thursday\u2019s prep list from the rotation — computed, no model',
    off: 'No weekly prep list is drafted. The rotation and the shopping list keep working; you build the prep list yourself.',
  },
  {
    // STOP WHAT NOBODY WANTS (audit #4, 7 Nov 2026). The rule: at least 10
    // records in the last 30 days and none kept. This lane is the only one that
    // met it: 21 cards, 21 discarded (13 of 13 after the audit's de-duplication).
    // Paused, not removed: his switch brings it straight back, and his choice
    // outranks `defaultOff`. `plan` (4 of 11 kept) stays on.
    id: 'food-suggest', label: 'Food Scout', group: 'daily', def: null, deterministic: true, defaultOff: true,
    hint: 'offers foods you keep logging for your recipe bank. Paused 7 Nov 2026: you discarded all 21 cards in the last 30 days. Turn it on here to bring it back.',
    off: 'No "Save it to your recipe bank?" cards. Your food log and recipes keep working as ever.',
  },
];

const LANE_BY_ID = new Map(LANES.map((l) => [l.id, l]));

// ------------------------------- effort -------------------------------------
// THINKING EFFORT PER LANE (18 Oct 2026). The CLI reads `effortLevel` from
// ~/.claude/settings.json when a spawn names none, and on his machine that is
// "xhigh": the 18 Oct audit measured the Coach thinking 18-65 s (p50 ~25 s)
// before its first word, most of its 2.5-8.7k output tokens spent thinking.
// No spawn passed --effort, so every conversation inherited the ambient
// level, the same class of leak as the 21 Aug ambient model.
//
// A lane with `defEffort` passes --effort on EVERY spawn (effortArgs below,
// effortFlag in lib/spawnBoundary.js), so the ambient level can never reach
// it. Since 19 Oct 2026 EVERY non-deterministic lane carries one: the ~50
// that did not were all thinking at the ambient xhigh (a food-photo scan, an
// inbox classification, a greeting). Composition, classification and scan
// lanes default to low; judgment and research lanes to high (the Coach and
// research lanes never trade depth for speed). test/spawnEffort.test.js
// fails any spawn site that forgets the flag.
export const EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'];
// A consulted agent answers another agent in a short brief (lib/consult.js),
// so it thinks at the lowest level whichever lane answers.
export const CONSULT_EFFORT = 'low';
// A deep Coach ask ("re-evaluate my program", lib/intentRouter.js isDeepAsk)
// thinks harder than the lane's standing level, never less.
export const DEEP_EFFORT = 'high';

export function isValidEffort(value) {
  return typeof value === 'string' && EFFORT_LEVELS.includes(value);
}

/** The effort this lane spawns at, or null when the lane inherits the
 *  account's level (no picker, no flag). */
export function effortFor(laneId) {
  const lane = LANE_BY_ID.get(laneId);
  if (!lane) throw new Error(`unknown model lane: ${laneId}`);
  if (!lane.defEffort) return null;
  const saved = loadRaw()[laneId]?.effort;
  return isValidEffort(saved) ? saved : lane.defEffort;
}

/** The `--effort` args for a lane's spawn: [] only if the CLI lacks the flag. */
export function effortArgs(laneId) {
  return effortFlag(effortFor(laneId));
}

/** The higher of two levels (a deep ask raises, never lowers, his setting). */
export function maxEffort(a, b) {
  const ia = EFFORT_LEVELS.indexOf(a);
  const ib = EFFORT_LEVELS.indexOf(b);
  if (ia < 0) return ib < 0 ? null : b;
  if (ib < 0) return a;
  return ia >= ib ? a : b;
}

/** One level below (medium → low, high → medium); low stays low. A spoken
 *  Leader turn thinks one step under his board (claudeCode.js
 *  leaderTurnEffort), so the board stays the one control. Not a level (a lane
 *  that inherits): passed through. */
export function stepDownEffort(level) {
  const i = EFFORT_LEVELS.indexOf(level);
  if (i < 0) return level ?? null;
  return EFFORT_LEVELS[Math.max(0, i - 1)];
}

// --------------------------------- store -----------------------------------
// Read synchronously and cached against the file's mtime: every reader here
// is on a path that is about to spawn a process and wait seconds for a model,
// so a stat() is free, and the alternative — an async read threaded through
// thirty call sites — is exactly the kind of change that misses one.
let cache = null;
let cacheStamp = null;

// The whole file: { lanes: { <id>: { model?, enabled?, effort?, provider? } },
// fallback?: { enabled }, local?: { first, model } }. loadRaw() below is the
// lanes half, which is what almost every reader wants.
function loadFile() {
  const file = PREFS_PATH();
  let stamp = null;
  try {
    stamp = existsSync(file) ? `${statSync(file).mtimeMs}:${file}` : `none:${file}`;
  } catch {
    stamp = `none:${file}`;
  }
  if (cache && cacheStamp === stamp) return cache;
  let parsed = { lanes: {}, fallback: null, local: null };
  if (existsSync(file)) {
    try {
      const raw = JSON.parse(readFileSync(file, 'utf8'));
      parsed = {
        lanes: raw && typeof raw.lanes === 'object' && raw.lanes ? raw.lanes : {},
        fallback: raw && typeof raw.fallback === 'object' && raw.fallback ? raw.fallback : null,
        local: raw && typeof raw.local === 'object' && raw.local ? raw.local : null,
      };
    } catch {
      parsed = { lanes: {}, fallback: null, local: null }; // a corrupt file falls back to the defaults rather than to nothing
    }
  }
  cache = parsed;
  cacheStamp = stamp;
  // his model pick reaches lib/localModel.js from here (that module cannot
  // import this one: the import would be circular)
  setPreferredModel(typeof parsed.local?.model === 'string' ? parsed.local.model : null);
  return cache;
}

function loadRaw() {
  return loadFile().lanes;
}

// One writer for the file, so a lane write never drops the board-level
// fallback or local settings, and a board-level write never drops a lane.
// Every caller passes all three blocks (what it read, with its one change).
async function saveFile({ lanes, fallback, local }) {
  await mkdir(dataRoot(), { recursive: true });
  const tmp = PREFS_PATH() + '.tmp';
  const body = { lanes };
  if (fallback) body.fallback = fallback;
  if (local) body.local = local;
  await writeFile(tmp, JSON.stringify(body, null, 2), 'utf8');
  await rename(tmp, PREFS_PATH());
  cache = null;
  cacheStamp = null;
}

// ------------------------------ provider -----------------------------------
// WHO ANSWERS A LANE (19 Oct 2026). A lane marked `local: true` is pure text
// in, text out (no tools, no vault reads; Ask Nova is the one exception, its
// vault read by code through lib/localAsk.js), so it may run on the small model
// on this Mac (lib/localModel.js) instead of Claude. Only those lanes can be
// switched; the rest stay Claude until a measurement says otherwise (the 25
// Sep eval: design/audits/2026-09-25-local-model-eval.md).
export const PROVIDERS = ['claude', 'local'];

// LOCAL FIRST (27 Oct 2026, his instruction: "make as much of Nova as
// possible run without Claude"). A lane that can run on this Mac does, by
// default, and Claude is the escalation when this Mac cannot answer
// (lib/textLane.js, lib/askDispatch.js). The board-level switch turns that
// default off; a lane he set by hand ('claude' or 'local') keeps his choice
// either way. A lane that cannot run locally is Claude whatever is stored.
// A lane marked `localFirst: false` can run here when he picks it, but its
// default stays Claude until it has been benched good enough (the Coach).
const defaultProviderOf = (lane) => (lane.local && lane.localFirst !== false && localFirst() ? 'local' : 'claude');

/** Who answers this lane: his explicit choice for it, else the default. */
export function providerFor(laneId) {
  const lane = LANE_BY_ID.get(laneId);
  if (!lane) throw new Error(`unknown model lane: ${laneId}`);
  if (!lane.local) return 'claude';
  const saved = loadRaw()[laneId]?.provider;
  return PROVIDERS.includes(saved) ? saved : defaultProviderOf(lane);
}

/** Did he pick this lane's provider himself, or is it standing on the default?
 *  A caller that wants Claude for one hard turn of a local-first lane asks
 *  this first, because his own choice is never overridden (25 Dec 2026: the
 *  greeting that has to judge an occasion, lib/claudeCode.js startGreeting). */
export function providerChosen(laneId) {
  if (!LANE_BY_ID.get(laneId)) throw new Error(`unknown model lane: ${laneId}`);
  return PROVIDERS.includes(loadRaw()[laneId]?.provider);
}

/** Should the lane's local call reason before answering? Off unless the lane
 *  is marked `think: true` (none are yet): left on, Qwen3.5 spent its whole
 *  budget thinking about "toothpaste" and never answered (27 Oct). */
export function laneThinks(laneId) {
  const lane = LANE_BY_ID.get(laneId);
  if (!lane) throw new Error(`unknown model lane: ${laneId}`);
  return !!lane.think;
}

/** Do `local: true` lanes run on this Mac first? On unless he switched it off. */
export function localFirst() {
  return loadFile().local?.first !== false;
}

/** The board-level local settings: { first?, model? }, either alone.
 *  `model` is an Ollama tag or an MLX id that fits the running backend and,
 *  when Ollama lists what it has pulled, one of those; null clears the pick
 *  (the machine's tier chooses again). Since 1 Nov 2026 it may also be
 *  'apple:on-device', Apple's model, when its helper is built here and the
 *  framework says the model is available: picking it makes Apple the
 *  preferred backend (lib/localModel.js localBackend). */
export async function setLocalPrefs({ first, model } = {}) {
  if (first === undefined && model === undefined) throw new Error('send first, model, or both');
  if (first !== undefined && typeof first !== 'boolean') throw new Error('first must be true or false');
  if (model !== undefined && model !== null) await assertLocalModelUsable(model);
  const file = loadFile();
  const local = { first: file.local?.first !== false, model: typeof file.local?.model === 'string' ? file.local.model : null };
  if (first !== undefined) local.first = first;
  if (model !== undefined) local.model = model;
  await saveFile({ lanes: { ...file.lanes }, fallback: file.fallback, local });
  setPreferredModel(local.model);
  // the board's ready/headroom reading is for the model now chosen
  if (model !== undefined) await refreshLocalStatus().catch(() => {});
  return getModelPrefs();
}

// One check for a model on this Mac, shared by the board's pick and a lane's
// own (3 Nov 2026): Apple's id only when its helper is built and the model is
// available; otherwise a tag the backend runs and, when Ollama lists what it
// has pulled, one of those. Throws the plain reason.
async function assertLocalModelUsable(model) {
  if (model === APPLE_MODEL_ID) {
    if (!appleConfigured()) throw new Error("Apple's on-device model helper is not built on this Mac (bash server/apple-llm/build.sh)");
    const st = await refreshApple();
    if (!st.ok) throw new Error(`Apple's on-device model is not available on this Mac: ${st.availability}`);
  } else {
    if (typeof model !== 'string' || !looksLikeModelId(model)) throw new Error('model must be a model name like qwen3.5:4b');
    // the backend this pick would run on: an env pin, else Ollama. Not
    // localBackend(), which reads 'apple' while Apple is the CURRENT pick and
    // would refuse the switch back to a Qwen model.
    const envBackend = String(process.env.NOVA_LOCAL_LLM_BACKEND || '').toLowerCase();
    const target = ['mlx', 'apple'].includes(envBackend) ? envBackend : 'ollama';
    if (!modelFitsBackend(model, target)) throw new Error(`${model} is not a model the ${target === 'mlx' ? 'MLX' : target === 'apple' ? 'Apple' : 'Ollama'} backend runs`);
    // what Ollama has pulled: Apple's entry in the list is not a pull, and
    // would otherwise make an unreachable Ollama look like one that has
    // nothing but Apple's model
    const have = (await listLocalModels()).filter((m) => m.id !== APPLE_MODEL_ID);
    if (have.length && !have.some((m) => m.id === model)) {
      throw new Error(`${model} is not on this Mac; pulled: ${have.map((m) => m.id).join(', ')}`);
    }
  }
}

/** WHICH MODEL ON THIS MAC ANSWERS A LANE (3 Nov 2026, his call: each lane
 *  on the model it was measured to do well with). His pick for the lane,
 *  else the lane's shipped default (`localModel` in LANES: the 9B on the
 *  three lanes it passed), else his board pick, else the machine's tier
 *  default. Ollama holds one model at a time, so a lane on another model than
 *  the board's reloads on its first call (lib/localModel.js bootOllama); the
 *  warm preload stays the BOARD's model. */
export function localModelFor(laneId) {
  const lane = LANE_BY_ID.get(laneId);
  if (!lane) throw new Error(`unknown model lane: ${laneId}`);
  const saved = loadRaw()[laneId]?.localModel;
  if (typeof saved === 'string' && looksLikeModelId(saved)) return saved;
  if (lane.localModel) return lane.localModel;
  return localDefaultModel();
}

/** May this lane run on the local model at all? */
export function laneCanRunLocal(laneId) {
  const lane = LANE_BY_ID.get(laneId);
  if (!lane) throw new Error(`unknown model lane: ${laneId}`);
  return !!lane.local;
}

/** When Claude answers with the account's usage limit, may a `local: true`
 *  lane be answered by the local model instead? On unless he switched it off. */
export function fallbackEnabled() {
  return loadFile().fallback?.enabled !== false;
}

export async function setFallback({ enabled } = {}) {
  if (typeof enabled !== 'boolean') throw new Error('enabled must be true or false');
  const { lanes, local } = loadFile();
  await saveFile({ lanes: { ...lanes }, fallback: { enabled }, local });
  return getModelPrefs();
}

// The local model's state for the board. getModelPrefs() is synchronous, and
// asking the model server is not, so `ready` and `headroom` are a cached
// reading refreshed every 30 s (unref'd: it never holds the process open) and
// after every local call (lib/textLane.js). `configured` and the model name
// are read fresh each time: a stat and an env read. `checkedAt` null means
// the first reading has not landed yet, so `ready: false` then is unknown.
let localReading = { ready: false, headroom: null, checkedAt: null };
let localTimer = null;
export async function refreshLocalStatus() {
  try {
    const s = await localModelStatus();
    localReading = { ready: !!s.ready, headroom: s.headroom || null, checkedAt: new Date().toISOString() };
  } catch (e) {
    localReading = { ready: false, headroom: null, checkedAt: new Date().toISOString(), error: e.message };
  }
  return localBoard();
}
function watchLocal() {
  if (localTimer) return;
  localTimer = setInterval(() => { refreshLocalStatus().catch(() => {}); }, 30_000);
  localTimer.unref?.();
  refreshLocalStatus().catch(() => {});
}
/** The board's `local` block. `models` is what Ollama has pulled, from the
 *  last reading (empty on MLX or before the first reading lands), plus
 *  Apple's model when available. `appleAvailable` (1 Nov 2026): Apple's
 *  helper is built and the framework said the model is available at the last
 *  reading, so a short lane has a stand-in when Ollama has no room. */
export function localBoard() {
  const model = localDefaultModel();
  const file = loadFile();
  return {
    configured: localModelConfigured(),
    ready: localReading.ready,
    model,
    label: localModelLabel(model),
    backend: localBackend(),
    first: localFirst(),
    models: cachedLocalModels(),
    preferredModel: typeof file.local?.model === 'string' ? file.local.model : null,
    headroom: localReading.headroom,
    checkedAt: localReading.checkedAt,
    appleAvailable: appleAvailable(),
  };
}

/** The model alias/id this lane should run on. Never returns empty — a blank
 *  --model is how the account's ambient default got in last time. */
export function modelFor(laneId) {
  const lane = LANE_BY_ID.get(laneId);
  if (!lane) throw new Error(`unknown model lane: ${laneId}`);
  const saved = loadRaw()[laneId]?.model;
  return saved && isValidModel(saved) ? saved : lane.def;
}

/**
 * The exact version this lane should run on, for lanes whose NUMBERS depend on
 * it (28 Dec 2026). "opus" is a name, and on 27 Dec it meant two different models
 * on the same day: one read weighed meals 12% out on calories, the other 18%. So
 * where a lane is set to a name, this answers with the newest version of that
 * family Nova has ever seen the name mean. A version he pinned himself is his.
 */
export function exactModelFor(laneId) {
  const model = modelFor(laneId);
  return ALIAS_DEFS.some((a) => a.value === model) ? newestSeen(model) || model : model;
}

/** Is this lane switched on? Unset means on — a lane you have never touched
 *  behaves exactly as it always did. A lane shipped `defaultOff` is off until
 *  he turns it on, and then his word stands. */
export function laneEnabled(laneId) {
  const lane = LANE_BY_ID.get(laneId);
  if (!lane) throw new Error(`unknown model lane: ${laneId}`);
  const saved = loadRaw()[laneId]?.enabled;
  return typeof saved === 'boolean' ? saved : !lane.defaultOff;
}

/** The error a switched-off lane raises. One shape everywhere, so every
 *  surface can say the same true thing: it is off, and here is where. */
export function laneOffError(laneId) {
  const lane = LANE_BY_ID.get(laneId);
  const err = new Error(`${lane ? lane.label : laneId} is switched off in Settings → Claude models.`);
  err.laneOff = laneId;
  return err;
}

/** Throw if this lane is off. For the interactive lanes, where a refusal has
 *  somewhere to be shown. */
export function assertLaneOn(laneId) {
  if (!laneEnabled(laneId)) throw laneOffError(laneId);
  return true;
}

/** For schedulers and fire-and-forget lanes: log the skip once, return false.
 *  A background lane that stops must leave a receipt — silence is the one
 *  failure mode a toggle must never have. */
export function laneSkipped(laneId, where) {
  if (laneEnabled(laneId)) return false;
  console.log(`model lane "${laneId}" is off — skipping ${where || laneId}`);
  return true;
}

/** The whole board, for the Settings screen. `models` is built FRESH each
 *  call (never the import-time MODEL_CHOICES snapshot) so a label or a
 *  pinned id a scheduled probe just updated shows up without a restart. */
export function getModelPrefs() {
  watchLocal();
  const saved = loadRaw();
  const resolved = resolvedModels();
  // One pass over the spend ledger for every lane at once — spendSummary
  // reads its file synchronously, cached by mtime, exactly like loadRaw()
  // above, so this stays a cheap call on a path about to spawn a process.
  const spend = spendSummary({ days: 7 });
  return {
    models: buildModelChoices(),
    groups: LANE_GROUPS,
    lanes: LANES.map((l) => ({
      id: l.id,
      label: l.label,
      group: l.group,
      hint: l.hint,
      off: l.off,
      model: modelFor(l.id),
      defaultModel: l.def,
      deterministic: !!l.deterministic,
      customised: !!((saved[l.id]?.model && saved[l.id].model !== l.def) || (l.defEffort && isValidEffort(saved[l.id]?.effort) && saved[l.id].effort !== l.defEffort) || providerFor(l.id) !== defaultProviderOf(l) || (l.local && typeof saved[l.id]?.localModel === 'string')),
      effort: l.defEffort ? effortFor(l.id) : null,
      defaultEffort: l.defEffort || null,
      enabled: laneEnabled(l.id),
      // the RESOLVED provider: with local first on, an untouched local lane
      // reads 'local' here, so the pill says where it really runs
      provider: providerFor(l.id),
      defaultProvider: defaultProviderOf(l),
      canRunLocal: !!l.local,
      // the model on this Mac (3 Nov 2026): his pick for the lane (null when
      // none), the lane's shipped default (null: it inherits the board's), and
      // what a call would actually load
      localModel: l.local && typeof saved[l.id]?.localModel === 'string' ? saved[l.id].localModel : null,
      localModelDefault: l.local ? (l.localModel || null) : null,
      localModelResolved: l.local ? localModelFor(l.id) : null,
      spend: spend[l.id] || null,
    })),
    efforts: EFFORT_LEVELS,
    local: localBoard(),
    fallback: { enabled: fallbackEnabled(), lanes: LANES.filter((l) => l.local && l.standIn !== false).map((l) => l.id) },
    watch: {
      checkedAt: lastCheckedAt(),
      resolved: Object.fromEntries(ALIAS_DEFS.map((a) => [a.family, {
        id: resolved[a.family].id,
        label: resolved[a.family].label,
        observed: resolved[a.family].observed,
      }])),
      outdatedLanes: LANES.filter((l) => !l.deterministic && laneModelOutdated(modelFor(l.id))).map((l) => l.id),
    },
  };
}

/** Set one lane's model and/or on-off state. Validates hard: an unknown lane
 *  or an unrecognised model is a 400, never a silent fall-through to the
 *  ambient default. */
export async function setLanePref(laneId, { model, enabled, effort, provider, localModel } = {}) {
  const lane = LANE_BY_ID.get(laneId);
  if (!lane) throw new Error(`unknown lane: ${laneId}`);
  if (model !== undefined && lane.deterministic) throw new Error(`${lane.label} runs no model — only its switch can be set`);
  if (model !== undefined && !isValidModel(model)) {
    throw new Error(`model must be one of: ${buildModelChoices().map((m) => m.value).join(', ')}`);
  }
  if (enabled !== undefined && typeof enabled !== 'boolean') throw new Error('enabled must be true or false');
  if (effort !== undefined && !lane.defEffort) throw new Error(`${lane.label} has no thinking setting — it runs at the account's level`);
  if (effort !== undefined && !isValidEffort(effort)) throw new Error(`effort must be one of: ${EFFORT_LEVELS.join(', ')}`);
  if (provider !== undefined && !PROVIDERS.includes(provider)) throw new Error(`provider must be one of: ${PROVIDERS.join(', ')}`);
  if (provider === 'local' && !lane.local) throw new Error(`${lane.label} cannot run on the model on this Mac yet; only Claude can run it`);
  // a lane's own model on this Mac: checked exactly like the board's pick;
  // null clears it (the lane's default, else the board's, answers again)
  if (localModel !== undefined && !lane.local) throw new Error(`${lane.label} cannot run on the model on this Mac, so it has no model to pick there`);
  if (localModel !== undefined && localModel !== null) await assertLocalModelUsable(localModel);

  const file = loadFile();
  const next = { ...file.lanes };
  const entry = { ...(next[laneId] || {}) };
  if (model !== undefined) entry.model = model;
  if (enabled !== undefined) entry.enabled = enabled;
  if (effort !== undefined) entry.effort = effort;
  if (provider !== undefined) entry.provider = provider;
  if (localModel === null) delete entry.localModel;
  else if (localModel !== undefined) entry.localModel = localModel;
  next[laneId] = entry;

  await saveFile({ lanes: next, fallback: file.fallback, local: file.local });
  return getModelPrefs();
}

/** Put one lane — or the whole board — back to how it shipped. */
// The board-level fallback and local switches are their own settings with
// their own controls, so a reset of the lanes leaves them as he set them.
// A lane's own model on this Mac lives in its lane entry, so a reset clears
// it with the rest of the lane (3 Nov 2026).
export async function resetLanePref(laneId) {
  const file = loadFile();
  const next = { ...file.lanes };
  if (laneId) {
    if (!LANE_BY_ID.has(laneId)) throw new Error(`unknown lane: ${laneId}`);
    delete next[laneId];
  } else {
    for (const k of Object.keys(next)) delete next[k];
  }
  await saveFile({ lanes: next, fallback: file.fallback, local: file.local });
  return getModelPrefs();
}
