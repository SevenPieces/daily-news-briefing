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
#      row stood itself down, which is the caller-owned residual). ROUND 37
#      (SW48-F1b): this is the ONE check that reads node's STDERR, which is where
#      node prints its own recursion diagnostic; every counter and evidence check
#      reads node's STDOUT ONLY. R1'S CAVEAT
#      (round 36): this detection is CALLER-SIDE - it is meaningful only while the
#      caller's argv reaches THIS script, because a caller who forwards a reporter
#      module can make the same stood-down run read OK. That is why the argv
#      allowlist below refuses the flag rather than trusting the caller;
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
# node already has, so the pin works pipe or redirect.
#
# WHAT THE PIN CLOSES, AND WHAT IT DOES NOT (corrected in round 36, SW47-F1 - the
# previous version of this paragraph claimed the class was closed, and sweep 47
# MEASURED that it was not). node pairs `--test-reporter` with
# `--test-reporter-destination` BY INDEX, so on the round-34 bytes a forwarded
# `--test-reporter=<module> --test-reporter-destination=/dev/null
# --test-reporter-destination=/dev/stdout` attached the caller's FIRST destination to
# the built-in TAP - the real summary went to /dev/null and a forged "# tests 681
# # pass 681" arrived on stdout - and this runner printed OK on a run that registered
# 31 file-level tests and executed none of the 681. The pin fixes exactly THAT: WHICH
# DESTINATION INDEX the built-in tap reporter gets, so a caller-supplied destination
# can only land on a caller-supplied reporter. It does NOT close the sibling of
# destination indexing: a caller-supplied reporter MODULE is imported into node's OWN
# process, so it can write the entire required TAP itself and call process.exit(0)
# BEFORE any test runs. MEASURED on the round-35 bytes: a six-line module made this
# runner print OK / exit 0 for an invocation with ZERO `ok`/`not ok` rows and ZERO
# `# Subtest:` headers. The exit check cannot catch it (the exit is 0 by design),
# and it forges just as well with a regular-FILE destination, so no destination-side
# rule closes it.
#
# SO THE ARGUMENTS ARE AN ALLOWLIST (round 36, SW47-F1), BELOW, BEFORE THE NODE CALL.
# ONLY `--test-name-pattern=<value>` (and its separate-value spelling) is forwarded:
# it is the one argument the documented demonstrations use, and it cannot load code.
# EVERYTHING ELSE IS REFUSED BY NAME, fail closed, with node never invoked -
# including `--test-reporter`, `--test-reporter-destination`, `--import`,
# `--require`, `-r`, `--loader`, `--experimental-loader` and any unknown flag.
# `NODE_OPTIONS` is unset for the child for the same reason: it is a second,
# environment-shaped channel into the same process. The pin above is KEPT as a second
# barrier: with the allowlist deleted, it is still what keeps a
# one-reporter/one-destination forgery off stdout - MEASURED in round 36, the real TAP
# reaches the runner and its counters refuse the run.
#
# WHAT THIS RUNNER IS, EXACTLY (round 38, SW49-F1/F2 - the round-37 claim was FALSE as
# written and is NARROWED here). It is an evidence instrument against an HONEST BUT
# FALLIBLE suite, and against the suite's own VERDICT TEXT: every fail-open attempt
# through this script's ARGUMENTS or its two environment channels was REFUSED in round
# 38, and a suite that merely reports its own result wrongly cannot pass it.
#
# IT IS NOT A BOUNDARY AGAINST THE SUITE'S OWN CODE. Round 37 said "against an UNTRUSTED
# TEST SUITE" while C4 said every tests/*.test.mjs is CALLER-SUPPLIED; those two cannot
# both hold, and the SUITE's reading is the one that fails. MEASURED (sweep 49, 3/3,
# DETERMINISTIC): a test file reads THIS runner's TAP path - fs.readlinkSync('/proc/'
# + process.ppid + '/fd/1'), or readdirSync($TMPDIR) for 'dnb-suite-*.tap' - writes a
# forged summary to <tap>.takeover and rename()s it over the TAP. node keeps writing
# the OLD inode, so there is NO race to lose, and the round-37 runner printed
# "run-suite.sh OK" / exit 0 for a run with ZERO test rows and ZERO "# Subtest:"
# headers (control: the same tree without the takeover is exit 1). A test file runs
# with THIS RUNNER'S PRIVILEGES - it is not an outsider - so no in-process check can
# close that class. Round 38 adds the TAP-IDENTITY HOLD below as an EXTRA BARRIER (it
# DETECTS the inode swap and refuses to parse); a suite with these privileges can still
# rewrite the TAP in place (the hold does NOT detect that) or shadow `builtin`. MEASURED
# (sweep 50, 7 constructions): every in-place rewrite was REFUSED by the summary-shape check
# below, which requires EXACTLY ONE column-0 `# <key> N` line per key and sees node's OWN
# summary written by the parent after the child's write survive in the same inode - so
# defeating the RUN takes a writer that ALSO races the runner's parse, not in-place rewriting
# alone. The claim this runner can support rests on the NARROWING above, NOT on that barrier.
#
# THE CALLER-OWNED BOUNDARY AFTER ROUND 38 (caller-owned = NOT closed, by construction):
#   C1 a PATH-replaced `node` (and a direct `node --test`, which bypasses this script);
#   C2 a PATH-replaced runner-side tool - the commands THIS revision invokes are `node`,
#      `dirname`, `mktemp`, `awk`, `grep`, `cat` and `rm`; the scrub list is a
#      SUPERSET (it also names `tee`, `sed` and `cut`, which this revision does not
#      invoke, so a future edit that reintroduces them is already covered) - any of them
#      can rewrite the TAP this runner parses;
#   C3 shell-level shadowing through `BASH_ENV` or a SOURCED environment. THIS SCRIPT
#      CLOSES ONLY ONE NARROW CASE: a function that shadows a scrub-list name is removed
#      with `builtin unset -f` and then CHECKED (see the scrub below), which is what
#      MEASURED (round 38) defeats the pair sweep 49 / round-37's verifier used - a
#      `node()` TOGETHER WITH `unset() { :; }`. It does NOT close `BASH_ENV`: a
#      BASH_ENV that shadows `builtin` (MEASURED: `builtin() { :; }` leaves `node()`
#      in place and makes the post-scrub check read nothing) disarms the scrub AND its
#      check, and a BASH_ENV that CALLS `node()` pre-empts this body entirely. Caller-owned;
#      NOT closed;
#   C4 a doctored working tree: every `tests/*.test.mjs` file is caller-supplied and RUNS
#      WITH THIS RUNNER'S PRIVILEGES, so it can read fd 1, replace the TAP file, or edit
#      this script between runs. SW49-F1's takeover is this row. NOT closed (the identity
#      hold is a barrier, not a fix);
#   C5 a `TMPDIR`-chosen TAP path plus a concurrent writer: the TAP is `mktemp`-created
#      (O_EXCL), so its CONTENT cannot be pre-created - but its NAME is guessable, and a
#      `rename()` over the path replaces the directory entry while node holds the old
#      inode. MEASURED by sweep 49 (deterministic, 3/3): the round-37 note "REASONED, NOT
#      MEASURED" was wrong about both the mechanism (a rename, not a race) and the actor
#      (the suite itself, not an outsider in that directory). The TAP-IDENTITY HOLD below
#      refuses the parse when the path no longer resolves to the inode this script created.
#      It is an EXTRA BARRIER, not a closure: content rewritten in place (same inode - the
#      hold does NOT detect it, though the summary-shape check refused all 7 in-place
#      constructions sweep 50 built) and a post-check swap are outside it.
# CLOSED IN-REPO BY ROUND 37/38, so they are NOT part of the boundary: the
# NODE_OPTIONS channel (the drop is verified, not announced - see below), the ambient
# NODE_TEST_CONTEXT stand-down (`unset` below turns it green instead of refuse-red),
# every argument except `--test-name-pattern` (allowlist), and the pattern VALUE as a
# write channel into the parsed TAP (SW48-F1: the value is control-character-refused
# AND only node's STDOUT is parsed).
#
# HOW TO READ THIS RUNNER'S OUTPUT: use the EXIT STATUS and the `run-suite.sh OK` /
# `run-suite.sh FAIL` verdict line. Do NOT grep combined stdout+stderr for a summary
# line: node's stderr and this script's own diagnostics are REPLAYED on stderr and are
# NEVER column-0 TAP (round 38, F4 - every replayed stderr line is prefixed with
# `[stderr] `, and the refused pattern value is printed with printf %q, so it cannot
# carry a raw newline at all). Before round 38 a consumer doing
# `... 2>&1 | grep '^# tests 692$'` got one hit from this script's OWN replay of the
# caller's value while the runner was correctly refusing the run.
#
# USAGE: `bash tests/run-suite.sh` (from any cwd - it cd's to the repository root).
# `--test-name-pattern=<value>` is the only argument it accepts, and that is how the
# filtered ("ran nothing") case is demonstrated by hand.
set -u

