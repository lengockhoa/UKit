#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import * as indexCore from './lib/index-core.mjs';
import {
  DEFAULT_RECENT_CACHE_MAX_ENTRIES,
  readRecentCacheEntry,
  writeRecentCacheEntry,
} from './cache-utils.mjs';
import { deriveVerificationPlan, nestedCargoFingerprintEntries } from './verification-plan.mjs';
import { buildResolveContextRequestKey, buildVerifyContextRequestKey, collectPositionalArgs, getDeclaredPackageManager, getRootDir, readFlagValue, targetFromCwd, unique } from './lib/kit.mjs';
import { deriveHelperIntent, ensureFreshIndex, expandHelperContext } from './lib/context-cli.mjs';

const {
  resolveContext,
} = indexCore;
const VERIFY_COMMAND_DISPLAY_LIMIT = 2;
const VERIFY_REASON_DISPLAY_LIMIT = 2;
const VERIFY_NOTE_DISPLAY_LIMIT = 1;

const args = process.argv.slice(2);
const rootDir = getRootDir(args);
const targetFile = targetFromCwd(rootDir, readFlagValue(args, '--target'));
const taskType = readFlagValue(args, '--type');
const autonomyLevel = readFlagValue(args, '--autonomy') ?? 'balanced';
const intent = collectPositionalArgs(args, ['--root', '--target', '--type', '--autonomy']);
const effectiveIntent = deriveHelperIntent({ intent, targetFile });

if (!intent && !targetFile) {
  console.error('Usage: node .claude/ukit/index/verify-context.mjs "<intent>" [--target <file>] [--type trivial|simple|non-trivial]');
  process.exitCode = 1;
} else try {
  const indexGeneratedAtMs = await ensureFreshIndex({
    rootDir,
    logPrefix: 'verify',
  });
  const projectVerification = await readProjectVerificationFingerprint(rootDir, targetFile);
  const cachePath = path.join(rootDir, '.claude', 'ukit', 'verify-context-cache.json');
  const requestKey = buildVerifyContextRequestKey({
    indexGeneratedAtMs,
    projectFingerprint: projectVerification.fingerprint,
    intent: effectiveIntent,
    targetFile,
    taskType,
    autonomyLevel,
  });
  const cached = await readRecentCacheEntry(cachePath, requestKey, {
    maxEntries: DEFAULT_RECENT_CACHE_MAX_ENTRIES,
    touch: true,
  });
  const resolveContextCachePath = path.join(rootDir, '.claude', 'ukit', 'resolve-context-cache.json');
  const cachedContext = cached
    ? null
    : await readRecentCacheEntry(
        resolveContextCachePath,
        buildResolveContextRequestKey({
          indexGeneratedAtMs,
          intent: effectiveIntent,
          targetFile,
          taskType,
        }),
        {
          maxEntries: DEFAULT_RECENT_CACHE_MAX_ENTRIES,
        },
      );
  const plan = cached?.result
    ?? await deriveVerificationPlan({
      rootDir,
      intent: effectiveIntent,
      targetFile,
      taskType,
      contextResult: expandHelperContext(cachedContext?.result ?? null),
      fingerprintEntries: projectVerification.entries,
      pkg: projectVerification.pkg,
      autonomyLevel,
    });

  if (!cached) {
    await writeRecentCacheEntry(cachePath, {
      requestKey,
      updatedAt: Date.now(),
      result: plan,
    }, {
      maxEntries: DEFAULT_RECENT_CACHE_MAX_ENTRIES,
    });
  }

  printVerificationPlan(plan);
}

catch (error) {
  console.error(error && error.message ? error.message : error);
  process.exit(1);
}

async function readProjectVerificationFingerprint(rootDir, targetFile = null) {
  const entries = [];
  let pkg = null;

  try {
    const packageJsonPath = path.join(rootDir, 'package.json');
    const [raw, stat] = await Promise.all([
      fs.readFile(packageJsonPath, 'utf8'),
      fs.stat(packageJsonPath),
    ]);
    pkg = JSON.parse(raw.replace(/^\uFEFF/, ''));
    entries.push({
      filePath: 'package.json',
      size: stat.size,
      mtimeMs: stat.mtimeMs,
    });
  } catch {
    entries.push({
      filePath: 'package.json',
      size: null,
      mtimeMs: null,
    });
  }

  const trackedFiles = getDeclaredPackageManager(pkg)
    ? []
    : [
        'package-lock.json',
        'pnpm-lock.yaml',
        'yarn.lock',
        'bun.lockb',
        'bun.lock',
      ];
  // V5-16: Cargo policy files change the derived cargo commands (--locked,
  // cargo +<channel>), so they key the cached plan too.
  trackedFiles.push('Cargo.toml', 'Cargo.lock', 'rust-toolchain', 'rust-toolchain.toml');

  for (const relativePath of trackedFiles) {
    const absolutePath = path.join(rootDir, relativePath);
    try {
      const stat = await fs.stat(absolutePath);
      entries.push({
        filePath: relativePath,
        size: stat.size,
        mtimeMs: stat.mtimeMs,
      });
    } catch {
      entries.push({
        filePath: relativePath,
        size: null,
        mtimeMs: null,
      });
    }
  }
  // V5-16: nested crate manifests/locks/toolchains shape the cargo plan too (only walked for Rust work).
  if (entries.some((e) => e.filePath === 'Cargo.toml' && e.mtimeMs !== null) || /\.rs$/i.test(String(targetFile ?? ''))) {
    entries.push(...await nestedCargoFingerprintEntries(rootDir));
  }

  return {
    pkg,
    entries,
    fingerprint: JSON.stringify(entries),
  };
}

