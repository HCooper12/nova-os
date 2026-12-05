// THE FOCUS CATALOGUE (mockup 124, approved 6 Dec 2026; the plan is
// design/LEADER-124-BUILD.md, decision 2).
//
// Sixteen focuses, four per strand, written from the research he approved
// (Kouzes and Posner, Project Oxygen, Edmondson, Goleman, Hill). It is code,
// and it is frozen, on purpose: a model never invents a focus. The daily line,
// the proposals and the look back all name a focus by its id, and code checks
// every id against this list before anything is written.
//
// His Practice pages stay what they were: rehearsal material and context.
// They are not focuses.

export const FOCUS_DAYS = 14;

// The four strands, in the mockup's order. The keys are the contract the
// client draws its hues from; the names are what he reads.
export const STRANDS = Object.freeze(['say', 'grow', 'steer', 'stand']);
export const STRAND_NAMES = Object.freeze({
  say: 'Communicating',
  grow: 'Developing people',
  steer: 'Setting direction',
  stand: 'Presence',
});

const row = (id, strand, title, about, seed, moves) => Object.freeze({
  id, strand, title, about, seed, moves: Object.freeze(moves.split('; ')),
});

export const CATALOGUE = Object.freeze([
  row('say-early', 'say', 'Say the hard thing early.', 'Raise a problem while it is still small.', "I'd rather raise this now while it is still small.", 'Name it in one sentence; Say why it matters; Ask what they see'),
  row('say-point', 'say', 'Point first, then the reasons.', 'Lead with the answer, then explain.', 'Here is the short version.', 'Answer first; One reason; Stop'),
  row('say-listen', 'say', 'Listen before you tell.', 'Understand their side before you give yours.', 'Tell me how you see it first.', 'Ask; Play it back; Then say yours'),
  row('say-feedback', 'say', 'Feedback both ways.', 'Specific and kind, and ask for it back.', 'Can I tell you one thing I noticed?', 'What I saw; What it did; Ask for theirs'),
  row('grow-ask', 'grow', 'Ask before you answer.', 'Let them find the answer before you give it.', 'What would you try first?', 'Ask what they think; Wait; Build on it'),
  row('grow-handover', 'grow', 'Hand it over and leave it there.', 'Give the whole job and do not take it back.', "It's yours. Tell me if you get stuck.", 'Say what done looks like; Hand over the decision; Check in once'),
  row('grow-notice', 'grow', 'Notice good work out loud.', 'Say exactly what someone did well.', 'The way you handled that was exactly right.', 'Name the thing; Say why it mattered'),
  row('grow-step', 'grow', 'Coach one step at a time.', 'Help with the next step, not the whole job.', "What's the next step you'd take?", 'Ask the next step; Let them take it; Talk it over after'),
  row('steer-heading', 'steer', 'Say where we are heading.', 'Give the team the one thing that matters most.', 'Here is the one thing that matters this week.', 'The goal; Why it matters; What it means for them'),
  row('steer-call', 'steer', 'Make the call.', 'Decide clearly when it is yours to decide.', "Here's what we'll do, and why.", 'Hear it out; Decide; Say why'),
  row('steer-loop', 'steer', 'Close the loop.', 'Check it happened and follow it through.', 'Did that get done? What got in the way?', 'Agree who and when; Check back; Thank or fix'),
  row('steer-hold', 'steer', 'Hold people to what they agreed.', 'Keep the standard without a fight.', 'We agreed on this. What happened?', 'Name the agreement; Ask what happened; Agree the fix'),
  row('stand-silence', 'stand', 'Let the silence work.', 'Pause instead of filling the gap.', 'Let me think about that for a second.', 'Pause; Breathe; Then answer'),
  row('stand-steady', 'stand', 'Stay steady when it heats up.', 'Keep your voice and pace calm under pressure.', "Let's slow down and sort this out.", 'Lower your voice; Name it; Next step'),
  row('stand-word', 'stand', 'Keep your word, small things too.', 'Do what you said, or say early that you can\'t.', "I said I'd get back to you. Here it is.", 'Note it; Do it; Or say early'),
  row('stand-safe', 'stand', 'Make it safe to speak up.', 'Thank people for bad news so they keep bringing it.', 'Thanks for telling me. What do you need?', 'Thank them; Ask; Stay calm'),
]);

const BY_ID = new Map(CATALOGUE.map((f) => [f.id, f]));
export const focusById = (id) => BY_ID.get(String(id || '')) || null;

// The first day's four proposals, one per strand, in this order (his pick in
// round six: the suggestion is Communicating's first focus).
export const DAY_ONE = Object.freeze(['say-early', 'grow-ask', 'steer-heading', 'stand-silence']);

// How he leads, in the look back: six styles (Goleman's six, in plain words).
// The model may only tag a try with one of these keys.
export const STYLES = Object.freeze({
  telling: 'Telling',
  pace: 'Setting the pace',
  coaching: 'Coaching',
  asking: 'Asking the team',
  vision: 'Vision',
  harmony: 'Keeping harmony',
});
export const STYLE_KEYS = Object.freeze(Object.keys(STYLES));

// The Leader's one-line reply after he taps how a try went. The daily line
// asks the model for three replies fitted to the line; these are what code
// says when it has none (an unusable reply, a failed call, a seeded line).
export const TRY_REPLIES = Object.freeze({
  landed: 'Good. Keep it in your pocket for the next one.',
  half: 'Half counts. Try it a little earlier next time.',
  flat: 'That is how it gets learned. Same line tomorrow.',
});

// Once a month he asks one person one question. These four, word for word;
// the route refuses any other question.
export const ASK_QUESTIONS = Object.freeze([
  'What is one thing I could do that would help you more?',
  'What is one thing I should keep doing?',
  'What is one thing I should stop doing?',
  'What would make it easier to tell you bad news?',
]);
