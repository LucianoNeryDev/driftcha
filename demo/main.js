import { createDriftcha, createLocalBackend, createServerBackend } from '../src/index.js';
import { LOCALES } from '../src/locales.js';
import { choices, mountCopyButtons, mountScrollers, panels } from './controls.js';
import { mountMeasured, mountMotion, mountProofOfWork } from './figures.js';
import { highlight } from './highlight.js';
import { motion } from './motion.js';
import { mountTrace } from './trace.js';
import { mountWordmark } from './wordmark.js';

const API = './api';
const MAX_EVENTS = 4;

const $ = id => document.getElementById(id);
const eventsList = $('events');
const language = $('language');

const NOTES = {
  server: 'the server streams the frames. the answer never reaches this page.',
  local: 'everything runs in this page, so the answer is in its memory. fine for static hosting.',
  offline: 'no server here, so the widget runs in the browser. npm run dev starts one.'
};

function logEvent(name, detail) {
  eventsList.querySelector('.log-empty')?.remove();
  const item = document.createElement('li');
  const label = document.createElement('b');
  label.textContent = name;
  item.append(label, ` ${detail}`);
  eventsList.prepend(item);
  while (eventsList.children.length > MAX_EVENTS) eventsList.lastElementChild.remove();
}

/** Plays the part of your site's backend: checks the pass token with the server. */
async function verifyToken(token) {
  try {
    const res = await fetch(`${API}/siteverify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token })
    });
    const result = await res.json();
    logEvent('siteverify', result.success ? 'success, the token is now spent' : `failed: ${result.error}`);
  } catch {
    logEvent('siteverify', 'request failed');
  }
}

async function hasServer() {
  try {
    const res = await fetch(`${API}/health`, { cache: 'no-store' });
    return res.ok && (await res.json()).ok === true;
  } catch {
    return false;
  }
}

/* ---------------------------------------------------------------- page */

mountCopyButtons();
mountScrollers(document.querySelectorAll('pre, .scroll'));
document.querySelectorAll('code[data-lang]').forEach(highlight);
panels($('start'));
panels($('use').querySelector('.panels'));
mountWordmark($('wordmark'));
mountMotion();
mountMeasured();
mountProofOfWork();

const motionSwitch = $('motion-switch');
function showMotion(on) {
  document.documentElement.dataset.motion = on ? 'on' : 'off';
  motionSwitch.setAttribute('aria-pressed', String(on));
  motionSwitch.querySelector('.switch-state').textContent = on ? 'on' : 'off';
}
motionSwitch.addEventListener('click', () => motion.set(!motion.on));
motion.listen(showMotion);
showMotion(motion.on);

/* ---------------------------------------------------------------- widget */

const serverAvailable = await hasServer();
let widget = null;
let mode = serverAvailable ? 'server' : 'local';

function mount() {
  widget?.destroy();
  $('mode-note').textContent = serverAvailable ? NOTES[mode] : NOTES.offline;
  $('modes-table').dataset.active = mode;

  widget = createDriftcha('#captcha', {
    theme: 'dark',
    autoplay: motion.on,
    lang: language.value,
    messages: LOCALES[language.value],
    backend:
      mode === 'server' ? createServerBackend({ endpoint: API, action: 'demo' }) : createLocalBackend(),
    onStageChange: ({ index, stage }) => logEvent('onStageChange', `round ${index + 1}, ${stage.id}`),
    onExpire: () => logEvent('onExpire', 'the token ran out'),
    onFail: ({ stage, reason }) => logEvent('onFail', `round ${stage + 1}, ${reason}`),
    onSuccess: ({ token }) => {
      logEvent('onSuccess', token ? `token ${token.slice(0, 16)}…` : 'no token in this mode');
      if (token) verifyToken(token);
    }
  });
}

for (const option of $('mode').children) {
  option.disabled = option.dataset.mode === 'server' && !serverAvailable;
  option.setAttribute('aria-checked', String(option.dataset.mode === mode));
}
choices($('mode'), item => {
  if (widget && item.dataset.mode === mode) return;
  mode = item.dataset.mode;
  mount();
});
language.addEventListener('change', mount);
motion.listen(on => (on ? widget.play() : widget.pause()));

mountTrace(API, serverAvailable);
