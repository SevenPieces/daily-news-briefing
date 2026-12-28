// Fixes for the 2026-10-16 .. 2026-12-27 scheduled-run findings backlog.
// Each row names the finding it closes and pins the behaviour or contract text
// the finding asked for, so a later edit cannot silently undo it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { SKILL_ROOT, readJson, runScript, tempDir, writeJson, writeText } from './helpers.mjs';
import { briefing, state } from './fixtures.mjs';
import { distinctStoryTitles, gateVerdict } from '../scripts/lib/sections.mjs';
import { sanitizeMarketChange } from '../scripts/lib/markets.mjs';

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

// ---------------------------------------------------------------------------
// Batch 3 - research records and Top-story repeat contract
// ---------------------------------------------------------------------------

function researchRecord(over = {}) {
  return {
    section: 'global', aspect: 'Economy', headline: 'Synthetic headline one',
    sourceTitle: 'Synthetic headline one', outlet: 'BBC', primaryUrl: 'https://example.com/one',
    publishedAt: '2026-09-29 12:10', dateSource: 'datePublished', provenance: 'full',
    textLength: 1234, flags: ['new'], keyFacts: ['Synthetic fact one'], ...over,
  };
}

function runResearch(t, value) {
  return runScript('check-research.mjs', [writeJson(join(tempDir(t), 'report.json'), value)]);
}

test('F9: SKILL.md requires per-agent staging prefixes or subdirectories', () => {
  const skill = doc('SKILL.md');
  assert.match(skill, /per-agent prefix|namespaced by agent|its own subdirectory/i,
    'SKILL.md must require per-agent staging names');
  assert.match(skill, /(global-|global\/)[\s\S]{0,120}(china-|china\/)|(global-|global\/)[\s\S]{0,200}orch-/i,
    'SKILL.md must name the prefixes or subdirectories assigned to agents');
});

test('F11/F30: records files are final only after the report and are hash-frozen', () => {
  const skill = doc('SKILL.md');
  const research = doc('reference/research-input.md');
  assert.match(skill, /final only after the\s+agent has reported|only after the agent reports/i,
    'SKILL.md must say a records file is final only after the agent reports');
  assert.match(skill, /re-read|re-reads/i, 'SKILL.md must require re-reading before assembly');
  assert.match(research, /sha256/i, 'research-input.md must require a sha256 record hash');
  assert.match(research, /frozen|read-only/i, 'research-input.md must freeze the file after reporting');
  assert.match(research, /re-read|re-reads/i, 'research-input.md must require a re-read reconciliation');
});

test('F8: the contract and research schema define the exact Top-story aspect repeat', () => {
  const contract = doc('reference/output-contract.md');
  const research = doc('reference/research-input.md');
  assert.match(research, /\|\s*topAspect\s*\|[^|]*\|\s*when aspect is top|topAspect[\s\S]{0,120}target aspect/i,
    'research-input.md must document the topAspect field');
  assert.match(research, /Top stories repeat in their aspects/i,
    'research-input.md must state the repeat rule');
  assert.match(contract, /Every `## Top stories` line is\s+repeated in full under its own aspect heading/i,
    'the contract must state the exact repeat rule');
  assert.match(contract, /character for character except position/i,
    'the copy must match character for character except position');
  assert.match(contract, /second story line and never a second\s+distinct story/i,
    'the repeat is a story line, not a second distinct story');
  assert.match(contract, /Both gates refuse a Top story with no exact copy|refuse a Top story with no exact copy/i,
    'the gates must assert the repeat');
  assert.match(contract, /Watchlist lines are unchanged and are not aspect repeats/i,
    'Watchlist stays unchanged');
});

