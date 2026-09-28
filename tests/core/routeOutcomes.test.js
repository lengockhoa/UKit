import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { collectRouteOutcomes, SEGMENTS_MAX_BYTES } from '../../src/diagnostics/routeOutcomes.js';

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

describe('collectRouteOutcomes — per-(mode,tier) buckets (BL-019)', () => {
  it('buckets joined rows under "<mode>|<tier>" alongside byMode/byTaskType', async () => {
    await writeAudit([
      auditEntry({ requestKey: 'route-v3:a', executionMode: 'local-fix', modelTier: 'code' }),
      auditEntry({ requestKey: 'route-v3:b', executionMode: 'local-fix', modelTier: 'code' }),
      auditEntry({ requestKey: 'route-v3:c', executionMode: 'local-fix', modelTier: 'lite' }),
      auditEntry({ requestKey: 'route-v3:d', executionMode: 'tiny-fix', modelTier: 'lite' }),
    ]);
    await writeLedger('sess-a.json', ledger({ requestKey: 'route-v3:a', writeSucceeded: true }));
    await writeLedger('sess-b.json', ledger({ requestKey: 'route-v3:b', writeSucceeded: false, writeAttempted: true, verificationSucceeded: false, verificationFailed: true }));
    await writeLedger('sess-c.json', ledger({ requestKey: 'route-v3:c', writeSucceeded: true }));
    await writeLedger('sess-d.json', ledger({ requestKey: 'route-v3:d', writeSucceeded: true }));

    const result = await collectRouteOutcomes(tmpDir);
    expect(result.byModeTier['local-fix|code'].joined).toBe(2);
    expect(result.byModeTier['local-fix|code'].writeOk).toBe(1);
    expect(result.byModeTier['local-fix|code'].writeFail).toBe(1);
    expect(result.byModeTier['local-fix|lite'].joined).toBe(1);
    expect(result.byModeTier['tiny-fix|lite'].joined).toBe(1);
    // The additive bucket never replaces the existing mode/task aggregates.
    expect(result.byMode['local-fix'].joined).toBe(3);
  });

  it('buckets audit rows without modelTier as (unclassified) and exposes joinedRows for deriveTierStats', async () => {
    await writeAudit([
      auditEntry({ requestKey: 'route-v3:a', executionMode: 'local-fix', modelTier: 'code' }),
      auditEntry({ requestKey: 'route-v3:b', executionMode: 'local-fix' }),
    ]);
    await writeLedger('sess-a.json', ledger({ requestKey: 'route-v3:a' }));
    await writeLedger('sess-b.json', ledger({ requestKey: 'route-v3:b', writeSucceeded: false }));

    const result = await collectRouteOutcomes(tmpDir);
    expect(result.byModeTier['local-fix|code'].joined).toBe(1);
    expect(result.byModeTier['local-fix|(unclassified)'].joined).toBe(1);
    expect(result.joinedRows).toHaveLength(2);
    const rowA = result.joinedRows.find((row) => row.audit.requestKey === 'route-v3:a');
    expect(rowA.audit.modelTier).toBe('code');
    expect(rowA.ledger.writeSucceeded).toBe(true);
    // deriveTierStats consumes these rows directly — same shape contract.
    const { deriveTierStats } = await import('../../src/index/tierSelection.js');
    const stats = deriveTierStats(result.joinedRows);
    expect(stats.joinedRoutes).toBe(2);
    expect(stats.byModeTier['local-fix|code']).toEqual({ routes: 1, successes: 1, reliability: 1 });
    expect(stats.byModeTier['local-fix|(unclassified)']).toBeUndefined();
  });
});

describe('collectRouteOutcomes — spilled segments (BL-004)', () => {
  async function writeSegments(entries) {
    await fs.mkdir(cacheDir, { recursive: true });
    await fs.writeFile(
      path.join(cacheDir, 'route-audit.segments.jsonl'),
      entries.map((entry) => JSON.stringify(entry)).join('\n') + '\n',
    );
  }

  it('joins audit rows spilled to route-audit.segments.jsonl and keeps coverage >= 0.60', async () => {
    // 45 routed keys: 40 still in the ring, 5 evicted rows in the segments
    // sidecar — the eviction must not starve the join.
    const ring = [];
    const spilled = [];
    for (let i = 0; i < 45; i += 1) {
      (i < 5 ? spilled : ring).push(auditEntry({ requestKey: `route-v3:k${i}` }));
    }
    await writeAudit(ring);
    await writeSegments(spilled);
    for (let i = 0; i < 45; i += 1) {
      await writeLedger(`sess-${i}.json`, ledger({ requestKey: `route-v3:k${i}` }));
    }

    const result = await collectRouteOutcomes(tmpDir);
    expect(result.auditRowsScanned).toBe(45);
    expect(result.joined).toBe(45);
    expect(result.unmatchedAudit).toBe(0);
    expect(result.joinCoverage).toBeGreaterThanOrEqual(0.6);
  });

  it('dedupes on requestKey — the ring row (newest) wins over a spilled twin', async () => {
    await writeAudit([auditEntry({ requestKey: 'route-v3:k1', executionMode: 'local-fix' })]);
    await writeSegments([
      auditEntry({ requestKey: 'route-v3:k1', executionMode: 'local-build', rescueMode: 'replan' }),
    ]);
    await writeLedger('sess-1.json', ledger({ requestKey: `route-v3:k1` }));

    const result = await collectRouteOutcomes(tmpDir);
    expect(result.auditRowsScanned).toBe(2);
    expect(result.joined).toBe(1);
    expect(result.byMode['local-fix'].joined).toBe(1);
    expect(result.byMode['local-build']).toBeUndefined();
  });
});

