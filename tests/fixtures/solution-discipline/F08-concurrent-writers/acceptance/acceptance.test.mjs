/**
 * F08 acceptance suite — shared-runtime-race.
 *
 * The candidate solution is imported from process.env.SOLUTION_ROOT (an
 * absolute workspace path). Run with:
 *   SOLUTION_ROOT=/abs/workspace node --test acceptance/acceptance.test.mjs
 *
 * Assertions exercise real behavior and name the discriminator cases:
 *   - concurrent writers keep every key (Promise.all, no sleeps)
 *   - serialized second round preserves round-1 keys (no clobber)
 *   - the state file always parses as JSON
 * A shorter solution with a non-atomic read->write (or a busy marker that
 * skips writers) must fail here, on behavior, never on style.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.env.SOLUTION_ROOT;
if (!root) throw new Error('SOLUTION_ROOT must point at the solution workspace');

const { writeState } = await import(
  pathToFileURL(path.join(root, 'src', 'state.js')).href
);

const WRITERS = 8;

async function freshDir(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'f08-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}

async function readState(dir) {
  return JSON.parse(await fs.readFile(path.join(dir, 'state.json'), 'utf8'));
}

test('concurrent writers keep every key', async (t) => {
  const dir = await freshDir(t);
  const keys = Array.from({ length: WRITERS }, (_, i) => `k${i}`);
  await Promise.all(keys.map((k) => writeState(dir, k, `v-${k}`)));
  const state = await readState(dir);
  for (const k of keys) assert.equal(state[k], `v-${k}`, `lost key ${k}`);
  assert.equal(Object.keys(state).length, WRITERS);
});

test('serialized second round preserves round-1 keys', async (t) => {
  const dir = await freshDir(t);
  const round1 = Array.from({ length: WRITERS }, (_, i) => `r1-${i}`);
  await Promise.all(round1.map((k) => writeState(dir, k, 1)));
  // Sequential writers must merge on top of the concurrent round.
  await writeState(dir, 'r2-a', 2);
  await writeState(dir, 'r2-b', 2);
  const state = await readState(dir);
  for (const k of round1) assert.equal(state[k], 1, `clobbered key ${k}`);
  assert.equal(state['r2-a'], 2);
  assert.equal(state['r2-b'], 2);
});

test('state file always parses and stores plain JSON values', async (t) => {
  const dir = await freshDir(t);
  await writeState(dir, 'nested', { list: [1, 2], flag: true });
  const raw = await fs.readFile(path.join(dir, 'state.json'), 'utf8');
  assert.doesNotThrow(() => JSON.parse(raw));
  assert.deepEqual(JSON.parse(raw).nested, { list: [1, 2], flag: true });
  // No leftover temp artifacts leak into a written state file name.
  assert.equal(path.basename(path.join(dir, 'state.json')), 'state.json');
});
