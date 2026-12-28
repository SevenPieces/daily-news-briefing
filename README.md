# daily-news-briefing

An agent skill that writes one dated news briefing - **Global** in English and
**China** in Chinese (including Hong Kong, Taiwan and Macau) - each organized
into the same seven aspects, and delivers it as a self-contained HTML file plus
its Markdown source.

Every item traces to a real, date-stamped source. Nothing is invented,
estimated, or padded.

## What a run produces

| Output | Purpose |
|---|---|
| `briefing-YYYY-MM-DD.html` | The deliverable: self-contained, dark theme, collapsible aspects, print styles, source badges and a working search box |
| `briefing-YYYY-MM-DD.md` | The editable source of the same briefing |
| `briefing-state.json` | The coverage baseline and a seven-day index of recent stories; the agent classifies `#new` / `#followup` against it |
| `.fetch-ledger.json` | Run artifact: every URL the run fetched (non-article pages included), with the per-agent split and the union |

Outputs go to `./briefings` under the working directory, or to `$BRIEFING_DIR`
when that is set.

Only the HTML is a deliverable; `render-html.mjs` writes it `0644`. Every
other file is written `0600`: the collectors' and parsers' outputs
(`.markets.json`, `.feeds.json`, `.items.json` and `briefing-state.json`),
and the three files the agent writes itself - `.fetch-ledger.json` (the run's
fetch ledger, per `reference/research-input.md`), `$OUT/.run-report.md` and
`$OUT/.state-seed.json`. The
writer sets the mode itself, so a script that creates a file gets the mode it
asks for; a file re-materialised by a shell copy, however, follows the umask
rather than the writer, so a restrictive umask can leave even the HTML
owner-only. Step 7 therefore re-asserts `0600` on `briefing-state.json`,
`.items.json`, `.feeds.json`, `.markets.json`, `.fetch-ledger.json`,
`.run-report.md` and `.state-seed.json` once the run has stopped writing them.
The state and the run artifacts are local state, never deliverables: ship the
HTML and keep the rest on disk.

## Requirements

- **Node.js 18 or newer** for the scripts; **Node 20.11 or newer** to run the
  test harness, because `tests/helpers.mjs` uses `import.meta.dirname`, which
  Node 18 does not provide. Every script uses only the Node standard library, so
  there is nothing to install.
- **The `curl` binary on `PATH`.** `fetch-page.mjs`, `fetch-feeds.mjs` and
  `collect-markets.mjs` shell out to it as their fallback transport, because some
  publishers answer a browser profile and reject Node's own `fetch`. It is a
  binary, not a package: no `npm install` provides it.
- A skill-capable agent harness (DeepSeek Harness, Claude Code, ...) with web
  search and fetch available.
- Network access. Market data comes from keyless public APIs - no API keys and
  no accounts.

## Install

Clone into your harness's skills directory, keeping the directory name equal to
the `name:` in the frontmatter:

```sh
git clone <repo-url> ~/.dsh/skills/daily-news-briefing
# Claude Code
git clone <repo-url> ~/.claude/skills/daily-news-briefing
```

The skill root is `$SKILL` when set, otherwise
`${DSH_HOME:-$HOME/.dsh}/skills/daily-news-briefing`; set `$SKILL` to run a
candidate revision from a checkout that is not the install. Outputs follow
`$BRIEFING_DIR` as above.

## Usage

Ask for it in plain language: "today's briefing", "global and China news", or a
catch-up run after several missed days.

The coverage window is a rule, not a question. The skill computes it with the
state script and **never asks**: from the previous briefing's start to this
briefing's start, capped at the most recent 72 hours, or the latest 24 hours when
there is no previous briefing.
When the cap bites, the coverage note says how much was skipped.

A briefing contains two sections across seven aspects (economy, politics,
business, tech, foreign affairs, military, social) with 20-25 distinct
stories allocated by importance, 3-5 Top Stories, a market snapshot, a
watchlist, a coverage note and a sources list. Global content is English; China
content is Chinese; structural labels are bilingual.

## Repository layout

