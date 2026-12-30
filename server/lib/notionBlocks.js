// HIS WORDS AS NOTION BLOCKS, AND BACK (31 Dec 2026). The vault keeps
// markdown; Notion keeps blocks. Until now every entry went over as plain
// paragraphs, so a heading arrived as "### This year" and a list as one grey
// lump, and an entry of more than a hundred paragraphs was refused outright.
//
// Two rules hold the pair together:
//   - what Nova sends, it can read back. `settled(words)` is what an entry
//     looks like after the trip, and the sync compares THAT with the page, so a
//     difference made by the trip itself is never mistaken for his edit and
//     never written over the vault.
//   - a block Nova cannot write (a photo, a table) is reported, not dropped,
//     so a rewrite of the page can leave it where it is.
// Pure: no network, no disk.

export const TEXT_MAX = 2000; // Notion's limit for one piece of rich text
// and for the pieces in one block it is 100; fewer here, so that one block of
// any script stays well inside a single request
export const PIECES_MAX = 60;
// Notion takes at most 100 blocks and 500 KB a request
const BLOCKS_MAX = 100;
const BYTES_MAX = 400_000;
export function inBatches(blocks) {
  const out = [];
  let size = 0;
  for (const b of blocks) {
    const n = Buffer.byteLength(JSON.stringify(b)) + 1;
    const last = out[out.length - 1];
    if (!last || last.length >= BLOCKS_MAX || size + n > BYTES_MAX) { out.push([b]); size = n; } else { last.push(b); size += n; }
  }
  return out;
}

const INLINE = /(\*\*(?=\S)[^\n]+?(?<=\S)\*\*|\*(?=[^\s*])[^*\n]+?(?<=[^\s*])\*|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\))/;

export function richText(text) {
  const out = [];
  const add = (content, annotations, url) => {
    for (let i = 0; i < content.length;) {
      let end = Math.min(content.length, i + TEXT_MAX);
      // never cut a character that is stored as two halves (an emoji)
      if (end < content.length && /[\uD800-\uDBFF]/.test(content[end - 1])) end -= 1;
      out.push({ type: 'text', text: { content: content.slice(i, end), ...(url ? { link: { url } } : {}) }, ...(annotations ? { annotations } : {}) });
      i = end;
    }
  };
  for (const part of String(text || '').split(INLINE)) {
    if (!part) continue;
    let m;
    if ((m = part.match(/^\*\*([^\n]+)\*\*$/))) add(m[1], { bold: true });
    else if ((m = part.match(/^\*([^*\n]+)\*$/))) add(m[1], { italic: true });
    else if ((m = part.match(/^\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)$/))) add(m[1], null, m[2]);
    else add(part);
  }
  return out;
}

const block = (type, text, extra = {}) => ({ object: 'block', type, [type]: { rich_text: richText(text), ...extra } });

