import fs from 'node:fs';
import path from 'node:path';

// Fake vendor-style key built at runtime so no secret-shaped literal sits in the repo.
export const FAKE_KEY = ['sk', 'ant', 'api03', 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEF'].join('-');

export function loadFixtures() {
  const raw = fs.readFileSync(path.join(import.meta.dirname, '../fixtures/rescue/errors.json'), 'utf8');
  return JSON.parse(raw.replace('@@KEY@@', FAKE_KEY));
}
