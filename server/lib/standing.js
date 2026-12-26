import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { backupFile } from './backup.js';

// Standing instructions — "correct it once and it writes that down."
// Explicit rules Hayden has stated (through the rails, always approved by
// him), stored as a REAL vault page he can read and edit, and loaded into
// every model agent's context. Complements learning.js, which observes
// tendencies; this file holds what he has actually SAID.
//
// Format contract (change every reader/writer or none):
//   ## Standing instructions
//   - <rule> _(added YYYY-MM-DD via <source>)_

export const STANDING_REL = 'Wiki/Library/Standing Instructions.md';
const ITEM_RE = /^- (.+?)(?: _\(added (\d{4}-\d{2}-\d{2}) via ([a-z-]+)\)_)?\s*$/;

function pad(n) { return String(n).padStart(2, '0'); }
function todayISO() { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }

export function formatStandingRule(rule, source, date = todayISO()) {
  return `- ${rule} _(added ${date} via ${source})_`;
}

export function parseStanding(raw) {
  const rules = [];
  for (const line of (raw || '').split('\n')) {
    const m = line.match(ITEM_RE);
    if (m) rules.push({ rule: m[1].trim(), added: m[2] || null, source: m[3] || null, raw: line });
  }
  return rules;
}

export async function loadStanding(vaultPath) {
  const full = path.join(vaultPath, STANDING_REL);
  if (!existsSync(full)) return [];
  return parseStanding(await readFile(full, 'utf8'));
}

export async function addStandingRule(vaultPath, rule, source = 'voice') {
  const clean = String(rule || '').replace(/\s+/g, ' ').trim();
  if (!clean) throw new Error('a standing instruction needs words');
  if (clean.length > 300) throw new Error('keep a standing instruction under 300 characters');
  const full = path.join(vaultPath, STANDING_REL);
  const line = formatStandingRule(clean, source);
  if (existsSync(full)) {
    const raw = await readFile(full, 'utf8');
    const existing = parseStanding(raw);
    if (existing.some((r) => r.rule.toLowerCase() === clean.toLowerCase())) {
      throw new Error('that instruction is already written down');
    }
    await backupFile(full);
    await writeFile(full, raw.trimEnd() + '\n' + line + '\n', 'utf8');
  } else {
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, `# Standing Instructions\n\nRules Hayden has explicitly given Nova — every agent reads these.\nHe said each one, or approved it in the Inbox; edit or delete lines freely.\n\n${line}\n`, 'utf8');
  }
  return { raw: line, rule: clean };
}

export async function removeStandingRule(vaultPath, rawLine) {
  const full = path.join(vaultPath, STANDING_REL);
  if (!existsSync(full)) return false;
  const raw = await readFile(full, 'utf8');
  const lines = raw.split('\n');
  const idx = lines.indexOf(rawLine);
  if (idx === -1) return false;
  await backupFile(full);
  lines.splice(idx, 1);
  await writeFile(full, lines.join('\n'), 'utf8');
  return true;
}

// The undo of removeStandingRule: the exact line goes back, with its own date
// and source, rather than being re-added as new today. A line already present
// is left alone, so a double undo is harmless.
export async function restoreStandingLine(vaultPath, rawLine, { at = null, prev = null } = {}) {
  const full = path.join(vaultPath, STANDING_REL);
  const raw = existsSync(full) ? await readFile(full, 'utf8') : '';
  const lines = raw.split('\n');
  if (lines.includes(rawLine)) return false;
  if (existsSync(full)) await backupFile(full);
  else await mkdir(path.dirname(full), { recursive: true });
  // back where it was when the page still looks as it did; otherwise at the foot
  if (existsSync(full) && at != null && at <= lines.length && (prev == null || lines[at - 1] === prev)) {
    lines.splice(at, 0, rawLine);
    await writeFile(full, lines.join('\n'), 'utf8');
    return true;
  }
  await writeFile(full, `${raw.trimEnd()}${raw.trim() ? '\n' : ''}${rawLine}\n`, 'utf8');
  return true;
}

// THE ONES THAT WERE CUT. Until 26 Dec 2026 the pattern scout sliced its rules
// at 200 characters, so a few lines on his page stop mid-word. The rest of the
// sentence is gone and is not guessed at. The page is his and stays as it is;
// what an agent is handed stops at the last complete thought instead. Only at
// a semicolon or an "and": what follows a comma may be the instruction itself.
const CUT_AT = 200;
export function readableRule(r) {
  const t = r.rule;
  if (r.source !== 'pattern-scout' || t.length < CUT_AT - 2 || t.length > CUT_AT || /[.!?)]$/.test(t)) return t;
  const at = Math.max(t.lastIndexOf('; '), t.lastIndexOf(' and '));
  return at > CUT_AT / 3 ? `${t.slice(0, at)}.` : t;
}

// Compact block for the model agents' contexts. Empty is honest silence —
// no block at all rather than an empty header.
export async function standingContext(vaultPath) {
  const rules = await loadStanding(vaultPath);
  if (!rules.length) return '';
  return 'STANDING INSTRUCTIONS (Hayden said these explicitly — they OVERRIDE defaults and observed tendencies):\n'
    + rules.map((r) => `- ${readableRule(r)}`).join('\n');
}