test('F8: gates refuse a Top story with no exact aspect copy or with a drifted copy', () => {
  const good = briefing();
  const topLine = good.split('\n').find((l) => l.startsWith('- **Synthetic top story number 1**'));
  assert.ok(topLine, 'fixture premise: the Top story line is present');
  assert.deepEqual(gateVerdict(good).filter((p) => p.kind.startsWith('top-story-')), [],
    'the repeated fixture must pass the top-repeat rule');
  const copyAt = good.indexOf(topLine, good.indexOf('## Global'));
  assert.ok(copyAt > 0, 'fixture premise: the Top story copy sits under Global');
  const missing = good.slice(0, copyAt) + good.slice(copyAt + topLine.length + 1);
  const notRepeated = gateVerdict(missing).filter((p) => p.kind === 'top-story-not-repeated');
  assert.equal(notRepeated.length, 1, 'a Top story with no aspect copy must be refused');
  const drifted = good.slice(0, copyAt) + topLine.replace('Synthetic summary sentence', 'A different summary')
    + good.slice(copyAt + topLine.length);
  const mismatched = gateVerdict(drifted).filter((p) => p.kind === 'top-story-repeat-mismatch');
  assert.equal(mismatched.length, 1, 'a same-headline copy whose text differs must be refused');
  assert.equal(distinctStoryTitles(good).size, distinctStoryTitles(missing).size,
    'the repeat must not change the distinct-stories figure');
});

test('F8: check-research requires and validates topAspect on aspect top records', (t) => {
  const top = { aspect: 'top', headline: 'Top headline one', sourceTitle: 'Top headline one' };
  const missing = runResearch(t, [researchRecord(top)]);
  assert.equal(missing.status, 1, 'a top record without topAspect must be refused');
  assert.match(missing.stdout, /topAspect: missing/);
  const wrong = runResearch(t, [researchRecord({ ...top, topAspect: '经济' })]);
  assert.equal(wrong.status, 1, 'a topAspect belonging to the other section must be refused');
  assert.match(wrong.stdout, /topAspect/);
  const good = runResearch(t, [researchRecord({ ...top, topAspect: 'Economy' })]);
  assert.equal(good.status, 0, good.stdout + good.stderr);
  assert.match(good.stdout, /RESEARCH: OK/);
});

test('F12/F33: Top-story language, China lead placement and one-line-per-event rule are stated', () => {
  const contract = doc('reference/output-contract.md');
  assert.match(contract, /Top story line is\s+written in the\s+language of its own section/i,
    'the contract must declare the Top-story language rule');
  assert.match(contract, /Global-scope line in English, a China-scope\s+line in Chinese/i,
    'and name both languages');
  assert.match(contract, /One event has at\s+most ONE Top line/i,
    'the contract must allow at most one Top line per event');
  assert.match(contract, /never\s+translated/i, 'a Top line is never translated');
});

test('F31/F24: the repeat resolves the dominant-story and quiet-marker contradictions', () => {
  const contract = doc('reference/output-contract.md');
  assert.match(contract, /a Top story's aspect is never quiet/i,
    'the contract must say a Top story aspect is never quiet');
  assert.match(contract, /one distinct story, two story lines/i,
    'a dominant Top story is one distinct story across its two lines');
  assert.match(contract, /quiet marker is only for an aspect with no story line at all/i,
    'the quiet marker stays only for an aspect with no story line');
});

test('F17: republication origin is a record field validated by check-research', (t) => {
  const research = doc('reference/research-input.md');
  const contract = doc('reference/output-contract.md');
  assert.match(research, /\|\s*originatingBody\s*\|/, 'research-input.md must define originatingBody');
  assert.match(contract, /originatingBody/, 'the contract must name the originatingBody record field');
  const same = runResearch(t, [researchRecord({ originatingBody: 'BBC' })]);
  assert.equal(same.status, 1, 'originatingBody equal to the outlet must be refused');
  assert.match(same.stdout, /originatingBody/);
  const good = runResearch(t, [researchRecord({ originatingBody: '新华社' })]);
  assert.equal(good.status, 0, good.stdout + good.stderr);
});

