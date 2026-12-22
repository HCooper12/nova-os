// Progress photos (mockup 145 frames 5 and 6): private by construction.
// Add, list, undo to .trash, 401 without his token through the REAL /api
// gate (lib/apiAuth.js), no image bytes in any JSON, the private no-store
// header, and Coach's eye: one call, two photos, scrubbed, kept as text.
import { mkdtemp, rm, readFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dataDir = await mkdtemp(path.join(tmpdir(), 'nova-photos-data-'));
process.env.NOVA_DATA_DIR = dataDir;

import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { addPhoto, listPhotos, trashPhoto, factsFor, PHOTOS_REL } from '../lib/progressPhotos.js';
import { coachEye, scrubPhotoReply, eyePrompt } from '../lib/coachEye.js';
import { apiAuth } from '../lib/apiAuth.js';
import { workoutsRouter } from '../routes/workouts.js';

const TOKEN = 'test-token-photos';
// a real 1x1 jpeg, and a marker string inside its base64 so a leak is findable
const JPEG_B64 = '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
const DATA_URL = `data:image/jpeg;base64,${JPEG_B64}`;
const BYTES_PROBE = JPEG_B64.slice(0, 24);

let vault;
let seq = 0;
const inboxRecords = [];
const deps = () => ({
  id: () => `ph${String(++seq).padStart(8, '0')}`,
  block: async () => ({ startedAt: '2026-11-10' }),
  day: async (d) => (d === '2026-12-22' ? { date: d, weightKg: 82.44, weightMeasuredOn: d } : { date: d, weightKg: 83, weightMeasuredOn: '2026-12-01' }),
  inbox: { createRecord: async (r) => { inboxRecords.push(r); return r; } },
});

test.before(async () => { vault = await mkdtemp(path.join(tmpdir(), 'nova-photos-vault-')); });
test.after(async () => { await rm(vault, { recursive: true, force: true }); await rm(dataDir, { recursive: true, force: true }); });

async function allJsonText(dir) {
  let out = '';
  if (!existsSync(dir)) return out;
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out += await allJsonText(p);
    else if (e.name.endsWith('.json')) out += await readFile(p, 'utf8');
  }
  return out;
}

test('factsFor: block week by date, and weight only when weighed THAT day', async () => {
  assert.deepEqual(await factsFor(vault, '2026-12-22', deps()), { blockWeek: 7, weightKg: 82.4 });
  assert.deepEqual(await factsFor(vault, '2026-12-15', deps()), { blockWeek: 6, weightKg: null });
  assert.deepEqual(await factsFor(vault, '2026-11-01', deps()), { blockWeek: null, weightKg: null });
});

test('add: file in the vault folder, index line, filed record with Undo, and no bytes in any JSON', async () => {
  const r = await addPhoto(vault, { dataUrl: DATA_URL, view: 'front', date: '2026-12-22' }, deps());
  assert.equal(r.photo.view, 'front');
  assert.equal(r.photo.weightKg, 82.4);
  assert.equal(r.photo.blockWeek, 7);
  assert.ok(!('file' in r.photo));
  assert.ok(existsSync(path.join(vault, PHOTOS_REL, `${r.photo.id}.jpg`)));
  const rec = inboxRecords.at(-1);
  assert.equal(rec.status, 'filed');
  assert.deepEqual(rec.undoData, { route: 'progress-photo', id: r.photo.id });
  assert.equal(rec.kind, 'progress-photo');
  // no image bytes anywhere a JSON is written or answered
  assert.ok(!JSON.stringify(r).includes(BYTES_PROBE));
  assert.ok(!JSON.stringify(rec).includes(BYTES_PROBE));
  assert.ok(!(await allJsonText(vault)).includes(BYTES_PROBE));
  assert.ok(!(await allJsonText(dataDir)).includes(BYTES_PROBE));
  assert.ok(!JSON.stringify(await listPhotos(vault)).includes('base64'));
});

