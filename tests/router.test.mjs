import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRouteHash } from '../src/js/router.js';

const SUBJECT_IDS = [
  'tin-hoc',
  'toan',
  'vat-li',
  'hoa-hoc',
  'sinh-hoc',
  'ngu-van',
  'lich-su',
  'tieng-anh',
  'gdqp-an',
];

test('parseRouteHash resolves home and empty hash', () => {
  assert.deepEqual(parseRouteHash('', SUBJECT_IDS), {
    view: 'home',
    subjectId: null,
    canonicalHash: '#home',
    needsRedirect: false,
  });
  assert.deepEqual(parseRouteHash('#home', SUBJECT_IDS), {
    view: 'home',
    subjectId: null,
    canonicalHash: '#home',
    needsRedirect: false,
  });
});

test('parseRouteHash resolves valid top-level routes', () => {
  for (const route of ['subjects', 'atlas', 'planner', 'mistakes', 'history', 'quiz', 'results']) {
    const res = parseRouteHash(`#${route}`, SUBJECT_IDS);
    assert.equal(res.view, route);
    assert.equal(res.subjectId, null);
    assert.equal(res.canonicalHash, `#${route}`);
    assert.equal(res.needsRedirect, false);
  }
});

test('parseRouteHash resolves valid and invalid subject routes', () => {
  assert.deepEqual(parseRouteHash('#subject/tin-hoc', SUBJECT_IDS), {
    view: 'subject',
    subjectId: 'tin-hoc',
    canonicalHash: '#subject/tin-hoc',
    needsRedirect: false,
  });
  assert.deepEqual(parseRouteHash('#subject/toan/', SUBJECT_IDS), {
    view: 'subject',
    subjectId: 'toan',
    canonicalHash: '#subject/toan',
    needsRedirect: true,
  });
  assert.deepEqual(parseRouteHash('#subject/khong-ton-tai', SUBJECT_IDS), {
    view: 'subjects',
    subjectId: null,
    canonicalHash: '#subjects',
    needsRedirect: true,
  });
});

test('parseRouteHash falls back to #home for unknown hashes', () => {
  assert.deepEqual(parseRouteHash('#unknown-page', SUBJECT_IDS), {
    view: 'home',
    subjectId: null,
    canonicalHash: '#home',
    needsRedirect: true,
  });
  assert.deepEqual(parseRouteHash('#subject', SUBJECT_IDS), {
    view: 'home',
    subjectId: null,
    canonicalHash: '#home',
    needsRedirect: true,
  });
});
