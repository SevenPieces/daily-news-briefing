// Regression tests for the 2026-10-11 code batch (structure, transport, state,
// schema) plus the fix-round findings F48-F51 and F46-F47.
//
// Written by the independent test-design role. MOST tests here FAIL on the tree
// as it stands for the reason its comment names, and PASS once the code batch
// carries the ruling - but NOT every test in the file is such a pin.
//
// CORRECTED (fix round 9). The blanket claim this header used to make ("Every
// test here FAILS on the tree as it stands for the reason its comment names") is
// false, and it was measured, not suspected: running THIS file at its own
// earlier revisions leaves a set of cases GREEN everywhere, because their
// assertions hold under the defective code too. Two shapes exist:
//
//   * VACUOUS HALVES - a case that names a defect whose property is really
//     carried by a sibling case. The named ones are the F2 fence-render case, the
//     F31 'an indented aspect heading' sub-case, both F30 alternate cases
//     (altUrl and corroboratingOutlet) and three of the twelve F19 entity cases
//     (nbsp, numeric &#8217;, numeric &#x201C;). That is EIGHT cases, which is the
//     count the sweep named; the sweep also listed the ninth F19 case, the
//     undecoded-form case, and that one is not left as a vacancy - see below.
//     Each carries an in-place note naming its sibling; the undecoded-form case
//     was STRENGTHENED rather than merely annotated (its fixture could not reach
//     the comparison it claimed to test).
//   * CONTROLS - a case that exists to keep a fix from OVER-refusing (the
//     "control" cases), which by design passes on both sides.
//
// The measured per-case result at each of this file's own revisions is in
// .hardening/batches/fix-round-9-report.md (section A-2); the method was to copy
// THIS file over each revision's tree and read the spec reporter's mark for each
// case name.
//
// One consequence worth stating where the tests are: a case that passes on the
// revision that carried the defect is not evidence of anything, so a case's
// value here is the revision it is RED on, not the fact that it is green now.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { SKILL_ROOT, jsonOf, readText, runScript, tempDir, writeText } from './helpers.mjs';

const doc = (rel) => readFileSync(join(SKILL_ROOT, rel), 'utf8');

// ---------------------------------------------------------------------------
// Fixtures: a contract-shaped briefing with all fourteen declared aspect
// headings, one story per section, a note in the "- Label: value" shape, and a
// story repeated between Top stories and Global (the F13 arithmetic case).
// ---------------------------------------------------------------------------

const GLOBAL_ASPECTS = ['Economy', 'Politics', 'Business', 'Tech', 'Foreign affairs', 'Military', 'Social'];
const CHINA_ASPECTS = ['经济', '时政', '商业', '科技', '外交', '军事', '社会'];

const TOP_A = '- **Top story alpha** - Synthetic summary. [src:BBC 2026-10-10 09:00](https://www.bbc.co.uk/news/alpha) #new [prov:full]';
const TOP_B = '- **Top story beta** - Synthetic summary. [src:BBC 2026-10-10 10:00](https://www.bbc.co.uk/news/beta) #new [prov:full]';
const G_ECON_A = '- **Global economy alpha** - Synthetic summary. [src:BBC 2026-10-10 08:00](https://www.bbc.co.uk/news/ge) #new [prov:full]';
const G_ECON_B = '- **Global economy beta** - Synthetic summary. [src:The Guardian 2026-10-10 08:30](https://www.theguardian.com/world/ge) #followup [prov:feed]';
const G_POL = '- **Global politics alpha** - Synthetic summary. [src:Al Jazeera 2026-10-10 07:00](https://www.aljazeera.com/news/gp) #new [prov:feed]';
const CH_ECON = '- **合成经济新闻** - 夹具摘要句。 [src:示例财经 2026-10-10 09:30](https://example.com/cn-econ) #new [prov:full]';
const CH_POL = '- **合成时政新闻** - 夹具摘要句。 [src:示例通讯社 2026-10-10 09:50](https://example.com/cn-pol) #new [prov:full]';
const CH_FOREIGN = '- **合成外交新闻** - 夹具摘要句。 [src:示例日报 2026-10-10 10:10](https://example.com/cn-foreign) #new [prov:feed]';

const QUIET_EN = '(quiet - no significant news today)';
const QUIET_ZH = '(无重大新闻)';

/** The Coverage note in the shape F14 requires: one plain "- Label: value" bullet per line. */
function noteText(distinct) {
  return [
    '- Window: 2026-10-10 08:00 -> 2026-10-11 08:00 Asia/Shanghai.',
    '- story lines: 9 | full: 6 | feed: 3 | link: 0.',
    '- distinct stories: ' + distinct + '.',
    '- Fetches: 24 URLs / 33 requests (guidance band 20-30, no cap).',
    '- Quiet aspects: Global Business, Tech, Foreign affairs, Military, Social; China five aspects.',
  ].join('\n');
}

const BACKTICK_FENCE = '```';
const FENCE_BODY = 'FENCED Section Shape';

/** A complete briefing; every knob varies one property while the rest stay contract-shaped. */
function fixtureMd(o = {}) {
  const globalAspects = o.globalAspects ?? GLOBAL_ASPECTS;
  const chinaAspects = o.chinaAspects ?? CHINA_ASPECTS;
  const stories = {};
  // F8: each Top story is repeated in full under its target aspect heading.
  stories.Economy = [TOP_A, TOP_B, G_ECON_A, G_ECON_B];
  stories.Politics = [G_POL];
  stories[CHINA_ASPECTS[0]] = [CH_ECON];
  stories[CHINA_ASPECTS[1]] = [CH_POL];
  stories[CHINA_ASPECTS[4]] = [CH_FOREIGN];
  const globalLines = [];
  for (const aspect of globalAspects) {
    globalLines.push('### ' + aspect);
    for (const line of stories[aspect] ?? [QUIET_EN]) globalLines.push(line);
  }
  const chinaLines = [];
  for (const aspect of chinaAspects) {
    chinaLines.push('### ' + aspect);
    for (const line of stories[aspect] ?? [QUIET_ZH]) chinaLines.push(line);
  }

  const lines = [
    '# Daily Briefing / 每日简报 - 2026-10-11',
    '_Asia/Shanghai - generated 2026-10-11 08:30 - covering latest 24h (2026-10-10 08:00 -> 2026-10-11 08:00 Asia/Shanghai)_',
    '',
    '## Top stories / 今日要闻',
    TOP_A,
    TOP_A,
    TOP_B,
    '',
    '## Market snapshot / 市场快照',
    '| Market | Level | Chg | As of |',
    '|---|---|---|---|',
    '| S&P 500 | 7670.84 | -0.167% | 2026-10-11 04:38 |',
    '',
  ];
  if (!o.missingSectionHeading) lines.push('## Global');
  // dropAllAspects: the section heading survives but every aspect heading (and
  // its story) is gone - the D2 case, and with missingSectionHeading the D1 case.
  if (!o.dropAllAspects) { for (const line of globalLines) lines.push(line); }
  lines.push('', '## China / 中国');
  for (const line of chinaLines) lines.push(line);
  lines.push('',
    '## Watchlist / 持续关注',
    '- **Top story alpha** - whether the synthetic fixture stays in one piece. [src:BBC 2026-10-10 09:00](https://www.bbc.co.uk/news/alpha) #new [prov:full]',
    '',
    '## Coverage note / 覆盖说明');
  if (o.fence) {
    // The fenced block sits at the top of the Coverage note: it quotes a section
    // shape, a section heading and a story-shaped line, and must stay inert.
    lines.push(o.fence, FENCE_BODY, '## Global', '### Economy', TOP_A);
    if (o.closeFence !== false) lines.push(o.fence);
  }
  lines.push(o.note ?? noteText(7), '',
    '## Sources / 来源',
    '- BBC - https://www.bbc.co.uk/news/alpha',
    '- The Guardian - https://www.theguardian.com/world/ge',
    '- Al Jazeera - https://www.aljazeera.com/news/gp',
    '- 示例财经 - https://example.com/cn-econ',
    '- 示例通讯社 - https://example.com/cn-pol',
    '- 示例日报 - https://example.com/cn-foreign',
    '');
  if (o.inject) {
    for (let i = 0; i < lines.length; i++) {
      const replaced = o.inject(lines[i]);
      if (replaced !== null && replaced !== undefined) lines[i] = replaced;
    }
  }
  return lines.join('\n') + '\n';
}

/** A briefing with a story line inside a four-space indented code block. */
function boundaryMd() {
  return '# Daily Briefing / 每日简报 - 2026-10-11\n_m_\n\n'
    + '## Top stories / 今日要闻\n' + TOP_A + '\n\n'
    + '    ## Global\n'
    + '    ### Economy\n'
    + '    ' + G_ECON_A + '\n\n'
    + '## Coverage note / 覆盖说明\n' + noteText(7) + '\n';
}

/** Write a briefing into a fresh temp dir and return both the dir and the path. */
function writeFixture(t, md, name = 'briefing.md') {
  const dir = tempDir(t);
  return { dir, path: writeText(join(dir, name), md) };
}

const runGates = (path, dir) => ({
  provenance: runScript('check-provenance.mjs', [path], { cwd: dir }),
  diversity: runScript('check-diversity.mjs', [path], { cwd: dir }),
  items: runScript('md-to-items.mjs', [path, '--out', join(dir, 'items.json')], { cwd: dir }),
  render: runScript('render-html.mjs', [path, '--out', join(dir, 'out.html')], { cwd: dir }),
});

const gateReason = (res) => (res.stdout || '') + (res.stderr || '');

// ---------------------------------------------------------------------------
// A0 - the base fixture is a correct briefing. If this fails, every comparison
// below would be comparing one failure to another.
// ---------------------------------------------------------------------------

test('the code-batch fixture is a correct briefing both gates accept (base)', (t) => {
  const { dir, path } = writeFixture(t, fixtureMd());
  const g = runGates(path, dir);
  assert.equal(g.provenance.status, 0, gateReason(g.provenance));
  assert.match(g.provenance.stdout, /PROVENANCE: OK/);
  assert.match(g.provenance.stdout, /^story lines: 12 \| full: 9 \| feed: 3 \| link: 0/m,
    'the fixture must count twelve story lines');
  assert.equal(g.diversity.status, 0, gateReason(g.diversity));
  assert.match(g.diversity.stdout, /DIVERSITY: OK/);
  assert.equal(g.items.status, 0, gateReason(g.items));
  assert.equal(g.render.status, 0, gateReason(g.render));
  assert.equal(jsonOf(g.render.stdout).storyLines, 12, 'twelve story lines render');
});

// ---------------------------------------------------------------------------
// A1 F2 - a fenced block is inert to every consumer, in either fence character.
// ---------------------------------------------------------------------------

/**
 * The test's own reference reading: every line between an opening fence and its
 * matching close is not structure. Removing the fence from the fenced fixture
 * must reproduce the unfenced one byte for byte, which is what inert means.
 */
function stripFences(md) {
  const FENCE = /^\s{0,3}(`{3,}|~{3,})/;
  const out = [];
  let open = null;
  for (const line of md.split(/\r?\n/)) {
    const m = FENCE.exec(line);
    if (open) {
      if (m && m[1][0] === open[0] && m[1].length >= open.length) open = null;
      continue;
    }
    if (m) { open = m[1]; continue; }
    out.push(line);
  }
  return out.join('\n');
}

for (const fence of [BACKTICK_FENCE, '~~~']) {
  const label = fence === '~~~' ? 'tilde' : 'backtick';
  test('a ' + label + '-fenced block contributes no story line, heading or item (F2)', (t) => {
    const base = fixtureMd();
    const fenced = fixtureMd({ fence });
    const a = writeFixture(t, base, 'base.md');
    const b = writeFixture(t, fenced, 'fenced.md');
    assert.equal(stripFences(fenced), stripFences(base),
      'the fence-aware reading must not depend on the fence itself');
    assert.equal(stripFences(fenced), base,
      'removing the fence must reproduce the unfenced briefing byte for byte');
    const ga = runGates(a.path, a.dir);
    const gb = runGates(b.path, b.dir);
    assert.equal(ga.provenance.status, 0, gateReason(ga.provenance));
    assert.equal(gb.provenance.status, 0, gateReason(gb.provenance));
    assert.equal(gb.provenance.stdout.split('\n')[0], ga.provenance.stdout.split('\n')[0],
      'a fenced block must not move the story-line count');
    assert.equal(gb.diversity.stdout, ga.diversity.stdout,
      'a fenced block must not move the section counts');
    assert.deepEqual(jsonOf(gb.items.stdout).items, jsonOf(ga.items.stdout).items,
      'a fenced block must not change the number of indexed stories');
    assert.equal(jsonOf(gb.render.stdout).storyLines, jsonOf(ga.render.stdout).storyLines,
      'a fenced line must not be rendered as a story');
    const indexedFenced = JSON.parse(readText(join(b.dir, 'items.json')));
    assert.ok(!indexedFenced.some((it) => /FENCED/.test(it.title)),
      'no item may be indexed from inside the fence');
  });
}

test('a fenced block still renders as a code block, never as structure (F2)', (t) => {
  // VACUOUS HALF (fix round 9, measured): this case PASSES on every revision of
  // this file's history (554bbad, 2d83943, 29b46c5, 005ba40), including the ones
  // that carried the fence defect, so it is NOT a pin. The property - a fenced
  // line is inert, never a story, heading or item - is carried by its siblings
  // "a backtick-fenced block contributes no story line, heading or item (F2)" and
  // "a tilde-fenced block contributes no story line, heading or item (F2)", both
  // RED at 554bbad and 2d83943; what THIS case adds is the positive half (the
  // fence body still reaches the reader), which the two siblings cannot see
  // because they assert absence. It is kept as that half and is not claimed as a
  // discriminating pin.
  const f = writeFixture(t, fixtureMd({ fence: '~~~' }), 'fenced.md');
  const g = runGates(f.path, f.dir);
  assert.equal(g.render.status, 0, gateReason(g.render));
  const html = readText(join(f.dir, 'out.html'));
  assert.ok(html.includes(FENCE_BODY),
    'the fence body must still reach the reader: a fence is rendered, never structure');
  assert.ok(!/<li\s+class="story"[^>]*>[^<]*FENCED/i.test(html),
    'the fenced line must not be rendered as a story card');
});

test('an unclosed fence is refused rather than silently swallowing the document (F2)', (t) => {
  const f = writeFixture(t, fixtureMd({ fence: '~~~', closeFence: false }), 'unclosed.md');
  const g = runGates(f.path, f.dir);
  // An unclosed fence has no defined end. Treating it as content-to-EOF makes
  // every section after it inert, and a gate then exits 0 on a malformed
  // briefing - the silent loss this grammar module exists to refuse.
  for (const [name, res] of [['check-provenance', g.provenance], ['check-diversity', g.diversity]]) {
    assert.notEqual(res.status, 0, name + ' must refuse an unclosed fence; it said: ' + gateReason(res));
    assert.match(gateReason(res), /line\s*\d+/i,
      name + ' must name the line it refuses: ' + gateReason(res));
  }
});

// ---------------------------------------------------------------------------
// A2 F31 - an indented heading is never silently absorbed.
// ---------------------------------------------------------------------------

const INDENT_CASES = [
  { label: 'one leading space', indent: ' ', target: 'section' },
  { label: 'two leading spaces', indent: '  ', target: 'section' },
  { label: 'three leading spaces', indent: '   ', target: 'section' },
  { label: 'a leading tab', indent: '	', target: 'section' },
  { label: 'an indented aspect heading', indent: '  ', target: 'aspect' },
];

for (const c of INDENT_CASES) {
  test('an indented heading is refused or recognised, never absorbed (' + c.label + ') (F31)', (t) => {
    const md = c.target === 'section'
      ? fixtureMd({ inject: (line) => (line === '## Global' ? c.indent + line : null) })
      : fixtureMd({ inject: (line) => (line === '### Economy' ? c.indent + line : null) });
    const f = writeFixture(t, md, 'indented.md');
    const g = runGates(f.path, f.dir);
    const exits = [g.provenance.status, g.diversity.status, g.items.status, g.render.status];
    const refused = exits.every((s) => s !== 0);
    if (refused) {
      for (const [name, res] of [['check-provenance', g.provenance], ['check-diversity', g.diversity],
        ['md-to-items', g.items], ['render-html', g.render]]) {
        assert.match(gateReason(res), /line\s+\d+/,
          name + ' must name the offending line when it refuses an indented heading; ' + gateReason(res));
      }
      return;
    }
    // Or the heading is recognised: the section/aspect is indexed and the counts
    // match the unindented fixture exactly.
    //
    // VACUOUS HALF for the 'an indented aspect heading' sub-case (fix round 9,
    // measured): that one sub-case PASSES on every revision of this file's
    // history (554bbad, 2d83943, 29b46c5, 005ba40), because an indented '###'
    // aspect heading inside Global was already read correctly, so nothing it
    // asserts discriminates. The property for the indented-heading defect is
    // carried by the four SECTION sub-cases ("one leading space", "two leading
    // spaces", "three leading spaces", "a leading tab") and by "four spaces
    // before a heading is a code block, never a heading (F31)", all RED at
    // 554bbad and 2d83943. This sub-case is kept as the aspect-side control of
    // that set.
    const base = writeFixture(t, fixtureMd(), 'base.md');
    const gb = runGates(base.path, base.dir);
    assert.equal(g.items.status, 0, gateReason(g.items));
    assert.equal(g.provenance.status, 0, gateReason(g.provenance));
    assert.equal(g.provenance.stdout.split('\n')[0], gb.provenance.stdout.split('\n')[0],
      'a recognised indented heading must count the same stories');
    assert.deepEqual(jsonOf(g.items.stdout).items, jsonOf(gb.items.stdout).items,
      'a recognised indented heading must index exactly the same items');
  });
}

test('four spaces before a heading is a code block, never a heading (F31)', (t) => {
  const f = writeFixture(t, boundaryMd(), 'boundary.md');
  const g = runGates(f.path, f.dir);
  // CommonMark: four spaces of indent is an indented code block. The four-space
  // "## Global" is therefore not a heading, the story under it sits in no story
  // section, and a gate that cannot account for it must refuse rather than
  // report a briefing with the wrong count and exit 0.
  assert.notEqual(g.provenance.status, 0,
    'a four-space heading is not structure; check-provenance said: ' + gateReason(g.provenance));
  assert.match(gateReason(g.provenance), /line\s+\d+/,
    'and it must name the line it cannot account for: ' + gateReason(g.provenance));
  assert.notEqual(g.diversity.status, 0,
    'check-diversity must refuse too: ' + gateReason(g.diversity));
});

// ---------------------------------------------------------------------------
// A3 F32 - an aspect heading outside the contract's closed set is refused.
// ---------------------------------------------------------------------------

test('an unknown aspect heading makes both gates exit non-zero (F32)', (t) => {
  const md = fixtureMd({ globalAspects: ['Economy', 'Politics', 'Wrongness', 'Tech', 'Foreign affairs', 'Military', 'Social'] });
  const f = writeFixture(t, md, 'aspect.md');
  const g = runGates(f.path, f.dir);
  for (const [name, res] of [['check-provenance', g.provenance], ['check-diversity', g.diversity]]) {
    assert.notEqual(res.status, 0, name + ' must refuse the unknown aspect heading Wrongness: ' + gateReason(res));
    assert.match(gateReason(res), /Wrongness/,
      name + ' must name the offending aspect heading: ' + gateReason(res));
  }
  // The undoctored fixture keeps every declared heading and stays green, so the
  // failure above is the unknown heading alone.
  const ok = writeFixture(t, fixtureMd(), 'ok.md');
  const gok = runGates(ok.path, ok.dir);
  assert.equal(gok.provenance.status, 0, gateReason(gok.provenance));
  assert.equal(gok.diversity.status, 0, gateReason(gok.diversity));
});

// ---------------------------------------------------------------------------
// A4 F1b - every declared aspect heading must appear in its section.
// ---------------------------------------------------------------------------

test('a missing declared aspect heading fails, naming the section and the heading (F1b)', (t) => {
  const md = fixtureMd({ chinaAspects: CHINA_ASPECTS.filter((a) => a !== CHINA_ASPECTS[2]) });
  const f = writeFixture(t, md, 'missing.md');
  const g = runGates(f.path, f.dir);
  assert.notEqual(g.provenance.status, 0,
    'a briefing omitting one declared aspect heading must fail: ' + gateReason(g.provenance));
  assert.ok(gateReason(g.provenance).includes(CHINA_ASPECTS[2]),
    'the message must name the missing heading: ' + gateReason(g.provenance));
  assert.match(gateReason(g.provenance), /China|中国/, 'the message must name the section');
  assert.notEqual(g.diversity.status, 0,
    'both gates read the same grammar: ' + gateReason(g.diversity));
});

test('all fourteen declared headings, quiet or not, keep both gates green (F1b)', (t) => {
  const f = writeFixture(t, fixtureMd(), 'all-aspects.md');
  const g = runGates(f.path, f.dir);
  assert.equal(g.provenance.status, 0, gateReason(g.provenance));
  assert.equal(g.diversity.status, 0, gateReason(g.diversity));
  // The quiet aspects' headings are present with their marker and contribute no
  // story line, so this is the "quiet or not" half of the assertion.
  assert.match(g.provenance.stdout, /^story lines: 12 /m);
});

// ---------------------------------------------------------------------------
// A5 F45 - zero story lines is a refusal, not a pass.
// ---------------------------------------------------------------------------

test('a briefing with zero story lines is refused (F45)', (t) => {
  const md = ['# Daily Briefing / 每日简报 - 2026-10-11', '_m_', '',
    '## Top stories / 今日要闻', '',
    '## Market snapshot / 市场快照', '| A | B |', '|---|---|', '| 1 | 2 |', '',
    '## Coverage note / 覆盖说明', '- Window: none.', '',
  ].join('\n');
  const f = writeFixture(t, md, 'empty.md');
  const g = runScript('check-provenance.mjs', [f.path], { cwd: f.dir });
  assert.match(g.stdout, /story lines: 0/);
  assert.notEqual(g.status, 0, 'a briefing with zero story lines must not print PROVENANCE: OK');
  assert.ok(!/PROVENANCE: OK/.test(g.stdout), 'the passing verdict must be gone: ' + g.stdout);
});

// ---------------------------------------------------------------------------
// A6 F40/F14 - the Coverage note is dash bullets, none longer than 200 chars.
// ---------------------------------------------------------------------------

test('a Coverage-note line that is not a dash bullet is refused, naming the line (F40/F14)', (t) => {
  const note = ['- Window: 2026-10-10 08:00 -> 2026-10-11 08:00 Asia/Shanghai.',
    'Quiet aspects: none.'].join('\n');
  const f = writeFixture(t, fixtureMd({ note }), 'flush.md');
  const g = runScript('check-provenance.mjs', [f.path], { cwd: f.dir });
  assert.notEqual(g.status, 0, 'a flush paragraph in the note must be refused: ' + gateReason(g));
  assert.match(gateReason(g), /line\s+\d+/, 'the refusal must name the offending line');
});

test('a Coverage-note line longer than 200 characters is refused, naming the line (F14)', (t) => {
  const long = '- Stale rows: ' + 'synthetic filler '.repeat(14) + 'end.';
  assert.ok(long.length > 200, 'the fixture line must exceed the bound');
  const f = writeFixture(t, fixtureMd({ note: noteText(7) + '\n' + long }), 'long.md');
  const g = runScript('check-provenance.mjs', [f.path], { cwd: f.dir });
  assert.notEqual(g.status, 0, 'a 200+ character note line must be refused: ' + gateReason(g));
  assert.match(gateReason(g), /line\s+\d+/, 'the refusal must name the offending line');
});

test('a compliant Coverage note passes (F14)', (t) => {
  const f = writeFixture(t, fixtureMd(), 'note-ok.md');
  const g = runScript('check-provenance.mjs', [f.path], { cwd: f.dir });
  assert.equal(g.status, 0, gateReason(g));
});

// ---------------------------------------------------------------------------
// A7 F13 - the distinct-stories figure is computed and printed.
// ---------------------------------------------------------------------------

test('the first line carries a distinct-stories figure the ruling defines (F13)', (t) => {
  const f = writeFixture(t, fixtureMd(), 'distinct.md');
  const g = runScript('check-provenance.mjs', [f.path], { cwd: f.dir });
  assert.equal(g.status, 0, gateReason(g));
  const first = g.stdout.split('\n')[0];
  const m = /distinct stories: (\d+)/.exec(first);
  assert.ok(m, 'the first line must carry a distinct-stories figure; it reads: ' + first);
  // Unique titles across Top stories, Global and China: Top story alpha, Top
  // story beta, Global economy alpha, Global economy beta, Global politics
  // alpha, and the three China stories = 8. Top story alpha's second Top-stories
  // line is the same story, and the Watchlist re-print does not count.
  assert.equal(Number(m[1]), 8, 'distinct stories must be the unique titles across the three sections');
});

// ---------------------------------------------------------------------------
/** Busy-wait until the loopback server has written its port, then read it. */
function waitForPort(file, timeoutMs = 15000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (existsSync(file)) {
      const text = readText(file).trim();
      if (text) return text;
    }
    sleepSync(50);
  }
  throw new Error('the loopback server never wrote ' + file);
}

/** A synchronous sleep, so the fixture wait stays inside the test body. */
function sleepSync(ms) {
  const shared = new SharedArrayBuffer(4);
  Atomics.wait(new Int32Array(shared), 0, 0, ms);
}

// B1 F10 - the oversize refusal is surfaced, not swallowed by the curl fallback.
// ---------------------------------------------------------------------------

test('an over-cap feed body surfaces the cap refusal instead of the curl fallback (F10)', (t) => {
  const dir = tempDir(t);
  // A body over the 16 MiB declared-length cap. The server never sends it, so
  // the test costs nothing: the cap is a predicate on the declared length.
  const server = writeText(join(dir, 'server.mjs'), [
    "import { createServer } from 'node:http';",
    "import { writeFileSync } from 'node:fs';",
    'const PORT_FILE = process.env.PORT_FILE;',
    'const server = createServer((req, res) => {',
    "  res.writeHead(200, { 'content-type': 'application/rss+xml', 'content-length': String(20 * 1024 * 1024) });",
    "  res.write('<rss><channel><title>oversize</title>'); res.end();",
    '});',
    "server.listen(0, '127.0.0.1', () => {",
    '  writeFileSync(PORT_FILE, String(server.address().port));',
    '  setInterval(() => {}, 60000);',
    '});',
  ].join('\n'));
  const portFile = join(dir, 'port');
  const srv = spawn(process.execPath, [server], { env: { ...process.env, PORT_FILE: portFile }, stdio: 'ignore' });
  t.after(() => { try { srv.kill(); } catch { /* already gone */ } });
  const port = waitForPort(portFile);
  const out = join(dir, '.feeds.json');
  const res = runScript('fetch-feeds.mjs',
    ['--only', '--feeds', 'http://127.0.0.1:' + port + '/rss', '--out', out], { timeout: 30000 });
  const all = gateReason(res);
  assert.ok(!/curl:/.test(all), 'the refusal must be surfaced, not the curl fallback: ' + all);
  assert.ok(!/ENOBUFS|maxBuffer/i.test(all),
    'the refusal must not fail through the curl fallback: ' + all);
  assert.ok(!existsSync(out) || !/oversize/.test(readText(out)),
    'the fallback body must not be recorded as the feed body');
});

// ---------------------------------------------------------------------------
// B2 F39 - the effective fetch bound is computed from one named source.
// ---------------------------------------------------------------------------

test('the reported fetch timeout is the effective bound, floor included (F39)', (t) => {
  const dir = tempDir(t);
  // A closed port fails fast on both transports, so the run is cheap; the
  // reported bound is what the run would really wait per attempt.
  const res = runScript('fetch-page.mjs', ['http://127.0.0.1:1/', '--timeout', '1000', '--retries', '1'],
    { cwd: dir, timeout: 30000 });
  const payload = jsonOf(res.stdout);
  const effective = payload.effectiveTimeoutMs ?? payload.timeoutMs;
  assert.ok(Number.isFinite(effective), 'the payload must report the bound it used: ' + res.stdout.slice(0, 200));
  // fetch-page.mjs gives curl -m ceil(effectiveTimeoutMs(ms) / 1000) seconds (line 743),
  // where effectiveTimeoutMs() is max(TIMEOUT_FLOOR_MS = 5000, ms) (lines 111-114), so the
  // effective bound of a --timeout 1000 is 5000 ms, not 1000. Reporting 1000 is
  // the silent lie the documentation already contradicts.
  assert.ok(effective >= 5000,
    'a --timeout 1000 must be reported as clamped to the 5 s floor, not as 1000; the payload said ' + effective);
  const big = runScript('fetch-page.mjs', ['http://127.0.0.1:1/', '--timeout', '30000', '--retries', '1'],
    { cwd: dir, timeout: 30000 });
  const bigPayload = jsonOf(big.stdout);
  assert.equal(bigPayload.effectiveTimeoutMs ?? bigPayload.timeoutMs, 30000,
    'a --timeout above the floor is reported unchanged');
});

test('one document names the source of truth for the fetch bound (F39)', () => {
  const texts = ['reference/output-contract.md', 'reference/research-input.md', 'SKILL.md']
    .map((rel) => doc(rel)).join('\n');
  assert.match(texts, /(one|single) source of truth|source of truth/i,
    'the documents must name one source of truth for the per-attempt bound');
  assert.match(texts, /max\(5\s*5?[^)]{0,40}--timeout\)|max\(\s*5\s*(?:s|sec|seconds)[^)]{0,40}--timeout/i,
    'and state the bound as max(5 s, --timeout)');
});

// ---------------------------------------------------------------------------
// B3 F26 - fetch-feeds validates the scheme and never lets a dash reach curl.
// ---------------------------------------------------------------------------

test('fetch-feeds refuses a --feeds value that is not http(s) (F26)', (t) => {
  const dir = tempDir(t);
  for (const bad of ['ftp:/example.com/feed.xml', 'file:/etc/passwd', 'notaurl', 'example.com/rss']) {
    const res = runScript('fetch-feeds.mjs', ['--only', '--feeds', bad, '--out', join(dir, '.feeds.json')],
      { cwd: dir, timeout: 30000 });
    assert.equal(res.status, 2, bad + ' must be a usage error: ' + gateReason(res));
    assert.match(gateReason(res), /http/i, bad + ' must be named as not an http(s) URL');
  }
});

test('a --feeds value beginning with a dash never reaches curl as an option (F26)', (t) => {
  const dir = tempDir(t);
  const out = join(dir, '.feeds.json');
  const res = runScript('fetch-feeds.mjs', ['--only', '--feeds', '-o', '--out', out],
    { cwd: dir, timeout: 30000 });
  // '-o' is not http(s): it is refused as a usage error, and either way curl
  // must never have read it as an output flag. A relative -o would be honoured
  // in this cwd (the argv is absolute: node script ... --out out), so the
  // would-be channel-2 file is the observable proof.
  assert.equal(res.status, 2, 'a non-http(s) --feeds value must be refused: ' + gateReason(res));
  assert.ok(!existsSync(join(dir, '-o')),
    'curl must never have written through a value that began with a dash');
});

// ---------------------------------------------------------------------------
// B4 F42 - update dedupes inside one --items batch.
// ---------------------------------------------------------------------------

test('update keeps a repeated (date,title) from one batch once, with its notice (F42)', (t) => {
  const dir = tempDir(t);
  const statePath = writeText(join(dir, 'state.json'), JSON.stringify({
    version: 2, updatedAt: '2026-10-10T00:00:00.000Z', lastBriefingAt: '2026-10-10T00:00:00.000Z',
    lastBriefingDate: '2026-10-10', window: { label: 'x' }, plannedWindow: null, items: [],
  }, null, 2) + '\n');
  const twin = { title: 'Twin headline', section: 'global', aspect: 'Economy', outlet: 'BBC',
    primaryUrl: 'https://www.bbc.co.uk/news/twin', flags: ['new'], watch: false };
  const itemsPath = writeText(join(dir, 'items.json'), JSON.stringify([twin, twin], null, 2) + '\n');
  const res = runScript('update-state.mjs', ['update', '--state', statePath, '--items', itemsPath,
    '--date', '2026-10-11', '--force'], { cwd: dir });
  assert.equal(res.status, 0, gateReason(res));
  const stored = JSON.parse(readText(statePath));
  const twins = stored.items.filter((it) => it.title === 'Twin headline' && it.date === '2026-10-11');
  assert.equal(twins.length, 1, 'the batch must be deduped within itself, not only against the index');
  assert.match(res.stderr, /kept once|already in the index/,
    'the neutral notice must still be printed: ' + res.stderr);
});

// ---------------------------------------------------------------------------
// B5 F44 - plan does not adopt an abandoned run window.
// ---------------------------------------------------------------------------

test('plan refuses a plannedWindow far behind this run start, and replay still reuses (F44)', (t) => {
  const dir = tempDir(t);
  const runStart = writeText(join(dir, '.run-start'), '');
  const now = Date.now();
  const behind = new Date(now - 2 * 3600000).toISOString();
  const state = {
    version: 2, updatedAt: new Date(now - 20 * 3600000).toISOString(),
    lastBriefingAt: null, lastBriefingDate: null, window: { label: 'x' }, items: [],
    plannedWindow: {
      since: new Date(now - 25 * 3600000).toISOString(),
      until: behind,
      hours: 23, label: 'abandoned',
    },
  };
  const statePath = writeText(join(dir, 'state.json'), JSON.stringify(state, null, 2) + '\n');
  const res = runScript('update-state.mjs', ['plan', '--state', statePath, '--run-start', runStart], { cwd: dir });
  assert.equal(res.status, 0, gateReason(res));
  const planned = JSON.parse(res.stdout).window;
  assert.ok(Date.parse(planned.until) > Date.parse(behind) + 30 * 60000,
    'an abandoned window two hours behind the run start must not be adopted: ' + JSON.stringify(planned));
  const after = JSON.parse(readText(statePath));
  assert.ok(Date.parse(after.plannedWindow.until) > Date.parse(behind),
    'the state must carry the fresh window, not the abandoned one');

  // The same-run replay is the reason the reuse exists: a record whose end is
  // the run start mark itself is still reused, not recomputed.
  const same = Object.assign({}, state, {
    plannedWindow: {
      since: new Date(now - 23 * 3600000).toISOString(),
      until: new Date(now).toISOString(),
      hours: 23, label: 'this run',
    },
  });
  const samePath = writeText(join(dir, 'same.json'), JSON.stringify(same, null, 2) + '\n');
  const replay = runScript('update-state.mjs', ['plan', '--state', samePath, '--run-start', runStart], { cwd: dir });
  assert.equal(replay.status, 0, gateReason(replay));
  assert.equal(Date.parse(JSON.parse(replay.stdout).window.until), Date.parse(same.plannedWindow.until),
    'a same-run replay must still reuse its recorded window');
});

// ---------------------------------------------------------------------------
// B6 F30 - an alternate needs corroboration, a URL and how its title was got.
// ---------------------------------------------------------------------------

const ALT_BASE = {
  section: 'global', aspect: 'Economy', headline: 'A synthetic headline',
  sourceTitle: 'A synthetic headline', outlet: 'BBC',
  primaryUrl: 'https://www.bbc.co.uk/news/a', publishedAt: '2026-10-06 09:30',
  dateSource: 'datePublished', provenance: 'full', textLength: 900, flags: ['new'], keyFacts: ['a fact'],
};

function altRecord(extra) {
  return Object.assign({}, ALT_BASE, {
    corroboratingOutlet: 'SCMP', altTitle: 'The alternate own title',
    altUrl: 'https://www.scmp.com/news/alt',
  }, extra);
}

test('an alternate without its title provenance is refused (F30)', (t) => {
  const dir = tempDir(t);
  const path = writeText(join(dir, 'rec.json'), JSON.stringify([altRecord({})], null, 2) + '\n');
  const res = runScript('check-research.mjs', [path], { cwd: dir });
  assert.notEqual(res.status, 0,
    'a fabricated altTitle with an unreachable altUrl must not pass: ' + gateReason(res));
  assert.match(gateReason(res), /altTitle|obtained|gateNote/i,
    'the refusal must say how the alternate title has to be evidenced');
});

test('an alternate whose altUrl is not absolute http(s) is refused (F30)', (t) => {
  // VACUOUS HALF (fix round 9, measured): PASSES on every revision of this file's
  // history. The fixture builds the alternate with altRecord(), which supplies
  // corroboratingOutlet and altTitle and no gateNote, so at 554bbad the record is
  // refused by the missing-gateNote rule for reasons that have nothing to do with
  // altUrl - the assertion below holds whether or not altUrl is checked at all.
  // The alternate property is carried by "an alternate without its title
  // provenance is refused (F30)", which is RED at 554bbad and 2d83943.
  const dir = tempDir(t);
  const path = writeText(join(dir, 'rec.json'),
    JSON.stringify([altRecord({ altUrl: 'www.scmp.com/news/alt' })], null, 2) + '\n');
  const res = runScript('check-research.mjs', [path], { cwd: dir });
  assert.notEqual(res.status, 0, 'a relative altUrl must not pass: ' + gateReason(res));
  assert.match(gateReason(res), /altUrl/, 'and the refusal must name altUrl');
});

test('an alternate missing its corroborating outlet is refused (F30)', (t) => {
  // VACUOUS HALF (fix round 9, measured): PASSES on every revision of this file's
  // history, for the same reason as the altUrl case beside it - altRecord() sets
  // no gateNote, so the record is refused for the missing gateNote whatever this
  // case does to corroboratingOutlet. Carried by "an alternate without its title
  // provenance is refused (F30)", RED at 554bbad and 2d83943.
  const dir = tempDir(t);
  const rec = altRecord({});
  delete rec.corroboratingOutlet;
  const path = writeText(join(dir, 'rec.json'), JSON.stringify([rec], null, 2) + '\n');
  const res = runScript('check-research.mjs', [path], { cwd: dir });
  assert.notEqual(res.status, 0, 'the three alt fields are all-or-nothing: ' + gateReason(res));
  assert.match(gateReason(res), /corroboratingOutlet/, 'and the refusal must name the missing field');
});

test('a fully evidenced alternate passes (F30)', (t) => {
  const dir = tempDir(t);
  const rec = altRecord({ gateNote: 'alt title taken from the outlet own RSS item title, pubDate in-window' });
  const path = writeText(join(dir, 'rec.json'), JSON.stringify([rec], null, 2) + '\n');
  const res = runScript('check-research.mjs', [path], { cwd: dir });
  assert.equal(res.status, 0, gateReason(res));
});

// ---------------------------------------------------------------------------
// B7 F19 - the entity table decodes the named and numeric forms.
// ---------------------------------------------------------------------------

const ENTITY_CASES = [
  ['ldquo/rdquo', 'The “synthetic” story', 'The &ldquo;synthetic&rdquo; story'],
  ['lsquo/rsquo', 'The ‘synthetic’ story', 'The &lsquo;synthetic&rsquo; story'],
  ['bdquo', 'The „synthetic“ story', 'The &bdquo;synthetic&ldquo; story'],
  ['ndash', 'The 2026–10 synthetic story', 'The 2026&ndash;10 synthetic story'],
  ['mdash', 'The 2026—10 synthetic story', 'The 2026&mdash;10 synthetic story'],
  ['hellip', 'The synthetic story…', 'The synthetic story&hellip;'],
  ['times', 'The 3×3 synthetic grid', 'The 3&times;3 synthetic grid'],
  ['middot', 'The synthetic·story', 'The synthetic&middot;story'],
  ['bull', 'The synthetic • story', 'The synthetic &bull; story'],
  ['nbsp', 'The synthetic story here', 'The synthetic&nbsp;story here'],
  ['numeric &#8217;', 'The synthetic’s story', 'The synthetic&#8217;s story'],
  ['numeric &#x201C;', 'The “synthetic story', 'The &#x201C;synthetic story'],
];

// WHICH OF THESE ACTUALLY DISCRIMINATE - measured, not assumed. Every case here
// runs the SHIPPED check-research.mjs, so a case can only fail if the gate (a)
// accepts the record's structure and (b) compares the headline against
// sourceTitle. At 554bbad and 2d83943, NINE of the twelve cases are RED - the
// nine whose sourceTitle is written with an entity reference the decoder has to
// resolve. The other THREE are VACUOUS HALVES (fix round 9):
//
//   ['nbsp',           'The synthetic story here', 'The synthetic&nbsp;story here'],
//   ['numeric &#8217;', 'The synthetic’s story',   'The synthetic&#8217;s story'],
//   ['numeric &#x201C;', 'The “synthetic story',   'The &#x201C;synthetic story'],
//
// Their sourceTitle is ALREADY the decoded text (and the nbsp headline differs
// from it by an ordinary space), so the comparison succeeds whether or not the
// entity table exists. They are kept as the decoder's negative controls - each
// asserts that text that is not an entity reference is not mangled - and they are
// NOT evidence that the table decodes anything. The discriminating half is the
// nine RED cases above, ldquo/rdquo through bull.
for (const [label, headline, sourceTitle] of ENTITY_CASES) {
  test('the entity table decodes ' + label + ' for the headline comparison (F19)', (t) => {
    const dir = tempDir(t);
    const rec = Object.assign({}, ALT_BASE, { headline, sourceTitle });
    const path = writeText(join(dir, 'rec.json'), JSON.stringify([rec], null, 2) + '\n');
    const res = runScript('check-research.mjs', [path], { cwd: dir });
    assert.equal(res.status, 0, 'the decoded headline must match the escaped title: ' + gateReason(res));
  });
}

test('the undecoded form and a genuinely rewritten headline still fail (F19)', (t) => {
  // STRENGTHENED (fix round 9). As it stood this case PASSED on every revision of
  // this file's history, including 554bbad and 2d83943 - and it passed for the
  // wrong reason: ALT_BASE carries no altUrl, no altTitle, no corroboratingOutlet
  // and no gateNote, so check-research refuses the record under the alternate
  // block's all-or-nothing rule BEFORE any headline comparison happens, and every
  // status assertion below then held whatever the comparison did. The record is
  // now a COMPLETE alternate (altRecord()), whose only open question is the
  // headline comparison, so a refusal below can only be the comparison's own.
  const dir = tempDir(t);
  const gateNote = 'alt title taken from the outlet own RSS item title, pubDate in-window';
  const same = Object.assign({}, altRecord({ gateNote }), {
    headline: 'The &ldquo;synthetic&rdquo; story', sourceTitle: 'The &ldquo;synthetic&rdquo; story',
  });
  const path = writeText(join(dir, 'rec.json'), JSON.stringify([same], null, 2) + '\n');
  const res = runScript('check-research.mjs', [path], { cwd: dir });
  assert.equal(res.status, 0, 'the same undecoded string on both sides is a match: ' + gateReason(res));
  const bad = Object.assign({}, altRecord({ gateNote }), {
    headline: 'The &ldquo;synthetic&rdquo; story', sourceTitle: 'A different title entirely',
  });
  const badPath = writeText(join(dir, 'bad.json'), JSON.stringify([bad], null, 2) + '\n');
  const res2 = runScript('check-research.mjs', [badPath], { cwd: dir });
  assert.notEqual(res2.status, 0, 'a rewritten headline must still be refused: ' + gateReason(res2));
  assert.match(gateReason(res2), /headline/, 'and the refusal must name the headline field');
});

// ---------------------------------------------------------------------------
// B8 F21 - the headline-mismatch refusal carries the remedy.
// ---------------------------------------------------------------------------

test('the headline-mismatch refusal carries the remedy (F21)', (t) => {
  const dir = tempDir(t);
  const rec = Object.assign({}, ALT_BASE, {
    headline: 'A headline the run rewrote', sourceTitle: 'The publisher own headline',
  });
  const path = writeText(join(dir, 'rec.json'), JSON.stringify([rec], null, 2) + '\n');
  const res = runScript('check-research.mjs', [path], { cwd: dir });
  assert.notEqual(res.status, 0, gateReason(res));
  const all = gateReason(res);
  const remedy = /verbatim|exactly as the page|adopt the (page|source|publisher)/i.test(all)
    || /research-input\.md|headline row/i.test(all);
  assert.ok(remedy, 'the refusal must carry the remedy or point at the reference line that states it: ' + all);
  assert.match(all, /separator|trailing outlet|outlet name/i,
    'the remedy must name the trailing-outlet-name allowance: ' + all);
});

// ---------------------------------------------------------------------------
// B9 F25 - the ledger failures[] and its kind, and nonArticlePageFetches.
// ---------------------------------------------------------------------------

test('the ledger schema gives failures[] a kind and a home for 200 non-article pages (F25)', () => {
  const research = doc('reference/research-input.md');
  assert.match(research, /kind[^\n]{0,160}(article|probe)|(article|probe)[^\n]{0,160}kind/i,
    'every failures[] entry must carry kind (article | probe)');
  assert.match(research, /nonArticlePageFetches/,
    'a 200 non-article page needs its own named home, nonArticlePageFetches');
  assert.match(research,
    /failures\b[^\n]{0,300}(non-?200|errored|failed|refused)|(non-?200|errored)[^\n]{0,200}failures/i,
    'failures[] must be stated to carry only non-200/errored fetches');
  assert.match(research,
    /200[^\n]{0,240}non-?article[^\n]{0,240}nonArticlePageFetches|nonArticlePageFetches[^\n]{0,240}200/i,
    'and a 200 non-article page must be stated to belong there, never in failures');
});

// ---------------------------------------------------------------------------
// C1 F49 - every sh fence in SKILL.md and README.md runs as printed.
// ---------------------------------------------------------------------------

/** Every fenced block in a document, as { ch, lang, body, line }. */
function fences(src) {
  const lines = src.split('\n');
  const out = [];
  let open = null;
  for (let i = 0; i < lines.length; i++) {
    const m = /^\s{0,3}(`{3,}|~{3,})\s*([A-Za-z0-9_-]*)\s*$/.exec(lines[i]);
    if (open) {
      if (m && m[1][0] === open.ch[0] && m[1].length >= open.ch.length) {
        out.push({ ch: open.ch[0], lang: open.lang, body: lines.slice(open.at + 1, i).join('\n'), line: open.at + 1 });
        open = null;
      }
      continue;
    }
    if (m) open = { ch: m[1], lang: m[2], at: i };
  }
  return out;
}

