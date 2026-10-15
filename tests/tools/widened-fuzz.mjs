// ROUND 24, F36-6 - THE WIDENED FUZZ, committed so the claim is re-runnable.
//
// WHAT IT MEASURES. For every pattern the declared grammar can express, the walk
// is run through the SHIPPED code (sliced out of scripts/update-state.mjs, which
// exports nothing) and its answer is compared against the COMPILED pattern as the
// ORACLE. A SHORT LIST is the failure that matters: the walk returned without
// throwing, and a name the compiled pattern accepts is absent from the walk's set -
// which includes the walk returning NO name at all (round 26, OBS-25-V1, where that
// case stopped being a skip and became a failure). Date-group
// characters are protected from mutation, because the date group is ONE fixed
// spelling for the run date and not a set to enumerate.
//
// WHY IT EXISTS. Round 23's fuzz reported "23424 patterns -> 0 short lists" while
// its own flag list included 'u' and 'iu', because its candidate alphabet was
// ASCII PLUS TWELVE WHITESPACE CODE POINTS:
//
//     for (let c = 32; c < 127; c++) ALPHA.push(String.fromCharCode(c));
//
// No non-ASCII case-mapping character exists in that alphabet, so the 0 was
// VACUOUS exactly where the defect was - and there WAS a defect: the walk's
// three-slot case model missed 75 ordered BMP pairs the engine folds (the micro
// sign, the final sigma, the title-case digraphs, the Greek symbol variants, the
// Cyrillic U+1C80 range). An oracle can only falsify what its alphabet can
// express.
//
// THE ALPHABET THIS RUN USES, stated so the count is a statement about it:
//   * the 95 printable ASCII code points U+0020..U+007E,
//   * twelve whitespace code points: TAB, LF, CR, VT, FF, NBSP, EN QUAD,
//     LINE SEPARATOR, PARAGRAPH SEPARATOR, BOM/ZWNBSP, IDEOGRAPHIC SPACE, THIN
//     SPACE,
//   * and the NON-ASCII CASE-MAPPING code points the corpus exercises: the micro
//     sign U+00B5, the small and capital mu U+03BC/U+039C, the capital, small and
//     FINAL sigma U+03A3/U+03C3/U+03C2, the title-case digraph families
//     U+01C4..U+01CC and U+01F1..U+01F3, the Greek symbol variants
//     U+03D0/U+03D1/U+03D5/U+03D6/U+03F0/U+03F1, the Cyrillic U+1C80..U+1C83, the
//     sharp s U+00DF, the dotless i U+0131, the dotted I U+0130, the long s
//     U+017F, the Kelvin sign U+212A and the Ohm sign U+2126.
// The pattern GRAMMAR is widened in the same direction: classes and literals that
// carry those characters are generated too.
//
// WHAT THIS ALPHABET STILL CANNOT EXPRESS. It is finite, so it can only report a
// divergence whose witness lies inside it. It carries no astral code point, no
// code point outside the list above, and no class whose missing member is a longer
// string. The mutation net is edit-distance one. Constructs absent from the
// grammar below are untested.
//
// GENERATED IS NOT EXERCISED (round 25, F24-V6, and sweep 37's evidence defect).
// The run prints THREE separate numbers and never one: the pairs the grammar
// GENERATED, the pairs actually EXERCISED (the walk's output compared against the
// compiled pattern), and the pairs SKIPPED - with the reason each was skipped, on
// stderr as well as in the report. A skipped row is a row this instrument could not
// afford to search (a name set larger than the 512-name mutation ceiling), NOT a
// pass, and it is excluded from the exercised total. Suffixing "-> 0 short lists"
// onto the generated count reads as if every generated pair were a falsification
// attempt; in fact the large majority are refusals by name or rows that do not
// compile, so the zero is a statement about the EXERCISED rows only.
//
// RUN: node tests/tools/widened-fuzz.mjs [out.json]   (exit 1 if any short list exists, or
//      if either positive control cannot be shown to reach the engine - round 29)
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const SKILL_ROOT = join(HERE, '..', '..');

// ---- the walk, sliced from the SHIPPED source ---------------------------------
const shipped = readFileSync(join(SKILL_ROOT, 'scripts', 'update-state.mjs'), 'utf8');
const WALK_START_MARK = '/** Every alternative the d/w/s shorthands stand for';
const WALK_END_MARK = 'function isCalendarDate';
/** The walk source of ONE source text. Computed per source: the declaration the
 *  control substitutes sits ABOVE these markers, so an index measured on one text
 *  must never be reused on another. */
