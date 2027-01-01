import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';

gsap.registerPlugin(ScrollTrigger);

let lenisInstance = null;
let scrollHandler = null;
let tickerBound = false;
let magneticBound = false;
let bookTiltBound = false;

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
    duration: 0.95,
    easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
    smoothWheel: true,
    touchMultiplier: 1.3,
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
    lenisInstance.scrollTo(el, { offset: -64, duration: 0.75 });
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

export function initChapterThemeSync() {
  return () => {};
}

export function animateViewSwap(viewEl) {
  if (!viewEl || isReducedMotion()) return;
  gsap.killTweensOf(viewEl);
  gsap.fromTo(
    viewEl,
    { y: 10 },
    { y: 0, duration: 0.26, ease: 'power2.out', clearProps: 'transform' }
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

export function animateShelfEntrance(rootEl = document) {
  if (isReducedMotion()) return;
  const books = rootEl.querySelectorAll('.shelf-book-slot');
  if (!books.length) return;
  gsap.killTweensOf(books);
  gsap.fromTo(
    books,
    { y: 14, opacity: 0.01 },
    {
      y: 0,
      opacity: 1,
      duration: 0.42,
      stagger: 0.032,
      ease: 'power2.out',
      clearProps: 'transform,opacity',
    }
  );
}

/**
 * Binds smooth 3D perspective tilt + metallic specular sheen sweep on physical shelf books.
 * Delegated once to document so re-renders stay leak-free.
 */
export function bindBookTilt() {
  if (bookTiltBound) return;
  const isFinePointer =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: fine)').matches;
  if (!isFinePointer || isReducedMotion()) return;
  bookTiltBound = true;

  let activeBook = null;

  const resetBook = (book) => {
    if (!book) return;
    book.style.setProperty('--rx', '0deg');
    book.style.setProperty('--ry', '0deg');
    book.style.setProperty('--gx', '50%');
    book.style.setProperty('--gy', '20%');
    book.classList.remove('is-tilting');
  };

  document.addEventListener('pointermove', (e) => {
    const book = e.target.closest('.shelf-book');
    if (!book) {
      if (activeBook) {
        resetBook(activeBook);
        activeBook = null;
      }
      return;
    }

    if (activeBook && activeBook !== book) {
      resetBook(activeBook);
    }
    activeBook = book;

    const rect = book.getBoundingClientRect();
    const nx = Math.min(1, Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const ny = Math.min(1, Math.max(0, (e.clientY - rect.top) / Math.max(1, rect.height)));

    const rotateY = (nx - 0.5) * 14;
    const rotateX = (0.5 - ny) * 8;

    book.classList.add('is-tilting');
    book.style.setProperty('--ry', `${rotateY.toFixed(2)}deg`);
    book.style.setProperty('--rx', `${rotateX.toFixed(2)}deg`);
    book.style.setProperty('--gx', `${(nx * 100).toFixed(1)}%`);
    book.style.setProperty('--gy', `${(ny * 100).toFixed(1)}%`);
  });

  document.addEventListener('pointerleave', () => {
    if (activeBook) {
      resetBook(activeBook);
      activeBook = null;
    }
  });

  document.addEventListener('pointerout', (e) => {
    const book = e.target.closest('.shelf-book');
    if (!book || book.contains(e.relatedTarget)) return;
    resetBook(book);
    if (activeBook === book) activeBook = null;
  });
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
