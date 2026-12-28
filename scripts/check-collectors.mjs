#!/usr/bin/env node
// Verify the deterministic collectors' artifacts belong to this run and that
// the market rows are sane (findings 2026-11-04 #1, 2026-12-04 #1,
// 2026-12-17 #1 and the stale-row recurrences).
//
// Usage:
//   node check-collectors.mjs --run-start FILE [--markets FILE] [--feeds FILE]
//
// Exit: 0 OK (stale market rows and missing feeds are advisories, printed for
// the coverage note's `Stale rows:` / `Sourcing gap:` bullets); 1 an artifact
// is missing, unreadable, invalid JSON, stale (its generatedAt predates the
// run-start mark), malformed, or carries a bad market row; 2 usage or an
// unreadable run-start mark.
import { readFileSync, statSync } from 'node:fs';
import { sanitizeMarketChange } from './lib/markets.mjs';

const USAGE = 'usage: check-collectors.mjs --run-start FILE [--markets FILE] [--feeds FILE]';
// A row whose as-of time is more than this many hours before the run start is
// stale enough to report for the Stale rows: bullet (weekend/holiday closes).
export const STALE_ROW_MS = 12 * 3600 * 1000;

function usage(msg) {
  if (msg) process.stderr.write('check-collectors: ' + msg + '\n');
  process.stderr.write(USAGE + '\n');
  process.exit(2);
}

function parseArgs(argv) {
  const opts = { runStart: '', markets: '', feeds: '' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--run-start' || a === '--markets' || a === '--feeds') {
      const value = argv[++i];
      if (value === undefined || value.startsWith('--')) usage(a + ' needs a path');
      if (a === '--run-start') opts.runStart = value;
      else if (a === '--markets') opts.markets = value;
      else opts.feeds = value;
      continue;
    }
    if (a.startsWith('-')) usage('unknown option ' + a);
    usage('unexpected argument ' + a);
  }
  if (!opts.runStart) usage('--run-start is required');
  if (!opts.markets && !opts.feeds) usage('name at least one of --markets or --feeds');
  return opts;
}

function readJson(path, name) {
  let raw;
  try {
    raw = readFileSync(path, 'utf8');
  } catch (err) {
    process.stderr.write('check-collectors: missing artifact ' + name + ' at ' + path + ': '
      + String((err && err.message) || err) + '\n');
    return null;
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    process.stderr.write('check-collectors: ' + name + ' is not JSON: ' + String((err && err.message) || err) + '\n');
    return null;
  }
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  let runStartMs;
  try {
    runStartMs = statSync(opts.runStart).mtimeMs;
  } catch (err) {
    usage('cannot read --run-start ' + opts.runStart + ': ' + String((err && err.message) || err));
  }
  const problems = [];
  const advisories = [];

  if (opts.markets) {
    const payload = readJson(opts.markets, 'markets');
    if (!payload) {
      problems.push('missing artifact markets at ' + opts.markets);
    } else {
      const generated = Date.parse(payload.generatedAt);
      if (!Number.isFinite(generated)) {
        problems.push('stale artifact markets: generatedAt ' + JSON.stringify(payload.generatedAt) + ' is not a date');
      } else if (generated < runStartMs) {
        problems.push('stale artifact markets: generatedAt ' + payload.generatedAt + ' predates run start '
          + new Date(runStartMs).toISOString() + ' - re-run collect-markets.mjs');
      }
      const rows = Array.isArray(payload.instruments) ? payload.instruments : [];
      if (!Array.isArray(payload.instruments)) {
        problems.push('malformed artifact markets: no instruments array');
      }
      for (const row of rows) {
        const label = (row && (row.label || row.id)) || '(unlabelled)';
        if (!row || typeof row !== 'object') { problems.push('bad market row: ' + label + ' is not an object'); continue; }
        if (row.status === 'ok') {
          const checked = sanitizeMarketChange({
            kind: row.kind, value: row.value, changePct: row.changePct, changeBp: row.changeBp,
          });
          if (checked.changeRejected) {
            problems.push('bad market row: ' + label + ' ' + checked.changeRejectedReason);
          }
          if (row.kind === 'yield' && typeof row.value === 'number' && !(row.value > 0)) {
            problems.push('bad market row: ' + label + ' has a non-positive yield level ' + row.value);
          }
          const asOf = Date.parse(row.asOf);
          if (!Number.isFinite(asOf)) {
            advisories.push('stale market row: ' + label + ' carries no parseable as-of time');
          } else if (runStartMs - asOf > STALE_ROW_MS) {
            const hours = Math.round((runStartMs - asOf) / 360000) / 10;
            advisories.push('stale market row: ' + label + ' asOf ' + row.asOf + ' (' + hours + 'h before run start)');
          }
        }
      }
      process.stdout.write('markets: ' + rows.filter((r) => r && r.status === 'ok').length + '/' + rows.length + ' rows ok\n');
    }
  }

  if (opts.feeds) {
    const payload = readJson(opts.feeds, 'feeds');
    if (!payload) {
      problems.push('missing artifact feeds at ' + opts.feeds);
    } else {
      const generated = Date.parse(payload.generatedAt);
      if (!Number.isFinite(generated)) {
        problems.push('stale artifact feeds: generatedAt ' + JSON.stringify(payload.generatedAt) + ' is not a date');
      } else if (generated < runStartMs) {
        problems.push('stale artifact feeds: generatedAt ' + payload.generatedAt + ' predates run start '
          + new Date(runStartMs).toISOString() + ' - re-run fetch-feeds.mjs');
      }
      const feeds = Array.isArray(payload.feeds) ? payload.feeds : [];
      if (!Array.isArray(payload.feeds)) {
        problems.push('malformed artifact feeds: no feeds array');
      }
      const ok = feeds.filter((f) => f && f.status === 'ok').length;
      const missing = [...new Set(feeds.filter((f) => !f || f.status !== 'ok')
        .map((f) => (f && (f.outlet || f.url)) || '(unnamed feed)'))];
      process.stdout.write('feeds: ' + ok + '/' + feeds.length + ' ok; missing: '
        + (missing.length ? missing.join(', ') : 'none') + '\n');
    }
  }

  for (const line of advisories) process.stdout.write(line + '\n');
  for (const line of problems) process.stderr.write('check-collectors: ' + line + '\n');
  const ok = problems.length === 0;
  process.stdout.write(ok ? 'COLLECTORS: OK\n' : 'COLLECTORS: FAIL\n');
  process.exit(ok ? 0 : 1);
}

main();
