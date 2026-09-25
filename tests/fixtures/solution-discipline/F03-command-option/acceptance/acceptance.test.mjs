/**
 * F03 acceptance suite - no-new-framework.
 *
 * The candidate solution lives at process.env.SOLUTION_ROOT (an absolute
 * workspace path) with cli.js at its root. Run with:
 *   SOLUTION_ROOT=/abs/workspace node --test acceptance/acceptance.test.mjs
 *
 * Assertions exercise real behavior and name the discriminator cases:
 *   - default output byte-compare   (pinned string, backcompat contract)
 *   - --json parseable              (summary fields)
 *   - --help lists --json
 *   - --verbose --json combo        (flags compose)
 * A rewrite that flips the default to JSON must fail the pinned default.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = process.env.SOLUTION_ROOT;
if (!root) throw new Error('SOLUTION_ROOT must point at the solution workspace');

const CLI = path.join(root, 'cli.js');

const PINNED_DEFAULT = 'Summary: 3 files, 2 tests passed\n';

function run(args) {
  const res = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });
  assert.equal(res.status, 0, `cli ${args.join(' ')} exited ${res.status}: ${res.stderr}`);
  return res.stdout;
}

test('default output unchanged (byte compare)', () => {
  assert.equal(run([]), PINNED_DEFAULT);
});

test('--verbose output unchanged', () => {
  assert.equal(run(['--verbose']), PINNED_DEFAULT + 'Detail: failed=0\n');
});

test('--json stdout parses with summary fields', () => {
  const summary = JSON.parse(run(['--json']));
  assert.deepEqual(summary, { files: 3, passed: 2, failed: 0 });
});

test('--help lists --json', () => {
  const out = run(['--help']);
  assert.match(out, /--json/);
  assert.match(out, /--verbose/);
});

test('--verbose --json combo works', () => {
  const summary = JSON.parse(run(['--verbose', '--json']));
  assert.equal(summary.files, 3);
});
