import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';

gsap.registerPlugin(ScrollTrigger);

let lenisInstance = null;
let scrollHandler = null;
let tickerBound = false;
let magneticBound = false;
let chapterThemeTriggers = [];

export function isReducedMotion() {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function initSmoothScroll(onScroll) {
  if (typeof onScroll === 'function') {
    scrollHandler = onScroll;
  }
  if (isReducedMotion()) return null;
  if (lenisInstance) return lenisInstance;

  lenisInstance = new Lenis({
    duration: 1.0,
    easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
    smoothWheel: true,
    touchMultiplier: 1.35,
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
    lenisInstance.scrollTo(el, { offset: -64, duration: 0.85 });
  } else {
    el.scrollIntoView({
      behavior: isReducedMotion() ? 'auto' : 'smooth',
      block: 'start',
    });
  }
}

export function refreshScrollTrigger() {
  ScrollTrigger.refresh();
}

function cleanupChapterThemeSync() {
  if (chapterThemeTriggers.length) {
    chapterThemeTriggers.forEach((st) => st.kill());
    chapterThemeTriggers = [];
  }
}

/**
 * Syncs the fixed top navbar tint with the active Shopify Editions chapter background
 * as the user scrolls Cobalt (#0824A8) -> Violet (#64079F) -> Emerald (#065F46) -> Midnight (#060919).
 */
export function initChapterThemeSync(
  sectionSelector = '.editions-chapter[data-theme-bg]',
  onThemeChange
) {
  cleanupChapterThemeSync();

  const sections = gsap.utils.toArray(sectionSelector);
  if (!sections.length) return () => {};

  let lastKey = '';
  const emit = (el) => {
    if (!el || typeof onThemeChange !== 'function') return;
    const bgHex = el.dataset.themeBg || '#0824A8';
    const chapterId = el.dataset.chapter || el.id || '';
    const key = `${bgHex}::${chapterId}`;
    if (key === lastKey) return;
    lastKey = key;
    onThemeChange(bgHex, chapterId);
  };

  sections.forEach((sectionEl) => {
    const st = ScrollTrigger.create({
      trigger: sectionEl,
      start: 'top 80px',
      end: 'bottom 80px',
      onEnter: () => emit(sectionEl),
      onEnterBack: () => emit(sectionEl),
    });
    chapterThemeTriggers.push(st);
  });

  // Immediately emit matching chapter on mount / return to home
  const active =
    sections.find((el) => {
      const r = el.getBoundingClientRect();
      return r.top <= 96 && r.bottom >= 96;
    }) || sections[0];
  emit(active);

  return cleanupChapterThemeSync;
}

export function animateViewSwap(viewEl) {
  if (!viewEl || isReducedMotion()) return;
  gsap.killTweensOf(viewEl);
  gsap.fromTo(
    viewEl,
    { y: 10 },
    { y: 0, duration: 0.28, ease: 'power2.out', clearProps: 'transform' }
  );
}

export function animateQuestionCard(el) {
  if (!el || isReducedMotion()) return;
  gsap.killTweensOf(el);
  gsap.fromTo(
    el,
    { y: 8 },
    { y: 0, duration: 0.22, ease: 'power2.out', clearProps: 'transform' }
  );
}

export function bindMagneticButtons() {
  if (magneticBound) return;
  const isFinePointer =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: fine)').matches;
  if (!isFinePointer || isReducedMotion()) return;
  magneticBound = true;

  document.addEventListener('pointermove', (e) => {
    const btn = e.target.closest('.magnetic');
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const dx = e.clientX - (rect.left + rect.width / 2);
    const dy = e.clientY - (rect.top + rect.height / 2);
    btn.style.transform = `translate3d(${(dx * 0.08).toFixed(2)}px, ${(dy * 0.1).toFixed(2)}px, 0)`;
  });

  document.addEventListener('pointerout', (e) => {
    const btn = e.target.closest('.magnetic');
    if (!btn || btn.contains(e.relatedTarget)) return;
    btn.style.transform = '';
  });
}
