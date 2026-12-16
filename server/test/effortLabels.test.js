// Effort and Reps left, in his words, on every set (mockup 138, his pick
// "Under" on 16 Dec 2026). RPE and RIR are two different answers to him:
// effort is how hard the set felt, reps left is roughly how many more reps he
// had before failure. Both set rows name them in those words, and the cupertino
// table loses the clipped "RF" / "R" placeholders.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = (p) => readFileSync(new URL(`../../src/${p}`, import.meta.url), 'utf8');
const summary = src('screens/SessionSummary.jsx');
const table = src('screens/Workouts.jsx');
const css = src('index.css');

test('the Summary set row names each stepper in his words, for sight and for VoiceOver', () => {
  assert.match(summary, /<span className="k">Effort<\/span>/);
  assert.match(summary, /<span className="k">Reps left<\/span>/);
  for (const a of ['Effort down half a point', 'Effort up half a point', 'Reps left down half a rep', 'Reps left up half a rep']) {
    assert.ok(summary.includes(`aria-label="${a}"`), a);
  }
  assert.doesNotMatch(summary, /className="k">R(PE|IR)</);
  assert.doesNotMatch(summary, /aria-label="R(PE|IR) (down|up)/);
});

test('the words sit under the number (option B), so the row keeps its height', () => {
  const rule = (sel) => {
    const i = css.indexOf(`${sel} {`);
    assert.ok(i >= 0, sel);
    return css.slice(i, css.indexOf('}', i));
  };
  assert.match(rule('.nv-ss-mini'), /grid-template-columns: 44px minmax\(36px, 1fr\) 44px; grid-template-rows: 1fr auto;/);
  assert.match(rule('.nv-ss-mini > b'), /grid-column: 2; grid-row: 1;/);
  assert.match(rule('.nv-ss-mini .k'), /grid-column: 2; grid-row: 2;.*font: 600 11px var\(--nv-font-ui\).*white-space: nowrap/);
  assert.match(rule('.nv-ss-mini > button:first-of-type'), /grid-row: 1 \/ span 2/);
  assert.match(rule('.nv-ss-mini > button:last-of-type'), /grid-column: 3; grid-row: 1 \/ span 2/);
});

test('the cupertino table heads its columns EFFORT and REPS LEFT, and its empty fields show no clipped letters', () => {
  assert.match(table, /<Term k="Effort">EFFORT<\/Term>/);
  assert.match(table, /<Term k="Reps left">REPS<br \/>LEFT<\/Term>/);
  assert.doesNotMatch(table, /<Term k="R(PE|IR)">R(PE|IR)<\/Term>/);
  assert.doesNotMatch(table, /placeholder="RP"|placeholder="R"/);
  assert.match(table, /aria-label=\{`Set \$\{i \+ 1\} effort`\}/);
  assert.match(table, /aria-label=\{`Set \$\{i \+ 1\} reps left`\}/);
});

test('the glossary still explains both words, so the dotted underline opens a definition', () => {
  const glossary = src('Glossary.jsx');
  assert.match(glossary, /GLOSSARY\['Reps left'\] = GLOSSARY\.RIR;/);
  assert.match(glossary, /GLOSSARY\.Effort = GLOSSARY\.RPE;/);
});
