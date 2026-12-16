// WHAT A RAW COPY IS, IN WORDS (his ask, 16 Dec 2026: the Daily review card
// said "Original - 3139464c" where it should say "Scout notes on
// @conversationalfreedom"). A raw copy's file name is its ingest job id; what
// it actually is sits in its own opening lines, which a fixed set of writers
// produce: ingest.js (five kinds), inbox.js, mentorWeave.js, novaProjects.js
// (a "Source page: [[...]]" line) and scout.js (the dossier's first line).
// This reads those lines and nothing else: no model, no guess, never the id.

const HOSTS = [
  [/(^|\.)instagram\.com$/, (u) => (/\/reel\//.test(u.pathname) ? 'Instagram reel' : /\/p\//.test(u.pathname) ? 'Instagram post' : 'Instagram')],
  [/(^|\.)(youtube\.com|youtu\.be)$/, () => 'YouTube video'],
  [/(^|\.)tiktok\.com$/, () => 'TikTok video'],
  [/(^|\.)spotify\.com$/, () => 'Spotify episode'],
  [/(^|\.)podcasts\.apple\.com$/, () => 'Podcast episode'],
];

function linkWord(url) {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, '');
    for (const [re, word] of HOSTS) if (re.test(host)) return word(u);
    return host;
  } catch { return null; }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function dayWord(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]}` : null;
}

const lastSegment = (link) => String(link).split('/').pop().trim();

// rawPage: a Vault page of type 'raw' (its body in `raw`). pages: the whole
// vault list, for a Source page that names this copy as its `raw:`.
// Returns { title, url } or null when the page is not a raw copy.
export function rawSourceLabel(rawPage, pages = []) {
  if (!rawPage || rawPage.type !== 'raw') return null;
  const body = String(rawPage.raw || '');
  const lines = body.split('\n').map((l) => l.trim()).filter((l) => l && l !== '---');
  const head = lines[0] || '';
  const url = (body.match(/^Source URL:\s*(https?:\/\/\S+)/m) || [])[1] || null;
  const received = dayWord((head.match(/received (\d{4}-\d{2}-\d{2})/) || [])[1]);
  const dated = (word) => (received ? `${word}, ${received}` : word);

  // 1. a page that IS this source, by its own name
  const named = (body.match(/^Source page:\s*\[\[([^\]|#]+)/m) || [])[1];
  if (named) return { title: lastSegment(named), url };
  const key = String(rawPage.title || '').toLowerCase();
  const owner = pages.find((p) => p.rawLink && p.rawLink.toLowerCase() === key && p.type !== 'raw');
  if (owner) return { title: owner.title, url: owner.url || url };

  // 2. what the opening line says it is
  if (/authored by Nova's Scout/.test(head)) {
    const about = lines.map((l) => l.match(/^Research dossier authored by Nova's Scout about (.+?)(?:\s+—\s+(https?:\/\/\S+?))?\.?$/)).find(Boolean);
    if (about) {
      // "@handle on Instagram" reads as just the handle; a name stays whole
      const who = about[1].replace(/^(@\S+) on [A-Z][\w ]*$/, '$1');
      return { title: `Scout notes on ${who}`, url: about[2] || url };
    }
    return { title: dated('Scout notes'), url };
  }
  if (/authored by Nova's Librarian/.test(head)) return { title: dated('Librarian notes on a book'), url };
  if (/^Text\/notes of a book supplied by/.test(head)) return { title: dated('Notes from your copy of a book'), url };
  const word = url ? linkWord(url) : null;
  if (/fetched by Nova's Watcher/.test(head)) return { title: dated(word || 'A video you sent'), url };
  if (/^Verbatim original text pasted by/.test(head)) return { title: dated(word ? `${word} you pasted` : 'Text you pasted'), url };
  return { title: dated(word || 'A source Nova saved'), url };
}