test('every sh fence hands its own commands real values, never a placeholder (F49)', () => {
  for (const rel of ['SKILL.md', 'README.md']) {
    for (const f of fences(doc(rel))) {
      if (f.lang !== 'sh') continue;
      const bare = /<(SINCE|UNTIL|DATE|URL)>/.exec(f.body);
      assert.ok(bare === null, rel + ':' + f.line + ' hands its own command the placeholder ' + (bare ? bare[0] : '') + '; the shell reads it as a stdin redirect instead of a value');
    }
  }
});

test('every --since in a sh fence is quoted or a literal instant (F49)', () => {
  for (const rel of ['SKILL.md', 'README.md']) {
    for (const f of fences(doc(rel))) {
      if (f.lang !== 'sh') continue;
      for (const m of f.body.matchAll(/--since\s+(\S+)/g)) {
        assert.match(m[1], /^"|^'|^\d{4}-\d{2}-\d{2}T/,
          rel + ':' + f.line + ' passes --since ' + m[1] + ' unquoted; a code block that is not runnable is not documentation');
      }
    }
  }
});

// ---------------------------------------------------------------------------
// C2 F48 - the documented Step 7 chmod line tolerates the absent run report.
// ---------------------------------------------------------------------------

test('the Step 7 chmod fence exits 0 with no .run-report.md and leaves 0600 (F48)', (t) => {
  const skill = doc('SKILL.md');
  const step7 = skill.slice(skill.indexOf('### Step 7'), skill.indexOf('## 5. Output contract'));
  const all = fences(skill).filter((f) => f.lang === 'sh' && /chmod\s+600/.test(f.body));
  assert.ok(all.length >= 1, 'Step 7 must keep its chmod 600 fence');
  const fence = all[all.length - 1];
  const dir = tempDir(t);
  // The six artifacts the run always writes. .run-report.md is documented as
  // optional and is deliberately absent, which is the case the fence must survive.
  const always = ['.markets.json', '.feeds.json', '.items.json', 'briefing-state.json',
    '.fetch-ledger.json', '.state-seed.json'];
  for (const name of always) { writeText(join(dir, name), 'x\n'); chmodSync(join(dir, name), 0o644); }
  const script = join(dir, 'step7.sh');
  writeText(script, fence.body + '\n');
  const res = spawnSync('bash', [script], { cwd: dir, env: { ...process.env, OUT: dir }, encoding: 'utf8' });
  assert.equal(res.status, 0, 'the chmod line must exit 0 when .run-report.md is absent: '
    + String(res.stderr || '') + ' status ' + res.status);
  for (const name of always) {
    assert.equal(statSync(join(dir, name)).mode & 0o777, 0o600, name + ' must be re-asserted 0600');
  }
  assert.ok(!existsSync(join(dir, '.run-report.md')), 'the test set up the documented-absent case');
});

// ---------------------------------------------------------------------------
// C4 F51 - the gate-shape block is byte-accurate.
// ---------------------------------------------------------------------------

test('the gate-shape block in the contract is byte-accurate, with no trailing period (F51)', (t) => {
  const dir = tempDir(t);
  const path = writeText(join(dir, 'briefing.md'), fixtureMd());
  const res = runScript('check-provenance.mjs', [path], { cwd: dir });
  assert.equal(res.status, 0, gateReason(res));
  const first = res.stdout.split('\n')[0];
  // The four counts in order, then the distinct-stories figure F13 adds on the same line.
  assert.match(first, /^story lines: \d+ \| full: \d+ \| feed: \d+ \| link: \d+(\s*\| distinct stories: \d+)?.*$/, 'the gate prints the four counts in order, then the distinct figure: ' + first);
  assert.ok(!/\.$/.test(first), 'the gate prints no trailing period: ' + first);
  const contract = doc('reference/output-contract.md');
  const at = contract.indexOf('The gate');
  assert.ok(at >= 0, 'the contract must keep the sentence that introduces the gate shape');
  const block = contract.slice(at).split('\n').find((l) => l.trim().startsWith('story lines:'));
  assert.ok(block, 'the contract must carry the gate shape beside that sentence');
  assert.match(block.trim(), /^story lines: \d+ \| full: \d+ \| feed: \d+ \| link: \d+$/,
    'the quoted shape must be the exact shape the gate prints: ' + JSON.stringify(block));
  assert.ok(!/\.$/.test(block.trim()),
    'the gate never prints a trailing period, and the contract must quote it byte for byte: ' + JSON.stringify(block));
});

// ---------------------------------------------------------------------------
// C5 F46 - the two hidden run artifacts are ignored like the other five.
// ---------------------------------------------------------------------------

test('.gitignore ignores .run-report.md and .state-seed.json with the other run artifacts (F46)', (t) => {
  const dir = tempDir(t);
  const git = (args) => spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
  assert.equal(git(['init', '-q']).status, 0, 'git init must succeed in the scratch dir');
  writeText(join(dir, '.gitignore'), doc('.gitignore'));
  const res = git(['check-ignore', '--', '.run-report.md', '.state-seed.json']);
  assert.equal(res.status, 0,
    'both hidden run artifacts must be ignored, or an in-tree run leaves a non-deliverable a git add -A would commit: '
    + String(res.stdout || '') + String(res.stderr || ''));
  const ignored = res.stdout.split('\n').map((s) => s.trim()).filter(Boolean).sort();
  assert.deepEqual(ignored, ['.run-report.md', '.state-seed.json'],
    'git check-ignore must name exactly the two hidden run artifacts');
});

// ---------------------------------------------------------------------------
// C6 F47 - README does not attribute the agent-written ledger to the scripts.
// ---------------------------------------------------------------------------

test('README attributes .fetch-ledger.json to the agent, not to the scripts (F47)', () => {
  const readme = doc('README.md');
  const modeSentences = readme.split(/(?<=[.;])\s+/).filter((s) => /0600|0644/.test(s));
  assert.ok(modeSentences.length > 0, 'README must keep its mode sentence');
  for (const s of modeSentences) {
    assert.ok(!/scripts\s+write|written by the scripts/i.test(s),
      'README must not call .fetch-ledger.json a file the scripts write: ' + s.trim());
  }
  const mode = modeSentences.join(' ');
  assert.match(mode, /agent/i,
    'the mode sentence must name the agent as the writer of its own files: ' + mode);
  for (const name of ['.fetch-ledger.json', '.run-report.md', '.state-seed.json']) {
    assert.ok(mode.includes(name), name + ' must stay in the 0600 set: ' + mode);
  }
});

// ---------------------------------------------------------------------------
// Fix round 3 - F53, F55, F56, F57. Every test in this section FAILS on the
// tree as it stands (7cfc898) for the finding its name states, and PASSES once
// the round-3 fix carries the ruling.
// ---------------------------------------------------------------------------

/** The live story cards of a rendered briefing, one string per story list item. */
function liveStoryCards(html) {
  const cards = [];
  let rest = html;
  for (;;) {
    const at = rest.indexOf('<li class="story"');
    if (at < 0) break;
    const end = rest.indexOf('</li>', at);
    cards.push(end < 0 ? rest.slice(at) : rest.slice(at, end));
    if (end < 0) break;
    rest = rest.slice(end);
  }
  return cards;
}

const GHOST_STORY = '- **GHOST STORY INJECTED** - nobody counted this. '
  + '[src:Ghost Wire 2026-10-11 08:00](https://ghost.example/1) #new [prov:link]';

/**
 * A contract-shaped briefing whose Coverage note quotes a fenced block that a
 * crafted closing line - the fence characters followed by an info string -
 * appears to end. The quoted block carries a section heading and a story line
 * with its own outbound link; the last line is the bare close the gates honour.
 */
function fenceInfoStringMd(fence) {
  const crafted = [
    fence + 'text',
    'quoted text in a fence',
    fence + 'md',                    // an info string: a close for the renderer alone
    '## Watchlist / 持续关注',        // injected section
    GHOST_STORY,                     // injected story card with a live outbound link
    fence,                           // the bare close the gates honour
  ].join('\n');
  return fixtureMd({ note: crafted + '\n' + noteText(7) });
}

// F53 - render-html.mjs closes a fence on any fenceAt() match, so a closing
// line carrying an info string closes the block FOR THE RENDERER while
// sections.mjs closesFence() still reads that line as fence CONTENT. The gates
// then measure a document the delivered HTML does not match: the HTML carries a
// section and a story card no gate counted and the index never holds.
for (const fence of [BACKTICK_FENCE, '~~~']) {
  const label = fence === '~~~' ? 'tilde' : 'backtick';
  test('a ' + label + '-fence closing line with an info string leaves the renderer and the gates in agreement (F53)', (t) => {
    const f = writeFixture(t, fenceInfoStringMd(fence), 'info-string-close.md');
    const g = runGates(f.path, f.dir);
    const counted = /^story lines: (\d+)/m.exec(g.provenance.stdout);
    assert.ok(counted, 'check-provenance must print its story-line count: ' + gateReason(g.provenance));
    const gateStoryLines = Number(counted[1]);
    const rendered = jsonOf(g.render.stdout).storyLines;
    const cards = liveStoryCards(readText(join(f.dir, 'out.html')));
    const ghostCards = cards.filter((card) => /GHOST STORY INJECTED/.test(card));
    const accepted = g.provenance.status === 0 && g.diversity.status === 0 && g.items.status === 0;

    // The end state is agreement, and it has exactly two shapes: the gates
    // accept and the injected block is inert everywhere - so the HTML publishes
    // only what they counted - or a gate refuses the document outright. What is
    // never allowed is a gate saying OK while the deliverable publishes a
    // section and a story card no gate counted and the index never holds.
    if (accepted) {
      assert.equal(ghostCards.length, 0,
        'check-provenance said OK while the renderer published the injected story as a live card');
      assert.equal(rendered, gateStoryLines,
        'the renderer published ' + rendered + ' live story lines while the gate counted ' + gateStoryLines);
      const indexed = JSON.parse(readText(join(f.dir, 'items.json'))).map((it) => it.title);
      assert.ok(!indexed.includes('GHOST STORY INJECTED'),
        'the injected story must never be live in the deliverable without being indexed and counted');
    } else {
      const refused = [g.provenance, g.diversity, g.items].filter((r) => r.status !== 0);
      assert.ok(refused.every((r) => /line\s*\d+/i.test(gateReason(r))),
        'the crafted block must be refused by name, not silently: ' + refused.map(gateReason).join(' | '));
    }
  });
}

// F55 - render-html.mjs exits 1 on a usage error while every sibling exits 2,
// the code the gates document for "a refusal to evaluate, distinct from a
// briefing that violates a rule".
test("render-html's usage exit code matches its siblings' convention (F55)", () => {
  const siblings = ['check-provenance.mjs', 'check-diversity.mjs', 'md-to-items.mjs'];
  const expected = runScript(siblings[0], []);
  for (const name of siblings) {
    const res = runScript(name, []);
    assert.equal(res.status, 2, name + ' must exit 2 on a usage error: ' + gateReason(res));
    assert.match(gateReason(res), /usage/i, name + ' must print its usage line: ' + gateReason(res));
  }
  assert.equal(expected.status, 2, 'the siblings must agree on the usage convention');
  const noArgs = runScript('render-html.mjs', []);
  assert.match(gateReason(noArgs), /usage/i, 'render-html must still print its usage line');
  assert.equal(noArgs.status, expected.status,
    'render-html exited ' + noArgs.status + ' on a usage error while ' + siblings.join(', ')
    + ' exit ' + expected.status + ': ' + gateReason(noArgs));
});

