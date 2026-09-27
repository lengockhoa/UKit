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
