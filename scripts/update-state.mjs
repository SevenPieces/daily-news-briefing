#!/usr/bin/env node
// Continuity and coverage-window logic for the daily-news-briefing skill.
// Zero dependencies. Usage:
//   node update-state.mjs plan   --state FILE [--run-start FILE]
//   node update-state.mjs update --state FILE --items FILE [--out FILE] [--date YYYY-MM-DD] [--run-start FILE] [--doc FILE] [--force]
//
// Window rule (never prompts):
//   previous briefing exists -> from its timestamp to the briefing's own start, capped at 72h
//   no previous briefing     -> the latest 24h
//
// The window's end is the instant the briefing started - the mtime of the run
// start mark Step 1 writes, passed as --run-start - not the instant a command
// ran. Without the flag both commands fall back to their own clock, which is
// what a direct script invocation gets.

// plan records the window it computes in the state as plannedWindow, and update
// closes coverage at that recorded end rather than at its own clock. The state
// holds the coverage baseline and a seven-day index of recent stories only: it
// derives nothing about newness.

import { closeSync, constants as fsConstants, fstatSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { contentLines, describeRefusals, gateVerdict, readHeading, titleHeadingBeyondColumns } from './lib/sections.mjs';

const MAX_WINDOW_HOURS = 72;
const FIRST_RUN_HOURS = 24;
// "Seconds old" in the agreement, operationalised at two minutes: what the guard
// catches is a second update moments after the last one, not a mid-day re-run or
// a catch-up, which must proceed without --force.
const MIN_WINDOW_SECONDS = 120;
// The seconds-old guard is narrow on purpose, so a re-run that spends a couple of
// minutes fixing a typo and re-parsing the Markdown slips above it. A second
// Step 6 pass has no planned window left - the first pass nulled it - and would
// close a window measured only from the baseline to its own clock, which is a
// re-run of a completed run, not a new briefing. This is the upper band of that
// same case: still minutes, never hours.
const RERUN_WINDOW_SECONDS = 600;
// A recorded plan older than this - or one that predates the last briefing - is
// a leftover from an aborted run: ignore it and fall back to now.
const PLANNED_WINDOW_MAX_AGE_HOURS = 12;
// F44: a record whose end sits this far behind the run's own start mark is a
// leftover from an abandoned earlier run, not this run's announcement. The
// comparison is against the mark, never against this shell's clock: a same-run
// replay records exactly the instant the mark carries, so plan reuses it however
// long the run itself takes.
const PLANNED_WINDOW_BEHIND_RUN_START_MS = 30 * 60000;
// A recorded end slightly ahead of this shell's clock is tolerated, because two
// processes can straddle a second or a small skew; anything further ahead is a
// corrupt record, not a window a live run could have announced.
const CLOCK_SKEW_TOLERANCE_MS = 5 * 60000;
// An --items file is written after the planned window ended, so a file older
// than that end by more than this grace belongs to an earlier run. The grace
// absorbs filesystem timestamp granularity, not a stale index.
const PLANNED_INDEX_GRACE_MS = 60000;
const RETENTION_DAYS = 7;
const STATE_VERSION = 2;
const HOUR = 3600000;
const DAY = 86400000;

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

/**
 * A directory that belongs to the machine rather than to the run: every
 * concurrent run keeps its scratch files there, so it is never walked for this
 * run's document.
 */
const TEMP_ROOT = /^(?:\/tmp|\/var\/tmp|\/private\/tmp|\/var\/folders\/[^/]+\/[^/]+\/T)$/;

/**
 * A document this guard reads for the run's verdict. It is not the contract's
 * document NAME: keying the guard on "briefing-YYYY-MM-DD.md" was the F11-3
 * escape - a refused briefing renamed to notes.md beside the items file was
 * never read, and the run was recorded. What decides is the document's content,
 * so every Markdown document the run's own directories carry is read and the
 * answer is the verdict on what is actually there.
 */
const BRIEFING_DOC = /\.md$/i;

/**
 * The depth the guard's walks use: "any depth" is the contract's own wording,
 * and the F14-1/F14-2 escapes it closes are exactly the documents a fixed bound
 * leaves unread (an eight-level recursion was D3/A1). The walk is finite by
 * construction, not by refusing to follow directory links: it enters a
 * subdirectory only when the target behind the entry is a directory (statSync,
 * which follows a symbolic link), and it holds the real paths it has already
 * descended into in one set, so a directory link back to an ancestor - or two
 * names for one target - is visited once and the recursion terminates (N1). A
 * Dirent-only test was the N1 escape: a link's own Dirent reports
 * isDirectory() false even when it points at a directory, so a refused document
 * the run moved under a directory link inside one of its own directories was
 * RECORDED while file-level links were followed (F14-5 asymmetry).
 */
const ANY_DEPTH = Number.POSITIVE_INFINITY;

/**
 * Whether a document is a briefing this guard may rule on. The answer is a SHAPE
 * test of the document's own content, and it has two branches (the "return" pair
 * at the end).
 *
 *   * A TITLE-LESS document (no "# " title line) is read when it carries at
 *     least A_BRIEFING_SECTION_COUNT counted "## " section headings - the
 *     ratified floor of 3, whatever those headings are called. Fewer than three
 *     is not this guard's document and the run records; that floor and its
 *     accepted price are RATIFIED and pinned in tests (see the constant below).
 *   * A TITLED document is read when EITHER disjunct holds: at least one of its
 *     "## " section headings NAMES a contract section (contractSections >= 1),
 *     OR it carries at least TWO counted "## " section headings, whatever they
 *     are called, contract names or not (sections.length >= 2). SA-26-1
 *     (round 13) records why the second disjunct is stated here: every
 *     pre-existing titled-branch fixture keeps a contract heading first, so the
 *     first disjunct always decided and the second was never exercised - a
 *     mutation raising it to ">= 3" left the whole suite green while a
 *     gate-refused titled document with two non-contract "## " headings was
 *     RECORDED (31 gate causes on both sides). The disjunct is deliberate: a
 *     refused briefing whose headings were rewritten out of the contract's
 *     vocabulary is still the run's document, and the gates' verdict on it
 *     governs the record.
 *
 * The clause is what stops the guard ruling on the run's other Markdown - a
 * README, a note, a state dump - and refusing a correct run for it, and it is
 * what keeps a briefing READABLE after a refusal about the section contract took
 * whole sections away: the title, and the sections that are still there, are
 * what identify the document.
 *
 * F14-3: the shared title reader (lib/sections.mjs titleHeading) normalises up
 * to three columns of indentation and answers null beyond them - four or more
 * columns is CommonMark's indented code block - so a refused document whose
 * title sits in four columns was not identified as a briefing at all, the guard
 * read nothing, and the run was RECORDED while gateVerdict() refused it for
 * exactly that indentation (indented-structure). The gate refusal is what
 * decides whether the guard may be blind: the document the gates rule on is the
 * document the guard must rule on too, so a title line in four or more columns
 * is still this document's title to the guard, and the whole verdict on the
 * document then governs the record. The guard therefore asks
 * titleHeadingBeyondColumns() - the SAME prefix normalisation as the shared
 * reader, no column bound - so the tolerance begins at the first column the
 * bounded reader drops and does not end. A document with no title at all is
 * decided by the second expression below, not here.
 */
function isBriefingDocument(text) {
  const sections = [];
  let title = false;
  for (const line of contentLines(text)) {
    // THE title reader (lib/sections.mjs titleHeadingBeyondColumns), the SAME
    // prefix normalisation the shared titleHeading() uses - a UTF-8 BOM, the
    // ECMAScript white-space set and indentation, with the >3-column bound
    // removed - so a title the shared bounded reader answers null for, this one
    // still reads. The private /^#\s+\S/ test V1 replaced saw only a
    // column-zero title, and the private leadingColumns()/titleIndentedBeyondReader()
    // pair F14-3 added could not see past a BOM or an NBSP at all; both are
    // gone, and one shared reader answers for every prefix and every depth.
    // The title and the sections are read from the SAME line independently: the
    // title line is the only line that can set the flag, and every line but it
    // (an H1 is not a section) is offered to the section reader. F14-3: the two
    // readings must not be alternatives of one another - with the section half
    // behind an else, a title line skipped the section reader for that line and
    // the branch below never ran again, so an indented-title document collected
    // no section at all and the guard saw no briefing while gateVerdict()
    // refused the document.
    if (titleHeadingBeyondColumns(line) !== null) {
      title = true;
      continue;
    }
    {
      // THE section reader (lib/sections.mjs readHeading) and nothing private.
      // The private /^##\s+\S/ test this replaced saw only a column-zero "##",
      // so a refused briefing whose sections sat behind two columns of
      // indentation was not seen as a briefing at all: the guard read nothing,
      // the run was RECORDED (exit 0, state changed) while render-html refused
      // the very same document (F13-2). It also had to be told apart from the
      // shared reader by hand, and a "###" heading enters the count here
      // exactly as the gates read it.
      const heading = readHeading(line) || readHeading(strippedLine(line));
      if (heading && heading.level === 2) sections.push(heading.text);
    }
  }
  // A contract section name, or the shape of a document that meant to be a
  // briefing but wrote its headings wrongly: either way this is the run's
  // document and the gates' verdict on it governs the record.
  const contractSections = sections.filter((text) =>
    CONTRACT_SECTION_NAMES.has(text.split('/')[0].trim().toLowerCase())).length;
  // With no title at all the section half is the only evidence there is, so it
  // must be a whole briefing and not a single stray heading. F-23-1:
  // contractSections counts only the RECOGNISED contract section names, so a
  // refused briefing whose H1 is gone AND whose headings have been rewritten out
  // of the contract's vocabulary carries zero of them while still being the run's
  // document: the guard read nothing and the run was RECORDED (measured: a
  // gate-refused document with its H1 removed and its seven headings renamed to
  // prose - 29 gate causes - exited 0 and advanced lastBriefingDate; the same
  // document WITH its H1 exited 2). The reading is therefore STRUCTURAL now: the
  // section headings are counted, whatever they are called, and a title-less
  // document that carries at least as many section headings as a briefing has
  // contract sections is read. Every recognised name is a section heading, so
  // A_BRIEFING_SECTION_COUNT >= 3 subsumes the recognised-name test it replaces
  // and cannot lose a document that test caught - which is why the count is
  // A_BRIEFING_SECTION_COUNT and not "the seven sections": two of the 31
  // delivered briefings build a contract section from TWO "## " lines, so a
  // seven-heading floor would read only 29 of them once their H1 is gone (both
  // still carry 7 RECOGNISED names, so the old test kept them). Measured:
  // .hardening/fix-round-9-impl/measure-price.out.
  //
  // THE PRICE, measured and accepted (see .hardening/batches/fix-round-9-report.md
  // for the tables): the discrimination the recognised-name count bought was
  // never "off a README" - a README with three "## " headings and no H1 satisfied
  // no rule before this change either; it was recorded because gateVerdict()
  // REFUSES it (11 causes, measured), which is exactly the fail-open shape. Any
  // title-less document with three or more section headings is now read, and if
  // the gates refuse it the run is refused with it. That is the contract's own
  // preference - a refused document must not be published - and it is bounded:
  // the widest stray Markdown that stays recorded is one with two section
  // headings. The narrowest alternative (this test AND the briefing's own
  // metadata line) was measured (rule B) and is not narrower in effect: none of
  // the eight stray shapes carries a metadata line, so B refuses exactly the
  // documents A refuses while adding one more field a briefing must lose before
  // the guard goes blind again.
  if (!title) return sections.length >= A_BRIEFING_SECTION_COUNT;
  return contractSections >= 1 || sections.length >= 2;
}

/**
 * The fewest "## " section headings a TITLE-LESS document must carry before this
 * guard reads it as a briefing. The number is 3 for two reasons that were
 * MEASURED, not chosen:
 *
 *   * it must be no LARGER than the old recognised-name floor of 3, or the
 *     structural test would stop subsuming it and could lose a document the old
 *     test caught. The floor of 7 (the contract's seven sections) does exactly
 *     that: two of the 31 delivered briefings build a contract section from two
 *     "## " lines and so carry SIX, and a refused run document of that shape was
 *     RECORDED (exit 0, state advanced) with its H1 removed - measured with
 *     .hardening/fix-round-9-impl/probe-a7-corpus.mjs, which gives exit 0 for
 *     2026-10-04 and 2026-10-06 and exit 2 for a seven-heading one.
 *   * the old test only ever read a title-less document that showed THREE
 *     recognised names, so three headings is the smallest count that keeps a
 *     document with three unrecognised headings - the F-23-1 case - inside the
 *     guard's reach.
 */
const A_BRIEFING_SECTION_COUNT = 3;

/** The contract's section names, lower-cased: the seven sections, either half. */
const CONTRACT_SECTION_NAMES = new Set([
  'top stories', '今日要闻', 'global', 'china', '中国', 'watchlist', '持续关注', '观察',
  'market snapshot', '市场快照', 'coverage note', '覆盖说明', 'sources', '来源',
]);

/**
 * The date a document's own contract name carries, or null: "briefing-2026-09-10.md"
 * -> "2026-09-10", "notes.md" -> null. The name is the only clue a directory
 * offers about which run wrote a briefing, and it is what tells this run's
 * document from the delivered history beside it.
 */
const DATED_BRIEFING_NAME = /^briefing-(\d{4}-\d{2}-\d{2})\.[mM][dD]$/;

/**
 * Whether a path names a regular file once a symbolic link is followed. A
 * link's own Dirent reports neither isFile() nor isDirectory(), so testing the
 * Dirent skipped every link while readFileSync() - which is how the run's own
 * document is read at the contract name - follows one. F14-5: one target with
 * one content must not have two answers by name.
 */
function isReadableFile(path) {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/**
 * Whether a path names a directory once a symbolic link is followed: THE same
 * link-following test as isReadableFile(), for the other half of the walk. A
 * link's own Dirent reports isDirectory() false even when it points at a
 * directory, so a Dirent test made the walk link-opaque for directories while
 * readsAsBriefing() followed file links - one target, two answers by how it was
 * reached (N1). A broken link resolves to nothing and is skipped.
 */
function isReadableDirectory(path) {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Whether one RESOLVED path is a run own directory, or lies inside one: the
 * containment test the walk (R1) applies before it descends into a directory.
 *
 * THE COMPARISON IS ON A PATH BOUNDARY, NEVER A BARE STRING PREFIX. "<run>/out-evil"
 * starts with the string "<run>/out" without being inside that directory, so a
 * bare startsWith(ownRoot) treats a SIBLING that merely shares the prefix as one
 * of the run's own directories and lets the foreign verdict it holds leak in
 * (C-PREFIX). Appending the separator is what makes the boundary explicit; a
 * root that already ends in one is used as it is.
 *
 * Both sides are realpaths by the time this is called, so the test is between
 * the trees themselves and not between the names they were reached by: $OUT may
 * itself be a symbolic link, and a link may reach an own directory by a path
 * that shares no textual prefix with the name the run knows it by.
 */
function insideOwnRoots(real, ownRoots) {
  for (const root of ownRoots) {
    if (real === root) return true;
    if (real.startsWith(root.endsWith(sep) ? root : root + sep)) return true;
  }
  return false;
}

/**
 * The line with its leading indentation, any UTF-8 BOM and its trailing
 * whitespace removed: what the SECTION reader sees when the line is one the
 * gates refuse as an indented structure. A tab or up to three columns is the
 * heading it was meant to be (readHeading() reads it at that depth already);
 * four or more is CommonMark indented code block, which the gates refuse by
 * name and which the guard must still read as the section it names (F14-3).
 */
function strippedLine(line) {
  return String(line).replace(/^\uFEFF+/, '').replace(/^[ \t]+/, '');
}

/** The date one file name carries, or null when the name is not a contract briefing name. */
function dateInName(name) {
  const m = DATED_BRIEFING_NAME.exec(name);
  return m ? m[1] : null;
}

/**
 * Whether a document a path names is a briefing this guard may rule on.
 *
 * THE file-type test comes first, exactly as the fallback's own scan applies it.
 * readFileSync() on a FIFO blocks in open() until a writer appears - forever, on
 * a run whose document is a leftover pipe - so a probe that read every candidate
 * by name wedged the documented Step-6 chain (A5). A pipe, a socket and a
 * directory are not regular files and are not documents this guard can rule on;
 * a symbolic link is followed to the target the read would have read.
 */
function readsAsBriefing(path) {
  if (!isReadableFile(path)) return false;
  try {
    return isBriefingDocument(readFileSync(path, 'utf8'));
  } catch (err) {
    // D-6: the file-type test above already proved this is a REGULAR file, so a
    // read that fails for any reason but "the file is gone" is a file the guard
    // cannot see INTO - EACCES on a refused document, for one. Skipping it let a
    // chmod 000 escape a refusal the identical bytes carry when readable: the
    // guard cannot tell whether such a document is refused, so it must RULE on
    // it rather than pass it. Fail closed - return true, and the caller reaches
    // its own existing "cannot read the briefing ... Nothing was written" path
    // and exits 2. ENOENT still returns false: a name that vanished between the
    // type test and the read is not a document this walk found. A pipe, socket
    // or directory never reaches here at all, because the type test is first.
    if (err && err.code !== 'ENOENT') return true;
    return false;
  }
}

/**
 * One directory's own briefing documents, at its own level, or at any depth the
 * caller asked for (options.maxDepth): the own-name probe and the fallback both
 * pass ANY_DEPTH, because the run may have moved or renamed its document into a
 * subdirectory of one of its own directories (F14-1, D2, A6).
 *
 * DELIVERED HISTORY IS NOT RULED ON HERE. A document that already existed when
 * this update started was not written by this run: it is an earlier run's
 * delivered briefing sitting in the output directory, and a run never inherits
 * the verdict of its history (reference/output-contract.md, "Refusals stop the
 * record and the artifact"). Reading it made a clean run with no document of its
 * own exit 2 naming the earlier briefing-2026-09-10.md beside it (F13-1).
 *
 * THE scope is a DATE, not a list of names. A dated name is read when it carries
 * this run's own date (briefing-<--date>.md), or the date the state records as
 * already delivered (lastBriefingDate, the immediately preceding run's
 * document), or any date ON OR AFTER that delivered date (F14-2/ADJ-V1: nothing
 * in the state accounts for a delivery there, so the document cannot be
 * delivered history and must be this run's own). DATE FLOOR: a dated name
 * strictly BEFORE lastBriefingDate is delivered history an earlier run the state
 * already records wrote, so this run never inherits its verdict (F13-1); the
 * floor is the whole reason a clean run sitting beside refused history records.
 * When the state records no delivery at all - a first run, or a v1 state - no
 * date is accounted for as history, so every dated name is read.
 *
 * The run's own date still keeps the run's own refused document caught when
 * the caller shifted --date past its name (F11-3), and the delivered date rules
 * on the preceding run's document beside it (F11-3 leg 4).
 *
 * The name and the state are what decide it, so no file time is consulted: the
 * run start mark, the document and the state share one mtime on this host, to
 * the millisecond, so there is nothing there to compare.
 *
 * A name carrying no date at all is still read: the "renamed the briefing
 * beside the items file" shape (F11-3) gives no date to scope it by, and the
 * shape test below is what keeps the guard off a README or a note.
 */
/**
 * F-3 (fix round 4): the run's OWN NAME existed as a directory entry and could
 * not be resolved. Raised by the own-name pass and turned into the D-6 refusal
 * at the guard's call site. It carries the path and the underlying cause so the
 * diagnostic can name both.
 */
class UnsearchableRunDocumentError extends Error {
  constructor(path, cause) {
    super('the run document ' + path + ' exists as a directory entry but cannot be resolved ('
      + String((cause && cause.message) || cause) + ')');
    this.name = 'UnsearchableRunDocumentError';
    this.path = path;
    this.cause = cause;
  }
}

function briefingsAt(dir, runDate, deliveredDate, options = {}) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    // F-2 [REVERSAL, recorded on purpose]. The last round failed CLOSED here and
    // refused the whole run when a directory could not be listed. That fix is
    // reversed: an unreadable directory does NOT, by itself, stop a run, and
    // this walk steps over it exactly as it did before that round.
    //
    // The fail-open the last round closed needs an unreadable directory that
    // ALSO holds a refused run-date document - exotic, and a shape whose only
    // consequence is that the run RECORDS a document the gates refuse. The
    // fail-close, by contrast, kills a HEALTHY documented run in a plausible
    // environment: a chmod-000 scratch directory, a root-owned directory left by
    // an unpacking tool, or any stale tree inside $OUT made the documented Step-6
    // chain exit 2 with no escape hatch. Blast radius decides it, and that is
    // exactly the error class the containment ruling exists to prevent - a run
    // that cannot complete because of something outside the run's own output.
    //
    // The boundary is now STATED rather than omitted, and it is NARROWER than
    // "a directory the guard cannot list is not ruled on": reference/output-
    // contract.md says the walk cannot ENUMERATE such a directory, so the
    // by-name sibling candidates it would add are never candidates - but a
    // document under THIS run's own name in the parent of an own directory is
    // still read, by name and without listing anything, so the run is refused
    // whether or not the guard could list it (measured: a run-name document in
    // a 0400 parent exits 2; F-21-4/F-21-5 sweep). An unreadable FILE still
    // refuses:
    // readsAsBriefing() carries that arm (D-6), and the two shapes are not the
    // same - a file at a name the guard already resolved is evidence in hand,
    // while a directory it cannot list is a region it never reached.
    //
    // ENOENT is the same case it always was: a directory that vanished between
    // the type test and the listing, or an own directory never created, is not a
    // document this walk found.
    return [];
  }
  const maxDepth = options.maxDepth === undefined ? 0 : options.maxDepth;
  const dateFloor = options.dateFloor === undefined ? null : options.dateFloor;
  // The run's own directories as RESOLVED real paths (R1), computed once by the
  // caller and shared by every level of this walk. Null means "no containment
  // rule" and is only what a caller that did not pass one gets; briefingCandidates()
  // always passes it.
  const ownRoots = options.ownRoots === undefined ? null : options.ownRoots;
  // The real paths of the directories this walk has already descended into,
  // shared by the whole recursion. It is what keeps following directory links
  // FINITE: a link back to an ancestor, or two entries naming one target,
  // resolves to a path already in the set and is not entered a second time (N1).
  // readdirSync() on a directory link would otherwise recurse without bound and
  // overflow the stack. The first directory is registered here, so a link to it
  // is caught on the first revisit.
  const visited = options.visited === undefined ? new Set() : options.visited;
  try {
    visited.add(realpathSync(dir));
  } catch {
    // A directory this walk cannot resolve is still walked once: it was reached
    // by a path readdirSync() could open, and refusing to enter it would skip a
    // document the run may have moved there. Only revisits need the real path.
  }
  const found = [];
  for (const entry of entries) {
    // The contract's own hidden run artifact is never the run's briefing:
    // "$OUT/.run-report.md" is the run's process reporting, "never a
    // deliverable". Any other hidden Markdown document IS read when its content
    // is briefing-shaped: a refused briefing renamed ".notes.md" or
    // ".briefing-<date>.md" is the same document, and skipping every hidden name
    // let the whole refusal be escaped by a rename (F13-3).
    const full = join(dir, entry.name);
    // A subdirectory is entered only for the run's OWN name, and the own-name
    // pass reads a document by its path (readsAsBriefing follows a link), so a
    // directory of delivered history contributes nothing here.
    //
    // N1: THE directory test follows a symbolic link, exactly as the file test
    // below does. entry.isDirectory() is false on a link's own Dirent even when
    // the link points at a directory, so the walk was link-transparent for a
    // FILE and link-opaque for a DIRECTORY: a refused document the run moved
    // under a directory link inside one of its own directories was never read
    // and the run was RECORDED. isReadableDirectory() is the same link-following
    // test the file half uses (isReadableFile), so one target has one answer
    // however it is reached. The visited set is what keeps that test finite.
    if (maxDepth > 0 && isReadableDirectory(full)) {
      let real = null;
      try {
        real = realpathSync(full);
      } catch {
        real = null;
      }
      // A directory already descended into - a link back to an ancestor, or a
      // second name for one target - is not entered again. A path this walk
      // cannot resolve is entered under its own name, which realpathSync() only
      // fails to answer for a link whose target is gone; the recursion still
      // terminates there because readdirSync() on it throws.
      if (real !== null) {
        if (visited.has(real)) continue;
        visited.add(real);
      }
      // R1, THE CONTAINMENT RULING. A directory symbolic link is followed ONLY
      // while its resolved target stays INSIDE one of the run's own directories;
      // a link that leaves them is NOT entered. The guard owns the run's own
      // directories and nothing else, and following an outbound link let it rule
      // on - and INHERIT THE VERDICT OF - directories it does not own, delivered
      // history above all. That is the F12-1 Critical shape the contract forbids
      // ("The run's output directory's parent, and every sibling of that parent,
      // can never supply the run's own document"; "A directory's other documents
      // are never ruled on"), and the shape the date floor exists to prevent, so
      // this boundary is the intended scope of the walk rather than an omission.
      //
      // IN-ROOT BEHAVIOUR IS UNCHANGED, and the visited set above is still what
      // keeps the walk finite: a real subdirectory resolves inside and is still
      // entered, a link whose target is another own directory is inside and IS
      // entered, and a link that stays inside the own tree can still cycle (a
      // link to an own ancestor, two own entries naming one target). The
      // TOP-LEVEL directory passed to this function is an own directory and is
      // always walked - this test only guards the descent. $OUT may itself be a
      // symbolic link, and both sides of this comparison are realpaths, so it is
      // compared as the tree it is. A path the walk cannot resolve (real ===
      // null) keeps its old behaviour and is entered under its own name; the
      // recursion still terminates there because readdirSync() on it throws.
      //
      // THE TEST IS ON A PATH BOUNDARY (insideOwnRoots), never a bare
      // startsWith(ownRoot): a sibling directory whose path merely shares a
      // prefix with an own directory would otherwise read as inside it.
      if (ownRoots !== null && real !== null && !insideOwnRoots(real, ownRoots)) continue;
      // dateFloor travels down with the walk: the floor is a property of the
      // state, not of one directory's level, and dropping it here made a
      // subdirectory the one place delivered history before the floor was ruled
      // on again (clause 3, F13-1). The visited set travels with it for the same
      // reason: the cycle is a property of the tree, not of one level.
      //
      // ownRoots TRAVELS WITH THEM INTO THE RECURSIVE CALL, and it must. Leaving
      // it out enforces containment at DEPTH 1 ONLY, so a second hop inside the
      // own tree - $OUT/in -> $OUT/inner, then $OUT/inner/out -> a foreign tree -
      // is entered and restores exactly the escape this check exists to close
      // (C-2D, C-3D). Every DIRECT $OUT link still passes with that bug, so a
      // green suite alone does not catch it.
      for (const below of briefingsAt(full, runDate, deliveredDate, { maxDepth: maxDepth - 1, dateFloor, visited, ownRoots, ownName: options.ownName })) {
        found.push(below);
      }
      continue;
    }
    // THE link test, not the Dirent's: statSync() follows a symbolic link to the
    // file behind it, exactly as readFileSync() does when the own-name probe
    // reads the same target, so one target has one answer however it is named
    // (F14-5). A broken link resolves to no file and is still skipped.
    if (!BRIEFING_DOC.test(entry.name) || entry.name === '.run-report.md') continue;
    // F-3 (fix round 4): THE RUN'S OWN NAME, one step earlier than the D-6 catch
    // in readsAsBriefing(). A directory that is LISTABLE but not SEARCHABLE
    // (read without execute, mode 0400) reports its child names while a stat of
    // any child fails EACCES - so this entry was skipped here, before the D-6
    // fail-closed catch inside readsAsBriefing() could see it, and the run
    // RECORDED a run-name document the guard could not read. The contract's D-6
    // sentence says a document resolved by name that could not be read is
    // refused, never skipped, and this is that document: the listing RESOLVED it
    // by name.
    //
    // THE SCOPE IS THE RUN'S OWN NAME AND NOTHING ELSE. This fires only in the
    // pass whose whole job is the run's own name (options.ownName, passed by
    // briefingCandidates()'s first pass), only for the basename
    // DATED_BRIEFING_NAME defines for this run - the literal lowercase
    // "briefing-" prefix and the run date as written, with the extension's case
    // free (F-22-1) - and only when the entry cannot be resolved for a
    // permission reason. It is deliberately NOT generalised to every candidate:
    // the previous round REVERSED a fail-close over a directory the walk cannot
    // read precisely because it hard-stopped healthy runs, and that reversal
    // stands - a run must not be refused because some OTHER directory or file is
    // unreadable. A general candidate that cannot be read is still stepped over.
    // F-21-4 (fix round 5): the run's own name is matched through the guard's own
    // predicate, not a literal lowercase string. BRIEFING_DOC is /\.md$/i and the
    // contract states that the extension's case does not matter, so the literal
    // comparison made briefing-<runDate>.MD a document the arm never saw: measured
    // in a listable but unsearchable directory, .MD exited 0 and RECORDED while
    // .md refused. Both spellings now take the same branch.
    if (options.ownName && isRunDocumentName(entry.name, runDate)) {
      let unreadableCause = null;
      try {
        statSync(full);
      } catch (err) {
        // A broken link resolves to nothing and is not evidence about a
        // document; ENOENT is not a permission failure.
        if (err && (err.code === 'EACCES' || err.code === 'EPERM')) unreadableCause = err;
      }
      if (unreadableCause) throw new UnsearchableRunDocumentError(full, unreadableCause);
    }
    if (!isReadableFile(full)) continue;
    // THE scope is a DATE, never a fixed pair of names: F14-2 and ADJ-V1 are
    // exactly the documents neither of the two old names admitted. dateFloor is
    // the state's lastBriefingDate, and a dated name is read when it carries
    // this run's own date (briefing-<--date>.md), the delivered date
    // (briefing-<lastBriefingDate>.md, the immediately preceding run's
    // document), or ANY DATE ON OR AFTER the delivered date: nothing in the
    // state accounts for a delivery there, so the document cannot be delivered
    // history and must be this run's own. Only a date strictly BEFORE the floor
    // - history the state already records - is left unread, which is what keeps
    // refused history from vetoing a clean run (F13-1). dateFloor null means the
    // state records no delivery at all, so no date is accounted for as history
    // and every dated name is this run's own. A name carrying no date cannot be
    // told from the run's own by date, so it is read; the shape test below is
    // what keeps the guard off a README or a note.
    const named = dateInName(entry.name);
    if (named !== null && named !== runDate && named !== deliveredDate
        && dateFloor !== null && named < dateFloor) continue;
    if (readsAsBriefing(full)) found.push(full);
  }
  return found.sort();
}

/**
 * Whether a file name IS the contract's own name for THIS run: the one document
 * whose unreadability the F-3 arm below must fail closed on. It is answered by
 * DATED_BRIEFING_NAME itself, so this predicate and the general candidate path
 * cannot disagree about which names are run documents.
 *
 * F-21-4 (fix round 5) - THE EXTENSION'S CASE. The run's-own-name arm used to
 * compare entry.name to the literal 'briefing-' + runDate + '.md', so a refused
 * briefing-<runDate>.MD in a LISTABLE but unsearchable directory was stepped
 * over by the F-3 arm below while the same document spelled .md was refused.
 * The extension is now free, as BRIEFING_DOC's /\.md$/i and the contract's
 * "the extension's case does not matter" both say.
 *
 * F-22-1 (fix round 6) - THE REST OF THE NAME IS NOT. Round 5 implemented the
 * extension fix by lower-casing the WHOLE stem, which made the arm fire for
 * names DATED_BRIEFING_NAME never matches: MEASURED, a refused
 * "Briefing-2026-10-12.md" in a listable but unsearchable directory then exited
 * 2 and REFUSED the run, where 6cf414a RECORDED it (exit 0, lastBriefingDate
 * 2026-10-12) - a region outside the run refused a healthy run, which the
 * contract forbids ("a healthy run is never refused for a region outside it").
 * DATED_BRIEFING_NAME is /^briefing-(\d{4}-\d{2}-\d{2})\.[mM][dD]$/: a
 * CASE-SENSITIVE lowercase prefix and date, a case-insensitive extension. The
 * matcher is applied as written and only the captured date is compared, so
 * "Briefing-", "BRIEFING-" and a date that is not this run's are all Not Run
 * Documents, exactly as the walk above reads them, while .md and .MD both are.
 */
function isRunDocumentName(name, runDate) {
  const m = DATED_BRIEFING_NAME.exec(name);
  return m !== null && m[1] === runDate;
}

/**
 * Every name DATED_BRIEFING_NAME accepts FOR ONE RUN DATE, derived from the
 * pattern's SOURCE rather than restated beside it (F32-1).
 *
 * WHY A WALK AND NOT THE EXTENSION'S CLASSES. Round 20 read only the
 * single-character classes its extension happened to write, so the derivation
 * was complete for '[mM][dD]' and silently SHORT for every other accepted
 * shape (F33-C, measured): with '\\.md$' it yielded ZERO names and the guard
 * threw; with '\\.mdx?$' it yielded the four '.md' spellings while the
 * compiled pattern also accepted '.mdx'; a case-tolerant stem had the same
 * shape. The candidates are what the by-name arm is allowed to READ, so a short
 * derivation is a silent fail-open the moment somebody edits the pattern.
 *
 * This walks the SOURCE as a regex: literals, character classes (with ranges,
 * escapes and the d/w/s shorthands), '.', groups and the '|' alternation inside
 * them, and the ?, *, +, {n}, {n,m} and {n,} quantifiers. The date group is
 * recognised by its source spelling, the 19 code points
 * '(\\d{4}-\\d{2}-\\d{2})', and stands for the run date itself; every other
 * construct is expanded and the alternatives are composed in order. Case
 * variation is carried where the pattern EXPRESSES it: a class alternative in
 * the stem enumerates the spellings the class itself names ('[bB]riefing-' ->
 * 'briefing-' and 'Briefing-'), and the 'i' flag resolves the derivation to the
 * ENGINE'S OWN CASE CLOSURE of every character in the names it produced (F33-D,
 * F36-1 - see caseClassTable()).
 *
 * A QUANTIFIER IS A UNION OF COUNTS, NEVER A CONCATENATION OF THEM (F33-D).
 * '?', '{0,1}', '{1,2}' and every other bounded quantifier stand for ONE
 * SPELLING PER COUNT they allow, so the value of a quantified atom is the union
 * of the branches for each count in its range. Round 21 read the counts as a
 * chain to concatenate: a zero term contributed nothing and the
 * max-minus-min-plus-one term ADDED copies instead of selecting among them, so
 * '.mdx?$' derived 4 names where the compiled pattern accepts 8 and the arm
 * silently stopped probing 'briefing-<date>.md' at all. That is round 20's
 * failure mode reproduced inside the code written to remove it, so the rule is
 * absolute: THE NAME SET IS EXACTLY WHAT THE COMPILED PATTERN ACCEPTS, OR THE
 * WALK THROWS. A short list is never an answer, and the self-check at the end
 * filters the result through the COMPILED pattern, which is the only authority
 * on what it accepts.
 *
 * FROM ROUND 23 THE WALK IS SAFE BY CONSTRUCTION, NOT EXACT BY ENDEAVOUR. It
 * fully understands an EXPLICIT ALLOWLIST of constructs and throws a NAMED
 * BriefingNameDerivationError for EVERYTHING ELSE, so a construct nobody has
 * modelled cannot be reached without a throw:
 *
 *   ALLOWLIST  literals; character classes with ranges whose two endpoints are
 *              single characters ('[mM]', '[a-c]') and the 'd' 'w' 's'
 *              shorthands as members or as a single-character endpoint;
 *              '(?:...)' and capturing groups with '|' alternation; the
 *              quantifiers '?' '*' '+' '{n}' '{n,}' '{n,m}'; the FLAGS 'i' and
 *              'd' AND NO OTHER FLAG (round 24, F36-2); '\xHH' and '\uHHHH';
 *              and a control escape FOLLOWED BY A LETTER ('\cJ').
 *   EVERYTHING ELSE THROWS, in particular: the NEGATED shorthands '\D' '\W'
 *              '\S' and their class forms '\[\D]' (their member sets are the
 *              complement of a huge class, so no finite enumeration IS the
 *              accepted set - reading them as the letters D/W/S returned TWO
 *              names where the compiled pattern accepts 28); a bare '\c' not
 *              followed by a letter; EVERY flag except 'i' and 'd'; a flag that
 *              appears TWICE ('ii'), which a real RegExp.prototype.flags cannot
 *              spell but a shadowed one can; a literal
 *              line terminator in the source; backreferences; named groups;
 *              lookaround; '\p' and '\P'; and any escape this walk does not
 *              model. The default is THROW. 'Treat the unrecognised construct as
 *              a literal' is exactly the reading that produced the short lists
 *              this round removes, so it is not the fallback any more.
 *
 * THE FLAG GUARD IS AN ALLOWLIST, AND THAT IS A FIX (round 24, F36-2). Round 23
 * wrote it as a DENYLIST '/[mxsv]/' and it had already dropped 'u', so 'u' was
 * silently ACCEPTED while appearing on neither the allowlist above nor the
 * refusal list - the exact failure a denylist permits, and a live fail-open:
 * under '/iu' the walk returned a short list because the long s U+017F is
 * reachable only under 'u'. The guard now iterates the flag string and refuses
 * every flag that is not exactly 'i' or 'd', so a flag can only be accepted by
 * being named; 'g' and 'y' keep their own STATEFUL diagnostic, which is a
 * different reason (the derivation does not know what lastIndex would be).
 *
 * THE 'i' FLAG'S CASE CLOSURE IS ENGINE-EXACT, NOT MODELLED (round 24, F36-1).
 * Round 23 closed a character's case class over the fixed three slots
 * {ch, ch.toUpperCase(), ch.toLowerCase()}. That is NOT V8's non-unicode
 * Canonicalize, and it was wrong in BOTH directions. Too NARROW: round 24
 * measured 75 ordered BMP pairs the engine folds and the three slots miss - the
 * micro sign U+00B5 and the mu family, the final sigma U+03C2, the title-case
 * digraph families, the Greek symbol variants and the Cyrillic U+1C80 range. Too
 * WIDE: the engine does NOT fold the dotless i U+0131 to 'I' or the long s U+017F
 * to 'S', while toUpperCase does (round 24 re-measured 2 such ordered pairs INSIDE
 * THE CASE_KEY-BUCKET SCAN; over the whole BMP the same three-slot model
 * over-reaches on 34 ordered pairs, the extra 32 being the U+1F88..U+1FAF and
 * U+1FBC/U+1FCC/U+1FFC title-case families and (U+03F4,U+03B8), (U+1E9E,U+00DF),
 * (U+2126,U+03C9), (U+212A,U+006B), (U+212B,U+00E5)). The Kelvin sign U+212A is
 * NOT one of the toUpperCase cases: toUpperCase(U+212A) is U+212A, and the engine
 * does not fold it to 'K' either - the OLD three-slot model over-reached on it
 * through its toLowerCase slot, which is 'k' U+006B. Neither direction is
 * acceptable, so the walk no longer computes the closure at all. It takes a
 * candidate SUPERSET from the CANONICAL KEY - the upper case of the character
 * when that is ONE code unit, the character itself otherwise - and ATTESTs every
 * candidate at the ENGINE with the same class form the walk compiles,
 * '/^(?:[<ch>])$/i'. The key over-groups but never under-groups - the genuine
 * same-key over-groups are U+0131 (key U+0049) and U+017F (key U+0053), while
 * U+212A's key is U+212A itself and NOT 'K''s U+004B - so attesting each member of
 * a key's own group against the engine trims the class EXACTLY: round 24 measured
 * 1144 colliding BMP groups and
 * 2400 ordered pairs, with 0 divergences in either direction and a relation that
 * is symmetric and transitive on every group. The attestation is memoised ONCE
 * per process by caseClassTable().
 *
 * WHAT THE WALK STILL MODELS, AND EACH MEASURED BOUNDARY (round 24): the member
 * sets of '\d' '\w' '\s' are enumerated constants, measured EXACT against the
 * compiled pattern over the whole BMP by sweep 36 (10/63/25, no engine-only and
 * no walk-only member); '\xHH' and '\uHHHH' are read as the code point they
 * spell (measured exact for every spelling); '\c<letter>' is read by its own
 * 'letter % 32' formula (measured exact for all 52 letters); and the 'd' flag is
 * accepted because it changes only what exec() REPORTS, not the language (0
 * acceptance differences over 176 measured triples). The one remaining DOMAIN
 * boundary is the case table's: it is built over the BMP, because the unit this
 * walk composes names out of is the UTF-16 code unit and no astral code point can
 * join a BMP class. Astral case folding is NOT modelled and is not newly modelled
 * here: under the non-unicode 'i' flag - the only case flag the guard admits - the
 * engine does not fold astral letters either.
 *
 * The allowlist is what .hardening/verify-d76c04d/REPORT.md and
 * .hardening/adversarial/sweep35/REPORT.md together CONFIRM the walk understood
 * at d76c04d: every shape either report measured EXACT stays inside it, and every
 * shape either report measured SHORT is outside it and now throws. A pattern
 * whose source a reader cannot classify against that list is a pattern this walk
 * refuses by name rather than answering.
 *
 * DECISION ON THE 'm' FLAG - REJECT IT, and the reason is that no finite answer
 * exists. The guard above is an ALLOWLIST: 'i' and 'd' are the only flags it
 * carries, and 'm' is refused by name along with 'u', 'v', 's', 'x', 'g' and 'y'
 * (round 24, F36-2 - the round-23 denylist had already let 'u' through, so the
 * reading is inverted now). Round 23 ACCEPTED 'm' (and 'v') while the self-check
 * below rebuilt the pattern with 'i' alone - so the walk, the self-check and the
 * compiled pattern could DISAGREE about a trailing line terminator (F35-2).
 * Modelling multi-line would not have closed that: with 'm' the '$' anchor
 * matches before ANY line terminator, so the accepted language has an INFINITE
 * closure ('<name>' + '\n' repeated), which no finite candidate list can equal.
 * Refusing is therefore the only non-truncating reading, and it is checked
 * before parsing, so it cannot be forgotten at a second call site.
 *
 * DECISION ON A LITERAL LINE TERMINATOR IN THE SOURCE - REFUSE IT, and say
 * which siblings a reader may still use. A pattern may carry a real '\n'
 * between its own delimiters, where the character is a required member of every
 * name the pattern accepts (F35-3: the compiled pattern accepts the name followed
 * by a newline while the walk returned only the names without one); that is not a
 * spelling, and a name carrying a line terminator is not a file this arm may
 * probe. The SUPPORTED spellings are the ESCAPES: '\n' '\r' and '\cJ'/L'\cM'
 * are read as their code point, and by a model of the named files this arm may
 * probe they are out of reach, so where their reading leaves the derived set
 * empty the walk says so ('no spelling was derived') instead of returning a
 * short list. Class members are not touched: '\d' '\w' '\s' contain line
 * terminators by definition and are part of the allowlist.
 *
 * THE BOUNDARY OF THE EXACTNESS CLAIM, stated so that nobody has to infer it:
 * over the DOMAIN OF NAMES THE ARM MAY PROBE - strings with no line terminator -
 * the derived set EQUALS the language the compiled pattern accepts, and there is
 * NO proper-subset residual inside that domain. Round 23 declared one here: that
 * a '$' without 'm' also matches before a FINAL line terminator, making the
 * derived set a proper subset. Round 24 measured that claim FALSE for LF, CR,
 * U+2028 and U+2029 - it is Python/Perl behaviour, and in ECMAScript a '$' without
 * 'm' matches ONLY at end of input. A name that ends in a line terminator is not a
 * name this arm may probe, so the walk neither returns one nor throws for one;
 * that is a property of the DOMAIN, not a short derived set within it. A line
 * terminator in the PATTERN SOURCE is a different statement: it is refused
 * outright, as the paragraph above says.
 *
 * MEASURED (round 22; .hardening/fix-round-22/deriv-probe.mjs, with the
 * COMPILED pattern as the oracle): the shipped pattern -> exactly the 4
 * spellings; '\.mdx?$' -> 8; '?', '{0,1}', '{1,2}', '{0,2}', '{2,3}', '{2,4}'
 * and '{2}' -> the union of their counts; a quantified group, an alternation
 * and an alternation behind a quantifier -> their unions; a class range and the
 * d/w/s shorthands -> their members; '[mMdD][dD]' and '[mM][dD][xX]' -> 8;
 * '\.md$' -> 1; a case-tolerant stem -> 8; the 'i' flag -> the case closure of
 * every spelling (1024 for the shipped shape); '\.md*$', '.*', a lookaround, a
 * top-level '|', an octal escape and a second date group -> their own named
 * diagnostics.
 */

/** Every alternative the d/w/s shorthands stand for, as one-character strings. */
const REGEX_SHORTHAND = Object.freeze({
  d: [...'0123456789'],
  w: [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_'],
  s: ['\t', '\n', '\u000B', '\u000C', '\r', ' ', '\u00A0', '\u1680', '\u2000', '\u2001',
    '\u2002', '\u2003', '\u2004', '\u2005', '\u2006', '\u2007', '\u2008', '\u2009',
    '\u200A', '\u2028', '\u2029', '\u202F', '\u205F', '\u3000', '\uFEFF'],
});

/**
 * The single-character escapes that stand for a code point, not themselves.
 * '0' is deliberately ABSENT: '\0' and '\047' are OCTAL escapes, and a derived
 * name with a NUL byte in it is not a name this arm may probe. Round 21 mapped
 * '0' to NUL, so the walk returned a NUL-bearing name and the run WROTE ITS
 * STATE; the escape is diagnosed instead (F33-D).
 */
const CLASS_ESCAPES = Object.freeze({
  t: '\t', v: '\u000B', f: '\u000C',
});

/**
 * The four ECMAScript LineTerminator code points. A source that reaches one
 * as a CHARACTER throws (F35-3): V8 normalises the two-character LF/CR
    * escapes to '\\n'/'\\r' but leaves '\\u2028'/'\\u2029' as the character,
 * so both readings are refused by the escape reader when it sees the escape
 * and by the literal branch when it sees the character.
 */
const LINE_TERMINATORS = ['\n', '\r', '\u2028', '\u2029'];

/** The largest number of candidate spellings a derivation may produce. */
const MAX_BRIEFING_NAME_CANDIDATES = 4096;

/**
 * Placeholders the walk substitutes at the end. Both contain NUL, which a
 * regex source cannot carry.
 */
const DATE_MARK = '\u0000date\u0000';
const ANY_MARK = '\u0000any\u0000';

/** The code points of '(\\d{4}-\\d{2}-\\d{2})', the run date's own group. */
const DATE_GROUP_CODES = [40, 92, 100, 123, 52, 125, 45, 92, 100, 123, 50, 125, 45, 92, 100, 123,
  50, 125, 41];

class BriefingNameDerivationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'BriefingNameDerivationError';
  }
}

