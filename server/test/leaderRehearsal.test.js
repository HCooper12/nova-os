// THE AD HOC REHEARSAL (mockup 124, plan decision 7): "Rehearse it first"
// with no practice page. The scene is checked by code, played by the same
// lane, and a finished one counts a rehearsal under the focus's strand on the
// practice-session record, whose Undo takes both back. The model is stubbed;
// temp data dir and temp vault BEFORE any import; every word is invented.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dataDir = await mkdtemp(path.join(tmpdir(), 'nova-adhoc-data-'));
const vault = await mkdtemp(path.join(tmpdir(), 'nova-adhoc-vault-'));
process.env.NOVA_DATA_DIR = dataDir;

import test from 'node:test';
import assert from 'node:assert/strict';

const P = await import('../lib/practiceLane.js');
const { readPracticeState } = await import('../lib/practice.js');
const G = await import('../lib/leaderGrowth.js');
const { undoRecord } = await import('../lib/inbox.js');
const { getRecord } = await import('../lib/inboxStore.js');

test.after(async () => {
  await rm(dataDir, { recursive: true, force: true });
  await rm(vault, { recursive: true, force: true });
});

function stubAsk() {
  const calls = [];
  const ask = (cwd, opts) => { calls.push({ cwd, ...opts }); return `job${calls.length}`; };
  return { ask, calls };
}
const reset = () => rm(path.join(dataDir, 'leader-growth.json'), { force: true });

test('code checks the scene: who, want, pressure 0 to 2, at most six moves', () => {
  assert.throws(() => P.validateAdhoc(null), /who and what you want/);
  assert.throws(() => P.validateAdhoc({ want: 'x' }), /who are you rehearsing with/);
  assert.throws(() => P.validateAdhoc({ who: 'your manager' }), /what do you want/);
  assert.throws(() => P.validateAdhoc({ who: 'a', want: 'b', pressure: 3 }), /0, 1 or 2/);
  const ok = P.validateAdhoc({ who: '  your   manager ', want: 'To say no and have it hold.', moves: ['A', 'B', 'A', '', 'C', 'D', 'E', 'F', 'G'] });
  assert.deepEqual(ok, { who: 'your manager', want: 'To say no and have it hold.', pressure: 1, moves: ['A', 'B', 'C', 'D', 'E', 'F'], focusId: null });
  assert.equal(P.validateAdhoc({ who: 'a', want: 'b', pressure: 0 }).pressure, 0);
});

