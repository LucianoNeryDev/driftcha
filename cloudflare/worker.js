/**
 * The public demo's backend: the mock server inside one Durable Object. The API keeps
 * sessions, limits and spent tokens in memory, so every request has to reach the same
 * instance; the Pages site forwards /api/* to it (see pages/functions/api/).
 */
import { DurableObject } from 'cloudflare:workers';
import { createApi } from '../server/api.js';
import { handle } from './adapter.js';

const MAX_RECEIPTS = 10_000;

/**
 * Keeps the most recent agent pass receipts in the Durable Object's SQLite database so
 * codes survive redeploys and restarts and can be verified without spending the token.
 */
export function sqliteReceiptStore(sql, max = MAX_RECEIPTS) {
  sql.exec(`
    CREATE TABLE IF NOT EXISTS receipts (
      code TEXT PRIMARY KEY,
      message TEXT NOT NULL,
      issued_at TEXT NOT NULL,
      solve_ms INTEGER NOT NULL,
      stages INTEGER NOT NULL,
      wrong INTEGER NOT NULL,
      reloads INTEGER NOT NULL,
      action TEXT,
      hostname TEXT
    )
  `);
  return {
    save(record) {
      sql.exec(
        `INSERT INTO receipts (code, message, issued_at, solve_ms, stages, wrong, reloads, action, hostname)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        record.code,
        record.message,
        record.issuedAt,
        record.solveMs,
        record.stages,
        record.wrong,
        record.reloads,
        record.action ?? null,
        record.hostname ?? null
      );
      sql.exec(
        `DELETE FROM receipts WHERE rowid <= (
           SELECT rowid FROM receipts ORDER BY rowid DESC LIMIT 1 OFFSET ?
         )`,
        max
      );
    },
    get(code) {
      const row = sql
        .exec(
          `SELECT code, message, issued_at, solve_ms, stages, wrong, reloads, action, hostname
           FROM receipts WHERE code = ?`,
          code
        )
        .toArray()[0];
      if (!row) return null;
      return {
        code: row.code,
        message: row.message,
        issuedAt: row.issued_at,
        solveMs: row.solve_ms,
        stages: row.stages,
        wrong: row.wrong,
        reloads: row.reloads,
        action: row.action ?? null,
        hostname: row.hostname ?? null
      };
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
