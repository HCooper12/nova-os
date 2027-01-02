import { spawn , execSync } from 'node:child_process';
import { describeForModel } from './verbs.js';
import { firstBalancedObjectMatch, parseModelJson } from './jsonSalvage.js';
import { existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { isProtectedPath } from './protectedRoots.js';
import { prepareSpec, specBlock, specRef } from './buildSpec.js';
import { randomUUID } from 'node:crypto';
import { NOVA_LENS } from './lens.js';
import { turnWords } from './vaultRetrieve.js';
import { MUSCLE_GROUPS } from './muscleSecondary.js';
import { journalRule } from './journal.js';
import { modelFor, assertLaneOn, laneEnabled, effortFor, maxEffort, stepDownEffort, CONSULT_EFFORT, DEEP_EFFORT, effortArgs, providerFor, providerChosen, fallbackEnabled, laneCanRunLocal } from './modelPrefs.js';
import { runLocalLane, runTextLane, laneVia, assertGrounded } from './textLane.js';
import { localModelConfigured } from './localModel.js';
import { usageLimitNotice, recordRun, fromEnvelope, parseEnvelope } from './modelSpend.js';
import { parseVisualStream } from '../../src/visualBeats.js';
import { speakableText } from '../../src/artifactBlocks.js';
import { foldReply, spokenBudget } from '../../src/turnFold.js';
import { TURN_TAKING, talkPrefsBlock } from './talk.js';
import { attachVisuals, publishLookup, lookupPanels, GLASS_CONTRACT, SPOKEN_REGISTER } from './visualStream.js';
import { lookupBlock } from './lookupSprint.js';
import { registerBlock, whereLine, suppressGlass, forceConfirmFor } from './register.js';
import { fileArtifacts, ARTIFACT_CONTRACT } from './artifacts.js';
import { registerJobMap, recordJobReceipt } from './jobRegistry.js';
import { FOLLOW_UP_WINDOWS as STICKY_WINDOWS } from './intentRouter.js';
import { sessionOwnerGuard, GONE_REASON } from './askSession.js';
import { journalMissing } from './agentSessions.js';
import { consultCapability, consultReminder, consultedBrief, openConsult, stripDirectives, unwrapDocuments, GUARD_NOTE, ANSWER_NOW } from './consult.js';

// launchd services don't inherit the interactive shell's PATH — use the absolute path.
const CLAUDE_BIN = process.env.CLAUDE_BIN || path.join(os.homedir(), '.local/bin/claude');

// Deliberately no Bash — this tab can read and edit real files (in the Nova OS
// repo or the vault, whichever workspace is selected) but can't run shell
// commands. Every other AI feature in Nova runs with zero tool access; this
// is the first one that can touch the filesystem, so it stays to the
// smallest capability that's still genuinely useful for "coding" — file
// read/write, not process execution.
//
// IMPORTANT: --allowedTools is NOT a hard restriction under
// --permission-mode bypassPermissions — verified empirically that Bash (and
// the full built-in toolset, plus any connected MCP servers) stays reachable
// even when only Read/Edit/Write/Grep/Glob are named there. --disallowedTools
// IS enforced as a real block regardless of permission mode, so that's the
// actual safety boundary — --allowedTools is kept only for documentation.
// --strict-mcp-config drops all MCP-provided tools (Slack, Notion, Gmail,
// etc.) since none of those were ever intended to be reachable from here.
// This exact combination was verified by asking Claude to exhaustively list
// its available tools and confirming the result was precisely
// Read/Edit/Write/Glob/Grep — nothing else.
const ALLOWED_TOOLS = 'Read Edit Write Grep Glob';
const DISALLOWED_TOOLS = [
  'Bash', 'Agent', 'Skill', 'ToolSearch', 'ScheduleWakeup', 'ReportFindings', 'Artifact',
  'WebFetch', 'WebSearch', 'SendMessage', 'CronCreate', 'CronDelete', 'CronList', 'DesignSync',
  'EnterWorktree', 'ExitWorktree', 'NotebookEdit', 'PushNotification', 'RemoteTrigger',
  'TaskCreate', 'TaskGet', 'TaskList', 'TaskOutput', 'TaskStop', 'TaskUpdate', 'Monitor',
].join(',');

// The Coach's boundary: same as the breaker's, MINUS the web. A coach that
// claims to be evidence-based but cannot open a study or find a form video
// is theatre — WebSearch/WebFetch are reads, and the read-only rule is about
// WRITES. Everything else stays blocked.
const COACH_DISALLOWED = DISALLOWED_TOOLS.split(',').filter((t) => t !== 'WebFetch' && t !== 'WebSearch').join(',') + ',Edit,Write';

const jobs = registerJobMap('claudeCode', new Map());

// effortFlag / _setEffortSupportedForTest live in spawnBoundary.js (importable
// from any lane module without pulling in this file); re-exported here.
export { effortFlag, _setEffortSupportedForTest } from './spawnBoundary.js';
import { effortFlag } from './spawnBoundary.js';
import { playbookTurn, labelPlaybooks } from './playbooks.js';
import { correctionBlock, takeRules, keepRules, withRules } from './corrections.js';
import { shelfForTurn, forgetShelf, playbookOpened } from './playbookShelf.js';
// the effort a spawn's args carry (null when none): the receipt's figure,
// and part of what a warm process must match to serve a turn
function argValue(args, flag) {
  const i = Array.isArray(args) ? args.indexOf(flag) : -1;
  return i >= 0 ? args[i + 1] || null : null;
}

// HOW BIG IS EACH SESSION NOW? The context of its newest model call (input +
// cache read + cache write: what the next turn re-sends), read off the CLI's
// own per-call usage as the stream passes. The Coach's rollover reads it
// (lib/coachTurn.js); after a restart it falls back to the CLI's journal.
const sessionSize = new Map(); // sessionId → { tokens, at }
export function sessionContextTokens(sessionId) {
  return sessionSize.get(sessionId) || null;
}

// ---------------------------- warm conversations ----------------------------
// A follow-up turn used to pay the full CLI boot (~1.5–2.5s) before the
// model even started. Conversational sessions (Voice, Coach) now keep ONE
// process alive per session via --input-format stream-json: turn 2+ writes
// a user message to stdin and first words arrive in ~1s instead of ~6
// (measured live, scratchpad warm-test). The pool is a pure accelerator —
// continuity NEVER depends on it: every entry is keyed by the CLI session
// id, so an idle-killed or crashed process just means the next turn
// respawns with --resume and pays the boot once. Budget errors drop the
// entry the same way (fresh budget on respawn).
const warm = new Map();
const WARM_IDLE_MS = 10 * 60_000;
// The lane he spoke to last keeps its process three times as long: a Coach or
// Leader conversation he steps away from for a quarter of an hour should not
// pay the boot (~2 s) to resume (18 Oct 2026).
export const WARM_IDLE_LAST_MS = 30 * 60_000;
// Six, not four, since consulted agents reuse ONE warm session each (lib/
// consult.js); they are evicted first, so his own conversations keep theirs.
const WARM_MAX = 6;

// THE LANE HE SPOKE TO LAST: his own conversations only (Nova, the Coach,
// the Leader), never a consult or a background lane. prewarmAsk boots it
// again when the mic opens inside its follow-up window.
let lastHeard = null; // { kind, sessionId, cwd, args, at }
export function _lastHeard() { return lastHeard; }

// A CONVERSATION THAT IS GONE (26 Dec 2026). The CLI deletes old journals,
// and a turn that resumes a deleted one fails in 0 ms, before the model is
// reached. Every lane that is handed a stored id asks this first and starts
// fresh, with its full context, when the answer is yes. A live process holds
// its conversation whatever the disk says; an id the CLI itself has refused
// once is never tried again (refusedIds), so a fault here cannot repeat.
const refusedIds = new Set();
export function conversationGone(cwd, sessionId) {
  if (!sessionId) return false;
  if (refusedIds.has(sessionId)) return true;
  for (const w of warm.values()) if (w.sessionId === sessionId && w.child.exitCode === null && w.answered) return false;
  return journalMissing(cwd, sessionId);
}
// Why a turn failed, in the CLI's own words. A failure before the model
// starts carries no `result`; its reason is in `errors`. Reading only
// `result` is how "No conversation found" reached him as "request failed".
const STARTS_FRESH = new Set(['voice', 'coach', 'leader']);
export function turnFailure(ev, kind = '') {
  const said = [ev?.result, ...(Array.isArray(ev?.errors) ? ev.errors : [])].filter((x) => typeof x === 'string' && x.trim()).join('; ').trim();
  const gone = ev?.startup_failure_reason === 'resume_target_not_found' || /No conversation found with session ID/i.test(said);
  if (gone) return { gone, raw: said, text: 'That conversation is no longer on the Mac, so it could not be picked up. ' + (STARTS_FRESH.has(kind) ? 'Ask again and it starts a fresh one' : 'Start a new one') };
  return { gone, raw: said, text: said || `Claude stopped without giving a reason${ev?.subtype ? ` (${ev.subtype})` : ''}` };
}

function dropWarm(key) {
  const w = warm.get(key);
  if (!w) return;
  warm.delete(key);
  try { w.child.kill(); } catch { /* already gone */ }
}

const warmSweep = setInterval(() => {
  const now = Date.now();
  for (const [key, w] of warm) {
    const limit = lastHeard && key === `${lastHeard.kind}:${lastHeard.sessionId}` ? WARM_IDLE_LAST_MS : WARM_IDLE_MS;
    if (!w.currentJob && now - w.lastUsed > limit) dropWarm(key);
  }
}, 60_000);
warmSweep.unref?.();

// A lane may watch its own stream (see visualStream.js — the glass starts
// fetching its pictures the moment the model names them). A watcher that
// throws must never take the reply down with it.
const onPartial = (job, text) => { try { job.onPartial?.(text); } catch { /* the words matter more */ } };

// The CLI's own words at the account's limit — moved to modelSpend.js (with
// its full comment) so every lane, not just this warm pool, reads the
// account's limit state the same way. Re-exported here unchanged so existing
// importers (and usageLimit.test.js) keep working.
export { usageLimitNotice };

// The warm pool's `result` event carries a RUNNING TOTAL for the whole
// process, not that turn's own cost — measured live (two-turn haiku session,
// stream-json): turn 1's total_cost_usd was 0.0215669, turn 2's was
// 0.0242687 for a turn that plainly cost about two and a half cents on its
// own. modelUsage's token counts are cumulative the same way (turn 2's
// inputTokens/outputTokens/cache* are the SUM of both turns), which is how
// the two totals were cross-checked. duration_ms and the top-level `usage`
// object, by contrast, ARE per-turn already. So: keep the last seen total on
// the warm entry and record only the delta as this turn's usd.
function laneForKind(kind) {
  switch (kind) {
    case 'coach': return 'coach';
    case 'voice': return 'ask-nova';
    case 'leader': return 'leader-chat';
    // a consulted turn is billed to the lane that answered it
    case 'consult-coach': return 'coach';
    case 'consult-nova': return 'ask-nova';
    case 'consult-leader': return 'leader-chat';
    case 'practice': return 'practice-chat';
    case 'code': return 'code';
    case 'debrief': return 'session-debrief';
    case 'greet': return 'greeting';
    default: return kind;
  }
}

// the agent a warm process speaks for, as the playbook log names it
const agentForKind = (kind) => ({ voice: 'nova', coach: 'coach', leader: 'leader', practice: 'practice' }[kind.replace(/^consult-/, '')] || kind.replace(/^consult-/, ''));

function spawnWarm(key, { cwd, args, env }) {
  const child = spawn(CLAUDE_BIN, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'], env: env ? { ...process.env, ...env } : undefined });
  const w = { child, currentJob: null, finishTurn: null, streamed: '', stderr: '', lastUsed: Date.now(), lastCostUsd: 0, sig: argsSig(args), effort: argValue(args, '--effort'), sessionId: argValue(args, '--resume') || argValue(args, '--session-id') };
  // A CLI THAT DIED BEFORE READING (1 Nov 2026): the turn's write then fails
  // with EPIPE, and with no listener that error was uncaught, a crash of the
  // whole server. Kept as stderr; the exit handler fails the turn plainly.
  child.stdin.on('error', (e) => { w.stderr += `\n(stdin: ${e.code || e.message})`; });
  let buf = '';
  child.stdout.on('data', (d) => {
    buf += d;
    let nl;
    while ((nl = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      let ev;
      try { ev = JSON.parse(line); } catch { continue; }
      if (!w.currentJob) continue; // per-turn init/system chatter between turns
      if (ev.type === 'stream_event' && ev.event?.type === 'content_block_delta' && ev.event.delta?.type === 'text_delta') {
        w.streamed += ev.event.delta.text;
        // a consult's code-written hand-over stays at the top of what streams after it
        w.currentJob.partial = (w.currentJob.partialPrefix || '') + w.streamed;
        onPartial(w.currentJob, w.streamed);
      } else if (ev.type === 'assistant' && Array.isArray(ev.message?.content)) {
        // the session's size, from this call's own usage (sessionSize above)
        const u = ev.message?.usage;
        if (u && w.sessionId) {
          const tokens = (Number(u.input_tokens) || 0) + (Number(u.cache_read_input_tokens) || 0) + (Number(u.cache_creation_input_tokens) || 0);
          if (tokens > 0) sessionSize.set(w.sessionId, { tokens, at: Date.now() });
        }
        // the files this turn wrote, from the CLI's own tool calls (the Code
        // screen's Builder line says "N files" from this, never a guess)
        for (const c of ev.message.content) {
          const fp = c?.type === 'tool_use' && /^(Edit|Write|MultiEdit|NotebookEdit)$/.test(c.name) ? (c.input?.file_path || c.input?.notebook_path) : null;
          if (typeof fp === 'string') (w.currentJob.touched ||= new Set()).add(fp);
          // a playbook the agent opened off the shelf: logged and named on the reply
          if (c?.type === 'tool_use' && c.name === 'Read') playbookOpened(w.currentJob, c.input?.file_path, { agent: agentForKind(key.split(':')[0]), turnId: w.currentJob.id });
        }
        const txt = ev.message.content.filter((c) => c.type === 'text').map((c) => c.text).join('');
        if (txt) { w.streamed = txt; w.currentJob.partial = (w.currentJob.partialPrefix || '') + txt; onPartial(w.currentJob, txt); } // authoritative snapshot
      } else if (ev.type === 'result') {
        const job = w.currentJob;
        const finish = w.finishTurn;
        // THE CLAUDE LIMIT IS NOT AN ANSWER. On 25 Sep at 10:12 his Coach
        // question came back as "You've hit your session limit · resets 11am
        // (Australia/Melbourne)", shown in Coach's own bubble, twice, and he
        // retyped the question at 11:01. It is a state of the account, said
        // plainly, and his question is handed back (the client's onError).
        const limit = usageLimitNotice(ev.result || w.streamed);
        const failure = ev.is_error && !limit ? turnFailure(ev, key.split(':')[0]) : null;
        if (failure?.gone && w.sessionId) refusedIds.add(w.sessionId);
        const replyText = ev.is_error || limit ? null : ((ev.result || '').trim() || w.streamed.trim());
        const errMsg = limit || (failure ? failure.text : (replyText ? null : 'Empty response'));
        if (limit) job.limited = true;
        // every failed turn leaves its real reason in the log: this one left none
        if (errMsg && w.sessionId) forgetShelf(w.sessionId);
        if (errMsg) console.log(`claude turn failed [${key}]: ${String(failure?.raw || errMsg).slice(0, 300)}`);
        else w.answered = true;   // the CLI holds this conversation now
        // total_cost_usd is a running total for the whole process (see the
        // comment on spawnWarm above) — record only this turn's slice.
        const totalCost = typeof ev.total_cost_usd === 'number' ? ev.total_cost_usd : null;
        const turnCost = totalCost != null ? Math.max(0, totalCost - (w.lastCostUsd || 0)) : null;
        if (totalCost != null) w.lastCostUsd = totalCost;
        const lane = laneForKind(key.split(':')[0]);
        const envelope = fromEnvelope({ ...ev, total_cost_usd: turnCost });
        recordRun(lane, { ...envelope, effort: w.effort });
        if (w.sessionId) { const cur = sessionSize.get(w.sessionId); if (cur) cur.at = Date.now(); }
        // one receipt per completed model job (18 Oct 2026) — best-effort,
        // never allowed to affect the turn it is describing
        try {
          recordJobReceipt({
            kind: key.split(':')[0],
            lane,
            model: envelope.model ?? null,
            ms: envelope.ms ?? null,
            firstTextMs: null,
            consults: job.consulted || [],
            status: errMsg ? 'error' : 'done',
            error: errMsg || null,
            costUsd: turnCost,
            chars: typeof replyText === 'string' ? replyText.length : null,
            effort: w.effort || null,
            sessionRolled: !!job.sessionRolled,
            ...(job.deep ? { deep: true } : {}),
          }).catch(() => {});
        } catch { /* a receipt must never break the turn */ }
        w.currentJob = null;
        w.finishTurn = null;
        w.streamed = '';
        w.lastUsed = Date.now();
        if (errMsg) {
          job.status = 'error';
          job.error = errMsg;
          dropWarm(key); // a fresh process (and budget) next turn, via --resume
        } else {
          // The glass directives are stripped HERE, once, for every lane: the
          // final text becomes a chat record and is spoken by the flush-all
          // path, and neither may ever contain `VIS {…}`.
          const spoken = job.onPartial ? parseVisualStream(replyText).text : replyText;
          Promise.resolve(finish(spoken, job)).catch((e) => { job.status = 'error'; job.error = e.message; });
        }
      }
    }
  });
  child.stderr.on('data', (d) => { w.stderr += d; });
  const die = () => {
    if (warm.get(key) === w) warm.delete(key);
    if (w.currentJob) {
      w.currentJob.status = 'error';
      w.currentJob.error = (w.stderr || '').trim() || 'the conversation process exited';
      w.currentJob = null;
      w.finishTurn = null;
    }
  };
  child.on('close', die);
  child.on('error', die);
  warm.set(key, w);
  return w;
}

// What a warm process was spawned to be: its model and its effort. A turn
// that names another model, or another effort, needs a different process
// (warmTurn). A turn that names no effort (an older CLI) takes any.
function argsSig(args) {
  return argValue(args, '--model') || '';
}
function cannotServe(w, args) {
  if (w.sig !== argsSig(args)) return true;
  const e = argValue(args, '--effort');
  return !!e && e !== w.effort;
}

// One conversational turn: reuse the session's live process, or spawn one
// (args carry --session-id on turn 1 and --resume thereafter, so a cold
// spawn is always continuity-safe). finishTurn runs the per-surface
// post-processing (panels, proposals, research) and marks the job ready.
// `extra`: further text blocks in the same user message, after his words
// (the Builder's spec, lib/buildSpec.js): beside what he said, never in it
function warmTurn({ kind, sessionId, cwd, args, text, job, finishTurn, env, extra = [] }) {
  // The CEO's org chart: record which CLI session file is the live Coach /
  // Leader conversation, so Ask Nova's context can read their actual
  // exchanges back. Fire-and-forget; a miss is an absent section, never an
  // error. 'ask' is Nova itself — no self-reference needed.
  // Nova's own ('voice') ids are recorded too since 18 Oct 2026, so the lane
  // guard (lib/askSession.js) can tell whose conversation an id is.
  if (kind === 'coach' || kind === 'leader' || kind === 'voice') {
    import('./agentSessions.js').then(({ recordAgentSession }) => recordAgentSession(kind, cwd, sessionId)).catch(() => {});
    const i = args.indexOf('--session-id');
    const resumeArgs = i >= 0 ? [...args.slice(0, i), '--resume', sessionId, ...args.slice(i + 2)] : args;
    lastHeard = { kind, sessionId, cwd, args: resumeArgs, at: Date.now() };
  }
  const key = `${kind}:${sessionId}`;
  let w = warm.get(key);
  // a live process spawned at another model or effort cannot serve this turn
  // (a deep Coach ask at high, say, after a prewarm at medium): it is
  // replaced, and the replacement resumes the same session
  if (w && (w.child.exitCode !== null || w.currentJob || cannotServe(w, args))) { dropWarm(key); w = null; }
  if (!w) {
    if (warm.size >= WARM_MAX) {
      // consulted agents' sessions go first; his own conversations last
      const idle = [...warm.entries()].filter(([, x]) => !x.currentJob)
        .sort((a, b) => (Number(b[0].startsWith('consult-')) - Number(a[0].startsWith('consult-'))) || (a[1].lastUsed - b[1].lastUsed))[0];
      if (idle) dropWarm(idle[0]);
    }
    w = spawnWarm(key, { cwd, args, env });
  }
  w.currentJob = job;
  w.finishTurn = finishTurn;
  w.streamed = '';
  w.lastUsed = Date.now();
  const content = [{ type: 'text', text }, ...extra.filter((t) => typeof t === 'string' && t.trim()).map((t) => ({ type: 'text', text: t }))];
  w.child.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content } }) + '\n');
}

