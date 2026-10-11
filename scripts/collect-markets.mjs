#!/usr/bin/env node
// Keyless market snapshot collector for the daily-news-briefing skill.
// Zero dependencies. Usage:
//   node collect-markets.mjs [--out FILE] [--instruments a,b,c] [--timeout MS]
// Prints JSON: { generatedAt, timezone, instruments: [...] }

import { statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

// ---------------------------------------------------------------------------
// Brent contract months.
//
// Yahoo's front-month alias `BZ=F` tracks the *most-active* NYMEX Brent
// contract, which can run ahead of the true near-month: on 2026-09-22 it
// resolved to Dec 2026 while the near-month was still Nov 2026 (100.54 vs
// 96.42), so the alias silently published the wrong contract under a generic
// "Brent crude" label.
//
// Name the two nearest contracts explicitly instead, and carry the month in the
// label so a roll is always visible rather than silent.
//
// A Brent contract expires on the last business day of the second month before
// its delivery month, so during any month the near-month delivery month is
// `current + 2` and the next is `current + 3`. Deriving this from the current
// date means both rows roll on their own at each month boundary.
// ---------------------------------------------------------------------------
const MONTH_CODE = ['F','G','H','J','K','M','N','Q','U','V','X','Z'];
const MONTH_NAME = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

// The briefing is dated in Asia/Shanghai, so resolve the contract month there.
function shanghaiYearMonth(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit',
  }).format(now).split('-');
  return { year: Number(parts[0]), month: Number(parts[1]) };
}

function brentContract(ahead) {
  const { year, month } = shanghaiYearMonth();
  const total = year * 12 + (month - 1) + ahead;
  const y = Math.floor(total / 12);
  const m = (total % 12) + 1;
  return {
    symbol: 'BZ' + MONTH_CODE[m - 1] + String(y % 100).padStart(2, '0') + '.NYM',
    label: 'Brent crude (' + MONTH_NAME[m - 1] + ' ' + y + ')',
  };
}

const BRENT_NEAR = brentContract(2);
const BRENT_NEXT = brentContract(3);

const YAHOO = {
  sp500:  { symbol: '^GSPC',     label: 'S&P 500',            group: 'US equities',     region: 'global' },
  nasdaq: { symbol: '^IXIC',     label: 'Nasdaq',             group: 'US equities',     region: 'global' },
  dow:    { symbol: '^DJI',      label: 'Dow',                group: 'US equities',     region: 'global' },
  ftse:   { symbol: '^FTSE',     label: 'FTSE 100',           group: 'Europe equities', region: 'global' },
  dax:    { symbol: '^GDAXI',    label: 'DAX',                group: 'Europe equities', region: 'global' },
  cac:    { symbol: '^FCHI',     label: 'CAC 40',             group: 'Europe equities', region: 'global' },
  nikkei: { symbol: '^N225',     label: 'Nikkei 225',         group: 'Asia equities',   region: 'global' },
  kospi:  { symbol: '^KS11',     label: 'KOSPI',              group: 'Asia equities',   region: 'global' },
  hsi:    { symbol: '^HSI',      label: 'Hang Seng',          group: 'Asia equities',   region: 'global' },
  csi300: { symbol: '000300.SS', label: 'CSI 300',            group: 'China equities',  region: 'china' },
  sse:    { symbol: '000001.SS', label: 'Shanghai Composite', group: 'China equities',  region: 'china' },
  szse:   { symbol: '399001.SZ', label: 'Shenzhen Component', group: 'China equities',  region: 'china' },
  dxy:    { symbol: 'DX-Y.NYB',  label: 'US Dollar Index',    group: 'FX',              region: 'global' },
  eurusd: { symbol: 'EURUSD=X',  label: 'EUR/USD',            group: 'FX',              region: 'global' },
  usdjpy: { symbol: 'JPY=X',     label: 'USD/JPY',            group: 'FX',              region: 'global' },
  usdcnh: { symbol: 'CNH=X',     label: 'USD/CNH',            group: 'FX',              region: 'global' },
  brent:     { symbol: BRENT_NEAR.symbol, label: BRENT_NEAR.label, group: 'Commodities', region: 'global' },
  brentNext: { symbol: BRENT_NEXT.symbol, label: BRENT_NEXT.label, group: 'Commodities', region: 'global' },
  wti:    { symbol: 'CL=F',      label: 'WTI crude',          group: 'Commodities',     region: 'global' },
  gold:   { symbol: 'GC=F',      label: 'Gold',               group: 'Commodities',     region: 'global' },
  copper: { symbol: 'HG=F',      label: 'Copper',             group: 'Commodities',     region: 'global' },
  ust10y: { symbol: '^TNX',      label: '10Y US Treasury',    group: 'Bonds',           region: 'global', kind: 'yield' },
};

