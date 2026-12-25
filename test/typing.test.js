import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clockIsCoarse, rhythmLooksHuman } from '../src/guards/typing.js';

const round = (times, step) => times.map(t => Math.round(t / step) * step);

test('scripted rhythms are refused on a precise clock', () => {
  assert.equal(rhythmLooksHuman([1000.1, 1100.1, 1200.1, 1300.1], []), false); // perfectly even
  assert.equal(rhythmLooksHuman([1000.3, 1010.9, 1400.2, 1800.7], []), false); // 10 ms apart
  assert.equal(rhythmLooksHuman([1000.2, 1150.7, 1309.1, 1455.3], [2, 3, 1, 2]), false); // keys barely held
  assert.equal(rhythmLooksHuman([1000.2, 1150.7, 1309.1, 1455.3], [2, 3, 1, 2], true), true); // touch: no holds
  assert.equal(rhythmLooksHuman([1000.2, 1183.7, 1420.1, 1571.3], [84, 102, 77, 95]), true);
  assert.equal(rhythmLooksHuman([], []), true);
});

test('a coarse clock is recognised', () => {
  const typed = [5012.4, 5197.9, 5421.3, 5590.8];
  assert.equal(clockIsCoarse(typed), false);
  assert.equal(clockIsCoarse(round(typed, 100)), true);
  assert.equal(clockIsCoarse(round(typed, 1000 / 60)), true);
  // As recorded in Firefox with privacy.resistFingerprinting on.
  const firefox = [2416.715, 2733.388, 3050.061, 3366.734];
  assert.equal(clockIsCoarse(firefox), true);
  assert.equal(rhythmLooksHuman(firefox, []), true);
  assert.equal(clockIsCoarse(typed.map(Math.round)), false); // 1 ms (Firefox, Safari) is fine
  assert.equal(clockIsCoarse([100, 200]), false); // too few to tell
});

test('people are not turned away for a clock that rounds their rhythm', () => {
  // Gaps of 180, 210 and 190 ms all read as 200 ms on a 100 ms clock, and short
  // key holds read as 0.
  const typed = round([5020, 5200, 5410, 5600], 100);
  assert.deepEqual(typed, [5000, 5200, 5400, 5600]);
  assert.equal(rhythmLooksHuman(typed, [0, 0, 100, 0]), true);
  // The same times on a clock that is merely precise to 1 ms are still judged.
  assert.equal(rhythmLooksHuman([5001, 5201, 5401, 5601], [0, 0, 100, 0]), false);
});
