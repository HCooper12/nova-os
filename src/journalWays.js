// HELP WITH WRITING AN ENTRY (mockup 155, his words 31 Dec 2026: "I need
// support with how to go about writing the entry/entries"). Ways in, the steps
// of each, and the help while he writes. Plain code on the phone: his journal
// is private, so no model reads an answer to choose what comes next. Pure.
//
// A step: [heading in the entry, the question, how to answer it, a first line].

const back = (n, year) => ({ label: `Looking back on the ${n}`, tag: 'own', steps: [
  ['The chapter', `If this ${n} were a chapter, what is it called?`, 'Give it a name before you explain it.', 'It is called…'],
  ['What it asked of me', year ? 'What did this year ask of you that you did not feel ready for?' : `What was hardest this ${n}, and how did you meet it?`, 'Think of one day you wanted to avoid. What did you do?', 'I was not ready for…'],
  ['Most myself', 'When did you feel most like yourself, and furthest from it?', 'Where were you, and who was there?', 'I felt like me when…'],
  ['What changed', 'What do you see differently now?', year ? 'Something you believed in January that you no longer believe.' : 'Something you would have said differently at the start.', 'I used to think…'],
  ['What I am taking', 'What are you taking with you?', 'One sentence is enough.', 'What I am taking with me is…'],
] });

export const WAYS = {
  mind: { label: 'Something on my mind', sub: 'An event, a worry, a conversation', tag: 'own', steps: [
    ['What happened', 'What happened?', 'Tell it the way a camera would see it. Where were you, who was there, what was said?', 'It started when…'],
    ['What it stirred up', 'What did it stir up in you?', 'Name the feeling first. Then write what you told yourself about it.', 'What I told myself was…'],
    ['What it is about', 'What is this really about?', 'Small things hurt when they touch something that matters. What did it touch?', 'Underneath it, I think…'],
    ['What I will do with it', 'What do you want to do with it?', 'One thing to do, one thing to say, or permission to leave it here.', 'The next honest step is…'],
  ] },
  day: { label: 'My day', sub: 'A few minutes before bed', tag: 'own', steps: [
    ['A moment', 'Which moment from today is worth keeping?', 'Pick one, even a small one. Slow it down and put yourself back in it.', 'The moment I keep going back to…'],
    ['Gave and took', 'What gave you energy today, and what took it?', 'Be exact. A person, a task, an hour of the day.', 'I came alive when…'],
    ['What I noticed', 'What did you notice about yourself?', 'Something you did well, or something you would do differently.', 'I noticed that I…'],
    ['Left here', 'What are you leaving here tonight?', 'Write it down so you do not have to carry it to bed.', 'I am putting down…'],
  ] },
  choice: { label: 'A decision', sub: 'When you keep going round in circles', tag: 'own', steps: [
    ['The choice', 'What are you really choosing between?', 'Write each option as one plain sentence.', 'Either I…'],
    ['The fear', 'What are you afraid would happen?', 'Follow each fear one step further. And then what?', 'If I choose it and it goes wrong…'],
    ['A friend', 'What would you tell a friend with this exact choice?', 'Write it to them by name if that helps.', 'I would tell them…'],
    ['What I know', 'What do you already know?', 'You often know before you admit it. What is the smallest step that would test it?', 'I think I already know that…'],
  ] },
  deep: { label: 'A bigger question', sub: 'Slow, philosophical, no right answer', tag: 'deep', opener: true, steps: [
    ['First answer', '', 'Write your first answer fast, before you make it sound good.', 'My first answer is…'],
    ['Where it came from', 'Who taught you that?', 'A parent, a book, a hard year. Do you still agree with them?', 'I learned that from…'],
    ['Where it breaks', 'When has it not been true?', 'Find one real time your answer did not hold.', 'It was not true when…'],
    ['If I meant it', 'What would change this week if you meant it?', 'An idea you live by shows up in the calendar.', 'If I meant it, I would…'],
  ] },
  // HIS ASK (31 Dec 2026): prompted "as though I was talking" on a long-form
  // podcast. The opener is written fresh (lib/journalPrompt.js, kind host); the
  // follow-ups are the ones a good host always has ready.
  host: { label: 'An interview', sub: 'Questions like a good podcast host asks', tag: 'deep', opener: true, steps: [
    ['My answer', '', 'Say it the way you would say it out loud. The microphone on your keyboard works well here.', 'Honestly…'],
    ['A real example', 'Give me a real example.', 'One day, one place, one person. Leave out the general version.', 'There was this one day when…'],
    ['The price', 'What did that cost you?', 'Money, time, sleep, someone you love. Say the real price.', 'What nobody saw was…'],
    ['Why I am like that', 'Why do you think you are like that?', 'Go back further than this year if you need to.', 'I think it goes back to…'],
    ['For someone listening', 'Someone listening is in it right now. What do you tell them?', 'Talk to one person.', 'If that is you…'],
  ] },
  week: back('week'), month: back('month'), year: back('year', true),
};
export const DOORS = ['mind', 'day', 'choice', 'deep', 'host'];
export const SPANS = [['week', 'Week'], ['month', 'Month'], ['year', 'Year']];

