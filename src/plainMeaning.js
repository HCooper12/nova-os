// WHAT THIS MEANS, IN PLAIN WORDS (1 Nov 2026). His words, after a screen
// recording: "sometimes I'm not able to actually open up the decision that
// needs to be made to view more information properly in Laymans terms so fix
// that."
//
// Every pending Inbox card opens to one or two short sentences that say what
// a yes would do, written by CODE from the record's own fields: never a model,
// never a number the record does not carry. Short sentences, everyday words
// (the plain-speech rule in server/lib/lens.js), sentence case, and none of
// the machine's words (no route names, no "payload", no "tier"). When a field
// is missing the sentence says less, never something invented; and the
// fallback, built from the card's own title and reason, is never blank.
//
// Pure: a record in, a string out. Shared by both idioms (valsInbox mkItem).

import { plain } from './tldr.js';
import { inboxWords, sentences, withoutLeadIn, blockLine, ALERT_NAMES } from './inboxWords.js';

const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const cap = (s) => { const t = String(s || '').trim(); return t ? t.charAt(0).toUpperCase() + t.slice(1) : ''; };
// lower-case a sentence's first letter to follow "Why:", but never a day,
// a month, "I" or an acronym ("Friday becomes Upper C", not "friday …")
const PROPER = /^(monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|may|june|july|august|september|october|november|december|i)\b/i;
const low1 = (s) => {
  const t = String(s || '').trim();
  if (!t || PROPER.test(t) || /^[A-Z]{2}/.test(t)) return t;
  return t.charAt(0).toLowerCase() + t.slice(1);
};
const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
// a sentence ends once: "…at 14" → "…at 14."
const stop = (s) => { const t = clean(s); return !t ? '' : /[.!?…]$/.test(t) ? t : `${t}.`; };
// the machine's prefix on a title ("Coach: ", "Librarian: ") is not his reading
const unprefix = (s) => clean(s).replace(/^[A-Z][\w ·&-]{1,24}:\s+/, '');
// third person written about him, turned to him
const toHim = (s) => clean(s).replace(/\bHayden's\b/g, 'your').replace(/\bhis\b/g, 'your').replace(/\bHis\b/g, 'Your').replace(/\bhim\b/g, 'you');
// a machine key read as words: "calendar-soon" → "calendar soon"
const words = (s) => clean(String(s || '').replace(/[-_]+/g, ' '));

// "your third triceps lift …" → " Why: your third triceps lift …."
function why(reason) {
  const r = toHim(reason).replace(/^approve\s*=\s*/i, '');
  return r ? ` Why: ${stop(low1(r))}` : '';
}

function repsText(lo, hi) {
  const a = Number(lo) || null;
  const b = Number(hi) || null;
  if (a && b && a !== b) return `${a} to ${b} reps`;
  if (a || b) return `${a || b} reps`;
  return '';
}

// "4 sets of 8 to 12 reps", or as much of it as the card carries
function dose(p) {
  const sets = Number(p.targetSets) || null;
  const reps = repsText(p.targetRepsLow, p.targetRepsHigh);
  if (sets && reps) return `${sets} set${sets === 1 ? '' : 's'} of ${reps}`;
  if (sets) return `${sets} set${sets === 1 ? '' : 's'}`;
  return reps;
}

const day = (name) => `your ${clean(name) || 'training'} day`;

function routineEdit(p, reason) {
  const where = day(p.routineName);
  const place = p.afterName ? ` It goes after ${clean(p.afterName)}.` : Number(p.position) === 1 ? ' It goes first.' : '';
  switch (p.action) {
    case 'create':
      return `Creates a new training day called ${clean(p.routineName) || 'a new day'}. The lifts the Coach wants in it are separate cards.`;
    case 'add': {
      const muscle = p.muscleGroup ? ` (${low1(p.muscleGroup)})` : '';
      const d = dose(p);
      return `Adds ${clean(p.addName) || 'a lift'}${muscle} to ${where}${d ? `: ${d}` : ''}.${place}${why(reason)}`;
    }
    case 'remove':
      return `Takes ${clean(p.removeName) || 'a lift'} out of ${where}.${why(reason)}`;
    case 'swap': {
      const d = dose(p);
      return `Swaps ${clean(p.removeName) || 'a lift'} for ${clean(p.addName) || 'another lift'} on ${where}${d ? `: ${d}` : ''}.${why(reason)}`;
    }
    case 'move':
      return `Moves ${clean(p.removeName) || 'a lift'} from ${day(p.fromRoutineName)} to ${where}.${place}${why(reason)}`;
    case 'reorder':
      return `Moves ${clean(p.removeName) || 'a lift'} to number ${Number(p.position) || '?'} on ${where}.${why(reason)}`;
    case 'targets': {
      const d = dose(p);
      return d
        ? `Changes ${clean(p.removeName) || 'a lift'} on ${where} to ${d}.${why(reason)}`
        : `Changes how ${clean(p.removeName) || 'a lift'} is done on ${where}.${why(reason)}`;
    }
    default:
      return '';
  }
}

function scheduleEdit(p, reason) {
  const d = WEEKDAYS.includes(String(p.day || '').toLowerCase()) ? cap(p.day) : 'That day';
  const was = clean(p.beforeName);
  const instead = was ? ` instead of ${was}` : '';
  if (!p.routineId) return `Makes ${d} a rest day${instead}.${why(reason)}`;
  if (p.routineId === 'active-rest') return `Makes ${d} an active rest day${instead}.${why(reason)}`;
  return `Makes ${d} your ${clean(p.routineName) || 'training'} day${instead}.${why(reason)}`;
}

// how an alert reaches him at each level (server/lib/alerts.js BY_PLACE)
const ALERT_REACH = {
  now: 'straight away, and it may speak',
  next: 'as a card on your screen',
  later: 'quietly, in your Inbox only',
};
function alertTier(p, r) {
  const what = ALERT_NAMES[p.kind] || words(p.kind) || 'these';
  const to = ALERT_REACH[p.to];
  const from = ALERT_REACH[p.from];
  const evidence = inboxWords(r)?.reason || clean(r.decision?.reason || r.text || '');
  const main = to
    ? `Your "${what}" alerts will reach you ${to}${from ? `, not ${from}` : ''}.`
    : `Changes how your "${what}" alerts reach you.`;
  return `${main}${evidence ? ` Why: ${stop(low1(evidence))}` : ''} You can undo it.`;
}

function project(route, p, r) {
  const name = clean(p.name || p.projectName || p.title);
  switch (route) {
    case 'project-create': return `Starts a new project${name ? ` called ${name}` : ''}, with its brief as a page in your vault.`;
    case 'project-stage': return `Moves ${name || 'the project'}${p.stage ? ` to the ${low1(words(p.stage))} stage` : ' to its next stage'}.`;
    case 'project-settings': return `Changes a setting on ${name || 'the project'}.`;
    case 'project-watch-note': return `Saves the notes from this video into ${name ? `the ${name} project` : 'the project'}, and nowhere else.`;
    case 'project-research': return `Keeps this research in ${name ? `the ${name} project` : 'the project'}'s folder.`;
    case 'project-watch-candidates': return `Watches the videos it found, one after another, for ${name || 'the project'} only.`;
    case 'project-job': return `Work a queued job did in ${name ? `the ${name} project` : 'the project'}'s own folder. Undo takes back only what that job changed.`;
    case 'project-answer': return p.fable ? `Lets this one job run on Fable, as ${name || 'the project'} is set to.` : `Sends your answer${p.answer ? ` ("${clean(p.answer)}")` : ''} to the job that stopped to ask, and it carries on.`;
    default: return r.decision?.title ? stop(unprefix(r.decision.title)) : '';
  }
}

function listOf(items) {
  const names = (Array.isArray(items) ? items : []).map((x) => clean(typeof x === 'string' ? x : x?.name || x?.text)).filter(Boolean);
  if (!names.length) return '';
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

function filing(route, p, r) {
  const t = clean(p.text || p.body || '');
  const short = sentences(plain(t), { max: 200 });
  switch (route) {
    case 'shopping': {
      const all = Array.isArray(p.items) ? p.items : [];
      if (all.length > 6) return `Adds ${all.length} things to your shopping list, starting with ${listOf(all.slice(0, 3))}. The whole list is in the full card, and you can undo it.`;
      const l = listOf(p.items); return l ? `Adds ${l} to your shopping list.` : 'Adds this to your shopping list.'; }
    case 'todo': { const l = listOf(p.items) || short; return l ? `Puts "${l}" on your to-do list.` : 'Puts this on your to-do list.'; }
    case 'journal':
      if (r.kind === 'leader-followup') {
        const q = clean(r.text);
        return `The Leader asked you a question${q ? `: "${q}"` : ''} A yes files the question in your journal. The Leader no longer asks about work, so there is nowhere else to answer it.`;
      }
      return short ? `Adds this to your journal: "${short}"` : 'Adds this to your journal.';
    case 'note': return `Saves a note in your vault${p.title ? ` called "${clean(p.title)}"` : ''}.`;
    case 'idea': return 'Adds this to your ideas.';
    case 'food': return `Logs this in today's food${p.name || p.description ? `: ${clean(p.name || p.description)}` : ''}.`;
    case 'calendar': return `Puts an event in your calendar${p.title ? `: ${clean(p.title)}` : ''}${p.calendarName ? `, in ${clean(p.calendarName)}` : ''}.`;
    case 'reminder': return `Sets a reminder${p.title || p.text ? `: ${clean(p.title || p.text)}` : ''}.`;
    case 'expense': return 'Adds this spend to your ledger.';
    case 'recipe': return `Saves a recipe to your recipe bank${p.title || p.name ? `: ${clean(p.title || p.name)}` : ''}.`;
    case 'stash': return `Keeps this link in your stash${p.category ? `, under ${clean(p.category)}` : ''}.`;
    default: return '';
  }
}

// A PROGRAM CARD, FROM THE FIX IT CARRIES (28 Dec 2026). It used to repeat the
// headline and stop at the 160th character, mid-word. What a yes does is in
// `fix`; a card with no fix changes nothing, and says so.
function programFix(r) {
  const f = r.finding || {};
  const fix = r.fix || {};
  const said = sentences(withoutLeadIn(r.originalText || r.text), { max: 420 });
  const where = f.routineName ? ` out of your ${clean(f.routineName)} day` : ' out of that day';
  switch (fix.action) {
    case 'drop': return `Takes ${clean(f.name) || 'this lift'}${where}. Why: ${said} You can undo it.`;
    case 'remap': return `Counts ${clean(f.name) || 'this lift'} as ${clean(fix.muscleGroup)}, for past sets too. Why: ${said} You can undo it.`;
    case 'tune': return `Keeps ${clean(fix.exerciseName) || 'this lift'} and changes how you do it: ${stop(fix.focus)} Why: ${said} You can undo it.`;
    case 'ops': case 'swap': case 'weighted-variant': {
      const change = clean(f.title);
      return `${change ? `Makes this change to your program: ${stop(change)}` : 'Changes your program.'}${f.why ? ` Why: ${stop(low1(clean(f.why)))}` : ` Why: ${said}`} You can undo it.`;
    }
    default: return `${said} A yes only says you have seen it. Nothing in your program changes.`;
  }
}

// what a yes does, for the routes that were falling through to a repeated title
function otherRoute(route, p, r) {
  switch (route) {
    case 'goal-target': {
      const rows = Object.entries(p.settings?.volumeRanges || {});
      if (!rows.length) return '';
      const goal = (r.rangesProposal?.rows || []).filter((x) => x.goal).length;
      const others = goal ? rows.length - goal : 0;
      return `Coach will judge each week of training against these numbers.${others > 0 ? ` Your ${goal} goal muscles come first; the other ${others} get lower numbers, which are in the full card.` : ''} No session changes today, and you can undo it.`;
    }
    case 'training-block': return `Starts ${blockLine(p)}.${p.deloadLastWeek && p.lengthWeeks ? ` Week ${p.lengthWeeks} is a lighter week.` : ''} You can undo it.`;
    case 'paused-deficit': return `Adds ${Number(p.deficitKcal) || 'your usual deficit in'} kcal to your daily target until your recovery reads steady, for at most ${p.maxDays || 7} days. It ends by itself.`;
    case 'earned-off': return 'Turns off the extra calories you earn from activity. Your base target stays the same.';
    case 'intake': return p.plan?.targetKcal ? `Changes your daily target to ${p.plan.targetKcal} kcal and ${p.plan.proteinG} g protein, from today on. Past days keep the target they had.` : '';
    case 'taste': return 'Adds these lines to the Taste section of About you. Every agent that picks or makes something for you reads it.';
    case 'repertoire': return `Adds ${(p.techniques || r.repertoireTechniques || []).length || 'these'} techniques to your Repertoire, and keeps the report as a note.`;
    case 'distill-apply': return `Changes ${(p.paths || []).length || 'some'} pages in your vault by adding links between them. A copy of each page is kept, so Undo puts them all back.`;
    case 'plan-note': return `Saves this as a page in your vault${p.relPath ? `, ${clean(p.relPath).replace(/\.md$/, '')}` : ''}. It changes no session and no event.`;
    case 'preference': return p.rule ? `Every agent will follow this from now on: "${clean(p.rule)}"` : '';
    case 'skill-backlog': return `Puts this on the list of things to build into Nova: "${clean(p.text)}"`;
    case 'agent-mode': return `Changes how this agent works, from ${clean(p.from)} to ${clean(p.to)}.${why(r.decision?.reason)}`;
    case 'coach-learning': return p.insight ? `Coach keeps this in mind from now on: "${clean(p.insight)}"` : '';
    default: return '';
  }
}

const RECEIPT = {
  guardian: "Nova's own check of itself, once a month: your files, its backups and its scheduled work. It goes in your journal.",
  'brain-week': 'A list of what was added to your notes this week. It goes in your journal.',
  'coach-audit': 'A record that Coach checked your program. Nothing here needs an answer; anything worth changing arrives as its own card.',
  'fuel-cross': 'Something Chef and Coach noticed in your food and training logs. They both use it. Nothing here needs an answer.',
};

export function plainMeaning(r) {
  if (!r) return '';
  const d = r.decision || {};
  const p = d.payload || {};
  const route = d.route;
  const reason = p.reason || d.reason || '';
  let s = '';
  if (RECEIPT[r.kind]) return RECEIPT[r.kind];
  if (r.kind === 'coach-program') return programFix(r);
  if (r.kind === 'read-next') {
    const c = clean(r.meta?.concept).split('/').pop();
    const n = Number(r.meta?.sourceCount) || 0;
    s = c
      ? `${c} keeps coming up in ${n ? `${n} of your sources` : 'your sources'}, and you have no page on it yet. A yes notes this as a reading gap; nothing is bought or written. "Research the books" asks the Researcher for the best book on it.`
      : '';
  } else if (otherRoute(route, p, r)) s = otherRoute(route, p, r);
  else if (route === 'routine-edit') s = routineEdit(p, reason);
  else if (route === 'schedule-edit') s = scheduleEdit(p, reason);
  else if (route === 'meal-plan') {
    const bits = (p.changes || []).map((c) => { const when = c.days && c.days !== 'every' ? ` on ${c.days} days` : ''; return c.op === 'skip' ? `leaves out ${c.slotLabel}${when}` : `makes ${c.slotLabel} ${clean(c.name)}${when}${c.was ? ` instead of ${clean(c.was)}` : ''}`; });
    s = bits.length ? `${stop(cap(bits.join(' and ')))}${p.effectLine ? ` ${clean(p.effectLine)}` : ''}${p.reason ? why(p.reason) : ''}` : '';
  } else if (route === 'alert-tier') s = alertTier(p, r);
  else if (/^project-/.test(route || '')) s = project(route, p, r);
  else if (route) s = filing(route, p, r);
  if (s) return s;
  // never blank: the card's own title and reason, in its words
  const title = unprefix(d.title || r.title || '') || sentences(withoutLeadIn(r.text));
  if (title) return `${stop(cap(toHim(title)))}${reason && clean(reason) !== title ? why(reason) : ''}`;
  return 'Nova has something here waiting for your yes or no.';
}
