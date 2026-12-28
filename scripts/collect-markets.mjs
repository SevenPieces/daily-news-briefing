#!/usr/bin/env node
// Keyless market snapshot collector for the daily-news-briefing skill.
// Zero dependencies. Usage:
//   node collect-markets.mjs [--out FILE] [--instruments a,b,c] [--timeout MS]
// Prints JSON: { generatedAt, timezone, instruments: [...] }

import { closeSync, constants as fsConstants, fstatSync, openSync, statSync, writeFileSync } from 'node:fs';
import { sanitizeMarketChange } from './lib/markets.mjs';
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
    // F32 (2026-12-17 finding 1): a source can return a bad previous-close
    // field; reject the bad tick rather than pass it into the deliverable.
    const change = sanitizeMarketChange({
      kind: def.kind, value: meta.regularMarketPrice, changePct: pct, changeBp,
    });
    const row = Object.assign(base, {
      value: meta.regularMarketPrice,
      changePct: change.changePct,
      changeBp: change.changeBp,
      currency: meta.currency || null,
      asOf,
      status: 'ok',
    });
    if (change.changeRejected) {
      row.changeRejected = true;
      row.changeRejectedReason = change.changeRejectedReason;
    }
    return row;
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
    const value = row.f2 / scale;
    const change = sanitizeMarketChange({ kind: 'yield', value, changePct, changeBp });
    const out = Object.assign(base, {
      value,
      changePct: change.changePct,
      changeBp: change.changeBp,
      currency: 'CNY',
      asOf: new Date().toISOString(),
      asOfNote: 'value read at fetch time',
      status: 'ok',
    });
    if (change.changeRejected) {
      out.changeRejected = true;
      out.changeRejectedReason = change.changeRejectedReason;
    }
    return out;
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
 * F-1 (audit of every write site), narrowed by F-3 and hardened by F-6 (fix
 * round 4): a caller-supplied --out destination this tool cannot write - a pipe,
 * a socket or a directory - must never be written, while a character device such
 * as /dev/null is a legitimate destination.
 *
 * THE CLASSIFICATION IS THE OPEN. This guard opens the destination itself with
 * O_WRONLY|O_CREAT|O_TRUNC|O_NONBLOCK and classifies the DESCRIPTOR it gets back,
 * so there is no stat-then-open window for a FIFO to be swapped into and no
 * blocking open() for it to wedge. The caller writes through that same
 * descriptor. ENXIO is the non-blocking open's "this target would block" answer
 * (a POSIX FIFO with no reader), refused with the FIFO diagnostic.
 *
 * WHY THIS EXISTS: writeFileSync() opens the path with O_WRONLY|O_CREAT|O_TRUNC,
 * and open() on a FIFO BLOCKS until a reader appears - for ever, for a leftover
 * pipe at a documented --out path. Measured before the F-1 fix: `--out FIFO`
 * exited 124 under an external timeout with ZERO stderr, while the same
 * invocation with a regular --out exited 0 and wrote its payload. SKILL.md's
 * Step 3 names --out on this collector, so the documented route never returned
 * and printed nothing. A socket blocks the same way, and a directory fails with
 * EISDIR, a message that does not name the destination's real defect.
 *
 * A character device is NOT one of those: measured, fs.writeFileSync('/dev/null',
 * 'x') succeeds and returns immediately, and /dev/zero and /dev/stdout behave the
 * same way, so refusing them would be a diagnostic that lies about what it
 * refused. The refusal names the shape it refuses.
 *
 * A descriptor path (/dev/stdout, /dev/fd/N, /proc/self/fd/N) is classified by
 * what it RESOLVES TO, exactly like any other path (F-4/F-5, fix round 4): one
 * that resolves to a directory is refused as a directory and one that resolves to
 * a FIFO is refused as a FIFO, whichever spelling reached it. The only thing the
 * spelling buys is narrow AND MEASURED: when such a path cannot be OPENED for
 * writing at all (ENXIO on a socketpair, which is what a captured stdout is on
 * this host), the caller's own transport owns the failure and the write reports
 * it, rather than this guard telling a pipeline run it cannot write to its own
 * stdout. The shapes ARE distinguishable by statSync (MEASURED: a FIFO
 * descriptor reports isFIFO() true and isSocket() false, a captured-stdout
 * socketpair the reverse), so only the readerless-FIFO case is refused (F-21-3)
 * and the socket exemption is not a guess.
 *
 * F-4 [the trailing separator]. POSIX resolves ".../nope/" as "the directory
 * nope", so the open answers EISDIR - a message that does not name what the
 * caller got wrong. A path ending in a separator never names a file, so it is
 * refused here with its own diagnostic.
 */
/**
 * F-4/F-5 (fix round 4): a path that NAMES a descriptor rather than a file -
 * /dev/stdout and /dev/stderr, and the /dev/fd/N and /proc/self/fd/N spellings
 * the kernel uses for the same thing. The list is used for ONE decision only:
 * when such a path cannot be opened for writing at all (ENXIO on a socketpair),
 * the caller's own transport owns the failure and this guard does not refuse it.
 * Every other verdict is taken from what the descriptor RESOLVES to, so the
 * spellings cannot disagree.
 */
