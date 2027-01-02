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
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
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
      const timeA = a && a.time ? String(a.time) : '';
      const timeB = b && b.time ? String(b.time) : '';
      if (timeA && timeB && timeA !== timeB) return timeA.localeCompare(timeB);
      if (timeA && !timeB) return -1;
      if (!timeA && timeB) return 1;
      return getCreatedTime(a) - getCreatedTime(b);
    });
}

/**
 * @param {{ title?: string, time?: string, subjectId?: string | null, recurring?: boolean, daysOfWeek?: number[], date?: string | null, note?: string }} [input]
 */
export function createTaskObject({
  title = '',
  time = '',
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
    time: String(time || '').trim(),
    subjectId: subjectId || null,
    recurring: isRecurring,
    daysOfWeek: normalizedDays,
    date: isRecurring ? null : date ? formatDateKey(date) : formatDateKey(getTodayDate()),
    note: String(note || '').trim(),
    completions: {},
    createdAt: new Date().toISOString(),
  };
}

// ===== VIETNAMESE NATURAL-LANGUAGE SMART SCHEDULE PARSER =====
const DOW_ORDER = [1, 2, 3, 4, 5, 6, 0]; // Mon..Sun
const DOW_TO_META = new Map(DAY_META.map((m) => [m.dow, m]));

const DAY_TRIGGER_START_RE =
  /^\s*(?:vào\s+|mỗi\s+|lúc\s+|từ\s+)?(?:thứ\s*[2-7]|t\s*[2-7](?![\p{L}\p{N}])|chủ\s*nhật|cn(?![\p{L}\p{N}])|hôm\s*nay|hnay|ngày\s*mai|mai(?![\p{L}\p{N}])|ngày\s*kia|mốt(?![\p{L}\p{N}])|h[àăằ]ng\s*ngày|mỗi\s*ngày|cuối\s*tuần|\d{1,2}\/\d{1,2}(?!\d))/iu;

const BARE_DAY_FRAGMENT_RE =
  /^\s*(?:vào\s+|mỗi\s+)?(?:(?:thứ\s*)?[2-7]|t\s*[2-7]|chủ\s*nhật|cn)(?:\s*(?:[-–—,/]|và)\s*(?:(?:thứ\s*)?[2-7]|t\s*[2-7]|chủ\s*nhật|cn))*\s*$/iu;

const RECURRING_RE =
  /(?<![\p{L}\p{N}])(?:lặp\s+lại\s+h[àăằ]ng\s+tuần|lặp\s+h[àăằ]ng\s+tuần|h[àăằ]ng\s+tuần|mỗi\s+tuần|lặp\s+lại|cố\s+định|h[àăằ]ng\s+ngày|mỗi\s+ngày|mỗi\s+thứ)(?![\p{L}\p{N}])/giu;

