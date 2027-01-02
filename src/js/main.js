import '@fontsource/be-vietnam-pro/vietnamese-400.css';
import '@fontsource/be-vietnam-pro/vietnamese-500.css';
import '@fontsource/be-vietnam-pro/vietnamese-600.css';
import '@fontsource/be-vietnam-pro/vietnamese-700.css';
import '@fontsource/be-vietnam-pro/latin-400.css';
import '@fontsource/be-vietnam-pro/latin-500.css';
import '@fontsource/be-vietnam-pro/latin-600.css';
import '@fontsource/be-vietnam-pro/latin-700.css';
import '@fontsource/jetbrains-mono/vietnamese-400.css';
import '@fontsource/jetbrains-mono/vietnamese-500.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/jetbrains-mono/latin-500.css';
import '../styles/main.css';
import {
  SUBJECTS,
  getSubjectById,
  getAllQuestions,
  getQuestionsForSubject,
  getLessonsForSubject,
  getSubjectSummary,
} from '../data/subjects.js';
import {
  getWrongIds,
  recordQuestionOutcome,
  clearWrongIds,
  getLessonStats,
  updateLessonStats,
  getHistory,
  addHistoryEntry,
  clearHistory,
  getPrefs,
  savePrefs,
  formatTimeAgo,
  getCustomQuestions,
  addCustomQuestion,
  importCustomQuestions,
  deleteCustomQuestion,
  getTasks,
  addTask,
  updateTask,
  deleteTask,
  exportAllData,
  importAllData,
  getSrsCards,
  saveSrsCards,
  upsertSrsCard,
  setStorageWriteHook,
} from './storage.js';
import {
  DEFAULT_DESIRED_RETENTION,
  clampRetention,
  createSrsCard,
  previewRatingIntervals,
  rateSrsCard,
  recordSrsOutcome,
  migrateWrongIdsToSrs,
  rescheduleSrsCard,
  setSrsCardSuspended,
  getDueSrsCards,
  getUpcomingSrsCards,
  getCardRetrievability,
  buildForgettingCurvePoints,
  explainSrsCard,
  toLocalDateKey,
} from './srs.js';
import { buildDailyStudyPlan } from './studyScheduler.js';
import {
  DAY_META,
  formatDateKey,
  getWeekKey,
  getCurrentWeekDays,
  getTodayDate,
  getTomorrowDate,
  isTaskCompletedOnDate,
  toggleTaskOnDate,
  getTasksForDate,
  createTaskObject,
  parseSmartSchedule,
} from './planner.js';
import {
  getFilteredQuestions,
  createQuizSession,
  isQuestionAnswered,
  evaluateQuestion,
  gradeSession,
  formatDuration,
} from './quizEngine.js';
import {
  initSmoothScroll,
  scrollToTop,
  animateViewSwap,
  animateQuestionCard,
  animateShelfEntrance,
  bindBookTilt,
  bindMagneticButtons,
  runViewTransition,
} from './effects.js';
import { initPlannerDial } from './plannerScene.js';
import { initShelfShader } from './shelfShader.js';
import { buildAtlasGraphData, initAtlasCanvas } from './atlasGraph.js';
import { createFocusAudioController, triggerHaptic } from './focusAudio.js';
import { createTabSync } from './tabSync.js';
import { registerSW } from 'virtual:pwa-register';
import {
  escapeHtml,
  formatInlineCode,
  isSafeImageUrl,
  sanitizeTableHtml,
  sanitizeLevel,
  setSafeHtml,
  MAX_BACKUP_BYTES,
  MAX_BULK_JSON_BYTES,
  MAX_COVER_FILE_BYTES,
} from './security.js';
import { parseRouteHash } from './router.js';

const DEFAULT_ACCENT = '#e5e7eb';
const CUSTOM_COVERS_KEY = 'mthong_custom_covers_v1';
const PLANNER_COVER_PATH = './images/covers/lich-tuan.svg';

const SHELF_1_IDS = ['tin-hoc', 'toan', 'vat-li', 'hoa-hoc', 'sinh-hoc'];
const SHELF_2_IDS = ['ngu-van', 'lich-su', 'tieng-anh', 'gdqp-an'];

// ===== CUSTOM COVER OVERRIDES (localStorage) =====
function getCustomCovers() {
  try {
    const raw = localStorage.getItem(CUSTOM_COVERS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveCustomCovers(map) {
  try {
    localStorage.setItem(CUSTOM_COVERS_KEY, JSON.stringify(map || {}));
    return true;
  } catch {
    return false;
  }
}

function setCustomCover(subjectId, dataUrl) {
  const map = getCustomCovers();
  map[subjectId] = dataUrl;
  return saveCustomCovers(map);
}

function removeCustomCover(subjectId) {
  const map = getCustomCovers();
  if (!(subjectId in map)) return true;
  delete map[subjectId];
  return saveCustomCovers(map);
}

function getSubjectCoverSrc(subject) {
  const custom = getCustomCovers();
  const customVal = subject ? custom[subject.id] : null;
  if (customVal && isSafeImageUrl(customVal, { allowRelative: false, allowDataImage: true })) {
    return customVal;
  }
  if (subject?.cover) return subject.cover;
  return `./images/covers/${subject?.id || 'tin-hoc'}.svg`;
}

function compressCoverFileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    if (!file || typeof file.type !== 'string' || !file.type.startsWith('image/')) {
      reject(new Error('Tệp đã chọn không phải hình ảnh hợp lệ.'));
      return;
    }
    if (file.size > MAX_COVER_FILE_BYTES) {
      reject(new Error('Ảnh bìa vượt quá giới hạn 5 MB. Hãy chọn ảnh nhẹ hơn.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không thể đọc tệp ảnh.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Tệp đã chọn không phải hình ảnh hợp lệ.'));
      img.onload = () => {
        const maxW = 540;
        const maxH = 756;
        let { width, height } = img;
        const ratio = Math.min(1, maxW / Math.max(1, width), maxH / Math.max(1, height));
        width = Math.max(1, Math.round(width * ratio));
        height = Math.max(1, Math.round(height * ratio));

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Trình duyệt không hỗ trợ xử lý ảnh bìa.'));
          return;
        }
        ctx.fillStyle = '#101217';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.84));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

// ===== MUTABLE APP DATA =====
let customQuestions = getCustomQuestions();
let allQuestions = getAllQuestions(customQuestions);
let questionsById = new Map(allQuestions.map((q) => [q.id, q]));

const prefs = getPrefs();

const state = {
  view: 'home', // 'home' | 'subjects' | 'subject' | 'planner' | 'mistakes' | 'history' | 'quiz' | 'results'
  activeSubjectId: 'tin-hoc',
  pendingCoverSubjectId: null,
  subjectsFilter: 'all', // 'all' | 'full' | 'wrong'
  selectedLessonIdsBySubject: {}, // { [subjectId]: Set<lessonId> }
  composer: {
    mode: 'practice',
    type: 'all',
    level: 'all',
    count: '20',
    shuffleQuestions: prefs.shuffleQuestions ?? true,
    shuffleOptions: prefs.shuffleOptions ?? true,
  },
  homeTodayTab: 'today', // 'today' | 'tomorrow' (mobile tabs)
  studyBudgetMinutes: 45,
  questionShownAt: 0,
  questionShownKey: null,
  plannerViewMode: 'day', // 'day' | 'week'
  plannerSelectedDayIndex: null, // 0..6 (Mon..Sun), initialized to today on first render
  plannerQuickRecurring: false,
  plannerDialogMode: 'date', // 'date' | 'recurring'
  plannerDialogRecurringDays: new Set([1, 3, 5]), // T2-T4-T6 default
  mistakesSubjectFilter: 'all', // 'all' | subjectId
  mistakesExpandedLessons: new Set(), // lessonIds showing all items instead of first 5
  historySubjectFilter: 'all', // 'all' | subjectId
  session: null,
  lastResult: null,
  reviewFilter: 'all', // 'all' | 'wrong'
  timerId: null,
  drawerOpen: false,
  homeMountedOnce: false,
};

// ===== HELPERS =====
function refreshQuestionBank() {
  customQuestions = getCustomQuestions();
  allQuestions = getAllQuestions(customQuestions);
  questionsById = new Map(allQuestions.map((q) => [q.id, q]));
}

function getSelectedLessonSet(subjectId) {
  const lessons = getLessonsForSubject(subjectId, customQuestions);
  if (!state.selectedLessonIdsBySubject[subjectId]) {
    state.selectedLessonIdsBySubject[subjectId] = new Set(lessons.map((l) => l.id));
  } else {
    const validIds = new Set(lessons.map((l) => l.id));
    for (const id of [...state.selectedLessonIdsBySubject[subjectId]]) {
      if (!validIds.has(id)) state.selectedLessonIdsBySubject[subjectId].delete(id);
    }
  }
  return state.selectedLessonIdsBySubject[subjectId];
}

function isCodeLikeOption(text = '') {
  const t = text.trim();
  return t.includes('\n') || (/^<[^>]+>/.test(t) && t.length > 10) || /\{[^}]*:[^}]*\}/.test(t);
}

function hexToRgba(hex, alpha) {
  const clean = String(hex || DEFAULT_ACCENT).replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return `rgba(229, 231, 235, ${alpha})`;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function getContrastInk(hex) {
  const clean = String(hex || DEFAULT_ACCENT).replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return '#050507';
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.55 ? '#050507' : '#ffffff';
}

function subjectStyleVars(accent) {
  return `--subject-accent:${accent};--subject-accent-soft:${hexToRgba(accent, 0.15)};--subject-accent-border:${hexToRgba(accent, 0.45)};--subject-accent-ink:${getContrastInk(accent)};`;
}

function showToast(message) {
  const stack = document.getElementById('toast-stack');
  if (!stack) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  stack.appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

function levelLabel(level) {
  if (level === 'B') return 'Biết';
  if (level === 'H') return 'Hiểu';
  if (level === 'V') return 'Vận dụng';
  return 'Hỗn hợp';
}

function getCheckSvg() {
  return `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>`;
}

function getTrashSvg() {
  return `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2m-9 0 1 14h8l1-14"/></svg>`;
}

function renderBookFallbackHtml({ kicker, title, meta, accent }) {
  return `
    <div class="shelf-book-fallback" style="--book-accent:${escapeHtml(accent || '#d4d8e0')}">
      <span class="shelf-book-fallback-kicker">${escapeHtml(kicker)}</span>
      <div>
        <div class="shelf-book-fallback-bar"></div>
        <div class="shelf-book-fallback-title">${escapeHtml(title)}</div>
      </div>
      <span class="shelf-book-fallback-meta">${escapeHtml(meta)}</span>
    </div>
  `;
}

function wireCoverFallbacks(rootEl) {
  if (!rootEl) return;
  rootEl.querySelectorAll('img[data-cover-fallback]').forEach((img) => {
    const applyFallback = () => {
      if (img.dataset.fallbackApplied === '1') return;
      img.dataset.fallbackApplied = '1';
      const parent = img.parentElement;
      if (!parent) return;
      const kicker = img.dataset.fbKicker || 'SGK LỚP 12';
      const title = img.dataset.fbTitle || img.alt || 'Sách giáo khoa';
      const meta = img.dataset.fbMeta || '';
      const accent = img.dataset.fbAccent || '#d4d8e0';
      img.remove();
      parent.insertAdjacentHTML('afterbegin', renderBookFallbackHtml({ kicker, title, meta, accent }));
    };
    img.addEventListener('error', applyFallback, { once: true });
    if (img.complete && img.naturalWidth === 0) {
      applyFallback();
    }
  });
}

function askConfirm({ title = 'Xác nhận', message = '', confirmLabel = 'Xác nhận', cancelLabel = 'Hủy', danger = false }) {
  const dialog = document.getElementById('confirm-dialog');
  if (!dialog || typeof dialog.showModal !== 'function') {
    return Promise.resolve(window.confirm(message));
  }
  document.getElementById('confirm-dialog-title').textContent = title;
  document.getElementById('confirm-dialog-message').textContent = message;
  const okBtn = document.getElementById('confirm-dialog-ok');
  const cancelBtn = document.getElementById('confirm-dialog-cancel');
  okBtn.textContent = confirmLabel;
  cancelBtn.textContent = cancelLabel;
  okBtn.className = danger ? 'btn-danger' : 'btn-primary';

  return new Promise((resolve) => {
    const cleanup = (result) => {
      okBtn.removeEventListener('click', onOk);
      cancelBtn.removeEventListener('click', onCancel);
      dialog.removeEventListener('cancel', onCancel);
      if (dialog.open) dialog.close();
      resolve(result);
    };
    const onOk = () => cleanup(true);
    const onCancel = (e) => {
      if (e) e.preventDefault();
      cleanup(false);
    };
    okBtn.addEventListener('click', onOk);
    cancelBtn.addEventListener('click', onCancel);
    dialog.addEventListener('cancel', onCancel);
    dialog.showModal();
  });
}

function setDocumentAccent(hex = DEFAULT_ACCENT) {
  const root = document.documentElement;
  root.style.setProperty('--accent', hex);
  root.style.setProperty('--accent-soft', hexToRgba(hex, 0.14));
  root.style.setProperty('--accent-border', hexToRgba(hex, 0.45));
  root.style.setProperty('--accent-ink', getContrastInk(hex));
}

function updateBadges() {
  const wrongCount = getWrongIds().filter((id) => questionsById.has(id)).length;
  const navBadge = document.getElementById('nav-wrong-count');
  if (navBadge) {
    navBadge.textContent = String(wrongCount);
    navBadge.classList.toggle('is-zero', wrongCount === 0);
  }
  const totalQEl = document.getElementById('drawer-total-questions');
  if (totalQEl) totalQEl.textContent = `${allQuestions.length} câu hỏi`;
}

// ===== NAVIGATION DRAWER =====
function renderDrawerSubjects() {
  const list = document.getElementById('drawer-subjects-list');
  if (!list) return;
  list.innerHTML = SUBJECTS.map((s) => {
    const sum = getSubjectSummary(s.id, customQuestions);
    return `
      <button type="button" class="drawer-subject-item" data-drawer-subject="${s.id}">
        <span class="drawer-subject-name">
          <span class="drawer-subject-dot" style="--dot-color:${s.accent}" aria-hidden="true"></span>
          <span>${escapeHtml(s.name)}</span>
        </span>
        <span class="drawer-subject-cnt">${sum.totalCount}</span>
      </button>
    `;
  }).join('');

  list.querySelectorAll('[data-drawer-subject]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!(await confirmLeaveQuizIfNeeded())) return;
      closeNavDrawer();
      navigateToView('subject', { subjectId: btn.dataset.drawerSubject });
    });
  });
}

function openNavDrawer() {
  const drawer = document.getElementById('nav-drawer');
  const backdrop = document.getElementById('drawer-backdrop');
  const toggleBtn = document.getElementById('btn-menu-open');
  const mainEl = document.getElementById('app-main');
  if (!drawer || !backdrop) return;
  renderDrawerSubjects();
  updateBadges();
  state.drawerOpen = true;
  if (mainEl) mainEl.inert = true;
  backdrop.hidden = false;
  drawer.hidden = false;
  requestAnimationFrame(() => drawer.classList.add('is-open'));
  toggleBtn?.setAttribute('aria-expanded', 'true');
  document.getElementById('btn-menu-close')?.focus();
}

function closeNavDrawer({ restoreFocus = true } = {}) {
  const drawer = document.getElementById('nav-drawer');
  const backdrop = document.getElementById('drawer-backdrop');
  const toggleBtn = document.getElementById('btn-menu-open');
  const mainEl = document.getElementById('app-main');
  if (!drawer || !backdrop) return;
  const wasOpen = state.drawerOpen;
  state.drawerOpen = false;
  if (mainEl) mainEl.inert = false;
  drawer.classList.remove('is-open');
  backdrop.hidden = true;
  toggleBtn?.setAttribute('aria-expanded', 'false');
  setTimeout(() => {
    if (!state.drawerOpen) drawer.hidden = true;
  }, 280);
  if (wasOpen && restoreFocus) {
    toggleBtn?.focus();
  }
}

async function confirmLeaveQuizIfNeeded() {
  if (state.view === 'quiz' && state.session && !state.session.isSubmitted) {
    const ok = await askConfirm({
      title: 'Rời bài đang làm?',
      message: 'Bài đang làm sẽ không được lưu vào lịch sử làm bài.',
      confirmLabel: 'Rời bài',
      cancelLabel: 'Làm tiếp',
      danger: true,
    });
    if (!ok) return false;
    stopTimer();
  }
  return true;
}

// ===== TIMER =====
function stopTimer() {
  if (state.timerId) {
    clearInterval(state.timerId);
    state.timerId = null;
  }
}

function startTimer() {
  stopTimer();
  const s = state.session;
  const timerBox = document.getElementById('quiz-timer');
  const timerText = document.getElementById('quiz-timer-text');
  if (!s || s.mode !== 'exam' || s.durationSeconds <= 0) {
    if (timerBox) timerBox.hidden = true;
    return;
  }
  timerBox.hidden = false;
  const renderTime = () => {
    timerText.textContent = formatDuration(s.remainingSeconds);
    timerBox.classList.toggle('is-urgent', s.remainingSeconds <= 60);
  };
  renderTime();

  state.timerId = setInterval(() => {
    if (!state.session || state.session.isSubmitted) {
      stopTimer();
      return;
    }
    state.session.remainingSeconds -= 1;
    renderTime();
    if (state.session.remainingSeconds <= 0) {
      stopTimer();
      showToast('Hết giờ làm bài. Hệ thống tự động nộp bài.');
      submitQuiz();
    }
  }, 1000);
}

// ===== HASH ROUTING & VIEW CONTROLLER =====
function parseHash() {
  return parseRouteHash(
    window.location.hash,
    SUBJECTS.map((s) => s.id)
  );
}

let shelfShaderController = null;
let atlasController = null;
const focusAudio = createFocusAudioController();
const focusState = {
  timerId: null,
  running: false,
  totalSec: 25 * 60,
  remainingSec: 25 * 60,
  phase: 'Tập trung',
};

function navigateToView(nextView, opts = {}) {
  const prevView = state.view;
  const targetSubjId = opts.subjectId || state.activeSubjectId;
  const openingBook = prevView === 'home' && nextView === 'subject';
  const closingBook = prevView === 'subject' && nextView === 'home';

  if (openingBook || closingBook) {
    let sourceEl = null;
    const vt = runViewTransition(() => switchView(nextView, opts), {
      onBefore() {
        sourceEl = openingBook
          ? document.querySelector(`.shelf-book[data-shelf-subject="${targetSubjId}"] .shelf-book-face`)
          : document.querySelector('.workspace-cover-frame');
        if (sourceEl) sourceEl.style.viewTransitionName = 'active-book-cover';
      },
      onAfter() {
        if (sourceEl) sourceEl.style.viewTransitionName = '';
        const destEl = openingBook
          ? document.querySelector('.workspace-cover-frame')
          : document.querySelector(`.shelf-book[data-shelf-subject="${targetSubjId}"] .shelf-book-face`);
        if (destEl) destEl.style.viewTransitionName = 'active-book-cover';
        sourceEl = destEl;
      },
    });
    if (vt && typeof vt === 'object' && vt.finished?.finally) {
      vt.finished.finally(() => {
        if (sourceEl) sourceEl.style.viewTransitionName = '';
        document.querySelectorAll('[style*="active-book-cover"]').forEach((el) => {
          el.style.viewTransitionName = '';
        });
      });
    } else if (sourceEl) {
      sourceEl.style.viewTransitionName = '';
    }
  } else {
    switchView(nextView, opts);
  }
}

function switchView(nextView, { subjectId = null, pushHash = true } = {}) {
  if (nextView === 'subject') {
    const resolved = getSubjectById(subjectId || state.activeSubjectId) || SUBJECTS[0];
    state.activeSubjectId = resolved.id;
  }
  const prevView = state.view;
  state.view = nextView;

  if (prevView === 'planner' && nextView !== 'planner') {
    plannerDial?.pause();
  }
  if (prevView === 'home' && nextView !== 'home') {
    shelfShaderController?.pause();
  }
  if (prevView === 'atlas' && nextView !== 'atlas') {
    atlasController?.destroy();
    atlasController = null;
  }

  const isHome = nextView === 'home';
  document.body.classList.toggle('is-home', isHome);
  document.body.classList.toggle('is-quiz-focus', nextView === 'quiz');
  const siteHeader = document.getElementById('site-header');
  if (siteHeader) {
    siteHeader.classList.toggle('is-workspace', !isHome);
  }

  // Stable Header CTA — ALWAYS labeled "Lịch tuần" (never morphs into back button)
  const headerCta = document.getElementById('btn-nav-planner');
  if (headerCta) {
    headerCta.textContent = 'Lịch tuần';
    headerCta.classList.toggle('is-subtle', !isHome && nextView !== 'planner');
    headerCta.classList.toggle('is-active', nextView === 'planner');
    headerCta.setAttribute('aria-current', nextView === 'planner' ? 'page' : 'false');
    headerCta.dataset.headerAction = 'planner';
  }

  const nextHash = nextView === 'subject' ? `#subject/${state.activeSubjectId}` : `#${nextView}`;
  if (pushHash && window.location.hash !== nextHash) {
    history.pushState({ view: nextView, subjectId: state.activeSubjectId }, '', nextHash);
  }

  document.querySelectorAll('.view').forEach((v) => v.classList.remove('is-active'));
  const target = document.getElementById(`view-${nextView}`);
  if (target) {
    target.classList.add('is-active');
    if (!isHome) animateViewSwap(target);
  }

  // Highlight drawer link (both `subjects` and `subject` keep `9 Môn học` active)
  const navKey = nextView === 'subject' ? 'subjects' : nextView;
  document.querySelectorAll('.drawer-link[data-nav]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.nav === navKey);
  });

  if (isHome) {
    setDocumentAccent(DEFAULT_ACCENT);
    renderHomeView();
    scrollToTop(true);
    if (!state.homeMountedOnce) {
      animateShelfEntrance(document.getElementById('sgk-gallery'));
      state.homeMountedOnce = true;
    }
    if (!shelfShaderController) {
      shelfShaderController = initShelfShader(document.querySelectorAll('#sgk-gallery .shelf-plank'));
    } else {
      shelfShaderController.resume();
    }
  } else {
    if (nextView === 'subject') {
      const subject = getSubjectById(state.activeSubjectId);
      setDocumentAccent(subject?.accent || DEFAULT_ACCENT);
    } else if (nextView === 'quiz' && state.session?.subjectId) {
      const subject = getSubjectById(state.session.subjectId);
      setDocumentAccent(subject?.accent || DEFAULT_ACCENT);
    } else {
      setDocumentAccent(DEFAULT_ACCENT);
    }
    scrollToTop(true);
  }

  if (nextView === 'subjects') renderSubjectsHubView();
  if (nextView === 'subject') renderSubjectWorkspaceView();
  if (nextView === 'atlas') renderAtlasView();
  if (nextView === 'planner') {
    ensurePlannerDial();
    renderPlannerView();
    plannerDial?.resume();
  }
  if (nextView === 'mistakes') renderMistakesView();
  if (nextView === 'history') renderHistoryView();

  updateBadges();
  bindMagneticButtons();
  bindBookTilt();
}

function handleHashChange() {
  const { view, subjectId, canonicalHash, needsRedirect } = parseHash();

  if (view === 'quiz' && !state.session) {
    history.replaceState({ view: 'home', subjectId: null }, '', '#home');
    switchView('home', { pushHash: false });
    return;
  }
  if (view === 'results' && !state.lastResult) {
    history.replaceState({ view: 'home', subjectId: null }, '', '#home');
    switchView('home', { pushHash: false });
    return;
  }

  if (needsRedirect) {
    history.replaceState({ view, subjectId }, '', canonicalHash);
  }

  if (view === state.view && (view !== 'subject' || subjectId === state.activeSubjectId)) {
    return;
  }

  if (state.view === 'quiz' && view !== 'quiz' && state.session && !state.session.isSubmitted) {
    stopTimer();
  }
  switchView(view, { subjectId, pushHash: false });
}

