# State schema

One file, `briefing-state.json`, lives beside the briefings. It holds two things
only: the **coverage baseline** and a **seven-day index of recent stories**. It
computes nothing about newness - whether a story is `#new` or `#followup` is the
agent's own judgement against that index, made while writing the briefing.

## Shape

    {
      "version": 2,
      "updatedAt": "2026-09-28T09:30:00Z",
      "lastBriefingAt": "2026-09-28T09:30:00Z",
      "lastBriefingDate": "2026-09-28",
      "window": {
        "since": "...", "until": "...", "hours": 23.8, "capped": false,
        "gapHours": 23.8, "uncoveredHours": 0, "previousBriefingAt": "...",
        "maxWindowHours": 72, "firstRunHours": 24, "label": "..."
      },
      "plannedWindow": null,
      "items": [
        {
          "title": "Headline as written in the briefing",
          "section": "global",
          "aspect": "Economy",
          "outlet": "BBC",
          "primaryUrl": "https://...",
          "flags": ["new"],
          "watch": false,
          "date": "2026-09-28",
          "lastSeen": "2026-09-28T09:30:00Z"
        }
      ],
      "watchlist": [
        { "title": "...", "date": "2026-09-28", "lastSeen": "2026-09-28T09:30:00Z" }
      ]
    }

`section` is `global`, `china` or `watch`. `aspect` is `top` for a Top story,
otherwise the aspect heading exactly as the contract spells it (`Economy` ...
`Social`, `经济` ... `社会`). A story line that sits directly under a section
heading with no `### ` heading above it records an empty aspect.

A Top-story line is indexed as `section: global` whatever its language:
`scripts/md-to-items.mjs` forces every bullet under `## Top stories` to
`global`/`top`, so a Chinese Top story carries `section: global`, `aspect: top`
rather than `china`. The index records where the line sits in the Markdown, so
the override is the parser's and not a second placement decision.

## Items

`items` is an **array**, one entry per distinct story per run: no story key and
no derived state. `update` appends this run's curated items and stamps `date`
and `lastSeen` itself - both are ignored if the input carries them.

The append is **idempotent for a re-run**. An entry already held under the same
`date` and `title` is already covered, not a new story, so it is kept once and
not appended again. Those are the only two fields matched, and an incoming entry
is compared against BOTH the entries already in the state AND the entries this
same batch has already appended: a line the Markdown repeats inside one run -
the Top-story copy in its aspect, say - is indexed once for the run, not as many
times as it is written. The duplicate notice names both cases: `already held for
<date>, or already appended from this batch`. Re-running Step 6 therefore cannot
duplicate the index; it can still move the coverage baseline, which is why the
re-run guard below refuses it.

Two briefings on the same calendar day share the `(date, title)` key, so a title
the second briefing reports can already be held when it runs with nothing having
gone wrong: the dedup is not by itself evidence of a re-run. The common case is
a **watchlist title that recurs** - retention is not a report, and a later
briefing lists the title again when it moves inside the window - so the same
entry is matched on both runs. What separates a second briefing from a repeated
Step 6 is the window the re-run guard measures, not the dedup - and only inside
the guard's band: a second Step 6 pass more than ten minutes after the first
closes a fresh window, exits 0 and moves the baseline, the neutral dedup notice
the only trace.

- `title`, `primaryUrl` - the cited headline and its primary link.
- `section`, `aspect`, `outlet` - recorded as given, and read back as the index
  for later runs.
- `flags` - the `#tags` present on the story line.
- `watch` - whether the story belongs on the watchlist.
- `date`, `lastSeen` - chosen by `update`: the Asia/Shanghai briefing date and
  the write timestamp.

There is no `key`, `status`, `timesSeen`, `outlets` or `firstSeen`; nothing
recomputes a count or a status, and no script reads one.

## Retention

Entries whose `lastSeen` is older than `RETENTION_DAYS` (7) are dropped on the
next update. Nothing else ages out.

## Watchlist

