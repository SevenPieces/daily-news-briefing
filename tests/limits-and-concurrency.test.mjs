// Two hardening cases that are testable in isolation: an update that must not
// overwrite a state another process created during its run, and the two ways a
// --run-start mark can break its promise.
//
// Not covered here: fetch-feeds' body cap on the fetch transport. The cap is
// checked against a DECLARED length before the body is read, but a loopback
// server cannot exercise it end to end - Node's fetch rejects a stub body under
// an over-cap length first, and curl's own maxBuffer bounds the fallback - so
// the check has no isolated reproduction yet. It is recorded as an untested area
// in the hardening report rather than pretended at here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readJson, runScript, tempDir, trackTempDir, writeJson } from './helpers.mjs';

test('an update refuses to overwrite a state another process created mid-run (i19)', async (t) => {
  const dir = tempDir(t);
  const statePath = join(dir, 'briefing-state.json');
  // Every entry is unique and the batch is large, so reading and validating the
  // index takes far longer than the competing process needs to start up and
  // write: the race is decided by the sizes, not by a sleep. (A short delay
  // against node's own startup was a race the competing write always lost, which
  // is why this test could pass whether or not the guard worked.)
  const items = [];
  for (let i = 0; i < 400000; i++) items.push({ title: 'Story ' + i, section: 'global', aspect: 'Economy', outlet: 'BBC', primaryUrl: 'https://e/' + i, flags: [], watch: false });
  const itemsPath = writeJson(join(dir, '.items.json'), items);
  assert.ok(!statSync(statePath, { throwIfNoEntry: false }), 'the state must not exist when update starts');

  const payload = JSON.stringify({ version: 2, lastBriefingAt: new Date(Date.now() - 5 * 3600000).toISOString(), lastBriefingDate: '2026-10-06', window: null, plannedWindow: null, items: [], watchlist: [] });
  const child = spawn(process.execPath, ['-e',
    'setTimeout(() => require("fs").writeFileSync(process.argv[1], process.argv[2]), 150)',
    statePath, payload], { stdio: 'ignore' });
  t.after(() => child.kill('SIGKILL'));

  const res = runScript('update-state.mjs', ['update', '--state', statePath, '--items', itemsPath, '--date', '2026-10-07'], { timeout: 120000 });
  // Regression: the guard was skipped when the file was absent at start, so a
  // state committed during the run was overwritten silently.
  assert.equal(res.status, 2, res.stdout + res.stderr);
  assert.match(res.stderr, /did not exist when this command started but does now/);
  assert.equal(readJson(statePath).items.length, 0, 'the competing state is left as it was');
});

test('the two marks the run-start promise can break are refused (i20)', (t) => {
  const dir = tempDir(t);
  const statePath = writeJson(join(dir, 'st.json'), { version: 2, lastBriefingAt: new Date(Date.now() - 5 * 3600000).toISOString(), items: [] });
  const before = readFileSync(statePath);
  const itemsPath = writeJson(join(dir, '.items.json'), []);

  // A directory is not a file: its mtime exists, so it used to be accepted.
  // A scratch directory is registered the same way tempDir() registers its own,
  // so the removal runs when this process ends even though the row that makes it
  // needs no t.after() hook (round 29, S40-3).
  const dirMark = trackTempDir(mkdtempSync(join(tmpdir(), 'dnb-mark-')));
  const asDir = runScript('update-state.mjs', ['plan', '--state', statePath, '--run-start', dirMark]);
  assert.equal(asDir.status, 2, asDir.stdout + asDir.stderr);
  assert.match(asDir.stderr, /is not a file/);

  // A mark in the future is a corrupt baseline waiting to happen: the next run
  // would compute a negative window and refuse until real time caught up.
  const future = join(dir, '.run-start-future');
  writeFileSync(future, '');
  const when = new Date(Date.now() + 2 * 3600000);
  utimesSync(future, when, when);
  const asFuture = runScript('update-state.mjs', ['update', '--state', statePath, '--items', itemsPath, '--run-start', future]);
  assert.equal(asFuture.status, 3, asFuture.stdout + asFuture.stderr);
  assert.match(asFuture.stderr, /ahead of this clock/);
  assert.deepEqual(readFileSync(statePath), before, 'a refused update writes nothing');
});