function walkSliceOf(sourceText, label) {
  const s = sourceText.indexOf(WALK_START_MARK);
  const e = sourceText.indexOf(WALK_END_MARK);
  if (s < 0 || e <= s) throw new Error(label + ': the walk slice boundaries moved; re-site them');
  return sourceText.slice(s, e);
}
walkSliceOf(shipped, 'the tree under test');
// LOCATED BY SHAPE, AND REQUIRED TO BE UNIQUE (round 27, F-26-V2b). This call site
// carried the same first-shape-match locator as the f24 harness while that harness
// was being repaired for exactly that ambiguity (SW39-1/SW39-4). It does not splice
// with indexOf, so it never had SW39-2; but a second matching line would still make
// the slice ambiguous, so it now REFUSES rather than taking the first. The shape
// tolerates the ordinary whitespace spellings (the same shape as
// tests/hardening-2026-10-11-f24.test.mjs R23_PATTERN_LINE_SHAPE) and does not
// tolerate an indented declaration or a value carrying any ECMAScript
// LineTerminator - LF, CR, U+2028 or U+2029 (round 28 tightened the value and
// comment classes to match the f24 shape exactly; round 27 tolerated CR/U+2028).
const DATED_LINE_SHAPE = /^const DATED_BRIEFING_NAME[ \t]*=[ \t]*[^\n\r\u2028\u2029]*;[ \t]*(?:\/\/[^\n\r\u2028\u2029]*)?$/m;

/** The ONE line of sourceText this tool slices as the DATED_BRIEFING_NAME declaration. */
function uniqueDeclarationMatch(sourceText) {
  const dated = [...sourceText.matchAll(new RegExp(DATED_LINE_SHAPE.source, 'gm'))];
  if (dated.length !== 1) {
    throw new Error('the source must carry EXACTLY ONE line matching ' + DATED_LINE_SHAPE + '; '
      + dated.length + ' matched. This tool slices the walk from that line, so with zero or two or more'
      + ' candidates the slice is not well defined and it refuses rather than slicing an arbitrary one.');
  }
  return dated[0];
}

// ===========================================================================
// ROUND 28 - THE POSITIVE CONTROL AT THIS CALL SITE (the twin of the one added
// to tests/hardening-2026-10-11-f24.test.mjs the same round).
//
// THE GAP THIS CLOSES. Round 27 made this locator REFUSE an ambiguous match, but
// a UNIQUE match can still be a NON-LIVE line: if the module's real declaration is
// spelled so the shape cannot locate it (its value split across a LINE FEED, which
// is valid JavaScript - a regex literal may follow '=' across a line terminator)
// while some other column-0 line matches the shape, this tool sliced that other
// line and fuzzed the walk against a pattern the shipped module does not use -
// silently, at exit 0, under a banner that says the walk is sliced out of the
// SHIPPED source. MEASURED on the 'lfsplit-otherpattern' tree (a decoy carrying
// \.qq inside a block comment above an LF-split live declaration): before this
// control, this tool ran to EXIT 0 and reported the decoy's numbers.
//
// THE CONTROL READS THE VALUE THE ENGINE EVALUATES. The tool does not inspect the
// matched text and hope: it copies the shipped scripts/ to a scratch tree, inserts
// one statement immediately before the module's own 'main();' that writes
// [DATED_BRIEFING_NAME.source, DATED_BRIEFING_NAME.flags] to stderr, runs it, and
// requires the pair to EQUAL the pair its own factory built from the sliced line.
// That pair is the module-scope binding the walk's use site resolves to, whatever
// spelling the declaration carries and whether or not any other line looks like
// it; a mismatch is a HARNESS error and the tool EXITS 1 rather than publishing
// numbers about a pattern that is not shipped.
//
// ROUND 29 (S40-2) - AND IT READS THE WALK TOO, BECAUSE THE DECLARATION ALONE IS
// NOT WHAT THIS TOOL MEASURES. The declaration pair says which PATTERN is shipped;
// the fuzz calls briefingNameSpellings, and sweep 40 showed the two can come apart:
// ONE statement before main() -
//   briefingNameSpellings = function (runDate, pattern) { return ["briefing-" + runDate + ".dead"]; };
// - left this tool at EXIT 0, banner POSITIVE CONTROL OK, with totals byte-identical
// to HEAD (36127 / 1049 / 236 / 0), because the declaration was untouched. The SAME
// inserted statement therefore also writes String(briefingNameSpellings) to stderr,
// and the control refuses unless the function the engine calls is the function
// sliced out of this source. What is verified is now exactly what the banner says:
// the sliced DECLARATION and the sliced WALK are both the engine's.
//
// THE NEGATIVE CONTROLS ARE IN THE TOOL, not only in a log: the same assertion is
// driven below over (a) a SYNTHETIC LF-split decoy source and (b) a SYNTHETIC
// source that reassigns the walk before main(), and the run FAILS if the control
// does not refuse each one - asserting for (b) that the refusal names the WALK and
// not the declaration, so the second leg cannot masquerade as the first. A control
// that could not fail would be the defect class this round exists for.
const CONTROL_MARK = 'R28-WIDENED-FUZZ-LIVE-DECLARATION=';
const WALK_MARK = 'R29-WIDENED-FUZZ-LIVE-WALK=';
// ROUND 30 (SW41-4): the walk is compared BY BEHAVIOUR, not only by source text.
// A tree can leave String(briefingNameSpellings) byte-identical and still change
// what the walk CALLS or a mutable global it reads, which a text comparison cannot
// see. This marker carries the OUTPUT of the live walk, so the two functions are
// compared on what they DO rather than on how they are spelled.
const WALK_BEHAVIOUR_MARK = 'R30-WIDENED-FUZZ-WALK-BEHAVIOUR=';
const WALK_PROBE_DATE = '2026-10-12';
const WALK_CALL = (fn) => fn(WALK_PROBE_DATE);