/** Whether 'text' at 'at' spells the run date's own capturing group. */
function isDateGroupSource(text, at) {
  if (text.length < at + DATE_GROUP_CODES.length) return false;
  for (let k = 0; k < DATE_GROUP_CODES.length; k++) {
    if (text.charCodeAt(at + k) !== DATE_GROUP_CODES[k]) return false;
  }
  return true;
}

/**
 * The class metacharacters escaped, so ONE character can be the single member of
 * a class the attestation compiles. Only these four can change a class's meaning.
 */
function escapeClassChar(ch) {
  return /[\\\]\^\-]/.test(ch) ? '\\' + ch : ch;
}

/**
 * THE CANONICAL KEY a character's case family is grouped by: its upper case when
 * that is ONE code unit, the character itself otherwise.
 *
 * This is a SUPERSET key and NOT the engine's answer. The engine's non-unicode
 * 'i' Canonicalize does not fold a non-ASCII character whose upper case lands in
 * ASCII (the dotless i U+0131, the long s U+017F), while toUpperCase does; and it
 * folds characters this key puts in a group the three-slot model could not see.
 * The key can therefore OVER-group - U+0131 (key U+0049) and U+017F (key U+0053)
 * share a key with 'I' and 'S' - but it never UNDER-groups, which is exactly the
 * property an attested membership test needs: the group is the candidate universe,
 * and the ENGINE decides which candidates are really in the class. (The Kelvin
 * sign U+212A is NOT an instance of that: its key is U+212A, because its upper
 * case is itself, so it is a SINGLETON key.)
 */