test('F4: alt same-event rule stated and cross-record alt title mismatch refused', (t) => {
  const contract = doc('reference/output-contract.md');
  const research = doc('reference/research-input.md');
  assert.match(contract, /alternate's .*title must name the same event|alternate.s own title must name the same event/i,
    'the contract must require the alt title to name the same event');
  assert.match(research, /do not record the alt|drop .*alt|thematic/i,
    'research-input.md must require dropping a thematic alt');
  const second = researchRecord({
    headline: 'Synthetic headline two', sourceTitle: 'Synthetic headline two',
    primaryUrl: 'https://example.com/two',
  });
  const wrongAlt = researchRecord({
    corroboratingOutlet: 'Al Jazeera', altUrl: 'https://example.com/two',
    altTitle: 'Some different event title', gateNote: 'altTitle read from the fetched alternate page',
  });
  const bad = runResearch(t, [wrongAlt, second]);
  assert.equal(bad.status, 1, 'an alt whose title disagrees with the page at that URL must be refused');
  assert.match(bad.stdout, /record 1\s+altTitle:/);
  const rightAlt = researchRecord({
    corroboratingOutlet: 'Al Jazeera', altUrl: 'https://example.com/two',
    altTitle: 'Synthetic headline two', gateNote: 'altTitle read from the fetched alternate page',
  });
  const ok = runResearch(t, [rightAlt, second]);
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  // An altTitle carrying the alternate page's trailing outlet suffix still
  // names the same page/event as the other record's bare sourceTitle.
  const suffixAlt = { ...rightAlt, altTitle: 'Synthetic headline two - Example News' };
  const okSuffix = runResearch(t, [suffixAlt, second]);
  assert.equal(okSuffix.status, 0, okSuffix.stdout + okSuffix.stderr);
});

test('F20: check-research warns when two records share a primaryUrl or a headline', (t) => {
  const a = researchRecord();
  const sameUrl = researchRecord({
    headline: 'Synthetic headline two', sourceTitle: 'Synthetic headline two',
  });
  const res = runResearch(t, [a, sameUrl]);
  assert.equal(res.status, 0, 'duplicate records are a warning, not a violation: ' + res.stdout);
  assert.match(res.stdout, /WARN[^\n]*share primaryUrl[^\n]*1[^\n]*2|WARN[^\n]*primaryUrl[^\n]*records 1 and 2/i,
    'a shared primaryUrl must warn naming both indices');
  assert.match(res.stdout, /WARN[^\n]*primaryUrl/i);
  const sameHeadline = researchRecord({ primaryUrl: 'https://example.com/two' });
  const dupHead = runResearch(t, [a, sameHeadline]);
  assert.equal(dupHead.status, 0, dupHead.stdout);
  assert.match(dupHead.stdout, /WARN[^\n]*headline/i,
    'an identical headline across records must warn naming both indices');
});

// ---------------------------------------------------------------------------
// Batch 4 - collector robustness
// ---------------------------------------------------------------------------

const RUNSTART = new Date('2026-12-27T09:00:00Z');
const AFTER = '2026-12-27T09:05:00Z';

function marketRow(over = {}) {
  return {
    id: 'ust10y', label: '10Y US Treasury', group: 'Bonds', region: 'global',
    source: 'yahoo', kind: 'yield', value: 4.2, changePct: 0.5, changeBp: 5,
    asOf: '2026-12-27T08:00:00Z', status: 'ok', ...over,
  };
}

function collectorFixture(t, { markets, feeds } = {}) {
  const dir = tempDir(t);
  const runStart = writeText(join(dir, '.run-start'), '');
  utimesSync(runStart, RUNSTART, RUNSTART);
  const marketsPath = writeJson(join(dir, '.markets.json'), markets ?? {
    generatedAt: AFTER, timezone: 'Asia/Shanghai', ok: 1, unavailable: 0, instruments: [marketRow()],
  });
  const feedsPath = writeJson(join(dir, '.feeds.json'), feeds ?? {
    generatedAt: AFTER, feeds: [{ url: 'https://feeds.bbci.co.uk/news/world/rss.xml', outlet: 'BBC', status: 'ok', count: 5, error: '' }],
    itemCount: 5,
  });
  return { dir, runStart, marketsPath, feedsPath };
}

test('F27: fetch-feeds sends the accepted curl-style User-Agent, not the 403-blocked product token', () => {
  const src = readFileSync(join(SKILL_ROOT, 'scripts', 'fetch-feeds.mjs'), 'utf8');
  assert.ok(!/X11; Linux x86_64\) daily-news-briefing/.test(src),
    'the product-token UA the Guardian 403s must be gone');
  assert.match(src, /const FEED_USER_AGENT = 'curl\/8\.5\.0'|const FEED_USER_AGENT = 'curl\/'|const FEED_USER_AGENT = 'curl/,
    'fetch-feeds must use the curl-style UA the Guardian accepts');
  assert.ok(!/const FEED_USER_AGENT = 'Mozilla/.test(src),
    'browser UAs are 403-blocked by the Guardian and must not be used');
  assert.match(src, /'User-Agent: ' \+ FEED_USER_AGENT/, 'curl must use the constant');
  assert.match(src, /'User-Agent': FEED_USER_AGENT/, 'fetch must use the constant');
});

