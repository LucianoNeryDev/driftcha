// Colour means one thing on this page: the direction something is moving in.

/** HSL (h in degrees, s and l in 0..1) as a little-endian 0xAABBGGRR pixel. */
function hsl(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  const f = n => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return (0xff000000 | (f(4) << 16) | (f(8) << 8) | f(0)) >>> 0;
}

const BUCKETS = 72; // 5° hue steps

/** A table of [dark dot, light dot] pairs, one per direction. */
function palette(dark, light) {
  const table = new Uint32Array(BUCKETS * 2);
  for (let b = 0; b < BUCKETS; b++) {
    const hue = (b * 360) / BUCKETS;
    table[b * 2] = hsl(hue, ...dark);
    table[b * 2 + 1] = hsl(hue, ...light);
  }
  return table;
}

export const MUTED = palette([0.18, 0.09], [0.24, 0.3]);
export const VIVID = palette([0.75, 0.3], [0.95, 0.7]);

/** Index of the direction (vx, vy) in a palette. */
export function directionIndex(vx, vy) {
  const deg = ((Math.atan2(vy, vx) * 180) / Math.PI + 360) % 360;
  return (Math.round(deg / (360 / BUCKETS)) % BUCKETS) * 2;
}
