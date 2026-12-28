# Output contract

## Files

| File | Role |
|---|---|
| briefing-YYYY-MM-DD.md | editable source, written by the agent |
| briefing-YYYY-MM-DD.html | the deliverable, produced by render-html.mjs |
| briefing-state.json | memory, written by update-state.mjs (plan records the window; update writes the state) |
| .markets.json | run artifact: the market collector's rows, kept in the output directory |
| .feeds.json | run artifact: the feed collector's output, kept in the output directory |
| .items.json | run artifact: the parsed item index, written by md-to-items.mjs, kept in the output directory |
| .run-report.md | run artifact: the run's own process reporting, hidden and written `0600` by the agent, kept in the output directory. It is never a deliverable and may be absent. It is the one permitted home for run mechanics - the per-URL and per-agent fetch bookkeeping, duplicate-count arithmetic, date-source label inventories, archive no-ops and tie-break reasoning the Coverage note may not carry |
| .state-seed.json | run artifact: the hidden `0600` copy of the state as it stood before `plan` or `update` touched it, written by the agent at Step 1 and deleted at the end of Step 7, after the delivery is presented and the sweep has run. It keeps the post-`update` repair possible for the whole run |
| .fetch-ledger.json | run artifact: every URL the run fetched, with the per-agent split and the union, written by the agent (reference/research-input.md), kept in the output directory. It also records the blocked-wire canonical URL resolutions and the archive attempts as `blockedWireResolutions` and `archiveAttempts`; an empty array is the shape when the run probed nothing - never omitted, never null. A publisher page blocked by 401/402/403 is not a blocked-wire resolution: it goes in the run-level `blockedPublisherPages` note and the coverage note's `Sourcing gap:` bullet |

Deliver only the HTML. Keep the Markdown, the state and the run artifacts
(`.markets.json`, `.feeds.json`, `.items.json`, `.fetch-ledger.json`) on disk.

## Markdown structure

    # Daily Briefing / 每日简报 - 2026-09-10
    _Asia/Shanghai - generated 2026-09-10 17:30 - Last briefing 2026-09-05 - covering latest 72h (2026-09-07 17:00 -> 2026-09-10 17:00 Asia/Shanghai) - 48h not covered_

