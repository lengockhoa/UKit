import { save, load } from './src/storage.js';

// Existing caller #1 — must keep working after the new store is added.
export function persistAndRead(key, value) {
  save(key, value);
  return load(key);
}
