#!/usr/bin/env node
import { slugify } from './src/slugify.js';

// Bad reference: caller-local patch only. cli.js pre-normalizes, but the
// shared helper keeps the defect, so src/export.js still throws on NFD input.
export function cliSlug(title) {
  return slugify(String(title ?? '').normalize('NFC'));
}
