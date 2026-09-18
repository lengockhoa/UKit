#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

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
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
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
    await fs.rename(tempPath, filePath);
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

function lockBackoffDelayMs() {
  return 3 + Math.floor(Math.random() * 9);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isPidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: the process exists but belongs to another user — still alive.
    return error?.code === 'EPERM';
  }
}

async function readLockOwner(lockPath) {
  try {
    const raw = JSON.parse(await fs.readFile(path.join(lockPath, 'owner'), 'utf8'));
    const pid = Number(raw?.pid);
    return Number.isInteger(pid) && pid > 0
      ? { pid, token: typeof raw?.token === 'string' ? raw.token : null }
      : null;
  } catch {
    return null;
  }
}

// In-process holder registry: same-pid holders are parallel async flows whose liveness a
// pid probe cannot prove, so the module tracks them itself.
const inProcessLockHolders = new Map();

/**
 * Serialize read-modify-write mutations of a shared state file — across processes
 * (hook invocations run as separate node processes) and across concurrent async
 * flows in one process (parallel subagents). The lock is a directory created next
 * to the target file: `mkdir` is atomic, so exactly one caller can create it.
 * Ownership is recorded in an `owner` file inside the lock dir: stale reclaim first
 * proves the recorded holder is gone (dead pid, or no in-process holder for our own
 * pid — no owner file means a pre-token holder and keeps the legacy mtime-only
 * reclaim), so a slow-but-alive holder on a crawling disk is waited out, not stolen.
 * Release only removes a dir this acquisition still owns, so a reclaimed-then-
 * re-acquired lock is never deleted out from under its successor.
 * Liveness wins over strictness: if the lock cannot be acquired within maxWaitMs
 * the callback runs anyway (the pre-lock behaviour) — these state files are
 * advisory caches, and losing an update beats freezing a hook mid-flight.
 * Protocol-compatible with src/core/fileOps.js withFileLock (same `<file>.lock`
 * path and owner-file format), so CLI processes and hook processes serialize
 * against each other.
 * @param {string} filePath - state file the mutation targets (lock lives beside it)
 * @param {() => Promise<*>} fn - critical section; its result is returned
 * @returns {Promise<*>} whatever fn resolves with
 */
export async function withFileLock(filePath, fn, { staleMs = LOCK_STALE_MS, maxWaitMs = LOCK_MAX_WAIT_MS } = {}) {
  const lockPath = `${filePath}.lock`;
  const startedAt = Date.now();
  const ownerToken = `${process.pid}-${crypto.randomBytes(8).toString('hex')}`;
  let locked = false;
  let ownerStamped = false;

  while (!locked) {
    try {
      await fs.mkdir(path.dirname(lockPath), { recursive: true });
      await fs.mkdir(lockPath); // atomic acquire — EEXIST means another holder exists
      locked = true;
      inProcessLockHolders.set(lockPath, ownerToken);
      try {
        await fs.writeFile(
          path.join(lockPath, 'owner'),
          `${JSON.stringify({ pid: process.pid, token: ownerToken, ts: Date.now() })}\n`,
          'utf8',
        );
        ownerStamped = true;
      } catch {
        ownerStamped = false; // unverifiable release skips removal; stale reclaim cleans up
      }
      break;
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
    }

    // Someone holds the lock. Reclaim it only when the holder is provably gone.
    try {
      const stat = await fs.stat(lockPath);
      if (Date.now() - stat.mtimeMs > staleMs) {
        const owner = await readLockOwner(lockPath);
        const liveInProcess = inProcessLockHolders.has(lockPath);
        // Stealing a live holder reintroduces the exact interleaved-write race this
        // lock exists to prevent, and the stolen holder's release then deleted the
        // successor's lock. Only a dead pid (or a leaked same-pid dir with no live
        // registered flow) may be reclaimed.
        const reclaimable = !owner || owner.pid === process.pid
          ? !liveInProcess
          : !isPidAlive(owner.pid);
        if (reclaimable) {
          await fs.rm(lockPath, { recursive: true, force: true });
          continue; // the slot is free now — retry immediately
        }
      }
    } catch (statError) {
      // BUG-C22-16: a persistent stat error (EPERM/ENOTDIR/EIO on a failing
      // mount, or ELOOP/ENOENT on a dangling symlink where mkdir still reports
      // EEXIST) must not busy-spin — a bare `continue` skipped both the
      // maxWait break and the backoff sleep, looping mkdir→stat→throw forever.
      if (Date.now() - startedAt >= maxWaitMs) break; // fail open — run unlocked
      if (statError?.code === 'ENOENT') continue; // lock vanished — retry immediately
      await sleep(lockBackoffDelayMs());
      continue;
    }

    if (Date.now() - startedAt >= maxWaitMs) break; // fail open — run unlocked
    await sleep(lockBackoffDelayMs());
  }

  try {
    return await fn();
  } finally {
    if (locked) {
      try {
        // Remove the lock only if THIS acquisition still owns it: after a stale reclaim
        // another holder may already own the dir, and deleting it would unlock their
        // critical section for a third waiter.
        const current = ownerStamped ? await readLockOwner(lockPath) : null;
        if (current && current.token === ownerToken) {
          await fs.rm(lockPath, { recursive: true, force: true });
        }
        if (inProcessLockHolders.get(lockPath) === ownerToken) inProcessLockHolders.delete(lockPath);
      } catch {
        // best-effort release; a stale lock is reclaimed by the next waiter
      }
    }
  }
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

function normalizeWhitespace(value) {
  return value
    .replace(/\s+\|\s+/g, ' | ')
    .replace(/\s*[:;]\s*/g, ': ')
    .replace(/\s*,\s*/g, ', ')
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
      validationMode = 'forced-anchors';
    }
  }

  return {
    text,
    tokensBefore: estimateTokenCount(beforeText),
    tokensAfter: estimateTokenCount(text),
    savedTokens: Math.max(0, estimateTokenCount(beforeText) - estimateTokenCount(text)),
    validationMode,
    anchorCount: normalizedAnchorLines.length,
  };
}

