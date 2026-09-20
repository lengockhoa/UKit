// Route-outcome join (SPEC §4, SI-102): joins route-audit.json entries to
// per-request exec-ledger ledgers on requestKey and aggregates outcome stats
// per executionMode / taskType. Read-only; never throws.

import fs from 'node:fs/promises';
import path from 'node:path';

const UNCLASSIFIED = '(unclassified)';
const LEDGER_EXCLUDE = new Set(['gate-crash-counter.json']);

function zeroedResult(extra = {}) {
  return {
    generatedAt: new Date().toISOString(),
    ledgersScanned: 0,
    auditRowsScanned: 0,
    joined: 0,
    unmatchedAudit: 0,
    unmatchedLedger: 0,
    byMode: {},
    byTaskType: {},
    joinCoverage: 0,
    ...extra,
  };
}

function emptyBucket() {
  return {
    routes: 0,
    joined: 0,
    writeOk: 0,
    writeFail: 0,
    verifyAttempted: 0,
    verifyOk: 0,
    verifyFail: 0,
    rescue: 0,
    stalled: 0,
  };
}

async function listLedgerFiles(ledgerDir, limitLedgers) {
  let dirents;
  try {
    dirents = await fs.readdir(ledgerDir, { withFileTypes: true });
  } catch {
    return [];
  }
  const candidates = [];
  for (const dirent of dirents) {
    if (!dirent.isFile()) continue;
    const name = dirent.name;
    if (!name.endsWith('.json')) continue;
    if (LEDGER_EXCLUDE.has(name)) continue;
    if (name.includes('.journal') || name.includes('.quarantine')) continue;
    candidates.push(name);
  }
  const withMtime = await Promise.all(candidates.map(async (name) => {
    try {
      const stat = await fs.stat(path.join(ledgerDir, name));
      return { name, mtimeMs: stat.mtimeMs };
    } catch {
      return { name, mtimeMs: 0 };
    }
  }));
  withMtime.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return withMtime.slice(0, Math.max(0, limitLedgers)).map((entry) => entry.name);
}

async function readJson(filePath) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function bump(bucket, ledger, auditEntry) {
  bucket.joined += 1;
  if (ledger.writeSucceeded === true) bucket.writeOk += 1;
  else if (ledger.writeAttempted === true) bucket.writeFail += 1;
  if (ledger.verificationAttempted === true) bucket.verifyAttempted += 1;
  if (ledger.verificationSucceeded === true) bucket.verifyOk += 1;
  if (ledger.verificationFailed === true) bucket.verifyFail += 1;
  if (auditEntry.rescueMode != null) bucket.rescue += 1;
  if ((auditEntry.repeatCount ?? 0) >= 2 && ledger.writeSucceeded !== true) {
    bucket.stalled += 1;
  }
}

export async function collectRouteOutcomes(projectRoot, { limitLedgers = 500 } = {}) {
  try {
    const cacheDir = path.join(projectRoot, '.ukit', 'storage', 'cache');
    const auditDoc = await readJson(path.join(cacheDir, 'route-audit.json'));
    const auditEntries = Array.isArray(auditDoc?.entries) ? auditDoc.entries : [];

    const ledgerDir = path.join(cacheDir, 'exec-ledger');
    const ledgerFiles = await listLedgerFiles(ledgerDir, limitLedgers);
    const ledgers = [];
    for (const name of ledgerFiles) {
      const doc = await readJson(path.join(ledgerDir, name));
      if (doc && typeof doc === 'object') ledgers.push(doc);
    }

    const result = zeroedResult();
    result.ledgersScanned = ledgers.length;
    result.auditRowsScanned = auditEntries.length;

    const auditByKey = new Map();
    for (const entry of auditEntries) {
      if (entry && typeof entry.requestKey === 'string' && entry.requestKey) {
        auditByKey.set(entry.requestKey, entry);
      }
    }
    const ledgerKeys = new Set();
    for (const ledger of ledgers) {
      if (ledger && typeof ledger.requestKey === 'string' && ledger.requestKey) {
        ledgerKeys.add(ledger.requestKey);
      }
    }

    for (const entry of auditByKey.values()) {
      const modeKey = entry.executionMode ?? UNCLASSIFIED;
      const taskKey = entry.taskType ?? UNCLASSIFIED;
      const modeBucket = result.byMode[modeKey] ??= emptyBucket();
      const taskBucket = result.byTaskType[taskKey] ??= emptyBucket();
      modeBucket.routes += 1;
      taskBucket.routes += 1;
      const ledger = ledgers.find((candidate) => candidate.requestKey === entry.requestKey);
      if (!ledger) continue;
      result.joined += 1;
      bump(modeBucket, ledger, entry);
      bump(taskBucket, ledger, entry);
    }

    result.unmatchedAudit = auditByKey.size - result.joined;
    const matchedLedgerKeys = new Set(
      ledgers
        .filter((ledger) => auditByKey.has(ledger?.requestKey))
        .map((ledger) => ledger.requestKey),
    );
    result.unmatchedLedger = ledgerKeys.size - matchedLedgerKeys.size;
    result.joinCoverage = result.joined / Math.max(1, auditByKey.size);
    return result;
  } catch (error) {
    return zeroedResult({ error: error?.message ?? String(error) });
  }
}
