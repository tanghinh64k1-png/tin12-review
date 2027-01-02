import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FSRS_ALGORITHM,
  toLocalDateKey,
  addDaysToDateKey,
  diffDays,
  createSrsCard,
  migrateLegacySrsCard,
  inferRatingFromAttempt,
  previewRatingIntervals,
  rateSrsCard,
  recordSrsOutcome,
  migrateWrongIdsToSrs,
  rescheduleSrsCard,
  setSrsCardSuspended,
  getCardRetrievability,
  buildForgettingCurvePoints,
  getDueSrsCards,
  getUpcomingSrsCards,
  explainSrsCard,
} from '../src/js/srs.js';

function createMemoryStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => {
      store.set(k, String(v));
    },
    removeItem: (k) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
  };
}

globalThis.localStorage = createMemoryStorage();
const { getSrsCards, saveSrsCards, getPrefs, savePrefs, exportAllData, importAllData, setWrongIds } =
  await import('../src/js/storage.js');

test('FSRS-6 date helpers handle year boundary, leap year, and local midnight safely', () => {
  assert.equal(addDaysToDateKey('2026-12-31', 1), '2027-01-01');
  assert.equal(addDaysToDateKey('2028-02-28', 1), '2028-02-29');
  assert.equal(addDaysToDateKey('2028-02-29', 1), '2028-03-01');
  assert.equal(diffDays('2026-12-31', '2027-01-03'), 3);

  const lateNight = new Date(2027, 0, 2, 23, 59, 59);
  const earlyMorning = new Date(2027, 0, 3, 0, 0, 1);
  assert.equal(toLocalDateKey(lateNight), '2027-01-02');
  assert.equal(toLocalDateKey(earlyMorning), '2027-01-03');
  assert.equal(diffDays(toLocalDateKey(lateNight), toLocalDateKey(earlyMorning)), 1);
});

test('inferRatingFromAttempt derives rating from accuracy and response time', () => {
  assert.equal(inferRatingFromAttempt({ isCorrect: false, responseMs: 1000, questionType: 'mcq' }), 'again');
  assert.equal(inferRatingFromAttempt({ isCorrect: true, responseMs: 4500, questionType: 'mcq' }), 'easy');
  assert.equal(inferRatingFromAttempt({ isCorrect: true, responseMs: 15000, questionType: 'mcq' }), 'good');
  assert.equal(inferRatingFromAttempt({ isCorrect: true, responseMs: 32000, questionType: 'mcq' }), 'hard');
  assert.equal(inferRatingFromAttempt({ isCorrect: true, responseMs: null, questionType: 'mcq' }), 'good');

  assert.equal(inferRatingFromAttempt({ isCorrect: true, responseMs: 18000, questionType: 'truefalse' }), 'easy');
  assert.equal(inferRatingFromAttempt({ isCorrect: true, responseMs: 45000, questionType: 'truefalse' }), 'good');
  assert.equal(inferRatingFromAttempt({ isCorrect: true, responseMs: 75000, questionType: 'truefalse' }), 'hard');
});

test('FSRS-6 rateSrsCard updates stability, difficulty, lapses, and responds to desiredRetention', () => {
  const now = new Date(2027, 0, 2, 9, 0, 0);
  const base = createSrsCard('q1', now);
  assert.equal(base.algorithm, FSRS_ALGORITHM);

  const easyCard = rateSrsCard(base, 'easy', now, { desiredRetention: 0.9, responseMs: 4000 });
  assert.ok(easyCard.stability > 0);
  assert.ok(easyCard.difficulty >= 1 && easyCard.difficulty <= 10);
  assert.equal(easyCard.reps, 1);
  assert.equal(easyCard.lapses, 0);
  assert.equal(easyCard.avgResponseMs, 4000);

  const previewLowR = previewRatingIntervals(easyCard, new Date(now.getTime() + easyCard.scheduled_days * 86400000), 0.8);
  const previewHighR = previewRatingIntervals(easyCard, new Date(now.getTime() + easyCard.scheduled_days * 86400000), 0.95);
  assert.ok(previewLowR.good > previewHighR.good, 'lower desiredRetention should schedule longer interval');

  const lapsed = rateSrsCard(easyCard, 'again', new Date(now.getTime() + 5 * 86400000));
  assert.equal(lapsed.lapses, 1);
  assert.equal(lapsed.wrongCount, 1);
});

test('getCardRetrievability and buildForgettingCurvePoints decrease monotonically over time', () => {
  const now = new Date(2027, 0, 2, 12, 0, 0);
  const card = rateSrsCard(createSrsCard('q-ret', now), 'easy', now);

  const r1 = getCardRetrievability(card, new Date(now.getTime() + 1 * 86400000));
  const r10 = getCardRetrievability(card, new Date(now.getTime() + 10 * 86400000));
  assert.ok(r1 > 0.9 && r1 <= 1);
  assert.ok(r10 < r1 && r10 > 0);

  const pts = buildForgettingCurvePoints(card.stability, 30);
  assert.equal(pts.length, 31);
  assert.equal(pts[0].retention, 1);
  assert.ok(pts[30].retention < pts[1].retention);
});

