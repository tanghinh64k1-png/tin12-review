// Core Quiz Engine — filtering, shuffling, THPT 2025 scoring, and session management

const OPTION_KEYS = ['A', 'B', 'C', 'D'];

export const TF_POINT_TABLE = {
  0: 0,
  1: 0.1,
  2: 0.25,
  3: 0.5,
  4: 1.0,
};

export function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function getFilteredQuestions(allQuestions, config) {
  const {
    subjectId = null,
    lessonIds = [],
    type = 'all',
    level = 'all',
    questionIds = null,
  } = config;

  let pool = allQuestions;

  if (subjectId) {
    pool = pool.filter((q) => q.subjectId === subjectId);
  }

  if (Array.isArray(questionIds)) {
    const idSet = new Set(questionIds);
    pool = pool.filter((q) => idSet.has(q.id));
  } else if (lessonIds.length > 0) {
    const lessonSet = new Set(lessonIds);
    pool = pool.filter((q) => lessonSet.has(q.lessonId));
  }

  if (type === 'mcq') {
    pool = pool.filter((q) => q.type === 'mcq');
  } else if (type === 'truefalse') {
    pool = pool.filter((q) => q.type === 'truefalse');
  }

  if (level !== 'all') {
    pool = pool.filter((q) => {
      if (q.type === 'mcq') return q.level === level;
      // For D2 questions, include if any statement matches that level
      return q.statements.some((s) => s.level === level);
    });
  }

  return pool;
}

function prepareQuestionItem(q, shuffleOptions) {
  if (q.type === 'mcq') {
    const rawOptions = shuffleOptions ? shuffleArray(q.options) : [...q.options];
    let correctDisplayKey = q.answer;
    const displayOptions = rawOptions.map((opt, idx) => {
      const displayKey = OPTION_KEYS[idx] || opt.key;
      if (opt.key === q.answer) correctDisplayKey = displayKey;
      return {
        displayKey,
        originalKey: opt.key,
        text: opt.text,
        images: opt.images || [],
      };
    });
    return {
      ...q,
      displayOptions,
      correctDisplayKey,
    };
  }
  return {
    ...q,
    statements: q.statements.map((s) => ({ ...s })),
  };
}

export function createQuizSession(allQuestions, config) {
  const {
    mode = 'practice', // 'practice' | 'exam'
    subjectId = null,
    lessonIds = [],
    type = 'all',
    level = 'all',
    count = 'all',
    shuffleQuestions = true,
    shuffleOptions = true,
    isReviewMistakes = false,
    questionIds = null,
    title = '',
  } = config;

  let pool = getFilteredQuestions(allQuestions, {
    subjectId,
    lessonIds,
    type,
    level,
    questionIds,
  });

  if (shuffleQuestions) {
    // Keep lesson grouping tidy? If single lesson or mixed shuffle requested, shuffle all
    pool = shuffleArray(pool);
  }

  if (count !== 'all') {
    const n = parseInt(count, 10);
    if (!Number.isNaN(n) && n > 0 && n < pool.length) {
      pool = pool.slice(0, n);
    }
  }

  // In mock exam mode when mixing both types, put MCQ first then True/False like a real exam
  if (mode === 'exam' && type === 'all' && !isReviewMistakes) {
    const mcqs = pool.filter((q) => q.type === 'mcq');
    const tfs = pool.filter((q) => q.type === 'truefalse');
    pool = [...mcqs, ...tfs];
  }

  const items = pool.map((q) => prepareQuestionItem(q, shuffleOptions));

  // Timer: 45s per MCQ + 90s per True/False (minimum 2 min)
  const mcqCount = items.filter((q) => q.type === 'mcq').length;
  const tfCount = items.filter((q) => q.type === 'truefalse').length;
  const durationSeconds = mode === 'exam' ? Math.max(120, mcqCount * 45 + tfCount * 90) : 0;

  const itemSubjectIds = [...new Set(items.map((q) => q.subjectId).filter(Boolean))];
  const resolvedSubjectId =
    subjectId || (itemSubjectIds.length === 1 ? itemSubjectIds[0] : null);

  return {
    id: `sess-${Date.now()}`,
    mode,
    subjectId: resolvedSubjectId,
    isReviewMistakes,
    title,
    lessonIds: [...new Set(items.map((q) => q.lessonId))],
    items,
    answers: {}, // { [questionId]: 'A' | { a: true, b: false, ... } }
    checked: {}, // Practice mode: { [questionId]: true }
    currentIndex: 0,
    startedAt: Date.now(),
    finishedAt: null,
    durationSeconds,
    remainingSeconds: durationSeconds,
    isSubmitted: false,
  };
}