if [ -z "${BASH_VERSION:-}" ]; then
  echo "run-suite.sh: run this with bash (it uses bash arrays and PIPESTATUS)" >&2
  exit 1
fi

# ---------------------------------------------------------------------------
# SHELL-FUNCTION SCRUB (round 37, V36-F2b / SW48-F3 + its "ADDITION 1"; REBUILT in
# round 38, F1 + SW49-F5). A caller can shadow a binary with a shell FUNCTION without
# touching PATH at all: an EXPORTED function (BASH_FUNC_node%%) is inherited by every
# bash child, and BASH_ENV is sourced before this body runs, so a `node()` from either
# one wins over the real binary. MEASURED by sweep 48 on the round-36 bytes: each route
# made this runner print OK / exit 0 for an invocation that executed ZERO test rows.
#
# ROUND 38'S TWO DEFECTS, BOTH MEASURED:
#   * round 37 scrubbed with a bare `unset -f`, and a shell FUNCTION outranks the
#     `unset` BUILTIN - so a BASH_ENV that also defined `unset() { :; }` made the whole
#     line a no-op and the shipped runner printed OK / exit 0 with 0 rows and 4 forged
#     evidence lines (round-37 verifier F1). `builtin unset -f` bypasses a shadowed
#     `unset`: MEASURED on bash 5.3.9, `builtin unset -f node` leaves
#     `builtin type -t node` = file where a bare `unset -f node` leaves it = function;
#   * the round-37 list was described as "every external command this script invokes"
#     and omitted `dirname` and `rm`, both of which it DOES invoke. An EXPORTED
#     `dirname()` survives that scrub and re-points ROOT, so the runner measured the
#     attacker's tree and printed OK for the attacker's 692 rows (sweep 49, SW49-F5).
#
# THE LIST is every external command THIS revision invokes - node, dirname, mktemp,
# awk, grep, cat, rm - PLUS tee, sed and cut, which this revision does NOT invoke but
# the round-37 list carried: a deliberate SUPERSET, so a future edit that reintroduces
# one of them is already covered.
#
# THE POST-SCRUB CHECK is the second half: the scrub itself is a builtin call that a
# function can disarm, and a scrub that silently did nothing is exactly the round-37
# defect. Every name is re-typed after the scrub, and a survivor REFUSES the run before
# node is invoked.
#
# THIS STILL CLOSES ONLY ONE NARROW CASE OF C3. It cannot close BASH_ENV itself (the
# file is sourced before this line runs), and it cannot close a BASH_ENV that shadows
# `builtin` or `type`: MEASURED on bash 5.3.9, with `builtin() { :; }` in BASH_ENV the
# scrub is a no-op AND the check reads nothing, so a `node()` shadow survives and both
# barriers are gone. That is caller-owned and NOT closed. A replaced BINARY on PATH
# (C1/C2) is caller-owned by construction.
# ---------------------------------------------------------------------------
# R38-FUNCTION-SCRUB-BEGIN
SCRUBBED_FUNCS=(node dirname tee awk mktemp grep sed cut cat rm)
SURVIVING_FUNCS=()
for fn in "${SCRUBBED_FUNCS[@]}"; do
  builtin unset -f "$fn" 2>/dev/null || true
