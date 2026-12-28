---
name: daily-news-briefing
description: Produce a dated two-section news briefing, Global (English) and China including Greater China (Chinese), across seven aspects, with fetch-verified sources, keyless-API market data, new-vs-follow-up tracking, and a self-contained HTML deliverable. Use for daily briefing, news briefing, what happened today, global and China news, or catching up after missed days.
whenToUse: Any request for a daily news briefing or a Global + China news digest, including a run for a specific date or a catch-up run after several missed days. Not for single-topic research or travel planning.
---

# Daily News Briefing

Produce one dated briefing with two sections, **Global** (English) and **China**
(Chinese), each organized into the same seven aspects, and deliver it
as a single self-contained HTML file plus its Markdown source. Every item must
trace to a real source. Nothing is invented, estimated, or padded.

## 1. Inputs and configuration

| Key | Default |
|---|---|
| Output directory | $BRIEFING_DIR, else ./briefings under the working directory |
| Skill root | $SKILL, else ${DSH_HOME:-$HOME/.dsh}/skills/daily-news-briefing; pre-set it to run a candidate revision |
| Timezone | Asia/Shanghai |
| Sections | Global, China |
| Aspects | Economy, Politics, Business, Tech, Foreign affairs, Military, Social |
| Global scope | Major powers: US, EU/UK, Russia and Eastern Europe, China-world relations, Japan and the Koreas, Middle East, international institutions |
| China scope | Mainland national, plus Hong Kong, Taiwan and Macau, and city-level stories when they are genuinely worth noting |
| Volume | 20-25 distinct stories total; distinct stories are the unique story titles across Top stories, Global and China, so a Top story repeated in its section is one story but two story lines, and a Watchlist entry does not count; allocated by importance; a quiet aspect is never omitted: its heading is rendered even when the aspect is quiet, and the heading is followed by the quiet marker; a run outside the 20-25 band - above 25 or below 20 - states its distinct-story count and a one-line reason for it in the coverage note |
| Budget | No fixed fetch count binds: coverage decides it, and a search-derived China section routinely runs past a band a feed-only run fits in; every URL fetched is counted in `.fetch-ledger.json` (non-article pages included, listed in `nonArticlePageFetches`) and stated in the coverage note |

## 2. Coverage window (never ask)

Compute the window deterministically with the state script before collecting:

- Previous briefing exists: from its timestamp to **the instant the briefing
  started**, capped at the most recent 72 hours. The end is not the instant a
  command ran and not the artifact's generation time: both commands read the run
  start mark Step 1 writes (`.run-start`) through `--run-start`, so a run that
  takes minutes, or that replays Step 2 after a note fix, no longer lengthens its
  own window or shifts the next run's baseline.
- No previous briefing: the latest **24 hours**.
- **Never ask the user which window to use.** The rule is identical in every
  run, interactive or not.
- The header always prints the real coverage window, in one of three shapes. An
  uncapped window runs from the previous briefing to this briefing's own start
  and names its real length:
  `Last briefing 2026-09-08 - covering latest 48h (2026-09-08 17:00 ->
  2026-09-10 17:00 Asia/Shanghai)`. A capped window prints 72h and then the
  skipped span:
  `Last briefing 2026-09-05 - covering latest 72h (2026-09-07 17:00 ->
  2026-09-10 17:00 Asia/Shanghai) - 48h not covered`, and only a capped run
  prints that clause. A first run with no previous briefing prints neither a
  previous date nor a gap:
  `No previous briefing - covering latest 24h (2026-09-09 17:00 ->
  2026-09-10 17:00 Asia/Shanghai)`.
  The label's times are Asia/Shanghai (the header declares that zone), so the
  coverage note can quote them verbatim.
- When the 72h cap bites, say how much was skipped in the coverage note.
- A 72h window can span three days; keep the 20-25 distinct-story target and
  allocate by importance.
- Watchlist items appear only when they have a new development inside the
  window. Older background is omitted, not smuggled in.

## 3. Sources and the authenticity gate

Two tiers, with the full registry in `reference/sources.md` and the probe
evidence in `reference/feasibility.md`:

- **Fetch-verified primaries**: BBC, SCMP, The Guardian, Al Jazeera, Nikkei
  Asia, Xinhua (news.cn), 央广网 (CNR), 光明网 (gmw.cn), 香港政府新闻网
  (news.gov.hk), gov.cn, 国防部 (mod.gov.cn), National Bureau of Statistics,
  PBoC, Caixin, Yicai, The Paper, CLS, STCN. `reference/sources.md` carries the
  registry of record and its probe evidence; this list is the summary.
- **Discovery-only or blocked originals**: Reuters, AP, FT, Bloomberg, WSJ
  return 401/403 to automated fetch, but the story is still included. When a
  fetchable primary corroborates it, cite that primary as the `[src:]` and the
  wire as an `[alt:OUTLET](url)` link; when none does, cite the wire itself and
  tag the line `#unverified`. Keep the original link so the user can open it
  manually.

