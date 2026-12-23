import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { collectSkillAccuracy } from '../../src/diagnostics/skillAccuracy.js';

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
    ...overrides,
  };
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-skill-accuracy-'));
  cacheDir = path.join(tmpDir, '.ukit', 'storage', 'cache');
  ledgerDir = path.join(cacheDir, 'exec-ledger');
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('collectSkillAccuracy', () => {
  it('joins audit skillIds to ledger writeSucceeded', async () => {
    await writeAudit([
      auditEntry({ requestKey: 'route-v3:k1', skillIds: ['x'] }),
    ]);
    await writeLedger('l1.json', { requestKey: 'route-v3:k1', writeSucceeded: true });
    const result = await collectSkillAccuracy(tmpDir);
    expect(result.skills.x).toEqual({
      triggers: 1, joined: 1, writeOk: 1, writeFail: 0,
      verifyOk: 0, verifyFail: 0, rescue: 0, accuracy: 1,
    });
    expect(result.joined).toBe(1);
  });

  it('ignores audit rows without skillIds but still joins', async () => {
    await writeAudit([
      auditEntry({ requestKey: 'route-v3:k1' }), // no skillIds field
      auditEntry({ requestKey: 'route-v3:k2', skillIds: ['x'] }),
    ]);
    await writeLedger('l1.json', { requestKey: 'route-v3:k1', writeSucceeded: true });
    await writeLedger('l2.json', { requestKey: 'route-v3:k2', writeSucceeded: true });
    const result = await collectSkillAccuracy(tmpDir);
    expect(result.skills.x.triggers).toBe(1);
    expect(result.skills.x.joined).toBe(1);
    expect(result.joined).toBe(1); // joined counts only skill-carrying rows? or all audit rows
  });

  it('ignores ledgers without matching audit rows', async () => {
    await writeAudit([
      auditEntry({ requestKey: 'route-v3:k1', skillIds: ['x'] }),
    ]);
    await writeLedger('l1.json', { requestKey: 'route-v3:k1', writeSucceeded: true });
    await writeLedger('l2.json', { requestKey: 'route-v3:orphan', writeSucceeded: false });
    const result = await collectSkillAccuracy(tmpDir);
    expect(result.skills.x.joined).toBe(1);
    expect(result.skills.x.accuracy).toBe(1);
  });

  it('populates lowAccuracy when triggers>=2 and accuracy<0.5', async () => {
    await writeAudit([
      auditEntry({ requestKey: 'route-v3:k1', skillIds: ['x'] }),
      auditEntry({ requestKey: 'route-v3:k2', skillIds: ['x'] }),
      auditEntry({ requestKey: 'route-v3:k3', skillIds: ['x'] }),
    ]);
    await writeLedger('l1.json', { requestKey: 'route-v3:k1', writeSucceeded: true });
    await writeLedger('l2.json', { requestKey: 'route-v3:k2', writeSucceeded: false });
    await writeLedger('l3.json', { requestKey: 'route-v3:k3', writeSucceeded: false });
    const result = await collectSkillAccuracy(tmpDir);
    expect(result.skills.x.accuracy).toBeCloseTo(1 / 3);
    expect(result.lowAccuracy).toContainEqual({ id: 'x', accuracy: result.skills.x.accuracy });
  });

  it('writes skill-accuracy.json artifact under .ukit/storage/learning/', async () => {
    await writeAudit([auditEntry({ requestKey: 'route-v3:k1', skillIds: ['x'] })]);
    await writeLedger('l1.json', { requestKey: 'route-v3:k1', writeSucceeded: true });
    await collectSkillAccuracy(tmpDir);
    const raw = await fs.readFile(
      path.join(tmpDir, '.ukit', 'storage', 'learning', 'skill-accuracy.json'), 'utf8');
    expect(JSON.parse(raw).skills.x.triggers).toBe(1);
  });

  async function writeSegments(entries) {
    await fs.mkdir(cacheDir, { recursive: true });
    await fs.writeFile(
      path.join(cacheDir, 'route-audit.segments.jsonl'),
      entries.map((entry) => JSON.stringify(entry)).join('\n') + '\n',
    );
  }

  it('joins skillIds from rows spilled to route-audit.segments.jsonl', async () => {
    // Ring is full (40 rows) and the skill row was evicted to the segments
    // sidecar — collectSkillAccuracy must still join it (BL-003 + BL-004).
    await writeAudit([
      ...Array.from({ length: 40 }, (_, i) => auditEntry({ requestKey: `route-v3:ring-${i}` })),
    ]);
    await writeSegments([
      auditEntry({ requestKey: 'route-v3:evicted', skillIds: ['code-review'], routeFingerprint: 'routefp-v3:x' }),
    ]);
    await writeLedger('l1.json', { requestKey: 'route-v3:evicted', writeSucceeded: true });

    const result = await collectSkillAccuracy(tmpDir);
    expect(result.auditRowsScanned).toBe(41);
    expect(result.joined).toBeGreaterThanOrEqual(1);
    expect(result.skills['code-review']).toEqual({
      triggers: 1, joined: 1, writeOk: 1, writeFail: 0,
      verifyOk: 0, verifyFail: 0, rescue: 0, accuracy: 1,
    });
  });

  it('a report-only route that wrote nothing is no miss; a write route without a write still is', async () => {
    await writeAudit(['k1', 'k2'].flatMap((k) => [
      auditEntry({ requestKey: `route-v3:r-${k}`, skillIds: ['review'], taskKind: 'READ_ONLY' }),
      auditEntry({ requestKey: `route-v3:w-${k}`, skillIds: ['fix'], taskKind: 'CODE_IMPLEMENTATION' }),
    ]));
    for (const k of ['r-k1', 'r-k2', 'w-k1', 'w-k2']) await writeLedger(`${k}.json`, { requestKey: `route-v3:${k}`, writeSucceeded: false });
    const { skills, lowAccuracy } = await collectSkillAccuracy(tmpDir);
    expect(skills.review).toMatchObject({ joined: 2, writeFail: 0, reportOnly: 2, accuracy: null });
    expect(skills.fix).toMatchObject({ joined: 2, writeFail: 2, accuracy: 0 });
    expect(lowAccuracy.map((x) => x.id)).toEqual(['fix']);
  });

  it('dedupes ring vs segment rows sharing requestKey — counted once', async () => {
    await writeAudit([
      auditEntry({ requestKey: 'route-v3:k1', skillIds: ['x'] }),
    ]);
    await writeSegments([
      auditEntry({ requestKey: 'route-v3:k1', skillIds: ['x'] }),
    ]);
    await writeLedger('l1.json', { requestKey: 'route-v3:k1', writeSucceeded: true });

    const result = await collectSkillAccuracy(tmpDir);
    expect(result.auditRowsScanned).toBe(2);
    expect(result.joined).toBe(1);
    expect(result.skills.x.triggers).toBe(1);
  });

  it('never throws on empty project', async () => {
    const result = await collectSkillAccuracy(tmpDir);
    expect(result.skills).toEqual({});
    expect(result.joined).toBe(0);
  });
});

