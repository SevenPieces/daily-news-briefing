// Contract-consistency tests for the second findings batch (F2-F10).
//
// Each test names a place where two documents, or a document and a gate's own
// output, said different things - and the runtime consequence of the losing
// reading. They are written against the wording the contract now uses, so a
// later edit that reintroduces the contradiction fails here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SKILL_ROOT, runScript } from './helpers.mjs';
import { readText, tempDir, writeText } from './helpers.mjs';

const doc = (rel) => readFileSync(join(SKILL_ROOT, rel), 'utf8');

test('a quiet aspect is rendered with its heading and the marker, never omitted (F9, F29)', () => {
  const skill = doc('SKILL.md');
  const contract = doc('reference/output-contract.md');
  // Regression: SKILL.md's Volume row said "empty aspects are omitted" while
  // section 5 and the output contract said the heading is rendered with the
  // marker. Two consecutive briefings (10-06 and 10-07) each followed a
  // different sentence of the same revision, and no gate polices it.
  //
  // F29: this guard used to assert !/empty aspects are omitted/, a sentence no
  // revision ever carried, so it passed while hard rule 7 still read "An aspect
  // with no real news is omitted and noted as quiet" - which is how F1 survived
  // the 2026-10-07 hardening run. The negative assertion now matches the text
  // that actually existed, and the general "quiet ... omitted" pairing with it.
  const pair = new RegExp('quiet[^.\n]{0,120}?(?<!never )omit|(?<!never )omit[^.\n]{0,120}?quiet', 'i');
  const m = pair.exec(skill);
  assert.ok(!m, 'SKILL.md must not pair "quiet" with "omitted": ' + (m && m[0]));
  assert.ok(!/aspect with no real news is omitted/.test(skill),
    'SKILL.md must not tell a run to omit an aspect with no real news');
  const c = pair.exec(contract);
  assert.ok(!c, 'the output contract must not pair "quiet" with "omitted": ' + (c && c[0]));
  // And the three statements must agree on the outcome the ruling requires.
  assert.match(skill, /heading is rendered[^.]{0,120}?\bquiet\b|\bquiet\b[^.]{0,120}?heading is rendered/i,
    'SKILL.md must say the heading is rendered even when the aspect is quiet');
  assert.match(skill, /\bquiet aspect\b[^.\n]*\bnever omitted\b/i,
    'SKILL.md must keep saying a quiet aspect is never omitted');
  assert.match(contract, /quiet aspect carries no stories[\s\S]{0,200}?heading is followed by the marker/i,
    'the output contract must keep the rendering rule the fix depends on');
});

test('the label for a republished page follows the page host when its source line disagrees (F2)', () => {
  const sources = doc('reference/sources.md');
  const contract = doc('reference/output-contract.md');
  // Regression: "the outlet that published the cited page, not a republisher"
  // and "the name in the page's own masthead or source line" disagreed for a
  // 网易 page reprinting 财联社, and the run reported the conflict itself.
  assert.match(sources, /host and its source line disagree/,
    'the registry must settle the host-versus-source-line case');
  assert.match(sources, /the label names the host/,
    'and must say which of the two wins');
  assert.match(contract, /label names the outlet whose page carries the text, not the originating body/,
    'the output contract must use the same test');
  assert.match(contract, /origin is disclosed in the summary/,
    'and must say where the originating body is named instead');
});

test('an aspect whose registry primaries have no in-window page is quiet, and says so (F3)', () => {
  const sources = doc('reference/sources.md');
  assert.match(sources, /quiet \(无重大新闻\) is the honest outcome/,
    'the military rows must say what to do when no registry primary has an in-window page');
  assert.match(sources, /never back-dated into the window/,
    'and must forbid back-dating the primary into the window');
});

test('a date-only item is dropped with a reason a reader can see (F4)', () => {
  const research = doc('reference/research-input.md');
  const contract = doc('reference/output-contract.md');
  assert.match(research, /no dated source carries a clock time/,
    'the dateRejected rule must stay in the research schema');
  assert.match(research, /state the date without a time/,
    'the gate note must record the date-only value it dropped');
  assert.match(contract, /items dropped for a missing clock time/,
    'the coverage note must disclose date-only drops in its fixed part');
});

