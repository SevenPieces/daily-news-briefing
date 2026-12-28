#!/usr/bin/env node
// Markdown -> self-contained HTML for the daily-news-briefing skill.
// Zero dependencies. Usage: node render-html.mjs briefing.md [--out briefing.html]
// Inline CSS and JS only; the result opens correctly from file:// offline.
//
// Exit: 0 the HTML was written; 2 usage, an unreadable briefing, an unwritable
// --out, or a briefing the output contract refuses when the deliverable itself
// was asked for (a refusal to evaluate - the convention the gate scripts keep:
// md-to-items, check-diversity, check-provenance and check-research).
// There is no exit 1: the tool refuses (2) rather than writing a deliverable it
// cannot stand behind. A briefing the gates refuse is never written to its
// contract deliverable (briefing-YYYY-MM-DD.html); a render to any other path is
// a preview of a draft and is written as asked.

import { closeSync, constants as fsConstants, fstatSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { STORY_SECTIONS, closesFence, describeRefusals, fenceAt, gateVerdict, isStoryLine, readHeading, sectionOf, titleHeading } from './lib/sections.mjs';
import { basename, dirname, join, resolve } from 'node:path';

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

function esc(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

// F14 (2026-10-22 finding 3): an Asia/Shanghai "YYYY-MM-DD HH:MM" write stamp.
function shanghaiStamp(ms = Date.now()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(new Date(ms)).reduce((a, p) => (a[p.type] = p.value, a), {});
  return parts.year + '-' + parts.month + '-' + parts.day + ' ' + parts.hour + ':' + parts.minute;
}

// Only an http(s) URL may become an href. esc() escapes the text but says
// nothing about the scheme, so a javascript: or data: URL arriving from a
// publisher feed's <link>, or pasted from a poisoned search result, would
// otherwise be emitted as executable script inside the delivered file:// page.
// An empty result means "not a link": the caller renders the text instead.
function safeUrl(url) {
  const u = String(url || '').trim();
  return /^https?:\/\//i.test(u) ? u : '';
}

function linkify(text) {
  let out = '';
  let rest = String(text);
  while (true) {
    const i = rest.indexOf('http');
    if (i < 0) { out += esc(rest); break; }
    out += esc(rest.slice(0, i));
    let j = i;
    while (j < rest.length && rest[j] !== ' ' && rest[j] !== '<' && rest[j] !== ')') j++;
    const url = rest.slice(i, j);
    const safe = safeUrl(url);
    out += safe
      ? '<a href="' + esc(safe) + '" target="_blank" rel="noopener">' + esc(url) + '</a>'
      : esc(url);
    rest = rest.slice(j);
  }
  return out;
}

function findRefStart(text) {
  let best = -1;
  for (const key of ['[src:', '[alt:', '[find:']) {
    const i = text.indexOf(key);
    if (i >= 0 && (best < 0 || i < best)) best = i;
  }
  return best;
}

function parseStory(line) {
  const provMatch = /\[prov:(full|feed|link)\];?/.exec(line);
  const provenance = provMatch ? provMatch[1] : '';
  let rest = line.slice(2).trim();
  let headline = '';
  if (rest.startsWith('**')) {
    const end = rest.indexOf('**', 2);
    if (end > 0) {
      headline = rest.slice(2, end).trim();
      rest = rest.slice(end + 2).trim();
    }
  }
  if (!headline) { headline = rest; rest = ''; }
  if (rest.startsWith('- ')) rest = rest.slice(2).trim();
  else if (rest.startsWith('– ')) rest = rest.slice(2).trim();
  else if (rest.startsWith('— ')) rest = rest.slice(2).trim();

  let summary = '';
  let tail = '';
  const refStart = findRefStart(rest);
  if (refStart >= 0) {
    summary = rest.slice(0, refStart).trim();
    tail = rest.slice(refStart);
  } else {
    const tagStart = rest.indexOf(' #');
    if (tagStart >= 0) {
      summary = rest.slice(0, tagStart).trim();
      tail = rest.slice(tagStart);
    } else {
      summary = rest.trim();
    }
  }

  const refs = [];
  const tags = [];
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
      tags.push(tail.slice(i + 1, j).trim());
      i = j;
    } else {
      i++;
    }
  }
  return { headline, summary, refs, tags, provenance };
}

const PROV = {
  full: ['p-full', 'Article body obtained from the cited page'],
  feed: ['p-feed', 'Publisher feed: summary from the outlet own RSS'],
  link: ['p-link', 'Link only: open the original to read'],
};

