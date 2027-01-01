import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

const DEEP_CARBON = 0x050507;
const PLATINUM_SILVER = '#e4e7ee';
const FRESNEL_SILVER = '#e8ecf4';
const TITANIUM_BASE = '#c8cdd6';
const ALUMINUM_BEZEL = '#cfd4dd';
const BLADE_COUNT = 9;
const DAY_COUNT = 7;
const ACTIVE_BLADE_EXTEND = 0.55;

// Beat canonical progress hints (used only if setChapter is called before setProgress)
const BEAT_PROGRESS = [0.0, 0.42, 0.68, 0.96];

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function createNoopController() {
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

/**
 * Computes responsive horizontal stage offset so the Chrono-Codex stays cleanly
 * inside the open side of the viewport on both ultrawide and narrow laptops.
 */
function getStageXScale(width, height) {
  const aspect = width / Math.max(1, height);
  if (width < 900) return 0.35;
  if (aspect < 1.38) return 0.72;
  if (aspect < 1.55) return 0.88;
  return 1.0;
}

/**
 * High-contrast curved studio softbox PMREM environment.
 * Gives brushed titanium and smoked glass crisp liquid-silver specular streaks.
 */
function createStudioEnvTexture(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x040507);

  const disposables = [];
  const trackGeo = (g) => {
    disposables.push(g);
    return g;
  };
  const trackMat = (m) => {
    disposables.push(m);
    return m;
  };

  // Studio enclosure shell: cool graphite top fading to near-black floor absorber
  const domeGeo = trackGeo(new THREE.SphereGeometry(18, 32, 20));
  const domeMat = trackMat(
    new THREE.MeshBasicMaterial({ color: 0x07080b, side: THREE.BackSide })
  );
  envScene.add(new THREE.Mesh(domeGeo, domeMat));

  // Deep dark floor absorber underneath to carve dramatic metallic contrast
  const floorGeo = trackGeo(new THREE.CircleGeometry(18, 48));
  const floorMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x020203 }));
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -7.5;
  envScene.add(floor);

  const makeStrip = (w, h, r, g, b, px, py, pz, lx = 0, ly = 0, lz = 0) => {
    const geo = trackGeo(new THREE.PlaneGeometry(w, h));
    const mat = trackMat(
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(r, g, b),
        side: THREE.DoubleSide,
      })
    );
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(px, py, pz);
    mesh.lookAt(lx, ly, lz);
    envScene.add(mesh);
    return mesh;
  };

  // Curved overhead elongated softbox strip (signature liquid-silver top highlight)
  const arcGeo = trackGeo(
    new THREE.CylinderGeometry(11.5, 11.5, 2.4, 48, 1, true, -Math.PI * 0.42, Math.PI * 0.84)
  );
  const arcMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.9, 3.05, 3.35),
      side: THREE.BackSide,
    })
  );
  const overheadArc = new THREE.Mesh(arcGeo, arcMat);
  overheadArc.rotation.z = Math.PI * 0.5;
  overheadArc.rotation.y = Math.PI * 0.08;
  overheadArc.position.set(0, 1.2, 0.5);
  envScene.add(overheadArc);

  // Secondary softer overhead halo flanking the bright strip
  const haloGeo = trackGeo(new THREE.PlaneGeometry(18, 4.6));
  const haloMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.55, 0.59, 0.68),
      side: THREE.DoubleSide,
    })
  );
  const halo = new THREE.Mesh(haloGeo, haloMat);
  halo.position.set(0, 10.2, 2.0);
  halo.lookAt(0, 0, 0);
  envScene.add(halo);

  // Cool silver front-right key strip
  makeStrip(4.2, 12.0, 2.35, 2.42, 2.58, 9.5, 3.2, 7.2);

  // Crisp left grazing rim strip
  makeStrip(1.8, 13.0, 2.05, 2.18, 2.4, -10.5, 1.6, 2.8);

  // Narrow rear-top razor rim strip
  makeStrip(14.0, 1.15, 2.6, 2.75, 3.05, 0.0, 6.2, -9.8);

  // Subtle rear-left silver kicker
  makeStrip(2.8, 9.0, 1.15, 1.22, 1.38, -7.2, -2.5, -8.2);

  // Gentle cool fill card so dark chamfers retain depth
  makeStrip(9.0, 5.5, 0.34, 0.37, 0.44, -8.5, -1.2, 6.5);

  // Subtle lower bounce strip for underside bevel readability
  makeStrip(12.0, 2.2, 0.28, 0.31, 0.36, 0.8, -6.2, 5.6);

  const renderTarget = pmrem.fromScene(envScene, 0.025);

  for (let i = 0; i < disposables.length; i++) {
    disposables[i].dispose();
  }
  pmrem.dispose();

  return renderTarget;
}

/**
 * Generates procedural horizontal brushed-titanium normal & roughness maps
 * on offscreen canvases so metal surfaces read as machined hardware.
 */
