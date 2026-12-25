// "Bots welcome": plays one round against the server and shows what went over the wire.
import { FrameDecoder } from '../src/core/codec.js';
import { solvePow } from '../src/pow/pow.js';
import { panels } from './controls.js';
import { setCode } from './highlight.js';
import { surface } from './field.js';

const $ = id => document.getElementById(id);
const ANSWER = '0000';
const WATCH_MS = 4300; // the server refuses answers sent within 4 s of the first frame

const short = text => `${text.slice(0, 8)}…`;
const json = value =>
  JSON.stringify(value, null, 2).replace(
    /\[\s+([^[\]{}]*?)\s+\]/g,
    (_, list) => `[${list.replace(/\s+/g, ' ')}]`
  );

const OUTCOMES = {
  wrong: 'wrong, as expected.',
  next: 'next. 0000 was the code: a one in ten thousand draw.',
  early: 'early. the frames came late, so the answer was not read. run it again.',
  expired: 'expired. run it again.',
  rejected: 'rejected. the proof of work was not accepted.'
};

export function mountTrace(api, serverAvailable) {
  const run = $('trace-run');
  const result = $('trace-result');
  const steps = [...$('track').children];
  const showPanel = panels($('trace'));
  const view = surface($('trace-field'));
  const kilobytes = bytes => `${(bytes / 1000).toFixed(0)} kB`;

  function step(index, tab) {
    steps.forEach((item, i) => item.classList.toggle('is-done', i <= index));
    if (tab) showPanel(tab);
  }

  async function post(path, body) {
    const res = await fetch(`${api}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(`${path}: HTTP ${res.status}, ${data.error}`);
    return data;
  }

  /** Watches the stream for WATCH_MS after its first frame. */
  async function watch(session, challenge) {
    const abort = new AbortController();
    const res = await fetch(`${api}/stream?session=${session}&challenge=${challenge.id}`, {
      signal: abort.signal
    });
    if (!res.ok) throw new Error(`stream: HTTP ${res.status}`);
    const reader = res.body.getReader();
    const decoder = new FrameDecoder();
    const frameSize = 5 + Math.ceil((challenge.field.width * challenge.field.height) / 8);
    let bytes = 0;
    let startedAt = 0;
    while (!startedAt || performance.now() - startedAt < WATCH_MS) {
      const { done, value } = await reader.read();
      if (done) break;
      startedAt ||= performance.now();
      bytes += value.length;
      if (decoder.push(value, view.px)) view.paint();
      $('reply-stream').textContent = `${Math.floor(bytes / frameSize)} frames, ${kilobytes(bytes)}`;
    }
    abort.abort();
    return Math.floor(bytes / frameSize);
  }

  async function play() {
    let session;
    const startedAt = performance.now();
    try {
      result.textContent = 'asking for a session…';
      step(0, 'trace-session');
      const opened = await post('session', { action: 'demo' });
      session = opened.session;
      const { challenge } = opened;
      const { pow } = challenge;
      setCode(
        $('reply-session'),
        json({
          session: short(session),
          stages: opened.stages.map(stage => stage.id),
          challenge: { ...challenge, pow: { bits: pow.bits, count: pow.count, verify: short(pow.verify) } }
        })
      );
      await new Promise(done => setTimeout(done, 900)); // long enough to see the reply

      result.textContent = 'watching the frames and solving the proof of work…';
      step(1, 'trace-stream');
      const [frames, nonces] = await Promise.all([
        watch(session, challenge),
        solvePow(pow.verify, pow.bits, pow.count)
      ]);

      step(2, 'trace-verify');
      const body = { session, challenge: challenge.id, answer: ANSWER, nonces };
      setCode(
        $('request-verify'),
        `POST /api/verify\ncontent-type: application/json\n\n${json({ ...body, session: short(session) })}`
      );
      const reply = await post('verify', body);
      setCode(
        $('reply-verify'),
        json({
          result: reply.result,
          ...(reply.challenge && {
            challenge: {
              id: reply.challenge.id,
              stage: reply.challenge.stage,
              pow: { bits: reply.challenge.pow.bits, count: reply.challenge.pow.count }
            }
          })
        })
      );
      const seconds = ((performance.now() - startedAt) / 1000).toFixed(1);
      result.textContent = `${OUTCOMES[reply.result] ?? reply.result} ${frames} frames, ${seconds} s.`;
    } catch (error) {
      result.textContent = /429/.test(error.message)
        ? 'too many requests from your address. wait a minute.'
        : `failed. ${error.message}`;
    } finally {
      if (session) fetch(`${api}/session?session=${session}`, { method: 'DELETE' }).catch(() => {});
    }
  }

  if (!serverAvailable) {
    run.disabled = true;
    result.textContent = 'there is no server behind this copy of the page. npm run dev starts one.';
    return;
  }
  run.addEventListener('click', async () => {
    if (run.getAttribute('aria-disabled') === 'true') return;
    run.setAttribute('aria-disabled', 'true');
    await play();
    run.removeAttribute('aria-disabled');
  });
}