Hard rules:

1. Every item has a primary link and a publication timestamp inside the window.
2. Aggregator-only items are dropped. Google News, Baidu News and Weibo hot
   search are discovery surfaces, never the cited primary. A fetch target must be
   an actual link a discovery surface carried - a search result URL, a feed item's
   own link, or a link on a page. Never construct a URL from a headline, slug or
   pattern and fetch it as a citation, and never cite one, even when it resolves:
   the link is evidence, and a rebuilt one is not.
3. Paywalled items show headline plus link only, tagged paywalled. Never
   paraphrase locked content.
4. Conflicting reports are shown side by side; do not silently pick a winner.
5. Developing or unconfirmed stories are labelled as such.
6. Market numbers come only from the collector APIs, each with its as-of time.
   A missing instrument is marked unavailable, never estimated from prose.
7. No filler. An aspect with no real news is **never omitted**: its heading is rendered even when the aspect is quiet, and the heading is followed by the quiet marker (section 5); a quiet aspect is never omitted. Nothing is padded to hit the count.
8. **Publisher feeds are primaries.** An item from an outlet's own RSS feed (its
   domain, with a per-item pubDate) is a dated primary: cite link + time, write
   the summary from the feed's own description, and never paraphrase locked body
   text. Tag subscription outlets #paywalled. Mark provenance by depth - where the
   summary's words came from: `[prov:full]` when the cited page's own article body
   was obtained; `[prov:feed]` when the summary is the publisher's own RSS
   description (the page may be blocked); `[prov:link]` when no article body was
   obtained from the cited URL for any reason - a blocked wire, a 402 licensing
   gate, or an HTTP 200 that returned only masthead and navigation. The marker
   never means an HTTP request succeeded.
9. **Blocked wire copy is an alt, not a primary.** AP, Reuters, FT and WSJ cannot
   be fetched and have no working RSS: include them as a corroborated
   `[alt:AP](url)` link, tagged #unverified only when no fetchable primary
   corroborates the story. Never invent or paraphrase beyond what is corroborated.

## 4. Workflow

### Step 0 - Read the reference documents (in step order)

Four reads come before any work, each before the step it governs:

- `reference/state-schema.md` - the state fields and the planned-window
  record; read before touching state (Step 2).
- `reference/sources.md` - the source tiers and the feed registry, with the
  probe evidence behind them in `reference/feasibility.md`; read before
  collecting (Step 3).
- `reference/research-input.md` - the mandatory research-report schema; read
  before researching (Step 4).
- `reference/output-contract.md` - the briefing grammar, tag placement and
  coverage-note requirements; read before writing (Step 6).

### Step 1 - Resolve paths

~~~sh
if [ -n "$BRIEFING_DIR" ]; then OUT="$BRIEFING_DIR"; else OUT="$PWD/briefings"; fi
mkdir -p "$OUT"
STAGE="${OUT:?}/.staging/$(TZ=Asia/Shanghai date +%F)"
mkdir -p "$STAGE"
: > "$STAGE/.run-start"
if [ -f "$OUT/briefing-state.json" ]; then
  cp "$OUT/briefing-state.json" "$STAGE/briefing-state.seed.json"
  cp "$OUT/briefing-state.json" "$OUT/.state-seed.json"
  chmod 600 "$OUT/.state-seed.json"
fi
if [ ! -f "$OUT/.state-seed.json" ]; then
  : > "$OUT/.state-seed.json"
  chmod 600 "$OUT/.state-seed.json"
fi
SKILL="${SKILL:-${DSH_HOME:-$HOME/.dsh}/skills/daily-news-briefing}"
DATE=$(TZ=Asia/Shanghai date +%F)
~~~

These variables live only in the shell that ran this block: each step usually runs
in a fresh shell, so a later step must re-establish the same values - `OUT=...;
STAGE=...; SKILL=...; DATE=...` - in its own shell before it uses `$OUT`,
`$STAGE`, `$SKILL` or `$DATE`. `STAGE` is built from `OUT`, so a shell that
re-establishes `STAGE` must re-establish `OUT` first: the `${OUT:?}` in that
assignment refuses an unset or empty `OUT` instead of silently building
`/.staging/<date>`. `STAGE` and `DATE` carry `$(TZ=Asia/Shanghai date
+%F)`, so a run that spans Shanghai midnight must reuse the values its first
execution captured rather than recompute them at 00:05: a new `DATE` would
retarget the briefing filename (Step 6), and a new `STAGE` would aim Step 7's
delete at a directory the run never used, leaving the real scratch behind. The
date is fixed for the whole run.

