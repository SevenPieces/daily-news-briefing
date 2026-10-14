// Shared helpers for the daily-news-briefing test suite.
// Standard library only, to match the skill's own dependency constraint.
import { spawnSync } from 'node:child_process';
import { lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export const SKILL_ROOT = resolve(import.meta.dirname, '..');
export const SCRIPTS = join(SKILL_ROOT, 'scripts');

// ---------------------------------------------------------------------------
// SW44-2 (round 33) - AN AMBIENT RECURSION CONTEXT MUST NOT BE A SILENT NO-OP,
// AND THIS MODULE IS THE TOP-LEVEL REFUSAL FOR IT.
//
// MEASURED (sweep 44, on 8ef3d01): `NODE_TEST_CONTEXT=1 node --test
// tests/truncation.test.mjs` prints "node:test run() is being called recursively
// within a test file. skipping running files" to stderr, EXITs 0 and prints NO
// summary line at all - a whole-file silent stand-down that an exit-code-only
// gate reads as green. It is PRE-EXISTING (no round introduced it) and it applies
// to every file of the suite: f24 already defends its own CHILDREN against it
// (delete childEnv.NODE_TEST_CONTEXT plus the non-empty-summary assertion), and
// nothing guarded a TOP-LEVEL load.
//
// THE SIGNAL THIS MODULE CAN SEE, MEASURED on Node v24.18.0: node's own runner
// sets NODE_TEST_CONTEXT for the child it spawns to run a file, and the value it
// sets is `child-v8` (isolation=process; the default) - with
// `--experimental-test-isolation=none` the file runs in the runner's own process
// and the value is undefined. So undefined (a direct `node file.mjs`, which
// really does run the tests) and node's own `child-v8` are the two
// legitimate states, and EVERY OTHER value is an ambient recursion context that
// node's runner refuses to run files under. This module refuses to be the
// instrument for it, with the message below, and it is imported at the top of
// every test file in this suite, so the refusal is reached before any test is
// registered or reported.
//
// ROUND 34 (SW45-F1): THE ACCEPTED SET IS NARROWED TO THE VALUE NODE ACTUALLY SETS.
// It used to be /^child-/, and sweep 45 MEASURED that to be wider than any
// legitimate context: every other `child-*` value it tried (`child-1` included) is
// ITSELF a silent exit-0 stand-down under `node --test`, so a hand-set
// `NODE_TEST_CONTEXT=child-1` was accepted here while standing a run down there.
// The accepted value is now the measured one.
//
// THIS IS ALSO THE PORTABILITY BOUNDARY (verify-49035e2 F-4): the measurement is
// from ONE engine (Node v24.18.0). An engine that sets a DIFFERENT value is refused
// LOUDLY - every file of the suite fails at import with the message below, naming
// the observed value - and never silently passed; the remedy is to add that newly
// measured value here. A wider pattern would instead accept values that are known
// stand-downs, which is the defect class this run is closing.
//
// WHERE THIS IS NOW CLOSED, AND WHERE IT IS STILL THE CALLER's (round 37, V36-F1).
// The round-34 text here called `NODE_TEST_CONTEXT=1 node --test <file>`
// "unclosable in-repo". That was FALSE for the documented route: `tests/run-suite.sh`
// now `unset`s `NODE_TEST_CONTEXT` before node starts, so `NODE_TEST_CONTEXT=1 bash
// tests/run-suite.sh` is a GREEN 692/692/0/0 run (MEASURED) instead of the 7-check
// refusal round 36 produced - the ambient value cannot take effect through the
// runner at all. What remains caller-owned is the RAW invocation, one line away:
// MEASURED with a control write at the top of a probe file, under `node --test`
// node's runner NEVER LOADS the file in that mode (the control file was absent and
// stdout empty), so not this helper, not a per-file assertion, not any module in
// this repository is reachable from it. For that route the closure is the CALLER's
// gate: require a `# tests` summary and a non-zero pass count, never just exit 0 -
// and that gate EXISTS in this repository as `tests/run-suite.sh` (round 34; total
// 692 since round 37), which requires the pinned `# tests N`, `# fail 0` and
// `# skipped 0`. This helper does not catch a caller who sets
// NODE_TEST_CONTEXT=child-v8 by hand: that value is indistinguishable from node's
// own. What it closes is the measured condition itself - any other value in the
// environment is refused LOUDLY wherever a file IS loaded, instead of being
// reported as nothing.
// ---------------------------------------------------------------------------
const RUNNER_SET_TEST_CONTEXT = 'child-v8';
if (process.env.NODE_TEST_CONTEXT !== undefined
  && process.env.NODE_TEST_CONTEXT !== RUNNER_SET_TEST_CONTEXT) {
  throw new Error('NODE_TEST_CONTEXT=' + JSON.stringify(process.env.NODE_TEST_CONTEXT) + ' is set in this'
    + " process's environment, and node's own test runner did not set it: node sets exactly 'child-v8'"
    + ' (isolation=process) or leaves it unset (isolation=none), and ONLY those two states are accepted'
    + ' - round 34 / SW45-F1: any other value, INCLUDING another child-* value such as child-1, is itself'
    + ' a silent exit-0 stand-down under `node --test`, so it is an AMBIENT recursion context here too.'
    + ' Under `node --test` that variable makes the runner print "skipping running files" and exit 0'
    + ' WITHOUT RUNNING OR REPORTING A SINGLE TEST, which an exit-code-only gate reads as green. This'
    + ' helper refuses to report a verdict from such an environment; unset NODE_TEST_CONTEXT (it is not a'
    + ' user knob - node sets it for its own child processes). See SW44-2 in'
    + ' .hardening/fix-round-33-mandate.md.');
}

/**
 * Run one of the skill's CLI scripts and capture its result.
 * @param {string} script file name under scripts/, e.g. 'update-state.mjs'
 * @param {string[]} args argv for the script
 * @param {{cwd?: string, env?: Record<string,string>, input?: string, timeout?: number}} [opts]
 */
export function runScript(script, args = [], opts = {}) {
  const result = spawnSync(process.execPath, [join(SCRIPTS, script), ...args], {
    encoding: 'utf8',
    cwd: opts.cwd ?? SKILL_ROOT,
    env: { ...process.env, ...(opts.env ?? {}) },
    input: opts.input,
    timeout: opts.timeout ?? 30_000,
  });
  if (result.error) throw result.error;
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

// ---------------------------------------------------------------------------
// SCRATCH DIRECTORIES ARE SELF-CLEANING, EVEN WHEN NO TEST CONTEXT IS PASSED
// (round 29, S40-3 - a LIVE hygiene defect).
//
// tempDir() below removes its directory through t.after(), which only runs for a
// directory that was created with a REAL test context. Round 28's substitution
// control and its probe are driven from a CACHED helper that runs outside any
// test, so they pass a stub context ('{ after: () => {} }') and nothing removed
// their scratch tree: MEASURED, 13 os.tmpdir() children survive one full suite
// run, one whole copy of scripts/ left on disk per f24 process.
//
// The fix is not "remember to pass a context" - that is the invariant a caller
// can forget. EVERY directory this module creates is registered here at
// creation, and the module removes the registered set when the process ends, so
// whether or not a test context was supplied. A directory that t.after() already
// removed is simply gone by then (rmSync with force, checked in a try).
//
// The registry is ALSO THE ROW: trackedTempDirs() lets a test assert that a
// scratch tree was registered and that it is gone after the test that used it.
// A cleanup path that could never be observed to work would be the same
// "guard that cannot fail" defect this run keeps finding.
const TRACKED_TEMP_DIRS = new Set();

/** Register a fresh scratch directory for removal when this process ends. */
export function trackTempDir(dir) {
  TRACKED_TEMP_DIRS.add(dir);
  return dir;
}

/** The scratch directories this process created and has not yet removed. */
export function trackedTempDirs() {
  return [...TRACKED_TEMP_DIRS];
}

/**
 * Remove every registered scratch directory that still exists.
 *
 * ROUND 30 (SW41-3 / V29-3a): THIS USED TO SWALLOW A FAILED REMOVAL AND
 * DEREGISTER ANYWAY, so R23-SCRATCH-CLEANUP could pass while a directory
 * survived - MEASURED by the verifier as existsAfterSweep=true with
 * registryAfterSweep=[]. A cleanup that cannot fail is the same defect class as
 * every other finding in this run, so the contract is now: a directory that
 * comes back is KEPT in the registry (so the exit sweep retries it and the
 * leftovers remain VISIBLE) and its failure is RETURNED to the caller. The
 * caller decides the consequence - the row asserts on it, and the exit path
 * reports it loudly.
 *
 * A directory that is already gone is the ordinary case and is not a failure:
 * t.after() and this sweep both remove, and whichever runs second finds nothing.
 *
 * ROUND 31 (SW42-4): THE 'IS IT GONE?' TEST IS lstatSync, NOT existsSync.
 * `existsSync()` follows symbolic links and reports FALSE both for a path that
 * is really absent AND for one it cannot stat (an EACCES parent) - so the old
 * guard silently DEREGISTERED a live entry: MEASURED by sweep 42, a tracked
 * directory under a 0o000 parent (the directory and its leftover file SURVIVED
 * on disk) and a tracked DANGLING SYMLINK (`existsSync` false, `lstatSync` true) both
 * produced `failures: []` and an empty registry. A path this sweep cannot
 * VERIFY is REPORTED, not assumed clean:
 *   - 'gone' means lstatSync() says ENOENT (the ordinary already-removed case);
 *   - any other lstat failure (EACCES, ELOOP, ...) is a reported failure, and
 *     the entry STAYS REGISTERED;
 *   - after a successful rmSync the lstatSync re-read must say ENOENT, so a
 *     surviving symlink (which `existsSync` cannot see) is reported too.
 */
export function cleanupTrackedTempDirs() {
  const failed = [];
  for (const dir of trackedTempDirs()) {
    // ROUND 31 (SW42-4): lstatSync does not follow a symbolic link, so a
    // dangling symlink is NOT 'gone', and a stat that fails for any reason
    // other than ENOENT is UNVERIFIABLE and is reported instead of being
    // read as 'already removed'.
    let gone = false;
    try {
      lstatSync(dir);
    } catch (err) {
      if ((err && err.code) === 'ENOENT') gone = true;
      else {
        failed.push({ dir, error: 'the sweep cannot VERIFY this path is gone: '
          + String((err && err.code) || (err && err.message) || err) });
        continue;
      }
    }
    if (!gone) {
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch (err) {
        failed.push({ dir, error: String((err && err.message) || err) });
        continue;
      }
      // The re-read uses lstatSync for the same reason: rmSync removes what
      // lstat sees, so a surviving dangling symlink is a FAILURE here, where
      // existsSync would have called it gone.
      try {
        lstatSync(dir);
      } catch (err) {
        if ((err && err.code) === 'ENOENT') { TRACKED_TEMP_DIRS.delete(dir); continue; }
        failed.push({ dir, error: 'rmSync returned and the path cannot be re-read: '
          + String((err && err.code) || (err && err.message) || err) });
        continue;
      }
      failed.push({ dir, error: 'rmSync returned but the path STILL EXISTS (lstatSync)' });
      continue;
    }
    TRACKED_TEMP_DIRS.delete(dir);
  }
  return failed;
}

// Registered ONCE, at module load. Node runs the 'exit' listeners synchronously
// after the last test, which is after every t.after() hook, so the two removal
// paths cannot race. The interrupt signals are registered once too: a second
// signal falls through to Node's default handler rather than being swallowed.
process.once('exit', () => {
  const unswept = cleanupTrackedTempDirs();
  if (unswept.length > 0) {
    process.stderr.write('round-30 SW41-3: ' + unswept.length + ' tracked scratch director'
      + (unswept.length === 1 ? 'y' : 'ies') + ' could NOT be removed and REMAIN REGISTERED: '
      + unswept.map((f) => f.dir + ' (' + f.error + ')').join(', ') + String.fromCharCode(10));
  }
  // A throw here would be swallowed by Node's exit path and leave the suite green
  // with leftovers, so the sweep is attempted and any failure is reported loudly on
  // stderr - a leftover that cannot be removed must never be silent.
  try {
    const orphans = sweepOrphanChildDirs('process exit');
    if (orphans.length > 0) {
      process.stderr.write('round-29 S40-3: removed ' + orphans.length
        + ' scratch director' + (orphans.length === 1 ? 'y' : 'ies') + ' left by killed children: '
        + orphans.join(', ') + String.fromCharCode(10));
    }
  } catch (err) {
    process.stderr.write('round-29 S40-3 FAILED to sweep orphan scratch directories: '
      + String((err && err.message) || err) + String.fromCharCode(10));
  }
});
process.once('SIGINT', () => { cleanupTrackedTempDirs(); process.exit(130); });
process.once('SIGTERM', () => { cleanupTrackedTempDirs(); process.exit(143); });

/** The names directly under os.tmpdir() right now - a cheap snapshot. */
function tmpChildren() {
  return new Set(readdirSync(tmpdir()));
}

/**
 * Remove the scratch directories a KILLED CHILD left behind (round 29, S40-3).
 *
 * A child process that is SIGKILLed never runs its own cleanup. scripts/fetch-page.mjs
 * makes one 'fetch-page-*' scratch directory through mkdtempSync and removes it in a
 * finally, so a child the CALLER kills - the FIFO rows of g20/f21 use an external
 * timeout on purpose - leaves that directory behind. MEASURED: 5 such directories
 * per full suite run, all empty, all direct children of os.tmpdir().
 *
 * The removal is SNAPSHOT-SCOPED: only names that appeared between the snapshot and
 * the cleanup, and only ones THIS process's child can have made (they are empty, and
 * a same-named directory created by the child is the one under it). A directory that
 * existed before the snapshot is never touched, so a platform temp area shared with
 * another process is safe.
 */
export function sweepChildTempDirs(before, label) {
  const now = readdirSync(tmpdir());
  const removed = [];
  for (const name of now) {
    if (!name.startsWith('fetch-page-') || before.has(name)) continue;
    const full = join(tmpdir(), name);
    try {
      rmSync(full, { recursive: true, force: true });
      removed.push(name);
    } catch {
      throw new Error(label + ': a scratch directory left by a killed child could not be removed: '
        + full + '. Round 29 (S40-3) requires a full suite run to leave ZERO os.tmpdir() children behind.');
    }
  }
  return removed;
}

/** Snapshot + clean, for a row that spawns and KILLS a shipped CLI. */
export function withOrphanSweep(t, label, body) {
  const before = tmpChildren();
  t.after(() => { sweepChildTempDirs(before, label); });
  return body();
}

// THE SECOND NET, FOR THE DIRECTORIES A KILLED CHILD MAKES AFTER ITS ROW RETURNED.
// A sweep in t.after() runs when the row ends; a child the row spawned can still be
// alive at that instant and create its scratch directory a moment later, so the
// row-scoped sweep alone was MEASURED to leave 2 of the 5. This is the same
// registry idea as TRACKED_TEMP_DIRS, applied to directories this process did not
// create itself: the snapshot is taken at module load and the sweep at process
// exit, so only names that APPEARED DURING THIS RUN are removed - a pre-existing
// entry in a shared temp root is never touched.
const TMP_SNAPSHOT_AT_LOAD = tmpChildren();

/** Remove the 'fetch-page-*' scratch directories that appeared during this process. */
export function sweepOrphanChildDirs(label) {
  const removed = [];
  for (const name of readdirSync(tmpdir())) {
    if (!name.startsWith('fetch-page-') || TMP_SNAPSHOT_AT_LOAD.has(name)) continue;
    try {
      rmSync(join(tmpdir(), name), { recursive: true, force: true });
      removed.push(name);
    } catch {
      throw new Error(label + ': a scratch directory left by a killed child could not be removed. Round 29'
        + ' (S40-3) requires a full suite run to leave ZERO os.tmpdir() children behind.');
    }
  }
  return removed;
}

/** A fresh temp directory that is removed when the test finishes, and in any
 *  case when this process ends (see the registry above). */
export function tempDir(t, prefix = 'dnb-test-') {
  const dir = trackTempDir(mkdtempSync(join(tmpdir(), prefix)));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

export function writeJson(path, value) {
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  return path;
}

export function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function writeText(path, text) {
  writeFileSync(path, text);
  return path;
}

export function readText(path) {
  return readFileSync(path, 'utf8');
}

/** JSON payload of a script that prints JSON on stdout. */
export function jsonOf(stdout) {
  return JSON.parse(stdout.slice(stdout.indexOf('{')));
}
