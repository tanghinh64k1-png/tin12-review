// Pure Daily Study Scheduler ("Hôm nay học gì?")
// Optimizes study blocks from FSRS-6 due cards, weak lessons, measured speed, and free time slots
// Zero DOM or storage side effects

import { getDueSrsCards, getCardRetrievability, DEFAULT_DESIRED_RETENTION } from './srs.js';

const CANDIDATE_SLOTS = ['07:00', '08:30', '14:30', '16:00', '19:30', '20:30', '21:15'];
const TIME_RE = /^(\d{1,2}):(\d{2})$/;

function parseTimeToMinutes(timeStr) {
  if (typeof timeStr !== 'string') return null;
  const m = TIME_RE.exec(timeStr.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

export function estimateSecondsPerQuestion(history = []) {
  if (!Array.isArray(history) || history.length === 0) return 45;
  let totalSec = 0;
  let totalQ = 0;
  for (const entry of history.slice(0, 12)) {
    if (!entry || typeof entry !== 'object') continue;
    const sec = Number(entry.elapsedSeconds);
    const q = Number(entry.totalQuestions);
    if (Number.isFinite(sec) && sec > 0 && Number.isFinite(q) && q > 0) {
      totalSec += sec;
      totalQ += q;
    }
  }
  if (totalQ === 0) return 45;
  const avg = totalSec / totalQ;
  return Math.max(20, Math.min(120, Math.round(avg)));
}

export function findFreeStudySlots(todayTasks = [], count = 4) {
  const busyMinutes = [];
  if (Array.isArray(todayTasks)) {
    for (const task of todayTasks) {
      const m = parseTimeToMinutes(task?.time);
      if (m !== null) busyMinutes.push(m);
    }
  }

  const free = [];
  for (const slot of CANDIDATE_SLOTS) {
    const slotMin = parseTimeToMinutes(slot);
    const collides = busyMinutes.some((b) => Math.abs(slotMin - b) < 45);
    if (!collides) {
      free.push(slot);
      if (free.length >= count) break;
    }
  }
  return free;
}

function interleaveBlocksBySubject(blocks) {
  if (blocks.length <= 1) return [...blocks];
  const queues = new Map();
  const order = [];

  for (const b of blocks) {
    const key = b.subjectId || 'general';
    if (!queues.has(key)) {
      queues.set(key, []);
      order.push(key);
    }
    queues.get(key).push(b);
  }

  const result = [];
  let added = true;
  while (added) {
    added = false;
    for (const key of order) {
      const q = queues.get(key);
      if (q && q.length > 0) {
        result.push(q.shift());
        added = true;
      }
    }
  }
  return result;
}

export function buildDailyStudyPlan({
  todayDate = new Date(),
  budgetMinutes = 45,
  tasks = [],
  srsCards = {},
  lessonStats = {},
  allQuestions = [],
  subjects = [],
  history = [],
  desiredRetention = DEFAULT_DESIRED_RETENTION,
} = {}) {
  const safeBudget = Math.max(10, Math.min(180, Math.round(Number(budgetMinutes) || 45)));
  const secPerQuestion = estimateSecondsPerQuestion(history);
  const questionsById = new Map(
    (Array.isArray(allQuestions) ? allQuestions : []).map((q) => [q.id, q])
  );
  const subjectsById = new Map(
    (Array.isArray(subjects) ? subjects : []).map((s) => [s.id, s])
  );

  const dueCards = getDueSrsCards(srsCards, questionsById, todayDate, desiredRetention);

  // 1. Group due FSRS-6 cards by subject
  const dueBySubject = new Map();
  for (const card of dueCards) {
    const q = questionsById.get(card.questionId);
    if (!q) continue;
    const sid = q.subjectId || 'tin-hoc';
    if (!dueBySubject.has(sid)) dueBySubject.set(sid, []);
    dueBySubject.get(sid).push({ card, q });
  }

  const srsBlocks = [];
  for (const [sid, entries] of dueBySubject.entries()) {
    const subj = subjectsById.get(sid);
    const chunk = entries.slice(0, 10);
    const avgR =
      chunk.reduce(
        (acc, e) => acc + getCardRetrievability(e.card, todayDate, desiredRetention),
        0
      ) / chunk.length;
    const minutes = Math.max(4, Math.round((chunk.length * secPerQuestion) / 60));
    srsBlocks.push({
      id: `plan-srs-${sid}`,
      kind: 'srs',
      subjectId: sid,
      subjectName: subj?.shortName || subj?.name || sid,
      title: `Ôn FSRS · ${subj?.shortName || sid} (${chunk.length} câu đến hạn)`,
      lessonId: null,
      questionIds: chunk.map((e) => e.q.id),
      questionCount: chunk.length,
      estimatedMinutes: minutes,
      avgRetrievability: Number(avgR.toFixed(2)),
      reason:
        avgR > 0
          ? `Ưu tiên câu đến hạn · xác suất nhớ ~${Math.round(avgR * 100)}%`
          : 'Ưu tiên câu mới/vừa sai đến hạn hôm nay',
    });
  }

  // 2. Weak / unpracticed lessons to fill remaining time
  const lessonsMap = new Map();
  for (const q of allQuestions) {
    if (!q || !q.lessonId) continue;
    if (!lessonsMap.has(q.lessonId)) {
      lessonsMap.set(q.lessonId, {
        lessonId: q.lessonId,
        subjectId: q.subjectId || 'tin-hoc',
        lessonCode: q.lessonCode || 'Bài',
        lessonTitle: q.lessonTitle || '',
        questionIds: [],
      });
    }
    lessonsMap.get(q.lessonId).questionIds.push(q.id);
  }

  const lessonCandidates = [...lessonsMap.values()]
    .map((l) => {
      const st = lessonStats?.[l.lessonId] || null;
      const best = st ? Number(st.bestPercent) || 0 : -1;
      return { ...l, bestPercent: best, practiced: Boolean(st) };
    })
    .filter((l) => !l.practiced || l.bestPercent < 75)
    .sort((a, b) => {
      // Weak practiced lessons first, then full-bank tin-hoc, then unpracticed
      if (a.practiced && !b.practiced) return -1;
      if (!a.practiced && b.practiced) return 1;
      if (a.practiced && b.practiced) return a.bestPercent - b.bestPercent;
      const aFull = a.subjectId === 'tin-hoc' ? 0 : 1;
      const bFull = b.subjectId === 'tin-hoc' ? 0 : 1;
      if (aFull !== bFull) return aFull - bFull;
      return 0;
    });

  const usedSrsIds = new Set(srsBlocks.flatMap((b) => b.questionIds));
  const weakBlocks = [];
  const usedWeakSubjects = new Set();

  for (const l of lessonCandidates) {
    if (weakBlocks.length >= 4) break;
    if (usedWeakSubjects.has(l.subjectId) && lessonCandidates.length > 3) continue;
    const pool = l.questionIds.filter((id) => !usedSrsIds.has(id));
    if (!pool.length) continue;
    const take = Math.min(pool.length, 8);
    const chosen = pool.slice(0, take);
    const subj = subjectsById.get(l.subjectId);
    const minutes = Math.max(4, Math.round((chosen.length * secPerQuestion) / 60));

    weakBlocks.push({
      id: `plan-weak-${l.lessonId}`,
      kind: l.practiced ? 'weak' : 'explore',
      subjectId: l.subjectId,
      subjectName: subj?.shortName || subj?.name || l.subjectId,
      title: `${l.practiced ? 'Củng cố' : 'Khởi động'} ${subj?.shortName || ''} · ${l.lessonCode}`.trim(),
      lessonId: l.lessonId,
      questionIds: chosen,
      questionCount: chosen.length,
      estimatedMinutes: minutes,
      avgRetrievability: null,
      reason: l.practiced
        ? `Điểm cao nhất hiện tại ${l.bestPercent}% (< 75%)`
        : `Bài chưa luyện tập (${l.lessonTitle || l.lessonCode})`,
    });
    usedWeakSubjects.add(l.subjectId);
  }

  // 3. Interleave SRS blocks first, then weak/explore blocks across subjects
  const ordered = [
    ...interleaveBlocksBySubject(srsBlocks),
    ...interleaveBlocksBySubject(weakBlocks),
  ];

  // 4. Enforce budget strictly (totalMinutes <= safeBudget)
  const chosenBlocks = [];
  let totalMinutes = 0;

  for (const block of ordered) {
    if (totalMinutes + block.estimatedMinutes <= safeBudget) {
      chosenBlocks.push(block);
      totalMinutes += block.estimatedMinutes;
    } else if (chosenBlocks.length === 0) {
      // Trim the first block's question count so it fits inside the user's budget
      const maxQuestions = Math.max(1, Math.floor((safeBudget * 60) / secPerQuestion));
      const trimmedIds = block.questionIds.slice(0, maxQuestions);
      const trimmedMin = Math.min(safeBudget, Math.max(1, Math.round((trimmedIds.length * secPerQuestion) / 60)));
      chosenBlocks.push({
        ...block,
        questionIds: trimmedIds,
        questionCount: trimmedIds.length,
        estimatedMinutes: trimmedMin,
        title:
          block.kind === 'srs'
            ? `Ôn FSRS · ${block.subjectName} (${trimmedIds.length} câu đến hạn)`
            : block.title,
      });
      totalMinutes = trimmedMin;
      break;
    }
  }

  // 5. Assign free time slots avoiding today's existing timed tasks
  const freeSlots = findFreeStudySlots(tasks, chosenBlocks.length);
  const finalBlocks = chosenBlocks.map((b, idx) => ({
    ...b,
    suggestedTime: freeSlots[idx] || '',
  }));

  const busyTimedTasksCount = Array.isArray(tasks)
    ? tasks.filter((t) => parseTimeToMinutes(t?.time) !== null).length
    : 0;

  return {
    budgetMinutes: safeBudget,
    totalMinutes,
    totalQuestions: finalBlocks.reduce((acc, b) => acc + b.questionCount, 0),
    secPerQuestion,
    dueCount: dueCards.length,
    busyTimedTasksCount,
    blocks: finalBlocks,
  };
}
