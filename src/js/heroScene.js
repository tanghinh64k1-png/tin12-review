import * as THREE from 'three';

const DEFAULT_COLOR = '#38bdf8';

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function isReducedMotion() {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * Deterministic PRNG so starburst ray layouts stay crisp and reproducible per node.
 */
function createSeededRandom(seedInput) {
  let seed = 2166136261 >>> 0;
  const str = String(seedInput ?? 'node');
  for (let i = 0; i < str.length; i++) {
    seed ^= str.charCodeAt(i);
    seed = Math.imul(seed, 16777619) >>> 0;
  }
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function parseHexRgb(hex) {
  const c = new THREE.Color();
  try {
    c.set(hex || DEFAULT_COLOR);
  } catch {
    c.set(DEFAULT_COLOR);
  }
  return c;
}

function colorToRgba(hex, alpha) {
  const c = parseHexRgb(hex);
  const r = Math.round(c.r * 255);
  const g = Math.round(c.g * 255);
  const b = Math.round(c.b * 255);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Builds a clean connected nearest-neighbor filament graph between constellation nodes.
 */
function buildConstellationEdges(nodes, aspect = 1.8) {
  const n = nodes.length;
  if (n < 2) return [];

  const edgeSet = new Set();
  const edges = [];

  const addEdge = (a, b) => {
    if (a === b) return;
    const key = a < b ? `${a}-${b}` : `${b}-${a}`;
    if (edgeSet.has(key)) return;
    edgeSet.add(key);
    edges.push([a, b]);
  };

  const dist2 = (i, j) => {
    const dx = (nodes[i].x - nodes[j].x) * aspect;
    const dy = nodes[i].y - nodes[j].y;
    return dx * dx + dy * dy;
  };

  // Connect each node to its 2 nearest neighbors
  for (let i = 0; i < n; i++) {
    const ranked = [];
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      ranked.push({ j, d: dist2(i, j) });
    }
    ranked.sort((a, b) => a.d - b.d);
    const count = Math.min(2, ranked.length);
    for (let k = 0; k < count; k++) {
      addEdge(i, ranked[k].j);
    }
  }

  // Ensure the whole graph forms a single connected constellation component
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x) => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };

  edges.forEach(([a, b]) => union(a, b));

  while (true) {
    const root0 = find(0);
    let bestEdge = null;
    let bestDist = Infinity;
    for (let i = 0; i < n; i++) {
      if (find(i) === root0) continue;
      for (let j = 0; j < n; j++) {
        if (find(j) !== root0) continue;
        const d = dist2(i, j);
        if (d < bestDist) {
          bestDist = d;
          bestEdge = [i, j];
        }
      }
    }
    if (!bestEdge) break;
    addEdge(bestEdge[0], bestEdge[1]);
    union(bestEdge[0], bestEdge[1]);
  }

  return edges;
}

/**
 * Generates deterministic ray descriptors for one starburst node.
 */
function buildNodeRaySpecs(node, index) {
  const rand = createSeededRandom(`${node.id || index}:${index}`);
  const rayCount = clamp(Math.round(Number(node.rays) || 18), 12, 28);
  const specs = [];

  for (let i = 0; i < rayCount; i++) {
    const baseAngle = (i / rayCount) * Math.PI * 2;
    const jitter = (rand() - 0.5) * ((Math.PI * 2) / rayCount) * 0.42;
    const angle = baseAngle + jitter;

    // Alternating long/medium/short rhythm mimicking Shopify Editions starbursts
    const tier = i % 3 === 0 ? 1.0 : i % 2 === 0 ? 0.72 : 0.52;
    const lengthNorm = clamp(tier * (0.78 + rand() * 0.36), 0.34, 1.18);

    const isRing = i % 4 === 1 && rand() > 0.35;
    const hasDot = rand() > 0.08;
    const dotSize = isRing ? 5.8 + rand() * 2.4 : 2.8 + rand() * 2.4;
    const width = i % 3 === 0 ? 1.35 : 0.92;
    const brightness = 0.58 + (i % 3 === 0 ? 0.36 : 0.14) + rand() * 0.12;
    const phase = rand() * Math.PI * 2;

    specs.push({
      angle,
      lengthNorm,
      isRing,
      hasDot,
      dotSize,
      width,
      brightness,
      phase,
    });
  }

  return specs;
}

/**
 * Creates a tapered anti-aliased quad BufferGeometry for one node's radial spokes.
 */
