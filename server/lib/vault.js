import { readFile, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { inJournal, journalPrivate, walledOff } from './journalWall.js';
import matter from 'gray-matter';

const SKIP_DIRS = new Set(['.obsidian', '.claude', 'assets']);
const SKIP_FILES = new Set(['index.md', 'log.md', '.DS_Store']);

function stripMarkdown(text) {
  return text
    .replace(/\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim();
}

function extractWikilinks(body) {
  const links = new Set();
  const re = /\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]/g;
  let m;
  while ((m = re.exec(body))) links.add(m[1].trim());
  return [...links];
}

// The `sources:` frontmatter line every concept/topic page carries (the
// vault's own schema). gray-matter already parses the YAML list into real
// strings, so there is no hand-rolled frontmatter scan here (practice.js
// needs one because it round-trips bytes; this is read-only). Each entry is
// a wikilink to a Source page, sometimes followed by an mm:ss — the moment
// in that source this concept came from.
const SOURCE_LINE_RE = /^\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]\s*(?:(\d{1,3}:\d{2}(?::\d{2})?))?\s*$/;
function parseSourceEntry(entry) {
  const m = String(entry || '').trim().match(SOURCE_LINE_RE);
  if (!m) return null;
  return { title: m[1].trim(), time: m[2] || null };
}

async function walk(dir, root) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      files.push(...(await walk(path.join(dir, entry.name), root)));
    } else if (entry.name.endsWith('.md') && !SKIP_FILES.has(entry.name)) {
      files.push(path.relative(root, path.join(dir, entry.name)));
    }
  }
  return files;
}

// A PAGE IS PARSED ONCE PER VERSION OF ITS FILE (31 Dec 2026). Every sync of
// the phone listed the whole wiki several times over (Notes, Library, Graph,
// the review, the Line widget), and each list read and parsed all of it again:
// about 1,850 files and 23 MB, on the one thread that also answers his taps.
// His sync took 1.2 s at the median because of it. A page is now kept until its
// file's stamp (modified, changed, size) moves, so an edit made anywhere,
// Obsidian and iCloud included, is read on the very next call. The stat comes
// BEFORE the read: a write landing between the two leaves an old stamp on new
// words, which only costs one more read, never a stale page. A read that fails
// is not kept. Keyed by full path, shared by every Vault instance.
const pageCache = new Map(); // full path -> { stamp, page: Promise }
const stampOf = (st) => `${st.mtimeMs}:${st.ctimeMs}:${st.size}`;
// a caller gets its own object and its own lists: changing one never reaches
// the kept copy
const handOut = (p) => ({ ...p, tags: Array.isArray(p.tags) ? [...p.tags] : p.tags, sources: p.sources.map((s) => ({ ...s })), paragraphs: [...p.paragraphs], links: [...p.links] });
export function _pageCacheSize() { return pageCache.size; }

// Work done from the pages alone, kept until a page changes. `fn` must read
// nothing else. A list with no mark (a test's own array) is always worked out.
export function samePages(fn) {
  let version = null;
  let kept = null;
  return (pages, ...rest) => {
    if (!pages?.version) return fn(pages, ...rest);
    if (pages.version !== version) { kept = fn(pages, ...rest); version = pages.version; }
    return kept.map((x) => ({ ...x }));
  };
}

export class Vault {
  constructor(vaultPath) {
    this.vaultPath = vaultPath;
    this.wikiDir = path.join(vaultPath, 'Wiki');
    this.rawDir = path.join(vaultPath, 'Raw');
    this.logPath = path.join(this.wikiDir, 'log.md');
  }

  // Paths returned/accepted everywhere below are relative to the vault root
  // (e.g. "Wiki/Concepts/X.md", "Raw/Y.md"), not to Wiki/ specifically —
  // this lets Raw/ transcripts show up as viewable "notes" too.
  async listRelativePaths({ his = false } = {}) {
    const out = [];
    if (existsSync(this.wikiDir)) out.push(...(await walk(this.wikiDir, this.vaultPath)));
    if (existsSync(this.rawDir)) out.push(...(await walk(this.rawDir, this.vaultPath)));
    return his || !journalPrivate() ? out : out.filter((p) => !inJournal(p));
  }

  idFor(relPath) {
    return relPath.replace(/\.md$/, '');
  }

  async readPage(relPath) {
    const full = path.join(this.vaultPath, relPath);
    let st;
    try { st = await stat(full); } catch (e) { pageCache.delete(full); throw e; }
    const stamp = stampOf(st);
    const kept = pageCache.get(full);
    if (kept?.stamp === stamp) return handOut(await kept.page);
    const page = this.parsePage(relPath, full, st);
    const entry = { stamp, page };
    pageCache.set(full, entry);
    try {
      return handOut(await page);
    } catch (e) {
      if (pageCache.get(full) === entry) pageCache.delete(full);
      throw e;
    }
  }

