// Hardening 2026-10-11 - independent test design, F14 batch (findings-driven).
//
// Revision under test: 1742a22 (branch harden/2026-10-11). The suite is 480
// pass / 0 fail at that revision. Every test below states the property the fix
// must deliver and is written to FAIL where that property does not hold.
//
//   F14-1 [MEDIUM, fail-open regression] the run's OWN refused document moved
//          into a SUBDIRECTORY of its own output directory is never read
//          (briefingCandidates() searches the run's directories and their
//          siblings; the fallback reads only the top level), so the run is
//          RECORDED (exit 0) where 33c3247 refused it. Property: a document
//          carrying the run's own date, anywhere inside the run's own directory,
//          is the run's own document and its refusal must stop the record.
//   F14-2 [MEDIUM, fail-open regression] a refused document dated for neither
//          the run date nor lastBriefingDate is invisible, so it records when
//          lastBriefingDate is stale, when there is no lastBriefingDate, and
//          when --date is omitted. Property: a dated document that the state
//          cannot account for as delivered history (its date is at or after
//          lastBriefingDate, or no state records a delivery at all) is the
//          run's own document and must not be recorded.
//   F14-3 [LOW, fail-open] isBriefingDocument() identifies a document by its
//          title through titleHeading(), whose contentLine() normalises at most
//          three columns, so a refused document whose TITLE and section headings
//          all sit in four or more columns is not identified by either of the
//          guard's shared readers, while gateVerdict() refuses it for the
//          indented structure. The indentation is not itself a gate refusal, and
//          neither is an ABSENT title: measured, a clean document with its H1
//          removed gives ZERO gate causes and the same refused fixture keeps its
//          single cause with and without its H1 (fix round 10, probe
//          `.hardening/fix-round-10-impl/probe-gate-title2.out`). Property: the
//          guard must read the run's own refused document in every such shape -
//          the indented-title one through its own title reader, the title-less
//          one through its section-heading count - and its refusal must govern
//          the record.
//   F-23-1 [MEDIUM, fail-open] the same test, one revision later: the title-less
//          half of the branch counted only headings that NAME a contract section
//          (contractSections >= 3), so a refused document with its H1 removed
//          AND its headings rewritten out of the contract vocabulary carried
//          none of them and was RECORDED - measured at 0f50018, exit 0 with
//          lastBriefingDate advanced, against exit 2 for the same document with
//          its H1. The two cases the fix adds put the boundary INSIDE the pin:
//          both are refused documents whose H1 is gone and which carry 0 and 2
//          recognised section names over 7 section headings, and the pin asserts
//          that shape before the run. Measured: this file at 0f50018 gives
//          F14-3 8 pass / 1 fail (2 of 4 cases recorded a refused run); at the
//          fix it gives 9 pass / 0 fail.
//   F14-5 [LOW, escape] the fallback tests entry.isFile(), which is false for a
//          symlink, while the own-name probe reads through readFileSync and
//          follows it: the same target with the same content has two answers by
//          name. Property: the two readers agree.
//   ADJ-V1 [LOW-MED, residual], F13-1 [narrowed]: the two-name scope and the
//          verdicts the stated rule implies, pinned so a later fix cannot move
//          them silently.
//
// Every assertion executes the real CLI and reads the artefact it may have
// produced (exit code, the state file bytes), never a mock and never an exit
// code alone. Scratch directories come from tests/helpers.mjs tempDir()
// (os.tmpdir()), so update-state.mjs never walks a system temp parent.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, symlinkSync, utimesSync } from "node:fs";
import { dirname, join } from "node:path";
import { SKILL_ROOT, runScript, tempDir, writeJson, writeText } from "./helpers.mjs";
import { state } from "./fixtures.mjs";
import { gateVerdict, readHeading } from "../scripts/lib/sections.mjs";

const RUN_DATE = "2026-10-11";
const NEXT_DATE = "2026-10-12";
const DELIVERED_DATE = "2026-09-29"; // fixtures.mjs state() default lastBriefingDate
const BASE = readFileSync(join(SKILL_ROOT, "examples", "sample-briefing.md"), "utf8");

// ---------------------------------------------------------------------------
// Fixtures and helpers
// ---------------------------------------------------------------------------

/**
 * A briefing BOTH gates refuse, on a rule the whole gate verdict carries: the
 * outlet is cited with m.gmw.cn while its Sources line points at
 * totally.example. The same mutation hardening-2026-10-11-critical.test.mjs and
 * the site batch use as their refused fixture.
 */
function refusedBriefing() {
  let text = BASE.split("EXAMPLE TECH").join("光明网");
  text = text.split("https://example.com/f").join("https://m.gmw.cn/story-1");
  const from = "- 光明网 - https://m.gmw.cn/story-1";
  const to = "- 光明网 - https://totally.example/other";
  assert.ok(text.includes(from), "fixture premise: the 光明网 Sources line must carry the cited host");
  return text.split(from).join(to);
}

