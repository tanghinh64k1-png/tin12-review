import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SRS_INTERVALS,
  toLocalDateKey,
  addDaysToDateKey,
  diffDays,
  createSrsCard,
  previewRatingIntervals,
  rateSrsCard,
  recordSrsOutcome,
  migrateWrongIdsToSrs,
  rescheduleSrsCard,
  setSrsCardSuspended,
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
const { getSrsCards, saveSrsCards, exportAllData, importAllData, setWrongIds } = await import(
  '../src/js/storage.js'
);

test('SRS date helpers handle year boundary, leap year, and local midnight safely', () => {
  assert.deepEqual(SRS_INTERVALS, [0, 1, 3, 7, 14, 30]);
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

test('rateSrsCard advances and resets boxes cleanly and caps at 30 days', () => {
  const today = new Date(2027, 0, 2);
  let card = createSrsCard('q1', today);
  assert.deepEqual(previewRatingIntervals(card), { again: 0, hard: 1, good: 1, easy: 3 });

  card = rateSrsCard(card, 'good', today);
  assert.equal(card.box, 1);
  assert.equal(card.intervalDays, 1);
  assert.equal(card.dueDate, '2027-01-03');
  assert.equal(card.correctCount, 1);

  card = rateSrsCard(card, 'easy', today);
  assert.equal(card.box, 3);
  assert.equal(card.intervalDays, 7);
  assert.equal(card.dueDate, '2027-01-09');

  card = rateSrsCard(card, 'easy', today);
  assert.equal(card.box, 5);
  assert.equal(card.intervalDays, 30);

  card = rateSrsCard(card, 'hard', today);
  assert.equal(card.box, 5);
  assert.equal(card.intervalDays, 1);

  card = rateSrsCard(card, 'again', today);
  assert.equal(card.box, 0);
  assert.equal(card.intervalDays, 0);
  assert.equal(card.dueDate, '2027-01-02');
  assert.equal(card.wrongCount, 1);
});

test('recordSrsOutcome only creates new cards on wrong answers and advances existing ones', () => {
  const today = new Date(2027, 0, 2);
  const resRightNew = recordSrsOutcome({}, 'known-q', true, today);
  assert.equal(resRightNew.changed, false);
  assert.equal(resRightNew.cards['known-q'], undefined);

  const resWrong = recordSrsOutcome({}, 'miss-q', false, today);
  assert.equal(resWrong.changed, true);
  assert.equal(resWrong.cards['miss-q'].box, 0);
  assert.equal(resWrong.cards['miss-q'].dueDate, '2027-01-02');

  const resRightExisting = recordSrsOutcome(resWrong.cards, 'miss-q', true, today);
  assert.equal(resRightExisting.changed, true);
  assert.equal(resRightExisting.cards['miss-q'].box, 1);
  assert.equal(resRightExisting.cards['miss-q'].dueDate, '2027-01-03');
});

test('migrateWrongIdsToSrs is idempotent and does not overwrite existing progress', () => {
  const today = new Date(2027, 0, 2);
  const existing = {
    'q-old': rateSrsCard(createSrsCard('q-old', today), 'easy', today),
  };
  const m1 = migrateWrongIdsToSrs(existing, ['q-old', 'q-new'], today);
  assert.equal(m1.addedCount, 1);
  assert.equal(m1.cards['q-old'].box, 2);
  assert.equal(m1.cards['q-new'].dueDate, '2027-01-02');

  const m2 = migrateWrongIdsToSrs(m1.cards, ['q-old', 'q-new'], today);
  assert.equal(m2.addedCount, 0);
});

test('getDueSrsCards sorts overdue first, excludes suspended, and explainSrsCard reads clearly', () => {
  const today = new Date(2027, 0, 5);
  const cards = {
    dueToday: { ...createSrsCard('dueToday', '2027-01-05'), box: 1 },
    overdue: { ...createSrsCard('overdue', '2027-01-02'), box: 0 },
    suspended: setSrsCardSuspended(createSrsCard('suspended', '2027-01-01'), true),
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

test('storage exportAllData / importAllData handles srsCards atomically and keeps legacy compatibility', () => {
  localStorage.clear();
  setWrongIds(['w1']);
  const card = rateSrsCard(createSrsCard('w1', '2027-01-02'), 'good', '2027-01-02');
  saveSrsCards({ w1: card });

  const backup = exportAllData();
  assert.equal(backup.srsCards.w1.dueDate, '2027-01-03');

  // Legacy backup without srsCards still succeeds
  const legacyRes = importAllData({ version: 1, wrongIds: ['legacy-1'] });
  assert.equal(legacyRes.ok, true);

  // Invalid srsCards fails atomically without overwriting existing srsCards
  const badRes = importAllData({
    version: 1,
    wrongIds: ['should-not-write'],
    srsCards: { bad: { dueDate: 'not-a-date' } },
  });
  assert.equal(badRes.ok, false);
  assert.equal(getSrsCards().w1.dueDate, '2027-01-03');

  // Valid round-trip restores srsCards cleanly
  localStorage.clear();
  const okRes = importAllData(backup);
  assert.equal(okRes.ok, true);
  assert.equal(okRes.counts.srsCards, 1);
  assert.equal(getSrsCards().w1.box, 1);
});
