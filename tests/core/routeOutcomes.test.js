import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { collectRouteOutcomes } from '../../src/diagnostics/routeOutcomes.js';

let tmpDir;
let cacheDir;
let ledgerDir;

async function writeAudit(entries) {
  await fs.mkdir(cacheDir, { recursive: true });
  await fs.writeFile(
    path.join(cacheDir, 'route-audit.json'),
    JSON.stringify({ entries }),
  );
}

async function writeLedger(name, obj) {
  await fs.mkdir(ledgerDir, { recursive: true });
  await fs.writeFile(path.join(ledgerDir, name), JSON.stringify(obj));
}

function auditEntry(overrides = {}) {
  return {
    ts: Date.UTC(2026, 8, 20),
    source: 'route-task',
    requestKey: 'route-v3:aaa',
    taskType: 'bugfix',
    executionMode: 'local-fix',
    repeatCount: 0,
    rescueMode: null,
    ...overrides,
  };
}

function ledger(overrides = {}) {
  return {
    version: 1,
    sessionKey: 'sess-1',
    sessionId: 'sess-1',
    requestKey: 'route-v3:aaa',
    writeAttempted: true,
    writeSucceeded: true,
    verificationAttempted: true,
    verificationSucceeded: true,
    verificationFailed: false,
    receipts: [],
    ...overrides,
  };
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-route-outcomes-'));
  cacheDir = path.join(tmpDir, '.ukit', 'storage', 'cache');
  ledgerDir = path.join(cacheDir, 'exec-ledger');
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('collectRouteOutcomes', () => {
  it('joins on requestKey and aggregates per-mode stats', async () => {
    await writeAudit([auditEntry()]);
    await writeLedger('sess-1.json', ledger());

    const result = await collectRouteOutcomes(tmpDir);
    expect(result.joined).toBe(1);
    expect(result.byMode['local-fix'].writeOk).toBe(1);
    expect(result.byMode['local-fix'].verifyOk).toBe(1);
    expect(result.byTaskType.bugfix.writeOk).toBe(1);
    expect(result.joinCoverage).toBe(1);
  });

  it('counts unmatched rows on both sides and computes coverage', async () => {
    await writeAudit([auditEntry(), auditEntry({ requestKey: 'route-v3:no-ledger' })]);
    await writeLedger('sess-1.json', ledger());
    await writeLedger('sess-2.json', ledger({ sessionKey: 'sess-2', requestKey: 'route-v3:orphan' }));

    const result = await collectRouteOutcomes(tmpDir);
    expect(result.joined).toBe(1);
    expect(result.unmatchedAudit).toBe(1);
    expect(result.unmatchedLedger).toBe(1);
    expect(result.joinCoverage).toBeCloseTo(0.5);
  });

  it('returns zeroed result when telemetry dirs are absent', async () => {
    const result = await collectRouteOutcomes(tmpDir);
    expect(result.ledgersScanned).toBe(0);
    expect(result.auditRowsScanned).toBe(0);
    expect(result.joined).toBe(0);
    expect(result.byMode).toEqual({});
  });

  it('skips malformed ledger JSON and still joins good ledgers', async () => {
    await writeAudit([auditEntry()]);
    await writeLedger('sess-1.json', ledger());
    await fs.writeFile(path.join(ledgerDir, 'bad.json'), '{not valid json');
    // sibling exclusions
    await fs.writeFile(path.join(ledgerDir, 'gate-crash-counter.json'), JSON.stringify({ count: 3 }));
    await fs.writeFile(path.join(ledgerDir, 'sess-1.json.journal'), '{}');

    const result = await collectRouteOutcomes(tmpDir);
    expect(result.ledgersScanned).toBe(1);
    expect(result.joined).toBe(1);
  });

  it('buckets null executionMode/taskType as (unclassified)', async () => {
    await writeAudit([auditEntry({ executionMode: null, taskType: null })]);
    await writeLedger('sess-1.json', ledger());

    const result = await collectRouteOutcomes(tmpDir);
    expect(result.byMode['(unclassified)'].joined).toBe(1);
    expect(result.byTaskType['(unclassified)'].writeOk).toBe(1);
  });

  it('counts rescue and stalled outcomes', async () => {
    await writeAudit([auditEntry({ rescueMode: 'replan', repeatCount: 3 })]);
    await writeLedger('sess-1.json', ledger({ writeSucceeded: false, verificationSucceeded: false, verificationFailed: true }));

    const result = await collectRouteOutcomes(tmpDir);
    const bucket = result.byMode['local-fix'];
    expect(bucket.writeFail).toBe(1);
    expect(bucket.verifyFail).toBe(1);
    expect(bucket.rescue).toBe(1);
    expect(bucket.stalled).toBe(1);
  });
});
