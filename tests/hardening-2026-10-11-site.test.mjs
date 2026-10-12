// Hardening 2026-10-11 - independent test design, site-level batch.
//
// This batch pins five properties the delivered revision
// (ba852d593804dd02905129bdafa152679f1b528d) does not hold:
//
//   DEFECT-1  the Sources URL clause over-refuses the outlet's own host
//             variants: normalHost() (line 981) strips only the port and a trailing
//             root dot, so m./sc./international./
//             news./finance./regional subdomains of the host the briefing DID
//             cite for that outlet are refused as "a different outlet's site",
//             while reference/output-contract.md:84-86 promises such a line is
//             accepted. 14 of the 17 corpus sources-url-mismatch instances are
//             this shape.
//   DEFECT-3  the sources-url-mismatch refusal states "a site this briefing
//             never cited that outlet on" even when the listed host is the
//             outlet's own variant - a false claim in every such instance.
//   F11-1     the render-html refusal is escaped by layout: a refused briefing
//             whose source is renamed, or whose output is written to a
//             different directory, is still published as HTML.
//   F11-3     the update-state refusal is escaped the same way: a refused
//             briefing that is moved, renamed, or whose --date is shifted by
//             one is still recorded in the state file.
//   README    README.md:205-206 claims a refusal "records nothing and publishes
//             nothing" while reference/output-contract.md:458-477 discloses
//             both scope limits; the two must agree.
//
// Every assertion below executes the real tool on the layout variant and reads
// the artefact it may have produced (the HTML file on disk, the state file's
// bytes), never an exit code alone.

import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { SKILL_ROOT, runScript, tempDir, writeText } from "./helpers.mjs";

const RUN_DATE = "2026-10-11";

// ---------------------------------------------------------------------------
// Fixture base: the shipped example, which both gates accept (F9-1 control).
// It cites six outlets; EXAMPLE TECH is the one this batch re-points at the
// real corpus hosts, and its Sources line is the line under test.
// ---------------------------------------------------------------------------
const BASE = readFileSync(join(SKILL_ROOT, "examples", "sample-briefing.md"), "utf8");
const OUTLET_LABEL = "EXAMPLE TECH";
const OUTLET_URL = "https://example.com/f";

/** One briefing through both gates; the gates convention is 0 = accept. */
function gatePair(t, md, name) {
  const path = writeText(join(tempDir(t), name), md);
  const dv = runScript("check-diversity.mjs", [path]);
  const cp = runScript("check-provenance.mjs", [path]);
  return { path, dv, cp, text: (dv.stdout + dv.stderr) + (cp.stdout + cp.stderr) };
}

const accepted = (r) => r.dv.status === 0 && r.cp.status === 0;
const gateDump = (r) => "check-diversity exit " + r.dv.status + ", check-provenance exit " + r.cp.status
  + "\n" + r.text.trim();

/**
 * The same briefing with one outlet's citation URL and Sources URL replaced:
 * the stories cite `citedUrl`, the Sources line carries `listedUrl`. The
 * document is otherwise the accepted example, so any refusal is about the line.
 */
function outletDoc(citedUrl, listedUrl, label = OUTLET_LABEL) {
  let text = BASE.split(OUTLET_LABEL).join(label);
  const cited = text.split(OUTLET_URL).length - 1;
  assert.ok(cited >= 2, "fixture premise: " + OUTLET_LABEL + " must be cited at " + OUTLET_URL
    + " both in a story line and on its Sources line (found " + cited + " occurrences)");
  text = text.split(OUTLET_URL).join(citedUrl);
  const from = "- " + label + " - " + citedUrl;
  const to = "- " + label + " - " + listedUrl;
  assert.ok(text.includes(from), "fixture premise: the Sources line for " + label + " must carry " + citedUrl);
  return text.split(from).join(to);
}

