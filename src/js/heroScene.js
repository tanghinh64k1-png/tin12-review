/**
 * Minimal lightweight stub kept for backward compatibility.
 * The Home showcase is now the physical 2-Shelf SGK Gallery, so no WebGL canvas
 * or Three.js runtime is loaded in the production bundle.
 */

const NOOP_CONTROLLER = {
  pause() {},
  resume() {},
  highlightNode() {},
  destroy() {},
};

export function initConstellationMap() {
  return NOOP_CONTROLLER;
}

export function initChapterBurst() {
  return NOOP_CONTROLLER;
}
