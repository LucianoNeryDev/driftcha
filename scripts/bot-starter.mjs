#!/usr/bin/env node
// A starting point for an automated solver: it does the whole protocol and leaves
// only the hard part, readCode(), to you.
//   node scripts/bot-starter.mjs                          against the public demo
//   node scripts/bot-starter.mjs http://localhost:8787    against your own server
// The public demo is small and shared: stay within its rate limits.

import { decodeFrame } from '../src/core/codec.js';
import { solvePow } from '../src/pow/pow.js';

const BASE = (process.argv[2] ?? 'https://driftcha.pages.dev').replace(/\/$/, '');

/**
 * Yours to write. `frames` are consecutive frames, oldest first, each a
 * Uint32Array of width × height pixels (0xAABBGGRR). Return `length` digits.
 */
function readCode(frames, { length }) {
  return '0'.repeat(length);
}

async function post(path, body) {
  const res = await fetch(`${BASE}/api/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status} ${data.error}`);
  return data;
}

/** Reads `count` frames of the challenge's stream: u32 length, then the payload. */
async function watch(session, challenge, count) {
  const abort = new AbortController();
  const res = await fetch(`${BASE}/api/stream?session=${session}&challenge=${challenge.id}`, {
    signal: abort.signal
  });
  if (!res.ok) throw new Error(`stream: HTTP ${res.status}`);

  const frames = [];
  let buf = Buffer.alloc(0);
  let startedAt = 0;
  let streamProof = null;
  for await (const chunk of res.body) {
    startedAt ||= Date.now();
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32LE(0)) {
      const size = buf.readUInt32LE(0);
      const pixels = new Uint32Array(challenge.field.width * challenge.field.height);
      streamProof = decodeFrame(buf.subarray(4, 4 + size), pixels);
      frames.push(pixels);
      buf = buf.subarray(4 + size);
    }
    if (frames.length >= count) break;
  }
  abort.abort();
  return { frames: frames.slice(0, count), startedAt, streamProof };
}

const { session, stages, challenge: first } = await post('session', {});
let challenge = first;
let result = 'next';

while (result === 'next') {
  const stage = stages[challenge.stage];
  const { frames, startedAt, streamProof } = await watch(session, challenge, 3 * challenge.fps);
  const answer = readCode(frames, challenge);
  const { pow } = challenge;
  const nonces = await solvePow(pow.verify, pow.bits, pow.count);
  // Answers sent less than 4 s after the first frame are refused unread.
  await new Promise(done => setTimeout(done, Math.max(0, startedAt + 4500 - Date.now())));

  const reply = await post('verify', { session, challenge: challenge.id, answer, nonces, streamProof });
  console.log(`${stage.id}: saw ${frames.length} frames, answered ${answer} → ${reply.result}`);
  result = reply.result;
  challenge = reply.challenge;
}

if (result === 'solved') console.log('You read both rounds. Please send a solver report.');
await fetch(`${BASE}/api/session?session=${session}`, { method: 'DELETE' });
process.exit(0); // the proof-of-work worker would otherwise keep Node.js running
