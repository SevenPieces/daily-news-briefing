// Independent test-design batch for the phase-5 re-sweep findings F9-1 to F9-4
// (.hardening/adversarial/adversarial-sweep-9.md) at revision 60ddcba.
//
// FAILING on 60ddcba for the reason each comment names (the live defects):
//   F9-1a, F9-1b  a briefing that cites outlets but has an empty or incomplete
//                 Sources list passes both gates today.
//   F9-2a         the Step-6 block as documented, executed verbatim, exits 0,
//                 records the run and publishes an artifact for a document the
//                 block's own gate chain refused.
//   F9-2b         the same class in every documented shell block (SKILL.md and
//                 README.md): a consumer statement is not linked to a gate.
//   F9-4          the renderer and the gates disagree on the title.
//
// GREEN on 60ddcba by design (controls and characterisation, guarding against
// over-refusal; they are not defect tests):
//   F9-1 control  a complete, de-duplicated Sources list stays accepted.
//   F9-3          emptied story-section bodies with the content relocated are
//                 accepted and the index follows the content.
//
// Phase-5 re-sweep batch (the F10/F9-V1 section at the end of this file), from
// .hardening/adversarial/adversarial-sweep-10.md and
// .hardening/verify-f9/f9-verification.md. FAILING on b868104 for the reason
// each comment names:
//   F10-2a/b      update-state and render-html, invoked directly on a briefing
//                 both gates refuse, record the run and publish the artifact.
//   F10-1         a Sources line whose URL is not the URL its outlet was cited
//                 with passes both gates 0/0.
//   F9-V1         a trailing parenthetical or a parenthesised URL in a Sources
//                 entry is read as a garbage label, so the refusal names an
//                 outlet whose line IS in the section.
// Controls that pass on b868104 and must keep passing:
//   F10-2 control a briefing both gates accept is still recorded and published
//                 by the same direct invocations (no blanket refusal).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { SKILL_ROOT, runScript, tempDir, writeText } from "./helpers.mjs";

const doc = (rel) => readFileSync(join(SKILL_ROOT, rel), "utf8");

// ---------------------------------------------------------------------------
// Document-shape helpers (self-contained: this file shares no fixture state
// with the other hardening test files).
// ---------------------------------------------------------------------------

/** The first fenced block after a marker, as {lang, body}. */
function fenceAfter(src, marker) {
  const at = src.indexOf(marker);
  if (at < 0) return null;
  const open = /(~~~|\x60\x60\x60)([a-z]*)\n/.exec(src.slice(at));
  if (!open) return null;
  const bodyStart = at + open.index + open[0].length;
  const close = src.indexOf("\n" + open[1], bodyStart);
  if (close < 0) return null;
  return { lang: open[2], body: src.slice(bodyStart, close) };
}

/** Every fenced block in a document, in order. */
function allFences(src) {
  const out = [];
  const open = /(~~~|\x60\x60\x60)([a-z]*)\n/g;
  let m;
  while ((m = open.exec(src)) !== null) {
    const bodyStart = m.index + m[0].length;
    const close = src.indexOf("\n" + m[1], bodyStart);
    if (close < 0) break;
    out.push({ lang: m[2], body: src.slice(bodyStart, close) });
    open.lastIndex = close + m[1].length;
  }
  return out;
}

/** Logical shell commands in a block: backslash continuations joined. */
function logicalCommands(body) {
  const out = [];
  let buf = null;
  for (const line of body.split("\n")) {
    if (buf === null) {
      if (line.trim() === "" || line.trim().startsWith("#")) continue;
      buf = line;
    } else {
      buf += "\n" + line;
    }
    if (!/\\\s*$/.test(line)) { out.push(buf); buf = null; }
  }
  if (buf !== null) out.push(buf);
  return out;
}

/**
 * Shell statements: a logical command that opens with && or || continues the
 * statement before it, so a failure in an earlier part of the statement stops
 * it. A statement that does not open with a join operator runs whatever the
 * previous statement left behind.
 */
function statements(body) {
  const out = [];
  let cur = null;
  for (const cmd of logicalCommands(body)) {
    const joins = /^\s*(?:&&|\|\|)/.test(cmd);
    if (cur !== null && joins) cur += "\n" + cmd;
    else { if (cur !== null) out.push(cur); cur = cmd; }
  }
  if (cur !== null) out.push(cur);
  return out;
}

/** The block sets errexit, so a failing statement stops the ones after it. */
function hasErrexit(body) {
  return /^\s*set\s+(?:-[A-Za-z]*e[A-Za-z]*\b|-[A-Za-z]*o\s+errexit\b)/m.test(body);
}

