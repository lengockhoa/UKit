import fs from 'node:fs/promises';
import path from 'node:path';
import { escapeRegExp, writeFileAtomic } from './fileOps.js';

const UKIT_ENTRIES = [
  '.cache/',
  '.antigravity/',
  '.claude/',
  '.codex/',
  '.ukit/',
  'opencode.json',
  'AGENTS.md',
  'CLAUDE.md',
  'docs/STATUS.md',
  'docs/TASKS.md',
  '.claude/ukit/.ukit/',
  '.claude/ukit/permission-usage.json',
  '.claude/ukit/permission-audit.log',
  '.codex/settings.local.json',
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
  const activeLines = content
    .split('\n')
    .map((l) => l.trim())
    .filter((trimmed) => trimmed && !trimmed.startsWith('#') && !trimmed.startsWith('!'));
  const missing = UKIT_ENTRIES.filter((e) => !activeLines.some((l) => l.includes(e)));
  if (missing.length === 0) {
    return false;
  }

  // Append marker block with missing entries
  const block = ['', newBlock, ''].join('\n');
  await writeFileAtomic(gitignorePath, content.trimEnd() + '\n' + block);
  return true;
}

/**
 * Remove the UKit-managed block from .gitignore.
 * Called by uninstall to leave the project in a clean state.
 * @returns {boolean} true if the block was found and removed
 */
export async function removeGitignoreBlock(projectRoot) {
  const gitignorePath = path.join(projectRoot, '.gitignore');

  let content = '';
  try {
    content = await fs.readFile(gitignorePath, 'utf8');
  } catch {
    return false; // no .gitignore — nothing to remove
  }

  if (!content.includes(MARKER_START)) {
    return false; // no UKit block present
  }

  // Walk lines and excise the block plus any leading blank line that
  // ensureGitignore appended before the marker.
  const lines = content.split('\n');
  const result = [];
  let inBlock = false;

  for (const line of lines) {
    if (line === MARKER_START) {
      inBlock = true;
      // Remove the blank separator line that ensureGitignore prepended.
      if (result.length > 0 && result[result.length - 1] === '') {
        result.pop();
      }
      continue;
    }
    if (inBlock) {
      if (line === MARKER_END) {
        inBlock = false;
      }
      continue;
    }
    result.push(line);
  }

  const joined = result.join('\n').trimEnd();
  await writeFileAtomic(gitignorePath, joined ? joined + '\n' : '');
  return true;
}