The watchlist is a **retention list**, not a to-report list: it keeps every
retained item flagged `watch`, whether or not a later briefing reports it. It is
rebuilt on every update from the retained items with `watch: true`,
deduplicated by title keeping the earliest `date` - when the title entered the
list - and the newest `lastSeen` - when it was last reported:

    { "title": "...", "date": "YYYY-MM-DD", "lastSeen": "<ISO>" }

Keeping the earliest sighting's `lastSeen` as well made a story reported again
today still report a `lastSeen` from up to seven days ago, the oldest sighting
retention still held, so a live story read as an aged-out one.

An item enters the watchlist when it is flagged `watch` - an unresolved
developing story that also has a new development inside the current window (see
`reference/output-contract.md`). It stays while it is retained. A watchlist entry
only appears in a briefing when that new development exists.

## Planned window

`plan` records the window it computes - or keeps the one already recorded - so `update` can use the same coverage end.

- `plan --state FILE` prints the window as JSON on stdout. When FILE holds a
  **usable** `plannedWindow` (below) it prints that recorded window, computes
  nothing and writes nothing; otherwise it computes a fresh window and records
  it in FILE as `plannedWindow` (read-modify-write; every other value is
  preserved). A reused window is announced: `plan` writes one line to stderr
  naming the record's age and its end, so a record an aborted run left behind is
  visible; stdout and the state are unchanged either way. A FILE that does not
  exist is a genuine first run: `plan` still prints and does **not** create the
  file. A FILE that exists but cannot be read or parsed is fatal instead - exit
  2 from both commands, nothing written - see "Writing the state" below.
- A plannedWindow is **usable** when its `until` parses as a date, it carries a
  `since` that parses and does not exceed `until`, its own span is at least
  `MIN_WINDOW_SECONDS` (a shorter record could never be consumed: `update` would
  close coverage at that end and refuse the short window, and `plan` would reuse
  the same frozen record until it aged out), it is not behind
  `state.lastBriefingAt`, is no more than 12h old (it is not a leftover from an
  aborted run), and is not more than 5 minutes ahead of the command's own clock
  (a window no live run could have announced). `plan` and `update` share this one
  predicate - the code is `usablePlannedWindow(state, baseline, now)` in
  `scripts/update-state.mjs` - so the end the header announces is the end the
  state stores. A stale, behind-baseline or future-dated record is ignored and
  the command falls back to its own clock.
- Both commands take the coverage end from `--run-start FILE`, the run start
  mark Step 1 writes (`$STAGE/.run-start`): the mark's mtime, read at millisecond
  precision, is the instant the briefing started. `plan` announces that instant
  and records it; `update` reads the same mark, so the two agree even though
  `update` runs minutes later. Without the flag both fall back to their own clock
  - `plan` says so on stderr, because a window bounded by the artifact rather
  than by the run is the drift the flag removes - and a `--run-start` path that
  does not exist is fatal: exit 2, nothing written, no silent fallback.
- `update` takes the coverage end from a usable `state.plannedWindow.until`,
  otherwise from `--run-start`, otherwise from its own clock, and then:
  - `window = planWindow(state.lastBriefingAt, coverageEnd)`
  - `lastBriefingAt = coverageEnd` exactly, so the stored baseline is the
    announced end **whenever update consumes a usable record**. The window
    travels through the state file: `plan` records it as `plannedWindow` and
    `update` reads that record back from the same `--state` file, so which shell
    runs `update` does not matter. When no usable record exists - `update` ran
    against a different state file, `plan` had no state file to record the
    window in (a missing or unreadable one: it still prints, and does not
    create the file), or the usability predicate above rejects the record -
    `coverageEnd` is update's own `now` and the announced end is whatever `plan`
    last printed, so the two need not match;
  - `plannedWindow = null`.
