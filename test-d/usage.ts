// Compile-only checks for the public type declarations (`npm run typecheck`).
import http from 'node:http';
import {
  DEFAULT_STAGES,
  checkPow,
  solvePow,
  createDriftcha,
  createLocalBackend,
  createServerBackend,
  type Backend,
  type Driftcha,
  type Stage
} from '../src/index.js';
import '../src/element.js';
import { LOCALES, matchLocale } from '../src/locales.js';
import {
  clientKey,
  createApi,
  memoryReceiptStore,
  memoryTokenStore,
  type ReceiptStore,
  type TokenStore
} from '../server/api.js';

const stages: Stage[] = DEFAULT_STAGES.map(stage => ({ ...stage, decoys: 1 }));
const local: Backend = createLocalBackend({ stages, length: 5, pow: { bits: 14 } });
const remote: Backend = createServerBackend({ endpoint: '/api', action: 'login', suspendAfter: 5000 });
createServerBackend({ benchmark: { mode: 'color', digits: 6 } });

const widget: Driftcha = createDriftcha('#captcha', {
  backend: Math.random() > 0.5 ? local : remote,
  theme: 'dark',
  messages: { verify: 'Check', stages: { mono: { label: 'B/W' } } },
  lang: 'en',
  autoplay: false,
  fieldName: 'driftcha-token',
  restartable: false,
  alternative: { label: 'Email me a link', onSelect: event => event.preventDefault() },
  onExpire: ({ challengeId }) => console.log(challengeId),
  onSuccess: ({ challengeId, token }) => console.log(challengeId, token?.length),
  onFail: ({ stage, reason }) => console.log(stage, reason === 'typing'),
  onStageChange: ({ index, stage }) => console.log(index, stage.color)
});
widget.toggleZoom();
if (widget.paused) widget.play();
widget.restart({ focus: false });
if (widget.solved && widget.token) widget.destroy();

const ok: boolean = checkPow('prefix:', 16, 4, [1, 2, 3, 4]);
solvePow('prefix:', 8, 1, progress => console.log(progress), AbortSignal.timeout(1000)).then(console.log);
console.log(ok);

const receipts: ReceiptStore = memoryReceiptStore({ max: 100 });
console.log(receipts.get('DRIFT-2345-6789'));

const api = createApi({
  secret: 'dev',
  fps: 24,
  siteverifySecret: 'shared with the site backend',
  cors: ['https://example.com'],
  maxStreamsPerIp: 4,
  maxWrongAnswers: 3,
  bindSessionToIp: true,
  bindTokenToIp: true,
  tokenStore: { claim: async (id, expiresAt) => id.length > 0 && expiresAt > Date.now() },
  receiptStore: receipts,
  receiptBaseUrl: 'https://driftcha.pages.dev',
  rateLimit: { streams: 30, receipts: 30 },
  clientIp: req => String(req.headers['x-real-ip'] ?? req.socket.remoteAddress),
  onChallenge: ({ code }) => console.log(code.length)
});
const key: string = clientKey('2001:db8::1');
console.log(key);
const store: TokenStore = memoryTokenStore();
console.log(store.claim('id', Date.now()));
api.verifyToken('token', { action: 'login', clientIp: '192.0.2.1' }).then(result => {
  if (result.success) console.log(result.hostname?.length);
  else console.log(result.error === 'client-mismatch');
});
http.createServer((req, res) => api.middleware(req, res, () => res.end())).listen(8787);

const element = document.createElement('driftcha-widget');
element.required = true;
element.messages = { ...LOCALES[matchLocale(navigator.language)], verify: 'Go' };
element.addEventListener('driftcha-success', e => console.log(e.detail.token, element.value.length));
element.widget?.pause();

// @ts-expect-error -- theme must be 'light' or 'dark'
createDriftcha('#x', { theme: 'blue' });
