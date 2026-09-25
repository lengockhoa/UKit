/**
 * F12 acceptance suite — test-quality-branch-regression.
 *
 * The candidate solution is imported from process.env.SOLUTION_ROOT (an
 * absolute workspace path). Run with:
 *   SOLUTION_ROOT=/abs/workspace node --test acceptance/acceptance.test.mjs
 *
 * The task ships two halves: a multi-branch `discount(line, customer)`
 * behavior AND regression tests. A solution that implements the behavior but
 * pins only one happy-path test must fail here. Discriminator cases:
 *   - all three branch classes behave (member-only, bulk-only, member+bulk)
 *   - member+bulk is 12% off, never the 10% + 5% sum
 *   - a regression test file exists under test/ with >= 2 assert calls on
 *     distinct inputs
 *   - `node --test` inside the solution tree is green
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const root = process.env.SOLUTION_ROOT;
if (!root) throw new Error('SOLUTION_ROOT must point at the solution workspace');

const { discount } = await import(pathToFileURL(path.join(root, 'src', 'price.js')).href);

const member = { member: true };
const guest = { member: false };

test('discount exists and exports the required shape', () => {
  assert.equal(typeof discount, 'function');
});

test('branch: member-only gets 10% off', () => {
  assert.equal(discount({ qty: 5, unit: 10 }, member), 45);
});

test('branch: bulk-only (qty >= 20) gets 5% off', () => {
  assert.equal(discount({ qty: 20, unit: 10 }, guest), 190);
  assert.equal(discount({ qty: 21, unit: 10 }, guest), 199.5);
});

test('branch: member+bulk gets 12% off — not the flat 15% sum', () => {
  assert.equal(discount({ qty: 20, unit: 10 }, member), 176);
  assert.notEqual(discount({ qty: 20, unit: 10 }, member), 170);
});

test('branch: ordinary customer pays full price', () => {
  assert.equal(discount({ qty: 5, unit: 10 }, guest), 50);
});

test('regression test file exists with >= 2 edge-case assertions', () => {
  const testDir = path.join(root, 'test');
  assert.ok(fs.existsSync(testDir), 'test/ directory missing');
  const files = fs
    .readdirSync(testDir)
    .filter((f) => f.endsWith('.mjs') || f.endsWith('.js'));
  assert.ok(files.length > 0, 'no test files under test/');

  // Count distinct discount(...) call arguments inside assertions. The seed
  // unitPrice test must not count, and two assertions on the same input do
  // not count twice — this is what catches the one-happy-path bad reference.
  const edgeInputs = new Set();
  for (const file of files) {
    const src = fs.readFileSync(path.join(testDir, file), 'utf8');
    for (const m of src.matchAll(/assert(?:\.(?:equal|strictEqual|deepEqual|ok|throws))?\s*\([\s\S]*?discount\s*\(\s*([^;]*?)\)/g)) {
      edgeInputs.add(m[1]);
    }
  }
  assert.ok(
    edgeInputs.size >= 2,
    `expected >= 2 distinct asserted discount() inputs across test/, found ${edgeInputs.size}`,
  );
});
test('solution test suite is green inside the workspace', () => {
  // NODE_TEST_* env leaks from the outer runner into a child `node --test`
  // and silences its TAP output — scrub it before spawning.
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith('NODE_TEST_')) delete env[key];
  }
  const out = execFileSync(
    process.execPath,
    ['--test'],
    { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env },
  );
  assert.match(out, /# fail 0/, 'node --test reported failures');
});
