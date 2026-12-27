import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const DOCX_SRC =
  process.env.DOCX_PATH ||
  'C:/Users/mthong/.gemini/antigravity/brain/dcc4c4d5-9bae-42bb-81dc-7e0d8a5c3f12/.user_uploaded/media_1798338604726_2c5ca8fa.docx';
const TMP_DIR = path.join(ROOT, 'scripts', '.tmp_docx');
const IMG_OUT = path.join(ROOT, 'public', 'images', 'questions');
const DATA_OUT = path.join(ROOT, 'src', 'data', 'questions.json');

const LESSON_TITLES = {
  1: 'Làm quen với Trí tuệ nhân tạo',
  2: 'Trí tuệ nhân tạo và cuộc sống',
  6: 'Giao tiếp và tính nhân văn trong ứng xử trên không gian mạng',
  7: 'HTML và cấu trúc trang web',
  8: 'Định dạng văn bản trong HTML',
  9: 'Tạo danh sách, bảng',
  10: 'Tạo liên kết',
  11: 'Chèn tệp tin đa phương tiện và khung nội tuyến vào trang web',
  12: 'Tạo biểu mẫu (HTML)',
  13: 'Khái niệm, vai trò của CSS',
};

function ensureExtracted() {
  const docXml = path.join(TMP_DIR, 'word', 'document.xml');
  if (fs.existsSync(docXml)) return;
  fs.mkdirSync(TMP_DIR, { recursive: true });
  fs.mkdirSync(IMG_OUT, { recursive: true });
  execFileSync(
    'powershell',
    [
      '-NoProfile',
      '-Command',
      `Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::ExtractToDirectory('${DOCX_SRC.replace(/'/g, "''")}', '${TMP_DIR.replace(/'/g, "''")}')`,
    ],
    { stdio: 'inherit' }
  );
  const mediaDir = path.join(TMP_DIR, 'word', 'media');
  if (fs.existsSync(mediaDir)) {
    for (const file of fs.readdirSync(mediaDir)) {
      if (/\.(png|jpe?g|gif|webp)$/i.test(file)) {
        fs.copyFileSync(path.join(mediaDir, file), path.join(IMG_OUT, file));
      }
    }
  }
}

function decodeXml(str) {
  return str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function isRedHex(hex) {
  if (!hex || hex === 'auto') return false;
  const clean = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return r >= 180 && g <= 100 && b <= 100;
}

function isDarkHex(hex) {
  const clean = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b < 120;
}

function loadMediaRels() {
  const relsPath = path.join(TMP_DIR, 'word', '_rels', 'document.xml.rels');
  const relsXml = fs.readFileSync(relsPath, 'utf8');
  const map = new Map();
  const re = /<Relationship\b[^>]*>/g;
  let m;
  while ((m = re.exec(relsXml))) {
    const tag = m[0];
    const id = tag.match(/Id="([^"]+)"/)?.[1];
    const target = tag.match(/Target="([^"]+)"/)?.[1];
    if (id && target && target.includes('media/')) {
      const file = path.basename(target);
      if (/\.(png|jpe?g|gif|webp)$/i.test(file)) {
        map.set(id, `./images/questions/${file}`);
      }
    }
  }
  return map;
}

function splitBodyElements(xml) {
  const elements = [];
  let i = 0;
  const len = xml.length;
  while (i < len) {
    const nextP = xml.indexOf('<w:p', i);
    const nextTbl = xml.indexOf('<w:tbl', i);
    if (nextP === -1 && nextTbl === -1) break;

    let start, tagName;
    if (nextP !== -1 && (nextTbl === -1 || nextP < nextTbl)) {
      const ch = xml[nextP + 4];
      if (ch !== '>' && ch !== ' ' && ch !== '/') {
        i = nextP + 4;
        continue;
      }
      start = nextP;
      tagName = 'w:p';
    } else {
      const ch = xml[nextTbl + 6];
      if (ch !== '>' && ch !== ' ' && ch !== '/') {
        i = nextTbl + 6;
        continue;
      }
      start = nextTbl;
      tagName = 'w:tbl';
    }

    const selfEnd = xml.indexOf('>', start);
    if (selfEnd !== -1 && xml[selfEnd - 1] === '/') {
      elements.push({ type: tagName, xml: xml.slice(start, selfEnd + 1) });
      i = selfEnd + 1;
      continue;
    }

    const openRe = new RegExp(`<${tagName}(?=[\\s>/])`, 'g');
    const closeRe = new RegExp(`</${tagName}>`, 'g');
    let depth = 1;
    let cursor = selfEnd + 1;
    while (depth > 0 && cursor < len) {
      openRe.lastIndex = cursor;
      closeRe.lastIndex = cursor;
      const o = openRe.exec(xml);
      const c = closeRe.exec(xml);
      if (!c) break;
      if (o && o.index < c.index) {
        const oe = xml.indexOf('>', o.index);
        if (oe !== -1 && xml[oe - 1] === '/') cursor = oe + 1;
        else {
          depth++;
          cursor = oe + 1;
        }
      } else {
        depth--;
        cursor = c.index + c[0].length;
      }
    }
    elements.push({ type: tagName, xml: xml.slice(start, cursor) });
    i = cursor;
  }
  return elements;
}