function printVerificationPlan(plan) {
  console.log('[ukit:verify]');
  console.log(`taskType: ${plan.taskType}`);
  console.log(`mode: ${plan.mode}`);
  console.log(`commands: ${formatCompactCommandDisplayList(plan.commands, VERIFY_COMMAND_DISPLAY_LIMIT)}`);
  // The compact line hides commands past the limit; a Rust plan names them, since the dependent-crate run comes last.
  if (plan.reasons?.includes('cargoProject') && plan.commands.length > VERIFY_COMMAND_DISPLAY_LIMIT) {
    console.log(`moreCommands: ${plan.commands.slice(VERIFY_COMMAND_DISPLAY_LIMIT).join(' | ')}`);
  }
  console.log(`fallback: ${formatCompactCommandDisplayList(plan.fallbackCommands, VERIFY_COMMAND_DISPLAY_LIMIT)}`);
  console.log(`reasons: ${formatCompactDisplayList(plan.reasons, VERIFY_REASON_DISPLAY_LIMIT)}`);
  if (plan.executionPolicy) {
    console.log(`policy: ${plan.executionPolicy.policyMode}`);
    console.log(`autoRunPrimary: ${plan.executionPolicy.shouldAutoRunPrimaryCommands ? 'yes' : 'no'}`);
    console.log(`autoRunFallbacks: ${plan.executionPolicy.shouldAutoRunFallbacks ? 'yes' : 'no'}`);
    console.log(`confirmBroad: ${plan.executionPolicy.requiresHumanConfirmationForBroadOrRisky ? 'yes' : 'no'}`);
  }
  if ((plan.notes ?? []).length > 0) {
    console.log(`notes: ${formatCompactNoteDisplayList(plan.notes, VERIFY_NOTE_DISPLAY_LIMIT)}`);
  }
}

function formatCompactDisplayList(values = [], limit = VERIFY_COMMAND_DISPLAY_LIMIT, separator = ', ') {
  const normalized = unique(values);
  if (normalized.length === 0) {
    return 'none';
  }

  const shown = normalized.slice(0, limit);
  const remaining = normalized.length - shown.length;
  return remaining > 0
    ? `${shown.join(separator)}${separator}+${remaining} more`
    : shown.join(separator);
}

function formatCompactNoteDisplayList(values = [], limit = VERIFY_NOTE_DISPLAY_LIMIT) {
  const normalized = unique(values)
    .map(compactVerificationDisplayNote)
    .filter(Boolean);

  return formatCompactDisplayList(normalized, limit, ' | ');
}

function formatCompactCommandDisplayList(values = [], limit = VERIFY_COMMAND_DISPLAY_LIMIT) {
  const normalized = unique(values);
  if (normalized.length === 0) {
    return 'none';
  }

  const sharedTargetFamily = deriveSharedTargetCommandFamily(normalized);
  if (!sharedTargetFamily) {
    return formatCompactDisplayList(normalized, limit);
  }

  const [firstTarget, ...remainingTargets] = sharedTargetFamily.targets;
  const firstCommand = `${sharedTargetFamily.prefix} ${firstTarget}`;
  const shownSiblingCount = Math.max(0, Math.min(remainingTargets.length, limit - 1));
  const shownSiblings = remainingTargets.slice(0, shownSiblingCount);
  const hiddenSiblingCount = remainingTargets.length - shownSiblings.length;

  if (shownSiblings.length === 0) {
    return hiddenSiblingCount > 0
      ? `${firstCommand} | same-command: +${hiddenSiblingCount} more`
      : firstCommand;
  }

  const siblingSummary = shownSiblings.join(', ');
  return hiddenSiblingCount > 0
    ? `${firstCommand} | same-command: ${siblingSummary}, +${hiddenSiblingCount} more`
    : `${firstCommand} | same-command: ${siblingSummary}`;
}

function deriveSharedTargetCommandFamily(commands = []) {
  if (commands.length < 2) {
    return null;
  }

  const parsed = commands.map(parseSharedTargetCommand);
  if (parsed.some((entry) => !entry)) {
    return null;
  }

  const prefix = parsed[0].prefix;
  if (!prefix || parsed.some((entry) => entry.prefix !== prefix)) {
    return null;
  }

  return {
    prefix,
    targets: parsed.map((entry) => entry.target),
  };
}

function parseSharedTargetCommand(command) {
  const normalized = String(command || '').trim();
  // A quoted argument may hold spaces; splitting it apart would print a broken command.
  if (!normalized || /['"]/.test(normalized)) {
    return null;
  }

  const parts = normalized.split(/\s+/);
  if (parts.length < 3) {
    return null;
  }

  const target = parts.at(-1);
  if (!isLikelyCommandTarget(target)) {
    return null;
  }

  const prefix = parts.slice(0, -1).join(' ').trim();
  return prefix
    ? { prefix, target }
    : null;
}

function isLikelyCommandTarget(value) {
  if (!value) {
    return false;
  }

  return value.startsWith('./')
    || value.startsWith('../')
    || value.startsWith('/')
    || value.includes('/')
    || /\.[a-z0-9]+$/i.test(value);
}

function compactVerificationDisplayNote(note) {
  const normalized = String(note || '').trim();
  if (!normalized) {
    return '';
  }

  if (normalized.startsWith('Run related tests first:')) {
    return `related-tests-first: ${normalized.slice('Run related tests first:'.length).trim()}`;
  }

  if (normalized.startsWith('Docs-focused change:')) {
    return 'docs-only: prefer docs syntax/format checks; broad tests not default';
  }

  if (normalized === 'Match verification effort to scope; no project test/lint/typecheck scripts were detected.') {
    return 'no test/lint/typecheck scripts detected; match verification effort to scope';
  }

  return normalized;
}

