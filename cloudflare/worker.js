/**
 * The public demo's backend: the mock server inside one Durable Object. The API keeps
 * sessions, limits and spent tokens in memory, so every request has to reach the same
 * instance; the Pages site forwards /api/* to it (see pages/functions/api/).
 */
import { DurableObject } from 'cloudflare:workers';
import { createApi } from '../server/api.js';
import { handle } from './adapter.js';

const MAX_RECEIPTS = 10_000;

/** Keeps the newest benchmark receipts in the object's own database, so codes outlive deploys. */
export function sqliteReceiptStore(sql, max = MAX_RECEIPTS) {
  sql.exec('CREATE TABLE IF NOT EXISTS passes (id INTEGER PRIMARY KEY, code TEXT UNIQUE, record TEXT)');
  return {
    save(record) {
      sql.exec('INSERT INTO passes (code, record) VALUES (?, ?)', record.code, JSON.stringify(record));
      sql.exec('DELETE FROM passes WHERE id <= (SELECT MAX(id) FROM passes) - ?', max);
    },
    get(code) {
      const [row] = sql.exec('SELECT record FROM passes WHERE code = ?', code).toArray();
      return row ? JSON.parse(row.record) : null;
    }
  };
}

export class DriftchaDemo extends DurableObject {
  // Everything else is the reference server's default. Stream caps are lower because one
  // instance is one thread: each viewer costs about 1.5% of a core.
  #api;

  constructor(ctx, env) {
    super(ctx, env);
    this.#api = createApi({
      maxStreams: 32,
      maxStreamsPerIp: 4,
      receiptStore: sqliteReceiptStore(ctx.storage.sql),
      receiptBaseUrl: env?.RECEIPT_BASE_URL ?? 'https://driftcha.pages.dev'
    });
  }

  fetch(request) {
    return handle(this.#api, request);
  }
}

export default {
  fetch: () => new Response('Not found', { status: 404 })
};