test('the partner prompt reads the ad hoc scene in place of a page scenario, at each pressure', () => {
  const scene = { who: 'your manager', want: 'To say no to extra cover tonight, and have it hold.', pressure: 2, moves: ['Name it in one sentence', 'Say why it matters'], focusTitle: 'Say the hard thing early.', focusAbout: 'Raise a problem while it is still small.' };
  const skill = P.adhocSkill(scene);
  const p = P.buildPartnerPrompt({ skill, scenario: skill.scenarios[0], adhoc: scene });
  assert.match(p, /You play your manager\./);
  assert.match(p, /WHAT HE WANTS FROM THE CONVERSATION: To say no to extra cover tonight/);
  assert.match(p, /HIS LEADERSHIP FOCUS: "Say the hard thing early\." Raise a problem/);
  assert.match(p, /THE MOVES HE IS TRYING[^\n]*Name it in one sentence; Say why it matters/);
  assert.match(p, /How hard: tough: interrupt, hold the line/);
  assert.ok(!/EVERY MOVE ON HIS PAGE/.test(p), 'no page in an ad hoc scene');
  assert.match(p, /NOTE \{/);
  for (const [i, word] of [[0, /gentle/], [1, /realistic/]]) {
    const sk = P.adhocSkill({ ...scene, pressure: i });
    assert.match(P.buildPartnerPrompt({ skill: sk, scenario: sk.scenarios[0], adhoc: { ...scene, pressure: i } }), word);
  }
  const d = P.buildDebriefInstruction(skill);
  assert.match(d, /"why":/);
  assert.match(d, /"held":/);
  assert.match(d, /Move names are exactly these: Name it in one sentence, Say why it matters/);
});

test('a scene starts with the focus running, takes its moves when none were sent, and plays on', async () => {
  await reset();
  const f = await G.startFocus(vault, { catalogueId: 'say-early' });
  const { ask, calls } = stubAsk();
  const out = await P.startRehearsal(vault, { adhoc: { who: 'your manager', want: 'To raise the invented roster early.', pressure: 1 } }, { ask });
  assert.equal(out.scene.adhoc, true);
  assert.equal(out.scene.focusId, f.focusId);
  assert.equal(out.scene.pressure, 1);
  assert.deepEqual(out.scene.moves.map((m) => m.name), ['Name it in one sentence', 'Say why it matters', 'Ask what they see']);
  assert.match(calls[0].text, /You play your manager/);
  const sc = (await readPracticeState()).scenes[out.sessionId];
  assert.equal(sc.slug, null);
  assert.equal(sc.adhoc.focusTitle, 'Say the hard thing early.');

  await P.startRehearsal(vault, { sessionId: out.sessionId, text: 'I want to raise something early.' }, { ask });
  assert.equal(calls[1].resume, true);
  const turn = await P.finishPracticeTurn('Go on, then.\nNOTE {"moves":[{"name":"Name it in one sentence","hit":true,"quote":"I want to raise something early."}],"stage":"mid","sceneOver":false}', { vaultPath: vault, sessionId: out.sessionId, mode: 'scene' });
  assert.equal(turn.text, 'Go on, then.');
  assert.deepEqual(turn.notes.moves.map((m) => m.name), ['Name it in one sentence']);
  await P.startRehearsal(vault, { sessionId: out.sessionId, end: true }, { ask });
  assert.equal(calls[2].mode, 'debrief');
  assert.match(calls[2].text, /"held":/);
});

test('a finished ad hoc scene counts a rehearsal under the strand, on one record whose Undo takes it back', async () => {
  await reset();
  await G.startFocus(vault, { catalogueId: 'grow-ask' });
  const { ask } = stubAsk();
  const out = await P.startRehearsal(vault, { adhoc: { who: 'a new starter', want: 'To let them find the answer.', pressure: 0, moves: ['Ask what they think', 'Wait'] } }, { ask });
  const reply = 'That went well. You waited.\nDEBRIEF {"landed":[{"move":"Ask what they think","quote":"What would you try first?"}],"missed":[{"move":"Wait","instead":"Take your time."}],"best":"What would you try first?","why":"You asked before you answered.","held":"They had already tried twice and were embarrassed.","work":"Count to three before you speak.","next":""}';
  const now = new Date(2026, 11, 6, 10);
  const res = await P.finishPracticeTurn(reply, { vaultPath: vault, sessionId: out.sessionId, mode: 'debrief', now });
  assert.equal(res.sceneOver, true);
  assert.equal(res.text, 'That went well. You waited.');
  assert.equal(res.debrief.why, 'You asked before you answered.');
  assert.equal(res.debrief.held, 'They had already tried twice and were embarrassed.');
  assert.deepEqual(res.debrief.missed, [{ move: 'Wait', instead: 'Take your time.', source: null }]);
  assert.equal(res.debrief.next, null);
  assert.ok(res.document?.id, 'the written debrief is filed');
  assert.equal(res.growth.strand, 'grow');
  assert.equal(res.growth.receiptId, res.record.id);
  assert.equal(res.tryReceiptId, res.record.id, 'the receipt of the rehearsal block');

  const rec = await getRecord(res.record.id);
  assert.equal(rec.kind, 'practice-session');
  assert.equal(rec.undoData.route, 'practice-session');
  assert.equal(rec.undoData.adhoc, true);
  assert.equal(rec.undoData.tryId, res.growth.tryId);
  const s = await G.readGrowth();
  const reh = s.tries.find((t) => t.id === res.growth.tryId);
  assert.equal(reh.kind, 'reh');
  assert.equal(reh.via, 'rehearsal');
  assert.equal(reh.strand, 'grow');
  assert.equal(reh.receiptId, res.record.id);
  assert.equal((await readPracticeState()).scenes[out.sessionId].ended, true);
  const view = await G.readGrowthView(now);
  assert.equal(view.strands.grow.length, 1);
  assert.equal(view.todayTry, null, 'a rehearsal is not the try of the day');

  await undoRecord(vault, res.record.id);
  assert.equal((await G.readGrowth()).tries.length, 0);
  assert.equal((await readPracticeState()).scenes[out.sessionId].undone, true);
});

test('with no focus running the scene still plays and files, and counts nothing', async () => {
  await reset();
  const { ask } = stubAsk();
  const out = await P.startRehearsal(vault, { adhoc: { who: 'your manager', want: 'To ask for a day off.' } }, { ask });
  assert.equal(out.scene.focusId, null);
  const res = await P.finishPracticeTurn('Fine.\nDEBRIEF {"landed":[],"missed":[],"best":"Can I have Friday?","work":"Ask earlier.","next":""}', { vaultPath: vault, sessionId: out.sessionId, mode: 'debrief' });
  assert.equal(res.growth, null);
  assert.equal(res.tryReceiptId, null);
  assert.ok(res.record.id);
  assert.equal((await G.readGrowth()).tries.length, 0);
});

test('Try again: his last line is taken back, kept and flagged, and the partner answers the new one', async () => {
  await reset();
  await G.startFocus(vault, { catalogueId: 'say-early' });
  const { ask, calls } = stubAsk();
  const out = await P.startRehearsal(vault, { adhoc: { who: 'your manager', want: 'To say no and have it hold.' } }, { ask });
  await assert.rejects(P.startRehearsal(vault, { sessionId: out.sessionId, retry: true, text: 'Again.' }, { ask }), /no line of yours/);
  await P.startRehearsal(vault, { sessionId: out.sessionId, text: 'I am sorry, maybe we could split it.' }, { ask });
  await P.finishPracticeTurn('So you can do it, then?\nNOTE {"moves":[],"stage":"mid","sceneOver":false}', { vaultPath: vault, sessionId: out.sessionId, mode: 'scene' });
  await assert.rejects(P.startRehearsal(vault, { sessionId: out.sessionId, retry: true }, { ask }), /say the line again/);
  const r = await P.startRehearsal(vault, { sessionId: out.sessionId, retry: true, text: 'If we split, neither gets finished.' }, { ask });
  assert.equal(r.retake, true);
  const last = calls.at(-1);
  assert.equal(last.resume, true);
  assert.equal(last.mode, 'scene');
  assert.match(last.text, /takes back his last line, "I am sorry, maybe we could split it\."/);
  assert.ok(last.text.endsWith('If we split, neither gets finished.'));
  const turns = (await readPracticeState()).scenes[out.sessionId].turns;
  assert.deepEqual(turns.map((t) => [t.who, !!t.taken, !!t.retake]), [['you', true, false], ['partner', true, false], ['you', false, true]]);
  // the written debrief reads the scene as it finally went
  const doc = P.debriefDocument({ skill: P.adhocSkill({ who: 'your manager', want: 'x', moves: [] }), scenario: 'With your manager', debrief: { best: '', work: 'x', landed: [], missed: [], next: null }, turns, date: '2026-12-06', partner: 'your manager' });
  assert.ok(!doc.includes('maybe we could split it'));
  assert.ok(doc.includes('If we split, neither gets finished.'));
});

test('Ask the Leader: one short hint, the scene untouched', async () => {
  await reset();
  await G.startFocus(vault, { catalogueId: 'say-early' });
  const { ask, calls } = stubAsk();
  const out = await P.startRehearsal(vault, { adhoc: { who: 'your manager', want: 'To say no and have it hold.' } }, { ask });
  await P.startRehearsal(vault, { sessionId: out.sessionId, text: 'I get it, and I am sorry.' }, { ask });
  const before = JSON.stringify((await readPracticeState()).scenes[out.sessionId]);
  const n = calls.length;
  let prompt = null;
  const good = await P.startRehearsal(vault, { sessionId: out.sessionId, ask: true, text: 'how am I doing' }, { ask, hintImpl: async (p) => { prompt = p; return { hint: "You're apologising. Say what you can do, with a time on it." }; } });
  assert.deepEqual(good, { sessionId: out.sessionId, hint: "You're apologising. Say what you can do, with a time on it." });
  assert.match(prompt, /Hayden: I get it, and I am sorry\./);
  assert.match(prompt, /at most 20 words/);
  assert.equal(calls.length, n, 'the scene partner is never asked');
  assert.equal(JSON.stringify((await readPracticeState()).scenes[out.sessionId]), before, 'no turn is added');
  const long = await P.startRehearsal(vault, { sessionId: out.sessionId, ask: true }, { ask, hintImpl: async () => ({ hint: 'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty twentyone' }) });
  assert.equal(long.hint, 'Try this next: Name it in one sentence.');
  const broken = await P.startRehearsal(vault, { sessionId: out.sessionId, ask: true }, { ask, hintImpl: async () => { throw new Error('invented outage'); } });
  assert.equal(broken.hint, 'Try this next: Name it in one sentence.');
});

test('two overlapping ends count one rehearsal and file one record', async () => {
  await reset();
  await G.startFocus(vault, { catalogueId: 'grow-ask' });
  const { ask } = stubAsk();
  const out = await P.startRehearsal(vault, { adhoc: { who: 'a new starter', want: 'To let them find the answer.', pressure: 0, moves: ['Ask what they think'] } }, { ask });
  const reply = 'Done.\nDEBRIEF {"landed":[{"move":"Ask what they think","quote":"What would you try?"}],"missed":[],"best":"What would you try?","work":"Wait longer.","next":""}';
  const now = new Date(2026, 11, 6, 10);
  const [a, b] = await Promise.all([
    P.finishPracticeTurn(reply, { vaultPath: vault, sessionId: out.sessionId, mode: 'debrief', now }),
    P.finishPracticeTurn(reply, { vaultPath: vault, sessionId: out.sessionId, mode: 'debrief', now }),
  ]);
  const filed = [a, b].filter((r) => r.record);
  assert.equal(filed.length, 1, 'one record');
  const other = [a, b].find((r) => !r.record);
  assert.equal(other.already, true);
  assert.match(other.text, /already debriefed, so nothing was filed a second time/);
  assert.equal((await G.readGrowth()).tries.filter((t) => t.kind === 'reh').length, 1, 'one rehearsal block');
});

/* ---------------------------- Undo, then Redo ---------------------------- */
//
// Mockup 124: after its Undo, the rehearsal's receipt reads "Taken off your
// row. Redo". Redo puts back exactly what the Undo took off.

test('Undo then Redo leaves exactly the original state: the block, its log line, the scene, the debrief and the record', async () => {
  const { readFile: rf, readdir } = await import('node:fs/promises');
  const { existsSync } = await import('node:fs');
  const { redoRecord, REDO_ROUTES } = await import('../lib/inbox.js');
  await reset();
  await rm(path.join(vault, G.GROWTH_LOG_REL), { force: true });
  await G.startFocus(vault, { catalogueId: 'say-early' }, { fillLine: null });
  await G.recordTry(vault, { kind: 'landed', note: 'an invented earlier try' });
  const { ask } = stubAsk();
  const out = await P.startRehearsal(vault, { adhoc: { who: 'your manager', want: 'To raise it early.', pressure: 1 } }, { ask });
  await P.startRehearsal(vault, { sessionId: out.sessionId, text: 'I want to raise something early.' }, { ask });
  await P.finishPracticeTurn('Go on, then.\nNOTE {"moves":[],"stage":"mid","sceneOver":false}', { vaultPath: vault, sessionId: out.sessionId, mode: 'scene' });
  const res = await P.finishPracticeTurn('Good.\nDEBRIEF {"landed":[],"missed":[],"best":"I want to raise something early.","why":"You said it first.","held":"They had noticed already.","work":"Say it sooner.","next":""}', { vaultPath: vault, sessionId: out.sessionId, mode: 'debrief' });
  const id = res.record.id;
  // a later try the same day after the rehearsal, so the block must come back in its place
  await G.recordTry(vault, { kind: 'half' });

  const docsDir = path.join(vault, path.dirname(res.document.path));
  const snap = async () => ({
    growth: await G.readGrowth(),
    log: await rf(path.join(vault, G.GROWTH_LOG_REL), 'utf8'),
    scene: (await readPracticeState()).scenes[out.sessionId],
    doc: existsSync(path.join(vault, res.document.path)) ? await rf(path.join(vault, res.document.path), 'utf8') : null,
    docs: (await readdir(docsDir)).sort(),
  });
  const before = await snap();
  const rec0 = await getRecord(id);
  assert.ok(rec0.undoData.tryRecord, 'the block as counted is kept on the record');
  assert.equal(rec0.undoData.tryRecord.id, res.growth.tryId);
  assert.deepEqual(REDO_ROUTES, ['practice-session']);

  await assert.rejects(redoRecord(vault, id), /only something you undid can be put back/);
  await undoRecord(vault, id);
  const off = await snap();
  assert.equal(off.growth.tries.some((t) => t.id === res.growth.tryId), false, 'the Undo took the block off');
  assert.equal(off.scene.undone, true);
  assert.equal(off.doc, null, 'the debrief went to the bin');
  assert.ok(!off.log.includes(rec0.undoData.tryRecord.logLine));

  const redone = await redoRecord(vault, id);
  assert.equal(redone.status, 'filed');
  assert.match(redone.redoSummary, /put that rehearsal back on your Communicating row/);
  assert.deepEqual(await snap(), before, 'exactly the original state');
  assert.deepEqual(redone.undoData, rec0.undoData, 'the same undo, so Undo works again');
  assert.equal(redone.destination, rec0.destination);

  // and round again: Undo, Redo
  await undoRecord(vault, id);
  await redoRecord(vault, id);
  assert.deepEqual(await snap(), before);
  await assert.rejects(redoRecord(vault, id), /only something you undid/);
});

test('Redo is refused in words where it cannot put things back as they were', async () => {
  const { redoRecord } = await import('../lib/inbox.js');
  const { createRecord } = await import('../lib/inboxStore.js');
  // a try tapped on Home has Undo only
  await reset();
  await G.startFocus(vault, { catalogueId: 'say-early' }, { fillLine: null });
  const t = await G.recordTry(vault, { kind: 'landed' });
  await undoRecord(vault, t.receiptId);
  await assert.rejects(redoRecord(vault, t.receiptId), /cannot be put back; undo is its only way back/);
  // a rehearsal counted before Redo existed kept no block
  const at = new Date().toISOString();
  await createRecord({ id: 'oldreh1', kind: 'practice-session', text: 'An invented old rehearsal', source: 'practice', mode: 'auto', status: 'undone', auto: true, createdAt: at, filedAt: at, undoData: { route: 'practice-session', adhoc: true, sessionId: null, artifactId: null, tryId: 'gone1' } });
  await assert.rejects(redoRecord(vault, 'oldreh1'), /counted before Redo existed/);
  // the focus it counted under is gone since: it stays off
  await assert.rejects(G.restoreTry(vault, { id: 'x1', focusId: 'no-such-focus', kind: 'reh', strand: 'say', at, logLine: '- 2026-12-06 · Communicating · rehearsed' }), /the focus it counted under is gone/);
});

/* --------------------- the partner speaks, nothing more --------------------- */
//
// Mockup 124: the partner's bubble holds only what the other person says,
// at spoken length ("It's one night. Everyone else is stretching.").

test('the ad hoc partner prompt asks for the other person\'s words only, at spoken length', () => {
  const scene = { who: 'Dana, your manager', want: 'To say no to extra cover tonight.', pressure: 1, moves: ['Say the no first'], focusTitle: 'Say the hard thing early.', focusAbout: 'Raise a problem while it is still small.' };
  const skill = P.adhocSkill(scene);
  const p = P.buildPartnerPrompt({ skill, scenario: skill.scenarios[0], adhoc: scene });
  assert.match(p, /Speak ONLY as Dana, your manager: the words that person says out loud, and nothing else\. No narration, no stage directions, no description of the setting/);
  assert.match(p, /at most two short sentences, about 20 words in all, the way people talk at work/);
  assert.match(p, /"It's one night\. Everyone else is stretching\." and "So you can do it, then\?"/);
  assert.match(p, /OPENING TURN: your first line as Dana, your manager, the words only/);
  assert.ok(!/sets the scene in second person/.test(p), 'no scene-setting opener');
  assert.ok(!/one to three sentences/.test(p));
  assert.match(P.ADHOC_TURN_REMINDER, /at most two short sentences, about 20 words/);
  assert.match(P.ADHOC_TURN_REMINDER, /no narration, no stage directions, no description of the setting/);
  assert.ok(!/[\u2013\u2014]/.test(p.slice(p.indexOf('You are the SCENE PARTNER'), p.indexOf('THE NOTE LINE')) + P.ADHOC_TURN_REMINDER), 'no dash in the new words');
});

test('stage directions come out by code: asterisks, parentheses, brackets and a speaker label', () => {
  const S = P.stripStageDirections;
  assert.equal(S('*sighs* fine. (pauses) Front half by nine.'), 'Fine. Front half by nine.');
  assert.equal(S('I need the team [looks at the rota] on the dock tonight.'), 'I need the team on the dock tonight.');
  assert.equal(S('**Fine.** Front half by nine.'), 'Fine. Front half by nine.', 'bold is emphasis: its words stay');
  assert.equal(S('Look (and I mean it (really)), no.'), 'Look, no.');
  assert.equal(S('(You catch Dana by the rota board.) Dana: I need you tonight.', { speaker: 'Dana, your manager' }), 'I need you tonight.');
  assert.equal(S('Your manager: So you can do it, then?', { speaker: 'your manager' }), 'So you can do it, then?');
  assert.equal(S('Look: no.', { speaker: 'your manager' }), 'Look: no.', 'a colon in speech stays');
  assert.equal(S("It's one night. Everyone else is stretching."), "It's one night. Everyone else is stretching.", 'plain speech is untouched');
  assert.equal(S('*nods*'), '');
});

test('an ad hoc turn is stored and shown without its stage directions, and every turn carries the spoken-length reminder', async () => {
  await reset();
  await G.startFocus(vault, { catalogueId: 'say-early' }, { fillLine: null });
  const { ask, calls } = stubAsk();
  const out = await P.startRehearsal(vault, { adhoc: { who: 'Dana, your manager', want: 'To say no to extra cover tonight.', pressure: 1 } }, { ask });
  const first = await P.finishPracticeTurn('*looks up from the rota* Dana: I need your team on the dock tonight. (folds arms)\nNOTE {"moves":[],"stage":"open","sceneOver":false}', { vaultPath: vault, sessionId: out.sessionId, mode: 'scene' });
  assert.equal(first.text, 'I need your team on the dock tonight.');
  assert.equal((await readPracticeState()).scenes[out.sessionId].turns.at(-1).text, 'I need your team on the dock tonight.');
  await P.startRehearsal(vault, { sessionId: out.sessionId, text: "No, we can't do the dock tonight." }, { ask });
  assert.ok(calls[1].text.startsWith(P.ADHOC_TURN_REMINDER), 'his turn carries the ad hoc reminder');
  await P.startRehearsal(vault, { sessionId: out.sessionId, text: 'Front half by nine.', retry: true }, { ask });
  assert.ok(calls[2].text.startsWith(P.ADHOC_TURN_REMINDER), 'and so does a retake');
  // a turn that was all direction leaves no empty bubble behind
  const before = (await readPracticeState()).scenes[out.sessionId].turns.length;
  const blank = await P.finishPracticeTurn('*nods*\nNOTE {"moves":[],"stage":"mid","sceneOver":false}', { vaultPath: vault, sessionId: out.sessionId, mode: 'scene' });
  assert.equal(blank.text, '');
  assert.equal((await readPracticeState()).scenes[out.sessionId].turns.length, before);
});
