// Hardening 2026-10-11 - fix round 7, G-1. Revision under test: the working tree
// on top of 906927a (branch harden/2026-10-11, suite 531/531/0 at that revision).
//
// G-1 [Medium] - A CALLER-SUPPLIED RELATIVE PATH MAKES THE CWD ONE OF THE RUN'S
// OWN DIRECTORIES, AND THE GUARD THEN SCANS THE WHOLE TREE.
//
// briefingCandidates() built its own-directory set from dirname() of the three
// caller-supplied paths, unconditionally. dirname('undefined') is '.', so
// `update --run-start undefined` - a RELATIVE path that does not exist - added
// resolve('.') = the process CWD as one of the run's own directories. On the
// repository that makes the CWD the repository root, so the walk descended
// .hardening/ and its ~78k-file fixture. MEASURED from the repository root with
// the exact invocation below: exit 124 under a 30 s bound, real 30.041 s,
// user 8.076 s, sys 22.041 s - mostly SYS time, ZERO bytes of stderr, never
// returned.
//
// The fix stops deriving scope from a path that is not evidence of a directory:
//
//   (a) the --run-start mark's directory is added only when the mark EXISTS.
//       It is a convenience inclusion - the run's documents live in $OUT, not in
//       $STAGE - and a mark that is absent is not evidence of one of the run's
//       own directories. The documented route is unaffected: Step 1 writes
//       $STAGE/.run-start before Step 6 reads it.
//   (b) the --items directory is added only when the items file EXISTS. This
//       loses NO coverage in the documented layout, because --items lives in
//       $OUT beside the state file and (c) always adds $OUT.
//   (c) the --state directory is added UNCONDITIONALLY. In the contract that
//       directory IS the run's own output directory, whether or not the state
//       file exists yet on a first run.
//
// WHAT IS PINNED HERE
//   1. the exact measured invocation returns a verdict promptly and never walks
//      the repository (the decoy tree is the behavioural half of the proof, not
//      a timing threshold);
//   2. a relative --items that does not exist does not add the CWD either, and
//      $OUT is still covered by --state when the items file is absent;
//   3. coverage is NOT reduced: a real mark keeps $STAGE in scope, including
//      when the caller reaches it by a RELATIVE name, and a refused document in
//      $OUT still refuses;
//   4. the F11-3 by-name arm still reaches the parent of an own directory and
//      its children on the documented layout, with its negative control.
//
// Every case executes the real CLI. Each case is BOUNDED (spawnSync timeout), so
// a hung child is the regression rather than a hung suite.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SKILL_ROOT, trackTempDir } from './helpers.mjs';

const RUN_DATE = '2026-10-12';
const SCRATCH_ROOT = join(SKILL_ROOT, '.hardening', 'fix7-impl', 'scratch');
const SCRIPTS = join(SKILL_ROOT, 'scripts');
const PROD_STATE = join(SKILL_ROOT, 'briefings', 'briefing-state.json');
// The production state's floor advances with every scheduled run; the fixture
// copies it, so the expected unchanged date is read from it rather than frozen.
// Read inside the tests, not at module load: without briefings/ the tests must
// still register and fail individually, not the whole file at import.
function prodDate() {
  return JSON.parse(readFileSync(PROD_STATE, 'utf8')).lastBriefingDate;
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
function scratch(name) {
  const dir = join(SCRATCH_ROOT, name + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8));
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  trackTempDir(dir);
  return dir;
}

/** One BOUNDED run of the shipped update command. A hung child is the regression. */
function runUpdate(args, opts = {}) {
  const started = Date.now();
  const r = spawnSync(process.execPath, [join(SCRIPTS, 'update-state.mjs'), ...args], {
    encoding: 'utf8', cwd: opts.cwd || SKILL_ROOT, timeout: opts.timeout ?? 15_000,
  });
  return {
    status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '', ms: Date.now() - started,
    hung: Boolean(r.error && (r.error.code === 'ETIMEDOUT' || r.signal === 'SIGTERM' || r.signal === 'SIGKILL')),
  };
}

/** The refused briefing the whole hardening run uses: the example with its
 *  placeholder outlet and URL replaced by ones the gates refuse. */
