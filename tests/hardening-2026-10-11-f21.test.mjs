// Hardening 2026-10-11 - fix round 5. Revision under test: the working tree on top of
// 6cf414a (branch harden/2026-10-11, suite 523/523/0 at that revision).
//
// WHAT IS PINNED HERE, each with its measured pre-fix behaviour:
//
//   F-21-2 [High, regression] writeSync's return value was ignored, so a SHORT write
//       was published as success. Under `ulimit -f 4` (a 4096-byte cap) render-html
//       claimed its full byte count and left 4096 bytes; update-state and md-to-items
//       left INVALID JSON; collect-markets left an invalid payload. Measured at
//       7297425 the same fixture exited 2 with the previous artifact intact. The write
//       now goes through writeFileSync(fd, ...), which loops and THROWS on a short
//       write.
//   F-21-1/R2 [High, regression] render-html TRUNCATED its --out target during
//       CLASSIFICATION: --out through a symlink destroyed the linked target and a
//       failed write left the deliverable empty. Classification is now
//       non-destructive (the writeStateAtomic pattern).
//   F-21-3 [High] the descriptor ENXIO exemption was a live HANG: fd 3 = a readerless
//       FIFO passed as --out /dev/fd/3 or /proc/self/fd/3 hung all three collectors
//       (killed at 4 s, zero stderr) where 7297425 REFUSED /proc/self/fd/3 with exit 2.
//       The ENXIO branch now classifies the path with statSync() and refuses a FIFO.
//       DE-FLAKED (fix round 9, AGAIN IN ROUNDS 38-39; THE BOUND MADE ARITHMETICALLY TRUE IN
//       ROUND 40): the collect-markets arm's --out guard sits AFTER its live HTTP requests, so
//       the fixture's cap used to clock the network instead of the guard, and a full-suite run
//       reported a FIFO HANG THAT NEVER HAPPENED. Round 37's remedy was to widen the cap to 25 s,
//       and that was NOT ENOUGH: the arm kept the collector's default --timeout 20000, whose own
//       bound is 2 x --timeout PER INSTRUMENT, so raw2 of the round-38 baseline still failed here.
//       Round 38 fixed the ARM'S budget (--timeout 5000) and round 39 re-measured the timing - but
//       both left the arm on the collector's FULL default instrument set (23: 22 Yahoo + 1
//       Eastmoney) while quoting a bound that holds for ONE instrument. curlJson is execFileSync
//       (scripts/collect-markets.mjs:100), so the 23 curl fallbacks are SERIAL while only node's
//       5 s aborts run concurrently: the real bound was 5 s + 23 x 5 s = 120 s, i.e. the 25 s cap
//       was 0.21x OF the bound, not a watchdog over it. MEASURED on this host by black-holing the
//       quote route: the full-set arm completed in 120 319 ms and was killed at 25 009 ms under
//       this row's own cap - it FAILS on unmodified bytes (round 40, V39-F1; the round-39
//       verifier measured the same at the row level, 25 008 ms).
//       ROUND 40 PINS THE ARM TO ONE INSTRUMENT (--instruments sp500), so its own bound is node's
//       5 s abort plus curl's 5 s fallback - about 10.5 s - and the 25 s cap IS the watchdog that
//       sentence claimed: on the same black-holed route, 4 samples at this cap all exit 2 in
//       10 053-10 059 ms (worst 10 059 ms = 2.48x under the cap) and 2 samples at a 60 s cap
//       finished in 10 056/10 059 ms, so the cap is NOT what ends them. The pin narrows nothing
//       the row asserts - the FIFO refusal and both descriptor spellings are untouched - and the
//       FULL default set is still exercised by the F-21-2 payload arm below. MEASURED as this arm
//       now runs, on a live network: 6 samples, 1019-2932 ms, exit 2 every time, no curl fallback.
//       Round 38's sentence here quoted 972-1340 ms (5 samples) for the g20 batch's
//       --instruments sp500 arm - the invocation this arm has now become. The fixture still
//       reports the child's elapsed time and any stderr produced before the cap, and the failure
//       message separates "never reached the guard" from "hung on the FIFO" instead of calling
//       every timeout a hang. (--timeout 500 remains the wrong shape: round 37 measured 36.4 s
//       for it, because a sub-5 s flag is raised to the 5 s floor.)
//       RECORDED FOR THE GATE (round 39, SW50-F6; CORRECTED IN ROUND 40): the baseline flake this
//       arm produced was NOT reproduced even in a full-suite 28-spinner run of the PARENT bytes -
//       it needs a SLOW LIVE FETCH, not CPU load. This is ONE OF TWO rows still clocked by the
//       live network, not "the ONE remaining row": g20's F-3 /dev/stdout positive half asserts
//       exit 0 on the same ambient fetch and reds under an outage (round 40, V39-F2). The Gate
//       must RE-MEASURE BOTH margins on the Gate host rather than carry the numbers here forward.
//   R1 [Severe, regression] update-state's <state>.tmp accepted a CHARACTER DEVICE:
//       with the temp name a link to /dev/null the command exited 0 and the STATE PATH
//       was replaced by a link to /dev/null. The state and temp destinations now
//       require a regular file; the three --out guards keep accepting /dev/null.
//   F-21-4 [Medium] the F-3 fail-close compared the literal lowercase name, so a
//       refused briefing-<runDate>.MD in a listable-but-unsearchable directory was
//       skipped and the run RECORDED (exit 0) while .md refused (exit 2).
//
// Every case executes the real CLI. The ulimit cases run under `bash -c` because the
// cap has to be set by the shell that starts the tool, and FIFO cases are BOUNDED so a
// hung child is the regression rather than a hung suite.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync,
  statSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { SKILL_ROOT, trackTempDir, withOrphanSweep } from './helpers.mjs';

