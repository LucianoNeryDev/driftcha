import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApi, memoryReceiptStore } from '../server/api.js';
import { createServerBackend } from '../src/backends/server.js';
import { solvePowSync } from '../src/pow/pow.js';

// The browser side of server mode, run against a real mock server (Node.js has
// fetch and streams, so the backend and its frame source work here unchanged).

const servers = [];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function serve(options = {}) {
  const state = { answers: new Map(), sessions: [], frames: 0 };
  const api = createApi({
    pow: { bits: 4 },
    minSolveTime: 0,
    onChallenge: c => {
      state.answers.set(c.id, c.code);
      if (!state.sessions.includes(c.session)) state.sessions.push(c.session);
    },
    onFrame: () => state.frames++,
    ...options
  });
  const server = http.createServer((req, res) => api.middleware(req, res, () => res.writeHead(404).end()));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  servers.push({ api, server });
  return { ...state, state, api, endpoint: `http://127.0.0.1:${server.address().port}/api` };
}

after(() => {
  for (const { api, server } of servers) {
    api.close();
    server.closeAllConnections();
    server.close();
  }
});

const ready = source =>
  source.ready
    ? Promise.resolve()
    : new Promise((resolve, reject) => {
        source.onReady = resolve;
        source.onError = reject;
        source.onEnd = () => reject(new Error('stream ended'));
      });

const prove = (backend, action) => {
  const { prefix, bits, count } = backend.powParams(action);
  return solvePowSync(prefix, bits, count);
};

test('plays a session through the server', async () => {
  const { endpoint, answers } = await serve();
  const backend = createServerBackend({ endpoint });
  let challenge = await backend.start();
  assert.equal(challenge.stageIndex, 0);
  assert.equal(challenge.stages.length, 2);
  await ready(challenge.source);
  assert.ok(challenge.source.frame() instanceof Uint32Array);

  let outcome = await backend.act('verify', { answer: '0000', nonces: [1, 2, 3, 4] });
  assert.equal(outcome.result, 'rejected');

  for (const expected of ['next', 'solved']) {
    challenge.source.dispose();
    outcome = await backend.act('verify', {
      answer: answers.get(challenge.id),
      nonces: prove(backend, 'verify')
    });
    assert.equal(outcome.result, expected);
    if (outcome.challenge) challenge = outcome.challenge;
  }
  assert.equal(typeof outcome.token, 'string');
  assert.equal(outcome.expiresIn, 120_000);
  challenge.source.dispose();
  backend.dispose();
});

test('the frame stream closes while the widget is unseen and reopens after', async () => {
  const { endpoint, state } = await serve();
  const backend = createServerBackend({ endpoint, suspendAfter: 40 });
  const { source } = await backend.start();
  await ready(source);

  // A short absence (scrolling past) keeps the stream.
  source.setActive(false);
  await sleep(10);
  source.setActive(true);
  await sleep(80);
  let before = state.frames;
  await sleep(120);
  assert.ok(state.frames > before, 'still streaming after a short absence');

  // A longer one closes it: the server stops rendering frames for it.
  source.setActive(false);
  await sleep(150);
  before = state.frames;
  await sleep(200);
  assert.equal(state.frames, before, 'no frames while unseen');

  // Seen again: the stream comes back, without an error or an end.
  let trouble = null;
  source.onError = source.onEnd = err => (trouble = err ?? 'ended');
  source.frame();
  source.setActive(true);
  await sleep(250);
  assert.equal(trouble, null);
  assert.ok(state.frames > before);
  assert.ok(source.frame() instanceof Uint32Array);

  source.dispose();
  before = state.frames;
  await sleep(150);
  assert.ok(state.frames - before <= 2, 'disposing closes the stream');
  backend.dispose();
});

test('a session the server dropped becomes an expired code, not an error', async () => {
  const { endpoint, state, api } = await serve();
  const backend = createServerBackend({ endpoint });
  const first = await backend.start();
  first.source.dispose();
  const nonces = prove(backend, 'reload');

  api.close(); // forgets every session, as an idle timeout or a restart would
  const outcome = await backend.act('reload', { nonces });
  assert.equal(outcome.result, 'expired');
  assert.equal(outcome.challenge.stageIndex, 0);
  assert.notEqual(outcome.challenge.id, first.id);
  assert.equal(state.sessions.length, 2);

  // The new session is usable.
  outcome.challenge.source.dispose();
  const next = await backend.act('reload', { nonces: prove(backend, 'reload') });
  assert.equal(next.result, 'reloaded');
  next.challenge.source.dispose();
  backend.dispose();
});