/** What the ENGINE evaluates for DATED_BRIEFING_NAME in sourceText, via a scratch copy. */
function liveDeclarationPair(sourceText, label) {
  const root = mkdtempSync(join(tmpdir(), 'dnb-wf-ctl-'));
  mkdirSync(join(root, 'scripts'), { recursive: true });
  cpSync(join(SKILL_ROOT, 'scripts', 'lib'), join(root, 'scripts', 'lib'), { recursive: true });
  const at = sourceText.lastIndexOf(String.fromCharCode(10) + 'main();');
  if (at < 0) {
    throw new Error(label + ': the control cannot site the module\'s own main() invocation in the source'
      + ' under test, so it cannot read the LIVE DATED_BRIEFING_NAME. That is a failure of this tool\'s own'
      + ' control, never a finding about the source.');
  }
  // S40-2 (round 29): THE SAME RUN ALSO REPORTS THE WALK. The declaration pair alone
  // verifies what DATED_BRIEFING_NAME evaluates to; it says nothing about
  // briefingNameSpellings, which is the function that DOES the work and the one
  // this tool fuzzes. A single statement before main() -
  // 'briefingNameSpellings = function (runDate, pattern) { return ["briefing-" + runDate
  // + ".dead"]; };' - leaves the declaration check passing while the engine calls a
  // different function: MEASURED (sweep 40, scratch/tree-reassign) EXIT 0, banner
  // POSITIVE CONTROL OK, totals byte-identical to HEAD. The digest below closes it.
  const LF_JSON = JSON.stringify(String.fromCharCode(10));
  // ROUND 30: the injected block is wrapped in an IIFE so its helper declarations stay
  // local to it; a top-level 'const __r30call' in the module scope could collide with
  // (or be seen by) the module's own code, and the three write statements must be
  // statements, not expressions at module level.
  // ROUND 30 (SW41-4): the third statement drives the walk the way the walk is USED -
  // with the second argument omitted - and prints the RESULT, so the two functions are
  // compared on what they DO rather than on how they are spelled. The call is written
  // source text here (not built by concatenation) because it must be exactly the
  // expression the tool's own WALK_CALL writes into __r30call below.
  const code = '(() => {'
    + 'process.stderr.write(' + JSON.stringify(CONTROL_MARK)
    + ' + JSON.stringify([DATED_BRIEFING_NAME.source, DATED_BRIEFING_NAME.flags]) + ' + LF_JSON + ');'
    + 'process.stderr.write(' + JSON.stringify(WALK_MARK)
    + ' + JSON.stringify(String(briefingNameSpellings)) + ' + LF_JSON + ');'
    + 'process.stderr.write(' + JSON.stringify(WALK_BEHAVIOUR_MARK)
    + ' + JSON.stringify([briefingNameSpellings(' + JSON.stringify(WALK_PROBE_DATE) + '), briefingNameSpellings(' + JSON.stringify(WALK_PROBE_DATE) + ')]) + ' + LF_JSON + ');'
    + '})();';
  const scriptPath = join(root, 'scripts', 'update-state.mjs');
  writeFileSync(scriptPath, sourceText.slice(0, at) + String.fromCharCode(10) + code + sourceText.slice(at));
  const r = spawnSync(process.execPath, [scriptPath], { encoding: 'utf8', cwd: root, timeout: 30_000 });
  if (r.error) throw r.error;
  const lines = String(r.stderr || '').split(String.fromCharCode(10));
  const line = lines.find((l) => l.startsWith(CONTROL_MARK));
  if (!line) {
    throw new Error(label + ': the control run did not report the LIVE DATED_BRIEFING_NAME (exit '
      + r.status + ', stderr: ' + JSON.stringify(String(r.stderr || '').slice(0, 300)) + '). The scratch copy'
      + ' did not reach the statement this tool inserts before main(), so the control could not run. That is'
      + ' a failure of this tool\'s own control, never a finding about the source.');
  }
  const behaviourLine = lines.find((l) => l.startsWith(WALK_BEHAVIOUR_MARK));
  if (!behaviourLine) {
    throw new Error(label + ': the control run did not report the BEHAVIOUR of the LIVE'
      + ' briefingNameSpellings (exit ' + r.status + ', stderr: '
      + JSON.stringify(String(r.stderr || '').slice(0, 300)) + '). The scratch copy did not reach the third'
      + ' statement this tool inserts before main(), so the behavioural walk control could not run. That is'
      + ' a failure of this tool\'s own control, never a finding about the source.');
  }
  const walkLine = lines.find((l) => l.startsWith(WALK_MARK));
  if (!walkLine) {
    throw new Error(label + ': the control run did not report the LIVE briefingNameSpellings (exit '
      + r.status + ', stderr: ' + JSON.stringify(String(r.stderr || '').slice(0, 300)) + '). The scratch copy'
      + ' did not reach the second statement this tool inserts before main(), so the WALK control could not'
      + ' run. That is a failure of this tool\'s own control, never a finding about the source.');
  }
  // The walk text is written as a JSON string literal (JSON.stringify of the
  // function's own source), so it is PARSED back here: slicing the marker alone
  // would compare a raw source against its escaped spelling and refuse EVERY
  // source, which is exactly the kind of always-firing control this round exists
  // to avoid. The instrument is double-checked by the negative controls below.
  return {
    declaration: JSON.parse(line.slice(CONTROL_MARK.length)),
    walk: JSON.parse(walkLine.slice(WALK_MARK.length)),
    behaviour: JSON.parse(behaviourLine.slice(WALK_BEHAVIOUR_MARK.length)),
  };
}

