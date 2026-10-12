// Regression tests for the Batch 1 documentation-coherence rulings of the
// 2026-10-11 hardening run (F1a, F3-F9, F11-F18, F22-F24, F27, F29, F33, F34).
//
// Every test here asserts the PROPERTY its ruling requires, not a sentence the
// test designer invented: where the ruling names a required string or path, the
// string is asserted; where it names a required outcome, the outcome is
// asserted, and where the ruling is countable the assertion is paired with the
// script that computes it.
//
// These tests are written to FAIL on 554bbad, the revision the batch starts
// from, and to PASS once the Batch 1 documents carry the ruling. A test that
// passed on 554bbad was testing behaviour the defect did not touch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { SKILL_ROOT, readText, runScript, tempDir, writeText } from './helpers.mjs';

const doc = (rel) => readFileSync(join(SKILL_ROOT, rel), 'utf8');

/** The region of SKILL.md that one numbered step governs, up to the next step. */
function skillRegion(heading, nextHeading) {
  const text = doc('SKILL.md');
  const start = text.indexOf(heading);
  assert.ok(start >= 0, 'SKILL.md no longer carries the heading ' + heading);
  const end = nextHeading ? text.indexOf(nextHeading, start + heading.length) : -1;
  return text.slice(start, end > start ? end : undefined);
}

const STEP1 = skillRegion('### Step 1', '### Step 2');
const STEP2 = skillRegion('### Step 2', '### Step 3');
const STEP7 = skillRegion('### Step 7', '## 5. Output contract');

// ---------------------------------------------------------------------------
// F1a / F29 - the "omitted" reading is gone and the three statements agree.
// ---------------------------------------------------------------------------

test('no document tells a run to omit a quiet aspect (F1a)', () => {
  const skill = doc('SKILL.md');
  const contract = doc('reference/output-contract.md');
  // The exact sentence that let an aspect vanish, and the general shape of it:
  // "omitted" within a short reach of "quiet" is the reading F1a deletes. 14 of
  // 31 delivered briefings omitted a declared heading, 4 of them in silence.
  assert.ok(!/aspect with no real news is omitted/i.test(skill),
    'SKILL.md still tells a run to omit an aspect with no real news');
  const pair = new RegExp('quiet[^.\n]{0,120}?(?<!never )omit|(?<!never )omit[^.\n]{0,120}?quiet', 'i');
  for (const entry of [['SKILL.md', skill], ['reference/output-contract.md', contract]]) {
    const m = pair.exec(entry[1]);
    assert.ok(!m, entry[0] + ' still reads a quiet aspect as omitted: ' + (m && m[0]));
  }
});

test('all three quiet-aspect statements say the heading is rendered (F1a)', () => {
  const skill = doc('SKILL.md');
  const contract = doc('reference/output-contract.md');
  // Rule 7, the Volume row and the contract paragraph must state the same
  // outcome; the renderer's own test already proves a quiet aspect renders.
  assert.match(skill, /heading is rendered[^.]{0,120}?\bquiet\b|\bquiet\b[^.]{0,120}?heading is rendered/i,
    'SKILL.md rule 7 must say a quiet aspect heading is rendered');
  assert.match(skill, /\bquiet aspect\b[^.\n]*\bnever omitted\b/i,
    'SKILL.md Volume row must keep saying a quiet aspect is never omitted');
  assert.match(contract, /quiet aspect carries no stories[\s\S]{0,200}?heading is followed by the marker/i,
    'the output contract must keep the heading-plus-marker outcome');
  assert.ok(skill.indexOf('(quiet - no significant news today)') >= 0
    && skill.indexOf('(无重大新闻)') >= 0,
    'SKILL.md must keep both quiet markers');
});

test('the quiet-aspect guard matches the real text, not a sentence no document carries (F29)', () => {
  const skill = doc('SKILL.md');
  // The 2026-10-07 guard asserted !/empty aspects are omitted/, which no
  // revision ever said, so it passed while rule 7 still read "is omitted and
  // noted as quiet". This is the assertion that would have caught F1.
  assert.ok(!/aspect with no real news is omitted/.test(skill),
    'SKILL.md rule 7 must not tell a run to omit a quiet aspect');
  const pair = new RegExp('quiet[^.\n]{0,120}?(?<!never )omit|(?<!never )omit[^.\n]{0,120}?quiet', 'i');
  const m = pair.exec(skill);
  assert.ok(!m, 'SKILL.md must not pair "quiet" with "omitted": ' + (m && m[0]));
  const contract = doc('reference/output-contract.md');
  const c = pair.exec(contract);
  assert.ok(!c, 'the output contract must not pair "quiet" with "omitted": ' + (c && c[0]));
});

// ---------------------------------------------------------------------------
// F3 - sweep after the final write, and a Step 1 dirty-directory preflight.
// ---------------------------------------------------------------------------

test('Step 1 preflights a working directory already dirty from an earlier run (F3)', () => {
  // The property is that the leftovers are NAMED, not inherited in silence: a
  // second run that inherits a .staging or a half-written artifact reads as
  // this run's own output.
  const dirty = /(\bdirty\b|already (?:present|there)|left ?over|left behind|stale)/i.test(STEP1);
  const earlier = /(earlier|previous|prior|last) run/i.test(STEP1);
  const named = /(report|name|list|print|say which|naming)/i.test(STEP1);
  assert.ok(dirty && earlier && named,
    'Step 1 must contain a preflight naming files left by an earlier run; Step 1 reads:\n' + STEP1.slice(0, 1200));
});

