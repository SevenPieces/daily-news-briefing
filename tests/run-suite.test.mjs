// daily-news-briefing - ROUND 35 (verify-f790311 V1/V2/V3, sweep-46 Sub-2).
//
// THE RUNNER IS THE RUN'S OWN EVIDENCE INSTRUMENT, SO IT IS EXERCISED END TO END HERE.
// `grep -rn 'run-suite' tests/` used to find prose only: nothing tested tests/run-suite.sh
// itself, and round 34's verification measured that (a) its documented requirement 8 ('node
// exited 0') was never enforced, (b) a caller-supplied reporter could displace the built-in TAP
// and make it print OK for a run that registered 31 file-level tests and executed none of the
// 681, and (c) detection (ii) accepted THREE of the four witness trees (noSkipEvidenceLines=1
// with 3 dropped). A guard that can be fooled is the defect class this whole run exists to
// close, so the instrument gets the same treatment as the thing it measures.
//
// HOW THESE ROWS ARE BUILT, AND WHY THEY CANNOT GO STALE:
//   * every row runs the SHIPPED bytes of tests/run-suite.sh, copied verbatim into a mini tree -
//     no rewrite, no re-implementation and no second copy of its logic, so a row cannot pass on
//     a runner other than the committed one;
//   * the mini tree's size and evidence count are DERIVED at load time from the runner's own
//     pinned literals (EXPECTED_TESTS / EXPECTED_EVIDENCE), so this file cannot silently assert
//     a different contract than the runner enforces, and it needs no epsilon for a future edit;
//   * a mini suite of EXPECTED_TESTS trivial rows plus EXPECTED_EVIDENCE evidence diagnostics
//     runs in ~0.2 s (MEASURED), so the whole file costs about two seconds and does not need the
//     real three-minute suite to test the instrument that measures it;
//   * every negative row comes with a MUTATION CONTROL: a single-property mutant of the same
//     runner bytes (the pin deleted, or the exit check deleted) must ACCEPT the construction the
//     shipped runner refuses - so each check is shown to be load-bearing, not decorative.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SKILL_ROOT, tempDir, writeText } from './helpers.mjs';

const RUNNER_SRC = readFileSync(join(SKILL_ROOT, 'tests', 'run-suite.sh'), 'utf8');

/** A pinned literal of the runner, read out of the runner itself. The mini trees below are the
 *  size the RUNNER says it requires, so this file keeps no second copy of that contract. */
function runnerLiteral(name) {
  const found = new RegExp('^' + name + '=([0-9]+)$', 'm').exec(RUNNER_SRC);
  assert.ok(found, 'tests/run-suite.sh must carry a pinned ' + name + ' literal - these rows build'
    + ' the tree they measure from it. Observed head: ' + JSON.stringify(RUNNER_SRC.slice(0, 300)));
  return Number(found[1]);
}
const EXPECTED_TESTS = runnerLiteral('EXPECTED_TESTS');
const EXPECTED_EVIDENCE = runnerLiteral('EXPECTED_EVIDENCE');

/** A mini tree: the shipped runner (or a one-property mutant of it) plus a generated suite of
 *  `rows` trivial tests and one diagnostic row emitting `evidence` witness lines. */
function buildMini(t, { rows = EXPECTED_TESTS - 1, evidence = EXPECTED_EVIDENCE, runner = RUNNER_SRC } = {}) {
  const root = tempDir(t, 'dnb-r35-mini-');
  mkdirSync(join(root, 'tests'));
  const body = [
    "import { test } from 'node:test';",
    "import assert from 'node:assert/strict';",
  ];
  for (let i = 1; i <= rows; i++) {
    body.push("test('mini-row-" + i + "', () => { assert.equal(1, 1); });");
  }
  if (evidence > 0) {
    body.push("test('mini-evidence', (t) => {");
    body.push('  for (let i = 1; i <= ' + evidence + '; i++) {');
    body.push("    t.diagnostic('R31-NO-SKIP [mini-' + i + ']: notOk=0 skips=0 exit=1');");
    body.push('  }');
    body.push('});');
  }
  writeText(join(root, 'tests', 'mini.test.mjs'), body.join(String.fromCharCode(10)) + String.fromCharCode(10));
  writeText(join(root, 'tests', 'run-suite.sh'), runner);
  chmodSync(join(root, 'tests', 'run-suite.sh'), 0o755);
  return root;
}