function renderStory(line, index, aspectToken, counts) {
  const story = parseStory(line);
  // A null token means the line sits under no aspect; it is still a story line
  // for the report, but there is no aspect count to move.
  if (aspectToken) counts[aspectToken] = (counts[aspectToken] || 0) + 1;
  const primary = story.refs.find((r) => r.kind === 'src' && r.url);
  const primaryUrl = primary ? safeUrl(primary.url) : '';
  const prov = story.provenance && PROV[story.provenance]
    ? '<span class="prov ' + PROV[story.provenance][0] + '" title="' + esc(PROV[story.provenance][1]) + '"></span>'
    : '';
  const headline = primaryUrl
    ? '<a class="hl" href="' + esc(primaryUrl) + '" target="_blank" rel="noopener">' + esc(story.headline) + '</a>'
    : '<span class="hl">' + esc(story.headline) + '</span>';
  const badges = [];
  for (const ref of story.refs) {
    const cls = ref.kind === 'src' ? 'badge src' : ref.kind === 'find' ? 'badge find' : 'badge alt';
    const text = ref.kind === 'find' ? '\ud83d\udd0d ' + (ref.label || 'search') : (ref.label || (ref.kind === 'src' ? 'source' : 'also'));
    const refUrl = safeUrl(ref.url);
    if (refUrl) badges.push('<a class="' + cls + '" href="' + esc(refUrl) + '" target="_blank" rel="noopener">' + esc(text) + '</a>');
    else badges.push('<span class="' + cls + '">' + esc(text) + '</span>');
  }
  const tagHtml = story.tags.map((t) => '<span class="tag t-' + esc(t) + '">' + esc(t) + '</span>').join('');
  const needsOriginal = story.tags.includes('paywalled') || story.tags.includes('unverified');
  const original = needsOriginal && primaryUrl
    ? '<a class="orig" href="' + esc(primaryUrl) + '" target="_blank" rel="noopener">原文 / Original \u2197</a>'
    : '';
  const summary = story.summary ? '<p class="sum">' + esc(story.summary) + '</p>' : '';
  return '<li class="story" id="it-' + index + '"><div class="hlrow">' + prov + headline + '</div>' + summary + '<div class="badges">' + badges.join('') + tagHtml + original + '</div></li>';
}

function renderTable(rows) {
  if (rows.length < 2) return '';
  const cells = (row) => {
    let text = row.trim();
    if (text.startsWith('|')) text = text.slice(1);
    if (text.endsWith('|')) text = text.slice(0, -1);
    return text.split('|').map((c) => c.trim());
  };
  const head = cells(rows[0]);
  const body = rows.slice(2).map(cells);
  let html = '<div class="tablewrap"><table><thead><tr>';
  for (const h of head) html += '<th>' + esc(h) + '</th>';
  html += '</tr></thead><tbody>';
  for (const row of body) {
    html += '<tr>';
    for (const c of row) html += '<td>' + esc(c) + '</td>';
    html += '</tr>';
  }
  return html + '</tbody></table></div>';
}

