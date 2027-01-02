// B4: Lightweight WebGL2 brushed-silver anisotropic shelf shader (< 3 KB, zero deps)
// Strict capability gate + auto-pause when tab hidden or leaving #view-home

function canUseShelfShader() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
  if (!window.matchMedia?.('(pointer: fine)').matches) return false;
  if (/** @type {any} */ (navigator).connection?.saveData) return false;
  if ((navigator.hardwareConcurrency || 4) < 4) return false;

  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2', { antialias: false, alpha: true });
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

const VERT_SRC = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const FRAG_SRC = `#version 300 es
precision mediump float;
in vec2 v_uv;
uniform vec2 u_mouse;
uniform float u_time;
uniform vec2 u_res;
out vec4 fragColor;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

void main() {
  // Fine horizontal brushed-metal grain
  float grain = hash(vec2(floor(v_uv.x * u_res.x * 0.12), floor(v_uv.y * u_res.y * 1.4)));
  float streak = (grain - 0.5) * 0.12;

  // Anisotropic specular highlight sweeping toward pointer
  float distX = abs(v_uv.x - u_mouse.x);
  float specWide = exp(-distX * distX * 14.0) * 0.42;
  float specTight = exp(-distX * distX * 65.0) * 0.35;

  // Subtle breathing rim along top edge of shelf plank
  float topRim = smoothstep(0.62, 1.0, v_uv.y) * 0.28;
  float pulse = 0.94 + 0.06 * sin(u_time * 0.65);

  float lum = clamp((0.18 + streak + specWide + specTight + topRim) * pulse, 0.0, 1.0);
  vec3 silver = mix(vec3(0.70, 0.74, 0.80), vec3(0.98, 0.99, 1.0), lum);
  float alpha = clamp(specWide * 0.55 + specTight * 0.65 + topRim * 0.45 + 0.08, 0.0, 0.42);
  fragColor = vec4(silver, alpha);
}`;

function compileShader(gl, type, src) {
  const s = gl.createShader(type);
  if (!s) return null;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    gl.deleteShader(s);
    return null;
  }
  return s;
}

function createPlankInstance(plankEl) {
  const canvas = document.createElement('canvas');
  canvas.className = 'shelf-shader-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  plankEl.appendChild(canvas);

  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false });
  if (!gl) {
    canvas.remove();
    return null;
  }

  const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
  if (!vs || !fs) {
    canvas.remove();
    return null;
  }

  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    canvas.remove();
    return null;
  }

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

  const posLoc = gl.getAttribLocation(prog, 'a_pos');
  const uMouse = gl.getUniformLocation(prog, 'u_mouse');
  const uTime = gl.getUniformLocation(prog, 'u_time');
  const uRes = gl.getUniformLocation(prog, 'u_res');

  const resize = () => {
    const rect = plankEl.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
    }
  };

  return {
    plankEl,
    canvas,
    gl,
    prog,
    buf,
    posLoc,
    uMouse,
    uTime,
    uRes,
    resize,
    mouseX: 0.5,
    targetX: 0.5,
  };
}

export function initShelfShader(plankElements = []) {
  const noop = { pause() {}, resume() {}, destroy() {} };
  if (!canUseShelfShader()) return noop;

  const list = [...(plankElements || [])]
    .slice(0, 2)
    .map((el) => createPlankInstance(el))
    .filter(Boolean);

  if (!list.length) return noop;

  let active = true;
  let rafId = null;
  let destroyed = false;

  const onPointerMove = (e) => {
    for (const inst of list) {
      const rect = inst.plankEl.getBoundingClientRect();
      if (rect.width > 0) {
        inst.targetX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      }
    }
  };

  const render = (ts) => {
    rafId = null;
    if (!active || destroyed || document.hidden) return;
    const t = ts * 0.001;

    for (const inst of list) {
      inst.resize();
      inst.mouseX += (inst.targetX - inst.mouseX) * 0.1;
      const { gl, prog, buf, posLoc, uMouse, uTime, uRes, canvas } = inst;
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(posLoc);
      gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);
      gl.uniform2f(uMouse, inst.mouseX, 0.5);
      gl.uniform1f(uTime, t);
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    rafId = requestAnimationFrame(render);
  };

  const start = () => {
    if (destroyed || !active || document.hidden || rafId !== null) return;
    rafId = requestAnimationFrame(render);
  };

  const stop = () => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  const onVis = () => {
    if (document.hidden) stop();
    else start();
  };

  window.addEventListener('pointermove', onPointerMove, { passive: true });
  document.addEventListener('visibilitychange', onVis);
  start();

  return {
    pause() {
      active = false;
      stop();
    },
    resume() {
      active = true;
      start();
    },
    destroy() {
      destroyed = true;
      stop();
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('visibilitychange', onVis);
      for (const inst of list) {
        inst.gl.getExtension('WEBGL_lose_context')?.loseContext();
        inst.canvas.remove();
      }
    },
  };
}