done
for fn in "${SCRUBBED_FUNCS[@]}"; do
  if [ "$(builtin type -t "$fn" 2>/dev/null)" = function ]; then
    SURVIVING_FUNCS+=("$fn")
  fi
done
if [ "${#SURVIVING_FUNCS[@]}" -ne 0 ]; then
  echo "run-suite.sh REFUSED: a shell FUNCTION shadowing a tool this runner invokes SURVIVED the" >&2
  echo "  scrub (round 38, F1): ${SURVIVING_FUNCS[*]}. The function would answer the call instead of" >&2
  echo "  the real binary, so this run would measure the caller's function and not the suite. node is" >&2
  echo "  NOT invoked. Run the suite from a shell whose BASH_ENV does not define these functions." >&2
  exit 1
fi
# R38-FUNCTION-SCRUB-END

EXPECTED_TESTS=692
# The suite-level mirror of f24's `trees` witness list (see the docblock above).
EXPECTED_EVIDENCE=4

ROOT=$(cd "$(dirname "$0")/.." && pwd) || exit 1
cd "$ROOT" || exit 1

TAP=$(mktemp "${TMPDIR:-/tmp}/dnb-suite-XXXXXX.tap") || exit 1
trap 'rm -f "$TAP"' EXIT

# ---------------------------------------------------------------------------
# ARGV ALLOWLIST (round 36, SW47-F1): FORWARD ONLY WHAT THIS RUNNER NEEDS, AND
# REFUSE EVERYTHING ELSE BY NAME - fail closed, BEFORE node is invoked.
#
# WHY AN ALLOWLIST AND NOT A DENYLIST: every forwarded token is a channel into
# node's own process, and the set of channels is open-ended (`--import`, `-r`, a
# reporter MODULE, a loader, a flag nobody has enumerated yet). A denylist is a bet
# that its list is complete; an allowlist is the bet that fails closed. MEASURED by
# sweep 47 on the round-35 bytes: a six-line reporter module, imported by node,
# wrote the whole required TAP and called process.exit(0) before a single test ran,
# and this runner printed OK for a run with zero test rows and zero subtest headers.
#
# `--test-name-pattern` is allowed in both spellings node accepts - `=value` and a
# separate value token - and the separate form is NORMALIZED to the `=` form, so a
# value can never be re-read as a flag. The value is a pattern string: it cannot load
# code. `--test-concurrency` is deliberately NOT forwarded: this runner already pins
# concurrency at 1, no documented invocation needs another value, and every extra
# allowance is another channel for no evidence.
# ---------------------------------------------------------------------------
# The two marker lines below delimit the ONE block the round-36 mutation control
# deletes (tests/run-suite.test.mjs: withoutArgvAllowlist) - a single-property edit
# that restores round-35 forwarding, so the guard is shown to be load-bearing. ROUND
# 37 folds three more guards into the same property ("the caller's argv and
# environment are not forwarded"), so the same single edit deletes them together: the
# pattern VALUE's control-character refusal (SW48-F1a), the NODE_OPTIONS drop's
# honest verification (V36-F2a) and the ambient NODE_TEST_CONTEXT unset (V36-F1).
# R36-ARGV-ALLOWLIST-BEGIN
BAD_ARGS=()
FORWARDED=()
while [ "$#" -gt 0 ]; do
  arg="$1"; shift
  case "$arg" in
    --test-name-pattern=*)
      FORWARDED+=("$arg") ;;
    --test-name-pattern)
      if [ "$#" -eq 0 ]; then
        BAD_ARGS+=("--test-name-pattern (no value follows it)")
        break
      fi
      FORWARDED+=("--test-name-pattern=$1"); shift ;;
    *)
      BAD_ARGS+=("$arg") ;;
  esac
