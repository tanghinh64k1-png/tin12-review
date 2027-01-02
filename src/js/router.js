// Pure hash routing helpers (zero DOM or history side effects)

export const VALID_VIEWS = [
  'home',
  'subjects',
  'subject',
  'atlas',
  'planner',
  'mistakes',
  'history',
  'quiz',
  'results',
];

export function parseRouteHash(hash = '', validSubjectIds = []) {
  const input = String(hash ?? '');
  const raw = input.replace(/^#\/?/, '').replace(/\/+$/, '').trim();
  const subjectSet = new Set(validSubjectIds);

  if (!raw || raw === 'home') {
    return {
      view: 'home',
      subjectId: null,
      canonicalHash: '#home',
      needsRedirect: Boolean(raw && input !== '#home'),
    };
  }

  if (raw.startsWith('subject/')) {
    const id = raw.slice('subject/'.length).trim();
    if (subjectSet.has(id)) {
      const canonicalHash = `#subject/${id}`;
      return {
        view: 'subject',
        subjectId: id,
        canonicalHash,
        needsRedirect: input !== canonicalHash,
      };
    }
    return {
      view: 'subjects',
      subjectId: null,
      canonicalHash: '#subjects',
      needsRedirect: true,
    };
  }

  if (VALID_VIEWS.includes(raw) && raw !== 'subject') {
    const canonicalHash = `#${raw}`;
    return {
      view: raw,
      subjectId: null,
      canonicalHash,
      needsRedirect: input !== canonicalHash,
    };
  }

  return {
    view: 'home',
    subjectId: null,
    canonicalHash: '#home',
    needsRedirect: true,
  };
}