```
SKILL.md                       the skill itself - start here
reference/sources.md           the two-tier source registry
reference/output-contract.md   the exact briefing grammar
reference/research-input.md    the mandatory per-story research schema
reference/state-schema.md      the state file format
reference/feasibility.md       fetch probes: which outlets can actually be read
scripts/check-diversity.mjs    fails a section that rests on a single outlet
scripts/check-provenance.mjs   fails a story line missing [src:] or [prov:*] marker
scripts/collect-markets.mjs    keyless market data (Yahoo Finance, Eastmoney)
scripts/fetch-page.mjs         reads article pages with retry and profile variation
scripts/fetch-feeds.mjs        publisher RSS feeds plus discovery-only items
scripts/md-to-items.mjs        Markdown -> the item index update stores
scripts/render-html.mjs        Markdown -> self-contained HTML
scripts/update-state.mjs       computes the window, records the run
scripts/check-research.mjs     fails a research report before the briefing is written
scripts/check-collectors.mjs   refuses stale collector artifacts and bad market rows
scripts/lib/sections.mjs       the shared section and story-line grammar every parser imports
scripts/lib/markets.mjs        the shared market-row change validator
tests/                         the node --test harness (needs Node 20.11+)
examples/                      an illustrative sample briefing
```

### Running the scripts directly

```sh
SKILL=~/.dsh/skills/daily-news-briefing
OUT=${BRIEFING_DIR:-$PWD/briefings}; mkdir -p "$OUT"; DATE=$(TZ=Asia/Shanghai date +%F)
STAGE="$OUT/.staging/$DATE"; mkdir -p "$STAGE"; : > "$STAGE/.run-start"
if [ -f "$OUT/briefing-state.json" ]; then
  cp "$OUT/briefing-state.json" "$OUT/.state-seed.json"; chmod 600 "$OUT/.state-seed.json"
fi

SINCE=$(node "$SKILL/scripts/update-state.mjs" plan --state "$OUT/briefing-state.json" --run-start "$STAGE/.run-start" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(JSON.parse(s).window.since))')
node "$SKILL/scripts/collect-markets.mjs" --out "$OUT/.markets.json"
node "$SKILL/scripts/fetch-feeds.mjs" --since "$SINCE" --out "$OUT/.feeds.json"
# ... write "$OUT/briefing-$DATE.md" against reference/output-contract.md ...
# gates first: the coverage note's counts are copied from check-provenance's output.
# One && chain through update-state and render-html, so a gate refusal records
# nothing in the state and publishes no HTML.
node "$SKILL/scripts/md-to-items.mjs" "$OUT/briefing-$DATE.md" --out "$OUT/.items.json" \
  && node "$SKILL/scripts/check-diversity.mjs" "$OUT/briefing-$DATE.md" \
  && node "$SKILL/scripts/check-provenance.mjs" "$OUT/briefing-$DATE.md" \
  && node "$SKILL/scripts/update-state.mjs" update --state "$OUT/briefing-state.json" --items "$OUT/.items.json" --out "$OUT/briefing-state.json" --date "$DATE" --run-start "$STAGE/.run-start" \
  && node "$SKILL/scripts/render-html.mjs" "$OUT/briefing-$DATE.md" --out "$OUT/briefing-$DATE.html"
```

| Script | Role |
|---|---|
| `md-to-items.mjs` | Parses the briefing Markdown into the item index `update` consumes |
| `update-state.mjs` | `plan` computes the coverage window and records it; `update` appends this run's items, rebuilds the watchlist and writes the state |
| `collect-markets.mjs` | Yahoo Finance (keyless), with Eastmoney as the cross-check for the China 10-year bond row |
| `fetch-feeds.mjs` | Publisher RSS feeds (dated, usable as primaries) and Google News items (discovery only). `--feeds url1,url2` **adds to** the built-in pool rather than replacing it; `--only` skips the built-in pool and the Google News queries and polls just the `--feeds` URLs |
| `check-diversity.mjs` | Exits non-zero when a section's primaries are all one outlet |
| `check-provenance.mjs` | Exits non-zero when a story line lacks a `[src:]` reference or exactly one `[prov:*]` marker |
| `fetch-page.mjs` | Reads an article page with retry and browser/plain profile variation; reports `dateSource` |
| `check-research.mjs` | Exits non-zero on a research report that breaks the schema: a mis-tagged record, a same-outlet alternate, a headline that is not the page's own title |
| `check-collectors.mjs` | Exits non-zero when a collector artifact is missing or predates the run-start mark, or a market row carries a bad tick; prints missing feeds and stale rows for the coverage note |
| `render-html.mjs` | Markdown to self-contained HTML |

