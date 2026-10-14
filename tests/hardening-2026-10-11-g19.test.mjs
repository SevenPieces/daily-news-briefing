// Hardening 2026-10-11 - independent test design, G19 batch (findings-driven, the
// FINAL round). Revision under test: 1cdf9ad (branch harden/2026-10-11). The
// suite is 499 pass / 0 fail at that revision.
//
// THE RULING this file pins (the implementer follows the mandate document, not
// this comment). A directory symbolic link is followed ONLY while its resolved
// target stays INSIDE one of the run's own directories. A link that leaves them
// is NOT entered. This deliberately REVERSES the previously ratified N1
// acceptance test in tests/hardening-2026-10-11-g16.test.mjs, which required a
// link to an EXTERNAL directory to be refused; that case is revised in this
// batch (see the header of that file and the report). The reason is measured,
// not stylistic: outbound following makes the guard inherit the verdict of
// DELIVERED HISTORY, which the contract forbids in two places
// (reference/output-contract.md, "The run's output directory's parent, and every
// sibling of that parent, can never supply the run's own document" and "A
// directory's other documents are never ruled on").
//
// Each test executes the real CLI through tests/helpers.mjs runScript or
// spawnSync with a BOUNDED timeout, and reads the artefact it may have produced
// (exit code, the state-file bytes). Every test asserts the FIXTURE PREMISE with
// gateVerdict() - the refused fixture must be genuinely refused by the same
// verdict the guard applies, and the clean fixture genuinely accepted - so a
// broken fixture fails loudly instead of reporting a pass.
//
// Cases, all written to FAIL at 1cdf9ad unless marked PASSES:
//   D-1a [the link is not entered, behaviourally] an external tree linked inside
//          $OUT and carrying a refused briefing must not be read: RECORD.
//   D-1b [the link is not entered, bounded] a link to / (a real large acyclic
//          tree) must not be entered: a verdict inside a generous bound.
//          Both halves FAIL at 1cdf9ad (measured: 8.5-8.7 s for the / walk).
//   D-2 [priority] a link inside $OUT to a parent-class directory holding the
//          DELIVERED REFUSED history (the real 31-briefing corpus) must not
//          refuse a clean run.
//   D-3 [the own-name probe must not reach through an outbound link] $OUT holds
//          its own CLEAN briefing-<run date>.md AND a link to a directory holding
//          a REFUSED briefing-<run date>.md -> RECORD.
//   D-4 [the IN-ROOT half of the ruling - PASSES at 1cdf9ad and must keep
//          passing] an in-root link holding a refused document IS entered and
//          refuses, at one level and chained, and an in-root link holding only
//          CLEAN content records. A symlinked $OUT is in-root.
//   D-5 [N3, Medium, fail-open] the F11-3 "moved one directory over" arm's
//          subdirectories() uses entry.isDirectory(), so a refused document in a
//          SYMLINKED sibling of $OUT is never read and the run RECORDS.
//   D-6 [Low, fail-open] a REFUSED file in $OUT made unreadable (chmod 000) is
//          skipped and the run RECORDS.
//   N4 [High, availability] a FIFO at the run document path wedges the
//          documented Step-6 chain forever (measured: timeout, exit 124, no
//          output). Every documented invocation must return a verdict.
//   C-2D/C-3D [the containment traps the parent found attacking its own
//          prototype] the 2-hop and 3-hop outbound escapes and the
//          PREFIX-BOUNDARY escape must all RECORD.
//
// What would make a case pass wrongly, and why it cannot: the only way to green
// an "expect RECORD" case without implementing containment is for the walk to
// read no refused document at all - but the refused fixture is asserted to be
// refused by gateVerdict() first, and each case places it where the walk reads
// it at 1cdf9ad (measured, per case, in the report). The only way to green an
// "expect REFUSE" case wrongly is for the run to be stopped before the guard
// (status 3, a future --run-start mark, or a usage error); assertVerdictCase()
// rejects every status but 0 and 2, so those fail loudly.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { join, relative, sep } from "node:path";
import { SKILL_ROOT, runScript, tempDir, trackTempDir, writeJson, writeText } from "./helpers.mjs";
import { state } from "./fixtures.mjs";
import { gateVerdict } from "../scripts/lib/sections.mjs";