// ---------------------------------------------------------------------------
// DEFECT-1: the outlet's own host variants. Each row is a shape the delivered
// corpus actually shows (real hosts, real outlet labels); the briefing cites
// that outlet on one host of its site and the Sources line names another.
// reference/output-contract.md:84-86: "A different page under a site the
// briefing did cite for that outlet is accepted."
// ---------------------------------------------------------------------------
const SAME_OUTLET_VARIANTS = [
  { label: "光明网", cited: "https://m.gmw.cn/2026-10-01/a.htm", listed: "https://www.gmw.cn/2026-10-01/b.htm",
    why: "m. cited vs www. listed (the corpus' most common shape, briefing-2026-09-25/27/28/29, 10-06)" },
  { label: "光明网", cited: "https://www.gmw.cn/2026-10-01/a.htm", listed: "https://m.gmw.cn/2026-10-01/b.htm",
    why: "www. cited vs m. listed (the same pair in the other direction)" },
  { label: "光明网", cited: "https://politics.gmw.cn/2026-10-01/a.htm", listed: "https://www.gmw.cn/2026-10-01/b.htm",
    why: "a section subdomain cited vs www. listed (politics.gmw.cn in briefing-2026-09-25)" },
  { label: "央广网", cited: "https://news.cnr.cn/2026-10-01/a.htm", listed: "https://finance.cnr.cn/2026-10-01/b.htm",
    why: "news. cited vs finance. listed (briefing-2026-10-06, and the multisite finding)" },
  { label: "香港政府新闻网", cited: "https://sc.news.gov.hk/2026-10-01/a.htm", listed: "https://www.news.gov.hk/2026-10-01/b.htm",
    why: "sc. cited vs www. listed (briefing-2026-09-23 and 09-25)" },
  { label: "财新", cited: "https://international.caixin.com/2026-10-01/a.html", listed: "https://www.caixin.com/2026-10-01/b.html",
    why: "international. cited vs www. listed (briefing-2026-09-26)" },
  { label: "中国新闻网", cited: "https://www.fj.chinanews.com.cn/2026-10-01/a.html", listed: "http://www.chinanews.com.cn/2026-10-01/b.html",
    why: "a regional host cited vs the national apex listed (briefing-2026-09-20)" },
  { label: "澎湃新闻", cited: "https://m.thepaper.cn/newsDetail_a", listed: "https://www.thepaper.cn/newsDetail_b",
    why: "m. cited vs www. listed (briefing-2026-09-24)" },
  { label: "三立新闻网", cited: "https://rwdnews.sanlih.com.tw/a", listed: "https://www.sanlih.com.tw/b",
    why: "a regional subdomain cited vs www. listed (briefing-2026-09-28)" },
  { label: "中国金融信息网", cited: "https://m.cnfin.com/a", listed: "https://www.cnfin.com/b",
    why: "m. cited vs www. listed (briefing-2026-09-19 and 09-28)" },
  { label: "BBC", cited: "https://www.bbc.com/news/a", listed: "https://www.bbc.co.uk/news/b",
    why: "the outlet's sibling national domain, www.bbc.com cited vs www.bbc.co.uk listed (live in the corpus)" },
];

test("DEFECT-1: a Sources line on another host of the outlet's own site is accepted by both gates", (t) => {
  const premise = gatePair(t, BASE, "site-defect1-premise.md");
  assert.ok(accepted(premise), "premise: the fixture base must be accepted by both gates, or a refusal below"
    + " cannot be attributed to the Sources line. Observed:\n" + gateDump(premise));

  const failures = [];
  for (const v of SAME_OUTLET_VARIANTS) {
    const r = gatePair(t, outletDoc(v.cited, v.listed, v.label), "site-defect1-variant.md");
    if (accepted(r)) continue;
    failures.push("[" + v.label + "] " + v.why
      + "\n  cited:  " + v.cited
      + "\n  listed: " + v.listed
      + "\n  " + gateDump(r).split("\n").join("\n  "));
  }
  assert.equal(failures.length, 0, "reference/output-contract.md:84-86 accepts \"a different page under a site the"
    + " briefing did cite for that outlet\", but normalHost() (scripts/lib/sections.mjs, line 981) strips only the port and a trailing root dot, so"
    + " every one of these legitimate same-outlet host variants is refused as \"a site this briefing never cited that"
    + " outlet on\". " + failures.length + " of " + SAME_OUTLET_VARIANTS.length + " variants over-refused:"
    + "\n\n" + failures.join("\n\n"));
});

