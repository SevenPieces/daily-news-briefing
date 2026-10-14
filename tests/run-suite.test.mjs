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
//     runs in ~0.2 s (MEASURED), so the whole file costs a few seconds (2.4 s MEASURED in round 36,
//     at eight rows) and does not need the real three-minute suite (200 s MEASURED) to test the
//     instrument that measures it;
//   * every negative row comes with a MUTATION CONTROL: a single-property mutant of the same
//     runner bytes (the pin deleted, the exit check deleted, or the argv allowlist deleted) must
//     ACCEPT the construction the shipped runner refuses - so each check is shown to be
//     load-bearing, not decorative.
//
// ROUND 36 (SW47-F1, verify-02e8cc2 F2/F3). Sweep 47 MEASURED that the pin above closes only
// destination INDEXING: a caller-supplied reporter MODULE is imported into node's OWN process,
// writes the entire required TAP itself and calls process.exit(0) BEFORE any test runs - the
// shipped runner printed OK / exit 0 for an invocation with ZERO `ok`/`not ok` rows and ZERO
// `# Subtest:` headers. The exit check cannot catch it (the exit is 0 by design) and the module
// forges through a regular-FILE destination too, so no destination-side rule closes it. The remedy
// is an ARGV ALLOWLIST in the runner - forward ONLY --test-name-pattern, refuse every other
// argument BY NAME before the node call, drop NODE_OPTIONS - so the rows below became:
//   * RUNNER-MINI-ARGV-ALLOWLIST (new): every named channel refused by name with node NEVER
//     invoked, the documented pattern forwarding still working in both spellings, the bare run
//     still green, and NODE_OPTIONS proven (by a sentinel file the child would have written) not to
//     reach the child;
//   * RUNNER-MINI-EXIT-AT-LOAD-FORGE (new): the sweep's exact forge command refused BY NAME, and
//     the allowlist-deleted mutant forging OK/exit 0 with ZERO rows executed - its control;
//   * RUNNER-MINI-FORGED-REPORTER (corrected, verify-02e8cc2 F2): it now passes ONE destination,
//     which IS index-aligned, and it records that the TWO-destination shape is refused by NODE
//     (reporter/destination count mismatch) rather than measured as an "aligned forge";
//   * RUNNER-README-NUMBERS (new): the README's suite totals are pinned to the runner's own
//     literal, so the stale-681 documentation drift (SW47-F2) reddens the suite instead of
//     surviving a green run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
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

/** The round-36 shape (sweep 47, the headline): a reporter MODULE that writes the ENTIRE
 *  required TAP AT IMPORT and then calls process.exit(0), before a single test row runs. The write
 *  is SYNCHRONOUS (`writeSync`), so this module measures the RUNNER's argv guard and not whether a
 *  queued async stdout write survives an exit - the sweep's async-write twin behaved identically
 *  (MEASURED there: OK/exit 0 with 0 rows). */
function writeExitAtLoadModule(root, { tests = EXPECTED_TESTS, evidence = EXPECTED_EVIDENCE } = {}) {
  const forged = ['# tests ' + tests, '# pass ' + tests, '# fail 0', '# cancelled 0', '# skipped 0',
    '# todo 0'];
  for (let i = 1; i <= evidence; i++) {
    forged.push('# R31-NO-SKIP [forged-' + i + ']: notOk=0 skips=0 exit=0');
  }
  const NL = String.fromCharCode(10);
  const body = "import { writeSync } from 'node:fs';" + NL
    + 'writeSync(1, ' + JSON.stringify(forged.join(NL) + NL) + ');' + NL
    + 'process.exit(0);' + NL
    + 'export default async function* exitAtLoadReporter() {}' + NL;
  const path = join(root, 'forge-early.mjs');
  writeText(path, body);
  return path;
}

/** A module that RECORDS that node loaded it. Used as NODE_OPTIONS=--import=<this>: the sentinel
 *  file exists ONLY if the child inherited the environment, which is a positive measurement of the
 *  drop rather than an argument that the option was harmless. */