function caseKey(ch) {
  const upper = ch.toUpperCase();
  return upper.length === 1 ? upper : ch;
}

/** The memoised canonical-key -> attested-class table. null until first needed. */
let CASE_CLASS_TABLE = null;

/**
 * THE ENGINE'S OWN CASE CLASSES, ATTESTED RATHER THAN MODELLED, built ONCE per
 * process, lazily, and only when the walk actually asks for a character's class
 * (the 'i' flag's closure, or a class alternative in the stem).
 *
 * COST: one pass over the BMP keying every code unit by caseKey(), then one
 * engine attestation per member of a key that carries a COLLISION. A key with a
 * single member needs no entry at all - engineCaseClass() returns [ch] for it,
 * which IS its class - so the 63,221 singleton keys are dropped without a test.
 * Round 24 measured the pass at 18.3 ms and the attestation of the 1,144
 * colliding groups (2,315 members, 2,400 ordered pairs) at 14.4 ms on this host.
 * The FULL 0..0x10FFFF pass was measured too: 777 ms. It is NOT used, because the
 * walk's unit is the UTF-16 code unit and no astral code point can join a BMP
 * class (its upper case is itself or another astral pair), so the extra plane
 * could only add singleton keys. This is a stated DOMAIN boundary, not a model of
 * the engine: astral case folding is not modelled and is not newly modelled.
 *
 * HOW A CLASS IS ATTESTED: the class carries exactly one member, so the atom
 * asks the engine the only question that matters - "does the engine treat this
 * candidate as the same letter as ch" - in the same class form the walk itself
 * compiles. Reading a class's members off toUpperCase() instead is what round 23
 * did, and round 24 measured it wrong in both directions: 75 under-model ordered
 * pairs over the BMP, and 2 over-model ordered pairs inside the CASE_KEY-bucket
 * scan (34 over the whole BMP - see the scoping in the flag-guard docblock above).
 */
function caseClassTable() {
  if (CASE_CLASS_TABLE !== null) return CASE_CLASS_TABLE;
  const groups = new Map();
  for (let code = 0; code <= 0xFFFF; code++) {
    const ch = String.fromCharCode(code);
    const key = caseKey(ch);
    const bucket = groups.get(key);
    if (bucket === undefined) groups.set(key, [ch]);
    else bucket.push(ch);
  }
  const table = new Map();
  for (const bucket of groups.values()) {
    if (bucket.length < 2) continue;
    for (const ch of bucket) {
      const probe = new RegExp('^(?:[' + escapeClassChar(ch) + '])$', 'i');
      const member = [];
      for (const candidate of bucket) if (probe.test(candidate)) member.push(candidate);
      table.set(ch, member);
    }
  }
  CASE_CLASS_TABLE = table;
  return CASE_CLASS_TABLE;
}

