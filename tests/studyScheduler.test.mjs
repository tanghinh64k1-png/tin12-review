import test from 'node:test';
import assert from 'node:assert/strict';
import {
  estimateSecondsPerQuestion,
  findFreeStudySlots,
  buildDailyStudyPlan,
} from '../src/js/studyScheduler.js';
import { createSrsCard } from '../src/js/srs.js';

const subjects = [
  { id: 'tin-hoc', name: 'Tin học', shortName: 'Tin học' },
  { id: 'toan', name: 'Toán học', shortName: 'Toán' },
  { id: 'ngu-van', name: 'Ngữ văn', shortName: 'Văn' },
];

function makeQuestions() {
  const qs = [];
  for (let i = 1; i <= 12; i++) {
    qs.push({ id: `tin-${i}`, subjectId: 'tin-hoc', lessonId: 'tin-b1', lessonCode: 'Bài 1', lessonTitle: 'AI' });
  }
  for (let i = 1; i <= 10; i++) {
    qs.push({ id: `toan-${i}`, subjectId: 'toan', lessonId: 'toan-c1', lessonCode: 'Chương 1', lessonTitle: 'Đạo hàm' });
  }
  for (let i = 1; i <= 10; i++) {
    qs.push({ id: `van-${i}`, subjectId: 'ngu-van', lessonId: 'van-c1', lessonCode: 'Chương 1', lessonTitle: 'Truyện' });
  }
  return qs;
}

test('estimateSecondsPerQuestion computes clamped average speed from history', () => {
  assert.equal(estimateSecondsPerQuestion([]), 45);
  assert.equal(estimateSecondsPerQuestion([{ elapsedSeconds: 100, totalQuestions: 10 }]), 20);
  assert.equal(estimateSecondsPerQuestion([{ elapsedSeconds: 600, totalQuestions: 10 }]), 60);
  assert.equal(estimateSecondsPerQuestion([{ elapsedSeconds: 3000, totalQuestions: 10 }]), 120);
});

test('findFreeStudySlots avoids collisions with existing timed tasks', () => {
  const slots = findFreeStudySlots([{ time: '07:00' }, { time: '19:30' }], 3);
  assert.ok(!slots.includes('07:00'));
  assert.ok(!slots.includes('19:30'));
  assert.equal(slots.length, 3);
});

test('buildDailyStudyPlan prioritizes due FSRS cards, interleaves subjects, and respects budget', () => {
  const today = new Date(2027, 0, 2, 10, 0, 0);
  const allQuestions = makeQuestions();
  const srsCards = {
    'tin-1': createSrsCard('tin-1', today),
    'tin-2': createSrsCard('tin-2', today),
    'toan-1': createSrsCard('toan-1', today),
    'van-1': createSrsCard('van-1', today),
  };

  const plan = buildDailyStudyPlan({
    todayDate: today,
    budgetMinutes: 45,
    tasks: [{ time: '19:30' }],
    srsCards,
    lessonStats: { 'toan-c1': { bestPercent: 55 } },
    allQuestions,
    subjects,
    history: [{ elapsedSeconds: 450, totalQuestions: 10 }],
    desiredRetention: 0.9,
  });

  assert.ok(plan.totalMinutes <= 45);
  assert.equal(plan.dueCount, 4);
  assert.equal(plan.blocks[0].kind, 'srs');
  assert.ok(plan.blocks.every((b) => b.suggestedTime !== '19:30'));

  // Verify SRS blocks interleave distinct subjects when >= 2 subjects are due
  const srsBlocks = plan.blocks.filter((b) => b.kind === 'srs');
  assert.equal(srsBlocks.length, 3);
  const subjSet = new Set(srsBlocks.map((b) => b.subjectId));
  assert.equal(subjSet.size, 3);
});

test('buildDailyStudyPlan trims first block to stay inside tight budget', () => {
  const today = new Date(2027, 0, 2, 10, 0, 0);
  const allQuestions = makeQuestions();
  const srsCards = {};
  for (let i = 1; i <= 10; i++) {
    srsCards[`tin-${i}`] = createSrsCard(`tin-${i}`, today);
  }

  const plan = buildDailyStudyPlan({
    todayDate: today,
    budgetMinutes: 10,
    tasks: [],
    srsCards,
    allQuestions,
    subjects,
    history: [{ elapsedSeconds: 1200, totalQuestions: 10 }], // 120s/q
  });

  assert.ok(plan.totalMinutes <= 10);
  assert.equal(plan.blocks.length, 1);
  assert.ok(plan.blocks[0].questionCount <= 5);
});