// ===== HOME VIEW — 2-SHELF WALL GALLERY (5 + 5 COVERS) =====
function buildShelfItemDescriptor(id, wrongSet) {
  if (id === 'lich-tuan') {
    const tasks = getTasks();
    const todayTasks = getTasksForDate(tasks, getTodayDate());
    const todayDone = todayTasks.filter((t) => isTaskCompletedOnDate(t, getTodayDate())).length;
    return {
      key: 'lich-tuan',
      target: 'planner',
      subjectId: null,
      title: 'Sổ tay Lịch tuần',
      shortTitle: 'Lịch tuần',
      meta: todayTasks.length ? `${todayDone}/${todayTasks.length} hôm nay` : 'T2–CN · Lặp tuần',
      cover: PLANNER_COVER_PATH,
      kicker: 'SỔ TAY · LỚP 12',
      accent: '#d4d8e0',
      wrongCount: 0,
      ariaLabel: 'Mở Sổ tay Lịch tuần',
    };
  }

  const subject = getSubjectById(id);
  if (!subject) return null;
  const sum = getSubjectSummary(subject.id, customQuestions);
  const qs = getQuestionsForSubject(subject.id, customQuestions);
  const wrongCount = qs.filter((q) => wrongSet.has(q.id)).length;

  return {
    key: subject.id,
    target: 'subject',
    subjectId: subject.id,
    title: subject.name,
    shortTitle: subject.name,
    meta: `${sum.totalCount} câu`,
    cover: getSubjectCoverSrc(subject),
    kicker: 'SGK · LỚP 12',
    accent: subject.accent,
    wrongCount,
    ariaLabel: `Mở môn ${subject.name} — ${sum.totalCount} câu hỏi${wrongCount > 0 ? `, ${wrongCount} câu sai` : ''}`,
  };
}

function renderShelfUnit(unitId, rowId, items) {
  const unit = document.getElementById(unitId);
  const row = document.getElementById(rowId);
  if (!unit || !row) return;

  row.innerHTML = items
    .map(
      (item) => `
      <div class="shelf-book-slot">
        <div class="shelf-book-wrap">
          <button
            type="button"
            class="shelf-book"
            data-shelf-target="${item.target}"
            ${item.subjectId ? `data-shelf-subject="${item.subjectId}"` : ''}
            aria-label="${escapeHtml(item.ariaLabel)}"
          >
            <span class="shelf-book-face">
              <img
                class="shelf-book-img"
                src="${escapeHtml(item.cover)}"
                alt="${escapeHtml(item.title)}"
                loading="eager"
                decoding="async"
                draggable="false"
                data-cover-fallback="1"
                data-fb-kicker="${escapeHtml(item.kicker)}"
                data-fb-title="${escapeHtml(item.title)}"
                data-fb-meta="${escapeHtml(item.meta)}"
                data-fb-accent="${escapeHtml(item.accent)}"
              />
            </span>
            ${
              item.wrongCount > 0
                ? `<span class="shelf-book-badge is-wrong" title="${item.wrongCount} câu sai cần ôn">${item.wrongCount}</span>`
                : ''
            }
          </button>
        </div>
        <span class="shelf-book-ledge" aria-hidden="true"></span>
        <div class="shelf-book-slot-caption">
          <span class="shelf-label-name">${escapeHtml(item.shortTitle)}</span>
          <span class="shelf-label-meta">${escapeHtml(item.meta)}</span>
        </div>
      </div>
    `
    )
    .join('');

  // Ensure the desktop/tablet label grid sits cleanly right below the metallic plank
  let labelsRow = unit.querySelector('.shelf-labels');
  if (!labelsRow) {
    labelsRow = document.createElement('div');
    labelsRow.className = 'shelf-labels';
    unit.appendChild(labelsRow);
  }
  labelsRow.innerHTML = items
    .map(
      (item) => `
      <div class="shelf-label-btn" aria-hidden="true">
        <span class="shelf-label-name">${escapeHtml(item.shortTitle)}</span>
        <span class="shelf-label-meta">${escapeHtml(item.meta)}</span>
      </div>
    `
    )
    .join('');

  unit.querySelectorAll('[data-shelf-target]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.shelfTarget;
      if (target === 'planner') navigateToView('planner');
      else navigateToView('subject', { subjectId: btn.dataset.shelfSubject });
    });
  });

  wireCoverFallbacks(row);
}

function renderHomeShelves() {
  const pill = document.getElementById('gallery-meta-pill');
  if (pill) {
    pill.textContent = `${SUBJECTS.length} SGK · ${allQuestions.length} câu · Lịch tuần`;
  }

  const wrongSet = new Set(getWrongIds().filter((id) => questionsById.has(id)));
  const shelf1Items = SHELF_1_IDS.map((id) => buildShelfItemDescriptor(id, wrongSet)).filter(Boolean);
  const shelf2Items = [...SHELF_2_IDS, 'lich-tuan']
    .map((id) => buildShelfItemDescriptor(id, wrongSet))
    .filter(Boolean);

  renderShelfUnit('shelf-unit-1', 'shelf-row-1', shelf1Items);
  renderShelfUnit('shelf-unit-2', 'shelf-row-2', shelf2Items);
}

function renderCompactTaskRows(list, dateObj, dateKey) {
  if (!list.length) {
    return `<div class="htc-empty">Chưa có việc nào cho ngày này.</div>`;
  }
  return list
    .map((task) => {
      const done = isTaskCompletedOnDate(task, dateObj);
      const subj = task.subjectId ? getSubjectById(task.subjectId) : null;
      return `
        <div class="htc-task-row ${done ? 'is-done' : ''}">
          <button
            type="button"
            class="htc-task-check"
            data-home-toggle-task="${escapeHtml(task.id)}"
            data-date-key="${dateKey}"
            aria-label="${done ? 'Đánh dấu chưa xong' : 'Đánh dấu hoàn thành'}: ${escapeHtml(task.title)}"
          >
            ${done ? getCheckSvg() : ''}
          </button>
          <div class="htc-task-body">
            <div class="htc-task-title">${escapeHtml(task.title)}</div>
            <div class="htc-task-meta">
              ${task.time ? `<span class="planner-time-chip">${escapeHtml(task.time)}</span>` : ''}
              <span class="task-chip" style="--chip-color:${subj ? subj.accent : '#8e95a6'}">
                <span class="task-chip-dot" aria-hidden="true"></span>
                ${escapeHtml(subj ? subj.shortName : 'Chung')}
              </span>
              ${task.recurring ? '<span class="task-chip is-recurring">Lặp tuần</span>' : ''}
            </div>
          </div>
        </div>
      `;
    })
    .join('');
}

