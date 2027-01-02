// B6: Procedural Web Audio API soundscapes (zero audio files, default off) + safe haptics

export function triggerHaptic(pattern = 12) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore unsupported or blocked haptics
  }
}

export function createFocusAudioController() {
  let ctx = null;
  let masterGain = null;
  let activeNodes = [];
  let mode = 'off';
  let volume = 0.25;

  const ensureContext = () => {
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || /** @type {any} */ (window).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!ctx) {
      ctx = new AudioCtx();
      masterGain = ctx.createGain();
      masterGain.gain.value = volume;
      masterGain.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') {
      ctx.resume?.().catch(() => {});
    }
    return ctx;
  };

  const clearNodes = () => {
    for (const node of activeNodes) {
      try {
        node.stop?.();
      } catch {
        // ignore
      }
      try {
        node.disconnect?.();
      } catch {
        // ignore
      }
    }
    activeNodes = [];
  };

  const createNoiseBuffer = (audioCtx, type = 'brown') => {
    const length = audioCtx.sampleRate * 3;
    const buffer = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);

    if (type === 'brown') {
      let lastOut = 0;
      for (let i = 0; i < length; i += 1) {
        const white = Math.random() * 2 - 1;
        data[i] = (lastOut + 0.02 * white) / 1.02;
        lastOut = data[i];
        data[i] *= 2.8;
      }
    } else {
      // Pink-ish noise for rain
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < length; i += 1) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.95 * b2 + white * 0.048;
        data[i] = (b0 + b1 + b2 + white * 0.12) * 1.4;
      }
    }
    return buffer;
  };

  const stop = () => {
    clearNodes();
    mode = 'off';
  };

  const setMode = (nextMode) => {
    if (nextMode === 'off' || !['brown', 'rain', 'pad'].includes(nextMode)) {
      stop();
      return mode;
    }

    const audioCtx = ensureContext();
    if (!audioCtx || !masterGain) {
      mode = 'off';
      return mode;
    }

    clearNodes();
    mode = nextMode;

    if (nextMode === 'brown') {
      const src = audioCtx.createBufferSource();
      src.buffer = createNoiseBuffer(audioCtx, 'brown');
      src.loop = true;

      const filter = audioCtx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 360;

      src.connect(filter);
      filter.connect(masterGain);
      src.start();
      activeNodes.push(src, filter);
    } else if (nextMode === 'rain') {
      const src = audioCtx.createBufferSource();
      src.buffer = createNoiseBuffer(audioCtx, 'pink');
      src.loop = true;

      const filter = audioCtx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 950;
      filter.Q.value = 0.7;

      const lfo = audioCtx.createOscillator();
      lfo.frequency.value = 0.12;
      const lfoGain = audioCtx.createGain();
      lfoGain.gain.value = 260;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);

      src.connect(filter);
      filter.connect(masterGain);
      src.start();
      lfo.start();
      activeNodes.push(src, filter, lfo, lfoGain);
    } else if (nextMode === 'pad') {
      const freqs = [130.81, 196.0, 293.66]; // C3 + G3 + D4 warm ambient fifths
      const filter = audioCtx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 540;
      const padGain = audioCtx.createGain();
      padGain.gain.value = 0.22;
      filter.connect(padGain);
      padGain.connect(masterGain);
      activeNodes.push(filter, padGain);

      freqs.forEach((f, idx) => {
        const osc = audioCtx.createOscillator();
        osc.type = idx === 0 ? 'triangle' : 'sine';
        osc.frequency.value = f;
        osc.connect(filter);
        osc.start();
        activeNodes.push(osc);
      });
    }

    return mode;
  };

  const setVolume = (nextVol) => {
    const n = Number(nextVol);
    if (!Number.isFinite(n)) return volume;
    volume = Math.max(0, Math.min(1, n));
    if (masterGain) {
      masterGain.gain.setTargetAtTime(volume, ctx.currentTime, 0.04);
    }
    return volume;
  };

  const getState = () => ({ mode, volume });

  return { setMode, setVolume, stop, getState };
}
