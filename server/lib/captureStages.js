// PROOF THAT A CAPTURE LANDED (22 Dec 2026, mockup 146, his yes). His words:
// "I am not always sure … when I'm adding links to be automatically added to
// my inbox … whether it has been done because there is no clarification of
// this being successful."
//
// A capture record carries `stages`, written by CODE at the moment each step
// really happens, never ahead of it:
//   mac    the record exists on the Mac            { at }
//   read   the link or the words were read         { at, ok: true, what? }
//          or the read failed, with its real cause { at, ok: false, cause }
//   saved  the destination was written             { at, ok: true, destination }
//          or the write failed                     { at, ok: false, cause }
// The phone holds the first step ("Phone") itself: the client knows when it
// sent the capture, the Mac cannot. Nothing here is ever stamped by a reader,
// and a stage that did not happen is simply absent.
//
// Pure helpers, so every lane writes the same shape.

import { plainCause } from './plainCause.js';

export const STAGE_KEYS = Object.freeze(['mac', 'read', 'saved']);

const iso = (now) => (now instanceof Date ? now : new Date(now ?? Date.now())).toISOString();

/** The first stage, for a record being created now. */
export function madeStages(now = new Date()) {
  return { mac: { at: iso(now) } };
}

/** The record's stages with one more set, as a patch for updateRecord. */
export function stagePatch(record, key, data, now = new Date()) {
  if (!STAGE_KEYS.includes(key)) throw new Error(`"${key}" is not a capture stage`);
  return { stages: { ...(record?.stages || {}), [key]: { at: iso(now), ...data } } };
}

/** A step that worked. */
export const passed = (record, key, extra = {}, now = new Date()) => stagePatch(record, key, { ok: true, ...extra }, now);

/** A step that failed: the cause is the plain one code saw (plainCause.js). */
export const failed = (record, key, err, now = new Date()) => stagePatch(record, key, { ok: false, cause: plainCause(err) }, now);

/** The site a link came from, for "shared 9:40 from Instagram". Pure. */
const HOSTS = { 'instagram.com': 'Instagram', 'tiktok.com': 'TikTok', 'youtube.com': 'YouTube', 'youtu.be': 'YouTube', 'facebook.com': 'Facebook', 'x.com': 'X', 'twitter.com': 'X', 'pinterest.com': 'Pinterest' };
export function linkHost(url) {
  try {
    const h = new URL(String(url)).hostname.replace(/^(www|m|vt|vm)\./, '');
    const known = Object.keys(HOSTS).find((k) => h === k || h.endsWith(`.${k}`));
    return known ? HOSTS[known] : h;
  } catch { return null; }
}
