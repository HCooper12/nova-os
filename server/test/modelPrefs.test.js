// The model board: the single registry every Claude-spawning lane reads its
// model from, plus the on/off switch behind each one. The contract these
// tests pin is the one the 21-Aug Fable-5 incident was about — NO lane may
// ever end up with a blank/absent --model, whatever is (or isn't) stored.
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dataDir = await mkdtemp(path.join(tmpdir(), 'nova-modelprefs-'));
process.env.NOVA_DATA_DIR = dataDir;

import test from 'node:test';
import assert from 'node:assert/strict';

const {
  LANES, LANE_GROUPS, MODEL_CHOICES,
  modelFor, laneEnabled, assertLaneOn, laneOffError, laneSkipped,
  getModelPrefs, setLanePref, resetLanePref, isValidModel, effortFor, effortArgs, isValidEffort,
} = await import('../lib/modelPrefs.js');
const { recordRun } = await import('../lib/modelSpend.js');

const PREFS = path.join(dataDir, 'model-prefs.json');
const SPEND = path.join(dataDir, 'model-spend.json');
const clean = () => Promise.all([rm(PREFS, { force: true }), rm(SPEND, { force: true })]);

test.afterEach(clean);

test('every lane has a real default model, a group that exists, and an honest off-effect', () => {
  const valid = new Set(MODEL_CHOICES.map((m) => m.value));
  const groups = new Set(LANE_GROUPS.map((g) => g.id));
  const ids = new Set();
  for (const lane of LANES) {
    assert.ok(lane.id && !ids.has(lane.id), `duplicate or missing lane id: ${lane.id}`);
    ids.add(lane.id);
    if (lane.deterministic) assert.equal(lane.def, null, `${lane.id} runs no model and must say so`);
    else assert.ok(valid.has(lane.def), `${lane.id} defaults to an unrecognised model: ${lane.def}`);
    assert.ok(groups.has(lane.group), `${lane.id} is in an unknown group: ${lane.group}`);
    assert.ok(lane.label && lane.hint && lane.off, `${lane.id} is missing its label/hint/off text`);
  }
});

// The fail-safe's other half: a lane's default can go stale only if it names
// a PINNED id instead of a moving alias. This makes that class of bug
// impossible to reintroduce — every non-deterministic lane must default to
// 'opus'/'sonnet'/'haiku'/'fable', never a literal 'claude-...-N'.
test('every lane default is an alias, never a pinned id that could go stale', () => {
  const ALIASES = new Set(['opus', 'sonnet', 'haiku', 'fable']);
  for (const lane of LANES) {
    if (lane.deterministic) { assert.equal(lane.def, null); continue; }
    assert.ok(ALIASES.has(lane.def), `${lane.id} defaults to "${lane.def}" — must be a bare alias, not a pinned id`);
  }
});

test('isValidModel accepts every alias, every currently-offered pinned id, and legacy pins; rejects junk', () => {
  for (const a of ['opus', 'sonnet', 'haiku', 'fable']) assert.equal(isValidModel(a), true);
  for (const m of MODEL_CHOICES) assert.equal(isValidModel(m.value), true, `${m.value} should validate`);
  // the legacy pins from before this file's rewrite must keep working forever
  for (const legacy of ['claude-opus-5', 'claude-fable-5']) assert.equal(isValidModel(legacy), true);
  assert.equal(isValidModel('gpt-9'), false);
  assert.equal(isValidModel(''), false);
  assert.equal(isValidModel(undefined), false);
  // A well-formed id is accepted even if this Mac has never seen it: that is
  // what keeps last week's newest pin valid after the next release. Whether it
  // exists is the CLI's call at spawn time, where a bad one fails loudly.
  assert.equal(isValidModel('claude-opus-9-9'), true);
  assert.equal(isValidModel('claude-opus-latest'), false, 'not a Claude model id shape');
});

