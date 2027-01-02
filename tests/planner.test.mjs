import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getWeekKey,
  getCompletionKey,
  isTaskCompletedOnDate,
  toggleTaskOnDate,
  createTaskObject,
  parseSmartSchedule,
} from '../src/js/planner.js';

test('getWeekKey produces ISO week keys across year boundary', () => {
  assert.equal(getWeekKey('2026-12-28'), '2026-W53');
  assert.equal(getWeekKey('2027-01-03'), '2026-W53');
  assert.equal(getWeekKey('2027-01-04'), '2027-W01');
});

test('recurring weekly task completion resets automatically next Monday', () => {
  const baseTask = createTaskObject({
    title: 'Ôn Toán',
    subjectId: 'toan',
    recurring: true,
    daysOfWeek: [1], // Monday
  });

  const monWeek1 = new Date(2026, 11, 28); // Mon 2026-W53
  const monWeek2 = new Date(2027, 0, 4); // Mon 2027-W01

  assert.notEqual(getCompletionKey(baseTask, monWeek1), getCompletionKey(baseTask, monWeek2));

  const doneWeek1 = toggleTaskOnDate(baseTask, monWeek1);
  assert.equal(isTaskCompletedOnDate(doneWeek1, monWeek1), true);
  assert.equal(isTaskCompletedOnDate(doneWeek1, monWeek2), false);
});

test('parseSmartSchedule splits multi-task Vietnamese sentence accurately', () => {
  const refDate = new Date(2027, 0, 2); // Saturday 2027-01-02 (week 2026-W53)
  const items = parseSmartSchedule(
    'Thứ 2 4h30 học thêm toán hàng tuần, thứ 7 7h nộp bài văn trên lớp',
    refDate
  );

  assert.equal(items.length, 2);

  assert.equal(items[0].recurring, true);
  assert.deepEqual(items[0].daysOfWeek, [1]);
  assert.equal(items[0].time, '04:30');
  assert.equal(items[0].subjectId, 'toan');

  assert.equal(items[1].recurring, false);
  assert.equal(items[1].date, '2027-01-02');
  assert.equal(items[1].time, '07:00');
  assert.equal(items[1].subjectId, 'ngu-van');
});

test('parseSmartSchedule handles weekday lists and evening meridiem', () => {
  const refDate = new Date(2027, 0, 2);
  const items = parseSmartSchedule('T2, T4, T6 7h30 tối ôn Tin học', refDate);

  assert.equal(items.length, 1);
  assert.equal(items[0].recurring, true);
  assert.deepEqual(items[0].daysOfWeek, [1, 3, 5]);
  assert.equal(items[0].time, '19:30');
  assert.equal(items[0].subjectId, 'tin-hoc');
});
