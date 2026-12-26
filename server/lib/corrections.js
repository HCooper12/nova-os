// CORRECT ONCE, WRITTEN DOWN (26 Dec 2026). The Standing Instructions page has
// existed since August, headed "rules Hayden has explicitly given Nova", and
// every rule on it had come from the weekly pattern scout. Not one was a thing
// he had said. Two causes: the instruction to propose a rule sat in turn one of
// a conversation that runs for weeks, and a reply may carry ONE proposal, so
// "fix this, and always do it that way" could only ever do the first half.
//
//   1. correctionCue: code reads his words. A lasting way of putting it ("from
//      now on", "always", "I prefer") or a repeated correction ("I already told
//      you") puts one reminder on THAT turn, after his question.
//   2. takeRules: the rule line travels beside any other proposal, for Nova,
//      Coach and the Leader alike, and is taken out before the reply is folded,
//      read or spoken.
//   3. keepRules: a rule he put in lasting words, whose words are his, IS his
//      yes: it is filed at once with Undo. Anything the model inferred waits
//      for one. Code decides which, never the model.
import { randomUUID } from 'node:crypto';

// "Always" and "never" are mostly about his life ("my parents always cooked"),
// so they count only in front of something Nova does, and not after a person.
const DOES = '(?:do|show|use|put|ask|give|tell|make|keep|check|include|start|send|say|call|set|add|round|leave|read|write|draft|file|move|change|remind|suggest|propose|mention|bring|open|answer|talk|speak|count|log|plan|schedule|assume|guess|repeat|end|finish|remove|swap|skip|wait|confirm|run|offer|treat|list)';
const LASTING = new RegExp(`\\b(?:from now on|going forward|in future|in the future|every (?:single )?time you|as a rule|make (?:it|that|this) a rule|(?:always|never(?: again| ever)?|don'?t ever) ${DOES}\\b|stop (?:telling|asking|showing|giving|saying|using|sending|calling|bringing|reminding|suggesting|putting|adding)|I(?:'d| would)? (?:always )?prefer (?:it |that |when |if )?(?:you|when|if)|I (?:don'?t )?(?:like|want) (?:it when )?you (?:to )?(?:always|never|telling|asking|calling|using))`, 'i');
const REPEATED = /\b(?:(?:I|I've|I have) (?:already )?(?:told|said)(?: this| that| it)? (?:to )?you (?:before|already|this|that)?|(?:I|I've|I have) already (?:told|said|asked|explained)|like I(?:'ve| have)? (?:already )?said|how many times (?:do|must|have|did) I|you (?:keep|kept) (?:doing|asking|saying|telling|bringing|getting|showing|giving|using)|not good enough|that(?:'s| is|'s| was|) ?(?:not|wasn'?t|isn'?t) what I (?:asked|meant|said|wanted)|you should have (?:been|asked|known|told|shown|done))\b/i;
// about him or his day, not about how Nova works: "I always train at six"
const ABOUT_HIM = /\b(?:I|we|he|she|they|people|everyone|my \w+)(?:'m|'ve| am| have| was| would)? (?:always|never)\b/i;
const MAX_RULES = 2;
export const RULE_MAX = 300;

/** 'lasting' | 'repeated' | null. Code, no model. */
export function correctionCue(text) {
  const t = String(text || '').replace(/https?:\/\/\S+/g, ' ').replace(/[’‘]/g, "'").replace(/\s+/g, ' ');
  if (REPEATED.test(t)) return 'repeated';
  if (LASTING.test(t.replace(new RegExp(ABOUT_HIM.source, 'gi'), ' '))) return 'lasting';
  return null;
}

export function correctionBlock(text) {
  const cue = correctionCue(text);
  if (!cue) return '';
  return `[HE MAY BE TELLING YOU HOW HE WANTS THINGS DONE FROM HERE ON. First do what he asked. Then, only if his words set a lasting way of working (and not just this one session, plan or answer), add this on its own final line, beside any other proposal or act line: PROPOSE {"kind":"preference","rule":"<one sentence, in his words, that any agent could follow next month without knowing this conversation>"}. ${cue === 'repeated' ? 'He is saying he has told you before, so own that in a few words, without explaining yourself. ' : ''}If it is only about now, write no such line. Say nothing about the rule itself: not that you drafted it, saved it, or need a yes. Code tells him what happened to it.]`;
}

// Every preference line in a reply, and the reply without them. Other PROPOSE
// lines are left exactly where they were for the lane's own parser.
export function takeRules(text) {
  const rules = [];
  const src = String(text || '');
  const cleaned = src.replace(/^[ \t]*PROPOSE\s+(\{.*\})[ \t]*(?:\n|$)/gm, (line, json) => {
    let p;
    try { p = JSON.parse(json); } catch { return line; }
    if (p?.kind !== 'preference') return line;
    const rule = String(p.rule || '').replace(/\s+/g, ' ').trim();
    if (rule) rules.push(rule);
    return '';
  });
  if (cleaned === src) return { text: src, rules };
  return { text: cleaned.replace(/\n{3,}/g, '\n\n').trim(), rules: rules.slice(0, MAX_RULES) };
}

const SMALL = new Set('a an and any are as at be but by do does for from has have he her him his how i if in into is it its me more my no not of on one or our out she should so than that the their them then there they this to up us use want wants was we when with you your always never every each time now nova hayden agent agents before after'.split(' '));
const stem = (w) => w.replace(/(?:ing|ies|es|ed|s)$/, '');
const words = (s) => [...new Set(String(s || '').toLowerCase().replace(/[’']/g, '').split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !SMALL.has(w)).map(stem))];

// Are the rule's words his? Half its meaningful words must be in what he said.
export function inHisWords(rule, said) {
  const r = words(rule);
  if (r.length < 2) return false;
  const have = new Set(words(said));
  return r.filter((w) => have.has(w)).length / r.length >= 0.5;
}

/** File what the reply carried. Returns [{ id, rule, kept }], never throws. */
export async function keepRules(vaultPath, rules, { said = '', source = 'voice', agent = 'nova' } = {}) {
  const out = [];
  if (!rules?.length) return out;
  const { createRecord } = await import('./inboxStore.js');
  const { fileDecision } = await import('./inbox.js');
  const { loadStanding } = await import('./standing.js');
  const known = await loadStanding(vaultPath).catch(() => []);
  for (const rule of rules) {
    try {
      if (rule.length > RULE_MAX) continue;
      if (known.some((k) => k.rule.toLowerCase() === rule.toLowerCase())) continue;
      const now = new Date().toISOString();
      const mine = correctionCue(said) === 'lasting' && inHisWords(rule, said);
      const decision = {
        route: 'preference',
        confidence: 'high',
        title: `Standing: ${rule.slice(0, 70)}${rule.length > 70 ? '…' : ''}`,
        reason: mine ? 'You said it, so every agent reads it from here on. Undo takes it off.' : 'A correction worth keeping. A yes puts it where every agent reads it.',
        payload: { rule, source },
      };
      const base = { id: randomUUID().slice(0, 8), text: String(said).slice(0, 300), source: 'voice', agent, createdAt: now, decision };
      if (mine) {
        const { destination, undo } = await fileDecision(vaultPath, decision, { source });
        await createRecord({ ...base, mode: 'auto', status: 'filed', auto: true, destination, undoData: undo, filedAt: now });
      } else await createRecord({ ...base, mode: 'review-all', status: 'pending' });
      out.push({ id: base.id, rule, kept: mine });
    } catch (e) { console.error('corrections: a rule was not kept:', e.message); }
  }
  return out;
}

/** The one sentence that tells him, written by code from what really happened. */
export function rulesLine(kept) {
  if (!kept?.length) return '';
  const done = kept.filter((k) => k.kept);
  if (done.length) return `I've written that down for every agent: ${done.map((k) => k.rule.replace(/[.\s]+$/, '')).join('; ')}.`;
  return 'I can hold every agent to that. It is in your Inbox for a yes.';
}

/** The reply with that sentence in it. A question he must answer stays last. */
export function withRules(text, kept) {
  const line = rulesLine(kept);
  const t = String(text || '').trim();
  if (!line) return text;
  return /\?\s*$/.test(t) ? `${line} ${t}` : `${t} ${line}`.trim();
}