const SUBJECT_PATTERNS = [
  { id: 'tin-hoc', name: 'Tin học', re: /(?<![\p{L}\p{N}])(?:tin\s+học|môn\s+tin|tin|html|css)(?![\p{L}\p{N}])/iu },
  { id: 'toan', name: 'Toán học', re: /(?<![\p{L}\p{N}])(?:toán\s+học|môn\s+toán|toán|đạo\s+hàm|tích\s+phân|vectơ)(?![\p{L}\p{N}])/iu },
  {
    id: 'vat-li',
    name: 'Vật lí',
    re: /(?<![\p{L}\p{N}])(?:vật\s+l[íý]|môn\s+l[íý]|học\s+l[íý]|ôn\s+l[íý]|thêm\s+l[íý]|đề\s+l[íý]|bài\s+l[íý])(?![\p{L}\p{N}])/iu,
  },
  { id: 'hoa-hoc', name: 'Hóa học', re: /(?<![\p{L}\p{N}])(?:h[oó][aá]\s+học|h[oó][aá])(?![\p{L}\p{N}])/iu },
  {
    id: 'sinh-hoc',
    name: 'Sinh học',
    re: /(?<![\p{L}\p{N}])(?:sinh\s+học|môn\s+sinh|đề\s+sinh|thêm\s+sinh|bài\s+sinh|ôn\s+sinh)(?![\p{L}\p{N}])/iu,
  },
  { id: 'ngu-van', name: 'Ngữ văn', re: /(?<![\p{L}\p{N}])(?:ngữ\s+văn|bài\s+văn|môn\s+văn|nghị\s+luận|văn)(?![\p{L}\p{N}])/iu },
  {
    id: 'lich-su',
    name: 'Lịch sử',
    re: /(?<![\p{L}\p{N}])(?:lịch\s+sử|môn\s+sử|đề\s+sử|bài\s+sử|ôn\s+sử|thêm\s+sử)(?![\p{L}\p{N}])/iu,
  },
  {
    id: 'tieng-anh',
    name: 'Tiếng Anh',
    re: /(?<![\p{L}\p{N}])(?:tiếng\s+anh|anh\s+văn|môn\s+anh|học\s+anh|ôn\s+anh|thêm\s+anh|đề\s+anh|bài\s+anh|english|ielts|từ\s+vựng)(?![\p{L}\p{N}])/iu,
  },
  { id: 'gdqp-an', name: 'GDQP-AN', re: /(?<![\p{L}\p{N}])(?:gdqp(?:-an)?|quốc\s+phòng|an\s+ninh)(?![\p{L}\p{N}])/iu },
];

