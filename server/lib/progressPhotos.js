// PROGRESS PHOTOS (mockup 145 frames 5 and 6, approved 22 Dec 2026).
//
// His words on approving it: "Ensure that the photos are private and only I
// am able to see it with nothing being published publicly ... Coach can see
// the photos I allow." So this file is the ONE place a progress photo's
// bytes are read or written, and the rules are in the code, not a comment:
//
// - The files live in his vault, `Wiki/Health/Progress Photos/`, beside an
//   index (`photos.json`): id, date, view, block week, the weight measured
//   THAT day (or null), and the file's name. Never a thumbnail, never a
//   data URL: listPhotos() returns the index only, and a test reads every
//   JSON this module writes for image bytes.
// - The bytes leave the server through ONE route (GET /api/train/photos/:id,
//   routes/workouts.js), behind the /api token, with `Cache-Control:
//   private, no-store`. The request log prints the URL, which holds an id
//   and nothing else.
// - Adding one is filed on the inbox rails with Undo. Undo moves the file
//   into the folder's `.trash` (the pattern artifacts.js uses for a
//   document), so a slip is never a deletion.
// - Coach sees a photo only when he taps "Ask Coach to look at these two"
//   (lib/coachEye.js), and only those two.

import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createWriteLock } from './vaultStateFile.js';
import { PHOTO_WALL_REL } from './photoWall.js';

