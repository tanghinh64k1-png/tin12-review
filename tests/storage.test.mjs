import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_BULK_QUESTIONS } from '../src/js/security.js';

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

const {
  addTask,
  getTasks,
  setWrongIds,
  getWrongIds,
  addCustomQuestion,
  getCustomQuestions,
  importCustomQuestions,
  exportAllData,
  importAllData,
} = await import('../src/js/storage.js');

const validMcq = (id = 'q-1') => ({
  id,
  subjectId: 'tin-hoc',
  lessonId: 'bai-1',
  lessonCode: 'Bài 1',
  lessonTitle: 'AI cơ bản',
  type: 'mcq',
  level: 'B',
  question: 'AI là viết tắt của cụm từ nào?',
  options: [
    { key: 'A', text: 'Artificial Intelligence', images: [] },
    { key: 'B', text: 'Auto Input', images: [] },
    { key: 'C', text: 'Advanced Index', images: [] },
    { key: 'D', text: 'Analog Interface', images: [] },
  ],
  answer: 'A',
  tableHtml: '<script>alert(1)</script>',
  images: ['javascript:alert(1)', './images/questions/image1.png'],
});

test('exportAllData / importAllData round-trip works and strips untrusted fields', () => {
  localStorage.clear();
  setWrongIds(['tin-1', 'tin-2']);
  addTask({ title: 'Ôn Tin học', subjectId: 'tin-hoc', recurring: true, daysOfWeek: [1, 3] });
  addCustomQuestion(validMcq('custom-1'));

  const backup = exportAllData();
  assert.equal(backup.version, 2);
  assert.equal(backup.schemaVersion, 2);
  assert.equal(backup.customQuestions[0].tableHtml, null);
  assert.deepEqual(backup.customQuestions[0].images, ['./images/questions/image1.png']);

  localStorage.clear();
  const res = importAllData(backup);
  assert.equal(res.ok, true);
  assert.equal(res.counts.wrongIds, 2);
  assert.equal(res.counts.tasks, 1);
  assert.equal(res.counts.customQuestions, 1);
});

test('importAllData supports legacy backup without version field', () => {
  localStorage.clear();
  const res = importAllData({
    wrongIds: ['old-1'],
    tasks: [{ title: 'Việc cũ', date: '2027-01-02' }],
  });
  assert.equal(res.ok, true);
  assert.deepEqual(getWrongIds(), ['old-1']);
  assert.equal(getTasks().length, 1);
});

test('importAllData rejects unsupported version without overwriting existing data', () => {
  localStorage.clear();
  setWrongIds(['keep-me']);
  const res = importAllData({ version: 99, wrongIds: ['overwrite'] });
  assert.equal(res.ok, false);
  assert.deepEqual(getWrongIds(), ['keep-me']);
});

test('importAllData validates atomically and does not overwrite on invalid tasks or lessonStats', () => {
  localStorage.clear();
  setWrongIds(['safe-1']);
  addTask({ title: 'Nhiệm vụ gốc', date: '2027-01-02' });

  const badTasks = importAllData({
    version: 1,
    wrongIds: ['should-not-commit'],
    tasks: [{ title: '   ' }],
  });
  assert.equal(badTasks.ok, false);
  assert.deepEqual(getWrongIds(), ['safe-1']);
  assert.equal(getTasks()[0].title, 'Nhiệm vụ gốc');

  const badStats = importAllData({
    version: 1,
    wrongIds: ['should-not-commit'],
    lessonStats: { 'bai-1': 'not-an-object' },
  });
  assert.equal(badStats.ok, false);
  assert.deepEqual(getWrongIds(), ['safe-1']);
});

test('importCustomQuestions skips invalid entries and enforces MAX_BULK_QUESTIONS', () => {
  localStorage.clear();
  const res = importCustomQuestions([
    validMcq('ok-1'),
    { id: 'bad-1', type: 'mcq', question: 'Thiếu phương án' },
    { id: 'bad-2', type: 'invalid', question: 'Sai loại câu' },
  ]);
  assert.equal(res.ok, true);
  assert.equal(res.added, 1);
  assert.equal(res.skipped, 2);
  assert.equal(getCustomQuestions().length, 1);

  const tooMany = Array.from({ length: MAX_BULK_QUESTIONS + 1 }, (_, i) => validMcq(`m-${i}`));
  const rejected = importCustomQuestions(tooMany);
  assert.equal(rejected.ok, false);
  assert.equal(getCustomQuestions().length, 1);
});
