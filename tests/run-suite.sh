#!/bin/bash
# daily-news-briefing SUITE RUNNER - fix round 34 (findings F-3, SW45-F2, SW45-F3).
#
# THIS RUNNER ASSERTS THE TAP SUMMARY, NOT THE EXIT CODE. `node --test` exits 0
# and prints NO SUMMARY AT ALL under an ambient `NODE_TEST_CONTEXT=<anything>`
# (node's own runner refuses to run the files, and its message goes to stderr:
# "node:test run() is being called recursively within a test file. skipping
# running files"), so an exit-code-only gate reads a suite that ran NOTHING as
# green. A `--test-name-pattern` that matches no row is the other direction:
# node reports `# tests 1 / # pass 1` and exits 0. Neither can pass this runner.
#
# WHAT IT REQUIRES (every check runs, and ALL violations are reported, not just
# the first):
#   1. exactly ONE `# tests N` line at column 0, with N == EXPECTED_TESTS;
#   2. exactly ONE `# pass N` line, with N == EXPECTED_TESTS;
#   3. exactly ONE `# fail N` line, with N == 0, AND zero `not ok` rows - the
#      summary cross-checked against the rows (SW45-F2's pattern at suite level:
#      a text count is not evidence unless node's own summary agrees with it);
#   4. exactly ONE `# skipped N` line, with N == 0, AND zero skip-shaped rows
#      (`^# SKIP` or `^ok N - ... # SKIP`);
#   5. exactly ONE `# cancelled N` and ONE `# todo N` line, both 0;
#   6. ZERO occurrences of the harness's recursion stand-down diagnostic
#      `not re-run inside a child harness` (F-1 detection (i): a top-level run
#      that carries that diagnostic is a run whose R23-NO-SKIP-OUTSIDE-DECLARATION
#      row stood itself down, which is the caller-owned residual);
#   7. EXACTLY EXPECTED_EVIDENCE `R31-NO-SKIP [<tree>]` evidence lines (F-1
#      detection (ii): the no-skip row's own evidence, so a stood-down row cannot
#      look like a run). ROUND 35 (V2/Sub-2): this used to require AT LEAST ONE,
#      which accepted a run that dropped three of the four witness trees
#      (MEASURED on the round-34 bytes: noSkipEvidenceLines=1 with 3 trees
#      dropped, suite still green). The count is exact in BOTH directions and its
#      derivation is stated at EXPECTED_EVIDENCE below, next to the literal;
#   8. node exited 0 - ENFORCED since round 35 (V1a). It was documented here and
#      printed below but never checked, so a TAP that carried the required summary
#      while node exited non-zero read as OK.
#
# WHY THE PINNED EXPECTED_TESTS IS AUTHORITATIVE RATHER THAN A STALE LITERAL: this runner
# fails whenever the measured total differs from EXPECTED_TESTS in EITHER
# direction, and `# tests N` counts every test node actually REGISTERED and ran.
# So a test added, a test deleted, a whole file dropped from the glob, or a file
# that dies at import (its rows never register) all change N and all redden the
# runner, which prints both numbers. The literal can therefore only go stale
# LOUDLY: there is no state in which the suite silently runs a different number of
# tests while this line still matches. Updating it is a deliberate edit here.
#
# WHERE EXPECTED_EVIDENCE=4 COMES FROM, AND WHY IT CANNOT SHRINK SILENTLY: the
# maker of the evidence lines is ONE place - the `trees` witness list in
# tests/hardening-2026-10-11-f24.test.mjs, which holds exactly four entries and
# emits exactly one `R31-NO-SKIP [<tree>]` diagnostic per entry. ROUND 35 pins the
# list IN-ROW (`assert.equal(trees.length, 4)`), so a witness that is
# added or dropped reddens f24 itself; this literal is the suite-level mirror of
# the same four, and it fails in EITHER direction, so dropping three of the four
# can neither redden f24 loudly NOR pass here quietly. Like EXPECTED_TESTS, it can
# only go stale LOUDLY: updating it is a deliberate edit in two files.
#
# THE BUILT-IN REPORTER'S DESTINATION IS PINNED (round 35, V1b), IMMEDIATELY AFTER
# IT, and it must stay there. The destination is node's own `stdout` TOKEN, not the
# path `/dev/stdout`: MEASURED on Node v24.18.0, a path destination is opened as a
# WriteStream and fsync'd, and on this runner's `| tee` pipe that fails with
# `Error: EINVAL: invalid argument, fsync` - an unhandled 'error' event that makes
# node exit 1 on an otherwise green suite. The token writes to the process stdout
# node already has, so the pin works pipe or redirect. node pairs `--test-reporter` with
# `--test-reporter-destination` BY INDEX, so on the round-34 bytes a forwarded
# `--test-reporter=<module> --test-reporter-destination=/dev/null
# --test-reporter-destination=/dev/stdout` attached the caller's FIRST destination to
# the built-in TAP - the real summary went to /dev/null and a forged "# tests 681
# # pass 681" arrived on stdout - and this runner printed OK on a run that registered
# 31 file-level tests and executed none of the 681. (The caller's OWN second
# destination can still be a path: only OURS is indexed first.) The pinned
# destination occupies index 0, so a caller-supplied destination can only land on a
# caller-supplied reporter, and node itself then refuses any invocation whose
# reporter and destination counts differ. Chosen over whitelisting the forwarded
# arguments because the forwarding is documented and used by the wrong-total and
# no-summary demonstrations, and because one pinned flag closes the displacement
# without narrowing what the runner accepts.
#
# USAGE: `bash tests/run-suite.sh` (from any cwd - it cd's to the repository
# root). Extra arguments are forwarded to `node --test`, which is how the
# wrong-total and no-summary cases are demonstrated by hand.
set -u

