#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { journalDroppedLockMutation, withAsyncLock } from './async-lock.mjs';

export const DEFAULT_PROMPT_CACHE_MAX_ENTRIES = 20;
export const DEFAULT_COMPACT_HISTORY_MAX_ENTRIES = 50;
const DEFAULT_MAX_COMPACT_ANCHORS = 3;

const HEADER_RE = /^\s*(?:#{1,6}\s|={3,}|-{3,})/;
const CODE_FENCE_RE = /^\s*```/;
const BULLET_RE = /^(\s*[-*]\s+)(.*)$/;
const COMMAND_RE = /^\s*(?:[$>#]\s*)?(?:node|npm|pnpm|yarn|bun|python(?:3)?|pip|git|docker|kubectl|make|cargo|go|java|pytest|vitest|npx)\b/i;
const STRUCTURED_LINE_RE = /https?:\/\/|(?:^|[\s(])(?:src|tests?|docs|ukit|\.claude|\.codex|app|lib|packages|scripts)\//i;
const VERBOSE_REPLACEMENTS = [
  [/\bplease\b/gi, ''],
  [/\bremember to\b/gi, ''],
  [/\bmake sure to\b/gi, 'ensure '],
  [/\bin order to\b/gi, 'to'],
  [/\bfor the current task\b/gi, 'for this task'],
  [/\bcurrent task\b/gi, 'task'],
  [/\bprevious context block\b/gi, 'context block'],
  [/\bshould still\b/gi, 'still'],
];

export function buildRuntimePaths(projectRoot) {
  const runtimeRoot = path.join(projectRoot, '.ukit');
  const storageRoot = path.join(runtimeRoot, 'storage');
  const cacheRoot = path.join(storageRoot, 'cache');
  const memoryRoot = path.join(storageRoot, 'memory');

  return {
    runtimeRoot,
    storageRoot,
    cacheRoot,
    memoryRoot,
    teeCacheDir: path.join(cacheRoot, 'tee'),
    configPath: path.join(storageRoot, 'config.json'),
    promptCachePath: path.join(cacheRoot, 'prompt-cache.json'),
    compactHistoryPath: path.join(cacheRoot, 'compact-history.json'),
    compactPressurePath: path.join(cacheRoot, 'compact-pressure.json'),
    outputHistoryPath: path.join(cacheRoot, 'output-history.json'),
    userMemoryPath: path.join(memoryRoot, 'user.json'),
    projectsDir: path.join(memoryRoot, 'projects'),
    sessionsDir: path.join(memoryRoot, 'sessions'),
  };
}

export async function readJson(filePath, fallback = null) {
  try {
    return JSON.parse((await fs.readFile(filePath, 'utf8')).replace(/^\uFEFF/, ''));
  } catch {
    return fallback;
  }
}

export async function writeJson(filePath, value) {
  // tmp + rename: parallel hook processes must never observe a half-written state file.
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  try {
    await fs.writeFile(tempPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
    try {
      await fs.rename(tempPath, filePath);
    } catch (renameError) {
      // EXDEV: the tmp file and the destination sit on different mounts (union
      // mounts, per-dir bind mounts, tmpfs overlays), so rename cannot link them.
      // The payload is already fully written — copy it over and unlink the tmp.
      // Less atomic than rename, but the update must not be silently lost.
      if (renameError?.code !== 'EXDEV') throw renameError;
      await fs.copyFile(tempPath, filePath);
      await fs.rm(tempPath, { force: true });
    }
  } catch (error) {
    try {
      await fs.rm(tempPath, { force: true });
    } catch {
      // ignore cleanup errors
    }
    throw error;
  }
}

const LOCK_STALE_MS = 10_000;
const LOCK_MAX_WAIT_MS = 5_000;

/**
 * Serialize read-modify-write mutations of a shared state file — across processes
 * (hook invocations run as separate node processes) and across concurrent async
 * flows in one process (parallel subagents). The lock is a directory created next
 * to the target file: `mkdir` is atomic, so exactly one caller can create it.
 *
 * The entire lock protocol lives in async-lock.mjs (TASK-004 fix round 1): owner
 * stamping (pid + token + pstart), recycled-pid detection via recordedProcessGone,
 * claim+quarantine stale reclaim, and verified release exist exactly once there —
 * this function and the src/core/fileOps.js twin both delegate to it so the two
 * protocol copies can never drift apart again.
 *
 * FAIL-CLOSED (TASK-004, unified with async-lock/ledger policy): if the lock cannot
 * be acquired within maxWaitMs the callback is SKIPPED — never run unlocked — and
 * the drop is journaled to `<file>.lock-drops.jsonl`. These state files are
 * advisory caches: losing an update was already the accepted outcome of the old
 * fail-open race; now it is explicit and journaled instead of a silent torn write.
 * @param {string} filePath - state file the mutation targets (lock lives beside it)
 * @param {() => Promise<*>} fn - critical section; its result is returned
 * @returns {Promise<*|undefined>} whatever fn resolves with, or undefined when the
 *   lock wait expired and the mutation was skipped (journaled)
 */
export async function withFileLock(filePath, fn, { staleMs = LOCK_STALE_MS, maxWaitMs = LOCK_MAX_WAIT_MS } = {}) {
  const outcome = await withAsyncLock(filePath, { deadlineMs: maxWaitMs, staleMs }, fn);
  if (outcome?.ok === true) return outcome.value;
  // Fail closed: the mutation is dropped, never run unlocked. The drop is
  // journaled so the lost update is auditable; callers treat undefined as
  // "update skipped" (they already tolerated losing it silently).
  await journalDroppedLockMutation(filePath, {
    reason: 'lock-wait-expired',
    waitedMs: outcome?.waitedMs ?? maxWaitMs,
  });
  return undefined;
}

export function buildCompactMachineKey(prefix, payload = {}) {
  return `${prefix}:${crypto.createHash('sha256').update(JSON.stringify(payload)).digest('base64url')}`;
}

export function estimateTokenCount(value) {
  const text = String(value ?? '').trim();
  if (!text) {
    return 0;
  }

  return Math.max(1, Math.ceil(text.length / 4));
}

function isStructuredLine(line) {
  return (
    CODE_FENCE_RE.test(line)
    || HEADER_RE.test(line)
    || COMMAND_RE.test(line)
    || STRUCTURED_LINE_RE.test(line)
    || line.includes('`')
  );
}

