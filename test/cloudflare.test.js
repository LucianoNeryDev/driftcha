import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApi } from '../server/api.js';
import { handle } from '../cloudflare/adapter.js';
import { FrameDecoder } from '../src/core/codec.js';
import { FIELD } from '../src/config.js';

const post = (path, body, headers = {}) =>
  new Request(`https://demo.test/api/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '192.0.2.1', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body)
  });

async function withApi(options, run) {
  const api = createApi(options);
  try {
    await run(api);
  } finally {
    api.close();
  }
}

test('answers JSON routes through the adapter', () =>
  withApi({}, async api => {
    const health = await handle(api, new Request('https://demo.test/api/health'));
    assert.deepEqual(await health.json(), { ok: true, mode: 'mock' });

    const created = await handle(api, post('session', {}));
    assert.equal(created.status, 200);
    assert.ok((await created.json()).session);

    const bad = await handle(api, post('session', '{not json'));
    assert.equal(bad.status, 400);

    const big = await handle(api, post('session', 'x'.repeat(9000)));
    assert.equal(big.status, 413);
  }));

test('counts clients by CF-Connecting-IP', () =>
  withApi({ rateLimit: { sessions: 1 } }, async api => {
    assert.equal((await handle(api, post('session', {}))).status, 200);
    assert.equal((await handle(api, post('session', {}))).status, 429);
    const other = await handle(api, post('session', {}, { 'CF-Connecting-IP': '192.0.2.2' }));
    assert.equal(other.status, 200);
  }));

test('streams frames and frees the slot when the viewer cancels', () =>
  withApi({ maxStreamsPerIp: 1 }, async api => {
    const open = async () => {
      const { session, challenge } = await (await handle(api, post('session', {}))).json();
      const url = `https://demo.test/api/stream?session=${session}&challenge=${challenge.id}`;
      return handle(api, new Request(url, { headers: { 'CF-Connecting-IP': '192.0.2.1' } }));
    };

    const first = await open();
    assert.equal(first.status, 200);
    const reader = first.body.getReader();
    const decoder = new FrameDecoder();
    const pixels = new Uint32Array(FIELD.width * FIELD.height);
    let frames = 0;
    while (frames < 3) if (decoder.push((await reader.read()).value, pixels)) frames++;

    assert.equal((await open()).status, 429, 'the one slot is taken');
    await reader.cancel();
    const again = await open();
    assert.equal(again.status, 200, 'cancelling freed it');
    await again.body.cancel();
  }));

test('verifies pass receipts through the adapter', async () => {
  const { memoryReceiptStore } = await import('../server/api.js');
  const receiptStore = memoryReceiptStore();
  receiptStore.save({
    code: 'DRIFT-2345-6789',
    message: 'Passed Driftcha (2/2 rounds in 9.1s, 0 wrong, 0 reloads). Code: DRIFT-2345-6789',
    issuedAt: '2026-12-26T00:00:00.000Z',
    solveMs: 9100,
    stages: 2,
    wrong: 0,
    reloads: 0,
    action: 'agent-1',
    hostname: null
  });
  await withApi({ receiptStore }, async api => {
    const res = await handle(api, new Request('https://demo.test/api/receipt/DRIFT-2345-6789'));
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.valid, true);
    assert.equal(body.receipt, 'DRIFT-2345-6789');
    assert.equal(body.action, 'agent-1');
  });
});