test('the sweep is stated to run after the run final write, not mid-step (F3)', () => {
  // The order the ruling binds: write everything (the run report included) ->
  // sweep -> delete staging. The test asserts the stated order, because the
  // order is the ruling.
  const written = /\b(write|writes|written|writing)[^.]{0,200}?\bsweep\b/i.test(STEP7);
  const ordered = /\bsweep\b[^.]{0,200}?\b(after|then|once|only after)\b/i.test(STEP7)
    || /\b(after|then|once|only after)\b[^.]{0,200}?\bsweep\b/i.test(STEP7);
  assert.ok(written || ordered,
    'Step 7 must state that the sweep follows the run final write; Step 7 reads:\n' + STEP7.slice(0, 1400));
});

// ---------------------------------------------------------------------------
// F4 - the run report's permitted home.
// ---------------------------------------------------------------------------

test('the run report has one named permitted home, .run-report.md (F4)', () => {
  const skill = doc('SKILL.md');
  const contract = doc('reference/output-contract.md');
  for (const entry of [['SKILL.md', skill], ['reference/output-contract.md', contract]]) {
    assert.ok(entry[1].indexOf('.run-report.md') >= 0,
      entry[0] + ' must name the run report home, .run-report.md');
  }
  assert.match(contract, /\|\s*`?\.run-report\.md`?\s*\|/,
    'the output contract file table must carry a .run-report.md row');
  assert.match(skill, /scratch[\s\S]{0,160}\$STAGE/i,
    'SKILL.md must keep scratch in STAGE while the report lives in OUT');
  assert.match(skill, /\.run-report\.md[^.\n]{0,140}(never a deliverable|not a deliverable)/i,
    'SKILL.md must say the run report is not a deliverable');
});

// ---------------------------------------------------------------------------
// F5 - the China-source rule.
// ---------------------------------------------------------------------------

test('the China-source rule allows the publisher own page and names the other-language case (F5)', () => {
  const skill = doc('SKILL.md');
  const contract = doc('reference/output-contract.md');
  assert.match(skill, /publisher'?s own page/i,
    'Step 5 must allow a China line written from the publisher own page');
  assert.match(skill, /foreign-language edition/i,
    'Step 5 must forbid a Chinese outlet foreign-language edition');
  const rule = /China line[\s\S]{0,240}?publisher'?s own page/i.test(contract)
    || /publisher'?s own page[\s\S]{0,300}?foreign-language edition/i.test(contract);
  assert.ok(rule,
    'the output contract China-source rule must state the same allowance Step 5 does');
  const otherLanguage = /another language|other language|only in-window page[^.]{0,140}language/i;
  assert.ok(otherLanguage.test(skill) || otherLanguage.test(contract),
    'the rule must say what to do when the only in-window page is another language');
  const disclose = /(other language|another language)[\s\S]{0,240}?(disclose|coverage note)/i;
  assert.ok(disclose.test(skill) || disclose.test(contract),
    'and it must say the other-language citation is disclosed in the coverage note');
});

// ---------------------------------------------------------------------------
// F6 - rendered local time beats a contradicting structured offset.
// ---------------------------------------------------------------------------

test('the rendered local time wins a disagreement with the structured offset (F6)', () => {
  const research = doc('reference/research-input.md');
  const sources = doc('reference/sources.md');
  const rendered = /rendered local|page'?s own rendered|rendered time/i;
  assert.ok(rendered.test(research) || rendered.test(sources),
    'a document must name the rendered local time as the page own time');
  const precedence = /render[^.]{0,200}?wins|wins[^.]{0,200}?render/i;
  assert.ok(precedence.test(research) || precedence.test(sources),
    'the precedence rule must say the rendered local time wins');
  const disclosure = /(disagree|conflict|differ)[\s\S]{0,240}?(gateNote|gate note|page-versus-RSS|page versus RSS)/i
    .test(research) || /(disagree|conflict|differ)[\s\S]{0,240}?(gateNote|gate note|coverage note)/i.test(sources);
  assert.ok(disclosure,
    'the disagreement must be recorded in gateNote and in the run-level page-versus-RSS notes');
});

// ---------------------------------------------------------------------------
// F7 / F22 - a fetch target is an actual link; the canonical rule covers alts.
// ---------------------------------------------------------------------------

test('a URL constructed from a headline or slug is never a fetch target (F7)', () => {
  const skill = doc('SKILL.md');
  const research = doc('reference/research-input.md');
  assert.match(skill, /(never|not|forbid|refuse)[^.\n]{0,160}(construct|invent|guess|build)[^.\n]{0,120}(headline|slug|pattern)/i,
    'SKILL.md must forbid a fetch target constructed from a headline, slug or pattern');
  assert.match(skill, /(actual link|discovery surface'?s own link|feed item'?s own link|link on a page)/i,
    'SKILL.md must say a fetch target is a discovery surface actual link');
  assert.match(research, /primaryUrl[^\n]{0,260}(actual link|constructed|headline or slug)/i,
    'research-input.md primaryUrl row must carry the same rule');
});

test('the canonical-URL rule covers alternates (F22)', () => {
  const research = doc('reference/research-input.md');
  assert.match(research, /alt[Uu]rl[^\n]{0,240}(canonical|own canonical|actually fetched)/i,
    'research-input.md must extend the canonical-URL rule to an alt own page URL');
  assert.match(research, /\[alt:\][^\n]{0,240}canonical|canonical[^\n]{0,240}\[alt:\]/i,
    'the alt URL is its own canonical page URL');
});

