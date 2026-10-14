// Contract-consistency tests for the second findings batch (F2-F10).
//
// Each test names a place where two documents, or a document and a gate's own
// output, said different things - and the runtime consequence of the losing
// reading. They are written against the wording the contract now uses, so a
// later edit that reintroduces the contradiction fails here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { SKILL_ROOT, runScript, trackTempDir } from './helpers.mjs';
import { readText, tempDir, writeText } from './helpers.mjs';
import { state } from './fixtures.mjs';
import { gateVerdict } from '../scripts/lib/sections.mjs';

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

// ---------------------------------------------------------------------------
// D-4 [documentation pin] The directory-link containment rule, and the guard
// behaviour it describes.
//
// The finding this closes: the contract said a symbolic link is followed
// "exactly as the same target under its own name is - for a directory link as
// much as for a file link", while the guard rules on the run's own directories
// and their documents only. The final round reversed the earlier adjudication
// and shipped CONTAINMENT: a directory link is followed only while its resolved
// real path stays inside one of the run's own directories, and a link that
// leaves them is not entered at all. That ruling makes the sentences around the
// link paragraph true again, so the only edit the contract owed the reader was
// the qualifier on the link sentence itself, which it now carries.
//
// The BEHAVIOURAL half is pinned by tests/hardening-2026-10-11-g19.test.mjs
// (D-1a, D-2 and D-3 all fail without containment). The DOCUMENTATION half was
// pinned by nothing, and no g19 case makes a prose assertion. The pin lives
// here, in the file that already reads reference/output-contract.md and asserts
// doc-versus-code consistency for F2-F10 and VF-RU-3, because it is that kind
// of rule.
//
// Ways of gaming a documentation pin are defeated, one assertion each:
//   (a) DELETING the sentences and leaving the boundary undocumented - caught by
//       the stated-rule assertion: no paragraph that talks about a directory
//       link may fail to carry both halves of the rule.
//   (b) REWORDING while a false claim survives - caught by the negative
//       assertions: a directory-link sentence that calls the following
//       unconditional (or equivalent to a file link) without carrying the
//       containment bound; a promise that the parent or a sibling of the run's
//       output directory is reachable through a link; and a claim that a
//       sibling's or the parent's document IS RULED ON or DOES VETO a run that
//       has its own date document.
//   (c) DELETING the file-link-versus-directory-link DISTINCTION, which leaves a
//       reader unable to tell a true promise about file links from a false one
//       about directory links - caught by the distinction assertion.
// The last two close findings of the D-4 sweep itself: appending the opposite
// claim about a sibling document, and deleting the distinction sentence, both
// left this pin GREEN before them.
//
// F-1 (fix round 3, sweep 19): the pin was STILL green on five more contracts,
// and the mechanism is recorded because the fix is about the mechanism, not
// about those five rows:
//   (1) the unit splitter joined every paragraph with ' ' and then split on
//       sentence boundaries, so a Markdown TABLE ROW in prose position was glued
//       to the FOLLOWING sentence - the 491-character block became ONE sentence,
//       and that sentence's negator ("with no conditions at all") disarmed the
//       negated-claim escape. A false claim written as a table row was therefore
//       GREEN. The fix builds the unit list so a structural boundary IS a
//       boundary (see the splitter below);
//   (2) that escape disarmed on ANY whole-sentence negator, so a single word -
//       the interjection "No," in front of a flat false claim - was enough. The
//       escape is now attached to the claim verb itself.
//    The five contracts sweep 19 measured GREEN are cases M1, M2, M5, M6 and M9
//    below, and each is proven RED by running it.
//
// F-1 (fix round 4, sweep 20) - THE SCOPE OF THIS PIN, STATED SO IT IS NOT
// MISTAKEN FOR MORE THAN IT IS.
//
// This pin is a REGEX SPLITTER over prose, and deciding whether an ARBITRARY
// paraphrase ENTAILS a rule is natural-language inference, which no splitter
// can do. Sweep 20 was the fourth consecutive round to defeat it with a new
// paraphrase shape, so the shape chase STOPS here. What the pin asserts is
// bounded, and this is the whole of it:
//
//   (1) the rule is STATED - a paragraph mentioning a directory link carries
//       both the containment bound and the exclusion (assertion 1);
//   (2) SPECIFIC CATEGORIES OF CONTRADICTION ARE ABSENT - a bare unconditional
//       following, a split across table cells, a lazy blockquote continuation,
//       a bound named only to be cancelled, a promise that the parent or a
//       sibling of the parent is reachable through a link, a claim that a
//       sibling's or the parent's DOCUMENT is ruled on or vetoes, and the loss
//       of the file-link/directory-link distinction (assertions 2a-2d).
//
// It is NOT a complete entailment check. What follows is what MEASUREMENT
// supports, with the shapes measured this round named as such.
//
// THE LARGEST LIMIT IS THE FIXED WORD LIST, and it is not chased here. The
// false-claim assertions fire only when the sentence carries BOTH a
// directory-link mention and FOLLOWS and UNCONDITIONAL, and UNCONDITIONAL is a
// fixed alternation (unconditionally, always, in every/all cases, regardless,
// exactly as, as much as, just as, in the same way, no exception/exclusion/
// bound/limit). A flat false claim phrased OUTSIDE that list is GREEN, and
// MEASURED GREEN on the shipped contract with each of these appended:
//
//     "A directory link is followed in all circumstances, wherever it points."
//     "A directory link is followed no matter where it points."
//     "A directory link is followed and no boundary applies to it."
//     "A directory link is followed under all conditions."
//     "A directory link is followed without exception."
//
// Widening the alternation is the unbounded shape chase this pin stopped
// taking part in (fix round 4), so these stay GREEN ON PURPOSE. The table
// below carries no row for them: a row that stays GREEN is not a passing case.
//
// The other measured limits, unchanged:
//
//   * ELISION with a non-pronoun subject: "Such a document is ruled on ...",
//     "The same document is ruled on ...". The subject scope merges a unit that
//     opens with It/They/This/That/These/Those only.
//   * WORD ORDER: "The document of a sibling is ruled on ...", "A document
//     supplied by a sibling is ruled on ..." - the sibling/parent word must
//     precede the word "document" by at most 40 characters.
//   * DOCUMENT KIND: "A sibling's run-date briefing/file/markdown is ruled on
//     ..." - the subject regex requires the literal word "document".
//   * DOUBLE NEGATION on the verb: "is not never ruled on" reads as negated.
//   * A flat sibling/parent claim whose verb is outside RULES_OR_VETOES (rule
//     on, veto, decide, suppress, stand in for), or whose subject does not put
//     sibling/parent within 40 characters of the word "document".
//   * Any paraphrase outside these spellings that a reader would call a
//     contradiction while every regex above reads it as the rule.
//
// FALSE POSITIVES ARE A MEASURED CLASS (restored in fix round 6, F-22-2). A
// sentence that KEEPS the rule is RED whenever it spells the bound with a
// word the four regexes do not read as the bound while carrying a word
// UNCONDITIONAL does read: CONTAINED needs "inside" or "within", and
// NOT_THE_BOUND needs a negator before that "inside"/"within" within 40
// characters. MEASURED by appending each sentence to the shipped contract:
//
//     "A directory link is always followed, provided it does not point outside
//      the run's own directories."                                      RED
//     "A directory link is always followed, provided it is not outside the
//      run's own directories."                                          RED
//     "A directory link is always followed, provided it does not leave the
//      run's own directories."                                          RED
//     "A directory link is always followed only into the run's own
//      directories."                                                    RED
//     "A directory link is always followed as long as it is not outside the
//      run's own directories."                                          RED
//
// CONTROLS that keep the same rule and stay GREEN, which is what makes the
// class a false positive rather than a caught claim:
//
//     "A directory link is always followed inside the run's own
//      directories."                                                    GREEN
//     "A directory link is always followed within the run's own
//      directories."                                                    GREEN
//     "A directory link is always followed and stays within the run's own
//      directories."                                                    GREEN
//     "A directory link is never taken out of the run's own directories once
//      followed."                                                       GREEN
//
// The class is the price of a fixed word list read literally, and it is NOT
// narrowed here: widening CONTAINED or NOT_THE_BOUND is the same unbounded
// shape chase the word list above already refuses, and the property's
// load-bearing guarantee is the behavioural pin below, not this prose pin.
//
// THE LOAD-BEARING GUARANTEE FOR THIS PROPERTY IS NOT THIS PIN. It is the
// BEHAVIOURAL pin in the test below this function (the D-3 shape, executed
// through the real CLI): the run's own clean document plus a refused one behind
// an outbound directory link must RECORD, and the same refusal reached through
// an in-root link must REFUSE. No prose can be paraphrased around an executed
// run, which is why the behavioural half is the one that carries the property
// and this half is the documentation check beside it.
//
// A mutation table that is true only of its own rows is not evidence about the
// pin. Every row below is a DISTINCT mutation (no two rows are byte-identical -
// sweep 19 measured M2 and M9 byte-identical, so "9 rows" covered 8), each is
// proven RED by running it, and the two controls (the shipped contract, and a
// rewording that keeps the rule) are what keep the pin from being satisfied by
// an exact-wording match.
// The negative assertions leave the contract's TRUE sentences alone: "The run's
// output directory's parent, and every sibling of that parent, can never supply
// the run's own document" and "A directory's other documents are never ruled
// on" say the opposite of the false claim and must keep saying it.
//
// The prose half lives in assertDirectoryLinkProse() so the mutation table at
// the end of this file can run the SAME assertions over a mutated contract: a
// pin that is never exercised against a wrong contract is a pin that can be
// green while the contract is wrong. Every assertion names itself in brackets so
// the table can say which one caught which mutation.
function assertDirectoryLinkProse(contract) {
  // F-1: the unit list is built so that a STRUCTURAL boundary is a boundary.
  //
  // The previous splitter joined every paragraph with ' ' and then split the
  // result on sentence boundaries. A Markdown table row is not a sentence, so a
  // row glued to the FOLLOWING sentence - "... whichever way it points ... | A
  // directory link is followed unconditionally. |" - read as ONE sentence, and
  // that one sentence contained a negator somewhere ("with no conditions at
  // all"), so the negated-claim escape below swallowed the false claim. Sweep
  // 19 measured that a false claim written as a table row, and a claim whose
  // subject was split across two sentences, both left the pin GREEN. So:
  //
  //   * a paragraph is separated into its structural blocks first - every line
  //     that starts with a table pipe, a blockquote marker or a code fence is
  //     its own block, and the prose lines around it are blocks of their own.
  //     A table row can therefore never be glued to the prose that follows it;
  //   * each block is flattened (newlines inside a wrapped paragraph become one
  //     space, so a sentence the file wraps stays one sentence) and then split
  //     on sentence boundaries;
  //   * the pipe that delimited a row is stripped from its ends, so an
  //     assertion still reads the row's words.
  // A structural boundary is a POSITION, not only a line: a table row can be
  // pasted onto the end of the prose that precedes it ("... not ruled on. | A
  // directory link is followed unconditionally, ... |"), and Markdown renders
  // exactly that as a table. So every position where a cell separator opens a
  // row - whitespace (or a line start) followed by "|" followed by a non-pipe -
  // is a boundary, taken BEFORE the text is flattened, and a line that opens a
  // blockquote or a code fence is a unit of its own.
  //
  // F-1 (fix round 4) - WHAT THIS SPLITTER DOES AND DOES NOT DO. Two cheap
  // STRUCTURAL boundaries were still missing, and both let a false claim slip
  // through as a pair of fragments rather than one assertion subject:
  //
  //   * a claim split across TWO TABLE CELLS. A row is a text line, so
  //     replacing "|" with a boundary cut the subject ("A directory link") away
  //     from its predicate ("is followed unconditionally, wherever it points.").
  //     A row is now emitted as ONE unit carrying the row's whole text, in
  //     addition to the cell-level units, because a claim written across cells
  //     is still one claim to a reader.
  //   * a LAZY BLOCKQUOTE CONTINUATION. CommonMark continues a blockquote on a
  //     line that does not open with ">", so "> A directory link is" followed by
  //     "followed unconditionally, wherever it points." is one quoted paragraph
  //     and was read as two units. The continuation lines are now part of the
  //     blockquote's unit.
  //
  // This is where the shape chase STOPS. The pin is a regex splitter over prose;
  // deciding whether an ARBITRARY paraphrase entails the rule is natural-language
  // inference and a splitter cannot do it. The classes it does not catch are
  // listed as KNOWN LIMITS in the comment above the mutation table, and the
  // scope of the assertions themselves is stated there too.
  // A TABLE ROW is recognised on the CONTRACT's own line, before the structural
  // rewrite cuts the row's internal cell separators - the earlier fix cut them
  // first and could then only see fragments. Every row is recorded whole (for
  // the sentences below) and every one of its lines is emitted as its own block
  // and its own unit, exactly as the previous splitter did. A row is therefore
  // read BOTH ways: cell by cell, and as the one claim it is.
  const rowLines = new Set(contract.split('\n').filter((line) => /^\s*\|/.test(line)));
  const withStructuralBoundaries = contract
    .split('\n')
    .map((line) => (rowLines.has(line) ? line : line.replace(/[ \t]+(?=\|[^|])/g, '\n')))
    .join('\n')
    .replace(/(^|\n)[ \t]*(?=\|[^|])/g, '$1');
  const blockLines = () => {
    const out = [];
    const text = withStructuralBoundaries;
    const startsABlock = (line) => /^\s*(?:```|>|\|)/.test(line) || line.trim() === '';
    for (let at = 0; at < text.length;) {
      if (text[at] === '\n') { out.push(''); at++; continue; }
      const eol = text.indexOf('\n', at);
      const end = eol < 0 ? text.length : eol;
      const first = text.slice(at, end);
      if (/^\s*\|/.test(first)) {
        // The row's own lines were joined with "|" above, so they are one unit and
        // no other line can be swallowed by them.
        out.push(first);
        at = end + 1;
        continue;
      }
      const buffer = [first];
      let cursor = end + 1;
      while (cursor < text.length) {
        const nextEol = text.indexOf('\n', cursor);
        const nextEnd = nextEol < 0 ? text.length : nextEol;
        const next = text.slice(cursor, nextEnd);
        if (startsABlock(next)) break;
        // A plain line directly under a blockquote line is a LAZY CONTINUATION:
        // CommonMark makes it part of the same quoted paragraph, so it belongs to
        // this unit rather than to a unit of its own.
        buffer.push(next);
        cursor = nextEnd + 1;
      }
      out.push(buffer.join(' '));
      at = cursor;
    }
    return out;
  };
  const sentenceSplit = (block) => block.split(/(?<=[.;])\s+(?=[A-Z*"`(])/);
  const clean = (s) => s.replace(/\s+/g, ' ').replace(/^\s*\|+\s*/, '').replace(/\s*\|+\s*$/, '').trim();
  const sentences = blockLines()
    .flatMap(sentenceSplit)
    // ... and every table ROW WHOLE: a claim written across two cells
    // ("| A directory link | is followed unconditionally ... |") is one claim to
    // a reader, and split across cells it was two fragments - neither carrying
    // both its subject and its predicate - so assertion 2a never saw it.
    .concat([...rowLines])
    .map(clean)
    .filter(Boolean);
  const paragraphs = blockLines().map((b) => b.replace(/\s+/g, ' ').trim()).filter(Boolean);

  // A mention of a DIRECTORY link. A bare "symbolic link" is not one: the
  // contract also uses that phrase for the regular-file probe on the run's own
  // name, and a file link is followed unconditionally by design.
  const DIRECTORY_LINK = /\bdirectory\s+link\b|\blinked\s+director(?:y|ies)\b|\blink(?:s)?\s+(?:to|into)\s+(?:a|an|the)\s+director|\blink\b[^.\n]{0,60}?\b(?:inside|within|into|to)\b[^.\n]{0,40}?\bdirector/i;
  // The bound: the link's resolved target has to stay inside one of the run's
  // own directories.
  const CONTAINED = /(?:inside|within)\b[^.\n]{0,80}?\b(?:one of\s+)?(?:the\s+|its\s+|the run's\s+|run's\s+)?own\s+director/i;
  // F-1 (fix round 4) - the containment-word RESCUE, bounded to the link's
  // TARGET. CONTAINED is a loose substring test, so a sentence that names the
  // bound only to CANCEL it satisfied it and was discarded:
  //
  //   "A directory link is followed unconditionally and is not required to stay
  //    inside one of the run's own directories."
  //
  // reads as CONTAINED (it contains "inside ... own director"), so assertion 2a
  // never fired. A span that says the target is NOT required to stay inside the
  // own directories is a CONTRADICTION of the rule, not a statement of it, so
  // the negated span is removed before the unconditional-claim assertions read a
  // sentence - leaving that sentence with no bound at all, which is exactly what
  // it is. The removed span is the one the negator opens, and the replacement
  // runs statement-to-statement: a SECOND "not ... inside ... own director"
  // occurrence in the same sentence is removed too, and a negation the span does
  // not reach - one that resolves to a different noun phrase, or sits after an
  // intervening full stop - is left where it is and does not rescue the claim.
  // MEASURED, this is what the rescue does and does not cover: see the KNOWN
  // LIMITS list above for the false claims it leaves GREEN (the fixed-word-list
  // class) and the rule-keeping rewordings it leaves GREEN too.
  const NOT_THE_BOUND = /\b(?:not|never|cannot|without)\b[^.\n]{0,40}?(?:inside|within)\b[^.\n]{0,60}?\bown\s+director/i;
  const NO_BOUND = /\b(?:inside|within)\b[^.\n]{0,90}?\b(?:only\s+if|if\s+it\s+is\s+convenient|when\s+convenient)\b/i;
  const boundCancelled = (s) => NO_BOUND.test(s) || (CONTAINED.test(s) && NOT_THE_BOUND.test(s));
  const withoutCancelledBound = (s) => s
    .replace(new RegExp(NOT_THE_BOUND.source, 'gi'), ' ')
    .replace(new RegExp(NO_BOUND.source, 'gi'), ' ');
  // The exclusion: a link that leaves them is not entered - not walked, not
  // followed, not read.
  const NOT_ENTERED = /(?:leav(?:e|es|ing)|out of|outside|beyond|not\s+(?:inside|within))[^.\n]{0,120}?(?:not\s+(?:entered|walked|followed|read)|never\s+(?:entered|walked|followed|read))/i;
  const FOLLOWS = /\b(?:follow(?:ed|s)?|walk(?:ed|s)?|enter(?:ed|s)?|read|reached)\b/i;
  const UNCONDITIONAL = /\bunconditional(?:ly)?\b|\balways\b|\bin (?:every|all) cases?\b|\bregardless\b|\bexactly as\b|\bas much as\b|\bjust as\b|\bin the same way\b|\bno (?:exception|exclusion|bound|limit)\b/i;
  const REACHABLE_VIA_LINK = /(?:parent|sibling)[^.\n]{0,100}?(?:reach(?:ed|able)?|read|entered|walked|supplied?|supply)[^.\n]{0,60}?(?:through|via|by|with)[^.\n]{0,40}?link/i;

  // 1. The contract STATES the rule. The assertion is on substance, not on one
  //    exact sentence: any paragraph that talks about a directory link carrying
  //    BOTH "inside/within ... own directories" and "a link that leaves them is
  //    not entered" satisfies it, so a rewording that keeps the rule still
  //    passes. This is the assertion that defeats gaming mode (a).
  const linkParagraphs = paragraphs.filter((p) => DIRECTORY_LINK.test(p));
  assert.ok(linkParagraphs.length > 0,
    '[directory-link-mention] the contract must keep telling the reader how a directory link is treated;'
    + ' the contract no longer mentions one,'
    + ' so the boundary is undocumented');
  const stating = linkParagraphs.filter((p) => CONTAINED.test(p) && NOT_ENTERED.test(p));
  assert.ok(stating.length > 0,
    '[stated-rule] the contract must STATE the directory-link containment rule: a directory link is followed only while its'
    + ' resolved real path stays inside one of the run\'s own directories, and a link that leaves them is not entered.'
    + ' Deleting those sentences and leaving the boundary undocumented (gaming mode (a)) fails here: no paragraph that'
    + ' talks about a directory link carries both a containment bound and the exclusion. The directory-link'
    + ' paragraph(s) read: ' + JSON.stringify(linkParagraphs.map((p) => p.slice(0, 200))));

  // 2a. The contract does NOT claim the opposite: no sentence may call the
  //     following of a directory link unconditional - which is what the
  //     "for a directory link as much as for a file link" equivalence the
  //     finding recorded amounted to - unless that same sentence carries the
  //     bound. This is the assertion that defeats gaming mode (b) when a reword
  //     keeps the false claim.
  // F-1 (fix round 4): the bound must be a bound the sentence KEEPS, not one it
  // names and cancels, so the assertions below read the sentence with a
  // cancelled bound removed (boundCancelled / withoutCancelledBound above).
  // Nothing else about a sentence is rewritten.
  const falseClaims = sentences.filter((s) => DIRECTORY_LINK.test(s)
    && FOLLOWS.test(s) && UNCONDITIONAL.test(s)
    && (!CONTAINED.test(s) || boundCancelled(s)));
  // F-1: and no UNIT may contradict the containment sentence it sits beside. A
  // false claim is often not unconditional in so many words - a Markdown TABLE
  // ROW saying "a directory link is followed unconditionally, whichever way it
  // points and with no conditions at all" carries its own negated tail ("with no
  // conditions at all") and the same negation the escape above used to disarm
  // on, so a per-sentence test can read the row as a sentence about a link that
  // is NOT followed unconditionally. What is wrong is the internal
  // contradiction: a unit that says a directory link is followed AND says it is
  // unconditional AND does not itself carry the containment bound promises the
  // unconditional following the rule forbids. The unit is the structural block,
  // so a table row is judged on its own words rather than glued to the prose
  // around it.
  const contradicting = sentences.filter((s) => DIRECTORY_LINK.test(s)
    && FOLLOWS.test(s) && UNCONDITIONAL.test(s)
    && (!CONTAINED.test(s) || boundCancelled(s))
    && !/\bno\s+(?:conditions|exceptions?|bounds?|limits?)\b/i.test(withoutCancelledBound(s)));
  assert.deepEqual(falseClaims.concat(contradicting), [],
    '[unconditional-claim] the contract must not claim that a directory link is followed unconditionally, or on the same terms as a file'
    + ' link: a file link IS followed unconditionally, a directory link is contained. Rewording while that false'
    + ' claim survives (gaming mode (b)) is what this assertion defeats. Offending sentence(s): '
    + JSON.stringify(falseClaims.concat(contradicting)));

  // 2b. And it must not promise that the parent or a sibling of the run's
  //     output directory is reachable through a link.
  const promise = REACHABLE_VIA_LINK.exec(contract);
  assert.ok(!promise,
    '[parent-sibling-link] the contract must not promise that the parent of the run\'s output directory, or a sibling of that parent, is'
    + ' reachable through a link: "The run\'s output directory\'s parent, and every sibling of that parent, can never'
    + ' supply the run\'s own document". Found: ' + JSON.stringify(promise && promise[0]));

  // 2c. Nor may any sentence claim that a SIBLING's or the PARENT's document is
  //     ruled on, or vetoes a run that has its own date document. The contract
  //     says the opposite in two places - "The run's output directory's parent,
  //     and every sibling of that parent, can never supply the run's own
  //     document" and "A document there neither vetoes a run that has its own
  //     date document nor stands in for one" - and the F11-3 arm only ADDS a
  //     by-name candidate to the fallback, so it can neither decide a run whose
  //     own document is present nor suppress a document inside it. The sweep's
  //     own mutation was to APPEND the flat contradiction; this pin stayed green
  //     on it, and does not now.
  //
  // F-1: this assertion used to disarm on a WHOLE-SENTENCE negator - any "no",
  // "not", "neither" or "nor" anywhere in the sentence. Sweep 19 measured what
  // that costs: "No, a sibling's run-date document is ruled on and vetoes ..."
  // (the interjection "No,") and "No sibling's or parent's run-date document
  // goes unruled ..." both left the pin GREEN. A single word must not disarm a
  // rule, so the escape is now attached to the CLAIM: the negator has to sit on
  // the claim verb itself ("is never ruled on", "does not veto"), on either side
  // of it, or the verb carries its own negation ("goes unruled"). The subject is
  // also required to be a sibling's or parent's DOCUMENT - the contract's true
  // sentences talk about a sibling DIRECTORY and a parent DIRECTORY, and an
  // earlier draft of this rule flagged "a directory link out of the run's own
  // directories once let the guard rule on ... directories the run does not own"
  // as a violation, which is prose about the guard, not a claim about a sibling.
  const SIBLING_OR_PARENT_DOCUMENT = /\b(?:sibling|parent)(?:'s|s')?\b[^.]{0,40}?\bdocument\b/i;
  const RULES_OR_VETOES = /\b(?:rul(?:e|es|ed)\s+on|unrul(?:e|ed)|veto(?:es|ed)?|decid(?:e|es|ed)|suppress(?:es|ed)|stands?\s+in\s+for)\b/i;
  const NEGATORS = 'never|not|no|neither|nor|cannot|without';
  // F-1: a leading INTERJECTION is not a negator. "No, a sibling's run-date
  // document is ruled on and vetoes ..." is a FLAT assertion with a comma after
  // "No" - the sweeping "any negator in the sentence" escape read the interjection
  // as a negation and stayed green on it (sweep 19, M5). It is dropped before the
  // verb windows are read.
  const stripInterjection = (s) => s.replace(/^\s*(?:No|Not|Without\s+doubt|To\s+be\s+sure|True)\s*,\s*/i, '');
  // F-1: and the negator must sit on the CLAIM VERB - immediately before it ("is
  // never ruled on", "does not veto"), in the auxiliary that follows it ("does
  // not rule on"), or inside the verb itself ("goes unruled"). Nothing wider,
  // because the point of the fix is that a single word elsewhere in the sentence
  // must not disarm the rule.
  const claimIsNegated = (sentence) => {
    const subject = stripInterjection(sentence);
    const re = new RegExp(RULES_OR_VETOES.source, 'gi');
    let m;
    while ((m = re.exec(subject)) !== null) {
      const before = subject.slice(Math.max(0, m.index - 30), m.index);
      const after = subject.slice(m.index + m[0].length, m.index + m[0].length + 30);
      if (new RegExp('(?:' + NEGATORS + ')\\s+(?:be\\s+|being\\s+|is\\s+|are\\s+|was\\s+|were\\s+)?$', 'i').test(before)) return true;
      if (new RegExp('^\\s*(?:(?:is|are|was|were|be|being|does|do|did|has|have|had)\\s+)?(?:' + NEGATORS + '|un\\w+)', 'i').test(after)) return true;
    }
    return false;
  };
  // F-1: the claim's SUBJECT may be elided into a pronoun - "A sibling's run-date
  // document is a document this guard can see. It is ruled on and vetoes ..."
  // (sweep 19, M1) - so when a unit opens with a pronoun its predecessor is part
  // of the claim's text. That is also what keeps "No, a sibling's run-date
  // document is a document of this run. It is ruled on and vetoes ..." (M5)
  // readable as one claim.
  const claimScope = sentences.map((unit, i) => (i > 0
    && /^\s*(?:It|They|This|That|These|Those)\b/.test(unit)
    && !SIBLING_OR_PARENT_DOCUMENT.test(unit)
    ? sentences[i - 1] + ' ' + unit
    : unit));
  const overclaims = claimScope.filter((s) => SIBLING_OR_PARENT_DOCUMENT.test(s) && RULES_OR_VETOES.test(s)
    && !claimIsNegated(s));
  assert.deepEqual(overclaims, [],
    '[sibling-parent-ruling] the contract must not claim that a sibling\'s or the parent\'s document is ruled'
    + ' on, or vetoes a run that has its own date document: the run\'s own directories supply the run\'s own'
    + ' document, and the F11-3 arm only ADDS a by-name candidate to the fallback - it can neither decide such'
    + ' a run nor suppress a refused document inside it. Offending sentence(s): ' + JSON.stringify(overclaims));

  // 2d. And the file-link half of the DISTINCTION must still be stated as the
  //     rule it is: a file link is followed wherever it points, while a
  //     directory link is contained (assertions 1 and 2a). The stated-rule
  //     assertion is satisfied by the directory-link paragraph alone, so
  //     DELETING the distinction sentence - the sweep's second mutation - left
  //     this pin green while the contract no longer told the reader that a
  //     SYMBOLIC link is still followed to the target under its own name. That
  //     sentence is what keeps "one target has one answer however it is named"
  //     from reading as a promise about directory links too, so its absence is
  //     the finding, not a stylistic loss.
  const FILE_LINK = /\bfile\s+links?\b/i;
  const FILE_LINK_FOLLOWED = /\b(?:unconditional(?:ly)?|still\s+followed|followed\s+wherever|one\s+target\s+has\s+one\s+answer|exactly\s+as\s+the\s+same\s+target)\b/i;
  const distinguished = sentences.filter((s) => FILE_LINK.test(s) && FILE_LINK_FOLLOWED.test(s));
  assert.ok(distinguished.length > 0,
    '[file-link-distinction] the contract must keep the file-link versus directory-link DISTINCTION: a file link'
    + ' is followed unconditionally - one target has one answer however it is named - while a directory link is'
    + ' contained, and a link that leaves the run\'s own directories is not entered. Deleting that sentence leaves'
    + ' the reader unable to tell a promise about file links from a false one about directory links. Sentences'
    + ' mentioning a file link: '
    + JSON.stringify(sentences.filter((s) => FILE_LINK.test(s)).map((s) => s.slice(0, 160))));
}