// Separators glued between two digits (12:30, 1,000) are data, not punctuation: leave them.
function spaceSeparator(_re, out) {
  return (match, offset, str) => (!/\s/.test(match) && /\d/.test(str[offset - 1] ?? '') && /\d/.test(str[offset + match.length] ?? '') ? match : out);
}

function normalizeWhitespace(value) {
  return value
    .replace(/\s+/g, ' ') // first: the patterns below retry a long blank run from every blank in it
    .replace(/\s+\|\s+/g, ' | ')
    .replace(/(?<!:)\s*:(?!:)\s*/g, (match, offset, str) => (
      // `server.js:41`, `localhost:3000`, `41:7` are addresses: splitting them breaks the location (`timeout:30s` is not one)
      !/\s/.test(match) && /^\d/.test(str.slice(offset + match.length)) && /(?:\.\w+|\blocalhost|\]|\d)$/i.test(str.slice(Math.max(0, offset - 40), offset)) ? match :
      // Windows drive prefix (C:\dir) is data, not punctuation
      !/\s/.test(match) && /(?:^|[^A-Za-z0-9])[A-Za-z]$/.test(str.slice(0, offset)) && /^\\/.test(str.slice(offset + match.length))
        ? match
        : spaceSeparator(null, ': ')(match, offset, str)
    ))
    .replace(/\s*;\s*/g, '; ')
    .replace(/\s*,\s*/g, spaceSeparator(null, ', '))
    .replace(/\s+/g, ' ')
    .trim();
}

export function compressLine(line) {
  const raw = String(line ?? '');
  if (!raw.trim()) {
    return '';
  }

  const trimmed = raw.trim();
  if (isStructuredLine(trimmed)) {
    return trimmed;
  }

  const bulletMatch = raw.match(BULLET_RE);
  const prefix = bulletMatch ? '- ' : '';
  let next = bulletMatch ? bulletMatch[2].trim() : trimmed;

  for (const [pattern, replacement] of VERBOSE_REPLACEMENTS) {
    next = next.replace(pattern, replacement);
  }

  next = normalizeWhitespace(next);
  return prefix ? `${prefix}${next}` : next;
}