test('an off-band fetch count is disclosed, not explained (F5)', () => {
  const contract = doc('reference/output-contract.md');
  // F9 amended 2026-10-11: threshold-free. The band is guidance only and never
  // caps coverage; the note always states the count as N URLs / M requests; no
  // justification is owed at any count, because the number is the disclosure.
  // This test previously asserted the deleted "far above the band" wording, so
  // it could never be satisfied once that clause went.
  assert.match(contract, /(band|guidance|target)[^.\n]{0,200}(never caps|does not cap|never limits|never caps coverage)/i,
    'the fetch-count rule must state that the guidance band never caps coverage');
  assert.match(contract, /N URLs \/ M requests/,
    'the note must state the count in the uniform N URLs / M requests form');
  assert.match(contract, /number( alone)? is the\s+disclosure/i,
    'the number itself must be stated to be the disclosure');
  assert.ok(!/further justification is owed/i.test(contract),
    'the far-above exemption must be gone');
  const thr = /\b(above|exceeds|over|more than)\b[^.\n]{0,20}30\b/i.exec(contract);
  assert.ok(!thr, 'no numeric threshold clause may survive, found: ' + (thr && thr[0]));
});

test('the one-run-at-a-time rule names how it is enforced (F6)', () => {
  const skill = doc('SKILL.md');
  assert.match(skill, /no run lock/, 'SKILL.md must say there is no lock');
  assert.match(skill, /operator-enforced/, 'and that the constraint is the operator\'s');
  assert.match(skill, /preflight check/, 'and name the executable preflight a run can do');
});

test('the plan JSON field list is the whole object, not an excerpt (F7, F33)', () => {
  const skill = doc('SKILL.md');
  // F7: the list is the whole object, not an excerpt.
  for (const field of ['gapHours', 'uncoveredHours', 'maxWindowHours', 'firstRunHours']) {
    assert.ok(new RegExp('\\b' + field + '\\b').test(skill),
      'SKILL.md must list plan\'s ' + field + ' field');
  }
  // F33: the ten window fields are nested under a window object beside command
  // and statePath - verified by running plan - so the sentence naming them has
  // to name the window path. The old sentence "JSON containing since, until,
  // hours, capped, previousBriefingAt and a one-line label (that is the whole
  // object; this list is not an excerpt)" read as if they were top-level, and
  // this test used to treat its first clause as load-bearing.
  const step2 = skill.slice(skill.indexOf('### Step 2'), skill.indexOf('### Step 3'));
  assert.ok(step2.length > 0, 'SKILL.md has no Step 2 region');
  assert.match(step2, /\bwindow\b[^.]{0,400}\bsince\b/,
    'Step 2 must name the window path its field list lives under');
  assert.ok(!/JSON containing since, until, hours, capped, previousBriefingAt and a/.test(skill),
    'the truncated field list must be gone');
});

// F8 retargeted by the 2026-10-11 fix round (F51). The location this test watches
// is the block introduced by the sentence that quotes the gate shape, and the gate
// prints no trailing period: byte-exact gate output ends 'link: 0'. The note's own
// bulleted example keeps its period and is covered by the F40 test.
test('the gate-shape block matches the gate output byte for byte (F8, F51)', () => {
  const contract = doc('reference/output-contract.md');
  // Regression: the example capitalised 'Story lines' while check-provenance.mjs
  // prints 'story lines', so the delivered note - copied from the gate - disagreed
  // with the contract's own example. The example now carries the gate's first line
  // exactly: lower case and with no trailing period.
  assert.ok(!/Story lines: \d/.test(contract),
    'the example must not capitalise a figure the gate prints in lower case');
  // The gate first line carries the four counts and then the distinct-stories figure
  // (F13): the block must show the counts in order, may carry that suffix, and must
  // not close the shape with a period the gate never prints.
  assert.match(contract, /^ {4}story lines: \d+ \| full: \d+ \| feed: \d+ \| link: \d+(\s*\| distinct stories: \d+)?$/m,
    'the gate-shape block must show the gate own counts in order, optionally with the distinct figure');
  const shape = contract.split('\n').find((l) => l.trim().startsWith('story lines:'));
  assert.ok(shape && !/\.$/.test(shape.trim()),
    'the gate prints no trailing period on its first line');
});

