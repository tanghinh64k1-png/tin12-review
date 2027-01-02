import { isSafeImageUrl, sanitizeLevel, MAX_BULK_QUESTIONS } from './security.js';

const KEYS = {
  WRONG: 'tin12_wrong_ids_v1',
  STATS: 'tin12_lesson_stats_v1',
  HISTORY: 'tin12_quiz_history_v1',
  PREFS: 'tin12_prefs_v1',
  CUSTOM_QUESTIONS: 'mthong_custom_questions_v1',
  TASKS: 'mthong_weekly_tasks_v1',
  SRS: 'mthong_srs_cards_v1',
};

const MAX_HISTORY = 20;
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MCQ_KEYS = ['A', 'B', 'C', 'D'];
const TF_KEYS = ['a', 'b', 'c', 'd'];

const DEFAULT_PREFS = {
  shuffleQuestions: true,
  shuffleOptions: true,
  soundFx: false,
};

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function getStorage() {
  return globalThis.localStorage ?? null;
}

function readJson(key, fallback) {
  const storage = getStorage();
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  const storage = getStorage();
  if (!storage) return false;
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    // Ignore storage quota errors gracefully
    return false;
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

function filterSafeImages(arr) {
  if (!Array.isArray(arr)) return [];
  return arr
    .filter((u) => isSafeImageUrl(u, { allowRelative: true, allowDataImage: true }))
    .map((u) => u.trim());
}

function normalizeCustomQuestion(questionObj) {
  if (!isPlainObject(questionObj)) return null;
  if (typeof questionObj.question !== 'string' || !questionObj.question.trim()) return null;
  if (questionObj.type !== 'mcq' && questionObj.type !== 'truefalse') return null;

  const id =
    typeof questionObj.id === 'string' && questionObj.id.trim()
      ? questionObj.id.trim().slice(0, 120)
      : `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  const base = {
    id,
    subjectId:
      typeof questionObj.subjectId === 'string' && questionObj.subjectId.trim()
        ? questionObj.subjectId.trim().slice(0, 60)
        : 'tin-hoc',
    lessonId:
      typeof questionObj.lessonId === 'string' && questionObj.lessonId.trim()
        ? questionObj.lessonId.trim().slice(0, 120)
        : 'bai-1',
    lessonCode:
      typeof questionObj.lessonCode === 'string' && questionObj.lessonCode.trim()
        ? questionObj.lessonCode.trim().slice(0, 60)
        : 'Bài 1',
    lessonTitle:
      typeof questionObj.lessonTitle === 'string' && questionObj.lessonTitle.trim()
        ? questionObj.lessonTitle.trim().slice(0, 200)
        : 'Bài học',
    number: Number.isFinite(Number(questionObj.number)) ? Number(questionObj.number) : 999,
    type: questionObj.type,
    question: questionObj.question.trim().slice(0, 2000),
    codeBlock:
      typeof questionObj.codeBlock === 'string' && questionObj.codeBlock.trim()
        ? questionObj.codeBlock.trim().slice(0, 4000)
        : null,
    tableHtml: null,
    images: filterSafeImages(questionObj.images),
    explanation:
      typeof questionObj.explanation === 'string'
        ? questionObj.explanation.trim().slice(0, 1500)
        : '',
  };

  if (questionObj.type === 'mcq') {
    if (!Array.isArray(questionObj.options) || questionObj.options.length !== 4) return null;
    const options = [];
    for (let i = 0; i < 4; i += 1) {
      const opt = questionObj.options[i];
      if (!isPlainObject(opt)) return null;
      const text = typeof opt.text === 'string' ? opt.text.trim().slice(0, 1000) : '';
      const images = filterSafeImages(opt.images);
      if (!text && images.length === 0) return null;
      options.push({
        key: MCQ_KEYS[i],
        text,
        images,
      });
    }
    const answer = typeof questionObj.answer === 'string' ? questionObj.answer.trim().toUpperCase() : '';
    if (!MCQ_KEYS.includes(answer)) return null;
    return {
      ...base,
      level: sanitizeLevel(questionObj.level, 'B'),
      options,
      answer,
    };
  }

  // truefalse
  if (!Array.isArray(questionObj.statements) || questionObj.statements.length !== 4) return null;
  const statements = [];
  for (let i = 0; i < 4; i += 1) {
    const st = questionObj.statements[i];
    if (!isPlainObject(st)) return null;
    const text = typeof st.text === 'string' ? st.text.trim().slice(0, 1000) : '';
    if (!text || typeof st.answer !== 'boolean') return null;
    statements.push({
      key: TF_KEYS[i],
      text,
      answer: st.answer,
      level: sanitizeLevel(st.level, 'H'),
    });
  }
  return {
    ...base,
    level: 'Mixed',
    statements,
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
    return {
      ok: false,
      added: 0,
      updated: 0,
      skipped: 0,
      total: getCustomQuestions().length,
      error: 'Dữ liệu nhập phải là một mảng câu hỏi.',
    };
  }
  if (questionList.length > MAX_BULK_QUESTIONS) {
    return {
      ok: false,
      added: 0,
      updated: 0,
      skipped: 0,
      total: getCustomQuestions().length,
      error: `Số lượng câu nhập tối đa là ${MAX_BULK_QUESTIONS} câu mỗi lần.`,
    };
  }

  const list = getCustomQuestions();
  const indexById = new Map(list.map((q, i) => [q && q.id, i]));
  let added = 0;
  let updated = 0;
  let skipped = 0;

  for (const raw of questionList) {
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

function normalizeTask(taskObj) {
  if (!isPlainObject(taskObj)) return null;
  if (typeof taskObj.title !== 'string' || !taskObj.title.trim()) return null;

  const recurring = Boolean(taskObj.recurring);
  const daysOfWeek = recurring
    ? [
        ...new Set(
          (Array.isArray(taskObj.daysOfWeek) ? taskObj.daysOfWeek : [])
            .map((d) => Number(d))
            .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
        ),
      ]
    : [];

  const rawDate = typeof taskObj.date === 'string' ? taskObj.date.trim() : null;
  const date = recurring ? null : rawDate && DATE_KEY_RE.test(rawDate) ? rawDate : null;

  const completions = {};
  if (isPlainObject(taskObj.completions)) {
    for (const [k, v] of Object.entries(taskObj.completions)) {
      if (typeof v === 'boolean' && v) {
        completions[k] = true;
      }
    }
  }

  return {
    id:
      typeof taskObj.id === 'string' && taskObj.id.trim()
        ? taskObj.id.trim().slice(0, 120)
        : `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: taskObj.title.trim().slice(0, 200),
    time: typeof taskObj.time === 'string' ? taskObj.time.trim().slice(0, 20) : '',
    subjectId:
      typeof taskObj.subjectId === 'string' && taskObj.subjectId.trim()
        ? taskObj.subjectId.trim().slice(0, 60)
        : null,
    recurring,
    daysOfWeek,
    date,
    note: typeof taskObj.note === 'string' ? taskObj.note.trim().slice(0, 300) : '',
    completions,
    createdAt:
      typeof taskObj.createdAt === 'string' && taskObj.createdAt.trim()
        ? taskObj.createdAt.trim()
        : new Date().toISOString(),
  };
}

