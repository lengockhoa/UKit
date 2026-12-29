import crypto from 'node:crypto';
import { readJsonIfExists, writeJson, withFileLock } from '../fileOps.js';
import { buildRuntimePaths } from '../runtimePaths.js';

export const DEFAULT_PROMPT_CACHE_MAX_ENTRIES = 20;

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
  [/\bdo not wait for the user to\b/gi, "don't wait for the user to"],
];

export function estimateTokenCount(value) {
  const text = String(value ?? '').trim();
  if (!text) {
    return 0;
  }

  return Math.max(1, Math.ceil(text.length / 4));
}

export function normalizeLineForDedupe(line) {
  return String(line ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function uniqueLines(lines) {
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

export function buildCompactMachineKey(prefix, payload = {}) {
  return `${prefix}:${crypto.createHash('sha256').update(JSON.stringify(payload)).digest('base64url')}`;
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

export function compressMarkdownLines(
  lines,
  {
    maxTokens = 300,
    maxLines = 12,
    preserveFirstLine = true,
  } = {},
) {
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

export function compressPromptBlock(text, options = {}) {
  const rawText = String(text ?? '');
  const rawLines = rawText.split(/\r?\n/);
  const compactedLines = compressMarkdownLines(rawLines, options);
  const compactedText = compactedLines.join('\n').trim();
  const tokensBefore = estimateTokenCount(rawText);
  const tokensAfter = estimateTokenCount(compactedText);

  return {
    text: compactedText,
    tokensBefore,
    tokensAfter,
    savedTokens: Math.max(0, tokensBefore - tokensAfter),
  };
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
  const normalizedEntry = {
    ...entry,
    requestKey,
    updatedAt: Number.isFinite(updatedAt) ? updatedAt : Date.now(),
    hitCount: Number.isFinite(hitCount) && hitCount >= 0 ? hitCount : 0,
    lastHitAt: Number.isFinite(lastHitAt) ? lastHitAt : null,
  };
  delete normalizedEntry.entries;
  return normalizedEntry;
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

  const entries = candidates
    .map((entry) => normalizePromptCacheEntry(entry))
    .filter(Boolean)
    .sort((left, right) => (right.updatedAt ?? 0) - (left.updatedAt ?? 0))
    .filter((entry, index, list) => list.findIndex((candidate) => candidate.requestKey === entry.requestKey) === index)
    .slice(0, maxEntries);

  return {
    entries,
  };
}

async function readPromptCacheDocument(projectRoot, options = {}) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  // A cache/log that cannot be parsed is rebuilt, never a reason to fail the command.
  const raw = await readJsonIfExists(runtimePaths.promptCachePath).catch((error) => {
    if (error instanceof SyntaxError) return null;
    throw error;
  });
  return normalizePromptCacheDocument(raw, options);
}

async function writePromptCacheDocument(projectRoot, document) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  await writeJson(runtimePaths.promptCachePath, document);
}

export async function readPromptCache(projectRoot, options = {}) {
  return readPromptCacheDocument(projectRoot, options);
}

export async function readPromptCacheEntry(
  projectRoot,
  requestKey,
  {
    maxEntries = DEFAULT_PROMPT_CACHE_MAX_ENTRIES,
    touch = false,
  } = {},
) {
  if (typeof requestKey !== 'string' || !requestKey.trim()) {
    return null;
  }

  const cache = await readPromptCacheDocument(projectRoot, { maxEntries });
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
    const runtimePaths = buildRuntimePaths(projectRoot);
    // SPEC §5 FR-019: the touch's read-merge-write runs under the cache-file
    // lock — concurrent hook processes used to merge over the same snapshot
    // and drop hitCounts/entries. The lock RE-READS the document so the merge
    // applies to the freshest state, and an entry a concurrent delete already
    // dropped is never resurrected.
    const locked = await withFileLock(runtimePaths.promptCachePath, async () => {
      const lockedCache = await readPromptCacheDocument(projectRoot, { maxEntries });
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
      const entries = [
        mergedEntry,
        ...lockedCache.entries.slice(0, lockedIndex),
        ...lockedCache.entries.slice(lockedIndex + 1),
      ].slice(0, maxEntries);
      const nextDocument = normalizePromptCacheDocument({ entries }, { maxEntries });
      await writePromptCacheDocument(projectRoot, nextDocument);
      return nextDocument.entries[0] ?? mergedEntry;
    });
    // Lock-busy (fail-closed skip, journaled) or entry-gone-under-lock →
    // degrade to the in-memory touched entry, same as the failure path below.
    return locked ?? touchedEntry;
  } catch {
    // TASK-006 (SPEC §5 FR-009): the touch-write is a side effect of a READ —
    // a full/unwritable cache (EACCES, ENOSPC, ...) must never reject the
    // read. Degrade to the in-memory touched entry; the persisted hitCount
    // simply lags until a later write succeeds.
    return touchedEntry;
  }
}

export async function writePromptCacheEntry(
  projectRoot,
  entry,
  {
    maxEntries = DEFAULT_PROMPT_CACHE_MAX_ENTRIES,
  } = {},
) {
  const normalizedEntry = normalizePromptCacheEntry(entry);
  if (!normalizedEntry) {
    return readPromptCacheDocument(projectRoot, { maxEntries });
  }

  const runtimePaths = buildRuntimePaths(projectRoot);
  // SPEC §5 FR-019: the merge must re-read under the lock — merging over a
  // pre-lock snapshot is the lost-update race this lock exists to close, and
  // no code path may write the cache unlocked.
  const lockedDocument = await withFileLock(runtimePaths.promptCachePath, async () => {
    const cache = await readPromptCacheDocument(projectRoot, { maxEntries });
    const entries = [
      normalizedEntry,
      ...cache.entries.filter((existingEntry) => existingEntry.requestKey !== normalizedEntry.requestKey),
    ].slice(0, maxEntries);
    const nextDocument = normalizePromptCacheDocument({ entries }, { maxEntries });
    await writePromptCacheDocument(projectRoot, nextDocument);
    return nextDocument;
  });
  // Lock-busy → the write was skipped (journaled); return the freshest doc so
  // callers keep a consistent shape without an unlocked write.
  return lockedDocument ?? readPromptCacheDocument(projectRoot, { maxEntries });
}

/**
 * deletePromptCacheEntries(projectRoot, {selectedIds}) → Promise<{removed:int}>
 * Purge sweep (SPEC §5 FR-018): drops every cache entry whose
 * `metadata.selectedIds` intersects `selectedIds` — cached content embeds
 * record text, so purged records must not linger in the cache. Persists via
 * the same normalize+write path as the other cache writers. Empty or absent
 * cache → {removed:0}; never throws.
 */
export async function deletePromptCacheEntries(projectRoot, { selectedIds } = {}) {
  try {
    const ids = new Set(Array.isArray(selectedIds) ? selectedIds : []);
    if (ids.size === 0) return { removed: 0 };
    const runtimePaths = buildRuntimePaths(projectRoot);
    // SPEC §5 FR-019: the filter+rewrite is a read-merge-write and runs under
    // the cache-file lock — a purge racing a cache writer must not resurrect
    // (or lose) entries. Lock-busy → the purge is skipped (journaled) and the
    // function reports its usual no-op shape.
    const locked = await withFileLock(runtimePaths.promptCachePath, async () => {
      const cache = await readPromptCacheDocument(projectRoot);
      if (cache.entries.length === 0) return { removed: 0 };
      const kept = cache.entries.filter((entry) => {
        const entryIds = Array.isArray(entry?.metadata?.selectedIds)
          ? entry.metadata.selectedIds
          : [];
        return !entryIds.some((id) => ids.has(id));
      });
      const removed = cache.entries.length - kept.length;
      if (removed === 0) return { removed: 0 };
      await writePromptCacheDocument(projectRoot, { entries: kept });
      return { removed };
    });
    return locked ?? { removed: 0 };
  } catch {
    return { removed: 0 };
  }
}

export function buildPromptCacheStats(rawCache) {
  const cache = normalizePromptCacheDocument(rawCache);
  const totalEntries = cache.entries.length;
  const numeric = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
  const totalHits = cache.entries.reduce((sum, entry) => sum + numeric(entry.hitCount), 0);
  const totalBefore = cache.entries.reduce((sum, entry) => sum + numeric(entry.tokensBefore), 0);
  const totalSaved = cache.entries.reduce((sum, entry) => sum + numeric(entry.savedTokens), 0);
  const savingsPercent = totalBefore > 0 ? Math.trunc((totalSaved / totalBefore) * 100) : 0;
  const byKindMap = new Map();

  for (const entry of cache.entries) {
    const kind = typeof entry.kind === 'string' && entry.kind.trim()
      ? entry.kind.trim()
      : 'unknown';
    const bucket = byKindMap.get(kind) ?? {
      kind,
      entryCount: 0,
      totalHits: 0,
      totalBefore: 0,
      totalSaved: 0,
    };
    bucket.entryCount += 1;
    bucket.totalHits += numeric(entry.hitCount);
    bucket.totalBefore += numeric(entry.tokensBefore);
    bucket.totalSaved += numeric(entry.savedTokens);
    byKindMap.set(kind, bucket);
  }

  const byKind = [...byKindMap.values()]
    .map((bucket) => ({
      ...bucket,
      savingsLabel: bucket.entryCount > 0 && bucket.totalBefore > 0
        ? `${Math.trunc((bucket.totalSaved / bucket.totalBefore) * 100)}% avg`
        : 'n/a',
    }))
    .sort((left, right) => (
      right.totalHits - left.totalHits
      || right.totalSaved - left.totalSaved
      || left.kind.localeCompare(right.kind)
    ));

  return {
    entryCount: totalEntries,
    totalHits,
    totalBefore,
    totalSaved,
    savingsLabel: totalEntries > 0 && totalBefore > 0 ? `${savingsPercent}% avg` : 'n/a',
    byKind,
  };
}
