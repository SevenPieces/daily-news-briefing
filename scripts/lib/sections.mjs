// The briefing's section grammar, in one place.
//
// Three tools used to carry their own idea of what a section is, and each was
// slightly different. The worst consequence was silence: a heading none of them
// recognised (a Chinese-only '## 中国', a typo) dropped every bullet under it,
// so check-diversity printed 'China: 0 items' and still exited 0, and
// md-to-items dropped every Chinese story from the state index without a word.
//
// So: one recogniser, and an unrecognised '## ' heading is a hard error rather
// than a silent skip. The output contract fixes the section list; a new section
// is a contract change and every caller must be taught about it deliberately.
//
// Zero dependencies, like the rest of scripts/.

// Both halves of a bilingual heading are accepted ('## China / 中国' and the
// Chinese-only '## 中国'), so a heading written in one language still maps.
const ALIASES = new Map([
  ['top stories', 'top'],
  ['今日要闻', 'top'],
  ['global', 'global'],
  ['china', 'china'],
  ['中国', 'china'],
  ['watchlist', 'watch'],
  ['持续关注', 'watch'],
  ['观察', 'watch'],
  ['market snapshot', 'market'],
  ['市场快照', 'market'],
  ['coverage note', 'coverage'],
  ['覆盖说明', 'coverage'],
  ['sources', 'sources'],
  ['来源', 'sources'],
]);

/** Sections that hold story lines; every other known section holds none. */
export const STORY_SECTIONS = new Set(['top', 'global', 'china', 'watch']);

// ---------------------------------------------------------------------------
// Fences (F2). A fenced block is inert to every consumer: the gate that reads
// structure from a fenced line would count a quoted section shape as a real
// section, and the renderer would publish a quoted story line as a story card.
// One toggle lives here, and every consumer asks it.
// ---------------------------------------------------------------------------

/**
 * The fence a line opens, as {char, length, indent}, or null. CommonMark: three
 * or more backticks or tildes, indented at most three spaces. The info string
 * (the language after the fence) follows the fence run. On a tilde fence it may
 * contain backticks and tildes; on a backtick fence it may not contain a
 * backtick (CommonMark 0.30 s4.5). Rejecting the tilde forms used to make a
 * legal fence invisible: the "quoted" story inside it was then content to every
 * consumer, so the renderer published a card no gate could see was quoted.
 */
export function fenceAt(line) {
  const m = /^( {0,3})(\x60{3,}|~{3,})(.*)$/.exec(line);
  if (!m) return null;
  const char = m[2][0];
  const rest = m[3];
  // A backtick fence's info string may not contain a backtick (CommonMark s4.5).
  if (char === '\x60' && rest.includes('\x60')) return null;
  return { char, length: m[2].length, indent: m[1].length, info: rest.trim() };
}

/**
 * Whether a line ends the open fence: the same fence character in a run at
 * least as long. A bare line ends it; a line carrying an info string ends it
 * only when that info string repeats the opener's, i.e. when it is the writer's
 * own delimiter for the block they opened (the CommonMark-legal tilde form
 * '~~~ c~d' ... '~~~ c~d'). A DIFFERENT info string is content: treating it as a
 * close was the F53 defect, where one consumer ended the block there while
 * another read on, and the delivered HTML published cards no gate counted.
 *
 * The predicate is exported because the renderer asks the same question, so the
 * two can never disagree about where a block ends. A fence that never ends is
 * still refused: fenceProblems() names it, because the rest of the document
 * would read as inert.
 */
export function closesFence(open, line) {
  const f = fenceAt(line);
  if (!f || f.char !== open.char || f.length < open.length) return false;
  return f.info === '' || f.info === open.info;
}

/**
 * The document split into lines plus its fence accounting. A fenced line is
 * inert: it is never a heading, never a story line, never counted, never
 * indexed. `inert` marks those lines; `fences` records every block with the
 * line on which it opened; `unclosed` names the opening line of a fence that
 * never closes - an unclosed fence has no defined end, so treating it as
 * content-to-EOF would let a gate exit 0 on a document it cannot account for.
 *
 * Rendering is not affected: the renderer draws the fence as a code block, it
 * simply never reads structure out of it.
 */
export function fenceScan(md) {
  const lines = md.split(/\r?\n/);
  const inert = new Array(lines.length).fill(false);
  const fences = [];
  const unclosed = [];
  let open = null;
  lines.forEach((line, i) => {
    if (open) {
      inert[i] = true;
      if (closesFence(open, line)) { fences.push({ open: open.line, close: i + 1, char: open.char }); open = null; }
      return;
    }
    const f = fenceAt(line);
    if (!f) return;
    inert[i] = true;
    open = { char: f.char, length: f.length, info: f.info, line: i + 1 };
  });
  if (open) unclosed.push(open.line);
  return { lines, inert, fences, unclosed };
}

/** Every fence problem, one per unclosed fence, naming the line it opened on. */
export function fenceProblems(md) {
  return fenceScan(md).unclosed.map((line) => ({
    line,
    kind: 'unclosed-fence',
    text: 'a code fence opened here and never closed, so the rest of the document would read as inert',
  }));
}

/**
 * A lone carriage return is not a line break this grammar can read: every
 * consumer splits on '\r?\n', so a document written with lone CRs is one
 * enormous line to all of them. check-provenance then found no story lines and
 * exited 1 while check-diversity saw no section and still printed DIVERSITY: OK
 * - two gates, one file, two verdicts. Naming the line makes both refuse it
 * together, instead of one refusing a briefing the other called clean.
 */
export function lineEndingProblems(md) {
  return md.split(/\r?\n/).flatMap((line, i) => (line.includes('\r')
    ? [{
      line: i + 1,
      kind: 'lone-carriage-return',
      text: line.trim().slice(0, 72),
    }]
    : []));
}

/**
 * THE content splitter: a document's lines, over the COMPLETE set of Unicode's
 * mandatory line breaks - nothing less, and deliberately nothing more.
 *
 * THE BOUNDARY IS CLOSED BY SPECIFICATION. Unicode's Line_Break property assigns
 * a Mandatory Break (classes BK, CR, LF and NL) to exactly seven code points:
 *
 *     U+000A LF   U+000B VT   U+000C FF   U+000D CR
 *     U+0085 NEL  U+2028 LS   U+2029 PS
 *
 * and this function reads all seven. That list is the whole class, so no further
 * character can be found to read: U+00A0 NBSP (GL), U+180E MVS (GL), U+200B ZWSP
 * (ZW), U+2060 WJ (WJ), U+3000 IDEOGRAPHIC SPACE (BA) and U+FEFF ZWNBSP (WJ) are
 * NOT line breaks in any standard (the parenthesised Line_Break property), and a
 * document whose only separators are one of them is ONE line to every
 * consumer of the shared grammar - guard, gates, renderer and indexer - and such
 * a document genuinely is not briefing-shaped, so recording it stays the
 * ratified floor's accepted price and is NOT a finding. Round 12 wrote "reads
 * every separator here" and "every line break the format can be spelled with";
 * that was measurably FALSE (VT, FF, NEL and those six each still produced a
 * RECORDED run on gate-refused bytes) and the sentence is replaced by this one.
 *
 * TWO deliberate splittings live here, one purpose each:
 *   * THIS one reads a document's CONTENT. A lone carriage return IS a line
 *     break to it, so CR-only bytes are the same document TO THIS FUNCTION and
 *     to every reader that asks it - the same content lines, and through them
 *     the same headings and the same sections - as the same content written
 *     with LF or CRLF, rather than one collapsed line.
 *   * lineEndingProblems() above keeps '/\r?\n/' on purpose. It exists to find
 *     a lone CR and NAME it, and the line carrying the '\r' is where that report
 *     lives: splitting on the lone CR there would leave no line carrying it, the
 *     '.includes' test would never fire, and the gate would stop answering
 *     lone-carriage-return (measured on one CR-only briefing: 1 named cause
 *     under '/\r?\n/', 0 under this splitting).
 * The two are not two spellings of one accident; each is the only splitting
 * that answers its own question, so neither is derived from the other.
 *
 * ONE ASYMMETRY INSIDE THE SEVEN, stated because "the same lines" does not by
 * itself mean "the same headings" to every reader. The set this function splits
 * on is Unicode's mandatory breaks; the vocabulary the SHARED readers normalise
 * with is ECMASCRIPT_WHITESPACE below, the ECMAScript WhiteSpace set - and
 * U+0085 NEL is the ONLY one of the seven in the first and not the second:
 * /\s/.test('\u0085') is false while it is true for the other six, and
 * ('x' + '\u0085').trim() is not 'x', so a RAW, UNSPLIT line "## Global\u0085"
 * is the heading text "Global\u0085" to readHeading() and sectionOf() answers
 * null where the same line without the NEL answers "Global"/"global". The
 * asymmetry is real at the byte level (fix-round-14 measurement,
 * .hardening/fix-round-14-impl/out-nel-asym.txt, sections A and B).
 *
 * IT HAS NO CLI-VISIBLE EFFECT TODAY, and that is measured, not assumed. This
 * function is what the GUARD splits with, so the guard never hands a raw
 * NEL-terminated line to a reader: for all SEVEN mandatory breaks used as a
 * document's only line break, the guard's heading-text list and its
 * contractSection count are BYTE-IDENTICAL to the LF control's (7 of 7
 * identical, 7 of 7 contract sections, CLI exit 2 with the state untouched in
 * every row). Poisoning needs a raw, unsplit line, which only the GATES' own
 * readers see - and there it is FAIL-CLOSED: a stray NEL can only make a
 * heading UNMAPPED to the shared readers (measured: a "## " heading with a
 * trailing NEL carries unmapped-section among its causes), never map one the
 * gates refused, so the gates refuse the document and the guard - which does
 * read the split line, because sections.length >= 2 decides - refuses the run
 * (exit 2, nothing written) as well. U+0085 is deliberately NOT added to
 * ECMASCRIPT_WHITESPACE: that constant is the vocabulary the GATES read with,
 * so widening it would change gate verdicts.
 *
 * THE GUARD DELIBERATELY READS MORE THAN THE SHARED READERS. CommonMark's line
 * endings are LF, CR and CRLF, and lineEndingProblems() keeps its '/\r?\n/'
 * split, so of the seven mandatory breaks only a lone CR is a spelling the GATES
 * can refuse by name (D13, lone-carriage-return); VT, FF, NEL, LS and PS are not
 * CommonMark line endings, so the gates see one line and refuse the document for
 * the structure the spelling leaves missing, and they gain no refusal kind for
 * any of them. The guard's duty is the opposite one: it must never be blind to a
 * document the gates rule on, so it reads EVERY mandatory break and the gates'
 * verdict then governs the record. That asymmetry is deliberate and is the same
 * one titleHeadingBeyondColumns() carries for columns: the guard reads wider
 * than the shared readers, on purpose, so it cannot answer "not the run's
 * document" about a document the gates refused.
 *
 * WHY U+2028, U+2029, VT, FF AND NEL ARE HERE AND NOT IN THE GATES.
 * Round 12 measured it for the first two (SA-25-1) and round 13 for the rest
 * (SA-26-2), both through the shipped CLI: a refused briefing respelled with one
 * of these as its only line break was ONE line to this guard - contentLines()
 * answered 1, titleHeadingBeyondColumns() answered null because the '.' in
 * /^#\s+(.*)$/ cannot cross the separator and the trailing '$' then fails, and
 * no line carried an H2 - so isBriefingDocument() was false, the document was
 * never a candidate, and the run was RECORDED (exit 0, lastBriefingDate
 * advanced, before the fix) on bytes gateVerdict() refused with 8 causes. VT, FF
 * and NEL produced the IDENTICAL row and the identical cause list as U+2028, so
 * they are the same fail-open reached by another spelling and this function
 * reads them too.
 */
export function contentLines(md) {
  return String(md).split(/\r\n|\r|\n|\u2028|\u2029|\u000b|\u000c|\u0085/);
}

/**
 * The legacy spelling of a heading's text, retained ONLY because
 * tests/sections.test.mjs imports it; no script under scripts/ calls it, and it
 * is no longer a reader of its own. Its answer is readHeading()'s - the single
 * reader every gate, the indexer and the renderer ask - restricted to the
 * column-zero spelling that test pins, so the divergences the old
 * implementation carried (a trailing U+2028/U+2029, an NBSP prefix, an indented
 * run) cannot come from this function any more. structureProblems(), its last
 * consumer in a gate, asks readHeading() directly (F2).
 */