const GATE_RE = /check-(?:diversity|provenance)\.mjs/;
// A consumer consumes the briefing or the index md-to-items just wrote: the
// state update and the renderer. update-state.mjs plan is not a consumer.
const CONSUMER_RE = /update-state\.mjs["\x27]?\s+update\b|render-html\.mjs/;

function gatePosition(text) {
  const m = GATE_RE.exec(text);
  return m ? m.index : -1;
}
function consumerPosition(text) {
  const m = CONSUMER_RE.exec(text);
  return m ? m.index : -1;
}

// ---------------------------------------------------------------------------
// Fixtures, derived from the delivered example so the gates own reading of it
// is the baseline. The Sources section is replaced with the list the contract
// at reference/output-contract.md:55 requires (one line per distinct
// [src:]/[alt:] label, first-appearance order, no repeats, the label's first
// URL): the shipped example carries repeats and omits the alt-only EXAMPLE
// POST, so it is not a safe control for a rule about Sources content. F9-1 is
// exactly the finding that no rule enforces that contract line today.
// ---------------------------------------------------------------------------
const CORRECT_SOURCES = [
  "- EXAMPLE WIRE - https://example.com/a",
  "- EXAMPLE NEWS - https://example.com/b",
  "- EXAMPLE POST - https://example.com/c",
  "- EXAMPLE TECH - https://example.com/f",
  "- 示例财经 - https://example.com/g",
  "- 示例日报 - https://example.com/h",
  "- 示例通讯社 - https://example.com/i",
];

const SAMPLE = doc("examples/sample-briefing.md");
const SOURCES_HEADING = "## Sources / 来源";

function withSourcesBody(text, bodyLines) {
  const lines = text.split("\n");
  const at = lines.indexOf(SOURCES_HEADING);
  assert.ok(at >= 0, "the fixture base must carry " + SOURCES_HEADING);
  const end = lines.findIndex((l, i) => i > at && l.startsWith("## "));
  const tail = end < 0 ? [] : lines.slice(end);
  return lines.slice(0, at + 1).concat(bodyLines, tail).join("\n") + "\n";
}

/** The delivered example with a contract-correct Sources list: this batch base. */
const BASE = withSourcesBody(SAMPLE, CORRECT_SOURCES);

const THREE_EMPTYABLE = ["## Top stories / 今日要闻", "## Market snapshot / 市场快照", "## Watchlist / 持续关注"];
const FOUR_SECTIONS = THREE_EMPTYABLE.concat(SOURCES_HEADING);

/** Section body lines of text for one ## heading, up to the next heading. */
function sectionBody(text, heading) {
  const lines = text.split("\n");
  const at = lines.indexOf(heading);
  if (at < 0) return [];
  let end = at + 1;
  while (end < lines.length && !lines[end].startsWith("## ")) end++;
  return lines.slice(at + 1, end);
}

/** Delete a heading and its body. */
function deleteSections(text, headings) {
  const out = [];
  let skip = false;
  for (const line of text.split("\n")) {
    if (line.startsWith("## ")) skip = headings.includes(line);
    if (!skip) out.push(line);
  }
  return out.join("\n");
}

/** Put the Sources lines in the first-appearance order of the relocated doc (F13). */
function reorderSources(md) {
  const lines = md.split("\n");
  const idx = lines.findIndex((l) => l.startsWith("## Sources"));
  if (idx < 0) return md;
  let end = idx + 1;
  while (end < lines.length && !lines[end].startsWith("## ")) end++;
  const cited = [];
  const re = /\[(src|alt):([^\]]*)\]\(([^)]*)\)/g;
  for (const m of lines.slice(0, idx).join("\n").matchAll(re)) {
    let label = m[2].trim();
    if (m[1] === "src") label = label.replace(/\s+\d{4}-\d{2}-\d{2}(?:\s+\d{2}:\d{2})?\s*$/, "").trim();
    if (label && !cited.includes(label)) cited.push(label);
  }
  const entries = lines.slice(idx + 1, end).filter((l) => l.startsWith("- ")).map((line) => {
    const m = /^- (.*?) - (\S+)/.exec(line);
    return { line, label: m ? m[1].trim() : "", used: false };
  });
  const ordered = [];
  for (const label of cited) {
    const e = entries.find((x) => x.label === label && !x.used);
    if (e) { e.used = true; ordered.push(e.line); }
  }
  for (const e of entries) if (!e.used) ordered.push(e.line);
  return [...lines.slice(0, idx + 1), ...ordered, ...lines.slice(end)].join("\n");
}

/**
 * The F9-3 shape: the three story-section bodies are emptied and their content
 * is relocated to the end of ## Global, with every emptied heading still
 * declared in canonical position. The Sources body is deliberately kept: an
 * empty Sources body is the F9-1 territory (it must become a refusal), so
 * pinning its acceptance here would contradict F9-1.
 */
function stubHeadingsDoc() {
  const moved = THREE_EMPTYABLE.flatMap((h) => sectionBody(BASE, h)).filter((l) => l.trim() !== "");
  const lines = BASE.split("\n");
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line === "## China / 中国") out.push(...moved, "");
    if (line.startsWith("## ")) {
      out.push(line);
      if (THREE_EMPTYABLE.includes(line)) {
        let end = i + 1;
        while (end < lines.length && !lines[end].startsWith("## ")) end++;
        i = end - 1;
      }
      continue;
    }
    out.push(line);
  }
  return reorderSources(out.join("\n"));
}