// F56 - reference/output-contract.md says the note's prose never quotes marker
// syntax - [prov:...], [src:], [alt:], [find:] - and no gate refuses it, while
// the shipped example quotes [find:] and [alt:] and passes check-provenance.
const MARKER_SYNTAX = /\[(?:prov|src|alt|find):/;

/** The note's own lines: non-blank, non-indented, between its heading and the next section. */
function coverageNoteLines(md) {
  const out = [];
  let inNote = false;
  for (const line of md.split(/\r?\n/)) {
    if (/^##\s/.test(line)) { inNote = /coverage note|覆盖说明/i.test(line); continue; }
    if (!inNote || !line.trim() || /^[ \t]/.test(line)) continue;
    out.push(line);
  }
  return out;
}

test('check-provenance refuses a Coverage-note line that quotes marker syntax, naming the line (F56)', (t) => {
  for (const marker of ['[prov:full]', '[src:EXAMPLE WIRE]', '[alt:EXAMPLE POST]', '[find:]']) {
    const note = noteText(7).split('\n');
    note.push('- Provenance note: the ' + marker + ' case is described in words here.');
    const f = writeFixture(t, fixtureMd({ note: note.join('\n') }), 'marker-note.md');
    const res = runScript('check-provenance.mjs', [f.path], { cwd: f.dir });
    assert.notEqual(res.status, 0,
      'a Coverage-note line quoting ' + marker + ' must be refused: ' + gateReason(res));
    assert.match(gateReason(res), /line\s*\d+/i,
      'the refusal must name the note line it refuses: ' + gateReason(res));
  }
});

test("the shipped example's Coverage note quotes no marker syntax, so the gate accepts it (F56)", () => {
  const example = doc('examples/sample-briefing.md');
  const noteLines = coverageNoteLines(example);
  assert.ok(noteLines.length > 0, 'the example must keep its Coverage note');
  const quoting = noteLines.filter((line) => MARKER_SYNTAX.test(line));
  assert.deepEqual(quoting, [],
    "the contract forbids marker syntax in the note's prose, and the example the skill tells runs to copy quotes it");
  const res = runScript('check-provenance.mjs', [join(SKILL_ROOT, 'examples', 'sample-briefing.md')]);
  assert.equal(res.status, 0,
    'the example must still pass check-provenance once the note line is rewritten in words: ' + gateReason(res));
});

// F57 - the index dedupes by (date,title) on append, but update-state.mjs never
// de-duplicates the stored items array, so the invariant it claims holds of the
// delivered state does not. The invariant is maintained ON WRITE, in a scratch
// state: the production briefings/ directory is never the target of the run.
test('update collapses a stored (date,title) duplicate on write, keeping the newest lastSeen (F57)', (t) => {
  const dir = tempDir(t);
  const base = Date.now() - 86400000;
  const dupDate = new Date(base - 3 * 3600000).toISOString().slice(0, 10);
  const older = new Date(base - 3 * 3600000).toISOString();
  const newer = new Date(base + 3600000).toISOString();
  const stored = (lastSeen, title, extra = {}) => Object.assign({
    title, section: 'global', aspect: 'Economy', outlet: 'BBC',
    primaryUrl: 'https://www.bbc.co.uk/news/' + encodeURIComponent(title),
    flags: ['new'], watch: false, date: dupDate, lastSeen,
  }, extra);
  const state = {
    version: 2, updatedAt: newer, lastBriefingAt: newer, lastBriefingDate: dupDate,
    window: { label: 'x' }, plannedWindow: null,
    // The older sighting first: a repair that simply keeps the first entry would
    // drop the newest lastSeen the index is read by.
    items: [
      stored(older, 'Stored duplicate'),
      stored(newer, 'Stored duplicate'),
      stored(newer, 'Unrelated stored', { section: 'china', aspect: '经济', outlet: '示例财经' }),
    ],
  };
  const statePath = writeText(join(dir, 'state.json'), JSON.stringify(state, null, 2) + '\n');
  const itemsPath = writeText(join(dir, 'items.json'), JSON.stringify([{
    title: 'Fresh story', section: 'global', aspect: 'Economy', outlet: 'BBC',
    primaryUrl: 'https://www.bbc.co.uk/news/fresh', flags: ['new'], watch: false,
  }], null, 2) + '\n');
  const res = runScript('update-state.mjs', ['update', '--state', statePath, '--items', itemsPath,
    '--date', '2026-10-11', '--force'], { cwd: dir });
  assert.equal(res.status, 0, gateReason(res));
  const after = JSON.parse(readText(statePath));
  const dup = after.items.filter((it) => it.date === dupDate && it.title === 'Stored duplicate');
  assert.equal(dup.length, 1,
    'update must maintain one entry per (date,title) on write, and it stored ' + dup.length);
  assert.equal(Date.parse(dup[0].lastSeen), Date.parse(newer),
    'the surviving entry must carry the newest lastSeen of the pair (' + newer + '), not ' + dup[0].lastSeen);
  const keys = after.items.map((it) => String(it.date || '') + String.fromCharCode(0) + String(it.title || ''));
  assert.equal(new Set(keys).size, keys.length, 'no (date,title) may appear twice after update writes the index');
  assert.ok(after.items.some((it) => it.title === 'Unrelated stored'), 'unrelated stored entries must survive');
  assert.ok(after.items.some((it) => it.title === 'Fresh story'), 'the batch must still be appended');
});

// ---------------------------------------------------------------------------
// Final fix round - F58, F59, F60. Every test in this section FAILS on the
// tree as it stands (005ba40) for the finding its name states, and PASSES once
// the final round carries the ruling. F58's positive controls sit behind their
// own failing premise in the same test, so a fix that over-widens the rule is
// caught by the same assertion that demands the widening.
// ---------------------------------------------------------------------------

const NOTE_ZWSP = '\u200b';
const NOTE_FULLWIDTH_COLON = '\uff1a';
const NOTE_INLINE_CODE = String.fromCharCode(96);

// F58 - the Coverage-note marker rule (sections.mjs NOTE_MARKER_SYNTAX,
// /\[(?:prov|src|alt|find):/) refuses only the exact lowercase form. On an
// otherwise contract-clean briefing (fixtureMd() is asserted clean by the base
// test above) every spelling below still passes BOTH gates with exit 0, while
// a reader - and the naive marker grep the rule exists to keep honest - calls
// each of them marker syntax.
const MARKER_EVASIONS = [
  ['upper case', '[PROV:link]'],
  ['mixed case', '[Prov:link]'],
  ['spaces inside the brackets', '[ prov:link ]'],
  ['a space before the colon', '[prov :link]'],
  ['a semicolon in place of the colon', '[prov;link]'],
  ['a fullwidth colon', '[prov' + NOTE_FULLWIDTH_COLON + 'link]'],
  ['a zero-width space inside the word', '[pro' + NOTE_ZWSP + 'v:link]'],
  ['inline-code backticks inside the brackets', '[' + NOTE_INLINE_CODE + 'prov:link' + NOTE_INLINE_CODE + ']'],
];

/** The standing note plus one marker line, indented by prefix ('' or '  ' or a tab). */
const noteWithMarker = (prefix, form) => noteText(7) + '\n' + prefix
  + '- Provenance: the ' + form + ' form is quoted here.';

/** The 1-based line the fixture puts the added note bullet on. */
function markerLine(md, form) {
  return md.split(/\r?\n/).findIndex((line) => line.includes('- Provenance: the ')
    && line.includes(form)) + 1;
}

for (const [label, form] of MARKER_EVASIONS) {
  test('the note marker rule refuses marker syntax written with ' + label + ' (F58)', (t) => {
    const md = fixtureMd({ note: noteWithMarker('', form) });
    const expected = markerLine(md, form);
    assert.ok(expected > 0, 'the fixture must place the marker line: ' + JSON.stringify(form));
    const f = writeFixture(t, md, 'marker-evasion.md');
    const g = runGates(f.path, f.dir);
    for (const [name, gate] of [['check-provenance', g.provenance], ['check-diversity', g.diversity]]) {
      assert.notEqual(gate.status, 0,
        name + ' must refuse a Coverage-note line quoting ' + JSON.stringify(form) + ': ' + gateReason(gate));
      // The refusal must name the note line, so the operator can find it.
      const named = /line\s+(\d+)/i.exec(gateReason(gate));
      assert.ok(named && Number(named[1]) === expected,
        name + ' must name the note line (' + expected + ') it refuses: ' + gateReason(gate));
    }
  });
}

// The same rule must reach a marker the run tucked one indent deep: the note's
// shape rules skip an indented line, and that skip is the evasion.
for (const [label, prefix] of [['two spaces', '  '], ['a tab', '\t']]) {
  test('the note marker rule reaches a note line indented with ' + label + ' (F58)', (t) => {
    const md = fixtureMd({ note: noteWithMarker(prefix, '[prov:link]') });
    const expected = markerLine(md, '[prov:link]');
    assert.ok(expected > 0, 'the fixture must place the indented marker line');
    const f = writeFixture(t, md, 'marker-indented.md');
    const g = runGates(f.path, f.dir);
    for (const [name, gate] of [['check-provenance', g.provenance], ['check-diversity', g.diversity]]) {
      assert.notEqual(gate.status, 0,
        name + ' must refuse an indented Coverage-note line quoting [prov:link]: ' + gateReason(gate));
      const named = /line\s+(\d+)/i.exec(gateReason(gate));
      assert.ok(named && Number(named[1]) === expected,
        name + ' must name the note line (' + expected + ') it refuses: ' + gateReason(gate));
    }
  });
}

// F58 boundary - the rule stops at the note. The premise row is first, so this
// test fails on the current tree exactly as the per-spelling tests do; the two
// guard rows are what a widened rule must NOT break: the note's ordinary prose
// (the words provenance and source, no bracket-marker form) and a STORY line
// that legitimately carries its own [src:]/[prov:] markers - a story line is
// not the note.
test('the marker rule draws its boundary at the note, not at ordinary prose or a story line (F58)', (t) => {
  const evasion = writeFixture(t, fixtureMd({ note: noteWithMarker('', '[PROV:link]') }), 'marker-boundary.md');
  const e = runGates(evasion.path, evasion.dir);
  assert.notEqual(e.provenance.status, 0,
    'check-provenance must refuse the uppercased marker: ' + gateReason(e.provenance));

  const words = writeFixture(t, fixtureMd({
    note: noteText(7) + '\n- Provenance: every line names the source it stands on in words, with no bracketed marker form.',
  }), 'marker-words.md');
  const w = runGates(words.path, words.dir);
  assert.equal(w.provenance.status, 0,
    'the note may use the words provenance and source: ' + gateReason(w.provenance));
  assert.equal(w.diversity.status, 0,
    'the note may use the words provenance and source: ' + gateReason(w.diversity));

  const story = writeFixture(t, fixtureMd(), 'marker-story.md');
  const s = runGates(story.path, story.dir);
  assert.equal(s.provenance.status, 0,
    'a story line carrying [src:] and [prov:] is not the note: ' + gateReason(s.provenance));
  assert.equal(s.diversity.status, 0,
    'a story line carrying [src:] and [prov:] is not the note: ' + gateReason(s.diversity));
  assert.match(s.provenance.stdout, /^story lines: 12 /m,
    'a widened note rule must not move the story-line count: ' + s.provenance.stdout);
});

// F59 - render-html.mjs's header claims an unwritable --out exits 2 "the same
// convention every sibling script uses". Measured, that is true of the gate
// scripts (md-to-items, check-diversity, check-provenance, check-research all
// exit 2) and false of the family: update-state.mjs exits 1 (pinned by
// tests/update-state.test.mjs) and collect-markets.mjs / fetch-feeds.mjs exit 0
// because they have defaults. The claim must be narrowed to the scripts that
// keep it - the gate siblings - or removed; what it must not do is assert a
// uniform convention the script family does not have. The substance is asserted,
// not a private wording: the header may say nothing at all about siblings.
test("render-html's header does not claim a script-family exit convention it does not keep (F59)", () => {
  const lines = doc('scripts/render-html.mjs').split('\n');
  const header = [];
  for (let i = lines[0].startsWith('#!') ? 1 : 0; i < lines.length; i++) {
    if (lines[i].startsWith('//')) { header.push(lines[i].replace(/^\/\/ ?/, '')); continue; }
    if (lines[i].trim() === '') { header.push(''); continue; }
    break;
  }
  const text = header.join('\n').trim();
  const GATE_SCOPE = /\b(?:gate|gates|check-[a-z-]+|md-to-items)\b/i;
  const complaints = [];
  for (const sentence of text.split(/[.;]\s+/)) {
    if (!/convention/i.test(sentence)) continue;
    const universal = /\b(?:every|all|each|any)\s+(?:[A-Za-z-]+\s+){0,3}(?:sibling|script)s?\b/i.exec(sentence);
    if (universal && !GATE_SCOPE.test(sentence)) {
      complaints.push('the header claims the exit convention for "' + universal[0]
        + '" while the script family does not share it: "' + sentence.trim() + '"');
      continue;
    }
    if (/\bsiblings?\b/i.test(sentence) && !GATE_SCOPE.test(sentence)) {
      complaints.push('the header calls the exit convention the siblings\' convention without naming the gate scope: "'
        + sentence.trim() + '"');
    }
  }
  let message = "render-html.mjs's header must not claim a script-family exit convention it does not keep";
  if (complaints.length) {
    const safe = ['render-html.mjs', 'md-to-items.mjs', 'check-diversity.mjs', 'check-provenance.mjs',
      'check-research.mjs', 'update-state.mjs'].map((name) => name + ' exit ' + runScript(name, []).status).join(', ');
    message += '\n' + complaints.join('\n')
      + '\nno-argument exit codes measured now: ' + safe
      + '; collect-markets.mjs exit 0 and fetch-feeds.mjs exit 0 (documented measurement: they have defaults)';
  }
  assert.deepEqual(complaints, [], message);
});

// F60 - reference/research-input.md states of the fetch ledger's failures[]:
// "Every entry carries kind, either article or probe." The ledger is written by
// the RUN, not by a script, so nothing enforces that shape - the delivered
// briefings/.fetch-ledger.json carries no kind key on any entry. The ruling is
// to KEEP the requirement and name its writer, so the sentence no longer reads
// as a script-enforced schema. Removing the requirement is not a fix: the first
// assertion below refuses that too.
test('research-input.md keeps the ledger failures[] kind requirement and names its writer (F60)', () => {
  const research = doc('reference/research-input.md');
  const start = research.indexOf('- **Fetch ledger**');
  assert.ok(start >= 0, 'research-input.md must keep its Fetch ledger bullet');
  const rest = research.slice(start);
  const next = rest.indexOf('\n- **', 1);
  const bullet = next < 0 ? rest : rest.slice(0, next);

  // (a) The requirement survives: failures[] entries carry kind, article or probe.
  const requirement = /failures\[\][\s\S]{0,400}?\bkind\b[\s\S]{0,300}?(?:\barticle\b[\s\S]{0,60}?\bprobe\b|\bprobe\b[\s\S]{0,60}?\barticle\b)/i;
  assert.match(bullet, requirement,
    'the Fetch ledger section must keep the failures[] kind requirement (kind, either article or probe)');

  // (b) The writer is named: the run writes the ledger, so a reader does not
  // take the sentence for a schema a script validates.
  const writer = /\b(?:the\s+)?(?:run|agent|agents|orchestrator)\b(?:\s+\w+)?\s+(?:writes|records|produces|authors|maintains|keeps|fills|logs|creates|owns)\b/i;
  const passive = /\bwritten by\s+(?:the\s+)?(?:run|agent|agents|orchestrator)\b/i;
  const unenforced = /\bno\s+(?:script|tool|gate|validator)\b[^.\n]{0,80}?\b(?:writes|enforces|produces|validates|checks)\b/i;
  assert.ok(writer.test(bullet) || passive.test(bullet) || unenforced.test(bullet),
    'the Fetch ledger section must say who writes the ledger - the run - so the kind sentence '
    + 'does not read as a script-enforced schema');
});

// ===========================================================================
// Adversarial-sweep round - D1-D13, SR-S2/SR-S3, D7, VF-1.
//
// Every test in this section FAILS on 48b1546 for the reason its comment names.
// The sweep's process finding was that the suite passed while the product was
// broken: each test below asserts the required behaviour, not the shipped one,
// and the positive controls beside them are what a fix must not break.
//
// Fixtures are built in the same shape as fixtureMd() above; no test in this
// section writes outside its own temp dir.
// ===========================================================================

/** The inline-code backtick, spelled without a literal one so the file stays diffable. */
const ONE_INLINE_CODE = String.fromCharCode(96);

/** The declared aspect headings of a section, in markdown order. */
function aspectHeadings(md, sectionHeading) {
  const out = [];
  let inSection = false;
  for (const line of md.split('\n')) {
    if (/^##\s/.test(line)) { inSection = line.trim() === sectionHeading; continue; }
    if (!inSection) continue;
    const m = /^###\s+(.*)$/.exec(line.trim());
    if (m) out.push(m[1].trim());
  }
  return out;
}

/** The contract fixture with the whole Global section - heading, aspects and stories - removed. */
function withoutGlobalSection() {
  return fixtureMd({ missingSectionHeading: true, dropAllAspects: true });
}

/** The standing note plus one added line. */
const notePlus = (line) => noteText(7) + '\n' + line;

/** The last 1-based line number whose text contains needle. */
function lastLineOf(md, needle) {
  const lines = md.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) if (lines[i].includes(needle)) return i + 1;
  return 0;
}

// ---------------------------------------------------------------------------
// D1 [HIGH] - a wholly absent story section must be refused, and named.
//
// missingAspectProblems() bails out with "if (seen[key].length === 0) continue",
// which is the only completeness check either gate runs, so deleting the whole
// "## Global" section leaves both gates printing OK with "Global: 0 items".
// The fixture's own missingSectionHeading knob (line 115 above) is turned by the
// test below: it exists for this case and until now no test used it.
// ---------------------------------------------------------------------------

test('a briefing with no Global section is refused by both gates, naming the section (D1)', (t) => {
  const md = withoutGlobalSection();
  assert.ok(!md.includes('## Global'), 'the fixture must really drop the section');
  assert.deepEqual(aspectHeadings(md, '## Global'), [], 'the fixture must drop its aspects too');
  // Control: the fixture the section was removed from is green, so a refusal
  // below can only be the absent section.
  const ok = writeFixture(t, fixtureMd(), 'ok.md');
  const gok = runGates(ok.path, ok.dir);
  assert.equal(gok.provenance.status, 0, gateReason(gok.provenance));
  assert.equal(gok.diversity.status, 0, gateReason(gok.diversity));

  const f = writeFixture(t, md, 'no-global.md');
  const g = runGates(f.path, f.dir);
  for (const [name, res] of [['check-provenance', g.provenance], ['check-diversity', g.diversity]]) {
    assert.notEqual(res.status, 0,
      name + ' must refuse a briefing with the whole Global section missing; it said: ' + gateReason(res));
    assert.match(gateReason(res), /Global/,
      name + ' must name the missing section: ' + gateReason(res));
    assert.match(gateReason(res), /missing|absent|never appears|does not appear|not present|no .{0,24}Global/i,
      name + ' must say the section is missing rather than reporting a shorter briefing: ' + gateReason(res));
  }
});

// ---------------------------------------------------------------------------
// D2 [HIGH] - the completeness rule is inert when a section loses ALL its
// aspect headings: drop one and both gates exit 2, drop all seven and both exit
// 0 with "Global: 0 items". The rule's own premise is that a heading dropped
// inside a section that was opened is named by name, which is exactly the case
// that must hold when the drop is total.
// ---------------------------------------------------------------------------

test('a Global section that keeps its heading but loses every aspect heading is refused, naming the aspects (D2)', (t) => {
  const md = fixtureMd({ dropAllAspects: true });
  assert.ok(md.includes('## Global'), 'the section heading must survive: the defect is the aspect drop');
  assert.deepEqual(aspectHeadings(md, '## Global'), [], 'every aspect heading must be gone');
  const f = writeFixture(t, md, 'no-aspects.md');
  const g = runGates(f.path, f.dir);
  for (const [name, res] of [['check-provenance', g.provenance], ['check-diversity', g.diversity]]) {
    assert.notEqual(res.status, 0,
      name + ' must refuse a Global section with no aspect heading at all; it said: ' + gateReason(res));
    assert.match(gateReason(res), /Global/,
      name + ' must name the section that lost its headings: ' + gateReason(res));
    const named = GLOBAL_ASPECTS.filter((a) => gateReason(res).includes(a));
    assert.ok(named.length > 0,
      name + ' must name at least one of the missing aspect headings (' + GLOBAL_ASPECTS.join(', ') + '): ' + gateReason(res));
  }
});

test('a fenced aspect set does not satisfy the completeness rule (D2)', (t) => {
  // The real Global section has no aspect headings; a fenced block inside the
  // Coverage note quotes all seven. Fenced lines are inert, so the section is
  // still missing every aspect and the briefing must be refused by name.
  const quoted = ['~~~', '### Economy', '### Politics', '### Business', '### Tech',
    '### Foreign affairs', '### Military', '### Social', '~~~'].join('\n');
  const md = fixtureMd({ dropAllAspects: true, note: quoted + '\n' + noteText(7) });
  assert.deepEqual(aspectHeadings(md, '## Global'), [],
    'no aspect heading may sit in the real Global section: the fixture would prove nothing');
  const f = writeFixture(t, md, 'aspects-in-fence.md');
  const g = runGates(f.path, f.dir);
  for (const [name, res] of [['check-provenance', g.provenance], ['check-diversity', g.diversity]]) {
    assert.notEqual(res.status, 0,
      name + ' must refuse a Global section with no aspect heading at all; it said: ' + gateReason(res));
    const named = GLOBAL_ASPECTS.filter((a) => gateReason(res).includes(a));
    assert.ok(named.length > 0,
      name + ' must name at least one of the missing aspect headings: ' + gateReason(res));
  }
});

// ---------------------------------------------------------------------------
// D3 [MEDIUM] - the note-marker rule is escaped by indenting the line and
// appending a real [src:](url). looksLikeStory() is deliberately WIDER than the
// story grammar and is used as the indented-line exemption predicate, so any
// indented note line carrying a real [src:] link is exempt - including one that
// quotes the marker syntax the rule exists to keep out of the note.
// Both directions: the escape is refused, and the legitimately pinned indented
// sub-note bullet (tests/check-provenance.test.mjs, "an indented bullet is never
// a story, in any bucket") stays accepted.
// ---------------------------------------------------------------------------

test('an indented Coverage-note line quoting marker syntax is refused, naming the line (D3)', (t) => {
  const forms = [
    '  - the rule about [src:BBC 2026-09-10 09:30](https://www.bbc.co.uk/x) is explained in the report.',
    '  - the rule about [prov:full] is explained in the report. [src:BBC 2026-09-10 09:30](https://www.bbc.co.uk/x)',
    '\t- the rule about [prov:link] is explained in the report. [src:BBC 2026-09-10 09:30](https://www.bbc.co.uk/x)',
  ];
  for (const line of forms) {
    const md = fixtureMd({ note: notePlus(line) });
    const expected = lastLineOf(md, 'is explained in the report');
    assert.ok(expected > 0, 'the fixture must place the indented note line');
    const f = writeFixture(t, md, 'indented-note.md');
    const g = runGates(f.path, f.dir);
    for (const [name, res] of [['check-provenance', g.provenance], ['check-diversity', g.diversity]]) {
      assert.notEqual(res.status, 0,
        name + ' must refuse the indented note line quoting marker syntax: ' + JSON.stringify(line) + ' -> ' + gateReason(res));
      const named = /line\s+(\d+)/i.exec(gateReason(res));
      assert.ok(named && Number(named[1]) === expected,
        name + ' must name line ' + expected + ', the note line it refuses: ' + gateReason(res));
    }
  }
});

test('an indented sub-note with no summary and no marker is inert and stays accepted (D3)', (t) => {
  // Corrected control. A bullet carrying a summary and [src:]/[prov:] markers is
  // story-shaped, and the contract refuses a story-shaped bullet in the note
  // (A3). The inert sub-note that stays allowed carries a label and plain text
  // only. This still proves exactly what the original control was written to
  // prove: an indented sub-note line in the Coverage note is recognised as a
  // sub-note and moves no count.
  const subNote = '  - Sub-note: the rule is explained above.';
  const f = writeFixture(t, fixtureMd({ note: notePlus(subNote) }), 'sub-note.md');
  const g = runGates(f.path, f.dir);
  assert.equal(g.provenance.status, 0,
    'an indented sub-note carrying no marker syntax is not the note quoting marker syntax: ' + gateReason(g.provenance));
  assert.equal(g.diversity.status, 0, gateReason(g.diversity));
  assert.match(g.provenance.stdout, /^story lines: 12 /m,
    'the accepted sub-note must not move the story-line count: ' + g.provenance.stdout);
});

// ---------------------------------------------------------------------------
// D5 [MEDIUM] - a Coverage-note heading with zero note lines passes both gates;
// the note's fixed part is mandatory. The completeness rule keeps its fragment
// carve-out armed (the heading exists) while the note contributes nothing.
// ---------------------------------------------------------------------------

test('a Coverage note with zero note lines is refused (D5)', (t) => {
  const f = writeFixture(t, fixtureMd({ note: '' }), 'empty-note.md');
  const g = runGates(f.path, f.dir);
  for (const [name, res] of [['check-provenance', g.provenance], ['check-diversity', g.diversity]]) {
    assert.notEqual(res.status, 0,
      name + ' must refuse a Coverage note with no note line at all: ' + gateReason(res));
    assert.match(gateReason(res), /Coverage note|覆盖说明/i,
      name + ' must name the section it refuses: ' + gateReason(res));
  }
  // Control: one bullet is a note.
  const one = writeFixture(t, fixtureMd({ note: '- Window: 2026-10-10 08:00 -> 2026-10-11 08:00 Asia/Shanghai.' }), 'one-note.md');
  const g1 = runGates(one.path, one.dir);
  assert.equal(g1.provenance.status, 0, 'a one-line note is still a note: ' + gateReason(g1.provenance));
});

// ---------------------------------------------------------------------------
// D6 [LOW-MED] - two contract rules about aspects are enforced by nothing:
// "Both sections use the same aspect order" and the closed set's multiplicity.
// A duplicated "### Economy" also inflates the section's item count, and a
// reversed order passes both gates unchanged.
// ---------------------------------------------------------------------------

test('a section whose aspect headings are out of the contract order is refused (D6)', (t) => {
  const md = fixtureMd({ globalAspects: [...GLOBAL_ASPECTS].reverse() });
  assert.deepEqual(aspectHeadings(md, '## Global'), [...GLOBAL_ASPECTS].reverse(),
    'the fixture must carry the reversed contract order');
  const f = writeFixture(t, md, 'reverse-order.md');
  const g = runGates(f.path, f.dir);
  for (const [name, res] of [['check-provenance', g.provenance], ['check-diversity', g.diversity]]) {
    assert.notEqual(res.status, 0,
      name + ' must refuse aspect headings out of the contract order: ' + gateReason(res));
  }
  // Control: the contract order is green.
  const ok = writeFixture(t, fixtureMd(), 'in-order.md');
  const gok = runGates(ok.path, ok.dir);
  assert.equal(gok.provenance.status, 0, gateReason(gok.provenance));
  assert.equal(gok.diversity.status, 0, gateReason(gok.diversity));
});

test('a duplicated aspect heading is refused, naming the heading (D6)', (t) => {
  const md = fixtureMd({
    globalAspects: ['Economy', 'Economy', 'Politics', 'Business', 'Tech', 'Foreign affairs', 'Military', 'Social'],
  });
  const f = writeFixture(t, md, 'dup-aspect.md');
  const g = runGates(f.path, f.dir);
  for (const [name, res] of [['check-provenance', g.provenance], ['check-diversity', g.diversity]]) {
    assert.notEqual(res.status, 0,
      name + ' must refuse a duplicated aspect heading: ' + gateReason(res));
    assert.match(gateReason(res), /Economy/,
      name + ' must name the duplicated heading: ' + gateReason(res));
  }
});

// ---------------------------------------------------------------------------
// D8 [LOW] - fenceAt()'s info-string class rejects the fence characters, so a
// CommonMark-legal tilde info string containing a tilde (~~~ c~d) is not a
// fence: the block is content, and the "quoted" story inside it is published as
// a live card by the renderer while every gate counts it too. Assert the legal
// form is inert in all four consumers.
// ---------------------------------------------------------------------------

const GHOST_D8 = '- **GHOST STORY INJECTED** - nobody counted this. '
  + '[src:Ghost Wire 2026-10-11 08:00](https://ghost.example/1) #new [prov:link]';

/** A fixture whose Coverage note quotes a block fenced with the given info string. */
function legalFenceMd(opener, closer) {
  const quoted = [opener, 'quoted text in a fence', GHOST_D8, closer ?? opener, noteText(7)].join('\n');
  return fixtureMd({ note: quoted });
}

const INFO_STRING_FENCES = [
  ['a tilde in a tilde info string (~~~ c~d)', '~~~ c~d'],
  ['a backtick in a tilde info string', '~~~ c' + ONE_INLINE_CODE + 'd'],
];

for (const [label, opener] of INFO_STRING_FENCES) {
  test('a CommonMark-legal fence with ' + label + ' is inert in every consumer (D8)', (t) => {
    const base = writeFixture(t, fixtureMd(), 'base.md');
    const gb = runGates(base.path, base.dir);
    assert.equal(gb.provenance.status, 0, gateReason(gb.provenance));

    const f = writeFixture(t, legalFenceMd(opener), 'legal-fence.md');
    const g = runGates(f.path, f.dir);
    for (const [name, res] of [['check-provenance', g.provenance], ['check-diversity', g.diversity]]) {
      assert.equal(res.status, 0,
        name + ' must read ' + JSON.stringify(opener) + ' as a fence and accept the rest: ' + gateReason(res));
    }
    assert.equal(g.provenance.stdout.split('\n')[0], gb.provenance.stdout.split('\n')[0],
      'a fenced block must not move the story-line count');
    assert.equal(g.diversity.stdout, gb.diversity.stdout,
      'a fenced block must not move the section counts');
    assert.deepEqual(jsonOf(g.items.stdout).items, jsonOf(gb.items.stdout).items,
      'a fenced line must not be indexed as a story');
    assert.equal(jsonOf(g.render.stdout).storyLines, jsonOf(gb.render.stdout).storyLines,
      'a fenced line must not be rendered as a story');
    const cards = liveStoryCards(readText(join(f.dir, 'out.html')));
    assert.equal(cards.filter((card) => /GHOST STORY INJECTED/.test(card)).length, 0,
      'the "quoted" story must never be published as a live card: ' + JSON.stringify(opener));
    assert.ok(!JSON.parse(readText(join(f.dir, 'items.json'))).some((it) => /GHOST STORY INJECTED/.test(it.title)),
      'the "quoted" story must never reach the state index');
  });
}

// ---------------------------------------------------------------------------
// D9 [LOW] - the note bound counts UTF-16 units and the message says
// "characters": 200 code points containing one astral emoji is refused and
// reported as 201. The bound must count code points.
// ---------------------------------------------------------------------------

const ASTRAL = String.fromCodePoint(0x1f6ab);

/** A note bullet of exactly n Unicode code points, one of them astral. */
function astralNoteLine(n) {
  const prefix = '- ';
  const tail = ' ' + ASTRAL + ' end.';
  // Build to the code-point count directly (the astral tail is 2 UTF-16 units
  // but 1 code point), then pad the ASCII middle to hit n exactly.
  const middle = 'a'.repeat(Math.max(0, n - prefix.length - [...tail].length));
  const line = prefix + middle + tail;
  // ['\u2026'] counts code points, not UTF-16 units: the astral tail is two
  // units and one code point, which is the whole of D9.
  assert.equal([...line].length, n, 'the fixture line must be exactly ' + n + ' code points');
  assert.equal(line.length, n + 1, 'the fixture line must be ' + (n + 1) + ' UTF-16 units');
  return line;
}

test('a 200-code-point note line containing one astral character is accepted (D9)', (t) => {
  const line = astralNoteLine(200);
  const f = writeFixture(t, fixtureMd({ note: notePlus(line) }), 'astral-200.md');
  const g = runGates(f.path, f.dir);
  for (const [name, res] of [['check-provenance', g.provenance], ['check-diversity', g.diversity]]) {
    assert.equal(res.status, 0,
      name + ' must accept a note line of 200 code points (' + line.length + ' UTF-16 units): ' + gateReason(res));
  }
});

test('a 201-code-point note line is refused and reported as 201 characters (D9)', (t) => {
  const line = astralNoteLine(201);
  const f = writeFixture(t, fixtureMd({ note: notePlus(line) }), 'astral-201.md');
  const g = runGates(f.path, f.dir);
  for (const [name, res] of [['check-provenance', g.provenance], ['check-diversity', g.diversity]]) {
    assert.notEqual(res.status, 0, name + ' must refuse a 201-code-point note line: ' + gateReason(res));
    assert.match(gateReason(res), /201\s*characters/i,
      name + ' must report the code-point count, 201, not the UTF-16 count: ' + gateReason(res));
  }
});

// ---------------------------------------------------------------------------
// D10 [LOW] - the (date,title) invariant holds for update only: plan rewrites
// the state file with the stored pair intact though the module's own comment
// says the invariant "belongs here, on every write". Assert the invariant on
// plan's write, or that the documents stop claiming it.
// ---------------------------------------------------------------------------

test('plan maintains one entry per (date,title) on its own write (D10)', (t) => {
  const dir = tempDir(t);
  const now = Date.now();
  const iso = new Date(now - 3600000).toISOString();
  const day = iso.slice(0, 10);
  const stored = { title: 'T1', section: 'global', aspect: 'Economy', outlet: 'BBC',
    primaryUrl: 'https://www.bbc.co.uk/news/t1', flags: ['new'], watch: false, date: day, lastSeen: iso };
  const statePath = writeText(join(dir, 'plan-state.json'), JSON.stringify({
    version: 2, updatedAt: iso, lastBriefingAt: iso, lastBriefingDate: day,
    window: { label: 'x' }, plannedWindow: null, items: [stored, stored], watchlist: [],
  }, null, 2) + '\n');
  const res = runScript('update-state.mjs', ['plan', '--state', statePath], { cwd: dir });
  assert.equal(res.status, 0, gateReason(res));
  const after = JSON.parse(readText(statePath));
  const keys = after.items.map((it) => String(it.date || '') + String.fromCharCode(0) + String(it.title || ''));
  // The invariant update maintains on every write belongs on plan's write too:
  // plan rewrites the same state file, and the index is read as one entry per
  // (date,title). Either plan collapses the pair, or the requirement moves out of
  // the implementation and into the documents - never both left unmet.
  assert.equal(after.items.length, 1,
    'plan rewrote ' + statePath + ' keeping ' + after.items.length + ' entries for the same (date,title) key ('
    + JSON.stringify(keys) + '); plan must maintain the invariant update maintains on write');
});

// ---------------------------------------------------------------------------
// D11 [LOW] - a v1 entry with no lastSeen/firstSeen is dropped by retained()
// with no diagnostic; the entry disappears between the read and the write.
// ---------------------------------------------------------------------------

test('a v1 entry with no timestamp is named on stderr when it is dropped (D11)', (t) => {
  const dir = tempDir(t);
  const now = Date.now();
  const iso = new Date(now - 3600000).toISOString();
  const day = iso.slice(0, 10);
  const statePath = writeText(join(dir, 'v1-state.json'), JSON.stringify({
    version: 1, updatedAt: iso, lastBriefingAt: iso, lastBriefingDate: day,
    window: { label: 'x' }, plannedWindow: null,
    items: { k1: { title: 'Legacy headline', section: 'global', aspect: 'Economy', outlet: 'BBC',
      primaryUrl: 'https://example.com/legacy', flags: [], watch: false, date: day } },
  }, null, 2) + '\n');
  const itemsPath = writeText(join(dir, 'items.json'), JSON.stringify([{
    title: 'Fresh headline', section: 'global', aspect: 'Economy', outlet: 'BBC',
    primaryUrl: 'https://www.bbc.co.uk/news/fresh', flags: ['new'], watch: false,
  }], null, 2) + '\n');
  const res = runScript('update-state.mjs', ['update', '--state', statePath, '--items', itemsPath,
    '--date', day, '--force'], { cwd: dir });
  const after = JSON.parse(readText(statePath));
  const dropped = !after.items.some((it) => it.title === 'Legacy headline');
  assert.ok(dropped, 'the v1 entry with no timestamp is the case that is dropped on this tree');
  assert.ok(/Legacy headline/.test(res.stderr),
    'an entry dropped on the way from the state read to the state write must be named on stderr; '
    + 'the entry left with stderr ' + JSON.stringify(res.stderr) + ' and the write kept '
    + JSON.stringify(after.items.map((it) => it.title)));
});

// ---------------------------------------------------------------------------
// D12 [LOW] - an unknown or misspelled flag is silently ignored: with --only
// and a singular --feed the collector fetches nothing and exits 0 with no
// stderr, so a whole discovery run can be a no-op indistinguishable from a
// quiet news day. The flag-blindness reaches collect-markets too.
// ---------------------------------------------------------------------------

test('fetch-feeds refuses an unknown flag, naming it (D12)', (t) => {
  const dir = tempDir(t);
  for (const flag of ['--feed', '--bogus']) {
    const res = runScript('fetch-feeds.mjs', ['--only', flag, 'http://127.0.0.1:1/rss',
      '--out', join(dir, '.feeds.json'), '--timeout', '1000'], { cwd: dir, timeout: 60000 });
    const refused = res.status !== 0;
    const named = gateReason(res).includes(flag);
    assert.ok(refused && named,
      'fetch-feeds must refuse the unknown flag ' + flag + ' and name it: it exited ' + res.status
      + ' with stdout ' + JSON.stringify(res.stdout.slice(0, 120)) + ' and stderr ' + JSON.stringify(res.stderr.slice(0, 200)));
  }
});

test('collect-markets refuses an unknown flag, naming it (D12)', (t) => {
  const dir = tempDir(t);
  const res = runScript('collect-markets.mjs', ['--bogus', '--out', join(dir, '.markets.json'), '--timeout', '1000'],
    { cwd: dir, timeout: 120000 });
  assert.ok(res.status !== 0 && gateReason(res).includes('--bogus'),
    'collect-markets must refuse --bogus and name it: it exited ' + res.status
    + ' with stderr ' + JSON.stringify(res.stderr.slice(0, 200)));
});

// ---------------------------------------------------------------------------
// D13 [LOW] - the two gates disagree on a document neither can parse: on a
// lone-CR document check-provenance exits 1 while check-diversity prints
// DIVERSITY: OK and exits 0. Whatever a lone-CR document is, the two gates read
// the same file and must reach the same verdict about it.
// ---------------------------------------------------------------------------

test('both gates agree on a lone-CR document (D13)', (t) => {
  const crOnly = fixtureMd().replace(/\n/g, '\r');
  assert.ok(!crOnly.includes('\n'), 'the fixture must carry lone-CR line endings only');
  const f = writeFixture(t, crOnly, 'cr-only.md');
  const prov = runScript('check-provenance.mjs', [f.path], { cwd: f.dir });
  const div = runScript('check-diversity.mjs', [f.path], { cwd: f.dir });
  const provRefused = prov.status !== 0;
  const divRefused = div.status !== 0;
  assert.equal(provRefused, divRefused,
    'the two gates must agree on a lone-CR document: check-provenance exited ' + prov.status
    + ' ' + JSON.stringify(prov.stdout.split('\n')[0]) + ' ' + JSON.stringify(prov.stderr.split('\n')[0])
    + ' while check-diversity exited ' + div.status + ' ' + JSON.stringify(div.stdout.split('\n')[0]));
  if (provRefused) {
    assert.match(gateReason(prov) + gateReason(div), /line\s+\d+|carriage|line ending|line break/i,
      'a refusal of the whole document must name what it could not read');
  }
});

// ---------------------------------------------------------------------------
// D4 [MEDIUM] - fetch-feeds buffers a whole body when Content-Length is absent
// or understated (a 128 MiB chunked body was fully buffered, child peak RSS
// ~489 MiB) and only then applies the 16 MiB cap, while fetch-page.mjs already
// has readBodyCapped(). Asserted behaviourally: the origin must be stopped near
// the cap, not after the whole body has crossed the wire.
// ---------------------------------------------------------------------------

test('an undeclared over-cap feed body is stopped near the cap, not buffered whole (D4)', (t) => {
  const MIB = 1024 * 1024;
  const TOTAL = 96 * MIB;          // six times the 16 MiB cap
  const NEAR_CAP = 32 * MIB;       // deliberately generous: two caps
  const dir = tempDir(t);
  const server = writeText(join(dir, 'server.mjs'), [
    "import { createServer } from 'node:http';",
    "import { writeFileSync } from 'node:fs';",
    'const STATS = process.env.STATS;',
    'const TOTAL = Number(process.env.TOTAL);',
    'let written = 0; let aborted = false; let statsWritten = false;',
    'const chunk = Buffer.alloc(1024 * 1024, 0x61);',
    'const server = createServer((req, res) => {',
    "  res.writeHead(200, { 'content-type': 'application/rss+xml' });", // no content-length: chunked
    '  let stop = false;',
    "  req.on('aborted', () => { aborted = true; stop = true; });",
    "  res.on('close', () => {",
    '    if (!res.writableFinished) aborted = true;',
    '    stop = true;',
    '    // The accounting must survive the abort path too: when the client stops',
    '    // at the cap the origin is parked in a post-stop drain that never fires,',
    '    // so res.end() - and the finalize it calls - is never reached.',
    '    writeStats();',
    "  });",
    '  const writeStats = () => {',
    '    if (statsWritten) return;',
    '    statsWritten = true;',
    '    writeFileSync(STATS, JSON.stringify({ written, aborted }));',
    '  };',
    '  const finalize = () => { writeStats(); res.destroy(); };',
    '  const pump = () => {',
    '    while (written < TOTAL && !stop) {',
    '      const n = Math.min(chunk.length, TOTAL - written);',
    '      const ok = res.write(n === chunk.length ? chunk : chunk.subarray(0, n));',
    '      written += n;',
    '      if (!ok) { res.once("drain", pump); return; }',
    '    }',
    '    if (stop) { finalize(); return; }',
    '    res.end(() => finalize());',
    '  };',
    '  pump();',
    '});',
    "server.listen(0, '127.0.0.1', () => {",
    '  writeFileSync(process.env.PORT_FILE, String(server.address().port));',
    '  setInterval(() => {}, 60000);',
    '});',
  ].join('\n'));
  const statsFile = join(dir, 'stats.json');
  const portFile = join(dir, 'port');
  const child = spawn(process.execPath, [server], {
    env: { ...process.env, PORT_FILE: portFile, STATS: statsFile, TOTAL: String(TOTAL) }, stdio: 'ignore',
  });
  t.after(() => { try { child.kill(); } catch { /* already gone */ } });
  const port = waitForPort(portFile);
  const res = runScript('fetch-feeds.mjs',
    ['--only', '--feeds', 'http://127.0.0.1:' + port + '/rss', '--out', join(dir, '.feeds.json')],
    { cwd: dir, timeout: 180000 });
  // The refusal itself is the cap working; wait for the origin's own accounting.
  const until = Date.now() + 20000;
  let stats = null;
  while (Date.now() < until && !stats) {
    if (existsSync(statsFile)) {
      try { stats = JSON.parse(readText(statsFile)); } catch { stats = null; }
    }
    if (!stats) sleepSync(100);
  }
  assert.ok(stats, 'the origin must record what it served');
  // This is the defect, and it is measured at the origin: with no declared
  // length the collector must stop the transfer near its 16 MiB cap instead of
  // buffering the whole body before it looks at the size.
  assert.ok(stats.written <= NEAR_CAP,
    'the origin served ' + stats.written + ' of ' + TOTAL + ' bytes: a collector with a cap must stop the transfer '
    + 'near the cap (the cap is 16 MiB) instead of buffering the whole body first');
  assert.ok(stats.aborted,
    'the origin must see the transfer stop early (its socket closed), not complete the body');
  // The cap still refuses the feed: the run does not accept the body as a feed.
  assert.ok(res.status !== 0,
    'an over-cap body must be refused rather than accepted: exit ' + res.status
    + ' stdout ' + JSON.stringify(res.stdout.slice(0, 200)));
});

// ---------------------------------------------------------------------------
// SR-S2 [LOW] - invisible characters outside the strip set still evade the
// marker rule. Each hides a marker from the naive grep the rule keeps honest.
// ---------------------------------------------------------------------------

const SR2_INVISIBLE = [
  ['U+00AD SOFT HYPHEN', 0x00ad], ['U+034F COMBINING GRAPHEME JOINER', 0x034f],
  ['U+061C ARABIC LETTER MARK', 0x061c], ['U+180E MONGOLIAN VOWEL SEPARATOR', 0x180e],
  ['U+2061 INVISIBLE TIMES', 0x2061], ['U+2062 INVISIBLE SEPARATOR', 0x2062],
  ['U+2063 INVISIBLE PLUS', 0x2063], ['U+2064 INVISIBLE OPERATOR', 0x2064],
  ['U+2066 LEFT-TO-RIGHT ISOLATE', 0x2066], ['U+2067 RIGHT-TO-LEFT ISOLATE', 0x2067],
  ['U+2068 FIRST STRONG ISOLATE', 0x2068], ['U+2069 POP DIRECTIONAL ISOLATE', 0x2069],
  ['U+E0020 TAG SPACE', 0xe0020], ['U+3164 HANGUL FILLER', 0x3164],
  ['U+FFA0 HALFWIDTH HANGUL FILLER', 0xffa0], ['U+115F HANGUL CHOSEONG FILLER', 0x115f],
];

for (const [label, cp] of SR2_INVISIBLE) {
  test('the note marker rule reaches a marker hidden with ' + label + ' (SR-S2)', (t) => {
    const line = '- Provenance: the [pro' + String.fromCodePoint(cp) + 'v:link] form is quoted here.';
    const md = fixtureMd({ note: notePlus(line) });
    const expected = lastLineOf(md, 'form is quoted here');
    const f = writeFixture(t, md, 'sr2.md');
    const g = runGates(f.path, f.dir);
    for (const [name, res] of [['check-provenance', g.provenance], ['check-diversity', g.diversity]]) {
      assert.notEqual(res.status, 0,
        name + ' must refuse a marker hidden with ' + label + ': ' + gateReason(res));
      const named = /line\s+(\d+)/i.exec(gateReason(res));
      assert.ok(named && Number(named[1]) === expected,
        name + ' must name the note line (' + expected + ') it refuses: ' + gateReason(res));
    }
  });
}

// ---------------------------------------------------------------------------
// SR-S3 [LOW] - the separator class omits its fullwidth and CJK analogues:
// U+FF1B is the fullwidth semicolon the ASCII semicolon was added for, and
// U+3002 stands in for the colon in CJK prose.
//
// RULING (A4): the rule protects the ASCII story grammar, so the bracket that
// matters is the ASCII "[". The three bracket-pair cases that pinned the
// U+FF3B/U+3010/U+3016 pairs as refused were retired as over-refusal - a
// fullwidth or CJK bracket around one of the four words is ordinary CJK prose,
// which output-contract.md's own examples ("[prov:...]", "[src:]", "[alt:]",
// "[find:]") never spell that way. The separator cases below keep their ASCII
// bracket and stay refused.
// ---------------------------------------------------------------------------

const SR3_FORMS = [
  ['the fullwidth semicolon U+FF1B', '[prov\uFF1Blink]'],
  ['the ideographic full stop U+3002', '[prov\u3002link]'],
];

for (const [label, form] of SR3_FORMS) {
  test('the note marker rule reaches a marker written with ' + label + ' (SR-S3)', (t) => {
    const line = '- Provenance: the ' + form + ' form is quoted here.';
    const md = fixtureMd({ note: notePlus(line) });
    const expected = lastLineOf(md, 'form is quoted here');
    const f = writeFixture(t, md, 'sr3.md');
    const g = runGates(f.path, f.dir);
    for (const [name, res] of [['check-provenance', g.provenance], ['check-diversity', g.diversity]]) {
      assert.notEqual(res.status, 0,
        name + ' must refuse a marker written with ' + label + ': ' + gateReason(res));
      const named = /line\s+(\d+)/i.exec(gateReason(res));
      assert.ok(named && Number(named[1]) === expected,
        name + ' must name the note line (' + expected + ') it refuses: ' + gateReason(res));
    }
  });
}

// ---------------------------------------------------------------------------
// D7 [LOW-MED] - the word "fence" appears in NO run-facing document although an
// unclosed fence is a hard exit-2 refusal and fenced lines are inert. A run
// author cannot learn from the contract, or SKILL.md, that a stray fence changes
// the structure, the counts and the exit code.
// ---------------------------------------------------------------------------

test('a run-facing document states the fence rule (D7)', () => {
  const together = [doc('SKILL.md'), doc('reference/output-contract.md')].join('\n');
  assert.match(together, /\bfences?\b/i,
    'the fence rule must be stated in run-facing prose: no document now contains the word "fence"');
  assert.match(together, new RegExp('backtick|tilde|' + ONE_INLINE_CODE + '{3,}|~~~', 'i'),
    'the fence rule must say which characters open a fence (three backticks or tildes)');
  assert.match(together, /inert|never (structure|a heading|counted)|not structure|code block/i,
    'the fence rule must say a fenced line is never structure');
  assert.match(together, /unclosed|never closed|not closed/i,
    'the fence rule must state that an unclosed fence is refused');
});

// ---------------------------------------------------------------------------
// VF-1 [MEDIUM] - the (date,title) collapse silently drops a watchlist entry.
// dedupeItems() keeps the stored survivor on a tie and never merges "watch",
// and buildWatchlist() derives membership from the survivor only, so a title
// whose sightings differ only in "watch" leaves the derived watchlist and the
// module's own rule ("a title stays while any watch-flagged sighting is
// retained") is contradicted. The same-key check on incoming entries discards a
// newly written watch-flagged line the same way.
// ---------------------------------------------------------------------------

const vfItem = (over, now) => {
  const iso = new Date(now - 3600000).toISOString();
  return Object.assign({
    title: 'Shared developing story', section: 'global', aspect: 'Economy', outlet: 'BBC',
    primaryUrl: 'https://www.bbc.co.uk/news/shared', flags: ['new'], watch: false,
    date: iso.slice(0, 10), lastSeen: iso,
  }, over);
};
const vfState = (items, now) => {
  const iso = new Date(now - 3600000).toISOString();
  return {
    version: 2, updatedAt: iso, lastBriefingAt: iso, lastBriefingDate: iso.slice(0, 10),
    window: { label: 'x' }, plannedWindow: null, items, watchlist: [],
  };
};

test('collapsing a (date,title) pair keeps a watch-flagged sighting on the watchlist (VF-1)', (t) => {
  const dir = tempDir(t);
  const now = Date.now();
  const day = new Date(now - 3600000).toISOString().slice(0, 10);
  // The non-watch sighting is stored first; on an equal lastSeen dedupeItems()
  // keeps the stored survivor, which is that one - so the flag, and with it the
  // title's watchlist membership, is silently lost.
  const statePath = writeText(join(dir, 'state.json'), JSON.stringify(vfState([
    vfItem({ watch: false }, now), vfItem({ watch: true }, now),
  ], now), null, 2) + '\n');
  const itemsPath = writeText(join(dir, 'items.json'),
    JSON.stringify([vfItem({ title: 'Unrelated fresh story' }, now)], null, 2) + '\n');
  const res = runScript('update-state.mjs', ['update', '--state', statePath, '--items', itemsPath,
    '--date', day, '--force'], { cwd: dir });
  assert.equal(res.status, 0, gateReason(res));
  const after = JSON.parse(readText(statePath));
  const survivors = after.items.filter((it) => it.title === 'Shared developing story');
  assert.equal(survivors.length, 1,
    'the pair must still collapse to one entry: ' + JSON.stringify(after.items.map((it) => it.title)));
  assert.equal(survivors[0].watch, true,
    'the surviving entry must carry the watch flag of the collapsed pair, or the flag is silently dropped');
  assert.ok(after.watchlist.some((w) => w.title === 'Shared developing story'),
    'the title must stay on the derived watchlist while a watch-flagged sighting is retained: '
    + JSON.stringify(after.watchlist.map((w) => w.title)));

  // Control: the same title with its only sighting watch-flagged stays, so the
  // assertion above is about the collapse and not about the fixture.
  const controlPath = writeText(join(dir, 'control.json'),
    JSON.stringify(vfState([vfItem({ watch: true }, now)], now), null, 2) + '\n');
  const control = runScript('update-state.mjs', ['update', '--state', controlPath, '--items', itemsPath,
    '--date', day, '--force'], { cwd: dir });
  assert.equal(control.status, 0, gateReason(control));
  assert.ok(JSON.parse(readText(controlPath)).watchlist.some((w) => w.title === 'Shared developing story'),
    'the watch-only control must keep the title, or this fixture proves nothing');
});

test('a watch-flagged incoming line already held for the day still reaches the watchlist (VF-1)', (t) => {
  const dir = tempDir(t);
  const now = Date.now();
  const day = new Date(now - 3600000).toISOString().slice(0, 10);
  // The index already holds the title for the day as a plain sighting, so the
  // run's own Watchlist line is discarded by the same-key check and can produce
  // no watchlist entry at all.
  const statePath = writeText(join(dir, 'state.json'), JSON.stringify(vfState([
    vfItem({ title: 'Recurring title', watch: false }, now),
  ], now), null, 2) + '\n');
  const itemsPath = writeText(join(dir, 'items.json'),
    JSON.stringify([vfItem({ title: 'Recurring title', watch: true }, now)], null, 2) + '\n');
  const res = runScript('update-state.mjs', ['update', '--state', statePath, '--items', itemsPath,
    '--date', day, '--force'], { cwd: dir });
  assert.equal(res.status, 0, gateReason(res));
  const after = JSON.parse(readText(statePath));
  const entries = after.items.filter((it) => it.title === 'Recurring title');
  assert.equal(entries.length, 1, 'the title must still be held exactly once for the day');
  assert.equal(entries[0].watch, true,
    "a watch-flagged line whose (date,title) is already held must upgrade the held entry's watch flag, "
    + 'not be dropped');
  assert.ok(after.watchlist.some((w) => w.title === 'Recurring title'),
    "the run's own Watchlist line must produce watchlist membership: "
    + JSON.stringify(after.watchlist.map((w) => w.title)));
});
// ===========================================================================
// Re-sweep batch (adversarial-sweep-2.md), A1-A8.
//
// Written by the independent test-design role. Every test below FAILS on
// revision 4b211bb for the reason its header names, and is expected to PASS
// once the implementer carries the ruling for that finding.
//
// Fixtures are built from the same fixtureMd() shape as the batch above; no
// test in this section writes outside its own temp dir.
// ===========================================================================

// Shared spellings for the variants below.
const TILDE_FENCE = '~~~';
const COVERAGE_HEADING_TEXT = '## Coverage note / 覆盖说明';
// The pattern is used BOTH to replace the heading line in a whole document and
// to test one line, so it must stay unanchored and apply to the line alone:
// '^'-'$' without 'm' matches only the first and last line of a document and
// silently replaces nothing.
const COVERAGE_HEADING_RE = new RegExp('##[ \\t]+Coverage note[ \\t]*/[ \\t]*覆盖说明');
const isHeadingLine = (line) => COVERAGE_HEADING_RE.test(line);

/** The heading line replaced by a closed fence around it: inert, not structure. */
function fenceCoverageHeading(md) {
  let done = false;
  return md.split('\n').map((line) => {
    if (!isHeadingLine(line)) return line;
    assert.ok(!done, 'the fixture carries one Coverage-note heading, not two');
    done = true;
    return [TILDE_FENCE, line, TILDE_FENCE].join('\n');
  }).join('\n');
}

/** The heading line deleted outright. */
function dropCoverageHeading(md) {
  let done = false;
  return md.split('\n').filter((line) => {
    if (!isHeadingLine(line)) return true;
    done = true;
    return false;
  }).join('\n');
}
const SOURCES_TO_EOF = /\n\n## Sources[\s\S]*$/;
const INDENTED_MARKET = '  - **Indented market** - not a story. [src:BBC 2026-09-29 12:10](https://example.com/i1) [prov:full]';

// ---------------------------------------------------------------------------
// A1 [HIGH] - the section-completeness rule is armed by the Coverage-note
// HEADING, which no gate requires: missingAspectProblems() returns [] unless
// some non-inert line maps to the coverage section (sections.mjs, its first
// guard). Delete
// or fence that one heading and D1 and D2 come back: with the whole
// "## Global" section also gone both gates exit 0 and a section-less briefing
// is delivered as a shorter one; with Global intact the mandatory note silently
// leaves the document. The note's LINES are mandatory (D5); its HEADING is
// required by nothing, so the whole completeness rule hangs off a line any
// writer can fence or delete.
// ---------------------------------------------------------------------------

test('a heading that is only fenced is not the Coverage note, so a note line becomes a refusal (A1)', (t) => {
  // Control: the fixture the variants are cut from is green, so a green variant
  // below can only be the fenced heading being read as the note it is not.
  const ok = writeFixture(t, fixtureMd(), 'control.md');
  const gok = runGates(ok.path, ok.dir);
  assert.equal(gok.provenance.status, 0, gateReason(gok.provenance));
  assert.equal(gok.diversity.status, 0, gateReason(gok.diversity));

  const fenced = (label, md) => {
    // The fixture must really hide the heading, not merely leave it alone.
    const lines = md.split('\n');
    const at = lines.indexOf(COVERAGE_HEADING_TEXT);
    assert.ok(at > 0, label + ': the fixture must still carry the Coverage-note heading');
    // The heading must be inert, not at a live column zero. In the tight-fence
    // variants that means the fence lines immediately bracket it; in the
    // one-fence-opened-at-###-Economy variant the closing fence is at EOF.
    const open = lines.indexOf(TILDE_FENCE);
    const close = lines.lastIndexOf(TILDE_FENCE);
    assert.ok(open >= 0 && open < at && close > at,
      label + ': the heading must sit inside a closed fence, not at a live column zero');
    assert.ok(md.includes('- Window: 2026-10-10'), label + ': the fixture must still carry the note lines');
    const f = writeFixture(t, md, label + '.md');
    const g = runGates(f.path, f.dir);
    for (const [name, res] of [['check-provenance', g.provenance], ['check-diversity', g.diversity]]) {
      assert.notEqual(res.status, 0, name + ' must refuse a note whose heading is inert (' + label
        + '); it said: ' + gateReason(res));
      assert.match(gateReason(res), /Coverage note|覆盖说明|Global/i,
        name + ' must name what it could not account for (' + label + '): ' + gateReason(res));
    }
  };

  // (b) the heading is hidden inside a closed fence. Every note line then reads
  // as a flush paragraph before any section: the line is whatever it is, and the
  // gates must say so rather than reading the prose as the note.
  fenced('fenced-heading-and-global',
    fenceCoverageHeading(fixtureMd({ missingSectionHeading: true, dropAllAspects: true })));
  // (c) the heading is fenced with Global intact: the mandatory note silently
  // leaves the document as ordinary paragraphs and nothing says so.
  fenced('fenced-heading-global-intact', fenceCoverageHeading(fixtureMd()));
  // (d) one closed fence opened at "### Economy" and closed at the document's
  // end, so all seven Global aspect headings AND the note heading read as inert.
  fenced('fence-economy-to-eof', fixtureMd().replace('### Economy', TILDE_FENCE)
    .replace(SOURCES_TO_EOF, '\n' + TILDE_FENCE + '\n'));
});

test('a briefing that deletes the Coverage-note heading AND the Global section is refused (A1)', (t) => {
  // The exact D1 document, with the note heading deleted as well: nobody then
  // maps to the coverage section, so the completeness rule is disarmed and both
  // gates exit 0 with "Global: 0 items".
  const md = dropCoverageHeading(fixtureMd({ missingSectionHeading: true, dropAllAspects: true }));
  assert.ok(!md.split('\n').includes(COVERAGE_HEADING_TEXT), 'the fixture must delete the Coverage-note heading');
  const f = writeFixture(t, md, 'deleted-heading-and-global.md');
  const g = runGates(f.path, f.dir);
  for (const [name, res] of [['check-provenance', g.provenance], ['check-diversity', g.diversity]]) {
    assert.notEqual(res.status, 0, name + ' must refuse a briefing with no Global section and no Coverage-note'
      + ' heading; it said: ' + gateReason(res));
    assert.match(gateReason(res), /Coverage note|覆盖说明|Global/i,
      name + ' must name what it could not account for: ' + gateReason(res));
  }
});
// A2 [MEDIUM] - a section heading may appear twice and the union across the
// occurrences satisfies completeness and order, while the renderer publishes
// the section twice. "## Global" is a boolean in sections.mjs (opened[key])
// and seen[key] accumulates across every occurrence, so splitting a section is
// invisible to every gate.
// ---------------------------------------------------------------------------

/** The fixture with a given section's aspect list split across two identical headings. */
function splitSectionMd(md, sectionHeading, nextHeading) {
  const lines = md.split('\n');
  const start = lines.indexOf(sectionHeading);
  const end = lines.indexOf(nextHeading);
  assert.ok(start >= 0 && end > start, 'the fixture must carry ' + sectionHeading + ' before ' + nextHeading);
  const body = lines.slice(start + 1, end);
  const aspectIndexes = body.map((l, i) => [l, i]).filter(([l]) => /^### /.test(l)).map(([, i]) => i);
  assert.equal(aspectIndexes.length, 7, 'the fixture must split a seven-aspect section');
  const mid = aspectIndexes[3];
  return lines.slice(0, start)
    .concat([sectionHeading], body.slice(0, mid), [sectionHeading], body.slice(mid), lines.slice(end))
    .join('\n');
}

test('a section heading that appears twice is refused, naming the section (A2)', (t) => {
  const cases = [
    ['## Global', splitSectionMd(fixtureMd(), '## Global', '## China / 中国')],
    ['## China / 中国', splitSectionMd(fixtureMd(), '## China / 中国', '## Watchlist / 持续关注')],
  ];
  for (const [heading, md] of cases) {
    assert.equal(md.split('\n').filter((l) => l === heading).length, 2,
      'the fixture must carry ' + heading + ' twice');
    const f = writeFixture(t, md, 'twice.md');
    const g = runGates(f.path, f.dir);
    for (const [name, res] of [['check-provenance', g.provenance], ['check-diversity', g.diversity]]) {
      assert.notEqual(res.status, 0, name + ' must refuse a doubled "' + heading
        + '" section heading; it said: ' + gateReason(res));
      assert.match(gateReason(res), /Global|China|中国/,
        name + ' must name the doubled section: ' + gateReason(res));
    }
  }
});

// ---------------------------------------------------------------------------
// A3 [LOW-MED] - an indented bold/story-shaped bullet inside the Coverage note
// is accepted, against the contract's note rules ("A bold or story-shaped bullet
// in the note stays refused, always" and "refuse a story-shaped bullet anywhere
// in the note"). The implementation exempts it as an inert sub-note
// (scripts/lib/sections.mjs inertSubNote, line 1428:
// inertSubNote = indented && isStoryLine(stripped) && !noteStoryLine(stripped)),
// which is
// the same shape the rule names.
//
// Reading pinned: "a bold or story-shaped bullet in the note stays refused,
// ALWAYS" - the contract's absolute reading. The narrower reading ("only note
// PROSE that quotes a marker is refused; a sub-note bullet is exempt") is the
// one the code takes, and it is what lets the sweep's shape through. The
// control re-asserts the pinned legitimate case - the same indented bullet
// shape OUTSIDE the Coverage note - which no reading refuses.
// ---------------------------------------------------------------------------

test('an indented story-shaped bullet in the Coverage note is refused, not exempted as a sub-note (A3)', (t) => {
  // The sweep's exact shape: an indented bold bullet with a real [src:] and
  // [prov:full], i.e. a genuine story line by the contract's own grammar.
  const hidden = '  - **Hidden story** - summary. [src:BBC 2026-09-29 12:10](https://www.bbc.co.uk/x) [prov:full]';
  const md = fixtureMd({ note: notePlus(hidden) });
  const expected = lastLineOf(md, 'Hidden story');
  assert.ok(expected > 0, 'the fixture must place the indented story bullet in the note');
  const f = writeFixture(t, md, 'indented-story.md');
  const g = runGates(f.path, f.dir);
  for (const [name, res] of [['check-provenance', g.provenance], ['check-diversity', g.diversity]]) {
    assert.notEqual(res.status, 0, name + ' must refuse a story-shaped bullet in the Coverage note; it said: '
      + gateReason(res));
    const named = /line\s+(\d+)/i.exec(gateReason(res));
    assert.ok(named && Number(named[1]) === expected,
      name + ' must name line ' + expected + ', the note line it refuses: ' + gateReason(res));
  }
  // Control: the same bullet shape outside the note keeps its current
  // behaviour (tests/check-provenance.test.mjs, "an indented bullet is never a
  // story, in any bucket"): an indented bullet is never a story in a non-story
  // section, so it is inert and the briefing stays accepted.
  const elsewhere = fixtureMd().replace('| S&P 500 |', INDENTED_MARKET + '\n| S&P 500 |');
  assert.ok(elsewhere.includes('Indented market'), 'the control injection did not apply');
  const c = writeFixture(t, elsewhere, 'indented-elsewhere.md');
  const gc = runGates(c.path, c.dir);
  assert.equal(gc.provenance.status, 0,
    'an indented bullet outside the note is still inert, never a story: ' + gateReason(gc.provenance));
  assert.equal(gc.diversity.status, 0, gateReason(gc.diversity));
});
// ---------------------------------------------------------------------------
// A4 [LOW] - NOTE_MARKER_SYNTAX opens on nine brackets (sections.mjs), so
// ordinary CJK prose around a fullwidth parenthesis, a corner bracket or the
// fullwidth square bracket is refused as "marker syntax". The rule exists to
// keep a naive marker grep honest, and a naive grep for the ASCII forms the
// contract forbids ("[prov:...]", "[src:]", "[alt:]", "[find:]") does not
// match a fullwidth bracket at all - so the non-ASCII forms must fail OPEN,
// and the ASCII forms must keep failing closed.
// ---------------------------------------------------------------------------

test('the marker rule draws its boundary at the ASCII brackets, so CJK prose is accepted (A4)', (t) => {
  const prose = [
    ['a fullwidth parenthesis around alt', '- 备注（alt：备选标题见上）。'],
    ['a CJK corner bracket around src', '- 参见【src：附录】。'],
    ['the fullwidth square bracket around find', '- 说明［find：见上文］。'],
  ];
  for (const [label, line] of prose) {
    const md = fixtureMd({ note: notePlus(line) });
    const f = writeFixture(t, md, 'cjk-prose.md');
    const g = runGates(f.path, f.dir);
    for (const [name, res] of [['check-provenance', g.provenance], ['check-diversity', g.diversity]]) {
      assert.equal(res.status, 0, name + ' must accept ordinary CJK prose (' + label + '): '
        + JSON.stringify(line) + ' -> ' + gateReason(res));
    }
  }
  // Guard: the ASCII forms the contract actually forbids stay refused, so the
  // boundary above cannot be met by dropping the rule.
  for (const line of ['- the [src: form is quoted here.', '- the [prov:link] form is quoted here.']) {
    const md = fixtureMd({ note: notePlus(line) });
    const f = writeFixture(t, md, 'ascii-marker.md');
    const g = runGates(f.path, f.dir);
    for (const [name, res] of [['check-provenance', g.provenance], ['check-diversity', g.diversity]]) {
      assert.notEqual(res.status, 0, name + ' must still refuse the ASCII marker it exists for: '
        + JSON.stringify(line) + ' -> ' + gateReason(res));
    }
  }
});

// ---------------------------------------------------------------------------
// A5 [LOW] - the 200 bound counts code points (sections.mjs, `[...line].length`)
// while the message says "characters" and the contract does not define the unit. A note line of 101 visible characters built from a
// combining mark is 201 code points and is refused as "201 characters", a
// number a reader counting what they see can never reproduce. The unit the code
// counts, the unit the message names and the unit the document defines must be
// the same one.
// ---------------------------------------------------------------------------

test('the note length bound counts a unit it names, and names the unit it counts (A5)', (t) => {
  // The line is 101 graphemes (what a reader sees) and 201 code points, so the
  // two units disagree about whether it is over the 200 bound. Each ASCII letter
  // carries a combining acute accent, which makes the grapheme reading
  // independent of how a segmenter chooses to group a long mark run.
  const MARK = String.fromCharCode(0x301);
  const body = 'a' + MARK + ('b' + MARK).repeat(93) + ' end.';
  const line = '- ' + MARK.repeat(201 - 2 - [...body].length) + body;
  const codePoints = [...line].length;
  const graphemes = [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(line)].length;
  assert.equal(codePoints, 201, 'the fixture must be 201 code points');
  assert.equal(graphemes, 101, 'the fixture must be 101 visible characters (graphemes)');
  const f = writeFixture(t, fixtureMd({ note: notePlus(line) }), 'combining.md');
  const g = runGates(f.path, f.dir);
  const contractDoc = doc('reference/output-contract.md');
  const sentence = /No note line exceeds[^.]*/i.exec(contractDoc);
  assert.ok(sentence, 'reference/output-contract.md must state the note length bound');
  const namesGraphemes = /grapheme|visible character/i.test(sentence[0]);
  const namesCodePoints = /code point/i.test(sentence[0]);
  assert.ok(namesGraphemes || namesCodePoints,
    'the note length bound must name the unit it counts; the contract only says: ' + JSON.stringify(sentence[0]));
  for (const [name, res] of [['check-provenance', g.provenance], ['check-diversity', g.diversity]]) {
    assert.notEqual(res.status, 0, name + ' must refuse the over-limit note line: ' + gateReason(res));
    const m = /(\d+)\s*(grapheme|visible character|code point)/i.exec(gateReason(res));
    const said = /line\s+\d+[^\n]*/i.exec(gateReason(res));
    assert.ok(m, name + ' must report the count in the unit the document names, not the bare word "characters": '
      + (said ? said[0] : gateReason(res)));
    const reported = Number(m[1]);
    const expected = namesGraphemes ? graphemes : codePoints;
    assert.equal(reported, expected, name + ' reported ' + reported + ' ' + m[2] + ' but the line is '
      + expected + ' ' + (namesGraphemes ? 'graphemes' : 'code points') + ' (' + graphemes
      + ' visible characters, ' + codePoints + ' code points)');
  }
});

// ---------------------------------------------------------------------------
// A6 [LOW] - the D12 class survives in fetch-feeds: "--only" with no "--feeds"
// names no feed, fetches nothing, writes {"feeds": [], "itemCount": 0} and
// exits 0 with empty stderr - a discovery run indistinguishable from a quiet
// news day. The flag pair is legitimate; the empty feed list is not.
// ---------------------------------------------------------------------------

test('fetch-feeds refuses --only with no --feeds, rather than exiting 0 empty (A6)', (t) => {
  const dir = tempDir(t);
  const out = join(dir, '.feeds.json');
  const res = runScript('fetch-feeds.mjs', ['--only', '--out', out, '--timeout', '1000'],
    { cwd: dir, timeout: 60000 });
  assert.notEqual(res.status, 0, 'fetch-feeds --only with no --feeds must be refused, not exit 0 with an empty '
    + 'payload; it exited ' + res.status + ' with stderr ' + JSON.stringify(res.stderr.slice(0, 200))
    + ' and stdout ' + JSON.stringify(res.stdout.slice(0, 200)));
  assert.match(gateReason(res) || (existsSync(out) ? readText(out) : ''), /--feeds|--only|no feeds|feed list/i,
    'the refusal must name the missing feed selection: stderr ' + JSON.stringify(res.stderr.slice(0, 300))
    + ' stdout ' + JSON.stringify(res.stdout.slice(0, 300)));
  // Guard: the legitimate pair is not what the refusal is about. A named feed
  // that cannot be reached still fails as a fetch, not as a usage error.
  const legit = runScript('fetch-feeds.mjs',
    ['--only', '--feeds', 'http://127.0.0.1:1/rss', '--out', join(dir, '.legit.json'), '--timeout', '1000'],
    { cwd: dir, timeout: 60000 });
  assert.equal(legit.status, 1, 'the legitimate --only --feeds pair must keep working: it exited ' + legit.status
    + ' with stderr ' + JSON.stringify(legit.stderr.slice(0, 200)));
  assert.match(legit.stderr, /feeds failed|itemCount/i,
    'a named feed that cannot be reached still fails as a fetch: ' + JSON.stringify(legit.stderr.slice(0, 200)));
});

// ---------------------------------------------------------------------------
// A7 [LOW] - the two gates still report different causes for the same
// unreadable document: a lone-CR document is refused by check-diversity
// (exit 2, "line 1 lone carriage return") but check-provenance exits 1 with
// "no story lines found" and never mentions the CR. D13's core (both refuse)
// holds; the cause does not agree.
// ---------------------------------------------------------------------------

test('both gates name the lone carriage return in a lone-CR document (A7)', (t) => {
  const crOnly = fixtureMd().replace(/\n/g, '\r');
  assert.ok(!crOnly.includes('\n'), 'the fixture must carry lone-CR line endings only');
  const f = writeFixture(t, crOnly, 'cr-only.md');
  const prov = runScript('check-provenance.mjs', [f.path], { cwd: f.dir });
  const div = runScript('check-diversity.mjs', [f.path], { cwd: f.dir });
  for (const [name, res] of [['check-provenance', prov], ['check-diversity', div]]) {
    assert.notEqual(res.status, 0, name + ' must refuse a document it cannot read: ' + gateReason(res));
    assert.match(gateReason(res), /carriage return|line ending|line break/i,
      name + ' must name the lone carriage return as the cause, not a shorter briefing: ' + gateReason(res));
  }
});

// ---------------------------------------------------------------------------
// A8 [LOW] - reference/state-schema.md says plan will "do not otherwise mutate
// state" and "only adds plannedWindow", but plan now de-duplicates the stored
// items on its write (update-state.mjs, the D10 fix) and leaves the derived
// watchlist as it found it, so the document and the code disagree. Assert they
// agree: either the document states what plan now writes, or plan stops
// rewriting the item index.
// ---------------------------------------------------------------------------

test('the state-schema plan row describes what plan actually writes (A8)', (t) => {
  const docText = doc('reference/state-schema.md');
  const planRow = docText.split('\n').find((l) => /^\|\s*plan\s*\|/.test(l));
  assert.ok(planRow, 'state-schema.md must carry a plan row in the command table');
  const expectedOnlyPlannedWindow = /only adds `plannedWindow`/i.test(planRow) || /only adds/i.test(planRow);
  const allowsMore = /dedup|de-dup|duplicate|collapse|one entry per \(date,title\)|one entry per key/i.test(planRow);
  assert.ok(expectedOnlyPlannedWindow || allowsMore,
    'the plan row must either say plan only adds plannedWindow, or state the mutation it performs: ' + planRow);

  // Run plan for real, against a copy of scripts/ so the production state file
  // is never touched. A state holding one (date,title) pair and no watchlist is
  // exactly what the doc says plan will leave alone.
  const dir = tempDir(t);
  cpSync(join(SKILL_ROOT, 'scripts'), join(dir, 'scripts'), { recursive: true });
  const now = Date.now();
  const iso = new Date(now - 3600000).toISOString();
  const day = iso.slice(0, 10);
  const entry = {
    title: 'Duplicated headline', section: 'global', aspect: 'Economy', outlet: 'BBC',
    primaryUrl: 'https://www.bbc.co.uk/news/dup', flags: ['new'], watch: true, date: day, lastSeen: iso,
  };
  const statePath = writeText(join(dir, 'state.json'), JSON.stringify({
    version: 2, updatedAt: iso, lastBriefingAt: iso, lastBriefingDate: day,
    window: { label: 'x' }, plannedWindow: null, items: [entry, Object.assign({}, entry)], watchlist: [],
  }, null, 2) + '\n');
  const before = JSON.parse(readText(statePath));
  const res = runScript('update-state.mjs', ['plan', '--state', statePath], { cwd: dir });
  assert.equal(res.status, 0, gateReason(res));
  const after = JSON.parse(readText(statePath));
  const mutated = after.items.length !== before.items.length
    || JSON.stringify(after.watchlist) !== JSON.stringify(before.watchlist);
  if (expectedOnlyPlannedWindow) {
    assert.ok(!mutated, 'state-schema.md says plan will "only add plannedWindow" and "not otherwise mutate state", '
      + 'but plan rewrote the item index: items ' + before.items.length + ' -> ' + after.items.length
      + ', watchlist ' + JSON.stringify(after.watchlist) + '; stderr ' + JSON.stringify(res.stderr.slice(0, 200)));
  }
});

// ===========================================================================
// Root-cause round (rc-test-brief.md), R1-R5.
//
// The root cause: the completeness rule and the mandatory-note rule were armed
// by INFERRING that a document is a briefing from the set of section headings it
// happens to contain (isBriefingDocument / the "fragment" carve-out). Every
// carve-out is therefore a route that disarms them, and every heading a writer
// can remove is another route. These tests pin the PROPERTY - a document that
// carries a title/header line or any story line is a briefing and is held to the
// whole contract - not the implementation that will carry it. Each new test
// FAILS at 62c02ea for the reason its name gives.
// ===========================================================================

const RC = {
  top: '## Top stories / 今日要闻',
  market: '## Market snapshot / 市场快照',
  global: '## Global',
  china: '## China / 中国',
  watch: '## Watchlist / 持续关注',
  note: COVERAGE_HEADING_TEXT,
  sources: '## Sources / 来源',
};

/** fixtureMd() with each named whole section-heading LINE deleted outright. */
function dropSectionHeadings(md, headings) {
  const wanted = new Set(headings);
  const seen = new Set();
  const kept = md.split('\n').filter((line) => {
    if (!wanted.has(line)) return true;
    seen.add(line);
    return false;
  });
  for (const heading of wanted) {
    assert.ok(seen.has(heading), 'the fixture must carry the section heading "' + heading + '" to drop it');
  }
  return kept.join('\n');
}

/** fixtureMd() with every '### ' aspect heading line deleted; its stories stay. */
function dropAspectHeadings(md) {
  const lines = md.split('\n');
  const kept = lines.filter((line) => !/^#{3}\s/.test(line));
  assert.ok(kept.length < lines.length, 'the fixture must carry aspect headings to drop');
  return kept.join('\n');
}

/** fixtureMd() with the Coverage-note heading emitted behind one prefix. */
const rcHeadingUnder = (prefix) => (line) => (line === COVERAGE_HEADING_TEXT ? prefix + line : null);

/** The '<h2>' texts the renderer published, in order. */
function renderedH2(html) {
  return [...html.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/g)].map((m) => m[1]);
}

const rcIsNote = (name) => /Coverage note|覆盖说明/i.test(name);

/** Run both gates and the renderer over one document; never asserts. */
function rcRun(t, md, name) {
  const f = writeFixture(t, md, name);
  const g = runGates(f.path, f.dir);
  const h2 = g.render.status === 0 ? renderedH2(readText(join(f.dir, 'out.html'))) : null;
  return { dir: f.dir, path: f.path, g, h2 };
}

/** One compact line of what a consumer did, for a failure message. */
const rcSaid = (res) => (gateReason(res) || '').replace(/\s+/g, ' ').trim().slice(0, 400);

// ---------------------------------------------------------------------------
// R1 [HIGH] - dropping BOTH story sections is refused whatever other headings
// are present or absent. The disarming route is the "fragment" state: a document
// whose only declared '## ' sections are Global and China has committed to
// nothing, so both rules switch off. It is still a briefing - it carries a title
// line and story lines - and every route that removes the note heading together
// with the other structural headings, or that leaves the document with no
// section heading it is willing to count, is refused. Control: the
// contract-shaped fixture passes.
// ---------------------------------------------------------------------------

test('R1: deleting both story sections is refused whatever other headings remain (completeness is armed by the document, not its section set)', (t) => {
  const control = rcRun(t, fixtureMd(), 'rc1-control.md');
  assert.equal(control.g.provenance.status, 0, gateReason(control.g.provenance));
  assert.equal(control.g.diversity.status, 0, gateReason(control.g.diversity));

  const routes = [
    // (a) only the two story-section headings go; the other five headings stay.
    ['both story-section headings deleted, the other five intact',
      (md) => dropSectionHeadings(md, [RC.global, RC.china])],
    // (b) all seven section headings go: story lines, note bullets and source
    //     bullets are all that is left.
    ['all seven section headings deleted',
      (md) => dropSectionHeadings(md, [RC.top, RC.market, RC.global, RC.china, RC.watch, RC.note, RC.sources])],
    // (c) the sweep-3 route: the five structural headings go and both story
    //     sections stay, so the document declares Global and China and nothing
    //     else - the exact state the fragment carve-out calls "not a briefing".
    ['the five structural headings deleted, Global and China kept, aspects intact',
      (md) => dropSectionHeadings(md, [RC.top, RC.market, RC.watch, RC.note, RC.sources])],
    // (d) the same, with every aspect heading gone too (the sweep's F6 route):
    //     a document of story lines and note bullets under two section headings.
    ['the five structural headings and every aspect heading deleted (sweep-3 F6 route)',
      (md) => dropAspectHeadings(dropSectionHeadings(md, [RC.top, RC.market, RC.watch, RC.note, RC.sources]))],
  ];

  const observed = [];
  for (const [label, route] of routes) {
    const md = route(fixtureMd());
    const r = rcRun(t, md, 'rc1.md');
    for (const [name, res] of [['check-provenance', r.g.provenance], ['check-diversity', r.g.diversity]]) {
      observed.push({ label, name, status: res.status, said: rcSaid(res) });
    }
  }
  const dump = observed.map((o) => o.name + ' | ' + o.label + ' -> exit ' + o.status + ' | ' + o.said).join('\n');
  for (const o of observed) {
    assert.notEqual(o.status, 0, o.name + ' must refuse "' + o.label
      + '"; the routes and what the gates said were:\n' + dump);
  }
  for (const [label] of routes) {
    // At least one gate must name what it could not account for. (A document
    // with no story line left to count is refused in those words instead, and
    // that is still a refusal.)
    const pair = observed.filter((o) => o.label === label);
    assert.ok(pair.some((o) => /Global|China|中国|Coverage note|覆盖说明/.test(o.said)),
      'a gate must name the section or note it could not account for in "' + label
      + '"; observed:\n' + dump);
  }
});

// ---------------------------------------------------------------------------
// R2 [HIGH] - a Coverage-note heading that is INDENTED (one, two, three spaces
// or a tab) or BOM-prefixed must be treated exactly as the unindented heading:
// the note rules apply to the lines under it, and the renderer never drops the
// section while the gates call the document acceptable. Today three readers
// disagree about what a heading is - declaredSections() trims the line and
// counts the section present, coverageNoteProblems() tests the raw line and
// never enters the note, and the renderer drops the BOM form - so a note line
// that is over-long, quotes marker syntax, is flush prose, or is absent
// entirely passes both gates.
// ---------------------------------------------------------------------------

const RC_HEADING_FORMS = [
  ['one leading space', ' '],
  ['two leading spaces', '  '],
  ['three leading spaces', '   '],
  ['a leading tab', '\t'],
  ['a leading BOM', '\uFEFF'],
];

const RC_NOTE_KINDS = [
  ['an over-long note line', () => noteText(7) + '\n- ' + 'y'.repeat(250) + '.', /no note line may exceed 200/],
  ['a note line quoting marker syntax', () => noteText(7) + '\n- The note never quotes [src: x] here.', /quotes marker syntax/],
  ['a flush prose line', () => noteText(7) + '\nA flush non-bullet prose line.', /not a "- " bullet/],
  ['no note line at all', () => '', /carries no note line at all/],
];

for (const [formLabel, prefix] of RC_HEADING_FORMS) {
  test('R2: a Coverage-note heading with ' + formLabel + ' is checked exactly like the unindented one', (t) => {
    const observed = [];
    for (const [kindLabel, noteOf, anchor] of RC_NOTE_KINDS) {
      const moved = rcRun(t, fixtureMd({ note: noteOf(), inject: rcHeadingUnder(prefix) }), 'rc2-moved.md');
      observed.push({
        kindLabel, anchor,
        prov: moved.g.provenance.status, div: moved.g.diversity.status,
        provSaid: rcSaid(moved.g.provenance), divSaid: rcSaid(moved.g.diversity),
        renderStatus: moved.g.render.status,
        noteH2: moved.h2 ? moved.h2.filter(rcIsNote).length : 0, h2: moved.h2,
      });
    }
    const dump = observed.map((o) => o.kindLabel + ' | prov exit ' + o.prov + ' | div exit ' + o.div
      + ' | render exit ' + o.renderStatus + ' | Coverage-note <h2>: ' + o.noteH2
      + ' | prov said: ' + o.provSaid).join('\n');
    for (const o of observed) {
      assert.notEqual(o.prov, 0, 'check-provenance must refuse ' + o.kindLabel
        + ' under a Coverage-note heading with ' + formLabel + '; observed:\n' + dump);
    }
    for (const o of observed) {
      assert.notEqual(o.div, 0, 'check-diversity must refuse ' + o.kindLabel
        + ' under a Coverage-note heading with ' + formLabel + '; observed:\n' + dump);
    }
    for (const o of observed) {
      // "Treated exactly as the unindented heading": the same note rule fires,
      // named by the same documented cause. A refusal for some other reason -
      // the indentation itself, say - is not this property: the note's own rules
      // must reach the line.
      assert.match(o.provSaid + ' ' + o.divSaid, o.anchor,
        'the note rules must apply under a Coverage-note heading with ' + formLabel
        + ': ' + o.kindLabel + ' must be refused with its documented cause; observed:\n' + dump);
    }
    for (const o of observed) {
      // Never silently dropped: a document the gates accept must not lose the
      // section from its artifact.
      assert.ok(o.renderStatus !== 0 || o.noteH2 === 1,
        'while the gates accepted ' + o.kindLabel + ' under a Coverage-note heading with ' + formLabel
        + ', the renderer did not publish exactly one Coverage-note section: it published '
        + o.noteH2 + ' in ' + JSON.stringify(o.h2));
    }
  });
}

// ---------------------------------------------------------------------------
// R3 [MED] - a second occurrence of ANY mapped section heading is refused, not
// only Global and China, and the section is never published twice. The counter
// in aspectProblems() only ever incremented for the two story sections, so a
// doubled Coverage note, Top stories, Market snapshot, Watchlist or Sources
// heading passed both gates while the renderer emitted the section twice.
// ---------------------------------------------------------------------------

const RC_DUPLICATED_SECTIONS = [
  ['Coverage note', RC.note],
  ['Top stories', RC.top],
  ['Market snapshot', RC.market],
  ['Watchlist', RC.watch],
  ['Sources', RC.sources],
];

for (const [label, heading] of RC_DUPLICATED_SECTIONS) {
  test('R3: a doubled "' + label + '" section heading is refused and never published twice', (t) => {
    const md = fixtureMd().replace(heading, heading + '\n' + heading);
    assert.equal(md.split('\n').filter((l) => l === heading).length, 2,
      'the fixture must carry the "' + label + '" heading twice');
    const r = rcRun(t, md, 'rc3.md');
    const name = heading.replace(/^##\s+/, '');
    const published = r.h2 ? r.h2.filter((n) => n.trim() === name).length : 0;
    const accepted = r.g.provenance.status === 0 && r.g.diversity.status === 0;
    const evidence = 'prov exit ' + r.g.provenance.status + ' | div exit ' + r.g.diversity.status
      + ' | render exit ' + r.g.render.status + ' | rendered <h2>: ' + JSON.stringify(r.h2)
      + ' | ' + rcSaid(r.g.provenance) + ' | ' + rcSaid(r.g.diversity);
    assert.notEqual(r.g.provenance.status, 0,
      'check-provenance must refuse a doubled "' + label + '" section heading; observed: ' + evidence);
    assert.notEqual(r.g.diversity.status, 0,
      'check-diversity must refuse a doubled "' + label + '" section heading; observed: ' + evidence);
    // The published artifact must never carry the section twice while the gates
    // call the document acceptable.
    assert.ok(!accepted || published <= 1,
      'the "' + label + '" section must not be published twice: ' + evidence);
  });
}

// ---------------------------------------------------------------------------
// R5 [LOW] - the marker rule must cover the rest of the Unicode
// Default_Ignorable_Code_Point category (U+FE0E, U+FE0F, U+E0100, U+180B,
// U+17B4, U+2065 hide the keyword today) and the separator variants a writer can
// substitute for the colon (U+FE55, U+FE13, U+2236, U+FE54, plus "/" and "("
// inside the ASCII brackets). A note line that carries any of them is the
// marker syntax the note never quotes.
// ---------------------------------------------------------------------------

const rcMarkerNote = (word) => fixtureMd({ note: noteText(7) + '\n- The note says [' + word + ':link] in passing.' });

test('R5: an invisible character inside the marker keyword hides nothing (Default_Ignorable_Code_Point)', (t) => {
  const probes = [
    ['U+FE0E', 'pro\uFE0Ev'], ['U+FE0F', 'pro\uFE0Fv'], ['U+E0100', 'pro\u{E0100}v'],
    ['U+180B', 'pro\u180Bv'], ['U+17B4', 'pro\u17B4v'], ['U+2065', 'pro\u2065v'],
  ];
  const observed = [];
  for (const [label, word] of probes) {
    const r = rcRun(t, rcMarkerNote(word), 'rc5-invisible.md');
    observed.push({ label, prov: r.g.provenance.status, div: r.g.diversity.status,
      said: rcSaid(r.g.provenance) + ' | ' + rcSaid(r.g.diversity) });
  }
  const dump = observed.map((o) => o.label + ' -> prov exit ' + o.prov + ', div exit ' + o.div
    + ' | ' + o.said).join('\n');
  for (const o of observed) {
    assert.notEqual(o.prov, 0, 'check-provenance must refuse "[pro' + o.label + 'v:link]" in a note line'
      + ' (the character is Default_Ignorable and hides the keyword); observed:\n' + dump);
    assert.notEqual(o.div, 0, 'check-diversity must refuse "[pro' + o.label + 'v:link]" in a note line; observed:\n' + dump);
    assert.match(o.said, /marker syntax/, 'the refusal for ' + o.label
      + ' must name the marker rule; observed:\n' + dump);
  }
});

test('R5: the separator variants inside the ASCII brackets are refused (U+FE55, U+FE13, U+2236, U+FE54, /, ()', (t) => {
  const probes = [
    ['U+FE55', 'prov\uFE55'], ['U+FE13', 'prov\uFE13'], ['U+2236', 'prov\u2236'],
    ['U+FE54', 'prov\uFE54'], ['a slash', 'prov/'], ['a parenthesis', 'prov('],
  ];
  const observed = [];
  for (const [label, word] of probes) {
    const r = rcRun(t, rcMarkerNote(word), 'rc5-separator.md');
    observed.push({ label, prov: r.g.provenance.status, div: r.g.diversity.status,
      said: rcSaid(r.g.provenance) + ' | ' + rcSaid(r.g.diversity) });
  }
  const dump = observed.map((o) => o.label + ' -> prov exit ' + o.prov + ', div exit ' + o.div
    + ' | ' + o.said).join('\n');
  for (const o of observed) {
    assert.notEqual(o.prov, 0, 'check-provenance must refuse a note line carrying ' + o.label
      + ' as the marker separator; observed:\n' + dump);
    assert.notEqual(o.div, 0, 'check-diversity must refuse a note line carrying ' + o.label
      + ' as the marker separator; observed:\n' + dump);
    assert.match(o.said, /marker syntax/, 'the refusal for ' + o.label
      + ' must name the marker rule; observed:\n' + dump);
  }
});


// ===========================================================================
// Reader-unification round: the Unicode-whitespace heading family (U1-U5).
//
// THE DEFECT: two heading readers disagree. declaredSections(), aspectProblems(),
// missingAspectProblems(), headings()/unknownHeadings() and distinctStoryTitles()
// test "line.trim() + isHeading", and String.prototype.trim() strips the whole
// ECMAScript WhiteSpace set. readHeading()/contentLine() - THE heading reader
// used by coverageNoteProblems(), structureProblems(), both gate loops and
// scripts/render-html.mjs - strips only ' ', '\t' and U+FEFF. One U+00A0 (or
// U+3000, U+2009, U+2007, U+202F, U+000B, U+000C, U+2028, U+2029) before a
// heading therefore makes the heading invisible to the note, duplicate and
// structure rules while declaredSections() still counts the section declared,
// and the renderer publishes the heading line as a paragraph.
//
// Every test below FAILS at 58533ca for the reason its name gives. The property
// they pin is uniform: a heading written behind any ECMAScript whitespace prefix
// is the heading it was meant to be to every reader. The fix direction is one
// reader (or contentLine() stripping the same set), so no test here asserts a
// private implementation.
//
// Process finding behind them (adversarial-sweep-4 NEW-2/NEW-3, security-rc
// RC-1/RC-2/RC-3): the suite passed 346/0 while all of these were live, because
// the only heading forms the suite exercised were space x1-3, a tab and a BOM.
// ===========================================================================

/** The ECMAScript-WhiteSpace characters trim() strips and contentLine() does not. */
const RU_WS_PREFIXES = [
  ['U+00A0 NO-BREAK SPACE', '\u00A0'],
  ['U+3000 IDEOGRAPHIC SPACE', '\u3000'],
  ['U+2009 THIN SPACE', '\u2009'],
  ['U+2007 FIGURE SPACE', '\u2007'],
  ['U+202F NARROW NO-BREAK SPACE', '\u202F'],
  ['U+000B LINE TABULATION', '\u000B'],
  ['U+000C FORM FEED', '\u000C'],
  ['U+2028 LINE SEPARATOR', '\u2028'],
  ['U+2029 PARAGRAPH SEPARATOR', '\u2029'],
];

/** Both gates only: the note, duplicate and structure rules all live here. */
function ruGates(path, dir) {
  return {
    provenance: runScript('check-provenance.mjs', [path], { cwd: dir }),
    diversity: runScript('check-diversity.mjs', [path], { cwd: dir }),
  };
}

/** Write a fixture and run both gates over it; never asserts. */
function ruRun(t, md, name) {
  const f = writeFixture(t, md, name);
  return { dir: f.dir, path: f.path, g: ruGates(f.path, f.dir) };
}

/** Both gates' refusals in one line, for a failure message. */
const ruBoth = (g) => 'check-provenance (exit ' + g.provenance.status + '): ' + rcSaid(g.provenance)
  + ' | check-diversity (exit ' + g.diversity.status + '): ' + rcSaid(g.diversity);

// ---------------------------------------------------------------------------
// U1 [HIGH] - the mandatory-note rule must not be disarmed by a heading prefix
// the two readers disagree about. For every prefix above the note rules stay
// armed: a note line quoting marker syntax, a note line over 200 code points and
// a zero-line note are each refused, and each refusal names the line it refuses.
// ---------------------------------------------------------------------------

const RU_NOTE_KINDS = [
  {
    label: 'a note line quoting marker syntax',
    note: (base) => base + '\n- The note never quotes [src: x] here.',
    needle: '[src: x] here',
  },
  {
    label: 'a note line over 200 code points',
    note: (base) => base + '\n- ' + 'y'.repeat(250) + '.',
    needle: 'y'.repeat(40),
  },
  {
    label: 'a zero-line note',
    note: () => '',
    needle: 'Coverage note / 覆盖说明',
  },
];

for (const [prefixLabel, prefix] of RU_WS_PREFIXES) {
  test('U1: a Coverage-note heading behind ' + prefixLabel + ' still arms every note rule', (t) => {
    const observed = [];
    for (const kind of RU_NOTE_KINDS) {
      const md = fixtureMd({ note: kind.note(noteText(7)), inject: rcHeadingUnder(prefix) });
      const expected = lastLineOf(md, kind.needle);
      assert.ok(expected > 0, 'the fixture must place the note line this case refuses');
      const r = ruRun(t, md, 'ru1.md');
      observed.push({
        kind: kind.label, expected,
        prov: r.g.provenance.status, div: r.g.diversity.status, said: ruBoth(r.g),
      });
    }
    const dump = observed.map((o) => o.kind + ' (note line ' + o.expected + ') -> prov '
      + o.prov + ', div ' + o.div + ' | ' + o.said).join('\n');
    for (const o of observed) {
      assert.notEqual(o.prov, 0, 'check-provenance must refuse ' + o.kind
        + ' under a Coverage-note heading behind ' + prefixLabel + '; observed:\n' + dump);
      assert.notEqual(o.div, 0, 'check-diversity must refuse ' + o.kind
        + ' under a Coverage-note heading behind ' + prefixLabel + '; observed:\n' + dump);
      const named = /line\s+(\d+)/i.exec(o.said);
      assert.ok(named && Number(named[1]) === o.expected,
        'the refusal for ' + o.kind + ' behind ' + prefixLabel + ' must name line ' + o.expected
        + ' - the note line it refuses; observed:\n' + dump);
      assert.match(o.said, /Coverage note/i,
        'the refusal for ' + o.kind + ' behind ' + prefixLabel
        + ' must name the Coverage note it refuses; observed:\n' + dump);
    }
  });
}

// ---------------------------------------------------------------------------
// U2 [HIGH] - the duplicate-section rule refuses a SECOND occurrence of every
// mapped section heading, whatever prefix the second one carries. The counter
// asks readHeading(); a prefix readHeading() does not strip makes the second
// heading invisible to it, so the doubled section passes both gates.
// ---------------------------------------------------------------------------

const RU_DOUBLED_SECTIONS = [
  ['Coverage note', RC.note],
  ['Market snapshot', RC.market],
  ['Top stories', RC.top],
  ['Watchlist', RC.watch],
  ['Sources', RC.sources],
];

for (const [prefixLabel, prefix] of RU_WS_PREFIXES) {
  test('U2: a second mapped section heading behind ' + prefixLabel + ' is refused as a duplicate', (t) => {
    const observed = [];
    for (const [label, heading] of RU_DOUBLED_SECTIONS) {
      const md = fixtureMd().replace(heading, heading + '\n' + prefix + heading);
      assert.ok(md.includes(prefix + heading),
        'the fixture must carry the prefixed second "' + label + '" heading');
      const r = ruRun(t, md, 'ru2.md');
      observed.push({
        label, prov: r.g.provenance.status, div: r.g.diversity.status, said: ruBoth(r.g),
      });
    }
    const dump = observed.map((o) => o.label + ' -> prov ' + o.prov + ', div ' + o.div
      + ' | ' + o.said).join('\n');
    for (const o of observed) {
      assert.notEqual(o.prov, 0, 'check-provenance must refuse the doubled "' + o.label
        + '" section heading written behind ' + prefixLabel + '; observed:\n' + dump);
      assert.notEqual(o.div, 0, 'check-diversity must refuse the doubled "' + o.label
        + '" section heading written behind ' + prefixLabel + '; observed:\n' + dump);
      assert.match(o.said, /appears\s+2\s+times|duplicat/i,
        'the refusal for the doubled "' + o.label + '" heading behind ' + prefixLabel
        + ' must come from the duplicate-section rule, not from a shape rule the prefix happens to break; observed:\n' + dump);
    }
  });
}

// ---------------------------------------------------------------------------
// U3 [MEDIUM] - an unmapped heading behind any of those prefixes is refused by
// name, never silently skipped. The contract makes an unmapped "## " heading a
// hard error; the reader that finds it asks trim(), so today it is invisible and
// reaches the reader as a paragraph.
// ---------------------------------------------------------------------------

const RU_UNMAPPED_HEADING = '## Appendices / 附录';

for (const [prefixLabel, prefix] of RU_WS_PREFIXES) {
  test('U3: an unmapped heading behind ' + prefixLabel + ' is refused, not silently skipped', (t) => {
    const md = fixtureMd({
      inject: (line) => (line === RC.watch ? prefix + RU_UNMAPPED_HEADING + '\n' + line : null),
    });
    assert.ok(md.includes(prefix + RU_UNMAPPED_HEADING),
      'the fixture must carry the prefixed unmapped heading');
    const expected = lastLineOf(md, RU_UNMAPPED_HEADING);
    const r = ruRun(t, md, 'ru3.md');
    const dump = 'the unmapped heading sits on line ' + expected + ' | ' + ruBoth(r.g);
    for (const [name, res] of [['check-provenance', r.g.provenance], ['check-diversity', r.g.diversity]]) {
      assert.notEqual(res.status, 0, name + ' must refuse an unmapped "## " heading behind '
        + prefixLabel + ' rather than skipping it; observed: ' + dump);
      assert.match(rcSaid(res), /unrecognis|unmapped/i,
        name + ' must name the unmapped heading as a structural refusal; observed: ' + dump);
      const named = /line\s+(\d+)/i.exec(rcSaid(res));
      assert.ok(named && Number(named[1]) === expected,
        name + ' must name line ' + expected + ', the unmapped heading; observed: ' + dump);
    }
  });
}

// ---------------------------------------------------------------------------
// U4 [MEDIUM] - the renderer and the gates agree about every one of those
// heading forms. If both gates accept the document, the delivered HTML must
// carry the section as a real heading; a document the gates call acceptable must
// never lose a mandatory section from its artifact. Where a gate refuses, the
// refusal is pinned and no artifact claim is made.
// ---------------------------------------------------------------------------

for (const [prefixLabel, prefix] of RU_WS_PREFIXES) {
  test('U4: the renderer and the gates agree on a Coverage-note heading behind ' + prefixLabel, (t) => {
    const r = rcRun(t, fixtureMd({ inject: rcHeadingUnder(prefix) }), 'ru4.md');
    const accepted = r.g.provenance.status === 0 && r.g.diversity.status === 0;
    const evidence = 'prov exit ' + r.g.provenance.status + ' | div exit ' + r.g.diversity.status
      + ' | render exit ' + r.g.render.status + ' | rendered <h2>: ' + JSON.stringify(r.h2)
      + ' | ' + rcSaid(r.g.provenance) + ' | ' + rcSaid(r.g.diversity);
    if (!accepted) {
      // Pinned refusal: one of the gates refused, and the artifact is not held to
      // the heading property while the document is not acceptable.
      assert.ok(r.g.provenance.status !== 0 || r.g.diversity.status !== 0,
        'a gate that refuses the document must say so: ' + evidence);
      return;
    }
    assert.equal(r.g.render.status, 0,
      'the renderer must accept a document both gates accept: ' + evidence);
    const noteH2 = (r.h2 ?? []).filter(rcIsNote).length;
    assert.equal(noteH2, 1, 'while both gates accepted the document, the renderer must publish the '
      + 'Coverage-note section as a real heading, not as a paragraph; it published ' + noteH2
      + '; observed: ' + evidence);
    const html = readText(join(r.dir, 'out.html'));
    assert.ok(!/##\s*Coverage note/.test(html),
      'the Coverage-note heading line must never be published as literal paragraph text: ' + evidence);
  });
}

// ---------------------------------------------------------------------------
// U5 [LOW] - the inertSubNote early return in coverageNoteProblems() sits BEFORE
// the marker rule, so an indented bold bullet whose payload is not a real
// [src:](url) reference never reaches it: a sub-note can quote the marker syntax
// a naive "[src:" grep reads - exactly the over-count the rule exists to
// prevent. Refuse the two quoting forms; the genuine no-marker sub-note stays
// accepted.
// ---------------------------------------------------------------------------

test('U5: an indented sub-note that quotes marker syntax is refused, not exempted as inert (LOW)', (t) => {
  const quoting = [
    '  - **Ref** - see [src: BBC 2026-09-29 12:10] above',
    '  - **Ref** - see [prov:full] above',
  ];
  const control = '  - Sub-note: the rule is explained above.';
  const observed = [];
  for (const line of [...quoting, control]) {
    const md = fixtureMd({ note: notePlus(line) });
    const expected = lastLineOf(md, line.trim());
    assert.ok(expected > 0, 'the fixture must place the sub-note line');
    const r = ruRun(t, md, 'ru5.md');
    observed.push({
      line, expected,
      prov: r.g.provenance.status, div: r.g.diversity.status, said: ruBoth(r.g),
    });
  }
  const dump = observed.map((o) => JSON.stringify(o.line) + ' -> prov ' + o.prov + ', div '
    + o.div + ' | ' + o.said).join('\n');
  for (const o of observed.slice(0, quoting.length)) {
    assert.notEqual(o.prov, 0, 'check-provenance must refuse the indented sub-note quoting marker syntax '
      + JSON.stringify(o.line) + ': the early inert-sub-note return exempts the sentence the marker rule exists'
      + ' to catch, and a naive "[src:" grep reads it; observed:\n' + dump);
    assert.notEqual(o.div, 0, 'check-diversity must refuse the indented sub-note quoting marker syntax '
      + JSON.stringify(o.line) + '; observed:\n' + dump);
    const named = /line\s+(\d+)/i.exec(o.said);
    assert.ok(named && Number(named[1]) === o.expected,
      'the refusal must name line ' + o.expected + ', the sub-note it refuses; observed:\n' + dump);
  }
  const c = observed[observed.length - 1];
  assert.equal(c.prov, 0, 'the genuine no-marker sub-note must stay accepted: ' + dump);
  assert.equal(c.div, 0, 'the genuine no-marker sub-note must stay accepted: ' + dump);
});

// ===========================================================================
// One-reader round 2 (NEW-4): the indexer is still a third reader.
//
// scripts/md-to-items.mjs computes its "indented" line by stripping only ' ' and
// '\t' and then asks isHeading()/headingText() on the raw line, while both gates
// and scripts/render-html.mjs ask readHeading(), which strips the whole
// ECMAScript WhiteSpace set. A story heading written behind any of those 20 code
// points is therefore a real heading to the gates and to the renderer - the
// document is accepted by both gates and the section is published - but not to
// the indexer: it drops every story under the heading, or files them under the
// previous section with the wrong aspect and without the watch flag. The index
// drives update-state's #new/#follow-up classification, so the stories leave
// run-to-run tracking with no error at all.
//
// Each test below FAILS at 5856a80 for the reason its name gives. The property
// is the one question every reader must ask: a heading behind any whitespace the
// ECMAScript trim() strips is the heading it was meant to be, so the index a
// document produces must not depend on that prefix.
// ===========================================================================

/** The 20 ECMAScript WhiteSpace code points other than space, tab, CR, LF and the BOM. */
const OR2_WS_PREFIXES = [
  ['U+000B LINE TABULATION', '\u000B'],
  ['U+000C FORM FEED', '\u000C'],
  ['U+00A0 NO-BREAK SPACE', '\u00A0'],
  ['U+1680 OGHAM SPACE MARK', '\u1680'],
  ['U+2000 EN QUAD', '\u2000'],
  ['U+2001 EM QUAD', '\u2001'],
  ['U+2002 EN SPACE', '\u2002'],
  ['U+2003 EM SPACE', '\u2003'],
  ['U+2004 THREE-PER-EM SPACE', '\u2004'],
  ['U+2005 FOUR-PER-EM SPACE', '\u2005'],
  ['U+2006 SIX-PER-EM SPACE', '\u2006'],
  ['U+2007 FIGURE SPACE', '\u2007'],
  ['U+2008 PUNCTUATION SPACE', '\u2008'],
  ['U+2009 THIN SPACE', '\u2009'],
  ['U+200A HAIR SPACE', '\u200A'],
  ['U+2028 LINE SEPARATOR', '\u2028'],
  ['U+2029 PARAGRAPH SEPARATOR', '\u2029'],
  ['U+202F NARROW NO-BREAK SPACE', '\u202F'],
  ['U+205F MEDIUM MATHEMATICAL SPACE', '\u205F'],
  ['U+3000 IDEOGRAPHIC SPACE', '\u3000'],
];

/** The four headings whose prefix changes what the index records. */
const OR2_STORY_HEADINGS = [
  ['Global', RC.global],
  ['Top stories', RC.top],
  ['China', RC.china],
  ['Watchlist', RC.watch],
];

/** The prefix family is what it claims to be, or every case below compares nothing. */
function or2PrefixGuard() {
  assert.equal(OR2_WS_PREFIXES.length, 20,
    'the family is the 20 ECMAScript WhiteSpace code points other than space, tab, CR, LF and the BOM');
  for (const [label, prefix] of OR2_WS_PREFIXES) {
    assert.ok(prefix !== ' ' && prefix !== '\t', label + ' must not be space or tab');
    assert.equal((prefix + 'x').trim(), 'x', label + ' must be stripped by String.prototype.trim()');
  }
}

/** Write a fixture, run both gates, the indexer and the renderer over it; never asserts. */
function or2Run(t, md, name) {
  const f = writeFixture(t, md, name);
  const g = runGates(f.path, f.dir);
  return {
    dir: f.dir,
    path: f.path,
    g,
    items: g.items.status === 0 ? JSON.parse(readText(join(f.dir, 'items.json'))) : null,
    storyLines: g.render.status === 0 ? jsonOf(g.render.stdout).storyLines : null,
  };
}

/** The index's own shape, one cell per item, for a failure message. */
const or2Shape = (items) => (items
  ? items.map((i) => i.section + '/' + (i.aspect || '-') + (i.watch ? ' watch' : '')).join(' ')
  : '(no index)');

for (const [headingLabel, heading] of OR2_STORY_HEADINGS) {
  test('NEW-4: a "' + headingLabel + '" heading behind any ECMAScript whitespace prefix reaches the index as it reaches the gates and the renderer', (t) => {
    or2PrefixGuard();

    const reference = or2Run(t, fixtureMd(), 'or2-ref.md');
    assert.equal(reference.g.provenance.status, 0,
      'the control fixture must pass check-provenance: ' + gateReason(reference.g.provenance));
    assert.equal(reference.g.diversity.status, 0,
      'the control fixture must pass check-diversity: ' + gateReason(reference.g.diversity));
    assert.equal(reference.g.items.status, 0,
      'the control fixture must be indexed: ' + gateReason(reference.g.items));
    assert.equal(reference.items.length, 12, 'the control fixture must index its twelve story lines');
    assert.equal(reference.items.length, reference.storyLines,
      'the control index must carry one item per rendered story line');
    const expected = JSON.stringify(reference.items);

    const observed = [];
    for (const [prefixLabel, prefix] of OR2_WS_PREFIXES) {
      const md = fixtureMd({ inject: (line) => (line === heading ? prefix + line : null) });
      assert.ok(md.includes(prefix + heading),
        'the fixture must carry the "' + headingLabel + '" heading behind ' + prefixLabel);
      const r = or2Run(t, md, 'or2.md');
      observed.push({
        prefixLabel,
        prov: r.g.provenance.status, div: r.g.diversity.status, render: r.g.render.status,
        items: r.items, storyLines: r.storyLines,
        same: r.items ? JSON.stringify(r.items) === expected : false,
      });
    }
    const dump = observed.map((o) => o.prefixLabel + ' -> prov ' + o.prov + ', div ' + o.div
      + ', render ' + o.render + ' | index ' + (o.items ? o.items.length : 'none') + ' items vs '
      + o.storyLines + ' rendered story lines | ' + or2Shape(o.items)).join('\n');

    for (const o of observed) {
      assert.equal(o.prov, 0, 'check-provenance must accept a "' + headingLabel
        + '" heading behind ' + o.prefixLabel + ': the one reader strips that prefix, so the document is '
        + 'the contract-shaped one and the gates must say so; observed:\n' + dump);
      assert.equal(o.div, 0, 'check-diversity must accept a "' + headingLabel
        + '" heading behind ' + o.prefixLabel + '; observed:\n' + dump);
    }
    for (const o of observed) {
      assert.equal(o.items ? o.items.length : null, o.storyLines,
        'the index must carry one item per story line the renderer publishes when the "' + headingLabel
        + '" heading sits behind ' + o.prefixLabel + ' - the indexer must not drop the section while the '
        + 'gates accept it; observed:\n' + dump);
    }
    for (const o of observed) {
      assert.ok(o.same, 'the index of the document whose "' + headingLabel + '" heading sits behind '
        + o.prefixLabel + ' must be identical to the unprefixed document index, section, aspect and '
        + 'watch flag included; observed:\n' + dump);
    }
  });
}

// ===========================================================================
// NEW-1 [MEDIUM]: four of the seven contract sections are required by nothing.
//
// Deleting the Top stories, Market snapshot, Watchlist or Sources section -
// either its heading line alone or the whole section - leaves a document both
// gates accept 0/0 and the renderer publishes without that section. Two shipped
// briefings (2026-10-04 and 2026-10-06) carry no "## Watchlist" heading and no
// rule said so.
//
// The contract calls all seven sections the briefing's structure; the property
// pinned here is that each one is required, so a briefing missing any one is
// refused by both gates, and the refusal names it. Control: the contract-shaped
// fixture carrying all seven passes.
//
// The tests for Top stories, Market snapshot, Watchlist and Sources FAIL at
// 5856a80; Global, China / 中国 and the Coverage note are already required (the
// last three tests are the regression pins for the rules that carry them).
// ===========================================================================

const OR2_SECTIONS = [
  ['Top stories', RC.top, /Top stories|今日要闻/],
  ['Market snapshot', RC.market, /Market snapshot|市场快照/],
  ['Global', RC.global, /Global/],
  ['China / 中国', RC.china, /China|中国/],
  ['Watchlist', RC.watch, /Watchlist|持续关注/],
  ['Coverage note', RC.note, /Coverage note|覆盖说明/],
  ['Sources', RC.sources, /Sources|来源/],
];

/** fixtureMd() with a whole section removed: its "## " heading line and every
 * line up to the next "## " heading. */
function or2DropWholeSection(md, heading) {
  const lines = md.split('\n');
  const start = lines.indexOf(heading);
  assert.notEqual(start, -1, 'the fixture must carry the section heading "' + heading + '" to drop it');
  let end = start + 1;
  while (end < lines.length && !/^## /.test(lines[end])) end++;
  return lines.slice(0, start).concat(lines.slice(end)).join('\n');
}

const OR2_MISSING_WORD = /missing|absent|never appears|appears nowhere|not present|not found|required/i;

for (const [label, heading, named] of OR2_SECTIONS) {
  test('NEW-1: a briefing missing its "' + label + '" section is refused by both gates, naming it', (t) => {
    const routes = [
      ['the heading line deleted, its content left unclaimed', (md) => dropSectionHeadings(md, [heading])],
      ['the heading and the whole section deleted', (md) => or2DropWholeSection(md, heading)],
    ];
    const observed = [];
    for (const [routeLabel, route] of routes) {
      const md = route(fixtureMd());
      const r = rcRun(t, md, 'or2-section.md');
      observed.push({
        routeLabel, prov: r.g.provenance.status, div: r.g.diversity.status, said: ruBoth(r.g),
        // Both gates' output in full: the section-naming problem can sit after
        // rcSaid()'s 400-character slice on a document carrying many other problems.
        full: (gateReason(r.g.provenance) + ' ' + gateReason(r.g.diversity)).replace(/\s+/g, ' ').trim(),
      });
    }
    const dump = observed.map((o) => o.routeLabel + ' -> prov ' + o.prov + ', div ' + o.div
      + ' | ' + o.said).join('\n');

    for (const o of observed) {
      assert.notEqual(o.prov, 0, 'check-provenance must refuse a briefing missing its "' + label
        + '" section (' + o.routeLabel + '); observed:\n' + dump);
      assert.notEqual(o.div, 0, 'check-diversity must refuse a briefing missing its "' + label
        + '" section (' + o.routeLabel + '); observed:\n' + dump);
      assert.match(o.full, named, 'a gate must name the "' + label
        + '" section it could not find (' + o.routeLabel + '); observed:\n' + dump);
    }
    const whole = observed[observed.length - 1];
    assert.match(whole.full, OR2_MISSING_WORD, 'a document whose whole "' + label
      + '" section is gone must be refused for that missing section, not merely mention the name; observed:\n'
      + dump);
  });
}

test('NEW-1 control: a contract-shaped briefing that carries all seven sections still passes both gates', (t) => {
  const r = rcRun(t, fixtureMd(), 'or2-control.md');
  assert.equal(r.g.provenance.status, 0, ruBoth(r.g));
  assert.equal(r.g.diversity.status, 0, ruBoth(r.g));
});

// ===========================================================================
// D1/D2 test batch (d12) - the two MEDIUMs the 5aef9d1 round left open.
//
// D1: missingSectionProblems() arms on own.some(...) - at least ONE of Top
// stories / Market snapshot / Watchlist / Sources must be NAMED before the rule
// looks for all four. Deleting those four heading LINES while keeping every byte
// of their content therefore disarms the rule: both gates exit 0/0,
// carriesUnclaimedContent() is true and is never consulted, the artifact ships
// with three "## " sections (the market table and the Sources list absorbed into
// the Coverage note, the Watchlist bullet into China) and md-to-items indexes 7
// of the document's 12 story-shaped bullets.
//
// D2: scripts/md-to-items.mjs rawLine = raw.replace(/\s+$/, '') (line 270) and
// scripts/render-html.mjs line = raw.replace(/\s+$/, '') (line 315) strip trailing
// whitespace (raw.replace(/\s+$/, '')) before calling readHeading(); the gates
// hand the RAW line to the same reader. A heading line whose last character is
// U+2028 or U+2029 is therefore a real heading to the indexer and the renderer
// and null to both gates: a doubled section passes 0/0 while the renderer
// publishes it twice, and a heading the other two consumers read is refused by
// the gates as a missing section. The two readings must be one reading.
//
// Every test below FAILS on the tree as it stands, for the reason its name
// gives. The tests named "control" are the pins that keep the fix from
// over-refusing; they pass on the tree as it stands.
// ===========================================================================

/** The line terminators the gates' raw-line reader is blind to. */
const D12_TERMINATORS = [
  ['U+2028 LINE SEPARATOR', '\u2028'],
  ['U+2029 PARAGRAPH SEPARATOR', '\u2029'],
];

/** The seven contract sections, their fixture heading and the name a refusal uses. */
const D12_SECTIONS = [
  ['Top stories', RC.top, /Top stories|今日要闻/],
  ['Market snapshot', RC.market, /Market snapshot|市场快照/],
  ['Global', RC.global, /Global/],
  ['China / 中国', RC.china, /China|中国/],
  ['Watchlist', RC.watch, /Watchlist|持续关注/],
  ['Coverage note', RC.note, /Coverage note|覆盖说明/],
  ['Sources', RC.sources, /Sources|来源/],
];

/** The four sections missingSectionProblems() requires together. */
const D12_OWN = [
  ['Top stories', /Top stories|今日要闻/],
  ['Market snapshot', /Market snapshot|市场快照/],
  ['Watchlist', /Watchlist|持续关注/],
  ['Sources', /Sources|来源/],
];

/**
 * The story-shaped bullets the document itself carries: an independent count,
 * read straight from the markdown, of what an index must not silently lose.
 */
function d12StoryBullets(md) {
  return md.split('\n').filter((l) => /^-\s+\*\*/.test(l) && l.includes('[src:')).length;
}

/** All four consumers over one document; never asserts. */
function d12Run(t, md, name) {
  const f = writeFixture(t, md, name);
  const g = runGates(f.path, f.dir);
  const html = g.render.status === 0 ? readText(join(f.dir, 'out.html')) : null;
  return {
    dir: f.dir, path: f.path, g,
    h2: html ? renderedH2(html) : null,
    items: g.items.status === 0 ? JSON.parse(readText(join(f.dir, 'items.json'))) : null,
    storyLines: g.render.status === 0 ? jsonOf(g.render.stdout).storyLines : null,
  };
}

/** Both gates' refusals in full, whitespace-normalised. */
const d12Both = (g) => (gateReason(g.provenance) + ' ' + gateReason(g.diversity))
  .replace(/\s+/g, ' ').trim();

/** fixtureMd() with the body of one section emptied and its heading kept. */
function d12EmptyBody(md, heading) {
  const lines = md.split('\n');
  const start = lines.indexOf(heading);
  assert.notEqual(start, -1, 'the fixture must carry the section heading "' + heading + '" to empty it');
  let end = start + 1;
  while (end < lines.length && !/^## /.test(lines[end])) end++;
  return lines.slice(0, start + 1).concat([''], lines.slice(end)).join('\n');
}

// ---------------------------------------------------------------------------
// D1 - the four-heading deletion.
// ---------------------------------------------------------------------------

test('D1: a briefing whose four "own" section headings are deleted while their content stays is refused, naming each one', (t) => {
  const headings = [RC.top, RC.market, RC.watch, RC.sources];
  const md = dropSectionHeadings(fixtureMd(), headings);
  for (const heading of headings) {
    assert.ok(!md.split('\n').includes(heading),
      'the fixture must delete the "' + heading + '" heading line');
  }
  const carried = d12StoryBullets(md);
  assert.equal(carried, d12StoryBullets(fixtureMd()),
    'the fixture must delete heading LINES only, leaving every story bullet in place');

  const r = d12Run(t, md, 'd12-d1.md');
  const full = d12Both(r.g);
  const dump = 'prov exit ' + r.g.provenance.status + ' | div exit ' + r.g.diversity.status
    + ' | index ' + (r.items ? r.items.length : 'none') + ' items for ' + carried
    + ' story-shaped bullets in the document'
    + ' | render exit ' + r.g.render.status + ' storyLines ' + r.storyLines
    + ' | rendered <h2>: ' + JSON.stringify(r.h2) + '\n  refusals: ' + full;

  for (const [name, res] of [['check-provenance', r.g.provenance], ['check-diversity', r.g.diversity]]) {
    assert.notEqual(res.status, 0, name + ' must refuse a briefing that deleted all four of its'
      + ' Top stories / Market snapshot / Watchlist / Sources heading LINES while keeping their content:'
      + ' the document still carries that content - carriesUnclaimedContent() is true - so it is a'
      + ' briefing missing four sections, not a shorter briefing; observed:\n' + dump);
  }
  for (const [label, named] of D12_OWN) {
    assert.match(full, named, 'the refusal must name the missing "' + label + '" section, so a reader'
      + ' can see which of the four is gone; observed:\n' + dump);
  }
  const accepted = r.g.provenance.status === 0 && r.g.diversity.status === 0;
  assert.ok(!accepted || (r.items !== null && r.items.length === carried),
    'while both gates call the document acceptable, the index must not silently lose stories:'
    + ' it indexed ' + (r.items ? r.items.length : 'none') + ' of the ' + carried
    + ' story-shaped bullets the document carries; observed:\n' + dump);
});

test('D1 control: deleting three of the four "own" sections keeps the rule armed and names the missing three', (t) => {
  const all = [RC.top, RC.market, RC.watch, RC.sources];
  const observed = [];
  for (const kept of all) {
    const dropped = all.filter((heading) => heading !== kept);
    const md = dropSectionHeadings(fixtureMd(), dropped);
    const f = writeFixture(t, md, 'd12-d1-control.md');
    const g = ruGates(f.path, f.dir);
    observed.push({
      kept, prov: g.provenance.status, div: g.diversity.status,
      full: (gateReason(g.provenance) + ' ' + gateReason(g.diversity)).replace(/\s+/g, ' ').trim(),
    });
  }
  const dump = observed.map((o) => 'kept ' + o.kept + ' -> prov ' + o.prov + ', div ' + o.div
    + ' | refusals: ' + o.full).join('\n');
  for (const o of observed) {
    assert.notEqual(o.prov, 0, 'check-provenance must refuse a document that names only one of the'
      + ' four "own" sections; observed:\n' + dump);
    assert.notEqual(o.div, 0, 'check-diversity must refuse it too; observed:\n' + dump);
  }
});

// ---------------------------------------------------------------------------
// D2 case (a) - a doubled heading whose second copy ends in a line terminator.
// The duplicate is invisible to both gates, so the duplicate-section rule never
// fires and the renderer publishes the section a second time.
// ---------------------------------------------------------------------------

for (const [label, heading, named] of D12_SECTIONS) {
  test('D2: a second "' + label + '" heading ending in a line terminator is refused as a duplicate, and the section is not published twice', (t) => {
    const bare = heading.replace(/^##\s+/, '');
    const observed = [];
    for (const [termLabel, term] of D12_TERMINATORS) {
      const md = fixtureMd().replace(heading, heading + '\n' + heading + term);
      assert.equal(md.split('\n').filter((l) => l === heading).length, 1,
        'the fixture must keep one unmarked "' + label + '" heading');
      assert.equal(md.split('\n').filter((l) => l === heading + term).length, 1,
        'the fixture must carry the second "' + label + '" heading ending in ' + termLabel);
      const r = d12Run(t, md, 'd12-dup.md');
      observed.push({
        termLabel,
        prov: r.g.provenance.status, div: r.g.diversity.status,
        published: r.h2 ? r.h2.filter((n) => n.trim() === bare).length : 0,
        h2: r.h2, full: d12Both(r.g),
      });
    }
    const dump = observed.map((o) => o.termLabel + ' -> prov ' + o.prov + ', div ' + o.div
      + ', rendered "' + bare + '" <h2> x' + o.published + ' | <h2>: ' + JSON.stringify(o.h2)
      + '\n  refusals: ' + o.full).join('\n');

    for (const o of observed) {
      assert.notEqual(o.prov, 0, 'check-provenance must refuse a doubled "' + label + '" heading whose'
        + ' second copy ends in ' + o.termLabel + ': that line is the heading it names to the indexer and'
        + ' the renderer, so it is a second occurrence of a mapped section and the duplicate rule must'
        + ' see it; observed:\n' + dump);
      assert.notEqual(o.div, 0, 'check-diversity must refuse the same doubled "' + label + '" heading'
        + ' ending in ' + o.termLabel + '; observed:\n' + dump);
      assert.match(o.full, /appears\s+2\s+times|duplicat/i, 'the refusal for the doubled "' + label
        + '" heading ending in ' + o.termLabel + ' must come from the duplicate-section rule (the same'
        + ' line without the terminator is refused by it), not from a shape rule the invisible heading'
        + ' happens to trip; observed:\n' + dump);
    }
    for (const o of observed) {
      const accepted = o.prov === 0 && o.div === 0;
      assert.ok(!accepted || o.published <= 1, 'while both gates accepted the doubled "' + label
        + '" heading ending in ' + o.termLabel + ', the renderer published the section ' + o.published
        + ' times instead of once: ' + JSON.stringify(o.h2) + '; observed:\n' + dump);
    }
  });
}

// ---------------------------------------------------------------------------
// D2 case (b) - the mirror: the heading the gates call absent is the section
// the indexer and the renderer read. All three consumers must read the line as
// the section it names.
// ---------------------------------------------------------------------------

for (const [label, heading, named] of D12_SECTIONS) {
  test('D2 mirror: a "' + label + '" heading ending in a line terminator is the section it names to every consumer', (t) => {
    const reference = d12Run(t, fixtureMd(), 'd12-mirror-ref.md');
    assert.equal(reference.g.provenance.status, 0, 'the control fixture must pass check-provenance: '
      + gateReason(reference.g.provenance));
    assert.equal(reference.g.diversity.status, 0, 'the control fixture must pass check-diversity: '
      + gateReason(reference.g.diversity));
    assert.equal(reference.g.items.status, 0, 'the control fixture must be indexed: '
      + gateReason(reference.g.items));
    assert.equal(reference.g.render.status, 0, 'the control fixture must render: '
      + gateReason(reference.g.render));
    const refIndex = JSON.stringify(reference.items);

    const observed = [];
    for (const [termLabel, term] of D12_TERMINATORS) {
      const md = fixtureMd().replace(heading, heading + term);
      assert.equal(md.split('\n').filter((l) => l === heading).length, 0,
        'the fixture must move the "' + label + '" heading, not copy it');
      assert.equal(md.split('\n').filter((l) => l === heading + term).length, 1,
        'the fixture must carry the "' + label + '" heading ending in ' + termLabel);
      const r = d12Run(t, md, 'd12-mirror.md');
      observed.push({
        termLabel,
        prov: r.g.provenance.status, div: r.g.diversity.status,
        itemStatus: r.g.items.status, items: r.items,
        sameIndex: r.items ? JSON.stringify(r.items) === refIndex : false,
        render: r.g.render.status, h2: r.h2, storyLines: r.storyLines, full: d12Both(r.g),
      });
    }
    const dump = observed.map((o) => o.termLabel + ' -> prov ' + o.prov + ', div ' + o.div
      + ', index exit ' + o.itemStatus + ' (' + (o.items ? o.items.length : 'none') + ' items, same as'
      + ' the untagged document: ' + o.sameIndex + '), render exit ' + o.render + ' storyLines '
      + o.storyLines + ' | <h2>: ' + JSON.stringify(o.h2) + '\n  refusals: ' + o.full).join('\n');

    for (const o of observed) {
      assert.equal(o.itemStatus, 0, 'md-to-items must read a "' + label + '" heading ending in '
        + o.termLabel + ' as the contract section it names, not as a paragraph that leaves the section'
        + ' content unclaimed; observed:\n' + dump);
      assert.equal(o.render, 0, 'the renderer must read it as the section it names; observed:\n' + dump);
      assert.ok(o.sameIndex, 'the index of the document whose "' + label + '" heading ends in '
        + o.termLabel + ' must be identical to the index of the same document without the terminator:'
        + ' the terminator is not content; observed:\n' + dump);
      assert.deepEqual(o.h2, reference.h2, 'the renderer must publish the same seven sections whether'
        + ' or not the "' + label + '" heading ends in ' + o.termLabel + '; observed:\n' + dump);
    }
    for (const o of observed) {
      assert.equal(o.prov, 0, 'check-provenance must not refuse a document whose "' + label
        + '" heading ends in ' + o.termLabel + ' while the indexer and the renderer read that line as the'
        + ' section it names: the gates must read the same document as the other two consumers;'
        + ' observed:\n' + dump);
      assert.equal(o.div, 0, 'check-diversity must not refuse it either; observed:\n' + dump);
    }
  });
}

// ---------------------------------------------------------------------------
// D2 case (c) - the plain case: no heading carries a trailing line terminator,
// and all three consumers still agree.
// ---------------------------------------------------------------------------

test('D2 control: a heading with no trailing line terminator is read the same way by all three consumers', (t) => {
  const base = fixtureMd();
  for (const [, heading] of D12_SECTIONS) {
    assert.ok(!D12_TERMINATORS.some(([, term]) => base.split('\n').includes(heading + term)),
      'the control fixture must carry the plain "' + heading + '" heading with no trailing terminator');
  }
  const r = d12Run(t, base, 'd12-plain.md');
  const dump = 'prov exit ' + r.g.provenance.status + ' | div exit ' + r.g.diversity.status
    + ' | index exit ' + r.g.items.status + ' (' + (r.items ? r.items.length : 'none') + ' items)'
    + ' | render exit ' + r.g.render.status + ' storyLines ' + r.storyLines
    + ' | <h2>: ' + JSON.stringify(r.h2);
  assert.equal(r.g.provenance.status, 0, 'the plain document must pass check-provenance; ' + dump);
  assert.equal(r.g.diversity.status, 0, 'the plain document must pass check-diversity; ' + dump);
  assert.equal(r.g.items.status, 0, 'the plain document must be indexed; ' + dump);
  assert.equal(r.g.render.status, 0, 'the plain document must render; ' + dump);
  assert.equal(r.items && r.items.length, 12, 'the plain document indexes its twelve story lines; ' + dump);
  assert.equal(r.storyLines, 12, 'the plain document renders its twelve story lines; ' + dump);
  assert.equal(r.h2 && r.h2.length, 7, 'the plain document publishes all seven sections; ' + dump);
});

// ---------------------------------------------------------------------------
// D3 [LOW] - a section body may be emptied while its heading is kept, and the
// document passes. The finding's own analysis supports no refusal here: a quiet
// day legitimately carries an empty Watchlist and an empty Market snapshot, so
// "the heading is the declaration" is the documented boundary, not a defect to
// close. What IS worth pinning is the boundary itself, so that the D1 arming fix
// does not start refusing an empty-bodied section.
//
// F9-1 NARROWED THIS PIN, deliberately: a document that cites outlets and leaves
// its "## Sources" body empty is now refused by both gates, naming the section
// and the outlets it cannot account for (reference/output-contract.md: the list
// carries one line per distinct outlet label cited as a [src:] or an [alt:]).
// The empty-Sources shape was the F9-1 defect, so it can no longer be pinned as
// accepted; the emptied Market snapshot and Watchlist bodies still are.
// ---------------------------------------------------------------------------

test('D3 control: a section whose body is emptied but whose heading is kept is still accepted (no over-refusal)', (t) => {
  const headings = [RC.market, RC.watch];
  const observed = [];
  for (const heading of headings) {
    const md = d12EmptyBody(fixtureMd(), heading);
    assert.ok(md.split('\n').includes(heading), 'the fixture must keep the "' + heading + '" heading');
    const r = d12Run(t, md, 'd12-d3.md');
    observed.push({
      heading, prov: r.g.provenance.status, div: r.g.diversity.status,
      render: r.g.render.status,
      published: r.h2 ? r.h2.filter((n) => n.trim() === heading.replace(/^##\s+/, '')).length : 0,
      full: d12Both(r.g),
    });
  }
  const dump = observed.map((o) => 'empty ' + o.heading + ' -> prov ' + o.prov + ', div ' + o.div
    + ', render ' + o.render + ' (' + o.published + ' <h2>) | refusals: ' + o.full).join('\n');
  for (const o of observed) {
    assert.equal(o.prov, 0, 'check-provenance must keep accepting an emptied "' + o.heading
      + '" body: a quiet day is not a contract violation; observed:\n' + dump);
    assert.equal(o.div, 0, 'check-diversity must keep accepting it; observed:\n' + dump);
  }
});





// ===========================================================================
// F12 batch - adversarial-sweep-7 F1 (section order, positional arming) and F2
// (the second heading reader), plus verify-d12 D12-V-1 (a whitespace-only
// heading line lost its refusal) and D12-V-2 (the fragment-with-unclaimed-line
// refusal, pinned deliberately).
//
// F1 [MED]. missingSectionProblems() decides whether a document carries a
// briefing's content by POSITION: carriesUnclaimedContent() calls every line
// under the most recent mapped '## ' heading "claimed". Nothing enforces the
// order of the seven contract sections, so a complete briefing reordered is
// accepted 0/0, and the four "own" heading LINES can then be deleted with every
// byte of their content kept, as long as the kept content is relocated under a
// mapped heading - the document passes 0/0 with three '## ' headings while the
// delivered artifact loses Top stories, the market table, the Watchlist and the
// Sources list. Two properties are pinned here and nowhere else:
//   (a) the seven mapped section headings appear in the contract order, and a
//       briefing with them reordered is refused naming the out-of-order section
//       (the D6 test "a section whose aspect headings are out of the contract
//       order is refused" covers ASPECT order only, inside one section);
//   (b) the four non-story sections are required in a way that does not depend
//       on where their content sits: a document whose four headings are deleted
//       and whose content has been moved under a mapped section is refused.
//   Control: a contract-shaped briefing passes.
//
// F2 [LOW]. headingText() (scripts/lib/sections.mjs, line 247) is a second heading
// reader with eight divergences from readHeading(): a 4-column-indented section
// heading is refused 2/2 while the same line plus U+2028 is accepted 0/0. The
// matrix below pins the readers' agreement observably: for each of the seven
// mapped section headings the gates' verdict (both exit codes and the refusal
// causes) must be identical with and without a trailing space, tab, U+2028 or
// U+2029, at every indent from 0 to 4 and behind a tab or a BOM, and the two
// gates must agree on every cell. A trailing terminator is not content, so it
// cannot be the difference between a refusal and an acceptance - whichever
// reader reads the line.
//
// D12-V-1 [LOW]. readHeading() strips trailing whitespace before matching, so a
// heading line whose text is ONLY whitespace ('## ' + W) no longer matches at
// all: 23 ECMAScript-whitespace code points lost the unmapped-section refusal
// the parent revision gave them, and the stray line is silently absorbed into
// the previous section. Fail closed again.
//
// D12-V-2 [LOW] pin, reshaped for Option A. The pin used to be that a clean
// Global+China+Coverage-note "fragment" stayed accepted 0/0 while the same
// document plus one unclaimed line was refused 2/2. Option A removes the
// fragment carve-out - a document that declares only part of the contract is
// INVALID - so the clean shape is now refused too, for the four missing
// sections, and the pin records that instead. The Option A acceptance tests at
// the end of this file carry the same property with the note present and
// absent and for the whole-document routes.
//
// Every test below FAILS at 7663710 for the reason its name gives, except the
// tests named "control" or "pin", which pass at 7663710 and exist so the fix
// cannot buy the failing properties by over-refusing. The durable fixture
// generator and the probe log of the recorded verdicts are in
// .hardening/batches/fixtures-f12/.
// ===========================================================================

/** The seven contract sections in the order the contract's structure block fixes. */
const F12_SECTION_ORDER = [RC.top, RC.market, RC.global, RC.china, RC.watch, RC.note, RC.sources];

/** The four sections missingSectionProblems() requires together, with the name a refusal uses. */
const F12_OWN = [
  ['Top stories', RC.top, /Top stories|今日要闻/],
  ['Market snapshot', RC.market, /Market snapshot|市场快照/],
  ['Watchlist', RC.watch, /Watchlist|持续关注/],
  ['Sources', RC.sources, /Sources|来源/],
];

/** Every byte of the four "own" sections' content, for the relocation fixtures. */
const F12_OWN_CONTENT = [
  TOP_A,
  '| S&P 500 | 7670.84 | -0.167% | 2026-10-11 04:38 |',
  '- **Top story alpha** - whether the synthetic fixture stays in one piece. [src:BBC 2026-10-10 09:00](https://www.bbc.co.uk/news/alpha) #new [prov:full]',
  '- BBC - https://www.bbc.co.uk/news/alpha',
];

const f12Bare = (heading) => heading.replace(/^## /, '');

/** Split a document into its preamble and one block per '## ' section heading. */
function f12Split(md) {
  const pre = [];
  const blocks = [];
  let cur = null;
  for (const line of md.split('\n')) {
    if (/^## /.test(line)) { cur = { heading: line, lines: [line] }; blocks.push(cur); continue; }
    if (cur) cur.lines.push(line); else pre.push(line);
  }
  return { pre, blocks };
}

const f12Join = (split) => split.pre.concat(split.blocks.flatMap((b) => b.lines)).join('\n');

function f12BlockAt(split, heading) {
  const i = split.blocks.findIndex((b) => b.heading === heading);
  assert.notEqual(i, -1, 'the fixture must carry the "' + heading + '" section block');
  return i;
}

/** Swap two whole '## ' section blocks. */
function f12SwapSections(md, a, b) {
  const split = f12Split(md);
  const ia = f12BlockAt(split, a);
  const ib = f12BlockAt(split, b);
  const held = split.blocks[ia];
  split.blocks[ia] = split.blocks[ib];
  split.blocks[ib] = held;
  return f12Join(split);
}

/**
 * Delete the four "own" heading LINES and move every byte of their content under
 * a mapped section. routes is an array of [ownHeading, targetHeading]: the body
 * of ownHeading is inserted directly under targetHeading.
 */
function f12RelocateOwn(md, routes) {
  const split = f12Split(md);
  const bodies = {};
  for (const [, heading] of F12_OWN) {
    const i = f12BlockAt(split, heading);
    bodies[heading] = split.blocks[i].lines.slice(1).filter((line) => line !== '');
    split.blocks.splice(i, 1);
  }
  for (const [ownHeading, targetHeading] of routes) {
    const at = f12BlockAt(split, targetHeading);
    split.blocks[at].lines.splice(1, 0, ...bodies[ownHeading]);
  }
  return f12Join(split);
}

/** Write a fixture and run both gates; never asserts. */
function f12Gates(t, md, name) {
  const f = writeFixture(t, md, name);
  const g = ruGates(f.path, f.dir);
  return { g, both: d12Both(g) };
}

const f12Exits = (g) => 'prov exit ' + g.provenance.status + ' | div exit ' + g.diversity.status;

/** A document with "only whitespace after the marks" inserted after a heading; returns the line number. */
function f12InsertAfter(md, heading, inserted) {
  const lines = md.split('\n');
  const at = lines.indexOf(heading);
  assert.notEqual(at, -1, 'the fixture must carry "' + heading + '" to insert after it');
  return { md: lines.slice(0, at + 1).concat([inserted], lines.slice(at + 1)).join('\n'), line: at + 2 };
}

// ---------------------------------------------------------------------------
// F12 premises: the order these tests use is the contract's own order, and the
// contract-shaped fixture in that order still passes (the F1 control).
// ---------------------------------------------------------------------------

test('F12 control: reference/output-contract.md fixes the seven sections in the order these tests use', (t) => {
  const contract = readFileSync(join(SKILL_ROOT, 'reference', 'output-contract.md'), 'utf8');
  const block = contract.split(/\r?\n/).filter((line) => /^ {4}## /.test(line)).map((line) => line.trim());
  assert.deepEqual(block, F12_SECTION_ORDER,
    'the Markdown-structure block of reference/output-contract.md must fix the seven sections in this order,'
    + ' so the section-order tests below pin the contract and not the test author\'s preference');
});

test('F12 control: the contract-shaped fixture in contract section order passes both gates', (t) => {
  const md = fixtureMd();
  assert.deepEqual(f12Split(md).blocks.map((b) => b.heading), F12_SECTION_ORDER,
    'the fixture must be written in the contract order');
  const r = d12Run(t, md, 'f12-control.md');
  const dump = f12Exits(r.g) + ' | <h2>: ' + JSON.stringify(r.h2);
  assert.equal(r.g.provenance.status, 0, 'check-provenance must accept the control; observed: ' + dump);
  assert.equal(r.g.diversity.status, 0, 'check-diversity must accept the control; observed: ' + dump);
  assert.equal(r.h2 && r.h2.length, 7, 'the control must publish all seven sections; observed: ' + dump);
});

// ---------------------------------------------------------------------------
// F1 (a) [MED] - the seven section headings appear in the contract order. A
// section moved out of order is a structural refusal that names it. SECTION
// order is a property no test asserted: the D6 test refuses out-of-order
// ASPECTS inside one section, and every one of these swaps passes 0/0 today.
// ---------------------------------------------------------------------------

for (let i = 0; i < F12_SECTION_ORDER.length - 1; i++) {
  const first = F12_SECTION_ORDER[i];
  const second = F12_SECTION_ORDER[i + 1];
  test('F12 F1a: "' + f12Bare(first) + '" after "' + f12Bare(second) + '" breaks the contract section order and is refused', (t) => {
    const md = f12SwapSections(fixtureMd(), first, second);
    const swapped = F12_SECTION_ORDER.map((h) => (h === first ? second : (h === second ? first : h)));
    assert.deepEqual(f12Split(md).blocks.map((b) => b.heading), swapped,
      'the fixture must swap exactly these two adjacent sections and keep every other heading in place');
    const r = f12Gates(t, md, 'f12-f1a-swap.md');
    const dump = f12Exits(r.g) + ' | section order now ' + JSON.stringify(swapped.map(f12Bare))
      + '\n  refusals: ' + r.both;
    for (const [name, res] of [['check-provenance', r.g.provenance], ['check-diversity', r.g.diversity]]) {
      assert.notEqual(res.status, 0, name + ' must refuse a briefing whose section headings are not in the'
        + ' contract order: "' + f12Bare(first) + '" and "' + f12Bare(second) + '" are swapped, so every'
        + ' other contract rule is satisfied and only the order is wrong; observed:\n' + dump);
    }
    assert.match(r.both, /order/i, 'the refusal must say the section order is wrong; observed:\n' + dump);
    assert.match(r.both, new RegExp(f12Bare(first) + '|' + f12Bare(second)),
      'the refusal must name the out-of-order section; observed:\n' + dump);
  });
}

test('F12 F1a: a fully reversed section order is refused, naming the out-of-order section', (t) => {
  const split = f12Split(fixtureMd());
  split.blocks.reverse();
  const md = f12Join(split);
  assert.deepEqual(split.blocks.map((b) => b.heading), F12_SECTION_ORDER.slice().reverse(),
    'the fixture must carry the seven sections in reverse contract order');
  const r = f12Gates(t, md, 'f12-f1a-reverse.md');
  const dump = f12Exits(r.g) + ' | section order now ' + JSON.stringify(split.blocks.map((b) => f12Bare(b.heading)))
    + '\n  refusals: ' + r.both;
  for (const [name, res] of [['check-provenance', r.g.provenance], ['check-diversity', r.g.diversity]]) {
    assert.notEqual(res.status, 0, name + ' must refuse the reversed section order; observed:\n' + dump);
  }
  assert.match(r.both, /order/i, 'the refusal must say the section order is wrong; observed:\n' + dump);
  assert.match(r.both, /Top stories|今日要闻|Market snapshot|市场快照|Global|China|中国|Watchlist|持续关注|Coverage note|覆盖说明|Sources|来源/,
    'the refusal must name the out-of-order section; observed:\n' + dump);
});

// ---------------------------------------------------------------------------
// F1 (b) [MED] - the four non-story sections are required in a way that does
// not depend on where their content sits. The canonical deletion (content in
// place) is already refused; the same deletion with the content relocated under
// a mapped heading passes 0/0 today, because "claimed" is positional.
// ---------------------------------------------------------------------------

test('F12 F1b control: deleting the four "own" heading LINES with their content in place is refused, naming each one', (t) => {
  const md = dropSectionHeadings(fixtureMd(), [RC.top, RC.market, RC.watch, RC.sources]);
  for (const [name, heading] of F12_OWN) {
    assert.ok(!md.split('\n').includes(heading), 'the fixture must delete the "' + name + '" heading line');
  }
  for (const content of F12_OWN_CONTENT) {
    assert.ok(md.includes(content), 'the fixture must keep every byte of the four sections\' content');
  }
  const r = f12Gates(t, md, 'f12-f1b-control.md');
  const dump = f12Exits(r.g) + '\n  refusals: ' + r.both;
  for (const [name, res] of [['check-provenance', r.g.provenance], ['check-diversity', r.g.diversity]]) {
    assert.notEqual(res.status, 0, name + ' must refuse the four-heading deletion whose content stays in'
      + ' place; observed:\n' + dump);
  }
  for (const [name, , named] of F12_OWN) {
    assert.match(r.both, named, 'the refusal must name the missing "' + name + '" section; observed:\n' + dump);
  }
});

const F12_RELOCATIONS = [
  {
    label: 'every byte relocated under "## Global"',
    routes: [[RC.top, RC.global], [RC.market, RC.global], [RC.watch, RC.global], [RC.sources, RC.global]],
  },
  {
    label: 'content relocated across Global, China and the Coverage note',
    routes: [[RC.top, RC.global], [RC.market, RC.china], [RC.watch, RC.china], [RC.sources, RC.note]],
  },
];

for (const c of F12_RELOCATIONS) {
  test('F12 F1b: the four "own" headings deleted with their content relocated (' + c.label + ') is refused, naming each one', (t) => {
    const md = f12RelocateOwn(fixtureMd(), c.routes);
    for (const [name, heading] of F12_OWN) {
      assert.ok(!md.split('\n').includes(heading), 'the fixture must delete the "' + name + '" heading line');
    }
    for (const content of F12_OWN_CONTENT) {
      assert.ok(md.includes(content), 'the fixture must keep every byte of the four sections\' content');
    }
    assert.equal(f12Split(md).blocks.length, 3,
      'the relocated document declares only Global, China and the Coverage note');
    const r = f12Gates(t, md, 'f12-f1b-reloc.md');
    const dump = f12Exits(r.g) + ' | headings ' + JSON.stringify(f12Split(md).blocks.map((b) => f12Bare(b.heading)))
      + '\n  refusals: ' + r.both;
    for (const [name, res] of [['check-provenance', r.g.provenance], ['check-diversity', r.g.diversity]]) {
      assert.notEqual(res.status, 0, name + ' must refuse a document that keeps every byte of a briefing\'s'
        + ' content (' + c.label + ') after deleting the four "own" heading lines: requiring the four'
        + ' sections must not depend on where their content sits; observed:\n' + dump);
    }
    for (const [name, , named] of F12_OWN) {
      assert.match(r.both, named, 'the refusal must name the missing "' + name + '" section; observed:\n' + dump);
    }
  });
}

test('F12 F1b: a minimally reordered briefing with the four headings deleted and the content relocated is refused', (t) => {
  const split = f12Split(fixtureMd());
  const at = f12BlockAt(split, RC.global);
  split.blocks.unshift(split.blocks.splice(at, 1)[0]);
  const reordered = f12Join(split);
  assert.equal(f12Split(reordered).blocks[0].heading, RC.global,
    'the fixture must move "## Global" to the top: the minimal reorder that makes the kept content claimed');
  const md = f12RelocateOwn(reordered,
    [[RC.top, RC.global], [RC.market, RC.global], [RC.watch, RC.global], [RC.sources, RC.global]]);
  for (const [name, heading] of F12_OWN) {
    assert.ok(!md.split('\n').includes(heading), 'the fixture must delete the "' + name + '" heading line');
  }
  for (const content of F12_OWN_CONTENT) {
    assert.ok(md.includes(content), 'the fixture must keep every byte of the four sections\' content');
  }
  const r = f12Gates(t, md, 'f12-f1b-minimal.md');
  const dump = f12Exits(r.g) + ' | headings ' + JSON.stringify(f12Split(md).blocks.map((b) => f12Bare(b.heading)))
    + '\n  refusals: ' + r.both;
  for (const [name, res] of [['check-provenance', r.g.provenance], ['check-diversity', r.g.diversity]]) {
    assert.notEqual(res.status, 0, name + ' must refuse the minimal-reorder escape: moving one mapped'
      + ' heading above the kept content must not turn a briefing missing four sections into a shorter'
      + ' one; observed:\n' + dump);
  }
  for (const [name, , named] of F12_OWN) {
    assert.match(r.both, named, 'the refusal must name the missing "' + name + '" section; observed:\n' + dump);
  }
});

// ---------------------------------------------------------------------------
// F2 [LOW] - the heading readers agree. For each mapped section heading, one
// stray line of that heading is appended to a valid briefing; the form of the
// line varies over the indent (0-4), a leading tab and a leading BOM, crossed
// with a trailing space, tab, U+2028 and U+2029. Every cell must be refused by
// both gates, the two gates must agree, and the trailer must change neither the
// verdict nor the refusal cause. Today the four-column-indent cells with a
// trailing U+2028/U+2029 are ACCEPTED 0/0 while the same line without the
// terminator is refused - headingText() reads the stripped line and readHeading()
// cannot see a four-column code block, so the gates' verdict depends on which
// reader answered.
// ---------------------------------------------------------------------------

const F12_PREFIXES = [
  ['no indent', ''],
  ['one space', ' '],
  ['two spaces', '  '],
  ['three spaces', '   '],
  ['four spaces (a CommonMark code block)', '    '],
  ['a leading tab', '\t'],
  ['a leading BOM', '\uFEFF'],
];

const F12_TRAILERS = [
  ['no terminator', ''],
  ['a trailing space', ' '],
  ['a trailing tab', '\t'],
  ['U+2028 LINE SEPARATOR', '\u2028'],
  ['U+2029 PARAGRAPH SEPARATOR', '\u2029'],
];

/** The refusal causes this batch knows how to name: a signature of the verdict. */
const F12_CAUSES = [
  [/appears \d+ times/, 'duplicate-section'],
  [/indented heading or story line/, 'indented-heading'],
  [/four spaces is a code block/, 'indented-structure'],
  [/unrecognised "## " section heading/, 'unmapped-section'],
  [/section is missing from this briefing/, 'missing-section'],
  [/not in the contract order/, 'out-of-order'],
  [/aspect heading .* is missing/, 'missing-aspect'],
];

function f12Causes(res) {
  const text = gateReason(res).replace(/\s+/g, ' ');
  return F12_CAUSES.filter(([re]) => re.test(text)).map(([, name]) => name);
}

for (const [label, heading] of D12_SECTIONS) {
  test('F12 F2: the "' + label + '" heading reads the same with and without a trailing terminator, at every indent', (t) => {
    const cells = [];
    for (const [prefixLabel, prefix] of F12_PREFIXES) {
      const baseLine = prefix + heading;
      const baseRun = ruRun(t, fixtureMd() + baseLine + '\n', 'f12-f2-base.md');
      const base = {
        prefixLabel, trailerLabel: 'no terminator', line: baseLine,
        prov: baseRun.g.provenance.status, div: baseRun.g.diversity.status,
        provCauses: f12Causes(baseRun.g.provenance), divCauses: f12Causes(baseRun.g.diversity),
      };
      cells.push(base);
      for (const [trailerLabel, trailer] of F12_TRAILERS) {
        if (trailer === '') continue;
        const line = baseLine + trailer;
        const run = ruRun(t, fixtureMd() + line + '\n', 'f12-f2.md');
        cells.push({
          prefixLabel, trailerLabel, line, base,
          prov: run.g.provenance.status, div: run.g.diversity.status,
          provCauses: f12Causes(run.g.provenance), divCauses: f12Causes(run.g.diversity),
        });
      }
    }
    const cellLine = (c) => '  ' + c.prefixLabel + ' + ' + c.trailerLabel + ': prov ' + c.prov
      + ' [' + c.provCauses.join('+') + '], div ' + c.div + ' [' + c.divCauses.join('+') + '] -> '
      + JSON.stringify(c.line);
    const dump = cells.map(cellLine).join('\n');

    for (const c of cells) {
      assert.notEqual(c.prov, 0, 'check-provenance must refuse a stray "' + label + '" heading line ('
        + c.prefixLabel + ', ' + c.trailerLabel + '): the line is a second occurrence of a mapped section'
        + ' heading (or a four-column code block), and a trailing terminator is not content, so it cannot'
        + ' make the line disappear; observed cells:\n' + dump);
      assert.notEqual(c.div, 0, 'check-diversity must refuse the same line (' + c.prefixLabel + ', '
        + c.trailerLabel + '); observed cells:\n' + dump);
    }
    for (const c of cells) {
      assert.equal(c.prov, c.div, 'the two gates must give the same verdict on the "' + label + '" heading'
        + ' line (' + c.prefixLabel + ', ' + c.trailerLabel + '); observed cells:\n' + dump);
    }
    for (const c of cells) {
      if (!c.base) continue;
      assert.equal(c.prov, c.base.prov, 'the "' + label + '" heading line must read the same with and'
        + ' without ' + c.trailerLabel + ' (' + c.prefixLabel + '): the plain line is prov '
        + c.base.prov + ', the terminated line is prov ' + c.prov + ' - one reader sees a heading and the'
        + ' other does not; observed cells:\n' + dump);
      assert.equal(c.div, c.base.div, 'the "' + label + '" heading line must read the same with and'
        + ' without ' + c.trailerLabel + ' to check-diversity too (' + c.prefixLabel + ');'
        + ' observed cells:\n' + dump);
      assert.deepEqual(c.provCauses, c.base.provCauses, 'the "' + label + '" heading line must be refused'
        + ' for the same cause with and without ' + c.trailerLabel + ' (' + c.prefixLabel + ');'
        + ' observed cells:\n' + dump);
      assert.deepEqual(c.divCauses, c.base.divCauses, 'the "' + label + '" heading line must be refused'
        + ' for the same cause by check-diversity with and without ' + c.trailerLabel + ' ('
        + c.prefixLabel + '); observed cells:\n' + dump);
    }
  });
}

// ---------------------------------------------------------------------------
// D12-V-1 [LOW] - a heading line whose text is only whitespace is refused
// again. readHeading() strips trailing whitespace before matching, so
// '## ' + W became '##' and matched nothing: the empty-text heading the parent
// read (and refused as an unmapped section) is now absorbed into the previous
// section in silence. Fail closed.
// ---------------------------------------------------------------------------

const F12_WS_TEXTS = [
  ['U+0020 SPACE', ' '],
  ['U+0009 TAB', '\t'],
  ['U+000B LINE TABULATION', '\u000B'],
  ['U+000C FORM FEED', '\u000C'],
  ['U+00A0 NO-BREAK SPACE', '\u00A0'],
  ['U+1680 OGHAM SPACE MARK', '\u1680'],
  ['U+2000 EN QUAD', '\u2000'],
  ['U+2001 EM QUAD', '\u2001'],
  ['U+2002 EN SPACE', '\u2002'],
  ['U+2003 EM SPACE', '\u2003'],
  ['U+2004 THREE-PER-EM SPACE', '\u2004'],
  ['U+2005 FOUR-PER-EM SPACE', '\u2005'],
  ['U+2006 SIX-PER-EM SPACE', '\u2006'],
  ['U+2007 FIGURE SPACE', '\u2007'],
  ['U+2008 PUNCTUATION SPACE', '\u2008'],
  ['U+2009 THIN SPACE', '\u2009'],
  ['U+200A HAIR SPACE', '\u200A'],
  ['U+2028 LINE SEPARATOR', '\u2028'],
  ['U+2029 PARAGRAPH SEPARATOR', '\u2029'],
  ['U+202F NARROW NO-BREAK SPACE', '\u202F'],
  ['U+205F MEDIUM MATHEMATICAL SPACE', '\u205F'],
  ['U+3000 IDEOGRAPHIC SPACE', '\u3000'],
  ['U+FEFF ZERO WIDTH NO-BREAK SPACE (BOM)', '\uFEFF'],
];

test('F12 D12-V-1: a "## " heading line whose text is only whitespace is refused again (fail closed)', (t) => {
  const observed = [];
  for (const [label, ws] of F12_WS_TEXTS) {
    const injection = f12InsertAfter(fixtureMd(), RC.global, '## ' + ws);
    const f = writeFixture(t, injection.md, 'f12-wsonly.md');
    const g = ruGates(f.path, f.dir);
    observed.push({
      label, line: injection.line, prov: g.provenance.status, div: g.diversity.status,
      said: (gateReason(g.provenance) + ' | ' + gateReason(g.diversity)).replace(/\s+/g, ' ').trim(),
    });
  }
  const dump = observed.map((o) => '"## " + ' + o.label + ' (line ' + o.line + ') -> prov ' + o.prov
    + ', div ' + o.div + ' | ' + o.said.slice(0, 150)).join('\n');
  for (const o of observed) {
    assert.notEqual(o.prov, 0, 'check-provenance must refuse a "## " line whose text is only ' + o.label
      + ': it is an empty-text section heading the contract cannot map to a section, and absorbing it'
      + ' into the previous section is the silent loss this grammar refuses; observed:\n' + dump);
    assert.notEqual(o.div, 0, 'check-diversity must refuse the same line (' + o.label
      + '); observed:\n' + dump);
  }
  for (const o of observed) {
    const names = new RegExp('line\\s+' + o.line + '\\b');
    assert.ok(names.test(o.said), 'the refusal for ' + o.label + ' must name the offending line '
      + o.line + ', as every other structure refusal does; observed:\n' + dump);
  }
});

test('F12 D12-V-1 control: the same fixture without the marks-only line is still accepted', (t) => {
  const r = f12Gates(t, fixtureMd(), 'f12-wsonly-control.md');
  const dump = f12Exits(r.g) + '\n  refusals: ' + r.both;
  assert.equal(r.g.provenance.status, 0, 'the fixture must stay accepted; observed:\n' + dump);
  assert.equal(r.g.diversity.status, 0, 'the fixture must stay accepted; observed:\n' + dump);
});

// ---------------------------------------------------------------------------
// D12-V-2 [LOW] pin - the fragment refusal, pinned so it cannot drift.
// Under Option A a document that declares only part of the contract is INVALID,
// so a Global+China+Coverage-note fragment is REFUSED 2/2 naming the four
// missing "own" sections - and the same fragment carrying one line no section
// claims is refused the same way. Both shapes are deliberate pins, not defects
// to close. (This preamble said the clean fragment "passes 0/0 and must keep
// passing" - the pre-Option-A story-half carve-out; the test below has required
// the opposite since Option A, so the sentence was stale, not a second rule.)
// ---------------------------------------------------------------------------

function f12Fragment(extra) {
  const split = f12Split(fixtureMd());
  for (const [, heading] of F12_OWN) {
    split.blocks.splice(f12BlockAt(split, heading), 1);
  }
  let md = f12Join(split);
  if (extra) md = md.replace(RC.global, extra + '\n' + RC.global);
  return md;
}

test('F12 D12-V-2 pin (Option A): a Global+China+note document is refused for the four missing sections, with or without an unclaimed line', (t) => {
  // OPTION A: a document that declares only part of the contract is INVALID, so
  // the "fragment" carve-out this pin used to lean on is gone. The clean shape
  // - title, ## Global, ## China, ## Coverage note, every line one of them
  // claims - is now a briefing missing four sections and is refused. The
  // pre-Option-A pin was the inverse (clean accepted 0/0, only the UNCLAIMED
  // variant refused 2/2 naming all four).
  const clean = f12Fragment(null);
  assert.deepEqual(f12Split(clean).blocks.map((b) => b.heading), [RC.global, RC.china, RC.note],
    'the fixture must declare only Global, China and the Coverage note');
  const c = f12Gates(t, clean, 'f12-fragment-clean.md');
  const cleanDump = f12Exits(c.g) + '\n  refusals: ' + c.both;
  for (const [name, res] of [['check-provenance', c.g.provenance], ['check-diversity', c.g.diversity]]) {
    assert.notEqual(res.status, 0, name + ' must refuse a document that declares only Global, China and the'
      + ' Coverage note: under Option A a document that declares only part of the contract is invalid, and'
      + ' these four sections are missing; observed:\n' + cleanDump);
  }
  for (const [name, , named] of F12_OWN) {
    assert.match(c.both, named, 'the refusal must name the missing "' + name + '" section;'
      + ' observed:\n' + cleanDump);
  }

  const dirty = f12Fragment('A stray prose line no section claims.');
  assert.ok(dirty.split('\n').includes('A stray prose line no section claims.'),
    'the fixture must carry the unclaimed line');
  const d = f12Gates(t, dirty, 'f12-fragment-unclaimed.md');
  const dirtyDump = f12Exits(d.g) + '\n  refusals: ' + d.both;
  for (const [name, res] of [['check-provenance', d.g.provenance], ['check-diversity', d.g.diversity]]) {
    assert.notEqual(res.status, 0, name + ' must refuse the same document carrying a line no section'
      + ' claims; observed:\n' + dirtyDump);
  }
  for (const [name, , named] of F12_OWN) {
    assert.match(d.both, named, 'the refusal must name the missing "' + name + '" section;'
      + ' observed:\n' + dirtyDump);
  }
});


// ===========================================================================
// Option A acceptance batch ("a document that declares only part of the
// contract is INVALID").
//
// SR-A1 [HIGH] and A2 [MED] close here: the completeness rule and the
// mandatory-Coverage-note rule are armed on the DOCUMENT, and the "fragment"
// carve-out is removed. A document whose declared sections are only Global,
// China and possibly the Coverage note is INVALID however it was produced -
// four sections deleted outright, four heading LINES deleted with their content
// kept, or the content relocated under a mapped section in its own shapes, in
// reshaped shapes, or behind a fence. Both gates must refuse it and name the
// missing sections.
//
// F12-V-1/D2 [LOW]: the section-order rule's fragment problem disappears with
// the carve-out, because there are no fragments left. A Global+China-only
// document is refused for its missing sections, not for the order of the two it
// declares; a full document that writes ## China before ## Global is refused
// for the order.
//
// The controls below must STAY accepted: the contract-shaped fixture, the
// delivered examples/sample-briefing.md, and every section whose body is
// emptied while its heading is kept (the deliberately accepted quiet shape).
//
// Every test in this block FAILS at d1d8d20 (the fragment carve-out disarms
// both rules, so the Global+China-only shapes exit 0/0), except the controls,
// which pass at d1d8d20 and exist so the fix cannot buy its property by
// over-refusing.
// ===========================================================================

/** Write a document and run both gates; never asserts (plain gate result). */
function oaGates(t, md, name) {
  const f = writeFixture(t, md, name);
  const g = runGates(f.path, f.dir);
  return { g, both: d12Both(g) };
}

/** The four section headings Option A requires and a Global+China-only document lacks. */
const OA_REQUIRED = F12_OWN;

/**
 * A minimal VALID briefing whose declared sections are only Global, China and
 * (optionally) the Coverage note: title, metadata, the two story sections with
 * their inherited aspect headings and quiet markers, the note when asked for.
 * Contract-shaped under Option A's reading: the heading LINES the document
 * carries are a contract subset, so nothing here is a stray heading, and no
 * line any of them claims is unclaimed.
 */
function oaMinimal(o = {}) {
  const lines = [
    '# Daily Briefing / 每日简报 - 2026-10-11',
    '_Asia/Shanghai - generated 2026-10-11 08:30 - covering latest 24h (2026-10-10 08:00 -> 2026-10-11 08:00 Asia/Shanghai)_',
    '',
    RC.global,
    '### Economy',
    G_ECON_A,
    '### Politics',
    QUIET_EN,
    '### Business',
    QUIET_EN,
    '### Tech',
    QUIET_EN,
    '### Foreign affairs',
    QUIET_EN,
    '### Military',
    QUIET_EN,
    '### Social',
    QUIET_EN,
    '',
    RC.china,
    '### 经济',
    CH_ECON,
    '### 时政',
    QUIET_ZH,
    '### 商业',
    QUIET_ZH,
    '### 科技',
    QUIET_ZH,
    '### 外交',
    QUIET_ZH,
    '### 军事',
    QUIET_ZH,
    '### 社会',
    QUIET_ZH,
    '',
  ];
  if (o.note !== false) lines.push(RC.note, noteText(7), '');
  return lines.join('\n');
}

test('Option A: a briefing that declares only Global, China and optionally the Coverage note is refused for the missing sections', (t) => {
  const cases = [
    ['a full briefing with the four sections deleted whole, the Coverage note kept', oaMinimal()],
    ['the same, with every Coverage-note line deleted too', oaMinimal({ note: false })],
  ];
  const observed = [];
  for (const [label, md] of cases) {
    const r = oaGates(t, md, 'optA-minimal.md');
    observed.push({ label, prov: r.g.provenance.status, div: r.g.diversity.status, both: r.both });
  }
  const dump = observed.map((o) => o.prov + '/' + o.div + ' | ' + o.label + '\n  refusals: ' + o.both).join('\n');

  for (const [i, [label]] of cases.entries()) {
    const o = observed[i];
    assert.notEqual(o.prov, 0, 'check-provenance must refuse "' + label + '": under Option A a document'
      + ' that declares only part of the contract is INVALID, so a document that never declares Top'
      + ' stories, Market snapshot, Watchlist and Sources is missing them; observed:\n' + dump);
    assert.notEqual(o.div, 0, 'check-diversity must refuse "' + label + '" too; observed:\n' + dump);
  }
  for (const [name, , named] of OA_REQUIRED) {
    assert.ok(observed.every((o) => named.test(o.both)),
      'every refusal must name the missing "' + name + '" section - the whole property is that a writer'
      + ' sees WHICH part of the contract is gone; observed:\n' + dump);
  }
});

// ---------------------------------------------------------------------------
// The sweep-8 A2 routes: the four headings deleted with their content moved
// under a mapped section. All three constructions are one document - the
// sections gone, only their content relocated - and all three must be refused.
// ---------------------------------------------------------------------------

/** The four "own" sections' content in the shapes the fixture writes it. */
const OA_OWN_SHAPES = [
  '| S&P 500 | 7670.84 | -0.167% | 2026-10-11 04:38 |',
  '- BBC - https://www.bbc.co.uk/news/alpha',
];

/** Relocate the four "own" sections' content under ## Global, headings deleted. */
function oaLocateUnderGlobal(md, transform = (lines) => lines) {
  const split = f12Split(md);
  const bodies = [];
  for (const [, heading] of F12_OWN) {
    const i = f12BlockAt(split, heading);
    bodies.push(...split.blocks[i].lines.slice(1).filter((line) => line !== '' && line !== undefined));
    split.blocks.splice(i, 1);
  }
  assert.equal(split.blocks.some((b) => b.heading === RC.global), true,
    'the fixture must keep ## Global to relocate the content under');
  for (const line of transform(bodies)) {
    split.blocks[f12BlockAt(split, RC.global)].lines.splice(1, 0, line);
  }
  return f12Join(split);
}

test('Option A: a briefing whose four "own" sections are deleted and whose content is relocated under a mapped section is refused, reshaped or fenced included', (t) => {
  const base = fixtureMd();
  for (const shape of OA_OWN_SHAPES) {
    assert.ok(base.includes(shape), 'the fixture must carry the four sections\' content shape: ' + shape);
  }
  const variants = [
    // (a) the sweep-8 D1 route: every byte of the content kept, in its own shapes.
    ['relocated under ## Global in the contract shapes', oaLocateUnderGlobal(base)],
    // (b) the sweep-8 A2 route: the same content, reshaped so neither the market
    //     row nor the Sources entry is recognised by shape.
    ['relocated under ## Global, the market row re-emitted as a bullet and the Sources entry re-spelled',
      oaLocateUnderGlobal(base, (lines) => lines.map((line) => {
        if (/^\s*\|.*\|\s*$/.test(line)) return '- ' + line.trim();
        if (/^-\s+\S.*\s+-\s+https?:\/\/\S+\s*$/.test(line)) return line.replace(/^(\s*-\s+\S.*?)\s+-\s+(https?:\/\/)/, '$1 : $2');
        return line;
      }))],
    // (c) the sweep-8 route that rewrites nothing at all: the content is moved
    //     inside a backtick fence, where every line is inert and no shape rule
    //     and no content rule can see it.
    ['relocated under ## Global inside a fence', oaLocateUnderGlobal(base).replace(
      RC.global,
      RC.global + '\n' + BACKTICK_FENCE + '\n' + OA_OWN_SHAPES.join('\n') + '\n' + BACKTICK_FENCE,
    )],
  ];

  const observed = [];
  for (const [label, md] of variants) {
    const r = oaGates(t, md, 'optA-relocated.md');
    observed.push({ label, prov: r.g.provenance.status, div: r.g.diversity.status, both: r.both });
  }
  const dump = observed.map((o) => o.prov + '/' + o.div + ' | ' + o.label + '\n  refusals: ' + o.both).join('\n');

  for (const o of observed) {
    assert.notEqual(o.prov, 0, 'check-provenance must refuse "' + o.label + '": the document declares only'
      + ' Global, China and the Coverage note, so it is missing four sections, and no shape the relocated'
      + ' content happens to have may disarm that; observed:\n' + dump);
    assert.notEqual(o.div, 0, 'check-diversity must refuse "' + o.label + '" too; observed:\n' + dump);
  }
  for (const [name, , named] of OA_REQUIRED) {
    assert.ok(observed.some((o) => named.test(o.both)),
      'the refusal must name the missing "' + name + '" section; observed:\n' + dump);
  }
});

// ---------------------------------------------------------------------------
// F12-V-1 / D2: with the carve-out gone there are no fragments, so the order
// rule can no longer be the odd one out. A Global+China-only document is
// refused for what it is missing, whatever order the two sections it declares
// are in; the order rule still refuses a FULL document written China-first.
// ---------------------------------------------------------------------------

test('Option A: a Global+China-only document is refused for its missing sections whatever the order, and a full document written China-first is refused for its order', (t) => {
  const fragment = oaMinimal({ note: false });
  const chinaFirst = f12SwapSections(fragment, RC.global, RC.china);
  assert.deepEqual(f12Split(fragment).blocks.map((b) => b.heading), [RC.global, RC.china],
    'the fragment must declare Global and China only');
  assert.deepEqual(f12Split(chinaFirst).blocks.map((b) => b.heading), [RC.china, RC.global],
    'the reordered fragment must write China before Global with the same bytes otherwise');

  const observed = [];
  for (const [label, md] of [['canonical order', fragment], ['China first', chinaFirst]]) {
    const r = oaGates(t, md, 'optA-order-fragment.md');
    observed.push({ label, prov: r.g.provenance.status, div: r.g.diversity.status, both: r.both });
  }
  for (const [label, md] of [['a full briefing written China-first', f12SwapSections(fixtureMd(), RC.global, RC.china)]]) {
    const r = oaGates(t, md, 'optA-order-full.md');
    observed.push({ label, prov: r.g.provenance.status, div: r.g.diversity.status, both: r.both });
  }
  const dump = observed.map((o) => o.prov + '/' + o.div + ' | ' + o.label + '\n  refusals: ' + o.both).join('\n');

  for (const o of observed) {
    assert.notEqual(o.prov, 0, 'check-provenance must refuse "' + o.label + '"; observed:\n' + dump);
    assert.notEqual(o.div, 0, 'check-diversity must refuse "' + o.label + '"; observed:\n' + dump);
  }
  for (const i of [0, 1]) {
    for (const [name, , named] of OA_REQUIRED) {
      assert.match(observed[i].both, named, 'the refusal for "' + observed[i].label + '" must name the'
        + ' missing "' + name + '" section: with the carve-out gone this document is refused for what it'
        + ' does not declare, never for the order of the two sections it does; observed:\n' + dump);
    }
    assert.doesNotMatch(observed[i].both, /out of order|not in the contract order|order problem/i,
      'the Global+China-only document must NOT be refused for its section order (' + observed[i].label
      + '): the brief fixes that it is refused for its missing sections regardless of order, and the'
      + ' section-order rule must stop being the one rule that reaches a fragment; observed:\n' + dump);
  }
  assert.match(observed[2].both, /order/i, 'a FULL briefing written China-first must be refused for its'
    + ' section order; observed:\n' + dump);
  assert.match(observed[2].both, /Global|China|中国/i, 'the order refusal must name the offending section;'
    + ' observed:\n' + dump);
});

// ---------------------------------------------------------------------------
// Controls: the shapes that must STAY accepted. They pass at d1d8d20 and must
// keep passing, so the fix cannot buy its property by over-refusing.
// ---------------------------------------------------------------------------

test('Option A control: the contract-shaped fixture and the delivered example are still accepted', (t) => {
  const example = doc('examples/sample-briefing.md');
  assert.equal(f12Split(example).blocks.length, 7,
    'the delivered example must be contract-shaped today: all seven sections');
  assert.deepEqual(f12Split(example).blocks.map((b) => b.heading), F12_SECTION_ORDER,
    'the delivered example must write the seven sections in the contract order');

  const observed = [];
  for (const [label, md, name] of [['the contract-shaped fixture', fixtureMd(), 'optA-control-fixture.md'],
    ['the delivered examples/sample-briefing.md', example, 'optA-control-example.md']]) {
    const r = oaGates(t, md, name);
    observed.push({ label, prov: r.g.provenance.status, div: r.g.diversity.status, both: r.both });
  }
  const dump = observed.map((o) => o.prov + '/' + o.div + ' | ' + o.label + '\n  refusals: ' + o.both).join('\n');
  for (const o of observed) {
    assert.equal(o.prov, 0, 'check-provenance must keep accepting "' + o.label + '"; observed:\n' + dump);
    assert.equal(o.div, 0, 'check-diversity must keep accepting "' + o.label + '"; observed:\n' + dump);
  }
});

test('Option A control: a section whose body is emptied while its heading is kept is still accepted (no over-refusal)', (t) => {
  // The three of the seven whose body the contract leaves free to be empty:
  // "## Global" and "## China" also open their seven mandatory aspect headings
  // (emptying the body deletes those too, so the aspect rule refuses - a
  // different, pre-existing rule the Option A change must not weaken), the
  // Coverage note's fixed part is mandatory (coverage-note-empty), and
  // "## Sources" carries one line per cited outlet label (removing them is what
  // the F56/outlet rule is for). The Option A property under test is that
  // head-only emptiness - the deliberately accepted quiet shape - still passes.
  const observed = [];
  for (const [, heading] of D12_SECTIONS.filter(([, h]) => h === RC.top || h === RC.market || h === RC.watch)) {
    const md = d12EmptyBody(fixtureMd(), heading);
    assert.ok(md.split('\n').includes(heading), 'the fixture must keep the "' + heading + '" heading');
    const r = oaGates(t, md, 'optA-empty-body.md');
    observed.push({ heading, prov: r.g.provenance.status, div: r.g.diversity.status, both: r.both });
  }
  const dump = observed.map((o) => o.prov + '/' + o.div + ' | emptied ' + o.heading
    + '\n  refusals: ' + o.both).join('\n');
  for (const o of observed) {
    assert.equal(o.prov, 0, 'check-provenance must keep accepting a briefing whose "' + o.heading
      + '" body is emptied while the heading is kept - a quiet day is not a contract violation - so'
      + ' Option A must not become a body-content rule; observed:\n' + dump);
    assert.equal(o.div, 0, 'check-diversity must keep accepting it; observed:\n' + dump);
  }
});

// ---------------------------------------------------------------------------
// Contract drift. Option A changes the contract, not only the code: the
// completeness paragraph still carries the "story-half fragment ... is read for
// the sections it declares" carve-out (reference/output-contract.md line ~131),
// and under Option A there are no fragments. The paragraph must say so. This is
// a documentation pin next to the behavioural ones, and it FAILS at d1d8d20.
// ---------------------------------------------------------------------------

test('Option A drift: reference/output-contract.md states that a document declaring only part of the contract is invalid', (t) => {
  const contract = doc('reference/output-contract.md');
  const paragraph = contract.slice(contract.indexOf('Both gates hold a **briefing** to the whole contract:'));
  assert.ok(paragraph.length > 0, 'the completeness paragraph must still be in the contract');
  assert.match(paragraph, /declares only part of the contract|every one of the seven sections is required|is\s+INVALID/i,
    'the completeness paragraph must state Option A directly: a document that declares only part of the'
    + ' contract is INVALID, so the four sections are required on the document itself. Current text:\n'
    + paragraph.slice(0, 600));
  assert.doesNotMatch(paragraph, /is read for the sections it declares/,
    'the "story-half fragment ... is read for the sections it declares" carve-out must be removed by the'
    + ' same change: Option A leaves no fragment, and a contract that still grants it contradicts the'
    + ' rule the gates now arm on the document. Current text:\n' + paragraph.slice(0, 600));
});