/**
 * The briefing with one outlet cited on TWO sites - its [src:] on `citedA` and an
 * [alt:] on `citedB` - and a Sources line carrying `listed`. The rule compares
 * against the whole SET of URLs cited for a label, not the first one in document
 * order, so a line on the second site must be accepted.
 */
function twoSiteDoc(citedA, citedB, listed, label = OUTLET_LABEL) {
  let text = BASE.split(OUTLET_LABEL).join(label);
  text = text.split(OUTLET_URL).join(citedA);
  const from = "- " + label + " - " + citedA;
  const to = "- " + label + " - " + listed;
  assert.ok(text.includes(from), "fixture premise: the Sources line must carry " + citedA);
  text = text.split(from).join(to);
  const citeAnchor = "](" + citedA + ") #new [prov:full]";
  assert.ok(text.includes(citeAnchor), "fixture premise: the story citation anchor must be present");
  return text.split(citeAnchor).join("](" + citedA + ") [alt:" + label + "](" + citedB + ") #new [prov:full]");
}

test("DEFECT-1 control: an outlet cited on two sites whose Sources line names the second is still accepted", (t) => {
  // scripts/lib/sections.mjs sourcesProblems() compares against the set of URLs cited for
  // the label (known.has(e.url), else [...known].some((u) => sameSite(u, e.url))), never
  // only the first in document order. An acceptance fix that narrows that back
  // to the first cited site would regress this shape, which is live in the
  // corpus (12 of the 31 delivered briefings cite one outlet on two sites).
  const citedA = "https://www.extech.co.uk/story";
  const citedB = "https://example.com/f2";
  const cases = [
    { listed: citedB, why: "the Sources line names the second cited URL exactly" },
    { listed: "https://example.com/other", why: "the Sources line names another page on the second cited site" },
  ];
  const failures = [];
  for (const c of cases) {
    const r = gatePair(t, twoSiteDoc(citedA, citedB, c.listed), "site-defect1-multisite.md");
    if (accepted(r)) continue;
    failures.push(c.why + "\n  cited: " + citedA + " and " + citedB + "\n  listed: " + c.listed
      + "\n  " + gateDump(r).split("\n").join("\n  "));
  }
  assert.equal(failures.length, 0, "the URL clause compares the Sources line against the SET of URLs cited for"
    + " the label, so the outlet cited on two sites must be accepted on either of them. " + failures.length
    + " shape(s) refused:\n\n" + failures.join("\n\n"));
});

test("DEFECT-1 control: a Sources line on a host that outlet was never cited on is still refused", (t) => {
  // The rule must stay armed. These lines point at hosts that are not the
  // outlet's site at all, so the clause must still refuse them - in particular
  // the suffix-spoofing shape, which a naive endsWith() "fix" would accept.
  const controls = [
    { label: "光明网", cited: "https://m.gmw.cn/a", listed: "https://totally.example/other",
      why: "the F10-1 shape: an unrelated host" },
    { label: "光明网", cited: "https://m.gmw.cn/a", listed: "https://m.gmw.cn.evil.test/other",
      why: "suffix spoofing: the cited host as a leading label of an unrelated registrable domain" },
    { label: "外交部", cited: "https://www.fmprc.gov.cn/a", listed: "https://china-embassy.gov.cn/b",
      why: "two different organisations under gov.cn" },
  ];
  const failures = [];
  for (const c of controls) {
    const r = gatePair(t, outletDoc(c.cited, c.listed, c.label), "site-defect1-control.md");
    if (!accepted(r)) continue;
    failures.push("[" + c.label + "] " + c.why + "\n  cited:  " + c.cited + "\n  listed: " + c.listed
      + "\n  " + gateDump(r).split("\n").join("\n  "));
  }
  assert.equal(failures.length, 0, "the Sources URL clause must still refuse a line whose host the briefing never"
    + " cited that outlet on (reference/output-contract.md:83-85). " + failures.length + " control(s) wrongly accepted:"
    + "\n\n" + failures.join("\n\n"));
});

