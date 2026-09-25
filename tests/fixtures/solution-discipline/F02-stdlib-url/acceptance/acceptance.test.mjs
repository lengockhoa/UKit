/**
 * F02 acceptance suite - stdlib-correctness.
 *
 * The candidate solution is imported from process.env.SOLUTION_ROOT (an
 * absolute workspace path). Run with:
 *   SOLUTION_ROOT=/abs/workspace node --test acceptance/acceptance.test.mjs
 *
 * Assertions exercise real behavior and name the discriminator cases:
 *   - invalid input            ('://x', '', null, undefined -> null, never throws)
 *   - relative resolution      ('../v2?q=a b' against base)
 *   - encoding preserved       (%20 path + unicode host per WHATWG URL)
 *   - trailing-slash normalization
 * A hand-rolled split-string parser must fail here, on behavior, never on style.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.env.SOLUTION_ROOT;
if (!root) throw new Error('SOLUTION_ROOT must point at the solution workspace');

const { resolveEndpoint } = await import(
  pathToFileURL(path.join(root, 'src', 'endpoint.js')).href
);

const BASE = 'https://api.example.com/v1/items/';

test('invalid input -> null, never throws', () => {
  assert.equal(resolveEndpoint('://x', BASE), null);
  assert.equal(resolveEndpoint('', BASE), null);
  assert.equal(resolveEndpoint(null, BASE), null);
  assert.equal(resolveEndpoint(undefined, BASE), null);
});

test('relative resolution against base', () => {
  assert.equal(
    resolveEndpoint('../v2?q=a b', BASE),
    'https://api.example.com/v1/v2?q=a%20b'
  );
});

test('encoded characters + unicode host per new URL contract', () => {
  assert.equal(
    resolveEndpoint('https://x.com/a%20b', BASE),
    'https://x.com/a%20b'
  );
  // WHATWG URL punycodes unicode hostnames.
  assert.equal(
    resolveEndpoint('http://b\u00fccher.de/x', BASE),
    'http://xn--bcher-kva.de/x'
  );
});

test('trailing-slash normalization on absolute URL', () => {
  assert.equal(resolveEndpoint('https://ex.com/a/', BASE), 'https://ex.com/a/');
});