done
if [ "${#BAD_ARGS[@]}" -ne 0 ]; then
  echo "run-suite.sh REFUSED: this runner forwards ONLY --test-name-pattern=<value> (round 36," >&2
  echo "  SW47-F1). Every other forwarded argument is a channel into node's own process - a" >&2
  echo "  caller-supplied reporter MODULE writes the whole TAP and exits 0 before a test runs -" >&2
  echo "  so it is refused BY NAME, fail closed, and node is NOT invoked:" >&2
  for bad in "${BAD_ARGS[@]}"; do
    echo "  - $bad" >&2
  done
  exit 1
fi
# ---------------------------------------------------------------------------
# THE PATTERN VALUE'S CONTROL-CHARACTER RULE (round 37, SW48-F1a). The allowlist
# closes the code-loading channel and does NOT close this one: MEASURED by sweep 48,
# a value containing a NEWLINE made node echo the value VERBATIM in its
# ERR_INVALID_ARG_VALUE message on STDERR, and the round-36 runner merged stderr into
# the parsed TAP (`2>&1 | tee`), so the value's newlines arrived as column-0 TAP
# lines and EVERY summary/counter/evidence check passed - only requirement 8 (node's
# exit status, a property this runner does not own) refused the run.
#
# RULE IMPLEMENTED: `[[ "$value" =~ [[:cntrl:]] ]]` - what BASH's LOCALE-DECODED
# character classes match, NOT a byte rule. MEASURED on bash 5.3.9 (round 38):
#   * REFUSED in every locale tested: the C0 controls 0x01-0x1F (including TAB 0x09,
#     LF 0x0A and CR 0x0D) and DEL 0x7F;
#   * REFUSED only when the locale DECODES the encoding as a control: U+0085, U+2028
#     and U+2029 as UTF-8 MATCH under LC_ALL=C.UTF-8 and NOMATCH under LC_ALL=C;
#   * NEVER refused, in any locale: RAW C1 bytes 0x80-0x9F (0x85 and 0x9B measured);
#   * NUL cannot appear in this value at all - bash drops it and execve forbids it - so
#     naming the class does not mean the byte is reachable.
# The round-37 text called this "any C1 control (0x80-0x9F in Latin-1)", which the
# measurements above falsify in BOTH directions (SW49-F4 / F5). The overreach is INERT
# against this parser and is stated rather than papered over: only LF (0x0A) can start a
# record, it is refused in every locale, the surviving bytes are not record separators
# for awk or grep, and the parse below reads node's STDOUT ONLY - so no accepted byte can
# write a column-0 line into the parsed TAP (sweep 49 tried 22 encoding shapes; all were
# refused or inert).
# No legitimate TEST-NAME pattern needs a control character: node patterns match the
# strings in `test('...')` calls. The value is refused BY NAME BEFORE node is invoked,
# exactly like a bad argument. CR is included deliberately, even though a bare CR cannot
# start a line this parser matches, because it is the other way an argv word can carry a
# line break into a diagnostic.
#
# The pattern is handled in ONE place only, so the rule cannot be bypassed by the
# separate-value spelling: more than one pattern is refused (they would union on node
# and the runner would be measuring a filter it did not choose), and the surviving
# value is then checked.
# ---------------------------------------------------------------------------
# THE TWO SENTINEL LINES AROUND THIS BLOCK delimit the ONE region the round-37 mutation
# control deletes (tests/run-suite.test.mjs: withoutControlCharRule), so the rule is shown
# to be load-bearing on its own, with the allowlist and every round-36 property intact.
# >>> R37 PATTERN-VALUE CONTROL-CHARACTER RULE - BEGIN
if [ "${#FORWARDED[@]}" -gt 1 ]; then
  echo "run-suite.sh REFUSED: ${#FORWARDED[@]} --test-name-pattern values were forwarded; this" >&2
  echo "  runner accepts exactly ONE test-name pattern (round 37, SW48-F1). node would UNION several" >&2
  echo "  patterns into a filter this runner did not choose, and the run could not be evidence:" >&2
  for bad in "${FORWARDED[@]}"; do
    echo "  - $bad" >&2
  done
  exit 1
