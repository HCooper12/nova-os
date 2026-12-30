// Help with writing an entry (src/journalWays.js, mockup 155).
import test from 'node:test';
import assert from 'node:assert/strict';
import { WAYS, DOORS, SPANS, saidAt, anySaid, hintsFor, nameOf, composeEntry, lineLeft, readRoom, writeRoom, unfinished, OPENERS } from '../../src/journalWays.js';
import { firstLine } from '../lib/notionJournal.js';
import { settled } from '../lib/notionBlocks.js';
import { safeWords } from '../lib/journal.js';
import { buildPrompt, HOST_TONES } from '../lib/journalPrompt.js';

test('every way in is complete', () => {
  for (const k of [...DOORS, ...SPANS.map(([x]) => x)]) {
    assert.ok(WAYS[k].label && WAYS[k].steps.length >= 4, k);
    WAYS[k].steps.forEach((s, i) => { assert.equal(s.length, 4); assert.ok(s[0] && s[2] && s[3].endsWith('…')); assert.ok(s[1] || (i === 0 && WAYS[k].opener && OPENERS[k].length > 7), `${k} ${i}`); });
    assert.equal(new Set(WAYS[k].steps.map((s) => s[0])).size, WAYS[k].steps.length);
  }
});
test('an offered first line is not an answer until he adds to it', () => {
  assert.equal(saidAt('mind', ['It started when '], 0), '');
  assert.equal(anySaid('mind', ['It started when ', '', '', '']), false);
  assert.equal(composeEntry({ way: 'mind', ans: ['It started when '] }), '');
  assert.equal(saidAt('mind', ['It started when I said yes.'], 0), 'It started when I said yes.');
});
test('help to go on looks at his words first, and always has something', () => {
  assert.deepEqual(hintsFor('I should have rested, I Always do this').slice(0, 2).map((h) => h.word), ['Always', 'should']);
  assert.ok(hintsFor('').length >= 4);
  assert.equal(hintsFor('hardly goodness').filter((h) => h.word).length, 0, 'whole words only');
});
test('named by his first sentence, and that is the Notion title', () => {
  assert.equal(nameOf('It started when I said yes. Then more.'), 'It started when I said yes');
  assert.ok(nameOf('word '.repeat(40)).length <= 57);
  const e = composeEntry({ way: 'mind', ans: ['One. Two.', 'Three', '', ''], name: 'My name', line: 'Ask first.' });
  assert.equal(firstLine(safeWords(e)), 'My name');
  assert.match(e, /### What happened\n\nOne\. Two\.\n\n### What it stirred up\n\nThree\n\n### For next time\n\nAsk first\.$/);
  assert.equal(lineLeft(e), 'Ask first.');
  assert.equal(lineLeft(safeWords(settled(e))), 'Ask first.', 'and it survives Notion');
  assert.doesNotMatch(composeEntry({ way: 'mind', ans: ['Just this.'] }), /What happened/, 'one answer needs no heading');
  assert.equal(lineLeft('no line'), '');
});
test('what he wrote is kept, and a broken copy is an empty room, never a crash', () => {
  const m = new Map(); const ls = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
  const long = 'A long answer. '.repeat(20000);
  writeRoom({ all: { mind: { ans: [long], qi: 2, opener: '', name: '', line: '' } }, turn: 3 }, ls);
  assert.equal(readRoom(ls).all.mind.ans[0], long); assert.equal(readRoom(ls).all.mind.qi, 2); assert.deepEqual(unfinished(readRoom(ls).all), ['mind']);
  for (const bad of ['{', 'null', '{"all":{"gone":{"ans":[]},"day":{"ans":7},"mind":{"ans":[1,null],"qi":99}}}']) { m.set('novaos.journalRoom', bad); assert.doesNotThrow(() => readRoom(ls)); }
  assert.equal(readRoom(ls).all.mind.qi, 0);
});
test('the interview opener takes three tones in turn, reads nothing of his and names no real host', () => {
  const p = [0, 1, 2, 3].map((turn) => buildPrompt({ kind: 'host', turn, him: 'SECRET PROFILE' }));
  assert.equal(new Set(p.slice(0, 3)).size, 3); assert.equal(p[0], p[3]); assert.equal(HOST_TONES.length, 3);
  assert.notEqual(buildPrompt({ kind: 'host', turn: 0, subject: 'rest' }), buildPrompt({ kind: 'host', turn: 0, subject: 'money' }));
  for (const x of p) { assert.doesNotMatch(x, /SECRET PROFILE|Williamson|Hormozi|Diary of a CEO/); assert.match(x, /never quote, paraphrase or name a real host/); }
});
