import * as THREE from 'three';

const DEFAULT_ACCENT = '#2dd4bf';

// 4-chapter choreography presets:
// 0 = Hero, 1 = 9 Subjects Showcase, 2 = Weekly Planner 7-day rhythm, 3 = Start Studying CTA
const CHAPTER_PRESETS = [
  {
    camZ: 7.4,
    camX: 0,
    camY: 0,
    groupXFactor: 1.0, // right side on desktop
    groupY: 0.04,
    groupZ: 0,
    scale: 1.0,
    rotSpeed: 1.0,
    ring1TiltX: Math.PI * 0.36,
    ring1TiltY: Math.PI * 0.14,
    ring2TiltX: Math.PI * 0.62,
    ring2TiltY: -Math.PI * 0.24,
    ringSpread: 1.0,
    cageScale: 1.0,
    cageOpacity: 0.28,
    shardSpread: 1.0,
    morphAmp: 0.11,
    rimIntensity: 24,
    accentMix: 0.72,
  },
  {
    camZ: 6.1,
    camX: -0.35,
    camY: 0.15,
    groupXFactor: -0.82, // shifts left to frame 9-subject showcase on right
    groupY: 0.1,
    groupZ: -0.35,
    scale: 0.92,
    rotSpeed: 1.35,
    ring1TiltX: Math.PI * 0.44,
    ring1TiltY: -Math.PI * 0.26,
    ring2TiltX: Math.PI * 0.25,
    ring2TiltY: Math.PI * 0.38,
    ringSpread: 1.18,
    cageScale: 1.12,
    cageOpacity: 0.36,
    shardSpread: 1.28,
    morphAmp: 0.14,
    rimIntensity: 32,
    accentMix: 0.95,
  },
  {
    camZ: 6.8,
    camX: 0.25,
    camY: -0.05,
    groupXFactor: -0.95, // counterbalances live Today/Tomorrow planner card
    groupY: -0.18,
    groupZ: -0.2,
    scale: 0.84,
    rotSpeed: 0.72,
    ring1TiltX: Math.PI * 0.5, // nearly horizontal cadence rings (7-day rhythm)
    ring1TiltY: 0.08,
    ring2TiltX: Math.PI * 0.5,
    ring2TiltY: -0.08,
    ringSpread: 1.32,
    cageScale: 1.04,
    cageOpacity: 0.22,
    shardSpread: 0.92,
    morphAmp: 0.075,
    rimIntensity: 26,
    accentMix: 0.8,
  },
  {
    camZ: 8.6,
    camX: 0,
    camY: 0.1,
    groupXFactor: 0.0, // centered monumental closing silhouette
    groupY: 0.24,
    groupZ: -0.9,
    scale: 1.14,
    rotSpeed: 0.58,
    ring1TiltX: Math.PI * 0.32,
    ring1TiltY: Math.PI * 0.28,
    ring2TiltX: Math.PI * 0.68,
    ring2TiltY: -Math.PI * 0.28,
    ringSpread: 1.42,
    cageScale: 1.22,
    cageOpacity: 0.18,
    shardSpread: 1.45,
    morphAmp: 0.09,
    rimIntensity: 30,
    accentMix: 0.88,
  },
];

function lerp(a, b, alpha) {
  return a + (b - a) * alpha;
}

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function createNoopController() {
  return {
    pause() {},
    resume() {},
    setScroll() {},
    setChapter() {},
    setAccent() {},
    destroy() {},
  };
}

