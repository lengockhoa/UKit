import { slugify } from './slugify.js';

export function exportEntry(title) {
  return `/pages/${slugify(title)}.html`;
}
