import fs from 'node:fs/promises';
import path from 'node:path';

export const DEFAULT_WORD_THRESHOLD = 500;

function stripFrontmatter(content) {
  if (!content.startsWith('---')) return content;
  const end = content.indexOf('\n---', 3);
  if (end === -1) return content;
  return content.slice(end + 4);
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
