// Hardening 2026-10-11 - independent test design, critical batch (findings-driven).
//
// Revision under test: 33c3247 (branch harden/2026-10-11). The unit suite is
// 465 pass / 0 fail at that revision while the product is dead on its own
// documented route; every test below is written to FAIL there and to pin the
// property the fix must deliver, not the fix's shape.
//
//   F12-1 [CRITICAL] update-state walks dirname(--items/--state), that
//          directory's PARENT and one level BELOW each, so any refused briefing
//          anywhere in the run's history vetoes a correct run. The documented
//          output directory is ./briefings, which holds 31 delivered briefings
//          the current gates refuse, so the documented Step-6 block exits 2
//          naming briefing-2026-09-10.md and never renders. The property: the
//          run's OWN document is the only one the guard may rule on - an
//          unrelated refused neighbour must not veto, while the run's own
//          refused document must still be caught.
//   V1    [MEDIUM, regression] scripts/update-state.mjs tests the title with a
//          raw /^#\s+\S/ instead of the shared titleHeading(), so a
//          gate-refused briefing whose title is BOM-prefixed, indented 1-3
//          columns, or NBSP-prefixed is RECORDED (exit 0, bytes changed) where
//          the previous revision refused it.
//   F12-2 [MEDIUM, spoof] the same-organisation suffix test accepts any
//          two-or-more-letter alphabetic tail, so a never-cited look-alike host
//          passes: gmw.xyz, gmw.net, apple.io, whitehouse.com, bbc.co.jp.
//          Controls that must stay ACCEPTED: bbc.com/bbc.co.uk and the real
//          same-site subdomain variants.
//   F12-4 [MEDIUM, live, pre-existing] the consumers re-read only
//          refusalProblems(), so a document a gate refuses for a marker or
//          diversity rule is still published under the deliverable name and
//          recorded.
//
// Every assertion executes the real CLI and reads the artefact it may have
// produced (exit code, the state file's bytes, the HTML file on disk), never a
// mock and never an exit code alone.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { SKILL_ROOT, runScript, tempDir, writeJson, writeText } from "./helpers.mjs";
import { state } from "./fixtures.mjs";

const RUN_DATE = "2026-10-11";
const BASE = readFileSync(join(SKILL_ROOT, "examples", "sample-briefing.md"), "utf8");

// ---------------------------------------------------------------------------
// Fixtures and helpers
// ---------------------------------------------------------------------------

/** Every .html file under a tree, relative paths, sorted. */
function htmlFilesUnder(dir) {
  return readdirSync(dir, { recursive: true }).map(String).filter((n) => n.endsWith(".html")).sort();
}

/**
 * A briefing BOTH gates refuse, structurally clean (so its refusal is a rule
 * refusal on the Sources URL clause, not a structural one). This is the shape
 * tests/hardening-2026-10-11-site.test.mjs uses as its refused fixture: the
 * outlet's stories cite m.gmw.cn while its Sources line points at
 * totally.example.
 */
function refusedBriefing() {
  let text = BASE.split("EXAMPLE TECH").join("光明网");
  text = text.split("https://example.com/f").join("https://m.gmw.cn/story-1");
  const from = "- 光明网 - https://m.gmw.cn/story-1";
  const to = "- 光明网 - https://totally.example/other";
  assert.ok(text.includes(from), "fixture premise: the 光明网 Sources line must carry the cited host");
  return text.split(from).join(to);
}

/**
 * The accepted example, mutated so it is refused ONLY by check-diversity: every
 * story line in "## Global" cites EXAMPLE WIRE and the quiet aspect headings are
 * dropped (that shape is not a structural refusal). The structural refusal set is
 * empty, so only the diversity rule - which the consumers do not re-read - can
 * stop it.
 */
