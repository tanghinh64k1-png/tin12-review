// Pure local-first Spaced Repetition (SRS) engine
// Simple Leitner-inspired interval schedule: [0, 1, 3, 7, 14, 30] days
// Zero DOM or storage side effects; strictly local calendar dates (YYYY-MM-DD)

export const SRS_INTERVALS = [0, 1, 3, 7, 14, 30];
export const SRS_RATINGS = ['again', 'hard', 'good', 'easy'];

const DATE_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isValidDateKey(val) {
  if (typeof val !== 'string') return false;
  const m = DATE_KEY_RE.exec(val.trim());
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const dt = new Date(y, mo - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d;
}

export function toLocalDateKey(date = new Date()) {
  if (typeof date === 'string') {
    const trimmed = date.trim();
    if (isValidDateKey(trimmed)) return trimmed;
  }
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDaysToDateKey(dateKey, days = 0) {
  const baseKey = toLocalDateKey(dateKey);
  const m = DATE_KEY_RE.exec(baseKey);
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + Math.trunc(Number(days) || 0));
  return toLocalDateKey(dt);
}

export function diffDays(fromKey, toKey) {
  const a = DATE_KEY_RE.exec(toLocalDateKey(fromKey));
  const b = DATE_KEY_RE.exec(toLocalDateKey(toKey));
  const utcA = Date.UTC(Number(a[1]), Number(a[2]) - 1, Number(a[3]));
  const utcB = Date.UTC(Number(b[1]), Number(b[2]) - 1, Number(b[3]));
  return Math.round((utcB - utcA) / 86400000);
}

export function createSrsCard(questionId, todayDate = new Date()) {
  return {
    questionId: String(questionId),
    box: 0,
    intervalDays: 0,
    dueDate: toLocalDateKey(todayDate),
    lastReviewedAt: null,
    lastRating: null,
    correctCount: 0,
    wrongCount: 0,
    suspended: false,
  };
}

export function previewRatingIntervals(card) {
  const box = Math.max(0, Math.min(5, Math.trunc(Number(card?.box) || 0)));
  return {
    again: 0,
    hard: 1,
    good: SRS_INTERVALS[Math.min(5, box + 1)],
    easy: SRS_INTERVALS[Math.min(5, box + 2)],
  };
}

export function rateSrsCard(card, rating, todayDate = new Date()) {
  const safeRating = SRS_RATINGS.includes(rating) ? rating : 'good';
  const todayKey = toLocalDateKey(todayDate);
  const base = card && card.questionId ? card : createSrsCard(card?.questionId || '', todayDate);
  const prevBox = Math.max(0, Math.min(5, Math.trunc(Number(base.box) || 0)));
  const prevCorrect = Math.max(0, Math.trunc(Number(base.correctCount) || 0));
  const prevWrong = Math.max(0, Math.trunc(Number(base.wrongCount) || 0));

  let box = prevBox;
  let intervalDays = 0;
  let correctCount = prevCorrect;
  let wrongCount = prevWrong;

  if (safeRating === 'again') {
    box = 0;
    intervalDays = 0;
    wrongCount += 1;
  } else if (safeRating === 'hard') {
    box = Math.max(1, prevBox);
    intervalDays = 1;
    correctCount += 1;
  } else if (safeRating === 'good') {
    box = Math.min(5, prevBox + 1);
    intervalDays = SRS_INTERVALS[box];
    correctCount += 1;
  } else {
    // easy
    box = Math.min(5, prevBox + 2);
    intervalDays = SRS_INTERVALS[box];
    correctCount += 1;
  }

  const reviewedIso = (todayDate instanceof Date && !Number.isNaN(todayDate.getTime())
    ? todayDate
    : new Date()
  ).toISOString();

  return {
    questionId: String(base.questionId),
    box,
    intervalDays,
    dueDate: addDaysToDateKey(todayKey, intervalDays),
    lastReviewedAt: reviewedIso,
    lastRating: safeRating,
    correctCount,
    wrongCount,
    suspended: false,
  };
}

export function recordSrsOutcome(cardsMap, questionId, isCorrect, todayDate = new Date()) {
  const next = cardsMap && typeof cardsMap === 'object' ? { ...cardsMap } : {};
  const id = String(questionId || '').trim();
  if (!id) return { cards: next, changed: false };

  const existing = next[id] || null;
  if (!isCorrect) {
    const base = existing || createSrsCard(id, todayDate);
    next[id] = rateSrsCard(base, 'again', todayDate);
    return { cards: next, changed: true };
  }

  if (existing && !existing.suspended) {
    next[id] = rateSrsCard(existing, 'good', todayDate);
    return { cards: next, changed: true };
  }

  return { cards: next, changed: false };
}

export function migrateWrongIdsToSrs(existingCards = {}, wrongIds = [], todayDate = new Date()) {
  const next = existingCards && typeof existingCards === 'object' ? { ...existingCards } : {};
  let addedCount = 0;

  if (!Array.isArray(wrongIds)) return { cards: next, addedCount };

  for (const rawId of wrongIds) {
    if (typeof rawId !== 'string' || !rawId.trim()) continue;
    const id = rawId.trim();
    if (next[id]) continue;
    next[id] = {
      ...createSrsCard(id, todayDate),
      wrongCount: 1,
    };
    addedCount += 1;
  }

  return { cards: next, addedCount };
}

export function rescheduleSrsCard(card, daysFromToday, todayDate = new Date()) {
  if (!card || !card.questionId) return card;
  const intervalDays = Math.max(0, Math.trunc(Number(daysFromToday) || 0));
  return {
    ...card,
    intervalDays,
    dueDate: addDaysToDateKey(toLocalDateKey(todayDate), intervalDays),
    suspended: false,
  };
}

export function setSrsCardSuspended(card, suspended) {
  if (!card || !card.questionId) return card;
  return {
    ...card,
    suspended: Boolean(suspended),
  };
}

export function getDueSrsCards(cardsMap, validQuestionIds, todayDate = new Date()) {
  if (!cardsMap || typeof cardsMap !== 'object') return [];
  const validSet = validQuestionIds instanceof Set ? validQuestionIds : new Set(validQuestionIds || []);
  const todayKey = toLocalDateKey(todayDate);

  return Object.values(cardsMap)
    .filter(
      (c) =>
        c &&
        typeof c === 'object' &&
        validSet.has(c.questionId) &&
        !c.suspended &&
        typeof c.dueDate === 'string' &&
        c.dueDate <= todayKey
    )
    .sort((a, b) => {
      if (a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
      if ((a.box || 0) !== (b.box || 0)) return (a.box || 0) - (b.box || 0);
      return (b.wrongCount || 0) - (a.wrongCount || 0);
    });
}

export function getUpcomingSrsCards(cardsMap, validQuestionIds, todayDate = new Date()) {
  if (!cardsMap || typeof cardsMap !== 'object') return [];
  const validSet = validQuestionIds instanceof Set ? validQuestionIds : new Set(validQuestionIds || []);
  const todayKey = toLocalDateKey(todayDate);

  return Object.values(cardsMap)
    .filter(
      (c) =>
        c &&
        typeof c === 'object' &&
        validSet.has(c.questionId) &&
        !c.suspended &&
        typeof c.dueDate === 'string' &&
        c.dueDate > todayKey
    )
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

export function explainSrsCard(card, todayDate = new Date()) {
  if (!card || typeof card !== 'object') return '';
  if (card.suspended) return 'Đang tạm ẩn khỏi lịch ôn';

  const todayKey = toLocalDateKey(todayDate);
  const delta = diffDays(todayKey, card.dueDate);
  if (delta < 0) return `Quá hạn ${Math.abs(delta)} ngày · nên ôn ngay`;
  if (delta === 0) {
    return (card.box || 0) === 0 ? 'Đến hạn hôm nay · câu mới/vừa sai' : 'Đến hạn hôm nay';
  }
  if (delta === 1) return 'Hẹn ôn ngày mai';

  const m = DATE_KEY_RE.exec(toLocalDateKey(card.dueDate));
  const label = m ? `${m[3]}/${m[2]}` : card.dueDate;
  return `Còn ${delta} ngày nữa (${label})`;
}