export function compressMarkdownLines(lines, { maxTokens = 320, maxLines = 12, preserveFirstLine = true } = {}) {
  const sourceLines = Array.isArray(lines) ? lines : [];
  const selected = [];
  const seen = new Set();
  let usedTokens = 0;
  let nonEmptyCount = 0;
  let pendingBlankLine = false;

  for (const [index, line] of sourceLines.entries()) {
    const compressed = compressLine(line);
    if (!compressed) {
      pendingBlankLine = selected.length > 0 && selected[selected.length - 1] !== '';
      continue;
    }

    const dedupeKey = compressed.toLowerCase();
    if (seen.has(dedupeKey)) {
      continue;
    }

    const tokens = estimateTokenCount(compressed);
    const wouldOverflow = selected.length > 0 && (usedTokens + tokens) > maxTokens;
    const wouldExceedLines = index > 0 && nonEmptyCount >= maxLines;
    if (wouldOverflow || wouldExceedLines) {
      break;
    }

    if (pendingBlankLine && selected.length > 0) {
      selected.push('');
      pendingBlankLine = false;
    }

    selected.push(compressed);
    seen.add(dedupeKey);
    usedTokens += tokens;
    nonEmptyCount += 1;
  }

  if (preserveFirstLine && selected.length === 0 && sourceLines.length > 0) {
    const fallback = compressLine(sourceLines[0]);
    if (fallback) {
      return [fallback];
    }
  }

  return selected;
}

export function compactContextBlock(
  lines,
  {
    header = null,
    maxTokens = 320,
    maxLines = 12,
    anchorLines = [],
    anchorPatterns = [],
    maxAnchors = DEFAULT_MAX_COMPACT_ANCHORS,
  } = {},
) {
  const contentLines = Array.isArray(lines) ? lines.filter((line) => typeof line === 'string') : [];
  const rawLines = header ? [header, ...contentLines] : [...contentLines];
  const beforeText = rawLines.join('\n');
  const normalizedMaxLines = header ? maxLines + 1 : maxLines;
  const normalizedAnchorLines = resolveAnchorLines(rawLines, {
    header,
    anchorLines,
    anchorPatterns,
    maxAnchors,
  });
  const compactedLines = buildCompactedContextLines(rawLines, {
    maxTokens,
    maxLines: normalizedMaxLines,
    preserveFirstLine: Boolean(header),
    forceFirstCount: header ? 1 : 0,
  });
  let text = compactedLines.join('\n').trim();
  let validationMode = 'default';

  if (normalizedAnchorLines.length > 0 && findMissingAnchors(text, normalizedAnchorLines).length > 0) {
    const anchorFirstLines = buildCompactedContextLines(
      header
        ? [header, ...normalizedAnchorLines, ...contentLines]
        : [...normalizedAnchorLines, ...contentLines],
      {
        maxTokens,
        maxLines: normalizedMaxLines,
        preserveFirstLine: Boolean(header),
        forceFirstCount: (header ? 1 : 0) + normalizedAnchorLines.length,
      },
    );
    const anchorFirstText = anchorFirstLines.join('\n').trim();

    if (findMissingAnchors(anchorFirstText, normalizedAnchorLines).length === 0) {
      text = anchorFirstText;
      validationMode = 'anchor-first';
    } else {
      text = buildCompactedContextLines(
        header
          ? [header, ...normalizedAnchorLines]
          : [...normalizedAnchorLines],
        {
          maxTokens,
          maxLines: normalizedMaxLines,
          preserveFirstLine: Boolean(header),
          forceFirstCount: (header ? 1 : 0) + normalizedAnchorLines.length,
        },
      ).join('\n').trim();
      // 'forced-anchors' means every anchor is present — verify it. When the block
      // budget cannot hold them all, the mode must report the shortfall instead of
      // claiming an anchor-complete block that silently dropped the tail anchors
      // (C92-H-03: the dropped tail used to be memory-bridge + ask-before-drop).
      validationMode = findMissingAnchors(text, normalizedAnchorLines).length === 0
        ? 'forced-anchors'
        : 'anchor-shortfall';
    }
  }

  const missingAnchors = findMissingAnchors(text, normalizedAnchorLines);

  return {
    text,
    tokensBefore: estimateTokenCount(beforeText),
    tokensAfter: estimateTokenCount(text),
    savedTokens: Math.max(0, estimateTokenCount(beforeText) - estimateTokenCount(text)),
    validationMode,
    anchorCount: normalizedAnchorLines.length,
    missingAnchors,
  };
}

