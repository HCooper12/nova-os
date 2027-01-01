// The one sentence that says a job is done (lib/doneLine.js). The model is a
// stub throughout: nothing here starts the CLI or the model on this Mac.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.NOVA_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'nova-doneline-'));

import test from 'node:test';
import assert from 'node:assert/strict';

const { checkDoneLine, composeDoneLine, doneLinePrompt, fallbackDoneLine, hisWords, LINE_MAX } = await import('../lib/doneLine.js');

const ask = 'research Marlow Finch and how he scales a new bakery';
const title = 'Marlow Finch on opening a second shop';
const gist = 'He opened 3 shops in two years.';
const sources = [ask, title, gist];
const good = 'Sir, I have finished researching Marlow Finch and his approach to scaling a new bakery.';

test('a good line passes, and its small faults are mended', () => {
  assert.equal(checkDoneLine(good, sources), good);
  assert.equal(checkDoneLine(`\n"${good}"\n`, sources), good);
  assert.equal(checkDoneLine(good.replace('Sir,', 'sir,').slice(0, -1), sources), good);
  assert.ok(checkDoneLine("Sir, I have finished reading Marlow Finch's plan for 3 shops.", sources));
});

test('an invented name, an ungrounded number and the wrong shape are all refused', () => {
  const bad = (line, why) => assert.throws(() => checkDoneLine(line, sources), why, line);
  bad('Sir, I have finished researching Marlow Finch and Delia Crane.', /Delia/);
  bad('Sir, I have finished researching Marlow Finch and his 12 shops.', /12/);
  bad('Sir, I have finished the research \u2014 it is ready.', /dash/);
  bad(`${good}\nIt covers his shops.`, /more than one line/);
  bad(`Sir, I have finished researching ${'the new bakery and '.repeat(10)}the shops.`, /characters/);
  bad('Sir, I have finished the **bakery** research.', /markdown/);
  bad('Sir, I have finished the bakery research \u{1F389}.', /emoji/);
  bad('I have finished the bakery research.', /start with/);
  bad('Sir, the bakery research went well.', /I have finished/);
  bad('Sir, I have finished the research, shall I read it?', /sentence/);
  bad('', /empty/);
});

test('an answer has its own opening, and neither opening passes as the other', () => {
  const line = 'Sir, I have an answer on your sleep this week.';
  const src = ['how is my sleep this week'];
  assert.equal(checkDoneLine(line, src, { mode: 'answer' }), line);
  assert.throws(() => checkDoneLine(line, src));
  assert.throws(() => checkDoneLine(good, sources, { mode: 'answer' }));
});

test('the prompt carries his request and asks for the yes only when one is wanted', () => {
  const p = doneLinePrompt({ ask, title, gist, outcome: 'done' });
  for (const s of [ask, title, gist, 'Sir, I have finished']) assert.ok(p.includes(s), s);
  assert.ok(!p.includes('waiting for your yes'));
  assert.ok(doneLinePrompt({ ask, title, gist, outcome: 'waiting' }).includes('and it is waiting for your yes'));
  assert.ok(doneLinePrompt({ ask, title, mode: 'answer' }).includes('Sir, I have an answer'));
});

test('the code-written line: each outcome, and a long title never costs the end', () => {
  assert.equal(fallbackDoneLine({ title: 'Three flatbreads', outcome: 'done' }), 'Sir, I have finished: Three flatbreads.');
  assert.equal(fallbackDoneLine({ title: 'Three flatbreads', outcome: 'waiting' }), 'Sir, Three flatbreads is ready and waiting for your yes.');
  assert.equal(fallbackDoneLine({ what: "the Watcher's read", outcome: 'failed' }), "Sir, the Watcher's read did not finish. The reason is in our conversation.");
  assert.equal(fallbackDoneLine({ outcome: 'failed' }), 'Sir, that job did not finish. The reason is in our conversation.');
  assert.equal(fallbackDoneLine({ mode: 'answer' }), 'Sir, my answer is ready.');
  const long = fallbackDoneLine({ title: 'a very long title about bread '.repeat(12), outcome: 'waiting' });
  assert.ok(long.length <= LINE_MAX);
  assert.ok(long.endsWith('is ready and waiting for your yes.'));
});

test('composeDoneLine: the checked line goes, with who wrote it', async () => {
  const seen = [];
  const out = await composeDoneLine({ ask, title, gist, outcome: 'done' }, {
    runTextLane: async (lane, prompt, opts) => { seen.push([lane, opts.maxTokens, opts.timeoutMs]); return { provider: 'local', value: opts.validate(good) }; },
  });
  assert.deepEqual(out, { line: good, by: 'local' });
  assert.deepEqual(seen, [['done-line', 80, 20000]]);
});

test('composeDoneLine: a lane that throws, fails its check or never answers becomes the code line', async () => {
  const plain = 'Sir, I have finished: Marlow Finch on opening a second shop.';
  const lanes = {
    'usage limit': async () => { throw new Error('usage limit'); },
    Delia: async (l, p, o) => ({ provider: 'claude', value: o.validate('Sir, I have finished researching Delia Crane.') }),
    'too long': () => new Promise(() => {}),
  };
  for (const [why, runTextLane] of Object.entries(lanes)) {
    const out = await composeDoneLine({ ask, title, gist, outcome: 'done' }, { runTextLane, raceMs: 20 });
    assert.equal(out.line, plain);
    assert.equal(out.by, 'code');
    assert.match(out.why, new RegExp(why));
  }
});

test('composeDoneLine: a failure is never worded by a model', async () => {
  let called = false;
  const out = await composeDoneLine({ what: 'the research', outcome: 'failed' }, { runTextLane: async () => { called = true; } });
  assert.equal(called, false);
  assert.equal(out.line, 'Sir, the research did not finish. The reason is in our conversation.');
});

test('the lane switched off on the board: the real runner refuses and the code line goes', async () => {
  const { setLanePref } = await import('../lib/modelPrefs.js');
  const { runTextLane } = await import('../lib/textLane.js');
  await setLanePref('done-line', { enabled: false });
  const out = await composeDoneLine({ ask, title, outcome: 'done' }, { runTextLane });
  assert.equal(out.by, 'code');
  assert.match(out.why, /Finished-work notice/);
});

test('hisWords: the screen block goes, his own words and links stay', () => {
  assert.equal(hisWords('[On his screen right now: a card [1]. Two lines\nof it.]\n\nwatch this for me'), 'watch this for me');
  assert.equal(hisWords('[a note] watch this'), 'watch this');
  assert.equal(hisWords('[the reel](https://example.com/r) watch it'), '[the reel](https://example.com/r) watch it');
  assert.equal(hisWords('[only this]'), '[only this]');
  assert.equal(hisWords('x'.repeat(900)).length, 500);
});