export function headingText(line) {
  const heading = readHeading(line);
  return heading !== null && /^#{2,3}[^\S\n]/.test(String(line)) ? heading.text : null;
}

/**
 * The ECMAScript WhiteSpace set, as one character class: exactly what
 * String.prototype.trim() strips (TAB, VT, FF, SP, NBSP, ZWNBSP, the Zs
 * category and the two line separators). It lives here because the readers of a
 * heading must ask one question, and trim() was the other question.
 */
const ECMASCRIPT_WHITESPACE = /[\t\n\v\f\r \u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]/;

/**
 * THE shared prefix scan: where a line's content begins, and how many
 * indentation COLUMNS the prefix consumed. A space and a tab each consume one
 * column (as they do in indentColumns()); every other ECMAScript WhiteSpace
 * code point is skipped WITHOUT consuming a column - exactly what the old
 * in-line scan did. This primitive REPORTS the measure and applies no bound of
 * its own, so every title and heading reader starts from the same
 * normalisation; the >3 bound belongs to contentLine() alone, the one reader
 * that means CommonMark's indented code block.
 *
 * The old reader stripped only ' ', '\t' and U+FEFF, while declaredSections()
 * and its siblings asked trim(): one NBSP (or U+3000, U+2009, U+2007, U+202F,
 * U+000B, U+000C, U+2028, U+2029) before "## " made the same line a heading to
 * one reader and a paragraph to the other, so the note, duplicate and
 * structure rules were disarmed while the renderer published the heading as
 * prose. They are not indentation columns: a heading behind any number of them
 * is the heading the writer meant, so every reader sees it and may refuse it.
 *
 * @returns {{columns: number, index: number}}
 */
function contentPrefix(line) {
  const text = String(line);
  let i = 0;
  let columns = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === ' ' || ch === '\t') {
      columns++;
      i++;
      continue;
    }
    if (!ECMASCRIPT_WHITESPACE.test(ch)) break;
    i++;
  }
  return { columns, index: i };
}

/**
 * The line with the prefix that is not content removed: contentPrefix()'s
 * normalisation, bounded at three columns. Up to three columns of indentation
 * are not content, and four or more COLUMNS is CommonMark's indented code
 * block, so there is no heading there and this returns null. Every other
 * white-space character is stripped without consuming a column.
 */
function contentLine(line) {
  const text = String(line);
  const { columns, index } = contentPrefix(text);
  return columns > 3 ? null : text.slice(index);
}

/** A line's content with NO column bound: contentPrefix()'s own slice. */
function bareLine(line) {
  const text = String(line);
  return text.slice(contentPrefix(text).index);
}

/**
 * THE H1 test, asked of an already prefix-stripped line: "# " plus the title,
 * or null. Both title readers below ask this one, so they cannot disagree
 * about the text inside the columns where they overlap.
 */
function titleOfBareLine(bare) {
  const m = /^#\s+(.*)$/.exec(bare.replace(/\s+$/, ''));
  return m ? m[1].trim() : null;
}

/**
 * The heading a raw line is, as {level, text}, or null. THE heading reader: the
 * gates and scripts/render-html.mjs all ask the question here, so a heading
 * written behind a BOM or one to three spaces of indentation is the heading it
 * was meant to be to every one of them.
 *
 * A trailing line terminator is not part of the heading line. A heading whose
 * last character is U+2028 or U+2029 matched neither this reader nor the gates'
 * raw-line read, while scripts/md-to-items.mjs and scripts/render-html.mjs each
 * stripped trailing whitespace before asking - so one document read as a
 * doubled section to the indexer and the renderer (published twice) and as no
 * heading at all to both gates, and a moved heading read as the section it
 * names to two consumers and as a missing section to the gates. The reader
 * normalises the trailing whitespace itself, so every consumer asks one
 * question. Only the terminators '.', this pattern's '.*' cannot cross are
 * affected ('\n', '\r', U+2028, U+2029); every other trailing run is inside
 * the match and already trimmed below.
 *
 * Two readings used to disagree about what a heading is, and the gap was a
 * route. coverageNoteProblems() tested the RAW line, so an indented or
 * BOM-prefixed "## Coverage note / 覆盖说明" opened no note: every note rule -
 * the bullet shape, the 200 bound, the marker rule, the empty-note rule - was
 * skipped for the whole section while the structural half of the same gate read
 * the heading at its indent and counted the section. The renderer's own reading
 * dropped the BOM form entirely, so the section vanished from the artifact the
 * gates called acceptable. One reader, and none of those gaps exists.
 */