/**
 * The engine's own case class of ONE character under the non-unicode 'i' flag, as
 * one-character strings. A character the table does not carry is its own class.
 */
function engineCaseClass(ch) {
  const known = caseClassTable().get(ch);
  return known === undefined ? [ch] : known;
}

/**
 * Every spelling a set of one-character alternatives stands for, deduplicated.
 *
 * THE CLASS IS CONSUMED ONLY WHEN THE PATTERN CARRIES 'i' (round 24, F36-1).
 * Without 'i' the engine matches a character only as itself, so "a character's
 * class is the character": the walk returns the alternatives UNCHANGED and never
 * touches the attested table (a class in the stem that expresses its own case -
 * '[bB]riefing-' - still yields both spellings, because the CLASS enumerates
 * them). With 'i' each alternative expands to its engine-attested class.
 */
function caseExpanded(chars, ignoreCase) {
  const out = [];
  for (const ch of chars) {
    const variants = ignoreCase ? engineCaseClass(ch) : [ch];
    for (const variant of variants) {
      if (!out.includes(variant)) out.push(variant);
    }
  }
  return out;
}

function briefingNameSpellings(runDate, pattern = DATED_BRIEFING_NAME) {
  const regexp = pattern instanceof RegExp ? pattern : new RegExp(pattern);
  const text = regexp.source;
  const flags = regexp.flags;
  const fail = (what) => {
    throw new BriefingNameDerivationError(what + ' in ' + JSON.stringify(text));
  };
  const tooMany = () => fail('more than ' + MAX_BRIEFING_NAME_CANDIDATES
    + ' spellings, so the derivation is not finite');
  // THE FLAGS ARE AN ALLOWLIST, NOT A DENYLIST (round 23, F35-2; round 24,
  // F36-2; round 25, OBS-37-1). 'i' is modelled (the engine-attested case closure
  // below) and 'd' is accepted because it changes only what exec() REPORTS, not
  // the language. A flag is accepted ONLY by being named here, and only ONCE.
  // Round 23 wrote this as a denylist
  // and it had already dropped 'u', so 'u' was silently ACCEPTED while being on
  // neither this allowlist nor the refusal list: under '/iu' the walk returned a
  // SHORT list, because the long s U+017F is reachable only under 'u'. 'g' and
  // 'y' keep their own STATEFUL diagnostic, which is a different reason.
  if (flags.includes('g') || flags.includes('y')) fail('the stateful flag ' + JSON.stringify(flags));
  const seenFlags = new Set();
  for (const flag of flags) {
    if (flag !== 'i' && flag !== 'd') fail('the unsupported flag ' + JSON.stringify(flags));
    // A REPEATED flag is refused BY NAME as well (round 25, OBS-37-1). A real
    // RegExp.prototype.flags can never spell one - it is canonical, each flag at
    // most once - but a shadowed .flags getter can, and without this check 'ii'
    // survived the PER-CHARACTER allowlist above and reached the self-check's
    // new RegExp(text, flags) below, whose RAW SyntaxError is not the walk's named
    // diagnostic. The walk's contract is that an unmodelled shape is refused BY
    // NAME, so a duplicate is refused here too.
    if (seenFlags.has(flag)) fail('the repeated flag ' + JSON.stringify(flag) + ', which a flag string may carry only once');
    seenFlags.add(flag);
  }
  const ignoreCase = flags.includes('i');
  let i = 0;
  let groupIndex = 0;
  let dateGroup = -1;
  let sawStart = false;
  let sawEnd = false;
  /**
   * The one-character strings ONE escape stands for; text[i] is the BACKSLASH on
   * entry, and i leaves the escape and any code-point digits it carries. An
   * OCTAL escape ('\0', '\047') throws, because a NUL-bearing name is not a name
   * this arm may probe (F33-D); '\xHH' and '\uHHHH' are read as the code point
   * they spell, and an escape that is not a valid one of those falls back to the
   * Annex B identity reading, which is what the compiled pattern does too.
   */
  const escapeAlternatives = () => {
    i++;
    const esc = text[i];
    if (esc === undefined) fail('a trailing backslash');
    i++;
    if (/[0-9]/.test(esc)) fail('a backreference or octal escape');
    // THE LINE-TERMINATOR ESCAPES ARE REFUSED (F35-3), and refusing them
    // HERE is what makes a pattern that joins two spellings with one throw:
    // RegExp's own parser NORMALISES a literal line terminator in a source
    // to this escape form, so the literal construct and the escape arrive
    // as ONE token - and a name carrying a line terminator inside it is not
    // a file this arm may probe.
    // esc is ONE character, so the '\\u2028'/'\\u2029' spellings are checked by
    // looking ahead at their four hex digits, not by comparing esc to them.
    const hex4 = esc === 'u' ? text.slice(i, i + 4) : '';
    if (esc === 'n' || esc === 'r' || (esc === 'u' && (hex4 === '2028' || hex4 === '2029'))) {
      fail('the line-terminator escape ' + JSON.stringify('\\' + esc)
        + ', so a name this walk cannot derive would be required');
    }
    if (CLASS_ESCAPES[esc] !== undefined) return [CLASS_ESCAPES[esc]];
    if (esc === 'd') fail('a digit run outside the date group');
    if (esc === 'w' || esc === 's') return [...REGEX_SHORTHAND[esc]];
    if (esc === 'D' || esc === 'W' || esc === 'S') {
      fail('the negated shorthand ' + JSON.stringify('\\' + esc)
        + ', whose member set this walk cannot enumerate');
    }
    if (esc === 'b' || esc === 'B') fail('a word boundary');
    if (/[pP]/.test(esc)) {
      fail('the Unicode property escape ' + JSON.stringify('\\' + esc)
        + ', whose member set this walk cannot enumerate');
    }
    if (esc === 'x' || esc === 'u') {
      const width = esc === 'x' ? 2 : 4;
      const digits = text.slice(i, i + width);
      if (digits.length === width && !/[^0-9A-Fa-f]/.test(digits)) {
        i += width;
        return [String.fromCharCode(parseInt(digits, 16))];
      }
      fail('a malformed ' + JSON.stringify('\\' + esc)
        + ' escape, which JavaScript reads as an Annex B identity escape');
    }
    if (esc === 'c') {
      const letter = text[i];
      if (letter !== undefined && /[A-Za-z]/.test(letter)) {
        i++;
        return [String.fromCharCode(letter.toUpperCase().charCodeAt(0) % 32)];
      }
      fail('a control escape ' + JSON.stringify('\\c')
        + ' not followed by a letter, which JavaScript reads as an Annex B identity escape');
    }
    // Annex B ExtendedPatternCharacter: the SYNTAX characters a backslash may
    // escape, and the space after a backslash that stands for a space.
    if (/[\^\$\.\*\+\?\(\)\[\]\{\}\|\/]/.test(esc)) return [esc];
    if (esc === ' ') return [' '];
    fail('an escape this walk does not model: ' + JSON.stringify('\\' + esc));
  };
  const atom = () => {
    const c = text[i];
    if (c === '(') {
      const capture = text[i + 1] !== '?';
      if (capture && isDateGroupSource(text, i)) {
        // The guard here is what makes the "more than one date group"
        // diagnostic REACHABLE: the date-group test used to be skipped once one
        // group had been seen, so a second one fell into the ordinary group path
        // and was reported as "a digit run outside the date group" - a true
        // refusal under a false reason (F33-D).
        if (dateGroup !== -1) fail('more than one date group');
        if (text.includes('@')) fail("'@' is reserved for the run date");
        i += DATE_GROUP_CODES.length;
        groupIndex++;
        dateGroup = groupIndex;
        return [DATE_MARK];
      }
      i++;
      if (capture) {
        groupIndex++;
      } else {
        // '(?:' is the ONE group form the walk reads. Every other '(?...' is a
        // lookaround, a named group or a flag group - a CONSTRAINT on the name
        // rather than a spelling of it - so it is diagnosed instead of being
        // read as the literals it is not (F33-D).
        if (text[i] !== '?' || text[i + 1] !== ':') {
          fail('a group the walk cannot read: only "(?:...)" stands for spellings');
        }
        i += 2;
      }
      const body = parseAlternation(false);
      if (text[i] !== ')') fail('an unclosed group');
      i++;
      if (body.length === 0) return [''];
      return body;
    }
    if (c === '[') {
      i++;
      const alternatives = [];
      const negated = text[i] === '^';
      if (negated) i++;
      let first = true;
      while (i < text.length && (text[i] !== ']' || first)) {
        first = false;
        // ONE class element: a literal, or the one-character value of an escape,
        // or the members of a shorthand. The escape is read FIRST, so a range
        // endpoint may be one ('[a-\\x7A]') instead of the read running from 'a'
        // to a backslash.
        let values;
        if (text[i] === '\\' && text[i + 1] === 'd') {
          values = [...REGEX_SHORTHAND.d];
          i += 2;
        } else if (text[i] === '\\') {
          values = escapeAlternatives();
        } else {
          values = [text[i]];
          i++;
        }
        if (values.length === 1 && text[i] === '-' && text[i + 1] !== undefined && text[i + 1] !== ']') {
          i++;
          let end;
          if (text[i] === '\\') {
            end = escapeAlternatives();
          } else {
            end = [text[i]];
            i++;
          }
          if (values.length !== 1 || end.length !== 1) fail('an unsupported range');
          const from = values[0].codePointAt(0);
          const to = end[0].codePointAt(0);
          if (to < from || to - from > 1024) fail('an unsupported range');
          for (let code = from; code <= to; code++) alternatives.push(String.fromCodePoint(code));
          continue;
        }
        alternatives.push(...values);
      }
      if (text[i] !== ']') fail('an unclosed character class');
      i++;
      if (negated) fail('a negated character class');
      if (alternatives.length === 0) fail('an empty character class');
      // Before the date group the class is part of the STEM, so its alternatives
      // are part of the name ('[bB]riefing-'), and under 'i' so is the ENGINE'S
      // case class of each of them ('[mM]' -> {m,M}, '[\u039C]' -> {MU,mu,micro}).
      return dateGroup === -1 ? caseExpanded(alternatives, ignoreCase) : alternatives;
    }
    if (c === '\\') return escapeAlternatives();
    if (c === '^') { i++; sawStart = true; return null; }
    if (c === '$') { i++; sawEnd = true; return null; }
    if (c === '|') fail('an unescaped ' + JSON.stringify(c));
    if (c === '.') { i++; return [ANY_MARK]; }
    // A REAL LINE TERMINATOR CHARACTER IN THE SOURCE IS NOT A SPELLING (F35-3).
    // V8 NORMALISES only the two-character escapes for LF and CR, so
    // '\\n'/'\\r' arrive at escapeAlternatives and a " + "\\u2028"/" + "\\u2029" or a raw character arrives
    // HERE, as the character itself. Either reading is refused: a name that
    // carries a line terminator inside it is not a file this arm may probe.
    if (LINE_TERMINATORS.includes(c)) {
      fail('a literal line terminator in the source: ' + JSON.stringify(c));
    }
    i++;
    return [c];
  };
  /** The COUNT RANGE a quantifier gives the piece it follows. */
  const quantifier = (piece) => {
    const c = text[i];
    if (c === '?') { i++; return { piece, min: 0, max: 1 }; }
    if (c === '*') { i++; return { piece, min: 0, max: Infinity }; }
    if (c === '+') { i++; return { piece, min: 1, max: Infinity }; }
    if (c !== '{') return { piece, min: 1, max: 1 };
    const close = text.indexOf('}', i);
    if (close === -1) fail('an unclosed quantifier');
    const m = /^[{]([0-9]+)(?:,([0-9]*))?[}]$/.exec(text.slice(i, close + 1));
    if (!m) fail('an unread quantifier');
    const min = Number(m[1]);
    i = close + 1;
    if (m[2] === undefined) return { piece, min, max: min };
    if (m[2] === '') return { piece, min, max: Infinity };
    const max = Number(m[2]);
    if (max < min) fail('a reversed quantifier');
    return { piece, min, max };
  };
  /**
   * Every string the piece can stand for under the WHOLE count range its
   * quantifier allows: the UNION of the branches for each count, never the
   * concatenation of the counts (F33-D). '?' and '{0,1}' each stand for TWO
   * branches - the zero-count spelling and the one-count spelling; '{2,4}' for
   * three. Round 21 read them as a chain to concatenate, so the zero branch
   * vanished and '{1,2}' produced only the two-copy spelling, silently dropping
   * names the compiled pattern accepts - the one outcome that may never be
   * returned.
   */
  const concretise = (piece, min, max) => {
    if (piece.length === 1 && piece[0] === DATE_MARK) {
      if (min !== 1 || max !== 1) fail('a quantified date group');
      return [DATE_MARK];
    }
    if (piece.includes(ANY_MARK)) fail('a wildcard, so the spellings cannot be enumerated');
    if (max === Infinity) fail('an unbounded repetition, so the spellings cannot be enumerated');
    const out = [];
    let copies = [''];
    for (let count = 0; count <= max; count++) {
      if (count >= min) {
        for (const value of copies) out.push(value);
        if (out.length > MAX_BRIEFING_NAME_CANDIDATES) tooMany();
      }
      if (count === max) break;
      const next = [];
      for (const prefix of copies) for (const ch of piece) next.push(prefix + ch);
      if (next.length > MAX_BRIEFING_NAME_CANDIDATES) tooMany();
      copies = next;
    }
    return out;
  };
  /** The product of two alternative sets, bounded by the candidate limit. */
  const productOf = (left, right) => {
    const next = [];
    for (const a of left) for (const b of right) next.push(a + b);
    if (next.length > MAX_BRIEFING_NAME_CANDIDATES) tooMany();
    return next;
  };
  /** The union of two alternative sets, deduplicated and bounded. */
  const unionOf = (left, right) => {
    const out = [...left];
    for (const value of right) if (!out.includes(value)) out.push(value);
    if (out.length > MAX_BRIEFING_NAME_CANDIDATES) tooMany();
    return out;
  };
  /** Every string ONE branch (up to '|', ')' or the end) can stand for. */
  function parseSequence() {
    let out = [''];
    while (i < text.length && text[i] !== ')' && text[i] !== '|') {
      const piece = atom();
      if (piece === null) {
        if (text[i] === '?' || text[i] === '*' || text[i] === '+' || text[i] === '{') {
          fail('a quantifier with nothing to repeat');
        }
        continue;
      }
      const repeated = quantifier(piece);
      out = productOf(out, concretise(repeated.piece, repeated.min, repeated.max));
    }
    return out;
  }
  /**
   * The UNION of the '|' branches of one group body. A top-level '|' joins whole
   * anchored patterns rather than spellings of one name, so it is diagnosed.
   */
  function parseAlternation(top) {
    let out = parseSequence();
    while (text[i] === '|') {
      if (top) fail('an unescaped ' + JSON.stringify('|'));
      i++;
      out = unionOf(out, parseSequence());
    }
    return out;
  }
  const values = parseAlternation(true);
  if (i !== text.length) fail('an unread construct');
  if (!sawStart || !sawEnd) fail('the pattern must be anchored at both ends');
  if (dateGroup === -1) fail('no date group');
  /**
   * The CASE CLOSURE of a set of names: every name that differs from one of them
   * only by the case of a letter. With the 'i' flag the compiled pattern accepts
   * ALL of them, so returning the spellings WITHOUT their closure is a short
   * list. Round 21 returned 12 names - three stem cases x four extensions - and
   * presented them as "what the pattern accepts"; the pattern accepts 1024
   * (2^8 stem spellings x 4 extension spellings), so 1012 were missing (F33-D).
   *
   * THE MEMBERS COME FROM THE ENGINE, NOT FROM toUpperCase() (round 24, F36-1):
   * engineCaseClass() is the attested class of each character, so the closure is
   * the engine's own. The three-slot model this replaces missed 75 ordered BMP
   * pairs the engine folds and invented 2 it does not, which is a short list in
   * the first direction and an over-coverage in the second.
   */
  const caseClosure = (names) => {
    const out = [];
    for (const name of names) {
      let variants = [''];
      for (const ch of name) {
        const next = [];
        for (const prefix of variants) {
          for (const variant of engineCaseClass(ch)) {
            if (!next.includes(prefix + variant)) next.push(prefix + variant);
          }
        }
        if (next.length > MAX_BRIEFING_NAME_CANDIDATES) tooMany();
        variants = next;
      }
      for (const variant of variants) if (!out.includes(variant)) out.push(variant);
      if (out.length > MAX_BRIEFING_NAME_CANDIDATES) tooMany();
    }
    return out;
  };
  let expanded = [];
  for (const value of values) {
    const substituted = value.split(DATE_MARK).join(String(runDate));
    if (!substituted.includes(ANY_MARK)) expanded.push(substituted);
  }
  if (expanded.length === 0) fail('a wildcard, so the spellings cannot be enumerated');
  if (ignoreCase) expanded = caseClosure(expanded);
  // A FRESH pattern for the self-check: a per-run regexp advances lastIndex
  // across test() calls, so reusing it would pass for the first name and fail
  // for the second. The question is whether the pattern ACCEPTS each derived
  // name - and ACCEPTANCE IS A PROPERTY OF THE SOURCE AND THE FLAGS TOGETHER, not
  // of the source alone (round 24, F36-3). Rebuilding with 'i' alone validated a
  // DIFFERENT pattern whenever the pattern carried another case-bearing flag: the
  // names the real '/u' pattern rejects stayed in the list while a name it accepts
  // was dropped. The flags below are the pattern's OWN - after the allowlist guard
  // the only survivors are 'i' and 'd', and 'd' is language-neutral.
  //
  // DISCLOSED UNPINNED ITEM (round 25, OBS-37-2). This fix is REAL but NO ROW PINS
  // IT. The sweep-37 experiment reverted this single line to the sweep-36 text
  // new RegExp(text, ignoreCase ? 'i' : '') and the f24 and f36 blocks stayed fully
  // GREEN (117/117 on the round-24 file). Round 25 repeated that experiment on THIS
  // revision - the same one-line revert, the round-25 test files - and measured f24
  // 118/118 and f36 12/12, 0 fail and 0 skip. No row can distinguish the two
  // spellings while
  // only 'i' and 'd' are admissible, because 'd' changes only what exec() reports
  // and not the accepted language (sweep 37 measured 0 acceptance differences over
  // the BMP). The item becomes PINNABLE the moment a SECOND case-bearing flag is
  // added to the allowlist above: rebuilding with 'i' alone would then validate a
  // different pattern, and a row that admitted that flag would have to go red. Until
  // then the only indirect guard is that admitting another case-bearing flag is
  // itself pinned by the f36 flag rows (F36-2-U-FLAG-REFUSED and friends).
  const accepts = new RegExp(text, flags);
  const unique = [];
  for (const name of expanded) {
    if (accepts.test(name) && !unique.includes(name)) unique.push(name);
  }
  if (unique.length === 0) fail('no spelling was derived');
  if (unique.length > MAX_BRIEFING_NAME_CANDIDATES) tooMany();
  return unique;
}
function isCalendarDate(value) {
  if (typeof value !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1) return false;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= days[month - 1];
}

