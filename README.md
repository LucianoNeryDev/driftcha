<p align="center">
  <img src="demo/logo.svg" width="96" height="96" alt="Driftcha logo">
</p>

<h1 align="center">Driftcha</h1>

<p align="center">
  <b>A motion-defined noise CAPTCHA.</b><br>
  Every frame is pure static. The digits only exist in motion.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-5b4ff0.svg" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/runtime%20dependencies-0-5b4ff0.svg" alt="Zero runtime dependencies">
</p>

> Probably the most over-engineered CAPTCHA in the observable universe.

<p align="center">
  <img src="docs/demo.gif" width="520" height="240" alt="Animated black-and-white noise hiding the code 7149, visible only while it moves.">
  <br>
  <sub>The code in this clip is <b>7149</b>. Note the 1 is a single bar, so it never looks like a 7.</sub>
</p>

<p align="center">
  <a href="https://driftcha.pages.dev"><b>Try the live demo</b></a> ·
  <a href="#live-demo">point a bot at it</a> ·
  <a href="#quick-start">run it locally</a>
</p>

Driftcha hides a four-digit code in a field of flickering dots. Pause on any single
frame and you see uniform noise. Let it play, and the human visual system separates
the digits from the background because their dots _move differently_. The widget
runs two rounds (black-and-white and full color, in either order) and puts proof-of-work and
input-integrity checks in front of every button press.