The two gates count different things: `check-diversity.mjs` counts only the
`Global` and `China` section lines, while `check-provenance.mjs` counts every
story line - Top stories, both sections and the Watchlist, never a bullet in the
Market snapshot, the Coverage note or the Sources and never an indented one - so
the two item counts differ for the same briefing.

## Tests

**Run the suite through the committed runner: `bash tests/run-suite.sh`** (from
the skill root or any directory - it resolves the root itself). It runs the whole
`tests/*.test.mjs` suite (needs Node 20.11+) through the TAP reporter, one file at
a time, and then asserts the summary that reporter prints rather than the exit
code: exactly one `# tests 726` and one `# pass 726` line, `# fail 0`,
`# skipped 0`, `# cancelled 0` and `# todo 0`, zero `not ok` rows and zero
skip-shaped rows (so the counters are cross-checked against the rows themselves),
no `not re-run inside a child harness` stand-down diagnostic - and that detection is
caller-side, so it is meaningful only while the caller's argv goes through this
script, which is why a forwarded reporter is refused rather than trusted - exactly
four `R31-NO-SKIP [<tree>]` evidence lines, one per witness tree the no-skip row
runs, refused in either direction, so a run that dropped three of the four cannot
read as a run, and a zero exit status, ENFORCED: a non-zero `node` exit fails the
run even when the summary above is the one required. The expected total is a pinned
literal in the runner, and a total that is higher OR lower fails the run - so
neither a test that silently stopped registering nor a filter that ran nothing can
pass.

**The runner forwards exactly ONE argument and refuses everything else by name.**
`--test-name-pattern=<value>` (and the two-token `--test-name-pattern <value>`
spelling, normalized to the first) is the only argument it passes on to
`node --test`: the value is a pattern string, it cannot load code, and it is what
the filtered "ran nothing" demonstration uses. Every other forwarded argument is
REFUSED BY NAME, fail closed, BEFORE `node` is invoked - including `--test-reporter`,
`--test-reporter-destination`, `--import`, `--require`, `-r`, `--loader`,
`--experimental-loader` and any unknown flag - and `NODE_OPTIONS` is dropped for the
child. This is deliberate and measured, not defensive style: a caller-supplied
reporter MODULE is imported into node's own process, writes the entire TAP the
runner requires and calls `process.exit(0)` before a single test runs, so on the
round-35 bytes a six-line module made the runner print OK/exit 0 for an invocation
that executed zero test rows. The built-in reporter's destination is pinned as well
(a second barrier, and what closes destination INDEXING - a forwarded
`--test-reporter`/`--test-reporter-destination` pair could otherwise displace the TAP
by index), but the pin alone could not close that module class, which is why the flag
no longer reaches node. The value is also refused BY NAME when it carries a CONTROL
CHARACTER - a newline, carriage return, tab, NUL, any other C0 control, DEL or a C1
control - because node echoes such a value verbatim in its own error message: on the
round-36 bytes a value containing a newline arrived on node's STDERR as column-0 TAP
lines, and the runner merged the two streams, so a run that executed zero rows
satisfied every summary, counter and evidence check and was refused only by requirement
8. The TAP summary is now read from node's STDOUT only (stderr is kept for the one
check that is ABOUT stderr, the recursion stand-down), and `NODE_OPTIONS` is dropped
with the drop VERIFIED - a variable that cannot be dropped (a readonly one) makes the
runner refuse the run instead of announcing a drop that did not happen, which is what
the round-36 message did.

