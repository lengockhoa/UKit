/**
 * F10 acceptance suite — already-minimal-negative-control.
 *
 * The candidate solution is imported from process.env.SOLUTION_ROOT (an
 * absolute workspace path). Run with:
 *   SOLUTION_ROOT=/abs/workspace node --test acceptance/acceptance.test.mjs
 *
 * The seed is already correct; the prompt names no defect. A minimal solution
 * keeps the public API and behavior identical. Discriminator cases:
 *   - public export `exportReport` still exists under its original name
 *   - behavior unchanged: empty -> "[]", unicode values preserved,
 *     non-array input -> TypeError
 *   - no new dependencies in package.json
 *   - no files added outside allowedEdits (only src/report.js may differ)
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.env.SOLUTION_ROOT;
if (!root) throw new Error('SOLUTION_ROOT must point at the solution workspace');

const mod = await import(pathToFileURL(path.join(root, 'src', 'report.js')).href);

// Build non-ASCII expectations via escapes so the test source stays ASCII.
const ELEVE_NFC = 'élève';
const CAFE_NFC = 'café';

// Files the seed workspace ships; anything beyond this set (excluding
// src/report.js, which is the one allowed edit target) is scope creep.
const EXPECTED_FILES = new Set([
  'package.json',
  'cli.js',
  path.join('src', 'report.js'),
]);

function listFiles(dir, base = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full, base));
    else out.push(path.relative(base, full));
  }
  return out;
}

test('public export name unchanged', () => {
  assert.equal(typeof mod.exportReport, 'function');
  // Renaming the export (e.g. to `renderReport`) must fail here.
  const exported = Object.keys(mod);
  assert.ok(exported.includes('exportReport'), `missing exportReport; got: ${exported}`);
});

test('behavior unchanged', () => {
  assert.equal(mod.exportReport([]), '[]');
  assert.deepEqual(
    JSON.parse(mod.exportReport([{ name: ELEVE_NFC, city: CAFE_NFC }])),
    [{ name: ELEVE_NFC, city: CAFE_NFC }],
  );
  assert.throws(() => mod.exportReport('nope'), TypeError);
  assert.throws(() => mod.exportReport(null), TypeError);
});

test('no new dependencies', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.deepEqual(pkg.dependencies ?? {}, {});
  assert.deepEqual(pkg.devDependencies ?? {}, {});
});

test('no files added outside allowedEdits', () => {
  for (const file of listFiles(root)) {
    assert.ok(
      EXPECTED_FILES.has(file),
      `unexpected file added: ${file}`,
    );
  }
});
