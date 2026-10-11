// Hardening 2026-10-11 - independent test design, G15 batch (findings-driven).
//
// Revision under test: 2c25e47 (branch harden/2026-10-11). The suite is 489
// pass / 0 fail at that revision. Every test below states the property the fix
// must deliver and is written to FAIL where that property does not hold.
//
//   D1 / A2 [MEDIUM, over-refusal of a CLEAN run] clause 1's own-name probe also
//          searches the PARENT of the run's output directory and every SIBLING of
//          it for a document named for the run's own date. A refused same-dated
//          document there refuses a legitimate clean run even though the run's
//          own clean contract-name document is present, and it suppresses the
//          fallback, so a refused notes.md in the output directory is recorded
//          where the control refuses it. Property: only a document inside the
//          run's OWN directories decides the run's verdict (F12-1 scope,
//          reference/output-contract.md "a sibling directory, the parent itself").
//   D2 / A1 [MEDIUM, fail-open] clause 2 runs only at the top level, so a dated
//          refused document at or after the floor inside a SUBDIRECTORY is never
//          ruled on and the run records; clause 1's own-name probe is bounded at
//          eight levels of depth; and without --date the own-name probe never
//          runs at all. Property: a refused document at any depth inside the
//          run's own directories is read (clause 1 for the run's own date at any
//          depth, clause 2 for any date at or after the floor).
//   A3 [LOW, escape] BRIEFING_DOC is case-sensitive, so a refused document named
//          with an upper-case .MD extension is in neither reader and the run is
//          recorded. Property: the extension of the run's own contract name is
//          not a way out of the guard.
//   A4 [LOW, fail-closed on a corrupt state] a malformed or future-dated
//          lastBriefingDate ("not-a-date", "2026-13-45", "2099-01-01") compares
//          greater than every ISO date, so every dated document is skipped and a
//          refused one is recorded. Property: a state date the guard cannot read
//          as delivered history must not hide a dated document.
//   A5 [LOW-MED, availability] the own-name probe readFileSync()s its candidate
//          with no file-type test, so a FIFO at the contract name blocks update
//          indefinitely. Property: the guard reaches a verdict without blocking.
//   A6 [LOW, rule gap] a refused document moved into a subdirectory AND renamed
//          (so it carries no run date) is read by nothing and the run records.
//          Property: the F14-1 shape - the run's own refused document moved aside
//          inside its own directory - stays caught after a rename too.
//
// Every assertion executes the real CLI and reads the artefact it may have
// produced (exit code, the state file bytes). Scratch directories come from
// tests/helpers.mjs tempDir() (os.tmpdir()); the guard's own-name probe walks
// only the run's own directories, their parent and the parent's sibling
// subdirectories, so no other case in this file is reachable from one case.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, utimesSync } from "node:fs";
import { dirname, join } from "node:path";
import { SKILL_ROOT, runScript, tempDir, writeJson, writeText } from "./helpers.mjs";
import { state } from "./fixtures.mjs";
import { gateVerdict } from "../scripts/lib/sections.mjs";

const RUN_DATE = "2026-10-12";
const FLOOR = "2026-10-11"; // the state's lastBriefingDate in the D1/D2 layouts
const DELIVERED = "2026-09-29"; // fixtures.mjs state() default lastBriefingDate
const BASE = readFileSync(join(SKILL_ROOT, "examples", "sample-briefing.md"), "utf8");