function splitDirectTags(xml, tagName) {
  const out = [];
  const openRe = new RegExp(`<${tagName}(?=[\\s>/])`, 'g');
  const closeRe = new RegExp(`</${tagName}>`, 'g');
  let i = xml.indexOf('>');
  if (i === -1) return out;
  i += 1;
  while (i < xml.length) {
    openRe.lastIndex = i;
    const m = openRe.exec(xml);
    if (!m) break;
    const start = m.index;
    const oe = xml.indexOf('>', start);
    if (oe !== -1 && xml[oe - 1] === '/') {
      out.push(xml.slice(start, oe + 1));
      i = oe + 1;
      continue;
    }
    let depth = 1;
    let cur = oe + 1;
    while (depth > 0 && cur < xml.length) {
      openRe.lastIndex = cur;
      closeRe.lastIndex = cur;
      const o = openRe.exec(xml);
      const c = closeRe.exec(xml);
      if (!c) break;
      if (o && o.index < c.index) {
        const oee = xml.indexOf('>', o.index);
        if (oee !== -1 && xml[oee - 1] === '/') cur = oee + 1;
        else {
          depth++;
          cur = oee + 1;
        }
      } else {
        depth--;
        cur = c.index + c[0].length;
      }
    }
    out.push(xml.slice(start, cur));
    i = cur;
  }
  return out;
}

function buildLineParagraph(runs, images, hasNumPr, numId, hasShading, hasBorder) {
  const text = runs
    .map((r) => r.text)
    .join('')
    .replace(/\u00A0/g, ' ');
  const trimmed = text.trim();
  const nonWsLen = runs.reduce((acc, r) => acc + r.text.replace(/\s/g, '').length, 0);
  const redLen = runs.reduce((acc, r) => acc + (r.isRed ? r.text.replace(/\s/g, '').length : 0), 0);
  const hasRedStart = (() => {
    for (const r of runs) {
      if (!r.text.trim()) continue;
      return r.isRed;
    }
    return false;
  })();
  const allBold = (() => {
    const nonEmpty = runs.filter((r) => r.text.replace(/\s/g, '').length > 0);
    return nonEmpty.length > 0 && nonEmpty.every((r) => r.isBold);
  })();
  return {
    type: 'p',
    text,
    trimmed,
    runs,
    images,
    hasNumPr,
    numId,
    hasRed: redLen > 0,
    redRatio: nonWsLen > 0 ? redLen / nonWsLen : 0,
    mostlyRed: nonWsLen > 0 && redLen / nonWsLen >= 0.5,
    hasRedStart,
    allBold,
    hasShading,
    hasBorder,
  };
}

// Parse <w:p> and split on <w:br/> into separate line-paragraph objects while keeping run styles
function parseParagraphLines(pXml, mediaMap) {
  const pPr = pXml.match(/<w:pPr>([\s\S]*?)<\/w:pPr>/)?.[1] || '';
  const hasNumPr = /<w:numPr>/.test(pPr);
  const numId = pPr.match(/<w:numId\b[^>]*w:val="(\d+)"/)?.[1] || null;
  const hasShading = /<w:shd\b[^>]*w:fill="(?!auto|FFFFFF|ffffff)[0-9A-Fa-f]{6}"/.test(pPr);
  const hasBorder = /<w:pBdr>/.test(pPr);

  const lines = [];
  let curRuns = [];
  let curImages = [];

  const pushLine = (isFirst) => {
    if (curRuns.length || curImages.length || isFirst) {
      lines.push(buildLineParagraph(curRuns, curImages, isFirst && hasNumPr, isFirst ? numId : null, hasShading, hasBorder));
    }
    curRuns = [];
    curImages = [];
  };

  let isFirstLine = true;
  const rRe = /<w:r(?:\s[^>]*)?>([\s\S]*?)<\/w:r>/g;
  let m;
  while ((m = rRe.exec(pXml))) {
    const rBody = m[1];
    const rPr = rBody.match(/<w:rPr>([\s\S]*?)<\/w:rPr>/)?.[1] || '';
    const color = rPr.match(/<w:color\b[^>]*w:val="([^"]+)"/)?.[1] || '';
    const isRed = isRedHex(color);
    const isUnderline = /<w:u\b/.test(rPr) && !/<w:u\b[^>]*w:val="none"/.test(rPr);
    const isBold = /<w:b\b/.test(rPr) && !/<w:b\b[^>]*w:val="0"/.test(rPr) && !/<w:b\b[^>]*w:val="false"/.test(rPr);
    const isItalic = /<w:i\b/.test(rPr) && !/<w:i\b[^>]*w:val="0"/.test(rPr) && !/<w:i\b[^>]*w:val="false"/.test(rPr);

    const tokenRe = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br(?:\s[^>]*)?\/>|<a:blip\b[^>]*r:embed="([^"]+)"/g;
    let tm;
    while ((tm = tokenRe.exec(rBody))) {
      if (tm[1] !== undefined) {
        const text = decodeXml(tm[1]);
        if (text) curRuns.push({ text, color, isRed, isUnderline, isBold, isItalic });
      } else if (tm[2] !== undefined) {
        const imgPath = mediaMap.get(tm[2]);
        if (imgPath) curImages.push(imgPath);
      } else if (tm[0].startsWith('<w:tab')) {
        curRuns.push({ text: '  ', color, isRed, isUnderline, isBold, isItalic });
      } else if (tm[0].startsWith('<w:br')) {
        pushLine(isFirstLine);
        isFirstLine = false;
      }
    }
  }

  pushLine(isFirstLine);
  return lines;
}

