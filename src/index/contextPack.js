import fs from 'node:fs/promises';
import path from 'node:path';

import { getArtifactPath, INDEX_ARTIFACTS, INDEX_SCHEMA_VERSION, normalizeRelative } from './paths.js';
import { getFileOutline, queryCodeIndex } from './queryIndex.js';
import { inferRelatedTests } from './relatedTests.js';
import { discoverProjectFiles } from './buildIndex.js';
import { isSensitivePath } from './sensitivePath.js';

// TASK-B2 (PLAN-ENDUR-B §B2): deterministic, bounded context pack built from the
// existing index artifacts. No LLM, no network, no clock/random — the same
// inputs + the same index always serialize to byte-identical JSON.
//
// Contract notes (recorded in TASK-B2 Discussion):
// - `overBudget` (global constraint "flags overBudget instead of dropping a
//   required item"): required entries (targets) are always admitted; if the
//   admitted set alone violates maxBytes/maxFiles the pack says so honestly
//   instead of silently dropping a target. `truncated` marks extras
//   (related tests) dropped for budget — the pack then never exceeds the bounds.
// - `fallback: 'path-only'` is set when the index artifacts are missing/corrupt
//   (whole pack is raw target paths) OR when any individual target could not be
//   resolved through the index (that target is listed as a raw path).
// - `index` accepts preloaded `{ meta, files }` artifacts to override the disk
//   reads used for targeting/fingerprint; symbol outlines still come from the
//   on-disk symbols artifact via getFileOutline.

export const DEFAULT_MAX_BYTES = 12000;
export const DEFAULT_MAX_FILES = 8;

const TARGET_SCORE = 1000;
const RELATED_TEST_SCORE = 12;
const SYMBOL_QUERY_LIMIT = 3;
const RELATED_TEST_LIMIT = 6;

const REQUIRED_REASONS = new Set(['target', 'target-symbol', 'unresolved-target', 'path-only']);

/**
 * Build a deterministic, bounded context pack from the existing index.
 *
 * @param {object} [options]
 * @param {string} [options.rootDir] Project root (default: cwd).
 * @param {string[]} [options.targets] Target paths or symbol names.
 * @param {number} [options.maxBytes] Byte budget for the files payload (default 12000).
 * @param {number} [options.maxFiles] File-count budget (default 8).
 * @param {{meta?: object, files?: object}} [options.index] Preloaded meta/files artifacts.
 * @returns {Promise<{ok: boolean, files: Array<{path: string, reason: string, outline: Array, bytes: number}>,
 *   truncated: boolean, overBudget: boolean, stale: boolean, fallback: 'path-only'|null,
 *   bytes: number, fingerprint: {fileCount: number, newestMtimeMs: number, digest: string|null}|null}>}
 *   Never throws: every failure mode degrades to `ok: true` with a degraded pack.
 */
export async function buildContextPack({
  rootDir = process.cwd(),
  targets = [],
  maxBytes = DEFAULT_MAX_BYTES,
  maxFiles = DEFAULT_MAX_FILES,
  index = null,
} = {}) {
  const absoluteRoot = path.resolve(rootDir);
  const byteBudget = normalizeBudget(maxBytes, DEFAULT_MAX_BYTES);
  const fileBudget = normalizeBudget(maxFiles, DEFAULT_MAX_FILES);
  const requestedTargets = normalizeTargets(targets);

  const [filesArtifact, metaArtifact] = await Promise.all([
    index?.files ?? readJsonArtifact(absoluteRoot, INDEX_ARTIFACTS.files),
    index?.meta ?? readJsonArtifact(absoluteRoot, INDEX_ARTIFACTS.meta),
  ]);

  const indexUsable = isValidItemArtifact(filesArtifact) && isValidSchemaArtifact(metaArtifact);
  const recordedFingerprint = normalizeRecordedFingerprint(metaArtifact?.sourceFingerprint);

  // Staleness: compare meta.sourceFingerprint's file count / newest mtime to a
  // fresh discovery enumeration. No auto refresh, no clock — pure comparison.
  let stale = false;
  if (indexUsable) {
    if (!recordedFingerprint) {
      stale = true;
    } else {
      const discovered = await discoverProjectFiles(absoluteRoot).catch(() => null);
      stale = discovered
        ? isFingerprintStale(recordedFingerprint, fingerprintMetaFromEntries(absoluteRoot, discovered))
        : true;
    }
  }

  const candidates = [];
  let anyUnresolved = false;

  if (indexUsable) {
    const indexedFileSet = new Set(
      filesArtifact.items
        .filter((item) => item && typeof item === 'object' && typeof item.filePath === 'string')
        .map((item) => item.filePath),
    );

    let rank = 0;
    const resolvedTargetPaths = [];
    for (const target of requestedTargets) {
      if (isSensitivePath(target)) {
        rank += 1;
        continue;
      }
      const score = Math.max(1, TARGET_SCORE - rank);
      rank += 1;

      const directPath = normalizeTargetPath(target);
      if (indexedFileSet.has(directPath)) {
        candidates.push({ path: directPath, reason: 'target', score });
        resolvedTargetPaths.push(directPath);
        continue;
      }

      const queryHits = await queryCodeIndex({ rootDir: absoluteRoot, query: target, limit: SYMBOL_QUERY_LIMIT })
        .catch(() => []);
      const bestHit = queryHits.find((hit) => hit?.filePath && !isSensitivePath(hit.filePath));
      if (bestHit) {
        candidates.push({ path: bestHit.filePath, reason: 'target-symbol', score });
        resolvedTargetPaths.push(bestHit.filePath);
      } else {
        anyUnresolved = true;
        candidates.push({ path: directPath, reason: 'unresolved-target', score });
      }
    }

    const relatedTests = resolvedTargetPaths.length > 0
      ? await inferRelatedTests({ rootDir: absoluteRoot, candidateFiles: resolvedTargetPaths, limit: RELATED_TEST_LIMIT })
        .catch(() => [])
      : [];
    for (const related of relatedTests) {
      if (!related?.filePath || isSensitivePath(related.filePath)) {
        continue;
      }
      candidates.push({ path: related.filePath, reason: 'related-test', score: RELATED_TEST_SCORE });
    }
  } else {
    // Missing/corrupt index: path-only fallback listing the raw target paths.
    anyUnresolved = requestedTargets.length > 0;
    let rank = 0;
    for (const target of requestedTargets) {
      if (isSensitivePath(target)) {
        rank += 1;
        continue;
      }
      candidates.push({
        path: normalizeTargetPath(target),
        reason: 'path-only',
        score: Math.max(1, TARGET_SCORE - rank),
      });
      rank += 1;
    }
  }

  // Stable order: score desc, then path asc (plan §B2 acceptance).
  candidates.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));

  const seenPaths = new Set();
  const deduped = candidates.filter((candidate) => {
    if (seenPaths.has(candidate.path)) {
      return false;
    }
    seenPaths.add(candidate.path);
    return true;
  });

  const withOutline = indexUsable;
  const selected = [];
  let usedBytes = 0;
  for (const candidate of deduped.filter((entry) => REQUIRED_REASONS.has(entry.reason))) {
    const entry = await materializeEntry(absoluteRoot, candidate, withOutline);
    selected.push(entry);
    usedBytes += entry.bytes;
  }

  let truncated = false;
  for (const candidate of deduped.filter((entry) => !REQUIRED_REASONS.has(entry.reason))) {
    const entry = await materializeEntry(absoluteRoot, candidate, withOutline);
    if (selected.length >= fileBudget || usedBytes + entry.bytes > byteBudget) {
      truncated = true;
      continue;
    }
    selected.push(entry);
    usedBytes += entry.bytes;
  }

  const overBudget = selected.length > fileBudget || usedBytes > byteBudget;

  return {
    ok: true,
    files: selected,
    truncated,
    overBudget,
    stale,
    fallback: !indexUsable || anyUnresolved ? 'path-only' : null,
    bytes: usedBytes,
    fingerprint: recordedFingerprint,
  };
}