/** A stand-in for `node` on PATH that prints EXACTLY the summary the runner requires and then
 *  exits with the given status: the one input that isolates requirement 8 from every summary
 *  check. Nothing else in this file uses it. */
function writeStubNode(root, exitCode) {
  const dir = join(root, 'stub-bin');
  mkdirSync(dir, { recursive: true });
  const body = [
    '#!/bin/sh',
    'echo "# tests $STUB_TESTS"',
    'echo "# pass $STUB_TESTS"',
    'echo "# fail 0"',
    'echo "# cancelled 0"',
    'echo "# skipped 0"',
    'echo "# todo 0"',
    'i=1',
    'while [ "$i" -le "$STUB_EVIDENCE" ]; do',
    '  echo "# R31-NO-SKIP [stub-$i]: notOk=0 skips=0 exit=0"',
    '  i=$((i+1))',
    'done',
    'exit ' + exitCode,
    '',
  ].join(String.fromCharCode(10));
  const path = join(dir, 'node');
  writeFileSync(path, body, { mode: 0o755 });
  chmodSync(path, 0o755);
  return dir;
}

/** A Node custom reporter that absorbs the real TAP and YIELDS a forged summary - the module the
 *  round-34 verifier used to forge the whole suite. */
function writeForgeModule(root, { tests = EXPECTED_TESTS, evidence = EXPECTED_EVIDENCE } = {}) {
  const forged = ['# tests ' + tests, '# pass ' + tests, '# fail 0', '# cancelled 0', '# skipped 0',
    '# todo 0'];
  for (let i = 1; i <= evidence; i++) {
    forged.push('# R31-NO-SKIP [forged-' + i + ']: notOk=0 skips=0 exit=0');
  }
  const NL = String.fromCharCode(10);
  const body = 'export default async function* forgeReporter(source) {'
    + '  try { for await (const _ of source) { /* absorb */ } } catch { /* ignore */ }'
    + '  yield ' + JSON.stringify(forged.join(NL) + NL) + ';'
    + '}';
  const path = join(root, 'forge-reporter.mjs');
  writeText(path, body);
  return path;
}

function runRunner(root, { args = [], extraEnv = {}, pathPrefix = null } = {}) {
  // The runner is invoked the way its own documentation describes - from a shell, not from
  // inside a node:test child. Inheriting THIS process's NODE_TEST_CONTEXT would make node refuse
  // to load the mini suite at all; that stand-down has its own row below (RUNNER-MINI-NO-SUMMARY),
  // which sets it EXPLICITLY through extraEnv - so the deletion happens BEFORE the merge, or that
  // row would silently measure the green case (MEASURED while building this row).
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  Object.assign(env, extraEnv);
  if (pathPrefix) env.PATH = pathPrefix + ':' + env.PATH;
  const r = spawnSync('bash', ['tests/run-suite.sh', ...args], {
    cwd: root, encoding: 'utf8', timeout: 120_000, env,
  });
  assert.ok(!r.error, 'the mini runner must be spawnable: ' + String(r.error && r.error.message));
  const out = String(r.stdout || '') + String(r.stderr || '');
  const notes = out.split(String.fromCharCode(10)).filter((l) => l.startsWith('  - ')).map((l) => l.slice(4));
  return { status: r.status, out, notes };
}

/** MUTATION CONTROLS. Each removes exactly ONE property from the shipped runner, and the premises
 *  are asserted, so a mutant that fails to land reddens the row instead of passing vacuously. */
