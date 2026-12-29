import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

import { writeFileAtomic, withFileLock } from '../core/fileOps.js';

const HOOK_NAMES = ['post-commit', 'post-merge', 'post-checkout'];
const BEGIN = '# UKit index auto-refresh (begin)';
const END = '# UKit index auto-refresh (end)';
// The record that UKit created a hook file: it travels with the file, and only a file still exactly this is deleted.
const CREATED_HOOK = '#!/bin/sh\n# Created by UKit.\n';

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
    // A linked hook is the owner's file elsewhere: a rename over it would replace the link.
    const found = await fs.lstat(hookPath).catch(() => null);
    if (found?.isSymbolicLink()) {
      console.log(`[UKit] ${hookPath} is a link, so it was left alone: UKit's index refresh does not run from it.`);
      continue;
    }

    const result = await withFileLock(hookPath, async () => {
      const existing = await readHook(hookPath);

      // The block is shell code: in a node/python hook it is a syntax error that breaks the user's hook.
      // An earlier install may have put it there, so take it out again.
      if (existing && !isShellHook(existing)) {
        if (hasCompleteManagedBlock(existing)) await writeHook(hookPath, removeManagedBlocks(existing));
        return 'skipped';
      }

      const next = placeManagedBlock(existing || (found ? '#!/bin/sh\n' : CREATED_HOOK));
      if (next === existing) return 'unchanged';
      await writeHook(hookPath, next);
      // A new hook is made executable; an owner's keeps its mode, also when that keeps git from running it.
      if (!found) await fs.chmod(hookPath, 0o755);
      else if (process.platform !== 'win32' && !(found.mode & 0o111)) {
        console.log(`[UKit] ${hookPath} is not executable, so git does not run it, UKit's index refresh included. Its mode was kept.`);
      }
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
      const existing = await readHook(hookPath);
      if (!existing || !hasCompleteManagedBlock(existing)) return 'unchanged';

      const next = removeManagedBlockFragments(existing);
      await writeHook(hookPath, next.trim().length === 0 ? '#!/bin/sh\n' : next);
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

// Uninstall: only untouched UKit blocks in this project's own regular hook files. A linked hook is the owner's
// arrangement, and a hooks folder outside the project (shared hooksPath, another worktree's repo) may serve others.
export async function removeIndexRefreshBlocksForUninstall({ projectRoot }) {
  const hooksDir = resolveHooksDir(projectRoot);
  const real = (p) => fs.realpath(p).catch(() => null);
  const [root, dir] = await Promise.all([real(projectRoot), real(hooksDir)]);
  if (!root || !dir) return;
  const inside = dir.startsWith(`${root}${path.sep}`);
  const left = [];

  for (const hookName of HOOK_NAMES) {
    const hookPath = path.join(dir, hookName);
    const existing = await readHook(hookPath);
    const inner = existing.split(BEGIN).slice(1).map((part) => part.split(END));
    const ours = inside && await fs.lstat(hookPath).then((st) => st.isFile(), () => false)
      && inner.every(([body, after]) => after !== undefined
        && body.split(/\r?\n/).every((line) => line === '' || OUR_LINES.has(line)));
    if (!ours) {
      if (inner.length > 0) left.push(hookPath);
      continue;
    }
    const next = removeManagedBlocks(existing);
    if (next === CREATED_HOOK) await fs.rm(hookPath, { force: true });
    else if (next !== existing) await writeHook(hookPath, next);
  }

  if (left.length > 0) {
    console.log(`[UKit] UKit's index block stays in ${left.join(', ')} (edited, linked, or outside this project's own hooks); delete the lines between its markers if unwanted.`);
  }
}

function buildManagedBlock() {
  return [
    BEGIN,
    // A subshell: its `exit`s and variables must not reach the owner's script, which may
    // run before or after it, and the status it was entered with is handed back.
    '(',
    'UKIT_STATUS=$?',
    'ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || exit "$UKIT_STATUS"',
    'SCRIPT="$ROOT/.claude/ukit/index/refresh-index.mjs"',
    '[ -f "$SCRIPT" ] || exit "$UKIT_STATUS"',
    // C90-17: never run the rebuild synchronously inside a git operation — the
    // refresh is backgrounded (`&`) and armed with the same UKIT_HOOK_DEADLINE_MS
    // convention other UKit hooks use. The sleeper kills the node child if it
    // wedges (stalled mount, pathological enumeration); the env var also reaches
    // the child so a deadline-aware script can exit cleanly first.
    // Non-numeric or empty env values are sanitized to the default (same
    // ''|*[!0-9]* guard as completion-gate.sh) — otherwise `sleep $((...))`
    // aborts the killer subshell and the refresh runs unbounded.
    'case "${UKIT_HOOK_DEADLINE_MS:-}" in \'\'|*[!0-9]*) UKIT_HOOK_DEADLINE_MS=30000 ;; esac',
    'export UKIT_HOOK_DEADLINE_MS',
    'node "$SCRIPT" >/dev/null 2>&1 &',
    'UKIT_REFRESH_PID=$!',
    // The killer sleeps past the deadline before signaling, so the PID was
    // captured before the delay — a recycled PID is only at risk in the narrow
    // window after node exits, and `kill -0` closes most of it (kills the
    // signal if our child is already gone; a recycled PID reused in-window is
    // a documented theoretical residual).
    '( sleep $((UKIT_HOOK_DEADLINE_MS / 1000 + 1)) 2>/dev/null; kill -0 "$UKIT_REFRESH_PID" 2>/dev/null && kill -9 "$UKIT_REFRESH_PID" 2>/dev/null ) </dev/null >/dev/null 2>&1 &',
    'exit "$UKIT_STATUS"',
    ')',
    END,
  ].join('\n');
}

// No shebang counts as shell; a shebang must name sh, bash, dash, zsh, ksh or ash.
function isShellHook(content) {
  if (content.includes('\0')) return false; // a compiled hook
  return !content.startsWith('#!') || /^#![^\n]*[/\\ \t](?:ba|da|z|k|a)?sh(?:\.exe)?(?:[ \t\r]|\n|$)/i.test(content);
}

// The block goes at the end, where the owner's own PATH setup still applies to `node`. A hook that
// can stop before its end (exit, exec, errexit, a husky wrapper) would never reach it there, so it
// goes to the top instead (see `topOffset`). A false positive only moves the block up.
function canStopEarly(content) {
  if (/^#![^\n]*[ \t]-[a-zA-Z]*e/.test(content)) return true;
  return content.split('\n').some((line) => {
    const code = line.trim();
    if (code.startsWith('#')) return false;
    return /(?:^|[;&|{}()]|\b(?:then|else|do)\s)\s*(?:exit|exec(?!\s+\d*[<>]))(?![\w-])/.test(code)
      || /^set\s+(?:-[a-zA-Z]*e|-o\s+errexit)/.test(code)
      || /^(?:\.|source)\s.*(?:husky|\/h["']?$)/.test(code);
  });
}

// What a hook does to find `node`; husky 8's `husky.sh` also re-runs the whole hook, so a block
// above it would start the refresh twice.
const PATH_SETUP = /\bPATH=|(?:^|&&|;)\s*(?:\.|source)\s|\beval\s+["']?\$\(/;

// Where a block that cannot go at the end goes: below the shebang and the owner's leading PATH
// setup, never inside an `if`/`case`/loop/function, and never below a line that can stop the hook.
function topOffset(own) {
  let offset = own.startsWith('#!') ? (own.indexOf('\n') + 1 || own.length) : 0;
  let errexit = /^#![^\n]*[ \t]-[a-zA-Z]*e/.test(own);
  let best = offset;
  let depth = 0;
  let setup = false;
  for (const line of own.slice(offset).split(/(?<=\n)/)) {
    offset += line.length;
    const code = line.trim().replace(/(^|\s)#.*$/, '');
    if (/^set\s+(?:-[a-zA-Z]*e|-o\s+errexit)/.test(code)) errexit = true;
    if (/(?:^|[;&|{}()]|\b(?:then|else|do)\s)\s*(?:exit|exec(?!\s+\d*[<>]))(?![\w-])/.test(code)) break;
    const sources = /^(?:\.|source)\s.*(?:husky|\/h["']?$)/.test(code);
    if (sources && !/husky\.sh/.test(code)) break;
    if (PATH_SETUP.test(code)) setup = true;
    // Under errexit any other command can end the hook.
    else if (errexit && depth === 0 && code && !/^(?:set|export|unset|if|[A-Za-z_]\w*=)\b/.test(code)) break;
    const words = code.replace(/"[^"]*"|'[^']*'/g, '');
    depth += (words.match(/(?:^|[;&|]\s*)(?:if|case|for|while|until)\b|\{(?=\s|$)/g) || []).length;
    depth -= (words.match(/(?:^|[;&|]\s*)(?:fi|esac|done)\b|(?:^|;)\s*\}/g) || []).length;
    if (setup && depth <= 0 && !/(?:\\|&&|\|\|?)$/.test(code)) {
      best = offset;
      setup = false;
    }
  }
  return best;
}

/** `content` with exactly one current block, placed so that it runs. */
function placeManagedBlock(content) {
  const block = buildManagedBlock();
  const own = removeManagedBlockFragments(content);
  const early = canStopEarly(own);
  const top = early ? topOffset(own) : 0;

  // Already current and reachable: leave it where the owner has it.
  if (content.includes(`${block}\n`) || content.endsWith(block)) {
    const atTop = content.startsWith(`${own.slice(0, top)}${block}`);
    if (content.split(BEGIN).length === 2 && (!early || atTop)) return content;
  }

  // Without a final newline the block gets none either, so removal restores the exact bytes.
  const open = own.length > 0 && !own.endsWith('\n');
  if (!early) return open ? `${own}\n${block}` : `${own}\n${block}\n`;
  const head = own.slice(0, top);
  if (head && !head.endsWith('\n')) return `${head}\n${block}`;
  return `${head}${block}\n${own.slice(top)}`;
}

function hasCompleteManagedBlock(content) {
  const beginIndex = content.indexOf(BEGIN);
  const endIndex = content.indexOf(END, beginIndex + BEGIN.length);
  return beginIndex >= 0 && endIndex > beginIndex;
}

// Removes each block and only the newlines written with it; every other byte stays.
function removeManagedBlocks(content) {
  let out = content;
  for (;;) {
    const first = out.indexOf(BEGIN);
    const end = first < 0 ? -1 : out.indexOf(END, first + BEGIN.length);
    if (end < 0) return out;
    // The BEGIN nearest to the END: an earlier one lost its END, and the lines after it are the owner's.
    const start = out.lastIndexOf(BEGIN, end);
    const tail = out.slice(end + END.length);
    const rest = tail.replace(/^\r?\n/, '');
    let head = out.slice(0, start);
    // Appended form: a blank separator line, or (no final newline) the newline closing the last line.
    if (rest === '' && (tail === '' || /\n\r?\n$/.test(head))) head = head.replace(/\r?\n$/, '');
    out = head + rest;
  }
}

// Complete blocks, then what is left of a damaged one: a lone BEGIN takes only the lines
// a UKit build wrote, so that the owner's script below it survives.
function removeManagedBlockFragments(content) {
  let inFragment = false;
  return removeManagedBlocks(content)
    .split(/(?<=\n)/)
    .filter((line, i, lines) => {
      const code = line.replace(/\r?\n$/, '');
      if (code === BEGIN || code === END) {
        inFragment = code === BEGIN;
        return false;
      }
      // A lone `(` is also how an owner opens a subshell: it is ours only when our next line follows it.
      inFragment = inFragment && OUR_LINES.has(code) && (code !== '(' || OUR_LINES.has(lines[i + 1]?.replace(/\r?\n$/, '')));
      return !inFragment;
    })
    .join('');
}

// Every line a UKit build has written inside the block: only these, to the byte, are removed from a damaged one.
const OUR_LINES = new Set([
  ...buildManagedBlock().split('\n'),
  'ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || exit 0',
  '[ -f "$SCRIPT" ] || exit 0',
  'UKIT_HOOK_DEADLINE_MS="${UKIT_HOOK_DEADLINE_MS:-30000}"',
  'case "$UKIT_HOOK_DEADLINE_MS" in \'\'|*[!0-9]*) UKIT_HOOK_DEADLINE_MS=30000 ;; esac',
  '( sleep $((UKIT_HOOK_DEADLINE_MS / 1000 + 1)) 2>/dev/null; kill -9 "$UKIT_REFRESH_PID" 2>/dev/null ) </dev/null >/dev/null 2>&1 &',
  'node "$SCRIPT" >/dev/null 2>&1 || true',
]);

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

// latin1 maps every byte to one character and back, so the owner's text survives in any encoding.
async function readHook(filePath) {
  try {
    return await fs.readFile(filePath, 'latin1');
  } catch {
    return '';
  }
}

async function writeHook(filePath, content) {
  await writeFileAtomic(filePath, Buffer.from(content, 'latin1'));
}