function createBrushedTitaniumTextures(maxAnisotropy) {
  const size = 512;
  const heightField = new Float32Array(size * size);

  // Deterministic pseudo-random generator for stable grain pattern
  let seed = 133791;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Base subtle row bands mimicking lathe/mill feed lines
  for (let y = 0; y < size; y++) {
    const rowWave =
      Math.sin((y / size) * Math.PI * 2 * 11) * 0.09 +
      Math.sin((y / size) * Math.PI * 2 * 37) * 0.05 +
      (rand() - 0.5) * 0.12;
    const rowOffset = y * size;
    for (let x = 0; x < size; x++) {
      heightField[rowOffset + x] = 0.5 + rowWave;
    }
  }

  // Fine elongated horizontal brushed streaks (wrapping seamlessly across edges)
  const streakCount = 4600;
  for (let i = 0; i < streakCount; i++) {
    const y = Math.floor(rand() * size);
    const startX = Math.floor(rand() * size);
    const len = 36 + Math.floor(rand() * 210);
    const amp = (rand() - 0.5) * 0.34;
    const rowOffset = y * size;
    for (let k = 0; k < len; k++) {
      const fade = Math.sin((k / len) * Math.PI);
      const x = (startX + k) % size;
      heightField[rowOffset + x] += amp * fade;
    }
  }

  // Roughness canvas (values 188..255 so base roughness 0.22 stays machined ~0.16..0.22)
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const roughCtx = roughCanvas.getContext('2d');
  const roughImg = roughCtx.createImageData(size, size);

  // Normal canvas derived from finite differences of height field
  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = size;
  normalCanvas.height = size;
  const normalCtx = normalCanvas.getContext('2d');
  const normalImg = normalCtx.createImageData(size, size);

  const normalStrength = 1.65;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const idx = y * size + x;
      const h = clamp(heightField[idx], 0, 1);

      const roughByte = Math.round(lerp(186, 255, 1.0 - h * 0.72));
      const p = idx * 4;
      roughImg.data[p] = roughByte;
      roughImg.data[p + 1] = roughByte;
      roughImg.data[p + 2] = roughByte;
      roughImg.data[p + 3] = 255;

      const dX = (heightField[y * size + xp] - heightField[y * size + xm]) * normalStrength;
      const dY = (heightField[yp * size + x] - heightField[ym * size + x]) * normalStrength;
      const invLen = 1 / Math.sqrt(dX * dX + dY * dY + 1);
      normalImg.data[p] = Math.round((-dX * invLen * 0.5 + 0.5) * 255);
      normalImg.data[p + 1] = Math.round((-dY * invLen * 0.5 + 0.5) * 255);
      normalImg.data[p + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      normalImg.data[p + 3] = 255;
    }
  }

  roughCtx.putImageData(roughImg, 0, 0);
  normalCtx.putImageData(normalImg, 0, 0);

  const aniso = Math.min(8, maxAnisotropy || 1);

  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(1.4, 1.4);
  normalMap.anisotropy = aniso;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(1.4, 1.4);
  roughnessMap.anisotropy = aniso;

  // Separate repeat for circumferential bezel ring
  const bezelNormalMap = new THREE.CanvasTexture(normalCanvas);
  bezelNormalMap.wrapS = THREE.RepeatWrapping;
  bezelNormalMap.wrapT = THREE.RepeatWrapping;
  bezelNormalMap.repeat.set(6, 1.2);
  bezelNormalMap.anisotropy = aniso;

  const bezelRoughnessMap = new THREE.CanvasTexture(roughCanvas);
  bezelRoughnessMap.wrapS = THREE.RepeatWrapping;
  bezelRoughnessMap.wrapT = THREE.RepeatWrapping;
  bezelRoughnessMap.repeat.set(6, 1.2);
  bezelRoughnessMap.anisotropy = aniso;

  return { normalMap, roughnessMap, bezelNormalMap, bezelRoughnessMap };
}

/**
 * Generates a micro-engraved 01..09 label decal texture for each machined blade.
 */
function createBladeLabelTexture(index) {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, w, h);

  const num = String(index + 1).padStart(2, '0');

  // Subtle recessed engraving shadow
  ctx.font = '600 58px "JetBrains Mono", "SF Mono", "Consolas", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(10, 12, 16, 0.72)';
  ctx.fillText(num, w * 0.56, h * 0.52 + 2);

  // Crisp platinum engraved numeral
  ctx.fillStyle = 'rgba(232, 237, 245, 0.90)';
  ctx.fillText(num, w * 0.56, h * 0.52);

  // Precision hairline rule and index tick
  ctx.strokeStyle = 'rgba(220, 226, 236, 0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(22, h * 0.52);
  ctx.lineTo(66, h * 0.52);
  ctx.stroke();

  ctx.fillStyle = 'rgba(228, 232, 240, 0.78)';
  ctx.fillRect(22, h * 0.52 - 12, 3, 24);

  // Corner registration ticks
  ctx.fillStyle = 'rgba(210, 216, 226, 0.34)';
  ctx.fillRect(w - 30, 18, 12, 2);
  ctx.fillRect(w - 20, 18, 2, 12);
  ctx.fillRect(w - 30, h - 20, 12, 2);
  ctx.fillRect(w - 20, h - 30, 2, 12);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Soft radial sprite texture for minimal cool-silver atmospheric dust motes.
 */
function createDustSpriteTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(236, 240, 248, 0.95)');
  grad.addColorStop(0.35, 'rgba(205, 212, 224, 0.48)');
  grad.addColorStop(1, 'rgba(205, 212, 224, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds a precision chamfered blade frame geometry with a recessed window hole
 * so the smoked optical glass sits genuinely inside the machined titanium housing.
 */
function createBladeGeometries() {
  // Blade extends along +X from x = 0.0 (inner hinge root) to x = 0.94 (outer nose)
  const frameShape = new THREE.Shape();
  frameShape.moveTo(0.0, -0.105);
  frameShape.lineTo(0.14, -0.135);
  frameShape.lineTo(0.82, -0.255);
  frameShape.quadraticCurveTo(0.94, -0.268, 0.945, -0.145);
  frameShape.lineTo(0.945, 0.145);
  frameShape.quadraticCurveTo(0.94, 0.268, 0.82, 0.255);
  frameShape.lineTo(0.14, 0.135);
  frameShape.lineTo(0.0, 0.105);
  frameShape.closePath();

  // Window cutout for smoked optical glass inlay
  const hole = new THREE.Path();
  hole.moveTo(0.17, -0.072);
  hole.lineTo(0.79, -0.185);
  hole.quadraticCurveTo(0.845, -0.192, 0.848, -0.125);
  hole.lineTo(0.848, 0.125);
  hole.quadraticCurveTo(0.845, 0.192, 0.79, 0.185);
  hole.lineTo(0.17, 0.072);
  hole.quadraticCurveTo(0.13, 0.064, 0.13, 0.0);
  hole.quadraticCurveTo(0.13, -0.064, 0.17, -0.072);
  hole.closePath();
  frameShape.holes.push(hole);

  const frameGeo = new THREE.ExtrudeGeometry(frameShape, {
    depth: 0.076,
    bevelEnabled: true,
    bevelThickness: 0.022,
    bevelSize: 0.018,
    bevelSegments: 4,
    curveSegments: 12,
  });
  frameGeo.translate(0, 0, -0.038);

  // Matching smoked glass inlay sitting inside the titanium window
  const glassShape = new THREE.Shape();
  glassShape.moveTo(0.172, -0.070);
  glassShape.lineTo(0.788, -0.182);
  glassShape.quadraticCurveTo(0.842, -0.189, 0.845, -0.123);
  glassShape.lineTo(0.845, 0.123);
  glassShape.quadraticCurveTo(0.842, 0.189, 0.788, 0.182);
  glassShape.lineTo(0.172, 0.070);
  glassShape.quadraticCurveTo(0.134, 0.062, 0.134, 0.0);
  glassShape.quadraticCurveTo(0.134, -0.062, 0.172, -0.070);
  glassShape.closePath();

  const glassGeo = new THREE.ExtrudeGeometry(glassShape, {
    depth: 0.064,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.005,
    bevelSegments: 2,
    curveSegments: 10,
  });
  glassGeo.translate(0, 0, -0.032);

  // Slim luminous outer edge accent strip hugging the machined blade nose
  const edgeGeo = new THREE.BoxGeometry(0.024, 0.34, 0.056);
  const sideRailGeo = new THREE.BoxGeometry(0.62, 0.016, 0.026);
  const pinGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.128, 16);
  pinGeo.rotateX(Math.PI / 2);

  const labelGeo = new THREE.PlaneGeometry(0.46, 0.23);

  return { frameGeo, glassGeo, edgeGeo, sideRailGeo, pinGeo, labelGeo };
}

