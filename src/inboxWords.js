// WHAT AN INBOX RECORD SAYS, WHOLE (28 Dec 2026). His words: "The descriptions
// for inbox items are also sometimes too vague or I can't open it further for
// more information at a glance."
//
// Measured the same day by running that morning's 34 cards back through the
// real view model. "Coach: I ran 9 checks over your program this week; 2 need
// a…" was the whole headline, and the card opened to nothing. A week plan
// opened to its own title. A research brief led with a line about one shop's
// price. "What this means" stopped mid-word. The record held the answer every
// time; the card never read it.
//
// So each kind says, from its own fields and by code:
//   title  the headline, a whole sentence, never cut
//   line   what is in it, when the headline does not already say
//   items  the few things it holds, one line each
//   reason why it is here, when the record's own reason is written for a machine
//   body   everything, as the markdown the reader sheet draws
// A field the record lacks is left out. Nothing here is invented, and nothing
// here calls a model. Shared by both idioms, tldr.js, plainMeaning.js and the
// server's agent context (server/lib/fleetContext.js).

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const cap1 = (s) => { const t = clean(s); return t ? t.charAt(0).toUpperCase() + t.slice(1) : ''; };
const n_ = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const baseName = (p) => String(p || '').split('/').pop().replace(/\.md$/i, '');