  async parsePage(relPath, full, st) {
    const raw = await readFile(full, 'utf8');
    // the empty options turn off gray-matter's own cache, which keeps every
    // version of every file it has ever been given and never lets go
    const { data: frontmatter, content } = matter(raw, {});
    const headingMatch = content.match(/^#\s+(.+)$/m);
    const filename = path.basename(relPath, '.md');
    const title = frontmatter.title || (headingMatch ? headingMatch[1].trim() : filename);
    const parts = relPath.split(path.sep);
    const topFolder = parts[0]; // "Wiki" or "Raw"
    const category = parts.length > 2 ? parts[1] : topFolder;
    const type = (frontmatter.type || (topFolder === 'Raw' ? 'raw' : category)).toString();
    const date = frontmatter.updated || frontmatter.created || st.mtime.toISOString().slice(0, 10);
    const bodyNoHeading = headingMatch ? content.replace(headingMatch[0], '') : content;
    const paragraphs = bodyNoHeading
      .split(/\n\s*\n/)
      .map((block) => {
        const lines = block.trim().split('\n');
        if (lines[0]?.startsWith('#')) lines.shift();
        return lines.join('\n').trim();
      })
      .filter((p) => p && !p.split('\n').every((line) => /^[-*]\s/.test(line.trim())))
      .map(stripMarkdown)
      .filter(Boolean);
    return {
      id: this.idFor(relPath),
      relPath,
      title,
      type,
      tags: frontmatter.tags || [],
      // his off switch for the daily review (conceptReview.js reviewable)
      review: frontmatter.review === false ? false : undefined,
      status: frontmatter.status || null, // pipeline state on Studio ideas
      // a Source page's own transcript, as `raw: "[[Name]]"` names it
      rawLink: typeof frontmatter.raw === 'string' ? (frontmatter.raw.match(/\[\[([^\]|#]+)/)?.[1] || null) : null,
      date,
      url: frontmatter.url || null,
      // resolved names only — THIS page's idea of its sources. The source
      // page's own `url` is a different page and has to be looked up by
      // title against the rest of the vault (conceptReview.js does this,
      // since it is the only caller that has the full page list in hand).
      sources: (Array.isArray(frontmatter.sources) ? frontmatter.sources : [])
        .map(parseSourceEntry)
        .filter(Boolean),
      paragraphs,
      links: extractWikilinks(content),
      raw: content,
    };
  }

  // `his` = a list for his own eyes (Notes, the graph). Everything else feeds
  // an agent or a search, so his private journal is not in it (journalWall.js).
  async listPages({ his = false } = {}) {
    const relPaths = await this.listRelativePaths({ his });
    const pages = await Promise.all(relPaths.map((p) => this.readPage(p)));
    // a page deleted or renamed in Obsidian leaves the cache with its file
    const root = this.vaultPath + path.sep;
    if (his && pageCache.size > relPaths.length) {
      const live = new Set(relPaths.map((p) => path.join(this.vaultPath, p)));
      for (const k of pageCache.keys()) if (k.startsWith(root) && !live.has(k)) pageCache.delete(k);
    }
    // WHICH WIKI THIS IS: one mark over every file's name and stamp, so work
    // that depends on the pages alone can be kept until one of them changes
    // (samePages below). Not enumerable: it is about the list, not in it.
    const h = createHash('sha1');
    for (const p of [...relPaths].sort()) h.update(`${p}\0${pageCache.get(path.join(this.vaultPath, p))?.stamp || Math.random()}\n`);
    Object.defineProperty(pages, 'version', { value: `${this.vaultPath}:${h.digest('hex')}`, enumerable: false });
    return pages;
  }

  async getPage(id, { his = false } = {}) {
    const relPath = `${id}.md`;
    if (!his && walledOff(relPath)) throw Object.assign(new Error('that page is in his private journal'), { code: 'ENOENT' });
    return this.readPage(relPath);
  }

  async backlinkCounts(pages) {
    const byTitle = new Map(pages.map((p) => [p.title.toLowerCase(), p]));
    const counts = new Map();
    for (const page of pages) {
      const seen = new Set();
      for (const link of page.links) {
        const target = byTitle.get(link.toLowerCase());
        if (target && target.id !== page.id && !seen.has(target.id)) {
          seen.add(target.id);
          counts.set(target.id, (counts.get(target.id) || 0) + 1);
        }
      }
    }
    return counts;
  }

  async recentLog(limit = 8) {
    let raw;
    try {
      raw = await readFile(this.logPath, 'utf8');
    } catch {
      return [];
    }
    const chunks = raw.split(/(?=^## \[)/m).filter((c) => c.trim().startsWith('## ['));
    return chunks.slice(-limit).reverse().map((chunk) => {
      const header = chunk.match(/^##\s*\[([^\]]+)\]\s*(\w+)\s*\|?\s*(.*)$/m);
      const bullets = [...chunk.matchAll(/^-\s*(.+)$/gm)].map((m) => m[1].trim());
      return {
        date: header ? header[1] : '',
        kind: header ? header[2] : '',
        subject: header ? header[3].trim() : '',
        bullets,
      };
    });
  }
}
