// Fixes for the 2026-10-16 .. 2026-12-27 scheduled-run findings backlog.
// Each row names the finding it closes and pins the behaviour or contract text
// the finding asked for, so a later edit cannot silently undo it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SKILL_ROOT, readJson, runScript, tempDir, writeJson, writeText } from './helpers.mjs';
import { briefing, state } from './fixtures.mjs';
import { gateVerdict } from '../scripts/lib/sections.mjs';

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

// ---------------------------------------------------------------------------
// Batch 2 - coverage note disclosure contract
// ---------------------------------------------------------------------------

test('F6: the contract states the group Stale rows shape for a shared session', () => {
  const contract = doc('reference/output-contract.md');
  assert.match(contract, /when every row carries the same session[^.\n]{0,160}one group bullet/i,
    'the contract must state the group shape for a whole shared session');
  assert.match(contract, /per-row sentence only for a row that lags its peers/i,
    'and reserve a per-row sentence for a lagging row');
  assert.ok(!/Explain each one in the coverage note/.test(contract),
    'the old per-row rule must be gone');
});

test('F10/F18/F21/F25: every disclosure has a named label home', () => {
  const contract = doc('reference/output-contract.md');
  for (const label of ['Single-outlet:', 'Headline-only:', 'Sourcing gap:', 'Section depth:',
    'Not covered:', 'Coverage:', 'Other-language:', 'Stale rows:', 'Checks:', 'Placement:']) {
    assert.ok(contract.includes('`' + label + '`'), 'the contract must name the ' + label + ' label');
  }
  assert.match(contract, /`Coverage:`[^.\n]{0,180}(scope area|scope gap)/i,
    'Coverage: must have a slot for a declared scope gap');
  assert.match(contract, /`Not covered:`[^.\n]{0,180}expected story/i,
    'Not covered: must have a slot for an expected story absent in-window');
  assert.match(contract, /`Section depth:`[^.\n]{0,200}band/i,
    'Section depth: must have a slot for a section under its record band');
  assert.match(contract, /Any other disclosure[\s\S]{0,240}Additional notes[\s\S]{0,120}- Label: value/i,
    'any other disclosure must land in Additional notes as a - Label: value bullet');
});

test('F15: the variable part is plain Label: value bullets, not prose sentences', () => {
  const contract = doc('reference/output-contract.md');
  assert.match(contract, /variable part is one or two plain `- Label: value` bullets/i,
    'the variable part must be bullet-shaped like the fixed part');
  assert.ok(!/variable part is at most one or two short sentences|variable part is at most two sentences/i.test(contract),
    'the old sentence wording must be gone');
});

test('F19: headline-only disclosure covers any cited feed or link row with no description/body', () => {
  const contract = doc('reference/output-contract.md');
  assert.match(contract, /When the feed carries no description for any cited item[\s\S]{0,260}Headline-only:/i,
    'the contract must widen the headline-only disclosure beyond paywalled rows');
  assert.match(contract, /free and paywalled outlets alike|not only a paywalled/i,
    'the rule must say it is not only the paywalled case');
  const research = doc('reference/research-input.md');
  assert.ok(!/the paywalled case above\)/.test(research),
    'research-input.md must not frame the no-description case as paywalled-only');
});

test('F25: research-input sets the per-section record band the depth bullet reports', () => {
  const research = doc('reference/research-input.md');
  assert.match(research, /12-16 records/i, 'research-input.md must state the per-section record band');
  assert.match(research, /Section depth:/i, 'and point at the Section depth note bullet');
});

test('F26: fetch count has no fixed numeric band and reports the corpus split', () => {
  const contract = doc('reference/output-contract.md');
  assert.ok(!/20-30/.test(contract), 'the fixed 20-30 band number must be gone from the contract');
  assert.match(contract, /no fixed numeric band/i, 'the contract must say there is no fixed numeric band');
  assert.match(contract, /corpus split/i, 'the fetch count must report the corpus split');
  assert.match(contract, /Fetches: 23 URLs \/ 23 requests; corpus: 15 full \/ 11\s+feed \/ 0 link/i,
    'the example must show the corpus split in the same Fetches line');
});

