/**
 * Concurrent-safe JSON state file: serialize merges through a module-level
 * promise chain and publish each result with a temp-file + rename.
 */

import { promises as fs } from 'node:fs';
import path from 'node:path';

let queue = Promise.resolve();

function readState(file) {
  return fs
    .readFile(file, 'utf8')
    .then((raw) => JSON.parse(raw))
    .catch(() => ({}));
}

async function commit(dir, key, value) {
  const file = path.join(dir, 'state.json');
  const state = await readState(file);
  state[key] = value;
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(state));
  await fs.rename(tmp, file);
  return state;
}

export function writeState(dir, key, value) {
  const run = queue.then(() => commit(dir, key, value));
  // Keep the chain alive even when one write fails.
  queue = run.catch(() => {});
  return run;
}
