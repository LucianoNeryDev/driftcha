// The wordmark: letters cut out of drifting dots. Each letter drifts its own way
// and is tinted by that direction. Unlike the CAPTCHA it sits on plain black, so it
// can be read in a single frame too.
import { animate } from './motion.js';
import { surface } from './field.js';
import { VIVID, directionIndex } from './direction.js';

const WORD = 'DRIFTCHA';
const HEIGHT = 26; // dots
const FONT = '800 35px "Martian Mono"'; // caps are three quarters of the size
const TILE = 64;
const SPEED = 9; // dots per second
const WHITE = 0xfff2f2f2;
const INK_SHARE = 0.62; // share of plain white dots; the rest carry the tint

/** Which letter (1-based) covers each dot, 0 for none. */
function letterMap() {
  const probe = document.createElement('canvas').getContext('2d');
  probe.font = FONT;
  probe.fontStretch = 'condensed';
  const boxes = [...WORD].map(char => probe.measureText(char));
  const gap = 2;
  const widths = boxes.map(b => Math.ceil(b.actualBoundingBoxLeft + b.actualBoundingBoxRight) + gap);
  const width = widths.reduce((a, b) => a + b, 0);
  const map = new Uint8Array(width * HEIGHT);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let x = 0;
  boxes.forEach((box, n) => {
    ctx.clearRect(0, 0, width, HEIGHT);
    ctx.font = FONT;
    ctx.fontStretch = 'condensed';
    ctx.fillText(WORD[n], x + box.actualBoundingBoxLeft, HEIGHT);
    const { data } = ctx.getImageData(0, 0, width, HEIGHT);
    for (let i = 0; i < map.length; i++) if (data[i * 4 + 3] > 127) map[i] = n + 1;
    x += widths[n];
  });
  return { width, map };
}

export async function mountWordmark(canvas) {
  const faces = await document.fonts.load(FONT, WORD).catch(() => []);
  if (!faces.length) return; // keep the plain text
  const { width, map } = letterMap();
  const view = surface(canvas, width, HEIGHT);

  // One texture of random dots per letter: 0 dark, 1 tinted, 2 white.
  const letters = Array.from(WORD, () => {
    const angle = Math.random() * Math.PI * 2;
    return {
      dots: Uint8Array.from({ length: TILE * TILE }, () => {
        const r = Math.random();
        return r < 0.1 ? 0 : r < 0.1 + INK_SHARE ? 2 : 1;
      }),
      x: 0,
      y: 0,
      angle,
      turn: (Math.random() - 0.5) * 0.5
    };
  });

  function draw(dt) {
    const tints = letters.map(letter => {
      letter.angle += letter.turn * dt;
      const vx = Math.cos(letter.angle) * SPEED;
      const vy = Math.sin(letter.angle) * SPEED;
      letter.x = (letter.x + vx * dt + TILE) % TILE;
      letter.y = (letter.y + vy * dt + TILE) % TILE;
      return directionIndex(vx, vy);
    });
    for (let y = 0, i = 0; y < HEIGHT; y++) {
      for (let x = 0; x < width; x++, i++) {
        const n = map[i] - 1;
        if (n < 0) continue;
        const { dots, x: ox, y: oy } = letters[n];
        const dot =
          dots[((y - Math.floor(oy) + TILE) % TILE) * TILE + ((x - Math.floor(ox) + TILE * 8) % TILE)];
        view.px[i] = dot === 2 ? WHITE : VIVID[tints[n] + dot];
      }
    }
    view.paint();
  }

  draw(0);
  animate(canvas, draw);
  canvas.closest('.wordmark').classList.add('is-drawn');
}
