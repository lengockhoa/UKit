import fs from 'node:fs/promises';
import path from 'node:path';

const UKIT_ENTRIES = [
  'ukit/.ukit/backups/',
  'ukit/.ukit/history/',
  '.codex/',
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
      `${MARKER_START.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s\\S]*?${MARKER_END.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`,
    );
    const existingBlock = content.match(blockPattern)?.[0];
    if (existingBlock === newBlock) {
      return false; // already up to date
    }
    const updated = content.replace(blockPattern, newBlock);
    await fs.writeFile(gitignorePath, updated, 'utf8');
    return true;
  }

  // No marker block — check if entries are already present (e.g., from template)
  const missing = UKIT_ENTRIES.filter((e) => !content.includes(e));
  if (missing.length === 0) {
    return false;
  }

  // Append marker block with missing entries
  const block = ['', newBlock, ''].join('\n');
  await fs.writeFile(gitignorePath, content.trimEnd() + '\n' + block, 'utf8');
  return true;
}
