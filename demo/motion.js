// The page-wide motion switch. Everything that moves asks here first, so one
// button (or the system's reduced-motion setting) stops all of it.

const listeners = new Set();

export const motion = {
  on: !matchMedia('(prefers-reduced-motion: reduce)').matches,
  set(on) {
    if (on === motion.on) return;
    motion.on = on;
    for (const listener of listeners) listener(on);
  },
  listen(listener) {
    listeners.add(listener);
  }
};

const MIN_FRAME_MS = 12; // about 60 fps, also on faster displays

/**
 * Calls `draw(dt, t)` (seconds) on every animation frame while `element` is on
 * screen, motion is on and `wanted()` agrees. `poke()` re-checks after a change.
 */
export function animate(element, draw, wanted = () => true) {
  let visible = false;
  let raf = 0;
  let last = 0;

  function tick(ts) {
    raf = requestAnimationFrame(tick);
    if (ts - last < MIN_FRAME_MS) return;
    const dt = last ? Math.min((ts - last) / 1000, 0.05) : 0;
    last = ts;
    draw(dt, ts / 1000);
  }

  function poke() {
    const run = visible && motion.on && wanted();
    if (run && !raf) {
      last = 0;
      raf = requestAnimationFrame(tick);
    } else if (!run && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  }

  new IntersectionObserver(entries => {
    visible = entries[entries.length - 1].isIntersecting;
    poke();
  }).observe(element);
  motion.listen(poke);
  return poke;
}
