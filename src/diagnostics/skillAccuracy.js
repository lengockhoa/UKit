// skillAccuracy.js — per-skill trigger accuracy collector (SPEC C32 §5a).
//
// Joins route-audit entries carrying `skillIds` (FR-202) to exec-ledger
// ledgers via `requestKey` (same join discipline as routeOutcomes.js) and
// aggregates per-skill counters:
//   triggers  = audit rows listing the skill
//   joined    = those matched to a ledger
//   accuracy  = writeOk / (joined routes that owed or made a write), null when there is none;
//               a report-only route (taskKind READ_ONLY) that wrote nothing did its job and is not a miss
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
import { parseHostJson } from '../core/fileOps.js';

const CACHE_DIR_REL = path.join('.ukit', 'storage', 'cache');
const AUDIT_REL = path.join(CACHE_DIR_REL, 'route-audit.json');
// BL-004: rows evicted past the 40-entry ring cap spill to this append-only
// JSONL sidecar — same row shape; malformed lines skipped like parseSidecarLines.
const SEGMENTS_REL = path.join(CACHE_DIR_REL, 'route-audit.segments.jsonl');

// C92-H-05: the sidecar is append-only with no writer-side cap, so the readers
// bound consumption instead — at most the newest SEGMENTS_MAX_BYTES tail. Same
// 256 KiB as RETRIEVER_LANES_MAX_BYTES (src/core/codeintel/retriever.js:273) and
// routeOutcomes.js's SEGMENTS_MAX_BYTES. Tail-anchored (newest rows kept): a
// head-anchored read would report year-old trigger accuracy as current.
export const SEGMENTS_MAX_BYTES = 256 * 1024;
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
    return parseHostJson(await fs.readFile(filePath, 'utf8'));
  } catch {
    return null;
  }
}

async function readJsonLines(filePath) {
  const rows = [];
  try {
    const stat = await fs.stat(filePath);
    if (!stat.isFile() || stat.size <= 0) {
      return rows;
    }
    let raw;
    if (stat.size <= SEGMENTS_MAX_BYTES) {
      raw = await fs.readFile(filePath, 'utf8');
    } else {
      // Tail-anchored read: newest bytes only, so cost stays flat no matter
      // how old the sidecar gets.
      const handle = await fs.open(filePath, 'r');
      let bytesRead = 0;
      const buffer = Buffer.allocUnsafe(SEGMENTS_MAX_BYTES);
      try {
        ({ bytesRead } = await handle.read(buffer, 0, SEGMENTS_MAX_BYTES, stat.size - SEGMENTS_MAX_BYTES));
      } finally {
        await handle.close().catch(() => {});
      }
      raw = buffer.toString('utf8', 0, bytesRead);
    }
    const lines = raw.split('\n');
    if (stat.size > SEGMENTS_MAX_BYTES) {
      // First line of a byte-offset slice is a fragment — always drop it.
      lines.shift();
    }
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const item = JSON.parse(line);
        if (item && typeof item === 'object') rows.push(item);
      } catch {
        // skip malformed segment lines (incl. a truncated tail mid-append)
      }
    }
  } catch {
    // missing/unreadable sidecar → no spilled rows
  }
  return rows;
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
  const tmp = path.join(dir, `.skill-accuracy-${process.pid}-${Math.random().toString(16).slice(2)}.tmp`);
  try {
    // A read-only report must not create `.ukit/` in a folder UKit was never installed into.
    await fs.access(path.dirname(dir));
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
    // BL-004: rows evicted past the ring cap live in the segments sidecar —
    // they still carry skillIds and must reach the join.
    // Field #8: the sidecar rotates to `.1` past its size cap — older generation first.
    const segmentEntries = [
      ...await readJsonLines(path.join(projectRoot, `${SEGMENTS_REL}.1`)),
      ...await readJsonLines(path.join(projectRoot, SEGMENTS_REL)),
    ].filter(isObject);
    result.auditRowsScanned = auditEntries.length + segmentEntries.length;
    // Dedupe on requestKey (newest wins, per collectRouteOutcomes): last write
    // wins, so scan oldest→newest — segments append oldest→newest (forward),
    // the ring stores newest-first (reversed), and ring rows post-date their
    // spilled twins so the ring is scanned last. Unkeyed rows keep today's
    // pass-through semantics.
    const auditByKey = new Map();
    const unkeyedEntries = [];
    for (const entry of [...segmentEntries, ...auditEntries.slice().reverse()]) {
      if (typeof entry.requestKey === 'string' && entry.requestKey) {
        auditByKey.set(entry.requestKey, entry);
      } else {
        unkeyedEntries.push(entry);
      }
    }
    const dedupedEntries = [...auditByKey.values(), ...unkeyedEntries];
    const ledgerDir = path.join(projectRoot, LEDGER_DIR_REL);
    const ledgerNames = await listLedgerFiles(ledgerDir, limitLedgers);
    const ledgerByKey = new Map();
    for (const name of ledgerNames) {
      const ledger = await readJson(path.join(ledgerDir, name));
      if (!isObject(ledger)) continue;
      result.ledgersScanned += 1;
      if (typeof ledger.requestKey === 'string' && ledger.requestKey) {
        // the files come newest first: of two ledgers for one request the newest counts
        if (!ledgerByKey.has(ledger.requestKey)) ledgerByKey.set(ledger.requestKey, ledger);
      }
    }

    for (const entry of dedupedEntries) {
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
        else if (entry.taskKind === 'READ_ONLY' && ledger.writeAttempted !== true) bucket.reportOnly = (bucket.reportOnly ?? 0) + 1;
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
      const scored = bucket.joined - (bucket.reportOnly ?? 0);
      bucket.accuracy = scored === 0 ? null : bucket.writeOk / scored;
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