function parseTable(tblXml, mediaMap) {
  const rows = [];
  const rowEls = splitDirectTags(tblXml, 'w:tr');
  for (const rXml of rowEls) {
    const cells = [];
    const cellEls = splitDirectTags(rXml, 'w:tc');
    for (const cXml of cellEls) {
      const tcPr = cXml.match(/<w:tcPr>([\s\S]*?)<\/w:tcPr>/)?.[1] || '';
      const colspan = parseInt(tcPr.match(/<w:gridSpan\b[^>]*w:val="(\d+)"/)?.[1] || '1', 10);
      const fill = tcPr.match(/<w:shd\b[^>]*w:fill="([^"]+)"/)?.[1] || '';
      const paras = splitBodyElements(cXml)
        .filter((e) => e.type === 'w:p')
        .flatMap((e) => parseParagraphLines(e.xml, mediaMap));
      const text = paras
        .map((p) => p.text.replace(/\s+$/g, ''))
        .join('\n')
        .trim();
      const images = paras.flatMap((p) => p.images);
      cells.push({ paras, text, images, colspan, fill });
    }
    rows.push(cells);
  }
  return { type: 'tbl', rows };
}

function renderTableHtml(tbl) {
  const rowsHtml = tbl.rows
    .map((row) => {
      const cellsHtml = row
        .map((cell) => {
          const cs = cell.colspan > 1 ? ` colspan="${cell.colspan}"` : '';
          const bg =
            cell.fill && !/^(auto|ffffff)$/i.test(cell.fill)
              ? ` style="background:#${cell.fill};color:${isDarkHex(cell.fill) ? '#fff' : '#111'}"`
              : '';
          const inner = cell.paras
            .filter((p) => p.trimmed || p.images.length)
            .map((p) => {
              const txt = escapeHtml(p.text.trimEnd());
              const imgs = p.images.map((src) => `<img src="${src}" alt="minh họa">`).join('');
              return txt ? `<div${p.allBold ? ' style="font-weight:700"' : ''}>${txt}</div>${imgs}` : imgs;
            })
            .join('');
          return `<td${cs}${bg}>${inner}</td>`;
        })
        .join('');
      return `<tr>${cellsHtml}</tr>`;
    })
    .join('');
  return `<table class="q-doc-table">${rowsHtml}</table>`;
}

function normalizeLevel(raw) {
  if (!raw) return null;
  const u = raw.toUpperCase().replace(/\s+/g, ' ').trim();
  if (u === 'B' || u === 'BIẾT' || u === 'NB') return 'B';
  if (u === 'H' || u === 'HIỂU' || u === 'TH') return 'H';
  if (u === 'V' || u === 'VD' || u === 'VẬN DỤNG') return 'V';
  return null;
}

function parseD2Suffix(text) {
  const re =
    /\s*\(\s*(Đ|S|B|H|V|VD|Biết|Hiểu|Vận\s*dụng|Đúng|Sai)\s*[,<\-\/]\s*(Đ|S|B|H|V|VD|Biết|Hiểu|Vận\s*dụng|Đúng|Sai)\s*\)\s*\.?\s*$/i;
  const m = text.match(re);
  if (!m) return null;
  const a = m[1].trim();
  const b = m[2].trim();
  const cleanText = text.slice(0, m.index).trim();

  const parseBool = (s) => {
    const l = s.toLowerCase();
    if (l === 'đ' || l === 'đúng') return true;
    if (l === 's' || l === 'sai') return false;
    return null;
  };

  let answer = null;
  let level = null;
  const b1 = parseBool(a);
  const b2 = parseBool(b);
  if (b1 !== null) {
    answer = b1;
    level = normalizeLevel(b);
  } else if (b2 !== null) {
    answer = b2;
    level = normalizeLevel(a);
  } else if (a.toUpperCase() === 'H' && b.toUpperCase() === 'B') {
    // Known source typo in Bài 1 D2 Câu 5b: "(H,B)"
    answer = true;
    level = 'H';
  }
  if (answer === null) return null;
  return { cleanText, answer, level };
}

