import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';

gsap.registerPlugin(ScrollTrigger);

let lenisInstance = null;

export function isReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function initSmoothScroll(onScroll) {
  if (isReducedMotion()) return null;
  if (lenisInstance) return lenisInstance;

  lenisInstance = new Lenis({
    duration: 1.0,
    easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
    smoothWheel: true,
    touchMultiplier: 1.4,
  });

  lenisInstance.on('scroll', (e) => {
    ScrollTrigger.update();
    if (onScroll) onScroll(e);
  });

  gsap.ticker.add((time) => {
    if (lenisInstance) lenisInstance.raf(time * 1000);
  });
  gsap.ticker.lagSmoothing(0);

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
  // Content stays visible at rest; subtle vertical settle only
  gsap.from('.hero-title-line', {
    y: 26,
    duration: 0.7,
    stagger: 0.07,
    ease: 'power3.out',
    clearProps: 'transform',
  });
}

export function animateLessonCards() {
  if (isReducedMotion()) return;
  const cards = gsap.utils.toArray('.lesson-card');
  if (!cards.length) return;
  // Never hide cards at opacity: 0 waiting for ScrollTrigger
  ScrollTrigger.batch(cards, {
    start: 'top 92%',
    once: true,
    onEnter: (batch) =>
      gsap.from(batch, {
        y: 12,
        duration: 0.45,
        stagger: 0.04,
        ease: 'power2.out',
        clearProps: 'transform',
      }),
  });
}

export function animateViewSwap(viewEl) {
  if (!viewEl || isReducedMotion()) return;
  gsap.fromTo(
    viewEl,
    { y: 10 },
    { y: 0, duration: 0.3, ease: 'power2.out', clearProps: 'transform' }
  );
}

export function animateQuestionCard(el) {
  if (!el || isReducedMotion()) return;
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
  const isFinePointer = window.matchMedia('(pointer: fine)').matches;
  if (!isFinePointer || isReducedMotion()) return;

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
    if (!btn) return;
    btn.style.transform = '';
  });
}