// C92-H-05: documented bound contract — readers consume at most the newest
// 256 KiB tail of route-audit.segments.jsonl (same cap as retriever lanes).
const SEGMENTS_TAIL_CAP_BYTES = 256 * 1024;

describe('collectSkillAccuracy — bounded segments read (C92-H-05)', () => {
  const segmentsPath = () => path.join(cacheDir, 'route-audit.segments.jsonl');

  async function writeSegmentsRaw(body) {
    await fs.mkdir(cacheDir, { recursive: true });
    await fs.writeFile(segmentsPath(), body);
  }

  // Rows sized so the file clearly exceeds the SEGMENTS_TAIL_CAP_BYTES tail cap.
  function bigRow(index) {
    return auditEntry({
      requestKey: `route-v3:big-${index}`,
      ts: Date.UTC(2026, 0, 1) + index * 1000,
      skillIds: ['bounded-skill'],
      note: 'x'.repeat(900),
    });
  }

  it('regression: a sidecar past the byte cap reads only a bounded tail slice', async () => {
    const rowCount = 1200;
    const lines = Array.from({ length: rowCount }, (_, i) => JSON.stringify(bigRow(i)));
    await writeSegmentsRaw(`${lines.join('\n')}\n`);
    expect((await fs.stat(segmentsPath())).size).toBeGreaterThan(SEGMENTS_TAIL_CAP_BYTES);
    await writeAudit([]);

    const result = await collectSkillAccuracy(tmpDir);

    expect(result.error).toBeUndefined();
    expect(result.auditRowsScanned).toBeGreaterThan(0);
    expect(result.auditRowsScanned).toBeLessThan(rowCount);
    expect(result.auditRowsScanned).toBeLessThanOrEqual(Math.ceil(SEGMENTS_TAIL_CAP_BYTES / 950) + 1);
    expect(result.skills['bounded-skill'].triggers).toBe(result.auditRowsScanned);
  });

  it('keeps the most recent rows, not the oldest (tail-anchored)', async () => {
    const rowCount = 1000;
    const rows = Array.from({ length: rowCount }, (_, i) => bigRow(i));
    rows[0].skillIds = ['oldest-only'];
    rows[rowCount - 1].skillIds = ['newest-only'];
    await writeSegmentsRaw(`${rows.map((r) => JSON.stringify(r)).join('\n')}\n`);
    await writeAudit([]);

    const result = await collectSkillAccuracy(tmpDir);

    expect(result.auditRowsScanned).toBeLessThan(rowCount);
    expect(result.skills['newest-only']?.triggers).toBe(1);
    expect(result.skills['oldest-only']).toBeUndefined();
  });

  it('a small sidecar is fully consumed — identical metrics under the cap', async () => {
    const spilled = Array.from({ length: 10 }, (_, i) =>
      auditEntry({ requestKey: `route-v3:s${i}`, skillIds: ['small-file'] }));
    await writeSegmentsRaw(spilled.map((entry) => JSON.stringify(entry)).join('\n') + '\n');
    await writeAudit([]);
    for (let i = 0; i < 10; i += 1) {
      await writeLedger(`sess-s${i}.json`, { requestKey: `route-v3:s${i}`, writeSucceeded: true });
    }

    const result = await collectSkillAccuracy(tmpDir);
    expect(result.auditRowsScanned).toBe(10);
    expect(result.skills['small-file'].triggers).toBe(10);
    expect(result.skills['small-file'].joined).toBe(10);
  });

  it('tolerates a truncated final line — valid rows joined, fragment skipped', async () => {
    const spilled = Array.from({ length: 10 }, (_, i) =>
      auditEntry({ requestKey: `route-v3:t${i}`, skillIds: ['trunc-tail'] }));
    const last = JSON.stringify(auditEntry({ requestKey: 'route-v3:cut', skillIds: ['cut'] }));
    await writeSegmentsRaw(
      spilled.map((entry) => JSON.stringify(entry)).join('\n')
        + `\n${last.slice(0, last.length - 20)}`,
    );
    await writeAudit([]);

    const result = await collectSkillAccuracy(tmpDir);
    expect(result.error).toBeUndefined();
    expect(result.auditRowsScanned).toBe(10);
    expect(result.skills['trunc-tail'].triggers).toBe(10);
    expect(result.skills.cut).toBeUndefined();
  });
});
