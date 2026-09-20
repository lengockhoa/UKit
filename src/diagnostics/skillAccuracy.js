// skillAccuracy.js — per-skill trigger accuracy collector (SPEC C32 §5a).
//
// Joins route-audit entries carrying `skillIds` (FR-202) to exec-ledger
// ledgers via `requestKey` (same join discipline as routeOutcomes.js) and
// aggregates per-skill counters:
//   triggers  = audit rows listing the skill
//   joined    = those matched to a ledger
//   accuracy  = joined === 0 ? null : writeOk / joined
//   verifyOk/verifyFail/rescue reported separately for nuance.
// Skills with triggers >= 2 && accuracy !== null && accuracy < 0.5 are also
// copied into `lowAccuracy` for quick scanning.
//
// Contracts: NEVER THROWS — missing/malformed telemetry → zeroed result with
// `error` field. Only side effect is the advisory artifact
// `.ukit/storage/learning/skill-accuracy.json` (tmp+rename, non-fatal).
// Gated by config `learning?.feedback?.enabled !== false` (default true).

import fs from 'node:fs/promises';
import path from 'node:path';
import { listLedgerFiles, LEDGER_DIR_REL } from './ledgerFiles.js';

const CACHE_DIR_REL = path.join('.ukit', 'storage', 'cache');
const AUDIT_REL = path.join(CACHE_DIR_REL, 'route-audit.json');
const ARTIFACT_REL = path.join('.ukit', 'storage', 'learning', 'skill-accuracy.json');
const CONFIG_REL = path.join('.ukit', 'storage', 'config.json');
const MAX_SKILL_IDS = 8;

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function zeroedResult(extra = {}) {
  return {
    generatedAt: new Date().toISOString(),
    auditRowsScanned: 0,
    ledgersScanned: 0,
    joined: 0,
    skills: {},
    lowAccuracy: [],
    ...extra,
  };
}

function emptySkillBucket() {
  return {
    triggers: 0,
    joined: 0,
    writeOk: 0,
    writeFail: 0,
    verifyOk: 0,
    verifyFail: 0,
    rescue: 0,
    accuracy: null,
  };
}

async function readJson(filePath) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch {
    return null;
  }
}

// Default true when `learning`/`feedback` is absent (namespace lands in TASK-232).
async function feedbackEnabled(projectRoot) {
  const config = await readJson(path.join(projectRoot, CONFIG_REL));
  return config?.learning?.feedback?.enabled !== false;
}

function skillIdsOf(entry) {
  if (!Array.isArray(entry?.skillIds)) return [];
  return entry.skillIds
    .filter((id) => typeof id === 'string' && id)
    .slice(0, MAX_SKILL_IDS);
}

async function writeArtifact(filePath, result) {
  const dir = path.dirname(filePath);
  const tmp = path.join(dir, `.skill-accuracy-${process.pid}.tmp`);
  try {
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(tmp, JSON.stringify(result, null, 2));
    await fs.rename(tmp, filePath);
  } catch {
    await fs.rm(tmp, { force: true }).catch(() => {});
  }
}

/**
 * Collect per-skill trigger accuracy by joining route-audit `skillIds` to
 * exec-ledger ledgers on `requestKey`.
 *
 * @param {string} projectRoot repository root containing `.ukit/storage/`.
 * @param {{ limitLedgers?: number }} [options]
 * @returns {Promise<object>} never throws.
 */
export async function collectSkillAccuracy(projectRoot, { limitLedgers = 500 } = {}) {
  const result = zeroedResult();
  try {
    if (!(await feedbackEnabled(projectRoot))) {
      return result;
    }

    const auditDoc = await readJson(path.join(projectRoot, AUDIT_REL));
    const auditEntries = Array.isArray(auditDoc?.entries)
      ? auditDoc.entries.filter(isObject)
      : [];
    result.auditRowsScanned = auditEntries.length;

    const ledgerDir = path.join(projectRoot, LEDGER_DIR_REL);
    const ledgerNames = await listLedgerFiles(ledgerDir, limitLedgers);
    const ledgerByKey = new Map();
    for (const name of ledgerNames) {
      const ledger = await readJson(path.join(ledgerDir, name));
      if (!isObject(ledger)) continue;
      result.ledgersScanned += 1;
      if (typeof ledger.requestKey === 'string' && ledger.requestKey) {
        ledgerByKey.set(ledger.requestKey, ledger);
      }
    }

    for (const entry of auditEntries) {
      const ids = skillIdsOf(entry);
      if (ids.length === 0) continue;
      const ledger = typeof entry.requestKey === 'string'
        ? ledgerByKey.get(entry.requestKey)
        : undefined;
      for (const id of ids) {
        const bucket = result.skills[id] ??= emptySkillBucket();
        bucket.triggers += 1;
        if (!ledger) continue;
        bucket.joined += 1;
        if (ledger.writeSucceeded === true) bucket.writeOk += 1;
        else if (ledger.writeAttempted === true || ledger.writeSucceeded === false) {
          bucket.writeFail += 1;
        }
        if (ledger.verificationSucceeded === true) bucket.verifyOk += 1;
        if (ledger.verificationFailed === true) bucket.verifyFail += 1;
        if (entry.rescueMode != null) bucket.rescue += 1;
      }
      if (ledger) result.joined += 1;
    }

    for (const [id, bucket] of Object.entries(result.skills)) {
      bucket.accuracy = bucket.joined === 0 ? null : bucket.writeOk / bucket.joined;
      if (bucket.triggers >= 2 && bucket.accuracy !== null && bucket.accuracy < 0.5) {
        result.lowAccuracy.push({ id, accuracy: bucket.accuracy });
      }
    }
    result.lowAccuracy.sort((a, b) => a.accuracy - b.accuracy);
  } catch (error) {
    result.error = error?.message ?? String(error);
  }

  await writeArtifact(path.join(projectRoot, ARTIFACT_REL), result);
  return result;
}
