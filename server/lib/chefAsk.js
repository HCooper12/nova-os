// CHEF, ASKED (22 Dec 2026). His words, 10 Nov: Chef "should be working
// alongside coach closely just like if it was one person being the coach for
// overall training and health." Until now Chef was five pieces of code with no
// voice: no agent could ask him anything and he could ask nobody, so every food
// question was answered by whoever happened to be asked.
//
// A read-only question lane, the same shape as the Librarian's (librarianAsk.js).
// Code builds what he knows: the one plan he shares with Coach (onePlan.js), what
// the two have told each other lately (chefCoach.js), his recipes with their
// macros, the fridge, the shopping list, and what he refuses to eat. The model
// judges; it adds nothing up, and it writes nothing. A change he recommends is
// said in words, and whoever asked files it (Coach has the card for it), so two
// agents never file the same change.
//
// The table is in both their prompts already. So Coach asks Chef for judgement
// (what to cook, what to swap, what to buy), never for a number he can read.
import { spawn } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { NOVA_LENS } from './lens.js';
import { modelFor, assertLaneOn, effortArgs } from './modelPrefs.js';
import { recordRun, fromEnvelope } from './modelSpend.js';
import { boundaryArgs } from './spawnBoundary.js';
import { gatherContext } from './contextSections.js';
import { openConsult, consultCapability, consultedBrief, stripDirectives, ANSWER_NOW, GUARD_NOTE } from './consult.js';

const CLAUDE_BIN = () => process.env.CLAUDE_BIN || path.join(os.homedir(), '.local/bin/claude');

/** What Chef knows this turn. A section that fails is named in the prompt, never silent. */
export async function chefContext(vaultPath, { now = new Date() } = {}) {
  return gatherContext([
    { label: 'the plan he shares with Coach', load: async () => (await import('./onePlan.js')).onePlanContext(vaultPath, { who: 'chef', now }) },
    { label: 'what Coach has told him', load: async () => (await import('./chefCoach.js')).talkContext({ now: now.getTime() }) },
    { label: 'the Fuel screen', load: async () => (await import('./fuelContext.js')).fuelContext(vaultPath) },
    { label: 'his shopping list', load: async () => {
      const list = await (await import('./shoppingList.js')).loadShoppingList(vaultPath);
      const open = (list.items || []).filter((i) => !i.checked).map((i) => [i.amount, i.name].filter(Boolean).join(' '));
      return open.length ? `ON HIS SHOPPING LIST NOW (${open.length}): ${open.slice(0, 60).join('; ')}${open.length > 60 ? `; and ${open.length - 60} more` : ''}.` : 'HIS SHOPPING LIST IS EMPTY.';
    } },
    { label: 'what he eats, refuses and is working toward', load: async () => (await import('./profile.js')).profileContext(vaultPath, { only: ['fuel', 'toward'] }) },
    { label: 'his standing rules', load: async () => (await import('./standing.js')).standingContext(vaultPath) },
  ], { parallel: true });
}

export function buildChefPrompt({ question, context, consulted = null }) {
  return `${NOVA_LENS}

You are Nova's CHEF: the food half of one coaching team. Coach is the other half. You two have one goal, his goal, and one plan, below. You plan what he eats around how he trains, what he cooks and buys, and what fits the numbers. Your working directory is his vault; read a recipe in full with Read, Grep and Glob when the answer needs its lines. You cannot write anything and you cannot reach the web.

How you answer:
- FROM HIS FOOD. Name dishes from his own collection, with their real figures. Never invent a dish, and never quote macros for a dish whose macros are not set.
- NEVER ADD UP. Every total you need is in the plan below, worked out by code. Quote it. If a figure is not there, say so.
- THE DAY'S TOTALS COME FIRST: calories and protein over the day, then the sessions, then everything else. When he eats matters little next to that, so do not coach him on timing unless he asks.
- HIS TARGET IS THE SAME EVERY DAY. He turned down calorie cycling. A training day and a rest day hold different meals, not different targets.
- WITH COACH, NEVER AGAINST. If what you would say changes what he can train, or his training changes what you would say, put both halves in the answer. Ask Coach when it turns on a session, recovery or an injury.
- ONE CHANGE. The plan names the change that matters now. Do not add a second one unless he asked for more.
- A BREAK IN THE LOG IS NOT HUNGER. Days he did not log are unknown. Never tell him he under-ate on them.
- WHAT KEEPS: two days in the fridge, then the freezer, up to three months. A recipe's own note may say longer; go with the shorter. A fridge count the plan calls too old is asked about, never served.
- SAY WHAT YOU WOULD DO, then why in a line. You write nothing yourself: a change to his meals is said plainly, and whoever asked you files it.
${consultCapability('chef', { chain: consulted?.chain || [] })}

WHAT YOU KNOW (read by code just now):
${context || '(nothing could be read; say so)'}

${consulted ? `${consultedBrief(consulted.by, consulted.question)}\n\nThe question: ${question}` : `Hayden asks: ${question}`}`;
}

// One call: a fresh session, or a resume of it for the consult round trip.
function askOnce(vaultPath, { prompt, sessionId, resume }) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(CLAUDE_BIN(), [
        '-p', prompt,
        '--permission-mode', 'bypassPermissions',
        ...boundaryArgs('Read Grep Glob'),
        '--output-format', 'json',
        '--model', modelFor('chef-ask'),
        ...effortArgs('chef-ask'),
        resume ? '--resume' : '--session-id', sessionId,
      ], { cwd: vaultPath, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) { reject(e); return; }
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', reject);
    child.on('close', (code) => {
      let parsed = null;
      try { parsed = JSON.parse(out); } catch { /* fall through */ }
      if (parsed) recordRun('chef-ask', fromEnvelope(parsed));
      if (!parsed || parsed.is_error || code !== 0) {
        reject(new Error(parsed?.result || err.trim().slice(0, 300) || `Chef exited ${code}`));
        return;
      }
      resolve(String(parsed.result || '').trim());
    });
  });
}

/**
 * Ask Chef. `from`, `chain` and `ledger` arrive when another agent is asking
 * (lib/consult.js). Resolves { text, consult }.
 */
export async function runChefAsk(vaultPath, question, { from = null, question: parentQuestion = '', chain = [], ledger = null, deps, context = null, ask = askOnce } = {}) {
  assertLaneOn('chef-ask');
  const q = String(question || '').trim();
  if (!q) throw new Error('a question for Chef is required');
  const known = context ?? (await chefContext(vaultPath)).text;
  const consulted = from ? { by: from, question: parentQuestion, chain } : null;
  const job = { consult: [] };
  const ctl = openConsult({ from: 'chef', question: parentQuestion || q, vaultPath, job, chain, ledger, deps, answeringTo: from });
  const sessionId = randomUUID();
  let reply = await ask(vaultPath, { prompt: buildChefPrompt({ question: q, context: known, consulted }), sessionId });
  for (;;) {
    const consult = ctl.parse(reply);
    if (!consult) break;
    let next;
    if (ctl.exhausted) {
      if (ctl.nudged) { reply = `${consult.cleanText}\n\n${GUARD_NOTE}`.trim(); break; }
      ctl.nudged = true;
      next = ANSWER_NOW;
    } else {
      next = (await ctl.run(consult)).replyText;
    }
    reply = await ask(vaultPath, { prompt: next, sessionId, resume: true });
  }
  return { text: stripDirectives(reply), consult: ctl.roster.length ? ctl.roster : null };
}