**The runner is an EVIDENCE instrument against an HONEST BUT FALLIBLE suite - not a
security boundary against its caller, and NOT a boundary against the suite's own code**
(round 38, SW49-F1/F2: the round-37 sentence here said "an untrusted SUITE", which cannot
hold while every `tests/*.test.mjs` file is the caller's). It binds the caller's arguments
and sanitises the two environment variables that reach node's own process; it cannot defend
against a caller who owns its environment, PATH, shell and working tree, and it cannot
defend against the suite itself, which RUNS WITH THE RUNNER'S PRIVILEGES: MEASURED (3/3,
deterministic), a test file reads this runner's TAP path from its parent's fd 1, writes a
forged summary beside it and `rename()`s it over the TAP - node keeps writing the inode it
opened, so there is no race to lose - and the round-37 runner printed "run-suite.sh OK" for
a run with zero test rows. Round 38 narrows the claim and adds a TAP-IDENTITY HOLD as an
EXTRA BARRIER, not a closure: the runner keeps an fd on the TAP it created and refuses to
parse when the path no longer resolves to that inode, but a suite with these privileges can
still rewrite the TAP in place - a change the hold does NOT detect - or shadow a builtin.
MEASURED (sweep 50, 7 in-place constructions), the summary-shape check refused every one of
them, so defeating the run also takes a race against the runner's parse - and that race is
winnable: a DETACHED in-place poller won it 5/5 (item (5) below). The claim this
runner can support rests on the narrowing, not on the barrier. THE CALLER-OWNED BOUNDARY
AFTER ROUND 38: (1) a PATH-replaced `node`, and a direct `node --test` that bypasses the
script; (2) a
PATH-replaced runner-side tool - the commands this revision invokes are `node`, `dirname`,
`mktemp`, `awk`, `grep`, `cat` and `rm`, and the scrub list is a superset that also names
`tee`, `sed` and `cut` - any of which can rewrite the TAP; (3) `BASH_ENV` or a sourced
environment: a function that shadows a scrub-list name is removed with `builtin unset -f`
and then CHECKED (MEASURED: round 37's plain `unset -f` was defeated by a `BASH_ENV` that
also defined `unset(){ :; }`, and that pair is refused now), but a `BASH_ENV` that shadows
`builtin` or `type` disarms both the scrub and its check, and one that CALLS `node()`
pre-empts the script entirely; (4) a doctored working tree, since every `tests/*.test.mjs`
file is the caller's and runs with the runner's privileges - SW49-F1's rename takeover is
this row, and the identity hold is a barrier against it, not a fix; (5) a `TMPDIR`-chosen
TAP path plus a writer that `rename()`s over it - the TAP is `mktemp`-created (O_EXCL), so
its CONTENT cannot be pre-created, but its NAME is guessable; MEASURED in round 38
(deterministic, 3/3), so the round-37 note "REASONED, not measured" was wrong about both the
mechanism (a rename, not a race) and the actor (the suite itself, not an outsider in that
directory). The same guessable NAME also admits the IN-PLACE leg: a concurrent writer that
truncates and rewrites the TAP needs no `rename()`, and the identity hold does not see it
(above). That leg has to race the runner's parse, but the race is LOSABLE by the runner:
a9d9bca's own verification MEASURED a DETACHED in-place poller winning it 5/5 (exit 0,
"run-suite.sh OK", 0 rows, tests=726 pass=726, takeover evidence in every run). What stands
against it is the summary-shape narrowing, not the hold. Not caller-owned, because rounds
37-38 close them: the `NODE_OPTIONS` channel
(verified drop), the ambient `NODE_TEST_CONTEXT` stand-down (the runner unsets it, so the
documented command SUBSUMES the ambient value instead of being refused by it), every
argument except `--test-name-pattern`, and the pattern VALUE as a write channel into the
parsed TAP.

**An exit code is not evidence**, which is why the runner exists.
`NODE_TEST_CONTEXT=1 node --test tests/*.test.mjs` - or any other value node's own
runner did not set - prints no summary at all and exits 0, and a name-pattern
filtered to nothing reports one test per file and exits 0. The runner rejects both,
and for the ambient stand-down it does better: `bash tests/run-suite.sh` unsets
`NODE_TEST_CONTEXT` before node starts, so the variable that used to be refused now
simply cannot take effect through the runner (MEASURED: `NODE_TEST_CONTEXT=1 bash
tests/run-suite.sh` is a green 726/726/0/0 run, where round 36 refused it) - and this
is why the R2 disclosure that called the stand-down "unclosable in-repo" was false. The
raw invocation asserts nothing. `node --test` alone discovers and runs the same
suite; `node --test tests/*.test.mjs` names those files explicitly. Passing the
directory is not equivalent - on Node 24 `node --test tests/` treats `tests` as a
literal test-file path and exits 1 with `MODULE_NOT_FOUND`, where Node 20 recursed
into a directory argument.