test('add refuses what is not a photo, a bad view, and an empty body', async () => {
  await assert.rejects(addPhoto(vault, { dataUrl: 'data:text/plain;base64,aGk=', view: 'front' }, deps()), /not a photo/);
  await assert.rejects(addPhoto(vault, { dataUrl: DATA_URL, view: 'top' }, deps()), /front, side or back/);
  await assert.rejects(addPhoto(vault, { dataUrl: null, view: 'front' }, deps()), /not a photo/);
});

test('list newest first; undo moves the file into .trash and off the list', async () => {
  const older = await addPhoto(vault, { dataUrl: DATA_URL, view: 'front', date: '2026-11-10' }, deps());
  const list = await listPhotos(vault);
  assert.equal(list.photos[0].date, '2026-12-22');
  assert.equal(list.photos.at(-1).id, older.photo.id);
  const said = await trashPhoto(vault, older.photo.id);
  assert.match(said, /moved to Progress Photos\/\.trash/);
  assert.ok(!existsSync(path.join(vault, PHOTOS_REL, `${older.photo.id}.jpg`)));
  assert.ok(existsSync(path.join(vault, PHOTOS_REL, '.trash', `${older.photo.id}.jpg`)));
  assert.ok(!(await listPhotos(vault)).photos.some((p) => p.id === older.photo.id));
  assert.match(await trashPhoto(vault, older.photo.id), /already gone/);
});

test('the inbox Undo of an added photo goes through undoRoute to .trash', async () => {
  const { undoFiling } = await import('../lib/inbox.js');
  const r = await addPhoto(vault, { dataUrl: DATA_URL, view: 'back', date: '2026-12-20' }, deps());
  const said = await undoFiling(vault, inboxRecords.at(-1).undoData);
  assert.match(said, /back photo from 2026-12-20 moved/);
  assert.ok(existsSync(path.join(vault, PHOTOS_REL, '.trash', `${r.photo.id}.jpg`)));
});

function start() {
  return new Promise((resolve) => {
    const app = express();
    app.use(express.json({ limit: '40mb' }));
    app.use('/api', apiAuth(TOKEN));
    app.use('/api', workoutsRouter(vault));
    const srv = app.listen(0, '127.0.0.1', () => resolve({ srv, base: `http://127.0.0.1:${srv.address().port}/api` }));
  });
}

test('every photo route answers 401 without his token, through the real /api gate', async (t) => {
  const { srv, base } = await start();
  t.after(() => srv.close());
  const { photos } = await listPhotos(vault);
  const id = photos[0].id;
  for (const [method, p] of [['GET', '/train/photos'], ['GET', `/train/photos/${id}`], ['POST', '/train/photos'], ['POST', '/train/photos/look']]) {
    const none = await fetch(base + p, { method });
    assert.equal(none.status, 401, `${method} ${p}`);
    const body = await none.text();
    assert.ok(!body.includes(BYTES_PROBE));
    const wrong = await fetch(base + p, { method, headers: { Authorization: 'Bearer nope' } });
    assert.equal(wrong.status, 401, `${method} ${p} wrong token`);
  }
});

test('with the token: the image is served private and no-store, the list has no bytes', async (t) => {
  const { srv, base } = await start();
  t.after(() => srv.close());
  const auth = { Authorization: `Bearer ${TOKEN}` };
  const listRes = await fetch(`${base}/train/photos`, { headers: auth });
  assert.equal(listRes.headers.get('cache-control'), 'private, no-store');
  const list = await listRes.json();
  assert.ok(!JSON.stringify(list).includes(BYTES_PROBE));
  const img = await fetch(`${base}/train/photos/${list.photos[0].id}`, { headers: auth });
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('cache-control'), 'private, no-store');
  assert.equal(img.headers.get('content-type'), 'image/jpeg');
  assert.equal(Buffer.from(await img.arrayBuffer()).toString('base64'), JPEG_B64);
  const missing = await fetch(`${base}/train/photos/zzzzzzzzzzzz`, { headers: auth });
  assert.equal(missing.status, 404);
  const traversal = await fetch(`${base}/train/photos/..%2Fphotos.json`, { headers: auth });
  assert.equal(traversal.status, 404);
});

