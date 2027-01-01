import '../styles/main.css';
import data from '../data/questions.json';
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
} from './storage.js';
import {
  getFilteredQuestions,
  createQuizSession,
  isQuestionAnswered,
  evaluateQuestion,
  gradeSession,
  formatDuration,
} from './quizEngine.js';
import { initHeroScene } from './heroScene.js';
import {
  initSmoothScroll,
  scrollToTop,
  scrollToSelector,
  refreshScrollTrigger,
  animateHeroEntrance,
  animateLessonCards,
  animateViewSwap,
  animateQuestionCard,
  initCustomCursor,
  bindMagneticButtons,
} from './effects.js';

const { lessons, questions } = data;
const questionsById = new Map(questions.map((q) => [q.id, q]));

const prefs = getPrefs();

const state = {
  view: 'home', // 'home' | 'quiz' | 'results' | 'mistakes' | 'history'
  selectedLessonIds: new Set(lessons.map((l) => l.id)),
  composer: {
    mode: 'practice',
    type: 'all',
    level: 'all',
    count: '20',
    shuffleQuestions: prefs.shuffleQuestions ?? true,
    shuffleOptions: prefs.shuffleOptions ?? true,
  },
  session: null,
  lastResult: null,
  reviewFilter: 'all', // 'all' | 'wrong'
  timerId: null,
};

let heroScene = null;

// ===== HELPERS =====
function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatInlineCode(str = '') {
  const esc = escapeHtml(str);
  return esc.replace(/(&lt;\/?[a-zA-Z!][a-zA-Z0-9\-]*(?:\s[^&\n]{0,40})?&gt;)/g, '<code>$1</code>');
}

function isCodeLikeOption(text = '') {
  const t = text.trim();
  return t.includes('\n') || (/^<[^>]+>/.test(t) && t.length > 10) || /\{[^}]*:[^}]*\}/.test(t);
}

function showToast(message) {
  const stack = document.getElementById('toast-stack');
  if (!stack) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  stack.appendChild(el);
  setTimeout(() => el.remove(), 2800);
}

function levelLabel(level) {
  if (level === 'B') return 'Biết';
  if (level === 'H') return 'Hiểu';
  if (level === 'V') return 'Vận dụng';
  return 'Hỗn hợp';
}

// Accessible native <dialog> confirmation (replaces window.confirm)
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

function updateBadges() {
  const wrongCount = getWrongIds().filter((id) => questionsById.has(id)).length;
  const navBadge = document.getElementById('nav-wrong-count');
  const heroWrong = document.getElementById('hero-wrong-count');
  if (navBadge) {
    navBadge.textContent = String(wrongCount);
    navBadge.classList.toggle('is-zero', wrongCount === 0);
  }
  if (heroWrong) heroWrong.textContent = String(wrongCount);
}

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

// ===== VIEW ROUTER (with URL hash & working Back button) =====
function switchView(nextView, { pushHash = true } = {}) {
  state.view = nextView;

  if (pushHash) {
    const nextHash = `#${nextView}`;
    if (window.location.hash !== nextHash) {
      history.pushState({ view: nextView }, '', nextHash);
    }
  }

  document.querySelectorAll('.view').forEach((v) => v.classList.remove('is-active'));
  const target = document.getElementById(`view-${nextView}`);
  if (target) {
    target.classList.add('is-active');
    animateViewSwap(target);
  }

  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.nav === nextView);
  });

  const canvas = document.getElementById('hero-canvas');
  if (nextView === 'home') {
    canvas?.classList.remove('is-hidden');
    heroScene?.resume();
    renderLessonGrid();
    updateComposerSummary();
    refreshScrollTrigger();
  } else {
    canvas?.classList.add('is-hidden');
    heroScene?.pause();
  }

  if (nextView === 'mistakes') renderMistakesView();
  if (nextView === 'history') renderHistoryView();

  updateBadges();
  scrollToTop(true);
}

function handleHashChange() {
  const raw = window.location.hash.replace('#', '').trim();
  const valid = ['home', 'mistakes', 'history', 'quiz', 'results'];
  const target = valid.includes(raw) ? raw : 'home';

  if (target === 'quiz' && !state.session) {
    switchView('home', { pushHash: false });
    history.replaceState({ view: 'home' }, '', '#home');
    return;
  }
  if (target === 'results' && !state.lastResult) {
    switchView('home', { pushHash: false });
    history.replaceState({ view: 'home' }, '', '#home');
    return;
  }

  if (state.view === 'quiz' && target !== 'quiz' && state.session && !state.session.isSubmitted) {
    stopTimer();
  }
  switchView(target, { pushHash: false });
}