fi
if [ "${#FORWARDED[@]}" -eq 1 ]; then
  PATTERN_VALUE="${FORWARDED[0]}"
  if [[ "$PATTERN_VALUE" =~ [[:cntrl:]] ]]; then
    echo "run-suite.sh REFUSED: the --test-name-pattern value contains a CONTROL CHARACTER (round" >&2
    echo "  37, SW48-F1; corrected in round 38, SW49-F4): a C0 control (0x01-0x1F, including LF, CR" >&2
    echo "  and TAB), DEL (0x7F), or a C1 code point THIS LOCALE decodes as a control (U+0085, U+2028" >&2
    echo "  and U+2029 as UTF-8 match under a UTF-8 locale and PASS under LC_ALL=C; raw bytes" >&2
    echo "  0x80-0x9F always pass). That is exactly what the predicate matches. It is inert against" >&2
    echo "  this parser: only LF starts a record and it is refused in every locale. No legitimate" >&2
    echo "  TEST-NAME pattern needs one - the value matches the strings in test('...') calls - and node" >&2
    echo "  ECHOES such a value verbatim in its own error message on stderr, where a newline becomes a" >&2
    echo "  column-0 TAP line. Refused BEFORE node is invoked. The value below is printed with printf" >&2
    echo "  %q, so THIS message cannot carry a raw control byte either:" >&2
    printf '  - %q\n' "$PATTERN_VALUE" >&2
    exit 1
  fi
fi
# <<< R37 PATTERN-VALUE CONTROL-CHARACTER RULE - END
# NODE_OPTIONS is the same channel wearing the environment: sweep 47 measured it
# reaching node. V36-F2(a) (round 37): THE DROP IS VERIFIED, NOT ANNOUNCED. The
# round-36 runner printed "ignoring NODE_OPTIONS" whenever the variable was set, even
# when it could not be dropped - a caller who made it READONLY (BASH_ENV can) left the
# child inheriting it while the runner said otherwise, so the message was FALSE in
# exactly the case that mattered. The unset is now checked: if the variable is still
# set afterwards the runner REFUSES the run and says so, and the phrase "ignoring
# NODE_OPTIONS" is used ONLY after the drop is confirmed to have taken.
if [ -n "${NODE_OPTIONS:-}" ]; then
  NODE_OPTIONS_SEEN="$NODE_OPTIONS"
  unset NODE_OPTIONS 2>/dev/null || true
  if [ -n "${NODE_OPTIONS:-}" ]; then
    echo "run-suite.sh REFUSED: NODE_OPTIONS is set to (${NODE_OPTIONS_SEEN}) and CANNOT BE DROPPED" >&2
    echo "  (round 37, V36-F2a). A readonly variable survives `unset`, so node's child would inherit a" >&2
    echo "  second environment-shaped channel into its own process and this run would measure the" >&2
    echo "  caller, not the suite. The drop is verified, not announced: no run proceeds until" >&2
    echo "  NODE_OPTIONS is really gone, and node is NOT invoked. Unset it with a writable assignment" >&2
    echo "  (make it non-readonly) and run again." >&2
    exit 1
  fi
  echo "run-suite.sh: ignoring NODE_OPTIONS (${NODE_OPTIONS_SEEN}) - this runner accepts exactly one" >&2
  echo "  forwarded argument, --test-name-pattern=<value>, and the environment is not exempt. The" >&2
  echo "  variable was dropped for the child (VERIFIED after the unset, not assumed)." >&2
