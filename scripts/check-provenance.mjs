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

import { readFileSync } from 'node:fs';
import { STORY_SECTIONS, describeRefusals, distinctStoryTitles, fenceScan, hasSourceRef, isStoryLine, looksLikeStory, readHeading, refusalProblems, sectionOf } from './lib/sections.mjs';

const file = process.argv[2];
if (!file) { console.error('usage: check-provenance.mjs <briefing.md>'); process.exit(2); }

let md;
try {
  md = readFileSync(file, 'utf8');
} catch (err) {
  console.error('check-provenance: cannot read ' + file + ': ' + String((err && err.message) || err));
  process.exit(2);
}

const ANY_MARKER = /\[prov:(full|feed|link)\]/g;      // count every marker, to catch duplicates
// The marker must be the last *token*: output-contract.md also puts #tags at
// the end of the line, so trailing tags after the marker are accepted.
const ENDS_WITH = /\[prov:(full|feed|link)\];?(?:\s+#[A-Za-z0-9_-]+)*\s*$/;

const counts = { full: 0, feed: 0, link: 0 };
const missing = [];
const unsourced = [];
const misplaced = [];
const duplicated = [];
const malformed = [];   // bullet meant as a story but not in the contract's shape
let items = 0;
let section = 'preamble';      // the raw heading text, for messages
let sectionKey = null;         // the mapped section, or null outside a story section

// Split the way lib/sections.mjs splits: a CRLF briefing used to leave '\r' on
// every line, so no '## ' heading matched and the gate reported zero story
// lines with PROVENANCE: OK while the renderer published every story. Fenced
// lines are inert, so a quoted story shape is not counted.
const scan = fenceScan(md);
scan.lines.forEach((line, i) => {
  if (scan.inert[i]) return;
  // F31: an indented heading is read as the heading it was meant to be, through
  // the same reader lib/sections.mjs and the renderer use: an indented or
  // BOM-prefixed heading is the section the document meant, so the count is the
  // document's own and never a shorter one invented by absorbing the section.
  const h2 = readHeading(line);
  if (h2 && h2.level === 2) { section = h2.text; sectionKey = sectionOf(section); return; }
  if (!sectionKey || !STORY_SECTIONS.has(sectionKey)) return;

  // A bullet that is meant to be a story but is not in the contract's shape
  // (no bold headline) is reported, never skipped: skipping is what let a
  // garbage "headline" into the state index and let check-diversity print OK.
  if (!looksLikeStory(line)) return;
  const where = { line: i + 1, section, preview: line.slice(0, 72) };
  if (!isStoryLine(line)) { malformed.push(where); return; }

  items++;
  // md-to-items.mjs indexes only lines carrying a [src:] reference, so a story
  // line without one would pass this gate and then vanish from the state index.
  // Report it here instead of letting the loss stay silent.
  if (!hasSourceRef(line)) { unsourced.push(where); return; }
  const found = [...line.matchAll(ANY_MARKER)].map((m) => m[1]);
  if (found.length === 0) missing.push(where);
  else if (found.length > 1) duplicated.push(Object.assign({ markers: found.join(', ') }, where));
  else if (!ENDS_WITH.test(line)) misplaced.push(Object.assign({ marker: found[0] }, where));
  else counts[found[0]]++;
});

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
