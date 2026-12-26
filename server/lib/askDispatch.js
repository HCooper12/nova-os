// ONE FRONT DOOR FOR ASK NOVA (19 Oct 2026). Every door that asks Nova
// (routes/voice.js: the PWA ask, the rituals, "start it with me", Siri and
// the Action Button) calls startAsk, and this decides who answers:
//   - he chose the model on this Mac for Ask Nova (the model board) → it
//     answers (lib/localAsk.js), labelled `provider: 'local'`;
//   - otherwise Claude answers (startAskNova), and if Claude FAILS before a
//     word of the answer arrived (the account's usage limit, the CLI dead,
//     no network) the model on this Mac stands in, when the board's fallback
//     is on and the model can run, on the SAME job id the client is already
//     polling. The stand-in says why on the result (provider, fallback,
//     reason), which the client renders as a meta line.
// Consults (lib/consult.js) stay on Claude: they never come through here.
//
// LOCAL FIRST (27 Oct 2026): with the board's local-first default, the model
// on this Mac answers first and Claude is the escalation. If the local turn
// fails before any answer exists (nothing installed, no memory to load, a
// timeout, an empty reply), Claude answers on the SAME job id
// (holdForEscalation, below), and the result says so: `provider: 'claude',
// escalated: true, reason`.
//
// The id is kept by holding the Claude job's status: the job's `status` is
// an accessor (the sideJob idiom in claudeCode.js), so the moment the warm
// pool writes 'error', a stand-in that can run keeps it 'running', and the
// local turn then writes its own progress, result and status into that same
// object. A poll can never see the error first.
import { startAskNova, getMessageJob, registerAskJob } from './claudeCode.js';
import { randomUUID } from 'node:crypto';
import { lookupWanted, lookupCanRun, runLookupSprint, sprintLine, readSources, glassQuestion } from './lookupSprint.js';
import { thinkingAloud } from '../../src/turnSense.js';
import { publishLookup, lookupPanels } from './visualStream.js';
import { startAskLocal, isLocalOnlySession, localTurnsSinceClaude, transcriptOf, sessionTurns, recordAskTurn } from './localAsk.js';
import { providerFor, laneCanRunLocal, fallbackEnabled, localBoard, laneEnabled } from './modelPrefs.js';
import { localModelConfigured, memoryHeadroom } from './localModel.js';
import { needsClaude } from './askRoute.js';
import { playbooksFor } from './playbooks.js';
import { peopleTalk } from './playbookShelf.js';
import { recordLookup } from './wallRecall.js';

/** Can the model on this Mac stand in right now? A cheap, synchronous
 *  reading: configured, and either already running or with memory to load. */
export function localCanStandIn() {
  if (!fallbackEnabled() || !laneCanRunLocal('ask-nova')) return { ok: false, why: 'the fallback is off' };
  if (!localModelConfigured()) return { ok: false, why: 'the local model is not installed' };
  if (localBoard().ready) return { ok: true };
  const room = memoryHeadroom();
  return room.ok ? { ok: true } : { ok: false, why: room.reason };
}

/** One plain sentence for why Claude did not answer. */
export function plainReason(job) {
  if (job?.limited) return 'Claude was at its usage limit';
  const e = String(job?.error || '').toLowerCase();
  if (/enotfound|econnrefused|etimedout|network|offline|getaddrinfo|fetch failed|connection/.test(e)) return 'Claude could not be reached';
  return 'Claude could not answer';
}

// The Claude half of a turn, given what the model on this Mac said earlier
// in the same conversation: a session it opened starts fresh on Claude with
// the transcript, and turns it answered while Claude was away ride along.
function claudeOptsFor(opts) {
  let claudeOpts = opts;
  const sid = opts.sessionId || null;
  if (sid && !opts.consulted) {
    if (isLocalOnlySession(sid)) {
      // a conversation the model on this Mac opened: Claude has never seen
      // it, so it starts fresh under the same id, with what was said so far
      const said = transcriptOf(sessionTurns(sid));
      claudeOpts = {
        ...opts,
        resume: false,
        context: [opts.context || '', said ? `Earlier in this conversation (answered on the model on this Mac):\n${said}` : ''].filter(Boolean).join('\n\n'),
      };
    } else {
      const missed = localTurnsSinceClaude(sid);
      if (missed.length) {
        const said = transcriptOf(missed, { maxChars: 1200 });
        claudeOpts = { ...opts, liveLine: [opts.liveLine || '', `While you were unavailable, the model on this Mac answered: ${said}`].filter(Boolean).join(' ') };
      }
    }
  }
  return claudeOpts;
}

