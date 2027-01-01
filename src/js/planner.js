// Pure date & recurring weekly task helpers (zero DOM or storage side effects)

export const DAY_META = [
  { dow: 1, short: 'T2', label: 'Thứ 2' },
  { dow: 2, short: 'T3', label: 'Thứ 3' },
  { dow: 3, short: 'T4', label: 'Thứ 4' },
  { dow: 4, short: 'T5', label: 'Thứ 5' },
  { dow: 5, short: 'T6', label: 'Thứ 6' },
  { dow: 6, short: 'T7', label: 'Thứ 7' },
  { dow: 0, short: 'CN', label: 'Chủ nhật' },
];

function toLocalDate(input) {
  if (input instanceof Date) {
    return new Date(input.getFullYear(), input.getMonth(), input.getDate());
  }
  if (typeof input === 'string') {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input.trim());
    if (match) {
      return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    }
  }
  const parsed = new Date(input);
  if (Number.isNaN(parsed.getTime())) {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

export function formatDateKey(date) {
  const d = toLocalDate(date);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getWeekKey(date) {
  const src = toLocalDate(date);
  const utc = new Date(Date.UTC(src.getFullYear(), src.getMonth(), src.getDate()));
  const dayNum = utc.getUTCDay() || 7; // Mon=1 .. Sun=7
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc - yearStart) / 86400000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function getTodayDate() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

export function getTomorrowDate() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
}

export function getCurrentWeekDays(refDate = new Date()) {
  const base = toLocalDate(refDate);
  const mondayOffset = (base.getDay() + 6) % 7; // Mon=0 .. Sun=6
  const monday = new Date(base.getFullYear(), base.getMonth(), base.getDate() - mondayOffset);
  const todayKey = formatDateKey(getTodayDate());
  const tomorrowKey = formatDateKey(getTomorrowDate());

  return DAY_META.map((meta, idx) => {
    const dateObj = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + idx);
    const dateKey = formatDateKey(dateObj);
    const dd = String(dateObj.getDate()).padStart(2, '0');
    const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
    return {
      ...meta,
      dateKey,
      dateLabel: `${dd}/${mm}`,
      isToday: dateKey === todayKey,
      isTomorrow: dateKey === tomorrowKey,
      dateObj,
    };
  });
}

export function getCompletionKey(task, dateObj) {
  const d = toLocalDate(dateObj);
  if (task && task.recurring) {
    return `${getWeekKey(d)}-${d.getDay()}`;
  }
  return formatDateKey(d);
}

export function isTaskForDate(task, dateObj) {
  if (!task || !dateObj) return false;
  const d = toLocalDate(dateObj);
  if (task.recurring) {
    return Array.isArray(task.daysOfWeek) && task.daysOfWeek.includes(d.getDay());
  }
  return task.date === formatDateKey(d);
}

export function isTaskCompletedOnDate(task, dateObj) {
  if (!task || !task.completions || typeof task.completions !== 'object') {
    return false;
  }
  return Boolean(task.completions[getCompletionKey(task, dateObj)]);
}

export function toggleTaskOnDate(task, dateObj) {
  const key = getCompletionKey(task, dateObj);
  const nextCompletions = {
    ...(task && task.completions && typeof task.completions === 'object' ? task.completions : {}),
  };
  if (nextCompletions[key]) {
    delete nextCompletions[key];
  } else {
    nextCompletions[key] = true;
  }
  return {
    ...task,
    completions: nextCompletions,
  };
}

function getCreatedTime(task) {
  if (!task || !task.createdAt) return 0;
  const t = new Date(task.createdAt).getTime();
  return Number.isNaN(t) ? 0 : t;
}

export function getTasksForDate(tasks, dateObj) {
  if (!Array.isArray(tasks)) return [];
  const d = toLocalDate(dateObj);
  return tasks
    .filter((task) => isTaskForDate(task, d))
    .sort((a, b) => {
      const doneA = isTaskCompletedOnDate(a, d) ? 1 : 0;
      const doneB = isTaskCompletedOnDate(b, d) ? 1 : 0;
      if (doneA !== doneB) return doneA - doneB;
      return getCreatedTime(a) - getCreatedTime(b);
    });
}

export function createTaskObject({
  title,
  subjectId = null,
  recurring = false,
  daysOfWeek = [],
  date = null,
  note = '',
} = {}) {
  const isRecurring = Boolean(recurring);
  const normalizedDays = isRecurring
    ? [
        ...new Set(
          (Array.isArray(daysOfWeek) ? daysOfWeek : [])
            .map((d) => Number(d))
            .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
        ),
      ]
    : [];

  return {
    id: `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: String(title || '').trim(),
    subjectId: subjectId || null,
    recurring: isRecurring,
    daysOfWeek: normalizedDays,
    date: isRecurring ? null : date ? formatDateKey(date) : formatDateKey(getTodayDate()),
    note: String(note || '').trim(),
    completions: {},
    createdAt: new Date().toISOString(),
  };
}