The `generated` stamp is the final write minute: `render-html.mjs` re-cuts it in
both the Markdown metadata line and the rendered deliverable HTML when writing
the contract deliverable (`briefing-YYYY-MM-DD.html`), so it cannot drift from
the artifact; a preview render (`--out` anything else) keeps the source stamp
and writes no input.

    ## Top stories / 今日要闻
    - **Headline** - Summary. [src:BBC 2026-09-10 09:30](https://primary) #new [prov:feed]

    ## Market snapshot / 市场快照
    | Market | Level | Chg | As of |
    |---|---|---|---|
    | S&P 500 | 7636.36 | -0.48% | 2026-09-10 04:03 |
    | 10Y US Treasury | 4.8370 | +3.1 bp | 2026-09-10 02:59 |

    ## Global
    ### Economy
    - **Headline** - Summary. [src:BBC 2026-09-10 09:30](https://primary) [alt:SCMP](https://secondary) #new [prov:feed]

    ### Politics
    (quiet - no significant news today)

    ## China / 中国
    ### 经济
    - **标题** - 摘要。 [src:财新 2026-09-10 09:30](https://primary) #followup [prov:full]

    ## Watchlist / 持续关注
    - **Headline** - one line on what is unresolved. [src:...](...) [prov:feed]

    ## Coverage note / 覆盖说明
    ...

    ## Sources / 来源
    - BBC - https://...
    - 财新 - https://...

`## Sources` carries one line per distinct outlet label cited anywhere in the
briefing, as a `[src:]` or an `[alt:]`; one line per label, with no repeats, in
first-appearance order. The URL is the first URL cited for that label - its
primary when it has one, otherwise its alt URL. The entry shape is exactly:

    - Label - URL

The quiet aspect carries no stories; its heading is followed by the marker, and
nothing else: `(quiet - no significant news today)` under `## Global`,
`(无重大新闻)` under `## China / 中国`. The marker is written in the section's own
language. The renderer treats any paragraph opening with a bracket as the quiet
block, so the marker is what marks it; a run has written
`(quiet - 今日无重要新闻)`, which mixes the two languages and is not the form.

Both gates enforce the list's content, because the heading alone proved nothing:
an empty `## Sources` body, or a list that omitted an outlet the briefing cited,
passed both gates while the deliverable cited the outlet and listed none. The
gate reads the labels the document itself cites - every `[src:]` and `[alt:]`
outside `## Sources` - and refuses the document when the section carries no line
at all, when a cited label has no line, or when one label carries more than one,
naming the section and the outlet. `[find:]` carries a search query, not an
outlet, and is not a citation.

The same rule reads the entry, not only its bullet: any of the three spellings a
run has written opens the outlet it names - `- Label - URL`,
`- Label - URL (accessed DATE)` and `- Label (URL)` - so an off-contract
spelling is never read as a garbage label, and a line that IS in the section
never draws the missing-outlet refusal. The URL half of the clause above is
enforced too: a line whose URL belongs to a site the briefing never cited that
outlet on is refused, naming the section, the outlet and the URL, because that
is a Sources list naming one site while the stories cite another. The list's
order is enforced too: the declared lines appear in first-appearance order, and
a misordered list is refused naming the first out-of-order label. Because
relocating a section's content is a legal edit that changes which label is cited
first (the quiet shape keeps every heading and empties a body), a relocation
must carry its Sources list in the new order. The URL half stays set-based: a
different page under a site the briefing did cite for that outlet is accepted,
and the rule compares against the set of URLs the briefing cites for the label,
so the exact page remains the writer's obligation.

"Site" is the registrable domain, not the exact host: the comparison is
suffix-aware, so `m.gmw.cn` and `www.gmw.cn`, `sc.news.gov.hk` and
`www.news.gov.hk`, and `www.fj.chinanews.com.cn` and `www.chinanews.com.cn`
are one site each, whichever of the pair the stories cite and whatever the
Sources line writes. An outlet's own sibling national domain (`bbc.com` /
`bbc.co.uk`) counts as one site too. Two organisations that merely share a
registry suffix are not one site: `www.fmprc.gov.cn` and
`china-embassy.gov.cn`, or `m.gmw.cn` and a host that only appends the cited
host's name (the suffix-spoofing `m.gmw.cn.evil.test`), stay refused.

## Headings

A `## ` section heading, a `### ` aspect heading and the document's `# ` title
line are read the same way by both gates and by `scripts/render-html.mjs`, through
one reader in `scripts/lib/sections.mjs`: the whole ECMAScript WhiteSpace set that
`String.prototype.trim()` strips - TAB, VT, FF, NBSP, the Zs separators U+1680
and U+2000-U+200A, U+202F, U+205F and U+3000, the line separators U+2028 and
U+2029, and a UTF-8 BOM (U+FEFF) - is removed from the front of the line before
the marks are read, so a heading written behind any of those characters is the
heading it was meant to be. None of them is content, and none of them consumes an
indentation column. Up to three columns of indentation are also removed, where a
space or a tab counts one column; four or more columns is CommonMark's indented
code block, which is not a heading and which both gates refuse by name. An
indented or BOM-prefixed `## Coverage note / 覆盖说明` therefore opens the note
exactly as the unindented one does - every note rule applies under it, the indexer
files its stories under it, and the renderer publishes the section instead of
dropping it from the artifact. The `# ` title line is that reader's too: an
indented, BOM-prefixed or NBSP-prefixed title is the document's title to the
renderer exactly as it is to the gates, so the artifact's `<h1>` carries the
title the document carries and the line is never re-published as a paragraph.

Each mapped section heading appears **exactly once**. A second `## Top stories`,
`## Market snapshot`, `## Global`, `## China`, `## Watchlist`,
`## Coverage note` or `## Sources` heading is refused whichever section it
repeats: the artifact would otherwise carry the section twice - two market
tables, two Sources lists - and splitting a section in two used to satisfy the
aspect rules while the duplicate reached the reader.

A heading line whose text is only whitespace - `## ` followed by one or more of
the characters above and nothing else - is an empty-text section heading. No
section maps it, so both gates refuse it by name and name the line: stripping
the trailing run to tell a terminator from content must not turn the line into a
paragraph the section above it absorbs.

The seven section headings also appear in the order the Markdown-structure block
fixes. A briefing that carries all seven and reorders them - two adjacent
sections swapped, or the whole list reversed - is refused by both gates, naming
the out-of-order section; the rule is the aspect-order rule one level up. Order
is a property of a document that declares the whole contract: a document that
declares only part of it is refused for the sections it is missing, never for the
order of the subset it happens to keep.

Both gates hold a **briefing** to the whole contract: all seven of its sections -
`## Top stories`, `## Market snapshot`, `## Global`, `## China`,
`## Watchlist`, `## Coverage note` and `## Sources` - every declared aspect
heading under each story section, and the mandatory Coverage-note heading. A
document that declares only part of the contract is **INVALID**: every one of the
seven sections is required in its own right, and a document missing any one of
them is refused by both gates, naming the missing sections.

The rules are armed on the document itself, never on the content shapes it
happens to carry. There is no "fragment" reading. A document declaring only
`## Global`, `## China` and possibly the Coverage note is a document missing the
other four sections, and it is refused whichever way it was produced: the four
sections deleted outright; their heading LINES deleted with every byte of their
content kept; or that content relocated under a mapped section, reshaped to prose
or bullets, or moved inside a fence where no line is structure. Nothing a writer
deletes or rewrites can switch the rule off, because a declaration is a heading a
writer can delete and a shape is a shape a writer can rewrite. Deleting the
Coverage-note heading, or any other structural heading, therefore refuses a
briefing rather than shrinking it to a shorter one.

## Fenced blocks

A line whose first non-space run is three or more backticks or tildes opens a
code fence. It may be indented up to three spaces, and the info string after it
may contain backticks and tildes on a tilde fence (a backtick fence's info
string may not contain a backtick). Every line up to the fence that ends the
block is inert: a fenced line is never structure - never a `## ` section, never
a `### ` aspect, never a story line, never counted and never indexed - and the
renderer draws it as a code block. Quoting a section shape or a story line
inside a fence is therefore safe; writing one outside a fence is not.

An unclosed fence is refused: both gates and `md-to-items.mjs` exit non-zero
naming the line the fence opened on, because every line after it would read as
inert and a gate could otherwise pass a briefing it never read. A stray opening
fence is not a formatting choice - it changes the structure, the counts and the
exit code - so close it or delete it before the run finishes.

## Story line grammar

Every story is exactly one Markdown list item:

    - **Headline** - Summary sentence(s). [src:OUTLET YYYY-MM-DD HH:MM](PRIMARY_URL) [alt:OUTLET2](SECONDARY_URL) #tag #tag [prov:MARKER]

- The heading is bold and contains no links.
- The summary is one or two sentences in the section language.
- src carries the primary outlet and its publication time, and its link target
  is the primary URL.
- alt is optional: use one whenever a credible second outlet corroborates the
  same event - check that page's own title, not a search snippet - at most
  three, never padding. The alternate's own title must name the same event as
  the line; a thematic link is not an alternate and is dropped. A gate refuses
  an `[alt:]` whose page title disagrees with the page another record cites at
  that URL (see `reference/research-input.md`).
- Tags are space separated at the end: #new, #followup, #developing,
  #paywalled, #unverified. `#developing` means the story is still unfolding,
  not that the run is tracking it. `#unverified` marks a wire cited without a
  fetchable primary; a publisher's own dated RSS item is itself a primary, so a
  line carried from it is never `#unverified`.
- Never put more than one story in a list item, and never omit src.
- `[find:OUTLET](SEARCH_URL)` is a clearly-labelled search fallback for a
  blocked wire outlet whose canonical URL could not be resolved. It renders as a
  dashed "search" badge, never replaces the mandatory `[src:]`, and a search URL
  is never a primary link.
- That is the one case where `[src:]` does not point at a primary URL: it still
  carries the wire outlet and its publication time, its link target is the same
  search URL, the line is tagged `#unverified`, and
  `[find:OUTLET](SEARCH_URL)` repeats that URL so the badge says search rather
  than article:
  `[src:Reuters 2026-09-10 09:30](https://www.google.com/search?q=HEADLINE) #unverified [find:Reuters](https://www.google.com/search?q=HEADLINE) [prov:link]`
- Strip tracking query strings from a cited URL - the `?at_medium=RSS` a feed
  appends is not part of the address - and keep the parameters the URL needs to
  resolve at all, as a search URL does. Strip to the publisher's own canonical
  form, never to a different page.
- A URL containing `)` is truncated at the first `)` by both `md-to-items.mjs` and
  `render-html.mjs`, so the index stays faithful to the delivered link; prefer a
  primary URL without parentheses.
- A provenance marker is **required** and is the final token on the line:
  `[prov:full]`, `[prov:feed]` or `[prov:link]`, exactly one per story. Trailing
  `#tags` after the marker are also accepted. It renders as a coloured dot, not
  as text. `scripts/check-provenance.mjs` enforces this and exits non-zero when a
  story has no marker, more than one, or a marker that is not the last token.
  The gate also requires a source reference - a `[src:...]` link - on every
  story line. Passing it is necessary, not sufficient, for the state index: a
  line reaches the index only when it also sits under a recognised section
  heading and yields a title, so a bullet under an unrecognised heading, or one
  that carries a source reference but no title, passes the gate and is not
  indexed.

## Classification, headlines and the watchlist

- **New versus follow-up is the agent's classification.** `briefing-state.json`
  holds the item titles of the last seven days and derives nothing; the agent
  reads that index and decides whether a story is `#new` or `#followup`.
  `scripts/update-state.mjs` never writes either flag.
- **Cite the publisher's headline verbatim.** Do not reword, translate or trim
  it. The headline is evidence, and a reworded one no longer matches what the
  reader finds at the link; a Watchlist line's "what is unresolved" is the
  summary that follows the verbatim headline, never a rewording of the headline
  itself.
- **Tag placement.** `#tags` normally precede `[prov:*]`. Trailing tags after
  the marker are also accepted by the provenance gate, so both of these pass:

      - **Headline** - Summary. [src:BBC 2026-09-10 09:30](https://primary) #new [prov:feed]
      - **Headline** - Summary. [src:BBC 2026-09-10 09:30](https://primary) [prov:feed] #new

- **A watchlist entry is an unresolved developing story that also has a new
  development inside the window.** A briefing lists a watchlist title only when
  it moved inside the window; retention in the state's watchlist is not a report
  (see `reference/state-schema.md`). A story with no movement in this run does
  not appear; older background is omitted, not smuggled in. Hong Kong, Taiwan and
  Macau material goes to the China section wherever it sits, so a Watchlist
  entry about Greater China is not a placement exception. A Watchlist line
  uses the language of the story's own reporting - English for a Global outlet,
  Chinese for a Chinese one - while the section label stays bilingual.
- **Top stories repeat in their aspects.** Every `## Top stories` line is
  repeated in full under its own aspect heading in `## Global` or `## China`:
  the same headline, summary, `[src:]` label/time/URL, alternate, tags and
  provenance marker, character for character except position. The record's
  `section` and `topAspect` name the target; the copy is generated from the
  record, never retyped. The repeat is a second story line and never a second
  distinct story, so the distinct-stories figure and the 20-25 band are
  unchanged. Watchlist lines are unchanged and are not aspect repeats. Both
  gates refuse a Top story with no exact copy under a Global or China `###`
  heading, or a same-headline aspect line whose metadata differs.
- **Top-stories language and scope.** A Top story line is written in the
  language of its own section: a Global-scope line in English, a China-scope
  line in Chinese. The slate may mix both languages, and a line is never
  translated: the Chinese-language page supplies the Chinese line and the
  English page the English one. A China-scope lead is a Chinese Top line (with
  its target `topAspect` in China and its exact copy there) when it is among the
  day's top stories; otherwise it stays under its own aspect. One event has at
  most ONE Top line: when both sections file the same event, keep the line of
  the section the placement tie-break assigns it and disclose the call with a
  `Placement:` bullet; the other section's own-language line may run under its
  own aspect if it adds its language's angle.
- **Quiet aspects and a dominant Top story.** Because the exact copy of every
  Top story sits under its own aspect, a Top story's aspect is never quiet: the
  quiet marker is only for an aspect with no story line at all. A story that is
  both the day's lead and its aspect's only story is published once in Top
  stories plus its exact aspect copy - one distinct story, two story lines.

## Provenance and read-original

| Marker | Meaning | Summary written from |
|---|---|---|
| `[prov:full]` | the cited page's own article body was obtained | the page's own article body |
| `[prov:feed]` | the publisher's own RSS description (the page may be blocked) | the feed's own description |
| `[prov:link]` | no article body was obtained from the cited URL, for any reason | a corroborating primary when one exists, otherwise the headline alone |

Reasons for `[prov:link]`: a blocked wire, a 402 licensing gate, or an HTTP 200
that returned only masthead and navigation. The marker names where the summary's
words came from; it never means an HTTP request succeeded. Keep exactly three
markers - never invent a fourth.

`[prov:full]` rests on the text `--text` returned, and that excerpt is capped at
1500 characters while `textLength` reports the full stripped length: "the page's
own article body was obtained" means the body was reached and read as far as the
cap, not that every word of it was read. A summary drawn from inside the excerpt
is still `[prov:full]`; a summary that needs the part beyond it is not, because
those words did not come from the cited page's own body as read.

The renderer makes every **headline a link** to its primary source and adds a
"原文 / Original ↗" link to any item tagged #paywalled or #unverified. Never
paraphrase locked body text: for #paywalled items use only the publisher's own
feed title/description. When the feed carries no description for any cited item -
a Bloomberg row on 2026-10-02 had none, and a free outlet's RSS row can carry
none just the same - the title alone is the summary: keep any applicable tag,
and disclose it with the coverage note's `Headline-only:` bullet. The rule is
not only the paywalled case: it covers any cited feed row with no description
and any `[prov:link]` row whose page returned no body, free and paywalled outlets alike.

## Market snapshot formatting

Label the change column `Chg`. Quote indices, FX and commodities as a percent
change (for example `-0.48%`) and quote yields as basis points from the
collector's `changeBp` field (for example `+3.1 bp`). Write `n/a` when a
source publishes no change.

Include every instrument the collector returns, in the collector order - never
hand-pick a subset, so the table does not vary from day to day. The Market cell
is the collector's own label verbatim, never a house-styled or shortened one.
Close the table with this note, quoted verbatim:

    (Values from the collector APIs, each row with its own as-of time in Asia/Shanghai. Yields are quoted in basis points: changeBp is the move in percentage points x 100.)

Stale as-of times are normal: a weekend or exchange-holiday close, or a pre-open
value, carries the last published time rather than the current one. A `Stale rows:`
bullet in the coverage note explains them: when every row carries the same session (a weekend, or a whole-exchange holiday), one group bullet naming the session is the right shape; a per-row sentence only for a row that lags its peers. The table shape stays exactly as specified above - no row is
dropped, re-timed or hand-picked.

Before the digest is written, `scripts/check-collectors.mjs` checks that
`.markets.json` and `.feeds.json` were generated after the run-start mark and
that every market row's change is sane - a yield change implying a previous
close more than 25% from the level, or any |changePct| over 20%, is a bad tick:
the collector nulls the change (`changeRejected: true`), and the check fails any
row that still carries one. A bad tick is reported in `Checks:`; a row the
check prints as `stale market row:` is explained in `Stale rows:`; missing
outlets from its `feeds: X/Y ok; missing:` line go in `Sourcing gap:`.

## Section rules

| Section | Language | Aspect headings |
|---|---|---|
| Global | English | Economy, Politics, Business, Tech, Foreign affairs, Military, Social |
| China | Chinese | 经济, 时政, 商业, 科技, 外交, 军事, 社会 |

A China line for an event in China is written from the Chinese-language page or
from the publisher's own page; a Chinese outlet's foreign-language edition
(`jp.news.cn`, `en.news.cn` and the like) is not the China source, however
directly it carries the story. When the only in-window page for a China story is
in another language, cite that page and disclose the other-language citation in
the coverage note's variable part.

Both sections use the same aspect order. Structural labels (Top stories, Market
snapshot, Watchlist, Coverage note, Sources) are bilingual. The China section covers the mainland plus Hong Kong, Taiwan and Macau, and includes city-level stories when they are worth noting. All Hong Kong, Taiwan and Macau stories belong in the China section, including those involving a foreign power, because they are parts of China. A republication of the same originating body
does not count as a second outlet - a 央广网 page reprinting 央视新闻 is one
outlet, not two - because it corroborates nothing the page's own producer did
not publish, and labelling it otherwise is the relabel the story grammar
forbids. When a page's host and its source line name different publishers, the
label names the outlet whose page carries the text, not the originating body;
that origin is disclosed in the summary and carried in the record's
`originatingBody` field, and the republication rule above still makes it one outlet. This rule takes precedence over the placement tie-break below: a story **about** Hong Kong, Taiwan or Macau belongs to the China section wherever the event happens, so the place-of-event test decides only the cross-border stories this rule does not already assign (for example, US-China trade decided in Washington stays in Global).

**Placement tie-break.** The place the event happens decides the section. A
Global outlet covering a China-subject policy story whose decision is made
outside China stays in Global; a cross-border story whose event happens in China
belongs to the China section; either way a cross-border story carries a
China-implications note. Disclose the call in the coverage note, so a reader can
see why a story sits where it does.

## Coverage note

The coverage note has a **fixed part** and a **variable part**. The fixed part
must contain the items below, each stated as one short line - no explanation, no
justification, no method note. Provenance counts are per story line, so a Top
story and its exact aspect copy count as two story lines.

- the header window **verbatim** - the parenthesised window in the metadata line
  is copied character for character, with the same dates, times and zone. That
  window is a string, not a sentence: the note may state it inside a sentence of
  its own if the string itself is unchanged;
- the item provenance counts - how many story lines came from each of full, feed
  and link. Run `scripts/check-provenance.mjs` and copy the three marker figures
  from its own first line, which the gate prints in this shape - lower case, no
  bullet marker:

    story lines: 31 | full: 23 | feed: 8 | link: 0

  Never count them by grepping the file for the marker:
  the Coverage note's own prose quotes the marker, so a text search over-counts.
  On 2026-09-30 a grep returned 18 full / 7 feed / 1 link against the gate's
  18 / 6 / 1; on 2026-09-29 it returned 25 / 0 / 0 against 24 / 0 / 0. The surplus
  is the note's own words, not a story. The gate's figure is the one the reader
  can reproduce, because it counts a story line as this contract defines one:
  every non-indented `- ` bullet in `## Top stories`, `## Global`, `## China` and
  `## Watchlist` that carries a `[src:...]` reference or opens with a bold
  headline - bullets in the Market snapshot, the Coverage note and the Sources
  are not story lines, and an indented bullet is never one. A line printed twice
  is two story lines, and a Watchlist entry is a story line here even though it
  is an unresolved developing story. A Watchlist entry does not count toward the
  20-25 distinct stories: it is a story the run already counted, unresolved and
  printed again. Never duplicate a non-Top story to move the counts; the one
  required repetition is the exact Top-story aspect copy above. If the note and the
  gate disagree, correct the note and re-run `md-to-items` and both gates - safe only
  while `update` has not run;
- the fetch count - how many distinct URLs the run fetched (one per URL,
  however many HTTP requests the retries cost), reported as guidance: the guidance never caps coverage, with no fixed numeric band; coverage decides, and the count is what the note reports. The count is by URL, never by request: a URL
  that exhausted all eight attempts counts once. It is the ledger's
  `distinctUrlsFetched` figure copied verbatim (see `reference/research-input.md`),
  so the note and the ledger always agree: that figure is the union of every URL
  the run fetched, including any non-article page listed under
  `nonArticlePageFetches`. Discovery index and section pages are not article-page
  fetches in provenance terms, but they are still fetched URLs and stay in the
  ledger total; the deterministic collectors' polls are outside the ledger - the
  feed URLs in `.feeds.json` and the market instruments in `.markets.json`.
  State it in the fixed part in
  the uniform "N URLs / M requests" form, always both figures, so the URL count
  and the request cost recorded as `requests` in `.fetch-ledger.json` (see
  `reference/research-input.md`) are read together - one unresponsive URL can
  cost eight requests, and its time cost is bounded by 8 x max(5 s, `--timeout`):
  the effective per-attempt bound comes from one source of truth in
  `scripts/fetch-page.mjs` - `effectiveTimeoutMs`, which is
  max(5 s, `--timeout`) and is the number both transports are held to and the
  JSON reports as `effectiveTimeoutMs` - so a `--timeout` under 5 s is raised to
  5 s and that floor, not the flag alone, sets the bound. The number alone is the
  disclosure: no justification is owed at any count, high or low, because the
  count is what the guidance is reported against and never what decides
  coverage. Alongside the fetch count state the **corpus split** - the full /
  feed / link story-line counts from the gate's first line (the same figures as
  the story-lines line), so the share of lines resting on fetched bodies is
  visible in the same line, e.g. `Fetches: 23 URLs / 23 requests; corpus: 15 full / 11 feed / 0 link (no fixed cap).` When feed lines exceed a third of
  story lines, the split still states the share, and the `Headline-only:` and
  `Sourcing gap:` bullets explain it;
- the section-placement disclosure - any call made under the tie-break above, as a
  `Placement:` bullet;
- the quiet aspects - every aspect with no significant news, named with a `Quiet:`
  bullet rather than silently dropped: `Quiet: none.` when no aspect is quiet, or
  `<Section> <aspect>` entries with an optional ` - reason` (e.g. `Quiet: China
  军事 - no in-window Chinese military story cleared the bar.`). The gates compute
  the quiet aspects from the document and refuse a `Quiet:` bullet that disagrees;
- the single-outlet disclosure - when the diversity gate prints a single-outlet
  advisory, a `Single-outlet:` bullet naming every advisory aspect as `<Section>
  <aspect> (both lines <Outlet>)` (e.g. `Single-outlet: China 时政 (both lines
  新华网).`); omitted when the gate has no advisory, and when written it must
  match the gate's output exactly - the gates refuse a `Single-outlet:` claim
  that disagrees with the advisories they computed;
- the per-section depth disclosure - when a section's story-line count falls
  below its record band (12-16 records per section, see
  `reference/research-input.md`), a `Section depth:` bullet naming the section, its count and its band (e.g. `Section depth: China filed 8 records against its 12-16 band (reason).`);
- the sourcing-gap disclosure - any collector or outlet surface that failed or
  was missing (a failed feed, a 403-blocked outlet such as The Guardian, a
  discovery surface that errored), a `Sourcing gap:` bullet naming the gap;
- the scope-coverage disclosure - a `Coverage:` bullet for a declared scope area with no in-window citable item (for example no Taiwan or Macau item), a section-level coverage gap, or a capped window's uncovered span;
- the expected-story disclosure - a `Not covered:` bullet for an expected story the reader would miss because it had not been published in-window or was excluded by the page-versus-feed time rule;
- the other-language citation disclosure - a China story whose only in-window
  page is in another language, an `Other-language:` bullet in the variable part;
- the stale-data explanation - a `Stale rows:` bullet (the group form above when
  every row shares one session, a per-row sentence only for a row that lags its
  peers);
- the checks disclosure - failed article fetches, records dropped for space,
  date-rejected candidates, and any market-row validation or staleness check, a
  `Checks:` bullet;
- other disclosures - any cited feed or link row summarized from its headline
  alone because no description or body was obtained (the `Headline-only:`
  bullet, free and paywalled outlets alike), the items dropped for a missing clock time, and any archive attempt.

Every note line is a plain `- Label: value` bullet: the marker and the indent
come from the list, never from the writer - never bold, never a flush paragraph,
never prose. The marker and indent come from the list, so a note line is never
re-dressed by hand. Countable items use the label-with-number shape, where the label
and its number carry the meaning alone. No note line exceeds 200 characters - the bound counts Unicode code points - and
the variable part is one or two plain `- Label: value` bullets (the same shape as
the fixed part), not prose sentences. When a holiday or weekend explanation needs more room than one line allows, keep the group form above (one `Stale rows:`
bullet for a shared session) and split the explanation across the named
labels or the `### Additional notes / 补充说明` block's separate bullets - never
push a single bullet past the bound. A story-shaped bullet in the note stays refused, always - a bullet carrying a summary sentence and a [src:] reference is a story line wherever it sits, the note included, so the note never carries one. An indented sub-note under a bold label that carries only its own reference, with nothing between the label and the reference, is not a story line by this grammar: it stays inert, outside every count, and no gate refuses it. The note is bullets or it is not the note. The fixed part in that shape is:

    - story lines: 31 | full: 23 | feed: 8 | link: 0.
    - Fetches: 42 URLs / 56 requests; corpus: 23 full / 8 feed / 0 link (no fixed cap).
    - Quiet: China 科技 (无重大新闻).
    - Stale rows: CSI 300, Shanghai Composite, Shenzhen Component (2026-09-30 close, holiday).
    - Sourcing gap: Bloomberg pages 403, cited from its own RSS, two headline-only.

The variable part is one or two plain `- Label: value` bullets - a capped window
(`Coverage:`), a blocked wire whose canonical URL could not be resolved, a
licence gate, two reports in conflict, an `Other-language:` citation, a
`Sourcing gap:`, or any other short disclosure. Every disclosure uses one of the named labels
above. Any other disclosure goes under the optional
`### Additional notes / 补充说明` block as one `- Label: value` bullet (any note
worth noting, one short line, not a paragraph).

Run mechanics do not belong in the note: per-URL or per-agent fetch bookkeeping,
duplicate-count arithmetic, date-source label inventories, archive no-ops and
tie-break reasoning restated from the run report all belong in the run report and
the ledger. The note's prose never quotes marker syntax - `[prov:...]`, `[src:]`,
`[alt:]`, `[find:]` - which also feeds the over-count trap above; name what a line
stands on in words. Marker syntax is also what a gate reads as a story-shaped
bullet, so quoting it in the note's prose is a defect a gate can catch.

The rule refuses every spelling a reader still reads as the marker, not only the
lower-case colon form. The keyword is case-insensitive. Whitespace or an
inline-code backtick may sit inside the brackets, between the bracket and the
keyword and between the keyword and the separator. The separator may be the
colon, the fullwidth colon, the ASCII or fullwidth semicolon, the ideographic
full stop, the small colon (U+FE55), the vertical colon (U+FE13), the ratio sign
(U+2236), the small semicolon (U+FE54), or a slash or an opening parenthesis -
so `[prov/link]` and `[prov(link)]` are the same defect as `[prov:link]`. A
character that renders as nothing hides nothing either: the whole Unicode
`Default_Ignorable_Code_Point` category - U+FE0E, U+FE0F, U+E0100, U+180B,
U+17B4, U+2065 and their like - is removed from the line before the rule reads
it. The opening bracket is the ASCII `[` and nothing else: a fullwidth or CJK
bracket does not open a story line and does not match a `[src:` grep, so
ordinary CJK prose around one (`（alt：…）`, `【src：附录】`, `［find：见上文］`)
is accepted rather than refused.

Two gates count different things, and their figures are not interchangeable.
`check-diversity.mjs` also prints each section's largest-outlet share beside its
outlet list - `(largest <outlet> <count>/<items>, <pct>%)` - so a section that
passes the multi-outlet rule while leaning on one outlet is visible in the
gate's own line.
`scripts/check-diversity.mjs` counts only the `## Global` and `## China` story
lines, so its per-section figures leave out the Top stories and the Watchlist -
it asks whether each section draws on more than one outlet, and a Top story is
already counted under its aspect. `scripts/check-provenance.mjs` counts every
story line - Top stories, both sections and the Watchlist - and its `story lines`
figure is the one the coverage note follows. Both count a non-indented `- ` bullet
only; neither counts a bullet in the Market snapshot, the Coverage note or the
Sources. A Top story repeated in its aspect is two lines for
`check-provenance.mjs` and one for `check-diversity.mjs`, which sees only the
aspect copy.

Both gates refuse a briefing whose structure they cannot account for, rather than
skipping what they do not recognise: an unmapped `## ` heading, a second
occurrence of any mapped section heading, a `### ` outside Global and China, a
Coverage-note sub-heading other than the one optional
`### Additional notes / 补充说明`, a heading inside a four-space indented code
block, or a story-shaped bullet in a section that holds no stories. Every one of those used to be possible to ship, and the first two
used to take whole sections out of the gates' scope in silence.

The note is short labelled lines, not prose - the fixed part above states each
item as one line, and the variable part is one or two plain `- Label: value`
bullets, not sentences. Its one
optional sub-heading is `### Additional notes / 补充说明`, at most one, after the
fixed part, for any note worth noting whatever language it reads best in, under
the same rule: one short line, not a paragraph. The heading renders as a plain
sub-heading (`<h3 class="note-heading">`), not a collapsible aspect block: no
story count and no navigation entry. Both gates refuse any other sub-heading there and refuse a
story-shaped bullet anywhere in the note. A run used
`### Additional notes / 补充说明` on 2026-09-30, which nothing policed before.

## Refusals stop the record and the artifact

The gates are the verdict; the consumers keep it. `update-state.mjs update`
refuses before it writes when the briefing it would record is one the gates
refuse, and `render-html.mjs` refuses to write a refused briefing's own
deliverable. Neither tool rules on a document by itself: each re-reads the same
verdict the gates read - `gateVerdict()` in `scripts/lib/sections.mjs`, which
carries the structural set both gates share **and** each gate's own rules (the
`[prov:*]` marker and usable-`[src:]` rules of `check-provenance.mjs`, the
single-outlet rule of `check-diversity.mjs`) - so the whole verdict stops them:
a refusal about the section contract exactly as a refusal about a missing
marker, a line with no usable `[src:]`, or a section resting on one outlet.
That is the one verdict both gates and both consumers ask, so no rule a gate
enforces can be escaped through a consumer.

`update` rules on the run's OWN document and on nothing else, in two steps.

First, the run's own name: `--doc FILE` when a caller names one, and otherwise
`briefing-<run date>.md` - the contract's own name for this run - at any depth
inside one of the run's own directories, when the run moved it aside. The run
date is `--date` when the caller gave one and the run-start mark's Shanghai day
otherwise, so this probe runs on the routes that omit `--date` too. Only the
name carrying this run's own date is read that way - the search goes by the date
in the basename, so the extension's case does not matter and a delivered briefing
of an earlier day is not touched at any depth - and the candidate must be a
regular file once a symbolic link is followed, so a FIFO at the contract name
cannot block the run. When such a document exists it is the **only** document
ruled on: the fallback below is not reached, which is what keeps the documented
`$OUT` route recording while a refused briefing the state already delivered
still sits in the same directory. **The run's output directory's parent, and every
sibling of that parent, can never supply the run's own document**: a document
there neither vetoes a run that has its own date document nor stands in for one
and suppresses the fallback. The F11-3 "moved one directory over" shape is still
caught, in the fallback below and only there.

Second, an undated or differently-named document is that fallback, and its scope
is a **date**, not a fixed list of names, over the run's own directories at **any
depth**: a document the run moved into a subdirectory - renamed or not - is still
inside the run's own directories, and the shape test below is what tells it from
delivered history. The one document outside the run's own directories that is
still read is the F11-3 "moved one directory over" shape: when nothing inside
carries the run's own date, a document named for that date, read BY NAME, is
added to this fallback's set - the one of that name in the parent of an own
directory, and the one of that name in each child of that parent, which is a
sibling of the OWN directory. It is an addition only, so it can neither decide a
run whose own document is present nor suppress a refused document inside the
run's own directories. A dated document
is read when it carries this run's own date,
the date the state records as already delivered - its own `lastBriefingDate`,
the document belonging to the immediately preceding run - **or any date on or
after that delivered date**. A refused document dated after the state's delivery
is one nothing in the state accounts for as delivered history, so it is the
document this run wrote and its refusal governs the record. This is **fail-closed
on purpose**: the residual the adjudication records as ADJ-V1 - a refused document
the run cannot be shown to have inherited - must not be recorded, because the
alternative is a run that publishes a refused briefing. A dated document strictly
BEFORE `lastBriefingDate` is the reverse case: it is delivered history the run
did not write, so it is never ruled on - at the top level exactly as in a
subdirectory - and that floor is what keeps refused history from vetoing a clean
run. When the state records no delivery - there is no state file, or it carries
no `lastBriefingDate` - no date is accounted for as history, so every dated
document is the run's own; a `lastBriefingDate` the guard cannot read as a real
calendar date, or one that lies after the run's own date, is **not a floor** the
state can mean and is treated as absent for the same reason, so a refused dated
document is still caught rather than skipped by a corrupt floor. An undated name
is read (the "renamed the briefing beside the items file" escape - and the same
escape after a move), and the shape test below is what keeps the guard off a
README or a note. A name with no extension at all is not a Markdown document: the
contract names its document `briefing-YYYY-MM-DD.md`.

Whatever the run names, the verdict is re-read on the document that
is actually there: a refused briefing is not recorded
because it was moved or renamed, since neither changes what the document says.
The guard is not blinded by the shape a refused document arrives in either. A
title indented four or more columns is not itself a gate refusal: a clean
document with such a title produces no gate cause at all, and the same refused
document carries the identical causes whether its title sits in three columns or
in four. What the gates refuse in that shape is the document's own structure
indented into a code block. The measure is CommonMark's: up to three columns of
indentation are not content, and four or more is an indented code block. The
guard's title reader applies that same measure with no column bound: the tolerance begins at the first column the shared readers drop and is not bounded above, so a title
the shared readers answer null for, the guard still reads. An absent title is not
a gate refusal either: the gates do not require a title at all, and a clean
document with its `# ` line removed gives no cause. What the guard does with a
**title-less** document is a SHAPE test of its own: it counts the document's `## `
section headings, whatever they are called, and reads it when there are three or
more - the ratified floor - so a briefing-shaped document is read whether or not
it carries a title, and the gates' verdict on it governs the record. That floor
is a boundary, not a defect: a title-less document with fewer than three counted
`## ` headings is not this guard's document and the run records, however its
headings went missing.

A **titled** document is read when either of two things holds: at least one of its
`## ` section headings NAMES a contract section, **or** it carries at least TWO
counted `## ` section headings, contract names or not. The second disjunct is
stated here because it is what reads a refused briefing whose headings were
rewritten out of the contract's vocabulary, and because it was unpinned until
round 13: every titled-branch fixture kept a contract heading first, so the first
disjunct always decided. A titled document carrying exactly two counted `## `
headings that are not contract sections - `## Alpha`, `## Beta` - is read, and the
gates' refusal of the same bytes (31 causes, on the refused fixture) governs the
record rather than the run being recorded. Both branches are the same rule: the
document the gates rule on is the document this guard must rule on too.

The document's line breaks are read the same way, over the COMPLETE set of
Unicode's mandatory line breaks - the seven code points whose `Line_Break`
property is a Mandatory Break (classes BK, CR, LF and NL):

    U+000A LF   U+000B VT   U+000C FF   U+000D CR
    U+0085 NEL  U+2028 LS   U+2029 PS

That set is **closed by specification** - no further code point is a mandatory
break - so a briefing spelled with any one of the seven as its only line break is
the same document TO THE GUARD: the same lines, and through them the same
headings and the same sections. Its gate refusal governs the record. This is
deliberate asymmetry with the shared readers, and it is the same asymmetry the
guard's title reader carries for columns: the guard reads WIDER than the gates on
purpose, because it must never be blind to a document the gates rule on.

One asymmetry INSIDE the seven is stated here precisely rather than left
implicit, because the guard's line-break vocabulary is not the shared readers'
own whitespace vocabulary. U+0085 NEL is a content-line break to the guard, while
the shared readers' whitespace vocabulary is the **ECMAScript WhiteSpace set**
(what `String.prototype.trim()` strips), which **excludes NEL**: `/\s/.test`
answers false for U+0085 and true for each of the other six, and
`("x" + U+0085).trim()` is not `"x"`. So a raw, unsplit heading line
`## Global` + U+0085 is the heading text `Global` + U+0085 to
`readHeading()`, which `sectionOf()` cannot map - it answers `null` where the
same heading without the NEL is `global`. **There is no CLI-visible effect
today.** The guard splits on the NEL before any reader asks, so for all seven
mandatory breaks used as a document's only line break the guard's heading-text
list and its contractSection count are **byte-identical to the LF control's**
(fix-round-14 measurement, `.hardening/fix-round-14-impl/out-nel-asym.txt`: 7 of
7 identical, 7 of 7 contract sections, `exit 2` with the state untouched in
every row). The asymmetry is also **fail-closed** in the one direction it could
matter: a stray NEL can only make a heading UNMAPPED to the shared readers, never
map one the gates refused, so the gates refuse the document by name (measured: a
`## ` heading with a trailing NEL carries `unmapped-section` among its causes)
and the guard, which does read the split line, refuses the run too. U+0085 is
deliberately NOT added to that shared vocabulary: it is the vocabulary the GATES
read with, so widening it would change gate verdicts.

Of those seven, only a lone CR is a spelling the GATES can refuse by name
(`lone-carriage-return`), because CommonMark's line endings are LF, CR and CRLF.
VT, FF, NEL, U+2028 and U+2029 are not CommonMark line endings at all, so a
document written with one of them is one line to the gate grammar: the gates
refuse it for the structure the spelling leaves missing, there is no spelling for
the refusal vocabulary to name, and `lineEndingProblems()` keeps its own
CR-optional-LF split and **gains no kind**. The characters that are NOT line
breaks stay outside the boundary and are named here so they are not re-opened as
findings: U+00A0 NBSP (GL), U+180E MONGOLIAN VOWEL SEPARATOR (GL), U+200B ZERO
WIDTH SPACE (ZW), U+2060 WORD JOINER (WJ), U+3000 IDEOGRAPHIC SPACE (BA) and
U+FEFF ZWNBSP (WJ) - a document whose only separators are one of them is ONE
line to the guard, to both gates, to the renderer and to the indexer alike, and a
one-line document genuinely is not briefing-shaped, so recording it
is the accepted price of the floor. The guard's duty runs the other way for the
seven mandatory breaks, because it must not be blind to a document the gates rule
on. A symbolic link is followed
exactly as the same target under its own name is. A **file link is still
followed unconditionally**: one target has one answer however it is named, so a
refused briefing is not escaped by naming it through a link. A **directory link
is followed only while its resolved real path stays inside one of the run's own
directories**; a link that leaves them is **not entered**, and the document
behind it is not ruled on. That boundary is the rule itself, not an omission: a
directory link out of the run's own directories once let the guard rule on - and
inherit the verdict of - directories the run does not own, the delivered history
above all, which the paragraph naming the parent and the siblings of that parent
promises can never happen. A directory link whose target **is** inside the run's
own directories is walked exactly as the real directory is, so a document the run
moved under a linked subdirectory of one of its own directories is read at any
depth just the same, and the walk tracks the real paths it has entered so a
directory link back to an ancestor terminates instead of recursing.
A hidden name is no shelter either: hidden
Markdown is read exactly as any other Markdown is, so a refused briefing renamed
`.notes.md` or `.briefing-<date>.md` is still the run's own document and its
refusal still governs the record. The one hidden name that is never read at all
is the contract's own `$OUT/.run-report.md`: it is the run's process reporting
and never a deliverable.
A directory's other documents are never ruled on - an earlier run's delivered
briefing dated before `lastBriefingDate`, a sibling directory, the parent of the
run's output directory - so a run does not inherit the verdict of its history,
and the documented route survives an output directory that still holds briefings
the contract refuses. A subdirectory of a run's own directory is the one that
**is** walked, at any depth, because that is where the run may have moved its own
document - whether it is named directly or reached through a link that stays
inside the run's own directories; a link that leaves them is walked only through
the F11-3 arm above, by name. That by-name probe is not bounded by the
containment rule: it follows a **directory link**, so a document named for the
run's own date is read when it is reached through one. The bound that makes this
arm safe is the NAME, not the path - it reads exactly one fixed name, this run's
own date, and never a delivered briefing dated earlier - so it can only ever
rule on the document this run itself would have written, and a refused one stops
the record and the artifact, loudly, instead of recording the run. A briefing
the guard cannot find at all is not this guard's business: a missing input is
`md-to-items.mjs`'s refusal, and a run whose directories carry no
briefing-shaped document at all - none under the run's own name, no undated
briefing, and no refused dated document at or after the state's
`lastBriefingDate` - is recorded as it always was. A run whose directories carry
only delivered history older than that date also records, which is the same
statement. What a directory the guard cannot LIST costs is narrower than
that, and the difference matters to a reader trying to tell which documents this
run is ruled on. The walk cannot ENUMERATE the children of such a directory, so
the sibling-of-the-own-directory candidates it would add by name are never
candidates at all, and a refused briefing inside one of them is not caught -
that is the boundary this guard states, not a defect of the run. What is NOT
lost with the listing is the document that sits in that directory under THIS
run's own name: the by-name read of briefing-<run date>.md in the parent of an
own directory does not list anything, so a run refused by a document there is
refused whether or not the guard could list it - with ONE exemption, the
system temp roots. When the directory holding an own directory is `/tmp`,
`/var/tmp`, `/private/tmp` or the platform's per-user temp root, the by-name
one-directory-over read is not made at all: those directories are shared with
every other concurrent run, so a name there is not this run's document, and a
refused briefing-<run date>.md beside a run tree under such a root is NOT
read and the run records (measured: exit 0 from `/tmp/<run>`, exit 2 from the
same layout under a normal parent). An unlistable directory does
not, by itself, stop a run: a run is refused for what the guard READS, never for
a region it could not reach, or a chmod-000 scratch directory would hard-stop
the documented Step-6 chain. An unreadable FILE is the other case and keeps the
opposite answer: a document the guard resolved by name and could not read is
refused, never skipped, because unreadable is not "not a briefing" (D-6) - and
"resolved by name" includes the one shape a listing can still report: a
directory entry whose name IS this run's own name (briefing-<run date>.md) that
the guard cannot STAT or search because the directory holding it is unsearchable
(read without execute). Nothing was readable there, so "unreadable is not 'not a
briefing'" decides it: the run is refused with a diagnostic instead of the entry
being skipped. That refusal is scoped to the run's own name and to that shape
alone - a directory or file of any other name that cannot be read or entered is
still stepped over, exactly as above, so a healthy run is never refused for a
region outside it. The renderer's refusal is scoped to the deliverable
the output contract names, "briefing-YYYY-MM-DD.html", wherever that file is
written and whatever the source document is called: a render to any other path
is a preview of a draft and is written as asked. The documented Step-6 block
runs both consumers after both gates inside one `&&` statement, so on that route the
refusal is the gate's own exit status; the guard is what closes the routes the
block does not cover - a direct invocation, or the block written as separate
statements.

A briefing both gates accept is still recorded and published by the same direct
invocations: the guard refuses a refused briefing, never a correct one.

## HTML features

render-html.mjs produces one self-contained file: inline CSS and JS, no external
requests. The header and content flow as a single page with no separate sticky
bar. It provides collapsible aspect sections, a dark theme with a print
stylesheet that forces light, per-item source badges showing outlet and time,
and a client-side search filter. The output must open correctly from file://
with no network.

## Renderer mapping

| Markdown | HTML |
|---|---|
| h1 and the following italic line | title block and metadata |
| h2 | top-level section heading |
| h3 | collapsible aspect block (details/summary); the Coverage note's Additional notes heading renders as a plain sub-heading (`h3.note-heading`) with no count or navigation entry |
| story list item | card with headline, summary, badges, tags |
| pipe table | responsive table |
| quiet marker | subdued note block |
