import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { DEFAULT_STAGES, FIELD, POW } from '../src/config.js';
import { Scene } from '../src/core/scene.js';
import { vectorGlyphs } from '../src/core/vector-glyphs.js';
import { secureCode, secureHex } from '../src/core/random.js';
import { encodeFrame } from '../src/core/codec.js';
import { checkPow } from '../src/pow/pow.js';
import { fail, validateChallenge } from '../src/validate.js';
import { readSettings, settingsToQuery, settingsToStage } from '../src/benchmark.js';

/**
 * Driftcha mock server: a zero-dependency reference implementation of the
 * server side. It picks the codes, renders the noise and streams the frames,
 * hands out single-use proof-of-work prefixes, checks answers and proofs, and
 * issues signed pass tokens that a site backend can verify.
 *
 * All state lives in memory, so it is a mock: fine for development and demos,
 * not for production traffic (no persistence, no clustering, simple limits).
 *
 * Endpoints (all JSON unless noted):
 *   GET  /api/health                                   -> { ok: true }
 *   POST /api/session    { replace?, action? }         -> { session, stages, challenge }
 *   DELETE /api/session?session=                       -> 204, the session's slot is free again
 *   GET  /api/stream?session=&challenge=               -> binary frame stream
 *   POST /api/verify     { session, challenge, answer, nonces, streamProof? }
 *   POST /api/reload     { session, challenge, nonces, stage? }
 *        -> { result: 'wrong' | 'next' | 'solved' | 'reloaded' | 'expired' | 'rejected' | 'early',
 *             challenge?, pow?, token?, expiresIn?, message?, receipt? }
 *   POST /api/siteverify { token, secret?, action?, hostname?, clientIp? }
 *        -> { success, challengeId?, issuedAt?, action?, hostname?, error? }
 *   GET  /api/receipt/:code  (or /api/receipt?code=)
 *        -> { valid, code?, message?, issuedAt?, solveMs?, wrong?, reloads?, settings?, error? }
 *
 * With a `receiptStore`, POST /api/session also takes `benchmark`: settings from
 * src/benchmark.js for a single round. Passing it earns a message with a receipt code
 * instead of a token: whoever opens the session picks how hard it is.
 *
 * Session, verify, reload and stream requests are rate limited per client (HTTP 429
 * with Retry-After). Answers need `minSolveTime` since the challenge's first frame
 * and half that in streamed frames, or get `result: 'early'` unread. A client is an
 * IPv4 address or an IPv6 /64, since one IPv6 subscriber usually owns a whole /64.
 *
 * `middleware(req, res, next)` works with node:http, Connect, Express and Vite.
 */

const DEFAULTS = {
  stages: DEFAULT_STAGES,
  length: 4,
  fps: 30,
  challengeTtl: 5 * 60_000,
  sessionTtl: 15 * 60_000,
  tokenTtl: 2 * 60_000,
  maxSessions: 1000,
  maxSessionsPerIp: 30,
  maxWrongAnswers: 5,
  bindSessionToIp: true,
  bindTokenToIp: false,
  maxStreams: 64,
  maxStreamsPerIp: 16,
  // Minimum ms since the first frame, at least half spent streaming. 0 disables both.
  minSolveTime: 4000,
  // Sliding-window limits per client: verify + reload requests, new sessions,
  // frame stream opens (each one builds a fresh noise scene, about 10 ms of CPU),
  // and receipt lookups.
  rateLimit: { window: 60_000, attempts: 20, sessions: 10, streams: 60, receipts: 60 },
  // Who the limits and PoW penalties apply to. Behind a reverse proxy, read the
  // proxy's client-address header here, or every visitor shares one IP.
  clientIp: req => req.socket?.remoteAddress ?? 'unknown',
  secret: undefined, // HMAC key for pass tokens; random per process when unset
  // When set, POST /api/siteverify answers only callers that send it as `secret`.
  siteverifySecret: undefined,
  // Remembers which pass tokens were spent; see memoryTokenStore().
  tokenStore: undefined,
  // Keeps the receipts of passed benchmark sessions (the agent page). See
  // memoryReceiptStore(). Unset: there are no benchmark sessions.
  receiptStore: undefined,
  // Where this server is reached, for the link in the pass message ('https://driftcha.pages.dev').
  receiptBaseUrl: undefined,
  // Other origins whose pages may use the widget endpoints: '*', an origin, a list of
  // origins, or origin => boolean. Unset: same origin only (no CORS headers).
  cors: undefined,
  onChallenge: undefined, // ({ session, id, stage, code }) => void. Tests/inspection only.
  // ({ challenge, index, owner }) => void, after each streamed frame. `owner` maps
  // every pixel to 0 (background) or a shape layer id and is reused, so copy it.
  // Tests/inspection only: it reveals where the digits are.
  onFrame: undefined
};

