import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  buildCompactMachineKey,
  buildRuntimePaths,
  compactContextBlock,
  compressLine,
  estimateTokenCount,
  readJson,
  withFileLock,
  writeJson,
} from './token-utils.mjs';
// Sibling runtime module: installs copy the whole runtime dir, so the negotiated-capacity
// resolver is always present next to this file.
import { resolveContextCapTokens, resolveContextTiers } from './context-capacity.mjs';

const DEFAULT_MAX_PROMPT_ENTRIES = 12;
const DEFAULT_MAX_OUTPUT_ENTRIES = 12;
const DEFAULT_HISTORY_LAYER_COUNT = 2;
const SOFT_RELEASE_RATIO = 0.6;
const HARD_RELEASE_RATIO = 0.92;
const COMPACT_RELEASE_TARGET = 30_000;
const PHASE_COOLDOWN_MS = {
  soft: 5 * 60 * 1000,
  hard: 10 * 60 * 1000,
};
const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'to', 'for', 'of', 'with', 'in', 'on', 'is', 'are',
  'this', 'that', 'it', 'as', 'by', 'be', 'use', 'using', 'implement', 'fix', 'task',
  'keep', 'please', 'remember', 'need', 'still',
  'cần', 'và', 'là', 'cho', 'một', 'những', 'dùng',
]);
const EXPENDABLE_LINE_PATTERNS = [
  /^-\s*debug\b/i,
  /^-\s*progress\b/i,
  /^-\s*download(?:ed|ing)?\b/i,
  /^-\s*spinner\b/i,
  /^-\s*duration\b/i,
  /^-\s*start at\b/i,
  /^-\s*trace\b/i,
];

function finiteNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function uniqueStrings(values) {
  const seen = new Set();
  const unique = [];
  for (const value of values ?? []) {
    const normalized = String(value ?? '').trim();
    if (!normalized) continue;
    const key = normalized.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(normalized);
  }
  return unique;
}