export function readHeading(line) {
  const bare = contentLine(line);
  if (bare === null) return null;
  const m = /^(#{2,3})\s+(.*)$/.exec(bare.replace(/\s+$/, ''));
  if (m) return { level: m[1].length, text: m[2].trim() };
  // A heading whose text is ONLY whitespace ('## ' followed by one or more
  // ECMAScript white-space code points and nothing else, D12-V-1). Stripping
  // the trailing run - which this reader does to tell a trailing line
  // terminator from content - left the bare marks, which match nothing above,
  // so the line read as a paragraph and was absorbed into the section above it
  // in silence. It is an empty-text section heading: no section maps it, so
  // structureProblems() refuses it by name like any other heading this grammar
  // cannot map, and the reader that answers is still this one.
  const marksOnly = /^(#{2,3})\s+$/.exec(bare);
  return marksOnly ? { level: marksOnly[1].length, text: '' } : null;
}

/**
 * The document's H1 title line, read through THE heading reader's own prefix
 * normalisation (contentLine): the whole ECMAScript WhiteSpace set and up to
 * three columns of indentation are removed before the marks are read, exactly as
 * they are for a "## " section heading. The renderer kept a private
 * `startsWith('# ')` test for the title while both gates read every heading
 * through this module (F9-4): an indented, BOM+space or NBSP-prefixed title line
 * was still the document's title to the gates - they accept the document and
 * never refuse the line - but the renderer published its default <h1> and
 * re-published the real title as a paragraph. The two title consumers in
 * scripts/render-html.mjs ask this one function, so the title the artifact
 * carries is the title the reader sees at any prefix.
 *
 * @returns {string|null} the title text, or null when the line is not an H1.
 */
export function titleHeading(line) {
  const bare = contentLine(line);
  if (bare === null) return null;
  return titleOfBareLine(bare);
}

/**
 * THE guard's title reader: the document's H1 read through the SAME prefix
 * normalisation as titleHeading() - a UTF-8 BOM and the rest of the ECMAScript
 * WhiteSpace set skipped without consuming a column, a space or a tab consuming
 * one - and with NO column bound.
 *
 * The two readers differ in exactly one respect, and the difference is
 * stated here so it cannot be read as a bounded window. titleHeading() stops
 * at three columns because four or more is CommonMark's indented code block,
 * which is the right bound for asking what a document's CONTENT is. It is not
 * the right bound for this guard, whose whole job is to rule on the document
 * the gates already refused however that document is shaped. So the tolerance
 * here BEGINS at the first column the shared bounded reader drops - four - and
 * is NOT bounded above: measured end-to-end through the shipped CLI, this
 * reader identifies a refused document whose H1 sits at 4, 5, 8 and 40 columns
 * and behind a single tab, and behind a BOM or an NBSP followed by any of those
 * columns. Whenever the bound is not reached this returns the same text
 * titleHeading() returns, so the two never disagree inside it.
 *
 * @returns {string|null} the title text, or null when the line is not an H1.
 */
export function titleHeadingBeyondColumns(line) {
  return titleOfBareLine(bareLine(line));
}

/** 'top' | 'global' | 'china' | 'watch' | 'market' | 'coverage' | 'sources' | null. */
export function sectionOf(heading) {
  const text = String(heading).trim();
  const english = text.split('/')[0].trim().toLowerCase();
  if (ALIASES.has(english)) return ALIASES.get(english);
  const whole = text.toLowerCase();
  return ALIASES.has(whole) ? ALIASES.get(whole) : null;
}

/**
 * "This bullet is meant to be a story": a NON-indented '- ' bullet that either
 * opens with a bold headline or carries a real [src:...](url) reference.
 * Indented bullets are sub-notes, never stories.
 *
 * This is deliberately wider than the contract's grammar, so that a bullet that
 * is neither - a story line written without its bold headline, or one whose src
 * has no timestamp - can be REPORTED as malformed instead of being skipped.
 * Skipping was the original defect: check-diversity counted nothing and still
 * printed OK.
 */
export function looksLikeStory(line) {
  if (!line.startsWith('- ')) return false;
  return /^-\s+\*\*/.test(line) || hasSourceRef(line);
}

/**
 * The contract's story line: '- **Headline** - Summary. [src:...]'. The bold
 * headline is mandatory - a bullet that only happens to contain a [src:] link
 * is not a story, and indexing it as one put a garbage title in the state index.
 */
export function isStoryLine(line) {
  // The bold headline must carry something: '- ** ** - summary' used to match
  // ('.' accepts a space), and md-to-items then fell back to the summary text as
  // the title, putting '- summary.' in the state index as a headline.
  return /^- \*\*(?!\s*\*\*).+?\*\*/.test(line);
}

/**
 * Whether the line carries a real [src:...](url) reference. Stricter than a
 * bare 'includes("[src:")' on purpose: prose that merely mentions the marker -
 * a Coverage-note bullet explaining the grammar - must not read as a story.
 */
export function hasSourceRef(line) {
  return /\[src:[^\]]*\]\(/.test(line);
}

/** The [src:OUTLET YYYY-MM-DD HH:MM](url) reference, or null. */
export function sourceRef(line) {
  const m = /\[src:(.+?)\s+\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.exec(line);
  return m ? m[1].trim() : null;
}

/**
 * Every '## ' heading in document order, with its mapped section (may be null).
 * Fenced lines are inert, so a quoted section shape is not a heading.
 */
export function headings(md) {
  const found = [];
  const scan = fenceScan(md);
  scan.lines.forEach((line, i) => {
    if (scan.inert[i]) return;
    const heading = readHeading(line);
    if (!heading || heading.level !== 2) return;
    found.push({ line: i + 1, text: heading.text, section: sectionOf(heading.text) });
  });
  return found;
}

/**
 * Fail loudly on a '## ' heading that maps to nothing. Returns the offending
 * headings; callers print them and exit 2.
 */
export function unknownHeadings(md) {
  return headings(md).filter((h) => h.section === null);
}

// ---------------------------------------------------------------------------
// The contract's closed aspect set (F32) and its completeness rule (F1b).
// reference/output-contract.md fixes both lists; a heading outside them is a
// contract change, not a style choice, and a heading inside them is required
// whether or not the aspect is quiet.
// ---------------------------------------------------------------------------

/** Global's seven declared aspects, in the contract's order. */
export const GLOBAL_ASPECTS = ['Economy', 'Politics', 'Business', 'Tech', 'Foreign affairs', 'Military', 'Social'];

/** China's seven declared aspects, in the contract's order. */
export const CHINA_ASPECTS = ['经济', '时政', '商业', '科技', '外交', '军事', '社会'];

/** The declared aspect list for a story section, or null for any other section. */
export function contractAspects(section) {
  if (section === 'global') return GLOBAL_ASPECTS;
  if (section === 'china') return CHINA_ASPECTS;
  return null;
}

/**
 * The seven contract sections in the order reference/output-contract.md fixes
 * them (its Markdown-structure block): Top stories, Market snapshot, Global,
 * China, Watchlist, Coverage note, Sources.
 */
export const SECTION_ORDER = ['top', 'market', 'global', 'china', 'watch', 'coverage', 'sources'];

/** The contract label a section is named by, whichever half of it a writer writes. */
const SECTION_LABEL = {
  top: 'Top stories / 今日要闻',
  market: 'Market snapshot / 市场快照',
  global: 'Global',
  china: 'China / 中国',
  watch: 'Watchlist / 持续关注',
  coverage: 'Coverage note / 覆盖说明',
  sources: 'Sources / 来源',
};

/**
 * The declared section headings, in the contract order (F1a). Nothing enforced
 * the ORDER of the seven '## ' sections: every adjacent swap, and the whole
 * list reversed, passed both gates 0/0 while the reader got the market table
 * before the stories it explains and the Coverage note before the sections it
 * covers. The rule is the aspect-order rule one level up, and it reads the same
 * way: the sections a document declares, in the order their headings first
 * appear, must be the contract order restricted to that set, so a briefing that
 * is legitimately missing a section (2026-10-04 and 2026-10-06 carry no
 * Watchlist) is still refused only for the missing section, never for order.
 *
 * @returns {{line: number, kind: string, text: string, expected: string}[]}
 */
export function sectionOrderProblems(md) {
  const scan = fenceScan(md);
  const found = [];
  scan.lines.forEach((line, i) => {
    if (scan.inert[i]) return;
    // THE heading reader, so a section written behind a BOM, a tab or up to
    // three columns is ordered by the section it names.
    const heading = readHeading(line);
    if (!heading || heading.level !== 2) return;
    const key = sectionOf(heading.text);
    if (key === null || found.includes(key)) return;   // a repeat is the duplicate rule's business
    found.push(key);
  });
  // Option A: order is a property of a document that declares the whole
  // contract. A document missing a section is refused for what it lacks, never
  // for the order of the subset it happens to keep - the reading this rule
  // already gave a briefing legitimately missing one section (2026-10-04 and
  // 2026-10-06 carry no Watchlist). With the fragment carve-out gone there is no
  // shape for which the two readings differ: a Global+China-only document is
  // refused for its four missing sections whatever order the two it declares are
  // written in (F12-V-1/D2).
  if (!SECTION_ORDER.every((key) => found.includes(key))) return [];
  const expected = SECTION_ORDER.filter((key) => found.includes(key));
  if (found.join('\u0000') === expected.join('\u0000')) return [];
  return [{
    line: 0,
    kind: 'section-out-of-order',
    text: found.map((key) => SECTION_LABEL[key]).join(', '),
    expected: expected.map((key) => SECTION_LABEL[key]).join(', '),
  }];
}

/**
 * Validate every '### ' heading under Global and China against the contract's
 * closed set for its section. An aspect heading outside the set is named: a
 * misspelled or invented aspect used to be indexed verbatim and pass every gate.
 *
 * @returns {{line: number, kind: string, text: string}[]}
 */
export function aspectProblems(md) {
  const problems = [];
  const scan = fenceScan(md);
  let sectionKey = null;
  // The declared aspects each section declares, in document order, so the
  // contract's order and its multiplicity are checked as well as its membership.
  const declared = { global: [], china: [] };
  scan.lines.forEach((line, i) => {
    if (scan.inert[i]) return;
    // THE heading reader: an aspect heading is the heading it was meant to be
    // behind a space, a tab, a BOM or any other ECMAScript white-space prefix, so
    // a misspelled one is named whichever of those it sits behind.
    const heading = readHeading(line);
    if (heading && heading.level === 2) { sectionKey = sectionOf(heading.text); return; }
    if (!heading || heading.level !== 3) return;
    const allowed = contractAspects(sectionKey);
    if (!allowed) return;
    // An aspect heading indented up to three columns is refused by
    // structureProblems, but it is still validated here so a misspelled aspect is
    // named whichever column it sits in. Four or more columns is CommonMark's code
    // block and is not a heading to any reader (structureProblems names it).
    const text = heading.text;
    if (!allowed.includes(text)) {
      problems.push({
        line: i + 1,
        kind: 'unknown-aspect',
        text,
        section: sectionKey === 'global' ? 'Global' : 'China / 中国',
        expected: allowed.join(', '),
      });
      return;
    }
    declared[sectionKey].push(text);
  });
  for (const [key, label] of [['global', 'Global'], ['china', 'China / 中国']]) {
    const written = declared[key];
    if (written.length === 0) continue;
    const contract = contractAspects(key);
    // Multiplicity: the closed set admits each heading once, and a repeated
    // heading also inflates the section's item count in every reader.
    const counts = new Map();
    for (const aspect of written) counts.set(aspect, (counts.get(aspect) || 0) + 1);
    for (const [aspect, n] of counts) {
      if (n > 1) {
        problems.push({ line: 0, kind: 'duplicate-aspect', text: aspect, section: label, count: n });
      }
    }
    // Order: "Both sections use the same aspect order" (reference/output-contract.md).
    // The aspects a side declares, in the order they appear, must be the contract
    // order restricted to that set; a reversed or shuffled run is refused.
    const order = [...new Set(written)];
    const expected = contract.filter((aspect) => order.includes(aspect));
    if (order.join('\u0000') !== expected.join('\u0000')) {
      problems.push({
        line: 0,
        kind: 'aspect-out-of-order',
        text: order.join(', '),
        section: label,
        expected: expected.join(', '),
      });
    }
  }
  // A section heading appears exactly once (A2, R3). 'opened[key]' was a boolean
  // and 'seen[key]' accumulated across every occurrence, so splitting a section in
  // two - each half carrying part of the aspect list - satisfied completeness
  // and order while the renderer published the section twice, cards and all.
  //
  // EVERY mapped section is counted, not only Global and China: the counter used
  // to test two keys, so a doubled Coverage note, Top stories, Market snapshot,
  // Watchlist or Sources heading passed both gates while the renderer emitted
  // the section twice - two "## Sources" lists, two Coverage notes, two market
  // tables in one artifact. A heading that maps to nothing is not counted here;
  // structureProblems() already refuses it by name.
  const opened = new Map();
  scan.lines.forEach((line, i) => {
    if (scan.inert[i]) return;
    const heading = readHeading(line);
    if (!heading || heading.level !== 2) return;
    const key = sectionOf(heading.text);
    if (key === null) return;
    const at = opened.get(key);
    if (at) { at.count++; return; }
    opened.set(key, { label: heading.text, count: 1 });
  });
  for (const { label, count } of opened.values()) {
    if (count > 1) {
      problems.push({ line: 0, kind: 'duplicate-section', text: label, section: label, count });
    }
  }
  return problems;
}

/**
 * The mapped sections the document declares, ignoring fenced lines.
 *
 * @returns {Set<string>}
 */
function declaredSections(scan) {
  const keys = new Set();
  scan.lines.forEach((line, i) => {
    if (scan.inert[i]) return;
    // THE heading reader, never trim(): trim() stripped a white-space prefix
    // readHeading() did not, so a section written behind one NBSP was "declared"
    // here while every rule that reads the section was skipped.
    const heading = readHeading(line);
    if (!heading || heading.level !== 2) return;
    const key = sectionOf(heading.text);
    if (key) keys.add(key);
  });
  return keys;
}

/**
 * Option A: every document these rules read is held to the whole contract on
 * the document itself, so there is no arming heuristic left.
 *
 * The completeness rule and the mandatory-Coverage-note rule used to be armed
 * by isBriefingDocument(), which inferred "this is a briefing" from content
 * shapes: a declared section outside the two story sections, a missing story
 * section, or a line no declared section claimed. Every one of those signals is
 * something a writer chooses, and each could be arranged so that the document
 * declared only Global, China and the note - the four other sections deleted
 * outright, their content reshaped to prose or bullets, or moved behind a fence
 * where every line is inert - and both gates exited 0 on a three-section
 * artifact (SR-A1 HIGH, A2 MED). A declaration is a heading a writer can delete;
 * a shape is a shape a writer can rewrite.
 *
 * A document that declares only part of the contract is therefore INVALID,
 * whatever its content shapes are: the sections it never declares are named and
 * it is refused, and the only document both gates accept is one that declares
 * all seven. The one rule that still reads the declared set is the section-order
 * rule, and it applies only when the whole set is declared (see
 * sectionOrderProblems()).
 */

/**
 * The Coverage note's heading is mandatory in a briefing (A1). The note's fixed
 * part is a deliverable the contract requires, and no rule required the heading
 * that opened it: fencing or deleting "## Coverage note / 覆盖说明" left the
 * note's line grammar unenforced. Whether the note is deleted, fenced, or fenced
 * away with the end of the document, a document that declares the rest of the
 * contract without it is refused here.
 *
 * Under Option A this rule is armed on the document itself, exactly as the
 * completeness rule is: no declared-set condition and no content shape is left
 * to switch it off. A document that never declares the note declares only part
 * of the contract, and is refused.
 *
 * @returns {{line: number, kind: string, text: string, section: string}[]}
 */
export function coverageNoteHeadingProblems(md) {
  const scan = fenceScan(md);
  if (declaredSections(scan).has('coverage')) return [];
  return [{
    line: 0,
    kind: 'coverage-note-missing',
    text: 'Coverage note / 覆盖说明',
    section: 'Coverage note / 覆盖说明',
  }];
}

/**
 * Every declared aspect heading must appear under its section, quiet or not
 * (F1b). A heading the run never wrote is named with its section, so a silent
 * omission cannot pass as a shorter briefing.
 *
 * The rule applies to every document the gates are asked to read. It used to
 * return early unless some non-inert line mapped to the Coverage-note section,
 * so deleting or fencing that ONE heading disarmed it completely: with "##
 * Global" also gone both gates exited 0 on a section-less briefing, and with
 * Global intact the mandatory note left the document in silence (A1). The
 * declared-set and content-shape arming is gone (Option A), so no heading a
 * writer removes and no content shape a writer rewrites can disarm it.
 *
 * A section that never appears at all is named once as a missing section rather
 * than as fourteen separate missing headings.
 *
 * @returns {{line: number, kind: string, text: string, section: string}[]}
 */
export function missingAspectProblems(md) {
  const scan = fenceScan(md);
  const seen = { global: [], china: [] };
  const opened = { global: false, china: false };
  let sectionKey = null;
  scan.lines.forEach((line, i) => {
    if (scan.inert[i]) return;
    const heading = readHeading(line);
    if (heading && heading.level === 2) {
      sectionKey = sectionOf(heading.text);
      if (sectionKey === 'global' || sectionKey === 'china') opened[sectionKey] = true;
      return;
    }
    if (!heading || heading.level !== 3) return;
    if (sectionKey === 'global' || sectionKey === 'china') seen[sectionKey].push(heading.text);
  });
  const problems = [];
  for (const [key, label] of [['global', 'Global'], ['china', 'China / 中国']]) {
    // A section the briefing never opened is a missing section, named once: the
    // whole point of the rule is that a briefing carries both, and "no
    // '## Global' at all" used to pass every gate as a shorter briefing. Only a
    // section that DOES appear has its headings named one by one - and when it
    // appears with none of its seven headings, that too is the rule firing
    // rather than a silence (the "seen[key] is empty" bail-out was the defect).
    if (!opened[key]) {
      problems.push({ line: 0, kind: 'missing-section', text: label, section: label });
      continue;
    }
    const present = new Set(seen[key]);
    for (const aspect of contractAspects(key)) {
      if (!present.has(aspect)) {
        problems.push({ line: 0, kind: 'missing-aspect', text: aspect, section: label });
      }
    }
  }
  return problems;
}

/**
 * The other four of the contract's seven sections are required in their own
 * right (NEW-1): Top stories, Market snapshot, Watchlist and Sources. The
 * completeness rule above covers Global and China; coverageNoteHeadingProblems()
 * covers the Coverage note; no rule covered these four, so deleting any ONE of
 * them - its heading line alone, or the heading and the whole section - left a
 * document both gates accepted 0/0 and the renderer published without it. Two
 * delivered briefings (2026-10-04 and 2026-10-06) carry no "## Watchlist"
 * heading and no rule said so: the Watchlist flag then comes from nowhere, and a
 * deleted Market snapshot or Sources list reads as a shorter briefing rather
 * than as the missing section it is.
 *
 * Under Option A the four are required unconditionally, on the document itself:
 * a document that declares only part of the contract is INVALID, so there is no
 * declared-heading commitment and no content shape left to arm the rule with.
 * The old arming was exactly the hole (SR-A1 HIGH, A2 MED): naming one of the
 * four, or carrying a market row or a Sources entry the declared sections did
 * not claim, was needed before the rule looked - so deleting the four heading
 * LINES and then deleting, reshaping or fencing their content left a document
 * that declares three sections, carries a briefing's whole content, and passed
 * both gates 0/0. Every one of those routes now names the same four missing
 * sections, and a section is named once, by its contract label, whichever half a
 * writer writes.
 *
 * @returns {{line: number, kind: string, text: string, section: string}[]}
 */
export function missingSectionProblems(md) {
  const scan = fenceScan(md);
  const keys = declaredSections(scan);
  const own = [['top', 'Top stories / 今日要闻'], ['market', 'Market snapshot / 市场快照'],
    ['watch', 'Watchlist / 持续关注'], ['sources', 'Sources / 来源']];
  const problems = [];
  for (const [key, label] of own) {
    if (!keys.has(key)) problems.push({ line: 0, kind: 'missing-section', text: label, section: label });
  }
  return problems;
}

// ---------------------------------------------------------------------------
// The Sources list's content (F9-1). reference/output-contract.md fixes what
// "## Sources" carries: one line per distinct outlet label cited anywhere in the
// briefing as a [src:] or an [alt:], one line per label, with no repeats. The
// heading was required (missingSectionProblems) and its BODY was not, so an
// empty Sources list - or a list that omitted an outlet the briefing cited -
// passed both gates while the deliverable cited outlets and listed none.
//
// The rule is armed on the document's own citations, never on a shape a writer
// picks: any briefing that cites an outlet carries that outlet's line, whatever
// its content shapes are. The entry's shape is read leniently - the contract's
// "- Label - URL" spelling is recognised, and any other bullet under the section
// is read for the label it opens with rather than refused, because the refusal
// this rule owes the reader is a missing outlet, not punctuation.
//
// The first-appearance ORDER clause IS enforced (F13): the Sources lines must
// appear in the order each label is first cited. A relocation of section content
// is a legal edit that changes citation order, so a relocated briefing carries
// its Sources list in the new order; the URL clause below stays set-based.
// ---------------------------------------------------------------------------

/**
 * Every outlet reference a briefing makes, in document order: each
 * [src:LABEL ...](URL) and [alt:LABEL](URL) outside "## Sources", carrying the
 * URL it was cited with. Fenced lines are inert, so a quoted reference is not a
 * citation. A [src:] label has its timestamp removed the way sourceRef() reads
 * it; [find:] carries a search query, not an outlet, so it is not a citation.
 *
 * @returns {{label: string, url: string}[]}
 */
export function citedOutletRefs(md) {
  const scan = fenceScan(md);
  const out = [];
  let inSources = false;
  scan.lines.forEach((line, i) => {
    if (scan.inert[i]) return;
    const heading = readHeading(line);
    if (heading && heading.level === 2) { inSources = sectionOf(heading.text) === 'sources'; return; }
    if (inSources) return;
    for (const m of line.matchAll(/\[(src|alt):([^\]]*)\]\(([^)]*)\)/g)) {
      let label = m[2].trim();
      if (m[1] === 'src') label = label.replace(/\s+\d{4}-\d{2}-\d{2}(?:\s+\d{2}:\d{2})?\s*$/, '').trim();
      if (label) out.push({ label, url: m[3].trim() });
    }
  });
  return out;
}

/** The distinct outlet labels cited, in first-appearance order. */
export function citedOutletLabels(md) {
  const out = [];
  for (const ref of citedOutletRefs(md)) if (!out.includes(ref.label)) out.push(ref.label);
  return out;
}

/**
 * Every URL the briefing cites for a label, outside "## Sources", as a
 * Map<label, Set<url>>: the label's primary [src:] URL and its [alt:] URLs.
 *
 * The contractual URL clause ("the URL is the first URL cited for that label")
 * is enforced against this SET, not against the first URL in document order:
 * relocating a section's content is a legal edit that changes which citation
 * comes first, so a first-in-document-order check would refuse the accepted
 * relocation shape.
 *
 * @returns {Map<string, Set<string>>}
 */
export function citedOutletUrls(md) {
  const map = new Map();
  for (const ref of citedOutletRefs(md)) {
    if (!map.has(ref.label)) map.set(ref.label, new Set());
    if (ref.url) map.get(ref.label).add(ref.url);
  }
  return map;
}

/**
 * The label-only suffixes the site comparison may treat as a public suffix. The
 * corpus' hosts are Chinese and Taiwanese, so the two-label registry suffixes
 * ("com.cn", "gov.cn", "com.tw", ...) are the ones a bare "last two labels"
 * rule would mis-read as a domain: without this list "www.news.gov.hk" would
 * reduce to "gov.hk" and "www.gmw.cn" to "cn", which match each other and every
 * other Chinese host.
 */
const MULTI_LABEL_SUFFIX = new Set([
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'me.uk', 'net.uk', 'sch.uk',
  'com.cn', 'net.cn', 'org.cn', 'gov.cn', 'edu.cn', 'ac.cn',
  'com.hk', 'org.hk', 'net.hk', 'edu.hk', 'gov.hk',
  'com.tw', 'org.tw', 'net.tw', 'edu.tw', 'gov.tw',
  'com.au', 'org.au', 'net.au', 'edu.au', 'gov.au',
  'co.jp', 'or.jp', 'ne.jp', 'go.jp', 'ac.jp',
  'com.sg', 'org.sg', 'net.sg', 'edu.sg', 'gov.sg',
  'com.my', 'org.my', 'net.my', 'edu.my', 'gov.my',
  'co.kr', 'or.kr', 'go.kr', 'ne.kr',
  'co.nz', 'org.nz', 'net.nz', 'govt.nz',
  'com.br', 'org.br', 'net.br', 'gov.br',
  'co.in', 'org.in', 'net.in', 'gov.in', 'ac.in',
  'com.mx', 'org.mx', 'net.mx', 'gob.mx',
  'com.ru', 'org.ru', 'net.ru', 'gov.ru',
]);

/** Every label of a host is a host label this comparison may read. */
function isLabelOnly(host) {
  return host.split('.').every((label) => /^[a-z0-9-]+$/.test(label));
}

/**
 * Every suffix a host carries, most specific first: "www.fj.chinanews.com.cn"
 * gives "www.fj.chinanews.com.cn", "fj.chinanews.com.cn", "chinanews.com.cn",
 * "com.cn", "cn". This is the reading of "suffix-aware" the Sources URL clause
 * needs - the answer to "is this URL on the site the outlet was cited on?"
 * written as "do the two hosts share a suffix that names a site rather than a
 * registry?" - and it needs no public-suffix table to be safe, because the
 * intersection test below only ever accepts a shared suffix that is a WHOLE
 * registrable name of at least two labels.
 *
 * An empty array means the host is not readable as a host at all and it matches
 * nothing.
 *
 * @returns {string[]}
 */
function hostSuffixes(host) {
  const h = String(host).toLowerCase();
  if (!h || !h.includes('.') || !isLabelOnly(h)) return [];
  const labels = h.split('.');
  const out = [];
  for (let i = 0; i < labels.length; i++) out.push(labels.slice(i).join('.'));
  return out;
}

/**
 * A URL's host as the site's own name: lower-cased, without the port the
 * authority may carry, and without the terminal dot of a fully-qualified name.
 * "https://example.com:8443/a" -> "example.com"; "https://example.com./a" ->
 * "example.com"; "https://sub.example.co.uk/a" -> "sub.example.co.uk".
 *
 * Everything else is kept as the WHATWG parser produced it. A host that is not
 * a name (an IP literal, an empty authority) is passed through and hostSuffixes()
 * refuses it, which is the same answer as before this normalisation.
 *
 * @returns {string}
 */
function normalHost(url) {
  return url.hostname.toLowerCase().replace(/\.+$/, '');
}

/**
 * Whether two URLs' hosts are the same SITE, for the Sources URL clause: whether
 * the two hosts share a suffix that is a site in its own right, not a registry
 * suffix shared by unrelated organisations.
 *
 * A shared suffix counts as a site when it is a whole name of at least two
 * labels and is not a two-label registry suffix ("gov.cn", "com.cn", "co.uk",
 * "com.tw"). That accepts the shapes a legitimate producer writes -
 * "m.gmw.cn" / "www.gmw.cn", "sc.news.gov.hk" / "www.news.gov.hk",
 * "www.fj.chinanews.com.cn" / "www.chinanews.com.cn", "news.cnr.cn" /
 * "finance.cnr.cn" - because in each pair one host is the other with a leading
 * label added, so the shorter host IS the shared suffix and it is a site.
 *
 * It refuses what the clause exists for: "m.gmw.cn" / "m.gmw.cn.evil.test"
 * shares no multi-label suffix but "gmw.cn" (the spoof's "gmw.cn.evil.test"
 * does not host it as a suffix), "m.gmw.cn" / "totally.example" shares nothing
 * but "example", and "www.fmprc.gov.cn" / "china-embassy.gov.cn" shares nothing
 * but the registry suffix "gov.cn" - two different organisations under one
 * registry are not one site.
 *
 * The one same-outlet shape the suffix test alone cannot see is the outlet's
 * own sibling national domain, "www.bbc.com" / "www.bbc.co.uk": no shared
 * suffix, but the same registrable LABEL under two different registry suffixes.
 * It is accepted by the second clause, which reads the pair only from the
 * curated registry record (SIBLING_ORGANISATIONS) and additionally requires the
 * suffixes to be readable registry suffixes and the top-level domains to differ
 * - so "www.bbc.com" / "www.bbc.co.uk" is one site while "www.bbc.com" /
 * "bbc.co.jp" (a different company under a different country) is not, and
 * "gmw.cn" / "gmw.net" or "gmw.cn" / "gmw.xyz" (one label under a registry this
 * module does not record) is not either.
 *
 * A scheme, a port and a path are never part of the site. An unreadable URL has
 * no site and matches nothing.
 *
 * The host is read through normalHost() for exactly that reason: the authority
 * a caller writes is not the site's name. "new URL(u).host" carries an explicit
 * port verbatim ("example.com:8443") and a fully-qualified host's terminal dot
 * ("example.com."), and isLabelOnly() refuses both label sets, so a legal URL on
 * a site the briefing cited for that outlet was refused - the clause reported a
 * never-cited site for a spelling that names the cited one (F12-3). A trailing
 * dot is the root label, not a different host, and the port is not part of the
 * site at all.
 */
function sameSite(a, b) {
  let hostA, hostB;
  try {
    hostA = normalHost(new URL(String(a)));
    hostB = normalHost(new URL(String(b)));
  } catch {
    return false;
  }
  const A = hostSuffixes(hostA);
  const B = hostSuffixes(hostB);
  if (!A.length || !B.length) return false;
  const shared = A.filter((suffix) => B.includes(suffix));
  for (const suffix of shared) {
    // "gmw.cn" is a site; "gov.cn" and "com.tw" are registries two unrelated
    // organisations may share, and a single label ("com", "cn") is a TLD, never
    // a site of its own.
    if (suffix.split('.').length >= 2 && !MULTI_LABEL_SUFFIX.has(suffix)) return true;
  }
  return sameOrganisationLabel(hostA, hostB);
}

/**
 * A host's registrable label and its registry suffix, read from the right: the
 * suffix is two labels when those two are a registry suffix this list records
 * ("co.uk", "gov.cn"), otherwise the last label alone; the label is the one
 * before it. "www.bbc.co.uk" -> {label: "bbc", suffix: "co.uk"}; "bbc.com" ->
 * {label: "bbc", suffix: "com"}; "m.gmw.cn" -> {label: "gmw", suffix: "cn"}.
 *
 * @returns {{label: string, suffix: string}}
 */
function registrableLabel(host) {
  const labels = host.toLowerCase().split('.');
  if (labels.length < 2) return { label: '', suffix: '' };
  const twoLabel = labels.length >= 3 ? labels.slice(-2).join('.') : '';
  if (twoLabel && MULTI_LABEL_SUFFIX.has(twoLabel)) {
    return { label: labels[labels.length - 3], suffix: twoLabel };
  }
  return { label: labels[labels.length - 2], suffix: labels[labels.length - 1] };
}

/**
 * The outlets the registry records under more than one registry suffix, by
 * registrable label: the full set of suffixes that label's own site may be
 * published under. It is CURATED on purpose. The structural test alone cannot
 * tell "bbc.com" / "bbc.co.uk" (one outlet, two national domains - the registry
 * row "BBC | bbc.com, bbc.co.uk", reference/sources.md) from "bbc.com" /
 * "bbc.co.jp" (a different company under a different country's registry), and a
 * plain suffix test accepts every look-alike: with "any alphabetic tail is a
 * registry suffix", "gmw.cn" / "gmw.xyz", "gmw.cn" / "gmw.net",
 * "apple.com" / "apple.io" and "whitehouse.gov" / "whitehouse.com" all passed
 * while the briefing cited only the first host. This map is what stops that: a
 * label it does not record is never a sibling of anything, so a never-cited
 * host fails closed.
 */
const SIBLING_ORGANISATIONS = new Map([
  ['bbc', new Set(['com', 'co.uk'])],
]);

/**
 * Whether two hosts are the same outlet's own sibling national domains: one
 * equal registrable label the registry records under both suffixes, and two
 * different top-level domains. The suffixes must also be readable as registry
 * suffixes - a recorded two-label suffix from MULTI_LABEL_SUFFIX, or a bare
 * TLD - so the clause cannot be reached with a malformed host. A label this
 * module does not record is refused: "gmw.cn" / "gmw.xyz" is one label under
 * one unknown TLD and an unrelated host under a false one.
 */
function sameOrganisationLabel(hostA, hostB) {
  const A = registrableLabel(hostA);
  const B = registrableLabel(hostB);
  if (!A.label || !B.label || A.label !== B.label) return false;
  const recorded = SIBLING_ORGANISATIONS.get(A.label);
  if (!recorded) return false;
  const registrySuffix = (suffix) => MULTI_LABEL_SUFFIX.has(suffix) || !String(suffix).includes('.');
  if (!registrySuffix(A.suffix) || !registrySuffix(B.suffix)) return false;
  if (!recorded.has(A.suffix) || !recorded.has(B.suffix)) return false;
  // Two different top-level domains, and not the same suffix twice: "bbc.com"
  // / "bbc.co.uk" is the pair this clause exists for.
  const tld = (suffix) => suffix.split('.').pop();
  return A.suffix !== B.suffix && tld(A.suffix) !== tld(B.suffix);
}

/**
 * The label and URL a "## Sources" line carries, or null when the line carries
 * no label: the contract's "- Label - URL" spelling first, then any "- ..."
 * bullet read for the text it opens with (its trailing URL removed). A line with
 * no label at all - a bare URL, a blank line - is not an entry.
 *
 * F9-V1: the two off-contract spellings a real run writes are read for the
 * outlet they name rather than as the text the bullet opens with. A trailing
 * parenthetical that is not the URL - "- Label - URL (accessed 2026-09-10)" - is
 * a note about the entry, and a parenthesised URL - "- Label (URL)" - is the
 * same entry with its URL in brackets. Reading them as labels put the citation
 * under a garbage label and refused the outlet as unlisted while its line WAS in
 * the section.
 *
 * @returns {{label: string, url: string|null}|null}
 */
function sourceEntryLabel(line) {
  const text = String(line).trim();
  if (!text.startsWith('- ')) return null;
  const body = text.slice(2).trim();
  if (!body) return null;
  const bracketed = /^(.*?)\s*\(\s*(https?:\/\/[^\s()]+)\s*\)$/.exec(body);
  if (bracketed && bracketed[1].trim()) return { label: bracketed[1].trim(), url: bracketed[2].trim() };
  const shaped = /^(.*?)\s+-\s+(\S+?)(?:\s*\([^()]*\))?$/.exec(body);
  if (shaped) return { label: shaped[1].trim() || null, url: shaped[2].trim() };
  let bare = body;
  for (let prev = ''; bare !== prev && bare; ) {
    prev = bare;
    bare = bare.replace(/\s*\([^()]*\)\s*$/, '').trim();
  }
  const rest = bare.replace(/\s*[-\u2013\u2014:]?\s*https?:\/\/\S+\s*$/, '').trim();
  if (rest) return { label: rest, url: null };
  return null;
}

/**
 * The Sources list's content problems (F9-1 and F10-1), each naming the section:
 * the section carries no line at all while the briefing cites outlets, a cited
 * label has no line there, one label carries more than one line, or a line's URL
 * is not a URL that outlet was cited with.
 *
 * An absent "## Sources" section is missingSectionProblems()' business and is not
 * reported here, so one absence has one cause.
 *
 * @returns {{line: number, kind: string, text: string, section: string, count?: number, url?: string}[]}
 */
export function sourcesProblems(md) {
  const cited = citedOutletLabels(md);
  const scan = fenceScan(md);
  let headingLine = 0;
  let inSources = false;
  const entries = [];
  scan.lines.forEach((line, i) => {
    if (scan.inert[i]) return;
    const heading = readHeading(line);
    if (heading && heading.level === 2) {
      inSources = sectionOf(heading.text) === 'sources';
      if (inSources) headingLine = i + 1;
      return;
    }
    if (!inSources || !String(line).trim()) return;
    const entry = sourceEntryLabel(line);
    if (entry) entries.push({ line: i + 1, label: entry.label, url: entry.url });
  });
  if (!inSources) return [];
  const section = 'Sources / 来源';
  const problems = [];
  if (entries.length === 0) {
    // An empty list is one absence, not one per cited outlet: the reader needs
    // the cause and the outlets it covers, not seven lines saying the same thing.
    if (cited.length) {
      problems.push({ line: headingLine, kind: 'sources-empty', text: cited.join(', '), count: cited.length, section });
    }
    return problems;
  }
  const listed = entries.map((e) => e.label);
  for (const label of cited) {
    if (!listed.includes(label)) problems.push({ line: headingLine, kind: 'sources-missing-outlet', text: label, section });
  }
  const counts = new Map();
  for (const e of entries) counts.set(e.label, (counts.get(e.label) || 0) + 1);
  for (const [label, n] of counts) {
    if (n > 1) problems.push({ line: headingLine, kind: 'sources-duplicate-outlet', text: label, count: n, section });
  }
  // F13 (2026-10-22 finding 2): the list is in first-appearance order. Compare
  // the labels the briefing cites, in citation order, with the order they are
  // declared in the Sources list; missing/duplicate labels are reported above,
  // so this compares the labels present in both.
  const listedOrder = [];
  for (const e of entries) {
    if (cited.includes(e.label) && !listedOrder.includes(e.label)) listedOrder.push(e.label);
  }
  const citedOrder = cited.filter((label) => listedOrder.includes(label));
  for (let i = 0; i < Math.min(listedOrder.length, citedOrder.length); i++) {
    if (listedOrder[i] !== citedOrder[i]) {
      const line = (entries.find((e) => e.label === listedOrder[i]) || {}).line || headingLine;
      problems.push({
        line, kind: 'sources-order', text: listedOrder[i], expected: citedOrder[i], section,
      });
      break;
    }
  }
  // F10-1: the URL half of the same contract clause. The line must carry a URL
  // that outlet was cited with - its primary or one of its alt URLs - not an
  // arbitrary URL. The comparison is against the SET of URLs the briefing cites
  // for the label, not the first one in document order: relocating a section's
  // content is legal and reorders the citations, so a first-in-document-order
  // check would refuse the accepted relocation shape. A line whose label this
  // rule cannot match is already reported as a missing outlet above; a line
  // carrying no URL at all is not read as the URL clause.
  //
  // The refusal is drawn at the OUTLET'S SITE, and the exact page stays the
  // writer's obligation (the order clause is enforced separately): a line
  // pointing at a host the briefing never cited for that outlet is refused (the
  // F10-1 shape - a Sources list that names one site while the stories cite
  // another), while a different page under a site the briefing did cite for that
  // outlet is the writer's choice of which citation to print. Two consumers
  // share this reader, and a briefing's Sources line is allowed to be a summary
  // line for the outlet, not only a copy of one story's link.
  const citedUrls = citedOutletUrls(md);
  for (const e of entries) {
    const known = citedUrls.get(e.label);
    if (!known || !known.size || !e.url || known.has(e.url)) continue;
    if ([...known].some((u) => sameSite(u, e.url))) continue;
    problems.push({
      line: e.line, kind: 'sources-url-mismatch', text: e.label, url: e.url,
      known: [...known].join(', '), section,
    });
  }
  return problems;
}

/** One line per Sources content problem (F9-1). */
export function describeSourcesProblems(problems) {
  return problems.map((p) => {
    if (p.kind === 'sources-empty') {
      return 'the "' + p.section + '" section carries no outlet line at all, while the briefing cites '
        + p.count + ' distinct outlet label(s): ' + p.text + ' - every outlet cited anywhere in the briefing'
        + ' as a [src:] or an [alt:] carries one line in this section ("- Label - URL")';
    }
    if (p.kind === 'sources-missing-outlet') {
      return 'the cited outlet "' + p.text + '" has no line in the "' + p.section + '" section - every outlet'
        + ' label cited anywhere in the briefing as a [src:] or an [alt:] carries one line there'
        + ' ("- Label - URL"), in first-appearance order';
    }
    if (p.kind === 'sources-url-mismatch') {
      // The wording never claims more than the comparison established. A line
      // whose host IS a host of a site the outlet was cited on is not refused
      // any more, so the claim "a site this briefing never cited that outlet on"
      // is now true for every line this clause refuses - and it is still the
      // clause's own reading: the cited hosts are printed, so a reader can see
      // the line points at a different site than the stories do.
      return 'the "' + p.section + '" section lists the outlet "' + p.text + '" with the URL ' + p.url
        + ', which is on a site this briefing never cited that outlet on - every host it was cited with for'
        + ' that label is ' + p.known + ', so the line points at a different outlet\'s site than the stories cite';
    }
    if (p.kind === 'sources-duplicate-outlet') {
      return 'the outlet label "' + p.text + '" appears ' + p.count + ' times in the "' + p.section
        + '" section - one line per distinct outlet label, with no repeats';
    }
    if (p.kind === 'sources-order') {
      return 'the "' + p.section + '" section lists "' + p.text + '" before "' + p.expected
        + '", out of first-appearance order - one line per label in the order each label is first cited'
        + ' in the briefing';
    }
    return 'the "' + p.section + '" section carries a line this rule cannot read: "' + p.text + '"';
  });
}

// ---------------------------------------------------------------------------
// The Coverage note's shape (F40 gate half + F14). Every non-blank line in the
// note is a plain '- ' bullet and none exceeds 200 characters. The positive half
// of the rule was stated in prose and enforced by nothing: dash bullets, flush
// prose and a 260-character line all passed both gates on 2026-10-11.
// ---------------------------------------------------------------------------

/** The note's character bound, from reference/output-contract.md. */
export const NOTE_LINE_LIMIT = 200;

/**
 * Marker syntax the note's prose must not quote, from reference/output-contract.md:
 * "[prov:...]", "[src:]", "[alt:]", "[find:]". Quoting it over-counts a naive
 * marker grep and reads as a story-shaped bullet, so the note names what a line
 * stands on in words.
 *
 * The rule refuses the spellings a reader still calls marker syntax, not only the
 * exact lowercase form: the keyword is case-insensitive, whitespace or an
 * inline-code backtick may sit between the bracket and the keyword and between
 * the keyword and the separator, the separator may be the fullwidth colon, the
 * fullwidth semicolon, the ASCII semicolon, the ideographic full stop, the
 * small colon (U+FE55), the vertical colon (U+FE13), the ratio sign (U+2236),
 * the small semicolon (U+FE54), a slash or an opening parenthesis that stand in
 * for the colon, and an invisible character inside the word hides nothing
 * (stripInvisible). The separator set is the one a reader still reads as the
 * marker: "[prov/link]" and "[prov(link)]" name the same marker as "[prov:link]",
 * and a rule that stopped at the colon made all of them ordinary prose.
 *
 * The opening bracket is the ASCII "[" and nothing else (A4). The rule exists to
 * stop a note line reading as a story line, and the story grammar the marker
 * belongs to is ASCII, so the refusal covers the ASCII "[" carrying one of the
 * four marker families with any separator a writer uses for the colon - the
 * contract's "[prov:...]", "[src:]", "[alt:]", "[find:]" and their spelling
 * variants. A fullwidth or CJK bracket is not the marker's bracket: it does not
 * open a story line and a naive "[src:" grep does not match it, so ordinary CJK
 * prose ("(alt：...)", "【src：附录】", "［find：见上文］") is accepted rather than
 * refused. The non-ASCII brackets fail open; the ASCII marker keeps failing
 * closed.
 */
export const NOTE_MARKER_SYNTAX = /\[[\s\x60]*(?:prov|src|alt|find)[\s\x60]*[:：;；。\uFE55\uFE13\u2236\uFE54/()]/i;

/**
 * Invisible characters, removed so they hide no marker. The set is Unicode's
 * Default_Ignorable_Code_Point category, plus \p{Cf} (every Unicode format
 * character), because a character that renders as nothing must not be able to
 * hide a marker from the rule.
 *
 * Default_Ignorable is not one script property ECMAScript exposes - there is no
 * \p{Default_Ignorable_Code_Point} - so the category is written out. \p{Cf}
 * already covers its format characters; the explicit code points are the ones
 * outside \p{Cf}: the combining grapheme joiner (U+034F), the Mongolian free
 * variation selectors (U+180B-U+180D, U+180F), the KHMER vowel inherences
 * (U+17B4-U+17B5), the reserved U+2065, the Hangul fillers (U+115F, U+1160,
 * U+3164, U+FFA0), the variation selectors (U+FE00-U+FE0F) and the whole
 * tag/variation-selector plane range U+E0000-U+E0FFF. The old set named the
 * combining joiner and the Hangul fillers only, so U+FE0E, U+FE0F, U+E0100,
 * U+180B, U+17B4 and U+2065 each hid "[prov:...]" from the rule.
 */
const INVISIBLE = /[\p{Cf}\u00AD\u034F\u115F\u1160\u17B4\u17B5\u180B-\u180F\u2065\u3164\uFE00-\uFE0F\uFFA0\u{1BCA0}-\u{1BCA3}\u{1D173}-\u{1D17A}\u{E0000}-\u{E0FFF}]/gu;

/** The line with invisible characters removed, so they cannot hide a marker. */
export function stripInvisible(line) {
  return String(line).replace(INVISIBLE, '');
}

/**
 * The payload a bold bullet carries after its label, i.e. the text following
 * '- **Label** - ', or null when the line is not a bold bullet. One reading of
 * "the payload", so noteStoryLine() and the inert-sub-note exemption cannot
 * disagree about what the bullet after the label says.
 */
function bulletPayload(bullet) {
  const m = /^- \*\*(?!\s*\*\*).+?\*\*[^\S\n]+-[^\S\n]+([\s\S]*)$/.exec(bullet);
  return m ? m[1] : null;
}

/**
 * Whether a bullet's payload is NOTHING BUT its own references: a real
 * [src:...](url) reference and/or a marker-family bracket, with no prose around
 * them. This is the criterion for the inert-sub-note exemption. A payload that
 * merely MENTIONS marker syntax in prose - "see [src: x] above" - is the note
 * quoting the marker the rule exists to keep out, because a naive marker grep
 * reads it; it is not a labelled reference, so it never earns the exemption
 * (sweep-4 NEW-3).
 */
function referencesOnly(payload) {
  return !/[\p{L}\p{N}]/u.test(payload
    .replace(/\[[\s\x60]*(?:prov|src|alt|find)[^\]]*\](\([^)]*\))?/gi, ''));
}