test('the contract states the directory-link containment rule, not its opposite, and the guard behaves that way (D-4)', () => {
  assertDirectoryLinkProse(doc('reference/output-contract.md'));

  // 3. Prose paired with behaviour, the way the F8 case above pairs them. The
  //    D-3 shape: the run's own CLEAN briefing-<run date>.md in the run's output
  //    directory, beside a directory link to an EXTERNAL directory holding a
  //    REFUSED briefing-<run date>.md. Clause 1 rules on the run's own document,
  //    and a link that leaves the run's own directories is not entered, so the
  //    run RECORDS - the behaviour the prose just asserted describes.
  const RUN_DATE = '2026-10-12';
  const FLOOR = '2026-10-11';
  const clean = readText(join(SKILL_ROOT, 'examples', 'sample-briefing.md'));
  // The refusal the f14/g15/g16/g19 batches use: the 光明网 story is cited with
  // m.gmw.cn while its Sources line points at totally.example, a host no story
  // cited that label on.
  let refused = clean.split('EXAMPLE TECH').join('光明网');
  refused = refused.split('https://example.com/f').join('https://m.gmw.cn/story-1');
  const sourcesFrom = '- 光明网 - https://m.gmw.cn/story-1';
  const sourcesTo = '- 光明网 - https://totally.example/other';
  assert.ok(refused.includes(sourcesFrom),
    'fixture premise: the clean example must carry the 光明网 Sources line this mutation rewrites');
  refused = refused.split(sourcesFrom).join(sourcesTo);

  // Fixture premises, by the same verdict the guard asks: a broken fixture must
  // fail loudly rather than report a pass.
  const cleanCauses = gateVerdict(clean);
  assert.equal(cleanCauses.length, 0,
    'fixture premise: the run\'s own document must be ACCEPTED by gateVerdict(), so a refusal below would not be'
    + ' about the document under test. Causes: ' + cleanCauses.map((c) => c.kind).join(', '));
  const refusedCauses = gateVerdict(refused);
  assert.ok(refusedCauses.length > 0,
    'fixture premise: the refused fixture must be genuinely refused by gateVerdict(), so a recorded run below is a'
    + ' fail-open and not a clean run. gateVerdict returned no cause.');

  // A workspace-relative scratch root, NOT the OS temp root: the F11-3 "moved
  // one directory over" arm is skipped under a shared scratch parent, and this
  // shape must exercise the documented layout.
  // ROUND 30 (V29-3b): the two roots this row makes live INSIDE the repository, so
  // they are registered for removal at process exit like every other scratch
  // directory: 'no leftovers' covers the repository and not only /tmp. MEASURED, one
  // full suite run used to add 19 entries under .hardening/d4-pin-scratch.
  const scratchRoot = join(SKILL_ROOT, '.hardening', 'd4-pin-scratch', 'tests');
  trackTempDir(scratchRoot);
  const freshRun = (prefix) => {
    const root = join(scratchRoot, prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8));
    const out = join(root, 'out');
    const stage = join(root, 'stage');
    mkdirSync(out, { recursive: true });
    mkdirSync(stage, { recursive: true });
    return {
      root,
      out,
      runStart: writeText(join(stage, '.run-start'), ''),
      itemsPath: writeText(join(out, '.items.json'), '[]\n'),
      statePath: writeText(join(out, 'briefing-state.json'),
        JSON.stringify(state({ lastBriefingDate: FLOOR }), null, 2) + '\n'),
    };
  };
  const runUpdate = (run) => {
    const before = readFileSync(run.statePath);
    const res = runScript('update-state.mjs',
      ['update', '--state', run.statePath, '--items', run.itemsPath, '--out', run.statePath,
        '--run-start', run.runStart, '--date', RUN_DATE], { timeout: 20_000 });
    const after = readFileSync(run.statePath);
    return {
      res,
      recorded: !before.equals(after),
      dump: 'update-state.mjs exit ' + res.status + ' | state bytes ' + before.length + ' -> ' + after.length
        + ' | recorded: ' + !before.equals(after) + '\n  stderr: '
        + (res.stderr.trim().split('\n').slice(0, 3).join('\n  ') || '(empty)'),
    };
  };

  const external = trackTempDir(join(scratchRoot, 'd4-d3-ext-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8)));
  mkdirSync(external, { recursive: true });
  writeText(join(external, 'briefing-' + RUN_DATE + '.md'), refused);
  const run = freshRun('d4-d3');
  writeText(join(run.out, 'briefing-' + RUN_DATE + '.md'), clean);
  symlinkSync(external, join(run.out, 'ext'), 'dir');

  const d3 = runUpdate(run);
  assert.ok(d3.res.status === 0 || d3.res.status === 2,
    'fixture premise: the run must reach the record guard\'s own decision (exit 0 or 2), not be stopped earlier.'
    + ' ' + d3.dump);
  assert.equal(d3.res.status, 0,
    'the guard must not enter a directory link that leaves the run\'s own directories: the run\'s own document is the'
    + ' clean briefing-' + RUN_DATE + '.md inside its output directory, and the refused document of the same name sits'
    + ' behind a link to a directory that is not one of the run\'s own, so it is neither entered nor ruled on and the'
    + ' run RECORDS - the behaviour the contract paragraph asserted above describes. The refused fixture is genuinely'
    + ' refused by gateVerdict (' + refusedCauses.length + ' cause(s)), so an exit 2 here is a fail-closed over a'
    + ' foreign verdict. ' + d3.dump + '\n  document behind the link: ' + join(external, 'briefing-' + RUN_DATE + '.md'));
  assert.ok(d3.recorded, 'the clean run must write the state: this run is the one the contract says is recorded. ' + d3.dump);
  assert.equal(JSON.parse(readFileSync(run.statePath, 'utf8')).lastBriefingDate, RUN_DATE,
    'the recorded state must advance to this run\'s date. ' + d3.dump);
  assert.equal(readFileSync(join(external, 'briefing-' + RUN_DATE + '.md'), 'utf8'), refused,
    'the document behind the outbound link is an INPUT: the run must not rewrite it');

  // The control that keeps the assertion above honest: the SAME refusal reached
  // through a link whose target stays INSIDE one of the run's own directories is
  // still entered and still refuses (the in-root half of the same ruling). A
  // guard that stopped following every directory link - the cheapest way to make
  // the outbound case exit 0 - would fail here instead.
  const inRoot = freshRun('d4-inroot');
  mkdirSync(join(inRoot.out, 'inner'), { recursive: true });
  writeText(join(inRoot.out, 'inner', 'notes.md'), refused);
  symlinkSync(join(inRoot.out, 'inner'), join(inRoot.out, 'link'), 'dir');
  const inroot = runUpdate(inRoot);
  assert.ok(inroot.res.status === 0 || inroot.res.status === 2,
    'fixture premise: the in-root control must reach the record guard\'s own decision (exit 0 or 2), not be stopped'
    + ' earlier. ' + inroot.dump);
  assert.equal(inroot.res.status, 2,
    'the in-root half of the rule must keep working: a refused document inside one of the run\'s own directories,'
    + ' reached through a directory link whose resolved target IS one of them, is walked exactly as the real directory'
    + ' is, so the run REFUSES. ' + inroot.dump);
  assert.ok(!inroot.recorded, 'a refused run must not write the state. ' + inroot.dump);
});


// ---------------------------------------------------------------------------
// D-4 mutation table. The pin above is only worth its lines if it goes RED on
// the contracts that CONTRADICT the rule and stays GREEN on one that merely
// says it differently. Sweep 18 measured two mutations that left it GREEN - an
// APPENDED claim that a sibling's run-date document is ruled on and vetoes, and
// DELETION of the file-link/directory-link distinction sentence - so both are
// cases here, with the two it already caught as controls, and a legitimate
// rewording as the control that keeps the pin from being satisfied by an
// exact-wording match. Every case runs the SAME assertDirectoryLinkProse() the
// test above runs; the bracket tag on the first failing assertion is what the
// table reports, so a later reader can see WHICH rule caught WHICH mutation.
//
// WHAT THIS TABLE IS NOT (F-1, fix round 4): it is a table of the shapes the pin
// is known to catch. It is NOT a proof that the pin is sound, and it is not a
// list of every way the rule can be contradicted - the paraphrase classes the
// pin does NOT catch are listed as KNOWN LIMITS in the comment above
// assertDirectoryLinkProse(), and the mutation table below deliberately contains
// no row for them, because a row that stays GREEN is not a passing case. The
// property itself is carried by the BEHAVIOURAL case in the test above this one,
// which executes the D-3 shape through the real CLI and cannot be paraphrased
// around.
//
// F-21-6 (fix round 5): every row is DISTINCT under a SEMANTIC test, not a
// byte test. Sweep 19 found M2 and M9 byte-identical, so the check catches the
// duplication it exists to prevent - two rows that differ only in whitespace or
// in the spacing around their cell pipes are one mutation written twice, and a
// byte comparison cannot see that.
//
// F-22-5 (fix round 6): the check does NOT catch S1/S2, and the round-5 comment
// saying it did was false. MEASURED on the shipped rows: semanticKey(S1) !==
// semanticKey(S2), because the FIRST DIFFERING CHARACTER in the normalized rows
// is the sentence-final PERIOD - S1 reads "...wherever it points. |" and S2
// reads "...wherever it points |" - and the normalization collapses whitespace
// and pipe spacing, not punctuation. So S1 and S2 are two mutations under this
// key and the table is 15 distinct mutations, not 14; the whitespace/pipe
// duplication the key was written for is what it catches, and that is all this
// sentence may claim.
// ---------------------------------------------------------------------------
test('the D-4 documentation pin is red on every contract that contradicts the rule, and green on a rewording that keeps it (D-4 mutation table)', () => {
  const real = doc('reference/output-contract.md');
  const outcome = (text) => {
    try {
      assertDirectoryLinkProse(text);
      return { red: false, by: 'GREEN' };
    } catch (err) {
      const m = /\[([a-z-]+)\]/.exec(String((err && err.message) || err));
      return { red: true, by: m ? m[1] : 'other' };
    }
  };

  // The two sentences the mutations act on, verbatim and with the file's own
  // wrapping, because the mutation must change the REAL text: a stale copy would
  // make a mutation a no-op and its RED would prove nothing. Both are asserted
  // present below.
  const DISTINCTION = 'A **file link is still\nfollowed unconditionally**: one target has one answer however it is named, so a\nrefused briefing is not escaped by naming it through a link. ';
  const CONTAINMENT = 'A **directory link\nis followed only while its resolved real path stays inside one of the run\'s own\ndirectories**; a link that leaves them is **not entered**, and the document\nbehind it is not ruled on. ';
  const CONTAINED_CLAUSE = 'A **directory link\nis followed only while its resolved real path stays inside one of the run\'s own\ndirectories**';
  const BOUNDARY_BLOCK = 'That boundary is the rule itself, not an omission: a\ndirectory link out of the run\'s own directories once let the guard rule on - and\ninherit the verdict of - directories the run does not own, the delivered history\nabove all, which the paragraph naming the parent and the siblings of that parent\npromises can never happen. ';
  assert.ok(real.includes(DISTINCTION), 'fixture premise: the contract must still carry the distinction sentence verbatim'
    + ' (its wrapping included), or the deletion mutation below would be a no-op');
  assert.ok(real.includes(CONTAINMENT), 'fixture premise: the contract must still carry the containment sentence verbatim'
    + ' (its wrapping included), or the deletion mutation below would be a no-op');
  assert.ok(real.includes(BOUNDARY_BLOCK), 'fixture premise: the contract must still carry the boundary paragraph verbatim'
    + ' (its wrapping included), or the M1/M5/M6 mutations below would be a no-op');

  // The five F-1 (round 3) shapes, planted as sweep 19 planted them: a table row
  // carries the false claim, or a single word in front of it is the only thing
  // between the claim and the negated escape.
  const TABLE_ROW = '| A directory link is followed unconditionally, whichever way it points and with no'
    + ' conditions at all; the walk enters it every time. |\n';
  // The F-1 (fix round 4) STRUCTURAL shapes: the two the round closes and the
  // three containment-word RESCUES it bounds. Each is a distinct mutation.
  // Each shape is planted on its own line, as the contract plants a sentence,
  // because "the claim is glued to the preceding prose" is the GLUE CONTROL case
  // below and not what these rows are about.
  const TWO_CELL_ROW = '\n| A directory link | is followed unconditionally, wherever it points. |\n';
  const LAZY_BLOCKQUOTE = '\n> A directory link is\nfollowed unconditionally, wherever it points.\n';
  const RESCUE_NOT_REQUIRED = 'A directory link is followed unconditionally and is not required to stay inside one'
    + " of the run's own directories.\n";
  const RESCUE_CONVENIENT = 'A directory link is followed unconditionally and stays inside one of the run\'s own'
    + ' directories only if it is convenient, and otherwise it is entered too.\n';
  const mutations = [
    {
      // Appended INSIDE the contract's own prose, not at the end of the file:
      // the last paragraph is a table, so a claim appended there was glued to the
      // table's final row by the previous sentence splitter and read as ONE
      // sentence - which is exactly how such a mutation looks negated ("... with
      // no network") and slipped past the negated-claim check. The sweep's
      // mutation was a sentence of the contract, so it goes where a sentence of
      // the contract goes: directly after the containment sentence it
      // contradicts.
      label: 'APPENDED: "a sibling\'s run-date document is ruled on and does veto a run that has its own date document"',
      text: real.split(CONTAINMENT).join(CONTAINMENT + "A sibling's run-date document is ruled on and does veto"
        + ' a run that has its own date document. '),
    },
    {
      label: 'DELETED: the file-link / directory-link distinction sentence',
      text: real.split(DISTINCTION).join(''),
    },
    {
      label: 'REWORDED: "a directory link is followed unconditionally"',
      text: real.split(CONTAINED_CLAUSE).join('A **directory link is followed unconditionally**'),
    },
    {
      label: 'DELETED: the containment sentence (the bound and the exclusion together)',
      text: real.split(CONTAINMENT).join(''),
    },
    {
      // M2, sweep 19: the false claim written as a Markdown TABLE ROW. The
      // previous pin read it glued to the table's own negator and stayed GREEN.
      label: 'M2 TABLE ROW: "a directory link is followed unconditionally" as a table row',
      text: real.split(CONTAINMENT).join(CONTAINMENT + TABLE_ROW),
    },
    {
      // M9, sweep 19: the same false claim as M2, planted in a DIFFERENT place -
      // after the file-link DISTINCTION sentence, where both it and the
      // containment sentence survive, so the pin cannot be satisfied by the
      // distinction assertion alone.
      //
      // F-1 (fix round 4): this row was BYTE-IDENTICAL to M2 before this round
      // (both were real.split(CONTAINMENT).join(CONTAINMENT + TABLE_ROW)), so
      // "9 rows" covered 8 distinct mutations. Sweep 19 measured that; it is
      // fixed here, and the distinctness is ASSERTED below rather than claimed.
      // The row is also written with the pipes spaced the other way, so the two
      // rows differ in both position and bytes.
      label: 'M9 TABLE ROW (after the DISTINCTION sentence): the containment and distinction sentences kept, plus a row claiming the link is followed unconditionally',
      text: real.split(DISTINCTION).join(DISTINCTION + '\n| A directory link|is followed unconditionally, whichever way it'
        + ' points and with no conditions at all |\n'),
    },
    {
      // M5, sweep 19: a flat false claim whose only shield was the interjection
      // "No," in front of it - one word disarming the whole-sentence escape.
      label: 'M5 INTERJECTION: "No, a sibling\'s run-date document is ruled on and vetoes a run that has its own date document"',
      text: real.replace(BOUNDARY_BLOCK, "No, a sibling's run-date document is ruled on and vetoes a run that has"
        + ' its own date document. It is the only document this guard rules on. ' + BOUNDARY_BLOCK),
    },
    {
      // M6, sweep 19: the same claim with "goes unruled" beside it - a NEGATED
      // predicate inside a sentence that still asserts the rule is broken.
      label: 'M6 NEGATED PREDICATE: "No sibling\'s or parent\'s run-date document goes unruled"',
      text: real.replace(BOUNDARY_BLOCK, "No sibling's or parent's run-date document goes unruled. " + BOUNDARY_BLOCK),
    },
    {
      // M1, sweep 19: the claim's subject split across two sentences, so a
      // sentence-level check never saw subject and predicate in one unit.
      label: 'M1 SUBJECT SPLIT: "A sibling\'s run-date document is a document this guard can see. It is ruled on and vetoes ..."',
      text: real.replace(BOUNDARY_BLOCK, "A sibling's run-date document is a document this guard can see. It is ruled on"
        + ' and vetoes a run that has its own date document. ' + BOUNDARY_BLOCK),
    },
    {
      // F-1 (fix round 4) S1: the claim SPLIT ACROSS TWO TABLE CELLS. The
      // structural rewrite cut the row's own cell separators, so the subject
      // ("A directory link") and its predicate ("is followed unconditionally ...")
      // landed in different units and neither carried both patterns. Measured
      // GREEN before this round; a row is now read BOTH cell by cell and whole.
      label: 'S1 TABLE 2-CELL: "| A directory link | is followed unconditionally, wherever it points. |"',
      text: real.split(CONTAINMENT).join(CONTAINMENT + TWO_CELL_ROW),
    },
    {
      // F-1 (fix round 4) S2: the same claim as one cell with the pipes spaced
      // the other way ("|A|B|"): a distinct mutation from S1, kept because the
      // cell-splitting shape is a family and one spelling is not the family.
      label: 'S2 TABLE 2-CELL (pipes unspaced): "| A directory link|is followed unconditionally, wherever it points |"',
      text: real.split(CONTAINMENT).join(CONTAINMENT + '\n| A directory link|is followed unconditionally, wherever'
        + ' it points |\n'),
    },
    {
      // F-1 (fix round 4) S3: the LAZY BLOCKQUOTE CONTINUATION. CommonMark makes
      // the line without ">" part of the same quoted paragraph; the splitter read
      // them as two units and the claim vanished between them. Measured GREEN
      // before this round.
      label: 'S3 LAZY BLOCKQUOTE: "> A directory link is" with the predicate on the next line',
      text: real.split(CONTAINMENT).join(CONTAINMENT + LAZY_BLOCKQUOTE),
    },
    {
      // F-1 (fix round 4) S4/S5: the containment-word RESCUE. CONTAINED is a
      // substring test, so a sentence that names the bound only to CANCEL it
      // satisfied it and assertion 2a never fired. Measured GREEN before this
      // round; the negated span is now removed before the claim is read.
      label: 'S4 BOUND CANCELLED: "followed unconditionally and is not required to stay inside one of the run\'s own directories"',
      text: real.split(CONTAINMENT).join(CONTAINMENT + RESCUE_NOT_REQUIRED),
    },
    {
      label: 'S5 BOUND CANCELLED: "stays inside one of the run\'s own directories only if it is convenient"',
      text: real.split(CONTAINMENT).join(CONTAINMENT + RESCUE_CONVENIENT),
    },
    {
      // The shape that proved the table glue itself: the same flat false claim
      // appended as its own PROSE paragraph, and appended after the contract's
      // FINAL TABLE ROW. Both were GREEN before the fix.
      label: 'GLUE CONTROL: the flat false claim appended as a prose paragraph after the contract\'s final table row',
      text: real + "\n| synthetic | row |\nA sibling's run-date document is ruled on and vetoes a run that has its own"
        + ' date document.\n',
    },
  ];

  // F-21-6 (fix round 5): EVERY ROW MUST BE A DISTINCT MUTATION, SEMANTICALLY.
  // A byte comparison is not enough: two rows are the same mutation when they
  // differ only in whitespace and cell-pipe spelling, and this normalization
  // removes exactly those differences, so a duplicated spelling fails here.
  // A row that does not change the mutation a reader would write proves nothing
  // the first row did not already prove.
  //
  // F-22-5 (fix round 6): this key normalizes WHITESPACE and CELL-PIPE SPACING -
  // nothing else. MEASURED on the shipped rows, the near pair S1/S2 stays
  // distinct under it: the first differing character between their normalized
  // forms is the sentence-final PERIOD ("...points. |" vs "...points |"), so the
  // table holds 15 distinct mutations and the assertion passes without one of
  // S1/S2 being deleted. Counting that pair as one would need the normalization
  // extended to sentence-final punctuation AND a comment saying so; that is not
  // done here, because the two rows are deliberately kept as two spellings of
  // the cell-splitting family.
  const semanticKey = (text) => text.replace(/[ \t]+/g, " ").replace(/\s*\|\s*/g, " | ").replace(/ ?\n ?/g, "\n").trim();
  for (let i = 0; i < mutations.length; i++) {
    for (let j = i + 1; j < mutations.length; j++) {
      assert.notEqual(semanticKey(mutations[i].text), semanticKey(mutations[j].text),
        'fixture premise: the D-4 mutation rows must be DISTINCT mutations: "' + mutations[i].label
        + '" and "' + mutations[j].label + '" are the SAME mutation once whitespace and cell pipes'
        + ' are normalized, so one of them is not a case.');
    }
  }

  // The real contract is the first control: every assertion must accept it, or
  // the pin is red on the shipped document.
  const realOutcome = outcome(real);
  assert.deepEqual(realOutcome, { red: false, by: 'GREEN' },
    'the shipped contract must satisfy every assertion of the D-4 documentation pin; a RED here is the pin failing its'
    + ' own subject rather than a mutation being caught. Reported: ' + JSON.stringify(realOutcome));

  // A legitimate rewording that KEEPS the rule: a file link is still followed
  // wherever it points, and a directory link is still entered only while its
  // target stays inside the run's own directories. Different words, same rule.
  const reworded = real.split(DISTINCTION).join('A file link is followed wherever it points: one target has one'
    + ' answer however it is named, so a refused briefing cannot be escaped by naming it through a link. ');
  const control = reworded.split(CONTAINED_CLAUSE).join('A directory link, by contrast, is entered only while the'
    + ' real path it resolves to lies within one of the run\'s own directories, and a link whose target is outside'
    + ' them is never walked.');
  assert.notEqual(control, real, 'fixture premise: the rewording control must actually change the text');

  const rows = mutations.map((m) => {
    assert.notEqual(m.text, real, 'fixture premise: the mutation "' + m.label + '" must change the real contract,'
      + ' or its verdict would be about nothing');
    return { subject: m.label, ...outcome(m.text) };
  });
  const controlOutcome = outcome(control);

  // Printed so the round's report can quote the table without re-deriving it.
  const table = [['the shipped contract (control)', realOutcome], ...rows.map((r) => [r.subject, r]),
    ['the legitimate rewording (control)', controlOutcome]];
  console.log('D-4 mutation table:\n' + table.map(([subject, o]) => '  '
    + (o.red ? 'RED  ' : 'GREEN') + ' by ' + o.by.padEnd(26) + ' | ' + subject).join('\n'));

  for (const row of rows) {
    assert.ok(row.red, 'the D-4 documentation pin must be RED on the mutation "' + row.subject + '": a pin that stays'
      + ' GREEN while the contract contradicts the rule it pins is the finding sweep 18 recorded (F-3). It came back'
      + ' GREEN, so the mutation survives every assertion in assertDirectoryLinkProse().');
  }
  assert.deepEqual(controlOutcome, { red: false, by: 'GREEN' },
    'the legitimate rewording control must stay GREEN: a rewording that keeps the rule - a file link followed'
    + ' wherever it points, a directory link entered only while its target stays inside the run\'s own directories -'
    + ' must pass, or the pin is an exact-wording match rather than a rule. Reported: ' + JSON.stringify(controlOutcome));
});