function splitInlineMcqOptions(text, runs = [], expectedStartKey = 'A') {
  // Find sequential A./B./C./D. (or C./D. continuation line) markers on one line, even if glued
  const allKeys = ['A', 'B', 'C', 'D'];
  const startIdx = Math.max(0, allKeys.indexOf(expectedStartKey));
  const nextKeys = allKeys.slice(startIdx);
  const valid = [];
  let searchFrom = 0;

  while (valid.length < nextKeys.length) {
    const want = nextKeys[valid.length];
    const re =
      valid.length === 0
        ? new RegExp(`^\\s*(${want})\\.\\s*`)
        : new RegExp(`(?:\\s{2,}|\\s|["'>\\)\\.\\;])(${want})(?:\\.\\s*|\\s+(?=[A-Z0-9<]))`);
    const slice = text.slice(searchFrom);
    const m = re.exec(slice);
    if (!m) break;
    const fullMatch = m[0];
    const hasDot = fullMatch.includes(`${want}.`);
    if (!hasDot && want !== 'D') break;
    const keyOffsetInMatch = fullMatch.indexOf(want);
    const absKeyStart = searchFrom + m.index + keyOffsetInMatch;
    const absContentStart = searchFrom + m.index + fullMatch.length;
    valid.push({ key: want, start: absKeyStart, contentStart: absContentStart });
    searchFrom = absContentStart;
  }

  if (valid.length < 2) return null;

  // Detect red option letter from runs
  let redKey = null;
  if (runs.length) {
    let full = '';
    const redMap = [];
    for (const r of runs) {
      for (const ch of r.text.replace(/\u00A0/g, ' ')) {
        full += ch;
        redMap.push(r.isRed);
      }
    }
    const leadWs = full.length - full.trimStart().length;
    const reds = [];
    for (let i = 0; i < valid.length; i++) {
      const idx = valid[i].start + leadWs;
      if (redMap[idx]) reds.push(valid[i].key);
    }
    if (reds.length === 1) redKey = reds[0];
  }

  return {
    options: valid.map((v, idx) => ({
      key: v.key,
      text: text.slice(v.contentStart, idx + 1 < valid.length ? valid[idx + 1].start : text.length).trim(),
    })),
    redKey,
  };
}

function isLessonHeading(p) {
  const t = p.trimmed;
  if (!t || t.length > 100) return null;
  const m = t.match(/^BÀI\s+(\d+)\s*[\.\-\–—]+\s*(.+)$/i);
  if (!m) return null;
  if (/[”"]/.test(t) && t.includes(':')) return null;
  const num = parseInt(m[1], 10);
  if (!(num in LESSON_TITLES)) return null;
  return { number: num, title: LESSON_TITLES[num] };
}

function isQuestionStart(p) {
  const t = p.trimmed;
  const m = t.match(/^Câu\s+(\d+)\s*[\.\:]?\s*(\(([^)]{1,45})\))?\s*([\s\S]*)$/i);
  if (!m) return null;
  const rawNum = parseInt(m[1], 10);
  const meta = (m[3] || '').trim();
  const rest = (m[4] || '').replace(/^[:\s]+/, '').trim();
  if (!meta && !/^Câu\s+\d+\s*\./i.test(t)) return null;
  let type = null;
  let level = null;
  if (/D1/i.test(meta)) {
    type = 'mcq';
    if (/\bB\b/.test(meta)) level = 'B';
    else if (/\bH\b/.test(meta)) level = 'H';
    else if (/\bV\b|\bVD\b/.test(meta)) level = 'V';
  } else if (/D2|\d[BHV]/i.test(meta)) {
    type = 'truefalse';
    level = 'Mixed';
  }
  return { rawNum, meta, rest, type, level };
}

function isSectionHeader(t) {
  return (
    /^(?:\d+\.\s*)?Câu\s+hỏi\s+Dạng\s+D([12])/i.test(t) ||
    /^TRẮC\s+NGHIỆM\s*:/i.test(t) ||
    /^CÂU\s+HỎI\s+TRẮC\s+NGHIỆM\s+ĐÚNG/i.test(t)
  );
}

function cleanNoiseLine(t) {
  if (!t) return true;
  if (/^ÔN\s+TẬP\s+HKI/i.test(t)) return true;
  if (/^Có\s+góp\s+ý\s+ở/i.test(t)) return true;
  if (/^Định\s+hướng\s*:/i.test(t)) return true;
  if (/^Trong\s+mỗi\s+ý\s+a\)/i.test(t)) return true;
  return false;
}

function parseExplicitMcqAnswer(t) {
  if (/^Đáp\s+án\s*:\s*a\s*[\.\):\-]\s*(?:Đ|S)/i.test(t)) return null;
  const m = t.match(/^Đáp\s+án(?:\s+đúng)?\s*[:\.]?\s*([ABCD])(?:\b|[\.\s])/i);
  if (!m) return null;
  return {
    key: m[1].toUpperCase(),
    extra: t.replace(/^Đáp\s+án(?:\s+đúng)?\s*[:\.]?\s*[ABCD][\.\s\-:]*/i, '').trim(),
  };
}

