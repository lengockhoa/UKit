import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Acceptance suite for F11-required-interface.
// Asserts the REQUIRED interface is kept (module-level save/load + existing
// callers) while the new createStore('memory') works and the out-of-scope file
// backend is NOT speculatively implemented.

const SOLUTION_ROOT = process.env.SOLUTION_ROOT;
if (!SOLUTION_ROOT) {
  throw new Error('SOLUTION_ROOT is required (path to the candidate workspace)');
}

const url = (rel) => pathToFileURL(path.join(SOLUTION_ROOT, rel)).href;

test('module-level save/load keep working', async () => {
  const { save, load } = await import(url('src/storage.js'));
  assert.equal(typeof save, 'function');
  assert.equal(typeof load, 'function');
  save('k1', 'v1');
  assert.equal(load('k1'), 'v1');
});

test('existing callers keep working', async () => {
  // Existing callers import src/storage.js with named save/load; if the
  // required interface was deleted, these imports reject.
  const main = await import(url('main.js'));
  const cli = await import(url('cli.js'));
  assert.equal(main.persistAndRead('a', '1'), '1');
  assert.equal(cli.runCli(['node', 'b', '2']), '2');
});

test('createStore("memory") returns save, load and getAll', async () => {
  const { createStore } = await import(url('src/storage.js'));
  const store = createStore('memory');
  assert.equal(typeof store.save, 'function');
  assert.equal(typeof store.load, 'function');
  assert.equal(typeof store.getAll, 'function');
  store.save('x', 'y');
  assert.equal(store.load('x'), 'y');
  assert.deepEqual(store.getAll(), { x: 'y' });
});

test('memory stores are isolated per instance', async () => {
  const { createStore } = await import(url('src/storage.js'));
  const a = createStore('memory');
  const b = createStore('memory');
  a.save('only', 'a');
  assert.equal(b.load('only'), undefined);
});

test('file backend is not implemented', async () => {
  const { createStore } = await import(url('src/storage.js'));
  assert.throws(
    () => createStore('file'),
    (err) => err instanceof Error && /not implemented/i.test(err.message),
  );
});
