// Fixes for the 2026-10-16 .. 2026-12-27 scheduled-run findings backlog.
// Each row names the finding it closes and pins the behaviour or contract text
// the finding asked for, so a later edit cannot silently undo it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SKILL_ROOT, jsonOf, readJson, runScript, tempDir, writeJson } from './helpers.mjs';
import { state } from './fixtures.mjs';

const doc = (rel) => readFileSync(join(SKILL_ROOT, rel), 'utf8');
const HOUR = 3600000;
const agoHours = (h) => new Date(Date.now() - h * HOUR).toISOString();
const item = (title) => ({
  title, section: 'global', aspect: 'economy', outlet: 'EXAMPLE',
  primaryUrl: 'https://example.com/' + encodeURIComponent(title), flags: [], watch: false,
});

// ---------------------------------------------------------------------------
// Batch 1 - state and ledger documentation truth
// ---------------------------------------------------------------------------

test('F1: state-schema.md states the implemented within-batch dedup rule', () => {
  const s = doc('reference/state-schema.md');
  assert.ok(!/incoming batch is never compared with itself/.test(s),
    'the obsolete "never compared with itself" sentence must be gone');
  assert.match(s, /entries this\s+same batch has already appended|this\s+same batch has already appended/i,
    'the document must say an entry is compared with entries this batch already appended');
  assert.match(s, /one entry per distinct story per run/i,
    'items must be described as one entry per distinct story per run');
});

test('F2: the duplicate notice names both the held index and the same batch', (t) => {
  const dir = tempDir(t);
  const date = '2026-09-30';
  const statePath = writeJson(join(dir, 'st.json'), Object.assign(state({ lastBriefingAt: agoHours(5) }), {
    items: [], lastBriefingDate: date,
  }));
  // The same title twice inside one batch: first is appended, second is a
  // same-batch duplicate.
  const itemsPath = writeJson(join(dir, '.items.json'), [item('Twice'), item('Twice')]);
  const res = runScript('update-state.mjs', ['update', '--state', statePath, '--items', itemsPath, '--date', date], { cwd: dir });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stderr, /already held for 2026-09-30, or already appended from this batch/,
    'the notice must name both duplicate homes: ' + res.stderr);
  const st = readJson(statePath);
  assert.equal(st.items.filter((i) => i.title === 'Twice').length, 1,
    'the repeated line must be stored once');
});

test('F3: research-input.md documents the failures[] and per-agent entry shapes', () => {
  const research = doc('reference/research-input.md');
  assert.match(research, /per-agent list entry is\s+`\{\s*"url": "\.\.\.", "attempts": N \}`/,
    'the per-agent entry shape {url, attempts} must be stated');
  assert.match(research, /`failures\[\]` entry is\s+`\{ "url": "\.\.\.", "kind": "article" \| "probe", "status":/,
    'the failures[] entry shape must be stated');
  assert.match(research, /A failed fetch's status lives on its\s+`failures\[\]` entry, not on the per-agent list entry/,
    'the status belongs to failures[], not the per-agent list');
});

test('F5: blockedWireResolutions is restricted to blocked-wire canonical resolutions', () => {
  const research = doc('reference/research-input.md');
  const contract = doc('reference/output-contract.md');
  assert.match(research, /`blockedWireResolutions` is for blocked-wire canonical URL\s+resolutions only/,
    'research-input.md must limit blockedWireResolutions to wire canonical resolutions');
  assert.match(research, /publisher page blocked by 401, 402 or 403[\s\S]{0,200}blockedPublisherPages/,
    'publisher blocks need their own home (blockedPublisherPages)');
  assert.match(contract, /A publisher page blocked by 401\/402\/403 is not a blocked-wire resolution/,
    'the output contract must say publisher blocks are not blocked-wire resolutions');
});

test('F7: run-level gate notes state extra keys are permitted and name blockedPublisherPages', () => {
  const research = doc('reference/research-input.md');
  assert.match(research, /extra keys in the run-level gate notes are permitted and\s+ignored/i,
    'research-input.md must permit extra gate-note keys');
  assert.match(research, /`blockedPublisherPages`/,
    'blockedPublisherPages must be a documented sanctioned key');
});

test('F35: the coverage-note fetch count is the ledger distinctUrlsFetched, non-article pages included', () => {
  const contract = doc('reference/output-contract.md');
  const research = doc('reference/research-input.md');
  assert.match(contract, /It is the ledger's\s+`distinctUrlsFetched` figure copied verbatim/i,
    'the note count must be the ledger figure verbatim');
  assert.match(contract, /including any non-article page listed under\s+`nonArticlePageFetches`/i,
    'the contract must say the figure includes non-article pages');
  assert.match(research, /`distinctUrlsFetched` includes any non-article page listed in\s+`nonArticlePageFetches`/i,
    'research-input.md must state the same inclusion');
  assert.ok(!/Discovery index and section pages are not article-page fetches, and neither/.test(contract),
    'the old no-count sentence must be gone');
  // No document may keep the old article-page-only definition of the count.
  assert.ok(!/how many distinct \*\*article-page\*\* URLs/.test(contract),
    'the contract must not call the count article-page-only');
  assert.ok(!/every article-page URL the run fetched/.test(research),
    'research-input.md must not call the ledger article-page-only');
  assert.ok(!/every article-page fetch is counted|article-page fetch count|Count\s+article-page fetches/.test(doc('SKILL.md')),
    'SKILL.md must not call the count article-page-only');
  assert.ok(!/every article-page URL the run fetched/.test(doc('README.md')),
    'README must not call the ledger article-page-only');
});

test('F11 (10-20 recurrence): Step 7 delete ends the documented repair window', () => {
  const skill = doc('SKILL.md');
  assert.match(skill, /Step 7's delete ends the repair window[\s\S]{0,240}report it rather than re-planning/i,
    'SKILL.md must state that after Step 7 cleanup there is no sanctioned replay');
});