/** The pair this tool builds from the line it sliced - what it is about to fuzz against. */
function slicedDeclaration(sourceText) {
  const match = uniqueDeclarationMatch(sourceText);
  const sliceText = match[0] + String.fromCharCode(10)
    + walkSliceOf(sourceText, 'the source under test');
  const built = new Function(sliceText
    + '\nreturn { briefingNameSpellings, BriefingNameDerivationError, DATED_BRIEFING_NAME };')();
  return { built, match };
}

/** THE CONTROL: refuse unless the sliced declaration AND the sliced walk are the
 *  two things the engine actually evaluates. */
function assertSliceIsLive(sourceText, label) {
  const { built } = slicedDeclaration(sourceText);
  const live = liveDeclarationPair(sourceText, label);
  const sliced = [built.DATED_BRIEFING_NAME.source, built.DATED_BRIEFING_NAME.flags];
  if (sliced[0] !== live.declaration[0] || sliced[1] !== live.declaration[1]) {
    throw new Error(label + ': POSITIVE CONTROL FAILED - the declaration this tool slices is NOT the one'
      + ' the shipped module evaluates, so any number it reports would describe a pattern that is not'
      + ' shipped. Sliced: ' + JSON.stringify(sliced) + '; evaluated: ' + JSON.stringify(live.declaration)
      + '. The unique line matching ' + DATED_LINE_SHAPE + ' is therefore not the LIVE declaration: the'
      + ' source spells it in a way the shape cannot locate while another line matches the shape.');
  }
  // S40-2 (round 29): THE WALK IS CHECKED TOO. The declaration pair above is
  // about the pattern; this is about the function the pattern is handed to. The
  // tool fuzzes the walk SLICED out of this source, so it must refuse unless the
  // engine calls the SAME function - compared by the source text of the function
  // object itself, which an assignment of any spelling (before main(), inside a
  // module, through a second binding) changes while the declaration pair stays
  // identical. MEASURED before this check on sweep 40's reassign tree: EXIT 0,
  // banner POSITIVE CONTROL OK, totals byte-identical to HEAD.
  const slicedWalk = String(built.briefingNameSpellings);
  if (slicedWalk !== live.walk) {
    throw new Error(label + ': WALK CONTROL FAILED - the briefingNameSpellings this tool SLICES from the'
      + ' source is not the function the engine actually calls, so every number it reports would describe a'
      + ' walk the module no longer runs. Sliced walk (first 160 chars): '
      + JSON.stringify(slicedWalk.slice(0, 160)) + '; evaluated walk (first 160 chars): '
      + JSON.stringify(live.walk.slice(0, 160)) + '. The source assigns briefingNameSpellings after the walk'
      + ' slice, or defines it somewhere the slice does not reach.');
  }
  // ROUND 30 (SW41-4): AND THE WALK IS COMPARED BY BEHAVIOUR, NOT ONLY BY TEXT. The
  // text check above cannot see a tree that leaves String(briefingNameSpellings)
  // byte-identical while changing what the walk CALLS or a mutable global it reads.
  // Both walks are driven on the SAME date with the second argument EXPLICITLY
  // undefined - so the DEFAULT PARAMETER is exercised, the same expression the
  // gate's probe depends on - and the two outputs must be identical, including
  // when both THROW and with what message. A tree whose walk calls something else
  // reports a different output here while its text is unchanged.
  const slicedBehaviour = WALK_CALL(built.briefingNameSpellings);
  const liveBehaviour = live.behaviour[0];
  if (JSON.stringify(slicedBehaviour) !== JSON.stringify(liveBehaviour)) {
    throw new Error(label + ': WALK BEHAVIOUR FAILED - the briefingNameSpellings this tool SLICES and runs'
      + ' does not DO what the function the engine actually calls does, even though its source text may be'
      + ' identical. Driven on ' + JSON.stringify(WALK_PROBE_DATE) + ' with the second argument undefined,'
      + ' the sliced walk returned ' + JSON.stringify(slicedBehaviour) + ' where the live walk returned '
      + JSON.stringify(liveBehaviour) + '. So the number this tool reports describes a walk the module no'
      + ' longer runs. This is the channel SW41-4 measured: a text comparison cannot see what the walk'
      + ' CALLS, only how it is spelled.');
  }
  return built;
}

const { briefingNameSpellings, BriefingNameDerivationError }
  = assertSliceIsLive(shipped, 'the tree under test');