/**
 * Whether an indented Coverage-note bullet is the contract's full STORY line:
 * a bold headline, then a summary, then the [src:] reference that makes it a
 * story. A sub-note is the bullet that carries only its own reference under a
 * bold label - nothing between the headline and the reference - so it stays
 * inert, while a bullet carrying a summary sentence is a story wherever it sits.
 */
function noteStoryLine(bullet) {
  const payload = bulletPayload(bullet);
  if (payload === null) return false;
  const at = payload.search(/\[src:[^\]]*\]\(/);
  return at >= 0 && /[\p{L}\p{N}]/u.test(payload.slice(0, at));
}

/**
 * Shape problems inside the Coverage note, each naming the offending line.
 *
 * @returns {{line: number, kind: string, text: string}[]}
 */
export function coverageNoteProblems(md) {
  const problems = [];
  const scan = fenceScan(md);
  let inNote = false;
  let noteSeen = false;
  let noteHeadingLine = 0;
  let noteLines = 0;
  scan.lines.forEach((line, i) => {
    if (scan.inert[i]) return;
    // The heading is read through the SHARED reader, so an indented or
    // BOM-prefixed "## Coverage note / 覆盖说明" opens the note exactly as the
    // unindented one does. Testing the raw line against the marks was the evasion:
    // a heading one space to the left of column zero was no heading here, so
    // every rule below - the bullet shape, the 200 bound, the marker rule and the
    // empty-note rule - was skipped for the whole section while the structural
    // half of the same gate read it and counted the section.
    const heading = readHeading(line);
    if (heading && heading.level === 2) {
      inNote = sectionOf(heading.text) === 'coverage';
      if (inNote) { noteSeen = true; noteHeadingLine = i + 1; }
      return;
    }
    if (heading && heading.level === 3) return;   // the one blessed sub-heading is checked elsewhere
    if (!inNote) return;
    if (!line.trim()) return;
    // A non-blank line the note actually carries. The heading alone is not a
    // note: the fixed part is mandatory, so an empty note is a refusal (D5).
    noteLines++;
    const indented = /^[ \t]/.test(line);
    const stripped = line.replace(/^[ \t]+/, '');
    // A flush line that is not a bullet is refused as that, whatever it quotes:
    // the bullet rule keeps its precedence, so the refusal cause of a note line
    // that was never a bullet does not change with the marker rule.
    if (!indented && !line.startsWith('- ')) {
      problems.push({ line: i + 1, kind: 'coverage-note-not-bullet', text: line.trim().slice(0, 72) });
      return;
    }
    // The note's prose never quotes marker syntax (F56/F58), and the rule reaches
    // the marker wherever the line sits: an INDENTED note line used to be skipped
    // before the marker test, and that skip was the evasion. The spellings are
    // read the way a naive marker grep reads them (see NOTE_MARKER_SYNTAX), so the
    // line is refused by name whatever case, spacing or colon it used.
    //
    // The one indented line the rule leaves alone is a sub-note that carries only
    // its own reference: an indented bullet whose whole payload is the [src:]
    // reference under a bold label is a labelled reference, not a story line, and
    // its [src:]/[prov:] are its own real references rather than the note's prose
    // quoting marker syntax (the pinned reading of tests/check-provenance.test.mjs,
    // "an indented bullet is never a story, in any bucket").
    //
    // A bullet that IS the contract's story line - a bold headline, a summary
    // sentence and a [src:] reference - is refused wherever it sits, the note
    // included: the contract says a story-shaped bullet in the note stays refused,
    // always (A3). Reading looksLikeStory here instead exempted exactly the trap
    // the rule exists for, and exempting every isStoryLine() bullet exempted the
    // stripped story line too, which is what the sweep's shape exploited.
    // The inert sub-note is the indented bold bullet whose payload is NOTHING
    // BUT its own references. A payload that merely quotes marker syntax in prose
    // ("see [src: x] above") is not a labelled reference, and exempting it here
    // was the sweep-4 NEW-3 bypass: the early return sat before the marker rule,
    // so the sentence the rule exists to catch was never tested while a naive
    // "[src:" grep read it.
    const payload = bulletPayload(stripped);
    const inertSubNote = indented && isStoryLine(stripped) && !noteStoryLine(stripped)
      && payload !== null && referencesOnly(payload);
    if (inertSubNote) return;
    if (indented && isStoryLine(stripped)) {
      problems.push({ line: i + 1, kind: 'coverage-note-story-shaped', text: stripped.trim().slice(0, 72) });
      return;
    }
    if (NOTE_MARKER_SYNTAX.test(stripInvisible(stripped))) {
      problems.push({ line: i + 1, kind: 'coverage-note-marker-syntax', text: stripped.trim().slice(0, 72) });
      return;
    }
    // An indented line is a sub-note, never a note line: no other shape rule
    // reaches it.
    if (indented) return;
    // The bound is 200 CHARACTERS, so it counts code points: a line of 200 code
    // points carrying one astral character is 202 UTF-16 units, and counting
    // units refused it while reporting a number its reader could not reproduce.
    const length = [...line].length;
    if (length > NOTE_LINE_LIMIT) {
      problems.push({
        line: i + 1,
        kind: 'coverage-note-too-long',
        text: [...line.trim()].slice(0, 72).join(''),
        length,
      });
    }
  });
  // The note's heading is present and the note carries nothing: the fixed part
  // is mandatory, so this is a briefing with no Coverage note at all.
  if (noteSeen && noteLines === 0) {
    problems.push({ line: noteHeadingLine, kind: 'coverage-note-empty', text: '' });
  }
  return problems;
}