test('modelFor never returns empty — an unset, unknown or corrupt pref falls back to the default', async () => {
  await clean();
  for (const lane of LANES) {
    const m = modelFor(lane.id);
    assert.equal(m, lane.def);
    if (lane.deterministic) continue; // no model to fall back to — the switch is the setting
    assert.ok(typeof m === 'string' && m.length > 0, `${lane.id} produced a blank model`);
  }

  // a stored model that is not on the board is ignored, not passed through
  await writeFile(PREFS, JSON.stringify({ lanes: { coach: { model: 'gpt-9' } } }), 'utf8');
  assert.equal(modelFor('coach'), LANES.find((l) => l.id === 'coach').def);

  // and a corrupt file degrades to the defaults rather than to nothing
  await writeFile(PREFS, 'not json at all', 'utf8');
  assert.equal(modelFor('coach'), LANES.find((l) => l.id === 'coach').def);
});

test('an unknown lane id throws instead of silently resolving', () => {
  assert.throws(() => modelFor('no-such-lane'), /unknown model lane/);
  assert.throws(() => laneEnabled('no-such-lane'), /unknown model lane/);
});

test('a saved model is read back by modelFor, and reset puts it back', async () => {
  await clean();
  await setLanePref('coach', { model: 'claude-sonnet-5' });
  assert.equal(modelFor('coach'), 'claude-sonnet-5');
  assert.equal(getModelPrefs().lanes.find((l) => l.id === 'coach').customised, true);

  await resetLanePref('coach');
  assert.equal(modelFor('coach'), LANES.find((l) => l.id === 'coach').def);
  assert.equal(getModelPrefs().lanes.find((l) => l.id === 'coach').customised, false);
});

test('lanes are ON until switched off, and the switch survives a reload', async () => {
  await clean();
  assert.equal(laneEnabled('researcher'), true);
  assert.equal(assertLaneOn('researcher'), true);

  await setLanePref('researcher', { enabled: false });
  assert.equal(laneEnabled('researcher'), false);
  assert.throws(() => assertLaneOn('researcher'), /switched off in Settings/);

  // the off switch must not disturb the model, and vice versa
  assert.equal(modelFor('researcher'), LANES.find((l) => l.id === 'researcher').def);
  await setLanePref('researcher', { model: 'haiku' });
  assert.equal(laneEnabled('researcher'), false, 'setting a model must not silently switch a lane back on');
  assert.equal(modelFor('researcher'), 'haiku');
});

test('laneOffError names the lane in words a person can act on', async () => {
  await clean();
  const err = laneOffError('coach');
  assert.match(err.message, /Ask Coach/);
  assert.match(err.message, /Settings/);
  assert.equal(err.laneOff, 'coach');
});

test('laneSkipped reports true only when off — the background lanes\' quiet path', async () => {
  await clean();
  assert.equal(laneSkipped('daily-review', 'test'), false);
  await setLanePref('daily-review', { enabled: false });
  assert.equal(laneSkipped('daily-review', 'test'), true);
});

test('writes are validated: a bad model or lane is rejected, not stored', async () => {
  await clean();
  await assert.rejects(() => setLanePref('coach', { model: 'gpt-9' }), /model must be one of/);
  await assert.rejects(() => setLanePref('nope', { model: 'opus' }), /unknown lane/);
  await assert.rejects(() => setLanePref('coach', { enabled: 'yes' }), /enabled must be true or false/);
  assert.equal(modelFor('coach'), LANES.find((l) => l.id === 'coach').def);
});

test('getModelPrefs returns the whole board, each lane resolved, with a fresh model list and a watch report', async () => {
  await clean();
  const board = getModelPrefs();
  assert.equal(board.lanes.length, LANES.length);
  // models is built FRESH per call (modelWatch.js may have just moved a
  // label) — not the import-time MODEL_CHOICES snapshot, though the two
  // agree until a real probe changes something.
  assert.ok(Array.isArray(board.models) && board.models.length >= MODEL_CHOICES.length);
  assert.equal(board.models.filter((m) => m.alias).length, 4, 'exactly four moving aliases');
  for (const lane of board.lanes) {
    if (lane.deterministic) { assert.equal(lane.model, null, `${lane.id} runs no model and must say so`); continue; }
    assert.ok(lane.model, `${lane.id} came back without a model`);
    assert.equal(lane.enabled, true);
  }
  assert.ok(board.watch, 'the board reports what modelWatch last found');
  for (const family of ['opus', 'sonnet', 'haiku', 'fable']) {
    assert.ok(board.watch.resolved[family]?.id, `${family} has a resolved id`);
    assert.ok(board.watch.resolved[family]?.label, `${family} has a label`);
  }
  assert.deepEqual(board.watch.outdatedLanes, [], 'nothing is pinned to an old version by default');
});