const RETIRE_GRACE = 2000; // ms a replaced challenge keeps streaming while the client switches
const BODY_LIMIT = 8192; // bytes of JSON a request may carry
const BODY_DRAIN = 1 << 20; // bytes of an oversized body read and dropped before hanging up
const BENCHMARK_TTL = 10 * 60_000; // agents that look at screenshots take minutes per code
const TOKEN_LIMIT = 1024; // characters; real tokens are about 250
const ACTION = /^[\w.:/-]{1,64}$/; // what a session's `action` may look like
const RECEIPT_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // 32 unambiguous chars
const RECEIPT_CODE = /^DRIFT-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/;

function receiptCode() {
  const bytes = randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i++) out += RECEIPT_ALPHABET[bytes[i] & 31];
  return `DRIFT-${out.slice(0, 4)}-${out.slice(4)}`;
}

/**
 * The key limits and penalties are counted under. IPv4 addresses (also when written
 * as IPv4-mapped IPv6) count one by one. IPv6 addresses are cut to their /64: one
 * subscriber normally controls all 2^64 addresses in it, so counting them one by
 * one would be no limit at all. Anything that is not an IP address is used as is.
 */
export function clientKey(address) {
  let ip = String(address ?? '').trim();
  const zone = ip.indexOf('%');
  if (zone >= 0) ip = ip.slice(0, zone);
  if (isIP(ip) !== 6) return ip || 'unknown';

  // Expand both spellings of IPv4-mapped addresses before taking an IPv6 prefix.
  if (ip.includes('.')) {
    const split = ip.lastIndexOf(':') + 1;
    const [a, b, c, d] = ip.slice(split).split('.').map(Number);
    ip = ip.slice(0, split) + (a * 256 + b).toString(16) + ':' + (c * 256 + d).toString(16);
  }
  const [head, tail] = ip.split('::');
  const groups = head ? head.split(':') : [];
  if (tail !== undefined) {
    const rest = tail ? tail.split(':') : [];
    while (groups.length + rest.length < 8) groups.push('0');
    groups.push(...rest);
  }
  const words = groups.map(g => parseInt(g, 16));
  if (words[5] === 0xffff && words.slice(0, 5).every(n => n === 0)) {
    return [words[6] >> 8, words[6] & 255, words[7] >> 8, words[7] & 255].join('.');
  }
  const prefix = words.slice(0, 4).map(n => n.toString(16));
  return `${prefix.join(':')}::/64`;
}

/**
 * The default `tokenStore`: spent tokens in this process's memory. Several processes
 * sharing one `secret`, or a restart with a fixed one, need a shared store instead, or a
 * token could be spent once per process. A store has one method:
 *
 *   claim(id, expiresAt) => boolean | Promise<boolean>
 *
 * It returns true for the first claim of an id and false for every later one, at least
 * until `expiresAt` (ms since the epoch). It must be atomic, like Redis `SET NX PXAT`.
 */
export function memoryTokenStore() {
  const used = new Map(); // token id -> expiry
  let sweptAt = 0;
  return {
    claim(id, expiresAt) {
      const now = Date.now();
      if (now - sweptAt > 30_000) {
        sweptAt = now;
        for (const [key, exp] of used) if (now >= exp) used.delete(key);
      }
      if (used.has(id)) return false;
      used.set(id, expiresAt);
      return true;
    }
  };
}

/**
 * The simplest `receiptStore`: the newest `max` receipts, in this process. Back it with
 * a database if codes should outlive a restart.
 */
export function memoryReceiptStore({ max = 10_000 } = {}) {
  const records = new Map(); // code -> record (insertion order = oldest first)
  return {
    save(record) {
      records.set(record.code, record);
      if (records.size > max) records.delete(records.keys().next().value);
    },
    get(code) {
      return records.get(code) ?? null;
    }
  };
}

/** Turns the `cors` option into `origin => boolean`; null when it is off. */
function originCheck(cors) {
  if (cors === undefined || cors === null || cors === false) return null;
  if (typeof cors === 'function') return cors;
  if (cors === '*') return () => true;
  const list = Array.isArray(cors) ? cors : [cors];
  for (const origin of list) {
    let exact = false;
    try {
      exact = new URL(origin).origin === origin;
    } catch {
      /* not a URL */
    }
    // 'https://example.com/' would silently never match a browser's Origin header.
    if (!exact) fail(`cors: ${JSON.stringify(origin)} is not an origin like 'https://example.com'`);
  }
  const allowed = new Set(list);
  return origin => allowed.has(origin);
}

/** The host name in a request's Origin header, or null. */
function originHost(req) {
  try {
    return new URL(req.headers.origin).hostname.slice(0, 253) || null;
  } catch {
    return null;
  }
}

