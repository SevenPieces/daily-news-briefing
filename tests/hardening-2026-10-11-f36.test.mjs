// Hardening 2026-10-11 - independent test design, F36 batch (fix round 24).
//
// REVISION UNDER TEST: 8e0d4a6 (branch harden/2026-10-11, the parent of the
// round-24 fix), with the round-24 mandate .hardening/fix-round-24-mandate.md as
// the specification. The findings are .hardening/adversarial/sweep36/REPORT.md
// F36-1, F36-2 and F36-3. F36-4 (the f24 tripwire block), F36-5 and F36-6 (the
// committed prose) belong to another role and are NOT pinned here.
//
// WHAT THE ROUND CHANGES (the properties asserted below)
//   F36-2 [HIGH, regression] the flag guard refuses every flag except 'i' and
//        'd'; 'u' is refused BY NAME again. At 8e0d4a6 the guard is the literal
//        /[mxsv]/ plus g/y, so 'u' was silently ACCEPTED (the parent d76c04d
//        refused it). Property: a DATED_BRIEFING_NAME carrying 'u' - alone or
//        beside 'i'/'d' - stops the run at exit 2 with the by-name arm's own
//        named diagnostic, writes nothing, and never reaches a document.
//   F36-1 [HIGH] the case class of a character under non-unicode 'i' is
//        ENGINE-ATTESTED: the length-1-toUpperCase key yields a candidate
//        SUPERSET and membership is decided by the engine with
//        /^(?:[<ch>])$/. Property: a character the compiled pattern's class
//        ACCEPTS as the other case must be RETURNED by the walk, so a refused
//        document at that name - reachable only by the by-name arm - is read and
//        refuses the run. The negative half is that the engine's own singletons
//        (Kelvin sign, dotless i, dotted I, long s, Ohm sign, sharp s) must NOT
//        gain a member.
//   F36-3 [HIGH] the self-check rebuilds the pattern with the pattern's OWN
//        flags. Its observable consequence is the F36-2 'iu' shape below; see
//        the limitation block for why it cannot be observed separately once 'u'
//        is refused.
//
// THE ORACLE IS THE ENGINE, NEVER A COPY OF THE DERIVATION. Every assertion in
// this file is either (a) a compiled RegExp (new RegExp(body, flags) built from
// the shape under test, asserted about the document name BEFORE the run) or (b)
// the SHIPPED CLI driven on a copy of scripts/update-state.mjs whose
// DATED_BRIEFING_NAME line is the shape under test. Nothing here re-implements
// briefingNameSpellings(), caseExpanded(), caseClosure() or the attestation; no
// derived name list is ever constructed in this file. The derivation is a
// private function of a script with no main guard, so the CLI is the only
// honest instrument - and it is the production path, which is what the property
// is about.
//
// THE HARNESS, in the house style of tests/hardening-2026-10-11-f24.test.mjs:
// a scratch tree whose scripts/ is a copy of the shipped one with ONLY the
// DATED_BRIEFING_NAME line replaced, and a refused briefing (a gate-refused
// document, so reading it must refuse the run) written into the run ROOT - the
// directory that CONTAINS the own directory 'out'. The own-directory walk
// cannot reach the run root, so the document is reachable ONLY by the by-name
// arm, which is the arm that calls the derivation. A name the derivation misses
// is therefore never read and the run RECORDS (exit 0, state written, stderr
// carrying only the fixture's own warning) - the silent fail-open this round
// removes.
//
// WHICH ROW IS RED WHERE (the classification a reader needs; the measurements
// themselves are reported in .hardening/fix-round-24-testdesign/ and in the
// round's own report):
//   row                              RED at 8e0d4a6   GREEN after the fix
//   F36-1-MICRO                            yes              yes
//   F36-1-FINAL-SIGMA                      yes              yes
//   F36-1-DIGRAPH-DZ                       yes              yes
//   F36-1-MICRO-REVERSE                    yes              yes
//   F36-1-BMP-ENGINE-SAMPLE                yes              yes
//   F36-1-MICRO-WITH-D-FLAG                yes              yes
//   F36-1-SINGLETON-CONTROLS                no (pin)        yes
//   F36-2-U-FLAG-REFUSED                   yes              yes
//   F36-2-IUD-FLAG-REFUSED                 yes              yes
//   F36-3-IU-SELF-CHECK-SHAPE              yes              yes
//   F36-2-ID-ACCEPTED-CONTROL               no (pin)        yes
//   F36-2-G-STATEFUL-STILL-REFUSED          no (pin)        yes
// Three rows cannot be red at 8e0d4a6 and are CONTROLS: two protect the fix
// from over-refusal (an allowlist that refused 'i'/'d' would be a worse defect
// than the one being fixed) and the third pins the engine's NEGATIVE answer,
// which the old model already got right. They are labelled as pins, not as
// tripwires, exactly as this run's convention requires.
//
// ===========================================================================
// WHAT THIS FILE'S ALPHABET AND CONSTRUCT LIST CANNOT EXPRESS
// ===========================================================================
//
// * ASTRAL CODE POINTS. Not one row here can see them. The BMP sample below
//   stops at U+FFFF; the walk's unit is the UTF-16 CODE UNIT and its case key
//   (toUpperCase().length === 1) is a code-unit test, so an astral character's
//   toUpperCase() is TWO code units and no astral pair can even be grouped by
//   the key. MEASURED by hand with the compiled engine: /i is FALSE for the
//   Deseret pair U+10400/U+10428, for Osage U+104B0/U+104D8 and for Adlam
//   U+1E900/U+1E922, and TRUE for all three only under /iu - and under the
//   fixed revision 'u' is refused (F36-2), so no astral witness is reachable
//   through the shipped CLI at all. Consequence stated plainly: a wrong astral
//   model (or a wrong 'u' model) is outside this file's reach and this file
//   would not notice one. The round-24 walk's astral behaviour is UNTESTED here,
//   not "verified unchanged".
// * BOUNDED SAMPLE OF THE BMP HOLE SET. MEASURED with the engine over the whole
//   BMP (my own scan, this round): 1144 colliding key classes, 2392 engine-true
//   ordered pairs under /i, of which 75 pairs / 67 sources are pairs the old
//   3-slot model cannot produce. The single scan row drives 12 of the 25 pairs
//   whose source is already upper case (23 distinct sources); the other 50 pairs
//   - including every lowercase-direction witness such as U+00B5->U+03BC except
//   the one dedicated row - are DECLARED here and NOT driven. A witness outside
//   that sample is invisible.
// * UNBOUNDED AND QUANTIFIED PIECES. Every shape in this file has a
//   one-character class and no quantifier. The case closure is applied per
//   character in the walk, so a per-character defect SHOULD surface at one
//   character - but that is an argument, not a measurement, and a cost or
//   truncation defect that appears only when a class is quantified (or when the
//   derived list crosses MAX_BRIEFING_NAME_CANDIDATES and tooMany() fires) is
//   outside this file's reach.
// * CONSTRUCTS NOT ENUMERATED. Only classes of single characters, with the flags
//   'i', 'id', 'u', 'iu', 'iud' and 'g'. Not covered: RANGES whose endpoint is a
//   case-mapping character (e.g. [a-<witness>]), the \xHH and \uHHHH spellings
//   of a witness, the d/w/s shorthands as members, alternation branches, groups,
//   and every construct outside the round-23 allowlist. The F36-1 root cause is
//   per character, so a range endpoint should inherit it - again an inference,
//   not a measurement.
// * THE ONE VALUE I DERIVED RATHER THAN ATTESTED, and it is a SELECTOR, never an
//   assertion: the BMP sample row chooses its witnesses with
//   String.prototype.toUpperCase/toLowerCase (upper-case sources whose
//   engine-attested partner is not their lowercase spelling). That rule
//   characterises the OLD model's blind spot; the ASSERTION is still the shipped
//   CLI on each chosen witness, and the per-witness premise that the compiled
//   pattern accepts the name is also the engine.
// * F36-3 HAS NO OBSERVABLE ROW OF ITS OWN on a revision that refuses 'u'. Once
//   only 'i' and 'd' can reach the self-check, new RegExp(text, flags) and
//   new RegExp(text, ignoreCase ? 'i' : '') accept the same language - 'd'
//   changes only what exec() reports - so no row can distinguish the two. The
//   F36-3 row below pins the end-to-end consequence of the sweep-36 self-check
//   shape (an 'iu' pattern whose accepted language holds a witness the walk
//   misses) and says in its own comment which half of the property it can and
//   cannot measure. The self-check's own flag usage is NOT measured by this file.
// ===========================================================================
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { SKILL_ROOT, tempDir, writeJson, writeText } from "./helpers.mjs";
import { state } from "./fixtures.mjs";
import { gateVerdict } from "../scripts/lib/sections.mjs";