// Lightweight procedural dark studio softbox reflection map (no external HDR assets)
function createStudioEnvTexture(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x050608);

  const softboxGeo = new THREE.PlaneGeometry(10, 4);
  const keyMat = new THREE.MeshBasicMaterial({ color: 0xe4e4e7, side: THREE.DoubleSide });
  const keyPanel = new THREE.Mesh(softboxGeo, keyMat);
  keyPanel.position.set(6, 5, 5);
  keyPanel.lookAt(0, 0, 0);
  envScene.add(keyPanel);

  const fillGeo = new THREE.PlaneGeometry(8, 3);
  const fillMat = new THREE.MeshBasicMaterial({ color: 0x52525b, side: THREE.DoubleSide });
  const fillPanel = new THREE.Mesh(fillGeo, fillMat);
  fillPanel.position.set(-7, 2.5, 4);
  fillPanel.lookAt(0, 0, 0);
  envScene.add(fillPanel);

  const topGeo = new THREE.PlaneGeometry(12, 2);
  const topMat = new THREE.MeshBasicMaterial({ color: 0xa1a1aa, side: THREE.DoubleSide });
  const topStrip = new THREE.Mesh(topGeo, topMat);
  topStrip.position.set(0, 8, -2);
  topStrip.lookAt(0, 0, 0);
  envScene.add(topStrip);

  const bottomMat = new THREE.MeshBasicMaterial({ color: 0x18181b, side: THREE.DoubleSide });
  const bottomBounce = new THREE.Mesh(softboxGeo, bottomMat);
  bottomBounce.position.set(0, -6, 2);
  bottomBounce.lookAt(0, 0, 0);
  envScene.add(bottomBounce);

  const renderTarget = pmrem.fromScene(envScene, 0.04);

  softboxGeo.dispose();
  fillGeo.dispose();
  topGeo.dispose();
  keyMat.dispose();
  fillMat.dispose();
  topMat.dispose();
  bottomMat.dispose();
  pmrem.dispose();

  return renderTarget;
}

function getDesktopXOffset(width) {
  if (width >= 1240) return 1.85;
  if (width >= 1024) return 1.38;
  if (width >= 860) return 0.92;
  return 0.0;
}

