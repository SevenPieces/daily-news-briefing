#!/usr/bin/env node
// Parse a briefing Markdown file into the item index update-state.mjs stores.
// Zero dependencies. Usage:
//   node md-to-items.mjs briefing.md [--out .items.json]
//
// The index is derived from the briefing, never the other way round: one entry
// per story line, in document order, carrying only what the line itself says.
// Section mapping follows the output contract - Top stories -> global/top,
// Global + '### X' -> global/X, China + '### X' -> china/X, Watchlist ->
// watch/watch flagged watch. Sections outside those four (Market snapshot,
// Coverage note, Sources) hold no stories, so their bullets are ignored.

import { closeSync, constants as fsConstants, fstatSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describeRefusals, fenceProblems, fenceScan, isStoryLine, looksLikeStory, readHeading, sectionOf, structureProblems, unknownHeadings } from './lib/sections.mjs';

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

function findRefStart(text) {
  let best = -1;
  for (const key of ['[src:', '[alt:', '[find:']) {
    const i = text.indexOf(key);
    if (i >= 0 && (best < 0 || i < best)) best = i;
  }
  return best;
}

// One story line: '- **Headline** - Summary. [src:OUTLET YYYY-MM-DD HH:MM](URL)'
// then optional [alt:](), [find:](), #tags and [prov:*], in any order after the
// source. Only the [src:](url) link is required; everything else is optional.
function parseStory(line) {
  let rest = line.slice(2).trim();
  let title = '';
  if (rest.startsWith('**')) {
    const end = rest.indexOf('**', 2);
    if (end > 0) {
      title = rest.slice(2, end).trim();
      rest = rest.slice(end + 2).trim();
    }
  }

  let tail = '';
  const refStart = findRefStart(rest);
  if (refStart >= 0) {
    if (!title) title = rest.slice(0, refStart).trim();
    tail = rest.slice(refStart);
  } else {
    const tagStart = rest.indexOf(' #');
    if (tagStart >= 0) {
      if (!title) title = rest.slice(0, tagStart).trim();
      tail = rest.slice(tagStart);
    } else if (!title) {
      title = rest.trim();
    }
  }

  const refs = [];
  const flags = [];
  let i = 0;
  while (i < tail.length) {
    if (tail.startsWith('[src:', i) || tail.startsWith('[alt:', i) || tail.startsWith('[find:', i)) {
      const kind = tail.startsWith('[src:', i) ? 'src' : tail.startsWith('[alt:', i) ? 'alt' : 'find';
      const open = kind === 'find' ? 6 : 5;
      const close = tail.indexOf('](', i);
      const urlEnd = close >= 0 ? tail.indexOf(')', close + 2) : -1;
      if (close < 0 || urlEnd < 0) break;
      refs.push({ kind, label: tail.slice(i + open, close).trim(), url: tail.slice(close + 2, urlEnd).trim() });
      i = urlEnd + 1;
    } else if (tail[i] === '#') {
      let j = i + 1;
      while (j < tail.length && tail[j] !== ' ' && tail[j] !== '#') j++;
      flags.push(tail.slice(i + 1, j).trim());
      i = j;
    } else {
      i++;
    }
  }

  const primary = refs.find((r) => r.kind === 'src' && r.url) || { label: '', url: '' };
  // The label is 'OUTLET YYYY-MM-DD HH:MM'; the outlet is what precedes the
  // stamp. A label with no stamp is kept as it stands.
  const outlet = primary.label.replace(/\s+\d{4}-\d{2}-\d{2}(\s+\d{2}:\d{2})?\s*$/, '').trim();
  return { title, outlet, primaryUrl: primary.url, flags };
}

