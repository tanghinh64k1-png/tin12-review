import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';

gsap.registerPlugin(ScrollTrigger);

const DESKTOP_BREAKPOINT = 900;
const BEAT_THRESHOLDS = [0.22, 0.55, 0.82];
const BEAT_SCROLL_FRACTIONS = [0.02, 0.36, 0.68, 0.94];

let lenisInstance = null;
let scrollHandler = null;
let tickerBound = false;
let magneticBound = false;

let storyTriggers = [];
let storyTweens = [];
let storyResizeHandler = null;
let activeRunwaySelector = '.story-runway';
let activeShutterTimeline = null;

function isDesktopScrubMode() {
  return window.innerWidth >= DESKTOP_BREAKPOINT && !isReducedMotion();
}

function progressToBeat(progress) {
  if (progress < BEAT_THRESHOLDS[0]) return 0;
  if (progress < BEAT_THRESHOLDS[1]) return 1;
  if (progress < BEAT_THRESHOLDS[2]) return 2;
  return 3;
}

function clamp01(value) {
  return Math.max(0, Math.min(1, value));
}

function cleanupStoryScrubbing() {
  if (storyTweens.length) {
    storyTweens.forEach((tw) => tw.kill());
    storyTweens = [];
  }
  if (storyTriggers.length) {
    storyTriggers.forEach((st) => st.kill());
    storyTriggers = [];
  }
  if (storyResizeHandler) {
    window.removeEventListener('resize', storyResizeHandler);
    storyResizeHandler = null;
  }
}

export function isReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function initSmoothScroll(onScroll) {
  if (typeof onScroll === 'function') {
    scrollHandler = onScroll;
  }
  if (isReducedMotion()) return null;
  if (lenisInstance) return lenisInstance;

  lenisInstance = new Lenis({
    duration: 1.05,
    easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
    smoothWheel: true,
    touchMultiplier: 1.4,
  });

  lenisInstance.on('scroll', (e) => {
    ScrollTrigger.update();
    if (typeof scrollHandler === 'function') scrollHandler(e);
  });

  if (!tickerBound) {
    gsap.ticker.add((time) => {
      if (lenisInstance) lenisInstance.raf(time * 1000);
    });
    gsap.ticker.lagSmoothing(0);
    tickerBound = true;
  }

  return lenisInstance;
}

export function scrollToTop(immediate = false) {
  if (lenisInstance) {
    lenisInstance.scrollTo(0, { immediate });
  } else {
    window.scrollTo({ top: 0, behavior: immediate ? 'auto' : 'smooth' });
  }
}