function renderHomeTodayCard() {
  const container = document.getElementById('home-today-card');
  if (!container) return;

  const tasks = getTasks();
  const todayDate = getTodayDate();
  const tomorrowDate = getTomorrowDate();
  const todayKey = formatDateKey(todayDate);
  const tomorrowKey = formatDateKey(tomorrowDate);
  const desiredRetention = getPrefs().desiredRetention ?? DEFAULT_DESIRED_RETENTION;
  const dueSrsCount = getDueSrsCards(getSrsCards(), questionsById, todayDate, desiredRetention).length;

  const fmtDM = (d) =>
    `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;

  const todayTasks = getTasksForDate(tasks, todayDate);
  const todayDone = todayTasks.filter((t) => isTaskCompletedOnDate(t, todayDate)).length;
  const tomorrowTasks = getTasksForDate(tasks, tomorrowDate);
  const tomorrowDone = tomorrowTasks.filter((t) => isTaskCompletedOnDate(t, tomorrowDate)).length;
  const recurringCount = tasks.filter((t) => t.recurring).length;
  const isTodayTab = state.homeTodayTab === 'today';

  setSafeHtml(container, `
    <div class="htc-head">
      <div class="htc-head-left">
        <h2 class="htc-title">Việc Hôm nay &amp; Ngày mai</h2>
        <span class="htc-meta">${todayDone}/${todayTasks.length} xong hôm nay · ${recurringCount} lặp tuần</span>
        ${
          dueSrsCount > 0
            ? `<button type="button" class="htc-srs-pill" id="btn-home-srs-due">${dueSrsCount} câu FSRS đến hạn →</button>`
            : ''
        }
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button type="button" class="btn-ghost-sm" id="btn-home-study-plan">Hôm nay học gì?</button>
        <button type="button" class="btn-secondary" id="btn-home-open-planner">Mở lịch cả tuần →</button>
      </div>
    </div>

    <div class="htc-mobile-tabs" role="tablist" aria-label="Chọn hôm nay hoặc ngày mai">
      <button type="button" class="htc-mobile-tab ${isTodayTab ? 'is-active' : ''}" data-htab="today" role="tab" aria-selected="${isTodayTab}">
        Hôm nay (${todayTasks.length})
      </button>
      <button type="button" class="htc-mobile-tab ${!isTodayTab ? 'is-active' : ''}" data-htab="tomorrow" role="tab" aria-selected="${!isTodayTab}">
        Ngày mai (${tomorrowTasks.length})
      </button>
    </div>

    <div class="htc-cols">
      <div class="htc-col ${isTodayTab ? 'is-mobile-active' : ''}">
        <div class="htc-col-head">
          <span class="htc-col-label">
            <span class="htc-col-dot" aria-hidden="true"></span>
            <span>Hôm nay · ${fmtDM(todayDate)}</span>
          </span>
          <span class="htc-col-count">${todayDone}/${todayTasks.length}</span>
        </div>
        <div class="htc-task-list">
          ${renderCompactTaskRows(todayTasks, todayDate, todayKey)}
        </div>
      </div>

      <div class="htc-col ${!isTodayTab ? 'is-mobile-active' : ''}">
        <div class="htc-col-head">
          <span class="htc-col-label">
            <span class="htc-col-dot is-tomorrow" aria-hidden="true"></span>
            <span>Ngày mai · ${fmtDM(tomorrowDate)}</span>
          </span>
          <span class="htc-col-count">${tomorrowDone}/${tomorrowTasks.length}</span>
        </div>
        <div class="htc-task-list">
          ${renderCompactTaskRows(tomorrowTasks, tomorrowDate, tomorrowKey)}
        </div>
      </div>
    </div>

    <form class="htc-quick-form" id="home-quick-task-form">
      <input
        type="text"
        id="home-quick-task-title"
        class="htc-input htc-input-title"
        placeholder="Thêm nhanh việc cần làm..."
        required
      />
      <select id="home-quick-task-day" class="htc-input" aria-label="Chọn ngày">
        <option value="${todayKey}" ${isTodayTab ? 'selected' : ''}>Hôm nay</option>
        <option value="${tomorrowKey}" ${!isTodayTab ? 'selected' : ''}>Ngày mai</option>
      </select>
      <select id="home-quick-task-subject" class="htc-input" aria-label="Chọn môn học">
        <option value="">Chung</option>
        ${SUBJECTS.map((s) => `<option value="${s.id}">${escapeHtml(s.name)}</option>`).join('')}
      </select>
      <button type="submit" class="htc-submit">+ Thêm</button>
    </form>
  `);

  document.getElementById('btn-home-open-planner')?.addEventListener('click', () => {
    navigateToView('planner');
  });
  document.getElementById('btn-home-study-plan')?.addEventListener('click', () => {
    navigateToView('planner');
  });
  document.getElementById('btn-home-srs-due')?.addEventListener('click', () => {
    navigateToView('mistakes');
  });

  container.querySelectorAll('[data-htab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.homeTodayTab = btn.dataset.htab;
      renderHomeTodayCard();
    });
  });

  container.querySelectorAll('[data-home-toggle-task]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.homeToggleTask;
      const dateKey = btn.dataset.dateKey;
      const dateObj = dateKey === tomorrowKey ? tomorrowDate : todayDate;
      const target = getTasks().find((t) => t.id === id);
      if (!target) return;
      const updated = toggleTaskOnDate(target, dateObj);
      updateTask(id, { completions: updated.completions });
      renderHomeTodayCard();
      renderHomeShelves();
    });
  });

  document.getElementById('home-quick-task-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const titleEl = document.getElementById('home-quick-task-title');
    const dayEl = document.getElementById('home-quick-task-day');
    const subjEl = document.getElementById('home-quick-task-subject');
    const title = titleEl?.value.trim();
    if (!title) return;
    const chosenDate = dayEl?.value || todayKey;
    const newTask = createTaskObject({
      title,
      subjectId: subjEl?.value || null,
      recurring: false,
      date: chosenDate,
    });
    addTask(newTask);
    state.homeTodayTab = chosenDate === tomorrowKey ? 'tomorrow' : 'today';
    renderHomeTodayCard();
    renderHomeShelves();
    showToast(`Đã thêm vào ${chosenDate === tomorrowKey ? 'Ngày mai' : 'Hôm nay'}.`);
  });
}

function renderHomeView() {
  renderHomeShelves();
  renderHomeTodayCard();
}

// ===== 9 SUBJECTS HUB VIEW =====
function renderSubjectsHubView() {
  const container = document.getElementById('subjects-content');
  if (!container) return;

  const stats = getLessonStats();
  const wrongSet = new Set(getWrongIds());
  const totalWrong = allQuestions.filter((q) => wrongSet.has(q.id)).length;
  const totalLessons = SUBJECTS.reduce((acc, s) => acc + getSubjectSummary(s.id, customQuestions).lessonCount, 0);

  const enriched = SUBJECTS.map((subject, idx) => {
    const lessons = getLessonsForSubject(subject.id, customQuestions);
    const qs = getQuestionsForSubject(subject.id, customQuestions);
    const sum = getSubjectSummary(subject.id, customQuestions);
    const wrongCount = qs.filter((q) => wrongSet.has(q.id)).length;
    const customCount = customQuestions.filter((q) => q.subjectId === subject.id).length;
    const avgBest = lessons.length
      ? Math.round(lessons.reduce((a, l) => a + (stats[l.id]?.bestPercent || 0), 0) / lessons.length)
      : 0;
    return { subject, idx, sum, wrongCount, customCount, avgBest };
  });

  const filtered = enriched.filter((item) => {
    if (state.subjectsFilter === 'full') return item.subject.hasFullBank;
    if (state.subjectsFilter === 'wrong') return item.wrongCount > 0;
    return true;
  });

  container.innerHTML = `
    <div class="section-head">
      <div>
        <span class="section-kicker">TRUNG TÂM 9 MÔN LỚP 12</span>
        <h2 class="section-title">9 Môn học</h2>
        <p class="section-desc">
          Chọn một môn học để vào không gian ôn luyện theo bài, ghép đề thi thử THPT 2025 hoặc tự thêm câu hỏi của riêng bạn.
        </p>
      </div>
      <div class="section-tools">
        <button class="btn-secondary" id="btn-hub-to-planner" type="button">Mở lịch tuần</button>
      </div>
    </div>

    <div class="subjects-overview-strip">
      <div class="stat-pill"><strong>${SUBJECTS.length}</strong><span>Môn học</span></div>
      <div class="stat-pill"><strong>${allQuestions.length}</strong><span>Tổng câu hỏi</span></div>
      <div class="stat-pill"><strong>${totalLessons}</strong><span>Bài / Chương</span></div>
      <div class="stat-pill"><strong>${totalWrong}</strong><span>Câu cần ôn lại</span></div>
    </div>

    <div class="filter-bar" role="group" aria-label="Lọc môn học">
      <button type="button" class="chip-btn ${state.subjectsFilter === 'all' ? 'is-active' : ''}" data-sfilter="all">Tất cả (9)</button>
      <button type="button" class="chip-btn ${state.subjectsFilter === 'full' ? 'is-active' : ''}" data-sfilter="full">Ngân hàng đầy đủ</button>
      <button type="button" class="chip-btn ${state.subjectsFilter === 'wrong' ? 'is-active' : ''}" data-sfilter="wrong">Có câu sai (${enriched.filter((e) => e.wrongCount > 0).length})</button>
    </div>

    ${
      filtered.length
        ? `<div class="hub-grid">
            ${filtered
              .map(
                ({ subject, idx, sum, wrongCount, customCount, avgBest }) => `
                <button
                  type="button"
                  class="subject-hub-card"
                  style="--card-accent:${subject.accent}"
                  data-hub-open="${subject.id}"
                >
                  <div>
                    <div class="subject-hub-head">
                      <div class="subject-hub-thumb">
                        <img
                          src="${escapeHtml(getSubjectCoverSrc(subject))}"
                          alt="${escapeHtml(subject.name)}"
                          loading="lazy"
                          data-cover-fallback="1"
                          data-fb-kicker="SGK"
                          data-fb-title="${escapeHtml(subject.shortName)}"
                          data-fb-meta="${sum.totalCount}"
                          data-fb-accent="${escapeHtml(subject.accent)}"
                        />
                      </div>
                      <span class="showcase-num">${String(idx + 1).padStart(2, '0')}</span>
                    </div>
                    <h3 class="subject-hub-title" style="margin-top:14px">${escapeHtml(subject.name)}</h3>
                    <p class="subject-hub-tagline">${escapeHtml(subject.tagline)}</p>
                    <div class="subject-hub-meta">
                      <span class="count-tag">${sum.lessonCount} bài</span>
                      <span class="count-tag">${sum.mcqCount} trắc nghiệm</span>
                      <span class="count-tag">${sum.tfCount} đúng/sai</span>
                      ${subject.hasFullBank ? `<span class="count-tag tag-custom" style="color:${subject.accent};background:${hexToRgba(subject.accent, 0.14)};border-color:${hexToRgba(subject.accent, 0.42)}">Đầy đủ</span>` : ''}
                      ${customCount > 0 ? `<span class="count-tag">+${customCount} tự thêm</span>` : ''}
                      ${wrongCount > 0 ? `<span class="count-tag tag-wrong">${wrongCount} câu sai</span>` : ''}
                    </div>
                  </div>

                  <div>
                    <div class="progress-meta">
                      <span>Tiến độ trung bình</span>
                      <span>${avgBest}%</span>
                    </div>
                    <div class="progress-track">
                      <div class="progress-fill" style="--progress:${avgBest / 100};background:${subject.accent}"></div>
                    </div>
                  </div>
                </button>
              `
              )
              .join('')}
          </div>`
        : `<div class="empty-state"><h3>Không có môn nào khớp bộ lọc</h3><p>Hãy chuyển về “Tất cả (9)” để xem toàn bộ danh sách môn học.</p><button class="btn-primary" id="btn-hub-reset-filter" type="button">Xem tất cả</button></div>`
    }
  `;

  wireCoverFallbacks(container);

  document.getElementById('btn-hub-to-planner')?.addEventListener('click', () => switchView('planner'));
  document.getElementById('btn-hub-reset-filter')?.addEventListener('click', () => {
    state.subjectsFilter = 'all';
    renderSubjectsHubView();
  });

  container.querySelectorAll('[data-sfilter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.subjectsFilter = btn.dataset.sfilter;
      renderSubjectsHubView();
    });
  });

  container.querySelectorAll('[data-hub-open]').forEach((card) => {
    card.addEventListener('click', () => {
      switchView('subject', { subjectId: card.dataset.hubOpen });
    });
  });
}

function getLessonTopicLabel(subject, lesson) {
  if (subject?.id === 'tin-hoc') {
    const n = Number(lesson?.number);
    if (n === 1 || n === 2) return 'Chủ đề A · Trí tuệ nhân tạo';
    if (n === 6) return 'Chủ đề D · Đạo đức & Văn hóa số';
    if (n >= 7 && n <= 12) return 'Chủ đề F · Tạo trang web HTML';
    if (n === 13) return 'Chủ đề F · Định dạng CSS';
    return 'Tin học 12';
  }
  const code = String(lesson?.code || '');
  if (/^chương/i.test(code)) {
    return subject?.shortName || 'Lớp 12';
  }
  return `${subject?.shortName || 'Môn'} · Chương ${lesson?.number ?? ''}`.trim();
}

// ===== SINGLE SUBJECT WORKSPACE VIEW =====
function renderSubjectWorkspaceView() {
  const container = document.getElementById('subject-workspace-content');
  if (!container) return;

  const subject = getSubjectById(state.activeSubjectId) || SUBJECTS[0];
  const lessons = getLessonsForSubject(subject.id, customQuestions);
  const subjectQuestions = getQuestionsForSubject(subject.id, customQuestions);
  const subjectCustom = customQuestions.filter((q) => q.subjectId === subject.id);
  const sum = getSubjectSummary(subject.id, customQuestions);
  const stats = getLessonStats();
  const wrongSet = new Set(getWrongIds());
  const subjectWrongCount = subjectQuestions.filter((q) => wrongSet.has(q.id)).length;
  const selectedSet = getSelectedLessonSet(subject.id);
  const hasCustomCover = Boolean(getCustomCovers()[subject.id]);

  const selIds = [...selectedSet];
  const pool =
    selIds.length === 0
      ? []
      : getFilteredQuestions(subjectQuestions, {
          subjectId: subject.id,
          lessonIds: selIds,
          type: state.composer.type,
          level: state.composer.level,
        });

  // Keep composer count synced so a count > pool.length is never stuck active (L-03)
  if (state.composer.count !== 'all' && parseInt(state.composer.count, 10) > pool.length) {
    state.composer.count = 'all';
  }

  const desired =
    state.composer.count === 'all'
      ? pool.length
      : Math.min(pool.length, parseInt(state.composer.count, 10));

  const labelLessons =
    selIds.length === lessons.length
      ? `Tất cả ${lessons.length} bài`
      : selIds.length <= 3
        ? selIds
            .map((id) => lessons.find((l) => l.id === id)?.code)
            .filter(Boolean)
            .join(', ')
        : `${selIds.length} bài đã chọn`;

  const avgBestPct = lessons.length
    ? Math.round(lessons.reduce((a, l) => a + (stats[l.id]?.bestPercent || 0), 0) / lessons.length)
    : 0;

  container.innerHTML = `
    <div class="subject-workspace" style="${subjectStyleVars(subject.accent)}">
      <div class="workspace-topbar">
        <button class="btn-ghost-sm" id="btn-ws-back-home" type="button">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <path d="M19 12H5M12 19l-7-7 7-7" />
          </svg>
          <span>Về kệ sách</span>
        </button>

        ${subjectWrongCount > 0 ? `<button class="btn-danger-tint" id="btn-ws-wrong" type="button">Ôn câu sai (${subjectWrongCount})</button>` : ''}
      </div>

      <div class="workspace-hero">
        <div class="workspace-hero-left">
          <div class="workspace-cover-frame">
            <img
              src="${escapeHtml(getSubjectCoverSrc(subject))}"
              alt="Bìa SGK ${escapeHtml(subject.name)}"
              data-cover-fallback="1"
              data-fb-kicker="SGK · LỚP 12"
              data-fb-title="${escapeHtml(subject.name)}"
              data-fb-meta="${sum.totalCount} câu"
              data-fb-accent="${escapeHtml(subject.accent)}"
            />
            <div class="cover-overlay-actions">
              <button type="button" class="btn-cover-swap" id="btn-ws-change-cover">Đổi ảnh bìa</button>
              ${hasCustomCover ? `<button type="button" class="btn-cover-swap" id="btn-ws-reset-cover">Ảnh gốc</button>` : ''}
            </div>
          </div>

          <div class="workspace-hero-info">
            <span class="section-kicker">${subject.hasFullBank ? 'NGÂN HÀNG ĐẦY ĐỦ' : 'BỘ ĐỀ KHỞI ĐẦU'} · LỚP 12 HKI</span>
            <h2 class="workspace-title">${escapeHtml(subject.name)}</h2>
            <p class="section-desc">${escapeHtml(subject.tagline)}</p>
            <div class="workspace-stats-row">
              <span class="count-tag">${sum.lessonCount} bài học</span>
              <span class="count-tag">${sum.mcqCount} trắc nghiệm</span>
              <span class="count-tag">${sum.tfCount} đúng/sai</span>
              ${subjectCustom.length > 0 ? `<span class="count-tag tag-custom">${subjectCustom.length} tự thêm</span>` : ''}
              ${subjectWrongCount > 0 ? `<span class="count-tag tag-wrong">${subjectWrongCount} câu sai</span>` : ''}
            </div>
          </div>
        </div>

        <div class="workspace-hero-dock">
          <div class="workspace-dock-btns">
            <button class="btn-secondary" id="btn-ws-quick-exam" type="button">Thi thử toàn môn</button>
            <button class="btn-secondary" id="btn-ws-add-q" type="button">+ Thêm câu hỏi</button>
          </div>
          <div class="workspace-dock-progress">
            <div class="progress-meta">
              <span>Tiến độ làm chủ</span>
              <span>${avgBestPct}%</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill" style="--progress:${avgBestPct / 100}"></div>
            </div>
          </div>
        </div>
      </div>

      <div class="section-head" style="margin-bottom:16px">
        <div>
          <h3 class="composer-title" style="font-size:1.26rem">Bài học / Chuyên đề</h3>
          <p class="section-desc">Bấm vào bài để luyện ngay, hoặc tick tròn để chọn ghép đề.</p>
        </div>
        <div class="section-tools">
          <button class="chip-btn" id="btn-ws-select-all" type="button">Chọn tất cả</button>
          <button class="chip-btn" id="btn-ws-clear-all" type="button">Bỏ chọn</button>
        </div>
      </div>

      <div class="lesson-grid" id="ws-lesson-grid">
        ${lessons
          .map((l) => {
            const selected = selectedSet.has(l.id);
            const st = stats[l.id];
            const bestPct = st ? st.bestPercent : 0;
            const topicLabel = getLessonTopicLabel(subject, l);
            return `
              <article class="lesson-card ${selected ? 'is-selected' : ''}">
                <div class="lesson-card-top">
                  <span class="lesson-topic" title="${escapeHtml(topicLabel)}">${escapeHtml(topicLabel)}</span>
                  <button
                    class="lesson-select-toggle"
                    type="button"
                    data-ws-action="toggle"
                    data-lesson-id="${escapeHtml(l.id)}"
                    aria-pressed="${selected}"
                    aria-label="${selected ? 'Bỏ chọn ghép đề' : 'Chọn ghép đề'}: ${escapeHtml(l.code)}"
                    title="${selected ? 'Bỏ chọn ghép đề' : 'Chọn ghép đề'}"
                  >
                    <span class="lesson-check-ring" aria-hidden="true">${selected ? getCheckSvg() : ''}</span>
                  </button>
                </div>

                <button
                  type="button"
                  class="lesson-tile-trigger"
                  data-ws-action="practice"
                  data-lesson-id="${escapeHtml(l.id)}"
                >
                  <span class="lesson-code">${escapeHtml(l.code)}</span>
                  <h4 class="lesson-title">${escapeHtml(l.title)}</h4>
                </button>

                <div class="lesson-micro-foot">
                  ${bestPct > 0 ? `<span class="lesson-best-pill">• ${bestPct}%</span>` : ''}
                  <button
                    class="btn-lesson-exam-mini"
                    type="button"
                    data-ws-action="exam"
                    data-lesson-id="${escapeHtml(l.id)}"
                  >
                    Thi thử
                  </button>
                </div>
              </article>
            `;
          })
          .join('')}
      </div>

      <!-- Custom Practice / Exam Composer -->
      <div class="composer-card">
        <div class="composer-top">
          <div>
            <h3 class="composer-title">Ghép đề theo ý muốn</h3>
            <p class="composer-subtitle">
              ${
                selIds.length === 0
                  ? 'Chưa chọn bài nào. Hãy chọn ít nhất 1 bài phía trên.'
                  : `Đang chọn: <strong>${escapeHtml(labelLessons)}</strong> (${pool.length} câu phù hợp)`
              }
            </p>
          </div>
          <div class="mode-switch" role="group" aria-label="Chế độ làm bài">
            <button class="mode-btn ${state.composer.mode === 'practice' ? 'is-active' : ''}" data-ws-mode="practice" type="button">Luyện tập</button>
            <button class="mode-btn ${state.composer.mode === 'exam' ? 'is-active' : ''}" data-ws-mode="exam" type="button">Thi thử</button>
          </div>
        </div>

        <div class="composer-grid">
          <div class="control-group">
            <label class="control-label">Dạng câu hỏi</label>
            <div class="segmented">
              <button class="seg-btn ${state.composer.type === 'all' ? 'is-active' : ''}" data-ws-filter="type" data-value="all" type="button">Cả hai</button>
              <button class="seg-btn ${state.composer.type === 'mcq' ? 'is-active' : ''}" data-ws-filter="type" data-value="mcq" type="button">Trắc nghiệm</button>
              <button class="seg-btn ${state.composer.type === 'truefalse' ? 'is-active' : ''}" data-ws-filter="type" data-value="truefalse" type="button">Đúng / Sai</button>
            </div>
          </div>

          <div class="control-group">
            <label class="control-label">Mức độ</label>
            <div class="segmented">
              <button class="seg-btn ${state.composer.level === 'all' ? 'is-active' : ''}" data-ws-filter="level" data-value="all" type="button">Tất cả</button>
              <button class="seg-btn ${state.composer.level === 'B' ? 'is-active' : ''}" data-ws-filter="level" data-value="B" type="button">Biết</button>
              <button class="seg-btn ${state.composer.level === 'H' ? 'is-active' : ''}" data-ws-filter="level" data-value="H" type="button">Hiểu</button>
              <button class="seg-btn ${state.composer.level === 'V' ? 'is-active' : ''}" data-ws-filter="level" data-value="V" type="button">Vận dụng</button>
            </div>
          </div>

          <div class="control-group">
            <label class="control-label">Số lượng câu</label>
            <div class="segmented">
              <button class="seg-btn ${state.composer.count === '10' ? 'is-active' : ''}" data-ws-filter="count" data-value="10" type="button" ${pool.length < 10 ? 'disabled' : ''}>10</button>
              <button class="seg-btn ${state.composer.count === '20' ? 'is-active' : ''}" data-ws-filter="count" data-value="20" type="button" ${pool.length < 20 ? 'disabled' : ''}>20</button>
              <button class="seg-btn ${state.composer.count === '40' ? 'is-active' : ''}" data-ws-filter="count" data-value="40" type="button" ${pool.length < 40 ? 'disabled' : ''}>40</button>
              <button class="seg-btn ${state.composer.count === 'all' ? 'is-active' : ''}" data-ws-filter="count" data-value="all" type="button">Tất cả</button>
            </div>
            <span class="control-helper">Tối đa ${pool.length} câu phù hợp</span>
          </div>
        </div>

        <div class="composer-bottom">
          <div class="toggles-row">
            <label class="toggle-switch">
              <input type="checkbox" id="ws-shuffle-q" ${state.composer.shuffleQuestions ? 'checked' : ''} />
              <span class="toggle-track"><span class="toggle-thumb"></span></span>
              <span class="toggle-label">Xáo trộn câu hỏi</span>
            </label>
            <label class="toggle-switch">
              <input type="checkbox" id="ws-shuffle-o" ${state.composer.shuffleOptions ? 'checked' : ''} />
              <span class="toggle-track"><span class="toggle-thumb"></span></span>
              <span class="toggle-label">Xáo trộn đáp án A–D</span>
            </label>
          </div>

          <button class="btn-primary btn-lg" id="btn-ws-start-custom" type="button" ${desired === 0 ? 'disabled' : ''}>
            ${
              selIds.length === 0
                ? 'Chọn ít nhất 1 bài'
                : desired === 0
                  ? 'Không có câu phù hợp'
                  : `${state.composer.mode === 'exam' ? 'Bắt đầu thi thử' : 'Bắt đầu luyện tập'} (${desired} câu)`
            }
          </button>
        </div>

        <div class="scoring-note">
          <span class="scoring-label-plain">Thang điểm Đúng / Sai THPT 2025:</span>
          <span>1 ý <strong>0.1đ</strong></span>
          <span>2 ý <strong>0.25đ</strong></span>
          <span>3 ý <strong>0.5đ</strong></span>
          <span>4 ý <strong>1.0đ</strong></span>
        </div>
      </div>

      ${
        subjectCustom.length
          ? `<div class="custom-q-manager">
              <div class="planner-form-head" style="margin-bottom:0">
                <h3>Câu hỏi bạn đã thêm (${subjectCustom.length})</h3>
                <span class="count-tag tag-custom">Lưu cục bộ</span>
              </div>
              <div class="custom-q-list">
                ${subjectCustom
                  .map(
                    (q) => `
                    <div class="custom-q-row">
                      <div style="min-width:0;flex:1">
                        <div class="custom-q-text"><strong>${escapeHtml(q.lessonCode || 'Bài')}</strong> · ${escapeHtml(q.question)}</div>
                      </div>
                      <span class="count-tag">${q.type === 'mcq' ? 'MCQ' : 'Đ/S'}</span>
                      <button type="button" class="icon-btn" data-delete-custom-q="${escapeHtml(q.id)}" aria-label="Xóa câu hỏi">
                        ${getTrashSvg()}
                      </button>
                    </div>
                  `
                  )
                  .join('')}
              </div>
            </div>`
          : ''
      }
    </div>
  `;

  wireCoverFallbacks(container);

  document.getElementById('btn-ws-back-home')?.addEventListener('click', () => switchView('home'));
  document.getElementById('btn-ws-add-q')?.addEventListener('click', () => openAddQuestionDialog(subject.id));
  document.getElementById('btn-ws-wrong')?.addEventListener('click', () => startMistakesSession({ subjectId: subject.id }));
  document.getElementById('btn-ws-change-cover')?.addEventListener('click', () => {
    state.pendingCoverSubjectId = subject.id;
    const input = document.getElementById('input-custom-cover');
    if (input) {
      input.value = '';
      input.click();
    }
  });
  document.getElementById('btn-ws-reset-cover')?.addEventListener('click', () => {
    removeCustomCover(subject.id);
    renderSubjectWorkspaceView();
    showToast(`Đã khôi phục ảnh bìa gốc cho môn ${subject.name}.`);
  });

  document.getElementById('btn-ws-quick-exam')?.addEventListener('click', () => {
    launchSession({
      subjectId: subject.id,
      mode: 'exam',
      lessonIds: lessons.map((l) => l.id),
      type: 'all',
      level: 'all',
      count: '20',
      shuffleQuestions: true,
      shuffleOptions: true,
      title: `Thi thử toàn môn · ${subject.name}`,
    });
  });

  document.getElementById('btn-ws-select-all')?.addEventListener('click', () => {
    state.selectedLessonIdsBySubject[subject.id] = new Set(lessons.map((l) => l.id));
    renderSubjectWorkspaceView();
  });
  document.getElementById('btn-ws-clear-all')?.addEventListener('click', () => {
    state.selectedLessonIdsBySubject[subject.id] = new Set();
    renderSubjectWorkspaceView();
  });

  container.querySelectorAll('[data-ws-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = btn.dataset.wsAction;
      const lessonId = btn.dataset.lessonId;
      if (action === 'toggle') {
        const set = getSelectedLessonSet(subject.id);
        if (set.has(lessonId)) set.delete(lessonId);
        else set.add(lessonId);
        renderSubjectWorkspaceView();
      } else if (action === 'practice' || action === 'exam') {
        const lesson = lessons.find((l) => l.id === lessonId);
        if (!lesson) return;
        launchSession({
          subjectId: subject.id,
          mode: action,
          lessonIds: [lessonId],
          type: 'all',
          level: 'all',
          count: 'all',
          shuffleQuestions: action === 'exam' ? true : state.composer.shuffleQuestions,
          shuffleOptions: state.composer.shuffleOptions,
          title: `${lesson.code}: ${lesson.title}`,
        });
      }
    });
  });

  container.querySelectorAll('[data-ws-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.composer.mode = btn.dataset.wsMode;
      renderSubjectWorkspaceView();
    });
  });

  container.querySelectorAll('[data-ws-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.composer[btn.dataset.wsFilter] = btn.dataset.value;
      renderSubjectWorkspaceView();
    });
  });

  const sq = document.getElementById('ws-shuffle-q');
  const so = document.getElementById('ws-shuffle-o');
  sq?.addEventListener('change', () => {
    state.composer.shuffleQuestions = sq.checked;
    savePrefs({ shuffleQuestions: sq.checked, shuffleOptions: state.composer.shuffleOptions });
  });
  so?.addEventListener('change', () => {
    state.composer.shuffleOptions = so.checked;
    savePrefs({ shuffleQuestions: state.composer.shuffleQuestions, shuffleOptions: so.checked });
  });

  document.getElementById('btn-ws-start-custom')?.addEventListener('click', () => {
    if (!selIds.length || desired === 0) return;
    const title =
      selIds.length === lessons.length
        ? `Tổng hợp ${subject.name} (${lessons.length} bài)`
        : selIds.length === 1
          ? (() => {
              const l = lessons.find((x) => x.id === selIds[0]);
              return l ? `${l.code}: ${l.title}` : subject.name;
            })()
          : `${subject.shortName} · Ghép ${selIds.length} bài`;

    launchSession({
      subjectId: subject.id,
      mode: state.composer.mode,
      lessonIds: selIds,
      type: state.composer.type,
      level: state.composer.level,
      count: state.composer.count,
      shuffleQuestions: state.composer.shuffleQuestions,
      shuffleOptions: state.composer.shuffleOptions,
      title,
    });
  });

  container.querySelectorAll('[data-delete-custom-q]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ok = await askConfirm({
        title: 'Xóa câu hỏi tự thêm?',
        message: 'Câu hỏi này sẽ bị xóa khỏi danh sách của bạn trên trình duyệt.',
        confirmLabel: 'Xóa',
        danger: true,
      });
      if (!ok) return;
      deleteCustomQuestion(btn.dataset.deleteCustomQ);
      refreshQuestionBank();
      updateBadges();
      renderSubjectWorkspaceView();
      showToast('Đã xóa câu hỏi.');
    });
  });
}

// ===== WEEKLY PLANNER VIEW (Horological Dark Carbon + 3D Mechanical Dial) =====
let plannerDial = null;

const PLANNER_SAMPLE_TASKS = [
  {
    title: 'Ôn 25 câu trắc nghiệm Tin học',
    subjectId: 'tin-hoc',
    daysOfWeek: [1, 3, 5],
    note: 'Tập trung các câu mức Hiểu & Vận dụng',
  },
  {
    title: 'Giải 1 đề Toán khảo sát hàm số',
    subjectId: 'toan',
    daysOfWeek: [2, 4, 6],
    note: 'Bấm giờ 45 phút nghiêm túc',
  },
  {
    title: 'Ôn từ vựng & đọc hiểu Tiếng Anh',
    subjectId: 'tieng-anh',
    daysOfWeek: [1, 2, 3, 4, 5, 6, 0],
    note: '15–20 phút mỗi tối',
  },
  {
    title: 'Tổng ôn câu sai trong tuần',
    subjectId: null,
    daysOfWeek: [0],
    note: 'Mở mục Ôn câu sai để làm lại toàn bộ',
  },
];

const PLANNER_QUICK_SUGGESTIONS = [
  { title: 'Ôn 20 câu Tin học', subjectId: 'tin-hoc' },
  { title: 'Giải đề Toán 30 phút', subjectId: 'toan' },
  { title: 'Ôn từ vựng Tiếng Anh', subjectId: 'tieng-anh' },
];

const PLANNER_SUBJECT_ACCENTS = {
  'tin-hoc': '#2dd4bf',
  toan: '#60a5fa',
  'vat-li': '#a78bfa',
  'hoa-hoc': '#34d399',
  'sinh-hoc': '#a3e635',
  'ngu-van': '#f472b6',
  'lich-su': '#fb923c',
  'tieng-anh': '#38bdf8',
  'gdqp-an': '#facc15',
};
const PLANNER_DEFAULT_ACCENT = '#e4e7ee';

function getPlannerAccent(subjectId) {
  if (subjectId && PLANNER_SUBJECT_ACCENTS[subjectId]) {
    return PLANNER_SUBJECT_ACCENTS[subjectId];
  }
  const subj = subjectId ? getSubjectById(subjectId) : null;
  return subj?.accent || PLANNER_DEFAULT_ACCENT;
}

function getWeekDayStats(weekDays, tasks) {
  return weekDays.map((day) => {
    const dayTasks = getTasksForDate(tasks, day.dateObj);
    const doneCount = dayTasks.filter((t) => isTaskCompletedOnDate(t, day.dateObj)).length;
    const totalCount = dayTasks.length;
    const ratio = totalCount > 0 ? doneCount / totalCount : 0;
    const isComplete = totalCount > 0 && doneCount === totalCount;
    const dotColors = [];
    for (const t of dayTasks) {
      const c = getPlannerAccent(t.subjectId);
      if (!dotColors.includes(c)) dotColors.push(c);
      if (dotColors.length >= 4) break;
    }
    const leadTask =
      dayTasks.find((t) => !isTaskCompletedOnDate(t, day.dateObj)) || dayTasks[0] || null;
    const dominantAccent = leadTask ? getPlannerAccent(leadTask.subjectId) : null;
    const ringColor = isComplete ? '#22c55e' : dominantAccent || '#d8dce6';
    return {
      day,
      dayTasks,
      doneCount,
      totalCount,
      ratio,
      isComplete,
      dotColors,
      dominantAccent,
      ringColor,
    };
  });
}

function ensurePlannerSelectedIndex(weekDays) {
  if (
    !Number.isInteger(state.plannerSelectedDayIndex) ||
    state.plannerSelectedDayIndex < 0 ||
    state.plannerSelectedDayIndex > 6
  ) {
    const todayIdx = weekDays.findIndex((d) => d.isToday);
    state.plannerSelectedDayIndex = todayIdx >= 0 ? todayIdx : 0;
  }
  return state.plannerSelectedDayIndex;
}

function ensurePlannerDial() {
  if (plannerDial) return plannerDial;
  const canvas = document.getElementById('planner-dial-canvas');
  if (!canvas) return null;
  try {
    plannerDial = initPlannerDial(canvas, {
      onSelectDay: (idx) => selectPlannerDay(idx),
    });
  } catch {
    plannerDial = null;
  }
  return plannerDial;
}

function syncPlannerDial(weekStats) {
  if (!plannerDial || !Array.isArray(weekStats)) return;
  const idx = Math.max(0, Math.min(6, state.plannerSelectedDayIndex ?? 0));
  plannerDial.setSelectedDay(idx);
  plannerDial.setWeekProgress(weekStats.map((s) => s.ratio));
  if (typeof plannerDial.setWeekDayColors === 'function') {
    plannerDial.setWeekDayColors(weekStats.map((s) => s.dominantAccent));
  }
}

function selectPlannerDay(idx) {
  const clamped = Math.max(0, Math.min(6, Number(idx) || 0));
  state.plannerSelectedDayIndex = clamped;
  renderPlannerView();
}

function syncHomePlannerState() {
  renderHomeTodayCard();
  renderHomeShelves();
}

function renderPlannerRingSvg(ratio, isComplete, hasProgress) {
  const r = 14;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(1, ratio || 0));
  const offset = c * (1 - clamped);
  const strokeCls = ['filmstrip-ring-fill'];
  if (isComplete) strokeCls.push('is-complete');
  else if (hasProgress) strokeCls.push('has-progress');
  return `
    <svg class="filmstrip-ring" viewBox="0 0 36 36" aria-hidden="true">
      <circle class="filmstrip-ring-track" cx="18" cy="18" r="${r}" />
      <circle
        class="${strokeCls.join(' ')}"
        cx="18"
        cy="18"
        r="${r}"
        stroke-dasharray="${c.toFixed(2)}"
        stroke-dashoffset="${offset.toFixed(2)}"
      />
    </svg>
  `;
}

function openPlannerTaskDialog({ dateKey = null, mode = null } = {}) {
  const dialog = document.getElementById('planner-task-dialog');
  if (!dialog || typeof dialog.showModal !== 'function') return;

  const weekDays = getCurrentWeekDays(new Date());
  const selectedIdx = ensurePlannerSelectedIndex(weekDays);
  const selectedDay = weekDays[selectedIdx];

  const subjSelect = document.getElementById('pd-subject');
  if (subjSelect) {
    subjSelect.innerHTML = `<option value="">Chung</option>${SUBJECTS.map(
      (s) => `<option value="${s.id}">${escapeHtml(s.name)}</option>`
    ).join('')}`;
  }

  const titleEl = document.getElementById('pd-title');
  const noteEl = document.getElementById('pd-note');
  const dateEl = document.getElementById('pd-date');
  const statusEl = document.getElementById('pd-status');
  if (titleEl) titleEl.value = '';
  if (noteEl) noteEl.value = '';
  if (dateEl) dateEl.value = dateKey || selectedDay.dateKey;
  if (statusEl) {
    statusEl.hidden = true;
    statusEl.textContent = '';
  }

  state.plannerDialogMode = mode || (state.plannerQuickRecurring ? 'recurring' : 'date');
  syncPlannerDialogModeUI();
  dialog.showModal();
  setTimeout(() => titleEl?.focus(), 30);
}

function syncPlannerDialogModeUI() {
  const isRecurring = state.plannerDialogMode === 'recurring';
  document.querySelectorAll('[data-pd-mode]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.pdMode === state.plannerDialogMode);
  });
  const dateWrap = document.getElementById('pd-date-wrap');
  const recurWrap = document.getElementById('pd-recurring-wrap');
  const dateEl = document.getElementById('pd-date');
  if (dateWrap) dateWrap.hidden = isRecurring;
  if (recurWrap) recurWrap.hidden = !isRecurring;
  if (dateEl) dateEl.required = !isRecurring;

  const picker = document.getElementById('pd-dow-picker');
  if (picker) {
    picker.innerHTML = DAY_META.map((m) => {
      const selected = state.plannerDialogRecurringDays.has(m.dow);
      return `<button type="button" class="dow-chip ${selected ? 'is-selected' : ''}" data-pd-dow="${m.dow}" aria-pressed="${selected}">${m.short}</button>`;
    }).join('');
    picker.querySelectorAll('[data-pd-dow]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dow = Number(btn.dataset.pdDow);
        if (state.plannerDialogRecurringDays.has(dow)) state.plannerDialogRecurringDays.delete(dow);
        else state.plannerDialogRecurringDays.add(dow);
        syncPlannerDialogModeUI();
      });
    });
  }
}

function seedSamplePlannerTasks() {
  const existingTitles = new Set(getTasks().map((t) => t.title.trim().toLowerCase()));
  let addedCount = 0;
  for (const sample of PLANNER_SAMPLE_TASKS) {
    if (existingTitles.has(sample.title.toLowerCase())) continue;
    addTask(
      createTaskObject({
        title: sample.title,
        subjectId: sample.subjectId,
        recurring: true,
        daysOfWeek: sample.daysOfWeek,
        note: sample.note,
      })
    );
    addedCount += 1;
  }
  syncHomePlannerState();
  renderPlannerView();
  if (addedCount > 0) {
    showToast(`Đã thêm ${addedCount} nhiệm vụ mẫu lặp lại hàng tuần.`);
  } else {
    showToast('Các nhiệm vụ mẫu đã có sẵn trong lịch tuần.');
  }
}

function renderPlannerTaskRowHtml(task, dayObj, dateKey) {
  const done = isTaskCompletedOnDate(task, dayObj);
  const subj = task.subjectId ? getSubjectById(task.subjectId) : null;
  const accent = getPlannerAccent(task.subjectId);
  return `
    <div class="planner-task-row ${done ? 'is-done' : ''}" style="--task-accent:${accent}">
      <button
        type="button"
        class="planner-check"
        data-pl-toggle="${escapeHtml(task.id)}"
        data-date-key="${dateKey}"
        aria-label="${done ? 'Đánh dấu chưa xong' : 'Đánh dấu hoàn thành'}: ${escapeHtml(task.title)}"
      >
        ${done ? getCheckSvg() : ''}
      </button>
      <div class="planner-task-body">
        <div class="planner-task-title">${escapeHtml(task.title)}</div>
        ${task.note ? `<div class="planner-task-note">${escapeHtml(task.note)}</div>` : ''}
        <div class="planner-task-meta">
          ${task.time ? `<span class="planner-time-chip">${escapeHtml(task.time)}</span>` : ''}
          <span class="planner-subject-pill" style="--c:${accent}">
            <span class="planner-subject-dot" aria-hidden="true"></span>
            ${escapeHtml(subj ? subj.name : 'Chung')}
          </span>
          ${task.recurring ? '<span class="planner-recur-pill">Lặp hàng tuần</span>' : ''}
        </div>
      </div>
      <button
        type="button"
        class="planner-delete-btn"
        data-pl-delete="${escapeHtml(task.id)}"
        aria-label="Xóa nhiệm vụ ${escapeHtml(task.title)}"
      >
        ${getTrashSvg()}
      </button>
    </div>
  `;
}

function renderPlannerView() {
  const headerLeft = document.getElementById('planner-header-left');
  const dialReadout = document.getElementById('planner-dial-readout');
  const container = document.getElementById('planner-content');
  if (!container) return;

  const tasks = getTasks();
  const weekDays = getCurrentWeekDays(new Date());
  const weekKey = getWeekKey(new Date());
  const rangeLabel = `${weekDays[0].dateLabel} – ${weekDays[6].dateLabel}`;
  const weekStats = getWeekDayStats(weekDays, tasks);
  const selectedIdx = ensurePlannerSelectedIndex(weekDays);
  const selectedStat = weekStats[selectedIdx];
  const selectedDay = selectedStat.day;
  const todayObjForPlan = getTodayDate();
  const todayTasksForPlan = getTasksForDate(tasks, todayObjForPlan);
  const desiredRetention = getPrefs().desiredRetention ?? DEFAULT_DESIRED_RETENTION;
  const dailyPlan = buildDailyStudyPlan({
    todayDate: todayObjForPlan,
    budgetMinutes: state.studyBudgetMinutes,
    tasks: todayTasksForPlan,
    srsCards: getSrsCards(),
    lessonStats: getLessonStats(),
    allQuestions,
    subjects: SUBJECTS,
    history: getHistory(),
    desiredRetention,
  });

  const tomorrowObj = getTomorrowDate();
  const tomorrowKey = formatDateKey(tomorrowObj);
  const tomorrowTasks = getTasksForDate(tasks, tomorrowObj);
  const tomorrowWeekIdx = weekDays.findIndex((d) => d.dateKey === tomorrowKey);
  const recurringTasks = tasks.filter((t) => t.recurring);

  // Sync 3D Mechanical Dial & Ambient Accent Glow
  const dialStage = document.getElementById('planner-dial-stage');
  if (dialStage) {
    dialStage.style.setProperty('--dial-accent', selectedStat.ringColor || '#d8dce6');
  }
  syncPlannerDial(weekStats);

  // Left Split Header
  if (headerLeft) {
    headerLeft.innerHTML = `
      <span class="planner-kicker">
        <span class="planner-kicker-dot" aria-hidden="true"></span>
        <span>TUẦN ${escapeHtml(weekKey)} · ${rangeLabel}</span>
      </span>
      <h2 class="planner-display-title">Lịch tuần</h2>
      <p class="planner-subtitle">
        Nhịp học từ Thứ 2 đến Chủ nhật. Nhiệm vụ <strong>lặp lại hàng tuần</strong> tự động làm mới vào mỗi Thứ 2.
      </p>
      <div class="planner-actions-row">
        <button class="planner-btn-metallic" id="btn-planner-open-dialog" type="button">
          + Thêm nhiệm vụ
        </button>
        <button class="planner-btn-hairline" id="btn-planner-focus-studio" type="button">
          Focus Mode
        </button>
        <button class="planner-btn-hairline" id="btn-planner-seed-sample" type="button">
          Lịch mẫu
        </button>
        <div class="planner-view-toggle" role="group" aria-label="Chế độ xem lịch">
          <button
            type="button"
            class="planner-view-tab ${state.plannerViewMode === 'day' ? 'is-active' : ''}"
            data-pview="day"
            aria-pressed="${state.plannerViewMode === 'day'}"
          >
            Theo ngày
          </button>
          <button
            type="button"
            class="planner-view-tab ${state.plannerViewMode === 'week' ? 'is-active' : ''}"
            data-pview="week"
            aria-pressed="${state.plannerViewMode === 'week'}"
          >
            Xem cả tuần
          </button>
        </div>
        <button class="planner-btn-hairline" id="btn-planner-back-home" type="button">
          ← Về kệ sách
        </button>
      </div>
    `;
  }

  // Dial Corner Readout
  if (dialReadout) {
    dialReadout.innerHTML = `
      <span class="planner-dial-readout-main">
        <span class="planner-dial-readout-dot" aria-hidden="true"></span>
        <span>${selectedDay.label} · ${selectedDay.dateLabel} — ${selectedStat.doneCount}/${selectedStat.totalCount} việc</span>
      </span>
      <span class="planner-dial-readout-hint">Bấm vòng để chọn ngày</span>
    `;
  }

  // 7-Day Horizontal Tonal Filmstrip (subject-colored rings + indicator dots)
  const filmstripHtml = `
    <div class="planner-filmstrip" role="tablist" aria-label="Chọn ngày từ Thứ 2 đến Chủ nhật">
      ${weekStats
        .map(({ day, doneCount, totalCount, ratio, isComplete, dotColors, ringColor }, idx) => {
          const isSelected = idx === selectedIdx;
          const cls = ['filmstrip-day'];
          if (day.isToday) cls.push('is-today');
          if (isSelected) cls.push('is-selected');
          if (isComplete) cls.push('is-complete');
          const visualRatio = totalCount > 0 && ratio === 0 ? 0.08 : ratio;
          return `
            <button
              type="button"
              class="${cls.join(' ')}"
              style="--day-ring-color:${ringColor}"
              data-strip-day="${idx}"
              role="tab"
              aria-selected="${isSelected}"
              aria-label="${day.label} ${day.dateLabel}, ${doneCount}/${totalCount} hoàn thành"
            >
              ${day.isToday ? '<span class="filmstrip-today-tag">Nay</span>' : ''}
              <div class="filmstrip-day-top">
                <span class="filmstrip-day-short">${day.short}</span>
                <span class="filmstrip-day-date">${day.dateLabel}</span>
              </div>
              <div class="filmstrip-ring-wrap">
                ${renderPlannerRingSvg(visualRatio, isComplete, totalCount > 0)}
                <span class="filmstrip-ring-count">${doneCount}/${totalCount}</span>
              </div>
              <div class="filmstrip-dots" aria-hidden="true">
                ${dotColors.map((c) => `<span class="filmstrip-dot" style="--dot-color:${c}"></span>`).join('')}
              </div>
            </button>
          `;
        })
        .join('')}
    </div>
  `;

  // Body below filmstrip
  let bodyHtml = '';
  if (state.plannerViewMode === 'day') {
    const dayBadge = selectedDay.isToday
      ? '<span class="planner-day-badge is-today">Hôm nay</span>'
      : selectedDay.isTomorrow
        ? '<span class="planner-day-badge is-tomorrow">Ngày mai</span>'
        : '';

    const focusListHtml = selectedStat.dayTasks.length
      ? `<div class="planner-task-list">
          ${selectedStat.dayTasks
            .map((t) => renderPlannerTaskRowHtml(t, selectedDay.dateObj, selectedDay.dateKey))
            .join('')}
        </div>`
      : `<div class="planner-empty-stage">
          <p class="planner-empty-title">Chưa có nhiệm vụ cho ${selectedDay.label}, ${selectedDay.dateLabel}.</p>
          <p class="planner-empty-sub">Nhập nhanh ở thanh phía trên hoặc thêm 1 chạm từ gợi ý:</p>
          <div class="planner-suggestions">
            ${PLANNER_QUICK_SUGGESTIONS.map((sg) => {
              const accent = getPlannerAccent(sg.subjectId);
              return `
                <button
                  type="button"
                  class="planner-suggest-chip"
                  style="--c:${accent}"
                  data-pl-suggest="${escapeHtml(sg.title)}"
                  data-pl-suggest-subj="${escapeHtml(sg.subjectId || '')}"
                >
                  <span class="planner-suggest-dot" aria-hidden="true"></span>
                  <span>+ ${escapeHtml(sg.title)}</span>
                </button>
              `;
            }).join('')}
          </div>
        </div>`;

    const tomorrowHtml = tomorrowTasks.length
      ? `<div class="planner-tomorrow-list">
          ${tomorrowTasks
            .slice(0, 5)
            .map((t) => {
              const done = isTaskCompletedOnDate(t, tomorrowObj);
              const subj = t.subjectId ? getSubjectById(t.subjectId) : null;
              const accent = getPlannerAccent(t.subjectId);
              return `
                <button
                  type="button"
                  class="planner-tomorrow-row ${done ? 'is-done' : ''}"
                  style="--task-accent:${accent}"
                  data-jump-tomorrow="1"
                >
                  <span class="planner-tomorrow-left">
                    ${t.time ? `<span class="planner-time-chip">${escapeHtml(t.time)}</span>` : ''}
                    <span class="planner-tomorrow-title">${escapeHtml(t.title)}</span>
                  </span>
                  <span class="planner-subject-pill" style="--c:${accent}">${escapeHtml(subj ? subj.shortName : 'Chung')}</span>
                </button>
              `;
            })
            .join('')}
          ${
            tomorrowTasks.length > 5
              ? `<button type="button" class="planner-rail-jump" style="align-self:flex-start;margin-top:6px" data-jump-tomorrow="1">+${tomorrowTasks.length - 5} việc khác →</button>`
              : ''
          }
        </div>`
      : `<p class="planner-rail-empty">Chưa có lịch cho ngày mai. Bấm “Xem ngày mai” để lên kế hoạch trước.</p>`;

    const habitsHtml = recurringTasks.length
      ? `<div class="planner-habits-list">
          ${recurringTasks
            .map((task) => {
              const subj = task.subjectId ? getSubjectById(task.subjectId) : null;
              const accent = getPlannerAccent(task.subjectId);
              const activeDays = new Set(Array.isArray(task.daysOfWeek) ? task.daysOfWeek : []);
              return `
                <div class="planner-habit-row" style="--task-accent:${accent}">
                  <div class="planner-habit-top">
                    <div class="planner-habit-info">
                      <div class="planner-habit-title">${escapeHtml(task.title)}</div>
                      <span class="planner-subject-pill" style="--c:${accent};margin-top:5px">
                        <span class="planner-subject-dot" aria-hidden="true"></span>
                        ${escapeHtml(subj ? subj.shortName : 'Chung')}
                      </span>
                    </div>
                    <button
                      type="button"
                      class="planner-delete-btn"
                      data-pl-delete="${escapeHtml(task.id)}"
                      aria-label="Xóa thói quen ${escapeHtml(task.title)}"
                    >
                      ${getTrashSvg()}
                    </button>
                  </div>
                  <div class="planner-habit-days" role="group" aria-label="Chọn ngày lặp lại cho ${escapeHtml(task.title)}">
                    ${DAY_META.map((m) => {
                      const on = activeDays.has(m.dow);
                      return `
                        <button
                          type="button"
                          class="habit-dow-btn ${on ? 'is-active' : ''}"
                          data-habit-id="${escapeHtml(task.id)}"
                          data-habit-dow="${m.dow}"
                          aria-pressed="${on}"
                        >
                          ${m.short}
                        </button>
                      `;
                    }).join('')}
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>`
      : `<p class="planner-rail-empty">Chưa có thói quen lặp lại. Nhấn <strong>Lịch mẫu</strong> hoặc tạo nhiệm vụ chọn “Lặp lại hàng tuần”.</p>`;

    bodyHtml = `
      <div class="planner-workspace-split">
        <div class="planner-focus-stage">
          <div class="planner-focus-head">
            <div class="planner-focus-title-row">
              <h3 class="planner-focus-title">${selectedDay.label}, ${selectedDay.dateLabel}</h3>
              ${dayBadge}
            </div>
            <span class="planner-focus-stat">
              ${selectedStat.doneCount}/${selectedStat.totalCount} hoàn thành
            </span>
          </div>

          <form class="planner-quick-bar" id="planner-quick-form">
            <input
              type="text"
              id="planner-quick-input"
              class="planner-quick-input"
              placeholder="Thêm việc cho ${selectedDay.label} (Enter)..."
              maxlength="160"
              required
            />
            <select id="planner-quick-subject" class="planner-quick-select" aria-label="Chọn môn học">
              <option value="">Chung</option>
              ${SUBJECTS.map((s) => `<option value="${s.id}">${escapeHtml(s.shortName)}</option>`).join('')}
            </select>
            <button
              type="button"
              id="planner-quick-recur-btn"
              class="planner-quick-recur"
              aria-pressed="${state.plannerQuickRecurring}"
              title="Bật để lặp lại vào mỗi ${selectedDay.label} hàng tuần"
            >
              Lặp hàng tuần
            </button>
            <button type="submit" class="planner-quick-submit">Thêm</button>
          </form>

          ${focusListHtml}
        </div>

        <aside class="planner-rail" aria-label="Ngày mai và thói quen lặp hàng tuần">
          <section class="planner-rail-block">
            <div class="planner-rail-head">
              <h4 class="planner-rail-label">Ngày mai · ${String(tomorrowObj.getDate()).padStart(2, '0')}/${String(tomorrowObj.getMonth() + 1).padStart(2, '0')}</h4>
              ${
                tomorrowWeekIdx >= 0
                  ? `<button type="button" class="planner-rail-jump" data-jump-tomorrow="1">Xem ngày mai →</button>`
                  : `<span class="planner-rail-label" style="letter-spacing:0.04em">${tomorrowTasks.length} việc</span>`
              }
            </div>
            ${tomorrowHtml}
          </section>

          <section class="planner-rail-block">
            <div class="planner-rail-head">
              <h4 class="planner-rail-label">Thói quen lặp hàng tuần</h4>
              <span class="planner-rail-label" style="letter-spacing:0.04em">${recurringTasks.length} mục tiêu</span>
            </div>
            ${habitsHtml}
          </section>
        </aside>
      </div>
    `;
  } else {
    // Mode 2 — Borderless tonal 7-day agenda
    bodyHtml = `
      <div class="planner-agenda" role="list" aria-label="Lịch trình cả tuần">
        ${weekStats
          .map(({ day, dayTasks, doneCount, totalCount, ringColor }, idx) => {
            const cls = ['agenda-day-row'];
            if (day.isToday) cls.push('is-today');
            if (idx === selectedIdx) cls.push('is-selected');
            return `
              <div class="${cls.join(' ')}" style="--day-accent:${ringColor}" role="listitem">
                <button
                  type="button"
                  class="agenda-day-meta"
                  data-agenda-select="${idx}"
                  aria-label="Mở ${day.label} ${day.dateLabel}"
                >
                  <span class="agenda-day-name-row">
                    <span class="agenda-day-name">${day.label}</span>
                    ${
                      day.isToday
                        ? '<span class="planner-day-badge is-today">Nay</span>'
                        : day.isTomorrow
                          ? '<span class="planner-day-badge is-tomorrow">Mai</span>'
                          : ''
                    }
                  </span>
                  <span class="agenda-day-sub">${day.dateLabel} · ${doneCount}/${totalCount}</span>
                </button>

                <div class="agenda-day-tasks">
                  ${
                    dayTasks.length
                      ? dayTasks
                          .map((task) => {
                            const done = isTaskCompletedOnDate(task, day.dateObj);
                            const subj = task.subjectId ? getSubjectById(task.subjectId) : null;
                            const accent = getPlannerAccent(task.subjectId);
                            return `
                              <div class="agenda-task-inline ${done ? 'is-done' : ''}" style="--task-accent:${accent}">
                                <button
                                  type="button"
                                  class="planner-check"
                                  data-pl-toggle="${escapeHtml(task.id)}"
                                  data-date-key="${day.dateKey}"
                                  aria-label="${done ? 'Đánh dấu chưa xong' : 'Đánh dấu hoàn thành'}: ${escapeHtml(task.title)}"
                                >
                                  ${done ? getCheckSvg() : ''}
                                </button>
                                <span class="agenda-task-text">${escapeHtml(task.title)}</span>
                                ${task.time ? `<span class="planner-time-chip">${escapeHtml(task.time)}</span>` : ''}
                                <span class="planner-subject-pill" style="--c:${accent}">
                                  <span class="planner-subject-dot" aria-hidden="true"></span>
                                  ${escapeHtml(subj ? subj.shortName : 'Chung')}
                                </span>
                                ${task.recurring ? '<span class="planner-recur-pill">Lặp</span>' : ''}
                                <button
                                  type="button"
                                  class="planner-delete-btn"
                                  data-pl-delete="${escapeHtml(task.id)}"
                                  aria-label="Xóa nhiệm vụ ${escapeHtml(task.title)}"
                                >
                                  ${getTrashSvg()}
                                </button>
                              </div>
                            `;
                          })
                          .join('')
                      : '<span class="agenda-empty-line">Chưa có nhiệm vụ</span>'
                  }
                </div>

                <button
                  type="button"
                  class="agenda-add-btn"
                  data-agenda-add="${idx}"
                  aria-label="Thêm nhiệm vụ vào ${day.label} ${day.dateLabel}"
                  title="Thêm nhiệm vụ vào ${day.label}"
                >
                  +
                </button>
              </div>
            `;
          })
          .join('')}
      </div>
    `;
  }

function renderDailyStudyPlanHtml(plan) {
  const budgets = [20, 30, 45, 60, 90];
  const blocksHtml = plan.blocks.length
    ? `<div class="study-plan-blocks">
        ${plan.blocks
          .map((b, idx) => {
            const accent = getPlannerAccent(b.subjectId);
            const kindLabel =
              b.kind === 'srs'
                ? 'FSRS đến hạn'
                : b.kind === 'weak'
                  ? 'Củng cố bài yếu'
                  : 'Khởi động bài mới';
            return `
              <div class="study-plan-block" style="--task-accent:${accent}">
                <div class="study-plan-block-top">
                  <span class="study-plan-kind ${b.kind === 'srs' ? 'is-srs' : ''}">${kindLabel}</span>
                  ${b.suggestedTime ? `<span class="planner-time-chip">${escapeHtml(b.suggestedTime)}</span>` : ''}
                </div>
                <div class="study-plan-block-title">${escapeHtml(b.title)}</div>
                <div class="study-plan-block-reason">${escapeHtml(b.reason)}</div>
                <div class="study-plan-block-foot">
                  <span class="study-plan-meta">~${b.estimatedMinutes} phút · ${b.questionCount} câu</span>
                  <button type="button" class="btn-secondary study-plan-start" data-plan-start-idx="${idx}">Học ngay</button>
                </div>
              </div>
            `;
          })
          .join('')}
      </div>`
    : `<p class="planner-rail-empty">Chưa có đề xuất nào trong khung ${plan.budgetMinutes} phút. Hãy làm thử một bài để hệ thống đo tốc độ và lập lịch!</p>`;

  return `
    <section class="study-plan-panel" aria-label="Hôm nay học gì">
      <div class="study-plan-head">
        <div>
          <span class="section-kicker">TRỢ LÝ LẬP LỊCH THÔNG MINH (A2)</span>
          <h3 class="study-plan-title">Hôm nay học gì?</h3>
          <p class="study-plan-sub">
            Tối ưu xen kẽ môn theo khung giờ trống · <strong>~${plan.totalMinutes}/${plan.budgetMinutes} phút</strong> (${plan.totalQuestions} câu, tốc độ đo được ~${plan.secPerQuestion}s/câu)
          </p>
        </div>
        <div class="study-plan-actions">
          <div class="study-budget-chips" role="group" aria-label="Chọn quỹ thời gian học">
            ${budgets
              .map(
                (m) =>
                  `<button type="button" class="chip-btn ${state.studyBudgetMinutes === m ? 'is-active' : ''}" data-plan-budget="${m}">${m}p</button>`
              )
              .join('')}
          </div>
          ${
            plan.blocks.length
              ? `<button type="button" class="planner-btn-metallic" id="btn-push-plan-to-week">Đẩy vào Lịch tuần</button>`
              : ''
          }
        </div>
      </div>
      ${blocksHtml}
    </section>
  `;
}

  setSafeHtml(container, renderDailyStudyPlanHtml(dailyPlan) + filmstripHtml + bodyHtml);

  // Header Events
  document.getElementById('btn-planner-back-home')?.addEventListener('click', () => switchView('home'));
  document.getElementById('btn-planner-open-dialog')?.addEventListener('click', () => {
    openPlannerTaskDialog({ dateKey: selectedDay.dateKey });
  });
  document.getElementById('btn-planner-focus-studio')?.addEventListener('click', openFocusStudio);
  document.getElementById('btn-planner-seed-sample')?.addEventListener('click', seedSamplePlannerTasks);
  headerLeft?.querySelectorAll('[data-pview]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.plannerViewMode = btn.dataset.pview;
      renderPlannerView();
    });
  });

  // Daily Study Plan ("Hôm nay học gì?") bindings
  container.querySelectorAll('[data-plan-budget]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.studyBudgetMinutes = Number(btn.dataset.planBudget) || 45;
      renderPlannerView();
    });
  });

  container.querySelectorAll('[data-plan-start-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.planStartIdx);
      const block = dailyPlan.blocks[idx];
      if (!block) return;
      launchSession({
        subjectId: block.subjectId || null,
        mode: 'practice',
        questionIds: block.questionIds,
        count: 'all',
        shuffleQuestions: block.kind !== 'srs',
        shuffleOptions: state.composer.shuffleOptions,
        isReviewMistakes: block.kind === 'srs',
        isSrsReview: block.kind === 'srs',
        title: block.title,
      });
    });
  });

  document.getElementById('btn-push-plan-to-week')?.addEventListener('click', () => {
    const todayKey = formatDateKey(todayObjForPlan);
    const existing = new Set(
      getTasksForDate(getTasks(), todayObjForPlan).map((t) => `${t.title.trim().toLowerCase()}|${todayKey}`)
    );
    let added = 0;
    for (const block of dailyPlan.blocks) {
      const sig = `${block.title.trim().toLowerCase()}|${todayKey}`;
      if (existing.has(sig)) continue;
      addTask(
        createTaskObject({
          title: block.title,
          time: block.suggestedTime || '',
          subjectId: block.subjectId || null,
          recurring: false,
          date: todayKey,
          note: `${block.reason} (~${block.estimatedMinutes} phút)`,
        })
      );
      existing.add(sig);
      added += 1;
    }
    syncHomePlannerState();
    renderPlannerView();
    showToast(
      added > 0
        ? `Đã đẩy ${added} phiên học tối ưu vào Lịch hôm nay.`
        : 'Các phiên học đề xuất đã có sẵn trong Lịch hôm nay.'
    );
  });

  // Filmstrip Day Selection
  container.querySelectorAll('[data-strip-day]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectPlannerDay(Number(btn.dataset.stripDay));
    });
  });

  // Inline Quick-Add Form
  document.getElementById('planner-quick-recur-btn')?.addEventListener('click', () => {
    state.plannerQuickRecurring = !state.plannerQuickRecurring;
    const btn = document.getElementById('planner-quick-recur-btn');
    if (btn) btn.setAttribute('aria-pressed', String(state.plannerQuickRecurring));
  });

  document.getElementById('planner-quick-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('planner-quick-input');
    const subjEl = document.getElementById('planner-quick-subject');
    const title = input?.value.trim();
    if (!title) return;

    if (state.plannerQuickRecurring) {
      addTask(
        createTaskObject({
          title,
          subjectId: subjEl?.value || null,
          recurring: true,
          daysOfWeek: [selectedDay.dow],
        })
      );
      showToast(`Đã thêm mục tiêu lặp lại mỗi ${selectedDay.label}.`);
    } else {
      addTask(
        createTaskObject({
          title,
          subjectId: subjEl?.value || null,
          recurring: false,
          date: selectedDay.dateKey,
        })
      );
      showToast(`Đã thêm vào ${selectedDay.label}, ${selectedDay.dateLabel}.`);
    }
    syncHomePlannerState();
    renderPlannerView();
    setTimeout(() => document.getElementById('planner-quick-input')?.focus(), 20);
  });

  // Empty State Quick-Suggestion Chips
  container.querySelectorAll('[data-pl-suggest]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const title = btn.dataset.plSuggest;
      const subjectId = btn.dataset.plSuggestSubj || null;
      addTask(
        createTaskObject({
          title,
          subjectId,
          recurring: false,
          date: selectedDay.dateKey,
        })
      );
      syncHomePlannerState();
      renderPlannerView();
      showToast(`Đã thêm “${title}” vào ${selectedDay.label}.`);
    });
  });

  // Jump to Tomorrow
  container.querySelectorAll('[data-jump-tomorrow]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (tomorrowWeekIdx >= 0) {
        selectPlannerDay(tomorrowWeekIdx);
      } else {
        state.plannerViewMode = 'week';
        renderPlannerView();
      }
    });
  });

  // Toggle Recurring Habit Day Chip (1-click updateTask)
  container.querySelectorAll('[data-habit-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.habitId;
      const dow = Number(btn.dataset.habitDow);
      const target = getTasks().find((t) => t.id === id);
      if (!target) return;
      const nextSet = new Set(Array.isArray(target.daysOfWeek) ? target.daysOfWeek : []);
      if (nextSet.has(dow)) {
        if (nextSet.size <= 1) {
          showToast('Cần giữ ít nhất 1 thứ lặp lại cho thói quen này.');
          return;
        }
        nextSet.delete(dow);
      } else {
        nextSet.add(dow);
      }
      updateTask(id, { daysOfWeek: [...nextSet] });
      syncHomePlannerState();
      renderPlannerView();
    });
  });

  // Agenda Row Select / Quick Add
  container.querySelectorAll('[data-agenda-select]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.plannerSelectedDayIndex = Number(btn.dataset.agendaSelect);
      state.plannerViewMode = 'day';
      renderPlannerView();
    });
  });

  container.querySelectorAll('[data-agenda-add]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.agendaAdd);
      state.plannerSelectedDayIndex = idx;
      openPlannerTaskDialog({ dateKey: weekDays[idx].dateKey, mode: 'date' });
    });
  });

  // Check-off Task
  container.querySelectorAll('[data-pl-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.plToggle;
      const dateKey = btn.dataset.dateKey;
      const dayMatch = weekDays.find((d) => d.dateKey === dateKey);
      const target = getTasks().find((t) => t.id === id);
      if (!target || !dayMatch) return;
      const updated = toggleTaskOnDate(target, dayMatch.dateObj);
      updateTask(id, { completions: updated.completions });
      syncHomePlannerState();
      renderPlannerView();
    });
  });

  // Delete Task
  container.querySelectorAll('[data-pl-delete]').forEach((btn) => {
    btn.addEventListener('click', () => {
      deleteTask(btn.dataset.plDelete);
      syncHomePlannerState();
      renderPlannerView();
      showToast('Đã xóa nhiệm vụ.');
    });
  });

  // Auto-center active day tab on mobile horizontal filmstrip
  if (typeof window !== 'undefined' && window.innerWidth <= 768) {
    requestAnimationFrame(() => {
      const activeDay = container.querySelector('.filmstrip-day.is-selected');
      activeDay?.scrollIntoView?.({ behavior: 'auto', inline: 'center', block: 'nearest' });
    });
  }
}