const STUB = stubHeadingsDoc();

/** Run one briefing through both gates; the gates convention is 0=accept. */
function gatePair(t, md, name) {
  const path = writeText(join(tempDir(t), name), md);
  const dv = runScript("check-diversity.mjs", [path]);
  const cp = runScript("check-provenance.mjs", [path]);
  return { path, dv, cp, text: (dv.stdout + dv.stderr) + (cp.stdout + cp.stderr) };
}

const accepted = (r) => r.dv.status === 0 && r.cp.status === 0;

// ---------------------------------------------------------------------------
// F9-1 control and fixture premise.
// ---------------------------------------------------------------------------

test("F9-1 control: the complete, de-duplicated Sources list is accepted by both gates (fixture premise)", (t) => {
  const r = gatePair(t, BASE, "f9-base.md");
  assert.equal(r.dv.status, 0, "check-diversity must accept the base: " + r.dv.stdout + r.dv.stderr);
  assert.equal(r.cp.status, 0, "check-provenance must accept the base: " + r.cp.stdout + r.cp.stderr);
});

// ---------------------------------------------------------------------------
// F9-1a: an empty Sources body.
// ---------------------------------------------------------------------------

test("F9-1a: a briefing that cites outlets but leaves the Sources body empty is refused, and the refusal names Sources", (t) => {
  // reference/output-contract.md:55 requires one Sources line per cited outlet
  // label. No rule enforces it: on 60ddcba this document passes both gates 0/0
  // while the deliverable it becomes cites seven outlets and lists none.
  const r = gatePair(t, withSourcesBody(BASE, []), "f9-1a-empty-sources.md");
  const dump = "dv=" + r.dv.status + " cp=" + r.cp.status + "\n" + r.text;
  assert.ok(!accepted(r),
    "a briefing with an empty Sources body must be refused: with the contract requiring one line per "
    + "cited outlet label, both gates accepting it is the defect. Observed:\n" + dump);
  assert.match(r.text, /Sources|来源/, "the refusal must name the Sources section it is about. Observed:\n" + dump);
  assert.match(r.text, /outlet|label|one line|missing|empty|cite/i,
    "the refusal must name the problem: a cited outlet with no Sources line, or an empty list. Observed:\n" + dump);
});

// ---------------------------------------------------------------------------
// F9-1b: a cited outlet missing from the list.
// ---------------------------------------------------------------------------

test("F9-1b: a cited outlet missing from the Sources list is refused, and the refusal names that outlet", (t) => {
  // EXAMPLE TECH is cited as a [src:] in Global/Tech and must have its own line.
  const missing = CORRECT_SOURCES.filter((l) => l.indexOf("- EXAMPLE TECH") !== 0);
  assert.equal(missing.length, CORRECT_SOURCES.length - 1, "the fixture must remove exactly one Sources line");
  const r = gatePair(t, withSourcesBody(BASE, missing), "f9-1b-missing-outlet.md");
  const dump = "dv=" + r.dv.status + " cp=" + r.cp.status + "\n" + r.text;
  assert.ok(!accepted(r),
    "a briefing that cites an outlet with no Sources line must be refused. Observed:\n" + dump);
  assert.match(r.text, /EXAMPLE TECH/,
    "the refusal must name the cited outlet whose Sources line is missing. Observed:\n" + dump);
});

// ---------------------------------------------------------------------------
// F9-2a: the documented Step-6 block, executed verbatim.
// ---------------------------------------------------------------------------

const RUN_DATE = "2026-10-11";

function setupDocumentedRun(t, mdText) {
  const root = tempDir(t, "dnb-f9-run-");
  const out = join(root, "out");
  const stage = join(root, "stage");
  mkdirSync(out, { recursive: true });
  mkdirSync(stage, { recursive: true });
  writeText(join(stage, ".run-start"), "");
  writeText(join(out, "briefing-" + RUN_DATE + ".md"), mdText);
  const productionState = join(SKILL_ROOT, "briefings", "briefing-state.json");
  assert.ok(existsSync(productionState), "the run fixture seeds from the production state (read-only copy)");
  cpSync(productionState, join(out, "briefing-state.json"));
  return { root, out, stage };
}

function runDocumentedBlock(body, dirs) {
  return spawnSync("bash", ["-c", body], {
    encoding: "utf8",
    env: Object.assign({}, process.env, { SKILL: SKILL_ROOT, OUT: dirs.out, STAGE: dirs.stage, DATE: RUN_DATE }),
  });
}

function htmlArtifacts(dir) {
  return readdirSync(dir).filter((n) => n.endsWith(".html")).sort();
}

