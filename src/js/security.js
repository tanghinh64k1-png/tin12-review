// Pure security & sanitization helpers (zero DOM or storage side effects)

export const MAX_BACKUP_BYTES = 2 * 1024 * 1024;
export const MAX_BULK_JSON_BYTES = 1 * 1024 * 1024;
export const MAX_BULK_QUESTIONS = 500;
export const MAX_COVER_FILE_BYTES = 5 * 1024 * 1024;

const ALLOWED_LEVELS = new Set(['B', 'H', 'V', 'Mixed']);

const ALLOWED_TABLE_TAGS = new Set([
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'div',
  'span',
  'p',
  'br',
  'strong',
  'b',
  'em',
  'i',
  'code',
  'pre',
  'sub',
  'sup',
  'ul',
  'ol',
  'li',
]);

const VOID_TAGS = new Set(['br']);

const BLOCK_STRIP_RE = /<(script|style|iframe|object|embed|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const SELF_CLOSING_DANGEROUS_RE = /<(script|style|iframe|object|embed|svg)\b[^>]*\/?>/gi;
const TAG_RE = /<\/?([a-zA-Z][a-zA-Z0-9-]*)\b([^>]*)>/g;
const ATTR_RE = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i;
const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;

export function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatInlineCode(str = '') {
  const esc = escapeHtml(str);
  return esc.replace(
    /(&lt;\/?[a-zA-Z!][a-zA-Z0-9\-]*(?:\s[^&\n]{0,40})?&gt;)/g,
    '<code>$1</code>'
  );
}

export function sanitizeLevel(level, fallback = 'B') {
  const val = String(level ?? '').trim();
  return ALLOWED_LEVELS.has(val) ? val : fallback;
}

export function isSafeImageUrl(url, { allowRelative = true, allowDataImage = true } = {}) {
  if (typeof url !== 'string') return false;
  if (CONTROL_CHAR_RE.test(url)) return false;

  const trimmed = url.trim();
  if (!trimmed) return false;

  if (allowRelative && (trimmed.startsWith('./images/') || trimmed.startsWith('/images/'))) {
    if (trimmed.includes('..') || trimmed.includes('\\')) return false;
    return true;
  }

  if (allowDataImage && SAFE_DATA_IMAGE_RE.test(trimmed)) {
    return true;
  }

  if (/^https:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }

  return false;
}

function sanitizeSafeStyle(rawStyle) {
  if (!rawStyle || typeof rawStyle !== 'string') return '';
  const lower = rawStyle.toLowerCase();
  if (
    lower.includes('url(') ||
    lower.includes('expression(') ||
    lower.includes('javascript:') ||
    lower.includes('@import') ||
    lower.includes('\\')
  ) {
    return '';
  }

  const parts = rawStyle
    .split(';')
    .map((p) => p.trim())
    .filter(Boolean);

  const safeDecls = [];
  for (const part of parts) {
    const colonIdx = part.indexOf(':');
    if (colonIdx <= 0) continue;
    const prop = part.slice(0, colonIdx).trim().toLowerCase();
    const val = part.slice(colonIdx + 1).trim();

    if (prop === 'font-weight' && /^(?:[1-9]00|normal|bold|bolder|lighter)$/i.test(val)) {
      safeDecls.push(`font-weight:${val}`);
    } else if (prop === 'text-align' && /^(?:left|right|center|justify)$/i.test(val)) {
      safeDecls.push(`text-align:${val}`);
    }
  }

  return safeDecls.join(';');
}

function sanitizeAttributes(rawAttrs = '') {
  if (!rawAttrs) return '';
  const kept = [];
  ATTR_RE.lastIndex = 0;

  let m;
  while ((m = ATTR_RE.exec(rawAttrs)) !== null) {
    const name = m[1].toLowerCase();
    const val = (m[2] ?? m[3] ?? m[4] ?? '').trim();

    if (name.startsWith('on')) continue;

    if (name === 'class') {
      if (/^[a-zA-Z0-9_\-\s]+$/.test(val)) {
        kept.push(`class="${escapeHtml(val)}"`);
      }
    } else if (name === 'colspan' || name === 'rowspan') {
      if (/^\d{1,2}$/.test(val)) {
        kept.push(`${name}="${val}"`);
      }
    } else if (name === 'style') {
      const safeStyle = sanitizeSafeStyle(val);
      if (safeStyle) {
        kept.push(`style="${escapeHtml(safeStyle)}"`);
      }
    }
  }

  return kept.length ? ` ${kept.join(' ')}` : '';
}

export function sanitizeTableHtml(html) {
  if (typeof html !== 'string' || !html.trim()) return '';

  const stripped = html
    .replace(BLOCK_STRIP_RE, '')
    .replace(SELF_CLOSING_DANGEROUS_RE, '');

  return stripped.replace(TAG_RE, (full, rawTag, rawAttrs) => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_TABLE_TAGS.has(tag)) return '';
    const isClosing = full.startsWith('</');
    if (isClosing) {
      return VOID_TAGS.has(tag) ? '' : `</${tag}>`;
    }
    const safeAttrs = sanitizeAttributes(rawAttrs);
    return `<${tag}${safeAttrs}>`;
  });
}

// Trusted Types policy wrapper (progressive defense-in-depth)
let trustedPolicy = null;
let trustedPolicyAttempted = false;

export function resetTrustedPolicyCacheForTests() {
  trustedPolicy = null;
  trustedPolicyAttempted = false;
}

function getTrustedPolicy() {
  if (trustedPolicyAttempted) return trustedPolicy;
  trustedPolicyAttempted = true;
  const tt = globalThis.trustedTypes;
  if (!tt || typeof tt.createPolicy !== 'function') return null;
  try {
    trustedPolicy = tt.createPolicy('mthong-study', {
      createHTML: (input) => String(input ?? ''),
    });
  } catch {
    trustedPolicy = null;
  }
  return trustedPolicy;
}

export function toTrustedHtml(html = '') {
  const str = String(html ?? '');
  const policy = getTrustedPolicy();
  if (policy && typeof policy.createHTML === 'function') {
    return policy.createHTML(str);
  }
  return str;
}

export function setSafeHtml(el, html = '') {
  if (!el) return;
  el.innerHTML = toTrustedHtml(html);
}
