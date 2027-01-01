// THE ONE SENTENCE THAT SAYS IT IS DONE (1 Jan 2027). His ask: the notice
// that tells him Nova has finished "should be done on a very cheap model that
// won't really waste any usage but it should also be context dependent".
//
// So the cheapest lane on the board writes one sentence, and code decides
// whether it may leave the Mac. A small model asked for a friendly line will
// sometimes name a person nobody mentioned or round a number it never saw, so
// checkDoneLine holds every capitalised word and every digit to the text the
// model was shown. Anything that fails, is late, or is switched off becomes a
// plain sentence written by code: the notice always goes, and is never fiction.

export const LINE_MAX = 160;
export const LINE_TIMEOUT_MS = 20_000; // the CLI run itself
export const LINE_RACE_MS = 25_000;    // everything, a local attempt included

const tidy = (s) => String(s || '').replace(/\s+/g, ' ').trim();
// titles on old records carry long dashes; a line to him does not
const plainDashes = (s) => s.replace(/\s*[—–]\s*/g, ', ');

function cutAtWord(s, max) {
  if (s.length <= max) return s;
  return `${s.slice(0, max - 1).replace(/\s+\S*$/, '').replace(/[\s,;:.]+$/, '')}…`;
}

// The client puts what is on his screen in front of his words for the model
// ("[On his screen right now … ]" and a blank line, App.jsx). That block is
// not what he asked, so it never reaches a notice or a document's question.
// A markdown link at the start, "[text](url)", is his own words and stays.
export function hisWords(raw) {
  const text = String(raw || '').trim();
  const cut = /^\[[\s\S]*?\]\s*?\n\s*\n/.test(text)
    ? text.replace(/^\[[\s\S]*?\]\s*?\n\s*\n/, '')
    : text.replace(/^\[[^\]]*\](?!\()\s*/, '');
  return (cut.trim() || text).slice(0, 500);
}

// Only the title is ever shortened, so the end of the sentence (the part that
// says it waits for him) survives a long one.
function around(before, middle, after) {
  const room = LINE_MAX - before.length - after.length;
  return `${before}${cutAtWord(plainDashes(tidy(middle)), room)}${after}`;
}

export function fallbackDoneLine({ title, what, outcome, mode = 'job' } = {}) {
  if (mode === 'answer') return 'Sir, my answer is ready.';
  const name = tidy(title) || tidy(what) || 'that job';
  if (outcome === 'failed') return around('Sir, ', what || 'that job', ' did not finish. The reason is in our conversation.');
  if (outcome === 'waiting') return around('Sir, ', name, ' is ready and waiting for your yes.');
  return around('Sir, I have finished: ', name, '.');
}

export function doneLinePrompt({ ask, title, gist, outcome, mode = 'job' } = {}) {
  const answer = mode === 'answer';
  return [
    'You are Nova, a composed assistant who calls the man you work for "sir".',
    answer
      ? 'He asked you a question, then left the app. Write the ONE sentence you send to his phone to say the answer is ready.'
      : 'He asked you for a piece of work, then left the app. Write the ONE sentence you send to his phone to say it is finished.',
    '',
    'Rules:',
    '- One sentence, 22 words at most.',
    answer
      ? '- It starts with "Sir, I have an answer" and then says what his question was about, in plain words taken from his request. Example of the shape: "Sir, I have an answer on your sleep this week."'
      : '- It starts with "Sir, I have finished" and then says what was done about what, in plain words taken from his request and the result title.',
    ...(!answer && outcome === 'waiting' ? ['- It ends with "and it is waiting for your yes".'] : []),
    '- No quotation marks, no emoji, no markdown, no dashes, no numbers.',
    '- No name or fact that is not in the text below.',
    answer ? '- Do not give the answer itself, and do not ask a question.' : '- Do not summarise the result itself, and do not ask a question.',
    '',
    `HIS REQUEST: ${tidy(ask).slice(0, 500) || '(not recorded)'}`,
    `${answer ? 'FIRST SENTENCE OF THE ANSWER' : 'RESULT TITLE'}: ${tidy(title).slice(0, 200) || '(none)'}`,
    ...(tidy(gist) ? [`FIRST LINES OF THE RESULT: ${tidy(gist).slice(0, 420)}`] : []),
    '',
    'Reply with the sentence only.',
  ].join('\n');
}

