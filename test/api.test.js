import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { clientKey, createApi, memoryReceiptStore, memoryTokenStore } from '../server/api.js';
import { optionsFromEnv } from '../server/env.js';
import { solvePowSync } from '../src/pow/pow.js';
import { FrameDecoder } from '../src/core/codec.js';
import { DEFAULT_STAGES } from '../src/config.js';

const answers = new Map();
const servers = [];
const apis = new Map(); // port -> what createApi() returned
let base;

/** Solves a one-round session and returns the `solved` answer with its token. */
async function solve(at, { body = {}, headers } = {}) {
  const { data: start } = await post('session', body, { at, headers });
  const ch = start.challenge;
  const r = await post(
    'verify',
    { session: start.session, challenge: ch.id, answer: answers.get(ch.id), nonces: prove(ch, 'verify') },
    { at }
  );
  assert.equal(r.data.result, 'solved');
  return r.data;
}

const oneRound = { minSolveTime: 0, stages: [DEFAULT_STAGES[0]] };

/** Starts a mock server on a free port and returns its API base URL. */
async function serve(options, handler) {
  const api = createApi({ pow: { bits: 6 }, onChallenge: c => answers.set(c.id, c.code), ...options });
  const run = (req, res) => api.middleware(req, res, () => res.writeHead(404).end());
  const server = http.createServer((req, res) => (handler ? handler(req, res, run) : run(req, res)));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  servers.push({ api, server });
  apis.set(server.address().port, api);
  return `http://127.0.0.1:${server.address().port}/api`;
}

before(async () => {
  // The flow tests below don't wait out the minimum solve time or count requests;
  // the speed bumps have their own servers further down.
  base = await serve({ minSolveTime: 0, rateLimit: { attempts: Infinity, sessions: Infinity } });
});

after(() => {
  for (const { api, server } of servers) {
    api.close();
    server.closeAllConnections();
    server.close();
  }
});