// Eastmoney bond yields. f1 is the decimal exponent, f2 the scaled value.
const EASTMONEY = {
  cgb10y: { secid: '171.CN10Y', label: '10Y China govt bond', group: 'Bonds', region: 'china', kind: 'yield' },
};

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

function message(err) {
  return String((err && err.message) || err);
}

// The same ceiling the curl transport's maxBuffer enforces.
const QUOTE_MAX_BYTES = 8 * 1024 * 1024;

function curlJson(url, ms) {
  const seconds = String(Math.max(5, Math.ceil(ms / 1000)));
  // -f so an HTTP error is reported as one. Without it curl exits 0 on a 404
  // and hands the error body to JSON.parse, so a delisted symbol surfaced as
  // "no price in response" instead of "HTTP 404".
  // "--" ends the option list, so the URL can never be read as a curl flag.
  const out = execFileSync('curl', ['-sS', '-f', '-m', seconds, '-H', 'User-Agent: Mozilla/5.0 (X11; Linux x86_64) daily-news-briefing', '--', url], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  return JSON.parse(out);
}

// The response's bytes, capped WHILE they are read, as scripts/fetch-page.mjs
// and fetch-feeds.mjs do. A declared content-length is only a claim and a
// chunked response makes none, so the running total is enforced as the stream
// arrives; the alternative buffered the whole body and measured it after, which
// is what the cap exists to prevent. Cancelling the reader and aborting the
// request tears the connection down, so the origin stops near the cap.
async function readBodyCapped(res, abort) {
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks = [];
    let length = 0;
    for (;;) {
      let step;
      try {
        step = await reader.read();
      } catch (err) {
        try { await reader.cancel(); } catch { /* the stream is already gone */ }
        throw err;
      }
      if (step.done) break;
      const value = step.value;
      if (!value) continue;
      length += value.byteLength;
      if (length > QUOTE_MAX_BYTES) {
        try { await reader.cancel(); } catch { /* the stream is already gone */ }
        if (abort) abort();
        const err = new Error('quote body exceeds the ' + QUOTE_MAX_BYTES + '-byte cap (stopped reading at '
          + length + ' bytes)');
        err.oversize = true;
        throw err;
      }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks, length);
  }
  if (typeof res.arrayBuffer === 'function') {
    // No stream handle, so the cap can only be a refusal after the fact.
    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.length > QUOTE_MAX_BYTES) {
      const err = new Error('quote body ' + buffer.length + ' bytes exceeds the ' + QUOTE_MAX_BYTES + '-byte cap');
      err.oversize = true;
      throw err;
    }
    return buffer;
  }
  throw new Error('response carried no readable body');
}

// Some hosts (for example push2.eastmoney.com) reject Node fetch with
// "other side closed" but accept curl, so every request falls back to curl
// before it is reported unavailable.
async function getJson(url, ms) {
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ms);
    try {
      const res = await fetch(url, {
        signal: ctl.signal,
        headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) daily-news-briefing' },
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      // The cheap refusal first: a declared length over the cap is answered without
      // reading a byte of the body. The cap is then enforced WHILE the body is
      // read (readBodyCapped), because a declared length is only a claim and a
      // chunked response makes none - as in fetch-feeds, this used to buffer
      // whatever the host sent and measure it afterwards. The measurement is the
      // body's BYTES, not its UTF-16 length: a multibyte body was under-counted.
      const declared = Number(res.headers.get('content-length'));
      if (Number.isFinite(declared) && declared > QUOTE_MAX_BYTES) {
        const err = new Error('quote body ' + declared + ' bytes exceeds the ' + QUOTE_MAX_BYTES + '-byte cap');
        err.oversize = true;
        throw err;
      }
      const buf = await readBodyCapped(res, () => ctl.abort());
      return JSON.parse(buf.toString('utf8'));
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    // The cap is a refusal, not a transport failure. curl would fetch the same
    // oversized body again, and its maxBuffer failure would be reported in place
    // of the refusal - so a refusal is surfaced as it is, as fetch-page.mjs does.
    if (err && err.oversize) throw err;
    try {
      return curlJson(url, ms);
    } catch (err2) {
      throw new Error('fetch: ' + message(err) + '; curl: ' + message(err2));
    }
  }
}