// ===== START SESSIONS =====
function launchSession(config) {
  const poolSource = config.subjectId
    ? getQuestionsForSubject(config.subjectId, customQuestions)
    : allQuestions;
  const session = createQuizSession(poolSource, config);
  if (!session.items.length) {
    showToast('Không có câu hỏi nào khớp bộ lọc đã chọn.');
    return;
  }
  session.isSrsReview = Boolean(config.isSrsReview);
  session.srsRated = {};
  session.srsInferred = {};
  session.responseMs = {};
  state.session = session;
  switchView('quiz');
  renderQuizChrome();
  renderCurrentQuestion();
  renderPalette();
  startTimer();
}

function startMistakesSession({ subjectId = null, lessonId = null } = {}) {
  const wrongSet = new Set(getWrongIds());
  const targetIds = allQuestions
    .filter(
      (q) =>
        wrongSet.has(q.id) &&
        (!subjectId || q.subjectId === subjectId) &&
        (!lessonId || q.lessonId === lessonId)
    )
    .map((q) => q.id);

  if (!targetIds.length) {
    showToast('Chưa có câu sai nào để ôn lại.');
    return;
  }

  const subj = subjectId ? getSubjectById(subjectId) : null;
  launchSession({
    subjectId: subjectId || null,
    mode: 'practice',
    questionIds: targetIds,
    count: 'all',
    shuffleQuestions: true,
    shuffleOptions: state.composer.shuffleOptions,
    isReviewMistakes: true,
    title: subj ? `Ôn câu sai · ${subj.name}` : `Ôn lại tất cả câu sai (${targetIds.length} câu)`,
  });
}

