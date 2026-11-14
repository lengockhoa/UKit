import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { mineFailurePatterns } from '../../src/diagnostics/failurePatterns.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-failpat-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

const LEDGER_DIR = () => path.join(tmpDir, '.ukit', 'storage', 'cache', 'exec-ledger');
const ARTIFACT = () => path.join(tmpDir, '.ukit', 'storage', 'cache', 'failure-patterns.json');

async function writeLedger(name, ledger) {
  await fs.mkdir(LEDGER_DIR(), { recursive: true });
  await fs.writeFile(path.join(LEDGER_DIR(), name), JSON.stringify(ledger));
}

function verifyReceipt(command, success, extra = {}) {
  return { ts: Date.now(), kind: 'verification', success, command, ...extra };
}

describe('mineFailurePatterns', () => {
  it('groups two ledgers failing `yarn test foo` into one pattern', async () => {
    await writeLedger('a.json', {
      sessionId: 's1',
      verificationFailed: true,
      receipts: [verifyReceipt('yarn test foo', false)],
    });
    await writeLedger('b.json', {
      sessionId: 's2',
      verificationFailed: true,
      receipts: [verifyReceipt('yarn test bar', false)],
    });

    const result = await mineFailurePatterns(tmpDir);

    expect(result.ledgersScanned).toBe(2);
    expect(result.ledgersWithFailures).toBe(2);
    expect(result.patterns.length).toBe(1);
    expect(result.patterns[0].signature).toBe('yarn test');
    expect(result.patterns[0].count).toBe(2);
    expect(result.patterns[0].sessions).toBe(2);
    expect(result.patterns[0].commands.length).toBeGreaterThan(0);
  });

  it('normalizes path/number args so differing commands share a signature', async () => {
    await writeLedger('a.json', {
      sessionId: 's1',
      receipts: [verifyReceipt('vitest run a/1.js', false)],
    });
    await writeLedger('b.json', {
      sessionId: 's2',
      receipts: [verifyReceipt('vitest run b/2.js', false)],
    });

    const result = await mineFailurePatterns(tmpDir);

    expect(result.patterns.length).toBe(1);
    expect(result.patterns[0].signature).toBe('vitest run');
    expect(result.patterns[0].count).toBe(2);
  });

  it('returns a zeroed result without throwing on a missing ledger dir', async () => {
    const result = await mineFailurePatterns(tmpDir);
    expect(result.ledgersScanned).toBe(0);
    expect(result.ledgersWithFailures).toBe(0);
    expect(result.patterns).toEqual([]);
    expect(typeof result.generatedAt).toBe('string');
  });

  it('excludes signatures below minCount', async () => {
    await writeLedger('a.json', {
      sessionId: 's1',
      receipts: [
        verifyReceipt('yarn test foo', false),
        verifyReceipt('yarn lint src', false),
      ],
    });
    await writeLedger('b.json', {
      sessionId: 's2',
      receipts: [verifyReceipt('yarn test bar', false)],
    });

    const result = await mineFailurePatterns(tmpDir, { minCount: 2 });

    expect(result.patterns.length).toBe(1);
    expect(result.patterns[0].signature).toBe('yarn test');
  });

  it('reports a single-session repeated failure with sessions=1', async () => {
    await writeLedger('a.json', {
      sessionId: 's1',
      receipts: [
        verifyReceipt('yarn test a.js', false),
        verifyReceipt('yarn test b.js', false),
        verifyReceipt('yarn test c.js', false),
      ],
    });

    const result = await mineFailurePatterns(tmpDir);

    expect(result.ledgersScanned).toBe(1);
    expect(result.patterns.length).toBe(1);
    expect(result.patterns[0].count).toBe(3);
    expect(result.patterns[0].sessions).toBe(1);
  });

  it('still returns the computed object when the artifact write fails', async () => {
    await writeLedger('a.json', {
      sessionId: 's1',
      verificationFailed: true,
      receipts: [verifyReceipt('yarn test foo', false), verifyReceipt('yarn test bar', false)],
    });
    // Block artifact creation: place a FILE where the cache dir must be a dir.
    // exec-ledger already sits under .ukit/storage/cache, so instead make the
    // artifact path a directory so tmp-write + rename fails.
    await fs.mkdir(ARTIFACT(), { recursive: true });

    const result = await mineFailurePatterns(tmpDir);

    expect(result.patterns.length).toBe(1);
    expect(result.patterns[0].count).toBe(2);
  });

  it('persists the artifact to failure-patterns.json', async () => {
    await writeLedger('a.json', {
      sessionId: 's1',
      receipts: [verifyReceipt('yarn test foo', false), verifyReceipt('yarn test bar', false)],
    });

    await mineFailurePatterns(tmpDir);

    const persisted = JSON.parse(await fs.readFile(ARTIFACT(), 'utf8'));
    expect(persisted.patterns[0].signature).toBe('yarn test');
  });

  it('carries distinct non-zero exit codes onto the pattern', async () => {
    await writeLedger('a.json', {
      sessionId: 's1',
      receipts: [verifyReceipt('yarn test a', false, { exitCode: 124 }), verifyReceipt('yarn test b', false, { exitCode: 1 })],
    });
    await writeLedger('b.json', {
      sessionId: 's2',
      receipts: [verifyReceipt('yarn test c', false, { exitCode: 124 }), verifyReceipt('yarn test d', false)],
    });
    const result = await mineFailurePatterns(tmpDir);
    expect(result.patterns[0].exitCodes).toEqual([1, 124]);
  });

  it('skips non-ledger siblings and malformed files', async () => {
    await writeLedger('gate-crash-counter.json', { crashes: 5 });
    await writeLedger('x.journal', { sessionId: 's', receipts: [verifyReceipt('yarn test a', false)] });
    await fs.writeFile(path.join(LEDGER_DIR(), 'broken.json'), '{ not json');
    await writeLedger('ok.json', {
      sessionId: 's1',
      receipts: [verifyReceipt('yarn test foo', false), verifyReceipt('yarn test bar', false)],
    });

    const result = await mineFailurePatterns(tmpDir);

    expect(result.ledgersScanned).toBe(1);
    expect(result.patterns.length).toBe(1);
  });

  it('carries timedOut only when a receipt has the host marker', async () => {
    await writeLedger('t1.json', { sessionId: 's1', verificationFailed: true, receipts: [verifyReceipt('yarn test t', false, { exitCode: 143, timedOut: true })] });
    await writeLedger('t2.json', { sessionId: 's2', verificationFailed: true, receipts: [verifyReceipt('yarn test t', false, { exitCode: 143 })] });
    await writeLedger('u1.json', { sessionId: 's3', verificationFailed: true, receipts: [verifyReceipt('yarn lint u', false, { exitCode: 137 })] });
    await writeLedger('u2.json', { sessionId: 's4', verificationFailed: true, receipts: [verifyReceipt('yarn lint u', false, { exitCode: 137 })] });
    const res = await mineFailurePatterns(tmpDir, { minCount: 2 });
    const t = res.patterns.find((p) => p.signature.includes('test'));
    const u = res.patterns.find((p) => p.signature.includes('lint'));
    expect(t.timedOut).toBe(true);
    expect(u.timedOut).toBeUndefined();
  });
});