function createRayQuadGeometry(specs, maxRadius) {
  const rayCount = specs.length;
  const positions = new Float32Array(rayCount * 6 * 3);
  const uvs = new Float32Array(rayCount * 6 * 2);
  const phases = new Float32Array(rayCount * 6);
  const weights = new Float32Array(rayCount * 6);

  let pOff = 0;
  let uOff = 0;
  let aOff = 0;

  for (let i = 0; i < rayCount; i++) {
    const s = specs[i];
    const cos = Math.cos(s.angle);
    const sin = Math.sin(s.angle);
    const px = -sin;
    const py = cos;

    const inner = 5.5;
    const outer = inner + maxRadius * s.lengthNorm;
    const hw0 = s.width * 1.45;
    const hw1 = s.width * 0.85;

    const ax = cos * inner + px * hw0;
    const ay = sin * inner + py * hw0;
    const bx = cos * inner - px * hw0;
    const by = sin * inner - py * hw0;
    const cx = cos * outer + px * hw1;
    const cy = sin * outer + py * hw1;
    const dx = cos * outer - px * hw1;
    const dy = sin * outer - py * hw1;

    // Two triangles: A-B-C, B-D-C
    const verts = [
      [ax, ay, 0, 1],
      [bx, by, 0, -1],
      [cx, cy, 1, 1],
      [bx, by, 0, -1],
      [dx, dy, 1, -1],
      [cx, cy, 1, 1],
    ];

    for (let k = 0; k < 6; k++) {
      const [vx, vy, u, v] = verts[k];
      positions[pOff++] = vx;
      positions[pOff++] = vy;
      positions[pOff++] = 0;
      uvs[uOff++] = u;
      uvs[uOff++] = v;
      phases[aOff] = s.phase;
      weights[aOff] = s.brightness;
      aOff++;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aUv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geo.setAttribute('aWeight', new THREE.BufferAttribute(weights, 1));
  return geo;
}

/**
 * Creates a crisp endpoint dot & hollow-ring quad geometry for a starburst node.
 */
function createEndpointGeometry(specs, maxRadius) {
  const active = specs.filter((s) => s.hasDot);
  const count = active.length;
  const positions = new Float32Array(count * 6 * 3);
  const uvs = new Float32Array(count * 6 * 2);
  const isRingArr = new Float32Array(count * 6);
  const phases = new Float32Array(count * 6);

  let pOff = 0;
  let uOff = 0;
  let aOff = 0;

  for (let i = 0; i < count; i++) {
    const s = active[i];
    const r = 5.5 + maxRadius * s.lengthNorm;
    const cx = Math.cos(s.angle) * r;
    const cy = Math.sin(s.angle) * r;
    const half = s.dotSize * 1.45;

    const verts = [
      [cx - half, cy - half, -1, -1],
      [cx + half, cy - half, 1, -1],
      [cx + half, cy + half, 1, 1],
      [cx - half, cy - half, -1, -1],
      [cx + half, cy + half, 1, 1],
      [cx - half, cy + half, -1, 1],
    ];

    for (let k = 0; k < 6; k++) {
      const [vx, vy, u, v] = verts[k];
      positions[pOff++] = vx;
      positions[pOff++] = vy;
      positions[pOff++] = 0.2;
      uvs[uOff++] = u;
      uvs[uOff++] = v;
      isRingArr[aOff] = s.isRing ? 1.0 : 0.0;
      phases[aOff] = s.phase;
      aOff++;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aUv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aIsRing', new THREE.BufferAttribute(isRingArr, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  return geo;
}

/**
 * Updates vertex positions of a filament quad connecting (x1, y1) -> (x2, y2).
 */
function writeFilamentQuad(posAttr, x1, y1, x2, y2, halfWidth) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const px = (-dy / len) * halfWidth;
  const py = (dx / len) * halfWidth;

  const arr = posAttr.array;
  // Tri 1
  arr[0] = x1 + px;
  arr[1] = y1 + py;
  arr[2] = -1;
  arr[3] = x1 - px;
  arr[4] = y1 - py;
  arr[5] = -1;
  arr[6] = x2 + px;
  arr[7] = y2 + py;
  arr[8] = -1;
  // Tri 2
  arr[9] = x1 - px;
  arr[10] = y1 - py;
  arr[11] = -1;
  arr[12] = x2 - px;
  arr[13] = y2 - py;
  arr[14] = -1;
  arr[15] = x2 + px;
  arr[16] = y2 + py;
  arr[17] = -1;
  posAttr.needsUpdate = true;
}

/**
 * Accessible HTML node overlay shared by WebGL and 2D fallback renderers.
 */
function createNodesOverlay(containerEl, nodes, callbacks) {
  const overlay = document.createElement('div');
  overlay.className = 'constellation-overlay';
  overlay.style.position = 'absolute';
  overlay.style.inset = '0';
  overlay.style.pointerEvents = 'none';
  overlay.style.zIndex = '2';

  const buttonsById = new Map();
  const buttons = [];

  nodes.forEach((node, index) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'constellation-node';
    btn.dataset.nodeId = String(node.id);
    btn.setAttribute(
      'aria-label',
      node.sublabel ? `${node.label} — ${node.sublabel}` : String(node.label || node.id)
    );
    btn.style.position = 'absolute';
    btn.style.left = `${clamp(node.x, 0.04, 0.96) * 100}%`;
    btn.style.top = `${clamp(node.y, 0.08, 0.92) * 100}%`;
    btn.style.transform = 'translate3d(-50%, -50%, 0)';
    btn.style.pointerEvents = 'auto';
    btn.style.setProperty('--node-color', node.color || DEFAULT_COLOR);

    const anchor = document.createElement('span');
    anchor.className = 'constellation-node-anchor';
    anchor.setAttribute('aria-hidden', 'true');

    const label = document.createElement('span');
    label.className = 'constellation-node-label';
    label.textContent = node.label || node.id;

    btn.appendChild(anchor);
    btn.appendChild(label);

    if (node.sublabel) {
      const sub = document.createElement('span');
      sub.className = 'constellation-node-sub';
      sub.textContent = node.sublabel;
      btn.appendChild(sub);
    }

    const onEnter = () => callbacks.onNodeEnter(index);
    const onLeave = () => callbacks.onNodeLeave(index);
    const onClick = () => callbacks.onNodeClick(index);

    btn.addEventListener('pointerenter', onEnter);
    btn.addEventListener('pointerleave', onLeave);
    btn.addEventListener('focus', onEnter);
    btn.addEventListener('blur', onLeave);
    btn.addEventListener('click', onClick);

    btn.__editionsCleanup = () => {
      btn.removeEventListener('pointerenter', onEnter);
      btn.removeEventListener('pointerleave', onLeave);
      btn.removeEventListener('focus', onEnter);
      btn.removeEventListener('blur', onLeave);
      btn.removeEventListener('click', onClick);
    };

    overlay.appendChild(btn);
    buttons.push(btn);
    buttonsById.set(node.id, { btn, index });
  });

  containerEl.appendChild(overlay);

  return {
    overlay,
    buttons,
    buttonsById,
    destroy() {
      buttons.forEach((btn) => {
        if (typeof btn.__editionsCleanup === 'function') btn.__editionsCleanup();
      });
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
    },
  };
}

/**
 * High-DPI 2D Canvas fallback renderer if WebGL context cannot be created.
 */
function initConstellation2DFallback(containerEl, nodes, { onSelect, onHover } = {}) {
  const reduced = isReducedMotion();
  const canvas = document.createElement('canvas');
  canvas.className = 'constellation-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.position = 'absolute';
  canvas.style.inset = '0';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.pointerEvents = 'none';
  canvas.style.zIndex = '1';
  containerEl.appendChild(canvas);

  const ctx = canvas.getContext('2d');
  let width = 1;
  let height = 1;
  let dpr = 1;
  let paused = false;
  let destroyed = false;
  let rafId = 0;
  let hoveredIdx = -1;
  let highlightedIdx = -1;
  let pointerX = 0;
  let pointerY = 0;
  let hasPointer = false;
  const startTime = performance.now();

  const specs = nodes.map((n, i) => buildNodeRaySpecs(n, i));
  const hoverAmounts = nodes.map(() => 0);
  const edges = buildConstellationEdges(nodes, 1.8);

  const emitHover = (idx) => {
    if (typeof onHover === 'function') {
      onHover(idx >= 0 ? nodes[idx].id : null);
    }
  };

  const overlay = createNodesOverlay(containerEl, nodes, {
    onNodeEnter(idx) {
      hoveredIdx = idx;
      overlay.buttons[idx]?.classList.add('is-hovered');
      emitHover(idx);
      if (reduced || paused) draw((performance.now() - startTime) * 0.001);
    },
    onNodeLeave(idx) {
      if (hoveredIdx === idx) hoveredIdx = -1;
      overlay.buttons[idx]?.classList.remove('is-hovered');
      emitHover(hoveredIdx);
      if (reduced || paused) draw((performance.now() - startTime) * 0.001);
    },
    onNodeClick(idx) {
      if (typeof onSelect === 'function') onSelect(nodes[idx].id);
    },
  });

  function resize() {
    const rect = containerEl.getBoundingClientRect();
    width = Math.max(1, rect.width);
    height = Math.max(1, rect.height);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    draw((performance.now() - startTime) * 0.001);
  }

  function draw(t) {
    if (!ctx || destroyed) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const maxR = clamp(Math.min(width, height) * 0.145, 36, 78);
    const positions = nodes.map((n, i) => {
      const baseX = clamp(n.x, 0.04, 0.96) * width;
      const baseY = clamp(n.y, 0.08, 0.92) * height;
      const plx = !reduced && hasPointer ? ((pointerX / width) - 0.5) * (6 + (i % 3) * 2) : 0;
      const ply = !reduced && hasPointer ? ((pointerY / height) - 0.5) * (5 + (i % 2) * 2) : 0;
      const breathX = !reduced ? Math.sin(t * 0.55 + i * 1.4) * 1.5 : 0;
      const breathY = !reduced ? Math.cos(t * 0.45 + i * 1.1) * 1.5 : 0;
      return { x: baseX + plx + breathX, y: baseY + ply + breathY, plx: plx + breathX, ply: ply + breathY };
    });

    // Filaments
    edges.forEach(([a, b]) => {
      const pa = positions[a];
      const pb = positions[b];
      const boost = Math.max(hoverAmounts[a], hoverAmounts[b]);
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.strokeStyle = `rgba(148, 197, 255, ${0.12 + boost * 0.34})`;
      ctx.lineWidth = 1;
      ctx.stroke();
    });

    // Starbursts
    nodes.forEach((n, i) => {
      const p = positions[i];
      const isFocused = i === hoveredIdx || i === highlightedIdx;
      const target = isFocused ? 1 : 0;
      hoverAmounts[i] = reduced ? target : lerp(hoverAmounts[i], target, 0.12);
      const hVal = hoverAmounts[i];
      const col = n.color || DEFAULT_COLOR;

      // Sync overlay button parallax
      const btn = overlay.buttons[i];
      if (btn) {
        btn.style.transform = `translate3d(calc(-50% + ${p.plx.toFixed(2)}px), calc(-50% + ${p.ply.toFixed(2)}px), 0)`;
      }

      // Soft halo
      const haloR = maxR * (0.9 + hVal * 0.3);
      const grad = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, haloR);
      grad.addColorStop(0, colorToRgba(col, 0.24 + hVal * 0.24));
      grad.addColorStop(1, colorToRgba(col, 0));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(p.x, p.y, haloR, 0, Math.PI * 2);
      ctx.fill();

      // Rays
      const drift = reduced ? 0 : Math.sin(t * 0.25 + i) * 0.04;
      specs[i].forEach((s) => {
        const ang = s.angle + drift;
        const rLen = maxR * s.lengthNorm * (1 + hVal * 0.14);
        const x1 = p.x + Math.cos(ang) * 5;
        const y1 = p.y + Math.sin(ang) * 5;
        const x2 = p.x + Math.cos(ang) * rLen;
        const y2 = p.y + Math.sin(ang) * rLen;
        const rg = ctx.createLinearGradient(x1, y1, x2, y2);
        rg.addColorStop(0, colorToRgba(col, clamp(0.75 + hVal * 0.25, 0, 1)));
        rg.addColorStop(1, colorToRgba(col, 0.16 + hVal * 0.38));
        ctx.strokeStyle = rg;
        ctx.lineWidth = s.width * (1 + hVal * 0.25);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        if (s.hasDot) {
          ctx.beginPath();
          ctx.arc(x2, y2, s.dotSize * 0.55, 0, Math.PI * 2);
          if (s.isRing) {
            ctx.strokeStyle = colorToRgba(col, 0.65 + hVal * 0.3);
            ctx.lineWidth = 1.25;
            ctx.stroke();
          } else {
            ctx.fillStyle = colorToRgba(col, 0.72 + hVal * 0.28);
            ctx.fill();
          }
        }
      });

      // Square core
      const coreSize = 8 + hVal * 2.5;
      ctx.fillStyle = col;
      ctx.fillRect(p.x - coreSize / 2, p.y - coreSize / 2, coreSize, coreSize);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(p.x - coreSize * 0.28, p.y - coreSize * 0.28, coreSize * 0.56, coreSize * 0.56);
    });
  }

  function loop(now) {
    if (destroyed || paused || reduced) return;
    draw((now - startTime) * 0.001);
    rafId = requestAnimationFrame(loop);
  }

  const onPointerMove = (e) => {
    const rect = containerEl.getBoundingClientRect();
    pointerX = e.clientX - rect.left;
    pointerY = e.clientY - rect.top;
    hasPointer = true;
  };
  const onPointerLeave = () => {
    hasPointer = false;
  };

  containerEl.addEventListener('pointermove', onPointerMove, { passive: true });
  containerEl.addEventListener('pointerleave', onPointerLeave, { passive: true });

  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
  if (ro) ro.observe(containerEl);
  else window.addEventListener('resize', resize, { passive: true });

  resize();
  if (!reduced) rafId = requestAnimationFrame(loop);

  return {
    pause() {
      paused = true;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    },
    resume() {
      if (destroyed || reduced) return;
      if (!paused) return;
      paused = false;
      rafId = requestAnimationFrame(loop);
    },
    highlightNode(id) {
      let nextIdx = -1;
      overlay.buttons.forEach((b) => b.classList.remove('is-highlighted'));
      if (id != null && overlay.buttonsById.has(id)) {
        const entry = overlay.buttonsById.get(id);
        nextIdx = entry.index;
        entry.btn.classList.add('is-highlighted');
      }
      highlightedIdx = nextIdx;
      if (reduced || paused) draw((performance.now() - startTime) * 0.001);
    },
    destroy() {
      destroyed = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (ro) ro.disconnect();
      else window.removeEventListener('resize', resize);
      containerEl.removeEventListener('pointermove', onPointerMove);
      containerEl.removeEventListener('pointerleave', onPointerLeave);
      overlay.destroy();
      if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
    },
  };
}

/**
 * Interactive Shopify Editions-style WebGL Starburst Constellation Map.
 */
export function initConstellationMap(containerEl, nodes = [], options = {}) {
  const noop = {
    pause() {},
    resume() {},
    highlightNode() {},
    destroy() {},
  };

  if (!containerEl || !Array.isArray(nodes) || nodes.length === 0) {
    return noop;
  }

  const { onSelect, onHover } = options || {};
  const reduced = isReducedMotion();

  if (getComputedStyle(containerEl).position === 'static') {
    containerEl.style.position = 'relative';
  }
  containerEl.style.overflow = 'hidden';

  // Ensure WebGL availability; gracefully fall back to 2D Canvas otherwise
  const canvas = document.createElement('canvas');
  canvas.className = 'constellation-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.position = 'absolute';
  canvas.style.inset = '0';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.display = 'block';
  canvas.style.pointerEvents = 'none';
  canvas.style.zIndex = '1';

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
  } catch {
    return initConstellation2DFallback(containerEl, nodes, options);
  }

  containerEl.appendChild(canvas);

  const initialRect = containerEl.getBoundingClientRect();
  let width = Math.max(1, initialRect.width || containerEl.clientWidth || 800);
  let height = Math.max(1, initialRect.height || containerEl.clientHeight || 480);

  const getDpr = () => Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(getDpr());
  renderer.setSize(width, height, false);
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(0, width, height, 0, -100, 100);
  camera.position.z = 10;

  // Disposables registry for clean unmount
  const disposables = [];
  const track = (obj) => {
    disposables.push(obj);
    return obj;
  };

  // === Ambient Starfield Dust ===
  const starCount = 72;
  const starRand = createSeededRandom('editions-starfield-v1');
  const starNorms = new Float32Array(starCount * 2);
  const starPositions = new Float32Array(starCount * 3);
  const starSizes = new Float32Array(starCount);
  const starPhases = new Float32Array(starCount);
  const starColors = new Float32Array(starCount * 3);

  const starPalette = [
    new THREE.Color('#7dd3fc'),
    new THREE.Color('#c7d2fe'),
    new THREE.Color('#ffffff'),
    new THREE.Color('#5eead4'),
  ];

  for (let i = 0; i < starCount; i++) {
    const nx = starRand();
    const ny = starRand();
    starNorms[i * 2] = nx;
    starNorms[i * 2 + 1] = ny;
    starPositions[i * 3] = nx * width;
    starPositions[i * 3 + 1] = (1 - ny) * height;
    starPositions[i * 3 + 2] = -4;
    starSizes[i] = (1.6 + starRand() * 2.8) * getDpr();
    starPhases[i] = starRand() * Math.PI * 2;
    const sc = starPalette[Math.floor(starRand() * starPalette.length)];
    starColors[i * 3] = sc.r;
    starColors[i * 3 + 1] = sc.g;
    starColors[i * 3 + 2] = sc.b;
  }

  const starGeo = track(new THREE.BufferGeometry());
  const starPosAttr = new THREE.BufferAttribute(starPositions, 3);
  starGeo.setAttribute('position', starPosAttr);
  starGeo.setAttribute('aSize', new THREE.BufferAttribute(starSizes, 1));
  starGeo.setAttribute('aPhase', new THREE.BufferAttribute(starPhases, 1));
  starGeo.setAttribute('aColor', new THREE.BufferAttribute(starColors, 3));

  const starUniforms = {
    uTime: { value: 0 },
  };
  const starMat = track(
    new THREE.ShaderMaterial({
      uniforms: starUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute float aPhase;
        attribute vec3 aColor;
        uniform float uTime;
        varying vec3 vColor;
        varying float vAlpha;

        void main() {
          vColor = aColor;
          vAlpha = 0.14 + 0.22 * (0.5 + 0.5 * sin(uTime * 0.85 + aPhase));
          gl_PointSize = aSize;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;

        void main() {
          vec2 d = gl_PointCoord - vec2(0.5);
          float dist = length(d) * 2.0;
          float alpha = smoothstep(1.0, 0.15, dist) * vAlpha;
          gl_FragColor = vec4(vColor, alpha);
        }
      `,
    })
  );
  scene.add(new THREE.Points(starGeo, starMat));

  // === Inter-node Constellation Filaments ===
  const edges = buildConstellationEdges(nodes, width / Math.max(1, height));
  const filamentObjects = edges.map(([a, b]) => {
    const geo = track(new THREE.BufferGeometry());
    const pos = new Float32Array(6 * 3);
    const uvs = new Float32Array([
      0, 1,
      0, -1,
      1, 1,
      0, -1,
      1, -1,
      1, 1,
    ]);
    const posAttr = new THREE.BufferAttribute(pos, 3);
    geo.setAttribute('position', posAttr);
    geo.setAttribute('aUv', new THREE.BufferAttribute(uvs, 2));

    const colA = parseHexRgb(nodes[a].color);
    const colB = parseHexRgb(nodes[b].color);
    const uniforms = {
      uColorA: { value: colA },
      uColorB: { value: colB },
      uBoost: { value: 0.0 },
      uTime: { value: 0.0 },
    };

    const mat = track(
      new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          attribute vec2 aUv;
          varying vec2 vUv;
          void main() {
            vUv = aUv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uColorA;
          uniform vec3 uColorB;
          uniform float uBoost;
          uniform float uTime;
          varying vec2 vUv;

          void main() {
            float edgeFade = 1.0 - smoothstep(0.0, 1.0, abs(vUv.y));
            float endFade = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);
            vec3 baseCol = mix(uColorA, uColorB, vUv.x);
            vec3 col = mix(vec3(0.55, 0.72, 0.98), baseCol, 0.35 + uBoost * 0.55);
            float pulse = 0.9 + 0.1 * sin(vUv.x * 8.0 - uTime * 1.4);
            float alpha = edgeFade * endFade * (0.14 + uBoost * 0.38) * pulse;
            gl_FragColor = vec4(col, alpha);
          }
        `,
      })
    );

    const mesh = new THREE.Mesh(geo, mat);
    scene.add(mesh);
    return { a, b, posAttr, uniforms, mesh };
  });

  // === Shared Unit Plane Geometry for Halos & Square Cores ===
  const unitPlaneGeo = track(new THREE.PlaneGeometry(1, 1));

  // === Build Starburst Node Groups ===
  const baseMaxRadius = 64;
  const nodeEntries = nodes.map((node, index) => {
    const color = parseHexRgb(node.color);
    const specs = buildNodeRaySpecs(node, index);
    const group = new THREE.Group();
    scene.add(group);

    // 1. Soft radial atmospheric glow
    const haloUniforms = {
      uColor: { value: color.clone() },
      uHover: { value: 0.0 },
    };
    const haloMat = track(
      new THREE.ShaderMaterial({
        uniforms: haloUniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          uniform float uHover;
          varying vec2 vUv;
          void main() {
            float d = length(vUv - vec2(0.5)) * 2.0;
            float glow = pow(max(0.0, 1.0 - d), 2.35);
            vec3 col = mix(uColor, vec3(0.86, 0.95, 1.0), glow * 0.35);
            float alpha = glow * (0.20 + uHover * 0.24);
            gl_FragColor = vec4(col, alpha);
          }
        `,
      })
    );
    const haloMesh = new THREE.Mesh(unitPlaneGeo, haloMat);
    haloMesh.scale.set(baseMaxRadius * 2.5, baseMaxRadius * 2.5, 1);
    haloMesh.position.z = -0.5;
    group.add(haloMesh);

    // 2. Rotating starburst rays + endpoint dots sub-group
    const burstGroup = new THREE.Group();
    group.add(burstGroup);

    const rayGeo = track(createRayQuadGeometry(specs, baseMaxRadius));
    const rayUniforms = {
      uColor: { value: color.clone() },
      uHover: { value: 0.0 },
      uTime: { value: 0.0 },
    };
    const rayMat = track(
      new THREE.ShaderMaterial({
        uniforms: rayUniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          attribute vec2 aUv;
          attribute float aPhase;
          attribute float aWeight;
          varying vec2 vUv;
          varying float vPhase;
          varying float vWeight;

          void main() {
            vUv = aUv;
            vPhase = aPhase;
            vWeight = aWeight;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          uniform float uHover;
          uniform float uTime;
          varying vec2 vUv;
          varying float vPhase;
          varying float vWeight;

          void main() {
            float across = 1.0 - smoothstep(0.05, 1.0, abs(vUv.y));
            float t = clamp(vUv.x, 0.0, 1.0);
            float longFade = mix(1.0, 0.24, pow(t, 0.85));
            float twinkle = 0.86 + 0.14 * sin(uTime * 1.45 + vPhase);
            vec3 col = mix(vec3(0.95, 0.99, 1.0), uColor, smoothstep(0.0, 0.42, t));
            float boost = 0.72 + uHover * 0.58;
            float alpha = across * longFade * vWeight * twinkle * boost;
            gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
          }
        `,
      })
    );
    const rayMesh = new THREE.Mesh(rayGeo, rayMat);
    burstGroup.add(rayMesh);

    const endpointGeo = track(createEndpointGeometry(specs, baseMaxRadius));
    const endpointUniforms = {
      uColor: { value: color.clone() },
      uHover: { value: 0.0 },
      uTime: { value: 0.0 },
    };
    const endpointMat = track(
      new THREE.ShaderMaterial({
        uniforms: endpointUniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          attribute vec2 aUv;
          attribute float aIsRing;
          attribute float aPhase;
          varying vec2 vUv;
          varying float vIsRing;
          varying float vPhase;

          void main() {
            vUv = aUv;
            vIsRing = aIsRing;
            vPhase = aPhase;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          uniform float uHover;
          uniform float uTime;
          varying vec2 vUv;
          varying float vIsRing;
          varying float vPhase;

          void main() {
            float d = length(vUv);
            float solidDot = 1.0 - smoothstep(0.28, 0.72, d);
            float ring = smoothstep(0.42, 0.58, d) * (1.0 - smoothstep(0.66, 0.86, d));
            float shape = mix(solidDot, ring, vIsRing);
            float coreHot = mix(1.0 - smoothstep(0.0, 0.34, d), 0.25, vIsRing);
            vec3 col = mix(uColor, vec3(0.95, 0.99, 1.0), coreHot * 0.65);
            float twinkle = 0.82 + 0.18 * sin(uTime * 1.9 + vPhase);
            float alpha = shape * twinkle * (0.68 + uHover * 0.42);
            gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
          }
        `,
      })
    );
    const endpointMesh = new THREE.Mesh(endpointGeo, endpointMat);
    burstGroup.add(endpointMesh);

    // 3. Axis-aligned luminous square core (signature Editions visual)
    const coreGlowUniforms = {
      uColor: { value: color.clone() },
      uHover: { value: 0.0 },
    };
    const coreGlowMat = track(
      new THREE.ShaderMaterial({
        uniforms: coreGlowUniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          uniform float uHover;
          varying vec2 vUv;
          void main() {
            vec2 p = abs(vUv - vec2(0.5)) * 2.0;
            float boxDist = max(p.x, p.y);
            float outerGlow = pow(max(0.0, 1.0 - length(p) * 0.95), 2.1);
            float crispSquare = 1.0 - smoothstep(0.32, 0.42, boxDist);
            float innerHot = 1.0 - smoothstep(0.14, 0.22, boxDist);
            vec3 col = mix(uColor, vec3(1.0), innerHot * 0.92 + outerGlow * 0.22);
            float alpha = max(outerGlow * (0.48 + uHover * 0.34), crispSquare);
            gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
          }
        `,
      })
    );
    const coreMesh = new THREE.Mesh(unitPlaneGeo, coreGlowMat);
    coreMesh.scale.set(28, 28, 1);
    coreMesh.position.z = 1.0;
    group.add(coreMesh);

    return {
      node,
      index,
      group,
      burstGroup,
      coreMesh,
      haloMesh,
      haloUniforms,
      rayUniforms,
      endpointUniforms,
      coreGlowUniforms,
      hoverAmount: 0,
      driftPhase: index * 1.37,
      spinDir: index % 2 === 0 ? 1 : -1,
      worldX: 0,
      worldY: 0,
      btn: null,
    };
  });

  // === Interactive State ===
  let paused = false;
  let destroyed = false;
  let rafId = 0;
  let hoveredIdx = -1;
  let highlightedIdx = -1;
  let pointerX = -9999;
  let pointerY = -9999;
  let pointerNormX = 0;
  let pointerNormY = 0;
  let hasPointer = false;
  let smoothPtrX = 0;
  let smoothPtrY = 0;
  const startTime = performance.now();

  const emitHover = (idx) => {
    if (typeof onHover === 'function') {
      onHover(idx >= 0 ? nodes[idx].id : null);
    }
  };

  const overlay = createNodesOverlay(containerEl, nodes, {
    onNodeEnter(idx) {
      hoveredIdx = idx;
      overlay.buttons[idx]?.classList.add('is-hovered');
      emitHover(idx);
      if (reduced || paused) renderFrame((performance.now() - startTime) * 0.001, true);
    },
    onNodeLeave(idx) {
      if (hoveredIdx === idx) hoveredIdx = -1;
      overlay.buttons[idx]?.classList.remove('is-hovered');
      emitHover(hoveredIdx);
      if (reduced || paused) renderFrame((performance.now() - startTime) * 0.001, true);
    },
    onNodeClick(idx) {
      if (typeof onSelect === 'function') onSelect(nodes[idx].id);
    },
  });

  nodeEntries.forEach((entry, i) => {
    entry.btn = overlay.buttons[i];
  });

  function updateLayoutSize() {
    const rect = containerEl.getBoundingClientRect();
    width = Math.max(1, rect.width || containerEl.clientWidth || 800);
    height = Math.max(1, rect.height || containerEl.clientHeight || 480);

    const dpr = getDpr();
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);

    camera.left = 0;
    camera.right = width;
    camera.top = height;
    camera.bottom = 0;
    camera.updateProjectionMatrix();

    // Update starfield positions for new viewport
    for (let i = 0; i < starCount; i++) {
      starPositions[i * 3] = starNorms[i * 2] * width;
      starPositions[i * 3 + 1] = (1 - starNorms[i * 2 + 1]) * height;
    }
    starPosAttr.needsUpdate = true;

    renderFrame((performance.now() - startTime) * 0.001, reduced || paused);
  }

  function renderFrame(t, instant = false) {
    if (destroyed) return;

    const targetScale = clamp(Math.min(width, height) * 0.145 / baseMaxRadius, 0.58, 1.24);
    const proximityRadius = clamp(Math.min(width, height) * 0.24, 90, 170);

    starUniforms.uTime.value = t;

    const ptrTargetX = !reduced && hasPointer ? pointerNormX : 0;
    const ptrTargetY = !reduced && hasPointer ? pointerNormY : 0;
    smoothPtrX = instant ? ptrTargetX : lerp(smoothPtrX, ptrTargetX, 0.06);
    smoothPtrY = instant ? ptrTargetY : lerp(smoothPtrY, ptrTargetY, 0.06);

    for (let i = 0; i < nodeEntries.length; i++) {
      const entry = nodeEntries[i];
      const basePxX = clamp(entry.node.x, 0.04, 0.96) * width;
      const basePxY = clamp(entry.node.y, 0.08, 0.92) * height;

      // Subtle mouse proximity illumination
      let proximity = 0;
      if (hasPointer) {
        const d = Math.hypot(pointerX - basePxX, pointerY - basePxY);
        if (d < proximityRadius) {
          proximity = Math.pow(1 - d / proximityRadius, 1.6) * 0.65;
        }
      }

      const isActive = i === hoveredIdx || i === highlightedIdx;
      const targetHover = isActive ? 1.0 : proximity;
      entry.hoverAmount = instant
        ? targetHover
        : lerp(entry.hoverAmount, targetHover, isActive ? 0.16 : 0.08);

      const hVal = entry.hoverAmount;

      // Gentle ambient breathing + synchronized parallax offset
      const parallaxDepth = 5.5 + (i % 3) * 2.2;
      const breathX = reduced ? 0 : Math.sin(t * 0.48 + entry.driftPhase) * 1.8;
      const breathY = reduced ? 0 : Math.cos(t * 0.41 + entry.driftPhase * 1.2) * 1.8;
      const offX = smoothPtrX * parallaxDepth + breathX;
      const offY = smoothPtrY * (parallaxDepth * 0.78) + breathY;

      const px = basePxX + offX;
      const py = basePxY + offY;
      entry.worldX = px;
      entry.worldY = height - py;

      entry.group.position.set(entry.worldX, entry.worldY, 0);

      // Sync accessible button exactly with glowing core
      if (entry.btn) {
        entry.btn.style.transform = `translate3d(calc(-50% + ${offX.toFixed(2)}px), calc(-50% + ${offY.toFixed(2)}px), 0)`;
      }

      // Subtle breathing scale + hover expansion
      const breathScale = reduced ? 1.0 : 1.0 + Math.sin(t * 0.95 + entry.driftPhase) * 0.032;
      const burstScale = targetScale * breathScale * (1.0 + hVal * 0.16);
      entry.burstGroup.scale.set(burstScale, burstScale, 1);
      entry.burstGroup.rotation.z = reduced
        ? 0
        : Math.sin(t * 0.22 + entry.driftPhase) * 0.055 * entry.spinDir;

      entry.haloMesh.scale.set(
        baseMaxRadius * 2.5 * targetScale * (1 + hVal * 0.25),
        baseMaxRadius * 2.5 * targetScale * (1 + hVal * 0.25),
        1
      );

      // Crisp pulsing square core
      const corePulse = reduced ? 1.0 : 1.0 + Math.sin(t * 2.2 + entry.driftPhase) * (0.04 + hVal * 0.08);
      const coreSize = (26 + hVal * 8) * corePulse;
      entry.coreMesh.scale.set(coreSize, coreSize, 1);

      entry.haloUniforms.uHover.value = hVal;
      entry.rayUniforms.uHover.value = hVal;
      entry.rayUniforms.uTime.value = t;
      entry.endpointUniforms.uHover.value = hVal;
      entry.endpointUniforms.uTime.value = t;
      entry.coreGlowUniforms.uHover.value = hVal;
    }

    // Update constellation filaments between live node positions
    for (let i = 0; i < filamentObjects.length; i++) {
      const f = filamentObjects[i];
      const ea = nodeEntries[f.a];
      const eb = nodeEntries[f.b];
      const boost = Math.max(ea.hoverAmount, eb.hoverAmount);
      writeFilamentQuad(f.posAttr, ea.worldX, ea.worldY, eb.worldX, eb.worldY, 1.0 + boost * 0.6);
      f.uniforms.uBoost.value = boost;
      f.uniforms.uTime.value = t;
    }

    renderer.render(scene, camera);
  }

  function animate(now) {
    if (destroyed || paused || reduced) return;
    renderFrame((now - startTime) * 0.001, false);
    rafId = requestAnimationFrame(animate);
  }

  const onPointerMove = (e) => {
    const rect = containerEl.getBoundingClientRect();
    pointerX = e.clientX - rect.left;
    pointerY = e.clientY - rect.top;
    pointerNormX = clamp((pointerX / Math.max(1, rect.width) - 0.5) * 2, -1, 1);
    pointerNormY = clamp((pointerY / Math.max(1, rect.height) - 0.5) * 2, -1, 1);
    hasPointer = true;
  };
  const onPointerLeave = () => {
    hasPointer = false;
    pointerX = -9999;
    pointerY = -9999;
  };

  containerEl.addEventListener('pointermove', onPointerMove, { passive: true });
  containerEl.addEventListener('pointerleave', onPointerLeave, { passive: true });

  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateLayoutSize) : null;
  if (ro) ro.observe(containerEl);
  else window.addEventListener('resize', updateLayoutSize, { passive: true });

  // Initial draw
  renderFrame(0, true);
  if (!reduced) {
    rafId = requestAnimationFrame(animate);
  }

  return {
    pause() {
      paused = true;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    },
    resume() {
      if (destroyed || reduced) return;
      if (!paused) return;
      paused = false;
      rafId = requestAnimationFrame(animate);
    },
    highlightNode(id) {
      let nextIdx = -1;
      overlay.buttons.forEach((b) => b.classList.remove('is-highlighted'));
      if (id != null && overlay.buttonsById.has(id)) {
        const entry = overlay.buttonsById.get(id);
        nextIdx = entry.index;
        entry.btn.classList.add('is-highlighted');
      }
      highlightedIdx = nextIdx;
      if (reduced || paused) {
        renderFrame((performance.now() - startTime) * 0.001, true);
      }
    },
    destroy() {
      destroyed = true;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (ro) ro.disconnect();
      else window.removeEventListener('resize', updateLayoutSize);
      containerEl.removeEventListener('pointermove', onPointerMove);
      containerEl.removeEventListener('pointerleave', onPointerLeave);
      overlay.destroy();

      for (let i = 0; i < disposables.length; i++) {
        if (typeof disposables[i].dispose === 'function') disposables[i].dispose();
      }
      renderer.dispose();
      if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
    },
  };
}