// The fields the client's poll (routes/claudeCode.js) and the answer watcher
// (lib/alerts.js) read from a job. After an escalation each one reads
// through to Claude's job.
const VIEW_FIELDS = ['partial', 'stage', 'visuals', 'consult', 'noGlass', 'sessionId'];

// HOW AN ESCALATED ASK KEEPS ITS JOB ID (27 Oct 2026). The local turn's job
// is the one the client polls. startAskLocal takes a carrier job;
// startAskNova does not, and teaching it to would thread a carrier through
// the warm pool, the consult loop and settleAskReply in claudeCode.js. The
// smaller honest change is here: Claude runs on its OWN job, and the carrier
// becomes a live view of it. Every field the poll reads (status, result,
// error and VIEW_FIELDS) is an accessor onto Claude's job from that moment,
// so a partial streams through as it is written, with no polling loop and no
// copy that can fall behind. Only the result is dressed: it carries
// provider 'claude', escalated and the reason. A Claude failure keeps
// Claude's words and adds why this Mac did not answer first.
//
// ONE BRIDGE, TWO LANES (27 Oct 2026, the local Coach): the hold and the
// view are lane-agnostic, so lib/coachTurn.js escalates a local Coach turn
// through these same two functions instead of a second copy. A lane hands
// `escalate(carrier, localError, reason)`; the local turn may name its own
// reason (`job.escalateReason`, e.g. "a change to your program goes to
// Claude") when it is handing up on purpose rather than failing.
export const LOCAL_FAILURE_PREFIX = /^The model on this Mac could not answer: /;

/** Hold a local job's status so a failure before any text hands the SAME job
 *  to Claude. `escalate(job, localError, reason)` runs on the next tick. */
export function holdForEscalation(job, { lane, escalate }) {
  let status = job.status;
  let handed = false;
  Object.defineProperty(job, 'status', {
    enumerable: true,
    configurable: true,
    get: () => status,
    set: (v) => {
      if (v === 'error' && !handed && status === 'running' && !String(job.result?.text || '').trim()) {
        if (laneEnabled(lane)) {
          handed = true;
          // the local turn writes job.error just before the status: read it
          // now, and keep the poll from seeing it while Claude is asked
          const localError = String(job.error || 'it returned no answer').replace(LOCAL_FAILURE_PREFIX, '');
          const reason = job.escalateReason || `the model on this Mac could not answer: ${localError}`;
          job.error = null;
          setImmediate(() => escalate(job, localError, reason));
          return; // stays 'running'
        }
        console.log(`${lane}: the model on this Mac could not answer and the lane is off`);
      }
      status = v;
    },
  });
}

/** A Claude job code sent past the model on this Mac (a routed question,
 *  lib/coachRoute.js, 1 Nov 2026): when it settles ready, its result says so,
 *  provider 'claude', escalated and why, the same "asked Claude · why" line
 *  Ask Nova's routing writes in holdForStandIn below. Chains any status
 *  accessor already on the job. */
export function labelRouted(job, reason) {
  const prior = Object.getOwnPropertyDescriptor(job, 'status');
  let status = job.status;
  Object.defineProperty(job, 'status', {
    enumerable: true,
    configurable: true,
    get: () => (prior?.get ? prior.get() : status),
    set: (v) => {
      if (v === 'ready' && job.result?.text) job.result = { ...job.result, provider: 'claude', escalated: true, reason };
      if (prior?.set) prior.set(v); else status = v;
    },
  });
}

/** A carrier that could not reach Claude at all: a plain error, said once. */
export function failCarrier(carrier, message) {
  Object.defineProperty(carrier, 'error', { value: message, writable: true, enumerable: true, configurable: true });
  Object.defineProperty(carrier, 'status', { value: 'error', writable: true, enumerable: true, configurable: true });
}

/** Make `carrier` a live view of `claudeJob`, its result dressed with
 *  provider 'claude', escalated and the reason. `onReady(claudeJob)` runs
 *  once when Claude's answer is ready (polled or not), for session memory.
 *  `firstWhy` is the sentence a Claude failure ends with. */