const mdPath = process.argv[2];
if (!mdPath) {
  process.stderr.write('usage: render-html.mjs briefing.md [--out briefing.html]\n');
  process.exit(2);
}
const outPath = arg('--out', mdPath.replace(/\.md$/, '') + '.html');
// R3: the briefing is a caller-supplied path, and readFileSync() on a FIFO
// blocks in open() until a writer appears - a renderer that never returns a
// verdict (N4). statSync() follows a symbolic link, so a link to a regular file
// still works; a missing file is left to the read below, which reports it in its
// own existing words.
try {
  if (!statSync(mdPath).isFile()) {
    console.error('render-html: ' + mdPath + ' is not a regular file, so it cannot be read as the briefing'
      + ' (a pipe, socket or directory would block or misreport the read); refusing to read it.');
    process.exit(2);
  }
} catch { /* no such file: the read below owns that case, message and all */ }
let md;
let hadBom = false;
try {
  md = readFileSync(mdPath, 'utf8');
  // A UTF-8 BOM is not content: it used to reach the title and the first heading
  // as U+FEFF, and a Markdown file saved by a Windows editor starts with one.
  if (md.charCodeAt(0) === 0xFEFF) { hadBom = true; md = md.slice(1); }
} catch (err) {
  console.error('render-html: cannot read ' + mdPath + ': ' + String((err && err.message) || err));
  process.exit(2);
}
// F10-2/F12-4: the gate verdict governs publication. The documented chain
// reaches this tool only after both gates accepted the briefing, but a direct
// invocation used to publish a briefing both gates refuse. The WHOLE verdict is
// re-read here - gateVerdict(), which carries the structural set AND the two
// gates' own rules (the [prov:*] marker rules, the usable [src:] rule and the
// no-section-on-one-outlet rule) - where this guard used to re-read only the
// structural half, so a document a gate refused for a marker or a diversity
// rule was published under the deliverable name.
//
// The refusal answers for the DELIVERABLE NAME, wherever the file is written and
// whatever the source is called (F11-1). Keying it on the source's own path as
// well - "the output resolves to the source document's .html" - left the layout
// in charge: a refused briefing copied to draft.md, or rendered to the same
// deliverable name in another directory, was published (exit 0) while the
// documented name/pair was refused. The name is the contract's
// (reference/output-contract.md: "briefing-YYYY-MM-DD.html"), so the name is
// what this guard answers for: a refused briefing is never written under it.
//
// Every other path stays the preview the contract keeps: a render to out.html,
// x.html or premise-render.html is a draft a run can still inspect, and that
// affordance is pinned by tests/hardening-2026-10-11-f9.test.mjs.
if (/^briefing-\d{4}-\d{2}-\d{2}\.html$/.test(basename(outPath))) {
  const gateRefusals = gateVerdict(md);
  if (gateRefusals.length) {
    process.stderr.write('render-html: refusing to publish the briefing ' + mdPath
      + ': it does not match the output contract, so nothing is written to ' + outPath + ':\n');
    for (const line of describeRefusals(gateRefusals)) process.stderr.write('  ' + line + '\n');
    process.exit(2);
  }
}
// F14: for the contract deliverable, re-cut the generated stamp to the final
// write minute in both the Markdown metadata line and the HTML, so the stamp
// cannot drift from the artifact while the step chain runs.
if (/^briefing-\d{4}-\d{2}-\d{2}\.html$/.test(basename(outPath))) {
  const stamp = shanghaiStamp();
  const mdLines = md.split('\n');
  const metaAt = mdLines.findIndex((line) => line.startsWith('_') && line.trim().endsWith('_'));
  if (metaAt >= 0 && /generated \d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(mdLines[metaAt])) {
    const recut = mdLines[metaAt].replace(/generated \d{4}-\d{2}-\d{2} \d{2}:\d{2}/, 'generated ' + stamp);
    if (recut !== mdLines[metaAt]) {
      mdLines[metaAt] = recut;
      md = mdLines.join('\n');
      try {
        writeFileSync(mdPath, (hadBom ? '\uFEFF' : '') + md);
      } catch (err) {
        process.stderr.write('render-html: cannot re-cut the generated stamp in ' + mdPath + ': '
          + String((err && err.message) || err) + '\n');
        process.exit(2);
      }
    }
  }
}
const lines = md.split('\n');

let title = 'Daily Briefing';
let meta = '';
// F9-4: THE title reader (lib/sections.mjs), whose prefix normalisation is the
// one both gates read headings with. The private `startsWith('# ')` test this
// replaced saw only a column-zero title: with the title line indented, written
// behind a BOM and a space, or behind an NBSP, both gates still accepted the
// document (the line is not a section heading to refuse), while this renderer
// published its default `<h1>` and re-published the real title as a paragraph.
// The reader is the same one the section headings ask, so the artifact's title
// is the document's title at any prefix.
const firstTitle = lines[0] ? titleHeading(lines[0]) : null;
if (firstTitle !== null) title = firstTitle;
for (const line of lines) {
  if (line.startsWith('_') && line.trim().endsWith('_')) { meta = line.trim().slice(1, -1); break; }
}

const counts = {};
// The aspect tokens whose count is interpolated after every story is counted.
const countTokens = [];
const topics = [];
const html = [];
let openSection = false;
let openDetails = false;
let inList = false;
let inPlain = false;
let tableRows = [];
let secIndex = -1;
let aspIndex = -1;      // unique id and count key for every aspect h3 (notes render plain)
let aspectCount = 0;    // contract aspects only: h3 under Global or China
let currentAspect = '';
let currentSection = '';
let storyIndex = 0;

// A bullet in these sections is a list entry, never a story card, so it must
// not be measured against the provenance contract. Kept in step with the same
// list in scripts/check-provenance.mjs.
const NON_STORY_SECTION = /^(Sources|Coverage note|Market snapshot)/i;

// The one-line provenance key, repeated under every story-bearing section
// heading so a reader has it in view without hovering a dot. Sections excluded
// by NON_STORY_SECTION carry no dots, so they get no key.
const PROV_KEY = '<p class="provkey"><span class="prov p-full"></span>Article body<span class="sep">&middot;</span><span class="prov p-feed"></span>Publisher feed<span class="sep">&middot;</span><span class="prov p-link"></span>Link only</p>';