/**
 * F-1 (audit of every write site) and F-6 (fix round 4): a caller-supplied --out
 * destination that is NOT a regular file once a symbolic link is followed must
 * never be written - and the refusal must come from a NON-BLOCKING OPEN of the
 * destination itself. A stat followed later by the write is the TOCTOU a FIFO is
 * swapped into, and the blocked open() that follows it is the F-1 wedge.
 *
 * THE OPEN CLASSIFIES AND CLOSES (O_WRONLY|O_NONBLOCK, no O_CREAT unless the
 * caller asks to create): truncating or creating here would leave an empty file
 * behind on the paths that fail before the write, and creating and then removing
 * it would unlink the very inode the descriptor points at. ENXIO is the
 * non-blocking open's "this target would block" answer.
 *
 * options.create is the WRITE path, used by the caller AFTER the removal:
 * O_CREAT|O_EXCL|O_NONBLOCK opens a file the caller has just ensured does not
 * exist, and O_EXCL means a FIFO that raced back into the name is refused with
 * EEXIST instead of being opened. The returned descriptor is the file the index
 * is written through, so nothing between this call and the write can change it.
 *
 * A destination that does not exist yet answers ENOENT on the classification
 * open and keeps the ordinary create route, exactly as before.
 */
function requireWritableOut(path, options = {}) {
  const create = options.create === true;
  const flags = create
    ? fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_NONBLOCK
    : fsConstants.O_WRONLY | fsConstants.O_NONBLOCK;
  let fd;
  try {
    fd = openSync(path, flags, 0o600);
  } catch (err) {
    // A name that exists where the write expected to create one is either a
    // racing writer or a shape swapped in after the classification; the write
    // below owns the message for it and no FIFO is opened.
    if (err && err.code === 'ENOENT') return undefined; // no such file (yet): the create route, unchanged
    if (err && err.code === 'EEXIST') {
      process.stderr.write('md-to-items: cannot write ' + path + ': it exists at the moment this tool would create'
        + ' it, and this tool writes a regular file it creates itself; refusing to write it.\n');
      process.exit(2);
    }
    if (err && err.code === 'ENXIO') {
      process.stderr.write('md-to-items: cannot write ' + path + ': it is a pipe (FIFO), which opens non-blocking as'
        + ' ENXIO - this tool\'s "this target would block" answer; refusing to write it.\n');
      process.exit(2);
    }
    if (err && err.code === 'EISDIR') {
      process.stderr.write('md-to-items: cannot write ' + path + ': it is a directory; a directory fails the write'
        + ' with EISDIR; refusing to write it.\n');
      process.exit(2);
    }
    process.stderr.write('md-to-items: cannot write ' + path + ': it cannot be resolved to a file ('
      + String((err && err.message) || err) + ')\n');
    process.exit(2);
  }
  let st = null;
  try {
    st = fstatSync(fd);
  } catch { /* a descriptor this process holds and cannot fstat is not a wedge */ }
  if (st && !st.isFile() && !st.isCharacterDevice()) {
    const what = st.isFIFO() ? 'a pipe (FIFO)' : st.isSocket() ? 'a socket' : st.isDirectory() ? 'a directory' : 'not a regular file';
    try { closeSync(fd); } catch { /* nothing to close */ }
    process.stderr.write('md-to-items: cannot write ' + path + ': it is ' + what + ' once a symbolic link is'
      + ' followed (a pipe, socket or directory would block or misreport the write); refusing to write it.\n');
    process.exit(2);
  }
  if (!create) {
    try { closeSync(fd); } catch { /* nothing to close */ }
    return undefined;
  }
  return fd;
}