// ===== HOME: HERO STATS, LESSON GRID, COMPOSER =====
function renderHeroStats() {
  const mcqTotal = questions.filter((q) => q.type === 'mcq').length;
  const tfTotal = questions.filter((q) => q.type === 'truefalse').length;
  const firstLesson = lessons[0]?.code || 'Bài 1';
  const lastLesson = lessons[lessons.length - 1]?.code || 'Bài 13';

  document.getElementById('hero-total-questions').textContent = String(questions.length);
  document.getElementById('hero-lesson-range').textContent = `${firstLesson} đến ${lastLesson}`;
  document.getElementById('stat-total-lessons').textContent = String(lessons.length);
  document.getElementById('stat-total-mcq').textContent = String(mcqTotal);
  document.getElementById('stat-total-tf').textContent = String(tfTotal);
}

function renderLessonGrid() {
  const grid = document.getElementById('lesson-grid');
  if (!grid) return;
  const stats = getLessonStats();
  const wrongSet = new Set(getWrongIds());

  grid.innerHTML = lessons
    .map((l) => {
      const selected = state.selectedLessonIds.has(l.id);
      const st = stats[l.id];
      const bestPct = st ? st.bestPercent : 0;
      const ratio = Math.max(0, Math.min(1, bestPct / 100));
      const wrongCount = questions.filter((q) => q.lessonId === l.id && wrongSet.has(q.id)).length;
      const numLabel = String(l.number).padStart(2, '0');

      return `
        <article class="lesson-card ${selected ? 'is-selected' : ''}" data-lesson-id="${l.id}">
          <div class="lesson-card-top">
            <span class="lesson-num">${numLabel}</span>
            <button class="lesson-select-toggle" type="button" data-action="toggle" data-lesson-id="${l.id}" aria-pressed="${selected}">
              ${selected ? 'Đã chọn ghép đề' : 'Chọn ghép đề'}
            </button>
          </div>

          <div class="lesson-body">
            <div class="lesson-code">${escapeHtml(l.code)}</div>
            <h3 class="lesson-title">${escapeHtml(l.title)}</h3>
            <div class="lesson-counts">
              <span>${l.mcqCount} trắc nghiệm, ${l.tfCount} đúng/sai</span>
              ${wrongCount > 0 ? `<span class="count-tag tag-wrong">${wrongCount} câu sai</span>` : ''}
            </div>
            <div class="lesson-progress">
              <div class="progress-meta">
                <span>${st ? `Cao nhất: ${bestPct}% (${st.sessions} lượt)` : 'Chưa luyện tập'}</span>
                <span>${bestPct}%</span>
              </div>
              <div class="progress-track">
                <div class="progress-fill" style="--progress:${ratio}"></div>
              </div>
            </div>
          </div>

          <div class="lesson-card-actions">
            <button class="btn-lesson-start" type="button" data-action="practice-lesson" data-lesson-id="${l.id}">
              Luyện bài này
            </button>
            <button class="btn-lesson-exam" type="button" data-action="exam-lesson" data-lesson-id="${l.id}">
              Thi thử
            </button>
          </div>
        </article>
      `;
    })
    .join('');
}

function updateComposerSummary() {
  const selIds = [...state.selectedLessonIds];
  const pool =
    selIds.length === 0
      ? []
      : getFilteredQuestions(questions, {
          lessonIds: selIds,
          type: state.composer.type,
          level: state.composer.level,
        });

  const summary = document.getElementById('composer-selected-summary');
  const startBtn = document.getElementById('btn-start-custom');
  const startLabel = document.getElementById('btn-start-label');

  if (selIds.length === 0) {
    summary.innerHTML = 'Chưa chọn bài nào. Hãy tích chọn ít nhất 1 bài phía trên.';
    startBtn.disabled = true;
    startLabel.textContent = 'Chọn ít nhất 1 bài';
    return;
  }

  const labelLessons =
    selIds.length === lessons.length
      ? `Tất cả ${lessons.length} bài`
      : selIds.length <= 3
        ? selIds
            .map((id) => lessons.find((l) => l.id === id)?.code)
            .filter(Boolean)
            .join(', ')
        : `${selIds.length} bài đã chọn`;

  const desired =
    state.composer.count === 'all' ? pool.length : Math.min(pool.length, parseInt(state.composer.count, 10));

  summary.innerHTML = `Đang chọn: <strong>${escapeHtml(labelLessons)}</strong> (${pool.length} câu phù hợp)`;
  startBtn.disabled = desired === 0;
  startLabel.textContent =
    desired === 0
      ? 'Không có câu phù hợp'
      : `${state.composer.mode === 'exam' ? 'Bắt đầu thi thử' : 'Bắt đầu luyện tập'} (${desired} câu)`;
}

