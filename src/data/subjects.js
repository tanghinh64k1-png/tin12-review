import tinHocData from './questions.json' with { type: 'json' };
import extraData from './extraSubjects.json' with { type: 'json' };

export const SUBJECTS = [
  {
    id: 'tin-hoc',
    name: 'Tin học',
    shortName: 'Tin học',
    tagline: 'Trí tuệ nhân tạo, HTML & CSS — 289 câu thật',
    accent: '#2dd4bf',
    cover: './images/covers/tin-hoc.jpg',
    shapeIndex: 0,
    hasFullBank: true,
  },
  {
    id: 'toan',
    name: 'Toán học',
    shortName: 'Toán',
    tagline: 'Đạo hàm, Vectơ Oxyz & Thống kê ghép nhóm',
    accent: '#60a5fa',
    cover: './images/covers/toan.jpg',
    shapeIndex: 1,
    hasFullBank: false,
  },
  {
    id: 'vat-li',
    name: 'Vật lí',
    shortName: 'Vật lí',
    tagline: 'Vật lí nhiệt, Khí lí tưởng & Từ trường',
    accent: '#f59e0b',
    cover: './images/covers/vat-li.jpg',
    shapeIndex: 2,
    hasFullBank: false,
  },
  {
    id: 'hoa-hoc',
    name: 'Hóa học',
    shortName: 'Hóa',
    tagline: 'Ester-Lipid, Carbohydrate, Nitrogen & Polymer',
    accent: '#34d399',
    cover: './images/covers/hoa-hoc.jpg',
    shapeIndex: 3,
    hasFullBank: false,
  },
  {
    id: 'sinh-hoc',
    name: 'Sinh học',
    shortName: 'Sinh',
    tagline: 'Di truyền phân tử, NST & Quần thể',
    accent: '#a3e635',
    cover: './images/covers/sinh-hoc.jpg',
    shapeIndex: 4,
    hasFullBank: false,
  },
  {
    id: 'ngu-van',
    name: 'Ngữ văn',
    shortName: 'Văn',
    tagline: 'Truyện hiện đại, Thơ trữ tình & Nghị luận',
    accent: '#f472b6',
    cover: './images/covers/ngu-van.jpg',
    shapeIndex: 5,
    hasFullBank: false,
  },
  {
    id: 'lich-su',
    name: 'Lịch sử',
    shortName: 'Sử',
    tagline: 'Chiến tranh lạnh, ASEAN & Việt Nam 1945–1975',
    accent: '#fb923c',
    cover: './images/covers/lich-su.jpg',
    shapeIndex: 6,
    hasFullBank: false,
  },
  {
    id: 'tieng-anh',
    name: 'Tiếng Anh',
    shortName: 'Anh',
    tagline: 'Life Stories, Multicultural, Green Living & Work',
    accent: '#38bdf8',
    cover: './images/covers/tieng-anh.jpg',
    shapeIndex: 7,
    hasFullBank: false,
  },
  {
    id: 'gdqp-an',
    name: 'GDQP-AN',
    shortName: 'GDQP',
    tagline: 'Bảo vệ Tổ quốc, Luật NVQS & An ninh mạng',
    accent: '#eab308',
    cover: './images/covers/gdqp-an.jpg',
    shapeIndex: 8,
    hasFullBank: false,
  },
];

const SUBJECTS_BY_ID = new Map(SUBJECTS.map((s) => [s.id, s]));

const BUILT_IN_LESSONS = [
  ...tinHocData.lessons.map((lesson) => ({ ...lesson, subjectId: 'tin-hoc' })),
  ...extraData.lessons.map((lesson) => ({ ...lesson })),
];

const BUILT_IN_QUESTIONS = [
  ...tinHocData.questions.map((q) => ({ ...q, subjectId: 'tin-hoc' })),
  ...extraData.questions.map((q) => ({ ...q })),
];

function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function extractLessonNumber(code, fallback) {
  const match = String(code || '').match(/(\d+)/);
  if (match) {
    const parsed = parseInt(match[1], 10);
    if (!Number.isNaN(parsed) && parsed > 0) return parsed;
  }
  return fallback;
}

function normalizeCustomQuestions(customQuestions) {
  if (!Array.isArray(customQuestions) || customQuestions.length === 0) {
    return [];
  }
  return customQuestions
    .filter((q) => q && typeof q === 'object')
    .map((q) => {
      const subjectId = q.subjectId || 'tin-hoc';
      return {
        ...q,
        subjectId,
        codeBlock: q.codeBlock ?? null,
        tableHtml: q.tableHtml ?? null,
        images: Array.isArray(q.images) ? q.images : [],
      };
    });
}

export function getSubjectById(subjectId) {
  return SUBJECTS_BY_ID.get(subjectId) || null;
}

export function getAllQuestions(customQuestions = []) {
  const custom = normalizeCustomQuestions(customQuestions);
  return custom.length > 0
    ? [...BUILT_IN_QUESTIONS, ...custom]
    : [...BUILT_IN_QUESTIONS];
}

export function getQuestionsForSubject(subjectId, customQuestions = []) {
  if (!subjectId) return [];
  return getAllQuestions(customQuestions).filter((q) => q.subjectId === subjectId);
}

export function getLessonsForSubject(subjectId, customQuestions = []) {
  if (!subjectId) return [];

  const byId = new Map();
  const byCode = new Map();
  const lessons = [];

  for (const base of BUILT_IN_LESSONS) {
    if (base.subjectId !== subjectId) continue;
    const entry = {
      id: base.id,
      subjectId,
      number: base.number,
      code: base.code,
      title: base.title,
      mcqCount: 0,
      tfCount: 0,
      totalCount: 0,
    };
    lessons.push(entry);
    byId.set(entry.id, entry);
    if (entry.code) {
      byCode.set(entry.code.trim().toLowerCase(), entry);
    }
  }

  const questions = getQuestionsForSubject(subjectId, customQuestions);

  for (const q of questions) {
    const codeKey = q.lessonCode ? String(q.lessonCode).trim().toLowerCase() : '';
    let entry = (q.lessonId && byId.get(q.lessonId)) || (codeKey && byCode.get(codeKey)) || null;

    if (!entry) {
      const nextFallback = lessons.length + 1;
      const number = extractLessonNumber(q.lessonCode || q.lessonId, nextFallback);
      const code = q.lessonCode || `Bài ${number}`;
      const id = q.lessonId || `${subjectId}-${slugify(code) || `bai-${number}`}`;
      entry = {
        id,
        subjectId,
        number,
        code,
        title: q.lessonTitle || code,
        mcqCount: 0,
        tfCount: 0,
        totalCount: 0,
      };
      lessons.push(entry);
      byId.set(entry.id, entry);
      if (code) {
        byCode.set(code.trim().toLowerCase(), entry);
      }
    }

    if (q.type === 'mcq') {
      entry.mcqCount += 1;
    } else if (q.type === 'truefalse') {
      entry.tfCount += 1;
    }
    entry.totalCount += 1;
  }

  return lessons.sort((a, b) => a.number - b.number);
}

export function getSubjectSummary(subjectId, customQuestions = []) {
  const lessons = getLessonsForSubject(subjectId, customQuestions);
  let mcqCount = 0;
  let tfCount = 0;
  let totalCount = 0;

  for (const lesson of lessons) {
    mcqCount += lesson.mcqCount;
    tfCount += lesson.tfCount;
    totalCount += lesson.totalCount;
  }

  return {
    lessonCount: lessons.length,
    mcqCount,
    tfCount,
    totalCount,
  };
}