if [ -z "${BASH_VERSION:-}" ]; then
  echo "run-suite.sh: run this with bash (it uses bash arrays and PIPESTATUS)" >&2
  exit 1
fi

EXPECTED_TESTS=687
# The suite-level mirror of f24's `trees` witness list (see the docblock above).
EXPECTED_EVIDENCE=4

ROOT=$(cd "$(dirname "$0")/.." && pwd) || exit 1
cd "$ROOT" || exit 1

TAP=$(mktemp "${TMPDIR:-/tmp}/dnb-suite-XXXXXX.tap") || exit 1
trap 'rm -f "$TAP"' EXIT

FILES=(tests/*.test.mjs)
if [ ! -e "${FILES[0]}" ]; then
  echo "run-suite.sh FAIL: no tests/*.test.mjs file is visible from $ROOT" >&2
  exit 1
fi
echo "run-suite.sh: ${#FILES[@]} test files under $ROOT; expected total $EXPECTED_TESTS" >&2

# The built-in reporter KEEPS index 0 of both flag arrays (round 35, V1b): the pinned
# destination below it is what a forwarded --test-reporter cannot displace.
node --test --test-concurrency=1 --test-reporter=tap --test-reporter-destination=stdout \
  "$@" "${FILES[@]}" 2>&1 | tee "$TAP"
NODE_EXIT=${PIPESTATUS[0]}

FAILURES=()
note() { FAILURES+=("$1"); }
summary_count() { awk -v k="$1" '$0 ~ "^# " k " [0-9]+$" { n++ } END { print n+0 }' "$TAP"; }
summary_value() {
  awk -v k="$1" '$0 ~ "^# " k " [0-9]+$" { v=$3; n++ } END {
    if (n == 0) print "<absent>";
    else if (n > 1) print "<" n " lines>";
    else print v;
  }' "$TAP"
}
check_summary() {
  local key="$1" want="$2" n got
  n=$(summary_count "$key")
  if [ "$n" -ne 1 ]; then
    note "the TAP summary carries $n '# $key N' line(s) at column 0; EXACTLY ONE is required ('# $key $want')."
    return
  fi
  got=$(summary_value "$key")
  if [ "$got" != "$want" ]; then
    note "'# $key' is $got; expected $want."
  fi
}

check_summary tests "$EXPECTED_TESTS"
check_summary pass "$EXPECTED_TESTS"
check_summary fail 0
check_summary skipped 0
check_summary cancelled 0
check_summary todo 0

n_not_ok=$(grep -c '^not ok ' "$TAP")
n_skip_rows=$(grep -cE '^# SKIP|^ok [0-9]+ - .*# SKIP' "$TAP")
n_standdown=$(grep -c 'not re-run inside a child harness' "$TAP")
n_evidence=$(grep -cE 'R31-NO-SKIP \[' "$TAP")

if [ "$n_not_ok" -ne 0 ]; then
  note "the summary and the ROWS disagree: $n_not_ok 'not ok' row(s) are present."
fi
if [ "$n_skip_rows" -ne 0 ]; then
  note "the summary and the ROWS disagree: $n_skip_rows skip-shaped row(s) are present."
fi
if [ "$n_standdown" -ne 0 ]; then
  note "$n_standdown occurrence(s) of the harness recursion stand-down diagnostic 'not re-run inside a child harness' are present: a top-level run carrying it had its no-skip row stood down (F-1 detection (i))."
fi
if [ "$n_evidence" -ne "$EXPECTED_EVIDENCE" ]; then
  note "the TAP carries $n_evidence 'R31-NO-SKIP [<tree>]' evidence line(s); EXACTLY $EXPECTED_EVIDENCE is required (one per witness tree of f24's witness list): the R23-NO-SKIP-OUTSIDE-DECLARATION row did not run all of its witness trees (F-1 detection (ii))."
fi
# REQUIREMENT 8, ENFORCED (round 35, V1a): a non-zero node exit is a FAILURE even when the
# summary above is the one we require. Documented and printed but never checked on the
# round-34 bytes, where a run that executed none of the 681 printed OK with nodeExit=1.
if [ "$NODE_EXIT" -ne 0 ]; then
  note "node exited $NODE_EXIT; requirement 8 requires exit status 0, so a run whose TAP carries the required summary line still FAILED."
fi

echo "run-suite.sh: nodeExit=$NODE_EXIT tests=$(summary_value tests) pass=$(summary_value pass) fail=$(summary_value fail) skipped=$(summary_value skipped) cancelled=$(summary_value cancelled) todo=$(summary_value todo) notOkRows=$n_not_ok skipRows=$n_skip_rows standDownDiagnostics=$n_standdown noSkipEvidenceLines=$n_evidence expectedTests=$EXPECTED_TESTS expectedEvidence=$EXPECTED_EVIDENCE"

if [ "${#FAILURES[@]}" -ne 0 ]; then
  echo >&2
  echo "run-suite.sh FAIL: ${#FAILURES[@]} check(s) on the suite summary failed:" >&2
  for f in "${FAILURES[@]}"; do
    echo "  - $f" >&2
  done
  echo "THE SUITE IS NOT EVIDENCE: exit code $NODE_EXIT alone is not a verdict." >&2
  exit 1
fi
echo "run-suite.sh OK: the suite printed the summary this runner requires (# tests $EXPECTED_TESTS, # pass $EXPECTED_TESTS, # fail 0, # skipped 0) and exit 0."
exit 0