/**
 * Evaluates the continuous 4-beat Apple Pro storytelling choreography from p ∈ [0, 1].
 * - Beat 0 (0.00–0.22): Monumental Hero on right (x: +1.45)
 * - Beat 1 (0.22–0.55): 9-Subject Exploded Inspection on left (x: -1.45)
 * - Beat 2 (0.55–0.82): 7-Day Mechanical Cadence Bezel dial on left (x: -1.35)
 * - Beat 3 (0.82–1.00): Closing Manifesto centered emblem (x: 0.0, z: 8.6)
 */
function sampleChoreography(p) {
  const s = clamp(p, 0, 1);

  // Smooth transition weights between the 4 beats
  const w01 = smoothstep(0.16, 0.33, s); // Hero -> Exploded Inspection
  const w12 = smoothstep(0.49, 0.63, s); // Exploded -> 7-Day Bezel Dial
  const w23 = smoothstep(0.77, 0.92, s); // 7-Day Dial -> Closing Manifesto

  // Group X: +1.45 -> -1.45 -> -1.35 -> 0.0
  let groupX = lerp(1.45, -1.45, w01);
  groupX = lerp(groupX, -1.35, w12);
  groupX = lerp(groupX, 0.0, w23);

  // Group Y subtle vertical breathing across beats
  let groupY = lerp(0.02, 0.04, w01);
  groupY = lerp(groupY, -0.02, w12);
  groupY = lerp(groupY, 0.06, w23);

  // Camera dolly Z: 7.2 -> 6.5 -> 6.9 -> 8.6
  let camZ = lerp(7.2, 6.5, w01);
  camZ = lerp(camZ, 6.9, w12);
  camZ = lerp(camZ, 8.6, w23);

  // Overall rig scale keeping exploded blades & dial comfortably inside frame
  let rigScale = lerp(1.0, 0.80, w01);
  rigScale = lerp(rigScale, 0.88, w12);
  rigScale = lerp(rigScale, 1.0, w23);

  // Heroic 3/4 tilt
  let tiltX = lerp(0.30, 0.14, w01);
  tiltX = lerp(tiltX, -0.34, w12);
  tiltX = lerp(tiltX, 0.22, w23);

  let tiltY = lerp(-0.46, 0.22, w01);
  tiltY = lerp(tiltY, 0.56, w12);
  tiltY = lerp(tiltY, -0.28, w23);

  let tiltZ = lerp(0.12, 0.0, w01);
  tiltZ = lerp(tiltZ, -0.08, w12);
  tiltZ = lerp(tiltZ, 0.04, w23);

  // Explode factor: 0 (Beat 0) -> 1 (Beat 1) -> 0.08 (Beat 2) -> 0 (Beat 3)
  let explodeFactor = lerp(0.0, 1.0, w01);
  explodeFactor = lerp(explodeFactor, 0.06, w12);
  explodeFactor = lerp(explodeFactor, 0.0, w23);

  // Blade shingle pitch flattens slightly during inspection for clean 01..09 reading
  let bladePitch = lerp(0.34, 0.10, w01);
  bladePitch = lerp(bladePitch, 0.44, w12);
  bladePitch = lerp(bladePitch, 0.30, w23);

  // 7-Day Cadence Bezel expands & pitches into a dramatic horological dial in Beat 2
  let bezelScale = lerp(1.0, 1.15, w01);
  bezelScale = lerp(bezelScale, 1.24, w12);
  bezelScale = lerp(bezelScale, 1.02, w23);

  let bezelPitchX = lerp(0.0, -0.06, w01);
  bezelPitchX = lerp(bezelPitchX, -0.44, w12);
  bezelPitchX = lerp(bezelPitchX, 0.0, w23);

  let bezelPitchY = lerp(0.0, 0.0, w01);
  bezelPitchY = lerp(bezelPitchY, 0.28, w12);
  bezelPitchY = lerp(bezelPitchY, 0.0, w23);

  // Beat 2 emphasis factor for 7-day index bar illumination
  const dialFocus = w12 * (1 - w23);

  // Rotation pace slows elegantly during inspection & dial beats
  let spinSpeed = lerp(0.18, 0.045, w01);
  spinSpeed = lerp(spinSpeed, 0.08, w12);
  spinSpeed = lerp(spinSpeed, 0.14, w23);

  return {
    groupX,
    groupY,
    camZ,
    rigScale,
    tiltX,
    tiltY,
    tiltZ,
    explodeFactor,
    bladePitch,
    bezelScale,
    bezelPitchX,
    bezelPitchY,
    dialFocus,
    spinSpeed,
  };
}

