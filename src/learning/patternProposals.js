// patternProposals.js — promotion lane step 1 (FR-204 / TASK-230).
//
// Turns mined failure patterns (`.ukit/storage/cache/failure-patterns.json`,
// C31 artifact) into pending pattern-candidate records for human
// `ukit memory approve`. Dry-run by default; `dryRun: false` writes via
// `proposePatternCandidate` from `src/core/memory/store.js`.
//
// Contracts:
//   * NEVER THROWS — missing artifact, unreadable ledgers, store failures →
//     partial result with `error` field, no exception escapes.
//   * Nothing auto-promotes: candidates stay `pending`.
//   * Eligible: count >= minCount AND sessions >= 2.
//   * Dedupe: normalized-text OR meta.signature match against existing pending
//     candidates and active v2 records → status 'duplicate', no write.

import fs from 'node:fs/promises';
import path from 'node:path';
import {
  listPendingPatternCandidates,
  proposePatternCandidate,
} from '../core/memory/store.js';

const ARTIFACT_REL = path.join('.ukit', 'storage', 'cache', 'failure-patterns.json');
const MIN_SESSIONS = 2;

function normalizeText(text) {
  return String(text ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function candidateText(pattern) {
  const firstFile = Array.isArray(pattern.files) && pattern.files.length > 0
    ? pattern.files[0]
    : 'the affected files';
  return `Verification pattern "${pattern.signature}" failed ${pattern.count}× across ${pattern.sessions} sessions — check ${firstFile} before retrying.`;
}

async function loadPatterns(projectRoot) {
  try {
    const raw = await fs.readFile(path.join(projectRoot, ARTIFACT_REL), 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.patterns)) return parsed.patterns;
  } catch {
    // Artifact absent/corrupt → lazy re-mine below.
  }
  try {
    const mod = await import('../diagnostics/failurePatterns.js');
    if (typeof mod?.mineFailurePatterns !== 'function') return [];
    const mined = await mod.mineFailurePatterns(projectRoot, { minCount: 1 });
    return Array.isArray(mined?.patterns) ? mined.patterns : [];
  } catch {
    return [];
  }
}

async function knownSignaturesAndTexts(projectRoot, projectId) {
  const signatures = new Set();
  const texts = new Set();
  try {
    const pending = await listPendingPatternCandidates(projectRoot, projectId);
    for (const entry of pending) {
      texts.add(normalizeText(entry.text));
      // Legacy pending candidates carry `signature` at top level (v2 records
      // carry it under meta, collected below). Missing this let a same-signature
      // pattern with a changed count/text slip past dedupe as 'proposed'.
      if (typeof entry.signature === 'string' && entry.signature) {
        signatures.add(entry.signature);
      }
    }
  } catch {
    // listing failed → degrade, store dedupe is last line of defense
  }
  try {
    const { queryRecords } = await import('../core/memory/storeV2.js');
    const records = await queryRecords(projectRoot, { projectId });
    for (const record of records) {
      if (typeof record?.meta?.signature === 'string') {
        signatures.add(record.meta.signature);
      }
      if (record?.status === 'active' || record?.meta?.legacyStatus === 'pending') {
        texts.add(normalizeText(record.text));
      }
    }
  } catch {
    // v2 store unavailable → degrade
  }
  return { signatures, texts };
}

/**
 * Propose pending pattern-candidates from mined failure patterns.
 *
 * @param {string} projectRoot
 * @param {string} projectId
 * @param {{ minCount?: number, dryRun?: boolean }} [options]
 * @returns {Promise<{generatedAt: string, patternsScanned: number, eligible: number,
 *   proposed: Array<{signature: string, text: string,
 *     status: 'proposed'|'duplicate'|'skipped'}>, dryRun: boolean, error?: string}>}
 */
export async function proposeFromPatterns(projectRoot, projectId, { minCount = 3, dryRun = true } = {}) {
  const result = {
    generatedAt: new Date().toISOString(),
    patternsScanned: 0,
    eligible: 0,
    proposed: [],
    dryRun,
  };

  try {
    const patterns = await loadPatterns(projectRoot);
    result.patternsScanned = patterns.length;
    const known = await knownSignaturesAndTexts(projectRoot, projectId);

    for (const pattern of patterns) {
      const signature = typeof pattern?.signature === 'string' ? pattern.signature : null;
      const count = Number(pattern?.count) || 0;
      const sessions = Number(pattern?.sessions) || 0;
      if (!signature) continue;

      const text = candidateText({ signature, count, sessions, files: pattern.files });
      const eligible = count >= minCount && sessions >= MIN_SESSIONS;
      if (!eligible) {
        result.proposed.push({ signature, text, status: 'skipped' });
        continue;
      }
      result.eligible += 1;

      if (known.signatures.has(signature) || known.texts.has(normalizeText(text))) {
        result.proposed.push({ signature, text, status: 'duplicate' });
        continue;
      }

      if (dryRun) {
        result.proposed.push({ signature, text, status: 'proposed' });
        continue;
      }

      try {
        await proposePatternCandidate(projectRoot, projectId, {
          text,
          category: 'failure-pattern',
          signature,
          detectedFrom: 'memory-learn',
        });
        known.signatures.add(signature);
        known.texts.add(normalizeText(text));
        result.proposed.push({ signature, text, status: 'proposed' });
      } catch (err) {
        result.proposed.push({ signature, text, status: 'skipped' });
        result.error = err?.message ?? String(err);
      }
    }
  } catch (err) {
    result.error = err?.message ?? String(err);
  }

  return result;
}