The staging path is keyed by date alone, so only one run at a time may use a
given output directory: two runs sharing one `$OUT` on the same Shanghai day
share `$STAGE`, and Step 7's delete takes the other run's research scratch with
it. This run-at-a-time rule is chosen over a per-run unique path because every
shell of the run must re-derive the same `$STAGE` from `$OUT` and `$DATE`, and a
unique component such as a PID or a timestamp would change in each fresh shell,
leaving Step 7 aimed at a directory the run never used. There is no run lock
on $STAGE, so this rule is operator-enforced, not checked: a run that cannot
rule out a competing run should do the preflight check - list the staging
directory for a live run's files - and abandon or serialise rather than share
$STAGE.

**Preflight a dirty working directory.** Before any collection, list `$OUT` for
files an earlier run left behind: a stale `.staging/`, a half-written
`briefing-$DATE.md`, `.items.json`, `.markets.json` or `.feeds.json`, or a
`briefing-state.json` that was written without its delivery. Name the files this
run found rather than inheriting them in silence - a leftover staging directory
reads as this run's own scratch, and a leftover artifact as this run's own output
- and say what the run does with each: re-collect over it, or abandon and
serialise under the one-run-at-a-time rule above.

All research scratch - subagent output, feed dumps, fetched pages - lives under
`$STAGE`, and the run deletes that directory before it finishes (Step 7). The
run's own artifacts - `.markets.json`, `.feeds.json`, `.items.json`,
`.fetch-ledger.json` - stay in `$OUT`; staging holds nothing the run keeps.
The run's own process reporting has one permitted home, `$OUT/.run-report.md` - hidden, `0600`, **never a deliverable** - so it is written even when the run delivers only the HTML. Scratch goes in `$STAGE`, and the report goes nowhere else.

**Every scratch file is namespaced by agent.** Two agents of one run share
`$STAGE`, so the orchestrator assigns each agent a prefix (`global-`, `china-`,
or `orch-`) or its own subdirectory (`$STAGE/global/`, `$STAGE/china/`) and the
fan-out instruction says which one is the agent's and that it must not write a
file outside it. A re-fetch caused by a name collision is recorded in the ledger
as its own cost.

Step 1 leaves two files of its own in `$STAGE`: `.run-start`, the mark Step 7
measures the run against **and the instant this run's coverage window ends**, and
`briefing-state.seed.json`, a copy of the state as it stood before `plan` or
`update` touched it - the baseline Step 6's post-`update` repair restores. It
keeps a second copy of that seed in `$OUT/.state-seed.json` (hidden, `0600`),
so the repair stays possible for the whole run: staging and both seed copies are
deleted only at the very end, after the delivery is presented and the sweep has
run (Step 7). The mark is read, never rewritten: its mtime is the briefing's
start time, so re-running `touch` on it would move the window.

### Step 2 - Compute the window

The plan JSON's `window` carries the ten window fields since, until, hours, capped, gapHours, uncoveredHours, previousBriefingAt, maxWindowHours, firstRunHours and the one-line label, beside `command` and `statePath`. Every one is read through the window path, as `window.since` and `window.until` show.

~~~sh
node "$SKILL/scripts/update-state.mjs" plan --state "$OUT/briefing-state.json" --run-start "$STAGE/.run-start"
~~~

The command prints a JSON object whose members are `command`, `statePath` and the `window` object, and the ten window fields are nested under that `window` path: `window.since` and `window.until` are the window's ends, then `window.hours`, `window.capped`, `window.gapHours`, `window.uncoveredHours`, `window.previousBriefingAt`, `window.maxWindowHours`, `window.firstRunHours` and the one-line `window.label`. That field list is the whole `window` object, not an excerpt, so a run reads every one of them through `window` rather than as a top-level member.

`until` is the
run start mark's instant, so the window runs from the previous briefing's start
to this briefing's start; omitting `--run-start` falls back to the command's own
clock and says so on stderr. Use those values verbatim in the header and coverage note: when
the state already holds a **usable** `plannedWindow` - `until` parses, is not
behind `lastBriefingAt`, is at most 12h old and no more than 5 minutes ahead -
`plan` reuses it, so it computes nothing, writes nothing and prints the recorded
window instead, announcing the reuse on stderr with the record's age and end.
Otherwise it computes a fresh window and records it in the state as
`plannedWindow`. The window travels through the state file, not the shell:
`update` reads that record back from the same `--state` file and closes coverage
at the same end instead of reading its own clock, whichever shell runs it. The
shared predicate is `usablePlannedWindow(state, baseline, now)` in
`scripts/update-state.mjs`, so the announced end and the stored baseline agree
whenever `update` consumes a usable record.

### Step 3 - Collect deterministically, in parallel

`fetch-feeds.mjs` takes `--since` from the plan JSON Step 2 printed - that
JSON's `window.since` field, the announced window's start, not the shell's
clock.

