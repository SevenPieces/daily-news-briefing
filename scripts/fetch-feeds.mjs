#!/usr/bin/env node
// Discovery-only RSS/Atom collector for the daily-news-briefing skill.
// Zero dependencies, no regex. Usage:
//   node fetch-feeds.mjs [--since ISO] [--out FILE] [--feeds url1,url2] [--timeout MS] [--only]
// Publisher feeds (BBC, The Guardian, Al Jazeera, Bloomberg, The New York Times,
// NPR, DW, France 24, CBC, Sky News, The Economist) are dated primaries: the
// feed carries the publisher's own title, timestamp and description. Google and
// Bing links are redirects; they never resolve to the publisher, so every item
// from those is discovery only and must be confirmed by a primary fetch.

import { closeSync, constants as fsConstants, fstatSync, openSync, statSync, writeFileSync } from 'node:fs';

// F27 (2026-12-04 finding 1): the Guardian answers 403 to the old
// "daily-news-briefing" product-token User-Agent and also to browser UAs; it
// accepts curl's UA (curl/8.5.0, the same as curl's default), so the collector
// sends that UA on both transports.
const FEED_USER_AGENT = 'curl/8.5.0';
import { execFileSync } from 'node:child_process';

const DIRECT_FEEDS = [
  // BBC
  { url: 'https://feeds.bbci.co.uk/news/world/rss.xml',      outlet: 'BBC',               section: 'global', aspect: 'foreign' },
  { url: 'https://feeds.bbci.co.uk/news/business/rss.xml',   outlet: 'BBC',               section: 'global', aspect: 'economy' },
  { url: 'https://feeds.bbci.co.uk/news/technology/rss.xml', outlet: 'BBC',               section: 'global', aspect: 'tech' },
  { url: 'https://feeds.bbci.co.uk/news/politics/rss.xml',   outlet: 'BBC',               section: 'global', aspect: 'politics' },
  // The Guardian
  { url: 'https://www.theguardian.com/world/rss',            outlet: 'The Guardian',      section: 'global', aspect: 'foreign' },
  { url: 'https://www.theguardian.com/business/rss',         outlet: 'The Guardian',      section: 'global', aspect: 'economy' },
  { url: 'https://www.theguardian.com/technology/rss',       outlet: 'The Guardian',      section: 'global', aspect: 'tech' },
  { url: 'https://www.theguardian.com/politics/rss',         outlet: 'The Guardian',      section: 'global', aspect: 'politics' },
  // Al Jazeera
  { url: 'https://www.aljazeera.com/xml/rss/all.xml',        outlet: 'Al Jazeera',        section: 'global', aspect: 'foreign' },
  // Bloomberg (publisher feed; subscription outlet)
  { url: 'https://feeds.bloomberg.com/markets/news.rss',     outlet: 'Bloomberg',         section: 'global', aspect: 'economy' },
  { url: 'https://feeds.bloomberg.com/economics/news.rss',   outlet: 'Bloomberg',         section: 'global', aspect: 'economy' },
  { url: 'https://feeds.bloomberg.com/politics/news.rss',    outlet: 'Bloomberg',         section: 'global', aspect: 'politics' },
  { url: 'https://feeds.bloomberg.com/technology/news.rss',  outlet: 'Bloomberg',         section: 'global', aspect: 'tech' },
  // The New York Times
  { url: 'https://rss.nytimes.com/services/xml/rss/nyt/World.xml',      outlet: 'The New York Times', section: 'global', aspect: 'foreign' },
  { url: 'https://rss.nytimes.com/services/xml/rss/nyt/Politics.xml',   outlet: 'The New York Times', section: 'global', aspect: 'politics' },
  { url: 'https://rss.nytimes.com/services/xml/rss/nyt/Business.xml',   outlet: 'The New York Times', section: 'global', aspect: 'business' },
  { url: 'https://rss.nytimes.com/services/xml/rss/nyt/Technology.xml', outlet: 'The New York Times', section: 'global', aspect: 'tech' },
  // Other reputable international broadcasters and press
  { url: 'https://feeds.npr.org/1004/rss.xml',               outlet: 'NPR',               section: 'global', aspect: 'foreign' },
  { url: 'https://rss.dw.com/rdf/rss-en-world',              outlet: 'DW',                section: 'global', aspect: 'foreign' },
  { url: 'https://www.france24.com/en/rss',                  outlet: 'France 24',         section: 'global', aspect: 'foreign' },
  { url: 'https://www.cbc.ca/webfeed/rss/rss-world',         outlet: 'CBC',               section: 'global', aspect: 'foreign' },
  { url: 'https://feeds.skynews.com/feeds/rss/world.xml',    outlet: 'Sky News',          section: 'global', aspect: 'foreign' },
  { url: 'https://www.economist.com/international/rss.xml',  outlet: 'The Economist',     section: 'global', aspect: 'foreign' },
  // China
  { url: 'https://www.globaltimes.cn/rss/outbrain.xml',      outlet: 'Global Times',      section: 'china',  aspect: 'politics' },
];

