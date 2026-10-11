#!/usr/bin/env node
// Provenance-marker gate for the daily-news-briefing skill.
//
// Every story line must END with exactly one [prov:full|feed|link] marker: the
// marker is the reader-facing statement of how deep the evidence is, and
// render-html.mjs turns it into a coloured dot. This gate mirrors the
// renderer's idea of what a story is, so it cannot pass a line the renderer
// publishes as a story, and it additionally requires the [src:] reference
// md-to-items.mjs indexes by, so a counted line cannot vanish from the state
// index unnoticed.
//
// It also prints a distinct-stories figure on its first line (F13), computed
// the way the run above the 20-25 band states it: unique story titles across Top
// stories, Global and China, with a Watchlist entry not counting.
//
// Usage: node check-provenance.mjs <briefing.md>
// Exit: 0 OK; 1 a story line violates a gate rule, or the briefing has no story
// lines at all; 2 usage, an unreadable file, or a briefing whose section grammar
// this gate cannot account for (a refusal to evaluate, distinct from a briefing
// that violates a rule).

import { readFileSync, statSync } from 'node:fs';
import { describeRefusals, distinctStoryTitles, provenanceReport, refusalProblems } from './lib/sections.mjs';

const file = process.argv[2];
if (!file) { console.error('usage: check-provenance.mjs <briefing.md>'); process.exit(2); }

// R3: the gate document is a caller-supplied path, and readFileSync() on a FIFO
// blocks in open() until a writer appears - a gate that never returns a verdict
// (N4). statSync() follows a symbolic link, so a link to a regular file still
// works; a missing file is left to the read below, which reports it in its own
// existing words.
try {
  if (!statSync(file).isFile()) {
    console.error('check-provenance: ' + file + ' is not a regular file, so it cannot be read as the briefing'
      + ' (a pipe, socket or directory would block or misreport the read); refusing to read it.');
    process.exit(2);
  }
} catch { /* no such file: the read below owns that case, message and all */ }

let md;
try {
  md = readFileSync(file, 'utf8');
} catch (err) {
  console.error('check-provenance: cannot read ' + file + ': ' + String((err && err.message) || err));
  process.exit(2);
}

// The reading is the shared one (lib/sections.mjs, provenanceReport): the same
// fence scan, the same heading reader and the same story shape the other gate
// and the consumers ask, so no two readers of one document can disagree. It
// splits the way lib/sections.mjs splits, because a CRLF briefing used to leave
// '\r' on every line and the gate then reported zero story lines with
// PROVENANCE: OK while the renderer published every story; and fenced lines are
// inert, so a quoted story shape is not counted.
const { items, counts, malformed, unsourced, missing, misplaced, duplicated } = provenanceReport(md);

const problems = missing.length + unsourced.length + misplaced.length + duplicated.length + malformed.length;

// Structure, after the counts: a heading this gate cannot map, a stray
// sub-heading or a story-shaped bullet in a section that holds no stories used
// to slip through, because whatever the exclusion list did not match was simply
// skipped. The refusals also cover an unclosed fence (the rest of the document
// would read as inert), the four-space indented block that is a code block
// rather than a heading, an aspect heading outside the contract's closed set, a
// declared aspect heading that is missing, and a Coverage note whose lines are
// not "- " bullets or run past 200 characters.
//
// A heading indented up to three spaces is read, not refused: the recogniser
// recognises it at its indent, so the aspect it names is checked against the
// closed set rather than absorbed, and the document's own counts survive.
//
// The refusal is skipped when the document has no story lines at all (F45): an
// empty file is refused as empty, which is the finding - a note shape complaint
// about a document that is not a briefing would bury it. The readability
// refusals are the exception (A7): a document whose line endings or fences this
// gate cannot read is named by the refusal, not only as "no story lines found",
// so check-provenance and check-diversity give the same file the same cause
// instead of one naming the lone carriage return and the other a shorter briefing.
const refusals = refusalProblems(md).filter((p) => p.kind !== 'indented-heading');
const unreadable = refusals.filter((p) => p.kind === 'lone-carriage-return' || p.kind === 'unclosed-fence');
if (refusals.length && (items > 0 || unreadable.length)) {
  console.error('check-provenance: the briefing does not match the output contract:');
  for (const l of describeRefusals(items > 0 ? refusals : unreadable)) console.error('  ' + l);
  console.error('  "## " headings must be contract sections (Top stories, Global, China,'
    + ' Watchlist, Market snapshot, Coverage note, Sources, in either language);'
    + ' aspects sit under Global and China; every declared aspect heading is present,'
    + ' quiet or not; a fenced line is inert; the Coverage note is "- " bullets of at'
    + ' most 200 code points plus at most one "### Additional notes / 补充说明"; and only'
    + ' Top stories, Global, China and the Watchlist carry story lines.');
  process.exit(2);
}