// ===== START SESSIONS =====
function launchSession(config) {
  const session = createQuizSession(questions, config);
  if (!session.items.length) {
    showToast('Không có câu hỏi nào khớp bộ lọc đã chọn.');
    return;
  }
  state.session = session;
  switchView('quiz');
  renderQuizChrome();
  renderCurrentQuestion();
  renderPalette();
  startTimer();
}

function startSingleLesson(lessonId, mode = 'practice') {
  const lesson = lessons.find((l) => l.id === lessonId);
  if (!lesson) return;
  launchSession({
    mode,
    lessonIds: [lessonId],
    type: 'all',
    level: 'all',
    count: 'all',
    shuffleQuestions: mode === 'exam' ? true : state.composer.shuffleQuestions,
    shuffleOptions: state.composer.shuffleOptions,
    title: `${lesson.code}: ${lesson.title}`,
  });
}

function startCustomSession() {
  const selIds = [...state.selectedLessonIds];
  if (!selIds.length) return;
  const title =
    selIds.length === lessons.length
      ? 'Đề tổng hợp HKI (10 bài)'
      : selIds.length === 1
        ? (() => {
            const l = lessons.find((x) => x.id === selIds[0]);
            return `${l.code}: ${l.title}`;
          })()
        : `Ghép ${selIds.length} bài`;

  launchSession({
    mode: state.composer.mode,
    lessonIds: selIds,
    type: state.composer.type,
    level: state.composer.level,
    count: state.composer.count,
    shuffleQuestions: state.composer.shuffleQuestions,
    shuffleOptions: state.composer.shuffleOptions,
    title,
  });
}

function startMistakesSession(lessonId = null) {
  const wrongSet = new Set(getWrongIds());
  const targetIds = questions
    .filter((q) => wrongSet.has(q.id) && (!lessonId || q.lessonId === lessonId))
    .map((q) => q.id);

  if (!targetIds.length) {
    showToast('Chưa có câu sai nào để ôn lại.');
    return;
  }

  const lesson = lessonId ? lessons.find((l) => l.id === lessonId) : null;
  launchSession({
    mode: 'practice',
    questionIds: targetIds,
    count: 'all',
    shuffleQuestions: true,
    shuffleOptions: state.composer.shuffleOptions,
    isReviewMistakes: true,
    title: lesson ? `Ôn câu sai, ${lesson.code}` : `Ôn lại tất cả câu sai (${targetIds.length} câu)`,
  });
}

// ===== QUIZ RENDERING =====
function renderQuizChrome() {
  const s = state.session;
  const badge = document.getElementById('quiz-mode-badge');
  badge.textContent = s.isReviewMistakes ? 'Ôn câu sai' : s.mode === 'exam' ? 'Thi thử' : 'Luyện tập';
  badge.classList.toggle('is-exam', s.mode === 'exam');
  document.getElementById('quiz-session-title').textContent = s.title;
}

