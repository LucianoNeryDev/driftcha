/*
 * Checks shared by the browser-only backend and the server, so both refuse the same
 * settings up front instead of failing later in the middle of a challenge. DOM-free.
 */

export function fail(message) {
  throw new RangeError(`Driftcha: ${message}`);
}

/** Throws a `RangeError` for stages, a code length or proof-of-work settings that cannot work. */
export function validateChallenge({ stages, length, pow }) {
  if (!Array.isArray(stages) || !stages.length) fail('at least one stage is required');
  if (!Number.isInteger(length) || length < 1 || length > 12) fail('length must be 1-12');

  if (!Number.isInteger(pow.bits) || pow.bits < 1 || pow.bits > 31) fail('pow.bits must be 1-31');
  if (!Number.isInteger(pow.count) || pow.count < 1) fail('pow.count must be >= 1');
  for (const name of ['bitsPerWrong', 'bitsPerReload', 'maxPenaltyBits', 'penaltyWindow']) {
    if (!(Number.isFinite(pow[name]) && pow[name] >= 0)) fail(`pow.${name} must be >= 0`);
  }

  stages.forEach((stage, i) => {
    if (!(stage?.plates >= 1 && stage.plates <= 256)) fail(`stages[${i}].plates must be 1-256`);
    if (!((stage.decoys ?? 0) >= 0 && (stage.decoys ?? 0) + length <= 255))
      fail(`stages[${i}].decoys is out of range`);
    for (const name of ['life', 'speed']) {
      const range = stage[name];
      if (!(
        Array.isArray(range) &&
        range.length === 2 &&
        range.every(Number.isFinite) &&
        range[0] <= range[1]
      ))
        fail(`stages[${i}].${name} must be a [min, max] range`);
    }
  });
}