~~~sh
SINCE=$(node "$SKILL/scripts/update-state.mjs" plan --state "$OUT/briefing-state.json" --run-start "$STAGE/.run-start" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(JSON.parse(s).window.since))')
node "$SKILL/scripts/collect-markets.mjs" --out "$OUT/.markets.json"
node "$SKILL/scripts/fetch-feeds.mjs" --since "$SINCE" --out "$OUT/.feeds.json"
~~~

Both collectors exit non-zero when they collected nothing at all - every feed
failed, or no known instrument was requested - while a partial result stays exit
0. Check both exit codes: a failed collector is an outage to disclose in the
coverage note, never a quiet news day, and the per-feed records in
`.feeds.json` say which sources were lost.

Check that both artifacts belong to this run and that the market rows are sane
before building the digest:

~~~sh
node "$SKILL/scripts/check-collectors.mjs" --run-start "$STAGE/.run-start" --markets "$OUT/.markets.json" --feeds "$OUT/.feeds.json"
~~~

The check exits non-zero when an artifact is missing, its `generatedAt`
predates the run-start mark, or a market row carries a bad tick; a stale or
missing artifact is a collector failure to re-run, never data to build the
digest from. Its `feeds: X/Y ok; missing: <outlets>` line is the source for the
coverage note's `Sourcing gap:` bullet (the feed collector sends a curl-style
User-Agent, `curl/8.5.0` - the old product token and browser UAs were
403-blocked by theguardian.com),
and its `stale market row:` lines are the source for the `Stale rows:` bullet.
A market row carrying `changeRejected: true` (the collector nulled a bad tick)
is reported in the `Checks:` bullet.

When a collector fails, snapshot pass 1 before retrying
(`cp "$OUT/.feeds.json" "$STAGE/feeds-pass1.json"`): after pass 2 keep the pass
with more non-discovery items. A missing non-discovery outlet makes a pass worse
even when its raw itemCount is higher; discovery-only Google News feeds are a
tie, and pass 1 wins a tie. Never let a worse retry silently replace a better
pass, and record the comparison in the run report.

Markets come from Yahoo Finance (keyless), with Eastmoney as the
cross-check for the China 10-year bond row. The feed collector returns publisher
feeds (dated, with a description - usable as primaries) and Google News items
(discovery only: their links do not resolve to publishers, so confirm those
through a fetch-verified primary). It emits one record per item - `title`,
`link`, `outlet`, `section`, `aspect`, `publishedAt`, `summary`,
`discoveryOnly` - and its `aspect` is the collector's own coarse slug
(`foreign`, `economy`, `politics`, `tech`, `business`, `social`,
`military`), not one of the contract's seven aspects: never copy it into a
story line. See `reference/sources.md` for the full shape.

### Step 4 - Research both sections

