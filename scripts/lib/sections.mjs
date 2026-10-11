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

/** The heading text of a '## ' or '### ' line, or null if the line is neither. */
export function headingText(line) {
  const m = /^(#{2,3})\s+(.*)$/.exec(line);
  return m ? m[2].trim() : null;
}

/**
 * Whether a line is a '## ' or '### ' heading, accepting any run of whitespace
 * after the marks. A literal '## ' test missed a tab-separated heading, and a
 * heading no parser recognises is exactly the silent-drop case this module
 * exists to refuse.
 */
export function isHeading(line, level) {
  return new RegExp('^' + '#'.repeat(level) + '\\s+').test(line);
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
    const text = headingText(line);
    if (text === null || !isHeading(line, 2)) return;
    found.push({ line: i + 1, text, section: sectionOf(text) });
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
    if (isHeading(line.trim(), 2)) { sectionKey = sectionOf(headingText(line.trim())); return; }
    if (!isHeading(line.trim(), 3)) return;
    const allowed = contractAspects(sectionKey);
    if (!allowed) return;
    // An indented aspect heading is refused by structureProblems, but it is still
    // validated here so a misspelled aspect is named whichever column it sits in.
    const text = headingText(line.trim());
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
  return problems;
}

/**
 * Every declared aspect heading must appear under its section, quiet or not
 * (F1b). A heading the run never wrote is named with its section, so a silent
 * omission cannot pass as a shorter briefing.
 *
 * What the rule does not do is invent an omission in a document that is not a
 * briefing: a fragment with no Coverage note is read for the sections it
 * declares, and a section that never appears at all is named as a missing
 * section rather than as fourteen separate missing headings.
 *
 * @returns {{line: number, kind: string, text: string, section: string}[]}
 */
export function missingAspectProblems(md) {
  const scan = fenceScan(md);
  // The rule is a rule about a briefing: a document with no Coverage note is a
  // fragment under construction, not a delivered briefing, and it is read for
  // the sections it declares.
  if (!scan.lines.some((line, i) => !scan.inert[i] && sectionOf(headingText(line.trim())) === 'coverage')) {
    return [];
  }
  const seen = { global: [], china: [] };
  const opened = { global: false, china: false };
  let sectionKey = null;
  scan.lines.forEach((line, i) => {
    if (scan.inert[i]) return;
    const heading = line.trim();
    if (isHeading(heading, 2)) {
      sectionKey = sectionOf(headingText(heading));
      if (sectionKey === 'global' || sectionKey === 'china') opened[sectionKey] = true;
      return;
    }
    if (!isHeading(heading, 3)) return;
    if (sectionKey === 'global' || sectionKey === 'china') seen[sectionKey].push(headingText(heading));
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
 * fullwidth semicolon, the ASCII semicolon or the ideographic full stop that
 * stand in for the colon, the opening bracket may be its fullwidth or CJK
 * analogue, and an invisible character inside the word hides nothing
 * (stripInvisible).
 */
export const NOTE_MARKER_SYNTAX = /[[\uFF3B\u3010\u3016\u3018\u301A\u3014\uFF5B\uFF08\u3008][\s\x60]*(?:prov|src|alt|find)[\s\x60]*[:：;；。]/i;

/**
 * Invisible characters, removed so they hide no marker. \p{Cf} is every Unicode
 * format character (soft hyphen, Arabic letter mark, Mongolian vowel separator,
 * the invisible math operators and bidi isolates, the tag characters, the
 * halfwidth Hangul filler); the explicit code points are the invisible
 * characters outside \p{Cf} that a marker can hide inside - the combining
 * grapheme joiner and the Hangul fillers, which are marks or letters, not
 * format characters.
 */
const INVISIBLE = /[\p{Cf}\u00AD\u034F\u115F\u1160\u180E\u3164\uFFA0]/gu;

/** The line with invisible characters removed, so they cannot hide a marker. */
export function stripInvisible(line) {
  return String(line).replace(INVISIBLE, '');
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
    if (isHeading(line, 2)) {
      inNote = sectionOf(headingText(line)) === 'coverage';
      if (inNote) { noteSeen = true; noteHeadingLine = i + 1; }
      return;
    }
    if (isHeading(line, 3)) return;      // the one blessed sub-heading is checked elsewhere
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
    // The one indented line the rule leaves alone is a story-shaped bullet: an
    // indented bullet is an inert sub-note, and the [src:]/[prov:] it carries are
    // its own real references, not the note's prose quoting marker syntax (that is
    // the reading the regression that keeps an indented bullet out of every count
    // pins). Prose - indented or flush - that quotes a marker is still refused.
    // ... and the reading is the contract's story shape, not looksLikeStory:
    // looksLikeStory is deliberately WIDER than the grammar (it accepts any
    // bullet carrying a [src:] link), so using it here exempted exactly the trap
    // the rule exists for - an indented note line whose prose quotes "[src:...]"
    // and appends a real link. A sub-note is a bullet with a bold headline.
    const inertSubNote = indented && isStoryLine(stripped);
    if (!inertSubNote && NOTE_MARKER_SYNTAX.test(stripInvisible(stripped))) {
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

/** One line per coverage-note shape problem, naming the line and its cause. */
export function describeCoverageNoteProblems(problems) {
  return problems.map((p) => {
    if (p.kind === 'coverage-note-empty') {
      return 'line ' + p.line + '  the Coverage note carries no note line at all; the fixed part is mandatory:'
        + ' every note line is a "- Label: value" bullet';
    }
    if (p.kind === 'coverage-note-too-long') {
      return 'line ' + p.line + '  the Coverage note line is ' + p.length + ' characters; no note line may exceed '
        + NOTE_LINE_LIMIT + ': "' + p.text + '"';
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
        + ' both Global and China, and this one never appears as a "## " section heading';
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
    const heading = line.trim();
    if (isHeading(heading, 2)) { sectionKey = sectionOf(headingText(heading)); return; }
    if (isHeading(heading, 3)) return;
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
    .concat(coverageNoteProblems(md))
    .concat(aspectProblems(md))
    .concat(missingAspectProblems(md));
}

/** One human-readable line per refusal problem, for a tool's stderr. */
export function describeRefusals(problems) {
  const shape = problems.filter((p) => p.kind.startsWith('coverage-note-'));
  const aspect = problems.filter((p) => p.kind === 'unknown-aspect' || p.kind === 'missing-aspect'
    || p.kind === 'missing-section' || p.kind === 'duplicate-aspect' || p.kind === 'aspect-out-of-order');
  const rest = problems.filter((p) => !shape.includes(p) && !aspect.includes(p));
  return describeProblems(rest)
    .concat(describeCoverageNoteProblems(shape))
    .concat(describeAspectProblems(aspect));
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
    const stripped = line.replace(/^[ \t]+/, '');
    const indented = stripped !== line;
    if (indented) {
      const looksLikeHeading = headingText(stripped) !== null;
      if (looksLikeHeading && indentColumns(line) >= 4) {
        problems.push({ line: i + 1, kind: 'indented-structure', text: stripped.slice(0, 72) });
        return;
      }
      if (looksLikeHeading) problems.push({ line: i + 1, kind: 'indented-heading', text: stripped.slice(0, 72) });
      // Read on only when the heading was meant as structure; an indented bullet
      // is inert and is skipped here exactly as it is skipped everywhere else.
      if (!looksLikeHeading) return;
    }
    const line_ = indented ? stripped : line;

    if (isHeading(line_, 2)) {
      const text = headingText(line_);
      sectionKey = sectionOf(text);
      coverageSubheadingSeen = false;
      if (sectionKey === null) problems.push({ line: i + 1, kind: 'unmapped-section', text });
      return;
    }
    if (isHeading(line_, 3)) {
      const text = headingText(line_);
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
  };
  return problems.map((p) => 'line ' + p.line + '  ' + (label[p.kind] || p.kind) + ': "' + p.text + '"');
}
