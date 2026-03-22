import fs from 'node:fs/promises';
import path from 'node:path';
import { escapeRegExp, writeFileAtomic } from './fileOps.js';

const UKIT_ENTRIES = [
  '.claude/ukit/.ukit/',
];

const MARKER_START = '# UKit generated (do not edit)';
const MARKER_END = '# /UKit';

export async function ensureGitignore(projectRoot) {
  const gitignorePath = path.join(projectRoot, '.gitignore');

  let content = '';
  try {
    content = await fs.readFile(gitignorePath, 'utf8');
  } catch {
    // no .gitignore yet
  }

  const newBlock = [
    MARKER_START,
    ...UKIT_ENTRIES,
    MARKER_END,
  ].join('\n');

  if (content.includes(MARKER_START)) {
    // Replace existing UKit block with current entries
    const blockPattern = new RegExp(
      `${escapeRegExp(MARKER_START)}[\\s\\S]*?${escapeRegExp(MARKER_END)}`,
    );
    const existingBlock = content.match(blockPattern)?.[0];
    if (existingBlock === newBlock) {
      return false; // already up to date
    }
    const updated = content.replace(blockPattern, newBlock);
    await writeFileAtomic(gitignorePath, updated);
    return true;
  }

  // No marker block — check if entries are already present as active (non-comment) lines.
  // Must filter out comment lines to avoid false-negatives like "# placeholder .claude/ukit/.ukit/"
  // matching the entry check and incorrectly skipping the block insertion.
  const activeLines = content.split('\n').filter((l) => l.trim() && !l.trim().startsWith('#'));
  const missing = UKIT_ENTRIES.filter((e) => !activeLines.some((l) => l.includes(e)));
  if (missing.length === 0) {
    return false;
  }

  // Append marker block with missing entries
  const block = ['', newBlock, ''].join('\n');
  await writeFileAtomic(gitignorePath, content.trimEnd() + '\n' + block);
  return true;
}
