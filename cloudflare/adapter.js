/**
 * Runs the mock server's Node middleware (server/api.js) on a fetch() `Request`, for
 * Cloudflare Workers with `nodejs_compat`. Only what the API actually uses of Node's
 * request and response objects is provided.
 */
import { EventEmitter } from 'node:events';

const BODY_LIMIT = 8192; // the API's own limit; checked here before the body is buffered
const STREAM_BUFFER = 256 * 1024; // bytes queued for a slow viewer before frames are dropped

class Response_ extends EventEmitter {
  headersSent = false;
  destroyed = false;
  writableFinished = false;
  #status = 200;
  #headers = new Headers();
  #stream = null; // the stream's controller, once write() was used
  #reply;

  constructor(reply) {
    super();
    this.#reply = reply;
  }

  setHeader(name, value) {
    this.#headers.set(name, String(value));
  }

  writeHead(status, headers = {}) {
    this.#status = status;
    for (const [name, value] of Object.entries(headers)) this.setHeader(name, value);
    this.headersSent = true;
    return this;
  }

  /** Streams the response. Returns false when the viewer is behind, until 'drain'. */
  write(chunk) {
    if (this.destroyed || this.writableFinished) return false;
    if (!this.#stream) this.#open();
    this.#stream.enqueue(new Uint8Array(chunk)); // a copy: the caller may reuse its buffer
    return this.#stream.desiredSize > 0;
  }

  end(body) {
    if (this.destroyed || this.writableFinished) return this;
    this.writableFinished = true;
    this.headersSent = true;
    if (this.#stream) this.#stream.close();
    else
      this.#reply(
        new Response(this.#status === 204 ? null : (body ?? null), {
          status: this.#status,
          headers: this.#headers
        })
      );
    this.emit('close');
    return this;
  }

  /** The client went away. */
  destroy() {
    if (this.destroyed || this.writableFinished) return this;
    this.destroyed = true;
    try {
      this.#stream?.error(new Error('client went away'));
    } catch {
      /* already cancelled */
    }
    if (!this.#stream) this.#reply(new Response(null, { status: 499 }));
    this.emit('close');
    return this;
  }

  #open() {
    const body = new ReadableStream(
      {
        start: controller => {
          this.#stream = controller;
        },
        pull: () => {
          this.emit('drain');
        },
        cancel: () => {
          this.#stream = null;
          this.destroy();
        }
      },
      new ByteLengthQueuingStrategy({ highWaterMark: STREAM_BUFFER })
    );
    this.#reply(new Response(body, { status: this.#status, headers: this.#headers }));
  }
}

/** The request body as text, or null when it is over the limit. */
async function readBody(request) {
  if (!request.body) return '';
  if (Number(request.headers.get('content-length')) > BODY_LIMIT) return null;
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  for await (const chunk of request.body) {
    size += chunk.byteLength;
    if (size > BODY_LIMIT) return null;
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

/**
 * @param {{ middleware: Function }} api from createApi()
 * @param {Request} request
 * @returns {Promise<Response>} resolves as soon as the status and headers are known
 */
export async function handle(api, request) {
  const body = await readBody(request);
  if (body === null) return Response.json({ error: 'request body too large' }, { status: 413 });

  const url = new URL(request.url);
  const headers = Object.fromEntries(request.headers);
  const req = {
    method: request.method,
    url: url.pathname + url.search,
    headers,
    body,
    // Cloudflare's edge sets this header itself, so a visitor cannot choose it.
    socket: { remoteAddress: headers['cf-connecting-ip'] }
  };

  return new Promise((resolve, reject) => {
    const res = new Response_(resolve);
    request.signal?.addEventListener('abort', () => res.destroy());
    api.middleware(req, res).catch(reject);
  });
}
