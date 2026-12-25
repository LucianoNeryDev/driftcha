import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLocalBackend } from '../src/backends/local.js';
import { DEFAULT_STAGES } from '../src/config.js';

test('the browser-only backend refuses unusable settings up front', () => {
  for (const options of [
    { stages: [] },
    { stages: [{ ...DEFAULT_STAGES[0], plates: 0 }] },
    { stages: [{ ...DEFAULT_STAGES[0], life: [0.5, 0.2] }] },
    { length: 0 },
    { length: 13 },
    { length: '4' },
    { pow: { bits: 0 } },
    { pow: { bits: 32 } },
    { pow: { count: 0 } }
  ]) {
    assert.throws(() => createLocalBackend(options), RangeError, JSON.stringify(options));
  }
  assert.equal(createLocalBackend({ length: 5, pow: { bits: 8 } }).kind, 'local');
});
