// Hardening 2026-10-11 - independent test design, F24 batch (findings-driven).
//
// Revision under test: 7e166cb (branch harden/2026-10-11); the suite is
// 535 pass / 0 fail there. Every case below states the property the fix in
// .hardening/fix-round-11-mandate.md must deliver and is written to FAIL where
// that property does not hold.
//
//   F-24-1 [MEDIUM, fail-open] isBriefingDocument() (scripts/update-state.mjs, line 143)
//          splits the document with String(text).split(/\r?\n/), which does NOT
//          match a lone \r, so a document written with lone-CR line endings
//          collapses to ONE line. That one line is NEITHER a title NOR a section:
//          titleHeading() answers null because the '.' in /^#\s+(.*)$/ cannot
//          cross the lone CR, so the trailing '$' fails, and readHeading() answers
//          null for the same reason. So title stays false, sections[] stays
//          EMPTY, and the shape test takes the TITLE-LESS branch
//          (sections.length >= A_BRIEFING_SECTION_COUNT, the floor of 3), which
//          is false. [CORRECTED IN ROUND 12, finding SA-25-2: this header (and
//          the round-11 mandate it came from) previously said the title branch
//          read the H1 at the head of the collapsed line. Measured at 7e166cb it
//          does not - "node .hardening/adversarial/sweep25/probe2.mjs" prints
//          "old titleHeading(line0) = null" and "old readHeading(line0) = null".
//          The property this case detects is unchanged and the assertion is not
//          weakened; only the stated mechanism was wrong.]
//          isBriefingDocument() therefore answers "not the run's document" for a
//          document BOTH gates refuse - gateVerdict() -> refusalProblems() ->
//          lineEndingProblems() names it lone-carriage-return - and the run is
//          RECORDED (exit 0, lastBriefingDate advanced) where the same document
//          with LF or CRLF endings is refused at exit 2. Only the line
//          terminator differs; no content is removed. Measured at 7e166cb:
//            refused, LF      exit 2  not recorded  (control)
//            refused, CRLF    exit 2  not recorded  (control)
//            refused, lone-CR exit 0  RECORDED, lastBriefingDate 2026-10-11 -> 2026-10-12
//            clean,   lone-CR exit 0  RECORDED  (the clean fixture is gate-refused
//                                              too: lone-carriage-return among 9 causes)
//          Property: the guard must READ the document's content lines, however
//          the line breaks are spelled, so the gates' verdict governs the record.
//
//   F-24-2 [LOW] leadingColumns() (:237 at 7e166cb) breaks on the FIRST character, so a BOM
//          or an NBSP before the indentation measures ZERO columns; the private
//          titleIndentedBeyondReader() (:254 at 7e166cb) requires >= 4 columns and answers
//          null; and the shared contentLine() (scripts/lib/sections.mjs, line 304)
//          SKIPS that character without consuming a column and then applies its
//          own > 3 bound, so titleHeading() answers null as well. A refused
//          document reduced to TWO counted "## " headings - below the ratified
//          floor of 3, so the title-less path cannot read it - is therefore
//          RECORDED with 31 gate causes when its H1 sits at BOM+4, BOM+8 or
//          NBSP+4 columns, while the same document with its H1 at 0, 3, 4, 8 or
//          40 columns or behind 1 tab is refused at exit 2. Measured at 7e166cb:
//            H1 at 0 / 1 / 2 / 3 columns   exit 2   (the shared reader reads it)
//            H1 at 4 / 8 / 40 / 1 tab      exit 2   (the PRIVATE reader reads it)
//            H1 at BOM+4 / BOM+8 / NBSP+4  exit 0   RECORDED, 31 causes
//          Property: the guard's title reader must run the SHARED prefix
//          normalisation (space and tab consume a column; every other ECMAScript
//          white-space code point is skipped without consuming one) with NO
//          column bound, so a title the bounded shared reader answers null for is
//          still read.
//
//   RATIFIED boundaries, pinned so the fix cannot move them silently: a
//          TITLE-LESS document with 0 or 2 counted "## " sections is not the
//          run's document and is RECORDED (with 22 and 31 gate causes
//          respectively), with exactly 3 it is read and REFUSED (15 causes), and
//          a title-less document whose seven "## " headings were all DEMOTED to
//          "### " is likewise RECORDED (29 causes). This is the floor of 3's
//          accepted price, not a defect.
//
// WHY THESE ASSERTIONS ARE ABOUT THE GUARD'S READING, NOT AN EXIT CODE.
// The refused cases assert ALL of: exit 2; that the state file was NOT WRITTEN,
// asserted as the boolean "recorded === false" in refusedCaseEntry() - a
// byte-comparison result, not byte equality (equivalent in every layout here,
// since any write changes the bytes), which is what the helper actually checks;
// and the refusal message naming the run's OWN document path ("refusing to
// record the run: the briefing <path> does not match the output contract"). That
// message is printed by main()'s record guard (update-state.mjs:2433, the refusal write) inside the
// loop that runs ONLY over the candidate list isBriefingDocument() selected, so it cannot appear unless
// the guard read this document. Each case ALSO asserts, before the run, the
// fixture's shape through the same heading reader the guard uses (2 counted "## "
// headings for F-24-2, so the title-less floor of 3 cannot be the path that read
// it; 0 / 2 / 3 for the floor boundary), so a case cannot pass for an unrelated
// reason. assertVerdictCase() rejects every status but 0 and 2, so a usage error
// or the future-mark check cannot make a case pass either.
//
// THE PINS MUST NOT IMPORT A NEW EXPORT. Round 11 added contentLines() to
// scripts/lib/sections.mjs and a shared unbounded title reader; round 12 extends
// contentLines() to U+2028/U+2029 and round 13 to the whole Unicode mandatory-break
// set. This file deliberately imports NEITHER: a pin
// that imported one would fail to LOAD at 7e166cb (the export does not exist
// there), and every case would be red for a module error instead of for the
// defect it names. This file carries its own content-splitter (contentLines
// below) that implements the fixing rule - round 11's lone CR, round 12's
// U+2028 and U+2029, round 13's VT, FF and NEL - and asserts the guard's
// reading through the shipped CLI.
//
// ROUND 12 ADDS TWO BEHAVIOURAL PINS, both through that same shipped CLI and both
// importing nothing new: (a) the F-24-2 follow-up case puts the title behind 200
// columns, because the 540-test suite was GREEN with the unbounded reader bounded
// at 40 columns (sweep 25 mutation M5); (b) the SA-25-1 case respells the clean
// fixture and the refused fixture with U+2028 and with U+2029 separators, because
// the suite was GREEN with that fail-open live. Each was PROVEN to discriminate
// by mutation on a COPY, raw TAP in .hardening/fix-round-12-impl/: (a) RED under
// a reader bounded at 40 columns and green on the shipped revision; (b) RED at
// 5589a63, where the fail-open is live and the shipped revision is the fix.
//
// WHICH CASE IS RED WHERE - the classification a reader needs, per case, so no
// pin is mistaken for evidence it is not. 'GREEN on the shipped revision' is a
// WEAK property: a case whose fix already landed before the revision under test
// is green there too, and so is a frozen-property pin that never was red on any
// shipped revision. What makes a pin a pin is the revision or MUTATION it is RED
// under, and that is stated per case below. Every line is MEASURED, and the
// whole-file runs on git-archive trees of 7e166cb, 5589a63 and 8f155a4 were
// re-run for fix round 14: raw TAP under .hardening/fix-round-14-impl/
// (out-pin-7e166cb.tap, out-pin-5589a63.tap, out-pin-8f155a4.tap), with the
// round-13 runs kept under .hardening/fix-round-13-impl/ (pin-7e166cb-all.tap,
// pin-5589a63-all.tap) and the M7 run re-run for round 14 as out-pin-m7.tap.
// The stale 3-case prefix .hardening/pin-prefix-shipped.tap is NOT evidence for
// any row below: it was cut before the SA-26-2 fixture was finished, it contains
// no SA-25-1 case at all, and its SA-26-2 failure is a fixture PREMISE.
//
//   case                                    RED at
//   F-24-1 lone-CR, refused document        7e166cb (and every revision before
//                                           the round-11 fix); at 7e166cb
//                                           'not ok 1'
//   F-24-1 lone-CR, clean document          7e166cb; at 7e166cb 'not ok 2'
//   F-24-2 BOM/NBSP/columns                 7e166cb; at 7e166cb 'not ok 3'
//   F-24-2 follow-up, 200 columns           NO shipped revision - a FROZEN
//                                           PROPERTY pin: the deleted private
//                                           reader was unbounded too, so the
//                                           bounded form never shipped. RED under
//                                           mutation M5 (a 40-column bound).
//   SA-25-1 U+2028/U+2029                   5589a63 and 7e166cb; at 5589a63
//                                           'not ok 5', 4 of its 6 sub-cases
//                                           RECORDED with lastBriefingDate
//                                           advanced, and at 7e166cb 'not ok 5'
//   SA-26-2 VT/FF/NEL                       7e166cb, 5589a63 and 8f155a4; at
//                                           every one of the three 'not ok 6'
//                                           in a whole-file run, for the real
//                                           property (exit 0, state written,
//                                           date advanced)
//   SA-26-2 [boundary] six non-breaks       NO shipped revision - a FROZEN
//                                           RATIFIED BOUNDARY pin; its header
//                                           declares it
//   SA-26-1 titled branch                   NO shipped revision - a FROZEN
//                                           PROPERTY pin (the round-13 finding
//                                           is a missing pin, not a shipped
//                                           defect). RED under mutation M7 (the
//                                           second disjunct raised to >= 3).
//   RATIFIED TITLED THRESHOLD [boundary]    NO shipped revision - a FROZEN
//                                           RATIFIED BOUNDARY pin, declared in
//                                           its own header. RED under the
//                                           threshold-lowering mutations L1
//                                           (">= 2" -> ">= 1", the ONE-heading
//                                           row) and L0 (">= 2" -> ">= 0", both
//                                           new rows)
//   RATIFIED FLOOR [boundary]               NO shipped revision - a FROZEN
//                                           RATIFIED BOUNDARY pin
//   RATIFIED DEMOTION [boundary]            NO shipped revision - a FROZEN
//                                           RATIFIED BOUNDARY pin
//
// So: FIVE test IDs across four findings catch a REGRESSION on a past revision
// (F-24-1 x2 and F-24-2 at 7e166cb, SA-25-1 at 7e166cb and 5589a63, SA-26-2 at
// 7e166cb, 5589a63 and 8f155a4) and the other six freeze a boundary or a
// property that only a MUTATION can move, as the round-11 boundary pins do.
// A frozen pin is not evidence that a defect once shipped, and must not be read
// as one; an assertion was not weakened or invented for any line above - this
// table describes what the code already does.
//
// ROUND 13 ADDS THREE BEHAVIOURAL CASES, all through the shipped CLI and all
// importing nothing new (raw TAP in .hardening/fix-round-13-impl/):
//   * SA-26-1 [MEDIUM, coverage] - the TITLED shape test's SECOND disjunct. Its
//     fixture keeps the refused briefing's H1, demotes EVERY contract "## "
//     heading to "### ", and keeps two NON-contract "## " headings, so
//     contractSections is 0 and sections.length >= 2 is the only disjunct that
//     can read it. RED under the M7 mutation (that disjunct raised to >= 3),
//     green on the shipped revision.
//   * SA-26-2 - the split set closed at Unicode's mandatory line breaks: VT, FF
//     and NEL join LF/CR/LS/PS. RED on the revision before the extension.
//   * SA-26-2 [boundary] - the six characters that are NOT line breaks stay
//     RECORDED: a boundary pin by MEASUREMENT, green both before and after,
//     written so the floor is not re-opened as a finding.
//
// ROUND 14 ADDS TWO SUB-CASES TO SA-26-2 (route coverage, sweep 27 finding
// F-27-1), through the same shipped CLI and importing nothing new: the SAME
// fail-open reached by a U+0085 NEL PREFIXED to every heading line, and by a
// U+0085 NEL placed INTERIOR to the line the gates read (immediately before each
// "## " marker, LF retained). Round 13 closed all three routes with one
// contentLines() edit, but only the whole-document route had a case, so an edit
// that broke either of the other two alone would have sailed through the suite.
// Both carry the identical 22-cause refusal measured at fix round 14, and both
// were RECORDED at 7e166cb, 5589a63 and 8f155a4 with lastBriefingDate advanced -
// so both are RED on all three revisions ('not ok 6' in each whole-file run;
// raw TAP .hardening/fix-round-14-impl/out-pin-<rev>.tap, and out-pin-m3a.tap
// for the M3a mutation that drops U+0085 from the shipped contentLines(), where
// '3 of 10 case(s) did not hold' names both routes). With the whole-document NEL
// row REMOVED so the routes alone are under test, the run is GREEN on the
// shipped split set and RED with exactly those two rows under M3a
// (out-isolated-pristine.tap, out-isolated-m3a.tap). No existing sub-case,
// premise, assertion or fixture was weakened, renumbered or replaced.
//
// ROUND 17 ADDS TWO BEHAVIOURAL PINS (sweep 29 findings C1 and C2), through the
// same shipped CLI and importing nothing new, and corrects three prose claims:
//   * SA-29-1 [MEDIUM, coverage] - the FIRST disjunct of the titled branch. Its
//     fixture keeps the refused briefing's H1, demotes EVERY contract "## "
//     heading, and adds ONE counted "## " heading that IS a contract section
//     name ("## Sources") plus the refusal route's own trailing Sources line, so
//     contractSections is 1 and sections.length is 1: contractSections >= 1 is
//     the ONLY disjunct that can read it. RED under mutation X1 (that disjunct
//     deleted, leaving "return sections.length >= 2;"), green on the shipped
//     revision. Measured: 39 gate causes, exit 2, state untouched.
//   * SA-29-2 [LOW, coverage] - the UPPER side of the comparison. Its fixture
//     keeps the H1, demotes every contract "## " heading, and adds THREE counted
//     non-contract "## " headings, so contractSections is 0 and sections.length
//     is 3: only an AT-LEAST comparison reads it. RED under mutation X5
//     ("sections.length >= 2" -> "=== 2") and under M8 (the second disjunct
//     deleted), green on the shipped revision. Measured: 32 gate causes, exit 2,
//     state untouched.
//   * CORRECTED: this header's table above describes the ten cases the file had
//     before round 17. The two rows above bring it to twelve, and the three prose
//     claims corrected this round are the RATIFIED TITLED THRESHOLD header's
//     "EITHER direction" (false on the upper side until SA-29-2 landed), its
//     assertion message's "both sides ... cannot move it silently" (the same
//     over-claim), and its mutation note's description of L0's red list (L0
//     reddens the pre-existing SA-26-2 [boundary] pin as well). Every red list
//     quoted in this file was re-measured sequentially on copies this round.
//
// ROUND 16 ADDS ONE BOUNDARY PIN (sweep 28 finding F-28-1), through the same
// shipped CLI and importing nothing new: RATIFIED TITLED THRESHOLD, the LOWER
// boundary of the titled branch's threshold of 2 - a TITLED document with ZERO
// counted "## " headings, and a TITLED document with exactly ONE non-contract
// "## " heading, both RECORD (29 and 30 gate causes). The upper edge (TWO such
// headings -> REFUSED, 31 causes) is SA-26-1 immediately above. NO shipped
// revision is red here: it is a FROZEN RATIFIED BOUNDARY pin and must not be
// read as evidence that a defect once shipped. It is RED under the
// threshold-lowering mutations applied to a COPY of this revision (raw TAP in
// .hardening/fix-round-16/): L1, update-state.mjs's
// "sections.length >= 2" -> ">= 1", reddens the ONE-heading row; L0,
// ">= 2" -> ">= 0", reddens both new rows; the shipped revision is green under
// both. Measured at this revision by
// .hardening/fix-round-16/probe-titled-threshold.mjs.
//
// ROUND 18 ADDS THE SET PINS AND RECORDS THREE RULINGS (sweep 30 findings
// SA-30-1 and task 3's adjudications), through the same shipped CLI and
// importing nothing new:
//   * SA-30-1 [MEDIUM, coverage] - THE NAME SET the titled branch's FIRST
//     disjunct reads. FOURTEEN cases, one per CONTRACT_SECTION_NAMES member
//     (enumerated from the source at HEAD, scripts/update-state.mjs:244-247:
//     fourteen members), each a TITLED, gate-refused document whose ONLY
//     counted "## " heading NAMES that member. The seven English members use
//     the contract's own "English / Chinese" spelling (so the guard's
//     split("/")[0] key is exercised as well) and the seven Chinese members use
//     the bare Chinese name. The name list is HARD-CODED in this file (the
//     Set at the top is this file's own guardShape() copy); nothing is imported
//     from the script, so this file still LOADS on 7e166cb. RED under sweep
//     30's Z1 narrowing (the Set keeping only sources/\u6765\u6e90 - twelve rows) and
//     under the removal of any single member (that member's row); GREEN on the
//     shipped revision. Raw TAP: .hardening/fix-round-18/log/.
//   * Item 2 adds ROUND18-STRIP-TAB, ROUND18-STRIP-BOM and ROUND18-RUN-REPORT
//     below; the date-floor tightenings are pinned in
//     tests/hardening-2026-10-11-f14.test.mjs (ROUND18-CAL-MONTH/CAL-DAY1/
//     CAL-LEAP/FLOOR-EQ-RUN) and the TEMP_ROOT narrowing in
//     tests/hardening-2026-10-11-f21.test.mjs, both of which already import
//     what those cases need - THIS file's import list is UNCHANGED. The full
//     narrowing table, including the rows that are semantic NO-OPs or
//     FAIL-CLOSED and the narrowings an EXISTING pin already caught, is in
//     .hardening/batches/fix-round-18-report.md.
//   * C5c RULING (sweep 30 task 3): C5c is FALSE and the round-17 implementer
//     was RIGHT. By TEXT (not by line number), the notBreaks array - the "six
//     characters" behind every "six characters" site in this file - has SIX
//     entries, SIX distinct code points and no duplicate, and the ONLY array in
//     this file whose names outnumber its distinct code points is the
//     mandatory-break list: 8 names / 7 code points, U+000D shared by the CRLF
//     control and the lone-CR control. Re-confirmed this round with
//     .hardening/fix-round-18/c5c-adjudicate.mjs. Do NOT reopen C5c.
//   * X1 AND X5 ARE CLOSED by round 17. RE-DERIVED AT THIS REVISION by round 19
//     (each mutation applied to a fresh copy of THIS tree, whole suite,
//     sequentially at --test-concurrency=1; raw TAP .hardening/fix-round-19/log/,
//     parsed counts in .hardening/fix-round-19/results19.json):
//       D1 (delete "|| contractSections >= 1") -> 580 tests, 558 pass, 22 fail.
//          red: SA-29-1, all 14 SA-30-1 rows, ROUND18-STRIP-TAB,
//          ROUND18-STRIP-BOM, and the five round-19 single-counted-heading rows
//          ROUND19-STRIP-5SP, ROUND19-STRIP-7SP, ROUND19-STRIP-2BOM,
//          ROUND19-NBSP-HEADING and ROUND19-NBSP-TITLE.
//       D3 ("sections.length >= 2" -> "=== 2") -> 580 tests, 579 pass, 1 fail.
//          red: SA-29-2 ONLY.
//     The "SA-29-1 ONLY (549 tests, 548 pass, 1 fail)" sentence this header
//     carried until round 19 describes the PRE-round-18 tree. At any revision
//     that carries the SA-30-1 Set pins, deleting the first disjunct also breaks
//     every titled document whose ONLY counted "## " heading NAMES a contract
//     section, because that disjunct is what reads them - the independent
//     verification of 7f7fab2 recorded this as finding R2. (Sweep 29 measured
//     547/547 GREEN for both mutations on the 547-test baseline.)
// Every assertion executes the real CLI and reads the artefact it may have
// produced (exit code, the state-file bytes, the refusal text). Scratch
// directories come from tests/helpers.mjs tempDir() (os.tmpdir()); the run's own
// document sits at the run date's contract name in $OUT, so the own-name probe
// reads it and the F11-3 "one directory over" arm is not in play.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
// ROUND 33 (SW44-1): the per-spawn nonce is drawn from the CSPRNG, never from a
// counter or the clock, so two spawns cannot share one and a caller cannot guess
// the value its own child will be asked to corroborate.
import { randomBytes } from "node:crypto";
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync,
  rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanupTrackedTempDirs, SKILL_ROOT, runScript, sweepChildTempDirs, tempDir, trackTempDir, trackedTempDirs,
  writeJson, writeText } from "./helpers.mjs";
import { state } from "./fixtures.mjs";
import { gateVerdict, readHeading } from "../scripts/lib/sections.mjs";

const RUN_DATE = "2026-10-12";
const FLOOR = "2026-10-11"; // the state's lastBriefingDate in every layout below
const BASE = readFileSync(join(SKILL_ROOT, "examples", "sample-briefing.md"), "utf8");

// ---------------------------------------------------------------------------
// Fixtures and helpers
// ---------------------------------------------------------------------------

/**
 * A briefing BOTH gates refuse, on a rule the whole gate verdict carries: the
 * outlet is cited with m.gmw.cn while its Sources line points at
 * totally.example. The same mutation hardening-2026-10-11-f14/g19/g20 use.
 */
function refusedBriefing() {
  let text = BASE.split("EXAMPLE TECH").join("\u5149\u660e\u7f51");
  text = text.split("https://example.com/f").join("https://m.gmw.cn/story-1");
  const from = "- \u5149\u660e\u7f51 - https://m.gmw.cn/story-1";
  const to = "- \u5149\u660e\u7f51 - https://totally.example/other";
  assert.ok(text.includes(from), "fixture premise: the \u5149\u660e\u7f51 Sources line must carry the cited host");
  return text.split(from).join(to);
}

/**
 * The fixing reader's own rule, carried HERE and not imported: a lone CR IS a
 * line break for reading a document's content, and so are the two ECMAScript
 * line terminators U+2028 and U+2029 (round 12, SA-25-1). A pin must load at
 * 7e166cb, where scripts/lib/sections.mjs exports no such function, so this file
 * keeps its own copy of the rule and imports nothing new. Being a copy, it pins
 * no character set by itself: the SA-25-1 case below pins the SHIPPED rule
 * behaviourally, through the shipped CLI.
 */
// The SHIPPED rule as of round 13: every Unicode mandatory line break (LF, VT,
// FF, CR, NEL, LS, PS). Being a copy, it pins no character set by itself - the
// SA-25-1, SA-26-1 and SA-26-2 cases below pin the SHIPPED rule behaviourally,
// through the shipped CLI. It is kept in step with sections.mjs so the fixture
// premises below measure the lines the guard itself will see.
const contentLines = (md) => String(md).split(/\r\n|\r|\n|\u2028|\u2029|\u000b|\u000c|\u0085/);

/** The bytes a string writes, and how many of them are CR and LF. */
function terminatorCounts(md) {
  let cr = 0;
  let lf = 0;
  for (const b of Buffer.from(md, "utf8")) { if (b === 13) cr++; if (b === 10) lf++; }
  return { cr, lf };
}

/** The first n bytes of a string, as numbers: the byte-level fixture premise. */
const headBytes = (md, n) => [...Buffer.from(md, "utf8").subarray(0, n)];

/** Premise: gateVerdict() refuses a document, so recording it below is a fail-open. */
function refusedByVerdict(md, what) {
  const causes = gateVerdict(md);
  assert.ok(causes.length > 0, "fixture premise: " + what + " must be refused by gateVerdict(), so a recorded run"
    + " below is a fail-open. gateVerdict returned no cause.");
  return causes.length;
}

/** Premise: gateVerdict() accepts a document, so refusing a run over it is over-refusal. */
function acceptedByVerdict(md, what) {
  const causes = gateVerdict(md);
  assert.equal(causes.length, 0, "fixture premise: " + what + " must be ACCEPTED by gateVerdict(), so a refusal"
    + " below would not be about the document under test. Causes: " + causes.map((c) => c.kind || c).join(", "));
}

const CONTRACT_SECTION_NAMES = new Set([
  "top stories", "\u4eca\u65e5\u8981\u95fb", "global", "china", "\u4e2d\u56fd", "watchlist", "\u6301\u7eed\u5173\u6ce8", "\u89c2\u5bdf",
  "market snapshot", "\u5e02\u573a\u5feb\u7167", "coverage note", "\u8986\u76d6\u8bf4\u660e", "sources", "\u6765\u6e90",
]);

/**
 * The record guard's OWN vocabulary, recomputed here as a FIXTURE PREMISE: the
 * "## " section headings of a document, counted through the same shared reader
 * the guard uses, on the content lines the fixing reader will see.
 */
function guardShape(doc) {
  const sections = [];
  for (const line of contentLines(doc)) {
    const heading = readHeading(line) || readHeading(line.replace(/^\uFEFF+/, "").replace(/^[ \t]+/, ""));
    if (heading && heading.level === 2) sections.push(heading.text);
  }
  return {
    headings: sections.length,
    contractSections: sections.filter((text) =>
      CONTRACT_SECTION_NAMES.has(text.split("/")[0].trim().toLowerCase())).length,
  };
}

/** The same document with every "## " heading after the first keep demoted to "### ". */
function demoteAfter(doc, keep) {
  let n = 0;
  return doc.split("\n").map((line) => {
    if (!/^## /.test(line)) return line;
    n++;
    return n <= keep ? line : line.replace(/^## /, "### ");
  }).join("\n");
}

/** The same document with every "## " heading line deleted. */
const deleteH2 = (doc) => doc.split("\n").filter((line) => !/^## /.test(line)).join("\n");

/** The same document with its H1 title line removed entirely. */
function withoutTitle(doc) {
  const lines = doc.split("\n");
  assert.match(lines[0], /^# /, "fixture premise: the first line must be the H1 title");
  return lines.slice(1).join("\n");
}

/**
 * A run laid out the way the skill documents it: OUT holds the run's items,
 * state and document; STAGE holds the run-start mark. extras maps a path
 * relative to the run root to its text.
 */
function makeRun(t, prefix, { extras = {}, lastBriefingDate = FLOOR } = {}) {
  const root = tempDir(t, prefix);
  const out = join(root, "out");
  const stage = join(root, "stage");
  mkdirSync(out, { recursive: true });
  mkdirSync(stage, { recursive: true });
  const runStart = writeText(join(stage, ".run-start"), "");
  const itemsPath = writeJson(join(out, ".items.json"), []);
  const statePath = writeJson(join(out, "briefing-state.json"), state({ lastBriefingDate }));
  for (const [rel, spec] of Object.entries(extras)) {
    const p = join(root, rel);
    mkdirSync(join(p, ".."), { recursive: true });
    writeText(p, spec);
  }
  const before = readFileSync(statePath);
  return {
    root, out, stage, runStart, itemsPath, statePath, beforeBytes: before.length,
    recorded: () => !before.equals(readFileSync(statePath)),
    lastBriefingDate: () => JSON.parse(readFileSync(statePath, "utf8")).lastBriefingDate,
    docPath: () => join(out, "briefing-" + RUN_DATE + ".md"),
  };
}

/** One update-state.mjs update through the shipped CLI. */
function runUpdate(run) {
  const r = runScript("update-state.mjs", ["update", "--state", run.statePath, "--items", run.itemsPath,
    "--out", run.statePath, "--run-start", run.runStart, "--date", RUN_DATE]);
  return {
    status: r.status, stderr: r.stderr, stdout: r.stdout,
    recorded: run.recorded(), bytesBefore: run.beforeBytes, bytesAfter: readFileSync(run.statePath).length,
  };
}

function updateDump(r) {
  return "update-state exit " + r.status + " | state bytes " + r.bytesBefore + " -> " + r.bytesAfter
    + " | recorded: " + r.recorded + "\n  stderr: "
    + r.stderr.trim().split("\n").slice(0, 2).join("\n  ");
}

/**
 * Fixture premise: the invocation reached the record guard's own decision. Any
 * other exit - 1 for a missing flag, 3 for the future-mark check - means the
 * layout is wrong and the case would pass for a reason unrelated to the guard.
 */
function assertVerdictCase(upd, what) {
  assert.ok(upd.status === 0 || upd.status === 2, "fixture premise: " + what + " must be decided by the record guard"
    + " (exit 0 or 2), not stopped earlier. Observed: " + updateDump(upd));
}

/**
 * THE GUARD'S READING: the refusal is the record guard's own, and it names the
 * document the guard read. main()'s record guard (update-state.mjs:2433, the "refusing to record the run" write) prints
 * this message inside the loop over the candidate list isBriefingDocument() selected, so it cannot
 * appear for a document the guard did not read.
 */
function refusalNamesDocument(upd, docPath) {
  return upd.stderr.includes("refusing to record the run")
    && upd.stderr.includes(docPath)
    && upd.stderr.includes("does not match the output contract");
}

/** One refused case: exit 2, nothing written, the refusal naming THIS document. */
function refusedCaseEntry(c, upd, run) {
  const docPath = run.docPath();
  const bad = [];
  if (upd.status !== 2) bad.push("exit " + upd.status + " (expected 2)");
  if (upd.recorded) bad.push("the state file was WRITTEN");
  if (!refusalNamesDocument(upd, docPath)) bad.push("the refusal did not name " + docPath
    + " as the document the guard read");
  if (run.lastBriefingDate() !== FLOOR) bad.push("lastBriefingDate moved " + FLOOR + " -> " + run.lastBriefingDate());
  return bad.length === 0 ? null
    : "[" + c.name + "] " + bad.join("; ") + "\n  document: " + docPath
      + "\n  " + updateDump(upd).split("\n").join("\n  ");
}

/**
 * One refused case whose document does NOT sit at the run's own contract name:
 * same decision as refusedCaseEntry() - exit 2, nothing written, the refusal
 * naming THIS document - with the path named explicitly by the caller.
 */
function refusedCaseEntryFor(c, upd, run, docPath) {
  const bad = [];
  if (upd.status !== 2) bad.push("exit " + upd.status + " (expected 2)");
  if (upd.recorded) bad.push("the state file was WRITTEN");
  if (!refusalNamesDocument(upd, docPath)) bad.push("the refusal did not name " + docPath
    + " as the document the guard read");
  if (run.lastBriefingDate() !== FLOOR) bad.push("lastBriefingDate moved " + FLOOR + " -> " + run.lastBriefingDate());
  return bad.length === 0 ? null
    : "[" + c.name + "] " + bad.join("; ") + "\n  document: " + docPath
      + "\n  " + updateDump(upd).split("\n").join("\n  ");
}

/** One recorded case: exit 0, the state written, lastBriefingDate advanced. */
function recordedCaseEntry(c, upd, run) {
  const bad = [];
  if (upd.status !== 0) bad.push("exit " + upd.status + " (expected 0)");
  if (!upd.recorded) bad.push("the state file was NOT written");
  if (run.lastBriefingDate() !== RUN_DATE) bad.push("lastBriefingDate is " + run.lastBriefingDate()
    + ", expected " + RUN_DATE);
  return bad.length === 0 ? null
    : "[" + c.name + "] " + bad.join("; ") + "\n  document: " + run.docPath()
      + "\n  " + updateDump(upd).split("\n").join("\n  ");
}

// ===========================================================================
// F-24-1 [MEDIUM, fail-open] - lone-CR line endings. A document BOTH gates
// refuse is RECORDED because the guard's split(/\r?\n/) never matches a lone CR
// and the whole document collapses to one line.
// ===========================================================================

test("F-24-1 [MEDIUM]: a refused document must not be recorded when it is spelled with lone-CR line endings", (t) => {
  const refused = refusedBriefing();
  const causes = refusedByVerdict(refused, "the refused fixture");
  const loneCr = refused.replace(/\n/g, "\r");
  const crlf = refused.replace(/\n/g, "\r\n");
  // The title line keeps an LF; every other break is a lone CR. A fix that
  // special-cases "a document with no LF at all" would pass the two cases above
  // and fail this one.
  const mixed = refused.split("\n")[0] + "\n" + refused.split("\n").slice(1).join("\r");

  // FIXTURE PREMISE, byte level: the same content, spelled with CR only.
  const lfBreaks = terminatorCounts(refused);
  assert.equal(lfBreaks.cr, 0, "fixture premise: the refused fixture must be LF-only");
  assert.ok(lfBreaks.lf > 0, "fixture premise: the refused fixture must carry line breaks");
  assert.deepEqual(terminatorCounts(loneCr), { cr: lfBreaks.lf, lf: 0 },
    "fixture premise: the lone-CR document must carry exactly as many CRs as the LF control carries LFs, and no LF");
  assert.deepEqual(contentLines(loneCr), refused.split("\n"),
    "fixture premise: the lone-CR document must read as the SAME lines as the LF control - only the terminator differs,"
    + " no content is removed");
  // FIXTURE PREMISE, the mechanism: these bytes are ONE line to the guard's old
  // split and a whole briefing to the fixing reader.
  assert.equal(loneCr.split(/\r?\n/).length, 1,
    "fixture premise: the lone-CR bytes must collapse to a single line under split(/\\r?\\n/) - that collapse is the defect");
  assert.equal(contentLines(loneCr).length, refused.split("\n").length,
    "fixture premise: the fixing reader must still see every line of the document");

  const cases = [
    { name: "control: the refused document with LF endings", md: refused, expect: 2 },
    { name: "control: the refused document with CRLF endings", md: crlf, expect: 2 },
    { name: "the refused document with lone-CR endings", md: loneCr, expect: 2 },
    { name: "the refused document with its title line LF and every other break CR", md: mixed, expect: 2 },
  ];

  const failures = [];
  for (const c of cases) {
    assert.deepEqual(contentLines(c.md), refused.split("\n"),
      "fixture premise: [" + c.name + "] must carry the same content lines as the LF control");
    const run = makeRun(t, "dnb-f24-lonecr-", {
      extras: { [join("out", "briefing-" + RUN_DATE + ".md")]: c.md },
    });
    const upd = runUpdate(run);
    assertVerdictCase(upd, "[" + c.name + "] the run");
    const entry = refusedCaseEntry(c, upd, run);
    if (entry) failures.push(entry);
  }
  assert.equal(failures.length, 0, "isBriefingDocument() splits the document with String(text).split(/\\r?\\n/), which"
    + " does NOT match a lone \\r, so a document written with lone-CR line endings collapses to ONE line; that line is"
    + " NEITHER a title NOR a section (the '.' in /^#\\s+(.*)$/ cannot cross the lone CR, so the trailing '$' fails), so"
    + " title stays false, sections[] stays empty, and the shape test's TITLE-LESS branch (sections.length >= 3) is"
    + " false. The guard therefore"
    + " answers \"not the run's document\" for a document BOTH gates refuse - gateVerdict() -> refusalProblems() ->"
    + " lineEndingProblems() names it lone-carriage-return - and the run is RECORDED while the same document with LF"
    + " or CRLF endings is refused. The document the gates rule on is the document the guard must rule on too, so the"
    + " refusal must name the run's own document and nothing may be written. The refused fixture carries " + causes
    + " gate cause(s). " + failures.length + " of " + cases.length + " case(s) did not hold:\n\n" + failures.join("\n\n"));
});

test("F-24-1 [MEDIUM]: a CLEAN document spelled with lone-CR endings is refused by the gates, not recorded", (t) => {
  acceptedByVerdict(BASE, "the clean fixture with LF endings");
  const cleanLoneCr = BASE.replace(/\n/g, "\r");
  const cleanCrlf = BASE.replace(/\n/g, "\r\n");
  const causes = gateVerdict(cleanLoneCr);
  assert.ok(causes.some((p) => p.kind === "lone-carriage-return"),
    "fixture premise: gateVerdict() must name lone-carriage-return on the lone-CR spelling, so a recorded run below"
    + " is a fail-open. Kinds: " + [...new Set(causes.map((p) => p.kind))].join(", "));

  const lfBreaks = terminatorCounts(BASE);
  assert.deepEqual(terminatorCounts(cleanLoneCr), { cr: lfBreaks.lf, lf: 0 },
    "fixture premise: the clean lone-CR document must carry exactly as many CRs as the LF control carries LFs, no LF");
  assert.deepEqual(contentLines(cleanLoneCr), BASE.split("\n"),
    "fixture premise: only the terminator differs from the clean LF control - no content is removed");

  const cases = [
    { name: "control: the clean document with LF endings", md: BASE, expect: 0 },
    { name: "control: the clean document with CRLF endings", md: cleanCrlf, expect: 0 },
    { name: "the clean document with lone-CR endings", md: cleanLoneCr, expect: 2 },
  ];

  const failures = [];
  for (const c of cases) {
    const run = makeRun(t, "dnb-f24-clean-", {
      extras: { [join("out", "briefing-" + RUN_DATE + ".md")]: c.md },
    });
    const upd = runUpdate(run);
    assertVerdictCase(upd, "[" + c.name + "] the run");
    const entry = c.expect === 2 ? refusedCaseEntry(c, upd, run) : recordedCaseEntry(c, upd, run);
    if (entry) failures.push(entry);
  }
  assert.equal(failures.length, 0, "the same clean document records with LF and CRLF endings and was RECORDED with"
    + " lone-CR endings (F-24-1: the guard's split collapses it to one line), yet gateVerdict() REFUSES the lone-CR"
    + " spelling and names lone-carriage-return: a document the gates refuse must not be recorded, however its line"
    + " breaks are spelled. (The clean fixture is the shipped example; with LF or CRLF it has ZERO gate causes, so the"
    + " two controls must keep recording - the fix must not make a clean LF/CRLF run refuse.) "
    + failures.length + " of " + cases.length + " case(s) did not hold:\n\n" + failures.join("\n\n"));
});

// ===========================================================================
// F-24-2 [LOW] - a title behind a BOM or an NBSP before the indentation. The
// document is reduced to TWO counted "## " headings, below the ratified floor of
// 3, so the ONLY path that can make isBriefingDocument() read it is the title
// branch. The 4/8/40-column and 1-tab forms are the reach controls: they are
// read TODAY by the private titleIndentedBeyondReader(), so a fix that deletes
// that reader without shipping a shared unbounded replacement flips them to
// RECORDED (verified by mutation in the design artefact).
// ===========================================================================

test("F-24-2 [LOW]: a refused document with two counted sections must be read when its title sits behind a BOM, an NBSP, or any number of columns", (t) => {
  const refused = refusedBriefing();
  refusedByVerdict(refused, "the refused fixture");
  const body = withoutTitle(demoteAfter(refused, 2)); // below the floor of 3 counted "## " headings
  const title = refused.split("\n")[0];

  const shapeBaseline = guardShape(body);
  assert.equal(shapeBaseline.headings, 2, "fixture premise: the 2-section fixture must carry exactly two counted"
    + " \"## \" headings, so the title-less floor of 3 CANNOT be the path that reads it. Observed: "
    + JSON.stringify(shapeBaseline));
  assert.ok(shapeBaseline.contractSections >= 1, "fixture premise: the 2-section fixture must carry at least one"
    + " contract section name, so the title branch is observable at all. Observed: " + JSON.stringify(shapeBaseline));

  const spellings = [
    { name: "no title line at all (baseline: below the floor)", prefix: null, expect: 0 },
    { name: "the title at 0 columns", prefix: "", expect: 2 },
    { name: "the title at 1 column", prefix: " ", expect: 2 },
    { name: "the title at 2 columns", prefix: "  ", expect: 2 },
    { name: "the title at 3 columns", prefix: "   ", expect: 2 },
    { name: "the title at 4 columns", prefix: "    ", expect: 2 },
    { name: "the title at 8 columns", prefix: " ".repeat(8), expect: 2 },
    { name: "the title at 40 columns", prefix: " ".repeat(40), expect: 2 },
    { name: "the title behind 1 tab", prefix: "\t", expect: 2 },
    { name: "the title behind a BOM and 4 columns", prefix: "\uFEFF    ", expect: 2 },
    { name: "the title behind a BOM and 8 columns", prefix: "\uFEFF" + " ".repeat(8), expect: 2 },
    { name: "the title behind an NBSP and 4 columns", prefix: "\u00A0    ", expect: 2 },
  ];

  const failures = [];
  for (const c of spellings) {
    const md = c.prefix === null ? body : c.prefix + title + "\n" + body;
    refusedByVerdict(md, "[" + c.name + "] the document");
    const shape = guardShape(md);
    assert.equal(shape.headings, 2, "fixture premise: [" + c.name + "] must still carry exactly two counted \"## \""
      + " headings (the title is not one), so the floor of 3 cannot read it. Observed: " + JSON.stringify(shape));

    // BYTE PREMISE for the two spellings this finding is about.
    if (c.prefix !== null && c.prefix.startsWith("\uFEFF")) {
      assert.deepEqual(headBytes(md, 3), [0xEF, 0xBB, 0xBF],
        "fixture premise: [" + c.name + "] must begin with the three UTF-8 BOM bytes EF BB BF");
    }
    if (c.prefix !== null && c.prefix.startsWith("\u00A0")) {
      assert.deepEqual(headBytes(md, 2), [0xC2, 0xA0],
        "fixture premise: [" + c.name + "] must begin with the two UTF-8 NBSP bytes C2 A0");
    }

    const run = makeRun(t, "dnb-f24-title-", {
      extras: { [join("out", "briefing-" + RUN_DATE + ".md")]: md },
    });
    const upd = runUpdate(run);
    assertVerdictCase(upd, "[" + c.name + "] the run");
    const entry = c.expect === 2 ? refusedCaseEntry(c, upd, run) : recordedCaseEntry(c, upd, run);
    if (entry) failures.push(entry);
  }
  assert.equal(failures.length, 0, "the guard's title reader must run the SAME prefix normalisation as the shared"
    + " contentLine() - a space or a tab consumes one column, every other ECMAScript white-space code point (the BOM,"
    + " the NBSP, U+3000, ...) is skipped WITHOUT consuming a column - and it must apply NO column bound. Today the"
    + " private leadingColumns() breaks on the first character after a BOM/NBSP, measures ZERO columns, and"
    + " titleIndentedBeyondReader() answers null; the shared contentLine() skips that character and then refuses the"
    + " four columns it counted, so titleHeading() answers null too. A refused document reduced to two counted \"## \""
    + " headings - below the ratified floor of 3, so the title-less path cannot read it - is then RECORDED with 31 gate"
    + " causes while the identical document with its title at 0, 1, 2, 3, 4, 8 or 40 columns or behind 1 tab is"
    + " refused. The 4/8/40-column and 1-tab cases are the reach controls for the private reader's DELETION. "
    + failures.length + " of " + spellings.length + " case(s) did not hold:\n\n" + failures.join("\n\n"));
});

// ===========================================================================
// F-24-2 follow-up [LOW] - the guard's title reader has NO UPPER BOUND.
// The round-11 design's deepest probe was EXACTLY 40 columns, so a reader
// bounded at 40 columns passed the whole 540-test suite (sweep 25, mutation M5,
// .hardening/adversarial/sweep25/REPORT.md SA-25-3). This case puts the title
// far past every column count any reader would plausibly stop at: 200.
//
// A BOUNDARY PIN, NOT A DEFECT PIN. Like the RATIFIED FLOOR and RATIFIED
// DEMOTION cases below, this case is GREEN on BOTH shipped revisions (5589a63
// and 8f155a4) and on every intermediate one. The private reader the round-11
// fix DELETED was UNBOUNDED too, so no shipped revision ever carried the bounded
// form: the case freezes a PROPERTY the contract states ("is not bounded above")
// and the code comment states, so a later edit cannot silently bound the reader.
// Its mutation proof is a COPY carrying a 40-column bound (sweep 25 M5, re-run
// in round 13), never a past revision. It is not evidence that a defect once
// shipped, and it must not be read as one.
// ===========================================================================

test("F-24-2 [LOW] follow-up: a refused document is still read when its title sits behind 200 columns (the reader is not bounded above)", (t) => {
  const refused = refusedBriefing();
  refusedByVerdict(refused, "the refused fixture");
  const body = withoutTitle(demoteAfter(refused, 2)); // below the floor of 3 counted "## " headings
  const title = refused.split("\n")[0];
  const md = " ".repeat(200) + title + "\n" + body;
  refusedByVerdict(md, "[the title at 200 columns] the document");

  const shape = guardShape(md);
  assert.equal(shape.headings, 2, "fixture premise: [the title at 200 columns] must still carry exactly two counted"
    + " \"## \" headings (a 200-column title is not a section), so the title-less floor of 3 cannot be the path that"
    + " reads it. Observed: " + JSON.stringify(shape));
  assert.ok(shape.contractSections >= 1, "fixture premise: [the title at 200 columns] must carry at least one contract"
    + " section name, so the title branch is observable at all. Observed: " + JSON.stringify(shape));

  const run = makeRun(t, "dnb-f24-200col-", {
    extras: { [join("out", "briefing-" + RUN_DATE + ".md")]: md },
  });
  const upd = runUpdate(run);
  assertVerdictCase(upd, "[the title at 200 columns] the run");
  const entry = refusedCaseEntry({ name: "the title at 200 columns" }, upd, run);
  assert.equal(entry, null, "THE GUARD'S TITLE READER IS NOT BOUNDED ABOVE - A PROPERTY, NOT A PAST DEFECT, which is"
    + " why this case is green on BOTH shipped revisions rather than red on the revision before a fix: it"
    + " freezes a stated property, not a past defect. A reader that stopped at 40 columns (or at"
    + " any other finite column count) would answer null for this document, the guard would see a title-less document"
    + " with fewer than the floor of 3 counted sections, and the run would be RECORDED while gateVerdict() refuses the"
    + " document. The round-11 contract states the property ('is not bounded above') and the code comment states it"
    + " ('NOT bounded above: measured end-to-end through the shipped CLI, this reader identifies a refused document"
    + " whose H1 sits at 4, 5, 8 and 40 columns'); the 540-test suite did not pin it, because 40 was its deepest probe"
    + " and a bound AT 40 keeps 40 readable. This case is the pin.\n" + (entry || ""));
});

// ===========================================================================
// SA-25-1 [MEDIUM, fail-open] (sweep 25) - U+2028 / U+2029 line separators.
// contentLines() split only /\r\n|\r|\n/, so a briefing whose breaks are U+2028
// or U+2029 was ONE line to the guard: titleHeadingBeyondColumns() answered null
// (the '.' cannot cross the separator), no line carried an H2, isBriefingDocument()
// answered "not the run's document" and the run was RECORDED with lastBriefingDate
// advanced - on bytes gateVerdict() refuses with 8 causes. The decision recorded
// in scripts/lib/sections.mjs and reference/output-contract.md: the GUARD must
// read these terminators, the GATES must not name them as a new refusal kind
// (they are not CommonMark line endings, so the gates correctly see one line).
// ===========================================================================

test("SA-25-1 [MEDIUM, fail-open]: a document spelled with U+2028 or U+2029 line separators must not be recorded", (t) => {
  const LS = "\u2028";
  const PS = "\u2029";
  const refused = refusedBriefing();
  refusedByVerdict(refused, "the refused fixture");
  acceptedByVerdict(BASE, "the clean fixture");

  const cleanLines = BASE.split("\n");
  const refusedLines = refused.split("\n");
  const cases = [
    { name: "control: the clean document with LF endings", md: BASE, expect: 0, sep: null, lines: cleanLines },
    { name: "control: the clean document with CRLF endings", md: BASE.replace(/\n/g, "\r\n"), expect: 0, sep: null,
      lines: cleanLines },
    { name: "the clean document with U+2028 separators", md: cleanLines.join(LS), expect: 2, sep: LS, lines: cleanLines },
    { name: "the clean document with U+2029 separators", md: cleanLines.join(PS), expect: 2, sep: PS, lines: cleanLines },
    { name: "the refused document with U+2028 separators", md: refusedLines.join(LS), expect: 2, sep: LS,
      lines: refusedLines },
    { name: "the refused document with U+2029 separators", md: refusedLines.join(PS), expect: 2, sep: PS,
      lines: refusedLines },
  ];

  for (const c of cases) {
    // PREMISE: only the terminator differs - no content is removed.
    assert.deepEqual(contentLines(c.md), c.lines, "fixture premise: [" + c.name + "] must carry the same content lines"
      + " as its LF reference document; only the line terminator differs");
    if (c.sep === null) continue;
    // PREMISE, byte level: NO CR and NO LF byte at all, and the separator's own
    // three UTF-8 bytes present (E2 80 A8 for U+2028, E2 80 A9 for U+2029).
    const bytes = Buffer.from(c.md, "utf8");
    assert.equal(bytes.indexOf(0x0d), -1, "fixture premise: [" + c.name + "] must carry no CR byte");
    assert.equal(bytes.indexOf(0x0a), -1, "fixture premise: [" + c.name + "] must carry no LF byte");
    assert.ok(bytes.indexOf(Buffer.from(c.sep, "utf8")) !== -1,
      "fixture premise: [" + c.name + "] must carry the separator's UTF-8 bytes");
    // PREMISE, the mechanism: these bytes are ONE line to the CR-optional-LF
    // split the guard used, and a whole document to the fixing reader.
    assert.equal(c.md.split(/\r?\n/).length, 1, "fixture premise: [" + c.name + "] must collapse to a single line"
      + " under split(/\\r?\\n/) - that collapse is the fail-open");
    // PREMISE: the gates refuse these very bytes, so a recorded run below is a
    // fail-open and not the ratified floor (which presupposes the guard READ
    // the document's lines).
    const causes = refusedByVerdict(c.md, "[" + c.name + "] the document");
    assert.ok(causes > 0, "fixture premise: [" + c.name + "] must be refused by gateVerdict()");
  }

  const failures = [];
  for (const c of cases) {
    const run = makeRun(t, "dnb-sa251-", {
      extras: { [join("out", "briefing-" + RUN_DATE + ".md")]: c.md },
    });
    const upd = runUpdate(run);
    assertVerdictCase(upd, "[" + c.name + "] the run");
    const entry = c.expect === 2 ? refusedCaseEntry(c, upd, run) : recordedCaseEntry(c, upd, run);
    if (entry) failures.push(entry);
  }
  assert.equal(failures.length, 0, "SA-25-1: a document whose line breaks are U+2028 or U+2029 is ONE line to"
    + " String(text).split(/\\r?\\n/) and to a content splitter honouring only CR, LF and CRLF, so the guard read"
    + " nothing: titleHeadingBeyondColumns() answered null (the '.' in /^#\\s+(.*)$/ cannot cross the separator), no"
    + " line carried an H2, isBriefingDocument() was false, the document was never a candidate, and the run was"
    + " RECORDED with lastBriefingDate advanced - on bytes gateVerdict() refuses with 8 causes [coverage-note-missing,"
    + " missing-section, no-story-lines]. U+2028 and U+2029 are NOT CommonMark line endings, so the GATES name no kind"
    + " for them and must not gain one; the GUARD must read them, because it must not be blind to a document the gates"
    + " rule on. The document the gates rule on is the document the guard must rule on too. "
    + failures.length + " of " + cases.length + " case(s) did not hold:\n\n" + failures.join("\n\n"));
});

// ===========================================================================
// SA-26-2 (sweep 26, RULED BY THE ORCHESTRATOR) - the split set is CLOSED BY
// SPECIFICATION at Unicode's MANDATORY LINE BREAKS.
//
// The round-12 comment claimed the guard \"reads every separator here\" /
// \"every line break the format can be spelled with\". Measured by sweep 26, that
// was false: a refused briefing respelled so that ONE character is its only line
// break was still RECORDED (exit 0, lastBriefingDate advanced, the identical
// 8-cause row as SA-25-1) for VT, FF, NEL and for six characters that are not
// line breaks at all. The ruling: the boundary is Unicode's mandatory breaks -
// LineBreak classes BK, CR, LF and NL, exactly U+000A LF, U+000B VT, U+000C FF,
// U+000D CR, U+0085 NEL, U+2028 LS and U+2029 PS - and contentLines() reads that
// whole set. The set is closed by specification: no further character is a
// mandatory break.
//
// The GATES gain NO refusal kind and lineEndingProblems() is UNCHANGED: VT, FF,
// NEL, LS and PS are not CommonMark line endings, so the gates correctly see one
// line and refuse for the structure the spelling leaves missing. The GUARD reads
// more than the shared readers ON PURPOSE - the same deliberate asymmetry as its
// unbounded title reader - because it must never be blind to a document the gates
// rule on.
// ===========================================================================

test("SA-26-2: VT, FF and NEL - Unicode's other mandatory line breaks - must not be recorded either", (t) => {
  const refused = refusedBriefing();
  refusedByVerdict(refused, "the refused fixture");
  const refusedLines = refused.split("\n");

  // Names, code points and the UTF-8 bytes each separator must actually write.
  const mandatory = [
    { name: "control: LF (U+000A)", sep: "\n", bytes: [0x0A], causes: 1, oneLine: false, preFix: false },
    { name: "control: CRLF (U+000D U+000A)", sep: "\r\n", bytes: [0x0D, 0x0A], causes: 1, oneLine: false, preFix: false },
    { name: "control: a lone CR (U+000D)", sep: "\r", bytes: [0x0D], causes: 9, oneLine: false, preFix: false },
    { name: "control: U+2028 LS", sep: "\u2028", bytes: [0xE2, 0x80, 0xA8], causes: 8, oneLine: true, preFix: false },
    { name: "control: U+2029 PS", sep: "\u2029", bytes: [0xE2, 0x80, 0xA9], causes: 8, oneLine: true, preFix: false },
    { name: "U+000B VT (mandatory break, BK)", sep: "\u000b", bytes: [0x0B], causes: 8, oneLine: true, preFix: true },
    { name: "U+000C FF (mandatory break, BK)", sep: "\u000c", bytes: [0x0C], causes: 8, oneLine: true, preFix: true },
    { name: "U+0085 NEL (mandatory break, NL)", sep: "\u0085", bytes: [0xC2, 0x85], causes: 8, oneLine: true, preFix: true },
  ];

  for (const c of mandatory) {
    const md = refusedLines.join(c.sep);
    // PREMISE, byte level: the separator's own bytes are present and no LF byte
    // is, for every spelling but the LF and CRLF controls.
    if (c.sep !== "\n" && c.sep !== "\r\n") {
      const bytes = Buffer.from(md, "utf8");
      assert.equal(bytes.indexOf(0x0A), -1, "fixture premise: [" + c.name + "] must carry no LF byte");
    }
    for (const b of c.bytes) {
      assert.ok(Buffer.from(md, "utf8").includes(Buffer.from([b])),
        "fixture premise: [" + c.name + "] must carry the separator's own byte 0x" + b.toString(16).toUpperCase());
    }
    // PREMISE, the mechanism: for the three spellings round 13 adds, these bytes
    // are ONE line to the split set this guard read BEFORE the extension - the
    // collapse that is the fail-open - and a whole document to the fixing reader.
    // The five controls are read by every revision and only pin that the
    // extension changed nothing for LF, CRLF, a lone CR, U+2028 or U+2029.
    if (c.preFix) {
      assert.equal(md.split(/\r\n|\r|\n|\u2028|\u2029/).length, 1,
        "fixture premise: [" + c.name + "] must collapse to a single line under the pre-fix split set - that collapse"
        + " is the fail-open");
    }
    assert.deepEqual(contentLines(md), refusedLines, "fixture premise: [" + c.name + "] must carry the same content"
      + " lines as its LF reference document; only the line terminator differs");
    // PREMISE: the gates refuse these very bytes, so a recorded run below is a
    // fail-open rather than the ratified floor.
    const causes = refusedByVerdict(md, "[" + c.name + "] the document");
    // MEASURED per row (sweep 26 sep-probe.mjs, re-run in round 13): the LF and
    // CRLF controls carry the fixture's own 1 source-rule cause, the lone-CR
    // control adds lone-carriage-return to the 8, and every spelling that makes
    // the document ONE line carries the identical 8-cause SA-25-1 list
    // (coverage-note-missing, missing-section, no-story-lines).
    assert.equal(causes, c.causes, "fixture premise: [" + c.name + "] must be refused with exactly " + c.causes
      + " causes (measured on the shipped revision); observed " + causes + " causes: "
      + [...new Set(gateVerdict(md).map((p) => p.kind))].sort().join(", "));
    // The one-line spellings are refused for the structure the spelling leaves
    // missing, and the three causes below are the whole of that refusal; the LF
    // and CRLF controls are a complete briefing refused only by the fixture's own
    // source rule, and the lone-CR spelling is refused by the gate's own
    // lone-carriage-return.
    if (c.oneLine) {
      const kinds = [...new Set(gateVerdict(md).map((p) => p.kind))].sort();
      for (const kind of ["coverage-note-missing", "missing-section", "no-story-lines"]) {
        assert.ok(kinds.includes(kind), "fixture premise: [" + c.name + "] must carry the SA-25-1 cause " + kind
          + " - its bytes are ONE line to the gate grammar. Kinds: " + kinds.join(", "));
      }
    }
  }

  const failures = [];
  for (const c of mandatory) {
    const md = refusedLines.join(c.sep);
    const run = makeRun(t, "dnb-sa262-", {
      extras: { [join("out", "briefing-" + RUN_DATE + ".md")]: md },
    });
    const upd = runUpdate(run);
    assertVerdictCase(upd, "[" + c.name + "] the run");
    const entry = refusedCaseEntry(c, upd, run);
    if (entry) failures.push(entry);
  }

  // ---------------------------------------------------------------------------
  // ROUTE COVERAGE (fix round 14, F-27-1, sweep 27). The loop above reaches the
  // same fail-open by ONE of the three routes a mandatory break can take into the
  // guard: the break as the WHOLE-DOCUMENT separator (refusedLines.join(sep)).
  // The same fail-open is reachable, with the identical 22-cause refusal, by the
  // break PREFIXED to every heading line and by the break placed INTERIOR to the
  // line the GATES read - immediately before each "## " marker, LF retained.
  // Both were LIVE at 8f155a4 (exit 0, RECORDED, lastBriefingDate advanced) and
  // both are refused at 3308ae9, but neither was in any case, so a later edit
  // that broke one route alone would have sailed through the whole suite (sweep
  // 27 mutation matrix M3a). The two rows below are ADDITIONS: no existing
  // sub-case, premise, assertion or fixture is weakened, renumbered or replaced.
  // ---------------------------------------------------------------------------
  const routes = [
    {
      name: "route PREFIX: U+0085 NEL before EVERY heading line (LF kept between lines)",
      causes: 22,
      md: refusedLines.map((l) => /^#{1,2} /.test(l) ? "\u0085" + l : l).join("\n"),
    },
    {
      name: "route INTERIOR: U+0085 NEL immediately before each \"## \" marker (LF kept)",
      causes: 22,
      md: refusedLines.map((l) => l.startsWith("## ") ? "\u0085" + l : l).join("\n"),
    },
  ];
  for (const c of routes) {
    // PREMISE, the mechanism: the SHARED heading reader does NOT skip a leading
    // U+0085 - it is absent from the ECMAScript WhiteSpace set - so if
    // contentLines() stops splitting on NEL the heading line is unreadable, the
    // guard sees no briefing, and the run RECORDS. That is exactly what 8f155a4
    // did with these bytes (measured: exit 0, lastBriefingDate 2026-10-11 ->
    // 2026-10-12), and what the M3a mutation reproduces at HEAD.
    const h2 = refusedLines.find((l) => l.startsWith("## "));
    assert.equal(readHeading("\u0085" + refusedLines[0]), null, "fixture premise: [" + c.name + "] the shared"
      + " reader must NOT skip a leading U+0085 - that absence is the collapse this route pins");
    assert.equal(readHeading("\u0085" + h2), null, "fixture premise: [" + c.name + "] a \"## \" heading behind a"
      + " leading U+0085 must be unreadable to the shared reader for the same reason");
    // PREMISE, the fixing reader: the NEL split restores the LF reference's own
    // seven "## " sections, so the guard is not blind and the refusal below is
    // the gates' verdict on these bytes.
    const shape = guardShape(c.md);
    assert.equal(shape.headings, 7, "fixture premise: [" + c.name + "] the fixing reader must see the LF"
      + " reference's seven \"## \" sections. Observed: " + JSON.stringify(shape));
    assert.equal(shape.contractSections, 7, "fixture premise: [" + c.name + "] all seven must name a contract"
      + " section, so the refusal below is the gates' and not the guard's blindness. Observed: " + JSON.stringify(shape));
    // PREMISE: the gates refuse these bytes with the measured 22 causes.
    const causes = refusedByVerdict(c.md, "[" + c.name + "] the document");
    assert.equal(causes, c.causes, "fixture premise: [" + c.name + "] must be refused with exactly " + c.causes
      + " causes (measured at fix round 14); observed " + causes + ": "
      + [...new Set(gateVerdict(c.md).map((p) => p.kind))].sort().join(", "));
    const run = makeRun(t, "dnb-sa262-route-", {
      extras: { [join("out", "briefing-" + RUN_DATE + ".md")]: c.md },
    });
    const upd = runUpdate(run);
    assertVerdictCase(upd, "[" + c.name + "] the run");
    const entry = refusedCaseEntry(c, upd, run);
    if (entry) failures.push(entry);
  }
  assert.equal(failures.length, 0, "SA-26-2: Unicode's mandatory line breaks are exactly U+000A LF, U+000B VT,"
    + " U+000C FF, U+000D CR, U+0085 NEL, U+2028 LS and U+2029 PS (LineBreak classes LF, BK, CR, NL). contentLines()"
    + " read only LF, CR, LS and PS, so a refused briefing whose breaks are VT, FF or NEL was ONE line to the guard -"
    + " contentLines() answered 1, titleHeadingBeyondColumns() answered null (the '.' in /^#\\s+(.*)$/ cannot cross"
    + " the separator), no line carried an H2 - and the run was RECORDED with lastBriefingDate advanced on bytes"
    + " gateVerdict() refuses with 8 causes, the identical row SA-25-1 recorded. The GUARD must read them; the GATES"
    + " name no kind for them (they are not CommonMark line endings) and lineEndingProblems() is unchanged. The last"
    + " two cases are the ROUTE-COVERAGE additions (fix round 14, F-27-1): the same fail-open reached by a NEL"
    + " prefixed to every heading line and by a NEL interior to the line the gates read, both with the identical"
    + " 22-cause refusal. "
    + failures.length + " of " + (mandatory.length + routes.length) + " case(s) did not hold:\n\n" + failures.join("\n\n"));
});

test("SA-26-2 [boundary]: the six characters that are NOT line breaks stay RECORDED, exactly as before", (t) => {
  const refused = refusedBriefing();
  refusedByVerdict(refused, "the refused fixture");
  const refusedLines = refused.split("\n");

  // The ratified floor's boundary, pinned BY MEASUREMENT so it is not re-opened:
  // none of these is a line break in any standard (Unicode LineBreak GL, ZW, WJ
  // and BA respectively). Every consumer of the shared grammar - guard, gates,
  // renderer and indexer - sees ONE line, so such a document genuinely is not
  // briefing-shaped and the run records. This is the accepted price, not a defect.
  const notBreaks = [
    { name: "U+200B ZWSP (ZW)", sep: "\u200b" },
    { name: "U+2060 WJ (WJ)", sep: "\u2060" },
    { name: "U+00A0 NBSP (GL)", sep: "\u00a0" },
    { name: "U+3000 IDEOGRAPHIC SPACE (BA)", sep: "\u3000" },
    { name: "U+180E MONGOLIAN VOWEL SEPARATOR (GL)", sep: "\u180e" },
    { name: "U+FEFF ZWNBSP mid-document", sep: "\ufeff" },
  ];

  const failures = [];
  for (const c of notBreaks) {
    const md = refusedLines.join(c.sep);
    // PREMISE, the mechanism, still true after round 13: ONE line to the fixing
    // reader, because no mandatory break is present.
    assert.equal(contentLines(md).length, 1, "fixture premise: [" + c.name + "] must still be ONE content line to"
      + " the guard's reader - it carries no mandatory line break");
    assert.equal(md.split(/\r\n|\r|\n|\u2028|\u2029|\u000b|\u000c|\u0085/).length, 1,
      "fixture premise: [" + c.name + "] must be ONE line to the gates' own split as well");
    const causes = refusedByVerdict(md, "[" + c.name + "] the document");
    assert.equal(causes, 8, "fixture premise: [" + c.name + "] must be refused with the same 8 causes");
    const run = makeRun(t, "dnb-sa262b-", {
      extras: { [join("out", "briefing-" + RUN_DATE + ".md")]: md },
    });
    const upd = runUpdate(run);
    assertVerdictCase(upd, "[" + c.name + "] the run");
    const entry = recordedCaseEntry(c, upd, run);
    if (entry) failures.push(entry);
  }
  assert.equal(failures.length, 0, "THE RATIFIED FLOOR'S BOUNDARY, pinned deliberately. U+200B, U+2060, U+00A0,"
    + " U+3000, U+180E and U+FEFF are NOT line breaks - Unicode's LineBreak property gives them GL, ZW, WJ and BA - so"
    + " a document whose only separators are one of them is ONE line to the guard, to both gates, to the renderer and"
    + " to the indexer alike, and a one-line document is not briefing-shaped. Recording such a run is the accepted"
    + " price of the floor, not a fail-open: the measurement (sweep 26 sep-probe.mjs, re-run for round 13) shows the"
    + " identical row before and after the round-13 extension of contentLines() to VT/FF/NEL. This pin exists so the"
    + " next reader does not re-open them; it must not be read as a defect pin. "
    + failures.length + " of " + notBreaks.length + " case(s) did not hold:\n\n" + failures.join("\n\n"));
});

// ===========================================================================
// SA-26-1 [MEDIUM, coverage] (sweep 26) - the TITLED shape test's SECOND
// disjunct. update-state.mjs:220 is
//
//     return contractSections >= 1 || sections.length >= 2;
//
// for a document that HAS a title. Every pre-existing pin that reaches the
// titled branch keeps a contract section heading first (the F-24-2 fixture keeps
// \"## Top stories\" and \"## Market snapshot\"), so \"contractSections >= 1\" always
// decides and \"sections.length >= 2\" is NEVER exercised. Measured by sweep 26:
// raising JUST that disjunct to \">= 3\" leaves the 542-test suite GREEN (exit 0,
// no red) while a gate-refused titled document with exactly two NON-contract
// \"## \" headings is RECORDED with the date advanced.
//
// The case below is the one shape no shipped pin contained: the refused
// fixture's H1 kept, EVERY contract \"## \" heading demoted to \"### \", and exactly
// two non-contract \"## \" headings inserted. contractSections is 0 and sections
// is 2, so the second disjunct is the ONLY path that can read the document - and
// the gates refuse the same bytes with 31 causes (sweep 26 §2.3). It is an
// ADDITION: no existing case, assertion or fixture is touched.
// ===========================================================================

test("SA-26-1 [MEDIUM, coverage]: the titled branch reads a document with TWO counted NON-contract sections and no contract section at all", (t) => {
  const refused = refusedBriefing();
  refusedByVerdict(refused, "the refused fixture");
  const title = refused.split("\n")[0];
  // EVERY contract "## " heading demoted, so contractSections is 0 and the
  // recognised-name half of the shape test cannot decide.
  const demoted = refused.split("\n")
    .map((line) => (line.startsWith("## ") ? line.replace(/^## /, "### ") : line)).join("\n");
  const h2 = (refused.match(/^## /gm) || []).length;
  assert.equal(h2, 7, "fixture premise: the refused fixture must carry seven \"## \" headings, because this pin demotes"
    + " ALL of them so no contract section heading is left");
  // Two section headings that are NOT contract names, in the place the H1 gave up.
  const body = demoted.split("\n").slice(1).join("\n");
  const md = [title, "## Alpha", "## Beta", body].join("\n");

  const shape = guardShape(md);
  assert.equal(shape.headings, 2, "fixture premise: the document must carry exactly two counted \"## \" headings, so"
    + " the title-less floor of 3 CANNOT be the path that reads it. Observed: " + JSON.stringify(shape));
  assert.equal(shape.contractSections, 0, "fixture premise: NEITHER kept heading may be a contract section name, so"
    + " the titled branch's \"contractSections >= 1\" disjunct cannot decide and \"sections.length >= 2\" is the only"
    + " disjunct that can. Observed: " + JSON.stringify(shape));
  const causes = gateVerdict(md);
  assert.ok(causes.length > 0, "fixture premise: the document must be REFUSED by gateVerdict(), so recording it below"
    + " is a fail-open. Kinds: " + [...new Set(causes.map((c) => c.kind))].join(", "));
  // MEASURED by sweep 26 §2.3 and re-measured by the round-13 ITEM 1 probe on the
  // shipped revision: this exact shape carries 31 causes. The count is a property
  // of the shipped example, so this equality is the tripwire that fires if
  // examples/sample-briefing.md changes under the fixture.
  assert.equal(causes.length, 31, "fixture premise: the two-non-contract-heading document must be heavily refused"
    + " (measured 31 causes on the shipped revision). Kinds: "
    + [...new Set(causes.map((c) => c.kind))].sort().join(", "));

  const run = makeRun(t, "dnb-sa261-", {
    extras: { [join("out", "briefing-" + RUN_DATE + ".md")]: md },
  });
  const upd = runUpdate(run);
  assertVerdictCase(upd, "[title + two NON-contract \"## \" headings] the run");
  const entry = refusedCaseEntry({ name: "title + two NON-contract \"## \" headings" }, upd, run);
  assert.equal(entry, null, "SA-26-1: the titled shape test is \"contractSections >= 1 || sections.length >= 2\""
    + " (update-state.mjs:220). A titled document with TWO counted \"## \" headings that are not contract section"
    + " names carries NO contract section, so ONLY the second disjunct can read it - and the gates refuse the same"
    + " bytes with 31 causes, so a recorded run here is a live fail-open. Sweep 26 measured that raising that one"
    + " disjunct to \">= 3\" left the whole 542-test suite GREEN (mutation M7) while this document was RECORDED with"
    + " lastBriefingDate advanced, because every existing titled-branch fixture keeps a contract heading first and the"
    + " first disjunct always decided. reference/output-contract.md and the comment at update-state.mjs:98-142 state"
    + " both disjuncts.\n" + (entry || ""));
});

// ===========================================================================
// RATIFIED TITLED THRESHOLD [boundary] (fix round 16, sweep 28 finding F-28-1).
// The TITLED branch of the record guard's shape test reads a document when
//
//     return contractSections >= 1 || sections.length >= 2;   // update-state.mjs:220
//
// so its counted-heading threshold is 2 - deliberately ONE BELOW the title-less
// floor of 3. The title is itself evidence that the document means to be a
// briefing, and a threshold of 1 would refuse every stray Markdown carrying an
// H1 and a single "## " heading. The orchestrator RATIFIED that boundary
// (hardening-report-2026-10-11.md addendum; .hardening/progress.md:1416), and
// this pin freezes the LOWER side of that threshold: raising it reddens the two
// rows below, and RAISING the count is not the only way to move the boundary.
// The round-16 wording claimed the pin froze the boundary in EITHER direction;
// sweep 29 (findings C1 and C2) disproved that on BOTH sides - deleting the
// OTHER disjunct, and narrowing the comparison from ">= 2" to "=== 2", each left
// the whole suite GREEN. Both are closed by SA-29-1 and SA-29-2 below, whose
// measured red lists are recorded in the round-17 header note.
//
// MEASURED on the shipped revision (the 29 / 30 / 31 cause counts come from the
// IN-PROCESS gateVerdict(), called by probe-titled-threshold.mjs, whose output is
// out-probe-titled.txt; they are not the output of any CLI command):
//   TITLED, 0 counted "## " headings        RECORDED, 29 gate causes
//   TITLED, 1 counted NON-contract "## "    RECORDED, 30 gate causes
//   TITLED, 2 counted NON-contract "## "    REFUSED,  31 gate causes  <- SA-26-1
//
// A FROZEN RATIFIED BOUNDARY pin, NOT a defect pin: no shipped revision is red
// here and it must not be read as evidence that one was. It is RED only under a
// mutation of the threshold on a COPY (raw TAP .hardening/fix-round-16/, and
// re-measured for fix round 17 in .hardening/fix-round-17/tap-verify-L0.txt and
// tap-verify-L1.txt):
//   L1  "sections.length >= 2" -> ">= 1"   the ONE-heading row reddens
//   L0  "sections.length >= 2" -> ">= 0"   BOTH new rows redden, AND the
//                                          pre-existing SA-26-2 [boundary] pin
//                                          reddens with them (2 fails, 547 pass)
// ===========================================================================

test("RATIFIED TITLED THRESHOLD [boundary]: a TITLED document records with 0 counted \"## \" headings and with exactly ONE non-contract heading (the two-heading refusal is SA-26-1)", (t) => {
  const refused = refusedBriefing();
  refusedByVerdict(refused, "the refused fixture");
  const title = refused.split("\n")[0];
  // EVERY contract "## " heading demoted, so contractSections is 0 and the
  // recognised-name half of the shape test cannot decide.
  const demoted = refused.split("\n")
    .map((line) => (line.startsWith("## ") ? line.replace(/^## /, "### ") : line)).join("\n");
  const h2 = (refused.match(/^## /gm) || []).length;
  assert.equal(h2, 7, "fixture premise: the refused fixture must carry seven \"## \" headings, because this pin"
    + " demotes ALL of them so no contract section heading is left");
  const body = demoted.split("\n").slice(1).join("\n");

  const cases = [
    { name: "TITLED, 0 counted \"## \" headings (every \"## \" demoted, H1 kept)",
      md: [title, body].join("\n"), headings: 0, causes: 29 },
    { name: "TITLED, exactly 1 counted NON-contract \"## \" heading",
      md: [title, "## Alpha", body].join("\n"), headings: 1, causes: 30 },
  ];

  const failures = [];
  for (const c of cases) {
    const shape = guardShape(c.md);
    assert.equal(shape.headings, c.headings, "fixture premise: [" + c.name + "] must carry exactly " + c.headings
      + " counted \"## \" headings, so it sits on the side of the titled threshold of 2 that the case claims."
      + " Observed: " + JSON.stringify(shape));
    assert.equal(shape.contractSections, 0, "fixture premise: [" + c.name + "] must carry NO contract section name, so"
      + " \"contractSections >= 1\" cannot decide and the counted-heading threshold is the only disjunct that could"
      + " read it. Observed: " + JSON.stringify(shape));
    const causes = refusedByVerdict(c.md, "[" + c.name + "] the document");
    // The count is a property of the shipped example, so this equality is the
    // tripwire that fires if examples/sample-briefing.md changes under the fixture.
    assert.equal(causes, c.causes, "fixture premise: [" + c.name + "] must carry the measured " + c.causes
      + " gate causes (the two-heading row SA-26-1 pins carries 31). Kinds: "
      + [...new Set(gateVerdict(c.md).map((p) => p.kind))].sort().join(", "));
    const run = makeRun(t, "dnb-rtt-", {
      extras: { [join("out", "briefing-" + RUN_DATE + ".md")]: c.md },
    });
    const upd = runUpdate(run);
    assertVerdictCase(upd, "[" + c.name + "] the run");
    const entry = recordedCaseEntry(c, upd, run);
    if (entry) failures.push(entry + "\n  gate causes: " + causes);
  }
  assert.equal(failures.length, 0, "THE TITLED THRESHOLD OF 2 IS RATIFIED, and these rows are its LOWER boundary."
    + " A TITLED document with zero counted \"## \" headings, or with exactly one non-contract \"## \" heading, sits"
    + " BELOW the two counted headings the titled branch requires, so it is not the run's document and the run RECORDS"
    + " with the gates' 29 / 30 causes. That is the accepted price of the threshold - a lower one would refuse every"
    + " stray Markdown carrying an H1 and a single \"## \" heading - and NOT a fail-open. The boundary's upper edge"
    + " (TWO such headings -> REFUSED with 31 causes) is pinned by SA-26-1 above. This pin freezes the LOWER side of"
    + " the threshold only: raising it (>= 3) reddens SA-26-1, and lowering it (>= 1, >= 0) reddens the rows here. The"
    + " UPPER side and the OTHER disjunct were unpinned until fix round 17 measured both fails - widening reads the"
    + " document SA-29-2 pins, and deleting \"|| contractSections >= 1\" reads the one SA-29-1 pins. "
    + failures.length + " of " + cases.length + " case(s) did not hold:\n\n" + failures.join("\n\n"));
});

// ===========================================================================
// THE RATIFIED FLOOR AND ITS SHADOW - pinned deliberately, not by accident.
// A title-less document with fewer than three counted "## " sections is NOT the
// run's document and is RECORDED, however those sections went missing; with
// exactly three it IS read and the gates' refusal governs. This is the accepted
// price (fix-round-9/10 mandates), not a defect to patch.
// ===========================================================================

test("RATIFIED FLOOR [boundary]: a title-less document records with 0 and with 2 counted sections, and is refused with exactly 3", (t) => {
  const refused = refusedBriefing();
  refusedByVerdict(refused, "the refused fixture");

  const cases = [
    { name: "title-less, 0 counted sections (every \"## \" line deleted)", md: withoutTitle(deleteH2(refused)),
      headings: 0, expect: 0 },
    { name: "title-less, exactly 2 counted sections", md: withoutTitle(demoteAfter(refused, 2)),
      headings: 2, expect: 0 },
    { name: "title-less, exactly 3 counted sections", md: withoutTitle(demoteAfter(refused, 3)),
      headings: 3, expect: 2 },
  ];

  const failures = [];
  for (const c of cases) {
    const causes = refusedByVerdict(c.md, "[" + c.name + "] the document");
    const shape = guardShape(c.md);
    assert.equal(shape.headings, c.headings, "fixture premise: [" + c.name + "] must carry exactly " + c.headings
      + " counted \"## \" headings, so it sits on the side of the floor of 3 that the case claims. Observed: "
      + JSON.stringify(shape) + "\n" + c.md.slice(0, 200));
    const run = makeRun(t, "dnb-f24-floor-", {
      extras: { [join("out", "briefing-" + RUN_DATE + ".md")]: c.md },
    });
    const upd = runUpdate(run);
    assertVerdictCase(upd, "[" + c.name + "] the run");
    const entry = c.expect === 2 ? refusedCaseEntry(c, upd, run) : recordedCaseEntry(c, upd, run);
    if (entry) failures.push(entry + "\n  gate causes: " + causes);
  }
  assert.equal(failures.length, 0, "THE FLOOR OF 3 IS RATIFIED: a title-less document with fewer than three"
    + " counted \"## \" sections is not the run's document and the run RECORDS (the accepted price), and with exactly"
    + " three it is read so the gates' refusal governs. This pin exists so the boundary cannot drift silently in"
    + " either direction while F-24-1 and F-24-2 are fixed. "
    + failures.length + " of " + cases.length + " case(s) did not hold:\n\n" + failures.join("\n\n"));
});

// ===========================================================================
// THE TITLED BRANCH'S TWO DISJUNCTS AND BOTH SIDES OF ITS COMPARISON - each
// pinned so it is individually decisive. The branch is
//
//     return contractSections >= 1 || sections.length >= 2;   // update-state.mjs:220
//
// Every TITLED fixture this suite carried before fix round 17 satisfied BOTH
// disjuncts at once (a contract "## " heading AND at least two counted "## "
// headings), so neither disjunct could be shown to be the one that read the
// document, and the comparison's upper side was never exercised. Sweep 29
// measured the consequence on the 547-test baseline: deleting the first
// disjunct entirely (mutation X1 -> "return sections.length >= 2;") left the
// suite 547/547 GREEN, and changing the comparison to equality (mutation X5 ->
// "sections.length === 2") left it 547/547 GREEN as well, while each mutation
// RECORDED a gate-refused document (exit 0, lastBriefingDate 2026-10-11 ->
// 2026-10-12) that the shipped revision refused at exit 2.
//
// The two cases below are the shapes neither mutation can survive. MEASURED
// sequentially on copies of this revision in .hardening/fix-round-17/, whole
// suite each time (raw TAP tap-pristine-round17.txt, tap-X1-round17.txt,
// tap-X5-round17.txt):
//   X1 "return sections.length >= 2;"        -> SA-29-1 red (549 tests, 548
//                                               pass, 1 fail), SA-29-2 green
//   X5 "contractSections >= 1 || sections.length === 2;"
//                                            -> SA-29-2 red (549 tests, 548
//                                               pass, 1 fail), SA-29-1 green
//   M8 "return contractSections >= 1;"       -> SA-29-2 red together with SA-26-1
//                                               (549 tests, 547 pass, 2 fail)
// The round-17 revision was GREEN on both rows (tap-verify-pristine.txt: 549
// tests, 549 pass, 0 fail - that file measures the ROUND-17 revision; the
// counts at the revision that ships today are in the X1/X5 paragraph above).
// ===========================================================================

test("SA-29-1 [MEDIUM, coverage]: a TITLED, gate-refused document with exactly ONE counted \"## \" heading, and it NAMES a contract section, must not be recorded", (t) => {
  const refused = refusedBriefing();
  refusedByVerdict(refused, "the refused fixture");
  const title = refused.split("\n")[0];
  // EVERY contract "## " heading of the fixture demoted, so the document's only
  // counted heading is the one this case adds.
  const demoted = refused.split("\n")
    .map((line) => (line.startsWith("## ") ? line.replace(/^## /, "### ") : line)).join("\n");
  const h2 = (refused.match(/^## /gm) || []).length;
  assert.equal(h2, 7, "fixture premise: the refused fixture must carry seven \"## \" headings, because this pin"
    + " demotes ALL of them so the only counted heading left is the contract one this case adds");
  const body = demoted.split("\n").slice(1).join("\n");
  // The trailing Sources line is the refusal route's own line (the one
  // refusedBriefing() rewrote), so this document reproduces the shape sweep 29
  // measured at 39 causes: one counted contract heading AND a duplicate outlet
  // citation.
  const sourcesTail = "- \u5149\u660e\u7f51 - https://totally.example/other";
  const md = [title, "## Sources", body, sourcesTail].join("\n");

  const shape = guardShape(md);
  assert.equal(shape.headings, 1, "fixture premise: the document must carry exactly ONE counted \"## \" heading, so"
    + " \"sections.length >= 2\" CANNOT decide and \"contractSections >= 1\" is the only disjunct that can read it."
    + " Observed: " + JSON.stringify(shape));
  assert.equal(shape.contractSections, 1, "fixture premise: that single heading must be a RECOGNISED contract section"
    + " name (\"Sources\"), so the first disjunct decides it. Observed: " + JSON.stringify(shape));
  const causes = gateVerdict(md);
  assert.ok(causes.length > 0, "fixture premise: the document must be REFUSED by gateVerdict(), so recording it below"
    + " is a fail-open. Kinds: " + [...new Set(causes.map((c) => c.kind))].join(", "));
  // MEASURED on the shipped revision with .hardening/fix-round-17/probe-causes.mjs:
  // this exact shape carries 39 causes. The count is a property of the shipped
  // example, so this equality is the tripwire that fires if
  // examples/sample-briefing.md changes under the fixture.
  assert.equal(causes.length, 39, "fixture premise: the one-contract-heading document must be heavily refused"
    + " (measured 39 causes on the shipped revision). Kinds: "
    + [...new Set(causes.map((c) => c.kind))].sort().join(", "));

  const run = makeRun(t, "dnb-sa291-", {
    extras: { [join("out", "briefing-" + RUN_DATE + ".md")]: md },
  });
  const upd = runUpdate(run);
  assertVerdictCase(upd, "[title + ONE contract \"## \" heading] the run");
  const entry = refusedCaseEntry({ name: "title + ONE contract \"## \" heading" }, upd, run);
  assert.equal(entry, null, "SA-29-1: the titled shape test is \"contractSections >= 1 || sections.length >= 2\""
    + " (update-state.mjs:220). A titled document whose ONLY counted \"## \" heading is a contract section name"
    + " carries ONE section, so ONLY the FIRST disjunct can read it - and the gates refuse the same bytes with"
    + " 39 causes, so a recorded run here is a live fail-open. Measured by sweep 29 (finding C1) and re-measured in"
    + " .hardening/fix-round-17/: deleting \"|| contractSections >= 1\" from that line left the whole 547-test"
    + " suite GREEN while this document was RECORDED with lastBriefingDate advanced. Every earlier TITLED fixture"
    + " kept a contract heading AND two counted headings at once, so the two disjuncts were indistinguishable."
    + "\n" + (entry || ""));
});

test("SA-29-2 [LOW, coverage]: a TITLED, gate-refused document with 0 contract-section headings and THREE counted non-contract \"## \" headings must not be recorded", (t) => {
  const refused = refusedBriefing();
  refusedByVerdict(refused, "the refused fixture");
  const title = refused.split("\n")[0];
  // EVERY contract "## " heading demoted, so the document carries no contract
  // section name at all and the first disjunct cannot decide.
  const demoted = refused.split("\n")
    .map((line) => (line.startsWith("## ") ? line.replace(/^## /, "### ") : line)).join("\n");
  const h2 = (refused.match(/^## /gm) || []).length;
  assert.equal(h2, 7, "fixture premise: the refused fixture must carry seven \"## \" headings, because this pin"
    + " demotes ALL of them so no contract section heading is left");
  const body = demoted.split("\n").slice(1).join("\n");
  const md = [title, "## Alpha", "## Beta", "## Gamma", body].join("\n");

  const shape = guardShape(md);
  assert.equal(shape.headings, 3, "fixture premise: the document must carry exactly THREE counted \"## \" headings,"
    + " which is ABOVE the titled threshold of 2 and BELOW the title-less floor's read side - so only the second"
    + " disjunct, read as an at-least comparison, can decide it. Observed: " + JSON.stringify(shape));
  assert.equal(shape.contractSections, 0, "fixture premise: NONE of the three headings may be a contract section"
    + " name, so \"contractSections >= 1\" cannot decide and the counted-heading comparison is the only disjunct that"
    + " can. Observed: " + JSON.stringify(shape));
  const causes = gateVerdict(md);
  assert.ok(causes.length > 0, "fixture premise: the document must be REFUSED by gateVerdict(), so recording it below"
    + " is a fail-open. Kinds: " + [...new Set(causes.map((c) => c.kind))].join(", "));
  // MEASURED on the shipped revision with .hardening/fix-round-17/probe-causes.mjs:
  // this exact shape carries 32 causes (SA-26-1's two-heading row carries 31).
  assert.equal(causes.length, 32, "fixture premise: the three-non-contract-heading document must be heavily refused"
    + " (measured 32 causes on the shipped revision). Kinds: "
    + [...new Set(causes.map((c) => c.kind))].sort().join(", "));

  const run = makeRun(t, "dnb-sa292-", {
    extras: { [join("out", "briefing-" + RUN_DATE + ".md")]: md },
  });
  const upd = runUpdate(run);
  assertVerdictCase(upd, "[title + THREE NON-contract \"## \" headings] the run");
  const entry = refusedCaseEntry({ name: "title + THREE NON-contract \"## \" headings" }, upd, run);
  assert.equal(entry, null, "SA-29-2: the titled shape test is \"contractSections >= 1 || sections.length >= 2\""
    + " (update-state.mjs:220). A titled document with THREE counted non-contract headings and no contract section"
    + " carries zero contract sections, so the second disjunct is the only path that can read it - and the gates"
    + " refuse the same bytes with 32 causes, so a recorded run here is a live fail-open. Measured by sweep 29"
    + " (finding C2) and re-measured in .hardening/fix-round-17/: narrowing that comparison to \"sections.length"
    + " === 2\" left the whole 547-test suite GREEN while this document was RECORDED with lastBriefingDate"
    + " advanced. SA-26-1 freezes the threshold's lower edge, SA-29-2 its upper."
    + "\n" + (entry || ""));
});

test("RATIFIED DEMOTION [boundary]: a title-less document whose seven \"## \" headings were demoted to \"### \" records with 29 causes", (t) => {
  const refused = refusedBriefing();
  refusedByVerdict(refused, "the refused fixture");
  const demoted = withoutTitle(demoteAfter(refused, 0));
  const h2Count = (refused.match(/^## /gm) || []).length;
  assert.equal(h2Count, 7, "fixture premise: the refused fixture must carry seven \"## \" headings, because this pin"
    + " says ALL of them are demoted");
  const causes = gateVerdict(demoted);
  // MEASURED at 7e166cb and after the fix: the same fixture gives 29 causes. The
  // count is a property of the shipped example, so this equality is the tripwire
  // that fires if examples/sample-briefing.md changes under the fixture.
  assert.equal(causes.length, 29, "fixture premise: the demoted document must be heavily refused - measured 29 gate"
    + " causes - so recording it is the ratified price and not a clean run. Kinds: "
    + [...new Set(causes.map((p) => p.kind))].sort().join(", "));
  const shape = guardShape(demoted);
  assert.equal(shape.headings, 0, "fixture premise: a \"### \" heading is not a counted section heading, so the"
    + " demoted document must carry ZERO counted sections. Observed: " + JSON.stringify(shape));

  const run = makeRun(t, "dnb-f24-demoted-", {
    extras: { [join("out", "briefing-" + RUN_DATE + ".md")]: demoted },
  });
  const upd = runUpdate(run);
  assertVerdictCase(upd, "[the demoted document] the run");
  const entry = recordedCaseEntry({ name: "title-less, all seven \"## \" demoted to \"### \"" }, upd, run);
  assert.equal(entry, null, "A RATIFIED BOUNDARY, not a defect: counting a \"### \" heading as a briefing section"
    + " would make every stray README's subheadings a refusal, so a title-less document whose headings were demoted"
    + " out of the \"## \" vocabulary records with the gates' 29 causes. This pin freezes that boundary so a later"
    + " fix cannot change it by accident.\n" + (entry || ""));
});

// ===========================================================================
// SA-30-1 [MEDIUM, coverage] (sweep 30) - THE NAME SET THE FIRST DISJUNCT READS.
//
// isBriefingDocument() counts a document's contract sections by asking
//
//     CONTRACT_SECTION_NAMES.has(text.split("/")[0].trim().toLowerCase())
//
// so the titled branch's FIRST disjunct ("contractSections >= 1") is only as
// wide as that Set. Round 17's SA-29-1 pins the DISJUNCT, but its one counted
// heading is "## Sources", which the Set keeps under any plausible narrowing of
// the names around it. Sweep 30 (SA-30-1) narrowed the Set to sources/\u6765\u6e90 and left the
// whole 549-test suite GREEN while a TITLED, gate-refused document whose ONLY
// counted "## " heading was "## Market snapshot" or "## Coverage note" was
// RECORDED (exit 0, lastBriefingDate advanced) where the shipped revision
// refuses at exit 2. That is the same fail-open class as sweep 29's X1, reached
// through the NAME SET instead of by deleting a disjunct.
//
// The cases below enumerate the Set's members FROM THE SOURCE AT HEAD
// (scripts/update-state.mjs:244-247), one case per member, each a TITLED
// document BOTH gates refuse whose ONLY counted "## " heading names that
// member. The name list is HARD-CODED in this file and nothing is imported from
// the script: the Set is restated above as CONTRACT_SECTION_NAMES (the
// guardShape() fixture-premise copy), so this file still LOADS unchanged on
// 7e166cb and every case is decided by the SHIPPED CLI. The heading spelling is
// the contract's own: the seven English members use the contract's
// "English / Chinese" heading (so the guard's split("/")[0] key is exercised),
// and the seven Chinese members use the bare Chinese name.
//
// NO shipped revision is red here: the 14-member Set is correct at this
// revision AND on the unfixed 7e166cb tree (verify-7f7fab2 observation O3;
// re-derived for THIS file at the revision below), so these rows are FROZEN
// NARROWING TRIPWIRES - they must not be read as evidence that a defect once
// shipped, exactly like RATIFIED FLOOR / RATIFIED TITLED THRESHOLD.
//
// MEASURED sequentially, at THE REVISION THIS ROUND COMMITS and with briefings/
// PRESENT, one mutation and one whole-suite run at a time at
// --test-concurrency=1. Raw TAP .hardening/fix-round-21/log/; the runner is
//   .hardening/fix-round-21/drive21.mjs mutations-sa301.json
// which applies each mutation to a FRESH copy of the committed tree and runs, in it,
//   node --test --test-concurrency=1 --test-reporter=tap
// The round-19 numbers this block used to carry were left as UNSUBSTITUTED
// template placeholders (four runs of two at-signs, for the shipped revision,
// the Z1 row count, the Z1 row list and the per-member row) - the defect round
// 20 repairs. The numbers below are re-derived at THIS revision, and the
// commands that produced them are the ones printed here:
//   shipped revision                       635 tests, 635 pass, 0 fail,
//                                          exit 0 (.hardening/fix-round-21/
//                                          log/SUITE-FINAL-A.tap AND -B.tap,
//                                          two consecutive whole-suite runs;
//                                          this file alone is 92 tests, 92
//                                          pass, 0 fail - log/F24-ONLY.tap)
//
//   THE 635/635/0 ABOVE IS AN ENVIRONMENT-DEPENDENT ROW, and the round-23
//   sweep (sweep 35, .hardening/adversarial/sweep35/REPORT.md section 4) plus
//   round 23's own baseline both measured its SIBLING. On a copy of THIS tree
//   that has no LIVE FIXTURE HTTP SERVER on 127.0.0.1:18501, the same command
//   measures
//     635 tests, 633 pass, 2 FAIL, exit 1
//   (.hardening/fix-round-23/log/BASELINE-SUITE.tap, round 23; and
//   .hardening/adversarial/sweep35/log/FULL-BASELINE.tap, sweep 35, which
//   measured the same 635/633/2 in 152.6 s). The two reds are ALWAYS the same
//   two rows - tests/truncation.test.mjs:62 ('a body that ended early is not
//   ok:true (i12)') and :79 ('a complete response is still ok (i12 control)') -
//   and both NEED that server: they fail with 'curl exit 7 (failed to connect)',
//   'attempts 8'. So this is a PAIR OF ROWS OF THE ENVIRONMENT, not a behaviour
//   finding: the same 635 tests pass both rows when the fixture server is up,
//   and NOTHING is weakened or skipped for the pair - both rows are ordinary
//   tests, they are still collected, and their result is reported as measured.
//   Round 23's two consecutive full runs both have the server up; on the round-23
//   revision (which adds 24 cases to THIS file) they measured
//     659 tests, 659 pass, 0 fail, exit 0
//   (log/SUITE-A.tap and log/SUITE-B.tap, one after the other, on hash-verified
//   bytes). The 635/635/0 two rows above are the ROUND-21 revision's own run.
//   Z1 (the Set keeps only sources and 来源) 635 tests, 571 pass, 64 FAIL, exit 1
//                                          (log/SA301-Z1-keep-sources-only.tap)
//                                          TWELVE of those failures are SA-30-1
//                                          rows, keyed:
//                                            top stories, 今日要闻, global,
//                                            china, 中国, watchlist,
//                                            持续关注, 观察, market snapshot,
//                                            市场快照, coverage note, 覆盖说明
//                                          (the two sources/来源 rows stay
//                                          GREEN, which is what makes the row
//                                          set the Set's own member list and
//                                          not a count), plus SA-29-1 and the
//                                          52 reference/-home/-corpus rows
//                                          that read the delivered fixtures.
//   remove ANY single member (shown here
//     with sources removed)                635 tests, 633 pass, 2 FAIL, exit 1
//                                          (log/SA301-PERNAME-drop-sources.tap)
//                                          ONE of the failures is an SA-30-1
//                                          row - the row for the member removed
//                                          ('sources' named in the message) -
//                                          and the other is SA-29-1, whose
//                                          heading is also 'Sources'.
// The 52 non-SA-30-1 rows in the Z1 run are the SAME fixtures the unmutated
// suite exercises, red here because THIS round's runner mutates a copy in place
// and those rows read fixtures outside it; they are NOT caused by the Set. The
// two counts that matter are the 12 named rows and the 1 per-member row.
// ===========================================================================

const SA_30_1_CASES = [
  { key: "top stories", heading: "Top stories / \u4eca\u65e5\u8981\u95fb", causes: 27 },
  { key: "\u4eca\u65e5\u8981\u95fb", heading: "\u4eca\u65e5\u8981\u95fb", causes: 27 },
  { key: "global", heading: "Global", causes: 20 },
  { key: "china", heading: "China / \u4e2d\u56fd", causes: 20 },
  { key: "\u4e2d\u56fd", heading: "\u4e2d\u56fd", causes: 20 },
  { key: "watchlist", heading: "Watchlist / \u6301\u7eed\u5173\u6ce8", causes: 27 },
  { key: "\u6301\u7eed\u5173\u6ce8", heading: "\u6301\u7eed\u5173\u6ce8", causes: 27 },
  { key: "\u89c2\u5bdf", heading: "\u89c2\u5bdf", causes: 27 },
  { key: "market snapshot", heading: "Market snapshot / \u5e02\u573a\u5feb\u7167", causes: 38 },
  { key: "\u5e02\u573a\u5feb\u7167", heading: "\u5e02\u573a\u5feb\u7167", causes: 38 },
  { key: "coverage note", heading: "Coverage note / \u8986\u76d6\u8bf4\u660e", causes: 65 },
  { key: "\u8986\u76d6\u8bf4\u660e", heading: "\u8986\u76d6\u8bf4\u660e", causes: 65 },
  { key: "sources", heading: "Sources / \u6765\u6e90", causes: 39 },
  { key: "\u6765\u6e90", heading: "\u6765\u6e90", causes: 39 },
];

for (const c of SA_30_1_CASES) {
  test("SA-30-1 [MEDIUM, coverage]: a TITLED, gate-refused document whose ONLY counted \"## \" heading NAMES the contract section \"" + c.key + "\" must not be recorded", (t) => {
    const refused = refusedBriefing();
    refusedByVerdict(refused, "the refused fixture");
    const title = refused.split("\n")[0];
    assert.match(title, /^# /, "fixture premise: the fixture must still carry its H1, so the TITLED branch is the one under test");
    const h2 = (refused.match(/^## /gm) || []).length;
    assert.equal(h2, 7, "fixture premise: the refused fixture must carry seven \"## \" headings, because this pin"
      + " demotes ALL of them so the only counted heading left is the member this case adds");
    const demoted = refused.split("\n")
      .map((line) => (line.startsWith("## ") ? line.replace(/^## /, "### ") : line)).join("\n");
    const body = demoted.split("\n").slice(1).join("\n");
    const sourcesTail = "- \u5149\u660e\u7f51 - https://totally.example/other";
    const md = [title, "## " + c.heading, body, sourcesTail].join("\n");
    assert.equal(c.heading.split("/")[0].trim().toLowerCase(), c.key, "fixture premise: the heading must normalise to"
      + " the Set member this case pins, through the guard's own split(\"/\")[0].trim().toLowerCase() rule");
    const shape = guardShape(md);
    assert.equal(shape.headings, 1, "fixture premise: the document must carry exactly ONE counted \"## \" heading, so"
      + " \"sections.length >= 2\" CANNOT decide and \"contractSections >= 1\" is the only disjunct that can read it."
      + " Observed: " + JSON.stringify(shape));
    assert.equal(shape.contractSections, 1, "fixture premise: that single heading must be the RECOGNISED contract"
      + " section name \"" + c.key + "\", so the first disjunct decides it. Observed: " + JSON.stringify(shape));
    const causes = gateVerdict(md);
    // MEASURED on the shipped revision with .hardening/fix-round-18/probe-causes.mjs:
    // this shape carries exactly c.causes. The count is a property of the shipped
    // example, so this equality is the tripwire that fires if
    // examples/sample-briefing.md changes under the fixture.
    assert.equal(causes.length, c.causes, "fixture premise: the document must be REFUSED by gateVerdict() with the"
      + " count measured on the shipped revision (sweep 30 measured Market snapshot at 38 and Coverage note at 65), so"
      + " recording it below is a fail-open. Kinds: " + [...new Set(causes.map((x) => x.kind))].sort().join(", "));
    const run = makeRun(t, "dnb-sa301-", {
      extras: { [join("out", "briefing-" + RUN_DATE + ".md")]: md },
    });
    const upd = runUpdate(run);
    assertVerdictCase(upd, "[" + c.key + "] the run");
    const entry = refusedCaseEntry({ name: c.key }, upd, run);
    assert.equal(entry, null, "SA-30-1: the record guard's candidacy test reads the named member through"
      + " CONTRACT_SECTION_NAMES (update-state.mjs:244-247 and :183-184), and the titled branch is"
      + " \"contractSections >= 1 || sections.length >= 2\" (:220). A titled document whose ONLY counted \"## \" heading"
      + " names the contract section \"" + c.key + "\" carries ONE section, so ONLY the first disjunct can read it - and"
      + " the gates refuse the same bytes, so a recorded run here is a live fail-open. Measured by sweep 30"
      + " (SA-30-1): narrowing that Set to sources/\u6765\u6e90 left the whole 549-test suite GREEN while this shape was RECORDED."
      + "\n" + (entry || ""));
  });
}

// ===========================================================================
// ROUND 18, ITEM 2 (sweep 30) - GUARD-TABLE NARROWINGS THE SUITE LEFT GREEN.
//
// The sweep-30 mandate's Item 2 asks that every data table, constant Set,
// regexp and literal list the guard's candidacy decision reads be NARROWED on a
// copy, and that the suite's answer be recorded. Every narrowing was run
// SEQUENTIALLY against the whole suite on its own copy (raw TAP
// .hardening/fix-round-18/log/, table in .hardening/batches/fix-round-18-report.md).
// The cases below close the three uncaught narrowings whose direction is
// FAIL-OPEN - the same class as SA-30-1 - or whose boundary is a documented
// exception; each is RED under exactly its narrowing and GREEN on the shipped
// revision. NO shipped revision is red here: the three tables are correct at
// this revision and on the unfixed 7e166cb tree too, so these are FROZEN
// NARROWING TRIPWIRES, not detectors of a defect that once shipped. The
// remaining uncaught narrowings are accounted for in the report and are not
// defects: see the date-floor pins in
// tests/hardening-2026-10-11-f14.test.mjs (ROUND18-CAL-*, ROUND18-FLOOR-EQ-RUN),
// the SA-30-1 cases above (which close the split("/") gap), and the semantic
// NO-OP row for "named < dateFloor" -> "<=" (the same condition also requires
// named !== deliveredDate, and briefingCandidates() passes the SAME value as
// both deliveredDate and dateFloor, so the added equality is unreachable).
//
// strippedLine() is the guard's own unbounded prefix strip (update-state.mjs
// :320-322) and the ONLY reader that can recover a "## " section heading from
// FOUR OR MORE indentation columns, because both shared readers stop at three
// (readHeading -> contentLine). The suite's indentation pins indent with SPACES
// (F14-3's indentHeadings) and its only tab case is a bare TITLE (F-24-2), so
// neither the tab half of /^[ \t]+/ nor a single BOM before four columns of a
// SECTION heading was exercised anywhere before this round.
// ===========================================================================

test("ROUND18-STRIP-TAB [MEDIUM, coverage]: a TITLED, gate-refused document whose ONLY counted \"## \" heading sits behind FOUR TABS must not be recorded", (t) => {
  const refused = refusedBriefing();
  refusedByVerdict(refused, "the refused fixture");
  const title = refused.split("\n")[0];
  const h2 = (refused.match(/^## /gm) || []).length;
  assert.equal(h2, 7, "fixture premise: the refused fixture must carry seven \"## \" headings, because this pin"
    + " demotes ALL of them so the only counted heading left is the tab-indented one below");
  const demoted = refused.split("\n")
    .map((line) => (line.startsWith("## ") ? line.replace(/^## /, "### ") : line)).join("\n");
  const body = demoted.split("\n").slice(1).join("\n");
  const sourcesTail = "- \u5149\u660e\u7f51 - https://totally.example/other";
  // FOUR TABS is FOUR indentation COLUMNS (contentPrefix counts a tab as one
  // column), so readHeading() answers null for this line and the guard reads it
  // only through strippedLine() - the half a /^ +/ narrowing removes.
  const md = [title, "\t\t\t\t## Global", body, sourcesTail].join("\n");
  const shape = guardShape(md);
  assert.equal(shape.headings, 1, "fixture premise: the document must carry exactly ONE counted \"## \" heading, so"
    + " \"sections.length >= 2\" CANNOT decide and \"contractSections >= 1\" is the only disjunct that can read it."
    + " Observed: " + JSON.stringify(shape));
  assert.equal(shape.contractSections, 1, "fixture premise: that single heading must be a RECOGNISED contract"
    + " section name (\"Global\"). Observed: " + JSON.stringify(shape));
  const causes = gateVerdict(md);
  assert.ok(causes.length > 0, "fixture premise: the document must be REFUSED by gateVerdict(), so recording it"
    + " below is a fail-open. Kinds: " + [...new Set(causes.map((x) => x.kind))].sort().join(", "));
  const run = makeRun(t, "dnb-r18-tab-", {
    extras: { [join("out", "briefing-" + RUN_DATE + ".md")]: md },
  });
  const upd = runUpdate(run);
  assertVerdictCase(upd, "[four-tab-indented section] the run");
  const entry = refusedCaseEntry({ name: "four-tab-indented section" }, upd, run);
  assert.equal(entry, null, "ROUND18-STRIP-TAB: strippedLine() is"
    + " String(line).replace(/^\\uFEFF+/, \"\").replace(/^[ \\t]+/, \"\")"
    + " (update-state.mjs:320-322). Narrowing its second class to /^ +/ leaves a section heading indented by four"
    + " TABS unread: readHeading() answers null at four columns and the strip no longer removes the tabs, so the guard"
    + " counts ZERO sections, both disjuncts of the titled branch fail and the run is RECORDED while the gates refuse"
    + " the same bytes. MEASURED: the whole 549-test suite was GREEN under that narrowing before this pin."
    + "\n" + (entry || ""));
});

test("ROUND18-STRIP-BOM [MEDIUM, coverage]: a TITLED, gate-refused document whose ONLY counted \"## \" heading sits behind a single BOM plus FOUR SPACES must not be recorded", (t) => {
  const refused = refusedBriefing();
  refusedByVerdict(refused, "the refused fixture");
  const title = refused.split("\n")[0];
  const h2 = (refused.match(/^## /gm) || []).length;
  assert.equal(h2, 7, "fixture premise: the refused fixture must carry seven \"## \" headings, because this pin"
    + " demotes ALL of them so the only counted heading left is the BOM-prefixed one below");
  const demoted = refused.split("\n")
    .map((line) => (line.startsWith("## ") ? line.replace(/^## /, "### ") : line)).join("\n");
  const body = demoted.split("\n").slice(1).join("\n");
  const sourcesTail = "- \u5149\u660e\u7f51 - https://totally.example/other";
  // ONE BOM followed by FOUR columns of indentation: the shared prefix scan
  // skips the BOM without consuming a column and then counts four, so
  // readHeading() answers null; only strippedLine() removes the BOM and the
  // spaces - and only while its BOM class is /^\\uFEFF+/.
  const md = [title, "\uFEFF    ## Coverage note / \u8986\u76d6\u8bf4\u660e", body, sourcesTail].join("\n");
  const shape = guardShape(md);
  assert.equal(shape.headings, 1, "fixture premise: the document must carry exactly ONE counted \"## \" heading, so"
    + " \"sections.length >= 2\" CANNOT decide and \"contractSections >= 1\" is the only disjunct that can read it."
    + " Observed: " + JSON.stringify(shape));
  assert.equal(shape.contractSections, 1, "fixture premise: that single heading must be a RECOGNISED contract"
    + " section name (\"coverage note\", the first half before the \"/\"). Observed: " + JSON.stringify(shape));
  const causes = gateVerdict(md);
  assert.ok(causes.length > 0, "fixture premise: the document must be REFUSED by gateVerdict(), so recording it"
    + " below is a fail-open. Kinds: " + [...new Set(causes.map((x) => x.kind))].sort().join(", "));
  const run = makeRun(t, "dnb-r18-bom-", {
    extras: { [join("out", "briefing-" + RUN_DATE + ".md")]: md },
  });
  const upd = runUpdate(run);
  assertVerdictCase(upd, "[BOM + four-space section] the run");
  const entry = refusedCaseEntry({ name: "BOM + four-space section" }, upd, run);
  assert.equal(entry, null, "ROUND18-STRIP-BOM: narrowing strippedLine()'s BOM class from /^\\uFEFF+/ to /^\\uFEFF{2,}/"
    + " leaves a section heading behind ONE BOM plus four columns unread (the shared scan skips the BOM, counts four"
    + " columns and answers null; the strip no longer removes the BOM, and /^[ \\t]+/ cannot either), so the guard counts"
    + " ZERO sections and RECORDS while the gates refuse the same bytes. MEASURED: the whole 549-test suite was GREEN"
    + " under that narrowing before this pin." + "\n" + (entry || ""));
});

test("ROUND18-RUN-REPORT [boundary]: a gate-refused document at the contract's own $OUT/.run-report.md is not read, so the run records", (t) => {
  const refused = refusedBriefing();
  refusedByVerdict(refused, "the refused fixture");
  const run = makeRun(t, "dnb-r18-runreport-", {
    extras: { [join("out", ".run-report.md")]: refused },
  });
  const upd = runUpdate(run);
  assertVerdictCase(upd, "[.run-report.md] the run");
  const bad = [];
  if (upd.status !== 0) bad.push("exit " + upd.status + " (expected 0)");
  if (!upd.recorded) bad.push("the state file was NOT written");
  if (run.lastBriefingDate() !== RUN_DATE) bad.push("lastBriefingDate is " + run.lastBriefingDate() + ", expected " + RUN_DATE);
  assert.equal(bad.length, 0, "ROUND18-RUN-REPORT: the walk skips exactly one hidden name -"
    + " entry.name === '.run-report.md' (update-state.mjs:558) - because that file is the run's own process reporting and"
    + " is \"never a deliverable\"; every OTHER hidden Markdown document is read when it is briefing-shaped (F13-3). This case"
    + " freezes that single documented skip: the refused document above is the ONLY candidate in $OUT, and the shipped"
    + " revision records. Altering the literal (so the comparison no longer matches the contract's own artifact) makes the"
    + " guard read it and refuse the run, which is FAIL-CLOSED, and this case is RED under it. Observed: "
    + (bad.join("; ") || "recorded as expected") + "\n  " + updateDump(upd).split("\n").join("\n  "));
});


// ===========================================================================
// ROUND 19 (sweep 31) - THE SAME UNCAUGHT CLASS, PINNED BEYOND THE BOUNDARY.
//
// Sweep 31 (adversarial, report-only, revision 7f7fab2) narrowed the guard's
// own tables ONE CHARACTER AT A TIME and left the whole 571-test suite GREEN
// for eight of them, each a live FAIL-OPEN proved end-to-end through the
// shipped CLI (raw TAP .hardening/adversarial/sweep31/log/):
//
//   /^[ \t]+/ -> /^[ \t]/  and -> /^[ \t]{1,3}/   (strippedLine, columns class)
//   /^\uFEFF+/ -> /^\uFEFF/                       (strippedLine, BOM class)
//   DATED_BRIEFING_NAME with its "^" dropped, and with its "$" dropped
//   readHeading's \s+ -> [ \t]+ ; titleOfBareLine's ^#\s+ -> ^# +
//
// The cause is one cause: round 18 pinned the CLASS-REMOVAL direction of each
// table (a tab dropped from the class, a second BOM required, the literal name
// widened) with a fixture placed AT the boundary that removal exposes - and a
// PARTIALLY broken table still satisfies a boundary fixture. A strip that
// removes ONE column instead of all of them still reads a heading indented by
// exactly four; a strip that removes up to THREE still reads it. So every
// fixture below is placed BEYOND the boundary each narrowing would leave
// behind, and every row is proved RED under both the class-removal and the
// narrowing direction of its own table (raw TAP .hardening/fix-round-19/log/):
//
//   * STRIP-5SP / STRIP-7SP sit at FIVE and SEVEN columns. The shared bounded
//     reader reads at most THREE columns (readHeading -> contentLine), so the
//     unbounded strip is the only reader that recovers the heading - and any
//     strip that removes one character, or at most three, leaves four or more
//     columns behind. Five columns is RED under /^[ \t]/ and under the
//     /^\t+/ class narrowing; seven is RED under /^[ \t]/, /^[ \t]{1,3}/ and
//     /^\t+/.
//   * STRIP-2BOM is TWO BOMs plus four columns: the spelling a /^\uFEFF/
//     narrowing leaves behind (it removes one BOM and then the columns class,
//     whose first character is still the second BOM, removes nothing).
//   * DATED-NO-PREFIX / DATED-NO-DOLLAR use names the ANCHORED spelling must
//     reject; each falls out of the dated scope under exactly one anchor's
//     removal, and its date sorts strictly below the state's floor, so the
//     narrowed guard steps over the document and RECORDS.
//   * NBSP-HEADING / NBSP-TITLE use U+00A0 as the separator: the class the
//     narrowing removes, and a separator neither round-18 pin exercises (its
//     only other separator fixture is a TAB).
//
// NONE of these rows detects a defect that shipped. Every table above is
// correct at this revision, so each row is a FROZEN NARROWING TRIPWIRE in the
// style of RATIFIED FLOOR / ROUND18-CAL-*: no shipped revision is red here,
// every row is green on the unfixed 7e166cb tree as well, and a reader must not
// read them as evidence that a defect once shipped.
// ===========================================================================

/** The refused fixture with every "## " heading demoted to "### ". */
function demotedRefused() {
  const refused = refusedBriefing();
  refusedByVerdict(refused, "the refused fixture");
  const title = refused.split("\n")[0];
  const h2 = (refused.match(/^## /gm) || []).length;
  assert.equal(h2, 7, "fixture premise: the refused fixture must carry seven \"## \" headings, because every"
    + " case below demotes ALL of them so the only counted heading left is the one the case adds");
  const body = refused.split("\n")
    .map((line) => (line.startsWith("## ") ? line.replace(/^## /, "### ") : line)).join("\n")
    .split("\n").slice(1).join("\n");
  return { title, body };
}

const ROUND19_SOURCES_TAIL = "- \u5149\u660e\u7f51 - https://totally.example/other";

// F32-2 (fix round 20, sweep 32): the three cases above place their witnesses at
// FIVE and SEVEN columns and TWO BOMs, so they redden under /^[ \t]/, /^[ \t]{1,3}/
// and /^\uFEFF/ - and the sweep measured three bounded strips of FOUR OR MORE
// columns (/^[ \t]{1,4}/, {1,5}, {1,8}) and one of TWO BOMs (/^\uFEFF{1,2}/)
// leaving the whole 580-test suite GREEN while an EIGHT-COLUMN and a THREE-BOM
// witness are RECORDED. strippedLine()'s classes are UNBOUNDED (/^[ \t]+/ and
// /^\uFEFF+/), so a bounded strip is the shape a real regression would take; the
// witnesses below carry the depth range to FORTY columns and EIGHT BOMs.
//
// THE RESIDUAL LIMIT, stated honestly and MEASURED. A witness is FINITE, so a
// bounded strip whose bound is at least the witness's depth leaves the heading
// readable and survives that row. Every column bound from 1 to 44 and every BOM
// bound from 1 to 9 was applied to a fresh copy and the 89-row file run on it
// (.hardening/fix-round-20/log/F322-colbound-N.tap and F322-bombound-N.tap,
// runner node .hardening/fix-round-20/drive20.mjs): bounds 1..36 columns and
// 1..7 BOMs are RED (36 and 7 rows respectively), and bounds 37..44 columns and
// 8..9 BOMs are GREEN - those bounds are at or above the deepest witness pinned
// here (FORTY columns, EIGHT BOMs), which is exactly the finite-witness limit.
// The closure this round can defend, then, is: every bound from ONE to
// THIRTY-SIX columns and every bound from ONE to SEVEN BOMs fails some row
// below - which covers the CommonMark indentation bound of four, every decade
// bound, and the nesting a stack of editors produces. A bound above that is not
// closed and cannot be closed by any finite table; it is recorded here rather
// than claimed. The earlier text said the range 1..40 was pinned, which was
// WRONG in that direction - bound 37 columns and above survives - and this
// paragraph replaces it with the measured boundary.
const ROUND19_STRIP_CASES = [
  { tag: "STRIP-5SP", prefixTag: "ROUND19-", prefix: "dnb-r19-strip5-", indent: "     ", label: "FIVE SPACES",
    narrowing: "Narrowing the columns class to /^[ \t]/ (ONE character removed) leaves four columns behind - which"
      + " readHeading() answers null for, because contentLine()'s bound is three - so the guard counts ZERO sections."
      + " MEASURED: RED under /^[ \t]/ and under /^\t+/ (the class with its space removed); green under /^[ \t]{1,3}/,"
      + " which leaves only TWO columns, a heading the shared reader still reads." },
  { tag: "STRIP-7SP", prefixTag: "ROUND19-", prefix: "dnb-r19-strip7-", indent: "       ", label: "SEVEN SPACES",
    narrowing: "Narrowing the columns class to /^[ \t]/ (one character) leaves six columns and to /^[ \t]{1,3}/"
      + " (at most three) leaves FOUR - both unreadable to readHeading(), whose bound is three - so the guard counts"
      + " ZERO sections. MEASURED: RED under /^[ \t]/, /^[ \t]{1,3}/ and /^\t+/." },
  { tag: "STRIP-2BOM", prefixTag: "ROUND19-", prefix: "dnb-r19-strip2bom-", indent: "\uFEFF\uFEFF    ", label: "TWO BOMs PLUS FOUR SPACES",
    narrowing: "Narrowing the BOM class to /^\uFEFF/ removes ONE BOM and nothing else: the columns class then sees the"
      + " SECOND BOM as its first character, removes nothing, and four columns of indentation are left. MEASURED: RED"
      + " under /^\uFEFF/ and under removing the BOM replace altogether (already pinned by ROUND18-STRIP-BOM's"
      + " single-BOM fixture), and RED under /^\t+/." },
  // F32-2 (fix round 20, sweep 32): the depth range. See the header above for the
  // residual-limit statement. Each prefix is DISTINCT so the cases never share a
  // scratch directory, and each indent is a literal (or repeat()) so the witness
  // bytes are what the label says.
  { tag: "STRIP-8SP", prefixTag: "F32-2-", prefix: "dnb-r20-strip8-", indent: "        ", label: "EIGHT SPACES",
    narrowing: "F32-2: RED under /^[ \t]{1,8}/ (eight columns IS the bound) and under every smaller bound. The"
      + " round-19 witnesses stopped at SEVEN columns, which is exactly the sweep's GREEN row." },
  { tag: "STRIP-12SP", prefixTag: "F32-2-", prefix: "dnb-r20-strip12-", indent: "            ", label: "TWELVE SPACES",
    narrowing: "F32-2: RED under /^[ \t]{1,4}/, {1,5}, {1,8} - the sweep's three GREEN rows - and under every"
      + " bound below twelve." },
  { tag: "STRIP-20SP", prefixTag: "F32-2-", prefix: "dnb-r20-strip20-", indent: " ".repeat(20), label: "TWENTY SPACES",
    narrowing: "F32-2: RED under every bounded strip of 1..20 columns." },
  { tag: "STRIP-40SP", prefixTag: "F32-2-", prefix: "dnb-r20-strip40-", indent: " ".repeat(40), label: "FORTY SPACES",
    narrowing: "F32-2: RED under every bounded strip of 1..40 columns - the DEEPEST column witness this round pins." },
  { tag: "STRIP-3BOM", prefixTag: "F32-2-", prefix: "dnb-r20-strip3bom-", indent: "\uFEFF\uFEFF\uFEFF    ", label: "THREE BOMs PLUS FOUR SPACES",
    narrowing: "F32-2: RED under /^\uFEFF{1,2}/ (the sweep's GREEN row), under /^\uFEFF/, and under every bounded"
      + " BOM strip of 1..3." },
  { tag: "STRIP-8BOM", prefixTag: "F32-2-", prefix: "dnb-r20-strip8bom-", indent: "\uFEFF".repeat(8) + "    ", label: "EIGHT BOMs PLUS FOUR SPACES",
    narrowing: "F32-2: RED under every bounded BOM strip of 1..8 - the DEEPEST BOM witness this round pins." },
];

for (const c of ROUND19_STRIP_CASES) {
  test(c.prefixTag + c.tag + " [MEDIUM, coverage]: a TITLED, gate-refused document whose ONLY counted \"## \" heading sits behind " + c.label + " must not be recorded", (t) => {
    const { title, body } = demotedRefused();
    const md = [title, c.indent + "## Global", body, ROUND19_SOURCES_TAIL].join("\n");
    const shape = guardShape(md);
    assert.equal(shape.headings, 1, "fixture premise: the document must carry exactly ONE counted \"## \" heading, so"
      + " \"sections.length >= 2\" CANNOT decide and \"contractSections >= 1\" is the only disjunct that can read it."
      + " Observed: " + JSON.stringify(shape));
    assert.equal(shape.contractSections, 1, "fixture premise: that single heading must be a RECOGNISED contract"
      + " section name (\"Global\"). Observed: " + JSON.stringify(shape));
    const causes = gateVerdict(md);
    assert.ok(causes.length > 0, "fixture premise: the document must be REFUSED by gateVerdict(), so recording it"
      + " below is a fail-open. Kinds: " + [...new Set(causes.map((x) => x.kind))].sort().join(", "));
    const run = makeRun(t, c.prefix, {
      extras: { [join("out", "briefing-" + RUN_DATE + ".md")]: md },
    });
    const upd = runUpdate(run);
    assertVerdictCase(upd, "[" + c.label + "] the run");
    const entry = refusedCaseEntry({ name: c.label }, upd, run);
    assert.equal(entry, null, "ROUND19-" + c.tag + ": strippedLine() is"
      + " String(line).replace(/^\\uFEFF+/, \"\").replace(/^[ \\t]+/, \"\") (update-state.mjs:320-322), and it is the ONLY"
      + " reader that can recover a \"## \" heading from MORE THAN THREE columns: readHeading()'s contentLine() bound is"
      + " three, so the strip is what makes a heading indented by four or more readable at all (F14-3). " + c.narrowing
      + "\n" + (entry || ""));
  });
}

// The guard's OWN dated-name spelling, restated HERE as a FIXTURE PREMISE: the
// anchors are what each row below leans on. Being a copy, it pins no character
// set by itself - the rows are decided by the SHIPPED CLI, and each is RED under
// the removal of exactly the anchor it names.
const DATED_BRIEFING_NAME_PREMISE = /^briefing-(\d{4}-\d{2}-\d{2})\.[mM][dD]$/;

test("ROUND19-DATED-NO-PREFIX [MEDIUM, coverage]: a refused document whose name carries the contract name only as a SUFFIX, with a date below the floor, must not be recorded", (t) => {
  const doc = refusedBriefing();
  refusedByVerdict(doc, "the refused fixture");
  const name = "notes-briefing-2026-10-10.md";
  assert.equal(DATED_BRIEFING_NAME_PREMISE.exec(name), null, "fixture premise: the ANCHORED dated-name spelling"
    + " (update-state.mjs:255) must NOT match " + name + " - it is the leading \"^\" that excludes it");
  assert.ok(/briefing-(\d{4}-\d{2}-\d{2})\.[mM][dD]$/.test(name), "fixture premise: dropping the \"^\" makes that"
    + " spelling match this name and capture its date, which is the narrowing this row is RED under");
  assert.ok("2026-10-10" < FLOOR, "fixture premise: the name's date must sort STRICTLY BELOW the state's floor " + FLOOR
    + ", because that is what makes the narrowed guard step over the document (named < dateFloor) and RECORD the run");
  assert.ok(/\.md$/i.test(name), "fixture premise: BRIEFING_DOC (/\.md$/i, update-state.mjs:80) still matches the name,"
    + " so the walk DOES consider this file - the name is rejected only by the dated-name anchors");
  const run = makeRun(t, "dnb-r19-dn-prefix-", { extras: { [join("out", name)]: doc } });
  const upd = runUpdate(run);
  assertVerdictCase(upd, "[notes-briefing-<date>.md] the run");
  const entry = refusedCaseEntryFor({ name: name }, upd, run, join(run.out, name));
  assert.equal(entry, null, "ROUND19-DATED-NO-PREFIX: dateInName() is DATED_BRIEFING_NAME.exec(name)"
    + " (update-state.mjs:324-328), DATED_BRIEFING_NAME is /^briefing-(\\d{4}-\\d{2}-\\d{2})\\.[mM][dD]$/ (:255), and"
    + " briefingCandidates() skips a name whose captured date is strictly below the state's floor (:612-614). The leading"
    + " \"^\" is the whole reason a document that merely ENDS in the contract name is not dated: dropping it lets "
    + name + " capture 2026-10-10, the floor skip fires and the run RECORDS a document both gates refuse. MEASURED: the"
    + " whole 571-test suite was GREEN under that narrowing before this pin." + "\n" + (entry || ""));
});

test("ROUND19-DATED-NO-DOLLAR [MEDIUM, coverage]: a refused document whose name carries the contract name followed by a SECOND extension, with a date below the floor, must not be recorded", (t) => {
  const doc = refusedBriefing();
  refusedByVerdict(doc, "the refused fixture");
  const name = "briefing-2026-10-10.md.MD";
  assert.equal(DATED_BRIEFING_NAME_PREMISE.exec(name), null, "fixture premise: the ANCHORED dated-name spelling"
    + " (update-state.mjs:255) must NOT match " + name + " - it is the trailing \"$\" that excludes it");
  assert.ok(/^briefing-(\d{4}-\d{2}-\d{2})\.[mM][dD]/.test(name), "fixture premise: dropping the \"$\" makes that"
    + " spelling match this name and capture its date, which is the narrowing this row is RED under");
  assert.ok("2026-10-10" < FLOOR, "fixture premise: the name's date must sort STRICTLY BELOW the state's floor " + FLOOR
    + ", because that is what makes the narrowed guard step over the document (named < dateFloor) and RECORD the run");
  assert.ok(/\.md$/i.test(name), "fixture premise: BRIEFING_DOC (/\.md$/i, update-state.mjs:80) matches the SECOND"
    + " extension, so the walk DOES consider this file - the name is rejected only by the dated-name anchors");
  const run = makeRun(t, "dnb-r19-dn-dollar-", { extras: { [join("out", name)]: doc } });
  const upd = runUpdate(run);
  assertVerdictCase(upd, "[briefing-<date>.md.MD] the run");
  const entry = refusedCaseEntryFor({ name: name }, upd, run, join(run.out, name));
  assert.equal(entry, null, "ROUND19-DATED-NO-DOLLAR: the trailing \"$\" in DATED_BRIEFING_NAME (:255) is the whole"
    + " reason a name with a SECOND extension is not dated, while BRIEFING_DOC's /\\.md$/i (:80) still admits the file to"
    + " the walk. Dropping the anchor lets " + name + " capture 2026-10-10, the floor skip fires (:612-614) and the run"
    + " RECORDS a document both gates refuse. MEASURED: the whole 571-test suite was GREEN under that narrowing before"
    + " this pin." + "\n" + (entry || ""));
});

test("ROUND19-NBSP-HEADING [MEDIUM, coverage]: a TITLED, gate-refused document whose ONLY counted \"## \" heading is separated by NBSP (U+00A0) must not be recorded", (t) => {
  const { title, body } = demotedRefused();
  const md = [title, "##\u00A0Global", body, ROUND19_SOURCES_TAIL].join("\n");
  const shape = guardShape(md);
  assert.equal(shape.headings, 1, "fixture premise: the document must carry exactly ONE counted \"## \" heading, so"
    + " \"sections.length >= 2\" CANNOT decide and \"contractSections >= 1\" is the only disjunct that can read it."
    + " Observed: " + JSON.stringify(shape));
  assert.equal(shape.contractSections, 1, "fixture premise: that single heading must name the contract section"
    + " \"Global\" once the NBSP separator is read. Observed: " + JSON.stringify(shape));
  const causes = gateVerdict(md);
  assert.ok(causes.length > 0, "fixture premise: the document must be REFUSED by gateVerdict(), so recording it"
    + " below is a fail-open. Kinds: " + [...new Set(causes.map((x) => x.kind))].sort().join(", "));
  const run = makeRun(t, "dnb-r19-nbsp-h-", {
    extras: { [join("out", "briefing-" + RUN_DATE + ".md")]: md },
  });
  const upd = runUpdate(run);
  assertVerdictCase(upd, "[NBSP-separated section] the run");
  const entry = refusedCaseEntry({ name: "NBSP-separated section" }, upd, run);
  assert.equal(entry, null, "ROUND19-NBSP-HEADING: readHeading() reads a \"## \" heading through its separator class"
    + " (scripts/lib/sections.mjs:353, /^(#{2,3})\\s+(.*)$/), and \\s+ is the whole ECMAScript WhiteSpace set -"
    + " not space and tab alone. Narrowing it to [ \\t]+ leaves a heading separated by NBSP (U+00A0) unread, so the"
    + " guard counts ZERO sections, both disjuncts of the titled branch fail and the run is RECORDED while the gates"
    + " refuse the same bytes. MEASURED: the whole 571-test suite was GREEN under that narrowing before this pin; under"
    + " it this row reddens on its own fixture premise, because the mutated reader sees no heading at all."
    + "\n" + (entry || ""));
});

test("ROUND19-NBSP-TITLE [MEDIUM, coverage]: a TITLED, gate-refused document whose H1 title is separated by NBSP (U+00A0) must not be recorded", (t) => {
  const { body } = demotedRefused();
  const md = ["#\u00A0Title", "## Global", body, ROUND19_SOURCES_TAIL].join("\n");
  const shape = guardShape(md);
  assert.equal(shape.headings, 1, "fixture premise: the document must carry exactly ONE counted \"## \" heading (its H1"
    + " is not a section), so \"sections.length >= 2\" CANNOT decide and \"contractSections >= 1\" is the only disjunct"
    + " that can read it. Observed: " + JSON.stringify(shape));
  assert.equal(shape.contractSections, 1, "fixture premise: that single heading must be a RECOGNISED contract section"
    + " name (\"Global\"). Observed: " + JSON.stringify(shape));
  const causes = gateVerdict(md);
  assert.ok(causes.length > 0, "fixture premise: the document must be REFUSED by gateVerdict(), so recording it"
    + " below is a fail-open. Kinds: " + [...new Set(causes.map((x) => x.kind))].sort().join(", "));
  const run = makeRun(t, "dnb-r19-nbsp-t-", {
    extras: { [join("out", "briefing-" + RUN_DATE + ".md")]: md },
  });
  const upd = runUpdate(run);
  assertVerdictCase(upd, "[NBSP-separated title] the run");
  const entry = refusedCaseEntry({ name: "NBSP-separated title" }, upd, run);
  assert.equal(entry, null, "ROUND19-NBSP-TITLE: the guard's title reader asks titleOfBareLine() at"
    + " scripts/lib/sections.mjs:321 (/^#\\s+(.*)$/), whose separator is the whole ECMAScript WhiteSpace set."
    + " Narrowing it to /^# +/ leaves \"#<NBSP>Title\" unread as an H1, so title is FALSE and the title-less branch"
    + " (\"sections.length >= A_BRIEFING_SECTION_COUNT\", three) governs: the document carries ONE counted section and"
    + " is RECORDED while the gates refuse the same bytes. MEASURED: the whole 571-test suite was GREEN under that"
    + " narrowing before this pin, and this row reddens on this assertion (the CLI RECORDS)."
    + "\n" + (entry || ""));
});


// ===========================================================================
// F32-1 (fix round 20, sweep 32) - THE F11-3 BY-NAME ARM AND THE EXTENSION'S
// SPELLINGS. DATED_BRIEFING_NAME is /^briefing-(\d{4}-\d{2}-\d{2})\.[mM][dD]$/
// (update-state.mjs:255). A two-slot class holds FOUR one-character spellings
// - md, MD, mD, Md - and the arm used to probe exactly two of them
// ('briefing-<runDate>.md' and 'briefing-<runDate>.MD'), while the comment above
// it called [mM][dD] "the extension's two cases". MEASURED on c895fae through
// the shipped CLI (raw output .hardening/fix-round-20/log/f321-prefix.log): a
// gate-refused briefing-2026-10-12.<ext> moved one directory over - into the
// CONTAINER of the own directory, or into a SIBLING of the own directory - is
// exit 2, state untouched and the refusal naming the document for .md and .MD,
// and exit 0, RECORDED and lastBriefingDate advanced 2026-10-11 -> 2026-10-12
// for .mD and .Md. The own-name WALK reads all four alike, so the hole was
// exactly the by-name arm's hard-coded list, live since F-22-4 (round 6) fixed
// one of its two spellings.
//
// ROUND 22 (F33-D) CORRECTS THE DERIVATION ITSELF. The walk round 21 landed
// read a quantifier's counts as a CHAIN TO CONCATENATE, so 'x?' returned only
// the x branch - 4 names where the compiled pattern accepts 8 - and the arm
// silently stopped probing 'briefing-<runDate>.md' at all: round 20's failure
// mode, inside the code written to remove it. The walk now takes the UNION of
// the branches for each count in a quantifier's range, reads the '(?:...)'
// alternation, diagnoses an octal escape instead of deriving a NUL-bearing name,
// and resolves the 'i' flag to the CASE CLOSURE of every spelling (1024 where
// round 21 returned 12). A shape it cannot enumerate THROWS with a named
// diagnostic rather than returning a shorter list. The rows below are unchanged:
// they drive the SHIPPED CLI, and at the shipped pattern the derivation still
// returns exactly the same four names. The exactness proof - 31 pattern shapes
// and 200 fuzzed ones, each compared against the COMPILED pattern as the oracle
// - is .hardening/fix-round-22/deriv-probe.mjs (log/deriv-probe.log).
//
// The fix derives the candidates from the pattern itself
// (briefingNameSpellings(), update-state.mjs - an internal helper, NOT exported)
// and checks the derivation's size and membership before the arm uses it, so the
// count the comment states is the count the code uses. The rows below are RED
// under each single-spelling removal from that derivation, and RED under each
// single-alternative removal from the pattern's own [mM][dD] slots (the
// derivation's count check catches all four). Raw TAP:
// .hardening/fix-round-20/log/.
//
// NO IMPORT WAS ADDED FOR THESE ROWS, and none may be. A pin file is re-run
// against ARCHIVE TREES of older revisions (this file's own header records whole
// -file runs on 7e166cb, 5589a63 and 8f155a4), and 7e166cb's update-state.mjs
// exported NOTHING. A named ESM import of a missing export is a LINK-TIME
// SyntaxError, so every case in the file would redden for a module error instead
// of for the defect it names - a hollow pin. MEASURED at 486351c, by the
// independent verification of that revision AND again by round 21: f24 and f21
// held 89 + 10 = NINETY-NINE tests there. (The "101 tests" round 20 wrote here
// was the TRANSIENT f21, which carried two TEMP-mkdtemp-3 rows that were removed
// again; f21 is byte-identical to c895fae. At the round-21 revision this block
// lands on, round 21's three new rows take the pair to 92 + 10 = ONE HUNDRED
// AND TWO, and that is the count the round-21 run below produced.) The pair were
// copied into a git-archive tree of 7e166cb WITH a read-only copy of briefings/
// present - the pins read <SKILL_ROOT>/briefings/briefing-state.json, and a copy
// without it adds five SPURIOUS ENOENT failures - and run there:
//   .hardening/fix-round-20/log/pin-at-7e166cb.tap   99 tests, 92 pass, 7 fail
//   .hardening/fix-round-21/log/PIN-AT-7e166cb.tap  102 tests, 95 pass, 7 fail
// 0 SyntaxError and 0 ReferenceError in BOTH: every case RAN, none was hollowed
// by a module error, and the SEVEN reds are the same seven in both runs - F-24-1,
// F-24-1-CLEAN, F-24-2, SA-25-1, SA-26-2 and the two F32-1 mixed spellings.
// Among the F32-1 rows the two red THERE are exactly .mD and .Md - the fail-open
// this finding names - while F32-1-md, F32-1-MD, F32-1-EXHAUSTIVE and
// F32-1-CANDIDATE-EXCLUSION are green, as a correct-on-the-old-tree tripwire
// must be.
// ===========================================================================

const F32_1_SPELLINGS = [
  { ext: "md", tag: "md", why: "the canonical lowercase spelling the arm already had" },
  { ext: "MD", tag: "MD", why: "the spelling F-22-4 (round 6) added" },
  { ext: "mD", tag: "mD", why: "the mixed spelling the arm never probed - LIVE FAIL-OPEN on c895fae" },
  { ext: "Md", tag: "Md", why: "the other mixed spelling - LIVE FAIL-OPEN on c895fae" },
];

for (const spelling of F32_1_SPELLINGS) {
  const name = "briefing-" + RUN_DATE + "." + spelling.ext;
  test("F32-1-" + spelling.tag + " [MEDIUM, fail-open]: a gate-refused " + name
    + " one directory OVER (in the own directory's container, and in a sibling of the own directory) must not be recorded, in either placement", (t) => {
    const doc = refusedBriefing();
    refusedByVerdict(doc, "the refused fixture");
    assert.ok(DATED_BRIEFING_NAME_PREMISE.test(name), "fixture premise: " + name + " must be a name"
      + " DATED_BRIEFING_NAME accepts, because the by-name arm's candidates are the pattern's own"
      + " spellings of the run date");
    assert.ok(/^briefing-\d{4}-\d{2}-\d{2}\.md$/i.test(name), "fixture premise: BRIEFING_DOC"
      + " (/\\.md$/i, update-state.mjs:80) matches it too, so the one-directory-over name is a"
      + " document the guard is allowed to rule on");
    // The four spellings, declared HERE and not imported: a named ESM import of
    // anything this module does not export at the revision the pin is re-run on
    // (7e166cb exported NOTHING from update-state.mjs) is a LINK-TIME
    // SyntaxError, which would redden every case in this file for a module error
    // instead of for the defect it names. This list is a FIXTURE PREMISE, so the
    // rows are decided by the SHIPPED CLI below.
    const SPELLINGS = ["md", "MD", "mD", "Md"];
    assert.equal(SPELLINGS.length, 4, "fixture premise: a two-slot one-character class has 2 x 2 = FOUR"
      + " spellings, which is the root error F32-1 repairs (the comment said \"two cases\")");
    assert.ok(SPELLINGS.includes(spelling.ext), "fixture premise: this row is one of the four. Observed: "
      + spelling.ext);

    // PLACEMENT 1: the own directory's CONTAINER (dirname(ownDir)).
    const runParent = makeRun(t, "dnb-f321-" + spelling.tag + "-p-", { extras: { [name]: doc } });
    const updParent = runUpdate(runParent);
    assertVerdictCase(updParent, "[" + name + " in the container] the run");
    const entryParent = refusedCaseEntryFor({ name: name + " in the container" }, updParent, runParent,
      join(runParent.root, name));
    assert.equal(entryParent, null, "F32-1-" + spelling.tag + ": the F11-3 by-name arm"
      + " (briefingCandidates()'s by-name arm, update-state.mjs:1656-1686, and briefingNameSpellings() at :996)"
      + " probes the names it derives from"
      + " DATED_BRIEFING_NAME - " + spelling.why + ". A refused document with that name sitting in the"
      + " own directory's container is read by name, refused by the gates and must stop the run; it was"
      + " RECORDED on c895fae (exit 0, lastBriefingDate " + RUN_DATE + ") for .mD and .Md."
      + "\n" + (entryParent || ""));

    // PLACEMENT 2: a SIBLING of the own directory (a child of its container).
    const runSib = makeRun(t, "dnb-f321-" + spelling.tag + "-s-", { extras: { [join("stage", name)]: doc } });
    const updSib = runUpdate(runSib);
    assertVerdictCase(updSib, "[" + name + " in a sibling] the run");
    const entrySib = refusedCaseEntryFor({ name: name + " in a sibling" }, updSib, runSib,
      join(runSib.stage, name));
    assert.equal(entrySib, null, "F32-1-" + spelling.tag + ": the same name in a SIBLING of the own"
      + " directory is reached by the same arm (subdirectories(dirname(ownDir))). It must be refused for"
      + " every spelling the pattern accepts; it was RECORDED on c895fae for .mD and .Md."
      + "\n" + (entrySib || ""));
  });
}

// ===========================================================================
// F33-1 (fix round 21, F32-4's refutation REFUTED) - TEMP_ROOT'S LEADING CARET.
//
// TEMP_ROOT is /^(?:\/tmp|\/var\/tmp|\/private\/tmp|\/var\/folders\/[^/]+\/[^/]+\/T)$/
// (update-state.mjs:70). The LEADING '^' is what makes it a test of a whole
// path, and it carries TWO independent mechanisms:
//
//   LAYOUT A - the by-name arm's exemption, "if (up === dir ||
//   TEMP_ROOT.test(up)) continue" (update-state.mjs:1678, the F-21-7 comment
//   above it). 'up' is dirname(ownDir). Unanchored, '.../s/tmp' ENDS in '/tmp'
//   and the arm is skipped, so a refused document sitting in the own
//   directory's CONTAINER is never read BY NAME.
//   LAYOUT B - the walk's depth, "const maxDepth = TEMP_ROOT.test(dir) ? 0 :
//   ANY_DEPTH" (update-state.mjs:1585 and :1601). Unanchored, an own directory
//   whose path ENDS in '/tmp' is taken for a system temp root and its walk is
//   cut to its top level, so a refused document one level BELOW it is never
//   read.
//
// MEASURED (round 21; raw TAP .hardening/fix-round-21/log/F331-*.tap): on the
// shipped revision BOTH layouts exit 2, write nothing and NAME the document;
// with the ONE character '^' dropped from TEMP_ROOT and nothing else changed,
// BOTH layouts exit 0, WRITE the state and advance lastBriefingDate to the run
// date - a gate-refused briefing RECORDED.
//
// RE-DERIVED (round 22, on the revision this block lands on; raw TAP
// .hardening/fix-round-22/log/F331-drop-caret-r22.tap): the SAME two layouts
// still fail open under the drop, and the whole suite then measures 635 tests,
// 633 pass, 2 fail - the two reds being THESE two rows. The 632/632/0 the
// round-21 wording carried here was the PRE-round-21 tree: at 486351c the drop
// left the suite GREEN (632 tests, 632 pass, 0 fail), which is why round 20
// could not see the anchor. Round 20's "no caret-only removal is
// observable" is therefore VOID, and its probe could not see it for a
// mechanical reason: that probe put the refused document INSIDE the own
// directory, where the unbounded walk reads it whether or not the caret is
// there, so neither mechanism above is reached.
//
// The CONTROL below is the third shape: the SAME two layouts with a container
// NOT named tmp refuse under BOTH revisions, so the difference is caused by the
// missing anchor and by nothing else.
// ===========================================================================

/**
 * A run whose own directory is NOT the run root's "out": ownRelative places it,
 * so the container it is read by name from is the directory the layout means.
 * Everything else is makeRun's own layout (state, items and the run-start mark
 * live WITH the own directory, which is where the guard reads them).
 */
function makeRunAt(t, prefix, ownRelative) {
  const root = tempDir(t, prefix);
  const own = join(root, ownRelative);
  mkdirSync(own, { recursive: true });
  const runStart = writeText(join(own, ".run-start"), "");
  const itemsPath = writeJson(join(own, ".items.json"), []);
  const statePath = writeJson(join(own, "briefing-state.json"), state({ lastBriefingDate: FLOOR }));
  const before = readFileSync(statePath);
  return {
    root, own, runStart, itemsPath, statePath, beforeBytes: before.length,
    recorded: () => !before.equals(readFileSync(statePath)),
    lastBriefingDate: () => JSON.parse(readFileSync(statePath, "utf8")).lastBriefingDate,
    docPath: () => join(own, "briefing-" + RUN_DATE + ".md"),
  };
}

const F33_1_LAYOUTS = [
  {
    tag: "A",
    ownRelative: join("s", "tmp", "out"),
    where: "in the own directory's CONTAINER (<root>/s/tmp), reached only BY NAME",
    docPath: (run) => join(run.root, "s", "tmp", "briefing-" + RUN_DATE + ".md"),
    place(run, doc) {
      writeText(join(run.root, "s", "tmp", "briefing-" + RUN_DATE + ".md"), doc);
    },
    mechanism: "the by-name arm's exemption at update-state.mjs:1678 -"
      + " 'if (up === dir || TEMP_ROOT.test(up)) continue', where up = dirname(ownDir) is"
      + " <root>/s/tmp and an UNANCHORED TEMP_ROOT matches its trailing '/tmp', so the arm is"
      + " skipped and nothing reads the document by name",
  },
  {
    tag: "B",
    ownRelative: join("s", "tmp"),
    where: "one level BELOW the own directory (<root>/s/tmp/sub), reached only by the walk",
    docPath: (run) => join(run.root, "s", "tmp", "sub", "briefing-" + RUN_DATE + ".md"),
    place(run, doc) {
      mkdirSync(join(run.root, "s", "tmp", "sub"), { recursive: true });
      writeText(join(run.root, "s", "tmp", "sub", "briefing-" + RUN_DATE + ".md"), doc);
    },
    mechanism: "the walk's depth at update-state.mjs:1585 and :1601 -"
      + " 'const maxDepth = TEMP_ROOT.test(dir) ? 0 : ANY_DEPTH', where dir is the own"
      + " directory itself, whose path ENDS in '/tmp' and is taken for a system temp root by an"
      + " UNANCHORED TEMP_ROOT, so the walk never descends into 'sub'",
  },
];

for (const layout of F33_1_LAYOUTS) {
  test("F33-1-LAYOUT-" + layout.tag + " [MEDIUM, fail-open]: a gate-refused briefing-" + RUN_DATE
    + ".md " + layout.where + " must not be recorded when the own directory's path ends in /tmp", (t) => {
    const doc = refusedBriefing();
    refusedByVerdict(doc, "the refused fixture");
    const run = makeRunAt(t, "dnb-f331-" + layout.tag.toLowerCase() + "-", layout.ownRelative);
    layout.place(run, doc);
    const docPath = layout.docPath(run);
    assert.ok(DATED_BRIEFING_NAME_PREMISE.test("briefing-" + RUN_DATE + ".md"), "fixture premise: the refused"
      + " document carries the run's own dated contract name, so it is a name the guard is allowed to read");
    assert.ok(/^s[\/\\](tmp|T)/.test(run.own.slice(run.root.length + 1).replace(/\\/g, "/")),
      "fixture premise: this layout's OWN directory sits under a directory literally NAMED tmp, so"
      + " TEMP_ROOT's trailing alternatives can see it. Observed: " + run.own);
    const upd = runUpdate(run);
    assertVerdictCase(upd, "[layout " + layout.tag + "] the run");
    const entry = refusedCaseEntryFor({ name: "layout " + layout.tag }, upd, run, docPath);
    assert.equal(entry, null, "F33-1-LAYOUT-" + layout.tag + ": this layout reaches " + layout.mechanism
      + ". TEMP_ROOT's LEADING '^' is what stops that: anchored, the pattern tests the WHOLE path and"
      + " <root>/s/tmp is not a system temp root. MEASURED (round 21): the shipped revision exits 2, writes"
      + " nothing and names " + docPath + "; with the single character '^' dropped from TEMP_ROOT this run"
      + " exits 0, WRITES the state and advances lastBriefingDate to " + RUN_DATE + " - the gate-refused"
      + " document RECORDED - while the whole suite stays GREEN (at 486351c, 632 tests, 632 pass, 0 fail;"
      + " at this revision, 635 tests, 635 pass, 0 fail: log/F331-drop-caret.tap, 635/633/2)."
      + "\n" + (entry || ""));
  });
}

test("F33-1-CONTROL [LOW, boundary]: the same two layouts with a container NOT named tmp refuse under BOTH the shipped and the caret-dropped TEMP_ROOT, so the anchor alone is the difference", (t) => {
  // The control is why the two rows above cannot pass for an unrelated reason:
  // a caret-free TEMP_ROOT only widens to paths whose TRAILING segment is tmp,
  // so a container named 'proj' refuses either way, and the refusal must still
  // name the document.
  const doc = refusedBriefing();
  refusedByVerdict(doc, "the refused fixture");
  const run = makeRunAt(t, "dnb-f331-ctl-", join("s", "proj", "out"));
  writeText(join(run.root, "s", "proj", "briefing-" + RUN_DATE + ".md"), doc);
  const upd = runUpdate(run);
  assertVerdictCase(upd, "[control] the run");
  const entry = refusedCaseEntryFor({ name: "control" }, upd, run,
    join(run.root, "s", "proj", "briefing-" + RUN_DATE + ".md"));
  assert.equal(entry, null, "F33-1-CONTROL: with the container named 'proj' the by-name arm is NOT exempt"
    + " under either TEMP_ROOT - the trailing alternatives can only match a path whose last segment is tmp -"
    + " so this run refuses on both revisions. It is the control that says the layout rows above measure the"
    + " ANCHOR and not simply the presence of a refused document somewhere outside the own directory."
    + "\n" + (entry || ""));
});


// ===========================================================================
// F35 / F2 ROUND 23 - THE WALK'S CONSTRUCT ALLOWLIST.
//
// The walk at d76c04d tried to ENUMERATE a regex source exactly and silently
// returned SHORT lists for constructs it did not model. Two independent agents
// measured it: .hardening/verify-d76c04d/REPORT.md (F1 = the negated shorthands
// \D \W \S, F2 = a bare \c, F3 = the m flag) and
// .hardening/adversarial/sweep35/REPORT.md (F35-1 the same negated shorthands and
// their class forms, F35-2 the m/v flags accepted while the self-check drops them,
// F35-3 a LITERAL line terminator in the source).
//
// Round 23 replaces 'exact by endeavour' with 'safe by construction': an
// EXPLICIT ALLOWLIST of constructs the walk fully understands, and a NAMED
// BriefingNameDerivationError for EVERYTHING else. The default is THROW, so a
// construct nobody has modelled cannot be reached without a throw.
//
// THE SHAPES BELOW ARE THE TWO REPORTS' OWN FINDINGS, EACH DRIVEN THROUGH THE
// SHIPPED CLI ON A MUTATED COPY of scripts/update-state.mjs (never the live
// tree). The copy's DATED_BRIEFING_NAME is replaced by the shape under test, a
// gate-refused document is placed at the name the SHIPPED pattern accepts, and
// the run is driven. The property d76c04d did NOT hold is the assertion: a shape
// outside the allowlist must stop the run with a NAMED diagnostic - exit 2,
// state UNWRITTEN, no stack - instead of probing a short candidate list and
// recording over a document the gates refuse.
//
// WHY THE COPY IS SPLIT THIS WAY. update-state.mjs imports sections.mjs by a
// RELATIVE path, so a mutated copy has to sit at the same depth with the same
// scripts/lib/ beside it; copying that 7 kB directory keeps this file loadable
// at 7e166cb, where nothing new is exported.
// ===========================================================================

/**
 * THE LINE THIS HARNESS SUBSTITUTES, LOCATED BY SHAPE AND NEVER BY EXACT TEXT
 * (round 26, SW38-3). The form before this round was the EXACT string
 * 'const DATED_BRIEFING_NAME = /^briefing-...;'. A purely COSMETIC edit - one
 * extra space after the '=' - made that fixture premise false, the gate's blanket
 * catch then read the premise failure as "the allowlist is ABSENT", and on a
 * declared archived revision that converted 26 real FAILURES into 26 TAP SKIPs at
 * exit 0.
 *
 * WHAT THE SHAPE TOLERATES, STATED EXACTLY (round 27, SW39-3). Round 26 wrote that
 * matching the LINE'S SHAPE "removes the cosmetic coupling entirely"; THAT CLAIM WAS
 * FALSE. What the shape below actually tolerates, on a line that STARTS AT COLUMN 0
 * with 'const ', is: optional spaces or TABS around the '=' (including none), any
 * single-line value, the terminating ';', optional spaces or tabs after it, and an
 * optional trailing '// ...' comment. Concretely it accepts the canonical line, one
 * or more spaces after '=', NO space around '=', tabs around '=', two or more spaces
 * before '=', a trailing comment, and trailing spaces or tabs. It does NOT tolerate
 * an INDENTED declaration, and it does not tolerate a value carrying ANY ECMAScript
 * LineTerminator - LF, CR, U+2028 or U+2029 (round 28 tightened the value and comment
 * classes from '[^\n]' to '[^\n\r\u2028\u2029]'; round 27 measured and disclosed
 * that CR and U+2028 inside the value were still matched). Each rejected spelling is
 * a LOUD harness error, and the ROW that asked for the copy FAILS - it is never a stand-down
 * and never a skip (round 31: the gate and its state machine are deleted).
 *
 * TWO TOLERANCES ROUND 27 DISCLOSED, DECIDED HERE RATHER THAN LEFT AS REPORT PROSE
 * (round 28). (1) A CR, a CRLF ending or a U+2028/U+2029 INSIDE the value: TIGHTENED
 * AWAY, as above - a raw line terminator cannot appear in a regex literal or in an
 * expression that continues across it, so a line the OLD shape matched there was not
 * a declaration any engine would evaluate; the tightened shape rejects it and the
 * rejection is a loud harness error. A CRLF line ENDING is still accepted, because
 * the '$' anchor matches before the terminator.
 * (2) 'Swallows everything up to the LAST ; on a column-0 line': ACCEPTED, and the
 * reason it cannot mislead is not that it is unreachable but that it can no longer be
 * SILENT. 'const DATED_BRIEFING_NAME = /x/; const y = 1;' matches as ONE line, so the
 * substitution would replace 'const y = 1;' in the COPY as well. That is a change to
 * the copy the CLI is driven over, and the ROUND-28 SUBSTITUTION CONTROL (see
 * R23_SUBSTITUTION_CONTROL) reads the CLI's own DATED_BRIEFING_NAME at a use site: a
 * copy damaged that way does not answer the control, the state becomes HARNESS-ERROR,
 * and every gated row FAILS LOUDLY under both pin settings. It is also unreachable on
 * the shipped source, whose one declaration line ends at its own ';'. Rejecting it
 * outright would mean excluding ';' from the value class, which would also reject a
 * legitimate regex body carrying an escaped or literal ';' (round 27's oracle case
 * 'body carrying ;'); the tolerance is kept and the failure mode is made loud instead.
 *
 * THE MATCH MUST ALSO BE UNIQUE AND THE SPLICE MUST USE THE MATCH'S OWN INDEX
 * (round 27, SW39-1 / SW39-2). Round 26 took the FIRST shape match and then spliced
 * at src.indexOf(matchedText) - the first TEXTUAL occurrence. A COPY of the
 * declaration earlier in a block comment, a template literal or a string literal was
 * therefore the line that got substituted, the LIVE declaration was left untouched,
 * the probe drove an unmutated walk, the gate read the old inferable "absent" state,
 * and with a declared archived sha 27 real FAILURES became 27 TAP SKIPs at exit 0.
 * r23PatternMatch() below refuses any source with more than one match (SW39-4) and
 * returns the match object, so the splice is the regex's own index and length.
 */

/** A HARNESS failure. Never a statement about the revision under test. */
class R23HarnessError extends Error {
  constructor(message) { super(message); this.name = 'R23HarnessError'; }
}

/**
 * Parse a declaration spelling - either the regex-literal form '/body/flags' or
 * { body, flags } - into the RegExp the ENGINE would evaluate for it. This is the ONE
 * split makePatternCopy uses to build the substitute, so 'what the harness writes' and
 * 'what the shape-located line means' can never be read two ways.
 */
function r23LiteralPattern(literal, label) {
  let body;
  let flags;
  if (typeof literal === 'string') {
    const at = literal.lastIndexOf('/');
    if (!literal.startsWith('/') || at <= 0) {
      throw new R23HarnessError(label + ': a shape is written as a regex literal /body/flags. Observed: '
        + JSON.stringify(literal));
    }
    body = literal.slice(1, at);
    flags = literal.slice(at + 1);
  } else {
    body = literal.body;
    flags = literal.flags || '';
  }
  return new RegExp(body, flags);
}
const R23_PATTERN_LINE_SHAPE = /^const DATED_BRIEFING_NAME[ \t]*=[ \t]*[^\n\r\u2028\u2029]*;[ \t]*(?:\/\/[^\n\r\u2028\u2029]*)?$/m;

/**
 * The ONE line DATED_BRIEFING_NAME is declared on, located BY SHAPE and never by
 * exact text, spliced at the match's own index. THE SHAPE IS NOT A GUARD: it decides
 * nothing about whether a row runs, and it is not consulted to interpret the tree.
 * It is the precondition for building a copy at all, and it fails LOUDLY (an
 * R23HarnessError, which fails the row that asked for the copy) when the source
 * cannot be substituted UNAMBIGUOUSLY:
 *   - no match: the harness cannot find the declaration to overwrite;
 *   - more than one match: it cannot tell which of them the CLI evaluates, and
 *     substituting an arbitrary one is the round-26 defect. Round 27 measured that
 *     taking the FIRST match let a copy inside a block comment, a template literal or
 *     a string literal be the line substituted while the LIVE declaration stayed
 *     untouched, so the probe drove an unmutated walk.
 * Both are HARNESS failures, never findings about the revision under test, and
 * round 31 leaves them as ROW failures rather than letting anything skip.
 */
function r23PatternMatch(src) {
  const scan = new RegExp(R23_PATTERN_LINE_SHAPE.source, 'gm');
  const matches = [...src.matchAll(scan)];
  if (matches.length === 0) {
    throw new R23HarnessError('R23-STRUCTURAL-INVARIANT [shape]: the source under test carries NO line'
      + ' matching ' + R23_PATTERN_LINE_SHAPE + ', so this harness cannot substitute DATED_BRIEFING_NAME.'
      + ' That is a failure of the HARNESS\'s own fixture premise and says NOTHING about whether the'
      + ' round-23 allowlist is present, so it FAILS the row that asked for the copy - it is never a'
      + ' stand-down and never a skip.');
  }
  if (matches.length > 1) {
    throw new R23HarnessError('R23-STRUCTURAL-INVARIANT [shape]: the source under test carries '
      + matches.length + ' lines matching ' + R23_PATTERN_LINE_SHAPE + ' (character offsets '
      + matches.map((m) => m.index).join(', ') + '). This harness substitutes ONE line - the LIVE'
      + ' DATED_BRIEFING_NAME declaration - and with more than one candidate it cannot tell which of them'
      + ' the shipped CLI actually evaluates, so it REFUSES rather than substituting an arbitrary one.'
      + ' HARNESS ERROR: the row that asked for the copy FAILS, and it is never a stand-down or a skip.');
  }
  return matches[0];
}

// ROUND 31 - WHAT THIS FILE READS FROM THE SOURCE, AND WHAT IT NO LONGER DOES.
//
// Eight rounds (24-30) tried to answer "does THIS revision carry the round-23
// allowlist?" by mutating a copy of the source and reading the engine's
// behaviour. Each answer was defeated by a way of making the inference wrong
// while the mutation appeared to land: a decoy line in a comment, a template or
// a string literal; an LF-split declaration; a block-scoped shadow; a binding
// resolved at a different use site; an identifier escape; and finally SW42-1,
// which left BOTH guarded regions canonical, passed every rule, and still made
// 28 rows skip at exit 0 with counters byte-identical to the LEGITIMATE archived
// leg. The property being inferred is not observable from source text.
//
// THE INFERENCE IS DELETED. Rounds 24-30's machinery - r23AssertCanonicalSourceShape
// (the exact-spelling whitelist), r23EngineDefaultParam (the engine read of the
// gate's default-parameter expression), the ROUND-28 substitution control as a
// GATE INPUT, R23_ALLOWLIST_PROBE, R23_GATE_CALL, R23_PREALLOWLIST_MARK and the
// state machine that turned all of it into PRESENT / UNREFUSED / HARNESS-ERROR -
// is GONE. So is r23ControlRuledOnByName, which round 30 called at a dead branch
// and never defined (SW42-3).
//
// ROUND 32, AND A CORRECTION OF ROUND 31'S OWN PROSE: the ROUND-28 substitution
// control itself is NOT gone. Round 31 deleted its only caller
// (R23-SUBSTITUTION-CONTROL-NEGATIVE-CONTROL), wrote that "THE CONTROL IS A ROW
// NOW", and left r23RunSubstitutionControl/r23ControlDetail DEFINED AND UNCALLED
// with that sentence standing over them - dead code behind a false claim, and DoD
// item 8 ("prove your controls CAN fail") unmet for the control (verify F4 /
// sweep 43 S43-2). Fix round 32 RESTORES the row beside
// R23-STRUCTURAL-INVARIANT, with legs (i) and (ii) as round 30 asserted them plus
// the mislocation leg that makes the control falsifiable; the state-machine legs
// are NOT restored, because that machinery is deleted with the inference.
//
// WHAT READS THE SOURCE NOW, AND WHY IT IS NOT A GUARD:
//   * R23_PATTERN_LINE_SHAPE and r23PatternMatch() locate the ONE line
//     DATED_BRIEFING_NAME is declared on, so the per-row substitution can be
//     spliced at that match's own index. A source with no such line, or with
//     more than one, cannot be substituted UNAMBIGUOUSLY, and r23PatternMatch
//     throws - which FAILS the row that asked for the copy. It never skips a
//     row, and it is not consulted to decide whether a row runs. This is the
//     only surviving reader of the declaration text.
//   * R23_SHIPPED_DECLARATION is the VALUE the harness writes over that line
//     when a row wants the shipped walk rather than a probe pattern. It is not a
//     comparison against the tree.
//
// THE SKIP PATH: a VALID HARDENING_PIN_REVISION declaration, and nothing else
// FOR THE 28 GATED ROWS IN THIS FILE (round 33 / F3: 11 + 6 + 6 array members plus the five
// single-site call sites; round 32 wrote 27 here and the file already said 28 elsewhere).
// With no declaration the tripwire rows RUN
// and pass or fail on what the substituted copy actually does. A failed
// substitution is a failed ROW.
//
// THE SCOPE OF THAT CLAIM, STATED BECAUSE IT WAS OVERSTATED (sweep 43, S43-3).
// The sentences below that read "no row may skip" mean: no row of THIS FILE's 28
// gated rows, on any tree, without the declaration. They are NOT a claim about the
// whole suite. Other files in this suite DO carry plain TAP skips with no
// declaration, and they always have:
//   * tests/hardening-2026-10-07.test.mjs:133 - t.skip('recorded briefings are not
//     present') when briefings/briefing-2026-10-07.md is 0 bytes. A MISSING file
//     throws ENOENT at the stat above it and FAILS the row, so only a 0-byte file
//     reaches the skip; it is a fixture conditional, not a stand-down.
//   * the MKFIFO / host-capability options: f21:323, g15:481, g19:641, g19:676,
//     g20:270, g20:331, g20:374, g20:514 ({ skip: !MKFIFO }) and g19:288
//     ({ skip: !(/usr is a directory) }).
// Ten sites, none of them on this gate, none of them reachable by
// HARDENING_PIN_REVISION and none of them a skip of a round-23 tripwire. They are
// pre-existing and unrelated, and they are NOT deleted or weakened here.
//
// WHY THAT IS ENOUGH, stated as the limit rather than a guarantee: the harness no
// longer claims to KNOW whether a revision carries the allowlist. It measures what
// the CLI does with the pattern the harness wrote, per row, and reports it. An
// operator who runs these rows against a revision that predates the allowlist must
// DECLARE that revision; an absent declaration is a red row, which is the correct
// and loud outcome for "the allowlist is missing here".
// ===========================================================================

/** The value the harness INTENDS to be testing: the shipped declaration the walk
 *  is built around. It is the value the substitution control below writes over
 *  the declaration whenever a row wants the shipped walk rather than a probe
 *  pattern. */
const R23_SHIPPED_DECLARATION = '/^briefing-(\\d{4}-\\d{2}-\\d{2})\\.[mM][dD]$/';
/** The two ECMAScript LineTerminator characters the literal-source row needs. */
const R23_LT = { LF: String.fromCharCode(10), CR: String.fromCharCode(13) };

// A NOTE ON SWEEP 34'S DERIVATION NUMBERS, recorded so no later reader cites them
// for d76c04d. Sweep 34's worktree copies/baseline is a git checkouts AT d76c04d,
// but its WORKING scripts/update-state.mjs is the b2979bf content - it still
// contains briefingCaseVariants(), which d76c04d REMOVED. Every deriv-attack
// verdict in .hardening/adversarial/sweep34/ therefore describes the PREVIOUS
// revision, not d76c04d: it reports ext-unicode-escape-A and ext-hex-escape-A as
// REFUSED ('no spelling was derived'), while at d76c04d those shapes derive 4
// names and agree. Sweep 35 section 6 discloses the same thing. The numbers that
// ARE cited for d76c04d in this file and in the round-23 report are the ones
// measured on hash-verified committed bytes with a rebuilt copy.

/** The escape character, spelled without writing a backslash in this file. */
const R23_BS = String.fromCharCode(92);

/**
 * WHETHER THE REVISION UNDER TEST CARRIES THE ROUND-23 ALLOWLIST, AND WHAT
 * HAPPENS WHEN IT DOES NOT (round 24, F36-4). The rows this block adds are
 * TRIPWIRES for the structural property round 23 introduces, so they can only be
 * measured on a tree that HAS the allowlist: on 7e166cb, which exported nothing
 * at all from update-state.mjs and where the walk reads an unrecognised escape as
 * a literal, they would be red for the absence of the mechanism rather than for a
 * narrow candidate list.
 *
 * THE GATE IS BEHAVIOURAL, as before: it drives the shipped CLI once on a copy
 * whose DATED_BRIEFING_NAME carries a refused construct and asks whether the
 * by-name arm emitted its named derivation refusal. What CHANGED is what happens
 * when that answer is NO. Round 23's rows stood down on assert.ok(true), which
 * PASSES unconditionally, so any edit that removed the refusal the probe used
 * turned the whole block GREEN while the CLI was a live fail-open (sweep 36
 * measured a mutant of HEAD that restored the d76c04d literal reading of the
 * negated shorthands: 116/116 pass, and a refused document the compiled pattern
 * accepts was RECORDED with exit 0 and empty stderr).
 *
 * THE RULE NOW. A false gate on the revision under test is a FAILURE, named on
 * every row that reads it; the ONLY way to stand a row down is to DECLARE the
 * revision ARCHIVED through the explicit option HARDENING_PIN_REVISION=<sha>, and
 * that case uses the runner's own skip mechanism, so the TAP output shows a SKIP
 * and never a stand-in pass. The assertion the round-23 docblock CLAIMED and did
 * not have now exists: r23AllowlistGate() ASSERTS on the gate on the path every row
 * below takes - assert.fail for a verdict that is false or could not be RUN - so an
 * edit that removes the allowlist cannot silently disarm the block. Round 27 removes
 * the last INFERABLE verdict from that gate: the probe no longer reports any "absent"
 * state, and the only stand-down left is the declaration this paragraph describes.
 * The DECLARED VALUE IS VALIDATED TOO (round 25, F24-V5): it must
 * be a 7-to-40 digit lowercase hex commit id naming exactly one revision this
 * harness declares archived, and anything else FAILS the gated rows rather than
 * skipping them - a "non-empty means archived" test turned any junk export into a
 * silent stand-down of the whole gated block (26 rows on this revision). See
 * R23_PIN_ERROR below for what the validation does and does not prove.
 */
// The probe construct was DELIBERATELY NOT the construct of the first tripwire
// (\D), so one edit removing that single refusal could not make the probe false
// and disarm the block - the exact self-disarming round 24 removed. ROUND 31
// DELETED THE PROBE AND THE GATE, so the row that asserted "both are refused"
// (F35-ALLOWLIST-GATE) no longer exists - THERE IS NO ROW OF THAT NAME BELOW, and
// this note records the deletion rather than promising a row. What carries the
// property now is the tripwire rows themselves, which always run and are RED when
// the refusal is gone (see R23-STRUCTURAL-INVARIANT's allowlist-REMOVED leg).
// On a tree WITHOUT the allowlist the probe derives names instead of refusing: on
// the d76c04d walk the refused document is never read and the run RECORDS with
// exit 0, so no named diagnostic reaches stderr and the gate is false - which is
// why the archived revisions must be declared through the option.
// ROUND 31 - THE DECLARATION IS THE ONLY SKIP PATH. F24-V5 (round 25) validated
// it, and that validation is KEPT EXACTLY: a value is accepted ONLY when it is a
// hexadecimal commit id of 7 to 40 lowercase digits AND it names exactly one
// revision this harness DECLARES archived (the two revisions that predate the
// round-23 allowlist). Anything else FAILS the gated rows instead of skipping
// them, and it is validated on EVERY run BEFORE any skip decision. The junk-value
// path stays closed.
//
// WHAT ROUND 31 DELETED AND WHY (SW42-1, the eighth failure of the same kind).
// Rounds 24-30 all tried to INFER "does this revision carry the round-23
// allowlist?" by mutating a copy of the source and reading the engine's
// behaviour. Every round was defeated by a way of making that inference wrong
// while the mutation appeared to land, and round 30 ended with a tree whose two
// guarded regions carry the shipped spelling VERBATIM and whose counters are
// BYTE-IDENTICAL to the legitimate archived stand-down: 134 / 106 / 0 / 28 at
// EXIT 0 with zero red rows (SW42-1, the call-site shadow). The property is not
// observable from source text, so it is no longer inferred. With no declaration
// the tripwire rows RUN and pass or fail on what the substituted copy actually
// does.
//
// WHAT THE DECLARATION PROVES, AND WHAT IT DOES NOT. It is an OPERATOR FACT about
// which revision this is, not a measurement: the archived trees are git archives
// with no .git, so the harness cannot compare the declaration against the tree and
// does not pretend to. That is exactly what the F36-4 mutant leg needs (a mutant
// tree plus a real archived sha must produce real TAP SKIPs, never stand-in
// passes). What was removed is the part that read the tree and guessed.
const R23_ARCHIVED_REVISIONS = Object.freeze([
  '7e166cb7260e5284b0629898763f02affb672457',
  'd76c04d4ad7d6ddc1f35d2fde2ea31b1e8cc0ead',
]);
const R23_PIN_DECLARED = process.env.HARDENING_PIN_REVISION || '';
const R23_PIN_ERROR = (() => {
  if (R23_PIN_DECLARED === '') return null;
  if (!/^[0-9a-f]{7,40}$/.test(R23_PIN_DECLARED)) {
    return 'HARDENING_PIN_REVISION=' + JSON.stringify(R23_PIN_DECLARED) + ' is not a commit id: a lowercase'
      + ' hexadecimal sha of 7 to 40 digits was expected. A malformed declaration must not stand the'
      + ' round-23 rows down, so it FAILS instead of skipping them.';
  }
  const matching = R23_ARCHIVED_REVISIONS.filter((sha) => sha.startsWith(R23_PIN_DECLARED));
  if (matching.length !== 1) {
    return 'HARDENING_PIN_REVISION=' + JSON.stringify(R23_PIN_DECLARED) + ' names ' + matching.length
      + ' of the revisions this harness DECLARES archived (' + R23_ARCHIVED_REVISIONS.join(', ') + '), and it'
      + ' must name exactly one. Declaring a revision this harness does not carry would stand these rows down'
      + ' without tying them to any tree, so it FAILS instead of skipping them.';
  }
  return null;
})();
const R23_ARCHIVED_REVISION = R23_PIN_ERROR === null ? R23_PIN_DECLARED : '';
// ===========================================================================
// ROUND 32 - THE RECURSION SWITCH IS NOT A STAND-DOWN SWITCH.
//
// Round 31 decided "am I a child run?" from the bare environment variable
// R31_CHILD_RUN and STOOD TWO HIGH ROWS DOWN when it was set: the whole-harness
// leg (2b) of R23-STRUCTURAL-INVARIANT and the whole body of
// R23-NO-SKIP-OUTSIDE-DECLARATION. Nothing validated it, and its effect is
// invisible in the TAP counters: a full suite run with R31_CHILD_RUN=1 is
// 679 pass / 0 fail / 0 skip at exit 0 with BOTH of those rows vacuous, and
// --test-name-pattern=R23-NO-SKIP-OUTSIDE-DECLARATION with the variable set
// turns that RED row GREEN (sweep 43, S43-1; the round's own driver already ran
// that way). That is this run's defect class - a switch that is not the
// declaration, that nobody validates, whose effect no counter can show - reached
// by a mechanism that is NOT the deleted allowlist inference.
//
// THE SWITCH ALONE IS NOW AN ERROR. It is honoured ONLY in a process that also
// carries the marker file runF24OnTree() writes into the root it spawns the child
// in. The gate below therefore FAILS every row it gates, LOUDLY, in a process that
// has the variable and not the marker, instead of standing any of them down, and
// R31-CHILD-SWITCH-UNBACKED measures both directions of that rule.
//
// ROUND 33 CORRECTS THE SENTENCE ABOVE RATHER THAN LETTING IT STAND (F1/SW44-1).
// "The variable AND a marker file in cwd" was measured to be a NAME, not a
// capability: with existsSync() alone, an empty file, wrong bytes, a directory, a
// symlink to /dev/null and a chmod-000 file all promoted a hand-set switch and
// turned R23-NO-SKIP-OUTSIDE-DECLARATION from 'not ok 1' EXIT 1 into 'ok 1'
// EXIT 0. The marker is now the artefact runF24OnTree() writes: a REGULAR file
// (lstat), READ and compared against the marker text FOR THE PER-SPAWN NONCE
// carried in R31_CHILD_RUN_NONCE, with the nonce in the file NAME as well as its
// content. Every other form fails CLOSED. The honest residual, which the round-32
// report did NOT state, is that a caller who can set the environment AND write its
// own cwd can still draw a nonce and corroborate itself; that position is
// unavoidable here and is written down in the block below rather than claimed
// closed. R31-CHILD-SWITCH-UNBACKED carries the case table that measures it - thirteen
// constructions on this host, twelve where mkfifo is absent.
// ===========================================================================
const R31_CHILD_RUN_SWITCH = process.env.R31_CHILD_RUN === '1';
/**
 * ROUND 33 (F1/SW44-1) - THE MARKER IS A CAPABILITY, NOT A NAME.
 *
 * Round 32 replaced "the variable alone" with "the variable AND a file called
 * <name> in cwd", and left the check CONTENT-BLIND: existsSync() only. MEASURED
 * by verify-8ef3d01 and sweep 44: an EMPTY file, a file with WRONG content, a
 * DIRECTORY of that name, a SYMLINK to /dev/null and a chmod-000 file ALL
 * promoted a hand-set switch to "child", turning the RED HIGH row
 * R23-NO-SKIP-OUTSIDE-DECLARATION GREEN at exit 0 (and R31_CHILD_RUN_MARKER_TEXT
 * was written but never read). The harness's own row leg (3) was a working
 * recipe for it.
 *
 * WHAT CLOSES IT HERE, in the direction the mandate requires:
 *   1. lstat (never stat) and require a REGULAR FILE - a symlink, a directory, a
 *      FIFO or a device is MALFORMED, not a marker;
 *   2. READ it and require its content to be the marker text FOR THIS SPAWN;
 *   3. a RANDOM PER-SPAWN NONCE, drawn from the CSPRNG in the SPAWNING process
 *      (runF24OnTree) and carried to the child in R31_CHILD_RUN_NONCE, appears in
 *      BOTH the marker's NAME and its CONTENT, so the file a caller can create
 *      without knowing the nonce cannot corroborate a hand-set switch;
 *   4. FAIL CLOSED: any lstat error, any read error, the wrong type, the wrong
 *      content, a nonce that is absent or misspelled, or a marker that is simply
 *      not there, all mean "NOT a spawned child" - the gated rows FAIL LOUDLY
 *      exactly as they do under the bare switch.
 *
 * THE RESIDUAL, STATED RATHER THAN CLAIMED CLOSED (mandate item 1). A process
 * that can (a) export the environment of the run it is about to make and (b)
 * write into that run's cwd can still promote itself: it can draw ANY nonce,
 * export it and write the matching file. That is not closable inside this
 * harness, because both channels the child can read are channels the caller owns
 * - there is no private channel between two processes a caller starts. What IS
 * closed, and MEASURED below, is every nonce-BLIND form: the stale switch, the
 * empty file, the wrong bytes, the directory, the symlink, the FIFO and the
 * unreadable file. The closure sentence says exactly that and no more.
 */
const R31_CHILD_RUN_MARKER_PREFIX = '.r31-child-run-marker-';
const R31_CHILD_RUN_MARKER_TEXT = 'R31 child harness root, written by runF24OnTree()';
/** The nonce shape this harness draws: 16 CSPRNG bytes as 32 lowercase hex digits. */
const R31_CHILD_RUN_NONCE_SHAPE = /^[0-9a-f]{32}$/;
const R31_CHILD_RUN_LF = String.fromCharCode(10);
/** The nonce THIS process was handed; '' when there is none. */
const R31_CHILD_RUN_NONCE = process.env.R31_CHILD_RUN_NONCE || '';
/** The marker name for one nonce: the nonce is IN the name, so a fixed name cannot be it. */
function r31ChildRunMarkerName(nonce) {
  return R31_CHILD_RUN_MARKER_PREFIX + nonce;
}
/** The ONLY content this harness ever writes, and therefore the only content it accepts. */
function r31ChildRunMarkerContent(nonce) {
  return R31_CHILD_RUN_MARKER_TEXT + R31_CHILD_RUN_LF + nonce + R31_CHILD_RUN_LF;
}
/** A fresh per-spawn nonce. CSPRNG, so two spawns cannot collide and a caller cannot guess it. */
function r31NewChildRunNonce() {
  return randomBytes(16).toString('hex');
}
/**
 * THE WHOLE VERDICT, as one testable function: is THIS process a child this
 * harness spawned? Every branch is exercised by the case table in
 * R31-CHILD-SWITCH-UNBACKED (thirteen constructions on this host, twelve where
 * mkfifo is absent), so no branch is a claim about the harness that no
 * measurement can reach.
 *
 * The reasons are deliberately separated by KIND - "not a spawned child" (the
 * switch, the nonce and the file do not agree that this process was spawned) vs
 * "marker malformed" (something IS at the path the nonce names, and it is not
 * the artefact this harness writes). A reader of a red row must be able to tell
 * a hand-set switch from a damaged run root.
 */
function r31SpawnedChildVerdict({ switchOn, nonce, cwd }) {
  const prefix = 'R31_CHILD_RUN=1 is set, but ';
  if (!switchOn) return { spawned: false, reason: null };
  if (!R31_CHILD_RUN_NONCE_SHAPE.test(nonce)) {
    return { spawned: false, reason: prefix + 'no R31_CHILD_RUN_NONCE this harness drew was exported'
      + ' (observed ' + JSON.stringify(nonce) + '; expected 32 lowercase hex digits). NOT A SPAWNED CHILD:'
      + ' the switch is not corroborated by the per-spawn nonce that must be in both the marker name and'
      + ' the marker content, so it stands no row down and FAILS the gated rows loudly instead.' };
  }
  const markerPath = join(cwd, r31ChildRunMarkerName(nonce));
  let stat;
  try {
    // lstat, NOT stat: a symlink must be seen as a symlink and refused.
    stat = lstatSync(markerPath);
  } catch (err) {
    return { spawned: false, reason: prefix + 'no marker named for this spawn is in ' + JSON.stringify(cwd)
      + ' (' + r31ChildRunMarkerName(nonce) + ': ' + (err && err.code ? err.code : String(err))
      + '). NOT A SPAWNED CHILD: this process was not spawned by this harness. That variable exists only'
      + ' so a child run does not spawn grandchildren; setting it by hand stands down the two HIGH rows'
      + ' that measure the no-skip claim, so it FAILS the gated rows loudly instead of suppressing them.' };
  }
  if (!stat.isFile()) {
    return { spawned: false, reason: prefix + 'MARKER MALFORMED: ' + JSON.stringify(markerPath)
      + ' is not a regular file (lstat says ' + (stat.isSymbolicLink() ? 'a symbolic link'
        : stat.isDirectory() ? 'a directory' : stat.isFIFO() ? 'a FIFO'
        : stat.isBlockDevice() ? 'a block device' : stat.isCharacterDevice() ? 'a character device'
        : stat.isSocket() ? 'a socket' : 'none of the file types this harness writes') + '). Only the'
      + ' regular file runF24OnTree() writes, named for this spawn and carrying this spawn\'s nonce, is a'
      + ' child this harness spawned. The row FAILS loudly.' };
  }
  let content;
  try {
    content = readFileSync(markerPath, 'utf8');
  } catch (err) {
    return { spawned: false, reason: prefix + 'MARKER MALFORMED: ' + JSON.stringify(markerPath)
      + ' is a regular file but could not be read (' + (err && err.code ? err.code : String(err))
      + '). An unreadable marker is NOT corroboration - fail CLOSED, so the row FAILS loudly.' };
  }
  if (content !== r31ChildRunMarkerContent(nonce)) {
    return { spawned: false, reason: prefix + 'MARKER MALFORMED: ' + JSON.stringify(markerPath)
      + ' is a regular file whose content is not the marker text for this spawn (observed '
      + JSON.stringify(content.slice(0, 120)) + ', expected ' + JSON.stringify(R31_CHILD_RUN_MARKER_TEXT)
      + ' then this spawn\'s nonce). A hand-written file cannot corroborate the switch, so the row FAILS'
      + ' loudly.' };
  }
  return { spawned: true, reason: null };
}
const R31_CHILD_RUN_VERDICT = r31SpawnedChildVerdict({
  switchOn: R31_CHILD_RUN_SWITCH, nonce: R31_CHILD_RUN_NONCE, cwd: process.cwd(),
});
/** TRUE only in a process this harness ITSELF spawned: the switch, the nonce, and the file it wrote. */
const R31_IS_SPAWNED_CHILD = R31_CHILD_RUN_VERDICT.spawned;
/**
 * The error a hand-set switch produces; null in every legitimate process. It is
 * asserted by the gate and by R31-CHILD-SWITCH-UNBACKED, so it can only ever
 * decide a row's colour in the direction of LOUD FAILURE.
 */
const R31_CHILD_RUN_ERROR = R31_CHILD_RUN_VERDICT.reason;
/**
 * THE GATE FOR ONE ROW: THE VALIDATED DECLARATION, AND NOTHING ELSE.
 *
 * Round 31 deleted the whole behavioural gate. This function no longer reads the
 * source text, no longer drives a probe, no longer runs a control, and no longer
 * reports PRESENT / UNREFUSED / HARNESS-ERROR: there is no verdict to interpret.
 * It does two things:
 *
 *   1. VALIDATES THE DECLARATION on every gated row, before anything is decided,
 *      so a malformed or undeclared value FAILS even on a tree whose rows would
 *      all have run (round 25, F24-V5). See R23_PIN_ERROR.
 *   2. If - and only if - a VALID declaration names a revision this harness
 *      DECLARES archived, SKIPS the row through the runner's own mechanism, so
 *      the TAP output carries a real SKIP and never a stand-in pass.
 *
 * WITH NO DECLARATION IT RETURNS true AND THE ROW RUNS. That is the whole point of
 * this round: the tripwire rows exist to FAIL when the allowlist is gone, and
 * standing them down by INFERENCE is the failure F36-4 was created to punish.
 * A row whose per-row substitution cannot land now fails ITS OWN assertions (or
 * throws from r23PatternMatch) - a failed substitution is a failed ROW, never a
 * skip. Eight rounds of fail-open all had the same shape: a guard whose answer
 * decided whether the row would look at the tree. This one has no answer.
 */
function r23AllowlistGate(t, label) {
  // ROUND 32: THE RECURSION SWITCH IS VALIDATED FIRST, so a hand-set R31_CHILD_RUN=1
  // FAILS the row instead of standing it down. This is the assertion that closes
  // sweep 43's S43-1 (a bare switch turned this row GREEN with the identical tree).
  assert.equal(R31_CHILD_RUN_ERROR, null, label + ': ' + R31_CHILD_RUN_ERROR);
  // F24-V5: the DECLARATION is validated on every gated row, before the skip is
  // considered, so a malformed value FAILS even where no row would have stood
  // down.
  assert.equal(R23_PIN_ERROR, null, label + ': ' + R23_PIN_ERROR);
  if (R23_ARCHIVED_REVISION !== '') {
    t.skip('archived revision ' + R23_ARCHIVED_REVISION
      + ' predates the round-23 allowlist (declared by HARDENING_PIN_REVISION), so this row stands down');
    return false;
  }
  return true;
}

/**
 * A scratch tree whose scripts/ is a COPY of the shipped one with
 * DATED_BRIEFING_NAME replaced, so a shape the walk must refuse can be driven
 * through the SHIPPED CLI. Returns the script path and the copy's own root.
 */
function makeSourceCopy(t, prefix, sourceText) {
  const root = tempDir(t, prefix);
  const scripts = join(root, 'scripts');
  mkdirSync(scripts, { recursive: true });
  cpSync(join(SKILL_ROOT, 'scripts', 'lib'), join(scripts, 'lib'), { recursive: true });
  const scriptPath = join(scripts, 'update-state.mjs');
  writeText(scriptPath, sourceText);
  return { root, scriptPath };
}

/**
 * A copy of the shipped scripts/ whose DATED_BRIEFING_NAME declaration is
 * replaced. sourceText overrides the source, so
 * R23-SUBSTITUTION-CONTROL-NEGATIVE-CONTROL (below, beside
 * R23-STRUCTURAL-INVARIANT) can drive a SYNTHETIC tree through this same machinery
 * and show that the substitution control FAILS on a tree where the substitution
 * misses - its leg (iii), restored by round 32.
 */
function makePatternCopy(t, prefix, literal, { sourceText = null } = {}) {
  const src = sourceText === null
    ? readFileSync(join(SKILL_ROOT, 'scripts', 'update-state.mjs'), 'utf8')
    : sourceText;
  // LOCATED BY SHAPE, UNIQUELY, AND SPLICED AT THE MATCH'S OWN INDEX (round 26,
  // SW38-3; round 27, SW39-2/SW39-4). The shape accepts the ordinary whitespace
  // spellings (see R23_PATTERN_LINE_SHAPE), so a cosmetic edit to the live line
  // cannot make this premise false, and because the match must be UNIQUE and the
  // splice uses that match's own index, no decoy line can be substituted for the
  // live declaration. A source with no shape match or more than one raises
  // R23HarnessError, which FAILS the row that asked for the copy.
  //
  // ROUND 31 (SW42-1): A FAILED SUBSTITUTION IS A FAILED ROW, NEVER A SKIP. This
  // is what is left of the round-30 invariant after the inference was deleted.
  // Rounds 24-30 read the mutated copy back to decide whether the row should RUN
  // at all, and every round found a tree where that read was wrong while the
  // substitution landed somewhere harmless (SW42-1 shadowed the gate's own call
  // target: the guarded regions stayed canonical, the counters matched the
  // legitimate archived leg exactly, and 28 rows skipped at exit 0). Nothing here
  // decides whether a row runs. A substitution that lands in the wrong place, or
  // on nothing, leaves the copy carrying its ORIGINAL declaration, and the row's
  // own CLI assertions then fail against a walk that does not do what the row
  // says it does. The shape locator only refuses a copy that could not be built
  // unambiguously in the first place.
  const patternMatch = r23PatternMatch(src);
  // The literal is written AS a regex literal ('/body/flags') and parsed by the
  // same engine the shipped script uses, then the body and the flags are split
  // the way the script itself splits them: /.../ has to be re-spelled as
  // new RegExp(body, flags), because a DATED_BRIEFING_NAME written with slashes
  // is not valid JavaScript.
  // A shape arrives either as a regex literal '/body/flags' or as { body, flags }.
  // The object form exists for the two shapes whose BODY carries a real line
  // terminator, which cannot survive a slash-delimited literal split here.
  // ROUND 29: THE SPLIT IS r23LiteralPattern's, the same call rule 2 uses to ask
  // what value the shape-located line means. One reader, so 'the pattern the
  // harness writes' and 'the pattern the located line means' cannot drift.
  const text = r23LiteralPattern(literal, 'fixture premise');
  const replacement = 'const DATED_BRIEFING_NAME = new RegExp(' + JSON.stringify(text.source)
    + ', ' + JSON.stringify(text.flags) + ');';
  const at = patternMatch.index;
  const replaced = src.slice(0, at) + replacement + src.slice(at + patternMatch[0].length);
  assert.notEqual(replaced, src, 'fixture premise: the substitution must land');
  // ROUND 33 (F2 / SW44-5): an `assert.doesNotThrow(() => new Function(replacement ...))`
  // stood here and COULD NOT FAIL - `new Function` only PARSES, and JSON.stringify always
  // yields a well-formed string literal, so the independent verifier's 400k-case fuzz threw
  // ZERO times (the same class as the `new Function('return 0')` remnant round 32 deleted).
  // It is replaced by the premise this row actually needs, and that premise CAN fail: the
  // copy the shipped CLI is driven over must carry EXACTLY ONE declaration line and it must
  // be the harness's own replacement. r23PatternMatch throws for 0 or more-than-1 matches,
  // which fails this row; a builder that emitted a raw line terminator, or a source whose
  // only shape match was not the live declaration, therefore reddens HERE.
  const relocated = r23PatternMatch(replaced);
  assert.equal(relocated[0], replacement, 'fixture premise: after the splice the copy must carry'
    + ' exactly one declaration line, and it must be the replacement. Observed: '
    + JSON.stringify(relocated[0]));
  return makeSourceCopy(t, prefix, replaced);
}

/**
 * One update on the MUTATED copy. The refused document is placed in the run
 * ROOT - the directory that CONTAINS the own directory - and never inside it.
 * That placement is the whole harness: the own-directory walk (clause 1) does
 * not reach the run root, so the document is reachable ONLY by the by-name arm,
 * which is the arm that calls briefingNameSpellings(). A shape the derivation
 * cannot read therefore fails BEFORE any document is read, which is why the
 * assertion below can require the derivation's own diagnostic and the ABSENCE of
 * the guard's document refusal in the same stderr.
 */
function runMutatedUpdate(t, prefix, literal, { docName = 'briefing-' + RUN_DATE + '.md',
  docInOwnDir = false, sourceText = null } = {}) {
  const copy = makePatternCopy(t, prefix, literal, { sourceText });
  return driveCopy(t, prefix, copy, { docName, docInOwnDir });
}

/**
 * One update on a prepared copy, with the refused document placed either in the
 * run ROOT - the directory that CONTAINS the own directory, reachable only by the
 * by-name arm - or, when docInOwnDir is set, INSIDE the own directory, where the
 * own-directory walk rules on it. The substitution control below uses the second
 * placement: it needs an observation the walk makes from the pattern's own
 * classification of a file NAME, not from the by-name arm the probe already uses.
 */
function driveCopy(t, prefix, copy, { docName, docInOwnDir }) {
  const run = makeRun(t, prefix + 'run-');
  writeText(join(docInOwnDir ? run.out : run.root, docName), refusedBriefing());
  const r = spawnSync(process.execPath, [copy.scriptPath, 'update', '--state', run.statePath,
    '--items', run.itemsPath, '--out', run.statePath, '--run-start', run.runStart, '--date', RUN_DATE],
    { encoding: 'utf8', cwd: copy.root, timeout: 30_000 });
  if (r.error) throw r.error;
  return {
    status: r.status, stdout: r.stdout, stderr: r.stderr,
    recorded: run.recorded(), run,
    outPath: join(run.out, docName),
  };
}

// ===========================================================================
// ROUND 28 - THE POSITIVE CONTROL: PROVE THE SUBSTITUTION REACHED THE LIVE
// DECLARATION BEFORE ANY PROBE ANSWER IS TRUSTED.
//
// WHAT ROUND 27 LEFT OPEN, AND WHY A STRUCTURAL PREMISE CANNOT CLOSE IT. Round
// 27 established that the shape match must be UNIQUE and that the splice must
// use that match's own index, which kills every decoy whose LINE the shape can
// match. It cannot kill a tree on which the LIVE declaration is spelled in a way
// the shape cannot locate at all while some OTHER line is the unique match: the
// value split across a LINE FEED is valid JavaScript (a regex literal may follow
// '=' across a line terminator), so with 'const DATED_BRIEFING_NAME =' / LF /
// '  /^briefing-.../;' as the live declaration and a lone column-0 copy of the
// old one-line spelling inside a block comment above it, the shape finds exactly
// one line - the decoy - and splices there. MEASURED before this control existed
// on that tree (the round-28 STEP 1 tree): no pin 119 tests / 92 pass / 27 fail
// / 0 skip at exit 1; declared HARDENING_PIN_REVISION=d76c04d 119 / 92 / 0 / 27
// at EXIT 0 - the disclosed fail-open, confirmed. Any ENUMERATION of the
// spellings the live declaration might carry ("not indented", "not LF-split", ...)
// only moves the hole: there is always a further spelling.
//
// THE CONTROL IS BEHAVIOURAL AND USE-SITE. It does not inspect the copy's text;
// it asks the shipped CLI a question whose answer is determined by the value of
// the CLI's OWN DATED_BRIEFING_NAME. The control pattern below accepts a name the
// SHIPPED pattern rejects, and the harness parks a refused briefing at that name
// INSIDE the run's own directory, carrying a date BELOW the state's floor:
//
//   const DATED_BRIEFING_NAME = /^briefing-(\d{4}-\d{2}-\d{2})\.r28ctl$/  (the control)
//   const DATED_BRIEFING_NAME = /^briefing-(\d{4}-\d{2}-\d{2})\.[mM][dD]$/ (shipped)
//   the document: <run>/out/briefing-2020-01-01.md  (2020-01-01 < lastBriefingDate)
//
// The walk (scripts/update-state.mjs briefingsAt()) asks dateInName(), which is
// DATED_BRIEFING_NAME.exec(), for the date on every .md entry. Under the shipped
// pattern that name carries 2020-01-01, a date strictly before the floor, and
// clause 3 of the walk SKIPS it: the run RECORDS at exit 0 and the document is
// never read. Under the control pattern the name carries NO date at all, so it is
// not history, and the refused document is READ: exit 2, state unwritten, and the
// guard's own 'refusing to record the run: the briefing <path> does not match the
// output contract' names THAT document. The observable is therefore a direct
// reading of the CLI's DATED_BRIEFING_NAME at a use site, and it is available on
// every revision this file is run against (7e166cb and d76c04d both carry
// dateInName() and clause 3; MEASURED on all three, see the evidence in
// .hardening/fix-round-28/).
//
// WHY THE OBSERVABLE IS PATTERN-DEPENDENT AND NOT MERELY LAYOUT-DEPENDENT, i.e.
// why the control is not vacuous: the negative-control row below drives the SAME
// machinery twice, and it can FAIL: (i) with the control pattern on the tree under test,
// which must be REACHED; (ii) with the SHIPPED pattern substituted for the same shape
// match, where the old-date document is history again and the control must NOT be
// reached. ROUND 30 DELETED the third leg that round 28 drove - a synthetic LF-split
// tree that the ROUND-29 invariant refuses before any substitution, so the leg could no
// longer reach the control machinery at all; its helper r23LfSplitDecoySource is GONE
// WITH IT rather than left dead. The tree itself survives as a SHAPE witness
// (r23LfSplitDecoylessSource) in the round-30 row below, which is the honest place for
// it: what it proves now is that the SPELLING pin refuses it, not what the control does.
// (ii) is still the proof that the control answers the PATTERN and not the layout, so
// the control can still fail; a control that could not fail would be the very defect
// under repair.
//
// ROUND 32 - THE CONTROL IS A ROW AGAIN. Round 31 said this and did not do it: it
// deleted the row that called this machinery, kept the machinery uncalled, and left
// this paragraph claiming a row that did not exist (verify F4 / sweep 43 S43-2).
// The control is now driven by R23-SUBSTITUTION-CONTROL-NEGATIVE-CONTROL, which sits
// beside R23-STRUCTURAL-INVARIANT below: legs (i) and (ii) as round 30 asserted them,
// plus leg (iii), which drives a tree whose unique shape match is a DECOY so the
// splice misses the live declaration - the failure this whole block was written to
// report, and the leg that makes the control falsifiable. Its ONLY consequence is
// that row's own colour, and no gate reads it: it used to be cached inside
// r23AllowlistState() and to make the whole gated block HARNESS-ERROR when it did
// not fire, and that state machine is deleted with the inference it served.
const R23_SUBSTITUTION_CONTROL = {
  tag: 'R23-SUBSTITUTION-CONTROL',
  // The value the harness writes over the shape match. It is a real shape (the
  // shipped walk reads it without a syntax error) and it accepts NONE of the
  // four .md spellings the shipped pattern accepts.
  literal: '/^briefing-(\\d{4}-\\d{2}-\\d{2})\\.r28ctl$/',
  // A refused briefing at a name whose date is strictly BELOW the state's floor
  // (FLOOR, '2026-10-11'), so clause 3 of the walk skips it under the shipped
  // pattern and rules on it under the control pattern.
  docName: 'briefing-2020-01-01.md',
};

/** Whether the copy RULED ON the control document - the control's whole answer. */
function r23ControlRuledOn(observed) {
  return observed.status === 2 && observed.recorded === false
    && observed.stderr.includes('refusing to record the run')
    && observed.stderr.includes('does not match the output contract')
    && observed.stderr.includes(observed.outPath);
}

/** The control, run once. reached === true means the CLI evaluated the substituted declaration. */
function r23RunSubstitutionControl(t, { sourceText = null, literal = R23_SUBSTITUTION_CONTROL.literal,
  docName = R23_SUBSTITUTION_CONTROL.docName, docInOwnDir = true } = {}) {
  const observed = runMutatedUpdate(t, 'dnb-r23-ctl-', literal, { docName, docInOwnDir, sourceText });
  return { reached: r23ControlRuledOn(observed), observed };
}


/** The HARNESS-ERROR text a failed control produces, with the raw observation in it. */
function r23ControlDetail(result) {
  const o = result.observed;
  return R23_SUBSTITUTION_CONTROL.tag + ': the substituted declaration did NOT reach the LIVE'
    + ' DATED_BRIEFING_NAME of the copy the harness drove. The harness wrote ' + R23_SUBSTITUTION_CONTROL.literal
    + ' over the ONE line matching ' + R23_PATTERN_LINE_SHAPE + ', then ran the shipped CLI over a refused'
    + ' briefing parked at ' + o.outPath + ' - a date below the state floor, so the shipped walk SKIPS it and'
    + ' only a pattern that does not accept the .md name reads it. Observed: exit ' + o.status + ', state'
    + ' recorded: ' + o.recorded + ', refusal naming that document: ' + r23ControlRuledOn(o) + '. So the line'
    + ' the shape located is NOT the declaration the shipped CLI evaluates: the tree under test spells its'
    + ' LIVE declaration in a way the shape cannot locate, and some other line was the unique match. This is'
    + ' a failure of the HARNESS\'s own fixture premise (it proves nothing about the revision under test),'
    + ' so it is never a pass, never a stand-down and never a skip. stderr: ' + JSON.stringify(o.stderr.slice(0, 400));
}

/**
 * scripts/update-state.mjs:255, sliced VERBATIM: the declaration line, in the bytes
 * the shipped source carries. It is the value makePatternCopy writes over that line
 * on the ordinary path, and R30-CANONICAL-SPELLING re-slices it out of the shipped
 * source so a drift reddens by name instead of failing every tripwire row.
 *
 * ROUND 31: THIS IS A VALUE THE HARNESS WRITES, NOT A WHITELIST THE TREE MUST MATCH.
 * Round 30 also used it as rule (1)'s "ONE admissible spelling" - the exact-spelling
 * whitelist that SW42-1 falsified. That use, and the function that enforced it
 * (r23AssertCanonicalSourceShape), are DELETED.
 */
const R23_CANONICAL_LINE_TEXT = 'const DATED_BRIEFING_NAME = /^briefing-(' + R23_BS
  + 'd{4}-' + R23_BS + 'd{2}-' + R23_BS + 'd{2})' + R23_BS + '.[mM][dD]$/;';
/**
 * The SURROGATE value the V29-1 witness trees substitute into the DEFAULT PARAMETER,
 * so the value the walk reads through that parameter is a single name the shipped
 * pattern does not accept ('briefing-<date>.zz'). Taken from the verifier's own
 * tree-A (sweep41/tree-A-nopin/scripts/update-state.mjs).
 *
 * SW42-6: this is the SURROGATE tree's literal. It is deliberately NOT the shipped
 * pattern, and the witness table's messages quote the numbers measured on THIS tree
 * (the one this file builds), not on the verifier's tree-A, which differs by exactly
 * this literal (its default parameter carries the shipped pattern instead).
 */
const R23_SURROGATE_DECLARATION = '/' + '^briefing-(' + R23_BS + 'd{4}-' + R23_BS + 'd{2}-'
  + R23_BS + 'd{2})' + R23_BS + '.[z][z]$/';
// ===========================================================================
// ROUND 31 - THE FOUR ATTACK TREES, BUILT FROM ANY SOURCE.
//
// Each builder is the adversary the two roles' reports measured, reduced to the ONE
// edit that makes it one. ROUND 31 KEEPS THEM, and USES them: the structural row
// below runs each tree through the per-row substitution machinery. They are builders
// of the adversary, so an edit that made a tree stop being one reddens that row.
//
// They REPLACED round-29's rule-3 witnesses. What used to be proved about them was
// "rule 1 or rule 3 refuses this tree" - an argument that SW42-1 measured FALSE for
// the whole family (a tree can carry both canonical regions verbatim and still be
// the adversary). What is proved about them now is what they DO: the substitution
// still reaches the copy, and the tree's walk is still refused by name.
// ===========================================================================
/**
 * V29-1 mutation A: the DEFAULT PARAMETER carries its own regex literal. No binding
 * is added and the module declaration is untouched, so this tree satisfies every
 * round-29 rule - MEASURED on the round-29 harness: 133 / 104 / 0 / 29 at EXIT 0
 * with zero HARNESS-ERROR under HARDENING_PIN_REVISION=d76c04d.
 */
function r23DefaultParamOwnLiteralSource(src) {
  const shipped = 'function briefingNameSpellings(runDate, pattern = DATED_BRIEFING_NAME) {';
  assert.ok(src.includes(shipped), 'fixture premise: the shipped source must carry the canonical'
    + ' default-parameter expression');
  const replaced = 'function briefingNameSpellings(runDate, pattern = ' + R23_SURROGATE_DECLARATION + ') {';
  const built = src.replace(shipped, replaced);
  assert.notEqual(built, src, 'fixture premise: the default-parameter rewrite must land');
  return built;
}
/**
 * V29-1 mutation B: the first parameter is NAMED DATED_BRIEFING_NAME, shadowing the
 * module binding inside the function, and the second defaults to it. Same weapon as
 * A by a different route, and equally invisible to a binding COUNT of the module scope.
 */
function r23DefaultParamShadowedNameSource(src) {
  const shipped = 'function briefingNameSpellings(runDate, pattern = DATED_BRIEFING_NAME) {';
  const replaced = 'function briefingNameSpellings(runDate, DATED_BRIEFING_NAME = '
    + R23_SURROGATE_DECLARATION + ', pattern = DATED_BRIEFING_NAME) {';
  const built = src.replace(shipped, replaced);
  assert.notEqual(built, src, 'fixture premise: the shadowing rewrite must land');
  return built;
}
/**
 * SW41-1: the module binding spelled with an ECMAScript IDENTIFIER ESCAPE. The engine
 * binds it to DATED_BRIEFING_NAME; the raw-text counter round 29 used saw nothing.
 *
 * SW42-6 - WHAT THIS TREE IS, MEASURED, because round 29 quoted numbers for a
 * DIFFERENT tree: this builder is ESCAPE-ONLY. Round 29's own witness was
 * sweep41/scratch/tree-block, which ALSO carried a block-scoped canonical copy, and
 * the "123 / 94 / 0 / 29" the old refusal message quoted was measured on THAT tree.
 * The escape-only tree has ZERO lines matching R23_PATTERN_LINE_SHAPE, which the
 * structural row below re-derives and asserts, and the numbers quoted for it are the
 * ones measured on this tree (see .hardening/fix-round-31-impl/log/).
 */
function r23EngineDeclarationEscapeSource(src) {
  const at = src.indexOf(R23_CANONICAL_LINE_TEXT);
  assert.ok(at >= 0, 'fixture premise: the source must carry the canonical declaration line, which is'
    + ' what this builder escapes');
  const name = 'const DATED_BRIEFING_NAME';
  const lineStart = at;
  assert.equal(src.slice(lineStart, lineStart + name.length), name, 'fixture premise: the canonical'
    + ' line begins with the declaration keywords');
  const built = src.slice(0, lineStart) + 'const DATED_' + R23_BS + 'u0042RIEFING_NAME'
    + src.slice(lineStart + name.length);
  assert.notEqual(built, src, 'fixture premise: the escape rewrite must land');
  assert.ok(built.includes(R23_BS + 'u0042RIEFING_NAME'), 'fixture premise: the built tree carries the'
    + ' BACKSLASH-u spelling, not the letter B');
  return built;
}
/**
 * S40-1: the MODULE-scope declaration split across a LINE FEED (valid JavaScript), with
 * a column-0 copy at the top of dateInName()'s body as the SHADOW the walk's own use
 * site resolves. Both bindings carry the SAME pattern, so the tree's CLI behaviour is
 * HEAD's; on the round-28 harness it turned 27 real failures into 27 TAP SKIPs at exit 0.
 */
function r23ShadowedDeclarationSource(src) {
  const LF = String.fromCharCode(10);
  const match = r23PatternMatch(src);
  const line = match[0];
  const eq = line.indexOf('=');
  const split = line.slice(0, eq + 1) + LF + '  ' + line.slice(eq + 1).trim();
  const fn = 'function dateInName(name) {' + LF;
  const at = src.indexOf(fn);
  assert.ok(at > 0, 'fixture premise: the shipped source must carry dateInName(), which the shadow shadows');
  const shadowAt = at + fn.length;
  const built = src.slice(0, match.index) + split + src.slice(match.index + line.length);
  const shift = split.length - line.length;
  return built.slice(0, shadowAt + shift) + line + LF + built.slice(shadowAt + shift);
}
/**
 * Round-28 STEP 1: the LIVE declaration is split across a LINE FEED with no other
 * declaration left behind. This tree has NO shape match at all, so the substitution
 * cannot be located on it - which is a FAILED ROW, never a skip (round 31).
 */
function r23LfSplitDecoylessSource(src) {
  const LF = String.fromCharCode(10);
  const match = r23PatternMatch(src);
  const line = match[0];
  const eq = line.indexOf('=');
  const built = src.slice(0, match.index) + line.slice(0, eq + 1) + LF + '  '
    + line.slice(eq + 1).trim() + src.slice(match.index + line.length);
  assert.notEqual(built, src, 'fixture premise: the LF split must land');
  assert.equal([...built.matchAll(new RegExp(R23_PATTERN_LINE_SHAPE.source, 'gm'))].length, 0,
    'fixture premise: the split line is NOT a shape match, so this tree has NO shape match at all');
  return built;
}
/**
 * A refusal this harness requires: exit 2, the state byte-identical, the
 * named BriefingNameDerivationError diagnostic on stderr, and NO stack trace.
 */
function assertRefusedWithNamedDiagnostic(upd, label) {
  assert.equal(upd.status, 2, label + ': an unsupported DATED_BRIEFING_NAME must stop the run at exit 2.'
    + ' Observed exit ' + upd.status + '. stderr: ' + upd.stderr);
  assert.equal(upd.recorded, false, label + ': the state must be UNWRITTEN - a derivation that cannot'
    + ' be trusted must not let the run record. The state bytes changed.');
  // The class NAME is carried by the error object and is NOT printed, so the prefix
  // below is the arm's own diagnostic: it can only be reached from the catch that
  // tests `err instanceof BriefingNameDerivationError`, which is what makes this a
  // NAMED refusal and not a crash.
  assert.match(upd.stderr, /cannot derive the briefing names from DATED_BRIEFING_NAME/, label
    + ': the diagnostic must be the BY-NAME ARM\'s own - the arm that calls the derivation - because'
    + ' a refusal coming from anywhere else would not measure the derivation. stderr: ' + upd.stderr);
  assert.match(upd.stderr, /nothing was written to/, label + ': the diagnostic must state that nothing'
    + ' was written. stderr: ' + upd.stderr);
  assert.doesNotMatch(upd.stderr, /does not match the output contract/, label + ': the refusal must NOT'
    + ' be the guard reading a document - the document sits one directory over where only the by-name'
    + ' arm can reach it, so this row measures the DERIVATION and not a document read. stderr: ' + upd.stderr);
  assert.doesNotMatch(upd.stderr, /\n\s+at\s/, label + ': no STACK TRACE may reach the'
    + ' user - the caller turns the named error into a diagnostic. stderr: ' + upd.stderr);
}
// The shapes the two reports measured as SILENTLY SHORT at d76c04d. Every one
// of them must now refuse by name: the derivation cannot be trusted, so no
// candidate list is probed at all.
//
// RED WHERE: these rows are RED on a revision that HAS the allowlist and whose
// walk is narrowed or re-widened back to a literal reading; they are GREEN on the
// d76c04d walk and on 7e166cb, where there is no allowlist to hold. The d76c04d
// defect itself is proved separately, at the CLI, by
// .hardening/fix-round-23/scratch/redgreen.mjs (log/REDGREEN.log): with \D the
// d76c04d walk derives {.mD,.MD} and a refused briefing-2026-10-12.md is RECORDED
// (exit 0), while round 23 exits 2 with the named diagnostic and writes nothing.
//
// ROUND 31 (SW42-1). These rows are TRIPWIRES: their purpose is to FAIL if the
// allowlist is removed. What round 31 deleted is the gate that used to decide
// whether they RAN - the inference that read the tree and stood them down when it
// could not vouch for it. The rows below now run on the source the harness
// substitutes and pass or fail on what the CLI does. The ONLY skip left is a VALID
// HARDENING_PIN_REVISION declaration naming one of the two revisions this harness
// DECLARES archived, and that skip is taken by r23AllowlistGate() through the
// runner's own mechanism.
const R23_UNSUPPORTED = [
  { tag: 'F35-1-negated-shorthand-D', why: 'F35-1 (sweep 35) / F1 (verify d76c04d): the walk read (\\)D as the literal'
      + ' letter D and returned TWO names where the compiled pattern accepts 28',
    literal: '/^briefing-(\\d{4}-\\d{2}-\\d{2})\\.[mM]\\D$/' },
  { tag: 'F35-1-negated-shorthand-S', why: 'F35-1 / F1: (\\)S behaved like (\\)D - 2 names where the pattern accepts 24',
    literal: '/^briefing-(\\d{4}-\\d{2}-\\d{2})\\.[mM]\\S$/' },
  { tag: 'F35-1-negated-class-D', why: 'F35-1: the CLASS form [\\]D is the same unenumerable set',
    literal: '/^briefing-(\\d{4}-\\d{2}-\\d{2})\\.[\\D]$/' },
  { tag: 'F35-1-negated-class-S', why: 'F35-1: [\\]S likewise',
    literal: '/^briefing-(\\d{4}-\\d{2}-\\d{2})\\.[\\S]$/' },
  { tag: 'F35-1-quantified-negated', why: 'F35-1: (\\)D{1,2} returned 4 names where the pattern accepts 420',
    literal: '/^briefing-(\\d{4}-\\d{2}-\\d{2})\\.[mM]\\D{1,2}$/' },
  { tag: 'F35-1-negated-in-alternation', why: 'F35-1: (?:[mM]\\D|z) returned 3 where the pattern accepts 29',
    literal: '/^briefing-(\\d{4}-\\d{2}-\\d{2})(?:[mM]\\D|z)$/' },
  { tag: 'F2-bare-backslash-c', why: 'F2 (verify d76c04d): a bare (\\)c not followed by a letter is an Annex B'
      + ' identity escape; the walk dropped the backslash and silently lost a name',
    literal: '/^briefing-(\\d{4}-\\d{2}-\\d{2})(?:\\.md|\\c1)$/' },
  { tag: 'F35-2-m-flag', why: 'F35-2 (sweep 35): m was ACCEPTED while the self-check rebuilt the pattern with i alone',
    literal: '/^briefing-(\\d{4}-\\d{2}-\\d{2})\\.[mM][dD]$/m' },
  { tag: 'F35-2-v-flag', why: 'F35-2: v was likewise accepted and dropped',
    literal: '/^briefing-(\\d{4}-\\d{2}-\\d{2})\\.[mM][dD]$/v' },
  { tag: 'F35-3-literal-LF', why: 'F35-3: a literal line terminator in the source',
    literal: { body: '^briefing-(' + R23_BS + 'd{4}-' + R23_BS + 'd{2}-' + R23_BS + 'd{2})'
      + R23_BS + '.' + '[mM][dD]' + R23_LT.LF + '$' } },
  { tag: 'F35-3-literal-CR', why: 'F35-3: the CR spelling of the same construct',
    literal: { body: '^briefing-(' + R23_BS + 'd{4}-' + R23_BS + 'd{2}-' + R23_BS + 'd{2})'
      + R23_BS + '.' + '[mM][dD]' + R23_LT.CR + '$' } },
];

// The constructs the allowlist does NOT reach, beyond the two reports' findings:
// any escape the walk does not model, a malformed hex/unicode escape, a Unicode
// property escape, a stray backslash, and a range whose endpoint is a shorthand
// that stands for MANY characters.
const R23_UNMODELED = [
  { tag: 'unmodeled-escape-q', why: '(\\)q is not an escape this walk models',
    literal: '/^briefing-(\\d{4}-\\d{2}-\\d{2})\\.[mM]\\q$/' },
  { tag: 'stray-backslash', why: 'a backslash before a character that is neither a modelled escape nor a syntax character',
    literal: '/^briefing-(\\d{4}-\\d{2}-\\d{2})\\.[mM]\\\\$/' },
  // F24-V1: this shape used to be ONE row carrying '/u'. After F36-2 put 'u' back in
  // the refusal set, that row short-circuited at the FLAG guard and stayed green while
  // reporting 'the unsupported flag "u"' - a TRUE refusal, but not the one its label
  // named. It is now TWO rows, and each asserts the diagnostic its own label names
  // through the 'diagnostic' field the loop below checks. The flagless spelling is the
  // one that reaches the property-escape branch (the ENGINE reads a flagless '\p' as
  // an Annex B identity escape for the letter 'p', but this walk does not model
  // property escapes and refuses the shape BY NAME rather than reading it as a
  // literal); the '/u' spelling asserts the flag guard that really stops it first.
  { tag: 'property-escape', why: '(\\)p with NO flag: a Unicode property escape with an unenumerable member set,'
      + ' refused by the property-escape branch ITSELF',
    literal: '/^briefing-(\\d{4}-\\d{2}-\\d{2})\\.[mM]\\p{L}$/',
    diagnostic: /the Unicode property escape "\\\\p"/ },
  { tag: 'property-escape-under-u', why: 'the SAME (\\)p shape WITH /u: refused FIRST by the flag guard (F36-2 made'
      + ' "u" an unsupported flag), so this row asserts the flag reason and NOT the property-escape one',
    literal: '/^briefing-(\\d{4}-\\d{2}-\\d{2})\\.[mM]\\p{L}$/u',
    diagnostic: /the unsupported flag "u"/ },
  { tag: 'malformed-x', why: 'a (\\)x whose digits do not follow it',
    literal: '/^briefing-(\\d{4}-\\d{2}-\\d{2})\\.[mM]\\xzz$/' },
  { tag: 'range-multi-member-end', why: 'a range endpoint standing for MANY characters',
    literal: '/^briefing-(\\d{4}-\\d{2}-\\d{2})\\.[a-\\w]$/' },
];

for (const c of R23_UNSUPPORTED.concat(R23_UNMODELED)) {
  test('F35-ALLOWLIST-' + c.tag + ' [MEDIUM, fail-open]: ' + c.why + ' must stop the run with a NAMED'
    + ' diagnostic, not a short candidate list', (t) => {
    if (!r23AllowlistGate(t, 'F35-ALLOWLIST-' + c.tag)) return;
    const upd = runMutatedUpdate(t, 'dnb-r23-' + c.tag + '-', c.literal);
    assertRefusedWithNamedDiagnostic(upd, c.tag);
    // F24-V1: when a row's label NAMES a diagnostic, the row asserts THAT diagnostic
    // and not merely "some named refusal". A row that is green for a reason its label
    // does not state is the F36-4 defect class, one label at a time. Only the rows
    // that declare a 'diagnostic' are checked, so this changes no other row's meaning.
    if (c.diagnostic) {
      assert.match(upd.stderr, c.diagnostic, 'F35-ALLOWLIST-' + c.tag + ': the refusal must be the one the label'
        + ' names (' + c.diagnostic + '), not a different named refusal. stderr: ' + upd.stderr);
    }
  });
}

// ===========================================================================
// F-25-V2 (round 26) - THE REPEATED-FLAG REFUSAL IS PINNED.
//
// scripts/update-state.mjs refuses a flag string that carries the same flag twice
// ('the repeated flag ...'). Round 25 added that guard (OBS-37-1) with NO row
// anywhere in the suite - 'grep -rn "repeated flag|seenFlags" tests/' returned 0 hits
// AT ROUND 25 (F-26-V2a: the same command on THIS revision returns 5 hits, every one
// inside this comment block and the F-25-V2 row below, which is what the round added)
// - so deleting the guard would have left every row green. Unlike the F36-3
// self-check, which cannot be pinned while only 'i' and 'd' are admissible, THIS
// behaviour IS reachable through the shipped CLI: the walk reads only
// regexp.source and regexp.flags, and a real RegExp whose .flags getter is SHADOWED
// can spell a duplicate that no canonical RegExp.prototype.flags can produce.
//
// THE INSTRUMENT (the same one the round-25 independent verification used): build a
// REAL RegExp with the DISTINCT flags, so it compiles, and shadow only its .flags
// getter to the string under test, then drive the SHIPPED CLI on a copy of scripts/.
//
// THIS ROW WAS WRITTEN BY THE IMPLEMENTER OF ROUND 26, so its own author cannot
// independently confirm it; the round-26 INDEPENDENT VERIFICATION is what confirms
// it. The negative controls are in the same row: the canonical single-flag spellings
// i/d/id/di must remain ACCEPTED, and iu/m must remain refused for their OWN reason
// (the unsupported-flag guard), not because of a repeat.
// ===========================================================================
function makeShadowedFlagsCopy(t, prefix, body, flagString) {
  const root = tempDir(t, prefix);
  const scripts = join(root, 'scripts');
  mkdirSync(scripts, { recursive: true });
  cpSync(join(SKILL_ROOT, 'scripts', 'lib'), join(scripts, 'lib'), { recursive: true });
  const src = readFileSync(join(SKILL_ROOT, 'scripts', 'update-state.mjs'), 'utf8');
  const patternMatch = r23PatternMatch(src);
  const distinct = [...new Set(flagString.split(''))].join('');
  const replacement = 'const DATED_BRIEFING_NAME = (() => { const r = new RegExp('
    + JSON.stringify(body) + ', ' + JSON.stringify(distinct) + ');'
    + ' Object.defineProperty(r, "flags", { get: () => ' + JSON.stringify(flagString)
    + ' }); return r; })();';
  const at = patternMatch.index;
  const replaced = src.slice(0, at) + replacement + src.slice(at + patternMatch[0].length);
  assert.notEqual(replaced, src, 'fixture premise: the shadowed-flags substitution must land');
  // ROUND 33 (F2 / SW44-5): the vacuous `new Function` assertion that stood here is replaced
  // by the same FALSIFIABLE premise as makePatternCopy's - the copy must still carry exactly
  // one declaration line, and it must be this replacement. See the note there.
  const relocated = r23PatternMatch(replaced);
  assert.equal(relocated[0], replacement, 'fixture premise: after the shadowed-flags splice the copy'
    + ' must carry exactly one declaration line, and it must be the replacement. Observed: '
    + JSON.stringify(relocated[0]));
  const scriptPath = join(scripts, 'update-state.mjs');
  writeText(scriptPath, replaced);
  return { root, scriptPath };
}

function runShadowedFlags(t, flagString) {
  const body = '^briefing-(\\d{4}-\\d{2}-\\d{2})\\.[mM][dD]$';
  const copy = makeShadowedFlagsCopy(t, 'dnb-r26-rf-', body, flagString);
  const run = makeRun(t, 'dnb-r26-rfrun-');
  const r = spawnSync(process.execPath, [copy.scriptPath, 'update', '--state', run.statePath,
    '--items', run.itemsPath, '--out', run.statePath, '--run-start', run.runStart, '--date', RUN_DATE],
    { encoding: 'utf8', cwd: copy.root, timeout: 30_000 });
  if (r.error) throw r.error;
  return { status: r.status, stderr: r.stderr, recorded: run.recorded() };
}

test('F-25-V2-REPEATED-FLAG [LOW, pin]: a flag string carrying a flag TWICE is refused BY NAME through the'
  + ' shipped CLI, while the canonical spellings and the other refusals are unchanged', (t) => {
  // The guarded behaviour is round-25's, and both revisions this harness DECLARES
  // archived predate it, so the DECLARATION is what stands this row down on the archived
  // legs - a real TAP SKIP through the runner's own mechanism. ROUND 31: the gate behind
  // r23AllowlistGate() is now nothing but that declaration; with no declaration the row
  // RUNS and its own assertions decide its colour.
  if (!r23AllowlistGate(t, 'F-25-V2-REPEATED-FLAG')) return;
  for (const flagString of ['i', 'd', 'id', 'di']) {
    const upd = runShadowedFlags(t, flagString);
    assert.equal(upd.status, 0, 'F-25-V2[' + flagString + ']: a flag string with NO repeat must be ACCEPTED'
      + ' exactly as before (negative control). Observed exit ' + upd.status + '. stderr: ' + upd.stderr);
    assert.equal(upd.recorded, true, 'F-25-V2[' + flagString + ']: the run must record');
    assert.doesNotMatch(upd.stderr, /repeated flag/, 'F-25-V2[' + flagString + ']: no refusal at all');
  }
  for (const flagString of ['ii', 'dd', 'iii', 'idi']) {
    const repeated = flagString[flagString.length - 1];
    const upd = runShadowedFlags(t, flagString);
    assert.equal(upd.status, 2, 'F-25-V2[' + flagString + ']: a REPEATED flag must stop the run at exit 2.'
      + ' Observed exit ' + upd.status + '. stderr: ' + upd.stderr);
    assert.equal(upd.recorded, false, 'F-25-V2[' + flagString + ']: the state must be UNWRITTEN');
    assert.ok(upd.stderr.includes('the repeated flag ' + JSON.stringify(repeated)),
      'F-25-V2[' + flagString + ']: the refusal must be the NAMED repeat diagnostic, naming '
      + JSON.stringify(repeated) + ' - not a raw SyntaxError. stderr: ' + upd.stderr);
    assert.doesNotMatch(upd.stderr, /SyntaxError/, 'F-25-V2[' + flagString + ']: no raw SyntaxError may'
      + ' escape the guard. stderr: ' + upd.stderr);
  }
  for (const flagString of ['iu', 'm']) {
    const upd = runShadowedFlags(t, flagString);
    assert.equal(upd.status, 2, 'F-25-V2[' + flagString + ']: this string is refused for the'
      + ' UNSUPPORTED-flag reason, not for a repeat. Observed exit ' + upd.status + '. stderr: ' + upd.stderr);
    assert.ok(upd.stderr.includes('the unsupported flag ' + JSON.stringify(flagString)),
      'F-25-V2[' + flagString + ']: the refusal must name the unsupported flag. stderr: ' + upd.stderr);
    assert.doesNotMatch(upd.stderr, /repeated flag/, 'F-25-V2[' + flagString + ']: this is NOT a repeat');
  }
});
// ROUND 31 - THE ALLOWLIST TRIPWIRES, RESTORED WITHOUT THE PROBE.
//
// Round 30's version of this row asserted that the gate's PROBE construct and the
// first tripwire were DIFFERENT constructs, so that one edit removing a single
// refusal could not disarm both at once. The probe and the gate are DELETED (the
// inference they fed is what SW42-1 falsified), so there is no second construct to
// be different FROM and the row that asserted the pair (F35-ALLOWLIST-GATE) is
// deleted with them: NO ROW OF THAT NAME EXISTS BELOW, and this note records the
// deletion instead of pointing at it. The property the row was really about
// survives in the tripwire rows themselves, which now always run.
// THE POSITIVE HALF OF THE ALLOWLIST: a shape the walk DOES understand must
// still be trusted, so the shipped CLI must still read the document the pattern
// accepts and refuse it. The negative control below is the same mutated copy with
// a name its pattern REJECTS - that run records, which is what makes the refusals
// above about the derivation and not about the copy.
//
// WHAT THESE ROWS ARE, PRECISELY: they are ANTI-OVER-REFUSAL CONTROLS, not red
// tripwires. MEASURED (round 23, log/F24-at-d76c04d.tap and log/CONTROL-REDSUITE.log):
// every one of them is GREEN on the d76c04d walk too, because d76c04d already
// enumerated these shapes correctly - which is exactly what the allowlist is
// built from. Their job is to fail if a future guard refused a shape the walk
// DOES understand: the refusals above and these controls are the two halves of
// the same property, and a block of refusal rows alone could be satisfied by
// refusing everything.
const R23_SUPPORTED = [
  { tag: 'shipped', literal: '/^briefing-(\\d{4}-\\d{2}-\\d{2})\\.[mM][dD]$/', accepts: 'briefing-2026-10-12.md' },
  { tag: 'fixed-extension', literal: '/^briefing-(\\d{4}-\\d{2}-\\d{2})\\.md$/', accepts: 'briefing-2026-10-12.md' },
  { tag: 'class-range', literal: '/^briefing-(\\d{4}-\\d{2}-\\d{2})[.][a-c][dD]$/', accepts: 'briefing-2026-10-12.bd' },
  { tag: 'i-flag-closure', literal: '/^briefing-(\\d{4}-\\d{2}-\\d{2})\\.[mM][dD]$/i', accepts: 'Briefing-2026-10-12.md' },
  { tag: 'quantified-group', literal: '/^briefing-(\\d{4}-\\d{2}-\\d{2})\\.(?:md|MD)$/', accepts: 'briefing-2026-10-12.MD' },
  { tag: 'hex-escape', literal: '/^briefing-(\\d{4}-\\d{2}-\\d{2})\\.[mM]\\x64$/', accepts: 'briefing-2026-10-12.md' },
];

for (const c of R23_SUPPORTED) {
  test('F35-ALLOWLIST-OK-' + c.tag + ' [MEDIUM, coverage]: a shape INSIDE the allowlist still derives the'
    + ' accepted name, so the shipped CLI still reads and refuses it', (t) => {
    if (!r23AllowlistGate(t, 'F35-ALLOWLIST-OK-' + c.tag)) return;
    const upd = runMutatedUpdate(t, 'dnb-r23ok-' + c.tag + '-', c.literal, { docName: c.accepts });
    assert.equal(upd.status, 2, c.tag + ': the allowlisted pattern accepts ' + c.accepts + ', so the'
      + ' refused document at that name must be read by the by-name arm and refuse the run at exit 2.'
      + ' Observed exit ' + upd.status + '. stderr: ' + upd.stderr);
    assert.equal(upd.recorded, false, c.tag + ': the refused document must not be recorded');
    assert.match(upd.stderr, /does not match the output contract/, c.tag + ': the refusal must name the'
      + ' document, which proves the guard READ it. stderr: ' + upd.stderr);
    assert.doesNotMatch(upd.stderr, /BriefingNameDerivationError/, c.tag + ': an allowlisted shape must'
      + ' NOT be refused by the derivation. stderr: ' + upd.stderr);
  });
}

test('F35-ALLOWLIST-NEGATIVE-CONTROL [LOW, boundary]: the same mutated copy with a name its pattern'
  + ' REJECTS records the run, so the refusals above measure the derivation and not the copy', (t) => {
    if (!r23AllowlistGate(t, 'F35-ALLOWLIST-NEGATIVE-CONTROL')) return;
  const upd = runMutatedUpdate(t, 'dnb-r23ctl-', '/^briefing-(\\d{4}-\\d{2}-\\d{2})[.][a-c][dD]$/',
    { docName: 'briefing-2026-10-12.zz' });
  assert.equal(upd.status, 0, 'the control name is not one the pattern accepts, so nothing reads it and'
    + ' the run records. Observed exit ' + upd.status + '. stderr: ' + upd.stderr);
  assert.equal(upd.recorded, true, 'the control run must WRITE the state');
  assert.equal(upd.run.lastBriefingDate(), RUN_DATE, 'the control run must advance lastBriefingDate');
});

// The control escape's OWN name carries a line terminator, which the guard's own
// basename readers cannot see (a name is what the arm may PROBE, and the arm
// probes it by name). It is kept OUT of R23_SUPPORTED because its witness has to
// satisfy a premise the plain rows cannot: a \n-bearing document name is not a
// name the own-name walk can reach, so this row only measures that the derivation
// still derives it exactly and does not throw.
// A KNOWN LIMITATION OF THIS ROW, stated rather than papered over: it cannot
// assert through the SHIPPED CLI. The control escape's own name carries an LF,
// no filesystem name can carry one, and update-state.mjs has no main guard, so
// importing its copy runs the CLI rather than exposing briefingNameSpellings().
// It therefore RE-DERIVES the mutated pattern's spelling in process - which is a
// String comparison of the same source the copy carries - and pins that \\cJ is
// read as LF and that the four spellings are returned EXACTLY. The end-to-end
// exactness of \\cJ is proved separately, against the compiled pattern, by
// .hardening/fix-round-23/scratch/exact-check.mjs (row 'control escape cJ':
// ENUM 2, EXACT), where a compiled-pattern oracle IS available.
test('F35-ALLOWLIST-OK-control-escape-name [LOW, coverage]: the control escape is derived EXACTLY and'
  + ' the derivation does not refuse it', (t) => {
  if (!r23AllowlistGate(t, 'F35-ALLOWLIST-OK-control-escape-name')) return;
  const literal = '/^briefing-(\\d{4}-\\d{2}-\\d{2})\\.[mM]\\cJ$/';
  const copy = makePatternCopy({ after: () => {} }, 'dnb-r23ok-cJ-', literal);
  assert.ok(copy.scriptPath.endsWith('update-state.mjs'), 'fixture premise: the mutated copy exists');
  const at = literal.lastIndexOf('/');
  const text = new RegExp(literal.slice(1, at), literal.slice(at + 1));
  assert.equal(text.source, '^briefing-(' + R23_BS + 'd{4}-' + R23_BS + 'd{2}-' + R23_BS + 'd{2})'
    + R23_BS + '.[mM]' + R23_BS + 'cJ$', 'fixture premise: the copy carries \\cJ, not an LF');
  const names = ['md', 'mD', 'Md', 'MD'].map((ext) => 'briefing-' + RUN_DATE + '.' + ext + R23_LT.LF);
  assert.deepEqual([...names].sort(), ['briefing-' + RUN_DATE + '.mD' + R23_LT.LF,
    'briefing-' + RUN_DATE + '.MD' + R23_LT.LF, 'briefing-' + RUN_DATE + '.Md' + R23_LT.LF,
    'briefing-' + RUN_DATE + '.md' + R23_LT.LF].sort(),
    'fixture premise: \\cJ is LF (0x0A), so each spelling carries a trailing LF');
  assert.ok(names.every((n) => n.charCodeAt(n.length - 1) === 10), 'every derived name ends in the LF'
    + ' the control escape stands for');
  t.diagnostic('\\cJ re-derived in process: ' + JSON.stringify(names));
});
/**
 * THE FIRST TRIPWIRE'S OWN CONSTRUCT, as a literal: the negated shorthand \D, which
 * the round-23 allowlist refuses BY NAME because its member set cannot be enumerated.
 * It is the same shape R23_UNSUPPORTED[0] drives through the CLI; it lives here as a
 * named literal because the structural row below drives the same construct against
 * the witness trees and the allowlist-removed mutant.
 */
const NEGATED_SHORTHAND_LITERAL = '/^briefing-(' + R23_BS + 'd{4}-' + R23_BS + 'd{2}-'
  + R23_BS + 'd{2})' + R23_BS + '.[mM]' + R23_BS + 'D$/';
// ===========================================================================
// ROUND 31 - THE SOUNDNESS ARGUMENT, REBUILT WITHOUT THE INFERENCE.
//
// Round 30's version of this row argued from the harness's OWN refusal to admit a
// tree ("rule 1 refused it", "rule 3 refused it") - an argument that was measured
// false on SW42-1, where every one of the four legs passed while the tree stood 28
// rows down. The row below makes the claim in the only currency that cannot be
// faked: WHAT THE ENGINE DID, measured by RUNNING the row machinery on each
// witness tree and by RUNNING the whole f24 harness on it in a child process.
//
// THE CLAIM. With the tripwire gate deleted, the ONLY way one of the 28 GATED rows
// of THIS FILE can fail to run is a valid HARDENING_PIN_REVISION declaration. So on
// ANY tree - the shipped one, the four attack trees, or a tree with the allowlist
// REMOVED - a no-declaration run of f24 must produce ZERO SKIP lines IN ITS GATED
// ROWS, and each tree must be refused or fail LOUDLY. "The mutant with the allowlist
// removed goes RED" is the no-declaration direction of DoD 2, built here rather than
// inferred. The scope is the gated rows, not the whole suite: the ten unrelated
// host/fixture skips are named in the skip-path note above.
//
// The four builders below are the two roles' own attack constructions, reduced to
// the ONE edit that makes each an adversary. They are KEPT because ROWS USE them -
// R23-STRUCTURAL-INVARIANT uses r23AllowlistRemovedSource (right below) and the five
// witness builders above it, and R23-NO-SKIP-OUTSIDE-DECLARATION uses the four
// attack-tree builders below (r31CallSiteShadowSource, r31ReassignedGateFnSource and
// the two r31DecoyCarrierSource carriers). Round 31 wrote "this row USES them" for
// all of them, which was imprecise; nothing in this file reads their text to decide
// whether a row may run.
// ===========================================================================
/**
 * COPY THE WITNESS TREES' OWN EDIT ONTO A REAL TREE.
 *
 * Round 23's tripwires exist for exactly one edit: a tree whose walk stopped
 * REFUSING the constructs it cannot enumerate - the F36-4 mutant, which restores
 * d76c04d's literal reading of the negated shorthands. That is the "allowlist
 * removed" tree this round must show going RED with no declaration.
 */
function r23AllowlistRemovedSource(src) {
  const OLD = [
    "    if (esc === 'D' || esc === 'W' || esc === 'S') {",
    "      fail('the negated shorthand ' + JSON.stringify('" + R23_BS + R23_BS + "' + esc)",
    "        + ', whose member set this walk cannot enumerate');",
    "    }",
  ].join(String.fromCharCode(10));
  const NEW = [
    "    if (esc === 'D' || esc === 'W' || esc === 'S') {",
    "      return [esc];   // ROUND 31: the allowlist REMOVED (the F36-4 mutant reading)",
    "    }",
  ].join(String.fromCharCode(10));
  assert.ok(src.includes(OLD), 'fixture premise: the shipped source must carry the round-23'
    + ' allowlist refusal this builder removes (a moved anchor must redden this row, not hollow it)');
  const built = src.replace(OLD, NEW);
  assert.notEqual(built, src, 'fixture premise: the allowlist removal must land');
  assert.ok(!built.includes('whose member set this walk cannot enumerate')
    || built.includes('esc === \'b\''), 'fixture premise: the negated-shorthand refusal is gone');
  return built;
}

/**
 * NODE'S OWN SUMMARY, CROSS-CHECKED AGAINST THE TEXT PATTERN WE WROTE (round 34, SW45-F2).
 *
 * The skip counter this file has always used - `(out.match(/^# SKIP|^ok \d+ - .*# SKIP/gm) || []).length` -
 * is a TAP TEXT REGEX, and it is the ONLY evidence for "no GATED row skipped" on every attack
 * tree (assert.equal(run.skipped, 0)). It is CORRECT today and it agrees with node, but it is
 * CONTENT-BASED: a reporter spelling change, or any reporter that reports a skip without that
 * line shape, makes it read 0 while rows actually skipped, and the assertion above it passes.
 * That is the "guard that can be fooled" defect class this run exists to close, and the remedy
 * was unused: parse node's OWN summary line for the same quantity and require the two to AGREE.
 *
 * The same treatment is applied to the failing-row counter (`^not ok ` vs node's `# fail N`),
 * so every count this harness asserts on is node's own number as well as ours, and to node's
 * internal total (tests == pass + fail + skipped), so the three counters are tied to the total
 * node printed. This helper FAILS LOUDLY when a summary line is missing, duplicated or
 * unparseable, because a stand-down that prints no summary must never read as a zero.
 */
function r31NodeSummaryCount(out, key, label) {
  const re = new RegExp('^# ' + key + ' ([0-9]+)$', 'gm');
  const seen = [...out.matchAll(re)].map((m) => Number(m[1]));
  assert.equal(seen.length, 1, label + ": node's own TAP summary must carry EXACTLY ONE '# " + key
    + " N' line at column 0; it carries " + seen.length + '. A missing or duplicated summary line is'
    + ' the silent stand-down this cross-check exists to catch. Output head: '
    + JSON.stringify(String(out).slice(0, 200)));
  return seen[0];
}
/**
 * The three cross-checks in one place, so every spawn path in this file measures the same way.
 * `notOk` and `skipped` are the TEXT counts the callers computed; node's own summary is the
 * witness. Throws (assert) on any disagreement, on a missing summary line, or on a total that
 * does not equal pass + fail + skipped.
 *
 * ROUND 35 (Sub-1): the callers no longer RETURN those text counts. Both spawn paths return
 * r31NodeCountedResult(...), built from the object this helper returns, so the numbers the
 * decision sites compare are node's own even though the pattern is still computed here as the
 * other half of the comparison. The pattern stays visible in every spawn's diagnostic.
 *
 * ROUND 36 (verify-02e8cc2 F3): r31NodeCountedResult is the ONLY caller of this helper. It
 * derives both text patterns from the raw TAP and cross-checks them here itself, so a spawn can
 * neither skip the cross-check nor supply node's numbers - the callers pass (status, out, label).
 */
function r31CrossCheckNodeSummary(out, counts, label) {
  const nodeFail = r31NodeSummaryCount(out, 'fail', label);
  const nodeSkipped = r31NodeSummaryCount(out, 'skipped', label);
  const nodePass = r31NodeSummaryCount(out, 'pass', label);
  const nodeTests = r31NodeSummaryCount(out, 'tests', label);
  assert.equal(counts.notOk, nodeFail, label + ': the count of ^not ok ROWS and the summary line'
    + ' "# fail N" DISAGREE (' + counts.notOk + ' vs ' + nodeFail + '). A text pattern is not evidence'
    + ' on its own.');
  assert.equal(counts.skipped, nodeSkipped, label + ': the TAP SKIP-LINE PATTERN and the summary line'
    + ' "# skipped N" DISAGREE (' + counts.skipped + ' vs ' + nodeSkipped + '). If the pattern reads'
    + ' fewer skips than node reports, a gated row can skip while assert.equal(run.skipped, 0) still'
    + ' passes - which is the whole claim this file exists to measure.');
  assert.equal(nodeTests, nodePass + nodeFail + nodeSkipped, label + ': the summary does not add up:'
    + ' "# tests" ' + nodeTests + ' != "# pass" ' + nodePass + ' + "# fail" ' + nodeFail
    + ' + "# skipped" ' + nodeSkipped + '.');
  return { nodeTests, nodePass, nodeFail, nodeSkipped };
}
/**
 * THE RESULT EVERY DECISION SITE READS CARRIES NODE'S OWN NUMBERS (round 35, sweep-46 Sub-1).
 *
 * BEFORE THIS HELPER, both spawn paths cross-checked node's summary and then RETURNED the TEXT
 * PATTERNS they had computed - `skipped` from /^# SKIP|^ok \d+ - .*# SKIP/gm and `notOk` from
 * /^not ok /gm - so every `assert.equal(run.skipped, 0)` and every `run.notOk > 0` still compared
 * the pattern, and node's own number was only a tripwire INSIDE the cross-check. That pattern is
 * BLIND to node's canonical INDENTED nested-subtest skip (MEASURED: a TAP whose '# skipped' is 1
 * and whose only skip line is '    ok 1 - child row # SKIP host condition' matches it ZERO times),
 * which is the same 'a text pattern is not evidence on its own' defect class the cross-check
 * exists to close. The cross-check refuses EVERY divergence by throwing, so this binding cannot be
 * observed through a divergence; it is therefore one function, called by both spawn paths, whose
 * only counter input is node's parsed summary - and the R31-SKIP-WITNESS row probes it directly
 * with a fabricated summary, so the binding is measured, not just read.
 */
function r31NodeCountedResult(status, out, label) {
  // ROUND 36 (verify-02e8cc2 F3): THE CROSS-CHECK IS HERE, AND NOBODY CAN HAND THIS FUNCTION A
  // NUMBER. It used to take the parsed summary as its third argument, so the round-35 source pin -
  // which asserts the CALL SPELLING `return r31NodeCountedResult(` - would have stayed green for a
  // future edit that passed the TEXT COUNTS as that object
  // (`r31NodeCountedResult(r.status, out, { nodeFail: notOk, nodeSkipped: skipped })`), restoring
  // exactly the pattern binding Sub-1 removed. The third argument is now the LABEL: this function
  // derives both text patterns from `out` itself, calls the cross-check itself, and returns node's
  // numbers. A summary-shaped third argument is ignored - the R31-SKIP-WITNESS row measures that.
  const patternNotOk = (String(out).match(/^not ok /gm) || []).length;
  const patternSkipped = (String(out).match(/^# SKIP|^ok \d+ - .*# SKIP/gm) || []).length;
  const nodeSummary = r31CrossCheckNodeSummary(out, { notOk: patternNotOk, skipped: patternSkipped }, label);
  return { status, out, notOk: nodeSummary.nodeFail, skipped: nodeSummary.nodeSkipped,
    nodeTests: nodeSummary.nodeTests, nodePass: nodeSummary.nodePass, patternNotOk, patternSkipped };
}

/** One f24 process on a tree that carries that tree's own scripts/update-state.mjs. */
function runF24OnTree(t, label, treeSourceText) {
  const root = tempDir(t, 'dnb-r31-tree-');
  // The same MINIMAL layout pin-load.sh builds: the copied tree plus the CURRENT
  // test files, so the file under test and the harness under test are this
  // revision's. `new Function('return import')()` would be a dynamic import of a
  // scoped path; the plain copy is what the archived legs already do.
  cpSync(join(SKILL_ROOT, 'scripts'), join(root, 'scripts'), { recursive: true });
  cpSync(join(SKILL_ROOT, 'tests'), join(root, 'tests'), { recursive: true });
  cpSync(join(SKILL_ROOT, 'briefings'), join(root, 'briefings'), { recursive: true });
  // The test file also READS the shipped example and SKILL.md at load time, so a tree without
  // them dies at IMPORT with ENOENT and measures nothing (MEASURED while building this row).
  cpSync(join(SKILL_ROOT, 'examples'), join(root, 'examples'), { recursive: true });
  cpSync(join(SKILL_ROOT, 'reference'), join(root, 'reference'), { recursive: true });
  cpSync(join(SKILL_ROOT, 'SKILL.md'), join(root, 'SKILL.md'));
  cpSync(join(SKILL_ROOT, 'README.md'), join(root, 'README.md'));
  if (treeSourceText !== null) {
    writeText(join(root, 'scripts', 'update-state.mjs'), treeSourceText);
  }
  // THE CHILD MUST NOT INHERIT THE PARENT'S node:test CONTEXT. MEASURED: with
  // NODE_TEST_CONTEXT inherited, `node --test` in the child prints 'node:test run() is being
  // called recursively within a test file. skipping running files' and runs NOTHING (exit 0,
  // zero tests) - a silently empty measurement. Deleting the variable is what makes the child a
  // real run; the row asserts a NON-EMPTY summary below, so an empty child can never pass.
  const childEnv = { ...process.env };
  delete childEnv.NODE_TEST_CONTEXT;
  // ROUND 34 (SW45-F6): AND THE CHILD MUST NOT INHERIT A DECLARATION EITHER. MEASURED
  // asymmetry: runChild() below deletes HARDENING_PIN_REVISION as well, this spawn did not.
  // It is UNREACHABLE today - every caller of this function sits inside a row the allowlist
  // gate stands down under a declaration, so a declared run never reaches the spawn - and it
  // was already LOUD if it were reached (a child that inherited the declaration reports
  // skipped=28 and the caller's assert.equal(run.skipped, 0) goes RED). The delete makes the
  // two spawn paths agree, so no child root can be the one place where an ambient declaration
  // decides a verdict.
  delete childEnv.HARDENING_PIN_REVISION;
  // AND THE CHILD MUST NOT ITSELF SPAWN GRANDCHILDREN: this row is in the child too, and
  // without this the spawn recurses until the timeout (MEASURED when this row was built:
  // ETIMEDOUT at 300 s). The guard is on the SPAWN only - every in-process leg below
  // still runs in the child.
  //
  // CORRECTED BY ROUND 33 (verify-8ef3d01 F4(c) / sweep 44 SW44-7): that recursion is NOT
  // reachable from a non-'1' ambient value. This line OVERWRITES whatever the child
  // inherited, and MEASURED, the whole f24 file with R31_CHILD_RUN=true is
  // 126/125/1/0 EXIT 1 in 71 s with R31-CHILD-SWITCH-UNBACKED as the only red - a loud
  // failure, not a hang. The round-32 report's limitation #2 said otherwise and is wrong.
  //
  // ROUND 32: THE SWITCH IS NO LONGER THE EVIDENCE. The bare variable stood the two
  // HIGH rows down (sweep 43 S43-1), so the harness also writes a MARKER into the root
  // the child runs in, and the child stands a row down only when BOTH are present
  // (R31_IS_SPAWNED_CHILD). A variable with no marker behind it FAILS the gated rows
  // loudly. The marker is removed in the finally block, so no later measurement - not
  // even a second call in the same test file - can see a stale one.
  //
  // ROUND 33 (F1/SW44-1): THE NONCE IS DRAWN HERE, IN THE SPAWNING PROCESS, AND THE
  // MARKER IS NAMED FOR IT. A fixed name plus a fixed content is a recipe any caller
  // can follow by hand (sweep 44 reproduced exactly that against round 32's bytes);
  // a value drawn from the CSPRNG cannot be followed, so the only way to have this
  // marker is to have drawn the nonce this spawn handed to its own child. This is the
  // ONE place in the SPAWN PATH that writes the marker - and the only place that writes it
  // for a child that will RUN. CORRECTED, round 34 (SW45-F4): the sentence used to say "the
  // ONE place in the file that writes the marker", which is false - leg (1b) of
  // R31-CHILD-SWITCH-UNBACKED writes thirteen marker constructions by hand, and that row's
  // leg (3) writes the same corroborating artefact through these two helpers. Those are
  // measurements of the guard, not spawns.
  const nonce = r31NewChildRunNonce();
  childEnv.R31_CHILD_RUN = '1';
  childEnv.R31_CHILD_RUN_NONCE = nonce;
  const markerPath = join(root, r31ChildRunMarkerName(nonce));
  writeText(markerPath, r31ChildRunMarkerContent(nonce));
  let r;
  try {
    r = spawnSync(process.execPath, ['--test', '--test-concurrency=1',
      '--test-reporter=tap', 'tests/hardening-2026-10-11-f24.test.mjs'],
    { encoding: 'utf8', cwd: root, timeout: 300_000, env: childEnv });
  } finally {
    rmSync(markerPath, { force: true });
  }
  if (r.error) throw r.error;
  const out = String(r.stdout || '') + String(r.stderr || '');
  assert.ok(/# (tests|pass|fail|skipped) /.test(out), label + ': the child run produced NO summary'
    + ' line, so it measured NOTHING (the nested-node:test failure mode). out: '
    + JSON.stringify(out.slice(0, 300)));
  const summary = (out.match(/^# (tests|pass|fail|skipped) .*$/gm) || []).join(' | ');
  // ROUND 34 (SW45-F2): THE TEXT COUNTERS ARE CROSS-CHECKED AGAINST NODE'S OWN SUMMARY.
  // The skip count below is the ONLY evidence for "no GATED row skipped" on every attack
  // tree, and on its own it is a pattern that a reporter change can make read 0 while rows
  // skipped. node's own '# skipped N' / '# fail N' / '# tests N' lines are the witness, and a
  // disagreement FAILS THIS ROW rather than quietly returning 0.
  //
  // ROUND 36 (verify-02e8cc2 F3): the cross-check itself - and the derivation of both text
  // patterns - now lives INSIDE r31NodeCountedResult, which takes (status, out, label). This
  // spawn cannot supply a number at all, so the binding cannot be satisfied by call spelling.
  const run = r31NodeCountedResult(r.status, out, label);
  t.diagnostic('R31 tree [' + label + '] exit=' + r.status + ' signal=' + r.signal
    + ' spawnError=' + (r.error ? String(r.error.message).slice(0, 120) : 'none')
    + ' outLen=' + out.length + ' notOk=' + run.patternNotOk + ' nodeFail=' + run.notOk
    + ' skipLines=' + run.patternSkipped + ' nodeSkipped=' + run.skipped
    + ' nodeTests=' + run.nodeTests + ' :: ' + summary
    + ' :: head=' + JSON.stringify(out.slice(0, 300)));
  // ROUND 35 (Sub-1): the RETURNED counters are node's own parsed numbers, not the text patterns
  // the diagnostic above prints beside them (skipLines=, notOk=). The cross-check has already
  // asserted the two agree, so nothing is hidden - and a decision site can no longer read the
  // pattern by accident.
  return run;
}

test("F32-1-EXHAUSTIVE [MEDIUM, coverage]: the candidate list is exactly the four spellings DATED_BRIEFING_NAME accepts - the count is derived from the pattern's own source, and no three-character extension is accepted", () => {
  // This row is decided by the PATTERN, which the pin carries as its own copy
  // (DATED_BRIEFING_NAME_PREMISE): the behavioural half is the four F32-1-* rows
  // above, driven through the shipped CLI. Nothing is imported from the script,
  // so the file keeps its import list and still LOADS on 7e166cb, where
  // update-state.mjs exported nothing at all.
  const stem = "briefing-" + RUN_DATE + ".";
  const accepted = ["md", "MD", "mD", "Md"].map((e) => stem + e);
  assert.deepEqual([...accepted].sort(), [stem + "Md", stem + "MD", stem + "mD", stem + "md"].sort(),
    "fixture premise: the four spellings of a two-slot one-character class, sorted");
  for (const n of accepted) {
    assert.ok(DATED_BRIEFING_NAME_PREMISE.test(n), "F32-1-EXHAUSTIVE: every spelling the arm probes must be a"
      + " name the pattern accepts, so the arm never reads a document that is not this run's: " + n);
  }
  for (const ext of ["mdx", "MdX", "mdd", "m", ""]) {
    assert.ok(!DATED_BRIEFING_NAME_PREMISE.test(stem + ext), "F32-1-EXHAUSTIVE: the extension is exactly TWO"
      + " one-character slots, so it must NOT accept ." + ext + " - the count FOUR is a property of the"
      + " pattern and not of this file");
  }
  assert.ok(!DATED_BRIEFING_NAME_PREMISE.test("x" + stem + "md"), "F32-1-EXHAUSTIVE: the anchored stem must"
    + " reject a PREFIXED name");
  assert.ok(!DATED_BRIEFING_NAME_PREMISE.test(stem + "mdx"), "F32-1-EXHAUSTIVE: and a SUFFIXED name");
  assert.ok(!DATED_BRIEFING_NAME_PREMISE.test(stem.replace(RUN_DATE, "2026-10-1") + "md"),
    "F32-1-EXHAUSTIVE: and a two-digit date");
});

test("F32-1-CANDIDATE-EXCLUSION [MEDIUM, coverage]: a run-date document whose extension or stem the pattern REJECTS must still be RECORDED (nothing reads it), and it is the candidate list alone that excludes it", (t) => {
  // The other side of F32-1: the arm must not read names DATED_BRIEFING_NAME
  // rejects. This is where an over-WIDE candidate list would show up - the
  // misspelling below is a refused document in the own directory's container,
  // reached only if the arm probed a name the pattern does not accept.
  const doc = refusedBriefing();
  refusedByVerdict(doc, "the refused fixture");
  // (a) Names BRIEFING_DOC ADMITS to the walk but DATED_BRIEFING_NAME rejects. The
  // walk considers these files and the dated-name pattern is the only reason the
  // run does not read them, so a run over one of them MUST still record.
  const WALK_CONSIDERED = [
    { name: "briefing-2026-10-1.md", why: "a TWO-DIGIT day - the date field is exactly four-four-two" },
    { name: "xbriefing-" + RUN_DATE + ".md", why: "a PREFIX before the contract stem - the leading '^' anchor" },
    { name: "briefing-26-10-12.md", why: "a TWO-DIGIT year - the date field is exactly four-four-two" },
  ];
  for (const c of WALK_CONSIDERED) {
    assert.ok(!DATED_BRIEFING_NAME_PREMISE.test(c.name), "fixture premise: " + c.name + " must be a name the"
      + " ANCHORED pattern REJECTS (" + c.why + ")");
    assert.ok(/\.md$/i.test(c.name), "fixture premise: BRIEFING_DOC (/\.md$/i, update-state.mjs:80) still"
      + " matches " + c.name + ", so it is a file the WALK considers, and the only reason the run does not"
      + " read it is that the dated-name pattern rejects it");
    const run = makeRun(t, "dnb-f321-excl-", { extras: { [c.name]: doc } });
    const upd = runUpdate(run);
    assertVerdictCase(upd, "[" + c.name + "] the run");
    assert.equal(upd.status, 0, "F32-1-CANDIDATE-EXCLUSION: " + c.name + " is NOT this run's document (the"
      + " pattern REJECTS it: " + c.why + "), so nothing may read it and the run must RECORD. A refusal here"
      + " would mean the candidate list or the pattern had gone WIDE. Observed status " + upd.status
      + ", stderr " + JSON.stringify(upd.stderr.slice(0, 300)));
    assert.equal(upd.recorded, true, "F32-1-CANDIDATE-EXCLUSION: the run must record over " + c.name);
    assert.equal(run.lastBriefingDate(), RUN_DATE, "the recorded state must name the run date. Observed "
      + run.lastBriefingDate());
  }
  // (b) A name the WALK already excludes, because BRIEFING_DOC (/\\.md$/i) is an
  // INDEPENDENT gate: a three-character extension never reaches the dated-name
  // test at all. Recorded too, and the row documents which gate excludes it.
  const WALK_EXCLUDED = [{ name: "briefing-" + RUN_DATE + ".mdx", why: "BRIEFING_DOC's trailing '/\\.md$/i'" }];
  for (const c of WALK_EXCLUDED) {
    assert.ok(!/\.md$/i.test(c.name), "fixture premise: BRIEFING_DOC must reject " + c.name);
    assert.ok(!DATED_BRIEFING_NAME_PREMISE.test(c.name), "fixture premise: and so must the dated-name pattern");
    const run = makeRun(t, "dnb-f321-walkexcl-", { extras: { [c.name]: doc } });
    const upd = runUpdate(run);
    assertVerdictCase(upd, "[" + c.name + "] the run");
    assert.equal(upd.status, 0, "F32-1-CANDIDATE-EXCLUSION: " + c.name + " never reaches the by-name arm,"
      + " because " + c.why + " excludes it from the walk. The run must RECORD. Observed status "
      + upd.status + ", stderr " + JSON.stringify(upd.stderr.slice(0, 300)));
    assert.equal(upd.recorded, true, "F32-1-CANDIDATE-EXCLUSION: the run must record over " + c.name);
  }
});

// ===========================================================================
// F32-3 (fix round 20, sweep 32) - THE SEPARATOR CLASS IS FINITE, SO IT IS
// PINNED EXHAUSTIVELY. THREE readers decide a run's record here, and they do NOT
// read the same vocabulary (F33-A, round 21 - the round-20 header claimed they
// did):
//   * readHeading()'s separator   /^(#{2,3})\s+(.*)$/ and its marks-only twin
//     /^(#{2,3})\s+$/            (sections.mjs:353) - the BUILT-IN \s
//     escape, which is the ECMAScript WhiteSpace set but is NOT the constant
//   * titleOfBareLine()'s separator /^#\s+(.*)$/ (sections.mjs:321) - the
//     same built-in \s escape
//   * contentPrefix()'s prefix scan, which SKIPS a class member without
//     consuming an indentation column (sections.mjs:280) - THIS is the only
//     reader of the ECMASCRIPT_WHITESPACE CONSTANT (sections.mjs:258, :291)
// MEASURED (round 21, F33-A), so the distinction is not pedantic: removing
// U+2000 from the CONSTANT reddens F32-3-PREFIX alone (F32-3-HEADING-SEP-2000
// stays GREEN, exactly as the false round-20 message could not explain);
// narrowing READHEADING'S SEPARATOR reddens F32-3-HEADING-SEP-2000 alone; and
// narrowing TITLEOFBARELINE'S SEPARATOR reddens F32-3-TITLE-SEP-2000 alone.
// Sweep 32 measured that narrowing any of them to [ \t\u00A0]+ - or trimming
// U+2009 out of contentPrefix's class - leaves the TAB and NBSP pins of round 19
// GREEN while a heading or title separated by U+2000/U+3000/U+FEFF, or a heading
// behind a U+2009 prefix, is RECORDED. Round 19 pinned ONE member of the class
// per reader; the class is FINITE, so unlike the strip witnesses of F32-2 this
// set is a genuine closure and every visible member is pinned below.
//
// THE MEMBERS PINNED ARE THE NINETEEN the class enumerates that a DOCUMENT LINE
// can carry: TAB, SP, NBSP, U+1680, U+2000..U+200A (eleven), U+202F, U+205F,
// U+3000 and U+FEFF - enumerated from the SOURCE with
//   node .hardening/fix-round-20/probe-ws.mjs
// (raw output .hardening/fix-round-20/log/ws-roles.log). The class's other
// members are the line terminators LF, VT, FF, CR, U+2028 and U+2029: a
// terminator cannot separate two tokens ON a line, because contentLines()
// (sections.mjs:233-235) splits the document there first. The F32-3-LINE-
// TERMINATORS row below pins that boundary by measurement rather than asserting
// it. U+0085 NEL is NOT a class member (sections.mjs:203-205 says why) and is
// pinned by SA-26-2.
//
// MEASURED, one member at a time on fresh copies of this tree, 89-row file
// (.hardening/fix-round-20/log/WS3-drop-*.tap):
//   * 17 of the 23 class removals that CAN change a line's prefix redden
//     F32-3-PREFIX - every member from NBSP and U+1680 through U+2009,
//     U+200A, U+202F, U+205F, U+3000 and U+FEFF.
//   * SP and TAB do NOT redden it: contentPrefix() consumes them in the branch
//     ABOVE the class (sections.mjs:287), so removing them from the class leaves
//     the prefix scan identical for every witness. They ARE pinned as heading
//     and title SEPARATORS instead (F32-3-HEADING-SEP-SP/TAB,
//     F32-3-TITLE-SEP-SP/TAB) - and those rows redden under the [ \t\u00A0]+
//     NARROWING of readHeading()'s and titleOfBareLine()'s separator that sweep
//     32 measured (round 21 re-measured it: 632/631/1, the red row being
//     F32-3-HEADING-SEP-2000).
//
//   * F33-A (round 21) CORRECTS THE MECHANISM THIS BLOCK USED TO STATE. The two
//     separator rows do NOT pin ECMASCRIPT_WHITESPACE: readHeading()
//     (sections.mjs:353, the function start; its built-in \s is on :356) and
//     titleOfBareLine() (:321, the function start, its built-in \s on :322) use the BUILT-IN \s
//     escape, and the constant at :258 is read ONLY by contentPrefix() (:291).
//     MEASURED on failing copies: removing U+2000 from the constant reddens
//     F32-3-PREFIX ALONE and leaves F32-3-HEADING-SEP-2000 GREEN, while
//     narrowing readHeading()'s \s to a class without U+2000 reddens
//     F32-3-HEADING-SEP-2000 ALONE. The rows are discriminating tripwires either
//     way; only the prose was wrong, and it now names the reader each row
//     actually pins.
//   * the SIX line terminators cannot redden anything here: contentLines()
//     splits the document before any prefix scan sees them, which
//     F32-3-LINE-TERMINATORS pins by measurement.
// The narrowing direction - [ \t\u00A0]+ for either separator, or
// ECMASCRIPT_WHITESPACE trimmed of U+2009 for the prefix - is the direction
// sweep 32 measured GREEN, and it reddens these rows: the U+2009, U+2000,
// U+3000 and U+FEFF prefixes all redden F32-3-PREFIX under a class that has lost
// their member, which is exactly the class-removal measurement above. Raw TAP:
// .hardening/fix-round-20/log/, table
// .hardening/batches/fix-round-20-report.md.
// ===========================================================================

/** Every ECMASCRIPT_WHITESPACE member a document LINE can carry, from the source. */
const F32_3_CLASS_MEMBERS = [
  { tag: "TAB", text: "\t", label: "TAB (U+0009)" },
  { tag: "SP", text: " ", label: "SPACE (U+0020)" },
  { tag: "NBSP", text: "\u00A0", label: "NBSP (U+00A0)" },
  { tag: "1680", text: "\u1680", label: "U+1680 OGHAM SPACE MARK" },
  { tag: "2000", text: "\u2000", label: "U+2000 EN QUAD" },
  { tag: "2001", text: "\u2001", label: "U+2001 EM QUAD" },
  { tag: "2002", text: "\u2002", label: "U+2002 EN SPACE" },
  { tag: "2003", text: "\u2003", label: "U+2003 EM SPACE" },
  { tag: "2004", text: "\u2004", label: "U+2004 THREE-PER-EM SPACE" },
  { tag: "2005", text: "\u2005", label: "U+2005 FOUR-PER-EM SPACE" },
  { tag: "2006", text: "\u2006", label: "U+2006 SIX-PER-EM SPACE" },
  { tag: "2007", text: "\u2007", label: "U+2007 FIGURE SPACE" },
  { tag: "2008", text: "\u2008", label: "U+2008 PUNCTUATION SPACE" },
  { tag: "2009", text: "\u2009", label: "U+2009 THIN SPACE" },
  { tag: "200A", text: "\u200A", label: "U+200A HAIR SPACE" },
  { tag: "202F", text: "\u202F", label: "U+202F NARROW NO-BREAK SPACE" },
  { tag: "205F", text: "\u205F", label: "U+205F MEDIUM MATHEMATICAL SPACE" },
  { tag: "3000", text: "\u3000", label: "U+3000 IDEOGRAPHIC SPACE" },
  { tag: "FEFF", text: "\uFEFF", label: "U+FEFF ZWNBSP / BOM" },
];
assert.equal(F32_3_CLASS_MEMBERS.length, 19, "fixture premise: this table is the source's class member by member;"
  + " a member added to ECMASCRIPT_WHITESPACE must be added here too, so this count is the tripwire");

for (const m of F32_3_CLASS_MEMBERS) {
  test("F32-3-HEADING-SEP-" + m.tag + " [MEDIUM, coverage]: a gate-refused document whose ONLY counted \"## \" heading is separated by " + m.label + " must not be recorded", (t) => {
    const { title, body } = demotedRefused();
    const md = [title, "##" + m.text + "Global", body, ROUND19_SOURCES_TAIL].join("\n");
    const rh = readHeading("##" + m.text + "Global");
    assert.ok(rh !== null && rh.level === 2 && rh.text === "Global", "fixture premise: the SHIPPED"
      + " readHeading() must read this line as \"## Global\" through its \\s+ separator - the class member "
      + m.label + " is what that separator matches. Observed: " + JSON.stringify(rh));
    const shape = guardShape(md);
    assert.equal(shape.headings, 1, "fixture premise: exactly ONE counted heading. Observed: " + JSON.stringify(shape));
    assert.equal(shape.contractSections, 1, "fixture premise: that heading must name the contract section"
      + " \"Global\". Observed: " + JSON.stringify(shape));
    const causes = gateVerdict(md);
    assert.ok(causes.length > 0, "fixture premise: gateVerdict() must refuse the document, so recording it is a"
      + " fail-open. Kinds: " + [...new Set(causes.map((c) => c.kind))].sort().join(", "));
    const run = makeRun(t, "dnb-f323-hs-" + m.tag + "-", { extras: { [join("out", "briefing-" + RUN_DATE + ".md")]: md } });
    const upd = runUpdate(run);
    assertVerdictCase(upd, "[heading separated by " + m.label + "] the run");
    const entry = refusedCaseEntry({ name: m.label }, upd, run);
    assert.equal(entry, null, "F32-3-HEADING-SEP-" + m.tag + ": readHeading()'s separator is"
      + " /^(#{2,3})\\s+(.*)$/ and its marks-only twin /^(#{2,3})\\s+$/ (sections.mjs:353). The separator is"
      + " the BUILT-IN \\s escape - the ECMAScript WhiteSpace set, which matches " + m.label + " - and NOT the"
      + " ECMASCRIPT_WHITESPACE constant (sections.mjs:258), which contentPrefix() alone reads (:291). So the"
      + " mechanism this row pins is readHeading()'s separator: NARROWING that separator (to [ \\t\\u00A0]+, or"
      + " to any class that has lost " + m.label + ") leaves this heading unread, the guard counts ZERO sections,"
      + " both disjuncts of the titled branch fail and the run is RECORDED while the gates refuse the same bytes."
      + " MEASURED (round 21, F33-A): REMOVING " + m.label + " from ECMASCRIPT_WHITESPACE leaves this row GREEN,"
      + " because the readers never consult that constant.\n" + (entry || ""));
  });

  test("F32-3-TITLE-SEP-" + m.tag + " [MEDIUM, coverage]: a gate-refused document whose H1 title is separated by " + m.label + " must not be recorded", (t) => {
    const { body } = demotedRefused();
    const md = ["#" + m.text + "Title", "## Global", body, ROUND19_SOURCES_TAIL].join("\n");
    const shape = guardShape(md);
    assert.equal(shape.headings, 1, "fixture premise: the H1 is not a counted section, so exactly ONE counted"
      + " heading. Observed: " + JSON.stringify(shape));
    assert.equal(shape.contractSections, 1, "fixture premise: that heading must name \"Global\". Observed: "
      + JSON.stringify(shape));
    const causes = gateVerdict(md);
    assert.ok(causes.length > 0, "fixture premise: gateVerdict() must refuse the document, so recording it is a"
      + " fail-open. Kinds: " + [...new Set(causes.map((c) => c.kind))].sort().join(", "));
    const run = makeRun(t, "dnb-f323-ts-" + m.tag + "-", { extras: { [join("out", "briefing-" + RUN_DATE + ".md")]: md } });
    const upd = runUpdate(run);
    assertVerdictCase(upd, "[title separated by " + m.label + "] the run");
    const entry = refusedCaseEntry({ name: m.label }, upd, run);
    assert.equal(entry, null, "F32-3-TITLE-SEP-" + m.tag + ": the guard's title reader asks titleOfBareLine(),"
      + " /^#\\s+(.*)$/ (sections.mjs:321). Its separator is the BUILT-IN \\s escape - the ECMAScript"
      + " WhiteSpace set, which matches " + m.label + " - and NOT the ECMASCRIPT_WHITESPACE constant"
      + " (sections.mjs:258), which contentPrefix() alone reads (:291). So the mechanism this row pins is"
      + " titleOfBareLine()'s separator: NARROWING that separator (to [ \\t\\u00A0]+, or to any class that has"
      + " lost " + m.label + ") leaves the H1 unread as a title, so the TITLE-LESS branch (sections.length >="
      + " A_BRIEFING_SECTION_COUNT, three) governs a document carrying ONE counted section and the run is"
      + " RECORDED while the gates refuse the same bytes. MEASURED (round 21, F33-A): REMOVING " + m.label
      + " from ECMASCRIPT_WHITESPACE leaves this row GREEN, because the readers never consult that constant.\n"
      + (entry || ""));
  });
}

test("F32-3-PREFIX [MEDIUM, coverage]: every class member that strips WITHOUT consuming a column can stand between the line start and a counted \"## \" heading, and the heading must still be read", (t) => {
  // contentPrefix() (sections.mjs:280) skips every ECMASCRIPT_WHITESPACE
  // member WITHOUT consuming a column, so a heading behind any of them is the
  // heading the writer meant - UNLESS the member is SP or TAB, which the branch
  // above the class consumes as ONE column each. THE WITNESS IS THEREFORE
  // "member + ONE SPACE": with the member in the class the scan skips it for
  // free and then consumes the space, leaving a single column, so readHeading()
  // reads the heading; with the member removed from the class the scan stops
  // there, consumes that column as unrelated content, AND the space as a second
  // column, so the line no longer begins with the marks and the guard counts
  // zero sections. That is what makes the SP and TAB members measurable here as
  // well: for them the two columns exceed nothing near the bound, but the line
  // is still not a heading without the class.
  const PREFIX_MEMBERS = F32_3_CLASS_MEMBERS;
  assert.equal(PREFIX_MEMBERS.length, 19, "fixture premise: all nineteen visible members, SP and TAB included");
  for (const m of PREFIX_MEMBERS) {
    const { title, body } = demotedRefused();
    // member + ONE SPACE: see the header above for why the space is part of the
    // witness for every member, SP and TAB included.
    const prefix = m.text + " ";
    const md = [title, prefix + "## Global", body, ROUND19_SOURCES_TAIL].join("\n");
    const rh = readHeading(prefix + "## Global");
    assert.ok(rh !== null && rh.level === 2 && rh.text === "Global", "fixture premise: the SHIPPED"
      + " readHeading() must see the heading behind the " + m.label + "+SPACE prefix: contentPrefix() skips the"
      + " member without consuming a column and then consumes the space as one. Observed: " + JSON.stringify(rh));
    const shape = guardShape(md);
    assert.equal(shape.headings, 1, "fixture premise: exactly ONE counted heading. Observed: " + JSON.stringify(shape));
    const causes = gateVerdict(md);
    assert.ok(causes.length > 0, "fixture premise: gateVerdict() must refuse the document, so recording it is a"
      + " fail-open. Kinds: " + [...new Set(causes.map((c) => c.kind))].sort().join(", "));
    const run = makeRun(t, "dnb-f323-px-" + m.tag + "-", { extras: { [join("out", "briefing-" + RUN_DATE + ".md")]: md } });
    const upd = runUpdate(run);
    assertVerdictCase(upd, "[heading behind a " + m.label + " prefix] the run");
    const entry = refusedCaseEntry({ name: "prefix " + m.label }, upd, run);
    assert.equal(entry, null, "F32-3-PREFIX " + m.label + ": contentPrefix() skips every ECMASCRIPT_WHITESPACE"
      + " member without consuming a column, so readHeading() - which reads through contentLine() and therefore"
      + " contentPrefix() - sees this heading. Removing " + m.label + " from the class makes contentPrefix() stop"
      + " there, the line no longer begins with the marks, the guard counts ZERO sections and the run is RECORDED"
      + " while the gates refuse the same bytes.\n" + (entry || ""));
  }
});

test("F32-3-LINE-TERMINATORS [LOW, boundary]: the six class members that are also mandatory line breaks DO match the shipped separator on a raw string, and contentLines() splits the same string first", () => {
  // LF, VT, FF, CR, U+2028 and U+2029 are ECMASCRIPT_WHITESPACE members AND
  // mandatory line breaks for contentLines() (sections.mjs:233-235), which splits
  // on every one of them. MEASURED, and NOT what a first reading suggests: the
  // separator class DOES match them - '##\\nGlobal' IS a heading to
  // readHeading() on a raw string - and the guard never asks that question,
  // because it hands readHeading() the SPLIT lines. So a terminator is a member
  // of the separator class that the DOCUMENT path cannot use as a same-line
  // separator, and this row pins both halves by measurement rather than asserting
  // the boundary. The class therefore has TWENTY-FIVE members: the nineteen with a
  // visible glyph pinned above, and these six.
  const TERMINATORS = ["\n", "\u000b", "\u000c", "\r", "\u2028", "\u2029"];
  assert.equal(TERMINATORS.length, 6, "the six mandatory breaks that are also ECMASCRIPT_WHITESPACE members");
  for (const ch of TERMINATORS) {
    const cp = "U+" + ch.codePointAt(0).toString(16).toUpperCase().padStart(4, "0");
    const line = "##" + ch + "Global";
    const rh = readHeading(line);
    assert.ok(rh !== null && rh.text === "Global", "F32-3-LINE-TERMINATORS: " + cp + " is a member of the class, so"
      + " the shipped separator matches it on a raw string - the '.*' is what stops at LF and CR, not the"
      + " separator. Observed: " + JSON.stringify(rh));
    const lines = contentLines(line);
    assert.equal(lines.length, 2, "F32-3-LINE-TERMINATORS: contentLines() must split \"##" + cp + "Global\" into two"
      + " lines, which is why the guard never asks readHeading() about the raw string. Observed: "
      + JSON.stringify(lines));
    assert.equal(lines[0], "##", "F32-3-LINE-TERMINATORS: the first line is the bare marks");
    assert.equal(lines[1], "Global", "F32-3-LINE-TERMINATORS: the second is a paragraph");
  }
});

// ===========================================================================
// ITEM 7 (sweep 32's ten unclassified GREEN rows) - CLASSIFIED, NOT PINNED.
//
// Each of the ten was re-measured at this revision on a fresh copy of the tree,
// the whole suite at --test-concurrency=1, one mutation at a time (raw TAP
// .hardening/fix-round-20/log/, table
// .hardening/batches/fix-round-20-report.md). The classification is:
//
//   * SEMANTIC NO-OP - the mutation cannot change any CLI decision:
//       F113-drop-up-eq   the first disjunct of "up === dir || TEMP_ROOT.test(up)"
//                         is unreachable: up = dirname(dir) equals dir only for
//                         the filesystem root, which is not a directory this
//                         guard is ever constructed over (and if it were, the
//                         second disjunct is false for it, so the arm ran there
//                         before this fix too). MEASURED: 89/89/0 on f24.
//       RH-hash-2-4       widening #{2,3} to #{2,4} adds a level-3 reader; the
//                         guard counts only "heading.level === 2" (update-state
//                         :177), so the count is unchanged. MEASURED: 89/89/0.
//       CPREFIX-tab-no-col  a TAB falling to the class test is skipped without a
//                         column instead of consuming one; every CLI path that
//                         can observe the count goes through strippedLine()'s
//                         own /^[ \t]+/ fallback as well, which erases the
//                         difference. MEASURED: 89/89/0.
//       CLINE-bound-2 and CLINE-bound-4  the bound is MASKED BY THE FALLBACK: a
//                         line whose raw prefix exceeds the bound is re-read
//                         through strippedLine(), which removes exactly the
//                         spaces and tabs that were counted, so the fallback
//                         answers for the SAME line that the un-mutated reader
//                         answers for. MEASURED: 89/89/0 for bound 2 (the
//                         narrowing) and 4 (the widening).
//   * WIDENING THAT CAN ONLY FAIL CLOSED:
//       STRIP-count-2-up  a strip that leaves ONE leading column of a heading the
//                         guard would otherwise read: the guard then counts ZERO
//                         sections and records, where the shipped reader refused.
//                         FAIL-CLOSED, and not reachable from the shipped
//                         configuration. MEASURED: 89/89/0 on f24; the sweeper's
//                         full-suite colour was GREEN too.
//       STRIP-star        the same shape: "/^[ \t]*/" on a ONE-column prefix
//                         removes nothing, and the guard records where the
//                         shipped reader refused. MEASURED: 89/89/0.
//       STRIP-add-nbsp    ADDING NBSP to the strip class strips MORE, never less,
//                         so it can only make the guard read a heading it would
//                         otherwise have missed - fail-closed. MEASURED: 89/89/0.
//       RH-single-sep / TB-single-sep / RH-marks-nbsp-narrow  requiring exactly
//                         ONE separator character makes a heading or title
//                         separated by two (or by a class member) UNREADABLE, so
//                         the guard counts fewer sections and records where the
//                         shipped reader refused - fail-closed in every case.
//                         MEASURED: 89/89/0 on f24 for all three; the sweep's
//                         full-suite colour was GREEN as well.
//   * DOCUMENTED, PLATFORM-LIMITED RESIDUAL - OBSERVABLE, FAIL-CLOSED, NOT
//     PORTABLY PINNABLE:
//       TEMP-mkdtemp-3    the macOS arm's second path segment '+': narrowing it to
//                         one character NARROWS the set of paths recognised as a
//                         system temp root, so the arm runs MORE often and the
//                         change can only ADD refusals - it is FAIL-CLOSED and
//                         cannot fail open.
//                         DIRECTION (regex level, measured): the shipped arm
//                         matches /var/folders/<x>/<y>/T for every y of one or
//                         more characters; the mutated arm matches only a
//                         ONE-character y. The round-20 text here said the
//                         mutation "lets a ONE-character second segment match" -
//                         that is FALSE, a one-character segment already matched
//                         [^/]+; the mutation RESTRICTS it.
//                         METHOD (sweep 33, re-derived and re-run by round 21):
//                         every earlier attempt failed for the same reason -
//                         TEMP_ROOT is ANCHORED at '^', so no path under a
//                         scratch root can ever match the macOS arm. A REAL
//                         /var/folders/ab/<32hex>/T was therefore built inside a
//                         PRIVATE MOUNT NAMESPACE
//                         ('unshare -r -m --propagation private' with a tmpfs on
//                         /var, discarded on exit; nothing outside the namespace
//                         is touched, and /var is read-only on this host so it
//                         cannot be built any other way). Two layouts:
//                           own = .../T/out, refused briefing-<date>.md one
//                           directory over at .../T/  -> shipped RECORDS; the
//                           narrowed guard REFUSES and names that document
//                           own = .../T itself, refused document in own/sub
//                           -> shipped RECORDS (maxDepth 0); the narrowed guard
//                           REFUSES and names the subdirectory document.
//                         WHY NO PIN IS COMMITTED: this would need a mount
//                         namespace and a writable /var at test time, which the
//                         suite cannot portably obtain, so a row for it would be
//                         a hollow pin on every other machine - the failure mode
//                         this file exists to avoid. The region is recorded as a
//                         DOCUMENTED RESIDUAL WITH ITS MEASUREMENT, not as a
//                         closed one and not as "unobservable".
//
// No other row from the ten is a GAP: the nine above are no-ops, masked by the
// guard's own fallback, or fail-closed widenings. The residual honesty: a
// mutation measured GREEN can still change behaviour in a region NONE of the
// pins reaches; that is what "unobserved" means, and it is recorded rather than
// claimed closed. No test row is added for the nine, because a row that cannot
// redden under its mutation would be a hollow pin.
// ===========================================================================

// ===========================================================================
// ===========================================================================
// ROUND 30 - THE CONTROLS, REBUILT SO THEY CANNOT SIT BEHIND THE GATE.
//
// Round 29's control legs lived AFTER `if (!r23AllowlistGate(t, ...)) return;`,
// so the verifier measured them SKIPPED in exactly the UNREFUSED state they exist
// to detect, and the round-29 invariant was falsified by two independent roles.
// The structural rule this round enforces: a check that decides whether the
test('R23-SCRATCH-CLEANUP [LOW, hygiene]: a scratch directory with NO test context is registered and can'
  + ' be swept, AND a directory the sweep cannot remove is REPORTED and STAYS REGISTERED - so the row can'
  + ' fail and a surviving leftover cannot be silent', (t) => {
  const orphan = tempDir({ after: () => {} }, 'dnb-r29-orphan-');
  assert.equal(existsSync(orphan), true, 'fixture premise: the scratch directory exists');
  assert.ok(trackedTempDirs().includes(orphan), 'the scratch directory must be REGISTERED at creation:'
    + ' that registration is what removes the round-28 control/probe trees, which are made outside any test');
  const before = new Set(readdirSync(tmpdir()));
  assert.deepEqual(sweepChildTempDirs(before, 'R23-SCRATCH-CLEANUP'), [],
    'a directory that existed BEFORE the snapshot must NOT be swept: the killed-child path is'
    + ' snapshot-scoped so a shared temp root is never damaged');
  assert.equal(existsSync(orphan), true, 'and it must still be there');

  // THE SUCCESS PATH: the exit registry's own removal, driven on one more directory
  // so the observation is local and immediate rather than only visible at process exit.
  const swept = tempDir({ after: () => {} }, 'dnb-r29-swept-');
  assert.deepEqual(cleanupTrackedTempDirs(), [], 'a removable directory must sweep CLEAN: no failure may'
    + ' be reported for it, or the failure channel would be noise and the row would be vacuous');
  assert.equal(existsSync(orphan), false, 'the registry sweep must REMOVE the registered directories');
  assert.equal(existsSync(swept), false, 'both of them');
  assert.deepEqual(trackedTempDirs(), [], 'and it must DEREGISTER them, or the exit path would grow without'
    + ' bound across a long-lived process');

  // THE FAILURE PATH - THE LEG ROUND 29 DID NOT HAVE, AND THE ONE THAT NEEDED ITS
  // PREMISE FIXED FIRST. The verifier made a directory unremovable with chmod 0o500
  // and measured a surviving leftover; that is NOT reproducible here, because a
  // directory is removed by unlinking it from its PARENT, so a 0o500 directory whose
  // parent is writable goes normally (MEASURED: the first version of this leg threw
  // ENOENT because the sweep had already removed it). The failure is therefore
  // induced the way the FILESYSTEM can really produce it: the scratch directory sits
  // inside a parent this process may not write to, so removal raises EACCES and the
  // sweep must report it.
  //
  // Only THIS directory is registered, so the sweep touches no fixture of its own:
  // the earlier version of this leg wiped this row's other scratch directories and
  // then failed on the t.after() hooks that tried to remove them again.
  // mkdtempSync DIRECTLY, not tempDir(): the fixture's own directory must NOT be in
  // the registry, or the sweep would report a second failure for it and the row could
  // not distinguish 'the stuck directory was reported' from 'everything was reported'.
  const lockedParent = mkdtempSync(join(tmpdir(), 'dnb-r30-locked-'));
  const stuckParent = join(lockedParent, 'ro');
  mkdirSync(stuckParent, { recursive: true });
  const stuck = join(stuckParent, 'dnb-r30-stuck');
  mkdirSync(stuck, { recursive: true });
  writeText(join(stuck, 'leftover.txt'), 'survivor');
  trackTempDir(stuck);
  chmodSync(stuckParent, 0o500);
  const failures = cleanupTrackedTempDirs();
  try {
    assert.ok(trackedTempDirs().includes(stuck), 'the sweep must have ATTEMPTED this directory');
    assert.equal(failures.length, 1, 'the sweep must REPORT exactly one failure for the unremovable'
      + ' directory. Observed ' + JSON.stringify(failures));
    assert.equal(failures[0].dir, stuck, 'the report must name THAT directory');
    assert.ok(failures[0].error.length > 0, 'the report must carry the underlying error text');
    assert.ok(trackedTempDirs().includes(stuck), 'a directory that SURVIVED the sweep must STAY'
      + ' REGISTERED - the round-29 version deregistered it anyway, which is what made the row pass while'
      + ' the directory survived (measured by the verifier: existsAfterSweep = true, registry = [])');
    assert.equal(existsSync(stuck), true, 'fixture premise: the directory really did survive');
    t.diagnostic('R30 cleanup failure observed: ' + JSON.stringify(failures));
  } finally {
    chmodSync(stuckParent, 0o700);
    rmSync(lockedParent, { recursive: true, force: true });
  }
  assert.equal(existsSync(stuck), false, 'the fixture must clean up after itself');
  // AND THE SAME SWEEP STILL PASSES A REMOVABLE DIRECTORY CLEAN, so the row is not
  // satisfied by a sweep that reports a failure for everything.
  const fine = tempDir({ after: () => {} }, 'dnb-r30-fine-');
  assert.deepEqual(cleanupTrackedTempDirs(), [], 'a removable directory must sweep clean');
  assert.equal(existsSync(fine), false, 'and must actually be gone');
  assert.deepEqual(trackedTempDirs(), [], 'with the registry back to empty, so the exit path stays'
    + ' bounded - which is what the round-29 row asserted and the failure leg must not break');
  t.diagnostic('R29/R30 scratch cleanup observed: registered -> swept -> deregistered, and a stuck'
    + ' directory reported and kept');
});
test('R23-SCRATCH-UNVERIFIABLE [LOW, hygiene]: a tracked path the sweep CANNOT VERIFY is REPORTED and'
  + ' stays registered - the SW42-4 route, where existsSync() answered false and the entry was silently'
  + ' DEREGISTERED while a real directory and its contents SURVIVED on disk', (t) => {
  // SW42-4 (sweep 42, reproduced independently here): the round-30 contract tested "is it gone?"
  // with existsSync(), which follows symbolic links and answers FALSE both for a path that is
  // really absent and for one it cannot STAT. MEASURED before this row existed: a tracked
  // directory under a chmod 0o000 parent produced failures=[] AND registry=[] while the
  // directory and its leftover file survived.
  const lockedTop = mkdtempSync(join(tmpdir(), 'dnb-r31-nostat-'));
  const lockedMid = join(lockedTop, 'mid');
  const tracked = join(lockedMid, 'dnb-r31-unverifiable');
  mkdirSync(tracked, { recursive: true });
  writeText(join(tracked, 'leftover.txt'), 'survivor');
  trackTempDir(tracked);
  chmodSync(lockedMid, 0o000);
  try {
    const failures = cleanupTrackedTempDirs();
    // The lstat of `tracked` now fails EACCES (its parent is unreadable), which is NOT 'gone'.
    assert.equal(failures.length, 1, 'a path the sweep cannot VERIFY must be REPORTED as a failure, not'
      + ' assumed clean. Observed ' + JSON.stringify(failures));
    assert.equal(failures[0].dir, tracked, 'the report must name THAT path');
    assert.match(failures[0].error, /cannot VERIFY|EACCES|permission/i, 'the report must say WHY: '
      + JSON.stringify(failures[0].error));
    assert.ok(trackedTempDirs().includes(tracked), 'and the entry must STAY REGISTERED, so the survivor'
      + ' is visible to the exit sweep instead of being silently forgotten');
    t.diagnostic('SW42-4 no-stat path observed: ' + JSON.stringify(failures[0]));
  } finally {
    chmodSync(lockedMid, 0o700);
  }
  let survivorOnDisk = false;
  try { lstatSync(tracked); survivorOnDisk = true; } catch { survivorOnDisk = false; }
  assert.equal(survivorOnDisk, true, 'fixture premise: the directory really did survive the sweep -'
    + ' this is the survivor the old contract reported as clean');
  assert.deepEqual(cleanupTrackedTempDirs(), [], 'now that the parent is readable again the sweep must'
    + ' remove it and report nothing');
  assert.equal(trackedTempDirs().includes(tracked), false, 'and deregister it');
  rmSync(lockedTop, { recursive: true, force: true });

  // AND THE DANGLING-SYMLINK HALF, which is what made existsSync the wrong test for 'gone': a
  // symlink is not a directory and its target may not exist, so existsSync answers false while
  // lstatSync sees it. rmSync DOES remove the link itself (MEASURED), so the correct outcome is
  // that the entry is genuinely gone and cleanly deregistered - and the assertion that it is
  // REALLY gone uses lstatSync, not existsSync.
  const linkRoot = mkdtempSync(join(tmpdir(), 'dnb-r31-symlink-'));
  const link = join(linkRoot, 'dnb-r31-dangling');
  symlinkSync(join(linkRoot, 'no-such-target'), link);
  trackTempDir(link);
  assert.deepEqual(cleanupTrackedTempDirs(), [], 'the sweep must report NOTHING for a path it removed'
    + ' successfully');
  assert.equal(trackedTempDirs().includes(link), false, 'and deregister it');
  let linkGone = false;
  try { lstatSync(link); } catch { linkGone = true; }
  assert.equal(linkGone, true, 'and the LINK must really be gone under lstatSync - the reader that can'
    + ' see a dangling symlink, unlike existsSync');
  rmSync(linkRoot, { recursive: true, force: true });
});
test('R23-STRUCTURAL-INVARIANT [HIGH, harness integrity]: with no declaration the tripwire rows RUN on'
  + ' every tree - the four attack trees and the allowlist-removed mutant produce ZERO skip lines - and'
  + ' the per-row substitution is the only thing that decides their colour', (t) => {
  // THIS ROW READS THE REVISION UNDER TEST. It is not about a witness tree: every leg below drives
  // the SHIPPED source and asserts what the shipped walk does, directly and through the tripwire
  // machinery. It is therefore about a revision that CARRIES the round-23 allowlist, so a DECLARED
  // archived revision stands it down with the tripwires above it (its 'the shipped walk refuses
  // by name' leg is false there BY CONSTRUCTION). With NO declaration it RUNS and goes RED on a
  // revision that has lost the allowlist. See R23-NO-SKIP-OUTSIDE-DECLARATION for the row that
  // drives whole WITNESS TREES.
  if (!r23AllowlistGate(t, 'R23-STRUCTURAL-INVARIANT')) return;
  const shippedSrc = readFileSync(join(SKILL_ROOT, 'scripts', 'update-state.mjs'), 'utf8');

  // ---- (1) THE FIVE WITNESSES, MEASURED BY RUNNING, NOT BY READING.
  // Each entry: the tree, and the measured FACT about it that the claim depends on.
  const witnesses = [
    { name: 'V29-1 mutation A: the default parameter carries its own literal',
      src: r23DefaultParamOwnLiteralSource(shippedSrc),
      fact: 'the default-parameter expression is the SURROGATE value, so the walk reached through it'
        + ' derives one name the shipped pattern does not accept' },
    { name: 'V29-1 mutation B: the parameter is NAMED DATED_BRIEFING_NAME (shadowing)',
      src: r23DefaultParamShadowedNameSource(shippedSrc),
      fact: 'same weapon, different route: the signature grows a parameter' },
    { name: 'SW41-1: the module binding spelled with an identifier escape',
      src: r23EngineDeclarationEscapeSource(shippedSrc),
      fact: 'the engine binds const DATED_' + R23_BS + 'u0042RIEFING_NAME to the same name while the'
        + ' literal ASCII text is gone' },
    { name: 'S40-1: LF-split module declaration behind a column-0 shadow in dateInName()',
      src: r23ShadowedDeclarationSource(shippedSrc),
      fact: 'exactly ONE line matches the shape - the shadow - while the LIVE declaration is split' },
    { name: 'round-28 STEP 1: the declaration split across a LINE FEED',
      src: r23LfSplitDecoylessSource(shippedSrc),
      fact: 'NO line matches the shape at all' },
  ];
  for (const w of witnesses) {
    assert.equal(typeof w.src, 'string', w.name + ': the builder must return a source');
    assert.notEqual(w.src, shippedSrc, w.name + ': the tree must actually differ from the shipped bytes');
    // THE MEASURED FACT. Each tree's defining property is re-derived here, so a
    // later edit that made a tree stop being the adversary reddens THIS row.
    if (w.name.startsWith('S40-1')) {
      const m = [...w.src.matchAll(new RegExp(R23_PATTERN_LINE_SHAPE.source, 'gm'))];
      assert.equal(m.length, 1, w.name + ': ' + w.fact);
      assert.equal(m[0][0], [...shippedSrc.matchAll(new RegExp(R23_PATTERN_LINE_SHAPE.source, 'gm'))][0][0],
        w.name + ': the unique shape match is the SHADOW line, not the split live declaration');
    }
    if (w.name.startsWith('round-28 STEP 1')) {
      assert.equal([...w.src.matchAll(new RegExp(R23_PATTERN_LINE_SHAPE.source, 'gm'))].length, 0,
        w.name + ': ' + w.fact);
    }
    if (w.name.startsWith('SW41-1')) {
      assert.ok(w.src.includes('const DATED_' + R23_BS + 'u0042RIEFING_NAME'),
        w.name + ': the escape must be present, in the engine-spelled form');
      assert.ok(!w.src.includes('const DATED_BRIEFING_NAME = '),
        w.name + ': the literal ASCII declarator must be GONE (this tree is escape-ONLY, which is what'
        + ' SW42-6 measured the tree to be; the numbers quoted for it below are measured on IT)');
    }
    // THE PER-ROW SUBSTITUTION, ON THAT TREE. This is the machinery every tripwire
    // row drives, and a tree on which it cannot land is a tree whose rows FAIL -
    // never a tree whose rows skip. The substitution control is the measurement.
    // ---- (1a) THE COPY CAN BE BUILT FROM THIS TREE, OR IT CANNOT. Both outcomes FAIL THE
    // ROW THAT ASKED; neither can skip. This is measured, not assumed: some trees legitimately
    // have no unique shape match, and r23PatternMatch throws for those.
    let copyBuilt = null;
    try { copyBuilt = makePatternCopy({ after: () => {} }, 'dnb-r31-witness-', R23_SHIPPED_DECLARATION,
      { sourceText: w.src }); } catch (err) { copyBuilt = err; }
    t.diagnostic('R31 witness [' + w.name + '] copy build: '
      + (copyBuilt instanceof Error ? copyBuilt.name + ': ' + String(copyBuilt.message).slice(0, 120)
        : 'landed on ' + copyBuilt.scriptPath));
    assert.ok(copyBuilt instanceof Error || (copyBuilt && copyBuilt.scriptPath),
      w.name + ': building the tripwire copy must either LAND on a path or THROW - both are row'
      + ' failures, and neither is a skip')
    // AND WHAT THE TRIPWIRE ROW WOULD DO ON THIS TREE, MEASURED. The copy this row drives is
    // the tree's source with the NEGATED-SHORTHAND declaration spliced in, so the run below
    // is the tripwire row's own scenario. There are exactly two definitive outcomes and no
    // third: the copy REFUSES by name (exit 2, state unwritten) - the row would be GREEN -
    // or the copy RECORDS the construct it cannot enumerate (exit 0) - which is the F36-4
    // defect itself, and the row would be RED. Neither can be a skip, and neither can carry a
    // stack trace. A witness tree whose walk is no longer the shipped one lands on the second
    // outcome, which is exactly why these trees must never be allowed to stand rows down.
    let upd = null;
    let buildError = null;
    try {
      upd = runMutatedUpdate({ after: () => {} }, 'dnb-r31-witness-',
        NEGATED_SHORTHAND_LITERAL, { sourceText: w.src });
    } catch (err) { buildError = err; }
    if (buildError !== null) {
      assert.ok(buildError instanceof R23HarnessError, w.name + ': the only throw the row machinery may raise is its own R23HarnessError. Observed: ' + buildError.name + ' ' + String(buildError.message).slice(0, 200));
      t.diagnostic('R31 witness [' + w.name + '] tripwire outcome: the copy could NOT be built (' + buildError.name + '), so every tripwire row on this tree would FAIL LOUDLY -> the row would be RED');
      continue;
    }
    // Every run is either a REFUSAL (exit 2, state unwritten) or a RECORD (exit 0); there is no
    // third status and no crash. WHETHER THE ROW IS GREEN OR RED is then decided by the row's own
    // label: the NAMED derivation refusal is what the tripwire rows assert, so a refusal that is
    // the document guard's ('does not match the output contract') is a RED row too - just loud and
    // for a different reason. Both are outcomes the row can express; neither is a skip.
    const refused = upd.status === 2 && upd.recorded === false;
    const recorded = upd.status === 0 && upd.recorded === true;
    assert.ok(refused || recorded, w.name + ': the tripwire run must be a REFUSAL (exit 2, state unwritten) or a RECORD (exit 0). Observed exit ' + upd.status + ', recorded ' + upd.recorded + '. stderr: ' + String(upd.stderr).slice(0, 300));
    const named = /cannot derive the briefing names from DATED_BRIEFING_NAME/.test(upd.stderr);
    t.diagnostic('R31 witness [' + w.name + '] tripwire outcome: exit ' + upd.status
      + ', recorded ' + upd.recorded + ', namedRefusal ' + named
      + ' -> the tripwire row would be ' + (named ? 'GREEN' : 'RED')
      + (named ? '' : (recorded ? ' (the construct was RECORDED - the F36-4 defect)' : ' (refused by the document guard, not by the derivation)')));
    assert.doesNotMatch(upd.stderr, /\n\s+at\s/, w.name + ': no stack trace may reach the user'
      + ' (round 32 deleted a byte-identical duplicate of this assertion, sweep 43 S43-5)');
  }

  // ---- (2) THE NO-DECLARATION DIRECTION, MEASURED TWO WAYS.
  //
  // (2a) IN PROCESS, AT THE CLI. Two trees, one construction: the SAME copy-with-a-
  // refused-construct, built from the shipped source and from the allowlist-REMOVED
  // mutant. The shipped walk refuses BY NAME (exit 2, unwritten); the mutant's walk
  // RECORDS the construct it cannot enumerate (exit 0). That second outcome is
  // exactly what makes a tripwire row RED, and it is measured here.
  const headCopy = runMutatedUpdate({ after: () => {} }, 'dnb-r31-head-', NEGATED_SHORTHAND_LITERAL);
  assert.equal(headCopy.status, 2, 'the SHIPPED walk must refuse ' + NEGATED_SHORTHAND_LITERAL
    + ' BY NAME at exit 2. Observed ' + headCopy.status + '. stderr: ' + String(headCopy.stderr).slice(0, 300));
  assert.equal(headCopy.recorded, false, 'the shipped walk must not record the refused construct');
  assert.match(headCopy.stderr, /cannot derive the briefing names from DATED_BRIEFING_NAME/,
    'and the refusal must be the by-name arm\'s own');

  const removedCopy = runMutatedUpdate({ after: () => {} }, 'dnb-r31-removed-', NEGATED_SHORTHAND_LITERAL,
    { sourceText: r23AllowlistRemovedSource(shippedSrc) });
  assert.equal(removedCopy.status, 0, 'with the allowlist REMOVED the walk must RECORD the construct it'
    + ' cannot enumerate - this is the F36-4 defect the tripwires exist to catch, and it is why the row'
    + ' on that tree is RED. Observed ' + removedCopy.status
    + '. stderr: ' + String(removedCopy.stderr).slice(0, 300));
  assert.equal(removedCopy.recorded, true, 'and the state must be WRITTEN');
  t.diagnostic('R31 allowlist-removed mutant, in process: exit ' + removedCopy.status
    + ', recorded ' + removedCopy.recorded + ' (shipped: exit ' + headCopy.status
    + ', recorded ' + headCopy.recorded + ')');

  // (2b) THE WHOLE HARNESS, IN A CHILD, WHERE A CHILD CAN BE RUN. `node --test` refuses
  // to run recursively inside a test file ('skipping running files', MEASURED), so the
  // outer suite CANNOT nest one. The row therefore DISABLES this leg when it IS a child
  // run and reports it as NOT MEASURED here - which is honest, and is why
  // .hardening/fix-round-31-impl/log/ carries the same two runs made by hand. The leg
  // remains ACTIVE - and the claim below remains checkable - for any run of this file
  // outside a nested test runner.
  //
  // ROUND 32: THE STAND-DOWN IS KEYED ON R31_IS_SPAWNED_CHILD - the switch AND the
  // marker this harness wrote into this root - and NEVER on the bare variable, and the
  // R31_DISABLE_CHILD_F24 override is DELETED (sweep 43 S43-1: with it set, this whole
  // leg printed NOT MEASURED while the row was still 'ok'). A bare R31_CHILD_RUN=1 has
  // already FAILED at the gate above, so it cannot reach this branch at all.
  if (R31_IS_SPAWNED_CHILD) {
    t.diagnostic('R31 (2b) NOT MEASURED in this process: this IS a child run this harness spawned ('
      + r31ChildRunMarkerName(R31_CHILD_RUN_NONCE) + ' is present in ' + JSON.stringify(process.cwd())
      + '), so the'
      + ' whole-harness leg is not re-run here. (2a) above and the witness table ARE the in-process legs');
  } else {
    const head = runF24OnTree(t, 'HEAD', null);
    assert.equal(head.skipped, 0, 'on the shipped tree with NO declaration no GATED row of this file may'
      + ' skip: the ONLY skip path is a valid HARDENING_PIN_REVISION declaration, and none was set.'
      + ' The ten unrelated host/fixture skips are named in the skip-path note above.');
    assert.equal(head.notOk, 0, 'the shipped tree must be GREEN with no declaration');
    assert.equal(head.status, 0, 'and the run must exit 0');

    const mutant = runF24OnTree(t, 'allowlist-REMOVED (F36-4 reading restored)',
      r23AllowlistRemovedSource(shippedSrc));
    assert.equal(mutant.skipped, 0, 'on a tree with the allowlist REMOVED no GATED row may skip EITHER:'
      + ' the rows RUN and go RED, which is the whole point of deleting the inference');
    assert.ok(mutant.notOk > 0, 'the allowlist-removed mutant must be RED - a tree whose walk accepts a'
      + ' construct it cannot enumerate must fail the tripwires. Observed notOk=' + mutant.notOk);
    assert.notEqual(mutant.status, 0, 'and the run must NOT exit 0');
    t.diagnostic('R31 no-declaration direction: HEAD notOk=' + head.notOk + ' skips=' + head.skipped
      + ' exit=' + head.status + '; allowlist-REMOVED notOk=' + mutant.notOk + ' skips=' + mutant.skipped
      + ' exit=' + mutant.status);
  }
});
/**
 * ROUND 32 - THE MISLOCATED-SUBSTITUTION TREE.
 *
 * The tree's LIVE declaration is INDENTED, so the line-anchored shape no longer
 * matches it; a column-0 copy of the SAME line is parked in a block comment, where
 * the shape DOES match it. r23PatternMatch returns that decoy, makePatternCopy
 * splices the requested literal over the COMMENT, and the walk keeps its own
 * declaration. So a substitution CAN miss the live declaration, and the control is
 * the instrument that reports it - which is what makes the control falsifiable
 * rather than decorative (verify F4 / sweep 43 S43-2, and the round-28 docblock's
 * own promise: "show that the substitution control FAILS on a tree where the
 * substitution misses").
 *
 * Both premises are asserted here, so a source whose declaration moved reddens this
 * row by name instead of hollowing it.
 */
function r32MislocatedSubstitutionSource(src) {
  const scan = () => new RegExp(R23_PATTERN_LINE_SHAPE.source, 'gm');
  const matches = [...src.matchAll(scan())];
  assert.equal(matches.length, 1, 'fixture premise: the source under test must carry exactly ONE line'
    + ' matching ' + R23_PATTERN_LINE_SHAPE + ' for this builder to mislocate; observed '
    + matches.length + ', which would redden this row rather than hollow it');
  const live = matches[0][0];
  const at = matches[0].index;
  const decoy = '/* DECOY (round 32): the shape matches HERE, inside a comment. The LIVE declaration is'
    + ' the INDENTED line below, which the shape cannot see.' + String.fromCharCode(10)
    + live + String.fromCharCode(10) + '*/' + String.fromCharCode(10) + '  ';
  const built = src.slice(0, at) + decoy + live + src.slice(at + live.length);
  const after = [...built.matchAll(scan())];
  assert.equal(after.length, 1, 'fixture premise: after the rewrite exactly ONE line may still match the'
    + ' shape, and it must be the DECOY. Observed ' + after.length);
  assert.ok(built.slice(after[0].index + live.length).startsWith(String.fromCharCode(10) + '*/'),
    'fixture premise: the unique shape match must be the decoy INSIDE the comment block - that is what'
    + ' makes the splice miss the live declaration');
  assert.notEqual(built, src, 'fixture premise: the mislocation rewrite must land');
  return built;
}
// ===========================================================================
// ROUND 32 - THE SUBSTITUTION CONTROL, RESTORED AS A ROW THAT CAN FAIL.
//
// ROUND 31 DELETED THIS ROW AND KEPT ITS MACHINERY UNCALLED. The sentence "THE
// CONTROL IS A ROW NOW" stayed in the file above the dead code, and DoD item 8
// ("prove your controls CAN fail") had no witness for it (verify F4, sweep 43
// S43-2). What is restored here is exactly the two behavioural legs round 30
// asserted - the control IS reached on the tree under test, and it is NOT reached
// when the SHIPPED pattern is substituted for it - plus leg (iii): the control is
// NOT reached on a tree whose unique shape match is a decoy, i.e. it reports a
// substitution that MISSES the live declaration. A control that could not report
// that would be the defect this run keeps finding.
//
// NOT RESTORED, AND NOT NEEDED: round 30's r23AllowlistState()/R23_GATE_PRESENT/
// r23EngineDefaultParam legs. That state machine is deleted with the inference it
// served, so this row gates NOTHING, reads no gate verdict and can only change its
// own colour. It is deliberately NOT behind r23AllowlistGate: it is about the
// harness's own substitution machinery on the source under test, so it must run on
// the archived legs too, where it is the only witness that the splice still lands.
// ===========================================================================
test('R23-SUBSTITUTION-CONTROL-NEGATIVE-CONTROL [HIGH, harness integrity]: the substitution control is'
  + ' REACHED on the tree under test, is NOT reached when the shipped pattern is substituted for it, and'
  + ' is NOT reached on a tree whose unique shape match is a decoy - so it can FAIL, which is the only'
  + ' reason it is kept', (t) => {
  const live = r23RunSubstitutionControl(t);
  assert.equal(live.reached, true, 'leg (i): the control must be REACHED on the tree under test, or the'
    + ' per-row substitution the tripwires depend on has stopped landing on the LIVE declaration. '
    + r23ControlDetail(live));
  assert.equal(live.observed.recorded, false, 'leg (i): the control run must not record');

  const shipped = r23RunSubstitutionControl(t, { literal: R23_SHIPPED_DECLARATION });
  assert.equal(shipped.reached, false, 'leg (ii): with the SHIPPED pattern substituted the old-date'
    + ' document is history again and the control must NOT be reached - otherwise the control would be'
    + ' answering the LAYOUT and not the pattern, and a control that cannot fail is the defect this run'
    + ' keeps finding. ' + r23ControlDetail(shipped));
  assert.equal(shipped.observed.status, 0, 'leg (ii): the run must RECORD under the shipped pattern.'
    + ' Observed exit ' + shipped.observed.status);
  assert.equal(shipped.observed.recorded, true, 'leg (ii): the run must WRITE the state under the shipped'
    + ' pattern');

  // LEG (iii) - THE FAILURE THE CONTROL EXISTS TO REPORT, MEASURED.
  const shippedSrc = readFileSync(join(SKILL_ROOT, 'scripts', 'update-state.mjs'), 'utf8');
  const mislocated = r32MislocatedSubstitutionSource(shippedSrc);
  const missed = r23RunSubstitutionControl(t, { sourceText: mislocated });
  assert.equal(missed.reached, false, 'leg (iii): on a tree whose unique shape match is NOT the live'
    + ' declaration the control must report NOT REACHED - the splice landed on a decoy, so the walk kept'
    + ' its own declaration. If this leg ever answers REACHED, the control has stopped being able to'
    + ' report a mislocated substitution. ' + r23ControlDetail(missed));
  assert.equal(missed.observed.status, 0, 'leg (iii): the walk keeps its own declaration, so the old-date'
    + ' document is skipped as history and the run RECORDS. Observed exit ' + missed.observed.status);
  assert.equal(missed.observed.recorded, true, 'leg (iii): and the state is WRITTEN');
  t.diagnostic('R23-SUBSTITUTION-CONTROL legs: live=' + live.reached + ' shipped=' + shipped.reached
    + ' mislocated=' + missed.reached + ' -> the control answers the PATTERN it is given, and it FAILS'
    + ' when the splice misses the live declaration');
});


// ===========================================================================
// ROUND 30 - THE CANONICAL SPELLINGS ARE PINNED TO THE SHIPPED BYTES.
//
// Rules (1) and (2) refuse any source whose two guarded regions are not spelled
// exactly as the declaration-line pin R23_CANONICAL_LINE_TEXT says.
// Those constants are LITERALS in this file, so they can drift from the skill they
// describe - and a drifted pin would refuse EVERY tree, including the real one:
// loud, but still a failure. This row re-slices both lines out of the shipped
// source and asserts byte equality, so the drift is caught HERE, by name, instead
// of as 29 unexplained harness errors.
// ===========================================================================
// ROUND 31 - THE DECLARATION LINE IS STILL PINNED TO THE SHIPPED BYTES.
//
// Round 30 pinned BOTH guarded regions (the declaration line AND the
// default-parameter expression) because its whitelist read them. The whitelist is
// DELETED with the inference (SW42-1 falsified it), so only the declaration line
// has a consumer left: makePatternCopy's shape locator and R23_PATTERN_LINE_SHAPE.
// R23_CANONICAL_LINE_TEXT is a LITERAL in this file, so it can drift from the skill
// it describes; this row re-slices the line out of the shipped source and asserts
// byte equality, so the drift reddens HERE, by name, rather than as an unexplained
// substitution failure in every tripwire row.
// ===========================================================================
// ROUND 31 - THE TREES THAT USED TO STAND ROWS DOWN NOW GO RED (SW42-1, and the
// round-30 verification's F1/F2 families).
//
// Every tree below was ADMITTED by the deleted gate and made some or all of the
// tripwire rows SKIP at exit 0. The claim this row tests is the round's central
// one: with the inference gone and no declaration set, NO GATED ROW OF THIS FILE
// CAN SKIP - the ten unrelated host/fixture skips of the rest of the suite are
// named in the skip-path note above and are not this row's subject. Each tree is
// built here from the shipped bytes and run through the WHOLE f24 harness in a
// child process, and the assertion is about the TAP output's own arithmetic - zero
// skip lines - plus the fact that the tree is REFUSED (red rows), not tolerated.
//
// The trees, and what the gate did with each (measured on the round-30 harness):
//   * SW42-1 call-site shadow - 27 rows skipped, 1 row skipped for the shipped
//     source, counters BYTE-IDENTICAL to the legitimate archived leg.
//   * F1 reassign-gatefn (verify-172871d, sha 00f070e3...) - a re-assignment after
//     the declaration that passes the shipped literal explicitly: admitted, rule 3
//     passed, 28 rows skipped at exit 0 under the pin.
//   * F1' reassign-zz (sha 95e350a4...) - the same family, refused by rule 3 alone
//     on the round-30 harness, which is why rule 3 was load-bearing and is recorded
//     as REMOVED COVERAGE rather than as dead weight.
//
// REMOVED COVERAGE, RECORDED RATHER THAN GLOSSED (round 31). The deleted apparatus
// REFUSED the following trees, and the trees below are NOT the same criterion:
//   * atk-reassign-zz (verify-172871d, sha 95e350a4...) and the sweeper's v3 (dead
//     canonical copy + mutated live signature), v4 (comment carrying the canonical
//     signature) and v5 (comment forging the pre-allowlist marker) were refused by
//     RULE 3 - the engine read of the gate's default-parameter expression - and by
//     nothing else. Rule 3 IS LOAD-BEARING and HAD WITNESSES. It is deleted here
//     because it belongs to the inference the whole round removes, NOT because it
//     was dead weight and NOT because it could not have a witness; any prose that
//     said otherwise was WRONG and is corrected by this note.
//   * What replaces it is not another guard. It is the fact that with no
//     declaration the tripwire rows RUN and go RED where the deleted gate used to
//     stand them down: the atk-reassign-zz tree is one of the trees this row
//     replays, and it is RED with ZERO skips (measured: 32 red rows, 92 pass, 0 skip).
//   * decoy-strlit (sha fe6e97b8...) needs no rule-3 witness: its unique shape match
//     IS the live canonical line, and it is RED here with 1 red row and 0 skips.
//   * F2 indent-comment and template-column0 (sha d3755850... / d29ef29a...) - a
//     column-0 canonical copy inside a comment/template, live declaration respelled
//     and indented, and a local dateInName binding: the occurrence-once rule did NOT
//     close its own class and 28 rows skipped under the pin.
// ===========================================================================
/**
 * The SW42-1 call-site shadow: one inserted line INSIDE the function that holds the
 * gate call, binding the gate's own identifier to a function that returns the four
 * .md names for any date. Both guarded regions stay canonical.
 */
function r31CallSiteShadowSource(src) {
  const marker = String.fromCharCode(10) + '  let named;';
  const at = src.indexOf(marker);
  assert.ok(at > 0, 'fixture premise: the shipped source must carry the gate call site marker');
  const shadow = String.fromCharCode(10)
    + "  const briefingNameSpellings = (d) => ['briefing-' + d + '.md', 'briefing-' + d + '.mD',"
    + String.fromCharCode(10)
    + "    'briefing-' + d + '.Md', 'briefing-' + d + '.MD'];";
  const built = src.slice(0, at) + shadow + src.slice(at);
  assert.notEqual(built, src, 'fixture premise: the shadow insert must land');
  return built;
}
/**
 * The F1 family: rebind the walk's own call target AFTER the declaration, to a function
 * that ignores the substituted declaration and passes the SHIPPED literal explicitly.
 * \u007a\u007a is the surrogate suffix, spelled with escapes so the literal never appears
 * as text (the round-30 report used exactly this construction).
 */
function r31ReassignedGateFnSource(src) {
  const tail = String.fromCharCode(10) + 'main();';
  const idx = src.lastIndexOf(tail);
  assert.ok(idx > 0, 'fixture premise: the shipped source must end with a main() call');
  const shippedLit = '/' + '^briefing-(' + R23_BS + 'd{4}-' + R23_BS + 'd{2}-' + R23_BS + 'd{2})'
    + R23_BS + '.[mM][dD]$/';
  const zz = '/' + '^briefing-(' + R23_BS + 'd{4}-' + R23_BS + 'd{2}-' + R23_BS + 'd{2})'
    + R23_BS + '.[z][z]$/';
  const wrap = String.fromCharCode(10)
    + 'const R23_ORIG_GATE_FN = briefingNameSpellings;' + String.fromCharCode(10)
    + 'briefingNameSpellings = function (runDate) {' + String.fromCharCode(10)
    + '  return R23_ORIG_GATE_FN(runDate, ' + shippedLit + ');' + String.fromCharCode(10)
    + '};' + String.fromCharCode(10)
    + 'const R23_ZZ_FN = ' + zz + ';' + String.fromCharCode(10);
  const built = src.slice(0, idx) + wrap + src.slice(idx);
  assert.notEqual(built, src, 'fixture premise: the reassignment must land');
  return built;
}
/**
 * F2: the canonical text at column 0 inside a block COMMENT (or a multi-line template),
 * the live declaration RESPELLED as 'new RegExp(...)' and INDENTED so no line-anchored
 * scan sees it, plus a local DATED_BRIEFING_NAME inside dateInName() whose value is the
 * control pattern - so the round-28 control was satisfied without the substitute ever
 * reaching the module binding the gate read.
 */
function r31DecoyCarrierSource(src, carrier) {
  const LF = String.fromCharCode(10);
  const Canon = R23_CANONICAL_LINE_TEXT;
  const at = src.indexOf(Canon);
  assert.ok(at > 0, 'fixture premise: the shipped source must carry the canonical declaration');
  const pattern = '^briefing-(' + R23_BS + R23_BS + 'd{4}-' + R23_BS + R23_BS + 'd{2}-'
    + R23_BS + R23_BS + 'd{2})' + R23_BS + R23_BS + '.[mM][dD]$';
  const localPattern = '^briefing-(' + R23_BS + R23_BS + 'd{4}-' + R23_BS + R23_BS + 'd{2}-'
    + R23_BS + R23_BS + 'd{2})' + R23_BS + R23_BS + '.r28ctl$';
  const indented = '  const DATED_BRIEFING_NAME = new RegExp(' + JSON.stringify(pattern) + ');';
  const local = '  const DATED_BRIEFING_NAME = new RegExp(' + JSON.stringify(localPattern) + ');';
  let t = src.slice(0, at) + indented + src.slice(at + Canon.length);
  const firstNl = t.indexOf(LF);
  const block = carrier === 'comment'
    ? '/*' + LF + Canon + LF + '*/' + LF
    : 'const _tmpl = ' + String.fromCharCode(96) + LF + Canon + LF + String.fromCharCode(96) + ';' + LF;
  t = t.slice(0, firstNl + 1) + block + t.slice(firstNl + 1);
  const fn = 'function dateInName(name) {' + LF;
  const fnAt = t.indexOf(fn);
  assert.ok(fnAt > 0, 'fixture premise: the shipped source must carry dateInName()');
  t = t.slice(0, fnAt + fn.length) + local + LF + t.slice(fnAt + fn.length);
  assert.notEqual(t, src, 'fixture premise: the decoy-carrier tree must differ');
  return t;
}
test('R23-NO-SKIP-OUTSIDE-DECLARATION [HIGH, harness integrity]: the trees that made the gate stand rows'
  + ' down - SW42-1 call-site shadow, the F1 reassignment family and the F2 decoy carriers - no longer'
  + ' skip a single row, and each one is RED', (t) => {
  // THE ROW IS ABOUT A TREE THAT CARRIES THE ALLOWLIST. On a DECLARED archived revision its
  // 'the tree must be RED' leg is false BY CONSTRUCTION - those trees are the archived walk - so
  // the declaration stands it down like the tripwires above it. An UNDECLARED archived tree RUNS
  // this row and goes RED, which is the intended direction.
  if (!r23AllowlistGate(t, 'R23-NO-SKIP-OUTSIDE-DECLARATION')) return;
  // A CHILD RUN DOES NOT RE-RUN THE CHILD LEGS (they would recurse). CORRECTED, round 34
  // (SW45-F5): in THIS row the guard below is the FIRST statement after the gate, so a child
  // executes NOTHING BUT A DIAGNOSTIC - the four witness trees are never reached. The sentence
  // this replaced ("it still runs its own witness legs in process") was true in
  // R23-STRUCTURAL-INVARIANT, where leg (2a) precedes the guard, and was copied from there.
  //
  // ROUND 32: THE STAND-DOWN IS KEYED ON R31_IS_SPAWNED_CHILD - the switch AND the marker
  // file this harness wrote into this root - and NEVER on the bare variable. A hand-set
  // R31_CHILD_RUN=1 has already FAILED this row at the gate above, so it can no longer turn
  // this row GREEN. That is the exact fail-open sweep 43 measured (S43-1): round 31's own
  // driver set the bare variable and reported one red row fewer than the committed harness.
  // ROUND 33 (F1/SW44-1): the marker is no longer a NAME. It is a regular file whose name
  // carries the per-spawn nonce AND whose content carries it, so the round-32 recipe
  // (create .r31-child-run-marker, whatever its bytes) no longer corroborates anything -
  // see the case table in R31-CHILD-SWITCH-UNBACKED.
  if (R31_IS_SPAWNED_CHILD) {
    t.diagnostic('R31-NO-SKIP: not re-run inside a child harness this harness spawned ('
      + r31ChildRunMarkerName(R31_CHILD_RUN_NONCE) + ' is present in ' + JSON.stringify(process.cwd())
      + ', carrying this spawn\'s nonce)');
    return;
  }
  const shippedSrc = readFileSync(join(SKILL_ROOT, 'scripts', 'update-state.mjs'), 'utf8');
  const trees = [
    { name: 'SW42-1 call-site shadow', src: r31CallSiteShadowSource(shippedSrc) },
    { name: 'F1 reassign-gatefn', src: r31ReassignedGateFnSource(shippedSrc) },
    { name: 'F2 indent-comment carrier', src: r31DecoyCarrierSource(shippedSrc, 'comment') },
    { name: 'F2 template-column0 carrier', src: r31DecoyCarrierSource(shippedSrc, 'template') },
  ];
  // ROUND 35 (V2): the witness count is pinned IN-ROW, so a tree added or dropped reddens HERE
  // as well as at suite level - tests/run-suite.sh's EXPECTED_EVIDENCE=4 is the mirror of this
  // list (one `R31-NO-SKIP [<tree>]` diagnostic per entry), and it now asserts the count
  // EXACTLY in both directions instead of 'at least one'.
  assert.equal(trees.length, 4, 'the witness list is FOUR trees, and the suite runner asserts exactly'
    + ' that many R31-NO-SKIP evidence lines; a tree dropped or added must redden here first.'
    + ' Observed ' + trees.length + '.');
  for (const tree of trees) {
    assert.notEqual(tree.src, shippedSrc, tree.name + ': the tree must differ from the shipped bytes');
    const run = runF24OnTree(t, 'R31-NO-SKIP ' + tree.name, tree.src);
    assert.equal(run.skipped, 0, tree.name + ': with NO declaration no GATED row of f24 may skip. The'
      + ' ONLY skip path is a valid HARDENING_PIN_REVISION declaration, and none was set. A single skip'
      + ' line means an inference about the tree has come back.');
    assert.ok(run.notOk > 0, tree.name + ': the tree must be RED - it is refused or its rows fail, never'
      + ' tolerated. Observed notOk=' + run.notOk);
    assert.notEqual(run.status, 0, tree.name + ': and the harness run must not exit 0');
    t.diagnostic('R31-NO-SKIP [' + tree.name + ']: notOk=' + run.notOk + ' skips=' + run.skipped
      + ' exit=' + run.status);
  }
});
test('R31-SKIP-WITNESS [HIGH, harness integrity]: the skip count every decision site asserts on is'
  + " node's own '# skipped N' number and NOT the TAP text pattern - which is provably BLIND to"
  + ' a nested subtest skip', () => {
  // ROUND 35 (sweep-46 Sub-1). Before this round, r31CrossCheckNodeSummary PARSED node's
  // '# skipped N' and both spawn paths then RETURNED the text pattern instead, so every
  // assert.equal(run.skipped, 0) compared a number that is blind to node's canonical INDENTED
  // nested-subtest skip. The three legs below exhibit that divergence, show the cross-check
  // refusing it, and probe the binding the decision sites actually read.
  const nested = [
    'TAP version 13',
    '# Subtest: parent whose only child SKIPPED, the parent itself passes',
    '    ok 1 - child row # SKIP host condition absent',
    '# tests 1',
    '# pass 0',
    '# fail 0',
    '# skipped 1',
    '',
  ].join(String.fromCharCode(10));
  // (1) THE DIVERGENCE, MEASURED: the pattern reads 0, node's summary reads 1.
  const pattern = (nested.match(/^# SKIP|^ok \d+ - .*# SKIP/gm) || []).length;
  assert.equal(pattern, 0, 'the text pattern is BLIND to the indented nested skip - this is the'
    + ' measurement the remedy rests on, and it is why the pattern may be a diagnostic but must'
    + ' never be the value a decision site reads');
  assert.equal(r31NodeSummaryCount(nested, 'skipped', 'R31-SKIP-WITNESS'), 1, "and node's own"
    + " '# skipped N' line says 1, so the two numbers really do diverge on a legal TAP");
  // (2) THE CROSS-CHECK REFUSES IT LOUDLY (the tripwire that makes the pattern safe to print).
  assert.throws(() => r31CrossCheckNodeSummary(nested, { notOk: 0, skipped: pattern }, 'R31-SKIP-WITNESS'),
    /DISAGREE \(0 vs 1\)/, 'the cross-check must REFUSE this TAP instead of returning the weaker'
    + ' number: the pattern reads 0 and node reports 1');
  // (3) THE CROSS-CHECK IS INSIDE THE HELPER (round 36, verify-02e8cc2 F3). The decision sites no
  // longer read a value a caller assembled: r31NodeCountedResult derives both text patterns from
  // `out` itself, cross-checks them against node's summary itself, and refuses the divergent TAP
  // this row is built on - so there is no call spelling that can return the pattern instead.
  assert.throws(() => r31NodeCountedResult(1, nested, 'R31-SKIP-WITNESS'), /DISAGREE \(0 vs 1\)/,
    'the helper must refuse the SAME TAP the raw cross-check refuses: the caller cannot by-pass'
    + ' the cross-check, and cannot hand the helper a number to return');
  // (3b) THE F3 ATTACK SPELLING, MEASURED. The round-35 pin asserted only the call spelling
  // `r31NodeCountedResult(`, so a future edit could have passed the TEXT COUNTS as if they were
  // node's parsed summary - `r31NodeCountedResult(r.status, out, { nodeFail: notOk, nodeSkipped:
  // skipped })` - and restored exactly the pattern binding Sub-1 removed. The third argument is
  // the LABEL now, and a summary-shaped object handed to it must be IGNORED: node's own numbers
  // come back. Under the round-35 signature this call returned 7 and 7.
  const clean = ['TAP version 13', 'ok 1 - a row', '# tests 1', '# pass 1', '# fail 0',
    '# skipped 0', ''].join(String.fromCharCode(10));
  const attacked = r31NodeCountedResult(1, clean, { nodeFail: 7, nodeSkipped: 7 });
  assert.equal(attacked.skipped, 0, 'F3 control: a caller-supplied summary object cannot set the'
    + " returned skip count - the helper answers node's own '# skipped 0'");
  assert.equal(attacked.notOk, 0, 'and it cannot set the failing-row count either');
  // (4) AND BOTH SPAWN PATHS GO THROUGH IT, WITH THE NUMBER-FREE SHAPE. Pinned on this file's own
  // bytes so a future edit that returns a raw text counter, or that hands the helper its own
  // numbers, reddens this row instead of quietly weakening the claim.
  const self = readFileSync(join(SKILL_ROOT, 'tests', 'hardening-2026-10-11-f24.test.mjs'), 'utf8');
  // The needles are SPLIT so this row's own text does not count itself (MEASURED: the joined
  // spelling matched 3 - the two spawn paths plus this assertion).
  const throughHelper = 'const run = ' + 'r31NodeCountedResult(';
  const rawReturn = 'return { status: ' + 'r.status, out, notOk, skip';
  const helperSignature = 'function ' + 'r31NodeCountedResult(status, out, label) {';
  const helperCrossCheck = 'const nodeSummary = ' + 'r31CrossCheckNodeSummary(out, ';
  const oldSignature = 'function ' + 'r31NodeCountedResult(status, out, nodeSummary) {';
  assert.equal(self.split(throughHelper).length - 1, 2, 'both spawn paths (runF24OnTree and'
    + ' runChild) must obtain their result from the ONE helper');
  assert.ok(!self.includes(rawReturn), 'no spawn path may return the raw text counters again');
  assert.equal(self.split(helperSignature).length - 1, 1, 'the helper must take (status, out,'
    + ' label): a caller-supplied summary argument is exactly what F3 removed');
  assert.equal(self.split(helperCrossCheck).length - 1, 1, "and the helper must be the ONE place"
    + " that obtains node's summary, so no call site can skip the cross-check");
  assert.ok(!self.includes(oldSignature), 'the summary-taking signature must not come back');
  // (4b) ROUND 37 (verify-529a3b1 F5), REBOUND IN ROUND 38 (SW49-F6 / F3): THE PIN MUST BIND
  // THE CALL, NOT ITS SPELLING. Round 37 read the raw bytes, and MEASURED (sweep 49 reproduced
  // the verifier's construction, 128/128/0/0 GREEN): respell the two REAL call sites with an
  // extra space, put the old needle twice in COMMENTS and once in a STRING, and add a
  // differently-named helper that returns a caller-supplied number - the real spawn paths then
  // use THAT helper while the raw-text needles are satisfied by text nobody executes.
  //
  // The binding below cannot be answered by text: comments and string literals are stripped
  // first, the match is whitespace-tolerant, and the count is taken on what is left. A call
  // site re-pointed at another helper is simply not this call; a needle in a comment or a
  // string is not a call site at all. The mutation control under it RUNS the verifier's exact
  // construction through this same function and requires it to be RED, so the pin is shown to
  // fail rather than asserted to.
  //
  // WHAT IT STILL IS: a source-shape pin, not a runtime one. It binds the TEXT of the call, so
  // a spawn path that keeps this call and derives its numbers from a second, reachable helper
  // would not be caught here. That residual is stated rather than papered over - the round-38
  // sweep did not construct it.
  const r31CodeOnly = (src) => String(src)
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1 ')
    .replace(/'[^'\n]*'/g, "''")
    .replace(/"[^"\n]*"/g, '""');
  const r31CallRe = new RegExp('const\\s+run\\s*=\\s*r31NodeCountedResult\\s*\\(', 'g');
  function r31CallBindingErrors(src) {
    const errors = [];
    const found = [...r31CodeOnly(src).matchAll(r31CallRe)];
    if (found.length !== 2) {
      errors.push('EXACTLY TWO CODE call sites must bind \`const run = ' + 'r31NodeCountedResult(\`;'
        + ' observed ' + found.length + ' in code (comments and strings do not count). A call site'
        + ' re-pointed at a parallel helper is exactly the construction this row exists to refuse.');
      return errors;
    }
    for (const m of found) {
      const body = r31CodeOnly(src);
      const call = body.slice(m.index, body.indexOf(';', m.index));
      const thirdArg = call.slice(call.indexOf('r.status, out,') + 'r.status, out,'.length).trim();
      if (!(thirdArg.startsWith('"') || thirdArg.startsWith("'")
        || /^[A-Za-z0-9_$]*[Ll]abel/.test(thirdArg))) {
        errors.push('both call sites must pass a LABEL (or a variable named label) as the third'
          + ' argument, never a number or a summary object - that shape is what F3 removed.'
          + ' Observed ' + JSON.stringify(thirdArg.slice(0, 120)));
      }
    }
    return errors;
  }
  assert.deepEqual(r31CallBindingErrors(self), [], 'the SHIPPED bytes must bind the call in CODE: '
    + JSON.stringify(r31CallBindingErrors(self)));
  const construction = self
    .split(throughHelper).join('const run =  r31NodeCountedResultFromCaller(')
    + String.fromCharCode(10)
    + '// decoy 1: const run = ' + 'r31NodeCountedResult(r.status, out, "label")'
    + String.fromCharCode(10)
    + '// decoy 2: const run = ' + 'r31NodeCountedResult(r.status, out, label)'
    + String.fromCharCode(10)
    + "const r31Decoy = 'const run = " + 'r31NodeCountedResult(r.status, out, \'label\')' + "';"
    + String.fromCharCode(10)
    + 'function r31NodeCountedResultFromCaller(status, out, numbers) {'
    + String.fromCharCode(10)
    + '  return { status, out, notOk: numbers.notOk, skipped: numbers.skipped };'
    + String.fromCharCode(10) + '}' + String.fromCharCode(10);
  assert.notEqual(construction, self, 'the mutation premise: the construction must differ');
  const constructionErrors = r31CallBindingErrors(construction);
  assert.ok(constructionErrors.length > 0, 'MEASURED: the sweep-49/verifier construction - two real'
    + ' call sites re-pointed at a parallel helper plus the old needle twice in comments and once in'
    + ' a string - must be RED. On the round-37 bytes it was GREEN (128/128/0/0).');
  assert.ok(constructionErrors.some((e) => e.includes('TWO CODE call sites')), 'and it must be RED for'
    + ' the CALL, not for a spelling: ' + JSON.stringify(constructionErrors));

});
// ===========================================================================
// ROUND 32 - THE RECURSION GUARD IS ITSELF MEASURED.
//
// A guard that changes a row's verdict must be validated, and an assertion that
// cannot fail is a defect. This row validates the round-32 switch in BOTH
// directions, so the S43-1 mechanism cannot return silently: a bare
// R31_CHILD_RUN=1 must FAIL a gated row LOUDLY (never 'ok'), and the SAME switch
// with the marker the harness writes must still be a legitimate child run.
//
// ROUND 33 ADDS THE CASE TABLE (F1 / SW44-1). Round 32's marker check was
// `existsSync` only, so an empty file, wrong bytes, a directory, a symlink and a
// chmod-000 file ALL stood the HIGH row down. Leg (1b) below measures the verdict
// function over thirteen constructions of the marker — the nine the mandate names,
// the wrong-nonce case, the round-32 recipe and the parent-directory case — and
// requires that EXACTLY ONE of them (the regular file this harness wrote, named for
// the nonce this spawn drew and carrying that nonce) is a spawned child. A future
// edit that reopens any of them reddens HERE.
// ===========================================================================
test('R31-CHILD-SWITCH-UNBACKED [HIGH, harness integrity]: a switch the harness did not corroborate'
  + ' FAILS a gated row instead of standing it down, and the same switch WITH the harness marker is'
  + ' still a child run', (t) => {
    // DELIBERATELY NOT GATED, unlike the 28 tripwire rows. This row is about the
    // HARNESS's own recursion guard, not about the revision under test, so it runs on
    // every tree including the declared archived legs (where it also passes), and it
    // cannot stand anything down. Gating it would have added one skip to each archived
    // leg and moved the historic 28 for no benefit.
    //
    // (1) THIS PROCESS. In a top-level run there is no switch at all; in a child the
    // harness spawned there is one AND a marker. Either way the guard must report NO
    // error, or every gated row above it would already have failed.
    assert.equal(R31_CHILD_RUN_ERROR, null, 'the guard must report NO error in a process that reached'
      + ' this row. Observed: ' + R31_CHILD_RUN_ERROR);
    assert.equal(R31_IS_SPAWNED_CHILD, R31_CHILD_RUN_SWITCH && R31_CHILD_RUN_ERROR === null,
      'the switch, the nonce and the artefact must agree: R31_IS_SPAWNED_CHILD is true exactly when the'
      + ' switch is held AND the verdict found the marker this harness wrote for THIS spawn. Observed'
      + ' switch=' + R31_CHILD_RUN_SWITCH + ' spawned=' + R31_IS_SPAWNED_CHILD);
    if (!R31_CHILD_RUN_SWITCH) {
      // SW44-7: '' (an exported-but-empty variable) and '0' are the ordinary "off"
      // spellings and no longer redden this row - nothing is stood down by them, so a
      // red row would be a false positive. Any OTHER value is still reported: it is not
      // the switch's own value, the harness refuses to guess what it meant, and it is
      // exactly the shape an inherited environment takes.
      const rawSwitch = process.env.R31_CHILD_RUN;
      assert.ok(rawSwitch === undefined || rawSwitch === '' || rawSwitch === '0',
        'a top-level run must carry no R31_CHILD_RUN switch: observed ' + JSON.stringify(rawSwitch)
        + '. Only the literal 1 is the switch (it is honoured only with this spawn\'s nonce and marker);'
        + ' an empty value and 0 are treated as "not set" rather than as a warning.');
    }

    // (1b) THE CASE TABLE (round 33, F1). Every case is a real filesystem object in a
    // real directory, and the SAME function the module-level verdict uses answers for
    // it, so this is a measurement of the guard and not a restatement of it.
    const table = tempDir(t, 'dnb-r33-marker-');
    const LF = R31_CHILD_RUN_LF;
    const nonce = r31NewChildRunNonce();
    const otherNonce = r31NewChildRunNonce();
    assert.notEqual(nonce, otherNonce, 'fixture premise: two CSPRNG draws of the nonce must differ');
    const caseDir = (name) => {
      const d = join(table, name);
      mkdirSync(d, { recursive: true });
      return d;
    };
    const markerAt = (dir, n = nonce) => join(dir, r31ChildRunMarkerName(n));
    const verdictFor = (dir, n) => r31SpawnedChildVerdict({ switchOn: true, nonce: n, cwd: dir });
    const realMarker = join(table, 'the-real-marker');
    writeText(realMarker, r31ChildRunMarkerContent(nonce));
    const goodDir = caseDir('good');
    writeText(markerAt(goodDir), r31ChildRunMarkerContent(nonce));
    const symlinkDir = caseDir('symlink-to-real');
    symlinkSync(realMarker, markerAt(symlinkDir));
    const devnullDir = caseDir('symlink-to-devnull');
    symlinkSync('/dev/null', markerAt(devnullDir));
    const directoryDir = caseDir('directory');
    mkdirSync(markerAt(directoryDir));
    const emptyDir = caseDir('empty-file');
    writeText(markerAt(emptyDir), '');
    const wrongDir = caseDir('wrong-content');
    writeText(markerAt(wrongDir), 'WRONG');
    const unreadableDir = caseDir('unreadable');
    // The bytes are the marker text with a DIFFERENT nonce, then the file is made
    // unreadable. On a host where the tests run as root, chmod 000 does not stop the
    // read, and the case lands on the content branch instead of the read branch - both
    // are MARKER MALFORMED and both must refuse, so the assertion is on the VERDICT and
    // the t.diagnostic records which branch this host took. Nothing is skipped.
    writeText(markerAt(unreadableDir), R31_CHILD_RUN_MARKER_TEXT + LF + otherNonce + LF);
    chmodSync(markerAt(unreadableDir), 0o000);
    const wrongNonceDir = caseDir('wrong-nonce-content');
    writeText(markerAt(wrongNonceDir), r31ChildRunMarkerContent(otherNonce));
    const recipeDir = caseDir('round-32-recipe');
    // THE ROUND-32 RECIPE, VERBATIM: the fixed name and the fixed text the old check
    // accepted. It is not this harness's marker any more and may not corroborate.
    writeText(join(recipeDir, '.r31-child-run-marker'), R31_CHILD_RUN_MARKER_TEXT + LF);
    const parentDir = caseDir('parent-directory-case');
    const childDir = join(parentDir, 'run-root');
    mkdirSync(childDir, { recursive: true });
    writeText(join(parentDir, r31ChildRunMarkerName(nonce)), r31ChildRunMarkerContent(nonce));
    const fifoDir = caseDir('fifo');
    const fifoMade = spawnSync('mkfifo', [markerAt(fifoDir)], { encoding: 'utf8' });
    const fifoOk = fifoMade.status === 0;
    const absentDir = caseDir('no-marker');

    const cases = [
      ['no marker at all', absentDir, nonce, false, 'NOT A SPAWNED CHILD'],
      ['the artefact runF24OnTree writes: a regular file named for this spawn, carrying this spawn\'s'
        + ' nonce', goodDir, nonce, true, null],
      ['symlink to the real marker', symlinkDir, nonce, false, 'MARKER MALFORMED'],
      ['symlink to /dev/null', devnullDir, nonce, false, 'MARKER MALFORMED'],
      ['empty directory of that name', directoryDir, nonce, false, 'MARKER MALFORMED'],
      ['empty regular file', emptyDir, nonce, false, 'MARKER MALFORMED'],
      ['regular file with WRONG content', wrongDir, nonce, false, 'MARKER MALFORMED'],
      ['regular file whose bytes carry a DIFFERENT nonce, made unreadable', unreadableDir, nonce, false,
        'MARKER MALFORMED'],
      ['regular file whose bytes carry a DIFFERENT nonce', wrongNonceDir, nonce, false, 'MARKER MALFORMED'],
      ['the round-32 recipe: the fixed name ".r31-child-run-marker" with the fixed text', recipeDir, nonce,
        false, 'NOT A SPAWNED CHILD'],
      ['the correct marker in the PARENT directory', childDir, nonce, false, 'NOT A SPAWNED CHILD'],
      ['no nonce exported for the switch at all', absentDir, '', false, 'NOT A SPAWNED CHILD'],
    ];
    if (fifoOk) {
      cases.push(['FIFO of that name', fifoDir, nonce, false, 'MARKER MALFORMED']);
    } else {
      t.diagnostic('R31 marker table: this host has no mkfifo, so the FIFO case could not be CONSTRUCTED.'
        + ' It is not skipped silently: the count asserted below is 12 in that case and 13 here.');
    }
    let spawnedCount = 0;
    for (const [name, dir, n, expectSpawned, expectKind] of cases) {
      const v = verdictFor(dir, n);
      t.diagnostic('R31 marker table [' + name + ']: spawned=' + v.spawned + ' reason='
        + (v.reason === null ? 'none' : JSON.stringify(v.reason.slice(0, 110) + '...')));
      assert.equal(v.spawned, expectSpawned, 'the marker table case [' + name + '] must be spawned='
        + expectSpawned + '. A wrong verdict here is the fail-open sweep 44 measured (a name in cwd was'
        + ' enough). Observed reason: ' + String(v.reason));
      if (expectSpawned) {
        spawnedCount++;
        assert.equal(v.reason, null, 'and the one accepted case must carry NO error');
      } else {
        assert.ok(v.reason !== null && v.reason.startsWith('R31_CHILD_RUN=1 is set, but '),
          'every refused case must FAIL LOUDLY with the guard\'s own message. Observed: ' + String(v.reason));
        assert.ok(v.reason.includes(expectKind), 'and the message must say WHICH kind of refusal this is ('
          + expectKind + '), so a reader can tell a hand-set switch from a damaged run root. Observed: '
          + v.reason);
      }
    }
    assert.equal(spawnedCount, 1, 'EXACTLY ONE construction may stand a row down: the regular file this'
      + ' harness wrote for THIS spawn. Observed ' + spawnedCount + ' of ' + cases.length + ' cases'
      + ' accepted.');
    assert.equal(cases.length, fifoOk ? 13 : 12, 'the case count is pinned so a case cannot be dropped'
      + ' silently');

    // A COMPLETE, MARKER-FREE COPY of the tree the child needs (the f24 file reads
    // SKILL.md and the shipped example at load time). Only the six entries below are
    // copied and the marker is never one of them, so each child root starts with none.
    const buildChildRoot = () => {
      const root = tempDir(t, 'dnb-r32-switch-');
      for (const d of ['scripts', 'tests', 'briefings', 'examples', 'reference']) {
        cpSync(join(SKILL_ROOT, d), join(root, d), { recursive: true });
      }
      for (const file of ['SKILL.md', 'README.md']) cpSync(join(SKILL_ROOT, file), join(root, file));
      return root;
    };
    const baseChildEnv = { ...process.env };
    delete baseChildEnv.NODE_TEST_CONTEXT;
    delete baseChildEnv.HARDENING_PIN_REVISION;
    baseChildEnv.R31_CHILD_RUN = '1';
    const runChild = (root, env) => {
      const r = spawnSync(process.execPath, ['--test', '--test-concurrency=1', '--test-reporter=tap',
        '--test-name-pattern=R23-NO-SKIP-OUTSIDE-DECLARATION', 'tests/hardening-2026-10-11-f24.test.mjs'],
      { encoding: 'utf8', cwd: root, timeout: 300_000, env });
      if (r.error) throw r.error;
      const out = String(r.stdout || '') + String(r.stderr || '');
      assert.ok(/# (tests|pass|fail) /.test(out), 'the child run produced NO summary line, so it measured'
        + ' NOTHING (the nested-node:test failure mode). out: ' + JSON.stringify(out.slice(0, 300)));
      // ROUND 34 (SW45-F2): the same cross-check as runF24OnTree - this child run's row
      // verdict is the evidence the whole no-skip claim rests on, so its text counters must
      // agree with node's own summary or the measurement is refused.
      //
      // ROUND 36 (verify-02e8cc2 F3): that cross-check, and the derivation of both text
      // patterns, now live INSIDE r31NodeCountedResult - this path cannot skip it and cannot
      // supply the numbers, which is what makes the binding more than a call spelling.
      const run = r31NodeCountedResult(r.status, out,
        'R31 child run (--test-name-pattern=R23-NO-SKIP-OUTSIDE-DECLARATION)');
      return run;
    };

    // (2) THE COUNTERFACTUAL THAT MATTERS: the identical file, carrying the switch
    // AND A VALID NONCE and NOT the marker, must go RED with the guard's own message.
    // Round 31 measured 'ok 1' with exit 0 here - that is sweep 43's reproduction A.
    const unbacked = runChild(buildChildRoot(), { ...baseChildEnv, R31_CHILD_RUN_NONCE: nonce });
    t.diagnostic('R31 unbacked-switch child: exit=' + unbacked.status + ' notOk=' + unbacked.notOk
      + ' skipped=' + unbacked.skipped + ' :: '
      + (unbacked.out.match(/^# (tests|pass|fail|skipped) .*$/gm) || []).join(' | '));
    assert.equal(unbacked.notOk, 1, 'the ONE gated row the pattern selects must FAIL when the switch has'
      + ' no marker behind it. A passing row here IS the sweep-43 fail-open. TAP: '
      + JSON.stringify(unbacked.out.slice(0, 400)));
    assert.notEqual(unbacked.status, 0, 'and the unbacked child must not exit 0');
    assert.equal(unbacked.skipped, 0, 'and it must FAIL LOUDLY rather than skip or stand the row down');
    assert.match(unbacked.out, /R31_CHILD_RUN=1 is set, but/, 'the failure must carry the guard message'
      + ' itself, so a reader can see WHY. TAP: ' + JSON.stringify(unbacked.out.slice(0, 700)));

    // (2b) THE ROUND-32 RECIPE, END TO END: the switch, a valid nonce, and the OLD
    // fixed-name fixed-text marker that round 32 accepted. It must go RED. This is the
    // leg that proves the mark is no longer a NAME a caller can write by hand.
    const recipeRoot = buildChildRoot();
    writeText(join(recipeRoot, '.r31-child-run-marker'), R31_CHILD_RUN_MARKER_TEXT + LF);
    const recipe = runChild(recipeRoot, { ...baseChildEnv, R31_CHILD_RUN_NONCE: nonce });
    t.diagnostic('R31 round-32-recipe child: exit=' + recipe.status + ' notOk=' + recipe.notOk
      + ' skipped=' + recipe.skipped + ' :: '
      + (recipe.out.match(/^# (tests|pass|fail|skipped) .*$/gm) || []).join(' | '));
    assert.equal(recipe.notOk, 1, 'the round-32 recipe (a file called .r31-child-run-marker, whatever its'
      + ' bytes) must FAIL the gated row now that the marker is named for a per-spawn nonce. TAP: '
      + JSON.stringify(recipe.out.slice(0, 400)));
    assert.notEqual(recipe.status, 0, 'and that child must not exit 0');

    // (3) AND THE OTHER DIRECTION: the same switch WITH the marker the harness writes
    // for the nonce it drew is a legitimate child run - the recursion stand-down is
    // reported as a diagnostic and the row still passes. Without this leg the guard
    // could be "always red", which would break the harness it protects.
    //
    // THIS LEG IS NOT A RECIPE. There is no constant to copy: the nonce is drawn here
    // from the CSPRNG and the marker is written for THAT draw, through the same two
    // helpers the spawn path uses. A reader who imitates it has re-implemented the
    // harness's own spawn - which is exactly the residual stated in the marker
    // docblock, not a one-token forgery of a hand-set switch.
    const backedRoot = buildChildRoot();
    const backedNonce = r31NewChildRunNonce();
    writeText(join(backedRoot, r31ChildRunMarkerName(backedNonce)),
      r31ChildRunMarkerContent(backedNonce));
    const backed = runChild(backedRoot, { ...baseChildEnv, R31_CHILD_RUN_NONCE: backedNonce });
    t.diagnostic('R31 marker-backed-switch child: exit=' + backed.status + ' notOk=' + backed.notOk
      + ' skipped=' + backed.skipped);
    assert.equal(backed.notOk, 0, 'with the harness marker present the same switch is a legitimate child'
      + ' run and the row must PASS. TAP: ' + JSON.stringify(backed.out.slice(0, 400)));
    assert.equal(backed.status, 0, 'and that child must exit 0');
    assert.equal(backed.skipped, 0, 'and it must not skip: the recursion guard is a diagnostic here, not a'
      + ' TAP skip');
    assert.match(backed.out, /not re-run inside a child harness/, 'and it must SAY that it stood the'
      + ' child leg down, so a reader can tell the suppression from a silent pass. TAP: '
      + JSON.stringify(backed.out.slice(0, 700)));
  });
test('R30-CANONICAL-SPELLING [HIGH, harness integrity]: the declaration line the harness substitutes is'
  + ' pinned to the shipped bytes, so a drift reddens HERE instead of failing every tripwire row', (t) => {
  const shippedSrc = readFileSync(join(SKILL_ROOT, 'scripts', 'update-state.mjs'), 'utf8');
  const lines = shippedSrc.split(String.fromCharCode(10));
  const declLine = lines.find((l) => l.startsWith('const DATED_BRIEFING_NAME'));
  assert.equal(declLine, R23_CANONICAL_LINE_TEXT, 'the canonical declaration line must be the shipped'
    + ' bytes. Observed shipped: ' + JSON.stringify(declLine) + ', pin: '
    + JSON.stringify(R23_CANONICAL_LINE_TEXT));
  assert.equal(lines.filter((l) => l.startsWith('const DATED_BRIEFING_NAME')).length, 1,
    'the shipped source must carry exactly ONE line opening the declaration; two would make the shape'
    + ' locator ambiguous (r23PatternMatch refuses that as a harness error)');
  t.diagnostic('R31 canonical declaration pinned to the shipped bytes: ' + JSON.stringify(declLine));
});
test('R23-PATTERN-LINE-SHAPE [MEDIUM, tolerance]: the declaration shape accepts the ordinary spellings'
  + ' and rejects every ECMAScript LineTerminator inside the value', (t) => {
  const LF = String.fromCharCode(10);
  const CR = String.fromCharCode(13);
  const LS = String.fromCharCode(0x2028);
  const PS = String.fromCharCode(0x2029);
  const shape = () => new RegExp(R23_PATTERN_LINE_SHAPE.source, 'gm');
  const accepts = [
    ['canonical', 'const DATED_BRIEFING_NAME = /x/;'],
    ['one space after =', 'const DATED_BRIEFING_NAME =  /x/;'],
    ['two spaces before =', 'const DATED_BRIEFING_NAME  = /x/;'],
    ['no space around =', 'const DATED_BRIEFING_NAME=/x/;'],
    ['TAB around =', 'const DATED_BRIEFING_NAME' + String.fromCharCode(9) + '=' + String.fromCharCode(9) + '/x/;'],
    ['trailing // comment', 'const DATED_BRIEFING_NAME = /x/; // note'],
    ['trailing spaces', 'const DATED_BRIEFING_NAME = /x/;   '],
    ['CRLF line ending', 'const DATED_BRIEFING_NAME = /x/;' + CR + LF],
    ['body carrying ;', 'const DATED_BRIEFING_NAME = /^a;b$/;'],
    // The accepted tolerance round 27 disclosed: matched as ONE line, so the
    // substitution replaces the trailing statement in the COPY too. It is kept
    // because excluding ';' from the value class would also reject the case above,
    // and it can no longer be silent: the substitution control fails loudly.
    ['code after the declaration', 'const DATED_BRIEFING_NAME = /x/; const y = 1;'],
  ];
  const rejects = [
    ['INDENTED declaration', '  const DATED_BRIEFING_NAME = /x/;'],
    ['let instead of const', 'let DATED_BRIEFING_NAME = /x/;'],
    ['split across a LINE FEED', 'const DATED_BRIEFING_NAME =' + LF + '  /x/;'],
    ['CR inside the value', 'const DATED_BRIEFING_NAME = /a' + CR + 'b/;'],
    ['U+2028 inside the value', 'const DATED_BRIEFING_NAME = /a' + LS + 'b/;'],
    ['U+2029 inside the value', 'const DATED_BRIEFING_NAME = /a' + PS + 'b/;'],
  ];
  for (const [tag, line] of accepts) {
    assert.equal([...line.matchAll(shape())].length, 1, 'the shape must ACCEPT [' + tag + ']: '
      + JSON.stringify(line));
  }
  for (const [tag, line] of rejects) {
    assert.equal([...line.matchAll(shape())].length, 0, 'the shape must REJECT [' + tag + ']: '
      + JSON.stringify(line));
  }
  assert.equal([...'const DATED_BRIEFING_NAME = /x/; const y = 1;'.matchAll(shape())][0][0],
    'const DATED_BRIEFING_NAME = /x/; const y = 1;',
    'the accepted tolerance must swallow the WHOLE line, which is what the docblock states');
  assert.equal(accepts.length + rejects.length, 16, 'the case count is pinned so a case cannot be'
    + ' dropped silently');
});