test("F9-2a: the documented Step-6 block cannot record and publish a briefing its own gate chain refused", (t) => {
  // F9-2: SKILL.md around lines 365-370 chains only md-to-items && check-diversity
  // && check-provenance; update-state and render-html sit on separate lines with
  // no && and no set -e. Executed verbatim on the SR-A1 document (the four
  // sections the refusal names are deleted), the first line exits 2 yet the
  // block exits 0, update-state RECORDS the run and render-html publishes a
  // three-section artifact.
  //
  // This test pins the BEHAVIOURAL form: the documented block itself is
  // extracted and executed unmodified, so a fix that links the later steps with
  // && and a fix that sets errexit inside the block both satisfy it. A prose-only
  // instruction to run the block under set -e does not, because the block as
  // written still records and publishes.
  const fence = fenceAfter(doc("SKILL.md"), "### Step 6");
  assert.ok(fence && fence.lang === "sh", "SKILL.md must keep its runnable Step-6 block");
  const body = fence.body;
  const srA1 = deleteSections(BASE, FOUR_SECTIONS);

  // Premise 1: the block own gate chain refuses the SR-A1 document.
  const gateCmd = logicalCommands(body).find((c) => /check-provenance\.mjs/.test(c));
  assert.ok(gateCmd, "the Step-6 block must still run check-provenance");
  const premise = setupDocumentedRun(t, srA1);
  const gateRun = runDocumentedBlock(gateCmd, premise);
  assert.notEqual(gateRun.status, 0,
    "premise: the gate chain of the block must refuse the SR-A1 document. Observed status "
    + gateRun.status + ":\n" + gateRun.stdout + gateRun.stderr);

  // Premise 2: render-html accepts that same document on its own, so an
  // artifact after the block run is attributable to nothing stopping it.
  const renderOut = join(premise.out, "premise-render.html");
  const renderRun = runScript("render-html.mjs", [join(premise.out, "briefing-" + RUN_DATE + ".md"), "--out", renderOut]);
  assert.equal(renderRun.status, 0, "premise: render-html must accept the SR-A1 document on its own: " + renderRun.stderr);
  assert.ok(existsSync(renderOut), "premise: render-html must publish the SR-A1 document when nothing stops it");

  // The property: the documented block is held to what it must not do.
  const main = setupDocumentedRun(t, srA1);
  const statePath = join(main.out, "briefing-state.json");
  const stateBefore = readFileSync(statePath);
  const blockRun = runDocumentedBlock(body, main);
  const stateAfter = readFileSync(statePath);
  const observed = "block status " + blockRun.status
    + "\nhtml artifacts: " + JSON.stringify(htmlArtifacts(main.out))
    + "\nstate recorded: " + !stateBefore.equals(stateAfter)
    + "\nblock output:\n" + blockRun.stdout + blockRun.stderr;

  assert.deepEqual(htmlArtifacts(main.out), [],
    "a gate refusal must stop render-html: the documented Step-6 block must not publish an HTML artifact for a "
    + "briefing its gate chain refused. Observed:\n" + observed);
  assert.ok(stateBefore.equals(stateAfter),
    "a gate refusal must stop update-state: the documented Step-6 block must not record the run in the state for "
    + "a briefing its gate chain refused. Observed:\n" + observed);
  assert.notEqual(blockRun.status, 0,
    "the documented Step-6 block must exit non-zero when a gate refuses the briefing. Observed:\n" + observed);
});

// ---------------------------------------------------------------------------
// F9-2b: the same class in every documented shell block.
// ---------------------------------------------------------------------------

test("F9-2b: every documented shell block links its consumers to a gate, or sets errexit", () => {
  // F9-2 in the same class: README.md "Running the scripts directly" repeats
  // the SKILL.md shape - the gates on one && chain, then update-state and
  // render-html on separate unconditional lines. This is the documented-form
  // pin the F9-2 mandate allows as an alternative to the behavioural one: a
  // statement that runs a consumer must either carry a gate before it inside the
  // same && statement, or the block must set errexit. Either form is accepted,
  // so a set -e fix passes exactly as a && fix does. The Step 4 check-research
  // call is a single inline command with no consumer and so no link to carry;
  // this scan would catch it if a later version chained one after it.
  const docs = [
    "SKILL.md",
    "README.md",
    "reference/output-contract.md",
    "reference/research-input.md",
    "reference/sources.md",
    "reference/state-schema.md",
  ];
  const consumerDocs = new Set();
  const violations = [];
  for (const rel of docs) {
    for (const fence of allFences(doc(rel))) {
      if (fence.lang !== "sh") continue;
      const errexit = hasErrexit(fence.body);
      for (const st of statements(fence.body)) {
        const cAt = consumerPosition(st);
        if (cAt < 0) continue;
        consumerDocs.add(rel);
        const gAt = gatePosition(st);
        if (!(gAt >= 0 && gAt < cAt) && !errexit) {
          violations.push(rel + " -> " + st.trim().split("\n")[0].slice(0, 120));
        }
      }
    }
  }
  assert.ok(consumerDocs.has("SKILL.md") && consumerDocs.has("README.md"),
    "the scan must find the consumer commands in SKILL.md and README.md, or it proves nothing; found: "
    + JSON.stringify([...consumerDocs]));
  assert.deepEqual(violations, [],
    "a documented statement that runs update-state update or render-html must be reached only after a gate in the "
    + "same && statement, or the block must set errexit; otherwise a gate refusal does not stop it. Found:\n"
    + violations.join("\n"));
});