function refusedBriefing() {
  const base = readFileSync(join(SKILL_ROOT, 'examples', 'sample-briefing.md'), 'utf8');
  return base.split('EXAMPLE TECH').join('光明网')
    .split('https://example.com/f').join('https://m.gmw.cn/story-1')
    .split('- 光明网 - https://m.gmw.cn/story-1').join('- 光明网 - https://totally.example/other');
}

/** $OUT + $STAGE, the production shape. `mark: false` omits $STAGE/.run-start. */
function makeRun(name, { mark = true } = {}) {
  const d = scratch(name);
  const out = join(d, 'out');
  const stage = join(d, 'stage');
  mkdirSync(out, { recursive: true });
  mkdirSync(stage, { recursive: true });
  writeFileSync(join(out, 'briefing-state.json'), readFileSync(PROD_STATE));
  writeFileSync(join(out, '.items.json'), '[]');
  if (mark) writeFileSync(join(stage, '.run-start'), '');
  return {
    dir: d, out, stage,
    state: join(out, 'briefing-state.json'), items: join(out, '.items.json'),
    runStart: join(stage, '.run-start'),
  };
}

/** A directory that stands in for "the repository root" the CWD became: it holds
 *  a refused document named for the run's date, deep inside. If the CWD is taken
 *  for one of the run's own directories the guard reads that document and refuses
 *  the run; if it is not, the guard never descends into it. */
function decoyCwd(name) {
  const d = scratch(name);
  const deep = join(d, 'repo-like', 'deep');
  mkdirSync(deep, { recursive: true });
  const canary = join(deep, 'briefing-' + RUN_DATE + '.md');
  writeFileSync(canary, refusedBriefing());
  return { dir: d, canary };
}

const baseArgs = (rn, out) => ['update', '--state', rn.state, '--items', rn.items, '--out', out,
  '--date', RUN_DATE, '--run-start', rn.runStart, '--force'];

function dateInState(path) {
  try { return JSON.parse(readFileSync(path, 'utf8')).lastBriefingDate; }
  catch { return 'UNPARSEABLE-OR-ABSENT'; }
}

// ===========================================================================
// G-1 (1): the measured hang itself.
// ===========================================================================
test('G-1: a relative --run-start no longer makes the CWD one of the run own directories', () => {
  // (a) The EXACT measured invocation: the CWD is the repository root, the mark
  //     is a RELATIVE name that does not exist, and the state/items paths are
  //     absolute. Pre-fix this walked the repository and never returned
  //     (measured: exit 124 under a 30 s bound, real 30.041 s, sys 22.041 s,
  //     zero stderr). It must now return at once; the missing mark is an error
  //     readRunStart() already reports.
  {
    const rn = makeRun('g1exact', { mark: false });
    const r = runUpdate(['update', '--state', rn.state, '--items', rn.items,
      '--out', join(rn.dir, 'out.json'), '--run-start', 'undefined', '--force'],
    { cwd: SKILL_ROOT, timeout: 15_000 });
    assert.equal(r.hung, false, 'the exact measured invocation must RETURN: a relative --run-start whose'
      + ' dirname() is "." must not add the CWD, so the guard must not walk the repository. It hung for '
      + r.ms + ' ms with ' + r.stderr.length + ' bytes of stderr (pre-fix: exit 124 under a 30 s bound,'
      + ' real 30.041 s, user 8.076 s, sys 22.041 s, zero stderr).');
    assert.equal(r.status, 2, 'a mark that does not exist must still be refused, with exit 2. got ' + r.status
      + ', stderr ' + JSON.stringify(r.stderr.slice(0, 300)));
    assert.match(r.stderr, /--run-start/, 'the refusal must be the run-start mark one');
  }
  // (b) The behavioural half of the same proof, on a CWD small enough to be
  //     deterministic: the CWD tree holds a REFUSED document named for the run's
  //     date, and the run's own directory is elsewhere. If the CWD were an own
  //     directory the guard would read that document and refuse the run ON IT;
  //     it must not be read at all.
  {
    const rn = makeRun('g1decoy');
    const decoy = decoyCwd('g1cwd');
    const r = runUpdate(['update', '--state', rn.state, '--items', rn.items,
      '--out', join(rn.dir, 'out.json'), '--date', RUN_DATE, '--run-start', 'undefined', '--force'],
    { cwd: decoy.dir });
    assert.equal(r.hung, false, 'the decoy CWD case must not hang: ' + r.ms + ' ms');
    assert.ok(!r.stderr.includes(decoy.canary), 'a document inside the CWD must NOT be ruled on: dirname() of a'
      + ' relative path is not evidence that the CWD is one of the run\'s own directories. stderr '
      + JSON.stringify(r.stderr.slice(0, 300)));
    assert.equal(r.status, 2, 'the refusal must come from the missing mark, not from the decoy. stderr '
      + JSON.stringify(r.stderr.slice(0, 300)));
  }
});

