import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Router } from 'express';
import { startGreeting, getMessageJob, prewarmAsk, conversationGone } from '../lib/claudeCode.js';
import { startAsk } from '../lib/askDispatch.js';
import { sharedJobWatch } from '../lib/codeJobStore.js';
import { composeDispatch } from '../lib/dispatch.js';
import { ttsConfigured, ttsEngine, ttsReady, listVoices, synthesize } from '../lib/tts.js';
import { buildAskContext, todayLocalContext } from '../lib/askContext.js';
import { tryReflex } from '../lib/reflex.js';
import { composeShow } from '../lib/morningShow.js';
import { lintSpoken } from '../../src/spokenLint.js';
import { normWhere, whereLine, suppressGlass, forceConfirmFor, handsFreeWhere } from '../lib/register.js';
import { makeGreetClaim } from '../lib/greetClaim.js';
import { makeOccasionOffer, isAllDay } from '../lib/daySense.js';

// Who answered, for the conversation record: an answer from the model on
// his Mac carries it, and (27 Oct, local first) so does a Claude answer this
// Mac escalated, with why (lib/askDispatch.js, lib/conversationLog.js). An
// ordinary Claude answer carries nothing. Exported for its test.
export const viaOf = (result) => {
  if (result?.provider === 'local') return { provider: 'local', fallback: !!result.fallback, ...(result.reason ? { reason: result.reason } : {}) };
  if (result?.provider === 'claude' && result.escalated === true) return { provider: 'claude', escalated: true, ...(result.reason ? { reason: result.reason } : {}) };
  return {};
};

// The voice line: Ask Nova (read-only Q&A job over the vault, polled via the
// shared /claude-code/message/:jobId endpoint) and the ElevenLabs TTS proxy.

// Shortcuts variable NAMES, which arrive when a JSON body row holds typed
// text where the variable token was meant to go. They are valid strings, so
// nothing upstream can tell them from a real question — only this list can.
const PLACEHOLDER_QUESTIONS = new Set([
  'provided input', 'shortcut input', 'dictated text', 'ask nova', 'text',
  'spoken text', 'input', 'question', 'variable',
]);

// WHERE HE IS SPEAKING FROM. The Mac verbs (lib/macHand.js) act on the Mac
// this server runs on, so "open my calendar" means "on this screen" only when
// he is sitting at it. The app says so (src/macTargets.js isMacDevice); an
// older build falls back to its browser's user agent. Siri, Shortcuts and
// Telegram say nothing, and count as "not at the Mac".
// DRIVING: the Coach's and the Leader's jobs carry no glass either; the poll
// (routes/claudeCode.js) strips it when the job says so
function markNoGlass(jobId, place) {
  if (!suppressGlass(place)) return;
  const job = getMessageJob(jobId);
  if (job) job.noGlass = true;
}

// THE PUSH THAT WAKES HIM (18 Oct 2026): an ask that finishes while the
// phone is frozen mid-poll raises a tier-now alert (lib/alerts.js
// watchAnswer); a client that keeps polling never sees one. `ask` is his own
// words, so the notice can say what the answer is about. The same job is
// written to disk once it settles (1 Jan 2027), so a restart before his phone
// collects the answer no longer loses it.
function watchAnswerFor(jobId, agent, ask = '') {
  sharedJobWatch(getMessageJob).add(jobId);
  import('../lib/alerts.js')
    .then(({ watchAnswer }) => watchAnswer(jobId, { agent, ask, getJob: getMessageJob }))
    .catch(() => { /* an unwatched answer is today's behaviour, not a fault */ });
}

export function fromMacOf(req) {
  const d = req?.body?.device;
  if (d === 'mac') return true;
  if (d) return false;
  const ua = String(req?.headers?.['user-agent'] || '');
  return /Mozilla/.test(ua) && /Macintosh/.test(ua) && !/iPhone|iPad|Mobile/.test(ua);
}

// THE ACK, COMPOSED AND ALREADY IN THE VOICE (15 Oct 2026, lib/acks.js).
// When a turn goes to a model lane, the reply is seconds away; the ack is
// his own noun said back ("Checking your sleep this week."), composed by code
// against today's ledger, and synthesized NOW so the client's /api/tts for it
// lands on the audio cache (lib/ttsLocal.js, keyed voice|speed|text) instead
// of queueing a fresh synthesis. `voiceId` is the one the client will ask
// /api/tts for (absent = the engine's default, exactly as /api/tts treats
// it). ElevenLabs has no cache to warm, so it is skipped: a paid round trip
// for a line the client fetches anyway would be spent twice.
export async function ackForTurn({ question, lane, voiceId, topic = null } = {}, deps = {}) {
  try {
    const next = deps.nextAck || (await import('../lib/acks.js')).nextAck;
    const ack = await next({ question, lane, topic });
    if (!ack) return null;
    const engine = deps.engine ? deps.engine() : ttsEngine();
    if (engine === 'local') {
      const synth = deps.synthesize || synthesize;
      Promise.resolve().then(() => synth(ack.text, typeof voiceId === 'string' && voiceId ? voiceId : undefined)).catch(() => { /* the client's own fetch covers it */ });
    }
    return { id: ack.id, text: ack.text };
  } catch (e) {
    console.log(`ack skipped: ${e.message}`);
    return null;
  }
}

// Standby and the idiom table never sink a turn: a fault in either is the
// turn going on exactly as it would have without them.
async function standbyAnswer(raw) {
  try {
    const { answerStandby } = await import('../lib/standby.js');
    return await answerStandby(raw);
  } catch (e) {
    console.log(`standby skipped: ${e.message}`);
    return null;
  }
}
async function expandIdiomsSafe(raw) {
  try {
    const { expandIdioms } = await import('../lib/idioms.js');
    return expandIdioms(raw);
  } catch {
    return raw;
  }
}

// ---- the hello's helpers (26 Dec 2026) -------------------------------------

async function readPlanSafe(dateISO) {
  try {
    const { readAllowedPlan: readPlan } = await import('../lib/ownTouches.js');
    return await readPlan(dateISO);
  } catch { return null; }
}

/** The planned version for this arrival, or null: only on a day the Noticing
 *  judged worth a word, and only a version that exists. */
export function plannedHello(plan, variant) {
  if (!plan || plan.kind === 'ordinary' || !plan.hello?.id) return null;
  const t = plan.hello[variant];
  return typeof t === 'string' && t.trim() ? t.trim() : null;
}

const planLabels = (plan) => (Array.isArray(plan?.facts) ? plan.facts.map((f) => f?.label).filter((l) => typeof l === 'string' && l) : []);

/** The end of that local day: how long a planned hello stays sayable. */
export function endOfDay(now) {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
}

/** The date of the day a nod points at: its own 'nod' row in the ledger
 *  carries it; failing that, the day's reading lists what is ahead. */
async function nodOccasion(vaultPath, nod, today, rows) {
  const own = rows.find((r) => r.gesture === 'nod' && r.ref === nod.id && typeof r.occasion === 'string');
  if (own) return own.occasion;
  try {
    const { getReading } = await import('../lib/daySense.js');
    const reading = await getReading(vaultPath, today);
    const item = (reading?.ahead || []).find((a) => a?.id === nod.about);
    return typeof item?.date === 'string' ? item.date : null;
  } catch { return null; }
}

/** The nod an ordinary day's first hello carries, or null: the stored plan
 *  says ordinary, holds a validated nod, and no landing of it is recorded. */
async function nodDue(plan, today) {
  try {
    if (!plan || plan.kind !== 'ordinary' || plan.date !== today) return null;
    const nod = plan.nod;
    if (!nod?.id || typeof nod.text !== 'string' || !nod.text.trim()) return null;
    const { readLedger } = await import('../lib/ownAccordLedger.js');
    const rows = await readLedger({ sinceDays: 30 });
    const landed = rows.some((r) => r.gesture === 'landed' && r.what === 'nod' && (r.ref === nod.id || (Array.isArray(r.evidence) && r.evidence[0] === nod.about && r.date === today)));
    return landed ? null : { id: nod.id, about: nod.about, text: nod.text.trim() };
  } catch { return null; }
}