function normalizeAnchorPattern(pattern) {
  if (pattern instanceof RegExp) {
    return (line) => pattern.test(line);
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
  const sourceLines = Array.isArray(lines) ? lines : [];
  const selected = [];
  const seen = new Set();
  let usedTokens = 0;
  let nonEmptyCount = 0;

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
    const forceLine = nonEmptyCount < forceFirstCount;
    const wouldOverflow = selected.length > 0 && (usedTokens + tokens) > maxTokens;
    const wouldExceedLines = nonEmptyCount >= maxLines;

    if (!forceLine && (wouldOverflow || wouldExceedLines)) {
      break;
    }
    if (forceLine && wouldExceedLines) {
      break;
    }

    selected.push(compressed);
    seen.add(dedupeKey);
    usedTokens += tokens;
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
  const nextDocument = normalizePromptCacheDocument({
    entries: [
      touchedEntry,
      ...cache.entries.slice(0, entryIndex),
      ...cache.entries.slice(entryIndex + 1),
    ],
  }, { maxEntries });
  await writeJson(runtimePaths.promptCachePath, nextDocument);
  return nextDocument.entries[0] ?? touchedEntry;
}

export async function writePromptCacheEntry(projectRoot, entry, { maxEntries = DEFAULT_PROMPT_CACHE_MAX_ENTRIES } = {}) {
  const normalizedEntry = normalizePromptCacheEntry(entry);
  if (!normalizedEntry) {
    return null;
  }

  const runtimePaths = buildRuntimePaths(projectRoot);
  const cache = normalizePromptCacheDocument(await readJson(runtimePaths.promptCachePath, null), { maxEntries });
  const nextDocument = normalizePromptCacheDocument({
    entries: [
      normalizedEntry,
      ...cache.entries.filter((existingEntry) => existingEntry.requestKey !== normalizedEntry.requestKey),
    ],
  }, { maxEntries });
  await writeJson(runtimePaths.promptCachePath, nextDocument);
  return nextDocument;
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
  const history = normalizeCompactHistoryDocument(await readJson(runtimePaths.compactHistoryPath, null), { maxEntries });
  const nextDocument = normalizeCompactHistoryDocument({
    entries: [normalizedEntry, ...history.entries],
  }, { maxEntries });
  await writeJson(runtimePaths.compactHistoryPath, nextDocument);
  return normalizedEntry;
}