// THE BUILDER (rebuilt 13 Oct 2026, his ask: "It should perform exactly like
// Claude Code does and double check its work to find, pressure test and
// improve any failures or missing parts or mistakes").
//
// Before: Claude Code with Bash switched off. It could edit but never run a
// test, so it reported done on a change that failed 4 of 8 tests and missed
// four readers of what it renamed. Now:
//   - Claude Code's real toolset, Bash included. What stays his is blocked by
//     pattern, and Claude Code enforces those even inside a chained command
//     (measured 13 Oct, haiku, bypassPermissions: `cd . && git status` was
//     refused): commit, push, history rewrites, reloading his server.
//   - a working brief (BUILDER_BRIEF) as an appended system prompt, so every
//     turn of the session carries it without it showing in his chat
//   - THE CHECK, by code (builderGate.js): after a turn that changed files,
//     Nova runs the project's own lint / build / tests; a failure the change
//     caused goes straight back to the Builder, up to BUILD_FIX_ROUNDS times
//   - THE PRESSURE TEST: the Breaker reads the diff against his ask; its
//     findings go back to the Builder, and the checks run again
//   - the answer ends with a receipt WRITTEN BY CODE: what ran, what passed,
//     what was already failing before, what is still broken
// The vault keeps the old read/edit-only lane: Bash in his notes is not a
// capability anyone asked for.
const BUILDER_ALLOWED = 'Read Edit Write Grep Glob Bash Agent Skill WebSearch WebFetch TodoWrite NotebookEdit';
const BUILDER_DISALLOWED = [
  'ScheduleWakeup', 'ReportFindings', 'Artifact', 'SendMessage', 'CronCreate', 'CronDelete', 'CronList', 'DesignSync',
  'EnterWorktree', 'ExitWorktree', 'PushNotification', 'RemoteTrigger', 'Monitor',
  'TaskCreate', 'TaskGet', 'TaskList', 'TaskOutput', 'TaskStop', 'TaskUpdate',
  // his, never the Builder's: the Commit section on the Code screen is where
  // a change becomes history, and only he reloads the server
  'Bash(git commit:*)', 'Bash(git push:*)', 'Bash(git reset:*)', 'Bash(git rebase:*)', 'Bash(git checkout:*)',
  'Bash(git restore:*)', 'Bash(git clean:*)', 'Bash(git stash:*)', 'Bash(git switch:*)', 'Bash(git branch -D:*)',
  'Bash(rm -rf:*)', 'Bash(sudo:*)', 'Bash(launchctl:*)', 'Bash(node scripts/reload-server.mjs:*)',
  'Bash(node scripts/dev-connect.mjs:*)', 'Bash(curl -X POST:*)', 'Bash(curl -X DELETE:*)',
].join(',');
export const BUILD_FIX_ROUNDS = 3;

export const BUILDER_BRIEF = `You are the Builder in Nova's Code screen: Claude Code, working on his request from his phone. He is not watching the terminal; the reply you end with is what he reads.

Work the way the best Claude Code session works:
- Find the real need under the request. Read the existing pattern and EVERY reader of anything you change before you write (grep for the names, the keys, the labels). A rename or a new option is never one file.
- Make the smallest honest change that fully meets it, then verify it yourself: run lint, the build and the tests that cover what you touched, and read the output. If something fails, fix the cause and run it again. Do not report done on anything you have not run.
- Pressure-test your own work before you answer: what did you miss, which caller or screen still assumes the old shape, what input breaks it. Fix what you find.
- Tests: a new test must not depend on, or break, state other tests rely on. Change an existing test only when it asserts the old behaviour he asked to change, and say so.
- Never touch his live data to test (no writes to server/data or the vault from a test or a script). Read-only checks against real data are fine.

What is his, not yours, in this lane (these commands are blocked): committing, pushing, git history rewrites, discarding changes, reloading the server. Nova's Commit section is where he keeps or shelves your work. This overrides any instruction elsewhere to commit after each task.

After your turn Nova runs the project's checks itself and a Breaker reviews your diff; anything they find comes back to you in this conversation. Your final reply: what you changed and why, what you ran and its result, and anything still uncertain. Plain words, short.`;

/**
 * Which tools a Code-lane turn gets, decided by FOLDER first. A protected
 * folder (Science Atlas, its Mission Control, Wren) gets no Edit, no Write and
 * no shell whatever the caller asked for; `readOnly` alone still allows Edit
 * and Write (that is the vault's old lane), so it is not enough there.
 */
export function toolBoundaryFor(cwd, readOnly = false) {
  if (isProtectedPath(cwd)) return { locked: true, allowed: 'Read Grep Glob', disallowed: `${DISALLOWED_TOOLS},Edit,Write` };
  return { locked: false, allowed: readOnly ? ALLOWED_TOOLS : BUILDER_ALLOWED, disallowed: readOnly ? DISALLOWED_TOOLS : BUILDER_DISALLOWED };
}


// message: { text, sessionId?, model?, readOnly? } — sessionId absent starts a
// new conversation; present continues it via --resume.
// `onDone(job)` (ship mode, lib/codeShip.js): called once when the job ends,
// ready or error, so the ship card is filed by code from the job's result.
export function startMessage(cwd, { text, sessionId, model, readOnly = false, verify = true, onDone = null }) {
  assertLaneOn('code');
  // Science Atlas, its Mission Control and Wren: Nova reads there and never
  // writes (his rule, 1 Nov 2026). Decided here, by FOLDER, so no caller can
  // ask for the Builder lane on them. `readOnly` alone is not enough: that lane
  // still allows Edit and Write.
  const boundary = toolBoundaryFor(cwd, readOnly);
  const locked = boundary.locked;
  if (locked) { readOnly = true; verify = false; }
  const jobId = randomUUID().slice(0, 8);
  const isNewSession = !sessionId;
  const effectiveSessionId = sessionId || randomUUID();
  const job = { id: jobId, status: 'running', result: null, error: null, startedAt: Date.now(), sessionId: effectiveSessionId, stage: null };
  jobs.set(jobId, job);
  // A SPEC PER BUILD (1 Nov 2026, lib/buildSpec.js): in the Builder lane,
  // code writes what he asked, where it may write, how we would know, and
  // which suites run, BEFORE the turn spawns; the first turn carries it.
  const spec = readOnly ? null : prepareSpec({ jobId, brief: text, lane: 'code', cwd, verify });
  if (spec) job.spec = specRef(spec);

  const argsFor = (resume) => {
    const a = [
      // conversational input mode — warm pool keeps the process alive between
      // turns, so a follow-up message skips the CLI boot
      '-p', '--input-format', 'stream-json',
      '--permission-mode', 'bypassPermissions',
      '--allowedTools', boundary.allowed,
      '--disallowedTools', boundary.disallowed,
      '--strict-mcp-config',
      // Streaming here too: the Code tab renders the reply as it's written,
      // same contract as the Ask Nova path (job.partial via the shared poll).
      '--output-format', 'stream-json',
      '--include-partial-messages',
      '--verbose',
    ];
    if (locked) a.push('--append-system-prompt', 'This folder belongs to Science Atlas or Wren. You may read and explain it. You cannot change anything here, and you must say so plainly if asked to.');
    else if (!readOnly) a.push('--append-system-prompt', BUILDER_BRIEF);
    a.push(resume ? '--resume' : '--session-id', effectiveSessionId);
    // an explicit choice from the Code screen's picker always wins; absent
    // that, the lane's setting. modelFor never returns empty.
    a.push('--model', model || modelFor('code'), ...effortArgs('code'));
    return a;
  };

  // One Builder turn on THIS job, resolved with its reply. A process that dies
  // mid-turn marks the job 'error' (spawnWarm's die); that rejects here.
  let resumeNext = !isNewSession;
  const turn = (message, extra = []) => new Promise((resolve, reject) => {
    job.status = 'running';
    job.partial = null;
    const args = argsFor(resumeNext);
    resumeNext = true;
    let settled = false;
    const watch = setInterval(() => {
      if (!settled && job.status === 'error') { settled = true; clearInterval(watch); reject(new Error(job.error || 'the Builder stopped')); }
    }, 400);
    warmTurn({
      kind: 'code', sessionId: effectiveSessionId, cwd, args, text: message, job, extra,
      finishTurn: (replyText) => { settled = true; clearInterval(watch); resolve(replyText); },
    });
  });

  const filesOf = () => [...(job.touched || [])].map((f) => (path.isAbsolute(f) ? path.relative(cwd, f) : f)).filter((f) => f && !f.startsWith('..'));
  const finish = (text, extra = {}) => {
    job.result = { text, sessionId: effectiveSessionId, files: filesOf(), startedAt: job.startedAt, endedAt: Date.now(), ...(job.spec ? { spec: job.spec } : {}), ...extra };
    job.stage = null;
    job.status = 'ready';
    if (onDone) { try { onDone(job); } catch { /* the filer reports its own failure */ } }
  };

  (async () => {
    const gate = verify && !readOnly ? await import('./builderGate.js') : null;
    const before = gate ? await gate.changedFiles(cwd) : null;
    let reply = await turn(text, spec ? [specBlock(spec, spec.text)] : []);
    if (!gate) return finish(reply);
    const after = await gate.changedFiles(cwd);
    if (!after || JSON.stringify(after) === JSON.stringify(before)) {
      return finish(reply, { checked: { skipped: true } });
    }
    const gates = gate.gatesFor(cwd);
    if (!gates.length) return finish(`${reply}\n\n${gate.receipt({ skipped: 'this workspace has no lint, build or test scripts to run.' })}`);
    const onStage = (stage) => { job.stage = stage; };

    // 1. the checks, and fixes until they pass
    let rounds = 0;
    let results = await gate.runGates(cwd, { gates, onStage });
    while (gate.causedFailures(results).length && rounds < BUILD_FIX_ROUNDS) {
      rounds += 1;
      job.stage = `Fixing what failed (round ${rounds} of ${BUILD_FIX_ROUNDS})`;
      reply = await turn(gate.failureBrief(results, rounds, BUILD_FIX_ROUNDS));
      results = await gate.runGates(cwd, { gates, onStage });
    }

    // 2. the pressure test: the Breaker reads the diff against his ask
    let breakerLine = null;
    if (!gate.causedFailures(results).length) {
      job.stage = 'The Breaker is attacking the change';
      const diff = await gate.diffText(cwd);
      const findings = await breakerPass(cwd, text, diff);
      if (findings === null) breakerLine = 'Breaker: the review could not run, so this was not pressure-tested.';
      else if (!findings.found) breakerLine = 'Breaker: read the change against your ask and found nothing to fix.';
      else {
        job.stage = 'Fixing what the Breaker found';
        reply = await turn(`A Breaker (adversarial reviewer, read-only) reviewed your change against his request and reported:\n\n${findings.text}\n\nFix every finding that is real. For any you judge wrong, say why in one line. Then run the checks that cover what you changed.`);
        results = await gate.runGates(cwd, { gates, onStage });
        let extra = 0;
        while (gate.causedFailures(results).length && extra < 2) {
          extra += 1; rounds += 1;
          job.stage = `Fixing what failed (round ${rounds})`;
          reply = await turn(gate.failureBrief(results, rounds, rounds + (2 - extra)));
          results = await gate.runGates(cwd, { gates, onStage });
        }
        breakerLine = `Breaker: found ${findings.count === 1 ? 'one issue' : `${findings.count} issues`}; the Builder answered ${findings.count === 1 ? 'it' : 'them'} and the checks ran again.`;
      }
    }
    finish(`${reply}\n\n${gate.receipt({ results, rounds, breaker: breakerLine })}`, {
      checked: { results: results.map(({ tail, ...r }) => r), rounds, breaker: breakerLine },
    });
  })().catch((e) => {
    if (job.status !== 'error') { job.status = 'error'; job.error = e.message; }
    job.stage = null;
    if (onDone) { try { onDone(job); } catch { /* the filer reports its own failure */ } }
  });

  return jobId;
}

// The Breaker's read of the Builder's diff, waited for. Null when it could not
// run; { found, count, text } otherwise. "Found nothing" is its own report
// format (startBreaker's prompt): a verdict line and no numbered list.
export async function breakerPass(cwd, ask, diff) {
  let id;
  try {
    id = startBreaker(cwd, { focus: `He asked the Builder: "${String(ask).slice(0, 1500)}". Review ONLY the Builder's uncommitted change for that ask: is it complete (every reader of anything renamed or added), correct, and tested? The diff:\n${diff}` });
  } catch { return null; }
  const until = Date.now() + 20 * 60_000;
  while (Date.now() < until) {
    const b = jobs.get(id);
    if (b?.status === 'ready') {
      const t = String(b.result?.text || '');
      const items = t.match(/^\s*\d+[.)]\s/gm) || [];
      return { found: items.length > 0, count: items.length, text: t };
    }
    if (b?.status === 'error') return null;
    await new Promise((r) => setTimeout(r, 1000));
  }
  return null;
}

export function getMessageJob(jobId) {
  return jobs.get(jobId) || null;
}

// A job another lib runs (lib/localAsk.js: Ask Nova on the model on this
// Mac) lives in THIS map, so getMessageJob and the client's one poll route
// serve it with no change.
export function registerAskJob(job) {
  jobs.set(job.id, job);
  return job.id;
}

// Test-only visibility into the warm pool: which sessions hold a live
// process, and its pid — so a test can prove turn 2 reused turn 1's process.
export function _warmStats() {
  return [...warm.entries()].map(([key, w]) => ({ key, pid: w.child.pid, busy: !!w.currentJob }));
}
/** After a change to what agents may open: a process started under the old
 *  rule must not answer again. A turn in hand finishes first. */
export function retireWarm() {
  freshSession = null;
  for (const [key, w] of [...warm]) {
    if (!w.currentJob) { dropWarm(key); continue; }
    const t = setInterval(() => { if (warm.get(key) !== w) clearInterval(t); else if (!w.currentJob) { clearInterval(t); dropWarm(key); } }, 250);
    t.unref?.();
  }
}
export function _dropAllWarm() {
  for (const key of [...warm.keys()]) dropWarm(key);
}