function singleOutletBriefing() {
  const kept = BASE.split("\n").filter((l) => l !== "(quiet - no significant news today)" && l !== "(无重大新闻)");
  let doc = kept.join("\n");
  const swaps = [
    ["[alt:EXAMPLE POST](https://example.com/c)", "[alt:EXAMPLE WIRE](https://example.com/j)"],
    ["[src:EXAMPLE NEWS 2026-09-10 06:20](https://example.com/e)", "[src:EXAMPLE WIRE 2026-09-10 06:20](https://example.com/e)"],
    ["[src:EXAMPLE NEWS 2026-09-10 07:10](https://example.com/b)", "[src:EXAMPLE WIRE 2026-09-10 07:10](https://example.com/b)"],
    ["[src:EXAMPLE TECH 2026-09-10 05:40](https://example.com/f)", "[src:EXAMPLE WIRE 2026-09-10 05:40](https://example.com/f)"],
  ];
  for (const [from, to] of swaps) {
    assert.ok(doc.includes(from), "fixture premise: the single-outlet mutation anchor must be present: " + from);
    // The alt anchor appears on the Top stories line and on the Watchlist line;
    // both are replaced, so EXAMPLE POST stays cited (its alt link survives) and
    // its Sources line still matches. The document stays structurally clean.
    doc = doc.split(from).join(to);
  }
  return doc;
}

/** A briefing refused ONLY by check-provenance: the story lines lose their [prov:*] markers. */
const markerRemoved = () => BASE.replace(/\[prov:(full|feed|link)\]/g, "");

/** A briefing refused ONLY by check-provenance: the story lines carry two markers. */
const markerDuplicated = () => BASE.replace(/\[prov:(full|feed|link)\]/g, "[prov:full][prov:feed]");