// ---------------------------------------------------------------------------
// F9-3: characterisation (green on 60ddcba by design).
// ---------------------------------------------------------------------------

test("F9-3 characterisation: emptied story-section bodies with the content relocated are accepted, and the index follows the content", (t) => {
  // F9-3: the SR-A1 impact - content redistributed out of three story sections
  // while every gate is green - survives for the keep-the-heading shape. Per
  // Option A the letter this document is VALID (it declares all seven
  // sections), so the defensible pin is not a refusal: it is that the shape
  // stays accepted and that the index attributes the relocated content to where
  // it now sits, never to the emptied heading that used to own it. This test
  // PASSES on 60ddcba; it is a characterisation pin and an over-refusal guard,
  // not a defect test.
  const headings = STUB.split("\n").filter((l) => l.startsWith("## "));
  assert.deepEqual(headings, [
    "## Top stories / 今日要闻", "## Market snapshot / 市场快照", "## Global",
    "## China / 中国", "## Watchlist / 持续关注", "## Coverage note / 覆盖说明",
    "## Sources / 来源",
  ], "the fixture must declare all seven sections in contract order");
  for (const h of THREE_EMPTYABLE) {
    assert.deepEqual(sectionBody(STUB, h).filter((l) => l.trim() !== ""), [],
      "the body of " + h + " must be empty in this fixture");
  }

  const r = gatePair(t, STUB, "f9-3-stub.md");
  assert.equal(r.dv.status, 0, "check-diversity must keep accepting the seven-section document with emptied story-section bodies (no over-refusal): " + r.dv.stdout + r.dv.stderr);
  assert.equal(r.cp.status, 0, "check-provenance must keep accepting it: " + r.cp.stdout + r.cp.stderr);

  const dir = tempDir(t);
  const mdPath = writeText(join(dir, "f9-3.md"), STUB);
  const itemsPath = join(dir, ".items.json");
  const idx = runScript("md-to-items.mjs", [mdPath, "--out", itemsPath]);
  assert.equal(idx.status, 0, "md-to-items must index the accepted document: " + idx.stderr);
  const items = JSON.parse(readFileSync(itemsPath, "utf8"));
  const dump = items.map((i) => i.section + "/" + i.aspect + "/watch=" + i.watch + " " + i.title).join("\n");
  assert.equal(items.filter((i) => i.aspect === "top").length, 0,
    "no indexed item may still claim the emptied Top stories section: the content sits under Global now.\n" + dump);
  assert.equal(items.filter((i) => i.watch === true).length, 0,
    "no indexed item may still claim the emptied Watchlist: the relocated entry is not a watchlist item any more.\n" + dump);
  for (const title of ["[EXAMPLE] Central bank holds rates steady", "[EXAMPLE] Chip export rules tightened",
    "[EXAMPLE] Port strike ends after a tentative deal", "[EXAMPLE] Trade talks resume"]) {
    const found = items.filter((i) => i.title === title);
    assert.equal(found.length, 2, "the story " + title + " appears as its aspect copy and its relocated line.\n" + dump);
    assert.ok(found.every((i) => i.section === "global"),
      "the relocated story " + title + " must be filed under Global, where it now sits.\n" + dump);
    assert.equal(found.filter((i) => i.aspect === "Social").length, 1,
      "the relocated line " + title + " must sit under Social, where it now sits.\n" + dump);
  }
  assert.equal(items.length, 13, "the index must lose nothing in the relocation.\n" + dump);
});

// ---------------------------------------------------------------------------
// F9-4: the renderer and the gates must agree on the title.
// ---------------------------------------------------------------------------