Use web_search for discovery, then read candidate articles with
`scripts/fetch-page.mjs` (it varies the header profile and the transport, so a
UA-sensitive gate does not read as a block, and it reports which date field it
used); `web_fetch` remains a valid fallback. Put every URL that appears in a
shell command in **single-quote form** - the safe one. Double quotes are not
enough: inside them a URL carrying `$(...)` or a backtick still runs, because the
shell performs command substitution there, so a link built to contain one
executes; single-quote characters are inert. A URL containing a single quote is
never passed through a shell at all - pass it as a script argument, an argv
element of `node "$SKILL/scripts/fetch-page.mjs" "$URL"`, so no quoting form has
to carry it. An unquoted URL is also lost before it runs: a search URL is full
of `&` and the shell ends the command at the first unquoted one. `--text` is the flag that returns
the page text, and it hard-truncates that text at 1500 characters - the
`textLength` the tool prints either way is the full stripped length. A record
whose summary needs the body must be read with `--text`, but a truncated
excerpt is not evidence of a body: when all 1500 characters are pure site
chrome - masthead, navigation, cookie notice - no body was obtained, so record
`[prov:feed]` or `[prov:link]`, never `[prov:full]`, and write the summary
from the feed's description or the headline alone. It never retries a 402:
that is a licensing answer, not a transient failure. A discovery hit is never a
citation until a fetch confirms it: web_search can return punycode IDN hosts
(`xn--...`), which must be resolved to the publisher's real host before citing
because the punycode host's TLS certificate does not match, so that page cannot
be fetched; and it can return 404 links for valid-looking articles (observed on
Xinhua), so a title and link alone prove nothing. Cover both sections across all
seven aspects, and capture every candidate in the research-report schema in
`reference/research-input.md`. That schema is
mandatory; the subagent fan-out is not. Validate the report with
`node "$SKILL/scripts/check-research.mjs" <report-path>` before any Markdown is
written: it exits 0 when the report satisfies the schema, 1 on violations and 2
on usage or an unreadable report. Fetches are counted, never capped. Count
URLs fetched by URL - the ledger is the union of every agent's fetches
plus the orchestrator's own, not a per-agent allowance - and state the resulting
URL count in the coverage note. No fixed count binds, because coverage across two
sections and seven aspects sets it: a search-derived China section routinely runs
past any band a feed-only run fits in, and that is disclosed, never hidden or
re-counted. `--retries` counts ROUNDS, not requests: each round is 2 header
profiles x 2 transports, so the default of 2 rounds is up to 8 requests per URL -
while the ledger counts a URL once, not its requests. A failed probe counts: it
was a fetch the run made. Overlap between agents is only discovered after the
fact, so budget the SUM of the allowances you hand out - that sum, not the
hoped-for union, is what a budget can promise. Each item must end with a
dated primary: a page whose own article body was obtained, a publisher's
own RSS item, or - for blocked wire copy - a corroborating primary with the
wire as an alt. A page that answered 200 but yielded no article body is
`[prov:link]`, not `[prov:full]` - unless the summary is taken from the
publisher's own feed description, which is `[prov:feed]`; otherwise the
summary comes from a corroborating primary or the headline alone - see
`reference/output-contract.md`. If you
do fan out, remember that a subagent is a fresh agent with no memory of this
skill: give it the resolved absolute path (for example
`/.../briefings/.staging/2026-09-29`) rather than the variable name `$STAGE`,
which a fresh shell cannot resolve, and require every scratch file to live there
under the agent's assigned prefix (`global-`, `china-`) or subdirectory
(`$STAGE/global/`, `$STAGE/china/`). A records file is final only after the
agent has reported completion with its record count and
`sha256sum records-<agent>.json`; once it reports, the file is frozen (a later
correction is a message, not an edit). Re-read the records file and reconcile
the reported hash and count immediately before writing the Markdown, and
re-derive the indices from that fresh read - a size-stable file is not evidence
that it is final.
Run-level gate notes that the artifacts can check are computed from them, never
recalled: at this point derive each from `$OUT/.feeds.json` and
`$OUT/.markets.json`, and reconcile the note with them before writing it - a
note that disagrees with the artifacts is wrong. The coverage note's per-story-line
counts come from `check-provenance.mjs`'s own first line at Step 6, not from here
and not from any index: `.items.json` carries no provenance split, and at Step 4
it is absent or stale. A
quiet aspect is a claim about the world, not something a digest can settle, so
that stays your own judgement.

### Step 4b - Resolve wire headlines to publisher URLs

For a blocked wire story (AP, Reuters, FT, WSJ), recover its canonical URL with a
site-restricted search - for example `<exact headline> site:apnews.com` or
`<exact headline> site:reuters.com`. This returns `apnews.com/article/...` /
`reuters.com/...` links even though the page itself is 401/403. Cite the
canonical URL as an `[alt:AP](url)` (or `[alt:Reuters](url)`) link; use it as
the src tagged #unverified only when no fetchable primary corroborates the
story. Google News item links never resolve to the publisher, so never cite them.

Before giving up on a blocked wire URL, try one archive read. This is best
effort and often unavailable: both header profiles and both transports are
routinely refused. On
2026-09-30 `https://web.archive.org/web/2/<url>` answered 403 on all four
attempts (2 header profiles x 2 transports) and
`https://archive.org/wayback/available?url=<url>` answered 429 on the same day.
A refusal is not evidence that no snapshot exists, and an unavailable archive
is never a reason to drop the story - fall through to the steps below.
When a snapshot is readable, verify the story from it and still cite the original
publisher URL.
Same-day stories usually have no snapshot yet. If no canonical URL can be found
at all, add a clearly-labelled search fallback instead of omitting the story:
`[find:AP](https://www.google.com/search?q=<headline>+site:apnews.com)`.

### Step 5 - Deduplicate, classify, select

Drop aggregator-only items. Drop anything published outside the window. Merge
duplicate coverage of one event into a single item and keep the strongest two
outlets. Rank items by importance within each aspect. Select the 3-5 Top
Stories by cross-source prominence. Each `aspect: "top"` record carries its
target `section` and `topAspect`; the full Top line is repeated character for
character under that aspect heading, generated from the record - one distinct
story, two story lines - and both gates refuse a Top story with no exact copy.
One event has at most one Top line, written in the language of its own section
(English Global, Chinese China); a China-scope lead runs as a Chinese Top line
when it is among the top stories, otherwise under its own aspect. All Hong Kong, Taiwan and Macau stories
belong in the China section, because they are parts of China; this holds even
when a foreign power is involved, and it overrides the placement tie-break, so a
story *about* Hong Kong, Taiwan or Macau is China's wherever the event happens.
Cross-section stories follow the placement tie-break in
`reference/output-contract.md` for everything the rule above does not assign: the
place the event happens decides the section, and it decides ahead of source
language and scope. A China line for an event in China is written from a
Chinese-language page or from the publisher's own page - never a Chinese outlet's
foreign-language edition - while `China-world relations` in the Global scope
covers relations whose event happens outside China. When the only in-window page
for a China story is in another language, cite that page and disclose the
other-language citation in the coverage note's variable part.