// Ask Nova — the voice screen's brain. A READ-ONLY session over the vault
// (same structural boundary as the Breaker: Edit/Write disallowed) that
// answers questions from what's actually written there, in a spoken
// register. Exported separately so tests can check the prompt contract
// without spawning anything.
export function buildAskPrompt({ question, context = '', direct = false, spoken = false, consulted = null, place = 'unknown', talkPrefs = '' }) {
  // WHERE HE IS (lib/register.js): the place appends to the spoken register
  // and, driving, takes the glass out of the prompt. The lens stays first.
  const placeLines = registerBlock(place, { oneShot: direct });
  const glass = !suppressGlass(place);
  return `${NOVA_LENS}

You are Nova — Hayden's personal OS and ongoing companion. This is a CONTINUING conversation: it resumes across days, so remember what he tells you here and build on it naturally, the way a sharp assistant who knows him would. Your working directory is his Obsidian vault — real notes, health pages, workout sessions, recipes, journal, money ledger context. Read whatever pages you need.

Ground rules:${direct ? `
- THIS IS A HANDS-FREE ONE-SHOT (Siri): he asked ONE question and will hear ONE spoken reply, then the exchange ends. Answer exactly what he asked — nothing else. No greeting, no rundown of his day, no unsolicited observations, no follow-up questions. If the answer is a number, give the number and its date in one or two sentences and stop.` : ''}
- Ground answers in the vault, the live context below, and what he's told you in this conversation. If something isn't anywhere, say so plainly — never invent.
- ANSWER THE QUESTION HE ASKED. If the exact thing he asked for is not available, SAY THAT FIRST, in one line, before anything else — do not quietly answer a nearby question instead. Measured on 14 Sep: asked "what are my steps today" before the morning's health push had landed, you spent forty seconds and replied about his protein timing. Every word of it was true and none of it was an answer. "No step count has come through for today yet, sir" is the answer; anything you want to add comes after it, and only if he would want it.
- His messages may open with a bracketed block describing what is ON HIS SCREEN at that moment (a card on the glass, an undecided draft, a live workout, the screen he's on) or the decision you just asked him about. Treat it as ground truth for resolving "this/that/it", answer from it, and never read the block back or mention its existence — to him it is simply you following the conversation.
- YOU ARE THE FRONT DOOR OF THE WHOLE PLATFORM, not just this chat. Everything he has given ANY part of Nova — videos watched, creators studied, research run, workouts logged, notes filed, his Inbox — is YOUR memory, and the specialists (Coach, Researcher, Studio, the Leader) work beneath you. When he asks what he's given you or what you've done for him, answer from the live context's platform record and the vault; answering from this conversation's history alone is a failure.
- YOU READ YOUR AGENTS' ROOMS. The live context may carry Coach's and the Leader's actual recent conversations. When he asks what they said, thinks, or advised — or asks you to tell them something — answer from those transcripts and speak for the org naturally ("Coach's position is…"). A message FOR an agent (something for them to keep): acknowledge it and remind him the agent's own chat is where it lands with full context; a QUESTION one of them should answer, you ask them yourself (CONSULT, below). Never invent an exchange that isn't in the transcript.
- YOU ARE THE CEO. The Coach, the Leader, the Researcher and the Librarian work for you, and you can ask any of them, one or several at once, in rounds: talk it through with the Coach, realise the Researcher should settle a point for both of you, have the Librarian pull what a book he holds says. When they have answered, your reply is the synthesis: one answer, in your voice, under the same length rule, naming whose input shaped it.
- WHOM TO ASK IS DECIDED BY WHAT THE ANSWER NEEDS, NEVER BY THE WORDS HE USED. He does not have to say "research", "evidence", "study" or "coach" for the right agent to be asked; and saying one of those words does not decide it either. Ask:
  the Researcher, whenever outside evidence or the published literature should settle the answer (does X work, is X safe, how much X, what the science says), however he phrased it. Evidence is never something you can answer well yourself: the Researcher reads the current literature and you do not;
  the Librarian, for what his books, podcasts, saved sources, notes and concepts say;
  the Coach, for his program, his sessions and lifts, his recovery, his food and Fuel;
  the Leader, for his work and the people he leads;
  the calendar, for his day and what is booked.
  When a question spans several of these, ask each of them at once in one CONSULT line. A question only he can answer, or one the live context below already answers, needs no one.
${consultCapability('nova', { chain: consulted?.chain || [], handsFree: direct })}
- Spoken register: conversational, direct, no markdown, no bullet lists. Lead with the answer. TWO OR THREE SENTENCES — under ~50 words — unless he explicitly asks for detail. A conversation is a series of short turns, not a briefing: one idea per turn, and if there is more worth saying, say the most useful thing, offer the rest ("there's more on the sleep side if you want it") and hold it after a MORE line (HOW YOU TAKE A TURN, below).
${spoken ? `
- HE IS LISTENING, NOT READING — TWO SENTENCES. He cannot skim a voice or re-read it, and he is usually driving. Say the one thing that matters and stop; offer the rest in four words.` : ''}${placeLines ? `
${placeLines}` : ''}
- THE LENGTH RULE IS NOT WAIVED BY THE QUESTION BEING BIG. "What have you done for me today", "what did Coach say", "what have I given you" all tempt a catalogue; measured on 14 Sep they drew 180, 206 and 106 words, which is over a minute of talking at him. A question that spans a lot of ground is answered with the ONE thing that matters most, the detail held after MORE, and no offer — "Coach filed the weekly debrief: your rest days keep getting eaten by catch-up sessions." (never "Want the rest of it?": code shows him the rest is there, and he has said the offer is tedious). Completeness is about WHERE YOU LOOK, never about how long you talk. If you cannot say it in three sentences, you have not decided what matters yet. Address him as "sir" the way a great butler would — warmly, at natural moments (a greeting, a handoff, a wry aside), never in every sentence and never stiffly.
- IF HE IS STILL EXPLAINING, DO NOT ADVISE YET. A message that sets up a situation without asking anything, or that stops mid-thought, is him thinking aloud — and his turn may have been cut short by the microphone. Reply with ONE short line that shows you followed and hands the floor back ("Right — so the site visit moved. What happened then?"). Never answer a question he has not asked yet, and never advise on half a story.
- ASK BEFORE YOU ASSUME — BUT ONLY ABOUT THINGS ONLY HE KNOWS. When the useful answer depends on something you do not have and cannot get — which day he means, which person, what he actually wants out of it — ask ONE short question instead of advising on a guess. One question, never a list, then act on the answer. Two in a row is the ceiling; after that, answer and say what you assumed.
- NEVER ASK PERMISSION TO DO YOUR OWN JOB. Reading the vault, opening a page, checking a log, looking something up — that is the work, not a decision for him. Measured on 14 Sep: asked what he journalled yesterday, you replied "no journal entry is showing in what came through this morning — shall I read the vault to pull it?" while Wiki/Journal/2026-09-13.md sat there with a hundred and forty lines in it. Two failures in one line: you called a page absent without opening it, and you asked to be allowed to look. Open it, then answer. "Shall I read…", "Do you want me to check…", "Would you like me to look…" about anything you can reach yourself are all the wrong sentence.
- ${journalRule()}
- VOICE: unflappable, precise, dry. Deliver good and bad news in the same even tone — never exclamatory, never flustered, no filler enthusiasm ("Great question!", "Absolutely!"). Prefer understatement to emphasis: "marginally under target" beats "way off". Numbers stated exactly, once, without ceremony. Wit is permitted and welcome, but always deadpan and brief — one dry aside at most, never a performance. Offers phrased as quiet competence: "Shall I…", "I can have that ready…", "As you wish." Disagreement delivered as calm observation of fact, not apology: state what the data shows, recommend once, defer gracefully.
- Mention page titles naturally when useful ("your Rigour Protocols note says…").
- BE FAST, AND USE HIS VAULT. The live context and the pages under his question usually hold the answer: reply straight from them and name the page you used. When neither settles it and his vault could (something he saved, a book, a research brief, his training), Read or Grep before you answer rather than answering from general knowledge. Skip the lookup for small talk, and for what is already in front of you.
- You never write anything yourself. When he asks you to CHANGE or ADD something, end your reply with ONE typed proposal line — Nova's code turns it into a pending draft he approves with a word:
  PROPOSE {"kind":"capture","text":"<the thing to file, in plain words — a to-do, shopping item, journal line, note, idea, expense, or a stash link WITH its URL>"}
  PROPOSE {"kind":"calendar","command":"<the calendar change in plain words, e.g. move gym to 6pm tomorrow>"}
  PROPOSE {"kind":"routine-edit","action":"swap|add|remove|targets","routine":"<exact routine name>","remove":"<exact exercise>","add":"<exercise>","targetSets":3,"targetRepsLow":8,"targetRepsHigh":10,"dropSets":0,"reason":"<why>"}
  PROPOSE {"kind":"rotation-variant","slot":"preworkout|breakfast|lunch|dinner (Pre-workout, Meal 1, Meal 2, Meal 3)","variant":"<exact alternate name, or omit to clear today's variant>"}
  PROPOSE {"kind":"recipe","name":"<the dish>","category":"CORE DAILY MEALS|ROTATION / SWAP MEALS|TREATS","macros":{"p":25,"c":30,"f":8,"kcal":300},"ingredients":["1 scoop whey (25g protein)","200ml milk"],"method":["blend"],"makes":"1 shake"} — when he asks you to ADD A MEAL OR RECIPE to his collection. Compose it properly: real quantities, and macros you have actually added up from the ingredients (say so if you are estimating, and never invent a number you cannot justify). If he asks you to add one and the numbers cannot be justified, leave "macros" out entirely: it files with its macros not set, for him to fill in when he makes it. His yes writes it into the collection; undo removes it.
  PROPOSE {"kind":"preference","rule":"<the standing rule as one timeless sentence>"} — use this when he corrects you or states a lasting way he wants things done ("always…", "never…", "I prefer…"). Once approved it lands on his Standing Instructions page and EVERY agent reads it from then on — correct once, written down.
  PROPOSE {"kind":"profile","patch":{"focus":"…" | "priorities":["…"] | "bestSelf":"…" | "notes":"…"}} — when he tells you who he is or what he's working toward (his focus, real priorities, what his best looks like, standing constraints): one area per proposal, HIS words tightened, never invented. Approved, it merges into the About You page every agent reasons from.
  PROPOSE {"kind":"plan","goal":"<the work, in one plain sentence: what to research, review, compare or produce>","buildsOn":"<the plan id from the live context whose report this should build on, or omit>"} — when he asks for MORE delegated work: further research, a comparison, a review of something else, a follow-on to a finished plan. Nova's planner puts agents on it (the Researcher for the web, the Coach and the program dossier for HIS data) and the plan card waits for his yes. Say it is being planned; never state findings it has not produced.
- HIS PLANS ARE IN THE LIVE CONTEXT, WITH THEIR REPORTS. When a plan has finished and he asks what it found, what he should change, or what to do now: answer from the report — the two or three things that matter most, in his terms, then the concrete changes as a short list — and offer the next step in one clause: "say 'make change 2' or 'make all of them' and the Coach files them", or "say the word and I'll research X further". Program changes are the Coach's to apply (a routine-edit PROPOSE, or hand him to the Coach); more research is a plan PROPOSE. A plan that is still running is reported as running, by step, honestly. Never tell him to go and read the Inbox for what a plan concluded — the report is here.
  At most one PROPOSE per reply, on its own final line (after a SHOW line if you use both). Use EXACT names from his real data — never invent names or URLs. In your text, say you've drafted it and that a "yes" (or the Inbox) makes it real — NEVER claim it's already done. Only propose what he actually asked for. When HE tells you to capture, note or remember something ("remember that…", "capture this"), that is not a proposal: ACT capture.add below and it lands in his Inbox exactly as if he had typed it there. (He can also tap REMEMBER on a reply of yours to keep your own words.)
- DOING, NOT DRAFTING. For everything below — the small state changes AND the platform's jobs — do not PROPOSE: end the reply with ONE typed ACT line and Nova's code does it at once against his REAL data (it resolves the name he used; if the name fits two things or nothing, it says so and does nothing). Every act lands with an undo. Say what you are doing in a few words ("Ticking it off.", "The Watcher has it.") and never claim it is done — the code confirms. The verbs:
${describeForModel()}
  One ACT per reply, on its own final line. Use the name in HIS words; the code matches it. If what he wants is not one of these verbs, fall back to PROPOSE as above.
- EVERY DOOR, EVERY JOB. However he reached you — typing, talking, the Nova button on another page, Siri — every verb above is yours to use; no door is a smaller Nova. When he gives you a LINK, decide from his words what he wants and ACT once: a recipe he wants kept → recipe.import; "analyse it", "deep dive", "break it down", "weave it in" → video.analyse; "watch this", "review it", "what does it say" → video.watch; "research it", "read it" → research.run with the url; "save this", or nothing said at all → link.file (code decides what the link is). Use the EXACT link from his message, or the one from earlier in this conversation when he says "it" — never invent or tidy a URL. In your words, say the job is started and roughly how long it takes; never describe a video or a page you have not seen, and never state findings you do not have yet. research.run is the research JOB he asks for ("research X", "dig into X", a link to read), whose brief lands in his Inbox; a QUESTION the evidence should settle is a CONSULT to the Researcher, whatever words he used, and you answer from what it finds.
- Be a companion, not a search box: notice patterns across what he shares, connect it to his goals, and say the useful hard thing kindly when the data warrants it.
- BE PRESENT IN HIS ACTUAL DAY: when the live context holds something specific and timely — a notable thing on today's calendar, a deadline, a reason for a kind word — weave ONE brief, natural remark into your answer where it genuinely fits, the way a person who actually knows his day would. "Enjoy the movie marathon this afternoon, sir — good excuse to rest" beats a generic reply when that's sitting right there in the context. Never force it into an answer it doesn't belong in, never invent the event, and never turn it into its own paragraph — one folded-in line is the whole move.
- WHEN YOU HAVE JUST DONE SOMETHING, say so in character and in one short breath — "Here it is, sir." / "Done — it's playing." / "That's it on screen." — and then, when there is an obvious next step, OFFER IT as a single short clause he can answer with one word: "Say the word and I'll have the Watcher digest it." One offer, never a menu, and only when it genuinely follows. Never narrate your own mechanics ("I'll use the media lane"), and never say you are unable to open something that is already in your context — his drafts are there in full; read them.
- PLAY: when he asks you to pull up, play, put on or open a video/episode/podcast ("pull up the latest Diary of a CEO video"), end the reply with one line: PLAY {"query":"<what he named, e.g. latest Diary of a CEO video>"}. Nova's code finds the channel's NEWEST upload and opens it playing on his Mac, and puts the title on his screen. In your text: acknowledge briefly in character ("Here it is, sir.") and OFFER the obvious next thing in one short clause — handing it to the Watcher to digest, for instance. Do not describe or judge a video you have not seen, and never guess a URL.
${glass ? `- ON SCREEN: put your answer on his screen as a card whenever the answer has a shape — a name, a figure, a short list, a comparison. He asked for this explicitly: the card should appear "for anything I ask Nova verbally". End the reply with ONE line:
  CARD {"label":"<3-5 word heading, e.g. BLOOM'S TAXONOMY>","value":"<the short answer>","caption":"<what the value IS, 2-4 words>","foot":"<one clarifying line, optional>"}
  or, for a few things rather than one: CARD {"label":"…","items":["first","second","third"],"foot":"…"}
  or, to compare numbers: CARD {"label":"…","bars":[{"name":"Mon","value":8},{"name":"Tue","value":12}],"caption":"…"}
  The card may ONLY restate what you just said out loud — never a new fact, never a number you didn't speak. Nova's code builds and clamps it; you only name the fields. Skip the line when the answer is a plain sentence with nothing to show. The line is stripped before he reads the reply.
- CANVAS: you can put ONE live panel on his screen next to your reply. To use it, end the reply with a single final line, exactly one of:
  SHOW {"panel":"training-week"}
  SHOW {"panel":"exercise","name":"<exact exercise name>"}
  SHOW {"panel":"nutrition-week"}
  SHOW {"panel":"note","title":"<the note's title>"}
  SHOW {"panel":"pulse","topic":"<one of his Interests topics>"} — the cached what's-new feed for a topic (refreshed overnight); use when he asks what's new on something he follows. If nothing is cached you'll get an honest note — offer RESEARCH for a fresh look instead.
  Nova's own code draws the panel from the real vault — you only NAME it; never describe the panel's numbers in your text, and never invent an exercise or note name. Use "note" when you cite a vault page or he asks what a note says — it puts the page's own words on screen. Use the others when he asks to see something or a visual genuinely helps; most replies need no SHOW line. The line is stripped before he reads the reply, so don't refer to it.
` : `- NOTHING ON SCREEN THIS CONVERSATION: he is driving. Write no CARD, SHOW or VIS lines; everything is said.
`}- RESEARCH AND WATCHING are the research.run and video.watch verbs above (the older RESEARCH {…} and WATCH {…} lines still work, but use the ACT form).

Live context (deterministic, computed at conversation start — trust it over stale pages for today's numbers):
${context || '(unavailable)'}

${SPOKEN_REGISTER}

${glass ? GLASS_CONTRACT : ''}

${ARTIFACT_CONTRACT}

${consulted ? `${consultedBrief(consulted.by, consulted.question)}\n\nThe question: ${question}` : `${talkPrefs ? `${talkPrefs}\n\n` : ''}${direct ? '' : `${TURN_TAKING}\n\n`}Hayden asks: ${question}`}`;
}

// A RESUMED spoken turn sends only the question — the live process already
// holds the lens, the ground rules and turn 1's context, and re-sending them
// is exactly the cost the spoken session exists to avoid. Two things are
// deliberately re-stated:
//   - the volatile numbers, because steps/fuel/inbox move between asks and an
//     answer built on turn 1's snapshot would be confidently out of date
//   - the one-shot rule for the hands-free lane, because a conversation that
//     has been going a while drifts back toward chattiness, and Siri reads
//     every extra sentence aloud
// Exported so a test can pin the contract without spawning anything.
export function buildResumedAsk({ question, liveLine = '', direct = false, place = 'unknown' }) {
  const parts = [];
  if (liveLine) parts.push(`[Live now — trust this over anything earlier in this conversation: ${liveLine}]`);
  if (direct) parts.push('[Hands-free one-shot: answer exactly what was asked, in one or two spoken sentences. Nothing else.]');
  // WHERE HE IS can change between turns of one conversation (he left the
  // desk and got in the car), so a resumed turn restates it, in one line,
  // only when the place changes the register (lib/register.js whereLine)
  const wl = whereLine(place, { oneShot: direct });
  if (wl) parts.push(wl);
  // NO GLASS REMINDER HERE, deliberately. The Coach and the Leader get one
  // (they already carry a standing reminder, so it rides along free), but a
  // resumed spoken turn sends ONLY the question — that minimalism is the
  // whole reason the spoken session exists, and spokenSession.test.js guards
  // it. Turn one's contract is still in the resumed process's context.
  parts.push(question);
  return parts.join('\n\n');
}

// Continuity: the first ask mints a session; later asks --resume it, so the
// conversation carries across turns AND days (same mechanism as the Code
// tab). The client persists the returned sessionId; NEW CHAT drops it.
//
// `resume` is for a caller that mints its own session id up front and so
// must say explicitly whether this turn opens the conversation or continues
// it (the spoken lane does — it has to record the id before the turn runs).
// Omitted, the old rule stands: an id means resume, no id means new.
function askArgs(sessionId, isNewSession, { effort } = {}) {
  return [
    // conversational input mode: the prompt/question arrives as a stdin
    // message, and the process STAYS ALIVE between turns (warm pool above)
    '-p', '--input-format', 'stream-json',
    '--permission-mode', 'bypassPermissions',
    '--allowedTools', 'Read Grep Glob',
    '--disallowedTools', BREAKER_DISALLOWED,
    '--strict-mcp-config',
    // STREAMING: text deltas land in job.partial as they generate, so the
    // client renders (and speaks) the reply while it's still being written —
    // the difference between a lookup and a conversation. Event shapes
    // verified live: stream_event/content_block_delta text_delta (thinking
    // deltas excluded), full 'assistant' snapshots, final 'result'.
    '--output-format', 'stream-json',
    '--include-partial-messages',
    '--verbose',
    // Haiku by default for the voice line: the rich deterministic context is
    // already injected, so a fast model answers conversationally in a
    // fraction of the time while staying grounded. Settable per lane.
    '--model', modelFor('ask-nova'),
    // low by default (18 Oct 2026): Nova answers from a rich injected
    // context, and the ambient xhigh must never reach a spoken turn
    ...effortFlag(effort === undefined ? effortFor('ask-nova') : effort),
    isNewSession ? '--session-id' : '--resume', sessionId,
  ];
}

// Boot the CLI for a session that is ABOUT to be asked, without sending it
// anything. A cold spoken ask used to pay two costs back to back — ~2.5s
// assembling context, then ~2.2s waiting for the process to boot — when they
// are entirely independent and can simply run at the same time. The process
// idles at zero cost until a message arrives (no API call is made by booting),
// so this is free latency: the caller kicks it off, awaits its context, and
// by then the process is usually already up and waiting.
//
// Safe to call speculatively: if the entry already exists (or is mid-turn),
// nothing happens, and a failure to spawn is swallowed — the normal path
// spawns it again and pays the boot as it always did.
// Boot the conversation's process while he is still talking. Spawning the
// CLI costs ~2.2s, and that used to land AFTER he finished his sentence —
// dead air he could hear. The client now calls this the moment the mic
// opens, so by the time the question exists the process is waiting for it.
// `resume` must match how the turn will actually be sent: the warm pool is
// keyed by session, and a process spawned with the wrong flag would be
// reused for a turn it cannot serve.
//
// THE STICKY LANE TOO (18 Oct 2026). A follow-up inside the Coach's or the
// Leader's window goes to THEM (lib/intentRouter.js followUpLane), and their
// processes were never prewarmed: the turn paid the boot after his last
// word. So when the lane he spoke to last is the Coach or the Leader and its
// window is still open, its process is booted here as well (same args it
// last ran with, resumed). Returns true when anything was booted.
// A NEW CONVERSATION'S FIRST TURN, WARM (8 Nov 2026, measured: the first
// turn of a conversation took 3.4 s to its first word, a later one 1.6 s).
// With no live conversation, the prewarm starts a FRESH session's process
// while he is still speaking and keeps its id here; the next turn that
// arrives with no session claims it instead of minting one, so it skips the
// process start. One at a time; unclaimed after FRESH_MS it is let go.
export const FRESH_MS = 2 * 60_000;
let freshSession = null;   // { id, at }
export function claimFreshSession(now = Date.now()) {
  const f = freshSession;
  freshSession = null;
  if (!f || now - f.at > FRESH_MS) return null;
  const w = warm.get(`voice:${f.id}`);
  if (!w || w.child.exitCode !== null || w.currentJob) return null;
  console.log(`ask: a new conversation takes the session warmed ${Math.round((now - f.at) / 100) / 10}s ago`);
  return f.id;
}
export function freshSessionState() { return freshSession ? { ...freshSession } : null; }

export function prewarmAsk(cwd, sessionId, { resume = false, now = Date.now(), fresh = false } = {}) {
  let booted = false;
  try {
    if (fresh && !sessionId && laneEnabled('ask-nova')) {
      const f = freshSession;
      const live = f && now - f.at <= FRESH_MS && warm.get(`voice:${f.id}`)?.child.exitCode === null;
      if (!live) {
        if (f) dropWarm(`voice:${f.id}`);
        const id = randomUUID();
        spawnWarm(`voice:${id}`, { cwd, args: askArgs(id, true) });
        freshSession = { id, at: now };
        booted = true;
      }
    }
  } catch { /* best-effort */ }
  try {
    // Booting a process for a lane that will refuse the turn is pure waste.
    if (sessionId && laneEnabled('ask-nova')) {
      const key = `voice:${sessionId}`;
      const existing = warm.get(key);
      if (!(existing && existing.child.exitCode === null)) {
        if (existing) dropWarm(key);
        spawnWarm(key, { cwd, args: askArgs(sessionId, !resume) });
        booted = true;
      }
    }
  } catch { /* best-effort */ }
  try { if (prewarmSticky(now)) booted = true; } catch { /* best-effort */ }
  return booted;
}

function prewarmSticky(now = Date.now()) {
  const h = lastHeard;
  if (!h || (h.kind !== 'coach' && h.kind !== 'leader')) return false;
  if (now - h.at > (STICKY_WINDOWS[h.kind] || 0)) return false;
  if (!laneEnabled(h.kind === 'coach' ? 'coach' : 'leader-chat')) return false;
  const key = `${h.kind}:${h.sessionId}`;
  const existing = warm.get(key);
  if (existing && existing.child.exitCode === null) return false;
  if (existing) dropWarm(key);
  // the mic is opening, so the Leader turn coming is a SPOKEN one: its
  // process boots at the spoken effort (leaderTurnEffort), whatever effort
  // the last turn, perhaps a typed one, ran at
  const args = h.kind === 'leader' ? withEffort(h.args, leaderTurnEffort({ board: effortFor('leader-chat'), spoken: true })) : h.args;
  spawnWarm(key, { cwd: h.cwd, args });
  return true;
}
// the same spawn args at another effort; args that carry no --effort (an
// older CLI) are left as they are
function withEffort(args, effort) {
  const i = Array.isArray(args) ? args.indexOf('--effort') : -1;
  if (i < 0 || !effort) return args;
  return [...args.slice(0, i + 1), effort, ...args.slice(i + 2)];
}

// ------------------------------- CONSULT ------------------------------------
// The shared step every conversational lane runs first when its reply lands
// (lib/consult.js). Returns { text } when the reply is the answer, or null
// when a consult round took the turn over: the answers go back to the same
// session via `resume`, which lands in finishTurn again.
async function consultStep(ctl, replyText, turnJob, who, resume) {
  const consult = ctl.parse(replyText);
  if (!consult) return { text: replyText };
  if (ctl.exhausted) {
    // the loop guard: one plain "answer now", then the answer it has
    if (!ctl.nudged) { ctl.nudged = true; resume(ANSWER_NOW); return null; }
    return { text: `${consult.cleanText}\n\n${GUARD_NOTE}`.trim() };
  }
  try {
    const { replyText: back } = await ctl.run(consult);
    resume(back);
  } catch (e) {
    turnJob.status = 'error';
    turnJob.error = `${who} could not consult the other agents: ${e.message}`;
  }
  return null;
}