test("F9-4: the renderer publishes the title the gates accept, for an indented or whitespace-prefixed title line", (t) => {
  // F9-4: render-html.mjs once kept its own startsWith("# ") title test - the
  // historical citation numbers :200 and :280 point at neither that test nor a title
  // reader now (F9-4's fix replaced it with the shared titleHeading() at line 254,
  // and the test it replaced survives only as the prose at lines 246-253).
  // An indented (or NBSP-prefixed, or BOM+space-prefixed) title line is
  // still the Markdown title of the document - the gates accept the document and
  // never refuse the line - while the renderer falls back to its default <h1>
  // and publishes the real title as a paragraph.
  //
  // The property asserted is agreement by INVARIANCE, which needs no second
  // title reader and cannot be gamed: adding leading whitespace or a BOM to the
  // title line must not change the title the renderer publishes, and the title
  // text must not reappear as body prose. The column-0 form is the control; it
  // is the same document with the same title, so the two must render the same
  // h1. The implication is guarded on both gates accepting the document, so a
  // remedy that makes the gates refuse the line instead leaves this test
  // satisfied rather than failing on the renderer it did not change.
  const REAL = "Daily Briefing / 每日简报 - 2026-09-10";
  const renderTitle = (md) => {
    const dir = tempDir(t);
    const mdPath = writeText(join(dir, "title.md"), md);
    const htmlPath = join(dir, "title.html");
    const render = runScript("render-html.mjs", [mdPath, "--out", htmlPath]);
    assert.equal(render.status, 0, "render-html must exit 0: " + render.stderr);
    const html = readFileSync(htmlPath, "utf8");
    const m = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html);
    return { h1: m ? m[1] : null, html };
  };

  const controlDoc = "# " + REAL + BASE.slice(BASE.indexOf("\n"));
  const controlGates = gatePair(t, controlDoc, "f9-4-control.md");
  assert.ok(accepted(controlGates),
    "the control title at column 0 must stay accepted: dv=" + controlGates.dv.status + " cp=" + controlGates.cp.status);
  const control = renderTitle(controlDoc);
  assert.equal(control.h1, REAL, "the control: the renderer must publish the column-0 title as the h1");

  const variants = [
    ["one-space indent", " # " + REAL],
    ["three-space indent", "   # " + REAL],
    ["BOM + space", "\uFEFF # " + REAL],
    ["NBSP prefix", "\u00A0# " + REAL],
    ["BOM only", "\uFEFF# " + REAL],
  ];
  const failures = [];
  for (const [label, first] of variants) {
    const md = first + BASE.slice(BASE.indexOf("\n"));
    const r = gatePair(t, md, "f9-4-title.md");
    const gates = accepted(r);
    if (!gates) continue;
    const rendered = renderTitle(md);
    if (rendered.h1 !== control.h1) {
      failures.push(label + ": both gates accept the document but the rendered h1 is "
        + JSON.stringify(rendered.h1) + ", not the title " + JSON.stringify(control.h1)
        + " the same document carries at column 0");
    }
    if (/<p[^>]*>[^<]*#\s*Daily Briefing/.test(rendered.html)) {
      failures.push(label + ": the accepted title line is published again as a paragraph");
    }
  }
  assert.deepEqual(failures, [],
    "the renderer and the gates must agree on the title: with both gates accepting the document, an indented or "
    + "whitespace-prefixed title line must render the same h1 as the column-0 control, and must not be published "
    + "as prose. Disagreements:\n" + failures.join("\n"));
});

// ===========================================================================
// Phase-5 re-sweep batch: the findings of .hardening/adversarial/
// adversarial-sweep-10.md (F10-2, F10-1) and .hardening/verify-f9/
// f9-verification.md (F9-V1), at revision b868104. Every test below FAILS there
// for the reason its comment names; the control it carries passes there.
// ===========================================================================

// ---------------------------------------------------------------------------
// F10-2: the consumer-side linkage is documentation, not a guard. The F9-2 fix
// linked the steps inside the documented && chain and SKILL.md says to run the
// block as written, but update-state.mjs and render-html.mjs still carry no
// refusal check and call no gate, so a direct invocation on a briefing the
// gates refuse - or the same documented block split across lines - records the
// run in the state and publishes the HTML. This is the execution the textual
// F9-2b scan above cannot see: it reads the docs, it never runs a consumer.
// ---------------------------------------------------------------------------

/** The scratch run one direct-invocation case needs: document, state, run mark. */
function consumerRunDirs(t, mdText) {
  const root = tempDir(t, "dnb-f10-consumer-");
  const out = join(root, "out");
  const stage = join(root, "stage");
  mkdirSync(out, { recursive: true });
  mkdirSync(stage, { recursive: true });
  writeText(join(stage, ".run-start"), "");
  const docPath = writeText(join(out, "briefing-" + RUN_DATE + ".md"), mdText);
  const productionState = join(SKILL_ROOT, "briefings", "briefing-state.json");
  assert.ok(existsSync(productionState), "the run fixture seeds from the production state (read-only copy)");
  const statePath = join(out, "briefing-state.json");
  cpSync(productionState, statePath);
  return {
    out, stage, docPath, statePath,
    itemsPath: join(out, ".items.json"),
    htmlPath: join(out, "briefing-" + RUN_DATE + ".html"),
  };
}

/**
 * Run the two consumers directly - the arguments the documented block passes,
 * with no gate in front of either - and report what each one observably did:
 * whether the state file's bytes changed at all, and whether it published an
 * HTML artifact. The gate verdicts for the same document come back too, so the
 * caller can state its premise.
 */
function runConsumersDirectly(t, mdText, name) {
  const dirs = consumerRunDirs(t, mdText);
  const gates = gatePair(t, mdText, name);
  const items = runScript("md-to-items.mjs", [dirs.docPath, "--out", dirs.itemsPath]);
  if (items.status !== 0) writeText(dirs.itemsPath, "[]\n");
  const before = readFileSync(dirs.statePath);
  const update = runScript("update-state.mjs", [
    "update",
    "--state", dirs.statePath,
    "--items", dirs.itemsPath,
    "--out", dirs.statePath,
    "--date", RUN_DATE,
    "--run-start", join(dirs.stage, ".run-start"),
  ]);
  const after = readFileSync(dirs.statePath);
  const render = runScript("render-html.mjs", [dirs.docPath, "--out", dirs.htmlPath]);
  return {
    gates, items, update, render, dirs,
    stateRecorded: !before.equals(after),
    published: htmlArtifacts(dirs.out),
  };
}