// ===========================================================================
// G-1 (b): the --items directory, added only when the items file exists.
// ===========================================================================
test('G-1: a relative --items that does not exist does not add the CWD, and $OUT is still covered by --state', () => {
  // (a) `--items items-that-does-not-exist.json` is relative, so its dirname() is
  //     the CWD. The mark here is REAL, so this isolates the --items half.
  {
    const rn = makeRun('g1relitems');
    const decoy = decoyCwd('g1cwditems');
    const r = runUpdate(['update', '--state', rn.state, '--items', 'items-that-does-not-exist.json',
      '--out', join(rn.dir, 'out.json'), '--date', RUN_DATE, '--run-start', rn.runStart, '--force'],
    { cwd: decoy.dir });
    assert.ok(!r.stderr.includes(decoy.canary), 'a relative --items that does not exist must not add the CWD, so'
      + ' the decoy document must not be read. stderr ' + JSON.stringify(r.stderr.slice(0, 300)));
    assert.equal(r.status, 2, 'an absent --items file is still refused by the items read. got ' + r.status);
    assert.match(r.stderr, /--items/, 'the refusal must be the items read');
  }
  // (b) COVERAGE: $OUT is added by --state whether or not the items file exists,
  //     so removing the items file costs no coverage of the run's own directory.
  //     A refused run-date document in $OUT still refuses.
  {
    const rn = makeRun('g1itemsabsent');
    rmSync(rn.items, { force: true });
    const refused = join(rn.out, 'briefing-' + RUN_DATE + '.md');
    writeFileSync(refused, refusedBriefing());
    const r = runUpdate(['update', '--state', rn.state, '--items', rn.items,
      '--out', join(rn.dir, 'out.json'), '--date', RUN_DATE, '--run-start', rn.runStart, '--force']);
    assert.equal(r.status, 2, 'a refused document in $OUT must still refuse with the items file absent, because'
      + ' $OUT is the --state directory and is always in scope. got ' + r.status + ', stderr '
      + JSON.stringify(r.stderr.slice(0, 300)));
    assert.ok(r.stderr.includes(refused), 'the refusal must NAME the refused document in $OUT');
    assert.equal(dateInState(rn.state), prodDate(), 'nothing may be recorded');
  }
});

