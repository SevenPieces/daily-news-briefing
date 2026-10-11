// Hardening 2026-10-11 - independent test design, F13 batch (findings-driven).
//
// Revision under test: 2d4742b (branch harden/2026-10-11). The unit suite is
// 474 pass / 0 fail at that revision; every test below states the property the
// fix must deliver and is written to fail where that property does not hold.
//
//   F13-2 [MEDIUM] scripts/update-state.mjs isBriefingDocument() still tests the
//          SECTION half of the briefing predicate with the private /^##\s+\S/
//          pattern while the title half asks the shared titleHeading(): an
//          indented-heading document is therefore NOT seen as a briefing, the
//          guard reads nothing, and a gate-REFUSED briefing is RECORDED (exit 0,
//          state changed) while render-html still refuses it. The other
//          direction - a clean indented-heading document, which both gates
//          ACCEPT (they read an indented heading at its indent and filter the
//          indented-heading kind) - must be recorded and rendered.
//   F13-1 [MEDIUM] briefingCandidates() fallback re-reads the delivered history in
//          the run own directories, so a run with NO document for its date is
//          refused naming an earlier briefing-2026-09-10.md. The contract says a
//          run whose own document is not found is recorded, and that a
//          directory other documents are never ruled on. The run own refused
//          document must still be caught when it IS named for the date.
//   F12-3 [LOW]    a port or a trailing dot on a cited Sources URL makes
//          sameSite() read the host as unreadable, so a legal same-site URL is
//          refused.
//   F13-3 [LOW]    a refused document renamed hidden (.notes.md,
//          .briefing-<date>.md) is recorded: briefingsAt() skips hidden names.
//
// Every assertion executes the real CLI and reads the artefact it may have
// produced (exit code, the state file bytes, the HTML file on disk), never a
// mock and never an exit code alone.
//
// Scratch directories come from tests/helpers.mjs tempDir(), which uses
// os.tmpdir() = /tmp on this host: update-state.mjs TEMP_ROOT guard does not
// walk a system temp parent, so every path a case needs is a run own
// directory, exactly as the contract describes.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { SKILL_ROOT, runScript, tempDir, writeJson, writeText } from "./helpers.mjs";
import { state } from "./fixtures.mjs";

const RUN_DATE = "2026-10-11";
const BASE = readFileSync(join(SKILL_ROOT, "examples", "sample-briefing.md"), "utf8");

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

/**
 * A briefing BOTH gates refuse, on a rule the structural + gate verdict set
 * carries: the outlet is cited with m.gmw.cn while its Sources line points at
 * totally.example. tests/hardening-2026-10-11-site.test.mjs uses the same
 * mutation as its refused fixture.
 */
function refusedBriefing() {
  let text = BASE.split("EXAMPLE TECH").join("\u5149\u660e\u7f51");
  text = text.split("https://example.com/f").join("https://m.gmw.cn/story-1");
  const from = "- \u5149\u660e\u7f51 - https://m.gmw.cn/story-1";
  const to = "- \u5149\u660e\u7f51 - https://totally.example/other";
  assert.ok(text.includes(from), "fixture premise: the Sources line must carry the cited host");
  return text.split(from).join(to);
}