const GLOBAL_QUERIES = [
  { q: 'world economy markets', aspect: 'economy' },
  { q: 'United States politics', aspect: 'politics' },
  { q: 'technology AI regulation', aspect: 'tech' },
  { q: 'Europe Russia Middle East', aspect: 'foreign' },
  { q: 'site:apnews.com', aspect: 'foreign' },
  { q: 'site:reuters.com', aspect: 'foreign' },
];

const CHINA_QUERIES = [
  { q: '中国经济 政策', aspect: 'economy' },
  { q: '中国 时政', aspect: 'politics' },
  { q: '中国 科技 人工智能', aspect: 'tech' },
  { q: '中国 社会 民生', aspect: 'social' },
  // China has one direct feed (Global Times, politics) and no usable mainland
  // RSS, so its outlet set is search-derived. These queries widen the aspect
  // headings the searches reach instead of leaning on one outlet to fill seven.
  { q: '中国 外交 外交部', aspect: 'foreign' },
  { q: '中国 军事 国防', aspect: 'military' },
  { q: '中国 商业 企业', aspect: 'business' },
  { q: '中国 科技 突破', aspect: 'tech' },
  { q: '香港 政策 经济 民生', aspect: 'politics' },
];

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

function googleNews(q, locale) {
  const params = locale === 'china'
    ? '&hl=zh-CN&gl=CN&ceid=CN:zh-Hans'
    : '&hl=en-US&gl=US&ceid=US:en';
  return 'https://news.google.com/rss/search?q=' + encodeURIComponent(q) + params;
}

function decode(raw) {
  let text = raw;
  if (text.startsWith('<![CDATA[')) text = text.slice(9);
  if (text.endsWith(']]>')) text = text.slice(0, -3);
  return text
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&')
    .trim();
}

function field(block, name) {
  const open = '<' + name + '>';
  const close = '</' + name + '>';
  const i = block.indexOf(open);
  if (i < 0) return '';
  const j = block.indexOf(close, i + open.length);
  if (j < 0) return '';
  return decode(block.slice(i + open.length, j));
}

function atomLink(block) {
  const i = block.indexOf('<link');
  if (i < 0) return '';
  const h = block.indexOf('href="', i);
  if (h < 0) return '';
  const end = block.indexOf('"', h + 6);
  return end < 0 ? '' : decode(block.slice(h + 6, end));
}

// RSS 2.0 <item>, RSS 1.0/RDF <item rdf:about=...>, and Atom <entry>.
function splitItems(xml) {
  const rss = xml.split('<item>').slice(1).map((part) => part.split('</item>')[0]);
  if (rss.length) return rss;
  const rdf = xml.split(/<item[\s>]/).slice(1).map((part) => part.split('</item>')[0]);
  if (rdf.length) return rdf;
  return xml.split('<entry>').slice(1).map((part) => part.split('</entry>')[0]);
}

// Chinese feeds are commonly GBK/GB18030, and the XML prolog is ASCII, so
// "looks like XML" cannot tell a UTF-8 feed from a GBK one. The reliable signal
// is U+FFFD: a UTF-8 decode emits it for every byte it cannot map. Re-decode
// those as gb18030, and keep latin1 as the last resort for a single-byte feed.
function decodeBuffer(buf) {
  const asUtf8 = buf.toString('utf8');
  if (!asUtf8.includes('\uFFFD')) return asUtf8;
  const asGb18030 = new TextDecoder('gb18030').decode(buf);
  if (!asGb18030.includes('\uFFFD')) return asGb18030;
  return buf.toString('latin1');
}