### Step 6 - Write Markdown, render, update state

Write "$OUT/briefing-$DATE.md" in the exact structure in
`reference/output-contract.md`, then:

~~~sh
node "$SKILL/scripts/md-to-items.mjs" "$OUT/briefing-$DATE.md" --out "$OUT/.items.json" \
  && node "$SKILL/scripts/check-diversity.mjs" "$OUT/briefing-$DATE.md" \
  && node "$SKILL/scripts/check-provenance.mjs" "$OUT/briefing-$DATE.md" \
  && node "$SKILL/scripts/update-state.mjs" update --state "$OUT/briefing-state.json" --items "$OUT/.items.json" --out "$OUT/briefing-state.json" --date "$DATE" --run-start "$STAGE/.run-start" \
  && node "$SKILL/scripts/render-html.mjs" "$OUT/briefing-$DATE.md" --out "$OUT/briefing-$DATE.html"
~~~

`md-to-items.mjs` parses the Markdown you just wrote into the item index `update`
stores, so it runs first, and `update` must run against the same `--state` file
`plan` wrote, while the recorded window is still usable, so it closes coverage
at the end `plan` announced. Which shell runs it is irrelevant. If `md-to-items`
fails, do not run `update`. The `&&` chain is one statement from `md-to-items`
through `update` and `render-html`, so **a gate refusal stops both of them**:
the run is neither recorded in the state nor published as an HTML artifact while
the document is refused. Run the block as written - never split it across
statements or drop a `&&` - and if you run the commands another way, put the
whole run under `set -e` so a refusal stops it just the same. The chain guards
the run for a second reason too, though not because a stale file would survive:
`md-to-items` removes the `.items.json` before it parses, so a failed parse
leaves no file behind and `update` then fails loudly with exit 2 on the missing
index instead of ingesting one.

Both gates run **before** `update`, on purpose: the coverage note's per-story-line
counts and its fetch figure are copied from their output, and a note reconciled
after `update` means editing the Markdown once the window is already closed.
Re-running `plan` for that edit computes a window from the new baseline - under
`MIN_WINDOW_SECONDS` - so `update` refuses it and the fresh `plannedWindow` is
left behind for the next run to reuse. Get the note right in this pass; run
`update` only once both gates have printed OK. The note itself is a set of short
labelled lines, not prose; `reference/output-contract.md` carries its rule.

`update` also refuses an `--items` file older than the window it would close -
`md-to-items` runs after `plan`, so the index it writes is never that old - so a
previous run's index cannot be ingested as this run's. That comparison is exact
and needs no timezone conversion: the file's mtime and the recorded `until` are
both absolute instants, so a `+08:00` state file cancels out. An `--items` file
removed between the read and the comparison exits 2 rather than being skipped.

`update` then closes coverage at the window `plan` announced, and refuses to
write when that window is under two minutes (120s) - a second update moments
after the last one - unless you pass `--force`, which is only right once you have
checked the run is genuinely new. A record the shared usability predicate
rejects as shorter than two minutes is not reused: `plan` recomputes from the
baseline, so a retry widens with real time instead of reusing a window `update`
is guaranteed to refuse - and if one is ever in the way, delete `plannedWindow`
in the state file, since `plan` reuses it and freezes the window at that length.
Two minutes is the "seconds old" case the
guard exists to catch: a mid-day re-run, a catch-up, or a normal day all clear
it. A second refusal band covers the same case minutes wide instead of seconds: a
second Step 6 pass has no planned window left - the first pass consumed it - so
when no usable record exists and the window it would close is under ten minutes
(600s), `update` refuses and says the state was already closed minutes ago,
because accepting it would move the baseline to a moment no `plan` announced.
Editing the Markdown **before** `update` has run is just the `md-to-items` and
gates pass again. Editing it **after** `update` has run is not a re-`plan` away:
`plan` measures from the new baseline, which is the moment that update closed, so
the window it computes is minutes wide and excludes everything the run just
researched - a verification run on 2026-09-30 followed the old advice and got a
six-minute window, which failed `check-research` on every record. Restore the
state from the seed Step 1 wrote -
`cp "$STAGE/briefing-state.seed.json" "$OUT/briefing-state.json"` - with `OUT`
and `STAGE` re-established in that same shell, and replay Step 2 through Step 6,
so the window is the one the briefing covers. When Step 1's copy found no prior
state, delete `$OUT/briefing-state.json` instead, which puts `plan` on its
no-previous-briefing route. The index dedupes by date and title, so replaying
cannot append the same entries twice. A replay does **not** move the window end:
`plan` recomputes from the restored baseline but ends at the same `.run-start`
mark the first pass used, so the replayed window is the one the run announced
(runs before 2026-10-08 ended at the replay's own clock, which is why their
hours figures widen by the minutes a replay took - 2026-10-06 recorded 24.1h).
The hours figure, the parenthesised span and the `generated` stamp stay
distinct: the first two describe coverage, the stamp describes the write. A
replay re-cuts the `generated` stamp in the same pass, and any label it reports
is the one on disk. When `render-html.mjs` writes the contract deliverable
(`briefing-YYYY-MM-DD.html`), it re-cuts the `generated` stamp in both the
Markdown metadata line and the HTML to the final write minute; a preview path
(any other `--out`) keeps the source stamp. `--force` excuses only
a short but positive window: a window whose end sits behind the recorded baseline
is refused even with `--force`, because the baseline would move backwards.