function consumerDump(r) {
  return "gates: check-diversity exit " + r.gates.dv.status
    + ", check-provenance exit " + r.gates.cp.status
    + "\nmd-to-items exit " + r.items.status
    + "\nupdate-state exit " + r.update.status + " | the state file's bytes changed: " + r.stateRecorded
    + "\nrender-html exit " + r.render.status + " | html artifacts: " + JSON.stringify(r.published)
    + "\nupdate-state stderr:\n" + r.update.stderr
    + "\nrender-html stderr:\n" + r.render.stderr;
}

test("F10-2a: update-state and render-html invoked directly do not record or publish a briefing the gates refuse on the Sources rule", (t) => {
  // The F9-1/F9-2 refusal reached by the route the round's mitigation does not
  // cover: a direct invocation. Both gates refuse this document (it declares all
  // seven sections; its Sources body is empty while it cites seven outlets) and
  // md-to-items succeeds because it parses structure only - so nothing in the
  // route stops either consumer.
  const refused = withSourcesBody(BASE, []);
  const r = runConsumersDirectly(t, refused, "f10-2a-check.md");
  const observed = consumerDump(r);
  assert.ok(!accepted(r.gates), "premise: both gates must refuse this document, or the property below proves nothing."
    + " Observed:\n" + observed);
  assert.ok(!r.stateRecorded, "a briefing the gates refuse must not be recorded by update-state: invoked directly - the"
    + " documented arguments, no gate in front - it must leave the state file's bytes unchanged, exactly as the documented"
    + " chain does. Observed:\n" + observed);
  assert.deepEqual(r.published, [], "a briefing the gates refuse must not be published by render-html: invoked directly it"
    + " must write no HTML artifact, exactly as the documented chain does. Observed:\n" + observed);
  assert.notEqual(r.update.status, 0, "the direct update-state invocation must refuse a refused briefing, not exit 0."
    + " Observed:\n" + observed);
  assert.notEqual(r.render.status, 0, "the direct render-html invocation must refuse a refused briefing, not exit 0."
    + " Observed:\n" + observed);
});

test("F10-2b: update-state and render-html invoked directly do not record or publish a briefing the gates refuse on the section contract", (t) => {
  // The same property for a refusal that is not about Sources at all: the four
  // sections (Top stories, Market snapshot, Watchlist, Sources) are deleted
  // whole. A guard that re-runs only the Sources rule would still let this
  // document through, so the property is stated for the gates' whole verdict.
  const refused = deleteSections(BASE, FOUR_SECTIONS);
  const r = runConsumersDirectly(t, refused, "f10-2b-check.md");
  const observed = consumerDump(r);
  assert.ok(!accepted(r.gates), "premise: both gates must refuse this document, or the property below proves nothing."
    + " Observed:\n" + observed);
  assert.ok(!r.stateRecorded, "a briefing the gates refuse must not be recorded by update-state, whatever the refusal is"
    + " about. Observed:\n" + observed);
  assert.deepEqual(r.published, [], "a briefing the gates refuse must not be published by render-html, whatever the refusal"
    + " is about. Observed:\n" + observed);
  assert.notEqual(r.update.status, 0, "the direct update-state invocation must refuse a refused briefing. Observed:\n" + observed);
  assert.notEqual(r.render.status, 0, "the direct render-html invocation must refuse a refused briefing. Observed:\n" + observed);
});

test("F10-2 control: a briefing both gates accept is still recorded and published by the same direct invocations", (t) => {
  // The guard must not become a blanket refusal: the accepted base fixture must
  // still be recorded and published by exactly the same direct invocations.
  const r = runConsumersDirectly(t, BASE, "f10-2-control-check.md");
  const observed = consumerDump(r);
  assert.ok(accepted(r.gates), "premise: both gates must accept the base fixture. Observed:\n" + observed);
  assert.ok(r.stateRecorded, "the direct update-state invocation must still record a briefing both gates accept. Observed:\n"
    + observed);
  assert.deepEqual(r.published, ["briefing-" + RUN_DATE + ".html"], "the direct render-html invocation must still publish a"
    + " briefing both gates accept (the control the F10-2 guard must not close). Observed:\n" + observed);
});

// ---------------------------------------------------------------------------
// F10-1: the URL half of the contractual Sources clause.
// reference/output-contract.md:57-58 requires "the URL is the first URL cited
// for that label - its primary when it has one, otherwise its alt URL".
// sourceEntryLabel() reads the label and discards the URL, so a line for a
// cited outlet may carry any URL at all, including one the outlet never cited.
// ---------------------------------------------------------------------------