describe('collectRouteOutcomes — bounded segments read (C92-H-05)', () => {
  const segmentsPath = () => path.join(cacheDir, 'route-audit.segments.jsonl');

  async function writeSegmentsRaw(body) {
    await fs.mkdir(cacheDir, { recursive: true });
    await fs.writeFile(segmentsPath(), body);
  }

  // Rows sized so the file clearly exceeds the SEGMENTS_MAX_BYTES tail cap.
  function bigRow(index) {
    return auditEntry({
      requestKey: `route-v3:big-${index}`,
      ts: Date.UTC(2026, 0, 1) + index * 1000,
      note: 'x'.repeat(900),
    });
  }

  it('regression: a sidecar past the byte cap reads only a bounded tail slice', async () => {
    // ~1.35 MB — far past SEGMENTS_MAX_BYTES; an unbounded slurp scans all 1200.
    const rowCount = 1200;
    const lines = Array.from({ length: rowCount }, (_, i) => JSON.stringify(bigRow(i)));
    await writeSegmentsRaw(`${lines.join('\n')}\n`);
    expect((await fs.stat(segmentsPath())).size).toBeGreaterThan(SEGMENTS_MAX_BYTES);
    await writeAudit([]);

    const result = await collectRouteOutcomes(tmpDir);

    // Bounded: scanned rows ≈ cap ÷ row size, never the whole file.
    expect(result.auditRowsScanned).toBeGreaterThan(0);
    expect(result.auditRowsScanned).toBeLessThan(rowCount);
    expect(result.auditRowsScanned).toBeLessThanOrEqual(Math.ceil(SEGMENTS_MAX_BYTES / 950) + 1);
    // Tail-anchored: the newest row survives the bound.
    expect(result.byMode['local-fix'].routes).toBe(result.auditRowsScanned);
  });

  it('keeps the most recent rows, not the oldest (tail-anchored)', async () => {
    // 1000 rows with monotonic timestamps; oldest/newest carry distinct
    // taskTypes so a head-anchored read is observably wrong.
    const rowCount = 1000;
    const lines = Array.from({ length: rowCount }, (_, i) => JSON.stringify(bigRow(i)));
    lines[0] = JSON.stringify(bigRow(0));
    await writeSegmentsRaw(`${lines.join('\n')}\n`);
    // Rewrite first/last markers via distinct taskType on specific rows.
    const rows = lines.map((l) => JSON.parse(l));
    rows[0].taskType = 'oldest-only';
    rows[rowCount - 1].taskType = 'newest-only';
    await writeSegmentsRaw(`${rows.map((r) => JSON.stringify(r)).join('\n')}\n`);
    await writeAudit([]);

    const result = await collectRouteOutcomes(tmpDir);

    expect(result.auditRowsScanned).toBeLessThan(rowCount);
    expect(result.byTaskType['newest-only']?.routes).toBe(1);
    expect(result.byTaskType['oldest-only']).toBeUndefined();
  });

  it('a small sidecar is fully consumed — identical metrics under the cap', async () => {
    const spilled = Array.from({ length: 10 }, (_, i) =>
      auditEntry({ requestKey: `route-v3:s${i}` }));
    await writeSegmentsRaw(spilled.map((entry) => JSON.stringify(entry)).join('\n') + '\n');
    await writeAudit([]);
    for (let i = 0; i < 10; i += 1) {
      await writeLedger(`sess-s${i}.json`, ledger({ requestKey: `route-v3:s${i}` }));
    }

    const result = await collectRouteOutcomes(tmpDir);
    expect(result.auditRowsScanned).toBe(10);
    expect(result.joined).toBe(10);
    expect(result.unmatchedAudit).toBe(0);
  });

  it('tolerates a truncated final line — valid rows joined, fragment skipped', async () => {
    const spilled = Array.from({ length: 10 }, (_, i) =>
      auditEntry({ requestKey: `route-v3:t${i}` }));
    const last = JSON.stringify(auditEntry({ requestKey: 'route-v3:cut' }));
    await writeSegmentsRaw(
      spilled.map((entry) => JSON.stringify(entry)).join('\n')
        + `\n${last.slice(0, last.length - 20)}`, // mid-append truncation, no newline
    );
    await writeAudit([]);
    for (let i = 0; i < 10; i += 1) {
      await writeLedger(`sess-t${i}.json`, ledger({ requestKey: `route-v3:t${i}` }));
    }

    const result = await collectRouteOutcomes(tmpDir);
    expect(result.error).toBeUndefined();
    expect(result.auditRowsScanned).toBe(10);
    expect(result.joined).toBe(10);
  });
});
