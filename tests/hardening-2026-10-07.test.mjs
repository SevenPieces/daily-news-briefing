// Regression tests for the silent-loss and mis-attribution findings of the
// 2026-10-07 hardening run: CRLF input, tab-separated headings, a missing
// provenance field, an unreadable input that destroyed the index, an empty bold
// headline, the renderer's aspect counts, an unguarded deliverable write, a
// corrupt item index, an impossible --date, and fractional numeric flags.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { SKILL_ROOT, jsonOf, readJson, readText, runScript, tempDir, writeJson, writeText } from './helpers.mjs';
import { state } from './fixtures.mjs';

const EXAMPLE = join(SKILL_ROOT, 'examples', 'sample-briefing.md');
const hour = (h) => new Date(Date.now() - h * 3600000).toISOString();

test('CRLF input reports the same figures as LF, not zero (i1)', (t) => {
  const dir = tempDir(t);
  const lf = readText(EXAMPLE);
  const crlf = lf.split('\n').join('\r\n');
  const lfPath = writeText(join(dir, 'lf.md'), lf);
  const crlfPath = writeText(join(dir, 'crlf.md'), crlf);

  const a = runScript('check-provenance.mjs', [lfPath]);
  const b = runScript('check-provenance.mjs', [crlfPath]);
  assert.equal(a.status, 0, a.stderr);
  assert.equal(b.status, 0, b.stderr);
  // Regression: the gates split on '\n' only, so a '## Global\r' heading never
  // mapped and every story was skipped - the gate printed "story lines: 0" and
  // PROVENANCE: OK while the renderer published ten stories.
  assert.match(a.stdout, /^story lines: (\d+)/);
  assert.equal(b.stdout.split('\n')[0], a.stdout.split('\n')[0],
    'a CRLF copy must report the same figures as the LF original');

  const dA = runScript('check-diversity.mjs', [lfPath]);
  const dB = runScript('check-diversity.mjs', [crlfPath]);
  assert.equal(dA.status, 0, dA.stderr);
  assert.equal(dB.status, 0, dB.stderr);
  assert.ok(!/0 items/.test(dB.stdout), 'CRLF must not read as an empty briefing: ' + dB.stdout);

  // And a genuine violation must still be caught in a CRLF file, or the fix
  // would trade a silent pass for a silent pass.
  const bad = writeText(join(dir, 'bad.md'), crlf.replace(/\[prov:feed\]/g, ''));
  const gate = runScript('check-provenance.mjs', [bad]);
  assert.equal(gate.status, 1, gate.stdout + gate.stderr);
});