/**
 * F34 (2026-12-27 finding 1): the Coverage note's own "Quiet:" and
 * "Single-outlet:" claims are compared with what the document actually carries
 * and what the diversity reading computed. A briefing passed both gates while
 * its note said "Quiet: no aspect is quiet" two lines after a quiet heading.
 *
 * Only the canonical labels are parsed ("Quiet:" / "Single-outlet:"); legacy
 * shapes such as "Quiet aspects:" are not claims this rule reads, so older
 * fixtures keep passing. The claims are matched on the contract's own aspect
 * names: English names for Global and Chinese names for China.
 */
function aspectKeyOf(aspect) {
  if (GLOBAL_ASPECTS.includes(aspect)) return 'global|' + aspect;
  if (CHINA_ASPECTS.includes(aspect)) return 'china|' + aspect;
  return null;
}

/**
 * Parse the structured "<Section> <aspect>" claim tokens from a Quiet: or
 * Single-outlet: bullet. Parentheticals (the outlet/count annotation, the
 * Chinese quiet marker) and an explanation after " - " are not claim tokens,
 * so an outlet name such as 中国经济网 or a reason mentioning another aspect is
 * not misread as a claimed aspect. Section/aspect pairing is required: an
 * English aspect (Global) must follow a Global token, and a Chinese aspect
 * (China) a China token.
 *
 * @returns {{keys: Set<string>, unpaired: boolean}}
 */