// F2: a fenced block is rendered as a code block, never read as structure - the
// headings and story lines inside it reach the reader as the quoted text they
// are, not as a second section or a story card.
let inFence = false;
let fenceBody = [];
let fenceOpen = null;

function closeFence() {
  if (!inFence) return;
  html.push('<pre class="code"><code>' + esc(fenceBody.join('\n')) + '</code></pre>');
  inFence = false;
  fenceBody = [];
  fenceOpen = null;
}

function flushList() { if (inList) { html.push('</ul>'); inList = false; } }
function flushPlain() { if (inPlain) { html.push('</ul>'); inPlain = false; } }
function flushTable() { if (tableRows.length) { html.push(renderTable(tableRows)); tableRows = []; } }
function closeDetails() {
  flushList(); flushPlain();
  if (openDetails) { html.push('</div></details>'); openDetails = false; }
}
function closeSection() {
  closeDetails(); flushTable();
  if (openSection) { html.push('</section>'); openSection = false; }
}

for (const raw of lines) {
  const line = raw.replace(/\s+$/, '');
  // The fence toggle is read before any structural test: a fence body is inert,
  // so only the fence itself opens and closes the code block.
  if (inFence) {
    // F53: the closing question is the one lib/sections.mjs asks, so the renderer
    // and the gates cannot disagree. Testing the closing line with fenceAt() - the
    // OPENER predicate - accepted an info string, so a crafted closing line
    // carrying one ended the block here while every gate still read it as content,
    // and the renderer then published a section and story cards no gate counted.
    if (closesFence(fenceOpen, line)) closeFence();
    else fenceBody.push(line);
    continue;
  }
  const fence = fenceAt(line);
  if (fence) {
    flushList(); flushPlain(); flushTable(); closeDetails();
    inFence = true; fenceOpen = fence; fenceBody = [];
    continue;
  }
  if (!line.trim()) { flushTable(); continue; }
  // The same title reader decides what an H1 line is: skipping only the
  // column-zero spelling published the indented / BOM-prefixed title line as a
  // paragraph even once the title itself was read (F9-4).
  if (titleHeading(line) !== null) continue;
  if (line.startsWith('_') && line.trim().endsWith('_')) continue;

  // F31/R2: THE heading reader lib/sections.mjs and both gates use. A heading
  // indented up to three spaces and a BOM-prefixed heading are read as the
  // heading they were meant to be, so the rendered document is the one the gates
  // measured: the renderer used to strip spaces but not the BOM, so a
  // BOM-prefixed "## Coverage note / 覆盖说明" was published as a paragraph and
  // the Coverage-note section vanished from the artifact the gates accepted.
  // Four or more columns stays CommonMark's indented code block.
  const head = readHeading(line);
  if (head && head.level === 2) {
    closeSection(); flushTable();
    secIndex++;
    const name = head.text;
    currentSection = name;
    // A story line is counted against the aspect it sits under, and only while
    // it sits under one. Without this reset a story in a section with no
    // '### ' - the Watchlist - was counted against the last aspect of the
    // section before it, so a two-story 社会 under a two-entry Watchlist
    // rendered as "社会 4" in the delivered 2026-10-07 HTML.
    currentAspect = null;
    const id = 's' + secIndex;
    topics.push({ level: 2, id, name });
    html.push('<section class="sec" id="' + id + '"><h2>' + esc(name) + '</h2>'
      + (STORY_SECTIONS.has(sectionOf(name)) ? PROV_KEY : ''));
    openSection = true;
    continue;
  }

  if (head && head.level === 3) {
    closeDetails(); flushTable();
    // F16: the Coverage note's one blessed Additional-notes heading is a plain
    // sub-heading, not a collapsible aspect block: no count, no navigation.
    if (sectionOf(currentSection) === 'coverage') {
      html.push('<h3 class="note-heading">' + esc(head.text) + '</h3>');
      currentAspect = null;
      continue;
    }
    aspIndex++;
    // Only a Global/China aspect heading is a collapsible block and advances the
    // aspect count; the Coverage note's Additional notes heading was handled
    // above as a plain sub-heading.
    if (sectionOf(currentSection) === 'global' || sectionOf(currentSection) === 'china') aspectCount++;
    // (A fragment with no Coverage note is still counted here: the figure is a
    // property of the document's own aspects, never of a rule about briefings.)
    const name = head.text;
    currentAspect = 'c' + aspIndex;
    counts[currentAspect] = counts[currentAspect] || 0;
    // The count is filled in after the document is assembled: at this point no
    // story beneath the heading has been counted yet, so reading the count here
    // wrote an empty span for every aspect that actually had stories.
    countTokens.push(currentAspect);
    const id = 'a' + aspIndex;
    topics.push({ level: 3, id, name });
    html.push('<details class="aspect" id="' + id + '" open><summary><span class="ah">' + esc(name) + '</span><span class="count">%%' + currentAspect + '%%</span></summary><div class="aspect-body">');
    openDetails = true;
    continue;
  }

  if (line.trim().startsWith('|')) {
    flushList(); flushPlain();
    tableRows.push(line.trim());
    continue;
  }

  if (line.startsWith('- ')) {
    flushTable(); flushPlain();
    // The same predicate the two gates and md-to-items use, so the three
    // cannot drift: a story line opens with a bold headline, and only the four
    // story sections carry stories.
    const isStory = STORY_SECTIONS.has(sectionOf(currentSection)) && isStoryLine(line);
    if (isStory) {
      if (!inList) { html.push('<ul class="stories">'); inList = true; }
      storyIndex++;
      // A story line under a story section with no aspect above it - the
      // Watchlist - belongs to no aspect and is counted against none.
      if (currentAspect) html.push(renderStory(line, storyIndex, currentAspect, counts));
      else html.push(renderStory(line, storyIndex, null, counts));
    } else {
      if (!inPlain) { html.push('<ul class="plain">'); inPlain = true; }
      html.push('<li>' + linkify(line.slice(2).trim()) + '</li>');
    }
    continue;
  }

  flushList(); flushPlain(); flushTable();
  const trimmed = line.trim();
  if (trimmed.startsWith('(') || trimmed.startsWith('（')) {
    html.push('<p class="quiet">' + esc(trimmed) + '</p>');
  } else {
    html.push('<p>' + linkify(trimmed) + '</p>');
  }
}
closeFence();
closeSection();

