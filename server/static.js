import { createReadStream, statSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8'
};

/**
 * Minimal static file handler for the standalone mock server: GET and HEAD,
 * files below `root` only, `index.html` for directories requested with a
 * trailing slash, and `/page` for `page.html`.
 * @param {string} root directory to serve
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => void}
 */
export function createStatic(root) {
  const base = resolve(root);
  const plain = (res, status, text) =>
    res
      .writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' })
      .end(text);

  return function serveStatic(req, res) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD');
      return plain(res, 405, 'Method not allowed');
    }
    let path;
    try {
      path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    } catch {
      return plain(res, 400, 'Bad request');
    }
    if (path.includes('\0')) return plain(res, 400, 'Bad request');
    if (path.endsWith('/')) path += 'index.html';
    else if (!extname(path)) path += '.html';

    const file = resolve(base, `.${path}`);
    if (file !== base && !file.startsWith(base + sep)) return plain(res, 403, 'Forbidden');
    let stat;
    try {
      stat = statSync(file);
    } catch {
      return plain(res, 404, 'Not found');
    }
    if (!stat.isFile()) return plain(res, 404, 'Not found');

    res.writeHead(200, {
      'Content-Type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
      'Content-Length': stat.size,
      'X-Content-Type-Options': 'nosniff'
    });
    if (req.method === 'HEAD') return res.end();
    // The file can vanish or become unreadable after the stat; without a listener
    // that stream error would be an uncaught exception.
    createReadStream(file)
      .on('error', () => res.destroy())
      .pipe(res);
  };
}