test('F27/F23: SKILL names the collector freshness check and the missing-feed disclosure', () => {
  const skill = doc('SKILL.md');
  assert.match(skill, /scripts\/check-collectors\.mjs/, 'SKILL.md must name check-collectors.mjs');
  assert.match(skill, /feeds: .*ok; missing:/i, 'SKILL.md must show the feeds/missing line shape');
  assert.match(skill, /Sourcing gap:/, 'missing feeds must go to the Sourcing gap bullet');
  assert.match(skill, /generatedAt|predates/i, 'SKILL.md must say stale collector artifacts are refused');
});

test('F28/F29: SKILL defines the collector retry comparison rule', () => {
  const skill = doc('SKILL.md');
  assert.match(skill, /more non-discovery items|non-discovery items/i,
    'SKILL.md must define the comparison in terms of non-discovery items');
  assert.match(skill, /discovery-only[\s\S]{0,160}(tie|equal)/i,
    'discovery-only surfaces must be a tie');
  assert.match(skill, /snapshot|pass 1|pass1/i, 'SKILL.md must say pass 1 is snapshotted before retrying');
  assert.match(skill, /never let a worse retry[\s\S]{0,100}replace a better pass|never let[\s\S]{0,60}replace/i,
    'a worse retry must not silently replace a better pass');
});

test('F23: check-collectors refuses an artifact generated before the run start', (t) => {
  const f = collectorFixture(t);
  const ok = runScript('check-collectors.mjs', ['--run-start', f.runStart, '--markets', f.marketsPath, '--feeds', f.feedsPath]);
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /COLLECTORS: OK/);
  const staleMarkets = writeJson(join(f.dir, 'stale-markets.json'), {
    generatedAt: '2026-12-26T09:00:00Z', timezone: 'Asia/Shanghai', ok: 1, unavailable: 0,
    instruments: [marketRow()],
  });
  const stale = runScript('check-collectors.mjs', ['--run-start', f.runStart, '--markets', staleMarkets, '--feeds', f.feedsPath]);
  assert.equal(stale.status, 1, 'a stale artifact must be refused');
  assert.match(stale.stderr + stale.stdout, /stale artifact[^\n]*markets/i);
});

test('F32: market change sanitizer rejects absurd yield ticks and keeps sane rows', () => {
  const bad = sanitizeMarketChange({ kind: 'yield', value: 4.895, changePct: -49.71, changeBp: -483.9 });
  assert.equal(bad.changeRejected, true, 'the -483.9 bp bad tick must be rejected');
  assert.equal(bad.changeBp, null);
  assert.equal(bad.changePct, null);
  assert.match(bad.changeRejectedReason, /previous close|exceeds|reject/i);
  const sane = sanitizeMarketChange({ kind: 'yield', value: 4.2, changePct: 0.5, changeBp: 5 });
  assert.equal(sane.changeRejected, false, 'a sane yield tick must pass');
  assert.equal(sane.changePct, 0.5);
  assert.equal(sane.changeBp, 5);
  const badBpOnly = sanitizeMarketChange({ kind: 'yield', value: 4.2, changePct: null, changeBp: -483.9 });
  assert.equal(badBpOnly.changeRejected, true, 'a bad basis-point move alone must be rejected');
  const hugePct = sanitizeMarketChange({ kind: 'index', value: 100, changePct: 25 });
  assert.equal(hugePct.changeRejected, true, 'a |changePct| over 20% must be rejected');
});

