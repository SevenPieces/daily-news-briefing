#!/usr/bin/env node
// Discovery-only RSS/Atom collector for the daily-news-briefing skill.
// Zero dependencies, no regex. Usage:
//   node fetch-feeds.mjs [--since ISO] [--out FILE] [--feeds url1,url2] [--timeout MS] [--only]
// Publisher feeds (BBC, The Guardian, Al Jazeera, Bloomberg, The New York Times,
// NPR, DW, France 24, CBC, Sky News, The Economist) are dated primaries: the
// feed carries the publisher's own title, timestamp and description. Google and
// Bing links are redirects; they never resolve to the publisher, so every item
// from those is discovery only and must be confirmed by a primary fetch.

import { statSync, writeFileSync } from 'node:fs';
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
  return execFileSync('curl', ['-sS', '-f', '-m', seconds, '-L', '-H', 'User-Agent: Mozilla/5.0 (X11; Linux x86_64) daily-news-briefing', '--', url], { maxBuffer: 16 * 1024 * 1024 });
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
        headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) daily-news-briefing' },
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
 * F-1, NARROWED BY F-3: a caller-supplied --out destination this tool cannot
 * write - a pipe, a socket or a directory - must never be written, while a
 * character device such as /dev/null is a legitimate destination.
 *
 * writeFileSync() opens the path with O_WRONLY|O_CREAT|O_TRUNC, and open() on a
 * FIFO BLOCKS until a reader appears - for ever, for a leftover pipe at a
 * documented --out path. Measured before this fix: `--out FIFO` exited 124
 * under an external timeout with ZERO stderr, while the same invocation with a
 * regular --out exited 0 and wrote its payload. SKILL.md's Step 3 names --out
 * on this collector, so the documented route never returned and printed
 * nothing - the same availability class as N4, which closed the READ side. A
 * socket blocks in open() the same way, and a directory makes the write fail
 * with a message that does not say why.
 *
 * The test is statSync(), which FOLLOWS a symbolic link, so a link to a regular
 * file is still a regular file here and still works exactly as before, and a
 * link to a FIFO is refused exactly like the FIFO itself.
 *
 * A destination that does not exist yet is left alone: that is the ordinary
 * "create the target" route and writeFileSync owns its outcome.
 *
 * F-3 [the narrowing]. The previous revision refused everything that was not a
 * regular file, and that was wrong about character devices: measured,
 * fs.writeFileSync('/dev/null', 'x') succeeds and returns immediately, and
 * /dev/zero and /dev/stdout behave the same way - so the diagnostic's claim
 * that they "would block or misreport the write" was FALSE for them, and
 * pointing --out at /dev/null (the ordinary way to discard a payload) stopped
 * working. What is refused now is what can actually wedge or misreport: a pipe
 * and a socket block open() until a peer appears, and a directory fails with
 * EISDIR, which does not name the destination's real defect.
 *
 * The same narrowing keeps /dev/stdout and the other descriptor paths writable:
 * statSync() resolves them through /proc/self/fd to whatever the caller's stdout
 * IS (a character device on a terminal, a PIPE under a redirect), and a write
 * there goes to an already-open descriptor rather than to a fresh open of a
 * named FIFO. Refusing on the resolved shape told every pipeline run it could
 * not write to its own stdout.
 *
 * F-4 [the trailing separator]. statSync('.../nope/') raises ENOENT even when
 * nothing exists there, so the old guard returned and the raw write below
 * failed with EISDIR "illegal operation on a directory", exit 1. A path ending
 * in a separator never names a regular file, so it is refused here.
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
      process.stderr.write('fetch-feeds: cannot write ' + path + ': it ends in a path separator, so it names a directory'
        + ' rather than a file, and this tool writes a regular file (or stdout). Refusing to write it, nothing was'
        + ' written.\n');
      process.exit(2);
    }
    process.stderr.write('fetch-feeds: cannot write ' + path + ': it cannot be resolved to a file ('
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
    process.stderr.write('fetch-feeds: cannot write ' + path + ': it is ' + blocked + '; a FIFO and a socket block'
      + ' open() until a peer appears, and a directory fails the write with EISDIR - writeFileSync cannot put a'
      + ' regular file there; refusing to write it, nothing was written.\n');
    process.exit(2);
  }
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
    requireWritableOut(out);
    writeFileSync(out, text + '\n', { mode: 0o600 });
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