export function becomeViewOf(carrier, claudeJob, { reason, firstWhy, onReady = null }) {
  carrier.provider = 'claude';
  carrier.escalated = true;
  carrier.reason = reason;
  let recorded = false;
  const record = () => {
    if (recorded || claudeJob.status !== 'ready' || !claudeJob.result?.text) return;
    recorded = true;
    try { onReady?.(claudeJob); } catch { /* memory is best-effort */ }
  };
  Object.defineProperty(carrier, 'status', {
    enumerable: true,
    configurable: true,
    get: () => { record(); return claudeJob.status; },
    set: () => {}, // Claude's job owns the status now; the local turn is over
  });
  Object.defineProperty(carrier, 'result', {
    enumerable: true,
    configurable: true,
    get: () => (claudeJob.result ? { ...claudeJob.result, provider: 'claude', escalated: true, reason } : claudeJob.result),
    set: () => {},
  });
  Object.defineProperty(carrier, 'error', {
    enumerable: true,
    configurable: true,
    get: () => (claudeJob.error ? `${claudeJob.error} ${firstWhy}` : claudeJob.error),
    set: () => {},
  });
  // a mark the door set on the carrier before the hand-over (routes/voice.js
  // markNoGlass: he is driving) must survive it: Claude's job inherits it
  if (carrier.noGlass && claudeJob.noGlass === undefined) claudeJob.noGlass = carrier.noGlass;
  for (const k of VIEW_FIELDS) {
    Object.defineProperty(carrier, k, {
      enumerable: true,
      configurable: true,
      get: () => claudeJob[k],
      set: (v) => { claudeJob[k] = v; },
    });
  }
  // a turn that finishes with no poll still lands in the session memory
  const until = Date.now() + 10 * 60_000;
  const tick = setInterval(() => {
    record();
    if (recorded || claudeJob.status === 'error' || Date.now() > until) clearInterval(tick);
  }, 1000);
  tick.unref?.();
}

function escalateAsk(carrier, cwd, opts, localError, reason) {
  console.log(`ask: ${reason}; Claude answers on the same job`);
  const firstWhy = `The model on this Mac could not answer first: ${localError}.`;
  let claudeJob = null;
  try {
    let claudeOpts = claudeOptsFor(opts);
    // what the agents already told Nova on this Mac: Claude builds on it and
    // does not ask them the same thing again (the Researcher takes minutes)
    if (carrier.agentAnswers) {
      claudeOpts = { ...claudeOpts, context: [claudeOpts.context || '', `Nova on his Mac already asked the agents about this question. What they said (ask again only for something genuinely new):\n${carrier.agentAnswers}`].filter(Boolean).join('\n\n') };
    }
    const jobId = startAskNova(cwd, claudeOpts);
    claudeJob = getMessageJob(jobId);
  } catch (e) {
    failCarrier(carrier, `${e.message} ${firstWhy}`);
    return;
  }
  if (!claudeJob) {
    failCarrier(carrier, `Claude could not be asked. ${firstWhy}`);
    return;
  }
  // Claude's answer is kept in the session memory too, so a later local
  // turn knows the conversation it is joining (the stand-in's rule, below)
  becomeViewOf(carrier, claudeJob, {
    reason,
    firstWhy,
    onReady: (cj) => {
      if (cj.result.sessionId) recordAskTurn(cj.result.sessionId, { q: opts.question, a: cj.result.text, provider: 'claude' }).catch(() => {});
    },
  });
}

function holdForStandIn(job, cwd, opts, { newSession, routed = null }) {
  let status = job.status;
  let handed = false;
  Object.defineProperty(job, 'status', {
    enumerable: true,
    configurable: true,
    get: () => status,
    set: (v) => {
      if (v === 'error' && !handed && status === 'running' && !String(job.partial || '').trim()) {
        const can = localCanStandIn();
        if (can.ok) {
          handed = true;
          // the warm pool sets job.error right after the status: read it once
          // this tick is done, then the stand-in owns the job (a plain status
          // again, so its own writes land as they are made)
          setImmediate(() => {
            const claudeError = job.error || null;
            const reason = plainReason(job);
            console.log(`ask: Claude failed before any text (${String(claudeError || '').slice(0, 120)}); the model on this Mac is standing in`);
            Object.defineProperty(job, 'status', { value: 'running', writable: true, enumerable: true, configurable: true });
            job.claudeError = claudeError;
            job.error = null;
            startAskLocal(cwd, {
              question: opts.question, sessionId: opts.sessionId || null, liveLine: opts.liveLine || '',
              spoken: !!opts.spoken, direct: !!opts.direct, where: opts.where || null, fallback: true, reason, vaultPages: opts.vaultPages || '', presearched: opts.lookup || null,
            }, { job, claudeError, opened: newSession });
          });
          return; // stays 'running'
        }
        console.log(`ask: Claude failed and the model on this Mac cannot stand in (${can.why})`);
      }
      // a question code sent past the model on this Mac says why, the
      // same "asked Claude · why" line a hand-up shows
      if (v === 'ready' && !handed && routed && job.result?.text) job.result = { ...job.result, provider: 'claude', escalated: true, reason: routed };
      status = v;
      // a Claude answer is kept in the session memory too, so a later
      // stand-in knows the conversation it is joining
      if (v === 'ready' && !handed && job.result?.text && job.result.sessionId) {
        recordAskTurn(job.result.sessionId, { q: opts.question, a: job.result.text, provider: 'claude' }).catch(() => {});
      }
    },
  });
}