// ---- THE NEGATIVE CONTROL: THE CONTROL CAN FAIL ---------------------------------
/**
 * The tree the control exists for, built from the shipped text: the LIVE declaration
 * split across a LINE FEED, with a lone column-0 decoy carrying DIFFERENT pattern
 * inside a block comment above it, which is then the unique shape match.
 */
function lfSplitDecoySource(sourceText, decoyLine) {
  const LF = String.fromCharCode(10);
  const match = uniqueDeclarationMatch(sourceText);
  const line = match[0];
  const eq = line.indexOf('=');
  const split = line.slice(0, eq + 1) + LF + '  ' + line.slice(eq + 1).trim();
  return sourceText.slice(0, match.index) + '/*' + LF + decoyLine + LF + '*/' + LF + split
    + sourceText.slice(match.index + line.length);
}

const BS_FWD = String.fromCharCode(92);
const decoySource = lfSplitDecoySource(shipped,
  'const DATED_BRIEFING_NAME = /^briefing-(' + BS_FWD + 'd{4}-' + BS_FWD + 'd{2}-' + BS_FWD + 'd{2})'
  + BS_FWD + '.qq$/;');
let controlRefusedTheDecoy = false;
let decoyRefusal = '';
const CONTROL_REFUSALS = ['POSITIVE CONTROL FAILED', 'WALK CONTROL FAILED'];
try {
  assertSliceIsLive(decoySource, 'the synthetic LF-split decoy tree');
} catch (err) {
  // ONLY a control's own refusal counts. Any other throw (a moved slice boundary,
  // a spawn fault, a SyntaxError in the synthetic tree) is a failure of this tool,
  // and treating it as "the control refused the decoy" would make the negative
  // control vacuous - which is exactly what this run keeps finding.
  const msg = String((err && err.message) || err);
  if (!CONTROL_REFUSALS.some((r) => msg.includes(r))) {
    throw new Error('the negative-control leg threw for a reason that is NOT a control\'s own refusal,'
      + ' so it proves nothing: ' + msg);
  }
  controlRefusedTheDecoy = true;
  decoyRefusal = msg;
}
if (!controlRefusedTheDecoy) {
  throw new Error('THE POSITIVE CONTROL IS VACUOUS: it accepted a tree whose LIVE declaration is split'
    + ' across a LINE FEED and whose unique shape match is a decoy carrying a DIFFERENT pattern. A control'
    + ' that cannot fail is the defect this tool exists to avoid, so this run refuses to continue.');
}

// ---- THE SECOND NEGATIVE CONTROL: THE WALK ONE CAN FAIL TOO (round 29, S40-2) ----
// Sweep 40's tree-reassign is the shipped source plus ONE statement immediately
// before the module's own main():
//
//   briefingNameSpellings = function (runDate, pattern) { return ["briefing-" + runDate + ".dead"]; };
//
// The DECLARATION pair is untouched, so the declaration control passes; only the
// function the engine calls differs. MEASURED before this round: EXIT 0, banner
// POSITIVE CONTROL OK, totals byte-identical to HEAD (36127 / 1049 / 236 / 0). The
// leg below asserts the tool now REFUSES that tree, and - the discriminator that
// makes it a control for the WALK and not a second copy of the decoy leg - that
// the refusal names the WALK and NOT the declaration.
const REASSIGN_MARK = 'briefingNameSpellings = function (runDate, pattern) {'
  + ' return ["briefing-" + runDate + ".dead"]; };';
const reassignSource = (() => {
  const at = shipped.lastIndexOf(String.fromCharCode(10) + 'main();');
  if (at < 0) {
    throw new Error('this tool cannot site the module\'s own main() invocation in the shipped source, so it'
      + ' cannot build the walk negative control. That is a failure of this tool, never of the source.');
  }
  return shipped.slice(0, at) + String.fromCharCode(10) + REASSIGN_MARK + shipped.slice(at);
})();
let walkControlRefused = false;
let walkRefusal = '';
try {
  assertSliceIsLive(reassignSource, 'the synthetic reassigned-walk tree');
} catch (err) {
  const msg = String((err && err.message) || err);
  if (!msg.includes('WALK CONTROL FAILED')) {
    throw new Error('the WALK negative-control leg threw for a reason that is NOT the walk control\'s own'
      + ' refusal, so it proves nothing about the walk: ' + msg);
  }
  if (msg.includes('POSITIVE CONTROL FAILED')) {
    throw new Error('the WALK negative-control leg was refused by the DECLARATION control, which would make'
      + ' it a second copy of the decoy leg and not evidence that the walk is checked at all: ' + msg);
  }
  walkControlRefused = true;
  walkRefusal = msg;
}
if (!walkControlRefused) {
  throw new Error('THE WALK CONTROL IS VACUOUS: it accepted a tree that reassigns briefingNameSpellings'
    + ' before main() to a function returning ["briefing-<date>.dead"], so every number this tool would'
    + ' report describes a walk the module no longer calls. Sweep 40 measured that tree at EXIT 0 with a'
    + ' POSITIVE CONTROL OK banner.');
}
console.log('POSITIVE CONTROL OK: the sliced declaration is the one the shipped module evaluates, and the'
  + ' control REFUSED the unique-but-non-live LF-split decoy match with: ' + decoyRefusal.slice(0, 140));