function main() {
  const mdPath = process.argv[2];
  if (!mdPath || mdPath.startsWith('--')) {
    process.stderr.write('usage: md-to-items.mjs briefing.md [--out .items.json]\n');
    process.exit(2);
  }
  const outPath = arg('--out', join(dirname(mdPath), '.items.json'));
  // --out pointing at the input would replace the briefing with its own index
  // and exit 0: the read-before-remove order fixed the failure, not the damage.
  if (outPath === mdPath) {
    process.stderr.write('md-to-items: --out names the input file ' + mdPath
      + '; the briefing must not be overwritten by its index. Pass a different --out.\n');
    process.exit(2);
  }
  // R3: a path that is not a REGULAR FILE once a symbolic link is followed must
  // never be read. readFileSync() on a FIFO blocks in open() until a writer
  // appears - for ever, on a leftover pipe at the contract name - which wedged
  // the whole documented Step-6 chain with no output at all (N4). statSync()
  // follows a link, so a link to a regular file still works exactly as before,
  // and a missing file is left to the read below, which reports it in its
  // existing words.
  try {
    if (!statSync(mdPath).isFile()) {
      process.stderr.write('md-to-items: ' + mdPath + ' is not a regular file, so it cannot be read as the briefing'
        + ' (a pipe, socket or directory would block or misreport the read); refusing to read it.\n');
      process.exit(2);
    }
  } catch { /* no such file: the read below owns that case, message and all */ }
  // The input is read before anything is removed. Deleting first meant a
  // mistyped path or an unreadable briefing destroyed the previous index and
  // then exited 2, so the failure cost state the run never got back.
  let md;
  try {
    md = readFileSync(mdPath, 'utf8');
  } catch (err) {
    process.stderr.write('md-to-items: cannot read ' + mdPath + ': ' + String((err && err.message) || err) + '\n');
    process.exit(2);
  }

  // F-1 (audit of every write site): the file-type test comes FIRST, ahead of
  // the removal below, because that removal is what a non-regular destination
  // would otherwise be replaced by a regular file THROUGH. writeFileSync()
  // opens with O_WRONLY|O_CREAT|O_TRUNC, and open() on a FIFO BLOCKS until a
  // reader appears - for ever, with no output at all - which is the failure N4
  // closed on the read side. This tool is immune to the HANG, because it unlinks
  // --out before it writes; but a caller's pipe was still destroyed rather than
  // refused (measured: exit 0, the pipe gone, a regular index in its place), so
  // the rule is applied where the damage starts.
  //
  // F-6 (fix round 4): the non-blocking open classifies the destination without
  // touching it - no O_CREAT, no O_TRUNC - so this call keeps the two guarantees
  // the removal below and the write later depend on: a caller's pipe is refused
  // before anything is removed, and a run that fails before the write leaves
  // nothing at --out. The window between this open and the write below is where
  // a swapped-in FIFO would have to appear, and the open there is what would
  // block it.
  requireWritableOut(outPath);

  // The index is derived fresh from this run's Markdown, so any previous run's
  // file goes before parsing: a failure below must leave nothing for update to
  // ingest. Removal is forced, so a missing file is not an error.
  try {
    rmSync(outPath, { force: true });
  } catch (err) {
    process.stderr.write('md-to-items: cannot remove ' + outPath + ': ' + String((err && err.message) || err) + '\n');
    process.exit(2);
  }

  // A '## ' heading this parser cannot map used to drop every bullet under it
  // silently - the whole China section vanished from the index when the heading
  // was written in Chinese alone. An unclosed fence is worse: every line after
  // it would be skipped, so the index would silently lose whole sections. Refuse
  // both instead of losing stories.
  const unknown = unknownHeadings(md);
  if (unknown.length) {
    process.stderr.write('md-to-items: unrecognised section heading(s): '
      + unknown.map((h) => 'line ' + h.line + ' "## ' + h.text + '"').join(', ') + '\n'
      + '  Every "## " heading must be a contract section (Top stories, Global, China,'
      + ' Watchlist, Market snapshot, Coverage note, Sources, in either language);'
      + ' an unmapped heading would silently drop its stories from the index.\n');
    process.exit(2);
  }
  // An indented heading is read here as if it sat at column zero, so the index
  // never silently drops a section the gates will refuse anyway: the refusal is
  // the two gates' job, and this parser's job is to lose no story. An unclosed
  // fence is the opposite case - every line after it would be skipped, so the
  // index would lose whole sections without a word - and that is refused here.
  const refusals = fenceProblems(md)
    .concat(structureProblems(md).filter((p) => p.kind !== 'indented-heading'
      && p.kind !== 'story-outside-story-section'));
  if (refusals.length) {
    process.stderr.write('md-to-items: the briefing does not match the output contract:\n');
    for (const l of describeRefusals(refusals)) process.stderr.write('  ' + l + '\n');
    process.stderr.write('  an unclosed code fence would make the rest of the document read'
      + ' as inert, and a story line outside the four story sections has no home in the index.\n');
    process.exit(2);
  }

  const items = [];
  let lineNo = 0;
  let headlineLess = 0;
  let section = '';
  let aspect = '';
  const scan = fenceScan(md);
  for (const raw of scan.lines) {
    lineNo++;
    // F2: a fenced line is inert - it is indexed from nowhere.
    if (scan.inert[lineNo - 1]) continue;
    const rawLine = raw.replace(/\s+$/, '');
    // F31/NEW-4: THE heading reader, the one both gates and the renderer ask,
    // and the only reader in this module. It strips the whole ECMAScript
    // WhiteSpace set and up to three columns of indentation before it reads the
    // marks, so a heading written behind an NBSP, a U+3000 or any other prefix
    // trim() removes is read here as the section it was meant to be. Reading the
    // raw line instead dropped the section from the index - or filed its stories
    // under the previous section with the wrong aspect, without the watch flag -
    // while both gates accepted the document and the renderer published it: a
    // silent loss from the index that feeds #new/#follow-up classification and
    // the watchlist. An indented bullet stays an indented bullet: it is a
    // sub-note, never a story.
    const line = rawLine;
    const heading = readHeading(rawLine);
    if (heading && heading.level === 2) {
      const mapped = sectionOf(heading.text);
      if (mapped === 'top') { section = 'global'; aspect = 'top'; }
      else if (mapped === 'global') { section = 'global'; aspect = ''; }
      else if (mapped === 'china') { section = 'china'; aspect = ''; }
      else if (mapped === 'watch') { section = 'watch'; aspect = 'watch'; }
      else { section = ''; aspect = ''; }
      continue;
    }
    if (heading && heading.level === 3) {
      // A '### ' under '## Top stories' must not overwrite the 'top' aspect:
      // only the Global/China aspect headings re-point it.
      if ((section === 'global' || section === 'china') && aspect !== 'top') aspect = heading.text;
      continue;
    }
    // A story line opens with a bold headline. A bullet that only carries a
    // [src:] reference is not a story, but one that is story-shaped without a
    // headline - '- ** ** - ...' - is named rather than skipped, so it can never
    // be indexed under a title taken from its summary text.
    const storyShaped = /^-\s+\*\*/.test(line);
    if (!section || !isStoryLine(line) || !line.includes('[src:')) {
      if (section && storyShaped && line.includes('[src:')) headlineLess++;
      continue;
    }
    const story = parseStory(line);
    if (!story.title) {
      process.stderr.write('md-to-items: line ' + lineNo + ' looks like a story but carries no headline: '
        + JSON.stringify(line.slice(0, 72)) + '\n');
      continue;
    }
    items.push({
      title: story.title,
      section,
      aspect,
      outlet: story.outlet,
      primaryUrl: story.primaryUrl,
      flags: story.flags,
      watch: section === 'watch',
    });
  }

  if (headlineLess) {
    process.stderr.write('md-to-items: ' + headlineLess + ' story-shaped line(s) in ' + mdPath
      + ' carry no headline; a headline is the story line\'s first element\n');
  }
  if (!items.length) {
    process.stderr.write('md-to-items: no stories parsed from ' + mdPath
      + (headlineLess ? ' - ' + headlineLess + ' story-shaped line(s) carry no headline'
        : ' - expected story lines of the form - **Headline** - Summary. [src:OUTLET](URL)') + '\n');
    process.exit(1);
  }

  // F-6 (fix round 4): the index is written through a descriptor this tool
  // opened O_NONBLOCK|O_CREAT|O_EXCL, so it is the file the tool just created -
  // a FIFO that raced back into the name after the removal above is refused
  // (EEXIST), never blocked on. The mode is the explicit 0600 this write always
  // used: the index is local state, not a deliverable.
  const outFd = requireWritableOut(outPath, { create: true });
  try {
    if (outFd === undefined) {
      writeFileSync(outPath, JSON.stringify(items, null, 2) + '\n', { mode: 0o600 });
    } else {
      try {
        // F-21-2 (fix round 5): writeFileSync on the descriptor loops and
        // throws on a short write; writeSync returned the partial count, so a
        // truncated index was reported as a written one.
        writeFileSync(outFd, JSON.stringify(items, null, 2) + '\n');
      } finally {
        closeSync(outFd);
      }
    }
  } catch (err) {
    process.stderr.write('md-to-items: cannot write ' + outPath + ': ' + String((err && err.message) || err) + '\n');
    process.exit(2);
  }
  process.stdout.write(JSON.stringify({ out: outPath, items: items.length }) + '\n');
}

main();