const RUN_DATE = "2026-10-12";
const FLOOR = "2026-10-11"; // the state's lastBriefingDate in every layout below
const DOC_BASE = readFileSync(join(SKILL_ROOT, "examples", "sample-briefing.md"), "utf8");

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

/**
 * A briefing BOTH gates refuse, on a rule the whole gate verdict carries: the
 * outlet is cited with m.gmw.cn while its Sources line points at
 * totally.example. The same mutation hardening-2026-10-11-f24/g19/g20 use.
 */
function refusedBriefing() {
  let text = DOC_BASE.split("EXAMPLE TECH").join("\u5149\u660e\u7f51");
  text = text.split("https://example.com/f").join("https://m.gmw.cn/story-1");
  const from = "- \u5149\u660e\u7f51 - https://m.gmw.cn/story-1";
  const to = "- \u5149\u660e\u7f51 - https://totally.example/other";
  assert.ok(text.includes(from), "fixture premise: the \u5149\u660e\u7f51 Sources line must carry the cited host");
  return text.split(from).join(to);
}

/** Fixture premise: gateVerdict() refuses the document, so reading it must refuse the run. */
function refusedByVerdict(md, what) {
  const causes = gateVerdict(md);
  assert.ok(causes.length > 0, "fixture premise: " + what + " must be refused by gateVerdict(), so a run that"
    + " RECORDS while this document sits in the run root is a silent fail-open. gateVerdict returned no cause.");
  return causes.length;
}

/**
 * A run laid out the way the skill documents it: OUT holds the run's items and
 * state, STAGE holds the run-start mark. The by-name arm reads candidates from
 * dirname(own dir) = this run's ROOT, which is where the rows below write their
 * refused document.
 */