async function fromYahoo(id, def, ms) {
  // Carry the map's `kind` onto the row. It is what decides the basis-point
  // conversion below, so a consumer looking for yield rows can read the same
  // signal instead of inferring one from a non-null changeBp. Absent elsewhere.
  const base = { id, label: def.label, group: def.group, region: def.region, symbol: def.symbol, source: 'yahoo', kind: def.kind };
  const url = 'https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(def.symbol) + '?range=1d&interval=1d';
  try {
    const json = await getJson(url, ms);
    const result = json && json.chart && json.chart.result && json.chart.result[0];
    const meta = result && result.meta;
    if (!meta || typeof meta.regularMarketPrice !== 'number') throw new Error('no price in response');
    const asOf = meta.regularMarketTime ? new Date(meta.regularMarketTime * 1000).toISOString() : null;
    const pct = typeof meta.regularMarketChangePercent === 'number' ? meta.regularMarketChangePercent : null;
    // A yield moves in percentage points; express that move in basis points (1 point = 100 bp).
    let changeBp = null;
    if (def.kind === 'yield' && pct !== null && pct !== -100) {
      const previous = meta.regularMarketPrice / (1 + pct / 100);
      changeBp = Math.round((meta.regularMarketPrice - previous) * 100 * 100) / 100;
    }
    return Object.assign(base, {
      value: meta.regularMarketPrice,
      changePct: pct,
      changeBp,
      currency: meta.currency || null,
      asOf,
      status: 'ok',
    });
  } catch (err) {
    return Object.assign(base, { value: null, changePct: null, changeBp: null, currency: null, asOf: null, status: 'unavailable', reason: String((err && err.message) || err) });
  }
}

async function fromEastmoney(id, def, ms) {
  // Same tag as the Yahoo builder, so both bond rows are identifiable by kind.
  const base = { id, label: def.label, group: def.group, region: def.region, symbol: def.secid, source: 'eastmoney', kind: def.kind };
  // push2delay is reliable; push2.eastmoney.com rejects Node and intermittently drops curl.
  const url = 'https://push2delay.eastmoney.com/api/qt/ulist.np/get?secids=' + encodeURIComponent(def.secid) + '&fields=f1,f2,f3,f4,f12,f14';
  try {
    const json = await getJson(url, ms);
    const row = json && json.data && json.data.diff && json.data.diff[0];
    if (!row || typeof row.f2 !== 'number') throw new Error('no quote in response');
    const scale = typeof row.f1 === 'number' ? Math.pow(10, row.f1) : 10000;
    // f3 is the relative change scaled by 100; f4 is the absolute move scaled by f1.
    const changePct = typeof row.f3 === 'number' ? row.f3 / 100 : null;
    const changeBp = typeof row.f4 === 'number' ? Math.round((row.f4 / scale) * 100 * 100) / 100 : null;
    return Object.assign(base, {
      value: row.f2 / scale,
      changePct,
      changeBp,
      currency: 'CNY',
      asOf: new Date().toISOString(),
      asOfNote: 'value read at fetch time',
      status: 'ok',
    });
  } catch (err) {
    return Object.assign(base, { value: null, changePct: null, changeBp: null, currency: null, asOf: null, status: 'unavailable', reason: String((err && err.message) || err) });
  }
}

// The flags this collector accepts. Every other option is refused by name: an
// unknown flag used to be ignored, so `collect-markets --bogus` collected the
// whole default instrument set and exited 0, indistinguishable from the run the
// caller meant to ask for (D12).
const VALUE_FLAGS = ['--out', '--instruments', '--timeout'];

function refuseUnknownFlags(argv) {
  for (const a of argv) {
    if (VALUE_FLAGS.includes(a)) continue;
    if (a.startsWith('--')) {
      process.stderr.write('collect-markets: unknown option ' + a + '; the flags are '
        + '--out, --instruments and --timeout\n');
      process.exit(2);
    }
  }
}