function updateProgressBar() {
  const s = state.session;
  if (!s) return;
  const answeredCount = s.items.filter((q) => isQuestionAnswered(q, s.answers[q.id])).length;
  const ratio = s.items.length ? answeredCount / s.items.length : 0;
  document.getElementById('quiz-progress-bar').style.setProperty('--progress', String(ratio));
  document.getElementById('palette-progress-text').textContent = `${answeredCount}/${s.items.length}`;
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
  const ans = s.answers[item.id];
  const isPractice = s.mode === 'practice';
  const isChecked = isPractice && Boolean(s.checked[item.id]);
  const hasTF = s.items.some((q) => q.type === 'truefalse');

  const imgsHtml =
    item.images && item.images.length
      ? `<div class="q-images">${item.images
          .map((src) => `<img class="q-image-thumb" src="${src}" alt="Hình minh họa" data-zoom="${src}">`)
          .join('')}</div>`
      : '';

  const codeHtml = item.codeBlock
    ? `<pre class="q-code-block">${escapeHtml(item.codeBlock)}</pre>`
    : '';

  const tableHtml = item.tableHtml
    ? `<div class="q-table-wrap">${item.tableHtml}</div>`
    : '';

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
              .map((src) => `<img class="option-img" src="${src}" alt="Đáp án ${opt.displayKey}" data-zoom="${src}">`)
              .join('');

            return `
              <button
                type="button"
                class="${cls.join(' ')}"
                data-opt-key="${opt.displayKey}"
                ${isChecked ? 'disabled' : ''}
              >
                <span class="option-key">${opt.displayKey}</span>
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
      bodyHtml += `
        <div class="explanation-box ${ev.isCorrect ? 'is-correct' : 'is-wrong'}">
          <strong>${ev.isCorrect ? 'Chính xác.' : `Chưa đúng. Đáp án đúng là ${item.correctDisplayKey}.`}</strong>
          ${item.explanation ? `<div style="margin-top:6px">${formatInlineCode(item.explanation)}</div>` : ''}
        </div>
      `;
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
            if (isChecked) {
              rowCls.push(val === st.answer ? 'is-correct' : 'is-wrong');
            }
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
    }
  }

  card.innerHTML = `
    <div class="q-header">
      <div class="q-tags">
        <span class="q-tag tag-lesson">${escapeHtml(item.lessonCode)}</span>
        <span class="q-tag tag-type">${item.type === 'mcq' ? 'Trắc nghiệm 4 lựa chọn' : 'Trắc nghiệm Đúng / Sai'}</span>
        ${item.type === 'mcq' ? `<span class="q-tag tag-level-${item.level}">${levelLabel(item.level)}</span>` : ''}
      </div>
      <span class="q-counter">Câu ${s.currentIndex + 1} / ${s.items.length}</span>
    </div>

    <div class="q-stem">${formatInlineCode(item.question)}</div>
    ${codeHtml}
    ${tableHtml}
    ${imgsHtml}
    ${bodyHtml}
  `;

  document.getElementById('btn-prev-q').disabled = s.currentIndex === 0;
  const nextBtn = document.getElementById('btn-next-q');
  nextBtn.textContent = s.currentIndex === s.items.length - 1 ? 'Nộp bài' : 'Câu tiếp';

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
  if (item.type !== 'mcq') return;
  if (s.mode === 'practice' && s.checked[item.id]) return;

  s.answers[item.id] = displayKey;
  let shouldShake = false;

  if (s.mode === 'practice') {
    s.checked[item.id] = true;
    const isCorrect = displayKey === item.correctDisplayKey;
    shouldShake = !isCorrect;
    recordQuestionOutcome(item.id, isCorrect, s.isReviewMistakes);
    updateBadges();
  }

  renderCurrentQuestion(shouldShake);
  renderPalette();
}

function handleTfSelect(key, val) {
  const s = state.session;
  if (!s || s.isSubmitted) return;
  const item = s.items[s.currentIndex];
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
  if (item.type !== 'truefalse' || !isQuestionAnswered(item, s.answers[item.id])) return;
  s.checked[item.id] = true;
  const ev = evaluateQuestion(item, s.answers[item.id], true);
  recordQuestionOutcome(item.id, ev.isCorrect, s.isReviewMistakes);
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

  for (const d of result.details) {
    if (!s.checked[d.item.id]) {
      recordQuestionOutcome(d.item.id, d.isCorrect, s.isReviewMistakes);
    }
  }

  updateLessonStats(result.perLesson);
  addHistoryEntry({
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

// ===== RESULTS VIEW =====
function renderResultsView() {
  const r = state.lastResult;
  const s = state.session;
  const container = document.getElementById('results-content');
  if (!r || !s || !container) return;

  const pct = Math.min(100, Math.max(0, r.accuracy));
  const msg =
    r.score10 >= 9
      ? 'Xuất sắc. Bạn đã nắm rất chắc phần này.'
      : r.score10 >= 7.5
        ? 'Làm tốt lắm. Ôn lại vài câu sai là vững vàng đi thi.'
        : r.score10 >= 5
          ? 'Khá ổn rồi, xem kỹ các câu sai để tăng điểm.'
          : 'Cần ôn kỹ lại nhé. Bấm “Ôn lại câu sai” để luyện tiếp.';

  const lessonRows = Object.values(r.perLesson)
    .sort((a, b) => {
      const na = parseInt(a.lessonId.replace('bai-', ''), 10);
      const nb = parseInt(b.lessonId.replace('bai-', ''), 10);
      return na - nb;
    })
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
          if (item.type === 'mcq') {
            const correctOpt = item.displayOptions.find((o) => o.displayKey === item.correctDisplayKey);
            const userOpt = item.displayOptions.find((o) => o.displayKey === d.userAnswer);
            detailHtml = `
              <div class="review-ans-line">
                Bạn chọn: ${
                  d.userAnswer
                    ? `<span class="${d.isCorrect ? '' : 'user-wrong'}">${d.userAnswer}. ${formatInlineCode(userOpt?.text || '(hình ảnh)')}</span>`
                    : '<span class="user-wrong">Chưa trả lời</span>'
                }
              </div>
              <div class="review-ans-line">
                Đáp án đúng: <strong>${item.correctDisplayKey}. ${formatInlineCode(correctOpt?.text || '(hình ảnh)')}</strong>
              </div>
              ${item.explanation ? `<div class="explanation-box">${formatInlineCode(item.explanation)}</div>` : ''}
            `;
          } else {
            detailHtml = item.statements
              .map((st) => {
                const u = d.userAnswer[st.key];
                const ok = u === st.answer;
                return `
                  <div class="review-ans-line">
                    <span style="color:var(--accent);font-family:var(--font-mono)">${st.key})</span>
                    ${formatInlineCode(st.text)}
                    <br/>
                    <span style="font-size:0.82rem">
                      Bạn chọn: <span class="${ok ? '' : 'user-wrong'}">${u === true ? 'Đúng' : u === false ? 'Sai' : 'Bỏ trống'}</span>,
                      đáp án: <strong>${st.answer ? 'Đúng' : 'Sai'}</strong>
                    </span>
                  </div>
                `;
              })
              .join('');
          }

          return `
            <article class="review-item ${d.isCorrect ? 'is-correct' : 'is-wrong'}">
              <div class="review-item-head">
                <div class="q-tags">
                  <span class="q-tag tag-lesson">${escapeHtml(item.lessonCode)}</span>
                  <span class="q-tag tag-type">${item.type === 'mcq' ? 'Trắc nghiệm' : 'Đúng / Sai'}</span>
                  <span class="q-tag">Câu ${idx + 1}</span>
                </div>
                <span class="review-status ${d.isCorrect ? 'is-correct' : 'is-wrong'}">
                  ${d.isCorrect ? 'ĐÚNG' : item.type === 'truefalse' ? `ĐÚNG ${d.correctCount}/4 (+${d.earnedPoints}đ)` : 'SAI'}
                </span>
              </div>
              <div class="q-stem" style="font-size:1rem;margin-bottom:8px">${formatInlineCode(item.question)}</div>
              ${item.tableHtml ? `<div class="q-table-wrap">${item.tableHtml}</div>` : ''}
              ${detailHtml}
            </article>
          `;
        })
        .join('')
    : `<div class="empty-state"><h3>Không có câu sai nào</h3><p>Tuyệt vời, bạn trả lời đúng toàn bộ phiên ôn vừa rồi.</p></div>`;

  container.innerHTML = `
    <div class="results-hero">
      <div class="score-ring" style="--pct:${pct}%">
        <strong>${r.score10.toFixed(2)}</strong>
        <span>/ 10 điểm</span>
      </div>

      <div>
        <span class="section-kicker">${escapeHtml(s.title)}</span>
        <h2 class="results-title">${msg}</h2>
        <p class="results-sub">
          Hoàn thành trong <strong>${formatDuration(r.elapsedSeconds)}</strong>, đạt <strong>${r.rawEarned}/${r.rawMax}đ</strong> (${r.accuracy}% chính xác).
        </p>

        <div class="results-metrics">
          <div class="metric-chip"><strong>${r.totalCorrectFull}/${r.totalQuestions}</strong> câu đúng hoàn toàn</div>
          ${r.mcqTotal ? `<div class="metric-chip"><strong>${r.mcqCorrect}/${r.mcqTotal}</strong> trắc nghiệm</div>` : ''}
          ${r.tfTotal ? `<div class="metric-chip"><strong>${r.tfSubCorrect}/${r.tfSubTotal}</strong> ý Đúng/Sai</div>` : ''}
        </div>

        <div class="results-actions">
          ${
            r.wrongIds.length
              ? `<button class="btn-primary magnetic" id="btn-retry-wrong" type="button">Ôn lại ${r.wrongIds.length} câu sai</button>`
              : ''
          }
          <button class="btn-secondary magnetic" id="btn-retry-same" type="button">Làm lại bộ câu này</button>
          <button class="btn-ghost-sm" id="btn-back-home" type="button">Về danh sách bài</button>
        </div>
      </div>
    </div>

    <div class="breakdown-card">
      <h3>Thống kê theo từng bài</h3>
      <div class="breakdown-list">${lessonRows}</div>
    </div>

    <div class="section-head" style="margin-bottom:18px">
      <div>
        <h3 style="margin:0;font-family:var(--font-display);font-size:1.35rem">Xem lại bài làm</h3>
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
      mode: 'practice',
      questionIds: r.wrongIds,
      count: 'all',
      shuffleQuestions: true,
      shuffleOptions: state.composer.shuffleOptions,
      isReviewMistakes: true,
      title: `Ôn câu sai, ${s.title}`,
    });
  });

  document.getElementById('btn-retry-same')?.addEventListener('click', () => {
    launchSession({
      mode: s.mode,
      questionIds: s.items.map((x) => x.id),
      count: 'all',
      shuffleQuestions: true,
      shuffleOptions: state.composer.shuffleOptions,
      title: s.title,
    });
  });

  document.getElementById('btn-back-home')?.addEventListener('click', () => switchView('home'));

  container.querySelectorAll('[data-rfilter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.reviewFilter = btn.dataset.rfilter;
      renderResultsView();
    });
  });
}