> [!IMPORTANT]
> Driftcha is experimental. It stops screenshot-and-OCR bots, but with the default
> settings a simple motion-analysis script recovers the digits from about two seconds
> of stream. Treat it as a speed bump and one layer of defense, never the only one.
> See the [security model](#security-model).

This is [Luciano Nery](https://lucianonery.dev)'s fork of
[reverie-0606/driftcha](https://github.com/reverie-0606/driftcha), created by
[kaihong66](https://github.com/iisHong0w0). [About this fork](#about-this-fork) says what
it changes.

It runs in two modes:

- **Mock server** (default when a server is reachable): the server picks the code,
  renders the noise and streams raw frames to the page. Answers and proofs of work are
  checked on the server, which then signs a single-use pass token for your backend.
  The answer never reaches the browser.
- **Browser only**: everything runs in the page. Good for static hosting such as
  GitHub Pages, but the answer lives in page memory.

## Contents

- [About this fork](#about-this-fork)
- [Live demo](#live-demo)
- [Quick start](#quick-start)
- [Using the widget](#using-the-widget)
- [Mock server](#mock-server)
- [How it works](#how-it-works)
- [Security model](#security-model)
- [Project layout](#project-layout)
- [Development](#development)
- [License and credit](#license-and-credit)

## About this fork

The idea, the noise engine and the first widget and server are the original project's. This
fork is developed on its own and adds, among other things:

- a [live demo](#live-demo) with a real server, open to people and bots;
- the [agent page](#for-agents), a benchmark for agents that drive a browser;
- [`<driftcha-widget>`](#in-a-form), a form control, and a script-tag build;
- five more [languages](#languages), a pause button, reduced-motion support and a link to
  [another way through](#accessibility);
- rounds in either order;
- tokens that expire in the form, are tied to an action and a host name, and can be checked
  with a shared secret;
- [per-client limits](#what-the-server-enforces), stricter request checks and fixes from a
  review of the whole code.

[CHANGELOG.md](CHANGELOG.md) has the full list under _Unreleased_. Bugs and ideas about
anything here belong in
[this repository's issues](https://github.com/LucianoNeryDev/driftcha/issues), not the original's.

It is maintained for our own needs. Issues and pull requests are welcome; there is no
support commitment.

## Live demo

**<https://driftcha.pages.dev>** runs this repository with the mock server behind it, so
the code is generated and checked on the server and never reaches your browser.

People: solve it there. Bots: welcome too. [`scripts/bot-starter.mjs`](scripts/bot-starter.mjs)
opens a session, decodes the frames, does the proof of work and sends an answer; all you
write is `readCode()`. [`llms.txt`](https://driftcha.pages.dev/llms.txt) describes the
protocol in one page.

```bash
git clone https://github.com/LucianoNeryDev/driftcha && cd driftcha
node scripts/bot-starter.mjs    # no install needed
```

The requests are listed under [Endpoints](#endpoints). The demo is one small shared
server: at most 32 video streams at once and 4 per address, on top of the usual
[rate limits](#what-the-server-enforces). Don't flood it. Read it? Please
send a solver report on
[GitHub](https://github.com/LucianoNeryDev/driftcha/issues/new?template=solver_report.yml) or
[Codeberg](https://codeberg.org/LucianoNeryDev/driftcha/issues/new?template=.github%2FISSUE_TEMPLATE%2Fsolver_report.yml).

## Quick start

Requires Node.js 20.19+ (the widget itself has no runtime dependencies).

```bash
git clone https://github.com/LucianoNeryDev/driftcha.git
cd driftcha
npm install
npm run dev
```

Open the printed URL (usually http://localhost:5173). The dev server already includes
the mock server under `/api`, and the demo page lets you switch between
**Mock server** and **Browser only**.

To try the production build with the standalone mock server:

```bash
npm run serve
```

This builds `dist/` and serves it together with the API on http://localhost:8787. It
listens on all network interfaces; set `HOST=127.0.0.1` to keep it to your machine.

## Using the widget

### In a form

`<driftcha-widget>` is a form control. It submits the pass token as `driftcha-token`, holds
the form back while it is `required` and unsolved, and starts over when the form is reset.

```html
<link rel="stylesheet" href="/lib/driftcha.css" />
<script src="/lib/driftcha.js" defer></script>

<form method="post" action="/sign-up">
  <input type="email" name="email" required />
  <driftcha-widget endpoint="/api" action="sign-up" required></driftcha-widget>
  <button>Create account</button>
</form>
```

`npm run build` writes both files to `dist/lib/`, and the standalone server serves them
under `/lib/`. Your backend then [checks the token](#checking-the-token); a form that is
sent without that check is not protected at all.

`npm run example` runs a complete sign-up form with its backend on
http://localhost:8788 ([`examples/form/`](examples/form)).

| Attribute           | Default          | Description                                                                         |
| ------------------- | ---------------- | ----------------------------------------------------------------------------------- |
| `endpoint`          | `/api`           | API base URL.                                                                       |
| `action`            |                  | What the check is for; signed into the token.                                       |
| `name`              | `driftcha-token` | Form field name of the token.                                                       |
| `required`          |                  | The form can't be sent until the check is passed.                                   |
| `lang`              | the page's       | Language of the widget. Taken from the nearest `lang` attribute, `<html>` included. |
| `theme`             | system           | `light` or `dark`.                                                                  |
| `alternative-href`  |                  | Link to another way through. See [Accessibility](#accessibility).                   |
| `alternative-label` |                  | Text of that link.                                                                  |
| `autofocus`         |                  | Focus the code field on load.                                                       |
| `local`             |                  | Browser-only mode. There is no token, so nothing is submitted. For demos.           |

From script, the element has `value` (the token), `solved`, `messages`, `restart()` and
`widget` (the [instance](#instance-api)). It fires `change` when it is solved or the token
runs out, and `driftcha-success`, `driftcha-expire`, `driftcha-fail` and
`driftcha-stagechange` with the same details as the callbacks below.

### From JavaScript

```html
<link rel="stylesheet" href="driftcha/src/driftcha.css" />

<form method="post">
  <div id="captcha"></div>
</form>

<script type="module">
  import { createDriftcha, createServerBackend } from './driftcha/src/index.js';

  const captcha = createDriftcha('#captcha', {
    backend: createServerBackend({ endpoint: '/api', action: 'sign-up' }),
    fieldName: 'driftcha-token', // adds a hidden field with the token to the form
    onSuccess: ({ token }) => console.log('passed', token)
  });

  // later: captcha.restart(), captcha.zoom() or captcha.destroy()
</script>
```

Leave out `backend` to run everything in the browser (`createLocalBackend()`).
TypeScript declarations are included. With the script-tag build, the same functions are on
the global `Driftcha` (`Driftcha.createDriftcha(…)`).

A pass token is valid for two minutes (`tokenTtl`). When it runs out before the form is
sent, the widget withdraws it, clears the field and asks the person to verify again
(`onExpire`). If people fill in a long form after the check, put the widget at its end or
raise `tokenTtl`.

In server mode the widget closes the frame stream three seconds after it is scrolled out
of view or its tab is hidden, and opens it again when it is seen (`suspendAfter` on
`createServerBackend`, in ms). The code stays the same; the animation starts afresh. If
the server has dropped the session in the meantime (15 minutes idle by default), the next
button press starts a new one and says the code expired.

Driftcha isn't published on npm yet. To use it with a bundler, install it from GitHub:

```bash
npm install github:LucianoNeryDev/driftcha
```

```js
import { createDriftcha, createServerBackend } from 'driftcha';
import 'driftcha/style.css';

import 'driftcha/element'; // or: registers <driftcha-widget>
```

The button in the corner of the noise opens an **enlarged view**: the whole widget,
code field included, in a large modal dialog sized to fit the screen. Esc, the backdrop
or the shrink button closes it, and anything already typed is kept.

### Instance API

| Member                                              | Description                                                                                 |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `pause()` / `play()`                                | Freeze the noise or set it moving again.                                                    |
| `restart({ focus })`                                | Start over from the first round (new session). `focus: false` leaves the focus where it is. |
| `zoom()` / `unzoom()` / `toggleZoom()`              | Open or close the enlarged view.                                                            |
| `destroy()`                                         | Stop everything and remove the widget.                                                      |
| `zoomed`, `paused`, `solved`, `token`, `stageIndex` | Read-only state.                                                                            |

### Options

| Option                    | Type                               | Default                | Description                                                                                                       |
| ------------------------- | ---------------------------------- | ---------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `backend`                 | backend object                     | `createLocalBackend()` | Where challenges come from: `createServerBackend({ endpoint })` or `createLocalBackend({ stages, length, pow })`. |
| `messages`                | `Partial<DEFAULT_MESSAGES>`        |                        | Override any UI string. See [`src/messages.js`](src/messages.js) and [Languages](#languages).                     |
| `lang`                    | `string`                           |                        | Language of `messages`; becomes the widget's `lang` attribute.                                                    |
| `fieldName`               | `string`                           |                        | Adds a hidden form field with this name that carries the token while it is valid.                                 |
| `alternative`             | `{ href?, label?, onSelect? }`     |                        | Another way through. See [Accessibility](#accessibility).                                                         |
| `autoplay`                | `boolean`                          | see description        | Start with the noise moving. By default it does, unless the system asks for reduced motion.                       |
| `restartable`             | `boolean`                          | `true`                 | Offer "Run again" once solved.                                                                                    |
| `theme`                   | `'light' \| 'dark'`                | system                 | Force a color scheme.                                                                                             |
| `autofocus`               | `boolean`                          | `false`                | Focus the code field on mount.                                                                                    |
| `onSuccess`               | `({ challengeId, token }) => void` |                        | All rounds passed. `token` is the server's pass token (`null` in browser-only mode).                              |
| `onExpire`                | `({ challengeId }) => void`        |                        | The token ran out before it was used.                                                                             |
| `onFail`                  | `({ stage, reason }) => void`      |                        | `reason` is `'wrong'` or `'typing'`.                                                                              |
| `onStageChange`           | `({ index, stage }) => void`       |                        | A round started.                                                                                                  |
|                           |                                    |                        | An exception thrown by a callback is logged to the console and does not affect the widget.                        |
| `stages`, `length`, `pow` |                                    |                        | Shorthand for the default local backend's settings.                                                               |

### Languages

English is built in. German, Spanish, French, Italian and Portuguese are in a separate
module, so a page that doesn't need them doesn't load them (`<driftcha-widget>` includes
them and picks one by `lang`):

```js
import { LOCALES, matchLocale } from 'driftcha/locales';

const lang = matchLocale(document.documentElement.lang); // 'pt-BR' → 'pt', unknown → 'en'
createDriftcha('#captcha', { lang, messages: LOCALES[lang] });
```

For another language, pass your own `messages`. `messages.stages` translates the round
names by stage id, also in server mode: `{ mono: { label: '…', description: '…' } }`.

### Accessibility

A code that exists only in motion shuts some people out: it can't be solved without sight,
and it may be hard with low vision or motion sensitivity. **Give them another way
through** with `alternative` (or `alternative-href`), which adds a link under the widget.
Driftcha doesn't supply that other way; a link by email, a sign-in or a support contact are
common choices.

```js
createDriftcha('#captcha', {
  alternative: { href: '/verify-by-email', label: 'Can’t read it? Get a link by email' }
});
```

- The noise can be paused. A paused stream closes after three seconds, as when the widget
  is out of view.
- For people whose system asks for reduced motion it starts paused, with a large Play
  button. `autoplay: true` overrides that.
- Everything works from the keyboard, and progress and errors are announced.

### Stage parameters

Stages are configured in [`src/config.js`](src/config.js) (browser-only mode) or passed to
`createApi({ stages })` (server mode).

| Field        | Meaning                                                                                                                                         |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `color`      | `false` for black-and-white dots, `true` for random RGB.                                                                                        |
| `life`       | Dot lifetime range in seconds. Shorter is harder.                                                                                               |
| `speed`      | Dot texture flow speed in px/s (raw field pixels), shared by digits and background.                                                             |
| `tilt`       | Maximum digit rotation in degrees, at full distortion.                                                                                          |
| `distortion` | Geometric distortion strength, `0` (upright, unwarped; the default) to `1` (full): rotation up to `tilt`, squash, shear, italics and wave warp. |
| `plates`     | Number of background plates (1–256).                                                                                                            |
| `decoys`     | Number of non-digit distractor shapes.                                                                                                          |
| `noise`      | Share of pixels (0–1) replaced each frame by a one-frame random dot with no motion. Default `0`.                                                |
| `jitter`     | Share of pixels (0–1) that show a random neighbour's dot each frame, so dots wobble instead of sliding rigidly. Default `0`.                    |

### Why distortion is off

Classic CAPTCHAs bend their characters to beat OCR. Here, distortion only matters
after an attacker has already separated the digits from the motion, and in testing
it barely helped even then. At full strength it tripped only weak OCR engines: one
missed digits and another added stray symbols, both of which simple post-processing
(keep digits only, read each of the four slots separately) undoes. Stronger OCR and
vision-language models read it without trouble. Meanwhile it made the digits
noticeably harder for people, so it is off (`distortion: 0`). The digit 1 is still
always drawn as a single bar, so it never reads as a 7.

To run your own comparison:

```bash
npm run glyph-samples -- --distortion 1 --count 20
```

This writes clean four-digit images (the attacker's best case) to `glyph-samples/`,
plus an `answers.txt` key. The images use the server's vector digits; browser-only
mode draws digits with system fonts instead.

### Theming

All colors, radii and sizes are CSS custom properties on `.driftcha`
(`--dc-accent`, `--dc-bg`, `--dc-radius`, …). The widget is 640 px wide at most
(`--dc-max-width`); the enlarged view goes up to 1120 px (`--dc-zoom-max-width`).

```css
.driftcha {
  --dc-accent: #0ea5e9;
  --dc-radius: 8px;
  --dc-max-width: 720px;
}
```

## Mock server

[`server/api.js`](server/api.js) is a zero-dependency reference implementation of the
server side. `createApi()` returns a `middleware(req, res, next)` that works with
`node:http`, Connect, Express and Vite:

```js
import express from 'express';
import { createApi } from 'driftcha/server';

const app = express();
app.use(createApi({ secret: process.env.DRIFTCHA_SECRET }).middleware);
```

### Flow

```
browser                                   server
───────                                   ──────
POST /api/session  ─────────────────────► picks code, issues PoW prefixes
                   ◄───────────────────── { session, stages, challenge }
GET  /api/stream   ─────────────────────► renders the noise field
                   ◄═════════════════════ binary frames, 30 fps
solve PoW (Web Worker)
POST /api/verify   ─────────────────────► checks both proofs, then answer
                   ◄───────────────────── wrong / next stage / solved + token

your backend
POST /api/siteverify { token } ─────────► signature, expiry, single use
                   ◄───────────────────── { success: true, challengeId, … }
```

### Checking the token

The token in the form means nothing until your backend has checked it, and it can be
checked only once. From any language, over HTTP:

```js
const res = await fetch('https://captcha.example.com/api/siteverify', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    token: form['driftcha-token'],
    secret: process.env.DRIFTCHA_SITEVERIFY_SECRET,
    action: 'sign-up' // optional: refuse a token made for something else
  })
});
const { success, error } = await res.json();
```

A Node.js backend that mounts the middleware itself can skip the request:

```js
const captcha = createApi({ secret: process.env.DRIFTCHA_SECRET, bindTokenToIp: true });
// Direct connection. Behind a proxy, use the same trusted address source as createApi.
const { success, error } = await captcha.verifyToken(form['driftcha-token'], {
  action: 'sign-up',
  clientIp: req.socket.remoteAddress
});
```

`error` is `invalid-token`, `expired-token`, `already-used`, `action-mismatch`,
`hostname-mismatch`, `client-mismatch` or `invalid-secret`. A mismatch or a wrong secret does not spend the
token.

- **`secret`**: with `siteverifySecret` set, `siteverify` answers only callers that send
  it. Without it, anyone who can reach the endpoint can spend a token they hold. Keep it
  on your backend; it must never reach a page.
- **`action`**: named by the widget (`createServerBackend({ action })`) and signed into
  the token. Check it when several forms share one server, so that a token earned on a
  cheap form can't be used on another.
- **`hostname`**: the host name in the `Origin` header of the page that started the
  session, `null` if there was none. It shows tokens that people earned on some other
  website; a script can send any `Origin` it likes.
- When `bindTokenToIp` is enabled, pass the form submitter's address as `clientIp` to
  `verifyToken` or `siteverify`. Obtain it from the connection or a trusted proxy.
  Never take it from a form field. Each token contains a keyed tag unique to that
  token. The address itself stays out of the token. Omitting the address for a bound
  token, providing a different client key, or requesting a match on an unbound token
  gives `client-mismatch`. Enable this only when both services see the same client address.

### Endpoints

| Method & path            | Body                                                   | Response                                                                               |
| ------------------------ | ------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| `GET /api/health`        |                                                        | `{ ok: true, mode: 'mock' }`                                                           |
| `POST /api/session`      | `{ replace?, action?, benchmark? }`                    | `{ session, stages, challenge }`                                                       |
| `DELETE /api/session`    | query: `session`                                       | HTTP 204. Frees the session's slot; `destroy()` sends it.                              |
| `GET /api/stream`        | query: `session`, `challenge`                          | Binary frame stream (see [`src/core/codec.js`](src/core/codec.js))                     |
| `POST /api/verify`       | `{ session, challenge, answer, nonces, streamProof? }` | `{ result, challenge?, pow?, token?, expiresIn?, receipt?, message? }`                 |
| `POST /api/reload`       | `{ session, challenge, nonces, stage? }`               | `{ result, challenge?, pow? }`                                                         |
| `POST /api/siteverify`   | `{ token, secret?, action?, hostname?, clientIp? }`    | `{ success, challengeId?, issuedAt?, action?, hostname?, error? }`                     |
| `GET /api/receipt/:code` | `?code=` also accepted                                 | `{ valid, code?, message?, issuedAt?, solveMs?, wrong?, reloads?, settings?, error? }` |

**Upgrade the widget and server together.** With timing enabled, `verify` requires
a `streamProof` from the current challenge. The widget sends it automatically.
For custom clients, later frames append 32 lowercase ASCII hex characters after
the pixel data, included in the payload length. The value stays the same for the
challenge. Read it from `FrameDecoder.streamProof` or the return value of
`decodeFrame()`. Keep it across reconnects and discard it on a new challenge.
Missing or mismatched values get `early`. Reloads need only proof of work.

`result` is one of `wrong`, `next`, `solved`, `reloaded`, `expired`, `rejected`
(bad or outdated proof of work) or `early` (the timing or stream check failed).
An `early` response leaves the answer unread and the challenge live. A challenge object never contains the code.
Its `passed` lists the rounds already read; a session is solved once all of them are.
`stage` on a reload moves to another round that is still to be read. The round left behind
keeps its code and its deadline, so this costs a proof of work but, unlike a new code, no
extra difficulty.
A request that names a challenge other than the session's live one gets `expired`
together with the live challenge; a new code is only issued once the old one has timed
out. Over a rate limit, `session`, `verify`, `reload` and `stream` answer HTTP 429 with
`Retry-After`.

By default the session belongs to the IPv4 address or IPv6 /64 that opened it.
A different client sees the same response as for an unknown session. An address
change can therefore restart a round. Set `bindSessionToIp: false` for roaming clients.
If either binding is on, session creation requires a client key. The server refuses
a missing address with HTTP 400. Clients behind the same NAT still share a key.

The fifth wrong answer across all rounds closes the session by default. Verify
returns HTTP 404, just as on idle expiry. The widget starts again from round one.
Early answers, rejected proofs and reloads do not count as wrong answers.

The middleware reads the JSON body itself (at most 8 kB). Mounted after a body parser
such as `express.json()`, it uses the `req.body` that parser left.

### For agents

[`/agent`](https://driftcha.pages.dev/agent) is a small benchmark for agents that drive a
browser: one round, an input and a confirm button, without the widget's click and typing
guards. "change the test" sets the number of digits, color, speed, dot life, noise,
distortion and decoys. The address keeps them, so you can hand your agent an exact test:

```
https://driftcha.pages.dev/agent?mode=color&digits=6&noise=20
```

A right answer shows a message for the agent to pass on, with the time, wrong answers,
settings and a code of its own. `GET /api/receipt/:code` tells whether the code is real. It
proves that somebody passed that test on this server, not that an agent did it without help.
[`instructions.txt`](public/instructions.txt) is written for the agent. Both ask the agent to
check with its user or operator before it sends a solver report on GitHub or Codeberg.

The page opens its session with `benchmark` settings ([`src/benchmark.js`](src/benchmark.js)).
Whoever opens such a session picks how hard it is, so it never gives a pass token.

### What the server enforces

- Codes are generated, rendered and checked only on the server. Frames are streamed as
  1 bit per pixel (black-and-white round) or RGB332 (color round): about 120 kB/s and
  0.9 MB/s at 30 fps.
- Every challenge is single-use: any answer, right or wrong, burns it.
- Proof-of-work prefixes are issued by the server, bound to the challenge and action,
  and single-use. Each wrong answer in the last minute adds two bits of difficulty and
  each reload one (up to +8), counted per client IP so a fresh session doesn't reset
  them. Each bit doubles the work: at the default 16 bits a proof takes about 0.15 s in
  Node.js, two wrong answers (+4 bits, 16 times the work) make it about 2.5 s, four
  (+8 bits) about 40 s (phones are slower). If the difficulty rose while another
  session was open, a lower-difficulty proof gets `rejected` with fresh parameters.
  The challenge stays live.
- Speed bumps, which slow bots down rather than stop them:
  - **Minimum solve time.** The server requires 4 s since the first frame and at
    least 2 s of streaming by default. A later frame carries a random value the
    client must return, since a proxy can keep reading after the client disconnects.
    Reconnecting preserves unfinished progress. Gaps between connections earn nothing,
    and stalls count for at most two frame periods per write. If the server already
    sent the value, it waits another 2 s before sending it on a new connection.
    Receiving the value cannot establish that a person watched the motion.
  - **Rate limits per client IP.** 20 verify / reload requests, 10 new sessions and 60
    stream opens per minute, on top of the open-session cap. IPv6 clients are counted
    per /64, because one subscriber usually has that whole range to rotate through.
- Pass tokens are HMAC-signed, expire after two minutes, and verify only once.
- Limits: open sessions and concurrent streams per IP and in total, request body size,
  and challenge / session lifetimes.

### `createApi(options)`

| Option             | Default          | Description                                                                                                                                                   |
| ------------------ | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stages`           | `DEFAULT_STAGES` | Rounds to play.                                                                                                                                               |
| `length`           | `4`              | Digits per code.                                                                                                                                              |
| `pow`              | `POW`            | `bits`, `count`, `bitsPerWrong`, `bitsPerReload`, `maxPenaltyBits`, `penaltyWindow`.                                                                          |
| `fps`              | `30`             | Stream frame rate.                                                                                                                                            |
| `secret`           | random           | HMAC key for pass tokens. Set it if tokens must survive restarts.                                                                                             |
| `challengeTtl`     | 5 min            | Challenge lifetime.                                                                                                                                           |
| `sessionTtl`       | 15 min           | Idle session lifetime. Only actions with valid proof renew it.                                                                                                |
| `tokenTtl`         | 2 min            | Pass token lifetime.                                                                                                                                          |
| `maxSessions`      | `1000`           | Total open sessions.                                                                                                                                          |
| `maxSessionsPerIp` | `30`             | Open sessions per client IP.                                                                                                                                  |
| `maxWrongAnswers`  | `5`              | Wrong answers across all rounds before the session ends. `Infinity` disables the limit.                                                                       |
| `bindSessionToIp`  | `true`           | Require the opening client key to stream, verify, reload or close a session.                                                                                  |
| `bindTokenToIp`    | `false`          | Require the opening client key when the backend spends a pass token.                                                                                          |
| `maxStreams`       | `64`             | Concurrent frame streams.                                                                                                                                     |
| `minSolveTime`     | 4 s              | Minimum since the first frame. Half must be streamed. `0` disables both checks.                                                                               |
| `rateLimit`        | see description  | Per IP per `window` (1 min): `attempts` (20 verify + reload), `sessions` (10), `streams` (60 stream opens), `receipts` (60 lookups). `Infinity` disables one. |
| `maxStreamsPerIp`  | `16`             | Concurrent frame streams per client IP, so that one address can't take them all.                                                                              |
| `siteverifySecret` | none             | `siteverify` answers only callers that send this as `secret`.                                                                                                 |
| `cors`             | off              | Other origins whose pages may use the widget: `'*'`, an origin, a list, or `origin => boolean`. Never applies to `siteverify`.                                |
| `tokenStore`       | memory           | Remembers spent tokens. See [Several processes](#several-processes).                                                                                          |
| `receiptStore`     | off              | Turns on benchmark sessions for the [agent page](#for-agents) and keeps their receipts: `memoryReceiptStore()`, or your own `{ save, get }`.                  |
| `receiptBaseUrl`   | none             | Where the server is reached, for the link in the pass message.                                                                                                |
| `clientIp`         | socket address   | `req => string`. Behind a reverse proxy, read its client-address header, or everyone shares one IP. IPv6 is counted per /64.                                  |

`createApi()` throws a `RangeError` for settings that cannot work (no stages, `fps` or
`pow.bits` out of range, and so on) instead of failing later inside a request.

### Another origin

To run the server on its own host name, name the sites whose pages may use it:

```js
createApi({ cors: ['https://www.example.com'] });
```

```js
createServerBackend({ endpoint: 'https://captcha.example.com/api' });
```

CORS tells browsers which pages may read the answers. It does not keep scripts out.

### Several processes

A session lives in the process that made it, because its frames are rendered there. Behind
a load balancer, send all of a visitor's `/api` requests to the same process (sticky
sessions, for example by client address).

Pass tokens can be checked by any process that has the same `secret`, but each one
remembers spent tokens only for itself. Give them a shared `tokenStore`, or a token could be
used once per process (and again after a restart). With Redis:

```js
createApi({
  secret: process.env.DRIFTCHA_SECRET,
  tokenStore: {
    // true for the first claim only
    claim: async (id, expiresAt) =>
      (await redis.set(`driftcha:${id}`, 1, { NX: true, PXAT: expiresAt })) === 'OK'
  }
});
```

If the store fails, the token is not accepted.

### Standalone server settings

`npm run serve` and `npm start` read these environment variables:

| Variable                      | Meaning                                                                                                                                                                                                                                    |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `PORT`, `HOST`                | Where to listen: port 8787 on all interfaces by default.                                                                                                                                                                                   |
| `DRIFTCHA_SECRET`             | The `secret` option.                                                                                                                                                                                                                       |
| `DRIFTCHA_SITEVERIFY_SECRET`  | The `siteverifySecret` option.                                                                                                                                                                                                             |
| `DRIFTCHA_BIND_SESSION_TO_IP` | `true` (default) or `false` for session binding.                                                                                                                                                                                           |
| `DRIFTCHA_BIND_TOKEN_TO_IP`   | `true` or `false` (default) for pass token binding.                                                                                                                                                                                        |
| `DRIFTCHA_MAX_WRONG_ANSWERS`  | Positive integer, default `5`. Use `Infinity` to disable.                                                                                                                                                                                  |
| `DRIFTCHA_CORS`               | The `cors` option: origins separated by commas, or `*`.                                                                                                                                                                                    |
| `DRIFTCHA_CLIENT_IP_HEADER`   | Behind a reverse proxy: the header that holds the client address, such as `x-real-ip`. Of a list (`x-forwarded-for`) the last entry counts. Set it only when every request comes through that proxy, or clients can make their address up. |

The server draws digits from built-in vector stroke skeletons
([`src/core/vector-glyphs.js`](src/core/vector-glyphs.js)) because Node.js has no canvas
or fonts. Browser-only mode uses real system fonts.

## How it works

**The image.** The raw field is 260 × 120 pixels, upscaled for display. Every pixel is
a dot with a short random lifetime; when it expires it re-rolls its color.

- **Background:** cut into irregular plates (a weighted Voronoi diagram with wavy
  borders). Each plate is a field-sized dot texture that slides rigidly in its own
  random direction and turns every 0.35–0.9 s. The plate borders stay put.
- **Digits:** each digit's outline drifts slowly inside its slot, while the dots inside
  it flow at the _same speed_ as the background, only in a _different direction_.
  The direction is chosen to stand out from every plate underneath and is re-picked
  immediately if a plate starts moving the same way.
- **Display:** a slowly drifting contrast / brightness / saturation / hue grade and a
  faint random tint are applied in the browser while upscaling.

**Why there is no cheap shortcut.**

- Background and digit dots share speed, lifetime, color distribution and direction
  statistics, so "where do pixels change most" or "where do dots live longest" reveals
  nothing. Pixel change rate depends on |vx| + |vy|, so digit directions are kept
  isotropic too.
- With no dominant flow direction, "align consecutive frames and stack them" only
  lines up one small plate at a time.
- Every plate and every digit has its own independent dot texture, so a single frame
  has no structure at all.
- Font (or stroke variant), weight, size and position vary for each digit, but the
  digits stay upright and unwarped: distortion barely slows machines down and mostly
  hurts people (see [Why distortion is off](#why-distortion-is-off)). The digit **1** is
  always a single vertical stroke (like `l`, `I` or `|`), so it never reads as a 7.
- The answer comes from `crypto.getRandomValues`; the animation uses a separate
  `sfc32` PRNG seeded from it. Recovering the animation PRNG from frames says nothing
  about the answer.

**The buttons.** Verify and New code only act after:

1. **A click check.** Mouse clicks need a trusted press of sane length and travel, plus
   real pointer movement onto the button (no teleporting). Keyboard activation needs a
   trusted Enter/Space keydown with a non-zero hold. Screen-reader activations are
   accepted on `isTrusted` alone.
2. **A proof of work.** Four nonces with a 16-bit zero SHA-256 prefix (well under a
   second on a typical laptop). The search runs in a Web Worker so the animation never
   stutters, with a time-sliced main-thread fallback when workers are blocked.

**The code field.** Only trusted single-digit insertions count, tracked in a shadow
copy that script-set values and synthetic events cannot reach. Each digit must match a
trusted keydown; paste, drop and autocorrect are blocked; and typing rhythm and key
hold times are checked for scripted regularity.

## Security model

**Read this before using Driftcha for anything real.**

- **Browser-only mode** generates, renders and checks the challenge in the page, so the
  answer is in client memory and any script on the page can read it. It raises the cost
  of naive automation and nothing more.
- **Mock-server mode** has the right shape: the code, the shapes and the checks stay on
  the server, and the page only ever sees noise frames. A bot has to actually read the
  motion. But it is a _reference implementation_: all state is in memory (one process,
  lost on restart), the limits are simple, and it has not been hardened or load-tested.
  For production you would add a shared store for spent tokens (`tokenStore`) and sticky
  sessions if you run several processes, real rate limiting at the edge, TLS, monitoring, and capacity planning for the streaming
  bandwidth. Its per-IP limits and penalties also hit everyone behind a shared address
  (office NAT, carrier-grade NAT) together.
- The click and typing checks run in the browser. They are behavioral signals that
  filter out lazy automation; a server cannot verify them.
- Motion-based perception is exactly what a determined attacker with computer vision
  will target, and with the default settings it is easy (see below). Treat Driftcha as
  a speed bump and one layer of defense, never your only one.

### Measured: how easily can the digits be cut out?

We attacked the mock server with a simple probe that sees only the frame stream: block
matching between consecutive frames, averaged over a fraction of a second. The probe
score is how accurately digit pixels can be told from the surrounding background by
their estimated motion (50% = chance, 100% = perfect), best of three block sizes and
averaging windows, 3 challenges each. The human column is one tester using the lab page.

| Motion settings                                      | Probe accuracy | A person                                    |
| ---------------------------------------------------- | -------------- | ------------------------------------------- |
| Default: `life 0.22–0.55 s`, no `noise`, no `jitter` | ~93%           | ~2 s per digit, almost never wrong          |
| Short dot life: `life 0.03–0.07 s`                   | ~85%           |                                             |
| `noise 0.5`                                          | ~78%           |                                             |
| `life 0.06–0.12 s`, `noise 0.3`, `jitter 0.3`        | ~72%           | ~3 s per digit, 1–2 digits wrong most times |
| `life 0.05–0.10 s`, `noise 0.5`, `jitter 0.5`        | ~59%           | unreadable                                  |

What this means:

- **With the defaults, the digits come out cleanly.** About two seconds of stream and
  half a second of computing produce a motion image that reads like printed text, for
  any OCR engine or vision-language model. The machine is faster than a person.
- **Tuning does not open a gap.** `noise`, `jitter` and short dot lives push the probe
  toward chance, but people lose the digits at about the same point. Wherever a person
  reads reliably, this simple probe separates the digits well, and a stronger attacker
  (for example a neural network trained on unlimited labeled frames from this
  open-source engine) would do better still.
- **So Driftcha is a speed bump, not a defense.** It stops screenshot-and-OCR bots and
  forces an attacker to write motion analysis, and in mock-server mode each attempt
  costs a session, a proof of work and a few seconds of streaming. Any protection beyond
  that comes from server-side limits, not from the image. The defaults favour people;
  the knobs remain for experiments (`/lab/` on the dev server).

Also note: a motion-only CAPTCHA cannot be solved by blind users and may be hard for
some people with low vision or motion sensitivity. Always offer an
[accessible alternative](#accessibility).

## Project layout

```
driftcha/
├── index.html              Demo page
├── agent.html              Agent page: the browser benchmark at /agent
├── lab/                    Tuning lab: live settings + your own accuracy (dev server, /lab/)
├── demo/                   Demo scripts and styles, logo.svg, favicon.svg
├── public/                 Served as is: llms.txt, instructions.txt, share card, the demo's font
├── docs/                   README GIF, social preview image and its HTML source
├── cloudflare/             The live demo: Pages site, Worker and Durable Object
├── examples/form/          A sign-up form with its backend (`npm run example`)
├── scripts/
│   ├── bot-starter.mjs     Solver skeleton: the whole protocol except reading the digits
│   ├── demo-gif.mjs        Renders the README GIF from the noise engine
│   └── glyph-samples.mjs   Clean digit images for OCR tests
├── server/
│   ├── api.js              Mock server: sessions, frame streaming, checks, tokens
│   ├── api.d.ts            Its TypeScript declarations
│   ├── static.js           Static file handler for the standalone server
│   ├── env.js              Its settings from environment variables
│   └── index.js            Standalone server (API + built demo)
├── src/
│   ├── index.js            Public API
│   ├── index.d.ts          TypeScript declarations
│   ├── element.js          <driftcha-widget> form control
│   ├── standalone.js       Entry of the script-tag build
│   ├── driftcha.js         Widget: DOM, flow, PoW-protected buttons
│   ├── driftcha.css        Widget styles (themable via --dc-* properties)
│   ├── config.js           Field size, default stages, PoW defaults
│   ├── benchmark.js        Settings of the agent page, shared with the server
│   ├── validate.js         Settings checks shared by the backends
│   ├── messages.js         UI strings
│   ├── locales.js          Translations
│   ├── backends/
│   │   ├── local.js        Browser-only backend
│   │   └── server.js       Server backend + streamed frame source
│   ├── core/
│   │   ├── scene.js        Raw noise field (DOM-free; runs in Node too)
│   │   ├── plates.js       Background plates
│   │   ├── layer.js        Digit / decoy layers
│   │   ├── canvas-glyphs.js  Digit masks from system fonts (browser)
│   │   ├── vector-glyphs.js  Digit masks from stroke skeletons (server)
│   │   ├── mask.js         Shared warp + crop
│   │   ├── codec.js        Frame stream wire format
│   │   ├── random.js       Web Crypto helpers + sfc32 noise PRNG
│   │   ├── grade.js        Display color grading
│   │   └── renderer.js     Canvas, animation loop, upscaling
│   ├── guards/
│   │   ├── signals.js      Shared trusted-input bookkeeping
│   │   ├── typing.js       Code field integrity checks
│   │   └── click.js        Button click checks
│   └── pow/
│       ├── sha256.js       Synchronous SHA-256
│       └── pow.js          Proof of work (Web Worker + fallback)
├── test/                   Unit and API tests (node:test)
└── test-d/                 Compile-only checks for the type declarations
```

## Development

| Command                 | What it does                                                                                         |
| ----------------------- | ---------------------------------------------------------------------------------------------------- |
| `npm run dev`           | Dev server with hot reload and the mock API under `/api`.                                            |
| `npm test`              | Unit and API tests (SHA-256, proof-of-work, frame codec, glyphs, full server flow).                  |
| `npm run lint`          | ESLint.                                                                                              |
| `npm run format`        | Prettier (`format:check` to verify only).                                                            |
| `npm run typecheck`     | Checks the TypeScript declarations against `test-d/`.                                                |
| `npm run build`         | Builds the demo site into `dist/` and the script-tag build into `dist/lib/`.                         |
| `npm run preview`       | Serves the built `dist/` (with the mock API).                                                        |
| `npm run serve`         | Builds, then runs the standalone mock server on port 8787 (`PORT` and `HOST` to change).             |
| `npm run example`       | Runs the example form on port 8788.                                                                  |
| `npm start`             | Runs the standalone mock server without rebuilding.                                                  |
| `npm run demo:gif`      | Renders `docs/demo.gif` (`-- --code 1234 --stage color --seconds 3 --scale 2`).                      |
| `npm run glyph-samples` | Writes clean digit images plus an answer key for OCR/VLM testing (`-- --distortion 0.5 --count 20`). |

With `npm run dev` running, open `/lab/` to try motion settings live and measure how
often you read the code correctly with each.

See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines and [SECURITY.md](SECURITY.md) for
reporting vulnerabilities. Changes are listed in [CHANGELOG.md](CHANGELOG.md).

**Cloudflare:** the live demo is a Pages site plus one Worker whose Durable Object runs the
mock server ([`cloudflare/`](cloudflare/)). Durable Objects need a Workers plan that
includes them. To deploy your own, change the names in both `wrangler.jsonc` files, then:

```bash
npm run build
(cd cloudflare && npx wrangler deploy)
(cd cloudflare/pages && npx wrangler pages deploy --branch main)
```

**GitHub Pages:** the included workflow (`.github/workflows/pages.yml`) builds and
publishes the demo on every push to `main`. Pages is static hosting, so the demo there
runs in browser-only mode. Enable it once under _Settings → Pages → Source: GitHub Actions_.

**Branding:** [`demo/logo.svg`](demo/logo.svg) is the full logo and
[`demo/favicon.svg`](demo/favicon.svg) a simplified 3×3 mark for 16–32 px.
[`docs/social-preview.png`](docs/social-preview.png) (1280×640) is ready for
_Settings → General → Social preview_; its source is `docs/social-preview.html`.

**Browser support:** current Chrome, Edge, Firefox and Safari. Uses ES2022 class
fields, form-associated custom elements, `beforeinput`, Pointer Events, streaming `fetch` and Web Workers. Where canvas
filters are missing, the color grade falls back to a CSS filter on the canvas element.

## License and credit

[MIT](LICENSE). Use it for anything; keep the copyright notices, and a link back is
appreciated.

Driftcha was created by [kaihong66](https://github.com/iisHong0w0) in
[reverie-0606/driftcha](https://github.com/reverie-0606/driftcha). The original notice in
`LICENSE` is kept, with one for this fork's changes below it. The demo's typeface, Martian
Mono, is under the [SIL Open Font License](public/fonts/OFL.txt).