const descriptorPath = (p) => /^\/dev\/(?:stdout|stderr|stdin)$/.test(p) || /^\/dev\/fd\/\d+$/.test(p) || /^\/proc\/self\/fd\/\d+$/.test(p);

/**
 * F-21-3 (fix round 5): statSync() of a path, or null when it cannot be
 * resolved. Used ONLY in the ENXIO branch, to ask whether a descriptor path
 * that could not be opened for writing RESOLVES to a FIFO - the one shape whose
 * fallback open() would block rather than report. statSync() follows the
 * /dev/fd/N and /proc/self/fd/N links to the target, which is what makes those
 * spellings agree. A captured stdout on this host is a libuv socketpair, which
 * is a SOCKET here and never a FIFO, so the captured-stdout exemption stands.
 */
function statSyncOrNull(path) {
  try {
    return statSync(path);
  } catch {
    return null;
  }
}

function requireWritableOut(path) {
  // F-6 (fix round 4): THE DESTINATION IS OPENED NON-BLOCKING, and that open IS
  // the classification. The previous revision stat'ed the path, decided, and let
  // writeFileSync open it again - a stat-then-open TOCTOU, and a FIFO swapped
  // over the target between the two wedges open() exactly as the original F-1
  // did (measured with a hardlink swapper: exit 124, twice, at different
  // attempts). O_NONBLOCK closes that by construction: the check and the open
  // are the same syscall, so there is no window between them, and open() on a
  // FIFO or a socket returns at once instead of blocking for ever. ENXIO is the
  // "this target would block" answer - a POSIX FIFO with no reader is exactly
  // that - and it is refused with the same diagnostic as a classified FIFO,
  // never left to a later open(). The file descriptor this returns is the one
  // the caller WRITES through, so the destination cannot change under the write
  // either.
  //
  // The classification is on what the path RESOLVES TO, not on how it is
  // spelled (F-4/F-5, fix round 4). /dev/fd/N, /proc/self/fd/N and /dev/stdout
  // are the same descriptor under different names, and they must get the same
  // verdict:
  //
  //   * a descriptor that resolves to a regular file or to a non-blocking
  //     character device is accepted (/dev/stdout under a redirect to a file,
  //     /dev/null, /dev/zero);
  //   * one that resolves to a directory is refused with the DIRECTORY
  //     diagnostic, exactly like naming the directory itself;
  //   * one that resolves to a FIFO gets the FIFO answer - refused, not
  //     written. A caller who wants to funnel this output into a pipe should use
  //     the shell redirect ("... --out file | ..." will not do it; redirect the
  //     tool's stdout, or write to a file) instead of naming a descriptor: a
  //     fresh open of a descriptor that resolves to a pipe is the same wedge as
  //     a fresh open of the FIFO itself, which is what the F-1 rule refuses.
  //
  // ONE exemption remains, and it is NARROWER than the old spelling whitelist:
  // a DESCRIPTOR PATH whose non-blocking open fails with ENXIO AND whose target
  // is not a FIFO. On this host a captured stdout is a libuv socketpair, and
  // opening /dev/stdout for writing there fails with ENXIO before any of this
  // tool's code writes - measured, and the same at every previous revision.
  // The shapes ARE distinguishable: MEASURED, statSync() on such a descriptor
  // reports isSocket() true and isFIFO() false for the captured stdout, and the
  // reverse for a readerless FIFO. F-21-3 (fix round 5) therefore refuses the
  // FIFO from this branch with its own diagnostic and leaves only the socket to
  // the caller's own transport - refusing a socket would tell a pipeline run it
  // cannot write to its own stdout, which is the F-3 finding this guard exists
  // to prevent. Every other path, descriptor or not, is classified by what it
  // resolves to.
  let fd;
  try {
    // O_CREAT|O_TRUNC is exactly what writeFileSync() would use, so the file the
    // caller writes through is the file it would have opened - the tool's output
    // bytes are unchanged, only the open is guarded and non-blocking.
    fd = openSync(path, fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_TRUNC | fsConstants.O_NONBLOCK, 0o600);
  } catch (err) {
    // F-4: a trailing separator first, because POSIX resolves ".../nope/" as
    // "the directory nope" and the open answers EISDIR - a message that does not
    // name what the caller got wrong. The path never names a file.
    if (/[\\/]$/.test(path)) {
      process.stderr.write('collect-markets: cannot write ' + path + ': it ends in a path separator, so it names a directory'
        + ' rather than a file, and this tool writes a regular file (or stdout). Refusing to write it, nothing was'
        + ' written.\n');
      process.exit(2);
    }
    // ENXIO on a descriptor path: the caller's own descriptor cannot be opened
    // for writing (a socketpair). Leave it to the write, which reports it.
    // F-21-3 (fix round 5): a descriptor path whose non-blocking open answers
    // ENXIO is classified by what it RESOLVES TO before the exemption is
    // granted, so a FIFO with no reader - the shape whose fallback open()
    // would block for ever - is refused here instead of being handed to a
    // later writeFileSync(). MEASURED at 7297425: /proc/self/fd/3 on a
    // readerless FIFO exited 2 with the FIFO diagnostic; at 6cf414a the
    // exemption swallowed it and all three tools hung (killed at 4 s, zero
    // stderr).
    const shaped = err && err.code === 'ENXIO' ? statSyncOrNull(path) : null;
    if (shaped !== null && shaped.isFIFO()) {
      process.stderr.write('collect-markets: cannot write ' + path + ': it is a pipe (FIFO): a FIFO opens'
        + ' non-blocking as ENXIO, which is this tool\'s "this target would block" answer, and a FIFO with no'
        + ' reader would block the write for ever; refusing to write it, nothing was written.\n');
      process.exit(2);
    }
    // Every other ENXIO on a descriptor path is still left to the caller's own
    // transport: a captured stdout is a socketpair here, opening it fails with
    // ENXIO before this tool writes, and refusing it would tell a pipeline run
    // it cannot write to its own stdout (F-3). That is the ONE remaining
    // exemption, and it no longer covers a FIFO.
    if (err && err.code === 'ENXIO' && descriptorPath(path)) return undefined;
    // ENXIO everywhere else is the non-blocking open's "this target would block"
    // answer: a FIFO with no reader.
    if (err && err.code === 'ENXIO') {
      process.stderr.write('collect-markets: cannot write ' + path + ': it is a pipe (FIFO): a FIFO opens'
        + ' non-blocking as ENXIO, which is this tool\'s "this target would block" answer, and a FIFO with no reader'
        + ' would block the write for ever; refusing to write it, nothing was written.\n');
      process.exit(2);
    }
    if (err && err.code === 'EISDIR') {
      process.stderr.write('collect-markets: cannot write ' + path + ': it is a directory; a directory fails the'
        + ' write with EISDIR - writeFileSync cannot put a regular file there; refusing to write it, nothing was'
        + ' written.\n');
      process.exit(2);
    }
    // Any other open() failure keeps the previous diagnostics: a path that
    // cannot be resolved is named with its cause, and a genuinely absent target
    // keeps the ordinary create route.
    if (err && err.code === 'ENOENT') return undefined;
    process.stderr.write('collect-markets: cannot write ' + path + ': it cannot be resolved to a file ('
      + String((err && err.message) || err) + '); refusing to write it, nothing was written.\n');
    process.exit(2);
  }
  // The open SUCCEEDED, so the destination is classified on the DESCRIPTOR
  // itself and not on the spelling that reached it: /dev/fd/N, /proc/self/fd/N
  // and /dev/stdout agree because they are classified as what they resolve to.
  // A FIFO and a socket are refused here - open() returned rather than blocked;
  // a directory never reaches this point (EISDIR above). Everything else, a
  // regular file and a character device, is writable and is left to the caller.
  let blocked = null;
  try {
    const st = fstatSync(fd);
    blocked = st.isFIFO() ? 'a pipe (FIFO)'
      : st.isSocket() ? 'a socket'
        : st.isDirectory() ? 'a directory'
          : null;
  } catch {
    blocked = null; // a descriptor this process holds and cannot fstat is not a wedge
  }
  if (blocked) {
    try { closeSync(fd); } catch { /* nothing to close */ }
    process.stderr.write('collect-markets: cannot write ' + path + ': it is ' + blocked + '; a FIFO and a socket block'
      + ' open() until a peer appears, and a directory fails the write with EISDIR - writeFileSync cannot put a'
      + ' regular file there; refusing to write it, nothing was written.\n');
    process.exit(2);
  }
  return fd;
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
    // F-6 (fix round 4): the guard OPENED the destination non-blocking and
    // returns the descriptor; the payload is written through that SAME
    // descriptor, so no second open() can be swapped for a FIFO between the
    // check and the write. The bytes and the explicit 0600 mode are unchanged.
    const fd = requireWritableOut(out);
    if (fd !== undefined) {
      try {
        // F-21-2 (fix round 5): writeFileSync on the descriptor LOOPS until the
        // whole buffer is written and THROWS on a short write (EFBIG, ENOSPC),
        // where a bare writeSync returns the partial count and does not throw.
        writeFileSync(fd, text + '\n');
      } finally {
        closeSync(fd);
      }
    } else {
      // R5 [RESIDUAL, measured - NOT closed by construction]. This fallback is
      // reached only when the guard returned undefined (its ENOENT branch, and
      // no named target was created above). Its writeFileSync open is FRESH, so
      // a FIFO relinked into the momentarily absent name between the guard's
      // failed open and this one can still block: MEASURED at 6cf414a as 2/50
      // wedges and at 7297425 as 1/60 - statistically the same, so it is
      // pre-existing, not introduced by any guard. It is accepted rather than
      // closed because the alternative measured worse (see the F-6 residual).
      writeFileSync(out, text + '\n', { mode: 0o600 });
    }
  }
  else process.stdout.write(text + '\n');
}

main().catch((err) => {
  process.stderr.write('collect-markets: ' + String((err && err.message) || err) + '\n');
  process.exit(1);
});