test('scrubPhotoReply: body fat, percentages, measurements and mass guesses go; weights from the log stay', () => {
  const r = scrubPhotoReply('You look about 15% body fat. Body fat around 14 percent. Arms 2 cm bigger. Maybe 2 kg of muscle. At 82.4 kg your shoulders look fuller.');
  assert.ok(!/15%|14 percent|2 cm|2 kg of muscle/.test(r.text));
  assert.match(r.text, /At 82\.4 kg your shoulders look fuller/);
  assert.match(r.text, /\[a measurement Nova cannot make from a photo\]/);
  assert.ok(!r.text.includes('video'));
  assert.equal(r.hits, 4);
  assert.equal(scrubPhotoReply('I cannot judge body fat from a photo.').hits, 0);
});

test('coachEye: one call, exactly two photos (earlier first), the lens and the facts, scrubbed and kept as text', async () => {
  const a = await addPhoto(vault, { dataUrl: DATA_URL, view: 'side', date: '2026-12-01' }, deps());
  const b = await addPhoto(vault, { dataUrl: DATA_URL, view: 'side', date: '2026-12-22' }, deps());
  const calls = [];
  const run = async (prompt, { paths }) => { calls.push({ prompt, paths }); return 'Your shoulders look fuller, about 12% body fat.'; };
  const out = await coachEye(vault, [b.photo.id, a.photo.id], { run, laneEnabled: () => true, facts: async () => 'YOUR PROGRAM PAGE: goal facts' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].paths.length, 2);
  assert.ok(calls[0].paths[0].endsWith(`${a.photo.id}.jpg`));
  assert.match(calls[0].prompt, /NOVA OPERATING LENS/);
  assert.match(calls[0].prompt, /YOUR PROGRAM PAGE: goal facts/);
  assert.match(calls[0].prompt, /weighed 82\.4 kg that day/);
  assert.ok(!calls[0].prompt.includes(BYTES_PROBE));
  assert.deepEqual(out.pair, [a.photo.id, b.photo.id]);
  assert.ok(!/12%/.test(out.text));
  assert.equal(out.scrubbed, 1);
  const { looks } = await listPhotos(vault);
  assert.equal(looks.length, 1);
  assert.equal(looks[0].text, out.text);
  assert.ok(!(await allJsonText(vault)).includes(BYTES_PROBE));
});

test('coachEye refuses one photo, a missing photo, and a switched-off lane, with no call made', async () => {
  const { photos } = await listPhotos(vault);
  let called = 0;
  const run = async () => { called++; return 'x'; };
  await assert.rejects(coachEye(vault, [photos[0].id], { run, laneEnabled: () => true }), /exactly two/);
  await assert.rejects(coachEye(vault, [photos[0].id, 'zzzzzzzzzzzz'], { run, laneEnabled: () => true, facts: async () => '' }), /no longer in Progress Photos/);
  await assert.rejects(coachEye(vault, [photos[0].id, photos[1].id], { run, laneEnabled: () => false }), /switched off/);
  assert.equal(called, 0);
});

test('eyePrompt forbids estimates and names both files', () => {
  const p = eyePrompt({ older: { view: 'front', date: '2026-12-01', blockWeek: 4, weightKg: null }, newer: { view: 'front', date: '2026-12-22', blockWeek: 7, weightKg: 82.4 }, olderPath: '/v/a.jpg', newerPath: '/v/b.jpg', facts: 'F' });
  assert.match(p, /Never estimate body fat/);
  assert.match(p, /\/v\/a\.jpg/);
  assert.match(p, /\/v\/b\.jpg/);
  assert.match(p, /not weighed that day/);
});
