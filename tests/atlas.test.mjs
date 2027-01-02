import test from 'node:test';
import assert from 'node:assert/strict';
import {
  wrapVietnameseLabel,
  masteryToOklch,
  buildAtlasGraphData,
} from '../src/js/atlasGraph.js';

test('wrapVietnameseLabel normalizes NFC and preserves Vietnamese diacritics', () => {
  const nfd = 'Trí tuệ nhân tạo và ứng dụng'.normalize('NFD');
  const lines = wrapVietnameseLabel(nfd, 16);
  assert.ok(lines.length >= 1 && lines.length <= 2);
  for (const line of lines) {
    assert.equal(line, line.normalize('NFC'));
  }
  assert.ok(lines.join(' ').includes('Trí'));
});

test('masteryToOklch returns colorblind-safe oklch ramp without red/green pair', () => {
  assert.equal(masteryToOklch(0, false), 'oklch(0.68 0.02 250)');
  assert.equal(masteryToOklch(30, true), 'oklch(0.75 0.16 55)');
  assert.equal(masteryToOklch(65, true), 'oklch(0.76 0.13 220)');
  assert.equal(masteryToOklch(92, true), 'oklch(0.80 0.15 165)');
});

test('buildAtlasGraphData builds connected subject & lesson nodes with SRS due counts', () => {
  const subjects = [
    { id: 'tin-hoc', name: 'Tin học', shortName: 'Tin học', accent: '#2dd4bf' },
    { id: 'toan', name: 'Toán học', shortName: 'Toán', accent: '#60a5fa' },
  ];
  const allQuestions = [
    { id: 'q1', subjectId: 'tin-hoc', lessonId: 'b1', lessonCode: 'Bài 1', lessonTitle: 'AI' },
    { id: 'q2', subjectId: 'tin-hoc', lessonId: 'b1', lessonCode: 'Bài 1', lessonTitle: 'AI' },
    { id: 'q3', subjectId: 'toan', lessonId: 'c1', lessonCode: 'Chương 1', lessonTitle: 'Đạo hàm' },
  ];
  const graph = buildAtlasGraphData({
    subjects,
    allQuestions,
    lessonStats: { b1: { sessions: 1, bestPercent: 85 } },
    srsCards: { q1: { questionId: 'q1', dueDate: '2027-01-01', suspended: false } },
    now: new Date(2027, 0, 2, 12, 0, 0),
  });

  assert.equal(graph.nodes.length, 4); // 2 subjects + 2 lessons
  assert.equal(graph.edges.length, 2);
  const b1 = graph.nodes.find((n) => n.lessonId === 'b1');
  assert.equal(b1.practiced, true);
  assert.equal(b1.mastery, 85);
  assert.equal(b1.dueCount, 1);
  assert.equal(b1.questionCount, 2);
});
