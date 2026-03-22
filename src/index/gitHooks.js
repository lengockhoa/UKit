import fs from 'node:fs/promises';
import path from 'node:path';

const HOOK_NAMES = ['post-commit', 'post-merge', 'post-checkout'];
const BEGIN = '# UKit index auto-refresh (begin)';
const END = '# UKit index auto-refresh (end)';

export async function installIndexRefreshHooks({ projectRoot }) {
  const hooksDir = path.join(projectRoot, '.git', 'hooks');
  await ensureHooksDir(hooksDir);

  let installed = 0;
  let unchanged = 0;

  for (const hookName of HOOK_NAMES) {
    const hookPath = path.join(hooksDir, hookName);
    const existing = await readTextOrEmpty(hookPath);
    const base = existing || '#!/bin/sh\n';

    if (hasManagedBlock(base)) {
      unchanged += 1;
      continue;
    }

    const next = `${base.trimEnd()}\n\n${buildManagedBlock()}\n`;
    await fs.writeFile(hookPath, next, { mode: 0o755 });
    await fs.chmod(hookPath, 0o755);
    installed += 1;
  }

  return {
    hookNames: HOOK_NAMES,
    installed,
    unchanged,
  };
}

export async function removeIndexRefreshHooks({ projectRoot }) {
  const hooksDir = path.join(projectRoot, '.git', 'hooks');
  await ensureHooksDir(hooksDir);

  let removed = 0;
  let unchanged = 0;

  for (const hookName of HOOK_NAMES) {
    const hookPath = path.join(hooksDir, hookName);
    const existing = await readTextOrEmpty(hookPath);
    if (!existing || !hasManagedBlock(existing)) {
      unchanged += 1;
      continue;
    }

    const next = removeManagedBlock(existing);
    const cleaned = next.trim().length === 0 ? '#!/bin/sh\n' : `${next.trimEnd()}\n`;
    await fs.writeFile(hookPath, cleaned, { mode: 0o755 });
    await fs.chmod(hookPath, 0o755);
    removed += 1;
  }

  return {
    hookNames: HOOK_NAMES,
    removed,
    unchanged,
  };
}

function buildManagedBlock() {
  return [
    BEGIN,
    'ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || exit 0',
    'SCRIPT="$ROOT/.claude/ukit/index/refresh-index.mjs"',
    '[ -f "$SCRIPT" ] || exit 0',
    'node "$SCRIPT" >/dev/null 2>&1 || true',
    END,
  ].join('\n');
}

function hasManagedBlock(content) {
  return content.includes(BEGIN) && content.includes(END);
}

function removeManagedBlock(content) {
  const pattern = new RegExp(`${escapeRegExp(BEGIN)}[\\s\\S]*?${escapeRegExp(END)}\\n?`, 'g');
  return content.replace(pattern, '').replace(/\n{3,}/g, '\n\n');
}

function escapeRegExp(input) {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function ensureHooksDir(hooksDir) {
  try {
    const stat = await fs.stat(hooksDir);
    if (!stat.isDirectory()) {
      throw new Error();
    }
  } catch {
    throw new Error('No .git/hooks directory found. Run this inside a git project.');
  }
}

async function readTextOrEmpty(filePath) {
  try {
    return await fs.readFile(filePath, 'utf8');
  } catch {
    return '';
  }
}

