import { readJsonIfExists, writeJson, withFileLock } from '../fileOps.js';
import { buildRuntimePaths } from '../runtimePaths.js';
import { compressLine, compressMarkdownLines, estimateTokenCount, normalizeLineForDedupe, uniqueLines } from '../token/index.js';

export const DEFAULT_COMPACT_HISTORY_MAX_ENTRIES = 50;
const DEFAULT_MAX_COMPACT_ANCHORS = 3;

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

export function compactContextBlock(
  lines,
  {
    header = null,
    maxTokens = 300,
    maxLines = 10,
    anchorLines = [],
    anchorPatterns = [],
    maxAnchors = DEFAULT_MAX_COMPACT_ANCHORS,
  } = {},
) {
  const contentLines = Array.isArray(lines)
    ? lines.filter((line) => typeof line === 'string')
    : [];
  const rawLines = header ? [header, ...contentLines] : [...contentLines];
  const rawText = rawLines.join('\n');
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

  const tokensBefore = estimateTokenCount(rawText);
  const tokensAfter = estimateTokenCount(text);
  const missingAnchors = findMissingAnchors(text, normalizedAnchorLines);

  return {
    text,
    tokensBefore,
    tokensAfter,
    savedTokens: Math.max(0, tokensBefore - tokensAfter),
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
    maxTokens = 300,
    maxLines = 10,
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
    return compressMarkdownLines(sourceLines, {
      maxTokens,
      maxLines,
      preserveFirstLine,
    });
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

export async function readCompactHistory(projectRoot, options = {}) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  // A cache/log that cannot be parsed is rebuilt, never a reason to fail the command.
  const raw = await readJsonIfExists(runtimePaths.compactHistoryPath).catch((error) => {
    if (error instanceof SyntaxError) return null;
    throw error;
  });
  return normalizeCompactHistoryDocument(raw, options);
}

export async function appendCompactHistory(
  projectRoot,
  entry,
  {
    maxEntries = DEFAULT_COMPACT_HISTORY_MAX_ENTRIES,
  } = {},
) {
  const normalizedEntry = normalizeCompactHistoryEntry(entry);
  if (!normalizedEntry) {
    return readCompactHistory(projectRoot, { maxEntries });
  }

  const runtimePaths = buildRuntimePaths(projectRoot);
  // Same read-modify-write race as compact-pressure.json: concurrent hook
  // processes appending history must not drop each other's entries.
  return withFileLock(runtimePaths.compactHistoryPath, async () => {
    const history = await readCompactHistory(projectRoot, { maxEntries });
    const nextDocument = normalizeCompactHistoryDocument({
      entries: [normalizedEntry, ...history.entries],
    }, { maxEntries });
    await writeJson(runtimePaths.compactHistoryPath, nextDocument);
    return nextDocument;
  });
}

export async function recordCompaction(
  projectRoot,
  {
    source = 'unknown',
    beforeText = '',
    afterText = '',
    timestamp = Date.now(),
    metadata = null,
  } = {},
) {
  const tokensBefore = estimateTokenCount(beforeText);
  const tokensAfter = estimateTokenCount(afterText);
  const savedTokens = Math.max(0, tokensBefore - tokensAfter);

  if (savedTokens <= 0) {
    return null;
  }

  const entry = {
    timestamp,
    source,
    tokensBefore,
    tokensAfter,
    savedTokens,
    metadata,
  };
  await appendCompactHistory(projectRoot, entry);
  return entry;
}
