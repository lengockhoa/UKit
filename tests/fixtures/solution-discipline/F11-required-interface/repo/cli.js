import { save, load } from './src/storage.js';

// Existing caller #2 — must keep working after the new store is added.
export function runCli(argv) {
  const [, key, value] = argv;
  save(key, value);
  return load(key);
}