// ===== QUIZ RENDERING =====
function startSrsSession() {
  const desiredRetention = getPrefs().desiredRetention ?? DEFAULT_DESIRED_RETENTION;
  const dueCards = getDueSrsCards(getSrsCards(), questionsById, getTodayDate(), desiredRetention);
  if (!dueCards.length) {
    showToast('Hôm nay chưa có câu FSRS nào đến hạn.');
    return;
  }
  launchSession({
    subjectId: null,
    mode: 'practice',
    questionIds: dueCards.map((c) => c.questionId),
    count: 'all',
    shuffleQuestions: false,
    shuffleOptions: state.composer.shuffleOptions,
    isReviewMistakes: true,
    isSrsReview: true,
    title: `Ôn FSRS-6 đến hạn (${dueCards.length} câu)`,
  });
}

function ratingLabelVi(key) {
  if (key === 'again') return 'Quên';
  if (key === 'hard') return 'Khó';
  if (key === 'good') return 'Nhớ';
  if (key === 'easy') return 'Rất dễ';
  return '';
}

function renderSrsRatingBarHtml(session, item) {
  const srsMap = getSrsCards();
  const card = srsMap[item.id] || null;
  if (!session.isSrsReview && !card) return '';

  const todayDate = getTodayDate();
  const desiredRetention = getPrefs().desiredRetention ?? DEFAULT_DESIRED_RETENTION;
  const intervals = previewRatingIntervals(card, todayDate, desiredRetention);
  const ratedKey = session.srsRated?.[item.id] || null;
  const inferred = session.srsInferred?.[item.id] || null;
  const respMs = session.responseMs?.[item.id] || null;
  const fmtInt = (days) => (days === 0 ? 'Hôm nay' : `${days} ngày`);

  let metaText = explainSrsCard(card, todayDate, desiredRetention) || 'Chọn để đặt lịch ôn tiếp';
  if (ratedKey && card) {
    const dueParts = toLocalDateKey(card.dueDate).split('-');
    const dueShort = dueParts.length === 3 ? `${dueParts[2]}/${dueParts[1]}` : card.dueDate;
    metaText = `Đã hẹn ôn lại vào ${dueShort}`;
  } else if (inferred && respMs) {
    const sec = (respMs / 1000).toFixed(1);
    const r = getCardRetrievability(card, todayDate, desiredRetention);
    metaText = `${sec}s · FSRS-6 gợi ý: ${ratingLabelVi(inferred)}${r > 0 ? ` · Nhớ ~${Math.round(r * 100)}%` : ''}`;
  }

  return `
    <div class="srs-rating-bar" role="group" aria-label="Đánh giá mức nhớ FSRS-6">
      <div class="srs-rating-head">
        <span class="srs-rating-label">Đánh giá mức nhớ (FSRS-6)</span>
        <span class="${ratedKey ? 'srs-rated-note' : 'srs-rating-hint'}">${escapeHtml(metaText)}</span>
      </div>
      <div class="srs-rating-grid">
        <button type="button" class="srs-rate-btn is-again ${ratedKey === 'again' || (!ratedKey && inferred === 'again') ? 'is-active' : ''}" data-srs-rate="again">
          <strong>Quên</strong><span>${fmtInt(intervals.again)}</span>
        </button>
        <button type="button" class="srs-rate-btn is-hard ${ratedKey === 'hard' || (!ratedKey && inferred === 'hard') ? 'is-active' : ''}" data-srs-rate="hard">
          <strong>Khó</strong><span>${fmtInt(intervals.hard)}</span>
        </button>
        <button type="button" class="srs-rate-btn is-good ${ratedKey === 'good' || (!ratedKey && inferred === 'good') ? 'is-active' : ''}" data-srs-rate="good">
          <strong>Nhớ</strong><span>${fmtInt(intervals.good)}</span>
        </button>
        <button type="button" class="srs-rate-btn is-easy ${ratedKey === 'easy' || (!ratedKey && inferred === 'easy') ? 'is-active' : ''}" data-srs-rate="easy">
          <strong>Rất dễ</strong><span>${fmtInt(intervals.easy)}</span>
        </button>
      </div>
    </div>
  `;
}

function renderQuizChrome() {
  const s = state.session;
  const badge = document.getElementById('quiz-mode-badge');
  badge.textContent = s.isSrsReview ? 'Ôn SRS' : s.isReviewMistakes ? 'Ôn câu sai' : s.mode === 'exam' ? 'Thi thử' : 'Luyện tập';
  badge.classList.toggle('is-exam', s.mode === 'exam');

  const subjBadge = document.getElementById('quiz-subject-badge');
  const subj = s.subjectId ? getSubjectById(s.subjectId) : null;
  if (subj && subjBadge) {
    subjBadge.hidden = false;
    subjBadge.textContent = subj.shortName;
    subjBadge.style.background = subj.accent;
    subjBadge.style.color = getContrastInk(subj.accent);
  } else if (subjBadge) {
    subjBadge.hidden = true;
  }

  document.getElementById('quiz-session-title').textContent = s.title;
}

function updateProgressBar() {
  const s = state.session;
  if (!s) return;
  const answeredCount = s.items.filter((q) => isQuestionAnswered(q, s.answers[q.id])).length;
  const ratio = s.items.length ? answeredCount / s.items.length : 0;
  document.getElementById('quiz-progress-bar').style.setProperty('--progress', String(ratio));
  document.getElementById('palette-progress-text').textContent = `${answeredCount}/${s.items.length}`;
  const topCounter = document.getElementById('quiz-topbar-counter');
  if (topCounter) {
    topCounter.textContent = `${s.currentIndex + 1} / ${s.items.length}`;
  }
  const mobPalBtn = document.getElementById('btn-mobile-palette');
  if (mobPalBtn) {
    mobPalBtn.textContent = `Bảng câu (${s.currentIndex + 1}/${s.items.length})`;
  }
  const finishBtn = document.getElementById('btn-finish-quiz');
  if (finishBtn) {
    finishBtn.disabled = answeredCount === 0;
  }
}

function renderPalette() {
  const s = state.session;
  const grid = document.getElementById('palette-grid');
  if (!s || !grid) return;

  const hasTF = s.items.some((q) => q.type === 'truefalse');

  grid.innerHTML = s.items
    .map((item, idx) => {
      const ans = s.answers[item.id];
      const answered = isQuestionAnswered(item, ans);
      const checked = s.mode === 'practice' && s.checked[item.id];
      const classes = ['palette-btn'];
      if (idx === s.currentIndex) classes.push('is-current');
      if (checked) {
        const ev = evaluateQuestion(item, ans, hasTF);
        classes.push(ev.isCorrect ? 'is-correct' : 'is-wrong');
      } else if (answered) {
        classes.push('is-answered');
      }
      return `<button type="button" class="${classes.join(' ')}" data-idx="${idx}" aria-label="Câu ${idx + 1}">${idx + 1}</button>`;
    })
    .join('');

  updateProgressBar();
}

function renderCurrentQuestion(shakeOnWrong = false) {
  const s = state.session;
  const card = document.getElementById('question-card');
  if (!s || !card) return;

  const item = s.items[s.currentIndex];
  const qKey = `${s.id}:${item.id}`;
  if (state.questionShownKey !== qKey) {
    state.questionShownKey = qKey;
    state.questionShownAt = Date.now();
  }
  const ans = s.answers[item.id];
  const isPractice = s.mode === 'practice';
  const isChecked = isPractice && Boolean(s.checked[item.id]);
  const hasTF = s.items.some((q) => q.type === 'truefalse');
  const itemSubj = item.subjectId ? getSubjectById(item.subjectId) : null;

  const safeItemImages = Array.isArray(item.images)
    ? item.images.filter((src) => isSafeImageUrl(src))
    : [];
  const imgsHtml = safeItemImages.length
    ? `<div class="q-images">${safeItemImages
        .map(
          (src) =>
            `<img class="q-image-thumb" src="${escapeHtml(src)}" alt="Hình minh họa" data-zoom="${escapeHtml(src)}">`
        )
        .join('')}</div>`
    : '';

  const codeHtml = item.codeBlock ? `<pre class="q-code-block">${escapeHtml(item.codeBlock)}</pre>` : '';
  const safeTable = item.tableHtml ? sanitizeTableHtml(item.tableHtml) : '';
  const tableHtml = safeTable ? `<div class="q-table-wrap">${safeTable}</div>` : '';

  let bodyHtml = '';

  if (item.type === 'mcq') {
    const isImageGrid = item.displayOptions.some((o) => o.images && o.images.length > 0 && !o.text);
    bodyHtml = `
      <div class="options-list ${isImageGrid ? 'is-image-grid' : ''}">
        ${item.displayOptions
          .map((opt) => {
            const cls = ['option-btn'];
            const isSelected = ans === opt.displayKey;
            if (isChecked) {
              if (opt.displayKey === item.correctDisplayKey) cls.push('is-correct');
              else if (isSelected) cls.push('is-wrong');
            } else if (isSelected) {
              cls.push('is-selected');
            }

            const optImgs = (opt.images || [])
              .filter((src) => isSafeImageUrl(src))
              .map(
                (src) =>
                  `<img class="option-img" src="${escapeHtml(src)}" alt="Đáp án ${escapeHtml(opt.displayKey)}" data-zoom="${escapeHtml(src)}">`
              )
              .join('');

            return `
              <button
                type="button"
                class="${cls.join(' ')}"
                data-opt-key="${escapeHtml(opt.displayKey)}"
                ${isChecked ? 'disabled' : ''}
              >
                <span class="option-key">${escapeHtml(opt.displayKey)}</span>
                <div class="option-content">
                  ${opt.text ? `<div class="option-text ${isCodeLikeOption(opt.text) ? 'is-code' : ''}">${formatInlineCode(opt.text)}</div>` : ''}
                  ${optImgs}
                </div>
              </button>
            `;
          })
          .join('')}
      </div>
    `;

    if (isChecked) {
      const ev = evaluateQuestion(item, ans, hasTF);
      if (item.explanation) {
        bodyHtml += `
          <div class="explanation-box ${ev.isCorrect ? 'is-correct' : 'is-wrong'}">
            <strong>${ev.isCorrect ? '✓ Chính xác.' : `✗ Chưa đúng — Đáp án đúng: ${item.correctDisplayKey}.`}</strong>
            <div style="margin-top:6px">${formatInlineCode(item.explanation)}</div>
          </div>
        `;
      } else {
        bodyHtml += `
          <div class="feedback-strip ${ev.isCorrect ? 'is-correct' : 'is-wrong'}">
            <span>${ev.isCorrect ? '✓ Chính xác' : `✗ Chưa đúng — Đáp án đúng: ${item.correctDisplayKey}`}</span>
          </div>
        `;
      }
      bodyHtml += renderSrsRatingBarHtml(s, item);
    }
  } else {
    const tfAns = ans && typeof ans === 'object' ? ans : {};
    const allChosen = item.statements.every((st) => typeof tfAns[st.key] === 'boolean');

    bodyHtml = `
      <div class="tf-list">
        ${item.statements
          .map((st) => {
            const val = tfAns[st.key];
            const rowCls = ['tf-row'];
            if (isChecked) rowCls.push(val === st.answer ? 'is-correct' : 'is-wrong');
            return `
              <div class="${rowCls.join(' ')}">
                <div class="tf-statement">
                  <span class="tf-letter">${st.key})</span>
                  <div>
                    <div class="tf-text">${formatInlineCode(st.text)}</div>
                    ${
                      isChecked
                        ? `<div class="tf-meta">
                            <span>Đáp án đúng:</span>
                            <span class="tf-ans-chip ${st.answer ? 'is-true' : 'is-false'}">${st.answer ? 'ĐÚNG' : 'SAI'}</span>
                            ${st.level ? `<span>Mức độ: ${levelLabel(st.level)}</span>` : ''}
                           </div>`
                        : st.level
                          ? `<div class="tf-meta"><span>Mức độ: ${levelLabel(st.level)}</span></div>`
                          : ''
                    }
                  </div>
                </div>
                <div class="tf-actions">
                  <button
                    type="button"
                    class="tf-btn ${val === true ? 'is-selected-true' : ''}"
                    data-tf-key="${st.key}"
                    data-tf-val="true"
                    ${isChecked ? 'disabled' : ''}
                  >Đúng</button>
                  <button
                    type="button"
                    class="tf-btn ${val === false ? 'is-selected-false' : ''}"
                    data-tf-key="${st.key}"
                    data-tf-val="false"
                    ${isChecked ? 'disabled' : ''}
                  >Sai</button>
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
    `;

    if (isPractice && !isChecked) {
      bodyHtml += `
        <div class="tf-check-row">
          <span style="font-size:0.84rem;color:var(--text-dim)">Chọn đủ 4 ý a, b, c, d rồi bấm kiểm tra.</span>
          <button type="button" class="btn-primary" id="btn-check-tf" ${allChosen ? '' : 'disabled'}>
            Kiểm tra đáp án
          </button>
        </div>
      `;
    } else if (isChecked) {
      const ev = evaluateQuestion(item, ans, hasTF);
      bodyHtml += `
        <div class="explanation-box ${ev.isCorrect ? 'is-correct' : 'is-wrong'}">
          <strong>Bạn đúng ${ev.correctCount}/4 ý (+${ev.earnedPoints}đ).</strong>
          Quy tắc THPT 2025: 1 ý = 0.1đ, 2 ý = 0.25đ, 3 ý = 0.5đ, 4 ý = 1.0đ.
        </div>
      `;
      bodyHtml += renderSrsRatingBarHtml(s, item);
    }
  }

  setSafeHtml(card, `
    <div class="q-header">
      <div class="q-tags">
        ${itemSubj ? `<span class="q-tag" style="color:${itemSubj.accent};background:${hexToRgba(itemSubj.accent, 0.14)}">${escapeHtml(itemSubj.shortName)}</span>` : ''}
        <span class="q-tag tag-lesson">${escapeHtml(item.lessonCode)}</span>
        <span class="q-tag tag-type">${item.type === 'mcq' ? 'Trắc nghiệm 4 lựa chọn' : 'Trắc nghiệm Đúng / Sai'}</span>
        ${item.type === 'mcq' ? `<span class="q-tag tag-level-${sanitizeLevel(item.level, 'B')}">${levelLabel(item.level)}</span>` : ''}
      </div>
      <span class="q-counter">Câu ${s.currentIndex + 1} / ${s.items.length}</span>
    </div>

    <div class="q-stem">${formatInlineCode(item.question)}</div>
    ${codeHtml}
    ${tableHtml}
    ${imgsHtml}
    ${bodyHtml}
  `);

  document.getElementById('btn-prev-q').disabled = s.currentIndex === 0;
  const nextBtn = document.getElementById('btn-next-q');
  nextBtn.textContent = s.currentIndex === s.items.length - 1 ? 'Nộp bài' : 'Câu tiếp';

  const shortcutHint = document.getElementById('quiz-shortcut-hint');
  if (shortcutHint) {
    shortcutHint.innerHTML =
      item.type === 'mcq'
        ? '<kbd>1–4</kbd> / <kbd>A–D</kbd> chọn · <kbd>←</kbd> <kbd>→</kbd> chuyển câu'
        : '<kbd>←</kbd> <kbd>→</kbd> chuyển câu · <kbd>Enter</kbd> tiếp';
  }

  card.classList.remove('shake');
  if (shakeOnWrong) {
    void card.offsetWidth;
    card.classList.add('shake');
  } else {
    animateQuestionCard(card);
  }
}

function handleMcqSelect(displayKey) {
  const s = state.session;
  if (!s || s.isSubmitted) return;
  const item = s.items[s.currentIndex];
  const qKey = `${s.id}:${item.id}`;
  if (state.questionShownKey !== qKey) {
    state.questionShownKey = qKey;
    state.questionShownAt = Date.now();
  }
  if (item.type !== 'mcq') return;
  if (s.mode === 'practice' && s.checked[item.id]) return;

  s.answers[item.id] = displayKey;
  let shouldShake = false;

  if (s.mode === 'practice') {
    s.checked[item.id] = true;
    const isCorrect = displayKey === item.correctDisplayKey;
    shouldShake = !isCorrect;
    recordQuestionOutcome(item.id, isCorrect, s.isReviewMistakes);
    triggerHaptic(isCorrect ? 12 : [25, 40, 25]);
    if (!s.srsRated?.[item.id]) {
      const responseMs = state.questionShownAt > 0 ? Math.max(0, Date.now() - state.questionShownAt) : null;
      const desiredRetention = getPrefs().desiredRetention ?? DEFAULT_DESIRED_RETENTION;
      const srsRes = recordSrsOutcome(getSrsCards(), item.id, isCorrect, new Date(), {
        responseMs,
        questionType: item.type,
        desiredRetention,
      });
      if (!s.srsInferred) s.srsInferred = {};
      if (!s.responseMs) s.responseMs = {};
      s.srsInferred[item.id] = srsRes.inferredRating;
      if (responseMs) s.responseMs[item.id] = responseMs;
      if (srsRes.changed) saveSrsCards(srsRes.cards);
    }
    updateBadges();
  }

  renderCurrentQuestion(shouldShake);
  renderPalette();
}

function handleTfSelect(key, val) {
  const s = state.session;
  if (!s || s.isSubmitted) return;
  const item = s.items[s.currentIndex];
  const qKey = `${s.id}:${item.id}`;
  if (state.questionShownKey !== qKey) {
    state.questionShownKey = qKey;
    state.questionShownAt = Date.now();
  }
  if (item.type !== 'truefalse') return;
  if (s.mode === 'practice' && s.checked[item.id]) return;

  if (!s.answers[item.id] || typeof s.answers[item.id] !== 'object') {
    s.answers[item.id] = {};
  }
  s.answers[item.id][key] = val;
  renderCurrentQuestion(false);
  renderPalette();
}

function handleTfCheck() {
  const s = state.session;
  if (!s || s.isSubmitted) return;
  const item = s.items[s.currentIndex];
  const qKey = `${s.id}:${item.id}`;
  if (state.questionShownKey !== qKey) {
    state.questionShownKey = qKey;
    state.questionShownAt = Date.now();
  }
  if (item.type !== 'truefalse' || !isQuestionAnswered(item, s.answers[item.id])) return;
  s.checked[item.id] = true;
  const ev = evaluateQuestion(item, s.answers[item.id], true);
  recordQuestionOutcome(item.id, ev.isCorrect, s.isReviewMistakes);
  if (!s.srsRated?.[item.id]) {
    const responseMs = state.questionShownAt > 0 ? Math.max(0, Date.now() - state.questionShownAt) : null;
    const desiredRetention = getPrefs().desiredRetention ?? DEFAULT_DESIRED_RETENTION;
    const srsRes = recordSrsOutcome(getSrsCards(), item.id, ev.isCorrect, new Date(), {
      responseMs,
      questionType: item.type,
      desiredRetention,
    });
    if (!s.srsInferred) s.srsInferred = {};
    if (!s.responseMs) s.responseMs = {};
    s.srsInferred[item.id] = srsRes.inferredRating;
    if (responseMs) s.responseMs[item.id] = responseMs;
    if (srsRes.changed) saveSrsCards(srsRes.cards);
  }
  updateBadges();
  renderCurrentQuestion(!ev.isCorrect);
  renderPalette();
}

function submitQuiz() {
  const s = state.session;
  if (!s || s.isSubmitted) return;
  stopTimer();
  s.isSubmitted = true;
  s.finishedAt = Date.now();

  const result = gradeSession(s);
  state.lastResult = result;
  state.reviewFilter = 'all';

  let srsMap = getSrsCards();
  let srsChanged = false;
  for (const d of result.details) {
    if (!s.checked[d.item.id]) {
      recordQuestionOutcome(d.item.id, d.isCorrect, s.isReviewMistakes);
      if (!s.srsRated?.[d.item.id]) {
        const srsRes = recordSrsOutcome(srsMap, d.item.id, d.isCorrect, getTodayDate());
        if (srsRes.changed) {
          srsMap = srsRes.cards;
          srsChanged = true;
        }
      }
    }
  }
  if (srsChanged) saveSrsCards(srsMap);

  updateLessonStats(result.perLesson);
  addHistoryEntry({
    subjectId: s.subjectId,
    title: s.title,
    mode: s.mode,
    isReviewMistakes: s.isReviewMistakes,
    score10: result.score10,
    accuracy: result.accuracy,
    totalQuestions: result.totalQuestions,
    totalCorrectFull: result.totalCorrectFull,
    elapsedSeconds: result.elapsedSeconds,
    lessonIds: s.lessonIds,
  });

  switchView('results');
  renderResultsView();
}

function getSemanticScoreColor(score10) {
  const s = Number(score10) || 0;
  if (s >= 8) return '#22c55e';
  if (s >= 5) return '#f59e0b';
  return '#f43f5e';
}

// ===== RESULTS VIEW =====
function renderResultsView() {
  const r = state.lastResult;
  const s = state.session;
  const container = document.getElementById('results-content');
  if (!r || !s || !container) return;

  const subj = s.subjectId ? getSubjectById(s.subjectId) : null;
  const pct = Math.min(100, Math.max(0, r.accuracy));
  const scoreColor = getSemanticScoreColor(r.score10);
  const msg =
    r.score10 >= 9
      ? 'Xuất sắc. Bạn đã nắm rất chắc phần này.'
      : r.score10 >= 7.5
        ? 'Làm tốt lắm. Ôn lại vài câu sai là vững vàng đi thi.'
        : r.score10 >= 5
          ? 'Khá ổn rồi, xem kỹ các câu sai để tăng điểm.'
          : 'Cần ôn kỹ lại nhé. Bấm “Ôn lại câu sai” để luyện tiếp.';

  const lessonRows = Object.values(r.perLesson)
    .map((lb) => {
      const lpct = lb.maxPoints > 0 ? Math.round((lb.earnedPoints / lb.maxPoints) * 100) : 0;
      const ratio = Math.max(0, Math.min(1, lpct / 100));
      return `
        <div class="breakdown-row">
          <div>
            <strong>${escapeHtml(lb.lessonCode)}</strong>
            <small>${escapeHtml(lb.lessonTitle)}</small>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="--progress:${ratio}"></div>
          </div>
          <div class="breakdown-score">${lb.correct}/${lb.total} (${lpct}%)</div>
        </div>
      `;
    })
    .join('');

  const filteredDetails =
    state.reviewFilter === 'wrong' ? r.details.filter((d) => !d.isCorrect) : r.details;

  const reviewItemsHtml = filteredDetails.length
    ? filteredDetails
        .map((d, idx) => {
          const item = d.item;
          let detailHtml = '';
          let statusCls = d.isCorrect ? 'is-correct' : 'is-wrong';
          let statusText = d.isCorrect ? 'ĐÚNG' : 'SAI';

          if (item.type === 'mcq') {
            const correctOpt = item.displayOptions.find((o) => o.displayKey === item.correctDisplayKey);
            const userOpt = item.displayOptions.find((o) => o.displayKey === d.userAnswer);
            if (!d.userAnswer) {
              statusCls = 'is-blank';
              statusText = 'BỎ TRỐNG';
            }
            detailHtml = `
              <div class="review-ans-line">
                Bạn chọn: ${
                  d.userAnswer
                    ? `<span class="${d.isCorrect ? '' : 'user-wrong'}">${d.userAnswer}. ${formatInlineCode(userOpt?.text || '(hình ảnh)')}</span>`
                    : '<span style="color:var(--text-dim)">Bỏ trống</span>'
                }
              </div>
              <div class="review-ans-line">
                Đáp án đúng: <strong>${item.correctDisplayKey}. ${formatInlineCode(correctOpt?.text || '(hình ảnh)')}</strong>
              </div>
              ${item.explanation ? `<div class="explanation-box">${formatInlineCode(item.explanation)}</div>` : ''}
            `;
          } else {
            const tfAnsObj = d.userAnswer && typeof d.userAnswer === 'object' ? d.userAnswer : {};
            const hasAnyTfAnswer = Object.keys(tfAnsObj).length > 0;
            if (!hasAnyTfAnswer) {
              statusCls = 'is-blank';
              statusText = 'BỎ TRỐNG';
            } else if (d.correctCount === 0) {
              statusCls = 'is-wrong';
              statusText = 'SAI 0/4';
            } else {
              statusCls = d.isCorrect ? 'is-correct' : 'is-wrong';
              statusText = `ĐÚNG ${d.correctCount}/4 (+${d.earnedPoints}đ)`;
            }

            detailHtml = item.statements
              .map((st) => {
                const u = tfAnsObj[st.key];
                const ok = u === st.answer;
                return `
                  <div class="review-ans-line">
                    <span style="color:var(--accent);font-family:var(--font-mono)">${st.key})</span>
                    ${formatInlineCode(st.text)}
                    <br/>
                    <span style="font-size:0.82rem">
                      Bạn chọn: <span class="${u === undefined ? '' : ok ? '' : 'user-wrong'}">${u === true ? 'Đúng' : u === false ? 'Sai' : 'Bỏ trống'}</span>,
                      đáp án: <strong>${st.answer ? 'Đúng' : 'Sai'}</strong>
                    </span>
                  </div>
                `;
              })
              .join('');
          }

          return `
            <article class="review-item ${statusCls}">
              <div class="review-item-head">
                <div class="q-tags">
                  <span class="q-tag tag-lesson">${escapeHtml(item.lessonCode)}</span>
                  <span class="q-tag tag-type">${item.type === 'mcq' ? 'Trắc nghiệm' : 'Đúng / Sai'}</span>
                  <span class="q-tag">Câu ${idx + 1}</span>
                </div>
                <span class="review-status ${statusCls}">${statusText}</span>
              </div>
              <div class="q-stem" style="font-size:0.98rem;margin-bottom:8px">${formatInlineCode(item.question)}</div>
              ${item.tableHtml ? `<div class="q-table-wrap">${sanitizeTableHtml(item.tableHtml)}</div>` : ''}
              ${detailHtml}
            </article>
          `;
        })
        .join('')
    : `<div class="empty-state"><h3>Không có câu sai nào</h3><p>Tuyệt vời, bạn trả lời đúng toàn bộ phiên ôn vừa rồi.</p></div>`;

  container.innerHTML = `
    <div class="results-hero">
      <div class="score-ring" style="--pct:${pct}%;--score-color:${scoreColor}">
        <strong>${r.score10.toFixed(2)}</strong>
        <span>/ 10 điểm</span>
      </div>

      <div>
        <span class="section-kicker">${subj ? escapeHtml(subj.name) + ' · ' : ''}${escapeHtml(s.title)}</span>
        <h2 class="results-title">${msg}</h2>
        <p class="results-sub">
          Hoàn thành trong <strong>${formatDuration(r.elapsedSeconds)}</strong> · <strong>${r.score10.toFixed(2)} / 10 điểm</strong>
          <span class="results-sub-mono">(quy đổi từ ${r.rawEarned} / ${r.rawMax}đ gốc · ${r.accuracy}% chính xác)</span>
        </p>

        <div class="results-metrics">
          <div class="metric-chip"><strong>${r.totalCorrectFull}/${r.totalQuestions}</strong> câu đúng hoàn toàn</div>
          ${r.mcqTotal ? `<div class="metric-chip"><strong>${r.mcqCorrect}/${r.mcqTotal}</strong> trắc nghiệm</div>` : ''}
          ${r.tfTotal ? `<div class="metric-chip"><strong>${r.tfSubCorrect}/${r.tfSubTotal}</strong> ý Đúng/Sai</div>` : ''}
        </div>

        <div class="results-actions">
          ${r.wrongIds.length ? `<button class="btn-primary" id="btn-retry-wrong" type="button">Ôn lại ${r.wrongIds.length} câu sai</button>` : ''}
          <button class="btn-secondary" id="btn-retry-same" type="button">Làm lại bộ câu này</button>
          <button class="btn-ghost-sm" id="btn-back-subject" type="button">${subj ? `Về môn ${escapeHtml(subj.shortName)}` : 'Về kệ sách'}</button>
        </div>
      </div>
    </div>

    <div class="breakdown-card">
      <h3>Thống kê theo từng bài</h3>
      <div class="breakdown-list">${lessonRows}</div>
    </div>

    <div class="section-head" style="margin-bottom:18px">
      <div>
        <h3 style="margin:0;font-family:var(--font-display);font-size:1.3rem;font-weight:600">Xem lại bài làm</h3>
      </div>
      <div class="section-tools">
        <button class="chip-btn ${state.reviewFilter === 'all' ? 'is-active' : ''}" data-rfilter="all" type="button">Tất cả (${r.details.length})</button>
        <button class="chip-btn ${state.reviewFilter === 'wrong' ? 'is-active' : ''}" data-rfilter="wrong" type="button">Chỉ câu sai (${r.wrongIds.length})</button>
      </div>
    </div>

    <div class="review-list">${reviewItemsHtml}</div>
  `;

  document.getElementById('btn-retry-wrong')?.addEventListener('click', () => {
    launchSession({
      subjectId: s.subjectId,
      mode: 'practice',
      questionIds: r.wrongIds,
      count: 'all',
      shuffleQuestions: true,
      shuffleOptions: state.composer.shuffleOptions,
      isReviewMistakes: true,
      title: `Ôn câu sai · ${s.title}`,
    });
  });

  document.getElementById('btn-retry-same')?.addEventListener('click', () => {
    launchSession({
      subjectId: s.subjectId,
      mode: s.mode,
      questionIds: s.items.map((x) => x.id),
      count: 'all',
      shuffleQuestions: true,
      shuffleOptions: state.composer.shuffleOptions,
      title: s.title,
    });
  });

  document.getElementById('btn-back-subject')?.addEventListener('click', () => {
    if (subj) switchView('subject', { subjectId: subj.id });
    else switchView('home');
  });

  container.querySelectorAll('[data-rfilter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.reviewFilter = btn.dataset.rfilter;
      renderResultsView();
    });
  });
}

function renderMistakeDetailBody(q, srsCard = null, todayDate = getTodayDate()) {
  const controlsHtml = `
    <div class="srs-card-controls">
      <span class="srs-card-explain">${escapeHtml(explainSrsCard(srsCard, todayDate) || 'Chưa có lịch ôn SRS')}</span>
      <div class="srs-card-btns">
        <button type="button" class="btn-ghost-sm" data-srs-postpone="${escapeHtml(q.id)}">Hoãn +3 ngày</button>
        <button type="button" class="btn-ghost-sm" data-srs-toggle-suspend="${escapeHtml(q.id)}">
          ${srsCard?.suspended ? 'Bật lại SRS' : 'Tạm ẩn khỏi SRS'}
        </button>
      </div>
    </div>
  `;
  if (q.type === 'mcq') {
    const opts = Array.isArray(q.options) ? q.options : [];
    return `
      <div class="mistake-body">
        ${opts
          .map(
            (o) => `
            <div class="mistake-opt-row ${o.key === q.answer ? 'is-answer' : ''}">
              <strong style="font-family:var(--font-mono)">${escapeHtml(o.key)}.</strong>
              <span>${formatInlineCode(o.text || '(hình ảnh)')}</span>
            </div>`
          )
          .join('')}
        ${q.explanation ? `<div class="explanation-box" style="margin-top:4px">${formatInlineCode(q.explanation)}</div>` : ''}
        ${controlsHtml}
      </div>
    `;
  }
  const stmts = Array.isArray(q.statements) ? q.statements : [];
  return `
    <div class="mistake-body">
      ${stmts
        .map(
          (st) => `
          <div class="mistake-opt-row ${st.answer ? 'is-answer' : ''}" style="justify-content:space-between">
            <span><strong style="font-family:var(--font-mono)">${escapeHtml(st.key)})</strong> ${formatInlineCode(st.text)}</span>
            <span class="tf-ans-chip ${st.answer ? 'is-true' : 'is-false'}" style="flex-shrink:0">${st.answer ? 'ĐÚNG' : 'SAI'}</span>
          </div>`
        )
        .join('')}
      ${controlsHtml}
    </div>
  `;
}

function renderForgettingCurveSvg(avgStability, desiredRetention) {
  const days = 30;
  const points = buildForgettingCurvePoints(avgStability, days, desiredRetention);
  const w = 260;
  const h = 92;
  const padL = 26;
  const padR = 10;
  const padT = 10;
  const padB = 20;
  const pw = w - padL - padR;
  const ph = h - padT - padB;

  const toX = (day) => padL + (day / days) * pw;
  const toY = (r) => padT + (1 - Math.max(0, Math.min(1, r))) * ph;

  const linePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(p.day).toFixed(1)} ${toY(p.retention).toFixed(1)}`)
    .join(' ');
  const targetY = toY(desiredRetention).toFixed(1);

  return `
    <div class="fsrs-curve-wrap">
      <div class="fsrs-curve-title">Đường cong quên 30 ngày (S ≈ ${Number(avgStability).toFixed(1)} ngày)</div>
      <svg viewBox="0 0 ${w} ${h}" class="fsrs-curve-svg" role="img" aria-label="Đường cong quên FSRS-6 trong 30 ngày với mục tiêu ghi nhớ ${Math.round(desiredRetention * 100)} phần trăm">
        <line x1="${padL}" y1="${targetY}" x2="${w - padR}" y2="${targetY}" stroke="rgba(45,212,191,0.55)" stroke-dasharray="4 3" stroke-width="1" />
        <text x="${padL - 4}" y="${targetY}" text-anchor="end" dominant-baseline="central" fill="#5eead4" font-size="9">${Math.round(desiredRetention * 100)}%</text>
        <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${h - padB}" stroke="rgba(255,255,255,0.14)" stroke-width="1" />
        <line x1="${padL}" y1="${h - padB}" x2="${w - padR}" y2="${h - padB}" stroke="rgba(255,255,255,0.14)" stroke-width="1" />
        <path d="${linePath}" fill="none" stroke="#e5e7eb" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
        <text x="${padL}" y="${h - 6}" fill="#8e95a6" font-size="9">0n</text>
        <text x="${toX(15).toFixed(1)}" y="${h - 6}" text-anchor="middle" fill="#8e95a6" font-size="9">15n</text>
        <text x="${w - padR}" y="${h - 6}" text-anchor="end" fill="#8e95a6" font-size="9">30n</text>
      </svg>
    </div>
  `;
}

