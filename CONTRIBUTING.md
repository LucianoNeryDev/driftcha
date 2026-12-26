# Contributing to Driftcha

Thanks for your interest! This is Luciano Nery's fork of
[reverie-0606/driftcha](https://github.com/reverie-0606/driftcha); issues and pull requests
about anything in this repository belong here, not there. Bug reports, solver experiments,
difficulty tuning, accessibility ideas and code are all welcome.

## Getting started

Requires Node.js 20.19 or newer.

```bash
git clone https://github.com/LucianoNeryDev/driftcha.git
cd driftcha
git switch dev
npm install
npm run dev
```

The dev server includes the mock API, and the demo page can switch between
"mock server" and "browser only". The agent page is at `/agent`.

## Branches

Work happens on `dev`; `main` is what the [live demo](https://driftcha.pages.dev) runs. Branch
off `dev` and open your pull request against `dev`, on GitHub or
[Codeberg](https://codeberg.org/LucianoNeryDev/driftcha). The code also lives on
[git.lucianonery.dev](https://git.lucianonery.dev/LucianoNeryDev/driftcha), and the three are kept in sync.

## Before opening a pull request

```bash
npm run lint
npm run format:check   # or `npm run format` to fix
npm run typecheck
npm test
npm run build
```

CI runs the same commands.

## Guidelines

- **No runtime dependencies.** The widget and the mock server use only web
  platform and Node.js built-ins. Dev dependencies are fine.
- **Keep the engine DOM-free.** `src/core/scene.js`, `plates.js`, `layer.js`,
  `vector-glyphs.js`, `codec.js` and `src/pow/` must run on Node.js; the server
  imports them.
- **Don't break the statistics.** Digits and background must keep sharing dot
  speed, lifetime, color distribution and direction statistics. If you change the
  motion model, explain in the PR why no single-frame or per-pixel statistic gives
  the digits away.
- **Test what you change.** Tests use `node:test` and live in `test/`. Server
  changes should extend `test/api.test.js`.
- **Update the docs.** User-visible changes go in `CHANGELOG.md` under
  _Unreleased_, and in the README if they change usage.
- **Keep commits focused**, with a clear message.

## Reporting security issues

Please don't open public issues for vulnerabilities in mock-server mode.
[Report them privately](https://github.com/LucianoNeryDev/driftcha/security/advisories/new); see
[SECURITY.md](SECURITY.md).

## License

By contributing, you agree that your contributions are licensed under the
[MIT License](LICENSE).