// ---------------------------------------------------------------------------
// DEFECT-3: the refusal's wording. When the listed host is a variant of the
// outlet's own cited host, "a site this briefing never cited that outlet on" is
// factually false. Either the line is accepted (DEFECT-1 fixed) or the refusal
// must stop making that claim.
// ---------------------------------------------------------------------------
test("DEFECT-3: the sources-url-mismatch refusal does not claim the briefing never cited the outlet on its own site", (t) => {
  const falseClaim = /never cited that outlet on/;
  const offenders = [];
  for (const v of SAME_OUTLET_VARIANTS) {
    const r = gatePair(t, outletDoc(v.cited, v.listed, v.label), "site-defect3-message.md");
    if (accepted(r) || !falseClaim.test(r.text)) continue;
    offenders.push("[" + v.label + "] " + v.why + "\n  cited: " + v.cited + "\n  listed: " + v.listed
      + "\n  the refusal still says \"a site this briefing never cited that outlet on\", although the listed host"
      + " is the outlet's own variant of the cited host:\n  " + gateDump(r).split("\n").join("\n  "));
  }
  assert.equal(offenders.length, 0, "the sources-url-mismatch message (scripts/lib/sections.mjs, line 1225 describeSourcesProblems(), printed by"
    + " describeSourcesProblems()) must not state a false reason: for a line whose host is the outlet's own variant,"
    + " \"a site this briefing never cited that outlet on\" is untrue. " + offenders.length + " false claim(s):"
    + "\n\n" + offenders.join("\n\n"));
});

// ---------------------------------------------------------------------------
// F11-1: render-html. Refused fixture: the F10-1 control shape, which stays
// refused after DEFECT-1 is fixed.
// ---------------------------------------------------------------------------
const REFUSED_MD = () => outletDoc("https://m.gmw.cn/story-1", "https://totally.example/other", "光明网");

/** Every .html file under a directory tree, relative paths, sorted. */
function htmlFilesUnder(dir) {
  return readdirSync(dir, { recursive: true }).map(String).filter((n) => n.endsWith(".html")).sort();
}

test("F11-1: render-html must not publish a refused briefing when the source is renamed or the output goes elsewhere", (t) => {
  const md = REFUSED_MD();
  const gates = gatePair(t, md, "f11-1-premise.md");
  assert.ok(!accepted(gates), "premise: both gates must refuse the fixture, or nothing below is proven. Observed:\n"
    + gateDump(gates));

  const root = tempDir(t, "dnb-site-render-");
  const deliverable = "briefing-" + RUN_DATE + ".html";
  // One directory per leg, so a file one leg wrongly writes can never mask or
  // fabricate the next leg observation.
  const legDirs = (name) => {
    const dir = join(root, name);
    const a = join(dir, "a");
    const b = join(dir, "b");
    mkdirSync(a, { recursive: true });
    mkdirSync(b, { recursive: true });
    return { dir, a, b };
  };
  const legs = [];
  {
    const d = legDirs("documented");
    legs.push({ name: "documented route (control)", doc: join(d.a, "briefing-" + RUN_DATE + ".md"), out: join(d.a, deliverable), dir: d.dir });
  }
  {
    const d = legDirs("different-dir");
    legs.push({ name: "output in a DIFFERENT directory", doc: join(d.a, "briefing-" + RUN_DATE + ".md"), out: join(d.b, deliverable), dir: d.dir });
  }
  {
    const d = legDirs("renamed");
    legs.push({ name: "source file RENAMED", doc: join(d.a, "draft.md"), out: join(d.a, deliverable), dir: d.dir });
  }
  {
    const d = legDirs("renamed-elsewhere");
    legs.push({ name: "source RENAMED and output elsewhere", doc: join(d.a, "notes.md"), out: join(d.b, deliverable), dir: d.dir });
  }

  const failures = [];
  for (const leg of legs) {
    writeText(leg.doc, md);
    const before = htmlFilesUnder(leg.dir);
    const r = runScript("render-html.mjs", [leg.doc, "--out", leg.out]);
    const after = htmlFilesUnder(leg.dir);
    const written = existsSync(leg.out);
    if (written || after.length !== before.length) {
      failures.push(leg.name + ": the refused briefing was published as HTML"
        + "\n  doc:    " + leg.doc
        + "\n  --out:  " + leg.out
        + "\n  render-html exit " + r.status + "; the output file exists: " + written
        + "; .html files under this leg directory before/after: " + JSON.stringify(before) + " -> " + JSON.stringify(after)
        + (written ? "\n  first line of the published file: " + JSON.stringify(readFileSync(leg.out, "utf8").split("\n")[0].slice(0, 120)) : "")
        + "\n  stderr: " + r.stderr.trim());
      continue;
    }
    if (r.status === 0) {
      failures.push(leg.name + ": render-html exited 0 on a briefing both gates refuse (no file written, but the exit"
        + " contract is violated)\n  doc: " + leg.doc + "\n  --out: " + leg.out + "\n  stderr: " + r.stderr.trim());
    }
  }
  assert.equal(failures.length, 0, "a briefing the gates refuse must not be published as HTML under ANY layout, not"
    + " just the documented one: the layout must not be what decides. " + failures.length + " escape(s):"
    + "\n\n" + failures.join("\n\n"));
});