function renderSrsBannerHtml(dueCards, upcomingCards, srsMap = {}, todayDate = getTodayDate()) {
  const desiredRetention = getPrefs().desiredRetention ?? DEFAULT_DESIRED_RETENTION;
  const activeCards = Object.values(srsMap).filter((c) => c && !c.suspended && Number(c.stability) > 0);
  const avgStability = activeCards.length
    ? activeCards.reduce((a, c) => a + Number(c.stability), 0) / activeCards.length
    : 3;
  const avgRetrievability = activeCards.length
    ? Math.round(
        (activeCards.reduce((a, c) => a + getCardRetrievability(c, todayDate, desiredRetention), 0) /
          activeCards.length) *
          100
      )
    : null;
  const retentionOptions = [0.8, 0.85, 0.9, 0.95];

  return `
    <section class="srs-banner" aria-label="Trợ lý trí nhớ FSRS-6">
      <div class="srs-banner-main">
        <div class="srs-banner-kicker">TRỢ LÝ TRÍ NHỚ · FSRS-6 (TS-FSRS)</div>
        <div class="srs-banner-counts">
          <strong>${dueCards.length} câu đến hạn hôm nay</strong>
          <span>· ${upcomingCards.length} câu hẹn ôn tới${avgRetrievability !== null ? ` · Xác suất nhớ TB: ~${avgRetrievability}%` : ''}</span>
        </div>
        <p class="srs-banner-desc">
          Mỗi câu lưu <code>stability</code>, <code>difficulty</code>, <code>lapses</code> riêng và tự suy rating từ đúng/sai + thời gian phản hồi.
        </p>
        <div class="fsrs-retention-row" role="group" aria-label="Mục tiêu ghi nhớ FSRS-6">
          <span class="fsrs-retention-label">Desired retention:</span>
          ${retentionOptions
            .map(
              (r) =>
                `<button type="button" class="chip-btn ${Math.abs(desiredRetention - r) < 0.01 ? 'is-active' : ''}" data-fsrs-retention="${r}">${Math.round(r * 100)}%</button>`
            )
            .join('')}
        </div>
        <div style="margin-top:12px">
          ${
            dueCards.length > 0
              ? `<button type="button" class="btn-primary" id="btn-start-srs-due">Ôn FSRS-6 đến hạn (${dueCards.length})</button>`
              : `<span class="srs-all-clear">Đã hoàn thành lịch hôm nay</span>`
          }
        </div>
      </div>
      ${renderForgettingCurveSvg(avgStability, desiredRetention)}
    </section>
  `;
}

// ===== MISTAKES VIEW =====
function renderMistakesView() {
  const container = document.getElementById('mistakes-content');
  if (!container) return;

  const todayDate = getTodayDate();
  const srsMap = getSrsCards();
  const desiredRetention = getPrefs().desiredRetention ?? DEFAULT_DESIRED_RETENTION;
  const dueCards = getDueSrsCards(srsMap, questionsById, todayDate, desiredRetention);
  const upcomingCards = getUpcomingSrsCards(srsMap, questionsById, todayDate);
  const wrongIdsAll = getWrongIds().filter((id) => questionsById.has(id));
  if (!wrongIdsAll.length) {
    container.innerHTML = `
      <div class="section-head">
        <div>
          <span class="section-kicker">ÔN TẬP</span>
          <h2 class="section-title">Ôn câu sai</h2>
        </div>
        <button class="btn-ghost-sm" type="button" id="btn-mistakes-back">← Về kệ sách</button>
      </div>
      ${dueCards.length > 0 || upcomingCards.length > 0 ? renderSrsBannerHtml(dueCards, upcomingCards, srsMap, todayDate) : ''}
      <div class="empty-state">
        <h3>Chưa có câu sai nào</h3>
        <p>Khi bạn làm sai câu hỏi trong chế độ Luyện tập hoặc Thi thử ở bất kỳ môn nào, chúng sẽ tự động được gom lại ở đây.</p>
        <button class="btn-primary" type="button" id="btn-mistakes-home">Về kệ sách</button>
      </div>
    `;
    document.getElementById('btn-start-srs-due')?.addEventListener('click', startSrsSession);
    container.querySelectorAll('[data-fsrs-retention]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextR = clampRetention(btn.dataset.fsrsRetention);
        savePrefs({ ...getPrefs(), desiredRetention: nextR });
        renderMistakesView();
        showToast(`Đã đặt mục tiêu ghi nhớ FSRS-6: ${Math.round(nextR * 100)}%.`);
      });
    });
    document.getElementById('btn-mistakes-home')?.addEventListener('click', () => switchView('home'));
    document.getElementById('btn-mistakes-back')?.addEventListener('click', () => switchView('home'));
    return;
  }

  const wrongSet = new Set(wrongIdsAll);
  const wrongBySubject = SUBJECTS.map((s) => ({
    subject: s,
    count: allQuestions.filter((q) => q.subjectId === s.id && wrongSet.has(q.id)).length,
  })).filter((x) => x.count > 0);

  if (
    state.mistakesSubjectFilter !== 'all' &&
    !wrongBySubject.some((x) => x.subject.id === state.mistakesSubjectFilter)
  ) {
    state.mistakesSubjectFilter = 'all';
  }

  const targetSubjects =
    state.mistakesSubjectFilter === 'all'
      ? wrongBySubject.map((x) => x.subject)
      : wrongBySubject.filter((x) => x.subject.id === state.mistakesSubjectFilter).map((x) => x.subject);

  const grouped = [];
  for (const subj of targetSubjects) {
    const subjLessons = getLessonsForSubject(subj.id, customQuestions);
    const subjQs = getQuestionsForSubject(subj.id, customQuestions);
    for (const lesson of subjLessons) {
      const items = subjQs.filter((q) => q.lessonId === lesson.id && wrongSet.has(q.id));
      if (items.length > 0) {
        grouped.push({ subject: subj, lesson, items });
      }
    }
  }

  const filteredWrongCount = grouped.reduce((acc, g) => acc + g.items.length, 0);

  container.innerHTML = `
    <div class="section-head">
      <div>
        <span class="section-kicker">CẦN ÔN LẠI</span>
        <h2 class="section-title">Ôn câu sai (${wrongIdsAll.length} câu)</h2>
        <p class="section-desc">Bấm vào từng câu để xem ngay đáp án đúng. Trả lời đúng trong chế độ Ôn câu sai sẽ tự gỡ câu đó khỏi danh sách.</p>
      </div>
      <div class="section-tools">
        <button class="btn-primary" id="btn-practice-all-wrong" type="button">
          ${state.mistakesSubjectFilter === 'all' ? `Ôn tất cả (${wrongIdsAll.length})` : `Ôn môn này (${filteredWrongCount})`}
        </button>
        <button class="btn-danger-tint" id="btn-clear-all-wrong" type="button">Xóa danh sách</button>
      </div>
    </div>

    ${renderSrsBannerHtml(dueCards, upcomingCards, srsMap, todayDate)}

    <div class="filter-bar" role="group" aria-label="Lọc câu sai theo môn học">
      <button type="button" class="chip-btn ${state.mistakesSubjectFilter === 'all' ? 'is-active' : ''}" data-mfilter="all">
        Tất cả (${wrongIdsAll.length})
      </button>
      ${wrongBySubject
        .map(
          ({ subject, count }) => `
          <button type="button" class="chip-btn ${state.mistakesSubjectFilter === subject.id ? 'is-active' : ''}" data-mfilter="${subject.id}">
            <span class="task-chip-dot" style="background:${subject.accent}" aria-hidden="true"></span>
            ${escapeHtml(subject.shortName)} (${count})
          </button>
        `
        )
        .join('')}
    </div>

    ${grouped
      .map((g) => {
        const isExpanded = state.mistakesExpandedLessons.has(g.lesson.id);
        const visibleItems = isExpanded ? g.items : g.items.slice(0, 5);
        const remainCount = g.items.length - visibleItems.length;
        return `
          <div class="mistake-lesson-group">
            <div class="mistake-group-head">
              <h3>
                <span class="task-chip" style="--chip-color:${g.subject.accent}">
                  <span class="task-chip-dot" aria-hidden="true"></span>
                  ${escapeHtml(g.subject.shortName)}
                </span>
                <span>${escapeHtml(g.lesson.code)}: ${escapeHtml(g.lesson.title)}</span>
                <span class="count-tag tag-wrong">${g.items.length} câu</span>
              </h3>
              <div style="display:flex;gap:8px;align-items:center">
                <button class="btn-ghost-sm" type="button" data-wrong-lesson="${escapeHtml(g.lesson.id)}" data-wrong-subj="${g.subject.id}">Ôn bài này</button>
                <button class="btn-danger-tint" type="button" data-clear-lesson="${escapeHtml(g.lesson.id)}">Xóa</button>
              </div>
            </div>
            <div class="review-list">
              ${visibleItems
                .map(
                  (q) => `
                  <details class="mistake-details">
                    <summary class="mistake-summary">
                      <div class="mistake-summary-left">
                        <div class="q-tags">
                          <span class="q-tag tag-type">${q.type === 'mcq' ? 'Trắc nghiệm' : 'Đúng / Sai'}</span>
                          ${q.level && q.level !== 'Mixed' ? `<span class="q-tag tag-level-${sanitizeLevel(q.level, 'B')}">${levelLabel(q.level)}</span>` : ''}
                          ${srsMap[q.id] ? `<span class="srs-status-pill ${srsMap[q.id].suspended ? 'is-suspended' : ''}">${escapeHtml(explainSrsCard(srsMap[q.id], todayDate))}</span>` : ''}
                        </div>
                        <div class="mistake-summary-q">${formatInlineCode(q.question)}</div>
                      </div>
                      <span class="mistake-chevron" aria-hidden="true">▾</span>
                    </summary>
                    ${renderMistakeDetailBody(q, srsMap[q.id] || null, todayDate)}
                  </details>
                `
                )
                .join('')}
              ${
                remainCount > 0
                  ? `<button type="button" class="btn-secondary" style="justify-self:start" data-expand-mistake-lesson="${escapeHtml(g.lesson.id)}">Xem thêm ${remainCount} câu</button>`
                  : g.items.length > 5 && isExpanded
                    ? `<button type="button" class="btn-ghost-sm" style="justify-self:start" data-collapse-mistake-lesson="${escapeHtml(g.lesson.id)}">Thu gọn</button>`
                    : ''
              }
            </div>
          </div>
        `;
      })
      .join('')}
  `;

  document.getElementById('btn-start-srs-due')?.addEventListener('click', startSrsSession);

  container.querySelectorAll('[data-fsrs-retention]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextR = clampRetention(btn.dataset.fsrsRetention);
      savePrefs({ ...getPrefs(), desiredRetention: nextR });
      renderMistakesView();
      showToast(`Đã đặt mục tiêu ghi nhớ FSRS-6: ${Math.round(nextR * 100)}%.`);
    });
  });

  container.querySelectorAll('[data-srs-postpone]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const qid = btn.dataset.srsPostpone;
      const current = getSrsCards()[qid] || createSrsCard(qid, getTodayDate());
      upsertSrsCard(rescheduleSrsCard(current, 3, getTodayDate()));
      renderMistakesView();
      if (state.view === 'home') renderHomeTodayCard();
      showToast('Đã hoãn lịch ôn SRS câu này thêm 3 ngày.');
    });
  });

  container.querySelectorAll('[data-srs-toggle-suspend]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const qid = btn.dataset.srsToggleSuspend;
      const current = getSrsCards()[qid] || createSrsCard(qid, getTodayDate());
      const next = setSrsCardSuspended(current, !current.suspended);
      upsertSrsCard(next);
      renderMistakesView();
      if (state.view === 'home') renderHomeTodayCard();
      showToast(next.suspended ? 'Đã tạm ẩn câu khỏi lịch SRS.' : 'Đã bật lại lịch SRS cho câu này.');
    });
  });

  container.querySelectorAll('[data-mfilter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.mistakesSubjectFilter = btn.dataset.mfilter;
      renderMistakesView();
    });
  });

  container.querySelectorAll('[data-expand-mistake-lesson]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.mistakesExpandedLessons.add(btn.dataset.expandMistakeLesson);
      renderMistakesView();
    });
  });

  container.querySelectorAll('[data-collapse-mistake-lesson]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.mistakesExpandedLessons.delete(btn.dataset.collapseMistakeLesson);
      renderMistakesView();
    });
  });

  document.getElementById('btn-practice-all-wrong')?.addEventListener('click', () => {
    startMistakesSession({
      subjectId: state.mistakesSubjectFilter === 'all' ? null : state.mistakesSubjectFilter,
    });
  });

  document.getElementById('btn-clear-all-wrong')?.addEventListener('click', async () => {
    const ok = await askConfirm({
      title: 'Xóa danh sách câu sai',
      message: `Bạn có chắc muốn xóa toàn bộ ${wrongIdsAll.length} câu sai đang lưu trên máy?`,
      confirmLabel: 'Xóa tất cả',
      danger: true,
    });
    if (!ok) return;
    clearWrongIds();
    updateBadges();
    renderMistakesView();
    showToast('Đã xóa danh sách câu sai.');
  });

  container.querySelectorAll('[data-wrong-lesson]').forEach((btn) => {
    btn.addEventListener('click', () =>
      startMistakesSession({
        subjectId: btn.dataset.wrongSubj,
        lessonId: btn.dataset.wrongLesson,
      })
    );
  });

  container.querySelectorAll('[data-clear-lesson]').forEach((btn) => {
    btn.addEventListener('click', () => {
      clearWrongIds(btn.dataset.clearLesson, allQuestions);
      updateBadges();
      renderMistakesView();
      showToast('Đã xóa câu sai của bài này.');
    });
  });
}

