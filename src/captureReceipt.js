// PROOF THAT A CAPTURE LANDED (mockup 146, approved 22 Dec 2026). Mockup
// 142's shopping receipt, applied to what he sends the Inbox. His words: "I am
// not always sure … when I'm adding links to be automatically added to my
// inbox … whether it has been done because there is no clarification of this
// being successful."
//
// One pure reader, shared by both Inbox idioms (and the tests), of a capture
// record into:
//   rail   four nodes on one hairline, PHONE · MAC · READ · SAVED. The phone
//          step is the phone's own (it holds or sent the capture); the other
//          three tick ONLY from the record's `stages`, which code on the Mac
//          writes as each really happens (server/lib/captureStages.js). A
//          stage that failed shows "!" and its cause; one in progress shows
//          as working; one that has not happened is empty.
//   say    one sentence: what is happening now, or what it became
//   hue    the destination's own colour (recipes are Fuel's warm amber, a
//          failure is gold, "not yet decided"; held on the phone is Nova's
//          violet)
// The record shapes it reads are the server's contract: `stages`, `receipt`
// (recipe-video), `door`, `host`, `queued` / `pendingLocally` (the phone's).

export const RAIL = ['phone', 'mac', 'read', 'saved'];
const LABEL = { phone: 'Phone', mac: 'Mac', read: 'Read', saved: 'Saved' };