/**
 * Lightweight 2D Canvas animated radial starburst for Shopify Editions chapter openers.
 * Uses IntersectionObserver so it only animates when visible in the viewport.
 */
export function initChapterBurst(canvasEl, colorHex = DEFAULT_COLOR) {
  const noop = { destroy() {} };
  if (!canvasEl) return noop;

  const ctx = canvasEl.getContext('2d');
  if (!ctx) return noop;

  const reduced = isReducedMotion();
  const baseColor = colorHex || DEFAULT_COLOR;
  const rand = createSeededRandom(`chapter-burst:${baseColor}:${canvasEl.id || ''}`);

  // 14–18 crisp radial rays matching Shopify Editions' chapter opener starburst
  const rayCount = 14 + Math.floor(rand() * 5);
  const rays = [];
  for (let i = 0; i < rayCount; i++) {
    const baseAngle = (i / rayCount) * Math.PI * 2;
    const jitter = (rand() - 0.5) * 0.12;
    const isMajor = i % 3 === 0;
    const isHollowRing = !isMajor && i % 4 === 1;
    const lengthNorm = isMajor ? 0.82 + rand() * 0.14 : 0.44 + rand() * 0.36;
    const hasEndpoint = isHollowRing || isMajor || rand() > 0.35;
    rays.push({
      angle: baseAngle + jitter,
      lengthNorm,
      isMajor,
      isHollowRing,
      hasEndpoint,
      width: isMajor ? 1.55 : 0.95,
      dotRadius: isHollowRing ? 4.4 : isMajor ? 2.8 : 2.1,
      phase: rand() * Math.PI * 2,
    });
  }

  let width = 160;
  let height = 160;
  let dpr = 1;
  let isVisible = true;
  let destroyed = false;
  let rafId = 0;
  const startTime = performance.now();

  function resize() {
    const rect = canvasEl.getBoundingClientRect();
    width = Math.max(48, rect.width || canvasEl.clientWidth || 180);
    height = Math.max(48, rect.height || canvasEl.clientHeight || 180);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvasEl.width = Math.round(width * dpr);
    canvasEl.height = Math.round(height * dpr);
    draw((performance.now() - startTime) * 0.001);
  }

  function draw(t) {
    if (destroyed) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const cx = width / 2;
    const cy = height / 2;
    const maxR = Math.min(width, height) * 0.44;
    const drift = reduced ? 0 : t * 0.085;
    const breathe = reduced ? 1 : 1 + Math.sin(t * 1.1) * 0.03;

    // Soft ambient radial glow behind square core
    const bgGlow = ctx.createRadialGradient(cx, cy, 2, cx, cy, maxR * 0.92);
    bgGlow.addColorStop(0, colorToRgba(baseColor, 0.28));
    bgGlow.addColorStop(0.45, colorToRgba(baseColor, 0.08));
    bgGlow.addColorStop(1, colorToRgba(baseColor, 0));
    ctx.fillStyle = bgGlow;
    ctx.beginPath();
    ctx.arc(cx, cy, maxR * 0.92, 0, Math.PI * 2);
    ctx.fill();

    // Subtle concentric hairline reticle arc
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.arc(cx, cy, maxR * 0.34, 0, Math.PI * 2);
    ctx.stroke();

    // Radial rays with gradient + endpoint nodes / hollow rings
    for (let i = 0; i < rays.length; i++) {
      const r = rays[i];
      const ang = r.angle + drift;
      const pulse = reduced ? 1 : 0.9 + 0.1 * Math.sin(t * 1.4 + r.phase);
      const len = maxR * r.lengthNorm * breathe * (0.97 + 0.03 * pulse);
      const inner = 7;

      const x1 = cx + Math.cos(ang) * inner;
      const y1 = cy + Math.sin(ang) * inner;
      const x2 = cx + Math.cos(ang) * len;
      const y2 = cy + Math.sin(ang) * len;

      const rg = ctx.createLinearGradient(x1, y1, x2, y2);
      rg.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
      rg.addColorStop(0.32, colorToRgba(baseColor, r.isMajor ? 0.85 : 0.62));
      rg.addColorStop(1, colorToRgba(baseColor, (r.isMajor ? 0.38 : 0.2) * pulse));

      ctx.strokeStyle = rg;
      ctx.lineWidth = r.width;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      if (r.hasEndpoint) {
        ctx.beginPath();
        ctx.arc(x2, y2, r.dotRadius, 0, Math.PI * 2);
        if (r.isHollowRing) {
          ctx.strokeStyle = colorToRgba('#ffffff', 0.82 * pulse);
          ctx.lineWidth = 1.2;
          ctx.stroke();
          // Tiny tinted center dot inside hollow ring
          ctx.beginPath();
          ctx.arc(x2, y2, 1.3, 0, Math.PI * 2);
          ctx.fillStyle = colorToRgba(baseColor, 0.85);
          ctx.fill();
        } else {
          ctx.fillStyle = r.isMajor
            ? 'rgba(255, 255, 255, 0.92)'
            : colorToRgba(baseColor, 0.78 * pulse);
          ctx.fill();
        }
      }
    }

    // Crisp axis-aligned bright square core
    const outerSq = 11 * (reduced ? 1 : 1 + Math.sin(t * 2.0) * 0.05);
    ctx.save();
    ctx.shadowColor = baseColor;
    ctx.shadowBlur = 14;
    ctx.fillStyle = baseColor;
    ctx.fillRect(cx - outerSq / 2, cy - outerSq / 2, outerSq, outerSq);
    ctx.restore();

    const innerSq = outerSq * 0.56;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(cx - innerSq / 2, cy - innerSq / 2, innerSq, innerSq);
  }

  function loop(now) {
    if (destroyed || reduced || !isVisible) {
      rafId = 0;
      return;
    }
    draw((now - startTime) * 0.001);
    rafId = requestAnimationFrame(loop);
  }

  function startLoop() {
    if (destroyed || reduced || !isVisible || rafId) return;
    rafId = requestAnimationFrame(loop);
  }

  function stopLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
  if (ro) ro.observe(canvasEl);
  else window.addEventListener('resize', resize, { passive: true });

  let io = null;
  if (typeof IntersectionObserver !== 'undefined') {
    io = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        isVisible = Boolean(entry && entry.isIntersecting);
        if (isVisible) startLoop();
        else stopLoop();
      },
      { threshold: 0.05 }
    );
    io.observe(canvasEl);
  }

  resize();
  if (!reduced && isVisible) startLoop();

  return {
    destroy() {
      destroyed = true;
      stopLoop();
      if (io) io.disconnect();
      if (ro) ro.disconnect();
      else window.removeEventListener('resize', resize);
    },
  };
}

/**
 * Thin backward-compatibility no-op alias so legacy imports never break.
 */
export function initHeroScene() {
  return {
    pause() {},
    resume() {},
    setProgress() {},
    setChapter() {},
    setActiveSubject() {},
    setAccent() {},
    destroy() {},
  };
}
