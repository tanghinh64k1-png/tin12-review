const KEYS = {
  WRONG: 'tin12_wrong_ids_v1',
  STATS: 'tin12_lesson_stats_v1',
  HISTORY: 'tin12_quiz_history_v1',
  PREFS: 'tin12_prefs_v1',
  CUSTOM_QUESTIONS: 'mthong_custom_questions_v1',
  TASKS: 'mthong_weekly_tasks_v1',
};

const MAX_HISTORY = 20;

const DEFAULT_PREFS = {
  shuffleQuestions: true,
  shuffleOptions: true,
  soundFx: false,
};

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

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
  const saved = readJson(KEYS.PREFS, DEFAULT_PREFS);
  return isPlainObject(saved) ? { ...DEFAULT_PREFS, ...saved } : { ...DEFAULT_PREFS };
}

export function savePrefs(prefs) {
  writeJson(KEYS.PREFS, isPlainObject(prefs) ? { ...DEFAULT_PREFS, ...prefs } : { ...DEFAULT_PREFS });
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

// ---------------------------------------------------------------------------
// Custom questions storage (mthong_custom_questions_v1)
// ---------------------------------------------------------------------------

function normalizeCustomQuestion(questionObj) {
  if (!isPlainObject(questionObj)) return null;
  const id =
    typeof questionObj.id === 'string' && questionObj.id.trim()
      ? questionObj.id.trim()
      : `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  return {
    ...questionObj,
    id,
    images: Array.isArray(questionObj.images) ? questionObj.images : [],
  };
}

export function getCustomQuestions() {
  const list = readJson(KEYS.CUSTOM_QUESTIONS, []);
  return Array.isArray(list) ? list : [];
}

export function addCustomQuestion(questionObj) {
  const normalized = normalizeCustomQuestion(questionObj);
  if (!normalized) return null;

  const list = getCustomQuestions();
  const idx = list.findIndex((q) => q && q.id === normalized.id);
  if (idx >= 0) {
    list[idx] = normalized;
  } else {
    list.push(normalized);
  }
  writeJson(KEYS.CUSTOM_QUESTIONS, list);
  return normalized;
}

export function importCustomQuestions(questionList) {
  if (!Array.isArray(questionList)) {
    return { ok: false, added: 0, updated: 0, skipped: 0, total: getCustomQuestions().length, error: 'Dữ liệu nhập phải là một mảng câu hỏi.' };
  }

  const list = getCustomQuestions();
  const indexById = new Map(list.map((q, i) => [q && q.id, i]));
  let added = 0;
  let updated = 0;
  let skipped = 0;

  for (const raw of questionList) {
    if (!isPlainObject(raw) || !raw.question || !raw.type) {
      skipped++;
      continue;
    }
    const normalized = normalizeCustomQuestion(raw);
    if (!normalized) {
      skipped++;
      continue;
    }
    const existingIdx = indexById.get(normalized.id);
    if (existingIdx !== undefined) {
      list[existingIdx] = normalized;
      updated++;
    } else {
      indexById.set(normalized.id, list.length);
      list.push(normalized);
      added++;
    }
  }

  writeJson(KEYS.CUSTOM_QUESTIONS, list);
  return { ok: true, added, updated, skipped, total: list.length };
}

export function deleteCustomQuestion(id) {
  const list = getCustomQuestions();
  const next = list.filter((q) => q && q.id !== id);
  writeJson(KEYS.CUSTOM_QUESTIONS, next);
  return next.length !== list.length;
}

// ---------------------------------------------------------------------------
// Weekly planner tasks storage (mthong_weekly_tasks_v1)
// ---------------------------------------------------------------------------

export function getTasks() {
  const list = readJson(KEYS.TASKS, []);
  return Array.isArray(list) ? list : [];
}

export function saveTasks(tasks) {
  writeJson(KEYS.TASKS, Array.isArray(tasks) ? tasks : []);
}

export function addTask(task) {
  if (!isPlainObject(task)) return null;
  const saved = {
    ...task,
    id:
      typeof task.id === 'string' && task.id.trim()
        ? task.id.trim()
        : `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    completions: isPlainObject(task.completions) ? { ...task.completions } : {},
    createdAt: task.createdAt || new Date().toISOString(),
  };
  const tasks = getTasks();
  tasks.push(saved);
  saveTasks(tasks);
  return saved;
}

