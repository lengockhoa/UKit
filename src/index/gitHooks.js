import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

import { escapeRegExp, writeFileAtomic, withFileLock } from '../core/fileOps.js';

const HOOK_NAMES = ['post-commit', 'post-merge', 'post-checkout'];
const BEGIN = '# UKit index auto-refresh (begin)';
const END = '# UKit index auto-refresh (end)';

export async function installIndexRefreshHooks({ projectRoot }) {
  const hooksDir = resolveHooksDir(projectRoot);
  await ensureHooksDir(hooksDir);

  let installed = 0;
  let unchanged = 0;
  let skipped = 0;

  for (const hookName of HOOK_NAMES) {
    const hookPath = path.join(hooksDir, hookName);
    // C90-20: serialize the read-modify-write — two ukit processes touching the
    // same hook file interleave without a lock, and writeFileAtomic's tmp+rename
    // guarantees a crash mid-write never publishes a torn hook to git.
    const result = await withFileLock(hookPath, async () => {
      const existing = await readTextOrEmpty(hookPath);
      const base = existing || '#!/bin/sh\n';

      // C91-007 review fix: a COMPLETE block is only 'unchanged' when its content
      // matches the current generated block byte-for-byte. Pre-C90-17 installs
      // produced a complete but synchronous, deadline-free block — marker-only
      // detection would keep counting it 'unchanged' forever and the deadline
      // fix would never reach exactly the users who already installed.
      // The block is shell code: appended to a node/python hook it is a syntax error that breaks the user's hook.
      // An earlier install may have done that, so take it out again.
      if (existing && !isShellHook(existing)) {
        if (hasCompleteManagedBlock(existing)) await writeFileAtomic(hookPath, `${removeManagedBlock(existing).trimEnd()}\n`);
        return 'skipped';
      }

      const existingBlock = extractManagedBlock(base);
      const wanted = buildManagedBlock();
      if (existingBlock === wanted) return 'unchanged';

      const cleanedBase = removeManagedBlockFragments(base);
      const next = `${cleanedBase.trimEnd()}\n\n${wanted}\n`;
      await writeFileAtomic(hookPath, next);
      await fs.chmod(hookPath, 0o755);
      return 'installed';
    });

    if (result === 'installed') installed += 1;
    else if (result === 'skipped') skipped += 1;
    else unchanged += 1; // includes lock-wait-expired (dropped mutation, journaled)
  }

  return {
    hookNames: HOOK_NAMES,
    installed,
    unchanged,
    ...(skipped > 0 ? { skipped } : {}),
  };
}

export async function removeIndexRefreshHooks({ projectRoot }) {
  const hooksDir = resolveHooksDir(projectRoot);
  await ensureHooksDir(hooksDir);

  let removed = 0;
  let unchanged = 0;

  for (const hookName of HOOK_NAMES) {
    const hookPath = path.join(hooksDir, hookName);
    const result = await withFileLock(hookPath, async () => {
      const existing = await readTextOrEmpty(hookPath);
      if (!existing || !hasCompleteManagedBlock(existing)) return 'unchanged';

      const next = removeManagedBlock(existing);
      const cleaned = next.trim().length === 0 ? '#!/bin/sh\n' : `${next.trimEnd()}\n`;
      await writeFileAtomic(hookPath, cleaned);
      await fs.chmod(hookPath, 0o755);
      return 'removed';
    });

    if (result === 'removed') removed += 1;
    else unchanged += 1;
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
    // C90-17: never run the rebuild synchronously inside a git operation — the
    // refresh is backgrounded (`&`) and armed with the same UKIT_HOOK_DEADLINE_MS
    // convention other UKit hooks use. The sleeper kills the node child if it
    // wedges (stalled mount, pathological enumeration); the env var also reaches
    // the child so a deadline-aware script can exit cleanly first.
    // Non-numeric or empty env values are sanitized to the default (same
    // ''|*[!0-9]* guard as completion-gate.sh) — otherwise `sleep $((...))`
    // aborts the killer subshell and the refresh runs unbounded.
    'case "$UKIT_HOOK_DEADLINE_MS" in \'\'|*[!0-9]*) UKIT_HOOK_DEADLINE_MS=30000 ;; esac',
    'export UKIT_HOOK_DEADLINE_MS',
    'node "$SCRIPT" >/dev/null 2>&1 &',
    'UKIT_REFRESH_PID=$!',
    // The killer sleeps past the deadline before signaling, so the PID was
    // captured before the delay — a recycled PID is only at risk in the narrow
    // window after node exits, and `kill -0` closes most of it (kills the
    // signal if our child is already gone; a recycled PID reused in-window is
    // a documented theoretical residual).
    '( sleep $((UKIT_HOOK_DEADLINE_MS / 1000 + 1)) 2>/dev/null; kill -0 "$UKIT_REFRESH_PID" 2>/dev/null && kill -9 "$UKIT_REFRESH_PID" 2>/dev/null ) </dev/null >/dev/null 2>&1 &',
    END,
  ].join('\n');
}