const VIDEO_HOSTS = /instagram|tiktok|youtube|youtu\.be|facebook|vimeo/i;
export const linkOf = (text) => (String(text || '').match(/https?:\/\/[^\s<>"]+/) || [])[0] || null;
// "instagram.com/reel/…", the way the box showed what he pasted
export function shortLink(url) {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, '');
    const first = u.pathname.split('/').filter(Boolean)[0];
    return first ? `${host}/${first}/…` : host;
  } catch { return String(url || '').slice(0, 40); }
}
const nounOf = (url) => (/instagram\.com\/(reel|p)\//i.test(url || '') ? 'reel' : VIDEO_HOSTS.test(url || '') ? 'video' : 'page');

/**
 * The four nodes and how far the line is filled. `record` is an Inbox record
 * (or the phone's provisional / queued copy of one). Pure.
 * → { nodes: [{ key, label, state: 'done'|'now'|'fail'|'todo' }], fill: 0..1, failed: stage|null }
 */
export function railOf(record) {
  const r = record || {};
  const st = r.stages || {};
  const legacy = !r.stages;
  // the phone's own copy, sent and not yet answered (or held, below)
  const onPhoneOnly = !!r.pendingLocally;
  const state = { phone: 'done', mac: 'todo', read: 'todo', saved: 'todo' };
  if (r.queued) {
    // held in the Outbox: nothing has reached the Mac
  } else if (onPhoneOnly) {
    state.mac = 'now';
  } else {
    state.mac = 'done';
    const stamp = (key) => {
      const s = st[key];
      if (s?.ok === false) return 'fail';
      if (s && s.ok !== false) return 'done';
      return null;
    };
    state.read = stamp('read') || (legacy && ['filed', 'pending'].includes(r.status) && r.decision ? 'done' : null) || 'todo';
    state.saved = stamp('saved') || (legacy && r.status === 'filed' ? 'done' : null) || 'todo';
    if (r.status === 'classifying') {
      if (state.read === 'todo') state.read = 'now';
      else if (state.read === 'done' && state.saved === 'todo') state.saved = 'now';
    }
    // a record that stopped with no stage to blame (a restart reaped it):
    // the first step not done is where it stopped, never a tick
    if ((r.status === 'error' || r.status === 'failed') && state.read !== 'fail' && state.saved !== 'fail') {
      if (state.read === 'todo' || state.read === 'now') state.read = r.status === 'failed' && st.read?.ok ? 'done' : 'fail';
      else if (state.saved !== 'done') state.saved = r.status === 'failed' ? 'todo' : 'fail';
    }
  }
  const nodes = RAIL.map((key) => ({ key, label: LABEL[key], state: state[key] }));
  let reached = 0;
  for (let i = 0; i < nodes.length; i += 1) { if (nodes[i].state === 'done') reached = i; else break; }
  const failed = nodes.find((n) => n.state === 'fail')?.key || null;
  return { nodes, fill: reached / (RAIL.length - 1), failed };
}

const causeOf = (r, key) => {
  const c = r?.stages?.[key]?.cause || null;
  return c ? String(c).replace(/\.$/, '') : null;
};
const plainError = (r) => String(r?.error || '').replace(/\.$/, '') || null;

/** "Burger bowls … is done" style: the lines his labels already count. */
export function countedLine(counted) {
  const names = (counted?.names || []).filter(Boolean);
  if (!names.length) return null;
  if (names.length === 1) return `${names[0]} is done`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are done`;
  return `${names.length} are done`;
}

/**
 * The recipe receipt (frames 1, 2, 6): `record` is the recipe-video job,
 * `card` its recipe card (the record the recipe was filed on), `rotRecord`
 * the rotation tap's record when there is one. Pure.
 */
export function recipeReceipt(record, { card = null, rotRecord = null } = {}) {
  const r = record || {};
  const url = linkOf(r.text);
  const noun = nounOf(url);
  const rail = railOf(r);
  const rc = r.receipt || null;
  const base = { kind: 'recipe', id: r.id, hue: 'fuel', rail, link: url ? shortLink(url) : null };
  if (r.queued) return { ...base, hue: 'held', mode: 'rail', say: { lead: 'Held on this phone.', rest: 'Your Mac is out of reach. This link sends itself when you are back in range.' } };
  if (rail.nodes[1].state === 'now') return { ...base, mode: 'rail', showLink: true, say: { lead: 'Sending it to your Mac.', rest: '' } };
  if (rail.failed === 'read') {
    return { ...base, hue: 'fail', mode: 'rail', say: { lead: `Could not read the ${noun}.`, rest: `${causeOf(r, 'read') || plainError(r) || 'It stopped without saying why'}. The link is kept and nothing was guessed.` }, retry: r.status === 'error', keepLink: true };
  }
  if (r.status === 'classifying') {
    if (rail.nodes[2].state === 'now') {
      return { ...base, mode: 'rail', showLink: true, say: noun === 'page'
        ? { lead: 'Reading the page.', rest: 'Its recipe, then its photo. You can leave; it finishes without you.' }
        : { lead: `Reading the ${noun}.`, rest: 'Its caption, then a frame of the finished food. You can leave; it finishes without you.' } };
    }
    return { ...base, mode: 'rail', showLink: true, say: { lead: 'Read.', rest: 'Saving it to your recipes.' } };
  }
  if (r.status === 'failed' && !rc) {
    return { ...base, hue: 'fail', mode: 'rail', say: { lead: 'Read, and nothing saved.', rest: `${plainError(r) || 'Nothing could be filed'}.` }, keepLink: true };
  }
  if (r.keptAsLink) return { ...base, hue: 'fail', mode: 'rail', say: { lead: 'Kept as a link.', rest: `${r.destination || 'A note in your vault'}.` }, undo: true };
  if (rail.failed === 'saved') {
    return { ...base, hue: 'fail', mode: 'rail', say: { lead: 'Could not save it.', rest: `${causeOf(r, 'saved') || 'The write stopped'}. The recipe waits in your Inbox for your yes.` } };
  }
  if (rc?.waiting) {
    return { ...base, mode: 'rail', say: { lead: 'Read, and waiting for your yes.', rest: `${rc.name} came without a method, so it waits in Needs you before it goes in.` } };
  }
  if (!rc) {
    // a reel of a recipe he already had: what it filled in
    return { ...base, mode: 'rail', say: { lead: 'Saved.', rest: `${String(r.destination || 'Filed').replace(/ — /g, ': ')}.` } };
  }
  // SAVED (frame 2): the recipe page's own look, three honest counts
  if (card && card.status === 'undone') {
    return { ...base, mode: 'rail', say: { lead: 'Taken back out.', rest: `${rc.name} is no longer in your recipes.` } };
  }
  if (card && card.status === 'filed' && card.decision && card.decision.route !== 'recipe') {
    return { ...base, mode: 'rail', say: { lead: 'Moved.', rest: `${card.destination || 'Filed somewhere else'}.` } };
  }
  const counted = rc.counted;
  const rotation = rc.rotation && rotRecord?.status === 'filed' ? { ...rc.rotation, recordId: rotRecord.id } : null;
  return {
    ...base,
    mode: 'saved',
    recipeId: rc.recipeId,
    cardId: rc.cardId,
    name: rc.name,
    counts: [
      { key: 'ing', value: String(rc.ingredients), of: null, label: 'ingredients', quiet: false },
      counted
        ? { key: 'lab', value: String(counted.labels), of: `of ${counted.of}`, label: 'counted from your labels', quiet: false }
        : { key: 'lab', value: 'not yet', of: null, label: 'counted from your labels', quiet: true },
      rc.macrosSet
        ? { key: 'mac', value: 'set', of: null, label: 'macros, from the source', quiet: false }
        : { key: 'mac', value: 'not set', of: null, label: 'macros, never guessed', quiet: true },
    ],
    countedNote: countedLine(counted),
    macrosSet: !!rc.macrosSet,
    rotation,
    more: rc.more || 0,
  };
}

/** The slot picker (frame 3): his real slots in the server's order, each in
 * its hue, the one holding the fewest meals marked suggested. Pure.
 * `slotDefs` [{ key, name, label, hue }] from valsRecipes; `rotation` the
 * server's { order, labels, options }. */
export function slotChoices(rotation, slotDefs) {
  const order = rotation?.order || slotDefs.map((s) => s.key);
  const defs = order.filter((k) => k !== 'extra').map((key) => {
    const d = slotDefs.find((s) => s.key === key);
    return { key, name: d?.name || rotation?.labels?.[key] || key, letter: d?.label || '+', hue: d?.hue || '199,99,99', meals: (rotation?.options?.[key] || []).length };
  });
  const fewest = defs.length ? Math.min(...defs.map((d) => d.meals)) : 0;
  const pick = defs.find((d) => d.meals === fewest)?.key || null;
  return defs.map((d) => ({ ...d, suggested: d.key === pick, sub: `${d.meals} meal${d.meals === 1 ? '' : 's'}${d.key === pick ? ' · suggested' : ''}` }));
}

const WHERE_WORD = {
  shopping: 'On your shopping list', todo: 'On your to-do list', note: 'A note in your vault', idea: 'In your ideas', journal: 'In your journal',
  reminder: 'A reminder', food: 'In your food log', expense: 'In Money', stash: 'In your Stash', taste: 'In your taste',
};

/** The rail and sentence under any other capture's row (wishlist, video,
 * shopping, a note…): the same steps, its own destination word and hue. */
export function captureProof(record, { hue = null } = {}) {
  const r = record || {};
  const rail = railOf(r);
  const url = linkOf(r.text);
  const isLink = !!url;
  if (r.queued) return { rail, hue: 'held', say: { lead: 'Held on this phone.', rest: `Your Mac is out of reach. ${isLink ? 'This link sends' : 'This sends'} itself when you are back in range.` } };
  if (rail.nodes[1].state === 'now') return { rail, hue, say: { lead: 'Sending it to your Mac.', rest: '' } };
  const failCause = rail.failed ? causeOf(r, rail.failed) || plainError(r) : null;
  if (r.kind === 'wishlist') {
    if (rail.failed) return { rail, hue: 'fail', say: { lead: 'Not added to your Wishlist.', rest: `${failCause || 'It stopped without saying why'}.` } };
    if (r.status === 'classifying') return { rail, hue, say: rail.nodes[2].state === 'now' ? { lead: 'Reading the page.', rest: 'Its name, price and photo. You can leave; it finishes without you.' } : { lead: 'Read.', rest: 'Adding it to your Wishlist.' } };
    if (r.status === 'undone') return { rail, hue, say: { lead: 'Taken back off.', rest: 'It is no longer on your Wishlist.' } };
    return { rail, hue, say: { lead: 'On your Wishlist.', rest: `${String(r.destination || 'Wishlist').replace(/^Wishlist · /, 'Under ')}.` } };
  }
  if (r.kind === 'video') {
    if (rail.failed) return { rail, hue: 'fail', say: { lead: 'Could not watch it.', rest: `${failCause || 'It stopped without saying why'}. The link is kept; Try again in Filed.` } };
    if (r.status === 'classifying') return { rail, hue, say: rail.nodes[2].state === 'now' ? { lead: 'Watching it.', rest: 'Its words, then what it is worth to you. You can leave; it finishes without you.' } : { lead: 'Watched.', rest: 'Writing its page in your vault.' } };
    if (r.status === 'undone') return { rail, hue, say: { lead: 'Taken back out.', rest: 'Its page is gone from your vault.' } };
    return { rail, hue, say: { lead: 'Saved.', rest: `${String(r.destination || 'Its page is in your vault').replace(/ — /g, ': ')}.` } };
  }
  // a thought, a thing to buy, a to-do: sorted, then filed
  if (r.status === 'classifying') return { rail, hue, say: { lead: 'Sorting it.', rest: 'Nova reads what it is, then files it.' } };
  if (r.status === 'undone') return { rail, hue, say: { lead: 'Undone.', rest: 'Nothing of it is left where it went.' } };
  if (r.decision?.unsorted || rail.failed === 'read') return { rail, hue: 'fail', say: { lead: 'Not sorted yet.', rest: `${failCause ? `${failCause}. ` : ''}Pick a place on its tag.` } };
  if (rail.failed === 'saved') return { rail, hue: 'fail', say: { lead: 'Read, and not saved.', rest: `${failCause || 'The write stopped'}. It waits in Needs you.` } };
  if (r.status === 'pending') return { rail, hue, say: { lead: 'Read, and waiting for your yes.', rest: 'It is in Needs you.' } };
  if (r.status === 'filed') return { rail, hue, say: { lead: `${WHERE_WORD[r.decision?.route] || 'Saved'}.`, rest: '' } };
  return { rail, hue, say: { lead: '', rest: '' } };
}

/** "In your recipes · shared 9:40 from Instagram" (frame 5). Pure. */
export function sharedLine(record, now = new Date()) {
  const at = new Date(record?.createdAt || 0);
  if (Number.isNaN(at.getTime())) return 'In your recipes';
  const sameDay = at.toDateString() === now.toDateString();
  const time = at.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }).replace(/\s?(am|pm)$/i, '');
  const day = sameDay ? '' : `${at.toLocaleDateString('en-AU', { weekday: 'short' })} `;
  return `In your recipes · shared ${day}${time}${record?.host ? ` from ${record.host}` : ''}`;
}

/** Should the island drop this recipe receipt (frame 5)? Once per record,
 * only a share from another app, only once saved, only while it is news. */
export const ISLAND_RECEIPT_MS = 7000;
export function islandReceiptDue(record, card, shown, now = Date.now()) {
  if (!record || record.kind !== 'recipe-video' || record.door !== 'share') return false;
  if (!record.receipt?.saved || !record.receipt.recipeId || record.stages?.saved?.ok !== true) return false;
  if (card && card.status !== 'filed') return false;
  if (shown?.has?.(record.id)) return false;
  const at = Date.parse(record.stages.saved.at || record.filedAt || record.createdAt || '');
  return Number.isFinite(at) && now - at < 48 * 3600e3;
}