test('overlapping starts leave one session on the server', async () => {
  const { endpoint, state } = await serve();
  const backend = createServerBackend({ endpoint });
  const [a, b] = await Promise.all([backend.start(), backend.start()]);
  a.source.dispose();
  b.source.dispose();
  assert.equal(state.sessions.length, 2);

  // The first session was replaced by the second, so it no longer holds a slot.
  const res = await fetch(`${endpoint}/reload`, {
    method: 'POST',
    body: JSON.stringify({ session: state.sessions[0], challenge: a.id, nonces: [] })
  });
  assert.equal(res.status, 404);
  backend.dispose();
});

test('dispose gives up a request under way', async () => {
  const { endpoint } = await serve();
  const backend = createServerBackend({ endpoint });
  const pending = backend.start();
  backend.dispose();
  await assert.rejects(pending, { name: 'AbortError' });
});

test('a refused stream reports an error with its status', async () => {
  const { endpoint } = await serve({ rateLimit: { streams: 1 } });
  const backend = createServerBackend({ endpoint });
  const first = await backend.start();
  await ready(first.source);
  first.source.dispose();
  const outcome = await backend.act('reload', { nonces: prove(backend, 'reload') });
  await assert.rejects(ready(outcome.challenge.source), { status: 429 });
  backend.dispose();
});

test('dispose closes the session on the server', async () => {
  const { endpoint, state } = await serve({ maxSessionsPerIp: 1 });
  const backend = createServerBackend({ endpoint, action: 'login' });
  const challenge = await backend.start();
  challenge.source.dispose();
  backend.dispose();
  backend.dispose(); // twice is fine
  await sleep(100);

  const next = createServerBackend({ endpoint });
  (await next.start()).source.dispose(); // the only slot is free again
  assert.equal(state.sessions.length, 2);
  next.dispose();
});

test('a refused request carries the wait time', async () => {
  const { endpoint } = await serve({ rateLimit: { sessions: 1 } });
  const backend = createServerBackend({ endpoint });
  (await backend.start()).source.dispose();
  await assert.rejects(backend.start(), err => err.status === 429 && err.retryAfter > 0);
  backend.dispose();
});

test('switches rounds through the server', async () => {
  const { endpoint, answers } = await serve();
  const backend = createServerBackend({ endpoint });
  let challenge = await backend.start();
  assert.deepEqual(challenge.passed, []);
  challenge.source.dispose();
  ({ challenge } = await backend.act('reload', { nonces: prove(backend, 'reload'), stage: 1 }));
  assert.equal(challenge.stageIndex, 1);
  challenge.source.dispose();
  ({ challenge } = await backend.act('verify', {
    answer: answers.get(challenge.id),
    nonces: prove(backend, 'verify')
  }));
  assert.equal(challenge.stageIndex, 0);
  assert.deepEqual(challenge.passed, [1]);
  challenge.source.dispose();
  backend.dispose();
});

test('plays a benchmark round and passes its message on', async () => {
  const { endpoint, answers } = await serve({ receiptStore: memoryReceiptStore() });
  const backend = createServerBackend({ endpoint, benchmark: { digits: 5 } });
  const challenge = await backend.start();
  assert.equal(challenge.length, 5);
  challenge.source.dispose();
  const outcome = await backend.act('verify', {
    answer: answers.get(challenge.id),
    nonces: prove(backend, 'verify')
  });
  assert.equal(outcome.result, 'solved');
  assert.equal(outcome.token, null);
  assert.ok(outcome.message.includes(outcome.receipt));
  backend.dispose();
});

test('exhausting the wrong-answer budget restarts the widget at round one', async () => {
  const { endpoint, state } = await serve({ maxWrongAnswers: 1 });
  const backend = createServerBackend({ endpoint });
  const first = await backend.start();
  first.source.dispose();
  const outcome = await backend.act('verify', { answer: '0000', nonces: prove(backend, 'verify') });
  assert.equal(outcome.result, 'expired');
  assert.equal(outcome.challenge.stageIndex, 0);
  assert.deepEqual(outcome.challenge.passed, []);
  assert.equal(state.sessions.length, 2);
  outcome.challenge.source.dispose();
  backend.dispose();
});

test('server backend returns the proof from a later frame after closing its stream', async () => {
  const { endpoint, answers } = await serve({ minSolveTime: 150 });
  const backend = createServerBackend({ endpoint });
  const challenge = await backend.start();
  try {
    await ready(challenge.source);
    const deadline = Date.now() + 3000;
    while (!challenge.source.streamProof && Date.now() < deadline) await sleep(20);
    assert.ok(challenge.source.streamProof);
    challenge.source.dispose();
    await sleep(160);
    const result = await backend.act('verify', {
      answer: answers.get(challenge.id),
      nonces: prove(backend, 'verify')
    });
    assert.equal(result.result, 'next');
    assert.equal(result.challenge.source.streamProof, null);
    result.challenge.source.dispose();
  } finally {
    challenge.source.dispose();
    backend.dispose();
  }
});
