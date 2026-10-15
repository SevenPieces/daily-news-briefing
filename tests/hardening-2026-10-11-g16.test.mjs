// Hardening 2026-10-11 - independent test design, G16 batch (findings-driven).
//
// Written against dce853b (branch harden/2026-10-11) and FIRST committed at
// 1cdf9ad. The file's own history is short, and the revisions it is RED on are
// measured, not assumed - running THIS file at each revision:
//
//   0f50018 (HEAD)  4 pass / 0 fail
//   1cdf9ad         3 pass / 1 fail - N1 (and only N1)
//   dce853b         3 pass / 1 fail - DOC-1 (and only DOC-1)
//
// Every claim below is stated against those measurements. Two headers that used
// to read "FAILS AT dce853b" were wrong: N1's case does NOT fail there (see its
// own note - the link is not load-bearing), and the containment ruling moved the
// case's baseline to 1cdf9ad. Each test states the property the fix must deliver;
// the notes say which revision it is RED on, and the two coverage pins are
// written to pass on both and to stay passing after the fix.
//
//   N1 [MEDIUM, fail-open, the priority] a refused document reachable only
//          through a SYMLINKED subdirectory of one of the run's own directories
//          was RECORDED, because briefingsAt() descended with
//          Dirent.isDirectory() and a symlink's own Dirent reports
//          isDirectory() === false even when it points at a directory - while
//          file-level links ARE followed (statSync-based isReadableFile). The
//          guard was link-transparent for a file and link-opaque for a
//          directory.
//          TRUE BASELINE OF THE CASE THAT SHIPS: 1cdf9ad, where this file is RED
//          on N1 and only on N1 (measured: 3 pass / 1 fail; HEAD's file gives
//          4 pass / 0 fail there). It was NOT RED at dce853b, the revision the
//          old header named: measured there the file gives 3 pass / 1 fail with
//          the failure on DOC-1, and the N1 case passes.
//
//          WHY THE OLD "FAILS AT dce853b" CLAIM WAS HOLLOW. a6c3c81 (a ratified
//          change) moved case 1's document into the REAL directory $OUT/inner and
//          linked $OUT/archive to it, so the any-depth walk reaches the document
//          through the real directory whether or not the link exists. Measured
//          at dce853b with .hardening/fix-round-9-impl/probe-link-bearing.mjs:
//          case 1 as shipped exits 2, the same layout with the link REMOVED
//          exits 2, so LINK_IS_LOAD_BEARING = false. dce853b already descended
//          real subdirectories (the real-subdirectory control is green there),
//          so nothing in the shipped case can fail there.
//
//          WHAT THIS CASE PINS NOW: the CONTAINMENT boundary introduced at
//          1cdf9ad - a directory link inside $OUT whose resolved target LEAVES
//          the run's own directories is NOT entered, so a refused document
//          reachable only through such a link does not decide the run (the
//          OUTBOUND assertion at the end of the test), while a link that stays
//          inside them IS entered (cases 1-3). At 1cdf9ad the walk did not enter
//          IN-ROOT directory links yet, so the in-root half of the case is what
//          fails there; at dce853b the outbound shape was REFUSED (measured:
//          exit 2 for the outbound-only layout, where 1cdf9ad gives exit 0),
//          which is exactly the behaviour the containment ruling replaced.
//
//          THE ORIGINAL N1 FAIL-OPEN IS RETIRED, NOT SILENTLY UNPINNED: no
//          revision on which a case can discriminate the link-opacity defect
//          (dce853b and earlier) can also assert today's behaviour, because the
//          only link shape that discriminates there is the outbound link that
//          the containment ruling now requires to be NOT entered. The property
//          is therefore retired by that ruling - the guard is still
//          link-opaque for a target outside the run's directories, only now on
//          purpose - rather than covered by this test.
//
//          Property asserted: a refused document inside a symlinked
//          subdirectory of one of the run's OWN directories - at one level and
//          through a chained link - is REFUSED; the same document in a REAL
//          subdirectory is refused (control, already true at dce853b); an
//          in-root symlinked subdirectory holding only CLEAN content does not
//          refuse a clean run; an outbound link is not entered. The walk must
//          also stay FINITE under a directory link pointing back to an ancestor:
//          the run terminates with a guard verdict instead of hanging or
//          recursing without bound. (This half passes at dce853b for the trivial
//          reason that the walk enters no directory link at all - it can only
//          bite a link-following walk, which is why it is written here.)
//   DOC-1 [LOW, documentation contradiction] reference/output-contract.md says
//          "Every other hidden Markdown file is a run artifact and never the
//          run's briefing", while the code does read hidden briefing-shaped
//          Markdown. Property: the document and the code agree - either that
//          sentence is corrected, or the code stops reading the hidden document.
//          FAILS AT dce853b (measured: the only failure in this file there);
//          PASSES at 1cdf9ad, where the contract sentence was corrected.
//   COV-1 [LOW, coverage] no shipped test pins the hidden-rename arm. Property:
//          a refused document renamed to a hidden name is read and refused.
//          PASSES AT dce853b and at 1cdf9ad (a pin; the arm is already correct,
//          only unpinned).
//   D3  [LOW, informational] the own-date probe keys on --date verbatim, so an
//          unvalidated --date form narrows clause 1 to nothing (still
//          fail-closed via the fallback). Property (observable only): no
//          unvalidated --date form leaves a refused run-own document recorded;
//          the invocation still answers with a refusal. PASSES AT both
//          revisions.
//
// Every assertion executes the real CLI and reads the artefact it may have
// produced (exit code, the state file bytes). Every invocation is bounded by a
// spawnSync timeout, so a hang (the loop case on a naive link-following fix) is
// reported as a failed assertion with evidence instead of stalling the suite.
// Scratch directories come from tests/helpers.mjs tempDir() (os.tmpdir()).

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, symlinkSync, utimesSync } from "node:fs";
import { dirname, join } from "node:path";
import { SKILL_ROOT, runScript, readText, tempDir, writeJson, writeText } from "./helpers.mjs";
import { state } from "./fixtures.mjs";
import { gateVerdict } from "../scripts/lib/sections.mjs";

