import * as THREE from 'three';

const DAY_LABELS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const DAY_COUNT = 7;
const STEP_ANGLE = (Math.PI * 2) / DAY_COUNT;
const FRONT_ANGLE = -Math.PI / 2; // Maps to +Z (front-bottom focal position) after rotateX(-PI/2)

const SEG_SPAN = THREE.MathUtils.degToRad(46);
const HALF_SEG_SPAN = SEG_SPAN * 0.5;
const TRACK_SPAN = THREE.MathUtils.degToRad(39);
const HALF_TRACK_SPAN = TRACK_SPAN * 0.5;

const SEG_INNER_R = 1.54;
const SEG_OUTER_R = 2.38;
const SEG_HEIGHT = 0.24;

const TRACK_INNER_R = 1.82;
const TRACK_OUTER_R = 2.13;
const BASE_TOP_Y = SEG_HEIGHT + 0.032; // depth + bevelThickness
const TRACK_BASE_Y = SEG_HEIGHT + 0.002; // top sits at ~0.282, zero z-fighting over 0.272
const TRACK_TOP_Y = TRACK_BASE_Y + 0.04;

const RIM_INNER_R = 2.285;
const RIM_OUTER_R = 2.375;

const PROGRESS_SLICES = 28;
const DIAL_TILT_X = 0.58;

const COLOR_TITANIUM = new THREE.Color(0xc4c9d4);
const COLOR_SILVER_GLOW = new THREE.Color(0xe6edf8);
const COLOR_BRUSHED_SILVER = new THREE.Color(0xd8dce6);
const COLOR_RIM_BASE = new THREE.Color(0xc8dcfa);
const COLOR_EMERALD = new THREE.Color(0x22c55e);
const COLOR_HOVER_SILVER = new THREE.Color(0xd8dfe9);
const COLOR_OBSIDIAN_RIM = new THREE.Color(0x1b2029);
const COLOR_WHITE = new THREE.Color(0xffffff);
const _tempRimTarget = new THREE.Color();
const _tempLipTarget = new THREE.Color();
const _tempBaseEmissive = new THREE.Color();

function parseAccentColor(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    try {
      return new THREE.Color(trimmed);
    } catch {
      return null;
    }
  }
  return new THREE.Color(value);
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp01(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.min(1, Math.max(0, num));
}

function normalizeDayIndex(index) {
  const n = Math.trunc(Number(index));
  if (!Number.isFinite(n)) return 0;
  return ((n % DAY_COUNT) + DAY_COUNT) % DAY_COUNT;
}

