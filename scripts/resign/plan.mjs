// WHAT THE WEEKLY RE-SIGN SHOULD DO NOW (29 Dec 2026, his ask: "so I don't
// have to do it manually and don't have to remind you either"). Free Apple
// signing lasts 7 days. Pure: the facts in, one decision and any words out.
const H = 3600e3;
export const RENEW_BEFORE = 72 * H; // start trying with three days in hand
export const TELL_BEFORE = 24 * H; // only interrupt him once a day is all that is left
export const TELL_EVERY = 24 * H;
export const ASIDE_EVERY = 12 * H;

const ms = (d) => (d ? Date.parse(d) || 0 : 0);

/** The signing a target would get today: its earliest profile, 0 if one is missing. */
export const signedUntil = (target, profiles) => Math.min(...target.bundles.map((b) => Math.max(0, ...profiles.filter((p) => p.bundle === b).map((p) => ms(p.expires)))));

/**
 * One target: 'rest' (nothing due), 'install' (a newer signing is here), or
 * 'renew' (due, and Xcode has not made a new one). `lead` is how much longer
 * the new signing must last to be worth an install.
 */
export function stepFor(target, { profiles, installed, now }) {
  const has = ms(installed?.[target.id]?.expires);
  const could = signedUntil(target, profiles);
  if (has - now > RENEW_BEFORE) return 'rest';
  return could > now + 24 * H && could > has + 24 * H ? 'install' : 'renew';
}

/** After a try that needs him or a device, half an hour before the next; a
 * locked screen costs nothing to look at, so that is asked every pass. */
export const tooSoon = (state, now) => Object.values(state.lastTry?.blocked || {}).some((b) => b !== 'locked') && now - ms(state.lastTry.at) < 0.5 * H;

/** What is stopping it, in his words, or null when it is too early to say. */
export function needsHim({ target, blocked, installed, state, now }) {
  const left = ms(installed?.[target.id]?.expires) - now;
  if (left > TELL_BEFORE || (state.toldFor === blocked && now - ms(state.toldAt) < TELL_EVERY)) return null;
  const when = left > 0 ? `stops opening in about ${Math.max(1, Math.round(left / H))} h` : 'has run out of signing';
  const does = {
    locked: 'Unlock the Mac for a few minutes and I will do the rest.',
    signin: 'Open Xcode, Settings, Accounts, and sign in. I will do the rest.',
    away: `I could not reach your ${target.name}. Keep it unlocked and on the home Wi-Fi.`,
    build: 'The build failed, so this one needs a look in Claude Code.',
  }[blocked];
  return does ? { title: `${target.app || 'Nova'} on your ${target.name} ${when}`, body: does } : null;
}

export function doneWords(done) {
  const until = new Date(Math.min(...done.map((d) => ms(d.expires)))).toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Australia/Melbourne' });
  const apps = [...new Set(done.map((d) => d.app || 'Nova'))];
  const where = apps.map((a) => `${apps.length > 1 ? `${a} on` : 'On'} your ${done.filter((d) => (d.app || 'Nova') === a).map((d) => d.name).join(' and ')}`).join(', ');
  return { title: `${apps.join(' and ')} ${apps.length > 1 ? 'are' : 'is'} reinstalled`, body: `${where}. Good until ${until}.` };
}