const topicsHtml = topics.map((t) => '<a class="lvl' + t.level + '" href="#' + t.id + '">' + esc(t.name) + '</a>').join('');
let body = html.join('\n');
// Every token is consumed exactly once. replaceAll is wrong (a literal '%%c0%%'
// typed into a summary would move the count) and replace() is worse: the first
// occurrence wins, so a token appearing earlier in the text left the real aspect
// span unsubstituted and printed '%%c2%%' in the deliverable. The token is
// consumed at its first occurrence and removed from the text entirely.
for (const token of countTokens) {
  const placeholder = '%%' + token + '%%';
  const at = body.indexOf(placeholder);
  if (at >= 0) body = body.slice(0, at) + String(counts[token] || 0) + body.slice(at + placeholder.length);
}

const css = [
  ':root{--bg:#0f1216;--panel:#161b22;--panel2:#1c232c;--fg:#e6edf3;--dim:#9aa7b4;--line:#28313c;--acc:#4da3ff;--new:#2ea043;--follow:#d29922;--warn:#f85149;}',
  '*{box-sizing:border-box;}',
  'body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.55 -apple-system,Segoe UI,Roboto,Noto Sans SC,Helvetica,Arial,sans-serif;}',
  'a{color:var(--acc);text-decoration:none;} a:hover{text-decoration:underline;}',
  'header.top{padding:20px 0 12px;border-bottom:1px solid var(--line);background:var(--panel);}',
  '.wrap{max-width:1100px;margin:0 auto;padding:0 22px;}',
  '.topics{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px;}',
  '.topics a{font-size:13px;padding:4px 9px;border:1px solid var(--line);border-radius:999px;white-space:nowrap;color:var(--dim);}',
  '.topics a:hover{color:var(--fg);border-color:var(--acc);}',
  '.topics a.lvl3{opacity:.85;}',
  'header.top h1{margin:0 0 6px;font-size:22px;}',
  '.meta{color:var(--dim);font-size:13px;margin:0 0 12px;}',
  '.controls{display:flex;gap:14px;align-items:center;flex-wrap:wrap;}',
  '#q{flex:1;min-width:220px;background:var(--panel2);border:1px solid var(--line);color:var(--fg);border-radius:8px;padding:8px 12px;font-size:14px;}',
  '.tog{color:var(--dim);font-size:13px;display:flex;gap:6px;align-items:center;}',



  'main{padding:18px 22px 60px;max-width:1100px;margin:0 auto;}',
  'html{scroll-behavior:smooth;}',
  '#toTop{position:fixed;right:22px;bottom:22px;z-index:20;display:flex;align-items:center;justify-content:center;width:44px;height:44px;border-radius:999px;border:1px solid var(--line);background:var(--panel2);color:var(--fg);cursor:pointer;font-size:18px;line-height:1;box-shadow:0 4px 14px rgba(0,0,0,.35);text-decoration:none;}',
  '#toTop:hover{border-color:var(--acc);color:var(--acc);text-decoration:none;}',
  'section.sec{margin:0 0 26px;} h2{font-size:19px;margin:22px 0 10px;border-bottom:1px solid var(--line);padding-bottom:6px;}',
  'details.aspect{background:var(--panel);border:1px solid var(--line);border-radius:10px;margin:10px 0;}',
  'details.aspect>summary{cursor:pointer;padding:10px 14px;font-weight:600;display:flex;justify-content:space-between;align-items:center;list-style:none;}',
  'details.aspect>summary::-webkit-details-marker{display:none;}',
  '.count{color:var(--dim);font-weight:400;font-size:13px;}',
  '.aspect-body{padding:2px 14px 12px;}',
  'ul.stories{list-style:none;margin:0;padding:0;}',
  'li.story{background:var(--panel2);border:1px solid var(--line);border-radius:8px;padding:10px 12px;margin:8px 0;}',
  '.hlrow{display:flex;gap:8px;align-items:baseline;} .hl{font-weight:600;margin-bottom:4px;} a.hl{color:var(--fg);} a.hl:hover,span.hl:hover{color:var(--acc);} .sum{margin:0 0 7px;color:var(--fg);}',
  '.badges{display:flex;gap:6px;flex-wrap:wrap;align-items:center;}',
  '.badge{font-size:12px;padding:2px 8px;border-radius:999px;border:1px solid var(--line);}',
  '.badge.src{background:#132b45;color:#9fd0ff;border-color:#1d4a75;}',
  '.badge.alt{background:#1a2230;color:var(--dim);}',
  '.badge.find{background:#2a2412;color:#f0d59a;border-color:#5a4a1d;border-style:dashed;}',
  '.tag{font-size:11px;padding:2px 7px;border-radius:999px;text-transform:uppercase;letter-spacing:.04em;}',
  '.t-new{background:#12351d;color:#7ee2a1;} .t-followup{background:#3a2d0d;color:#f0c96b;}',
  '.t-developing{background:#3a230d;color:#ffb27a;} .t-paywalled{background:#2b1d33;color:#d9a7ff;}',
  '.t-unverified{background:#3a1517;color:#ff9d9d;}',
  '.prov{width:9px;height:9px;border-radius:999px;display:inline-block;flex:0 0 auto;} .p-full{background:#2ea043;} .p-feed{background:#4da3ff;} .p-link{background:#d29922;}',
  '.provkey{display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin:8px 0 0;font-size:12px;color:var(--dim);} .provkey .sep{opacity:.5;margin:0 4px;}',
  '.orig{font-size:12px;color:var(--acc);}',
  '.tablewrap{overflow-x:auto;} table{border-collapse:collapse;width:100%;font-size:14px;}',
  'th,td{border:1px solid var(--line);padding:7px 10px;text-align:left;} th{background:var(--panel2);}',
  '.quiet{color:var(--dim);font-style:italic;padding:8px 12px;border-left:3px solid var(--line);background:var(--panel);}',
  '.note-heading{font-size:16px;margin:16px 0 6px;font-weight:600;}',
  'pre.code{background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:10px 12px;overflow-x:auto;font-size:13px;}',
  'pre.code code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:pre;}',
  'ul.plain{margin:6px 0 6px 18px;}',
  '@media print{:root{--bg:#fff;--panel:#fff;--panel2:#fafafa;--fg:#111;--dim:#555;--line:#bbb;}',
  '.controls,.topics,#toTop{display:none;} body{font-size:11pt;} details.aspect{border:1px solid #ccc;} li.story{break-inside:avoid;}}',
].join('\n');