// ---------------------------------------------------------------------------
// F8 - an unfetchable alternate from the outlet own in-window RSS title.
// ---------------------------------------------------------------------------

test('an unfetchable alternate may be carried from the outlet own in-window RSS title (F8)', () => {
  const research = doc('reference/research-input.md');
  assert.match(research, /(unfetchable|not fetchable|cannot be fetched|blocked)[\s\S]{0,240}?(RSS|feed) title/i,
    'research-input.md must allow an unfetchable alternate from the outlet own feed title');
  assert.match(research, /altTitle[\s\S]{0,240}?(feed title|RSS title)/i,
    'the feed title must be recorded in altTitle');
  assert.match(research, /gateNote[\s\S]{0,240}?(feed title|RSS title|name the source)/i,
    'the source must be named in gateNote');
  assert.match(research, /(unverified)[\s\S]{0,240}?(no fetchable primary|when no fetchable)/i,
    'unverified stays for the no-fetchable-primary case only');
});

// ---------------------------------------------------------------------------
// F9 - one uniform fetch-count rule.
// ---------------------------------------------------------------------------

test('no document keeps the two threshold phrases the uniform rule replaces (F9)', () => {
  const rels = ['SKILL.md', 'reference/output-contract.md', 'reference/research-input.md', 'README.md'];
  for (const rel of rels) {
    const text = doc(rel);
    assert.ok(!/near the top of the band/i.test(text), rel + ' still says near the top of the band');
    assert.ok(!/further justification is owed/i.test(text), rel + ' still carries the far-above exemption');
    assert.ok(!/far above the band/i.test(text), rel + ' still says far above the band');
  }
});

test('the fetch-count rule is threshold-free: the band guides, the number discloses (F9)', () => {
  const contract = doc('reference/output-contract.md');
  // F9 amended 2026-10-11: the band is guidance only and never caps coverage,
  // the note always states the count as N URLs / M requests, and NO
  // justification is owed at any count - the number itself is the disclosure.
  // The superseded reading required a reason above 30, which was the same
  // band-versus-action defect the finding complained about.
  assert.match(contract, /(band|guidance|target)[^.\n]{0,200}(never caps|does not cap|never limits|never caps coverage)/i,
    'the contract must state that the guidance band never caps coverage');
  assert.match(contract, /N URLs \/ M requests/,
    'the note must always state the count as N URLs / M requests');
  assert.match(contract, /number( alone)? is the\s+disclosure/i,
    'the count itself must be stated to be the disclosure');
  assert.match(contract, /no justification is owed at any count|no justification[^.\n]{0,80}(any count|is owed)/i,
    'no justification may be owed at any count');
  // The absent half: every threshold clause the amendment deletes. Any one of
  // these surviving keeps a threshold in force.
  const banned = [
    /near the top of the band/i,
    /far above the band/i,
    /further justification is owed/i,
    /\b(above|exceeds|over|more than)\b[^.\n]{0,20}30\b/i,
  ];
  for (const re of banned) {
    const m = re.exec(contract);
    assert.ok(!m, 'the contract must carry no numeric threshold clause, found: ' + (m && m[0]));
  }
});

// ---------------------------------------------------------------------------
// F11 - the repair seed survives the whole run.
// ---------------------------------------------------------------------------

test('the repair seed ordering and its already-deleted case are stated (F11)', () => {
  const skill = doc('SKILL.md');
  assert.ok(skill.indexOf('.state-seed.json') >= 0,
    'SKILL.md must name the second seed copy, OUT/.state-seed.json');
  assert.match(skill, /(seed|staging)[\s\S]{0,300}?(after|until)[\s\S]{0,160}?deliver[\s\S]{0,160}?sweep/i,
    'SKILL.md must state the seed survives until the delivery is presented and the sweep has run');
  assert.match(skill, /(fresh|new)\s+`?plan`?[^.\n]{0,160}(not the sanctioned|not sanctioned|no longer the sanctioned)/i,
    'SKILL.md must rule out a fresh plan from the closed baseline as the repair');
  assert.match(skill, /seed copy in[^.\n]{0,80}\$OUT/i,
    'and must name the OUT seed copy as the sanctioned repair');
});

test('the seed delete is ordered after the sweep it must outlive (F11)', () => {
  // The ordering is text, so it is asserted as text: the seed removal is not a
  // mid-step cleanup while the sweep has not yet run.
  assert.match(STEP7, /(\bsweep\b[\s\S]{0,400}?\bseed\b)|(\bseed\b[\s\S]{0,400}?\bsweep\b)/i,
    'Step 7 must tie the seed removal to the sweep order; Step 7 reads:\n' + STEP7.slice(0, 1200));
});

// ---------------------------------------------------------------------------
// F12 - the reused-URL rule governs the record.
// ---------------------------------------------------------------------------

test('the reused-URL rule governs the record, and an alt case has a home (F12)', () => {
  const research = doc('reference/research-input.md');
  assert.match(research, /reused URL[\s\S]{0,400}?\balt\b|\balt\b[\s\S]{0,400}?reused URL/i,
    'research-input.md must state that the reused-URL rule governs the record, not an alt');
  assert.match(research, /alt[^\n]{0,260}(pageVsRss|page-versus-RSS)|pageVsRss[^\n]{0,260}alt/i,
    'an alt reused-URL case must be recorded in the ledger gates.pageVsRss');
  assert.match(research, /pageVsRss[\s\S]{0,260}?(coverage note|variable part)/i,
    'and disclosed in the coverage note variable part');
});