// No shebang counts as shell; a shebang must name sh, bash, dash, zsh, ksh or ash.
function isShellHook(content) {
  return !content.startsWith('#!') || /^#![^\n]*[/\\ \t](?:ba|da|z|k|a)?sh(?:\.exe)?(?:[ \t\r]|\n|$)/i.test(content);
}

/**
 * Extract the complete managed block (BEGIN..END inclusive), or null when the
 * block is absent, partial, or the markers are misordered.
 */
function extractManagedBlock(content) {
  const beginIndex = content.indexOf(BEGIN);
  if (beginIndex < 0) return null;
  const endIndex = content.indexOf(END, beginIndex + BEGIN.length);
  if (endIndex < 0) return null;
  return content.slice(beginIndex, endIndex + END.length);
}

function hasCompleteManagedBlock(content) {
  const beginIndex = content.indexOf(BEGIN);
  const endIndex = content.indexOf(END, beginIndex + BEGIN.length);
  return beginIndex >= 0 && endIndex > beginIndex;
}

function removeManagedBlock(content) {
  const pattern = new RegExp(`${escapeRegExp(BEGIN)}[\\s\\S]*?${escapeRegExp(END)}\\n?`, 'g');
  return content.replace(pattern, '').replace(/\n{3,}/g, '\n\n');
}

function removeManagedBlockFragments(content) {
  const lines = content.split('\n');
  const kept = [];
  let skipping = false;

  for (const line of lines) {
    if (line === BEGIN) {
      skipping = true;
      continue;
    }

    if (line === END) {
      skipping = false;
      continue;
    }

    if (!skipping) {
      kept.push(line);
    }
  }

  return kept.join('\n').replace(/\n{3,}/g, '\n\n');
}

/**
 * C90-03: resolve the hooks dir through git, never from `.git` layout — linked
 * worktrees have a `.git` FILE and `core.hooksPath` relocates the dir entirely.
 * `git rev-parse --git-path hooks` honors both. Output may be relative (resolved
 * against the cwd we spawned in = projectRoot) or absolute. Falls back to the
 * classic `<root>/.git/hooks` when git isn't usable in this root, preserving
 * the pre-C90 behavior for stub fixtures.
 */
function resolveHooksDir(projectRoot) {
  try {
    const result = spawnSync('git', ['rev-parse', '--git-path', 'hooks'], {
      cwd: projectRoot,
      encoding: 'utf8',
      timeout: 5000,
      maxBuffer: 64 * 1024,
    });
    const resolved = (result.stdout ?? '').trim();
    if (!result.error && result.status === 0 && resolved) {
      return path.isAbsolute(resolved) ? resolved : path.resolve(projectRoot, resolved);
    }
  } catch {
    // git unavailable — fall through to the legacy path
  }
  return path.join(projectRoot, '.git', 'hooks');
}

async function ensureHooksDir(hooksDir) {
  try {
    const stat = await fs.stat(hooksDir);
    if (!stat.isDirectory()) {
      throw new Error();
    }
  } catch {
    throw new Error(`No git hooks directory found at ${hooksDir}. Run this inside a git project.`);
  }
}

async function readTextOrEmpty(filePath) {
  try {
    return await fs.readFile(filePath, 'utf8');
  } catch {
    return '';
  }
}

