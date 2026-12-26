// THE SHELF: how an agent finds the playbook that fits (26 Dec 2026).
//
// A shelf of playbooks was woven into Wiki/Playbooks in November, and a month
// later not one had reached an answer. Three causes, measured that day:
//   - a trigger only fires on its exact words in order ("why is this turning
//     into a fight"), and nobody says a trigger. Replayed over every turn on
//     record the matcher fired once, and that once was wrong.
//   - the Leader, where a hard talk at work comes up, was never given them.
//   - picking by meaning does not work here. The local embedder scored a
//     sentence about food level with one about a hard conversation, so there
//     is no threshold between the two and none is used.
//
// So the split is the house one. CODE decides when he is talking about people
// (a word list, below; on his record it missed none of his questions to Nova
// about people and fired wrongly once in 160). The MODEL is
// handed the titles and opens the page that fits, or none. CODE then records
// the page from the CLI's own Read call, so "used" means opened, never claimed.
import path from 'node:path';
import { playbookIndex, logApplied, labelPlaybooks, PLAYBOOKS_DIR } from './playbooks.js';

// WHO, in his life, and WHAT goes wrong between people. One strong phrase is
// enough; otherwise it takes one of each. "Team" alone is not it, and neither
// is "back" or "press": the gym owns most of his sentences.
const PERSON = /\b(?:my|the|a|an|his|her|their|with|another|other|older|senior|store|duty|different)\s+(?:\w+\s+)?(?:boss|manager|managers|supervisor|co-?workers?|colleagues?|team|teams|staff|employees?|direct reports?|partner|girlfriend|boyfriend|wife|husband|mum|mom|dad|parents?|brother|sister|friends?|family|people|person|customers?)\b|\b(?:colleagues|coworkers|co-workers|people|someone|somebody|everyone at work)\b/i;
const BETWEEN = /\b(?:tell(?:ing)? (?:him|her|them|someone)|say(?:ing)? to|said to|talk(?:ing)? to|speak(?:ing)? (?:to|up)|ask(?:ing)? (?:him|her|them|someone)|(?:respond|reply)(?:ing)? to (?:him|her|them|someone|people|that person)|conversation|communicat\w*|feedback|criticis\w*|criticiz\w*|argu(?:e|ing|ment|ments)|disagree\w*|conflict|confront\w*|awkward|rude|respect\w*|boundar\w*|apolog\w*|defensive|upset|angry|yell\w*|ignor(?:e|es|ing) me|listen(?:s|ing)? to me|interrupt\w*|dislikes? me|(?:doesn'?t|don'?t) (?:like|respect|listen)|pressure|attitude|trust|persuade|convince|win (?:him|her|them) over|open(?:er|ers|ing line)|small talk|greet\w*|confiden\w*|agreeable|struggl\w*)\b/i;
const STRONG = /\b(?:assertive\w*|confrontation\w*|walked over|people.?pleas\w*|too agreeable|stand(?:ing)? up for (?:myself|yourself|himself)|difficult conversation|hard conversation|awkward conversation|tough conversation|passive.?aggressive|gaslight\w*|micromanag\w*|small talk|conversation (?:starter|opener)s?|openers? for|say(?:ing)? no to|set(?:ting)? (?:a )?boundar\w*|give (?:\w+ )?(?:direct |honest |better )?feedback|performance review|one.on.one with|talk(?:s|ing)? over me|come across (?:as )?(?:more |less |not )?(?:confident|assertive|rude|weak)|makes? me come across|beginning communication|start(?:ing)? (?:a )?conversations?)\b/i;

/** Is he talking about dealing with a person? Code, no model. */
export function peopleTalk(text) {
  const t = String(text || '').replace(/https?:\/\/\S+/g, ' ').replace(/[’‘]/g, "'");
  if (t.trim().split(/\s+/).length < 4) return false;
  return STRONG.test(t) || (PERSON.test(t) && BETWEEN.test(t));
}

const forAgent = (pb, agent) => pb.agents.includes('all') || pb.agents.includes(agent);
// What a title alone did not say: on the first real run "how do I open with my
// team" opened a check-in method for couples, with the small-talk page beside
// it. So each title carries the start of the page's own one-line purpose.
const PURPOSE_CHARS = 90;
function purposeOf(pb) {
  const s = String(pb.summary || '').replace(/\s+/g, ' ').trim();
  if (s.length <= PURPOSE_CHARS) return s.replace(/\.$/, '');
  return s.slice(0, s.lastIndexOf(' ', PURPOSE_CHARS)).replace(/[,;:]$/, '');
}
const nameOf = (pb) => pb.relPath.slice(PLAYBOOKS_DIR.length + 1).replace(/\.md$/, '');

/** The titles, as the model reads them. '' when he has none for this agent. */
export function shelfBlock(vaultPath, agent) {
  if (!vaultPath) return '';
  let items = [];
  try { items = playbookIndex(vaultPath).filter((p) => forAgent(p, agent)); } catch { return ''; }
  if (!items.length) return '';
  return `[HIS PLAYBOOKS. Methods for dealing with people that he has kept. Each line is a title, then what the page is for. If his situation fits one (his relationship to the person too: a method for a partner is not one for a team), Read that ONE page before you answer (two at most) and give him what it says for his case: the sentence to say, in words he would use, and when to say it. The page is ${PLAYBOOKS_DIR}/<title>.md. Name it once, plainly ("your playbook on feedback says..."). A playbook is one teacher's method, not proof. If none fits, open none and do not mention this list.
${items.map((p) => { const why = purposeOf(p); return `- ${nameOf(p)}${why ? `: ${why}` : ''}`; }).join('\n')}]`;
}

// ONCE PER CONVERSATION. The titles stay in the session after the first turn
// that needed them. In memory only: after a restart they are sent once more,
// which costs about three thousand tokens and loses nothing.
const shelved = new Map(); // sessionId -> time given
const SHELVED_MAX = 200;
export function _resetShelf() { shelved.clear(); }

export function shelfForTurn({ text, agent, vaultPath, sessionId, force = false }) {
  if (sessionId && shelved.has(sessionId)) return '';
  if (!force && !peopleTalk(text)) return '';
  const block = shelfBlock(vaultPath, agent);
  if (block && sessionId) {
    shelved.set(sessionId, Date.now());
    if (shelved.size > SHELVED_MAX) shelved.delete(shelved.keys().next().value);
  }
  return block;
}

/** A turn that failed never reached the conversation, so the shelf did not. */
export function forgetShelf(sessionId) { shelved.delete(sessionId); }

// THE PROOF IT IS USED: the CLI's own Read of a playbook page. Called from the
// stream for every file a turn opens; anything else is none of its business.
export function playbookOpened(job, filePath, { agent, turnId = null } = {}) {
  const p = String(filePath || '').split(path.sep).join('/');
  const at = p.lastIndexOf(`${PLAYBOOKS_DIR}/`);
  if (!job || at === -1 || !p.endsWith('.md')) return null;
  const title = p.slice(at + PLAYBOOKS_DIR.length + 1, -3);
  if (!title || title.includes('/')) return null;
  if (labelPlaybooks(job, [title])) logApplied([{ title }], { agent, turnId, how: 'opened' });
  return title;
}