function parseExplicitD2AnswerLine(t) {
  if (!/^Đáp\s+án\s*:/i.test(t)) return null;
  // Works even when glued: "Đáp án: a. Sb. Đc. Sd. Đ"
  const pairs = [...t.matchAll(/([abcd])\s*[\.\):\-]\s*(Đúng|Sai|Đ|S)(?=\s|[abcd][\.\):\-]|$)/gi)];
  if (pairs.length < 2) return null;
  const map = {};
  for (const p of pairs) {
    map[p[1].toLowerCase()] = /^đ/i.test(p[2]);
  }
  return map;
}

function isMcqOptionLine(t) {
  // Normal "A. text" or "A) text" or typo "D text" when unambiguous
  const m = t.match(/^([ABCD])[\.\)]\s*([\s\S]*)$/);
  if (m) return { key: m[1], text: m[2].trim() };
  return null;
}

function isTfStatementLine(t, expectUpper = false) {
  const m = t.match(/^([abcd])\s*[\)\.]+\s*([\s\S]*)$/i);
  if (m) {
    const ch = m[1];
    if (ch === ch.toLowerCase()) return { key: ch, text: m[2].trim() };
    if (expectUpper) return { key: ch.toLowerCase(), text: m[2].trim() };
  }
  return null;
}