test('F24 (recurrence): the contract gives a concise holiday/workload shape inside the 200 bound', () => {
  const contract = doc('reference/output-contract.md');
  assert.match(contract, /When a holiday or weekend explanation needs more room[\s\S]{0,220}(group|split)/i,
    'the contract must give concise guidance for long holiday explanations');
});

test('F34: Quiet: claims are cross-checked against the document actual quiet aspects', (t) => {
  const quietAspects = 'Global Business, Tech, Foreign affairs, Military, Social; China 商业, 科技, 外交, 军事, 社会';
  const good = briefing({ quietLine: '- Quiet: ' + quietAspects + '.' });
  assert.deepEqual(gateVerdict(good).filter((p) => p.kind.startsWith('coverage-note-quiet')), [],
    'a Quiet claim matching the document must pass');
  const wrong = briefing({ quietLine: '- Quiet: none.' });
  const problems = gateVerdict(wrong).filter((p) => p.kind === 'coverage-note-quiet-claim');
  assert.equal(problems.length, 1, 'a Quiet: none claim must be refused when an aspect is quiet');
  // both gates refuse the same contradiction
  const dir = tempDir(t);
  const mdPath = writeText(join(dir, 'briefing.md'), wrong);
  for (const gate of ['check-diversity.mjs', 'check-provenance.mjs']) {
    const res = runScript(gate, [mdPath]);
    assert.equal(res.status, 2, gate + ' must refuse the contradictory Quiet: bullet:\n' + res.stdout + res.stderr);
    assert.match(res.stderr, /Quiet:/, gate + ' refusal must name the Quiet claim');
  }
  const partial = briefing({ quietLine: '- Quiet: China 军事.' });
  assert.equal(gateVerdict(partial).filter((p) => p.kind === 'coverage-note-quiet-claim').length, 1,
    'a Quiet claim naming only a subset of the quiet aspects must be refused');
});

test('F34: Single-outlet claims are cross-checked against the gate computed advisories', (t) => {
  const base = briefing();
  const politics = base.split('\n').find((l) => l.startsWith('- **Synthetic global politics story 1**'));
  assert.ok(politics, 'fixture premise: the Politics story line is present');
  const extra = '- **Synthetic global politics story 2** - Synthetic summary sentence for the fixture.'
    + ' [src:Al Jazeera 2026-09-29 14:20](https://www.aljazeera.com/news/2026/9/29/example-two) #new [prov:full]';
  const withAdvisory = base.replace(politics, politics + '\n' + extra);
  // Fixture premise: the gate sees an advisory on Global/Politics.
  const res = runScript('check-diversity.mjs', [writeText(join(tempDir(t), 'b.md'), withAdvisory)]);
  assert.match(res.stdout, /Global\/Politics has 2 items all from Al Jazeera/,
    'fixture premise: the gate must print the Global/Politics advisory');
  const good = withAdvisory.replace(/- Quiet aspects: none\./, '- Single-outlet: Global Politics (both lines Al Jazeera).');
  assert.deepEqual(gateVerdict(good).filter((p) => p.kind === 'coverage-note-single-outlet-claim'), [],
    'a Single-outlet claim matching the gate advisories must pass');
  const wrong = withAdvisory.replace(/- Quiet aspects: none\./, '- Single-outlet: Global Economy (both lines BBC).');
  assert.equal(gateVerdict(wrong).filter((p) => p.kind === 'coverage-note-single-outlet-claim').length, 1,
    'a Single-outlet claim disagreeing with the gate advisories must be refused');
  const noneClaim = withAdvisory.replace(/- Quiet aspects: none\./, '- Single-outlet: none.');
  assert.equal(gateVerdict(noneClaim).filter((p) => p.kind === 'coverage-note-single-outlet-claim').length, 1,
    'a Single-outlet: none claim must be refused when the gate has an advisory');
});