// ---------------------------------------------------------------------------
// F13 (text half) - the volume band is defined and its overage has a consequence.
// ---------------------------------------------------------------------------

test('distinct stories is defined and the overage consequence is stated (F13)', () => {
  const skill = doc('SKILL.md');
  const contract = doc('reference/output-contract.md');
  const defined = [skill, contract].some((t) =>
    /distinct[\s\S]{0,200}?(unique|one story|do not count|does not count|defined as|means)/i.test(t));
  assert.ok(defined,
    'the documents must define distinct stories the way the gate will compute it');
  assert.match(skill, /distinct stor(?:y|ies)[^.\n]{0,240}(does not count|do not count|not count)/i,
    'the definition must say a Watchlist entry is not counted (SKILL.md)');
  assert.match(skill, /\b(above|exceeds|over|more than)\b[^.\n]{0,20}25\b[\s\S]{0,240}?(reason|state the figure|say why)/i,
    'SKILL.md must state the consequence of a run above 25 distinct stories');
});

// ---------------------------------------------------------------------------
// F14 (text half) - the Coverage-note shape.
// ---------------------------------------------------------------------------

test('the coverage-note shape is required and bounded (F14)', () => {
  const contract = doc('reference/output-contract.md');
  assert.ok(!/for notes that read better in Chinese/i.test(contract),
    'the note rationale must not be tied to language');
  assert.match(contract, /no note line[^.\n]{0,80}200 characters|exceed[^.\n]{0,80}200 characters|longer than 200 characters/i,
    'no coverage-note line may exceed 200 characters');
  assert.match(contract, /variable part is at most (one or )?two sentences|at most two short sentences/i,
    'the variable part is at most two sentences');
  assert.match(contract, /- \*{0,2}Label: value\*{0,2}(\s|`)/,
    'the fixed part is plain "- Label: value" bullets');
  assert.match(contract, /label with a number carries the meaning alone|label-with-number|countable items use the label-with-number shape/i,
    'countable items use the label-with-number shape');
});

// ---------------------------------------------------------------------------
// F15 - the marker-and-indent form is positively stated.
// ---------------------------------------------------------------------------

test('the coverage note is plain bullets, never bold and never a flush paragraph (F15)', () => {
  const contract = doc('reference/output-contract.md');
  assert.match(contract, /never bold|not bold/i, 'the note bullets must be stated never bold');
  assert.match(contract, /never a (flush )?paragraph|not a (flush )?paragraph|never prose/i,
    'the note must be stated never a flush paragraph');
  assert.match(contract, /marker and the indent come from the list|marker and indent[^.\n]{0,80}(come from|from) the list/i,
    'the marker and indent must be stated to come from the list');
  assert.match(contract, /story-shaped bullet[^.\n]{0,140}refus/i,
    'a story-shaped bullet in the note must stay refused');
});

// ---------------------------------------------------------------------------
// F16 - the ## Sources membership rule and entry shape.
// ---------------------------------------------------------------------------

test('the Sources rule states membership, order and entry shape (F16)', () => {
  const contract = doc('reference/output-contract.md');
  assert.match(contract, /one line per[^\n]{0,100}(distinct )?(outlet )?label/i,
    '## Sources is one line per distinct outlet label');
  assert.match(contract, /(no repeats|never repeat|once per label|one line per label)/i,
    'a label appears once, with no repeats');
  assert.match(contract, /first-appearance order|first appearance order|order of first appearance/i,
    'the lines are in first-appearance order');
  assert.match(contract, /first URL cited for that label|its primary when it has one|otherwise its alt URL/i,
    'the URL is the first URL cited for that label');
  assert.match(contract, /^[ \t]*- Label - URL[ \t]*$/m, 'the entry shape is "- Label - URL"');
});

// ---------------------------------------------------------------------------
// F17 - one outlet, one label, several domains.
// ---------------------------------------------------------------------------

test('a registry row with several domains is one outlet under one label (F17)', () => {
  const sources = doc('reference/sources.md');
  assert.match(sources, /several domains[^\n]{0,240}(one outlet|one label)/i,
    'the registry one-outlet paragraph must generalise to a multi-domain row');
  assert.match(sources, /(never count as two outlets|never counted as two outlets|not two outlets)/i,
    'it must say the two hosts do not count as two outlets');
  const bbc = sources.split('\n').find((l) => /^\|\s*BBC\s*\|/.test(l));
  assert.ok(bbc && bbc.indexOf('bbc.com') >= 0 && bbc.indexOf('bbc.co.uk') >= 0,
    'the BBC row must keep both its domains as one label');
});

// ---------------------------------------------------------------------------
// F18 - the 人民网 row with its probe result.
// ---------------------------------------------------------------------------

test('the registry carries a 人民网 row with its probe result (F18)', () => {
  const sources = doc('reference/sources.md');
  const row = sources.split('\n').find((l) => l.indexOf('人民网') >= 0);
  assert.ok(row, 'reference/sources.md has no 人民网 row (probe people.com.cn and add it)');
  assert.match(row, /people\.com\.cn/, 'the 人民网 row must name its domain');
  assert.match(row, /\b(200|4\d\d|5\d\d|probe|probed|unreachable|refus|status)\b/i,
    'the row must carry the probe result: ' + row);
});

// ---------------------------------------------------------------------------
// F23 - the voluntary single-outlet disclosure must match the gate.
// ---------------------------------------------------------------------------

test('a voluntary single-outlet disclosure must match check-diversity output (F23)', () => {
  const skill = doc('SKILL.md');
  assert.match(skill, /check-diversity/i, 'section 6 must keep naming the diversity gate');
  assert.match(skill, /disclos[^.\n]{0,260}?match[^.\n]{0,80}?gate[^.\n]{0,80}?output|gate'?s output[^.\n]{0,140}?exactly/i,
    'section 6 must say a voluntary disclosure matches the gate output exactly');
});

// ---------------------------------------------------------------------------
// F24 - the Chinese-publisher rows state the scheme to try first.
// ---------------------------------------------------------------------------

test('the 经济日报 and 中国经济网 rows state which scheme to try first (F24)', () => {
  const sources = doc('reference/sources.md');
  for (const label of ['经济日报', '中国经济网']) {
    const row = sources.split('\n').find((l) => l.indexOf('| ' + label + ' |') === 0);
    assert.ok(row, 'the registry has no ' + label + ' row');
    assert.match(row, /(try[^\n]{0,40}https|https[^\n]{0,40}try|fall ?back to http|fall back to `http)/i,
      label + ' must state the scheme to try first and its fallback: ' + row);
  }
});