// what a nudge or an agent's name put in front of the sentence
export const withoutLeadIn = (s) => clean(s)
  .replace(/^(?:last time I'll raise it, sir|still open, sir):\s*/i, '')
  .replace(/^(?:Coach|Librarian|Fuel × training):\s*/i, '');

// whole sentences only, up to `max` characters and always at least one
export function sentences(text, { max = 320 } = {}) {
  const parts = clean(text).match(/[^.!?]+(?:[.!?]+(?=\s|$)|[.!?]+(?=\S)[^.!?]*)*[.!?]*["”’)\]]*/g) || [];
  let out = '';
  for (const p of parts) {
    const next = out ? `${out} ${p.trim()}` : p.trim();
    if (out && next.length > max) break;
    out = next;
  }
  return out;
}

const fired = (r) => (r.meta?.checks || []).filter((c) => c.status === 'fired');

function audit(r) {
  const checks = r.meta?.checks || [];
  if (!checks.length) return null;
  const hits = fired(r);
  const clear = checks.filter((c) => c.status === 'clear');
  const rest = checks.filter((c) => c.status !== 'fired' && c.status !== 'clear');
  const line = (c) => `- **${c.label}.** ${cap1(c.detail)}`;
  return {
    title: hits.length
      ? `Coach's weekly check of your program: ${n_(hits.length, 'thing')} to look at`
      : "Coach's weekly check of your program: nothing to change",
    line: hits.length ? '' : `All ${clear.length} checks that could be answered came back clean.`,
    items: hits.map((c) => `${c.label}${c.detail ? `: ${clean(c.detail)}` : ''}`),
    body: [
      hits.length ? `## To look at\n${hits.map(line).join('\n')}\n\nAnything worth changing arrives as its own card, with the change ready to make.` : '',
      clear.length ? `## Came back clean\n${clear.map(line).join('\n')}` : '',
      rest.length ? `## Could not be answered yet\n${rest.map(line).join('\n')}` : '',
    ].filter(Boolean).join('\n\n'),
  };
}

function readNext(r) {
  const c = baseName(clean(r.meta?.concept));
  if (!c) return null;
  const n = Number(r.meta?.sourceCount) || 0;
  return {
    title: `${c} comes up in ${n ? n_(n, 'source') : 'your sources'} you saved, and you have ${r.meta?.state === 'stub' ? 'only a placeholder page' : 'no page'} on it`,
    line: '', items: [], body: withoutLeadIn(r.text),
  };
}

function ranges(r) {
  const rows = r.rangesProposal?.rows || [];
  if (!rows.length) return null;
  const goal = rows.filter((x) => x.goal);
  const say = (x) => `${x.muscle}: ${x.low} to ${x.high} sets a week`;
  const row = (x) => `- **${x.muscle}, ${x.low} to ${x.high} sets a week.** ${clean(x.why)}`;
  const from = (r.rangesProposal.sources || []).map((s) => clean(s.title)).filter(Boolean);
  return {
    title: 'Set how many sets a week each muscle should get',
    line: '', items: goal.map(say),
    body: [
      clean(r.rangesProposal.summary),
      goal.length ? `## Your goal muscles\n${goal.map(row).join('\n')}` : '',
      rows.length > goal.length ? `## Everything else\n${rows.filter((x) => !x.goal).map(row).join('\n')}` : '',
      from.length ? `## Read from your notes\n${from.map((t) => `- ${t}`).join('\n')}` : '',
    ].filter(Boolean).join('\n\n'),
  };
}

function distill(r) {
  const p = r.decision?.payload || {};
  const pages = (p.paths || []).map(baseName).filter(Boolean);
  // the first paragraph is the account; the tables after it are for the reader
  const why = String(r.decision?.reason || '').split(/\n\s*\n|\n#/)[0];
  return {
    title: `Link your recent notes together: changes to ${n_(pages.length, 'page')}`,
    line: '', items: pages, reason: sentences(why),
    body: [clean(why), pages.length ? `## The pages it changes\n${pages.map((x) => `- ${x}`).join('\n')}` : ''].filter(Boolean).join('\n\n'),
  };
}

function repertoire(r) {
  const names = (r.repertoireTechniques || r.decision?.payload?.techniques || []).map((t) => clean(t.name)).filter(Boolean);
  if (!names.length) return null;
  return { title: `Add ${n_(names.length, 'speaking technique')} to your Repertoire`, line: '', items: names, body: r.decision?.payload?.body || '' };
}

function taste(r) {
  const lines = String(r.decision?.payload?.text || '').split('\n').map(clean).filter(Boolean);
  if (lines.length < 2) return null;
  const seen = Array.isArray(r.evidence) ? r.evidence : [];
  return {
    title: `What your wishlist says about your taste: ${n_(lines.length, 'line')}`,
    line: '', items: lines,
    body: lines.map((l, i) => { const names = (seen[i]?.names || []).map(clean).filter(Boolean); return `${l}${names.length ? `\n\n${names.map((x) => `- ${x}`).join('\n')}` : ''}`; }).join('\n\n'),
  };
}

function shoppingList(r) {
  const items = r.decision?.payload?.items || [];
  if (r.kind !== 'meal-prep' || !items.length) return null;
  const say = (i) => `${i.amount ? `${i.amount} ` : ''}${i.name}`;
  return {
    title: `${clean(r.decision?.title) || 'Meal prep'}: ${r.notice ? `${n_(items.length, 'thing')} to buy` : `put ${n_(items.length, 'thing')} on your shopping list`}`,
    line: '', items: [],
    body: [clean(r.decision?.reason), `## What goes on the list\n${items.map((i) => `- ${say(i)}`).join('\n')}`].filter(Boolean).join('\n\n'),
  };
}

const PHASE = { accumulation: 'building', intensification: 'heavier', deload: 'lighter', peak: 'peak' };
export function blockLine(p = {}) {
  const weeks = Number(p.lengthWeeks) || 0;
  const start = /^\d{4}-\d{2}-\d{2}$/.test(p.startedAt || '') ? new Date(`${p.startedAt}T12:00:00`).toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' }) : '';
  return `a ${weeks ? `${weeks}-week ` : ''}${PHASE[p.phase] || clean(p.phase)} block${start ? ` on ${start}` : ''}`.replace(/\s+/g, ' ');
}

// the words a Quieter-alerts card uses for the machine's three levels
const REACH = { now: 'straight away', next: 'as a card on your screen', later: 'in the Inbox only' };
export const ALERT_NAMES = { pocket: 'workout still open', 'calendar-soon': 'event starting soon' };
const alertName = (k) => ALERT_NAMES[k] || clean(String(k || '').replace(/[-_]+/g, ' '));

function alertTier(r) {
  const p = r.decision?.payload || {};
  if (!p.kind) return null;
  const m = /^(\d+) .* in (\d+) days, (\d+) acted on/.exec(clean(r.decision?.reason || r.text));
  return {
    title: `Make "${alertName(p.kind)}" alerts quieter${REACH[p.to] ? `: ${REACH[p.to]}` : ''}`, line: '', items: [], body: '',
    reason: m ? `You got ${m[1]} of these in ${m[2]} days and acted on ${Number(m[3]) || 'none'}.` : '',
  };
}

function pausedDeficit(r) {
  const p = r.decision?.payload || {};
  const kcal = Number(p.deficitKcal) || 0;
  // "Your recovery signal: HRV is down 13% …, a lighter session (…) protects the trend." → the reading alone
  const m = /recovery signal:\s*(.+?)(?:,\s*a lighter session|\.\s|\.?$)/i.exec(clean(String(p.body || '').split('\n')[0]));
  return {
    title: `Eat ${kcal ? `${kcal} kcal` : ''} more a day until your recovery is steady?`.replace(/\s+/g, ' '),
    line: '', items: [], reason: m ? `${cap1(m[1])}.` : '', body: p.body || '',
  };
}

// "**Data stores.** [alert] 47 filed records…" → { label, status, detail }
function guardian(r) {
  const text = String(r.decision?.payload?.text || '');
  const checks = [...text.matchAll(/^\*\*(.+?)\.\*\*\s*\[(\w+)\]\s*(.*)$/gm)].map((m) => ({ label: m[1], status: m[2], detail: clean(m[3]) }));
  if (!checks.length) return null;
  const bad = checks.filter((c) => c.status !== 'ok');
  const row = (c) => `- **${c.label}.** ${c.detail}`;
  return {
    title: bad.length ? `Nova's monthly self-check: ${n_(bad.length, 'thing')} to look at` : "Nova's monthly self-check: everything is fine",
    line: '', items: bad.map((c) => `${c.label}: ${c.detail}`),
    body: [bad.length ? `## To look at\n${bad.map(row).join('\n')}` : '', bad.length < checks.length ? `## Fine\n${checks.filter((c) => c.status === 'ok').map(row).join('\n')}` : ''].filter(Boolean).join('\n\n'),
  };
}

function brainWeek(r) {
  const text = String(r.decision?.payload?.text || '');
  const pages = [...text.matchAll(/^- \[\[(.+?)\]\]\s*$/gm)].map((m) => baseName(m[1]));
  if (!pages.length) return null;
  return {
    title: `${n_(pages.length, 'page')} went into your notes this week`, line: '', items: pages,
    // a link reads as the page's name, which is what he would look for
    body: text.replace(/\[\[(?:[^\]]*\/)?([^\]]+)\]\]/g, '$1'),
  };
}

function weekPlan(r) {
  const p = r.decision?.payload || {};
  const text = String(p.text || '');
  const days = [...text.matchAll(/^## (\w+) .*\n\s*\n- \*\*Training:\*\* (.*)$/gm)].map((m) => ({ day: m[1], what: clean(m[2]) }));
  if (!days.length) return null;
  const train = days.filter((d) => !/^(?:active )?rest\b/i.test(d.what));
  const clash = (text.match(/\*\*Conflict:\*\*/g) || []).length;
  const from = clean(r.decision?.title).replace(/^Week plan\s*[—-]\s*/i, '');
  return {
    title: `Your week from ${from}: ${n_(train.length, 'training day')}${clash ? `, ${n_(clash, 'day')} with a clash` : ''}`,
    line: '', items: train.map((d) => `${d.day}: ${d.what}`), body: newsOf(text.replace(/^# .*$/m, ''), ''),
  };
}

// A markdown document whose first line repeats its title, or opens a paragraph
// with a bold label ("**The week.** You trained…"): neither is the news.
export function newsOf(body, title = '') {
  const same = (a, b) => clean(a).toLowerCase().replace(/[^a-z0-9]/g, '') === clean(b).toLowerCase().replace(/[^a-z0-9]/g, '');
  const kept = String(body || '').split('\n').filter((l, i) => !(i < 4 && same(l.replace(/^#+\s*/, ''), title)));
  return kept.join('\n').trim();
}

const BY_KIND = {
  'coach-audit': audit, 'read-next': readNext, distill, repertoire, taste, 'meal-prep': shoppingList,
  'paused-deficit': pausedDeficit, guardian, 'brain-week': brainWeek, 'week-plan': weekPlan,
  'fuel-cross': (r) => ({ title: sentences(withoutLeadIn(r.text), { max: 200 }), line: '', items: [], body: withoutLeadIn(r.text) }),
};
const BY_ROUTE = {
  'alert-tier': alertTier,
  'goal-target': ranges,
  // the lesson itself; "Coach: remember —" filled the row before it began
  'coach-learning': (r) => { const t = clean(r.decision?.payload?.insight); return t ? { title: cap1(t), line: '', items: [], body: cap1(t) } : null; },
  'training-block': (r) => ({ title: `Start ${blockLine(r.decision?.payload)}`, line: '', items: [], body: '' }),
};

/** { title, line, items, body } for a record that needs its own words, else null. Pure. */
export function inboxWords(r) {
  if (!r) return null;
  const make = BY_KIND[r.kind] || BY_ROUTE[r.decision?.route];
  return make ? make(r) : null;
}

/** Everything a record holds, as markdown for the reader. '' when a card already says it all. */
export function readableBody(r) {
  const w = inboxWords(r);
  if (w?.body) return w.body;
  const p = r?.decision?.payload || {};
  const own = p.body || (['journal', 'plan-note', 'idea-outline'].includes(r?.decision?.route) ? p.text : '');
  if (own) return newsOf(own, r.decision?.title);
  if (r?.kind === 'coach-program') {
    const why = clean(r.finding?.why);
    const from = (r.finding?.evidence || []).map((e) => clean(e.title)).filter(Boolean);
    return [withoutLeadIn(r.originalText || r.text), why && !clean(r.originalText || r.text).includes(why) ? why : '', from.length ? `## Read from\n${from.map((t) => `- ${t}`).join('\n')}` : ''].filter(Boolean).join('\n\n');
  }
  return '';
}

// the same words as plain lines, for the disclosures that print text as it is
export const unmark = (s) => String(s || '')
  .replace(/^#{1,6}\s+/gm, '')
  .replace(/\*\*([^*\n]+)\*\*/g, '$1')
  .replace(/\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, '$1')
  .replace(/^(\s*)[-*]\s+/gm, '$1• ');

// long enough, or listed enough, that the card alone cannot hold it
export const READ_MIN = 260;
export function canRead(r) {
  const b = readableBody(r);
  return b.length > READ_MIN || /^\s*[-*]\s/m.test(b);
}