// ===========================================================================
// G-1 (a) and (c): coverage is not reduced.
// ===========================================================================
test('G-1 coverage: a real mark keeps $STAGE in scope, reached by an absolute or a RELATIVE name', () => {
  // (a) absolute mark: a refused run-date document in $STAGE is still read.
  {
    const rn = makeRun('g1stageabs');
    const refused = join(rn.stage, 'briefing-' + RUN_DATE + '.md');
    writeFileSync(refused, refusedBriefing());
    const r = runUpdate(baseArgs(rn, join(rn.dir, 'out.json')));
    assert.equal(r.status, 2, 'a refused document in the mark\'s own directory must still refuse: the mark EXISTS,'
      + ' so its directory is still added. got ' + r.status + ', stderr ' + JSON.stringify(r.stderr.slice(0, 300)));
    assert.ok(r.stderr.includes(refused), 'the refusal must NAME the document in $STAGE');
    assert.equal(dateInState(rn.state), prodDate(), 'nothing may be recorded');
  }
  // (b) RELATIVE mark that EXISTS: dirname('.run-start') is the CWD, and the CWD
  //     is $STAGE - so the conditional inclusion must still add it.
  {
    const rn = makeRun('g1stagerel');
    const refused = join(rn.stage, 'briefing-' + RUN_DATE + '.md');
    writeFileSync(refused, refusedBriefing());
    const r = runUpdate(['update', '--state', rn.state, '--items', rn.items,
      '--out', join(rn.dir, 'out.json'), '--date', RUN_DATE, '--run-start', '.run-start', '--force'],
    { cwd: rn.stage });
    assert.equal(r.status, 2, 'a relative mark that EXISTS must still contribute its directory. got ' + r.status
      + ', stderr ' + JSON.stringify(r.stderr.slice(0, 300)));
    assert.ok(r.stderr.includes(refused), 'the refusal must NAME the document in $STAGE');
  }
  // (c) the state directory is added UNCONDITIONALLY: a first run whose state file
  //     does not exist yet still has $OUT in scope, so a refused document there
  //     refuses rather than being recorded.
  {
    const rn = makeRun('g1firstrun');
    rmSync(rn.state, { force: true });
    const refused = join(rn.out, 'briefing-' + RUN_DATE + '.md');
    writeFileSync(refused, refusedBriefing());
    const r = runUpdate(baseArgs(rn, join(rn.dir, 'out.json')));
    assert.equal(r.status, 2, 'a first run with no state file must still have $OUT in scope (--state is'
      + ' unconditional). got ' + r.status + ', stderr ' + JSON.stringify(r.stderr.slice(0, 300)));
    assert.ok(r.stderr.includes(refused), 'the refusal must NAME the document in $OUT');
  }
});

// ===========================================================================
// G-1 (4): the F11-3 by-name arm, unchanged by this fix.
// ===========================================================================
test('G-1 coverage: the F11-3 by-name arm still reaches the parent and its children on the documented layout', () => {
  const build = (name, where) => {
    const d = scratch(name);
    const out = join(d, 'container', 'out');
    const sibling = join(d, 'container', 'sibling');
    const stage = join(d, 'stage');
    mkdirSync(out, { recursive: true });
    mkdirSync(sibling, { recursive: true });
    mkdirSync(stage, { recursive: true });
    writeFileSync(join(out, 'briefing-state.json'), readFileSync(PROD_STATE));
    writeFileSync(join(out, '.items.json'), '[]');
    writeFileSync(join(stage, '.run-start'), '');
    const target = where === 'parent' ? join(d, 'container', 'briefing-' + RUN_DATE + '.md')
      : where === 'sibling' ? join(sibling, 'briefing-' + RUN_DATE + '.md')
        : join(sibling, 'notes.md');
    writeFileSync(target, refusedBriefing());
    return { d, out, stage, state: join(out, 'briefing-state.json'), items: join(out, '.items.json'), target };
  };
  for (const where of ['parent', 'sibling']) {
    const rn = build('g1f113' + where, where);
    const r = runUpdate(['update', '--state', rn.state, '--items', rn.items,
      '--out', join(rn.d, 'out.json'), '--date', RUN_DATE, '--run-start', join(rn.stage, '.run-start'), '--force']);
    assert.equal(r.status, 2, 'a refused briefing-' + RUN_DATE + '.md in the ' + where + ' of $OUT must still be'
      + ' read BY NAME and refuse. got ' + r.status + ', stderr ' + JSON.stringify(r.stderr.slice(0, 300)));
    assert.ok(r.stderr.includes(rn.target), 'the refusal must NAME the document in the ' + where);
  }
  // The negative control: an unrelated name in the same sibling is not read, so
  // the run RECORDS. It writes THROUGH to the state file itself, so the record
  // is observable in the state this case asserts on.
  {
    const rn = build('g1f113ctrl', 'control');
    const r = runUpdate(['update', '--state', rn.state, '--items', rn.items,
      '--out', rn.state, '--date', RUN_DATE, '--run-start', join(rn.stage, '.run-start'), '--force']);
    assert.equal(r.status, 0, 'a refused notes.md in that sibling is not the run\'s own name and must not be read.'
      + ' got ' + r.status + ', stderr ' + JSON.stringify(r.stderr.slice(0, 300)));
    assert.equal(dateInState(rn.state), RUN_DATE, 'the control run must RECORD its own date');
  }
});
