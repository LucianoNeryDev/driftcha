#!/usr/bin/env node
// A sign-up form protected by Driftcha, end to end: `npm run example`, then open
// http://localhost:8788. No build step and no dependencies.
//
//   index.html   the page: <driftcha-widget> inside an ordinary form
//   server.js    the site's backend: mounts the Driftcha API and checks the pass token

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createApi } from '../../server/api.js';
import { createStatic } from '../../server/static.js';

const PORT = Number(process.env.PORT) || 8788;
const HOST = process.env.HOST || '127.0.0.1';
const BODY_LIMIT = 16_384;

const PROBLEMS = {
  'expired-token': 'The check ran out before the form was sent. Please do it again.',
  'already-used': 'This form was already sent.'
};

const captcha = createApi({ secret: process.env.DRIFTCHA_SECRET, bindTokenToIp: true });
const page = await readFile(new URL('./index.html', import.meta.url), 'utf8');
// The widget's source files, under /driftcha/. Your bundler or a copy of dist/lib/ does this job.
const widgetFiles = createStatic(fileURLToPath(new URL('../../src', import.meta.url)));

const escapeHtml = text => text.replace(/[&<>"']/g, ch => `&#${ch.charCodeAt(0)};`);

function render(res, status, { notice = '', tone = '', email = '' } = {}) {
  const html = page
    .replace('<!-- notice -->', () =>
      notice ? `<p class="notice" data-tone="${tone}" role="status">${escapeHtml(notice)}</p>` : ''
    )
    .replace('value=""', () => `value="${escapeHtml(email)}"`);
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(html);
}

async function readForm(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > BODY_LIMIT) return null;
  }
  return new URLSearchParams(body);
}

async function signUp(req, res) {
  const form = await readForm(req);
  if (!form) return res.writeHead(413, { Connection: 'close' }).end();
  const email = (form.get('email') ?? '').trim();

  // Check your own fields first: the token can be spent only once.
  if (!/^\S+@\S+$/.test(email)) {
    return render(res, 422, { notice: 'Enter an email address.', tone: 'error', email });
  }

  // The widget's word means nothing until the token has been checked here.
  const check = await captcha.verifyToken(form.get('driftcha-token'), {
    action: 'sign-up',
    clientIp: req.socket.remoteAddress
  });
  if (!check.success) {
    const notice = PROBLEMS[check.error] ?? 'Please complete the check below.';
    return render(res, 422, { notice, tone: 'error', email });
  }

  // ... create the account here ...
  render(res, 200, { notice: `Thanks, ${email} is signed up. (Nothing was stored.)`, tone: 'ok' });
}

const server = http.createServer((req, res) => {
  captcha.middleware(req, res, async () => {
    try {
      const { pathname } = new URL(req.url, 'http://localhost');
      if (req.method === 'POST' && pathname === '/sign-up') return await signUp(req, res);
      if (pathname.startsWith('/driftcha/')) {
        req.url = pathname.slice('/driftcha'.length);
        return widgetFiles(req, res);
      }
      if (req.method === 'GET' && pathname === '/') return render(res, 200);
      if (req.method === 'GET' && pathname === '/help') {
        const notice = 'Your own alternative goes here: a sign-in link by email, a support address, …';
        return render(res, 200, { notice });
      }
      res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
    } catch (err) {
      console.error(err);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });
});

server.listen(PORT, HOST, () => console.log(`Example form at http://${HOST}:${server.address().port}`));