function normalizeBudget(value, defaultValue) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : defaultValue;
}

function normalizeTargets(targets) {
  const list = Array.isArray(targets) ? targets : [targets];
  const seen = new Set();
  const normalized = [];
  for (const raw of list) {
    const value = String(raw ?? '').trim();
    if (!value || seen.has(value)) {
      continue;
    }
    seen.add(value);
    normalized.push(value);
  }
  return normalized;
}

function normalizeTargetPath(target) {
  return String(target ?? '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
}

async function materializeEntry(absoluteRoot, candidate, withOutline) {
  const outline = withOutline
    ? await getFileOutline({ rootDir: absoluteRoot, filePath: candidate.path }).catch(() => [])
    : [];
  const row = { path: candidate.path, reason: candidate.reason, outline, bytes: 0 };
  row.bytes = Buffer.byteLength(JSON.stringify({ path: row.path, reason: row.reason, outline }));
  return row;
}

async function readJsonArtifact(rootDir, artifactName) {
  try {
    const content = await fs.readFile(getArtifactPath(rootDir, artifactName), 'utf8');
    return JSON.parse(content);
  } catch {
    return null;
  }
}

// Same gate queryIndex applies (C92-B-03): artifacts written under a different
// INDEX_SCHEMA_VERSION are treated as absent. Item artifacts (files.json) must
// carry an `items` array; meta.json has none, so schema currency is its only gate.
function isValidItemArtifact(artifact) {
  return Boolean(
    artifact
    && typeof artifact === 'object'
    && Array.isArray(artifact.items)
    && artifact.schemaVersion === INDEX_SCHEMA_VERSION,
  );
}

function isValidSchemaArtifact(artifact) {
  return Boolean(artifact && typeof artifact === 'object' && artifact.schemaVersion === INDEX_SCHEMA_VERSION);
}

function normalizeRecordedFingerprint(raw) {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  return {
    fileCount: Number(raw.fileCount),
    newestMtimeMs: Number(raw.newestMtimeMs),
    digest: typeof raw.digest === 'string' ? raw.digest : null,
  };
}

function isFingerprintStale(recorded, current) {
  return recorded.fileCount !== current.fileCount || recorded.newestMtimeMs !== current.newestMtimeMs;
}

// Mirrors createSourceFingerprint's normalization (buildIndex.js) for the two
// fields the plan's staleness contract compares: fileCount and newestMtimeMs.
function fingerprintMetaFromEntries(rootDir, entries) {
  let fileCount = 0;
  let newestMtimeMs = 0;
  for (const entry of Array.isArray(entries) ? entries : []) {
    const filePath = normalizeRelative(rootDir, entry?.absolutePath ?? '');
    if (!filePath || filePath === '.' || filePath.startsWith('../') || path.isAbsolute(filePath)) {
      continue;
    }
    fileCount += 1;
    newestMtimeMs = Math.max(newestMtimeMs, Number(entry.mtimeMs ?? -1));
  }
  return { fileCount, newestMtimeMs };
}
