// "my taste: ...", "this is so me <link>": the grammar for lib/tasteCapture.js,
// on its own so Quick Capture and the voice grammar load no lane to use it.
const GREETING_RE = /^(?:hey|hi|ok|okay)?[,\s]*(?:nova|jarvis)[,\s]*/i;
const URL_RE = /https?:\/\/[^\s<>"]+/g;
const TASTE_RE = /^(?:please\s+)?(?:(?:add|save|put|file)\s+(?:this|that|it)?\s*(?:to|in|into|under)\s+my taste|(?:this|that|it)(?:'s| is) (?:so |very |exactly |totally )?my (?:taste|style|kind of thing)|(?:this|that) is (?:so |very )?me|my taste|taste)\b\s*[:,.!-]*\s*/i;

/** "learn my taste from my wishlist": the whole sentence, nothing else. */
export const asksTasteFromWishlist = (text) => /^(?:please\s+)?(?:learn|read|work out|figure out|draft|update)\s+my\s+(?:taste|style)\s+(?:from|using|off)\s+(?:my\s+|the\s+)?wish\s?list[.!]?$/i.test(String(text || '').replace(GREETING_RE, '').trim());

/** { words, url } for something he wants kept as his taste, else null. The
 *  sentence must OPEN with it: "the taste was off" is about dinner. */
export function parseTaste(text) {
  const raw = String(text || '').replace(/[’‘]/g, "'").replace(GREETING_RE, '').trim();
  const urls = (raw.match(URL_RE) || []).map((u) => u.replace(/[.,;:!?)\]]+$/, ''));
  if (urls.length > 1) return null;
  const prose = raw.replace(URL_RE, ' ').replace(/\s+/g, ' ').trim();
  const m = prose.match(TASTE_RE);
  if (!m) return null;
  // with no link, the words must be marked off from the opening: "my taste has
  // changed", "this is me being late" and "taste the soup" are only sentences
  const filing = /^(?:please\s+)?(?:add|save|put|file)\b/i.test(m[0]);
  const marked = /[:,-]\s*$/.test(m[0]);
  if (!filing && !marked && prose.length > m[0].trim().length && (!urls.length || /^taste\b/i.test(m[0]))) return null;
  const words = prose.slice(m[0].length).trim();
  if (!words && !urls.length) return null;
  return { words, url: urls[0] || null };
}
