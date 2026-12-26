# Security policy

Driftcha is an **experimental** CAPTCHA. It has not been audited, and no CAPTCHA
stops a determined, well-funded attacker. Read the
[security model](README.md#security-model) before relying on it, and treat it as one
layer of defense, never the only one.

This policy covers [LucianoNeryDev/driftcha](https://github.com/LucianoNeryDev/driftcha), a fork of
[reverie-0606/driftcha](https://github.com/reverie-0606/driftcha), and its live demo.

## Supported versions

This fork has no numbered releases yet. Fixes go to `main`, which is also what the live demo
runs, so please check against the latest `main` first. Versions 0.1.0 and 0.2.0 in the
changelog are the original project's and get no fixes here.

## What counts as a vulnerability

Please report privately:

- Ways to learn the answer in **mock-server mode** without solving the visual
  challenge (leaks through the API, the frame stream, timing, tokens, …).
- Forging, replaying or reusing pass tokens, proofs of work or challenges.
- Ways to crash, exhaust or take over the mock server (`server/`).
- Script injection (XSS) through the widget or the demo page.

Please open a **public issue** instead for:

- Anything in **browser-only mode** where the answer is readable from page memory.
  That is documented and expected.
- Automated solvers that read the motion (computer vision, optical flow, ML).
  These are research results rather than secrets, and they help tune the
  difficulty. Sharing them openly is welcome.
- Bypasses of the client-side click and typing checks. They are behavioral
  signals, not security boundaries.

## The live demo

You may test <https://driftcha.pages.dev> for anything listed above, and run solvers
against it. It is one small shared server, so no load or denial-of-service testing, and
nothing aimed at Cloudflare's own infrastructure. To probe resource exhaustion, run the
server on your own machine.

## How to report

[Report it privately on GitHub](https://github.com/LucianoNeryDev/driftcha/security/advisories/new)
(_Security_ tab, _Report a vulnerability_). If you know that the original project
has the flaw too, say so. Please include:

- the commit,
- the mode (mock server, browser only or the live demo),
- steps to reproduce or a proof of concept,
- the impact you expect.

You should get a reply within 7 days. Once a fix is released, we are happy to
credit you in the changelog unless you prefer to stay anonymous.