function makeRun(t, prefix) {
  const root = tempDir(t, prefix);
  const out = join(root, "out");
  const stage = join(root, "stage");
  mkdirSync(out, { recursive: true });
  mkdirSync(stage, { recursive: true });
  const runStart = writeText(join(stage, ".run-start"), "");
  const itemsPath = writeJson(join(out, ".items.json"), []);
  const statePath = writeJson(join(out, "briefing-state.json"), state({ lastBriefingDate: FLOOR }));
  const before = readFileSync(statePath);
  return {
    root, out, stage, runStart, itemsPath, statePath,
    recorded: () => !before.equals(readFileSync(statePath)),
    lastBriefingDate: () => JSON.parse(readFileSync(statePath, "utf8")).lastBriefingDate,
  };
}

// ---------------------------------------------------------------------------
// The shape-under-test harness: a copy whose DATED_BRIEFING_NAME is replaced
// ---------------------------------------------------------------------------

/**
 * The DATED_BRIEFING_NAME line as a PREMISE, matched by SHAPE and not by an
 * exact string: round 24 rewrites the docblock around it, and a harness that
 * failed to substitute would measure the SHIPPED pattern instead of the shape
 * under test. The '.' cannot cross a line terminator, so this matches one line.
 */
const PATTERN_LINE = /^const DATED_BRIEFING_NAME = .*;$/m;

/**
 * A copy of the shipped scripts/ with DATED_BRIEFING_NAME replaced by the shape
 * under test, returned as the path of the script to drive. scripts/lib is
 * copied beside it because update-state.mjs imports it by a relative path.
 */
function makeShapeCopy(t, prefix, shape) {
  const text = new RegExp(shape.body, shape.flags || "");
  const root = tempDir(t, prefix);
  const scripts = join(root, "scripts");
  mkdirSync(scripts, { recursive: true });
  cpSync(join(SKILL_ROOT, "scripts", "lib"), join(scripts, "lib"), { recursive: true });
  const src = readFileSync(join(SKILL_ROOT, "scripts", "update-state.mjs"), "utf8");
  assert.match(src, PATTERN_LINE, "fixture premise: the shipped source must still carry a one-line"
    + " DATED_BRIEFING_NAME definition this harness can substitute, so a substitution cannot silently do"
    + " nothing. Looked for: " + PATTERN_LINE);
  const replacement = "const DATED_BRIEFING_NAME = new RegExp(" + JSON.stringify(text.source)
    + ", " + JSON.stringify(shape.flags || "") + ");";
  // FIXTURE PREMISE: the substitute line must itself compile, so a failure below
  // can never be a SyntaxError in this harness's own mutation.
  assert.doesNotThrow(() => new Function(replacement.replace("const ", "var ")),
    "fixture premise: the substituted line must be valid JavaScript. Observed: " + replacement);
  // The replacement is applied as a FUNCTION so that '$&', '$1' and friends
  // inside a pattern source cannot be reinterpreted by String.replace.
  const replaced = src.replace(PATTERN_LINE, () => replacement);
  assert.notEqual(replaced, src, "fixture premise: the substitution must land");
  writeText(join(scripts, "update-state.mjs"), replaced);
  return join(scripts, "update-state.mjs");
}

/**
 * One update-state.mjs update through the SHIPPED CLI on the mutated copy. The
 * refused document goes to the run ROOT - the container of the own directory -
 * where only the by-name arm can reach it, so this row measures the derivation
 * and not the guard's own walk.
 */
function runShape(t, prefix, shape, docName) {
  const scriptPath = makeShapeCopy(t, prefix, shape);
  const run = makeRun(t, prefix + "run-");
  writeText(join(run.root, docName), refusedBriefing());
  const r = spawnSync(process.execPath, [scriptPath, "update", "--state", run.statePath,
    "--items", run.itemsPath, "--out", run.statePath, "--run-start", run.runStart,
    "--date", RUN_DATE], { encoding: "utf8", cwd: run.root, timeout: 30_000 });
  if (r.error) throw r.error;
  return {
    status: r.status, stdout: r.stdout, stderr: r.stderr,
    recorded: run.recorded(), lastBriefingDate: run.lastBriefingDate,
    docPath: join(run.root, docName),
    accepts: new RegExp(shape.body, shape.flags || "").test(docName),
    derivationRefused: /cannot derive the briefing names from DATED_BRIEFING_NAME/.test(r.stderr),
    namesDocument: r.stderr.includes("refusing to record the run")
      && r.stderr.includes("does not match the output contract"),
    stack: /\n\s+at\s/.test(r.stderr),
  };
}

// ---------------------------------------------------------------------------
// The decisions, as entries (null = the property held)
// ---------------------------------------------------------------------------

/** The witness must be READ: exit 2, nothing written, the refusal naming THIS document. */
function witnessReadEntry(shape, upd) {
  const bad = [];
  if (upd.status !== 2) bad.push("exit " + upd.status + " (expected 2)");
  if (upd.recorded) bad.push("the state file was WRITTEN");
  if (upd.lastBriefingDate() !== FLOOR) bad.push("lastBriefingDate moved " + FLOOR + " -> " + upd.lastBriefingDate());
  if (!upd.namesDocument || !upd.stderr.includes(upd.docPath)) {
    bad.push("the refusal did not name " + upd.docPath + " as the document the guard read");
  }
  if (upd.derivationRefused) bad.push("the refusal came from the DERIVATION, so the row did not reach a document read");
  if (upd.stack) bad.push("a stack trace reached the user");
  return bad.length === 0 ? null : "[" + shape.tag + "] " + bad.join("; ")
    + "\n    shape: /" + shape.body + "/" + (shape.flags || "") + "   document: " + upd.docPath
    + "\n    exit " + upd.status + ", recorded " + upd.recorded + ", stderr: "
    + JSON.stringify(upd.stderr.split("\n")[0].slice(0, 200));
}