const RUN_DATE = "2026-10-12";
const FLOOR = "2026-10-11"; // the state's lastBriefingDate in every layout below
const DELIVERED = "2026-09-29"; // fixtures.mjs state() default lastBriefingDate
const BASE = readFileSync(join(SKILL_ROOT, "examples", "sample-briefing.md"), "utf8");
const CONTRACT = join(SKILL_ROOT, "reference", "output-contract.md");

const MKFIFO = (() => {
  try {
    execFileSync("mkfifo", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

// ---------------------------------------------------------------------------
// Fixtures and helpers (same shape as tests/hardening-2026-10-11-g15.test.mjs)
// ---------------------------------------------------------------------------

/**
 * A briefing BOTH gates refuse, on a rule the whole gate verdict carries: the
 * outlet is cited with m.gmw.cn while its Sources line points at
 * totally.example. The same mutation the f14, g15 and site batches use.
 */
function refusedBriefing() {
  let text = BASE.split("EXAMPLE TECH").join("光明网");
  text = text.split("https://example.com/f").join("https://m.gmw.cn/story-1");
  const from = "- 光明网 - https://m.gmw.cn/story-1";
  const to = "- 光明网 - https://totally.example/other";
  assert.ok(text.includes(from), "fixture premise: the 光明网 Sources line must carry the cited host");
  return text.split(from).join(to);
}

/** Premise: gateVerdict() refuses a document, which is what makes recording it a defect. */
function refusedByVerdict(md, what) {
  const causes = gateVerdict(md);
  assert.ok(causes.length > 0, "fixture premise: " + what + " must be refused by gateVerdict(), so a recorded run"
    + " below is a fail-open. gateVerdict returned no cause.");
  return causes.length;
}

/** A fresh directory OUTSIDE every run root, for a symlinked subdirectory to point at. */
const externalDir = (t, prefix) => tempDir(t, prefix);

/**
 * A run laid out the way the skill documents it. extras maps a path relative to
 * the run root to its text, to {fifo: true}, or to {symlinkTo: TARGET} (a
 * directory symbolic link - the N1 shape).
 */
const PAST = (iso) => new Date(iso);

function makeRun(t, prefix, { extras = {}, lastBriefingDate = DELIVERED, runStartMtime = null } = {}) {
  const root = tempDir(t, prefix);
  const out = join(root, "out");
  const stage = join(root, "stage");
  mkdirSync(out, { recursive: true });
  mkdirSync(stage, { recursive: true });
  const runStart = writeText(join(stage, ".run-start"), "");
  if (runStartMtime) utimesSync(runStart, runStartMtime, runStartMtime);
  const itemsPath = writeJson(join(out, ".items.json"), []);
  const statePath = writeJson(join(out, "briefing-state.json"), state({ lastBriefingDate }));
  for (const [rel, spec] of Object.entries(extras)) {
    const p = join(root, rel);
    mkdirSync(dirname(p), { recursive: true });
    if (spec && spec.fifo) execFileSync("mkfifo", [p]);
    else if (spec && spec.symlinkTo) symlinkSync(spec.symlinkTo, p, "dir");
    else writeText(p, spec);
  }
  const before = readFileSync(statePath);
  return {
    root, out, stage, runStart, itemsPath, statePath, beforeBytes: before.length,
    recorded: () => !before.equals(readFileSync(statePath)),
  };
}

/** One update-state.mjs update; --date omitted when date is null. Bounded. */
function runUpdate(run, { date = RUN_DATE, timeout = 30_000 } = {}) {
  const args = ["update", "--state", run.statePath, "--items", run.itemsPath, "--out", run.statePath,
    "--run-start", run.runStart];
  if (date !== null) args.push("--date", date);
  let r = null;
  let error = null;
  try {
    r = runScript("update-state.mjs", args, { timeout });
  } catch (err) {
    error = err;
  }
  return {
    status: r ? r.status : null, stderr: r ? r.stderr : "", stdout: r ? r.stdout : "",
    error, hung: error !== null,
    recorded: run.recorded(), bytesBefore: run.beforeBytes, bytesAfter: readFileSync(run.statePath).length,
  };
}

function updateDump(r) {
  const head = r.hung
    ? "update-state HUNG: killed at the test's own timeout (error " + (r.error && r.error.code) + ")"
    : "update-state exit " + r.status;
  return head + " | state bytes " + r.bytesBefore + " -> " + r.bytesAfter + " | recorded: " + r.recorded
    + "\n  stderr: " + (r.stderr.trim().split("\n").slice(0, 3).join("\n  ") || "(empty)");
}

/** Fixture premise: the invocation reached the record guard's own decision. */
function assertVerdictCase(upd, what) {
  assert.ok(upd.status === 0 || upd.status === 2, "fixture premise: " + what + " must be decided by the record guard"
    + " (exit 0 or 2), not stopped earlier. Observed: " + updateDump(upd));
}

function failEntry(what, where, upd) {
  return what + "\n  document: " + where + "\n  " + updateDump(upd).split("\n").join("\n  ");
}

// ===========================================================================
// N1 [MEDIUM, fail-open] - a refused document behind a SYMLINKED subdirectory
// of a run own directory is RECORDED (the walk never enters a directory link),
// while file-level links are followed everywhere else.
// ===========================================================================

test("N1 [MEDIUM]: a refused document behind an IN-ROOT SYMLINKED subdirectory must be refused; an outbound link is not entered; the walk stays finite", (t) => {
  const refused = refusedBriefing();
  const causes = refusedByVerdict(refused, "the refused fixture");

  // --- Control 1: the same document in a REAL subdirectory is refused. This is
  // already true at dce853b (A6); it is the target answer the linked cases owe.
  const real = makeRun(t, "g16-n1-real-", {
    lastBriefingDate: FLOOR,
    extras: { [join("out", "archive", "notes.md")]: refused },
  });
  const realUpd = runUpdate(real);
  assertVerdictCase(realUpd, "[real subdirectory control] the run");
  assert.equal(realUpd.status, 2, "control: a refused briefing inside a REAL subdirectory of the run's own output"
    + " directory is read and refused. Observed: " + updateDump(realUpd));
  assert.ok(!realUpd.recorded, "control: nothing may be written for it. " + updateDump(realUpd));

  // --- Control 2: a SYMLINKED subdirectory holding only CLEAN content must not
  // refuse a clean run. A fix that follows directory links must not turn every
  // link into a refusal.
  const cleanTarget = externalDir(t, "g16-n1-clean-ext-");
  writeText(join(cleanTarget, "notes.md"), BASE);
  const clean = makeRun(t, "g16-n1-clean-", {
    lastBriefingDate: FLOOR,
    extras: { [join("out", "archive")]: { symlinkTo: cleanTarget } },
  });
  const cleanUpd = runUpdate(clean);
  assertVerdictCase(cleanUpd, "[clean symlinked subdirectory] the run");
  assert.equal(cleanUpd.status, 0, "control: a symlinked subdirectory holding only a clean briefing must not refuse"
    + " the run. Observed: " + updateDump(cleanUpd));
  assert.ok(cleanUpd.recorded, "control: the clean run records. " + updateDump(cleanUpd));

  const failures = [];

  // --- Case 1: one level, a refused document reachable through a symlinked
  // subdirectory of $OUT, whose TARGET IS INSIDE $OUT (the in-root half of the
  // final ruling). The previous revision of this case pointed the link at an
  // EXTERNAL directory and required a refusal; that expectation is REVERSED, and
  // the outbound shape it used is pinned at the end of this test.
  //
  // The document sits in the REAL directory $OUT/inner, so this case does NOT
  // discriminate link following: measured at dce853b, removing the link entirely
  // leaves the verdict unchanged (LINK_IS_LOAD_BEARING = false), because the
  // any-depth walk descends real subdirectories by itself and reaches
  // $OUT/inner/notes.md either way. What fails at 1cdf9ad (this case's true
  // baseline) is the IN-ROOT LINK half - that revision's walk does not enter a
  // directory link at all - and it is the containment boundary the file now
  // pins. See the file header for the retirement of the original N1 fail-open.
  const one = makeRun(t, "g16-n1-one-", { lastBriefingDate: FLOOR });
  mkdirSync(join(one.out, "inner"), { recursive: true });
  writeText(join(one.out, "inner", "notes.md"), refused);
  symlinkSync(join(one.out, "inner"), join(one.out, "archive"), "dir");
  const oneUpd = runUpdate(one);
  assertVerdictCase(oneUpd, "[one in-root symlinked level] the run");
  if (oneUpd.status !== 2 || oneUpd.recorded) {
    failures.push(failEntry("[one in-root symlinked level] a refused document reachable only through a symlinked"
      + " subdirectory of $OUT whose target IS one of the run's own directories was "
      + (oneUpd.recorded ? "RECORDED" : "not refused")
      + " although the identical document in a REAL subdirectory is refused by the control above"
      + " (gateVerdict: " + causes + " causes)", join(one.out, "archive", "notes.md"), oneUpd));
  }

  // --- Case 2: one level, the run's OWN contract name behind an IN-ROOT link,
  // so the clause-1 own-name probe must reach through the link as well.
  const ownName = makeRun(t, "g16-n1-ownname-", { lastBriefingDate: FLOOR });
  mkdirSync(join(ownName.out, "inner"), { recursive: true });
  writeText(join(ownName.out, "inner", "briefing-" + RUN_DATE + ".md"), refused);
  symlinkSync(join(ownName.out, "inner"), join(ownName.out, "archive"), "dir");
  const ownNameUpd = runUpdate(ownName);
  assertVerdictCase(ownNameUpd, "[own contract name behind an in-root symlinked subdirectory] the run");
  if (ownNameUpd.status !== 2 || ownNameUpd.recorded) {
    failures.push(failEntry("[own contract name behind an in-root symlinked subdirectory] the run's own refused"
      + " document (" + RUN_DATE + ") was " + (ownNameUpd.recorded ? "RECORDED" : "not refused"),
      join(ownName.out, "archive", "briefing-" + RUN_DATE + ".md"), ownNameUpd));
  }

  // --- Case 3: CHAINED IN-ROOT links - $OUT/archive -> $OUT/mid (a link),
  // $OUT/mid/inner -> $OUT/target, which holds the refused document. Every hop
  // stays inside $OUT, so every hop is entered.
  const chain = makeRun(t, "g16-n1-chain-", { lastBriefingDate: FLOOR });
  mkdirSync(join(chain.out, "mid"), { recursive: true });
  mkdirSync(join(chain.out, "target"), { recursive: true });
  writeText(join(chain.out, "target", "notes.md"), refused);
  symlinkSync(join(chain.out, "target"), join(chain.out, "mid", "inner"), "dir");
  symlinkSync(join(chain.out, "mid"), join(chain.out, "archive"), "dir");
  const chainUpd = runUpdate(chain);
  assertVerdictCase(chainUpd, "[chained in-root symlinked levels] the run");
  if (chainUpd.status !== 2 || chainUpd.recorded) {
    failures.push(failEntry("[chained in-root symlinked levels] a refused document two in-root directory links"
      + " deep was " + (chainUpd.recorded ? "RECORDED" : "not refused"),
      join(chain.out, "archive", "inner", "notes.md"), chainUpd));
  }

  assert.equal(failures.length, 0, "briefingsAt() descends with entry.isDirectory(), and a symbolic link's own"
    + " Dirent reports isDirectory() === false even when it points at a directory, so an IN-ROOT linked directory is"
    + " never entered - while file-level links ARE followed by the statSync-based isReadableFile. A refused document"
    + " the run moved under a directory link inside one of its own directories is therefore RECORDED and the run is"
    + " published (gateVerdict: " + causes + " causes); the contract reads \"at any depth\" and its N1 promise is"
    + " that a moved document is not escaped by how it is reached. " + failures.length + " in-root linked case(s)"
    + " recorded a refused document:\n\n" + failures.join("\n\n"));

  // --- FINITENESS: a directory link pointing back at an ancestor. A fix that
  // follows directory links without a visited-realpath set recurses forever
  // (stack overflow or a hang); the walk must terminate with a guard verdict.
  const loop = makeRun(t, "g16-n1-loop-", { lastBriefingDate: FLOOR });
  symlinkSync(loop.out, join(loop.out, "self"), "dir");
  const loopUpd = runUpdate(loop, { timeout: 15_000 });
  assert.ok(!loopUpd.hung, "the walk must stay FINITE: $OUT/self is a directory link back to $OUT, and the run must"
    + " reach a verdict instead of recursing without bound. " + updateDump(loopUpd));
  assert.ok(loopUpd.status === 0 || loopUpd.status === 2, "the looped run must still answer with a guard verdict (exit"
    + " 0 or 2), not crash with a stack overflow. " + updateDump(loopUpd));
  assert.ok(!/Maximum call stack|RangeError/i.test(loopUpd.stderr), "the walk must not overflow the stack on a"
    + " directory link cycle. " + updateDump(loopUpd));
  assert.ok(loopUpd.recorded, "a run whose own directories carry no briefing-shaped document (only the loop link)"
    + " records, exactly as the shipped no-document route does. " + updateDump(loopUpd));

  // --- OUTBOUND: the reversed expectation, pinned explicitly, and the one shape
  // that discriminates at dce853b. A link inside $OUT whose target LEAVES the
  // run's own directories is not entered, so a refused document reachable only
  // through it does NOT decide the run: the run RECORDS. This is what case 1
  // above used to require to be REFUSED; the final ruling (and the F12-1
  // Critical shape behind it) reverses that, and the two halves are now pinned
  // apart. Measured: this layout gives exit 2 at dce853b and exit 0 at 1cdf9ad
  // and after - which is why a case that discriminates at dce853b cannot also
  // assert today's behaviour, and why the original N1 fail-open is retired
  // rather than pinned.
  const outTarget = externalDir(t, "g16-n1-outbound-ext-");
  writeText(join(outTarget, "notes.md"), refused);
  const outbound = makeRun(t, "g16-n1-outbound-", {
    lastBriefingDate: FLOOR,
    extras: { [join("out", "foreign")]: { symlinkTo: outTarget } },
  });
  const outboundUpd = runUpdate(outbound);
  assertVerdictCase(outboundUpd, "[outbound link] the run");
  assert.equal(outboundUpd.status, 0, "a directory link inside $OUT whose resolved target is NOT one of the run's own"
    + " directories must not be entered: the run's verdict is about the run, and following the link makes it inherit"
    + " the verdict of a tree it does not own (reference/output-contract.md, \"The run's output directory's parent, and"
    + " every sibling of that parent, can never supply the run's own document\"). The refused document is genuinely"
    + " refused by gateVerdict (" + causes + " causes), so exit 2 here is the foreign verdict leaking in."
    + " Observed: " + updateDump(outboundUpd) + "\n  outbound document: " + join(outTarget, "notes.md"));
  assert.ok(outboundUpd.recorded, "the clean run must record. " + updateDump(outboundUpd));
});

// ===========================================================================
// DOC-1 [LOW] - the output contract and the guard must agree about hidden
// Markdown.
// ===========================================================================

test("DOC-1 [LOW]: the contract's sentence about hidden Markdown and the guard's behaviour must agree", (t) => {
  const refused = refusedBriefing();
  refusedByVerdict(refused, "the refused fixture");

  // The code, observed: a refused briefing renamed to a hidden name. It is read
  // (exit 2, nothing written) at dce853b - this is the behaviour the contract's
  // sentence denies.
  const hidden = makeRun(t, "g16-doc1-hidden-", {
    lastBriefingDate: FLOOR,
    extras: { [join("out", ".notes.md")]: refused },
  });
  const hiddenUpd = runUpdate(hidden);
  assertVerdictCase(hiddenUpd, "[refused hidden .notes.md] the run");
  const codeReadsHidden = hiddenUpd.status === 2 && !hiddenUpd.recorded;

  // The document, normalised so a line wrap cannot hide the sentence.
  const contract = readText(CONTRACT).replace(/\s+/g, " ");
  const claim = contract.includes("Every other hidden Markdown file is a run artifact and never the run's briefing");

  assert.ok(!(claim && codeReadsHidden), "reference/output-contract.md (line ~542) says \"Every other hidden Markdown"
    + " file is a run artifact and never the run's briefing\", while the guard DOES read a hidden briefing-shaped"
    + " document: a refused briefing renamed .notes.md in $OUT is read and the run exits " + hiddenUpd.status
    + " (recorded: " + hiddenUpd.recorded + "). Pin one side or the other - correct the sentence, or stop the code"
    + " reading hidden Markdown - so the contract and the code agree.\n  contract: " + CONTRACT
    + "\n  document: " + join(hidden.out, ".notes.md") + "\n  " + updateDump(hiddenUpd).split("\n").join("\n  "));
});

// ===========================================================================
// COV-1 [LOW, coverage] - the hidden-rename arm has no shipped test.
// ===========================================================================

test("COV-1 [LOW]: a refused document renamed to a hidden name must be read and refused", (t) => {
  const refused = refusedBriefing();
  const causes = refusedByVerdict(refused, "the refused fixture");

  const cases = [
    { name: "renamed .notes.md at the top level of the run's own output directory", rel: join("out", ".notes.md") },
    { name: "renamed .hidden.md inside a real subdirectory of the run's own output directory", rel: join("out", "archive", ".hidden.md") },
    { name: "renamed to the hidden own-date name .briefing-<run date>.md", rel: join("out", ".briefing-" + RUN_DATE + ".md") },
    { name: "renamed .md.md (a hidden-shaped name with no date at all)", rel: join("out", ".md.md") },
  ];
  const failures = [];
  for (const c of cases) {
    const run = makeRun(t, "g16-cov1-", { lastBriefingDate: FLOOR, extras: { [c.rel]: refused } });
    const upd = runUpdate(run);
    assertVerdictCase(upd, "[" + c.name + "] the run");
    if (upd.status !== 2 || upd.recorded) {
      failures.push(failEntry("[" + c.name + "] the run was " + (upd.recorded ? "RECORDED" : "not refused")
        + " although a refused briefing-shaped Markdown document is inside the run's own output directory under a"
        + " hidden name", join(run.root, c.rel), upd));
    }
  }
  assert.equal(failures.length, 0, "the hidden-rename arm has no shipped test: a refused briefing renamed to a hidden"
    + " name is the same document, and skipping hidden names would let a whole refusal be escaped by a rename (F13-3;"
    + " reference/output-contract.md's contract sentence notwithstanding). The only hidden name the guard may skip is"
    + " the contract's own $OUT/.run-report.md. " + failures.length + " of " + cases.length + " hidden-name case(s)"
    + " recorded a refused run (gateVerdict: " + causes + " causes):\n\n" + failures.join("\n\n"));
});

// ===========================================================================
// D3 [LOW, informational] - an unvalidated --date form must not leave a refused
// run-own document recorded. Observable only: no internals are asserted.
// ===========================================================================

test("D3 [LOW]: an unvalidated --date form must not leave a refused run-own document recorded", (t) => {
  const refused = refusedBriefing();
  refusedByVerdict(refused, "the refused fixture");

  // Control: with the valid --date the own-name probe reads the refused
  // document and refuses.
  const valid = makeRun(t, "g16-d3-valid-", {
    lastBriefingDate: FLOOR,
    extras: { [join("out", "briefing-" + RUN_DATE + ".md")]: refused },
  });
  const validUpd = runUpdate(valid, { date: RUN_DATE });
  assert.equal(validUpd.status, 2, "control: with --date " + RUN_DATE + " the run's own refused document is read and"
    + " refused. Observed: " + updateDump(validUpd));
  assert.ok(!validUpd.recorded, "control: nothing may be written. " + updateDump(validUpd));

  // The cases: unvalidated --date forms against the SAME layout. Whatever arm
  // answers, the observable must be a refusal and never a recorded refused run.
  const badForms = ["2026-1-2", "20261012", "2026-10-12T00:00", "not-a-date", "2026-13-45", "2026-02-31"];
  const failures = [];
  for (const date of badForms) {
    const run = makeRun(t, "g16-d3-bad-", {
      lastBriefingDate: FLOOR,
      extras: { [join("out", "briefing-" + RUN_DATE + ".md")]: refused },
    });
    const upd = runUpdate(run, { date });
    if (upd.recorded || upd.status !== 2) {
      failures.push(failEntry("[--date " + JSON.stringify(date) + "] the run was " + (upd.recorded ? "RECORDED" : "not"
        + " refused (exit " + upd.status + ")") + " while it carries a refused document for " + RUN_DATE,
        join(run.root, "out", "briefing-" + RUN_DATE + ".md"), upd));
    }
  }
  assert.equal(failures.length, 0, "an unvalidated --date form must not narrow the guard into recording a refused"
    + " run-own document: the observable is a refusal (exit 2) and an unchanged state, whichever arm produces it."
    + " " + failures.length + " of " + badForms.length + " unvalidated --date form(s) recorded a refused run:\n\n"
    + failures.join("\n\n"));
});