/**
 * The directories directly inside one directory, sorted, counting a symbolic
 * link that points at a directory as a directory: THE same link-following test
 * the walk uses (isReadableDirectory).
 *
 * entry.isDirectory() is false on a link's own Dirent even when the link points
 * at a directory, so this enumeration missed a symlinked SIBLING of an own
 * directory - and the F11-3 "moved one directory over" arm that uses it then
 * never read a refused briefing-<run date>.md sitting there, so the run RECORDED
 * (N3, Medium). Following the link HERE is intended and does NOT contradict R1's
 * containment rule: this enumeration has exactly one caller, it reads ONE fixed
 * name per candidate, and the contract already permits that arm to read the
 * parent of an own directory and its siblings BY NAME.
 */
function subdirectories(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .map((entry) => join(dir, entry.name))
      .filter((full) => isReadableDirectory(full))
      .sort();
  } catch {
    return [];
  }
}

/**
 * The state's lastBriefingDate as far as the guard may use it as a floor, or
 * null when the state records nothing this run can account for.
 *
 * A4: the floor is compared to a document's date, and every document name the
 * guard reads carries a real ISO date, so a lastBriefingDate that is NOT one -
 * "not-a-date" and "2026-13-45" both compare above every ISO date as strings -
 * or that lies after the run's own date (a hand-edited or corrupt state, or a
 * clock that stepped) would sort above every document and skip the lot. A floor
 * the guard cannot mean must not hide a document: an unreadable or impossible
 * one is treated as absent, which scopes the fallback to every dated document -
 * the same fail-closed arm as a state that records no delivery at all.
 */
function usableDateFloor(value, runDate) {
  if (!isCalendarDate(value)) return null;
  if (isCalendarDate(runDate) && value > runDate) return null;
  return value;
}

/**
 * The run's OWN document, and nothing else.
 *
 * F12-1 [CRITICAL]: the guard used to walk the directory of --items/--state,
 * that directory's PARENT and one level BELOW each, and rule on every briefing
 * it found. The documented output directory is $OUT=./briefings, which holds
 * the delivered briefings, and on that revision the contract refuses every one
 * of them - so the documented Step-6 block, on a contract-clean run, exited 2
 * naming an earlier run's document and never rendered. A run's verdict is about
 * the run: the probe that decides WHICH document is the run's own reads only the
 * run's own directories. The parent of the output directory and every sibling of
 * it can never supply the run's own document (F12-1, D1/A2) - a document there
 * must not veto a run that has its own date document, and must not stand in for
 * one and suppress the fallback that would read a refused document inside the
 * run's own directories. The F11-3 "moved one directory over" shape is still
 * caught in the fallback below, and only there: it is an addition to the
 * fallback's document set, never a short-circuit of it.
 *
 * What the run's own document IS, in order:
 *
 *   1. `--doc`, when the caller names one (the caller's explicit answer).
 *   2. `briefing-<run date>.md`, the contract's own name for THIS run, at ANY
 *      DEPTH inside one of the run's own directories (a document the run MOVED
 *      aside, F11-3, F14-1, D2/A1). The run date is `--date` when the caller
 *      gave one and the run-start mark's Shanghai day when it did not, so the
 *      probe runs on BOTH routes. Only a name carrying this run's own date is
 *      read this way - the search goes by the date in the basename, so a
 *      delivered briefing of an earlier day is not touched at any depth - the
 *      contract extension is matched however it is cased (A3), and the candidate
 *      must be a regular file once a link is followed, so a FIFO at the contract
 *      name cannot wedge the run (A5). When one exists it is the ONLY document
 *      ruled on: the fallback below is not reached, which is what keeps the
 *      documented $OUT route alive beside a refused delivered briefing (F13-1).
 *   3. When no document under this run's own name exists, the briefing-shaped
 *      documents inside the run's own directories at ANY DEPTH (the F11-3 shape
 *      where the run RENAMED its document - notes.md beside the items file - and
 *      the F14-1 shape moved one step further: moved into a subdirectory AND
 *      renamed, so it carries no date at all, D2/A6). The shape test
 *      (isBriefingDocument) is what keeps this from ruling on the run's other
 *      Markdown, and the fallback is fail-closed: a directory that holds no
 *      document under the run's own name but does hold briefing-shaped Markdown
 *      is treated as the run's own, never silently ignored.
 *
 *      The fallback's scope is a date, not a list of names: a dated document is
 *      read when it carries this run's own date, the state's lastBriefingDate, or
 *      any date on or after lastBriefingDate - a refused document dated after the
 *      state's delivery is not history anything in the state accounts for, so it
 *      is this run's own (F14-2, ADJ-V1). Only a document dated strictly BEFORE
 *      lastBriefingDate - "briefing-2026-09-10.md" beside a 2026-10-11 run whose
 *      state stands at 2026-09-29 - is delivered history an earlier run wrote,
 *      and it is never ruled on (F13-1), at the top level exactly as below it.
 *      A name with no date is still read. A lastBriefingDate that is not a real
 *      calendar date, or that lies after the run's own date, is not a floor this
 *      run can account for and is treated as absent (A4), so the fallback then
 *      scopes to every dated document.
 *
 * A system temp root (/tmp and the other temp roots) is walked at its top level
 * only, and is never used as the "one directory over" parent: every concurrent
 * run keeps its scratch there, so its subdirectories belong to other runs.
 */
function briefingCandidates(itemsPath, statePath, runStartPath, dateArg, deliveredDate) {
  const ownDirs = [];
  const addDir = (path) => {
    if (!path) return;
    const dir = resolve(dirname(path));
    if (!ownDirs.includes(dir)) ownDirs.push(dir);
  };
  // G-1 (fix round 7): A PATH IS NOT EVIDENCE OF A DIRECTORY. dirname() is a
  // LEXICAL operation, so a caller-supplied RELATIVE name whose dirname is '.'
  // contributes resolve('.') - the process CWD, whatever the caller happened to
  // be standing in. If the CWD is taken for one of the run's own directories the
  // walk below descends everything under it, and the caller can hand the guard
  // an arbitrarily large tree without meaning to name one. MEASURED, from the
  // repository root: "update --run-start undefined" - a relative path that does
  // not exist - walked .hardening/ and its ~78k-file fixture and never returned,
  // exit 124 under a 30 s bound, real 30.041 s, user 8.076 s, sys 22.041 s, zero
  // bytes of stderr. The same shape existed for --items and --state. Each path
  // now contributes its directory only on the evidence the contract gives it:
  //
  //   --items: only when the items FILE exists. A missing index is not a
  //     directory the run owns. This loses NO coverage in the documented layout,
  //     because --items lives in $OUT beside the state file and --state below
  //     adds $OUT unconditionally.
  //   --state: ALWAYS. In the contract that directory IS the run's own output
  //     directory whether or not the file exists yet, so it is evidence on its
  //     own and a first run must not lose $OUT.
  //   --run-start: only when the MARK exists. Its directory is a convenience
  //     inclusion - the run's documents live in $OUT, not in $STAGE - and the
  //     documented route is unaffected because Step 1 writes $STAGE/.run-start
  //     before Step 6 reads it.
  //
  // The existence test is statSync().isFile(), the same one readRunStart() and
  // the F-3 arm use: statSync() follows a symbolic link, so a link to a regular
  // file is still the file the contract names, while a directory, a FIFO, or a
  // name that cannot be resolved is not evidence of the run's own directory.
  const addDirIfFile = (path) => {
    if (!path) return;
    try {
      if (!statSync(path).isFile()) return;
    } catch {
      return; // Absent or unreadable: not evidence of one of the run's directories.
    }
    addDir(path);
  };
  addDirIfFile(itemsPath);
  addDir(statePath);
  addDirIfFile(runStartPath);

  // The run's own date, on BOTH routes. It is --date when the caller gave one,
  // and otherwise the same Shanghai day the run keys its items with (the
  // --run-start mark's day when the run has one, this command's day when it does
  // not). The own-name probe below is keyed on it, so deriving it here - rather
  // than behind `if (dateArg)` - is what makes the probe run without --date too
  // (D2/A1). Read quietly: --run-start has its own refusal (a missing or
  // non-file mark exits 2) on the route that actually consumes it, and the scope
  // here only needs a date. A mark that cannot be read falls back to this
  // command's own day, which reads MORE of the directory, never less.
  let runDate = dateArg;
  if (runDate === null) {
    let mark = null;
    try {
      const st = runStartPath === null ? null : statSync(runStartPath);
      mark = st && st.isFile() ? new Date(Math.round(st.mtimeMs)) : null;
    } catch { /* no mark to read */ }
    runDate = dateKey(mark || new Date());
  }

  // A4: only a floor this state can actually mean may keep a dated document out
  // of scope; an unreadable or future one is absent, never a floor above every
  // document.
  const floor = usableDateFloor(deliveredDate, runDate);

  // The containment root set (R1): the own directories above as RESOLVED real
  // paths, computed ONCE here and handed to every briefingsAt() call. Resolved,
  // because the walk compares realpaths and $OUT may itself be a symbolic link,
  // so the lexical name of an own directory is not necessarily the tree to
  // contain the walk in. A directory realpathSync() cannot resolve falls back to
  // its lexical path, which is the same value the walk would have compared.
  const ownRoots = ownDirs.map((dir) => {
    try {
      return realpathSync(dir);
    } catch {
      return dir;
    }
  });

  // Clause 1 of the scope: when the run has a document for its OWN date, that
  // document is the only one ruled on, wherever inside the run's own directories
  // it sits. Otherwise the fallback below would read the state's delivered
  // document beside it, and the documented production shape - the state delivers
  // 2026-10-11, its refused document still sits in $OUT, and the run writes its
  // own clean 2026-10-12 - would never record again. The name is what decides:
  // nothing outside the run's own directories is a candidate at all (D1/A2), and
  // inside them the DATE in the basename is the test, so the extension's case
  // does not matter (A3) and only the run's own document is picked out of the
  // delivered history beside it.
  const present = [];
  for (const dir of ownDirs) {
    const maxDepth = TEMP_ROOT.test(dir) ? 0 : ANY_DEPTH;
    for (const found of briefingsAt(dir, runDate, null, { maxDepth, ownRoots, ownName: true })) {
      if (dateInName(basename(found)) === runDate && !present.includes(found)) present.push(found);
    }
  }
  if (present.length) return present;

  // F14-2/ADJ-V1: with no document for the run's own date, every refused dated
  // document at or after lastBriefingDate is ruled on, and one older than it
  // never is (F13-1). When the state records no delivery at all - or one the
  // guard cannot read as a date (A4) - no date can be accounted for as history,
  // so every dated document is the run's own. The fallback walks the same
  // directories at any depth: the run's document is the run's own whatever it was
  // renamed to and however deep inside its own directories it was moved (D2, A6).
  const fallback = [];
  for (const dir of ownDirs) {
    const maxDepth = TEMP_ROOT.test(dir) ? 0 : ANY_DEPTH;
    for (const found of briefingsAt(dir, runDate, floor, { maxDepth, dateFloor: floor, ownRoots })) {
      if (!fallback.includes(found)) fallback.push(found);
    }
  }

  // The F11-3 "moved one directory over" arm: when the run's own directories
  // carry no document under its own name, a document named for the run's own
  // date is still read BY NAME from exactly two places per own directory: the
  // directory that CONTAINS the own directory, and each child of that directory
  // (a sibling of the OWN directory: subdirectories(dirname(dir))). It is NOT
  // read from a sibling of the containing directory, nor from the containing
  // directory's own parent: MEASURED, a refused briefing-2026-10-12.md two
  // levels up (or one level sideways from the container) is not read and the
  // run RECORDS, while the same document one level up or in a child of the
  // container is read and refused. reference/output-contract.md states this
  // same scope ("the parent of an own directory, and the one of that name in
  // each child of that parent, which is a sibling of the OWN directory").
  // This arm is ADDED here, to the fallback, and never used to
  // short-circuit it: that is the whole of D1/A2. A document outside the run's
  // own directories may not decide a run that has its own date document (the
  // probe above has already returned, so this arm is not reached), and it may
  // not suppress the documents inside - a refused notes.md beside the items
  // file is read exactly as it is when no such outside document exists. A
  // document there is reached only by name and only as a last resort, and
  // readsAsBriefing() applies the same file-type test, so nothing blocks here.
  //
  // F-22-4 (fix round 6) fixed ONE of the extension's spellings here, and
  // F32-1 (fix round 20) fixes the wrong count behind that: the comment above it
  // said [mM][dD] is "the extension's two cases", and the list carried exactly
  // those two ('md', 'MD'). A two-slot class holds FOUR one-character spellings,
  // not two - md, MD, mD, Md - and DATED_BRIEFING_NAME accepts all four.
  // MEASURED on c895fae with the list as it was: a gate-refused
  // briefing-<runDate>.<ext> one directory over is exit 2 and NOT recorded for
  // .md and .MD, and exit 0, RECORDED and dated for .mD and .Md - a live
  // fail-open, since the own-name walk above reads all four alike.
  //
  // THE CANDIDATES ARE DERIVED FROM THE PATTERN, NOT RESTATED BESIDE IT. This
  // arm is the only reader that names a document without seeing the directory,
  // so a list that is written out by hand can drift from the pattern that
  // defines the name - which is exactly what [mM][dD] read as "two cases" did.
  // briefingNameSpellings(runDate) walks DATED_BRIEFING_NAME's own source and
  // builds every name it accepts, so the arm covers every spelling the pattern
  // accepts BY CONSTRUCTION. The helper checks that itself and throws
  // BriefingNameDerivationError - never a plain Error - for a shape it cannot
  // enumerate or a derived name the pattern rejects, and the call is wrapped so
  // that error leaves the run with the guard's own exit 2 and a named
  // diagnostic: a pattern edit that silently narrows the arm is a programming
  // error, not a narrower run (F32-1, F33-C). Round 20's extra count check
  // ("named.length !== 2 * positions") is GONE with the helper it checked: it
  // computed 2 x (variant positions) rather than the product of the alternative
  // counts its own docstring described, so a COMPLETE one-position pattern with
  // four alternatives and a COMPLETE three-position pattern both threw
  // (measured, F33-C). The product is now produced by the walk and is not
  // re-derived here.
  let named;
  try {
    named = briefingNameSpellings(runDate);
  } catch (err) {
    if (err instanceof BriefingNameDerivationError) {
      process.stderr.write('update-state: cannot derive the briefing names from DATED_BRIEFING_NAME: '
        + err.message + '. The by-name arm cannot know which names to read, so nothing was written to '
        + arg('--out', statePath) + '.\n');
      process.exit(2);
    }
    throw err;
  }
  const outside = [];
  for (const dir of ownDirs) {
    const up = dirname(dir);
    // F-21-7: the TEMP_ROOT exemption is the whole reason this arm can be
    // skipped. When the own directory's container matches TEMP_ROOT the arm is
    // not run at all - a system temp root is walked at its top level only and is
    // never used as the one-directory-over parent, because every concurrent run
    // keeps its scratch there. MEASURED: a refused briefing-2026-10-12.md beside
    // a /tmp run directory is NOT read and the run records, while the same
    // document beside a run directory anywhere else IS read and refuses.
    if (up === dir || TEMP_ROOT.test(up)) continue;
    for (const name of named) {
      if (!outside.includes(join(up, name))) outside.push(join(up, name));
      for (const sibling of subdirectories(up)) {
        const p = join(sibling, name);
        if (!outside.includes(p)) outside.push(p);
      }
    }
  }
  for (const candidate of outside) {
    if (!fallback.includes(candidate) && readsAsBriefing(candidate)) fallback.push(candidate);
  }
  return fallback;
}

