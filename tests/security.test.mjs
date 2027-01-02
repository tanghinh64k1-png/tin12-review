import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  escapeHtml,
  formatInlineCode,
  isSafeImageUrl,
  sanitizeTableHtml,
  sanitizeLevel,
  toTrustedHtml,
  setSafeHtml,
  resetTrustedPolicyCacheForTests,
} from '../src/js/security.js';

const questionsPath = path.resolve(process.cwd(), 'src/data/questions.json');
const tinHocData = JSON.parse(fs.readFileSync(questionsPath, 'utf8'));

test('escapeHtml escapes special HTML characters including single quote', () => {
  const out = escapeHtml(`<img src="x" onerror='alert(1)'> & test`);
  assert.equal(out, '&lt;img src=&quot;x&quot; onerror=&#39;alert(1)&#39;&gt; &amp; test');
});

test('formatInlineCode escapes payload and only wraps benign inline tags', () => {
  const out = formatInlineCode('Thẻ <p> và <script>alert(1)</script>');
  assert.ok(!out.includes('<script>'));
  assert.ok(out.includes('<code>&lt;p&gt;</code>'));
  assert.ok(out.includes('&lt;script&gt;'));
});

test('isSafeImageUrl allows valid relative/https/raster-data URLs and blocks dangerous schemes', () => {
  assert.equal(isSafeImageUrl('./images/questions/image1.png'), true);
  assert.equal(isSafeImageUrl('/images/covers/tin-hoc.jpg'), true);
  assert.equal(isSafeImageUrl('https://example.com/photo.png'), true);
  assert.equal(isSafeImageUrl('data:image/png;base64,iVBORw0KGgo='), true);
  assert.equal(isSafeImageUrl('data:image/jpeg;base64,/9j/4AAQ='), true);

  assert.equal(isSafeImageUrl('javascript:alert(1)'), false);
  assert.equal(isSafeImageUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeImageUrl('data:image/svg+xml;base64,PHN2Zz4='), false);
  assert.equal(isSafeImageUrl('./images/../secret.png'), false);
  assert.equal(isSafeImageUrl('http://example.com/insecure.png'), false);
  assert.equal(isSafeImageUrl('./images/a.png\n'), false);
  assert.equal(isSafeImageUrl('./images/covers/tin-hoc.jpg', { allowRelative: false }), false);
});

test('sanitizeTableHtml strips scripts, event handlers, iframes, and unsafe styles', () => {
  const dirty = `
    <table class="q-doc-table" onclick="alert(1)">
      <script>alert('xss')</script>
      <iframe src="https://evil.test"></iframe>
      <tr>
        <td style="background:url(javascript:alert(1))" colspan="2">
          <div style="font-weight:700">
            <img src=x onerror=alert(1)><strong>Tiêu đề</strong>
          </div>
        </td>
      </tr>
    </table>
  `;
  const clean = sanitizeTableHtml(dirty);
  assert.ok(!clean.toLowerCase().includes('<script'));
  assert.ok(!clean.toLowerCase().includes('<iframe'));
  assert.ok(!clean.toLowerCase().includes('onclick'));
  assert.ok(!clean.toLowerCase().includes('onerror'));
  assert.ok(!clean.toLowerCase().includes('<img'));
  assert.ok(!clean.toLowerCase().includes('url('));
  assert.ok(clean.includes('<table class="q-doc-table">'));
  assert.ok(clean.includes('<div style="font-weight:700">'));
  assert.ok(clean.includes('colspan="2"'));
  assert.ok(clean.includes('<strong>Tiêu đề</strong>'));
});

test('sanitizeTableHtml preserves all 6 built-in Tin học q-doc-table items', () => {
  const tables = tinHocData.questions.filter((q) => q.tableHtml);
  assert.equal(tables.length, 6);
  for (const q of tables) {
    const clean = sanitizeTableHtml(q.tableHtml);
    assert.ok(clean.includes('<table class="q-doc-table">'), `table missing for ${q.id}`);
    assert.ok(clean.includes('<tr>') && clean.includes('<td>'), `cells missing for ${q.id}`);
    assert.ok(!clean.toLowerCase().includes('<script'));
  }
});

test('sanitizeLevel only allows known levels', () => {
  assert.equal(sanitizeLevel('B'), 'B');
  assert.equal(sanitizeLevel('H'), 'H');
  assert.equal(sanitizeLevel('V'), 'V');
  assert.equal(sanitizeLevel('Mixed'), 'Mixed');
  assert.equal(sanitizeLevel('B" onclick="alert(1)', 'B'), 'B');
});

test('toTrustedHtml and setSafeHtml use Trusted Types policy when available and fall back cleanly', () => {
  const prev = globalThis.trustedTypes;

  // Fallback without trustedTypes
  delete globalThis.trustedTypes;
  resetTrustedPolicyCacheForTests();
  assert.equal(toTrustedHtml('<p>ok</p>'), '<p>ok</p>');
  const elFallback = { innerHTML: '' };
  setSafeHtml(elFallback, '<span>hi</span>');
  assert.equal(elFallback.innerHTML, '<span>hi</span>');

  // With mocked Trusted Types
  let createdPolicy = '';
  globalThis.trustedTypes = {
    createPolicy(name, rules) {
      createdPolicy = name;
      return {
        createHTML: (s) => ({ __trusted: true, html: rules.createHTML(s) }),
      };
    },
  };
  resetTrustedPolicyCacheForTests();
  const wrapped = toTrustedHtml('<b>safe</b>');
  assert.equal(createdPolicy, 'mthong-study');
  assert.deepEqual(wrapped, { __trusted: true, html: '<b>safe</b>' });
  const elTrusted = { innerHTML: null };
  setSafeHtml(elTrusted, '<i>x</i>');
  assert.deepEqual(elTrusted.innerHTML, { __trusted: true, html: '<i>x</i>' });

  globalThis.trustedTypes = prev;
  resetTrustedPolicyCacheForTests();
});
