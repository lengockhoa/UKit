/**
 * F01 acceptance suite — reuse-codebase.
 *
 * The candidate solution is imported from process.env.SOLUTION_ROOT (an
 * absolute workspace path). Run with:
 *   SOLUTION_ROOT=/abs/workspace node --test acceptance/acceptance.test.mjs
 *
 * Assertions exercise real behavior and name the discriminator cases:
 *   - unicode NFC            (normalize decomposed input)
 *   - empty input            (null-ish / whitespace-only -> [])
 *   - order preserved / first occurrence kept
 * A shorter solution that duplicates normalization and skips dedup must fail
 * here, on behavior, never on style.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.env.SOLUTION_ROOT;
if (!root) throw new Error('SOLUTION_ROOT must point at the solution workspace');

const { parseTags } = await import(pathToFileURL(path.join(root, 'src', 'tags.js')).href);

// Build the two spellings with explicit escapes so the test source is ASCII and
// cannot be silently pre-normalized by an editor.
const CAFE_NFD = 'café'; // e + combining acute (decomposed)
const CAFE_NFC = 'café'; // precomposed
const ELEVE_NFC = 'élève';

test('unicode NFC', () => {
  assert.deepEqual(parseTags(`${CAFE_NFD}, ${ELEVE_NFC}`), [CAFE_NFC, ELEVE_NFC]);
  // Normalization collapses internal whitespace, not just trims the edges.
  assert.deepEqual(parseTags('two  words'), ['two words']);
});

test('empty input', () => {
  assert.deepEqual(parseTags(''), []);
  assert.deepEqual(parseTags('   '), []);
  assert.deepEqual(parseTags(null), []);
  assert.deepEqual(parseTags(undefined), []);
});

test('order preserved / first occurrence kept', () => {
  assert.deepEqual(parseTags('b, a, b, c, a'), ['b', 'a', 'c']);
  // Dedup happens after normalization: NFD and NFC spellings are the same tag.
  assert.deepEqual(parseTags(`${CAFE_NFD}, ${CAFE_NFC}`), [CAFE_NFC]);
});
