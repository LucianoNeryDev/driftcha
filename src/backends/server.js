import { FrameDecoder } from '../core/codec.js';

/** An error for a refused request: the server's own words, `status` and `retryAfter` (s). */
async function refusal(res, fallback) {
  const data = await res.json().catch(() => null);
  const retryAfter = Number(res.headers.get('retry-after')) || null;
  return Object.assign(new Error(data?.error || fallback), { status: res.status, retryAfter });
}

/**
 * Frame source fed by the server's binary frame stream (see core/codec.js).
 * Calls `onReady` after the first frame, `onEnd` if the server closes the
 * stream, and `onError` on network failure. Nothing fires after dispose().
 *
 * `setActive(false)` (the renderer calls it when the canvas is out of view or the
 * tab is hidden) closes the stream after `suspendAfter` ms, so an unwatched widget
 * stops downloading up to 0.9 MB/s. `setActive(true)` opens it again; the server
 * then starts a new animation of the same code.
 */
class RemoteSource {
  constructor(url, field, suspendAfter) {
    this.url = url;
    this.width = field.width;
    this.height = field.height;
    this.pixels = new Uint32Array(field.width * field.height);
    this.streamProof = null;
    this.fresh = false;
    this.ready = false;
    this.disposed = false;
    this.ended = false;
    this.onReady = null;
    this.onEnd = null;
    this.onError = null;
    this.suspendAfter = suspendAfter;
    this.suspendTimer = 0;
    this.controller = null;
    this.read();
  }

  async read() {
    const controller = new AbortController();
    this.controller = controller;
    const live = () => !this.disposed && this.controller === controller;
    const decoder = new FrameDecoder();
    try {
      const res = await fetch(this.url, { signal: controller.signal, cache: 'no-store' });
      if (!res.ok || !res.body) {
        const err = await refusal(res, `Frame stream failed (HTTP ${res.status})`);
        if (res.status === 410) return live() && this.end();
        throw err;
      }
      const reader = res.body.getReader();
      for (;;) {
        const { value, done } = await reader.read();
        if (!live()) return;
        if (done) return this.end();
        if (decoder.push(value, this.pixels)) {
          this.streamProof ??= decoder.streamProof;
          this.fresh = true;
          if (!this.ready) {
            this.ready = true;
            this.onReady?.();
          }
        }
      }
    } catch (err) {
      if (live()) {
        this.controller = null;
        this.onError?.(err);
      }
    }
  }

  end() {
    this.ended = true;
    this.controller = null;
    this.onEnd?.();
  }

  setActive(active) {
    clearTimeout(this.suspendTimer);
    this.suspendTimer = 0;
    if (this.disposed || this.ended) return;
    if (active) {
      if (!this.controller) this.read();
    } else if (this.controller) {
      this.suspendTimer = setTimeout(() => {
        this.suspendTimer = 0;
        const { controller } = this;
        this.controller = null; // set first, so the aborted read() sees it is not live
        controller?.abort();
      }, this.suspendAfter);
    }
  }

  frame() {
    if (!this.fresh) return null;
    this.fresh = false;
    return this.pixels;
  }

  dispose() {
    this.disposed = true;
    clearTimeout(this.suspendTimer);
    this.controller?.abort();
    this.controller = null;
  }
}

/**
 * Talks to a Driftcha server (see server/api.js). The server picks the code,
 * renders the noise and streams frames; the answer never reaches the page.
 * @param {{ endpoint?: string, action?: string, suspendAfter?: number, benchmark?: object }} [options] `endpoint`
 *   is the API base URL, default '/api'. `action` names what the check is for ('login',
 *   'comment', …); it is signed into the pass token. `suspendAfter` (ms, default 3000) is how long the
 *   frame stream stays open after the widget is hidden or scrolled out of view.
 *   `benchmark` asks for a single round with these settings (see src/benchmark.js); a pass
 *   then comes with a `message` and a `receipt` code, and without a token.
 */
export function createServerBackend({ endpoint = '/api', action, suspendAfter = 3000, benchmark } = {}) {
  const base = endpoint.replace(/\/+$/, '');
  const abort = new AbortController();
  let session = '';
  let stages = [];
  let current = null;
  let starting = Promise.resolve();

  async function call(path, body) {
    const res = await fetch(`${base}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
      signal: abort.signal
    });
    if (!res.ok) throw await refusal(res, `Server responded with HTTP ${res.status}`);
    const data = await res.json().catch(() => null);
    if (!data) throw Object.assign(new Error('The server sent no JSON'), { status: res.status });
    return data;
  }

  function adopt(challenge) {
    const query = new URLSearchParams({ session, challenge: challenge.id });
    const source = new RemoteSource(`${base}/stream?${query}`, challenge.field, suspendAfter);
    current = { ...challenge, source };
    return {
      id: challenge.id,
      stageIndex: challenge.stage,
      stages,
      passed: challenge.passed,
      length: challenge.length,
      source
    };
  }

  async function open() {
    const data = await call('session', { replace: session || undefined, action, benchmark });
    session = data.session;
    stages = data.stages;
    return adopt(data.challenge);
  }

  return {
    kind: 'server',

    /** One at a time, so each new session replaces the one before it on the server. */
    start() {
      const next = starting.then(open, open);
      starting = next.catch(() => {});
      return next;
    },

    powParams(action) {
      const pow = current?.pow;
      return pow?.[action] ? { prefix: pow[action], bits: pow.bits, count: pow.count } : null;
    },

    async act(action, payload) {
      let data;
      try {
        const streamProof = action === 'verify' ? (current?.source.streamProof ?? undefined) : undefined;
        data = await call(action, { session, challenge: current?.id, ...payload, streamProof });
      } catch (err) {
        if (err.status !== 404) throw err;
        // The server no longer knows the session (left idle too long, or the server
        // restarted). That is an expired code with one more step: a new session.
        return { result: 'expired', challenge: await this.start(), token: null };
      }
      if (data.result === 'solved') session = ''; // the server has closed it
      if (data.pow && current) current.pow = data.pow; // proofs are single-use; fresh prefixes
      return {
        result: data.result,
        challenge: data.challenge ? adopt(data.challenge) : null,
        token: data.token ?? null,
        expiresIn: data.expiresIn ?? null,
        message: data.message ?? null,
        receipt: data.receipt ?? null
      };
    },

    /**
     * Gives up requests still under way and frees the session's slot on the server.
     * Frame sources are disposed by the widget.
     */
    dispose() {
      if (abort.signal.aborted) return;
      abort.abort();
      if (!session) return;
      const query = new URLSearchParams({ session });
      session = '';
      // `keepalive` lets it finish when the page is being left. Best effort: a session
      // that is not closed times out on the server.
      fetch(`${base}/session?${query}`, { method: 'DELETE', keepalive: true }).catch(() => {});
    }
  };
}