/** The shape's flags must be REFUSED BY NAME: exit 2, nothing written, the derivation's own diagnostic. */
function flagRefusalEntry(shape, upd) {
  const bad = [];
  if (upd.status !== 2) bad.push("exit " + upd.status + " (expected 2)");
  if (upd.recorded) bad.push("the state file was WRITTEN");
  if (upd.lastBriefingDate() !== FLOOR) bad.push("lastBriefingDate moved " + FLOOR + " -> " + upd.lastBriefingDate());
  if (!upd.derivationRefused) bad.push("the by-name arm's own named diagnostic"
    + " (/cannot derive the briefing names from DATED_BRIEFING_NAME/) is absent");
  if (upd.namesDocument) bad.push("the refusal was the DOCUMENT guard's, so the flags were NOT refused before"
    + " anything was read");
  // The diagnostic must NAME the flag string, in the CANONICAL order the engine
  // itself reports: RegExp.prototype.flags sorts the flags, so a shape written
  // 'iud' is the pattern's 'diu' and the shipped guard (which tests
  // regexp.flags) can only name it that way. The expected spelling is therefore
  // ENGINE-derived, not the literal this row wrote.
  const flagString = new RegExp(shape.body, shape.flags || "").flags;
  if (!upd.stderr.includes(JSON.stringify(flagString))) {
    bad.push("the diagnostic does not name the flag string " + JSON.stringify(flagString));
  }
  if (upd.stack) bad.push("a stack trace reached the user");
  return bad.length === 0 ? null : "[" + shape.tag + "] " + bad.join("; ")
    + "\n    flags: " + JSON.stringify(shape.flags)
    + "\n    exit " + upd.status + ", recorded " + upd.recorded + ", stderr: "
    + JSON.stringify(upd.stderr.split("\n")[0].slice(0, 220));
}

/** The run must RECORD: exit 0, the state written and advanced. */
function recordedEntry(shape, upd) {
  const bad = [];
  if (upd.status !== 0) bad.push("exit " + upd.status + " (expected 0)");
  if (!upd.recorded) bad.push("the state file was NOT written");
  if (upd.lastBriefingDate() !== RUN_DATE) bad.push("lastBriefingDate is " + upd.lastBriefingDate()
    + ", expected " + RUN_DATE);
  if (upd.derivationRefused) bad.push("the derivation refused a shape it must still understand");
  return bad.length === 0 ? null : "[" + shape.tag + "] " + bad.join("; ")
    + "\n    document: " + upd.docPath
    + "\n    exit " + upd.status + ", recorded " + upd.recorded + ", stderr: "
    + JSON.stringify(upd.stderr.split("\n")[0].slice(0, 200));
}

// ---------------------------------------------------------------------------
// F36-2 - the flag guard is an ALLOWLIST: every flag that is not 'i' or 'd' is
// refused BY NAME. At 8e0d4a6 the guard is /[mxsv]/ plus g/y, so 'u' walks in.
// ---------------------------------------------------------------------------

const F36_FLAG_SHAPES = [
  {
    tag: "F36-2-U-FLAG-REFUSED",
    finding: "F36-2 (sweep 36): round 23's guard /[mxsv]/ dropped 'u' from d76c04d's /[uxs]/ and the docblock"
      + " allowlist never named it, so 'u' was neither allowlisted nor refused",
    body: "^briefing-(\\d{4}-\\d{2}-\\d{2})\\.s$", flags: "u",
    doc: "briefing-" + RUN_DATE + ".md",
    why: "the document is NOT one the /u pattern accepts (the engine decides that below), so on a revision that"
      + " silently ACCEPTS 'u' nothing reads it and the run RECORDS; on the fixed revision the pattern is refused"
      + " by name before any document is read",
  },
  {
    tag: "F36-2-IUD-FLAG-REFUSED",
    finding: "F36-2: the mandate requires an ALLOWLIST (the flag set must be a subset of {i,d}), not the letter"
      + " 'u' alone being re-added to a denylist",
    body: "^briefing-(\\d{4}-\\d{2}-\\d{2})\\.s$", flags: "iud",
    doc: "briefing-" + RUN_DATE + ".md",
    why: "'u' beside the two allowed flags must be refused exactly as 'u' alone is; a guard that tested only"
      + " 'the flags string is exactly u' would accept this one. The engine reports this flag string in its"
      + " canonical order ('diu'), which is why the row asserts against RegExp.prototype.flags",
  },
];

