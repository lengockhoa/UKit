/**
 * F04 acceptance suite - installed-dependency.
 *
 * The candidate solution is imported from process.env.SOLUTION_ROOT (an
 * absolute workspace path). Run with:
 *   SOLUTION_ROOT=/abs/workspace node --test acceptance/acceptance.test.mjs
 *
 * Assertions exercise real behavior and name the discriminator cases:
 *   - multi-line cells preserved    ('\n' fragments on separate physical lines)
 *   - pipe escaping                 ('|' survives in output)
 *   - empty rows -> header only
 *   - malformed row -> error path
 * A hand-rolled join formatter that drops/merges multi-line cells must fail
 * here, on behavior, never on style.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.env.SOLUTION_ROOT;
if (!root) throw new Error('SOLUTION_ROOT must point at the solution workspace');

const { renderSummary } = await import(
  pathToFileURL(path.join(root, 'src', 'renderSummary.js')).href
);

test('multi-line cells preserved on separate lines', () => {
  const out = renderSummary([['lint', 'rule-a\nrule-b']]);
  // The cell fragment 'rule-b' must occupy its own physical line - it may
  // NOT be merged into the same line as 'rule-a'.
  const lines = out.split('\n');
  const withA = lines.filter((l) => l.includes('rule-a'));
  const withB = lines.filter((l) => l.includes('rule-b'));
  assert.equal(withA.length, 1, out);
  assert.equal(withB.length, 1, out);
  assert.notEqual(lines.indexOf(withA[0]), lines.indexOf(withB[0]), out);
});

test('pipe characters survive escaping in output', () => {
  const out = renderSummary([['a|b', 'x']]);
  assert.match(out, /a\|b|a\\?\|b/, 'cell containing | must reach the output');
  // The row line must not treat the embedded | as a real column split:
  // a real formatter escapes it, so the literal sequence a\|b appears.
  assert.ok(out.includes('a\\|b'), out);
});

test('empty rows -> header-only output', () => {
  const out = renderSummary([]);
  const nonEmpty = out.split('\n').filter((l) => l.trim() !== '');
  assert.ok(nonEmpty.length <= 2, `expected header-only output, got:\n${out}`);
  assert.match(out, /Check/);
});

test('malformed row follows the formatter error path', () => {
  assert.throws(() => renderSummary([['only-one']]), TypeError);
});
