import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';

gsap.registerPlugin(ScrollTrigger);

let lenisInstance = null;
let tickerBound = false;
let magneticBound = false;
let storyTriggers = [];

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
  // Content stays visible at rest; subtle vertical settle only (no opacity: 0 lock)
  const lines = gsap.utils.toArray('.hero-title-line');
  if (!lines.length) return;
  gsap.from(lines, {
    y: 26,
    duration: 0.72,
    stagger: 0.075,
    ease: 'power3.out',
    clearProps: 'transform',
  });
}

export function animateStoryChapters(onChapterChange) {
  // Clean up previous chapter triggers to prevent duplicate callbacks when returning to #home
  if (storyTriggers.length) {
    storyTriggers.forEach((st) => st.kill());
    storyTriggers = [];
  }

  const chapters = gsap.utils.toArray('.story-chapter');
  if (!chapters.length) return () => {};

  const reduced = isReducedMotion();
  let lastChapter = -1;

  const emitChapter = (idx) => {
    if (idx === lastChapter) return;
    lastChapter = idx;
    if (typeof onChapterChange === 'function') {
      onChapterChange(idx);
    }
  };

  chapters.forEach((chapter, domIdx) => {
    const parsed = parseInt(chapter.dataset.chapter ?? '', 10);
    const chapterIndex = Number.isFinite(parsed) ? parsed : domIdx;

    // Trigger chapter activation as user scrolls through each storytelling chapter
    const chapterTrigger = ScrollTrigger.create({
      trigger: chapter,
      start: 'top 56%',
      end: 'bottom 44%',
      onEnter: () => emitChapter(chapterIndex),
      onEnterBack: () => emitChapter(chapterIndex),
    });
    storyTriggers.push(chapterTrigger);

    // Subtle entrance motion on inner chapter elements WITHOUT hiding at opacity: 0 at rest
    if (!reduced && chapterIndex > 0) {
      const motionTargets = chapter.querySelectorAll(
        '.story-eyebrow, .story-heading, .story-lead, .subject-showcase-card, .home-today-card, .story-cta-row'
      );
      if (motionTargets.length) {
        const animTrigger = ScrollTrigger.create({
          trigger: chapter,
          start: 'top 84%',
          once: true,
          onEnter: () => {
            gsap.from(motionTargets, {
              y: 18,
              duration: 0.56,
              stagger: 0.045,
              ease: 'power2.out',
              clearProps: 'transform',
            });
          },
        });
        storyTriggers.push(animTrigger);
      }
    }
  });

  // Immediately report initial chapter matching current viewport scroll
  const initial = chapters.find((el) => {
    const r = el.getBoundingClientRect();
    return r.top <= window.innerHeight * 0.56 && r.bottom >= window.innerHeight * 0.25;
  });
  if (initial) {
    const parsed = parseInt(initial.dataset.chapter ?? '0', 10);
    emitChapter(Number.isFinite(parsed) ? parsed : 0);
  } else {
    emitChapter(0);
  }

  return () => {
    storyTriggers.forEach((st) => st.kill());
    storyTriggers = [];
  };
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
    if (!btn) return;
    btn.style.transform = '';
  });
}