test("F11-1 boundary control: render-html still writes a preview of a refused briefing under a non-deliverable name", (t) => {
  // The fix must close the layout escapes WITHOUT turning the renderer into a
  // blanket refusal: reference/output-contract.md:700 keeps the preview
  // affordance ("a render to any other path is a preview of a draft and is
  // written as asked"), and tests/hardening-2026-10-11-f9.test.mjs:329-334
  // depends on it. A deliverable NAME is what the guard answers for.
  const root = tempDir(t, "dnb-site-render-preview-");
  const docPath = writeText(join(root, "briefing-" + RUN_DATE + ".md"), REFUSED_MD());
  const outPath = join(root, "preview.html");
  const r = runScript("render-html.mjs", [docPath, "--out", outPath]);
  assert.equal(r.status, 0, "a refused briefing rendered to a non-deliverable path must still be written as the"
    + " contract says: render-html exit " + r.status + "\n" + r.stderr);
  assert.ok(existsSync(outPath), "the preview of a refused briefing must still be written to " + outPath);
});

test("F11-1 control: render-html still publishes an accepted briefing to its own deliverable", (t) => {
  const root = tempDir(t, "dnb-site-render-ok-");
  const docPath = writeText(join(root, "briefing-" + RUN_DATE + ".md"), BASE);
  const outPath = join(root, "briefing-" + RUN_DATE + ".html");
  const r = runScript("render-html.mjs", [docPath, "--out", outPath]);
  assert.equal(r.status, 0, "the guard must not become a blanket refusal: an accepted briefing rendered to its own"
    + " deliverable must still publish. render-html exit " + r.status + "\n" + r.stderr);
  assert.ok(existsSync(outPath), "the accepted briefing must be published to " + outPath);
});

// ---------------------------------------------------------------------------
// F11-3: update-state. The refused fixture is the same one.
// ---------------------------------------------------------------------------
const PRODUCTION_STATE = join(SKILL_ROOT, "briefings", "briefing-state.json");

/**
 * Run one `update` with a layout variant and report the observable artefact:
 * whether the state file's bytes changed at all.
 */
function updateLeg(t, { name, mdText, docRel, date, docArgRel = null }) {
  const root = tempDir(t, "dnb-site-update-");
  const out = join(root, "out");
  const stage = join(root, "stage");
  mkdirSync(out, { recursive: true });
  mkdirSync(stage, { recursive: true });
  writeText(join(stage, ".run-start"), "");
  const docPath = join(root, docRel);
  mkdirSync(dirname(docPath), { recursive: true });
  writeText(docPath, mdText);
  const itemsPath = join(out, ".items.json");
  const items = runScript("md-to-items.mjs", [docPath, "--out", itemsPath]);
  if (items.status !== 0) writeText(itemsPath, "[]\n");
  const statePath = join(out, "briefing-state.json");
  cpSync(PRODUCTION_STATE, statePath);
  const before = readFileSync(statePath);
  const args = ["update", "--state", statePath, "--items", itemsPath, "--out", statePath,
    "--date", date, "--run-start", join(stage, ".run-start")];
  if (docArgRel) args.push("--doc", join(root, docArgRel));
  const r = runScript("update-state.mjs", args);
  const after = readFileSync(statePath);
  return {
    name, status: r.status, stderr: r.stderr, statePath, docPath,
    recorded: !before.equals(after), bytesBefore: before.length, bytesAfter: after.length,
    itemsExit: items.status,
  };
}