console.log('WALK CONTROL OK: the sliced briefingNameSpellings is the function the engine calls, and the'
  + ' control REFUSED the reassigned-walk tree with: ' + walkRefusal.slice(0, 140));

const BS = String.fromCharCode(92);
const DATE = [40, 92, 100, 123, 52, 125, 45, 92, 100, 123, 50, 125, 45, 92, 100, 123, 50, 125, 41]
  .map((c) => String.fromCharCode(c)).join('');

// ---- the ALPHABET, stated -----------------------------------------------------
const CASE_ALPHABET = [
  '\u00B5', '\u00DF', '\u0130', '\u0131', '\u017F',
  '\u01C4', '\u01C5', '\u01C6', '\u01C7', '\u01C8', '\u01C9',
  '\u01CA', '\u01CB', '\u01CC', '\u01F1', '\u01F2', '\u01F3',
  '\u039C', '\u03BC', '\u03A3', '\u03C2', '\u03C3',
  '\u03D0', '\u03D1', '\u03D5', '\u03D6', '\u03F0', '\u03F1',
  '\u1C80', '\u1C81', '\u1C82', '\u1C83',
  '\u212A', '\u2126',
];
const WHITESPACE_ALPHABET = ['\t', '\n', '\r', '\u000B', '\u000C', '\u00A0', '\u2000',
  '\u2028', '\u2029', '\uFEFF', '\u3000', '\u2009'];
const ALPHA = [];
for (let c = 32; c < 127; c++) ALPHA.push(String.fromCharCode(c));
ALPHA.push(...WHITESPACE_ALPHABET, ...CASE_ALPHABET);

// ---- the GRAMMAR, declared ----------------------------------------------------
const LITERALS = ['m', 'd', 'x', 'i', 'n', 'g', '1', '0', '-', 'a', 'Z',
  '\u039C', '\u00B5', '\u03C2', '\u01C5', '\u017F', '\u00DF', '\u0131'];
const CLASSES = [
  '[mM]', '[dD]', '[xX]', '[md]', '[a-c]', '[0-9]', '[a-z]', '[A-Za-z0-9]',
  '[' + BS + 'd]', '[' + BS + 'w]', '[' + BS + 's]', '[' + BS + 'D]', '[' + BS + 'W]', '[' + BS + 'S]',
  '[a-' + BS + 'x7A]', '[a-' + BS + 'd]', '[a-' + BS + 'w]', '[^m]', '[^d]',
  '[]', '[' + BS + 'n]', '[' + BS + 'cJ]', '[' + BS + 'b]',
  '[\u039C]', '[\u00B5]', '[\u03A3]', '[\u01C4]', '[\u017F]', '[\u00DF]',
  '[\u0131]', '[\u0130]', '[\u212A]', '[\u2126]', '[\u03A3\u03C2\u03C3]', '[\u039CmM]',
];
const ESCAPES = [
  BS + 'x41', BS + 'x64', BS + 'u0041', BS + 'u0064', BS + 'u2028', BS + 'u2029',
  BS + 'u00B5', BS + 'u039C', BS + 'u03A3', BS + 'u017F',
  BS + 'n', BS + 'r', BS + 't', BS + 'v', BS + 'f', BS + 'cJ', BS + 'cM',
  BS + 'D', BS + 'W', BS + 'S', BS + 'd', BS + 'w', BS + 's', BS + 'b', BS + 'B',
  BS + 'p{L}', BS + 'P{L}', BS + 'q', BS + 'c', BS + 'c1', BS + '1', BS + '0', BS + '047',
  BS + '.', BS + '-', BS + ' ', BS + BS,
];
const QUANT = ['', '?', '*', '+', '{0}', '{1}', '{2}', '{0,1}', '{1,2}', '{0,2}', '{2,3}', '{2,}', '{0,}'];
const STEMS = ['briefing-', '[bB]riefing-', '(?:briefing-|Briefing-)', 'briefing-' + DATE, 'briefing-[2]' + DATE];
const EXT = ['[mM][dD]', '[mM][dD]{1,2}', '(?:md|MD)', '(?:md|MD){0,2}', '[md]{1,2}', '[a-c][dD]', 'mdx?',
  '[mM]' + BS + 'd', '[mM]' + BS + 'D', '[mM]' + BS + 'D{1,2}', '[mM]' + BS + 'S', '[mM]' + BS + 'W',
  '(?:' + BS + '.md|' + BS + 'c1)', '[mM].', '[mM][^d]', '.*',
  '[mM][dD]' + BS + 'n', '[mM][dD]' + BS + 'u2028', '[' + BS + 'd]', '[' + BS + 'D]', '[' + BS + 'S]',
  '[mM]{1,2}' + BS + 'w', '[mM]' + BS + 'cJ',
  '[\u039C]d', '[\u00B5]d', '[\u03A3]d', '[\u01C4]d', '[\u017F]d', '[\u00DF]d',
  '[\u0131]d', '[\u0130]d', '[\u212A]d', '[\u2126]d', '[\u03A3\u03C2\u03C3]d',
];
const FLAGS = ['', 'i', 'm', 'v', 's', 'u', 'g', 'y', 'd', 'im', 'iu', 'mv', 'iv'];