function claimedAspectKeys(text) {
  const keys = new Set();
  const cleaned = String(text).replace(/[（(][^()（）]*[)）]/g, ' ');
  const token = /(Global|China|Economy|Politics|Business|Tech|Foreign affairs|Military|Social|经济|时政|商业|科技|外交|军事|社会)/gi;
  let section = null;
  let unpaired = false;
  // Each " - reason" belongs to the entries before it; a semicolon separates
  // entries (each may carry its own reason), so the reason is stripped per
  // clause while the section context carries across clauses.
  for (const clause of cleaned.split(/[;；]/)) {
    const head = clause.split(/\s+(?:-|–)\s+|—|–/)[0];
    for (const m of head.matchAll(token)) {
      const raw = m[1];
      if (/^global$/i.test(raw)) { section = 'global'; continue; }
      if (/^china$/i.test(raw)) { section = 'china'; continue; }
      const english = GLOBAL_ASPECTS.find((a) => a.toLowerCase() === raw.toLowerCase());
      const aspectSection = english ? 'global' : (CHINA_ASPECTS.includes(raw) ? 'china' : null);
      if (!aspectSection) continue;
      const aspect = english || raw;
      if (section === aspectSection) keys.add(aspectSection + '|' + aspect);
      else unpaired = true;
    }
  }
  return { keys, unpaired };
}

/** The aspects the document leaves quiet: declared with no story line under them. */
function quietAspectKeys(md) {
  const hasStory = new Map();
  let sectionKey = null;
  let aspectKey = null;
  const scan = fenceScan(md);
  scan.lines.forEach((line, i) => {
    if (scan.inert[i]) return;
    const heading = readHeading(line);
    if (heading && heading.level === 2) {
      sectionKey = sectionOf(heading.text);
      aspectKey = null;
      return;
    }
    if (heading && heading.level === 3) {
      if (sectionKey === 'global' || sectionKey === 'china') {
        const key = aspectKeyOf(heading.text);
        aspectKey = key;
        if (key && !hasStory.has(key)) hasStory.set(key, false);
      } else {
        aspectKey = null;
      }
      return;
    }
    if (!aspectKey) return;
    if (isStoryLine(line)) hasStory.set(aspectKey, true);
  });
  return new Set([...hasStory].filter(([, seen]) => !seen).map(([key]) => key));
}

/** The single-outlet advisory aspect keys check-diversity computes. */
function advisoryAspectKeys(md) {
  const { stats } = diversityReport(md);
  const out = new Set();
  for (const [section, label] of [['global', 'Global'], ['china', 'China']]) {
    for (const [aspect, outlets] of stats[section].aspects) {
      const key = aspectKeyOf(aspect);
      if (!key) continue;
      const total = [...outlets.values()].reduce((a, b) => a + b, 0);
      if (total >= 2 && outlets.size === 1) out.add(key);
    }
  }
  return out;
}

const NONE_CLAIM = /\bno aspect is quiet\b|\bno quiet aspect\b|\bnone\b/i;

function sameKeySet(a, b) {
  if (a.size !== b.size) return false;
  for (const key of a) if (!b.has(key)) return false;
  return true;
}

/**
 * Cross-check the Coverage note's "Quiet:" and "Single-outlet:" claims against
 * the document's quiet aspects and diversity advisories.
 *
 * @returns {{line: number, kind: string, text: string, found: string, expected: string}[]}
 */