function withoutReporterPin(src) {
  const pinned = '--test-reporter=tap --test-reporter-destination=stdout \\';
  assert.ok(src.includes(pinned), 'mutation premise: the runner must pin the built-in reporter destination');
  return src.replace(pinned, '--test-reporter=tap \\');
}
function withoutExitCheck(src) {
  const lines = src.split(String.fromCharCode(10));
  const start = lines.findIndex((l) => l.includes('if [ "$NODE_EXIT" -ne 0 ]; then'));
  assert.ok(start > 0, 'mutation premise: the runner must enforce requirement 8');
  const end = lines.findIndex((l, i) => i > start && l.trim() === 'fi');
  assert.ok(end > start, 'mutation premise: the exit check must be a closed if-block');
  const removed = lines.splice(start, end - start + 1).join(String.fromCharCode(10));
  assert.ok(removed.includes('node exited'), 'mutation premise: the removed block must be the exit check');
  return lines.join(String.fromCharCode(10));
}

test('RUNNER-MINI-GREEN [HIGH, coverage]: the committed runner PASSES a suite built to its own'
  + ' pinned literals, and its witness count is exact in BOTH directions', (t) => {
  const green = runRunner(buildMini(t));
  assert.equal(green.status, 0, 'the committed runner must PASS a mini suite built to its own'
    + ' EXPECTED_TESTS/EXPECTED_EVIDENCE. Observed: ' + green.out.slice(-900));
  assert.match(green.out, /run-suite\.sh OK: /);
  assert.match(green.out, new RegExp('nodeExit=0 tests=' + EXPECTED_TESTS + ' pass=' + EXPECTED_TESTS
    + ' fail=0 skipped=0'));
  assert.match(green.out, new RegExp('noSkipEvidenceLines=' + EXPECTED_EVIDENCE + ' expectedTests='
    + EXPECTED_TESTS));
  assert.equal(green.notes.length, 0, 'a green run reports no failed check: ' + green.out.slice(-600));

  // V2 (and sweep-46 Sub-2): DROP ONE WITNESS TREE. The summary stays PERFECT - same total, same
  // pass count, zero fail, zero skip, zero stand-down - so the only thing that can refuse this run
  // is the exact witness count. On the round-34 bytes this exact tree was reported OK with
  // noSkipEvidenceLines=1 against the 4 the row emits (MEASURED by the round-34 verifier).
  const dropped = runRunner(buildMini(t, { evidence: EXPECTED_EVIDENCE - 1 }));
  assert.notEqual(dropped.status, 0, 'the runner must FAIL a run that emitted one witness line too'
    + ' few: ' + dropped.out.slice(-600));
  assert.equal(dropped.notes.length, 1, 'and the witness count must be the ONLY failed check, because'
    + ' every summary number is still the one the runner requires. Notes: ' + JSON.stringify(dropped.notes));
  assert.match(dropped.notes[0], new RegExp('carries ' + (EXPECTED_EVIDENCE - 1) + " 'R31-NO-SKIP"));
  assert.match(dropped.out, new RegExp('tests=' + EXPECTED_TESTS + ' pass=' + EXPECTED_TESTS + ' fail=0'));

  // ...and one witness TOO MANY is refused as well: the count is pinned, not a floor.
  const extra = runRunner(buildMini(t, { evidence: EXPECTED_EVIDENCE + 1 }));
  assert.notEqual(extra.status, 0, 'a run that emitted an extra witness line must FAIL too, so the'
    + ' count cannot drift upward either: ' + extra.out.slice(-600));
  assert.equal(extra.notes.length, 1, 'notes: ' + JSON.stringify(extra.notes));
  assert.match(extra.notes[0], new RegExp('carries ' + (EXPECTED_EVIDENCE + 1) + " 'R31-NO-SKIP"));
});