/** Every heading line of a document indented by two columns. */
function indented(doc) {
  return doc
    .split("\n")
    .map((line) => (/^#{1,3}\s/.test(line) ? "  " + line : line))
    .join("\n");
}

/** The same briefing with one Sources URL replaced; the anchor asserts the premise. */
function withSourceUrl(doc, from, to) {
  assert.ok(doc.includes(from), "fixture premise: the Sources URL anchor must be present: " + from);
  return doc.split(from).join(to);
}

/** One document through both gates; the gates convention is 0 = accept. */
function gatePair(t, md, name) {
  const path = writeText(join(tempDir(t, "dnb-f13-gates-"), name), md);
  const dv = runScript("check-diversity.mjs", [path]);
  const cp = runScript("check-provenance.mjs", [path]);
  return { path, dv, cp, text: dv.stdout + dv.stderr + cp.stdout + cp.stderr };
}

const accepted = (r) => r.dv.status === 0 && r.cp.status === 0;
const gateDump = (r) => "check-diversity exit " + r.dv.status + ", check-provenance exit " + r.cp.status
  + "\n" + r.text.trim();

/**
 * The documented Step-6 run layout: --items and --state live in OUT, the
 * run-start mark lives in STAGE, and extras are written at paths relative to the
 * run root (so "out/notes.md" is directly inside OUT).
 */
function makeRun(t, prefix, extras = {}) {
  const root = tempDir(t, prefix);
  const out = join(root, "out");
  const stage = join(root, "stage");
  mkdirSync(out, { recursive: true });
  mkdirSync(stage, { recursive: true });
  const runStart = writeText(join(stage, ".run-start"), "");
  const itemsPath = join(out, ".items.json");
  const statePath = join(out, "briefing-state.json");
  writeJson(statePath, state({}));
  for (const [rel, text] of Object.entries(extras)) {
    const p = join(root, rel);
    mkdirSync(join(p, ".."), { recursive: true });
    writeText(p, text);
  }
  const before = readFileSync(statePath);
  return {
    root, out, stage, runStart, itemsPath, statePath,
    dateDoc: join(out, "briefing-" + RUN_DATE + ".md"),
    htmlPath: join(out, "briefing-" + RUN_DATE + ".html"),
    beforeBytes: before.length,
    recorded: () => !before.equals(readFileSync(statePath)),
  };
}

/** One update-state.mjs update over a laid-out run; the CLI own argv shape. */
function runUpdate(run, { date = RUN_DATE } = {}) {
  const r = runScript("update-state.mjs", ["update", "--state", run.statePath, "--items", run.itemsPath,
    "--out", run.statePath, "--date", date, "--run-start", run.runStart]);
  const bytes = readFileSync(run.statePath).length;
  return {
    status: r.status, stderr: r.stderr, stdout: r.stdout,
    recorded: run.recorded(), bytesBefore: run.beforeBytes, bytesAfter: bytes,
  };
}

function updateDump(r) {
  return "update-state exit " + r.status + " | state bytes " + r.bytesBefore + " -> " + r.bytesAfter
    + " | recorded: " + r.recorded + "\n  stderr: "
    + r.stderr.trim().split("\n").slice(0, 3).join("\n  ");
}

/** The documented Update step: md-to-items.mjs writes --items for the run. */
function buildItems(run, docPath) {
  const r = runScript("md-to-items.mjs", [docPath, "--out", run.itemsPath]);
  if (r.status !== 0) writeJson(run.itemsPath, []);
  return r;
}

/** render-html own verdict on a document, writing where the contract names. */
function renderDoc(docPath, outPath) {
  const r = runScript("render-html.mjs", [docPath, "--out", outPath]);
  return { status: r.status, stderr: r.stderr, htmlPresent: existsSync(outPath) };
}

const emptyItems = (run) => writeJson(run.itemsPath, []);

// ===========================================================================
// F13-2 [MEDIUM] - the section half of the briefing predicate is a private
// pattern. A gate-REFUSED indented-heading briefing must not be recorded;
// a gate-CLEAN indented-heading briefing must be recorded and rendered.
// ===========================================================================

test("F13-2 [MEDIUM]: a gate-refused briefing with two-column-indented ## / ### headings must not be recorded", (t) => {
  const refused = indented(refusedBriefing());

  const gates = gatePair(t, refused, "F13-2-refused-premise.md");
  assert.ok(!accepted(gates), "fixture premise: the indented refused document must be refused by the gates, or recorded below would be legal. Observed:\n" + gateDump(gates));

  // The run own document, at the contract own name for this run, in the
  // run own output directory: this is the document update-state must rule on.
  const run = makeRun(t, "dnb-f13-indent-refused-", { ["out/briefing-" + RUN_DATE + ".md"]: refused });
  buildItems(run, run.dateDoc);
  const upd = runUpdate(run);

  // render-html publishes the deliverable name for this source document and
  // refuses the same document: the two consumers must agree on one verdict.
  const rendered = renderDoc(run.dateDoc, run.htmlPath);
  assert.equal(rendered.status, 2, "fixture premise: render-html must refuse this refused document, which is what"
    + " makes update-state recorded it a contradiction. Observed render-html exit " + rendered.status
    + "\n  stderr: " + rendered.stderr.trim().split("\n").slice(0, 2).join("\n  "));
  assert.ok(!rendered.htmlPresent, "fixture premise: render-html must not write the refused deliverable");

  assert.ok(!upd.recorded, "a briefing the gates AND render-html refuse must not be RECORDED because its ## / ###"
    + " headings are indented two columns. update-state.mjs isBriefingDocument() tests the section half with the"
    + " private /^##\\s+\\S/ pattern while the title half asks the shared titleHeading(), so the document is not seen"
    + " as the run briefing at all, the guard reads nothing, and the run is appended. Observed:\n" + updateDump(upd));
  assert.equal(upd.status, 2, "update-state must exit 2 and write nothing for a refused document: " + updateDump(upd));
});

test("F13-2 boundary: a gate-clean briefing with two-column-indented ## / ### headings is recorded and rendered", (t) => {
  const clean = indented(BASE);

  const gates = gatePair(t, clean, "F13-2-clean-premise.md");
  assert.ok(accepted(gates), "fixture premise: the indented example must be contract-clean to both gates - they read"
    + " an indented heading at its indent (each filters the indented-heading kind). Observed:\n" + gateDump(gates));

  const run = makeRun(t, "dnb-f13-indent-clean-", { ["out/briefing-" + RUN_DATE + ".md"]: clean });
  buildItems(run, run.dateDoc);
  const upd = runUpdate(run);
  assert.equal(upd.status, 0, "a gate-clean run must be recorded whatever the columns its headings sit in: "
    + updateDump(upd));
  assert.ok(upd.recorded, "a gate-clean indented-heading briefing at the run own name must be RECORDED: "
    + updateDump(upd));

  const rendered = renderDoc(run.dateDoc, run.htmlPath);
  assert.equal(rendered.status, 0, "the deliverable " + run.htmlPath + " must be written for a clean run; render-html"
    + " exit " + rendered.status + "\n  stderr: " + rendered.stderr.trim().split("\n").slice(0, 2).join("\n  "));
  assert.ok(rendered.htmlPresent, "the deliverable " + run.htmlPath + " must exist");
});

// ===========================================================================
// F13-1 [MEDIUM] - briefingCandidates() fallback re-reads delivered history.
// A run with no document for its own date must be recorded even when its own
// directory holds an earlier, refused briefing; the run own refused document
// named for the date must still be caught.
// ===========================================================================

test("F13-1 [MEDIUM]: a run with no document for its date is recorded even beside a refused earlier briefing", (t) => {
  const refused = refusedBriefing();
  const gates = gatePair(t, refused, "F13-1-neighbour-premise.md");
  assert.ok(!accepted(gates), "fixture premise: the earlier briefing must be gate-refused. Observed:\n" + gateDump(gates));

  // The run own document is ABSENT by name - the documented STEP-6 invocation a
  // caller makes without one - and the earlier delivered briefing sits beside
  // --items in OUT.
  const run = makeRun(t, "dnb-f13-no-own-doc-", { ["out/briefing-2026-09-10.md"]: refused });
  emptyItems(run);
  const upd = runUpdate(run);

  assert.ok(upd.recorded, "a run with no document for its own date must be RECORDED: the guard scope is the run"
    + " own document, and a directory other documents are never ruled on (reference/output-contract.md,"
    + " Refusals stop the record and the artifact). On this revision briefingCandidates() falls back to the"
    + " briefing-shaped Markdown in the run own directories and re-reads the delivered history, so a synthetic"
    + " Step-6 update with no briefing of its own is refused naming an earlier run file. Observed:\n" + updateDump(upd));
  assert.equal(upd.status, 0, "the clean run must exit 0: " + updateDump(upd));
});

test("F13-1 boundary: the run own refused document IS still caught when it is named for the run date", (t) => {
  const refused = refusedBriefing();

  const run = makeRun(t, "dnb-f13-own-refused-", { ["out/briefing-" + RUN_DATE + ".md"]: refused });
  emptyItems(run);
  const upd = runUpdate(run);
  assert.equal(upd.status, 2, "the guard must still refuse a run whose OWN document is refused, so a fallback fix"
    + " cannot simply stop reading the run document. Observed:\n" + updateDump(upd));
  assert.ok(!upd.recorded, "nothing may be written for the run own refused document: " + updateDump(upd));
});

// ===========================================================================
// F12-3 [LOW] - a port or a trailing dot on a cited Sources URL refuses a legal
// same-site URL.
// ===========================================================================

test("F12-3 [LOW]: an explicit port or a trailing dot on a cited Sources URL is accepted as the same site", (t) => {
  // The example own Sources lines cite the first URL of each outlet; the same
  // host with a port, and the same host with a trailing dot, are the same site.
  const cases = [
    { name: "an explicit port on the host",
      doc: withSourceUrl(BASE, "- EXAMPLE WIRE - https://example.com/a", "- EXAMPLE WIRE - https://example.com:8443/a") },
    { name: "a trailing dot on the host",
      doc: withSourceUrl(BASE, "- EXAMPLE WIRE - https://example.com/a", "- EXAMPLE WIRE - https://example.com./a") },
  ];

  assert.ok(accepted(gatePair(t, BASE, "F12-3-baseline-premise.md")),
    "fixture premise: the unmodified example must be gate-clean");

  const failures = [];
  for (const c of cases) {
    const g = gatePair(t, c.doc, "F12-3-gate.md");
    if (accepted(g)) continue;
    failures.push("[" + c.name + "] a URL on a site this briefing cited for that outlet was REFUSED: "
      + "the Sources URL clause reads new URL(u).host, which carries :8443 and a final . into hostSuffixes(),"
      + " where isLabelOnly() rejects the host as unreadable (scripts/lib/sections.mjs sameSite()). Observed:\n"
      + gateDump(g));
  }
  assert.equal(failures.length, 0, "the Sources URL clause must accept every legible spelling of a site the briefing"
    + " cited that outlet on. " + failures.length + " of " + cases.length + " case(s) were refused:\n\n"
    + failures.join("\n\n"));
});

// ===========================================================================
// F13-3 [LOW] - a refused document renamed hidden is recorded because the
// fallback skips hidden names.
// ===========================================================================

test("F13-3 [LOW]: a refused briefing renamed hidden in the run own directory must not be recorded", (t) => {
  const refused = refusedBriefing();
  const cases = [
    { name: "renamed to .notes.md", rel: "out/.notes.md" },
    { name: "renamed to .briefing-" + RUN_DATE + ".md", rel: "out/.briefing-" + RUN_DATE + ".md" },
  ];

  const failures = [];
  for (const c of cases) {
    const run = makeRun(t, "dnb-f13-hidden-", { [c.rel]: refused });
    emptyItems(run);
    const upd = runUpdate(run);

    // The premise: the document itself is refused, and the renderer says so.
    // The render is asked for the contract's own deliverable name in the
    // document's own directory, because render-html refuses only that name: a
    // render to any other path is a preview of a draft and is written as asked
    // (reference/output-contract.md, "Refusals stop the record and the artifact").
    const docPath = join(run.root, c.rel);
    const rendered = renderDoc(docPath, join(docPath, "..", "briefing-" + RUN_DATE + ".html"));
    if (rendered.status !== 2) {
      failures.push("[" + c.name + "] premise failed: the hidden document was not refused by render-html (exit "
        + rendered.status + "), so it is not a refusal case:\n  "
        + rendered.stderr.trim().split("\n").slice(0, 2).join("\n  "));
      continue;
    }
    if (upd.recorded || upd.status === 0) {
      failures.push("[" + c.name + "] a gate-refused briefing was RECORDED because it was renamed hidden. The"
        + " contract calls a refused briefing refused however it was moved or renamed, and a hidden Markdown file"
        + " being excluded from the walk means the whole refusal is skipped.\n  doc: "
        + join(run.root, c.rel) + "\n  " + updateDump(upd).split("\n").join("\n  "));
    }
  }
  assert.equal(failures.length, 0, "a refused briefing must not become recordable by renaming it hidden. "
    + failures.length + " of " + cases.length + " hidden name(s) were recorded:\n\n" + failures.join("\n\n"));
});