async function post(path, body, { at = base, headers = {} } = {}) {
  const res = await fetch(`${at}/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body)
  });
  return { status: res.status, headers: res.headers, data: await res.json() };
}

const prove = (challenge, action) =>
  solvePowSync(challenge.pow[action], challenge.pow.bits, challenge.pow.count);
const wrongAnswer = code => (code[0] === '1' ? '2' : '1') + code.slice(1);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function readOneFrame(session, challenge, at = base) {
  const res = await fetch(`${at}/stream?session=${session}&challenge=${challenge.id}`);
  assert.equal(res.status, 200);
  const reader = res.body.getReader();
  const decoder = new FrameDecoder();
  const out = new Uint32Array(challenge.field.width * challenge.field.height);
  for (;;) {
    const { value, done } = await reader.read();
    assert.equal(done, false);
    if (decoder.push(value, out)) break;
  }
  await reader.cancel();
  return out;
}

test('health check', async () => {
  const res = await fetch(`${base}/health`);
  assert.deepEqual(await res.json(), { ok: true, mode: 'mock' });
});

test('a full session: stream, reject, wrong, reload, two stages, token', async () => {
  const { data: start } = await post('session', {});
  const { session } = start;
  assert.equal(start.stages.length, 2);
  let ch = start.challenge;
  assert.equal(ch.stage, 0);
  assert.equal('code' in ch, false);

  // Stage 1 streams black-and-white frames.
  const frame = await readOneFrame(session, ch);
  assert.ok(frame.every(p => p === 0xffffffff || p === 0xff000000));

  // A bogus proof is rejected and the prefixes are replaced.
  let r = await post('verify', { session, challenge: ch.id, answer: '0000', nonces: [1, 2, 3, 4] });
  assert.equal(r.data.result, 'rejected');
  assert.notEqual(r.data.pow.verify, ch.pow.verify);
  ch.pow = r.data.pow;

  // A wrong answer burns the challenge and raises the difficulty.
  r = await post('verify', {
    session,
    challenge: ch.id,
    answer: wrongAnswer(answers.get(ch.id)),
    nonces: prove(ch, 'verify')
  });
  assert.equal(r.data.result, 'wrong');
  assert.notEqual(r.data.challenge.id, ch.id);
  assert.equal(r.data.challenge.pow.bits, ch.pow.bits + 2);

  // The old challenge is gone, even with its right answer.
  r = await post('verify', {
    session,
    challenge: ch.id,
    answer: answers.get(ch.id),
    nonces: prove(ch, 'verify')
  });
  assert.equal(r.data.result, 'expired');
  ch = r.data.challenge;

  // Reload.
  r = await post('reload', { session, challenge: ch.id, nonces: prove(ch, 'reload') });
  assert.equal(r.data.result, 'reloaded');
  ch = r.data.challenge;
  assert.equal(ch.stage, 0);

  // Correct answer: on to the colour stage.
  r = await post('verify', {
    session,
    challenge: ch.id,
    answer: answers.get(ch.id),
    nonces: prove(ch, 'verify')
  });
  assert.equal(r.data.result, 'next');
  ch = r.data.challenge;
  assert.equal(ch.stage, 1);
  await readOneFrame(session, ch);

  // Correct again: solved, with a pass token.
  r = await post('verify', {
    session,
    challenge: ch.id,
    answer: answers.get(ch.id),
    nonces: prove(ch, 'verify')
  });
  assert.equal(r.data.result, 'solved');
  const { token } = r.data;
  assert.equal(typeof token, 'string');

  // The token verifies exactly once, and tampering breaks it.
  r = await post('siteverify', { token });
  assert.equal(r.data.success, true);
  assert.equal(r.data.challengeId, ch.id);
  r = await post('siteverify', { token });
  assert.deepEqual(r.data, { success: false, error: 'already-used' });
  r = await post('siteverify', { token: `${token.slice(0, -2)}xx` });
  assert.deepEqual(r.data, { success: false, error: 'invalid-token' });

  // The session is closed after success.
  r = await post('verify', { session, challenge: ch.id, answer: '1234', nonces: [] });
  assert.equal(r.status, 404);
});

test('stale streams and bad input are refused', async () => {
  const res = await fetch(`${base}/stream?session=nope&challenge=nope`);
  assert.equal(res.status, 410);
  await res.body?.cancel();

  const bad = await fetch(`${base}/verify`, { method: 'POST', body: '{not json' });
  assert.equal(bad.status, 400);

  const get = await fetch(`${base}/verify`);
  assert.equal(get.status, 405);
});

test('replacing a session frees its slot', async () => {
  const first = await post('session', {});
  const second = await post('session', { replace: first.data.session });
  assert.equal(second.status, 200);
  const r = await post('reload', {
    session: first.data.session,
    challenge: first.data.challenge.id,
    nonces: []
  });
  assert.equal(r.status, 404);
});

test('answers before the minimum solve time are refused unread', async () => {
  const at = await serve({ minSolveTime: 400 });
  const { data: start } = await post('session', {}, { at });
  const { session } = start;
  let ch = start.challenge;
  const answer = answers.get(ch.id);

  // Nothing streamed yet: too early, however right the answer.
  let r = await post('verify', { session, challenge: ch.id, answer, nonces: prove(ch, 'verify') }, { at });
  assert.equal(r.data.result, 'early');
  assert.equal('challenge' in r.data, false);
  assert.equal(r.data.pow.bits, ch.pow.bits); // no penalty
  ch.pow = r.data.pow;

  // Streamed, but answered straight away: still too early.
  await readOneFrame(session, ch, at);
  const shown = Date.now();
  r = await post('verify', { session, challenge: ch.id, answer, nonces: prove(ch, 'verify') }, { at });
  assert.equal(r.data.result, 'early');
  ch.pow = r.data.pow;

  // The challenge was never burned: after the wait the same answer passes.
  await sleep(400 - (Date.now() - shown) + 20);
  r = await post('verify', { session, challenge: ch.id, answer, nonces: prove(ch, 'verify') }, { at });
  assert.equal(r.data.result, 'next');

  // Reloading is never held back.
  ch = r.data.challenge;
  r = await post('reload', { session, challenge: ch.id, nonces: prove(ch, 'reload') }, { at });
  assert.equal(r.data.result, 'reloaded');
});

test('sessions and attempts are rate limited per IP', async () => {
  const at = await serve({
    rateLimit: { window: 60_000, attempts: 3, sessions: 2 },
    clientIp: req => req.headers['x-test-ip'] ?? 'a'
  });

  const first = await post('session', {}, { at });
  assert.equal(first.status, 200);
  assert.equal((await post('session', {}, { at })).status, 200);
  const limited = await post('session', {}, { at });
  assert.equal(limited.status, 429);
  assert.match(limited.data.error, /Try again in \d+ s/);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);

  // Another IP has its own budget.
  assert.equal((await post('session', {}, { at, headers: { 'x-test-ip': 'b' } })).status, 200);

  // Every verify / reload request counts, even one with a bogus proof.
  const { session, challenge } = first.data;
  for (let i = 0; i < 3; i++) {
    const r = await post('reload', { session, challenge: challenge.id, nonces: [] }, { at });
    assert.equal(r.status, 200);
  }
  const r = await post('verify', { session, challenge: challenge.id, answer: '0000', nonces: [] }, { at });
  assert.equal(r.status, 429);
});

test('wrong answers raise the proof of work faster, per IP', async () => {
  const at = await serve({
    minSolveTime: 0,
    pow: { bits: 4, bitsPerWrong: 2, bitsPerReload: 1, maxPenaltyBits: 5 },
    clientIp: req => req.headers['x-test-ip'] ?? 'a'
  });
  const { data: start } = await post('session', {}, { at });
  const { session } = start;
  let ch = start.challenge;
  assert.equal(ch.pow.bits, 4);

  const wrong = async () => {
    const answer = wrongAnswer(answers.get(ch.id));
    const r = await post(
      'verify',
      { session, challenge: ch.id, answer, nonces: prove(ch, 'verify') },
      { at }
    );
    assert.equal(r.data.result, 'wrong');
    return r.data.challenge;
  };

  ch = await wrong();
  assert.equal(ch.pow.bits, 6);
  const r = await post('reload', { session, challenge: ch.id, nonces: prove(ch, 'reload') }, { at });
  ch = r.data.challenge;
  assert.equal(ch.pow.bits, 7);
  ch = await wrong();
  assert.equal(ch.pow.bits, 9); // capped at +5

  // A fresh session from the same IP keeps the penalty; another IP starts clean.
  assert.equal((await post('session', {}, { at })).data.challenge.pow.bits, 9);
  const other = await post('session', {}, { at, headers: { 'x-test-ip': 'b' } });
  assert.equal(other.data.challenge.pow.bits, 4);
});

test('a stale challenge id does not hand out a new code', async () => {
  let issued = 0;
  const at = await serve({
    minSolveTime: 0,
    onChallenge: c => {
      issued++;
      answers.set(c.id, c.code);
    }
  });
  const { data: start } = await post('session', {}, { at });
  const { session, challenge: ch } = start;
  assert.equal(issued, 1);

  // Without the fix this was a reload that skipped the proof of work and the penalty.
  for (const action of ['verify', 'reload']) {
    const r = await post(action, { session, challenge: 'stale', answer: '0000', nonces: [] }, { at });
    assert.equal(r.data.result, 'expired');
    assert.equal(r.data.challenge.id, ch.id);
    assert.equal(r.data.challenge.pow.bits, ch.pow.bits);
  }
  assert.equal(issued, 1);

  // The live challenge still takes its answer.
  const r = await post(
    'verify',
    { session, challenge: ch.id, answer: answers.get(ch.id), nonces: prove(ch, 'verify') },
    { at }
  );
  assert.equal(r.data.result, 'next');
});

test('an expired challenge is replaced', async () => {
  const at = await serve({ minSolveTime: 0, challengeTtl: 60 });
  const { data: start } = await post('session', {}, { at });
  const ch = start.challenge;
  await sleep(90);
  const r = await post(
    'verify',
    { session: start.session, challenge: ch.id, answer: answers.get(ch.id), nonces: prove(ch, 'verify') },
    { at }
  );
  assert.equal(r.data.result, 'expired');
  assert.notEqual(r.data.challenge.id, ch.id);
});

test('works behind a body parser that already read the request', async () => {
  // Stands in for express.json(): reads and parses the body, then calls the middleware.
  const parsed = (req, res, run) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => {
      req.body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
      run(req, res);
    });
  };
  const at = await serve({ minSolveTime: 0 }, parsed);
  const { status, data: start } = await post('session', {}, { at });
  assert.equal(status, 200);
  const ch = start.challenge;

  // The stream must not stop just because the request was read to its end.
  await readOneFrame(start.session, ch, at);

  const r = await post(
    'verify',
    { session: start.session, challenge: ch.id, answer: answers.get(ch.id), nonces: prove(ch, 'verify') },
    { at }
  );
  assert.equal(r.data.result, 'next');
});

test('oversized and odd bodies get a clean answer', async () => {
  const big = await fetch(`${base}/session`, { method: 'POST', body: 'x'.repeat(100_000) });
  assert.equal(big.status, 413);
  assert.match((await big.json()).error, /too large/);

  // Same without a Content-Length to go by.
  const chunked = await new Promise((resolve, reject) => {
    const url = new URL(`${base}/session`);
    const req = http.request(
      { host: url.hostname, port: url.port, path: url.pathname, method: 'POST' },
      res => {
        res.resume();
        res.on('end', () => resolve(res.statusCode));
      }
    );
    req.on('error', reject);
    req.write('x'.repeat(5000));
    req.end('x'.repeat(5000));
  });
  assert.equal(chunked, 413);

  // JSON that is not an object counts as an empty body.
  const array = await fetch(`${base}/verify`, { method: 'POST', body: '[1,2,3]' });
  assert.equal(array.status, 404);
});

test('stream opens are rate limited', async () => {
  const at = await serve({ rateLimit: { streams: 2 } });
  const { data: start } = await post('session', {}, { at });
  await readOneFrame(start.session, start.challenge, at);
  await readOneFrame(start.session, start.challenge, at);
  const res = await fetch(`${at}/stream?session=${start.session}&challenge=${start.challenge.id}`);
  assert.equal(res.status, 429);
  assert.ok(Number(res.headers.get('retry-after')) > 0);
  await res.body?.cancel();
});

test('a failing inspection hook ends the stream, not the process', async t => {
  t.mock.method(console, 'error', () => {});
  const at = await serve({
    onFrame: () => {
      throw new Error('hook failed');
    }
  });
  const { data: start } = await post('session', {}, { at });
  const res = await fetch(`${at}/stream?session=${start.session}&challenge=${start.challenge.id}`);
  const reader = res.body.getReader();
  let done = false;
  while (!done) ({ done } = await reader.read());
  assert.equal((await fetch(`${at}/health`)).status, 200);
});

test('unusable settings are refused up front', () => {
  for (const options of [
    { stages: [] },
    { length: 0 },
    { fps: 0 },
    { pow: { bits: 0 } },
    { pow: { count: 0 } },
    { minSolveTime: 10, challengeTtl: 5 },
    { rateLimit: { attempts: 0 } },
    { maxStreamsPerIp: 0 },
    { siteverifySecret: '' },
    { tokenStore: {} },
    { cors: 'https://example.com/' },
    { cors: ['example.com'] },
    { stages: [{ id: 'x', label: 'x', description: 'x', color: false, plates: 0 }] }
  ]) {
    assert.throws(() => createApi(options), RangeError, JSON.stringify(options));
  }
});

test('clients are keyed per IPv4 address and per IPv6 /64', async () => {
  assert.equal(clientKey('203.0.113.7'), '203.0.113.7');
  assert.equal(clientKey('::ffff:203.0.113.7'), '203.0.113.7');
  assert.equal(clientKey('2001:db8:1:2:aaaa:bbbb:cccc:dddd'), '2001:db8:1:2::/64');
  assert.equal(clientKey('2001:db8:1:2::1'), '2001:db8:1:2::/64');
  assert.equal(clientKey('2001:0db8:0001:0002:0:0:0:9'), '2001:db8:1:2::/64');
  assert.equal(clientKey('2001:db8:1:3::1'), '2001:db8:1:3::/64');
  assert.equal(clientKey('2001:db8::1'), '2001:db8:0:0::/64');
  assert.equal(clientKey('::1'), '0:0:0:0::/64');
  assert.equal(clientKey('fe80::1%eth0'), 'fe80:0:0:0::/64');
  assert.equal(clientKey('proxy-supplied-id'), 'proxy-supplied-id');
  assert.equal(clientKey(undefined), 'unknown');

  // Rotating addresses inside one /64 does not buy a new budget.
  const at = await serve({
    rateLimit: { sessions: 2 },
    clientIp: req => req.headers['x-test-ip']
  });
  const from = ip => post('session', {}, { at, headers: { 'x-test-ip': ip } });
  assert.equal((await from('2001:db8:1:2::1')).status, 200);
  assert.equal((await from('2001:db8:1:2::2')).status, 200);
  assert.equal((await from('2001:db8:1:2:ffff::3')).status, 429);
  assert.equal((await from('2001:db8:1:3::1')).status, 200);
});

test('pass tokens are parsed strictly', async () => {
  const at = await serve(oneRound);
  const { token } = await solve(at);
  const invalid = { success: false, error: 'invalid-token' };

  for (const bad of [
    `${token}.extra`,
    `${token}=`,
    `${token}A`,
    { token },
    [token],
    42,
    null,
    'x'.repeat(5000)
  ]) {
    const r = await post('siteverify', { token: bad }, { at });
    assert.equal(r.status, 200);
    assert.deepEqual(r.data, invalid);
  }
  // None of those spent the real token.
  assert.equal((await post('siteverify', { token }, { at })).data.success, true);

  // A token from another server (another key) is not accepted.
  assert.deepEqual((await post('siteverify', { token: (await solve(at)).token })).data, invalid);
});

test('deleting a session frees its slot and closes its stream', async () => {
  const at = await serve({ maxSessionsPerIp: 1, rateLimit: { sessions: 3 } });
  const { data: start } = await post('session', {}, { at });
  assert.equal((await post('session', {}, { at })).status, 429);
  const stream = await fetch(`${at}/stream?session=${start.session}&challenge=${start.challenge.id}`);

  const remove = id => fetch(`${at}/session?session=${id}`, { method: 'DELETE' });
  assert.equal((await remove(start.session)).status, 204);
  const reader = stream.body.getReader();
  while (!(await reader.read()).done);
  assert.equal((await post('verify', { session: start.session }, { at })).status, 404);

  // Unknown ids look the same, and closing does not hand back the session budget.
  assert.equal((await remove('nope')).status, 204);
  assert.equal((await post('session', {}, { at })).status, 200);
  const over = await post('session', {}, { at });
  assert.equal(over.status, 429);
  assert.ok(over.headers.get('retry-after'));
});

test('one client cannot take every stream slot', async () => {
  const at = await serve({
    maxStreams: 3,
    maxStreamsPerIp: 2,
    clientIp: req => req.headers['x-test-ip']
  });
  const open = async ip => {
    const headers = { 'x-test-ip': ip };
    const { data } = await post('session', {}, { at, headers });
    return fetch(`${at}/stream?session=${data.session}&challenge=${data.challenge.id}`, { headers });
  };
  const first = await open('192.0.2.1');
  assert.equal(first.status, 200);
  assert.equal((await open('192.0.2.1')).status, 200);
  const third = await open('192.0.2.1');
  assert.equal(third.status, 429);
  assert.match((await third.json()).error, /too many open streams/i);
  assert.equal((await open('192.0.2.2')).status, 200);

  // Closing one makes room again.
  await first.body.cancel();
  await sleep(100);
  const again = await open('192.0.2.1');
  assert.equal(again.status, 200);
});

test('siteverify can require a secret', async () => {
  const at = await serve({ ...oneRound, siteverifySecret: 'hunter2' });
  const { token } = await solve(at);
  const refused = { success: false, error: 'invalid-secret' };
  for (const secret of [undefined, '', 'hunter', 'hunter22', 42, ['hunter2']]) {
    assert.deepEqual((await post('siteverify', { token, secret }, { at })).data, refused);
  }
  // None of those spent the token.
  assert.equal((await post('siteverify', { token, secret: 'hunter2' }, { at })).data.success, true);
});

test('tokens carry the action, the host name and their lifetime', async () => {
  const at = await serve({ ...oneRound, tokenTtl: 90_000 });
  const { token, expiresIn } = await solve(at, {
    body: { action: 'sign-up' },
    headers: { Origin: 'https://shop.example:8443' }
  });
  assert.equal(expiresIn, 90_000);

  const check = extra => post('siteverify', { token, ...extra }, { at }).then(r => r.data);
  assert.deepEqual(await check({ action: 'login' }), { success: false, error: 'action-mismatch' });
  assert.deepEqual(await check({ hostname: 'evil.example' }), {
    success: false,
    error: 'hostname-mismatch'
  });
  const ok = await check({ action: 'sign-up', hostname: 'shop.example' });
  assert.equal(ok.success, true);
  assert.equal(ok.action, 'sign-up');
  assert.equal(ok.hostname, 'shop.example');

  // Neither is required; both are null when unknown.
  const plain = await post('siteverify', { token: (await solve(at)).token }, { at });
  assert.equal(plain.data.success, true);
  assert.equal(plain.data.action, null);
  assert.equal(plain.data.hostname, null);
  // An expected action also refuses a token that names none.
  const unnamed = await solve(at);
  assert.equal(
    (await post('siteverify', { token: unnamed.token, action: 'login' }, { at })).data.error,
    'action-mismatch'
  );

  for (const action of ['', 'a b', 'x'.repeat(65), 7, {}]) {
    assert.equal((await post('session', { action }, { at })).status, 400, JSON.stringify(action));
  }
});

test('verifyToken checks and spends a token without HTTP', async () => {
  const at = await serve(oneRound);
  const api = apis.get(Number(new URL(at).port));
  const { token } = await solve(at, { body: { action: 'login' } });
  assert.equal((await api.verifyToken(token, { action: 'other' })).error, 'action-mismatch');
  assert.equal((await api.verifyToken(token, { action: 'login' })).success, true);
  assert.equal((await api.verifyToken(token)).error, 'already-used');
  assert.equal((await post('siteverify', { token }, { at })).data.error, 'already-used');
  assert.equal((await api.verifyToken(undefined)).error, 'invalid-token');
});

test('a shared token store stops a token being spent on two servers', async () => {
  const shared = memoryTokenStore();
  // Asynchronous, as a store behind a network connection is.
  const tokenStore = { claim: async (...args) => shared.claim(...args) };
  const options = { ...oneRound, secret: 'same key', tokenStore };
  const [a, b] = [await serve(options), await serve(options)];
  const { token } = await solve(a);
  const spent = await Promise.all([a, b, a, b].map(at => post('siteverify', { token }, { at })));
  assert.equal(spent.filter(r => r.data.success).length, 1);
  assert.equal(spent.filter(r => r.data.error === 'already-used').length, 3);
});

test('a token is not accepted when the store is down', async t => {
  t.mock.method(console, 'error', () => {});
  const at = await serve({
    ...oneRound,
    tokenStore: {
      claim: () => Promise.reject(new Error('connection refused'))
    }
  });
  const { token } = await solve(at);
  const r = await post('siteverify', { token }, { at });
  assert.equal(r.status, 500);
  assert.deepEqual(r.data, { error: 'internal error' });
});

test('CORS headers go to allowed origins only, and never to siteverify', async () => {
  const good = 'https://shop.example';
  const at = await serve({ ...oneRound, cors: [good] });
  const ask = (path, method, origin) => fetch(`${at}/${path}`, { method, headers: { Origin: origin } });

  const preflight = await ask('session', 'OPTIONS', good);
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), good);
  assert.match(preflight.headers.get('access-control-allow-methods'), /DELETE/);
  assert.match(preflight.headers.get('access-control-allow-headers'), /content-type/i);
  assert.match(preflight.headers.get('vary'), /origin/i);

  const session = await ask('session', 'POST', good);
  assert.equal(session.headers.get('access-control-allow-origin'), good);
  assert.match(session.headers.get('access-control-expose-headers'), /retry-after/i);
  // The stream writes its own headers.
  const data = await session.json();
  const stream = await ask(`stream?session=${data.session}&challenge=${data.challenge.id}`, 'GET', good);
  assert.equal(stream.headers.get('access-control-allow-origin'), good);
  await stream.body.cancel();

  for (const [path, method, origin] of [
    ['session', 'OPTIONS', 'https://evil.example'],
    ['session', 'POST', 'https://evil.example'],
    ['siteverify', 'POST', good],
    ['siteverify', 'OPTIONS', good]
  ]) {
    const res = await ask(path, method, origin);
    assert.equal(res.headers.get('access-control-allow-origin'), null, `${method} ${path} ${origin}`);
    await res.body?.cancel();
  }

  // Off by default; '*' and a function also work.
  assert.equal(
    (await fetch(`${base}/health`, { headers: { Origin: good } })).headers.get('access-control-allow-origin'),
    null
  );
  for (const cors of ['*', origin => origin.endsWith('.example')]) {
    const res = await fetch(`${await serve({ cors })}/health`, { headers: { Origin: good } });
    assert.equal(res.headers.get('access-control-allow-origin'), good);
  }
});

test('the standalone server reads its settings from the environment', () => {
  assert.deepEqual(optionsFromEnv({ DRIFTCHA_SECRET: '', DRIFTCHA_CORS: ' ' }), {});
  const options = optionsFromEnv({
    DRIFTCHA_SECRET: 'a',
    DRIFTCHA_SITEVERIFY_SECRET: 'b',
    DRIFTCHA_CORS: 'https://a.example, https://b.example',
    DRIFTCHA_CLIENT_IP_HEADER: 'X-Forwarded-For'
  });
  assert.equal(options.secret, 'a');
  assert.equal(options.siteverifySecret, 'b');
  assert.deepEqual(options.cors, ['https://a.example', 'https://b.example']);
  const from = header =>
    options.clientIp({ headers: { 'x-forwarded-for': header }, socket: { remoteAddress: '10.0.0.1' } });
  assert.equal(from('6.6.6.6, 203.0.113.7'), '203.0.113.7'); // the first entry is the client's own claim
  assert.equal(from(undefined), '10.0.0.1');
  assert.equal(optionsFromEnv({ DRIFTCHA_CORS: '*' }).cors, '*');
  createApi(options).close();
});

test('rounds can be played in either order, and both are needed', async () => {
  const { data: start } = await post('session', {});
  const { session } = start;
  let ch = start.challenge;
  assert.deepEqual(ch.passed, []);

  // A round that doesn't exist is refused and leaves the challenge alone.
  for (const stage of [-1, 2, 0.5, '1', 'length']) {
    const bad = await post('reload', { session, challenge: ch.id, nonces: prove(ch, 'reload'), stage });
    assert.equal(bad.status, 400, String(stage));
  }

  // Switching needs the proof of work of any reload.
  let r = await post('reload', { session, challenge: ch.id, nonces: [1, 2, 3, 4], stage: 1 });
  assert.equal(r.data.result, 'rejected');
  ch.pow = r.data.pow;
  r = await post('reload', { session, challenge: ch.id, nonces: prove(ch, 'reload'), stage: 1 });
  assert.equal(r.data.result, 'reloaded');
  ch = r.data.challenge;
  assert.equal(ch.stage, 1);
  assert.deepEqual(ch.passed, []);

  // Going back and forth brings the same codes, so it adds no difficulty either.
  const color = answers.get(ch.id);
  const mono = answers.get(start.challenge.id);
  for (const [stage, code] of [
    [0, mono],
    [1, color]
  ]) {
    r = await post('reload', { session, challenge: ch.id, nonces: prove(ch, 'reload'), stage });
    ch = r.data.challenge;
    assert.equal(answers.get(ch.id), code);
    assert.equal(ch.pow.bits, start.challenge.pow.bits);
  }

  // The color round alone is not a pass.
  const answer = () =>
    post('verify', { session, challenge: ch.id, answer: answers.get(ch.id), nonces: prove(ch, 'verify') });
  r = await answer();
  assert.equal(r.data.result, 'next');
  assert.equal(r.data.token, undefined);
  ch = r.data.challenge;
  assert.equal(ch.stage, 0);
  assert.deepEqual(ch.passed, [1]);

  // There is no way back to a round that was read.
  r = await post('reload', { session, challenge: ch.id, nonces: prove(ch, 'reload'), stage: 1 });
  assert.equal(r.status, 400);

  r = await answer();
  assert.equal(r.data.result, 'solved');
  assert.equal(typeof r.data.token, 'string');
});

test('switching rounds on an expired challenge still switches', async () => {
  const at = await serve({ minSolveTime: 0, challengeTtl: 40 });
  const { data: start } = await post('session', {}, { at });
  await sleep(60);
  const ch = start.challenge;
  const r = await post('reload', { session: start.session, challenge: ch.id, nonces: [], stage: 1 }, { at });
  assert.equal(r.data.result, 'expired');
  assert.equal(r.data.challenge.stage, 1);
});

test('pass receipts are omitted unless receiptStore is set', async () => {
  const at = await serve(oneRound);
  const solved = await solve(at);
  assert.equal(solved.receipt, undefined);
  assert.equal(solved.message, undefined);
  const res = await fetch(`${at}/receipt/DRIFT-2345-6789`);
  assert.equal(res.status, 404);
  assert.deepEqual(await res.json(), { valid: false, error: 'receipts-disabled' });
});

test('receiptStore issues unique, non-consuming verifiable receipts and messages', async () => {
  const receiptStore = memoryReceiptStore({ max: 2 });
  const at = await serve({
    ...oneRound,
    receiptStore,
    receiptBaseUrl: 'https://driftcha.pages.dev/',
    rateLimit: { attempts: Infinity, sessions: Infinity, receipts: Infinity }
  });

  // Session with a wrong answer, a reload, and an action tag.
  const { data: start } = await post(
    'session',
    { action: 'bot-alpha_7' },
    { at, headers: { Origin: 'https://example.test' } }
  );
  let ch = start.challenge;
  let r = await post(
    'reload',
    { session: start.session, challenge: ch.id, nonces: prove(ch, 'reload') },
    { at }
  );
  ch = r.data.challenge;
  r = await post(
    'verify',
    {
      session: start.session,
      challenge: ch.id,
      answer: wrongAnswer(answers.get(ch.id)),
      nonces: prove(ch, 'verify')
    },
    { at }
  );
  ch = r.data.challenge;
  r = await post(
    'verify',
    { session: start.session, challenge: ch.id, answer: answers.get(ch.id), nonces: prove(ch, 'verify') },
    { at }
  );
  assert.equal(r.data.result, 'solved');
  const first = r.data;
  assert.match(first.receipt, /^DRIFT-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
  assert.ok(first.message.includes(first.receipt));
  assert.ok(first.message.includes('bot-alpha_7'));
  assert.ok(first.message.includes('1 wrong'));
  assert.ok(first.message.includes('1 reload'));
  assert.ok(first.message.includes(`https://driftcha.pages.dev/api/receipt/${first.receipt}`));

  // Spending the single-use pass token does not invalidate the receipt.
  const sv = await post('siteverify', { token: first.token }, { at });
  assert.equal(sv.data.success, true);

  // Path lookup (case-insensitive) and query lookup both work repeatedly.
  const lookup1 = await fetch(`${at}/receipt/${first.receipt.toLowerCase()}`);
  assert.equal(lookup1.status, 200);
  const body1 = await lookup1.json();
  assert.equal(body1.valid, true);
  assert.equal(body1.receipt, first.receipt);
  assert.equal(body1.message, first.message);
  assert.equal(body1.action, 'bot-alpha_7');
  assert.equal(body1.hostname, 'example.test');
  assert.equal(body1.wrong, 1);
  assert.equal(body1.reloads, 1);
  assert.equal(body1.stages, 1);

  const lookup2 = await fetch(`${at}/receipt?code=${first.receipt}`);
  assert.equal(lookup2.status, 200);
  assert.deepEqual(await lookup2.json(), body1);

  // Invalid format and unknown code return 400 / 404.
  const bad = await fetch(`${at}/receipt/NOT-A-CODE`);
  assert.equal(bad.status, 400);
  assert.deepEqual(await bad.json(), { valid: false, error: 'invalid-code' });
  const missing = await fetch(`${at}/receipt/DRIFT-2345-6789`);
  assert.equal(missing.status, 404);
  assert.deepEqual(await missing.json(), { valid: false, error: 'not-found' });

  // Each solve gets its own code, and max=2 prunes the oldest.
  const second = await solve(at);
  const third = await solve(at);
  assert.notEqual(second.receipt, first.receipt);
  assert.notEqual(third.receipt, second.receipt);
  assert.equal((await fetch(`${at}/receipt/${first.receipt}`)).status, 404);
  assert.equal((await fetch(`${at}/receipt/${second.receipt}`)).status, 200);
  assert.equal((await fetch(`${at}/receipt/${third.receipt}`)).status, 200);
});

test('receipt lookup is rate limited per client', async () => {
  const receiptStore = memoryReceiptStore();
  const at = await serve({
    ...oneRound,
    receiptStore,
    rateLimit: { attempts: Infinity, sessions: Infinity, receipts: 1 }
  });
  const solved = await solve(at);
  assert.equal((await fetch(`${at}/receipt/${solved.receipt}`)).status, 200);
  const limited = await fetch(`${at}/receipt/${solved.receipt}`);
  assert.equal(limited.status, 429);
  assert.ok(limited.headers.get('retry-after'));
});

test('a receipt store that is down does not cost the pass', async t => {
  t.mock.method(console, 'error', () => {});
  const receiptStore = {
    get: () => null,
    save: () => Promise.reject(new Error('disk full'))
  };
  const solved = await solve(await serve({ ...oneRound, receiptStore }));
  assert.equal(typeof solved.token, 'string');
  assert.equal(solved.receipt, undefined);
  assert.equal(solved.message, undefined);
});
