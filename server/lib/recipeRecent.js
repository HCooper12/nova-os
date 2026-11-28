// "RECENT" FOR THE RECIPE BANK (29 Nov 2026). Recipes by the day they were
// added, plus the reels he shared that did NOT become a recipe, so a failed
// import is visible instead of silently missing.
//
// Pure over (recipes, inbox records); loadRecent() is the thin I/O wrapper.
// Dates are HIS local day (localDateISO), never a UTC slice. A recipe's own
// `**Added:**` line wins; older recipes borrow the day of the inbox record
// that filed them; recipes with neither are only counted (olderCount).
import { localDateISO } from './localDate.js';

const DAY_MS = 86400000;
const SOCIAL_RE = /(instagram\.com|tiktok\.com|youtube\.com|youtu\.be|facebook\.com|fb\.watch)/i;

const dayOf = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : localDateISO(d);
};

/** "Recipe bank — A, B · with its photo (macros not set)" → ['A', 'B'] (as one string) */
export function destinationNames(destination) {
  let s = String(destination || '').replace(/^\s*Recipe bank\s*[—–-]\s*/i, '');
  if (s === String(destination || '')) return '';
  for (let i = 0; i < 3; i++) {
    s = s.replace(/\s*·\s*with its photo\s*$/i, '').replace(/\s*\((?:macros not set|read from your photos)\)\s*$/i, '').trim();
  }
  return s;
}

const namesRecipe = (destNames, name) => !!destNames && !!name && `, ${destNames}, `.includes(`, ${name}, `);

function urlOf(rec) {
  if (rec.url) return String(rec.url);
  const m = /https?:\/\/[^\s)>"]+/.exec(String(rec.text || ''));
  return m ? m[0] : null;
}

// the same reel is shared with different tracking params each time
function urlKey(u) {
  try {
    const p = new URL(u);
    return `${p.hostname.replace(/^www\./, '')}${p.pathname.replace(/\/$/, '')}`.toLowerCase();
  } catch { return String(u || '').toLowerCase(); }
}

const isFiled = (r) => r.status === 'filed';
const isRecipeRecord = (r) =>
  r.kind === 'recipe-video' || r.kind === 'recipe-scan' || /^Recipe from\b/.test(String(r.text || ''));

function viaFor(recipe, rec) {
  if (recipe.source?.url && SOCIAL_RE.test(recipe.source.url)) {
    return { kind: 'reel', label: recipe.source.label || null, url: recipe.source.url };
  }
  if (rec?.kind === 'recipe-video') return { kind: 'reel', label: recipe.source?.label || null, url: urlOf(rec) };
  if (rec?.kind === 'recipe-scan') return { kind: 'photos', label: null, url: null };
  if (recipe.addedAt && !recipe.source) return { kind: 'you', label: null, url: null };
  if (rec) return { kind: 'unknown', label: null, url: null };
  return { kind: 'unknown', label: null, url: null };
}

/** A short plain sentence for him, from the record's own error text. */
export function reasonFor(rec, recipes = []) {
  const err = String(rec.error || '');
  const dup = /^(.+?) is already in your collection/i.exec(err);
  if (dup) {
    const hit = recipes.find((r) => String(r.name).toLowerCase() === dup[1].trim().toLowerCase());
    return { title: dup[1].trim(), reason: 'already in your recipes', recipeId: hit ? hit.id : null };
  }
  const title = rec.creator || rec.author ? `Reel from ${rec.creator || rec.author}` : 'A reel you shared';
  if (/only (?:give|gives|gave|states?|shows?)[^.]*calories|only the calories/i.test(err)) return { title, reason: 'the video only gave the calories' };
  if (/no recipe in that video/i.test(err)) return { title, reason: 'no recipe in that video' };
  if (/instagram|yt-dlp|download|exited|video formats|redirect/i.test(err)) return { title, reason: "Instagram didn't load the video; Nova kept the link" };
  return { title, reason: rec.status === 'error' ? 'Nova kept the link and can try again' : "Nova couldn't read a recipe from it" };
}

export function buildRecent({ recipes = [], records = [], days = 30, now = Date.now() } = {}) {
  const cutoff = localDateISO(new Date(now - days * DAY_MS));
  const filedRecords = records
    .filter((r) => isFiled(r) && isRecipeRecord(r) && r.destination)
    .map((r) => ({ rec: r, names: destinationNames(r.destination), on: dayOf(r.createdAt) }))
    .filter((x) => x.names && x.on)
    .sort((a, b) => String(a.rec.createdAt).localeCompare(String(b.rec.createdAt)));

  const added = [];
  let olderCount = 0;
  recipes.forEach((recipe, idx) => {
    const match = filedRecords.find((x) => namesRecipe(x.names, recipe.name));
    const addedOn = recipe.addedAt || match?.on || null;
    if (!addedOn) { olderCount++; return; }
    if (addedOn < cutoff) return;
    added.push({ id: recipe.id, name: recipe.name, addedOn, via: viaFor(recipe, match?.rec), _i: idx });
  });
  added.sort((a, b) => b.addedOn.localeCompare(a.addedOn) || b._i - a._i);
  for (const a of added) delete a._i;

  // a later filed record for the same reel settles an earlier failure
  const filedVideos = records.filter((r) => r.kind === 'recipe-video' && isFiled(r));
  const notAdded = [];
  for (const rec of records) {
    if (rec.kind !== 'recipe-video' || (rec.status !== 'failed' && rec.status !== 'error')) continue;
    const on = dayOf(rec.createdAt);
    if (!on || on < cutoff) continue;
    const url = urlOf(rec);
    if (url && filedVideos.some((f) => urlOf(f) && urlKey(urlOf(f)) === urlKey(url) && String(f.createdAt) > String(rec.createdAt))) continue;
    const { title, reason, recipeId } = reasonFor(rec, recipes);
    const retry = rec.status === 'error' && !recipeId && !/only gave the calories|no recipe in that video/.test(reason);
    const action = recipeId ? { kind: 'open', recipeId } : retry ? { kind: 'retry', recordId: rec.id } : { kind: 'add', url };
    notAdded.push({ id: rec.id, on, title, reason, action, _t: String(rec.createdAt), _s: rec.status });
  }
  notAdded.sort((a, b) => b._t.localeCompare(a._t));
  const waiting = notAdded.filter((n) => n._s === 'error').length;
  for (const n of notAdded) { delete n._t; delete n._s; }

  return { days, added, notAdded, olderCount, counts: { added: added.length, notAdded: notAdded.length, waiting } };
}

export async function loadRecent(vaultPath, { days = 30, now = Date.now() } = {}) {
  const [{ loadRecipeData }, { listRecords }] = await Promise.all([import('./recipes.js'), import('./inboxStore.js')]);
  const data = await loadRecipeData(vaultPath).catch((e) => { if (e.code === 'ENOENT') return { recipes: [] }; throw e; });
  const records = await listRecords();
  return buildRecent({ recipes: data.recipes, records, days, now });
}