const js = [
  '(function(){',
  '  var stories = Array.prototype.slice.call(document.querySelectorAll(".story"));',
  '  var q = document.getElementById("q");',
  '  var collapse = document.getElementById("collapse");',
  '  function apply(){',
  '    var v = (q.value || "").toLowerCase().trim();',
  '    stories.forEach(function(s){ s.style.display = (!v || s.textContent.toLowerCase().indexOf(v) >= 0) ? "" : "none"; });',
  '    Array.prototype.slice.call(document.querySelectorAll("details.aspect")).forEach(function(d){',
  '      var shown = d.querySelectorAll(".story").length === 0 ? true : Array.prototype.slice.call(d.querySelectorAll(".story")).some(function(s){ return s.style.display !== "none"; });',
  '      d.style.display = shown ? "" : "none";',
  '      if (v && shown) d.setAttribute("open", "");',
  '    });',
  '  }',
  '  q.addEventListener("input", apply);',
  '  collapse.addEventListener("change", function(){',
  '    Array.prototype.slice.call(document.querySelectorAll("details.aspect")).forEach(function(d){',
  '      if (collapse.checked) d.removeAttribute("open"); else d.setAttribute("open", "");',
  '    });',
  '  });',
  '})();',
].join('\n');

/**
 * F-1 (audit of every write site): a caller-supplied output destination that is
 * NOT a regular file once a symbolic link is followed must never be written.
 * The mirror of the R3 read guard above, for the deliverable this tool writes.
 * A destination that does not exist yet keeps the ordinary create route, and a
 * path that cannot be resolved for any other reason is refused rather than
 * reaching open(). The diagnostic keeps the "cannot write" wording this tool
 * already uses, so an unreadable or unwritable --out is still one shape to a
 * caller.
 *
 * F-21-1/R2 (fix round 5): the classification must not MODIFY what it classifies.
 * The caller passes options.nonDestructive for the DELIVERABLE path, which is a
 * rename destination and must survive a failed write byte for byte; the temp
 * path is classified with O_CREAT|O_TRUNC because it is the file the bytes are
 * written into.
 */
