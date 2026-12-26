#!/usr/bin/env node
// Standalone mock server: the API from ./api.js plus the built demo from ../dist.
//   npm run serve          build, then start on http://localhost:8787
//   PORT=3000 npm start    start without rebuilding
//
// HOST                         interface to listen on (all of them by default;
//                              127.0.0.1 keeps it to this machine)
// DRIFTCHA_SECRET              fixed HMAC key for pass tokens (random per process otherwise)
// DRIFTCHA_SITEVERIFY_SECRET   callers of /api/siteverify must send this as `secret`
// DRIFTCHA_BIND_SESSION_TO_IP  require the opening client's address (default true)
// DRIFTCHA_BIND_TOKEN_TO_IP    require clientIp at siteverify (default false)
// DRIFTCHA_MAX_WRONG_ANSWERS   misses before the session ends (default 5, Infinity disables)
// DRIFTCHA_CORS                other origins that may use the widget endpoints, comma
//                              separated (https://a.example,https://b.example), or *
// DRIFTCHA_CLIENT_IP_HEADER    behind a reverse proxy: the header it puts the client
//                              address in, such as x-real-ip. Only set it when every
//                              request comes through that proxy, or clients can lie.

import http from 'node:http';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApi, memoryReceiptStore } from './api.js';
import { optionsFromEnv } from './env.js';
import { createStatic } from './static.js';

const ROOT = resolve(fileURLToPath(new URL('../dist', import.meta.url)));
const PORT = Number(process.env.PORT) || 8787;
const HOST = process.env.HOST || undefined;

const api = createApi({ receiptStore: memoryReceiptStore(), ...optionsFromEnv(process.env) });
const serveStatic = createStatic(ROOT);

const server = http.createServer((req, res) => api.middleware(req, res, () => serveStatic(req, res)));

server.on('error', err => {
  console.error(`Driftcha mock server could not start: ${err.message}`);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`Driftcha mock server running at http://${HOST ?? 'localhost'}:${PORT}`);
  if (!HOST) console.log('Listening on all network interfaces; set HOST=127.0.0.1 to keep it local.');
  if (!existsSync(resolve(ROOT, 'index.html'))) {
    console.log('dist/ not found: the API works, but run `npm run build` to serve the demo page.');
  }
});

const shutdown = () => {
  api.close();
  server.close(() => process.exit(0));
  server.closeAllConnections?.();
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