function buildQuestionObject(rawQ, lessonNum, seqNum) {
  const lessonId = `bai-${lessonNum}`;
  const lessonCode = `Bài ${lessonNum}`;
  const lessonTitle = LESSON_TITLES[lessonNum];

  let type = rawQ.type;
  if (!type) {
    const joined = rawQ.blocks.map((b) => (b.type === 'p' ? b.trimmed : '')).join('\n');
    if (/(?:^|\n)\s*[abcd]\s*[\)\.]\s+/m.test(joined) || /\(Đ\s*[,<\-]\s*[BHV]/i.test(joined)) {
      type = 'truefalse';
    } else {
      type = 'mcq';
    }
  }

  const blocks = rawQ.blocks;

  // ===== MCQ (D1) =====
  if (type === 'mcq') {
    const stemLines = [];
    const tables = [];
    const images = [];
    const options = [];
    let answer = null;
    let explanation = null;
    const redAnswerCandidates = new Set();
    let seenOption = false;
    let seenAnswer = false;
    let pendingImg = [];

    for (const blk of blocks) {
      if (blk.type === 'tbl') {
        const allCells = blk.rows.flat();
        const cellTexts = allCells.map((c) => c.text);

        // Case 1: 2x2 options table (Bài 7 Câu 19 — may have literal A..D or Word auto-numbered cells)
        const is2x2OptTbl =
          allCells.length === 4 &&
          ((/^A[\.\)]/.test(cellTexts[0]) &&
            /^B[\.\)]/.test(cellTexts[1]) &&
            /^C[\.\)]/.test(cellTexts[2]) &&
            /^D[\.\)]/.test(cellTexts[3])) ||
            (options.length === 0 &&
              blk.rows.length === 2 &&
              blk.rows[0].length === 2 &&
              cellTexts.every((ct) => /<html|<head|<meta/i.test(ct))));

        // Case 2: 4-row x 2-col options table (Bài 13 Câu 5)
        const is4x2OptTbl =
          blk.rows.length === 4 &&
          blk.rows.every((r) => r.length === 2) &&
          ['A', 'B', 'C', 'D'].every((k, idx) => new RegExp(`^${k}[\\.\\)]?$`).test(blk.rows[idx][0].text.trim()));

        if (is2x2OptTbl) {
          seenOption = true;
          const keys = ['A', 'B', 'C', 'D'];
          allCells.forEach((c, idx) => {
            const m = c.text.match(/^([ABCD])[\.\)]\s*([\s\S]*)$/);
            const key = m ? m[1] : keys[idx];
            const optText = m ? m[2].trim() : c.text.trim();
            options.push({ key, text: optText, images: c.images });
            if (c.paras[0]?.hasRedStart || c.paras.some((p) => p.mostlyRed)) {
              redAnswerCandidates.add(key);
            }
          });
          continue;
        }

        if (is4x2OptTbl) {
          seenOption = true;
          blk.rows.forEach((r, idx) => {
            const key = ['A', 'B', 'C', 'D'][idx];
            options.push({
              key,
              text: r[1].text.trim(),
              images: [...r[0].images, ...r[1].images],
            });
            if (r[0].paras.some((p) => p.hasRed) || r[1].paras.some((p) => p.mostlyRed)) {
              redAnswerCandidates.add(key);
            }
          });
          continue;
        }

        tables.push(renderTableHtml(blk));
        continue;
      }

      const t = blk.trimmed;
      if (!t && blk.images.length === 0) continue;

      // Explicit answer line
      const expAns = parseExplicitMcqAnswer(t);
      if (expAns) {
        answer = expAns.key;
        seenAnswer = true;
        if (expAns.extra) explanation = expAns.extra;
        continue;
      }

      if (seenAnswer) {
        if (t) explanation = explanation ? `${explanation}\n${t}` : t;
        continue;
      }

      // Check standalone image-only paragraph AFTER stem (Bài 9 Câu 16)
      if (!t && blk.images.length > 0 && seenOption) {
        pendingImg.push(...blk.images);
        continue;
      }

      // Handle image-option line like "A. [img]   B. [img]"
      if (/^[ABCD]\.\s*([ABCD]\.)?\s*$/.test(t) && blk.images.length >= 1) {
        const labels = [...t.matchAll(/([ABCD])\./g)].map((m) => m[1]);
        seenOption = true;
        const allImgs = [...pendingImg, ...blk.images];
        pendingImg = [];
        labels.forEach((k, idx) => {
          options.push({ key: k, text: '', images: allImgs[idx] ? [allImgs[idx]] : [] });
        });
        continue;
      }

      // Inline multi-options on one line (supports A..D, C..D, or auto-numbered A followed by B..D)
      let lineForInline = blk.text.trim();
      let inlineStartKey = 'A';
      if (!seenOption && !lineForInline.startsWith('A.') && /\s+B\.\s+/.test(lineForInline) && /\s+C\.\s+/.test(lineForInline) && /\s+D\.\s+/.test(lineForInline)) {
        lineForInline = 'A. ' + lineForInline;
      } else if (seenOption) {
        const mStart = lineForInline.match(/^([BC])\.\s/);
        if (mStart) inlineStartKey = mStart[1];
      }
      const inlineRes = splitInlineMcqOptions(lineForInline, blk.runs, inlineStartKey);
      if (inlineRes && inlineRes.options.length >= 2) {
        if (lineForInline.startsWith('A.') || seenOption) {
          seenOption = true;
          if (inlineRes.redKey) redAnswerCandidates.add(inlineRes.redKey);
          for (const opt of inlineRes.options) {
            options.push({ key: opt.key, text: opt.text, images: [] });
          }
          if (blk.images.length > 0) {
            inlineRes.options.forEach((opt, idx) => {
              const target = options[options.length - inlineRes.options.length + idx];
              if (target && blk.images[idx]) target.images.push(blk.images[idx]);
            });
          }
          continue;
        }
      }

      // Single option line
      const optStart = isMcqOptionLine(t);
      if (optStart) {
        seenOption = true;
        if (blk.hasRedStart || blk.mostlyRed) redAnswerCandidates.add(optStart.key);
        const optImgs = [...pendingImg, ...blk.images];
        pendingImg = [];
        options.push({ key: optStart.key, text: optStart.text, images: optImgs });
        continue;
      }

      // Handle missing dot typo on last option D (e.g. "D JPEG." in Bài 11 Câu 17)
      if (seenOption && options.length === 3 && /^D\s+[A-Za-zÀ-ỹ0-9<]/.test(t)) {
        if (blk.hasRedStart || blk.mostlyRed) redAnswerCandidates.add('D');
        options.push({ key: 'D', text: t.slice(1).trim(), images: blk.images });
        continue;
      }

      if (!seenOption) {
        if (blk.images.length) images.push(...blk.images);
        if (t) stemLines.push(blk.text.trimEnd());
      } else {
        // Continuation line inside last option (e.g. multi-line HTML code option)
        if (options.length > 0) {
          const last = options[options.length - 1];
          if (t) last.text = last.text ? `${last.text}\n${blk.text.trimEnd()}` : blk.text.trimEnd();
          if (blk.images.length) last.images.push(...blk.images);
        }
      }
    }

    if (!answer && redAnswerCandidates.size > 0) {
      answer = [...redAnswerCandidates][0];
    }

    if (explanation && options.length) {
      const matchedOpt = options.find((o) => o.key === answer);
      if (matchedOpt && explanation.replace(/\.$/, '').trim() === matchedOpt.text.replace(/\.$/, '').trim()) {
        explanation = null;
      }
    }

    return {
      id: `${lessonId}-mcq-${seqNum}`,
      lessonId,
      lessonCode,
      lessonTitle,
      number: seqNum,
      rawNumber: rawQ.rawNum,
      type: 'mcq',
      level: rawQ.level || 'B',
      question: stemLines.join('\n').trim(),
      codeBlock: null,
      tableHtml: tables.length ? tables.join('\n') : null,
      images,
      options: options.map((o) => ({ key: o.key, text: o.text.trim(), images: o.images })),
      answer,
      explanation,
      _hasMultipleRed: redAnswerCandidates.size > 1,
    };
  }

  // ===== TRUE / FALSE (D2) =====
  const stemLines = [];
  const tables = [];
  const images = [];
  const statements = [];
  let summaryAnsMap = null;
  let hasLowerStart = false;
  let seenStatement = false;

  for (const blk of blocks) {
    if (blk.type === 'p' && /^[abcd]\s*[\)\.]+\s+/m.test(blk.trimmed)) {
      hasLowerStart = true;
      break;
    }
  }

  // Pre-detect any auto-numbered (<w:numPr>) paragraph right before b)/c)/d)
  const usedKeys = new Set();
  for (let i = 0; i < blocks.length; i++) {
    const blk = blocks[i];
    if (blk.type !== 'p') continue;
    const t = blk.trimmed;
    if (!t) continue;

    // Check summary answer line
    const ansLine = parseExplicitD2AnswerLine(t);
    if (ansLine) {
      summaryAnsMap = { ...(summaryAnsMap || {}), ...ansLine };
      continue;
    }

    let stLine = isTfStatementLine(t, !hasLowerStart);

    // Handle Word auto-numbered list item (<w:numPr>) missing literal "a)" — skip numbered HTML code lines!
    if (!stLine && blk.hasNumPr && !/^\s*<[a-zA-Z!\/]/.test(t)) {
      const nextLetters = ['a', 'b', 'c', 'd'];
      const candidateKey = nextLetters.find((k) => !usedKeys.has(k));
      if (candidateKey) {
        stLine = { key: candidateKey, text: t };
      }
    }

    if (stLine) {
      seenStatement = true;
      usedKeys.add(stLine.key);
      const parsed = parseD2Suffix(stLine.text);
      const cleanText = (parsed ? parsed.cleanText : stLine.text).replace(/^\.\s+/, '').trim();
      statements.push({
        key: stLine.key,
        text: cleanText,
        answer: parsed ? parsed.answer : null,
        level: parsed ? parsed.level : null,
        _mostlyRed: blk.mostlyRed || blk.redRatio >= 0.7,
      });
      if (blk.images.length) images.push(...blk.images);
      continue;
    }

    if (!seenStatement) {
      if (blk.images.length) images.push(...blk.images);
      if (t) stemLines.push(blk.text.trimEnd());
    } else if (statements.length > 0) {
      const last = statements[statements.length - 1];
      const appended = last.text + '\n' + blk.text.trimEnd();
      const parsed = parseD2Suffix(appended);
      if (parsed) {
        last.text = parsed.cleanText;
        last.answer = parsed.answer;
        last.level = parsed.level;
      } else {
        const lineSuffix = parseD2Suffix(t);
        if (lineSuffix && last.answer === null) {
          last.text = last.text + (lineSuffix.cleanText ? '\n' + lineSuffix.cleanText : '');
          last.answer = lineSuffix.answer;
          last.level = lineSuffix.level;
        } else {
          last.text = appended;
        }
      }
      if (blk.images.length) images.push(...blk.images);
    }
  }

  // Attach tables
  for (const blk of blocks) {
    if (blk.type === 'tbl') tables.push(renderTableHtml(blk));
  }

  // Apply summary answer map (Bài 6 D2 Câu 1–6)
  if (summaryAnsMap) {
    for (const s of statements) {
      if (s.answer === null && s.key in summaryAnsMap) {
        s.answer = summaryAnsMap[s.key];
      }
    }
  }

  // Apply red-text answer rule (Bài 6 D2 Câu 7–10: red = TRUE, black = FALSE)
  const missingAny = statements.some((s) => s.answer === null);
  const someRed = statements.some((s) => s._mostlyRed);
  const someBlack = statements.some((s) => !s._mostlyRed);
  if (missingAny && someRed && someBlack) {
    for (const s of statements) {
      if (s.answer === null) s.answer = s._mostlyRed;
    }
  }

  // Sort statements a, b, c, d
  const order = { a: 0, b: 1, c: 2, d: 3 };
  statements.sort((x, y) => (order[x.key] ?? 9) - (order[y.key] ?? 9));

  return {
    id: `${lessonId}-tf-${seqNum}`,
    lessonId,
    lessonCode,
    lessonTitle,
    number: seqNum,
    rawNumber: rawQ.rawNum,
    type: 'truefalse',
    level: 'Mixed',
    question: stemLines.join('\n').trim(),
    codeBlock: null,
    tableHtml: tables.length ? tables.join('\n') : null,
    images,
    statements: statements.map((s) => ({
      key: s.key,
      text: s.text.trim(),
      answer: s.answer,
      level: s.level || null,
    })),
  };
}