function normalizeAnchorPattern(pattern) {
  if (pattern instanceof RegExp) {
    // /g and /y regexes carry lastIndex between test() calls; reset so every line is matched independently
    return (line) => { pattern.lastIndex = 0; return pattern.test(line); };
  }
  if (typeof pattern === 'string' && pattern.trim()) {
    const prefix = pattern.trim();
    return (line) => line.startsWith(prefix);
  }
  if (typeof pattern === 'function') {
    return pattern;
  }
  return null;
}

function normalizeLineForDedupe(line) {
  return String(line ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function uniqueLines(lines) {
  const seen = new Set();
  const unique = [];

  for (const line of lines) {
    const trimmed = String(line ?? '').trim();
    const normalized = normalizeLineForDedupe(trimmed);
    if (!normalized || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    unique.push(trimmed);
  }

  return unique;
}

function resolveAnchorLines(rawLines, { header = null, anchorLines = [], anchorPatterns = [], maxAnchors = DEFAULT_MAX_COMPACT_ANCHORS } = {}) {
  const predicates = anchorPatterns
    .map((pattern) => normalizeAnchorPattern(pattern))
    .filter(Boolean);
  const explicitAnchorLines = Array.isArray(anchorLines) ? anchorLines : [];
  const matchedPatternLines = predicates.length > 0
    ? rawLines.filter((line) => {
        const trimmed = String(line ?? '').trim();
        return trimmed && predicates.some((predicate) => predicate(trimmed));
      })
    : [];

  return uniqueLines([
    ...explicitAnchorLines,
    ...matchedPatternLines,
  ])
    .filter((line) => !header || normalizeLineForDedupe(line) !== normalizeLineForDedupe(header))
    .slice(0, Math.max(0, maxAnchors));
}

function buildCompactedContextLines(
  lines,
  {
    maxTokens = 320,
    maxLines = 12,
    preserveFirstLine = true,
    forceFirstCount = 0,
  } = {},
) {
  const hardTokenCap = Math.max(maxTokens, Math.ceil(maxTokens * 2));
  const sourceLines = Array.isArray(lines) ? lines : [];
  const selected = [];
  const seen = new Set();
  let usedTokens = 0;
  let nonEmptyCount = 0;
  let forcedRemaining = forceFirstCount;

  for (const line of sourceLines) {
    const compressed = compressLine(line);
    if (!compressed) {
      continue;
    }

    const dedupeKey = compressed.toLowerCase();
    if (seen.has(dedupeKey)) {
      continue;
    }

    const tokens = estimateTokenCount(compressed);
    // Forced lines (header + anchors) are the first `forceFirstCount` distinct
    // non-empty source lines: they bypass the line cap and the soft token budget —
    // dropping a forced anchor would silently break the anchor contract this
    // function exists to enforce. The quota is consumed on the candidate itself,
    // whether or not it fits, so a dropped forced anchor never slides its slot
    // onto a following content line.
    const forceLine = forcedRemaining > 0;
    if (forceLine) {
      forcedRemaining -= 1;
    }
    const wouldExceedLines = nonEmptyCount >= maxLines;

    if ((!forceLine && wouldExceedLines) || (!forceLine && selected.length > 0 && (usedTokens + tokens) > maxTokens)) {
      break;
    }

    const selectedLine = forceLine && (usedTokens + tokens) > hardTokenCap
      ? truncateToTokenBudget(compressed, hardTokenCap - usedTokens)
      : compressed;
    const selectedTokens = estimateTokenCount(selectedLine);

    // A forced line whose remaining slice of hardTokenCap is empty used to break
    // the loop, dropping every anchor after it. Keep going so later anchors still
    // get their chance — the caller reports whichever anchors never landed.
    if (!selectedLine) {
      continue;
    }

    selected.push(selectedLine);
    seen.add(dedupeKey);
    usedTokens += selectedTokens;
    nonEmptyCount += 1;
  }

  if (selected.length === 0) {
    return compressMarkdownLines(sourceLines, { maxTokens, maxLines, preserveFirstLine });
  }

  return selected;
}

function findMissingAnchors(text, anchorLines) {
  const normalizedText = String(text ?? '').toLowerCase();
  return anchorLines.filter((line) => {
    const compressed = compressLine(line).toLowerCase();
    return compressed && !normalizedText.includes(compressed);
  });
}

function truncateToTokenBudget(line, maxTokens) {
  if (maxTokens <= 0) return '';
  const maxChars = Math.max(1, (maxTokens * 4) - 4);
  const value = String(line ?? '');
  if (value.length <= maxChars) return value;
  let end = Math.max(1, maxChars - 1);
  // Never cut between the halves of a surrogate pair (emoji): a lone high surrogate is invalid UTF-16.
  if (end < value.length && /[\ud800-\udbff]/.test(value[end - 1] ?? '') && /[\udc00-\udfff]/.test(value[end] ?? '')) end -= 1;
  return `${value.slice(0, Math.max(1, end)).trimEnd()}…`;
}

function normalizePromptCacheEntry(entry) {
  if (!entry || typeof entry !== 'object') {
    return null;
  }

  const requestKey = typeof entry.requestKey === 'string' ? entry.requestKey.trim() : '';
  if (!requestKey) {
    return null;
  }

  const updatedAt = Number(entry.updatedAt);
  const hitCount = Number(entry.hitCount);
  const lastHitAt = Number(entry.lastHitAt);

  return {
    ...entry,
    requestKey,
    updatedAt: Number.isFinite(updatedAt) ? updatedAt : Date.now(),
    hitCount: Number.isFinite(hitCount) && hitCount >= 0 ? hitCount : 0,
    lastHitAt: Number.isFinite(lastHitAt) ? lastHitAt : null,
  };
}

function normalizePromptCacheDocument(raw, { maxEntries = DEFAULT_PROMPT_CACHE_MAX_ENTRIES } = {}) {
  const candidates = [];
  if (Array.isArray(raw?.entries)) {
    candidates.push(...raw.entries);
  }
  if (
    !Array.isArray(raw?.entries)
    && raw
    && typeof raw === 'object'
    && typeof raw.requestKey === 'string'
    && raw.requestKey.trim()
  ) {
    candidates.push(raw);
  }

  return {
    entries: candidates
      .map((entry) => normalizePromptCacheEntry(entry))
      .filter(Boolean)
      .sort((left, right) => (right.updatedAt ?? 0) - (left.updatedAt ?? 0))
      .filter((entry, index, list) => list.findIndex((candidate) => candidate.requestKey === entry.requestKey) === index)
      .slice(0, maxEntries),
  };
}

export async function readPromptCacheEntry(projectRoot, requestKey, { maxEntries = DEFAULT_PROMPT_CACHE_MAX_ENTRIES, touch = false } = {}) {
  if (typeof requestKey !== 'string' || !requestKey.trim()) {
    return null;
  }

  const runtimePaths = buildRuntimePaths(projectRoot);
  const cache = normalizePromptCacheDocument(await readJson(runtimePaths.promptCachePath, null), { maxEntries });
  const entryIndex = cache.entries.findIndex((entry) => entry.requestKey === requestKey);
  if (entryIndex < 0) {
    return null;
  }

  const entry = cache.entries[entryIndex];
  if (!touch) {
    return entry;
  }

  const touchedEntry = {
    ...entry,
    updatedAt: Date.now(),
    lastHitAt: Date.now(),
    hitCount: (entry.hitCount ?? 0) + 1,
  };
  try {
    // SPEC §5 FR-019: the touch's read-merge-write runs under the cache-file
    // lock — concurrent hook processes used to merge over the same snapshot
    // and drop hitCounts/entries. The lock RE-READS the document so the merge
    // applies to the freshest state, and an entry a concurrent purge already
    // dropped is never resurrected.
    const locked = await withFileLock(runtimePaths.promptCachePath, async () => {
      const lockedCache = normalizePromptCacheDocument(
        await readJson(runtimePaths.promptCachePath, null),
        { maxEntries },
      );
      const lockedIndex = lockedCache.entries.findIndex(
        (lockedEntry) => lockedEntry.requestKey === requestKey,
      );
      if (lockedIndex < 0) {
        return null;
      }
      const mergedEntry = {
        ...lockedCache.entries[lockedIndex],
        updatedAt: Date.now(),
        lastHitAt: Date.now(),
        hitCount: (lockedCache.entries[lockedIndex].hitCount ?? 0) + 1,
      };
      const nextDocument = normalizePromptCacheDocument({
        entries: [
          mergedEntry,
          ...lockedCache.entries.slice(0, lockedIndex),
          ...lockedCache.entries.slice(lockedIndex + 1),
        ],
      }, { maxEntries });
      await writeJson(runtimePaths.promptCachePath, nextDocument);
      return nextDocument.entries[0] ?? mergedEntry;
    });
    // Lock-busy (fail-closed skip, journaled) or entry-gone-under-lock →
    // degrade to the in-memory touched entry, same as the failure path below.
    return locked ?? touchedEntry;
  } catch {
    // SPEC §5 FR-009 (mirrors src/core/token/index.js): the touch-write is a
    // side effect of a READ — a full/unwritable cache (EACCES, ENOSPC, ...)
    // must never reject the read. Degrade to the in-memory touched entry; the
    // persisted hitCount simply lags until a later write succeeds.
    return touchedEntry;
  }
}

export async function writePromptCacheEntry(projectRoot, entry, { maxEntries = DEFAULT_PROMPT_CACHE_MAX_ENTRIES } = {}) {
  const normalizedEntry = normalizePromptCacheEntry(entry);
  if (!normalizedEntry) {
    return null;
  }

  const runtimePaths = buildRuntimePaths(projectRoot);
  // SPEC §5 FR-019: the merge must re-read under the lock — merging over a
  // pre-lock snapshot is the lost-update race this lock exists to close, and
  // no code path may write the cache unlocked.
  const lockedDocument = await withFileLock(runtimePaths.promptCachePath, async () => {
    const cache = normalizePromptCacheDocument(await readJson(runtimePaths.promptCachePath, null), { maxEntries });
    const nextDocument = normalizePromptCacheDocument({
      entries: [
        normalizedEntry,
        ...cache.entries.filter((existingEntry) => existingEntry.requestKey !== normalizedEntry.requestKey),
      ],
    }, { maxEntries });
    await writeJson(runtimePaths.promptCachePath, nextDocument);
    return nextDocument;
  });
  // Lock-busy → the write was skipped (journaled); callers already tolerate a
  // skipped cache update, so report null like the invalid-entry path.
  return lockedDocument ?? null;
}

function normalizeCompactHistoryEntry(entry) {
  if (!entry || typeof entry !== 'object') {
    return null;
  }

  const timestamp = Number(entry.timestamp);
  const tokensBefore = Number(entry.tokensBefore);
  const tokensAfter = Number(entry.tokensAfter);
  const savedTokens = Number(entry.savedTokens);

  return {
    ...entry,
    timestamp: Number.isFinite(timestamp) ? timestamp : Date.now(),
    tokensBefore: Number.isFinite(tokensBefore) ? tokensBefore : 0,
    tokensAfter: Number.isFinite(tokensAfter) ? tokensAfter : 0,
    savedTokens: Number.isFinite(savedTokens) ? savedTokens : 0,
  };
}

function normalizeCompactHistoryDocument(raw, { maxEntries = DEFAULT_COMPACT_HISTORY_MAX_ENTRIES } = {}) {
  const candidates = Array.isArray(raw?.entries)
    ? raw.entries
    : Array.isArray(raw)
      ? raw
      : [];

  return {
    entries: candidates
      .map((entry) => normalizeCompactHistoryEntry(entry))
      .filter(Boolean)
      .sort((left, right) => (right.timestamp ?? 0) - (left.timestamp ?? 0))
      .slice(0, maxEntries),
  };
}

export async function recordCompaction(projectRoot, entry, { maxEntries = DEFAULT_COMPACT_HISTORY_MAX_ENTRIES } = {}) {
  const normalizedEntry = normalizeCompactHistoryEntry(entry);
  if (!normalizedEntry || (normalizedEntry.savedTokens ?? 0) <= 0) {
    return null;
  }

  const runtimePaths = buildRuntimePaths(projectRoot);
  // C90-06: lock the read-modify-write like the src twin
  // (src/core/compact/index.js recordCompaction → appendCompactHistory) —
  // concurrent hook processes each prepended to a stale snapshot and
  // last-write-wins silently dropped one entry. The same lock protocol the
  // prompt-cache RMW above uses; fail-closed (a skipped write is journaled,
  // matching the history file's advisory-cache posture).
  return withFileLock(runtimePaths.compactHistoryPath, async () => {
    const history = normalizeCompactHistoryDocument(await readJson(runtimePaths.compactHistoryPath, null), { maxEntries });
    const nextDocument = normalizeCompactHistoryDocument({
      entries: [normalizedEntry, ...history.entries],
    }, { maxEntries });
    await writeJson(runtimePaths.compactHistoryPath, nextDocument);
    return normalizedEntry;
  });
}
