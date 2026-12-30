// feedbackEvents.js — labeled wrong-route feedback events collector (SPEC C32 §3b).
//
// Derives labeled events from telemetry already on disk:
//   * rescue          — route-audit entry with `rescueMode != null` → detail = rescueMode
//   * re-route        — consecutive same-fingerprint audit entries where the later
//                       entry changed executionMode (detail "<prev>→<new>")
//   * repeat-stall    — audit `repeatCount >= minRepeat` with no matching
//                       ledger `writeSucceeded` (join on requestKey)
//   * user-correction — manual labels appended by `ukit feedback "<text>"` to
//                       `.ukit/storage/cache/feedback-manual.jsonl`
//
// Contracts:
//   * NEVER THROWS. Missing/malformed telemetry → zeroed result, `error` field
//     on failure. Artifact write failure is non-fatal.
//   * EVIDENCE-ONLY. The only side effect is the advisory artifact
//     `.ukit/storage/learning/feedback-events.json` (tmp+rename).
//   * Gated by config `learning?.feedback?.enabled !== false` (default true;
//     the `learning` namespace lands in TASK-232 so the read is defensive).

import fs from 'node:fs/promises';
import path from 'node:path';
import { listLedgerFiles, LEDGER_DIR_REL } from './ledgerFiles.js';
import { parseHostJson } from '../core/fileOps.js';

const CACHE_DIR_REL = path.join('.ukit', 'storage', 'cache');
const AUDIT_REL = path.join(CACHE_DIR_REL, 'route-audit.json');
const MANUAL_REL = path.join(CACHE_DIR_REL, 'feedback-manual.jsonl');
const ARTIFACT_REL = path.join('.ukit', 'storage', 'learning', 'feedback-events.json');
const CONFIG_REL = path.join('.ukit', 'storage', 'config.json');
const MAX_EVENTS = 200;

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function zeroedResult(extra = {}) {
  return {
    generatedAt: new Date().toISOString(),
    auditRowsScanned: 0,
    ledgersScanned: 0,
    byKind: { rescue: 0, 're-route': 0, 'repeat-stall': 0, 'user-correction': 0 },
    events: [],
    ...extra,
  };
}

async function readJson(filePath) {
  try {
    return parseHostJson(await fs.readFile(filePath, 'utf8'));
  } catch {
    return null;
  }
}

// Default true when `learning`/`feedback` is absent (namespace lands in TASK-232).
async function feedbackEnabled(projectRoot) {
  const config = await readJson(path.join(projectRoot, CONFIG_REL));
  return config?.learning?.feedback?.enabled !== false;
}

// Manual jsonl is field-tolerant: unknown keys ignored, a legacy `context`
// key is treated as an optional extra. Bad lines are skipped, not fatal.
async function readManualEvents(projectRoot, byKind) {
  const events = [];
  let raw;
  try {
    raw = await fs.readFile(path.join(projectRoot, MANUAL_REL), 'utf8');
  } catch {
    return events;
  }
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let record;
    try {
      record = JSON.parse(trimmed);
    } catch {
      continue;
    }
    if (!isObject(record) || typeof record.text !== 'string') continue;
    const event = {
      ts: typeof record.ts === 'number' ? record.ts : 0,
      kind: 'user-correction',
      detail: record.text,
      source: 'manual',
    };
    if (typeof record.targetFile === 'string') event.targetFile = record.targetFile;
    events.push(event);
    byKind['user-correction'] += 1;
  }
  return events;
}

async function writeArtifact(filePath, result) {
  const dir = path.dirname(filePath);
  const tmp = path.join(dir, `.feedback-events-${process.pid}-${Math.random().toString(16).slice(2)}.tmp`);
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
 * Collect labeled wrong-route feedback events.
 *
 * @param {string} projectRoot repository root containing `.ukit/storage/`.
 * @param {{ limitLedgers?: number, minRepeat?: number }} [options]
 * @returns {Promise<{generatedAt: string, auditRowsScanned: number,
 *   ledgersScanned: number, byKind: Record<string, number>,
 *   events: Array<object>, error?: string}>} never throws.
 */
export async function collectFeedbackEvents(projectRoot, { limitLedgers = 500, minRepeat = 2 } = {}) {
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
    const writeOkKeys = new Set();
    for (const name of ledgerNames) {
      const ledger = await readJson(path.join(ledgerDir, name));
      if (!isObject(ledger)) continue;
      result.ledgersScanned += 1;
      if (ledger.writeSucceeded === true && typeof ledger.requestKey === 'string') {
        writeOkKeys.add(ledger.requestKey);
      }
    }

    const events = [];
    for (const entry of auditEntries) {
      const base = {
        ts: typeof entry.ts === 'number' ? entry.ts : 0,
        requestKey: typeof entry.requestKey === 'string' ? entry.requestKey : undefined,
        routeFingerprint: typeof entry.routeFingerprint === 'string' ? entry.routeFingerprint : undefined,
        targetFile: typeof entry.targetFile === 'string' ? entry.targetFile : undefined,
        taskType: typeof entry.taskType === 'string' ? entry.taskType : undefined,
        executionMode: typeof entry.executionMode === 'string' ? entry.executionMode : undefined,
        source: 'derived',
      };

      if (entry.rescueMode != null) {
        events.push({ ...base, kind: 'rescue', detail: String(entry.rescueMode) });
        result.byKind.rescue += 1;
      }

      if ((entry.repeatCount ?? 0) >= minRepeat && !writeOkKeys.has(entry.requestKey)) {
        events.push({ ...base, kind: 'repeat-stall', detail: `repeatCount=${entry.repeatCount}` });
        result.byKind['repeat-stall'] += 1;
      }
    }

    // re-route: audit is newest-first — entry i is the later entry, i+1 the
    // previous one for the same routeFingerprint (BL-018: the fingerprint
    // join, not promptFingerprint + targetFile — same-symptom detection keys
    // on routeFingerprint/requestKey, never session-wide counters).
    for (let i = 0; i < auditEntries.length - 1; i += 1) {
      const later = auditEntries[i];
      const prev = auditEntries[i + 1];
      if (typeof later.routeFingerprint !== 'string' || !later.routeFingerprint) continue;
      if (later.routeFingerprint !== prev.routeFingerprint) continue;
      if (later.wideningBlocked === true) continue;
      const prevMode = prev.executionMode;
      const newMode = later.executionMode;
      if (prevMode == null || newMode == null || prevMode === newMode) continue;
      events.push({
        ts: typeof later.ts === 'number' ? later.ts : 0,
        kind: 're-route',
        requestKey: typeof later.requestKey === 'string' ? later.requestKey : undefined,
        routeFingerprint: later.routeFingerprint,
        targetFile: typeof later.targetFile === 'string' ? later.targetFile : undefined,
        taskType: typeof later.taskType === 'string' ? later.taskType : undefined,
        executionMode: typeof later.executionMode === 'string' ? later.executionMode : undefined,
        detail: `${prevMode}→${newMode}`,
        source: 'derived',
      });
      result.byKind['re-route'] += 1;
    }

    events.push(...await readManualEvents(projectRoot, result.byKind));

    events.sort((a, b) => b.ts - a.ts);
    result.events = events.slice(0, MAX_EVENTS);
  } catch (error) {
    result.error = error?.message ?? String(error);
  }

  await writeArtifact(path.join(projectRoot, ARTIFACT_REL), result);
  return result;
}