/** Compares secrets of any length without giving away how much of them matched. */
function sameSecret(given, expected) {
  if (typeof given !== 'string') return false;
  const digest = text => createHash('sha256').update(text).digest();
  return timingSafeEqual(digest(given), digest(expected));
}

/** Throws on settings that would otherwise only fail later, inside a request. */
function validate(cfg) {
  const positive = name => {
    if (!(Number.isFinite(cfg[name]) && cfg[name] > 0)) fail(`${name} must be a positive number`);
  };
  validateChallenge(cfg);
  if (!(Number.isFinite(cfg.fps) && cfg.fps >= 1 && cfg.fps <= 60)) fail('fps must be 1-60');
  for (const name of [
    'challengeTtl',
    'sessionTtl',
    'tokenTtl',
    'maxSessions',
    'maxSessionsPerIp',
    'maxStreams',
    'maxStreamsPerIp'
  ])
    positive(name);
  if (!(Number.isFinite(cfg.minSolveTime) && cfg.minSolveTime >= 0)) fail('minSolveTime must be >= 0');
  if (cfg.minSolveTime >= cfg.challengeTtl) fail('minSolveTime must be shorter than challengeTtl');
  if (typeof cfg.clientIp !== 'function') fail('clientIp must be a function');
  for (const name of ['bindSessionToIp', 'bindTokenToIp']) {
    if (typeof cfg[name] !== 'boolean') fail(`${name} must be a boolean`);
  }
  if (
    cfg.maxWrongAnswers !== Infinity &&
    !(Number.isSafeInteger(cfg.maxWrongAnswers) && cfg.maxWrongAnswers > 0)
  )
    fail('maxWrongAnswers must be a positive integer or Infinity');
  // An empty string is most likely an environment variable that did not arrive.
  const { siteverifySecret, tokenStore, receiptStore, receiptBaseUrl } = cfg;
  if (siteverifySecret !== undefined && (typeof siteverifySecret !== 'string' || !siteverifySecret))
    fail('siteverifySecret must be a non-empty string');
  if (tokenStore !== undefined && typeof tokenStore?.claim !== 'function')
    fail('tokenStore must have a claim() method');
  if (
    receiptStore !== undefined &&
    (typeof receiptStore?.save !== 'function' || typeof receiptStore?.get !== 'function')
  )
    fail('receiptStore must have save() and get() methods');
  if (receiptBaseUrl !== undefined && (typeof receiptBaseUrl !== 'string' || !receiptBaseUrl.trim()))
    fail('receiptBaseUrl must be a non-empty string');

  const { rateLimit } = cfg;
  if (!(Number.isFinite(rateLimit.window) && rateLimit.window > 0)) fail('rateLimit.window must be positive');
  for (const name of ['attempts', 'sessions', 'streams', 'receipts']) {
    if (rateLimit[name] !== Infinity && !(Number.isSafeInteger(rateLimit[name]) && rateLimit[name] >= 1))
      fail(`rateLimit.${name} must be a positive integer (Infinity disables it)`);
  }
}

function httpError(status, message) {
  return Object.assign(new Error(message), { status, expose: true });
}

function send(res, status, data, headers = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers
  });
  res.end(body);
}

function tooMany(res, waitMs) {
  const seconds = Math.max(1, Math.ceil(waitMs / 1000));
  send(
    res,
    429,
    { error: `Too many attempts. Try again in ${seconds} s.` },
    { 'Retry-After': String(seconds) }
  );
}

const asObject = value => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});

function parseJson(text) {
  try {
    return asObject(JSON.parse(text));
  } catch {
    throw httpError(400, 'invalid JSON');
  }
}