/** The same briefing, with its title line replaced by titleLine. */
function withTitleLine(doc, titleLine) {
  const lines = doc.split("\n");
  assert.match(lines[0], /^# /, "fixture premise: the first line must be the H1 title");
  lines[0] = titleLine;
  return lines.join("\n");
}

/** One document through both gates; the gates' convention is 0 = accept. */
function gatePair(t, md, name) {
  const path = writeText(join(tempDir(t, "dnb-crit-gates-"), name), md);
  const dv = runScript("check-diversity.mjs", [path]);
  const cp = runScript("check-provenance.mjs", [path]);
  return { path, dv, cp, text: dv.stdout + dv.stderr + cp.stdout + cp.stderr };
}

const accepted = (r) => r.dv.status === 0 && r.cp.status === 0;
const gateDump = (r) => "check-diversity exit " + r.dv.status + ", check-provenance exit " + r.cp.status
  + "\n" + r.text.trim();

/**
 * A run laid out the way the skill documents it: OUT holds the run's document
 * beside its .items.json and briefing-state.json, and STAGE/.run-start is the
 * run-start mark. outside documents are written at paths relative to the run
 * root - a sibling directory, the run's parent, or a subdirectory of OUT - which
 * are the directories the guard walks beyond the run's own.
 */
function documentedRun(t, { docText, outside = [] }) {
  const root = tempDir(t, "dnb-crit-run-");
  const out = join(root, "out");
  const stage = join(root, "stage");
  mkdirSync(out, { recursive: true });
  mkdirSync(stage, { recursive: true });
  writeText(join(stage, ".run-start"), "");
  const docPath = join(out, "briefing-" + RUN_DATE + ".md");
  writeText(docPath, docText);
  const itemsPath = join(out, ".items.json");
  const statePath = join(out, "briefing-state.json");
  writeJson(statePath, state({}));
  for (const o of outside) {
    const p = join(root, o.rel);
    mkdirSync(join(p, ".."), { recursive: true });
    writeText(p, o.text);
  }
  const chain = () => {
    const steps = [];
    const run = (label, script, args) => {
      const r = runScript(script, args);
      steps.push({ label, status: r.status, stdout: r.stdout, stderr: r.stderr });
      return r.status;
    };
    run("md-to-items.mjs", "md-to-items.mjs", [docPath, "--out", itemsPath]);
    run("check-diversity.mjs", "check-diversity.mjs", [docPath]);
    run("check-provenance.mjs", "check-provenance.mjs", [docPath]);
    run("update-state.mjs", "update-state.mjs", ["update", "--state", statePath, "--items", itemsPath,
      "--out", statePath, "--date", RUN_DATE, "--run-start", join(stage, ".run-start")]);
    run("render-html.mjs", "render-html.mjs", [docPath, "--out", join(out, "briefing-" + RUN_DATE + ".html")]);
    return steps;
  };
  const stateBefore = readFileSync(statePath);
  const htmlPath = join(out, "briefing-" + RUN_DATE + ".html");
  return {
    root, out, stage, docPath, itemsPath, statePath, htmlPath,
    stateBytes: () => readFileSync(statePath),
    stateUnchanged: () => readFileSync(statePath).equals(stateBefore),
    chain,
  };
}

function chainDump(steps) {
  return steps.map((s) => "  " + s.label + " exit " + s.status
    + (s.stderr.trim() ? "\n    stderr: " + s.stderr.trim().split("\n").join("\n    ") : "")).join("\n");
}

/** Run one documented update with explicit paths and report whether the state changed. */
function updateAttempt(t, { mdText, docRel, date = RUN_DATE }) {
  const root = tempDir(t, "dnb-crit-update-");
  const out = join(root, "out");
  const stage = join(root, "stage");
  mkdirSync(out, { recursive: true });
  mkdirSync(stage, { recursive: true });
  writeText(join(stage, ".run-start"), "");
  const docPath = join(root, docRel);
  mkdirSync(join(docPath, ".."), { recursive: true });
  writeText(docPath, mdText);
  const itemsPath = join(out, ".items.json");
  const items = runScript("md-to-items.mjs", [docPath, "--out", itemsPath]);
  if (items.status !== 0) writeJson(itemsPath, []);
  const statePath = join(out, "briefing-state.json");
  writeJson(statePath, state({}));
  const before = readFileSync(statePath);
  const r = runScript("update-state.mjs", ["update", "--state", statePath, "--items", itemsPath,
    "--out", statePath, "--date", date, "--run-start", join(stage, ".run-start")]);
  const after = readFileSync(statePath);
  return {
    status: r.status, stderr: r.stderr, docPath, statePath,
    recorded: !before.equals(after), bytesBefore: before.length, bytesAfter: after.length,
  };
}

function updateDump(r) {
  return "update-state exit " + r.status + " | state bytes " + r.bytesBefore + " -> " + r.bytesAfter
    + " | recorded: " + r.recorded + "\n  stderr: " + r.stderr.trim().split("\n").slice(0, 3).join("\n  ");
}

import { refusalProblems } from "../scripts/lib/sections.mjs";

// ===========================================================================
// F12-1 [CRITICAL] - the run's own document is the only one the guard may rule
// on. The documented route is dead at 33c3247: OUT=./briefings stores 31
// delivered briefings the current contract refuses, and briefingCandidates()
// adds dirname(--items), that directory's PARENT and one level BELOW each, so
// the first refused document in the history vetoes a correct run.
// ===========================================================================

test("F12-1 [CRITICAL]: the documented chain still records and renders a compliant run in an output directory that holds refused briefings", (t) => {
  const md = BASE;
  const gates = gatePair(t, md, "F12-1-premise.md");
  assert.ok(accepted(gates), "fixture premise: the run's own document must be contract-clean, or a stop below cannot"
    + " be attributed to a neighbour. Observed:\n" + gateDump(gates));

  const refusedNeighbour = refusedBriefing();
  const neighbourGates = gatePair(t, refusedNeighbour, "F12-1-neighbour-premise.md");
  assert.ok(!accepted(neighbourGates), "fixture premise: the neighbour briefing must be refused by both gates, or the"
    + " veto this test pins cannot be observed. Observed:\n" + gateDump(neighbourGates));

  const run = documentedRun(t, {
    docText: md,
    outside: [{ rel: join("out", "historical", "briefing-2026-09-10.md"), text: refusedNeighbour }],
  });
  const steps = run.chain();
  const refusals = steps.filter((s) => s.status !== 0);
  assert.equal(refusals.length, 0, "the documented chain must record and render a contract-clean run even when the"
    + " run's output directory carries other, refused briefings: the run's own document is the only document the"
    + " guard may rule on (F12-1: briefingCandidates() walks dirname(--items), ITS PARENT and one level BELOW, so a"
    + " refused briefing from an earlier run vetoes this one). Observed stop(s):\n" + chainDump(steps));
  assert.ok(run.stateBytes().length > 0, "the run must be recorded");
  assert.ok(existsSync(run.htmlPath), "the deliverable " + run.htmlPath + " must be written");
});

test("F12-1 boundary: the run's OWN refused document is still caught, alone or beside refused neighbours", (t) => {
  const refused = refusedBriefing();
  // This fixture is refused by the Sources URL rule, which lives in the
  // structural set the guard re-reads, so update-state refuses the run's own
  // document on its own account too: the assertion below that update-state
  // names the run's own path exercises the guard, not only the gates.
  assert.ok(refusalProblems(refused).length > 0, "fixture premise: the refused fixture's cause is in the structural"
    + " set the guard re-reads, so the guard itself can catch the run's own document");

  const alone = documentedRun(t, { docText: refused });
  const aloneSteps = alone.chain();
  const aloneStop = aloneSteps.find((s) => s.status !== 0);
  assert.ok(aloneStop, "the guard must still catch a run whose OWN document the contract refuses - a walk fix that"
    + " stops ruling on the run's document at all would record it. Observed:\n" + chainDump(aloneSteps));
  assert.ok(alone.stateUnchanged(), "a run whose own document the contract refuses must not be recorded");
  assert.ok(!existsSync(alone.htmlPath), "a run whose own document the contract refuses must not be published");

  const mixed = documentedRun(t, {
    docText: refused,
    outside: [{ rel: join("out", "historical", "briefing-2026-09-09.md"), text: refused }],
  });
  const mixedSteps = mixed.chain();
  const mixedStop = mixedSteps.find((s) => s.status !== 0);
  assert.ok(mixedStop, "with refused neighbours ALSO present, the run's own refused document must still stop the"
    + " chain. Observed:\n" + chainDump(mixedSteps));
  assert.ok(mixed.stateUnchanged(), "with refused neighbours present, a run whose own document is refused must still"
    + " not be recorded");
  assert.ok(!existsSync(mixed.htmlPath), "with refused neighbours present, a run whose own document is refused must"
    + " still not be published");

  // The guard's answer to the run's own document, on its own: pointed at the
  // run's own refused document in an otherwise empty directory, update-state
  // must refuse it and write nothing. This is the half a walk fix must not lose.
  const own = updateAttempt(t, { mdText: refused, docRel: join("out", "briefing-" + RUN_DATE + ".md") });
  assert.equal(own.status, 2, "update-state must refuse the run's own document (the fixture's cause is in the"
    + " structural set the guard re-reads): " + updateDump(own));
  assert.ok(!own.recorded, "update-state must write nothing for the run's own refused document: " + updateDump(own));
});

test("F12-1 scope: a refused briefing outside the run's own directory must not veto it", (t) => {
  const md = BASE;
  const refused = refusedBriefing();
  const runs = [
    { name: "a refused briefing in a SIBLING directory of the run's own directory",
      rel: join("archive", "briefing-2026-09-10.md") },
    { name: "a refused briefing one level UP from the run's directory",
      rel: "briefing-2026-09-08.md" },
    { name: "a refused briefing in a subdirectory of the run's own directory",
      rel: join("out", "old", "briefing-2026-09-07.md") },
  ];

  const failures = [];
  for (const r of runs) {
    const run = documentedRun(t, { docText: md, outside: [{ rel: r.rel, text: refused }] });
    const steps = run.chain();
    const stop = steps.find((s) => s.status !== 0);
    if (stop) {
      failures.push(r.name + "\n  fixture: " + join(run.root, r.rel)
        + "\n  chain:\n" + chainDump(steps));
    }
  }
  assert.equal(failures.length, 0, "the guard's scope is the run's own document. A refused briefing that belongs to"
    + " another directory - a sibling, the parent, or a directory the run is not writing - must not decide this run's"
    + " verdict. " + failures.length + " of " + runs.length + " placement(s) vetoed a correct run:\n\n"
    + failures.join("\n\n"));
});

// ===========================================================================
// V1 [MEDIUM, regression] - update-state.mjs tests the title with its own raw
// pattern instead of the shared titleHeading(), so a gate-refused briefing whose
// title carries a prefix the shared reader normalises is RECORDED.
// ===========================================================================

test("V1: update-state refuses a gate-refused briefing at every title prefix the shared reader normalises", (t) => {
  const refused = refusedBriefing();
  const gates = gatePair(t, refused, "V1-premise.md");
  assert.ok(!accepted(gates), "fixture premise: the title-mutated documents must be gate-refused, or 'recorded' below"
    + " would be legal. Observed:\n" + gateDump(gates));

  const forms = [
    { name: "baseline: a column-zero title", title: "# Daily Briefing / 每日简报 - 2026-10-11" },
    { name: "a UTF-8 BOM before the title", title: "\uFEFF# Daily Briefing / 每日简报 - 2026-10-11" },
    { name: "the title indented one column", title: " # Daily Briefing / 每日简报 - 2026-10-11" },
    { name: "the title indented two columns", title: "  # Daily Briefing / 每日简报 - 2026-10-11" },
    { name: "the title indented three columns", title: "   # Daily Briefing / 每日简报 - 2026-10-11" },
    { name: "an NBSP before the title", title: "\u00A0# Daily Briefing / 每日简报 - 2026-10-11" },
  ];

  const failures = [];
  for (const f of forms) {
    const md = withTitleLine(refused, f.title);
    const g = gatePair(t, md, "V1-gate.md");
    if (accepted(g)) {
      failures.push("[" + f.name + "] premise failed: the gates ACCEPT this document, so it is not a refusal case:\n"
        + gateDump(g));
      continue;
    }
    // The title line is the document's title to every other reader in the skill
    // (titleHeading(), scripts/lib/sections.mjs, line 385); the guard must not keep its
    // own narrower test.
    const r = updateAttempt(t, { mdText: md, docRel: join("out", "briefing-" + RUN_DATE + ".md") });
    if (r.recorded) {
      failures.push("[" + f.name + "] a gate-refused briefing was RECORDED in the state\n  doc: " + r.docPath
        + "\n  " + updateDump(r).split("\n").join("\n  "));
      continue;
    }
    if (r.status === 0) {
      failures.push("[" + f.name + "] update-state exited 0 on a gate-refused briefing (no bytes changed, but the exit"
        + " contract is violated)\n  " + updateDump(r).split("\n").join("\n  "));
    }
  }
  assert.equal(failures.length, 0, "scripts/update-state.mjs's isBriefingDocument() tests the title with a raw"
    + " /^#\\s+\\S/ instead of the shared titleHeading() (scripts/lib/sections.mjs, line 385), which normalises the prefix"
    + " the gates and the renderer already normalise. A refused briefing whose title is BOM-prefixed, indented one to"
    + " three columns, or NBSP-prefixed is therefore not seen as a briefing and is recorded - a regression against the"
    + " previous revision. " + failures.length + " of " + forms.length + " title form(s) escaped:\n\n"
    + failures.join("\n\n"));
});

test("V1 control: the guard still records a compliant briefing with a normal column-zero title", (t) => {
  const r = updateAttempt(t, { mdText: BASE, docRel: join("out", "briefing-" + RUN_DATE + ".md") });
  assert.equal(r.status, 0, "the fix must not make the guard refuse every run: a compliant briefing must still be"
    + " recorded. " + updateDump(r));
  assert.ok(r.recorded, "a compliant briefing with a normal title must still be recorded: " + updateDump(r));
});

// ===========================================================================
// F12-2 [MEDIUM, spoof] - sameOrganisationLabel() accepts any alphabetic
// two-or-more-letter tail, so a host the briefing never cited passes as one
// site. The sites are mutated in the shipped example the way
// tests/hardening-2026-10-11-site.test.mjs does: the stories cite one host and
// the Sources line names the look-alike.
// ===========================================================================

const OUTLET_LABEL = "EXAMPLE TECH";
const OUTLET_URL = "https://example.com/f";

/**
 * The shipped example with one outlet renamed and its citation URL and Sources
 * URL replaced: the stories cite citedUrl, the Sources line carries listedUrl.
 */
function outletDoc(cited, listed, label = "光明网") {
  let text = BASE.split(OUTLET_LABEL).join(label);
  const count = text.split(OUTLET_URL).length - 1;
  assert.ok(count >= 2, "fixture premise: " + OUTLET_LABEL + " must be cited at " + OUTLET_URL
    + " both in a story line and on its Sources line (found " + count + " occurrences)");
  text = text.split(OUTLET_URL).join(cited);
  const from = "- " + label + " - " + cited;
  const to = "- " + label + " - " + listed;
  assert.ok(text.includes(from), "fixture premise: the Sources line for " + label + " must carry " + cited);
  return text.split(from).join(to);
}

test("F12-2: a Sources line on a never-cited look-alike host is refused by both gates", (t) => {
  const spoofs = [
    { cited: "https://gmw.cn/a", listed: "https://gmw.xyz/b",
      why: "equal registrable label under an unrecorded generic TLD" },
    { cited: "https://gmw.cn/a", listed: "https://gmw.net/b",
      why: "one label, one unknown registry (the code's own comment says this is not one site)" },
    { cited: "https://apple.com/a", listed: "https://apple.io/b",
      why: "different registrants behind a look-alike label" },
    { cited: "https://whitehouse.gov/a", listed: "https://whitehouse.com/b",
      why: "different registrants behind a look-alike label" },
    { cited: "https://www.bbc.com/news/a", listed: "https://www.bbc.co.jp/news/b",
      why: "a different company under a different country registry" },
  ];

  const failures = [];
  for (const s of spoofs) {
    const r = gatePair(t, outletDoc(s.cited, s.listed), "F12-2-spoof.md");
    if (accepted(r)) {
      failures.push("[" + s.why + "]\n  cited:  " + s.cited + "\n  listed: " + s.listed + "\n  "
        + gateDump(r).split("\n").join("\n  "));
    }
  }
  assert.equal(failures.length, 0, "the Sources URL clause must refuse a line on a host the briefing never cited that"
    + " outlet on: gmw.cn and gmw.xyz are not one site, and neither are apple.com/apple.io,"
    + " whitehouse.gov/whitehouse.com or bbc.com/bbc.co.jp. sameOrganisationLabel()"
    + " (scripts/lib/sections.mjs, line 1095 sameOrganisationLabel(), whose MULTI_LABEL_SUFFIX set is at lines 923-938) accepts any /^[a-z]{2,}$/ tail as a registry suffix, so all five pass."
    + " " + failures.length + " of " + spoofs.length + " look-alike host(s) wrongly accepted:\n\n"
    + failures.join("\n\n"));
});

test("F12-2 control: the genuine same-organisation and same-site variants stay accepted", (t) => {
  const controls = [
    { cited: "https://www.bbc.com/news/a", listed: "https://www.bbc.co.uk/news/b",
      why: "the outlet's sibling national domain (bbc.com / bbc.co.uk), disclosed in the contract" },
    { cited: "https://m.gmw.cn/a", listed: "https://www.gmw.cn/b",
      why: "m.gmw.cn cited vs www.gmw.cn listed" },
    { cited: "https://www.gmw.cn/a", listed: "https://m.gmw.cn/b",
      why: "www.gmw.cn cited vs m.gmw.cn listed (the other direction)" },
    { cited: "https://news.cnr.cn/a", listed: "https://finance.cnr.cn/b",
      why: "news. cited vs finance. listed under one outlet" },
    { cited: "https://www.fj.chinanews.com.cn/a", listed: "https://www.chinanews.com.cn/b",
      why: "a regional host cited vs the national apex listed" },
    { cited: "https://sc.news.gov.hk/a", listed: "https://www.news.gov.hk/b",
      why: "sc. cited vs www. listed under one outlet" },
  ];
  const failures = [];
  for (const c of controls) {
    const r = gatePair(t, outletDoc(c.cited, c.listed), "F12-2-control.md");
    if (!accepted(r)) {
      failures.push("[" + c.why + "]\n  cited:  " + c.cited + "\n  listed: " + c.listed + "\n  "
        + gateDump(r).split("\n").join("\n  "));
    }
  }
  assert.equal(failures.length, 0, "narrowing the spoof acceptance must not refuse the outlet's own site: a different"
    + " page under a site the briefing did cite for that outlet is accepted (reference/output-contract.md), and"
    + " bbc.com/bbc.co.uk is the disclosed sibling-domain case. " + failures.length + " of " + controls.length
    + " legitimate variant(s) refused:\n\n" + failures.join("\n\n"));
});

// ===========================================================================
// F12-4 [MEDIUM, pre-existing] - the consumers re-read only refusalProblems(),
// so a document a gate refuses for a marker or a diversity rule is still
// recorded by update-state and published under the deliverable name by
// render-html.
// ===========================================================================

test("F12-4: a briefing a gate refuses for a reason outside the structural set is neither recorded nor published", (t) => {
  const cases = [
    { name: "a story line with no [prov:*] marker (check-provenance only)", md: markerRemoved(), gate: "check-provenance.mjs" },
    { name: "a story line with two [prov:*] markers (check-provenance only)", md: markerDuplicated(), gate: "check-provenance.mjs" },
    { name: "every Global story from one outlet (check-diversity only)", md: singleOutletBriefing(), gate: "check-diversity.mjs" },
  ];

  const failures = [];
  for (const c of cases) {
    const gates = gatePair(t, c.md, "F12-4-premise.md");
    if (accepted(gates)) {
      failures.push("[" + c.name + "] premise failed: both gates accept this document, so it is not a refusal case:\n"
        + gateDump(gates));
      continue;
    }
    // The premise this finding is about: a gate refuses the document, while the
    // structural set the two consumers re-read is empty.
    const structural = refusalProblems(c.md);
    assert.equal(structural.length, 0, "fixture premise: refusalProblems() must be empty for this fixture, so the"
      + " refusal is exactly the gate rule the consumers do not re-read. Kinds: "
      + JSON.stringify(structural.map((p) => p.kind)) + "\n" + gateDump(gates));

    const upd = updateAttempt(t, { mdText: c.md, docRel: join("out", "briefing-" + RUN_DATE + ".md") });
    if (upd.recorded || upd.status === 0) {
      failures.push("[" + c.name + "] update-state " + (upd.recorded ? "RECORDED" : "exited 0 on")
        + " a briefing " + c.gate + " refuses\n  " + updateDump(upd).split("\n").join("\n  "));
    }

    const root = tempDir(t, "dnb-crit-render-");
    const docPath = writeText(join(root, "briefing-" + RUN_DATE + ".md"), c.md);
    const outPath = join(root, "briefing-" + RUN_DATE + ".html");
    const render = runScript("render-html.mjs", [docPath, "--out", outPath]);
    if (existsSync(outPath) || render.status === 0) {
      failures.push("[" + c.name + "] render-html " + (existsSync(outPath) ? "PUBLISHED the deliverable" : "exited 0")
        + " for a briefing " + c.gate + " refuses\n  doc: " + docPath + "\n  --out: " + outPath
        + "\n  render-html exit " + render.status + "; output exists: " + existsSync(outPath)
        + "\n  stderr: " + render.stderr.trim());
    }
  }
  assert.equal(failures.length, 0, "reference/output-contract.md: the gates are the verdict and the consumers keep it."
    + " But render-html.mjs (gateVerdict, line 234) and update-state.mjs (gateVerdict, line 1681) re-read only refusalProblems() - the structural set - while"
    + " check-provenance.mjs and check-diversity.mjs add their own rules (a usable [src:], exactly one [prov:*]"
    + " marker, no section resting on one outlet). A document a gate refuses for one of those is published under the"
    + " deliverable name and recorded in the state. " + failures.length + " consumer escape(s):\n\n"
    + failures.join("\n\n"));
});

test("F12-4 control: the same consumers still record and publish a compliant briefing", (t) => {
  const upd = updateAttempt(t, { mdText: BASE, docRel: join("out", "briefing-" + RUN_DATE + ".md") });
  assert.equal(upd.status, 0, "the consumers must not become blanket refusals: " + updateDump(upd));
  assert.ok(upd.recorded, "a compliant briefing must still be recorded: " + updateDump(upd));

  const root = tempDir(t, "dnb-crit-render-ok-");
  const docPath = writeText(join(root, "briefing-" + RUN_DATE + ".md"), BASE);
  const outPath = join(root, "briefing-" + RUN_DATE + ".html");
  const render = runScript("render-html.mjs", [docPath, "--out", outPath]);
  assert.equal(render.status, 0, "a compliant briefing must still publish under the deliverable name: render-html exit "
    + render.status + "\n" + render.stderr);
  assert.ok(existsSync(outPath), "the deliverable " + outPath + " must be written for a compliant briefing");
});
