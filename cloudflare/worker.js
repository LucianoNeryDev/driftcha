/**
 * The public demo's backend: the mock server inside one Durable Object. The API keeps
 * sessions, limits and spent tokens in memory, so every request has to reach the same
 * instance; the Pages site forwards /api/* to it (see pages/functions/api/).
 */
import { DurableObject } from 'cloudflare:workers';
import { createApi } from '../server/api.js';
import { handle } from './adapter.js';

export class DriftchaDemo extends DurableObject {
  // Everything else is the reference server's default. These two are lower because one
  // instance is one thread: each viewer costs about 1.5% of a core.
  #api = createApi({ maxStreams: 32, maxStreamsPerIp: 4 });

  fetch(request) {
    return handle(this.#api, request);
  }
}

export default {
  fetch: () => new Response('Not found', { status: 404 })
};