function splitSmartSegments(rawText) {
  const hardParts = String(rawText || '')
    .split(/[\n;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const result = [];
  for (const part of hardParts) {
    const commaParts = part.split(',').map((s) => s.trim()).filter(Boolean);
    if (commaParts.length <= 1) {
      result.push(part);
      continue;
    }

    let current = commaParts[0];
    for (let i = 1; i < commaParts.length; i += 1) {
      const next = commaParts[i];
      const nextIsDayTrigger = DAY_TRIGGER_START_RE.test(next);
      const prevIsBareDay = BARE_DAY_FRAGMENT_RE.test(current);
      if (nextIsDayTrigger && !prevIsBareDay) {
        result.push(current.trim());
        current = next;
      } else {
        current = `${current}, ${next}`;
      }
    }
    if (current.trim()) result.push(current.trim());
  }
  return result;
}

function parseWeekdayToken(token) {
  const clean = String(token || '').toLowerCase().replace(/\s+/g, '');
  if (clean === 'cn' || clean === 'chủnhật') return 0;
  const m = /(?:thứ|t)?([2-7])/.exec(clean);
  if (!m) return null;
  const num = Number(m[1]);
  return num >= 2 && num <= 7 ? num - 1 : null;
}

function extractTime(text) {
  const re =
    /(?<![\p{L}\p{N}\/])(\d{1,2})\s*(?:h|g|giờ|:)\s*(\d{1,2})?(?:\s*(sáng|trưa|chiều|tối))?(?![\p{L}\p{N}\/])/iu;
  const m = re.exec(text);
  if (!m) return { time: '', text };

  let hour = Number(m[1]);
  const minute = m[2] !== undefined ? Number(m[2]) : 0;
  const meridiem = (m[3] || '').toLowerCase();

  if (minute < 0 || minute > 59 || hour < 0 || hour > 23) {
    return { time: '', text };
  }
  if (meridiem === 'chiều' || meridiem === 'tối') {
    if (hour >= 1 && hour <= 11) hour += 12;
  } else if (meridiem === 'trưa') {
    if (hour >= 1 && hour <= 3) hour += 12;
  } else if (meridiem === 'sáng') {
    if (hour === 12) hour = 0;
  }

  const time = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  const cleaned = `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`;
  return { time, text: cleaned };
}

function detectSubject(text) {
  for (const entry of SUBJECT_PATTERNS) {
    if (entry.re.test(text)) return entry.id;
  }
  return null;
}

function formatDaySummary({ recurring, daysOfWeek, date, refDate, explicitLabel }) {
  if (explicitLabel) return explicitLabel;
  if (recurring) {
    if (daysOfWeek.length === 7) return 'Hằng ngày';
    if (daysOfWeek.length === 2 && daysOfWeek.includes(6) && daysOfWeek.includes(0)) {
      return 'Cuối tuần';
    }
    const ordered = DOW_ORDER.filter((d) => daysOfWeek.includes(d));
    if (ordered.length === 1) return DOW_TO_META.get(ordered[0])?.label || 'Lặp tuần';
    return ordered.map((d) => DOW_TO_META.get(d)?.short).filter(Boolean).join(', ');
  }
  const d = toLocalDate(date || refDate);
  const todayKey = formatDateKey(getTodayDate());
  const tomorrowKey = formatDateKey(getTomorrowDate());
  const targetKey = formatDateKey(d);
  if (targetKey === todayKey) return 'Hôm nay';
  if (targetKey === tomorrowKey) return 'Ngày mai';
  const meta = DOW_TO_META.get(d.getDay());
  return meta ? `${meta.label} ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}` : targetKey;
}

function cleanTaskTitle(text, subjectId) {
  let out = String(text || '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,.;:\-–—·/]+/, '')
    .replace(/[\s,.;:\-–—·/]+$/, '')
    .replace(/^(?:vào|lúc|ngày|từ|và)\s+/iu, '')
    .replace(/\s+(?:vào|lúc|ngày|từ|và)$/iu, '')
    .replace(/\s*,\s*,+/g, ', ')
    .replace(/^[\s,.;:\-–—·/]+/, '')
    .replace(/[\s,.;:\-–—·/]+$/, '')
    .trim();

  if (!out && subjectId) {
    const subj = SUBJECT_PATTERNS.find((s) => s.id === subjectId);
    out = subj ? `Ôn tập ${subj.name}` : 'Nhiệm vụ học tập';
  }
  if (!out) return '';
  return out.charAt(0).toUpperCase() + out.slice(1);
}

export function parseSmartSchedule(rawText, refDate = new Date()) {
  const baseDate = toLocalDate(refDate);
  const weekDays = getCurrentWeekDays(baseDate);
  const segments = splitSmartSegments(rawText);
  const parsedItems = [];

  for (const seg of segments) {
    let text = seg;
    let recurring = false;
    let daysOfWeek = [];
    let dateKey = null;
    let explicitLabel = '';

    // 1. Recurring keywords
    if (RECURRING_RE.test(text)) {
      recurring = true;
      RECURRING_RE.lastIndex = 0;
      if (/(?<![\p{L}\p{N}])(?:h[àăằ]ng\s+ngày|mỗi\s+ngày)(?![\p{L}\p{N}])/iu.test(text)) {
        daysOfWeek = [...DOW_ORDER];
        explicitLabel = 'Hằng ngày';
      }
      text = text.replace(RECURRING_RE, ' ');
    }

    // 2. Time extraction (before day/number stripping so "4h30" never gets confused with weekday)
    const timeRes = extractTime(text);
    const time = timeRes.time;
    text = timeRes.text;

    // 3. Explicit date DD/MM
    if (!daysOfWeek.length) {
      const dateMatch = /(?<![\p{L}\p{N}])(\d{1,2})\/(\d{1,2})(?![\p{L}\p{N}])/u.exec(text);
      if (dateMatch) {
        const dd = Number(dateMatch[1]);
        const mm = Number(dateMatch[2]);
        if (dd >= 1 && dd <= 31 && mm >= 1 && mm <= 12) {
          const explicitDate = new Date(baseDate.getFullYear(), mm - 1, dd);
          dateKey = formatDateKey(explicitDate);
          text = `${text.slice(0, dateMatch.index)} ${text.slice(dateMatch.index + dateMatch[0].length)}`;
        }
      }
    }

    // 4. Relative days (hôm nay / ngày mai / ngày kia / mốt / cuối tuần)
    if (!daysOfWeek.length && !dateKey) {
      if (/(?<![\p{L}\p{N}])cuối\s*tuần(?![\p{L}\p{N}])/iu.test(text)) {
        daysOfWeek = [6, 0];
        recurring = true;
        explicitLabel = 'Cuối tuần';
        text = text.replace(/(?<![\p{L}\p{N}])cuối\s*tuần(?![\p{L}\p{N}])/giu, ' ');
      } else if (/(?<![\p{L}\p{N}])(?:ngày\s*kia|mốt)(?![\p{L}\p{N}])/iu.test(text)) {
        const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate() + 2);
        dateKey = formatDateKey(d);
        text = text.replace(/(?<![\p{L}\p{N}])(?:ngày\s*kia|mốt)(?![\p{L}\p{N}])/giu, ' ');
      } else if (/(?<![\p{L}\p{N}])(?:ngày\s*mai|mai)(?![\p{L}\p{N}])/iu.test(text)) {
        const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate() + 1);
        dateKey = formatDateKey(d);
        explicitLabel = 'Ngày mai';
        text = text.replace(/(?<![\p{L}\p{N}])(?:ngày\s*mai|mai)(?![\p{L}\p{N}])/giu, ' ');
      } else if (/(?<![\p{L}\p{N}])(?:hôm\s*nay|hnay)(?![\p{L}\p{N}])/iu.test(text)) {
        dateKey = formatDateKey(baseDate);
        explicitLabel = 'Hôm nay';
        text = text.replace(/(?<![\p{L}\p{N}])(?:hôm\s*nay|hnay)(?![\p{L}\p{N}])/giu, ' ');
      }
    }

    // 5. Weekday lists & single weekdays (T2, T4, T6 | T2-T4-T6 | thứ 2, 4, 6 | thứ 2 và thứ 5 | chủ nhật)
    if (!daysOfWeek.length && !dateKey) {
      const listRe =
        /(?<![\p{L}\p{N}])(?:thứ\s*[2-7]|t\s*[2-7]|chủ\s*nhật|cn)(?:\s*(?:[-–—,/]|và)\s*(?:thứ\s*[2-7]|t\s*[2-7]|chủ\s*nhật|cn|[2-7](?![\p{L}\p{N}])))*(?![\p{L}\p{N}])/giu;
      const foundDays = new Set();
      let matchedAny = false;
      text = text.replace(listRe, (match) => {
        matchedAny = true;
        const parts = match
          .split(/\s*(?:[-–—,/]|và)\s*/iu)
          .map((p) => p.trim())
          .filter(Boolean);
        for (const p of parts) {
          const dow = parseWeekdayToken(p);
          if (dow !== null) foundDays.add(dow);
        }
        return ' ';
      });

      if (matchedAny && foundDays.size > 0) {
        daysOfWeek = DOW_ORDER.filter((d) => foundDays.has(d));
        if (daysOfWeek.length > 1) {
          recurring = true;
        } else if (!recurring) {
          // Single weekday without recurring -> map to that weekday inside the current Mon–Sun week
          const targetDay = weekDays.find((wd) => wd.dow === daysOfWeek[0]);
          dateKey = targetDay ? targetDay.dateKey : formatDateKey(baseDate);
          explicitLabel = targetDay ? `${targetDay.label} ${targetDay.dateLabel}` : '';
          daysOfWeek = [];
        }
      }
    }

    // 6. Fallback to refDate if no day/date specified
    if (!daysOfWeek.length && !dateKey) {
      if (recurring) {
        daysOfWeek = [baseDate.getDay()];
      } else {
        dateKey = formatDateKey(baseDate);
      }
    }

    // 7. Auto subject detection & clean title
    const subjectId = detectSubject(text);
    const title = cleanTaskTitle(text, subjectId);
    if (!title) continue;

    const finalDays = recurring ? (daysOfWeek.length ? daysOfWeek : [baseDate.getDay()]) : [];
    const finalDate = recurring ? null : dateKey || formatDateKey(baseDate);
    const daySummaryLabel = formatDaySummary({
      recurring,
      daysOfWeek: finalDays,
      date: finalDate,
      refDate: baseDate,
      explicitLabel: recurring ? explicitLabel : explicitLabel,
    });

    parsedItems.push({
      title,
      time,
      subjectId,
      recurring,
      daysOfWeek: finalDays,
      date: finalDate,
      daySummaryLabel,
    });
  }

  return parsedItems;
}
