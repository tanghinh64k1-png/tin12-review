const KEYS = {
  WRONG: 'tin12_wrong_ids_v1',
  STATS: 'tin12_lesson_stats_v1',
  HISTORY: 'tin12_quiz_history_v1',
  PREFS: 'tin12_prefs_v1',
};

const MAX_HISTORY = 20;

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function getWrongIds() {
  const list = readJson(KEYS.WRONG, []);
  return Array.isArray(list) ? list : [];
}

export function setWrongIds(ids) {
  writeJson(KEYS.WRONG, [...new Set(ids)]);
}

export function recordQuestionOutcome(questionId, isCorrect, isReviewMode = false) {
  const wrong = new Set(getWrongIds());
  if (!isCorrect) {
    wrong.add(questionId);
  } else if (isReviewMode) {
    wrong.delete(questionId);
  }
  setWrongIds([...wrong]);
}

export function clearWrongIds(lessonId = null, allQuestions = []) {
  if (!lessonId) {
    setWrongIds([]);
    return;
  }
  const removeSet = new Set(
    allQuestions.filter((q) => q.lessonId === lessonId).map((q) => q.id)
  );
  setWrongIds(getWrongIds().filter((id) => !removeSet.has(id)));
}

export function getLessonStats() {
  return readJson(KEYS.STATS, {});
}

export function updateLessonStats(lessonBreakdown) {
  // lessonBreakdown: { [lessonId]: { correct: number, total: number, earnedPoints: number, maxPoints: number } }
  const stats = getLessonStats();
  for (const [lessonId, info] of Object.entries(lessonBreakdown)) {
    const prev = stats[lessonId] || {
      attempted: 0,
      correct: 0,
      sessions: 0,
      bestPercent: 0,
      lastPercent: 0,
      lastAt: null,
    };
    const pct = info.maxPoints > 0 ? Math.round((info.earnedPoints / info.maxPoints) * 100) : 0;
    stats[lessonId] = {
      attempted: prev.attempted + info.total,
      correct: prev.correct + info.correct,
      sessions: prev.sessions + 1,
      bestPercent: Math.max(prev.bestPercent, pct),
      lastPercent: pct,
      lastAt: new Date().toISOString(),
    };
  }
  writeJson(KEYS.STATS, stats);
}

export function getHistory() {
  const list = readJson(KEYS.HISTORY, []);
  return Array.isArray(list) ? list : [];
}

export function addHistoryEntry(entry) {
  const history = getHistory();
  history.unshift({
    id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
    ...entry,
  });
  writeJson(KEYS.HISTORY, history.slice(0, MAX_HISTORY));
}

export function clearHistory() {
  writeJson(KEYS.HISTORY, []);
}

export function getPrefs() {
  return readJson(KEYS.PREFS, {
    shuffleQuestions: true,
    shuffleOptions: true,
    soundFx: false,
  });
}

export function savePrefs(prefs) {
  writeJson(KEYS.PREFS, prefs);
}

export function formatTimeAgo(isoString) {
  if (!isoString) return '';
  const d = new Date(isoString);
  const diffSec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
  if (diffSec < 60) return 'Vừa xong';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} phút trước`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} giờ trước`;
  return d.toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
