import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { DEFAULT_STAGES, FIELD, POW } from '../src/config.js';
import { Scene } from '../src/core/scene.js';
import { vectorGlyphs } from '../src/core/vector-glyphs.js';
import { secureCode, secureHex } from '../src/core/random.js';
import { encodeFrame } from '../src/core/codec.js';
import { checkPow } from '../src/pow/pow.js';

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
 *   POST /api/session    { replace? }                  -> { session, stages, challenge }
 *   GET  /api/stream?session=&challenge=               -> binary frame stream
 *   POST /api/verify     { session, challenge, answer, nonces }
 *   POST /api/reload     { session, challenge, nonces }
 *        -> { result: 'wrong' | 'next' | 'solved' | 'reloaded' | 'expired' | 'rejected' | 'early',
 *             challenge?, pow?, token? }
 *   POST /api/siteverify { token }                     -> { success, challengeId?, issuedAt?, error? }
 *
 * Session, verify, reload and stream requests are rate limited per client (HTTP 429
 * with Retry-After), and an answer sent less than `minSolveTime` after the
 * challenge's first frame is refused unread with `result: 'early'`. A client is an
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
  maxStreams: 64,
  // Answers sent sooner than this (ms) after the challenge's first streamed frame are
  // refused unread. People take about 8 s; it mainly slows bots down. 0 turns it off.
  minSolveTime: 4000,
  // Sliding-window limits per client: verify + reload requests, new sessions, and
  // frame stream opens (each one builds a fresh noise scene, about 10 ms of CPU).
  rateLimit: { window: 60_000, attempts: 20, sessions: 10, streams: 60 },
  // Who the limits and PoW penalties apply to. Behind a reverse proxy, read the
  // proxy's client-address header here, or every visitor shares one IP.
  clientIp: req => req.socket?.remoteAddress ?? 'unknown',
  secret: undefined, // HMAC key for pass tokens; random per process when unset
  onChallenge: undefined, // ({ session, id, stage, code }) => void. Tests/inspection only.
  // ({ challenge, index, owner }) => void, after each streamed frame. `owner` maps
  // every pixel to 0 (background) or a shape layer id and is reused, so copy it.
  // Tests/inspection only: it reveals where the digits are.
  onFrame: undefined
};

const RETIRE_GRACE = 2000; // ms a replaced challenge keeps streaming while the client switches
const BODY_LIMIT = 8192; // bytes of JSON a request may carry
const BODY_DRAIN = 1 << 20; // bytes of an oversized body read and dropped before hanging up
const TOKEN_LIMIT = 1024; // characters; real tokens are about 200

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
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) ip = mapped[1];
  if (isIP(ip) !== 6) return ip || 'unknown';

  // Expand `::` and keep the first four groups.
  const [head, tail] = ip.split('::');
  const groups = head ? head.split(':') : [];
  if (tail !== undefined) {
    const rest = tail ? tail.split(':') : [];
    // A trailing dotted quad stands for two groups.
    const width = rest.length + (rest.at(-1)?.includes('.') ? 1 : 0);
    while (groups.length + width < 8) groups.push('0');
    groups.push(...rest);
  }
  const prefix = groups.slice(0, 4).map(g => parseInt(g, 16).toString(16));
  return `${prefix.join(':')}::/64`;
}