test('a heading separated by a tab is a heading everywhere (i2)', (t) => {
  const dir = tempDir(t);
  const md = readText(EXAMPLE).replace(/^## Global$/m, '##\tGlobal');
  const path = writeText(join(dir, 'tab.md'), md);
  const indexed = runScript('md-to-items.mjs', [path, '--out', join(dir, '.items.json')]);
  // Regression: the literal '## ' tests missed the tab, unknownHeadings saw
  // nothing to report, and every Global story was silently dropped with exit 0.
  assert.equal(indexed.status, 0, indexed.stdout + indexed.stderr);
  const items = readJson(join(dir, '.items.json'));
  const global = items.filter((i) => i.section === 'global' && i.aspect !== 'top');
  assert.ok(global.length > 0, 'a tab-separated Global heading must still index its stories');
});

test('a research record with no provenance is refused (i3)', (t) => {
  const dir = tempDir(t);
  const rec = {
    section: 'global', aspect: 'Economy', headline: 'H', sourceTitle: 'H', outlet: 'BBC',
    primaryUrl: 'https://www.bbc.co.uk/news/a', publishedAt: '2026-10-06 09:30',
    dateSource: 'datePublished', textLength: 900, flags: ['new'], keyFacts: ['f'],
  };
  const path = writeJson(join(dir, 'rec.json'), [rec]);
  const res = runScript('check-research.mjs', [path, '--window', '2026-10-06T00:30:35.585Z', '2026-10-07T07:58:28.269Z']);
  // Regression: provenance was validated only when present, so the required
  // field could be absent and the record still passed RESEARCH: OK.
  assert.equal(res.status, 1, res.stdout + res.stderr);
  assert.match(res.stdout, /provenance: missing/);

  const bad = writeJson(join(dir, 'rec2.json'), [Object.assign({}, rec, { provenance: 42 })]);
  const res2 = runScript('check-research.mjs', [bad, '--window', '2026-10-06T00:30:35.585Z', '2026-10-07T07:58:28.269Z']);
  assert.equal(res2.status, 1, 'a non-string provenance is not a marker');
});

test('an unreadable briefing no longer destroys the previous index (i4)', (t) => {
  const dir = tempDir(t);
  const out = writeJson(join(dir, 'keep.items.json'), [{ title: 'yesterday' }]);
  const before = readText(out);
  const res = runScript('md-to-items.mjs', [join(dir, 'does-not-exist.md'), '--out', out]);
  // Regression: --out was removed before the input was read, so a mistyped path
  // exited 2 having already deleted the file it was asked to write.
  assert.equal(res.status, 2, res.stdout + res.stderr);
  assert.equal(readText(out), before, 'the previous index must survive a failed parse');
});

test('an empty bold headline is not a story line, so no garbage title is indexed (i5)', (t) => {
  const dir = tempDir(t);
  const md = writeText(join(dir, 'x.md'), '# T\n_m_\n\n## Global\n### Economy\n'
    + '- ** ** - s. [src:BBC 2026-10-06 12:10](https://e/1) [prov:full]\n');
  const res = runScript('md-to-items.mjs', [md, '--out', join(dir, '.items.json')]);
  // Regression: the empty headline matched, and the parser fell back to the
  // summary text, so "- s." was indexed as the story's headline. Now the line
  // is refused by name, and the run stops rather than indexing a garbage title.
  assert.equal(res.status, 1, res.stdout + res.stderr);
  assert.match(res.stderr, /carry no headline/);
  assert.ok(!statSync(join(dir, '.items.json'), { throwIfNoEntry: false }), 'no index is written');
  assert.equal(runScript('check-provenance.mjs', [md]).status, 1,
    'a bullet meant as a story but not in the contract shape is reported');
});

test('a story line is counted against its own aspect, never the one before it (i6)', (t) => {
  const dir = tempDir(t);
  const md = writeText(join(dir, 'x.md'), '# T\n_m_\n\n## Global\n### Economy\n'
    + '- **A** - s. [src:BBC 2026-10-06 12:10](https://e/1) [prov:full]\n\n'
    + '### Politics\n'
    + '- **B** - s. [src:SCMP 2026-10-06 12:10](https://e/2) [prov:full]\n'
    + '- **C** - s. [src:DW 2026-10-06 12:10](https://e/3) [prov:full]\n\n'
    + '## Watchlist / 持续关注\n'
    + '- **D** - s. [src:BBC 2026-10-06 12:10](https://e/4) [prov:full]\n');
  const html = join(dir, 'x.html');
  assert.equal(runScript('render-html.mjs', [md, '--out', html]).status, 0);
  const out = readText(html);
  const countOf = (name) => {
    const m = new RegExp('class="ah">' + name + '</span><span class="count">(\\d+)').exec(out);
    assert.ok(m, name + ' must render with a count');
    return Number(m[1]);
  };
  // Regression: the Watchlist inherits no aspect, and used to increment the last
  // one - so 社会 rendered as 4 for two stories in the delivered 2026-10-07 HTML.
  assert.equal(countOf('Economy'), 1);
  assert.equal(countOf('Politics'), 2);
  const delivered = join(SKILL_ROOT, 'briefings', 'briefing-2026-10-07.md');
  void delivered;
});

test('the delivered 2026-10-07 briefing counts 社会 as its two stories (i6)', (t) => {
  const src = join(SKILL_ROOT, 'briefings', 'briefing-2026-10-07.md');
  if (!statSync(join(SKILL_ROOT, 'briefings')).isDirectory() || !readText(src)) {
    t.skip('recorded briefings are not present');
    return;
  }
  const dir = tempDir(t);
  const html = join(dir, 'd.html');
  const res = runScript('render-html.mjs', [src, '--out', html]);
  assert.equal(res.status, 0, res.stdout + res.stderr);
  const out = readText(html);
  const m = /<span class="ah">社会<\/span><span class="count">(\d+)</.exec(out);
  assert.ok(m, '社会 must render');
  const md = readText(src);
  const social = md.split('## Watchlist')[0].split('### 社会')[1].split('## ')[0];
  const stories = (social.match(/^- /gm) || []).length;
  assert.equal(Number(m[1]), stories, 'the count must be the aspect own story lines');
});

test('an unwritable --out is a diagnostic and exit 2, not a stack trace (i7)', (t) => {
  const dir = tempDir(t);
  const res = runScript('render-html.mjs', [EXAMPLE, '--out', dir]);
  // Regression: the deliverable write was outside any try/catch, so --out
  // naming a directory exited 1 with six frames of Node internals.
  assert.equal(res.status, 2, res.stdout + res.stderr);
  assert.match(res.stderr, /render-html: cannot write/);
  assert.ok(!/at .*\.mjs:\d+/.test(res.stderr), 'no stack frames: ' + res.stderr);
});

test('a structurally corrupt item index is fatal, not wiped (i8)', (t) => {
  const dir = tempDir(t);
  const items = writeJson(join(dir, '.items.json'), []);
  for (const broken of ['corrupt-string', 42, null]) {
    const statePath = writeJson(join(dir, 'st.json'), Object.assign(state({ lastBriefingAt: hour(5) }), { items: broken }));
    const before = readText(statePath);
    const res = runScript('update-state.mjs', ['update', '--state', statePath, '--items', items]);
    assert.equal(res.status, 2, JSON.stringify(broken) + ': ' + res.stdout + res.stderr);
    assert.match(res.stderr, /"items" field is/);
    assert.equal(readText(statePath), before, 'a refused update writes nothing');
  }
});

test('--date must be a real calendar date, not just the right shape (i9)', (t) => {
  const dir = tempDir(t);
  const items = writeJson(join(dir, '.items.json'), [{ title: 'T', primaryUrl: 'https://e/1' }]);
  for (const bad of ['2026-13-45', '2026-02-31', '2026-00-10', '2026-04-31']) {
    const statePath = writeJson(join(dir, 'st.json'), state({ lastBriefingAt: hour(5) }));
    const before = readText(statePath);
    const res = runScript('update-state.mjs', ['update', '--state', statePath, '--items', items, '--date', bad]);
    assert.equal(res.status, 2, bad + ': ' + res.stdout + res.stderr);
    assert.equal(readText(statePath), before, bad + ' must not write the state');
  }
  const ok = writeJson(join(dir, 'ok.json'), state({ lastBriefingAt: hour(5) }));
  assert.equal(runScript('update-state.mjs', ['update', '--state', ok, '--items', items, '--date', '2026-10-06']).status, 0);
});

test('a fractional numeric flag is a usage error, not a silent zero (i10)', (t) => {
  const dir = tempDir(t);
  for (const flag of ['--retries', '--timeout', '--max-body']) {
    const res = runScript('fetch-page.mjs', ['https://example.com/', flag, '0.5']);
    assert.equal(res.status, 2, flag + ' 0.5: ' + res.stdout + res.stderr);
    assert.match(res.stderr, /positive (whole )?(number|byte count)/);
    assert.ok(res.status === 2, 'a fractional value is a usage error for ' + flag);
  }
});

test('fetch-feeds refuses an unparseable --since and a non-numeric --timeout (i11)', (t) => {
  const dir = tempDir(t);
  const out = join(dir, '.feeds.json');
  const res = runScript('fetch-feeds.mjs', ['--since', 'nonsense', '--out', out]);
  assert.equal(res.status, 2, res.stdout + res.stderr);
  assert.match(res.stderr, /--since needs a date/);
  assert.ok(!statSync(out, { throwIfNoEntry: false }), 'a refused run writes no artifact');
  const res2 = runScript('fetch-feeds.mjs', ['--timeout', 'abc', '--out', out]);
  assert.equal(res2.status, 2, res2.stdout + res2.stderr);
  assert.match(res2.stderr, /--timeout needs a positive whole number/);
});