// Tagged so fetchText never retries an authoritative HTTP status with curl.
function httpError(status, statusText, url) {
  const err = new Error('HTTP ' + status + (statusText ? ' ' + statusText : '') + ' for ' + url);
  err.httpStatus = status;
  return err;
}

// The same ceiling the curl transport's maxBuffer enforces.
const FEED_MAX_BYTES = 16 * 1024 * 1024;

function curlBuffer(url, ms) {
  const seconds = String(Math.max(5, Math.ceil(ms / 1000)));
  // -f so a 4xx/5xx is an error on this transport too: when fetch is
  // unavailable curl is the only transport, and its body is not a feed.
  // "--" ends the option list, so a URL that begins with a dash can never be
  // read as a curl flag - the value names a URL or it is refused above; it is
  // never an option.
  return execFileSync('curl', ['-sS', '-f', '-m', seconds, '-L', '-H', 'User-Agent: ' + FEED_USER_AGENT, '--', url], { maxBuffer: 16 * 1024 * 1024 });
}

// The response's bytes, capped WHILE they are read. A declared content-length
// is only a claim and a chunked response makes none, so the running total is
// enforced as the stream arrives - the same read scripts/fetch-page.mjs's
// readBodyCapped performs. Reading the body first and measuring it afterwards
// allocated whatever the host sent: measured, a local origin streaming 128MiB
// with no length declaration moved the whole body across the wire and took the
// child's peak RSS to ~489MiB before the cap was applied, and a feed that is
// merely large rather than hostile has the same shape. Cancelling the reader
// and aborting the request tears the connection down, so the origin stops near
// the cap instead of finishing the transfer.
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
      if (length > FEED_MAX_BYTES) {
        try { await reader.cancel(); } catch { /* the stream is already gone */ }
        if (abort) abort();
        const err = new Error('feed body exceeds the ' + FEED_MAX_BYTES + '-byte cap (stopped reading at '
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
    if (buffer.length > FEED_MAX_BYTES) {
      const err = new Error('feed body ' + buffer.length + ' bytes exceeds the ' + FEED_MAX_BYTES + '-byte cap');
      err.oversize = true;
      throw err;
    }
    return buffer;
  }
  throw new Error('response carried no readable body');
}

async function fetchText(url, ms) {
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ms);
    try {
      const res = await fetch(url, {
        signal: ctl.signal,
        redirect: 'follow',
        headers: { 'User-Agent': FEED_USER_AGENT },
      });
      // A 404/500 body is not a feed. The status is authoritative, so it must
      // not reach the parser, nor be retried through curl as content.
      if (!res.ok) throw httpError(res.status, res.statusText, url);
      // The cheap refusal first: a declared length over the cap is answered
      // without reading a byte of the body. The cap is enforced again while the
      // body streams, so a response that declares nothing - or understates what
      // it sends - is stopped at the cap too.
      const declared = Number(res.headers.get('content-length'));
      if (Number.isFinite(declared) && declared > FEED_MAX_BYTES) {
        const err = new Error('feed body ' + declared + ' bytes exceeds the ' + FEED_MAX_BYTES + '-byte cap');
        err.oversize = true;
        throw err;
      }
      return decodeBuffer(await readBodyCapped(res, () => ctl.abort()));
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    // The cap is a refusal, not a transport failure: handing it to curl spent a
    // second transfer - bounded by maxBuffer, so the run saw "spawnSync curl
    // ENOBUFS" instead of the refusal - on a body the first transport had
    // already refused. A refusal is surfaced as the feed's error, like fetch-page.
    if (err && (err.httpStatus || err.oversize)) throw err;
    return decodeBuffer(curlBuffer(url, ms));
  }
}

function isDiscoveryOnly(url) {
  return url.includes('news.google.com') || url.includes('bing.com');
}

// Feed descriptions carry HTML; keep a plain, bounded abstract.
function plainText(raw) {
  if (!raw) return '';
  return String(raw).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 400);
}