test('RUNNER-MINI-NO-SUMMARY [HIGH, coverage]: a stand-down that prints NO summary is refused - the'
  + ' case the runner exists for', (t) => {
  // NODE_TEST_CONTEXT=<anything node did not set> makes node refuse to run the files: no summary
  // at all, and (on the raw invocation) exit 0. This is round 34's case 2.
  const r = runRunner(buildMini(t), { extraEnv: { NODE_TEST_CONTEXT: '1' } });
  assert.notEqual(r.status, 0, 'a run with no summary must FAIL even though node exits 0: '
    + r.out.slice(-600));
  assert.ok(!r.out.includes('run-suite.sh OK'), 'and it must not report OK');
  assert.match(r.out, /nodeExit=0 tests=<absent> pass=<absent> fail=<absent>/, 'the printed line must'
    + ' show BOTH the zero exit status and the absence of a summary: ' + r.out.slice(-600));
  assert.equal(r.notes.length, 7, 'the six summary keys plus the witness count: '
    + JSON.stringify(r.notes));
});

test('RUNNER-MINI-WRONG-TOTAL [HIGH, coverage]: a suite one row short of the pinned total is'
  + ' refused, in the total AND the pass count', (t) => {
  // One row removed from the mini suite: '# tests' and '# pass' both drop by one and nothing else
  // changes. This is the direction a silently unregistered test travels.
  const r = runRunner(buildMini(t, { rows: EXPECTED_TESTS - 2 }));
  assert.notEqual(r.status, 0, 'a wrong total must FAIL: ' + r.out.slice(-600));
  assert.equal(r.notes.length, 2, 'notes: ' + JSON.stringify(r.notes));
  assert.match(r.out, new RegExp("'# tests' is " + (EXPECTED_TESTS - 1) + '; expected ' + EXPECTED_TESTS));
  assert.match(r.out, new RegExp("'# pass' is " + (EXPECTED_TESTS - 1) + '; expected ' + EXPECTED_TESTS));
});

test('RUNNER-MINI-NODE-EXIT [HIGH, coverage]: requirement 8 is ENFORCED - a perfect summary with a'
  + ' non-zero node exit FAILS, and deleting that one check makes the same run print OK', (t) => {
  // V1(a). The stub prints EXACTLY the summary the runner requires (its own EXPECTED_TESTS and
  // EXPECTED_EVIDENCE) and then exits 1, so every summary check passes and the exit status is the
  // only thing left. On the round-34 bytes the identical situation printed OK with nodeExit=1 -
  // MEASURED by the round-34 verifier on the real tree, and by round 35 on the mini tree.
  const root = buildMini(t);
  const stub = writeStubNode(root, 1);
  const r = runRunner(root, {
    pathPrefix: stub,
    extraEnv: { STUB_TESTS: String(EXPECTED_TESTS), STUB_EVIDENCE: String(EXPECTED_EVIDENCE) },
  });
  assert.notEqual(r.status, 0, 'a non-zero node exit must FAIL the run: ' + r.out.slice(-600));
  assert.ok(!r.out.includes('run-suite.sh OK'), 'and it must not report OK');
  assert.match(r.out, new RegExp('nodeExit=1 tests=' + EXPECTED_TESTS + ' pass=' + EXPECTED_TESTS
    + ' fail=0 skipped=0 .*noSkipEvidenceLines=' + EXPECTED_EVIDENCE), 'the summary the runner'
    + ' requires was printed, so requirement 8 is the ONLY check left to refuse it: ' + r.out.slice(-700));
  assert.equal(r.notes.length, 1, 'exactly one failed check: ' + JSON.stringify(r.notes));
  assert.match(r.notes[0], /node exited 1/);

  // MUTATION CONTROL: delete the exit check and the SAME stub run is reported OK, exit 0. So the
  // check is load-bearing: without it the runner's requirement 8 is documentation only.
  const openRoot = buildMini(t, { runner: withoutExitCheck(RUNNER_SRC) });
  const openStub = writeStubNode(openRoot, 1);
  const open = runRunner(openRoot, {
    pathPrefix: openStub,
    extraEnv: { STUB_TESTS: String(EXPECTED_TESTS), STUB_EVIDENCE: String(EXPECTED_EVIDENCE) },
  });
  assert.equal(open.status, 0, 'mutation control: WITHOUT the exit check the same perfect summary'
    + ' with nodeExit=1 is reported OK. Observed: ' + open.out.slice(-600));
  assert.match(open.out, /run-suite\.sh OK: /);
  assert.match(open.out, /nodeExit=1 /, 'and the mutant still PRINTS the non-zero status it accepts');
});