export function getTasks() {
  const list = readJson(KEYS.TASKS, []);
  return Array.isArray(list) ? list : [];
}

export function saveTasks(tasks) {
  writeJson(KEYS.TASKS, Array.isArray(tasks) ? tasks : []);
}

export function addTask(task) {
  const saved = normalizeTask(task);
  if (!saved) return null;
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
// Spaced Repetition (SRS) storage (mthong_srs_cards_v1)
// ---------------------------------------------------------------------------

const VALID_SRS_RATINGS = new Set(['again', 'hard', 'good', 'easy']);

function normalizeSrsCard(questionId, raw) {
  if (!isPlainObject(raw)) return null;
  const qid =
    typeof questionId === 'string' && questionId.trim()
      ? questionId.trim()
      : typeof raw.questionId === 'string' && raw.questionId.trim()
        ? raw.questionId.trim()
        : '';
  if (!qid) return null;
  if (typeof raw.dueDate !== 'string' || !DATE_KEY_RE.test(raw.dueDate.trim())) return null;

  const boxNum = Number(raw.box);
  const intervalNum = Number(raw.intervalDays);
  const correctNum = Number(raw.correctCount);
  const wrongNum = Number(raw.wrongCount);

  return {
    questionId: qid,
    box: Number.isFinite(boxNum) ? Math.max(0, Math.min(5, Math.trunc(boxNum))) : 0,
    intervalDays: Number.isFinite(intervalNum) ? Math.max(0, Math.trunc(intervalNum)) : 0,
    dueDate: raw.dueDate.trim(),
    lastReviewedAt:
      typeof raw.lastReviewedAt === 'string' && raw.lastReviewedAt.trim()
        ? raw.lastReviewedAt.trim()
        : null,
    lastRating:
      typeof raw.lastRating === 'string' && VALID_SRS_RATINGS.has(raw.lastRating)
        ? raw.lastRating
        : null,
    correctCount: Number.isFinite(correctNum) ? Math.max(0, Math.trunc(correctNum)) : 0,
    wrongCount: Number.isFinite(wrongNum) ? Math.max(0, Math.trunc(wrongNum)) : 0,
    suspended: Boolean(raw.suspended),
  };
}

export function getSrsCards() {
  const map = readJson(KEYS.SRS, {});
  if (!isPlainObject(map)) return {};
  const cleaned = {};
  for (const [k, v] of Object.entries(map)) {
    const n = normalizeSrsCard(k, v);
    if (n) cleaned[n.questionId] = n;
  }
  return cleaned;
}

export function saveSrsCards(cardsMap) {
  if (!isPlainObject(cardsMap)) return;
  const cleaned = {};
  for (const [k, v] of Object.entries(cardsMap)) {
    const n = normalizeSrsCard(k, v);
    if (n) cleaned[n.questionId] = n;
  }
  writeJson(KEYS.SRS, cleaned);
}

export function upsertSrsCard(card) {
  const normalized = normalizeSrsCard(card?.questionId, card);
  if (!normalized) return null;
  const map = getSrsCards();
  map[normalized.questionId] = normalized;
  writeJson(KEYS.SRS, map);
  return normalized;
}

export function deleteSrsCard(questionId) {
  const map = getSrsCards();
  if (!(questionId in map)) return false;
  delete map[questionId];
  writeJson(KEYS.SRS, map);
  return true;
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
    srsCards: getSrsCards(),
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
    'srsCards',
  ];
  const presentKeys = recognizedKeys.filter((k) => k in payload && payload[k] !== undefined);
  if (presentKeys.length === 0) {
    return { ok: false, error: 'Tệp sao lưu không chứa trường dữ liệu hợp lệ nào.' };
  }

  // Strict atomic validation BEFORE writing any key
  const staged = {};

  if ('wrongIds' in payload && payload.wrongIds !== undefined) {
    if (!Array.isArray(payload.wrongIds) || !payload.wrongIds.every((id) => typeof id === 'string')) {
      return { ok: false, error: 'Trường wrongIds phải là một mảng chuỗi hợp lệ.' };
    }
    staged.wrongIds = [...new Set(payload.wrongIds)];
  }

  if ('lessonStats' in payload && payload.lessonStats !== undefined) {
    if (
      !isPlainObject(payload.lessonStats) ||
      !Object.values(payload.lessonStats).every((v) => isPlainObject(v))
    ) {
      return { ok: false, error: 'Trường lessonStats phải là một đối tượng thống kê hợp lệ.' };
    }
    staged.lessonStats = payload.lessonStats;
  }

  if ('history' in payload && payload.history !== undefined) {
    if (!Array.isArray(payload.history) || !payload.history.every((h) => isPlainObject(h))) {
      return { ok: false, error: 'Trường history phải là một mảng lịch sử hợp lệ.' };
    }
    staged.history = payload.history.slice(0, MAX_HISTORY);
  }

  if ('prefs' in payload && payload.prefs !== undefined) {
    if (!isPlainObject(payload.prefs)) {
      return { ok: false, error: 'Trường prefs phải là một đối tượng.' };
    }
    staged.prefs = payload.prefs;
  }

  if ('customQuestions' in payload && payload.customQuestions !== undefined) {
    if (
      !Array.isArray(payload.customQuestions) ||
      !payload.customQuestions.every((q) => isPlainObject(q))
    ) {
      return { ok: false, error: 'Trường customQuestions phải là một mảng câu hỏi hợp lệ.' };
    }
    const normalizedQuestions = [];
    for (const q of payload.customQuestions) {
      const n = normalizeCustomQuestion(q);
      if (!n) {
        return { ok: false, error: 'Một hoặc nhiều câu hỏi trong customQuestions không hợp lệ.' };
      }
      normalizedQuestions.push(n);
    }
    staged.customQuestions = normalizedQuestions;
  }

  if ('tasks' in payload && payload.tasks !== undefined) {
    if (!Array.isArray(payload.tasks) || !payload.tasks.every((t) => isPlainObject(t))) {
      return { ok: false, error: 'Trường tasks phải là một mảng nhiệm vụ hợp lệ.' };
    }
    const normalizedTasks = [];
    for (const t of payload.tasks) {
      const n = normalizeTask(t);
      if (!n) {
        return { ok: false, error: 'Một hoặc nhiều nhiệm vụ trong tasks thiếu tiêu đề hợp lệ.' };
      }
      normalizedTasks.push(n);
    }
    staged.tasks = normalizedTasks;
  }

  if ('srsCards' in payload && payload.srsCards !== undefined) {
    if (!isPlainObject(payload.srsCards)) {
      return { ok: false, error: 'Trường srsCards phải là một đối tượng hợp lệ.' };
    }
    const normalizedSrs = {};
    for (const [k, v] of Object.entries(payload.srsCards)) {
      const n = normalizeSrsCard(k, v);
      if (!n) {
        return { ok: false, error: 'Một hoặc nhiều thẻ ôn trong srsCards không hợp lệ.' };
      }
      normalizedSrs[n.questionId] = n;
    }
    staged.srsCards = normalizedSrs;
  }

  // All validations passed — commit staged writes
  if ('wrongIds' in staged) setWrongIds(staged.wrongIds);
  if ('lessonStats' in staged) writeJson(KEYS.STATS, staged.lessonStats);
  if ('history' in staged) writeJson(KEYS.HISTORY, staged.history);
  if ('prefs' in staged) savePrefs(staged.prefs);
  if ('customQuestions' in staged) writeJson(KEYS.CUSTOM_QUESTIONS, staged.customQuestions);
  if ('tasks' in staged) saveTasks(staged.tasks);
  if ('srsCards' in staged) writeJson(KEYS.SRS, staged.srsCards);

  return {
    ok: true,
    counts: {
      wrongIds: getWrongIds().length,
      lessonStats: Object.keys(getLessonStats()).length,
      history: getHistory().length,
      prefs: Object.keys(getPrefs()).length,
      customQuestions: getCustomQuestions().length,
      tasks: getTasks().length,
      srsCards: Object.keys(getSrsCards()).length,
    },
  };
}
