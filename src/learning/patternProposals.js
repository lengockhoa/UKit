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
import { classifyPattern, classifyReedit, refineWithDecision } from './lessonClass.js';
import {
  listPendingPatternCandidates,
  proposePatternCandidate,
} from '../core/memory/store.js';

const ARTIFACT_REL = path.join('.ukit', 'storage', 'cache', 'failure-patterns.json');
const MIN_SESSIONS = 2;
// Unapproved mined lessons expire; approval clears it (store.resolvePatternCandidate).
const LESSON_TTL_DAYS = 90;

function normalizeText(text) {
  return String(text ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
}

// Keys the rules (and, when staged on, the decision plane) call noise. Downgrade
// only: nothing here approves a candidate. `result.decision` reports how many
// real provider answers there were, so a fallback run is distinguishable.
async function noiseSet(items, { client, stage }, result) {
  const refined = await refineWithDecision(items, { client, stage });
  result.decision = refined.meta;
  return new Set(refined.items.filter((i) => i.cls === 'noise').map((i) => i.key));
}

function errorClass(pattern) {
  if (pattern.timedOut) return 'timed out';
  const code = Array.isArray(pattern.exitCodes) ? pattern.exitCodes.find((c) => c !== 0) : undefined;
  return Number.isInteger(code) ? `exit ${code}` : 'exit unproven';
}

// A lesson must name something concrete: the command it failed on and/or a file.
// Returns null when there is nothing to say (no candidate is created then).
function candidateText(pattern) {
  const files = Array.isArray(pattern.files) ? pattern.files : [];
  const commands = Array.isArray(pattern.commands) ? pattern.commands : [];
  if (files.length === 0 && commands.length === 0) return null;
  const seen = files.length > 0 ? `; seen on ${files.slice(0, 2).join(', ')}` : '';
  return `Command "${pattern.signature}" failed ${pattern.count}× across ${pattern.sessions} sessions (${errorClass(pattern)})${seen}.`;
}

async function fileEvidence(projectRoot, files) {
  const out = [];
  for (const file of (Array.isArray(files) ? files : []).slice(0, 2)) {
    try {
      const abs = path.resolve(projectRoot, file);
      if (abs.startsWith(path.resolve(projectRoot) + path.sep) && (await fs.stat(abs)).isFile()) {
        out.push({ kind: 'file', locator: file });
      }
    } catch { /* missing file: no evidence entry */ }
  }
  return out;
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
 * Propose pending candidates from git re-edit mining (reeditMiner.js).
 * Each lesson names the file and carries `commit:<sha>` evidence. Same
 * contracts as proposeFromPatterns: never throws, dry-run by default, nothing
 * auto-promotes.
 *
 * @param {{ reedits: Array<{file:string, fixes:number, sha:string}>, dryRun?: boolean }} options
 */
export async function proposeFromReedits(projectRoot, projectId, {
  reedits = [], dryRun = true, client = null, stage = 'off',
} = {}) {
  const result = { generatedAt: new Date().toISOString(), proposed: [], dryRun };
  try {
    const known = await knownSignaturesAndTexts(projectRoot, projectId);
    const textFor = (r) => `${r.file} needed ${r.fixes} fix commits in the last 90 days (latest ${String(r.sha).slice(0, 7)}); re-read its tests and mirrors before editing.`;
    const valid = (Array.isArray(reedits) ? reedits : []).filter((r) => r?.file && r?.sha);
    const noise = await noiseSet(
      valid.map((r) => ({ key: r.file, text: textFor(r), cls: classifyReedit(r) })),
      { client, stage }, result,
    );
    for (const r of valid) {
      const signature = `reedit:${r.file}`;
      const text = textFor(r);
      if (noise.has(r.file)) {
        result.proposed.push({ signature, text, status: 'skipped' });
        continue;
      }
      if (known.signatures.has(signature)) {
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
          category: 'reedit',
          signature,
          detectedFrom: 'git-reedit',
          ttlDays: LESSON_TTL_DAYS,
          evidence: [{ kind: 'command', locator: `commit:${r.sha}` }, ...(await fileEvidence(projectRoot, [r.file]))],
        });
        known.signatures.add(signature);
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
export async function proposeFromPatterns(projectRoot, projectId, {
  minCount = 3, dryRun = true, client = null, stage = 'off',
} = {}) {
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
    const noise = await noiseSet(
      patterns.filter((p) => typeof p?.signature === 'string'
        && (Number(p.count) || 0) >= minCount && (Number(p.sessions) || 0) >= MIN_SESSIONS)
        .map((p) => ({ key: p.signature, text: candidateText({ ...p }) ?? '', cls: classifyPattern(p) })),
      { client, stage }, result,
    );

    for (const pattern of patterns) {
      const signature = typeof pattern?.signature === 'string' ? pattern.signature : null;
      const count = Number(pattern?.count) || 0;
      const sessions = Number(pattern?.sessions) || 0;
      if (!signature) continue;

      const text = candidateText({
        signature, count, sessions, files: pattern.files, commands: pattern.commands,
        exitCodes: pattern.exitCodes, timedOut: pattern.timedOut,
      });
      const eligible = count >= minCount && sessions >= MIN_SESSIONS;
      if (!eligible || text === null || noise.has(signature)) {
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
          ttlDays: LESSON_TTL_DAYS,
          evidence: await fileEvidence(projectRoot, pattern.files),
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