const RUN_DATE = "2026-10-12";
const FLOOR = "2026-10-11"; // the state's lastBriefingDate in most layouts below
const DELIVERED = "2026-09-29"; // fixtures.mjs state() default lastBriefingDate
const BASE = readFileSync(join(SKILL_ROOT, "examples", "sample-briefing.md"), "utf8");
const PRODUCTION_BRIEFINGS = join(SKILL_ROOT, "briefings");
// A workspace-relative scratch root, NOT /tmp: the F11-3 "moved one directory
// over" arm is skipped under TEMP_ROOT, so the D-5 layout must live outside it.
const SCRATCH_ROOT = join(SKILL_ROOT, ".hardening", "g19-scratch", "tests");
const MKFIFO = (() => {
  try {
    execFileSync("mkfifo", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

// ---------------------------------------------------------------------------
// Fixtures and helpers (same shape as tests/hardening-2026-10-11-g15/g16)
// ---------------------------------------------------------------------------

/**
 * A briefing BOTH gates refuse, on a rule the whole gate verdict carries: the
 * outlet is cited with m.gmw.cn while its Sources line points at
 * totally.example. The same mutation the f14, g15 and g16 batches use.
 */
function refusedBriefing() {
  let text = BASE.split("EXAMPLE TECH").join("光明网");
  text = text.split("https://example.com/f").join("https://m.gmw.cn/story-1");
  const from = "- 光明网 - https://m.gmw.cn/story-1";
  const to = "- 光明网 - https://totally.example/other";
  assert.ok(text.includes(from), "fixture premise: the 光明网 Sources line must carry the cited host");
  return text.split(from).join(to);
}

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

/**
 * ROUND 30 (V29-3b): register with the suite's scratch registry so a directory INSIDE
 * the repository is removed at process exit too. One full suite run left new entries
 * under .hardening/ here (MEASURED); 'no leftovers' covers the repository, not only
 * /tmp.
 *
 * ROUND 31 (SW42-5): THE `typeof trackTempDir === 'function'` GUARD IS DELETED,
 * NOT REPAIRED - it could never run. `trackTempDir` is a NAMED ESM IMPORT of this
 * file, and a named import a module does not export is a LINK-TIME SyntaxError,
 * so the guard's false branch was unreachable; and the archived legs copy
 * `tests/helpers.mjs` FROM HEAD (pin-load.sh:32), so the export is always there
 * anyway. Sweep 42 measured both halves. The call is unconditional: if the helper
 * ever stops exporting it, the leg fails loudly at link time rather than silently
 * skipping registration.
 */
function scratchDir(prefix) {
  const dir = join(SCRATCH_ROOT, prefix + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8));
  mkdirSync(dir, { recursive: true });
  trackTempDir(dir);
  return dir;
}

/**
 * A run laid out the way the skill documents it: OUT holds the run's items,
 * state and document; STAGE holds the run-start mark. extras maps a path
 * relative to the run root to its text, to {fifo: true}, to {dir: true}, or to
 * {symlinkTo: TARGET} (a directory symbolic link).
 */
const PAST = (iso) => new Date(iso);

function makeRun(prefix, { root = null, extras = {}, lastBriefingDate = DELIVERED, runStartMtime = null } = {}) {
  const base = root ?? scratchDir(prefix);
  const out = join(base, "out");
  const stage = join(base, "stage");
  mkdirSync(out, { recursive: true });
  mkdirSync(stage, { recursive: true });
  const runStart = writeText(join(stage, ".run-start"), "");
  if (runStartMtime) utimesSync(runStart, runStartMtime, runStartMtime);
  const itemsPath = writeJson(join(out, ".items.json"), []);
  const statePath = writeJson(join(out, "briefing-state.json"), state({ lastBriefingDate }));
  for (const [rel, spec] of Object.entries(extras)) {
    const p = join(base, rel);
    mkdirSync(join(p, ".."), { recursive: true });
    if (spec && spec.fifo) execFileSync("mkfifo", [p]);
    else if (spec && spec.dir) mkdirSync(p, { recursive: true });
    else if (spec && spec.symlinkTo) symlinkSync(spec.symlinkTo, p, "dir");
    else writeText(p, spec);
  }
  const before = readFileSync(statePath);
  return {
    root: base, out, stage, runStart, itemsPath, statePath, before,
    recorded: () => !before.equals(readFileSync(statePath)),
    stateJson: () => JSON.parse(readFileSync(statePath, "utf8")),
  };
}

/** One bounded spawnSync of any shipped script. */
function spawnCli(script, args, opts = {}) {
  const timeout = opts.timeout ?? 30_000;
  const started = Date.now();
  const r = spawnSync(process.execPath, [join(SKILL_ROOT, "scripts", script), ...args], {
    encoding: "utf8", cwd: SKILL_ROOT, timeout,
  });
  return {
    script, status: r.status, signal: r.signal, stdout: r.stdout ?? "", stderr: r.stderr ?? "",
    ms: Date.now() - started, error: r.error ?? null,
    hung: Boolean(r.error && (r.error.code === "ETIMEDOUT" || r.signal === "SIGTERM" || r.signal === "SIGKILL")),
    timedOut: Boolean(r.error && r.error.code === "ETIMEDOUT"),
  };
}

/** One update-state.mjs update; --date omitted when date is null. Bounded. */
function runUpdate(run, { date = RUN_DATE, timeout = 30_000, extra = [] } = {}) {
  const args = ["update", "--state", run.statePath, "--items", run.itemsPath, "--out", run.statePath,
    "--run-start", run.runStart, ...extra];
  if (date !== null) args.push("--date", date);
  const r = spawnCli("update-state.mjs", args, { timeout });
  return {
    ...r,
    recorded: run.recorded(), bytesBefore: run.before.length, bytesAfter: readFileSync(run.statePath).length,
  };
}

function updateDump(r) {
  const head = r.hung
    ? r.script + " HUNG: killed at the test's own timeout (" + r.ms + "ms, error " + (r.error && r.error.code) + ")"
    : r.script + " exit " + r.status + " in " + r.ms + "ms";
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

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

/** Every text file under dir -> {relative path: sha256}, for an untouched-artefact pin. */
function treeDigest(dir) {
  const out = {};
  (function walk(p) {
    for (const e of readdirSync(p, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = join(p, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile()) out[relative(dir, full).split(sep).join("/")] = sha256(readFileSync(full));
    }
  })(dir);
  return out;
}

// ===========================================================================
// D-1a [the outbound link is NOT entered - behaviourally] An external tree
// linked inside $OUT, carrying a refused briefing, must not be read.
// ===========================================================================

test("D-1a: an external tree linked inside $OUT that carries a refused briefing must not be read (RECORD)", () => {
  const refused = refusedBriefing();
  const causes = refusedByVerdict(refused, "the refused fixture");

  // The external tree, OUTSIDE every run root: it holds a refused document at
  // its top level, so a walk that enters the link reads it and refuses - that
  // verdict difference is the discriminator (D-1a does not rest on a stopwatch).
  // The extra entries keep an implementation that does enter the link from
  // passing on directory ordering alone.
  const ext = scratchDir("g19-d1-ext");
  writeText(join(ext, "notes.md"), refused);
  for (let i = 0; i < 400; i++) writeText(join(ext, "n" + String(i).padStart(4, "0") + ".md"), "note " + i + "\n");

  const run = makeRun("g19-d1a", {
    lastBriefingDate: FLOOR,
    extras: { [join("out", "ext")]: { symlinkTo: ext } },
  });
  const upd = runUpdate(run, { timeout: 20_000 });
  assertVerdictCase(upd, "[a link inside $OUT to an external refused tree] the run");
  assert.equal(upd.status, 0, "the run's output directory holds no refused briefing of its own; the only refused"
    + " document sits outside the run's own directories, behind a directory link inside $OUT. Under the containment"
    + " ruling that link is not entered, so the run RECORDS - it must not inherit the verdict of a tree that is not"
    + " one of its own directories (reference/output-contract.md, \"The run's output directory's parent, and every"
    + " sibling of that parent, can never supply the run's own document\"). The refused document is genuinely"
    + " refused by gateVerdict (" + causes + " causes), so an exit 2 below is a fail-closed-over-a-foreign-tree"
    + " defect, not a false premise. Observed: " + updateDump(upd)
    + "\n  document: " + join(ext, "notes.md"));
  assert.ok(upd.recorded, "the clean run must record. " + updateDump(upd));
});

// ===========================================================================
// D-1b [the outbound link is NOT entered - bounded] A link to / (a real, large,
// acyclic tree) must not be entered: a verdict inside a generous bound.
// ===========================================================================

// NOTE ON THE BOUND: this is the SECONDARY half of D-1. Its discriminator at
// 1cdf9ad is a stopwatch, and a stopwatch is machine-dependent, so the bound is
// deliberately generous and D-1a's verdict difference is what pins the property.
// At 1cdf9ad this walk measured 8486 / 8634 / 8635 ms across three runs on this
// host; a link to "/" itself did not finish inside the 20 s spawnSync timeout
// (it crosses the system pseudo-filesystems), which is why the large acyclic
// tree used here is /usr, a real ~104k-entry tree outside /tmp.
test("D-1b: a link inside $OUT to a large outbound tree must not be entered (bounded verdict)",
  { skip: !(() => { try { return statSync("/usr").isDirectory(); } catch { return false; } })() }, () => {
  const run = makeRun("g19-d1b", {
    lastBriefingDate: FLOOR,
    extras: { [join("out", "usr")]: { symlinkTo: "/usr" } },
  });
  const BOUND_MS = 6_000; // measured 8486, 8634, 8635 ms for the same walk at 1cdf9ad
  const upd = runUpdate(run, { timeout: 20_000 });
  assert.ok(!upd.hung, "the guard must return a verdict without entering /usr: a link to a system tree is not one"
    + " of the run's own directories, and a walk that enters it takes its cost from the size of the host rather than"
    + " from this run. " + updateDump(upd));
  assert.ok(upd.status === 0 || upd.status === 2, "the run must still answer with a guard verdict (exit 0 or 2) when"
    + " $OUT carries a link to /usr, not crash. " + updateDump(upd));
  assert.ok(upd.ms < BOUND_MS, "the guard must not WALK an outbound tree: a link inside $OUT to /usr is not entered"
    + " under the containment ruling, so the verdict cannot depend on the size of the filesystem. The same"
    + " invocation took " + upd.ms + "ms here, the /usr walk took 8486/8634/8635ms across three measured runs at"
    + " 1cdf9ad, and the bound is " + BOUND_MS + "ms. Entering it is what the contractual \"a sibling directory, the"
    + " parent of the run's output directory\" clause forbids. " + updateDump(upd));
});

// ===========================================================================
// D-2 [the priority] A link inside $OUT to a parent-class directory holding the
// DELIVERED REFUSED history must not refuse an otherwise clean run.
// ===========================================================================

test("D-2 [priority]: a link to the DELIVERED REFUSED corpus must not refuse a clean run", () => {
  const runRoot = scratchDir("g19-d2");
  const corpus = join(runRoot, "delivered");
  cpSync(PRODUCTION_BRIEFINGS, corpus, { recursive: true, verbatimSymlinks: true });
  const atFloor = join(corpus, "briefing-" + FLOOR + ".md");
  const atFloorBytes = readFileSync(atFloor);
  // PREMISE: the delivered corpus really is refused history - the at-floor
  // document above all, which is exactly the one 1cdf9ad blames.
  const floorCauses = gateVerdict(atFloorBytes.toString("utf8"));
  assert.ok(floorCauses.length > 0, "fixture premise: the delivered briefing-" + FLOOR + ".md must be refused by"
    + " gateVerdict(), so a run that exits 2 naming it inherited a foreign verdict.");
  const beforeCorpus = treeDigest(corpus);

  const out = join(runRoot, "out");
  mkdirSync(out, { recursive: true });
  mkdirSync(join(runRoot, "stage"), { recursive: true });
  const runStart = writeText(join(runRoot, "stage", ".run-start"), "");
  writeText(join(out, ".items.json"), "[]");
  const statePath = join(out, "briefing-state.json");
  writeText(statePath, JSON.stringify(state({ lastBriefingDate: FLOOR }), null, 2) + "\n");
  // The link under test: INSIDE the run's own output directory, pointing at the
  // delivered corpus (a parent-class tree the run does not own).
  symlinkSync(corpus, join(out, "delivered"), "dir");
  const before = readFileSync(statePath);
  const upd = spawnCli("update-state.mjs", ["update", "--state", statePath, "--items", join(out, ".items.json"),
    "--out", statePath, "--run-start", runStart, "--date", RUN_DATE], { timeout: 30_000 });
  const recorded = !before.equals(readFileSync(statePath));

  assert.ok(upd.status === 0 || upd.status === 2, "fixture premise: the run must reach the record guard. " + upd.script
    + " exit " + upd.status + " stderr: " + upd.stderr.trim().split("\n").slice(0, 2).join(" | "));
  assert.equal(upd.status, 0, "a clean run whose own output directory holds only its own artifacts - and a directory"
    + " link to the DELIVERED corpus - must RECORD. The linked tree is not one of the run's own directories; reading"
    + " its delivered history makes the guard inherit the verdict of history, which the contract forbids in two places:"
    + " \"The run's output directory's parent, and every sibling of that parent, can never supply the run's own"
    + " document\" and \"A directory's other documents are never ruled on - an earlier run's delivered briefing\"."
    + " Every one of the linked corpus's " + Object.keys(beforeCorpus).length + " files is delivered, and the"
    + " at-floor document is genuinely refused by the same verdict (" + floorCauses.length + " causes), so exit 2"
    + " is fail-closed-over-delivered-history. Observed: exit " + upd.status + " | recorded: " + recorded
    + "\n  stderr: " + (upd.stderr.trim().split("\n").slice(0, 4).join("\n  ") || "(empty)"));
  assert.ok(recorded, "the clean run must record. state bytes " + before.length + " -> "
    + readFileSync(statePath).length);
  assert.equal(JSON.parse(readFileSync(statePath, "utf8")).lastBriefingDate, RUN_DATE,
    "the recorded state must advance to this run's date");
  assert.deepEqual(treeDigest(corpus), beforeCorpus, "the delivered corpus is an INPUT: no document in it may be"
    + " added, removed or rewritten by the run");
});

// ===========================================================================
// D-3 [the own-name probe must not reach through an outbound link] $OUT holds
// its own CLEAN run-date document AND a link to a refused run-date document.
// ===========================================================================

test("D-3: a run-date document behind an outbound link must not decide a run that has its own clean one", () => {
  acceptedByVerdict(BASE, "the clean run document (examples/sample-briefing.md)");
  const refused = refusedBriefing();
  const causes = refusedByVerdict(refused, "the refused fixture");
  const ext = scratchDir("g19-d3-ext");
  writeText(join(ext, "briefing-" + RUN_DATE + ".md"), refused);

  const run = makeRun("g19-d3", {
    lastBriefingDate: FLOOR,
    extras: {
      [join("out", "briefing-" + RUN_DATE + ".md")]: BASE,
      [join("out", "ext")]: { symlinkTo: ext },
    },
  });
  const upd = runUpdate(run, { timeout: 20_000 });
  assertVerdictCase(upd, "[own clean document plus an outbound link to a refused run-date document] the run");
  assert.equal(upd.status, 0, "clause 1 rules on the run's OWN document, and the run's own document is the clean"
    + " briefing-" + RUN_DATE + ".md INSIDE $OUT (accepted by gateVerdict). A refused file of the same name behind a"
    + " directory link to a tree that is not one of the run's own directories must be neither entered nor read - the"
    + " clause-1 probe may not reach out of the run's own directories. Observed: " + updateDump(upd)
    + "\n  refused document behind the link: " + join(ext, "briefing-" + RUN_DATE + ".md")
    + " (" + causes + " gate causes)");
  assert.ok(upd.recorded, "the clean run must record. " + updateDump(upd));
});

// ===========================================================================
// D-4 [the IN-ROOT half of the ruling] A link whose target is INSIDE the run's
// own directories IS entered and refuses, at one level and chained; an in-root
// link holding only CLEAN content records.
// PASSES at 1cdf9ad and must keep passing after the fix.
// ===========================================================================

test("D-4 [in-root half]: an in-root link holding a refused document is entered and refuses; a clean one records", () => {
  const refused = refusedBriefing();
  const causes = refusedByVerdict(refused, "the refused fixture");
  acceptedByVerdict(BASE, "the clean fixture");
  const failures = [];

  // One level: $OUT/inner is a REAL subdirectory holding the refused document;
  // $OUT/link points at it. The target is inside a run own directory.
  const one = makeRun("g19-d4-one", {
    lastBriefingDate: FLOOR,
    extras: {
      [join("out", "inner", "notes.md")]: refused,
      [join("out", "link")]: { symlinkTo: join("PLACEHOLDER") }, // replaced below (needs the real root)
    },
  });
  rmSync(join(one.out, "link"), { force: true });
  symlinkSync(join(one.out, "inner"), join(one.out, "link"), "dir");
  const oneUpd = runUpdate(one);
  assertVerdictCase(oneUpd, "[in-root link, one level] the run");
  if (oneUpd.status !== 2 || oneUpd.recorded) {
    failures.push(failEntry("[in-root link, one level] a refused document inside a run own directory, reached"
      + " through a directory link whose target IS one of the run's own directories, was "
      + (oneUpd.recorded ? "RECORDED" : "not refused"), join(one.out, "inner", "notes.md"), oneUpd));
  }

  // Chained: $OUT/inner/deep holds the refused document, $OUT/inner/link2 points
  // at deep, $OUT/link1 points at inner. Every hop stays inside $OUT.
  const chain = makeRun("g19-d4-chain", {
    lastBriefingDate: FLOOR,
    extras: {
      [join("out", "inner", "deep", "notes.md")]: refused,
      [join("out", "inner", "link2")]: { symlinkTo: join("PLACEHOLDER") },
      [join("out", "link1")]: { symlinkTo: join("PLACEHOLDER") },
    },
  });
  rmSync(join(chain.out, "inner", "link2"), { force: true });
  rmSync(join(chain.out, "link1"), { force: true });
  symlinkSync(join(chain.out, "inner", "deep"), join(chain.out, "inner", "link2"), "dir");
  symlinkSync(join(chain.out, "inner"), join(chain.out, "link1"), "dir");
  const chainUpd = runUpdate(chain);
  assertVerdictCase(chainUpd, "[in-root chained link] the run");
  if (chainUpd.status !== 2 || chainUpd.recorded) {
    failures.push(failEntry("[in-root chained link] a refused document two in-root directory links deep was "
      + (chainUpd.recorded ? "RECORDED" : "not refused"), join(chain.out, "link1", "link2", "notes.md"), chainUpd));
  }

  assert.equal(failures.length, 0, "the IN-ROOT half of the containment ruling must keep working: a directory link"
    + " whose resolved target stays inside one of the run's own directories IS entered, at any depth and through a"
    + " chain, so a refused document the run moved under its own linked subdirectory is still refused (N1's"
    + " fail-open, and the ruling's explicit in-root half). " + failures.length + " in-root case(s) recorded a"
    + " refused document (gateVerdict: " + causes + " causes):\n\n" + failures.join("\n\n"));

  // Clean in-root link: an in-root linked subdirectory holding only a CLEAN
  // briefing must not refuse a clean run.
  const cleanTarget = join(scratchDir("g19-d4-clean"), "onlyclean");
  mkdirSync(cleanTarget, { recursive: true });
  writeText(join(cleanTarget, "notes.md"), BASE);
  const clean = makeRun("g19-d4-clean-run", {
    lastBriefingDate: FLOOR,
    extras: { [join("out", "archive")]: { symlinkTo: cleanTarget } },
  });
  const cleanUpd = runUpdate(clean);
  assertVerdictCase(cleanUpd, "[in-root clean link] the run");
  assert.equal(cleanUpd.status, 0, "a symlinked subdirectory of $OUT holding only a clean briefing must not refuse the"
    + " run. Observed: " + updateDump(cleanUpd));
  assert.ok(cleanUpd.recorded, "the clean run records. " + updateDump(cleanUpd));
});

test("D-4b [in-root half]: a symlinked $OUT whose target holds a refused document is still this run's own", () => {
  const refused = refusedBriefing();
  refusedByVerdict(refused, "the refused fixture");
  const root = scratchDir("g19-d4b");
  const realOut = join(root, "realout");
  mkdirSync(realOut, { recursive: true });
  mkdirSync(join(root, "stage"), { recursive: true });
  const runStart = writeText(join(root, "stage", ".run-start"), "");
  const itemsPath = writeText(join(realOut, ".items.json"), "[]");
  const statePath = writeText(join(realOut, "briefing-state.json"),
    JSON.stringify(state({ lastBriefingDate: FLOOR }), null, 2) + "\n");
  writeText(join(realOut, "notes.md"), refused);
  symlinkSync(realOut, join(root, "out"), "dir");
  const before = readFileSync(statePath);
  const upd = spawnCli("update-state.mjs", ["update", "--state", join(root, "out", "briefing-state.json"),
    "--items", join(root, "out", ".items.json"), "--out", join(root, "out", "briefing-state.json"),
    "--run-start", runStart, "--date", RUN_DATE], { timeout: 20_000 });
  const recorded = !before.equals(readFileSync(statePath));
  assert.ok(upd.status === 0 || upd.status === 2, "fixture premise: the run must reach the guard. exit " + upd.status);
  assert.ok(upd.status === 2 && !recorded, "a symlinked $OUT is entirely IN-ROOT - its resolved target IS the run's"
    + " own output directory - so the refused notes.md inside it is still refused. A containment test that rejects"
    + " any link it cannot prove in-root would break this. Observed: exit " + upd.status + " | recorded: " + recorded
    + "\n  document: " + join(realOut, "notes.md") + " | " + itemsPath);
});

// ===========================================================================
// D-5 [N3, Medium, fail-open] The F11-3 "moved one directory over" arm
// enumerates the parent's subdirectories with entry.isDirectory(), so a refused
// document in a SYMLINKED sibling of $OUT is never read and the run RECORDS.
// The layout lives under a workspace scratch root, NOT /tmp, because the arm is
// skipped when the parent is TEMP_ROOT. This arm reads ONE fixed name per
// candidate, so following a link THERE is intended and does not contradict the
// containment ruling.
// ===========================================================================

test("D-5 [N3]: a refused run-date document in a SYMLINKED sibling of $OUT must be refused like a real sibling", () => {
  const refused = refusedBriefing();
  const causes = refusedByVerdict(refused, "the refused fixture");

  /**
   * One F11-3 layout: parent/out is the run; the document sits in a sibling of
   * $OUT, reached by the arm's own subdirectories(parent) enumeration.
   *
   * HOLLOW-PIN GUARD: the document must NOT be reachable from the parent by its
   * directory alone. If the link's target were a child of the parent, the arm's
   * real-directory enumeration would read it directly and the case would pass
   * whether or not the link is followed - the exact hollow pin the parent found
   * in the first draft of this case. So the target of the symlinked variant
   * lives in its OWN scratch root, outside the parent and outside the run root,
   * and the premise assertion below enforces that.
   */
  function layout(siblingSpec) {
    const parent = join(scratchDir("g19-d5"), "parent");
    const out = join(parent, "out");
    mkdirSync(out, { recursive: true });
    mkdirSync(join(parent, "stage"), { recursive: true });
    const runStart = writeText(join(parent, "stage", ".run-start"), "");
    writeText(join(out, ".items.json"), "[]");
    const statePath = writeText(join(out, "briefing-state.json"),
      JSON.stringify(state({ lastBriefingDate: FLOOR }), null, 2) + "\n");
    const before = readFileSync(statePath);
    let held = null;
    let entryName = null;
    if (siblingSpec === "real") {
      // A real sibling: the arm reaches it through isDirectory().
      held = join(parent, "sib-real");
      mkdirSync(held, { recursive: true });
      entryName = "sib-real";
    } else if (siblingSpec === "link") {
      // A sibling that is a SYMLINK to a directory OUTSIDE the parent: the arm
      // sees entry.isDirectory() === false and never reads it. The only path to
      // the document is that link.
      held = scratchDir("g19-d5-target");
      symlinkSync(held, join(parent, "sib-link"), "dir");
      entryName = "sib-link";
    }
    if (held) {
      writeText(join(held, "briefing-" + RUN_DATE + ".md"), refused);
      // The real-sibling control MUST be reachable from the parent by name (that
      // is what the arm enumerates); the symlinked variant MUST NOT be.
      const insideParent = realpathSync(held) === realpathSync(parent)
        || realpathSync(held).startsWith(realpathSync(parent) + sep);
      assert.equal(insideParent, siblingSpec === "real",
        "fixture premise (hollow-pin guard): the REAL sibling must be a child of the parent and the SYMLINKED"
        + " sibling's target must be reachable from the parent by NO other path - otherwise the arm reads the"
        + " document through a real directory and the case passes whatever the link does. target " + realpathSync(held)
        + " parent " + realpathSync(parent) + " spec " + siblingSpec);
    }
    const upd = spawnCli("update-state.mjs", ["update", "--state", statePath,
      "--items", join(out, ".items.json"), "--out", statePath, "--run-start", runStart, "--date", RUN_DATE],
      { timeout: 20_000 });
    return { parent, entryName, held, upd, recorded: !before.equals(readFileSync(statePath)) };
  }

  const control = layout(null);
  assert.ok(control.upd.status === 0 || control.upd.status === 2, "fixture premise: the control must reach the guard."
    + " exit " + control.upd.status + " " + control.upd.stderr.trim().split("\n")[0]);
  assert.ok(control.upd.status === 0 && control.recorded, "control (nothing moved): a run with no run-date document in"
    + " its parent or any sibling records. Observed: exit " + control.upd.status + " recorded " + control.recorded
    + "\n  stderr: " + control.upd.stderr.trim().split("\n")[0]);

  const real = layout("real");
  assert.ok(real.upd.status === 0 || real.upd.status === 2, "fixture premise: the real-sibling arm must reach the"
    + " guard. exit " + real.upd.status);
  assert.ok(real.upd.status === 2 && !real.recorded, "control (real sibling): the F11-3 \"moved one directory over\" arm"
    + " reads a refused run-date document in a REAL sibling of $OUT. Observed: exit " + real.upd.status + " recorded "
    + real.recorded);

  const link = layout("link");
  assert.ok(link.upd.status === 0 || link.upd.status === 2, "fixture premise: the symlinked-sibling arm must reach the"
    + " guard. exit " + link.upd.status);
  assert.ok(link.upd.status === 2 && !link.recorded, "the F11-3 arm enumerates the parent's subdirectories with"
    + " entry.isDirectory(), and a directory symbolic link's own Dirent reports isDirectory() === false even when it"
    + " points at a directory - so the SAME refused document in a SYMLINKED sibling is never read and the run RECORDS"
    + " (exit " + link.upd.status + ", recorded " + link.recorded + ") while the real-sibling control above refuses it."
    + " Moving or linking the document one directory over must not change the verdict (N3). The refused document is"
    + " genuinely refused by gateVerdict (" + causes + " causes).\n  sibling: "
    + join(link.parent, "sib-link") + " -> " + join(link.held, "briefing-" + RUN_DATE + ".md")
    + "\n  stderr: " + (link.upd.stderr.trim().split("\n").slice(0, 3).join("\n  ") || "(empty)"));
});

// ===========================================================================
// D-6 [Low, fail-open] A REFUSED file in $OUT made unreadable (chmod 000) is
// skipped and the run RECORDS. It must refuse: unreadable is not "not a
// briefing". Reached by invoking update directly - the documented chain reads
// the file at md-to-items first, so the chain cannot be the premise.
// ===========================================================================

test("D-6: a REFUSED run document in $OUT that is unreadable must refuse, not be skipped", () => {
  const refused = refusedBriefing();
  const causes = refusedByVerdict(refused, "the refused fixture");

  // Control: the container is a workspace scratch dir, not /tmp, and the same
  // document readable IS refused - so the case below is about readability alone.
  const readable = makeRun("g19-d6-readable", {
    lastBriefingDate: FLOOR,
    extras: { [join("out", "notes.md")]: refused },
  });
  const readableUpd = runUpdate(readable);
  assert.equal(readableUpd.status, 2, "control: the same refused document, readable, is refused. Observed: "
    + updateDump(readableUpd));
  assert.ok(!readableUpd.recorded, "control: nothing may be written. " + updateDump(readableUpd));

  const run = makeRun("g19-d6", {
    lastBriefingDate: FLOOR,
    extras: { [join("out", "notes.md")]: refused },
  });
  const doc = join(run.out, "notes.md");
  execFileSync("chmod", ["000", doc]);
  try {
    assert.equal(statSync(doc).mode & 0o777, 0o000, "fixture premise: the document must be unreadable (chmod 000)");
    let threw = false;
    try {
      readFileSync(doc, "utf8");
    } catch {
      threw = true;
    }
    assert.ok(threw, "fixture premise: a process that is not root must fail to read the 000 document; if this fires,"
      + " the test host runs as a user that bypasses the mode and the case below cannot be pinned here");
    const upd = runUpdate(run);
    assertVerdictCase(upd, "[a refused, unreadable run document] the run");
    assert.equal(upd.status, 2, "a run whose own document is a REFUSED briefing that cannot be read must still refuse:"
      + " unreadable is not \"not a briefing\", and skipping it lets a refusal be escaped by a chmod. The readable"
      + " control above refuses the identical bytes. Observed: " + updateDump(upd)
      + "\n  document: " + doc + " (" + causes + " gate causes)");
    assert.ok(!upd.recorded, "nothing may be written for an unreadable refused document. " + updateDump(upd));
  } finally {
    execFileSync("chmod", ["600", doc]);
  }
});

// ===========================================================================
// N4 [High, availability] A FIFO at the run document path wedges the
// DOCUMENTED Step-6 chain forever. Every documented invocation must return a
// verdict (a non-zero exit with a diagnostic) instead of hanging.
// ===========================================================================

test("N4: the documented Step-6 chain must return a verdict when the run document is a FIFO", { skip: !MKFIFO }, () => {
  const root = scratchDir("g19-n4-chain");
  const out = join(root, "out");
  const stage = join(root, "stage");
  mkdirSync(out, { recursive: true });
  mkdirSync(stage, { recursive: true });
  writeText(join(stage, ".run-start"), "");
  writeText(join(out, "briefing-state.json"), JSON.stringify(state({ lastBriefingDate: FLOOR }), null, 2) + "\n");
  execFileSync("mkfifo", [join(out, "briefing-" + RUN_DATE + ".md")]);
  // THE documented Step-6 block, verbatim from SKILL.md (the five commands of the
  // one "&&" statement), with $SKILL/$OUT/$STAGE/$DATE bound for this layout.
  const block = [
    'node "$SKILL/scripts/md-to-items.mjs" "$OUT/briefing-$DATE.md" --out "$OUT/.items.json"',
    'node "$SKILL/scripts/check-diversity.mjs" "$OUT/briefing-$DATE.md"',
    'node "$SKILL/scripts/check-provenance.mjs" "$OUT/briefing-$DATE.md"',
    'node "$SKILL/scripts/update-state.mjs" update --state "$OUT/briefing-state.json" --items "$OUT/.items.json" --out "$OUT/briefing-state.json" --date "$DATE" --run-start "$STAGE/.run-start"',
    'node "$SKILL/scripts/render-html.mjs" "$OUT/briefing-$DATE.md" --out "$OUT/briefing-$DATE.html"',
  ].join(" \\\n  && ");
  const script = "SKILL=" + JSON.stringify(SKILL_ROOT) + " OUT=" + JSON.stringify(out)
    + " STAGE=" + JSON.stringify(stage) + " DATE=" + RUN_DATE + "\n" + block;
  const started = Date.now();
  // A 15 s outer guard: the chain must not need it. Measured at 1cdf9ad: exit
  // 124 (killed by this guard) in ~15025 ms with NO output at all.
  const r = spawnSync("timeout", ["15", "bash", "-c", script], { encoding: "utf8", timeout: 25_000 });
  const ms = Date.now() - started;
  const stateWrote = readFileSync(join(out, "briefing-state.json"), "utf8").includes(RUN_DATE);
  assert.ok(r.status !== null && r.status !== 124, "the documented Step-6 chain must return a verdict when the run"
    + " document is a FIFO: it is a pipe, not a briefing, and NO command in the block may block in open() on it."
    + " Observed: timeout exit " + r.status + " (124 = killed by the guard after 15 s) in " + ms + "ms, stdout "
    + JSON.stringify((r.stdout || "").slice(0, 200)) + ", stderr " + JSON.stringify((r.stderr || "").slice(0, 200))
    + "; the run was recorded: " + stateWrote);
  assert.ok(!stateWrote, "nothing may be written for a run whose document is a FIFO. state: "
    + join(out, "briefing-state.json"));
});

test("N4: every documented invocation must return a verdict (not hang) on a FIFO argument", { skip: !MKFIFO }, () => {
  const failures = [];
  const note = (label, r) => {
    if (r.hung || r.status === null) {
      failures.push(label + ": HUNG - killed at the test's own timeout after " + r.ms + "ms (error "
        + (r.error && r.error.code) + "), stdout " + JSON.stringify(r.stdout.slice(0, 120)) + ", stderr "
        + JSON.stringify(r.stderr.slice(0, 120)));
    }
  };

  // (a) update-state.mjs update with --doc naming a FIFO.
  const a = makeRun("g19-n4-doc");
  const fifoA = join(a.out, "pipe.md");
  execFileSync("mkfifo", [fifoA]);
  note("update --doc <fifo>", runUpdate(a, { extra: ["--doc", fifoA], timeout: 8_000 }));

  // (b) update-state.mjs update with --items a FIFO.
  const b = makeRun("g19-n4-items");
  const fifoB = join(b.out, ".items.json");
  rmSync(fifoB);
  execFileSync("mkfifo", [fifoB]);
  note("update --items <fifo>", runUpdate(b, { timeout: 8_000 }));

  // (c) update-state.mjs update and plan with --state a FIFO.
  const c = makeRun("g19-n4-state");
  const fifoC = join(c.out, "fifo-state.json");
  execFileSync("mkfifo", [fifoC]);
  note("update --state <fifo>", spawnCli("update-state.mjs", ["update", "--state", fifoC, "--items", c.itemsPath,
    "--out", fifoC, "--run-start", c.runStart, "--date", RUN_DATE], { timeout: 8_000 }));
  note("plan --state <fifo>", spawnCli("update-state.mjs", ["plan", "--state", fifoC, "--run-start", c.runStart],
    { timeout: 8_000 }));

  // (d) the three consumer scripts on a FIFO positional argument.
  const d = scratchDir("g19-n4-consumers");
  const fifoD = join(d, "briefing.md");
  execFileSync("mkfifo", [fifoD]);
  note("md-to-items <fifo>", spawnCli("md-to-items.mjs", [fifoD, "--out", join(d, ".items.json")], { timeout: 8_000 }));
  note("check-diversity <fifo>", spawnCli("check-diversity.mjs", [fifoD], { timeout: 8_000 }));
  note("check-provenance <fifo>", spawnCli("check-provenance.mjs", [fifoD], { timeout: 8_000 }));

  assert.equal(failures.length, 0, "every documented invocation that takes the run document, the item index or the"
    + " state file must reach a verdict when the path is a FIFO: a pipe blocks in open() until a writer appears, and"
    + " a leftover pipe at the contract name wedged the whole run with no output (A5 extended to every reader)."
    + " A non-zero exit with a diagnostic is the required verdict; a HANG is not. " + failures.length + " of 7"
    + " invocation(s) hung:\n\n" + failures.join("\n\n"));
});

// ===========================================================================
// C-2D / C-3D / C-PREFIX [the containment traps that survive a depth-1-only
// implementation] The parent reproduced these against its own prototype: a
// containment root set that is not propagated into the recursive call enforces
// containment at DEPTH 1 ONLY, and a containment test written with a bare
// startsWith(ownRoot) treats <run>/out-evil as inside <run>/out. Each of the
// three must RECORD after the fix and REFUSES at 1cdf9ad (measured).
// ===========================================================================

test("C-2D: a 2-hop link that leaves the run's own directories must not be entered (RECORD)", () => {
  const refused = refusedBriefing();
  const causes = refusedByVerdict(refused, "the refused fixture");
  const run = makeRun("g19-c2d", { lastBriefingDate: FLOOR });
  const mid = join(run.out, "mid1");
  const ext = scratchDir("g19-c2d-ext");
  mkdirSync(mid, { recursive: true });
  writeText(join(ext, "notes.md"), refused);
  symlinkSync(mid, join(run.out, "h1"), "dir");                    // hop 1: INSIDE (permitted)
  symlinkSync(ext, join(mid, "out-link"), "dir");                  // hop 2: LEAVES -> not entered
  const upd = runUpdate(run, { timeout: 20_000 });
  assertVerdictCase(upd, "[2-hop] the run");
  assert.equal(upd.status, 0, "the FIRST hop targets a directory that IS one of the run's own directories, so it is"
    + " entered; the SECOND hop inside it leaves them and must not be. A containment implementation that does not"
    + " propagate its root set into the recursive call enforces containment at depth 1 only and refuses here"
    + " (the parent's prototype reproduced exactly that at " + join(mid, "out-link", "notes.md") + "). The refused"
    + " document is genuinely refused by gateVerdict (" + causes + " causes), so exit 2 is the foreign verdict"
    + " leaking through the second hop. Observed: " + updateDump(upd));
  assert.ok(upd.recorded, "the clean run must record. " + updateDump(upd));
});

test("C-3D: a 3-hop link that leaves at the third hop must not be entered (RECORD)", () => {
  const refused = refusedBriefing();
  const causes = refusedByVerdict(refused, "the refused fixture");
  const run = makeRun("g19-c3d", { lastBriefingDate: FLOOR });
  const mid1 = join(run.out, "mid1");
  const mid2 = join(run.out, "mid2");
  const ext = scratchDir("g19-c3d-ext");
  mkdirSync(mid1, { recursive: true });
  mkdirSync(mid2, { recursive: true });
  writeText(join(ext, "notes.md"), refused);
  symlinkSync(mid1, join(run.out, "h1"), "dir");   // hop 1: INSIDE
  symlinkSync(mid2, join(mid1, "h2"), "dir");      // hop 2: INSIDE
  symlinkSync(ext, join(mid2, "h3"), "dir");       // hop 3: LEAVES -> not entered
  const upd = runUpdate(run, { timeout: 20_000 });
  assertVerdictCase(upd, "[3-hop] the run");
  assert.equal(upd.status, 0, "two hops stay inside the run's own directories and are entered; the third leaves them"
    + " and must not be. A root set propagated only one level deep enters all three and inherits the foreign"
    + " verdict. The refused document is genuinely refused by gateVerdict (" + causes + " causes). Observed: "
    + updateDump(upd));
  assert.ok(upd.recorded, "the clean run must record. " + updateDump(upd));
});

test("C-PREFIX: an external directory whose path merely STARTS WITH the run's own path must not be entered (RECORD)", () => {
  const refused = refusedBriefing();
  const causes = refusedByVerdict(refused, "the refused fixture");
  const run = makeRun("g19-prefix", { lastBriefingDate: FLOOR });
  // <root>/out  = $OUT;  <root>/out-evil = an EXTERNAL sibling whose path starts
  // with $OUT's path. A containment test written with a bare startsWith($OUT)
  // treats it as INSIDE.
  const evil = join(run.root, "out-evil");
  mkdirSync(evil, { recursive: true });
  writeText(join(evil, "notes.md"), refused);
  symlinkSync(evil, join(run.out, "out-link"), "dir");
  assert.ok(realpathSync(evil).startsWith(realpathSync(run.out)),
    "fixture premise: the external directory's real path must START WITH $OUT's real path, or the boundary trap is"
    + " not set. " + realpathSync(evil) + " vs " + realpathSync(run.out));
  assert.ok(!evil.startsWith(realpathSync(run.out) + sep),
    "fixture premise: the external directory must NOT be a child of $OUT (it is a sibling), so only a"
    + " path-boundary-aware test excludes it");
  const upd = runUpdate(run, { timeout: 20_000 });
  assertVerdictCase(upd, "[prefix-boundary] the run");
  assert.equal(upd.status, 0, "a sibling directory whose path merely shares a PREFIX with $OUT is not one of the run's"
    + " own directories: a containment test written with a bare startsWith(ownRoot) leaks here and the run inherits"
    + " the foreign verdict. The comparison must be on a path boundary (real === root || real.startsWith(root + '/'))."
    + " The refused document is genuinely refused by gateVerdict (" + causes + " causes). Observed: " + updateDump(upd)
    + "\n  external directory: " + evil + "  (prefix of it equals $OUT: " + realpathSync(run.out) + ")");
  assert.ok(upd.recorded, "the clean run must record. " + updateDump(upd));
});

test("C-2D control [in-root half]: a 2-hop link that stays INSIDE must still be entered and refused", () => {
  const refused = refusedBriefing();
  const causes = refusedByVerdict(refused, "the refused fixture");
  const run = makeRun("g19-c2d-ctl", { lastBriefingDate: FLOOR });
  const mid1 = join(run.out, "mid1");
  const mid2 = join(run.out, "mid2");
  mkdirSync(mid1, { recursive: true });
  mkdirSync(mid2, { recursive: true });
  writeText(join(mid2, "notes.md"), refused);
  symlinkSync(mid1, join(run.out, "h1"), "dir");   // hop 1: INSIDE
  symlinkSync(mid2, join(mid1, "h2"), "dir");      // hop 2: INSIDE, holds the refused document
  const upd = runUpdate(run, { timeout: 20_000 });
  assertVerdictCase(upd, "[2-hop in-root control] the run");
  assert.equal(upd.status, 2, "the positive control for the 2-hop case: both hops stay inside the run's own"
    + " directories, so the walk reaches the refused document and refuses it. A containment test that stops the walk"
    + " at the second hop would record this refused run. Observed: " + updateDump(upd)
    + "\n  document: " + join(mid2, "notes.md") + " (" + causes + " gate causes)");
  assert.ok(!upd.recorded, "nothing may be written. " + updateDump(upd));
});
