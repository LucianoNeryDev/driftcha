// A canvas that shows the real noise engine.
import { FIELD } from '../src/config.js';
import { Scene } from '../src/core/scene.js';
import { canvasGlyphs } from '../src/core/canvas-glyphs.js';
import { animate } from './motion.js';
import { MUTED, VIVID, directionIndex } from './direction.js';

const SCALE = 4;

/** A canvas of raw field pixels (0xAABBGGRR). */
export function surface(canvas, width = FIELD.width, height = FIELD.height) {
  // Drawn at one canvas pixel per dot, then enlarged by a whole number, so that every
  // dot has the same size whatever width the page gives the canvas.
  const raw = document.createElement('canvas');
  raw.width = width;
  raw.height = height;
  const rawCtx = raw.getContext('2d');
  const image = rawCtx.createImageData(width, height);
  const px = new Uint32Array(image.data.buffer);
  canvas.width = width * SCALE;
  canvas.height = height * SCALE;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  return {
    px,
    paint() {
      rawCtx.putImageData(image, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(raw, 0, 0, canvas.width, canvas.height);
    }
  };
}

export class Field {
  constructor(canvas) {
    this.view = surface(canvas);
    this.scene = new Scene(FIELD.width, FIELD.height, canvasGlyphs);
    this.frozen = false;
    this.tinted = false;
    this.poke = animate(
      canvas,
      (dt, t) => {
        this.scene.step(dt, t);
        this.scene.render(t);
        this.paint();
      },
      () => !this.frozen
    );
  }

  /** Starts a new field showing `code` with the settings of `stage`. */
  show(stage, code) {
    const t = performance.now() / 1000;
    this.scene.reset(stage, code, t);
    this.scene.render(t);
    this.paint();
  }

  freeze(frozen) {
    this.frozen = frozen;
    this.poke();
  }

  tint(tinted) {
    this.tinted = tinted;
    this.paint();
  }

  paint() {
    if (this.tinted) this.paintDirections();
    else this.view.px.set(this.scene.pixels);
    this.view.paint();
  }

  /** The same dots coloured by where they drift, from the engine's ground truth. */
  paintDirections() {
    const { plates, layers, owner, pixels } = this.scene;
    const out = this.view.px;
    const plateAt = Array.from({ length: plates.count }, (_, k) =>
      directionIndex(plates.vx[k], plates.vy[k])
    );
    const layerAt = [];
    for (const layer of layers) layerAt[layer.id] = directionIndex(layer.vx, layer.vy);
    for (let i = 0; i < out.length; i++) {
      const lit = pixels[i] & 1;
      const id = owner[i];
      out[i] = id ? VIVID[layerAt[id] + lit] : MUTED[plateAt[plates.map[i]] + lit];
    }
  }
}