export function scrollToSelector(selector) {
  const el = document.querySelector(selector);
  if (!el) return;
  if (lenisInstance) {
    lenisInstance.scrollTo(el, { offset: -84, duration: 0.9 });
  } else {
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

export function refreshScrollTrigger() {
  ScrollTrigger.refresh();
}

export function animateHeroEntrance() {
  if (isReducedMotion()) return;
  // Keep hero copy legible at rest (no opacity: 0 lock); subtle vertical settle only
  const lines = gsap.utils.toArray('.hero-title-line');
  if (!lines.length) return;
  gsap.killTweensOf(lines);
  gsap.from(lines, {
    y: 24,
    duration: 0.72,
    stagger: 0.075,
    ease: 'power3.out',
    clearProps: 'transform',
  });
}

export function initStoryScrubbing({
  runwaySelector = '.story-runway',
  onProgress,
  onChapterChange,
} = {}) {
  cleanupStoryScrubbing();
  activeRunwaySelector = runwaySelector || '.story-runway';

  let lastBeat = -1;
  let currentMode = null;

  const emitBeat = (beatIndex) => {
    const clamped = Math.max(0, Math.min(3, beatIndex));
    if (clamped === lastBeat) return;
    lastBeat = clamped;
    if (typeof onChapterChange === 'function') {
      onChapterChange(clamped);
    }
  };

  const emitProgress = (progress) => {
    const p = clamp01(progress);
    if (typeof onProgress === 'function') {
      onProgress(p);
    }
    emitBeat(progressToBeat(p));
  };

  const mountDesktop = () => {
    const runwayEl = document.querySelector(activeRunwaySelector);
    if (!runwayEl) return;

    const proxy = { p: 0 };
    const tween = gsap.fromTo(
      proxy,
      { p: 0 },
      {
        p: 1,
        ease: 'none',
        onUpdate: () => emitProgress(proxy.p),
        scrollTrigger: {
          trigger: runwayEl,
          start: 'top top',
          end: 'bottom bottom',
          scrub: 0.75,
          invalidateOnRefresh: true,
        },
      }
    );

    storyTweens.push(tween);
    if (tween.scrollTrigger) storyTriggers.push(tween.scrollTrigger);

    // Sync immediately with current scroll position on mount / return to #home
    const rect = runwayEl.getBoundingClientRect();
    const scrollable = runwayEl.offsetHeight - window.innerHeight;
    const initialProgress = scrollable > 0 ? clamp01(-rect.top / scrollable) : 0;
    lastBeat = -1;
    emitProgress(initialProgress);
  };

  const mountLightweight = () => {
    const beats = gsap.utils.toArray('.story-beat');
    if (!beats.length) {
      emitBeat(0);
      return;
    }

    beats.forEach((beatEl, domIdx) => {
      const parsed = parseInt(beatEl.dataset.beat ?? '', 10);
      const beatIndex = Number.isFinite(parsed) ? parsed : domIdx;

      const st = ScrollTrigger.create({
        trigger: beatEl,
        start: 'top 56%',
        end: 'bottom 44%',
        onEnter: () => emitBeat(beatIndex),
        onEnterBack: () => emitBeat(beatIndex),
      });
      storyTriggers.push(st);
    });

    const initial = beats.find((el) => {
      const r = el.getBoundingClientRect();
      return r.top <= window.innerHeight * 0.56 && r.bottom >= window.innerHeight * 0.25;
    });
    lastBeat = -1;
    if (initial) {
      const parsed = parseInt(initial.dataset.beat ?? '0', 10);
      emitBeat(Number.isFinite(parsed) ? parsed : 0);
    } else {
      emitBeat(0);
    }
  };

  const syncMode = () => {
    const nextMode = isDesktopScrubMode() ? 'desktop' : 'lightweight';
    if (nextMode === currentMode) return;
    currentMode = nextMode;

    if (storyTweens.length) {
      storyTweens.forEach((tw) => tw.kill());
      storyTweens = [];
    }
    if (storyTriggers.length) {
      storyTriggers.forEach((st) => st.kill());
      storyTriggers = [];
    }

    if (currentMode === 'desktop') {
      mountDesktop();
    } else {
      mountLightweight();
    }
  };

  syncMode();

  let resizeRaf = 0;
  storyResizeHandler = () => {
    if (resizeRaf) cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = 0;
      const nextMode = isDesktopScrubMode() ? 'desktop' : 'lightweight';
      if (nextMode !== currentMode) {
        syncMode();
        ScrollTrigger.refresh();
      }
    });
  };
  window.addEventListener('resize', storyResizeHandler, { passive: true });

  return () => {
    if (resizeRaf) cancelAnimationFrame(resizeRaf);
    cleanupStoryScrubbing();
  };
}

export function scrollToBeat(beatIndex) {
  const idx = Math.max(0, Math.min(BEAT_SCROLL_FRACTIONS.length - 1, Math.round(Number(beatIndex) || 0)));

  if (isDesktopScrubMode()) {
    const runwayEl = document.querySelector(activeRunwaySelector || '.story-runway');
    if (runwayEl) {
      const runwayTop = runwayEl.getBoundingClientRect().top + window.scrollY;
      const maxScroll = Math.max(0, runwayEl.offsetHeight - window.innerHeight);
      const targetY = runwayTop + maxScroll * BEAT_SCROLL_FRACTIONS[idx];

      if (lenisInstance) {
        lenisInstance.scrollTo(targetY, { duration: 1.0 });
      } else {
        window.scrollTo({ top: targetY, behavior: 'smooth' });
      }
      return;
    }
  }

  const targetBeat =
    document.querySelector(`.story-beat[data-beat="${idx}"]`) ||
    document.querySelectorAll('.story-beat')[idx];
  if (!targetBeat) return;

  if (lenisInstance) {
    lenisInstance.scrollTo(targetBeat, { offset: -72, duration: 0.7 });
  } else {
    targetBeat.scrollIntoView({
      behavior: isReducedMotion() ? 'auto' : 'smooth',
      block: 'start',
    });
  }
}

