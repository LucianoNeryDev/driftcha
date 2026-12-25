// The figures that run in the page: the noise itself, the settings people and
// machines were compared on, and the proof of work.
import { DEFAULT_STAGES, POW } from '../src/config.js';
import { secureCode, secureHex } from '../src/core/random.js';
import { createSha256 } from '../src/pow/sha256.js';
import { solvePow } from '../src/pow/pow.js';
import { Field } from './field.js';
import { choices } from './controls.js';
import { setCode } from './highlight.js';
import { motion } from './motion.js';

const $ = id => document.getElementById(id);
const MONO = DEFAULT_STAGES[0];

/* ---------------------------------------------------------------- only in motion */

const VIEW_NOTES = {
  play: 'the digits surface as soon as the dots move.',
  freeze: 'one frame. no pixel, region or shade differs from the rest.',
  direction: 'color is the direction of drift, taken from inside the engine. the server never sends it.'
};

export function mountMotion() {
  const canvas = $('motion-field');
  const input = $('motion-code');
  const field = new Field(canvas);
  let view;
  let held = false;

  const update = () => field.freeze(held || view === 'freeze');
  field.show(MONO, secureCode(4));

  choices($('motion-view'), item => {
    view = item.dataset.view;
    $('motion-note').textContent = VIEW_NOTES[view];
    field.tint(view === 'direction');
    update();
  });

  // Asking for a moving view is asking for motion.
  $('motion-view').addEventListener('click', event => {
    if (event.target.closest('[data-view="play"], [data-view="direction"]')) motion.set(true);
  });

  canvas.addEventListener('pointerdown', () => {
    held = true;
    update();
  });
  for (const type of ['pointerup', 'pointercancel']) {
    window.addEventListener(type, () => {
      if (!held) return;
      held = false;
      update();
    });
  }

  input.addEventListener('input', () => {
    input.value = input.value.replace(/\D/g, '');
    field.show(MONO, input.value || secureCode(4));
  });
}

/* ---------------------------------------------------------------- machine against person */

// The rows of "Measured" in the README.
const SETTINGS = {
  default: {},
  short: { life: [0.03, 0.07] },
  noise: { noise: 0.5 },
  mixed: { life: [0.06, 0.12], noise: 0.3, jitter: 0.3 },
  heavy: { life: [0.05, 0.1], noise: 0.5, jitter: 0.5 }
};

export function mountMeasured() {
  const field = new Field($('measured-field'));
  const reveal = $('measured-reveal');
  const answer = $('measured-answer');
  let stage = MONO;
  let code = '';

  function next() {
    code = secureCode(4);
    answer.textContent = 'read it, then check.';
    reveal.disabled = false;
    field.show(stage, code);
  }

  choices($('settings'), item => {
    stage = { ...MONO, ...SETTINGS[item.dataset.setting] };
    const { life, noise, jitter } = stage;
    setCode($('measured-code'), `life: [${life.join(', ')}],\nnoise: ${noise},\njitter: ${jitter}`);
    next();
  });
  reveal.addEventListener('click', () => {
    answer.textContent = `it says ${code}.`;
    reveal.disabled = true;
  });
  $('measured-new').addEventListener('click', next);
}

/* ---------------------------------------------------------------- proof of work */

const count = new Intl.NumberFormat('en');

export function mountProofOfWork() {
  const run = $('pow-run');
  const rows = $('pow-rows');
  const progress = $('pow-progress');
  const result = $('pow-result');
  const hash = createSha256();
  let bits = POW.bits;
  let job = null;

  function fill(prefix, nonces) {
    rows.replaceChildren(
      ...nonces.map(nonce => {
        const row = document.createElement('tr');
        const head = document.createElement('td');
        head.textContent = nonce ?? '–';
        const cell = document.createElement('td');
        const word =
          nonce === null ? '·'.repeat(32) : (hash(prefix + nonce)[0] >>> 0).toString(2).padStart(32, '0');
        const zeros = document.createElement('mark');
        zeros.textContent = word.slice(0, bits);
        cell.append(zeros, word.slice(bits));
        row.append(head, cell);
        return row;
      })
    );
  }

  function idle() {
    job = null;
    run.textContent = 'solve';
    progress.style.setProperty('--v', 0);
  }

  choices($('misses'), item => {
    job?.abort();
    idle();
    const misses = Number(item.dataset.misses);
    bits = POW.bits + Math.min(misses * POW.bitsPerWrong, POW.maxPenaltyBits);
    $('pow-note').textContent =
      `${POW.count} hashes that start with ${bits} zero bits: about ` +
      `${count.format(POW.count * 2 ** bits)} tries.`;
    result.textContent = '';
    fill('', Array(POW.count).fill(null));
  });

  async function solve() {
    if (job) {
      job.abort();
      idle();
      result.textContent = 'stopped.';
      return;
    }
    const mine = (job = new AbortController());
    const prefix = `demo:${secureHex(8)}:`;
    run.textContent = 'stop';
    result.textContent = 'searching…';
    fill('', Array(POW.count).fill(null));
    const startedAt = performance.now();
    try {
      const nonces = await solvePow(
        prefix,
        bits,
        POW.count,
        value => job === mine && progress.style.setProperty('--v', value * 100),
        mine.signal
      );
      if (job !== mine) return;
      const seconds = (performance.now() - startedAt) / 1000;
      fill(prefix, nonces);
      idle();
      progress.style.setProperty('--v', 100);
      result.textContent = `${count.format(nonces.at(-1) + 1)} tries in ${seconds.toFixed(2)} s.`;
    } catch (error) {
      if (error.name !== 'AbortError') throw error;
    }
  }
  run.addEventListener('click', solve);

  // The first proof runs by itself when the section comes into view (well under a second).
  new IntersectionObserver((entries, observer) => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    observer.disconnect();
    if (!job && !result.textContent && bits === POW.bits) solve();
  }).observe(rows);
}