function shortestAngleDelta(current, target) {
  let delta = (target - current) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

/**
 * Generates radial/concentric brushed-titanium albedo, roughness, and normal maps.
 * Using concentric rings lets UV-normalized curved arcs stay aligned tangentially.
 */
function createConcentricBrushedTextures(size = 512, seed = 42, isDark = false) {
  const rand = mulberry32(seed);
  const height = new Float32Array(size * size);
  const ringCount = size;
  const ringBias = new Float32Array(ringCount);
  const ringJitter = new Float32Array(ringCount);

  for (let i = 0; i < ringCount; i++) {
    const fine = (rand() - 0.5) * 0.55;
    const ultraFine = Math.sin(i * 0.72) * 0.14 + Math.cos(i * 1.91) * 0.08;
    const band = Math.sin(i * 0.065) * 0.12;
    ringBias[i] = fine + ultraFine + band;
    ringJitter[i] = rand() * Math.PI * 2;
  }

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d');
  const aImg = aCtx.createImageData(size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');
  const rImg = rCtx.createImageData(size, size);

  const half = size * 0.5;
  const maxR = Math.hypot(half, half);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - half;
      const dy = y - half;
      const dist = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx);

      const rf = (dist / maxR) * (ringCount - 1);
      const r0 = Math.floor(rf);
      const r1 = Math.min(ringCount - 1, r0 + 1);
      const frac = rf - r0;
      const baseStreak = ringBias[r0] * (1 - frac) + ringBias[r1] * frac;

      // Subtle circumferential micro-breakup so brushed grain feels machined, not CG-smooth
      const micro =
        Math.sin(angle * 24 + ringJitter[r0]) * 0.08 +
        Math.cos(angle * 64 + dist * 0.35) * 0.04;
      const h = baseStreak + micro;
      const idx = y * size + x;
      height[idx] = h;

      const p = idx * 4;
      if (isDark) {
        const lum = Math.max(0, Math.min(255, Math.round(238 + h * 18)));
        aImg.data[p] = lum - 3;
        aImg.data[p + 1] = lum - 1;
        aImg.data[p + 2] = Math.min(255, lum + 3);
        aImg.data[p + 3] = 255;

        const rVal = Math.max(155, Math.min(255, Math.round(218 - h * 58)));
        rImg.data[p] = rVal;
        rImg.data[p + 1] = rVal;
        rImg.data[p + 2] = rVal;
        rImg.data[p + 3] = 255;
      } else {
        const base = Math.max(0, Math.min(255, Math.round(240 + h * 16)));
        aImg.data[p] = base - 2;
        aImg.data[p + 1] = base;
        aImg.data[p + 2] = Math.min(255, base + 4);
        aImg.data[p + 3] = 255;

        // Multiplied with material.roughness (0.24) => crisp subtle brushed variation
        const rVal = Math.max(168, Math.min(255, Math.round(224 - h * 56)));
        rImg.data[p] = rVal;
        rImg.data[p + 1] = rVal;
        rImg.data[p + 2] = rVal;
        rImg.data[p + 3] = 255;
      }
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Tangent-space normal map from brushed heightfield
  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = size;
  normalCanvas.height = size;
  const nCtx = normalCanvas.getContext('2d');
  const nImg = nCtx.createImageData(size, size);
  const strength = isDark ? 1.8 : 2.35;

  for (let y = 0; y < size; y++) {
    const ym = Math.max(0, y - 1);
    const yp = Math.min(size - 1, y + 1);
    for (let x = 0; x < size; x++) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(size - 1, x + 1);
      const gx = (height[y * size + xp] - height[y * size + xm]) * strength;
      const gy = (height[yp * size + x] - height[ym * size + x]) * strength;
      const nx = -gx;
      const ny = -gy;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);

      const p = (y * size + x) * 4;
      nImg.data[p] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      nImg.data[p + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      nImg.data[p + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      nImg.data[p + 3] = 255;
    }
  }
  nCtx.putImageData(nImg, 0, 0);

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.anisotropy = 4;

  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.anisotropy = 4;

  return { map, roughnessMap, normalMap };
}

function createDayLabelTexture(text) {
  const w = 256;
  const h = 112;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, w, h);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 62px "Inter", "SF Pro Display", "Segoe UI", system-ui, sans-serif';

  // Subtle etched dark bevel shadow underneath
  ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
  ctx.fillText(text, w / 2, h / 2 + 2.5);

  // Crisp machined bright silver ink
  const grad = ctx.createLinearGradient(0, 18, 0, h - 18);
  grad.addColorStop(0, '#f8fafc');
  grad.addColorStop(0.55, '#d5dce8');
  grad.addColorStop(1, '#9ea8b8');
  ctx.fillStyle = grad;
  ctx.fillText(text, w / 2, h / 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Generates a curved studio softbox environment via PMREMGenerator so brushed
 * titanium and chamfered obsidian catch realistic silver highlights.
 */
function buildStudioEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x07090d);

  const disposables = [];
  const track = (item) => {
    disposables.push(item);
    return item;
  };

  // Subtle dark carbon dome gradient enclosure
  const domeGeo = track(new THREE.SphereGeometry(18, 24, 16));
  const domeMat = track(
    new THREE.MeshBasicMaterial({ color: 0x0b0e14, side: THREE.BackSide })
  );
  envScene.add(new THREE.Mesh(domeGeo, domeMat));

  // Primary overhead curved silver softbox strip (creates iconic Apple Pro sheen)
  const overheadGeo = track(
    new THREE.CylinderGeometry(8.5, 8.5, 16, 28, 1, true, Math.PI * 0.25, Math.PI * 0.5)
  );
  const overheadMat = track(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(3.2, 3.35, 3.65),
      side: THREE.BackSide,
    })
  );
  const overheadStrip = new THREE.Mesh(overheadGeo, overheadMat);
  overheadStrip.rotation.z = Math.PI / 2;
  overheadStrip.rotation.y = Math.PI * 0.5;
  overheadStrip.position.set(0, 6.2, -1.8);
  envScene.add(overheadStrip);

  // Secondary front overhead fill strip to illuminate the chamfered front lip
  const frontStripGeo = track(new THREE.PlaneGeometry(18, 3.0));
  const frontStripMat = track(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.2, 2.3, 2.48),
      side: THREE.DoubleSide,
    })
  );
  const frontStrip = new THREE.Mesh(frontStripGeo, frontStripMat);
  frontStrip.position.set(0, 5.8, 7.8);
  frontStrip.lookAt(0, 0, 0);
  envScene.add(frontStrip);

  // Grazing right cool-silver rim strip
  const rightRimGeo = track(new THREE.PlaneGeometry(2.6, 12));
  const rightRimMat = track(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.4, 2.65, 3.1),
      side: THREE.DoubleSide,
    })
  );
  const rightRim = new THREE.Mesh(rightRimGeo, rightRimMat);
  rightRim.position.set(9.2, 2.4, 1.2);
  rightRim.lookAt(0, 0, 0);
  envScene.add(rightRim);

  // Grazing left warm-titanium rim strip
  const leftRimGeo = track(new THREE.PlaneGeometry(2.4, 11));
  const leftRimMat = track(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.1, 2.05, 1.98),
      side: THREE.DoubleSide,
    })
  );
  const leftRim = new THREE.Mesh(leftRimGeo, leftRimMat);
  leftRim.position.set(-9.0, 2.6, -1.6);
  leftRim.lookAt(0, 0, 0);
  envScene.add(leftRim);

  // Rear crisp halo strip for strong dark-background separation
  const rearStripGeo = track(new THREE.PlaneGeometry(14, 1.4));
  const rearStripMat = track(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.8, 2.95, 3.3),
      side: THREE.DoubleSide,
    })
  );
  const rearStrip = new THREE.Mesh(rearStripGeo, rearStripMat);
  rearStrip.position.set(0, 2.2, -9.8);
  rearStrip.lookAt(0, 0, 0);
  envScene.add(rearStrip);

  // Subtle dark-slate lower horizon bounce so underside chamfers stay metallic
  const lowerBounceGeo = track(new THREE.PlaneGeometry(22, 5.5));
  const lowerBounceMat = track(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.32, 0.35, 0.42),
      side: THREE.DoubleSide,
    })
  );
  const lowerBounce = new THREE.Mesh(lowerBounceGeo, lowerBounceMat);
  lowerBounce.position.set(0, -5.2, 6.2);
  lowerBounce.lookAt(0, 0, 0);
  envScene.add(lowerBounce);

  const envRT = pmrem.fromScene(envScene, 0.035);
  pmrem.dispose();
  for (const item of disposables) {
    item.dispose();
  }
  return envRT;
}

/**
 * Creates a rounded-corner arc Shape in the XY plane centered at origin.
 * After geometry.rotateX(-Math.PI / 2), angle `a` maps to (r*cos(a), y, -r*sin(a)).
 */
function createArcShape(rInner, rOuter, startAngle, endAngle, curveSteps = 28) {
  const shape = new THREE.Shape();
  shape.moveTo(Math.cos(startAngle) * rInner, Math.sin(startAngle) * rInner);
  shape.lineTo(Math.cos(startAngle) * rOuter, Math.sin(startAngle) * rOuter);
  shape.absarc(0, 0, rOuter, startAngle, endAngle, false);
  shape.lineTo(Math.cos(endAngle) * rInner, Math.sin(endAngle) * rInner);
  shape.absarc(0, 0, rInner, endAngle, startAngle, true);
  shape.closePath();
  shape.autoClose = true;
  // Ensure consistent curve sampling via caller's curveSegments
  void curveSteps;
  return shape;
}

function normalizePlanarRingUVs(geometry, outerRadius) {
  const pos = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  if (!pos || !uv) return;
  const invDiameter = 1 / (outerRadius * 2.08);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    uv.setXY(i, 0.5 + x * invDiameter, 0.5 - z * invDiameter);
  }
  uv.needsUpdate = true;
}

