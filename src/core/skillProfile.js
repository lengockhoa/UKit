import fs from 'node:fs/promises';
import path from 'node:path';

export const DEFAULT_WORD_THRESHOLD = 500;

function stripFrontmatter(content) {
  if (!content.startsWith('---')) return content;
  const close = /\r?\n---[ \t]*(?:\r?\n|$)/.exec(content.slice(3));
  if (!close) return content;
  return content.slice(3 + close.index + close[0].length);
}

function countWords(text) {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

export async function profileSkills(skillsDir, { threshold = DEFAULT_WORD_THRESHOLD } = {}) {
  let entries;
  try {
    entries = await fs.readdir(skillsDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const results = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const skillFile = path.join(skillsDir, entry.name, 'SKILL.md');
    let content;
    try {
      content = await fs.readFile(skillFile, 'utf8');
    } catch {
      continue;
    }
    const wordCount = countWords(stripFrontmatter(content));
    results.push({
      name: entry.name,
      wordCount,
      status: wordCount > threshold ? 'over-budget' : 'ok',
    });
  }

  return results.sort((a, b) => b.wordCount - a.wordCount);
}