export function wordsToBlocks(words) {
  const out = [];
  let para = [];
  let quote = [];
  const flush = () => {
    if (para.length) out.push(...splitLong('paragraph', para.join('\n')));
    if (quote.length) out.push(...splitLong('quote', quote.join('\n')));
    para = []; quote = [];
  };
  for (const line of String(words || '').replace(/\r\n?/g, '\n').split('\n')) {
    const t = line.trimEnd();
    let m;
    if (!t.trim()) { flush(); continue; }
    if ((m = t.match(/^>\s?(.*)$/))) { if (para.length) flush(); quote.push(m[1]); continue; }
    if (quote.length) flush();
    if ((m = t.match(/^#{1,3}\s+(.+)$/))) { flush(); out.push(block('heading_2', m[1])); continue; }
    if ((m = t.match(/^#{4,6}\s+(.+)$/))) { flush(); out.push(block('heading_3', m[1])); continue; }
    if (/^(?:-{3,}|\*{3,})$/.test(t.trim())) { flush(); out.push({ object: 'block', type: 'divider', divider: {} }); continue; }
    if ((m = t.match(/^\s*[-*]\s+\[([ xX])\]\s+(.+)$/))) { flush(); out.push(block('to_do', m[2], { checked: m[1] !== ' ' })); continue; }
    if ((m = t.match(/^\s*[-*]\s+(.+)$/))) { flush(); out.push(block('bulleted_list_item', m[1])); continue; }
    if ((m = t.match(/^\s*\d+[.)]\s+(.+)$/))) { flush(); out.push(block('numbered_list_item', m[1])); continue; }
    para.push(t);
  }
  flush();
  return out;
}

// a paragraph past Notion's hundred pieces (about 120,000 characters) goes on
// in the next block rather than being refused
function splitLong(type, text) {
  const pieces = richText(text);
  const out = [];
  for (let i = 0; i < pieces.length; i += PIECES_MAX) out.push({ object: 'block', type, [type]: { rich_text: pieces.slice(i, i + PIECES_MAX) } });
  return out;
}

// Notion's rich text back to markdown. Neighbouring pieces in the same style
// are one run (Notion splits and joins them as it likes).
function plainOf(rich) {
  const runs = [];
  for (const t of rich || []) {
    const text = t.plain_text ?? t.text?.content ?? '';
    if (!text) continue;
    const a = t.annotations || {};
    const style = t.href || t.text?.link?.url ? `link:${t.href || t.text.link.url}` : a.bold ? 'bold' : a.italic ? 'italic' : '';
    const last = runs[runs.length - 1];
    if (last && last.style === style) last.text += text; else runs.push({ style, text });
  }
  return runs.map(({ style, text }) => {
    if (!style || !text.trim() || text.includes('\n')) return text;
    const [, lead, body, tail] = text.match(/^(\s*)([\s\S]*?)(\s*)$/);
    if (style === 'bold') return `${lead}**${body}**${tail}`;
    if (style === 'italic') return `${lead}*${body}*${tail}`;
    return /^https?:/.test(style.slice(5)) ? `${lead}[${body}](${style.slice(5)})${tail}` : text;
  }).join('');
}

const LIST = new Set(['bulleted_list_item', 'numbered_list_item', 'to_do']);
export const NOVA_WRITES = new Set(['paragraph', 'heading_1', 'heading_2', 'heading_3', 'quote', 'divider', ...LIST]);

// blocks: Notion's, each with its own `children` array when it has any (the
// caller fetches them). → the words, as the vault keeps them.
export function blocksToWords(blocks, depth = 0) {
  const parts = []; // { list, text }
  let n = 0;
  const pad = '  '.repeat(depth);
  for (const b of blocks || []) {
    n = b.type === 'numbered_list_item' ? n + 1 : 0;
    if (b.type === 'divider') { parts.push({ text: '---' }); continue; }
    const text = plainOf(b[b.type]?.rich_text);
    const kids = b.children?.length ? blocksToWords(b.children, LIST.has(b.type) ? depth + 1 : depth) : '';
    if (!text.trim() && !kids) continue;
    let line = text.trimEnd();
    if (b.type === 'heading_1' || b.type === 'heading_2') line = `### ${text.trim()}`;
    else if (b.type === 'heading_3') line = `#### ${text.trim()}`;
    else if (b.type === 'quote') line = text.split('\n').map((l) => `> ${l}`.trimEnd()).join('\n');
    else if (b.type === 'bulleted_list_item') line = `${pad}- ${text.trim()}`;
    else if (b.type === 'numbered_list_item') line = `${pad}${n}. ${text.trim()}`;
    else if (b.type === 'to_do') line = `${pad}- [${b.to_do?.checked ? 'x' : ' '}] ${text.trim()}`;
    const list = LIST.has(b.type);
    parts.push({ list, text: kids ? `${line}${list ? '\n' : '\n\n'}${kids}` : line });
  }
  return parts.map((p, i) => (i === 0 ? '' : p.list && parts[i - 1].list ? '\n' : '\n\n') + p.text).join('').trim();
}

/** What these words look like once they have been to Notion and back. */
export const settled = (words) => blocksToWords(wordsToBlocks(words));

/** A line with its markdown marks taken off, for a title. */
export function bareLine(line) {
  return String(line || '').trim()
    .replace(/^(?:#{1,6}\s+|>\s?|[-*]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)/, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\*([^*\s][^*]*)\*/g, '$1')
    .replace(/\[([^\]]+)\]\(https?:[^)]+\)/g, '$1').trim();
}