export function noteClaimProblems(md) {
  const problems = [];
  const scan = fenceScan(md);
  const bullets = [];
  let inNote = false;
  scan.lines.forEach((line, i) => {
    if (scan.inert[i]) return;
    const heading = readHeading(line);
    if (heading && heading.level === 2) {
      inNote = sectionOf(heading.text) === 'coverage';
      return;
    }
    if (heading && heading.level === 3) return;
    if (!inNote || !line.startsWith('- ')) return;
    const m = /^-\s+([^:：]+?)\s*[:：]\s*(.*)$/.exec(line.trim());
    if (m) bullets.push({ line: i + 1, label: m[1].trim(), value: m[2].trim() });
  });

  const quiet = quietAspectKeys(md);
  const advisories = advisoryAspectKeys(md);
  const fmt = (set) => [...set].sort().map((k) => k.replace('|', ' ')).join(', ') || 'none';

  for (const b of bullets) {
    if (/^quiet$/i.test(b.label)) {
      const { keys: claimed, unpaired } = claimedAspectKeys(b.value);
      const none = claimed.size === 0 && NONE_CLAIM.test(b.value);
      const unreadable = !none && (claimed.size === 0 || unpaired);
      const ok = unreadable ? false : (none ? quiet.size === 0 : sameKeySet(claimed, quiet));
      if (!ok) {
        problems.push({
          line: b.line, kind: 'coverage-note-quiet-claim', text: b.value.slice(0, 72),
          found: unreadable ? '(no readable "<Section> <aspect>" claim)' : (none ? 'none' : fmt(claimed)),
          expected: fmt(quiet),
        });
      }
    } else if (/^single[- ]outlet$/i.test(b.label)) {
      const { keys: claimed, unpaired } = claimedAspectKeys(b.value);
      const none = claimed.size === 0 && NONE_CLAIM.test(b.value);
      const unreadable = !none && (claimed.size === 0 || unpaired);
      const ok = unreadable ? false : (none ? advisories.size === 0 : sameKeySet(claimed, advisories));
      if (!ok) {
        problems.push({
          line: b.line, kind: 'coverage-note-single-outlet-claim', text: b.value.slice(0, 72),
          found: unreadable ? '(no readable "<Section> <aspect>" claim)' : (none ? 'none' : fmt(claimed)),
          expected: fmt(advisories),
        });
      }
    }
  }
  return problems;
}

/**
 * F8 (2026-10-18 finding 3, user-decided rule): every Top story is repeated in
 * full under its own aspect heading in Global or China. The copy is the exact
 * same line - headline, summary, [src:] label/time/URL, alt, tags and
 * provenance marker - character for character except position; it is a second
 * story line and never a second distinct story.
 *
 * @returns {{line: number, kind: string, text: string, aspectLine?: number}[]}
 */
export function topRepeatProblems(md) {
  const top = [];
  const aspectLines = [];
  let sectionKey = null;
  let inAspect = false;
  const scan = fenceScan(md);
  scan.lines.forEach((line, i) => {
    if (scan.inert[i]) return;
    const heading = readHeading(line);
    if (heading && heading.level === 2) {
      sectionKey = sectionOf(heading.text);
      inAspect = false;
      return;
    }
    if (heading && heading.level === 3) {
      inAspect = sectionKey === 'global' || sectionKey === 'china';
      return;
    }
    if (!isStoryLine(line) || !hasSourceRef(line)) return;
    const entry = { line: i + 1, text: line.trim(), title: titleOf(line) };
    if (sectionKey === 'top') top.push(entry);
    else if (inAspect) aspectLines.push(entry);
  });
  const exact = new Set(aspectLines.map((a) => a.text));
  const byTitle = new Map();
  for (const a of aspectLines) {
    if (a.title && !byTitle.has(a.title)) byTitle.set(a.title, a);
  }
  const problems = [];
  for (const t of top) {
    if (exact.has(t.text)) continue;
    if (t.title && byTitle.has(t.title)) {
      const a = byTitle.get(t.title);
      problems.push({
        line: t.line, kind: 'top-story-repeat-mismatch', text: t.title, aspectLine: a.line,
      });
    } else {
      problems.push({
        line: t.line, kind: 'top-story-not-repeated', text: t.title || t.text.slice(0, 72),
      });
    }
  }
  return problems;
}

/** One line per coverage-note shape problem, naming the line and its cause. */
export function describeCoverageNoteProblems(problems) {
  return problems.map((p) => {
    if (p.kind === 'coverage-note-quiet-claim') {
      return 'line ' + p.line + '  the Coverage note\'s "Quiet:" claim disagrees with the aspects the document'
        + ' actually marks quiet: the bullet claims ' + p.found + '; the document leaves ' + p.expected + ' quiet'
        + ' ("' + p.text + '")';
    }
    if (p.kind === 'coverage-note-single-outlet-claim') {
      return 'line ' + p.line + '  the Coverage note\'s "Single-outlet:" claim disagrees with the advisories the'
        + ' diversity gate computed: the bullet claims ' + p.found + '; the gate flagged ' + p.expected
        + ' ("' + p.text + '")';
    }
    if (p.kind === 'coverage-note-empty') {
      return 'line ' + p.line + '  the Coverage note carries no note line at all; the fixed part is mandatory:'
        + ' every note line is a "- Label: value" bullet';
    }
    if (p.kind === 'coverage-note-too-long') {
      // The unit is named as well as the number (A5): the bound counts code
      // points, so a line of 101 visible characters carrying a combining mark on
      // every letter is reported as 201 - a figure its reader could never
      // reproduce from the word "characters" alone.
      return 'line ' + p.line + '  the Coverage note line is ' + p.length + ' characters (' + p.length
        + ' code points); no note line may exceed ' + NOTE_LINE_LIMIT + ' code points: "' + p.text + '"';
    }
    if (p.kind === 'coverage-note-story-shaped') {
      return 'line ' + p.line + '  the Coverage note line is a story-shaped bullet, which the note never carries;'
        + ' a sub-note is a bold label with its own reference and no summary: "' + p.text + '"';
    }
    if (p.kind === 'coverage-note-missing') {
      return 'the "Coverage note / 覆盖说明" section is missing from this briefing - every briefing carries one,'
        + ' and this one has no non-inert "## " heading mapping to it (a deleted or fenced heading'
        + ' disarms the note rules and the section-completeness rule together)';
    }
    if (p.kind === 'coverage-note-marker-syntax') {
      return 'line ' + p.line + '  the Coverage note line quotes marker syntax the contract forbids'
        + ' ([prov:...], [src:], [alt:], [find:]): "' + p.text + '"';
    }
    return 'line ' + p.line + '  the Coverage note line is not a "- " bullet: "' + p.text + '"';
  });
}

/** One line per unknown/missing/out-of-order aspect problem. */
export function describeAspectProblems(problems) {
  return problems.map((p) => {
    if (p.kind === 'missing-section') {
      return 'the "' + p.text + '" section is missing from this briefing - a briefing carries'
        + ' all seven contract sections, and this one never appears as a "## " section heading';
    }
    if (p.kind === 'missing-aspect') {
      return 'the declared aspect heading "' + p.text + '" is missing from ' + p.section
        + ' - every declared aspect heading is present, quiet or not';
    }
    if (p.kind === 'duplicate-aspect') {
      return 'the aspect heading "' + p.text + '" appears ' + p.count + ' times under ' + p.section
        + ' - each declared aspect heading appears exactly once';
    }
    if (p.kind === 'aspect-out-of-order') {
      return 'the aspect headings under ' + p.section + ' are not in the contract order: found '
        + p.text + '; the contract order is ' + p.expected;
    }
    if (p.kind === 'section-out-of-order') {
      return 'the section headings are not in the contract order: found ' + p.text
        + '; the contract order is ' + p.expected;
    }
    if (p.kind === 'duplicate-section') {
      return 'the "' + p.text + '" section heading appears ' + p.count + ' times - each section has exactly'
        + ' one "## " heading, and a split section is published twice';
    }
    return 'line ' + p.line + '  aspect heading "' + p.text + '" is not one of ' + p.expected
      + ' under ' + p.section;
  });
}

/**
 * The story line's headline: the bold text that opens it, or null when the line
 * is not a story line. One reading of "the title", so the distinct-stories
 * figure (F13) and the state index cannot disagree about what a story is.
 */
export function titleOf(line) {
  const m = /^- \*\*(?!\s*\*\*)(.+?)\*\*/.exec(line);
  return m ? m[1].trim() : null;
}

/**
 * The distinct-stories figure (F13): unique story titles across Top stories,
 * Global and China. A Watchlist entry does not count, and a story line repeated
 * inside one of the three sections is one story though it is two story lines.
 * Only lines the state index would take count - a story line carrying no [src:]
 * reference never reaches the index, so it is not a story here either.
 */
export function distinctStoryTitles(md) {
  const titles = new Set();
  const scan = fenceScan(md);
  let sectionKey = null;
  scan.lines.forEach((line, i) => {
    if (scan.inert[i]) return;
    const heading = readHeading(line);
    if (heading && heading.level === 2) { sectionKey = sectionOf(heading.text); return; }
    if (heading && heading.level === 3) return;
    if (sectionKey !== 'top' && sectionKey !== 'global' && sectionKey !== 'china') return;
    if (!isStoryLine(line) || !hasSourceRef(line)) return;
    const title = titleOf(line);
    if (title) titles.add(title);
  });
  return titles;
}

/**
 * Every structural refusal both gates share, in one list: fence problems, the
 * structure grammar, the aspect closed set, aspect completeness, and the
 * Coverage note's shape. Each entry names the line it refuses (an absent
 * declared heading has no line of its own and names its section instead).
 *
 * @returns {{line: number, kind: string, text: string, [k: string]: unknown}[]}
 */
export function refusalProblems(md) {
  return fenceProblems(md)
    .concat(lineEndingProblems(md))
    .concat(structureProblems(md))
    .concat(sectionOrderProblems(md))
    .concat(coverageNoteProblems(md))
    .concat(noteClaimProblems(md))
    .concat(topRepeatProblems(md))
    .concat(coverageNoteHeadingProblems(md))
    .concat(aspectProblems(md))
    .concat(missingAspectProblems(md))
    .concat(missingSectionProblems(md))
    .concat(sourcesProblems(md));
}

/** One human-readable line per refusal problem, for a tool's stderr. */
export function describeRefusals(problems) {
  const shape = problems.filter((p) => p.kind.startsWith('coverage-note-'));
  const aspect = problems.filter((p) => p.kind === 'unknown-aspect' || p.kind === 'missing-aspect'
    || p.kind === 'missing-section' || p.kind === 'duplicate-aspect' || p.kind === 'aspect-out-of-order'
    || p.kind === 'section-out-of-order' || p.kind === 'duplicate-section');
  const sources = problems.filter((p) => p.kind.startsWith('sources-'));
  const rest = problems.filter((p) => !shape.includes(p) && !aspect.includes(p) && !sources.includes(p));
  return describeProblems(rest)
    .concat(describeCoverageNoteProblems(shape))
    .concat(describeAspectProblems(aspect))
    .concat(describeSourcesProblems(sources));
}

// ===========================================================================
// The gates' own rules, shared
// ===========================================================================
// refusalProblems() above is the STRUCTURAL half both gates share. Each gate
// adds rules of its own: check-provenance adds the marker rules (exactly one
// [prov:*] marker that is the line's last token, a usable [src:], the story
// shape) and check-diversity adds the outlet rules (a usable timed [src:], no
// section resting on one outlet). They live here once, so a consumer asked to
// keep the gate verdict re-reads the whole verdict instead of only the
// structural half. Both consumers called refusalProblems() alone, so a document
// a gate refused for a marker or a diversity rule was still published under the
// deliverable name and recorded in the state (F12-4).

