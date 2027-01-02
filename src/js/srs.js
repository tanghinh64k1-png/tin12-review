// Real FSRS-6 Spaced Repetition engine powered by ts-fsrs (v6.0.1)
// Pure module: zero DOM or localStorage side effects; local calendar date keys (YYYY-MM-DD)

import {
  fsrs,
  generatorParameters,
  createEmptyCard,
  Rating,
  State,
} from 'ts-fsrs';

export const FSRS_ALGORITHM = 'fsrs-6';
export const DEFAULT_DESIRED_RETENTION = 0.9;
export const MIN_RETENTION = 0.7;
export const MAX_RETENTION = 0.97;
export const SRS_RATINGS = ['again', 'hard', 'good', 'easy'];

const RATING_MAP = {
  again: Rating.Again,
  hard: Rating.Hard,
  good: Rating.Good,
  easy: Rating.Easy,
};

const DATE_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const schedulerCache = new Map();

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

export function clampRetention(value = DEFAULT_DESIRED_RETENTION) {
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULT_DESIRED_RETENTION;
  return Number(Math.max(MIN_RETENTION, Math.min(MAX_RETENTION, n)).toFixed(2));
}

function getScheduler(desiredRetention = DEFAULT_DESIRED_RETENTION) {
  const r = clampRetention(desiredRetention);
  if (!schedulerCache.has(r)) {
    schedulerCache.set(
      r,
      fsrs(generatorParameters({ request_retention: r, enable_fuzz: false }))
    );
  }
  return schedulerCache.get(r);
}