const RUN_DATE = '2026-10-12';
const SCRATCH_ROOT = join(SKILL_ROOT, '.hardening', 'fix5-scratch');
// The production state's floor advances with every scheduled run; the fixture
// copies it, so the expected unchanged date is read from it rather than frozen.
// Read inside the tests, not at module load: without briefings/ the tests must
// still register and fail individually, not the whole file at import.
function prodDate() {
  return JSON.parse(readFileSync(join(SKILL_ROOT, 'briefings', 'briefing-state.json'), 'utf8')).lastBriefingDate;
}
const SCRIPTS = join(SKILL_ROOT, 'scripts');
const MKFIFO = (() => {
  try {
    execFileSync('mkfifo', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

/**
 * ROUND 30 (V29-3b): a scratch directory INSIDE THE REPOSITORY, and until this
 * round it was never removed - MEASURED, one full suite run left 22 new
 * directories under .hardening/fix5-scratch and the verifier counted the same
 * (44 for two runs). 'No leftovers' has to cover the repository and not only
 * /tmp, so every directory this helper makes is registered with the same
 * registry tests/helpers.mjs sweeps at process exit.
 *
 * ROUND 31 (SW42-5): THE OLD `typeof trackTempDir === 'function'` GUARD IS
 * DELETED, NOT REPAIRED - it could never run. `trackTempDir` is a NAMED ESM
 * IMPORT (line 54), and a named import that the module does not export is a
 * LINK-TIME SyntaxError, so the guard's false branch was unreachable; and the
 * archived legs copy `tests/helpers.mjs` FROM HEAD (pin-load.sh:32), so the
 * export is always there anyway. Sweep 42 measured both halves. An absent
 * registrar is therefore not a case this file can be in, and the call is
 * unconditional - if a future helper stops exporting it, the leg fails loudly
 * at link time instead of silently skipping registration.
 */
function scratch(name) {
  const dir = join(SCRATCH_ROOT, name + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8));
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  trackTempDir(dir);
  return dir;
}

/** One BOUNDED run of a shipped script. A hung child is the regression. */
function run(script, args, opts = {}) {
  const started = Date.now();
  const r = spawnSync(process.execPath, [join(SCRIPTS, script), ...args], {
    encoding: 'utf8', cwd: opts.cwd || SKILL_ROOT, timeout: opts.timeout ?? 30_000,
    env: { ...process.env, ...(opts.env || {}) },
  });
  return {
    status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '', ms: Date.now() - started,
    hung: Boolean(r.error && (r.error.code === 'ETIMEDOUT' || r.signal === 'SIGTERM' || r.signal === 'SIGKILL')),
  };
}

function refusedBriefing() {
  const base = readFileSync(join(SKILL_ROOT, 'examples', 'sample-briefing.md'), 'utf8');
  return base.split('EXAMPLE TECH').join('光明网')
    .split('https://example.com/f').join('https://m.gmw.cn/story-1')
    .split('- 光明网 - https://m.gmw.cn/story-1').join('- 光明网 - https://totally.example/other');
}

/** $OUT + $STAGE + .items.json in the production shape. */
function makeRun(name) {
  const d = scratch(name);
  mkdirSync(join(d, 'out'), { recursive: true });
  mkdirSync(join(d, 'stage'), { recursive: true });
  writeFileSync(join(d, 'out', 'briefing-state.json'), readFileSync(join(SKILL_ROOT, 'briefings', 'briefing-state.json')));
  writeFileSync(join(d, 'out', 'briefing-' + RUN_DATE + '.md'), readFileSync(join(SKILL_ROOT, 'examples', 'sample-briefing.md')));
  writeFileSync(join(d, 'stage', '.run-start'), '');
  run('md-to-items.mjs', [join(d, 'out', 'briefing-' + RUN_DATE + '.md'), '--out', join(d, 'out', '.items.json')]);
  return {
    dir: d, out: join(d, 'out'), stage: join(d, 'stage'),
    state: join(d, 'out', 'briefing-state.json'),
    items: join(d, 'out', '.items.json'),
    runStart: join(d, 'stage', '.run-start'),
  };
}

function updateArgs(rn, out) {
  return ['update', '--state', rn.state, '--items', rn.items, '--out', out || rn.state,
    '--date', RUN_DATE, '--run-start', rn.runStart, '--force'];
}

/** Run a command under `ulimit -f 4` (4096 bytes) through bash. */
function underUlimit(script, args, opts = {}) {
  const started = Date.now();
  const r = spawnSync('bash', ['-c', 'ulimit -f 4; exec "$0" "$@"', process.execPath, join(SCRIPTS, script), ...args], {
    encoding: 'utf8', cwd: opts.cwd || SKILL_ROOT, timeout: opts.timeout ?? 30_000,
  });
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '', ms: Date.now() - started };
}

// ===========================================================================
// F-21-2 [High, regression] - a short write must fail LOUDLY with the previous
// artifact intact. `ulimit -f 4` is the loudest reproducible trigger (the real
// one is ENOSPC).
// ===========================================================================
test('F-21-2: under a 4096-byte cap every write site fails loudly and leaves the previous artifact intact', () => {
  // (a) render-html: the deliverable is a known 26 bytes before the run.
  const rdir = scratch('f212-render');
  writeFileSync(join(rdir, 'briefing.md'), readFileSync(join(SKILL_ROOT, 'examples', 'sample-briefing.md')));
  const target = join(rdir, 'deliverable.html');
  const previous = 'PREVIOUS DELIVERABLE BYTES\n';
  writeFileSync(target, previous);
  const html = underUlimit('render-html.mjs', [join(rdir, 'briefing.md'), '--out', target]);
  assert.notEqual(html.status, 0, 'a short write of the deliverable must NOT exit 0: writeSync returned the partial count and the truncated temp'
    + ' was renamed over the target as a success. status ' + html.status);
  assert.equal(readFileSync(target, 'utf8'), previous,
    'the PREVIOUS deliverable must be intact after a failed write; the atomic rename must not have run');

  // (b) update-state: a valid state exists first, and must still PARSE afterwards.
  const urun = makeRun('f212-update');
  const seed = run('update-state.mjs', updateArgs(urun));
  assert.equal(seed.status, 0, 'fixture premise: the update must succeed normally first. ' + seed.stderr.slice(0, 200));
  const stateBefore = readFileSync(urun.state, 'utf8');
  const upd = underUlimit('update-state.mjs', updateArgs(urun));
  assert.notEqual(upd.status, 0, 'a short write of the state must NOT exit 0 and report success. status ' + upd.status);
  assert.equal(readFileSync(urun.state, 'utf8'), stateBefore,
    'the previous state must be byte-identical after a failed write');
  assert.doesNotThrow(() => JSON.parse(readFileSync(urun.state, 'utf8')),
    'the state must still be valid JSON after a failed write');

  // (c) render-html on a fresh target: no half-written file may survive at the
  //     delivered path and no temp file may be left behind.
  const tdir = scratch('f212-temp');
  writeFileSync(join(tdir, 'briefing.md'), readFileSync(join(SKILL_ROOT, 'examples', 'sample-briefing.md')));
  const fresh = join(tdir, 'fresh.html');
  const freshRun = underUlimit('render-html.mjs', [join(tdir, 'briefing.md'), '--out', fresh]);
  assert.notEqual(freshRun.status, 0, 'the write must fail loudly under the cap. status ' + freshRun.status);
  assert.ok(!existsSync(fresh), 'a failed write must not leave a partial deliverable at --out');

  // (d) md-to-items: the index must never be left as invalid JSON.
  const idir = scratch('f212-items');
  const md = join(idir, 'briefing.md');
  writeFileSync(md, readFileSync(join(SKILL_ROOT, 'examples', 'sample-briefing.md')));
  const index = join(idir, '.items.json');
  const seedIndex = run('md-to-items.mjs', [md, '--out', index]);
  assert.equal(seedIndex.status, 0, 'fixture premise: the index must be written normally first. ' + seedIndex.stderr.slice(0, 200));
  const indexBefore = readFileSync(index, 'utf8');
  const items = underUlimit('md-to-items.mjs', [md, '--out', index]);
  const after = existsSync(index) ? readFileSync(index, 'utf8') : '';
  if (Buffer.byteLength(indexBefore) > 4096) {
    assert.notEqual(items.status, 0, 'an index larger than the cap must not be reported as written. status ' + items.status);
  }
  // md-to-items REMOVES --out before it writes (its own documented order), so a
  // failed write leaves nothing at all rather than a half-written index. Either
  // answer is acceptable as long as no INVALID JSON is left behind.
  assert.ok(after === '' || (() => { try { JSON.parse(after); return true; } catch { return false; } })(),
    'the index must never be left as invalid JSON by a short write; it was ' + JSON.stringify(after.slice(0, 80)));

  // (e) collect-markets: the payload is the biggest of the six, so the cap bites.
  // ROUND 40 (V39-F4, RECORDED FOR THE GATE - no code change). This leg runs only when the LIVE
  // collection produced more than 4096 bytes. On a quote outage the payload is the 793-byte
  // all-unavailable snapshot, so the leg is SKIPPED with no diagnostic: the F-21-2 coverage for
  // this writer is silently ABSENT on a bad-network Gate run. Pre-existing and fail-safe (nothing
  // false passes, and the guard's own rows still run), and not cheaply restorable: a payload over
  // the cap needs a successful quote fetch, which no fixture in tests/ can serve
  // (scripts/collect-markets.mjs reads no process.env, and no test server speaks the quote API -
  // see the g20 batch's SW50-F4 record). The Gate carries it as a coverage note, not a red.
  const mdir = scratch('f212-markets');
  const payload = join(mdir, 'markets.json');
  run('collect-markets.mjs', ['--timeout', '8000', '--out', payload], { timeout: 60_000 });
  if (existsSync(payload) && statSync(payload).size > 4096) {
    const markets = underUlimit('collect-markets.mjs', ['--timeout', '8000', '--out', payload]);
    assert.notEqual(markets.status, 0, 'a payload larger than the cap must NOT exit 0: this is the F-21-2'
      + ' regression - a short write published as success. status ' + markets.status);
    // The collector writes IN PLACE (no temp+rename), so unlike render-html and
    // update-state it cannot promise the previous bytes survive; what it must
    // never do is report success, and it must not leave a file that parses as
    // something it is not.
    const payloadText = readFileSync(payload, 'utf8');
    let parsed = null;
    try { parsed = JSON.parse(payloadText); } catch { parsed = null; }
    assert.ok(parsed === null || typeof parsed === 'object',
      'the payload must be either absent/truncated or complete JSON, never a value that parses to the wrong shape');
  }
});

// ===========================================================================
// F-21-1 / R2 [High, regression] - classification must not modify what it
// classifies.
// ===========================================================================
test('F-21-1/R2: render-html does not truncate its --out target while classifying it', () => {
  // (a) A REFUSED briefing must leave the link target byte-identical: the old
  //     guard opened --out O_CREAT|O_TRUNC before the refusal could be reported.
  const refused = scratch('f211-refused');
  const previous = 'PREVIOUS DELIVERABLE BYTES\n';
  writeFileSync(join(refused, 'briefing.md'), refusedBriefing());
  const refusedTarget = join(refused, 'target.html');
  writeFileSync(refusedTarget, previous);
  const refusedLink = join(refused, 'link.html');
  symlinkSync('target.html', refusedLink);
  const r = run('render-html.mjs', [join(refused, 'briefing.md'), '--out', refusedLink]);
  assert.equal(readFileSync(refusedTarget, 'utf8'), previous,
    'a FAILED render must leave the linked target untouched: the old classifier opened --out O_CREAT|O_TRUNC,'
    + ' which emptied the very file the guard exists to protect');
  // The RENDER may legitimately succeed here: the contract scopes the renderer's
  // refusal to the deliverable name "briefing-YYYY-MM-DD.html", and "link.html"
  // is a preview of a draft, written as asked. What must hold either way is that
  // the link's TARGET keeps its bytes.
  assert.ok(r.status === 0 || r.status === 2,
    'the render must exit 0 (preview) or 2 (refusal), never wedge. status ' + r.status);

  // (a2) THE FINDING'S EXACT SHAPE: a VALID briefing rendered through a symlink
  //      under a 4096-byte cap. At 6cf414a the classification emptied the linked
  //      target (26 B to 0 B), the write then failed, and the tool exited 0 with
  //      empty stderr while claiming the full byte count.
  const cap = scratch('f211-ulimit');
  writeFileSync(join(cap, 'briefing.md'), readFileSync(join(SKILL_ROOT, 'examples', 'sample-briefing.md')));
  const capTarget = join(cap, 'target.html');
  writeFileSync(capTarget, previous);
  const capLink = join(cap, 'link.html');
  symlinkSync('target.html', capLink);
  const capped = underUlimit('render-html.mjs', [join(cap, 'briefing.md'), '--out', capLink]);
  assert.notEqual(capped.status, 0, 'a short write through --out must NOT exit 0: at 6cf414a the classification'
    + ' had already emptied the target, the write failed silently and the exit was 0. status ' + capped.status);
  assert.equal(readFileSync(capTarget, 'utf8'), previous,
    'the linked target must still hold its previous bytes: measured at 6cf414a a 27-byte target became 0 bytes');

  // (b) The positive half: a successful render through a symlink still writes.
  const dir = scratch('f211-symlink');
  writeFileSync(join(dir, 'briefing.md'), readFileSync(join(SKILL_ROOT, 'examples', 'sample-briefing.md')));
  const target = join(dir, 'target.html');
  writeFileSync(target, previous);
  const link = join(dir, 'link.html');
  symlinkSync('target.html', link);
  const ok = run('render-html.mjs', [join(dir, 'briefing.md'), '--out', link]);
  assert.equal(ok.status, 0, 'a render through a symlink to a regular file must still succeed. ' + ok.stderr.slice(0, 200));
  assert.ok(statSync(link).size > 0, 'the deliverable must be written at the link path');

  // (c) A FIFO at --out is still refused, and the refusal writes nothing.
  if (MKFIFO) {
    const fdir = scratch('f211-fifo');
    writeFileSync(join(fdir, 'briefing.md'), readFileSync(join(SKILL_ROOT, 'examples', 'sample-briefing.md')));
    const fifo = join(fdir, 'out.fifo');
    execFileSync('mkfifo', [fifo]);
    const fifoRun = run('render-html.mjs', [join(fdir, 'briefing.md'), '--out', fifo], { timeout: 8000 });
    assert.ok(!fifoRun.hung, 'a FIFO at --out must never wedge render-html');
    assert.equal(fifoRun.status, 2, 'a FIFO at --out must be refused with exit 2. status ' + fifoRun.status);
    assert.ok(statSync(fifo).isFIFO(), 'the refused pipe must still be a pipe - nothing may be written to it');
  }
});

// ===========================================================================
// R1 [Severe, regression] - a character device at the STATE or TEMP name must be
// refused, while the three --out guards keep accepting /dev/null.
// ===========================================================================
test('R1: a character device at the state temp name is refused and the previous state survives', () => {
  const rn = makeRun('r1-temp-device');
  const seed = run('update-state.mjs', updateArgs(rn));
  assert.equal(seed.status, 0, 'fixture premise: the update must succeed normally first. ' + seed.stderr.slice(0, 200));
  const stateBefore = readFileSync(rn.state, 'utf8');
  assert.doesNotThrow(() => JSON.parse(stateBefore), 'fixture premise: the seeded state must parse');

  // The finding's exact shape: <state>.tmp is a link to a character device.
  const tmp = rn.state + '.tmp';
  rmSync(tmp, { force: true });
  symlinkSync('/dev/null', tmp);
  const r = run('update-state.mjs', updateArgs(rn));
  assert.equal(r.status, 2, 'a character device at the state TEMP name must be REFUSED with exit 2: measured at 6cf414a the command'
    + ' exited 0, renamed that inode over the state path, left the state unparseable and reported success. status '
    + r.status + ', stderr ' + JSON.stringify(r.stderr.slice(0, 300)));
  assert.equal(readFileSync(rn.state, 'utf8'), stateBefore,
    'the previous state must be byte-identical: nothing may be renamed over it');
  assert.doesNotThrow(() => JSON.parse(readFileSync(rn.state, 'utf8')), 'the state must still parse');
  assert.ok(!lstatSync(rn.state).isSymbolicLink(), 'the state path must not have become a symbolic link');

  // The other direction, which must NOT regress: /dev/null stays legitimate --out.
  const dev = run('collect-markets.mjs', ['--timeout', '8000', '--out', '/dev/null'], { timeout: 60_000 });
  assert.notEqual(dev.status, 2, 'collect-markets --out /dev/null must still be ACCEPTED: a character device neither'
    + ' blocks nor misreports. status ' + dev.status + ', stderr ' + JSON.stringify(dev.stderr.slice(0, 200)));
  assert.doesNotMatch(dev.stderr, /cannot write/, 'collect-markets --out /dev/null must not be refused by the guard');
});

// ===========================================================================
// F-21-3 [High] - a readerless FIFO behind a DESCRIPTOR spelling must be REFUSED,
// not left to a fallback open() that blocks for ever.
// ===========================================================================
test('F-21-3: a readerless FIFO at /dev/fd/3 and /proc/self/fd/3 is refused by all three collectors', { skip: !MKFIFO }, (t) => {
  // ROUND 29 (S40-3): a fetch-page child that dies before its own finally leaves its
  // scratch directory behind. CORRECTED IN ROUND 38: the round-29 note said the cap KILLS
  // this row's fetch-page arm "on purpose"; MEASURED on the current bytes it is NOT killed -
  // it exits 2 in 48-49 ms (2 samples) under the 25 s cap - and it still leaves ONE
  // fetch-page-* child in os.tmpdir() per run (2 runs measured, 2 children), because the
  // scratch directory is made on the way to the write. The sweep is needed either way; what
  // changed is that no cap decides when a child dies.
  return withOrphanSweep(t, 'F-21-3', () => {
  const dir = scratch('f213-fifo-descriptor');
  const fifo = join(dir, 'fifo3');
  execFileSync('mkfifo', [fifo]);

  // ROUND 38 (SW49-F8): WHY collect-markets IS THE ONE THAT FLAKED - AND WHAT THE ROUND-37
  // ANSWER GOT WRONG. Its --out guard is reached only AFTER its live quote requests
  // (collect-markets.mjs:501 Promise.all, :528 the guard), so the fixture's cap decided this
  // arm's verdict instead of the guard's own answer. MEASURED in the round-38 baseline: raw2
  // failed HERE - 'collect-markets.mjs /dev/fd/3 ... did not answer within the 25000 ms
  // fixture cap ... stderr ""' - a cap expiring over a live fetch, reported as the FIFO-hang
  // shape.
  //
  // Round 37's remedy was to WIDEN the cap to 25 s while leaving the arm at the collector's
  // default --timeout 20000, and the citation beside it did not apply: the
  // '8 x max(5 s, --timeout)' bound at reference/output-contract.md:378 is FETCH-PAGE's
  // eight-attempt bound. collect-markets issues ONE request per instrument (getJson), then
  // falls back to curl at `-m max(5, ceil(ms/1000))`, so its own bound is about 2 x --timeout
  // PER INSTRUMENT: 40 s each at the 20 s default, over a 23-instrument set. The row was
  // clocking the network.
  //
  // THE FIX IS THE ARM'S OWN BUDGET, NOT THE CAP - AND, IN ROUND 40, ITS INSTRUMENT COUNT.
  // The arm passes --timeout 5000 and (round 40) --instruments sp500, so its bound is node's 5 s
  // abort plus curl's 5 s fallback - about 10.5 s - and the 25 s cap is a WATCHDOG (2.4x the
  // bound; 2.48x against the worst black-holed sample). Rounds 38-39 left the arm on
  // the collector's FULL default set (23 instruments), where that sentence was false by ~11x:
  // curlJson is execFileSync (serial) while only node's aborts run concurrently, so the bound was
  // 5 s + 23 x 5 s = 120 s - MEASURED on a black-holed quote route: the arm ran 120 319 ms and was
  // killed at 25 009 ms under this very cap (V39-F1). Round 40 pins the arm with
  // --instruments sp500, which makes the 10.5 s bound ITS OWN and the cap a true watchdog: on the
  // same black-holed route, 4 samples at this cap all exit 2 in 10 053-10 059 ms (worst
  // 10 059 ms, 2.48x under the cap) and 2 samples at a 60 s cap finished in 10 056/10 059 ms.
  // The pin narrows nothing this row asserts (the FIFO refusal and both descriptor spellings are
  // untouched) and the full default set is still exercised by the F-21-2 payload arm.
  // MEASURED on a live network as this arm now runs: 6 samples, 1019-2932 ms, exit 2 every time,
  // no curl fallback. `--timeout 500` is NOT a smaller budget: round 37 MEASURED 36.4 s for it,
  // because every transport raises a sub-5 s value to the 5 s floor.
  //
  // The fixture still reports the child's elapsed time and any stderr it produced before the
  // cap, so a real regression still separates "never reached the guard" from "hung on the FIFO".
  //
  // SW50-F6 (round 39, RECORDED FOR THE GATE; CORRECTED IN ROUND 40): the baseline flake this arm
  // produced was NOT reproduced by the sweep, even in a full-suite 28-spinner run of the PARENT
  // bytes - it needs a SLOW LIVE FETCH, not CPU load. This is ONE OF TWO rows in the suite clocked
  // by the live network, not "the ONE remaining row": g20's F-3 /dev/stdout positive half asserts
  // exit 0 on the same ambient fetch and reds under an outage (round 40, V39-F2). The Gate must
  // RE-MEASURE BOTH margins on the Gate host rather than carry the numbers above forward.
  const fixtureCapMs = 25_000; // a watchdog: 2.4x the arm's own bounded fetch

  // The fixture: a helper holds a READ end (so a BLOCKING open would not wedge on
  // open(2)) and a WRITE end on fd 3 with NO READER. fd 3 survives exec, so the
  // descriptor spellings are FIFO paths in the child, and only the non-blocking
  // open can answer ENXIO - the shape under test.
  //
  // It reports the child's ELAPSED time as well as its status, and captures what
  // stderr the child produced before it was killed, so the two failure modes are
  // distinguishable: a tool that never reached its --out guard is killed while
  // doing something else (it has run for its whole bounded fetch and said nothing
  // about a FIFO), while a tool that HUNG on the FIFO is killed with no progress.
  // The caller's assertion message names which one the evidence shows instead of
  // calling every timeout a hang.
  const helper = join(dir, 'fixture.py');
  writeFileSync(helper, [
    'import os, sys, json, subprocess, time',
    'fifo, node, script, argv, cap = sys.argv[1], sys.argv[2], sys.argv[3], json.loads(sys.argv[4]), float(sys.argv[5])',
    'rfd = os.open(fifo, os.O_RDONLY | os.O_NONBLOCK)',
    'w = os.open(fifo, os.O_WRONLY | os.O_NONBLOCK)',
    'if w != 3:',
    '    os.dup2(w, 3)',
    '    os.close(w)',
    'os.set_inheritable(3, True)',
    'started = time.monotonic()',
    'try:',
    '    p = subprocess.run([node, script] + argv, capture_output=True, text=True, timeout=cap, pass_fds=(3,))',
    '    print(json.dumps({"status": p.returncode, "stderr": p.stderr[:400], "elapsedMs": int((time.monotonic() - started) * 1000), "timedOut": False}))',
    'except subprocess.TimeoutExpired as e:',
    '    partial = (e.stderr or b"")',
    '    if isinstance(partial, bytes):',
    '        partial = partial.decode("utf-8", "replace")',
    '    print(json.dumps({"status": None, "stderr": partial[:400], "elapsedMs": int((time.monotonic() - started) * 1000), "timedOut": True, "capMs": int(cap * 1000)}))',
  ].join(String.fromCharCode(10)) + String.fromCharCode(10));

  const collectors = [
    // ROUND 38 (SW49-F8) + ROUND 40 (V39-F1): 5 s instead of the collector's 20 s default AND a
    // ONE-INSTRUMENT set, so the arm's own bound (node's abort plus the curl fallback, serialised
    // by execFileSync in curlJson) is ~10.5 s and the 25 s cap is a watchdog again - see the note
    // above. The guard under test is the same for 1 or 23 instruments; the full default set is
    // still exercised by the F-21-2 payload arm.
    ['collect-markets.mjs', ['--instruments', 'sp500', '--timeout', '5000']],
    ['fetch-feeds.mjs', ['--only', '--feeds', 'http://127.0.0.1:1/rss', '--timeout', '500']],
    ['fetch-page.mjs', ['http://127.0.0.1:1/x', '--retries', '1', '--timeout', '500']],
  ];
  for (const [script, base] of collectors) {
    const argsFor = (spell) => [...base, '--out', spell];
    for (const spell of ['/dev/fd/3', '/proc/self/fd/3']) {
      const out = spawnSync('python3', [helper, fifo, process.execPath, join(SCRIPTS, script), JSON.stringify(argsFor(spell)), String(fixtureCapMs / 1000)], { encoding: 'utf8', timeout: 30_000 });
      assert.ok(out.stdout, 'the fixture must report a result for ' + script + ' ' + spell + ': ' + out.stderr);
      const result = JSON.parse(out.stdout);
      const evidence = script + ' ' + spell + ' ran ' + result.elapsedMs + ' ms under a ' + fixtureCapMs
        + ' ms fixture cap' + (result.timedOut ? ' and never exited' : '') + ', stderr '
        + JSON.stringify((result.stderr || '').slice(0, 300));
      if (result.status === null) {
        // The child was killed at the cap. Say WHICH failure the evidence shows:
        // stderr that reports progress (or any output at all) is not a hang on the
        // FIFO, and the fixture's cap has to be read against the arm's own work.
        const silent = !(result.stderr || '').trim();
        assert.fail(script + ' ' + spell + ': the child did not answer within the ' + fixtureCapMs + ' ms fixture cap. '
          + (silent
            ? 'It produced NO stderr at all, which is the FIFO-hang shape the ENXIO exemption caused '
              + '(the fallback open() blocked for ever before any diagnostic was written).'
            : 'It produced stderr before the cap, so this is NOT a silent FIFO hang: the tool was still '
              + 'working (for collect-markets, its live HTTP requests run BEFORE the --out guard), and the '
              + 'cap, not the guard, ended it.')
          + ' ' + evidence);
      }
      assert.equal(result.status, 2, script + ' ' + spell + ' must be REFUSED with exit 2 and the FIFO diagnostic, exactly as'
        + ' 7297425 refused /proc/self/fd/3. status ' + result.status + ', stderr ' + JSON.stringify((result.stderr || '').slice(0, 300))
        + ' [' + evidence + ']');
      assert.match(result.stderr, /pipe \(FIFO\)/,
        script + ' ' + spell + ': the refusal must name the FIFO. stderr ' + JSON.stringify((result.stderr || '').slice(0, 300)));
    }
  }
  assert.ok(statSync(fifo).isFIFO(), 'the refused FIFO must still be a FIFO');
  });
});

// ===========================================================================
// F-21-4 [Medium] - the run's own name is matched the way the walk matches a
// briefing document: the extension's case does not matter.
// ===========================================================================
test('F-21-4: a refused briefing-<runDate>.MD in a listable-but-unsearchable directory refuses, like .md', () => {
  for (const spelling of ['.md', '.MD']) {
    const rn = makeRun('f214' + spelling.replace('.', '-').toLowerCase());
    rmSync(join(rn.out, 'briefing-' + RUN_DATE + '.md'), { force: true });
    mkdirSync(join(rn.out, 'hidden'), { recursive: true });
    // AUDITED (fix round 8): unlike F-22-4 this case already writes a REAL index -
    // makeRun() indexes a clean own-date document before removing it - so its exit 2
    // comes from the guard rather than from a missing items file. The refusal is now
    // required to NAME the document as well, so the case cannot pass on some other
    // exit-2 path (measured at 6cf414a: .MD exited 0 and RECORDED the run).
    const doc = join(rn.out, 'hidden', 'briefing-' + RUN_DATE + spelling);
    writeFileSync(doc, refusedBriefing());
    chmodSync(join(rn.out, 'hidden'), 0o400);
    const r = run('update-state.mjs', updateArgs(rn));
    chmodSync(join(rn.out, 'hidden'), 0o755);
    assert.equal(r.status, 2, 'a refused briefing-' + RUN_DATE + spelling + ' in a listable-but-unsearchable directory must'
      + ' REFUSE (D-6, via the run-name arm). Measured at 6cf414a: .MD exited 0 and RECORDED the run while .md refused.'
      + ' status ' + r.status + ', stderr ' + JSON.stringify(r.stderr.slice(0, 300)));
    assert.ok(r.stderr.includes(doc), 'the refusal must NAME the refused document in the 0400 directory. stderr '
      + JSON.stringify(r.stderr.slice(0, 300)));
    assert.doesNotMatch(r.stdout, /"command": "update"/, 'nothing may be recorded for ' + spelling);
  }
});

// ===========================================================================
// FIX ROUND 6 (sweep 22). Two of these REVERSE a round-5 instruction that
// overreached; each is pinned in BOTH directions, and each case below was
// measured RED on the revision that carried the defect.
//
//   F-22-1 [Medium, regression from the F-21-4 fix] isRunDocumentName() lower-
//       cased the WHOLE stem, so a refused "Briefing-2026-10-12.md" in a
//       listable-but-unsearchable directory REFUSED a healthy run. DATED_
//       BRIEFING_NAME is /^briefing-(\d{4}-\d{2}-\d{2})\.[mM][dD]$/: the
//       prefix and the date are case-SENSITIVE, only the extension is free.
//   F-22-4 [Low, pre-existing] the F11-3 by-name arm probed the literal
//       lowercase 'briefing-<runDate>.md', so a refused briefing-<runDate>.MD
//       one directory over was never read and the run RECORDED.
//   F-22-3 [Low, prior-round regression] render-html opened <out>.<pid>.tmp
//       BEFORE classifying --out, so a refused --out (a directory, a FIFO)
//       left the temp behind - 7297425 left none.
// ===========================================================================

/** An appendable run whose $OUT holds files a moved run-name document can go
 *  missing from, exactly as makeRun() builds it. */
function runShape(name) {
  const d = scratch(name);
  mkdirSync(join(d, 'out'), { recursive: true });
  mkdirSync(join(d, 'stage'), { recursive: true });
  writeFileSync(join(d, 'out', 'briefing-state.json'), readFileSync(join(SKILL_ROOT, 'briefings', 'briefing-state.json')));
  writeFileSync(join(d, 'stage', '.run-start'), '');
  // ORCHESTRATOR REPAIR 2: the fixture wrote no .items.json, so `update` exited 2 on the items
  // READ regardless of the guard's verdict - the (a) branch's exit-0 expectation could never
  // hold, and the (b) branches would have passed for the wrong reason.
  writeFileSync(join(d, 'out', '.items.json'), '[]');
  // ORCHESTRATOR REPAIR 1: runShape() wrote the mark but did not RETURN its
  // path, and updateArgs() reads rn.runStart - so undefined reached --run-start, dirname()
  // resolved to the CWD, and the guard scanned the whole repository (the test hung 30s at
  // exit null). The key is added so the fixture is what the test says it is. The underlying
  // code behaviour it exposed is recorded as a separate finding (a bogus RELATIVE --run-start
  // makes the CWD an own directory); this edit only stops the fixture from being wrong.
  return { dir: d, out: join(d, 'out'), stage: join(d, 'stage'), state: join(d, 'out', 'briefing-state.json'), items: join(d, 'out', '.items.json'), runStart: join(d, 'stage', '.run-start') };
}

function dateInState(path) {
  try { return JSON.parse(readFileSync(path, 'utf8')).lastBriefingDate; }
  catch { return 'UNPARSEABLE-OR-ABSENT'; }
}

// ===========================================================================
// F-22-1 [Medium] - the run's own name, in BOTH directions.
// ===========================================================================
test('F-22-1: a refused Briefing-<runDate>.md outside the run is not the run document (RECORDS); .MD by the run name still REFUSES', () => {
  const refused = refusedBriefing();
  // (a) THE REVERSED DIRECTION. "Briefing-2026-10-12.md" is NOT the run's own
  //     name: the prefix is case-sensitive, so the walk treats it as an outside
  //     region and steps over it, and a healthy run must not be refused for a
  //     region outside it. Measured at e9029c2: exit 2, REFUSED (a regression
  //     introduced by the F-21-4 fix); 6cf414a RECORDED it, exit 0.
  {
    const rn = runShape('f221-capital');
    mkdirSync(join(rn.out, 'hidden'), { recursive: true });
    writeFileSync(join(rn.out, 'hidden', 'Briefing-' + RUN_DATE + '.md'), refused);
    chmodSync(join(rn.out, 'hidden'), 0o400);
    const r = run('update-state.mjs', updateArgs(rn));
    chmodSync(join(rn.out, 'hidden'), 0o755);
    assert.equal(r.status, 0, 'a refused Briefing-' + RUN_DATE + '.md in a 0400 directory must NOT refuse the run:'
      + ' the prefix is case-sensitive, so it is not the run\'s own name. e9029c2 exited 2 here (F-22-1).'
      + ' status ' + r.status + ', stderr ' + JSON.stringify(r.stderr.slice(0, 300)));
    assert.equal(dateInState(rn.state), RUN_DATE, 'the run must still RECORD its own date');
  }
  // (b) THE F-21-4 DIRECTION, kept: the run's own name with a free extension.
  //     Both .md and .MD are run documents, so a refused one in the same shape
  //     still refuses - this is what the round-5 fix bought and it stays.
  for (const spelling of ['.md', '.MD']) {
    const rn = runShape('f221own' + spelling.replace('.', ''));
    mkdirSync(join(rn.out, 'hidden'), { recursive: true });
    writeFileSync(join(rn.out, 'hidden', 'briefing-' + RUN_DATE + spelling), refused);
    chmodSync(join(rn.out, 'hidden'), 0o400);
    const r = run('update-state.mjs', updateArgs(rn));
    chmodSync(join(rn.out, 'hidden'), 0o755);
    assert.equal(r.status, 2, 'a refused briefing-' + RUN_DATE + spelling + ' in a 0400 directory must still REFUSE'
      + ' (D-6 via the run-name arm). status ' + r.status + ', stderr ' + JSON.stringify(r.stderr.slice(0, 300)));
    assert.equal(dateInState(rn.state), prodDate(), 'nothing may be recorded for ' + spelling);
  }
});

// ===========================================================================
// F-22-4 [Low] - the same predicate answer in the F11-3 by-name arm.
// ===========================================================================
test('F-22-4: a refused briefing-<runDate>.MD one directory over (a sibling of $OUT) REFUSES, like .md', () => {
  for (const spelling of ['.md', '.MD']) {
    const d = scratch('f224' + spelling.replace('.', ''));
    const out = join(d, 'container', 'out');
    const sib = join(d, 'container', 'sibling');
    mkdirSync(out, { recursive: true });
    mkdirSync(sib, { recursive: true });
    mkdirSync(join(d, 'stage'), { recursive: true });
    writeFileSync(join(out, 'briefing-state.json'), readFileSync(join(SKILL_ROOT, 'briefings', 'briefing-state.json')));
    writeFileSync(join(d, 'stage', '.run-start'), '');
    // HOLLOW-PIN FIX (fix round 8). This loop used to write NO .items.json, so
    // `update` exited 2 on the items READ for BOTH spellings. At e9029c2, the
    // revision that carried the defect, the exit-2 assertion therefore passed
    // FOR THE WRONG REASON and F-22-4 reported green on a tree that had the bug.
    // A REAL index is now built in the production shape by the shipped
    // md-to-items.mjs from a clean own-date document, which is then removed so
    // the by-name arm is what decides the verdict. Measured with this fixture:
    // e9029c2 gives .md exit 2 / names the sibling, .MD exit 0 / RECORDS the run;
    // HEAD gives exit 2 / names the sibling for BOTH.
    writeFileSync(join(out, 'briefing-' + RUN_DATE + '.md'), readFileSync(join(SKILL_ROOT, 'examples', 'sample-briefing.md')));
    const built = run('md-to-items.mjs', [join(out, 'briefing-' + RUN_DATE + '.md'), '--out', join(out, '.items.json')]);
    assert.equal(built.status, 0, 'fixture premise: the item index must build: ' + built.stderr.slice(0, 200));
    rmSync(join(out, 'briefing-' + RUN_DATE + '.md'), { force: true });
    assert.ok(existsSync(join(out, '.items.json')), 'fixture premise: the pre-seeded index must exist, or the run would'
      + ' exit 2 on the items READ regardless of the guard and this pin would discriminate nothing');
    // No own-date document anywhere in $OUT, so the by-name arm is reached.
    const doc = join(sib, 'briefing-' + RUN_DATE + spelling);
    writeFileSync(doc, refusedBriefing());
    const rn = { out, stage: join(d, 'stage'), state: join(out, 'briefing-state.json'), items: join(out, '.items.json') };
    const r = run('update-state.mjs', ['update', '--state', rn.state, '--items', rn.items, '--out', rn.state,
      '--date', RUN_DATE, '--run-start', join(rn.stage, '.run-start'), '--force']);
    assert.equal(r.status, 2, 'a refused briefing-' + RUN_DATE + spelling + ' in a sibling of $OUT must be read BY NAME and'
      + ' REFUSE: the extension\'s case does not matter. Measured at e9029c2 and 6cf414a: .MD exited 0 and RECORDED the run'
      + ' while .md refused. status ' + r.status + ', stderr ' + JSON.stringify(r.stderr.slice(0, 300)));
    // ...and it must refuse ON THAT DOCUMENT, not on anything else. With the
    // pre-seeded index this is the assertion that makes the pin discriminating:
    // at e9029c2 .MD exits 0 here, so BOTH assertions go red.
    assert.ok(r.stderr.includes(doc), 'the refusal must NAME the sibling document ' + spelling + '; a refusal that does not'
      + ' is not this arm. stderr ' + JSON.stringify(r.stderr.slice(0, 300)));
    assert.equal(dateInState(rn.state), prodDate(), 'nothing may be recorded for ' + spelling);
  }
  // The control: an unrelated name in the same sibling is not read, so the run records.
  const d = scratch('f224ctrl');
  const out = join(d, 'container', 'out');
  const sib = join(d, 'container', 'sibling');
  mkdirSync(out, { recursive: true });
  mkdirSync(sib, { recursive: true });
  mkdirSync(join(d, 'stage'), { recursive: true });
  writeFileSync(join(out, 'briefing-state.json'), readFileSync(join(SKILL_ROOT, 'briefings', 'briefing-state.json')));
  writeFileSync(join(d, 'stage', '.run-start'), '');
  // The item index is built from a clean own-date document in $OUT, which is then
  // removed so the by-name arm is reached - the production shape, items file and
  // all.
  writeFileSync(join(out, 'briefing-' + RUN_DATE + '.md'), readFileSync(join(SKILL_ROOT, 'examples', 'sample-briefing.md')));
  run('md-to-items.mjs', [join(out, 'briefing-' + RUN_DATE + '.md'), '--out', join(out, '.items.json')]);
  rmSync(join(out, 'briefing-' + RUN_DATE + '.md'), { force: true });
  writeFileSync(join(sib, 'notes.md'), refusedBriefing());
  const ctl = { out, stage: join(d, 'stage'), state: join(out, 'briefing-state.json'), items: join(out, '.items.json') };
  const rc = run('update-state.mjs', ['update', '--state', ctl.state, '--items', ctl.items, '--out', ctl.state,
    '--date', RUN_DATE, '--run-start', join(ctl.stage, '.run-start'), '--force']);
  assert.equal(rc.status, 0, 'a refused notes.md in that sibling is not the run\'s own name and must not be read: the'
    + ' arm reads two names per candidate and no others. status ' + rc.status + ', stderr ' + JSON.stringify(rc.stderr.slice(0, 300)));
  assert.equal(dateInState(ctl.state), RUN_DATE, 'the control run must RECORD');
});

// ===========================================================================
// F-22-3 [Low] - a refused --out leaves no temp behind.
// ===========================================================================
test('F-22-3: render-html leaves no <out>.<pid>.tmp behind when --out is refused, and still renames its temp on success', () => {
  const temps = (dir, name) => readdirSync(dir).filter((n) => n.startsWith(name + '.') && n.endsWith('.tmp'));
  // (a) --out is a DIRECTORY.
  {
    const d = scratch('f223dir');
    const target = join(d, 'deliverable.html');
    mkdirSync(target);
    const r = run('render-html.mjs', [join(SKILL_ROOT, 'examples', 'sample-briefing.md'), '--out', target], { cwd: d });
    assert.equal(r.status, 2, 'a directory --out must be refused with exit 2. status ' + r.status);
    assert.deepEqual(temps(d, 'deliverable.html'), [], 'a refused --out must leave NO <out>.<pid>.tmp: the temp was opened'
      + ' BEFORE the deliverable was classified, and the refusal exits past the unlink. Measured: 6cf414a and e9029c2 both'
      + ' left one; 7297425 left none. Left: ' + JSON.stringify(temps(d, 'deliverable.html')));
  }
  // (b) --out is a FIFO.
  if (MKFIFO) {
    const d = scratch('f223fifo');
    const target = join(d, 'deliverable.html');
    execFileSync('mkfifo', [target]);
    const r = run('render-html.mjs', [join(SKILL_ROOT, 'examples', 'sample-briefing.md'), '--out', target], { cwd: d });
    assert.equal(r.status, 2, 'a FIFO --out must be refused with exit 2. status ' + r.status);
    assert.deepEqual(temps(d, 'deliverable.html'), [], 'a refused FIFO --out must leave NO temp. Left: '
      + JSON.stringify(temps(d, 'deliverable.html')));
    assert.ok(statSync(target).isFIFO(), 'the refused FIFO must still be a FIFO');
  }
  // (c) the successful write still opens, writes and RENAMES its temp.
  {
    const d = scratch('f223ok');
    const target = join(d, 'deliverable.html');
    const r = run('render-html.mjs', [join(SKILL_ROOT, 'examples', 'sample-briefing.md'), '--out', target], { cwd: d });
    assert.equal(r.status, 0, 'a normal --out must still succeed. status ' + r.status + ', stderr ' + JSON.stringify(r.stderr.slice(0, 300)));
    assert.deepEqual(temps(d, 'deliverable.html'), [], 'the temp must have been RENAMED to --out, not left beside it');
    assert.ok(existsSync(target) && readFileSync(target).length > 1000, 'the deliverable must exist and carry the document');
  }
});

// ===========================================================================
// F-21-7 [boundary] (fix round 18, Item 2 of the sweep-30 mandate) - THE
// TEMP_ROOT EXEMPTION'S FIRST HALF, at the only path where it can fire.
//
// briefingCandidates() walks a system temp root at its TOP LEVEL only
// (scripts/update-state.mjs:866 and :882 read maxDepth = TEMP_ROOT.test(dir) ?
// 0 : ANY_DEPTH). Narrowing TEMP_ROOT by removing its /tmp alternative - the
// one narrowing of that regexp this host can exercise at all - left the whole
// 549-test suite GREEN (raw TAP .hardening/fix-round-18/log/), because no
// other case puts an OWN directory at a path the regexp matches: tests/helpers
// .mjs tempDir() makes a subdirectory of the temp root, which the regexp does
// not match. This pin does put an own directory there, and freezes the
// documented consequence (F-21-7 / reference/output-contract.md): a refused
// document ONE LEVEL BELOW the temp root is NOT read and the run RECORDS.
// It is RED under that narrowing (which then walks the temp root at ANY_DEPTH
// and reads the same document, exit 2) and GREEN on the shipped revision.
//
// WHAT THIS PIN DOES *NOT* COVER, stated because its header claimed otherwise
// until round 19 (sweep 31 finding F31-5): the OTHER half of the same exemption
// - update-state.mjs:928's "TEMP_ROOT.test(up)" inside the F11-3 "one
// directory over" arm. This fixture's own directory IS the temp root, so its
// container is "/", the regexp does not match it, and that disjunct is never
// asked; deleting it from the source leaves this case GREEN (measured:
// 571/571/0). The F11-3 half is pinned by F-21-7-F11-3 at the end of this file.
//
// The scratch has to sit AT the temp root because that is the only place the
// guard's own regexp matches; every path this case creates is removed again in
// t.after(), and the names are unique per process so a concurrent run of this
// suite cannot see them as its own.
// ===========================================================================
test('F-21-7 [boundary]: a refused document one level BELOW a system temp root is not read (the ratified TEMP_ROOT exemption)', (t) => {
  const TMP = '/tmp';
  const tag = 'dnb-f217-' + process.pid + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  const statePath = join(TMP, tag + '-state.json');
  const itemsPath = join(TMP, tag + '-items.json');
  const runStart = join(TMP, tag + '.run-start');
  const below = join(TMP, tag + '-below');
  const deeper = join(below, 'more');
  t.after(() => {
    for (const p of [statePath, itemsPath, runStart, below]) rmSync(p, { recursive: true, force: true });
  });
  mkdirSync(deeper, { recursive: true });
  writeFileSync(statePath, JSON.stringify({
    version: 2,
    updatedAt: '2026-10-11T00:00:00.000Z',
    lastBriefingAt: '2026-10-11T00:00:00.000Z',
    lastBriefingDate: '2026-10-11',
    window: { label: 'Last briefing 2026-10-11' },
    plannedWindow: null,
    items: [],
  }, null, 2) + '\n');
  writeFileSync(itemsPath, '[]\n');
  writeFileSync(runStart, '');
  writeFileSync(join(deeper, 'briefing-' + RUN_DATE + '.md'), refusedBriefing());
  const before = readFileSync(statePath);
  const r = run('update-state.mjs', ['update', '--state', statePath, '--items', itemsPath, '--out', statePath,
    '--run-start', runStart, '--date', RUN_DATE]);
  const recorded = !before.equals(readFileSync(statePath));
  assert.ok(r.status === 0 || r.status === 2, 'fixture premise: the run must be decided by the record guard (exit 0 or 2),'
    + ' not stopped earlier. Observed status ' + r.status + ', stderr ' + JSON.stringify(r.stderr.slice(0, 300)));
  assert.equal(r.status, 0, 'F-21-7 (reference/output-contract.md): the own directory here IS /tmp, a path the guard\'s own'
    + ' TEMP_ROOT regexp matches, so briefingCandidates() walks it at its TOP LEVEL only and never descends - a refused'
    + ' document one level below the temp root is not the run\'s own document and the run RECORDS. Narrowing that regexp (the'
    + ' Item-2 narrowing that removes the /tmp alternative) walks the temp root at ANY_DEPTH, reads the same document and'
    + ' refuses, so this case is RED under that narrowing. Observed status ' + r.status + ', stderr '
    + JSON.stringify(r.stderr.slice(0, 300)));
  assert.equal(recorded, true, 'the run must have written the state file (exit 0 / RECORDED). Observed recorded='
    + recorded + ', state bytes ' + before.length + ' -> ' + readFileSync(statePath).length);
});

// ===========================================================================
// F-21-7-F11-3 [boundary] (fix round 19, sweep 31 finding F31-5) - THE
// TEMP_ROOT EXEMPTION'S SECOND HALF, inside the F11-3 "one directory over" arm.
//
// update-state.mjs:928 is
//
//     if (up === dir || TEMP_ROOT.test(up)) continue;
//
// The first disjunct is unreachable in practice (sweep 31 measured
// F11-3-drop-up-eq as a semantic NO-OP: up === dir only when an own directory
// is the filesystem root), so the second disjunct is the whole of the arm's
// temp-root exemption: when an own directory is a DIRECT CHILD of a system temp
// root, its container IS the temp root and the arm is not run at all - because
// every concurrent run keeps its scratch there, and a sibling run's scratch
// must not decide this run. The F-21-7 pin above puts its own directory AT the
// temp root, so its container is "/" and may differ from dir; that pin never
// asks this disjunct (measured: deleting it leaves F-21-7 GREEN).
//
// THIS pin puts the own directory INSIDE the temp root (a direct child) and a
// refused briefing-<run date>.md in the SIBLING directory beside it - exactly
// the candidate the arm reads by name (join(sibling, name) over
// subdirectories(up)). The shipped revision RECORDS (exit 0, state advanced);
// the mutated revision REFUSES (exit 2) on the SIBLING's document, which is an
// over-refusal of a healthy run for a region outside it - fail-closed, but
// wrong, and the contract forbids it in the same sentence F-22-1 rests on ("a
// healthy run is never refused for a region outside it"). So this row is RED
// under the removal and GREEN on the shipped revision.
//
// WHY THE MUTATION PROOF IS RUN AT --test-concurrency=1: under node's DEFAULT
// parallel runner the same removal sometimes reddens F42 instead, because
// another test file's own scratch under the temp root is visible to
// subdirectories('/tmp') at that moment. That catch is an artifact of the
// default runner's concurrency and is NOT a pin; at --test-concurrency=1 - the
// configuration the whole mutation matrix is run in, so that no two suites
// share the temp root - the removal reddens THIS row and only this row. Raw
// TAP: .hardening/fix-round-19/log/.
//
// The scratch has to sit at the temp root because that is where the guard's own
// regexp matches. Every path this case creates is removed again in t.after(),
// and the names are unique per process so a concurrent run of this suite cannot
// see them as its own.
// ===========================================================================
test('F-21-7-F11-3 [boundary]: a refused run-date document in a SIBLING of an own directory that is a direct child of a system temp root is not read, so the run records', (t) => {
  const TMP = '/tmp';
  const tag = 'dnb-f19-f113-' + process.pid + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  const dir = join(TMP, tag);
  const sibling = join(TMP, tag + '-other');
  const statePath = join(dir, 'briefing-state.json');
  const itemsPath = join(dir, '.items.json');
  const runStart = join(dir, '.run-start');
  t.after(() => {
    for (const p of [dir, sibling]) rmSync(p, { recursive: true, force: true });
  });
  mkdirSync(dir, { recursive: true });
  mkdirSync(sibling, { recursive: true });
  writeFileSync(statePath, JSON.stringify({
    version: 2,
    updatedAt: '2026-10-11T00:00:00.000Z',
    lastBriefingAt: '2026-10-11T00:00:00.000Z',
    lastBriefingDate: '2026-10-11',
    window: { label: 'Last briefing 2026-10-11' },
    plannedWindow: null,
    items: [],
  }, null, 2) + '\n');
  writeFileSync(itemsPath, '[]\n');
  writeFileSync(runStart, '');
  // The run-date document the F11-3 arm reads BY NAME sits in the sibling of
  // the own directory - a direct child of the temp root, like the own
  // directory itself. The own directory holds no briefing of its own.
  writeFileSync(join(sibling, 'briefing-' + RUN_DATE + '.md'), refusedBriefing());
  const before = readFileSync(statePath);
  const r = run('update-state.mjs', ['update', '--state', statePath, '--items', itemsPath, '--out', statePath,
    '--run-start', runStart, '--date', RUN_DATE]);
  const recorded = !before.equals(readFileSync(statePath));
  assert.ok(r.status === 0 || r.status === 2, 'fixture premise: the run must be decided by the record guard (exit 0 or 2),'
    + ' not stopped earlier. Observed status ' + r.status + ', stderr ' + JSON.stringify(r.stderr.slice(0, 300)));
  assert.equal(r.status, 0, 'F-21-7-F11-3 (reference/output-contract.md, update-state.mjs:928): the own directory '
    + dir + ' is a DIRECT CHILD of the temp root, so the F11-3 "one directory over" arm must not run at all - its'
    + ' container IS the temp root (TEMP_ROOT.test("' + TMP + '") is true) and every concurrent run keeps its scratch'
    + ' there. The refused briefing-' + RUN_DATE + '.md in the SIBLING ' + sibling + ' is therefore not the run\'s own'
    + ' document and the run RECORDS. Deleting "TEMP_ROOT.test(up)" from that arm runs it, reads the sibling by name and'
    + ' REFUSES this healthy run (exit 2) - an over-refusal of a region outside the run, which the contract forbids - so'
    + ' this case is RED under that removal. Observed status ' + r.status + ', stderr '
    + JSON.stringify(r.stderr.slice(0, 300)));
  assert.equal(recorded, true, 'the run must have written the state file (exit 0 / RECORDED), and the sibling\'s'
    + ' refused document must not have stopped it. Observed recorded=' + recorded + ', state bytes '
    + before.length + ' -> ' + readFileSync(statePath).length);
  assert.equal(dateInState(statePath), RUN_DATE, 'the recorded state must name the run date. Observed '
    + dateInState(statePath));
});
