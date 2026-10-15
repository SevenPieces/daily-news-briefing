// A truncated response must never be reported as a complete one (i12).
//
// fetch-page.mjs's curl transport accepted any trailer that carried a status,
// whatever curl's exit code was. curl exits 18 on a transfer that ended early -
// "end of response with N bytes missing" - while still printing the 200 and the
// content type to stdout, so a half-read page came back as ok:true with only the
// bytes that arrived, and the provenance rule then calls that a [prov:full] body.
//
// Observed before the fix: a 202065-byte response truncated after 2065 bytes was
// reported ok:true, status 200, via curl, textLength 2012.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { jsonOf, runScript, tempDir, trackTempDir } from './helpers.mjs';

// A throwaway HTTP server in its own process: the skill's curl transport is a
// separate process, and a server inside the test runner cannot answer it.
const SERVER = `import http.server, socketserver, sys, time
class H(http.server.BaseHTTPRequestHandler):
    truncate = False
    def do_GET(self):
        body = b"<html><head><title>Half a page</title></head><body>" + b"x" * 2000 + b"</body></html>"
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body) + (200000 if self.truncate else 0)))
        self.end_headers()
        self.wfile.write(body)
        self.wfile.flush()
        if self.truncate:
            time.sleep(0.2)
            self.connection.close()
    def log_message(self, *a): pass
class S(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True
H.truncate = sys.argv[2] == "truncate"
S(("127.0.0.1", int(sys.argv[1])), H).serve_forever()
`;

// Sequential ports, so two tests in one run cannot collide with each other.
let nextPort = 18500;
function startServer(mode) {
  // Registered, not merely created (round 29, S40-3): the server process is
  // killed by the row's own t.after(), which would otherwise leave this scratch
  // directory - and srv.py in it - behind in os.tmpdir().
  const dir = trackTempDir(mkdtempSync(join(tmpdir(), 'dnb-srv-')));
  const file = join(dir, 'srv.py');
  writeFileSync(file, SERVER);
  const port = nextPort++;
  const child = spawn('python3', [file, String(port), mode], { stdio: 'ignore' });
  return { url: 'http://127.0.0.1:' + port + '/article', stop: () => child.kill('SIGKILL') };
}

/** Run fetch-page and return both the result record and the raw streams. */
function fetch(url, extra) {
  const res = runScript('fetch-page.mjs', [url, ...extra], { timeout: 60000 });
  let result = null;
  try { result = jsonOf(res.stdout).results[0]; } catch { /* reported below */ }
  return { res, result };
}

test('a body that ended early is not ok:true (i12)', async (t) => {
  const dir = tempDir(t);
  const server = startServer('truncate');
  t.after(server.stop);
  await new Promise((r) => setTimeout(r, 900));
  const { res, result } = fetch(server.url, ['--retries', '1', '--timeout', '5000']);
  assert.ok(result, 'fetch-page must print a result: status ' + res.status
    + ' stdout<' + res.stdout.slice(0, 300) + '> stderr<' + res.stderr.slice(0, 300) + '>');
  // Regression: curl exited 18 with "200000 bytes missing" on stderr and the
  // tool still returned ok:true, status 200 and the partial bytes.
  assert.ok(!result.ok, 'a truncated body must not be ok: ' + JSON.stringify(result));
  assert.equal(result.status, 0, 'a truncated transfer is a transport failure, not a 200: ' + JSON.stringify(result));
  assert.match(String(result.error || ''), /truncat|incomplete|ended early|exited 18|curl 18/i,
    'the reason must name the truncation: ' + JSON.stringify(result.error));
  assert.equal(res.status, 1, 'any failed URL exits 1');
});

test('a complete response is still ok (i12 control)', async (t) => {
  const dir = tempDir(t);
  const server = startServer('complete');
  t.after(server.stop);
  await new Promise((r) => setTimeout(r, 900));
  const { res, result } = fetch(server.url, []);
  assert.ok(result, 'fetch-page must print a result: status ' + res.status
    + ' stdout<' + res.stdout.slice(0, 300) + '> stderr<' + res.stderr.slice(0, 300) + '>');
  assert.equal(result.status, 200, JSON.stringify(result));
  assert.ok(result.ok, 'a complete response is unaffected');
  assert.equal(result.title, 'Half a page');
  assert.ok(result.textLength > 2000, 'the whole body is read, not a suffix: ' + result.textLength);
});