/** The request's JSON body as an object; `{}` when there is none or it is not an object. */
function readJson(req, limit = BODY_LIMIT) {
  // A body parser mounted before this middleware (express.json(), body-parser, …)
  // has already read the stream: use what it left instead of waiting for data
  // that will never come.
  const parsed = req.body;
  if (typeof parsed === 'string' || Buffer.isBuffer(parsed)) {
    if (parsed.length > limit) return Promise.reject(httpError(413, 'request body too large'));
    return Promise.resolve().then(() => (parsed.length ? parseJson(parsed.toString('utf8')) : {}));
  }
  // (An empty object with the stream still unread is a parser that skipped this
  // request, for example over its Content-Type; read the stream as usual then.)
  const consumed = req.readableEnded || req.destroyed;
  if (parsed !== undefined && parsed !== null && (consumed || Object.keys(asObject(parsed)).length)) {
    return Promise.resolve(asObject(parsed));
  }
  if (consumed) return Promise.resolve({});

  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let over = Number(req.headers?.['content-length']) > limit;
    if (over) reject(httpError(413, 'request body too large'));
    req.on('data', chunk => {
      size += chunk.length;
      if (!over && size > limit) {
        over = true;
        chunks.length = 0;
        reject(httpError(413, 'request body too large'));
      }
      // Keep reading (and dropping) a little so the 413 can reach the client, which
      // would otherwise see a reset connection. Past that, hang up.
      if (over) {
        if (size > BODY_DRAIN) req.destroy();
      } else {
        chunks.push(chunk);
      }
    });
    req.on('end', () => {
      if (over) return;
      if (!chunks.length) return resolve({});
      try {
        resolve(parseJson(Buffer.concat(chunks).toString('utf8')));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
    req.on('close', () => reject(httpError(400, 'request aborted')));
  });
}

export function createApi(options = {}) {
  const cfg = {
    ...DEFAULTS,
    ...options,
    pow: { ...POW, ...options.pow },
    rateLimit: { ...DEFAULTS.rateLimit, ...options.rateLimit }
  };
  validate(cfg);
  const allowsOrigin = originCheck(cfg.cors);
  const tokenStore = cfg.tokenStore ?? memoryTokenStore();
  const receiptBaseUrl = cfg.receiptBaseUrl ? cfg.receiptBaseUrl.trim().replace(/\/+$/, '') : '';
  const clientOf = req => clientKey(cfg.clientIp(req));
  const secret = cfg.secret ? Buffer.from(String(cfg.secret)) : randomBytes(32);
  const standard = { stages: cfg.stages, length: cfg.length, ttl: cfg.challengeTtl, settings: null };
  const sessions = new Map(); // id -> { id, ip, action, hostname, game, stage, passed, parked, challenge, touched }
  const clients = new Map(); // client key -> { attempts, sessions, streams, penalties, open }
  let streams = 0;

  const sweeper = setInterval(sweep, 30_000);
  sweeper.unref?.();

  // ---------------------------------------------------------------- clients

  function client(ip) {
    let c = clients.get(ip);
    // `open` counts frame streams running now; the lists are recent events.
    if (!c)
      clients.set(
        ip,
        (c = { attempts: [], sessions: [], streams: [], receipts: [], penalties: [], open: 0 })
      );
    return c;
  }

  /** Sliding-window limiter: records a hit and returns 0, or the ms until a slot frees up. */
  function hit(log, limit, now = Date.now()) {
    const { window } = cfg.rateLimit;
    while (log.length && now - log[0] >= window) log.shift();
    if (!Number.isFinite(limit)) return 0;
    if (log.length >= limit) return log[0] + window - now;
    log.push(now);
    return 0;
  }

  function penalize(ip, bits) {
    client(ip).penalties.push({ at: Date.now(), bits });
  }

  /** Penalties are per IP: a fresh session must not reset the difficulty. */
  function powBits(ip) {
    const c = client(ip);
    const now = Date.now();
    c.penalties = c.penalties.filter(p => now - p.at < cfg.pow.penaltyWindow);
    const extra = c.penalties.reduce((sum, p) => sum + p.bits, 0);
    return Math.min(31, cfg.pow.bits + Math.min(cfg.pow.maxPenaltyBits, extra));
  }

  // ---------------------------------------------------------------- challenges

  /** Fresh single-use proof-of-work prefixes for the session's current challenge. */
  function issuePow(session) {
    const ch = session.challenge;
    const bits = powBits(session.ip);
    const expires = ch.expires.toString(36);
    const prefix = action => `${ch.id}:${action}:${bits}:${expires}:${secureHex(6)}:`;
    ch.pow = { bits, count: cfg.pow.count, verify: prefix('verify'), reload: prefix('reload') };
    return ch.pow;
  }

  function newChallenge(session, stage) {
    retire(session.challenge);
    // A round that was left for another one still has its code, and no more time than it had.
    let round = session.parked.get(stage);
    session.parked.delete(stage);
    if (!round || Date.now() >= round.expires) {
      round = { code: secureCode(session.game.length), expires: Date.now() + session.game.ttl };
    }
    const ch = {
      id: secureHex(8),
      stage,
      passed: [...session.passed],
      length: session.game.length,
      code: round.code,
      expires: round.expires,
      retiredAt: 0,
      shownAt: null, // when the first frame was streamed
      streamedMs: 0, // unfinished progress carries across reconnects
      streamProof: null, // disclosed only in later frames
      pow: null,
      stream: null
    };
    session.stage = stage;
    session.challenge = ch;
    issuePow(session);
    cfg.onChallenge?.({ session: session.id, id: ch.id, stage, code: ch.code });
    return ch;
  }

  function retire(ch) {
    if (ch && !ch.retiredAt) ch.retiredAt = Date.now();
  }

  /** What the client may see: never the code. */
  function publicChallenge(ch) {
    return {
      id: ch.id,
      stage: ch.stage,
      passed: ch.passed,
      length: ch.length,
      field: { width: FIELD.width, height: FIELD.height },
      fps: cfg.fps,
      pow: ch.pow
    };
  }

  // ---------------------------------------------------------------- tokens

  // Tokens are readable by the browser. Keep the address out of the payload
  // and use the unique token id so two passes have unrelated tags.
  function clientTag(id, ip) {
    return createHmac('sha256', secret).update(`client:${id}:${ip}`).digest('base64url');
  }

  function signToken(payload) {
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const sig = createHmac('sha256', secret).update(body).digest('base64url');
    return `${body}.${sig}`;
  }

  function readToken(token) {
    if (typeof token !== 'string' || token.length > TOKEN_LIMIT) return null;
    const parts = token.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
    const [body, sig] = parts;
    // Compare the signature text itself, so only the one canonical spelling passes.
    const expected = Buffer.from(createHmac('sha256', secret).update(body).digest('base64url'));
    const given = Buffer.from(sig);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    try {
      const data = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
      return typeof data?.jti === 'string' && Number.isFinite(data.exp) ? data : null;
    } catch {
      return null;
    }
  }

  /**
   * Checks a pass token and spends it only after its action, host name and any
   * required client address have been checked.
   */
  async function verifyToken(token, expected = {}) {
    const no = error => ({ success: false, error });
    const data = readToken(token);
    if (!data) return no('invalid-token');
    if (Date.now() >= data.exp) return no('expired-token');
    const action = data.act ?? null;
    const hostname = data.host ?? null;
    const { action: wantAction, hostname: wantHost, clientIp } = expected ?? {};
    if (wantAction !== undefined && wantAction !== action) return no('action-mismatch');
    if (wantHost !== undefined && wantHost !== hostname) return no('hostname-mismatch');
    // A bound token stays bound even if another verifier has different defaults.
    if (cfg.bindTokenToIp || data.client !== undefined || clientIp !== undefined) {
      const ip = typeof clientIp === 'string' ? clientKey(clientIp) : 'unknown';
      if (ip === 'unknown' || !sameSecret(data.client, clientTag(data.jti, ip))) return no('client-mismatch');
    }
    if (!(await tokenStore.claim(data.jti, data.exp))) return no('already-used');
    return {
      success: true,
      challengeId: data.cid,
      issuedAt: new Date(data.iat).toISOString(),
      action,
      hostname
    };
  }

  // ---------------------------------------------------------------- handlers

  async function createSession(req, res) {
    const ip = clientOf(req);
    const wait = hit(client(ip).sessions, cfg.rateLimit.sessions);
    if (wait) return tooMany(res, wait);
    const body = await readJson(req);
    const action = body.action ?? null;
    if (action !== null && !(typeof action === 'string' && ACTION.test(action)))
      return send(res, 400, { error: 'invalid action' });
    let game = standard;
    if (body.benchmark !== undefined) {
      const settings = cfg.receiptStore ? readSettings(body.benchmark) : null;
      if (!settings) return send(res, 400, { error: 'invalid benchmark settings' });
      const stages = [settingsToStage(settings)];
      game = { stages, length: settings.digits, ttl: BENCHMARK_TTL, settings };
    }

    if ((cfg.bindSessionToIp || cfg.bindTokenToIp) && ip === 'unknown')
      return send(res, 400, { error: 'Client address required.' });
    const previous = sessions.get(body.replace);
    if (previous && previous.ip === ip) dropSession(previous);

    const now = Date.now();
    let perIp = 0;
    for (const s of sessions.values()) {
      if (sessionExpired(s, now)) dropSession(s);
      else if (s.ip === ip) perIp++;
    }
    if (perIp >= cfg.maxSessionsPerIp)
      return send(res, 429, { error: 'Too many sessions. Try again later.' });
    if (sessions.size >= cfg.maxSessions) return send(res, 503, { error: 'Server busy. Try again later.' });

    // The visitor left before the answer: nobody would ever use or close this session.
    if (res.destroyed) return;

    const session = {
      id: secureHex(16),
      ip,
      action,
      hostname: originHost(req),
      game, // the rounds to play and how
      stage: 0,
      passed: new Set(), // rounds read so far; all of them make a pass
      parked: new Map(), // stage -> { code, expires } of a round left for another one
      challenge: null,
      touched: now,
      createdAt: now,
      firstFrameAt: null,
      wrong: 0,
      reloads: 0
    };
    sessions.set(session.id, session);
    res.once('close', () => {
      if (!res.writableFinished) dropSession(session);
    });
    const ch = newChallenge(session, 0);
    const stages = game.stages.map(({ id, label, description, color }) => ({
      id,
      label,
      description,
      color
    }));
    send(res, 200, { session: session.id, stages, challenge: publicChallenge(ch) });
  }

  /**
   * Frees a session's slot without resetting rate limits or penalties.
   * Unknown ids and requests from other clients get the same answer.
   */
  function closeSession(req, res, url) {
    const session = liveSession(url.searchParams.get('session'), clientOf(req));
    if (session) dropSession(session);
    res.writeHead(204, { 'Cache-Control': 'no-store' }).end();
  }

  async function act(action, req, res) {
    const ip = clientOf(req);
    const wait = hit(client(ip).attempts, cfg.rateLimit.attempts);
    if (wait) return tooMany(res, wait);
    const body = await readJson(req);
    const session = liveSession(body.session, ip);
    if (!session) return send(res, 404, { error: 'Session expired. Start again.' });

    // A reload may move to another round, as long as that one is still to be read.
    const stage = action === 'reload' ? (body.stage ?? session.stage) : session.stage;
    const { stages } = session.game;
    const playable = Number.isInteger(stage) && !!stages[stage] && !session.passed.has(stage);

    const ch = session.challenge;
    if (!ch || Date.now() >= ch.expires) {
      return send(res, 200, {
        result: 'expired',
        challenge: publicChallenge(newChallenge(session, playable ? stage : session.stage))
      });
    }
    // The client is behind (a late or repeated request): point it at the challenge
    // that is live. Issuing a new one here would be a reload without the proof of
    // work or the penalty.
    if (ch.id !== body.challenge) {
      return send(res, 200, { result: 'expired', challenge: publicChallenge(ch) });
    }

    if (!playable) return send(res, 400, { error: 'invalid stage' });

    // A penalty in another tab also applies to work issued before that penalty.
    if (
      ch.pow.bits < powBits(session.ip) ||
      !checkPow(ch.pow[action], ch.pow.bits, ch.pow.count, body.nonces)
    ) {
      // Each prefix is single-use: hand out new ones for the next attempt.
      return send(res, 200, { result: 'rejected', pow: issuePow(session) });
    }

    // Stale requests and invalid proofs cannot keep a session alive.
    session.touched = Date.now();
    if (action === 'reload') {
      // Changing rounds keeps this one's code for later. It can't be used to fish for an
      // easier code, so unlike a new code it doesn't raise the difficulty.
      if (stage === session.stage) {
        session.reloads++;
        penalize(session.ip, cfg.pow.bitsPerReload);
      } else session.parked.set(session.stage, { code: ch.code, expires: ch.expires });
      return send(res, 200, {
        result: 'reloaded',
        challenge: publicChallenge(newChallenge(session, stage))
      });
    }

    // Refuse unread. Waiting offline after one frame doesn't count as streaming.
    const min = cfg.minSolveTime;
    if (
      min > 0 &&
      (ch.shownAt === null ||
        Date.now() - ch.shownAt < min ||
        !ch.streamProof ||
        body.streamProof !== ch.streamProof)
    ) {
      return send(res, 200, { result: 'early', pow: issuePow(session) });
    }

    if (body.answer !== ch.code && !(Number.isSafeInteger(body.answer) && String(body.answer) === ch.code)) {
      session.wrong++;
      penalize(session.ip, cfg.pow.bitsPerWrong);
      if (session.wrong >= cfg.maxWrongAnswers) {
        dropSession(session);
        return send(res, 404, { error: 'Session expired. Start again.' });
      }
      return send(res, 200, {
        result: 'wrong',
        challenge: publicChallenge(newChallenge(session, session.stage))
      });
    }

    session.passed.add(session.stage);
    const next = stages.findIndex((_, i) => !session.passed.has(i));
    if (next >= 0) {
      return send(res, 200, {
        result: 'next',
        challenge: publicChallenge(newChallenge(session, next))
      });
    }

    retire(ch);
    sessions.delete(session.id);
    const now = Date.now();
    if (session.game.settings)
      return send(res, 200, { result: 'solved', ...(await passBenchmark(session, now)) });
    const jti = secureHex(16);
    const token = signToken({
      jti,
      client: cfg.bindTokenToIp ? clientTag(jti, session.ip) : undefined,
      sid: session.id,
      cid: ch.id,
      act: session.action ?? undefined,
      host: session.hostname ?? undefined,
      iat: now,
      exp: now + cfg.tokenTtl
    });
    send(res, 200, { result: 'solved', token, expiresIn: cfg.tokenTtl });
  }

  /** The message for whoever sent the agent, with a code that this server can look up. */
  async function passBenchmark(session, now) {
    const { settings } = session.game;
    const { wrong, reloads } = session;
    const solveMs = Math.max(0, now - (session.firstFrameAt ?? session.createdAt));
    const summary =
      `Driftcha passed. ${settings.digits} digits, read from moving noise that no single frame shows. ` +
      `Time: ${(solveMs / 1000).toFixed(1)} s. Wrong answers: ${wrong}. New codes: ${reloads}. ` +
      `Settings: ${settingsToQuery(settings).replaceAll('&', ', ') || 'default'}.`;
    try {
      let code;
      do code = receiptCode();
      while (await cfg.receiptStore.get(code));
      const link = receiptBaseUrl && ` Check it: ${receiptBaseUrl}/api/receipt/${code}`;
      const message = `${summary} Code: ${code}.${link}`;
      const issuedAt = new Date(now).toISOString();
      await cfg.receiptStore.save({ code, message, issuedAt, solveMs, wrong, reloads, settings });
      return { message, receipt: code };
    } catch (err) {
      // The session is already closed: a store that is down must not cost the pass.
      console.error('Driftcha: could not store a receipt', err);
      return { message: `${summary} The server could not save a code for this pass.` };
    }
  }

  async function lookupReceipt(req, res, rawCode) {
    const wait = hit(client(clientOf(req)).receipts, cfg.rateLimit.receipts);
    if (wait) return tooMany(res, wait);
    if (!cfg.receiptStore) return send(res, 404, { valid: false, error: 'receipts-disabled' });
    const code = String(rawCode ?? '')
      .trim()
      .toUpperCase();
    if (!RECEIPT_CODE.test(code)) return send(res, 400, { valid: false, error: 'invalid-code' });
    const record = await cfg.receiptStore.get(code);
    if (!record) return send(res, 404, { valid: false, error: 'not-found' });
    send(res, 200, { valid: true, ...record });
  }

  async function siteVerify(req, res) {
    const body = await readJson(req);
    if (cfg.siteverifySecret !== undefined && !sameSecret(body.secret, cfg.siteverifySecret))
      return send(res, 200, { success: false, error: 'invalid-secret' });
    send(
      res,
      200,
      await verifyToken(body.token, {
        action: body.action ?? undefined,
        hostname: body.hostname ?? undefined,
        clientIp: body.clientIp
      })
    );
  }

  function stream(req, res, url) {
    const ip = clientOf(req);
    const session = liveSession(url.searchParams.get('session') ?? '', ip);
    const ch = session?.challenge;
    if (!ch || ch.retiredAt || ch.id !== url.searchParams.get('challenge') || Date.now() >= ch.expires) {
      return send(res, 410, { error: 'challenge expired' });
    }
    // Every open builds a new scene, so opens are limited like the other requests.
    const viewer = client(ip);
    const wait = hit(viewer.streams, cfg.rateLimit.streams);
    if (wait) return tooMany(res, wait);
    ch.stream?.stop(); // one viewer per challenge
    // One address must not be able to take every slot the server has.
    if (viewer.open >= cfg.maxStreamsPerIp)
      return send(res, 429, { error: 'Too many open streams. Try again later.' });
    if (streams >= cfg.maxStreams) return send(res, 503, { error: 'Server busy. Try again later.' });

    const stage = session.game.stages[ch.stage];
    const scene = new Scene(FIELD.width, FIELD.height, vectorGlyphs);
    let last = performance.now() / 1000;
    scene.reset(stage, ch.code, last);

    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Accel-Buffering': 'no'
    });
    streams++;
    viewer.open++;

    let open = true;
    let blocked = false;
    let sent = 0;
    // A proxy can keep reading after the browser disconnects. Once a proof
    // was sent, a new stream must wait before it can disclose that proof again.
    // A client that received it can still submit it immediately after reconnect.
    if (ch.streamProof) ch.streamedMs = 0;
    let lastFrameAt = null;
    const frameMs = 1000 / cfg.fps;
    const stop = () => {
      if (!open) return;
      open = false;
      clearInterval(timer);
      streams--;
      viewer.open--;
      if (ch.stream === handle) ch.stream = null;
      res.end();
    };
    const handle = { stop };
    ch.stream = handle;

    const tick = () => {
      const now = Date.now();
      if (sessionExpired(session, now)) {
        dropSession(session);
        return stop();
      }
      if (now >= ch.expires || (ch.retiredAt && now - ch.retiredAt > RETIRE_GRACE)) return stop();
      const t = performance.now() / 1000;
      scene.step(Math.min(t - last, 0.1), t);
      last = t;
      if (blocked) return; // slow client: keep time moving, drop frames
      scene.render(t);
      // Only count intervals within this connection. Allow jitter, but cap the
      // credit for stalls (including backpressure) at two frame periods.
      if (lastFrameAt !== null) ch.streamedMs += Math.max(0, Math.min(now - lastFrameAt, 2 * frameMs));
      lastFrameAt = now;
      const ready = cfg.minSolveTime > 0 && ch.streamedMs >= cfg.minSolveTime / 2;
      if (ready) ch.streamProof ??= secureHex(16);
      const flushed = res.write(encodeFrame(scene.pixels, stage.color, ready ? ch.streamProof : null));
      ch.shownAt ??= now;
      session.firstFrameAt ??= now;
      cfg.onFrame?.({ challenge: ch.id, index: sent++, owner: scene.owner });
      if (!flushed) {
        blocked = true;
        res.once('drain', () => {
          blocked = false;
        });
      }
    };
    const timer = setInterval(() => {
      // An exception in a timer would take the whole process down.
      try {
        tick();
      } catch (err) {
        console.error('[driftcha]', err);
        stop();
      }
    }, frameMs);

    // Only the response says when the viewer is gone. The request's own `close`
    // fires as soon as its (empty) body has been read, which a body parser or a
    // logger mounted earlier may already have done.
    res.on('close', stop);
  }

  // ---------------------------------------------------------------- housekeeping

  function sessionExpired(session, now) {
    return now - session.touched >= cfg.sessionTtl;
  }

  function liveSession(id, ip) {
    const session = sessions.get(id);
    if (!session || (cfg.bindSessionToIp && session.ip !== ip)) return;
    if (!sessionExpired(session, Date.now())) return session;
    dropSession(session);
  }

  function dropSession(session) {
    session.challenge?.stream?.stop();
    sessions.delete(session.id);
  }

  function sweep() {
    const now = Date.now();
    for (const session of sessions.values()) {
      if (sessionExpired(session, now)) dropSession(session);
    }
    const idle = Math.max(cfg.rateLimit.window, cfg.pow.penaltyWindow);
    for (const [ip, c] of clients) {
      if (c.open) continue; // still watching; its count has to survive
      const last = Math.max(
        c.attempts.at(-1) ?? 0,
        c.sessions.at(-1) ?? 0,
        c.streams.at(-1) ?? 0,
        c.receipts.at(-1) ?? 0,
        c.penalties.at(-1)?.at ?? 0
      );
      if (now - last >= idle) clients.delete(ip);
    }
  }

  async function middleware(req, res, next) {
    let url;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch {
      return next ? next() : send(res, 400, { error: 'bad request' });
    }
    let route;
    let routeArg = null;
    const receiptPath = /\/api\/receipt\/([^/]+)$/.exec(url.pathname);
    if (receiptPath) {
      route = 'receipt';
      try {
        routeArg = decodeURIComponent(receiptPath[1]);
      } catch {
        return send(res, 400, { valid: false, error: 'invalid-code' });
      }
    } else {
      const match = /\/api\/([a-z]+)$/.exec(url.pathname);
      if (!match) return next ? next() : send(res, 404, { error: 'not found' });
      route = match[1];
    }
    try {
      // siteverify is for backends; pages on other origins have no business there.
      if (allowsOrigin && route !== 'siteverify') {
        res.setHeader('Vary', 'Origin');
        const { origin } = req.headers;
        const allowed = !!origin && !!(await allowsOrigin(origin));
        if (allowed) {
          res.setHeader('Access-Control-Allow-Origin', origin);
          res.setHeader('Access-Control-Expose-Headers', 'Retry-After');
        }
        if (req.method === 'OPTIONS') {
          if (allowed) {
            res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE');
            res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
            res.setHeader('Access-Control-Max-Age', '600');
          }
          return res.writeHead(204).end();
        }
      }
      if (req.method === 'GET' && route === 'health') return send(res, 200, { ok: true, mode: 'mock' });
      if (req.method === 'GET' && route === 'stream') return stream(req, res, url);
      if (req.method === 'GET' && route === 'receipt') {
        return await lookupReceipt(req, res, routeArg ?? url.searchParams.get('code'));
      }
      if (req.method === 'DELETE' && route === 'session') return closeSession(req, res, url);
      if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' });
      switch (route) {
        case 'session':
          return await createSession(req, res);
        case 'verify':
          return await act('verify', req, res);
        case 'reload':
          return await act('reload', req, res);
        case 'siteverify':
          return await siteVerify(req, res);
        case 'receipt':
          return send(res, 405, { error: 'method not allowed' });
        default:
          return send(res, 404, { error: 'not found' });
      }
    } catch (err) {
      if (!err.expose) console.error('[driftcha]', err);
      if (res.headersSent || res.destroyed) return res.end();
      // An oversized body is not read to the end, so the connection can't be reused.
      const headers = err.status === 413 ? { Connection: 'close' } : {};
      send(
        res,
        err.expose ? err.status : 500,
        { error: err.expose ? err.message : 'internal error' },
        headers
      );
    }
  }

  function close() {
    clearInterval(sweeper);
    for (const session of [...sessions.values()]) dropSession(session);
    clients.clear();
  }

  return { middleware, verifyToken, close };
}
