// What the command line helpers resolve-context, verify-context and triage share: a fresh index before they answer, the
// sentence they work with, and the direct tests of the target. The index core is used through its namespace, because a
// project in the middle of an update may still have an older one.
import * as indexCore from './index-core.mjs';
import { isTestLikeFile, unique } from './kit.mjs';

const { DEFAULT_INDEX_CACHE_MAX_AGE_MS, buildCodeIndex, getIndexArtifactGeneratedAt } = indexCore;

export async function ensureFreshIndex({ rootDir, logPrefix }) {
  if (typeof indexCore.ensureIndexFresh === 'function') {
    return indexCore.ensureIndexFresh({ rootDir, logPrefix });
  }
  const lastRefreshMs = await getIndexArtifactGeneratedAt({ rootDir });
  const stale = lastRefreshMs === null
    ? true
    : typeof indexCore.isIndexStale === 'function'
      ? await indexCore.isIndexStale({
          rootDir,
          maxAgeMs: DEFAULT_INDEX_CACHE_MAX_AGE_MS,
          now: Date.now(),
          generatedAtMs: lastRefreshMs,
        })
      : (Date.now() - lastRefreshMs) > DEFAULT_INDEX_CACHE_MAX_AGE_MS;
  if (!stale) return lastRefreshMs;
  const summary = await buildCodeIndex({ rootDir });
  // Prefer the build's own generatedAtMs; only re-read when the stubbed
  // build didn't report one (keeps generatedAt call count at 1).
  return Number.isFinite(summary?.generatedAtMs)
    ? summary.generatedAtMs
    : getIndexArtifactGeneratedAt({ rootDir });
}

export function deriveHelperIntent({ intent = '', targetFile = null } = {}) {
  const normalizedIntent = String(intent || '').trim();
  if (normalizedIntent) {
    return normalizedIntent;
  }

  const normalizedTarget = String(targetFile || '').trim();
  if (!normalizedTarget) {
    return '';
  }

  if (/^docs\//i.test(normalizedTarget)) {
    return `update docs for ${normalizedTarget}`;
  }

  return `work on ${normalizedTarget}`;
}

export function expandHelperContext(contextResult) {
  if (!contextResult) {
    return contextResult;
  }

  const directTests = (contextResult.primaryTargets ?? []).filter(isTestLikeFile);
  if (directTests.length === 0) {
    return contextResult;
  }

  const relatedTests = unique([
    ...(contextResult.relatedTests ?? []),
    ...directTests,
  ]);
  const relatedTestExplanations = mergeRelatedTestExplanations(
    contextResult.explanations?.relatedTests ?? [],
    directTests,
  );

  return {
    ...contextResult,
    relatedTests,
    explanations: {
      ...(contextResult.explanations ?? {}),
      relatedTests: relatedTestExplanations,
    },
  };
}

function mergeRelatedTestExplanations(existingExplanations = [], directTests = []) {
  const next = [...existingExplanations];

  for (const filePath of directTests) {
    const existing = next.find((entry) => entry.filePath === filePath);
    const reason = `direct test target ${filePath}`;
    if (!existing) {
      next.push({ filePath, reason });
      continue;
    }
    if (!String(existing.reason || '').includes(reason)) {
      existing.reason = existing.reason
        ? `${existing.reason}; ${reason}`
        : reason;
    }
  }

  return next;
}