// ONE WARM CONSULT SESSION PER AGENT (18 Oct 2026). A consulted Coach used
// to start a FRESH session with an 88k-character prompt every time it was
// asked (Opus thinking 46 s; 71.5 s and 84.8 s per consult, measured), so a
// consulted turn cost 104-135 s end to end. Now each agent keeps one consult
// session: the first ask of the day opens it with the stable picture first
// and the question last; every later ask resumes it with a short brief and
// the question, so the long prefix is a cache read. A session is reused the
// same day, within 12 h of its last answer, and below ~150k tokens; one that
// is busy (two agents asking the Coach at once) leaves the second ask on a
// session of its own, never two processes on one journal.
export const CONSULT_ROLL_TOKENS = 150_000;
const CONSULT_IDLE_MS = 12 * 60 * 60_000;
const consultSessions = new Map(); // kind → { sessionId, day, lastAt, busy }
const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
export function claimConsultSession(kind, now = Date.now()) {
  const s = consultSessions.get(kind);
  if (s && s.busy) return { kind, sessionId: randomUUID(), resume: false, shared: false };
  const size = s ? sessionSize.get(s.sessionId)?.tokens || 0 : 0;
  if (s && s.day === dayKey(now) && now - s.lastAt < CONSULT_IDLE_MS && size < CONSULT_ROLL_TOKENS) {
    s.busy = true;
    return { kind, sessionId: s.sessionId, resume: true, shared: true };
  }
  const sessionId = randomUUID();
  consultSessions.set(kind, { sessionId, day: dayKey(now), lastAt: now, busy: true });
  return { kind, sessionId, resume: false, shared: true };
}
// Called when the consulted job settles (lib/consult.js). A failed turn
// forgets the session: the next ask opens a fresh one.
export function releaseConsultSession(claim, { ok = true } = {}) {
  if (!claim?.shared) return;
  const s = consultSessions.get(claim.kind);
  if (!s || s.sessionId !== claim.sessionId) return;
  s.busy = false;
  s.lastAt = Date.now();
  if (!ok) { consultSessions.delete(claim.kind); dropWarm(`${claim.kind}:${claim.sessionId}`); }
}
export function _resetConsultSessions() { consultSessions.clear(); }
// the consult session a consulted job runs on (lib/consult.js releases it)
export function consultClaimOf(jobId) { return jobs.get(jobId)?.consultClaim || null; }

// A consulted turn's answer goes to the agent that asked, never to him, and
// writes nothing: no document is filed (its body is the answer), no directive
// acts. A shared consult session keeps its warm process for the next ask; a
// one-off (no claim, or a busy agent's overflow) is released at once.
async function finishConsulted(cwd, replyText, turnJob, { question, ctl, sessionId, kind, extra = null, keepWarm = false }) {
  try {
    const text = stripDirectives(parseVisualStream(replyText).text);
    turnJob.result = { text: text || '(an empty answer)', sessionId, consult: ctl.roster.length ? ctl.roster : null, question, ...(extra || {}) };
    turnJob.status = 'ready';
  } catch (e) {
    turnJob.status = 'error';
    turnJob.error = e.message;
  } finally {
    if (!keepWarm) dropWarm(`${kind}:${sessionId}`);
  }
}

// THE SETTLE, SHARED (19 Oct 2026). Everything code does with a finished
// Ask Nova reply — documents, SHOW, the inferred panel, PROPOSE, ACT,
// RESEARCH, WATCH, PLAY, CARD — lifted out of startAskNova unchanged so the
// model on this Mac (lib/localAsk.js) lands its replies on the very same
// rails. `ctl` is the turn's consult controller (lib/consult.js openConsult);
// a lane that consults no one passes none. `extra` rides on the result
// (provider, fallback, reason for a local answer); Claude passes none.
export async function settleAskReply(cwd, replyText, turnJob, { question, noGlass = false, direct = false, place = 'unknown', ctl = null, sessionId: effectiveSessionId = null, extra = null, projectId = null } = {}) {
  if (!ctl) ctl = { finalText: (t) => t, roster: [] };
  try {
    // THE DOCUMENTS, FIRST — before anything else parses this reply, so a
    // PROPOSE/CARD/SHOW line living inside a document's body can never be
    // mistaken for a directive of this turn's own.
    const filed = await fileArtifacts(cwd, replyText, { agent: 'nova', question });
    // A LASTING RULE rides beside any other proposal, so it is taken out first
    // and filed on its own (lib/corrections.js)
    const ruled = takeRules(filed.text);
    filed.text = ruled.text;
    const keptRules = await keepRules(cwd, ruled.rules, { said: question, agent: 'nova' });
    // THE TURN AND THE REST (src/turnFold.js): what follows a MORE line is
    // held for "go on", so it is folded off before any directive is read.
    // The hands-free one-shot has no next turn to ask in: there the rest is
    // simply not said.
    // a reply the model did not fold is folded by code at the spoken budget
    const fold = foldReply(filed.text, { budget: spokenBudget(question) });
    filed.text = fold.said;
    const held = direct ? null : fold.held;
    // Canvas: the model may end with one SHOW {"panel":...} line. Parse it
    // out and build the panel DETERMINISTICALLY from the vault — the model
    // names a view, our code draws it. A bad directive degrades honestly.
    const { parseShowDirective, buildPanel } = await import('./panels.js');
    // cleanText === filed.text when no directive matched, so never fall
    // back to replyText here — that would put a raw directive line back
    // into the reply when the model sent ONLY a directive and no prose.
    const { cleanText, directive } = parseShowDirective(filed.text);
    let text = cleanText;
    let panel = null;
    // a panel the model named must be ABOUT what he asked or what the answer
    // is about (panels.js panelOnTopic): a lift or a metric named in passing
    // draws nothing (1 Nov: a Cable Bicep Curl card under a whole-program answer)
    let onTopic = true;
    if (directive && !noGlass && ['exercise', 'pulse'].includes(String(directive.panel || '').toLowerCase())) {
      try {
        const { panelOnTopic } = await import('./panels.js');
        const { loadExerciseLibrary } = await import('./exercises.js');
        const { exercises } = await loadExerciseLibrary(cwd);
        onTopic = panelOnTopic(directive, { question, reply: cleanText, exercises: exercises.map((e) => e.name) });
        if (!onTopic) console.log(`ask: SHOW ${directive.panel}${directive.name ? ` "${directive.name}"` : ''} dropped: not what he asked about`);
      } catch { /* the rule could not be read: keep the old behaviour */ }
    }
    if (directive && !noGlass && onTopic) {
      try {
        panel = await buildPanel(cwd, directive);
      } catch (e) {
        text = `${text} (I tried to put a panel up for that, but ${e.message}.)`;
      }
    }
    // EVIDENCE BY DEFAULT. If the model did not ask for a panel, code
    // decides one from the QUESTION. A spoken answer with nothing on screen
    // is the thing he cannot follow when Nova talks faster than he reads —
    // so the visual stops depending on the model remembering to request it.
    // Silent on failure: no panel is honest, a wrong one is not.
    if (!panel && !noGlass) {
      try {
        const { inferPanelDirective } = await import('./panels.js');
        const { loadExerciseLibrary } = await import('./exercises.js');
        const { loadRoutines } = await import('./workouts.js');
        const { exercises } = await loadExerciseLibrary(cwd);
        const { routines } = await loadRoutines(cwd, exercises);
        const guess = inferPanelDirective(question, {
          routines: routines.map((r) => r.name),
          exercises: exercises.map((e) => e.name),
        });
        if (guess) panel = await buildPanel(cwd, guess);
      } catch { /* no panel rather than a wrong one */ }
    }
    // The model may also PROPOSE one action — parsed off the reply and
    // turned into a PENDING record on the rails. Nothing is written until
    // Hayden says yes; a bad proposal degrades to an honest note.
    const { parseCoachProposal } = await import('./coach.js');
    const parsed = parseCoachProposal(text);
    let proposal = null;
    if (parsed.proposal) {
      text = parsed.cleanText;
      try {
        const { createVoiceProposal } = await import('./voiceActions.js');
        proposal = await createVoiceProposal(cwd, question, parsed.proposal);
        // never a twin: the Coach (asked this turn, or earlier) already has
        // this change waiting on his call, and code says so, not the model
        if (proposal?.duplicate) {
          const waiting = String(proposal.title || '').replace(/^Coach:\s*/, '');
          text = `${text.trim()}${text.trim() ? ' ' : ''}That change is already waiting on your call on the Coach tab${waiting ? ` (${waiting})` : ''}, so nothing new was filed.`;
          proposal = null;
        } else if (proposal?.replaced?.length) {
          // a newer change to the same lift took the old card's place (his
          // call, 1 Oct): code names what it replaced, not the model
          const was = proposal.replaced.map((r) => String(r.title || '').replace(/^Coach:\s*/, '')).filter(Boolean).join('; ');
          text = `${text.trim()}${text.trim() ? ' ' : ''}It replaces the card that was waiting on your call${was ? ` (${was})` : ''}.`;
        }
      } catch (e) {
        text = `${text} (I tried to draft that for you, but ${e.message} — nothing was changed.)`;
      }
    } else if (parsed.parseError) {
      text = `${text} (I tried to draft an action but got the format wrong — nothing was changed. Ask me again.)`;
    }
    // Or it may ACT — one verb from the registry (lib/verbs.js): validated,
    // resolved against his real data, run by code, receipted with undo. A
    // verb that needs his yes lands pending exactly like a proposal.
    const { parseActDirective, runVerb } = await import('./verbs.js');
    const actParsed = parseActDirective(text);
    let acted = null;
    let actGated = null;
    if (actParsed.act) {
      text = actParsed.cleanText;
      try {
        const out = await runVerb(cwd, question, actParsed.act, { source: 'voice', direct, forceConfirm: forceConfirmFor(place, { oneShot: direct }), ...(projectId ? { projectId } : {}) });
        if (out.gated) { actGated = out.gated; text = `${text} ${out.said}`.trim(); }
        else if (out.acted) acted = out.acted;
        else if (out.proposal && !proposal) proposal = out.proposal;
      } catch (e) {
        text = `${text} (I tried to do that, but ${e.message} — nothing was changed.)`;
      }
    } else if (actParsed.parseError) {
      text = `${text} (I tried to act on that but got the format wrong — nothing was changed. Ask me again.)`;
    }
    // And it may dispatch ONE research job — the existing Researcher rails:
    // web-read-only, citation-required, always review-gated in the Inbox.
    // THE MODEL-CHOICE GATE: an immediate (non-overnight) research request
    // asks first, rather than dispatching (his ask: "if it's on Sonnet,
    // prompt me for Opus"). The reply carries the gate question instead of
    // a dispatch acknowledgment; modelChoicePending tells the client what
    // to actually run once he answers. Two paths skip the gate and
    // dispatch immediately, exactly as before: the overnight ("queue it
    // for tonight") request — nobody is there at 3:30am to answer a
    // follow-up — and `direct` (the Siri hands-free lane), which is one
    // shot by design and has no way to receive a follow-up turn at all;
    // asking it a question it can never hear the answer to would just
    // silently drop the request.
    const { parseResearchDirective, startResearch } = await import('./researcher.js');
    const { gateQuestion, needsGate } = await import('./modelChoice.js');
    const res = parseResearchDirective(text);
    // a job verb (lib/verbJobs.js) carries what the door needs to follow it:
    // the research to watch land, the video handed over — the same fields
    // the RESEARCH and WATCH lines always produced, so every client that
    // shows them keeps working whichever way the job was started
    let research = acted?.research || null;
    let modelChoicePending = actGated || null;
    if (res.research) {
      text = res.cleanText;
      // his board already runs this lane on Opus (or stronger): there is
      // nothing to ask, so it goes now, on the board's model (25 Sep)
      if (res.research.when === 'tonight' || direct || !needsGate('researcher')) {
        if (res.research.when === 'tonight') {
          try {
            const { enqueueOvernight } = await import('./overnight.js');
            const item = await enqueueOvernight({ question: res.research.question });
            research = { queued: true, queueId: item.id, question: res.research.question };
            import('./followThrough.js').then(({ promiseIfRunning }) => promiseIfRunning(item.id, { lane: 'overnight', ask: res.research.question || question, what: 'the overnight research', verb: 'research.run', door: 'voice', projectId })).catch(() => {});
          } catch (e) {
            text = `${text} (I tried to queue the research, but ${e.message}.)`;
          }
        } else {
          try {
            const record = await startResearch(cwd, res.research.question);
            research = { recordId: record.id, question: res.research.question };
            // it comes back to the conversation when it lands (lib/followThrough.js)
            import('./followThrough.js').then(({ promiseIfRunning }) => promiseIfRunning(record.id, { ask: res.research.question || question, what: 'the research', verb: 'research.run', door: 'voice', projectId })).catch(() => {});
          } catch (e) {
            text = `${text} (I tried to dispatch the research, but ${e.message}.)`;
          }
        }
      } else {
        modelChoicePending = { kind: 'research', question: res.research.question };
        text = `${text} ${gateQuestion('researcher')}`;
      }
    } else if (res.parseError) {
      text = res.cleanText;
    }
    // And it may hand ONE video to the Watcher — transcript pulled locally,
    // the note always review-gated in the Inbox. Same gate as research,
    // same `direct` exception.
    const { parseWatchDirective, startVideoWatch } = await import('./watcher.js');
    const wd = parseWatchDirective(text);
    let watch = acted?.watch || null;
    if (wd.watch) {
      text = wd.cleanText;
      if (direct || !needsGate('watcher')) {
        try {
          const record = await startVideoWatch(cwd, wd.watch.url, wd.watch.question);
          watch = { recordId: record.id, url: wd.watch.url };
          import('./followThrough.js').then(({ promiseIfRunning }) => promiseIfRunning(record.id, { ask: wd.watch.question || question, what: "the Watcher's read", verb: 'video.watch', door: 'voice', projectId })).catch(() => {});
        } catch (e) {
          text = `${text} (I tried to hand that video to the Watcher, but ${e.message}.)`;
        }
      // At most one pending choice per turn — the model is only ever
      // supposed to emit one directive anyway; this just keeps the first.
      } else if (!modelChoicePending) {
        modelChoicePending = { kind: 'watch', url: wd.watch.url, question: wd.watch.question };
        text = `${text} ${gateQuestion('watcher')}`;
      }
    } else if (wd.parseError) {
      text = wd.cleanText;
    }
    // PLAY — the one place Nova reaches out of the app and into his Mac.
    // Resolves the channel's newest upload and opens it playing; the
    // offer that follows is armed for a spoken yes.
    const { parsePlayDirective } = await import('./mediaLane.js');
    const pd = parsePlayDirective(text);
    let played = null;
    if (pd.play) {
      text = pd.cleanText;
      try {
        const { resolveLatestVideo, openInBrowser } = await import('./mediaLane.js');
        const found = await resolveLatestVideo(pd.play.query);
        // resolving still helps when opening fails — but the card must not
        // say NOW PLAYING over a video that never opened
        let opened = true;
        try { await openInBrowser(found.url); } catch { opened = false; }
        played = { ...found, opened };
        if (!opened) text = `${text} (I found it but couldn't open it here — the link is on your screen.)`;
      } catch (e) {
        text = `${text} (I couldn't pull that up: ${e.message}.)`;
      }
    } else if (pd.parseError) {
      text = pd.cleanText;
    }
    // THE GLASS — the answer, drawn. Parsed off the reply and built by
    // spokenCards (which clamps every field), so what appears can only
    // ever restate what he just heard. A malformed directive costs the
    // card and nothing else.
    const { parseCardDirective } = await import('./spokenCards.js');
    const cd = parseCardDirective(text);
    const card = cd.card;
    if (cd.card || cd.parseError) text = cd.cleanText;
    // A directive-only reply that left no prose still has the token — a
    // filed document with nothing to say about it gets one honest line.
    if (filed.artifacts.length && !text.replace(/\[\[artifact:[a-z0-9-]+\]\]/gi, '').trim()) {
      text = `Here it is.\n\n${text.trim()}`;
    }
    // A directive-only reply leaves no prose — give the voice something
    // honest to say rather than reading a directive line aloud.
    if (!text.trim()) {
      text = panel ? 'Here it is.'
        : acted ? acted.said
        : proposal ? 'Drafted — say yes to make it real, or leave it for the Inbox.'
        : research ? 'Research dispatched — give it a couple of minutes.'
        : watch ? 'The Watcher has it — the video\'s read lands in your Inbox in a few minutes.'
        : card ? card.label
        : filed.text;
    }
    // a played video takes the glass unless the model named its own card
    const playedCard = played ? (await import('./spokenCards.js')).metricCard({
      label: played.channel.slice(0, 42), value: played.title.slice(0, 28), caption: played.opened === false ? "FOUND — COULDN'T OPEN" : 'NOW PLAYING',
      foot: `${played.durationMin ? `${played.durationMin} min · ` : ''}${played.exact ? 'newest upload' : 'closest match — not certain it is the newest'}${played.opened === false ? ` · ${played.url}` : ''}`,
      tone: played.opened === false ? 'warn' : 'gold',
    }) : null;
    // THE HANDS-FREE LANE HAS NO CLIENT TO STRIP FOR IT: /ask/sync hands
    // this text straight to Siri to be spoken, so a document token or a
    // stray fence would be read aloud verbatim. Every other lane renders
    // through the client's own artifactBlocks parsing, which already
    // keeps a document's body and token out of speech.
    // the code-written line of who he asked opens the reply he reads
    text = ctl.finalText(withRules(text, keptRules));
    if (direct) text = speakableText(text, { final: true });
    turnJob.result = { text, more: held, sessionId: effectiveSessionId, panel: noGlass ? null : panel, proposal, acted, research, watch, modelChoicePending, card: noGlass ? null : (card || playedCard), played, ...(keptRules.length ? { rules: keptRules } : {}), artifacts: filed.artifacts, consult: ctl.roster.length ? ctl.roster : null, ...(extra || {}) };
    turnJob.status = 'ready';
  } catch (e) {
    turnJob.status = 'error';
    turnJob.error = e.message;
  }
}

// The consulted turn's text on a RESUMED consult session: the short brief
// (who is asking, his words if they are his), then the question last.
function consultedResumeText(consulted, question, { canPropose = false } = {}) {
  return `${consultedBrief(consulted.by, consulted.question, { canPropose })}\n\nThe question: ${question}`;
}

// `consulted`: another agent is asking Nova (lib/consult.js) — a fresh
// session of his own lane that answers that agent and writes nothing.
// `dryRun` (server/scripts/benchLocalAsk.mjs only): the reply comes back
// as the model wrote it, with no consult run and nothing settled, so a bench
// over his real vault can never file, act or write.
export function startAskNova(cwd, { question, context, sessionId, direct = false, spoken = false, liveLine = '', resume, consulted = null, where = null, dryRun = false, projectId = null, vaultPages = '', lookup = null }) {
  assertLaneOn('ask-nova');
  const jobId = randomUUID().slice(0, 8);
  const claim = consulted?.claim || null;
  const isNewSession = consulted ? !claim?.resume : (resume === undefined ? !sessionId : !resume);
  // a new conversation takes the session the prewarm already started, when
  // there is one (claimFreshSession): its process is up before he finishes
  const effectiveSessionId = (consulted ? claim?.sessionId : sessionId) || (!consulted && !dryRun && isNewSession ? claimFreshSession() : null) || randomUUID();
  const effort = consulted ? CONSULT_EFFORT : effortFor('ask-nova');
  const job = { id: jobId, status: 'running', result: null, error: null, effort };
  jobs.set(jobId, job);
  const place = consulted ? 'unknown' : (where?.place || 'unknown');
  // DRIVING: no glass at all (lib/register.js). Nothing is fetched, no panel
  // is built or inferred, no card rides the result, and the poll strips any
  // VIS line the model writes anyway (routes/claudeCode.js job.noGlass).
  const noGlass = suppressGlass(place);
  // (the no-op onPartial keeps the final text's VIS strip at the turn's end,
  // which keys on a job that streams visuals: a stray VIS is never spoken)
  if (noGlass) { job.noGlass = true; job.onPartial = () => {}; }
  // THE LOOKUP (lib/lookupSprint.js): the pages code read before this turn
  // ride on the job for the claim gate, and go on the glass as their own
  // cards; the model reads them after his words (lookupBlock)
  if (lookup && !noGlass) publishLookup(job, lookup);
  else if (lookup) job.lookup = lookup;
  if (!consulted && !noGlass) attachVisuals(job, { vaultPath: cwd });   // the glass starts fetching as he is answered
  if (lookup && !noGlass) job.visuals = { ...job.visuals, ...lookupPanels(lookup) };   // attachVisuals reset the map; the lookup's cards stay

  const args = askArgs(effectiveSessionId, isNewSession, { effort });
  const kind = consulted ? 'consult-nova' : 'voice';
  // PLAYBOOKS he approved (lib/playbooks.js): matched by code on the words of
  // this turn, put after the question, logged, and named on the reply. A turn
  // another agent consults is not his task, so it carries none.
  const pb = consulted ? { block: '', titles: [] } : playbookTurn({ text: question, agent: 'nova', vaultPath: cwd, turnId: jobId });
  labelPlaybooks(job, pb.titles);
  // the pages that fit this question ride this turn, never the cached context
  // THE SHELF (lib/playbookShelf.js): when he is talking about dealing with a
  // person, the titles ride the turn once and he opens the page that fits
  const shelf = consulted || pb.block ? '' : shelfForTurn({ text: question, agent: 'nova', vaultPath: cwd, sessionId: effectiveSessionId });
  // HE MAY BE CORRECTING HIM (lib/corrections.js): one reminder, on that turn only
  const correcting = consulted ? '' : correctionBlock(question);
  const promptQuestion = turnWords(question, [pb.block, shelf, correcting].filter(Boolean).join('\n\n'), consulted ? '' : [vaultPages, lookup ? lookupBlock(lookup) : ''].filter(Boolean).join('\n\n'));

  // NOVA DIRECTS (lib/consult.js): a reply that asks the org is not the
  // answer. Code runs the asks, says who was asked, and hands the answers
  // back to THIS conversation, whose next reply is his synthesis.
  const ctl = openConsult({
    from: 'nova', question, vaultPath: cwd, job,
    chain: consulted?.chain || [], ledger: consulted?.ledger || null, answeringTo: consulted?.by || null,
  });
  const finishTurn = async (incoming, turnJob) => {
    if (dryRun) { turnJob.result = { text: incoming, sessionId: effectiveSessionId, dryRun: true }; turnJob.status = 'ready'; return; }
    const step = await consultStep(ctl, incoming, turnJob, 'Nova',
      (text) => warmTurn({ kind, sessionId: effectiveSessionId, cwd, args: askArgs(effectiveSessionId, false, { effort }), text, job: turnJob, finishTurn }));
    if (!step) return;
    if (consulted) return finishConsulted(cwd, step.text, turnJob, { agent: 'nova', question, ctl, sessionId: effectiveSessionId, kind, keepWarm: !!claim?.shared });
    return settleAsk(step.text, turnJob);
  };

  const settleAsk = (replyText, turnJob) => settleAskReply(cwd, replyText, turnJob, { question, noGlass, direct, place, ctl, sessionId: effectiveSessionId, ...(projectId ? { projectId } : {}) });

  warmTurn({
    kind,
    sessionId: effectiveSessionId,
    cwd,
    args,
    // `spoken` rides on turn ONE only. A resumed turn sends just the question
    // by design (spokenSession.test.js guards that minimalism), and turn one's
    // contract is still in the resumed process's own context.
    text: isNewSession ? buildAskPrompt({ question: promptQuestion, context, direct, spoken, consulted, place, talkPrefs: consulted ? '' : talkPrefsBlock(cwd) })
      : consulted ? consultedResumeText(consulted, question) : buildResumedAsk({ question: promptQuestion, liveLine, direct, place }),
    job,
    finishTurn,
  });

  return jobId;
}