export const PHOTOS_REL = PHOTO_WALL_REL;
export const VIEWS = ['front', 'side', 'back'];
const INDEX = 'photos.json';
const MIME_EXT = { 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic' };
export const EXT_MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic' };
const DATA_URL_RE = /^data:(image\/(?:jpeg|jpg|png|webp|heic));base64,([A-Za-z0-9+/=\s]+)$/;
// a phone photo shrunk on the device is well under this; the limit keeps a
// raw 48 MP frame from filling the vault
export const MAX_BYTES = 12 * 1024 * 1024;
const ID_RE = /^[a-z0-9]{8,16}$/;

const withLock = createWriteLock();
const dirOf = (vaultPath) => path.join(vaultPath, PHOTOS_REL);
const indexOf = (vaultPath) => path.join(dirOf(vaultPath), INDEX);
const iso = (d) => new Date(d).toISOString();

export async function readIndex(vaultPath) {
  const f = indexOf(vaultPath);
  if (!existsSync(f)) return { photos: [], looks: [] };
  const raw = JSON.parse(await readFile(f, 'utf8'));
  return { photos: Array.isArray(raw.photos) ? raw.photos : [], looks: Array.isArray(raw.looks) ? raw.looks : [] };
}
async function writeIndex(vaultPath, idx) {
  await mkdir(dirOf(vaultPath), { recursive: true });
  const f = indexOf(vaultPath);
  const tmp = `${f}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(idx, null, 2) + '\n');
  await rename(tmp, f);
}

// what the page reads: newest first, metadata only
export async function listPhotos(vaultPath) {
  const idx = await readIndex(vaultPath);
  const photos = idx.photos
    .filter((p) => !p.trashed)
    .map(({ id, date, view, blockWeek, weightKg, addedAt }) => ({ id, date, view, blockWeek: blockWeek ?? null, weightKg: weightKg ?? null, addedAt }))
    .sort((a, b) => (b.date === a.date ? String(b.addedAt).localeCompare(String(a.addedAt)) : b.date.localeCompare(a.date)));
  const live = new Set(photos.map((p) => p.id));
  const looks = idx.looks.filter((l) => l.pair?.every((id) => live.has(id)))
    .map(({ pair, text, at, scrubbed }) => ({ pair, text, at, scrubbed: scrubbed || 0 }));
  return { photos, looks };
}

// The facts a new photo carries, read by code: the block week from the
// block he set, and the weight only if he was weighed THAT day (a carried
// weight from last week is not that day's weight, so it is null).
export async function factsFor(vaultPath, date, deps = {}) {
  const block = await (deps.block ? deps.block() : import('./trainingBlocks.js').then((m) => m.getBlock(vaultPath))).catch(() => null);
  let blockWeek = null;
  if (block?.startedAt && date >= block.startedAt) {
    blockWeek = Math.floor((Date.parse(`${date}T12:00:00`) - Date.parse(`${block.startedAt}T12:00:00`)) / (7 * 86400000)) + 1;
  }
  const day = await (deps.day ? deps.day(date) : import('./healthData.js').then((m) => m.loadDay(date))).catch(() => null);
  const weighed = day && Number(day.weightKg) > 0 && (day.weightMeasuredOn || day.date || date) === date && !day.weightCarried;
  return { blockWeek, weightKg: weighed ? Math.round(Number(day.weightKg) * 10) / 10 : null };
}

// Add one: the file, its index line, and a filed inbox record whose Undo
// trashes it. The record says what was added (a view and a date), never the
// image. Returns the index entry (no bytes).
export async function addPhoto(vaultPath, { dataUrl, view, date, now = new Date() }, deps = {}) {
  const m = typeof dataUrl === 'string' ? dataUrl.match(DATA_URL_RE) : null;
  if (!m) throw new Error('that file is not a photo Nova can keep (a jpeg, png, webp or heic)');
  if (!VIEWS.includes(view)) throw new Error(`the view must be front, side or back`);
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) ? date : iso(now).slice(0, 10);
  const buffer = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
  if (!buffer.length) throw new Error('the photo arrived empty');
  if (buffer.length > MAX_BYTES) throw new Error(`the photo is ${Math.round(buffer.length / 1048576)} MB, over the ${MAX_BYTES / 1048576} MB a progress photo may be`);
  const ext = MIME_EXT[m[1]];
  const id = (deps.id || (() => randomUUID().replace(/-/g, '').slice(0, 12)))();
  const facts = await factsFor(vaultPath, day, deps);
  const entry = { id, date: day, view, blockWeek: facts.blockWeek, weightKg: facts.weightKg, file: `${id}.${ext}`, addedAt: iso(now) };
  await withLock(async () => {
    await mkdir(dirOf(vaultPath), { recursive: true });
    await writeFile(path.join(dirOf(vaultPath), entry.file), buffer);
    const idx = await readIndex(vaultPath);
    idx.photos.push(entry);
    await writeIndex(vaultPath, idx);
  });
  const { createRecord } = deps.inbox || await import('./inboxStore.js');
  const label = `${view.charAt(0).toUpperCase()}${view.slice(1)} photo, ${new Date(`${day}T12:00:00`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}`;
  const record = await createRecord({
    id: randomUUID().slice(0, 8), kind: 'progress-photo', source: 'train', mode: 'auto', status: 'filed', auto: true,
    text: label, createdAt: iso(now), filedAt: iso(now),
    destination: `${PHOTOS_REL}/ (private: seen only in Nova, behind your sign-in)`,
    decision: { route: 'progress-photo', confidence: 'high', title: label, reason: 'You added it on Your program', payload: { id, view, date: day } },
    undoData: { route: 'progress-photo', id },
  });
  const { file: _f, ...pub } = entry;
  return { photo: pub, recordId: record.id };
}

// The undo: the file into `.trash`, its index line marked, so a restore is
// one move back. Never a deletion.
export async function trashPhoto(vaultPath, id) {
  if (!ID_RE.test(String(id || ''))) throw new Error('not a photo id');
  return withLock(async () => {
    const idx = await readIndex(vaultPath);
    const p = idx.photos.find((x) => x.id === id);
    if (!p || p.trashed) return 'that photo was already gone';
    const from = path.join(dirOf(vaultPath), p.file);
    const trashDir = path.join(dirOf(vaultPath), '.trash');
    await mkdir(trashDir, { recursive: true });
    if (existsSync(from)) await rename(from, path.join(trashDir, p.file));
    p.trashed = iso(new Date());
    await writeIndex(vaultPath, idx);
    return `the ${p.view} photo from ${p.date} moved to Progress Photos/.trash`;
  });
}

// The bytes, for the one route that serves them. Null when it is not there.
export async function photoFile(vaultPath, id) {
  if (!ID_RE.test(String(id || ''))) return null;
  const { photos } = await readIndex(vaultPath);
  const p = photos.find((x) => x.id === id && !x.trashed);
  if (!p) return null;
  const full = path.join(dirOf(vaultPath), p.file);
  if (!existsSync(full)) return null;
  const ext = path.extname(p.file).slice(1);
  return { full, mime: EXT_MIME[ext] || 'application/octet-stream', entry: p };
}

// Coach's look at a pair, kept beside the pair as text (the index's `looks`)
export async function saveLook(vaultPath, pair, text, { scrubbed = 0, now = new Date() } = {}) {
  return withLock(async () => {
    const idx = await readIndex(vaultPath);
    const key = [...pair].join('|');
    idx.looks = idx.looks.filter((l) => l.pair.join('|') !== key);
    idx.looks.push({ pair: [...pair], text: String(text), scrubbed, at: iso(now) });
    await writeIndex(vaultPath, idx);
  });
}