test('F32: check-collectors fails a bad market row and reports stale rows as advisories', (t) => {
  const f = collectorFixture(t);
  const badMarkets = writeJson(join(f.dir, 'bad-markets.json'), {
    generatedAt: AFTER, timezone: 'Asia/Shanghai', ok: 1, unavailable: 0,
    instruments: [marketRow({ changePct: -49.71, changeBp: -483.9 })],
  });
  const bad = runScript('check-collectors.mjs', ['--run-start', f.runStart, '--markets', badMarkets, '--feeds', f.feedsPath]);
  assert.equal(bad.status, 1, 'an unsanitized bad market row must fail the check');
  assert.match(bad.stderr + bad.stdout, /bad market row[^\n]*10Y US Treasury/i);
  const staleRow = marketRow({ asOf: '2026-12-24T01:00:00Z' });
  const staleMarkets = writeJson(join(f.dir, 'stale-row-markets.json'), {
    generatedAt: AFTER, timezone: 'Asia/Shanghai', ok: 1, unavailable: 0,
    instruments: [staleRow, marketRow({ id: 'sp500', label: 'S&P 500', kind: 'index', value: 7000, changePct: 0.2, changeBp: null })]
      .map((r, i) => i === 1 ? { ...r, asOf: '2026-12-27T08:30:00Z' } : r),
  });
  const advisories = runScript('check-collectors.mjs', ['--run-start', f.runStart, '--markets', staleMarkets, '--feeds', f.feedsPath]);
  assert.equal(advisories.status, 0, 'a stale row is admissible and must not fail: ' + advisories.stdout + advisories.stderr);
  assert.match(advisories.stdout, /stale market row:[^\n]*10Y US Treasury/,
    'a stale row must be reported for the Stale rows: bullet');
});

test('F27: check-collectors reports feeds ok/missing so the gap is visible', (t) => {
  const f = collectorFixture(t, {
    feeds: {
      generatedAt: AFTER,
      feeds: [
        { url: 'https://feeds.bbci.co.uk/news/world/rss.xml', outlet: 'BBC', status: 'ok', count: 3, error: '' },
        { url: 'https://www.theguardian.com/world/rss', outlet: 'The Guardian', status: 'error', count: 0, error: 'HTTP 403' },
      ],
      itemCount: 3,
    },
  });
  const res = runScript('check-collectors.mjs', ['--run-start', f.runStart, '--markets', f.marketsPath, '--feeds', f.feedsPath]);
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /feeds: 1\/2 ok; missing: The Guardian/,
    'the collector check must name the missing outlet');
});

// ---------------------------------------------------------------------------
// Batch 5 - gate and renderer gaps
// ---------------------------------------------------------------------------

test('F13: Sources first-appearance order is stated as enforced and refused by the gates', (t) => {
  const contract = doc('reference/output-contract.md');
  assert.match(contract, /first-appearance order[\s\S]{0,200}(refus|enforc)/i,
    'the contract must state first-appearance order is enforced');
  const base = briefing();
  const lines = base.split('\n');
  const iAj = lines.findIndex((l) => l.startsWith('- Al Jazeera - '));
  const iGuardian = lines.findIndex((l) => l.startsWith('- The Guardian - '));
  assert.ok(iAj > 0 && iGuardian > 0, 'fixture premise: both Sources lines are present');
  [lines[iAj], lines[iGuardian]] = [lines[iGuardian], lines[iAj]];
  const wrong = lines.join('\n');
  const problems = gateVerdict(wrong).filter((p) => p.kind === 'sources-order');
  assert.equal(problems.length, 1, 'a misordered Sources list must be refused');
  assert.equal(problems[0].text, 'The Guardian');
  assert.equal(problems[0].expected, 'Al Jazeera');
  const mdPath = writeText(join(tempDir(t), 'order.md'), wrong);
  for (const gate of ['check-diversity.mjs', 'check-provenance.mjs']) {
    const res = runScript(gate, [mdPath]);
    assert.equal(res.status, 2, gate + ' must refuse a misordered Sources list:\n' + res.stdout + res.stderr);
    assert.match(res.stderr, /first-appearance order/i);
  }
});

function shanghaiMinute(ms) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(new Date(ms)).reduce((a, p) => (a[p.type] = p.value, a), {});
  return parts.year + '-' + parts.month + '-' + parts.day + ' ' + parts.hour + ':' + parts.minute;
}