// Reading the state is not a lookup with a fallback. A file that exists but
// cannot be parsed is evidence this run must not overwrite: treating it as "no
// state" made plan announce a first-run window over a truncated
// briefing-state.json ("No previous briefing - covering latest 24h") and update
// then overwrite the file, destroying lastBriefingAt and the whole item index,
// with exit 0 and nothing on stderr. Only a missing file is a genuine first run;
// every other failure - a parse error, or a read error such as EACCES - names
// the path and exits 2 from both commands, before anything is written.
// The instant the run began, not the instant a command ran. Step 1 of the skill
// writes $STAGE/.run-start before anything else, and both the plan that
// announces the window and the update that closes it read that one mark, so the
// window is bounded by when the briefing started rather than by when an
// artifact was generated: a run that takes minutes - or replays Step 2 after a
// note fix - no longer lengthens its own window or shifts the next baseline.
// The file's mtime is the mark; the contract requires it to exist when the flag
// is passed, because an absent mark silently reinstates exactly the drift this
// exists to remove.
function readRunStart(path) {
  try {
    // The contract calls it a file. A directory also has an mtime, so a mistyped
    // path would otherwise be accepted as a briefing start.
    const st = statSync(path);
    if (!st.isFile()) {
      process.stderr.write('update-state: --run-start ' + path + ' is not a file\n');
      process.exit(2);
    }
    // mtimeMs is a float and a date is an integer: rounding at one millisecond
    // is what makes the mark one instant. Truncating the float let two reads of
    // one file disagree by 1ms, so the header's end and the stored baseline
    // could differ by that millisecond.
    return new Date(Math.round(st.mtimeMs));
  } catch (err) {
    process.stderr.write('update-state: cannot stat the --run-start file ' + path + ': '
      + String((err && err.message) || err) + '\n'
      + 'The run start mark is written by the run itself (Step 1 writes $STAGE/.run-start); '
      + 'without it the window would end at this command\'s own clock, which is the drift the flag removes.\n');
    process.exit(2);
  }
}

/**
 * R3: a caller-supplied path that is not a REGULAR FILE once a symbolic link is
 * followed must never be read.
 *
 * readFileSync() on a FIFO blocks in open() until a writer appears - forever,
 * for a leftover pipe at a documented contract name - and one such pipe wedged
 * the whole documented Step-6 chain with no output at all (N4, measured: killed
 * by the caller's timeout). A socket blocks the same way, and a directory makes
 * the read fail with a message that does not say why. The test is statSync(),
 * which FOLLOWS a symbolic link, so a link to a regular file is still a regular
 * file here and still works exactly as before.
 *
 * A MISSING path is left alone on purpose: statSync throws, this returns, and
 * the read below reports its own ENOENT in its existing words and exit code. Only
 * the not-a-regular-file case changes - it exits 2 with a diagnostic instead of
 * blocking. (--run-start keeps its own refusal: it already tests isFile.)
 */
function requireRegularFile(path, what) {
  let st;
  try {
    st = statSync(path);
  } catch {
    return; // No such file: the read at the call site owns that case, message and all.
  }
  if (!st.isFile()) {
    process.stderr.write('update-state: ' + path + ' is not a regular file, so it cannot be read as ' + what
      + ' (a pipe, socket or directory would block or misreport the read); refusing to read it.\n');
    process.exit(2);
  }
}

/**
 * F-1 (audit of every write site): the WRITE mirror of requireRegularFile. A
 * caller-supplied destination that is not a regular file once a symbolic link
 * is followed must never be written: open() on a FIFO blocks until a reader
 * appears - for ever, for a leftover pipe at a documented contract name - and a
 * socket blocks the same way, while a directory misreports the failure. The
 * test is statSync(), which FOLLOWS a symbolic link, so a link to a regular
 * file is still a regular file here and still works exactly as before.
 *
 * A MISSING path is left alone on purpose, exactly as requireRegularFile leaves
 * it: that is the ordinary "create the target" route and writeFileSync owns its
 * outcome. Only a path that exists as something other than a REGULAR file - or
 * that cannot be resolved to one - is refused, with exit 2 and a diagnostic
 * naming it. This is narrower than the three --out guards (F-21-3/R1): those
 * accept a character device such as /dev/null because a caller may legitimately
 * send a collector's payload there, while this function writes the state file
 * and its temp through an atomic temp-then-rename, where a device accepts no
 * bytes and the rename would install its inode at the state path.
 */
function requireWritableFile(path, what, options = {}) {
  // F-6 (fix round 4): the write destination is OPENED NON-BLOCKING, and that
  // open is the classification - no stat-then-open window for a FIFO to be
  // swapped into, and no blocking open() for it to wedge. ENXIO is the
  // non-blocking "this target would block" answer. The descriptor is returned so
  // the caller writes through the very file this call resolved.
  //
  // options.nonDestructive is for the DESTINATION of the atomic rename: the
  // state is written to "<path>.tmp" and renamed over the destination, so the
  // destination only has to be a name a rename can replace, and truncating it
  // early would destroy the previous state if the write below failed. It is
  // therefore opened WITHOUT O_TRUNC and WITHOUT O_CREAT (a missing destination
  // keeps the ordinary create route), which classifies it without touching it.
  const flags = fsConstants.O_WRONLY | fsConstants.O_NONBLOCK
    | (options.nonDestructive ? 0 : (fsConstants.O_CREAT | fsConstants.O_TRUNC));
  let fd;
  try {
    fd = openSync(path, flags, options.nonDestructive ? undefined : 0o600);
  } catch (err) {
    if (err && err.code === 'ENOENT') return undefined; // no such file (yet): the ordinary create route
    if (err && err.code === 'ENXIO') {
      process.stderr.write('update-state: ' + path + ' cannot be written as ' + what + ': it is a pipe (FIFO),'
        + ' which opens non-blocking as ENXIO - this tool\'s "this target would block" answer; refusing to write it,'
        + ' nothing was written.\n');
      process.exit(2);
    }
    if (err && err.code === 'EISDIR') {
      process.stderr.write('update-state: ' + path + ' cannot be written as ' + what + ': it is a directory; a'
        + ' directory fails the write with EISDIR; refusing to write it, nothing was written.\n');
      process.exit(2);
    }
    process.stderr.write('update-state: ' + path + ' cannot be written as ' + what + ': it cannot be resolved to a'
      + ' file (' + String((err && err.message) || err) + '); refusing to write it, nothing was written.\n');
    process.exit(2);
  }
  let st = null;
  try {
    st = fstatSync(fd);
  } catch { /* a descriptor this process holds and cannot fstat is not a wedge */ }
  // R1 (fix round 5): a REGULAR file, or nothing. A character device is NOT
  // accepted HERE even though the three --out guards accept /dev/null: this
  // guard covers the state file and its temp, and the write below is an atomic
  // temp-then-rename. A character device at the TEMP name is not a place to
  // write state at all - it accepts no bytes - and renameSync() then INSTALLS
  // its inode at the state path. MEASURED at 6cf414a: with <state>.tmp a link
  // to /dev/null the command exited 0, the state path became a link to
  // /dev/null, and the state no longer parsed. At 7297425 the same fixture
  // exited 2 with the previous state intact; this restores that answer.
  if (st && !st.isFile()) {
    const shape = st.isFIFO() ? 'a pipe (FIFO)' : st.isSocket() ? 'a socket' : st.isDirectory() ? 'a directory' : st.isCharacterDevice() ? 'a character device' : 'not a regular file';
    try { closeSync(fd); } catch { /* nothing to close */ }
    process.stderr.write('update-state: ' + path + ' is ' + shape + ', so it cannot be written as ' + what
      + ' (a pipe, socket or directory would block or misreport the write); refusing to write it, nothing was written.\n');
    process.exit(2);
  }
  return fd;
}

function readState(path) {
  // R3: the state file is a caller-supplied path and is read with readFileSync.
  requireRegularFile(path, 'the state file');
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') return { exists: false, text: null, state: null };
    process.stderr.write('update-state: cannot read state file ' + path + ': '
      + String((err && err.message) || err) + '\n');
    process.exit(2);
  }
  try {
    return { exists: true, text, state: JSON.parse(text) };
  } catch (err) {
    process.stderr.write('update-state: state file ' + path + ' exists but is not valid JSON ('
      + String((err && err.message) || err) + '); reading it as "no state" would overwrite a coverage baseline and an item index '
      + 'that cannot be recovered, so nothing was written. Fix the file by hand, or delete it to start fresh.\n');
    process.exit(2);
  }
}

// A state write must never leave a truncated file behind: an interrupted
// writeFileSync produces exactly the half-written state readState refuses. The
// payload goes to a temp file in the target's own directory - so the rename
// stays on one filesystem and is atomic - and is renamed over the target. On
// failure the temp is removed and the previous state is left intact.
function writeStateAtomic(path, data) {
  // No pid in the name: a temp file a killed write left behind must not pile up
  // beside the state forever, and this pass is already serialised against a
  // concurrent writer by the read-modify-write check.
  const tmp = path + '.tmp';
  // F-1 (audit of every write site): the file-type test comes first on EVERY
  // path this write reaches - the destination and its temp. writeFileSync()
  // opens with O_WRONLY|O_CREAT|O_TRUNC, and open() on a FIFO BLOCKS until a
  // reader appears; the try/catch below only runs once open() RETURNS, so a
  // leftover pipe at either name wedged the command for ever with no output at
  // all (the same availability class as the R3 read guard above, on the write
  // side). requireRegularFile is the read half and is deliberately NOT reused
  // here: it returns on ANY stat error because the read owns that case, while a
  // write must refuse a path it cannot resolve to a file. A path that does not
  // exist yet keeps the ordinary create route, and its failure keeps the
  // existing message and exit code at the call site.
  // F-6 (fix round 4): the temp file is opened non-blocking and the state is
  // written THROUGH that descriptor, so a FIFO swapped over the temp name during
  // the (much longer) work above cannot be reached by the write. The destination
  // is classified without being truncated: the rename replaces it atomically.
  const destFd = requireWritableFile(path, 'the state file', { nonDestructive: true });
  if (destFd !== undefined) { try { closeSync(destFd); } catch { /* nothing to close */ } }
  const tmpFd = requireWritableFile(tmp, 'the state temp file');
  try {
    // The state is local state, not a deliverable: explicit 0600 rather than the
    // process umask, which made it group-writable under a 0002 umask.
    if (tmpFd !== undefined) {
      try {
        // F-21-2 (fix round 5): writeFileSync on the descriptor loops and
        // throws on a short write; writeSync returned the partial count, so a
        // truncated state was renamed over a valid one and reported success.
        writeFileSync(tmpFd, data, { mode: 0o600 });
      } finally {
        closeSync(tmpFd);
      }
    } else {
      writeFileSync(tmp, data, { mode: 0o600 });
    }
    renameSync(tmp, path);
  } catch (err) {
    try {
      unlinkSync(tmp);
    } catch (cleanupErr) {
      // The temp may never have been created; the original error is the story.
    }
    throw err;
  }
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

function validDate(value) {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

// The window label is human-facing and the briefing header declares
// Asia/Shanghai, so stamp in that zone. Using an explicit formatter keeps the
// label consistent with the coverage note that cites the same window (the old
// toISOString() form printed UTC and disagreed with it). Hour '24' is
// normalised to '00' for engines that emit it at midnight. The same formatter
// supplies the default briefing date, so --date defaults to the Shanghai day
// rather than the UTC day and a late-evening run cannot date itself a day early.
const LABEL_TZ = 'Asia/Shanghai';
const labelFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: LABEL_TZ,
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hour12: false,
});

function partsOf(date) {
  const parts = {};
  for (const p of labelFormat.formatToParts(date)) parts[p.type] = p.value;
  return parts;
}

function stamp(date) {
  const parts = partsOf(date);
  const hour = parts.hour === '24' ? '00' : parts.hour;
  return parts.year + '-' + parts.month + '-' + parts.day + ' ' + hour + ':' + parts.minute;
}

function dateKey(date) {
  const parts = partsOf(date);
  return parts.year + '-' + parts.month + '-' + parts.day;
}

function planWindow(previousAt, now) {
  const previous = validDate(previousAt);
  let since;
  let capped = false;
  let gapHours = null;
  if (previous) {
    const floor = new Date(now.getTime() - MAX_WINDOW_HOURS * HOUR);
    since = previous > floor ? previous : floor;
    capped = previous < floor;
    gapHours = round1((now.getTime() - previous.getTime()) / HOUR);
  } else {
    since = new Date(now.getTime() - FIRST_RUN_HOURS * HOUR);
  }
  const hours = round1((now.getTime() - since.getTime()) / HOUR);
  const tail = ' (' + stamp(since) + ' -> ' + stamp(now) + ' ' + LABEL_TZ + ')';
  let label;
  if (previous) {
    label = 'Last briefing ' + stamp(previous).slice(0, 10) + ' - covering latest ' + hours + 'h' + tail;
    if (capped) label += ' - ' + Math.round(gapHours - hours) + 'h not covered';
  } else {
    label = 'No previous briefing - covering latest ' + hours + 'h' + tail;
  }
  return {
    since: since.toISOString(),
    until: now.toISOString(),
    hours,
    capped,
    gapHours,
    uncoveredHours: capped ? round1(gapHours - hours) : 0,
    previousBriefingAt: previous ? previous.toISOString() : null,
    maxWindowHours: MAX_WINDOW_HOURS,
    firstRunHours: FIRST_RUN_HOURS,
    label,
  };
}

// The single test both branches use to decide whether a stored plannedWindow is
// still this run's. Sharing it is the point: plan may announce only a record
// update will consume, and update may consume only a record plan would have
// announced, so the end in the briefing header and the baseline in the state
// cannot drift apart. A record fails it when its until is unparseable, has no
// parseable since, starts after it ends, sits behind the last briefing, is older
// than PLANNED_WINDOW_MAX_AGE_HOURS, lies in the future, or is shorter than
// MIN_WINDOW_SECONDS - each is a leftover from an aborted run or a skewed clock,
// never a window a live run announced and update could consume. When the caller
// supplies the run's own start mark, a record whose end is far behind the mark is
// refused for the same reason: the mark is the instant this run announced as its
// window's end, so a record ending hours before it belongs to a run that is over.
// The verdict
// names the refusal rather than just returning null, because update must say
// which predicate failed before it falls back to its own clock: an ignored
// record moves the stored baseline away from the end the header announced, and
// that must not happen in silence.
function classifyPlannedWindow(state, baseline, now, runStart) {
  const planned = state && state.plannedWindow ? state.plannedWindow : null;
  const plannedEnd = planned ? validDate(planned.until) : null;
  // A recorded end that does not parse is a rejection like any other, and it
  // must name itself too: the same warning covers every rejected record.
  if (!plannedEnd) return { plannedEnd: null, reason: planned ? 'not a parseable date' : null };
  // A record without a usable start is not a window this run can announce:
  // Step 3 takes --since from plan's stdout, so a record carrying only until
  // would make it undefined, and a start after the end is no window at all.
  const plannedSince = validDate(planned.since);
  if (!plannedSince) return { plannedEnd: null, reason: 'missing a parseable start' };
  if (plannedSince.getTime() > plannedEnd.getTime()) return { plannedEnd: null, reason: 'a start after its end' };
  if (baseline && plannedEnd.getTime() < baseline.getTime()) return { plannedEnd: null, reason: 'behind the baseline' };
  if (now.getTime() - plannedEnd.getTime() > PLANNED_WINDOW_MAX_AGE_HOURS * HOUR) {
    return { plannedEnd: null, reason: 'older than ' + PLANNED_WINDOW_MAX_AGE_HOURS + 'h' };
  }
  if (plannedEnd.getTime() > now.getTime() + CLOCK_SKEW_TOLERANCE_MS) return { plannedEnd: null, reason: 'in the future' };
  // The run's own start mark, when the caller has one, is what a live record's
  // end must sit at or ahead of: plan announces the mark's instant, so an end far
  // behind it is a window an abandoned run left and this run would otherwise
  // adopt as its own.
  const mark = runStart ? validDate(runStart) : null;
  if (mark && mark.getTime() - plannedEnd.getTime() > PLANNED_WINDOW_BEHIND_RUN_START_MS) {
    return { plannedEnd: null, reason: 'more than ' + (PLANNED_WINDOW_BEHIND_RUN_START_MS / 60000) + 'm behind the run start' };
  }
  // A record whose own window is shorter than update's MIN_WINDOW_SECONDS can
  // never be consumed: update would close coverage at that end and refuse the
  // short window, and plan's next pass reuses the same frozen end, so every
  // retry fails until the record ages out. Refusing the record here makes plan
  // recompute from the baseline instead, and the retry widens with real time.
  if (Math.floor((plannedEnd.getTime() - plannedSince.getTime()) / 1000) < MIN_WINDOW_SECONDS) {
    return { plannedEnd: null, reason: 'shorter than ' + MIN_WINDOW_SECONDS + 's' };
  }
  return { plannedEnd, reason: null };
}