// The first line carries the counts and the distinct-stories figure (F13), both
// from this gate so the note copies one source: "story lines" and its three
// markers, then the unique titles across Top stories, Global and China.
const distinct = distinctStoryTitles(md).size;
console.log('story lines: ' + items + ' | full: ' + counts.full
  + ' | feed: ' + counts.feed + ' | link: ' + counts.link
  + ' | distinct stories: ' + distinct
  + (malformed.length ? ' | malformed: ' + malformed.length : '')
  + (unsourced.length ? ' | unsourced: ' + unsourced.length : '')
  + (missing.length ? ' | unmarked: ' + missing.length : '')
  + (misplaced.length ? ' | misplaced: ' + misplaced.length : '')
  + (duplicated.length ? ' | duplicated: ' + duplicated.length : ''));
if (malformed.length) {
  console.log('  FAIL: ' + malformed.length + ' bullet(s) are meant as stories but do not open with a bold headline');
  for (const m of malformed.slice(0, 10)) console.log('    line ' + m.line + '  (' + m.section + ')  ' + m.preview);
  if (malformed.length > 10) console.log('    ... and ' + (malformed.length - 10) + ' more');
}
if (unsourced.length) {
  console.log('  FAIL: ' + unsourced.length + ' story item(s) carry no [src:...] source reference');
  for (const u of unsourced.slice(0, 10)) console.log('    line ' + u.line + '  (' + u.section + ')  ' + u.preview);
  if (unsourced.length > 10) console.log('    ... and ' + (unsourced.length - 10) + ' more');
}
if (missing.length) {
  console.log('  FAIL: ' + missing.length + ' story item(s) carry no [prov:*] marker');
  for (const m of missing.slice(0, 10)) console.log('    line ' + m.line + '  (' + m.section + ')  ' + m.preview);
  if (missing.length > 10) console.log('    ... and ' + (missing.length - 10) + ' more');
}
if (misplaced.length) {
  console.log('  FAIL: ' + misplaced.length + ' story item(s) carry a marker that is not the last token on the line');
  for (const m of misplaced.slice(0, 10)) console.log('    line ' + m.line + '  (' + m.marker + ')  ' + m.preview);
}
if (duplicated.length) {
  console.log('  FAIL: ' + duplicated.length + ' story item(s) carry more than one marker');
  for (const d of duplicated.slice(0, 10)) console.log('    line ' + d.line + '  (' + d.markers + ')  ' + d.preview);
}
// A briefing with no story lines is a refusal, not a pass (F45): the per-line
// conditions are vacuously satisfied by an empty set, so this gate used to print
// "story lines: 0" and then PROVENANCE: OK and exit 0.
if (items === 0) {
  console.log('  FAIL: no story lines found - a briefing with nothing to count is not a briefing this gate can pass');
}
console.log(problems === 0 && items > 0 ? 'PROVENANCE: OK' : 'PROVENANCE: FAIL');
process.exit(problems === 0 && items > 0 ? 0 : 1);