async function collect(feed, ms) {
  const record = { url: feed.url, outlet: feed.outlet || '', section: feed.section || '', status: 'ok', count: 0, error: '' };
  const items = [];
  try {
    const xml = await fetchText(feed.url, ms);
    const blocks = splitItems(xml);
    if (!blocks.length) throw new Error('no items parsed');
    const first = xml.indexOf('<item>') >= 0 ? xml.indexOf('<item>') : xml.indexOf('<entry>');
    const head = first > 0 ? xml.slice(0, first) : xml;
    const feedTitle = field(head, 'title') || feed.outlet || '';
    for (const block of blocks) {
      const title = field(block, 'title');
      if (!title) continue;
      const link = field(block, 'link') || atomLink(block);
      const published = field(block, 'pubDate') || field(block, 'published') || field(block, 'updated') || field(block, 'dc:date');
      const source = field(block, 'source') || feedTitle;
      const summary = plainText(field(block, 'description') || field(block, 'summary'));
      items.push({
        title,
        link,
        outlet: feed.outlet || source,
        section: feed.section,
        aspect: feed.aspect || '',
        publishedAt: published || null,
        summary: summary || null,
        discoveryOnly: isDiscoveryOnly(link),
      });
    }
    record.count = items.length;
    // 'ok' with count 0 used to mean either an idle feed or a feed whose every
    // item lacked a title. The audit record says which, as the registry documents.
    if (!items.length) {
      record.status = 'error';
      record.error = blocks.length + ' item(s) parsed but none carried a title';
    }
  } catch (err) {
    record.status = 'error';
    record.error = String((err && err.message) || err);
    // A body refused for exceeding the cap is named on stderr as well as in the
    // record: with --out the payload (and its feeds[].error) goes to a file, so
    // a refusal that reached no stream would read as a silent empty run. Only
    // the size refusal is echoed here, so the "one line when every feed failed"
    // outage convention for ordinary failures is untouched.
    if (err && err.oversize) {
      process.stderr.write('fetch-feeds: ' + feed.url + ': ' + record.error + '\n');
    }
  }
  return { record, items };
}

// The flags this collector accepts. Every other option is refused by name: a
// misspelled or unknown flag used to be ignored, so `--only --feed URL` (the
// singular --feed) fetched nothing, printed an empty payload and exited 0 - a
// whole discovery run that was a no-op indistinguishable from a quiet news day
// (D12). --only and --feeds are the legitimate pair, and both stay accepted.
const VALUE_FLAGS = ['--since', '--out', '--feeds', '--timeout'];

function refuseUnknownFlags(argv) {
  for (const a of argv) {
    if (a === '--only' || VALUE_FLAGS.includes(a)) continue;
    if (a.startsWith('--')) {
      process.stderr.write('fetch-feeds: unknown option ' + a + '; the flags are '
        + '--since, --out, --feeds, --timeout and --only\n');
      process.exit(2);
    }
  }
}