// The boolean plan asks for; the end is null exactly when the record is unusable
// and the caller must fall back to its own clock.
function usablePlannedWindow(state, baseline, now, runStart) {
  return classifyPlannedWindow(state, baseline, now, runStart).plannedEnd;
}

// Version 1 keyed items by a hash of the normalized headline and host and kept
// key/status/timesSeen/outlets/firstSeen beside them; version 2 is a plain
// array that derives nothing. Convert on read - silently, and losslessly for
// the fields that survive - so the next write lands as version 2.
function toV2(state) {
  const next = Object.assign({}, state);
  if (Array.isArray(next.items)) return next;
  // A present-but-unusable `items` is a corrupt index, not an empty one: a
  // string, number or null used to be read as "no items yet", so update
  // rewrote the file with items: [] and exited 0 - the same silent loss the
  // unparseable-file rule at the top of this file exists to refuse.
  if (next.items !== undefined && !Array.isArray(next.items)
      && (next.items === null || typeof next.items !== 'object')) {
    throw new Error('its "items" field is ' + (next.items === null ? 'null' : typeof next.items)
      + ', not an array or an object');
  }
  const keyed = next.items && typeof next.items === 'object' ? next.items : {};
  const items = [];
  for (const key of Object.keys(keyed)) {
    const it = keyed[key] || {};
    const lastSeen = it.lastSeen || it.firstSeen || null;
    const seen = validDate(lastSeen);
    items.push({
      title: it.title || '',
      section: it.section || '',
      aspect: it.aspect || '',
      outlet: it.outlet || '',
      primaryUrl: it.primaryUrl || '',
      flags: Array.isArray(it.flags) ? it.flags : [],
      watch: Boolean(it.watch),
      // A missing or unparseable lastSeen would otherwise blank this entry's date,
      // and the watchlist's earliest-date rule would keep the blank one.
      date: seen && dateKey(seen) ? dateKey(seen) : (it.date || ''),
      lastSeen: lastSeen,
    });
  }
  next.items = items;
  return next;
}

// Two ways an entry leaves the index here: it aged out, or it has no usable
// lastSeen at all. The second is what a version-1 entry with neither lastSeen
// nor firstSeen becomes, and it used to vanish between the state read and the
// state write with nothing on stderr (D11). The aged-out kind is the retention
// rule working as documented; the dateless kind is a drop the run must name,
// so this returns both lists.
function retained(items, now) {
  const keep = [];
  const undated = [];
  for (const it of items) {
    const seen = validDate(it && it.lastSeen);
    if (!seen) {
      undated.push(it);
      continue;
    }
    if ((now.getTime() - seen.getTime()) / DAY <= RETENTION_DAYS) keep.push(it);
  }
  return { keep, undated };
}

// The index is read as one entry per (date, title), and both commands that write
// it - plan and update - hold it: the invariant belongs here, on every write,
// not only on the entries update's batch happens to append. A state carrying a
// pair an older run left behind used to be rewritten with the pair intact, so
// the delivered index could hold several entries for one story on one day even
// though nothing reads it that way. Each key keeps exactly one entry - the sighting with the newest
// lastSeen, with its own fields - so the surviving entry is the one the index is
// actually read by; the alternative, keeping the first entry, would keep a stale
// lastSeen and let a re-reported story read as aged. The first appearance keeps
// its position and two equal timestamps keep the entry already stored, so the
// surviving order is the order the index was built in.
//
// The survivor also carries the UNION of the pair's watch flags. The watchlist
// is derived from the surviving entry alone (buildWatchlist), so keeping one
// sighting's flag would let a title leave the list even though a watch-flagged
// sighting was retained - contradicting the rule buildWatchlist states below
// (VF-1: measured 4 of 8 watchlist titles leaving after a collapse).
function dedupeItems(items) {
  const at = new Map();
  const out = [];
  for (const it of items) {
    const key = String((it && it.date) || '') + '\u0000' + String((it && it.title) || '');
    const seen = at.get(key);
    if (seen === undefined) {
      at.set(key, out.length);
      out.push(it);
      continue;
    }
    const held = out[seen];
    const heldSeen = validDate(held && held.lastSeen);
    const thisSeen = validDate(it && it.lastSeen);
    const newest = thisSeen && (!heldSeen || thisSeen.getTime() > heldSeen.getTime()) ? it : held;
    const watched = Boolean((held && held.watch) || (it && it.watch));
    out[seen] = watched && !(newest && newest.watch)
      ? Object.assign({}, newest, { watch: true })
      : newest;
  }
  return out;
}

// The watchlist is an index derived from the retained items, never a separately
// maintained list: deduplicated by title, keeping the earliest date - when the
// title entered the list - and the newest lastSeen, when it was last reported.
// Keeping the earliest sighting's lastSeen too made a story reported again today
// still report a lastSeen from up to seven days ago, the oldest sighting
// retention still holds, so a live story read as an aged-out one. Membership is
// unchanged: a title stays while any watch-flagged sighting is retained, and
// leaves when none is within RETENTION_DAYS.
function buildWatchlist(items) {
  const byTitle = new Map();
  for (const it of items) {
    if (!it || !it.watch) continue;
    const title = it.title || '';
    const seen = validDate(it.lastSeen);
    const entry = byTitle.get(title);
    if (!entry) {
      byTitle.set(title, { title, date: it.date, lastSeen: it.lastSeen });
      continue;
    }
    if (String(it.date || '') < String(entry.date || '')) entry.date = it.date;
    const latest = validDate(entry.lastSeen);
    if (seen && (!latest || seen.getTime() > latest.getTime())) entry.lastSeen = it.lastSeen;
  }
  return Array.from(byTitle.values()).map((it) => ({ title: it.title, date: it.date, lastSeen: it.lastSeen }));
}