test('F34: claim parsing ignores outlet names and reasons, and refuses an unreadable claim', () => {
  // An outlet whose name contains an aspect word (中国经济网 contains 经济) must
  // not be misread as a claimed aspect.
  let md = briefing();
  const cnrUrl = 'https://china.cnr.cn/news/sz/20260929/example-five.shtml';
  const ceUrl = 'https://www.ce.cn/example-six';
  const oldPol = md.split('\n').find((l) => l.startsWith('- **合成中国时政新闻 1**'));
  assert.ok(oldPol, 'fixture premise: the China 时政 line is present');
  const newPol = oldPol.replace('[src:央广网 2026-09-29 19:30](' + cnrUrl + ')',
    '[src:中国经济网 2026-09-29 19:30](' + ceUrl + ')');
  assert.notEqual(newPol, oldPol, 'fixture premise: the 时政 line now cites 中国经济网');
  const second = '- **合成中国时政新闻 2** - 合成摘要句。 [src:中国经济网 2026-09-29 19:40](' + ceUrl + ') #new [prov:full]';
  const plusSources = md.replace(oldPol, newPol + '\n' + second)
    .replace('- 央广网 - https://china.cnr.cn/news/sz/20260929/example-five.shtml',
      '- 央广网 - https://china.cnr.cn/news/sz/20260929/example-five.shtml\n- 中国经济网 - ' + ceUrl);
  const withClaim = plusSources.replace('- Quiet aspects: none.',
    '- Single-outlet: China 时政 (both lines 中国经济网).');
  assert.equal(gateVerdict(withClaim).filter((p) => p.kind === 'coverage-note-single-outlet-claim').length, 0,
    'the outlet name 中国经济网 must not be read as the 经济 aspect');

  // A reason after " - " that mentions non-quiet aspects is not part of the claim.
  const quietAspects = 'Global Business, Tech, Foreign affairs, Military, Social; China 商业, 科技, 外交, 军事, 社会';
  const withReason = briefing({ quietLine: '- Quiet: ' + quietAspects + ' - 经济与时政均有新闻。' });
  assert.equal(gateVerdict(withReason).filter((p) => p.kind === 'coverage-note-quiet-claim').length, 0,
    'reason text mentioning 经济/时政 must not be read as quiet claims');

  // A claim the parser cannot read is refused, not silently skipped.
  const unreadable = briefing({ quietLine: '- Quiet: something unclear.' });
  assert.equal(gateVerdict(unreadable).filter((p) => p.kind === 'coverage-note-quiet-claim').length, 1,
    'an unreadable Quiet: claim must be refused');
  const unreadableSingle = withClaim.replace('- Single-outlet: China 时政 (both lines 中国经济网).',
    '- Single-outlet: China.');
  assert.equal(gateVerdict(unreadableSingle).filter((p) => p.kind === 'coverage-note-single-outlet-claim').length, 1,
    'an unreadable Single-outlet: claim must be refused');

  // Each entry in a multi-entry Quiet bullet may carry its own " - reason".
  const multi = briefing({ quietLine: '- Quiet: ' + quietAspects
    + ' - per-aspect reasons; China 军事 - no military story.' })
    .replace('- Quiet: ' + quietAspects + ' - per-aspect reasons; China 军事 - no military story.',
      '- Quiet: Global Business - no business story; Global Tech - no tech story.'
      + '; Global Foreign affairs - no foreign story; Global Military - no military story'
      + '; Global Social - no social story; China 商业 - no business story'
      + '; China 科技 - no tech story; China 外交 - no foreign story'
      + '; China 军事 - no military story; China 社会 - no social story.');
  assert.equal(gateVerdict(multi).filter((p) => p.kind === 'coverage-note-quiet-claim').length, 0,
    'per-entry reasons in a multi-entry Quiet bullet must not drop later entries');
});