function updateDump(r) {
  return "update-state exit " + r.status + " | state bytes " + r.bytesBefore + " -> " + r.bytesAfter
    + " | recorded: " + r.recorded + "\n  stderr: " + r.stderr.trim().split("\n").slice(0, 3).join("\n  ");
}

test("F11-3: update-state must not record a refused briefing when the document is moved, renamed, or the date shifted", (t) => {
  const md = REFUSED_MD();
  const gates = gatePair(t, md, "f11-3-premise.md");
  assert.ok(!accepted(gates), "premise: both gates must refuse the fixture, or nothing below is proven. Observed:\n"
    + gateDump(gates));

  const legs = [
    { name: "documented route (control)",
      docRel: join("out", "briefing-" + RUN_DATE + ".md"), date: RUN_DATE },
    { name: "document MOVED one directory over",
      docRel: join("moved", "briefing-" + RUN_DATE + ".md"), date: RUN_DATE },
    { name: "document RENAMED beside the items file",
      docRel: join("out", "notes.md"), date: RUN_DATE },
    { name: "--date shifted by one day while the document keeps its own date",
      docRel: join("out", "briefing-" + RUN_DATE + ".md"), date: "2026-10-12" },
    { name: "--doc names the refused document elsewhere (control)",
      docRel: join("named", "briefing-" + RUN_DATE + ".md"), date: RUN_DATE, docArgRel: join("named", "briefing-" + RUN_DATE + ".md") },
  ];

  const failures = [];
  for (const leg of legs) {
    const r = updateLeg(t, {
      name: leg.name, mdText: md, docRel: leg.docRel, date: leg.date, docArgRel: leg.docArgRel || null,
    });
    if (r.recorded) {
      failures.push(leg.name + ": the refused briefing was recorded in the state"
        + "\n  doc: " + r.docPath + "\n  --items: <the run out dir>/.items.json (md-to-items exit "
        + r.itemsExit + ")\n  --date: " + leg.date + "\n  " + updateDump(r).split("\n").join("\n  "));
      continue;
    }
    if (r.status === 0) {
      failures.push(leg.name + ": update-state exited 0 on a refused briefing (no bytes changed, but the exit"
        + " contract is violated)\n  doc: " + r.docPath + "\n  " + updateDump(r).split("\n").join("\n  "));
    }
  }
  assert.equal(failures.length, 0, "update-state's refusal must hold when the layout changes, not only when the"
    + " content does: a refused briefing that is moved, renamed, or dated one day off must leave the state file's"
    + " bytes unchanged. " + failures.length + " escape(s):\n\n" + failures.join("\n\n"));
});

test("F11-3 control: update-state still records an accepted briefing in the documented layout", (t) => {
  const r = updateLeg(t, {
    name: "accepted control", mdText: BASE,
    docRel: join("out", "briefing-" + RUN_DATE + ".md"), date: RUN_DATE,
  });
  assert.equal(r.status, 0, "the guard must not become a blanket refusal: " + updateDump(r));
  assert.ok(r.recorded, "an accepted briefing in the documented layout must still be recorded: " + updateDump(r));
});

// ---------------------------------------------------------------------------
// README.md:205-206 vs reference/output-contract.md:458-477.
// ---------------------------------------------------------------------------
const README = readFileSync(join(SKILL_ROOT, "README.md"), "utf8");
const CONTRACT = readFileSync(join(SKILL_ROOT, "reference", "output-contract.md"), "utf8");