export function initHeroScene(canvas) {
  if (!canvas) return null;

  const prefersReduced =
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isSmallScreen = typeof window !== 'undefined' && window.innerWidth < 768;

  if (prefersReduced || isSmallScreen) {
    canvas.style.display = 'none';
    return createNoopController();
  }

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
  } catch {
    canvas.style.display = 'none';
    return createNoopController();
  }

  const getDpr = () => Math.min(window.devicePixelRatio || 1, 2);
  const initW = window.innerWidth;
  const initH = window.innerHeight;

  renderer.setPixelRatio(getDpr());
  renderer.setSize(initW, initH);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(DEEP_CARBON);

  const camera = new THREE.PerspectiveCamera(38, initW / Math.max(1, initH), 0.1, 100);
  camera.position.set(0, 0, 7.2);

  // Studio PMREM softbox environment
  const envRT = createStudioEnvTexture(renderer);
  scene.environment = envRT.texture;

  // Post-processing composer (with clean fallback to direct render)
  let composer = null;
  let renderPass = null;
  let bloomPass = null;
  let outputPass = null;
  try {
    composer = new EffectComposer(renderer);
    composer.setPixelRatio(getDpr());
    composer.setSize(initW, initH);
    renderPass = new RenderPass(scene, camera);
    bloomPass = new UnrealBloomPass(
      new THREE.Vector2(initW, initH),
      0.26, // subtle bloom strength
      0.42, // refined radius
      0.86  // high threshold: only bright specular titanium & active edge bloom
    );
    outputPass = new OutputPass();
    composer.addPass(renderPass);
    composer.addPass(bloomPass);
    composer.addPass(outputPass);
  } catch {
    composer = null;
  }

  // Procedural brushed titanium textures
  const textures = createBrushedTitaniumTextures(renderer.capabilities.getMaxAnisotropy());
  const dustTex = createDustSpriteTexture();

  // Studio lighting rig matching Apple Pro silver-on-carbon photography
  const ambient = new THREE.AmbientLight(0x1f232c, 0.72);
  scene.add(ambient);

  const keyLight = new THREE.DirectionalLight(0xf6f8fc, 2.75);
  keyLight.position.set(5.2, 5.8, 6.4);
  scene.add(keyLight);

  const coolFill = new THREE.DirectionalLight(0x9ea8ba, 1.05);
  coolFill.position.set(-5.8, 1.8, 4.2);
  scene.add(coolFill);

  const topRim = new THREE.DirectionalLight(0xffffff, 1.55);
  topRim.position.set(0.5, 7.5, -4.5);
  scene.add(topRim);

  // Grazing rim point light that softly lerps toward active subject color
  const grazingRim = new THREE.PointLight(new THREE.Color(PLATINUM_SILVER), 20, 22, 1.35);
  grazingRim.position.set(-3.8, -1.6, 4.2);
  scene.add(grazingRim);

  const counterRim = new THREE.PointLight(new THREE.Color(PLATINUM_SILVER), 12, 18, 1.5);
  counterRim.position.set(3.6, 2.6, -2.2);
  scene.add(counterRim);

  // Master sculpture rig
  const masterRig = new THREE.Group();
  scene.add(masterRig);

  const tiltGroup = new THREE.Group();
  masterRig.add(tiltGroup);

  const codexSpinGroup = new THREE.Group();
  tiltGroup.add(codexSpinGroup);

  // ===== SHARED MATERIALS =====
  const titaniumMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(TITANIUM_BASE),
    metalness: 0.92,
    roughness: 0.22,
    normalMap: textures.normalMap,
    normalScale: new THREE.Vector2(0.28, 0.42),
    roughnessMap: textures.roughnessMap,
    envMapIntensity: 1.55,
    clearcoat: 0.22,
    clearcoatRoughness: 0.24,
  });

  const bezelTitaniumMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(ALUMINUM_BEZEL),
    metalness: 0.90,
    roughness: 0.24,
    normalMap: textures.bezelNormalMap,
    normalScale: new THREE.Vector2(0.26, 0.36),
    roughnessMap: textures.bezelRoughnessMap,
    envMapIntensity: 1.48,
  });

  const darkGraphiteMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#12141a'),
    metalness: 0.84,
    roughness: 0.28,
    envMapIntensity: 1.15,
  });

  const obsidianCoreMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#0c0e13'),
    metalness: 0.86,
    roughness: 0.14,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.85,
  });

  const smokedGlassMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#181c26'),
    transmission: 0.55,
    ior: 1.45,
    roughness: 0.12,
    thickness: 0.24,
    metalness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.55,
    transparent: true,
    opacity: 0.92,
  });

  const fastenerMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#dfe4ed'),
    metalness: 0.95,
    roughness: 0.18,
    envMapIntensity: 1.6,
  });

  // ===== 1. INNER OPTICAL CORE =====
  const coreGroup = new THREE.Group();
  codexSpinGroup.add(coreGroup);

  // Lathed dark obsidian optical spindle (oriented along Z axis of Chrono-Codex)
  const spindlePts = [
    new THREE.Vector2(0.002, -0.44),
    new THREE.Vector2(0.18, -0.44),
    new THREE.Vector2(0.32, -0.37),
    new THREE.Vector2(0.46, -0.24),
    new THREE.Vector2(0.54, -0.11),
    new THREE.Vector2(0.54, 0.11),
    new THREE.Vector2(0.46, 0.24),
    new THREE.Vector2(0.32, 0.37),
    new THREE.Vector2(0.18, 0.44),
    new THREE.Vector2(0.002, 0.44),
  ];
  const coreSpindleGeo = new THREE.LatheGeometry(spindlePts, 64);
  coreSpindleGeo.rotateX(Math.PI / 2);
  const coreSpindle = new THREE.Mesh(coreSpindleGeo, obsidianCoreMat);
  coreGroup.add(coreSpindle);

  // Frosted-silver precision waist collar with subtle chamfered profile
  const collarPts = [
    new THREE.Vector2(0.51, -0.14),
    new THREE.Vector2(0.60, -0.12),
    new THREE.Vector2(0.62, -0.07),
    new THREE.Vector2(0.62, 0.07),
    new THREE.Vector2(0.60, 0.12),
    new THREE.Vector2(0.51, 0.14),
    new THREE.Vector2(0.51, -0.14),
  ];
  const collarGeo = new THREE.LatheGeometry(collarPts, 72);
  collarGeo.rotateX(Math.PI / 2);
  const coreCollar = new THREE.Mesh(collarGeo, titaniumMat);
  coreGroup.add(coreCollar);

  // Central machined optical lens bezel cap (front & back)
  const capRingGeo = new THREE.TorusGeometry(0.28, 0.022, 16, 64);
  const capFront = new THREE.Mesh(capRingGeo, bezelTitaniumMat);
  capFront.position.z = 0.36;
  coreGroup.add(capFront);
  const capBack = new THREE.Mesh(capRingGeo, bezelTitaniumMat);
  capBack.position.z = -0.36;
  coreGroup.add(capBack);

  // Subtle recessed inner silver ring for depth through Fresnel shell
  const innerIrisGeo = new THREE.TorusGeometry(0.41, 0.012, 12, 64);
  const innerIrisMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(PLATINUM_SILVER),
    emissive: new THREE.Color(PLATINUM_SILVER),
    emissiveIntensity: 0.35,
    metalness: 0.9,
    roughness: 0.2,
  });
  const innerIrisFront = new THREE.Mesh(innerIrisGeo, innerIrisMat);
  innerIrisFront.position.z = 0.24;
  coreGroup.add(innerIrisFront);
  const innerIrisBack = new THREE.Mesh(innerIrisGeo, innerIrisMat);
  innerIrisBack.position.z = -0.24;
  coreGroup.add(innerIrisBack);

  // Custom GLSL Fresnel rim glow shell around the obsidian optical core
  const fresnelPts = spindlePts.map((pt) => new THREE.Vector2(pt.x * 1.075, pt.y * 1.075));
  const fresnelGeo = new THREE.LatheGeometry(fresnelPts, 64);
  fresnelGeo.rotateX(Math.PI / 2);

  const fresnelUniforms = {
    uBaseColor: { value: new THREE.Color(FRESNEL_SILVER) },
    uTintColor: { value: new THREE.Color(FRESNEL_SILVER) },
    uTintMix: { value: 0.0 },
    uPower: { value: 2.85 },
    uIntensity: { value: 0.92 },
    uTime: { value: 0.0 },
  };

  const fresnelMat = new THREE.ShaderMaterial({
    uniforms: fresnelUniforms,
    vertexShader: /* glsl */ `
      varying vec3 vNormalWorld;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;

      void main() {
        vLocalPos = position;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uBaseColor;
      uniform vec3 uTintColor;
      uniform float uTintMix;
      uniform float uPower;
      uniform float uIntensity;
      uniform float uTime;

      varying vec3 vNormalWorld;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;

      void main() {
        vec3 N = normalize(vNormalWorld);
        vec3 V = normalize(vViewDir);
        float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
        float fresnel = pow(1.0 - ndotv, uPower);

        // Subtle optical lathe shimmer across radial rings
        float sheen = 0.88 + 0.12 * sin(vLocalPos.z * 26.0 - uTime * 0.9);
        vec3 col = mix(uBaseColor, uTintColor, uTintMix);
        float alpha = clamp(fresnel * uIntensity * sheen, 0.0, 0.92);

        gl_FragColor = vec4(col * (0.95 + fresnel * 0.65), alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
  });
  const fresnelShell = new THREE.Mesh(fresnelGeo, fresnelMat);
  coreGroup.add(fresnelShell);

  // ===== 2. NINE MACHINED SUBJECT BLADES (40° apart) =====
  const bladeGeos = createBladeGeometries();
  const bladeEntries = [];
  const labelTextures = [];
  const labelMaterials = [];
  const edgeMaterials = [];

  for (let i = 0; i < BLADE_COUNT; i++) {
    // Blade 0 starts at 12 o'clock (+π/2) progressing clockwise
    const angle = Math.PI / 2 - (i / BLADE_COUNT) * Math.PI * 2;
    const radialPivot = new THREE.Group();
    radialPivot.rotation.z = angle;
    codexSpinGroup.add(radialPivot);

    const bladeSlide = new THREE.Group();
    bladeSlide.position.set(0.62, 0, 0);
    radialPivot.add(bladeSlide);

    const bladeBody = new THREE.Group();
    // Slight helical shingle pitch so overlapping blades catch sequential highlights
    bladeBody.rotation.x = 0.32;
    bladeSlide.add(bladeBody);

    const frameMesh = new THREE.Mesh(bladeGeos.frameGeo, titaniumMat);
    bladeBody.add(frameMesh);

    const glassMesh = new THREE.Mesh(bladeGeos.glassGeo, smokedGlassMat);
    bladeBody.add(glassMesh);

    // Micro-engraved 01..09 label on both front and back faces
    const labelTex = createBladeLabelTexture(i);
    labelTextures.push(labelTex);
    const labelMat = new THREE.MeshBasicMaterial({
      map: labelTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.92,
    });
    labelMaterials.push(labelMat);

    const frontLabel = new THREE.Mesh(bladeGeos.labelGeo, labelMat);
    frontLabel.position.set(0.50, 0.0, 0.044);
    bladeBody.add(frontLabel);

    const backLabel = new THREE.Mesh(bladeGeos.labelGeo, labelMat);
    backLabel.position.set(0.50, 0.0, -0.044);
    backLabel.rotation.y = Math.PI;
    bladeBody.add(backLabel);

    // Slim luminous outer edge accent strip (platinum silver at rest; subject color when active)
    const edgeMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(PLATINUM_SILVER),
      emissive: new THREE.Color(PLATINUM_SILVER),
      emissiveIntensity: 0.42,
      metalness: 0.72,
      roughness: 0.16,
    });
    edgeMaterials.push(edgeMat);

    const outerStrip = new THREE.Mesh(bladeGeos.edgeGeo, edgeMat);
    outerStrip.position.set(0.966, 0, 0);
    bladeBody.add(outerStrip);

    // Subtle thin side edge catch strips flanking the blade chamfer rim
    const upperRail = new THREE.Mesh(bladeGeos.sideRailGeo, edgeMat);
    upperRail.position.set(0.48, 0.212, 0.0);
    upperRail.rotation.z = 0.1746;
    bladeBody.add(upperRail);

    const lowerRail = new THREE.Mesh(bladeGeos.sideRailGeo, edgeMat);
    lowerRail.position.set(0.48, -0.212, 0.0);
    lowerRail.rotation.z = -0.1746;
    bladeBody.add(lowerRail);

    // Machined root fastener pins visible during exploded inspection
    const pinA = new THREE.Mesh(bladeGeos.pinGeo, fastenerMat);
    pinA.position.set(0.068, 0.046, 0);
    bladeBody.add(pinA);
    const pinB = new THREE.Mesh(bladeGeos.pinGeo, fastenerMat);
    pinB.position.set(0.068, -0.046, 0);
    bladeBody.add(pinB);

    bladeEntries.push({
      index: i,
      radialPivot,
      bladeSlide,
      bladeBody,
      edgeMat,
      labelMat,
      currentSlide: 0,
      currentActive: 0,
      currentColor: new THREE.Color(PLATINUM_SILVER),
      targetColor: new THREE.Color(PLATINUM_SILVER),
    });
  }

  // ===== 3. 7-DAY MECHANICAL CADENCE BEZEL (T2–CN) =====
  const bezelTiltGroup = new THREE.Group();
  tiltGroup.add(bezelTiltGroup);

  const bezelSpinGroup = new THREE.Group();
  bezelTiltGroup.add(bezelSpinGroup);

  // Main chamfered brushed-aluminum bezel cross-section
  const bezelPts = [
    new THREE.Vector2(1.66, -0.095),
    new THREE.Vector2(1.70, -0.125),
    new THREE.Vector2(1.86, -0.125),
    new THREE.Vector2(1.90, -0.085),
    new THREE.Vector2(1.90, 0.085),
    new THREE.Vector2(1.86, 0.125),
    new THREE.Vector2(1.72, 0.125),
    new THREE.Vector2(1.66, 0.075),
    new THREE.Vector2(1.66, -0.095),
  ];
  const bezelGeo = new THREE.LatheGeometry(bezelPts, 128);
  bezelGeo.rotateX(Math.PI / 2);
  const bezelMesh = new THREE.Mesh(bezelGeo, bezelTitaniumMat);
  bezelSpinGroup.add(bezelMesh);

  // Recessed dark graphite track ring behind the day index markers
  const trackGeo = new THREE.RingGeometry(1.675, 1.845, 96);
  const trackFront = new THREE.Mesh(trackGeo, darkGraphiteMat);
  trackFront.position.z = 0.127;
  bezelSpinGroup.add(trackFront);
  const trackBack = new THREE.Mesh(trackGeo, darkGraphiteMat);
  trackBack.position.z = -0.127;
  trackBack.rotation.y = Math.PI;
  bezelSpinGroup.add(trackBack);

  // Ultra-crisp concentric specular hairline trim rings
  const trimRingGeo = new THREE.TorusGeometry(1.88, 0.008, 12, 128);
  const trimRingMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#eff3fa'),
    metalness: 0.96,
    roughness: 0.12,
    envMapIntensity: 1.8,
  });
  const trimFront = new THREE.Mesh(trimRingGeo, trimRingMat);
  trimFront.position.z = 0.105;
  bezelSpinGroup.add(trimFront);
  const trimBack = new THREE.Mesh(trimRingGeo, trimRingMat);
  trimBack.position.z = -0.105;
  bezelSpinGroup.add(trimBack);

  // 7 precision-spaced day index bars (T2–CN)
  const dayBarGeo = new THREE.BoxGeometry(0.16, 0.036, 0.028);
  const dayCapGeo = new THREE.BoxGeometry(0.12, 0.012, 0.014);
  const dayBars = [];
  const dayCapMaterials = [];

  for (let d = 0; d < DAY_COUNT; d++) {
    const a = Math.PI / 2 - (d / DAY_COUNT) * Math.PI * 2;
    const holder = new THREE.Group();
    holder.rotation.z = a;

    const barFront = new THREE.Mesh(dayBarGeo, fastenerMat);
    barFront.position.set(1.76, 0, 0.14);
    holder.add(barFront);

    const capMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(PLATINUM_SILVER),
      emissive: new THREE.Color(PLATINUM_SILVER),
      emissiveIntensity: 0.35,
      metalness: 0.65,
      roughness: 0.18,
    });
    dayCapMaterials.push(capMat);

    const capFront = new THREE.Mesh(dayCapGeo, capMat);
    capFront.position.set(1.76, 0, 0.156);
    holder.add(capFront);

    const barBack = new THREE.Mesh(dayBarGeo, fastenerMat);
    barBack.position.set(1.76, 0, -0.14);
    holder.add(barBack);

    bezelSpinGroup.add(holder);
    dayBars.push({ holder, capMat, dayIndex: d });
  }

  // 56 subtle silver radial tick marks (8 per day interval, skipping primary 7)
  const subTickCount = 49;
  const tickGeo = new THREE.BoxGeometry(0.068, 0.008, 0.012);
  const tickMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#aeb6c6'),
    metalness: 0.9,
    roughness: 0.25,
  });
  const tickInst = new THREE.InstancedMesh(tickGeo, tickMat, subTickCount * 2);
  const dummy = new THREE.Object3D();
  let tIdx = 0;
  const totalSlots = DAY_COUNT * 8;
  for (let k = 0; k < totalSlots; k++) {
    if (k % 8 === 0) continue;
    const a = Math.PI / 2 - (k / totalSlots) * Math.PI * 2;
    const r = 1.775;
    for (const side of [-1, 1]) {
      dummy.position.set(Math.cos(a) * r, Math.sin(a) * r, side * 0.132);
      dummy.rotation.set(0, 0, a);
      dummy.scale.set(k % 4 === 0 ? 1.2 : 0.72, 1, 1);
      dummy.updateMatrix();
      tickInst.setMatrixAt(tIdx++, dummy.matrix);
    }
  }
  tickInst.instanceMatrix.needsUpdate = true;
  bezelSpinGroup.add(tickInst);

  // ===== 4. MINIMAL ATMOSPHERIC DUST MOTES =====
  const dustCount = 150;
  const dustPos = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    const r = 3.2 + Math.random() * 6.8;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    dustPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    dustPos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta) * 0.72;
    dustPos[i * 3 + 2] = r * Math.cos(phi) - 1.8;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustMat = new THREE.PointsMaterial({
    color: 0xcbd2e0,
    map: dustTex,
    size: 0.055,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const dustPoints = new THREE.Points(dustGeo, dustMat);
  scene.add(dustPoints);

  // ===== RUNTIME STATE =====
  const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
  const neutralSilver = new THREE.Color(PLATINUM_SILVER);
  const targetRimColor = new THREE.Color(PLATINUM_SILVER);
  const currentRimColor = new THREE.Color(PLATINUM_SILVER);
  const globalAccentColor = new THREE.Color(PLATINUM_SILVER);

  let scrollProgress = 0;
  let hasProgressInput = false;
  let activeSubjectIndex = -1;
  let activeSubjectColor = new THREE.Color(PLATINUM_SILVER);

  // Damped pose values initialized directly to Beat 0 so first frame is crisp
  const initPose = sampleChoreography(0);
  const initXScale = getStageXScale(initW, initH);
  let curGroupX = initPose.groupX * initXScale;
  let curGroupY = initPose.groupY;
  let curCamZ = initPose.camZ;
  let curCamX = 0;
  let curCamY = 0;
  let curScale = initPose.rigScale;
  let curTiltX = initPose.tiltX;
  let curTiltY = initPose.tiltY;
  let curTiltZ = initPose.tiltZ;
  let curExplode = initPose.explodeFactor;
  let curBladePitch = initPose.bladePitch;
  let curBezelScale = initPose.bezelScale;
  let curBezelPitchX = initPose.bezelPitchX;
  let curBezelPitchY = initPose.bezelPitchY;
  let curDialFocus = initPose.dialFocus;
  let curSpinSpeed = initPose.spinSpeed;
  let curRimTintMix = 0;

  let spinPhase = 0;
  let running = true;
  let pausedExternally = false;
  let rafId = null;
  let lastTime = 0;
  const clock = new THREE.Clock();

  const renderFrame = () => {
    if (composer) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }
  };

  const onMouseMove = (e) => {
    mouse.tx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
    mouse.ty = -(e.clientY / Math.max(1, window.innerHeight)) * 2 + 1;
  };

  const onResize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (w < 768) {
      canvas.style.display = 'none';
      running = false;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = null;
      return;
    }
    canvas.style.display = '';
    const dpr = getDpr();
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h);
    if (composer) {
      composer.setPixelRatio(dpr);
      composer.setSize(w, h);
    }
    if (bloomPass) {
      bloomPass.resolution.set(w, h);
    }
    if (!pausedExternally && !running) {
      running = true;
      lastTime = clock.getElapsedTime();
      animate();
    }
  };

  window.addEventListener('mousemove', onMouseMove, { passive: true });
  window.addEventListener('resize', onResize, { passive: true });

  const animate = () => {
    if (!running) return;
    rafId = requestAnimationFrame(animate);

    const t = clock.getElapsedTime();
    const dt = Math.min(0.05, Math.max(0.001, t - lastTime));
    lastTime = t;

    const damp = 1 - Math.exp(-5.4 * dt);
    const bladeDamp = 1 - Math.exp(-7.2 * dt);
    const colorDamp = 1 - Math.exp(-5.0 * dt);

    mouse.x += (mouse.tx - mouse.x) * (1 - Math.exp(-4.5 * dt));
    mouse.y += (mouse.ty - mouse.y) * (1 - Math.exp(-4.5 * dt));

    const pose = sampleChoreography(scrollProgress);
    const xScale = getStageXScale(window.innerWidth, window.innerHeight);

    curGroupX = lerp(curGroupX, pose.groupX * xScale, damp);
    curGroupY = lerp(curGroupY, pose.groupY, damp);
    curCamZ = lerp(curCamZ, pose.camZ, damp);
    curCamX = lerp(curCamX, mouse.x * 0.22, damp);
    curCamY = lerp(curCamY, mouse.y * 0.14, damp);
    curScale = lerp(curScale, pose.rigScale, damp);
    curTiltX = lerp(curTiltX, pose.tiltX, damp);
    curTiltY = lerp(curTiltY, pose.tiltY, damp);
    curTiltZ = lerp(curTiltZ, pose.tiltZ, damp);
    curExplode = lerp(curExplode, pose.explodeFactor, damp);
    curBladePitch = lerp(curBladePitch, pose.bladePitch, damp);
    curBezelScale = lerp(curBezelScale, pose.bezelScale, damp);
    curBezelPitchX = lerp(curBezelPitchX, pose.bezelPitchX, damp);
    curBezelPitchY = lerp(curBezelPitchY, pose.bezelPitchY, damp);
    curDialFocus = lerp(curDialFocus, pose.dialFocus, damp);
    curSpinSpeed = lerp(curSpinSpeed, pose.spinSpeed, damp);

    spinPhase += dt * curSpinSpeed;

    // Rim lighting & Fresnel core tint lerp softly toward active subject color (or pure silver)
    const hasActive = activeSubjectIndex >= 0 && activeSubjectIndex < BLADE_COUNT;
    targetRimColor.copy(hasActive ? activeSubjectColor : globalAccentColor);
    currentRimColor.lerp(targetRimColor, colorDamp);
    curRimTintMix = lerp(curRimTintMix, hasActive ? 0.58 : 0.0, colorDamp);

    grazingRim.color.copy(currentRimColor);
    grazingRim.intensity = lerp(18, 30, curRimTintMix);
    counterRim.color.copy(currentRimColor);
    counterRim.intensity = lerp(11, 16, curRimTintMix);

    fresnelUniforms.uTintColor.value.copy(currentRimColor);
    fresnelUniforms.uTintMix.value = curRimTintMix;
    fresnelUniforms.uTime.value = t;
    innerIrisMat.emissive.copy(currentRimColor);
    innerIrisMat.emissiveIntensity = lerp(0.32, 0.95, curRimTintMix);

    // Camera & master rig placement
    camera.position.set(curCamX, curCamY, curCamZ);
    camera.lookAt(0, 0, 0);

    masterRig.position.set(curGroupX, curGroupY + Math.sin(t * 0.72) * 0.036, 0);
    masterRig.scale.setScalar(curScale);

    tiltGroup.rotation.set(
      curTiltX - mouse.y * 0.14,
      curTiltY + mouse.x * 0.20,
      curTiltZ
    );

    codexSpinGroup.rotation.z = spinPhase * 0.62;

    // 9 Machined Subject Blades: explode + active radial pop + color illumination
    const baseExplodeSlide = curExplode * 0.58;
    for (let i = 0; i < bladeEntries.length; i++) {
      const b = bladeEntries[i];
      const isSelected = i === activeSubjectIndex;
      const targetSlide =
        baseExplodeSlide + (isSelected ? ACTIVE_BLADE_EXTEND : hasActive ? -0.05 : 0.0);
      const targetActive = isSelected ? 1.0 : 0.0;

      b.currentSlide = lerp(b.currentSlide, targetSlide, bladeDamp);
      b.currentActive = lerp(b.currentActive, targetActive, bladeDamp);
      b.targetColor.copy(isSelected ? activeSubjectColor : neutralSilver);
      b.currentColor.lerp(b.targetColor, colorDamp);

      b.bladeSlide.position.set(0.62 + b.currentSlide, 0, b.currentActive * 0.14);
      // Subtle tilt toward camera when active
      b.bladeBody.rotation.x = lerp(curBladePitch, 0.04, b.currentActive);
      b.bladeBody.rotation.y = -b.currentActive * 0.18;

      b.edgeMat.color.copy(b.currentColor);
      b.edgeMat.emissive.copy(b.currentColor);
      // Active blade edge crosses UnrealBloomPass threshold 0.86 for a surgical luminous halo
      b.edgeMat.emissiveIntensity = lerp(0.42, 2.35, b.currentActive);
      b.labelMat.opacity = hasActive ? lerp(0.42, 1.0, b.currentActive) : 0.92;
    }

    // 7-Day Mechanical Cadence Bezel choreography
    bezelTiltGroup.rotation.set(curBezelPitchX, curBezelPitchY, 0);
    bezelTiltGroup.scale.setScalar(curBezelScale);
    bezelSpinGroup.rotation.z = -spinPhase * 0.36;

    // Progressive highlight sweep across the 7 day index bars during Beat 2
    const activeDayCursor = ((t * 0.72) % DAY_COUNT + DAY_COUNT) % DAY_COUNT;
    for (let d = 0; d < dayBars.length; d++) {
      const dist = Math.min(
        Math.abs(activeDayCursor - d),
        DAY_COUNT - Math.abs(activeDayCursor - d)
      );
      const pulse = Math.max(0, 1 - dist / 1.45);
      const capMat = dayBars[d].capMat;
      capMat.emissive.copy(currentRimColor);
      capMat.emissiveIntensity = lerp(0.28, 0.42 + pulse * 1.15, curDialFocus);
    }

    // Very subtle dust drift
    dustPoints.rotation.y = t * 0.015 + mouse.x * 0.03;
    dustPoints.rotation.x = mouse.y * 0.02;

    renderFrame();
  };

  animate();

  return {
    pause() {
      pausedExternally = true;
      running = false;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = null;
    },
    resume() {
      pausedExternally = false;
      if (running || window.innerWidth < 768) return;
      running = true;
      lastTime = clock.getElapsedTime();
      animate();
    },
    setProgress(p) {
      if (typeof p === 'number' && Number.isFinite(p)) {
        hasProgressInput = true;
        scrollProgress = clamp(p, 0, 1);
      }
    },
    setChapter(chapterIndex) {
      if (
        !hasProgressInput &&
        typeof chapterIndex === 'number' &&
        Number.isFinite(chapterIndex)
      ) {
        const idx = clamp(Math.round(chapterIndex), 0, BEAT_PROGRESS.length - 1);
        scrollProgress = BEAT_PROGRESS[idx];
      }
    },
    setActiveSubject(index, hexColor) {
      const num = Number(index);
      if (!Number.isFinite(num) || num < 0 || num >= BLADE_COUNT) {
        activeSubjectIndex = -1;
        activeSubjectColor.set(PLATINUM_SILVER);
        return;
      }
      activeSubjectIndex = Math.floor(num);
      if (hexColor) {
        try {
          activeSubjectColor.set(hexColor);
        } catch {
          activeSubjectColor.set(PLATINUM_SILVER);
        }
      } else {
        activeSubjectColor.set(PLATINUM_SILVER);
      }
    },
    setAccent(hexColor) {
      if (!hexColor) {
        globalAccentColor.set(PLATINUM_SILVER);
        return;
      }
      try {
        globalAccentColor.set(hexColor);
      } catch {
        globalAccentColor.set(PLATINUM_SILVER);
      }
    },
    destroy() {
      pausedExternally = true;
      running = false;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = null;

      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('resize', onResize);

      // Geometries
      coreSpindleGeo.dispose();
      collarGeo.dispose();
      capRingGeo.dispose();
      innerIrisGeo.dispose();
      fresnelGeo.dispose();
      bladeGeos.frameGeo.dispose();
      bladeGeos.glassGeo.dispose();
      bladeGeos.edgeGeo.dispose();
      bladeGeos.sideRailGeo.dispose();
      bladeGeos.pinGeo.dispose();
      bladeGeos.labelGeo.dispose();
      bezelGeo.dispose();
      trackGeo.dispose();
      trimRingGeo.dispose();
      dayBarGeo.dispose();
      dayCapGeo.dispose();
      tickGeo.dispose();
      dustGeo.dispose();

      // Materials
      titaniumMat.dispose();
      bezelTitaniumMat.dispose();
      darkGraphiteMat.dispose();
      obsidianCoreMat.dispose();
      smokedGlassMat.dispose();
      fastenerMat.dispose();
      innerIrisMat.dispose();
      fresnelMat.dispose();
      trimRingMat.dispose();
      tickMat.dispose();
      dustMat.dispose();
      for (const m of labelMaterials) m.dispose();
      for (const m of edgeMaterials) m.dispose();
      for (const m of dayCapMaterials) m.dispose();

      // Textures & PMREM environment
      textures.normalMap.dispose();
      textures.roughnessMap.dispose();
      textures.bezelNormalMap.dispose();
      textures.bezelRoughnessMap.dispose();
      dustTex.dispose();
      for (const tex of labelTextures) tex.dispose();
      envRT.dispose();

      // Post-processing composer & passes
      if (renderPass && typeof renderPass.dispose === 'function') renderPass.dispose();
      if (bloomPass && typeof bloomPass.dispose === 'function') bloomPass.dispose();
      if (outputPass && typeof outputPass.dispose === 'function') outputPass.dispose();
      if (composer && typeof composer.dispose === 'function') composer.dispose();

      renderer.dispose();
    },
  };
}
