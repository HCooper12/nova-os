import './lib/tosGuard.js'; // FIRST: Node's fetch must not be able to kill the server over a TOS byte (26 Sep, macOS 27)
import 'dotenv/config';
import './lib/photoWallBoot.js'; // before every lane: each reads CLAUDE_BIN as it loads
import { randomBytes } from 'node:crypto';
import { appendFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { timingAllowOrigin } from './lib/timingAllow.js';
import { Vault } from './lib/vault.js';
import { slicesForPath } from './lib/writeSlices.js';
import { libraryRouter } from './routes/library.js';
import { parseWithEmptyValues } from './lib/jsonRepair.js';
import { notesRouter } from './routes/notes.js';
import { intentRouter } from './routes/intent.js';
import { briefingRouter } from './routes/briefing.js';
import { leaderRouter } from './routes/leader.js';
import { leaderGrowthRouter } from './routes/leaderGrowth.js';
import { practiceRouter } from './routes/practice.js';
import { learnRouter } from './routes/learn.js';
import { mentorsRouter } from './routes/mentors.js';
import { mentorsArtRouter } from './routes/mentorsArt.js';
import { reviewRouter } from './routes/review.js';
import { startLeaderScheduler } from './lib/leader.js';
import { calendarRouter } from './routes/calendar.js';
import { daySenseRouter } from './routes/daySense.js';
import { ownAccordRouter } from './routes/ownAccord.js';
import { ingestRouter } from './routes/ingest.js';
import { recipesRouter } from './routes/recipes.js';
import { productsRouter } from './routes/products.js';
import { batchesRouter } from './routes/batches.js';
import { cookRouter } from './routes/cook.js';
import { onePlanRouter } from './routes/onePlan.js';
import { shoppingListRouter } from './routes/shoppingList.js';
import { shoppingRouter } from './routes/shopping.js';
import { workoutsRouter } from './routes/workouts.js';
import { apiAuth } from './lib/apiAuth.js';
import { journalRouter } from './routes/journal.js';
import { claudeCodeRouter } from './routes/claudeCode.js';
import { healthDataRouter } from './routes/healthData.js';
import { foodLogRouter } from './routes/foodLog.js';
import { artifactsRouter } from './routes/artifacts.js';
import { eatOutRouter } from './routes/eatOut.js';
import { inboxRouter } from './routes/inbox.js';
import { projectsRouter } from './routes/projects.js';
import { loopsRouter } from './routes/loops.js';
import { todosRouter } from './routes/todos.js';
import { stashRouter } from './routes/stash.js';
import { wishlistRouter } from './routes/wishlist.js';
import { repertoireRouter } from './routes/repertoire.js';
import { opsRouter } from './routes/ops.js';
import { modelPrefsRouter } from './routes/modelPrefs.js';
import { integrationsRouter } from './routes/integrations.js';
import { voiceRouter } from './routes/voice.js';
import { voiceTurnsRouter } from './routes/voiceTurns.js';
import { conversationRouter } from './routes/conversation.js';
import { moneyRouter } from './routes/money.js';
import { subscribe } from './lib/events.js';
import { studioRouter } from './routes/studio.js';
import { profileRouter } from './routes/profile.js';
import { intakeRouter } from './routes/intake.js';
import { wrapRouter } from './routes/wrap.js';
import { beliefsRouter } from './routes/beliefs.js';
import { formCheckRouter } from './routes/formCheck.js';
import { startMoneyImportScheduler } from './lib/moneyImport.js';
import { startStashScheduler } from './lib/stashSignals.js';
import { startCfoScheduler } from './lib/cfoReport.js';
import { startMealPrepScheduler } from './lib/mealPrep.js';
import { startFoodSuggestScheduler } from './lib/foodSuggest.js';
import { startTrainingCheckScheduler } from './lib/trainingCheck.js';
import { startCoachCadenceScheduler } from './lib/coachCadence.js';
import { startCoachReflectionScheduler } from './lib/coachReflection.js';
import { startNoticingScheduler } from './lib/noticing.js';
import { startHelloAhead } from './lib/helloAhead.js';
import { startFollowUpScheduler } from './lib/followUps.js';
import { startWeekPlanScheduler } from './lib/weekPlan.js';
import { startHealthDropsScheduler } from './lib/healthDrops.js';
import { snapshotRouter } from './routes/snapshot.js';
import { startCalendarWatch } from './lib/calendarWatch.js';
import { alertsRouter } from './routes/alerts.js';
import { portalRouter } from './routes/portal.js';
import { attachPortalSocket } from './lib/macPortal.js';
import { macStepsRouter } from './routes/macSteps.js';
import { startDailyReviewScheduler } from './lib/dailyReview.js';
import { startHealthInsightScheduler } from './lib/healthInsight.js';
import { startDispatchScheduler } from './lib/dispatch.js';
import { startCompostScheduler } from './lib/compost.js';
import { startCommitmentScheduler } from './lib/commitments.js';
import { startTodoistScheduler } from './lib/todoistSync.js';
import { startGuardianScheduler } from './lib/guardian.js';
import { startOvernightScheduler } from './lib/overnight.js';
import { startTelegramBridge } from './lib/telegram.js';
import { overnightRouter } from './routes/overnight.js';
import { perfRouter } from './routes/perf.js';
import { drillRouter } from './routes/drill.js'; // the Wi-Fi-off drill: outbound hosts per turn + what still needs the internet

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envPath = path.join(__dirname, '.env');

async function ensureApiToken() {
  if (process.env.API_TOKEN) return process.env.API_TOKEN;
  const token = randomBytes(24).toString('hex');
  await appendFile(envPath, `\nAPI_TOKEN=${token}\n`).catch(() => {});
  process.env.API_TOKEN = token;
  console.log('Generated a new API_TOKEN and saved it to server/.env:');
  console.log(`  ${token}`);
  console.log('Paste this into Nova OS → Settings on each device you connect.');
  return token;
}

async function main() {
  if (!process.env.VAULT_PATH) {
    console.error('VAULT_PATH is not set. Copy server/.env.example to server/.env and fill it in.');
    process.exit(1);
  }
  const token = await ensureApiToken();

  const vault = new Vault(process.env.VAULT_PATH);
  const allowedOrigins = (process.env.ALLOWED_ORIGINS || 'https://hcooper12.github.io,http://localhost:5183,http://localhost:5173')
    .split(',')
    .map((s) => s.trim());

  const app = express();
  app.use(cors({ origin: allowedOrigins }));
  // the phone may read each request's connect, TLS and first-byte times (src/turnNet.js)
  app.use(timingAllowOrigin(allowedOrigins));
  // BINARY UPLOADS MUST BEAT THE TEXT PARSERS. The global express.text below
  // claims application/octet-stream and decodes it as UTF-8 — which silently
  // mangles every byte of an EPUB or PDF and caps it at 1mb. A book uploaded
  // through it arrived as corrupted text and extracted to zero characters,
  // with no error anywhere: the request looked fine, the file was ruined.
  // Claiming the path first is the fix; the later parsers skip a body that
  // has already been read.
  app.use('/api/ingest/book-file', express.raw({ type: '*/*', limit: '120mb' }));
  // HIS VOICE, AS AUDIO. The app's recorder and a Shortcut's Record Audio both
  // post raw bytes, and a Shortcut labels them application/octet-stream —
  // exactly the type the text parser below would decode and cap at 1mb.
  app.use(['/api/voice/transcribe', '/api/ask/audio'], express.raw({ type: () => true, limit: '25mb' }));
  // `verify` keeps the exact bytes: when strict JSON.parse rejects a body we
  // need the original text to attempt the empty-value repair below.
  app.use(express.json({ limit: '40mb', verify: (req, res, buf) => { req.rawBody = buf.toString('utf8'); } })); // headroom for a few base64-encoded recipe photos
  // A missing HealthKit sample makes the Shortcut send `"restingHeartRate":,`
  // — one absent metric used to throw away the WHOLE morning push and answer
  // "internal error". An empty slot means "no reading", which is null here,
  // so repair those and carry on; anything else still fails, and now it fails
  // in words instead of a 500.
  app.use((err, req, res, next) => {
    if (!(err instanceof SyntaxError) || err.status !== 400 || !('body' in err)) return next(err);
    const repairedBody = req.rawBody ? parseWithEmptyValues(req.rawBody) : null;
    if (repairedBody) {
      console.log(`repaired ${repairedBody.repaired} empty value(s) in ${req.method} ${req.originalUrl} — a metric had no reading; stored as null`);
      req.body = repairedBody.value;
      return next();
    }
    // V8's parse error quotes the body's text, and a portal body can carry his Mac's password
    console.log(`malformed JSON body on ${req.method} ${req.originalUrl}: ${req.originalUrl.startsWith('/api/portal/') ? 'the text is withheld (a portal body)' : req.originalUrl.startsWith('/api/train/photos') ? 'the text is withheld (a progress photo)' : err.message}`);
    return res.status(400).json({ error: `the request body is not valid JSON: ${err.message}`, text: 'Nova could not read that push — the body was not valid JSON.' });
  });
  // fallback for clients (iOS Shortcuts "File" bodies) that send JSON as
  // text/plain or octet-stream; the app itself always sends application/json
  app.use(express.text({ type: ['text/*', 'application/octet-stream'], limit: '1mb' }));

  app.get('/api/health', (req, res) => res.json({ ok: true }));

  // Request receipts. "Did the phone even reach the Mac?" was unanswerable
  // for a whole afternoon of Shortcut debugging — the same blind spot the
  // health pushlog was built to close. One line per request: what arrived,
  // what went back, how long it took, and whether the client hung up first.
  app.use('/api', (req, res, next) => {
    const started = Date.now();
    const from = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '?';
    let closedEarly = false;
    req.on('aborted', () => { closedEarly = true; });
    res.on('finish', () => {
      // ISO timestamp first: the Stream (ops activity feed) parses these
      // lines back into a timeline, and a receipt without a time can't join
      console.log(`req ${new Date().toISOString()} ${req.method} ${req.originalUrl} ← ${from} → ${res.statusCode} in ${Date.now() - started}ms`);
    });
    res.on('close', () => {
      if (!res.writableEnded) console.log(`req ${req.method} ${req.originalUrl} ← ${from} → CLIENT HUNG UP after ${Date.now() - started}ms${closedEarly ? ' (aborted)' : ''}`);
    });
    next();
  });

  // the token gate (lib/apiAuth.js, where a test runs the same function)
  app.use('/api', apiAuth(token));

  // A write the phone's Outbox sends again (it timed out, but landed) is
  // answered with the first answer instead of filing twice (lib/idempotency.js).
  // Before the broadcast below, so a replayed repeat nudges nobody.
  const { idempotency } = await import('./lib/idempotency.js');
  app.use('/api', idempotency());

  // "a broadcast() every write path calls" — made TRUE at one chokepoint:
  // every successful mutating request nudges open apps (the sweep found ~half
  // the direct-write routes never broadcast, so a second device stayed stale
  // until its next poll). Silent list: job-start/poll endpoints where nothing
  // user-visible changed yet, and the 1.5s workout-draft pings which would
  // echo-refresh other devices mid-set.
  const BROADCAST_SILENT = [
    /^\/events/, /^\/workouts\/session-draft/, /^\/push\//, /^\/ask/, /^\/tts/,
    /^\/food-log\/scan/, /^\/recipes\/scan/, /^\/recipes\/tweak/, /^\/notes\/summary/,
    /^\/journal\/prompt/, /^\/journal\/notion/, /^\/shopping-list\/add-items\//, /^\/claude-code/, /^\/voice\/transcribe/,
    // the Shopping screen's operational reads (a price retry, a mail scan, an
    // offer mark): server/data only, re-read when the screen opens
    /^\/shopping\//,
    // the Mac portal: a ticket, a Keychain item, a closed session; no slice changes
    /^\/portal\//,
  ];
  app.use('/api', (req, res, next) => {
    if (req.method === 'GET' || BROADCAST_SILENT.some((re) => re.test(req.path))) return next();
    // Tag the nudge with the slices this path can have touched, so the client
    // pulls those few instead of a whole ~30-slice snapshot for one checkbox.
    // An untagged (unknown) path still means "resync everything" — the tag is
    // an optimisation, never a filter that can hide a change. req.path is read
    // HERE, before the handler runs: Express rewrites it inside routers.
    const slices = slicesForPath(req.path);
    const logged = /^\/(workouts|food-log|rotation)(\/|$)/.test(req.path);
    res.on('finish', () => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        // a session or a meal just landed: the day plan can see it now
        if (logged) import('./lib/planObserve.js').then(({ nudgePlanObserver }) => nudgePlanObserver()).catch(() => {});
        import('./lib/events.js').then(({ broadcast }) => broadcast('write', slices ? { slices } : null)).catch(() => {});
        // the ask context is a snapshot of the vault — a write makes it stale (lib/askContext.js)
        import('./lib/askContext.js').then(({ dropAskContextCache }) => dropAskContextCache()).catch(() => {});
      }
    });
    next();
  });

  // CHEF AND COACH (lib/chefCoach.js, 22 Dec 2026): whenever something either
  // of them owns has changed, the plan they share is read again and what one
  // told the other is written down. Heard at the broadcast, so it does not
  // matter which door the change came through.
  if (process.env.VAULT_PATH) {
    const [{ onBroadcast }, { noteChange }] = await Promise.all([import('./lib/events.js'), import('./lib/chefCoach.js')]);
    onBroadcast((kind, slices) => noteChange(process.env.VAULT_PATH, kind, slices));
  }

  // The front door — one input, deterministic routing. Takes the vault PATH,
  // not the Vault object: every lane it dispatches into (Watcher, Researcher,
  // Study, the planner) spawns a CLI with `cwd: vaultPath`, and node throws
  // on a non-string cwd. It was mounted with the object, which meant the
  // watch/research/study lanes were unreachable THROUGH THIS ROUTE — masked
  // because the client bypasses it for those three and calls their own
  // endpoints. Found 4 Sep when the planner became its first real caller.
  app.use('/api', intentRouter(process.env.VAULT_PATH));
  app.use('/api', briefingRouter());
  app.use('/api', notesRouter(vault));
  app.use('/api', libraryRouter(process.env.VAULT_PATH, vault)); // the visual Library — read-only view over Sources
  app.use('/api', calendarRouter(process.env.VAULT_PATH));
  app.use('/api', daySenseRouter(process.env.VAULT_PATH)); // what kind of day it is: holidays, calendar, milestones, arrivals. Read-only
  app.use('/api', ownAccordRouter()); // Nova's own accord: the day's stance, the Noticing's stored plan, the ledger of what he did by himself
  app.use('/api', ingestRouter(process.env.VAULT_PATH));
  app.use('/api', recipesRouter(process.env.VAULT_PATH));
  app.use('/api', productsRouter(process.env.VAULT_PATH));
  app.use('/api', batchesRouter(process.env.VAULT_PATH));
  app.use('/api', cookRouter(process.env.VAULT_PATH));
  app.use('/api', onePlanRouter(process.env.VAULT_PATH)); // the plan Chef and Coach share, on Fuel and Train
  // his products carried to a recipe as it is added, and a version's record
  // kept when one is saved or edited (8 Dec 2026, his yes; products.handleRecipeFood)
  import('./lib/recipes.js').then(({ onRecipeFood }) => onRecipeFood((vaultPath, event) => import('./lib/products.js').then((m) => m.handleRecipeFood(vaultPath, event))))
    .catch((e) => console.error('recipe food listener not registered:', e.message));
  app.use('/api', shoppingListRouter(process.env.VAULT_PATH));
  app.use('/api', shoppingRouter(process.env.VAULT_PATH)); // prices read politely from the chains, rewards offers from his saved emails, logos (mockup 92)
  app.use('/api', stashRouter(process.env.VAULT_PATH));
  app.use('/api', wishlistRouter(process.env.VAULT_PATH)); // his Notion Wishlist: add by link, read back for Nova's page
  app.use('/api', repertoireRouter(process.env.VAULT_PATH)); // THE REPERTOIRE — one technique a day, and the tap that says he practised it
  app.use('/api', opsRouter(process.env.VAULT_PATH));
  app.use('/api', modelPrefsRouter());
  app.use('/api', perfRouter()); // the Skill sets' frame report from his real phone (server/data/perf, never the vault)
  app.use('/api', integrationsRouter()); // third-party keys he gives Nova from his phone (Settings › Notion)
  app.use('/api', overnightRouter(process.env.VAULT_PATH));
  app.use('/api', workoutsRouter(process.env.VAULT_PATH));
  app.use('/api', journalRouter(vault, process.env.VAULT_PATH));
  app.use('/api', claudeCodeRouter({ repoPath: path.resolve(__dirname, '..'), vaultPath: process.env.VAULT_PATH }));
  app.use('/api', healthDataRouter(process.env.VAULT_PATH));
  app.use('/api', foodLogRouter(process.env.VAULT_PATH));
  // THE WRIST: the Apple Watch's small today read and one-tap food, plus the
  // owner's side of pairing a watch (open the window, approve the code, revoke).
  const { wristRouter } = await import('./routes/wrist.js');
  const { wristPairOwnerRouter } = await import('./routes/wristPair.js');
  app.use('/api', wristRouter(process.env.VAULT_PATH));
  app.use('/api', wristPairOwnerRouter());
  // HANDOFF: what he is doing right now, so the other device can offer to carry it on
  const { handoffRouter, wristHandoffRouter } = await import('./routes/handoff.js');
  app.use('/api', handoffRouter());
  app.use('/api', artifactsRouter(process.env.VAULT_PATH)); // THE DOCUMENTS — what Nova, Coach and the Leader file to Outputs/Nova
  app.use('/api', eatOutRouter(process.env.VAULT_PATH)); // PICK IT UP — the takeaway/ready-meal catalogue and search
  app.use('/api', inboxRouter(process.env.VAULT_PATH));
  app.use('/api', projectsRouter({ vaultPath: process.env.VAULT_PATH, repoRoot: path.resolve(__dirname, '..') })); // PROJECTS — the kernel's records, the linked three read-only (lib/novaProjects.js)
  app.use('/api', loopsRouter(process.env.VAULT_PATH));
  app.use('/api', todosRouter(process.env.VAULT_PATH));
  app.use('/api', voiceRouter(process.env.VAULT_PATH));
  app.use('/api', alertsRouter()); // THE ALERT LAYER — the island's list and what he did with each (lib/alerts.js)
  app.use('/api', macStepsRouter()); // STEPS ON HIS MAC: a wall only his hands can pass, watched by code (lib/macSteps.js)
  app.use('/api', portalRouter()); // THE MAC PORTAL: his Mac's screen on his phone through Apple's Screen Sharing; the socket takes a one-use ticket (lib/macPortal.js, lib/rfb.js)
  app.use('/api', voiceTurnsRouter()); // why a spoken turn ended — the receipt behind "it cut me off"
  app.use('/api', conversationRouter()); // every spoken exchange with Nova, from every door, as one record
  app.use('/api', moneyRouter(process.env.VAULT_PATH));
  app.use('/api', leaderRouter(process.env.VAULT_PATH));
  app.use('/api', leaderGrowthRouter(process.env.VAULT_PATH)); // THE LEADER'S GROWTH LOOP (mockup 124): the focus, the tries, the look back
  app.use('/api', learnRouter(process.env.VAULT_PATH)); // PLAYBOOKS: a method learned from videos and podcasts, applied once he approves it
  app.use('/api', mentorsRouter(process.env.VAULT_PATH)); // MENTORS — the people Nova studies, the register of what he has read, finding a new one (lib/mentorPeople.js)
  app.use('/api', mentorsArtRouter()); // MENTORS, the pictures: his cut-out portrait and the wall of his thumbnails (lib/mentorArt.js)
  app.use('/api', practiceRouter(process.env.VAULT_PATH)); // PRACTICE — a skill prepared from his sources, rehearsed in a scene, debriefed with undo
  app.use('/api', reviewRouter(process.env.VAULT_PATH, vault)); // THE DAILY REVIEW — concepts on a forgetting curve, undoable
  app.get('/api/events', (req, res) => subscribe(res, { remote: req.headers['x-forwarded-for'] || req.socket.remoteAddress }));
  // what is running right now — scripts/reload-server.mjs waits for zero
  // before any restart (lib/jobRegistry.js; the 25 Sep lost Coach answer)
  app.get('/api/jobs/active', async (req, res) => {
    const { activeJobs } = await import('./lib/jobRegistry.js');
    (await import('./lib/mentorQueue.js')).noteReloadWaiting(); // the Mentors queue starts nothing new for 90 s, so it drains
    res.json(activeJobs());
  });
  app.get('/api/push/key', async (req, res) => {
    const { getPublicKey } = await import('./lib/push.js');
    res.json({ key: await getPublicKey() });
  });
  app.post('/api/push/subscribe', async (req, res) => {
    try {
      const { addSubscription } = await import('./lib/push.js');
      res.json(await addSubscription(req.body?.subscription));
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  // THE POCKET (25 Sep): a live workout checks in while Nova is on screen;
  // silence past the grace sends ONE lock-screen notification that opens the
  // session again. See lib/pocket.js for why it is a dead-man's switch.
  let pocket = null;
  const getPocket = async () => {
    if (pocket) return pocket;
    const [{ createPocket }, { raiseAlert, pocketAlert }] = await Promise.all([import('./lib/pocket.js'), import('./lib/alerts.js')]);
    // tier 'now' (lib/alerts.js): a workout about to be lost gets through a
    // standby, drops in the island and pushes; quiet hours still hold the
    // push, exactly as before. The lock-screen words are the pocket's own.
    pocket = createPocket({ send: (note) => raiseAlert(pocketAlert(note)) });
    return pocket;
  };
  app.post('/api/pocket', async (req, res) => {
    try {
      res.json((await getPocket()).ping(req.body || {}));
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
  app.post('/api/pocket/disarm', async (req, res) => {
    res.json((await getPocket()).disarm(req.body?.key, { ended: req.body?.ended === true }));
  });
  app.post('/api/push/test', async (req, res) => {
    const { sendPush } = await import('./lib/push.js');
    // inside quiet hours the test is held like any push, and the answer says
    // so ({ held, deliverAt }) for Settings to tell him
    res.json(await sendPush({ title: 'Nova', body: 'Notifications are live — this is what a waiting draft will feel like.', tag: 'test' }));
  });
  app.use('/api', studioRouter(process.env.VAULT_PATH));
  app.use('/api', profileRouter(process.env.VAULT_PATH));
  app.use('/api', intakeRouter(process.env.VAULT_PATH)); // THE INTAKE — his numbers, computed by code, approved by him
  app.use('/api', beliefsRouter(process.env.VAULT_PATH)); // WHAT NOVA BELIEVES — what the agents act on, tick and cross
  app.use('/api', wrapRouter(process.env.VAULT_PATH)); // WRAP THE DAY — the end-of-day sentence, counted not composed
  app.use('/api', formCheckRouter(process.env.VAULT_PATH)); // FORM CHECK — one set, read against a rubric, refused when unreadable
  app.use('/api', drillRouter({ token })); // THE WI-FI-OFF DRILL — scripts/drill.mjs, scripts/preflight.mjs (lib/outbound.js, lib/internetNeeds.js)

  // Reap orphans BEFORE the schedulers tick: a record stuck in 'classifying'
  // from before the restart can never resolve and would block today's loops.
  import('./lib/inboxStore.js').then(async ({ reapOrphanedClassifying, reapStaleErrors }) => {
    const { reaped } = await reapOrphanedClassifying();
    if (reaped) console.log(`inbox reaper: flipped ${reaped} orphaned record(s) to error`);
    // a plan a restart cut off is finished, not abandoned: it gets its report and its card
    try {
      const { resumeInterruptedPlans } = await import('./lib/planner.js');
      const { resumed } = await resumeInterruptedPlans(process.env.VAULT_PATH);
      if (resumed.length) console.log(`plans: resuming ${resumed.length} plan(s) a restart cut off (${resumed.join(', ')})`);
    } catch (e) { console.error('plan resume failed:', e.message); }
    // FOLLOW THROUGH (1 Jan 2027, lib/followThrough.js): a job he asked for in
    // the chat comes back to the chat. After the reaper, so one a restart cut
    // off is already marked failed; after the plans, so a resumed one is not.
    try {
      const { initFollowThrough } = await import('./lib/followThrough.js');
      await initFollowThrough({ vaultPath: process.env.VAULT_PATH });
    } catch (e) { console.error('follow-through failed to start:', e.message); }
    // and age out failures nobody will retry — twelve were sitting in the
    // queue on 4 Sep, four of them ENOTFOUND blips from 9 August
    const stale = await reapStaleErrors();
    if (stale.reaped) console.log(`inbox reaper: aged out ${stale.reaped} stale failure(s)`);
  }).catch((e) => console.error('inbox reaper failed:', e.message));
  // THE CODE SCREEN'S WORKSPACES (10 Oct 2026): Science Atlas and Wren are
  // named once, in server/data/code-workspaces.json, written here with his
  // two folders if there is no file yet (never overwritten), and the old
  // code-commits.json is folded onto the inbox rails once.
  import('./lib/codeWorkspaces.js').then(({ seedWorkspaces }) => seedWorkspaces())
    .then(({ seeded }) => { if (seeded) console.log('code workspaces: named Science Atlas and Wren in server/data/code-workspaces.json'); })
    .catch((e) => console.error('code workspaces seed failed:', e.message));
  // NOVA SHIPS HIS OWN CHANGES (27 Oct 2026): finish a reload check the old
  // process started, mark a ship a restart cut off, sweep 14-day worktrees
  import('./lib/codeShip.js').then(({ expireStuckReloads }) => setInterval(() => expireStuckReloads().catch(() => {}), 5 * 60 * 1000)).catch(() => {});
  import('./lib/codeShip.js').then(({ resumeShipWork }) => resumeShipWork())
    .catch((e) => console.error('code ship resume failed:', e.message));
  import('./lib/codeChanges.js').then(({ migrateCommitsFile }) => migrateCommitsFile())
    .then(({ migrated }) => { if (migrated) console.log(`code commits: moved ${migrated} undo record(s) onto the inbox rails`); })
    .catch((e) => console.error('code commits migration failed:', e.message));
  // THE LEADER'S OLD FOLLOW-UP CARDS (mockup 124): pending ones asked him to
  // answer in the Leader, where there is no answer place now; set down once
  import('./lib/inbox.js').then(({ retireLeaderFollowups }) => retireLeaderFollowups())
    .then(({ retired }) => { if (retired) console.log(`leader: set down ${retired} old follow-up card(s) that had nowhere to be answered`); })
    .catch((e) => console.error('leader follow-up retire failed:', e.message));
  // HIS V-TAPER (16 Oct 2026): one Coach card proposing his goal muscles and
  // goal line, filed once ever (lib/vTaperGoal.js); his yes writes the page
  import('./lib/vTaperGoal.js').then(({ fileVTaperGoalCard }) => fileVTaperGoalCard(process.env.VAULT_PATH))
    .then((r) => { if (r?.filed) console.log(`v-taper goal: card ${r.filed.id} is waiting on his yes`); })
    .catch((e) => console.error('v-taper goal card failed:', e.message));
  // and expire stale time-value drafts (old dispatches/reviews/today-checks)
  // at boot + every 6h, so the pending queue holds only things worth a yes
  const expireTick = () => import('./lib/inbox.js').then(({ expireStaleDrafts }) =>
    expireStaleDrafts().then((n) => { if (n) console.log(`inbox expiry: ${n} stale time-value draft(s) marked expired`); })
  ).catch((e) => console.error('inbox expiry failed:', e.message));
  expireTick();
  setInterval(expireTick, 6 * 3600_000);
  // the Forge's receipts, proofs and artifacts keep only the recent past
  import('./lib/forge.js').then(({ pruneForge }) => pruneForge().then(({ receipts, artifacts }) => {
    if (receipts || artifacts) console.log(`forge: pruned ${receipts} receipt(s), ${artifacts} artifact dir(s)`);
  })).catch(() => {});
  // prune orphaned note-summary caches (deleted notes' files lived forever)
  import('./lib/noteSummaries.js').then(({ pruneStaleSummaries }) =>
    pruneStaleSummaries().then(({ pruned }) => {
      if (pruned) console.log(`summary cache: pruned ${pruned} stale file(s)`);
    })
  ).catch(() => {});

  startHealthInsightScheduler(process.env.VAULT_PATH);
  startCoachReflectionScheduler(process.env.VAULT_PATH);
  startNoticingScheduler(process.env.VAULT_PATH); // judges tomorrow in the evening and today at first wake; most days it stores "ordinary" and asks no model
  startHelloAhead(process.env.VAULT_PATH); // keeps one ordinary hello ready, on the model on this Mac only; a timer never spends money
  startFollowUpScheduler(process.env.VAULT_PATH); // calendar "did it happen?" — evening for today, morning for yesterday
  startDispatchScheduler(process.env.VAULT_PATH);
  startCompostScheduler(process.env.VAULT_PATH);
  startCommitmentScheduler(process.env.VAULT_PATH);
  // semantic recall: keep the derived vector index level with the vault, so a
  // note written this morning answers by MEANING this morning. Only changed
  // pages are embedded, so a tick is free once the index exists — and if
  // Ollama is not running it says so and recall stays lexical.
  import('./lib/embeddings.js').then(({ startEmbeddingScheduler }) => startEmbeddingScheduler(process.env.VAULT_PATH));
  // form videos: any exercise without one gets one found and written — his
  // explicit grant of autonomy for this lane, 5 Sep (see exerciseVideos.js)
  import('./lib/exerciseVideos.js').then(({ startVideoScheduler }) => startVideoScheduler(process.env.VAULT_PATH));
  // exercise research: a new lift researched and added properly, the library
  // improved weekly (his ask, 25 Sep; see exerciseResearch.js)
  import('./lib/exerciseResearch.js').then(({ startExerciseResearchScheduler }) => startExerciseResearchScheduler(process.env.VAULT_PATH))
    .catch((e) => console.error('exercise research scheduler failed to start:', e.message));
  // Pick it up: the takeaway catalogue refreshed every 14 days, 3–5am (his call, 26 Sep)
  import('./lib/eatOutSources.js').then(({ startEatOutScheduler }) => startEatOutScheduler())
    .catch((e) => console.error('eat-out scheduler failed to start:', e.message));
  startTodoistScheduler(process.env.VAULT_PATH);
  startGuardianScheduler(process.env.VAULT_PATH);
  startOvernightScheduler(process.env.VAULT_PATH);
  // project queues (Projects phase 3): overnight on their own, any time on his press
  import('./lib/projectScheduler.js').then(({ startProjectScheduler }) => startProjectScheduler(process.env.VAULT_PATH))
    .catch((e) => console.error('project scheduler failed to start:', e.message));
  // Mentors: transcripts on this Mac one at a time, reads only after his go and under his ceilings
  if (process.env.NOVA_MENTORS !== '0') {
    import('./lib/mentorQueue.js').then(({ startMentorQueue }) => startMentorQueue(process.env.VAULT_PATH))
      .catch((e) => console.error('mentor queue failed to start:', e.message));
  }
  startTelegramBridge(process.env.VAULT_PATH);
  import('./lib/pulse.js').then(({ startPulseScheduler }) => startPulseScheduler(process.env.VAULT_PATH))
    .catch((e) => console.error('pulse scheduler failed to start:', e.message));
  startMoneyImportScheduler(process.env.VAULT_PATH);
  // the Stash's level checks and gift days (half-hourly, no network) and its
  // price watch (once a day, past 05:00), pushes held through quiet hours
  startStashScheduler(process.env.VAULT_PATH);
  // Shopping: rewards emails every 30 min, today's price reads from 6am, the logos once
  import('./lib/shoppingWatch.js').then(({ startShoppingScheduler }) => startShoppingScheduler(process.env.VAULT_PATH))
    .catch((e) => console.error('shopping scheduler failed to start:', e.message));
  // one shopping list with the Reminders list Siri calls Shopping (19 Oct)
  import('./lib/remindersShop.js').then(({ startRemindersShopSync }) => startRemindersShopSync(process.env.VAULT_PATH))
    .catch((e) => console.error('reminders shop sync failed to start:', e.message));
  startCfoScheduler();
  startMealPrepScheduler(process.env.VAULT_PATH);
  startFoodSuggestScheduler(process.env.VAULT_PATH);
  startTrainingCheckScheduler(process.env.VAULT_PATH);
  startCoachCadenceScheduler(process.env.VAULT_PATH);
  startWeekPlanScheduler(process.env.VAULT_PATH);
  startLeaderScheduler(process.env.VAULT_PATH);
  import('./lib/briefWarm.js').then(({ startBriefWarmScheduler }) => startBriefWarmScheduler(process.env.VAULT_PATH))
    .catch((e) => console.error('brief warm scheduler failed to start:', e.message));
  startHealthDropsScheduler(process.env.VAULT_PATH);
  // the alert layer's daily checks: an HRV drop past the deload threshold, a
  // configured connection off at the morning systems check (tier next)
  import('./lib/alerts.js').then(({ startAlertsScheduler }) => startAlertsScheduler())
    .catch((e) => console.error('alerts scheduler failed to start:', e.message));
  // awake, noted (12 Dec 2026): a line every five minutes with power and lid,
  // so the always-on recount can tell asleep from idle (lib/awakeLog.js)
  import('./lib/awakeLog.js').then(({ startAwakeLog }) => startAwakeLog())
    .catch((e) => console.error('awake log failed to start:', e.message));
  startDailyReviewScheduler(process.env.VAULT_PATH);
  // his Journal backed up to Notion, both ways (mockup 95)
  import('./lib/notionJournal.js').then(({ startNotionJournalScheduler }) => startNotionJournalScheduler(process.env.VAULT_PATH)).catch(() => {});
  // his Wishlist read back from Notion every 15 minutes (and after each write)
  import('./lib/wishlist.js').then(({ startWishlistScheduler }) => startWishlistScheduler()).catch(() => {});
  import('./lib/planToday.js').then(({ startPlanTodayScheduler }) => startPlanTodayScheduler(process.env.VAULT_PATH))
    .catch((e) => console.error('plan-today scheduler failed to start:', e.message));
  // seen, not ticked: the day's plan learns what the log already knows
  import('./lib/planObserve.js').then(({ startPlanObserver }) => startPlanObserver(process.env.VAULT_PATH))
    .catch((e) => console.error('plan observer failed to start:', e.message));
  // his numbers, reviewed each Monday against his weight, food log, Apple
  // Health and training; a change is proposed, never applied (lib/fuelReview.js)
  import('./lib/fuelReview.js').then(({ startFuelReviewScheduler }) => startFuelReviewScheduler(process.env.VAULT_PATH))
    .catch((e) => console.error('fuel-review scheduler failed to start:', e.message));
  import('./lib/weeklyDebrief.js').then(({ startWeeklyDebriefScheduler }) => startWeeklyDebriefScheduler(process.env.VAULT_PATH))
    .catch((e) => console.error('weekly-debrief scheduler failed to start:', e.message));
  import('./lib/reminders.js').then(({ startRemindersScheduler }) => startRemindersScheduler())
    .catch((e) => console.error('reminders scheduler failed to start:', e.message));
  // QUIET HOURS: pushes held before a restart go now, or at the window's end
  import('./lib/push.js').then(({ resumeHeldPushes }) => resumeHeldPushes())
    .then((r) => { if (r.waiting || r.delivered) console.log(`quiet hours: ${r.delivered ? `delivered ${r.delivered} held push(es)` : `${r.waiting} push(es) held for the end of the window`}`); })
    .catch((e) => console.error('held pushes failed to resume:', e.message));
  import('./lib/healthMirror.js').then(({ startHealthMirrorScheduler }) => startHealthMirrorScheduler(process.env.VAULT_PATH))
    .catch((e) => console.error('health-mirror scheduler failed to start:', e.message));
  import('./lib/patternScout.js').then(({ startPatternScoutScheduler }) => startPatternScoutScheduler(process.env.VAULT_PATH))
    .catch((e) => console.error('pattern-scout scheduler failed to start:', e.message));
  import('./lib/autonomyLedger.js').then(({ startAutonomyScheduler }) => startAutonomyScheduler())
    .catch((e) => console.error('autonomy scheduler failed to start:', e.message));
  // the lead, in the hour before a work block — the same edge the Home panel
  // rises on, because that is when he can still act on it (src/workBlock.js)
  import('./lib/leaderReminder.js').then(({ startLeaderReminderScheduler }) => startLeaderReminderScheduler())
    .catch((e) => console.error('leader-reminder scheduler failed to start:', e.message));
  // correlations in his own numbers, Sunday evening — quiet unless something
  // actually held (server/lib/patternsWeekly.js)
  import('./lib/patternsWeekly.js').then(({ startPatternsWeeklyScheduler }) => startPatternsWeeklyScheduler())
    .catch((e) => console.error('patterns-weekly scheduler failed to start:', e.message));
  // the model fail-safe: weekly, asks the CLI what each alias (opus/sonnet/
  // haiku/fable) currently resolves to and keeps the Settings board's labels
  // honest — catches up right after boot too if it's never run or is stale
  // (server/lib/modelWatch.js). Nothing a lane RUNS depends on this; only
  // what he SEES.
  import('./lib/modelWatch.js').then(({ startModelWatchScheduler }) => startModelWatchScheduler())
    .catch((e) => console.error('model-watch scheduler failed to start:', e.message));
  import('./lib/distill.js').then(({ startDistillScheduler }) => startDistillScheduler(process.env.VAULT_PATH))
    .catch((e) => console.error('distill scheduler failed to start:', e.message));
  import('./lib/brainWeek.js').then(({ startBrainWeekScheduler }) => startBrainWeekScheduler(process.env.VAULT_PATH))
    .catch((e) => console.error('brain week scheduler failed to start:', e.message));
  import('./lib/repertoireLane.js').then(({ startRepertoireTopUpScheduler }) => startRepertoireTopUpScheduler(process.env.VAULT_PATH))
    .catch((e) => console.error('repertoire top-up scheduler failed to start:', e.message));
  if (process.env.ICLOUD_USERNAME && process.env.ICLOUD_APP_PASSWORD) {
    startCalendarWatch();
    // pay today's CalDAV round trip once NOW, so the first sync after a
    // restart answers from the warm cache instead of blocking ~10s on iCloud
    import('./lib/calendar.js').then(({ prewarmCalendarCache }) => prewarmCalendarCache()).catch(() => {});
  }

  app.use((err, req, res, next) => {
    // A lane the user switched off is not a fault — it is the setting doing
    // exactly what he asked. Saying "internal error" to that would be the
    // dishonest-degradation failure the whole model board exists to avoid,
    // so it answers 409 carrying the reason in words he can act on.
    if (err?.laneOff) {
      console.log(`lane "${err.laneOff}" is off — refused ${req.method} ${req.originalUrl}`);
      return res.status(409).json({ error: err.message, laneOff: err.laneOff });
    }
    console.error(err);
    res.status(500).json({ error: 'internal error' });
  });

  // Localhost-only by default: tailscale serve proxies from localhost, so the
  // https tailnet URL keeps working, and nothing on the LAN can reach the API
  // directly. Set HOST=0.0.0.0 in .env if something must hit the port raw
  // (e.g. an iOS Shortcut pointed at an IP address instead of the ts.net URL).
  const port = Number(process.env.PORT || 4173);
  // one-round-trip sync for the client — self-proxies to this server's own
  // endpoints so every slice shape stays byte-identical to its route
  app.use('/api', snapshotRouter({ port, token }));

  // THE WRIST DOOR: a second, separate listener that serves ONLY the wrist
  // routes, guarded by per-watch tokens (never API_TOKEN), so it is the one
  // thing that may be put on the public internet (Tailscale Funnel) for a
  // watch with no phone nearby. Loopback only, always; whether Funnel points
  // at it is his switch, not this file's. WRIST_DOOR=0 turns the listener off.
  if (process.env.WRIST_DOOR !== '0') {
    const { createWristDoorApp } = await import('./lib/wristDoor.js');
    const wristPort = Number(process.env.WRIST_PORT || 4176);
    const { wristAskRouter } = await import('./routes/wristAsk.js');
    // talk rides the SAME spoken lane as Siri, forwarded in-process-to-loopback
    const { wristFoodRouter } = await import('./routes/wristFood.js');
    // estimate-by-voice and handoff are door-only (raw audio at route level; the watch's own device id)
    const door = createWristDoorApp({ routers: [wristRouter(process.env.VAULT_PATH), wristFoodRouter(process.env.VAULT_PATH), wristHandoffRouter(), wristAskRouter({ port, token })], idempotency: idempotency() });
    door.listen(wristPort, '127.0.0.1', () => console.log(`Nova wrist door listening on 127.0.0.1:${wristPort}`))
      .on('error', (e) => console.log(`Nova wrist door did not start on ${wristPort}: ${e.message}`));
  }

  const host = process.env.HOST || '127.0.0.1';
  const server = app.listen(port, host, () => {
    console.log(`Nova OS server listening on ${host}:${port}`);
    // the one slow context section, fetched while nobody is waiting on it
    import('./lib/askContext.js').then(({ warmBriefCache }) => warmBriefCache(process.env.VAULT_PATH)).catch(() => {});
    import('./lib/vaultRetrieve.js').then(({ warmRetrieval }) => warmRetrieval(process.env.VAULT_PATH)).catch(() => {});
    // a session saved while its exercise state could not be written
    // (workoutSessions.js healExerciseState) is brought up to date here
    import('./lib/workoutSessions.js').then(({ healExerciseState }) => healExerciseState(process.env.VAULT_PATH))
      .then((n) => { if (n) console.log(`exercise state: brought ${n} lift${n === 1 ? '' : 's'} up to date from the session files`); })
      .catch((e) => console.log(`exercise state: not checked at boot (${e.message})`));
  });
  // the Mac portal's socket (/api/portal/socket) rides this listener, the
  // one tailscale serve fronts; never the wrist door above, which Funnel may
  // put on the internet
  attachPortalSocket(server);
  // the steps' checks run only while a step waits (a sign-in, Screen Sharing)
  import('./lib/macSteps.js').then(({ startStepWatch }) => startStepWatch()).catch((e) => console.log(`mac steps: the watch did not start: ${e.message}`));
  // "I'll remind you next time you're at the Mac": only while the portal was wanted with Screen Sharing off
  import('./lib/sharingNudge.js').then(({ startSharingNudge }) => startSharingNudge()).catch(() => {});

  // Local voice: boot the Kokoro sidecar now (fire-and-forget) so the first
  // spoken reply never pays its ~8s model load. Failure is honest, not
  // fatal — /tts/status keeps answering and the client falls back.
  if (process.env.NOVA_TTS_LOCAL === '1') {
    import('./lib/ttsLocal.js')
      .then(async ({ ensureSidecar, warmSpokenLines }) => {
        await ensureSidecar();
        console.log('tts sidecar warm');
        await warmSpokenLines(); // the voice preview answers instantly from first tap (acks warm per turn: routes/voice.js)
      })
      .catch((e) => console.log(`tts sidecar prewarm failed: ${e.message}`));

    // ACK PRE-RENDER (18 Oct 2026): acks come from a finite set of
    // sentences, so render them all to disk ahead of time rather than at the
    // moment a reply needs one — once 90s after boot (after the sidecar
    // above has had time to warm), then nightly at 03:40 local. Only when
    // the local engine is actually the configured one (a key'd ElevenLabs
    // setup has nothing to pre-render).
    const runAckPrerender = async () => {
      try {
        const { ttsEngine } = await import('./lib/tts.js');
        if (ttsEngine() !== 'local') return;
        const { prerenderAcks } = await import('./lib/ackPrerender.js');
        const out = await prerenderAcks({ vaultPath: process.env.VAULT_PATH, loadMax: 2 });
        console.log(`ack prerender: rendered ${out.rendered}, skipped ${out.skipped}, failed ${out.failed} in ${Math.round(out.ms / 1000)}s`);
      } catch (e) {
        console.error('ack prerender failed:', e.message);
      }
    };
    setTimeout(runAckPrerender, 90_000);
    const scheduleNightlyAckPrerender = () => {
      const now = new Date();
      const next = new Date(now);
      next.setHours(3, 40, 0, 0);
      if (next <= now) next.setDate(next.getDate() + 1);
      setTimeout(() => { runAckPrerender().finally(scheduleNightlyAckPrerender); }, next - now);
    };
    scheduleNightlyAckPrerender();
  }

  // Also listen directly on the Mac's tailnet address (plain HTTP): the
  // shortest road for iOS Shortcuts and the health push — no DNS, no serve
  // proxy, no TLS handshake, just the WireGuard tunnel (which already
  // encrypts) straight to the port. Still invisible to the public internet
  // (100.x routes only inside the tailnet) and still behind the bearer
  // token. Tailscale can be down when we boot (it was, the morning this
  // was written) — so keep trying until the address exists, honestly
  // logging each state.
  //
  // Since 27 Oct 2026 the road is WATCHED, not checked once (lib/tailnetWatch.js):
  // Tailscale switched itself off overnight, his phone could not open Nova, and
  // nothing here noticed. Every minute the watcher reads Tailscale's real
  // state; when it stops, the listener is dropped, Tailscale is turned back on,
  // he is told on Telegram, and the listener is bound again once it runs.
  const { execFile } = await import('node:child_process');
  const { createTailnetWatch } = await import('./lib/tailnetWatch.js');
  const tailscale = (args) => new Promise((resolve) => {
    execFile('tailscale', args, { timeout: 30_000 }, (err, stdout, stderr) => resolve({ ok: !err, stdout: String(stdout || ''), stderr: String(stderr || err?.message || '') }));
  });
  let tailnetServer = null;
  let tailnetIp = null;
  const bindTailnet = (ip) => {
    if (!ip || (tailnetServer && tailnetIp === ip)) return;
    if (tailnetServer) { try { tailnetServer.close(); } catch { /* already closed */ } tailnetServer = null; }
    const s = app.listen(port, ip, () => console.log(`Nova OS server also on tailnet http://${ip}:${port}`));
    s.on('error', (e) => { console.error(`tailnet bind failed: ${e.message}`); if (tailnetServer === s) { tailnetServer = null; tailnetIp = null; } });
    attachPortalSocket(s); // the portal's socket on the tailnet address too (lib/macPortal.js)
    tailnetServer = s;
    tailnetIp = ip;
  };
  const dropTailnet = () => {
    if (!tailnetServer) return;
    try { tailnetServer.close(); } catch { /* already closed */ }
    tailnetServer = null;
    tailnetIp = null;
    console.log('tailnet listener dropped: Tailscale is not running on the Mac');
  };
  const tellHim = async (text) => {
    const { sendTelegramText } = await import('./lib/telegram.js');
    await sendTelegramText(text);
  };
  const tailnetWatch = createTailnetWatch({ exec: tailscale, tell: tellHim, onUp: bindTailnet, onDown: dropTailnet });
  const watchTick = () => tailnetWatch.tick().catch((e) => console.error(`tailnet watch failed: ${e.message}`));
  await watchTick();
  if (tailnetWatch.state !== 'Running') console.log(`tailnet bind pending: Tailscale is ${tailnetWatch.state || 'not answering'} on the Mac; watching every 60s`);
  setInterval(watchTick, 60_000).unref?.();
}

main();
