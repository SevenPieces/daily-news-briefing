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
  chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, rmSync, statSync,
  symlinkSync, writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { SKILL_ROOT } from './helpers.mjs';

const RUN_DATE = '2026-10-12';
const SCRATCH_ROOT = join(SKILL_ROOT, '.hardening', 'fix5-scratch');
const SCRIPTS = join(SKILL_ROOT, 'scripts');
const MKFIFO = (() => {
  try {
    execFileSync('mkfifo', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

function scratch(name) {
  const dir = join(SCRATCH_ROOT, name + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8));
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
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
test('F-21-3: a readerless FIFO at /dev/fd/3 and /proc/self/fd/3 is refused by all three collectors', { skip: !MKFIFO }, () => {
  const dir = scratch('f213-fifo-descriptor');
  const fifo = join(dir, 'fifo3');
  execFileSync('mkfifo', [fifo]);

  // The fixture: a helper holds a READ end (so a BLOCKING open would not wedge on
  // open(2)) and a WRITE end on fd 3 with NO READER. fd 3 survives exec, so the
  // descriptor spellings are FIFO paths in the child, and only the non-blocking
  // open can answer ENXIO - the shape under test.
  const helper = join(dir, 'fixture.py');
  writeFileSync(helper, [
    'import os, sys, json, subprocess',
    'fifo, node, script, argv = sys.argv[1], sys.argv[2], sys.argv[3], json.loads(sys.argv[4])',
    'rfd = os.open(fifo, os.O_RDONLY | os.O_NONBLOCK)',
    'w = os.open(fifo, os.O_WRONLY | os.O_NONBLOCK)',
    'if w != 3:',
    '    os.dup2(w, 3)',
    '    os.close(w)',
    'os.set_inheritable(3, True)',
    'try:',
    '    p = subprocess.run([node, script] + argv, capture_output=True, text=True, timeout=8, pass_fds=(3,))',
    '    print(json.dumps({"status": p.returncode, "stderr": p.stderr[:400]}))',
    'except subprocess.TimeoutExpired:',
    '    print(json.dumps({"status": None, "stderr": ""}))',
  ].join(String.fromCharCode(10)) + String.fromCharCode(10));

  const collectors = [
    ['collect-markets.mjs', []],
    ['fetch-feeds.mjs', ['--only', '--feeds', 'http://127.0.0.1:1/rss', '--timeout', '500']],
    ['fetch-page.mjs', ['http://127.0.0.1:1/x', '--retries', '1', '--timeout', '500']],
  ];
  for (const [script, base] of collectors) {
    const argsFor = (spell) => [...base, '--out', spell];
    for (const spell of ['/dev/fd/3', '/proc/self/fd/3']) {
      const out = spawnSync('python3', [helper, fifo, process.execPath, join(SCRIPTS, script), JSON.stringify(argsFor(spell))], { encoding: 'utf8', timeout: 30_000 });
      assert.ok(out.stdout, 'the fixture must report a result for ' + script + ' ' + spell + ': ' + out.stderr);
      const result = JSON.parse(out.stdout);
      assert.notEqual(result.status, null, script + ' ' + spell + ': the tool HUNG on a readerless FIFO behind a descriptor'
        + ' spelling. The ENXIO exemption handed the path to a fallback open() that blocks for ever.');
      assert.equal(result.status, 2, script + ' ' + spell + ' must be REFUSED with exit 2 and the FIFO diagnostic, exactly as'
        + ' 7297425 refused /proc/self/fd/3. status ' + result.status + ', stderr ' + JSON.stringify((result.stderr || '').slice(0, 300)));
      assert.match(result.stderr, /pipe \(FIFO\)/,
        script + ' ' + spell + ': the refusal must name the FIFO. stderr ' + JSON.stringify((result.stderr || '').slice(0, 300)));
    }
  }
  assert.ok(statSync(fifo).isFIFO(), 'the refused FIFO must still be a FIFO');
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
    const doc = join(rn.out, 'hidden', 'briefing-' + RUN_DATE + spelling);
    writeFileSync(doc, refusedBriefing());
    chmodSync(join(rn.out, 'hidden'), 0o400);
    const r = run('update-state.mjs', updateArgs(rn));
    chmodSync(join(rn.out, 'hidden'), 0o755);
    assert.equal(r.status, 2, 'a refused briefing-' + RUN_DATE + spelling + ' in a listable-but-unsearchable directory must'
      + ' REFUSE (D-6, via the run-name arm). Measured at 6cf414a: .MD exited 0 and RECORDED the run while .md refused.'
      + ' status ' + r.status + ', stderr ' + JSON.stringify(r.stderr.slice(0, 300)));
    assert.doesNotMatch(r.stdout, /"command": "update"/, 'nothing may be recorded for ' + spelling);
  }
});