function normalizeWhitespace(value) {
  return String(value ?? '')
    .normalize('NFC') // decomposed Vietnamese: the combining marks are not \p{L}
    .replace(/[^\p{L}\p{N}\s./:_-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeFreeform(value) {
  return normalizeWhitespace(value)
    .split(/\s+/)
    .filter((token) => token && token.length > 1);
}

function compressFreeformText(value, { maxWords = 18 } = {}) {
  const words = tokenizeFreeform(value);
  const selected = [];
  const seen = new Set();

  for (const word of words) {
    const key = word.toLowerCase();
    const keep = /[./:_-]/.test(word) || !STOPWORDS.has(key);
    if (!keep || seen.has(key)) {
      continue;
    }
    selected.push(word);
    seen.add(key);
    if (selected.length >= maxWords) {
      break;
    }
  }

  return selected.join(' ');
}

function normalizeTaskMode(taskMode) {
  const normalized = String(taskMode ?? '').trim().toLowerCase();
  return ['coding', 'chat', 'mixed'].includes(normalized) ? normalized : '';
}

function normalizePhase(phase) {
  const normalized = String(phase ?? '').trim().toLowerCase();
  return ['monitor', 'soft', 'hard'].includes(normalized) ? normalized : 'monitor';
}

function normalizeStats(rawStats = {}) {
  return {
    thresholdHits: finiteNumber(rawStats?.thresholdHits, 0),
    softHits: finiteNumber(rawStats?.softHits, 0),
    hardHits: finiteNumber(rawStats?.hardHits, 0),
  };
}

function normalizeLatestPlan(latestPlan = null) {
  if (!latestPlan || typeof latestPlan !== 'object') {
    return null;
  }

  return {
    ...latestPlan,
    phase: normalizePhase(latestPlan.phase),
    updatedAt: finiteNumber(latestPlan.updatedAt, Date.now()),
    estimatedTotalTokens: finiteNumber(latestPlan.estimatedTotalTokens, 0),
    tokensBefore: finiteNumber(latestPlan.tokensBefore, 0),
    tokensAfter: finiteNumber(latestPlan.tokensAfter, 0),
    savedTokens: finiteNumber(latestPlan.savedTokens, 0),
    reusedCooldown: Boolean(latestPlan.reusedCooldown),
  };
}

function summarizePromptText(promptText, routingContext = {}) {
  const focus = compressFreeformText(promptText || routingContext?.lastExplicitUserPromptText || '', {
    maxWords: 18,
  });
  const parts = [];
  if (routingContext?.targetFile) {
    parts.push(String(routingContext.targetFile).trim());
  }
  if (focus) {
    parts.push(focus);
  }
  if (routingContext?.taskType) {
    parts.unshift(`lane=${String(routingContext.taskType).trim()}`);
  }
  return parts.join(' | ');
}

function summarizeOutputText(summary, command) {
  const summaryLines = String(summary ?? '')
    .split(/\r?\n/)
    .map((line) => compressLine(line))
    .filter(Boolean)
    .filter((line) => !EXPENDABLE_LINE_PATTERNS.some((pattern) => pattern.test(line)));
  const lines = uniqueStrings([
    command ? `command=${String(command).trim()}` : null,
    ...summaryLines.slice(0, 3),
  ]);
  return lines.join(' | ');
}

function normalizePromptEntry(entry) {
  if (!entry || typeof entry !== 'object') {
    return null;
  }

  const summary = String(entry.summary ?? '').trim();
  if (!summary) {
    return null;
  }

  return {
    kind: 'prompt',
    timestamp: finiteNumber(entry.timestamp, Date.now()),
    tokens: Math.max(1, finiteNumber(entry.tokens, estimateTokenCount(summary))),
    summary,
    targetFile: entry.targetFile ? String(entry.targetFile).trim() : null,
    taskType: entry.taskType ? String(entry.taskType).trim() : null,
  };
}

function normalizeOutputEntry(entry) {
  if (!entry || typeof entry !== 'object') {
    return null;
  }

  const summary = String(entry.summary ?? '').trim();
  if (!summary) {
    return null;
  }

  const tokensBefore = Math.max(1, finiteNumber(entry.tokensBefore, estimateTokenCount(summary)));
  const tokensAfter = Math.max(1, finiteNumber(entry.tokensAfter, estimateTokenCount(summary)));
  // What this output actually added to the live context: the summary when the host showed
  // it in place of the raw output, the raw output otherwise. Rows written before this field
  // existed fall back to tokensBefore.
  const rawContext = Number(entry.contextTokens);
  const contextTokens = Number.isFinite(rawContext) && rawContext > 0 ? rawContext : tokensBefore;

  return {
    kind: 'output',
    contextTokens,
    timestamp: finiteNumber(entry.timestamp, Date.now()),
    command: entry.command ? String(entry.command).trim() : '',
    profile: entry.profile ? String(entry.profile).trim() : 'generic',
    exitCode: entry.exitCode !== null && entry.exitCode !== undefined && Number.isFinite(Number(entry.exitCode)) ? Number(entry.exitCode) : null,
    tokensBefore,
    tokensAfter,
    savedTokens: Math.max(0, finiteNumber(entry.savedTokens, tokensBefore - tokensAfter)),
    summary,
  };
}

function upsertEntry(entries, entry, { maxEntries = 10, keyBuilder } = {}) {
  const key = typeof keyBuilder === 'function' ? keyBuilder(entry) : entry.summary;
  const normalizedKey = String(key ?? '').trim().toLowerCase();
  const remaining = (entries ?? []).filter((candidate) => {
    const candidateKey = String(
      typeof keyBuilder === 'function' ? keyBuilder(candidate) : candidate?.summary,
    ).trim().toLowerCase();
    return candidateKey !== normalizedKey;
  });

  return [entry, ...remaining].slice(0, maxEntries);
}

function deriveTaskMode({ routingContext = {}, recentOutputs = [], fallback = '' } = {}) {
  const explicit = normalizeTaskMode(fallback);
  const targetFile = String(routingContext?.targetFile ?? '').trim();
  const promptText = String(routingContext?.lastExplicitUserPromptText ?? routingContext?.promptText ?? '').trim();
  if (targetFile || /(src|tests?|docs|app|lib)\//i.test(promptText) || /\b(test|debug|fix|implement|refactor|build)\b/i.test(promptText)) {
    return 'coding';
  }

  if ((recentOutputs ?? []).some((entry) => /(?:test-runner|search|paths|git|package-install|docker-logs)/.test(String(entry.profile ?? '')))) {
    return 'coding';
  }

  if (promptText) {
    return 'mixed';
  }

  if (explicit) {
    return explicit;
  }

  return 'chat';
}

function summarizeHistoryLayer(items, { label, maxItems = 2 } = {}) {
  const normalized = uniqueStrings((items ?? []).map((item) => String(item ?? '').trim()));
  if (normalized.length === 0) {
    return null;
  }

  const shown = normalized.slice(0, maxItems);
  const remaining = normalized.length - shown.length;
  return `- ${label}: ${shown.join(' | ')}${remaining > 0 ? ` | +${remaining} more` : ''}`;
}

function firstImportantOutputSignal(summary) {
  const lines = String(summary ?? '')
    .split(/\r?\n/)
    .map((line) => compressLine(line))
    .filter(Boolean)
    .filter((line) => !/^-\s*recent command:/i.test(line));
  return lines[0] ?? compressLine(summary);
}

function compactBridgeValue(value, { maxWords = 8 } = {}) {
  const normalized = normalizeWhitespace(
    String(value ?? '')
      .replace(/\(\+\d+\s+more\)/gi, ' ')
      .split(/\s*[;|]\s*/)[0] ?? '',
  );
  if (!normalized) {
    return '';
  }

  const words = normalized.split(/\s+/).filter(Boolean);
  return words.slice(0, Math.max(1, maxWords)).join(' ');
}

function parsePreviousContextBridge(previousLine) {
  const summary = {};
  const segments = String(previousLine ?? '')
    .split(/\s+\|\s+(?=\[[^\]]+\])/)
    .map((segment) => segment.trim())
    .filter(Boolean);

  for (const segment of segments) {
    const clauses = segment
      .split(/\s+—\s+/)
      .map((clause) => clause.trim())
      .filter(Boolean);
    if (clauses.length === 0) {
      continue;
    }

    const header = clauses.shift() ?? '';
    const projectMatch = header.match(/^\[project\]\s*(.+)$/i);
    const sessionMatch = header.match(/^\[session\]\s*(.+)$/i);
    if (projectMatch && !summary.project) {
      summary.project = compactBridgeValue(projectMatch[1], { maxWords: 6 });
    }
    if (sessionMatch && !summary.task) {
      summary.task = compactBridgeValue(sessionMatch[1], { maxWords: 6 });
    }

    for (const clause of clauses) {
      const separatorIndex = clause.indexOf(':');
      if (separatorIndex <= 0) {
        continue;
      }

      const rawKey = clause.slice(0, separatorIndex).trim().toLowerCase();
      const value = compactBridgeValue(clause.slice(separatorIndex + 1), {
        maxWords: rawKey === 'rules' ? 6 : 8,
      });
      if (!value) {
        continue;
      }

      if (rawKey.startsWith('decision') && !summary.decision) {
        summary.decision = value;
      } else if ((rawKey === 'rule' || rawKey === 'rules') && !summary.rule) {
        summary.rule = value;
      } else if (rawKey === 'next' && !summary.next) {
        summary.next = value;
      } else if ((rawKey === 'action' || rawKey === 'actions') && !summary.action) {
        summary.action = value;
      } else if (rawKey === 'outcome' && !summary.outcome) {
        summary.outcome = value;
      }
    }
  }

  return summary;
}

function parseRouteBridge(routeLine) {
  const summary = {};
  const segments = String(routeLine ?? '')
    .split(/\s+\|\s+/)
    .map((segment) => segment.trim())
    .filter(Boolean);

  for (const segment of segments) {
    const separatorIndex = segment.indexOf('=');
    if (separatorIndex <= 0) {
      continue;
    }

    const rawKey = segment.slice(0, separatorIndex).trim().toLowerCase();
    const value = compactBridgeValue(segment.slice(separatorIndex + 1), {
      maxWords: rawKey === 'targets' ? 4 : 8,
    });
    if (!value) {
      continue;
    }

    if (rawKey === 'task' && !summary.task) {
      summary.task = value;
    } else if ((rawKey === 'target' || rawKey === 'targets') && !summary.focus) {
      summary.focus = value;
    } else if (rawKey === 'next' && !summary.next) {
      summary.next = value;
    }
  }

  return summary;
}

function buildMemoryBridgeLine(routeState = {}, state = {}) {
  const previousLine = String(routeState?.previousContext?.line ?? '').trim();
  const routeLine = String(routeState?.routeSummary?.line ?? '').trim();
  const promptSummary = String(state?.recentPrompts?.[0]?.summary ?? '').trim();
  const previousBridge = parsePreviousContextBridge(previousLine);
  const routeBridge = parseRouteBridge(routeLine);
  const promptBridge = compactBridgeValue(promptSummary, { maxWords: 10 });
  const parts = [];
  const seenParts = new Set();
  const trivialRouteTasks = new Set(['trivial', 'non-trivial', 'complex', 'mixed', 'chat', 'coding']);

  function pushBridgePart(key, value) {
    const normalizedValue = compactBridgeValue(value, {
      maxWords: key === 'task' ? 6 : key === 'focus' ? 4 : 8,
    });
    if (!normalizedValue) {
      return;
    }

    if (key === 'task' && trivialRouteTasks.has(normalizedValue.toLowerCase())) {
      return;
    }

    const dedupeKey = `${key}:${normalizedValue}`.toLowerCase();
    if (seenParts.has(dedupeKey)) {
      return;
    }
    seenParts.add(dedupeKey);
    parts.push(`${key}=${normalizedValue}`);
  }

  pushBridgePart('task', previousBridge.task || routeBridge.task || promptBridge);
  pushBridgePart('decision', previousBridge.decision);
  pushBridgePart('rule', previousBridge.rule);
  pushBridgePart('next', previousBridge.next || routeBridge.next);
  pushBridgePart('focus', routeBridge.focus);
  if (parts.length === 0) {
    pushBridgePart('project', previousBridge.project);
    pushBridgePart('action', previousBridge.action);
    pushBridgePart('outcome', previousBridge.outcome);
  }

  if (parts.length === 0 && !routeLine && !promptSummary) {
    return null;
  }

  if (parts.length > 0) {
    return `- Memory bridge: ${parts.join(' | ')}`;
  }

  return `- Memory bridge: ${uniqueStrings([routeLine, promptSummary]).join(' | ')}`;
}

function computeEstimatedContextTokens(state) {
  return finiteNumber(state?.estimatedContextTokens, 0);
}

function computeEstimatedTotalTokens({
  recentPrompts = [],
  recentOutputs = [],
  estimatedContextTokens = 0,
  baselineTokens = 0,
  sessionTokens = 0,
}) {
  const promptTokens = recentPrompts.reduce((sum, entry) => sum + finiteNumber(entry.tokens, 0), 0);
  const outputTokens = recentOutputs.reduce((sum, entry) => sum + finiteNumber(entry.contextTokens ?? entry.tokensBefore ?? entry.tokens, 0), 0);
  const windowTokens = promptTokens + outputTokens;
  // sessionTokens accumulates across all prompts/outputs (beyond the recent window)
  // include only the excess over the recent window to avoid double-counting
  const sessionExcess = Math.max(0, finiteNumber(sessionTokens, 0) - windowTokens);
  return baselineTokens + estimatedContextTokens + windowTokens + sessionExcess;
}

// Live capacity evidence published by context-window-guard.sh — the only hook that sees the
// real serving model. This record is how negotiated capacity reaches the shared
// threshold/gate path; without it a verified 200k route would still compact at 240k.
export const CAPACITY_RECORD_SEGMENTS = ['.ukit', 'storage', 'cache', 'context-capacity.json'];

// BUG-C22-01: async on purpose — every consumer of this module runs inside an
// unref'd hook deadline (context-hardcap-gate.sh, skill-router's prompt CLI). A
// synchronous readFileSync on a stalled .ukit mount parks the event loop so the
// armed deadline can never fire (C21-04 class). Callers must await.
export async function readContextCapacityRecord(projectRoot) {
  const root = projectRoot
    || process.env.CLAUDE_PROJECT_DIR
    || process.env.PROJECT_ROOT
    || process.cwd();
  try {
    const parsed = JSON.parse(await fs.readFile(path.join(root, ...CAPACITY_RECORD_SEGMENTS), 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

// Negotiated capacity: env override > config override > the model the guard last observed >
// conservative fallback. Exported so the source twin and diagnostics read the same number.
export async function resolveCompactCapacity(config = {}, { record } = {}) {
  // BUG-C23-09: callers that already read the capacity record (buildCompactThresholds)
  // pass it in — a second serial fs.readFile on .ukit doubles the stalled-mount
  // window on the hardcap hot path.
  const resolvedRecord = record !== undefined ? record : await readContextCapacityRecord(config?.projectRoot);
  return resolveContextCapTokens({
    env: process.env,
    config,
    modelMetadata: { model: resolvedRecord?.model },
  });
}

export async function buildCompactThresholds(config = {}) {
  // UKit-owned tiers (compact.bestTokens/okTokens/mandatoryTokens/stopTokens, legacy
  // hardCapTokens -> stopTokens, tokenThreshold -> bestTokens). They scale with the owner's
  // compact.contextWindowTokens, up and down, but are deliberately NOT clamped to the
  // negotiated model window: the host auto-compaction window (rendered separately) keeps
  // sessions below stopTokens. The capacity record is still read for diagnostics only.
  const tiers = resolveContextTiers(config);
  const hardCapTokens = tiers.stopTokens;
  const softThreshold = Math.max(1, Math.min(tiers.bestTokens, hardCapTokens - 1));
  // The hard phase is anchored at the mandatory tier, not at stopTokens: with the shipped 240k window best * 1.6 is
  // already 240k = stopTokens, so a hard phase bounded only by the stop line could never fire before the gate blocks.
  const hardThreshold = Math.min(
    hardCapTokens,
    Math.max(softThreshold + 1, Math.min(tiers.mandatoryTokens, Math.round(softThreshold * 1.6))),
  );
  const baselineTokens = Math.max(120, Math.min(18_000, Math.round(softThreshold * 0.18)));
  const record = await readContextCapacityRecord(config?.projectRoot);
  const negotiated = record ? await resolveCompactCapacity(config, { record }) : null;

  return {
    softThreshold,
    hardThreshold,
    baselineTokens,
    hardCapTokens,
    tiers,
    capacitySource: negotiated?.capacity?.source ?? 'shipped',
    capacityTokens: negotiated?.capacity?.tokens ?? null,
  };
}

// Absolute, non-negotiable ceiling — separate from the soft/hard advisory phases above.
// Crossing this means the advisory nudges were not followed; real compaction is mandatory.
export async function isHardCapExceeded(estimatedTotalTokens, config = {}) {
  const { hardCapTokens } = await buildCompactThresholds(config);
  return finiteNumber(estimatedTotalTokens, 0) >= hardCapTokens;
}

// Called from the PreCompact hook path once real compaction has happened, so the
// hard-cap gate unblocks on the next tool call instead of staying tripped forever.
export async function resetCompactPressureState(rawState = {}, config = {}) {
  const current = await buildCompactPressureState(rawState, config);
  return await buildCompactPressureState({
    ...current,
    updatedAt: Date.now(),
    sessionTokens: 0,
    estimatedContextTokens: 0,
    estimatedTotalTokens: 0,
    recentPrompts: [],
    recentOutputs: [],
    cooldownUntil: 0,
    latestPlan: null,
    // Stamp the moment a compaction was accounted for, so the transcript sync (which may
    // run slightly later than the boundary was written) does not double-fire.
    lastCompactBoundaryAt: Date.now(),
  }, config);
}

const BOUNDARY_TAIL_BYTES = 4 * 1024 * 1024;
// Hook processes are short-lived, so an in-memory cache would not stop every Edit/Write
// from reopening and parsing a 4MB transcript tail. Persist a very short probe window in
// the session pressure record instead: a burst of mutations incurs one scan, not one per
// call. PreCompact is still immediate; this is only the fallback for host auto-compactions
// that skip PreCompact, where a two-second detection delay is preferable to killing the
// 4s hook budget on a slow volume.
const TRANSCRIPT_BOUNDARY_PROBE_TTL_MS = 2_000;

// Persist a probe update only after this many unpersisted bytes were scanned: transcripts grow
// on every tool call, but rewriting compact-pressure.json (70-110KB) each time is the cost
// the incremental probe exists to avoid.
const PROBE_PERSIST_DELTA_BYTES = 256 * 1024;

function normalizeTranscriptProbe(value) {
  if (!value || typeof value !== 'object' || typeof value.path !== 'string' || !value.path) return null;
  const checkedAt = finiteNumber(value.checkedAt, 0);
  if (!(checkedAt > 0)) return null;
  // Only a non-negative safe integer is a usable byte offset; anything else (fractional, NaN,
  // negative, string) is treated as 'no scannedSize' so the next probe does one full scan.
  const scannedSize = Number.isSafeInteger(value.scannedSize) && value.scannedSize >= 0 ? value.scannedSize : null;
  return { path: value.path, checkedAt, boundaryAt: finiteNumber(value.boundaryAt, 0), scannedSize };
}

function boundaryAtOfLine(line) {
  if (!line.includes('compact_boundary')) return 0;
  try {
    const entry = JSON.parse(line);
    if (entry?.type === 'system' && entry?.subtype === 'compact_boundary') {
      const at = Date.parse(entry.timestamp ?? '');
      if (Number.isFinite(at)) return at;
    }
  } catch { /* not a usable boundary line */ }
  return 0;
}

// Scan `[max(fromOffset, size - tailBytes), size)` of the transcript for the newest
// compact_boundary (epoch ms, 0 if none). A leading partial line is dropped only when the
// read starts mid-line. `scannedSize` is the offset just past the last `\n` read, so a
// trailing line still being written is rescanned once it is complete and a delta scan always
// starts at a line boundary. A fromOffset beyond EOF (truncation/rotation) scans the tail.
// Throws on stat/open/read failure; callers decide the fallback.
export async function scanCompactBoundary(transcriptPath, { tailBytes = BOUNDARY_TAIL_BYTES, fromOffset = 0 } = {}) {
  const stat = await fs.stat(transcriptPath);
  const size = stat.size;
  if (!stat.isFile() || size === 0) {
    return { boundaryAt: 0, scannedSize: 0, size };
  }
  const requested = Number.isSafeInteger(fromOffset) && fromOffset >= 0 && fromOffset <= size ? fromOffset : 0;
  const start = Math.max(requested, size - tailBytes);
  // One extra leading byte tells whether `start` sits on a line boundary.
  const readStart = start > 0 ? start - 1 : 0;
  const length = size - readStart;
  const buffer = Buffer.allocUnsafe(length);
  const handle = await fs.open(transcriptPath, 'r');
  let bytesRead;
  try {
    ({ bytesRead } = await handle.read(buffer, 0, length, readStart));
  } finally {
    await handle.close();
  }
  const data = buffer.subarray(0, bytesRead);
  // A delta scan must start on a line boundary (scannedSize sits just past a `\n`). If the
  // byte before it is not `\n`, the file was replaced at the same path: rescan from the top.
  if (requested > 0 && start === requested && data.length > 0 && data[0] !== 0x0a) {
    return scanCompactBoundary(transcriptPath, { tailBytes, fromOffset: 0 });
  }
  let begin = 0;
  let leadingPartialOnly = false;
  if (start > 0 && data.length > 0 && data[0] !== 0x0a) {
    const nl = data.indexOf(0x0a, 1);
    if (nl === -1) { begin = data.length; leadingPartialOnly = true; } else { begin = nl + 1; }
  } else if (start > 0) {
    begin = 1;
  }
  const region = data.subarray(begin);
  const lastNl = region.lastIndexOf(0x0a);
  const scannedSize = lastNl >= 0
    ? readStart + begin + lastNl + 1
    : (leadingPartialOnly ? start : readStart + begin);
  const lines = region.toString('utf8').split('\n');
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const at = boundaryAtOfLine(lines[i]);
    if (at) return { boundaryAt: at, scannedSize, size };
  }
  return { boundaryAt: 0, scannedSize, size };
}

// Find the newest compaction recorded in the session transcript, as epoch ms (0 if none).
// Every real compaction — manual /compact AND harness auto-compact — appends a
// `compact_boundary` entry to the transcript, while PreCompact hooks do not fire on every
// compaction path (SDK/VSCode auto-compact being the known gap). That makes the transcript
// the one record that cannot miss a compaction. Only the tail is read: boundaries are
// appended chronologically and only the newest matters.
export async function detectLatestCompactBoundaryAt(transcriptPath, { tailBytes = BOUNDARY_TAIL_BYTES } = {}) {
  if (typeof transcriptPath !== 'string' || !transcriptPath.trim()) {
    return 0;
  }
  try {
    return (await scanCompactBoundary(transcriptPath, { tailBytes, fromOffset: 0 })).boundaryAt;
  } catch {
    return 0;
  }
}

// Rebase the tracked counter whenever the transcript proves a compaction this state has
// not accounted for yet (lastCompactBoundaryAt stamps what has been seen, so each
// boundary fires the reset exactly once). Without this, sessionTokens keeps counting
// history that was already summarised away and the hard-cap gate bricks a healthy
// session. Callers must persist when reset=true, or the reset would re-fire (and
// zero the counter) on every call.
//
// The probe is incremental: it remembers how many bytes were already scanned
// (`scannedSize`), so an unchanged transcript costs one stat and a grown one only reads the
// delta. `probed: true` tells the caller to persist; it is raised only on a meaningful change
// (new path, new boundary, full rescan, or >= persistDeltaBytes unpersisted bytes scanned).
export async function syncCompactPressureStateWithTranscript(
  rawState = null,
  config = {},
  transcriptPath = '',
  { now = Date.now(), probeTtlMs = TRANSCRIPT_BOUNDARY_PROBE_TTL_MS, persistDeltaBytes = PROBE_PERSIST_DELTA_BYTES } = {},
) {
  const normalizedPath = typeof transcriptPath === 'string' ? transcriptPath.trim() : '';
  const previousProbe = normalizeTranscriptProbe(rawState?.transcriptBoundaryProbe);
  const samePath = Boolean(previousProbe) && previousProbe.path === normalizedPath;
  // A process-persistent, session-scoped cache avoids rereading/parsing the transcript for every
  // mutation during a tool burst. It keys on the path (not just time) so a resumed/new
  // transcript always scans immediately. The short TTL is deliberately only a performance
  // coalescing window; PreCompact remains the immediate source of truth.
  const probeFresh = samePath
    && now - previousProbe.checkedAt >= 0
    && now - previousProbe.checkedAt < probeTtlMs;

  let boundaryAt;
  let probe;
  let probed;
  if (probeFresh) {
    boundaryAt = previousProbe.boundaryAt;
    probe = previousProbe;
    probed = false;
  } else {
    // `persistedScannedSize` is the scannedSize loaded from disk via rawState: the gate only
    // persists when probed is true, so this bounds the delta a later process must re-read.
    const persistedScannedSize = samePath ? previousProbe.scannedSize : null;
    const fullScan = async () => {
      const scan = await scanCompactBoundary(normalizedPath, { fromOffset: 0 });
      return {
        boundaryAt: scan.boundaryAt,
        probe: { path: normalizedPath, checkedAt: now, boundaryAt: scan.boundaryAt, scannedSize: scan.scannedSize },
        probed: true,
      };
    };
    const incrementalScan = async () => {
      const { size } = await fs.stat(normalizedPath);
      if (size === persistedScannedSize) {
        // Nothing new since the persisted probe: reuse, no read.
        const reused = previousProbe.boundaryAt;
        return {
          boundaryAt: reused,
          probe: { path: normalizedPath, checkedAt: now, boundaryAt: reused, scannedSize: persistedScannedSize },
          probed: false,
        };
      }
      if (size < persistedScannedSize) return fullScan(); // truncation/rotation
      const scan = await scanCompactBoundary(normalizedPath, { fromOffset: persistedScannedSize });
      const merged = scan.boundaryAt || previousProbe.boundaryAt;
      return {
        boundaryAt: merged,
        probe: { path: normalizedPath, checkedAt: now, boundaryAt: merged, scannedSize: scan.scannedSize },
        probed: merged !== previousProbe.boundaryAt
          || scan.scannedSize - persistedScannedSize >= persistDeltaBytes,
      };
    };
    let result = null;
    if (persistedScannedSize !== null) {
      // Any incremental failure retries one full scan, so the gate decides exactly as a full
      // re-read would; only if that fails too do we fall back to the previous boundary.
      try { result = await incrementalScan(); } catch { result = null; }
    }
    if (!result) {
      try {
        result = await fullScan();
      } catch {
        // stat/open/read failure: keep the previous boundary for the same path, else 0.
        const kept = samePath ? previousProbe.boundaryAt : 0;
        result = {
          boundaryAt: kept,
          probe: { path: normalizedPath, checkedAt: now, boundaryAt: kept, scannedSize: persistedScannedSize },
          probed: !samePath,
        };
      }
    }
    ({ boundaryAt, probe, probed } = result);
  }
  const accounted = finiteNumber(rawState?.lastCompactBoundaryAt, 0);
  if (!boundaryAt || boundaryAt <= accounted) {
    return {
      state: rawState && typeof rawState === 'object'
        ? { ...rawState, transcriptBoundaryProbe: probe }
        : rawState,
      reset: false,
      probed,
    };
  }
  return {
    state: {
      ...(await resetCompactPressureState(rawState ?? {}, config)),
      lastCompactBoundaryAt: boundaryAt,
      transcriptBoundaryProbe: probe,
    },
    reset: true,
    probed,
  };
}

function buildReleaseThresholds(thresholds) {
  const softReleaseThreshold = Math.max(
    Math.min(thresholds.softThreshold, Math.round(thresholds.softThreshold * SOFT_RELEASE_RATIO)),
    1,
  );
  const hardReleaseThreshold = Math.max(
    thresholds.softThreshold,
    Math.round(thresholds.hardThreshold * HARD_RELEASE_RATIO),
  );

  return {
    softReleaseThreshold,
    hardReleaseThreshold,
  };
}

export async function resolveCompactPhase(
  estimatedTotalTokens,
  thresholds = null,
  previousState = {},
) {
  thresholds = thresholds ?? await buildCompactThresholds();
  const previousPhase = normalizePhase(previousState?.phase ?? previousState);
  const releaseThresholds = buildReleaseThresholds(thresholds);
  if (estimatedTotalTokens >= thresholds.hardThreshold) {
    return 'hard';
  }
  if (previousPhase === 'hard' && estimatedTotalTokens >= releaseThresholds.hardReleaseThreshold) {
    return 'hard';
  }
  if (estimatedTotalTokens >= thresholds.softThreshold) {
    return 'soft';
  }
  if (previousPhase !== 'monitor' && estimatedTotalTokens >= releaseThresholds.softReleaseThreshold) {
    return 'soft';
  }
  return 'monitor';
}

function resolvePhaseCooldownMs(phase) {
  return PHASE_COOLDOWN_MS[normalizePhase(phase)] ?? 0;
}

function resolvePlanDeltaThreshold(phase, thresholds) {
  return normalizePhase(phase) === 'hard'
    ? Math.max(60, Math.round(thresholds.hardThreshold * 0.14))
    : Math.max(40, Math.round(thresholds.softThreshold * 0.12));
}

function isMaterialThresholdPlanChange(previousPlan, nextPlan, thresholds) {
  if (!previousPlan || !nextPlan) {
    return true;
  }

  if (normalizePhase(previousPlan.phase) !== normalizePhase(nextPlan.phase)) {
    return true;
  }

  const estimatedDelta = Math.abs(
    finiteNumber(nextPlan.estimatedTotalTokens, 0) - finiteNumber(previousPlan.estimatedTotalTokens, 0),
  );
  if (estimatedDelta >= resolvePlanDeltaThreshold(nextPlan.phase, thresholds)) {
    return true;
  }

  const savedDelta = Math.abs(
    finiteNumber(nextPlan.savedTokens, 0) - finiteNumber(previousPlan.savedTokens, 0),
  );
  if (savedDelta >= 40) {
    return true;
  }

  const previousLines = Array.isArray(previousPlan.lines)
    ? previousPlan.lines
    : String(previousPlan.summary ?? '').split(/\r?\n/).filter(Boolean);
  const nextLines = Array.isArray(nextPlan.lines)
    ? nextPlan.lines
    : String(nextPlan.summary ?? '').split(/\r?\n/).filter(Boolean);

  if (previousLines.length === 0 || nextLines.length === 0) {
    return false;
  }

  return Math.abs(nextLines.length - previousLines.length) >= 2;
}

export function resolveThresholdCompactBudget({
  phase = 'monitor',
  maxTokens = 280,
  maxLines = 12,
} = {}) {
  const normalizedPhase = normalizePhase(phase);
  if (normalizedPhase === 'hard') {
    return {
      maxTokens: Math.max(170, Math.round(maxTokens * 0.68)),
      maxLines: Math.min(maxLines, 8),
    };
  }

  if (normalizedPhase === 'soft') {
    return {
      maxTokens: Math.max(190, Math.round(maxTokens * 0.84)),
      maxLines: Math.min(maxLines, 10),
    };
  }

  return {
    maxTokens,
    maxLines,
  };
}

// ---- session-scoped pressure document ---------------------------------------
// compact-pressure.json holds ONE record per session id. A session starting must never
// zero another live session's pressure bookkeeping (its hard-cap gate and compact
// advisories), and a brand-new session must not inherit a sibling's totals. The newest
// record's flat fields stay projected at the document's top level so readers that predate
// this shape (raw JSON readers) still see a coherent state.
const PRESSURE_SESSIONS_MAX = 8;
// C90-16: sessionless writers (omp tool events without session_id/transcript)
// accumulate here — never on the newest sibling's record.
const SESSIONLESS_PRESSURE_BUCKET = '_sessionless';

function normalizeSessionId(value) {
  const id = typeof value === 'string' ? value.trim() : '';
  // Raw ids: the pressure map is a null-prototype object, so reserved names are plain own keys.
  return id || null;
}

function readPressureDocument(raw) {
  if (raw && typeof raw === 'object' && raw.sessions && typeof raw.sessions === 'object') {
    const sessions = Object.create(null);
    for (const [id, record] of Object.entries(raw.sessions)) {
      if (id && record && typeof record === 'object') {
        sessions[id] = record;
      }
    }
    return sessions;
  }
  // Legacy single-record file: preserve the in-flight session under a shared bucket.
  return Object.assign(Object.create(null), raw && typeof raw === 'object' ? { default: raw } : {});
}

function pickPressureSession(sessions, sessionId, { forWrite = false } = {}) {
  if (sessionId) {
    // A session id that has no record yet starts clean — it must not inherit another
    // session's totals, and the other way round nothing here touches that session.
    return { id: sessionId, record: (Object.hasOwn(sessions, sessionId) ? sessions[sessionId] : null) ?? null };
  }
  if (forWrite) {
    // C90-16: a writer without a session id must never accumulate onto the
    // newest sibling's record — cross-session pressure corruption survives a
    // SessionStart reset and wedges that session's hard-cap gate. Sessionless
    // mutations accumulate on a dedicated bucket instead, even when the
    // document holds no records yet.
    return { id: SESSIONLESS_PRESSURE_BUCKET, record: (Object.hasOwn(sessions, SESSIONLESS_PRESSURE_BUCKET) ? sessions[SESSIONLESS_PRESSURE_BUCKET] : null) ?? null };
  }
  const entries = Object.entries(sessions);
  if (!entries.length) {
    return { id: 'default', record: null };
  }
  const newest = entries
    .sort(([, left], [, right]) => finiteNumber(right?.updatedAt, 0) - finiteNumber(left?.updatedAt, 0))[0];
  return { id: newest[0], record: newest[1] };
}

function resolvePressureRecord(raw, config) {
  if (!raw || typeof raw !== 'object' || !raw.sessions || typeof raw.sessions !== 'object') {
    return raw; // flat legacy state — normalized as-is below
  }
  const { record } = pickPressureSession(readPressureDocument(raw), normalizeSessionId(config?.sessionId));
  return record;
}

function projectPressureDocument(sessions) {
  const newestFirst = Object.entries(sessions)
    .sort(([, left], [, right]) => finiteNumber(right?.updatedAt, 0) - finiteNumber(left?.updatedAt, 0))
    .slice(0, PRESSURE_SESSIONS_MAX);
  const newestRecord = newestFirst[0]?.[1] ?? null;
  return {
    ...(newestRecord && typeof newestRecord === 'object' ? newestRecord : {}),
    updatedAt: finiteNumber(newestRecord?.updatedAt, Date.now()),
    v: 2,
    sessions: Object.assign(Object.create(null), Object.fromEntries(newestFirst)),
  };
}

export async function buildCompactPressureState(rawState = null, config = {}) {
  rawState = resolvePressureRecord(rawState, config);
  const thresholds = await buildCompactThresholds(config);
  const rawSoftThreshold = finiteNumber(rawState?.softThreshold, 0);
  const rawHardThreshold = finiteNumber(rawState?.hardThreshold, 0);
  if (!finiteNumber(config?.compact?.tokenThreshold, 0) && !finiteNumber(config?.compact?.bestTokens, 0) && rawSoftThreshold > 0) {
    // A persisted pair is honoured only while it sits strictly inside stopTokens, so a stale
    // record can never pin the advisory at/above the stop line (C92-H-02).
    if (rawSoftThreshold < thresholds.hardCapTokens) {
      thresholds.softThreshold = rawSoftThreshold;
      thresholds.hardThreshold = Math.min(
        thresholds.hardCapTokens,
        rawHardThreshold > rawSoftThreshold
          ? rawHardThreshold
          : Math.max(rawSoftThreshold + 1, Math.min(thresholds.tiers.mandatoryTokens, Math.round(rawSoftThreshold * 1.6))),
      );
      thresholds.baselineTokens = Math.max(120, Math.min(18_000, Math.round(thresholds.softThreshold * 0.18)));
    }
  }
  const recentPrompts = (Array.isArray(rawState?.recentPrompts) ? rawState.recentPrompts : [])
    .map((entry) => normalizePromptEntry(entry))
    .filter(Boolean)
    .sort((left, right) => (right.timestamp ?? 0) - (left.timestamp ?? 0))
    .slice(0, DEFAULT_MAX_PROMPT_ENTRIES);
  const recentOutputs = (Array.isArray(rawState?.recentOutputs) ? rawState.recentOutputs : [])
    .map((entry) => normalizeOutputEntry(entry))
    .filter(Boolean)
    .sort((left, right) => (right.timestamp ?? 0) - (left.timestamp ?? 0))
    .slice(0, DEFAULT_MAX_OUTPUT_ENTRIES);
  const estimatedContextTokens = computeEstimatedContextTokens(rawState);
  const sessionTokens = Math.max(0, finiteNumber(rawState?.sessionTokens, 0));
  const estimatedTotalTokens = finiteNumber(
    rawState?.estimatedTotalTokens,
    computeEstimatedTotalTokens({
      recentPrompts,
      recentOutputs,
      estimatedContextTokens,
      baselineTokens: thresholds.baselineTokens,
      sessionTokens,
    }),
  );
  const releaseThresholds = buildReleaseThresholds(thresholds);
  const taskMode = deriveTaskMode({
    routingContext: rawState?.routingContext ?? {},
    recentOutputs,
    fallback: rawState?.taskMode,
  });

  return {
    updatedAt: finiteNumber(rawState?.updatedAt, Date.now()),
    softThreshold: thresholds.softThreshold,
    hardThreshold: thresholds.hardThreshold,
    softReleaseThreshold: releaseThresholds.softReleaseThreshold,
    hardReleaseThreshold: releaseThresholds.hardReleaseThreshold,
    baselineTokens: thresholds.baselineTokens,
    estimatedContextTokens,
    sessionTokens,
    estimatedTotalTokens,
    phase: await resolveCompactPhase(estimatedTotalTokens, thresholds, rawState),
    taskMode,
    cooldownUntil: finiteNumber(rawState?.cooldownUntil, 0),
    lastCompactBoundaryAt: finiteNumber(rawState?.lastCompactBoundaryAt, 0),
    transcriptBoundaryProbe: normalizeTranscriptProbe(rawState?.transcriptBoundaryProbe),
    routingContext: rawState?.routingContext && typeof rawState.routingContext === 'object'
      ? rawState.routingContext
      : {},
    recentPrompts,
    recentOutputs,
    latestPlan: normalizeLatestPlan(rawState?.latestPlan),
    historyLayers: uniqueStrings(rawState?.historyLayers ?? []).slice(0, DEFAULT_HISTORY_LAYER_COUNT),
    stats: normalizeStats(rawState?.stats),
  };
}

export async function registerPromptPressure(state, {
  promptText = '',
  routingContext = {},
  previousContext = null,
  routeSummary = null,
  timestamp = Date.now(),
} = {}, config = {}) {
  const current = await buildCompactPressureState(state, config);
  const normalizedPrompt = String(promptText || routingContext?.lastExplicitUserPromptText || '').trim();
  if (!normalizedPrompt) {
    return current;
  }

  const promptTokenCount = estimateTokenCount(normalizedPrompt);
  const entry = normalizePromptEntry({
    timestamp,
    tokens: promptTokenCount,
    summary: summarizePromptText(normalizedPrompt, routingContext),
    targetFile: routingContext?.targetFile ?? null,
    taskType: routingContext?.taskType ?? null,
  });
  const recentPrompts = entry
    ? upsertEntry(current.recentPrompts, entry, {
        maxEntries: DEFAULT_MAX_PROMPT_ENTRIES,
        keyBuilder: (candidate) => `${candidate.targetFile ?? ''}|${candidate.summary ?? ''}`,
      })
    : current.recentPrompts;

  return await buildCompactPressureState({
    ...current,
    updatedAt: timestamp,
    routingContext,
    recentPrompts,
    sessionTokens: current.sessionTokens + promptTokenCount,
    estimatedTotalTokens: undefined,
    estimatedContextTokens: estimateTokenCount([
      routeSummary?.line ?? '',
      previousContext?.line ?? '',
      summarizePromptText(normalizedPrompt, routingContext),
    ].filter(Boolean).join('\n')),
    taskMode: deriveTaskMode({
      routingContext,
      recentOutputs: current.recentOutputs,
      fallback: current.taskMode,
    }),
  }, config);
}

export async function registerOutputPressure(state, {
  command = '',
  profile = 'generic',
  summary = '',
  tokensBefore,
  tokensAfter,
  savedTokens = 0,
  contextTokens,
  exitCode = null,
  timestamp = Date.now(),
} = {}, config = {}) {
  const current = await buildCompactPressureState(state, config);
  const normalizedSummary = summarizeOutputText(summary, command);
  if (!normalizedSummary) {
    return current;
  }

  const normalizedTokensBefore = Math.max(1, finiteNumber(tokensBefore, estimateTokenCount(summary || normalizedSummary)));
  // Charge what reached the live context: when the host replaced the raw output with the
  // summary (Claude Code updatedToolOutput, omp), only the summary is in the window.
  // Charging the raw size made a few long test runs read as a full window and the
  // hard-cap gate block Edit/Write/Bash in a nearly empty session.
  const rawContext = Number(contextTokens);
  const chargedTokens = Number.isFinite(rawContext) && rawContext > 0 ? rawContext : normalizedTokensBefore;
  const entry = normalizeOutputEntry({
    timestamp,
    command,
    profile,
    exitCode,
    contextTokens: chargedTokens,
    tokensBefore: normalizedTokensBefore,
    tokensAfter: Math.max(1, finiteNumber(tokensAfter, estimateTokenCount(normalizedSummary))),
    savedTokens: Math.max(0, finiteNumber(savedTokens, 0)),
    summary: normalizedSummary,
  });
  const recentOutputs = upsertEntry(current.recentOutputs, entry, {
    maxEntries: DEFAULT_MAX_OUTPUT_ENTRIES,
    keyBuilder: (candidate) => `${candidate.command ?? ''}|${candidate.summary ?? ''}`,
  });

  return await buildCompactPressureState({
    ...current,
    updatedAt: timestamp,
    recentOutputs,
    sessionTokens: current.sessionTokens + chargedTokens,
    estimatedTotalTokens: undefined,
    taskMode: deriveTaskMode({
      routingContext: current.routingContext ?? {},
      recentOutputs,
      fallback: current.taskMode || (profile ? 'coding' : ''),
    }),
  }, config);
}

export async function registerThresholdCompactPlan(state, plan, config = {}) {
  const current = await buildCompactPressureState(state, config);
  if (!plan?.active) {
    return current;
  }

  const thresholds = {
    softThreshold: current.softThreshold,
    hardThreshold: current.hardThreshold,
  };
  const now = Date.now();
  const fingerprint = buildCompactMachineKey('threshold-plan-v1', {
    phase: plan.phase,
    estimatedTotalTokens: plan.estimatedTotalTokens,
    lines: plan.lines,
  });
  if (current.latestPlan?.fingerprint === fingerprint) {
    return await buildCompactPressureState({
      ...current,
      updatedAt: now,
      latestPlan: {
        ...current.latestPlan,
        updatedAt: now,
      },
    }, config);
  }

  const withinCooldown = (
    current.latestPlan
    && normalizePhase(current.latestPlan.phase) === normalizePhase(plan.phase)
    && finiteNumber(current.cooldownUntil, 0) > now
  );
  const materialChange = isMaterialThresholdPlanChange(current.latestPlan, plan, thresholds);

  if (withinCooldown && !materialChange) {
    return await buildCompactPressureState({
      ...current,
      updatedAt: now,
      latestPlan: {
        ...current.latestPlan,
        fingerprint,
        phase: normalizePhase(plan.phase),
        estimatedTotalTokens: finiteNumber(plan.estimatedTotalTokens, 0),
        tokensBefore: finiteNumber(plan.tokensBefore, 0),
        tokensAfter: finiteNumber(plan.tokensAfter, 0),
        savedTokens: finiteNumber(plan.savedTokens, 0),
        summary: Array.isArray(plan.lines) ? plan.lines.join('\n') : current.latestPlan?.summary ?? '',
        updatedAt: now,
        reusedCooldown: true,
      },
    }, config);
  }

  const stats = normalizeStats(current.stats);
  stats.thresholdHits += 1;
  if (plan.phase === 'hard') {
    stats.hardHits += 1;
  } else if (plan.phase === 'soft') {
    stats.softHits += 1;
  }

  // Decay sessionTokens on hard compact plan: cap at COMPACT_RELEASE_TARGET for large sessions,
  // or fall back to recent-window tokens when already below the release target
  const windowTokens = current.recentPrompts.reduce((sum, entry) => sum + finiteNumber(entry.tokens, 0), 0)
    + current.recentOutputs.reduce((sum, entry) => sum + finiteNumber(entry.contextTokens ?? entry.tokensBefore ?? entry.tokens, 0), 0);
  const decayTarget = current.sessionTokens > COMPACT_RELEASE_TARGET ? COMPACT_RELEASE_TARGET : windowTokens;
  const decayedSessionTokens = normalizePhase(plan.phase) === 'hard'
    ? Math.min(current.sessionTokens, decayTarget)
    : current.sessionTokens;

  return await buildCompactPressureState({
    ...current,
    updatedAt: now,
    sessionTokens: decayedSessionTokens,
    cooldownUntil: now + resolvePhaseCooldownMs(plan.phase),
    historyLayers: uniqueStrings(plan.layers ?? []).slice(0, DEFAULT_HISTORY_LAYER_COUNT),
    latestPlan: {
      fingerprint,
      updatedAt: now,
      phase: plan.phase,
      estimatedTotalTokens: plan.estimatedTotalTokens,
      tokensBefore: plan.tokensBefore,
      tokensAfter: plan.tokensAfter,
      savedTokens: plan.savedTokens,
      summary: Array.isArray(plan.lines) ? plan.lines.join('\n') : '',
      reusedCooldown: false,
    },
    stats,
  }, config);
}

export async function buildThresholdCompactPlan({
  state,
  config = {},
  routeState = {},
  staticLines = [],
  dynamicLines = [],
  maxTokens = 280,
} = {}) {
  const normalizedState = await buildCompactPressureState(state, config);
  const thresholds = await buildCompactThresholds(config);
  const phase = normalizedState.phase;
  if (phase === 'monitor') {
    return {
      active: false,
      phase,
      estimatedTotalTokens: normalizedState.estimatedTotalTokens,
      lines: [],
      layers: normalizedState.historyLayers,
      tokensBefore: 0,
      tokensAfter: 0,
      savedTokens: 0,
    };
  }

  const budget = resolveThresholdCompactBudget({
    phase,
    maxTokens,
    maxLines: 12,
  });
  const laneLine = (staticLines ?? []).find((line) => String(line ?? '').startsWith('- Current lane:'))
    ?? (routeState?.routingContext?.taskType
      ? `- Current lane: ${routeState.routingContext.taskType}`
      : null);
  const worklogLine = phase === 'hard'
    ? null
    : ((staticLines ?? []).find((line) => String(line ?? '').startsWith('- WORKLOG:')) ?? null);
  const routeLine = (dynamicLines ?? []).find((line) => String(line ?? '').startsWith('- Recent routed lane:'))
    ?? (routeState?.routeSummary?.line ? `- Recent routed lane: ${routeState.routeSummary.line}` : null);
  const previousLine = (dynamicLines ?? []).find((line) => String(line ?? '').startsWith('- Previous context:'))
    ?? (routeState?.previousContext?.line ? `- Previous context: ${routeState.previousContext.line}` : null);
  const outputLine = (dynamicLines ?? []).find((line) => String(line ?? '').startsWith('- Recent command output:'))
    ?? (
      normalizedState.recentOutputs[0]?.summary
        ? `- Recent command output: ${firstImportantOutputSignal(normalizedState.recentOutputs[0]?.summary)}`
        : null
    );
  const verificationLine = (dynamicLines ?? []).find((line) => /broad verification/i.test(String(line ?? ''))) ?? null;
  const thresholdLine = `- Threshold compact: ${phase} (est ${normalizedState.estimatedTotalTokens} / soft ${thresholds.softThreshold} / hard ${thresholds.hardThreshold}). Compact duplicates/logs only; preserve critical context.`;
  const taskModeLine = `- Task-aware mode: ${normalizedState.taskMode || 'mixed'} => preserve active task, rules, decisions, and current code focus.`;
  const memoryBridgeLine = buildMemoryBridgeLine(routeState, normalizedState);
  const recentFocusLine = summarizeHistoryLayer([
    normalizedState.recentPrompts[0]?.summary,
    firstImportantOutputSignal(normalizedState.recentOutputs[0]?.summary),
  ], {
    label: 'Recent focus',
    maxItems: 2,
  });
  const layerOne = summarizeHistoryLayer([
    ...normalizedState.recentPrompts.slice(1, 3).map((entry) => entry.summary),
    ...normalizedState.recentOutputs.slice(1, 3).map((entry) => firstImportantOutputSignal(entry.summary)),
  ], {
    label: 'Layer 1 summary',
    maxItems: 2,
  });
  const layerTwo = phase === 'hard'
    ? summarizeHistoryLayer([
        ...normalizedState.recentPrompts.slice(3).map((entry) => entry.summary),
        ...normalizedState.recentOutputs.slice(3).map((entry) => firstImportantOutputSignal(entry.summary)),
      ], {
        label: 'Layer 2 summary',
        maxItems: 2,
      })
    : null;
  const askBeforeDropLine = Boolean(config?.compact?.askBeforeDrop)
    ? '- Ask-before-drop: if older decisions, rules, or unresolved failures still matter, confirm with the user before removing them.'
    : null;

  const rawLines = uniqueStrings([
    thresholdLine,
    taskModeLine,
    laneLine,
    worklogLine,
    routeLine,
    previousLine,
    outputLine,
    memoryBridgeLine,
    recentFocusLine,
    layerOne,
    layerTwo,
    askBeforeDropLine,
    verificationLine,
    ...(dynamicLines ?? []).filter((line) => {
      const normalized = compressLine(line);
      if (!normalized) return false;
      if (normalized === routeLine || normalized === previousLine || normalized === outputLine || normalized === verificationLine) {
        return false;
      }
      return !EXPENDABLE_LINE_PATTERNS.some((pattern) => pattern.test(normalized));
    }),
  ]);

  const compacted = compactContextBlock(rawLines, {
    maxTokens: budget.maxTokens,
    maxLines: budget.maxLines,
    // Guardrail anchors are listed FIRST: under hard pressure the block budget may
    // not fit every anchor, and the lines that protect the user (ask-before-drop)
    // and the session (memory bridge) are the ones that must never be the tail
    // casualty (C92-H-03).
    anchorLines: [
      thresholdLine,
      askBeforeDropLine,
      memoryBridgeLine,
      routeLine,
      previousLine,
      outputLine,
    ].filter(Boolean),
    maxAnchors: 6,
  });

  return {
    active: true,
    phase,
    estimatedTotalTokens: normalizedState.estimatedTotalTokens,
    taskMode: normalizedState.taskMode,
    budgetTokens: budget.maxTokens,
    budgetLines: budget.maxLines,
    lines: compacted.text ? compacted.text.split(/\r?\n/) : [],
    layers: [layerOne, layerTwo].filter(Boolean),
    tokensBefore: compacted.tokensBefore,
    tokensAfter: compacted.tokensAfter,
    savedTokens: compacted.savedTokens,
    missingAnchors: compacted.missingAnchors ?? [],
  };
}

export async function readCompactPressureState(projectRoot, config = {}) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  return await buildCompactPressureState(await readJson(runtimePaths.compactPressurePath, null), config);
}

// All compact-pressure mutations share one lock on the state file: without it,
// concurrent hook processes (parallel subagents) and same-process flows interleave
// their read-modify-write cycles and silently drop each other's sessionTokens.
// Mutations are session-scoped: only the calling session's record is rewritten;
// sibling session records pass through untouched.
// Every async entry point already knows the project root; carry it into the config so the
// negotiated-capacity lookup reads THIS project's record rather than guessing from cwd.
function scopeCapacityConfig(config, projectRoot) {
  return projectRoot ? { ...config, projectRoot } : config;
}

async function mutateCompactPressureState(projectRoot, mutator, config = {}) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  const scopedConfig = scopeCapacityConfig(config, projectRoot);
  return withFileLock(runtimePaths.compactPressurePath, async () => {
    const sessions = readPressureDocument(await readJson(runtimePaths.compactPressurePath, null));
    const { id, record } = pickPressureSession(sessions, normalizeSessionId(config?.sessionId), { forWrite: true });
    const current = await buildCompactPressureState(record, scopedConfig);
    const next = await mutator(current);
    const normalized = await buildCompactPressureState(next, scopedConfig);
    sessions[id] = { ...normalized, updatedAt: Date.now() };
    await writeJson(runtimePaths.compactPressurePath, projectPressureDocument(sessions));
    return normalized;
  });
}

export async function writeCompactPressureState(projectRoot, state, config = {}) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  const scopedConfig = scopeCapacityConfig(config, projectRoot);
  return withFileLock(runtimePaths.compactPressurePath, async () => {
    const sessions = readPressureDocument(await readJson(runtimePaths.compactPressurePath, null));
    const { id } = pickPressureSession(sessions, normalizeSessionId(config?.sessionId), { forWrite: true });
    const normalized = await buildCompactPressureState(state, scopedConfig);
    sessions[id] = { ...normalized, updatedAt: Date.now() };
    await writeJson(runtimePaths.compactPressurePath, projectPressureDocument(sessions));
    return normalized;
  });
}

function pressureSessionConfig(payload = {}, config = {}) {
  const sessionId = normalizeSessionId(payload?.sessionId) ?? normalizeSessionId(config?.sessionId);
  return sessionId ? { ...config, sessionId } : config;
}

export async function updateCompactPressureFromPrompt(projectRoot, payload, config = {}) {
  return mutateCompactPressureState(
    projectRoot,
    (current) => registerPromptPressure(current, payload, scopeCapacityConfig(config, projectRoot)),
    pressureSessionConfig(payload, scopeCapacityConfig(config, projectRoot)),
  );
}

export async function updateCompactPressureFromOutput(projectRoot, payload, config = {}) {
  return mutateCompactPressureState(
    projectRoot,
    (current) => registerOutputPressure(current, payload, scopeCapacityConfig(config, projectRoot)),
    pressureSessionConfig(payload, scopeCapacityConfig(config, projectRoot)),
  );
}

export async function writeThresholdCompactPlan(projectRoot, plan, config = {}) {
  return mutateCompactPressureState(
    projectRoot,
    (current) => registerThresholdCompactPlan(current, plan, scopeCapacityConfig(config, projectRoot)),
    pressureSessionConfig(plan, scopeCapacityConfig(config, projectRoot)),
  );
}

async function loadRuntimeConfig(projectRoot) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  const raw = await readJson(runtimePaths.configPath, {});
  return raw && typeof raw === 'object' ? raw : {};
}

async function readStdin() {
  if (process.stdin.isTTY) {
    return '';
  }

  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function extractPrompt(payload = {}) {
  const candidates = [
    payload.prompt,
    payload.user_prompt,
    payload.text,
    payload.message,
    payload.input,
  ];
  return candidates.find((value) => typeof value === 'string' && value.trim()) || '';
}

async function runCli() {
  // BUG-C22-15: this CLI is spawned unbounded by skill-router.sh — every read it
  // does (config, pressure record, transcript tail, capacity record) sits on the
  // .ukit/transcript filesystem, so a stalled mount used to hang the child forever
  // (the shell `|| true` swallows exit codes, not time, and the host SIGKILLs
  // silently). Arm a self-deadline so ALL invokers get a bounded, announced exit.
  const CLI_DEADLINE_MS = Number.parseInt(process.env.UKIT_COMPACT_CLI_DEADLINE_MS || '', 10) || 4000;
  const cliDeadline = setTimeout(() => {
    // BUG-C23-02: fsSync.writeSync(1, …), never process.stdout.write — on a pipe
    // (this CLI is always piped) a same-tick process.exit() can discard the
    // buffered async write, and the bare text line wasn't §8 JSON anyway.
    try {
      fsSync.writeSync(1, `${JSON.stringify({
        systemMessage:
          `[ukit-skill-router] compact-threshold prompt CLI exceeded its ${CLI_DEADLINE_MS}ms deadline — `
          + 'pressure bookkeeping skipped this pass (likely stalled filesystem). The hook continues unharmed; '
          + 'if this repeats, check the .ukit volume or raise UKIT_COMPACT_CLI_DEADLINE_MS.',
      })}\n`);
    } catch { /* stdout already gone */ }
    process.exit(0);
  }, CLI_DEADLINE_MS);
  cliDeadline.unref();

  const mode = String(process.argv[2] ?? '').trim();
  if (!mode) {
    return;
  }

  const projectRoot = process.env.CLAUDE_PROJECT_DIR || process.env.PROJECT_ROOT || process.cwd();
  const config = await loadRuntimeConfig(projectRoot);
  const rawInput = await readStdin();
  const payload = (() => {
    try {
      return JSON.parse(rawInput || '{}');
    } catch {
      return {};
    }
  })();

  if (mode === 'prompt') {
    let routeState = await readJson(path.join(projectRoot, '.claude', 'ukit', 'skill-router-state.json'), {});
    // Advisory reader: a pending or unconfirmed route publication is an interrupted write, not a route.
    if (routeState?.sessionId) {
      const owner = String(routeState.sessionId).trim().replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'default';
      const committed = await readJson(path.join(projectRoot, '.ukit', 'storage', 'cache', 'route-state', `${owner}.json`), {});
      if (routeState.routePublicationIncomplete || committed.routePublicationIncomplete
        || (routeState.routePersistenceRevision && committed.routePersistenceRevision !== routeState.routePersistenceRevision)) routeState = {};
    }
    const promptText = extractPrompt(payload);
    if (!promptText.trim()) {
      return;
    }

    // Session-scoped bookkeeping: every read/write in this branch targets the calling
    // session's record, so a sibling session starting in the same project cannot zero
    // this session's pressure history.
    const sessionConfig = {
      ...config,
      // Thread the resolved project root so the negotiated-capacity lookup reads THIS
      // project's record instead of guessing from cwd.
      projectRoot,
      sessionId: typeof payload.session_id === 'string' && payload.session_id.trim()
        ? payload.session_id.trim()
        : undefined,
    };

    // Heal a stale counter BEFORE the phase is computed. Auto-compact paths that never
    // fire the PreCompact hook leave sessionTokens counting history that was already
    // summarised away — that phantom total is how a healthy session got hard-cap blocked.
    // The transcript's compact_boundary entries record every real compaction, manual or
    // automatic, so they are the correction signal here.
    try {
      const synced = await syncCompactPressureStateWithTranscript(
        await readCompactPressureState(projectRoot, sessionConfig),
        sessionConfig,
        payload.transcript_path,
      );
      if (synced.reset || synced.probed) {
        // Persist a clean probe too: this CLI runs in a fresh process on each hook,
        // so retaining only resets would make every prompt rescan the same tail.
        await writeCompactPressureState(projectRoot, synced.state, sessionConfig);
      }
    } catch { /* advisory healing only — never block the prompt over it */ }

    const nextState = await updateCompactPressureFromPrompt(projectRoot, {
      promptText,
      sessionId: sessionConfig.sessionId,
      routingContext: routeState?.routingContext ?? {},
      previousContext: routeState?.previousContext ?? null,
      routeSummary: routeState?.routeSummary ?? null,
    }, sessionConfig);

    // TASK-004: withFileLock is fail-closed — a contended pressure lock skips the
    // mutation and resolves undefined (journaled). Skip the advisory notice too;
    // the next prompt re-evaluates pressure from the last committed state.
    if (nextState?.phase === 'hard') {
      process.stdout.write(
        `[ukit-skill-router] Context pressure: hard (est ${nextState.estimatedTotalTokens} / soft ${nextState.softThreshold} / hard ${nextState.hardThreshold}). `
          + 'Do NOT end the turn to ask the user for /compact — keep working: land the step in flight, persist remaining steps to docs/STATUS.md, '
          + 'delegate broad reads/searches to subagents, and continue the task. The host auto-compacts and UKit resumes from disk.\n',
      );
    } else if (nextState?.phase === 'soft') {
      process.stdout.write(
        `[ukit-skill-router] Context pressure: soft (est ${nextState.estimatedTotalTokens} / soft ${nextState.softThreshold} / hard ${nextState.hardThreshold}). `
          + 'Keep working; keep replies and reads lean and persist progress to docs/STATUS.md so a host auto-compact resumes cleanly.\n',
      );
    }
  }
}

const isDirectRunMain = () => {
  if (!process.argv[1]) return false;
  try {
    const a = path.resolve(process.argv[1]);
    return pathToFileURL(a).href === import.meta.url || pathToFileURL(fsSync.realpathSync(a)).href === import.meta.url;
  } catch { return false; }
};
if (isDirectRunMain()) {
  runCli().catch(() => {
    process.exit(0);
  });
}