// ---------------------------------------------------------------------------
// F27 - the mode guarantee and the post-run mode check.
// ---------------------------------------------------------------------------

test('README states the mode guarantee precisely (F27)', () => {
  const readme = doc('README.md');
  assert.match(readme, /(writer|process) sets the mode|sets the mode itself/i,
    'README must say the writer sets the mode');
  assert.match(readme, /(shell copy|re-materialised|re-materialized)[^\n.]{0,200}umask/i,
    'README must say a file re-materialised by a shell copy follows the umask');
  assert.ok(!/A file mode is still masked by the process umask/i.test(readme),
    'the imprecise sentence the ruling replaces must be gone');
});

test('Step 7 carries a post-run mode check on the run artifacts (F27)', () => {
  const mode = /0600[^.\n]{0,200}(markets\.json|[\s\S]{0,240}?feeds\.json|[\s\S]{0,240}?items\.json)/i.test(STEP7)
    || /(markets\.json[\s\S]{0,240}?feeds\.json[\s\S]{0,240}?items\.json)[\s\S]{0,240}0600/i.test(STEP7);
  assert.ok(mode,
    'Step 7 must re-assert 0600 on the four run artifacts; Step 7 reads:\n' + STEP7.slice(0, 1400));
});

// ---------------------------------------------------------------------------
// F33 - SKILL.md Step 2 names the window path; the plan JSON is the evidence.
// ---------------------------------------------------------------------------

test('SKILL.md Step 2 names the window path the plan JSON nests its fields under (F33)', () => {
  // The plan JSON is {command, statePath, window:{...}} - verified by running the
  // script - and Step 2 field list is the whole object. The ten window fields
  // are nested, so Step 2 has to say where they live.
  const nested = /`?window`?[^.\n]{0,80}(object|nested|path|field)|nested under[^.\n]{0,60}`?window|`window\.(since|until)/i;
  assert.ok(nested.test(STEP2),
    'Step 2 must name the window path its field list lives under; Step 2 reads:\n' + STEP2);
  const fields = ['since', 'until', 'hours', 'capped', 'gapHours', 'uncoveredHours',
    'previousBriefingAt', 'maxWindowHours', 'firstRunHours', 'label'];
  for (const field of fields) {
    assert.ok(STEP2.indexOf(field) >= 0, 'Step 2 must still list plan ' + field + ' field');
  }
});

test('plan\'s own output places every window field under window, exactly as Step 2 must say (F33)', (t) => {
  // The evidence behind F33: the ten window fields are reachable at
  // plan.window.<field>. Step 2's field list must therefore name the window
  // path, or a run reads the fields as top-level and substitutes nothing.
  const dir = tempDir(t);
  const statePath = join(dir, 'state.json');
  writeText(statePath, JSON.stringify({ version: 2, items: [], watchlist: [] }));
  const res = runScript('update-state.mjs', ['plan', '--state', statePath]);
  assert.equal(res.status, 0, res.stdout + res.stderr);
  const parsed = JSON.parse(res.stdout.slice(res.stdout.indexOf('{')));
  assert.ok(parsed.window && typeof parsed.window === 'object' && !Array.isArray(parsed.window),
    'plan must nest the window fields under a window object');
  const fields = ['since', 'until', 'hours', 'capped', 'gapHours', 'uncoveredHours',
    'previousBriefingAt', 'maxWindowHours', 'firstRunHours', 'label'];
  for (const field of fields) {
    assert.ok(field in parsed.window, 'plan window object must carry ' + field);
    assert.ok(!(field in parsed), 'plan must not also lift ' + field + ' to the top level');
  }
  // The documentation's evidence is the same object: Step 2 and this test read
  // one shape.
  const step2 = doc('SKILL.md').slice(doc('SKILL.md').indexOf('### Step 2'), doc('SKILL.md').indexOf('### Step 3'));
  assert.match(step2, /\bwindow\b[^.]{0,400}\bsince\b/,
    'Step 2 must name the window path the run reads these fields through');
});

// ---------------------------------------------------------------------------
// F34 - fetch-feeds flags are all named in its own usage string and documented.
// ---------------------------------------------------------------------------