/**
 * Fixed-topology chamfered 3D arc bar updated in-place for zero-GC progress animation.
 */
function createProgressArcGeometry(slices = PROGRESS_SLICES) {
  // 5 strip faces around cross-section (6 profile points) + 2 end caps (4 triangles each)
  const stripQuads = slices * 5;
  const capTris = 8; // 4 per end cap
  const totalVerts = (stripQuads * 2 + capTris) * 3;
  const positions = new Float32Array(totalVerts * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  return geo;
}

function updateProgressArcGeometry(
  geo,
  { rInner, rOuter, yBottom, yTop, startAngle, endAngle, bevel = 0.014 }
) {
  const posAttr = geo.attributes.position;
  const arr = posAttr.array;
  const span = Math.max(0.0001, endAngle - startAngle);
  const b = Math.min(bevel, (rOuter - rInner) * 0.25, (yTop - yBottom) * 0.45);
  const profile = [
    [rOuter, yBottom],
    [rOuter, yTop - b],
    [rOuter - b, yTop],
    [rInner + b, yTop],
    [rInner, yTop - b],
    [rInner, yBottom],
  ];

  let ptr = 0;
  const pushVert = (r, y, a) => {
    arr[ptr++] = Math.cos(a) * r;
    arr[ptr++] = y;
    arr[ptr++] = -Math.sin(a) * r;
  };

  // Strip quads (verified outward CCW winding)
  for (let s = 0; s < PROGRESS_SLICES; s++) {
    const a0 = startAngle + (s / PROGRESS_SLICES) * span;
    const a1 = startAngle + ((s + 1) / PROGRESS_SLICES) * span;
    for (let k = 0; k < profile.length - 1; k++) {
      const [r0, y0] = profile[k];
      const [r1, y1] = profile[k + 1];
      pushVert(r0, y0, a0);
      pushVert(r0, y0, a1);
      pushVert(r1, y1, a1);

      pushVert(r0, y0, a0);
      pushVert(r1, y1, a1);
      pushVert(r1, y1, a0);
    }
  }

  // Start cap (normal -t at startAngle)
  const capIndices = [
    [0, 1, 4],
    [0, 4, 5],
    [1, 2, 3],
    [1, 3, 4],
  ];
  for (const [i0, i1, i2] of capIndices) {
    pushVert(profile[i0][0], profile[i0][1], startAngle);
    pushVert(profile[i1][0], profile[i1][1], startAngle);
    pushVert(profile[i2][0], profile[i2][1], startAngle);
  }

  // End cap (normal +t at endAngle, reversed winding)
  for (const [i0, i1, i2] of capIndices) {
    pushVert(profile[i0][0], profile[i0][1], endAngle);
    pushVert(profile[i2][0], profile[i2][1], endAngle);
    pushVert(profile[i1][0], profile[i1][1], endAngle);
  }

  posAttr.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
}

export function initPlannerDial(canvasEl, { onSelectDay } = {}) {
  const noopApi = {
    setSelectedDay() {},
    setWeekProgress() {},
    setWeekDayColors() {},
    pause() {},
    resume() {},
    destroy() {},
  };

  if (!canvasEl || typeof window === 'undefined') return noopApi;

  const containerEl = canvasEl.parentElement || canvasEl;
  const reducedMotionQuery = window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
  let prefersReducedMotion = Boolean(reducedMotionQuery?.matches);

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas: canvasEl,
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
    });
  } catch {
    return noopApi;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.1, 40);
  const envRT = buildStudioEnvironment(renderer);
  scene.environment = envRT.texture;

  // Track GPU resources for guaranteed clean disposal
  const geometries = [];
  const materials = [];
  const textures = [];
  const regGeo = (g) => {
    geometries.push(g);
    return g;
  };
  const regMat = (m) => {
    materials.push(m);
    return m;
  };
  const regTex = (t) => {
    textures.push(t);
    return t;
  };

  // Studio Lights complementing the curved PMREM softbox
  const hemiLight = new THREE.HemisphereLight(0xdce4f0, 0x10141c, 0.55);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xffffff, 1.35);
  keyLight.position.set(2.4, 5.4, 4.4);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0xc8dcfa, 0.95);
  rimLight.position.set(-4.2, 2.2, -3.6);
  scene.add(rimLight);

  const lipFill = new THREE.PointLight(0xeef2f9, 1.5, 16, 1.4);
  lipFill.position.set(0, -1.7, 5.0);
  scene.add(lipFill);

  // Procedural brushed-titanium and obsidian textures
  const titaniumTex = createConcentricBrushedTextures(512, 17, false);
  const obsidianTex = createConcentricBrushedTextures(256, 99, true);
  regTex(titaniumTex.map);
  regTex(titaniumTex.roughnessMap);
  regTex(titaniumTex.normalMap);
  regTex(obsidianTex.map);
  regTex(obsidianTex.roughnessMap);
  regTex(obsidianTex.normalMap);

  // Root dial tilt assembly
  const dialTiltGroup = new THREE.Group();
  dialTiltGroup.rotation.x = DIAL_TILT_X;
  scene.add(dialTiltGroup);

  // Rotating 7-day ring group
  const ringGroup = new THREE.Group();
  dialTiltGroup.add(ringGroup);

  // ---------------------------------------------------------------------------
  // Stationary dark-anodized outer chapter ring + subtle horological micro-ticks
  // ---------------------------------------------------------------------------
  const outerBezelShape = new THREE.Shape();
  outerBezelShape.absarc(0, 0, 2.82, 0, Math.PI * 2, false);
  const bezelHole = new THREE.Path();
  bezelHole.absarc(0, 0, 2.52, 0, Math.PI * 2, true);
  outerBezelShape.holes.push(bezelHole);

  const outerBezelGeo = regGeo(
    new THREE.ExtrudeGeometry(outerBezelShape, {
      depth: 0.14,
      bevelEnabled: true,
      bevelThickness: 0.022,
      bevelSize: 0.022,
      bevelSegments: 3,
      curveSegments: 72,
    })
  );
  outerBezelGeo.rotateX(-Math.PI / 2);
  normalizePlanarRingUVs(outerBezelGeo, 2.84);

  const outerBezelMat = regMat(
    new THREE.MeshStandardMaterial({
      color: 0x161a22,
      map: obsidianTex.map,
      roughnessMap: obsidianTex.roughnessMap,
      normalMap: obsidianTex.normalMap,
      normalScale: new THREE.Vector2(0.35, 0.35),
      metalness: 0.82,
      roughness: 0.34,
      envMapIntensity: 1.05,
    })
  );
  const outerBezel = new THREE.Mesh(outerBezelGeo, outerBezelMat);
  outerBezel.position.y = -0.14;
  dialTiltGroup.add(outerBezel);

  // Subtle recessed lower shadow ring underneath the 7 floating segments
  const chassisBaseGeo = regGeo(new THREE.RingGeometry(1.18, 2.56, 72));
  chassisBaseGeo.rotateX(-Math.PI / 2);
  const chassisBaseMat = regMat(
    new THREE.MeshStandardMaterial({
      color: 0x07090d,
      metalness: 0.35,
      roughness: 0.72,
      envMapIntensity: 0.4,
    })
  );
  const chassisBase = new THREE.Mesh(chassisBaseGeo, chassisBaseMat);
  chassisBase.position.y = -0.095;
  dialTiltGroup.add(chassisBase);

  // 28 ultra-fine silver chapter sub-ticks around the static bezel
  const microTickGeo = regGeo(new THREE.BoxGeometry(0.014, 0.024, 0.085));
  const microTickMat = regMat(
    new THREE.MeshStandardMaterial({
      color: 0x9aa3b2,
      metalness: 0.92,
      roughness: 0.2,
      envMapIntensity: 1.25,
    })
  );
  const microTicks = new THREE.InstancedMesh(microTickGeo, microTickMat, 28);
  const dummy = new THREE.Object3D();
  for (let t = 0; t < 28; t++) {
    const a = FRONT_ANGLE + (t / 28) * Math.PI * 2;
    const isMajor = t % 4 === 0;
    const r = 2.685;
    dummy.position.set(Math.cos(a) * r, 0.022, -Math.sin(a) * r);
    dummy.rotation.set(0, a - Math.PI / 2, 0);
    dummy.scale.set(isMajor ? 1.55 : 0.85, 1, isMajor ? 1.28 : 0.78);
    dummy.updateMatrix();
    microTicks.setMatrixAt(t, dummy.matrix);
  }
  microTicks.instanceMatrix.needsUpdate = true;
  dialTiltGroup.add(microTicks);

  // ---------------------------------------------------------------------------
  // Shared segment geometries (base brushed arc, recessed track, rim, outer tick)
  // ---------------------------------------------------------------------------
  const baseArcShape = createArcShape(
    SEG_INNER_R,
    SEG_OUTER_R,
    -HALF_SEG_SPAN,
    HALF_SEG_SPAN
  );
  const baseArcGeo = regGeo(
    new THREE.ExtrudeGeometry(baseArcShape, {
      depth: SEG_HEIGHT,
      bevelEnabled: true,
      bevelThickness: 0.032,
      bevelSize: 0.028,
      bevelSegments: 4,
      curveSegments: 32,
    })
  );
  baseArcGeo.rotateX(-Math.PI / 2);
  normalizePlanarRingUVs(baseArcGeo, SEG_OUTER_R);

  const trackShape = createArcShape(
    TRACK_INNER_R,
    TRACK_OUTER_R,
    -HALF_TRACK_SPAN,
    HALF_TRACK_SPAN
  );
  const trackGeo = regGeo(
    new THREE.ExtrudeGeometry(trackShape, {
      depth: 0.032,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.008,
      bevelSegments: 2,
      curveSegments: 28,
    })
  );
  trackGeo.rotateX(-Math.PI / 2);

  const trackMat = regMat(
    new THREE.MeshStandardMaterial({
      color: 0x090b10,
      metalness: 0.28,
      roughness: 0.56,
      envMapIntensity: 0.55,
    })
  );

  // Subtle recessed inner chamfer collar surrounding the track
  const rimShape = createArcShape(
    RIM_INNER_R,
    RIM_OUTER_R,
    -HALF_SEG_SPAN + 0.015,
    HALF_SEG_SPAN - 0.015
  );
  const rimGeo = regGeo(
    new THREE.ExtrudeGeometry(rimShape, {
      depth: 0.028,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.006,
      bevelSegments: 2,
      curveSegments: 28,
    })
  );
  rimGeo.rotateX(-Math.PI / 2);

  const outerTickGeo = regGeo(new THREE.BoxGeometry(0.036, 0.056, 0.105));
  const labelPlateGeo = regGeo(new THREE.PlaneGeometry(0.5, 0.215));

  // Subtle translucent under-glow arc nestled beneath each floating segment
  const underglowGeo = regGeo(
    new THREE.RingGeometry(SEG_INNER_R + 0.06, SEG_OUTER_R + 0.09, 28, 1, -HALF_SEG_SPAN + 0.02, SEG_SPAN - 0.04)
  );
  underglowGeo.rotateX(-Math.PI / 2);

  // ---------------------------------------------------------------------------
  // Build 7 Machined Day Segments (0 = T2 .. 6 = CN)
  // ---------------------------------------------------------------------------
  const segments = [];
  const hitTargets = [];

  for (let i = 0; i < DAY_COUNT; i++) {
    const segGroup = new THREE.Group();
    const angle = FRONT_ANGLE + i * STEP_ANGLE;
    segGroup.rotation.y = angle - FRONT_ANGLE;
    segGroup.userData.dayIndex = i;
    ringGroup.add(segGroup);

    // 1. Brushed-titanium metallic base arc
    const baseMat = regMat(
      new THREE.MeshStandardMaterial({
        color: COLOR_TITANIUM.clone(),
        map: titaniumTex.map,
        roughnessMap: titaniumTex.roughnessMap,
        normalMap: titaniumTex.normalMap,
        normalScale: new THREE.Vector2(0.45, 0.45),
        metalness: 0.9,
        roughness: 0.24,
        envMapIntensity: 1.38,
        emissive: new THREE.Color(0x1f2530),
        emissiveIntensity: 0.0,
      })
    );
    const baseMesh = new THREE.Mesh(baseArcGeo, baseMat);
    // Align local arc center (angle 0 = +X) to FRONT_ANGLE (+Z) inside segGroup
    baseMesh.rotation.y = FRONT_ANGLE;
    baseMesh.userData.dayIndex = i;
    segGroup.add(baseMesh);
    hitTargets.push(baseMesh);

    // 2. Recessed dark obsidian track
    const trackMesh = new THREE.Mesh(trackGeo, trackMat);
    trackMesh.rotation.y = FRONT_ANGLE;
    trackMesh.position.y = TRACK_BASE_Y;
    trackMesh.userData.dayIndex = i;
    segGroup.add(trackMesh);
    hitTargets.push(trackMesh);

    // 3. Live luminous progress arc (smoothly updated in-place via vertex buffer)
    const progGeo = regGeo(createProgressArcGeometry(PROGRESS_SLICES));
    const progMat = regMat(
      new THREE.MeshStandardMaterial({
        color: 0xf4f7fc,
        emissive: COLOR_SILVER_GLOW.clone(),
        emissiveIntensity: 0.72,
        metalness: 0.45,
        roughness: 0.16,
        envMapIntensity: 1.35,
      })
    );
    const progMesh = new THREE.Mesh(progGeo, progMat);
    progMesh.rotation.y = FRONT_ANGLE;
    progMesh.visible = false;
    progMesh.userData.dayIndex = i;
    segGroup.add(progMesh);

    // 4. Outer metallic chamfer rim (illuminates on active / hover)
    const rimMat = regMat(
      new THREE.MeshStandardMaterial({
        color: 0xdce2ec,
        emissive: COLOR_SILVER_GLOW.clone(),
        emissiveIntensity: 0.05,
        metalness: 0.94,
        roughness: 0.18,
        envMapIntensity: 1.45,
      })
    );
    const rimMesh = new THREE.Mesh(rimGeo, rimMat);
    rimMesh.rotation.y = FRONT_ANGLE;
    rimMesh.position.y = SEG_HEIGHT + 0.012;
    rimMesh.userData.dayIndex = i;
    segGroup.add(rimMesh);

    // 5. Subtle outer silver tick mark attached to each day segment
    const tickMat = regMat(
      new THREE.MeshStandardMaterial({
        color: 0xdde3ee,
        emissive: COLOR_SILVER_GLOW.clone(),
        emissiveIntensity: 0.04,
        metalness: 0.95,
        roughness: 0.16,
        envMapIntensity: 1.4,
      })
    );
    const tickMesh = new THREE.Mesh(outerTickGeo, tickMat);
    tickMesh.position.set(0, BASE_TOP_Y - 0.012, 2.455);
    tickMesh.userData.dayIndex = i;
    segGroup.add(tickMesh);

    // 6. Crisp etched day label (`T2`..`CN`) seated along the inner shoulder
    const labelTex = regTex(createDayLabelTexture(DAY_LABELS[i]));
    const labelMat = regMat(
      new THREE.MeshBasicMaterial({
        map: labelTex,
        transparent: true,
        opacity: 0.84,
        depthWrite: false,
      })
    );
    const labelMesh = new THREE.Mesh(labelPlateGeo, labelMat);
    labelMesh.rotation.x = -Math.PI / 2;
    labelMesh.position.set(0, BASE_TOP_Y + 0.008, 1.68);
    labelMesh.userData.dayIndex = i;
    segGroup.add(labelMesh);

    // 7. Subtle subject-tinted under-glow wash beneath each floating wedge
    const underglowMat = regMat(
      new THREE.MeshBasicMaterial({
        color: COLOR_BRUSHED_SILVER.clone(),
        transparent: true,
        opacity: 0.05,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    const underglowMesh = new THREE.Mesh(underglowGeo, underglowMat);
    underglowMesh.rotation.y = FRONT_ANGLE;
    underglowMesh.position.y = -0.042;
    segGroup.add(underglowMesh);

    segments.push({
      index: i,
      group: segGroup,
      baseMat,
      rimMat,
      tickMat,
      labelMat,
      underglowMat,
      progGeo,
      progMat,
      progMesh,
      accentColor: null,
      targetRatio: 0,
      displayedRatio: 0,
      lastBuiltRatio: -1,
      currentY: 0,
      hoverMix: 0,
      activeMix: 0,
    });
  }

  // ---------------------------------------------------------------------------
  // Central Machined Obsidian Hub + Brushed Silver Pointer (stationary)
  // ---------------------------------------------------------------------------
  const hubGroup = new THREE.Group();
  dialTiltGroup.add(hubGroup);

  // Lower brushed-titanium collar ring
  const hubCollarGeo = regGeo(new THREE.CylinderGeometry(1.18, 1.28, 0.24, 64));
  const hubCollarMat = regMat(
    new THREE.MeshStandardMaterial({
      color: 0xbac1ce,
      map: titaniumTex.map,
      roughnessMap: titaniumTex.roughnessMap,
      normalMap: titaniumTex.normalMap,
      normalScale: new THREE.Vector2(0.32, 0.32),
      metalness: 0.92,
      roughness: 0.22,
      envMapIntensity: 1.4,
    })
  );
  const hubCollar = new THREE.Mesh(hubCollarGeo, hubCollarMat);
  hubCollar.position.y = 0.04;
  hubGroup.add(hubCollar);

  // Lathe-turned chamfered obsidian dome core
  const hubProfile = [
    new THREE.Vector2(0, 0.29),
    new THREE.Vector2(0.68, 0.285),
    new THREE.Vector2(0.96, 0.262),
    new THREE.Vector2(1.06, 0.22),
    new THREE.Vector2(1.11, 0.14),
    new THREE.Vector2(1.11, 0.0),
  ];
  const hubCoreGeo = regGeo(new THREE.LatheGeometry(hubProfile, 64));
  const hubCoreMat = regMat(
    new THREE.MeshStandardMaterial({
      color: 0x0c0f15,
      map: obsidianTex.map,
      roughnessMap: obsidianTex.roughnessMap,
      normalMap: obsidianTex.normalMap,
      normalScale: new THREE.Vector2(0.28, 0.28),
      metalness: 0.48,
      roughness: 0.24,
      envMapIntensity: 1.2,
    })
  );
  const hubCore = new THREE.Mesh(hubCoreGeo, hubCoreMat);
  hubCore.position.y = 0.04;
  hubGroup.add(hubCore);

  // Machined hairline crown bezel ring encircling the obsidian top face
  const crownRingGeo = regGeo(new THREE.TorusGeometry(0.955, 0.022, 16, 72));
  crownRingGeo.rotateX(Math.PI / 2);
  const crownRingMat = regMat(
    new THREE.MeshStandardMaterial({
      color: 0xe2e7f0,
      metalness: 0.96,
      roughness: 0.14,
      envMapIntensity: 1.6,
    })
  );
  const crownRing = new THREE.Mesh(crownRingGeo, crownRingMat);
  crownRing.position.y = 0.305;
  hubGroup.add(crownRing);

  // Inner concentric lathe detail ring
  const innerCrownGeo = regGeo(new THREE.TorusGeometry(0.46, 0.014, 12, 56));
  innerCrownGeo.rotateX(Math.PI / 2);
  const innerCrown = new THREE.Mesh(innerCrownGeo, crownRingMat);
  innerCrown.position.y = 0.326;
  hubGroup.add(innerCrown);

  // Center brushed-silver cap / pin
  const centerPinGeo = regGeo(new THREE.CylinderGeometry(0.14, 0.165, 0.06, 36));
  const centerPin = new THREE.Mesh(centerPinGeo, crownRingMat);
  centerPin.position.y = 0.345;
  hubGroup.add(centerPin);

  // Sculpted Brushed Silver Pointer locked to the front-bottom focal position (+Z)
  const pointerShape = new THREE.Shape();
  pointerShape.moveTo(0, 0.44);
  pointerShape.lineTo(0.135, -0.02);
  pointerShape.lineTo(0, -1.06); // Points straight down-front after rotateX(-PI/2) => wait check!
  pointerShape.lineTo(-0.135, -0.02);
  pointerShape.closePath();

  // Note: rotateX(-PI/2) maps (x, y, z) => (x, z, -y), so negative y goes to +Z (front focal segment)
  const pointerGeo = regGeo(
    new THREE.ExtrudeGeometry(pointerShape, {
      depth: 0.055,
      bevelEnabled: true,
      bevelThickness: 0.016,
      bevelSize: 0.014,
      bevelSegments: 3,
    })
  );
  pointerGeo.rotateX(-Math.PI / 2);

  const pointerMat = regMat(
    new THREE.MeshStandardMaterial({
      color: 0xeaf0f8,
      metalness: 0.96,
      roughness: 0.14,
      envMapIntensity: 1.65,
      emissive: COLOR_SILVER_GLOW.clone(),
      emissiveIntensity: 0.1,
    })
  );
  const pointerMesh = new THREE.Mesh(pointerGeo, pointerMat);
  pointerMesh.position.set(0, 0.335, 0.44);
  hubGroup.add(pointerMesh);

  // Tiny luminous jewel accent right at the pointer tip facing the selected day
  const pointerTipGeo = regGeo(new THREE.BoxGeometry(0.044, 0.036, 0.19));
  const pointerTipMat = regMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: COLOR_SILVER_GLOW.clone(),
      emissiveIntensity: 0.85,
      metalness: 0.35,
      roughness: 0.12,
    })
  );
  const pointerTip = new THREE.Mesh(pointerTipGeo, pointerTipMat);
  pointerTip.position.set(0, 0.404, 1.32);
  hubGroup.add(pointerTip);

  // ---------------------------------------------------------------------------
  // State & Raycasting
  // ---------------------------------------------------------------------------
  let selectedDay = 0;
  let hoveredDay = -1;
  let ringAngle = 0;
  let targetRingAngle = 0;
  let paused = false;
  let destroyed = false;
  let rafId = null;
  let lastTime = performance.now();
  let elapsed = 0;

  const raycaster = new THREE.Raycaster();
  const pointerNDC = new THREE.Vector2(-10, -10);
  let pointerDownX = 0;
  let pointerDownY = 0;
  let pointerInside = false;

  const resize = () => {
    if (destroyed) return;
    const rect = containerEl.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    if (width < 2 || height < 2) return;

    const aspect = width / height;
    camera.aspect = aspect;

    // Guarantee the entire tilted 2.84-radius bezel fits cleanly with breathing room
    const halfFovTan = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
    const distHorizontal = 3.34 / (halfFovTan * aspect);
    const distVertical = 6.9;
    const dist = Math.max(distVertical, distHorizontal);

    camera.position.set(0, 0.62, dist);
    camera.lookAt(0, -0.06, 0.12);
    camera.updateProjectionMatrix();

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    renderFrame();
  };

  function applySegmentProgressGeometry(seg, ratio) {
    const r = clamp01(ratio);
    if (r <= 0.004) {
      seg.progMesh.visible = false;
      seg.lastBuiltRatio = 0;
      return;
    }
    const endAngle = -HALF_TRACK_SPAN + TRACK_SPAN * r;
    updateProgressArcGeometry(seg.progGeo, {
      rInner: TRACK_INNER_R + 0.022,
      rOuter: TRACK_OUTER_R - 0.022,
      yBottom: TRACK_TOP_Y - 0.008,
      yTop: TRACK_TOP_Y + 0.028,
      startAngle: -HALF_TRACK_SPAN + 0.012,
      endAngle: Math.max(-HALF_TRACK_SPAN + 0.026, endAngle - 0.012),
      bevel: 0.012,
    });
    seg.progMesh.visible = true;
    seg.lastBuiltRatio = r;
  }

  function updateVisuals(dt, instant = false) {
    const rotBlend = instant ? 1 : 1 - Math.exp(-9.5 * dt);
    const liftBlend = instant ? 1 : 1 - Math.exp(-11.0 * dt);
    const ratioBlend = instant ? 1 : 1 - Math.exp(-7.5 * dt);
    const glowBlend = instant ? 1 : 1 - Math.exp(-10.0 * dt);

    ringAngle += (targetRingAngle - ringAngle) * rotBlend;
    ringGroup.rotation.y = ringAngle;

    const breathe = prefersReducedMotion ? 0 : Math.sin(elapsed * 2.1) * 0.035;

    for (let i = 0; i < DAY_COUNT; i++) {
      const seg = segments[i];
      const isSelected = i === selectedDay;
      const isHovered = i === hoveredDay;

      // Elevation (+0.12 on Y for active segment)
      const targetY = isSelected ? 0.12 : isHovered ? 0.038 : 0.0;
      seg.currentY += (targetY - seg.currentY) * liftBlend;
      seg.group.position.y = seg.currentY;

      // Mix states
      seg.activeMix += ((isSelected ? 1 : 0) - seg.activeMix) * glowBlend;
      seg.hoverMix += ((isHovered ? 1 : 0) - seg.hoverMix) * glowBlend;

      // Smooth progress arc sweep
      seg.displayedRatio += (seg.targetRatio - seg.displayedRatio) * ratioBlend;
      if (Math.abs(seg.displayedRatio - seg.targetRatio) < 0.0015) {
        seg.displayedRatio = seg.targetRatio;
      }
      if (Math.abs(seg.displayedRatio - seg.lastBuiltRatio) > 0.0025 || instant) {
        applySegmentProgressGeometry(seg, seg.displayedRatio);
      }

      const isComplete = seg.displayedRatio >= 0.996;
      const dayTint = isComplete
        ? COLOR_EMERALD
        : seg.accentColor || COLOR_BRUSHED_SILVER;
      const hasColorTint = isComplete || seg.accentColor !== null;

      // Progress bar tint & glow (emerald at 100%, subject accent when colored, brushed silver otherwise)
      seg.progMat.color.lerp(dayTint, glowBlend);
      seg.progMat.emissive.lerp(dayTint, glowBlend);
      seg.progMat.emissiveIntensity =
        (isComplete ? 0.9 : hasColorTint ? 0.78 : 0.68) +
        seg.activeMix * 0.34 +
        seg.hoverMix * 0.16;

      // Base titanium brightness + whisper of subject reflection on active/hover
      if (isSelected && hasColorTint) {
        _tempBaseEmissive.copy(dayTint).multiplyScalar(0.32);
      } else if (isHovered && !isSelected) {
        _tempBaseEmissive.copy(hasColorTint ? dayTint : COLOR_HOVER_SILVER).multiplyScalar(hasColorTint ? 0.38 : 1.0);
      } else {
        _tempBaseEmissive.copy(COLOR_OBSIDIAN_RIM);
      }
      seg.baseMat.emissive.lerp(_tempBaseEmissive, glowBlend);
      seg.baseMat.emissiveIntensity =
        seg.activeMix * (hasColorTint ? 0.42 : 0.16) +
        seg.hoverMix * (isSelected ? 0.1 : hasColorTint ? 0.34 : 0.22);

      // Luminous outer metallic rim & tick mark tinted smoothly to day accent
      seg.rimMat.emissive.lerp(dayTint, glowBlend);
      seg.rimMat.emissiveIntensity =
        (hasColorTint ? 0.22 : 0.04) +
        seg.activeMix * (0.76 + breathe) +
        seg.hoverMix * 0.36;

      seg.tickMat.emissive.lerp(dayTint, glowBlend);
      seg.tickMat.emissiveIntensity =
        (hasColorTint ? 0.18 : 0.04) +
        seg.activeMix * 0.66 +
        seg.hoverMix * 0.3;

      // Subtle under-glow beneath floating wedge
      seg.underglowMat.color.lerp(dayTint, glowBlend);
      seg.underglowMat.opacity =
        (hasColorTint ? 0.12 : 0.03) +
        seg.activeMix * (hasColorTint ? 0.28 + breathe * 0.5 : 0.14) +
        seg.hoverMix * 0.12;

      // Day label legibility boost when brought forward or hovered
      seg.labelMat.opacity = 0.58 + seg.activeMix * 0.42 + seg.hoverMix * 0.2;
    }

    // Smoothly lerp grazing rim light, subtle front lip gel & hub status jewel
    // toward the currently selected day's accent color (or emerald at 100%)
    const activeSeg = segments[selectedDay];
    const activeComplete = activeSeg.targetRatio >= 0.996;
    const activeHasTint = activeComplete || activeSeg.accentColor !== null;
    const jewelTarget = activeComplete
      ? COLOR_EMERALD
      : activeSeg.accentColor || COLOR_BRUSHED_SILVER;

    _tempRimTarget.copy(
      activeComplete
        ? COLOR_EMERALD
        : activeSeg.accentColor || COLOR_RIM_BASE
    );
    rimLight.color.lerp(_tempRimTarget, glowBlend);
    const targetRimIntensity = activeHasTint ? 1.24 + breathe * 0.6 : 0.95;
    rimLight.intensity += (targetRimIntensity - rimLight.intensity) * glowBlend;

    // Subtle 28% front lip studio gel so metallic bevels echo the selected subject
    _tempLipTarget.copy(COLOR_WHITE).lerp(_tempRimTarget, activeHasTint ? 0.28 : 0.0);
    lipFill.color.lerp(_tempLipTarget, glowBlend);

    pointerTipMat.color.lerp(jewelTarget, glowBlend);
    pointerTipMat.emissive.lerp(jewelTarget, glowBlend);
    pointerTipMat.emissiveIntensity = (activeHasTint ? 0.95 : 0.78) + breathe;
  }

  function renderFrame() {
    if (destroyed) return;
    renderer.render(scene, camera);
  }

  function tick(now) {
    if (destroyed || paused || prefersReducedMotion) {
      rafId = null;
      return;
    }
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) * 0.001));
    lastTime = now;
    elapsed += dt;

    updateVisuals(dt, false);
    renderFrame();
    rafId = requestAnimationFrame(tick);
  }

  function startLoop() {
    if (destroyed || paused || prefersReducedMotion || rafId !== null) return;
    lastTime = performance.now();
    rafId = requestAnimationFrame(tick);
  }

  function stopLoop() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function pickDayIndex(clientX, clientY) {
    const rect = canvasEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return -1;
    pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNDC, camera);
    const hits = raycaster.intersectObjects(hitTargets, false);
    if (!hits.length) return -1;
    const idx = hits[0].object?.userData?.dayIndex;
    return typeof idx === 'number' ? idx : -1;
  }

  const onPointerMove = (e) => {
    if (destroyed) return;
    pointerInside = true;
    const hit = pickDayIndex(e.clientX, e.clientY);
    if (hit !== hoveredDay) {
      hoveredDay = hit;
      canvasEl.style.cursor = hit >= 0 ? 'pointer' : '';
      if (prefersReducedMotion) {
        updateVisuals(0, true);
        renderFrame();
      }
    }
  };

  const onPointerLeave = () => {
    pointerInside = false;
    if (hoveredDay !== -1) {
      hoveredDay = -1;
      canvasEl.style.cursor = '';
      if (prefersReducedMotion) {
        updateVisuals(0, true);
        renderFrame();
      }
    }
  };

  const onPointerDown = (e) => {
    pointerDownX = e.clientX;
    pointerDownY = e.clientY;
  };

  const onPointerUp = (e) => {
    if (destroyed) return;
    const moveDist = Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY);
    if (moveDist > 8) return;
    const hit = pickDayIndex(e.clientX, e.clientY);
    if (hit >= 0) {
      if (typeof onSelectDay === 'function') {
        onSelectDay(hit);
      } else {
        setSelectedDay(hit);
      }
    }
  };

  const onMotionPrefChange = (e) => {
    prefersReducedMotion = Boolean(e.matches);
    if (prefersReducedMotion) {
      stopLoop();
      ringAngle = targetRingAngle;
      updateVisuals(0, true);
      renderFrame();
    } else if (!paused) {
      startLoop();
    }
  };

  const onContextLost = (e) => {
    e.preventDefault();
    stopLoop();
  };

  const onContextRestored = () => {
    if (!destroyed && !paused) {
      resize();
      if (prefersReducedMotion) {
        updateVisuals(0, true);
        renderFrame();
      } else {
        startLoop();
      }
    }
  };

  canvasEl.addEventListener('pointermove', onPointerMove, { passive: true });
  canvasEl.addEventListener('pointerleave', onPointerLeave, { passive: true });
  canvasEl.addEventListener('pointerdown', onPointerDown, { passive: true });
  canvasEl.addEventListener('pointerup', onPointerUp, { passive: true });
  canvasEl.addEventListener('webglcontextlost', onContextLost, false);
  canvasEl.addEventListener('webglcontextrestored', onContextRestored, false);

  if (reducedMotionQuery) {
    if (typeof reducedMotionQuery.addEventListener === 'function') {
      reducedMotionQuery.addEventListener('change', onMotionPrefChange);
    } else if (typeof reducedMotionQuery.addListener === 'function') {
      reducedMotionQuery.addListener(onMotionPrefChange);
    }
  }

  let resizeObserver = null;
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => resize());
    resizeObserver.observe(containerEl);
  }
  const onWindowResize = () => resize();
  window.addEventListener('resize', onWindowResize, { passive: true });

  // Public API
  function setSelectedDay(index0to6) {
    if (destroyed) return;
    const nextIdx = normalizeDayIndex(index0to6);
    selectedDay = nextIdx;
    const desired = -nextIdx * STEP_ANGLE;
    targetRingAngle = ringAngle + shortestAngleDelta(ringAngle, desired);

    if (prefersReducedMotion) {
      ringAngle = targetRingAngle;
      updateVisuals(0, true);
      renderFrame();
    } else if (!paused && rafId === null) {
      startLoop();
    }
  }

  function setWeekProgress(ratiosArray7) {
    if (destroyed || !Array.isArray(ratiosArray7)) return;
    for (let i = 0; i < DAY_COUNT; i++) {
      segments[i].targetRatio = clamp01(ratiosArray7[i] ?? 0);
    }
    if (prefersReducedMotion) {
      updateVisuals(0, true);
      renderFrame();
    }
  }

  function setWeekDayColors(hexArray7) {
    if (destroyed || !Array.isArray(hexArray7)) return;
    for (let i = 0; i < DAY_COUNT; i++) {
      segments[i].accentColor = parseAccentColor(hexArray7[i]);
    }
    if (prefersReducedMotion) {
      updateVisuals(0, true);
      renderFrame();
    }
  }

  function pause() {
    paused = true;
    stopLoop();
  }

  function resume() {
    if (destroyed) return;
    paused = false;
    resize();
    if (prefersReducedMotion) {
      ringAngle = targetRingAngle;
      updateVisuals(0, true);
      renderFrame();
    } else {
      startLoop();
    }
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    stopLoop();

    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }
    window.removeEventListener('resize', onWindowResize);
    canvasEl.removeEventListener('pointermove', onPointerMove);
    canvasEl.removeEventListener('pointerleave', onPointerLeave);
    canvasEl.removeEventListener('pointerdown', onPointerDown);
    canvasEl.removeEventListener('pointerup', onPointerUp);
    canvasEl.removeEventListener('webglcontextlost', onContextLost);
    canvasEl.removeEventListener('webglcontextrestored', onContextRestored);

    if (reducedMotionQuery) {
      if (typeof reducedMotionQuery.removeEventListener === 'function') {
        reducedMotionQuery.removeEventListener('change', onMotionPrefChange);
      } else if (typeof reducedMotionQuery.removeListener === 'function') {
        reducedMotionQuery.removeListener(onMotionPrefChange);
      }
    }

    canvasEl.style.cursor = '';
    if (pointerInside) {
      hoveredDay = -1;
      pointerInside = false;
    }

    scene.environment = null;
    envRT.dispose();

    for (const geo of geometries) geo.dispose();
    for (const mat of materials) mat.dispose();
    for (const tex of textures) tex.dispose();
    geometries.length = 0;
    materials.length = 0;
    textures.length = 0;

    renderer.dispose();
  }

  // Initial sizing & crisp first frame
  resize();
  updateVisuals(0, true);
  renderFrame();
  if (!prefersReducedMotion) {
    startLoop();
  }

  return {
    setSelectedDay,
    setWeekProgress,
    setWeekDayColors,
    pause,
    resume,
    destroy,
  };
}
