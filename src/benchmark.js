/*
 * The agent benchmark (agent.html): one round whose settings come from the page's
 * address. The page and the server share this list. DOM-free.
 */
import { DEFAULT_STAGES } from './config.js';

/** Whole numbers only, so that an address stays short and means one thing. */
export const SETTINGS = Object.freeze({
  mode: { options: ['mono', 'color'], value: 'mono' },
  digits: { min: 4, max: 8, value: 4 },
  speed: { min: 10, max: 60, value: 32 }, // how fast the dots drift, field px/s
  life: { min: 50, max: 800, value: 400 }, // how long a dot lasts, ms
  noise: { min: 0, max: 60, value: 0 }, // share of dots replaced at random in every frame, %
  distortion: { min: 0, max: 100, value: 0 }, // how bent the digits are, %
  decoys: { min: 0, max: 6, value: 0 } // moving shapes that are not digits
});

const NAMES = Object.keys(SETTINGS);

function allows(name, value) {
  const { options, min, max } = SETTINGS[name];
  return options ? options.includes(value) : Number.isInteger(value) && value >= min && value <= max;
}

/** Full settings from a request, or null if anything in it is unknown or out of range. */
export function readSettings(input) {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return null;
  if (!Object.keys(input).every(name => Object.hasOwn(SETTINGS, name) && allows(name, input[name])))
    return null;
  return Object.fromEntries(NAMES.map(name => [name, input[name] ?? SETTINGS[name].value]));
}

/** Full settings from an address. Forgiving: what makes no sense falls back to the default. */
export function settingsFromQuery(query) {
  const params = new URLSearchParams(query);
  return Object.fromEntries(
    NAMES.map(name => {
      const { options, min, max, value } = SETTINGS[name];
      const text = params.get(name)?.trim();
      if (!text) return [name, value];
      if (options) return [name, options.includes(text) ? text : value];
      const number = Math.round(Number(text));
      return [name, Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : value];
    })
  );
}

/** The settings that differ from the defaults, as a query string without the "?". */
export function settingsToQuery(settings) {
  const changed = NAMES.filter(name => settings[name] !== SETTINGS[name].value);
  return new URLSearchParams(changed.map(name => [name, String(settings[name])])).toString();
}

/** The round these settings describe. The defaults give the first default round. */
export function settingsToStage({ mode, speed, life, noise, distortion, decoys }) {
  return {
    ...DEFAULT_STAGES.find(stage => stage.id === mode),
    speed: [speed * 0.75, speed * 1.25],
    life: [(life * 0.55) / 1000, (life * 1.375) / 1000],
    noise: noise / 100,
    distortion: distortion / 100,
    decoys
  };
}