- **Guard**: when the window measured in whole seconds from its own ends is below
  `MIN_WINDOW_SECONDS` (120, two minutes) and `--force` was not passed, `update`
  prints an explanatory error to stderr and exits 3 **without writing**. The
  threshold is the "seconds old" case the guard exists to catch - a second update
  moments after the last one - so a mid-day re-run, a catch-up and a normal day
  all clear it. The measurement floors, so 119.9s is under two minutes and is
  refused while 120.0s is accepted. `--force` excuses only a short but
  **positive** window (under two minutes). A window whose end is behind
  `lastBriefingAt` - the window measured from its own ends is negative - is
  refused regardless of `--force` (exit 3), and the message says how to reset:
  correct `lastBriefingAt` in the state file, or delete the state file and start
  fresh (which drops the recorded coverage). The baseline can only be corrupt
  that way by hand or by a backwards host clock, so refusing is the point;
  `--force` does not discard coverage. `window.hours` keeps its
  tenth-of-an-hour rounding, so a span up to about 3 minutes rounds to `0` and
  is labelled `covering latest 0h`, while one from about 3 to about 9 minutes
  rounds to `0.1`; the label's shape is unchanged and no smaller unit is
  invented.
  A recorded `plannedWindow` that the usability predicate above rejects - it sits
  behind `lastBriefingAt`, is older than 12h, is in the future, is shorter than
  120s, lacks a parseable `since` (or has one after its `until`), or carries an
  `until` that does not parse - is no longer discarded in silence: `update`
  writes one stderr line naming the reason and saying coverage would end at this
  run's own clock instead, then continues. A record whose own span is under
  `MIN_WINDOW_SECONDS` is refused by the same predicate, so `plan` recomputes
  from the baseline instead of reusing a window `update` is guaranteed to
  refuse, and the retry widens with real time.
  A refused second pass still leaves a residue: the `plannedWindow` a re-`plan`
  wrote from a minutes-old baseline is *fresh* and ahead of the baseline, so the
  predicate accepts it (it is only short once almost no time has passed) and its
  own `update` then refuses on `MIN_WINDOW_SECONDS`. A run that re-plans after
  its `update` must delete that record, or plan against a different `--state`
  file.
- **Re-run guard**: a second Step 6 pass has no planned window left to consume -
  the first pass sets `plannedWindow = null` - so it would close a window measured
  only from `lastBriefingAt` to its own clock. When that window is under
  `RERUN_WINDOW_SECONDS` (600, ten minutes) and `--force` was not passed, `update`
  says the state was already closed minutes ago, prints an explanatory error to
  stderr and exits 3 **without writing**: accepting it would move the baseline to a
  moment no `plan` announced, and the next window would silently skip the coverage
  in between. **Editing the Markdown after Step 6 therefore means re-running
  `plan` (Step 2) as well**, because `update`'s record is consumed by the first
  pass and a second `update` has no window of its own to consume; `--force`
  accepts a re-run deliberately, and the index dedup (see Items) keeps even that
  pass from appending the same entries twice.
- **Stale `--items` guard**: when `update` consumes a usable `plannedWindow`, an
  `--items` file whose mtime is older than that record's `until` minus 60
  seconds belongs to an earlier run, and `update` exits 3 with a message telling
  the caller to re-run `scripts/md-to-items.mjs`. The comparison is between two
  absolute instants - the file's `mtimeMs` and the recorded `until` parsed by
  `Date` - so a `+08:00` `until` and a UTC mtime already share one clock domain
  and the offset cancels; no conversion is needed. A stat failure (the file was
  removed after it was read) exits 2. Without a usable record there is nothing
  to compare against, so the guard is skipped.

## Window rule (the plan command)

    node scripts/update-state.mjs plan --state <path>

Prints JSON with `command`, `statePath` and a `window` object; the window
object's fields are since, until, hours, capped, gapHours, uncoveredHours,
previousBriefingAt, maxWindowHours, firstRunHours and a one-line label string,
applying exactly this rule:

- previous briefing exists: since = max(lastBriefingAt, end - 72h)
- no previous briefing: since = end - 24h
- capped is true when end - lastBriefingAt exceeds 72h

where `end` is the run start mark's instant when `--run-start` is given, and the
command's own clock otherwise. Every window therefore starts at the instant the
previous briefing started and ends at the instant this one started - not at
either artifact's generation time.
- it never prompts and never waits for input