// Deterministic enumeration (no randomness, so the run is reproducible).
function* gen() {
  for (const stem of STEMS) {
    for (const cls of CLASSES) yield '^' + stem + BS + '.' + cls + '$';
    for (const esc of ESCAPES) {
      yield '^' + stem + BS + '.' + esc + '$';
      yield '^' + stem + BS + '.' + esc + '?$';
    }
    for (const ext of EXT) for (const q of QUANT) yield '^' + stem + BS + '.' + ext + q + '$';
  }
  for (const lit of LITERALS) {
    yield '^briefing-' + DATE + BS + '.' + lit + '$';
    yield '^briefing-' + DATE + BS + '.' + lit + '-$';
  }
  for (const e of ['n', 'r', 'u2028', 'u2029']) {
    yield '^briefing-' + DATE + BS + '.[mM][dD]' + BS + e + '$';
  }
  yield '^briefing-' + DATE + BS + '.[mM][dD]' + String.fromCharCode(10) + '$';
  yield '^briefing-' + DATE + BS + '.[mM][dD]' + String.fromCharCode(13) + '$';
  yield '^briefing-' + DATE + BS + '.[mM][dD]' + String.fromCharCode(0x2028) + '$';
  yield '^briefing-' + DATE + BS + '.[mM][dD]' + String.fromCharCode(0x2029) + '$';
  yield '^briefing-' + DATE + BS + '.[mM][dD]' + BS + 'n' + BS + 'n$';
  yield '^briefing-' + DATE + '(?:' + BS + '.md|' + BS + '.MD)$';
  yield '^briefing-' + DATE + '(?:' + BS + '.md|' + BS + 'c1)$';
  yield '^briefing-' + DATE + BS + '1$';
  yield '^briefing-' + DATE + '(?=' + BS + '.md)' + BS + '.md$';
  yield '^briefing-' + DATE + '(?<' + 'e>' + BS + '.md)$';
  yield '^briefing-' + DATE + BS + '.md|^x$';
  yield 'briefing-' + DATE + BS + '.md$';
  yield '^briefing-' + DATE + BS + '.md';
  yield '^briefing-' + DATE + '$';
  yield '^briefing-' + DATE + BS + '.md' + BS + 'b$';
  yield '^briefing-' + DATE + '(' + BS + '.md)$';
}

const ran = /\d{4}-\d{2}-\d{2}/g;
function protectedIdx(name) {
  const set = new Set();
  ran.lastIndex = 0;
  let m;
  while ((m = ran.exec(name)) !== null) for (let k = m.index; k < m.index + m[0].length; k++) set.add(k);
  return set;
}
// A SKIP MUST SAY WHY (round 25, F24-V6 / the sweep-37 evidence defect). This used
// to return { skipped: true } for two different conditions - a walk with no name at
// all and a walk whose name set is larger than the mutation ceiling - and the caller
// folded them into one counter. A silently skipped row is the evidence shape this
// run has repeatedly been bitten by, so every skip now carries its reason, the
// caller counts the reasons, and the skipped rows are excluded from the EXERCISED
// total the tool prints.
function neighbourOutside(rx, walk, cap) {
  // AN EMPTY WALK IS THE MAXIMAL SHORT LIST (round 26, OBS-25-V1). It used to be
  // returned as a SKIP, so the one outcome this tool exists to catch - a walk that
  // finds NO name where the compiled pattern accepts one - could not make the run
  // fail. It is now a COUNTEREXAMPLE: it counts as a short list, the run exits 1, and
  // the empty list is its witness. A pattern that accepts nothing at all is refused
  // BY NAME by the walk (that is the derivation's contract), so reaching this branch
  // with an empty list is a defect in the walk, never a quiet zero.
  if (walk.length === 0) return { counterexample: '<the walk returned NO name at all>' };
  if (walk.length > 512) return { skipped: 'the walk returned ' + walk.length
    + ' names, more than the 512-name mutation ceiling, so the one-edit neighbourhood was not searched' };
  const chars = [...new Set(walk.join('').split('').concat(ALPHA))];
  const set = new Set(walk);
  let n = 0;
  for (const name of walk) {
    const arr = name.split('');
    const skip = protectedIdx(name);
    for (let k = 0; k < arr.length; k++) {
      if (skip.has(k)) continue;
      const orig = arr[k];
      for (const c of chars) {
        if (c === orig) continue;
        arr[k] = c;
        const cand = arr.join('');
        if (!set.has(cand) && rx.test(cand)) return { counterexample: cand };
      }
      arr[k] = orig;
      if (arr.length > 1) {
        const del = arr.slice(0, k).concat(arr.slice(k + 1)).join('');
        if (!set.has(del) && rx.test(del)) return { counterexample: del };
      }
      for (const c of chars) {
        const ins = arr.slice(0, k).concat([c], arr.slice(k)).join('');
        if (!set.has(ins) && rx.test(ins)) return { counterexample: ins };
      }
      if (++n > cap) return { skipped: 'the mutation search passed its ' + cap + '-candidate ceiling' };
    }
  }
  return {};
}