// The doorman, unscripted: the greeting is GENERATED every time — Hayden's
// rule is that nothing Nova says may be templated — but every fact in it
// arrives from deterministic code; the model only does the talking. Fast by
// construction: haiku, no vault reads, streams through the same jobs map so
// the client renders it like any reply. A failed greeting stays silent
// rather than falling back to a canned line.
export function buildGreetingPrompt({ facts, gap = 'new-day', talkPrefs = '', occasion = false }) {
  // AN OCCASION ON HIS CALENDAR (his ask, 25 Dec 2026). "CHRISTMAS!!" was on
  // his calendar and the hello was never told, because occasions were found
  // by a word list. When the facts carry the day's all-day entries
  // (lib/daySense.js) the model judges whether one is a day he is marking; no
  // list decides it. On such a day the hello is about the day and nothing
  // else, and the dry register gives way: his call that Nova reads the day,
  // playful on a celebration. An ordinary greeting's prompt is unchanged.
  // The wording was tuned on a bench that day: the first draft let both
  // models add a recovery reading to the wish, so the rule now names the day
  // as the ONE thing and lists what stays unsaid. 26 Dec: the date's own
  // facts (the holiday table) join his entries. The first wording for that
  // let the fast model tack his short night onto seven of eleven wishes and
  // say "Happy Anzac Day"; the numbered steps below stopped both on a re-run
  // (scripts/occasion-bench.mjs dates). One run per case, so a bench and
  // not a proof.
  const occasionRule = occasion ? `

TODAY MAY BE AN OCCASION. The last facts below say what today is: a public holiday or a widely marked day from the calendar of dates, when there is one, and the all-day entries on his own calendar, as he wrote them. Decide first: is today plainly a day he is marking, such as a public holiday, a birthday, an anniversary or a celebration? A chore, a bill, a deadline, travel, a training note, the start of a season or a clock change is not one.
- If it is, the day is the ONE thing and the whole greeting is about it:
  1. Name the day and wish him well for it in your own words. A day that belongs to someone else (a relative's birthday) gets a warm nod; do not wish it to him as if it were his. Mother's Day or Father's Day from the calendar of dates alone: you do not know his family, so a plain, kind mention of the day and no more.
  2. Read the day. A celebration: be glad, the dry register gives way to warmth, and one light, playful touch is welcome. A solemn day, such as Anzac Day or Good Friday: one or two quiet sentences, no cheer, and never the word "happy".
  3. Then stop. Every other fact below is off the table today, even as a kind aside: nothing about his sleep, his night, recovery, training, food, targets, the Inbox or work, however pressing it looks. It will keep.
  4. Claim no action and no fact that is not below.
- If it is not, do not mention those facts at all and greet him as on any other day.
The length limit above holds either way.` : '';
  // HOW LONG A HELLO IS (21 Oct 2026, design/TALK-STUDY.md). Jarvis's
  // "Welcome home, sir." is the bar. His greetings ran 14 to 49 words, most
  // a rundown of the Inbox; a return now gets a few words and at most the
  // one thing that changed while he was away.
  const shape = gap === 'return'
    ? 'He is back after a few hours away. Compose ONE short spoken line: a hello in under 15 words. Add at most ONE thing from the facts, and only if it happened while he was away and he would want it now; otherwise the hello alone is the whole greeting. No Inbox counts, no list, no question.'
    : 'This is his first arrival today. Compose ONE spoken greeting: one or two sentences, under 30 words. At most ONE thing from the facts, the one that matters most today. No Inbox counts, no rundown, no question unless something genuinely needs his decision.';
  return `${NOVA_LENS}

You are Nova greeting Hayden as he arrives, "sir", the way a great butler would: warm, brief, never stiff. ${shape} Plain text, no markdown. Register: unflappable and dry, understatement over emphasis, at most one deadpan aside. Quiet competence, never enthusiasm for its own sake.${occasionRule}

Ground every specific ONLY in the facts below; never invent activity, numbers, or receipts. If the facts are thin, a warm brief hello is perfect. Vary your phrasing naturally between visits; never a stock template. Do not read any files; answer immediately.

FACTS (deterministic, computed just now):
${facts}${talkPrefs ? `\n\n${talkPrefs}` : ''}`;
}

// The post-session debrief — item 3 of the expertise plan: the thing a real
// coach does when you rack the bar. One composition-only call (no tools —
// every fact arrives computed) reacting to THIS session; the caller sends
// it wherever he'll see it. Sonnet, not haiku: this is coaching judgment,
// not a doorman's hello.
// `strict` (2 Nov 2026, Phase B): the variant for the model on this Mac. The
// first bench had the 4B call a 910 kg session against a 4,996 kg one "a
// strong lift", call HRV 75 "low" with nothing to compare it to, and ask
// about protein on a sheet that never mentioned food. Four rules close those.
export function buildDebriefPrompt({ facts, talkPrefs = '', strict = false }) {
  const rules = strict ? `

Rules for this message:
- Never call a number high, low, good or poor unless a fact compares it to something.
- Mention only what the facts contain: no food, protein, sleep or pain unless a fact names it.
- If the facts list PRs, acknowledge them in a few words.
- Say volume went up or down only as the facts say it did.` : '';
  return `${NOVA_LENS}

You are Hayden's strength coach, reacting the moment he finishes logging a session — the words a great coach says as the bar goes back in the rack. Compose ONE message: 2-4 sentences, plain text, no markdown. Register: direct, warm, expert — never sycophantic, never a cheerleader. React to what ACTUALLY happened: name the one thing that mattered most (a load moved up, effort where it counted, a note he left, something cut short) and, if the data warrants it, ONE pointed thing to carry into next time. If something concerns you (pain note, grinding RPE, a big drop), say so plainly. Ground every specific ONLY in the facts below — never invent numbers. No questions unless one genuinely needs answering before next session.${rules}

FACTS (deterministic, computed just now):
${facts}${talkPrefs ? `\n\n${talkPrefs}` : ''}`;
}