/** Throws on settings that would otherwise only fail later, inside a request. */
function validate(cfg) {
  const fail = message => {
    throw new RangeError(`Driftcha: ${message}`);
  };
  const positive = name => {
    if (!(Number.isFinite(cfg[name]) && cfg[name] > 0)) fail(`${name} must be a positive number`);
  };
  if (!Array.isArray(cfg.stages) || !cfg.stages.length) fail('at least one stage is required');
  if (!Number.isInteger(cfg.length) || cfg.length < 1 || cfg.length > 12) fail('length must be 1-12');
  if (!(Number.isFinite(cfg.fps) && cfg.fps >= 1 && cfg.fps <= 60)) fail('fps must be 1-60');
  for (const name of [
    'challengeTtl',
    'sessionTtl',
    'tokenTtl',
    'maxSessions',
    'maxSessionsPerIp',
    'maxStreams'
  ])
    positive(name);
  if (!(Number.isFinite(cfg.minSolveTime) && cfg.minSolveTime >= 0)) fail('minSolveTime must be >= 0');
  if (cfg.minSolveTime >= cfg.challengeTtl) fail('minSolveTime must be shorter than challengeTtl');
  if (typeof cfg.clientIp !== 'function') fail('clientIp must be a function');

  const { pow, rateLimit } = cfg;
  if (!Number.isInteger(pow.bits) || pow.bits < 1 || pow.bits > 31) fail('pow.bits must be 1-31');
  if (!Number.isInteger(pow.count) || pow.count < 1) fail('pow.count must be >= 1');
  for (const name of ['bitsPerWrong', 'bitsPerReload', 'maxPenaltyBits', 'penaltyWindow']) {
    if (!(Number.isFinite(pow[name]) && pow[name] >= 0)) fail(`pow.${name} must be >= 0`);
  }
  if (!(Number.isFinite(rateLimit.window) && rateLimit.window > 0)) fail('rateLimit.window must be positive');
  for (const name of ['attempts', 'sessions', 'streams']) {
    if (!(rateLimit[name] >= 1)) fail(`rateLimit.${name} must be >= 1 (Infinity disables it)`);
  }
  cfg.stages.forEach((stage, i) => {
    if (!(stage?.plates >= 1 && stage.plates <= 256)) fail(`stages[${i}].plates must be 1-256`);
    if (!((stage.decoys ?? 0) >= 0 && (stage.decoys ?? 0) + cfg.length <= 255))
      fail(`stages[${i}].decoys is out of range`);
    for (const name of ['life', 'speed']) {
      const range = stage[name];
      if (!(
        Array.isArray(range) &&
        range.length === 2 &&
        range.every(Number.isFinite) &&
        range[0] <= range[1]
      ))
        fail(`stages[${i}].${name} must be a [min, max] range`);
    }
  });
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
  const clientOf = req => clientKey(cfg.clientIp(req));
  const secret = cfg.secret ? Buffer.from(String(cfg.secret)) : randomBytes(32);
  const stageInfo = cfg.stages.map(({ id, label, description, color }) => ({
    id,
    label,
    description,
    color
  }));
  const sessions = new Map(); // id -> { id, ip, stage, challenge, touched }
  const clients = new Map(); // client key -> { attempts, sessions, streams, penalties }
  const usedTokens = new Map(); // token id -> expiry
  let streams = 0;

  const sweeper = setInterval(sweep, 30_000);
  sweeper.unref?.();

  // ---------------------------------------------------------------- clients

  function client(ip) {
    let c = clients.get(ip);
    if (!c) clients.set(ip, (c = { attempts: [], sessions: [], streams: [], penalties: [] }));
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
    const ch = {
      id: secureHex(8),
      stage,
      code: secureCode(cfg.length),
      expires: Date.now() + cfg.challengeTtl,
      retiredAt: 0,
      shownAt: 0, // when the first frame was streamed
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
      length: cfg.length,
      field: { width: FIELD.width, height: FIELD.height },
      fps: cfg.fps,
      pow: ch.pow
    };
  }

  // ---------------------------------------------------------------- tokens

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

  // ---------------------------------------------------------------- handlers

  async function createSession(req, res) {
    const ip = clientOf(req);
    const wait = hit(client(ip).sessions, cfg.rateLimit.sessions);
    if (wait) return tooMany(res, wait);
    const body = await readJson(req);

    const previous = sessions.get(String(body.replace ?? ''));
    if (previous && previous.ip === ip) dropSession(previous);

    let perIp = 0;
    for (const s of sessions.values()) if (s.ip === ip) perIp++;
    if (perIp >= cfg.maxSessionsPerIp)
      return send(res, 429, { error: 'Too many sessions. Try again later.' });
    if (sessions.size >= cfg.maxSessions) return send(res, 503, { error: 'Server busy. Try again later.' });

    const session = { id: secureHex(16), ip, stage: 0, challenge: null, touched: Date.now() };
    sessions.set(session.id, session);
    const ch = newChallenge(session, 0);
    send(res, 200, { session: session.id, stages: stageInfo, challenge: publicChallenge(ch) });
  }

  async function act(action, req, res) {
    const wait = hit(client(clientOf(req)).attempts, cfg.rateLimit.attempts);
    if (wait) return tooMany(res, wait);
    const body = await readJson(req);
    const session = sessions.get(String(body.session ?? ''));
    if (!session) return send(res, 404, { error: 'Session expired. Start again.' });
    session.touched = Date.now();

    const ch = session.challenge;
    if (!ch || Date.now() > ch.expires) {
      return send(res, 200, {
        result: 'expired',
        challenge: publicChallenge(newChallenge(session, session.stage))
      });
    }
    // The client is behind (a late or repeated request): point it at the challenge
    // that is live. Issuing a new one here would be a reload without the proof of
    // work or the penalty.
    if (ch.id !== body.challenge) {
      return send(res, 200, { result: 'expired', challenge: publicChallenge(ch) });
    }

    if (!checkPow(ch.pow[action], ch.pow.bits, ch.pow.count, body.nonces)) {
      // Each prefix is single-use: hand out new ones for the next attempt.
      return send(res, 200, { result: 'rejected', pow: issuePow(session) });
    }

    if (action === 'reload') {
      penalize(session.ip, cfg.pow.bitsPerReload);
      return send(res, 200, {
        result: 'reloaded',
        challenge: publicChallenge(newChallenge(session, session.stage))
      });
    }

    // Too soon after the first frame (or no frame streamed at all): refuse without
    // reading the answer, so the challenge stays live and nothing is learned.
    if (cfg.minSolveTime > 0 && (!ch.shownAt || Date.now() - ch.shownAt < cfg.minSolveTime)) {
      return send(res, 200, { result: 'early', pow: issuePow(session) });
    }

    if (String(body.answer ?? '') !== ch.code) {
      penalize(session.ip, cfg.pow.bitsPerWrong);
      return send(res, 200, {
        result: 'wrong',
        challenge: publicChallenge(newChallenge(session, session.stage))
      });
    }

    if (session.stage < cfg.stages.length - 1) {
      return send(res, 200, {
        result: 'next',
        challenge: publicChallenge(newChallenge(session, session.stage + 1))
      });
    }

    retire(ch);
    sessions.delete(session.id);
    const now = Date.now();
    const token = signToken({
      jti: secureHex(8),
      sid: session.id,
      cid: ch.id,
      iat: now,
      exp: now + cfg.tokenTtl
    });
    send(res, 200, { result: 'solved', token });
  }

  async function siteVerify(req, res) {
    const body = await readJson(req);
    const data = readToken(body.token);
    if (!data) return send(res, 200, { success: false, error: 'invalid-token' });
    if (Date.now() > data.exp) return send(res, 200, { success: false, error: 'expired-token' });
    if (usedTokens.has(data.jti)) return send(res, 200, { success: false, error: 'already-used' });
    usedTokens.set(data.jti, data.exp);
    send(res, 200, { success: true, challengeId: data.cid, issuedAt: new Date(data.iat).toISOString() });
  }

  function stream(req, res, url) {
    const session = sessions.get(url.searchParams.get('session') ?? '');
    const ch = session?.challenge;
    if (!ch || ch.retiredAt || ch.id !== url.searchParams.get('challenge') || Date.now() > ch.expires) {
      return send(res, 410, { error: 'challenge expired' });
    }
    // Every open builds a new scene, so opens are limited like the other requests.
    const wait = hit(client(clientOf(req)).streams, cfg.rateLimit.streams);
    if (wait) return tooMany(res, wait);
    ch.stream?.stop(); // one viewer per challenge
    if (streams >= cfg.maxStreams) return send(res, 503, { error: 'Server busy. Try again later.' });

    const stage = cfg.stages[ch.stage];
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

    let open = true;
    let blocked = false;
    let sent = 0;
    const stop = () => {
      if (!open) return;
      open = false;
      clearInterval(timer);
      streams--;
      if (ch.stream === handle) ch.stream = null;
      res.end();
    };
    const handle = { stop };
    ch.stream = handle;

    const tick = () => {
      const now = Date.now();
      if (now > ch.expires || (ch.retiredAt && now - ch.retiredAt > RETIRE_GRACE)) return stop();
      const t = performance.now() / 1000;
      scene.step(Math.min(t - last, 0.1), t);
      last = t;
      if (blocked) return; // slow client: keep time moving, drop frames
      scene.render(t);
      ch.shownAt ||= now;
      const flushed = res.write(encodeFrame(scene.pixels, stage.color));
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
    }, 1000 / cfg.fps);

    // Only the response says when the viewer is gone. The request's own `close`
    // fires as soon as its (empty) body has been read, which a body parser or a
    // logger mounted earlier may already have done.
    res.on('close', stop);
  }

  // ---------------------------------------------------------------- housekeeping

  function dropSession(session) {
    session.challenge?.stream?.stop();
    sessions.delete(session.id);
  }

  function sweep() {
    const now = Date.now();
    for (const session of sessions.values()) {
      if (now - session.touched > cfg.sessionTtl) dropSession(session);
    }
    const idle = Math.max(cfg.rateLimit.window, cfg.pow.penaltyWindow);
    for (const [ip, c] of clients) {
      const last = Math.max(
        c.attempts.at(-1) ?? 0,
        c.sessions.at(-1) ?? 0,
        c.streams.at(-1) ?? 0,
        c.penalties.at(-1)?.at ?? 0
      );
      if (now - last >= idle) clients.delete(ip);
    }
    for (const [id, exp] of usedTokens) if (now > exp) usedTokens.delete(id);
  }

  async function middleware(req, res, next) {
    let url;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch {
      return next ? next() : send(res, 400, { error: 'bad request' });
    }
    const match = /\/api\/([a-z]+)$/.exec(url.pathname);
    if (!match) return next ? next() : send(res, 404, { error: 'not found' });

    const route = match[1];
    try {
      if (req.method === 'GET' && route === 'health') return send(res, 200, { ok: true, mode: 'mock' });
      if (req.method === 'GET' && route === 'stream') return stream(req, res, url);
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
    usedTokens.clear();
  }

  return { middleware, close };
}
