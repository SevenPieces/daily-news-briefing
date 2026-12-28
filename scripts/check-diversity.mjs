#!/usr/bin/env node
// Source-diversity gate for the daily-news-briefing skill.
// A section whose primaries all come from one outlet fails.
// Usage: node check-diversity.mjs <briefing.md>
// Exit: 0 OK; 1 the briefing violates a rule; 2 usage, an unreadable file, or a
// briefing whose section grammar this gate cannot account for.
import { readFileSync, statSync } from 'node:fs';
import { describeRefusals, diversityReport, refusalProblems } from './lib/sections.mjs';

const file = process.argv[2];
if (!file) { console.error('usage: check-diversity.mjs <briefing.md>'); process.exit(2); }
// R3: the gate document is a caller-supplied path, and readFileSync() on a FIFO
// blocks in open() until a writer appears - a gate that never returns a verdict
// (N4). statSync() follows a symbolic link, so a link to a regular file still
// works; a missing file is left to the read below, which reports it in its own
// existing words.
try {
  if (!statSync(file).isFile()) {
    console.error('check-diversity: ' + file + ' is not a regular file, so it cannot be read as the briefing'
      + ' (a pipe, socket or directory would block or misreport the read); refusing to read it.');
    process.exit(2);
  }
} catch { /* no such file: the read below owns that case, message and all */ }
let md;
try {
  md = readFileSync(file, 'utf8');
} catch (err) {
  // Unguarded, a missing file threw a raw stack trace and exited 1 - the same
  // code this gate uses for a real diversity failure.
  console.error('check-diversity: cannot read ' + file + ': ' + String((err && err.message) || err));
  process.exit(2);
}

// A heading this gate cannot map used to leave its whole section unchecked
// while the gate still printed DIVERSITY: OK. Refuse the structure instead. The
// refusals are the same list check-provenance uses, so both gates refuse exactly
// the same documents: an unclosed fence, an indented heading or story line, an
// aspect heading outside the contract's closed set, a declared aspect heading
// that is missing, and a Coverage note whose lines break its shape.
// Same reading as check-provenance: a heading indented up to three spaces is
// recognised rather than refused; the four-space case is a code block and is
// refused, because the story under it belongs to no story section.
const refusals = refusalProblems(md).filter((p) => p.kind !== 'indented-heading');
if (refusals.length) {
  console.error('check-diversity: the briefing does not match the output contract:');
  for (const l of describeRefusals(refusals)) console.error('  ' + l);
  console.error('  "## " headings must be contract sections (Top stories, Global, China,'
    + ' Watchlist, Market snapshot, Coverage note, Sources, in either language);'
    + ' aspects sit under Global and China; every declared aspect heading is present,'
    + ' quiet or not; a fenced line is inert; the Coverage note is "- " bullets of at'
    + ' most 200 code points plus at most one "### Additional notes / 补充说明"; and only'
    + ' Top stories, Global, China and the Watchlist carry story lines.');
  process.exit(2);
}

// The reading is the shared one (lib/sections.mjs, diversityReport): fenced
// lines inert, an indented heading read as the heading it was meant to be, and
// only the two story sections counted - so this gate and the consumers that
// re-read the same verdict cannot disagree about what a document says.
// Story lines whose [src:] is missing or carries no clock time cannot be
// attributed to an outlet. They used to be skipped, so a briefing whose src
// labels omitted the time printed "Global: 0 items" and still exited 0: the
// section was never checked at all.
const { stats, unparsed } = diversityReport(md);

let fail = false;
if (unparsed.length) {
  console.log('  FAIL: ' + unparsed.length + ' story line(s) in Global or China carry no usable [src:OUTLET YYYY-MM-DD HH:MM] reference, so no outlet could be counted');
  for (const u of unparsed.slice(0, 10)) console.log('    line ' + u.line + '  ' + u.preview);
  if (unparsed.length > 10) console.log('    ... and ' + (unparsed.length - 10) + ' more');
  fail = true;
}
for (const [key, label] of [['global', 'Global'], ['china', 'China']]) {
  const s = stats[key];
  const distinct = [...s.outlets.keys()];
  const largest = [...s.outlets.entries()].sort((a, b) => b[1] - a[1]
    || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))[0];
  const share = s.items && largest
    ? ` (largest ${largest[0]} ${largest[1]}/${s.items}, ${Math.round((largest[1] / s.items) * 100)}%)`
    : '';
  console.log(`${label}: ${s.items} items, ${distinct.length} distinct outlet(s): ${distinct.join(', ') || '(none)'}${share}`);
  if (s.items > 0 && distinct.length < 2) { console.log(`  FAIL: ${label} rests on a single outlet`); fail = true; }
  for (const [asp, a] of s.aspects) {
    const d = [...a.keys()];
    const total = [...a.values()].reduce((x, y) => x + y, 0);
    if (d.length === 1 && total >= 2) console.log(`  note: ${label}/${asp} has ${total} items all from ${d[0]}`);
  }
}
console.log(fail ? 'DIVERSITY: FAIL' : 'DIVERSITY: OK');
process.exit(fail ? 1 : 0);