test('RUNNER-MINI-FORGED-REPORTER [HIGH, coverage]: a caller-supplied reporter can no longer'
  + ' displace the built-in TAP, and without the pin it forges a green run', (t) => {
  // V1(b). node pairs --test-reporter with --test-reporter-destination BY INDEX, so on the
  // round-34 bytes a caller's first destination attached to the runner's BUILT-IN tap reporter:
  // the real TAP went elsewhere and a forged summary arrived on stdout.
  const root = buildMini(t);
  const forge = writeForgeModule(root);
  // (1) THE VERIFIER'S EXACT COMMAND SHAPE, down to /dev/null for the real TAP and /dev/stdout for
  // the forgery: node now refuses the invocation outright (its reporter and destination counts
  // differ), so no summary reaches the runner at all.
  const displaced = runRunner(root, { args: ['--test-name-pattern=ZZZ-NO-SUCH-ROW-PROOF',
    '--test-reporter=' + forge, '--test-reporter-destination=/dev/null',
    '--test-reporter-destination=/dev/stdout'] });
  assert.notEqual(displaced.status, 0, 'the forged invocation must FAIL: ' + displaced.out.slice(-700));
  assert.ok(!displaced.out.includes('run-suite.sh OK'), 'and it must not report OK');
  assert.match(displaced.out, /nodeExit=1 tests=<absent>/, 'node refuses the invocation, so the runner'
    + ' sees NO summary: ' + displaced.out.slice(-700));
  assert.equal(displaced.notes.length, 8, 'the six summary keys, the witness count and the exit'
    + ' status: ' + JSON.stringify(displaced.notes));

  // (2) THE SAME FORGERY WITH DESTINATIONS THAT DO NOT CRASH NODE. MEASURED: a path destination is
  // opened as a WriteStream and fsync'd, and /dev/null or /dev/stdout fails that with EINVAL on a
  // pipe - which is why the verifier's own command has nodeExit=1. This variant sends the real TAP
  // to a REGULAR FILE and the forgery to the stdout token, so node exits 0 and the exit-status
  // check cannot be what saves us: the index alignment itself must be unforgeable.
  const quietRoot = buildMini(t);
  const quietForge = writeForgeModule(quietRoot);
  const quiet = runRunner(quietRoot, { args: ['--test-name-pattern=ZZZ-NO-SUCH-ROW-PROOF',
    '--test-reporter=' + quietForge, '--test-reporter-destination=' + join(quietRoot, 'real.tap'),
    '--test-reporter-destination=stdout'] });
  assert.notEqual(quiet.status, 0, 'the aligned forgery must FAIL: ' + quiet.out.slice(-700));
  assert.ok(!quiet.out.includes('run-suite.sh OK'), 'and it must not report OK');

  // (3) MUTATION CONTROL: delete ONLY the pinned destination and the same forgery owns the TAP - a
  // green summary for a filtered run that executed nothing - and the runner prints OK, exit 0.
  const openRoot = buildMini(t, { runner: withoutReporterPin(RUNNER_SRC) });
  const openForge = writeForgeModule(openRoot);
  const forged = runRunner(openRoot, { args: ['--test-name-pattern=ZZZ-NO-SUCH-ROW-PROOF',
    '--test-reporter=' + openForge, '--test-reporter-destination=' + join(openRoot, 'real.tap'),
    '--test-reporter-destination=stdout'] });
  assert.equal(forged.status, 0, 'mutation control: WITHOUT the pin the forged reporter answers for a'
    + ' run that executed nothing and the runner reports OK. Observed: ' + forged.out.slice(-700));
  assert.match(forged.out, /run-suite\.sh OK: /);
  assert.match(forged.out, new RegExp('nodeExit=0 tests=' + EXPECTED_TESTS + ' pass=' + EXPECTED_TESTS
    + ' fail=0 skipped=0'), 'the forged summary is the one the runner accepts');
});