function main() {
  const command = process.argv[2];
  // The command is checked before the state is read: an unknown command is a
  // usage error (exit 1) whatever the file happens to contain, while the
  // unreadable-or-unparseable state check below is the more specific failure.
  if (command !== 'plan' && command !== 'update') {
    process.stderr.write('usage: update-state.mjs plan|update --state FILE [--run-start FILE] [--items FILE] [--out FILE] [--date YYYY-MM-DD] [--doc FILE] [--force]\n');
    process.exit(1);
  }
  const statePath = arg('--state', 'briefing-state.json');
  const now = new Date();
  const loaded = readState(statePath);
  const raw = loaded.state;

  if (command === 'plan') {
    let state = raw && typeof raw === 'object' ? raw : null;
    if (state && state.items !== undefined && !Array.isArray(state.items)
        && (state.items === null || typeof state.items !== 'object')) {
      process.stderr.write('update-state: ' + statePath + ' has an "items" field that is '
        + typeof state.items + ', not an array or an object. Nothing was written; correct the file by hand,'
        + ' or delete it to start fresh.\n');
      process.exit(2);
    }
    // The window ends where the briefing started, not where this command ran.
    const runStartPath = arg('--run-start', null);
    const announcedEnd = runStartPath === null ? now : readRunStart(runStartPath);
    // The reference the reuse test compares a recorded end against: the run's own
    // start mark when it has one, and nothing when the window is the command's own
    // clock - there is then no second instant a live record is known to sit at.
    const runStartMark = runStartPath === null ? null : announcedEnd;
    if (runStartPath === null) {
      process.stderr.write('update-state: no run start mark was given (--run-start FILE), so the window ends at this '
        + "command's own clock (" + now.toISOString() + ') rather than at the instant the briefing started. '
        + 'Pass --run-start pointing at the run start mark Step 1 writes for a window bounded by the run, not by the artifact.\n');
    }
    const window = planWindow(state && state.lastBriefingAt, announcedEnd);
    // Record the window so update closes coverage at the same end time. An
    // absent state is a genuine first run and is left alone: plan never creates
    // the file (an unreadable or unparseable one is fatal in readState).
    // Re-running plan for a baseline that already has a plan keeps the recorded
    // one, so the end the header announces is the end update consumes.
    let effective = window;
    if (state) {
      const baseline = validDate(state.lastBriefingAt);
      // Same predicate as update: a record announced here but refused there
      // would leave the header declaring a window the state never stores.
      if (usablePlannedWindow(state, baseline, now, runStartMark)) {
        effective = state.plannedWindow;
        // A reuse is announced rather than silent: a plannedWindow orphaned by
        // an aborted run would otherwise become this run's window, and the next
        // briefing would cover a window no live run chose. The record's age -
        // measured from the end it announced, which is when plan wrote it - is
        // what separates a record this run means from yesterday's leftover.
        // A usable record may sit up to CLOCK_SKEW_TOLERANCE_MS ahead of this
        // clock, and the raw difference would print as '-0.1h old' - or, once
        // rounded, as '0h old' - claiming a past this clock never saw. Only a
        // record behind this clock is announced by its age; one ahead of it is
        // announced as ending in the future, in minutes because the tolerated
        // skew band is minutes wide.
        // stderr only: stdout prints the same JSON and this path writes nothing.
        const recordedAt = validDate(effective.until);
        const ageMs = now.getTime() - recordedAt.getTime();
        // Under an hour the age is reported in minutes, because the hour
        // reading is rounded to a tenth of an hour - six minutes wide - so a
        // record written three minutes ago and one written eight minutes ago
        // both read '0.1h old', anything under three minutes reads '0h old',
        // and the reading cannot show how long ago a fresh record was written.
        // Minutes are also what the ahead-of-clock branch below prints, so the
        // two agree in unit.
        // The branch turns on that rounded reading rather than on the raw span:
        // a span of 59m57s rounds to sixty minutes, and comparing the raw span
        // against HOUR would let the minutes branch print the '60m old' the
        // hour branch exists to avoid. Choosing by the rounded value keeps the
        // seam honest - the last minutes reading is 59.9m, and the first hour
        // reading is the 1h that same rounding of the span produces.
        const ageMinutes = round1(ageMs / 60000);
        const announced = ageMs < 0
          ? ' and lies ' + round1(-ageMs / 60000) + 'm ahead of this shell\'s clock'
          : ageMinutes < 60
            ? ' and is ' + ageMinutes + 'm old'
            : ' and is ' + round1(ageMs / HOUR) + 'h old';
        process.stderr.write('update-state: reusing the planned window already recorded in ' + statePath
          + ' and not computing a new one: it ends ' + effective.until + announced
          + ', so it was announced by an earlier plan run. '
          + 'Delete plannedWindow in the state file, or plan against a different --state file, for a fresh window.\n');
      } else {
        // A record exists but the shared predicate refused it. update names that
        // same refusal when it meets one; plan replaced the record in silence, so
        // a leftover from an aborted run simply disappeared. Name it here too,
        // before the fresh window is recorded, so the two commands agree.
        const verdict = classifyPlannedWindow(state, baseline, now, runStartMark);
        if (verdict.reason) {
          process.stderr.write('update-state: the planned window already recorded in ' + statePath
            + ' was ignored (' + verdict.reason + '), so a fresh window was computed from the baseline '
            + 'and the recorded one is replaced.\n');
        }
        // A baseline ahead of this shell's clock - a host clock that stepped
        // backwards, or a hand-edited state - makes the computed window
        // negative, and the label would announce "covering latest -2h". Recording
        // that in silence hides a corrupt baseline behind a plausible-looking
        // run; clamping since to until would hide the same corruption behind a
        // "0h" label instead. Say it out loud and leave update's negative-window
        // guard to refuse the write.
        const spanMs = validDate(window.until).getTime() - validDate(window.since).getTime();
        if (spanMs <= 0) {
          process.stderr.write('update-state: lastBriefingAt ' + state.lastBriefingAt
            + ' is ahead of this shell\'s clock, so the window computed from it covers ' + window.hours
            + 'h (' + window.since + ' -> ' + window.until + ') and would read as a negative window; recording it as computed. '
            + 'A baseline in the future can never be covered: correct lastBriefingAt in ' + statePath
            + ' to a past instant, or delete the state file to start fresh.\n');
        }
        // plan rewrites this same file, so the (date,title) invariant belongs on
        // this write too, not only on update's (D10). Retention stays update's job:
        // plan collapses a duplicate key, it does not drop a sighting for age.
        const planItems = Array.isArray(state.items) ? dedupeItems(state.items) : state.items;
        const planCollapsed = Array.isArray(state.items) ? state.items.length - planItems.length : 0;
        if (planCollapsed) {
          process.stderr.write('update-state: the stored item index in ' + statePath + ' held ' + planCollapsed
            + ' duplicate ' + (planCollapsed === 1 ? 'entry' : 'entries') + ' sharing a (date,title) key with another entry, '
            + 'so the index written back keeps one entry per key - the sighting carrying the newest lastSeen, with its own fields.\n');
        }
        const payload = Object.assign({}, state, { plannedWindow: window, items: planItems });
        // plan and update are read-modify-write passes over the same file and
        // must not run concurrently. plan holds a single field to add, so it
        // re-reads the file immediately before the write and refuses when
        // another process committed something in between - the alternative is
        // silently dropping a baseline or an item index plan never saw.
        try {
          // R3: the re-read is a read of a caller-supplied path like any other.
          requireRegularFile(statePath, 'the state file');
          if (readFileSync(statePath, 'utf8') !== loaded.text) {
            process.stderr.write('update-state: ' + statePath + ' changed while plan was running (another plan or update '
              + 'committed to it), so this plan refuses to overwrite it with the content it read. Nothing was written; re-run plan.\n');
            process.exit(2);
          }
        } catch (err) {
          process.stderr.write('update-state: cannot re-read ' + statePath + ' before writing it: '
            + String((err && err.message) || err) + '\n');
          process.exit(2);
        }
        try {
          writeStateAtomic(statePath, JSON.stringify(payload, null, 2) + '\n');
        } catch (err) {
          process.stderr.write('update-state: cannot record the planned window in ' + statePath + ': '
            + String((err && err.message) || err) + '\n');
          process.exit(2);
        }
      }
    }
    process.stdout.write(JSON.stringify({ command: 'plan', statePath, window: effective }, null, 2) + '\n');
    return;
  }

  const itemsPath = arg('--items', '');
  if (!itemsPath) {
    process.stderr.write('update-state: update requires --items FILE\n');
    process.exit(1);
  }
  // --date keys every appended item and the (date,title) dedupe, so a malformed
  // value would poison the whole index for this run; accept only the shape the
  // default (dateKey of the coverage end) produces.
  const dateArg = arg('--date', null);
  // Shape alone is not enough: 2026-13-45 and 2026-02-31 have the right shape
  // and would key every item of the run, which is exactly the poisoning the
  // shape check exists to prevent. JS normalises an out-of-range date on
  // parse, so the round-trip is the calendar test.
  const calendarDate = (value) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
    if (!m) return false;
    const normalized = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toISOString().slice(0, 10);
    return normalized === m[1] + '-' + m[2] + '-' + m[3];
  };
  if (dateArg !== null && !calendarDate(dateArg)) {
    process.stderr.write('update-state: --date ' + dateArg + ' is not YYYY-MM-DD, so it cannot key the item index; '
      + 'pass the Asia/Shanghai briefing date or omit --date.\n');
    process.exit(2);
  }
  // F10-2/F11-3: a gate refusal governs the record as well as the artifact. The
  // documented chain reaches `update` only after both gates accepted the
  // briefing, but a direct invocation - or the documented block written as
  // separate statements - used to append the run anyway: the state changed for
  // a briefing both gates refuse.
  //
  // The guard used to derive ONE path from --items plus --date (the documented
  // layout pairs "$OUT/.items.json" with "$OUT/briefing-$DATE.md") and read only
  // that, so moving the document one directory over, renaming it, or shifting
  // --date past its own name left it unread and the run was recorded (F11-3).
  // The verdict is re-evaluated on the run's OWN DOCUMENT, never inferred from
  // the layout; briefingCandidates() above says which document that is and
  // which directories it is allowed to come from.
  //
  // The verdict is the WHOLE gate verdict (gateVerdict), not the structural
  // half: reading refusalProblems() alone recorded a run whose own document a
  // gate refused for a [prov:*] marker rule or the single-outlet rule (F12-4),
  // while render-html published it under the deliverable name.
  //
  // A run whose directories carry no briefing-shaped document at all is still
  // recorded: md-to-items owns a missing input, the synthetic invocations a
  // caller makes without a document predate this guard, and refusing them would
  // refuse a correct run. What is refused is a run whose own document - or any
  // dated document the state cannot account for as delivered history - the gates
  // refuse.
  // What this state records as already delivered: the anchor the fallback uses
  // to tell the delivered history in the run's directory from the run's own
  // document (F13-1). It is the DATE FLOOR of the fallback: a dated document is
  // read when it carries this date or any date on or after it, and a document
  // strictly before it is history this state already records. A state that
  // records none - a first run, or a v1 state - has no history to keep off the
  // record, so every dated document is read.
  const deliveredDate = raw && typeof raw === 'object' && typeof raw.lastBriefingDate === 'string'
    ? raw.lastBriefingDate
    : null;
  const namedDoc = arg('--doc', null);
  let candidates;
  if (namedDoc) {
    candidates = [namedDoc];
  } else {
    try {
      candidates = briefingCandidates(itemsPath, statePath, arg('--run-start', null), dateArg, deliveredDate);
    } catch (err) {
      // F-3 (fix round 4): the run's own name was RESOLVED by a listing and
      // could not be read into - the D-6 case one step earlier. Fail closed, on
      // the run's own name only, exactly as an unreadable file at that name
      // does; see the check in briefingsAt().
      if (err instanceof UnsearchableRunDocumentError) {
        process.stderr.write('update-state: cannot read the briefing ' + err.path + ' at this run\'s own name: '
          + String((err.cause && err.cause.message) || err.message) + '\n'
          + 'A document the guard resolved by name and could not read is refused, never skipped, because'
          + ' unreadable is not "not a briefing" (D-6). Nothing was written to '
          + arg('--out', statePath) + '.\n');
        process.exit(2);
      }
      throw err;
    }
  }
  for (const docPath of candidates) {
    // R3: a FIFO at a candidate path would block this read in open() for ever
    // (N4), and a directory is not a briefing. The test is inert for the regular
    // files and file links this loop normally sees, and a name that vanished is
    // still skipped by the read below as ENOENT.
    requireRegularFile(docPath, 'the briefing');
    let briefing = null;
    try {
      briefing = readFileSync(docPath, 'utf8');
    } catch (err) {
      if (err && err.code !== 'ENOENT') {
        process.stderr.write('update-state: cannot read the briefing ' + docPath + ' this update would record: '
          + String((err && err.message) || err) + '. Nothing was written.\n');
        process.exit(2);
      }
      continue;
    }
    const refusals = gateVerdict(briefing);
    if (refusals.length) {
      process.stderr.write('update-state: refusing to record the run: the briefing ' + docPath
        + ' does not match the output contract, so nothing is written to ' + arg('--out', statePath) + ':\n');
      for (const line of describeRefusals(refusals)) process.stderr.write('  ' + line + '\n');
      process.exit(2);
    }
  }

  // R3: --items is read with readFileSync, and a FIFO there blocks open() until
  // a writer appears - the same wedge as the run document (N4). A missing file
  // is unaffected: the check returns on statSync's ENOENT and the read below
  // reports it in its existing words.
  requireRegularFile(itemsPath, 'the --items file');
  let incoming;
  try {
    incoming = JSON.parse(readFileSync(itemsPath, 'utf8'));
  } catch (err) {
    process.stderr.write('update-state: cannot read --items file ' + itemsPath + ': ' + String((err && err.message) || err) + '\n');
    process.exit(2);
  }
  if (!Array.isArray(incoming)) {
    process.stderr.write('update-state: --items file ' + itemsPath + ' must hold a JSON array of items\n');
    process.exit(2);
  }
  for (let i = 0; i < incoming.length; i++) {
    const element = incoming[i];
    if (element && typeof element === 'object' && !Array.isArray(element)) continue;
    const what = element === null ? 'null' : Array.isArray(element) ? 'an array' : 'a ' + typeof element;
    process.stderr.write('update-state: --items file ' + itemsPath + ' element ' + i + ' is ' + what
      + ', but every element must be a JSON object\n');
    process.exit(2);
  }

  let state;
  try {
    state = toV2(raw && typeof raw === 'object' ? raw : {});
  } catch (err) {
    process.stderr.write('update-state: ' + statePath + ' exists but cannot be read as state: '
      + String((err && err.message) || err) + '. Nothing was written; correct the file by hand, or delete it to start fresh.\n');
    process.exit(2);
  }
  const nowIso = now.toISOString();
  // Coverage ends where plan said the briefing would end, not where this write
  // happens: otherwise the announced end and the stored baseline drift apart by
  // however long the run took, and the next window silently skips that gap.
  // Only a plausible record is used: a plan left behind by an aborted run must
  // not move the baseline backwards or reopen a window that was never announced.
  const baseline = validDate(state.lastBriefingAt);
  // Same predicate plan applied before it announced: consume the recorded end
  // only when it is a record plan would have announced too. When it is refused,
  // say so: coverage would end at this run's clock instead, and a silent fallback is
  // exactly the announced-end/stored-baseline drift this change set removes.
  const verdict = classifyPlannedWindow(state, baseline, now);
  if (verdict.reason) {
    // The fallback is named by what it actually is: with a --run-start mark the
    // end is the mark, not this shell's clock, and the old message claimed the
    // clock while the state stored the mark.
    const fallback = arg('--run-start', null) === null
      ? 'this run\'s clock (' + nowIso + ')' : 'the --run-start mark instead';
    process.stderr.write('update-state: the recorded planned window ends ' + state.plannedWindow.until + ', which is '
      + verdict.reason + ', so it is ignored and coverage would end at ' + fallback + '.\n');
  }
  const plannedEnd = verdict.plannedEnd;
  // Coverage ends where the briefing started when the run gives its start mark,
  // and at this command's own clock otherwise. Reading the same mark plan read
  // keeps the announced end, the stored baseline and the run's real start one
  // instant: update runs minutes after plan, and its clock would otherwise
  // become the next window's start. The mark is only read when it is needed, so
  // an update that already has an end does not require a file it will not use.
  const runStartPath = arg('--run-start', null);
  const fallbackEnd = plannedEnd ? plannedEnd : (runStartPath === null ? now : readRunStart(runStartPath));
  // A mark the shared predicate would call impossible - more than minutes ahead
  // of this clock - must not become the baseline: the next run would compute a
  // negative window and exit 3 until real time caught up with the corrupt
  // baseline. --run-start is a promise about when the run began, so a broken
  // promise is refused rather than written.
  if (!plannedEnd && fallbackEnd.getTime() > now.getTime() + CLOCK_SKEW_TOLERANCE_MS) {
    process.stderr.write('update-state: the --run-start mark ends coverage at ' + fallbackEnd.toISOString()
      + ', which is more than ' + (CLOCK_SKEW_TOLERANCE_MS / 60000) + ' minutes ahead of this clock ('
      + nowIso + '), so accepting it would put the baseline in the future and wedge every later run. '
      + 'Nothing was written. A host clock that stepped backwards and a mark this run did not write are the '
      + 'two causes; check the mark before re-running.\n');
    process.exit(3);
  }
  const coverageEnd = fallbackEnd;
  const window = planWindow(state.lastBriefingAt, coverageEnd);
  const force = process.argv.includes('--force');

  // A usable record means this run started with plan, so the index must have
  // been rebuilt for it: an --items file older than the window it closes is a
  // previous day's index and would be ingested as this run's. No record means
  // update is being run on its own, where there is nothing to compare against.
  //
  // The comparison is deliberate and needs no timezone conversion: mtimeMs is
  // epoch milliseconds, and plannedEnd.getTime() is the same instant parsed from
  // the record's ISO-8601 stamp, so a "+08:00" until and a UTC mtime already sit
  // in one clock domain and the offset cancels. In Step 6 order (md-to-items
  // after plan) the file is newer than the end the record carries, so the guard
  // stays quiet; it fires only for a file written before the plan this update
  // consumed. A stat failure here means the file was removed between the read
  // above and this point, which is unreadable input rather than a stale index.
  if (plannedEnd) {
    let itemsMtime;
    try {
      itemsMtime = statSync(itemsPath).mtimeMs;
    } catch (err) {
      process.stderr.write('update-state: cannot stat --items file ' + itemsPath
        + ' to compare it against the planned window: ' + String((err && err.message) || err) + '\n');
      process.exit(2);
    }
    if (itemsMtime < plannedEnd.getTime() - PLANNED_INDEX_GRACE_MS) {
      process.stderr.write('update-state: --items file ' + itemsPath + ' is older than the planned window it would close (last written '
        + new Date(itemsMtime).toISOString() + ', window ends ' + plannedEnd.toISOString()
        + '), so it is a leftover index from an earlier run. Nothing was written. Re-run scripts/md-to-items.mjs for this briefing and pass the file it writes.\n');
      process.exit(3);
    }
  }

  // The window is measured from its own ends, not from window.hours: that field
  // is rounded to a tenth of an hour for the label and cannot resolve the seconds
  // these guards turn on (a two-minute window would read as 0.0h, and a window up
  // to three minutes behind the baseline rounds to -0, which is not < 0). Whole
  // seconds, floored: the threshold is a floor, so 119.9s is under two minutes
  // while 120.0s is not.
  const windowMs = validDate(window.until).getTime() - validDate(window.since).getTime();
  const windowSeconds = Math.floor(windowMs / 1000);

  // --force excuses a short window, never an impossible one: a negative window
  // means the end used above sits behind the baseline, so the write is refused.
  // Both guards read this one measurement, so they cannot disagree about the sign.
  if (windowSeconds < 0) {
    process.stderr.write('update-state: coverage window would be ' + window.hours
      + 'h (its end is behind the last briefing), so the baseline cannot move backwards. Nothing was written. '
      + 'The recorded baseline can now only be corrupt by hand or by a backwards host clock: correct '
      + 'lastBriefingAt in the state file, or delete the state file to start fresh (deleting it drops the '
      + 'recorded coverage, and the next run falls back to its own first-run window).\n');
    process.exit(3);
  }

  if (windowSeconds < MIN_WINDOW_SECONDS && !force) {
    process.stderr.write('update-state: coverage window is only ' + windowSeconds + 's (under ' + MIN_WINDOW_SECONDS
      + 's), so this looks like a second update moments after the last one. Nothing was written. '
      + 'Delete plannedWindow in the state file - plan reuses it, which freezes the window at this length - '
      + 'or re-run plan against a state file without it, or pass --force only after checking the run is genuinely new.\n');
    process.exit(3);
  }

  // The same case, minutes wide instead of seconds. A second Step 6 pass finds no
  // record left - the first pass consumed it - so it would close a window measured
  // only from the baseline to its fallback end (the run start mark, or this
  // shell's clock without one) and move lastBriefingAt to a moment no plan
  // announced, silently skipping the coverage in between. Refuse, and name both
  // remedies rather than rewrite the baseline in silence.
  if (!plannedEnd && windowSeconds < RERUN_WINDOW_SECONDS && !force) {
    process.stderr.write('update-state: no usable planned window was recorded, and the window this update would close is only '
      + windowSeconds + 's (under ' + RERUN_WINDOW_SECONDS + 's), so the state was already closed minutes ago (last briefing '
      + state.lastBriefingAt + ') and this is a re-run of a completed run, not a new briefing. Nothing was written. '
      + 'A re-run rewrites the coverage baseline to this shell\'s clock. Re-run plan (Step 2) so update has a window of its own '
      + 'to consume, or pass --force only after checking the run is genuinely new.\n');
    process.exit(3);
  }

  const lastBriefingDate = dateArg !== null ? dateArg : dateKey(coverageEnd);
  // Retention first, then the (date,title) invariant: an aged-out sighting is
  // dropped before the pair is compared, so a pair whose older half is outside
  // the window collapses to the surviving half rather than to a dropped one.
  const { keep: retainedItems, undated } = retained(state.items, now);
  if (undated.length) {
    // Named, because the entry disappears from the index this write produces:
    // a state that quietly shrank cannot be told from one that lost data, and
    // this is the only place the drop is visible (D11).
    process.stderr.write('update-state: dropped ' + undated.length + ' stored '
      + (undated.length === 1 ? 'entry' : 'entries') + ' from ' + statePath
      + ' with no usable lastSeen (neither lastSeen nor firstSeen can date it): '
      + undated.map((it) => (it && it.title) || '(untitled)').join(', ') + '.\n');
  }
  const items = dedupeItems(retainedItems);
  const collapsed = retainedItems.length - items.length;
  if (collapsed) {
    // Never silent: the write drops entries, and an index that quietly shrank
    // would be indistinguishable from one that lost data. The count and the key
    // are named, and the surviving rule is stated, which is all a reader needs.
    process.stderr.write('update-state: the stored item index in ' + statePath + ' held ' + collapsed + ' duplicate '
      + (collapsed === 1 ? 'entry' : 'entries') + ' sharing a (date,title) key with another entry, so the index written back keeps one entry '
      + 'per key - the sighting carrying the newest lastSeen, with its own fields.\n');
  }
  // Step 6 can write the same curated line twice: a re-run of the step rebuilds
  // the index from the same Markdown, and two briefings on one calendar day that
  // both carry a recurring title - a retained watchlist entry, say - collide on
  // the (date, title) key by design. Either way an entry already held for this
  // date with this title is already covered, so it is kept once rather than
  // appended again. That key is the two stored fields the index is read by, and
  // an entry is compared against BOTH the pre-existing index and the entries this
  // same batch already appended - one batch that carries a line twice used to
  // append it twice, so the (date,title) index could not be read as "one entry
  // per story per day".
  // A map, not a set: the entry itself is needed so an incoming watch-flagged
  // line can upgrade the flag of a title the index already holds for the day.
  const byKey = new Map(items.map((it) => [
    String((it && it.date) || '') + '\u0000' + String((it && it.title) || ''), it,
  ]));
  let alreadyHeld = 0;
  for (const item of incoming) {
    const entry = {
      title: item.title || '',
      section: item.section || '',
      aspect: item.aspect || '',
      outlet: item.outlet || '',
      primaryUrl: item.primaryUrl || '',
      flags: Array.isArray(item.flags) ? item.flags : [],
      watch: Boolean(item.watch),
      // Stamped here, not read from the input: the index records when this run
      // saw the story, not what the feed or the agent claimed.
      date: lastBriefingDate,
      lastSeen: nowIso,
    };
    const key = entry.date + '\u0000' + entry.title;
    const existing = byKey.get(key);
    if (existing !== undefined) {
      alreadyHeld++;
      // The flag is unioned, never overwritten: a run's own Watchlist line for a
      // title already held for the day must still put the title on the derived
      // watchlist (VF-1), while a plain re-sighting leaves a watched entry alone.
      if (entry.watch && existing && !existing.watch) existing.watch = true;
      continue;
    }
    byKey.set(key, entry);
    items.push(entry);
  }
  if (alreadyHeld) {
    process.stderr.write('update-state: ' + alreadyHeld + ' of ' + incoming.length + ' curated entries are already held for '
      + lastBriefingDate + ', or already appended from this batch, with the same title, so they were kept once rather than appended again; the coverage '
      + 'baseline moved to ' + coverageEnd.toISOString() + ' all the same.\n');
  }
  const watchlist = buildWatchlist(items);

  const outPath = arg('--out', statePath);
  const payload = {
    version: STATE_VERSION,
    updatedAt: nowIso,
    lastBriefingAt: coverageEnd.toISOString(),
    lastBriefingDate,
    window,
    plannedWindow: null,
    items,
    watchlist,
  };
  // plan and update are read-modify-write passes over the same file and must not
  // run concurrently. When update writes back to the file it read, refuse if
  // anything committed in between: the payload is a full replacement, so
  // overwriting would drop a baseline or an item index this run never saw. A
  // different --out is a fresh target with no previous content to lose.
  // A file that did not exist when this command started, but does now, is
  // another process's committed state: re-reading and comparing is the only way
  // to see it, because there is no text to compare against from the first read.
  if (outPath === statePath && !loaded.exists) {
    try {
      // R3: see requireRegularFile - a path that is not a regular file must not
      // reach open() here either.
      requireRegularFile(statePath, 'the state file');
      readFileSync(statePath, 'utf8');
      process.stderr.write('update-state: ' + statePath + ' did not exist when this command started but does now '
        + '(another plan or update created it), so this update refuses to overwrite a state it never read. '
        + 'Nothing was written; re-run plan and update.\n');
      process.exit(2);
    } catch (err) {
      if (err && err.code !== 'ENOENT') {
        process.stderr.write('update-state: cannot re-read ' + statePath + ' before creating it: '
          + String((err && err.message) || err) + '\n');
        process.exit(2);
      }
    }
  }
  if (outPath === statePath && loaded.exists) {
    let current;
    try {
      // R3: the last read of a caller-supplied path before the state is written.
      requireRegularFile(statePath, 'the state file');
      current = readFileSync(statePath, 'utf8');
    } catch (err) {
      process.stderr.write('update-state: cannot re-read ' + statePath + ' before writing it: '
        + String((err && err.message) || err) + '\n');
      process.exit(2);
    }
    if (current !== loaded.text) {
      process.stderr.write('update-state: ' + statePath + ' changed while update was running (another plan or update '
        + 'committed to it), so this update refuses to overwrite it with the state it read. Nothing was written; re-run plan and update.\n');
      process.exit(2);
    }
  }
  try {
    writeStateAtomic(outPath, JSON.stringify(payload, null, 2) + '\n');
  } catch (err) {
    process.stderr.write('update-state: cannot write ' + outPath + ': ' + String((err && err.message) || err) + '\n');
    process.exit(2);
  }
  process.stdout.write(JSON.stringify({
    command: 'update',
    statePath: outPath,
    lastBriefingAt: payload.lastBriefingAt,
    lastBriefingDate,
    window: payload.window,
    itemCount: items.length,
    watchlistCount: watchlist.length,
  }, null, 2) + '\n');
}

main();