test('getModelPrefs folds each lane\'s spend over the last 7 days — null when the lane has no rows', async () => {
  await clean();
  await recordRun('coach', { usd: 0.5, ms: 1000, model: 'claude-sonnet-5' });
  await recordRun('coach', { usd: 0.25, ms: 3000, model: 'claude-sonnet-5', limited: true });
  const board = getModelPrefs();
  const coach = board.lanes.find((l) => l.id === 'coach');
  assert.ok(coach.spend, 'a lane with recorded runs carries a spend summary');
  assert.equal(coach.spend.runs, 2);
  assert.equal(coach.spend.usd, 0.75);
  assert.equal(coach.spend.medianMs, 2000);
  assert.equal(coach.spend.lastModel, 'claude-sonnet-5');
  assert.equal(coach.spend.limitHits, 1);

  const untouched = board.lanes.find((l) => l.id === 'pulse');
  assert.equal(untouched.spend, null, 'a lane with no rows in the window reports null, not an empty object');
});

test('resetLanePref with no lane clears the whole board', async () => {
  await clean();
  await setLanePref('coach', { model: 'haiku', enabled: false });
  await setLanePref('pulse', { model: 'opus' });
  await resetLanePref();
  assert.equal(modelFor('coach'), LANES.find((l) => l.id === 'coach').def);
  assert.equal(modelFor('pulse'), LANES.find((l) => l.id === 'pulse').def);
  assert.equal(laneEnabled('coach'), true);
});

