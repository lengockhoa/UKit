import { normalizeText, isEmptyText } from './text.js';

export function parseTags(line) {
  if (isEmptyText(line)) return [];
  const tags = [];
  for (const raw of String(line).split(',')) {
    const tag = normalizeText(raw);
    if (tag === '' || tags.includes(tag)) continue;
    tags.push(tag);
  }
  return tags;
}
