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
    duration: 1.05,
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
    lenisInstance.scrollTo(el, { offset: -84, duration: 1.0 });
  } else {
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

export function refreshScrollTrigger() {
  ScrollTrigger.refresh();
}

export function animateHeroEntrance() {
  if (isReducedMotion()) return;
  const tl = gsap.timeline({ defaults: { ease: 'power4.out' } });
  tl.fromTo(
    '.hero-eyebrow',
    { y: 18, opacity: 0 },
    { y: 0, opacity: 1, duration: 0.65 }
  )
    .fromTo(
      '.hero-title-line',
      { y: 52, opacity: 0, skewY: 2 },
      { y: 0, opacity: 1, skewY: 0, duration: 0.9, stagger: 0.09 },
      '-=0.4'
    )
    .fromTo(
      '.hero-sub',
      { y: 20, opacity: 0 },
      { y: 0, opacity: 1, duration: 0.7 },
      '-=0.55'
    )
    .fromTo(
      '.hero-actions',
      { y: 18, opacity: 0 },
      { y: 0, opacity: 1, duration: 0.65 },
      '-=0.5'
    )
    .fromTo(
      '.hero-stats .stat-pill',
      { y: 16, opacity: 0 },
      { y: 0, opacity: 1, duration: 0.55, stagger: 0.07 },
      '-=0.45'
    );
}

export function animateLessonCards() {
  if (isReducedMotion()) return;
  const cards = gsap.utils.toArray('.lesson-card');
  if (!cards.length) return;
  gsap.set(cards, { y: 30, opacity: 0 });
  ScrollTrigger.batch(cards, {
    start: 'top 90%',
    once: true,
    onEnter: (batch) =>
      gsap.to(batch, {
        y: 0,
        opacity: 1,
        duration: 0.65,
        stagger: 0.06,
        ease: 'power3.out',
        clearProps: 'transform',
      }),
  });
}

export function animateViewSwap(viewEl) {
  if (!viewEl || isReducedMotion()) return;
  gsap.fromTo(
    viewEl,
    { opacity: 0, y: 16 },
    { opacity: 1, y: 0, duration: 0.45, ease: 'power3.out', clearProps: 'transform' }
  );
}

export function animateQuestionCard(el) {
  if (!el || isReducedMotion()) return;
  gsap.fromTo(
    el,
    { opacity: 0, y: 14 },
    { opacity: 1, y: 0, duration: 0.34, ease: 'power2.out', clearProps: 'transform' }
  );
}

export function initCustomCursor() {
  const isFinePointer = window.matchMedia('(pointer: fine)').matches;
  if (!isFinePointer || isReducedMotion()) return;

  const dot = document.querySelector('.cursor-dot');
  const ring = document.querySelector('.cursor-ring');
  if (!dot || !ring) return;

  document.body.classList.add('has-custom-cursor');

  let mx = window.innerWidth / 2;
  let my = window.innerHeight / 2;
  let rx = mx;
  let ry = my;

  window.addEventListener(
    'mousemove',
    (e) => {
      mx = e.clientX;
      my = e.clientY;
      dot.style.transform = `translate3d(${mx}px, ${my}px, 0)`;
    },
    { passive: true }
  );

  const follow = () => {
    rx += (mx - rx) * 0.16;
    ry += (my - ry) * 0.16;
    ring.style.transform = `translate3d(${rx}px, ${ry}px, 0)`;
    requestAnimationFrame(follow);
  };
  follow();

  // Hover expansion via delegation
  const interactiveSelector =
    'a, button, .lesson-card, .option-btn, .tf-btn, .palette-btn, .chip-btn, input, label.toggle-switch';

  document.addEventListener('pointerover', (e) => {
    if (e.target.closest(interactiveSelector)) {
      ring.classList.add('is-hover');
      dot.classList.add('is-hover');
    }
  });
  document.addEventListener('pointerout', (e) => {
    if (e.target.closest(interactiveSelector)) {
      ring.classList.remove('is-hover');
      dot.classList.remove('is-hover');
    }
  });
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
    btn.style.transform = `translate3d(${dx * 0.18}px, ${dy * 0.22}px, 0)`;
  });

  document.addEventListener('pointerout', (e) => {
    const btn = e.target.closest('.magnetic');
    if (!btn) return;
    btn.style.transform = '';
  });
}