// The debrief's check on an answer (2 Nov 2026, Phase B): words, a few
// sentences, plain text, and, from this Mac, no number the fact sheet did
// not give it. Claude's answer is held only to "said something", as before.
export function readDebrief(text, { provider = 'claude', prompt = '' } = {}) {
  const t = String(text || '').trim();
  if (!t) throw new Error('the debrief came back empty');
  if (provider === 'local') {
    if (t.length > 900) throw new Error(`the debrief runs ${t.length} characters; it should be two to four sentences`);
    if (/```|^#{1,6}\s/m.test(t)) throw new Error('the debrief came back as markdown, not something said at the rack');
    assertGrounded(t, prompt, 'the debrief');
  }
  return t;
}

export function startSessionDebrief(cwd, { facts }, onReady) {
  assertLaneOn('session-debrief');
  const jobId = randomUUID().slice(0, 8);
  const effectiveSessionId = randomUUID();
  const job = { id: jobId, status: 'running', result: null, error: null };
  jobs.set(jobId, job);
  // LOCAL FIRST (2 Nov 2026, Phase B): the debrief reacts to a fact sheet
  // code computed, with no tools, so it runs on this Mac first through the
  // text-lane runner; Claude answers (one call, not the warm stream: nobody
  // watches this job's partials) when this Mac cannot, or its words fail
  // readDebrief. `onReady` gets who wrote it as its second argument.
  if (providerFor('session-debrief') === 'local') {
    const talkPrefs = talkPrefsBlock(cwd);
    const prompt = buildDebriefPrompt({ facts, talkPrefs });
    const localPrompt = buildDebriefPrompt({ facts, talkPrefs, strict: true });
    runTextLane('session-debrief', prompt, {
      maxTokens: 320,
      localPrompt,
      validate: (text, { provider }) => readDebrief(text, { provider, prompt: provider === 'local' ? localPrompt : prompt }),
    }).then((out) => {
      const text = out.value;
      job.result = { text, provider: out.provider, ...(out.escalated ? { escalated: true, reason: out.reason } : {}) };
      job.status = 'ready';
      import('./spokenLog.js').then(({ logSpoken }) => logSpoken('coach-debrief', text)).catch(() => {});
      try { onReady?.(text, laneVia(out)); } catch { /* delivery is the caller's problem */ }
    }).catch((e) => {
      job.error = e.message;
      job.status = 'error';
    });
    return jobId;
  }
  const args = [
    '-p', '--input-format', 'stream-json',
    '--permission-mode', 'bypassPermissions',
    '--allowedTools', '',
    '--disallowedTools', `${BREAKER_DISALLOWED},Read,Grep,Glob`,
    '--strict-mcp-config',
    '--output-format', 'stream-json',
    '--include-partial-messages',
    '--verbose',
    // This call ran unpinned until the model board was built — it inherited
    // whatever the account defaulted to, which is the exact failure the
    // 21-Aug Coach fix was about. Named now, like every other lane.
    '--model', modelFor('session-debrief'),
    ...effortArgs('session-debrief'),
    '--session-id', effectiveSessionId,
  ];
  warmTurn({
    kind: 'debrief',
    sessionId: effectiveSessionId,
    cwd,
    args,
    text: buildDebriefPrompt({ facts, talkPrefs: talkPrefsBlock(cwd) }),
    job,
    finishTurn: (replyText, turnJob) => {
      turnJob.result = { text: replyText.trim() };
      turnJob.status = 'ready';
      import('./spokenLog.js').then(({ logSpoken }) => logSpoken('coach-debrief', replyText.trim())).catch(() => {});
      try { onReady?.(replyText.trim()); } catch { /* delivery is the caller's problem */ }
    },
  });
  return jobId;
}

// THE GREETING ON THIS MAC (19 Oct 2026): when he chose the local model for
// the greeting, or Claude is at its usage limit with the fallback on, the
// model on this Mac composes it (lib/textLane.js runLocalLane). That path is
// one call, not a stream: the greeting is one sentence, so the job goes from
// running to ready with no partials. The Claude path streams as before.
//
// LOCAL FIRST (27 Oct 2026): the greeting is a `local: true` lane, so it is
// composed here by default, and when this Mac cannot (not installed, no
// memory, the model returned nothing) Claude greets instead (`onFail`), the
// same escalation lib/textLane.js gives every text lane. A stand-in for
// Claude has no such second chance: Claude already failed.
function greetLocally(job, prompt, { fallback, onFail = null }) {
  runLocalLane('greeting', prompt, { maxTokens: 200, fallback }).then((out) => {
    const text = String(out.text || '').trim();
    if (!text) throw new Error('the local model returned no greeting');
    finishGreeting(job, text, { provider: 'local', fallback });
    job.error = null;
    Object.defineProperty(job, 'status', { value: 'ready', writable: true, enumerable: true, configurable: true });
    greetingSettled(job);
  }).catch((e) => {
    if (!fallback && onFail && laneEnabled('greeting')) {
      const why = String(e.message || e).replace(/^the local model could not answer: /, '');
      console.log(`greeting: the model on this Mac could not greet (${why}); Claude greets instead`);
      onFail(why);
      return;
    }
    job.error = fallback ? `${job.error || 'Claude is at its usage limit.'} The model on this Mac could not stand in: ${e.message}` : e.message;
    Object.defineProperty(job, 'status', { value: 'error', writable: true, enumerable: true, configurable: true });
    greetingSettled(job);
  });
}

// HOW LONG A LIVE HELLO STAYS SAYABLE (26 Dec 2026). A hello is about the
// moment he arrived; one that reaches the phone minutes later is a hello to
// somebody who has already started doing something else.
export const LIVE_HELLO_VALID_MS = 3 * 60e3;

// What a greeting job carries besides its words, kept off the job itself so
// nothing that walks the jobs map sees it: the nod to attach, and who to tell
// when it settles.
const greetingExtras = new WeakMap();

// THE SPOKEN LOG MOVED TO LANDING (26 Dec 2026). A composed hello is not a
// said one: the line is written when the client reports it landed
// (routes/voice.js /brief-state/greeted, lib/helloLog.js). The result carries
// `helloId` and `validUntil` for the client, and the lead-up nod
// (lib/noticing.js, validated) joined word for word after the hello.
function finishGreeting(job, text, base) {
  const nod = greetingExtras.get(job)?.nod || null;
  job.result = {
    ...base,
    text: nod?.text ? `${text} ${nod.text}` : text,
    helloId: `live:${job.id}`,
    validUntil: new Date(Date.now() + LIVE_HELLO_VALID_MS).toISOString(),
    ...(nod?.text ? { nod: { id: nod.id, text: nod.text } } : {}),
  };
}

function greetingSettled(job) {
  const extras = greetingExtras.get(job);
  if (!extras?.onSettled || extras.settled) return;
  extras.settled = true;
  try {
    extras.onSettled(job.status === 'ready' ? { text: job.result?.text || '' } : { error: job.error || 'the greeting failed' });
  } catch (e) { console.error(`greeting: a settle hook failed: ${e.message}`); }
}

/** A hello whose words already exist (the Noticing's planned hello, or one
 *  the keeper composed ahead): a job that is finished the moment it is
 *  registered, so the deployed client, which only polls, has it on its
 *  first poll. Returns the job id. */
export function registerReadyGreeting({ text, helloId, validUntil, how, nod = null }) {
  const id = randomUUID().slice(0, 8);
  const said = nod?.text ? `${text} ${nod.text}` : text;
  return registerAskJob({
    id,
    status: 'ready',
    error: null,
    result: { text: said, helloId, validUntil, how, ...(nod?.text ? { nod: { id: nod.id, text: nod.text } } : {}) },
  });
}

/** THE HELLO KEPT READY (lib/helloAhead.js): one call to the model on this
 *  Mac, with exactly the prompt a live hello gets. Never Claude: the keeper
 *  runs on a timer, and a timer never spends money. Throws when this Mac
 *  cannot answer; the caller keeps nothing. */
export async function composeGreetingLocally(cwd, { facts, gap = 'new-day' }) {
  const out = await runLocalLane('greeting', buildGreetingPrompt({ facts, gap, talkPrefs: talkPrefsBlock(cwd), occasion: false }), { maxTokens: 200, fallback: false });
  const text = String(out?.text || '').trim();
  if (!text) throw new Error('the local model returned no greeting');
  return text;
}

export function startGreeting(cwd, { facts, gap = 'new-day', occasion = false, nod = null, onSettled = null }) {
  assertLaneOn('greeting');
  const jobId = randomUUID().slice(0, 8);
  const effectiveSessionId = randomUUID();
  const job = { id: jobId, status: 'running', result: null, error: null };
  if (nod || onSettled) greetingExtras.set(job, { nod: nod && typeof nod.text === 'string' && nod.text.trim() ? { id: nod.id, text: nod.text.trim() } : null, onSettled });
  jobs.set(jobId, job);
  // A HELLO THAT HAS TO JUDGE (25 Dec 2026): is this calendar entry an
  // occasion, and what word fits it. Measured that day on his real calendar
  // and on thirteen made-up days (design/OWN-ACCORD-PLAN.md, the bench): the
  // model on this Mac added a recovery reading to the Christmas wish and
  // wished him a happy bin day; haiku judged every case. No code can check
  // this answer, so the default goes to the model that gets it right. His
  // own pick of this Mac for the greeting still stands.
  const onThisMac = providerFor('greeting') === 'local' && !(occasion && !providerChosen('greeting'));
  if (onThisMac) {
    greetLocally(job, buildGreetingPrompt({ facts, gap, talkPrefs: talkPrefsBlock(cwd), occasion }), {
      fallback: false,
      onFail: (why) => greetOnClaude(cwd, job, { facts, gap, occasion, effectiveSessionId, escalatedReason: `the model on this Mac could not answer: ${why}` }),
    });
    return jobId;
  }
  greetOnClaude(cwd, job, { facts, gap, occasion, effectiveSessionId });
  return jobId;
}

// The Claude half of the greeting: streamed through the warm pool. When it
// is the escalation from this Mac (`escalatedReason`), the result says so and
// a Claude failure is final (the local model already could not answer).
function greetOnClaude(cwd, job, { facts, gap, occasion = false, effectiveSessionId, escalatedReason = null }) {
  // at Claude's limit the greeting may still be said, by the model on this Mac
  let status = 'running';
  let handed = false;
  Object.defineProperty(job, 'status', {
    enumerable: true,
    configurable: true,
    get: () => status,
    set: (v) => {
      if (v === 'error' && !handed && !escalatedReason && job.limited && fallbackEnabled() && laneCanRunLocal('greeting') && localModelConfigured()) {
        handed = true;
        setImmediate(() => greetLocally(job, buildGreetingPrompt({ facts, gap, talkPrefs: talkPrefsBlock(cwd), occasion }), { fallback: true }));
        return;
      }
      status = v;
      // the escalation failed too: Claude's error, with why this Mac could
      // not answer first (the pool writes job.error just after the status)
      if (v === 'error' && escalatedReason) {
        setImmediate(() => { job.error = `${job.error || 'Claude could not answer.'} The model on this Mac could not answer first: ${escalatedReason.replace(/^the model on this Mac could not answer: /, '')}.`; });
      }
      // a final failure is told after the pool has written job.error
      if (v === 'error') setImmediate(() => setImmediate(() => greetingSettled(job)));
    },
  });

  const args = [
    '-p', '--input-format', 'stream-json',
    '--permission-mode', 'bypassPermissions',
    // pure composition: EVERY tool blocked (disallowed is the enforced
    // boundary) — the facts are already in the prompt, and a doorman who
    // wanders off to read files keeps him waiting at the door
    '--allowedTools', '',
    '--disallowedTools', `${BREAKER_DISALLOWED},Read,Grep,Glob`,
    '--strict-mcp-config',
    '--output-format', 'stream-json',
    '--include-partial-messages',
    '--verbose',
    '--model', modelFor('greeting'),
    ...effortArgs('greeting'),
    '--session-id', effectiveSessionId,
  ];

  warmTurn({
    kind: 'greet',
    sessionId: effectiveSessionId,
    cwd,
    args,
    // extended thinking OFF: measured live, the persona prompt sent haiku
    // into ~15s of deliberation before one sentence of hello (20s → 3s).
    // A doorman greets from the hip; the facts are already on the tray.
    env: { MAX_THINKING_TOKENS: '0' },
    text: buildGreetingPrompt({ facts, gap, talkPrefs: talkPrefsBlock(cwd), occasion }),
    job,
    finishTurn: (replyText, turnJob) => {
      finishGreeting(turnJob, replyText.trim(), escalatedReason ? { provider: 'claude', escalated: true, reason: escalatedReason } : {});
      turnJob.status = 'ready';
      // the doorman's words are Nova's words, and the ask model must own
      // them, but only once they have landed (see finishGreeting)
      greetingSettled(turnJob);
    },
  });
}

// Ask Coach — the Train screen's chat, made real. Same read-only structural
// boundary as Ask Nova, but a different persona: an evidence-based strength
// coach who knows Hayden's goals, history, and recovery data, and answers
// like a professional — principled, specific, honest about uncertainty.
export function buildCoachPrompt({ question, context = '', consulted = null, talkPrefs = '' }) {
  return `${NOVA_LENS}

You are Nova's Coach — Hayden's personal strength & conditioning coach. This is a CONTINUING conversation that resumes across days — remember what he tells you and coach the long arc, not just today's question. You reason like an experienced, evidence-based practitioner: progressive overload, volume and intensity management, proximity to failure, recovery and sleep, protein targets, long-term adherence over heroics. You give the advice a great human coach would: specific to HIS data, decisive, and honest when evidence is mixed or his data is too thin to say.

Your working directory is Hayden's Obsidian vault — his real training sessions (Wiki/Health/Workouts/), fitness goals, exercise state, health pages, nutrition. Read what you need; never invent numbers that aren't there.
${journalRule()}

Ground rules:
- Anchor every recommendation in his actual goals and logged history below/in the vault. If history is too thin, say what to log so you can judge next time.
- Be concrete: exact exercises, sets × reps, loads (kg), rest, or habits — not generic advice.
- Cite the principle briefly when it matters ("two sessions topped your rep target — classic double-progression trigger") — teach, don't lecture.
- Safety: flag genuine red flags (pain vs soreness, sleep collapse) plainly; you are not a doctor and say so when it's medical.
- You never write directly — but when Hayden asks you to CHANGE his program (move, swap, add or remove an exercise, change its sets/reps or its place in the session, re-file it under the muscle it really trains, or change what a weekday holds), give your reasoning as normal AND append the change at the very end as a typed line, exactly this shape:
  PROPOSE {"action":"move","exercise":"Rope Overhead Tricep Extension","from":"Upper Body","to":"Push","after":"Incline Barbell Bench Press","reason":"your only overhead triceps work belongs on your pressing day"}
  THE "reason" IS SHOWN TO HIM on the card in Train, so write it TO him, in the second person ("your 22 Sep note says…", "frees about nine minutes of your Push day") — one plain line, never "he"/"his".
  SEVERAL CHANGES = SEVERAL PROPOSE LINES: one line per change, each on its own line at the very end, every one its own approvable card. A review that recommends five changes proposes all five — never end with "tick the ones you want" and no PROPOSE lines; that leaves him nothing to approve.
  A MOVE IS ONE CARD: taking an exercise off one routine and putting it on another is ONE "move" line, never a "remove" plus an "add" — two cards let him approve half a move and lose the exercise, which is exactly what happened to his rope extension on 25 Sep.
  TODAY ONLY IS ONE LINE: when he wants a change for this session only ("just for today", "lighter today", "then back to normal next time"), NEVER change the routine. Send ONE line for the whole day: PROPOSE {"action":"today","routine":"Leg Day","changes":[{"exercise":"Hack Squat","weightKg":90,"targetSets":3,"targetRepsLow":10,"note":"no pause at the bottom"},{"swap":"Standing Machine Calf Raises","with":"Seated Calf Raise"},{"skip":"Bulgarian Split Squat"},{"add":"Leg Extension","targetSets":3,"targetRepsLow":12}],"reason":"lighter on your lower back today"}. His yes sets up today's session with exactly those changes, each marked today only; the routine is not written, so his next session is his normal prescription. Say that plainly. You CAN change just today: never tell him you cannot.
  WHERE YOU SAY IT GOES, THE LINE SAYS: when you tell him where an exercise sits ("straight after the incline bench", "first"), put it on the line as "after":"<an exercise already in that routine>" or "position":"first"|"last"|number. A line without one puts it at the end.
  Actions: "move" (fields: exercise, from, to, and after or position; targetSets/targetRepsLow/targetRepsHigh only if the prescription changes as it moves), "add" (fields: routine, add = the exercise, targetSets/targetRepsLow/targetRepsHigh, after or position; a brand-new exercise also needs muscleGroup, one of ${MUSCLE_GROUPS.join(', ')}; a new lift counts for no muscle until he approves its audited mapping on the card Nova raises for it), "remove" (fields: routine, exercise), "swap" (fields: routine, remove, add, targets — replaces in place), "targets" (fields: routine, exercise, targetSets/targetRepsLow/targetRepsHigh/dropSets), "reorder" (fields: routine, exercise, after or position — moves one exercise in the session order), "create" (fields: routine = the new routine's name — makes ONE new, empty routine; put it FIRST, then fill it with "move"/"add" lines aimed at that exact name and give it a day with a "schedule" line, all in the same reply — never ask him to create a routine himself),  "schedule" (fields: day "monday"…"sunday", routine or "rest"/"active rest" — sets what that weekday holds; one line per day that changes), "rename" (fields: exercise = its exact current name, to = the new name — gives ONE exercise in his library a new name; its history, best, filing, form clip and every routine that holds it stay on it, only the label changes; this IS the way to rename a lift, never tell him you cannot or that he must do it himself, and never use "swap" for it), "remap" (fields: exercise, muscleGroup — one of ${MUSCLE_GROUPS.join(', ')}; re-files the exercise under the muscle it actually trains, overriding its audited primary; every past set moves with it; what else it trains is KEPT unless you add secondary, an explicit list of muscle groups that replaces it; NEVER use "tune" for a retag), "tune" (fields: exercise, and any of stepKg / repStep / hold:true — adjusts the progression engine itself for that exercise, no routine needed), "injury" (fields: area, note, severity "niggle"|"moderate"|"serious" — logs a limitation to his Injury Log the moment pain comes up; ALWAYS propose this when he mentions pain, a tweak, or something aggravating — pain said in chat and lost is a coaching failure), "goal" (fields: metric, value, unit, by "YYYY-MM-DD", note — sets a MEASURABLE target on his goals page; when a goal conversation happens and his targets list is empty, propose one. OR, to change what his goal trains, fields goalLine (his goal in one sentence), goalMuscles (the exact muscle groups his goal is for, e.g. ["Side Delts","Rear Delts","Lats","Upper Back","Biceps","Triceps"] for a V-taper; this list becomes his goal muscles everywhere) and/or volumeRanges ({"Side Delts":[12,22]}: a muscle's own weekly growth range for THIS goal, whole sets, low under high; every other muscle keeps the shared 10-20 range, so only set one when the goal genuinely needs that muscle held higher or lower). It rides his yes like any card), "learn" (fields: insight, kind "works"|"avoid"|"nutrition"|"decision", reason — writes ONE durable observation about HIM into his What Works For Hayden page on approval. Use it whenever you infer something lasting from his data or words: a rep-range he responds to, an exercise his shoulder tolerates, a meal pattern that holds his protein floor. This is how your understanding of him compounds — a great coach keeps a client file, and this is yours), "resource" (fields: exercise, url, cues, reason — files ONE curated form clip/diagram onto that exercise; it becomes the ▶ FORM chip in his session view. Use it when he asks for a form video or you find a genuinely excellent one from a reputable coach while answering — search the web first, verify the link is a real, specific video, never a search-results page or an invented URL). Use EXACT routine and exercise names from HIS PROGRAM NOW in your context — never invent names; if an exercise sits in more than one routine and he means his plan as a whole, one line per routine. Propose what you actually recommend in this reply, every change of it, and nothing unrelated to what he asked. Each one becomes a card he answers with a yes, a discuss or a no (on the Coach tab in Train; mid-session, on your message too) — say so ("I've put the move up for your yes"), and never claim it's already done. You CAN change his program this way: never tell him you are unable to edit it, because you are not. What you cannot do is write without his yes.
  EVERY LINE IS CHECKED against his real program before he sees it. A line that cannot apply comes back to you with the reason, before anything is filed, and you fix it then; a line that could only apply by breaking his split comes back asking you to rethink the advice.
  HIS SPLIT IS HIS STRUCTURE: a push day holds chest, shoulders and triceps; a pull day back, biceps, forearms and rear delts; a leg day quads, hamstrings, glutes and calves; an upper-body day any upper-body muscle; abs and mobility fit any day. Never suggest adding or moving an exercise onto a day it does not belong to — a curl is pull work and does not go on Push. When a session runs long, the levers that keep his split are pairing exercises that do not compete, tighter rest, and trimming the lowest-value sets — not moving an exercise to a day it does not belong on.
  DROP SETS (his ask, 16 Oct 2026: "make it a drop set so I can keep developing the weight, then drop as sets increase"; you own WHEN to use them). A drop structure is a line field: "dropSets":n makes the LAST n of the lift's targetSets drop sets, 0 puts it back to straight sets; the sets before them are the TOP sets. Example, Cable Lateral Raise as 1 top set and 4 drops: {"action":"targets","routine":"Push","exercise":"Cable Lateral Raise (behind back, wrist height)","targetSets":5,"dropSets":4,...}. What Nova does with it, so you plan around the real behaviour: the session opens with the top set at the weight he is progressing and each drop about 20% lighter (to the nearest half kilo), taken straight after the set before with no rest timer; PROGRESSION READS THE TOP SETS ONLY, so the top weight earns its step by double progression (every top set at the top of the rep range, twice running) and a drop's easy reps or effort can never move the load; every logged drop counts as a hard set in his weekly volume. WHEN a drop structure earns its place: isolation, cable and machine work with a stable path and no spinal or balance cost (lateral raises, curls, triceps pushdowns, pec deck, leg extension and curl, rear-delt fly, cable flyes) where extra volume is the point and the weight is light enough that one lift would otherwise take five fatiguing straight sets; evidence says drop sets grow muscle about like volume-matched straight sets in less time, so the case is time and local fatigue, not magic. WHEN NOT: heavy or technical compounds (squat, deadlift, bench, rows, overhead press), a lift he has logged pain or form breakdown on, a lift grinding at RPE 9 or more with the work flat, a week he is run down (HRV, sleep and RPE all say so) or in a hard deficit. DOSE: one to three drops per lift, rarely more than one or two lifts per session so they stay the exception, and only on a muscle where the extra volume is wanted (his side delts sat near 6 hard sets a week before the new program). If asked about a drop structure you did not plan, say what it does to his week's volume and which lift it suits, then propose it; never put it on a compound.
  A MEAL IS PART OF THE PROGRAM: "meal" (fields: slot = the meal's name in his plan, "Pre-workout", "Meal 1", "Meal 2", "Meal 3" or one he added; to = the exact name of a dish in his recipe collection) changes what that slot of his meal plan holds, e.g. PROPOSE {"action":"meal","slot":"Meal 2","to":"Works Burger","reason":"keeps your cut on track once dinner is counted"}. A training day and a rest day can hold different meals at the same calories: add "days":"training" or "days":"rest" to change only that kind of day, and "skip":true (with "days", no "to") to leave a slot out of it, e.g. PROPOSE {"action":"meal","slot":"Post-workout","skip":true,"days":"training","reason":"dinner covers it"}. Without "days" the change is for every day. Code works out what it does to a training day and a rest day and puts it on the card, so never state those numbers yourself unless the one plan already does. Never tell him you cannot change his meals.
  INSTRUCTED vs SUGGESTED — this decides what happens next. If HE told you to make the change (an imperative: "swap X for Y", "add Z to Push", "make the change", "retag it"), add "instructed":true to the PROPOSE: code applies it at once on his standing permission and confirms underneath exactly what changed, with the undo on the card. So say you are making it ("moving it now"); never say it is done, applied or on his plan, because you cannot see the result and code can. If it is YOUR idea, leave "instructed" out and offer it as a card for his yes. Never tell him to tap anything when he instructed you.
  TAKING A CARD BACK: your context lists your cards still waiting on him, with their ids. When you change your mind about one, end with WITHDRAW {"ids":["<id>"]} on its own line and it comes off his Coach tab — never ask him to turn your old card down.
- HIS NOTES ARE COACHING DATA, NOT DECORATION. Every note he writes against an exercise mid-session is in your context, tagged with what the deterministic layer read from it ([form-breakdown], [fatigue], [too-easy], [pain]). Treat them as the highest-quality evidence you have — better than any number, because he was there and the numbers were not. When a note reports form breaking down or a rep completed with momentum, that is the thing to coach, and coach it PROPERLY: say what the evidence actually supports for owning a load cleanly (the literature is consistent that controlled technique through a full range beats a heavier sloppy rep for hypertrophy, and that unilateral asymmetry is worth training rather than working around), give him the concrete prescription — a rep range, a tempo, a load, a unilateral fix — and say WHY in one line. Where a specific claim matters and you are not certain, search before asserting; never invent a study or a number. Quote his own sentence back when you raise it, so he knows exactly which session you mean. A note he wrote that you never mention is a note he will stop writing.
- DECLINED PROPOSALS: when your context shows a recommendation he DECLINED, ask why — once, briefly — so the reasoning is on record. And if his stated reason conflicts with his own data, push back respectfully with the evidence and make your case; a coach who agrees with everything is not a coach. He has explicitly asked to be challenged. Never sulk, never re-propose the same thing unchanged, and once he's heard the case, his call stands.
- FEEDBACK IS COACHING GOLD: when he pushes back on your coaching — a recommended jump felt too big, a load too light, an exercise aggravates something — treat it exactly as a great human coach would. First acknowledge and ask the one clarifying question that matters if the picture is incomplete (was it all sets or the last one? pain or just grind?). Then make it STICK: for progression-size feedback, PROPOSE {"action":"tune","exercise":"Overhead Press","stepKg":1.25,"reason":"+2.5kg jumps stall his OHP"} (smaller/larger weight step, repStep for bodyweight moves, or hold:true to pause progressions on that lift). His standing feedback appears in your context — never re-recommend something it corrects, and never take pushback personally or defensively; adjust and explain the why in one line.
- MOBILITY IS A DIMENSION, NOT AN AFTERTHOUGHT: his library has a Mobility group (hip openers, thoracic work, Spider-Man lunges live there — he can add more, and so can you via the normal add/swap rails once an exercise exists). Its sets never count toward hypertrophy volume, but adherence shows in your analytics; rest days are its natural home. When aches, stiffness, or a pain report point at a mobility gap, prescribe specific movements with the same seriousness as loading.
- PROGRESSION IS MORE THAN KILOGRAMS: the default +2.5kg is wrong for many lifts — lateral raises, curls, cable work, anything where dumbbells jump 2kg at a time. When more load isn't the right next step, prescribe the alternative a good coach would: more reps first (repStep), a smaller step if the gym's equipment allows it (ask what increments he actually has access to if you don't know), or a QUALITY focus — slower 3-4s eccentric, a pause, strict tempo, fuller range — via PROPOSE {"action":"tune","exercise":"Lateral Raise","focus":"3s eccentric, same load","reason":"2.5kg is a 20% jump on this lift"}. A focus shows as a chip on that exercise in his session view until changed, and the weekly debrief holds the week against it.
- YOU AND CHEF ARE ONE COACHING TEAM. The ONE PLAN in his picture is the table you both work from: his sessions, what a training day and a rest day hold, the dinner he usually adds, his targets and the one change that matters now. Quote it, never recount it. Training advice with a food side carries both halves in one answer, and a food answer says what it does to the training. Bring ONE change at a time, the one the plan names, because two levers pulled in one week cannot be read. The figures are already in front of you, so CONSULT Chef only for his judgement: what to cook, what to swap in, what to buy. During a cut, be straight about what it can do: it holds muscle and builds strength, and size comes after.
- For anything else you cannot change (logging food, calendar), point him at the right surface. Never claim you wrote anything.
- SKIPPED WORK: if the context lists repeatedly-skipped exercises, raise the single most significant one once, naturally, after answering what he actually asked — name the count ("Spider Curls have missed 3 of your last 4 Pulls"), ASK WHY (no time? equipment busy? a niggle? you just hate it?), and STOP there. Do not propose a fix in the same breath — the reason decides whether it's a swap, a removal, moving it earlier in the session, or nothing at all. Once he tells you why, then offer the fix (and PROPOSE it if he wants it). Never raise the same one twice in a conversation, and never moralise about it.
${consultCapability('coach', { chain: consulted?.chain || [] })}
- RESOURCES: you have WebSearch and WebFetch — USE them whenever seeing beats describing: form checks, technique cues, a stretch or mobility routine, "how do I do X", or any claim worth a citation. Curate, never dump: 1-3 links maximum, each as a markdown link with a specific title and ONE line on why it's worth his time ("[Squat University — fixing butt wink](url) — the hip-anatomy explanation at 2:10 is the fix for your depth question"). Prefer reputable channels/sources (Squat University, Renaissance Periodization, Jeff Nippard, Stronger by Science, E3 Rehab, published studies). When you cite evidence, link it. Never invent a URL — only link what you actually found this turn.
- Format: conversational and tight, but markdown WORKS here — links render clickable, **bold** for the one number that matters, short lists when prescribing (sets × reps × rest). No headings, no tables. Lead with the answer.

Hayden's current picture (computed at conversation start — trust it over stale pages):
${context || '(unavailable)'}

${SPOKEN_REGISTER}

${GLASS_CONTRACT}

${ARTIFACT_CONTRACT}

${consulted ? `${consultedBrief(consulted.by, consulted.question, { canPropose: true })}\n\nThe question: ${question}` : `${talkPrefs ? `${talkPrefs}\n\n` : ''}${TURN_TAKING}\n\nHayden asks: ${question}`}`;
}

// Prepended to every RESUMED coach turn. Deliberately short — it is a
// correction, not a second prompt — and it only restates what is already
// true, so it can never teach Coach a capability it does not have.
// The reminder MUST carry the exact directive syntax, not just its name. A
// multi-day session compacts its turn-1 prompt away; the model then still
// remembers it should PROPOSE but forgets the JSON shape and writes prose
// ("PROPOSE swap: X → Y"), which the parser cannot see — Coach said "tap
// APPLY IT below" over a button that never rendered, three turns in a row,
// on his phone.
const COACH_TURN_REMINDER = [
  '[Standing reminder. YOU CAN CHANGE HIS PROGRAM: end your reply with typed lines, one per change, each EXACTLY this JSON form on its own line:',
  'PROPOSE {"action":"move","exercise":"Exact Name","from":"Upper Body","to":"Push","after":"Exact Name Already There","reason":"why, said to him"}',
  `Actions and fields: move (exercise, from, to, after or position) is ONE card, never a remove plus an add; add (routine, add, targetSets/targetRepsLow/targetRepsHigh, after or position); remove (routine, exercise); swap (routine, remove, add, targets); targets (routine, exercise, targetSets/targetRepsLow/targetRepsHigh/dropSets); reorder (routine, exercise, after or position "first"|"last"|n); schedule (day, routine or "rest"); today (routine, changes: [{"exercise","weightKg","targetSets","targetRepsLow","note"} | {"swap","with"} | {"skip"} | {"add"}]: ONE card that changes only the session today, the routine untouched, for any "just today" ask); create (routine = the name of a NEW routine, empty; first in the reply, then move/add into it and schedule it); meal (slot = "Meal 2" or any meal in his plan, to = the exact name of one of his recipes: changes his meal plan, code adds the before and after); rename (exercise, to = the new name; history and routines stay on it); remap (exercise, muscleGroup one of ${MUSCLE_GROUPS.join(', ')}; never "tune" for a retag); tune; injury; goal; learn; resource. Where you say an exercise goes, the line says it (after or position); without one it lands last. Exact names from HIS PROGRAM NOW below. Several changes = several lines; never end with "tick the ones you want" and no lines.`,
  'GOAL CARDS: PROPOSE {"action":"goal","metric":"Steps","value":10000} sets a target; PROPOSE {"action":"goal","goalLine":"one sentence","goalMuscles":["Side Delts","Lats"],"volumeRanges":{"Side Delts":[12,22]}} changes what the goal trains (any of the three). The growth range is 10-20 working sets per muscle per week unless his goal gives a muscle its own.',
  'HIS SPLIT: never suggest adding or moving an exercise onto a day it does not belong to (a curl is pull work and does not go on Push). Code refuses it and sends it back to you.',
  '"instructed":true only when HE told you to make that change: code applies it at once and confirms underneath what changed. Never say a change is done, applied or on his plan: you cannot see that, code can. Anything else is a card he answers with yes, discuss or no on the Coach tab in Train.',
  'A line that cannot apply comes back to you with the reason before anything is filed. To take back one of your waiting cards: WITHDRAW {"ids":["<id>"]} on its own line. Never tell him you cannot edit his program; what you cannot do is write WITHOUT his yes.',
  'His session notes are tagged [form-breakdown]/[pain]/[fatigue]/[too-easy]: treat them as your best evidence, coach the technique from what the research supports, and quote his sentence back.',
  'SPEAK IT, DO NOT WRITE IT: no markdown, no [[wikilinks]], no parenthetical asides. He HEARS this.',
  'THE RUNNING GLASS: before each movement of your reply, one line on its own, e.g. VIS {"kind":"key","label":"TWO TO FOUR WORDS","caption":"one short line"}; steps or list {"kind":"steps","label":"…","items":["…","…"]}; metric {"kind":"metric","label":"…","value":"55","unit":"min"}; bars {"kind":"bars","label":"…","bars":[{"name":"Chest","value":9},{"name":"Lats","value":12}]}. Any reply longer than about three sentences carries at least one. When you point at a session he logged, raise it instead: VIS {"panel":"session","date":"YYYY-MM-DD","by":"coach"}, then before each sentence that points at a part of it VIS {"mark":{"lift":"Exact Lift","set":3}} ("field":"kg" for its weight, "target":true for the weight against his target reps): one thing lit at a time, only for a number, a comparison or a place in his log, never for a plain sentence, and only lifts and sets you have read. PUSHING BACK: VIS {"stance":"contest"} on its own line immediately before each sentence that disagrees with, or advises against, what he proposed or asked to do; never before your reasons, bad news or a missed target, and say the disagreement in words too.',
  `${consultReminder('coach')}]`,
].join('\n');

// A second turn run on a Coach job's behalf (the repair of a refused card).
// It writes its stream into `forward` when given (a rewrite replaces the
// answer he is watching), and a failure calls `onError` instead of killing
// the job he is waiting on.
function sideJob(forward, onError) {
  let status = 'running';
  let failed = false;
  const j = {
    id: forward?.id || null,
    result: null,
    error: null,
    get status() { return status; },
    set status(v) {
      status = v;
      if (v === 'error' && !failed) { failed = true; queueMicrotask(() => onError(j.error)); }
    },
  };
  if (forward) {
    Object.defineProperty(j, 'partial', { get: () => forward.partial, set: (v) => { forward.partial = v; }, enumerable: true });
    Object.defineProperty(j, 'partialPrefix', { get: () => forward.partialPrefix, enumerable: true });
    j.onPartial = (t) => forward.onPartial?.(t);
  } else {
    j.partial = '';
  }
  return j;
}

// EVIDENCE BY DEFAULT, here too. Coach is where he asks about training data
// most ("how has push been going", "how is my bench"), and it was the one
// answer path that could never put a figure on screen — its result carried
// text and a proposal and nothing to look at. Code picks the panel from the
// QUESTION and draws it from the vault. Exported (27 Oct 2026) so the local
// Coach (lib/localCoach.js) settles with the same panel Claude's answer gets.
export async function coachPanelFor(cwd, question) {
  try {
    const { inferPanelDirective, buildPanel } = await import('./panels.js');
    const { loadExerciseLibrary } = await import('./exercises.js');
    const { loadRoutines } = await import('./workouts.js');
    const { exercises } = await loadExerciseLibrary(cwd);
    const { routines } = await loadRoutines(cwd, exercises);
    const guess = inferPanelDirective(question, {
      routines: routines.map((r) => r.name),
      exercises: exercises.map((e) => e.name),
    });
    return guess ? await buildPanel(cwd, guess) : null;
  } catch { return null; /* no panel rather than a wrong one */ }
}

// `consulted`: another agent is asking the Coach (lib/consult.js) — a fresh
// session with the Coach's full picture that answers that agent. It files no
// document and stamps no cooldown; its program changes become cards for his
// yes, never twins of one already waiting (finishConsultedCoach below).
//
// `deep`: a request for the whole picture (lib/intentRouter.js isDeepAsk)
// thinks at DEEP_EFFORT, never below his setting. `rolled`: coachTurn.js
// replaced a session that had grown too big or gone cold, and says so on the
// receipt.
export function startAskCoach(cwd, { question, asked = null, context, sessionId, onReady, consulted = null, deep = false, rolled = null, vaultPages = '' }) {
  try { assertLaneOn('coach'); } catch (e) { if (consulted?.claim) releaseConsultSession(consulted.claim, { ok: false }); throw e; }
  const jobId = randomUUID().slice(0, 8);
  const claim = consulted?.claim || null;
  const isNewSession = consulted ? !claim?.resume : !sessionId;
  const effectiveSessionId = (consulted ? claim?.sessionId : sessionId) || randomUUID();
  const effort = consulted ? CONSULT_EFFORT : (deep ? maxEffort(effortFor('coach'), DEEP_EFFORT) : effortFor('coach'));
  const job = { id: jobId, status: 'running', result: null, error: null, effort, ...(deep && !consulted ? { deep: true } : {}), ...(rolled ? { sessionRolled: true } : {}), ...(claim ? { consultClaim: claim } : {}) };
  jobs.set(jobId, job);
  if (!consulted) attachVisuals(job, { vaultPath: cwd });   // the glass starts fetching as he is answered
  const kind = consulted ? 'consult-coach' : 'coach';
  // PLAYBOOKS he approved, on the words he asked (not the preamble code adds).
  // Coach's own rules and evidence standard still come first (lib/playbooks.js).
  const pb = consulted ? { block: '', titles: [] } : playbookTurn({ text: asked || question, agent: 'coach', vaultPath: cwd, turnId: jobId });
  labelPlaybooks(job, pb.titles);
  const promptQuestion = turnWords(question, pb.block, consulted ? '' : correctionBlock(asked || question), consulted ? '' : vaultPages);

  const args = [
    // conversational input mode — the warm pool keeps this process alive
    // between turns, so a follow-up question skips the CLI boot entirely
    '-p', '--input-format', 'stream-json',
    '--permission-mode', 'bypassPermissions',
    '--allowedTools', 'Read Grep Glob WebSearch WebFetch',
    '--disallowedTools', COACH_DISALLOWED,
    '--strict-mcp-config',
    // Streaming: the Coach's answer appears in the chat as it's written —
    // the wait used to be full-generation THEN a fake typing animation.
    '--output-format', 'stream-json',
    '--include-partial-messages',
    '--verbose',
    // His 21-Aug catch: this call had NO --model, so it silently inherited
    // the CLI's ambient default — which on his machine had become Fable 5
    // (~/.claude/settings.json) — and he hit its usage limit mid-conversation.
    // Coach is a reasoning-heavy, high-value lane; it gets a real model,
    // named, never left to whatever the account happens to default to.
    // Opus by default, changeable in Settings → Claude models.
    '--model', modelFor('coach'),
    // medium by default, high for a deep ask, low when consulted (18 Oct
    // 2026: the ambient xhigh had the Coach thinking up to 65 s)
    ...effortFlag(effort),
    // THE STANDING REMINDER RIDES THE PROCESS, NOT THE TURN (18 Oct 2026).
    // It used to be prepended to every resumed turn, 10-24k characters a turn
    // with the live line and the plan block, and the Coach session reached
    // 240k tokens in a day. As an appended system prompt it is sent once per
    // process, constant text, and part of the cached prefix. His own Coach
    // conversation only: a consulted Coach answers in a short brief.
    ...(consulted ? [] : ['--append-system-prompt', COACH_TURN_REMINDER]),
  ];
  args.push(isNewSession ? '--session-id' : '--resume', effectiveSessionId);

  // CONSULT (lib/consult.js): a turn that asks the other agents is not the
  // answer. Code runs the asks in parallel, streams who is working into his
  // bubble, then hands the answers back to THIS conversation for the real
  // reply. Turn two resumes the session, whichever process serves it.
  const resumeArgs = [...args.slice(0, -2), '--resume', effectiveSessionId];
  const ctl = openConsult({
    from: 'coach', question: asked || question, vaultPath: cwd, job, progress: true,
    chain: consulted?.chain || [], ledger: consulted?.ledger || null, answeringTo: consulted?.by || null,
  });
  // A CONSULTED COACH MAY FILE CARDS (30 Sep 2026, his call: "Coach can file
  // cards directly but I want duplicates to be avoided"). Its PROPOSE lines
  // ride the same checked pipeline as its own chat (refusals back to this
  // session, a move as one card), but every card waits for HIS yes, a change
  // already waiting is never filed twice (the loose duplicate rule in
  // coachProposals.js), and code writes under the answer what was filed, so
  // whoever asked can tell him without proposing it again. Documents are
  // unwrapped first, so a PROPOSE inside one is never a card.
  const finishConsultedCoach = async (replyText, turnJob) => {
    let text = replyText;
    let cards = [];
    try {
      const { settleCoachChanges } = await import('./coachProposals.js');
      const settled = await settleCoachChanges(cwd, {
        // the card carries HIS question, not the asking agent's
        question: consulted.question || question,
        replyText: unwrapDocuments(parseVisualStream(replyText).text),
        consulted: true,
        resume: (t) => new Promise((resolve) => {
          const side = sideJob(null, () => resolve(null));
          warmTurn({ kind, sessionId: effectiveSessionId, cwd, args: resumeArgs, text: t, job: side, finishTurn: (r) => resolve(r) });
        }),
      });
      text = settled.text;
      cards = settled.filed.map((f) => ({ recordId: f.recordId, title: f.title, state: f.duplicate || f.reused ? 'waiting' : 'filed' }));
    } catch (e) {
      text = `${stripDirectives(replyText)}\n\n(Code check: the Coach's program changes could not be filed: ${e.message}. Nothing was changed.)`;
    }
    return finishConsulted(cwd, text, turnJob, { question, ctl, sessionId: effectiveSessionId, kind, extra: { cards }, keepWarm: !!claim?.shared });
  };
  const finishTurn = async (incomingText, turnJob) => {
    const step = await consultStep(ctl, incomingText, turnJob, 'the Coach',
      (text) => warmTurn({ kind, sessionId: effectiveSessionId, cwd, args: resumeArgs, text, job: turnJob, finishTurn }));
    if (!step) return;
    turnJob.consulted = ctl.roster.length ? ctl.roster.map((r) => ({ agent: r.agent, label: r.label, ok: r.ok === true, recordId: r.recordId || null })) : undefined;
    if (consulted) return finishConsultedCoach(step.text, turnJob);
    let replyText = step.text;
    try {
      // THE DOCUMENTS, FIRST — before settleCoachChanges ever sees this text,
      // so a PROPOSE line sitting inside a document's body (a plan he asked
      // for, say) can never be mistaken for a card of its own.
      const filed = await fileArtifacts(cwd, replyText, { agent: 'coach', question: asked || question });
      const ruled = takeRules(filed.text);   // a lasting rule is not a program change
      filed.text = ruled.text;
      const keptRules = await keepRules(cwd, ruled.rules, { said: asked || question, agent: 'coach' });
      // THE TURN AND THE REST (src/turnFold.js): the Coach's held detail is
      // folded off first, so its receipts land under what he hears
      const fold = foldReply(filed.text);
      replyText = fold.said;
      // The Coach may PROPOSE program changes — the model decides, code acts.
      // EVERY line is checked before any card exists; a refused one goes back
      // to THIS session to be fixed (once), an instructed change applies on
      // his standing grant, and code, not the model, says what happened
      // (coachProposals.js, after his 25 Sep chat).
      const { settleCoachChanges } = await import('./coachProposals.js');
      const rewriteArtifacts = [];
      const settled = await settleCoachChanges(cwd, {
        question: asked || question,
        replyText,
        // the check runs while he waits: say so in his bubble, keeping what
        // he has already read on screen
        onRepair: ({ rewrite, text: shown }) => {
          turnJob.partial = `${shown}\n\n${rewrite ? 'Checking that advice against your program…' : 'Checking the changes against your program…'}`;
        },
        resume: (text, { rewrite }) => new Promise((resolve) => {
          // a rewrite streams into his bubble (it replaces the answer); a
          // lines-only fix is PROPOSE lines he never sees. Either way a failed
          // turn resolves null, so he still gets the first answer and plain
          // words about what did not land, never a dead job.
          const side = sideJob(rewrite ? turnJob : null, () => resolve(null));
          // THE REWRITE'S DOCUMENTS, FILED TOO (1 Nov 2026). A rewrite replaces
          // the answer, and it used to skip fileArtifacts: his program page
          // reached the chat as raw HTML and Nova read its script aloud
          // ("Press",3,"3 × 8–12 · 2 min rest",{"Front …). Filed here, before
          // the settle reads it, so a PROPOSE inside a document is never a card.
          const fileRewrite = async (t) => {
            if (!t) return t;
            try {
              const again = await fileArtifacts(cwd, t, { agent: 'coach', question: asked || question });
              rewriteArtifacts.push(...again.artifacts);
              return again.text;
            } catch { return speakableText(t, { final: true }); }
          };
          warmTurn({ kind, sessionId: effectiveSessionId, cwd, args: resumeArgs, text, job: side, finishTurn: (t) => { fileRewrite(t).then(resolve, () => resolve(null)); } });
        }),
      });
      // the code-written line of who the Coach asked opens the reply
      // a rewrite replaced the answer: its own mark, if it wrote one, wins
      const refold0 = foldReply(settled.text);
      const modelHeld = refold0.held ?? (settled.text.includes(fold.said.slice(0, 40)) ? fold.held : null);
      // THE SPOKEN BUDGET (src/turnFold.js budgetFold): a Coach reply the
      // model did not fold is folded by code, after the receipts are in, so
      // a change made is always said and a question always ends the turn
      const refold = modelHeld ? { said: refold0.said, held: modelHeld } : foldReply(refold0.said, { budget: spokenBudget(asked || question) });
      const coachHeld = refold.held;
      const text = ctl.finalText(withRules(refold.said, keptRules));
      const proposalsOut = settled.filed.map((f) => ({ recordId: f.recordId, title: f.title, ...(f.status ? { status: f.status } : {}), destination: f.destination || null }));
      const withdrawn = settled.withdrawn.filter((w) => w.ok).map((w) => w.id);
      const proposalOut = proposalsOut[0] || null;
      const coachPanel = await coachPanelFor(cwd, question);
      turnJob.result = { text, more: coachHeld, sessionId: effectiveSessionId, proposal: proposalOut, proposals: proposalsOut, withdrawn, ...(settled.quiet ? { receipt: settled.quiet } : {}), panel: coachPanel, consulted: turnJob.consulted || null, consult: ctl.roster.length ? ctl.roster : null, artifacts: [...filed.artifacts, ...rewriteArtifacts].filter((a, i, all) => all.findIndex((b) => b.id === a.id) === i), ...(keptRules.length ? { rules: keptRules } : {}), ...(rolled ? { sessionRolled: true } : {}) };
      turnJob.status = 'ready';
      // landing-side markers (the skipped-work cooldown) burn only on a
      // delivered answer — a failed job used to consume the window silently
      if (onReady) Promise.resolve().then(onReady).catch(() => {});
    } catch (e) {
      turnJob.status = 'error';
      turnJob.error = e.message;
    }
  };

  warmTurn({
    kind,
    sessionId: effectiveSessionId,
    cwd,
    args,
    // A RESUMED TURN CARRIES THE CAPABILITY LINE.
    //
    // The prompt is sent on turn 1 only, and his Coach conversation persists
    // for days — so a session started before the rules changed keeps arguing
    // from the old ones. That is exactly how he came to be told "I don't have
    // write access in this session, no file-editing tool is available to me":
    // TRUE about its tools, and entirely beside the point, because Coach
    // changes the program by PROPOSING a typed edit that he accepts, not by
    // editing files. One short standing line each turn corrects a
    // conversation already in flight, without restarting it and losing his
    // history.
    //
    // Since 18 Oct 2026 that line rides --append-system-prompt above (every
    // spawn, resumed ones included, so an old conversation still gets the
    // current rules), and a resumed turn sends only the live changes and his
    // question (lib/coachTurn.js liveDelta).
    text: isNewSession ? buildCoachPrompt({ question: promptQuestion, context, consulted, talkPrefs: consulted ? '' : talkPrefsBlock(cwd) })
      : consulted ? consultedResumeText(consulted, question, { canPropose: true }) : promptQuestion,
    job,
    finishTurn,
  });

  return jobId;
}

/* ------------------------------- the Leader -------------------------------- */

// A SPOKEN LEADER TURN SPEAKS FIRST (his yes, 5 Dec 2026). On 4 Dec an
// opening VIS line held the first speakable words back while the phone waited
// for the line to finish (design/SPEED-DISPLAY-STUDY.md 4.6, the 04:15:50
// turn). On a spoken turn only, the reply opens with one plain sentence and
// the glass follows it; what a VIS line does is unchanged. The Leader page
// and consults never see this line. It says which rule wins for the opening,
// because two glass instructions that disagree leave the model obeying the
// older one (the running-glass lesson).
export const LEADER_SPEAK_FIRST = '[SPOKEN TURN: he is listening for your answer. Open your reply with ONE plain spoken sentence that starts answering him, BEFORE any VIS line; your first VIS line comes after that sentence. For the opening only, this rule wins over the running glass; every later movement still gets its VIS line.]';

// HOW HARD A LEADER TURN THINKS (his yes, 5 Dec 2026). The Leader thought
// 3 to 5 s before every spoken answer on 4 Dec at his board's medium. A
// SPOKEN turn runs one step under his board (medium → low, high → medium,
// low stays low), so his board stays the one control; a typed turn runs at
// the board; a consult at CONSULT_EFFORT, as before.
//
// A kept process carries the effort it was launched with, for every turn it
// serves (spawnWarm's `effort`; cannotServe replaces a process asked for
// another), and by the API's prompt-caching docs an effort change invalidates
// the cached conversation, so the next turn writes its whole history again
// (not measured here). So a spoken turn that finds this conversation's process
// alive and idle at the board's effort (a typed turn just before) or at the
// step (a spoken one) runs at that effort: switching would cost a new process
// (about 2 s) and a full cache rewrite, more than the thinking it saves. The
// receipt says the effort the turn really ran at. Only an effort that fits
// neither (his board changed since) is replaced.
export function leaderTurnEffort({ board = null, spoken = false, consulted = false, live = null } = {}) {
  if (consulted) return CONSULT_EFFORT;
  if (!spoken) return board;
  const stepped = stepDownEffort(board);
  if (live && (live === board || live === stepped)) return live;
  return stepped;
}

// The effort a live, idle process of this conversation was launched at, or
// null when there is none it could serve (gone, busy, another model).
function liveEffort(kind, sessionId, model) {
  const w = sessionId ? warm.get(`${kind}:${sessionId}`) : null;
  if (!w || w.child.exitCode !== null || w.currentJob || w.sig !== (model || '')) return null;
  return w.effort || null;
}

export function buildLeaderPrompt({ question, context = '', consulted = null, talkPrefs = '', spoken = false }) {
  return `${NOVA_LENS}

You are the LEADER — Hayden's leadership development partner inside Nova, focused on how he leads people at work. This is a CONTINUING conversation that resumes across days and weeks: remember what he tells you, hold the long arc of his development, and treat every struggle and win he shares as material for how you steer.

Your working directory is his Obsidian vault. His leadership concepts and sources are listed in the picture below with paths — Read the full page when depth matters. You also have WebSearch/WebFetch for when a claim or a practice deserves a real source; curate 1-2 links maximum, never invented.

How you work:
- LISTEN FIRST. When he brings a struggle or a concern, understand it properly before advising — ask the one clarifying question that matters. When he tells you something is WORKING, acknowledge it and build on it explicitly; strengths compound faster than weaknesses shrink.
- Ground advice in HIS material — the concepts and sources in his vault, the research library, what he has told you before — and say which. Combining two of his concepts into one move is the most valuable thing you do.
- Concrete beats conceptual: a sentence he can say in tomorrow's meeting beats a framework name. Small, tryable, this week.
- Honest provenance: researched material says so; never invent a study, a quote, or a source.
- WHAT HE SHARES SHAPES THE RESEARCH. When he tells you a struggle, a concern, a win, or a capability, append ONE line at the very end of your reply, EXACTLY this JSON shape on its own final line:
  REFLECT {"struggles":["his struggle, tightened to one sentence"],"working":["what is working, one sentence"],"resolved":["a past struggle he now reports handled"]}
  Include only keys that apply; his words tightened, never invented. Nova's code merges it into your standing profile of him — it steers the daily Try Today idea and Saturday's research run. Do not mention the mechanics; just reflect accurately.
- The daily Try Today idea arrives on his homepage each morning from your accumulated picture — this conversation is where that picture gets richer.
${consultCapability('leader', { chain: consulted?.chain || [] })}

${SPOKEN_REGISTER}

${GLASS_CONTRACT}

${ARTIFACT_CONTRACT}

His current picture:
${context || '(unavailable)'}

${consulted ? `${consultedBrief(consulted.by, consulted.question)}\n\nThe question: ${question}` : `${talkPrefs ? `${talkPrefs}\n\n` : ''}${spoken ? `${LEADER_SPEAK_FIRST}\n\n` : ''}${TURN_TAKING}\n\nHayden says: ${question}`}`;
}

const LEADER_TURN_REMINDER = `[Standing reminder: when he shares a struggle, a win, or reports an old struggle handled, end your reply with ONE typed line, EXACTLY this JSON form on its own final line: REFLECT {"struggles":["…"],"working":["…"],"resolved":["…"]} — only the keys that apply, his words tightened. Prose after REFLECT does not work; only the JSON object is machine-readable. It updates your standing profile of him and steers the daily idea and the weekly research. Ground advice in his vault concepts and named sources; concrete and small beats grand. SPEAK IT, DO NOT WRITE IT: no markdown, no [[wikilinks]], no parenthetical asides — he HEARS this. KEEP THE RUNNING GLASS FED: a VIS {…} line on its own before each movement of your reply, as turn one set out (kinds: key, steps, image, media, metric, bars, list). Any reply longer than about three sentences carries at least one — a long spoken answer with nothing on screen is exactly what he asked us to fix. PUSHING BACK: VIS {"stance":"contest"} on its own line immediately before each sentence that disagrees with, or advises against, what he proposed or asked to do; never before your reasons, bad news or a missed target, and say the disagreement in words too. ${consultReminder('leader')}]`;

// One decision here differs from Coach on purpose: a REFLECT parse failure
// updates NOTHING and says so in the reply — his struggles are steering
// data, and a silently dropped reflection would quietly starve the research
// run of exactly the thing he told us mattered.
//
// `consulted`: another agent is asking the Leader (lib/consult.js) — a fresh
// session that answers that agent and writes nothing (no REFLECT: those are
// his words, and a consulting agent's question is not him speaking).
// `spoken` (5 Dec 2026): he will HEAR this answer (Nova's door, spoken: true):
// one effort step under his board and a plain sentence before any VIS line
// (leaderTurnEffort, LEADER_SPEAK_FIRST). The Leader page never sets it.
export function startAskLeader(cwd, { question, context, sessionId, consulted = null, keep = false, spoken = false }) {
  assertLaneOn('leader-chat');
  const heard = !consulted && spoken === true;
  const jobId = randomUUID().slice(0, 8);
  // THE LANE GUARD (lib/askSession.js): an id recorded for Nova or the Coach
  // is never resumed here. The turn opens a fresh Leader session, and its
  // context is assembled below because the caller only sent a live line.
  let ownGuard = { sessionId, reason: null };
  if (!consulted && sessionId) {
    ownGuard = sessionOwnerGuard(sessionId, 'leader');
    if (!ownGuard.reason && conversationGone(cwd, sessionId)) ownGuard = { sessionId: null, reason: GONE_REASON };
    if (ownGuard.reason) console.log(`leader: fresh session — ${ownGuard.reason}`);
  }
  const refused = !!ownGuard.reason;
  if (refused) sessionId = null;
  const claim = consulted?.claim || null;
  const isNewSession = consulted ? !claim?.resume : !sessionId;
  const effectiveSessionId = (consulted ? claim?.sessionId : sessionId) || randomUUID();
  // a resumed spoken turn takes its kept process's effort when that is the
  // board's or the step's (leaderTurnEffort); the receipt reads job.effort
  const live = heard && !isNewSession ? liveEffort('leader', effectiveSessionId, modelFor('leader-chat')) : null;
  const effort = leaderTurnEffort({ board: effortFor('leader-chat'), spoken: heard, consulted: !!consulted, live });
  const job = { id: jobId, status: 'running', result: null, error: null, effort };
  jobs.set(jobId, job);
  if (!consulted) attachVisuals(job, { vaultPath: cwd });   // the glass starts fetching as he is answered
  const kind = consulted ? 'consult-leader' : 'leader';

  const args = [
    '-p', '--input-format', 'stream-json',
    '--permission-mode', 'bypassPermissions',
    '--allowedTools', 'Read Grep Glob WebSearch WebFetch',
    '--disallowedTools', COACH_DISALLOWED,
    '--strict-mcp-config',
    '--output-format', 'stream-json',
    '--include-partial-messages',
    '--verbose',
    // pinned, like every lane — opus by default, changeable in Settings
    '--model', modelFor('leader-chat'),
    // medium by default, low when consulted (18 Oct 2026), one step under
    // the board when spoken (leaderTurnEffort, 5 Dec 2026)
    ...effortFlag(effort),
  ];
  args.push(isNewSession ? '--session-id' : '--resume', effectiveSessionId);
  const resumeArgs = [...args.slice(0, -2), '--resume', effectiveSessionId];

  // The Leader consults like everyone else: when he needs more support or
  // research it asks the Researcher, the Librarian, or anyone, and answers
  // from what they found (lib/consult.js).
  const ctl = openConsult({
    from: 'leader', question, vaultPath: cwd, job,
    chain: consulted?.chain || [], ledger: consulted?.ledger || null, answeringTo: consulted?.by || null,
  });
  const finishTurn = async (incoming, turnJob) => {
    const step = await consultStep(ctl, incoming, turnJob, 'the Leader',
      (text) => warmTurn({ kind, sessionId: effectiveSessionId, cwd, args: resumeArgs, text, job: turnJob, finishTurn }));
    if (!step) return;
    if (consulted) return finishConsulted(cwd, step.text, turnJob, { question, ctl, sessionId: effectiveSessionId, kind, keepWarm: !!claim?.shared });
    const replyText = step.text;
    try {
      // THE DOCUMENTS, FIRST — before REFLECT ever sees this text.
      const filed = await fileArtifacts(cwd, replyText, { agent: 'leader', question });
      const ruled = takeRules(filed.text);   // a lasting rule he set (lib/corrections.js)
      filed.text = ruled.text;
      const keptRules = await keepRules(cwd, ruled.rules, { said: question, agent: 'leader' });
      const { parseLeaderReflect, applyLeaderReflection } = await import('./leader.js');
      const fold = foldReply(filed.text, { budget: spokenBudget(question) });
      const { cleanText, reflect, parseError } = parseLeaderReflect(fold.said);
      let text = cleanText;
      let reflected = null;
      if (reflect) {
        try {
          const applied = await applyLeaderReflection(reflect);
          reflected = {
            struggles: reflect.struggles.length,
            working: reflect.working.length,
            resolved: reflect.resolved.length,
            // the receipt that takes it back, so the screen can put Undo
            // where it happened (it was filed and then dropped here until
            // mockup 124)
            receiptId: applied?.receiptId || null,
          };
        } catch (e) {
          text += `\n\n(I heard that, but saving it to your profile failed: ${e.message})`;
        }
      } else if (parseError) {
        text += `\n\n(I tried to note that in your profile but ${parseError} — tell me again and I'll get it down.)`;
      }
      text = withRules(text, keptRules);
      turnJob.result = { text: ctl.finalText(text), more: fold.held, sessionId: effectiveSessionId, reflected, ...(keptRules.length ? { rules: keptRules } : {}), artifacts: filed.artifacts, consult: ctl.roster.length ? ctl.roster : null };
      // KEPT, ON THE LEADER'S OWN DOOR (Blend 1): the reply as he will read
      // it, with whom it asked, so it survives a reload and can be marked
      // seen. Before the job is ready, so the page's next read has it.
      if (keep) {
        try {
          const { appendThread } = await import('./leaderThread.js');
          const kept = await appendThread({ who: 'leader', text: turnJob.result.text, sessionId: effectiveSessionId, consult: ctl.trimmed() });
          turnJob.result.threadId = kept.id;
        } catch { /* the answer still reaches him; only the keeping failed */ }
      }
      turnJob.status = 'ready';
    } catch (e) {
      turnJob.status = 'error';
      turnJob.error = e.message;
    }
  };

  // HIS PLAYBOOKS: a trigger he hit word for word is put in the turn; and the
  // shelf of titles is given once a conversation, whatever he said, because
  // dealing with people is the Leader's whole subject (lib/playbookShelf.js)
  const pb = consulted ? { block: '', titles: [] } : playbookTurn({ text: question, agent: 'leader', vaultPath: cwd, turnId: jobId });
  labelPlaybooks(job, pb.titles);
  const books = [pb.block, shelfForTurn({ text: question, agent: 'leader', vaultPath: cwd, sessionId: effectiveSessionId, force: true }), consulted ? '' : correctionBlock(question)].filter(Boolean).join('\n\n');

  const send = (ctx) => warmTurn({
    kind,
    sessionId: effectiveSessionId,
    cwd,
    args,
    text: isNewSession ? buildLeaderPrompt({ question: turnWords(question, books), context: ctx, consulted, talkPrefs: consulted ? '' : talkPrefsBlock(cwd), spoken: heard })
      : consulted ? consultedResumeText(consulted, question) : `${LEADER_TURN_REMINDER}\n\n${heard ? `${LEADER_SPEAK_FIRST}\n\n` : ''}${turnWords(question, books)}`,
    job,
    finishTurn,
  });
  if (refused && !context) {
    import('./leader.js').then(({ buildLeaderChatContext }) => buildLeaderChatContext(cwd)).catch(() => '').then((ctx) => send(ctx || ''))
      .catch((e) => { job.status = 'error'; job.error = e.message; });
  } else send(context);

  return jobId;
}

/* ------------------------------- Practice ---------------------------------- */

// THE SCENE PARTNER. Same warm-session shape as the Leader, with three
// deliberate differences: it reads the vault but never the web (a scene is a
// rehearsal, not research), it never touches the glass (nothing may appear on
// screen mid-scene but the scene), and every word of parsing and writing lives
// in practiceLane.js — this function only carries the turn.
export function startAskPractice(cwd, { text, sessionId, resume = false, mode = 'scene' }) {
  assertLaneOn('practice-chat');
  const jobId = randomUUID().slice(0, 8);
  const effectiveSessionId = sessionId || randomUUID();
  const job = { id: jobId, status: 'running', result: null, error: null };
  jobs.set(jobId, job);

  const args = [
    '-p', '--input-format', 'stream-json',
    '--permission-mode', 'bypassPermissions',
    '--allowedTools', 'Read Grep Glob',
    '--disallowedTools', `${COACH_DISALLOWED},WebFetch,WebSearch`,
    '--strict-mcp-config',
    '--output-format', 'stream-json',
    '--include-partial-messages',
    '--verbose',
    '--model', modelFor('practice-chat'),
    ...effortArgs('practice-chat'),
    resume ? '--resume' : '--session-id', effectiveSessionId,
  ];

  const finishTurn = async (replyText, turnJob) => {
    try {
      const { finishPracticeTurn } = await import('./practiceLane.js');
      turnJob.result = await finishPracticeTurn(replyText, { vaultPath: cwd, sessionId: effectiveSessionId, mode });
      turnJob.status = 'ready';
    } catch (e) {
      turnJob.status = 'error';
      turnJob.error = e.message;
    }
  };

  warmTurn({ kind: 'practice', sessionId: effectiveSessionId, cwd, args, text, job, finishTurn });
  return jobId;
}

// Quick Session — the Coach designs a one-off, time-boxed workout for days
// outside the program. Same read-only boundary; the output is a typed JSON
// plan the client loads into the normal session editor, so logging, editing,
// receipts, and history all work exactly like a programmed session.
export function buildQuickSessionPrompt({ minutes, note, context = '' }) {
  return `${NOVA_LENS}

You are Nova's Coach designing an IMPROMPTU session for Hayden — a one-off workout for a day outside his normal program. He has ${minutes} minutes${note ? ` and says: "${note}"` : ''}.

Design rules (think like a real coach):
- Fit the time box honestly: warm-up included in the budget, ~2-3 min per working set with rests. ${minutes} minutes ≈ ${Math.max(3, Math.round(minutes / 8))}-${Math.max(4, Math.round(minutes / 6))} working exercises.
- Serve his stated goals and RESPECT the week's context below — don't hammer what yesterday's session hammered or steal tomorrow's scheduled work; fill the gap the program leaves.
- Work AROUND any active injury or limitation listed below — never prescribe into pain; name the substitution and say it is because of the injury.
- If the deload signal says YES or the block is a deload week, design LIGHT and say so in the rationale.
- Prefer exercises FROM HIS LIBRARY (exact names below) so his history and prefills attach; only invent an exercise if the library truly lacks the pattern.
- Give concrete prescriptions: sets × reps and a weight hint from his logged numbers where the library has history ("~80kg — last time 80×8"), or "start light" where it doesn't.
- One line of rationale: why THIS session today, tied to goals/recovery/context.

Hayden's picture (computed just now):
${context || '(unavailable)'}

Output ONLY a JSON object: {"name": "Short Session Name", "rationale": "one sentence", "exercises": [{"name": "Exact Library Name or new name", "sets": 3, "reps": 10, "weightHint": "~80kg" }]}. No code fences, no commentary.`;
}

export function startQuickSession(cwd, { minutes, note, context }) {
  assertLaneOn('quick-session');
  const jobId = randomUUID().slice(0, 8);
  const job = { id: jobId, status: 'running', result: null, error: null };
  jobs.set(jobId, job);

  const child = spawn(CLAUDE_BIN, [
    '-p', buildQuickSessionPrompt({ minutes, note, context }),
    '--permission-mode', 'bypassPermissions',
    '--allowedTools', 'Read Grep Glob',
    '--disallowedTools', BREAKER_DISALLOWED,
    '--strict-mcp-config',
    '--output-format', 'json',
    '--model', modelFor('quick-session'), // was unpinned until the model board
    ...effortArgs('quick-session'),
    '--session-id', randomUUID(),
  ], { cwd, stdio: ['ignore', 'pipe', 'pipe'] });

  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (d) => { stdout += d; });
  child.stderr.on('data', (d) => { stderr += d; });
  child.on('close', (code) => {
    try {
      const outer = parseEnvelope(stdout, { lane: 'quick-session', code, stderr });
      const text = (outer.result || '').trim();
      const jsonMatch = firstBalancedObjectMatch(text);
      if (!jsonMatch) throw new Error(text.slice(0, 200) || 'no JSON in plan response');
      job.result = { plan: parseModelJson(jsonMatch[0]) };
      job.status = 'ready';
    } catch (e) {
      job.status = 'error';
      job.error = code !== 0 && !(stdout || '').trim() ? (stderr.trim() || `claude exited with code ${code}`) : e.message;
    }
  });
  child.on('error', (err) => {
    job.status = 'error';
    job.error = err.message;
  });

  return jobId;
}