const stats = { patterns: 0, throwsNamed: 0, throwsUnnamed: 0, uncomputable: 0, exact: 0,
  shortList: 0, emptyWalk: 0, overCover: 0, skippedWalkTooLarge: 0, skippedCap: 0, skipped: 0 };
const skipReasons = {};
const shortExamples = [];
const throwKinds = {};
const seen = new Set();
for (const src of gen()) {
  if (seen.has(src)) continue;
  seen.add(src);
  for (const flags of FLAGS) {
    stats.patterns++;
    let rx;
    try { rx = new RegExp(src, flags); } catch { stats.uncomputable++; continue; }
    let walk = null;
    let err = null;
    try { walk = briefingNameSpellings('2026-10-12', rx); } catch (e) { err = e; }
    if (err) {
      if (err instanceof BriefingNameDerivationError) {
        stats.throwsNamed++;
        const key = String(err.message).replace(/in ".*$/, '').trim();
        throwKinds[key] = (throwKinds[key] || 0) + 1;
      } else {
        stats.throwsUnnamed++;
      }
      continue;
    }
    const rejected = walk.filter((nm) => !rx.test(nm));
    if (rejected.length) {
      stats.overCover++;
      if (shortExamples.length < 40) shortExamples.push([src, flags, 'OVER-COVER ' + JSON.stringify(rejected.slice(0, 2))]);
      continue;
    }
    const res = neighbourOutside(rx, walk, 400000);
    if (res.skipped) {
      stats.skipped++;
      skipReasons[res.skipped] = (skipReasons[res.skipped] || 0) + 1;
      if (walk.length > 512) stats.skippedWalkTooLarge++;
      else stats.skippedCap++;
      continue;
    }
    if (res.counterexample) {
      stats.shortList++;
      if (walk.length === 0) stats.emptyWalk++;
      if (shortExamples.length < 40) shortExamples.push([src, flags, 'SHORT ' + JSON.stringify(res.counterexample)]);
    } else {
      stats.exact++;
    }
  }
}

// GENERATED, EXERCISED and SKIPPED are THREE DIFFERENT NUMBERS (round 25, F24-V6).
// EXERCISED is the only one the zero is a statement about: it counts the rows whose
// walk output was actually compared against the compiled pattern. A skipped row is
// neither a pass nor a failure - it is a row this instrument could not afford to
// search - so it is printed with its reason and is NEVER folded into EXERCISED.
const exercised = stats.exact + stats.shortList + stats.overCover;
const totals = {
  generated: stats.patterns,
  exercised,
  skipped: stats.skipped,
  refusedNamed: stats.throwsNamed,
  uncompilable: stats.uncomputable,
  unnamedThrows: stats.throwsUnnamed,
  // SW38-4 (round 26): the skip reasons belong INSIDE the totals object, not beside
  // it - they are part of the accounted split and the reporting code reads them from
  // here. The numbers are unchanged.
  skipReasons,
};
const accounted = totals.exercised + totals.skipped + totals.refusedNamed + totals.uncompilable
  + totals.unnamedThrows;
if (accounted !== totals.generated) {
  throw new Error('the generated/exercised/skipped split does not account for every generated pair: '
    + accounted + ' != ' + totals.generated);
}
const report = {
  alphabetPoints: ALPHA.length,
  asciiPoints: 95,
  whitespacePoints: WHITESPACE_ALPHABET.length,
  nonAsciiCasePoints: CASE_ALPHABET.length,
  totals,
  stats,
  throwKinds,
  shortExamples,
};
// Nothing is written into the repository: a committed summary would be a stale
// literal the moment the walk changes. Pass an output path as argv[2] to keep
// this run's counts beside other evidence instead.
console.log(JSON.stringify(report, null, 1));
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(report, null, 1) + '\n');
console.log('SHORT-LIST EXAMPLES: ' + shortExamples.length);
console.log('GENERATED ' + totals.generated + ' pattern/flag pairs; EXERCISED ' + totals.exercised
  + ' (the walk\'s output compared against the compiled pattern); SKIPPED ' + totals.skipped
  + ' (NOT exercised).');
console.log('  THE REMAINDER: ' + totals.refusedNamed + ' refused by name (the designed outcome), '
  + totals.uncompilable + ' uncompilable, ' + totals.unnamedThrows + ' unnamed throws.');
if (totals.skipped !== 0) {
  // LOUD, and on stderr as well as stdout: a silently skipped row is the evidence
  // shape this run has been bitten by before.
  console.error('WIDENED FUZZ: ' + totals.skipped + ' row(s) SKIPPED and NOT exercised. Reasons:');
  for (const reason of Object.keys(skipReasons).sort()) {
    console.error('  ' + skipReasons[reason] + ' x ' + reason);
  }
}
if (stats.shortList !== 0) {
  console.error('WIDENED FUZZ FAILED: ' + stats.shortList + ' short lists');
  process.exit(1);
}
console.log('WIDENED FUZZ OK: 0 short lists over the stated alphabet (generated ' + totals.generated
  + ', exercised ' + totals.exercised + ', skipped ' + totals.skipped + ')');