### Step 7 - Deliver

Write everything the run produces first: the run's own process reporting to its
one permitted home, `$OUT/.run-report.md` (hidden, `0600`, **never a
deliverable** - a run artifact like the ledger, so it may be absent), then
present the HTML file and summarize the same content in chat (never only a
link). Keep the Markdown, the state JSON and the run artifacts `.markets.json`,
`.feeds.json`, `.items.json` and `.fetch-ledger.json` in `$OUT`, but deliver only
the HTML. Scratch stays in `$STAGE`; the report does not live there.

**Only after that final write, run the sweep** - the order is the rule: write
everything (the run report included) -> run the sweep -> delete staging and the
seed. A sweep run mid-Step-7 cannot see the report it is meant to account for,
and its prune list has to cover the report's permitted home.

The run must have written nothing outside `$OUT`. That is measurable with Step
1's `.run-start` mark, and it is worth measuring exactly when the run has
something to answer for: **run the sweep if this run wrote any file of its
own** - a replay, a helper script, a subagent's scratch file, a state copy, a
downloaded page - and skip it for a run that used only the documented scripts,
which write only where the contract says. The judge of "wrote a file of its own"
is the run's own actions, not a guess: if you cannot say which files the run
itself wrote, run the sweep.

The command lists every file under the working directory changed since Step 1,
with `$OUT` pruned; empty output is the pass. The command cannot know who wrote
what, so it prints **any** newer path outside `$OUT`, including foreign paths
this run never touched - a foreign path in its output is expected, not a defect.
The sweep's **verdict** is run-scoped: the only path it acts on is a path this
run itself wrote. Each path
printed is a candidate, not a verdict: delete the ones this run wrote - they are
scratch, and Step 1 confines scratch to `$STAGE` - and leave alone any path this
run cannot account for, because it is a foreign path the run does not touch:
name it in the run report (`$OUT/.run-report.md`), never in the coverage note,
which was finalised at Step 6 and is not reopened. A sweep that finds only
foreign paths passes. `$OUT` holds only the files the contract names there,
`.run-report.md` and `.state-seed.json` included - both are written to that home
and to nowhere else, so neither is ever a sweep candidate outside it. This
measurement runs before `.run-start` itself goes.

Re-assert `0600` on the state-bearing run artifacts and the run's own hidden
files, because a file re-materialised by a shell copy follows the umask rather
than the writer:

~~~sh
chmod 600 "${OUT:?}/.markets.json" "${OUT:?}/.feeds.json" "${OUT:?}/.items.json" "${OUT:?}/briefing-state.json" "${OUT:?}/.fetch-ledger.json"
[ -f "${OUT:?}/.run-report.md" ] && chmod 600 "${OUT:?}/.run-report.md"
[ -f "${OUT:?}/.state-seed.json" ] && chmod 600 "${OUT:?}/.state-seed.json"
true
~~~

Then, and only then, delete the run's staging directory and the seed copies.
Staging is the run's own, under Step 1's one-run-at-a-time rule for a shared
`$OUT` - so every research scratch file goes with it and the next run starts
from an empty path - and the seed is deleted at the very end too, after the
delivery has been presented and the sweep has run, because the repair needs it
until then. The last line removes the `.staging` parent once it is empty:

~~~sh
find "${PWD:?}" -name .staging -prune -o -path "${OUT:?}" -prune -o -newer "${STAGE:?}/.run-start" -type f -print
rm -rf "${STAGE:?}"
rmdir "${OUT:?}/.staging" 2>/dev/null || true
rm -f "${OUT:?}/.state-seed.json"
~~~

**When the seed is already gone**, the sanctioned repair is the seed copy in `$OUT/.state-seed.json` (Step 1 writes it for exactly this). A fresh `plan` from the closed baseline is **not the sanctioned** path, because it measures from the moment the last `update` closed and excludes everything the run researched. If neither copy survives, say so in the coverage note rather than inventing a window.

Step 7's delete ends the repair window: once the sweep has run and staging and
both seed copies are gone, a defect found in an already-delivered file has no
sanctioned replay - report it rather than re-planning from the closed baseline.

## 5. Output contract

