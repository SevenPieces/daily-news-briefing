// Hardening 2026-10-11 - fix round 2, G20 batch. Revision under test: the
// working tree on top of 45366de (branch harden/2026-10-11, suite 514/514/0 at
// that revision).
//
// F-7 (fix round 4): FIVE of this file's cases FAIL at 45366de, measured by
// running THIS file in a 45366de worktree, and they are:
//   1. "F-1: a FIFO at --out is refused by every documented writer instead of
//      blocking for ever" (all three tools hang);
//   2. "F-1: creating a new target and following a symlink to a regular file
//      still work" (the symlink-to-FIFO half hangs);
//   3. "F-3: a character device destination is accepted, and the refusal names
//      the shape it refused";
//   4. "F-4: a --out with a trailing separator is refused with exit 2 and a
//      diagnostic on all three tools";
//   5. "F-1 audit: md-to-items, render-html and update-state refuse a
//      non-regular destination too".
// Two PASS at 45366de: the byte-count control and - the correction the previous
// header owed - "F-2: an unreadable directory does not stop a run, and an
// unreadable FILE at the run's name still does". The previous header said FOUR
// and named the F-2 case as failing, which is wrong in both directions.
//
// R-c, CORRECTED (fix round 9). "The exact run: 7 tests, 2 pass, 5 fail" is the
// count of an EARLIER revision of this file: it held seven tests between 7297425
// and 6cf414a. THIS file - the one that ships, and the one the five cases above
// are listed from - holds EIGHT, and the measured run at 45366de is
//
//     tests 8 / pass 2 / fail 6
//
// (command: copy this file into a 45366de worktree and run it). The failure set
// is the five cases listed above plus "F-3: a listable-but-unsearchable directory
// refuses a run-name document, and nothing else", which 45366de did not yet
// satisfy. Measured cross-checks: the same eight-test file at 7297425 gives
// 7 pass / 1 fail, and the seven-test revision's own file at 45366de gives
// 7 pass / 0 fail - so the stale figure was quoted against both the wrong file
// version and the wrong revision. At HEAD this file is 8 tests / 8 pass. All
// three numbers are measured, with their commands, in the fix-round-9 report's
// R-c section.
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
//       and the run RECORDED. This batch first shipped a fail-CLOSE there (a
//       non-ENOENT readdirSync error refused the whole run); fix round 3
//       REVERSED it, and the reversal is what ships, so this header states the
//       behaviour the cases below assert: the walk STEPS OVER a directory it
//       cannot list, so a document inside it is not found and the run records,
//       while an unreadable FILE at the run's own name still REFUSES (D-6), and
//       a document under the run's own name that a LISTING resolved but the
//       guard cannot stat still refuses (F-3, listable-but-unsearchable).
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
import { SKILL_ROOT, trackTempDir, withOrphanSweep } from "./helpers.mjs";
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

/** One BOUNDED spawnSync of a shipped script: a hung child is the regression.
 *  `opts.env` is passed through only when a row supplies it (round 38: the collect-markets
 *  arms get a dead proxy so their LIVE fetch cannot eat the fixture's cap - see FETCHLESS_ENV),
 *  so every other call keeps the ambient environment exactly as before. */