export function voiceRouter(vaultPath, deps = {}) {
  // what the date itself is (a public holiday, a widely marked day). A test
  // passes its own, so a suite run on a real holiday reads the same as any day.
  const dateFactsFor = deps.dateFacts || (async (dateISO) => (await import('../lib/publicHolidays.js')).dateSignals(dateISO));
  const router = Router();
  const greetClaim = makeGreetClaim();
  const occasionOffer = makeOccasionOffer();
  // the lead-up nod: a landed row names the day it nodded to (lib/ownAccordLedger.js)
  async function landNod(nodId, today) {
    try {
      const plan = await readPlanSafe(today);
      const nod = plan?.nod;
      if (!nod || nod.id !== nodId || !nod.about) return null;
      const { appendLedger, readLedger } = await import('../lib/ownAccordLedger.js');
      const rows = await readLedger({ sinceDays: 30 });
      if (rows.some((r) => r.gesture === 'landed' && r.what === 'nod' && r.ref === nod.id)) return null;
      const occasion = await nodOccasion(vaultPath, nod, today, rows);
      return await appendLedger({ date: today, gesture: 'landed', what: 'nod', ref: nod.id, evidence: [nod.about], occasion });
    } catch (e) {
      console.error(`greeted: the nod's landing was not written: ${e.message}`);
      return null;
    }
  }

  // Standby, as the snapshot and the island read it (lib/standby.js).
  router.get('/voice/standby', async (req, res) => {
    try {
      const { standbyState } = await import('../lib/standby.js');
      res.json(standbyState());
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });
  // the island's "I'm back" tap: the end his words reach, with the same line
  router.post('/voice/standby/end', async (req, res) => {
    try {
      const { clearStandby } = await import('../lib/standby.js');
      const { text, landed } = await clearStandby();
      res.json({ text, standby: { on: false, until: null, landed: landed.map((x) => ({ kind: x.kind, text: x.text, at: x.at })) } });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // Live context injected on the FIRST turn of a conversation; resumed turns
  // already carry it. Shared builder (lib/askContext.js) so the Voice
  // screen, the Siri sync ask, and the Telegram bridge can never drift.
  // Is the conversation his phone names still on this Mac? One the local model
  // opened has no Claude journal and is not gone: claudeOptsFor carries it over.
  const goneCheck = async () => {
    const { isLocalOnlySession } = await import('../lib/localAsk.js');
    return (id) => !isLocalOnlySession(id) && conversationGone(vaultPath, id);
  };
  const askContext = (sessionId, opts) => buildAskContext(vaultPath, sessionId, opts);
  // a project page's turn (Projects T7): an id the kernel or the linked list
  // could own; anything else is ignored, never trusted as a path
  const projectIdOf = (body) => (typeof body?.projectId === 'string' && /^([0-9a-f]{8}|repo|atlas|wren)$/.test(body.projectId) ? body.projectId : null);
  // "Tell me" on a project's card (phase 2): the record id of the document
  const docRefOf = (body) => (typeof body?.docRef === 'string' && /^[0-9a-f]{8}$/.test(body.docRef) ? body.docRef : null);
  // the document Tell me attached, on the turns after the tap (T8)
  const heldDocOf = (body) => (typeof body?.heldDocRef === 'string' && /^[0-9a-f]{8}$/.test(body.heldDocRef) ? body.heldDocRef : null);
  const projectOpts = (pid, extra = {}) => (pid ? { ...extra, projectId: pid, repoRoot: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..') } : (Object.keys(extra).length ? extra : undefined));

  // PHOTOS AND VIDEOS WITH A QUESTION (lib/attachments.js): stored here,
  // then named by id on the ask that follows. The question carries the
  // material as a preamble the model reads with its Read tool.
  router.post('/attachments', async (req, res) => {
    try {
      const { storeAttachments } = await import('../lib/attachments.js');
      const stored = await storeAttachments(req.body?.files);
      res.json({ id: stored.id, count: stored.items.length, items: stored.items.map((i) => ({ kind: i.kind, frames: i.frames?.length || 0, error: i.error || null })) });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  // A NEW PROJECT, BY HIS SPOKEN YES ("start a separate new project?"):
  // the intake opened with his words, polled like any Nova turn.
  router.post('/voice/intake', async (req, res) => {
    try {
      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      if (!text) return res.status(400).json({ error: 'say what the project is' });
      const { startVoiceIntake } = await import('../lib/voiceIntake.js');
      const { jobId, sessionId } = await startVoiceIntake(vaultPath, { text });
      watchAnswerFor(jobId, 'nova', text);
      res.json({ jobId, intake: { sessionId } });
    } catch (e) {
      res.status(e.code === 'intake' ? 400 : 500).json({ error: e.message });
    }
  });

  // he called a spoken project setup off from the chip (or New chat): its
  // pending card is withdrawn, nothing is created
  router.post('/voice/intake/cancel', async (req, res) => {
    try {
      const { cancelVoiceIntake } = await import('../lib/voiceIntake.js');
      res.json({ withdrawn: await cancelVoiceIntake(String(req.body?.sessionId || '')) });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // NOVA'S EYES (8 Nov 2026, lib/see.js): one frame from his Mac's camera,
  // labelled boxes back from the model on this Mac, or what is being held.
  // HIS PHONE AS THE CAMERA (lib/cameraRelay.js): the phone posts frames,
  // the Mac shows the latest and the model looks at the same one
  router.post('/camera/frame', async (req, res) => {
    const { setFrame } = await import('../lib/cameraRelay.js');
    const r = setFrame(req.body?.image, { from: typeof req.body?.from === 'string' ? req.body.from : 'phone' });
    if (r.error) return res.status(400).json({ error: r.error });
    res.json(r);
  });
  router.get('/camera/frame', async (req, res) => {
    const { latestFrame } = await import('../lib/cameraRelay.js');
    const f = latestFrame();
    if (!f) return res.status(404).json({ error: 'no live frame' });
    res.set({ 'Content-Type': f.type, 'Cache-Control': 'no-store', 'X-Frame-Seq': String(f.seq), 'X-Frame-At': new Date(f.at).toISOString() });
    res.end(f.buf);
  });
  // the post box the phone and the Mac find each other through (WebRTC)
  router.post('/camera/signal', async (req, res) => {
    const { leave } = await import('../lib/cameraSignal.js');
    const r = leave({ role: req.body?.role, type: req.body?.type, sdp: req.body?.sdp || null, candidate: req.body?.candidate || null });
    if (r.error) return res.status(400).json({ error: r.error });
    res.json(r);
  });
  router.get('/camera/signal', async (req, res) => {
    const { read } = await import('../lib/cameraSignal.js');
    const r = read({ role: String(req.query.role || ''), since: Number(req.query.since || 0) });
    if (r.error) return res.status(400).json({ error: r.error });
    res.json(r);
  });
  router.get('/camera/state', async (req, res) => {
    const { relayState } = await import('../lib/cameraRelay.js');
    res.json(relayState());
  });

  router.post('/see', async (req, res) => {
    try {
      const { see, seeLine, warmSee } = await import('../lib/see.js');
      if (req.body?.warm === true) { const w = await warmSee(); console.log(`see: warm ${w.ok ? `${w.ms}ms` : `failed (${w.error})`} ${w.model}`); return res.json(w); }
      let image = typeof req.body?.image === 'string' ? req.body.image : '';
      // the phone's frame, when the Mac is looking through the phone
      if (!image && req.body?.source === 'phone') {
        const { latestDataUrl } = await import('../lib/cameraRelay.js');
        image = latestDataUrl() || '';
        if (!image) return res.json({ error: 'the phone is not sending a picture right now', said: "I can't see through the phone right now." });
      }
      if (!image) return res.status(400).json({ error: 'image is required' });
      const want = typeof req.body?.want === 'string' && req.body.want.trim() ? req.body.want.trim().slice(0, 120) : null;
      const held = req.body?.held === true;
      const out = await see(image, { want, held });
      console.log(`see: ${out.error ? `failed (${out.error})` : held ? `held=${JSON.stringify(out.held)}` : `${(out.boxes || []).length}/${(out.all || []).length} box(es)${want ? ` for "${want}"` : ''}`} ${out.ms ? `${out.ms}ms` : ''} ${out.model || ''}`);
      res.json({ ...out, said: seeLine(out, { want }) });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  router.post('/ask', async (req, res) => {
    try {
      let question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
      if (!question) return res.status(400).json({ error: 'question is required' });
      // HIS WORDS, UNDRESSED. The client prepends a situation block ("[On his
      // screen right now — …]") whenever a card is up, a workout is live, or
      // he is on another screen. That block is for the MODEL. Matching the
      // reflex, the verbs or the lane against it defeated all three the
      // moment anything was on screen — found in the live audit, 7 Sep: "tick
      // off X" answered from the API and reached the model in the app. Every
      // matcher reads `raw`; only the model gets the dressed version.
      const raw = typeof req.body?.raw === 'string' && req.body.raw.trim() ? req.body.raw.trim() : question;
      // WHERE HE IS (src/where.js, lib/register.js): bounded here, never
      // trusted. It switches the register lines and, driving, the glass and
      // the confirm tier; nothing else. Absent (an older build) is 'unknown'.
      const ctx = { fromMac: fromMacOf(req), where: normWhere(req.body?.where) };
      // attached material rides in front of the words; a reflex or a verb
      // never sees it (they answer from the record, not from a photo)
      let attachmentPreamble = '';
      if (typeof req.body?.attachmentId === 'string' && req.body.attachmentId) {
        const { loadAttachment, attachmentPreamble: pre } = await import('../lib/attachments.js');
        const att = await loadAttachment(req.body.attachmentId);
        if (!att) return res.status(400).json({ error: 'those attachments are gone — attach them again' });
        attachmentPreamble = pre(att);
      }
      // NO LENGTH LIMIT ON WHAT HE SAYS. His instruction, 10 Sep 2026, after
      // a long spoken turn was refused outright: "This should not be a
      // limiting factor ever. If the cost ends up being higher than it is
      // what it is but there should be no limit." The ceiling below is not a
      // budget — it is the point past which the payload cannot be a person
      // talking, and it exists only so a runaway client cannot post a
      // megabyte into a prompt. Nothing he could say reaches it.
      if (question.length > 200_000) return res.status(400).json({ error: 'that payload is far larger than anything spoken — it looks like a client fault' });
      // WHERE HAS THE PLAN GOT TO? (1 Nov 2026) "I still can't see the plan
      // yet" was caught below as a CORRECTION, re-planned with his complaint as
      // the instruction, and answered with the same canned line as five
      // minutes before. A status question about a plan inside the follow-up
      // window is answered from the record, by code, before anything else can
      // take it; "retry" on a plan with a failed step runs that step again.
      if (!attachmentPreamble) {
        try {
          const fu = await import('../lib/planFollowUp.js');
          const asksStatus = fu.isPlanStatusQuestion(raw);
          const asksRetry = !asksStatus && fu.isPlanRetryRequest(raw);
          // "retry" reaches back a day: the report that named the failed step
          // says "say retry", and he may answer it after the follow-up window
          const pl = asksStatus ? await fu.recentPlanContext({ phases: fu.STATUS_PHASES })
            : asksRetry ? await fu.recentPlanContext({ phases: ['finished'], windowMs: fu.RETRY_WINDOW_MS }) : null;
          if (pl && asksStatus) {
            const { plainCause } = await import('../lib/plainCause.js');
            const text = fu.planStatusLine(pl.record, { cause: plainCause });
            console.log(`ask → plan status (${pl.record.id}, ${pl.phase}) q=${JSON.stringify(raw.slice(0, 80))}`);
            return res.json({
              text,
              reflex: true,
              // the client re-attaches its watch: the proposal is drawn again
              // (it may never have been, if his phone slept through the first
              // watch), a run is followed to its report
              plan: { recordId: pl.record.id, status: pl.phase, ...(pl.phase === 'proposed' ? { show: true } : {}), ...(pl.phase === 'running' ? { run: true } : {}) },
            });
          }
          if (pl && asksRetry && pl.phase === 'finished') {
            const { failedSteps, retryFailedSteps } = await import('../lib/planner.js');
            const failed = failedSteps(pl.record);
            if (failed.length) {
              await retryFailedSteps(vaultPath, pl.record.id);
              const { CAPABILITIES } = await import('../lib/capabilities.js');
              const who = [...new Set(failed.map((s) => CAPABILITIES[s.capability]?.agent || s.capability))].join(' and ');
              console.log(`ask → plan retry (${pl.record.id}: ${failed.map((s) => s.id).join(',')})`);
              return res.json({
                text: `Running the ${who} step${failed.length === 1 ? '' : 's'} again, sir. The new report comes back here.`,
                reflex: true,
                plan: { recordId: pl.record.id, status: 'running', run: true },
              });
            }
          }
        } catch (e) {
          console.log(`ask: plan status skipped (${e.message})`);
        }
      }
      // The Reflex Layer: a direct question the live record already answers
      // never reaches the model. Code answers in <1s; a miss falls through
      // silently to the normal ask. (lib/reflex.js; MORNING-SHOW-PLAN.md)
      // A "TELL ME" SEED (Projects phase 2) is Nova's turn about one document:
      // no reflex, verb, plan amend or specialist lane may take it, and it
      // starts its own conversation so the document is in its context
      const docTurn = !!(projectIdOf(req.body) && docRefOf(req.body));
      // A PROJECT BEING SET UP BY VOICE (lib/voiceIntake.js): while the client
      // holds an intake session, his words are the intake's next turn. Nothing
      // else takes them; the job comes back in the shape every Nova turn has.
      const intakeSid = typeof req.body?.intakeSessionId === 'string' && /^[0-9a-f-]{36}$/.test(req.body.intakeSessionId) ? req.body.intakeSessionId : null;
      if (intakeSid) {
        const { startVoiceIntake } = await import('../lib/voiceIntake.js');
        const { jobId, sessionId: isid } = await startVoiceIntake(vaultPath, { text: raw, sessionId: intakeSid });
        watchAnswerFor(jobId, 'nova', raw);
        return res.json({ jobId, intake: { sessionId: isid } });
      }
      const reflex = attachmentPreamble || docTurn ? null : await tryReflex(raw).catch(() => null);
      if (reflex) {
        console.log(`reflex hit [${reflex.matched}] q=${JSON.stringify(question.slice(0, 80))} reply=${reflex.text.length}ch`);
        import('../lib/spokenLog.js').then(({ logSpoken }) => logSpoken('reflex', reflex.text)).catch(() => {});
        return res.json({ text: reflex.text, reflex: true, card: reflex.card || null });
      }
      // STANDBY ("take five" / "I'm back", lib/standby.js): code sets or ends
      // it and says the line; no model. Strict: only a whole-utterance idiom.
      const standby = attachmentPreamble || docTurn ? null : await standbyAnswer(raw);
      if (standby) {
        console.log(`standby ${standby.standby.on ? 'on' : 'off'} q=${JSON.stringify(question.slice(0, 80))}`);
        import('../lib/spokenLog.js').then(({ logSpoken }) => logSpoken('standby', standby.text)).catch(() => {});
        return res.json({ text: standby.text, reflex: true, standby: standby.standby });
      }
      // HIS WORDS CLOSE A CONCERN (lib/concernClose.js): "my shoulder is fine"
      // updates the Injury Log before any model, so the record cannot go on
      // disagreeing with him. Said alone it is answered here in one line;
      // inside a longer turn the rest still goes to whoever answers.
      const { hearClosure } = await import('../lib/concernClose.js');
      const closing = attachmentPreamble || docTurn ? null : await hearClosure(vaultPath, raw, { forceConfirm: forceConfirmFor(ctx.where.place) }).catch(() => null);
      if (closing?.whole) {
        console.log(`concern closure q=${JSON.stringify(question.slice(0, 80))}`);
        import('../lib/spokenLog.js').then(({ logSpoken }) => logSpoken('verb', closing.said)).catch(() => {});
        return res.json({ text: closing.said, reflex: true, acted: closing.acted || null, proposal: closing.proposal || null });
      }
      if (closing?.note) question = `${closing.note}\n\n${question}`;
      // THE VERBS' FAST PATH: a command the grammar is sure about ("tick off
      // the eggs", "had lunch", "move dentist to errands") runs here against
      // his real lists — no model, a receipt with undo, honest "which one?"
      // when his words fit two things. (lib/verbs.js)
      const { tryCommand } = await import('../lib/verbs.js');
      // a plan he has not approved yet owns his next sentence (below): the
      // jobs' grammar stands aside so "research X instead" amends the plan
      // rather than starting a second job beside it
      let deferJobs = false;
      try {
        const { recentPlanContext, isAffirmativeOrNegative } = await import('../lib/planFollowUp.js');
        const pl = await recentPlanContext();
        deferJobs = pl?.phase === 'proposed' && !isAffirmativeOrNegative(raw);
      } catch { /* no plan context: nothing to defer to */ }
      // the idiom table (lib/idioms.js): "knock the eggs off the list" said
      // as the strict grammar's "tick the eggs off the list"; anything else
      // reaches tryCommand exactly as he said it
      const commandText = await expandIdiomsSafe(raw);
      const command = attachmentPreamble || docTurn ? null : await tryCommand(vaultPath, commandText, { fromMac: ctx.fromMac, deferJobs, forceConfirm: forceConfirmFor(ctx.where.place) }).catch(() => null);
      if (command) {
        console.log(`verb ${command.miss ? 'miss' : 'hit'} [${command.matched}] q=${JSON.stringify(question.slice(0, 80))}`);
        import('../lib/spokenLog.js').then(({ logSpoken }) => logSpoken('verb', command.text)).catch(() => {});
        return res.json({ text: command.text, reflex: true, acted: command.acted || null, proposal: command.proposal || null, modelChoicePending: command.modelChoicePending || null });
      }
      // DELEGATION, INVISIBLE (Verbs phase 2). A training question is the
      // Coach's and a question about his people is the Leader's — the same
      // deterministic router the palette uses decides, and the specialist's
      // OWN turn (its context, its proposal vocabulary, its session) answers
      // in this transcript. No screen change; the reply says who spoke.
      const { routeIntent, followUpLane } = await import('../lib/intentRouter.js');
      // who spoke last rides with the ask; a plain follow-up stays with them
      const routed = followUpLane(routeIntent(raw).lane, raw, { lastAgent: req.body?.lastAgent, lastAgentAt: req.body?.lastAgentAt });
      const lane = docTurn ? 'ask' : routed.lane;
      if (routed.sticky) console.log(`ask → ${lane} (sticky: ${routed.why})`);
      if (attachmentPreamble) question = `${attachmentPreamble}\n\n${question}`;
      // A CORRECTION TO A PLAN HE HAS NOT YET APPROVED CHANGES THE PLAN.
      // 21 Sep: the card said no agent could read his program; he said the
      // Coach can; the words went to a chat that had never seen the plan, and
      // the plan ran as written. Now: a proposed plan inside the follow-up
      // window makes his next sentence — unless it is a bare yes or no, or
      // plainly for a specialist — the correction, and the planner re-plans
      // with it. Deterministic: no model decides whether he meant the plan.
      let planLive = null;
      try {
        const { recentPlanContext, isAffirmativeOrNegative, describePlanForModel } = await import('../lib/planFollowUp.js');
        planLive = docTurn ? null : await recentPlanContext();
        if (planLive?.phase === 'proposed' && !isAffirmativeOrNegative(raw) && !routed.sticky && (lane === 'ask' || lane === 'coach' || lane === 'research')) {
          const { amendPlan } = await import('../lib/planner.js');
          const { amendReplyLine } = await import('../lib/planFollowUp.js');
          // how many corrections this plan already carries: the reply names
          // the count, so a second correction never hears the first's line
          const { getRecord } = await import('../lib/inboxStore.js');
          let depth = 0;
          for (let r = planLive.record; r?.amends && depth < 10; depth += 1) r = await getRecord(r.amends).catch(() => null);
          const amended = await amendPlan(vaultPath, planLive.record.id, raw);
          console.log(`ask → plan amended (${planLive.record.id} → ${amended.id}) q=${JSON.stringify(raw.slice(0, 80))}`);
          return res.json({
            text: amendReplyLine(depth),
            reflex: true,
            plan: { recordId: amended.id, replaces: planLive.record.id },
          });
        }
        // Running, paused or just finished: the model is handed the plan as
        // it stands, so it answers about THIS work rather than a memory of it.
        if (planLive && (lane === 'ask' || lane === 'coach')) {
          question = `[The plan he is most likely referring to — ${planLive.phase}, ${Math.round(planLive.ageMs / 60000)} min ago:\n${describePlanForModel(planLive.record)}]\n\n${question}`;
        }
      } catch (e) {
        console.log(`ask: plan follow-up skipped (${e.message})`);
      }
      if (lane === 'coach') {
        const { startCoachTurn } = await import('../lib/coachTurn.js');
        const coachSession = typeof req.body?.coachSessionId === 'string' && req.body.coachSessionId ? req.body.coachSessionId : null;
        // his words to the Coach, from Nova's door: they count as they do in
        // the Coach tab (lib/consult.js markHisWords; his call, 3 Oct)
        const { markHisWords } = await import('../lib/consult.js');
        markHisWords(question);
        // spoken: the same flag Nova's lane reads below; on a spoken turn the
        // Coach speaks its first sentence before any tool call (coachTurn.js)
        const jobId = await startCoachTurn(vaultPath, { question, sessionId: coachSession, liveSession: req.body?.liveSession || null, where: ctx.where, spoken: req.body?.spoken === true });
        markNoGlass(jobId, ctx.where.place);
        watchAnswerFor(jobId, 'coach', raw);
        console.log(`ask → coach (${coachSession ? 'resumed' : 'new'}) q=${JSON.stringify(question.slice(0, 60))}`);
        const ack = await ackForTurn({ question: raw, lane: 'coach', voiceId: req.body?.voiceId });
        // A DEEP ASK ("re-evaluate my program") thinks at high effort and takes
        // longer, so code hands the client one line to speak AFTER the ack
        // (lib/intentRouter.js DEEP_LINE). Never written by a model.
        const { isDeepAsk, DEEP_LINE } = await import('../lib/intentRouter.js');
        const deepLine = isDeepAsk(raw) ? DEEP_LINE : null;
        return res.json({ jobId, agent: 'coach', ...(ack ? { ack } : {}), ...(deepLine ? { deepLine } : {}) });
      }
      if (lane === 'leader') {
        const { startAskLeader } = await import('../lib/claudeCode.js');
        const { leaderLiveLine, buildLeaderChatContext } = await import('../lib/leader.js');
        const leaderSession = typeof req.body?.leaderSessionId === 'string' && req.body.leaderSessionId ? req.body.leaderSessionId : null;
        // his words to the Leader, from Nova's door, count as they do in the
        // Leader chat (lib/consult.js markHisWords; his call, 3 Oct)
        const { markHisWords } = await import('../lib/consult.js');
        let jobId;
        // where he is rides in front of the model's copy only; his words
        // (markHisWords) stay his
        const wl = whereLine(ctx.where.place);
        const placed = (q) => (wl ? `${wl}\n\n${q}` : q);
        // spoken: he will hear it, so the Leader thinks one step under his
        // board and says a sentence before any VIS line (claudeCode.js
        // leaderTurnEffort, LEADER_SPEAK_FIRST; his yes, 5 Dec 2026)
        const spoken = req.body?.spoken === true;
        if (leaderSession) {
          const fresh = await leaderLiveLine().catch(() => '');
          const q = fresh ? `[Live now — trust this over anything earlier in this conversation: ${fresh}]\n\n${question}` : question;
          markHisWords(q);
          jobId = startAskLeader(vaultPath, { question: placed(q), sessionId: leaderSession, spoken });
        } else {
          markHisWords(question);
          jobId = startAskLeader(vaultPath, { question: placed(question), context: await buildLeaderChatContext(vaultPath), sessionId: null, spoken });
        }
        markNoGlass(jobId, ctx.where.place);
        watchAnswerFor(jobId, 'leader', raw);
        console.log(`ask → leader (${leaderSession ? 'resumed' : 'new'})`);
        const ack = await ackForTurn({ question: raw, lane: 'leader', voiceId: req.body?.voiceId });
        return res.json({ jobId, agent: 'leader', ...(ack ? { ack } : {}) });
      }
      // THE PWA SESSION IS GUARDED like the spoken one (lib/askSession.js):
      // a conversation older than a day, from another day, or past forty
      // turns starts fresh — its deep context would be a snapshot of some
      // other day. The client persists whatever id comes back.
      const { guardAskSession } = await import('../lib/askSession.js');
      // (T8) a Tell me turn keeps the Voice conversation's own session: the
      // document goes on its live line instead (docPlacement, below)
      const guard = guardAskSession(typeof req.body?.sessionId === 'string' && req.body.sessionId ? req.body.sessionId : null, Date.now(), { gone: await goneCheck() });
      if (guard.reason) console.log(`ask: fresh session — ${guard.reason}`);
      const sessionId = guard.sessionId;
      // Resumed turns get the volatile refresh (today's numbers + the
      // platform ledger + his current standing rules) as a live line — his
      // PWA conversation persists for days, and turn-1 context alone left
      // Nova blind to everything handed to the platform since (observed 20
      // Aug: "what's the last video I gave you?" answered from chat memory).
      const { resumedRefreshContext } = await import('../lib/askContext.js');
      let liveLine = sessionId ? await resumedRefreshContext(vaultPath).catch(() => '') : '';
      // A PROJECT ATTACHED MID-CONVERSATION (1 Nov 2026): a resumed turn carries
      // no context, so the first turn after he attaches one carries its
      // section on the live line, once (`projectFresh`). Absent, unchanged.
      if (sessionId && req.body?.projectFresh === true && projectIdOf(req.body)) {
        const { projectContextSection } = await import('../lib/projectContext.js');
        const section = await projectContextSection(vaultPath, projectIdOf(req.body), { repoRoot: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..') }).catch(() => '');
        if (section) liveLine = liveLine ? `${liveLine}\n\n${section}` : section;
      }
      // THE DOCUMENT TELL ME ATTACHED (T8): on a resumed turn it rides the live
      // line once; on a fresh context it rides the context (src docPlacement)
      const { docPlacement, projectDocSection } = await import('../lib/projectContext.js');
      const docPlace = projectIdOf(req.body) ? docPlacement({ docRef: docRefOf(req.body), heldDocRef: heldDocOf(req.body), sessionId }) : { live: null, context: null };
      if (docPlace.live) {
        const doc = await projectDocSection(vaultPath, projectIdOf(req.body), docPlace.live).catch((e) => `NOTE — the document he asked about FAILED to load this turn (${e.message}). Say so.`);
        if (doc) liveLine = liveLine ? `${liveLine}\n\n${doc}` : doc;
      }
      // his own words to Nova: a Coach he consults may apply what they
      // instruct on his standing grant (lib/consult.js markHisWords, 1 Oct)
      const { markHisWords } = await import('../lib/consult.js');
      markHisWords(question);
      const pid = projectIdOf(req.body);
      // the pages that fit what he just said, built beside the context (they
      // ride the turn, not the cached context: lib/vaultRetrieve.js)
      const { vaultPagesFor } = await import('../lib/vaultRetrieve.js');
      const [context, vaultPages] = await Promise.all([
        askContext(sessionId, projectOpts(pid, docPlace.context ? { docRef: docPlace.context } : {})),
        docTurn ? '' : vaultPagesFor(vaultPath, raw),
      ]);
      // THE LOOKUP (lib/lookupSprint.js): his undressed words and the turn
      // before decide it; the ack says the thing being looked up
      const { lookupWanted, lookupCanRun } = await import('../lib/lookupSprint.js');
      const { sessionTurns } = await import('../lib/localAsk.js');
      const previous = sessionId ? (sessionTurns(sessionId).slice(-1)[0]?.q || '') : '';
      const want = docTurn ? null : lookupWanted(raw, { previous });
      const looking = want && lookupCanRun() ? want : null;
      const jobId = startAsk(vaultPath, { question, raw, previous, context, sessionId, liveLine, spoken: req.body?.spoken === true, where: ctx.where, vaultPages, ...(docTurn ? { lookup: null } : {}), ...(pid && pid.length === 8 ? { projectId: pid } : {}) });
      watchAnswerFor(jobId, 'nova', raw);
      const ack = await ackForTurn({ question: raw, lane: looking ? 'lookup' : 'ask', voiceId: req.body?.voiceId, topic: looking ? (looking.name || looking.query) : null });
      res.json({ jobId, ...(ack ? { ack } : {}), ...(looking ? { lookup: { query: looking.query } } : {}) });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // A VERB, BY NAME (1 Oct 2026, every door). The door has already heard
  // what he wants and the job only waited on one answer — which model to run
  // it on (the model-choice gate) — so the client hands the verb back here
  // with `model` set. Same registry, same receipt, same undo as the grammar
  // and the model's ACT line: this route adds no capability of its own.
  router.post('/act', async (req, res) => {
    try {
      const verb = typeof req.body?.verb === 'string' ? req.body.verb.trim() : '';
      if (!verb) return res.status(400).json({ error: 'verb is required' });
      const args = req.body?.args && typeof req.body.args === 'object' ? { ...req.body.args } : {};
      if (args.model !== undefined && args.model !== 'opus' && args.model !== 'sonnet') delete args.model;
      const { runVerb } = await import('../lib/verbs.js');
      const said = typeof req.body?.question === 'string' ? req.body.question.slice(0, 300) : `${verb} (after the model choice)`;
      // an answered gate is answered: `model` absent means "keep the board's"
      const out = await runVerb(vaultPath, said, { verb, args: { ...args, model: args.model || undefined } }, { source: 'voice', fromMac: fromMacOf(req), gateAnswered: req.body?.gateAnswered === true });
      if (out.gated) return res.json({ text: out.said, modelChoicePending: out.gated });
      if (out.acted) return res.json({ text: out.acted.said, acted: out.acted });
      return res.json({ text: `${out.proposal.title} — say yes and it's done.`, proposal: out.proposal });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  // Called the instant the microphone opens — before there is a question.
  // Boots the conversation's process (and, on a cold session, warms the
  // context cache) so the answer starts the moment he stops talking.
  // Deliberately cheap and fire-and-forget: it never blocks the ask.
  router.post('/ask/prewarm', async (req, res) => {
    const sessionId = typeof req.body?.sessionId === 'string' && req.body.sessionId ? req.body.sessionId : null;
    let warmed = false;
    // the page index, so the search on this turn never pays the cold read
    import('../lib/vaultRetrieve.js').then(({ warmRetrieval }) => warmRetrieval(vaultPath)).catch(() => {});
    // the search browser, so a lookup on this turn never pays Chrome's launch
    // (3 s of a 4.4 s search, 8 Nov 2026); its own profile, idle-closed
    if (process.env.NODE_TEST_CONTEXT === undefined) import('../lib/browserResearch.js').then(({ warmSearchBrowser }) => warmSearchBrowser()).catch(() => {});
    // Only warm a process for a session that actually exists. Warming a
    // random id would park a useless child in a 4-slot pool and evict the
    // one that matters.
    // a stored id the ask would refuse (another day, too old, too deep) is no
    // conversation: the turn will start fresh, so the prewarm does too
    let live = sessionId;
    if (live) { try { const { peekAskSession } = await import('../lib/askSession.js'); if (peekAskSession(live, Date.now(), { gone: await goneCheck() })) live = null; } catch { /* keep it */ } }
    if (live) { try { warmed = prewarmAsk(vaultPath, live, { resume: true }); } catch { /* best-effort */ } }
    // A NEW conversation pays ~2.4s of context assembly before the model
    // sees a word. Build it now, while he is still speaking; the ask picks
    // it up from the cache (see buildAskContext).
    else {
      buildAskContext(vaultPath, null).catch(() => {});
      // no Nova session yet, but the Coach or the Leader may be the sticky
      // lane: prewarmAsk boots only that (claudeCode.js prewarmSticky)
      // …and a FRESH session's process starts now, for the first turn to claim
      try { warmed = prewarmAsk(vaultPath, null, { fresh: true }); } catch { /* best-effort */ }
    }
    // Warm the VOICE too, not just the thinking. A cold Kokoro sidecar spends
    // ~8s loading its model, and that was paid AFTER the answer came back —
    // the one moment the wait is audible. Booting it now means it loads while
    // he is still speaking. Only when local TTS is actually the chosen path:
    // spawning a Python process for someone on ElevenLabs would be waste.
    import('../lib/ttsLocal.js')
      .then(({ localTtsEnabled, ensureSidecar }) => (localTtsEnabled() ? ensureSidecar() : null))
      .catch(() => { /* best-effort: a cold sidecar still boots on first use */ });
    res.json({ warmed });
  });

  // TODAY, FRESH — one card, rebuilt from the calendar as it stands right
  // now. His 21-Aug bug: he had Nova move three events and the TODAY card
  // in the rail still showed the old times, because a card is a snapshot of
  // the moment it was spoken. Anything that CHANGES the calendar re-pulls
  // this, so the glass can never contradict the vault.
  // BRING BACK WHAT I SHOWED YOU (lib/wallRecall.js, 8 Nov 2026): the cards
  // of a past lookup, by his words for it and the day he names
  router.get('/glass/recall', async (req, res) => {
    try {
      const { recallWanted, recall, readHistory, recallLine, nothingLine } = await import('../lib/wallRecall.js');
      const q = String(req.query?.q || '').slice(0, 300);
      const want = recallWanted(q) || { what: q, when: null };
      const history = readHistory();
      let entry = recall(history, want);
      // a brief from before the record began lives only in the Inbox: looked
      // up there, read-only, when the record has nothing for his words
      if (!entry) {
        const { listRecords } = await import('../lib/inboxStore.js');
        const { briefEntriesFrom } = await import('../lib/wallRecall.js');
        const known = new Set(history.map((e) => e.recordId).filter(Boolean));
        entry = recall(briefEntriesFrom(await listRecords()).filter((e) => !known.has(e.recordId)), want);
      }
      res.json(entry ? { entry, line: recallLine(entry) } : { entry: null, line: nothingLine(want.what) });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  router.get('/glass/today', async (req, res) => {
    try {
      const { fetchEventsForDay } = await import('../lib/calendar.js');
      const { listCard } = await import('../lib/spokenCards.js');
      const events = await fetchEventsForDay(new Date(), { fresh: true });
      const speakTime = (t) => {
        const [H, M] = String(t || '').split(':').map(Number);
        if (Number.isNaN(H)) return t;
        return `${((H + 11) % 12) + 1}:${String(M || 0).padStart(2, '0')} ${H < 12 ? 'am' : 'pm'}`;
      };
      res.json({
        card: listCard({
          label: `TODAY · ${events.length} ON THE CALENDAR`,
          items: events.slice(0, 5).map((e) => ({ name: e.label, note: isAllDay(e) ? 'all day' : speakTime(e.time) })),
        }),
      });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // The wake debrief — the doorman greeting, generated (never templated)
  // from deterministic facts: time of day, arrival gap, the fleet's recent
  // receipts, and the gate count. The client decides WHEN a greeting is due;
  // this endpoint only decides the words.
  //
  // THREE WAYS A HELLO IS READY (26 Dec 2026, design/OWN-ACCORD-PLAN.md):
  // - 'planned': the Noticing judged today a day worth a word and wrote two
  //   validated versions. The right one is the hello, no model is asked, and
  //   the words come back inline and as an already finished job (the
  //   deployed client only polls).
  // - 'kept': an ordinary hello the model on this Mac composed ahead of time
  //   from these same facts (lib/helloAhead.js), handed over at once.
  // - 'live': composed now, as before.
  // Every answer carries `helloId` and `validUntil`, and the first hello of
  // an ordinary day may carry the Noticing's lead-up nod, joined word for word.
  router.post('/greet', async (req, res) => {
    const t0 = Date.now();
    // an arrival record must never break or delay a greeting
    import('../lib/presence.js').then(({ noteArrival }) => noteArrival(new Date())).catch(() => {});
    try {
      // one hello per arrival: his other device may have started this one a moment ago
      if (!greetClaim.take()) return res.json({ standDown: true });
      const gap = req.body?.gap === 'return' ? 'return' : 'new-day';
      const now = new Date();
      // a return is told only what happened while he was away (21 Oct): the
      // client sends when it last saw him; a bad stamp is no window at all
      const sinceMs = Date.parse(req.body?.since || '');
      const since = gap === 'return' && Number.isFinite(sinceMs) && sinceMs < now.getTime() ? sinceMs : null;
      const { getBriefState, todayISO } = await import('../lib/briefState.js');
      const { noteComposed, appendHelloLog } = await import('../lib/helloLog.js');
      const { registerReadyGreeting, LIVE_HELLO_VALID_MS } = await import('../lib/claudeCode.js');
      const today = todayISO(now);
      const plan = await readPlanSafe(today);
      // THE NOTICING IS THE JUDGE ONCE IT HAS JUDGED: the planned hello, each version once a day.
      // The first version is the first time the day's hello is said, whichever
      // arrival that is: a plan written after the day's first greeting (the
      // calendar changed, or he was up past midnight) must not open with the
      // "again" of the return version. The return version follows it.
      let said = [];
      if (plan?.hello?.id) { try { said = (await getBriefState()).hellosSaid || []; } catch { /* unreadable reads as unsaid */ } }
      const variant = gap === 'return' && (said.includes('first') || !plannedHello(plan, 'first')) ? 'back' : 'first';
      const planned = plannedHello(plan, variant);
      if (planned) {
        if (!said.includes(variant)) {
          const helloId = `${plan.hello.id}:${variant}`;
          const validUntil = endOfDay(now).toISOString();
          const jobId = registerReadyGreeting({ text: planned, helloId, validUntil, how: 'planned' });
          occasionOffer.clear();
          noteComposed(helloId, { text: planned, how: 'planned', variant, kind: plan.kind, evidence: Array.isArray(plan.evidence) ? plan.evidence : [], occasion: { labels: planLabels(plan) }, date: today, requestedAt: t0 });
          appendHelloLog({ gap, how: 'planned', helloId, readyMs: Date.now() - t0 });
          return res.json({ jobId, text: planned, helloId, validUntil, how: 'planned' });
        }
      }

      const { gatherGreetingFacts } = await import('../lib/greetingFacts.js');
      const got = await gatherGreetingFacts(vaultPath, { gap, since, now, plan, deps: { dateFacts: dateFactsFor, readStance: deps.readStance } });
      const occasion = got.occasion;
      if (occasion) occasionOffer.note(today, occasion.labels); else occasionOffer.clear();
      const occasionRec = occasion ? { labels: occasion.labels } : null;

      // THE LEAD-UP NOD (1h): the first hello of an ordinary day carries it, until it has landed
      const nod = gap === 'new-day' ? await nodDue(plan, today) : null;
      const nodOut = nod ? { nod: { id: nod.id, text: nod.text } } : {};

      // A HELLO KEPT READY: this gap, these facts, fresh, and the lane still on this Mac
      if (!occasion) {
        const ahead = await import('../lib/helloAhead.js');
        if (await (deps.laneIsLocal || ahead.laneIsLocal)()) {
          const { hello } = ahead.takeKept({ gap, key: ahead.factsKey(got.facts, now), now });
          if (hello) {
            const helloId = `kept:${hello.id}`;
            const validUntil = new Date(now.getTime() + ahead.KEPT_VALID_MS).toISOString();
            const jobId = registerReadyGreeting({ text: hello.text, helloId, validUntil, how: 'kept', nod });
            const text = nod ? `${hello.text} ${nod.text}` : hello.text;
            noteComposed(helloId, { text, how: 'kept', nod, occasion: null, date: today, requestedAt: t0 });
            appendHelloLog({ gap, how: 'kept', helloId, readyMs: Date.now() - t0 });
            return res.json({ jobId, text, helloId, validUntil, how: 'kept', ...nodOut });
          }
        }
      }

      let jobId = null;
      jobId = startGreeting(vaultPath, {
        facts: got.facts, gap, occasion: !!occasion, nod,
        onSettled: ({ text, error }) => {
          const helloId = `live:${jobId}`;
          if (text) noteComposed(helloId, { text });
          appendHelloLog({ gap, how: 'live', helloId, readyMs: Date.now() - t0, ...(error ? { error: String(error).slice(0, 200) } : {}) });
        },
      });
      const helloId = `live:${jobId}`;
      noteComposed(helloId, { how: 'live', nod, occasion: occasionRec, date: today, requestedAt: t0 });
      res.json({ jobId, helloId, validUntil: new Date(now.getTime() + LIVE_HELLO_VALID_MS).toISOString(), how: 'live', ...nodOut });
    } catch (e) {
      greetClaim.release();
      res.status(500).json({ error: e.message });
    }
  });

  // Rituals — the morning brief / evening reflection conversations. The
  // instruction block is built server-side (versioned, tested) around a
  // dispatch composed fresh at tap time, then rides the normal ask pipeline.
  router.post('/ask/ritual', async (req, res) => {
    try {
      const { buildRitualQuestion, ritualLabel, RITUAL_KINDS } = await import('../lib/rituals.js');
      const kind = req.body?.kind;
      if (!RITUAL_KINDS.includes(kind)) return res.status(400).json({ error: `kind must be one of: ${RITUAL_KINDS.join(', ')}` });
      const sessionId = typeof req.body?.sessionId === 'string' && req.body.sessionId ? req.body.sessionId : null;
      let dispatchText = '';
      if (kind === 'about-you') {
        // the interview's raw material is the profile as it stands, not the day
        try {
          const { profileContext } = await import('../lib/profile.js');
          dispatchText = await profileContext(vaultPath);
        } catch { /* honest fallback in the builder */ }
      } else {
        try { dispatchText = (await composeDispatch(vaultPath, kind)).text; } catch { /* honest fallback in the builder */ }
      }
      const question = buildRitualQuestion(kind, dispatchText);
      const jobId = startAsk(vaultPath, { question, context: await askContext(sessionId), sessionId });
      res.json({ jobId, label: ritualLabel(kind) });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // START IT WITH ME (rituals.buildStartQuestion): a stuck promise, and Nova
  // taking the first two minutes with him. Same conversation, same session.
  router.post('/ask/start', async (req, res) => {
    try {
      const { buildStartQuestion } = await import('../lib/rituals.js');
      const sessionId = typeof req.body?.sessionId === 'string' && req.body.sessionId ? req.body.sessionId : null;
      const question = buildStartQuestion(req.body?.item, Number(req.body?.days) || 0);
      const jobId = startAsk(vaultPath, { question, context: await askContext(sessionId, projectOpts(projectIdOf(req.body))), sessionId });
      res.json({ jobId, label: '▸ Start it with me' });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  // Synchronous ask — starts the job and holds the response open until Nova
  // has answered, returning the plain text. This is what makes a hands-free
  // "Hey Siri, Ask Nova" Shortcut trivial: one request in, the spoken answer
  // out, no client-side polling.
  // WHICH DOOR A HANDS-FREE TURN CAME THROUGH. The wrist door forwards a
  // watch's turn here with X-Nova-Via (routes/wristAsk.js); everything else
  // is the Action Button when a recording was heard, Siri otherwise.
  const spokenVia = (req) => (req.get('x-nova-via') === 'watch' ? 'watch' : (req.novaHeard ? 'action-button' : 'siri'));
  const askSync = async (req, res) => {
    try {
      // THE EXACT BYTES THE PHONE SENT. The health thread learned this the
      // expensive way — "key names alone could not explain a Shortcut whose
      // visible actions built one payload while another arrived" — and the
      // spoken lane just repeated the lesson: on 15 Aug a request arrived,
      // authenticated, answered 200, and Nova said "I'm ready, sir — what's
      // the question?" because the body carried no question at all. Without
      // this line, that is indistinguishable from a Shortcut that never ran.
      // Truncated; a spoken question only, never credentials.
      let body = req.body;
      const rawBody = (typeof body === 'string' ? body : JSON.stringify(body ?? null) || '').slice(0, 400);
      // Tolerate a raw-text body: iOS Shortcuts sending the request body as a
      // text "File" rather than JSON is a standing footgun in this codebase
      // (the health route already carries the same tolerance).
      if (typeof body === 'string') {
        try { body = JSON.parse(body); } catch { /* fall through to the field sweep */ }
      }
      // Accept the obvious spellings. A hand-built Shortcut names its variable
      // whatever felt natural at 6am, and a silently-dropped key is exactly
      // the failure mode that has now cost two separate multi-day hunts.
      const pick = (o) => ['question', 'text', 'prompt', 'input', 'q']
        .map((k) => (typeof o?.[k] === 'string' ? o[k].trim() : ''))
        .find((v) => v) || '';
      let question = pick(body);
      // A plain-text body that never parsed as JSON IS the question.
      if (!question && typeof body === 'string' && body.trim() && !body.trim().startsWith('{')) question = body.trim();

      if (!question) {
        // Answer 200 with spoken text, not a bare 400: a 400 makes Siri say
        // "I can't help with that", which describes nothing. This tells him
        // WHICH end is broken, out loud, the moment it happens.
        console.log(`ask/sync REJECTED: no question in body. raw=${JSON.stringify(rawBody)}`);
        return res.json({
          text: 'The Shortcut reached me but sent no question — its text variable is not making it into the request body. Check the Get Contents of URL step.',
          error: 'no question in body',
        });
      }
      // A Shortcut can send the NAME of a variable instead of its value — the
      // JSON body row accepts typed text, and "Provided Input" typed by hand
      // looks identical to the real token at a glance. That produces a
      // perfectly valid request carrying a phrase that is not a question, so
      // Nova answers "what's the question?" and everything downstream looks
      // healthy while being useless. Name it instead of politely absorbing it.
      if (PLACEHOLDER_QUESTIONS.has(question.toLowerCase().replace(/\s+/g, ' '))) {
        console.log(`ask/sync REJECTED: variable name sent as the question. raw=${JSON.stringify(rawBody)}`);
        return res.json({
          text: `The Shortcut sent the words "${question}" instead of what you said. In the Get Contents of URL step, the question field holds typed text rather than the variable — delete it and insert the Provided Input variable from the variable bar.`,
          error: 'variable name sent instead of its value',
        });
      }
      // NO LENGTH LIMIT ON WHAT HE SAYS. His instruction, 10 Sep 2026, after
      // a long spoken turn was refused outright: "This should not be a
      // limiting factor ever. If the cost ends up being higher than it is
      // what it is but there should be no limit." The ceiling below is not a
      // budget — it is the point past which the payload cannot be a person
      // talking, and it exists only so a runaway client cannot post a
      // megabyte into a prompt. Nothing he could say reaches it.
      if (question.length > 200_000) return res.status(400).json({ error: 'that payload is far larger than anything spoken — it looks like a client fault' });
      // THE RECORD (lib/conversationLog.js): what he said through Siri or the
      // Action Button, and what came back, land in the same history as the
      // app's voice chat. No app is involved on this lane, so the server is
      // the only writer that can keep it.
      const { logTurn } = await import('../lib/conversationLog.js');
      const via = spokenVia(req);
      logTurn({ who: 'you', text: question, via });
      // `extra`: who answered and whom they consulted (lib/consult.js), on the row
      const answered = (text, failed = false, extra = {}) => { if (text) logTurn({ who: failed ? 'system' : 'nova', text, via, ...(failed ? {} : extra) }); };
      // The Reflex Layer, same as /ask: the Siri lane is where <1s matters
      // most — a reflex hit means Siri speaks the number before the CLI
      // would have finished booting. Miss → the session machinery below.
      // PHOTOS AND FILES FROM A SHORTCUT (1 Oct, every door): a Shortcut can
      // post them to /attachments first and name the id here, or send them
      // inline as data URLs in `files`. Either way they ride in front of his
      // words exactly as they do in the app, and the reflex and the verbs
      // stand aside (they answer from the record, not from a photo).
      let attachmentPreamble = '';
      try {
        const { storeAttachments, loadAttachment, attachmentPreamble: pre } = await import('../lib/attachments.js');
        const inline = Array.isArray(body?.files) && body.files.length ? await storeAttachments(body.files) : null;
        const id = inline?.id || (typeof body?.attachmentId === 'string' ? body.attachmentId : '');
        const att = id ? await loadAttachment(id) : null;
        if (id && !att) return res.json({ text: 'The attachments that came with that are gone — send them again.', error: 'attachments missing' });
        if (att) attachmentPreamble = pre(att);
      } catch (e) {
        return res.json({ text: `I couldn't take what you attached: ${e.message}.`, error: e.message });
      }
      const reflex = attachmentPreamble ? null : await tryReflex(question).catch(() => null);
      if (reflex) {
        console.log(`ask/sync reflex hit [${reflex.matched}] q=${JSON.stringify(question.slice(0, 80))}`);
        import('../lib/spokenLog.js').then(({ logSpoken }) => logSpoken('reflex', reflex.text)).catch(() => {});
        answered(reflex.text);
        return res.json({ text: reflex.text, sessionId: null });
      }
      const standby = attachmentPreamble ? null : await standbyAnswer(question);
      if (standby) {
        console.log(`ask/sync standby ${standby.standby.on ? 'on' : 'off'}`);
        answered(standby.text);
        return res.json({ text: standby.text, reflex: true, standby: standby.standby, sessionId: null });
      }
      const { hearClosure } = await import('../lib/concernClose.js');
      const closing = attachmentPreamble ? null : await hearClosure(vaultPath, question, { direct: true }).catch(() => null);
      if (closing?.whole) {
        console.log('ask/sync concern closure');
        answered(closing.said);
        return res.json({ text: closing.said, reflex: true, acted: closing.acted || null });
      }
      if (closing?.note) question = `${closing.note}\n\n${question}`;
      const { tryCommand: trySyncCommand } = await import('../lib/verbs.js');
      // `direct`: Siri has no screen to open and nobody to answer a follow-up,
      // so a job runs on his board's model and a screen-only verb says so
      // WHERE HE IS on the hands-free lane (lib/register.js handsFreeWhere):
      // driving-grade unless a Shortcut says otherwise. The register and the
      // glass follow it; the confirm tier does not, because a one-shot has no
      // next turn for his yes (forceConfirmFor oneShot).
      const where = handsFreeWhere(body?.where);
      const command = attachmentPreamble ? null : await trySyncCommand(vaultPath, await expandIdiomsSafe(question), { fromMac: fromMacOf(req), direct: true }).catch(() => null);
      if (command) {
        console.log(`ask/sync verb ${command.miss ? 'miss' : 'hit'} [${command.matched}]`);
        answered(command.text);
        return res.json({ text: command.text, reflex: true, acted: command.acted || null });
      }
      // iOS Shortcuts kills a request that sits SILENT for too long ("The
      // network connection was lost"), so a long think needs SOMETHING on the
      // wire. The old fix dripped a space every 3s from the very start, on
      // the theory that leading whitespace is legal JSON and Shortcuts would
      // still parse it.
      //
      // That theory broke on his phone (13 Aug 2026): the server answered
      // 200 with the right answer, the body arrived as "    {"text":…}", and
      // Siri said it couldn't help — i.e. Shortcuts did NOT get a dictionary
      // out of it. It went unnoticed for so long because the drip only
      // corrupts SLOW answers, and answers only recently got fast enough for
      // the difference to show.
      //
      // So the drip now starts only once a request is genuinely long — past
      // the point where a clean body is worth less than a live connection.
      // Under that threshold (which is now every ordinary ask: ~2s resumed,
      // ~12s cold) the response is byte-perfect JSON with nothing in front
      // of it.
      res.set('Content-Type', 'application/json');
      res.flushHeaders();
      let keepalive = null;
      const KEEPALIVE_AFTER_MS = 20_000; // iOS gives up around 25s
      const keepaliveStart = setTimeout(() => {
        keepalive = setInterval(() => { try { res.write(' '); } catch { /* client gone */ } }, 5000);
      }, KEEPALIVE_AFTER_MS);
      // status can't change after flushing, so failures answer 200 with a
      // spoken-friendly `text` — Siri says what went wrong instead of nothing
      const finish = (payload) => {
        clearTimeout(keepaliveStart);
        if (keepalive) clearInterval(keepalive);
        const { record, ...body } = payload;
        answered(body.text, !!body.error, record || {});
        res.end(JSON.stringify(req.novaHeard ? { ...body, heard: req.novaHeard } : body));
      };

      // The spoken lane keeps ONE conversation alive rather than minting a
      // new one per ask. That single change removes the three biggest costs
      // in this request — context assembly, the CLI cold boot, and prompt
      // cache creation — because a resumed session skips all of them (see
      // lib/spokenSession.js for the measurements that motivated it).
      const { takeSpokenSession, dropSpokenSession } = await import('../lib/spokenSession.js');
      const spoken = takeSpokenSession();
      // A fresh session pays a CLI boot as well as a context build, and those
      // two waits are independent — so start the process now and assemble the
      // context while it boots, instead of doing them one after the other.
      if (!spoken.resumed) prewarmAsk(vaultPath, spoken.sessionId);
      // On a resumed turn the heavy context is already in the conversation;
      // only the volatile local numbers get re-stated. Both branches are
      // awaited the same way so the fast path stays visibly the cheap one.
      const { vaultPagesFor } = await import('../lib/vaultRetrieve.js');
      const pagesFor = attachmentPreamble ? '' : vaultPagesFor(vaultPath, closing?.note ? question.slice(closing.note.length).trim() : question);
      const [context, liveLine] = spoken.resumed
        ? ['', await todayLocalContext().catch(() => null) || '']
        : [await askContext(null, projectOpts(projectIdOf(body), { fast: true })), ''];
      const vaultPages = await pagesFor;
      const started = Date.now();
      // his own words to Nova (lib/consult.js markHisWords, 1 Oct)
      // the exact string Nova's turn takes (attachments ride in front), since
      // that is the string his consults carry
      const { markHisWords } = await import('../lib/consult.js');
      const asked = attachmentPreamble ? `${attachmentPreamble}\n\n${question}` : question;
      markHisWords(asked);
      const jobId = startAsk(vaultPath, {
        question: asked, context, liveLine, direct: true,
        sessionId: spoken.sessionId, resume: spoken.resumed, where, vaultPages,
      });
      // THE LINE AND A SLOW ASK (lib/handsFree.js, his call 30 Sep): a
      // consult that includes the Researcher answers at once with a
      // code-written interim, and the synthesis lands in his thread later.
      const { awaitHandsFree, followThrough, lateFailureLine } = await import('../lib/handsFree.js');
      const { trimForRecord } = await import('../lib/consult.js');
      const waited = await awaitHandsFree(jobId, {
        getJob: getMessageJob,
        cancelled: () => res.writableEnded || res.destroyed,
      });
      if (waited.kind === 'gone') { clearTimeout(keepaliveStart); if (keepalive) clearInterval(keepalive); return; }
      if (waited.kind === 'ready') {
        const job = waited.job;
        // One receipt line per spoken ask: whether the session was reused
        // and how long it took. "Why was that one slow?" is then answerable
        // from the log instead of by guessing (the whole reason this
        // latency problem went unexamined for so long).
        // The reply text is on the receipt too: when he says "Siri didn't
        // answer", the first question is whether Nova produced an answer at
        // all, and without this that took a live reproduction to establish.
        const reply = String(job.result.text || '');
        console.log(`ask/sync ${Date.now() - started}ms session=${spoken.resumed ? `resumed turn ${spoken.turns}` : `fresh (${spoken.reason})`} q=${JSON.stringify(question.slice(0, 60))} reply=${reply.length}ch ${JSON.stringify(reply.slice(0, 80))}`);
        const from = trimForRecord(job.result.consult);
        // the opener a model reaches for ("Sure,", "Great question.") is
        // taken off what Siri SAYS (src/spokenLint.js), and the record holds
        // what was said
        return finish({ text: lintSpoken(String(job.result.text || '')), sessionId: job.result.sessionId, record: { by: 'nova', ...(from ? { from } : {}), ...viaOf(job.result) } });
      }
      if (waited.kind === 'error') {
        // A dead process or a spent budget must not poison the next ask:
        // the following one starts a clean conversation rather than trying
        // to --resume something that is gone.
        dropSpokenSession();
        return finish({ text: `Nova hit an error: ${waited.job.error}`, error: waited.job.error });
      }
      if (waited.kind === 'interim') {
        // The turn still owns this session's process (it resumes it with the
        // answers), so the next ask starts a fresh conversation rather than
        // colliding with it.
        dropSpokenSession();
        console.log(`ask/sync interim after ${Date.now() - started}ms: ${JSON.stringify(waited.text)} (the turn continues)`);
        finish({ text: waited.text, sessionId: null, pending: true, record: { by: 'nova' } });
        followThrough(jobId, {
          getJob: getMessageJob,
          onReady: (job) => {
            const from = trimForRecord(job.result.consult);
            console.log(`ask/sync late answer after ${Date.now() - started}ms reply=${String(job.result.text || '').length}ch`);
            logTurn({ who: 'nova', by: 'nova', text: job.result.text, via, ...(from ? { from } : {}), ...viaOf(job.result) });
          },
          onError: (error, job) => {
            console.log(`ask/sync late answer FAILED after ${Date.now() - started}ms: ${error}`);
            logTurn({ who: 'system', text: lateFailureLine(job?.consult, error), via });
          },
        }).catch((e) => console.log(`ask/sync follow-through failed: ${e.message}`));
        return;
      }
      dropSpokenSession();
      finish({ text: 'Nova took too long to answer that one.', error: 'timeout' });
    } catch (e) {
      import('../lib/conversationLog.js').then(({ logTurn }) => logTurn({ who: 'system', text: `Nova hit an error: ${e.message}`, via: spokenVia(req) })).catch(() => {});
      if (res.headersSent) { try { res.end(JSON.stringify({ text: `Nova hit an error: ${e.message}`, error: e.message })); } catch { /* gone */ } return; }
      res.status(500).json({ error: e.message });
    }
  };
  router.post('/ask/sync', askSync);

  // HIS VOICE AS AUDIO → HIS WORDS (lib/hearing.js for why). The app's own
  // recorder posts here at the end of a turn; nothing is asked, only heard.
  router.post('/voice/transcribe', async (req, res) => {
    const { audioFromRequest } = await import('../lib/hearing.js');
    const audio = audioFromRequest(req.body, req.get('content-type'), req.get('x-audio-type') || '');
    // AN EMPTY CAPTURE IS NOT A FAILURE (18 Oct 2026). A 5-byte clip (the mic
    // died the instant it opened) made Groq answer 400 and Nova 502, an error
    // in his face for a recording with nothing in it. Under 1.5 KB nothing was
    // recorded (src/listenRules.js EMPTY_CAPTURE_BYTES): no words, no call.
    // A zero-byte body is the same fact, not a malformed request.
    const { EMPTY_CAPTURE_BYTES } = await import('../../src/listenRules.js');
    const bodyBytes = Buffer.isBuffer(req.body) ? req.body.length : 0;
    if (audio.error && bodyBytes === 0) {
      console.log('voice/transcribe 0B → empty capture, not sent');
      return res.json({ text: '', empty: true, backend: 'none', ms: 0, bytes: 0 });
    }
    if (audio.error) return res.status(400).json({ error: audio.error });
    if (audio.buf.length < EMPTY_CAPTURE_BYTES) {
      console.log(`voice/transcribe ${audio.buf.length}B ${audio.mime} → empty capture, not sent`);
      return res.json({ text: '', empty: true, backend: 'none', ms: 0, bytes: audio.buf.length });
    }
    try {
      const { transcribeBuffer } = await import('../lib/transcribe.js');
      const { deviceFromUa } = await import('../lib/sttShadow.js');
      // source/device feed the shadow row only (lib/sttShadow.js); 20 s, not
      // 60, before the local ears stand in: he is waiting on a spoken turn
      const out = await transcribeBuffer(audio.buf, { mime: audio.mime, name: audio.name, spoke: req.get('x-vad') === 'heard', source: 'voice', device: deviceFromUa(req.get('user-agent')), timeoutMs: 20_000 });
      console.log(`voice/transcribe ${audio.buf.length}B ${audio.mime} → ${out.provider}${out.fallback ? ` (fallback: ${out.reason})` : ''}${out.shadow ? ' +shadow' : ''} ${out.ms}ms ${out.text ? `${out.text.length}ch` : `silence${out.raw ? ` (dropped ${JSON.stringify(out.raw.slice(0, 40))})` : ''}`}`);
      // the filler line dropped off a silent clip rides back for the receipt
      const dropped = !out.text && typeof out.raw === 'string' && out.raw ? out.raw.slice(0, 80) : '';
      // which ears heard it, for the client's turn receipt (2 Nov 2026)
      res.json({ text: out.text, backend: out.backend, provider: out.provider, ms: out.ms, bytes: audio.buf.length, ...(out.fallback ? { fallback: true, reason: out.reason } : {}), ...(out.shadow ? { shadow: true } : {}), ...(dropped ? { dropped } : {}) });
    } catch (e) {
      console.log(`voice/transcribe FAILED ${audio.buf.length}B ${audio.mime}: ${e.message}`);
      res.status(502).json({ error: e.message });
    }
  });

  // THE ACTION BUTTON LANE. A Shortcut records him natively (no browser
  // speech engine anywhere in the path), posts the recording, and speaks
  // what comes back. Same answer machinery as /ask/sync, with what was heard
  // on the reply so a mishearing is visible rather than silently answered.
  // Every failure answers 200 with spoken `text`, as /ask/sync does: a 400
  // makes Siri say "I can't help with that", which describes nothing.
  router.post('/ask/audio', async (req, res) => {
    const { audioFromRequest } = await import('../lib/hearing.js');
    const audio = audioFromRequest(req.body, req.get('content-type'), req.get('x-audio-type') || '');
    if (audio.error) {
      console.log(`ask/audio REJECTED: ${audio.error} (content-type ${req.get('content-type') || 'none'})`);
      return res.json({ text: `I got the request but not the recording: ${audio.error}.`, error: audio.error });
    }
    const watch = req.get('x-nova-via') === 'watch';
    const door = watch ? 'watch' : 'action-button';
    const doorName = watch ? 'A watch' : 'An Action Button';
    let heard = '';
    try {
      const { transcribeBuffer } = await import('../lib/transcribe.js');
      const { deviceFromUa } = await import('../lib/sttShadow.js');
      const out = await transcribeBuffer(audio.buf, { mime: audio.mime, name: audio.name, source: door, device: watch ? 'watch' : deviceFromUa(req.get('user-agent')), timeoutMs: 20_000 });
      heard = out.text;
      console.log(`ask/audio heard ${audio.buf.length}B via ${out.provider}${out.fallback ? ` (fallback: ${out.reason})` : ''} in ${out.ms}ms: ${JSON.stringify(heard.slice(0, 80))}`);
    } catch (e) {
      console.log(`ask/audio transcription FAILED: ${e.message}`);
      // he spoke and nothing was heard: that still belongs in the record, so
      // "did you hear me earlier?" has an honest answer
      import('../lib/conversationLog.js').then(({ logTurn }) => logTurn({ who: 'system', text: `${doorName} recording could not be turned into words: ${e.message}`, via: door })).catch(() => {});
      return res.json({ text: `I couldn't turn that recording into words: ${e.message}`, error: e.message });
    }
    if (!heard) {
      import('../lib/conversationLog.js').then(({ logTurn }) => logTurn({ who: 'system', text: `${doorName} recording arrived with no words in it.`, via: door })).catch(() => {});
      return res.json({ text: watch ? "I didn't catch any words in that one. Try again a little closer to your wrist." : "I didn't catch any words in that one. Try again a little closer to the phone.", heard: '', error: 'silence' });
    }
    req.body = { question: heard };
    req.novaHeard = heard;
    const json = res.json.bind(res);
    res.json = (payload) => json({ ...payload, heard });
    return askSync(req, res);
  });

  // The Morning Show / Evening Debrief — deterministic receipts composed
  // as a spoken sequence; the client plays it through the TTS FIFO with
  // panes revealing per beat. Fast by construction (no model in the loop).
  // WAS HE BRIEFED TODAY? One truth for every device.
  //
  // The flag lived in each device's localStorage, so hearing the brief on
  // his phone did nothing to stop the Mac briefing him again — which is how
  // Nova started reading the morning brief over the top of a book analysis
  // he was running. A per-device memory of a once-a-day event is not a
  // memory of it at all.
  router.get('/brief-state', async (req, res) => {
    const { getBriefState } = await import('../lib/briefState.js');
    res.json(await getBriefState());
  });
  router.post('/brief-state/delivered', async (req, res) => {
    const { markBriefDelivered, markHelloSaid, todayISO } = await import('../lib/briefState.js');
    const variant = typeof req.body?.variant === 'string' ? req.body.variant : 'morning';
    let out = await markBriefDelivered(variant);
    // THE BRIEF SAID THE DAY'S HELLO (lib/morningShow.js plannedHelloFor):
    // delivered is its landing, so the first version is marked said and the
    // ledger gets its row, exactly as when the doorman says it.
    if (variant === 'morning') {
      try {
        const { showHello, _setShownHello } = await import('../lib/morningShow.js');
        const today = todayISO();
        const h = showHello(today);
        if (h && !(out.hellosSaid || []).includes('first')) {
          out = await markHelloSaid('first');
          _setShownHello(null);
          const { appendLedger } = await import('../lib/ownAccordLedger.js');
          await appendLedger({ date: today, gesture: 'landed', what: 'hello', ref: h.id, kind: h.kind, evidence: h.evidence, via: 'brief' });
        }
      } catch (e) { console.error(`delivered: the brief's hello was not marked said: ${e.message}`); }
    }
    res.json(out);
  });
  // the sibling once-a-day memories, same rail: greeted today, a ritual done
  // today — each written by the client ON DELIVERY, so his other devices stop
  // greeting and inviting him for things that already happened
  //
  // LANDING IS THE TRUTH (26 Dec 2026). The optional body names the hello
  // that landed: { helloId, text?, at?, nodId? }. Its words go to the spoken
  // log now, not when they were composed; a planned version is marked said
  // for today; a nod that rode along is written to the own-accord ledger as
  // landed. The deployed client sends no body: its landing belongs to the
  // newest composed hello not yet logged, so nothing is lost before the new
  // client ships.
  router.post('/brief-state/greeted', async (req, res) => {
    try {
      const { markGreeted, markHelloSaid, todayISO } = await import('../lib/briefState.js');
      const H = await import('../lib/helloLog.js');
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const today = todayISO();
      const named = typeof body.helloId === 'string' && body.helloId.trim() ? body.helloId.trim().slice(0, 120) : null;
      const entry = named ? H.composedHello(named) : H.latestUnlogged();
      const helloId = named || entry?.helloId || null;
      const already = entry?.logged === true;
      const text = entry?.text || (typeof body.text === 'string' ? body.text.trim().slice(0, 600) : '');

      // the hello that just landed may be the one that carried the day's
      // occasion; if so the day is marked as said (lib/daySense.js)
      const offered = occasionOffer.take(today);
      let occasion = entry ? (entry.date === today ? entry.occasion : null) : offered;
      let planned = entry?.how === 'planned' ? { variant: entry.variant, kind: entry.kind, evidence: entry.evidence || [] } : null;
      // a planned hello the server no longer holds (it restarted): its id names it
      if (!entry && named) {
        const m = /^(h:(\d{4}-\d{2}-\d{2}):\d+):(first|back)$/.exec(named);
        const plan = m && m[2] === today ? await readPlanSafe(today) : null;
        if (plan && plan.hello?.id === m[1]) {
          planned = { variant: m[3], kind: plan.kind, evidence: Array.isArray(plan.evidence) ? plan.evidence : [] };
          occasion = { labels: planLabels(plan) };
        }
      }

      if (helloId) H.noteComposed(helloId, { ...(text ? { text } : {}), logged: true });
      if (text && !already) {
        const { logSpoken } = await import('../lib/spokenLog.js');
        await logSpoken('greeting', text).catch(() => {});
      }
      const state = await markGreeted({ occasion });
      let out = state;
      if (planned && !already && (!entry || entry.date === today)) {
        try { out = await markHelloSaid(planned.variant); } catch (e) { console.error(`greeted: the planned hello was not marked said: ${e.message}`); }
        try {
          const { appendLedger } = await import('../lib/ownAccordLedger.js');
          await appendLedger({ date: today, gesture: 'landed', what: 'hello', ref: helloId, kind: planned.kind, evidence: planned.evidence });
        } catch (e) { console.error(`greeted: the landing was not written to the ledger: ${e.message}`); }
      }
      // the nod that rode along with this hello
      const nodId = typeof body.nodId === 'string' && body.nodId ? body.nodId.slice(0, 80) : (already ? null : entry?.nod?.id || null);
      if (nodId) await landNod(nodId, today);
      if (helloId && !already) {
        const sentAt = Date.parse(body.at || '');
        const landedMs = Number.isFinite(sentAt) && Number.isFinite(entry?.requestedAt) ? Math.max(0, sentAt - entry.requestedAt) : undefined;
        H.appendHelloLog({ helloId, landed: true, ...(landedMs !== undefined ? { landedMs } : {}) });
      }
      res.json(out);
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });
  router.post('/brief-state/ritual-done', async (req, res) => {
    try {
      const { markRitualDone } = await import('../lib/briefState.js');
      res.json(await markRitualDone(req.body?.kind));
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  router.post('/show', async (req, res) => {
    try {
      const variant = req.body?.variant === 'evening' ? 'evening' : 'morning';
      // the Mac's morning brief stands in for the greeting, so it is an arrival too
      if (variant === 'morning') import('../lib/presence.js').then(({ noteArrival }) => noteArrival(new Date())).catch(() => {});
      const show = await composeShow(vaultPath, { variant });
      console.log(`show composed [${variant}] ${show.steps.length} beats${show.pending ? ` highlight=${show.pending.recordId}` : ''}`);
      // the model must know what its own voice said — see lib/spokenLog.js
      const { logSpoken } = await import('../lib/spokenLog.js');
      for (const s of show.steps) await logSpoken('brief', s.say);
      // THE CLOSE: the open decisions, in the order he should be asked, one
      // at a time. Ships with the brief so the client never has to make a
      // second round trip at the exact moment it starts talking.
      let decisions = { decisions: [], total: 0, remaining: 0 };
      if (variant === 'morning') {
        // a pain mention from yesterday becomes its one question in time for
        // this brief (lib/painCheck.js); composeShow itself only reads
        try {
          const { raisePainChecks } = await import('../lib/painCheck.js');
          const { raised } = await raisePainChecks(vaultPath);
          if (raised.length) console.log(`pain checks: ${raised.length} raised for the brief`);
        } catch (e) { console.log('pain checks failed:', e.message); }
        try {
          const { briefDecisions } = await import('../lib/briefDecisions.js');
          decisions = await briefDecisions();
        } catch (e) { console.log('brief decisions failed:', e.message); }
      }
      res.json({ ...show, ...decisions });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  router.get('/tts/status', async (req, res) => {
    try {
      if (!ttsConfigured()) return res.json({ configured: false, ready: false, voices: [] });
      const voices = await listVoices().catch(() => []);
      // `ready` is the honest half: an engine can be configured and still be
      // unable to make a sound. The client picks its path on `ready` and
      // labels the engine from `configured`. [[nova-method]]
      const ready = await ttsReady().catch(() => false);
      // diskCache (18 Oct 2026): the pre-rendered acks and short lines on disk (lib/ttsLocal.js)
      const diskCache = await import('../lib/ttsLocal.js').then((m) => m.diskCacheStats()).catch(() => null);
      res.json({ configured: true, ready, engine: ttsEngine(), voices, ...(diskCache ? { diskCache } : {}) });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  router.post('/tts', async (req, res) => {
    try {
      if (!ttsConfigured()) return res.status(409).json({ error: 'no TTS engine is configured' });
      // remember which voice his device actually asks for — the pre-warm
      // caches per voice, and warming a voice he doesn't use warms nothing
      import('../lib/briefWarm.js').then(({ recordSpokenVoice }) => recordSpokenVoice(req.body?.voiceId)).catch(() => {});
      const audio = await synthesize(req.body?.text, req.body?.voiceId);
      res.set('Content-Type', 'audio/mpeg').send(audio);
    } catch (e) {
      // A booting engine is worth asking again (503 + Retry-After, the client
      // retries the sentence once); anything else is a bad request (400).
      // Either way the reason reaches the log: the 18 Oct audit found 469
      // dropped sentences and not one logged message saying why.
      const booting = e?.code === 'TTS_BOOTING';
      const status = booting ? 503 : 400;
      console.log(`tts ${status}: ${e.message} | ${String(req.body?.text || '').slice(0, 40)}`);
      if (booting) res.set('Retry-After', String(e.retryAfterSec || 2));
      res.status(status).json({ error: e.message, ...(booting ? { booting: true } : {}) });
    }
  });

  // A panel on demand — the same deterministic builders the chat uses, so
  // the Train screen's exercise sheet and a chat card can never show
  // different facts about a lift. Added 5 Sep when he could not find the 3D
  // figure: it existed only as a chat panel.
  router.post('/panel', async (req, res) => {
    try {
      const { buildPanel } = await import('../lib/panels.js');
      res.json(await buildPanel(vaultPath, req.body || {}));
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  return router;
}