test('the coverage note really is printed in the example\'s shape by the gate (F8)', (t) => {
  const dir = tempDir(t);
  const md = readText(join(SKILL_ROOT, 'examples', 'sample-briefing.md'));
  const path = writeText(join(dir, 'briefing.md'), md);
  const res = runScript('check-provenance.mjs', [path]);
  assert.equal(res.status, 0, res.stderr);
  const first = res.stdout.split('\n')[0];
  const contract = doc('reference/output-contract.md');
  // The gate's figures are that run's; the shape is what the example must
  // teach, and it is the lower-case one the gate really prints.
  assert.match(first, /^story lines: \d+ \| full: \d+ \| feed: \d+ \| link: \d+(\s*\| distinct stories: \d+)?$/,
    'the gate must print the lower-case shape the example copies');
  assert.ok(contract.includes(first.split(' | ')[0].replace(/\d+$/, '')),
    'the contract example must share the gate\'s label, gate said: ' + first);
});

test('the additional-notes block is for any note worth noting (F10)', () => {
  const contract = doc('reference/output-contract.md');
  // Regression: the stated rationale tied the block to the section's language
  // ("for notes that read better in Chinese"), so a run with a note worth
  // noting that reads perfectly well in English could read it as excluded.
  assert.ok(!/for notes that read better in Chinese/.test(contract),
    'the rationale must not be tied to the note\'s language');
  assert.match(contract, /any note worth noting/,
    'the block must be for any note worth noting');
});

test('the heading-prefix rule names the whitespace set the reader strips, not only a BOM, spaces and a tab (VF-RU-3)', () => {
  const contract = doc('reference/output-contract.md');
  const start = contract.indexOf('\n## Headings');
  assert.notEqual(start, -1, 'the contract must keep its "## Headings" section');
  const rest = contract.slice(start + 1);
  const next = rest.indexOf('\n## ', 1);
  const section = next >= 0 ? rest.slice(0, next) : rest;
  assert.ok(section.length > 0, 'the Headings section must have a body');

  // scripts/lib/sections.mjs contentLine() strips the whole ECMAScript
  // WhiteSpace set before it reads a heading: TAB, VT, FF, NBSP, U+1680,
  // U+2000-U+200A, LS, PS, U+202F, U+205F, U+3000 and the BOM. The contract's
  // prefix rule is the definition a reader implements, and it names a BOM plus
  // up to three spaces or a tab - an enumeration the code left behind, which
  // makes an NBSP-prefixed heading a paragraph to a reader who follows it, the
  // exact pre-fix behaviour the one reader removed.
  const namesTheSet = /ECMAScript\s*White\s?Space|Whitespace set|white\s?space set|\bZs\b|U\+00A0|U\+1680|U\+2000|U\+2009|U\+202F|U\+205F|U\+3000|NO-BREAK SPACE|IDEOGRAPHIC SPACE|NBSP/i;
  assert.ok(namesTheSet.test(section),
    'the Headings section must name the whitespace set its reader strips - the ECMAScript WhiteSpace '
    + 'set, or the code points it contains - not only a BOM, spaces and a tab; it read: '
    + JSON.stringify(section.slice(0, 400)));

  // The prefix must be defined by a paragraph that names that set: a sentence
  // added elsewhere leaves the enumerating definition in place.
  const defining = section.split(/\n\s*\n/).filter((p) => /BOM|U\+FEFF|indentation/i.test(p));
  assert.ok(defining.length > 0, 'the Headings section must state the heading prefix it reads');
  assert.ok(defining.some((p) => namesTheSet.test(p)),
    'the paragraph that defines the heading prefix must name the whitespace set the reader strips; it read: '
    + JSON.stringify(defining));

  assert.ok(!/a UTF-8 BOM \(U\+FEFF\) before the heading, and up to\s+three spaces or a tab of indentation, are not content/
    .test(section),
    'the closed enumeration - a UTF-8 BOM before the heading and up to three spaces or a tab - must be '
    + 'gone: it claims the prefix is only a BOM, spaces or a tab while the code strips the whole '
    + 'ECMAScript WhiteSpace set');
});

