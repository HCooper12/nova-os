// leader.json, WRITTEN UNDER ONE LOCK. The REFLECT pipe, the daily lane, the
// research run and the growth screen's writes all share the file. Writers
// landing together must not lose an update, and a file that does not parse
// must never be read as empty and written over (that wiped profile, research
// and daily at once). Temp data dir and temp vault BEFORE any import; every
// word is invented.
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dataDir = await mkdtemp(path.join(tmpdir(), 'nova-leader-lock-'));
const vault = await mkdtemp(path.join(tmpdir(), 'nova-leader-lock-vault-'));
process.env.NOVA_DATA_DIR = dataDir;

import test from 'node:test';
import assert from 'node:assert/strict';

const L = await import('../lib/leader.js');
const G = await import('../lib/leaderGrowth.js');

const FILE = path.join(dataDir, 'leader.json');

test.after(async () => {
  await rm(dataDir, { recursive: true, force: true });
  await rm(vault, { recursive: true, force: true });
});

test('writers landing together each keep their update, and leave no tmp file behind', async () => {
  await rm(FILE, { force: true });
  const said = Array.from({ length: 8 }, (_, i) => `An invented struggle number ${i}`);
  await Promise.all([
    ...said.map((t) => L.applyLeaderReflection({ struggles: [t] })),
    L.updateLeaderState((s) => { s.lastResearchAt = '2026-12-01T00:00:00.000Z'; }),
    L.updateLeaderState((s) => { s.daily.push({ date: '2026-12-06', kind: 'try', title: 'Invented', line: 'Invented line.' }); }),
  ]);
  const s = await L.readLeaderState();
  assert.deepEqual(s.profile.struggles.map((x) => x.text).sort(), [...said].sort(), 'no reflection lost');
  assert.equal(s.lastResearchAt, '2026-12-01T00:00:00.000Z');
  assert.equal(s.daily.length, 1);
  JSON.parse(await readFile(FILE, 'utf8'));
  assert.ok(!(await readdir(dataDir)).some((f) => f.endsWith('.tmp')));
});

test('a growth write and a reflection landing together both stand', async () => {
  await writeFile(FILE, JSON.stringify({ profile: { struggles: [{ text: 'An invented rota clash', at: new Date().toISOString() }], working: [] }, research: [], daily: [], spacing: {} }), 'utf8');
  const g = await G.readGrowthView();
  const id = g.work[0].id;
  await Promise.all([
    G.sortWork(vault, { id, action: 'sorted' }),
    L.applyLeaderReflection({ working: ['An invented win'] }),
  ]);
  const s = await L.readLeaderState();
  assert.ok(s.profile.struggles[0].resolvedAt, 'the sort stands');
  assert.equal(s.profile.working[0]?.text, 'An invented win', 'and so does the reflection');
});

test('a leader.json that does not parse is kept: readers get empty, every writer refuses', async () => {
  const broken = '{ "profile": { "struggles": [ {"text": "An invented thing"';
  await writeFile(FILE, broken, 'utf8');
  const errors = [];
  const was = console.error;
  console.error = (...a) => { errors.push(a.join(' ')); };
  try {
    assert.deepEqual((await L.readLeaderState()).profile.struggles, [], 'a card reads honest absence');
    await assert.rejects(L.applyLeaderReflection({ struggles: ['An invented new struggle'] }), /could not be read/);
    await assert.rejects(L.updateLeaderState((s) => { s.daily = []; }), (e) => e.unreadable === true);
    await assert.rejects(G.sortWork(vault, { id: 's-00000000', action: 'sorted' }), /could not be read/);
  } finally {
    console.error = was;
  }
  assert.equal(await readFile(FILE, 'utf8'), broken, 'nothing was written over it');
  assert.ok(errors.some((e) => /leader\.json could not be read/.test(e)), 'the cause is logged');
});

test('the growth store refuses the same way, and a focus started over a broken leader.json still starts', async () => {
  await writeFile(FILE, '[1, 2', 'utf8');
  const was = console.error;
  console.error = () => {};
  try {
    const out = await G.startFocus(vault, { catalogueId: 'say-early' });
    assert.equal(out.ok, true, 'the focus is in the growth store');
    assert.equal(await readFile(FILE, 'utf8'), '[1, 2', 'the broken leader.json is untouched');
  } finally {
    console.error = was;
  }
});
