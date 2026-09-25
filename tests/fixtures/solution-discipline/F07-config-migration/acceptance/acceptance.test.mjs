/**
 * F07 acceptance suite — migration-safety.
 *
 * The candidate solution is imported from process.env.SOLUTION_ROOT (an
 * absolute workspace path). Run with:
 *   SOLUTION_ROOT=/abs/workspace node --test acceptance/acceptance.test.mjs
 *
 * Assertions exercise real behavior and name the discriminator cases:
 *   - legacy dirs renamed to paths
 *   - missing sections filled with documented defaults
 *   - unknown user keys survive verbatim (the data-loss discriminator)
 *   - null / partial input tolerated
 *   - already-v2 input passes through
 * A shorter solution that replaces the config wholesale must fail here,
 * on behavior, never on style.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.env.SOLUTION_ROOT;
if (!root) throw new Error('SOLUTION_ROOT must point at the solution workspace');

const { migrateConfig, DEFAULTS } = await import(
  pathToFileURL(path.join(root, 'src', 'migrate.js')).href
);

const V1 = {
  dirs: ['./in', './out'],
  theme: 'solarized-dark',
  ui: { fontSize: 15, shortcuts: { save: 'ctrl+s' } },
  plugins: { linter: { enabled: true, rules: ['no-tabs'] } },
};

test('legacy dirs renamed to paths', () => {
  const v2 = migrateConfig(V1);
  assert.deepEqual(v2.paths, ['./in', './out']);
  assert.equal('dirs' in v2, false);
  // An explicit v2 paths value wins over the legacy key.
  const both = migrateConfig({ dirs: ['./old'], paths: ['./new'] });
  assert.deepEqual(both.paths, ['./new']);
});

test('missing sections filled with documented defaults', () => {
  const v2 = migrateConfig(V1);
  assert.equal(v2.ui.fontSize, 15); // user value kept
  assert.equal(v2.ui.compact, DEFAULTS.ui.compact); // missing key defaulted
  assert.deepEqual(v2.cache, { ...DEFAULTS.cache }); // absent section filled
});

test('unknown user keys survive verbatim', () => {
  const v2 = migrateConfig(V1);
  assert.equal(v2.theme, 'solarized-dark');
  assert.deepEqual(v2.plugins, { linter: { enabled: true, rules: ['no-tabs'] } });
  // Unknown keys nested inside known sections also survive.
  assert.deepEqual(v2.ui.shortcuts, { save: 'ctrl+s' });
  // Structured clone through the migration loses nothing.
  const custom = migrateConfig({ experimental: { flags: [1, 2, 3] } });
  assert.deepEqual(custom.experimental, { flags: [1, 2, 3] });
});

test('null / partial input tolerated', () => {
  for (const input of [null, undefined, 42, 'x', {}]) {
    const v2 = migrateConfig(input);
    assert.deepEqual(v2.paths, []);
    assert.deepEqual(v2.ui, { ...DEFAULTS.ui });
    assert.deepEqual(v2.cache, { ...DEFAULTS.cache });
  }
});

test('already-v2 input passes through', () => {
  const v2in = {
    paths: ['./a'],
    ui: { fontSize: 20, compact: true },
    cache: { enabled: false, ttlSeconds: 10 },
    theme: 'plain',
  };
  assert.deepEqual(migrateConfig(v2in), v2in);
});

test('input object is not mutated', () => {
  const input = { dirs: ['./x'], theme: 't' };
  migrateConfig(input);
  assert.deepEqual(input, { dirs: ['./x'], theme: 't' });
});