/** Every heading line of a document indented by n columns. */
function indentHeadings(doc, n) {
  const pad = " ".repeat(n);
  return doc.split("\n").map((line) => (/^#{1,3}\s/.test(line) ? pad + line : line)).join("\n");
}

/** The same document with its H1 title line removed entirely. */
function withoutTitle(doc) {
  const lines = doc.split("\n");
  assert.match(lines[0], /^# /, "fixture premise: the first line must be the H1 title");
  return lines.slice(1).join("\n");
}

/**
 * The record guard's OWN vocabulary, recomputed here so a case can prove which
 * side of the guard's boundary its document sits on rather than assert it: the
 * "## " section headings of a document, and how many of them name a contract
 * section. Read through the same shared reader the guard and the gates use.
 */
const CONTRACT_SECTION_NAMES = new Set([
  "top stories", "今日要闻", "global", "china", "中国", "watchlist", "持续关注", "观察",
  "market snapshot", "市场快照", "coverage note", "覆盖说明", "sources", "来源",
]);

function guardShape(doc) {
  const sections = [];
  for (const line of String(doc).split(/\r?\n/)) {
    const heading = readHeading(line) || readHeading(line.replace(/^\uFEFF+/, "").replace(/^[ \t]+/, ""));
    if (heading && heading.level === 2) sections.push(heading.text);
  }
  return {
    headings: sections.length,
    contractSections: sections.filter((text) =>
      CONTRACT_SECTION_NAMES.has(text.split("/")[0].trim().toLowerCase())).length,
  };
}

/**
 * The same document with its H1 removed AND every "## " heading rewritten to a
 * heading that names no contract section, keeping the heading LEVEL and count.
 * This is the F-23-1 shape: the section half is the only evidence a title-less
 * document offers, and this one offers it in a vocabulary the guard's
 * recognised-name test did not know (the test is structural now).
 */
function withoutTitleAndSectionNames(doc, limit = Infinity) {
  let renamed = 0;
  const renamedDoc = withoutTitle(doc).split("\n").map((line) => {
    if (!/^##\s/.test(line) || renamed >= limit) return line;
    renamed++;
    return "## Prose heading " + renamed;
  }).join("\n");
  return renamedDoc;
}

/**
 * A run laid out the way the skill documents it: OUT holds the run's items,
 * state and document; STAGE holds the run-start mark. extras maps a path
 * relative to the run root to its text, or to {symlink: target}.
 *
 * lastBriefingDate defaults to the fixture state's own 2026-09-29; pass
 * dropLastBriefingDate to write a v1/first-run state that records no delivery.
 * The run-start mark is the only source of a run date when --date is omitted, so
 * a case that omits --date pins its mtime to a fixed instant in the PAST. A
 * future mark is refused by update-state's own check (exit 3), which would make
 * such a case pass for a reason unrelated to the guard.
 */
const PAST = (iso) => new Date(iso);

function makeRun(t, prefix, { extras = {}, lastBriefingDate = DELIVERED_DATE, dropLastBriefingDate = false,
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
    if (spec && spec.symlink) symlinkSync(spec.symlink, p);
    else writeText(p, spec);
  }
  const before = readFileSync(statePath);
  return {
    root, out, stage, runStart, itemsPath, statePath, beforeBytes: before.length,
    recorded: () => !before.equals(readFileSync(statePath)),
  };
}

/** One update-state.mjs update; --date omitted when date is null. */
function runUpdate(run, { date = RUN_DATE } = {}) {
  const args = ["update", "--state", run.statePath, "--items", run.itemsPath, "--out", run.statePath,
    "--run-start", run.runStart];
  if (date !== null) args.push("--date", date);
  const r = runScript("update-state.mjs", args);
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
 * Fixture premise: the invocation reached the record guard's own decision. The
 * failures below are about exit 0 (recorded) against exit 2 (refused); any other
 * exit - 1 for a missing flag, 3 for the future-mark check - means the layout is
 * wrong and the case would pass for a reason unrelated to the guard.
 */
function assertVerdictCase(upd, what) {
  assert.ok(upd.status === 0 || upd.status === 2, "fixture premise: " + what + " must be decided by the record guard"
    + " (exit 0 or 2), not stopped earlier. Observed: " + updateDump(upd));
}

/** Premise: gateVerdict() refuses a document, which is what makes recording it a defect. */
function refusedByVerdict(md, what) {
  const causes = gateVerdict(md);
  assert.ok(causes.length > 0, "fixture premise: " + what + " must be refused by gateVerdict(), so a recorded run"
    + " below is a fail-open. gateVerdict returned no cause.");
  return causes.length;
}

// ===========================================================================
// F14-1 [MEDIUM, fail-open regression] - the run's OWN refused document moved
// into a SUBDIRECTORY of its own output directory is never read.
// ===========================================================================

test("F14-1 [MEDIUM]: the run's own refused document moved into a subdirectory of its output directory must not be recorded", (t) => {
  const refused = refusedBriefing();
  const causes = refusedByVerdict(refused, "the refused fixture");
  const rel = join("out", "archive", "briefing-" + RUN_DATE + ".md");

  // Control: the same document at the run's own contract name IS caught, so the
  // fixture is a refusal case on the ordinary route.
  const top = makeRun(t, "dnb-f14-own-top-", { extras: { [join("out", "briefing-" + RUN_DATE + ".md")]: refused } });
  const topUpd = runUpdate(top);
  assert.equal(topUpd.status, 2, "control: the run's own refused document at the contract name must be refused by"
    + " update-state itself (gateVerdict: " + causes + " causes). Observed: " + updateDump(topUpd));
  assert.ok(!topUpd.recorded, "control: nothing may be written for the run's own refused document. " + updateDump(topUpd));

  // The case: the run moved its own refused document down one level in its own
  // output directory. No directory the guard searches holds it by name, so the
  // fallback sees an empty top level and records the run.
  const run = makeRun(t, "dnb-f14-own-sub-", { extras: { [rel]: refused } });
  const upd = runUpdate(run);
  assert.ok(!upd.recorded, "the run's OWN refused document moved into a subdirectory of the run's own output"
    + " directory must not be recorded: it carries this run's own date, so it is the run's document wherever inside"
    + " the run's own directory it sits (F11-3 leg; 33c3247 recursed one level below dirname(--state) and refused"
    + " it; 1742a22 reads only the top level and records it). The document the run moved is the same document"
    + " (reference/output-contract.md, \"Refusals stop the record and the artifact\")."
    + "\n  document: " + join(run.root, rel) + " (gateVerdict: " + causes + " causes)"
    + "\n  " + updateDump(upd).split("\n").join("\n  "));
  assert.equal(upd.status, 2, "update-state must exit 2 on the run's own refused document moved into a"
    + " subdirectory of its output directory. " + updateDump(upd));
});

// ===========================================================================
// F14-2 [MEDIUM, fail-open regression] - the identity rule is keyed on two
// dates that come from the flags and the state, never from the document.
// ===========================================================================

test("F14-2 [MEDIUM]: a refused document the state cannot account for as delivered history must not be recorded", (t) => {
  const refused = refusedBriefing();
  const causes = refusedByVerdict(refused, "the refused fixture");

  // The run's own date is 2026-10-12 in the first two cases and the pinned
  // mark's Shanghai day (2026-10-05) in the third. The document is dated
  // 2026-10-07 (2026-10-02 in the third case): neither the run's own date nor
  // any state's date below. When the state records no delivery at all, or
  // records one the document postdates, there is no delivered history the
  // document could belong to: it is the document this run wrote, and its
  // refusal governs.
  const cases = [
    {
      name: "lastBriefingDate is stale (2026-10-05) and the document (2026-10-07) postdates it",
      opts: { lastBriefingDate: "2026-10-05" },
      date: NEXT_DATE,
    },
    {
      name: "the state records no lastBriefingDate at all (first run / v1 state)",
      opts: { dropLastBriefingDate: true },
      date: NEXT_DATE,
    },
    {
      // runDate = the mark's Shanghai day (2026-10-05); the document is dated
      // 2026-10-02, after lastBriefingDate 2026-09-29 and before the run date.
      name: "--date is omitted, so the run date comes from the run-start mark's day",
      opts: { lastBriefingDate: "2026-09-29", runStartMtime: PAST("2026-10-04T16:00:00Z") },
      date: null,
      docDate: "2026-10-02",
    },
  ];

  const failures = [];
  for (const c of cases) {
    const docDate = c.docDate ?? "2026-10-07";
    const run = makeRun(t, "dnb-f14-shift-", {
      ...c.opts,
      extras: { [join("out", "briefing-" + docDate + ".md")]: refused },
    });
    const upd = runUpdate(run, { date: c.date });
    assertVerdictCase(upd, "[" + c.name + "] the run");
    if (upd.recorded || upd.status === 0) {
      failures.push("[" + c.name + "] the run was " + (upd.recorded ? "RECORDED" : "exited 0 on")
        + " while its only briefing-shaped document is gate-refused\n  document: "
        + join(run.root, "out", "briefing-" + docDate + ".md") + " (gateVerdict: " + causes + " causes)"
        + "\n  " + updateDump(upd).split("\n").join("\n  "));
    }
  }
  assert.equal(failures.length, 0, "a refused document whose date is neither the run's own date nor the state's"
    + " lastBriefingDate is invisible to briefingCandidates(): every other dated name is taken for delivered"
    + " history, and the document's own name is never allowed to widen the set. When the state records a stale"
    + " date, no date at all, or --date is omitted, the document cannot be delivered history - nothing in the"
    + " state accounts for it - so it is the run's own document and its refusal must stop the record"
    + " (reference/output-contract.md: \"the document the run moved, renamed or re-dated is [read], so the"
    + " escape stays closed\"). " + failures.length + " of " + cases.length + " invocation(s) recorded a refused"
    + " run:\n\n" + failures.join("\n\n"));
});

// ===========================================================================
// F14-3 [LOW, fail-open] - a refused document whose TITLE and section headings
// all sit in four or more columns blinds isBriefingDocument(). The indentation
// is not a gate refusal, and neither is an absent title: measured, a clean
// document with its H1 removed gives ZERO gate causes, and this fixture keeps
// its one sources-url-mismatch cause with and without its H1 (fix round 10,
// .hardening/fix-round-10-impl/probe-gate-title2.out). What the gates refuse in
// the indented shape is the document's own structure sitting in a code block.
// ===========================================================================

test("F14-3 [LOW] / F-23-1 [MEDIUM]: a refused document whose title is indented four columns or absent must still be read", (t) => {
  const refused = refusedBriefing();
  const cases = [
    { name: "the title indented four columns", md: indentHeadings(refused, 4) },
    { name: "the title absent (no H1 line)", md: withoutTitle(refused) },
    // F-23-1. The two cases above are title-less documents that still carry
    // SEVEN recognised contract section names, so the shipped guard's
    // contractSections >= 3 test accepts them and the boundary this pin exists
    // for - what a title-less document must show before the guard reads it - is
    // never reached. These two reach it: the same refused document with its H1
    // removed AND its "## " headings rewritten to a vocabulary no contract
    // section name appears in. The gate verdict is unchanged in kind (both are
    // still refused) and its CAUSE is the same one the fixture has with its H1
    // (sources-url-mismatch; the title is not what any gate refuses), so the
    // guard must still read them; the shipped test counts 0 and 2 recognised
    // names and records the run (F-23-1, measured at 0f50018). Every case
    // asserts which side of the guard's boundary it is on before the run, so a
    // case cannot pass by sitting on the easy side.
    { name: "the title absent and no heading names a contract section",
      md: withoutTitleAndSectionNames(refused), boundary: { contractSections: 0, headingsAtLeast: 3 } },
    { name: "the title absent and two headings name a contract section (the third recognised name is the boundary)",
      md: withoutTitleAndSectionNames(refused, 5), boundary: { contractSections: 2, headingsAtLeast: 3 } },
  ];

  const failures = [];
  for (const c of cases) {
    const causes = refusedByVerdict(c.md, "[" + c.name + "] the document");
    if (c.boundary) {
      const shape = guardShape(c.md);
      assert.equal(shape.contractSections, c.boundary.contractSections,
        "fixture premise: [" + c.name + "] must carry exactly " + c.boundary.contractSections
        + " contract section names, so the boundary is the case and not the fixture. Observed: "
        + JSON.stringify(shape) + "\n" + c.md.slice(0, 400));
      assert.ok(shape.headings >= c.boundary.headingsAtLeast,
        "fixture premise: [" + c.name + "] must still carry at least " + c.boundary.headingsAtLeast
        + " \"## \" section headings, so it is a whole briefing with renamed headings and not a"
        + " truncated document the guard has no reason to read. Observed: " + JSON.stringify(shape));
    }
    const run = makeRun(t, "dnb-f14-title-", {
      extras: { [join("out", "briefing-" + RUN_DATE + ".md")]: c.md },
    });
    const upd = runUpdate(run);
    assertVerdictCase(upd, "[" + c.name + "] the run");
    if (upd.recorded || upd.status === 0) {
      failures.push("[" + c.name + "] the run was " + (upd.recorded ? "RECORDED" : "exited 0 on")
        + " while gateVerdict() refuses its own document (" + causes + " causes)\n  document: "
        + join(run.root, "out", "briefing-" + RUN_DATE + ".md")
        + "\n  " + updateDump(upd).split("\n").join("\n  "));
    }
  }
  assert.equal(failures.length, 0, "isBriefingDocument() identifies a document by asking the shared readers for"
    + " its title and its \"## \" section headings; each normalises at most three columns and answers null beyond"
    + " them, so a refused document whose title and structure all sit in four or more columns is not identified by"
    + " either reader, the guard reads nothing, and the run is recorded while gateVerdict() refuses the same"
    + " document for that INDENTED STRUCTURE. The indentation is not a gate refusal on its own, and neither is an"
    + " absent title: measured (fix round 10, .hardening/fix-round-10-impl/probe-gate-title2.out), a clean document"
    + " with its H1 removed gives ZERO gate causes, and this refused fixture carries the same single cause"
    + " (sources-url-mismatch) with and without its H1 - the gates do not require a title at all. What decides the"
    + " record is the guard's OWN shape test. With a title it is the title branch; a title-less document has no"
    + " title to ask, so the section headings are the only evidence there is, and while that half was read as 'how"
    + " many headings NAME a contract section' (contractSections), a refused document whose H1 is gone and whose"
    + " headings use any other words carried none of them and was RECORDED (F-23-1: measured at 0f50018, exit 0"
    + " with lastBriefingDate advanced, against exit 2 for the same document with its H1). The reading is"
    + " structural now: at least as many \"## \" section headings as a briefing carries, at least three. The"
    + " guard must not be blinded to a document the verdict function refuses. " + failures.length + " of "
    + cases.length + " case(s) recorded a refused run:\n\n" + failures.join("\n\n"));
});

// ===========================================================================
// F14-5 [LOW, escape] - the fallback skips symlinks while the own-name probe
// follows them, so one target has two answers by name.
// ===========================================================================

test("F14-5 [LOW]: a refused document reachable through a symlink answers the same as the regular file", (t) => {
  const refused = refusedBriefing();
  const causes = refusedByVerdict(refused, "the refused fixture");

  // Control 1: the refused document as a regular file named notes.md - the
  // fallback's own "renamed briefing" shape - is read and refuses the run.
  const regular = makeRun(t, "dnb-f14-symlink-file-", { extras: { [join("out", "notes.md")]: refused } });
  const regularUpd = runUpdate(regular);
  assert.equal(regularUpd.status, 2, "control: a refused briefing renamed notes.md in the run's own directory is"
    + " read by the fallback and refuses the run. Observed: " + updateDump(regularUpd));
  assert.ok(!regularUpd.recorded, "control: nothing may be written for the renamed refused briefing. " + updateDump(regularUpd));

  // Control 2: the own-name probe reads THROUGH a symlink at the contract name,
  // so the same target is refused when it is named for the run's date.
  const byName = makeRun(t, "dnb-f14-symlink-name-", {
    extras: {
      [join("out", "archive", "refused.md")]: refused,
      [join("out", "briefing-" + RUN_DATE + ".md")]: { symlink: join("archive", "refused.md") },
    },
  });
  const byNameUpd = runUpdate(byName);
  assert.equal(byNameUpd.status, 2, "control: the own-name probe must still follow a symlink at the contract name and"
    + " refuse the target. Observed: " + updateDump(byNameUpd));

  // The case: the same refused content, reachable only through a symlink with
  // the undated name the fallback exists to read. briefingsAt() tests
  // entry.isFile(), which is false for a symlink, so the document is skipped.
  const linked = makeRun(t, "dnb-f14-symlink-notes-", {
    extras: {
      [join("out", "archive", "refused.md")]: refused,
      [join("out", "notes.md")]: { symlink: join("archive", "refused.md") },
    },
  });
  const linkedUpd = runUpdate(linked);
  assert.ok(!linkedUpd.recorded, "a refused briefing reachable through a symlink named notes.md must be read exactly as"
    + " the regular file of the same name and content is: briefingsAt() skips every symbolic link (entry.isFile() is"
    + " false for one) while the own-name probe reads through readFileSync and follows it, so one target has two"
    + " answers by name. The guard must not be blinded by a link."
    + "\n  symlink: " + join(linked.root, "out", "notes.md") + " -> " + join("archive", "refused.md")
    + " (gateVerdict: " + causes + " causes)"
    + "\n  " + updateDump(linkedUpd).split("\n").join("\n  "));
  assert.equal(linkedUpd.status, 2, "update-state must exit 2 on the refused document reached through the symlink."
    + " " + updateDump(linkedUpd));
});

// ===========================================================================
// ADJ-V1 [LOW-MED] - a dated refused document whose date is neither the run
// date nor lastBriefingDate, but which is AFTER lastBriefingDate, cannot be
// delivered history. Same scope predicate as F14-2, distinct layout: the
// document sits strictly between the state's date and the run's date.
// ===========================================================================

test("ADJ-V1 [LOW-MED]: a refused document dated after lastBriefingDate is not accounted for as delivered history and must not be recorded", (t) => {
  const refused = refusedBriefing();
  const causes = refusedByVerdict(refused, "the refused fixture");
  const docDate = "2026-10-05"; // after lastBriefingDate 2026-09-29, before the run date

  const cases = [
    { name: "--date 2026-10-11 is given", date: RUN_DATE },
    { name: "--date is omitted and the run date comes from the run-start mark's day", date: null,
      opts: { runStartMtime: PAST("2026-10-10T16:00:00Z") } }, // runDate = 2026-10-11 Shanghai
  ];

  const failures = [];
  for (const c of cases) {
    const run = makeRun(t, "dnb-adjv1-", {
      lastBriefingDate: DELIVERED_DATE,
      extras: { [join("out", "briefing-" + docDate + ".md")]: refused },
      ...(c.opts ?? {}),
    });
    const upd = runUpdate(run, { date: c.date });
    assertVerdictCase(upd, "[" + c.name + "] the run");
    if (upd.recorded || upd.status === 0) {
      failures.push("[" + c.name + "] the run was " + (upd.recorded ? "RECORDED" : "exited 0 on")
        + " while its only briefing-shaped document is gate-refused and postdates the state's lastBriefingDate\n"
        + "  document: " + join(run.root, "out", "briefing-" + docDate + ".md") + " (gateVerdict: " + causes + " causes)"
        + "\n  lastBriefingDate: " + DELIVERED_DATE + " - the document (" + docDate + ") is AFTER it, so the state"
        + " itself rules out an earlier run the state already records"
        + "\n  " + updateDump(upd).split("\n").join("\n  "));
    }
  }
  assert.equal(failures.length, 0, "a dated document the state cannot account for as delivered history must be read:"
    + " its date is after lastBriefingDate, so no earlier run the state records can own it. The adjudication records"
    + " this residual (ADJ-V1) and recommends admitting a dated name at or after lastBriefingDate beside the two exact"
    + " dates; F14-2 above is the same scope predicate. " + failures.length + " of " + cases.length + " invocation(s)"
    + " recorded a refused run:\n\n" + failures.join("\n\n"));
});

// ===========================================================================
// F13-1 [narrowed] - pins for the rule the orchestrator stated: a refused
// document is read when its date matches the run's own date, OR when it matches
// lastBriefingDate PROVIDED no document exists for the run's own date. The
// documented production route (own document for the run date present) must keep
// recording.
// ===========================================================================

test("F13-1 pin: the run's own document for the run date keeps the clean run recording beside a refused delivered briefing", (t) => {
  const refused = refusedBriefing();
  refusedByVerdict(refused, "the refused delivered briefing");

  // The documented production shape: the state delivers 2026-10-11, the real
  // refused briefing-2026-10-11.md sits in $OUT, and the run writes its own
  // clean briefing-2026-10-12.md. The orchestrator established this route
  // records with exit 0; the own-name probe short-circuits before the fallback.
  const run = makeRun(t, "dnb-f13-own-present-", {
    lastBriefingDate: RUN_DATE,
    extras: {
      [join("out", "briefing-" + RUN_DATE + ".md")]: refused,
      [join("out", "briefing-" + NEXT_DATE + ".md")]: BASE,
    },
  });
  const upd = runUpdate(run, { date: NEXT_DATE });
  assert.equal(upd.status, 0, "the documented route must keep recording: the run's own clean document exists for the"
    + " run's own date, so the delivered briefing beside it is never ruled on. Observed: " + updateDump(upd));
  assert.ok(upd.recorded, "the documented route must still record the run. " + updateDump(upd));
});

test("F13-1 pin: with no document for the run's own date the state's delivered document is read", (t) => {
  const refused = refusedBriefing();
  refusedByVerdict(refused, "the refused fixture");

  // The rule the orchestrator stated, first arm: the refused document carries
  // lastBriefingDate while no document exists for the run's own date, so the
  // fallback reads it and the run is refused. This is the layout the sweep
  // shows the production $OUT reaching (reattack2: blamed=briefing-2026-10-11.md).
  const run = makeRun(t, "dnb-f13-delivered-", {
    lastBriefingDate: DELIVERED_DATE,
    extras: { [join("out", "briefing-" + DELIVERED_DATE + ".md")]: refused },
  });
  const upd = runUpdate(run);
  assert.equal(upd.status, 2, "with no document for the run's own date, a refused document carrying the state's"
    + " lastBriefingDate must be read under the stated rule. Observed: " + updateDump(upd));
  assert.ok(!upd.recorded, "the run must not be recorded when the state's delivered document is refused. "
    + "Note: reference/output-contract.md:662-665 says a run whose directories carry no briefing is recorded as it"
    + " always was; the stated rule narrows that claim to a document for either date. "
    + updateDump(upd));
});

test("F13-1 pin: the sweep's renamed-notes case - the delivered document is not read once the run's own clean document is read", (t) => {
  const refused = refusedBriefing();
  refusedByVerdict(refused, "the refused fixture");

  // The rule's second arm: the run's own clean briefing was renamed to notes.md
  // (no date, so the fallback reads it), and no document exists under the run's
  // own date. Under the stated rule the delivered document is read too, so the
  // run is refused - the same verdict the sweep records (clean_run_renamed_notes
  // exit=2, blamed=briefing-2026-10-11.md in the production $OUT).
  const run = makeRun(t, "dnb-f13-renamed-", {
    lastBriefingDate: DELIVERED_DATE,
    extras: {
      [join("out", "notes.md")]: BASE,
      [join("out", "briefing-" + DELIVERED_DATE + ".md")]: refused,
    },
  });
  const upd = runUpdate(run);
  assert.equal(upd.status, 2, "with the run's own clean document renamed and no document for the run's own date, the"
    + " stated rule still reads the state's delivered document. Observed: " + updateDump(upd));
  assert.ok(!upd.recorded, "per the stated rule nothing is written. " + updateDump(upd));

  // The other half of the sweep's pair: the renamed clean document with no
  // delivered document at all is the run's own and is recorded.
  const alone = makeRun(t, "dnb-f13-renamed-alone-", { extras: { [join("out", "notes.md")]: BASE } });
  const aloneUpd = runUpdate(alone);
  assert.equal(aloneUpd.status, 0, "a clean renamed briefing with nothing else in the directory must be recorded:"
    + " the fallback reads an undated name, and the shape test is what keeps the guard off other Markdown."
    + " Observed: " + updateDump(aloneUpd));
  assert.ok(aloneUpd.recorded, "the clean renamed briefing must still be recorded. " + updateDump(aloneUpd));
});

test("F13-1 pin: a refused neighbour dated for neither date does not veto, and an empty directory records", (t) => {
  const refused = refusedBriefing();
  refusedByVerdict(refused, "the refused fixture");

  // The current F13-1 test's layout: state 2026-09-29, run date 2026-10-11, a
  // refused briefing dated 2026-09-10 - neither date - so the fallback skips
  // it. This is the "unrelated delivered history" arm, pinned explicitly.
  const unrelated = makeRun(t, "dnb-f13-unrelated-", {
    extras: { [join("out", "briefing-2026-09-10.md")]: refused },
  });
  const unrelatedUpd = runUpdate(unrelated);
  assert.equal(unrelatedUpd.status, 0, "a refused document dated for neither the run's own date nor lastBriefingDate"
    + " is delivered history and must not veto the run. Observed: " + updateDump(unrelatedUpd));
  assert.ok(unrelatedUpd.recorded, "the clean run must still be recorded beside unrelated delivered history. "
    + updateDump(unrelatedUpd));

  // No briefing-shaped document at all: recorded, as the contract says.
  const empty = makeRun(t, "dnb-f13-empty-", {});
  const emptyUpd = runUpdate(empty);
  assert.equal(emptyUpd.status, 0, "a run whose directory carries no briefing is recorded as it always was"
    + " (reference/output-contract.md). Observed: " + updateDump(emptyUpd));
  assert.ok(emptyUpd.recorded, "the empty run must be recorded. " + updateDump(emptyUpd));
});

// ===========================================================================
// ROUND 18, ITEM 2 (sweep 30) - THE DATE FLOOR'S OWN DATA, TIGHTENED.
//
// Four narrowings of the guard's date machinery left the WHOLE 549-test suite
// GREEN (each run sequentially on its own copy; raw TAP
// .hardening/fix-round-18/log/, table in .hardening/batches/fix-round-18-report.md):
// isCalendarDate()'s month bound, its day bound, its leap rule, and
// usableDateFloor()'s comparison. Each tightening is FAIL-CLOSED: the state's
// floor reads as ABSENT, so the guard reads MORE dated documents and refuses
// more runs - none of them can RECORD a refused document, which is what makes
// them a different direction from SA-30-1's Set narrowing. NO shipped revision
// is red on any of them - the date machinery is correct at this revision and on
// the unfixed 7e166cb tree - so each case below FREEZES A PROPERTY rather than
// detecting a defect that shipped, and must not be read as evidence that one
// did. They are pinned here anyway, in the style of RATIFIED FLOOR / RATIFIED
// TITLED THRESHOLD: on the shipped
// revision a refused delivered-history document BELOW the floor is not
// ruled on (F13-1) and the run RECORDS, and each case is RED under its
// tightening (the floor reads as absent, the same document is read and the run
// is refused). Every date is in the past relative to the host clock and every
// run-start mark is pinned to its own run date: a future mark is refused by
// update-state's own check (exit 3), and so is a state whose lastBriefingAt
// sits after the mark - which is why each case writes the state through
// `extras` with a lastBriefingAt inside its own coverage window rather than
// relying on fixtures.mjs's default 2026-09-29.
// ===========================================================================

const ROUND18_FLOOR_CASES = [
  { tag: "CAL-MONTH", prefix: "dnb-r18-cal-month-", floor: "2025-12-01", runDate: "2025-12-02",
    history: "briefing-2025-11-30.md", label: "a DECEMBER lastBriefingDate",
    mutation: "isCalendarDate()'s month bound tightened from \"month > 12\" to \"month > 11\", so every December date reads as NOT a date" },
  { tag: "CAL-DAY1", prefix: "dnb-r18-cal-day-", floor: "2026-10-01", runDate: "2026-10-02",
    history: "briefing-2026-09-30.md", label: "a lastBriefingDate on the 1st of the month",
    mutation: "its day bound tightened from \"day < 1\" to \"day < 2\", so the 1st reads as NOT a date" },
  { tag: "CAL-LEAP", prefix: "dnb-r18-cal-leap-", floor: "2024-02-29", runDate: "2024-03-01",
    history: "briefing-2024-02-28.md", label: "a 29 February lastBriefingDate",
    mutation: "its leap rule removed (February fixed at 28), so 29 February reads as NOT a date" },
  { tag: "FLOOR-EQ-RUN", prefix: "dnb-r18-floor-eq-", floor: "2026-10-11", runDate: "2026-10-11",
    history: "briefing-2026-10-10.md", label: "a lastBriefingDate EQUAL to the run date",
    mutation: "usableDateFloor()'s comparison tightened from \"value > runDate\" to \">=\", so a floor equal to the run date is treated as absent" },
];

for (const c of ROUND18_FLOOR_CASES) {
  test("ROUND18-" + c.tag + " [boundary]: a refused delivered-history document below " + c.label + " is not ruled on, so the run records", (t) => {
    const history = refusedBriefing();
    refusedByVerdict(history, "the refused fixture");
    const run = makeRun(t, c.prefix, {
      lastBriefingDate: c.floor,
      runStartMtime: PAST(c.runDate + "T00:30:00Z"),
      extras: {
        [join("out", "briefing-state.json")]: JSON.stringify(state({ lastBriefingDate: c.floor,
          lastBriefingAt: c.floor + "T00:00:00.000Z" }), null, 2) + "\n",
        [join("out", c.history)]: history,
      },
    });
    const upd = runUpdate(run, { date: c.runDate });
    assertVerdictCase(upd, "[" + c.tag + "] the run");
    const bad = [];
    if (upd.status !== 0) bad.push("exit " + upd.status + " (expected 0)");
    if (!upd.recorded) bad.push("the state file was NOT written");
    const last = JSON.parse(readFileSync(run.statePath, "utf8")).lastBriefingDate;
    if (last !== c.runDate) bad.push("lastBriefingDate is " + last + ", expected " + c.runDate);
    assert.equal(bad.length, 0, "ROUND18-" + c.tag + ": the state's floor is the boundary that keeps an earlier run's"
      + " delivered history out of this run's scope (F13-1): the refused document " + c.history + " is dated strictly"
      + " before it, so it is NOT a candidate and the run RECORDS. The uncaught narrowing here is " + c.mutation
      + ", which the whole 549-test suite did not catch."
      + "\n" + (bad.join("; ") || "recorded as expected") + "\n  " + updateDump(upd).split("\n").join("\n  "));
  });
}

// ===========================================================================
// ROUND 19 (sweep 31, F31-3) - usableDateFloor()'s CALENDAR PRECONDITION, for a
// malformed floor that sorts BELOW the run date.
//
// usableDateFloor() (update-state.mjs:702-706) is
//
//     if (!isCalendarDate(value)) return null;
//     if (isCalendarDate(runDate) && value > runDate) return null;
//     return value;
//
// The ROUND18-FLOOR-EQ-RUN case above exercises the SECOND line's EQUALITY
// boundary, not a floor above the run date: its fixture sets floor = runDate =
// "2026-10-11" (ROUND18_FLOOR_CASES above), and there is NO fixture in that
// table whose floor sorts ABOVE its run date. The case is RED exactly under
// the tightening "value > runDate" -> "value >= runDate" (measured, raw TAP
// .hardening/adversarial/sweep32/log/FLOOR-ge-run.tap: 580 tests, 579 pass,
// 1 fail, red = ROUND18-FLOOR-EQ-RUN ONLY), which is the run the case's own
// mutation field names.
//
// The FIRST line had no pin for the opposite side - a floor that is not a
// calendar date yet sorts BELOW the run date, so the future check passes it
// through. Removing that line left the whole 571-test suite GREEN (measured,
// .hardening/fix-round-19/log/) and turns the malformed floor into a real one:
// a refused document dated below it ("2026-02-30" > "2026-01-15" as strings) is
// then stepped over by briefingCandidates()'s floor skip (:612-614) and the run
// RECORDS - the A4 fail-open the guard exists to close, reached from the
// BELOW-run-date side of the same comparison.
//
// NO shipped revision is red here: the guard is correct at this revision, so
// this is a FROZEN NARROWING TRIPWIRE in the style of RATIFIED FLOOR /
// ROUND18-CAL-*, and it must not be read as evidence that a defect once
// shipped. It is green on the unfixed 7e166cb tree as well.
// ===========================================================================
test("ROUND19-FLOOR-MALFORMED [MEDIUM, coverage]: a state whose lastBriefingDate is not a calendar date must not hide a refused document dated below it", (t) => {
  const runDate = "2026-10-12";
  const floor = "2026-02-30"; // 2026 is not a leap year: February has 28 days
  const history = "briefing-2026-01-15.md";
  const doc = refusedBriefing();
  refusedByVerdict(doc, "the refused fixture");
  // The platform's own ISO parser is the independent check: a REAL calendar date
  // round-trips through it, and an impossible one rolls over.
  const isoDay = (s) => new Date(s + "T00:00:00Z").toISOString().slice(0, 10);
  assert.notEqual(isoDay(floor), floor, "fixture premise: " + floor + " must NOT be a calendar date, so"
    + " usableDateFloor()'s first line is the one that has to reject it (the platform's parser rolls it over to " + isoDay(floor) + ")");
  assert.equal(isoDay(runDate), runDate, "fixture premise: the run date " + runDate
    + " must be a real calendar date, so the second line's comparison is asked a question it can answer");
  assert.ok("2026-01-15" < floor && floor < runDate, "fixture premise: the malformed floor must sort ABOVE the"
    + " document's own date (" + history + " -> 2026-01-15) and BELOW the run date (" + runDate + ") as STRINGS - the"
    + " side of the comparison the A4 pin does not reach, because the future check \"value > runDate\" never fires for it");
  const run = makeRun(t, "dnb-r19-floor-malformed-", {
    lastBriefingDate: floor,
    runStartMtime: PAST(runDate + "T00:30:00Z"),
    extras: {
      [join("out", "briefing-state.json")]: JSON.stringify(state({ lastBriefingDate: floor,
        lastBriefingAt: "2026-02-28T00:00:00.000Z" }), null, 2) + "\n",
      [join("out", history)]: doc,
    },
  });
  const upd = runUpdate(run, { date: runDate });
  assertVerdictCase(upd, "[malformed floor] the run");
  const bad = [];
  if (upd.status !== 2) bad.push("exit " + upd.status + " (expected 2)");
  if (upd.recorded) bad.push("the state file was WRITTEN");
  if (!upd.stderr.includes(history)) bad.push("the refusal did not name " + history
    + " as the document the guard read");
  assert.equal(bad.length, 0, "ROUND19-FLOOR-MALFORMED: brief's lastBriefingDate is \"" + floor + "\", which is not a"
    + " calendar date, so usableDateFloor() (update-state.mjs:702-706) must reject it and return null - \"a floor the"
    + " guard cannot mean must not hide a document\" (A4). With the floor absent the refused document " + history
    + " is dated below no accounted-for delivery and MUST be read and refused. Removing the first line of"
    + " usableDateFloor() instead accepts the malformed floor, the skip named < dateFloor (:612-614) fires, and the run"
    + " RECORDS the refused document (exit 0, lastBriefingDate advanced). MEASURED: the whole 571-test suite was GREEN"
    + " under that removal before this pin."
    + "\n" + (bad.join("; ") || "refused as expected") + "\n  " + updateDump(upd).split("\n").join("\n  "));
});