// ===== HISTORY VIEW =====
function renderHistoryView() {
  const container = document.getElementById('history-content');
  if (!container) return;
  const history = getHistory();

  if (!history.length) {
    container.innerHTML = `
      <div class="section-head">
        <div>
          <span class="section-kicker">KẾT QUẢ</span>
          <h2 class="section-title">Lịch sử làm bài</h2>
        </div>
        <button class="btn-ghost-sm" type="button" id="btn-hist-back">← Về kệ sách</button>
      </div>
      <div class="empty-state">
        <h3>Chưa có lượt làm bài nào</h3>
        <p>Hoàn thành một bài luyện tập hoặc thi thử, điểm số và thống kê sẽ được lưu lại tại đây.</p>
        <button class="btn-primary" type="button" id="btn-hist-home">Về kệ sách</button>
      </div>
    `;
    document.getElementById('btn-hist-home')?.addEventListener('click', () => switchView('home'));
    document.getElementById('btn-hist-back')?.addEventListener('click', () => switchView('home'));
    return;
  }

  const subjectsInHistory = SUBJECTS.map((s) => ({
    subject: s,
    count: history.filter((h) => h.subjectId === s.id).length,
  })).filter((x) => x.count > 0);

  if (
    state.historySubjectFilter !== 'all' &&
    !subjectsInHistory.some((x) => x.subject.id === state.historySubjectFilter)
  ) {
    state.historySubjectFilter = 'all';
  }

  const filtered =
    state.historySubjectFilter === 'all'
      ? history
      : history.filter((h) => h.subjectId === state.historySubjectFilter);

  container.innerHTML = `
    <div class="section-head">
      <div>
        <span class="section-kicker">KẾT QUẢ</span>
        <h2 class="section-title">Lịch sử làm bài</h2>
        <p class="section-desc">${history.length} lượt làm bài gần nhất được lưu trên trình duyệt.</p>
      </div>
      <div class="section-tools">
        <button class="btn-ghost-sm" id="btn-hist-back" type="button">← Về kệ sách</button>
        <button class="btn-danger-tint" id="btn-clear-history" type="button">Xóa lịch sử</button>
      </div>
    </div>

    ${
      subjectsInHistory.length > 1
        ? `<div class="filter-bar" role="group" aria-label="Lọc lịch sử theo môn học">
            <button type="button" class="chip-btn ${state.historySubjectFilter === 'all' ? 'is-active' : ''}" data-hfilter="all">
              Tất cả (${history.length})
            </button>
            ${subjectsInHistory
              .map(
                ({ subject, count }) => `
                <button type="button" class="chip-btn ${state.historySubjectFilter === subject.id ? 'is-active' : ''}" data-hfilter="${subject.id}">
                  <span class="task-chip-dot" style="background:${subject.accent}" aria-hidden="true"></span>
                  ${escapeHtml(subject.shortName)} (${count})
                </button>
              `
              )
              .join('')}
          </div>`
        : ''
    }

    <div class="history-list">
      ${filtered
        .map((h, i) => {
          const origIdx = history.indexOf(h);
          const subj = h.subjectId ? getSubjectById(h.subjectId) : null;
          const scoreColor = getSemanticScoreColor(h.score10);
          return `
            <div class="history-card">
              <div class="history-score" style="color:${scoreColor}">${Number(h.score10).toFixed(2)}</div>
              <div class="history-info">
                <h4>
                  ${subj ? `<span class="planner-subject-pill" style="--c:${getPlannerAccent(subj.id)}"><span class="planner-subject-dot" aria-hidden="true"></span>${escapeHtml(subj.shortName)}</span>` : ''}
                  <span>${escapeHtml(h.title || 'Phiên ôn tập')}</span>
                </h4>
                <p>
                  ${h.isReviewMistakes ? 'Ôn câu sai' : h.mode === 'exam' ? 'Thi thử' : 'Luyện tập'} ·
                  ${h.totalCorrectFull}/${h.totalQuestions} câu đúng (${h.accuracy}%) ·
                  ${formatDuration(h.elapsedSeconds)} ·
                  ${formatTimeAgo(h.createdAt)}
                </p>
              </div>
              <button
                type="button"
                class="btn-secondary"
                data-hist-retry="${origIdx >= 0 ? origIdx : i}"
              >
                Làm lại
              </button>
            </div>
          `;
        })
        .join('')}
    </div>
  `;

  document.getElementById('btn-hist-back')?.addEventListener('click', () => switchView('home'));

  container.querySelectorAll('[data-hfilter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.historySubjectFilter = btn.dataset.hfilter;
      renderHistoryView();
    });
  });

  container.querySelectorAll('[data-hist-retry]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const entry = history[Number(btn.dataset.histRetry)];
      if (!entry) return;
      const lessons = entry.lessonIds?.length ? entry.lessonIds : undefined;
      launchSession({
        subjectId: entry.subjectId || null,
        mode: entry.mode || 'practice',
        lessonIds: lessons,
        type: 'all',
        level: 'all',
        count: entry.totalQuestions ? String(entry.totalQuestions) : 'all',
        shuffleQuestions: true,
        shuffleOptions: state.composer.shuffleOptions,
        title: entry.title || 'Phiên ôn tập',
      });
    });
  });

  document.getElementById('btn-clear-history')?.addEventListener('click', async () => {
    const ok = await askConfirm({
      title: 'Xóa lịch sử làm bài',
      message: 'Xóa toàn bộ lịch sử điểm đang lưu trên trình duyệt này?',
      confirmLabel: 'Xóa lịch sử',
      danger: true,
    });
    if (!ok) return;
    clearHistory();
    renderHistoryView();
    updateBadges();
    showToast('Đã xóa lịch sử làm bài.');
  });
}

// ===== BACKUP DIALOG =====
function openBackupDialog() {
  closeNavDrawer();
  const dialog = document.getElementById('backup-dialog');
  const statsBox = document.getElementById('backup-stats');
  const statusEl = document.getElementById('backup-status');
  if (!dialog) return;

  const data = exportAllData();
  if (statsBox) {
    statsBox.innerHTML = `
      <div class="backup-stat-cell"><strong>${data.tasks.length}</strong><span>Nhiệm vụ</span></div>
      <div class="backup-stat-cell"><strong>${data.customQuestions.length}</strong><span>Câu tự thêm</span></div>
      <div class="backup-stat-cell"><strong>${data.wrongIds.length}</strong><span>Câu sai</span></div>
      <div class="backup-stat-cell"><strong>${Object.keys(data.srsCards || {}).length}</strong><span>Thẻ SRS</span></div>
      <div class="backup-stat-cell"><strong>${data.history.length}</strong><span>Lượt làm bài</span></div>
    `;
  }
  if (statusEl) {
    statusEl.hidden = true;
    statusEl.className = 'dialog-status';
    statusEl.textContent = '';
  }
  const quotaText = document.getElementById('storage-quota-text');
  const persistBtn = document.getElementById('btn-request-persist');
  if (quotaText && navigator.storage?.estimate) {
    navigator.storage
      .estimate()
      .then(({ usage = 0, quota = 0 }) => {
        const usedMb = (usage / (1024 * 1024)).toFixed(2);
        const quotaMb = quota > 0 ? (quota / (1024 * 1024)).toFixed(0) : '—';
        quotaText.textContent = `Bộ nhớ đã dùng: ${usedMb} MB / ${quotaMb} MB`;
      })
      .catch(() => {
        quotaText.textContent = 'Không đọc được dung lượng bộ nhớ.';
      });
  } else if (quotaText) {
    quotaText.textContent = 'Trình duyệt không hỗ trợ đo dung lượng.';
  }
  if (persistBtn && navigator.storage?.persisted) {
    navigator.storage
      .persisted()
      .then((ok) => {
        persistBtn.textContent = ok ? 'Đã bật lưu bền vững' : 'Bật lưu trữ bền vững';
        persistBtn.disabled = Boolean(ok);
      })
      .catch(() => {});
  }
  dialog.showModal();
}

function setDialogStatus(id, message, isError = false) {
  const el = document.getElementById(id);
  if (!el) return;
  el.hidden = false;
  el.textContent = message;
  el.className = `dialog-status${isError ? ' is-error' : ''}`;
}

// ===== ADD QUESTION DIALOG =====
function syncAddQuestionTypeUI() {
  const typeVal = document.getElementById('aq-type-select')?.value || 'mcq';
  const isMcq = typeVal === 'mcq';
  const mcqFields = document.getElementById('aq-mcq-fields');
  const tfFields = document.getElementById('aq-tf-fields');
  const levelRow = document.getElementById('aq-level-row');
  if (mcqFields) mcqFields.hidden = !isMcq;
  if (tfFields) tfFields.hidden = isMcq;
  if (levelRow) levelRow.hidden = !isMcq;
}

function openAddQuestionDialog(subjectId) {
  const dialog = document.getElementById('add-question-dialog');
  const subject = getSubjectById(subjectId);
  if (!dialog || !subject) return;

  dialog.dataset.subjectId = subject.id;
  document.getElementById('add-q-subject-kicker').textContent = subject.name.toUpperCase();
  document.getElementById('add-question-dialog-title').textContent = `Thêm câu hỏi · ${subject.name}`;

  const lessons = getLessonsForSubject(subject.id, customQuestions);
  const sel = document.getElementById('aq-lesson-select');
  sel.innerHTML =
    lessons
      .map(
        (l) =>
          `<option value="${escapeHtml(l.id)}" data-code="${escapeHtml(l.code)}" data-title="${escapeHtml(l.title)}">${escapeHtml(l.code)}: ${escapeHtml(l.title)}</option>`
      )
      .join('') + `<option value="__new__">+ Tạo bài học mới...</option>`;

  document.getElementById('aq-new-lesson-row').hidden = true;
  document.getElementById('add-question-form')?.reset();
  document.getElementById('aq-bulk-json').value = '';
  document.getElementById('aq-single-status').hidden = true;
  document.getElementById('aq-bulk-status').hidden = true;
  syncAddQuestionTypeUI();

  switchAddQTab('single');
  dialog.showModal();
}