function requireWritableOut(path, options = {}) {
  // F-6 (fix round 4): the destination is OPENED NON-BLOCKING and that open is
  // the classification, so a FIFO swapped in between a stat and the write can no
  // longer wedge the tool and ENXIO is the "this target would block" answer. The
  // descriptor returned is the one the caller writes through.
  // F-21-1/R2 (fix round 5): the DELIVERABLE path is classified NON-DESTRUCTIVELY,
  // the pattern writeStateAtomic() already used for the state destination. The
  // previous revision opened --out with O_CREAT|O_TRUNC and used the descriptor
  // only to classify, so the classification DESTROYED the file it was protecting
  // - measured: --out through a symlink left the 26-byte target at 0 bytes - and
  // it also emptied the previous deliverable before the temp write could fail.
  // The options.nonDestructive call opens without O_CREAT and without O_TRUNC,
  // so it asks what the name RESOLVES TO without touching it; a missing name
  // keeps the ordinary create route, because this tool writes <out>.<pid>.tmp
  // and RENAMES it over --out, so the destination never has to be created here.
  // The temp file is still opened O_CREAT|O_TRUNC - it is the file the bytes go
  // into, and it does not exist yet on the ordinary route.
  const flags = fsConstants.O_WRONLY | fsConstants.O_NONBLOCK
    | (options.nonDestructive ? 0 : (fsConstants.O_CREAT | fsConstants.O_TRUNC));
  let fd;
  try {
    fd = openSync(path, flags, options.nonDestructive ? undefined : 0o644);
  } catch (err) {
    if (err && err.code === 'ENOENT') return undefined; // no parent directory: the write owns it
    if (err && err.code === 'ENXIO') {
      process.stderr.write('render-html: cannot write ' + path + ': it is a pipe (FIFO), which opens non-blocking'
        + ' as ENXIO - this tool\'s "this target would block" answer; refusing to write it.\n');
      process.exit(2);
    }
    if (err && err.code === 'EISDIR') {
      process.stderr.write('render-html: cannot write ' + path + ': it is a directory; a directory fails the write'
        + ' with EISDIR; refusing to write it.\n');
      process.exit(2);
    }
    process.stderr.write('render-html: cannot write ' + path + ': it cannot be resolved to a file ('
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
    process.stderr.write('render-html: cannot write ' + path + ': it is ' + what + ' once a symbolic link '
      + 'is followed (a pipe, socket or directory would block or misreport the write); refusing to write it.\n');
    process.exit(2);
  }
  return fd;
}

const doc = '<!doctype html>\n<html lang="zh-CN">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n<title>' + esc(title) + '</title>\n<style>\n' + css + '\n</style>\n</head>\n<body id="top">\n<header class="top"><div class="wrap"><h1>' + esc(title) + '</h1><p class="meta">' + esc(meta) + '</p><div class="controls"><input id="q" type="search" placeholder="Search / 搜索"><label class="tog"><input type="checkbox" id="collapse"> collapse all / 折叠全部</label></div><nav class="topics">' + topicsHtml + '</nav></div></header>\n\n<main>\n' + body + '\n</main>\n<script>\n' + js + '\n</script>\n<a id="toTop" href="#top" aria-label="Back to top" title="Back to top / 回到顶部">&#8593;</a>\n</body>\n</html>\n';

// The HTML is the deliverable, so it is explicitly world-readable rather than
// inheriting the process umask; the scripts' other outputs are local state and
// are written 0600.
// The deliverable is written like every other output path: a failure is a
// diagnostic and exit 2, not a raw stack trace out of an unguarded write. An
// --out naming a directory or an unwritable path used to exit 1 with six frames
// of Node internals and no message.
try {
  // The deliverable is written like the state file: to a temp name in the same
  // directory and renamed over the target, so an interrupted or short write can
  // never leave a truncated HTML at the delivered path.
  const tmp = outPath + '.' + process.pid + '.tmp';
  // F-1 (audit): the file-type test comes first on BOTH paths this write touches.
  // writeFileSync() opens with O_WRONLY|O_CREAT|O_TRUNC, and open() on a FIFO
  // BLOCKS until a reader appears - for ever, with zero output - while a socket
  // blocks the same way; the catch below cannot help, because it only runs once
  // open() RETURNS. A FIFO at the DELIVERABLE path is the worse shape of the
  // two: the rename over it would silently replace the caller's pipe with a
  // regular file. The test is statSync(), which FOLLOWS a symbolic link, so a
  // link to a regular file still works exactly as before.
  //
  // F-6 (fix round 4): both paths are opened NON-BLOCKING by the guard, and the
  // deliverable is written through the temp file's own descriptor - there is no
  // second open() for a FIFO to be swapped into. The guard's open of the
  // deliverable path is a classification only (the rename replaces that name
  // atomically), and the descriptor is closed immediately so nothing leak.
  //
  // F-22-3 (fix round 6): THE DELIVERABLE IS CLASSIFIED FIRST, before the temp
  // name exists. requireWritableOut(tmp) opens the temp O_CREAT|O_TRUNC, and a
  // refusal of --out calls process.exit(2) from inside its own guard, past
  // every unlink in this block - so measuring --out as a DIRECTORY or a FIFO
  // left deliverable.html.<pid>.tmp on disk behind a run that wrote nothing.
  // That was a regression against the order 7297425 used, which classified
  // --out first: MEASURED, --out as a directory and --out as a FIFO now leave
  // NO temp, exactly as at 7297425, while e9029c2 and 6cf414a both left one.
  // A successful write still opens the temp, writes it and renames it, with a
  // normal path measuring 20100 bytes. The deliverable's own refusal still
  // cannot have touched the file it refuses, because its open is
  // nonDestructive, so this order gives up nothing.
  //
  // MEASURED for --out /dev/null, in both orders: exit 2 with
  // "cannot write /dev/null: EBUSY ... rename '/dev/null.<pid>.tmp' -> '/dev/null'",
  // /dev/null still a character device with its inode unchanged, and no temp
  // left in /dev. The classification ACCEPTS a character device at a rename
  // destination and the rename is what refuses it, so this order changes
  // nothing about that shape.
  const outFd = requireWritableOut(outPath, { nonDestructive: true });
  if (outFd !== undefined) { try { closeSync(outFd); } catch { /* nothing to close */ } }
  const tmpFd = requireWritableOut(tmp);
  try {
    if (tmpFd !== undefined) {
      try {
        // F-21-2 (fix round 5): writeFileSync on the descriptor loops and
        // throws on a short write; writeSync returned the partial count and the
        // truncated temp was renamed over the deliverable as a success.
        writeFileSync(tmpFd, doc, { mode: 0o644 });
      } finally {
        closeSync(tmpFd);
      }
    } else {
      writeFileSync(tmp, doc, { mode: 0o644 });
    }
    renameSync(tmp, outPath);
  } catch (err) {
    try { unlinkSync(tmp); } catch { /* nothing to remove */ }
    throw err;
  }
} catch (err) {
  process.stderr.write('render-html: cannot write ' + outPath + ': ' + String((err && err.message) || err) + '\n');
  process.exit(2);
}
// storyLines counts story lines in the rendered HTML, one per rendered story
// list item (a Top story and its required aspect copy are two story lines).
// bytes is the size of the file just written, in real UTF-8 bytes. It used to
// be String#length, which counts UTF-16 code units: right for pure ASCII,
// wrong by thousands on a bilingual briefing (44382 reported for 46970 bytes).
process.stdout.write(JSON.stringify({ out: outPath, bytes: Buffer.byteLength(doc, 'utf8'), storyLines: storyIndex, sections: secIndex + 1, aspects: aspectCount }) + '\n');