/** Every [prov:*] marker on a line, for the duplicate rule. */
const ANY_PROV_MARKER = /\[prov:(full|feed|link)\]/g;
/** A [prov:*] marker that is the line's last token; trailing #tags are accepted. */
const PROV_LAST_TOKEN = /\[prov:(full|feed|link)\];?(?:\s+#[A-Za-z0-9_-]+)*\s*$/;

/**
 * check-provenance's reading of one document: the story-line buckets its
 * messages name, and the marker tally its first line prints. The scan is the
 * gate's own - fenced lines inert, an indented heading read, and only the four
 * story sections counted - so the gate script and this reader cannot disagree.
 *
 * @returns {{items: number, counts: {full: number, feed: number, link: number},
 *   malformed: object[], unsourced: object[], missing: object[],
 *   misplaced: object[], duplicated: object[]}}
 */
export function provenanceReport(md) {
  const counts = { full: 0, feed: 0, link: 0 };
  const malformed = [];
  const unsourced = [];
  const missing = [];
  const misplaced = [];
  const duplicated = [];
  let items = 0;
  let section = 'preamble';      // the raw heading text, for messages
  let sectionKey = null;         // the mapped section, or null outside a story section
  const scan = fenceScan(md);
  scan.lines.forEach((line, i) => {
    if (scan.inert[i]) return;
    const h2 = readHeading(line);
    if (h2 && h2.level === 2) { section = h2.text; sectionKey = sectionOf(section); return; }
    if (!sectionKey || !STORY_SECTIONS.has(sectionKey)) return;
    // A bullet meant as a story but not in the contract's shape is reported,
    // never skipped: skipping let a garbage headline into the item index.
    if (!looksLikeStory(line)) return;
    const where = { line: i + 1, section, preview: line.slice(0, 72) };
    if (!isStoryLine(line)) { malformed.push(where); return; }
    items++;
    // The item index takes only lines carrying a [src:], so a story line
    // without one would pass the gate and then vanish from the index.
    if (!hasSourceRef(line)) { unsourced.push(where); return; }
    const found = [...line.matchAll(ANY_PROV_MARKER)].map((m) => m[1]);
    if (found.length === 0) missing.push(where);
    else if (found.length > 1) duplicated.push(Object.assign({ markers: found.join(', ') }, where));
    else if (!PROV_LAST_TOKEN.test(line)) misplaced.push(Object.assign({ marker: found[0] }, where));
    else counts[found[0]]++;
  });
  return { items, counts, malformed, unsourced, missing, misplaced, duplicated };
}

/**
 * check-provenance's failures, as problems the shared describers can print, so
 * a consumer that keeps the whole gate verdict refuses what the gate refuses.
 *
 * @returns {{line: number, kind: string, text: string, [k: string]: unknown}[]}
 */
export function provenanceProblems(md) {
  const report = provenanceReport(md);
  const out = [];
  for (const p of report.malformed) out.push(Object.assign({ kind: 'provenance-malformed', text: p.preview }, p));
  for (const p of report.unsourced) out.push(Object.assign({ kind: 'provenance-unsourced', text: p.preview }, p));
  for (const p of report.missing) out.push(Object.assign({ kind: 'provenance-missing', text: p.preview }, p));
  for (const p of report.duplicated) {
    out.push(Object.assign({ kind: 'provenance-duplicated', text: p.preview }, p));
  }
  for (const p of report.misplaced) out.push(Object.assign({ kind: 'provenance-misplaced', text: p.preview }, p));
  // A document with no story lines is a refusal, not a pass (F45): the per-line
  // conditions are vacuously satisfied by an empty set.
  if (report.items === 0) out.push({ line: 0, kind: 'no-story-lines', text: '' });
  return out;
}

/**
 * check-diversity's reading of one document: per section and aspect, the
 * outlets its story lines are attributed to, plus the story-shaped lines whose
 * [src:] carries no usable clock time (the gate names those, it does not skip
 * them - skipping made a section print "0 items" and still exit 0).
 *
 * @returns {{stats: object, unparsed: object[]}}
 */
export function diversityReport(md) {
  const stats = {
    global: { items: 0, outlets: new Map(), aspects: new Map() },
    china:  { items: 0, outlets: new Map(), aspects: new Map() },
  };
  const unparsed = [];
  let section = null;
  let aspect = null;
  const scan = fenceScan(md);
  scan.lines.forEach((line, i) => {
    if (scan.inert[i]) return;
    const head = readHeading(line);
    if (head && head.level === 2) {
      // Top stories are a selection of stories that already appear in an
      // aspect, so only the two section headings are counted here - counting
      // the digest again would double every prominent story's weight.
      const mapped = sectionOf(head.text);
      section = (mapped === 'global' || mapped === 'china') ? mapped : null;
      aspect = null;
      return;
    }
    if (head && head.level === 3) { aspect = head.text; return; }
    if (!section || !looksLikeStory(line)) return;
    const outlet = isStoryLine(line) ? sourceRef(line) : null;
    if (!outlet) { unparsed.push({ line: i + 1, preview: line.slice(0, 72) }); return; }
    const s = stats[section];
    s.items++;
    s.outlets.set(outlet, (s.outlets.get(outlet) || 0) + 1);
    if (aspect) {
      const a = s.aspects.get(aspect) || new Map();
      a.set(outlet, (a.get(outlet) || 0) + 1);
      s.aspects.set(aspect, a);
    }
  });
  return { stats, unparsed };
}

/**
 * check-diversity's failures, as problems the shared describers can print.
 * The per-aspect "all items from one outlet" line is a note, not a failure.
 *
 * @returns {{line: number, kind: string, text: string, [k: string]: unknown}[]}
 */
export function diversityProblems(md) {
  const { stats, unparsed } = diversityReport(md);
  const out = unparsed.map((u) => ({ line: u.line, kind: 'diversity-unusable-src', text: u.preview }));
  for (const [key, label] of [['global', 'Global'], ['china', 'China']]) {
    const s = stats[key];
    const distinct = [...s.outlets.keys()];
    if (s.items > 0 && distinct.length < 2) {
      out.push({ line: 0, kind: 'diversity-single-outlet', text: label, section: label });
    }
  }
  return out;
}

/**
 * THE WHOLE GATE VERDICT: everything check-diversity.mjs or check-provenance.mjs
 * refuses about a document. Both gates read an indented heading at its indent
 * rather than refusing it (each filters the 'indented-heading' kind), so the
 * verdict keeps that exception; everything else the two gates refuse is here,
 * once, and the consumers ask this function instead of the structural half.
 *
 * @returns {{line: number, kind: string, text: string, [k: string]: unknown}[]}
 */
export function gateVerdict(md) {
  return refusalProblems(md).filter((p) => p.kind !== 'indented-heading')
    .concat(provenanceProblems(md))
    .concat(diversityProblems(md));
}

// The Coverage note is paragraphs. One optional sub-heading is blessed - the
// '### Additional notes / 补充说明' a real run used to hold Chinese-language
// notes - and anything else there is a structural deviation, which no gate
// caught before: a '###' and a bullet under it passed both gates on 2026-09-30.
const COVERAGE_SUBHEADING = new Set(['additional notes', '补充说明']);

/**
 * The width of a line's leading whitespace in columns. The CommonMark boundary
 * is four SPACES: 1-3 is an indented heading, 4+ is an indented code block, and
 * a leading tab (one mark of indentation) is read as the heading it was meant to
 * be rather than as a code block.
 */
function indentColumns(line) {
  let columns = 0;
  for (const ch of line) {
    if (ch === ' ') { columns++; continue; }
    if (ch === '\t') { columns += 1; continue; }
    break;
  }
  return columns;
}

function subheadingAllowedInCoverage(text) {
  return text.split('/').map((half) => half.trim().toLowerCase())
    .some((half) => COVERAGE_SUBHEADING.has(half));
}

/**
 * Structural checks shared by both gates. Every problem is a hard failure:
 * a section heading they cannot map, a sub-heading outside the two story
 * sections, a sub-heading the Coverage note does not define, or a story-shaped
 * bullet sitting in a section that holds no stories.
 *
 * @returns {{line: number, kind: string, text: string}[]}
 */
export function structureProblems(md) {
  const problems = [];
  const scan = fenceScan(md);
  const lines = scan.lines;
  let sectionKey = null;
  let coverageSubheadingSeen = false;

  lines.forEach((line, i) => {
    // F2: a fenced line is inert - never a heading, never a story line, never a
    // section, never counted. Quoting a section shape must not create one.
    if (scan.inert[i]) return;
    // F31: an indented line is never silently absorbed. The CommonMark boundary
    // decides what it is:
    //
    //   * 1-3 spaces or a tab is an INDENTED HEADING. The gates read it at
    //     column zero, so a section it opens is the section the document meant
    //     and the counts stay the document's own, but they also name it: an
    //     absorbed heading is the silent loss this grammar exists to refuse.
    //   * 4+ spaces is CommonMark's INDENTED CODE BLOCK. It is not structure at
    //     all - a section it appears to open does not exist, so a story under it
    //     sits in no story section and a gate that cannot account for it refuses
    //     rather than reporting a shorter briefing.
    //   * an indented BULLET is a sub-note, never a story, in every bucket.
    // A UTF-8 BOM is not content either (the shared reader strips it), so it is
    // removed before the indentation is measured; leaving it in place made a
    // BOM-prefixed section heading invisible to this half of the gate while the
    // trimmed readings elsewhere saw the section.
    const bare = line.replace(/^\uFEFF+/, '');
    const stripped = bare.replace(/^[ \t]+/, '');
    const indented = stripped !== bare;
    // THE heading reader. A heading written behind any ECMAScript white-space
    // prefix - NBSP and U+3000 included - is the heading it was meant to be here
    // too, so a mapped one opens its section and an unmapped one is refused by
    // name instead of reaching the reader as a paragraph no rule saw.
    const heading = readHeading(line);
    if (indented) {
      // The same reader answers for the de-indented line, so the two readings
      // cannot disagree: a four-column line is a code block because
      // readHeading() reads no heading there - with or without a trailing
      // U+2028/U+2029 - and a heading behind a tab or up to three columns is
      // the heading it was meant to be (F2).
      const looksLikeHeading = readHeading(stripped) !== null;
      if (looksLikeHeading && indentColumns(bare) >= 4) {
        problems.push({ line: i + 1, kind: 'indented-structure', text: stripped.slice(0, 72) });
        return;
      }
      if (looksLikeHeading) problems.push({ line: i + 1, kind: 'indented-heading', text: stripped.slice(0, 72) });
      // Read on only when the line was meant as structure; an indented bullet is
      // inert and is skipped here exactly as it is skipped everywhere else.
      if (!looksLikeHeading && !heading) return;
    }
    const line_ = indented ? stripped : bare;

    if (heading && heading.level === 2) {
      const text = heading.text;
      sectionKey = sectionOf(text);
      coverageSubheadingSeen = false;
      if (sectionKey === null) problems.push({ line: i + 1, kind: 'unmapped-section', text });
      return;
    }
    if (heading && heading.level === 3) {
      const text = heading.text;
      if (sectionKey === 'coverage') {
        if (!subheadingAllowedInCoverage(text)) {
          problems.push({ line: i + 1, kind: 'coverage-subheading', text });
        } else if (coverageSubheadingSeen) {
          problems.push({ line: i + 1, kind: 'duplicate-coverage-subheading', text });
        } else {
          coverageSubheadingSeen = true;
        }
      } else if (sectionKey !== 'global' && sectionKey !== 'china') {
        problems.push({ line: i + 1, kind: 'stray-subheading', text });
      }
      return;
    }
    if (sectionKey !== null && !STORY_SECTIONS.has(sectionKey) && looksLikeStory(line_)) {
      problems.push({ line: i + 1, kind: 'story-outside-story-section', text: line_.slice(0, 72) });
    }
  });

  return problems;
}

/** One human-readable line per structural problem, for a tool's stderr. */
export function describeProblems(problems) {
  const label = {
    'unmapped-section': 'unrecognised "## " section heading',
    'coverage-subheading': 'sub-heading the Coverage note does not define',
    'duplicate-coverage-subheading': 'second Coverage-note sub-heading',
    'stray-subheading': 'sub-heading outside Global, China or the Coverage note',
    'story-outside-story-section': 'story-shaped bullet in a section that holds no stories',
    'indented-heading': 'indented heading or story line: structure sits at column zero in this grammar',
    'indented-structure': 'indented content that looks like structure: four spaces is a code block, not a heading',
    'unclosed-fence': 'a code fence opened here and never closed, so the rest of the document would read as inert',
    'lone-carriage-return': 'lone carriage return: a line break must be "\\n" or "\\r\\n", so this gate cannot read the document',
    // The gate rules outside the structural set, named the same way here so a
    // consumer that keeps the whole verdict prints what check-provenance and
    // check-diversity print.
    'provenance-malformed': 'bullet meant as a story that does not open with a bold headline',
    'provenance-unsourced': 'story item carrying no [src:...] source reference',
    'provenance-missing': 'story item carrying no [prov:*] marker',
    'provenance-misplaced': 'story item whose [prov:*] marker is not the last token on the line',
    'provenance-duplicated': 'story item carrying more than one [prov:*] marker',
    'no-story-lines': 'no story lines found: a briefing with nothing to count is not a briefing the gates can pass',
    'diversity-unusable-src': 'story line in Global or China carrying no usable [src:OUTLET YYYY-MM-DD HH:MM] reference',
    'diversity-single-outlet': 'section whose stories all come from a single outlet',
    'top-story-not-repeated': 'Top story with no exact full-line copy under a Global or China aspect heading',
    'top-story-repeat-mismatch': 'Top story whose same-headline aspect copy differs from the Top line',
  };
  return problems.map((p) => 'line ' + p.line + '  ' + (label[p.kind] || p.kind) + ': "' + p.text + '"');
}