// The regression that motivated the whole file: a spawn site that forgets to
// name a model inherits the account's ambient default. This walks the real
// source and fails if any CLAUDE_BIN spawn is missing a --model flag, or
// names one as a bare literal instead of going through the board.
test('every spawn site in server/lib names its model through the board', async () => {
  const { readdir, readFile } = await import('node:fs/promises');
  const { fileURLToPath } = await import('node:url');
  const libDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'lib');
  const offenders = [];
  const literals = [];
  for (const name of await readdir(libDir)) {
    // modelPrefs.js IS the board; modelWatch.js is the one deliberate
    // exception — its whole job is probing the four RAW aliases directly to
    // find out what they currently mean, which is a different question from
    // "which model does lane X run" and can't go through modelFor().
    // claudeUsage.js runs `/usage`, which the CLI answers itself with no model
    // turn (no cost, no model, no effort), so there is no model to name.
    if (!name.endsWith('.js') || name === 'modelPrefs.js' || name === 'modelWatch.js' || name === 'claudeUsage.js') continue;
    const src = await readFile(path.join(libDir, name), 'utf8');
    const spawns = (src.match(/spawn\(CLAUDE_BIN/g) || []).length;
    if (!spawns) continue;
    if (!src.includes('modelFor(')) offenders.push(name);
    if (/'--model',\s*'/.test(src)) literals.push(name);
  }
  assert.deepEqual(offenders, [], `these files spawn the CLI without reading the model board: ${offenders.join(', ')}`);
  assert.deepEqual(literals, [], `these files hard-code a model literal instead of using modelFor(): ${literals.join(', ')}`);
});


test('a deterministic lane is a switch, not a model choice: it can be turned off, and a model cannot be set on it', async () => {
  const { setLanePref, laneEnabled, laneSkipped } = await import('../lib/modelPrefs.js');
  const board = await setLanePref('cfo', { enabled: false });
  const cfo = board.lanes.find((l) => l.id === 'cfo');
  assert.equal(cfo.deterministic, true);
  assert.equal(cfo.enabled, false);
  assert.equal(cfo.model, null);
  assert.equal(laneEnabled('cfo'), false);
  assert.equal(laneSkipped('cfo', 'the monthly report'), true, 'the scheduler sees the switch');
  await assert.rejects(() => setLanePref('cfo', { model: 'opus' }), /runs no model/);
  await setLanePref('cfo', { enabled: true });
  assert.equal(laneEnabled('meal-prep'), true, 'unset means on, as for every lane');
});

test('a pin survives the next release: it stays valid and is flagged, never silently moved', async () => {
  const { isValidModel } = await import('../lib/modelPrefs.js');
  // yesterday's newest, once today's newest has moved past it
  assert.equal(isValidModel('claude-opus-5-5'), true);
  assert.equal(isValidModel('claude-opus-4-8'), true);
  assert.equal(isValidModel('claude-haiku-4-5-20251001'), true);
  assert.equal(isValidModel('claude-gpt-5'), false);
  assert.equal(isValidModel('opus; rm -rf /'), false, 'the shape check is also a boundary: --model is a spawn argument');
});

test('every non-deterministic lane carries a valid default thinking effort (no ambient xhigh leak)', () => {
  for (const l of LANES) {
    if (l.deterministic) { assert.equal(l.defEffort, undefined, `${l.id} spawns nothing`); continue; }
    assert.ok(isValidEffort(l.defEffort), `${l.id} has no defEffort`);
    assert.notEqual(l.defEffort, 'xhigh', `${l.id} must not default to the ambient level`);
    assert.equal(effortFor(l.id), l.defEffort);
  }
  assert.equal(effortFor('greeting'), 'low');
  assert.equal(effortFor('researcher'), 'high');
  assert.equal(effortFor('coach'), 'medium');
});

test('effortArgs is --effort <level> for a lane, or [] when the CLI lacks the flag', async () => {
  const { _setEffortSupportedForTest } = await import('../lib/spawnBoundary.js');
  _setEffortSupportedForTest(true);
  assert.deepEqual(effortArgs('greeting'), ['--effort', 'low']);
  _setEffortSupportedForTest(false);
  assert.deepEqual(effortArgs('greeting'), []);
  _setEffortSupportedForTest(true);
});

// ---- provider per lane, and the limit fallback (19 Oct 2026) ---------------
test('a local-capable lane can be set to the model on this Mac, and it round-trips', async () => {
  await clean();
  const { providerFor, PROVIDERS } = await import('../lib/modelPrefs.js');
  assert.deepEqual(PROVIDERS, ['claude', 'local']);
  // local first is the default since 27 Oct: an untouched local lane runs here
  assert.equal(providerFor('inbox-classify'), 'local', 'this Mac first until he chooses otherwise');
  const board = await setLanePref('inbox-classify', { provider: 'claude' });
  assert.equal(providerFor('inbox-classify'), 'claude');
  const lane = board.lanes.find((l) => l.id === 'inbox-classify');
  assert.equal(lane.provider, 'claude');
  assert.equal(lane.defaultProvider, 'local');
  assert.equal(lane.canRunLocal, true);
  assert.equal(lane.customised, true, 'pinned off its default');
  // the provider does not disturb the model, and survives a model change
  await setLanePref('inbox-classify', { model: 'sonnet' });
  assert.equal(providerFor('inbox-classify'), 'claude');
  assert.equal(modelFor('inbox-classify'), 'sonnet');
  await resetLanePref('inbox-classify');
  assert.equal(providerFor('inbox-classify'), 'local');
});

test('a lane that cannot run locally refuses the local provider, plainly', async () => {
  await clean();
  const { providerFor } = await import('../lib/modelPrefs.js');
  await assert.rejects(() => setLanePref('paper', { provider: 'local' }), /Study → program cannot run on the model on this Mac/);
  await assert.rejects(() => setLanePref('inbox-classify', { provider: 'gpt' }), /provider must be one of: claude, local/);
  // a stored 'local' on a lane without local: true is ignored, never obeyed
  await writeFile(PREFS, JSON.stringify({ lanes: { paper: { provider: 'local' } } }), 'utf8');
  assert.equal(providerFor('paper'), 'claude');
  assert.equal(getModelPrefs().lanes.find((l) => l.id === 'paper').canRunLocal, false);
});

// the Coach joined 27 Oct 2026: its answers run here, its changes on Claude (lib/localCoach.js)
// Phase B joined 2 Nov 2026: five lanes that write from numbers code computed
// (design/audits/2026-11-02-phase-b-lanes.md)
// done-line joined 1 Jan 2027, unbenched: code checks every word it may say
// (lib/doneLine.js) and writes the sentence itself when the check fails
test('exactly the measured lanes may run locally', () => {
  assert.deepEqual(LANES.filter((l) => l.local).map((l) => l.id).sort(),
    ['ask-nova', 'briefing-plan', 'calendar-command', 'coach', 'daily-review', 'done-line', 'greeting', 'health-insight', 'inbox-classify', 'journal-prompt',
      'note-summary', 'plan-today', 'profile-talk', 'rewards-offer-read', 'session-debrief', 'shopping-categorize']);
});

// the bench decides where a Phase B lane runs by default. On 2 Nov 2026 every
// one had a wrong answer on the 4B; the 9B then passed three (session-debrief,
// plan-today, briefing-plan), so since 3 Nov those run here first on the 9B,
// and the one it still gets wrong (daily-review) stays Claude; health-insight
// joined the 9B lanes that night, behind code's verdicts (lib/dayVerdicts.js).
// None stands in for a failed Claude either way.
test('the Phase B lanes: four 9B lanes local first on the 9B, the daily review Claude, none a stand-in', async () => {
  await clean();
  const { providerFor, setLocalPrefs, localModelFor } = await import('../lib/modelPrefs.js');
  await setLocalPrefs({ first: true });
  for (const id of ['briefing-plan', 'plan-today', 'session-debrief', 'health-insight']) {
    const lane = LANES.find((l) => l.id === id);
    assert.notEqual(lane.localFirst, false, `${id} passed on the 9B`);
    assert.equal(lane.localModel, 'qwen3.5:9b', `${id} ships on the model it passed on`);
    assert.equal(lane.standIn, false, `${id} never stands in for Claude`);
    assert.equal(providerFor(id), 'local', `${id} runs here first`);
    assert.equal(localModelFor(id), 'qwen3.5:9b');
  }
  for (const id of ['daily-review']) {
    const lane = LANES.find((l) => l.id === id);
    assert.equal(lane.localFirst, false, `${id} was still wrong on the 9B`);
    assert.equal(lane.standIn, false, `${id} never stands in for Claude`);
    assert.equal(providerFor(id), 'claude', `${id} is Claude by default even with local first on`);
    await setLanePref(id, { provider: 'local' });
    assert.equal(providerFor(id), 'local', `${id} runs here when he picks it`);
  }
  assert.ok(!getModelPrefs().fallback.lanes.includes('daily-review'), 'the board lists no stand-in for them');
});

// A MODEL PER LANE (3 Nov 2026, his call). Resolution: his pick for the lane,
// else the lane's default, else the board's local model, else the tier's.
test('localModelFor: lane pick, else lane default, else the board pick, else the tier default', async () => {
  await clean();
  const { localModelFor, setLocalPrefs } = await import('../lib/modelPrefs.js');
  const { defaultModel } = await import('../lib/localModel.js');
  const tier = defaultModel();
  assert.equal(localModelFor('inbox-classify'), tier, 'no pick anywhere: the tier default');
  assert.equal(localModelFor('plan-today'), 'qwen3.5:9b', 'the lane default beats the tier');
  await setLocalPrefs({ model: 'qwen3.5:2b' });
  assert.equal(localModelFor('inbox-classify'), 'qwen3.5:2b', 'the board pick');
  assert.equal(localModelFor('plan-today'), 'qwen3.5:9b', 'the lane default beats the board pick');
  await setLanePref('plan-today', { localModel: 'qwen3.5:4b' });
  await setLanePref('inbox-classify', { localModel: 'qwen3.5:9b' });
  assert.equal(localModelFor('plan-today'), 'qwen3.5:4b', 'his lane pick beats the lane default');
  assert.equal(localModelFor('inbox-classify'), 'qwen3.5:9b');
  await setLanePref('plan-today', { localModel: null });
  assert.equal(localModelFor('plan-today'), 'qwen3.5:9b', 'null clears the pick');
  await setLocalPrefs({ model: null });
  assert.throws(() => localModelFor('nope'), /unknown model lane/);
});

test('a lane model is validated like the board pick, and only a lane that can run here takes one', async () => {
  await clean();
  await assert.rejects(() => setLanePref('plan-today', { localModel: 'not a model!' }), /model must be a model name/);
  await assert.rejects(() => setLanePref('plan-today', { localModel: 42 }), /model must be a model name/);
  await assert.rejects(() => setLanePref('researcher', { localModel: 'qwen3.5:9b' }), /cannot run on the model on this Mac/);
  await assert.rejects(() => setLanePref('plan-today', { localModel: 'mlx-community/Qwen3-4B' }), /not a model the Ollama backend runs/);
  // Apple's id only when its helper is built here (it is not, under test)
  await assert.rejects(() => setLanePref('plan-today', { localModel: 'apple:on-device' }), /Apple/);
});

test('the board carries localModel, localModelDefault and localModelResolved; a lane pick counts as customised; a reset clears it', async () => {
  await clean();
  const { setLocalPrefs } = await import('../lib/modelPrefs.js');
  await setLocalPrefs({ model: 'qwen3.5:4b' });
  let lane = (id) => getModelPrefs().lanes.find((l) => l.id === id);
  assert.deepEqual([lane('plan-today').localModel, lane('plan-today').localModelDefault, lane('plan-today').localModelResolved], [null, 'qwen3.5:9b', 'qwen3.5:9b']);
  assert.deepEqual([lane('inbox-classify').localModel, lane('inbox-classify').localModelDefault, lane('inbox-classify').localModelResolved], [null, null, 'qwen3.5:4b']);
  assert.deepEqual([lane('researcher').localModel, lane('researcher').localModelDefault, lane('researcher').localModelResolved], [null, null, null], 'a Claude-only lane has none');
  assert.equal(lane('plan-today').customised, false, 'the shipped 9B is not his change');
  await setLanePref('plan-today', { localModel: 'qwen3.5:4b' });
  assert.equal(lane('plan-today').localModel, 'qwen3.5:4b');
  assert.equal(lane('plan-today').localModelResolved, 'qwen3.5:4b');
  assert.equal(lane('plan-today').customised, true);
  await resetLanePref('plan-today');
  assert.equal(lane('plan-today').localModel, null, 'a lane reset clears the pick');
  await setLanePref('inbox-classify', { localModel: 'qwen3.5:9b' });
  await resetLanePref();
  assert.equal(lane('inbox-classify').localModel, null, 'a whole-board reset clears lane picks');
  assert.equal(getModelPrefs().local.preferredModel, 'qwen3.5:4b', "the board's own model pick stays as he set it");
  await setLocalPrefs({ model: null });
});

test('the limit fallback is on by default, switchable, and survives lane writes and resets', async () => {
  await clean();
  const { fallbackEnabled, setFallback } = await import('../lib/modelPrefs.js');
  assert.equal(fallbackEnabled(), true);
  let board = await setFallback({ enabled: false });
  assert.equal(board.fallback.enabled, false);
  assert.equal(fallbackEnabled(), false);
  await setLanePref('coach', { model: 'haiku' });
  assert.equal(fallbackEnabled(), false, 'a lane write keeps the board-level setting');
  await resetLanePref();
  assert.equal(fallbackEnabled(), false, 'a reset of the lanes leaves his fallback choice as he set it');
  await assert.rejects(() => setFallback({ enabled: 'yes' }), /enabled must be true or false/);
  board = await setFallback({ enabled: true });
  assert.equal(board.fallback.enabled, true);
});

test('getModelPrefs carries the local model and the fallback on the board', async () => {
  await clean();
  const board = getModelPrefs();
  assert.equal(typeof board.local.configured, 'boolean');
  assert.equal(typeof board.local.ready, 'boolean');
  assert.equal(typeof board.local.model, 'string');
  assert.match(board.local.label, /on this Mac$/);
  assert.ok('headroom' in board.local && 'checkedAt' in board.local);
  assert.equal(board.fallback.enabled, true);
  assert.deepEqual([...board.fallback.lanes].sort(),
    ['ask-nova', 'calendar-command', 'done-line', 'greeting', 'inbox-classify', 'journal-prompt', 'note-summary', 'profile-talk', 'rewards-offer-read', 'shopping-categorize']);
  for (const lane of board.lanes) {
    // the RESOLVED provider: local first puts every local lane on this Mac
    // (the Coach too since 2 Nov, behind lib/coachRoute.js's hand-ups), except
    // a lane the bench kept on Claude (`localFirst: false`, Phase B 2 Nov)
    const def = LANES.find((l) => l.id === lane.id);
    const expected = lane.canRunLocal && def.localFirst !== false ? 'local' : 'claude';
    assert.equal(lane.provider, expected, lane.id);
    assert.equal(lane.defaultProvider, expected, lane.id);
    assert.equal(lane.customised, false, `${lane.id} untouched is not customised`);
    assert.equal(typeof lane.canRunLocal, 'boolean');
  }
  // the local block (27 Oct 2026)
  assert.ok(['ollama', 'mlx'].includes(board.local.backend));
  assert.equal(board.local.first, true);
  assert.ok(Array.isArray(board.local.models));
  assert.equal(board.local.preferredModel, null);
});

// ---- local first and the model pick (27 Oct 2026) -------------------------
test('local first: on by default; off sends local lanes to Claude; an explicit lane choice wins either way', async () => {
  await clean();
  const { providerFor, localFirst, setLocalPrefs } = await import('../lib/modelPrefs.js');
  assert.equal(localFirst(), true);
  assert.equal(providerFor('note-summary'), 'local');
  assert.equal(providerFor('paper'), 'claude', 'a lane that cannot run here is Claude whatever the switch');
  await setLanePref('journal-prompt', { provider: 'claude' });
  await setLanePref('calendar-command', { provider: 'local' });
  let board = await setLocalPrefs({ first: false });
  assert.equal(localFirst(), false);
  assert.equal(board.local.first, false);
  assert.equal(providerFor('note-summary'), 'claude', 'untouched lanes follow the switch');
  assert.equal(providerFor('calendar-command'), 'local', 'his explicit local pick stands');
  assert.equal(providerFor('journal-prompt'), 'claude');
  assert.equal(board.lanes.find((l) => l.id === 'note-summary').defaultProvider, 'claude');
  board = await setLocalPrefs({ first: true });
  assert.equal(providerFor('journal-prompt'), 'claude', 'his explicit Claude pick stands too');
  assert.equal(providerFor('note-summary'), 'local');
});

// 25 Dec 2026: a caller may send one hard turn of a local-first lane to
// Claude, but never over a provider he picked himself (the occasion greeting)
test('providerChosen: false while a lane stands on the default, true once he picked either provider, cleared by a reset', async () => {
  await clean();
  const { providerChosen, providerFor } = await import('../lib/modelPrefs.js');
  assert.equal(providerFor('greeting'), 'local', 'local first is the default');
  assert.equal(providerChosen('greeting'), false, 'and a default is not his choice');
  await setLanePref('greeting', { model: 'haiku' });
  assert.equal(providerChosen('greeting'), false, 'picking a model is not picking who answers');
  await setLanePref('greeting', { provider: 'local' });
  assert.equal(providerChosen('greeting'), true);
  await setLanePref('greeting', { provider: 'claude' });
  assert.equal(providerChosen('greeting'), true);
  await resetLanePref('greeting');
  assert.equal(providerChosen('greeting'), false);
  assert.throws(() => providerChosen('no-such-lane'), /unknown model lane/);
});

test('setLocalPrefs validates: a boolean switch, a model-shaped name for the backend, at least one field', async () => {
  await clean();
  const { setLocalPrefs } = await import('../lib/modelPrefs.js');
  await assert.rejects(() => setLocalPrefs({}), /send first, model, or both/);
  await assert.rejects(() => setLocalPrefs({ first: 'yes' }), /first must be true or false/);
  await assert.rejects(() => setLocalPrefs({ model: 'rm -rf /' }), /model must be a model name/);
  await assert.rejects(() => setLocalPrefs({ model: 42 }), /model must be a model name/);
  // the Ollama backend (the default) does not run an MLX repo id
  await assert.rejects(() => setLocalPrefs({ model: 'mlx-community/Qwen3-4B-Instruct-2507-4bit' }), /not a model the Ollama backend runs/);
  // nothing answers in a test run (lib/localModel.js), so only the shape is checked
  const board = await setLocalPrefs({ model: 'qwen3.5:9b' });
  assert.equal(board.local.preferredModel, 'qwen3.5:9b');
  assert.equal(board.local.model, 'qwen3.5:9b', 'his pick is the model that runs');
  assert.equal(board.local.first, true, 'a model write leaves the switch as it was');
  const cleared = await setLocalPrefs({ model: null });
  assert.equal(cleared.local.preferredModel, null);
  assert.notEqual(cleared.local.model, 'qwen3.5:9b', 'cleared, the machine\'s tier picks again');
});

test('setLocalPrefs refuses a model Ollama does not have, when Ollama lists what it has', async () => {
  await clean();
  const http = await import('node:http');
  const stub = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'qwen3.5:4b', size: 3324173934, capabilities: ['completion', 'tools'] }, { name: 'nomic-embed-text:latest', size: 274302450, capabilities: ['embedding'] }] }));
    if (req.url === '/api/ps') return res.end('{"models":[]}');
    res.statusCode = 404; res.end('{}');
  });
  await new Promise((r) => stub.listen(0, '127.0.0.1', r));
  const had = process.env.NOVA_OLLAMA_URL;
  process.env.NOVA_OLLAMA_URL = `http://127.0.0.1:${stub.address().port}`;
  try {
    const { setLocalPrefs, refreshLocalStatus } = await import('../lib/modelPrefs.js');
    await assert.rejects(() => setLocalPrefs({ model: 'qwen3.5:9b' }), /qwen3\.5:9b is not on this Mac; pulled: qwen3\.5:4b/);
    await assert.rejects(() => setLocalPrefs({ model: 'nomic-embed-text:latest' }), /is not on this Mac/, 'an embedding model cannot answer');
    const board = await setLocalPrefs({ model: 'qwen3.5:4b' });
    assert.equal(board.local.preferredModel, 'qwen3.5:4b');
    await refreshLocalStatus();
    assert.deepEqual(getModelPrefs().local.models, [{ id: 'qwen3.5:4b', sizeGB: 3.3, name: 'Qwen3.5 4B' }]);
  } finally {
    if (had === undefined) delete process.env.NOVA_OLLAMA_URL; else process.env.NOVA_OLLAMA_URL = had;
    stub.closeAllConnections();
    await new Promise((r) => stub.close(r));
    const { refreshLocalStatus, setLocalPrefs } = await import('../lib/modelPrefs.js');
    await refreshLocalStatus();
    await setLocalPrefs({ model: null });
  }
});

test('the local block survives lane writes, a fallback write and a whole-board reset', async () => {
  await clean();
  const { setLocalPrefs, setFallback, localFirst } = await import('../lib/modelPrefs.js');
  await setLocalPrefs({ first: false, model: 'qwen3.5:4b' });
  await setLanePref('coach', { model: 'haiku' });
  await setFallback({ enabled: false });
  await resetLanePref();
  assert.equal(localFirst(), false, 'a reset of the lanes leaves his local-first choice as he set it');
  assert.equal(getModelPrefs().local.preferredModel, 'qwen3.5:4b');
  await setLocalPrefs({ model: null });
});
