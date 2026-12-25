// Entry of the script-tag build (`npm run build` writes it to dist/lib/driftcha.js):
// registers <driftcha-widget> and exposes everything else as `window.Driftcha`.
export * from './index.js';
export * from './locales.js';
export { DriftchaElement } from './element.js';