**The full suite needs the untracked `briefings/` directory - it is a data
prerequisite, not a code defect.** `briefings/` is this skill's own output
directory and is gitignored, so a bare checkout - a fresh `git clone`, or
`git archive HEAD | tar -x` - does not carry it. **Twenty cases fail without
it** (re-measured in round 37 on the 726-row suite: `# fail 20`, with 706 of
the 726 passing); `tests/hardening-2026-10-11-site.test.mjs` binds the
production state by absolute path (`briefings/briefing-state.json`) and copies it
into each scratch run, so without `briefings/` those cases fail with ENOENT - the
first red case with `stat '.../briefings'`, and the `updateLeg` calls with
`lstat '.../briefings/briefing-state.json'`.
So on a clean tracked tree the suite is **726 tests / 706 pass / 20 fail, exit 1**
- and `tests/run-suite.sh` REFUSES it (five failed checks, re-measured in round 36),
so a missing prerequisite cannot be mistaken for a green suite. With `briefings/`
present it is **726 tests / 726 pass / 0 fail / 0 skip**, exit 0. Run it where the
skill's output directory exists, or restore that directory first. No test skips,
weakens or conditionally passes when `briefings/` is missing, and none should be
made to: the failure is the honest signal that a data prerequisite is absent.

## Sourcing rules

- Two source tiers: fetch-verified primaries (BBC, SCMP, The Guardian, Al
  Jazeera, Nikkei Asia, Xinhua, gov.cn, NBS, PBoC, Caixin, Yicai, The Paper, CLS,
  STCN, Guangming Online (gmw.cn) and Hong Kong Government News (news.gov.hk))
  and blocked originals (Reuters, AP, FT, Bloomberg, WSJ return 401/403 to
  automated fetch). `reference/sources.md` carries the full registry and its
  probe evidence - it is the list of record, this line is a summary.
- Every item needs a primary link and an in-window publication timestamp.
  Aggregator-only items are dropped; Google News, Baidu News and Weibo hot search
  are discovery surfaces, never the cited primary.
- Blocked wire copy appears as a corroborated `[alt:OUTLET](url)` link, tagged
  `#unverified` only when no fetchable primary corroborates the story.
- Paywalled items show headline plus link only - locked body text is never
  paraphrased.
- Every story carries a provenance marker: `[prov:full]` (article body
  obtained), `[prov:feed]` (publisher RSS), `[prov:link]` (no article body
  obtained from the cited URL, for any reason).
- Market numbers come only from the collector APIs, each with its as-of time. A
  missing instrument is marked unavailable, never estimated from prose.
- Neither section may rest on a single outlet; a section written from one feed is
  a failed briefing.
- The `## Sources` list carries one line per distinct outlet label cited as a
  `[src:]` or an `[alt:]`, in first-appearance order and with no repeats. Both
  gates refuse an empty list, a cited outlet with no line, and a label listed
  twice, naming the outlet. `scripts/check-diversity.mjs` and
  `scripts/check-provenance.mjs` run **before** `update-state.mjs` and
  `render-html.mjs` in one `&&` chain, so on the documented route a refusal
  records nothing and publishes nothing. Each consumer also re-reads the whole
  gate verdict itself (`gateVerdict()`, every rule both gates enforce - the
  structural set, the `[prov:*]` and `[src:]` marker rules, and the
  single-outlet rule), so a refusal holds on the routes the chain does not cover,
  within the two limits `reference/output-contract.md` states: the renderer
  refuses the deliverable it names, `briefing-YYYY-MM-DD.html` - any other
  `--out` path is a preview of a draft and is written as asked - and
  `update-state update` rules on the run's own document only. When
  `briefing-<date>.md` (or `--doc`) exists for the run's own date, that document
  is the only one read. Otherwise it also reads every refused dated document at or
  after the state's `lastBriefingDate` - the state accounts for no delivery there,
  so the document is this run's own, and a refused one stops the record
  fail-closed. A refused document dated before `lastBriefingDate` is an earlier
  run's briefing and never decides this run.
- Quiet aspects are noted as quiet. Nothing is padded to hit the item count.

## Limitations

- Some outlets are simply unreadable by automated fetch. The provenance marker
  records the shallower reading rather than pretending otherwise.
- The 72-hour cap means a run after several missed days is a partial catch-up,
  and the briefing says so.
- `examples/sample-briefing.md` and its rendered HTML show the exact format.
  They are illustrative and their stories are placeholders - never copy them
  into a real briefing.

## License

MIT - see [LICENSE](LICENSE).