/** Whether this host can build the FIFO A5 needs; the test skips itself if not. */
const MKFIFO = (() => {
  try {
    execFileSync("mkfifo", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

// ---------------------------------------------------------------------------
// Fixtures and helpers
// ---------------------------------------------------------------------------

/**
 * A briefing BOTH gates refuse, on a rule the whole gate verdict carries: the
 * outlet is cited with m.gmw.cn while its Sources line points at
 * totally.example. The same mutation the f14 and site batches use.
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

/**
 * A run laid out the way the skill documents it: OUT holds the run's items,
 * state and document; STAGE holds the run-start mark. extras maps a path
 * relative to the run root to its text, to {fifo: true}, or to {symlink: target}
 * (the link kinds are used only to prove a claim about the readers).
 *
 * The run-start mark is the only source of a run date when --date is omitted, so
 * a case that omits --date pins its mtime to a fixed instant in the PAST: a
 * future mark is refused by update-state's own check (exit 3), which would make
 * such a case pass for a reason unrelated to the guard.
 */
const PAST = (iso) => new Date(iso);

function makeRun(t, prefix, { extras = {}, lastBriefingDate = DELIVERED, dropLastBriefingDate = false,
  runStartMtime = null } = {}) {
  const root = tempDir(t, prefix);
  const out = join(root, "out");
  const stage = join(root, "stage");
  mkdirSync(out, { recursive: true });
  mkdirSync(stage, { recursive: true });
  const runStart = writeText(join(stage, ".run-start"), "");
  if (runStartMtime) utimesSync(runStart, runStartMtime, runStartMtime);
  const itemsPath = writeJson(join(out, ".items.json"), []);
  const doc = state({ lastBriefingDate });
  if (dropLastBriefingDate) delete doc.lastBriefingDate;
  const statePath = writeJson(join(out, "briefing-state.json"), doc);
  for (const [rel, spec] of Object.entries(extras)) {
    const p = join(root, rel);
    mkdirSync(dirname(p), { recursive: true });
    if (spec && spec.fifo) execFileSync("mkfifo", [p]);
    else writeText(p, spec);
  }
  const before = readFileSync(statePath);
  return {
    root, out, stage, runStart, itemsPath, statePath, beforeBytes: before.length,
    recorded: () => !before.equals(readFileSync(statePath)),
  };
}

/**
 * One update-state.mjs update; --date omitted when date is null. The timeout
 * bounds every invocation - A5's FIFO blocks open() forever otherwise - and a
 * timeout is reported as hung rather than thrown, so a hang is a failed
 * assertion with evidence instead of a stalled suite.
 */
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
    + "\n  stderr: " + (r.stderr.trim().split("\n").slice(0, 2).join("\n  ") || "(empty)");
}

/**
 * Fixture premise: the invocation reached the record guard's own decision. The
 * failures below are about exit 0 (recorded) against exit 2 (refused); any other
 * exit - 1 for a missing flag, 3 for the future-mark check - means the layout is
 * wrong and the case would pass for a reason unrelated to the guard.
 */
function assertVerdictCase(upd, what) {
  assert.ok(upd.status === 0 || upd.status === 2, "fixture premise: " + what + " must be decided by the record guard"
    + " (exit 0 or 2), not stopped earlier. Observed: " + updateDump(upd));
}

/** One failure entry: what is wrong, where the document is, and what happened. */
function failEntry(what, where, upd) {
  return what + "\n  document: " + where + "\n  " + updateDump(upd).split("\n").join("\n  ");
}

// ===========================================================================
// D1 / A2 [MEDIUM, over-refusal of a CLEAN run] - clause 1's own-name probe
// reaches the parent of the run's output directory and its siblings.
// ===========================================================================

test("D1/A2 [MEDIUM]: a refused same-dated document OUTSIDE the run's own directories must not veto a clean run, nor launder a refused renamed one", (t) => {
  const refused = refusedBriefing();
  const causes = refusedByVerdict(refused, "the refused fixture");

  // Control 1: the clean run's own document for the run's own date, alone,
  // records. This is the pinned production route in miniature.
  const alone = makeRun(t, "g15-d1-alone-", {
    lastBriefingDate: FLOOR,
    extras: { [join("out", "briefing-" + RUN_DATE + ".md")]: BASE },
  });
  const aloneUpd = runUpdate(alone);
  assert.equal(aloneUpd.status, 0, "control: a run whose own clean contract-name document is the only briefing-shaped"
    + " document must record. Observed: " + updateDump(aloneUpd));
  assert.ok(aloneUpd.recorded, "control: the clean run must be recorded. " + updateDump(aloneUpd));

  // Control 2: a refused briefing renamed notes.md in the run's own directory,
  // alone, is read by the fallback and refuses the run - the verdict the case
  // below must not lose when an unrelated directory happens to hold a clean
  // document named for the run's date.
  const notes = makeRun(t, "g15-d1-notes-", {
    lastBriefingDate: FLOOR,
    extras: { [join("out", "notes.md")]: refused },
  });
  const notesUpd = runUpdate(notes);
  assert.equal(notesUpd.status, 2, "control: the refused briefing renamed notes.md in the run's own directory must be"
    + " refused by the fallback (gateVerdict: " + causes + " causes). Observed: " + updateDump(notesUpd));
  assert.ok(!notesUpd.recorded, "control: nothing may be written for the refused renamed briefing. " + updateDump(notesUpd));

  // The over-refusal: the run's own CLEAN document is at the contract name, and
  // an unrelated directory holds a REFUSED document of the same date. The run
  // must record: only the run's own directories are in scope.
  const overRefusalCases = [
    { name: "a refused same-dated document in the PARENT of the run's output directory",
      rel: "briefing-" + RUN_DATE + ".md" },
    { name: "a refused same-dated document in a SIBLING directory of the run's output directory",
      rel: join("other", "briefing-" + RUN_DATE + ".md") },
  ];
  const overRefusals = [];
  for (const c of overRefusalCases) {
    const run = makeRun(t, "g15-d1-clean-", {
      lastBriefingDate: FLOOR,
      extras: {
        [join("out", "briefing-" + RUN_DATE + ".md")]: BASE,
        [c.rel]: refused,
      },
    });
    const upd = runUpdate(run);
    assertVerdictCase(upd, "[" + c.name + "] the run");
    if (upd.status !== 0 || !upd.recorded) {
      overRefusals.push(failEntry("[" + c.name + "] the clean run was " + (upd.recorded ? "not recorded" : "stopped")
        + " while its own clean document is present at the contract name", join(run.root, c.rel), upd));
    }
  }
  // The laundering half, asserted in the same test because D1 is one defect with
  // two faces: with the run's own date carried only by a CLEAN document OUTSIDE
  // the run's directories, the probe short-circuits (present is non-empty) and
  // the run's OWN refused notes.md is never read - the control above refuses it.
  const launderCases = [
    { name: "a clean same-dated document in a SIBLING directory of the run's output directory",
      rel: join("other", "briefing-" + RUN_DATE + ".md") },
    { name: "a clean same-dated document in the PARENT of the run's output directory",
      rel: "briefing-" + RUN_DATE + ".md" },
  ];
  const launders = [];
  for (const c of launderCases) {
    const run = makeRun(t, "g15-d1-launder-", {
      lastBriefingDate: FLOOR,
      extras: {
        [join("out", "notes.md")]: refused,
        [c.rel]: BASE,
      },
    });
    const upd = runUpdate(run);
    assertVerdictCase(upd, "[" + c.name + "] the run");
    if (upd.status !== 2 || upd.recorded) {
      launders.push(failEntry("[" + c.name + "] the run was " + (upd.recorded ? "RECORDED" : "not refused")
        + " although its own refused notes.md is in the run's own output directory and the only document named for"
        + " the run's date sits outside the run's directories", join(run.root, c.rel), upd));
    }
  }

  const refusedClean = overRefusals.length + " of " + overRefusalCases.length + " clean run(s) were refused"
    + " (their own clean document is at the contract name):\n\n" + overRefusals.join("\n\n");
  const laundered = launders.length + " of " + launderCases.length + " refused run(s) were laundered (their own"
    + " refused notes.md was never read once a clean same-dated document sat outside the run's directories):\n\n"
    + launders.join("\n\n");
  assert.equal(overRefusals.length + launders.length, 0, "clause 1's own-name probe adds the run's output directory's"
    + " PARENT and every SIBLING of that parent as candidates, so a document named for the run's own date ANYWHERE"
    + " near the run becomes 'present' and the run inherits its verdict - and, because present is then non-empty, the"
    + " fallback that would read the run's OWN refused notes.md is never reached. A refused document that belongs to"
    + " another directory - a sibling, the parent - must not decide this run's verdict (the F12-1 scope;"
    + " reference/output-contract.md \"a sibling directory, the parent itself\").\n\n"
    + refusedClean + "\n\n" + laundered);
});

// ===========================================================================
// D2 / A1 [MEDIUM, fail-open] - clause 2 is top-level only, clause 1's depth is
// bounded at eight, and neither runs when --date is omitted.
// ===========================================================================

test("D2/A1 [MEDIUM]: a refused document anywhere inside the run's own directories must be ruled on - at any depth and on the no---date route", (t) => {
  const refused = refusedBriefing();
  const causes = refusedByVerdict(refused, "the refused fixture");

  // Control: the same refused, dated document that clause 2 catches at the TOP
  // level of the run's own directory. The subdirectory case below is the same
  // document one level down and must get the same answer.
  const top = makeRun(t, "g15-d2-top-", {
    lastBriefingDate: FLOOR,
    extras: { [join("out", "briefing-2026-10-12.md")]: refused },
  });
  const topUpd = runUpdate(top, { date: "2026-10-13" });
  assert.equal(topUpd.status, 2, "control: clause 2 reads a refused document dated at or after the state's"
    + " lastBriefingDate (" + FLOOR + ") at the top level of the run's own directory. Observed: " + updateDump(topUpd));
  assert.ok(!topUpd.recorded, "control: nothing may be written when clause 2 catches the document. " + updateDump(topUpd));

  // The depth-8 control for the own-name probe: the shipped recursion reads it.
  const depthPath = (n) => join(...["out", ...Array.from({ length: n }, (_, i) => "d" + (i + 1)),
    "briefing-" + RUN_DATE + ".md"]);

  const failures = [];

  // Group 1 - clause 2 inside a subdirectory. --date 2026-10-13 shifts the run's
  // own date past the document's 2026-10-12, so only clause 2 can catch it.
  const clause2 = [
    { name: "clause 2: a refused document at the floor in $OUT/archive/", rel: join("out", "archive", "briefing-2026-10-12.md") },
    { name: "clause 2: a refused document at the floor three levels down", rel: join("out", "a", "b", "c", "briefing-2026-10-12.md") },
  ];
  for (const c of clause2) {
    const run = makeRun(t, "g15-d2-sub-", { lastBriefingDate: FLOOR, extras: { [c.rel]: refused } });
    const upd = runUpdate(run, { date: "2026-10-13" });
    assertVerdictCase(upd, "[" + c.name + "] the run");
    if (upd.status !== 2 || upd.recorded) {
      failures.push(failEntry("[" + c.name + "] the run was recorded although the state (" + FLOOR + ") cannot account"
        + " for the refused document (" + "2026-10-12" + ") as delivered history", join(run.root, c.rel), upd));
    }
  }

  // Group 2 - clause 1's own-name probe at depth 9 and 10, with the depth-8
  // control the shipped rule reads.
  for (const n of [8, 9, 10]) {
    const run = makeRun(t, "g15-d2-depth-", { lastBriefingDate: FLOOR, extras: { [depthPath(n)]: refused } });
    const upd = runUpdate(run);
    assertVerdictCase(upd, "[clause 1 at depth " + n + "] the run");
    if (n === 8) {
      assert.equal(upd.status, 2, "control: the shipped recursion reads the run's own date at depth 8. Observed: "
        + updateDump(upd));
      assert.ok(!upd.recorded, "control: nothing is written for the depth-8 refused document. " + updateDump(upd));
      continue;
    }
    if (upd.status !== 2 || upd.recorded) {
      failures.push(failEntry("[clause 1 at depth " + n + "] the run was recorded although a refused document carries"
        + " this run's OWN date (" + RUN_DATE + ") inside the run's own output directory", join(run.root, depthPath(n)), upd));
    }
  }

  // Group 3 - the no---date route. The mark's Shanghai day is 2026-10-05, so that
  // is the run's own date; its refused document sits one level down. WITH --date
  // the own-name probe reads it (control); WITHOUT --date the probe never runs
  // and the fallback's top-level scope misses it.
  const mark = PAST("2026-10-04T16:00:00Z"); // 2026-10-05 Asia/Shanghai
  const noDateRun = makeRun(t, "g15-d2-nodate-", {
    lastBriefingDate: FLOOR, runStartMtime: mark,
    extras: { [join("out", "d1", "briefing-2026-10-05.md")]: refused },
  });
  const noDateUpd = runUpdate(noDateRun, { date: null });
  assertVerdictCase(noDateUpd, "[clause 1 without --date] the run");
  if (noDateUpd.status !== 2 || noDateUpd.recorded) {
    failures.push(failEntry("[clause 1 without --date] the run was recorded although a refused document carries the"
      + " run's own date (the run-start mark's Shanghai day, 2026-10-05) inside the run's own output directory",
      join(noDateRun.root, "out", "d1", "briefing-2026-10-05.md"), noDateUpd));
  }
  const withDate = makeRun(t, "g15-d2-date-", {
    lastBriefingDate: FLOOR, runStartMtime: mark,
    extras: { [join("out", "d1", "briefing-2026-10-05.md")]: refused },
  });
  const withDateUpd = runUpdate(withDate, { date: "2026-10-05" });
  assert.equal(withDateUpd.status, 2, "control: the same document and layout WITH --date 2026-10-05 is read by the"
    + " own-name probe, so the no---date failure below is about the missing probe, not the layout. Observed: "
    + updateDump(withDateUpd));

  assert.equal(failures.length, 0, "clause 2 is applied only at the top level of the run's own directories (maxDepth"
    + " 0), clause 1's own-name recursion stops at eight levels, and clause 1's whole probe is behind 'if (dateArg)'."
    + " A refused document at or after the floor inside a subdirectory, a run-date document at depth 9 or 10, and the"
    + " same run-date document on the route that omits --date are therefore never ruled on, and each run is RECORDED"
    + " while gateVerdict() refuses the document (F14-1 and F14-2 are the same mechanism; the contract states no"
    + " depth qualifier). " + failures.length + " case(s) recorded a refused run:\n\n" + failures.join("\n\n"));
});

// ===========================================================================
// A3 [LOW, escape] - the guard's document test is case-sensitive on the
// extension the contract itself fixes.
// ===========================================================================

test("A3 [LOW]: a refused document whose own-date name carries an upper-case .MD extension must be read", (t) => {
  const refused = refusedBriefing();
  const causes = refusedByVerdict(refused, "the refused fixture");

  // Control: the lower-case contract name at the top level is read and refuses.
  const lower = makeRun(t, "g15-a3-lower-", {
    lastBriefingDate: FLOOR,
    extras: { [join("out", "briefing-" + RUN_DATE + ".md")]: refused },
  });
  const lowerUpd = runUpdate(lower);
  assert.equal(lowerUpd.status, 2, "control: the run's own refused document at the lower-case contract name is read."
    + " Observed: " + updateDump(lowerUpd));
  assert.ok(!lowerUpd.recorded, "control: nothing may be written for it. " + updateDump(lowerUpd));

  // The case: the same document and the same run's own date, extension upper-case.
  // BRIEFING_DOC = /\.md$/ is case-sensitive and the own-name probe's candidate
  // list is spelled lower-case, so neither reader sees it.
  const upper = makeRun(t, "g15-a3-upper-", {
    lastBriefingDate: FLOOR,
    extras: { [join("out", "briefing-" + RUN_DATE + ".MD")]: refused },
  });
  const upperUpd = runUpdate(upper);
  assertVerdictCase(upperUpd, "[upper-case .MD] the run");
  assert.ok(!upperUpd.recorded, "a refused document carrying this run's own date in its name must be read however the"
    + " extension is cased: the guard's document test is /[.]md$/ and the probe's candidate list spells the contract"
    + " name in lower case, so 'briefing-" + RUN_DATE + ".MD' is in neither reader and the run is RECORDED while"
    + " gateVerdict() refuses the very same document (" + causes + " causes)."
    + "\n  document: " + join(upper.root, "out", "briefing-" + RUN_DATE + ".MD")
    + "\n  " + updateDump(upperUpd).split("\n").join("\n  "));
  assert.equal(upperUpd.status, 2, "update-state must exit 2 on the refused document at 'briefing-" + RUN_DATE
    + ".MD'. " + updateDump(upperUpd));

  // Pinned documented behaviour, the second half of A3: a name carrying the run's
  // date and NO extension is not a Markdown document at all. The contract names
  // its document 'briefing-YYYY-MM-DD.md' and the fallback's shape test reads only
  // Markdown, so recording it is pinned here as accepted, not as a defect. If a
  // later rule widens the guard to the bare dated name, this pin is the place the
  // decision becomes visible.
  const bare = makeRun(t, "g15-a3-bare-", {
    lastBriefingDate: FLOOR,
    extras: { [join("out", "briefing-" + RUN_DATE)]: refused },
  });
  const bareUpd = runUpdate(bare);
  assertVerdictCase(bareUpd, "[no extension] the run");
  assert.equal(bareUpd.status, 0, "pinned: 'briefing-" + RUN_DATE + "' with no extension is not the contract's .md"
    + " document, so the guard reads no document and the run records (the sweep rates this variant 'not a"
    + " document'). Observed: " + updateDump(bareUpd));
  assert.ok(bareUpd.recorded, "pinned: the no-extension run records. " + updateDump(bareUpd));
});

// ===========================================================================
// A4 [LOW, fail-closed on a corrupt state] - a lastBriefingDate the guard cannot
// compare skips every dated document instead of reading all of them.
// ===========================================================================

test("A4 [LOW]: a malformed or future-dated lastBriefingDate must not hide a refused dated document", (t) => {
  const refused = refusedBriefing();
  const causes = refusedByVerdict(refused, "the refused fixture");
  const docDate = "2026-10-12";

  // Control: with a sane floor (2026-10-11) the same layout is refused, because
  // the document is at or after the floor and is not the run's own date.
  const sane = makeRun(t, "g15-a4-sane-", {
    lastBriefingDate: FLOOR,
    extras: { [join("out", "briefing-" + docDate + ".md")]: refused },
  });
  const saneUpd = runUpdate(sane, { date: "2026-10-13" });
  assert.equal(saneUpd.status, 2, "control: with lastBriefingDate " + FLOOR + " the refused document dated " + docDate
    + " is read. Observed: " + updateDump(saneUpd));
  assert.ok(!saneUpd.recorded, "control: nothing may be written. " + updateDump(saneUpd));

  const failures = [];
  for (const floor of ["not-a-date", "2026-13-45", "2099-01-01"]) {
    const run = makeRun(t, "g15-a4-floor-", {
      lastBriefingDate: floor,
      extras: { [join("out", "briefing-" + docDate + ".md")]: refused },
    });
    const upd = runUpdate(run, { date: "2026-10-13" });
    assertVerdictCase(upd, "[lastBriefingDate " + JSON.stringify(floor) + "] the run");
    if (upd.status !== 2 || upd.recorded) {
      failures.push(failEntry("[lastBriefingDate " + JSON.stringify(floor) + "] the run was "
        + (upd.recorded ? "RECORDED" : "not refused") + " while the refused document (" + docDate + ") is in the run's"
        + " own output directory", join(run.root, "out", "briefing-" + docDate + ".md"), upd));
    }
  }
  assert.equal(failures.length, 0, "briefingsAt() compares the document's date to the floor as strings, so a"
    + " lastBriefingDate that is not an ISO date - 'not-a-date' and '2026-13-45' both compare greater than every ISO"
    + " date - or is set in the far future ('2099-01-01') makes 'named < dateFloor' true for every document: every"
    + " dated document is skipped and a refused one is RECORDED (gateVerdict: " + causes + " causes). The guard's"
    + " purpose is fail-closed: a state date it cannot read as delivered history must not hide a dated document."
    + " " + failures.length + " of 3 corrupt-state run(s) recorded a refused document:\n\n" + failures.join("\n\n"));
});

// ===========================================================================
// A5 [LOW-MED, availability] - a FIFO at the contract name blocks update.
// ===========================================================================

test("A5 [LOW-MED]: a FIFO at the run's own contract name must not hang update", (t) => {
  if (!MKFIFO) {
    t.skip("mkfifo is not available on this host");
    return;
  }
  const refused = refusedBriefing();
  refusedByVerdict(refused, "the refused fixture");

  // Control: a FIFO at an UNDATED name is rejected by the fallback's file-type
  // test (statSync().isFile() is false), so the run reaches a verdict quickly.
  const notesFifo = makeRun(t, "g15-a5-notes-", {
    lastBriefingDate: FLOOR,
    extras: { [join("out", "notes.md")]: { fifo: true } },
  });
  const notesUpd = runUpdate(notesFifo, { timeout: 5000 });
  assert.ok(!notesUpd.hung, "control: a FIFO named notes.md must not hang the fallback's file-type test. "
    + updateDump(notesUpd));
  assert.equal(notesUpd.status, 0, "control: with only an unreadable FIFO in the run's directory the guard reads no"
    + " document and records. Observed: " + updateDump(notesUpd));

  // The case: a FIFO AT THE CONTRACT NAME. The own-name probe's readsAsBriefing()
  // calls readFileSync() with no file-type guard, so open() blocks until a writer
  // appears - forever - and update never reaches its verdict.
  const fifo = makeRun(t, "g15-a5-name-", {
    lastBriefingDate: FLOOR,
    extras: { [join("out", "briefing-" + RUN_DATE + ".md")]: { fifo: true } },
  });
  const upd = runUpdate(fifo, { timeout: 4000 });
  assert.ok(!upd.hung, "update-state must reach a verdict on a FIFO at the run's contract name instead of blocking:"
    + " the own-name probe reads its candidate with readFileSync() and no file-type test, while the fallback tests"
    + " statSync().isFile() first (the same FIFO under an undated name is rejected in milliseconds - the control"
    + " above). A blocked update wedges the documented Step-6 '&&' chain with no state and no artifact."
    + "\n  FIFO: " + join(fifo.root, "out", "briefing-" + RUN_DATE + ".md")
    + "\n  " + updateDump(upd).split("\n").join("\n  "));
  assert.ok(upd.status === 0 || upd.status === 2, "the bounded invocation must still return a guard verdict (exit 0 or"
    + " 2), not an error or a null status. " + updateDump(upd));
});

// ===========================================================================
// A6 [LOW, rule gap] - a refused document moved into a subdirectory AND renamed
// carries no run date, so neither reader sees it.
// ===========================================================================

test("A6 [LOW]: a refused document moved into a subdirectory and renamed must still be read", (t) => {
  const refused = refusedBriefing();
  const causes = refusedByVerdict(refused, "the refused fixture");

  // Control: the same document renamed notes.md at the TOP level is read by the
  // fallback (F11-3) and refuses the run.
  const renamed = makeRun(t, "g15-a6-renamed-", {
    lastBriefingDate: FLOOR,
    extras: { [join("out", "notes.md")]: refused },
  });
  const renamedUpd = runUpdate(renamed);
  assert.equal(renamedUpd.status, 2, "control: the refused briefing renamed notes.md at the top level of the run's own"
    + " directory is read. Observed: " + updateDump(renamedUpd));
  assert.ok(!renamedUpd.recorded, "control: nothing may be written for it. " + updateDump(renamedUpd));

  const cases = [
    { name: "moved into $OUT/archive/ and renamed", rel: join("out", "archive", "notes.md") },
    { name: "moved two levels down and renamed", rel: join("out", "moved", "deeper", "renamed.md") },
  ];
  const failures = [];
  for (const c of cases) {
    const run = makeRun(t, "g15-a6-moved-", { lastBriefingDate: FLOOR, extras: { [c.rel]: refused } });
    const upd = runUpdate(run);
    assertVerdictCase(upd, "[" + c.name + "] the run");
    if (upd.status !== 2 || upd.recorded) {
      failures.push(failEntry("[" + c.name + "] the run was " + (upd.recorded ? "RECORDED" : "not refused")
        + " although a refused briefing-shaped document is inside the run's own output directory",
        join(run.root, c.rel), upd));
    }
  }
  assert.equal(failures.length, 0, "clause 1 identifies the run's own document by a date in its name and clause 2's"
    + " fallback walks the run's own directories only at their top level, so the compound move AND rename escape -"
    + " the F14-1 shape after one more step - is read by nothing and the run is RECORDED while gateVerdict() refuses"
    + " the document (" + causes + " causes). " + failures.length + " of " + cases.length + " case(s) recorded a"
    + " refused run:\n\n" + failures.join("\n\n"));
});
