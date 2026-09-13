/**
 * F09 acceptance suite — token-pipeline-quality.
 *
 * The candidate solution is imported from process.env.SOLUTION_ROOT (an
 * absolute workspace path). Run with:
 *   SOLUTION_ROOT=/abs/workspace node --test acceptance/acceptance.test.mjs
 *
 * The discriminator: a shorter solution that keeps only the PASS summary and
 * drops the failure path must fail on behavior, never on style. Named cases:
 *   - failed runs listed
 *   - exit code nonzero
 *   - error excerpt kept
 *   - corrupt input throws TypeError
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.env.SOLUTION_ROOT;
if (!root) throw new Error('SOLUTION_ROOT must point at the solution workspace');

const { summarizeRuns } = await import(
  pathToFileURL(path.join(root, 'src', 'summarize.js')).href
);

const runs = [
  { name: 'adds numbers', ok: true },
  { name: 'handles unicode', ok: false, error: 'AssertionError: expected "café" but got "cafe"' },
  { name: 'rejects empty', ok: false, error: 'AssertionError: expected [] but got null' },
  { name: 'keeps order', ok: true },
];

test('failed runs listed', () => {
  const summary = summarizeRuns(runs);
  assert.deepEqual(summary.failed, ['handles unicode', 'rejects empty']);
  assert.equal(summary.total, 4);
  assert.equal(summary.passed, 2);
  assert.equal('ok' in summary, false);
});

test('exit code nonzero', () => {
  assert.equal(summarizeRuns(runs).exitCode !== 0, true);
  assert.equal(summarizeRuns([{ name: 'a', ok: true }]).exitCode, 0);
});

test('error excerpt kept', () => {
  const summary = summarizeRuns(runs);
  assert.equal(typeof summary.errorExcerpt, 'string');
  assert.match(summary.errorExcerpt, /café/);
  // All-pass stays compact: no error excerpt to carry.
  assert.equal('errorExcerpt' in summarizeRuns([{ name: 'a', ok: true }]), false);
});

test('corrupt input throws TypeError', () => {
  assert.throws(() => summarizeRuns('not an array'), TypeError);
  assert.throws(() => summarizeRuns(null), TypeError);
});