export function updateTask(id, patch) {
  const tasks = getTasks();
  const idx = tasks.findIndex((t) => t && t.id === id);
  if (idx < 0) return null;

  const current = tasks[idx];
  const updated = isPlainObject(patch)
    ? { ...current, ...patch, id: current.id }
    : current;

  tasks[idx] = updated;
  saveTasks(tasks);
  return updated;
}

export function deleteTask(id) {
  const tasks = getTasks();
  const next = tasks.filter((t) => t && t.id !== id);
  saveTasks(next);
  return next.length !== tasks.length;
}

// ---------------------------------------------------------------------------
// Full JSON backup export / import
// ---------------------------------------------------------------------------

export function exportAllData() {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    wrongIds: getWrongIds(),
    lessonStats: getLessonStats(),
    history: getHistory(),
    prefs: getPrefs(),
    customQuestions: getCustomQuestions(),
    tasks: getTasks(),
  };
}

export function importAllData(payload) {
  if (!isPlainObject(payload)) {
    return { ok: false, error: 'Dữ liệu sao lưu không hợp lệ (cần là một đối tượng JSON).' };
  }

  if (payload.version !== undefined && payload.version !== 1) {
    return { ok: false, error: `Phiên bản sao lưu không được hỗ trợ: ${String(payload.version)}.` };
  }

  const recognizedKeys = [
    'wrongIds',
    'lessonStats',
    'history',
    'prefs',
    'customQuestions',
    'tasks',
  ];
  const presentKeys = recognizedKeys.filter((k) => k in payload && payload[k] !== undefined);
  if (presentKeys.length === 0) {
    return { ok: false, error: 'Tệp sao lưu không chứa trường dữ liệu hợp lệ nào.' };
  }

  // Atomic validation before writing anything
  if ('wrongIds' in payload && payload.wrongIds !== undefined && !Array.isArray(payload.wrongIds)) {
    return { ok: false, error: 'Trường wrongIds phải là một mảng.' };
  }
  if ('lessonStats' in payload && payload.lessonStats !== undefined && !isPlainObject(payload.lessonStats)) {
    return { ok: false, error: 'Trường lessonStats phải là một đối tượng.' };
  }
  if ('history' in payload && payload.history !== undefined && !Array.isArray(payload.history)) {
    return { ok: false, error: 'Trường history phải là một mảng.' };
  }
  if ('prefs' in payload && payload.prefs !== undefined && !isPlainObject(payload.prefs)) {
    return { ok: false, error: 'Trường prefs phải là một đối tượng.' };
  }
  if ('customQuestions' in payload && payload.customQuestions !== undefined && !Array.isArray(payload.customQuestions)) {
    return { ok: false, error: 'Trường customQuestions phải là một mảng.' };
  }
  if ('tasks' in payload && payload.tasks !== undefined && !Array.isArray(payload.tasks)) {
    return { ok: false, error: 'Trường tasks phải là một mảng.' };
  }

  if (Array.isArray(payload.wrongIds)) {
    setWrongIds(payload.wrongIds.filter((id) => typeof id === 'string'));
  }
  if (isPlainObject(payload.lessonStats)) {
    writeJson(KEYS.STATS, payload.lessonStats);
  }
  if (Array.isArray(payload.history)) {
    writeJson(KEYS.HISTORY, payload.history.slice(0, MAX_HISTORY));
  }
  if (isPlainObject(payload.prefs)) {
    savePrefs(payload.prefs);
  }
  if (Array.isArray(payload.customQuestions)) {
    const cleaned = payload.customQuestions
      .map((q) => normalizeCustomQuestion(q))
      .filter(Boolean);
    writeJson(KEYS.CUSTOM_QUESTIONS, cleaned);
  }
  if (Array.isArray(payload.tasks)) {
    saveTasks(payload.tasks.filter((t) => isPlainObject(t)));
  }

  return {
    ok: true,
    counts: {
      wrongIds: getWrongIds().length,
      lessonStats: Object.keys(getLessonStats()).length,
      history: getHistory().length,
      prefs: Object.keys(getPrefs()).length,
      customQuestions: getCustomQuestions().length,
      tasks: getTasks().length,
    },
  };
}
