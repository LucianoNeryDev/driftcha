# Changelog

All notable changes to [LucianoNeryDev/driftcha](https://github.com/LucianoNeryDev/driftcha) are documented
here. Versions 0.1.0 and 0.2.0 are the original project's,
[reverie-0606/driftcha](https://github.com/reverie-0606/driftcha); everything under
_Unreleased_ is this fork's.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the
project uses [Semantic Versioning](https://semver.org/).

## Unreleased

### Live demo

- <https://driftcha.pages.dev> runs the demo with the mock server behind it
  (`cloudflare/`: a Pages site and a Durable Object).
- `scripts/bot-starter.mjs`: a solver skeleton that does the whole protocol.
- New demo page. Its figures run the real code: the noise with your own digits, frozen or
  colored by direction; the measured motion settings to try yourself; a proof of work;
  and one round of the protocol against the server, request by request. One switch stops
  all motion, and it starts off for people who ask for reduced motion.
- `llms.txt` describes the protocol and the limits for automated solvers.

### Changed

- **Protocol change.** Update the widget and server together. With timing enabled,
  `verify` requires a `streamProof` from a later frame. A proxy that keeps reading
  after the client disconnects can no longer satisfy the check on its own.
- The mock server now requires at least two seconds of streaming during the default
  four-second wait. Reconnects retain streamed time. Session, challenge and token
  deadlines are enforced at expiry, and invalid proofs no longer renew a session.
- Sessions default to the opening IPv4 address or IPv6 /64 and end after five wrong
  answers across rounds. Configure `bindSessionToIp` and `maxWrongAnswers` to change
  these defaults. Proof-of-work penalties also apply to outstanding challenges.
- Enable `bindTokenToIp` to require the submitter's `clientIp` at token verification.
  The example form uses this check. A mismatch leaves the token unspent.

- The rounds can be played in either order: the round markers in the widget's header are
  buttons now. Both rounds are still needed for a pass. A round left for the other one
  keeps its code, so switching costs a proof of work but no extra difficulty.
  `POST /api/reload` takes an optional `stage`, and challenges list the rounds already
  read in `passed`.
- Digits are no longer distorted by default (`distortion: 0`): upright, no shear or
  wave warp. In testing, full distortion only tripped weak OCR engines (and simple
  post-processing undoes that), while strong OCR and vision-language models read it
  fine; it mostly made the digits harder for people.
- For people whose system asks for reduced motion, the widget starts paused with a Play
  button (`autoplay: true` restores the old behaviour).
- The rate limit screen uses the widget's own strings (`tooMany`, `tryLater`), so it can be
  translated, instead of the server's English text.
- `npm run serve` also builds the script-tag files.
- Mock server: one client IP can hold at most 16 frame streams at a time
  (`maxStreamsPerIp`). It could take all 64 before.
- The README, security policy, contributing guide, issue forms and package metadata describe
  this repository (`LucianoNeryDev/driftcha`) and link the original author. `LICENSE` keeps the
  original notice and adds one for this fork's changes.
- README: corrected the proof-of-work times after wrong answers (about 2.5 s after two
  and 40 s after four, measured; it said 1 s and 18 s).

### Security

- Mock server: a verify or reload request naming a challenge other than the live one
  used to get a brand new code, which made it a reload without the proof of work or the
  penalty. It now gets `expired` with the challenge that is still live; a new code is
  issued only after the old one has timed out.
- Mock server: IPv6 clients are counted per /64 for rate limits, session caps and
  proof-of-work penalties (`clientKey()`), and IPv4-mapped addresses count as IPv4. One
  IPv6 subscriber could previously rotate through its range for a fresh budget each time.
- Mock server: frame stream opens are rate limited (`rateLimit.streams`, default 60 per
  minute). Each open builds a new noise scene, about 10 ms of CPU, and was unlimited.
- Mock server: pass tokens are parsed strictly. A token with extra `.parts` or trailing
  characters is refused, and a non-string `token` is `invalid-token` instead of HTTP 500.
- Mock server: responses carry `X-Content-Type-Options: nosniff`.
- Mock server speed bumps. They slow bots down rather than stop them:
  - Minimum solve time (`minSolveTime`, default 4 s): an answer sent sooner after the
    challenge's first streamed frame, or before any frame, is refused unread with the
    new result `early`. The challenge stays live; the widget asks the person to look
    again and press Verify (`tooFast` message).
  - Per-IP rate limits (`rateLimit`, default 20 verify / reload requests and 10 new
    sessions per minute), answered with HTTP 429 and `Retry-After`. `clientIp` picks the
    address to count, for use behind a reverse proxy.
  - Proof-of-work difficulty climbs faster: +2 bits per wrong answer and +1 per reload
    (`bitsPerWrong`, `bitsPerReload`), capped at +8 instead of +3. The server now counts
    penalties per client IP instead of per session, so starting a new session no longer
    resets them.
- Documented a block-matching attack on the frame stream: with the default motion
  settings the digits come out cleanly in a few seconds. Settings that defeat it
  (`noise`, `jitter`, short dot lives) also make the digits unreadable for people, so
  the README now describes Driftcha as a speed bump rather than a defense. See
  "Measured: how easily can the digits be cut out?" in the README.

### Fixed

- Widget: in Firefox the New code button covered part of the code field.
- Widget: the enlarged view opens in place instead of in `<body>`. It works inside a shadow
  root (it used to lose its styles), stays inside the surrounding form, and is reached by
  styles scoped to a parent element. Esc no longer also reaches a modal around the widget.
- Widget: an exception thrown by `onSuccess`, `onFail` or `onStageChange` no longer
  turns a passed or failed round into the "Can't reach the server" screen. It is logged.
- Widget: the error screen closes the frame stream (it kept downloading behind the
  screen until the code timed out) and keeps keyboard focus on its Try again button. An
  answer that arrives while the screen is up, or after `destroy()`, no longer opens a
  stream nobody sees.
- Widget (server mode): the frame stream is closed three seconds after the widget is
  scrolled out of view or its tab is hidden, and reopened when it is seen again
  (`suspendAfter`). It used to keep downloading up to 0.9 MB/s for the code's lifetime.
- Widget (server mode): a session the server has dropped (15 minutes idle, or a restart)
  is replaced on the next button press and reported as an expired code, instead of the
  "Can't reach the server" screen. Overlapping `restart()` calls no longer leave an
  extra session on the server, and `destroy()` gives up requests still under way.
- Proof of work: `destroy()` stops a search in progress. The shared Web Worker runs one
  search at a time, so an abandoned one (minutes at high difficulty) used to hold up the
  next widget's. `solvePow()` takes an `AbortSignal` as its fifth argument.
- Typing check: people using a browser that rounds event times (Firefox with
  `privacy.resistFingerprinting`, Tor Browser) were refused as "didn't look typed" when
  their key presses rounded to equal gaps. The evenness checks are skipped when every
  key time sits on such a grid.
- Click check: a press held longer than 1.5 s was refused; the limit is now 10 s.
- Accessibility: the code field is described by the status line, the enlarge button no
  longer reports a pressed state on top of its changing label, and the digit slots show
  focus when the widget is inside a shadow root.
- Mock server: requests no longer hang when a body parser such as `express.json()` is
  mounted before the middleware; the parsed `req.body` is used.
- Mock server: the frame stream no longer stops at once when something mounted earlier
  has read the request to its end.
- Mock server: an oversized body gets its HTTP 413 answer instead of a reset connection.
- Mock server: `createApi()` refuses settings that cannot work (no stages, `fps: 0`,
  `pow.bits: 0`, …) with a `RangeError`, instead of answering HTTP 500 later or
  rendering as fast as the timer allows.
- Mock server: an exception while rendering a frame (for example from an `onFrame`
  hook) ends that stream instead of the process.
- Browser-only mode: unusable settings (`length: 0`, `pow.bits: 0`, a bad stage, …) are
  refused with the same `RangeError` as on the server, instead of failing mid-challenge.
- Standalone server: a file that disappears between the size check and the read no
  longer ends the process; static responses carry `X-Content-Type-Options: nosniff` and
  a content type for more file kinds; a port that is already taken gives a one-line
  error. `HOST` picks the interface to listen on.

### Added

- Agent page (`/agent`, with `/instructions.txt`): a benchmark for agents that drive a
  browser. One round with settings kept in the address; a right answer shows a message
  with a code that `GET /api/receipt/:code` recognizes. Behind it: `benchmark` on
  `POST /api/session` and `createServerBackend()`, and the `receiptStore` and
  `receiptBaseUrl` options of `createApi()`. Such a pass never gives a token. Agents are
  told to ask their user or operator before sending a solver report on GitHub or Codeberg.
- The demo page links the agent page from its header and first screen.
- `<driftcha-widget>` (`driftcha/element`): the widget as a form control. Submits the pass
  token, supports `required`, form reset and `<fieldset disabled>`.
- Script-tag build: `npm run build` also writes `dist/lib/driftcha.js` and `driftcha.css`.
- Token expiry: a pass token that runs out before the form is sent is withdrawn and the
  widget asks again (`onExpire`), instead of letting the form fail.
- `fieldName` option: a hidden form field that carries the token while it is valid.
- Pause button on the noise, `pause()` / `play()` / `paused`, and the `autoplay` option.
- `alternative` option: a link or button to another way through, for people who can't read
  the noise.
- German, Spanish, French, Italian and Portuguese (`driftcha/locales`), `messages.stages`
  to translate round names, the `lang` option, and a language menu on the demo page.
- `restartable` option and `restart({ focus: false })`.
- `npm run example`: a sign-up form with its backend, end to end.
- `siteverifySecret` on `createApi()`: `siteverify` then answers only callers that send it.
- `action` on `createServerBackend()`: signed into the pass token, together with the host
  name of the page's `Origin`. `siteverify` returns both and can check them (`action`,
  `hostname`).
- `createApi().verifyToken()`: checks and spends a token without an HTTP request.
- `tokenStore` option and `memoryTokenStore()`: spent tokens can be kept in a shared store,
  so that a token can't be used once per process.
- `cors` option: pages on other origins can use the server.
- `DELETE /api/session`, sent by the widget's `destroy()`. Removed widgets used to hold
  their session slot until it timed out. A session whose request was given up before the
  answer is closed as well.
- `maxStreamsPerIp` option: see below.
- `expiresIn` in the `solved` answer: how long the pass token is valid.
- Standalone server: `DRIFTCHA_SITEVERIFY_SECRET`, `DRIFTCHA_CORS` and
  `DRIFTCHA_CLIENT_IP_HEADER`.
- `noise` and `jitter` stage parameters (default 0): one-frame random dots and
  per-frame one-pixel wobble, applied to digits and background alike.
- Lab page (`/lab/` on the dev server) to try motion settings live and tally your own
  reading accuracy per setting.
- `onFrame` inspection hook on `createApi()` and `decodeFrame()` in the codec, for
  testing tools.
- `distortion` stage parameter (0–1) scaling digit rotation, squash, shear, italics and
  wave warp, for anyone who wants it back.
- `npm run glyph-samples`: exports clean digit images at any distortion level, with an
  answer key, for testing OCR and vision-language models.
- Enlarge button on the noise canvas: shows the whole widget, code field included, in a
  large modal view. Esc, the backdrop or the shrink button closes it.
- `--dc-max-width` and `--dc-zoom-max-width` CSS properties. The default widget width
  grew from 560 px to 640 px.
- `npm run demo:gif`: renders an animated GIF of the noise field (used in the README).
- TypeScript declarations for the widget, backends and mock server.
- ESLint and Prettier configuration; CI now runs lint, format check and type check.
- `SECURITY.md`, `CONTRIBUTING.md`, issue and pull request templates.
- SVG logo, a simplified favicon for small sizes, and a GitHub social preview image.
- Demo page: "How it works" now shows three live figures (one frozen frame, the noise
  in motion, and the motion tinted by direction), a defenses list and a comparison
  table of the two modes.

## 0.2.0 - 2026-10-09

### Added

- Mock server (`server/api.js`): picks the code, renders the noise and streams frames,
  checks answers and single-use proofs of work, and signs pass tokens verifiable through
  `POST /api/siteverify`. Mounted on `npm run dev` / `npm run preview`, or standalone via
  `npm run serve`.
- Pluggable backends: `createServerBackend()` and `createLocalBackend()`.
- DOM-free noise engine and vector digit glyphs, so the scene runs on Node.js.
- Binary frame stream format (1 bit per pixel for the mono round, RGB332 for color).
- Loading spinner and an error screen with retry.
- Demo page switch between "Mock server" and "Browser only".

## 0.1.0 - 2026-10-08

### Added

- First public version, split out of a single-file prototype (v11) into modules.
- Two rounds (black-and-white, then color) of motion-defined digits in noise.
- Digit "1" drawn as a single vertical stroke so it can't be mistaken for "7".
- Proof of work in a Web Worker with a main-thread fallback.
- Click and typing integrity checks.
- Redesigned UI with code slots, round indicator, success screen, light and dark themes.