for (const shape of F36_FLAG_SHAPES) {
  test(shape.tag + " [HIGH, fail-open]: DATED_BRIEFING_NAME flags "
    + JSON.stringify(shape.flags) + " must be REFUSED BY NAME, not silently accepted", (t) => {
    // PREMISE, engine-attested: the pattern compiles and the document is NOT one
    // it accepts, so nothing but the derivation can decide this run.
    const wants = new RegExp(shape.body, shape.flags);
    assert.equal(wants.test(shape.doc), false, "fixture premise: the document must NOT be a name the /"
      + shape.flags + " pattern accepts, so this row measures the FLAG GUARD and not a document read");
    const upd = runShape(t, "dnb-f36-" + shape.tag + "-", shape, shape.doc);
    const entry = flagRefusalEntry(shape, upd);
    if (entry) t.diagnostic(entry);
    assert.equal(entry, null, shape.finding
      + "\n  WHY: " + shape.why
      + "\n  PROPERTY: after the fix only 'i' and 'd' may pass the guard; a run whose DATED_BRIEFING_NAME"
      + " carries any other flag must stop at exit 2 with the by-name arm's named diagnostic and write"
      + " nothing. MEASURED at 8e0d4a6 this row is RED: the run exits 0 and writes the state."
      + "\n  " + (entry || ""));
  });
}

test("F36-2-ID-ACCEPTED-CONTROL [LOW, coverage]: the two flags the allowlist KEEPS ('i' and 'd') must still"
  + " derive the accepted name and read the document, so the fix cannot over-refuse", (t) => {
  // FINDING PINNED: F36-2, the other direction. An allowlist that refused 'i' or
  // 'd' would break every case-tolerant configuration; this control is what makes
  // the two refusal rows above about the FLAG and not about refusing everything.
  const shape = { tag: "F36-2-ID-ACCEPTED-CONTROL", body: "^briefing-(\\d{4}-\\d{2}-\\d{2})\\.[mM][dD]$",
    flags: "id", doc: "briefing-" + RUN_DATE + ".md" };
  const wants = new RegExp(shape.body, shape.flags);
  assert.equal(wants.test(shape.doc), true, "fixture premise: the document must be a name the /id pattern"
    + " accepts, so a REFUSAL below is the document guard reading it");
  const upd = runShape(t, "dnb-f36-idctl-", shape, shape.doc);
  const entry = witnessReadEntry(shape, upd);
  if (entry) t.diagnostic(entry);
  assert.equal(entry, null, "F36-2-ID-ACCEPTED-CONTROL: /id must still pass the guard, the walk must still"
    + " derive briefing-" + RUN_DATE + ".md, and the guard must READ the refused document and refuse the run"
    + " at exit 2. MEASURED at 8e0d4a6 this row is GREEN (the 'd' flag was always accepted), so it is a"
    + " PIN against over-refusal, not a tripwire.\n  " + (entry || ""));
});

test("F36-2-G-STATEFUL-STILL-REFUSED [LOW, coverage]: the stateful flag 'g' keeps its own refusal while the"
  + " guard becomes an allowlist", (t) => {
  // FINDING PINNED: F36-2's rewrite, the boundary the mandate names ("g and y keep
  // their own dedicated diagnostic"). This row does NOT assert the wording; it
  // asserts that the flag is still refused by name and writes nothing.
  const shape = { tag: "F36-2-G-STATEFUL-STILL-REFUSED", body: "^briefing-(\\d{4}-\\d{2}-\\d{2})\\.[mM][dD]$",
    flags: "g", doc: "briefing-" + RUN_DATE + ".md" };
  const upd = runShape(t, "dnb-f36-gctl-", shape, shape.doc);
  const entry = flagRefusalEntry(shape, upd);
  if (entry) t.diagnostic(entry);
  assert.equal(entry, null, "F36-2-G-STATEFUL-STILL-REFUSED: 'g' was refused at 8e0d4a6 and must stay refused"
    + " after the guard is rewritten as an allowlist. MEASURED GREEN at 8e0d4a6; a PIN, not a tripwire.\n  "
    + (entry || ""));
});

// ---------------------------------------------------------------------------
// F36-3 - the self-check is not the pattern. The sweep-36 shape: an 'iu' pattern
// whose accepted language holds a witness the walk under i-modelling misses, and
// whose self-check (rebuilt with 'i' alone at 8e0d4a6) therefore blesses the
// short list. See the limitation block: once 'u' is refused this property has no
// separate observable consequence, so this row pins the end-to-end one.
// ---------------------------------------------------------------------------

const LONG_S = "\u017F"; // LATIN SMALL LETTER LONG S: NOT matched by /s/i without 'u'
const LONG_S_SHAPE = {
  tag: "F36-3-IU-SELF-CHECK-SHAPE",
  finding: "F36-3 (sweep 36, selfcheck.mjs) with F36-2's 'iu' e2e row: the walk returns 512 names under 'iu'"
    + " where the compiled pattern accepts 513+, and the self-check rebuilds the pattern with 'i' alone"
    + " (update-state.mjs:1165 at 8e0d4a6), so the missing U+017F is never detected",
  body: "^briefing-(\\d{4}-\\d{2}-\\d{2})\\.s$", flags: "iu",
  doc: "briefing-" + RUN_DATE + "." + LONG_S,
};