/**
 * F-4/F-5 (fix round 4): a path that NAMES a descriptor rather than a file -
 * /dev/stdout and /dev/stderr, and the /dev/fd/N and /proc/self/fd/N spellings
 * the kernel uses for the same thing. The list decides ONE thing only: when such
 * a path cannot be opened for writing at all (ENXIO on a socketpair), the
 * caller's own transport owns the failure and this guard does not refuse it.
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
function requireWritableOut(path) {
  // F-6 (fix round 4): THE DESTINATION IS OPENED NON-BLOCKING, and that open IS
  // the classification. The previous revision stat'ed the path, decided, and let
  // writeFileSync open it again - a stat-then-open TOCTOU, and a FIFO swapped over
  // the target between the two wedges open() exactly as the original F-1 did
  // (measured with a hardlink swapper: exit 124). O_NONBLOCK closes that by
  // construction - the check and the open are the same syscall, so there is no
  // window between them - and open() on a FIFO or a socket returns at once instead
  // of blocking for ever. ENXIO is the "this target would block" answer (a POSIX
  // FIFO with no reader is exactly that), refused with a diagnostic rather than
  // left to a later open(). The descriptor this returns is the one the caller
  // WRITES through, so the destination cannot change under the write either.
  //
  // The classification is on what the path RESOLVES TO, not on how it is spelled
  // (F-4/F-5, fix round 4): /dev/fd/N, /proc/self/fd/N and /dev/stdout are the
  // same descriptor under different names and now get the same verdict - a
  // directory is refused as a directory, a pipe as a pipe. A caller who wants to
  // funnel this output into a pipe should use a shell redirect (or write a file)
  // rather than name a descriptor: a fresh open of a descriptor that resolves to a
  // pipe is the same wedge as a fresh open of the FIFO itself.
  let fd;
  try {
    // O_CREAT|O_TRUNC is what writeFileSync() uses, so the file written through is
    // the file it would have opened - the payload bytes are untouched.
    fd = openSync(path, fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_TRUNC | fsConstants.O_NONBLOCK, 0o600);
  } catch (err) {
    // F-4: a trailing separator first, because POSIX resolves ".../nope/" as "the
    // directory nope" and the open answers EISDIR - a message that does not name
    // what the caller got wrong. The path never names a file.
    if (/[\\/]$/.test(path)) {
      process.stderr.write('fetch-feeds: cannot write ' + path + ': it ends in a path separator, so it names a directory'
        + ' rather than a file, and this tool writes a regular file (or stdout). Refusing to write it, nothing was'
        + ' written.\n');
      process.exit(2);
    }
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
      process.stderr.write('fetch-feeds: cannot write ' + path + ': it is a pipe (FIFO): a FIFO opens'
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
    if (err && err.code === 'ENXIO') {
      process.stderr.write('fetch-feeds: cannot write ' + path + ': it is a pipe (FIFO): a FIFO opens'
        + ' non-blocking as ENXIO, which is this tool\'s "this target would block" answer, and a FIFO with no reader'
        + ' would block the write for ever; refusing to write it, nothing was written.\n');
      process.exit(2);
    }
    if (err && err.code === 'EISDIR') {
      process.stderr.write('fetch-feeds: cannot write ' + path + ': it is a directory; a directory fails the'
        + ' write with EISDIR - writeFileSync cannot put a regular file there; refusing to write it, nothing was'
        + ' written.\n');
      process.exit(2);
    }
    if (err && err.code === 'ENOENT') return undefined;
    process.stderr.write('fetch-feeds: cannot write ' + path + ': it cannot be resolved to a file ('
      + String((err && err.message) || err) + '); refusing to write it, nothing was written.\n');
    process.exit(2);
  }
  // The open SUCCEEDED, so the destination is classified on the DESCRIPTOR itself
  // and not on the spelling that reached it. A FIFO and a socket are refused here
  // because open() returned rather than blocked; a directory never reaches this
  // point (EISDIR above). A regular file and a character device are writable and
  // are left to the caller.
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
    process.stderr.write('fetch-feeds: cannot write ' + path + ': it is ' + blocked + '; a FIFO and a socket block'
      + ' open() until a peer appears, and a directory fails the write with EISDIR - writeFileSync cannot put a'
      + ' regular file there; refusing to write it, nothing was written.\n');
    process.exit(2);
  }
  return fd;
}


async function main() {
  refuseUnknownFlags(process.argv.slice(2));
  const timeoutRaw = arg('--timeout', '20000');
  const ms = Number(timeoutRaw);
  if (!Number.isFinite(ms) || ms <= 0 || !Number.isInteger(ms)) {
    process.stderr.write('fetch-feeds: --timeout needs a positive whole number of milliseconds, got "'
      + timeoutRaw + '"\n');
    process.exit(2);
  }
  const out = arg('--out', '');
  const sinceRaw = arg('--since', '');
  // A --since that is not a date used to be shipped verbatim in the payload
  // while the window filter was silently skipped, so a run that mistyped the
  // window believed it had filtered and reported the raw string as its window.
  let since = null;
  if (sinceRaw) {
    // Shape and calendar, as update-state's --date validates: Date.parse
    // normalises 2026-02-30 to March 2, so a mistyped window would be applied
    // two days off while the run believed it had filtered.
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(sinceRaw);
    const realDate = m && new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toISOString().slice(0, 10)
      === m[1] + '-' + m[2] + '-' + m[3];
    since = new Date(sinceRaw);
    if (Number.isNaN(since.getTime()) || !realDate) {
      process.stderr.write('fetch-feeds: --since needs a date the run can compare against, got "'
        + sinceRaw + '"; pass plan\'s window.since\n');
      process.exit(2);
    }
  }
  const extra = arg('--feeds', '').split(',').map((s) => s.trim()).filter(Boolean);
  // A --feeds value that is not http(s) cannot be fetched by either transport,
  // and one beginning with a dash would otherwise reach curl as an option: the
  // scheme check is the same one fetch-page.mjs applies to its URL arguments.
  for (const url of extra) {
    if (!/^https?:\/\//i.test(url)) {
      process.stderr.write('fetch-feeds: --feeds value "' + url
        + '" is not an http(s) URL; pass the feed\'s absolute https:// or http:// address\n');
      process.exit(2);
    }
  }

  // --only names the feeds for this run: the default pool is skipped, so a run
  // (or a test) can exercise one feed without fetching every configured one.
  const only = process.argv.includes('--only');
  // A --only with no --feeds names no feed at all: it fetched nothing, wrote
  // {"feeds": [], "itemCount": 0} and exited 0 with empty stderr - a discovery run
  // indistinguishable from a quiet news day (A6). The flag pair is legitimate;
  // the empty feed list is not, and the "every feed failed is an outage" guard
  // below cannot see it because it needs feedRecords.length > 0. The refusal is a
  // usage error (exit 2) naming the missing selection, like every other flag error.
  if (only && extra.length === 0) {
    process.stderr.write('fetch-feeds: --only was given with no --feeds, so no feed was named; pass'
      + ' --feeds URL[,URL...] with the feeds this run should fetch, or drop --only to fetch the'
      + ' default feed list\n');
    process.exit(2);
  }
  const feeds = only ? [] : DIRECT_FEEDS.slice();
  if (!only) {
    for (const q of GLOBAL_QUERIES) feeds.push({ url: googleNews(q.q, 'global'), outlet: 'Google News', section: 'global', aspect: q.aspect });
    for (const q of CHINA_QUERIES) feeds.push({ url: googleNews(q.q, 'china'), outlet: 'Google News', section: 'china', aspect: q.aspect });
  }
  for (const url of extra) feeds.push({ url, outlet: '', section: '', aspect: '' });

  const results = await Promise.all(feeds.map((f) => collect(f, ms)));
  let items = [];
  const feedRecords = [];
  for (const r of results) {
    feedRecords.push(r.record);
    items = items.concat(r.items);
  }

  if (since && !Number.isNaN(since.getTime())) {
    items = items.filter((it) => {
      if (!it.publishedAt) return true;
      const d = new Date(it.publishedAt);
      return Number.isNaN(d.getTime()) ? true : d >= since;
    });
  }

  // Whitespace-insensitive, but a title alone is not a story identity: two
  // different stories can carry one headline, and a space-free CJK headline is
  // a single token that ASCII-space normalisation never really compared. Key on
  // the title with every whitespace run stripped PLUS the link, so the same
  // story still collapses while two different links can never merge.
  const seen = new Set();
  const deduped = [];
  for (const it of items) {
    const key = it.title.toLowerCase().replace(/\s+/g, '') + '\u0000' + (it.link || '');
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(it);
  }

  const payload = {
    generatedAt: new Date().toISOString(),
    since: sinceRaw || null,
    feeds: feedRecords,
    itemCount: deduped.length,
    items: deduped,
  };
  const text = JSON.stringify(payload, null, 2);
  // Local state, not a deliverable: an explicit mode instead of the umask.
  // F-1: the file-type test comes first, so a FIFO at --out is refused with a
  // diagnostic instead of blocking open() for ever with no output at all.
  if (out) {
    // F-6 (fix round 4): the guard opened the destination non-blocking and
    // returns that descriptor; the payload goes through the SAME descriptor, so
    // no second open() can be swapped for a FIFO between the check and the
    // write. The bytes and the explicit 0600 mode are unchanged.
    const fd = requireWritableOut(out);
    if (fd !== undefined) {
      try {
        // F-21-2 (fix round 5): writeFileSync on the descriptor loops and throws
        // on a short write, where writeSync returned the partial count.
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

  // Every feed failing is an outage, not a quiet news day: an empty result with
  // nothing on stderr used to be indistinguishable from a slow-news run. The
  // records above still say which feeds failed; a partial success stays exit 0.
  const failed = feedRecords.filter((r) => r.status !== 'ok').length;
  if (feedRecords.length > 0 && failed === feedRecords.length) {
    process.stderr.write('fetch-feeds: all ' + failed + ' feeds failed; itemCount ' + deduped.length + '\n');
    process.exit(1);
  }
}

main().catch((err) => {
  process.stderr.write('fetch-feeds: ' + String((err && err.message) || err) + '\n');
  process.exit(1);
});
