import * as THREE from 'three';

export function initHeroScene(canvas) {
  if (!canvas) return null;

  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isSmallScreen = window.innerWidth < 768;

  if (prefersReduced || isSmallScreen) {
    canvas.style.display = 'none';
    return {
      pause() {},
      resume() {},
      setScroll() {},
      destroy() {},
    };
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
    return {
      pause() {},
      resume() {},
      setScroll() {},
      destroy() {},
    };
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 100);
  camera.position.set(0, 0, 7.2);

  // Lights — Lusion-style moody indigo / cyan / violet rim lighting
  const ambient = new THREE.AmbientLight(0x282a4a, 1.4);
  scene.add(ambient);

  const keyLight = new THREE.DirectionalLight(0x818cf8, 2.8);
  keyLight.position.set(5, 4, 6);
  scene.add(keyLight);

  const rimCyan = new THREE.PointLight(0x22d3ee, 28, 20);
  rimCyan.position.set(-4.5, -2.2, 3.5);
  scene.add(rimCyan);

  const rimPink = new THREE.PointLight(0xc084fc, 22, 18);
  rimPink.position.set(3.8, -3.5, 2.5);
  scene.add(rimPink);

  // Hero group shifted slightly right so left editorial typography breathes
  const group = new THREE.Group();
  group.position.set(1.75, 0.05, 0);
  scene.add(group);

  // Morphing sculptural core icosahedron
  const baseGeo = new THREE.IcosahedronGeometry(1.75, 4);
  const posAttr = baseGeo.attributes.position;
  const basePositions = new Float32Array(posAttr.array.length);
  basePositions.set(posAttr.array);

  const coreMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#131426'),
    metalness: 0.78,
    roughness: 0.18,
    iridescence: 1.0,
    iridescenceIOR: 1.45,
    iridescenceThicknessRange: [180, 620],
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    sheen: 0.6,
    sheenColor: new THREE.Color('#38bdf8'),
  });
  const coreMesh = new THREE.Mesh(baseGeo, coreMat);
  group.add(coreMesh);

  // Outer crystalline wireframe shell
  const wireGeo = new THREE.IcosahedronGeometry(2.18, 1);
  const wireMat = new THREE.MeshBasicMaterial({
    color: 0x6366f1,
    wireframe: true,
    transparent: true,
    opacity: 0.22,
  });
  const wireMesh = new THREE.Mesh(wireGeo, wireMat);
  group.add(wireMesh);

  // Floating orbital ring
  const ringGeo = new THREE.TorusGeometry(2.75, 0.012, 12, 120);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    transparent: true,
    opacity: 0.35,
  });
  const ringMesh = new THREE.Mesh(ringGeo, ringMat);
  ringMesh.rotation.x = Math.PI * 0.38;
  ringMesh.rotation.y = Math.PI * 0.15;
  group.add(ringMesh);

  // Ambient floating starfield / data particles
  const particleCount = 320;
  const pPos = new Float32Array(particleCount * 3);
  for (let i = 0; i < particleCount; i++) {
    const r = 3.2 + Math.random() * 6.5;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    pPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    pPos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta) * 0.7;
    pPos[i * 3 + 2] = r * Math.cos(phi) - 2.0;
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  const pMat = new THREE.PointsMaterial({
    color: 0xa5b4fc,
    size: 0.032,
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const particles = new THREE.Points(pGeo, pMat);
  scene.add(particles);

  const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
  let scrollProgress = 0;
  let running = true;
  let rafId = null;
  const clock = new THREE.Clock();

  const onMouseMove = (e) => {
    mouse.tx = (e.clientX / window.innerWidth) * 2 - 1;
    mouse.ty = -(e.clientY / window.innerHeight) * 2 + 1;
  };

  const onResize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    group.position.x = w >= 1100 ? 1.75 : w >= 900 ? 1.1 : 0;
  };

  window.addEventListener('mousemove', onMouseMove, { passive: true });
  window.addEventListener('resize', onResize, { passive: true });
  onResize();

  const animate = () => {
    if (!running) return;
    rafId = requestAnimationFrame(animate);

    const t = clock.getElapsedTime();
    mouse.x += (mouse.tx - mouse.x) * 0.055;
    mouse.y += (mouse.ty - mouse.y) * 0.055;

    // Gentle organic vertex displacement
    const arr = posAttr.array;
    for (let i = 0; i < arr.length; i += 3) {
      const bx = basePositions[i];
      const by = basePositions[i + 1];
      const bz = basePositions[i + 2];
      const wave =
        Math.sin(bx * 1.4 + t * 0.9) *
        Math.cos(by * 1.3 + t * 0.7) *
        Math.sin(bz * 1.2 + t * 0.6);
      const disp = 1 + wave * 0.14;
      arr[i] = bx * disp;
      arr[i + 1] = by * disp;
      arr[i + 2] = bz * disp;
    }
    posAttr.needsUpdate = true;
    baseGeo.computeVertexNormals();

    coreMesh.rotation.y = t * 0.18 + mouse.x * 0.5;
    coreMesh.rotation.x = t * 0.11 - mouse.y * 0.35;

    wireMesh.rotation.y = -t * 0.09 + mouse.x * 0.25;
    wireMesh.rotation.z = t * 0.06;

    ringMesh.rotation.z = t * 0.12;

    // React subtly to scroll
    const s = Math.min(1, Math.max(0, scrollProgress));
    group.position.y = 0.05 + s * 1.1;
    group.scale.setScalar(1 - s * 0.22);
    particles.rotation.y = t * 0.025 + mouse.x * 0.08;
    particles.rotation.x = mouse.y * 0.05;

    renderer.render(scene, camera);
  };

  animate();

  return {
    pause() {
      running = false;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = null;
    },
    resume() {
      if (running) return;
      running = true;
      clock.getDelta();
      animate();
    },
    setScroll(progress) {
      scrollProgress = progress;
    },
    destroy() {
      running = false;
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('resize', onResize);
      baseGeo.dispose();
      coreMat.dispose();
      wireGeo.dispose();
      wireMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      pGeo.dispose();
      pMat.dispose();
      renderer.dispose();
    },
  };
}