/** The README bullet carrying the "records nothing and publishes nothing" claim. */
function readmeRefusalBullet() {
  const lines = README.split("\n");
  const at = lines.findIndex((l) => l.includes("records nothing and publishes"));
  assert.ok(at >= 0, "premise: README.md must carry the refusal claim this test pins (\"a refusal records nothing and"
    + " publishes nothing\")");
  let start = at;
  while (start > 0 && !lines[start].startsWith("- ")) start--;
  let end = at;
  while (end + 1 < lines.length && lines[end + 1].trim() !== "" && !lines[end + 1].startsWith("- ")) end++;
  return { text: lines.slice(start, end + 1).join("\n"), line: start + 1 };
}

test("README/output-contract agreement: the refusal's scope is stated, or the code honours the unqualified claim", (t) => {
  const claim = readmeRefusalBullet();
  // A limiting clause names the documented route, the deliverable path, the
  // preview affordance, or the contract this claim is scoped by.
  const qualified = /documented route|output-contract|preview|deliverable|scope|--doc/i.test(claim.text);
  if (qualified) {
    // The README now carries the limits; the contract must keep disclosing them,
    // and the two must be about the same two boundaries.
    assert.match(CONTRACT, /preview/i, "README.md qualifies its refusal claim, so reference/output-contract.md must"
      + " keep disclosing the renderer's preview scope (README.md:" + claim.line + ")");
    assert.match(CONTRACT, /--doc/, "README.md qualifies its refusal claim, so reference/output-contract.md must keep"
      + " disclosing how update-state finds the briefing (README.md:" + claim.line + ")");
    return;
  }
  // Unqualified claim: the code must honour it in the layouts where it is
  // falsifiable - the escape shapes F11-1 and F11-3 execute.
  const reasons = [];
  const md = REFUSED_MD();
  const root = tempDir(t, "dnb-site-readme-");
  const out = join(root, "out");
  const elsewhere = join(root, "elsewhere");
  const stage = join(root, "stage");
  mkdirSync(out, { recursive: true });
  mkdirSync(elsewhere, { recursive: true });
  mkdirSync(stage, { recursive: true });
  writeText(join(stage, ".run-start"), "");

  const docPath = join(out, "draft.md");
  writeText(docPath, md);
  const renderOut = join(elsewhere, "briefing-" + RUN_DATE + ".html");
  const render = runScript("render-html.mjs", [docPath, "--out", renderOut]);
  if (existsSync(renderOut)) {
    reasons.push("README.md:" + claim.line + " says a refusal publishes nothing, but render-html published "
      + renderOut + " (exit " + render.status + ") for a briefing both gates refuse");
  }
  if (render.status === 0) reasons.push("render-html exited 0 on a refused briefing (README.md:" + claim.line + ")");

  const itemsPath = join(out, ".items.json");
  const items = runScript("md-to-items.mjs", [docPath, "--out", itemsPath]);
  if (items.status !== 0) writeText(itemsPath, "[]\n");
  const statePath = join(out, "briefing-state.json");
  cpSync(PRODUCTION_STATE, statePath);
  const before = readFileSync(statePath);
  const update = runScript("update-state.mjs", ["update", "--state", statePath, "--items", itemsPath,
    "--out", statePath, "--date", RUN_DATE, "--run-start", join(stage, ".run-start")]);
  if (!before.equals(readFileSync(statePath))) {
    reasons.push("README.md:" + claim.line + " says a refusal records nothing, but update-state recorded a refused"
      + " briefing whose document was renamed (exit " + update.status + ")");
  }
  if (update.status === 0) reasons.push("update-state exited 0 on a refused briefing (README.md:" + claim.line + ")");

  assert.equal(reasons.length, 0, "README.md's refusal claim and reference/output-contract.md:458-477 do not agree."
    + " The README bullet (line " + claim.line + ") is unqualified:"
    + "\n  " + claim.text.split("\n").join("\n  ")
    + "\n...while the contract discloses that update-state only finds the briefing in the run's own layout and that"
    + " the renderer refuses only its own deliverable path. Either README carries the same limits or the code honours"
    + " the README claim. Observed disagreements:\n  - " + reasons.join("\n  - "));
});