export const OPENERS = {
  deep: ['What does it mean to live well?', 'What do you owe other people?', 'When is enough, enough?', 'What makes someone strong?', 'What would you do if nobody could ever know you did it?', 'Is it possible to change, or do you only become more yourself?', 'What do you worship, going by how you spend your days?', 'What is worth suffering for?', 'What is the difference between peace and giving up?', 'If you got everything you want, what problem would you still have?', 'What part of you are you still waiting for permission to be?', 'What do you know that you wish you did not?'],
  // used when the Mac cannot write one in time
  host: ['What do people get wrong about you that you have stopped correcting?', 'What are you good at that you secretly wish you did not have to be?', 'What is the thing you know you should do, and have been calling "complicated"?', 'Which of your habits is really a way of avoiding something?', 'When did you first learn that you had to earn it?', 'If I followed you with a camera for a week, what would I say you actually care about?', 'What have you been winning at that you do not even want?', 'What would the you of five years ago be disappointed by, and what would surprise them?'],
};

/** What he has said at step i: nothing, if it is only the first line offered. */
export function saidAt(way, ans, i) {
  const a = String(ans?.[i] || '').trim();
  return a && a !== WAYS[way].steps[i][3].replace('…', '').trim() ? a : '';
}
export const anySaid = (way, ans) => WAYS[way].steps.some((_, i) => saidAt(way, ans, i));

// HELP TO GO ON: his own words first, then the questions that fit any page.
const SAID = [
  [/\b(always|never|everyone|nobody)\b/i, 'When was it not true?'],
  [/\b(should|have to|supposed to)\b/i, 'Who says so?'],
  [/\b(stressed|stressful|anxious|overwhelmed|angry|annoyed|frustrated|sad|tired|flat|lost|happy|proud|good|bad|fine|weird|hard|busy)\b/i, 'What did that look like? Where in the day, where in your body?'],
  [/\b(they|he|she|people)\b/i, null, 'You wrote about someone else. What was your part in it?'],
  [/\bbecause\b/i, null, 'You gave a reason. What is the reason behind that one?'],
];
const GO = ['Read your last sentence. Is it true? Write the next one.', 'What have you left out so far?', 'Give one detail that nobody else would know.', 'If you had to say it in one plain sentence, what would it be?'];
export function hintsFor(text) {
  const out = [];
  for (const [re, ask, whole] of SAID) {
    const m = String(text || '').match(re);
    if (m) out.push(whole ? { text: whole } : { word: m[0], text: ask });
  }
  return [...out, ...GO.map((t) => ({ text: t }))];
}

/** Named by his own first sentence, so no two pages in Notion look the same. */
export function nameOf(text) {
  const first = String(text || '').trim().split(/(?<=[.!?])\s|\n/)[0].replace(/^#+\s*/, '').replace(/\.$/, '').trim();
  return first.length <= 56 ? first : `${first.slice(0, 56).replace(/\s+\S*$/, '')}…`;
}

export const NEXT_TIME = 'For next time';
/** The entry, as it is saved: his name for it, then each answer under its heading. */
export function composeEntry({ way, ans, name, line }) {
  const W = WAYS[way];
  const parts = W.steps.map((s, i) => [s[0], saidAt(way, ans, i)]).filter(([, t]) => t);
  if (!parts.length) return '';
  const title = String(name || '').replace(/\s+/g, ' ').trim() || nameOf(parts[0][1]);
  const out = [`### ${title}`, ...parts.flatMap(([h, t]) => (parts.length > 1 ? [`### ${h}`, t] : [t]))];
  const l = String(line || '').replace(/\s+/g, ' ').trim();
  if (l) out.push(`### ${NEXT_TIME}`, l);
  return out.join('\n\n');
}
/** The line he left himself in an entry, or ''. */
export const lineLeft = (words) => (String(words || '').match(/(?:^|\n)#{1,4} For next time\s*\n+([^\n]+)\s*$/) || [])[1]?.trim() || '';

// ---------------------------------------------------------------- kept on the phone
// Every keystroke is stored under its own `novaos.` key, so the iPhone app
// keeps a second copy (src/durable.js). Nothing here expires.
export const ROOM_KEY = 'novaos.journalRoom';
const store = () => (typeof localStorage !== 'undefined' ? localStorage : null);
export function readRoom(ls = store()) {
  try {
    const d = JSON.parse(ls.getItem(ROOM_KEY) || 'null');
    const all = {};
    for (const [k, v] of Object.entries(d?.all || {})) {
      if (WAYS[k] && Array.isArray(v?.ans)) all[k] = { ans: WAYS[k].steps.map((_, i) => String(v.ans[i] || '')), qi: Number.isInteger(v.qi) && v.qi >= 0 && v.qi < WAYS[k].steps.length ? v.qi : 0, opener: typeof v.opener === 'string' ? v.opener : '', name: typeof v.name === 'string' ? v.name : '', line: typeof v.line === 'string' ? v.line : '' };
    }
    return { all, turn: Number.isInteger(d?.turn) ? d.turn : 0 };
  } catch { return { all: {}, turn: 0 }; }
}
export function writeRoom(room, ls = store()) { try { ls.setItem(ROOM_KEY, JSON.stringify(room)); return true; } catch { return false; } }
export const unfinished = (all) => Object.keys(all || {}).filter((k) => WAYS[k] && anySaid(k, all[k].ans));