test('migrateLegacySrsCard upgrades Phase-2 box cards to FSRS-6 cleanly', () => {
  const legacy = {
    questionId: 'leg-1',
    box: 2,
    intervalDays: 3,
    dueDate: '2027-01-05',
    correctCount: 2,
    wrongCount: 1,
    suspended: false,
  };
  const upgraded = migrateLegacySrsCard(legacy);
  assert.equal(upgraded.algorithm, FSRS_ALGORITHM);
  assert.equal(upgraded.dueDate, '2027-01-05');
  assert.equal(upgraded.stability, 3);
  assert.equal(upgraded.difficulty, 5);
  assert.equal(upgraded.lapses, 1);
});

test('recordSrsOutcome only creates new cards on wrong answers and advances existing ones', () => {
  const today = new Date(2027, 0, 2, 10, 0, 0);
  const resRightNew = recordSrsOutcome({}, 'known-q', true, today, { responseMs: 3000 });
  assert.equal(resRightNew.changed, false);
  assert.equal(resRightNew.cards['known-q'], undefined);

  const resWrong = recordSrsOutcome({}, 'miss-q', false, today, { responseMs: 6000 });
  assert.equal(resWrong.changed, true);
  assert.equal(resWrong.inferredRating, 'again');
  assert.equal(resWrong.cards['miss-q'].dueDate, '2027-01-02');

  const resRightExisting = recordSrsOutcome(resWrong.cards, 'miss-q', true, today, { responseMs: 5000 });
  assert.equal(resRightExisting.changed, true);
  assert.equal(resRightExisting.inferredRating, 'easy');
});

test('migrateWrongIdsToSrs is idempotent and preserves existing FSRS-6 cards', () => {
  const today = new Date(2027, 0, 2, 10, 0, 0);
  const existing = {
    'q-old': rateSrsCard(createSrsCard('q-old', today), 'easy', today),
  };
  const m1 = migrateWrongIdsToSrs(existing, ['q-old', 'q-new'], today);
  assert.equal(m1.addedCount, 1);
  assert.equal(m1.cards['q-old'].reps, 1);
  assert.equal(m1.cards['q-new'].dueDate, '2027-01-02');

  const m2 = migrateWrongIdsToSrs(m1.cards, ['q-old', 'q-new'], today);
  assert.equal(m2.addedCount, 0);
});

test('getDueSrsCards sorts overdue first, excludes suspended, and explainSrsCard reads clearly', () => {
  const today = new Date(2027, 0, 5, 12, 0, 0);
  const cards = {
    dueToday: createSrsCard('dueToday', new Date(2027, 0, 5, 8, 0, 0)),
    overdue: createSrsCard('overdue', new Date(2027, 0, 2, 8, 0, 0)),
    suspended: setSrsCardSuspended(createSrsCard('suspended', new Date(2027, 0, 1, 8, 0, 0)), true),
    future: rescheduleSrsCard(createSrsCard('future', today), 3, today),
  };
  const validIds = new Set(Object.keys(cards));
  const due = getDueSrsCards(cards, validIds, today);
  const upcoming = getUpcomingSrsCards(cards, validIds, today);

  assert.deepEqual(due.map((c) => c.questionId), ['overdue', 'dueToday']);
  assert.deepEqual(upcoming.map((c) => c.questionId), ['future']);

  assert.match(explainSrsCard(cards.overdue, today), /Quá hạn 3 ngày/);
  assert.match(explainSrsCard(cards.dueToday, today), /Đến hạn hôm nay/);
  assert.match(explainSrsCard(cards.suspended, today), /tạm ẩn/);
  assert.match(explainSrsCard(cards.future, today), /Còn 3 ngày/);
});

test('storage supports v2 schemaVersion, legacy v1 backup, retention clamping, and atomic rejection', () => {
  localStorage.clear();
  savePrefs({ ...getPrefs(), desiredRetention: 0.99 });
  assert.equal(getPrefs().desiredRetention, 0.97);

  setWrongIds(['w1']);
  const card = rateSrsCard(createSrsCard('w1', new Date(2027, 0, 2, 9, 0, 0)), 'easy', new Date(2027, 0, 2, 9, 0, 0));
  saveSrsCards({ w1: card });

  const backup = exportAllData();
  assert.equal(backup.version, 2);
  assert.equal(backup.schemaVersion, 2);
  assert.equal(backup.srsCards.w1.algorithm, FSRS_ALGORITHM);

  // Legacy v1 backup with old box card still imports cleanly
  const legacyRes = importAllData({
    version: 1,
    wrongIds: ['legacy-1'],
    srsCards: {
      'legacy-1': { questionId: 'legacy-1', box: 1, intervalDays: 1, dueDate: '2027-01-03' },
    },
  });
  assert.equal(legacyRes.ok, true);
  assert.equal(getSrsCards()['legacy-1'].algorithm, FSRS_ALGORITHM);

  // Invalid srsCards fails atomically without overwriting existing state
  const badRes = importAllData({
    version: 2,
    wrongIds: ['should-not-write'],
    srsCards: { bad: { dueDate: 'not-a-date' } },
  });
  assert.equal(badRes.ok, false);
  assert.equal(getSrsCards()['legacy-1'].dueDate, '2027-01-03');
});
