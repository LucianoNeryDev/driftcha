// The agent page: one round against the server, with settings from the address. It has
// none of the widget's click and typing guards, since a driven browser is the point here.
import { createServerBackend, solvePow } from '../src/index.js';
import { Renderer } from '../src/core/renderer.js';
import { SETTINGS, settingsFromQuery, settingsToQuery } from '../src/benchmark.js';
import { copyText } from './controls.js';

const API = './api';
const EARLY_TRIES = 6;
const SLIDERS = {
  digits: { label: 'digits', unit: '' },
  speed: { label: 'speed', unit: ' px/s' },
  life: { label: 'dot life', unit: ' ms' },
  noise: { label: 'noise', unit: ' %' },
  distortion: { label: 'distortion', unit: ' %' },
  decoys: { label: 'decoys', unit: '' }
};

const $ = id => document.getElementById(id);
const code = $('code');
const form = $('settings-form');
const renderer = new Renderer($('field'));

let settings = settingsFromQuery(location.search);
let backend = null;
let run = 0; // counts starts, so that an answer to an older one is ignored
let busy = false;
let paused = matchMedia('(prefers-reduced-motion: reduce)').matches;

const say = text => {
  $('status').textContent = text;
};
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function fail(error) {
  if (error.status === 429)
    say(`too many requests from your address. try again in ${error.retryAfter ?? 60} s.`);
  else if (error.status) say(`the server refused: ${error.message}`);
  else say('can’t reach the server. press “new code” to try again.');
}

// ---------------------------------------------------------------- the round

function show(challenge, text) {
  const { source } = challenge;
  code.value = '';
  code.maxLength = challenge.length + 4; // room for spaces in a pasted code
  for (const element of document.querySelectorAll('.digits')) element.textContent = challenge.length;
  source.onError = fail;
  source.onEnd = () => say('this code ran out of time. press “new code”.');
  renderer.setSource(source, settings.mode === 'color');
  say(text);
}

async function start() {
  const mine = ++run;
  busy = false;
  backend?.dispose();
  backend = createServerBackend({ endpoint: API, benchmark: settings });
  $('test').hidden = false;
  $('passed').hidden = true;
  say('loading…');
  try {
    const challenge = await backend.start();
    if (mine !== run) return challenge.source.dispose();
    renderer.start();
    show(challenge, paused ? 'paused. press “play” to see the motion.' : 'watch, type, confirm.');
  } catch (error) {
    if (mine === run) fail(error);
  }
}

/** Sends an action with its proof of work, again if it came too soon after the first frame. */
async function send(action, payload) {
  for (let tries = 1; ; tries++) {
    const pow = backend.powParams(action);
    if (!pow) throw Object.assign(new Error('no code to answer yet'), { status: 409 });
    const nonces = await solvePow(pow.prefix, pow.bits, pow.count);
    const outcome = await backend.act(action, { ...payload, nonces });
    if (!['early', 'rejected'].includes(outcome.result) || tries === EARLY_TRIES) return outcome;
    await sleep(1500);
  }
}

async function act(action, payload) {
  if (busy) return;
  const mine = run;
  busy = true;
  $('confirm').setAttribute('aria-disabled', 'true');
  say(action === 'verify' ? 'checking…' : 'getting a new code…');
  try {
    const outcome = await send(action, payload);
    if (mine !== run) return outcome.challenge?.source.dispose();
    if (outcome.result === 'solved') pass(outcome);
    else if (outcome.result === 'wrong')
      show(outcome.challenge, `wrong. ${payload.answer} was not the code. here is a new one.`);
    else if (outcome.result === 'expired')
      show(outcome.challenge, 'that code had run out of time. here is a new one.');
    else if (outcome.result === 'reloaded') show(outcome.challenge, 'here is a new code.');
    else say('the server did not read that answer. press “confirm” again.');
  } catch (error) {
    if (mine === run) fail(error);
  } finally {
    if (mine === run) {
      busy = false;
      $('confirm').removeAttribute('aria-disabled');
    }
  }
}

function pass({ message, receipt }) {
  renderer.detach();
  renderer.stop();
  $('test').hidden = true;
  $('passed').hidden = false;
  $('message').textContent = message;
  $('check').hidden = !receipt;
  if (receipt) $('check').firstElementChild.href = `${API}/receipt/${receipt}`;
  $('passed').querySelector('h1').focus();
}

$('answer').addEventListener('submit', event => {
  event.preventDefault();
  const answer = code.value.replace(/\s/g, '');
  if (!/^\d+$/.test(answer) || answer.length !== Number(document.querySelector('.digits').textContent)) {
    code.setAttribute('aria-invalid', 'true');
    say(`type all ${document.querySelector('.digits').textContent} digits first.`);
    return code.focus();
  }
  act('verify', { answer });
});
code.addEventListener('input', () => code.removeAttribute('aria-invalid'));

$('new-code').addEventListener('click', () => {
  // Without a code to replace (the server was away or the limit was hit), start over.
  if (backend.powParams('reload')) act('reload', {});
  else start();
});

function setPaused(value) {
  paused = value;
  renderer.setPaused(paused);
  $('pause').textContent = paused ? 'play' : 'pause';
}
$('pause').addEventListener('click', () => setPaused(!paused));
$('again').addEventListener('click', start);

// ---------------------------------------------------------------- settings

for (const [name, { label, unit }] of Object.entries(SLIDERS)) {
  const { min, max } = SETTINGS[name];
  const row = document.createElement('label');
  row.className = 'slider';
  const text = document.createElement('span');
  text.textContent = label;
  const input = Object.assign(document.createElement('input'), { type: 'range', name, min, max });
  const output = document.createElement('output');
  input.addEventListener('input', () => showValue(input, output, unit));
  row.append(text, input, output);
  $('sliders').append(row);
}

function showValue(input, output, unit) {
  output.textContent = `${input.value}${unit}`;
  if (unit) input.setAttribute('aria-valuetext', output.textContent);
}

function fillForm(values) {
  form.elements.mode.value = values.mode;
  for (const [name, { unit }] of Object.entries(SLIDERS)) {
    const input = form.elements[name];
    input.value = values[name];
    showValue(input, input.nextElementSibling, unit);
  }
}

/** Keeps the address in step with the form, so it can be copied from the browser too. */
function save() {
  const query = settingsToQuery(settingsFromQuery(new FormData(form)));
  history.replaceState(null, '', query ? `?${query}` : location.pathname);
  return query;
}

/** Restarts the round if the form's settings are not the ones being played. */
function apply() {
  if (save() === settingsToQuery(settings)) return;
  settings = settingsFromQuery(location.search);
  start();
}

form.addEventListener('change', save);
form.addEventListener('submit', event => {
  event.preventDefault();
  apply();
});
$('reset').addEventListener('click', () => {
  fillForm(settingsFromQuery(''));
  apply();
});
$('copy-link').addEventListener('click', event => {
  apply();
  copyText(event.currentTarget, location.href);
});
$('copy-message').addEventListener('click', event => copyText(event.currentTarget, $('message').textContent));

addEventListener('pagehide', () => backend?.dispose());
// Back from another page: a new round, unless there is a message to keep.
addEventListener('pageshow', event => event.persisted && $('passed').hidden && start());

fillForm(settings);
setPaused(paused);
start();