/**
 * F-1, NARROWED BY F-3: a caller-supplied --out destination this tool cannot
 * write - a pipe, a socket or a directory - must never be written, while a
 * character device such as /dev/null is a legitimate destination. The
 * reg-test is statSync(), which FOLLOWS a symbolic link, so a link to a regular
 * file is still a regular file here, and a link to a FIFO is refused exactly
 * like the FIFO itself.
 *
 * writeFileSync() opens the path with O_WRONLY|O_CREAT|O_TRUNC, and open() on a
 * FIFO BLOCKS until a reader appears - for ever, for a leftover pipe at a
 * documented --out path. Measured before this fix: `--out FIFO` exited 124
 * under an external timeout with ZERO stderr, while the same invocation with a
 * regular --out exited 0 and wrote its payload. SKILL.md's Step 3 names --out
 * on this collector, so the documented route never returned and printed
 * nothing - the same availability class as N4, which closed the READ side. A
 * socket blocks in open() the same way, and a directory makes the write fail
 * with a message that does not say why. This is the WRITE half of the same
 * rule: a caller-supplied path must be a destination this tool can write - a
 * regular file, a character device, or absent.
 *
 * The test is statSync(), which FOLLOWS a symbolic link, so a link to a regular
 * file is still a regular file here and still works exactly as before, and a
 * link to a FIFO is refused exactly like the FIFO itself.
 *
 * A destination that does not exist yet is left alone: that is the ordinary
 * "create the target" route and writeFileSync owns its outcome.
 *
 * F-3 [the narrowing]. What this refuses is what can actually WEDGE or MISREPORT
 * the write, and nothing else:
 *
 *   - a FIFO and a socket block open() until a peer appears, so the tool never
 *     returns and prints nothing (the shape measured above);
 *   - a directory makes writeFileSync fail with EISDIR, a message that does not
 *     say the destination was never writable in the first place.
 *
 * A character device is NOT one of those, and the previous revision's blanket
 * "anything that is not a regular file" test was wrong about it: measured,
 * fs.writeFileSync('/dev/null', 'x') succeeds and returns immediately, and
 * /dev/stdout and /dev/zero behave the same way. Refusing /dev/null also made
 * the diagnostic FALSE - it claimed /dev/null "would block or misreport the
 * write" when it does neither - and broke the ordinary shell habit of pointing
 * --out at /dev/null to discard the payload. The refusal now names the shape it
 * refuses instead of claiming a cause it never measured.
 *
 * The same narrowing keeps /dev/stdout and the other descriptor paths writable:
 * statSync() resolves them through /proc/self/fd to whatever the caller's stdout
 * IS (a character device on a terminal, a PIPE under a redirect), and a write
 * there goes to an already-open descriptor rather than to a fresh open of a
 * named FIFO - so the shape a redirect presents is the caller's own pipe, not a
 * leftover pipe at the destination. Refusing on the resolved shape told every
 * pipeline run it could not write to its own stdout.
 *
 * F-4 [the trailing separator]. statSync('.../nope/') raises ENOENT - POSIX
 * resolves a trailing slash as "the directory this names", so the path is not
 * even a candidate entry - and the old guard then returned, leaving the raw
 * failure below: EISDIR "illegal operation on a directory" with exit 1 on
 * collect-markets. A path that ends in a separator does not name a file at all,
 * whatever it resolves to, so it is refused here like every other non-file
 * destination.
 */