test('F14: render-html recuts the deliverable generated stamp to the final write minute', (t) => {
  const contract = doc('reference/output-contract.md');
  assert.match(contract, /render-html[^\n]{0,160}(stamp|generated)|stamp[^\n]{0,160}render-html/i,
    'the contract must state render-html recuts the deliverable stamp');
  const dir = tempDir(t);
  const date = '2026-12-28';
  const mdPath = join(dir, 'briefing-' + date + '.md');
  const htmlPath = join(dir, 'briefing-' + date + '.html');
  writeText(mdPath, briefing({ date }));
  const before = shanghaiMinute(Date.now());
  const res = runScript('render-html.mjs', [mdPath, '--out', htmlPath]);
  const after = shanghaiMinute(Date.now());
  assert.equal(res.status, 0, res.stdout + res.stderr);
  const mdNow = readFileSync(mdPath, 'utf8');
  const html = readFileSync(htmlPath, 'utf8');
  const mdStamp = /^_Asia\/Shanghai - generated (\d{4}-\d{2}-\d{2} \d{2}:\d{2})/m.exec(mdNow);
  const htmlStamp = /<p class="meta">Asia\/Shanghai - generated (\d{4}-\d{2}-\d{2} \d{2}:\d{2})/.exec(html);
  assert.ok(mdStamp, 'the Markdown metadata line must carry a generated stamp');
  assert.ok(htmlStamp, 'the HTML metadata line must carry a generated stamp');
  assert.equal(mdStamp[1], htmlStamp[1], 'Markdown and HTML must carry the same recut stamp');
  assert.ok([before, after].includes(mdStamp[1]),
    'the deliverable stamp must be the final write minute, got ' + mdStamp[1] + ' (allowed ' + before + ' / ' + after + ')');
  assert.notEqual(mdStamp[1], date + ' 08:30', 'the stale source stamp must be replaced');
  // A preview render keeps the source stamp and does not rewrite the input.
  const previewMd = join(dir, 'preview.md');
  const previewHtml = join(dir, 'preview.html');
  writeText(previewMd, briefing({ date: '2026-09-10' }));
  const preview = runScript('render-html.mjs', [previewMd, '--out', previewHtml]);
  assert.equal(preview.status, 0, preview.stderr);
  assert.match(readFileSync(previewMd, 'utf8'), /generated 2026-09-10 08:30/);
  assert.match(readFileSync(previewHtml, 'utf8'), /generated 2026-09-10 08:30/);
});

test('F16: the Coverage note Additional-notes heading renders plain, with no count or nav entry', (t) => {
  const contract = doc('reference/output-contract.md');
  assert.match(contract, /Additional notes[\s\S]{0,300}(plain\s+sub-heading|not a collapsible|no\s+count)/i,
    'the contract must state the Additional-notes heading renders plain');
  const dir = tempDir(t);
  const mdPath = writeText(join(dir, 'notes.md'), briefing({ coverageSubheading: true }));
  const out = join(dir, 'notes.html');
  const res = runScript('render-html.mjs', [mdPath, '--out', out]);
  assert.equal(res.status, 0, res.stdout + res.stderr);
  const html = readFileSync(out, 'utf8');
  assert.match(html, /<h3 class="note-heading">Additional notes \/ 补充说明<\/h3>/,
    'Additional notes must render as a plain heading');
  assert.doesNotMatch(html, /<summary><span class="ah">Additional notes/,
    'Additional notes must not render as a collapsible aspect block');
  assert.doesNotMatch(html, /class="lvl3"[^>]*>Additional notes/,
    'Additional notes must not be a navigation entry');
  assert.equal((html.match(/<details class="aspect"/g) || []).length, 14,
    'only the fourteen contract aspects are collapsible blocks');
  assert.equal(JSON.parse(res.stdout).aspects, 14);
});

test('F22: check-diversity prints each section largest-outlet share and the contract states it', (t) => {
  const contract = doc('reference/output-contract.md');
  assert.match(contract, /largest[- ]outlet[^\n]{0,120}share|share[^\n]{0,120}largest[- ]outlet/i,
    'the contract must state the gate prints the largest-outlet share');
  const dir = tempDir(t);
  const { mdPath } = scenarioBriefing(dir);
  const res = runScript('check-diversity.mjs', [mdPath]);
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /^Global: 6 items, 3 distinct outlet\(s\): BBC, Al Jazeera, The Guardian \(largest Al Jazeera 3\/6, 50%\)$/m);
  assert.match(res.stdout, /^China: 3 items, 2 distinct outlet\(s\): 新华网, 央广网 \(largest 央广网 2\/3, 67%\)$/m);
});

function scenarioBriefing(dir) {
  const date = '2026-09-30';
  const mdPath = writeText(join(dir, 'briefing-' + date + '.md'), briefing({ date }));
  return { dir, date, mdPath };
}
