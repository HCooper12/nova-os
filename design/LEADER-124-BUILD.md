# Building mockup 124: the Leader, built around his growth

Approved 6 Dec 2026 (round six, his "Yes"). The contract is
`design/mockups/124-the-leader-keeps-up.html`: the build matches it frame for
frame in every state (his standing rule, 31 Oct). Anything that cannot match
is asked about first, never shipped as a "difference I chose".

Why the redesign (counted 22 Nov, since 26 Aug): 89 daily leads, 69 daily
questions about work and 1 answer, 18 struggles and 0 resolved, Repertoire
69 days and 0 tried. The Leader drifted into tracking work. He asked for a
Leader that develops HIM; work stays in the background.

His answers that bind the build: Bright look (Ink below is dropped from the
app); four strands; stop the daily question about work; work items fade after
three quiet weeks; the rehearsal face stays; the four additions (guide, ask
one person a month, return days, how you lead); clear instructions and
purpose on every screen.

## The loop

One focus at a time (14 days, one strand) → one line to try each day with a
named good moment → he tries it at work → one tap (Landed / Half / Fell flat /
Didn't get the chance) or he tells Nova → the try is an evidence block under
its strand → the next line. A rehearsal counts as practice (an outline
block). Every 28 days a look back. Once a month he asks one person one
question. Now and then an old focus returns for one try.

Strands, keys and hues (the mockup's): `say` Communicating #ff5436, `grow`
Developing people #b6ee3a, `steer` Setting direction #35b8ff, `stand`
Presence #ffcf24; `them` #ff78bd is the other person in a rehearsal. Text on
white uses the `-t` variants (#c23414, #477000, #006a9e, #806000, #b42c6c).

## Architecture decisions (made, with the reason)

1. **New operational store `server/data/leader-growth.json`, plus an
   append-only vault log `Wiki/Leader/Growth Log.md`.** Same split as the
   Repertoire (state in data, a human-readable line per event in the vault),
   so the vault stays the record he can read (Method law 3).
2. **Focuses come from a code catalogue** (`server/lib/leaderFocus.js`), four
   per strand, written from the research he approved (Kouzes and Posner,
   Project Oxygen, Edmondson, Goleman, Hill). Deterministic: a model never
   invents a focus. His Practice pages stay rehearsal material and context.
3. **The daily lead becomes the focus line.** `generateDailyLead` keeps its
   schedule and still writes a `leader.json` `daily` entry, so the widget,
   reminder and morning brief keep reading one contract: `title` = focus
   title, `line` = the line, `why`, plus new fields `focusId`, `moment`,
   `returnOf`, `rehearse {who, want}`, `kind: 'try'`. `situation` is always
   null from now on.
4. **Every write rides the inbox rails** (law 2): starting a focus, a try, a
   skip, an ask answer, a verdict, sorting a work item. Each returns a
   `receiptId`; Undo is the existing inbox undo route.
5. **The daily question about work is removed everywhere**: the prompt,
   `normaliseSituationRead`, `raiseSituationFollowUp` in the scheduler,
   `openQuestion`, `situation`/`question` in GET /leader, the reminder's
   "Still open" line, the widget's situation half (returns null, the Swift
   widget is not touched), and the LeaderBox situation face. The answer
   route stays callable for old clients but nothing asks any more.
6. **Tell Nova = a verb**, `leader.try` (tier `act`) in `server/lib/verbs.js`,
   args `{kind, note}`; returns `said` ("Counted under Communicating,
   landed.") and `undo`. Also fix the Leader chat REFLECT path so its
   `receiptId` reaches the turn result (claudeCode.js ~1970).
7. **Rehearsal accepts an ad hoc scene.** POST /practice/rehearse gains
   `adhoc {who, want, pressure 0|1|2, moves[], focusId}`; the partner prompt
   reads it in place of a page scenario. A finished ad hoc scene records a
   `reh` try under the focus strand, with the debrief as today.
8. **Work news** is `leader.json` `profile.struggles` + `working`
   (unresolved), heard = latest of `at`/`checkedAt`. 15 to 21 quiet days =
   fading; over 21 = hidden (kept in data, counted as `workHidden`). Sorted =
   resolve, Wrong = remove, both with Undo. The REFLECT pipe keeps feeding it.
9. **The look back** runs from the scheduler when due (28 days after the
   first focus started, then every 28). One model call interprets; code
   writes. Code computes every basis line and count; the model only picks
   observations, tags tries with one of six styles, picks the then/now quotes
   (code checks each quote exists verbatim in his notes or rehearsal turns,
   else drops it) and proposes a catalogue id (validated). Under 4 tries: no
   look back, the Day-one state with the date it will come.
10. **The Leader screen is rebuilt** in `src/leader/` (scoped CSS `.nvlead`,
    the mockup's tokens, Fraunces added to index.html). `Leader.jsx` and its
    Blend-1 machinery are retired from the route, not deleted in the same
    commit. LeaderBox keeps its place in all three Home idioms from one view
    model, showing the focus strand, title and today's line; its second
    (situation) face is gone.

## API contract (server and client build against this)

As built on the server branch (6 Dec 2026, after the client's seven asks),
updated after the WebKit proof the same day (the queued next focus, the
first line filled in, the replies on the line, Redo, the short look back).
Everything below is what the server sends; fields marked "added" are beyond
the first draft of this contract.

`GET /api/leader/growth`
```
{ ok, today,
  guideSeen: bool,
  focus: null | { id, catalogueId, strand, title, about,
                  moves: [string],                         // added: the catalogue moves
                  day, of: 14, startedAt: 'YYYY-MM-DD', done,
                  next: null | { id, catalogueId, strand, title,   // added: the focus he chose from the
                                 startsOn: 'YYYY-MM-DD',          // look back while this one runs; it
                                 receiptId } },                   // starts the day after this one's day 14
  proposals: [{ catalogueId, strand, title, about }],      // non-empty when focus is null, done, or a look back
                                                           // stands (its Pick another); [0] is the suggestion
                                                           // (the look back's next when there is one); never
                                                           // the running focus, nor focus.next
  line: null | { date, text, moment, why,                  // only the running focus's own line
                 returnOf: null | { focusId, title, strand, month },
                 rehearse: null | { who, want },           // null: the screen still offers Rehearse it
                                                           // first, with "someone on your team" and the
                                                           // focus's about as the want
                 replies: { landed, half, flat } },        // added: the Leader's line back after each tap,
                                                           // so the screen draws the reply (and flies the
                                                           // block) the moment he taps; code's own when the
                                                           // line has none
  todayTry: null | { id, kind, via, at, receiptId,
                     reply: null | string },               // added: the Leader's line back after a TAP
                                                           // (nova and rehearsal tries get null)
  skippedToday: bool,
  strands: { say: [try], grow: [try], steer: [try], stand: [try] },   // try = { id, date, kind: landed|half|flat|reh, via: tap|nova|rehearsal, focusId }, oldest first
  ask: null | { due: true, questions: [string x4] } | { askedToday: { id, question, answer, receiptId } },
  answers: [{ id, question, answer, askedAt,               // newest first
              date }],                                     // added: the local day he asked (askedAt is UTC)
  lookBack: { due: bool, nextOn: null | 'YYYY-MM-DD' }
          | { id, date, knownFor,
              thenNow: null | { then: { text, date, from: 'note'|'rehearsal' },   // added: from
                                now:  { text, date, from: 'note'|'rehearsal' } },
              sees: [{ key: 'strength'|'blind', text, basis, verdict: null|'y'|'n' }],
                                                           // text: one sentence, at most 16 words, no
                                                           // quotation mark (else dropped, never cut);
                                                           // basis: counted by kind from the tries the
                                                           // model said show it, "From 3 tries that
                                                           // landed", "From 2 tries that half landed or
                                                           // fell flat and 1 rehearsal"
              style: null | { counts: { telling, pace, coaching, asking, vision, harmony }, text, basis, verdict },
                                                           // text: at most 22 words, no quotation mark
                                                           // (else code's "Mostly setting the pace.");
                                                           // basis "From N tries" (the screen adds
                                                           // ". Darker means more often.")
              next: { catalogueId, strand, title },
              nextOn },                                    // added: when the next look back comes
  knownFor: null | { text, at },
  work: [{ id, text, heardAt, ageDays, fading, usedToday }],
  workHidden: n }
```
Writes. Each returns `{ ok, receiptId, ..., growth }`, where `growth` is the
whole GET view after the write (added), so the screen redraws from one
answer. A refusal is `{ ok: false, error }` with 400 (or 404 for a missing
look back or work item). Undo is the existing inbox undo,
`POST /api/inbox/:receiptId/undo`.
- `POST /api/leader/growth/focus {catalogueId, when?: 'next'}`: returns
  `{ focusId, catalogueId, startsOn, queued, switched }`.
  - Without `when` (Home's proposals): starts today. A running focus ends
    today as `switched` (a focus waiting behind it stops waiting; the Undo
    puts both back). Today's line is seeded at once: the catalogue's seed
    line, moment "whenever it fits today", no rehearse, the fixed replies.
    Then one background model call (leader.js `fillSeedLine`) fills only
    that line's `moment` (kept only when it names a real event on today's
    calendar), `rehearse {who, want}` and `replies`, each checked as the
    daily line's are; the line's words never change; a failed or unusable
    answer leaves the seed. It writes only while the entry is still that
    seed, and not the replies once he has tapped. The screen reads again
    about 8 and 20 seconds after a start.
  - `when: 'next'` (the look back's Start it) with a focus running and not
    done: nothing starts. It is kept as `next` and the answer says
    `queued: true`, `startsOn` the day after the running focus's day 14;
    the read shows it as `focus.next` ("Starts when this focus ends.").
    A second one is refused until the first is undone. It starts on its
    day at the first read or write of the growth routes, or the daily run,
    whichever comes first, keeping its id and receipt; a read seeds and
    fills its first line, the daily run writes the line itself. With no
    focus running, or one done, `when: 'next'` starts at once.
  - Undo puts back the focus it replaced and the line it replaced; it is
    refused once tries are counted under the new focus. The Undo of a
    queued focus takes it off (before it starts) or takes the started
    focus back off (after). Undoing the running focus takes off the one
    waiting behind it too.
- `POST /api/leader/growth/try {kind, note?}` (kind landed|half|flat):
  `{ tryId, strand, kind, focusId, replaced, said }`. A second try at the
  same line the same day replaces the first; on a return day it counts
  under the old focus's strand.
- `POST /api/leader/growth/skip {note?}`: `{ skipId }`; once a day (a
  second answers `{ unchanged: true }` with the first receipt). `note` is
  what he said happened, kept on the skip and its receipt. A skipped day's
  line comes back word for word the next day.
- `POST /api/leader/growth/ask {question, answer}`: only the four
  questions; `{ answerId }`.
- `POST /api/leader/growth/verdict {lookBackId, key: strength|blind|style, verdict: y|n|null, tell?}`: `{ verdict }`.
- `POST /api/leader/growth/known {text}`: `{ knownFor }`.
- `POST /api/leader/growth/guide-seen {}`: `{ ok }`, no receipt.
- `POST /api/leader/growth/work {id, action: sorted|wrong}`: `{ id, action }`.
- `POST /api/practice/rehearse`:
  - `adhoc {who, want, pressure 0|1|2, moves[], focusId}` with no slug
    starts a scene: `{ jobId, sessionId, scene: { ..., adhoc: true, focusId, pressure } }`.
    Empty moves take the focus's catalogue moves; no focusId takes the
    running focus.
  - `{sessionId, retry: true, text}`: his retake of his last line. The old
    line (and the partner's answer to it) stays in the transcript flagged
    `taken`; the new turn is flagged `retake`; the partner answers the new
    line. Returns `{ jobId, sessionId, scene, retake: true }`.
  - `{sessionId, ask: true}`: `{ sessionId, hint }`, one hint of at most 20
    words, the scene untouched (no turn, no partner line).
  - The ad hoc debrief's job result: `{ text, sessionId, debrief: { landed,
    missed: [{ move, instead, source: null }], best, why, held, work,
    next: null, notes }, record: { id }, document, growth: null | { tryId,
    strand, receiptId, said }, tryReceiptId, sceneOver }`. One
    practice-session record carries both the debrief and the `reh` block;
    its Undo takes both back. Its undoData keeps the block as counted
    (`tryRecord`), so Redo can put it back.
  - The ad hoc partner speaks only as the other person: at most two short
    sentences, about 20 words, no narration, no stage directions, no
    setting. Code strips any `*...*`, `(...)` or `[...]` segment and a
    leading speaker label before the turn is stored or shown.

Redo (added): `POST /api/inbox/:receiptId/redo` puts back exactly what an
Undo took off, for records whose undo keeps it (`REDO_ROUTES`: an ad hoc
rehearsal, `practice-session` with `adhoc`). The same block (id, day,
stamp) returns in its place with its Growth Log line, the scene is no longer
marked undone, the written debrief comes out of the Documents bin, and the
record is filed again with the same undoData, so Undo works again. Anything
else answers 400 in words ("undo is its only way back"). The rehearsal's
receipt reads "Added to Communicating as a rehearsal. Undo", then "Taken
off your row. Redo".

Also on the server, for the client and Nova:
- Verb `leader.try {kind: landed|half|flat, note?}` (tier act): `said`
  "Counted under Communicating, landed.", receipt destination "Counted as a
  try: Communicating, landed.", one act receipt that the try points at.
- The Leader chat turn result carries `reflected.receiptId`.
- `GET /api/leader` sends `situation: null` and `question: null`.
- The `leader.json` daily entry: `{ date, kind: 'try', focusId, catalogueId,
  strand, title, line, moment, why, rehearse, returnOf, refs, replies:
  { landed, half, flat }, situation: null, repeatOf?, fallback?, seeded?,
  createdAt }`.

## Order of work

1. Server, in its own worktree, one commit per task with tests (store and
   catalogue, routes, daily line, question removal, verb, ad hoc rehearsal,
   work fading, look back).
2. Client, in its own worktree in parallel, against the contract above.
3. Merge, gates (`npm run lint`, `npm run build`, `cd server && npm test`,
   `node scripts/guard-cupertino.mjs`), reload with
   `node scripts/reload-server.mjs`, push, deploy run green, served bundle
   checked.
4. Proof: every mockup state screenshotted and recorded in WebKit against his
   live server and settings, side by side with the mockup's frame; then his
   phone. Not "done" before that.