`update` accepts `--date` to set `lastBriefingDate`; it defaults to the
Asia/Shanghai date of the coverage end, not the UTC date. A supplied `--date`
must match `YYYY-MM-DD` - it keys every appended item and the `(date, title)`
dedup, so a malformed value would poison the index for the whole run - and
anything else is refused with exit 2.

## Items input (update --items)

`update` takes the run's curated items array: a JSON array with one object per
story in the briefing. `scripts/md-to-items.mjs` produces it from the briefing
Markdown.

    [
      {
        "title": "Headline as written in the briefing",
        "section": "global",
        "aspect": "Economy",
        "outlet": "BBC",
        "primaryUrl": "https://...",
        "flags": ["new"],
        "watch": false
      }
    ]

- `title` and `primaryUrl` are required; `update` records an empty string for a
  missing one rather than rejecting the item.
- `section`, `aspect` and `outlet` are recorded on the entry.
- `flags` is read from the item on every run and does not carry over: omitting
  `flags` clears them.
- `watch` is carried by the retained index: any retained entry with `watch: true`
  keeps its title on the watchlist until it ages out after 7 days.
- If `--items` is given but the file cannot be read or parsed, `update` exits
  non-zero with a clear message instead of continuing with an empty array.
- The file is a run artifact: written by the agent each run, overwritten each
  run, and never read by the renderer. It is not part of the deliverable.

## Migrating a v1 state

Version 1 stored `items` as an object keyed by a hash of the normalized headline
and host, with `key`, `status`, `timesSeen`, `outlets` and `firstSeen` per
item. Version 2 has none of that. Reading a v1 state converts it silently and
losslessly for the fields that survive:

- keep `title`, `section`, `aspect`, `outlet`, `primaryUrl`, `flags` and
  `watch`;
- carry `lastSeen` over, falling back to `firstSeen` when it is absent;
- set `date` from that `lastSeen` in Asia/Shanghai (an entry whose date is
  missing or invalid is dropped by retention);
- drop `key`, `status`, `timesSeen`, `outlets`, `firstSeen` and the hash key;
- write `version: 2`.

Nothing has to be done by hand. `plan` reads a v1 state as it stands, adds
`plannedWindow` and collapses any stored duplicate `(date,title)` entries to one
entry per key; the v1 to v2 conversion happens the next time `update` runs.

## Commands

| Command | Purpose |
|---|---|
| plan | reuse a usable plannedWindow (print it, compute nothing, write nothing), else compute the window - ending at `--run-start` when given - and record it as plannedWindow; either way it collapses any stored duplicate `(date,title)` entries to one entry per key (the survivor keeps the newest `lastSeen` and the union of the watch flags, announced on stderr) - it appends no items and drops no sighting for age |
| update | consume plannedWindow, append this run's items, rebuild the watchlist, write state |

Both accept --state and --run-start (the run start mark; a path that does not
exist exits 2) and print JSON to stdout; update also accepts --items (the
run's curated items array), --out (write target), --date (YYYY-MM-DD; any other
shape exits 2) and --force (proceed when the window is under two minutes but
still positive, or when a second Step 6 pass has no recorded window and the
state was closed minutes ago; never when the window is negative).

## Writing the state

Every state write is atomic: the payload goes to a temp file in the target's own
directory and is renamed over the target, so an interrupted write can never
leave a truncated state behind, and a failed write leaves the previous state
intact.

A state file that exists but cannot be read or parsed is **fatal** - exit 2 with
the path and the parse error, from both `plan` and `update`, before anything is
written. It is not "no state": reading it that way made `plan` announce a
first-run window over a truncated `briefing-state.json` and `update` then
overwrite the file, destroying `lastBriefingAt` and the whole item index, exit
0, nothing on stderr. Only a missing file is a genuine first run.

`plan` and `update` are read-modify-write passes over the same file and must not
run concurrently: each re-reads the file immediately before writing and refuses
(exit 2, nothing written) when it changed in the meantime, rather than overwrite
a baseline or an item index it never saw.
