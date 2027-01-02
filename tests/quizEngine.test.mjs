import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TF_POINT_TABLE,
  getFilteredQuestions,
  createQuizSession,
  evaluateQuestion,
  gradeSession,
  formatDuration,
} from '../src/js/quizEngine.js';

const sampleQuestions = [
  {
    id: 'm1',
    subjectId: 'tin-hoc',
    lessonId: 'bai-1',
    lessonCode: 'Bài 1',
    lessonTitle: 'AI',
    type: 'mcq',
    level: 'B',
    question: 'MCQ 1',
    options: [
      { key: 'A', text: '1' },
      { key: 'B', text: '2' },
      { key: 'C', text: '3' },
      { key: 'D', text: '4' },
    ],
    answer: 'A',
  },
  {
    id: 'm2',
    subjectId: 'tin-hoc',
    lessonId: 'bai-1',
    lessonCode: 'Bài 1',
    lessonTitle: 'AI',
    type: 'mcq',
    level: 'H',
    question: 'MCQ 2',
    options: [
      { key: 'A', text: '1' },
      { key: 'B', text: '2' },
      { key: 'C', text: '3' },
      { key: 'D', text: '4' },
    ],
    answer: 'B',
  },
  {
    id: 'tf1',
    subjectId: 'tin-hoc',
    lessonId: 'bai-2',
    lessonCode: 'Bài 2',
    lessonTitle: 'AI 2',
    type: 'truefalse',
    level: 'Mixed',
    question: 'TF 1',
    statements: [
      { key: 'a', text: 'a', answer: true, level: 'B' },
      { key: 'b', text: 'b', answer: false, level: 'H' },
      { key: 'c', text: 'c', answer: true, level: 'H' },
      { key: 'd', text: 'd', answer: false, level: 'V' },
    ],
  },
];

test('THPT 2025 True/False scoring table matches exact spec', () => {
  assert.deepEqual(TF_POINT_TABLE, { 0: 0, 1: 0.1, 2: 0.25, 3: 0.5, 4: 1.0 });
  const item = sampleQuestions[2];

  assert.equal(evaluateQuestion(item, { a: false, b: true, c: false, d: true }).earnedPoints, 0);
  assert.equal(evaluateQuestion(item, { a: true, b: true, c: false, d: true }).earnedPoints, 0.1);
  assert.equal(evaluateQuestion(item, { a: true, b: false, c: false, d: true }).earnedPoints, 0.25);
  assert.equal(evaluateQuestion(item, { a: true, b: false, c: true, d: true }).earnedPoints, 0.5);
  assert.equal(evaluateQuestion(item, { a: true, b: false, c: true, d: false }).earnedPoints, 1.0);
});

test('getFilteredQuestions filters by subject, lesson, type, and level', () => {
  assert.equal(getFilteredQuestions(sampleQuestions, { type: 'mcq' }).length, 2);
  assert.equal(getFilteredQuestions(sampleQuestions, { level: 'B' }).length, 2); // m1 + tf1 (has B statement)
  assert.equal(getFilteredQuestions(sampleQuestions, { lessonIds: ['bai-2'] }).length, 1);
});

test('createQuizSession puts MCQ before True/False in exam mode and enforces min 120s timer', () => {
  const session = createQuizSession([...sampleQuestions].reverse(), {
    mode: 'exam',
    shuffleQuestions: false,
    shuffleOptions: false,
  });
  assert.equal(session.items[0].type, 'mcq');
  assert.equal(session.items[1].type, 'mcq');
  assert.equal(session.items[2].type, 'truefalse');
  // 2*45 + 1*90 = 180s
  assert.equal(session.durationSeconds, 180);

  const tiny = createQuizSession([sampleQuestions[0]], { mode: 'exam', shuffleOptions: false });
  assert.equal(tiny.durationSeconds, 120);
});

test('gradeSession computes mixed vs MCQ-only weights accurately', () => {
  const mixed = createQuizSession(sampleQuestions, {
    mode: 'exam',
    shuffleQuestions: false,
    shuffleOptions: false,
  });
  mixed.answers = {
    m1: 'A', // 0.25
    m2: 'A', // 0
    tf1: { a: true, b: false, c: true, d: true }, // 3/4 = 0.5
  };
  const rMixed = gradeSession(mixed);
  // max = 0.25 + 0.25 + 1.0 = 1.5, earned = 0.75 => 50% => 5.0
  assert.equal(rMixed.rawMax, 1.5);
  assert.equal(rMixed.rawEarned, 0.75);
  assert.equal(rMixed.score10, 5);
  assert.equal(rMixed.accuracy, 50);

  const mcqOnly = createQuizSession([sampleQuestions[0], sampleQuestions[1]], {
    mode: 'practice',
    shuffleQuestions: false,
    shuffleOptions: false,
  });
  mcqOnly.answers = { m1: 'A', m2: 'B' };
  const rMcq = gradeSession(mcqOnly);
  assert.equal(rMcq.rawMax, 2);
  assert.equal(rMcq.score10, 10);
});

test('formatDuration formats MM:SS cleanly', () => {
  assert.equal(formatDuration(0), '00:00');
  assert.equal(formatDuration(65), '01:05');
  assert.equal(formatDuration(180), '03:00');
});