function writeSentinelModule(root, name = 'sentinel.mjs') {
  const NL = String.fromCharCode(10);
  const path = join(root, name);
  writeText(path, "import { writeFileSync } from 'node:fs';" + NL
    + "writeFileSync(process.env.R36_SENTINEL_PATH, 'node loaded this module from NODE_OPTIONS');" + NL);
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
/** MUTATION CONTROL (round 36, SW47-F1): delete ONLY the argv allowlist block, which restores the
 *  round-35 forwarding behaviour (arguments passed straight through) and, with it, the whole
 *  exit-at-load forgery. The block is delimited by its own BEGIN/END markers so the removal is one
 *  contiguous edit, and every premise is asserted - a marker that moves reddens the row instead of
 *  hollowing it. The markers bracket the NODE_OPTIONS drop too, because that is the same property
 *  (the caller's argv/environment is not forwarded) and not a second one. */
function withoutArgvAllowlist(src) {
  const begin = '# R36-ARGV-ALLOWLIST-BEGIN';
  const end = '# R36-ARGV-ALLOWLIST-END';
  const b = src.indexOf(begin);
  const e = src.indexOf(end);
  assert.ok(b > 0, 'mutation premise: the runner must carry the argv allowlist block');
  assert.ok(e > b, 'mutation premise: the allowlist block must be closed by its END marker');
  const body = src.slice(b, e);
  assert.ok(body.includes('--test-name-pattern=*'), 'mutation premise: the removed block must be'
    + ' the argv allowlist');
  assert.ok(body.includes("--test-name-pattern)"), 'mutation premise: the removed block must also'
    + ' carry the separate-value spelling');
  assert.ok(body.includes('unset NODE_OPTIONS'), 'mutation premise: the removed block must also drop'
    + ' NODE_OPTIONS, which is the same property');
  return src.slice(0, b) + 'FORWARDED=("$@")  # mutant: the allowlist (and NODE_OPTIONS drop) deleted'
    + src.slice(e + end.length);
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

test('RUNNER-MINI-FORGED-REPORTER [HIGH, coverage]: an INDEX-ALIGNED caller reporter (ONE'
  + ' destination) is refused by the pinned destination behind the argv guard, and deleting that pin'
  + ' lets the round-34 displacement forge a green run again', (t) => {
  // V1(b), CORRECTED in round 36 (verify-02e8cc2 F2). The round-35 row passed TWO destinations
  // against ONE caller reporter. With the runner's own pinned destination that is THREE
  // destinations for TWO reporters, so node refuses the invocation outright
  // (ERR_INVALID_ARG_VALUE, nodeExit=1, tests=<absent>, 8 checks) - the row was measuring node's
  // count check, not index alignment, and its comment ("node exits 0 and the exit-status check
  // cannot be what saves us") was false. The row now passes exactly ONE destination, which IS
  // index-aligned against the runner's pinned one, and it keeps the two-destination shape only as
  // the shape node itself refuses.
  const root = buildMini(t);
  const forge = writeForgeModule(root);
  const oneDest = ['--test-name-pattern=ZZZ-NO-SUCH-ROW-PROOF',
    '--test-reporter=' + forge, '--test-reporter-destination=' + join(root, 'real.tap')];

  // (1) THE SHIPPED RUNNER: the aligned forgery does not reach node at all - the round-36 argv
  // allowlist refuses the reporter BY NAME, before the node call.
  const refused = runRunner(root, { args: oneDest });
  assert.notEqual(refused.status, 0, 'the aligned forgery must FAIL: ' + refused.out.slice(-700));
  assert.ok(!refused.out.includes('run-suite.sh OK'), 'and it must not report OK');
  assert.ok(refused.out.includes('  - --test-reporter=' + forge), 'and the refusal must NAME the'
    + ' forwarded reporter: ' + refused.out.slice(-700));
  assert.ok(!refused.out.includes('nodeExit='), 'the refusal happens BEFORE the node call, so no'
    + ' node status can be printed at all');

  // (2) THE PIN IS STILL A REAL BARRIER BEHIND THE GUARD. Delete ONLY the allowlist, so the flag
  // reaches node again and the pin is the only thing left, and run the SAME index-aligned command:
  // the runner's pinned `stdout` (index 0) pairs with the built-in tap reporter, so the REAL TAP
  // goes to the stream this runner reads, while the caller's forge consumes the same event stream
  // and yields its forgery into the caller's FILE. The runner therefore reads real counters -
  // nodeExit=0, tests=1 (the filtered file-level test) - and refuses. This is the genuinely
  // index-aligned measurement F2 asked for: the forgery does not own stdout.
  const pinOnlyRoot = buildMini(t, { runner: withoutArgvAllowlist(RUNNER_SRC) });
  const pinOnlyForge = writeForgeModule(pinOnlyRoot);
  const pinOnly = runRunner(pinOnlyRoot, { args: ['--test-name-pattern=ZZZ-NO-SUCH-ROW-PROOF',
    '--test-reporter=' + pinOnlyForge, '--test-reporter-destination=' + join(pinOnlyRoot, 'real.tap')] });
  assert.notEqual(pinOnly.status, 0, 'without the allowlist the aligned forgery must STILL fail, on'
    + ' the very counters the filter would produce: ' + pinOnly.out.slice(-700));
  assert.ok(!pinOnly.out.includes('run-suite.sh OK'), 'and it must not report OK');
  assert.match(pinOnly.out, /nodeExit=0 tests=1 pass=1/, 'the real TAP reached the runner, so the pin'
    + ' held: ' + pinOnly.out.slice(-700));

  // (3) THE ROUND-34 SHAPE IS NODE-REFUSED, NOT INDEX-ALIGNED (F2, measured here). The same
  // allowlist-deleted mutant with the caller's SECOND destination on the stdout token is 2
  // reporters to 3 destinations, and NODE refuses the whole invocation before any reporter runs.
  const twoDest = runRunner(pinOnlyRoot, { args: ['--test-name-pattern=ZZZ-NO-SUCH-ROW-PROOF',
    '--test-reporter=' + pinOnlyForge, '--test-reporter-destination=' + join(pinOnlyRoot, 'real.tap'),
    '--test-reporter-destination=stdout'] });
  assert.notEqual(twoDest.status, 0, 'the two-destination shape must FAIL: ' + twoDest.out.slice(-700));
  assert.match(twoDest.out, /nodeExit=1 tests=<absent>/, 'and it must fail because NODE refuses the'
    + ' reporter/destination count mismatch - not because a filter ran nothing: ' + twoDest.out.slice(-700));
  assert.match(twoDest.out, /ERR_INVALID_ARG_VALUE|must match the number of specified/, 'node names'
    + ' the mismatch itself: ' + twoDest.out.slice(-700));
  assert.equal(twoDest.notes.length, 8, 'the six summary keys, the witness count and the exit status: '
    + JSON.stringify(twoDest.notes));

  // (4) MUTATION CONTROL: delete the pin AS WELL (one more single-property edit) and the same
  // two-destination shape becomes 2-vs-2, the caller's forge owns stdout, and the runner prints
  // OK/exit 0 for a filtered run that executed nothing. So the pin is load-bearing.
  const openRoot = buildMini(t, { runner: withoutReporterPin(withoutArgvAllowlist(RUNNER_SRC)) });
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

test('RUNNER-MINI-ARGV-ALLOWLIST [HIGH, coverage]: the runner forwards ONLY --test-name-pattern'
  + ' (both spellings) and REFUSES every other argument BY NAME before node is invoked, and it drops'
  + ' NODE_OPTIONS for the child', (t) => {
  // ROUND 36 (SW47-F1), the allowlist itself. Pinning a destination could not close a
  // caller-supplied reporter MODULE - it runs inside node's own process - so the runner stopped
  // forwarding anything it does not need. These legs measure the refusal, the surviving
  // demonstration, and the environment drop.
  const root = buildMini(t);
  const forge = writeForgeModule(root);
  const sentinel = writeSentinelModule(root);

  // (1) EVERY NAMED CHANNEL IS REFUSED BY NAME, WITH NODE NEVER INVOKED. The list includes the two
  // the sweep used, every loader/import spelling node accepts, an unknown flag, and the one allowed
  // flag used in a shape that would forward no value.
  const refused = [
    ['--test-reporter=' + forge, '--test-reporter=' + forge],
    ['--test-reporter-destination=stdout', '--test-reporter-destination=stdout'],
    ['--import=' + sentinel, '--import=' + sentinel],
    ['--require=./x.cjs', '--require=./x.cjs'],
    ['-r', '-r'],
    ['--loader=./x.mjs', '--loader=./x.mjs'],
    ['--experimental-loader=./x.mjs', '--experimental-loader=./x.mjs'],
    ['--test-concurrency=1', '--test-concurrency=1'],
    ['--weird-unknown=1', '--weird-unknown=1'],
    ['--test-name-pattern', '--test-name-pattern (no value follows it)'],
  ];
  for (const [arg, named] of refused) {
    const r = runRunner(root, { args: [arg] });
    assert.notEqual(r.status, 0, 'the runner must REFUSE ' + arg + ': ' + r.out.slice(-500));
    assert.ok(!r.out.includes('run-suite.sh OK'), 'and ' + arg + ' must not report OK');
    assert.ok(r.out.split(String.fromCharCode(10)).includes('  - ' + named), 'the refusal must NAME '
      + named + ' exactly: ' + r.out.slice(-500));
    assert.ok(!r.out.includes('nodeExit='), 'and it must happen BEFORE the node call, so no node'
      + ' status can be printed for ' + arg + ': ' + r.out.slice(-500));
  }

  // (2) THE DOCUMENTED FORWARDING SURVIVES, IN BOTH SPELLINGS NODE ACCEPTS. A pattern that matches
  // no row makes node report one file-level test, so the runner reads tests=1 pass=1 and refuses on
  // its counters. That result is the PROOF the flag reached node: had the allowlist silently dropped
  // it, the same mini tree would be green at EXPECTED_TESTS.
  const filteredEq = runRunner(root, { args: ['--test-name-pattern=ZZZ-NO-SUCH-ROW-PROOF'] });
  assert.notEqual(filteredEq.status, 0, 'a filtered run must not be green: ' + filteredEq.out.slice(-500));
  assert.match(filteredEq.out, /nodeExit=0 tests=1 pass=1/, 'the = spelling must reach node: '
    + filteredEq.out.slice(-500));
  const filteredSpace = runRunner(root, { args: ['--test-name-pattern', 'ZZZ-NO-SUCH-ROW-PROOF'] });
  assert.notEqual(filteredSpace.status, 0, 'the separate-value spelling must not be green either: '
    + filteredSpace.out.slice(-500));
  assert.match(filteredSpace.out, /nodeExit=0 tests=1 pass=1/, 'and it must reach node the same way: '
    + filteredSpace.out.slice(-500));

  // (3) THE BARE RUN IS UNCHANGED: the allowlist cannot have narrowed the documented invocation.
  const bare = runRunner(root);
  assert.equal(bare.status, 0, 'the bare documented run must stay green: ' + bare.out.slice(-600));
  assert.match(bare.out, /run-suite\.sh OK: /);
  assert.match(bare.out, new RegExp('nodeExit=0 tests=' + EXPECTED_TESTS + ' pass=' + EXPECTED_TESTS
    + ' fail=0 skipped=0'));

  // (4) NODE_OPTIONS IS THE SAME CHANNEL WEARING THE ENVIRONMENT, AND IT IS DROPPED - measured, not
  // argued: the module writes a sentinel file only if node loads it, so the file's absence is the
  // evidence. The control below shows the sentinel DOES appear when the guard is deleted, so the
  // probe is not vacuous.
  const sentinelPath = join(root, 'sentinel.out');
  const withEnv = runRunner(root, { extraEnv: {
    NODE_OPTIONS: '--import=' + pathToFileURL(sentinel).href, R36_SENTINEL_PATH: sentinelPath } });
  assert.equal(withEnv.status, 0, 'dropping NODE_OPTIONS must leave the run green: ' + withEnv.out.slice(-600));
  assert.match(withEnv.out, /ignoring NODE_OPTIONS/, 'and the drop is ANNOUNCED, not silent');
  assert.ok(!existsSync(sentinelPath), 'MEASURED: NODE_OPTIONS=--import must NOT reach the child; the'
    + ' sentinel file exists, so node loaded the caller module');

  const openRoot = buildMini(t, { runner: withoutArgvAllowlist(RUNNER_SRC) });
  const openSentinel = writeSentinelModule(openRoot);
  const openSentinelPath = join(openRoot, 'sentinel.out');
  const openEnv = runRunner(openRoot, { extraEnv: {
    NODE_OPTIONS: '--import=' + pathToFileURL(openSentinel).href, R36_SENTINEL_PATH: openSentinelPath } });
  assert.ok(existsSync(openSentinelPath), 'mutation control: with the allowlist (and its NODE_OPTIONS'
    + ' drop) deleted the child DOES inherit the environment and load the caller module. Observed exit '
    + openEnv.status);
});

test('RUNNER-MINI-EXIT-AT-LOAD-FORGE [HIGH, coverage]: the sweep\'s exact forge command - a reporter'
  + ' module that writes the required TAP at import and exits 0 before any test - now FAILS BY NAME,'
  + ' and with the allowlist deleted it forges a green run that executed NOTHING', (t) => {
  // SW47-F1's headline, reproduced here as the control pair. The module is imported by node, writes
  // the six summary lines and the four witness lines, and calls process.exit(0) - so the exit-status
  // check cannot fire (the exit is 0 by design) and the witness count is satisfied by the module.
  const root = buildMini(t);
  const early = writeExitAtLoadModule(root);

  // (1) THE SWEEP'S EXACT COMMAND on the shipped runner: refused BY NAME, and node is never invoked.
  const shipped = runRunner(root, { args: ['--test-name-pattern=ZZZ-NO-SUCH-ROW-PROOF',
    '--test-reporter=' + early, '--test-reporter-destination=stdout'] });
  assert.notEqual(shipped.status, 0, 'the exit-at-load forge must FAIL: ' + shipped.out.slice(-700));
  assert.ok(!shipped.out.includes('run-suite.sh OK'), 'and it must not report OK');
  assert.ok(shipped.out.split(String.fromCharCode(10)).includes('  - --test-reporter=' + early),
    'the refusal must NAME the forwarded reporter: ' + shipped.out.slice(-700));
  assert.ok(shipped.out.split(String.fromCharCode(10)).includes('  - --test-reporter-destination=stdout'),
    'and the destination it came with: ' + shipped.out.slice(-700));
  assert.ok(!shipped.out.includes('nodeExit='), 'node must never be invoked, so no node status exists');

  // (2) THE SAME MODULE WITH A REGULAR-FILE DESTINATION is refused identically - the sweep measured
  // that this module forges through a file destination too, so no destination-side rule closes it.
  const fileDest = runRunner(root, { args: ['--test-name-pattern=ZZZ-NO-SUCH-ROW-PROOF',
    '--test-reporter=' + early, '--test-reporter-destination=' + join(root, 'real.tap')] });
  assert.notEqual(fileDest.status, 0, 'the file-destination variant must FAIL: ' + fileDest.out.slice(-700));
  assert.ok(!fileDest.out.includes('run-suite.sh OK'), 'and it must not report OK');
  assert.ok(!fileDest.out.includes('nodeExit='), 'and node must never be invoked for it either');

  // (3) MUTATION CONTROL: delete ONLY the allowlist and the SAME command prints OK / exit 0. The
  // runner executed ZERO rows - this is the exact fail-open the guard closes, and the guard is the
  // only thing standing between the two lines below.
  const openRoot = buildMini(t, { runner: withoutArgvAllowlist(RUNNER_SRC) });
  const openEarly = writeExitAtLoadModule(openRoot);
  const forged = runRunner(openRoot, { args: ['--test-name-pattern=ZZZ-NO-SUCH-ROW-PROOF',
    '--test-reporter=' + openEarly, '--test-reporter-destination=stdout'] });
  assert.equal(forged.status, 0, 'mutation control: WITHOUT the allowlist the exit-at-load module owns'
    + ' the run and the runner reports OK. Observed: ' + forged.out.slice(-700));
  assert.match(forged.out, /run-suite\.sh OK: /);
  assert.match(forged.out, new RegExp('nodeExit=0 tests=' + EXPECTED_TESTS + ' pass=' + EXPECTED_TESTS
    + ' fail=0 skipped=0'), 'with the forged summary the runner accepts: ' + forged.out.slice(-700));
  assert.equal((forged.out.match(/^(ok|not ok) /gm) || []).length, 0, 'and the forged run emitted ZERO'
    + ' test rows - a green verdict for a suite that executed nothing: ' + forged.out.slice(-700));
  assert.equal((forged.out.match(/^# Subtest:/gm) || []).length, 0, 'and ZERO subtest headers, which'
    + ' is the shape the sweep measured on the round-35 bytes');
});

test('RUNNER-README-NUMBERS [LOW, coverage]: the suite totals the README tells a reader to expect are'
  + ' the runner\'s own pinned literal and add up', () => {
  // SW47-F2 / verify-02e8cc2 F1: after round 35 bumped the total from 681 to 687 the README kept
  // 681 in four sentences, and NO test policed it - so a green suite co-existed with false
  // documentation. This row is the police. It reads the same README the reader does.
  const readme = readFileSync(join(SKILL_ROOT, 'README.md'), 'utf8');
  const quoted = [...readme.matchAll(/`# (tests|pass) ([0-9]+)`/g)];
  assert.ok(quoted.length >= 2, 'the README must quote the summary lines the runner requires; found '
    + quoted.length);
  for (const m of quoted) {
    assert.equal(Number(m[2]), EXPECTED_TESTS, 'README: the quoted `# ' + m[1] + ' ' + m[2]
      + '` is STALE - tests/run-suite.sh pins ' + EXPECTED_TESTS + ' and this literal can only go'
      + ' stale loudly');
  }
  const sums = [...readme.matchAll(/([0-9]+) tests \/ ([0-9]+) pass(?: \/ ([0-9]+) fail)?/g)];
  assert.ok(sums.length >= 2, 'the README must state the suite totals it tells the reader to expect;'
    + ' found ' + sums.length);
  for (const m of sums) {
    assert.equal(Number(m[1]), EXPECTED_TESTS, 'README: "' + m[0] + '" is STALE - the runner pins '
      + EXPECTED_TESTS);
    if (m[3] !== undefined) {
      assert.equal(Number(m[2]) + Number(m[3]), Number(m[1]), 'README: "' + m[0] + '" does not add up'
        + ' (pass + fail must equal tests)');
    }
  }
});
