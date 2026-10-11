// Hardening 2026-10-11 - fix round 2, G20 batch. Revision under test: the
// working tree on top of 45366de (branch harden/2026-10-11, suite 514/514/0 at
// that revision). Three of this file's cases FAIL at 45366de and in the working
// tree before the round's fixes; the fourth is the control that keeps them
// honest.
//
// WHAT IS PINNED HERE
//
//   F-1 [High, availability] The file-type guard covered READS and left WRITES
//       exposed. `--out FIFO` on fetch-feeds.mjs, collect-markets.mjs and
//       fetch-page.mjs blocked FOR EVER - measured at 45366de: exit 124 under an
//       external timeout with ZERO stderr - while the same invocation with a
//       regular --out exited 0 and wrote its payload. SKILL.md's Step 3 block
//       names --out on all three, so the DOCUMENTED route never returned and
//       printed nothing: the same severity class as N4, which closed the READ
//       side. The fix applies the regular-file test to the caller-supplied
//       destination before the write: nonexistent or a regular file once links
//       are followed, else exit 2 with a diagnostic naming the path.
//       The AUDIT of every other write site in scripts/ is pinned here too
//       (md-to-items, render-html, update-state and its temp file), each with
//       its measured pre-fix behaviour in the assertion message.
//
//   Residual [Low, pre-existing] D-6 closed the unreadable FILE case; an
//       unreadable DIRECTORY inside the run's own directories was still skipped
//       and the run RECORDED. The fix fails closed, symmetrically: a non-ENOENT
//       readdirSync error refuses with a diagnostic naming the path.
//
// Every case executes the real CLI. FIFO cases are bounded (a hung child is the
// regression), and the byte-count cases run against a loopback origin so the
// payload is deterministic: the expected size is derived from the baseline
// measurement in the assertion, not guessed.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import {
  chmodSync, lstatSync, mkdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { SKILL_ROOT } from "./helpers.mjs";
import { state } from "./fixtures.mjs";
import { gateVerdict } from "../scripts/lib/sections.mjs";

const RUN_DATE = "2026-10-12";
const FLOOR = "2026-10-11";
// A workspace-relative scratch root, NOT the OS temp root, for the same reason
// the g19 batch gives: the F11-3 "one directory over" arm is skipped under a
// shared scratch parent, and the update-state cases here must exercise the
// documented layout.
const SCRATCH_ROOT = join(SKILL_ROOT, ".hardening", "g20-scratch", "tests");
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

/** A briefing BOTH gates refuse, the mutation every batch since f14 has used. */
function refusedBriefing() {
  const base = readFileSync(join(SKILL_ROOT, "examples", "sample-briefing.md"), "utf8");
  let text = base.split("EXAMPLE TECH").join("光明网");
  text = text.split("https://example.com/f").join("https://m.gmw.cn/story-1");
  const from = "- 光明网 - https://m.gmw.cn/story-1";
  return text.split(from).join("- 光明网 - https://totally.example/other");
}

/** A fresh workspace scratch directory. */
function scratchDir(prefix) {
  const dir = join(SCRATCH_ROOT, prefix + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8));
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** One BOUNDED spawnSync of a shipped script: a hung child is the regression. */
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
  };
}

/** One spawn of a shipped script that does not block this process's event loop. */
function runAsync(script, args, opts = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [join(SKILL_ROOT, "scripts", script), ...args], {
      cwd: SKILL_ROOT, stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (d) => { stdout += d; });
    child.stderr.on("data", (d) => { stderr += d; });
    const timer = setTimeout(() => child.kill("SIGKILL"), opts.timeout ?? 30_000);
    child.on("close", (status) => {
      clearTimeout(timer);
      resolve({ script, status, stdout, stderr, ms: 0, hung: false });
    });
  });
}