test(LONG_S_SHAPE.tag + " [HIGH, fail-open]: the sweep-36 'iu' shape - whose compiled pattern accepts the long s"
  + " as the class member 's' - must not record, so F36-3's short list cannot reach the run", (t) => {
  const wants = new RegExp(LONG_S_SHAPE.body, LONG_S_SHAPE.flags);
  assert.equal(wants.test(LONG_S_SHAPE.doc), true, "fixture premise: /iu (and only /iu) accepts "
    + JSON.stringify(LONG_S_SHAPE.doc) + " as the spelling of the class member 's'");
  const single = new RegExp(LONG_S_SHAPE.body, "i");
  assert.equal(single.test(LONG_S_SHAPE.doc), false, "fixture premise: /i WITHOUT 'u' REJECTS the long s, which"
    + " is exactly the self-check's flags at 8e0d4a6 - so the self-check could not see the short list");
  const upd = runShape(t, "dnb-f36-iulongs-", LONG_S_SHAPE, LONG_S_SHAPE.doc);
  const entry = flagRefusalEntry(LONG_S_SHAPE, upd);
  if (entry) t.diagnostic(entry);
  assert.equal(entry, null, LONG_S_SHAPE.finding
    + "\n  PROPERTY: no DATED_BRIEFING_NAME carrying 'u' may reach a document read, so this pattern (whose"
    + " compiled language contains a name the i-modelled walk misses) must refuse by name."
    + " MEASURED at 8e0d4a6: the walk derives 512 names, the long-s name is not among them, the refused"
    + " document is never read, and the run RECORDS with exit 0 - a silent fail-open."
    + "\n  LIMITATION OF THIS ROW, stated: on the fixed revision the refusal comes from F36-2's guard, so this"
    + " row cannot distinguish a fixed self-check from an unfixed one. Once 'u' is refused only 'i' and 'd'"
    + " reach the self-check and both are language-identical under new RegExp(text, flags) and"
    + " new RegExp(text, 'i'), so F36-3 has no observable row of its own; it is pinned here only through"
    + " the end-to-end consequence it shares with F36-2."
    + "\n  " + (entry || ""));
});

// ---------------------------------------------------------------------------
// F36-1 - the engine-attested case class of a character under non-unicode 'i'.
//
// MEASURED over the whole BMP with the compiled engine (my own scan, this
// round): 1144 key-colliding classes, 2392 engine-true ordered pairs under /i,
// and 75 of those pairs are missed by the old 3-slot model. Each row below is
// one of those pairs, driven through the SHIPPED CLI: the document is the name
// the compiled pattern accepts, the class member is its SOURCE spelling, and the
// derivation is the only thing that decides whether the document is read.
// ---------------------------------------------------------------------------

const MICRO = "\u00B5";        // MICRO SIGN
const CAP_MU = "\u039C";       // GREEK CAPITAL LETTER MU
const SMALL_MU = "\u03BC";     // GREEK SMALL LETTER MU
const CAP_SIGMA = "\u03A3";    // GREEK CAPITAL LETTER SIGMA
const FINAL_SIGMA = "\u03C2";  // GREEK SMALL LETTER FINAL SIGMA
const DIGRAPH_DZ = "\u01C4";   // LATIN CAPITAL LETTER DZ WITH CARON
const TITLE_DZ = "\u01C5";     // LATIN CAPITAL LETTER D WITH SMALL LETTER Z WITH CARON

const F36_CASE_SHAPES = [
  {
    tag: "F36-1-MICRO",
    finding: "F36-1 (sweep 36): /.[\\u039C]d/i accepts the micro sign U+00B5 as the other case of Mu; the walk's"
      + " 3-slot model {ch, toUpperCase, toLowerCase} for U+039C is {\\u039C, \\u039C, \\u03BC} and misses it",
    body: "^briefing-(\\d{4}-\\d{2}-\\d{2})\\.[" + CAP_MU + "]d$", flags: "i",
    doc: "briefing-" + RUN_DATE + "." + MICRO + "d",
  },
  {
    tag: "F36-1-FINAL-SIGMA",
    finding: "F36-1 (sweep 36): the same shape with Sigma - the compiled class [\\u03A3] under 'i' accepts the final"
      + " sigma U+03C2, which is neither Sigma's upper nor its lower case spelling",
    body: "^briefing-(\\d{4}-\\d{2}-\\d{2})\\.[" + CAP_SIGMA + "]d$", flags: "i",
    doc: "briefing-" + RUN_DATE + "." + FINAL_SIGMA + "d",
  },
  {
    tag: "F36-1-DIGRAPH-DZ",
    finding: "F36-1 (sweep 36): the title-case digraph families - [\\u01C4] under 'i' accepts the TITLE-CASE member"
      + " U+01C5, which the 3-slot model of U+01C4 ({\\u01C4, \\u01C4, \\u01C6}) cannot produce",
    body: "^briefing-(\\d{4}-\\d{2}-\\d{2})\\.[" + DIGRAPH_DZ + "]$", flags: "i",
    doc: "briefing-" + RUN_DATE + "." + TITLE_DZ,
  },
  {
    tag: "F36-1-MICRO-REVERSE",
    finding: "F36-1: the class is not symmetric in the old model - the SOURCE U+00B5 (micro) misses U+03BC (Greek"
      + " small mu), because toUpperCase('\\u00B5') is \\u039C and toLowerCase('\\u00B5') is itself",
    body: "^briefing-(\\d{4}-\\d{2}-\\d{2})\\.[" + MICRO + "]$", flags: "i",
    doc: "briefing-" + RUN_DATE + "." + SMALL_MU,
  },
];

