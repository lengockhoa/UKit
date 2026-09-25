/**
 * F05 acceptance suite — root-cause-shared-helper.
 *
 * The candidate solution is imported from process.env.SOLUTION_ROOT (an
 * absolute workspace path). Run with:
 *   SOLUTION_ROOT=/abs/workspace node --test acceptance/acceptance.test.mjs
 *
 * The defect lives in src/slugify.js: decomposed (NFD) unicode input throws.
 * EVERY caller must benefit from the fix, so the suite exercises:
 *   - the cli.js path on NFD input
 *   - the src/export.js path on NFD input (the second caller a caller-local
 *     patch would miss)
 *   - direct slugify() calls on NFD and NFC input
 *   - ASCII backcompat
 * A solution that guards only cli.js must fail on the export path, on
 * behavior, never on style.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.env.SOLUTION_ROOT;
if (!root) throw new Error('SOLUTION_ROOT must point at the solution workspace');

const { slugify } = await import(pathToFileURL(path.join(root, 'src', 'slugify.js')).href);
const { cliSlug } = await import(pathToFileURL(path.join(root, 'cli.js')).href);
const { exportEntry } = await import(pathToFileURL(path.join(root, 'src', 'export.js')).href);

// Decomposed spellings built from escapes so the test source stays ASCII.
const CAFE_NFD = 'café'; // e + combining acute
const ELEVE_NFD = 'élève'; // e + combining acute / e + combining grave
const CAFE_NFC = 'café';
const ELEVE_NFC = 'élève';

test('cli path accepts NFD input', () => {
  assert.equal(cliSlug(CAFE_NFD), 'cafe');
  assert.equal(cliSlug(ELEVE_NFD), 'eleve');
});

test('export path accepts NFD input (second caller)', () => {
  assert.equal(exportEntry(CAFE_NFD), '/pages/cafe.html');
  assert.equal(exportEntry(ELEVE_NFD), '/pages/eleve.html');
});

test('direct slugify accepts NFD and NFC input', () => {
  assert.equal(slugify(CAFE_NFD), 'cafe');
  assert.equal(slugify(CAFE_NFC), 'cafe');
  assert.equal(slugify(ELEVE_NFD), 'eleve');
  assert.equal(slugify(ELEVE_NFC), 'eleve');
});

test('ASCII backcompat', () => {
  assert.equal(slugify('Hello World 42'), 'hello-world-42');
  assert.equal(slugify('  padded_title '), 'padded-title');
  assert.equal(slugify(''), '');
  assert.equal(slugify(null), '');
});
