import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SETTINGS,
  readSettings,
  settingsFromQuery,
  settingsToQuery,
  settingsToStage
} from '../src/benchmark.js';
import { DEFAULT_STAGES } from '../src/config.js';

test('an address and its settings are the same thing', () => {
  const defaults = settingsFromQuery('');
  assert.equal(settingsToQuery(defaults), '');
  const query = 'mode=color&digits=6&speed=20&life=100&noise=30&distortion=50&decoys=2';
  assert.equal(settingsToQuery(settingsFromQuery(`?${query}`)), query);
  assert.deepEqual(readSettings(settingsFromQuery(query)), settingsFromQuery(query));
  assert.deepEqual(readSettings({}), defaults);
});

test('an address that makes no sense still gives settings that work', () => {
  const settings = settingsFromQuery('mode=x&digits=99&speed=-5&life=&noise=abc&distortion=1e9&other=1');
  assert.deepEqual(settings, {
    ...settingsFromQuery(''),
    digits: SETTINGS.digits.max,
    speed: SETTINGS.speed.min,
    distortion: SETTINGS.distortion.max
  });
  assert.ok(readSettings(settings));
});

test('the default settings are the default first round', () => {
  const stage = settingsToStage(settingsFromQuery(''));
  for (const [key, value] of Object.entries(DEFAULT_STAGES[0])) {
    if (!Array.isArray(value)) assert.equal(stage[key], value, key);
    else value.forEach((n, i) => assert.ok(Math.abs(stage[key][i] - n) < 1e-9, key));
  }
});