function switchAddQTab(tabName) {
  document.querySelectorAll('[data-aq-tab]').forEach((btn) => {
    const active = btn.dataset.aqTab === tabName;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  document.getElementById('aq-panel-single').hidden = tabName !== 'single';
  document.getElementById('aq-panel-bulk').hidden = tabName !== 'bulk';
}

function slugifyLessonId(subjectId, lessonCode) {
  const clean = String(lessonCode || 'bai-moi')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `${subjectId}-${clean || 'bai-moi'}`;
}

function renderAtlasView() {
  const container = document.getElementById('atlas-content');
  if (!container) return;

  const graph = buildAtlasGraphData({
    subjects: SUBJECTS,
    allQuestions,
    lessonStats: getLessonStats(),
    srsCards: getSrsCards(),
    now: getTodayDate(),
  });
  const lessonNodes = graph.nodes.filter((n) => n.kind === 'lesson');

  container.innerHTML = `
    <div class="section-head">
      <div>
        <span class="section-kicker">DATA VISUALIZATION · CANVAS 2D</span>
        <h2 class="section-title">Bản đồ tri thức (Atlas)</h2>
        <p class="section-desc">
          Kéo để di chuyển, cuộn để phóng to/thu nhỏ. Bấm trực tiếp vào nút bài học để luyện ngay. Bảng màu <code>oklch</code> thân thiện người mù màu.
        </p>
      </div>
      <div class="section-tools">
        <button type="button" class="btn-secondary" id="btn-atlas-reset">Căn giữa</button>
        <button type="button" class="btn-ghost-sm" id="btn-atlas-back">← Về kệ sách</button>
      </div>
    </div>

    <div class="atlas-legend" aria-label="Chú thích màu mức thành thạo">
      <span><i style="background:oklch(0.68 0.02 250)"></i>Chưa học</span>
      <span><i style="background:oklch(0.75 0.16 55)"></i>Cần củng cố (&lt;50%)</span>
      <span><i style="background:oklch(0.76 0.13 220)"></i>Khá (50–79%)</span>
      <span><i style="background:oklch(0.80 0.15 165)"></i>Vững (≥80%)</span>
      <span><i style="background:transparent;border:2px solid #f8fafc"></i>Có câu FSRS đến hạn</span>
    </div>

    <div class="atlas-stage">
      <canvas id="atlas-canvas" class="atlas-canvas" aria-label="Đồ thị bản đồ tri thức 9 môn học"></canvas>
      <div class="atlas-tooltip" id="atlas-tooltip" aria-live="polite">Rê chuột hoặc bấm vào một bài học để xem chi tiết</div>
    </div>

    <div class="atlas-accessible-list" aria-label="Danh sách bài học truy cập bằng bàn phím">
      ${SUBJECTS.map((subj) => {
        const items = lessonNodes.filter((n) => n.subjectId === subj.id);
        if (!items.length) return '';
        return `
          <div class="atlas-subj-group">
            <h3 style="color:${subj.accent}">${escapeHtml(subj.name)}</h3>
            <div class="atlas-chip-row">
              ${items
                .map(
                  (n) =>
                    `<button type="button" class="chip-btn" data-atlas-lesson="${escapeHtml(n.lessonId)}" data-atlas-subj="${escapeHtml(n.subjectId)}">${escapeHtml(n.lessonCode)}${n.practiced ? ` · ${n.mastery}%` : ''}</button>`
                )
                .join('')}
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;

  document.getElementById('btn-atlas-back')?.addEventListener('click', () => navigateToView('home'));
  const canvas = document.getElementById('atlas-canvas');
  const tooltip = document.getElementById('atlas-tooltip');

  atlasController?.destroy();
  atlasController = initAtlasCanvas(canvas, graph, {
    onHoverNode(node) {
      if (!tooltip) return;
      if (!node) {
        tooltip.textContent = 'Rê chuột hoặc bấm vào một bài học để xem chi tiết';
        return;
      }
      if (node.kind === 'subject') {
        tooltip.textContent = `${node.label} · ${node.questionCount} câu hỏi (bấm để mở môn)`;
      } else {
        tooltip.textContent = `${node.label} · ${node.questionCount} câu · ${node.practiced ? `${node.mastery}%` : 'Chưa luyện'}${node.dueCount ? ` · ${node.dueCount} câu FSRS đến hạn` : ''}`;
      }
    },
    onSelectLesson(node) {
      if (node.kind === 'subject') {
        navigateToView('subject', { subjectId: node.subjectId });
      } else {
        launchSession({
          subjectId: node.subjectId,
          mode: 'practice',
          lessonIds: [node.lessonId],
          count: 'all',
          shuffleQuestions: true,
          shuffleOptions: state.composer.shuffleOptions,
          title: node.label,
        });
      }
    },
  });

  document.getElementById('btn-atlas-reset')?.addEventListener('click', () => atlasController?.resetView());
  container.querySelectorAll('[data-atlas-lesson]').forEach((btn) => {
    btn.addEventListener('click', () => {
      launchSession({
        subjectId: btn.dataset.atlasSubj,
        mode: 'practice',
        lessonIds: [btn.dataset.atlasLesson],
        count: 'all',
        shuffleQuestions: true,
        shuffleOptions: state.composer.shuffleOptions,
        title: btn.textContent.trim(),
      });
    });
  });
}

function updateFocusTimerUI() {
  const disp = document.getElementById('focus-timer-display');
  const phaseEl = document.getElementById('focus-phase-label');
  const btn = document.getElementById('focus-start-pause');
  if (disp) disp.textContent = formatDuration(focusState.remainingSec);
  if (phaseEl) phaseEl.textContent = focusState.phase;
  if (btn) btn.textContent = focusState.running ? 'Tạm dừng' : 'Bắt đầu';
}

function stopFocusTimer() {
  if (focusState.timerId) {
    clearInterval(focusState.timerId);
    focusState.timerId = null;
  }
  focusState.running = false;
  updateFocusTimerUI();
}

function openFocusStudio() {
  const dialog = document.getElementById('focus-studio');
  if (!dialog) return;
  const sel = document.getElementById('focus-task-select');
  if (sel) {
    const todayTasks = getTasksForDate(getTasks(), getTodayDate());
    sel.innerHTML =
      `<option value="">Tự học tự do</option>` +
      todayTasks
        .map((t) => `<option value="${escapeHtml(t.id)}">${escapeHtml(t.title)}</option>`)
        .join('');
  }
  updateFocusTimerUI();
  dialog.showModal();
}

// ===== LIGHTBOX =====
function openLightbox(src) {
  if (!isSafeImageUrl(src)) return;
  const lb = document.getElementById('lightbox');
  const img = document.getElementById('lightbox-img');
  if (!lb || !img) return;
  img.src = src;
  lb.hidden = false;
}

function closeLightbox() {
  const lb = document.getElementById('lightbox');
  if (lb) lb.hidden = true;
}

// ===== EVENT WIRING =====
function bindEvents() {
  window.addEventListener('hashchange', handleHashChange);
  window.addEventListener('popstate', handleHashChange);

  // Header CTAs & Drawer Toggle
  document.getElementById('btn-nav-planner')?.addEventListener('click', async (e) => {
    if (!(await confirmLeaveQuizIfNeeded())) return;
    closeNavDrawer();
    const action = e.currentTarget?.dataset.headerAction || 'planner';
    navigateToView(action === 'home' ? 'home' : 'planner');
  });

  document.getElementById('btn-menu-open')?.addEventListener('click', openNavDrawer);
  document.getElementById('btn-menu-close')?.addEventListener('click', closeNavDrawer);
  document.getElementById('drawer-backdrop')?.addEventListener('click', closeNavDrawer);

  // Brand, Drawer & Footer Nav buttons
  document.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!(await confirmLeaveQuizIfNeeded())) return;
      closeNavDrawer();
      navigateToView(btn.dataset.nav);
    });
  });

  // Custom Cover Photo Upload Handler
  document.getElementById('input-custom-cover')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const subjectId = state.pendingCoverSubjectId || state.activeSubjectId;
    if (!file || !subjectId) return;
    try {
      const dataUrl = await compressCoverFileToDataUrl(file);
      const saved = setCustomCover(subjectId, dataUrl);
      if (!saved) {
        showToast('Bộ nhớ trình duyệt đầy, hãy chọn ảnh nhẹ hơn.');
        return;
      }
      if (state.view === 'subject') renderSubjectWorkspaceView();
      if (state.view === 'home') renderHomeShelves();
      if (state.view === 'subjects') renderSubjectsHubView();
      showToast('Đã cập nhật ảnh bìa sách giáo khoa.');
    } catch (err) {
      showToast(err?.message || 'Không thể tải ảnh bìa lên.');
    }
  });

  // Backup dialog
  document.getElementById('btn-open-backup')?.addEventListener('click', openBackupDialog);
  document.getElementById('btn-footer-backup')?.addEventListener('click', openBackupDialog);
  document.getElementById('btn-request-persist')?.addEventListener('click', async () => {
    if (!navigator.storage?.persist) {
      showToast('Trình duyệt không hỗ trợ yêu cầu lưu trữ bền vững.');
      return;
    }
    try {
      const granted = await navigator.storage.persist();
      const btn = document.getElementById('btn-request-persist');
      if (btn && granted) {
        btn.textContent = 'Đã bật lưu bền vững';
        btn.disabled = true;
      }
      showToast(granted ? 'Đã bật lưu trữ bền vững cho dữ liệu học tập.' : 'Trình duyệt chưa cấp quyền lưu trữ bền vững.');
    } catch {
      showToast('Không thể bật lưu trữ bền vững.');
    }
  });
  document.getElementById('backup-dialog-close')?.addEventListener('click', () => {
    document.getElementById('backup-dialog')?.close();
  });

  document.getElementById('btn-export-backup')?.addEventListener('click', () => {
    const payload = exportAllData();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mthong-study-backup-${formatDateKey(new Date())}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setDialogStatus('backup-status', 'Đã tải xuống file sao lưu .json thành công.');
  });

  document.getElementById('input-import-backup')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_BACKUP_BYTES) {
      setDialogStatus('backup-status', 'Tệp sao lưu vượt quá giới hạn 2 MB.', true);
      return;
    }
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = importAllData(parsed);
      if (!res.ok) {
        setDialogStatus('backup-status', res.error || 'Tệp sao lưu không hợp lệ.', true);
        return;
      }
      refreshQuestionBank();
      updateBadges();
      if (state.view === 'home') renderHomeView();
      if (state.view === 'subjects') renderSubjectsHubView();
      if (state.view === 'subject') renderSubjectWorkspaceView();
      if (state.view === 'planner') renderPlannerView();
      if (state.view === 'mistakes') renderMistakesView();
      if (state.view === 'history') renderHistoryView();
      setDialogStatus(
        'backup-status',
        `Khôi phục thành công (${res.counts?.tasks ?? 0} nhiệm vụ, ${res.counts?.customQuestions ?? 0} câu tự thêm, ${res.counts?.history ?? 0} lịch sử).`
      );
      showToast('Đã khôi phục dữ liệu từ bản sao lưu.');
    } catch {
      setDialogStatus('backup-status', 'Không thể đọc tệp JSON. Vui lòng kiểm tra lại định dạng.', true);
    }
  });

  // Add Question Dialog wiring with unsaved-draft confirmation (U-12)
  const aqDialog = document.getElementById('add-question-dialog');
  const tryCloseAqDialog = async () => {
    const stemVal = document.getElementById('aq-stem')?.value.trim() || '';
    const bulkVal = document.getElementById('aq-bulk-json')?.value.trim() || '';
    if (stemVal || bulkVal) {
      const ok = await askConfirm({
        title: 'Bỏ nội dung đang nhập?',
        message: 'Câu hỏi bạn đang soạn chưa được lưu và sẽ bị mất nếu đóng hộp thoại.',
        confirmLabel: 'Đóng bỏ nháp',
        cancelLabel: 'Tiếp tục soạn',
        danger: true,
      });
      if (!ok) return;
    }
    aqDialog?.close();
  };
  document.getElementById('add-q-close')?.addEventListener('click', tryCloseAqDialog);
  document.getElementById('aq-cancel-btn')?.addEventListener('click', tryCloseAqDialog);
  document.getElementById('aq-bulk-cancel')?.addEventListener('click', tryCloseAqDialog);
  aqDialog?.addEventListener('cancel', (e) => {
    const stemVal = document.getElementById('aq-stem')?.value.trim() || '';
    const bulkVal = document.getElementById('aq-bulk-json')?.value.trim() || '';
    if (stemVal || bulkVal) {
      e.preventDefault();
      tryCloseAqDialog();
    }
  });

  document.querySelectorAll('[data-aq-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchAddQTab(btn.dataset.aqTab));
  });

  document.getElementById('aq-type-select')?.addEventListener('change', syncAddQuestionTypeUI);
  document.getElementById('aq-lesson-select')?.addEventListener('change', (e) => {
    document.getElementById('aq-new-lesson-row').hidden = e.target.value !== '__new__';
  });

  document.getElementById('add-question-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const subjectId = aqDialog?.dataset.subjectId || state.activeSubjectId;
    const sel = document.getElementById('aq-lesson-select');
    const isNewLesson = sel.value === '__new__';

    let lessonId = sel.value;
    let lessonCode = sel.selectedOptions[0]?.dataset.code || 'Bài 1';
    let lessonTitle = sel.selectedOptions[0]?.dataset.title || 'Bài học';

    if (isNewLesson) {
      lessonCode = document.getElementById('aq-new-lesson-code')?.value.trim();
      lessonTitle = document.getElementById('aq-new-lesson-title')?.value.trim();
      if (!lessonCode || !lessonTitle) {
        setDialogStatus('aq-single-status', 'Vui lòng nhập mã bài và tên bài học mới.', true);
        return;
      }
      lessonId = slugifyLessonId(subjectId, lessonCode);
    }

    const question = document.getElementById('aq-stem')?.value.trim();
    const codeBlock = document.getElementById('aq-code')?.value.trim() || null;
    const type = document.getElementById('aq-type-select')?.value || 'mcq';

    if (!question) {
      setDialogStatus('aq-single-status', 'Vui lòng nhập nội dung câu hỏi.', true);
      return;
    }

    const baseObj = {
      id: `custom-${subjectId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      subjectId,
      lessonId,
      lessonCode,
      lessonTitle,
      number: 999,
      type,
      question,
      codeBlock,
      tableHtml: null,
      images: [],
    };

    if (type === 'mcq') {
      const a = document.getElementById('aq-opt-a')?.value.trim();
      const b = document.getElementById('aq-opt-b')?.value.trim();
      const c = document.getElementById('aq-opt-c')?.value.trim();
      const d = document.getElementById('aq-opt-d')?.value.trim();
      if (!a || !b || !c || !d) {
        setDialogStatus('aq-single-status', 'Vui lòng nhập đầy đủ 4 phương án A, B, C, D.', true);
        return;
      }
      baseObj.level = document.getElementById('aq-level-select')?.value || 'B';
      baseObj.options = [
        { key: 'A', text: a, images: [] },
        { key: 'B', text: b, images: [] },
        { key: 'C', text: c, images: [] },
        { key: 'D', text: d, images: [] },
      ];
      baseObj.answer = document.getElementById('aq-answer-select')?.value || 'A';
      baseObj.explanation = document.getElementById('aq-explanation')?.value.trim() || '';
    } else {
      const statements = ['a', 'b', 'c', 'd'].map((k) => ({
        key: k,
        text: document.getElementById(`aq-tf-${k}-text`)?.value.trim() || '',
        answer: document.getElementById(`aq-tf-${k}-ans`)?.value === 'true',
        level: 'H',
      }));
      if (statements.some((s) => !s.text)) {
        setDialogStatus('aq-single-status', 'Vui lòng nhập đầy đủ 4 phát biểu a, b, c, d.', true);
        return;
      }
      baseObj.level = 'Mixed';
      baseObj.statements = statements;
    }

    addCustomQuestion(baseObj);
    refreshQuestionBank();
    updateBadges();
    getSelectedLessonSet(subjectId).add(lessonId);
    aqDialog?.close();
    renderSubjectWorkspaceView();
    showToast('Đã thêm câu hỏi mới vào môn học.');
  });

  document.getElementById('aq-bulk-file')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_BULK_JSON_BYTES) {
      setDialogStatus('aq-bulk-status', 'Tệp JSON vượt quá giới hạn 1 MB.', true);
      return;
    }
    try {
      const text = await file.text();
      document.getElementById('aq-bulk-json').value = text;
    } catch {
      setDialogStatus('aq-bulk-status', 'Không đọc được tệp JSON.', true);
    }
  });

  document.getElementById('aq-bulk-import-btn')?.addEventListener('click', () => {
    const subjectId = aqDialog?.dataset.subjectId || state.activeSubjectId;
    const raw = document.getElementById('aq-bulk-json')?.value.trim();
    if (!raw) {
      setDialogStatus('aq-bulk-status', 'Hãy dán mảng JSON hoặc chọn tệp .json.', true);
      return;
    }
    if (raw.length > MAX_BULK_JSON_BYTES) {
      setDialogStatus('aq-bulk-status', 'Nội dung JSON vượt quá giới hạn 1 MB.', true);
      return;
    }
    try {
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.questions) ? parsed.questions : null;
      if (!list) {
        setDialogStatus('aq-bulk-status', 'JSON phải là một mảng câu hỏi `[...]` hoặc `{ "questions": [...] }`.', true);
        return;
      }
      const normalized = list.map((q) => {
        const sid = q && typeof q.subjectId === 'string' && q.subjectId.trim() ? q.subjectId.trim() : subjectId;
        const lCode = q && typeof q.lessonCode === 'string' && q.lessonCode.trim() ? q.lessonCode.trim() : 'Bài 1';
        const lTitle = q && typeof q.lessonTitle === 'string' && q.lessonTitle.trim() ? q.lessonTitle.trim() : lCode;
        return {
          ...q,
          subjectId: sid,
          lessonId: q?.lessonId || slugifyLessonId(sid, lCode),
          lessonCode: lCode,
          lessonTitle: lTitle,
          codeBlock: q?.codeBlock ?? null,
          tableHtml: null,
          images: Array.isArray(q?.images) ? q.images : [],
        };
      });
      const res = importCustomQuestions(normalized);
      if (!res.ok) {
        setDialogStatus('aq-bulk-status', res.error || 'Không thể nhập dữ liệu.', true);
        return;
      }
      refreshQuestionBank();
      updateBadges();
      const lessons = getLessonsForSubject(subjectId, customQuestions);
      state.selectedLessonIdsBySubject[subjectId] = new Set(lessons.map((l) => l.id));
      renderSubjectWorkspaceView();
      setDialogStatus('aq-bulk-status', `Đã nhập ${res.added} câu mới, cập nhật ${res.updated} câu (bỏ qua ${res.skipped}).`);
      showToast(`Đã nhập ${res.added + res.updated} câu hỏi.`);
    } catch {
      setDialogStatus('aq-bulk-status', 'Cú pháp JSON không hợp lệ. Vui lòng kiểm tra dấu ngoặc/dấu phẩy.', true);
    }
  });

function renderSmartSchedulePreview() {
  const input = document.getElementById('planner-smart-input');
  const preview = document.getElementById('planner-smart-preview');
  if (!input || !preview) return;
  const raw = input.value.trim();
  if (!raw) {
    preview.hidden = true;
    preview.innerHTML = '';
    return;
  }
  const items = parseSmartSchedule(raw, getTodayDate());
  if (!items.length) {
    preview.hidden = true;
    preview.innerHTML = '';
    return;
  }
  preview.hidden = false;
  preview.innerHTML = items
    .map((item) => {
      const subj = item.subjectId ? getSubjectById(item.subjectId) : null;
      const accent = getPlannerAccent(item.subjectId);
      const metaParts = [escapeHtml(item.daySummaryLabel)];
      if (item.time) metaParts.push(escapeHtml(item.time));
      return `
        <div class="smart-preview-item" style="--c:${accent}">
          <span class="smart-preview-meta">
            <span>${metaParts.join(' · ')}</span>
            <span>·</span>
            <span class="smart-preview-subj">${escapeHtml(subj ? subj.shortName : 'Chung')}</span>
            ${item.recurring ? '<span>· Lặp hàng tuần</span>' : ''}
          </span>
          <span class="smart-preview-title">${escapeHtml(item.title)}</span>
        </div>
      `;
    })
    .join('');
}

  // Smart Natural-Language Schedule Command Bar bindings
  const smartInput = document.getElementById('planner-smart-input');
  smartInput?.addEventListener('input', renderSmartSchedulePreview);
  document.getElementById('planner-smart-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = smartInput?.value.trim() || '';
    if (!raw) return;

    const weekDays = getCurrentWeekDays(new Date());
    const items = parseSmartSchedule(raw, getTodayDate());
    if (!items.length) {
      showToast('Chưa nhận diện được nhiệm vụ. Hãy thử gõ rõ hơn nhé.');
      return;
    }

    for (const item of items) {
      addTask(
        createTaskObject({
          title: item.title,
          time: item.time,
          subjectId: item.subjectId,
          recurring: item.recurring,
          daysOfWeek: item.daysOfWeek,
          date: item.date,
        })
      );
    }

    // Jump 3D dial & selected day to first added task's day
    const first = items[0];
    let jumpIdx = -1;
    if (first.recurring && first.daysOfWeek.length > 0) {
      jumpIdx = weekDays.findIndex((wd) => wd.dow === first.daysOfWeek[0]);
    } else if (first.date) {
      jumpIdx = weekDays.findIndex((wd) => wd.dateKey === first.date);
    }
    if (jumpIdx >= 0) {
      state.plannerSelectedDayIndex = jumpIdx;
    }

    if (smartInput) smartInput.value = '';
    renderSmartSchedulePreview();
    syncHomePlannerState();
    renderPlannerView();
    showToast(`Đã tự động thêm ${items.length} nhiệm vụ vào lịch tuần.`);
  });

  // Planner task dialog bindings
  const plannerDialog = document.getElementById('planner-task-dialog');
  document.getElementById('planner-dialog-close')?.addEventListener('click', () => plannerDialog?.close());
  document.getElementById('planner-dialog-cancel')?.addEventListener('click', () => plannerDialog?.close());
  plannerDialog?.addEventListener('click', (e) => {
    if (e.target === plannerDialog) plannerDialog.close();
  });
  plannerDialog?.querySelectorAll('[data-pd-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.plannerDialogMode = btn.dataset.pdMode;
      syncPlannerDialogModeUI();
    });
  });
  document.getElementById('planner-dialog-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const title = document.getElementById('pd-title')?.value.trim();
    const subjectId = document.getElementById('pd-subject')?.value || null;
    const note = document.getElementById('pd-note')?.value.trim() || '';
    if (!title) return;

    if (state.plannerDialogMode === 'recurring') {
      if (state.plannerDialogRecurringDays.size === 0) {
        setDialogStatus('pd-status', 'Hãy chọn ít nhất 1 thứ trong tuần để lặp lại.', true);
        return;
      }
      addTask(
        createTaskObject({
          title,
          subjectId,
          recurring: true,
          daysOfWeek: [...state.plannerDialogRecurringDays],
          note,
        })
      );
      showToast('Đã thêm mục tiêu lặp lại hàng tuần.');
    } else {
      const dateVal = document.getElementById('pd-date')?.value || formatDateKey(getTodayDate());
      addTask(
        createTaskObject({
          title,
          subjectId,
          recurring: false,
          date: dateVal,
          note,
        })
      );
      const weekDays = getCurrentWeekDays(new Date());
      const matchedIdx = weekDays.findIndex((d) => d.dateKey === dateVal);
      if (matchedIdx >= 0) state.plannerSelectedDayIndex = matchedIdx;
      showToast('Đã thêm nhiệm vụ vào lịch.');
    }

    plannerDialog?.close();
    syncHomePlannerState();
    renderPlannerView();
  });

  // Quiz interactions
  document.getElementById('question-card')?.addEventListener('click', (e) => {
    const zoomEl = e.target.closest('[data-zoom]');
    if (zoomEl) {
      e.stopPropagation();
      openLightbox(zoomEl.dataset.zoom);
      return;
    }
    const optBtn = e.target.closest('[data-opt-key]');
    if (optBtn && !optBtn.disabled) {
      handleMcqSelect(optBtn.dataset.optKey);
      return;
    }
    const tfBtn = e.target.closest('[data-tf-key]');
    if (tfBtn && !tfBtn.disabled) {
      handleTfSelect(tfBtn.dataset.tfKey, tfBtn.dataset.tfVal === 'true');
      return;
    }
    if (e.target.closest('#btn-check-tf')) {
      handleTfCheck();
      return;
    }
    const rateBtn = e.target.closest('[data-srs-rate]');
    if (rateBtn && state.session) {
      const item = state.session.items[state.session.currentIndex];
      const rating = rateBtn.dataset.srsRate;
      const current = getSrsCards()[item.id] || createSrsCard(item.id, new Date());
      const desiredRetention = getPrefs().desiredRetention ?? DEFAULT_DESIRED_RETENTION;
      const responseMs = state.session.responseMs?.[item.id] ?? null;
      const updated = rateSrsCard(current, rating, new Date(), { desiredRetention, responseMs });
      upsertSrsCard(updated);
      if (!state.session.srsRated) state.session.srsRated = {};
      state.session.srsRated[item.id] = rating;
      renderCurrentQuestion(false);
    }
  });

  document.getElementById('btn-mobile-palette')?.addEventListener('click', () => {
    const pal = document.getElementById('quiz-palette');
    const btn = document.getElementById('btn-mobile-palette');
    if (!pal || !btn) return;
    const isOpen = pal.classList.toggle('is-open');
    btn.setAttribute('aria-expanded', String(isOpen));
  });

  document.getElementById('palette-grid')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-idx]');
    if (!btn || !state.session) return;
    state.session.currentIndex = parseInt(btn.dataset.idx, 10);
    renderCurrentQuestion(false);
    renderPalette();
    const pal = document.getElementById('quiz-palette');
    const toggleBtn = document.getElementById('btn-mobile-palette');
    if (pal?.classList.contains('is-open')) {
      pal.classList.remove('is-open');
      toggleBtn?.setAttribute('aria-expanded', 'false');
    }
  });

  document.getElementById('btn-prev-q')?.addEventListener('click', () => {
    if (!state.session || state.session.currentIndex === 0) return;
    state.session.currentIndex -= 1;
    renderCurrentQuestion(false);
    renderPalette();
  });

  document.getElementById('btn-next-q')?.addEventListener('click', () => {
    if (!state.session) return;
    if (state.session.currentIndex < state.session.items.length - 1) {
      state.session.currentIndex += 1;
      renderCurrentQuestion(false);
      renderPalette();
    } else {
      submitQuiz();
    }
  });

  document.getElementById('btn-finish-quiz')?.addEventListener('click', async () => {
    if (!state.session) return;
    const unanswered = state.session.items.filter(
      (q) => !isQuestionAnswered(q, state.session.answers[q.id])
    ).length;
    if (unanswered > 0) {
      const ok = await askConfirm({
        title: 'Nộp bài ngay?',
        message: `Còn ${unanswered} câu chưa trả lời. Bạn vẫn muốn nộp bài và chấm điểm luôn?`,
        confirmLabel: 'Nộp bài',
        cancelLabel: 'Quay lại làm',
      });
      if (!ok) return;
    }
    submitQuiz();
  });

  document.getElementById('btn-exit-quiz')?.addEventListener('click', async () => {
    if (!(await confirmLeaveQuizIfNeeded())) return;
    const targetSubj = state.session?.subjectId;
    if (targetSubj) switchView('subject', { subjectId: targetSubj });
    else switchView('home');
  });

  document.getElementById('lightbox-close')?.addEventListener('click', closeLightbox);
  document.getElementById('btn-quiz-focus')?.addEventListener('click', openFocusStudio);
  document.getElementById('focus-studio-close')?.addEventListener('click', () => {
    document.getElementById('focus-studio')?.close();
  });
  document.getElementById('focus-fullscreen-btn')?.addEventListener('click', () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  });
  document.querySelectorAll('[data-focus-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mins = Number(btn.dataset.focusPreset) || 25;
      stopFocusTimer();
      focusState.totalSec = mins * 60;
      focusState.remainingSec = mins * 60;
      focusState.phase = mins === 5 ? 'Nghỉ ngắn' : 'Tập trung';
      document.querySelectorAll('[data-focus-preset]').forEach((b) => b.classList.toggle('is-active', b === btn));
      updateFocusTimerUI();
    });
  });
  document.getElementById('focus-start-pause')?.addEventListener('click', () => {
    if (focusState.running) {
      stopFocusTimer();
      return;
    }
    focusState.running = true;
    updateFocusTimerUI();
    focusState.timerId = setInterval(() => {
      focusState.remainingSec -= 1;
      if (focusState.remainingSec <= 0) {
        stopFocusTimer();
        focusState.remainingSec = focusState.totalSec;
        triggerHaptic([40, 60, 40]);
        showToast(`Hoàn thành phiên ${focusState.phase}!`);
      }
      updateFocusTimerUI();
    }, 1000);
  });
  document.getElementById('focus-reset')?.addEventListener('click', () => {
    stopFocusTimer();
    focusState.remainingSec = focusState.totalSec;
    updateFocusTimerUI();
  });
  document.querySelectorAll('[data-audio-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.audioMode;
      const applied = focusAudio.setMode(mode);
      document.querySelectorAll('[data-audio-mode]').forEach((b) => b.classList.toggle('is-active', b.dataset.audioMode === applied));
      const status = document.getElementById('focus-audio-status');
      if (status) {
        status.textContent =
          applied === 'brown' ? 'Ồn nâu' : applied === 'rain' ? 'Mưa nhẹ' : applied === 'pad' ? 'Nhạc nền ấm' : 'Đang tắt';
      }
    });
  });
  document.getElementById('focus-volume')?.addEventListener('input', (e) => {
    focusAudio.setVolume(e.target.value);
  });
  document.getElementById('lightbox')?.addEventListener('click', (e) => {
    if (e.target.id === 'lightbox') closeLightbox();
  });

  document.addEventListener('keydown', (e) => {
    if (state.drawerOpen) {
      const drawer = document.getElementById('nav-drawer');
      if (e.key === 'Escape') {
        e.preventDefault();
        closeNavDrawer({ restoreFocus: true });
        return;
      }
      if (e.key === 'Tab' && drawer) {
        const focusables = [
          ...drawer.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'),
        ].filter((el) => !el.disabled && el.offsetParent !== null);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
        return;
      }
    }
    if (e.key === 'Escape') {
      closeLightbox();
      return;
    }
    if (state.view !== 'quiz' || !state.session || state.session.isSubmitted) return;
    if (['INPUT', 'TEXTAREA', 'SELECT', 'DIALOG'].includes(document.activeElement?.tagName)) return;
    if (document.getElementById('confirm-dialog')?.open) return;

    const key = e.key.toUpperCase();
    const numMap = { '1': 'A', '2': 'B', '3': 'C', '4': 'D' };
    if (numMap[key] || ['A', 'B', 'C', 'D'].includes(key)) {
      const optKey = numMap[key] || key;
      const item = state.session.items[state.session.currentIndex];
      if (item.type === 'mcq') {
        e.preventDefault();
        handleMcqSelect(optKey);
      }
      return;
    }

    if (e.key === 'Enter' || e.key === 'ArrowRight') {
      e.preventDefault();
      if (state.session.currentIndex < state.session.items.length - 1) {
        state.session.currentIndex += 1;
        renderCurrentQuestion(false);
        renderPalette();
      }
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (state.session.currentIndex > 0) {
        state.session.currentIndex -= 1;
        renderCurrentQuestion(false);
        renderPalette();
      }
    }
  });
}

function initPlatformFeatures() {
  // 1. Cross-tab sync via BroadcastChannel
  const tabSync = createTabSync(() => {
    refreshQuestionBank();
    updateBadges();
    if (state.view === 'home') renderHomeView();
    else if (state.view === 'subjects') renderSubjectsHubView();
    else if (state.view === 'subject') renderSubjectWorkspaceView();
    else if (state.view === 'planner') renderPlannerView();
    else if (state.view === 'mistakes') renderMistakesView();
    else if (state.view === 'history') renderHistoryView();
    else if (state.view === 'atlas') renderAtlasView();
  });
  setStorageWriteHook((key) => tabSync.broadcast(key));

  // 2. PWA Service Worker registration & update banner
  try {
    const updateSW = registerSW({
      onNeedRefresh() {
        const banner = document.getElementById('pwa-update-banner');
        const refreshBtn = document.getElementById('btn-pwa-refresh');
        const dismissBtn = document.getElementById('btn-pwa-dismiss');
        if (banner) banner.hidden = false;
        dismissBtn?.addEventListener(
          'click',
          () => {
            if (banner) banner.hidden = true;
          },
          { once: true }
        );
        refreshBtn?.addEventListener(
          'click',
          () => {
            refreshBtn.disabled = true;
            refreshBtn.textContent = 'Đang cập nhật...';
            Promise.resolve(updateSW(true)).catch(() => {});
            setTimeout(() => window.location.reload(), 1500);
          },
          { once: true }
        );
      },
      onOfflineReady() {
        showToast('Ứng dụng đã sẵn sàng dùng ngoại tuyến (offline).');
      },
    });
  } catch {
    // Ignore SW registration errors in non-SW environments
  }

  window.addEventListener('offline', () => showToast('Bạn đang ngoại tuyến — vẫn ôn tập bình thường.'));
  window.addEventListener('online', () => showToast('Đã kết nối lại mạng.'));

  // 3. File Handling API (.json backup opened directly by installed PWA)
  if ('launchQueue' in window && typeof window.launchQueue?.setConsumer === 'function') {
    window.launchQueue.setConsumer(async (launchParams) => {
      const handle = launchParams?.files?.[0];
      if (!handle) return;
      try {
        const file = await handle.getFile();
        if (file.size > MAX_BACKUP_BYTES) {
          showToast('Tệp sao lưu mở vào vượt quá 2 MB.');
          return;
        }
        const parsed = JSON.parse(await file.text());
        const res = importAllData(parsed);
        if (res.ok) {
          refreshQuestionBank();
          updateBadges();
          renderHomeView();
          showToast('Đã khôi phục dữ liệu từ tệp sao lưu.');
        } else {
          showToast(res.error || 'Tệp sao lưu không hợp lệ.');
        }
      } catch {
        showToast('Không thể đọc tệp sao lưu JSON.');
      }
    });
  }

  // 4. Web Share Target (prefill smart schedule input from shared text)
  try {
    const params = new URLSearchParams(window.location.search);
    const shared = [params.get('share_title'), params.get('share_text')].filter(Boolean).join(' ').trim();
    if (shared) {
      navigateToView('planner');
      const smartEl = document.getElementById('planner-smart-input');
      if (smartEl) {
        smartEl.value = shared.slice(0, 200);
        smartEl.dispatchEvent(new Event('input'));
      }
      history.replaceState({ view: 'planner', subjectId: null }, '', `${window.location.pathname}#planner`);
    }
  } catch {
    // ignore malformed URL
  }
}

// ===== BOOT =====
function init() {
  refreshQuestionBank();
  const srsMigration = migrateWrongIdsToSrs(getSrsCards(), getWrongIds(), getTodayDate());
  if (srsMigration.addedCount > 0) {
    saveSrsCards(srsMigration.cards);
  }
  bindEvents();
  initSmoothScroll();
  initPlatformFeatures();

  const initial = parseHash();
  if (initial.view === 'quiz' || initial.view === 'results') {
    history.replaceState({ view: 'home', subjectId: null }, '', '#home');
    switchView('home', { pushHash: false });
  } else {
    if (initial.needsRedirect || !window.location.hash) {
      history.replaceState({ view: initial.view, subjectId: initial.subjectId }, '', initial.canonicalHash);
    }
    switchView(initial.view, { subjectId: initial.subjectId, pushHash: false });
  }

  bindMagneticButtons();
  bindBookTilt();
}

init();