const OPENING = {
  job: { re: /^Sir, I(?: have|['’]ve) finished\b/, say: 'Sir, I have finished' },
  answer: { re: /^Sir, I(?: have|['’]ve) an answer\b/, say: 'Sir, I have an answer' },
};
const ALWAYS_KNOWN = new Set(['sir', 'i', 'nova', 'inbox']);
// whole words, lower case, "Rivera's" counted as "Rivera"
const wordsOf = (s) => (String(s || '').match(/[\p{L}\p{N}]+(?:['’]\p{L}+)?/gu) || []);
const bare = (w) => w.replace(/['’]\p{L}+$/u, '').toLowerCase();

/** The model's line, cleaned, or a throw with the plain reason it may not go. */
export function checkDoneLine(text, sources = [], { mode = 'job' } = {}) {
  const lines = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.length) throw new Error('the line was empty');
  // a second line is an explanation or a second try, and neither was asked for
  if (lines.length > 1) throw new Error('it wrote more than one line');
  let line = lines[0].replace(/^["'“‘]+/, '').replace(/["'”’]+$/, '').trim();
  if (!/^sir,/i.test(line)) throw new Error('it does not start with "Sir,"');
  line = line.replace(/^sir,\s*/i, 'Sir, ');
  const opening = OPENING[mode] || OPENING.job;
  if (!opening.re.test(line)) throw new Error(`it does not start with "${opening.say}"`);
  if (/[*#[\]`]/.test(line)) throw new Error('it carries markdown');
  if (/[—–]/.test(line)) throw new Error('it carries a long dash');
  if (/\p{Extended_Pictographic}/u.test(line)) throw new Error('it carries an emoji');
  if (/[\p{L}\p{N}]$/u.test(line)) line += '.';
  if (!line.endsWith('.')) throw new Error('it does not end as a sentence');
  if (line.length < 20 || line.length > LINE_MAX) throw new Error(`it is ${line.length} characters long`);
  const shown = (Array.isArray(sources) ? sources : [sources]).filter(Boolean).join('\n');
  const digits = new Set(shown.match(/\d+/g) || []);
  const loose = (line.match(/\d+/g) || []).find((n) => !digits.has(n));
  if (loose) throw new Error(`it says ${loose}, which was not in anything it was shown`);
  const known = new Set(wordsOf(shown).map(bare));
  const invented = wordsOf(line).find((w) => /^\p{Lu}/u.test(w) && !ALWAYS_KNOWN.has(bare(w)) && !known.has(bare(w)));
  if (invented) throw new Error(`it names ${invented}, which was not in anything it was shown`);
  return line;
}

async function realLane(...args) {
  // under the test runner the default never reaches a model (the
  // localModel.js rule): a test that wants a lane hands one in
  if (process.env.NODE_TEST_CONTEXT) throw new Error('no model is called under the test runner');
  return (await import('./textLane.js')).runTextLane(...args);
}

/** The line and who wrote it: { line, by, why? }. Never throws. */
export async function composeDoneLine({ ask, title, gist, outcome, what, mode = 'job' } = {}, deps = {}) {
  const plain = (why) => ({ line: fallbackDoneLine({ title, what, outcome, mode }), by: 'code', why });
  // a failure is never worded by a model: it would soften it, or guess at it
  if (outcome === 'failed') return plain('a failure is worded by code');
  const run = deps.runTextLane || realLane;
  let timer = null;
  try {
    const late = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('the line took too long')), deps.raceMs ?? LINE_RACE_MS);
    });
    const lane = Promise.resolve().then(() => run('done-line', doneLinePrompt({ ask, title, gist, outcome, mode }), {
      maxTokens: 80,
      timeoutMs: LINE_TIMEOUT_MS,
      validate: (t) => checkDoneLine(t, [ask, title, gist], { mode }),
    }));
    const out = await Promise.race([lane, late]);
    if (!out?.value) return plain('the lane returned no checked line');
    return { line: out.value, by: out.provider };
  } catch (e) {
    return plain(String(e?.message || e).slice(0, 200));
  } finally {
    clearTimeout(timer);
  }
}