/** Start a loopback origin for the routes build() returns, and close it with the test. */
async function serve(t, build) {
  const routes = {};
  const server = createServer((req, res) => {
    const route = routes[req.url];
    if (!route) {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("not found");
      return;
    }
    res.writeHead(200, { "content-type": route.type });
    res.end(route.body);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = "http://127.0.0.1:" + server.address().port;
  Object.assign(routes, build(origin));
  t.after(() => new Promise((resolve) => {
    server.closeAllConnections();
    server.close(() => resolve());
  }));
  return origin;
}

const rssItem = (link, title, pubDate) => "<item><title>" + title + "</title><link>" + link
  + "</link><pubDate>" + pubDate + "</pubDate><description><![CDATA[<p>synthetic description</p>]]></description></item>";
const RSS = '<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel><title>Origin</title>'
  + rssItem("https://example.com/one", "Origin story one", "Tue, 29 Sep 2026 10:00:00 GMT")
  + rssItem("https://example.com/two", "Origin story two", "Tue, 29 Sep 2026 11:00:00 GMT")
  + "</channel></rss>";
const PAD = "Synthetic filler sentence that only pads the page past the body floor. ".repeat(8);
const PAGE = '<!doctype html><html><head><title>Origin page</title>'
  + '<meta name="date" content="2026-10-11T09:00:00+08:00"></head><body>'
  + "<h1>Origin headline</h1><p>Body paragraph one.</p><p>" + PAD + "</p></body></html>";

/**
 * The three tools the finding names, each with an invocation that reaches the
 * write and fails its fetch fast on a closed loopback port, so the FIFO case
 * costs milliseconds and needs no server.
 */
const WRITERS = [
  ["fetch-feeds.mjs", (out) => ["--only", "--feeds", "http://127.0.0.1:1/rss", "--timeout", "3000", "--out", out]],
  ["collect-markets.mjs", (out) => ["--instruments", "sp500", "--timeout", "5000", "--out", out]],
  ["fetch-page.mjs", (out) => ["http://127.0.0.1:1/", "--retries", "1", "--timeout", "1000", "--out", out]],
];

/** The verdict every FIFO destination must get: a bounded exit 2, and the pipe still a pipe. */
function assertFifoRefused(r, fifo, what) {
  assert.ok(!r.hung && r.status !== null,
    what + ": a FIFO at --out must not wedge the tool. open() on a pipe blocks until a reader appears, so the write"
    + " blocked for ever and the caller's timeout killed it - the same shape as N4 on the read side. Observed: "
    + r.script + " HUNG for " + r.ms + "ms (error " + (r.error && r.error.code) + "), stdout "
    + JSON.stringify(r.stdout.slice(0, 120)) + ", stderr " + JSON.stringify(r.stderr.slice(0, 200)));
  assert.equal(r.status, 2,
    what + ": a --out that is not a regular file must be refused with exit 2 (the documented exit for a"
    + " caller-supplied path this tool will not open). " + r.script + " exit " + r.status + " in " + r.ms
    + "ms, stdout " + JSON.stringify(r.stdout.slice(0, 120)) + ", stderr " + JSON.stringify(r.stderr.slice(0, 300)));
  // "cannot write" is the wording every collector uses; update-state.mjs phrases
  // its write refusal as "cannot be written as <the role>", mirroring its own
  // read guard ("cannot be read as <the role>"). Both name the path and the
  // reason on one line, which is what the finding requires.
  assert.match(r.stderr, /cannot (?:write|be written)/,
    what + ": the refusal must be a diagnostic, not a silent exit. stderr: " + JSON.stringify(r.stderr));
  assert.ok(r.stderr.includes(fifo),
    what + ": the diagnostic must name the path it refused. stderr: " + JSON.stringify(r.stderr));
  const st = statSync(fifo);
  assert.ok(st.isFIFO(), what + ": nothing may be written to the pipe - it must still be a FIFO. " + fifo);
  assert.equal(st.size, 0, what + ": the pipe must carry no bytes. " + fifo);
}

/** A run laid out the way SCHEMA documents it: OUT holds items, state and document. */
function makeRun(prefix, { lastBriefingDate = FLOOR } = {}) {
  const base = scratchDir(prefix);
  const out = join(base, "out");
  const stage = join(base, "stage");
  mkdirSync(out, { recursive: true });
  mkdirSync(stage, { recursive: true });
  const runStart = join(stage, ".run-start");
  writeFileSync(runStart, "");
  const itemsPath = join(out, ".items.json");
  writeFileSync(itemsPath, "[]\n");
  const statePath = join(out, "briefing-state.json");
  writeFileSync(statePath, JSON.stringify(state({ lastBriefingDate }), null, 2) + "\n");
  const before = readFileSync(statePath);
  return {
    root: base, out, stage, runStart, itemsPath, statePath, before,
    recorded: () => !before.equals(readFileSync(statePath)),
  };
}

function runUpdate(run, { date = RUN_DATE, timeout = 20_000 } = {}) {
  const r = spawnCli("update-state.mjs", ["update", "--state", run.statePath, "--items", run.itemsPath,
    "--out", run.statePath, "--run-start", run.runStart, "--date", date], { timeout });
  return { ...r, recorded: run.recorded(), dump: r.script + " exit " + r.status + " in " + r.ms + "ms | recorded: "
    + run.recorded() + "\n  stderr: " + (r.stderr.trim().split("\n").slice(0, 3).join("\n  ") || "(empty)") };
}

// ===========================================================================
// F-1: a FIFO at --out must return a verdict, not block for ever.
// Measured at 45366de: exit 124 (killed by the caller's timeout) with ZERO
// stderr, for all three tools; fixed: exit 2 in well under a second.
// ===========================================================================

test("F-1: a FIFO at --out is refused by every documented writer instead of blocking for ever", { skip: !MKFIFO }, () => {
  const dir = scratchDir("g20-f1-fifo");
  for (const [script, argsOf] of WRITERS) {
    const fifo = join(dir, script + ".fifo");
    execFileSync("mkfifo", [fifo]);
    assertFifoRefused(spawnCli(script, argsOf(fifo), { timeout: 8_000 }), fifo, script + " --out <fifo>");
  }
});

test("F-1: a regular --out still exits 0 and writes the byte count the baseline revision wrote", async (t) => {
  const dir = scratchDir("g20-f1-bytes");
  const origin = await serve(t, () => ({
    "/rss": { type: "application/xml", body: RSS },
    "/page": { type: "text/html; charset=utf-8", body: PAGE },
  }));

  // Measured at the baseline revision 45366de, with the same fixtures and a
  // 22-byte origin (http://127.0.0.1:38417): 834 bytes for the feed payload and
  // 712 for the page payload. Each payload carries the origin EXACTLY once
  // (feeds[0].url / results[0].url), every other field is fixed by the fixtures,
  // and the wall-clock stamp is a constant-width ISO string - so the size is a
  // pure function of the origin, and a guard that changed the payload at all
  // would move it. The port is dynamic (0), so the expected size is derived.
  const BASELINE_ORIGIN = "http://127.0.0.1:38417";
  const FEEDS_BASELINE_BYTES = 834;
  const PAGE_BASELINE_BYTES = 712;

  const feedsOut = join(dir, "feeds.json");
  const feeds = await runAsync("fetch-feeds.mjs", ["--only", "--feeds", origin + "/rss", "--timeout", "4000",
    "--out", feedsOut]);
  assert.equal(feeds.status, 0, "fetch-feeds with a regular --out must still exit 0: the guard is inert on a path"
    + " that is a regular file or does not exist yet. stderr: " + JSON.stringify(feeds.stderr));
  const feedsBytes = statSync(feedsOut).size;
  const feedsExpected = FEEDS_BASELINE_BYTES - BASELINE_ORIGIN.length + origin.length;
  assert.equal(feedsBytes, feedsExpected, "fetch-feeds must write the SAME payload it wrote before the write guard:"
    + " the guard may not touch bytes. Expected " + feedsExpected + " (" + FEEDS_BASELINE_BYTES + " measured at"
    + " 45366de with a " + BASELINE_ORIGIN.length + "-byte origin, adjusted for this " + origin.length
    + "-byte origin), wrote " + feedsBytes + ". Payload: " + readFileSync(feedsOut, "utf8").slice(0, 200));
  const feedsJson = JSON.parse(readFileSync(feedsOut, "utf8"));
  assert.equal(feedsJson.itemCount, 2, "the fixture premise: both local feed items must be collected");
  assert.equal(feedsJson.feeds[0].status, "ok", "the fixture premise: the local origin must answer");

  const pageOut = join(dir, "page.json");
  const page = await runAsync("fetch-page.mjs", [origin + "/page", "--retries", "1", "--timeout", "4000",
    "--out", pageOut]);
  assert.equal(page.status, 0, "fetch-page with a regular --out must still exit 0. stderr: "
    + JSON.stringify(page.stderr));
  const pageBytes = statSync(pageOut).size;
  const pageExpected = PAGE_BASELINE_BYTES - BASELINE_ORIGIN.length + origin.length;
  assert.equal(pageBytes, pageExpected, "fetch-page must write the SAME payload it wrote before the write guard."
    + " Expected " + pageExpected + ", wrote " + pageBytes);
  assert.equal(JSON.parse(readFileSync(pageOut, "utf8")).results[0].ok, true,
    "the fixture premise: the local page must be fetched");
});

test("F-1: creating a new target and following a symlink to a regular file still work", { skip: !MKFIFO }, () => {
  const dir = scratchDir("g20-f1-preserve");
  for (const [script, argsOf] of WRITERS) {
    // (a) A destination that does not exist yet: the create route, unchanged.
    const fresh = join(dir, script + ".fresh.json");
    const created = spawnCli(script, argsOf(fresh), { timeout: 30_000 });
    assert.notEqual(created.status, 2, script + ": creating a nonexistent --out target must keep its old route;"
      + " the guard returns on ENOENT and writeFileSync creates the file. exit " + created.status
      + ", stderr " + JSON.stringify(created.stderr.slice(0, 300)));
    assert.ok(statSync(fresh).size > 0, script + ": the new target must carry the payload");

    // (b) A symlink to a regular file: statSync follows it, so the guard sees a
    //     regular file and the write goes through the link exactly as before.
    const target = join(dir, script + ".target.json");
    writeFileSync(target, "");
    const link = join(dir, script + ".link.json");
    symlinkSync(target, link);
    const through = spawnCli(script, argsOf(link), { timeout: 30_000 });
    assert.notEqual(through.status, 2, script + ": a --out that is a symbolic link to a REGULAR file must still be"
      + " written - the test is statSync(), which follows the link. exit " + through.status + ", stderr "
      + JSON.stringify(through.stderr.slice(0, 300)));
    assert.ok(statSync(target).size > 0, script + ": the write must land on the link's target");
    assert.ok(lstatSync(link).isSymbolicLink(), script + ": the link must still be a link (inputs are not replaced)");

    // (c) A symlink to a FIFO is refused exactly like the FIFO itself.
    const fifoTarget = join(dir, script + ".fifo-target");
    execFileSync("mkfifo", [fifoTarget]);
    const fifoLink = join(dir, script + ".fifo-link");
    symlinkSync(fifoTarget, fifoLink);
    assertFifoRefused(spawnCli(script, argsOf(fifoLink), { timeout: 8_000 }), fifoLink, script + " --out <link-to-fifo>");
  }
});

// ===========================================================================
// F-1 AUDIT: every other write site in scripts/, and the pre-fix behaviour each
// measured. md-to-items, render-html and update-state are not named by the
// finding, so they are pinned as one case with the measurement that made them
// worth changing.
// ===========================================================================

test("F-1 audit: md-to-items, render-html and update-state refuse a non-regular destination too", { skip: !MKFIFO }, () => {
  const dir = scratchDir("g20-f1-audit");
  const md = join(dir, "briefing.md");
  writeFileSync(md, refusedBriefing());

  // md-to-items: measured at 45366de it did NOT block - it removes --out before
  // it writes - but it silently REPLACED the caller's pipe with a regular index
  // and exited 0. The guard now runs before that removal, so the pipe is refused
  // rather than destroyed.
  const mdFifo = join(dir, "items.fifo");
  execFileSync("mkfifo", [mdFifo]);
  const mdRes = spawnCli("md-to-items.mjs", [md, "--out", mdFifo], { timeout: 8_000 });
  assertFifoRefused(mdRes, mdFifo, "md-to-items --out <fifo>");

  // render-html: measured at 45366de it exited 0 in ~0.1 s because it writes
  // <out>.<pid>.tmp and RENAMES over the target - so a pipe at the deliverable
  // path was silently replaced by the HTML file instead of blocking. The guard
  // refuses it now, and the rename is no longer reached.
  const htmlFifo = join(dir, "briefing.fifo.html");
  execFileSync("mkfifo", [htmlFifo]);
  const htmlRes = spawnCli("render-html.mjs", [md, "--out", htmlFifo], { timeout: 15_000 });
  assertFifoRefused(htmlRes, htmlFifo, "render-html --out <fifo>");

  // update-state, two shapes:
  //   (a) --out is the FIFO: measured at 45366de exit 0 - the state is written
  //       to <out>.tmp and renamed over it, silently replacing the pipe.
  //   (b) <out>.tmp is the FIFO: measured at 45366de exit 124, ZERO stderr -
  //       writeFileSync blocked in open() on the temp file for ever. This is the
  //       real WEDGE among the audited sites, and the reason the guard sits on
  //       both names.
  const run = makeRun("g20-f1-audit-run");
  const stateFifo = join(dir, "state.fifo");
  execFileSync("mkfifo", [stateFifo]);
  const updA = spawnCli("update-state.mjs", ["update", "--state", run.statePath, "--items", run.itemsPath,
    "--out", stateFifo, "--run-start", run.runStart, "--date", RUN_DATE], { timeout: 8_000 });
  assertFifoRefused(updA, stateFifo, "update-state --out <fifo>");

  const runB = makeRun("g20-f1-audit-tmp");
  const tmpFifo = runB.statePath + ".tmp";
  execFileSync("mkfifo", [tmpFifo]);
  const updB = spawnCli("update-state.mjs", ["update", "--state", runB.statePath, "--items", runB.itemsPath,
    "--out", runB.statePath, "--run-start", runB.runStart, "--date", RUN_DATE], { timeout: 8_000 });
  assert.ok(!updB.hung && updB.status !== null,
    "update-state: a FIFO at the state TEMP name must not wedge the command. writeFileSync() opens the temp file"
    + " with O_CREAT|O_TRUNC, and open() on a pipe blocks until a reader appears - measured at 45366de as exit 124"
    + " with zero stderr. Observed: HUNG for " + updB.ms + "ms");
  assert.equal(updB.status, 2, "update-state must refuse a temp destination it cannot write as a regular file."
    + " exit " + updB.status + " in " + updB.ms + "ms, stderr " + JSON.stringify(updB.stderr.slice(0, 300)));
  assert.match(updB.stderr, /cannot be written as the state temp file/,
    "the diagnostic must name the temp file it refused as the temp file. stderr: " + JSON.stringify(updB.stderr));
  assert.ok(statSync(tmpFifo).isFIFO(), "nothing may be written to the refused temp pipe");
  assert.ok(!runB.recorded(), "a refused run must not write the state. " + runB.statePath);
});

// ===========================================================================
// Residual [Low, fail-open]: an unreadable DIRECTORY inside the run's own
// directories. Measured at 45366de: readdirSync's EACCES was swallowed, the
// walk skipped the directory, and the run RECORDED - the unreadable FILE case
// D-6 closed, one level up. Fixed: fail closed, with the path named.
// ===========================================================================

test("Residual: an unreadable directory inside the run's own directories refuses instead of recording", () => {
  const refused = refusedBriefing();
  assert.ok(gateVerdict(refused).length > 0,
    "fixture premise: the refused fixture must be genuinely refused by gateVerdict(), so a recorded run below is a"
    + " fail-open and not a clean run");

  // The finding's shape: $OUT/hidden is chmod 000 and holds the run's own refused
  // briefing-<run date>.md.
  const hidden = makeRun("g20-resid-hidden");
  mkdirSync(join(hidden.out, "hidden"), { recursive: true });
  writeFileSync(join(hidden.out, "hidden", "briefing-" + RUN_DATE + ".md"), refused);
  chmodSync(join(hidden.out, "hidden"), 0o000);
  const upd = runUpdate(hidden);
  chmodSync(join(hidden.out, "hidden"), 0o755); // leave the scratch removable
  assert.ok(upd.status === 0 || upd.status === 2,
    "fixture premise: the run must reach the record guard's own decision (exit 0 or 2). " + upd.dump);
  assert.equal(upd.status, 2, "an unreadable directory inside the run's own directories must REFUSE, not be skipped:"
    + " the guard cannot see whether it holds the run's own refused document, so it must rule on it rather than pass"
    + " it. Measured at 45366de: exit 0, recorded - the fail-open this closes. " + upd.dump);
  assert.match(upd.stderr, /cannot read the directory/,
    "the refusal must say what it could not read. stderr: " + JSON.stringify(upd.stderr));
  assert.ok(upd.stderr.includes(join(hidden.out, "hidden")),
    "the diagnostic must name the directory. stderr: " + JSON.stringify(upd.stderr));
  assert.ok(!upd.recorded, "a refused run must not write the state. " + upd.dump);

  // Control 1: the SAME layout with a READABLE directory is refused too - by the
  // document inside it. This is the pre-existing behaviour the residual must not
  // regress, and it is what makes the case above about readability rather than
  // about the directory existing.
  const readable = makeRun("g20-resid-readable");
  mkdirSync(join(readable.out, "inner"), { recursive: true });
  writeFileSync(join(readable.out, "inner", "briefing-" + RUN_DATE + ".md"), refused);
  const ctrl1 = runUpdate(readable);
  assert.equal(ctrl1.status, 2, "control: a refused document in a READABLE own subdirectory must still refuse. "
    + ctrl1.dump);
  assert.ok(!ctrl1.recorded, "control: nothing may be written. " + ctrl1.dump);

  // Control 2: a readable directory holding nothing records normally, so the
  // refusal above is not simply "a subdirectory exists".
  const empty = makeRun("g20-resid-empty");
  mkdirSync(join(empty.out, "inner"), { recursive: true });
  const ctrl2 = runUpdate(empty);
  assert.equal(ctrl2.status, 0, "control: a readable subdirectory holding no briefing-shaped document must record"
    + " exactly as it did before. " + ctrl2.dump);
  assert.ok(ctrl2.recorded, "control: the run must write the state. " + ctrl2.dump);

  // Control 3 [the trade, pinned on purpose]: an UNREADABLE EMPTY directory
  // refuses as well. The guard cannot read it, so it cannot tell an empty
  // directory from one holding the run's refused document; failing closed on
  // both is the same trade D-6 makes for an unreadable FILE, and the alternative
  // - reading the directory and trusting what is visible - is the fail-open
  // above. A future change that makes this record reopens the finding.
  const blind = makeRun("g20-resid-blind");
  mkdirSync(join(blind.out, "hidden"), { recursive: true });
  chmodSync(join(blind.out, "hidden"), 0o000);
  const ctrl3 = runUpdate(blind);
  chmodSync(join(blind.out, "hidden"), 0o755);
  assert.equal(ctrl3.status, 2, "control: an unreadable directory refuses even when it looks empty - the guard"
    + " cannot see into it. " + ctrl3.dump);
  assert.ok(!ctrl3.recorded, "control: nothing may be written. " + ctrl3.dump);
});