/** @param {Date | string | number} [input] */
function toDateInstance(input = new Date()) {
  if (input instanceof Date && !Number.isNaN(input.getTime())) return new Date(input.getTime());
  if (typeof input === 'string') {
    const trimmed = input.trim();
    const m = DATE_KEY_RE.exec(trimmed);
    if (m && isValidDateKey(trimmed)) {
      return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
    }
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  if (typeof input === 'number' && Number.isFinite(input)) {
    return new Date(input);
  }
  return new Date();
}

/** @param {Date | string | number} [date] */
export function toLocalDateKey(date = new Date()) {
  if (typeof date === 'string') {
    const trimmed = date.trim();
    if (isValidDateKey(trimmed)) return trimmed;
  }
  const d = toDateInstance(date);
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

function serializeFsrsCard(fsrsCard, meta = {}) {
  const dueDateObj = toDateInstance(fsrsCard.due);
  const lastReviewObj = fsrsCard.last_review ? toDateInstance(fsrsCard.last_review) : null;
  const scheduledDays = Math.max(0, Math.round(Number(fsrsCard.scheduled_days) || 0));

  return {
    questionId: String(meta.questionId || ''),
    algorithm: FSRS_ALGORITHM,
    due: dueDateObj.toISOString(),
    dueDate: meta.dueDate || toLocalDateKey(dueDateObj),
    stability: Number(Number(fsrsCard.stability || 0).toFixed(4)),
    difficulty: Number(Number(fsrsCard.difficulty || 0).toFixed(4)),
    scheduled_days: scheduledDays,
    learning_steps: Math.max(0, Math.trunc(Number(fsrsCard.learning_steps) || 0)),
    reps: Math.max(0, Math.trunc(Number(fsrsCard.reps) || 0)),
    lapses: Math.max(0, Math.trunc(Number(fsrsCard.lapses) || 0)),
    state: Number.isInteger(fsrsCard.state) ? fsrsCard.state : State.New,
    last_review: lastReviewObj ? lastReviewObj.toISOString() : null,
    lastReviewedAt: lastReviewObj ? lastReviewObj.toISOString() : null,
    lastRating: SRS_RATINGS.includes(meta.lastRating) ? meta.lastRating : null,
    correctCount: Math.max(0, Math.trunc(Number(meta.correctCount) || 0)),
    wrongCount: Math.max(0, Math.trunc(Number(meta.wrongCount) || 0)),
    avgResponseMs:
      Number.isFinite(Number(meta.avgResponseMs)) && Number(meta.avgResponseMs) > 0
        ? Math.round(Number(meta.avgResponseMs))
        : null,
    suspended: Boolean(meta.suspended),
  };
}

function toFsrsCard(appCard, now = new Date()) {
  const nowDate = toDateInstance(now);
  if (!appCard || typeof appCard !== 'object') return createEmptyCard(nowDate);
  const migrated = migrateLegacySrsCard(appCard, nowDate);
  if (!migrated) return createEmptyCard(nowDate);

  const card = {
    due: toDateInstance(migrated.due),
    stability: Number(migrated.stability) || 0,
    difficulty: Number(migrated.difficulty) || 0,
    scheduled_days: Number(migrated.scheduled_days) || 0,
    learning_steps: Number(migrated.learning_steps) || 0,
    reps: Number(migrated.reps) || 0,
    lapses: Number(migrated.lapses) || 0,
    state: Number.isInteger(migrated.state) ? migrated.state : State.New,
  };
  if (migrated.last_review) {
    card.last_review = toDateInstance(migrated.last_review);
  }
  return card;
}

export function createSrsCard(questionId, now = new Date()) {
  const nowDate = toDateInstance(now);
  const empty = createEmptyCard(nowDate);
  return serializeFsrsCard(empty, {
    questionId,
    dueDate: toLocalDateKey(nowDate),
    lastRating: null,
    correctCount: 0,
    wrongCount: 0,
    avgResponseMs: null,
    suspended: false,
  });
}

export function migrateLegacySrsCard(raw, now = new Date()) {
  if (!raw || typeof raw !== 'object') return null;
  const qid = typeof raw.questionId === 'string' && raw.questionId.trim() ? raw.questionId.trim() : '';
  if (!qid) return null;

  const nowDate = toDateInstance(now);

  // Already FSRS-6
  if (
    raw.algorithm === FSRS_ALGORITHM &&
    Number.isFinite(Number(raw.stability)) &&
    Number.isFinite(Number(raw.difficulty)) &&
    typeof raw.due === 'string' &&
    !Number.isNaN(new Date(raw.due).getTime())
  ) {
    const dueDate =
      typeof raw.dueDate === 'string' && isValidDateKey(raw.dueDate)
        ? raw.dueDate.trim()
        : toLocalDateKey(raw.due);
    return serializeFsrsCard(
      {
        due: raw.due,
        stability: Number(raw.stability),
        difficulty: Number(raw.difficulty),
        scheduled_days: Number(raw.scheduled_days) || 0,
        learning_steps: Number(raw.learning_steps) || 0,
        reps: Number(raw.reps) || 0,
        lapses: Number(raw.lapses) || 0,
        state: Number.isInteger(raw.state) ? raw.state : State.New,
        last_review: raw.last_review || raw.lastReviewedAt || null,
      },
      {
        questionId: qid,
        dueDate,
        lastRating: raw.lastRating,
        correctCount: raw.correctCount,
        wrongCount: raw.wrongCount,
        avgResponseMs: raw.avgResponseMs,
        suspended: raw.suspended,
      }
    );
  }

  // Legacy Phase-2 box-based card migration -> FSRS-6
  if (typeof raw.dueDate !== 'string' || !isValidDateKey(raw.dueDate.trim())) {
    return null;
  }
  const dueDate = raw.dueDate.trim();
  const intervalDays = Math.max(0, Math.trunc(Number(raw.intervalDays) || 0));
  const box = Math.max(0, Math.min(5, Math.trunc(Number(raw.box) || 0)));
  const dueObj = toDateInstance(dueDate);
  const lastReview =
    typeof raw.lastReviewedAt === 'string' && !Number.isNaN(new Date(raw.lastReviewedAt).getTime())
      ? new Date(raw.lastReviewedAt)
      : box > 0
        ? new Date(dueObj.getTime() - intervalDays * 86400000)
        : null;

  const isReviewed = box > 0 || intervalDays > 0;
  return serializeFsrsCard(
    {
      due: dueObj,
      stability: isReviewed ? Math.max(0.5, intervalDays || 1) : 0,
      difficulty: isReviewed ? 5.0 : 0,
      scheduled_days: intervalDays,
      learning_steps: 0,
      reps: Math.max(0, Math.trunc(Number(raw.correctCount) || 0)) + Math.max(0, Math.trunc(Number(raw.wrongCount) || 0)),
      lapses: Math.max(0, Math.trunc(Number(raw.wrongCount) || 0)),
      state: isReviewed ? State.Review : State.New,
      last_review: lastReview,
    },
    {
      questionId: qid,
      dueDate,
      lastRating: raw.lastRating,
      correctCount: raw.correctCount,
      wrongCount: raw.wrongCount,
      avgResponseMs: null,
      suspended: raw.suspended,
    }
  );
}

/**
 * @param {{ isCorrect?: boolean, responseMs?: number | null, questionType?: string }} [opts]
 */
export function inferRatingFromAttempt({ isCorrect = false, responseMs = null, questionType = 'mcq' } = {}) {
  if (!isCorrect) return 'again';
  const ms = Number(responseMs);
  if (!Number.isFinite(ms) || ms <= 0) return 'good';

  if (questionType === 'truefalse') {
    if (ms <= 22000) return 'easy';
    if (ms <= 60000) return 'good';
    return 'hard';
  }

  // MCQ thresholds
  if (ms <= 8000) return 'easy';
  if (ms <= 25000) return 'good';
  return 'hard';
}

export function previewRatingIntervals(
  card,
  now = new Date(),
  desiredRetention = DEFAULT_DESIRED_RETENTION
) {
  const nowDate = toDateInstance(now);
  const scheduler = getScheduler(desiredRetention);
  const baseCard = toFsrsCard(card, nowDate);
  const preview = scheduler.repeat(baseCard, nowDate);

  const out = {};
  for (const key of SRS_RATINGS) {
    const log = preview[RATING_MAP[key]];
    const nextCard = log?.card;
    if (!nextCard) {
      out[key] = 0;
      continue;
    }
    const sched = Math.max(0, Math.round(Number(nextCard.scheduled_days) || 0));
    out[key] = sched;
  }
  return out;
}

export function rateSrsCard(
  card,
  rating,
  now = new Date(),
  { desiredRetention = DEFAULT_DESIRED_RETENTION, responseMs = null } = {}
) {
  const safeRating = SRS_RATINGS.includes(rating) ? rating : 'good';
  const nowDate = toDateInstance(now);
  const scheduler = getScheduler(desiredRetention);
  const baseApp =
    card && card.questionId
      ? migrateLegacySrsCard(card, nowDate) || createSrsCard(card.questionId, nowDate)
      : createSrsCard(card?.questionId || '', nowDate);

  const nextFsrsCard = scheduler.next(toFsrsCard(baseApp, nowDate), nowDate, RATING_MAP[safeRating]).card;
  const isSameDay = toLocalDateKey(nextFsrsCard.due) === toLocalDateKey(nowDate);
  const dueDate = safeRating === 'again' && isSameDay ? toLocalDateKey(nowDate) : toLocalDateKey(nextFsrsCard.due);

  const ms = Number(responseMs);
  let avgResponseMs = baseApp.avgResponseMs;
  if (Number.isFinite(ms) && ms > 0 && ms < 300000) {
    avgResponseMs = avgResponseMs ? Math.round(avgResponseMs * 0.65 + ms * 0.35) : Math.round(ms);
  }

  return serializeFsrsCard(nextFsrsCard, {
    questionId: baseApp.questionId,
    dueDate,
    lastRating: safeRating,
    correctCount: safeRating === 'again' ? baseApp.correctCount : baseApp.correctCount + 1,
    wrongCount: safeRating === 'again' ? baseApp.wrongCount + 1 : baseApp.wrongCount,
    avgResponseMs,
    suspended: false,
  });
}

export function getCardRetrievability(
  card,
  now = new Date(),
  desiredRetention = DEFAULT_DESIRED_RETENTION
) {
  if (!card || typeof card !== 'object') return 0;
  const fsrsCard = toFsrsCard(card, now);
  if (fsrsCard.state === State.New || !fsrsCard.stability || fsrsCard.stability <= 0 || !fsrsCard.last_review) {
    return 0;
  }
  const nowDate = toDateInstance(now);
  const scheduler = getScheduler(desiredRetention);
  const val = scheduler.retrievability(fsrsCard, nowDate, false);
  const num = Number(val);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(1, num));
}

export function buildForgettingCurvePoints(
  stability,
  days = 30,
  desiredRetention = DEFAULT_DESIRED_RETENTION
) {
  const safeS = Math.max(0.2, Number(stability) || 1);
  const safeDays = Math.max(1, Math.min(120, Math.trunc(Number(days) || 30)));
  const scheduler = getScheduler(desiredRetention);
  const anchor = new Date(2027, 0, 1, 12, 0, 0, 0);
  const syntheticCard = {
    due: anchor,
    stability: safeS,
    difficulty: 5,
    scheduled_days: Math.round(safeS),
    learning_steps: 0,
    reps: 1,
    lapses: 0,
    state: State.Review,
    last_review: anchor,
  };

  const points = [];
  for (let day = 0; day <= safeDays; day += 1) {
    const t = new Date(anchor.getTime() + day * 86400000);
    const r = day === 0 ? 1 : Number(scheduler.retrievability(syntheticCard, t, false));
    points.push({
      day,
      retention: Number.isFinite(r) ? Math.max(0, Math.min(1, r)) : 0,
    });
  }
  return points;
}

export function recordSrsOutcome(
  cardsMap,
  questionId,
  isCorrect,
  now = new Date(),
  {
    responseMs = null,
    questionType = 'mcq',
    desiredRetention = DEFAULT_DESIRED_RETENTION,
  } = {}
) {
  const next = cardsMap && typeof cardsMap === 'object' ? { ...cardsMap } : {};
  const id = String(questionId || '').trim();
  if (!id) return { cards: next, changed: false, inferredRating: null };

  const existing = next[id] || null;
  const inferredRating = inferRatingFromAttempt({ isCorrect, responseMs, questionType });

  if (!isCorrect) {
    const base = existing || createSrsCard(id, now);
    next[id] = rateSrsCard(base, 'again', now, { desiredRetention, responseMs });
    return { cards: next, changed: true, inferredRating: 'again' };
  }

  if (existing && !existing.suspended) {
    next[id] = rateSrsCard(existing, inferredRating, now, { desiredRetention, responseMs });
    return { cards: next, changed: true, inferredRating };
  }

  return { cards: next, changed: false, inferredRating };
}

export function migrateWrongIdsToSrs(existingCards = {}, wrongIds = [], now = new Date()) {
  const next = existingCards && typeof existingCards === 'object' ? { ...existingCards } : {};
  let addedCount = 0;

  if (!Array.isArray(wrongIds)) return { cards: next, addedCount };

  for (const rawId of wrongIds) {
    if (typeof rawId !== 'string' || !rawId.trim()) continue;
    const id = rawId.trim();
    if (next[id]) continue;
    const card = createSrsCard(id, now);
    card.wrongCount = 1;
    card.lapses = 1;
    next[id] = card;
    addedCount += 1;
  }

  return { cards: next, addedCount };
}

export function rescheduleSrsCard(card, daysFromToday, now = new Date()) {
  if (!card || !card.questionId) return card;
  const nowDate = toDateInstance(now);
  const base = migrateLegacySrsCard(card, nowDate) || createSrsCard(card.questionId, nowDate);
  const intervalDays = Math.max(0, Math.trunc(Number(daysFromToday) || 0));
  const dueDate = addDaysToDateKey(toLocalDateKey(nowDate), intervalDays);
  const dueObj = toDateInstance(dueDate);

  return {
    ...base,
    scheduled_days: intervalDays,
    due: dueObj.toISOString(),
    dueDate,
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

function toValidIdSet(validQuestionIds) {
  if (validQuestionIds instanceof Set) return validQuestionIds;
  if (validQuestionIds instanceof Map) return new Set(validQuestionIds.keys());
  return new Set(validQuestionIds || []);
}

export function getDueSrsCards(
  cardsMap,
  validQuestionIds,
  now = new Date(),
  desiredRetention = DEFAULT_DESIRED_RETENTION
) {
  if (!cardsMap || typeof cardsMap !== 'object') return [];
  const validSet = toValidIdSet(validQuestionIds);
  const todayKey = toLocalDateKey(now);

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
      const rA = getCardRetrievability(a, now, desiredRetention);
      const rB = getCardRetrievability(b, now, desiredRetention);
      if (a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
      if (rA !== rB) return rA - rB;
      return (b.lapses || 0) - (a.lapses || 0);
    });
}

export function getUpcomingSrsCards(cardsMap, validQuestionIds, now = new Date()) {
  if (!cardsMap || typeof cardsMap !== 'object') return [];
  const validSet = toValidIdSet(validQuestionIds);
  const todayKey = toLocalDateKey(now);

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

export function explainSrsCard(
  card,
  now = new Date(),
  desiredRetention = DEFAULT_DESIRED_RETENTION
) {
  if (!card || typeof card !== 'object') return '';
  if (card.suspended) return 'Đang tạm ẩn khỏi lịch ôn';

  const todayKey = toLocalDateKey(now);
  const delta = diffDays(todayKey, card.dueDate);
  const r = getCardRetrievability(card, now, desiredRetention);
  const retSuffix = r > 0 ? ` · Nhớ ~${Math.round(r * 100)}%` : '';

  if (delta < 0) return `Quá hạn ${Math.abs(delta)} ngày${retSuffix}`;
  if (delta === 0) {
    return r > 0 ? `Đến hạn hôm nay${retSuffix}` : 'Đến hạn hôm nay · câu mới/vừa sai';
  }
  if (delta === 1) return `Hẹn ôn ngày mai${retSuffix}`;

  const m = DATE_KEY_RE.exec(toLocalDateKey(card.dueDate));
  const label = m ? `${m[3]}/${m[2]}` : card.dueDate;
  return `Còn ${delta} ngày (${label})${retSuffix}`;
}