// LOOK IT UP FIRST (7 Nov 2026, lib/lookupSprint.js, design/ROSE-STUDY.md).
// Code decides from his own words (`raw`, undressed of the on-screen block)
// that this turn needs the outside world; the sprint searches, reads and
// finds clips inside its budget, publishing each page and clip onto the
// glass as it lands; THEN the model is asked, with the pages after his
// words. The job he polls is a carrier minted at once (he hears the ack and
// sees the wall fill), which becomes a live view of the model's job the
// moment that starts. Never for a consult, never twice (`opts.lookup` set).
function startLookupAsk(cwd, opts, want) {
  const carrier = { id: randomUUID().slice(0, 8), status: 'running', result: null, error: null, partial: '', visuals: {}, lookup: null, sprintLine: null, inner: null };
  registerAskJob(carrier);
  console.log(`ask: looking up "${want.query}" first (${want.why}${want.depth === 'deep' ? ', deep' : ''})`);
  // a sprint longer than a breath says so, once, in code's words
  const slow = setTimeout(() => { if (!carrier.inner) carrier.sprintLine = sprintLine(carrier.lookup); }, 4000);
  slow.unref?.();
  const publish = (lk) => {
    if (carrier.inner) { carrier.inner.lookup = lk; carrier.inner.visuals = { ...(carrier.inner.visuals || {}), ...lookupPanels(lk) }; } else publishLookup(carrier, lk);
  };
  runLookupSprint(want.query, { name: want.name, pages: want.pages, clips: want.clips, budgetMs: want.budgetMs, enough: want.enough, depth: want.depth, onSearched: publish, onPage: publish, onClips: publish })
    .then((lookup) => {
      clearTimeout(slow);
      console.log(`ask: lookup "${lookup.query}": ${readSources(lookup).length}/${lookup.sources.length} page(s) read, ${lookup.clips.length} clip(s), ${lookup.timings.total}ms, hosts ${lookup.hostsRead.join(', ') || 'none'}${lookup.searchError ? `, search failed: ${lookup.searchError}` : ''}`);
      // the cards go into the durable record, so he can bring them back by name another day (lib/wallRecall.js)
      try { recordLookup(lookup); } catch (e) { console.log(`ask: the lookup could not be recorded for recall: ${e.message}`); }
      const innerId = startAskNow(cwd, { ...opts, lookup });
      const inner = getMessageJob(innerId);
      if (!inner) { failCarrier(carrier, 'The turn could not be started after the lookup.'); return; }
      mirrorJob(carrier, inner);
    })
    .catch((e) => { clearTimeout(slow); failCarrier(carrier, `The lookup failed: ${e.message}`); });
  return carrier.id;
}

// the carrier becomes a live view of the model's job: every field the poll
// reads comes from the inner job; the lookup's own cards stay on the glass
function mirrorJob(carrier, inner) {
  const own = { ...(carrier.visuals || {}) };
  carrier.inner = inner;
  for (const k of ['status', 'result', 'error', 'partial', 'stage', 'consult', 'noGlass', 'sessionId', 'lookup', 'provider', 'escalated', 'reason', 'sprintLine', 'markChecks', 'agentAnswers', 'claudeError']) {
    Object.defineProperty(carrier, k, { enumerable: true, configurable: true, get: () => inner[k], set: (v) => { inner[k] = v; } });
  }
  Object.defineProperty(carrier, 'visuals', { enumerable: true, configurable: true, get: () => ({ ...own, ...(inner.visuals || {}) }), set: (v) => { inner.visuals = v; } });
}