export function isQuestionAnswered(item, answer) {
  if (answer === undefined || answer === null) return false;
  if (item.type === 'mcq') return typeof answer === 'string' && answer.length > 0;
  // True/False: considered answered if all 4 statements have a boolean choice
  return item.statements.every((s) => typeof answer[s.key] === 'boolean');
}

export function countTfCorrect(item, answerObj) {
  if (!answerObj || typeof answerObj !== 'object') return 0;
  let c = 0;
  for (const s of item.statements) {
    if (answerObj[s.key] === s.answer) c++;
  }
  return c;
}

export function evaluateQuestion(item, answer, hasTrueFalseInSession = true) {
  if (item.type === 'mcq') {
    const isCorrect = answer === item.correctDisplayKey;
    const maxPts = hasTrueFalseInSession ? 0.25 : 1.0;
    return {
      isCorrect,
      correctCount: isCorrect ? 1 : 0,
      totalSub: 1,
      earnedPoints: isCorrect ? maxPts : 0,
      maxPoints: maxPts,
      userAnswer: answer ?? null,
    };
  }

  const correctCount = countTfCorrect(item, answer);
  const earnedPoints = TF_POINT_TABLE[correctCount] ?? 0;
  return {
    isCorrect: correctCount === item.statements.length,
    correctCount,
    totalSub: item.statements.length,
    earnedPoints,
    maxPoints: 1.0,
    userAnswer: answer || {},
  };
}

export function gradeSession(session) {
  const hasTrueFalse = session.items.some((q) => q.type === 'truefalse');
  let rawEarned = 0;
  let rawMax = 0;
  let mcqCorrect = 0;
  let mcqTotal = 0;
  let tfCorrectFull = 0;
  let tfSubCorrect = 0;
  let tfSubTotal = 0;
  let tfTotal = 0;

  const perLesson = {};
  const details = [];
  const wrongIds = [];
  const correctIds = [];

  for (const item of session.items) {
    const ans = session.answers[item.id];
    const ev = evaluateQuestion(item, ans, hasTrueFalse);
    rawEarned += ev.earnedPoints;
    rawMax += ev.maxPoints;

    if (item.type === 'mcq') {
      mcqTotal++;
      if (ev.isCorrect) mcqCorrect++;
    } else {
      tfTotal++;
      if (ev.isCorrect) tfCorrectFull++;
      tfSubCorrect += ev.correctCount;
      tfSubTotal += ev.totalSub;
    }

    if (ev.isCorrect) correctIds.push(item.id);
    else wrongIds.push(item.id);

    if (!perLesson[item.lessonId]) {
      perLesson[item.lessonId] = {
        subjectId: item.subjectId || session.subjectId || null,
        lessonId: item.lessonId,
        lessonCode: item.lessonCode,
        lessonTitle: item.lessonTitle,
        correct: 0,
        total: 0,
        earnedPoints: 0,
        maxPoints: 0,
      };
    }
    const lb = perLesson[item.lessonId];
    lb.total++;
    if (ev.isCorrect) lb.correct++;
    lb.earnedPoints += ev.earnedPoints;
    lb.maxPoints += ev.maxPoints;

    details.push({
      item,
      ...ev,
    });
  }

  const score10 = rawMax > 0 ? Number(((rawEarned / rawMax) * 10).toFixed(2)) : 0;
  const accuracy = rawMax > 0 ? Math.round((rawEarned / rawMax) * 100) : 0;
  const elapsedSeconds = Math.max(
    1,
    Math.round(((session.finishedAt || Date.now()) - session.startedAt) / 1000)
  );

  return {
    subjectId: session.subjectId || null,
    score10,
    rawEarned: Number(rawEarned.toFixed(2)),
    rawMax: Number(rawMax.toFixed(2)),
    accuracy,
    hasTrueFalse,
    mcqCorrect,
    mcqTotal,
    tfCorrectFull,
    tfTotal,
    tfSubCorrect,
    tfSubTotal,
    totalQuestions: session.items.length,
    totalCorrectFull: correctIds.length,
    wrongIds,
    correctIds,
    perLesson,
    details,
    elapsedSeconds,
  };
}

export function formatDuration(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