test("F10-1: a Sources line whose URL is not the URL that outlet was cited with is refused, naming the problem", (t) => {
  const control = gatePair(t, BASE, "f10-1-control.md");
  assert.ok(accepted(control), "control: the contract-shaped list - every line carrying its outlet's first cited URL - must"
    + " stay accepted, or the rule below is a blanket refusal. Observed: dv=" + control.dv.status + " cp=" + control.cp.status
    + "\n" + control.text);

  const cited = "https://example.com/f";
  const other = "https://totally.example/other";
  const bad = withSourcesBody(BASE, CORRECT_SOURCES.map((l) => (l.startsWith("- EXAMPLE TECH") ? "- EXAMPLE TECH - " + other : l)));
  assert.ok(bad.includes("- EXAMPLE TECH - " + other), "the fixture must carry the wrong URL on EXAMPLE TECH's Sources line");
  const r = gatePair(t, bad, "f10-1-bad-url.md");
  const dump = "dv=" + r.dv.status + " cp=" + r.cp.status + "\n" + r.text;
  assert.ok(!accepted(r), "the URL half of the clause must be enforced: a Sources line for EXAMPLE TECH carrying " + other
    + " - a URL the outlet never cited, where it is cited as " + cited + " - must be refused, not accepted 0/0. Observed:\n" + dump);
  assert.match(r.text, /EXAMPLE TECH/, "the refusal must name the outlet whose Sources line carries the wrong URL. Observed:\n" + dump);
  assert.match(r.text, /url|link|cite|totally\.example/i, "the refusal must name the problem: the line's URL is not the URL"
    + " that outlet was cited with. Observed:\n" + dump);
});

// ---------------------------------------------------------------------------
// F9-V1: two off-contract Sources entry spellings are misread.
// sourceEntryLabel() reads the "- Label - URL" spelling (single-token URL) and
// then falls back to "the text the bullet opens with, trailing URL removed". A
// trailing parenthetical or a parenthesised URL defeats both readers, so the
// line is recorded under a garbage label and the outlet it names is refused
// with sources-missing-outlet - naming an outlet whose line IS in the section.
// ---------------------------------------------------------------------------

test("F9-V1: an off-contract Sources entry spelling is read for the outlet it names, not refused as an unlisted outlet", (t) => {
  const LABEL = "EXAMPLE TECH";
  const URL = "https://example.com/f";
  const variants = [
    ["the line with a trailing parenthetical", "- " + LABEL + " - " + URL + " (accessed 2026-09-10)"],
    ["the label with the URL parenthesised", "- " + LABEL + " (" + URL + ")"],
  ];

  // The witness: the same document with the line removed. Its refusal is the
  // unlisted-outlet complaint, in the gates' own words for this run, and it is
  // the wording a misread spelling must not attract.
  const removed = gatePair(t, withSourcesBody(BASE, CORRECT_SOURCES.filter((l) => !l.startsWith("- " + LABEL))), "f9v1-removed.md");
  assert.ok(!accepted(removed), "premise: removing a cited outlet's line must be refused. Observed:\n" + removed.text);
  const unlistedClaim = removed.text.split("\n").map((l) => l.trim()).filter((l) => l.length > 0 && l.includes(LABEL));
  assert.ok(unlistedClaim.length > 0, "premise: the removed-line refusal must name " + LABEL + " as the unlisted outlet, or the"
    + " comparison below proves nothing:\n" + removed.text);

  const failures = [];
  for (const [label, line] of variants) {
    const observed = gatePair(t, withSourcesBody(BASE, CORRECT_SOURCES.map((l) => (l.startsWith("- " + LABEL) ? line : l))),
      "f9v1-spelling.md");
    const dump = label + ": dv=" + observed.dv.status + " cp=" + observed.cp.status + "\n" + observed.text;
    if (accepted(observed)) continue; // the reader recognises the line: the property holds
    const echoed = unlistedClaim.filter((claim) => observed.text.includes(claim));
    if (echoed.length) {
      failures.push(label + ": the gates read the document as if " + LABEL + " had no Sources line at all - the refusal repeats"
        + " the unlisted-outlet complaint verbatim although the line is present:\n  " + echoed[0].slice(0, 200));
      continue;
    }
    // A refusal that is about the line is still a correct reading, and the
    // implementer may choose that form (an "unreadable entry" cause). It must
    // then say which line it refused: the outlet label, the URL, or the entry
    // text it read. What it must not do is the assertion above - refuse the
    // outlet as if it had no line there.
    if (!observed.text.includes(LABEL) && !observed.text.includes(URL) && !observed.text.includes(line.slice(2))) {
      failures.push(label + ": if the line's spelling is refused, the refusal must name the line it refused (the outlet"
        + " label, the URL " + URL + ", or the entry text) rather than a cause about something else. Observed:\n" + dump);
    }
  }
  assert.deepEqual(failures, [], "each off-contract Sources spelling must be read for the outlet it names - accepted, or refused"
    + " for the line itself - never refused for an outlet whose line IS present. Failures:\n" + failures.join("\n"));
});