export function initHeroScene(canvas) {
  if (!canvas) return null;

  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isSmallScreen = window.innerWidth < 768;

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

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 100);
  camera.position.set(0, 0, CHAPTER_PRESETS[0].camZ);

  const envRT = createStudioEnvTexture(renderer);
  scene.environment = envRT.texture;

  // Studio dark lighting rig: crisp titanium key + accent rim + cool zinc fill
  const ambient = new THREE.AmbientLight(0x27272a, 0.95);
  scene.add(ambient);

  const keyLight = new THREE.DirectionalLight(0xf4f4f5, 2.8);
  keyLight.position.set(5.5, 5.2, 6.2);
  scene.add(keyLight);

  const backRimWhite = new THREE.DirectionalLight(0xa1a1aa, 1.35);
  backRimWhite.position.set(-4, 4, -5);
  scene.add(backRimWhite);

  const rimAccent = new THREE.PointLight(new THREE.Color(DEFAULT_ACCENT), 24, 24, 1.4);
  rimAccent.position.set(-4.4, -1.8, 3.8);
  scene.add(rimAccent);

  const rimAccentCounter = new THREE.PointLight(new THREE.Color(DEFAULT_ACCENT), 11, 18, 1.6);
  rimAccentCounter.position.set(3.8, 2.8, -2.5);
  scene.add(rimAccentCounter);

  const rimZinc = new THREE.PointLight(0x71717a, 14, 20, 1.4);
  rimZinc.position.set(4.2, -3.4, 2.8);
  scene.add(rimZinc);

  // Master sculpture rig
  const group = new THREE.Group();
  group.position.set(getDesktopXOffset(window.innerWidth), 0.04, 0);
  scene.add(group);

  // 1) Faceted brushed obsidian/titanium core
  const coreGeo = new THREE.IcosahedronGeometry(1.52, 2);
  const corePosAttr = coreGeo.attributes.position;
  const coreBasePositions = new Float32Array(corePosAttr.array.length);
  coreBasePositions.set(corePosAttr.array);

  const coreMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#13151b'),
    metalness: 0.92,
    roughness: 0.24,
    flatShading: true,
    clearcoat: 0.72,
    clearcoatRoughness: 0.16,
    reflectivity: 0.95,
    envMapIntensity: 1.35,
    sheen: 0.3,
    sheenColor: new THREE.Color(DEFAULT_ACCENT),
  });
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  group.add(coreMesh);

  // Subtle recessed inner core wireframe glow for precision layered depth
  const innerCoreGeo = new THREE.IcosahedronGeometry(1.06, 1);
  const innerCoreMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(DEFAULT_ACCENT),
    wireframe: true,
    transparent: true,
    opacity: 0.14,
  });
  const innerCoreMesh = new THREE.Mesh(innerCoreGeo, innerCoreMat);
  coreMesh.add(innerCoreMesh);

  // 2) Precision titanium wireframe outer cage
  const cageGroup = new THREE.Group();
  group.add(cageGroup);

  const wireGeo = new THREE.IcosahedronGeometry(2.08, 1);
  const wireEdges = new THREE.EdgesGeometry(wireGeo);
  const wireMat = new THREE.LineBasicMaterial({
    color: 0x71717a,
    transparent: true,
    opacity: 0.28,
  });
  const wireLines = new THREE.LineSegments(wireEdges, wireMat);
  cageGroup.add(wireLines);

  // Precision vertex nodes on outer cage
  const cageNodeGeo = new THREE.BufferGeometry();
  const cageUniqueVerts = [];
  const seenKey = new Set();
  const wirePos = wireGeo.attributes.position.array;
  for (let i = 0; i < wirePos.length; i += 3) {
    const k = `${wirePos[i].toFixed(2)},${wirePos[i + 1].toFixed(2)},${wirePos[i + 2].toFixed(2)}`;
    if (!seenKey.has(k)) {
      seenKey.add(k);
      cageUniqueVerts.push(wirePos[i], wirePos[i + 1], wirePos[i + 2]);
    }
  }
  cageNodeGeo.setAttribute('position', new THREE.Float32BufferAttribute(cageUniqueVerts, 3));
  const cageNodeMat = new THREE.PointsMaterial({
    color: new THREE.Color(DEFAULT_ACCENT),
    size: 0.065,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
  });
  const cageNodes = new THREE.Points(cageNodeGeo, cageNodeMat);
  cageGroup.add(cageNodes);

  // 3) Dual tilted orbital rings + satellite markers
  const ring1Pivot = new THREE.Group();
  ring1Pivot.rotation.set(CHAPTER_PRESETS[0].ring1TiltX, CHAPTER_PRESETS[0].ring1TiltY, 0);
  group.add(ring1Pivot);

  const ring1Geo = new THREE.TorusGeometry(2.58, 0.016, 16, 144);
  const ring1Mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#27272a'),
    emissive: new THREE.Color(DEFAULT_ACCENT),
    emissiveIntensity: 0.65,
    metalness: 0.88,
    roughness: 0.2,
    clearcoat: 0.5,
  });
  const ring1Mesh = new THREE.Mesh(ring1Geo, ring1Mat);
  ring1Pivot.add(ring1Mesh);

  // Orbiting node markers on primary ring
  const satGeo = new THREE.OctahedronGeometry(0.065, 0);
  const satMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(DEFAULT_ACCENT),
    transparent: true,
    opacity: 0.9,
  });
  const sat1 = new THREE.Mesh(satGeo, satMat);
  sat1.position.set(2.58, 0, 0);
  ring1Mesh.add(sat1);
  const sat2 = new THREE.Mesh(satGeo, satMat);
  sat2.position.set(-2.58, 0, 0);
  sat2.scale.setScalar(0.7);
  ring1Mesh.add(sat2);

  const ring2Pivot = new THREE.Group();
  ring2Pivot.rotation.set(CHAPTER_PRESETS[0].ring2TiltX, CHAPTER_PRESETS[0].ring2TiltY, 0);
  group.add(ring2Pivot);

  const ring2Geo = new THREE.TorusGeometry(3.02, 0.008, 12, 160);
  const ring2Mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#a1a1aa'),
    transparent: true,
    opacity: 0.34,
  });
  const ring2Mesh = new THREE.Mesh(ring2Geo, ring2Mat);
  ring2Pivot.add(ring2Mesh);

  // Subtle dashed-like tick marks around secondary ring (7 ticks echoing the 7-day planner rhythm)
  const tickGeo = new THREE.BoxGeometry(0.025, 0.14, 0.025);
  const tickMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(DEFAULT_ACCENT),
    transparent: true,
    opacity: 0.52,
  });
  for (let i = 0; i < 7; i++) {
    const angle = (i / 7) * Math.PI * 2;
    const tick = new THREE.Mesh(tickGeo, tickMat);
    tick.position.set(Math.cos(angle) * 3.02, Math.sin(angle) * 3.02, 0);
    tick.rotation.z = angle + Math.PI * 0.5;
    ring2Mesh.add(tick);
  }

  // 4) Floating brushed obsidian geometric shards
  const shardsGroup = new THREE.Group();
  group.add(shardsGroup);

  const shardGeoA = new THREE.OctahedronGeometry(0.14, 0);
  const shardGeoB = new THREE.TetrahedronGeometry(0.12, 0);
  const shardMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#1c1e26'),
    metalness: 0.9,
    roughness: 0.22,
    flatShading: true,
    envMapIntensity: 1.4,
    emissive: new THREE.Color(DEFAULT_ACCENT),
    emissiveIntensity: 0.08,
  });

  const shardSpecs = [];
  const shardCount = 14;
  for (let i = 0; i < shardCount; i++) {
    const mesh = new THREE.Mesh(i % 2 === 0 ? shardGeoA : shardGeoB, shardMat);
    const radius = 2.45 + (i % 5) * 0.42;
    const angle = (i / shardCount) * Math.PI * 2 + (i % 3) * 0.21;
    const elev = ((i % 4) - 1.5) * 0.62;
    const scale = 0.65 + (i % 4) * 0.28;
    mesh.scale.setScalar(scale);
    mesh.rotation.set(i * 0.7, i * 1.1, i * 0.4);
    shardsGroup.add(mesh);
    shardSpecs.push({
      mesh,
      radius,
      angle,
      elev,
      orbitSpeed: (i % 2 === 0 ? 1 : -1) * (0.06 + (i % 4) * 0.02),
      bobSpeed: 0.8 + (i % 3) * 0.35,
      bobAmp: 0.14 + (i % 3) * 0.05,
      spinX: 0.22 + (i % 3) * 0.12,
      spinY: 0.31 + (i % 4) * 0.09,
    });
  }

  // 5) Ambient studio dust / silver particles
  const particleCount = 260;
  const pPos = new Float32Array(particleCount * 3);
  for (let i = 0; i < particleCount; i++) {
    const r = 3.6 + Math.random() * 7.2;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    pPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    pPos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta) * 0.72;
    pPos[i * 3 + 2] = r * Math.cos(phi) - 2.2;
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  const pMat = new THREE.PointsMaterial({
    color: 0xa1a1aa,
    size: 0.026,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const particles = new THREE.Points(pGeo, pMat);
  scene.add(particles);

  // Interactive & choreographed state
  const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
  const targetColor = new THREE.Color(DEFAULT_ACCENT);
  const currentColor = new THREE.Color(DEFAULT_ACCENT);
  const neutralSilver = new THREE.Color('#a1a1aa');
  const ring2TempColor = new THREE.Color();

  let scrollProgress = 0;
  let activeChapter = null; // null = derive smoothly from scrollProgress; number = chapter lock bias
  let targetShapeIndex = 0;
  let shapeTwist = 0;
  let targetTwist = 0;
  let ringShapeTilt = 0;
  let targetRingShapeTilt = 0;

  let currentCamZ = CHAPTER_PRESETS[0].camZ;
  let currentCamX = CHAPTER_PRESETS[0].camX;
  let currentCamY = CHAPTER_PRESETS[0].camY;
  let currentGroupX = getDesktopXOffset(window.innerWidth);
  let currentGroupY = CHAPTER_PRESETS[0].groupY;
  let currentGroupZ = CHAPTER_PRESETS[0].groupZ;
  let currentScale = CHAPTER_PRESETS[0].scale;
  let currentRotSpeed = CHAPTER_PRESETS[0].rotSpeed;
  let currentRing1X = CHAPTER_PRESETS[0].ring1TiltX;
  let currentRing1Y = CHAPTER_PRESETS[0].ring1TiltY;
  let currentRing2X = CHAPTER_PRESETS[0].ring2TiltX;
  let currentRing2Y = CHAPTER_PRESETS[0].ring2TiltY;
  let currentRingSpread = CHAPTER_PRESETS[0].ringSpread;
  let currentCageScale = CHAPTER_PRESETS[0].cageScale;
  let currentCageOpacity = CHAPTER_PRESETS[0].cageOpacity;
  let currentShardSpread = CHAPTER_PRESETS[0].shardSpread;
  let currentMorphAmp = CHAPTER_PRESETS[0].morphAmp;
  let currentRimIntensity = CHAPTER_PRESETS[0].rimIntensity;
  let currentAccentMix = CHAPTER_PRESETS[0].accentMix;

  let spinPhase = 0;
  let running = true;
  let pausedExternally = false;
  let rafId = null;
  let lastTime = 0;
  const clock = new THREE.Clock();

  function getInterpolatedPreset() {
    const s = clamp(scrollProgress, 0, 1);
    const maxIdx = CHAPTER_PRESETS.length - 1;
    // Blend continuous scroll choreography with optional chapter hint
    const blendedProgress =
      activeChapter === null ? s * maxIdx : lerp(s * maxIdx, clamp(activeChapter, 0, maxIdx), 0.35);

    const i0 = Math.floor(clamp(blendedProgress, 0, maxIdx));
    const i1 = Math.min(maxIdx, i0 + 1);
    const f = blendedProgress - i0;
    // Smoothstep easing between chapter poses
    const e = f * f * (3 - 2 * f);
    const a = CHAPTER_PRESETS[i0];
    const b = CHAPTER_PRESETS[i1];

    return {
      camZ: lerp(a.camZ, b.camZ, e),
      camX: lerp(a.camX, b.camX, e),
      camY: lerp(a.camY, b.camY, e),
      groupXFactor: lerp(a.groupXFactor, b.groupXFactor, e),
      groupY: lerp(a.groupY, b.groupY, e),
      groupZ: lerp(a.groupZ, b.groupZ, e),
      scale: lerp(a.scale, b.scale, e),
      rotSpeed: lerp(a.rotSpeed, b.rotSpeed, e),
      ring1TiltX: lerp(a.ring1TiltX, b.ring1TiltX, e),
      ring1TiltY: lerp(a.ring1TiltY, b.ring1TiltY, e),
      ring2TiltX: lerp(a.ring2TiltX, b.ring2TiltX, e),
      ring2TiltY: lerp(a.ring2TiltY, b.ring2TiltY, e),
      ringSpread: lerp(a.ringSpread, b.ringSpread, e),
      cageScale: lerp(a.cageScale, b.cageScale, e),
      cageOpacity: lerp(a.cageOpacity, b.cageOpacity, e),
      shardSpread: lerp(a.shardSpread, b.shardSpread, e),
      morphAmp: lerp(a.morphAmp, b.morphAmp, e),
      rimIntensity: lerp(a.rimIntensity, b.rimIntensity, e),
      accentMix: lerp(a.accentMix, b.accentMix, e),
    };
  }

  const onMouseMove = (e) => {
    mouse.tx = (e.clientX / window.innerWidth) * 2 - 1;
    mouse.ty = -(e.clientY / window.innerHeight) * 2 + 1;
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
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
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
    const damp = 1 - Math.exp(-5.2 * dt);
    const colorDamp = 1 - Math.exp(-4.0 * dt);

    mouse.x += (mouse.tx - mouse.x) * (1 - Math.exp(-4.8 * dt));
    mouse.y += (mouse.ty - mouse.y) * (1 - Math.exp(-4.8 * dt));

    const target = getInterpolatedPreset();
    const baseOffset = getDesktopXOffset(window.innerWidth);

    currentCamZ = lerp(currentCamZ, target.camZ, damp);
    currentCamX = lerp(currentCamX, target.camX + mouse.x * 0.24, damp);
    currentCamY = lerp(currentCamY, target.camY + mouse.y * 0.16, damp);
    currentGroupX = lerp(currentGroupX, baseOffset * target.groupXFactor, damp);
    currentGroupY = lerp(currentGroupY, target.groupY, damp);
    currentGroupZ = lerp(currentGroupZ, target.groupZ, damp);
    currentScale = lerp(currentScale, target.scale, damp);
    currentRotSpeed = lerp(currentRotSpeed, target.rotSpeed, damp);
    currentRing1X = lerp(currentRing1X, target.ring1TiltX + ringShapeTilt * 0.45, damp);
    currentRing1Y = lerp(currentRing1Y, target.ring1TiltY - ringShapeTilt * 0.35, damp);
    currentRing2X = lerp(currentRing2X, target.ring2TiltX - ringShapeTilt * 0.3, damp);
    currentRing2Y = lerp(currentRing2Y, target.ring2TiltY + ringShapeTilt * 0.4, damp);
    currentRingSpread = lerp(currentRingSpread, target.ringSpread, damp);
    currentCageScale = lerp(currentCageScale, target.cageScale, damp);
    currentCageOpacity = lerp(currentCageOpacity, target.cageOpacity, damp);
    currentShardSpread = lerp(currentShardSpread, target.shardSpread, damp);
    currentMorphAmp = lerp(currentMorphAmp, target.morphAmp, damp);
    currentRimIntensity = lerp(currentRimIntensity, target.rimIntensity, damp);
    currentAccentMix = lerp(currentAccentMix, target.accentMix, damp);

    shapeTwist = lerp(shapeTwist, targetTwist, damp);
    ringShapeTilt = lerp(ringShapeTilt, targetRingShapeTilt, damp);

    // Smooth accent color transition across rim lights, rings, nodes & sheen
    currentColor.lerp(targetColor, colorDamp);
    rimAccent.color.copy(currentColor);
    rimAccent.intensity = currentRimIntensity;
    rimAccentCounter.color.copy(currentColor);
    rimAccentCounter.intensity = currentRimIntensity * 0.46;

    coreMat.sheenColor.copy(currentColor);
    innerCoreMat.color.copy(currentColor);
    ring1Mat.emissive.copy(currentColor);
    ring1Mat.emissiveIntensity = 0.42 + currentAccentMix * 0.55;
    satMat.color.copy(currentColor);
    tickMat.color.copy(currentColor);
    cageNodeMat.color.copy(currentColor);
    shardMat.emissive.copy(currentColor);
    ring2TempColor.copy(neutralSilver).lerp(currentColor, 0.38);
    ring2Mat.color.copy(ring2TempColor);

    // Subtle organic + harmonic vertex morph driven by chapter amplitude & subject shapeIndex
    const freqA = 1.25 + (targetShapeIndex % 4) * 0.28;
    const freqB = 1.1 + ((targetShapeIndex + 2) % 3) * 0.32;
    const arr = corePosAttr.array;
    for (let i = 0; i < arr.length; i += 3) {
      const bx = coreBasePositions[i];
      const by = coreBasePositions[i + 1];
      const bz = coreBasePositions[i + 2];
      const twistAngle = by * shapeTwist;
      const cosT = Math.cos(twistAngle);
      const sinT = Math.sin(twistAngle);
      const tx = bx * cosT - bz * sinT;
      const tz = bx * sinT + bz * cosT;

      const wave =
        Math.sin(tx * freqA + t * 0.78) *
        Math.cos(by * freqB + t * 0.62) *
        Math.sin(tz * 1.18 + t * 0.52);
      const disp = 1 + wave * currentMorphAmp;
      arr[i] = tx * disp;
      arr[i + 1] = by * disp;
      arr[i + 2] = tz * disp;
    }
    corePosAttr.needsUpdate = true;
    coreGeo.computeVertexNormals();

    // Accumulated spin keeps speed transitions seamless with zero jumps
    spinPhase += dt * currentRotSpeed;

    camera.position.set(currentCamX, currentCamY, currentCamZ);
    camera.lookAt(currentGroupX * 0.16, currentGroupY * 0.2, 0);

    group.position.set(currentGroupX, currentGroupY + Math.sin(t * 0.65) * 0.055, currentGroupZ);
    group.scale.setScalar(currentScale);

    coreMesh.rotation.y = spinPhase * 0.24 + mouse.x * 0.42;
    coreMesh.rotation.x = spinPhase * 0.14 - mouse.y * 0.28;
    innerCoreMesh.rotation.y = -spinPhase * 0.38;

    cageGroup.scale.setScalar(currentCageScale);
    cageGroup.rotation.y = -spinPhase * 0.11 + mouse.x * 0.22;
    cageGroup.rotation.z = spinPhase * 0.065;
    wireMat.opacity = currentCageOpacity;
    cageNodeMat.opacity = Math.min(0.85, currentCageOpacity * 2.1);

    ring1Pivot.rotation.set(currentRing1X - mouse.y * 0.16, currentRing1Y + mouse.x * 0.18, 0);
    ring1Pivot.scale.setScalar(currentRingSpread);
    ring1Mesh.rotation.z = spinPhase * 0.22;

    ring2Pivot.rotation.set(currentRing2X + mouse.y * 0.1, currentRing2Y - mouse.x * 0.12, 0);
    ring2Pivot.scale.setScalar(currentRingSpread * 1.02);
    ring2Mesh.rotation.z = -spinPhase * 0.14;

    for (let i = 0; i < shardSpecs.length; i++) {
      const sh = shardSpecs[i];
      const a = sh.angle + spinPhase * sh.orbitSpeed;
      const r = sh.radius * currentShardSpread;
      sh.mesh.position.set(
        Math.cos(a) * r,
        sh.elev * currentShardSpread + Math.sin(t * sh.bobSpeed + i) * sh.bobAmp,
        Math.sin(a) * r
      );
      sh.mesh.rotation.x += dt * sh.spinX * currentRotSpeed;
      sh.mesh.rotation.y += dt * sh.spinY * currentRotSpeed;
    }

    particles.rotation.y = t * 0.02 + mouse.x * 0.055;
    particles.rotation.x = mouse.y * 0.035;

    renderer.render(scene, camera);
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
    setScroll(progress) {
      if (typeof progress === 'number' && Number.isFinite(progress)) {
        scrollProgress = clamp(progress, 0, 1);
      }
    },
    setChapter(chapterIndex) {
      if (typeof chapterIndex === 'number' && Number.isFinite(chapterIndex)) {
        activeChapter = clamp(Math.round(chapterIndex), 0, CHAPTER_PRESETS.length - 1);
      }
    },
    setAccent(hexColor, shapeIndex = 0) {
      if (hexColor) {
        try {
          targetColor.set(hexColor);
        } catch {
          targetColor.set(DEFAULT_ACCENT);
        }
      }
      const idx = Number.isFinite(Number(shapeIndex)) ? Math.abs(Math.round(Number(shapeIndex))) : 0;
      targetShapeIndex = idx;
      // Subtle subject signature: twist + orbital tilt shift per shapeIndex (0..8)
      targetTwist = idx === 0 ? 0 : ((idx % 5) - 2) * 0.14 + 0.09;
      targetRingShapeTilt = ((idx % 7) - 3) * 0.16;
    },
    destroy() {
      pausedExternally = true;
      running = false;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = null;
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('resize', onResize);

      coreGeo.dispose();
      coreMat.dispose();
      innerCoreGeo.dispose();
      innerCoreMat.dispose();
      wireGeo.dispose();
      wireEdges.dispose();
      wireMat.dispose();
      cageNodeGeo.dispose();
      cageNodeMat.dispose();
      ring1Geo.dispose();
      ring1Mat.dispose();
      ring2Geo.dispose();
      ring2Mat.dispose();
      satGeo.dispose();
      satMat.dispose();
      tickGeo.dispose();
      tickMat.dispose();
      shardGeoA.dispose();
      shardGeoB.dispose();
      shardMat.dispose();
      pGeo.dispose();
      pMat.dispose();
      envRT.dispose();
      renderer.dispose();
    },
  };
}