fi
unset NODE_OPTIONS
# V36-F1 (round 37): THE AMBIENT STAND-DOWN IS NOW CLOSED IN-REPO, NOT MERELY REFUSED.
# An ambient NODE_TEST_CONTEXT whose value node's own runner did not set makes node
# REFUSE to run the files: it prints "node:test run() is being called recursively
# within a test file. skipping running files" on stderr and exits 0 with NO summary,
# so an exit-code-only gate reads a suite that ran nothing as green. The round-34
# disclosure called this "unclosable in-repo"; the round-36 verifier MEASURED that
# FALSE - ONE `unset` turns NODE_TEST_CONTEXT=1 into a green 690/690/0/0 run. The
# variant helper tests/helpers.mjs keeps its own loud refusal for a file loaded
# DIRECTLY under such an environment (there node never loads the file at all, so no
# in-repository module is reachable); through THIS runner the variable is gone before
# node starts, so there is nothing left to refuse.
unset NODE_TEST_CONTEXT
# R36-ARGV-ALLOWLIST-END

FILES=(tests/*.test.mjs)
if [ ! -e "${FILES[0]}" ]; then
  echo "run-suite.sh FAIL: no tests/*.test.mjs file is visible from $ROOT" >&2
  exit 1
fi
echo "run-suite.sh: ${#FILES[@]} test files under $ROOT; expected total $EXPECTED_TESTS" >&2

# TWO SEPARATE STREAMS (round 37, SW48-F1b). The TAP SUMMARY IS A STDOUT ARTIFACT, so
# ONLY node's stdout is parsed as TAP. The round-36 command merged the streams
# (`2>&1 | tee "$TAP"`), which is what let a stderr message carrying a newline - the
# pattern VALUE echoed back by node's own ERR_INVALID_ARG_VALUE - become a column-0
# TAP line that satisfied every summary and evidence check. stderr now goes to its own
# file, is NOT parsed for the summary, and IS still read by the one check that is
# ABOUT stderr: the recursion stand-down diagnostic, which node prints there.
#
# The TAP path is checked for a REGULAR FILE before node starts: if `mktemp` or the
# caller placed a DIRECTORY at that path (C5's neighbourhood) redirection cannot write
# it, and the run would otherwise die at the first parse with a confusing failure.
if [ -d "$TAP" ]; then
  echo "run-suite.sh FAIL: the TAP path $TAP is a DIRECTORY, so node's stdout cannot be captured;" >&2
  echo "  refusing rather than parsing something this runner did not capture." >&2
  exit 1
fi
# ---------------------------------------------------------------------------
# THE TAP-IDENTITY HOLD (round 38, SW49-F1b) - AN EXTRA BARRIER, NOT A CLOSURE.
# Why it exists: a test file can rename a FORGED TAP over this path (see the docblock);
# a rename replaces the directory ENTRY while node keeps writing the inode it opened, so
# the path-based parse below would read the forgery. This runner therefore opens the TAP
# it just created and KEEPS that descriptor: the descriptor pins the INODE node writes
# into, and after node returns the path must still resolve to the same device+inode
# (`-ef`), or the runner REFUSES to parse and reads NOTHING.
# MEASURED (bash 5.3.9, round 38): with the takeover in place the path no longer matches
# the held descriptor and the run is refused; with the same tree and no takeover the two
# match and the run is green. The check reads through the held descriptor too, so the
# parse cannot follow a swap that lands after the check.
# WHAT IT DOES NOT CLOSE: a suite that runs with THIS RUNNER'S PRIVILEGES can rewrite the
# TAP content IN PLACE (same inode - undetected here), or shadow `builtin`/`type` and disarm
# both the check and the scrub. MEASURED against the in-place leg (sweep 50, 7 constructions):
# every one was REFUSED by the summary-shape check below - exactly one column-0 `# <key> N`
# line per key, and node's OWN summary is written by the PARENT after the child's write and
# survives in the same inode - so what stays outside is a writer that ALSO races the parse,
# not the in-place rewrite by itself. The claim this runner can support rests on the narrowing
# in the docblock, NOT on this barrier. On a host with neither /proc/self/fd nor /dev/fd
# the hold cannot be taken, and the runner says so in its own output rather than pretending.
# ---------------------------------------------------------------------------
FD_DIR=/proc/self/fd
[ -d "$FD_DIR" ] || FD_DIR=/dev/fd
TAP_ID_HOLD=0
if [ -d "$FD_DIR" ]; then
  # The braces matter: `exec` with redirections and NO command applies them to THIS shell
  # PERMANENTLY, so a bare `exec {TAP_FD}<>... 2>/dev/null` would send this script's own
  # stderr to /dev/null for the rest of the run (MEASURED on bash 5.3.9 - the FAIL notes and
  # the whole stderr replay vanished, and rows that assert on them went red). The compound
  # scopes the suppression to the open.
  if { exec {TAP_FD}<>"$TAP"; } 2>/dev/null; then
    TAP_ID_HOLD=1
  fi
fi
if [ "$TAP_ID_HOLD" != 1 ]; then
  echo "run-suite.sh: NOTE - this host has no usable $FD_DIR, so the TAP-identity hold (round" >&2
  echo "  38, SW49-F1b) could NOT be taken and this run has NO barrier against a rename() over the" >&2
  echo "  TAP. The rest of the run is unchanged." >&2
fi
STDERR=$(mktemp "${TMPDIR:-/tmp}/dnb-suite-XXXXXX.stderr") || exit 1
trap 'rm -f "$TAP" "$STDERR"' EXIT
# The built-in reporter KEEPS index 0 of both flag arrays (round 35, V1b), and the
# allowlist above means a --test-reporter no longer reaches this command at all: the
# pinned destination is the SECOND barrier behind that refusal (round 36).
# ${FORWARDED[@]+...} is the set -u-safe empty-array expansion: a bare run forwards
# nothing, exactly as before.
node --test --test-concurrency=1 --test-reporter=tap --test-reporter-destination=stdout \
  ${FORWARDED[@]+"${FORWARDED[@]}"} "${FILES[@]}" > "$TAP" 2> "$STDERR"
NODE_EXIT=$?
# THE TAP-IDENTITY CHECK (round 38, SW49-F1b): run BEFORE anything is read, printed or
# parsed. `$TAP` must still resolve to the inode this script created; if it does not, a
# writer replaced the TAP after node's redirection was set up, and NOTHING below may run.
# TAP_PARSE is set BEFORE the marker so the mutation control (delete this block) leaves a
# path-based parse in place - which is exactly what the takeover defeats.
TAP_PARSE="$TAP"
# R38-TAP-IDENTITY-HOLD-BEGIN
if [ "$TAP_ID_HOLD" = 1 ]; then
  if [ ! "$TAP" -ef "$FD_DIR/$TAP_FD" ]; then
    echo "run-suite.sh REFUSED: the TAP path ($TAP) no longer resolves to the file THIS runner" >&2
    echo "  created (round 38, SW49-F1b). A rename() replaced the directory entry - node kept writing" >&2
    echo "  the inode this runner holds open, so the path now names SOMETHING ELSE, and parsing it" >&2
    echo "  would be evidence about that writer and not about the suite. Nothing was parsed and this" >&2
    echo "  is NOT a verdict on the suite. (This barrier DETECTS the swap; a suite with this runner's" >&2
    echo "  privileges can rewrite the TAP in place (undetected HERE); the summary-shape check" >&2
    echo "  refused every in-place construction measured, so defeating the RUN also takes a race.)" >&2
    exit 1
  fi
  # Read through the HELD DESCRIPTOR, not the path: a swap that lands after this check
  # cannot change what the parse and the replay below see.
  TAP_PARSE="$FD_DIR/$TAP_FD"
fi
# R38-TAP-IDENTITY-HOLD-END
# SYNC + ORDER ONLY: print what node wrote, on the stream it wrote it. The TAP file is
# fed back to stdout (so the suite's own output is not swallowed) and stderr is fed back
# AFTER it. Nothing below reads these files for a verdict except the parse functions
# above, which were handed "$TAP_PARSE" - node's STDOUT only.
cat "$TAP_PARSE"
if [ -s "$STDERR" ]; then
  # ROUND 38 (F4): THE REPLAY IS PREFIXED. Before this, node's stderr was echoed at
  # COLUMN 0, so a consumer that merged the streams and grepped for an anchored summary
  # line (`2>&1 | grep '^# tests 692$'`) got a hit from this script's own replay of the
  # caller's refused value while the runner was correctly refusing the run - the runner's
  # verdict was right and what a naive consumer would conclude was not.
  # MEASURED on the round-37 bytes with the sweep-48 payload: 0 column-0 "`# tests 692`"
  # hits on stdout and 1 on stderr, i.e. 1 hit in the merged stream. Every replayed line
  # now starts with `[stderr] `, and the refused value is printed with printf %q, so no
  # byte this script replays can be a column-0 TAP line. The verdict is the EXIT STATUS
  # and the OK/FAIL line below; NEVER grep the combined streams of this script.
  echo "--- run-suite.sh: node STDERR, REPLAYED AND PREFIXED (round 38, F4) ---" >&2
  echo "--- it is NOT parsed as TAP (only node's STDOUT is). Every line below starts with" >&2
  echo "--- '[stderr] ', so none of it can look like a column-0 TAP line. Read the EXIT STATUS" >&2
  echo "--- and the OK/FAIL verdict; never grep combined stdout+stderr for a summary. ---" >&2
  awk '{ print "[stderr] " $0 }' "$STDERR" >&2
fi

FAILURES=()
note() { FAILURES+=("$1"); }
summary_count() { awk -v k="$1" '$0 ~ "^# " k " [0-9]+$" { n++ } END { print n+0 }' "$TAP_PARSE"; }
summary_value() {
  awk -v k="$1" '$0 ~ "^# " k " [0-9]+$" { v=$3; n++ } END {
    if (n == 0) print "<absent>";
    else if (n > 1) print "<" n " lines>";
    else print v;
  }' "$TAP_PARSE"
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

n_not_ok=$(grep -c '^not ok ' "$TAP_PARSE")
n_skip_rows=$(grep -cE '^# SKIP|^ok [0-9]+ - .*# SKIP' "$TAP_PARSE")
# THIS CHECK IS ABOUT STDERR, so it reads the stderr file, not the TAP (round 37,
# SW48-F1b). Node prints its recursion stand-down diagnostic on stderr; the round-36
# runner therefore had to merge the streams to see it, which is what opened the
# forged-TAP channel. Both are now measured separately.
n_standdown=$(grep -c 'not re-run inside a child harness' "$STDERR")
n_evidence=$(grep -cE 'R31-NO-SKIP \[' "$TAP_PARSE")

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
# ROUND 37 (SW48-F1): this check is now one barrier of several rather than the ONLY one
# behind the pattern value. The named refusal above stops the value before node starts,
# and the stdout-only parse means an echoed stderr value cannot reach the summary at all
# - so a forged summary no longer depends on node's exit status to be refused. The
# message still points the reader at node's own stderr, which is where the reason lives
# ($STDERR is replayed above, EVERY line prefixed with `[stderr] ` since round 38, F4, so no
# replayed byte can look like a column-0 TAP line).
if [ "$NODE_EXIT" -ne 0 ]; then
  note "node exited $NODE_EXIT; requirement 8 requires exit status 0, so a run whose TAP carries the required summary line still FAILED (node's own stderr is replayed above)."
fi

echo "run-suite.sh: nodeExit=$NODE_EXIT tests=$(summary_value tests) pass=$(summary_value pass) fail=$(summary_value fail) skipped=$(summary_value skipped) cancelled=$(summary_value cancelled) todo=$(summary_value todo) notOkRows=$n_not_ok skipRows=$n_skip_rows standDownDiagnostics=$n_standdown noSkipEvidenceLines=$n_evidence expectedTests=$EXPECTED_TESTS expectedEvidence=$EXPECTED_EVIDENCE"

if [ "${#FAILURES[@]}" -ne 0 ]; then
  echo >&2
  echo "run-suite.sh FAIL: ${#FAILURES[@]} check(s) on the suite summary failed:" >&2
  for f in "${FAILURES[@]}"; do
    echo "  - $f" >&2
  done
  echo "THE SUITE IS NOT EVIDENCE: exit code $NODE_EXIT alone is not a verdict." >&2
  echo "AND DO NOT GREP THIS SCRIPT'S COMBINED STREAMS for a summary line (round 38, F4): read the" >&2
  echo "exit status and this FAIL/OK line. node's stderr is replayed above with a '[stderr] ' prefix" >&2
  echo "precisely so that no replayed byte can be mistaken for a column-0 TAP line." >&2
  exit 1
fi
echo "run-suite.sh OK: the suite printed the summary this runner requires (# tests $EXPECTED_TESTS, # pass $EXPECTED_TESTS, # fail 0, # skipped 0) and exit 0."
exit 0
