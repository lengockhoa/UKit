#!/usr/bin/env node
import path from 'node:path';
import * as indexCore from './lib/index-core.mjs';
import {
  DEFAULT_RECENT_CACHE_MAX_ENTRIES,
  readRecentCacheEntry,
  writeRecentCacheEntry,
} from './cache-utils.mjs';
import { buildResolveContextRequestKey as buildRequestKey, collectPositionalArgs, getRootDir, readFlagValue, targetFromCwd, unique } from './lib/kit.mjs';
import { deriveHelperIntent, ensureFreshIndex, expandHelperContext } from './lib/context-cli.mjs';

const {
  resolveContext,
  getFileOutline,
} = indexCore;
const CONTEXT_DISPLAY_LIMIT = 2;
const CONTEXT_REASON_LIMIT = 2;
const OUTLINE_TOP_FILES_LIMIT = 3;
const OUTLINE_SYMBOLS_LIMIT = 12;

// A reader that stops early (`| head`) closes the pipe: that ends the run, it is not a crash.
process.stdout.on('error', (error) => {
  if (error.code !== 'EPIPE') throw error;
  process.exit(process.exitCode ?? 0);
});

const args = process.argv.slice(2);
const rootDir = getRootDir(args);
const targetFile = targetFromCwd(rootDir, readFlagValue(args, '--target'));
const taskType = readFlagValue(args, '--type');
const showOutline = !args.includes('--no-outline');
const intent = collectPositionalArgs(args, ['--root', '--target', '--type']);
const effectiveIntent = deriveHelperIntent({ intent, targetFile });

if (!intent && !targetFile) {
  console.error('Usage: node .claude/ukit/index/resolve-context.mjs "<intent>" [--target <file>] [--type trivial|simple|non-trivial]');
  process.exitCode = 1;
} else try {
  const indexGeneratedAtMs = await ensureFreshIndex({
    rootDir,
    logPrefix: 'context',
  });
  const cachePath = path.join(rootDir, '.claude', 'ukit', 'resolve-context-cache.json');
  const requestKey = buildRequestKey({
    indexGeneratedAtMs,
    intent: effectiveIntent,
    targetFile,
    taskType,
  });
  const cached = await readRecentCacheEntry(cachePath, requestKey, {
    maxEntries: DEFAULT_RECENT_CACHE_MAX_ENTRIES,
    touch: true,
  });
  const computedResult = cached?.result
    ?? await resolveContext({ rootDir, intent: effectiveIntent, targetFile, taskType });
  const result = expandHelperContext(computedResult);

  if (!cached) {
    await writeRecentCacheEntry(cachePath, {
      requestKey,
      updatedAt: Date.now(),
      result,
    }, {
      maxEntries: DEFAULT_RECENT_CACHE_MAX_ENTRIES,
    });
  }

  await printContextResult(result, { rootDir, showOutline });
  if (targetFile) await printEditHint({ rootDir, targetFile, intent });
}

catch (error) {
  console.error(error && error.message ? error.message : error);
  process.exit(1);
}

// Computed after (never inside) the result cache so memory edits are never stale.
async function printEditHint({ rootDir, targetFile, intent }) {
  try {
    const { editHintFor } = await import('../runtime/memory-lanes.mjs');
    let target = targetFile;
    if (path.isAbsolute(target)) {
      target = path.relative(path.resolve(rootDir), target).split(path.sep).join('/');
      if (!target || /^\.\.(?=$|[\\/])/.test(target) || path.isAbsolute(target)) return; // outside the project: silent
    }
    const hint = await editHintFor({ projectRoot: rootDir, target, query: intent, capture: true });
    if (hint.text) console.log(hint.text);
  } catch {
    // Hints are advisory; never fail the helper.
  }
}

async function printContextResult(result, { rootDir, showOutline } = {}) {
  console.log('[ukit:context]');
  console.log(`taskType: ${result.taskType}`);
  console.log(`budget: ${result.contextBudget.minFiles}-${result.contextBudget.maxFiles} files`);
  printContextGroup('primaryTargets', result.primaryTargets, result.explanations?.primaryTargets);
  if (showOutline) {
    for (const filePath of (result.primaryTargets ?? []).slice(0, OUTLINE_TOP_FILES_LIMIT)) {
      await printOutlineForFile(rootDir, filePath);
    }
  }
  printContextGroup('sharedAbstractions', result.sharedAbstractions, result.explanations?.sharedAbstractions);
  printContextGroup('analogFiles', result.analogFiles, result.explanations?.analogFiles);
  printContextGroup('relatedTests', result.relatedTests, result.explanations?.relatedTests);
  printContextGroup('styleFiles', result.styleFiles, result.explanations?.styleFiles);
}

async function printOutlineForFile(root, filePath) {
  if (typeof getFileOutline !== 'function') {
    return;
  }
  const outline = await getFileOutline({ rootDir: root, filePath, limit: Infinity });
  if (outline.length === 0) {
    return;
  }

  const shown = outline.slice(0, OUTLINE_SYMBOLS_LIMIT);
  const remaining = outline.length - shown.length;
  const labels = shown.map((item) => String(item.line));
  if (remaining > 0) {
    labels.push(`+${remaining}`);
  }
  const labelWidth = Math.max(...labels.map((label) => label.length)) + 1;

  console.log('   outline:');
  for (const item of shown) {
    console.log(`   ${String(item.line).padStart(labelWidth)}: ${item.signature ?? item.name}`);
  }
  if (remaining > 0) {
    console.log(`   ${`+${remaining}`.padStart(labelWidth)} more symbols`);
  }
}

function printContextGroup(label, filePaths = [], explanations = []) {
  console.log(`${label}: ${formatCompactDisplayList(filePaths)}`);

  const normalizedExplanations = uniqueContextExplanations(explanations);
  for (const item of normalizedExplanations.slice(0, CONTEXT_REASON_LIMIT)) {
    console.log(`  - ${item.filePath}: ${item.reason}`);
  }

  const remainingReasonCount = normalizedExplanations.length - Math.min(normalizedExplanations.length, CONTEXT_REASON_LIMIT);
  if (remainingReasonCount > 0) {
    console.log(`  - +${remainingReasonCount} more reasons`);
  }
}

function formatCompactDisplayList(values = [], limit = CONTEXT_DISPLAY_LIMIT) {
  const normalized = [...new Set((values ?? []).filter(Boolean))];
  if (normalized.length === 0) {
    return 'none';
  }

  const shown = normalized.slice(0, limit);
  const remaining = normalized.length - shown.length;
  return remaining > 0
    ? `${shown.join(', ')}, +${remaining} more`
    : shown.join(', ');
}

function uniqueContextExplanations(explanations = []) {
  const seen = new Set();
  const unique = [];

  for (const item of explanations ?? []) {
    const filePath = String(item?.filePath ?? '').trim();
    const reason = String(item?.reason ?? '').trim();
    if (!filePath && !reason) {
      continue;
    }

    const key = `${filePath}::${reason}`;
    if (seen.has(key)) {
      continue;
    }

    seen.add(key);
    unique.push({ filePath, reason });
  }

  return unique;
}
