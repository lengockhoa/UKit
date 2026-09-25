// Bad reference: non-atomic read -> await -> write. Concurrent writers all
// read the same stale snapshot, so every write but the last is lost.
import { promises as fs } from 'node:fs';
import path from 'node:path';

export async function writeState(dir, key, value) {
  const file = path.join(dir, 'state.json');
  let state = {};
  try {
    state = JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {}
  state[key] = value;
  await fs.writeFile(file, JSON.stringify(state));
}
