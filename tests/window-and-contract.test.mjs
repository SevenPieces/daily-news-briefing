// Documentation-to-behaviour consistency for the coverage window (F1).
//
// The window is bounded by two briefing start instants, and the documents that
// describe it have disagreed with the code before: SKILL.md said "to now" while
// the state schema said the stored baseline was the coverage end, and both were
// read by runs as "to the moment the artifact was generated". These tests read
// the documents that make the claim and run the commands that must honour it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { SKILL_ROOT, jsonOf, runScript, tempDir, writeJson, writeText } from './helpers.mjs';
import { state } from './fixtures.mjs';

const doc = (rel) => readFileSync(join(SKILL_ROOT, rel), 'utf8');
const MINUTE = 60000;

test('the window rule names the briefing start, and no document still ends it at "now" (F1)', () => {
  const skill = doc('SKILL.md');
  const schema = doc('reference/state-schema.md');
  // Regression: "from its timestamp to now" is what made the window's end the
  // plan invocation, so consecutive briefings measured to different events.
  assert.ok(!/from its timestamp to now/.test(skill),
    'SKILL.md must not end the window at the plan invocation');
  // The first fix left three other "to now" clauses in place - SKILL.md's
  // header shapes and quality gate, and README's usage paragraph - so the
  // normative sentence was right and the surrounding prose still described the
  // old rule. The check is the shared phrasing, not one audit's exact string.
  for (const [name, text] of [['SKILL.md', skill], ['README.md', doc('README.md')], ['reference/state-schema.md', schema]]) {
    assert.ok(!/briefing to now|timestamp to now/.test(text),
      name + ' must not describe the window as running to now');
  }
  assert.match(skill, /the instant the briefing\s+started/,
    'SKILL.md must say the window ends at the briefing start');
  assert.match(schema, /run start mark/,
    'the schema must name the run start mark as the coverage end');
  // The fallback order is the mark before the clock: a document that puts the
  // clock first describes the drift this change removed.
  assert.match(schema, /otherwise from `--run-start`, otherwise from its own clock/,
    'the schema must put the run start mark ahead of the command clock');
  // Both commands must be shown carrying the mark, or a run that follows the
  // text literally gets the clock-bounded window the rule forbids.
  const invocations = skill.match(/update-state\.mjs"? (plan|update)[^\n]*/g) || [];
  assert.ok(invocations.length >= 2, 'SKILL.md should invoke plan and update: ' + invocations.length);
  for (const inv of invocations) {
    assert.match(inv, /--run-start/, 'every documented invocation must carry the run start mark: ' + inv);
  }
});

test('both commands accept --run-start, and it is what bounds the window (F1)', (t) => {
  const dir = tempDir(t);
  const statePath = writeJson(join(dir, 'st.json'), state({
    lastBriefingAt: new Date(Date.now() - 20 * 3600000).toISOString(),
  }));
  const started = new Date(Math.round(Date.now() - 11 * MINUTE - 250));
  const runStart = join(dir, '.run-start');
  writeText(runStart, '');
  utimesSync(runStart, started, started);

  const planned = runScript('update-state.mjs', ['plan', '--state', statePath, '--run-start', runStart]);
  assert.equal(planned.status, 0, planned.stderr);
  const announced = jsonOf(planned.stdout).window;
  assert.equal(new Date(announced.until).getTime(), started.getTime());

  const itemsPath = writeJson(join(dir, '.items.json'), []);
  const updated = runScript('update-state.mjs', ['update', '--state', statePath, '--items', itemsPath, '--run-start', runStart]);
  assert.equal(updated.status, 0, updated.stderr);
  // The next window starts where this briefing started, so the endpoint is
  // comparable between days whatever the run's generation time was.
  assert.equal(new Date(JSON.parse(readFileSync(statePath, 'utf8')).lastBriefingAt).getTime(), started.getTime());
});

test('a run start mark is read at one millisecond, so header and state agree exactly (F1)', (t) => {
  const dir = tempDir(t);
  const statePath = writeJson(join(dir, 'st.json'), state({
    lastBriefingAt: new Date(Date.now() - 30 * 3600000).toISOString(),
  }));
  // A mark whose mtime cannot be represented exactly as a float of
  // milliseconds: two reads that truncate the float disagree by 1 ms, which is
  // enough to make the announced end and the stored baseline differ.
  const started = new Date(Math.round(Date.now() - 7 * MINUTE) + 0.7);
  const runStart = join(dir, '.run-start');
  writeText(runStart, '');
  utimesSync(runStart, started, started);

  const announced = jsonOf(runScript('update-state.mjs', ['plan', '--state', statePath, '--run-start', runStart]).stdout).window;
  const itemsPath = writeJson(join(dir, '.items.json'), []);
  const updated = runScript('update-state.mjs', ['update', '--state', statePath, '--items', itemsPath, '--run-start', runStart]);
  assert.equal(updated.status, 0, updated.stderr);
  assert.equal(jsonOf(updated.stdout).lastBriefingAt, announced.until,
    'the stored baseline is the announced end to the millisecond');
});