// ===== MISTAKES VIEW =====
function renderMistakesView() {
  const container = document.getElementById('mistakes-content');
  if (!container) return;

  const wrongIds = getWrongIds().filter((id) => questionsById.has(id));
  if (!wrongIds.length) {
    container.innerHTML = `
      <div class="section-head">
        <div>
          <h2 class="section-title">Ôn câu sai</h2>
        </div>
      </div>
      <div class="empty-state">
        <h3>Chưa có câu sai nào</h3>
        <p>Khi bạn làm sai câu hỏi trong chế độ Luyện tập hoặc Thi thử, chúng sẽ tự động được gom lại theo từng bài ở đây.</p>
        <button class="btn-primary magnetic" type="button" id="btn-mistakes-home">Chọn bài bắt đầu luyện</button>
      </div>
    `;
    document.getElementById('btn-mistakes-home')?.addEventListener('click', () => switchView('home'));
    return;
  }

  const wrongSet = new Set(wrongIds);
  const grouped = lessons
    .map((l) => ({
      lesson: l,
      items: questions.filter((q) => q.lessonId === l.id && wrongSet.has(q.id)),
    }))
    .filter((g) => g.items.length > 0);

  container.innerHTML = `
    <div class="section-head">
      <div>
        <h2 class="section-title">Ôn câu sai (${wrongIds.length} câu)</h2>
        <p class="section-desc">Trả lời đúng trong chế độ Ôn câu sai sẽ tự động gỡ câu đó khỏi danh sách.</p>
      </div>
      <div class="section-tools">
        <button class="btn-primary" id="btn-practice-all-wrong" type="button">Ôn tất cả (${wrongIds.length})</button>
        <button class="chip-btn" id="btn-clear-all-wrong" type="button">Xóa danh sách</button>
      </div>
    </div>

    ${grouped
      .map(
        (g) => `
        <div class="mistake-lesson-group">
          <div class="mistake-group-head">
            <h3>${escapeHtml(g.lesson.code)}: ${escapeHtml(g.lesson.title)} <span class="count-tag tag-wrong">${g.items.length} câu</span></h3>
            <div style="display:flex;gap:8px">
              <button class="btn-ghost-sm" type="button" data-wrong-lesson="${g.lesson.id}">Ôn bài này</button>
              <button class="chip-btn" type="button" data-clear-lesson="${g.lesson.id}">Xóa</button>
            </div>
          </div>
          <div class="review-list">
            ${g.items
              .slice(0, 5)
              .map(
                (q) => `
                <article class="review-item is-wrong">
                  <div class="review-item-head">
                    <span class="q-tag tag-type">${q.type === 'mcq' ? 'Trắc nghiệm' : 'Đúng / Sai'}</span>
                  </div>
                  <div class="q-stem" style="font-size:0.96rem;margin-bottom:0">${formatInlineCode(q.question)}</div>
                </article>
              `
              )
              .join('')}
            ${g.items.length > 5 ? `<div style="font-size:0.84rem;color:var(--text-dim);padding-left:6px">Và ${g.items.length - 5} câu nữa. Bấm “Ôn bài này” để luyện đủ.</div>` : ''}
          </div>
        </div>
      `
      )
      .join('')}
  `;

  document.getElementById('btn-practice-all-wrong')?.addEventListener('click', () => startMistakesSession(null));
  document.getElementById('btn-clear-all-wrong')?.addEventListener('click', async () => {
    const ok = await askConfirm({
      title: 'Xóa danh sách câu sai',
      message: `Bạn có chắc muốn xóa toàn bộ ${wrongIds.length} câu sai đang lưu trên máy?`,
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
    btn.addEventListener('click', () => startMistakesSession(btn.dataset.wrongLesson));
  });
  container.querySelectorAll('[data-clear-lesson]').forEach((btn) => {
    btn.addEventListener('click', () => {
      clearWrongIds(btn.dataset.clearLesson, questions);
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
          <h2 class="section-title">Lịch sử làm bài</h2>
        </div>
      </div>
      <div class="empty-state">
        <h3>Chưa có lượt làm bài nào</h3>
        <p>Hoàn thành một bài luyện tập hoặc thi thử, điểm số và thống kê sẽ được lưu lại tại đây.</p>
        <button class="btn-primary magnetic" type="button" id="btn-hist-home">Bắt đầu ôn tập</button>
      </div>
    `;
    document.getElementById('btn-hist-home')?.addEventListener('click', () => switchView('home'));
    return;
  }

  container.innerHTML = `
    <div class="section-head">
      <div>
        <h2 class="section-title">Lịch sử làm bài</h2>
        <p class="section-desc">Lưu ${history.length} lượt làm bài gần nhất trên trình duyệt của bạn.</p>
      </div>
      <button class="chip-btn" id="btn-clear-history" type="button">Xóa lịch sử</button>
    </div>

    <div class="history-list">
      ${history
        .map(
          (h) => `
          <div class="history-card">
            <div class="history-score">${Number(h.score10).toFixed(2)}</div>
            <div class="history-info">
              <h4>${escapeHtml(h.title || 'Phiên ôn tập')}</h4>
              <p>
                ${h.isReviewMistakes ? 'Ôn câu sai' : h.mode === 'exam' ? 'Thi thử' : 'Luyện tập'},
                ${h.totalCorrectFull}/${h.totalQuestions} câu đúng (${h.accuracy}%),
                ${formatDuration(h.elapsedSeconds)},
                ${formatTimeAgo(h.createdAt)}
              </p>
            </div>
          </div>
        `
        )
        .join('')}
    </div>
  `;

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
    showToast('Đã xóa lịch sử làm bài.');
  });
}

// ===== LIGHTBOX =====
function openLightbox(src) {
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
  window.addEventListener(
    'scroll',
    () => {
      document.getElementById('site-header')?.classList.toggle('is-scrolled', window.scrollY > 24);
    },
    { passive: true }
  );

  window.addEventListener('hashchange', handleHashChange);

  document.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (state.view === 'quiz' && state.session && !state.session.isSubmitted) {
        const ok = await askConfirm({
          title: 'Thoát khỏi bài đang làm?',
          message: 'Tiến độ của lượt này sẽ không được lưu vào lịch sử điểm.',
          confirmLabel: 'Thoát',
          cancelLabel: 'Làm tiếp',
          danger: true,
        });
        if (!ok) return;
        stopTimer();
      }
      switchView(btn.dataset.nav);
    });
  });

  document.getElementById('btn-scroll-lessons')?.addEventListener('click', () => {
    scrollToSelector('#lessons-section');
  });
  document.getElementById('btn-hero-wrong')?.addEventListener('click', () => {
    switchView('mistakes');
  });
  document.getElementById('btn-quick-exam')?.addEventListener('click', () => {
    launchSession({
      mode: 'exam',
      lessonIds: lessons.map((l) => l.id),
      type: 'all',
      level: 'all',
      count: '20',
      shuffleQuestions: true,
      shuffleOptions: true,
      title: 'Thi thử nhanh (20 câu, 10 bài)',
    });
  });

  document.getElementById('btn-select-all-lessons')?.addEventListener('click', () => {
    state.selectedLessonIds = new Set(lessons.map((l) => l.id));
    renderLessonGrid();
    updateComposerSummary();
  });
  document.getElementById('btn-clear-selected-lessons')?.addEventListener('click', () => {
    state.selectedLessonIds.clear();
    renderLessonGrid();
    updateComposerSummary();
  });

  document.getElementById('lesson-grid')?.addEventListener('click', (e) => {
    const actionBtn = e.target.closest('[data-action]');
    if (!actionBtn) return;
    const { action, lessonId } = actionBtn.dataset;
    if (action === 'toggle') {
      if (state.selectedLessonIds.has(lessonId)) state.selectedLessonIds.delete(lessonId);
      else state.selectedLessonIds.add(lessonId);
      renderLessonGrid();
      updateComposerSummary();
    } else if (action === 'practice-lesson') {
      startSingleLesson(lessonId, 'practice');
    } else if (action === 'exam-lesson') {
      startSingleLesson(lessonId, 'exam');
    }
  });

  document.querySelectorAll('.mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.mode-btn').forEach((b) => b.classList.remove('is-active'));
      btn.classList.add('is-active');
      state.composer.mode = btn.dataset.mode;
      updateComposerSummary();
    });
  });

  document.querySelectorAll('.segmented').forEach((seg) => {
    const filterKey = seg.dataset.filter;
    seg.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        seg.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('is-active'));
        btn.classList.add('is-active');
        state.composer[filterKey] = btn.dataset.value;
        updateComposerSummary();
      });
    });
  });

  const shuffleQ = document.getElementById('opt-shuffle-q');
  const shuffleO = document.getElementById('opt-shuffle-o');
  shuffleQ.checked = state.composer.shuffleQuestions;
  shuffleO.checked = state.composer.shuffleOptions;
  shuffleQ.addEventListener('change', () => {
    state.composer.shuffleQuestions = shuffleQ.checked;
    savePrefs({ shuffleQuestions: shuffleQ.checked, shuffleOptions: shuffleO.checked });
  });
  shuffleO.addEventListener('change', () => {
    state.composer.shuffleOptions = shuffleO.checked;
    savePrefs({ shuffleQuestions: shuffleQ.checked, shuffleOptions: shuffleO.checked });
  });

  document.getElementById('btn-start-custom')?.addEventListener('click', startCustomSession);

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
    }
  });

  document.getElementById('palette-grid')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-idx]');
    if (!btn || !state.session) return;
    state.session.currentIndex = parseInt(btn.dataset.idx, 10);
    renderCurrentQuestion(false);
    renderPalette();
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
    if (state.session && !state.session.isSubmitted) {
      const ok = await askConfirm({
        title: 'Thoát khỏi bài đang làm?',
        message: 'Tiến độ của lượt này sẽ không được lưu vào lịch sử điểm.',
        confirmLabel: 'Thoát',
        cancelLabel: 'Làm tiếp',
        danger: true,
      });
      if (!ok) return;
    }
    stopTimer();
    switchView('home');
  });

  document.getElementById('lightbox-close')?.addEventListener('click', closeLightbox);
  document.getElementById('lightbox')?.addEventListener('click', (e) => {
    if (e.target.id === 'lightbox') closeLightbox();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeLightbox();
      return;
    }
    if (state.view !== 'quiz' || !state.session || state.session.isSubmitted) return;
    if (['INPUT', 'TEXTAREA', 'DIALOG'].includes(document.activeElement?.tagName)) return;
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

// ===== BOOT =====
function init() {
  renderHeroStats();
  renderLessonGrid();
  updateComposerSummary();
  updateBadges();
  bindEvents();

  // Respect direct hash URLs on load (#mistakes, #history)
  const initialHash = window.location.hash.replace('#', '').trim();
  if (initialHash === 'mistakes' || initialHash === 'history') {
    switchView(initialHash, { pushHash: false });
  } else {
    history.replaceState({ view: 'home' }, '', '#home');
  }

  heroScene = initHeroScene(document.getElementById('hero-canvas'));
  initSmoothScroll(({ scroll }) => {
    if (heroScene) {
      const vh = window.innerHeight || 1;
      heroScene.setScroll(scroll / vh);
    }
  });
  initCustomCursor();
  bindMagneticButtons();
  animateHeroEntrance();
  animateLessonCards();
}

init();
