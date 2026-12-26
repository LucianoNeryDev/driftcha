import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStatic } from '../server/static.js';

let dir, server, origin;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'driftcha-static-'));
  mkdirSync(join(dir, 'site', 'assets'), { recursive: true });
  writeFileSync(join(dir, 'secret.txt'), 'outside the root');
  writeFileSync(join(dir, 'site', 'index.html'), '<!doctype html><title>demo</title>');
  writeFileSync(join(dir, 'site', 'assets', 'app.js'), 'export {};');
  writeFileSync(join(dir, 'site', 'assets', 'data.bin'), 'bin');
  const serveStatic = createStatic(join(dir, 'site'));
  server = http.createServer(serveStatic);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.closeAllConnections();
  server.close();
  rmSync(dir, { recursive: true, force: true });
});

/** Sends a request line as is: fetch() would normalize `..` away before sending. */
function raw(path, method = 'GET') {
  return new Promise((resolve, reject) => {
    const socket = net.connect(server.address().port, '127.0.0.1');
    let data = '';
    socket.on('data', chunk => (data += chunk));
    socket.on('end', () => resolve({ status: Number(data.split(' ')[1]), text: data }));
    socket.on('error', reject);
    socket.end(`${method} ${path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`);
  });
}

test('serves files and the directory index with a content type', async () => {
  const index = await fetch(`${origin}/`);
  assert.equal(index.status, 200);
  assert.match(index.headers.get('content-type'), /^text\/html/);
  assert.equal(index.headers.get('x-content-type-options'), 'nosniff');
  assert.match(await index.text(), /demo/);

  const script = await fetch(`${origin}/assets/app.js`);
  assert.match(script.headers.get('content-type'), /^text\/javascript/);
  await script.text();

  const unknown = await fetch(`${origin}/assets/data.bin`);
  assert.equal(unknown.headers.get('content-type'), 'application/octet-stream');
  await unknown.text();

  const head = await fetch(`${origin}/assets/app.js`, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('content-length'), '10');
});

test('never leaves its root', async () => {
  for (const path of [
    '/../secret.txt',
    '/..%2fsecret.txt',
    '/%2e%2e/secret.txt',
    '/assets/..%2f..%2fsecret.txt',
    '/assets/../../secret.txt',
    '//../secret.txt',
    '/..%5csecret.txt',
    '/%2e%2e%2f%2e%2e%2fetc/passwd'
  ]) {
    const { status, text } = await raw(path);
    assert.ok(status === 403 || status === 404, `${path} -> ${status}`);
    assert.equal(text.includes('outside the root'), false, path);
  }
});

test('answers bad requests without failing', async () => {
  assert.equal((await raw('/assets')).status, 404); // a directory without the slash
  assert.equal((await raw('/missing.html')).status, 404);
  assert.equal((await raw('/%zz')).status, 400);
  assert.equal((await raw('/index.html%00.js')).status, 400);
  assert.equal((await raw('/index.html', 'POST')).status, 405);
  assert.equal((await fetch(`${origin}/index`)).status, 200); // like static hosts: /page is page.html
  assert.equal((await fetch(`${origin}/`)).status, 200); // still up
});