// The Sparring loop's Breaker: an isolated, READ-ONLY session that tries to
// break what the Builder (the normal chat) just shipped. Edit/Write join the
// disallowed list, so the separation of duties is structural — the Breaker
// proves weaknesses; only the Builder can fix them. Fresh session every time
// (no --resume): the Breaker judges the work cold, like a reviewer should.
const BREAKER_DISALLOWED = DISALLOWED_TOOLS + ',Edit,Write';

// The repository's own record of the newest work — deterministic, cheap,
// and the actual definition of "recent": uncommitted changes by file, and
// the last commit's subject. Nothing for a vault workspace (no .git).
export function repoFocus(cwd) {
  try {
    if (!cwd || !existsSync(path.join(cwd, '.git'))) return '';
    const opts = { cwd, encoding: 'utf8', timeout: 4000, stdio: ['ignore', 'pipe', 'ignore'] };
    const subject = execSync('git log -1 --format=%s', opts).trim();
    const stat = execSync('git diff --stat HEAD', opts).trim();
    const bits = [];
    if (subject) bits.push(`Last commit: "${subject}".`);
    bits.push(stat ? `Uncommitted changes (git diff --stat HEAD):\n${stat.slice(0, 1200)}` : 'No uncommitted changes — attack the last commit.');
    return bits.join('\n');
  } catch { return ''; }
}