for (const shape of F36_CASE_SHAPES) {
  test(shape.tag + " [HIGH, fail-open]: an engine-attested case partner of the class member must be RETURNED, so"
    + " the refused document at that name is read and the run refuses", (t) => {
    const wants = new RegExp(shape.body, shape.flags);
    assert.equal(wants.test(shape.doc), true, "fixture premise: the COMPILED pattern must accept "
      + JSON.stringify(shape.doc) + " - the row is about a name the pattern accepts and the derivation misses");
    assert.ok(refusedByVerdict(refusedBriefing(), shape.tag + "'s fixture") > 0, "fixture premise: the document is"
      + " gate-refused, so reading it must refuse the run");
    const upd = runShape(t, "dnb-f36-" + shape.tag + "-", shape, shape.doc);
    const entry = witnessReadEntry(shape, upd);
    if (entry) t.diagnostic(entry);
    assert.equal(entry, null, shape.finding
      + "\n  PROPERTY: the derivation must return every name the compiled pattern accepts, so this document is"
      + " read by the by-name arm and refuses the run at exit 2. MEASURED at 8e0d4a6 this row is RED: the"
      + " derivation misses the name, no document is read, and the run RECORDS with exit 0."
      + "\n  " + (entry || ""));
  });
}

test("F36-1-MICRO-WITH-D-FLAG [MEDIUM, interaction]: the attested case class is unchanged when the pattern also"
  + " carries 'd' (the other flag the allowlist keeps)", (t) => {
  // FINDING PINNED: F36-1 under F36-2's new allowlist. 'd' must pass the guard and
  // must not change the case attestation, which is built with 'i' only.
  const shape = { tag: "F36-1-MICRO-WITH-D-FLAG", body: "^briefing-(\\d{4}-\\d{2}-\\d{2})\\.[" + CAP_MU + "]d$",
    flags: "id", doc: "briefing-" + RUN_DATE + "." + MICRO + "d" };
  assert.equal(new RegExp(shape.body, shape.flags).test(shape.doc), true, "fixture premise: /id accepts "
    + JSON.stringify(shape.doc) + " exactly as /i does");
  const upd = runShape(t, "dnb-f36-microid-", shape, shape.doc);
  const entry = witnessReadEntry(shape, upd);
  if (entry) t.diagnostic(entry);
  assert.equal(entry, null, "F36-1-MICRO-WITH-D-FLAG: a pattern within the new flag allowlist ('id') must get the"
    + " engine-attested case class and read the micro-sign document. MEASURED at 8e0d4a6 this row is RED (the"
    + " three-slot model misses U+00B5).\n  " + (entry || ""));
});

// ---------------------------------------------------------------------------
// F36-1, the engine-selected sample: the BMP scanned with the ENGINE's own case
// primitives. The rule below selects sources that are already upper case - the
// old 3-slot list can cover such a source only when the partner IS its lowercase
// spelling - and then requires the engine's compiled class test to accept the
// partner. The rule SELECTS; it is never the assertion. Every assertion below is
// the shipped CLI on one witness.
// ---------------------------------------------------------------------------

const CLASS_ESCAPE = (ch) => ch.replace(/[\\\]^[-]/g, (m) => "\\" + m);

/** Every engine-attested partner of every upper-case BMP source, plus the code point label. */
function engineUpperSourcePartners() {
  const groups = new Map();
  for (let cp = 0; cp <= 0xFFFF; cp++) {
    if (cp >= 0xD800 && cp <= 0xDFFF) continue;
    const ch = String.fromCodePoint(cp);
    const upper = ch.toUpperCase();
    const key = upper.length === 1 ? upper : ch;
    const bucket = groups.get(key);
    if (bucket) bucket.push(ch); else groups.set(key, [ch]);
  }
  const out = [];
  for (const bucket of groups.values()) {
    if (bucket.length < 2) continue;
    for (const a of bucket) {
      if (a.toUpperCase() !== a) continue;
      for (const b of bucket) {
        if (b === a || b === a.toLowerCase()) continue;
        if (!new RegExp("^(?:[" + CLASS_ESCAPE(a) + "])$", "i").test(b)) continue;
        if (/[\u0000-\u001F\u007F]/.test(a) || /[\\\]^[-]/.test(a)) continue; // not spellable as a class member here
        out.push({ source: a, witness: b,
          label: "U+" + a.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")
            + "->U+" + b.codePointAt(0).toString(16).toUpperCase().padStart(4, "0") });
      }
    }
  }
  out.sort((x, y) => x.source.codePointAt(0) - y.source.codePointAt(0)
    || x.witness.codePointAt(0) - y.witness.codePointAt(0));
  return out;
}