test('fetch-feeds names every flag it accepts in its own usage string (F34)', () => {
  const src = readText(join(SKILL_ROOT, 'scripts', 'fetch-feeds.mjs'));
  const usageLine = src.split('\n').find((l) => l.indexOf('fetch-feeds.mjs [') >= 0 && l.indexOf('--') >= 0);
  assert.ok(usageLine, 'fetch-feeds.mjs must carry a usage line naming its flags');
  const accepted = new Set([...src.matchAll(/arg\('(--[a-z-]+)'/g)].map((m) => m[1]));
  accepted.add('--only');
  assert.ok(accepted.size >= 4, 'the flag scan found too few flags: ' + [...accepted].join(', '));
  for (const flag of accepted) {
    assert.ok(usageLine.indexOf(flag) >= 0,
      'fetch-feeds usage line never names ' + flag + ': ' + usageLine);
  }
});

test('--only is documented and the additive --feeds semantics are stated (F34)', () => {
  const readme = doc('README.md');
  const sources = doc('reference/sources.md');
  assert.match(readme, /--only/, 'README.md must document --only');
  assert.match(sources, /--only/, 'reference/sources.md must document --only');
  const additive = /--feeds[^.\n]{0,200}?(add|extend|include|union|in addition|on top of)|(add|extend|include|union|in addition|on top of)[^.\n]{0,200}?--feeds/i;
  assert.ok(additive.test(readme) || additive.test(sources),
    'a user-facing document must state that --feeds adds to the built-in pool rather than replacing it');
});

// ===========================================================================
// Batch 1 fix round (F13 extended, F36-F41, F43) - added by the test-design
// role on 2026-10-11. Written to FAIL on 8480b50, the revision the fix round
// starts from, and to PASS once the Batch 1b documents carry the ruling.
// ===========================================================================

/** The first fenced block after a heading, as {lang, body}. */
function fenceAfter(src, marker) {
  const at = src.indexOf(marker);
  if (at < 0) return null;
  const open = /(~~~|```)([a-z]*)\n/.exec(src.slice(at));
  if (!open) return null;
  const bodyStart = at + open.index + open[0].length;
  const close = src.indexOf('\n' + open[1], bodyStart);
  if (close < 0) return null;
  return { lang: open[2], body: src.slice(bodyStart, close) };
}

/** Logical shell commands in a block: backslash continuations joined. */
function logicalCommands(body) {
  const out = [];
  let buf = null;
  for (const line of body.split('\n')) {
    if (buf === null) {
      if (line.trim() === '' || line.trim().startsWith('#')) continue;
      buf = line;
    } else {
      buf += '\n' + line;
    }
    if (!/\\\s*$/.test(line)) { out.push(buf); buf = null; }
  }
  if (buf !== null) out.push(buf);
  return out;
}

/** Every chmod 600 region of a text, capped so a stray mention cannot pull the file in. */
function chmodRegions(text) {
  return [...text.matchAll(/chmod\s+600/g)].map((m) => text.slice(m.index, m.index + 520));
}

/** The README paragraph that states the mode guarantee. */
function modeParagraph(readme) {
  return readme.split(/\n\s*\n/).filter((part) => /umask/.test(part) && /0600/.test(part)).join('\n\n');
}

// ---------------------------------------------------------------------------
// F36 - the URL rule names the safe quoting form.
// ---------------------------------------------------------------------------

test('SKILL.md names the safe URL quoting form and why double quotes are not enough (F36)', () => {
  const skill = doc('SKILL.md');
  // Probe evidence: inside double quotes a URL carrying $(...) or backticks
  // still executes; single quotes are inert. A rule that only says "quote"
  // leaves the run free to pick the form that runs the URL.
  assert.match(skill, /\bsingle[- ]quoted?\b/i,
    'SKILL.md must name single-quoting as the safe form for a URL in a shell command');
  const double = /double[- ]quotes?\b/i.exec(skill);
  assert.ok(double, 'SKILL.md must say why double quotes are not enough for a URL');
  assert.match(skill.slice(double.index, double.index + 320),
    /(\$\(|backtick|command substitution|still (?:runs|executes|expands)|not enough|does not (?:stop|prevent|protect))/i,
    'the double-quote warning must name what still executes inside double quotes');
  const single = /single quote/i.exec(skill);
  assert.ok(single, 'SKILL.md must state what a URL containing a single quote does');
  assert.match(skill.slice(single.index, single.index + 320),
    /(not[^.\n]{0,60}through a shell|never[^.\n]{0,60}shell|script argument|as an argument)/i,
    'a URL containing a single quote must be kept out of the shell, or passed as a script argument');
});

// ---------------------------------------------------------------------------
// F37 / F41 - the documented 0600 set is what Step 7 enforces.
// ---------------------------------------------------------------------------

test('Step 7 chmod names the run report and the state seed it claims are 0600 (F37)', () => {
  const regions = chmodRegions(STEP7).join('\n');
  assert.ok(regions.length > 0, 'Step 7 must keep a chmod 600 command');
  for (const name of ['.run-report.md', '.state-seed.json']) {
    assert.ok(regions.indexOf(name) >= 0,
      'Step 7 chmod 600 must name ' + name + '; it reads:\n' + regions);
  }
});

test('the Step 1 seed copy is followed by a chmod of the copy, not only of the empty fallback (F37)', () => {
  // README claims the OUT seed copy is 0600, but cp of a 0644 state yields
  // 0644, and the only chmod in the documented block guards the empty-file
  // branch - which does not run when the state exists.
  const fence = fenceAfter(doc('SKILL.md'), '### Step 1');
  assert.ok(fence && fence.body.indexOf('.state-seed.json') >= 0,
    'Step 1 must keep its seed block');
  const stack = [];
  let sawCopy = false;
  const chmods = [];
  for (const line of fence.body.split('\n')) {
    if (/^\s*if\b/.test(line)) stack.push(line);
    if (/^\s*fi\b/.test(line)) stack.pop();
    if (/\bcp\b/.test(line) && line.indexOf('.state-seed.json') >= 0) sawCopy = true;
    if (/chmod\s+600/.test(line) && line.indexOf('.state-seed.json') >= 0 && sawCopy) {
      chmods.push({ line: line.trim(), fallbackOnly: stack.some((l) => /!\s*-f/.test(l)) });
    }
  }
  assert.ok(sawCopy, 'Step 1 must copy the state to the OUT seed');
  assert.ok(chmods.some((c) => !c.fallbackOnly),
    'the cp of the OUT state seed must be followed by a chmod 600 of the copy; the only mode assertion found guards the empty-file fallback: '
    + JSON.stringify(chmods));
});

test('the documented Step 1 block leaves the OUT seed 0600 when the state exists (F37, behavioural)', (t) => {
  // Behaviour, not wording: run SKILL.md's own Step 1 block over a 0644 state
  // copy in this test's scratch directory and read the mode it leaves.
  const fence = fenceAfter(doc('SKILL.md'), '### Step 1');
  assert.ok(fence && fence.lang === 'sh', 'Step 1 must keep its runnable sh block');
  const dir = tempDir(t);
  const out = join(dir, 'out');
  mkdirSync(out, { recursive: true });
  const state = join(out, 'briefing-state.json');
  writeText(state, JSON.stringify({ version: 2, items: [], watchlist: [] }));
  chmodSync(state, 0o644);
  const res = spawnSync('bash', ['-c', 'umask 022\n' + fence.body], {
    cwd: dir, encoding: 'utf8', env: { ...process.env, BRIEFING_DIR: out },
  });
  assert.equal(res.status, 0, 'the documented Step 1 block must run: ' + res.stdout + res.stderr);
  const seed = join(out, '.state-seed.json');
  assert.ok(existsSync(seed), 'Step 1 must leave the OUT seed copy');
  assert.equal(statSync(seed).mode & 0o777, 0o600,
    'the seed copy inherited the source mode (' + (statSync(seed).mode & 0o777).toString(8)
    + '); Step 1 must chmod 600 the copy');
});

test('.fetch-ledger.json joins the mode set in Step 7 and in README (F41)', () => {
  const regions = chmodRegions(STEP7).join('\n');
  assert.ok(regions.indexOf('.fetch-ledger.json') >= 0,
    'Step 7 chmod 600 must name .fetch-ledger.json; it reads:\n' + regions);
  const paragraph = modeParagraph(doc('README.md'));
  assert.ok(paragraph.length > 0, 'README must keep its mode paragraph');
  assert.ok(paragraph.indexOf('.fetch-ledger.json') >= 0,
    'the README mode paragraph must name .fetch-ledger.json among the 0600 files:\n' + paragraph);
});

// ---------------------------------------------------------------------------
// F38 - README's direct-run block is executable and consistent with section 2.
// ---------------------------------------------------------------------------

test('README running-the-scripts block creates the mark and passes --run-start to plan and update (F38)', () => {
  const fence = fenceAfter(doc('README.md'), '### Running the scripts directly');
  assert.ok(fence && fence.lang === 'sh', 'README must keep its shell block');
  const body = fence.body;
  assert.match(body, /(:\s*>\s*[^\n]*\.run-start)|(touch\s+[^\n]*\.run-start)/,
    'the block must create the .run-start mark the window is measured against');
  assert.match(body, /mkdir -p\s+"?\$(?:\{)?STAGE|mkdir -p\s+"?\$\{?OUT[^"\n]*\.staging/,
    'the block must create the staging directory it writes the mark into');
  const cmds = logicalCommands(body);
  const plan = cmds.find((c) => /update-state\.mjs[^\n]{0,40}\bplan\b/.test(c));
  const update = cmds.find((c) => /update-state\.mjs[^\n]{0,40}\bupdate\b/.test(c));
  assert.ok(plan, 'the block must run plan');
  assert.ok(plan.indexOf('--run-start') >= 0,
    'plan must be given --run-start or the window ends at its own clock: ' + plan);
  assert.ok(update, 'the block must run update');
  assert.ok(update.indexOf('--run-start') >= 0,
    'update must be given --run-start or it closes at its own clock: ' + update);
  assert.match(body, /(?:^|\n)\s*(?:export\s+)?SINCE=/,
    'the block must define SINCE rather than pass a placeholder');
  assert.match(body, /window\.since/,
    "SINCE must be read from plan's window.since");
  assert.ok(!/<\s*SINCE\s*>/.test(body),
    'the block must not pass the literal <SINCE> placeholder to fetch-feeds');
  const syntax = spawnSync('bash', ['-n'], { input: body, encoding: 'utf8' });
  assert.equal(syntax.status, 0, 'the block must be valid shell: ' + syntax.stderr);
});

// ---------------------------------------------------------------------------
// F39 - the fetch cost bound names the curl floor it cannot go below.
// ---------------------------------------------------------------------------

test('the fetch-cost bound names the 5 s curl floor (F39)', () => {
  // fetch-page.mjs:743 takes curl's -m in whole seconds, from effectiveTimeoutMs()
  // (line 112), which floors it at TIMEOUT_FLOOR_MS = 5000, so
  // the real bound is 8 x max(5 s, --timeout), not 8 x --timeout.
  const floor = /max\(\s*5\s*(?:s|sec|seconds)|floor(?:ed|s)?[^.\n]{0,40}5\s*(?:s\b|sec|seconds)|(?:at least|minimum(?: of)?|no less than)[^.\n]{0,24}5\s*(?:s\b|sec|seconds)|5\s*(?:s\b|sec|seconds)[^.\n]{0,60}floor/i;
  const bound = /(?:8\s*(?:x|×)|up to 8|eight (?:requests|attempts|tries))/i;
  for (const rel of ['reference/output-contract.md', 'reference/research-input.md']) {
    const text = doc(rel);
    assert.match(text, bound, rel + ' must state the fetch cost bound');
    assert.match(text, floor,
      rel + ' must state the effective bound with the floor named: a --timeout under 5 s is raised to 5 s');
  }
  for (const rel of ['SKILL.md', 'README.md', 'reference/output-contract.md',
    'reference/research-input.md', 'reference/sources.md']) {
    const text = doc(rel);
    const re = /8\s*(?:x|×)\s*[^ \n]{0,2}--timeout/g;
    let m;
    while ((m = re.exec(text))) {
      const near = text.slice(Math.max(0, m.index - 320), m.index + 320);
      assert.ok(floor.test(near),
        rel + ' still claims a bare "' + m[0] + '" with no floor named nearby');
    }
  }
});

// ---------------------------------------------------------------------------
// F40 - the fixed-part example carries the markers its own sentence requires.
// ---------------------------------------------------------------------------

test('the fixed-part example uses the plain - Label: value bullets its sentence requires (F40)', () => {
  const contract = doc('reference/output-contract.md');
  const at = contract.indexOf('fixed part in that shape');
  assert.ok(at >= 0, 'the contract must keep its fixed-part example');
  const block = [];
  for (const line of contract.slice(at).split('\n').slice(1)) {
    if (/^\s+\S/.test(line)) block.push(line);
    else if (block.length) break;
  }
  assert.ok(block.length >= 4, 'the fixed-part example must keep its lines: ' + JSON.stringify(block));
  for (const line of block) {
    assert.ok(line.trim().startsWith('- '),
      'the example must carry the plain "- Label: value" bullets the sentence above it requires; found: '
      + JSON.stringify(line));
  }
});

// ---------------------------------------------------------------------------
// F43 - the sweep is run-scoped and a foreign path goes to the run report.
// ---------------------------------------------------------------------------

test('the sweep is run-scoped and a foreign path is reported in the run report (F43)', () => {
  const scoped = /(?:candidates?|sweep|scope[ds]?|lists?|listed)\b[^.\n]{0,90}?(?:are|is|to|only|just)\b[^.\n]{0,60}?(?:paths?|files?)\s[^.\n]{0,30}?(?:this|the)\s+run\s+(?:itself\s+)?wrote/i.test(STEP7)
    || /sweep\b[^.\n]{0,120}\bscoped\b/i.test(STEP7)
    || /(?:only|just)\s+(?:the\s+)?(?:paths?|files?)\s[^.\n]{0,30}?(?:this|the)\s+run\s+(?:itself\s+)?wrote/i.test(STEP7);
  assert.ok(scoped,
    'Step 7 must scope the sweep to the paths the run itself wrote; Step 7 reads:\n' + STEP7.slice(0, 1400));
  assert.ok(!/naming\s+it\s+in\s+the\s+coverage\s+note/i.test(STEP7),
    'the coverage note must no longer be the remedy for a path the run did not write');
  const marker = /(?:cannot account|unaccount|foreign)/i.exec(STEP7);
  assert.ok(marker, 'Step 7 must say what happens to a path the run cannot account for');
  const tail = STEP7.slice(marker.index);
  const reportAt = tail.search(/\.run-report\.md|run report/i);
  const noteAt = tail.search(/coverage note/i);
  assert.ok(reportAt >= 0, 'a path the run cannot account for must be named in the run report');
  assert.ok(noteAt < 0 || reportAt < noteAt,
    'the run report must be the home for a foreign path, not the coverage note (reportAt='
    + reportAt + ', noteAt=' + noteAt + ')');
  assert.ok(/(?:only|just)\s+(?:foreign|unaccounted|unattributed|not[- ]written)[^.]{0,140}\bpass(?:es)?\b/i.test(STEP7),
    'Step 7 must state that a sweep which finds only foreign paths is a pass');
});

// ---------------------------------------------------------------------------
// F13 extended - the Volume rule binds in either direction.
// ---------------------------------------------------------------------------

test('the Volume rule states the consequence on both sides of the band (F13 extended)', () => {
  const skill = doc('SKILL.md');
  const above = /(?:\babove|\bover|\bexceeds|\bmore than)\b[^.\n]{0,20}\b25\b/i.exec(skill);
  assert.ok(above, 'SKILL.md must state what a run above 25 distinct stories does');
  const below = /(?:\bbelow|\bunder|\bfewer than|\bless than|\bshort of)\b[^.\n]{0,40}\b20\b/i.exec(skill);
  assert.ok(below,
    'SKILL.md must state what a run below 20 distinct stories does: the band binds in either direction');
  for (const [label, hit] of [['above 25', above], ['below 20', below]]) {
    const near = skill.slice(hit.index, hit.index + 300);
    assert.match(near, /(distinct stor|distinct-story|figure|count)/i,
      'the ' + label + ' consequence must state the distinct-story count: ' + near);
    assert.match(near, /(reason|state|say|disclos)/i,
      'the ' + label + ' consequence must state one short reason: ' + near);
  }
});

