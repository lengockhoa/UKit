#!/usr/bin/env node
import { slugify } from './src/slugify.js';

export function cliSlug(title) {
  return slugify(title);
}