function spawnCli(script, args, opts = {}) {
  const timeout = opts.timeout ?? 30_000;
  const started = Date.now();
  const r = spawnSync(process.execPath, [join(SKILL_ROOT, "scripts", script), ...args], {
    encoding: "utf8", cwd: SKILL_ROOT, timeout, ...(opts.env ? { env: opts.env } : {}),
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
 * write fast, so the FIFO case costs milliseconds and needs no server.
 *
 * collect-markets IS THE ONE THAT DOES NOT FETCH LOOPBACK (round 38, SW49-F8). The old
 * sentence here said all three "fail their fetch fast on a closed loopback port"; that was
 * FALSE for this arm - `--instruments sp500` goes to the REAL quote host, and the only
 * bound on it is the collector's own budget: node's fetch abort at `--timeout`, then the
 * curl fallback at `-m max(5, --timeout)` seconds (collect-markets.mjs getJson/curlJson).
 * MEASURED on this host: 972-1340 ms unloaded (5 samples) - but 8085 ms in raw3 of the
 * round-38 baseline, where the fixture's 8 s cap expired WHILE THE COLLECTOR WAS STILL
 * FETCHING and this row reported a FIFO that "HUNG for 8010 ms" for a guard the child had
 * not reached yet. The cap was clocking the network, not the guard.
 *
 * FETCHLESS_ENV takes the network OUT of that measurement instead of budgeting for it: a
 * dead proxy on 127.0.0.1:1 for node's fetch (NODE_USE_ENV_PROXY) and for curl's fallback,
 * so both fail in ~0 ms and the guard is reached in milliseconds. MEASURED with it: all
 * three writers exit 2 in 40-59 ms (6 samples each, 18 total, idle host, load 0.55) and in
 * 59-218 ms under one CPU spinner per core (8 samples each, 24 total, 14 spinners on 14
 * cores, /proc/loadavg 8.21-8.83 with 15-16 tasks runnable) with the SAME FIFO diagnostic,
 * so the row still measures the guard's own answer. Round 39's loaded envelope (80-194 ms,
 * 15 samples) did NOT reproduce at its lower bound - round 40 measured 59 ms under load - so
 * it is replaced by the range above; the round-39 verifier's two independent loaded repeats
 * (45-119 ms, 18 samples, load 6.42-8.18; 46-116 ms, 15 samples, load 4.44) fall inside it.
 * It is a LOAD-SENSITIVE timing, not a bound (round 38 measured 52-73 ms on an idle host;
 * the sweep measured 116-165 ms under light load). NO_PROXY is cleared because a host that
 * exempts 127.0.0.1 would send the request straight out again.
 */
const FETCHLESS_ENV = { ...process.env,
  HTTPS_PROXY: "http://127.0.0.1:1", HTTP_PROXY: "http://127.0.0.1:1",
  https_proxy: "http://127.0.0.1:1", http_proxy: "http://127.0.0.1:1",
  NO_PROXY: "", no_proxy: "", NODE_USE_ENV_PROXY: "1" };
/** The watchdog for a --out arm of the two writers whose fetch cannot clock the network:
 *  fetch-feeds and fetch-page both answer the dead loopback port in ~50 ms, so the baseline
 *  8 s is the whole timing bound they need (round 39, SW50-F2 - raising it to 30 s for every
 *  writer made a ~20 s blocking regression GREEN for these two, whose row has no other
 *  timing bound). */
const FIFO_ARM_BASELINE = 8_000;
/** The watchdog for COLLECT-MARKETS' --out arms, the one writer that needs more than the
 *  baseline. It is a WATCHDOG, not a budget: with FETCHLESS_ENV the arm answers in ~70 ms.
 *  30 s is the collector's no-proxy fallback bound (node's 5 s abort plus curl's `-m 5`)
 *  times three, so even a host where the proxy channel does not take effect cannot turn
 *  slowness into a FIFO verdict. */
const FIFO_ARM_TIMEOUT = 30_000;
const WRITERS = [
  ["fetch-feeds.mjs", (out) => ["--only", "--feeds", "http://127.0.0.1:1/rss", "--timeout", "3000", "--out", out], null, FIFO_ARM_BASELINE],
  ["collect-markets.mjs", (out) => ["--instruments", "sp500", "--timeout", "5000", "--out", out], FETCHLESS_ENV, FIFO_ARM_TIMEOUT],
  ["fetch-page.mjs", (out) => ["http://127.0.0.1:1/", "--retries", "1", "--timeout", "1000", "--out", out], null, FIFO_ARM_BASELINE],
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

test("F-1: a FIFO at --out is refused by every documented writer instead of blocking for ever", { skip: !MKFIFO }, (t) => {
  // ROUND 29 (S40-3): a fetch-page child that dies before its own finally leaves its
  // scratch directory behind, so this row sweeps them instead of leaving them in
  // os.tmpdir(). CORRECTED IN ROUND 38: the round-29 note said the 8 s cap KILLS the
  // fetch-page arm "on purpose". MEASURED on the current bytes, that arm exits 2 in 48-49 ms
  // (2 samples) - it is not killed - and it still leaves ONE fetch-page-* directory per run
  // (2 runs measured, 2 children), because the scratch directory is made on the way to the
  // write. The sweep is needed either way; what changed is that the cap no longer decides
  // when a child dies.
  return withOrphanSweep(t, "F-1 FIFO", () => {
  const dir = scratchDir("g20-f1-fifo");
  for (const [script, argsOf, env, armTimeout] of WRITERS) {
    const fifo = join(dir, script + ".fifo");
    execFileSync("mkfifo", [fifo]);
    assertFifoRefused(spawnCli(script, argsOf(fifo), { timeout: armTimeout, env }), fifo,
      script + " --out <fifo>");
  }
  });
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
  // SW50-F4 (round 39) - A RECORDED COVERAGE CHANGE, not a narrowed assertion. Passing
  // FETCHLESS_ENV to these arms (round 38) means collect-markets reaches the create and symlink
  // routes with EVERY INSTRUMENT UNAVAILABLE: it exits 1 and writes the all-unavailable payload
  // where it used to exit 0 with live quotes. The asserted properties are unchanged (status
  // !== 2, size > 0, the link is still a link), but a SUCCESSFUL collection no longer exercises
  // these two routes for this writer. Restoring one is not cheap and was not attempted: the
  // collector has no env override for its quote hosts (scripts/collect-markets.mjs reads no
  // process.env at all) and no fixture in tests/ speaks the quote API - the byte-count control
  // above uses a loopback origin for fetch-feeds/fetch-page only. So the outage payload is what
  // this row exercises, and it is recorded here rather than left implicit.
  for (const [script, argsOf, env, armTimeout] of WRITERS) {
    // (a) A destination that does not exist yet: the create route, unchanged.
    const fresh = join(dir, script + ".fresh.json");
    const created = spawnCli(script, argsOf(fresh), { timeout: armTimeout, env });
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
    const through = spawnCli(script, argsOf(link), { timeout: armTimeout, env });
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
    assertFifoRefused(spawnCli(script, argsOf(fifoLink), { timeout: armTimeout, env }), fifoLink,
      script + " --out <link-to-fifo>");
  }
});

// ===========================================================================
// F-3 [Low]: the write guard was too WIDE, and its diagnostic was FALSE about
// what it refused. Measured: fs.writeFileSync('/dev/null','x') succeeds and
// returns immediately, so a blanket "not a regular file" test refused a
// destination that can neither wedge nor misreport, and told the caller it
// "would block or misreport the write". Narrowed to what can actually wedge
// open() (a FIFO, a socket) or fail with EISDIR (a directory); a character
// device is accepted again.
// ===========================================================================

test("F-3: a character device destination is accepted, and the refusal names the shape it refused", { skip: !MKFIFO }, () => {
  const dir = scratchDir("g20-f3-chardev");
  // The three character devices this run can write to. /dev/stdout is the same
  // character device class in a terminal; here the child's stdout is the pipe
  // spawnSync reads, so the payload is observable on r.stdout.
  for (const device of ["/dev/null", "/dev/zero"]) {
    for (const [script, argsOf] of WRITERS) {
      const r = spawnCli(script, argsOf(device), { timeout: 30_000 });
      assert.ok(!r.hung && r.status !== 2, script + " --out " + device + " must be ACCEPTED: it is a character"
        + " device, writeFileSync returns immediately and the destination is not misreported. Measured at 407052a:"
        + " exit 2 with the claim that it \"would block or misreport the write\", which is false for " + device
        + ". exit " + r.status + " in " + r.ms + "ms, stderr " + JSON.stringify(r.stderr.slice(0, 300)));
      assert.doesNotMatch(r.stderr, /cannot write/, script + " --out " + device + ": the guard must not refuse it."
        + " stderr: " + JSON.stringify(r.stderr.slice(0, 300)));
    }
  }
  // /dev/stdout: the write must actually LAND, not merely be allowed.
  //
  // This is the shape that made the narrowing more than a type test.
  // statSync("/dev/stdout") resolves through /proc/self/fd to whatever the
  // caller's stdout IS - a character device on a terminal, a PIPE under a
  // redirect - and a guard that refused "what the path resolves to" told a
  // pipeline run it could not write to its own stdout (at 407052a: exit 2,
  // "cannot write /dev/stdout" claiming a pipe would block for ever).
  //
  // TWO environment facts are measured here and neither is a property of the
  // guard:
  //
  //   (1) Node's captured-pipe transport is a libuv SOCKETPAIR, and
  //       fs.writeFileSync("/dev/stdout") on a socket raises ENXIO - measured on
  //       this host: "fd1 is socket:[...] | ERR ENXIO open '/dev/stdout'". So an
  //       assertion that expects a payload on a captured stdout cannot pass here
  //       whatever the guard does. What CAN be asserted on that transport is
  //       that the failure is not the guard's refusal.
  //   (2) With fd 1 a real file (or a real pipe), /dev/stdout is writable and the
  //       payload lands: measured, 461 bytes of JSON in the redirect target.
  //       That is the positive half, run under bash so the child inherits a real
  //       file rather than the harness socket.
  const collector = WRITERS.find(([s]) => s === "collect-markets.mjs");
  const captured = spawnCli(collector[0], collector[1]("/dev/stdout"), { timeout: 30_000 });
  assert.doesNotMatch(captured.stderr, /cannot write/,
    "the guard must ACCEPT /dev/stdout: the shape statSync sees there is the caller's own stdout, not a leftover pipe"
    + " at a named destination. stderr: " + JSON.stringify(captured.stderr.slice(0, 300)));
  if (captured.status === 0) {
    assert.match(captured.stdout, /"instruments"/,
      "when the transport allows the write, the payload must reach /dev/stdout. stdout: "
      + JSON.stringify(captured.stdout.slice(0, 200)));
  } else {
    assert.match(captured.stderr, /ENXIO/,
      "on this host a captured stdout is a libuv socketpair, and opening /dev/stdout on a socket fails with ENXIO"
      + " before any of this tool's code writes - measured at both 45366de and 407052a (where the guard refused"
      + " first) and on the fixed tree. Any other failure is not that artefact. status " + captured.status
      + ", stderr " + JSON.stringify(captured.stderr.slice(0, 300)));
  }
  // The positive half, on a real file: bash redirects the child's stdout, so
  // /dev/stdout resolves to that file and the payload must land in it.
  //
  // ROUND 40 (V39-F2): THIS HALF IS CLOCKED BY THE LIVE NETWORK TOO - these are the ambient
  // fetches, and the assertion below requires exit 0, which only a successful quote fetch
  // produces. The FETCHLESS_ENV the refusal arms use cannot be passed here: with it every
  // instrument is unavailable, so the collector exits 1 with the 793-byte all-unavailable
  // payload (MEASURED 3/3, 55-58 ms). That variant does preserve the two properties this half
  // tests (no "cannot write", the payload with "instruments" in it, the bytes in the redirect
  // target), but it cannot hold status 0, and dropping that assertion would weaken the row. So
  // the dependency is RECORDED, not removed: under a quote outage this row reds at
  // `1 !== 0` and the Gate must read that red as environmental.
  const stdoutPath = join(dir, "via-dev-stdout.json");
  writeFileSync(stdoutPath, "");
  const realStdout = spawnSync("bash",
    ["-c", "exec " + [process.execPath, join(SKILL_ROOT, "scripts", collector[0]),
      ...collector[1]("/dev/stdout")].map((a) => JSON.stringify(a)).join(" ")
      + " > " + JSON.stringify(stdoutPath)], { encoding: "utf8", timeout: 40_000 });
  assert.equal(realStdout.status, 0,
    "collect-markets --out /dev/stdout must succeed when stdout is a real file: bash's redirect is the shape a"
    + " pipeline run gives it. exit " + realStdout.status + ", stderr "
    + JSON.stringify((realStdout.stderr || "").slice(0, 300)));
  assert.match(readFileSync(stdoutPath, "utf8"), /"instruments"/,
    "the payload written through /dev/stdout must land in the redirect target. bytes: "
    + statSync(stdoutPath).size);

  // The refusal must name the shape it refused, and must not claim a cause it
  // never measured. A FIFO is still refused: that is the F-1 rule, unchanged.
  const fifo = join(dir, "collector.fifo");
  execFileSync("mkfifo", [fifo]);
  // ROUND 39 (F38-V1): FETCHLESS_ENV, exactly as the F-1 row passes it (collector[2]). Without
  // it this call is byte-identical to the F-1 arm that measured 8085 ms in the round-38 baseline
  // under this same 8 000 ms cap - a red on unmodified bytes, fail-closed but not deterministic.
  const refused = spawnCli(collector[0], collector[1](fifo), { timeout: 8_000, env: collector[2] });
  assertFifoRefused(refused, fifo, "collect-markets --out <fifo>, after the F-3 narrowing");
  assert.match(refused.stderr, /pipe \(FIFO\)|FIFO|socket|directory/,
    "the diagnostic must name the shape it refused (a pipe, a socket or a directory) instead of the false"
    + " \"would block or misreport\" claim. stderr: " + JSON.stringify(refused.stderr.slice(0, 300)));
  assert.doesNotMatch(refused.stderr, /would block or misreport the write/,
    "the false causal claim must be gone: it was never true of the shapes the guard actually refused."
    + " stderr: " + JSON.stringify(refused.stderr.slice(0, 300)));

  // A directory is still refused (it fails with EISDIR, a message that does not
  // name the destination's real defect).
  const asDir = join(dir, "adir");
  mkdirSync(asDir, { recursive: true });
  const dirRefused = spawnCli(collector[0], collector[1](asDir), { timeout: 8_000, env: collector[2] });
  assert.equal(dirRefused.status, 2, "a directory destination must still be refused with exit 2. exit "
    + dirRefused.status + ", stderr " + JSON.stringify(dirRefused.stderr.slice(0, 300)));
});

// ===========================================================================
// F-4 [Low]: --out <missing-path/> (a TRAILING SEPARATOR). Measured at 45366de
// and at 407052a: collect-markets and fetch-feeds exited 1 with a raw
// "EISDIR: illegal operation on a directory", and no diagnostic named the
// destination - the earlier round's claim that a non-regular destination exits
// 2 with a diagnostic was false for this shape. The guard now refuses it.
// ===========================================================================

test("F-4: a --out with a trailing separator is refused with exit 2 and a diagnostic on all three tools", () => {
  const dir = scratchDir("g20-f4-trailing");
  for (const [script, argsOf] of WRITERS) {
    const dest = join(dir, script + "-nope") + "/";
    const r = spawnCli(script, argsOf(dest), { timeout: 30_000 });
    assert.ok(!r.hung && r.status !== null, script + " --out <dir/> must return a verdict. exit " + r.status
      + " in " + r.ms + "ms, stderr " + JSON.stringify(r.stderr.slice(0, 300)));
    assert.equal(r.status, 2, script + " --out <missing-path/> must exit 2 with a diagnostic: a path that ends in a"
      + " separator never names the regular file this tool writes. Measured at 45366de and 407052a: exit 1"
      + " (collect-markets, fetch-feeds) with the raw EISDIR error, and exit 2 (fetch-page) through its older"
      + " catch. exit " + r.status + ", stderr " + JSON.stringify(r.stderr.slice(0, 300)));
    assert.match(r.stderr, /path separator|regular file/,
      script + ": the diagnostic must name the rule, not the raw EISDIR error. stderr: "
      + JSON.stringify(r.stderr.slice(0, 300)));
    assert.ok(r.stderr.includes("nope") || r.stderr.includes(dest),
      script + ": the diagnostic must name the destination it refused. stderr: "
      + JSON.stringify(r.stderr.slice(0, 300)));
  }
});

// ===========================================================================
// F-1 AUDIT: every other write site in scripts/, and the pre-fix behaviour each
// measured. md-to-items, render-html and update-state are not named by the
// finding, so they are pinned as one case with the measurement that made them
// worth changing.
//
// F-5 [NOTE, fix round 3]: `update-state.mjs plan` has NO --out write site, and
// the audit must not be read as saying it has one. update-state.mjs writes its
// state through writeStateAtomic(path, data), which is called with the --state
// path, and the only other sink in either command is process.stdout: `plan`
// prints {"command":"plan","statePath":...,"window":...} and returns. So
// `plan --out FIFO` exits 0, prints that JSON and leaves the FIFO intact - the
// flag is PARSED (the usage line lists it, and the update path's refusal message
// echoes it) and then never opened. That is a documented-route note, not a
// finding: SKILL.md's Step 4 block calls plan without --out, and there is nothing
// at that name for the write guard to protect. The two sites that DO take the
// caller's name are the ones audited below: `update --out` (written through the
// same atomic rename) and <out>.tmp, which is where the wedge was.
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
// Residual [Low, fail-open] -> REVERSED (fix round 3, F-2). An unreadable
// DIRECTORY inside the run's own directories. Measured at 45366de: readdirSync's
// EACCES was swallowed, the walk skipped the directory, and the run RECORDED -
// the unreadable FILE case D-6 closed, one level up. The round that closed this
// failed CLOSED instead: a non-ENOENT readdirSync error refused the whole run.
//
// MEASURED AT 407052a, and the reason the fix is REVERSED: an unreadable EMPTY
// subdirectory inside $OUT with NO refused document anywhere - and the same for a
// README-only directory and an unreadable directory at depth 2 - made the
// documented Step-6 chain exit 2 with no escape hatch. A chmod-000 scratch
// directory, a root-owned directory left by an unpacking tool, or any stale tree
// inside $OUT now HARD-STOPS a healthy run, which is the error class the
// containment ruling exists to prevent. The fail-open it closed needs an
// unreadable directory that ALSO holds a refused run-date document: exotic, and
// a run that only records. Blast radius decides it.
//
// The behaviour is now the documented one: the walk STEPS OVER a directory it
// cannot list, so a document inside it is not found (reference/output-contract.md
// states this boundary in words), while an unreadable FILE at the run's own name
// still REFUSES (D-6). Both directions are pinned below.
// ===========================================================================

test("F-2: an unreadable directory does not stop a run, and an unreadable FILE at the run's name still does", () => {
  const refused = refusedBriefing();
  assert.ok(gateVerdict(refused).length > 0,
    "fixture premise: the refused fixture must be genuinely refused by gateVerdict(), so a recorded run below is a"
    + " fail-open and not a clean run");

  // The finding's shape: $OUT/hidden is chmod 000 and holds the run's own refused
  // briefing-<run date>.md.
  // (a) THE REVERSAL. The finding's own shape: $OUT/hidden is chmod 000 and holds
  //     the run's own refused briefing-<run date>.md. The walk cannot list it, so
  //     the document inside is NOT found and the run RECORDS - the documented
  //     boundary, pinned here as the behaviour a reader is told to expect.
  const hidden = makeRun("g20-f2-hidden-doc");
  mkdirSync(join(hidden.out, "hidden"), { recursive: true });
  writeFileSync(join(hidden.out, "hidden", "briefing-" + RUN_DATE + ".md"), refused);
  chmodSync(join(hidden.out, "hidden"), 0o000);
  const upd = runUpdate(hidden);
  chmodSync(join(hidden.out, "hidden"), 0o755); // leave the scratch removable
  assert.equal(upd.status, 0, "an unreadable directory must NOT by itself stop a healthy run: the walk steps over a"
    + " directory it cannot list, so a document inside it is not found and the run RECORDS. Measured at 407052a:"
    + " exit 2 with \"cannot read the directory\", which hard-stopped the documented Step-6 chain on a chmod-000"
    + " scratch directory that held no refused document at all - the fail-close this round reverses. " + upd.dump);
  assert.ok(upd.recorded, "the run must write the state, as the contract now states. " + upd.dump);
  assert.ok(!/cannot read the directory/.test(upd.stderr),
    "no directory-read refusal may be emitted for this shape any more. stderr: " + JSON.stringify(upd.stderr));

  // (b) THE BLAST-RADIUS DIRECTION the reversal turns on: the same unreadable
  //     directory EMPTY of any refused document. At 407052a this alone refused
  //     the run; an unreadable directory the run never put anything in must not
  //     be able to stop it.
  const blind = makeRun("g20-f2-blind");
  mkdirSync(join(blind.out, "hidden"), { recursive: true });
  chmodSync(join(blind.out, "hidden"), 0o000);
  const ctrl3 = runUpdate(blind);
  chmodSync(join(blind.out, "hidden"), 0o755); // leave the scratch removable
  assert.equal(ctrl3.status, 0, "an unreadable EMPTY directory must not stop the run either: it can hold nothing,"
    + " and failing closed on it is what refused healthy runs at 407052a. " + ctrl3.dump);
  assert.ok(ctrl3.recorded, "control: the run must write the state. " + ctrl3.dump);

  // (c) THE OTHER DIRECTION, so the reversal cannot be read as "readability is
  //     ignored": an unreadable FILE carrying the run's OWN date name still
  //     REFUSES. That is the D-6 arm (readsAsBriefing), which the reversal does
  //     not touch - a file the walk already resolved is evidence in hand, while a
  //     directory it cannot list is a region it never reached. The same shape is
  //     pinned by the g19 D-6 case under a non-run name.
  const ownFile = makeRun("g20-f2-unreadable-run-name");
  const ownDoc = join(ownFile.out, "briefing-" + RUN_DATE + ".md");
  writeFileSync(ownDoc, refused);
  chmodSync(ownDoc, 0o000);
  const ctrl4 = runUpdate(ownFile);
  chmodSync(ownDoc, 0o644);
  assert.equal(ctrl4.status, 2, "control: an unreadable document at the RUN'S OWN name must still refuse - the"
    + " reversal is about a directory the walk cannot list, not about readability in general. " + ctrl4.dump);
  assert.ok(!ctrl4.recorded, "control: nothing may be written for an unreadable run document. " + ctrl4.dump);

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
});
// ===========================================================================
// F-3 [Medium] (fix round 4): a LISTABLE but not SEARCHABLE directory - read
// without execute, mode 0400 - hides a refused document sitting under the RUN'S
// OWN NAME. Measured at 7297425: readdirSync SUCCEEDS on a 0400 directory and
// returns the child, but statSync on the child raises EACCES, and the walk's
// "if (!isReadableFile(full)) continue;" skipped it BEFORE readsAsBriefing()'s
// D-6 catch could see it - so the run RECORDED. The contract's D-6 sentence
// says a document the guard resolved by name and could not read is refused,
// never skipped; the fix fails closed for the run's OWN NAME only. The
// previous round's reversal STANDS for everything else: a directory the walk
// cannot LIST, or any other unreadable name, must still not stop a run.
// ===========================================================================

test("F-3: a listable-but-unsearchable directory refuses a run-name document, and nothing else", () => {
  const refused = refusedBriefing();
  assert.ok(gateVerdict(refused).length > 0,
    "fixture premise: the refused fixture must be genuinely refused by gateVerdict(), so a refusal below is about"
    + " the unsearchable directory and not about a clean document");

  // (a) THE FINDING. $OUT/hidden is mode 0400 (listable, not searchable) and holds
  //     a refused briefing-<run date>.md. The listing resolves the document BY
  //     NAME; the stat that cannot read it is what the D-6 sentence covers.
  const hidden = makeRun("g20-f3-listable");
  mkdirSync(join(hidden.out, "hidden"), { recursive: true });
  writeFileSync(join(hidden.out, "hidden", "briefing-" + RUN_DATE + ".md"), refused);
  chmodSync(join(hidden.out, "hidden"), 0o400);
  const upd = runUpdate(hidden);
  chmodSync(join(hidden.out, "hidden"), 0o755); // leave the scratch removable
  assert.equal(upd.status, 2, "a document at the RUN'S OWN NAME that a listing resolved and the guard could not"
    + " read must REFUSE, never record: measured at 7297425 this exited 0 and recorded the run. " + upd.dump);
  assert.ok(!upd.recorded, "nothing may be written when the run's own name could not be read. " + upd.dump);
  assert.match(upd.stderr, /cannot read the briefing/,
    "the refusal must be the D-6 read refusal, with a diagnostic naming the path. stderr: "
    + JSON.stringify(upd.stderr.slice(0, 300)));

  // (b) THE SCOPE. The SAME unsearchable directory holding refused documents
  //     under OTHER names must NOT stop the run: the fix is scoped to the run's
  //     own name, not to the directory or to readability in general.
  const other = makeRun("g20-f3-scope");
  mkdirSync(join(other.out, "hidden"), { recursive: true });
  writeFileSync(join(other.out, "hidden", "notes.md"), refused);
  writeFileSync(join(other.out, "hidden", "briefing-2026-10-05.md"), refused);
  chmodSync(join(other.out, "hidden"), 0o400);
  const updOther = runUpdate(other);
  chmodSync(join(other.out, "hidden"), 0o755);
  assert.equal(updOther.status, 0, "only the RUN'S OWN NAME fails closed: an unreadable region that holds no"
    + " document of that name must still record, or a healthy run is refused for a directory outside it. "
    + updOther.dump);
  assert.ok(updOther.recorded, "the run must write the state. " + updOther.dump);

  // (c) THE CONTROL that makes (a) about readability rather than about the
  //     directory existing: the same layout with a 0755 directory is refused by
  //     the DOCUMENT (the gate verdict), not by the read.
  const readable = makeRun("g20-f3-readable");
  mkdirSync(join(readable.out, "hidden"), { recursive: true });
  writeFileSync(join(readable.out, "hidden", "briefing-" + RUN_DATE + ".md"), refused);
  const ctrl = runUpdate(readable);
  assert.equal(ctrl.status, 2, "control: the same layout with a READABLE directory must still refuse, by the"
    + " document the gates refuse. " + ctrl.dump);
  assert.match(ctrl.stderr, /does not match the output contract/,
    "control: the readable case is refused on the DOCUMENT, which is what makes case (a) about the read. stderr: "
    + JSON.stringify(ctrl.stderr.slice(0, 200)));

  // (d) THE REVERSAL, still standing: a directory the walk cannot LIST at all
  //     (mode 000) does not stop a run, even when it holds a refused document
  //     under the run's own name.
  const blind = makeRun("g20-f3-unlistable");
  mkdirSync(join(blind.out, "hidden"), { recursive: true });
  writeFileSync(join(blind.out, "hidden", "briefing-" + RUN_DATE + ".md"), refused);
  chmodSync(join(blind.out, "hidden"), 0o000);
  const updBlind = runUpdate(blind);
  chmodSync(join(blind.out, "hidden"), 0o755);
  assert.equal(updBlind.status, 0, "the previous round's reversal STANDS: a directory the walk cannot list is not"
    + " ruled on and does not by itself stop the run. " + updBlind.dump);
  assert.ok(updBlind.recorded, "the run must write the state. " + updBlind.dump);
});