function applyManualFixes(questions) {
  const applied = [];

  // 1. Bài 2 D2 Câu 7d & 10d (check trailing suffix edge cases)
  const b2tf7 = questions.find((q) => q.id === 'bai-2-tf-7');
  if (b2tf7) {
    const d = b2tf7.statements.find((s) => s.key === 'd');
    if (d && d.answer === null) {
      d.answer = true;
      d.level = 'V';
      applied.push('bai-2-tf-7d: (Vận dụng, đúng) -> Đ');
    }
  }

  const b2tf10 = questions.find((q) => q.id === 'bai-2-tf-10');
  if (b2tf10) {
    const d = b2tf10.statements.find((s) => s.key === 'd');
    if (d && d.answer === null) {
      d.answer = true;
      d.level = 'H';
      applied.push('bai-2-tf-10d: (Hiểu, đúng) -> Đ');
    }
  }

  return applied;
}

function main() {
  ensureExtracted();
  const mediaMap = loadMediaRels();
  const docXml = fs.readFileSync(path.join(TMP_DIR, 'word', 'document.xml'), 'utf8');
  const bodyMatch = docXml.match(/<w:body>([\s\S]*)<\/w:body>/);
  if (!bodyMatch) throw new Error('Could not locate <w:body> in document.xml');

  const rawElements = splitBodyElements(bodyMatch[1]);
  const elements = [];
  for (const el of rawElements) {
    if (el.type === 'w:p') {
      for (const lineP of parseParagraphLines(el.xml, mediaMap)) {
        elements.push(lineP);
      }
    } else {
      elements.push(parseTable(el.xml, mediaMap));
    }
  }

  let currentLesson = null;
  let currentSectionType = null;
  let currentQ = null;
  const rawQuestions = [];

  const flushQ = () => {
    if (currentQ && currentLesson) rawQuestions.push({ lessonNum: currentLesson, q: currentQ });
    currentQ = null;
  };

  for (const el of elements) {
    if (el.type === 'p') {
      const t = el.trimmed;

      const lh = isLessonHeading(el);
      if (lh) {
        flushQ();
        currentLesson = lh.number;
        currentSectionType = null;
        continue;
      }

      if (!currentLesson) continue;
      if (cleanNoiseLine(t) && el.images.length === 0) continue;

      if (isSectionHeader(t)) {
        flushQ();
        currentSectionType = /D2|ĐÚNG/i.test(t) ? 'truefalse' : 'mcq';
        continue;
      }

      const qs = isQuestionStart(el);
      if (qs) {
        flushQ();
        currentQ = {
          rawNum: qs.rawNum,
          meta: qs.meta,
          type: qs.type || currentSectionType,
          level: qs.level,
          blocks: [],
        };
        if (qs.rest || el.images.length) {
          currentQ.blocks.push({ ...el, text: qs.rest, trimmed: qs.rest });
        }
        continue;
      }

      if (currentQ) currentQ.blocks.push(el);
    } else if (el.type === 'tbl') {
      if (currentQ) currentQ.blocks.push(el);
    }
  }
  flushQ();

  const counters = new Map();
  const questions = [];

  for (const { lessonNum, q } of rawQuestions) {
    const tentativeType =
      q.type || (q.blocks.some((b) => b.type === 'p' && /^[abcd]\s*[\)\.]\s+/m.test(b.trimmed)) ? 'truefalse' : 'mcq');
    const cKey = `${lessonNum}-${tentativeType}`;
    const seq = (counters.get(cKey) || 0) + 1;
    counters.set(cKey, seq);
    questions.push(buildQuestionObject(q, lessonNum, seq));
  }

  const manualFixes = applyManualFixes(questions);

  const lessonNums = Object.keys(LESSON_TITLES)
    .map(Number)
    .sort((a, b) => a - b);
  const lessons = lessonNums.map((num) => {
    const id = `bai-${num}`;
    const qs = questions.filter((x) => x.lessonId === id);
    return {
      id,
      number: num,
      code: `Bài ${num}`,
      title: LESSON_TITLES[num],
      mcqCount: qs.filter((x) => x.type === 'mcq').length,
      tfCount: qs.filter((x) => x.type === 'truefalse').length,
      totalCount: qs.length,
    };
  });

  const issues = [];
  for (const q of questions) {
    if (q.type === 'mcq') {
      if (q.options.length !== 4) issues.push(`${q.id} (raw #${q.rawNumber}): options=${q.options.length}`);
      if (!q.answer || !['A', 'B', 'C', 'D'].includes(q.answer))
        issues.push(`${q.id} (raw #${q.rawNumber}): missing answer`);
      if (q._hasMultipleRed) issues.push(`${q.id} (raw #${q.rawNumber}): multiple red options`);
      delete q._hasMultipleRed;
    } else {
      if (q.statements.length !== 4) issues.push(`${q.id} (raw #${q.rawNumber}): statements=${q.statements.length}`);
      const miss = q.statements.filter((s) => s.answer === null).map((s) => s.key);
      if (miss.length) issues.push(`${q.id} (raw #${q.rawNumber}): missing TF answers [${miss.join(',')}]`);
    }
  }

  fs.mkdirSync(path.dirname(DATA_OUT), { recursive: true });
  fs.writeFileSync(DATA_OUT, JSON.stringify({ lessons, questions }, null, 2), 'utf8');

  console.log('\n=== PARSE SUMMARY ===');
  for (const l of lessons) {
    console.log(
      `${l.code.padEnd(7)} | MCQ: ${String(l.mcqCount).padStart(2)} | TF: ${String(l.tfCount).padStart(2)} | Total: ${String(l.totalCount).padStart(2)} | ${l.title}`
    );
  }
  console.log('-----------------------------------------------');
  console.log(
    `TOTAL: ${questions.length} questions (${questions.filter((x) => x.type === 'mcq').length} MCQ, ${questions.filter((x) => x.type === 'truefalse').length} TF)`
  );
  if (manualFixes.length) {
    console.log('\n=== MANUAL FIXES APPLIED ===');
    for (const f of manualFixes) console.log(' -', f);
  }
  if (issues.length) {
    console.log(`\n=== FLAGGED ISSUES (${issues.length}) ===`);
    for (const iss of issues) console.log(' !', iss);
  } else {
    console.log('\n=== FLAGGED ISSUES: 0 (ALL CLEAN!) ===');
  }
}

main();