The full grammar is in `reference/output-contract.md`. In short: a title, a
metadata line with the window label, then Top stories, Market snapshot, the two
aspect sections, Watchlist, Coverage note and Sources. Each story is one line:

    - **Headline** - Summary. [src:OUTLET 2026-09-10 09:30](https://primary) [alt:OUTLET2](https://secondary) #new [prov:feed]

Tags: #new, #followup, #developing, #paywalled, #unverified. Global content is
English; China content is Chinese. Structural labels are bilingual.

A quiet aspect carries no stories: its heading is followed by the marker and
nothing else, written in the section's own language.
`(quiet - no significant news today)` under Global.
`(无重大新闻)` under China.
Never a mixed form such as `(quiet - 今日无重要新闻)`.

A fenced block is inert: a line opening with three or more backticks or tildes
starts a code fence, and every fenced line is never structure, never a heading
and never counted - the renderer draws it as a code block. An unclosed fence is
refused by both gates and by `md-to-items.mjs`, naming the line it opened on,
so never leave a stray fence in the Markdown.

## 6. Quality gate

- Window matches the rule: previous briefing's start to this briefing's start,
  capped at 72h; 24h when there is no previous briefing; no question was asked.
- Every item has a primary link and an in-window publication time.
- Headlines are cited **verbatim** from the publisher: no rewording, no
  truncation, no translation.
- No aggregator-only item; no paywalled paraphrase.
- Blocked wire stories carry a canonical publisher URL (resolved by site search),
  cited as an `[alt:...]` link, not a Google News redirect.
- Market rows cover every instrument the collector returned, in its order, each with an as-of time; yield rows use basis points (changeBp); unavailable instruments are labelled.
- Top stories are the 3-5 most corroborated items.
- Every Top story is repeated in full under its own aspect heading in Global or
  China, character for character; both gates refuse a Top story with no exact
  copy or a drifted copy. A Top story's aspect is never quiet.
- `#new` and `#followup` are your own classification, made against the item
  titles the state holds for the last seven days; the state derives nothing, so
  the tags are only as good as that comparison.
- Every story carries exactly one provenance marker, named for where the
  summary's words came from: `[prov:full]` when the cited page's own article body
  was obtained, `[prov:feed]` when the summary is the publisher's own RSS
  description, `[prov:link]` when no article body was obtained from the cited URL
  for any reason. A marker never means an HTTP request succeeded. #paywalled
  items carry the publisher's own feed abstract, never paraphrased locked text. Run
  `node "$SKILL/scripts/check-provenance.mjs" "$OUT/briefing-$DATE.md"` after
  writing the Markdown; it exits non-zero on any story missing a marker,
  carrying more than one, or carrying no `[src:...]` source reference.
- The `## Sources` list carries one line per distinct outlet label cited
  anywhere in the briefing as a `[src:]` or an `[alt:]`, in first-appearance
  order and with no repeats, each line the first URL cited for its label. Both
  gates refuse an empty list, a cited outlet with no line, a misordered list, and a label listed
  twice, naming the outlet; fix the list, never the stories.
- Source diversity: neither section may rest on a single outlet. Run
  `node "$SKILL/scripts/check-diversity.mjs" "$OUT/briefing-$DATE.md"` after
  writing the Markdown; it exits non-zero when a section's primaries are all one
  outlet and flags single-outlet aspects. Fix using the outlets in
  `reference/sources.md` before rendering. A section written from one feed is a
  failed briefing, not a stylistic choice. When an aspect carries two or more
  items, prefer at least two outlets; a single-outlet aspect stays a note, so
  rebalance it where a credible second outlet exists rather than dropping the
  story. If no different-outlet alternate exists, keep the stories and leave the
  note. Never drop a story to clear a note, and never relabel a republished page
  as a different outlet - the label must name the outlet that published the page
  you cite. Those single-outlet aspect notes stay advisory: `check-diversity.mjs`
  does not fail the run for them. A run may disclose them voluntarily, but the
  disclosure must match the gate's output exactly - name every aspect the gate
  flagged, or none, never the subset that reads best.
- The coverage note repeats the header window **verbatim** (same dates and times
  in Asia/Shanghai as the label in parentheses), so the header and the note can
  never disagree about the window.
- The coverage note states the run's fetched-URL count by URL (the ledger's
  `distinctUrlsFetched`, non-article pages included); the ledger is the record
  it comes from.
- Quiet aspects are noted with the canonical marker in the section's own
  language (see section 5); nothing is padded to hit the item count.
- The HTML is self-contained: header and content flow as one page with no
  separate sticky bar, plus collapsible aspects, dark theme, print styles,
  source badges and a working search box.
- The chat reply summarizes the briefing, not just the path.

## 7. Example

`examples/sample-briefing.md` and its rendered `examples/sample-briefing.html`
show the exact format. They are illustrative and clearly labelled as such; never
copy their placeholder stories into a real briefing.