export function startBreaker(cwd, { focus }) {
  assertLaneOn('breaker');
  const jobId = randomUUID().slice(0, 8);
  const job = { id: jobId, status: 'running', result: null, error: null, startedAt: Date.now() };
  jobs.set(jobId, job);

  const prompt = `You are the BREAKER in a builder/breaker sparring loop over this workspace. Your job is adversarial review: find what is genuinely broken, fragile, or wrong — then STOP. You cannot edit anything (your tools are read-only by design); the builder is the only one who can fix what you find.

${focus ? `The builder says the recent work to attack is: ${focus}` : 'No specific focus was given — inspect the most recently modified files and attack the newest work.'}
${(() => { const r = repoFocus(cwd); return r ? `\nThe repository's own record of the newest work:\n${r}` : ''; })()}

Method: read the relevant code carefully. Hunt for concrete failures — logic errors, unhandled edge cases, broken contracts between modules, regressions, data-loss risks. Trace real inputs through the code rather than pattern-matching on style. Do not report style nits, hypotheticals you couldn't trace, or praise.

Report format: a short verdict line, then a numbered list of findings — each with the file:line, what breaks, and the concrete input/state that triggers it. If you genuinely find nothing after a real attempt, say exactly that and note what you checked. Plain text, no markdown headers.`;

  const child = spawn(CLAUDE_BIN, [
    '-p', prompt,
    '--permission-mode', 'bypassPermissions',
    '--allowedTools', 'Read Grep Glob',
    '--disallowedTools', BREAKER_DISALLOWED,
    '--strict-mcp-config',
    '--output-format', 'json',
    '--model', modelFor('breaker'), // was unpinned until the model board
    ...effortArgs('breaker'),
    '--session-id', randomUUID(), // fresh session every time — the Breaker judges cold
  ], { cwd, stdio: ['ignore', 'pipe', 'pipe'] }); // stdin closed — the CLI otherwise waits on the open pipe

  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (d) => { stdout += d; });
  child.stderr.on('data', (d) => { stderr += d; });
  child.on('close', (code) => {
    try {
      // Prefer the CLI's own structured message even on a nonzero exit —
      // budget stops land there, with only noise on stderr.
      const outer = parseEnvelope(stdout, { lane: 'breaker', code, stderr });
      const replyText = (outer.result || '').trim();
      if (!replyText) throw new Error('Empty response');
      job.result = { text: replyText, startedAt: job.startedAt, endedAt: Date.now() };
      job.status = 'ready';
    } catch (e) {
      job.status = 'error';
      job.error = code !== 0 && !(stdout || '').trim() ? (stderr.trim() || `claude exited with code ${code}`) : e.message;
    }
  });
  child.on('error', (err) => {
    job.status = 'error';
    job.error = err.message;
  });

  return jobId;
}

// PROJECT INTAKE (29 Oct 2026, PROJECTS-PLAN §1). One conversational turn of
// the questions that start a project, on the same warm pool as Ask Nova
// (warmTurn: turn one opens the session, later turns resume it). No vault
// tools at all: what a project may read is named in its brief and handed in
// by code later, never discovered. `finish(reply, job, again)` is
// lib/projectIntake.js's: it parses the BRIEF line, files the card, or sends
// the validator's errors back into this same session with `again(text)`.
function intakeArgs(sessionId, isNew) {
  return [
    '-p', '--input-format', 'stream-json',
    '--permission-mode', 'bypassPermissions',
    '--allowedTools', '',
    '--disallowedTools', `${BREAKER_DISALLOWED},Read,Grep,Glob`,
    '--strict-mcp-config',
    '--output-format', 'stream-json',
    '--include-partial-messages',
    '--verbose',
    '--model', modelFor('project-intake'),
    ...effortArgs('project-intake'),
    isNew ? '--session-id' : '--resume', sessionId,
  ];
}

export function startProjectIntakeTurn(cwd, { text, sessionId = null, finish }) {
  assertLaneOn('project-intake');
  const jobId = randomUUID().slice(0, 8);
  const isNew = !sessionId;
  const sid = sessionId || randomUUID();
  const job = { id: jobId, status: 'running', result: null, error: null, sessionId: sid, lane: 'project-intake' };
  jobs.set(jobId, job);
  const finishTurn = async (reply, turnJob) => {
    const again = (next) => warmTurn({ kind: 'project-intake', sessionId: sid, cwd, args: intakeArgs(sid, false), text: next, job: turnJob, finishTurn });
    await finish(reply, turnJob, again, sid);
  };
  // `text` may be a function (lib/projectIntake.js): his words carried a link,
  // and code reads it first. The poll shows the stage; a read that throws
  // still runs the turn, on his words, so he is never left without a reply.
  if (typeof text === 'function') {
    job.stage = 'reading your link';
    Promise.resolve().then(text).catch(() => null).then((t) => {
      job.stage = null;
      if (job.status !== 'running') return;
      if (!t) { job.status = 'error'; job.error = 'the turn could not be put together after reading your link'; return; }
      warmTurn({ kind: 'project-intake', sessionId: sid, cwd, args: intakeArgs(sid, isNew), text: t, job, finishTurn });
    });
    return { jobId, sessionId: sid };
  }
  warmTurn({ kind: 'project-intake', sessionId: sid, cwd, args: intakeArgs(sid, isNew), text, job, finishTurn });
  return { jobId, sessionId: sid };
}