export function playViewTransition(onMidpoint) {
  const shutter = document.getElementById('view-shutter');
  if (!shutter || isReducedMotion()) {
    if (typeof onMidpoint === 'function') onMidpoint();
    return null;
  }

  if (activeShutterTimeline) {
    activeShutterTimeline.kill();
    activeShutterTimeline = null;
  }
  gsap.killTweensOf(shutter);

  let midpointFired = false;
  const runMidpoint = () => {
    if (midpointFired) return;
    midpointFired = true;
    if (typeof onMidpoint === 'function') {
      try {
        onMidpoint();
      } catch (err) {
        console.error('[view-shutter] midpoint callback failed:', err);
      }
    }
  };

  gsap.set(shutter, {
    autoAlpha: 0.92,
    yPercent: 100,
    pointerEvents: 'auto',
    willChange: 'transform, opacity',
  });

  const tl = gsap.timeline({
    onComplete: () => {
      gsap.set(shutter, {
        autoAlpha: 0,
        yPercent: 0,
        pointerEvents: 'none',
        clearProps: 'willChange',
      });
      if (activeShutterTimeline === tl) activeShutterTimeline = null;
    },
    onInterrupt: () => {
      gsap.set(shutter, {
        autoAlpha: 0,
        yPercent: 0,
        pointerEvents: 'none',
        clearProps: 'willChange',
      });
    },
  });

  // Crisp metallic shutter sweep in (0.16s), swap view hidden behind veil, lift out (0.22s)
  tl.to(shutter, {
    yPercent: 0,
    autoAlpha: 1,
    duration: 0.16,
    ease: 'power3.in',
  })
    .call(runMidpoint)
    .to(shutter, {
      yPercent: -100,
      autoAlpha: 0.88,
      duration: 0.22,
      ease: 'power3.out',
    });

  activeShutterTimeline = tl;
  return tl;
}

export function animateViewSwap(viewEl) {
  if (!viewEl || isReducedMotion()) return;
  gsap.killTweensOf(viewEl);
  gsap.fromTo(
    viewEl,
    { y: 10 },
    { y: 0, duration: 0.3, ease: 'power2.out', clearProps: 'transform' }
  );
}

export function animateQuestionCard(el) {
  if (!el || isReducedMotion()) return;
  gsap.killTweensOf(el);
  gsap.fromTo(
    el,
    { y: 8 },
    { y: 0, duration: 0.24, ease: 'power2.out', clearProps: 'transform' }
  );
}

// Preserved as a no-op so existing imports stay intact while keeping the native OS cursor
export function initCustomCursor() {
  return;
}

export function bindMagneticButtons() {
  if (magneticBound) return;
  const isFinePointer = window.matchMedia('(pointer: fine)').matches;
  if (!isFinePointer || isReducedMotion()) return;
  magneticBound = true;

  document.addEventListener('pointermove', (e) => {
    const btn = e.target.closest('.magnetic');
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const dx = e.clientX - (rect.left + rect.width / 2);
    const dy = e.clientY - (rect.top + rect.height / 2);
    btn.style.transform = `translate3d(${dx * 0.12}px, ${dy * 0.16}px, 0)`;
  });

  document.addEventListener('pointerout', (e) => {
    const btn = e.target.closest('.magnetic');
    if (!btn || btn.contains(e.relatedTarget)) return;
    btn.style.transform = '';
  });
}