function requireWritableOut(path) {
  let st;
  try {
    st = statSync(path);
  } catch (err) {
    // F-4: a trailing separator is not a file candidate. POSIX resolves
    // ".../nope/" to "the directory nope", statSync raises ENOENT for it even
    // when nothing exists there, and the raw writeFileSync that followed failed
    // with EISDIR "illegal operation on a directory" - exit 1 on collect-markets
    // and fetch-feeds at 45366de and 407052a, and no diagnostic naming the
    // destination. The rule this tool documents is "a regular file, or absent":
    // a path ending in a separator is never a regular file, so it is refused
    // here rather than left to the raw write. Any other ENOENT keeps the create
    // route unchanged.
    if (err && err.code === 'ENOENT' && !/[\\/]$/.test(path)) return;
    if (err && err.code === 'ENOENT') {
      process.stderr.write('collect-markets: cannot write ' + path + ': it ends in a path separator, so it names a directory'
        + ' rather than a file, and this tool writes a regular file (or stdout). Refusing to write it, nothing was'
        + ' written.\n');
      process.exit(2);
    }
    process.stderr.write('collect-markets: cannot write ' + path + ': it cannot be resolved to a file ('
      + String((err && err.message) || err) + '); refusing to write it, nothing was written.\n');
    process.exit(2);
  }
  // F-3: refuse the shapes that can wedge open() (a pipe, a socket) or fail with
  // EISDIR (a directory), and accept a character device such as /dev/null or
  // /dev/zero, which neither blocks nor misreports.
  //
  // /dev/stdout was the exception that proved the rule. It is a descriptor path,
  // not a fresh open of a caller-named file: statSync() resolves "/dev/stdout"
  // through /proc/self/fd to whatever the child's stdout IS - a character device
  // on a terminal (the measurement the mandate records: the payload printed),
  // and a PIPE when the caller redirected stdout, which is exactly how a test
  // harness and every pipeline run it. writeFileSync() on such a path writes to
  // the already-open descriptor and blocks only if the reader goes away - the
  // ordinary broken-pipe behaviour every writer has - so refusing it told a
  // pipeline run it could not write to its own stdout, and the diagnostic named
  // a SHAPE (a pipe/socket at that moment) that is not what the caller named.
  const isDescriptorPath = (p) => /^\/dev\/(?:stdout|stderr|stdin)$/.test(p) || /^\/dev\/fd\/\d+$/.test(p);
  const blocked = isDescriptorPath(path) ? null
    : st.isFIFO() ? 'a pipe (FIFO)'
      : st.isSocket() ? 'a socket'
        : st.isDirectory() ? 'a directory'
          : null;
  if (blocked) {
    process.stderr.write('collect-markets: cannot write ' + path + ': it is ' + blocked + '; a FIFO and a socket block'
      + ' open() until a peer appears, and a directory fails the write with EISDIR - writeFileSync cannot put a'
      + ' regular file there; refusing to write it, nothing was written.\n');
    process.exit(2);
  }
}



async function main() {
  refuseUnknownFlags(process.argv.slice(2));
  const ms = Number(arg('--timeout', '20000'));
  const out = arg('--out', '');
  const selected = arg('--instruments', '').split(',').map((s) => s.trim()).filter(Boolean);
  const ids = selected.length ? selected : Object.keys(YAHOO).concat(Object.keys(EASTMONEY));
  // An unknown id used to vanish: zero rows and exit 0, indistinguishable from
  // a market that simply had no quotes. Name every id that matched nothing.
  const unknown = ids.filter((id) => !YAHOO[id] && !EASTMONEY[id]);
  if (unknown.length) {
    process.stderr.write('collect-markets: unknown instrument id' + (unknown.length === 1 ? '' : 's') + ': ' + unknown.join(', ') + '\n');
  }
  const tasks = [];
  for (const id of ids) {
    if (YAHOO[id]) tasks.push(fromYahoo(id, YAHOO[id], ms));
    else if (EASTMONEY[id]) tasks.push(fromEastmoney(id, EASTMONEY[id], ms));
  }
  // Nothing usable was asked for: a usage error, and no output file to mistake
  // for a successful empty run.
  if (!tasks.length) {
    process.stderr.write('collect-markets: no known instrument requested; nothing to collect\n');
    process.exit(2);
  }
  const instruments = await Promise.all(tasks);
  // "Nothing collected at all" - every instrument answered unavailable - is an
  // outage, not an empty market: the run must disclose it as a lost source
  // rather than print a snapshot with no rows. SKILL.md already promises this
  // of both collectors.
  const unavailable = instruments.filter((i) => i.status !== 'ok').length;
  if (unavailable === instruments.length) {
    process.stderr.write('collect-markets: every requested instrument (' + instruments.length
      + ') is unavailable; this is an outage, not an empty market\n');
    process.exitCode = 1;
  }
  const payload = {
    generatedAt: new Date().toISOString(),
    timezone: 'Asia/Shanghai',
    ok: instruments.filter((i) => i.status === 'ok').length,
    unavailable,
    instruments,
  };
  const text = JSON.stringify(payload, null, 2);
  // Local state, not a deliverable: an explicit mode instead of the umask.
  // F-1: the file-type test comes first, so a FIFO at --out is refused with a
  // diagnostic instead of blocking open() for ever with no output at all.
  if (out) {
    requireWritableOut(out);
    writeFileSync(out, text + '\n', { mode: 0o600 });
  }
  else process.stdout.write(text + '\n');
}

main().catch((err) => {
  process.stderr.write('collect-markets: ' + String((err && err.message) || err) + '\n');
  process.exit(1);
});
