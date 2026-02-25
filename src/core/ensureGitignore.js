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

  // Already has UKit block
  if (content.includes(MARKER_START)) {
    return false;
  }

  // Check which entries are missing
  const missing = UKIT_ENTRIES.filter((e) => !content.includes(e));
  if (missing.length === 0) {
    return false;
  }

  const block = [
    '',
    MARKER_START,
    ...missing,
    MARKER_END,
    '',
  ].join('\n');

  await fs.writeFile(gitignorePath, content.trimEnd() + '\n' + block, 'utf8');
  return true;
}
