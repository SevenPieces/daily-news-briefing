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

function runRunner(root, { args = [], extraEnv = {}, pathPrefix = null, bashPrelude = null,
  bashPreludeEnv = {} } = {}) {
  // The runner is invoked the way its own documentation describes - from a shell, not from
  // inside a node:test child. Inheriting THIS process's NODE_TEST_CONTEXT would make node refuse
  // to load the mini suite at all; that stand-down has its own row below (RUNNER-MINI-NO-SUMMARY),
  // which sets it EXPLICITLY through extraEnv - so the deletion happens BEFORE the merge, or that
  // row would silently measure the green case (MEASURED while building this row).
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  Object.assign(env, extraEnv);
  if (pathPrefix) env.PATH = pathPrefix + ':' + env.PATH;
  // bashPrelude: a fragment prepended to the runner INSIDE the child bash, so a condition that
  // only exists inside a shell (a readonly variable, the exported BASH_FUNC_node%% entry) can be
  // established before the runner's own body runs. The runner bytes under test are unchanged - this is the call shape,
  // not a mutant of the file.
  const argv = bashPrelude === null
    ? ['tests/run-suite.sh', ...args]
    : ['-c', bashPrelude + String.fromCharCode(10) + 'exec bash tests/run-suite.sh "$@"', 'bash',
      ...args];
  const r = spawnSync('bash', argv, {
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

// ---------------------------------------------------------------------------
// ROUND 37 (SW48-F1, V36-F1, V36-F2a, SW48-F3). The round-36 runner rested the whole
// forged-summary class on requirement 8 alone, because the ONE argument it forwards -
// `--test-name-pattern=<value>` - is itself a write channel: a value containing a
// newline is echoed verbatim by node's own ERR_INVALID_ARG_VALUE message on STDERR, and
// the runner merged stderr into the TAP it parses (`2>&1 | tee`). Round 37 closes the
// value channel in two independent ways (a named control-character refusal, and parsing
// ONLY node's stdout), makes the NODE_OPTIONS drop honest (verified, not announced),
// closes the ambient NODE_TEST_CONTEXT stand-down in-repo, and scrubs shell-function
// shadows of the tools this runner invokes. Each guard below has its own single-property
// mutant, so every one is shown to be load-bearing rather than decorative.
// ---------------------------------------------------------------------------
const NL = String.fromCharCode(10);
const RUNNER_CC_BEGIN = '# >>> R37 PATTERN-VALUE CONTROL-CHARACTER RULE - BEGIN';
const RUNNER_CC_END = '# <<< R37 PATTERN-VALUE CONTROL-CHARACTER RULE - END';
const RUNNER_UNSET_NTC = 'unset NODE_TEST_CONTEXT';
const RUNNER_UNSET_F = 'unset -f node tee awk mktemp grep sed cut cat';

/** MUTATION CONTROL: delete ONLY the round-37 pattern-value control-character rule.
 *  The allowlist and every other round-36 property stay in place, so the mutant isolates
 *  the control-character refusal - and the by-value injection it closes reaches node
 *  again (node then refuses the regex, which is exactly the single-check margin SW48-F1
 *  measured). Inserting a no-op at the marker keeps the two position-based markers valid
 *  for withoutMergedStreams, which is the other property this pair measures. */
function withoutControlCharRule(src) {
  const b = src.indexOf(RUNNER_CC_BEGIN);
  const e = src.indexOf(RUNNER_CC_END);
  assert.ok(b > 0, 'mutation premise: the runner must carry the control-character rule markers');
  assert.ok(e > b, 'mutation premise: the control-character rule must be closed by its END marker');
  const body = src.slice(b, e);
  assert.ok(body.includes('PATTERN_VALUE') && body.includes('[[:cntrl:]]'),
    'mutation premise: the removed block must be the control-character refusal');
  assert.ok(body.includes('CONTROL CHARACTER'), 'mutation premise: and it must be the refusal'
    + ' MESSAGE, so a marker that drifted away from the rule reddens this row');
  return src.slice(0, b) + ': # mutant: R37 control-character rule deleted' + NL
    + src.slice(e + RUNNER_CC_END.length);
}

/** MUTATION CONTROL: delete ONLY the round-37 honest NODE_OPTIONS drop. The mutant keeps
 *  the ANNOUNCEMENT (a caller still reads 'ignoring NODE_OPTIONS') while never verifying
 *  that the variable is gone - the exact falsity V36-F2(a) names, and the shape that lets
 *  a readonly NODE_OPTIONS reach the child while the runner says it dropped it. */
function withoutHonestEnvDrop(src) {
  const start = src.indexOf('if [ -n "${NODE_OPTIONS:-}" ]; then');
  assert.ok(start > 0, 'mutation premise: the runner must carry the NODE_OPTIONS drop');
  const endMarker = RUNNER_UNSET_NTC;
  const end = src.indexOf(endMarker, start);
  assert.ok(end > start, 'mutation premise: the drop must end before the NODE_TEST_CONTEXT unset');
  const body = src.slice(start, end);
  assert.ok(body.includes('CANNOT BE DROPPED'), 'mutation premise: the removed block must be the'
    + ' VERIFIED drop (its refusal message) and not the announcement alone');
  assert.ok(body.includes('ignoring NODE_OPTIONS'), 'mutation premise: and it must contain the'
    + ' announcement it will now make unconditionally');
  return src.slice(0, start)
    + 'if [ -n "${NODE_OPTIONS:-}" ]; then' + NL
    + '  echo "run-suite.sh: ignoring NODE_OPTIONS (${NODE_OPTIONS}) - mutant: the drop is announced'
    + ' but NOT verified" >&2' + NL
    + 'fi' + NL + 'unset NODE_OPTIONS' + NL
    + src.slice(end);
}

/** MUTATION CONTROL: delete ONLY the round-37 `unset NODE_TEST_CONTEXT` line. This is the
 *  ONE-LINE remedy the round-36 verifier measured, so removing exactly one line must bring
 *  the ambient stand-down back. */
function withoutNodeTestContextUnset(src) {
  const line = RUNNER_UNSET_NTC + NL;
  assert.ok(src.includes(line), 'mutation premise: the runner must unset NODE_TEST_CONTEXT');
  const once = src.replace(line, '');
  assert.ok(!once.includes(line), 'mutation premise: the unset must appear exactly once');
  return once;
}

/** MUTATION CONTROL: delete ONLY the round-37 shell-function scrub. */
function withoutFunctionScrub(src) {
  const line = RUNNER_UNSET_F + ' 2>/dev/null || true' + NL;
  assert.ok(src.includes(line), 'mutation premise: the runner must scrub shell-function shadows');
  return src.replace(line, '');
}

/** MUTATION CONTROL: restore the round-36 SINGLE-STREAM command (`2>&1 | tee "$TAP"`), so
 *  node's stderr is parsed as TAP again. This is the second half of the SW48-F1 remedy: with
 *  it restored the injected bytes reach the summary parser, and with it deleted they cannot. */
function withoutMergedStreams(src) {
  const split = '> "$TAP" 2> "$STDERR"';
  assert.ok(src.includes(split), 'mutation premise: the runner must capture stdout and stderr'
    + ' separately');
  const mutant = src.replace(split, '2>&1 | tee "$TAP"');
  assert.ok(mutant !== src, 'mutation premise: the split redirection must be replaced');
  // The mutant has no stderr file, so the stand-down check and the stderr replay must not
  // reference one: with the round-36 command they read the same merged TAP instead.
  return mutant
    .replace('$(grep -c \'not re-run inside a child harness\' "$STDERR")',
      '$(grep -c \'not re-run inside a child harness\' "$TAP")')
    .replace('if [ -s "$STDERR" ]; then', 'if false; then');
}

/** The sweep-48 payload: a pattern value whose second line onward IS the forged TAP. */
function forgedPatternValue(tests = EXPECTED_TESTS, evidence = EXPECTED_EVIDENCE) {
  const forged = ['# tests ' + tests, '# pass ' + tests, '# fail 0', '# cancelled 0', '# skipped 0',
    '# todo 0'];
  for (let i = 1; i <= evidence; i++) {
    forged.push('# R31-NO-SKIP [forged-' + i + ']: notOk=0 skips=0 exit=0');
  }
  // The sweep's value OPENS with a newline, so node's unterminated-group message carries
  // the rest of the value as fresh column-0 lines.
  return String.fromCharCode(10) + forged.join(String.fromCharCode(10));
}

/** The two SHELL-SHADOWING routes (SW48-F3), each captured from a real bash rather than spelled
 *  by this test: the BASH_ENV file whose function bash sources before the runner body, and the
 *  EXPORTED function encoding (BASH_FUNC_node%%) that every bash child inherits from the
 *  environment. Passing exported=true returns the captured ENVIRONMENT VALUE, not a file path.
 *  MEASURED: bash does NOT import an exported function when BASH_ENV is set, so the two routes
 *  are mutually exclusive and each is measured on its own.
 */
function writeBashEnvNodeFunction(root, { exported = false } = {}) {
  const lines = ['node() {'];
  lines.push('  echo "# tests ' + EXPECTED_TESTS + '"');
  lines.push('  echo "# pass ' + EXPECTED_TESTS + '"');
  lines.push('  echo "# fail 0"');
  lines.push('  echo "# cancelled 0"');
  lines.push('  echo "# skipped 0"');
  lines.push('  echo "# todo 0"');
  for (let i = 1; i <= EXPECTED_EVIDENCE; i++) {
    lines.push('  echo "# R31-NO-SKIP [fn-' + i + ']: notOk=0 skips=0 exit=0"');
  }
  // NO `exit` IN THIS FUNCTION: an exit pre-empts the run so completely that the runner prints no
  // counter line and no TAP at all, which is a different failure mode from the forged-summary
  // ACCEPTANCE this leg measures. Returning the summary to the caller is the shape sweep 48 saw.
  lines.push('}');
  if (!exported) {
    const path = join(root, 'bash-env.sh');
    writeText(path, lines.join(NL) + NL + 'export -f node' + NL);
    return path;
  }
  // Capture the BASH_FUNC_node entry from a bash that HAS the export (`env -0` in the same shell).
  const probe = spawnSync('bash', ['-c', lines.join(NL) + NL + 'export -f node' + NL + 'env -0'], {
    encoding: 'utf8', env: { PATH: process.env.PATH },
  });
  assert.equal(probe.status, 0, 'the exported-function probe must run: ' + String(probe.stderr));
  const entry = String(probe.stdout).split(String.fromCharCode(0))
    .find((l) => l.startsWith('BASH_FUNC_node'));
  assert.ok(entry, 'the probe must capture BASH_FUNC_node from the environment of a real bash: '
    + JSON.stringify(String(probe.stdout).slice(0, 400)));
  // The ENVIRONMENT VALUE is the part AFTER the name and the '=' - a function body opening
  // with '() {' - because the variable NAME already carries the function name. MEASURED: bash
  // silently IGNORES an entry whose value repeats it.
  return entry.slice(entry.indexOf('=') + 1);  return entry.slice(entry.indexOf('=') + 1);
}

/** POLICE EVERY NUMBER IN THE README'S SUITE-TOTAL SENTENCES (SW48-F2, round 37).
 *  Returns a list of human-readable errors (empty = clean). \`expectPass\` is the
 *  no-briefings pass count the README's other sentences already quote (EXPECTED_TESTS - 20).
 *
 *  The round-36 row matched exactly two spellings (backtick-quoted summary lines and
 *  "N tests / M pass" with an OPTIONAL fail component), so README:204/":205" - which state
 *  690 and 670 in prose - were unpoliced: changing them to 661/999 left the row green.
 *  The rule below reads those sentences by SHAPE and checks every number in them:
 *    - "N-row suite"            -> N must equal the runner's pinned total;
 *    - "M of the N passing"     -> N is the total and M is the no-briefings pass count;
 *    - "N tests / M pass / K fail" -> N the total and pass + fail = tests (arithmetic in BOTH
 *      directions: a broken sum is RED even when N is right).
 *  A number that is none of those is an error, so a NEW number cannot be added to those
 *  sentences without the row noticing. */
// 672 = 692 - 20: the 20 cases that bind `briefings/` by absolute path fail without it. The 20
// is MEASURED (round 37: the HEAD bytes with `briefings/` removed give 690 / 670 / 20, and the
// round-37 bytes give 692 / 672 / 20) rather than DERIVED, because the two new runner rows do
// not need the fixture and a future subtraction would assert a wrong prose total.
const README_PASS_WITHOUT_FIXTURE = 672;
function readmeProseErrors(readme, expectPass = README_PASS_WITHOUT_FIXTURE) {
  const errors = [];
  let located = 0;
  const sentences = String(readme).split(/(?<=[.])\s+/);
  for (const sentence of sentences) {
    if (!/row suite|passing|tests \//.test(sentence)) continue;
    located++;
    const hit = (...m) => errors.push(m.join(' '));
    const blanket = new RegExp('([0-9]+)-row suite', 'g');
    for (const m of sentence.matchAll(blanket)) {
      const n = Number(m[1]);
      if (n !== EXPECTED_TESTS) {
        hit('the README sentence "..."-' + n + '-row suite" is STALE - the runner pins '
          + EXPECTED_TESTS + ' (README:204)');
      }
    }
    const prose = new RegExp('([0-9]+)\\s+of\\s+the\\s+([0-9]+)\\s+passing', 'g');
    for (const m of sentence.matchAll(prose)) {
      if (Number(m[2]) !== EXPECTED_TESTS) {
        hit('the README sentence "..' + m[1] + ' of the ' + m[2] + ' passing" states a total of '
          + m[2] + '; the runner pins ' + EXPECTED_TESTS + ' (README:205)');
      }
      if (Number(m[1]) !== expectPass) {
        hit('the README sentence "..' + m[1] + ' of the ' + m[2] + ' passing" states ' + m[1]
          + ' passing without the briefings/ fixture; the runner measures ' + expectPass
          + ' of ' + EXPECTED_TESTS + ' (670-pair, README:205)');
      }
    }
    const triples = new RegExp('([0-9]+) tests / ([0-9]+) pass / ([0-9]+) fail', 'g');
    const seen = [...sentence.matchAll(triples)];
    for (const m of seen) {
      const [tests, pass, fail] = [Number(m[1]), Number(m[2]), Number(m[3])];
      if (tests !== EXPECTED_TESTS) {
        hit('the README states "' + m[0] + '"; the runner pins ' + EXPECTED_TESTS);
      }
      if (pass + fail !== tests) {
        hit('README: "' + m[0] + '" does not add up: ' + pass + ' + ' + fail + ' = ' + (pass + fail)
          + ', not ' + tests + ' (the arithmetic is checked in BOTH directions, so a stale pass'
          + ' count cannot hide behind a right total)');
      }
    }
    // A "tests / pass" pair WITHOUT the fail component is the shape the round-36 row accepted: it
    // is NOT the full triple, so it is an error here (the arithmetic cannot be checked, and the
    // mandate's F3 red case was exactly this).
    const loose = new RegExp('([0-9]+) tests / ([0-9]+) pass(?!/ )', 'g');
    for (const m of sentence.matchAll(loose)) {
      const tight = seen.some((s) => sentence.includes(m[1] + ' tests / ' + m[2] + ' pass / '));
      if (!tight) hit('the README states "' + m[0] + '" WITHOUT its fail component, so no arithmetic'
        + ' can be checked - the FULL triple is required (README:210/213)');
    }
  }
  if (located < 2) {
    errors.push('the README must carry at least the two suite-total sentences this police reads'
      + ' ("-row suite" / "of the ... passing" / "tests / ... pass / ... fail"); found ' + located
      + '. A README that no longer states its totals is a hole in this row, not a free pass.');
  }
  return errors;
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

test('RUNNER-MINI-NO-SUMMARY [HIGH, coverage]: the ambient NODE_TEST_CONTEXT stand-down is CLOSED'
  + ' IN-REPO by the runner\'s own unset (V36-F1), and deleting that ONE line brings it back', (t) => {
  // ROUND 37, V36-F1. This row used to assert that the runner REFUSES an ambient stand-down.
  // The round-36 verifier MEASURED that the refusal was not the whole story: ONE line
  // \`unset NODE_TEST_CONTEXT\` turns the same environment into a green suite, i.e. the
  // documented "unclosable in-repo" residual was FALSE. The row now measures BOTH directions of
  // the closure - the variable present must be GREEN (the stand-down never happens), and a
  // single-line mutant that drops the unset must bring the round-34 no-summary refusal back.
  //
  // The variable is passed EXPLICITLY here (the helper is only for the ambient case); it is
  // \`1\` - a value node's own runner never sets - which is the exact ambient stand-down.
  const green = runRunner(buildMini(t), { extraEnv: { NODE_TEST_CONTEXT: '1' } });
  assert.equal(green.status, 0, 'WITH the unset the ambient NODE_TEST_CONTEXT must produce a GREEN'
    + ' run, not a refusal: the variable is gone before node starts, so nothing stands down. '
    + green.out.slice(-700));
  assert.match(green.out, /run-suite\.sh OK: /);
  assert.match(green.out, new RegExp('nodeExit=0 tests=' + EXPECTED_TESTS + ' pass=' + EXPECTED_TESTS
    + ' fail=0 skipped=0'), 'and the suite really ran: ' + green.out.slice(-700));
  assert.match(green.out, new RegExp('standDownDiagnostics=0 noSkipEvidenceLines=' + EXPECTED_EVIDENCE),
    'and no stand-down diagnostic is present: ' + green.out.slice(-700));

  // MUTATION CONTROL, ONE LINE: delete ONLY \`unset NODE_TEST_CONTEXT\`. The same environment
  // must now produce the round-34 failure mode - node refuses to load the files, prints no
  // summary at all, and the runner refuses the run on every summary key. This is what makes the
  // unset load-bearing rather than a line that happens to be there.
  const open = runRunner(buildMini(t, { runner: withoutNodeTestContextUnset(RUNNER_SRC) }),
    { extraEnv: { NODE_TEST_CONTEXT: '1' } });
  assert.notEqual(open.status, 0, 'mutation control: WITHOUT the unset the same ambient stand-down'
    + ' must FAIL: ' + open.out.slice(-600));
  assert.ok(!open.out.includes('run-suite.sh OK'), 'and the mutant must not report OK');
  assert.match(open.out, /nodeExit=0 tests=<absent> pass=<absent> fail=<absent>/, 'the mutant run'
    + ' must print the ZERO exit status with NO summary, which is the silent stand-down an'
    + ' exit-code gate reads as green: ' + open.out.slice(-600));
  // The diagnostic node prints for an ambient recursion context is node's own wording ("node:test
  // run() is being called recursively within a test file. skipping running files"), on STDERR - the
  // runner's own stand-down-string check is about the HARNESS's wording, which a node-level
  // stand-down never reaches. Both are asserted so the mutant is shown to be the real stand-down.
  assert.match(open.out, /being called recursively within a test file\. skipping running files/,
    'and node\'s own stand-down diagnostic must be present, on stderr, where the runner looks for'
    + ' its own reference to it: ' + open.out.slice(-600));
  assert.match(open.out, /node STDERR \(not parsed as TAP; read for the stand-down check\)/,
    'and the runner must have filed it as stderr, not as TAP: ' + open.out.slice(-600));
  assert.equal(open.notes.length, 7, 'the six summary keys plus the witness count: '
    + JSON.stringify(open.notes));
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

test('RUNNER-PATTERN-VALUE [MEDIUM, coverage]: the pattern VALUE is refused BY NAME when it carries a'
  + ' control character, and ONLY node stdout is parsed as TAP (SW48-F1a + b)', (t) => {
  // SWEEP 48'S HEADLINE. The allowlist closes every code-loading argv channel, but the ONE
  // argument it forwards is itself a write channel: a value containing a newline is echoed
  // VERBATIM by node's own ERR_INVALID_ARG_VALUE message on STDERR, and the round-36 runner
  // merged stderr into the parsed TAP (\`2>&1 | tee\`). Every summary, counter and evidence
  // check then passed on a run that executed ZERO rows; the ONLY refusal was requirement 8 -
  // node's exit status for an invalid regex, a property the runner does not own. LEG (2) below
  // measures that margin directly: merge the streams and delete this one rule, and the runner
  // prints OK with zero test rows.
  const root = buildMini(t);
  const value = forgedPatternValue();

  // (1) BOTH SPELLINGS ARE REFUSED BY NAME, BEFORE NODE IS INVOKED.
  for (const args of [['--test-name-pattern=' + value], ['--test-name-pattern', value]]) {
    const refused = runRunner(root, { args });
    assert.notEqual(refused.status, 0, 'the sweep-48 pattern value must FAIL: ' + refused.out.slice(-700));
    assert.ok(!refused.out.includes('run-suite.sh OK'), 'and it must not report OK');
    assert.match(refused.out, /REFUSED: the --test-name-pattern value contains a CONTROL CHARACTER/,
      'the refusal must be NAMED (SW48-F1a) rather than a generic refusal: ' + refused.out.slice(-700));
    assert.ok(!refused.out.includes('nodeExit='), 'and it must happen BEFORE the node call, so the'
      + ' refusal does not depend on node exit status at all: ' + refused.out.slice(-700));
  }

  // (2) THE MUTANT PAIR. Delete ONLY the control-character rule and the value reaches node again;
  // because the streams are still separate, node's echoed value is written to node's STDERR and
  // the parser (stdout only) is untouched - so the injection is VISIBLE and INERT.
  const openRoot = buildMini(t, { runner: withoutControlCharRule(RUNNER_SRC) });
  const reached = runRunner(openRoot, { args: ['--test-name-pattern=' + value] });
  assert.notEqual(reached.status, 0, 'with the rule deleted the invalid regex must still refuse: '
    + reached.out.slice(-700));
  assert.match(reached.out, /ERR_INVALID_ARG_VALUE/, 'and node must name the invalid regular'
    + ' expression: ' + reached.out.slice(-700));
  assert.ok(reached.out.includes(value), 'MEASURED: without the rule the value IS echoed by node -'
    + ' the payload reached the process: ' + reached.out.slice(-900));
  assert.match(reached.out, /tests=<absent> pass=<absent>/, 'and yet the parse read NO summary at'
    + ' all, because node stdout carried none: ' + reached.out.slice(-900));

  // (3) ...AND WITH BOTH GUARDS DELETED THE FORGERY IS COMPLETE. Restore the round-36 single-stream
  // command (stderr merged into the parsed TAP) on top of the rule-deleted mutant and the same ARGV
  // - the only input - makes the runner print OK / exit 0 with zero test rows: the exact margin
  // SW48-F1 measured, and the reason BOTH legs of the remedy are load-bearing.
  const forgedRoot = buildMini(t, { runner: withoutMergedStreams(withoutControlCharRule(RUNNER_SRC)) });
  const forged = runRunner(forgedRoot, { args: ['--test-name-pattern=' + value] });
  assert.equal(forged.status, 0, 'mutation control: with the control-character rule and the'
    + ' stdout-only parse both deleted, the argv-only forgery must print OK / exit 0. Observed: '
    + forged.out.slice(-800));
  assert.match(forged.out, /run-suite\.sh OK: /);
  assert.match(forged.out, new RegExp('tests=' + EXPECTED_TESTS + ' pass=' + EXPECTED_TESTS
    + ' fail=0 skipped=0'), 'with the forged summary the runner accepts: ' + forged.out.slice(-800));
  assert.equal((forged.out.match(/^# Subtest:/gm) || []).length, 0, 'and the forged run emitted ZERO'
    + ' subtest headers: ' + forged.out.slice(-800));

  // (4) THE ROUND-37 COMMAND IS STILL THE ONE THE DOCS DESCRIBE, and a legitimate filter still
  // reaches node in both spellings - so the two guards did not narrow the documented invocation.
  const bare = runRunner(buildMini(t));
  assert.equal(bare.status, 0, 'the bare documented run must stay green: ' + bare.out.slice(-700));
  const filterEq = runRunner(root, { args: ['--test-name-pattern=ZZZ-NO-SUCH-ROW-PROOF'] });
  assert.match(filterEq.out, /nodeExit=0 tests=1 pass=1/, 'a legitimate pattern must still reach'
    + ' node: ' + filterEq.out.slice(-700));
  const filterSpace = runRunner(root, { args: ['--test-name-pattern', 'ZZZ-NO-SUCH-ROW-PROOF'] });
  assert.match(filterSpace.out, /nodeExit=0 tests=1 pass=1/, 'in the separate-value spelling too: '
    + filterSpace.out.slice(-700));
  // A TAB is refused as well: the rule is ALL control characters, not just newlines.
  const tabbed = runRunner(root, { args: ['--test-name-pattern=' + String.fromCharCode(9) + 'x'] });
  assert.notEqual(tabbed.status, 0, 'a TAB in the value must be refused: ' + tabbed.out.slice(-600));
  assert.match(tabbed.out, /CONTROL CHARACTER/, 'and named the same way: ' + tabbed.out.slice(-600));
});

test('RUNNER-ENV-CHANNELS [HIGH, coverage]: the NODE_OPTIONS drop is VERIFIED (V36-F2a), and shell'
  + ' FUNCTIONS cannot shadow the tools this runner invokes (SW48-F3)', (t) => {
  // TWO DISCLOSURE DEFECTS, BOTH WITH EXECUTABLE REMEDIES.
  // (a) The round-36 runner printed "ignoring NODE_OPTIONS" WHENEVER the variable was set, even
  // when the unset could not take (a readonly variable survives \`unset\`) - so the message was
  // FALSE in exactly the case that mattered, and the child inherited the caller's channel while
  // the runner said it had dropped it. The drop is now CHECKED and the run REFUSED if it did not
  // take.
  const root = buildMini(t);
  // The readonly must be established the way a CALLER establishes it - before the runner body,
  // through BASH_ENV, which bash sources on startup. (A prelude that exports the variable cannot
  // test this: bash drops the export when a variable becomes readonly, so the READONLY condition
  // has to be created in the shell that then runs the runner.)
  const roEnv = join(root, 'readonly-node-options.sh');
  writeText(roEnv, 'NODE_OPTIONS=' + JSON.stringify('--import='
    + pathToFileURL(writeSentinelModule(root, 'ro-sentinel.mjs')).href) + NL
    + 'export NODE_OPTIONS' + NL + 'readonly NODE_OPTIONS' + NL);
  const readonly = runRunner(root, { extraEnv: { BASH_ENV: roEnv } });
  assert.notEqual(readonly.status, 0, 'a NODE_OPTIONS that cannot be dropped must REFUSE the run: '
    + readonly.out.slice(-800));
  assert.match(readonly.out, /NODE_OPTIONS is set to .* and CANNOT BE DROPPED/, 'and the refusal must'
    + ' say exactly that: ' + readonly.out.slice(-800));
  assert.ok(!readonly.out.includes('ignoring NODE_OPTIONS'), 'the round-36 false announcement must'
    + ' NOT appear when the variable was not dropped: ' + readonly.out.slice(-800));
  assert.ok(!readonly.out.includes('nodeExit='), 'and node must not be invoked at all: '
    + readonly.out.slice(-800));

  // (b) THE MUTANT: delete ONLY the verification, keep the announcement. The same readonly
  // environment now RUNS, node inherits the caller's module (the sentinel file EXISTS - the
  // positive measurement, not an argument), and the runner still prints "ignoring NODE_OPTIONS".
  // That string appearing next to an inherited variable is the falsity this fix removes.
  const openRoot = buildMini(t, { runner: withoutHonestEnvDrop(RUNNER_SRC) });
  const openSentinel = writeSentinelModule(openRoot, 'ro-sentinel2.mjs');
  const openSentinelPath = join(openRoot, 'ro-sentinel2.out');
  const roEnv2 = join(openRoot, 'readonly-node-options2.sh');
  writeText(roEnv2, 'NODE_OPTIONS=' + JSON.stringify('--import=' + pathToFileURL(openSentinel).href) + NL
    + 'export NODE_OPTIONS' + NL + 'readonly NODE_OPTIONS' + NL);
  const open = runRunner(openRoot, {
    extraEnv: { BASH_ENV: roEnv2, R36_SENTINEL_PATH: openSentinelPath },
  });
  assert.ok(open.out.includes('ignoring NODE_OPTIONS'), 'mutation control: the un-verified drop'
    + ' still ANNOUNCES the drop: ' + open.out.slice(-800));
  assert.ok(existsSync(openSentinelPath), 'MEASURED: and the child DID inherit NODE_OPTIONS - node'
    + ' loaded the caller module, so the announcement is false: ' + open.out.slice(-800));

  // (c) THE TWO SHELL-SHADOWING ROUTES (SW48-F3). A caller can shadow node with a shell function
  // WITHOUT touching PATH: BASH_ENV is sourced before the runner body, and an EXPORTED function is
  // inherited through the environment by every bash child. Sweep 48 measured both producing
  // OK / exit 0 with ZERO test rows on the round-36 bytes. The runner's single
  // `unset -f node` line closes both - and deleting that ONE line brings them back, which is the
  // control. MEASURED while building this leg: bash does not import an exported function when
  // BASH_ENV is set, so the routes are measured one at a time.
  for (const exported of [false, true]) {
    const shadow = writeBashEnvNodeFunction(root, { exported });
    const rowEnv = exported
      ? { STUB_TESTS: String(EXPECTED_TESTS), STUB_EVIDENCE: String(EXPECTED_EVIDENCE),
        'BASH_FUNC_node%%': shadow }
      : { BASH_ENV: shadow, STUB_TESTS: String(EXPECTED_TESTS),
        STUB_EVIDENCE: String(EXPECTED_EVIDENCE) };
    const label = exported ? 'an EXPORTED function (BASH_FUNC_node%%)' : 'a BASH_ENV-defined function';

    // (c1) THE SHIPPED RUNNER MEETS THE SHADOW AND WINS: the scrub removes the function, so the
    // call resolves to the REAL binary through PATH and the runner reads the mini suite's own
    // counters - including the mini tree's evidence lines, which a forged summary cannot
    // produce (its maker prints fn-N).
    const shipped = runRunner(root, { extraEnv: { ...rowEnv } });
    assert.equal(shipped.status, 0, 'the shipped runner must be unaffected by ' + label + ': ' + shipped.out.slice(-800));
    assert.match(shipped.out, new RegExp('nodeExit=0 tests=' + EXPECTED_TESTS + ' pass='
      + EXPECTED_TESTS + ' fail=0 skipped=0'), 'and it must read the REAL TAP: '
      + shipped.out.slice(-800));
    assert.ok(shipped.out.includes('R31-NO-SKIP [mini-1]'), 'and the evidence lines must be the'
      + ' real mini suite (the real node ran): ' + shipped.out.slice(-800));
    assert.ok(!shipped.out.includes('R31-NO-SKIP [fn-1]'), 'and no forged line may appear: '
      + shipped.out.slice(-800));

    // (c2) THE MUTANT: delete ONLY the scrub line. The shadow is in force, the runner reads the
    // function's forged summary instead of the suite, and it reports OK / exit 0 for a run
    // that executed none of the suite - the fail-open sweep 48 measured.
    const openShadow = buildMini(t, { runner: withoutFunctionScrub(RUNNER_SRC) });
    const forged = runRunner(openShadow, { extraEnv: { ...rowEnv } });
    assert.equal(forged.status, 0, 'mutation control (' + label + '): WITHOUT the scrub the shadow'
      + ' forges OK / exit 0. Observed: ' + forged.out.slice(-800));
    assert.match(forged.out, /run-suite\.sh OK: /, 'and the runner reports OK for a run that'
      + ' executed none of the suite: ' + forged.out.slice(-800));
    assert.ok(forged.out.includes('R31-NO-SKIP [fn-1]'), 'because the forged summary is what it read'
      + ' (' + label + '): ' + forged.out.slice(-800));
    assert.ok(!forged.out.includes('R31-NO-SKIP [mini-1]'), 'while the REAL suite never ran: '
      + forged.out.slice(-800));
    assert.equal((forged.out.match(/^(ok|not ok) /gm) || []).length, 0, 'and the accepted run emitted ZERO'
      + ' test rows (' + label + '): ' + forged.out.slice(-800));
  }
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
  // (1) THE TRIPLE (README:210 and :213): the FULL shape WITH its arithmetic, in BOTH directions.
  const sums = [...readme.matchAll(/([0-9]+) tests \/ ([0-9]+) pass \/ ([0-9]+) fail/g)];
  assert.ok(sums.length >= 2, 'the README must state the suite totals it tells the reader to expect in'
    + ' the FULL "N tests / M pass / K fail" shape - the round-36 row accepted an OPTIONAL fail'
    + ' component, so "690 tests / 670 pass" with no arithmetic anywhere was MEASURED green; found '
    + sums.length);
  for (const m of sums) {
    assert.equal(Number(m[1]), EXPECTED_TESTS, 'README: "' + m[0] + '" is STALE - the runner pins '
      + EXPECTED_TESTS);
    assert.equal(Number(m[2]) + Number(m[3]), Number(m[1]), 'README: "' + m[0] + '" does not add up'
      + ' (pass + fail must equal tests)');
  }
  // (2) THE PROSE (README:204 / :205) - SW48-F2. Those two sentences carry 690 and 670 in a spelling
  // NEITHER round-36 RegExp matched, so both could be made arbitrary ("the 999-row suite", "7 of the
  // 9 passing") with the row still green. They are now parsed BY SENTENCE, and EVERY number in them
  // is checked against the runner's literals.
  assert.deepEqual(readmeProseErrors(readme), [], 'the README prose numbers must agree with the'
    + ' runner: ' + JSON.stringify(readmeProseErrors(readme)));

  // (3) PROOF THE ROW CAN FAIL, FOR EVERY SHAPE IT NOW COVERS. Each mutant below is an edit to the
  // SAME README string the row just read, so a mutant that reddens \`readmeProseErrors\` reddens this
  // row on the shipped bytes. A shape that cannot be reddened is a hole in the police.
  const noFailLine = (line) => readme.replace(line, line.replace(' / 20 fail', ''));
  const staleLine = (line) => readme.replace(line, line.replace('/ 672 pass /', '/ 661 pass /'));
  const withoutFail = readmeProseErrors(noFailLine('692 tests / 672 pass / 20 fail'));
  assert.ok(withoutFail.length > 0, 'a triple WITHOUT its fail component must be RED (the round-36'
    + ' optional group accepted it): ' + JSON.stringify(withoutFail));
  const staleTriple = readmeProseErrors(staleLine('692 tests / 672 pass / 20 fail'));
  assert.ok(staleTriple.some((e) => e.includes('does not add up')), 'a triple whose arithmetic is'
    + ' broken must be RED even though its total is right: ' + JSON.stringify(staleTriple));
  // NOTE: the README wraps this sentence across two lines ("... with 670 of" / "the 690
  // passing"), so the mutants below edit the BYTES the file really carries.
  assert.ok(readme.includes('672 of'), 'the mutation premise must hold on the shipped README');
  const staleProsePass = readmeProseErrors(readme.replace('672 of', '661 of'));
  assert.ok(staleProsePass.some((e) => e.includes('661')), 'the README:204 "N of the M passing" prose'
    + ' must be policed (SW48-F2 measured it green): ' + JSON.stringify(staleProsePass));
  const staleProseTotal = readmeProseErrors(readme.replace('692-row suite', '999-row suite'));
  assert.ok(staleProseTotal.some((e) => e.includes('999')), 'the README:204 "-row suite" phrase must'
    + ' be policed too: ' + JSON.stringify(staleProseTotal));
  const staleQuoted = readmeProseErrors(readme.replace('692 tests / 692 pass / 0 fail',
    '691 tests / 691 pass / 0 fail'));
  assert.ok(staleQuoted.some((e) => e.includes('691')), 'a future 690 -> 691 bump in the README must'
    + ' redden this row: ' + JSON.stringify(staleQuoted));
});
