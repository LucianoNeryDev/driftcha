// Type declarations for the Driftcha mock server.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { BenchmarkSettings, PowConfig, Stage } from '../src/index.js';

export interface RateLimit {
  /** Window length in ms. Default 60000. */
  window: number;
  /** Verify + reload requests per window. Default 20; `Infinity` disables. */
  attempts: number;
  /** New sessions per window. Default 10; `Infinity` disables. */
  sessions: number;
  /** Frame stream opens per window. Default 60; `Infinity` disables. */
  streams: number;
  /** Receipt lookups per window. Default 60; `Infinity` disables. */
  receipts: number;
}

export interface ApiOptions {
  stages?: readonly Stage[];
  /** Digits per code. Default 4. */
  length?: number;
  pow?: Partial<PowConfig>;
  /** Stream frame rate. Default 30. */
  fps?: number;
  /** HMAC key for pass tokens. Random per process when unset. */
  secret?: string;
  /** Challenge lifetime in ms. Default 5 minutes. */
  challengeTtl?: number;
  /** Idle session lifetime in ms. Default 15 minutes. */
  sessionTtl?: number;
  /** Pass token lifetime in ms. Default 2 minutes. */
  tokenTtl?: number;
  maxSessions?: number;
  maxSessionsPerIp?: number;
  /** End the session after this many wrong answers across all rounds. Default 5, Infinity disables. */
  maxWrongAnswers?: number;
  /** Require the opening client's IPv4 address or IPv6 /64 for session requests. Default true. */
  bindSessionToIp?: boolean;
  /** Require the opening client's address at token verification too. Default false. */
  bindTokenToIp?: boolean;
  maxStreams?: number;
  /** Concurrent frame streams per client. Default 16. */
  maxStreamsPerIp?: number;
  /**
   * When set, `POST /api/siteverify` answers only callers that send the same string as
   * `secret` in the body. Unset: anyone who can reach the endpoint can spend a token.
   */
  siteverifySecret?: string;
  /** Where spent pass tokens are remembered. Default: `memoryTokenStore()`. */
  tokenStore?: TokenStore;
  /**
   * Turns on benchmark sessions (the agent page) and keeps the receipts they earn.
   * `POST /api/session` then takes `benchmark` settings; a pass gives a `message` and a
   * `receipt` code for `GET /api/receipt/:code`, and no token. Off by default.
   */
  receiptStore?: ReceiptStore;
  /** Where this server is reached, for the link in the pass message. */
  receiptBaseUrl?: string;
  /**
   * Other origins whose pages may use the widget endpoints (never `siteverify`):
   * `'*'`, an origin, a list of origins, or a function. Unset: same origin only.
   */
  cors?: string | readonly string[] | ((origin: string) => boolean | Promise<boolean>);
  /**
   * Minimum ms between a challenge's first streamed frame and an accepted answer.
   * At least half that time must be spent streaming, excluding reconnect gaps and
   * counting at most two frame periods between writes. The widget returns the
   * streamProof from a later frame. Early answers or missing proofs get
   * `result: 'early'` without being checked. Default 4000. 0 disables both checks.
   */
  minSolveTime?: number;
  /**
   * Sliding-window limits per client (an IPv4 address or an IPv6 /64); over the limit
   * answers HTTP 429 with Retry-After.
   */
  rateLimit?: Partial<RateLimit>;
  /**
   * Client address used for the per-IP limits and proof-of-work penalties.
   * Default: the socket's remote address. Behind a reverse proxy, read the proxy's
   * client-address header here, or every visitor shares one IP. The result goes
   * through `clientKey`, so IPv6 addresses are counted per /64.
   */
  clientIp?: (req: IncomingMessage) => string;
  /** Called with every new challenge, answer included. For tests and inspection only. */
  onChallenge?: (info: { session: string; id: string; stage: number; code: string }) => void;
  /**
   * Called after each streamed frame with the pixel → shape-layer map (0 =
   * background). The array is reused; copy it to keep it. Reveals where the
   * digits are: for tests and inspection only.
   */
  onFrame?: (info: { challenge: string; index: number; owner: Uint8Array }) => void;
}

/** Remembers spent pass tokens. Share one between processes that share a `secret`. */
export interface TokenStore {
  /**
   * True for the first claim of `id`, false for every later one, at least until
   * `expiresAt` (ms since the epoch). Must be atomic, like Redis `SET NX PXAT`.
   */
  claim(id: string, expiresAt: number): boolean | Promise<boolean>;
}

/** One passed benchmark. */
export interface ReceiptRecord {
  code: string;
  message: string;
  issuedAt: string;
  /** From the first frame to the right answer, wrong answers included. */
  solveMs: number;
  wrong: number;
  reloads: number;
  settings: BenchmarkSettings;
}

/** Keeps benchmark receipts for `GET /api/receipt/:code`. */
export interface ReceiptStore {
  save(record: ReceiptRecord): void | Promise<void>;
  get(code: string): ReceiptRecord | null | Promise<ReceiptRecord | null>;
}

export type TokenError =
  | 'invalid-token'
  | 'expired-token'
  | 'already-used'
  | 'action-mismatch'
  | 'hostname-mismatch'
  | 'client-mismatch';

export type TokenResult =
  | {
      success: true;
      challengeId: string;
      issuedAt: string;
      /** The `action` the widget was set up with, or `null`. */
      action: string | null;
      /**
       * Host name from the Origin header of the page that started the session, or `null`.
       * Browsers set it truthfully; a script can send any value.
       */
      hostname: string | null;
    }
  | { success: false; error: TokenError };

export interface TokenExpectations {
  /** Refuse (without spending) a token made for another action. */
  action?: string;
  /** Refuse (without spending) a token earned on another host name. */
  hostname?: string;
  /** Required for IP-bound tokens. Supply the form submitter's address from a trusted source. */
  clientIp?: string;
}

export interface Api {
  /**
   * Handles `/api/*` routes and calls `next()` for anything else. Reads the JSON body
   * itself, or uses `req.body` when a body parser ran first.
   */
  middleware(req: IncomingMessage, res: ServerResponse, next?: () => void): Promise<void>;
  /**
   * Checks a pass token and spends it: `POST /api/siteverify` without the HTTP request,
   * for a backend in the same process. Rejects only when the `tokenStore` fails.
   */
  verifyToken(token: unknown, expected?: TokenExpectations): Promise<TokenResult>;
  /** Stops timers and open streams. */
  close(): void;
}

/**
 * Creates the mock server. Throws a `RangeError` for settings that cannot work
 * (no stages, `fps` or `pow.bits` out of range, …).
 */
export function createApi(options?: ApiOptions): Api;

/** The default `tokenStore`: spent tokens in this process's memory. */
export function memoryTokenStore(): TokenStore;

/** An in-memory `receiptStore` keeping the most recent `max` receipts (default 10000). */
export function memoryReceiptStore(options?: { max?: number }): ReceiptStore;

/**
 * The key a client address is counted under: an IPv4 address as is (also when
 * IPv4-mapped), an IPv6 address cut to its /64, anything else unchanged.
 */
export function clientKey(address: unknown): string;
