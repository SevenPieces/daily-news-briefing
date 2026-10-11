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
import { SKILL_ROOT, runScript } from './helpers.mjs';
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
// A mutation table that is true only of its own rows is not evidence about the
// pin. The rows below are the shapes sweep 19 MEASURED green on the previous
// revision, each reproduced against the real contract text, and the two controls
// (the shipped contract, and a rewording that keeps the rule) are what keep the
// pin from being satisfied by an exact-wording match.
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
  const withStructuralBoundaries = contract
    .replace(/[ \t]+(?=\|[^|])/g, '\n')
    .replace(/(^|\n)[ \t]*(?=\|[^|])/g, '$1');
  const blocks = () => {
    const out = [];
    for (const paragraph of withStructuralBoundaries.split(/\n\s*\n/)) {
      let prose = [];
      for (const line of paragraph.split('\n')) {
        if (/^\s*[|>]/.test(line) || /^\s*```/.test(line)) {
          if (prose.length) { out.push(prose.join(' ')); prose = []; }
          out.push(line);
        } else prose.push(line);
      }
      if (prose.length) out.push(prose.join(' '));
    }
    return out;
  };
  const sentences = blocks()
    .flatMap((block) => block.split(/(?<=[.;])\s+(?=[A-Z*"`(])/))
    .map((s) => s.replace(/\s+/g, ' ').replace(/^\s*\|+\s*/, '').replace(/\s*\|+\s*$/, '').trim())
    .filter(Boolean);
  const paragraphs = blocks().map((b) => b.replace(/\s+/g, ' ').trim()).filter(Boolean);

  // A mention of a DIRECTORY link. A bare "symbolic link" is not one: the
  // contract also uses that phrase for the regular-file probe on the run's own
  // name, and a file link is followed unconditionally by design.
  const DIRECTORY_LINK = /\bdirectory\s+link\b|\blinked\s+director(?:y|ies)\b|\blink(?:s)?\s+(?:to|into)\s+(?:a|an|the)\s+director|\blink\b[^.\n]{0,60}?\b(?:inside|within|into|to)\b[^.\n]{0,40}?\bdirector/i;
  // The bound: the link's resolved target has to stay inside one of the run's
  // own directories.
  const CONTAINED = /(?:inside|within)\b[^.\n]{0,80}?\b(?:one of\s+)?(?:the\s+|its\s+|the run's\s+|run's\s+)?own\s+director/i;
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
  const falseClaims = sentences.filter((s) => DIRECTORY_LINK.test(s)
    && FOLLOWS.test(s) && UNCONDITIONAL.test(s) && !CONTAINED.test(s));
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
    && FOLLOWS.test(s) && UNCONDITIONAL.test(s) && !CONTAINED.test(s)
    && !/\bno\s+(?:conditions|exceptions?|bounds?|limits?)\b/i.test(s));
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
  const scratchRoot = join(SKILL_ROOT, '.hardening', 'd4-pin-scratch', 'tests');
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

  const external = join(scratchRoot, 'd4-d3-ext-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8));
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

  // The five F-1 shapes, planted as sweep 19 planted them: a table row carries
  // the false claim, or a single word in front of it is the only thing between
  // the claim and the negated escape.
  const TABLE_ROW = '| A directory link is followed unconditionally, whichever way it points and with no'
    + ' conditions at all; the walk enters it every time. |\n';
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
      // M9, sweep 19: the difference from M2 in one word - the row is inserted
      // where both the containment sentence AND the file-link distinction
      // sentence survive, so the pin cannot be satisfied by the distinction
      // assertion alone. Expected GREEN (it is the true contract plus one false
      // row) and measured GREEN before the fix.
      label: 'M9 TABLE ROW: the containment and distinction sentences kept, plus a row claiming the link is followed unconditionally',
      text: real.split(CONTAINMENT).join(CONTAINMENT + TABLE_ROW),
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
      // The shape that proved the table glue itself: the same flat false claim
      // appended as its own PROSE paragraph, and appended after the contract's
      // FINAL TABLE ROW. Both were GREEN before the fix.
      label: 'GLUE CONTROL: the flat false claim appended as a prose paragraph after the contract\'s final table row',
      text: real + "\n| synthetic | row |\nA sibling's run-date document is ruled on and vetoes a run that has its own"
        + ' date document.\n',
    },
  ];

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
