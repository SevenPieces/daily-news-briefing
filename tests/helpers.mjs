// Shared helpers for the daily-news-briefing test suite.
// Standard library only, to match the skill's own dependency constraint.
import { spawnSync } from 'node:child_process';
import { lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export const SKILL_ROOT = resolve(import.meta.dirname, '..');
export const SCRIPTS = join(SKILL_ROOT, 'scripts');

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