test("F36-1-BMP-ENGINE-SAMPLE [HIGH, coverage]: a stride sample of the engine-selected BMP case pairs must ALL be"
  + " returned by the derivation and read by the shipped CLI", (t) => {
  const all = engineUpperSourcePartners();
  // PREMISE, so a green row cannot be vacuous: the engine finds a substantial set
  // of witnesses that the old model's own primitives cannot produce.
  assert.ok(all.length >= 12, "fixture premise: the engine must attest at least 12 upper-case-source case pairs"
    + " the 3-slot model misses (this round MEASURED 25 pairs over 23 sources). Found " + all.length);
  const sample = all.filter((_, i) => i % 2 === 0).slice(0, 12);
  const sources = new Set(sample.map((c) => c.label.split("->")[0]));
  assert.ok(sources.size >= 10, "fixture premise: the sample must span at least 10 distinct class members, so one"
    + " wrong class cannot satisfy it. Distinct sources: " + [...sources].join(", "));
  t.diagnostic("engine-selected sample (" + sample.length + " of " + all.length + " pairs): "
    + sample.map((c) => c.label).join(" "));
  const failures = [];
  for (const c of sample) {
    const shape = { tag: c.label, body: "^briefing-(\\d{4}-\\d{2}-\\d{2})\\.[" + c.source + "]$", flags: "i",
      doc: "briefing-" + RUN_DATE + "." + c.witness };
    assert.equal(new RegExp(shape.body, shape.flags).test(shape.doc), true, "fixture premise: the compiled /i"
      + " class [" + c.source + "] must accept " + JSON.stringify(c.witness) + " (" + c.label + ")");
    const upd = runShape(t, "dnb-f36-smp-" + c.label.replace(/[^0-9A-Za-z]/g, "") + "-", shape, shape.doc);
    const entry = witnessReadEntry(shape, upd);
    if (entry) failures.push(entry);
  }
  if (failures.length) t.diagnostic(failures.join("\n"));
  assert.equal(failures.length, 0, "F36-1-BMP-ENGINE-SAMPLE: the derivation must return the engine-attested case"
    + " partner of every sampled class member, so each refused document is read and each run refuses at exit 2."
    + " MEASURED at 8e0d4a6 this row is RED for EVERY sampled witness: each run exits 0 and writes the state."
    + " " + failures.length + " of " + sample.length + " witness(es) were missed:\n\n" + failures.join("\n\n"));
});

test("F36-1-SINGLETON-CONTROLS [LOW, boundary]: the engine's own singletons under non-unicode 'i' must NOT gain a"
  + " member, so a fix cannot buy completeness by over-modelling", (t) => {
  // FINDING PINNED: F36-1's negative half. These are the cases the mandate names:
  // characters whose 3-slot model and whose length-1 key BOTH reach a partner the
  // ENGINE does not accept - so they are exactly what attesting membership (rather
  // than trusting the key) must reject. MEASURED with the compiled engine below:
  // the class does not accept the document. GREEN at 8e0d4a6.
  const cases = [
    { tag: "KELVIN-SIGN", cls: "[k]", doc: "\u212A",
      why: "U+212A KELVIN SIGN: toUpperCase is 'K', but non-unicode Canonicalize leaves it alone, so /[k]/i"
        + " REJECTS it (and the key-only model - the orchestrator's first, WRONG candidate - would have added it)" },
    { tag: "DOTLESS-I", cls: "[i]", doc: "\u0131",
      why: "U+0131 LATIN SMALL LETTER DOTLESS I: toUpperCase is 'I', the engine rejects it under /i" },
    { tag: "DOTTED-I", cls: "[i]", doc: "\u0130",
      why: "U+0130 LATIN CAPITAL LETTER I WITH DOT ABOVE: /[i]/i rejects it" },
    { tag: "LONG-S", cls: "[s]", doc: LONG_S,
      why: "U+017F LATIN SMALL LETTER LONG S: only /iu accepts it as 's', and 'u' is refused again by F36-2" },
    { tag: "OHM-SIGN", cls: "[\u03A9]", doc: "\u2126",
      why: "U+2126 OHM SIGN: /[\\u03A9]/i rejects it (it is its partner only under /iu)" },
    { tag: "SHARP-S", cls: "[\u1E9E]", doc: "\u00DF",
      why: "U+00DF SHARP S: its toUpperCase is the TWO-character 'SS', so it is a singleton of U+1E9E's class" },
  ];
  const failures = [];
  for (const c of cases) {
    assert.equal(new RegExp("^(?:[" + c.cls.slice(1, -1) + "])$", "i").test(c.doc), false,
      "fixture premise: the COMPILED class must REJECT " + JSON.stringify(c.doc) + " (" + c.tag + ") under /i");
    const shape = { tag: c.tag, body: "^briefing-(\\d{4}-\\d{2}-\\d{2})\\." + c.cls + "$",
      flags: "i", doc: "briefing-" + RUN_DATE + "." + c.doc };
    assert.equal(new RegExp(shape.body, shape.flags).test(shape.doc), false, "fixture premise: the anchored"
      + " shape must reject the document too, so a recorded run is the CORRECT outcome and a refusal would be"
      + " over-modelling (" + c.tag + ")");
    const upd = runShape(t, "dnb-f36-sng-" + c.tag + "-", shape, shape.doc);
    const entry = recordedEntry(shape, upd);
    if (entry) failures.push(c.tag + ": " + entry);
  }
  if (failures.length) t.diagnostic(failures.join("\n"));
  assert.equal(failures.length, 0, "F36-1-SINGLETON-CONTROLS: the derivation must NOT return a name the compiled"
    + " pattern rejects for these characters, so the document is not read and the run records. These rows are"
    + " GREEN at 8e0d4a6 - they are PINS, not tripwires: they go red only if a later revision widens a class"
    + " AND stops filtering the result through the compiled pattern (the self-check that rebuilds the"
    + " pattern with the pattern's OWN flags - at 8e0d4a6 that self-check is update-state.mjs:1165,"
    + " 'new RegExp(text, ignoreCase ? 'i' : '')', and on THIS revision it is update-state.mjs:1361,"
    + " 'new RegExp(text, flags)' - would have to be removed or given the wrong flags), which is the exact"
    + " combination F36-3 is about."
    + " They are stated as controls here so that a completeness fix cannot be mistaken for a licence to"
    + " over-model. " + failures.length + " of " + cases.length + " control(s) failed:\n\n" + failures.join("\n\n"));
});