/** Start one Ask Nova turn on whichever model should answer it; returns the
 *  job id (synchronously, like startAskNova). Same options as startAskNova,
 *  plus `raw` (his undressed words) for the lookup decision. */
export function startAsk(cwd, opts = {}) {
  if (opts.lookup === undefined && !opts.consulted && !opts.direct) {
    const want = lookupWanted(opts.raw || opts.question, { previous: opts.previous || '' });
    if (want && lookupCanRun()) return startLookupAsk(cwd, opts, want);
    if (want) console.log(`ask: a lookup was wanted ("${want.query}") but the web cannot be searched right now`);
  }
  return startAskNow(cwd, opts);
}

function startAskNow(cwd, opts = {}) {
  // code decides which questions the small model may take (lib/askRoute.js):
  // one that needs the evidence, a judgement or another agent goes to Claude,
  // whose Nova can ask Coach and the Researcher
  const local = providerFor('ask-nova') === 'local' && !opts.consulted;
  // a question a playbook he approved fits goes to Claude: the small model
  // never gets playbooks, and it must not quietly answer without one (his call, 7 Nov)
  // THE CONVERSATION IS CLAUDE'S (the reel test, 8 Nov 2026): a turn where he
  // thinks aloud wants one thought back, not a vault answer, and a question
  // about what is on the glass answers from the screen block Claude holds.
  // The small model answered both badly ("I searched for screen wake…").
  // his words alone: the bracketed screen block rides in `raw` and would make
  // every turn look like a long story
  const said = String(opts.raw || opts.question || '').replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
  // HE IS LISTENING (9 Nov 2026). His 14:04 question that day ("my calories
  // have gone down, when and why?") went to the model on this Mac: 30.5 s,
  // 51k characters of context through a 4B model, an 11 s Coach consult
  // inside it, and an answer with the logic backwards ("your body burns more
  // than the plan assumed" about a scale that had not moved). Across the
  // eleven local asks in the log the median was 16 s and the ninetieth
  // percentile 30 s, against Siri answering inside a second in his own
  // recording. A turn he is waiting to HEAR is Claude's from the start; the
  // model on this Mac keeps the typed turns, every stand-in when Claude is
  // out (holdForStandIn), and every lane his prefs give it.
  const routed = local
    ? needsClaude(opts.question)
      || (opts.spoken ? 'he is listening for the answer' : null)
      || (thinkingAloud(said) ? 'he is thinking aloud' : null)
      || (glassQuestion(said) ? 'it is about what is on his screen' : null)
      // ten pages read for one answer is a synthesis; the small model answered
      // one with a bare "[1] [4] [5]" line and a Sources list (measured 8 Nov)
      // and a quick one measured 27 s on the small model before it gave up
      // and handed over anyway (8 Nov): a lookup turn is Claude's from the start
      || (opts.lookup ? (opts.lookup.depth === 'deep' ? 'a deep lookup is a synthesis across many pages' : 'the pages were read for this turn and he is waiting') : null)
      || (playbooksFor({ text: opts.question, agent: 'nova', vaultPath: cwd }).length ? 'a playbook fits this' : null)
      // picking one page off a shelf of a hundred, and reading it, is Claude's
      || (peopleTalk(opts.question) ? 'it is about dealing with a person' : null)
    : null;
  if (routed) console.log(`ask: ${routed}; Claude answers (the model on this Mac is not asked)`);
  if (local && !routed) {
    const jobId = startAskLocal(cwd, {
      question: opts.question, sessionId: opts.sessionId || null, liveLine: opts.liveLine || '',
      spoken: !!opts.spoken, direct: !!opts.direct, where: opts.where || null, vaultPages: opts.vaultPages || '', presearched: opts.lookup || null,
    });
    const job = getMessageJob(jobId);
    if (job) holdForEscalation(job, { lane: 'ask-nova', escalate: (carrier, localError, reason) => escalateAsk(carrier, cwd, opts, localError, reason) });
    return jobId;
  }
  const sid = opts.sessionId || null;
  const claudeOpts = claudeOptsFor(opts);
  const jobId = startAskNova(cwd, claudeOpts);
  const job = getMessageJob(jobId);
  // a turn that opened a Claude session: if the stand-in answers it, the
  // session is the local model's (Claude may never have written it down)
  const newSession = claudeOpts.resume === undefined ? !sid : !claudeOpts.resume;
  if (job && !opts.consulted) holdForStandIn(job, cwd, opts, { newSession, routed });
  return jobId;
}
